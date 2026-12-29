import { isEmptyPage, pageKey, shareableAddress, shareableTitle } from './address';
import type { GroupInfo, Inventory, TabInfo } from './inventory';

const DAY = 24 * 60 * 60 * 1000;

export const OLD_DAYS = 30;
export const VERY_OLD_DAYS = 90;
export const SMALL_GROUP_TABS = 2;

export interface GroupWithTabs extends GroupInfo {
  tabs: TabInfo[];
}

export interface WindowWithTabs {
  id: number;
  /** Counted from 1, oldest window first. */
  number: number;
  /** The name you gave it on this page, or empty. */
  name: string;
  tabs: TabInfo[];
  /** Groups and loose tabs, in the order you see them in Chrome. */
  items: (TabInfo | GroupWithTabs)[];
}

export interface Report {
  totals: { tabs: number; groups: number; windows: number; sleeping: number; loose: number };
  windows: WindowWithTabs[];
  /** Copies of the same page. Each set has 2 or more tabs, last used first. */
  duplicates: TabInfo[][];
  /** How many tabs would go if each set of duplicates kept one copy. */
  extraCopies: number;
  empty: TabInfo[];
  /** Not opened for 30 to 89 days, oldest first. */
  old: TabInfo[];
  /** Not opened for 90 days or more, oldest first. */
  veryOld: TabInfo[];
  smallGroups: GroupWithTabs[];
  /** Sets of groups that share a name. */
  sameName: GroupWithTabs[][];
  unnamed: GroupWithTabs[];
  /** Every group, biggest first. */
  groups: GroupWithTabs[];
}

/** Such as "Window 3 (this one)" or "Work (window 3)". */
export function windowLabel(
  { id, number, name }: WindowWithTabs,
  ownWindowId?: number | null,
): string {
  const own = id === ownWindowId;
  if (name) return `${name} (${own ? 'this window' : `window ${number}`})`;
  return `Window ${number}${own ? ' (this one)' : ''}`;
}

/** Works out what's in a tab list. Never talks to Chrome, so it's easy to test. */
export function buildReport(
  { takenAt, tabs, groups }: Inventory,
  names: Map<number, string> = new Map(),
): Report {
  const tabsByGroup = groupBy(
    tabs.filter((tab) => tab.groupId !== null),
    (tab) => tab.groupId,
  );
  const allGroups = groups
    .map((group) => ({
      ...group,
      tabs: (tabsByGroup.get(group.id) ?? []).sort((a, b) => a.index - b.index),
    }))
    // Empty only when a group closed while the list was being read.
    .filter((group) => group.tabs.length > 0)
    .sort((a, b) => b.tabs.length - a.tabs.length);

  const windows = [...windowNumbers(tabs)].map(([id, number]): WindowWithTabs => {
    const inWindow = tabs.filter((tab) => tab.windowId === id).sort((a, b) => a.index - b.index);
    const items = inWindow.flatMap((tab): (TabInfo | GroupWithTabs)[] => {
      const group = allGroups.find((group) => group.id === tab.groupId);
      if (!group) return [tab];
      return group.tabs[0] === tab ? [group] : [];
    });
    return { id, number, name: names.get(id) ?? '', tabs: inWindow, items };
  });

  const empty = tabs.filter((tab) => isEmptyPage(tab.address));
  const pages = tabs.filter((tab) => tab.address && !isEmptyPage(tab.address));

  const duplicates = [...groupBy(pages, (tab) => pageKey(tab.address)).values()]
    .filter((copies) => copies.length > 1)
    .map((copies) => copies.sort((a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0)))
    .sort((a, b) => b.length - a.length);

  // The tab showing in a window is in view, even if you haven't clicked it lately.
  const notInView = pages
    .filter((tab) => !tab.active)
    .sort((a, b) => (a.lastOpened ?? 0) - (b.lastOpened ?? 0));
  const age = (tab: TabInfo) => daysSinceOpened(tab, takenAt) ?? 0;

  return {
    totals: {
      tabs: tabs.length,
      groups: allGroups.length,
      windows: windows.length,
      sleeping: tabs.filter((tab) => tab.sleeping).length,
      loose: tabs.filter((tab) => tab.groupId === null && !tab.pinned).length,
    },
    windows,
    duplicates,
    extraCopies: duplicates.reduce((sum, copies) => sum + copies.length - 1, 0),
    empty,
    old: notInView.filter((tab) => age(tab) >= OLD_DAYS && age(tab) < VERY_OLD_DAYS),
    veryOld: notInView.filter((tab) => age(tab) >= VERY_OLD_DAYS),
    smallGroups: allGroups.filter((group) => group.tabs.length <= SMALL_GROUP_TABS),
    sameName: [
      ...groupBy(
        allGroups.filter((group) => group.name),
        (group) => nameKey(group.name),
      ).values(),
    ].filter((set) => set.length > 1),
    unnamed: allGroups.filter((group) => !group.name),
    groups: allGroups,
  };
}

/**
 * Whole days since a tab was last opened, or `null` if Chrome doesn't know.
 * Chrome counts from when you switched to the tab, not from when you left it.
 */
export function daysSinceOpened(tab: TabInfo, now: number): number | null {
  if (tab.lastOpened === null) return null;
  return Math.max(0, Math.floor((now - tab.lastOpened) / DAY));
}

/** Same key means same name, ignoring capitals, accents, spaces and emoji. */
export function nameKey(name: string): string {
  const key = name
    // Keycaps such as 1️⃣, then other emoji and the invisible parts they're made of.
    .replace(/[0-9#*]\ufe0f?\u20e3/g, '')
    .replace(
      /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u{e0020}-\u{e007f}]/gu,
      '',
    )
    .normalize('NFKD')
    // Only for Latin and Greek letters. Elsewhere a mark can make it another
    // letter, such as Russian и and й.
    .replace(/(?<=[\p{Script=Latin}\p{Script=Greek}][\u0300-\u036f]*)[\u0300-\u036f]/gu, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s/g, '');
  // A name made only of emoji is compared as it is.
  return key || name.replace(/[\ufe0f\s]/g, '');
}

/**
 * The list in a form that's safer to share, for example with Claude Code.
 * Addresses lose everything after `?` or `#`, and email addresses are hidden.
 */
export function buildExport({ takenAt, tabs, groups }: Inventory) {
  const numbers = windowNumbers(tabs);
  const groupNumbers = new Map(groups.map((group, position) => [group.id, position + 1]));

  return {
    format: 'tab-list',
    version: 1,
    takenAt: new Date(takenAt).toISOString(),
    groups: groups.map((group) => ({
      group: groupNumbers.get(group.id)!,
      window: numbers.get(group.windowId) ?? null,
      name: shareableTitle(group.name, ''),
      color: group.color,
      shared: group.shared,
    })),
    tabs: tabs.map((tab, position) => ({
      tab: position + 1,
      window: numbers.get(tab.windowId)!,
      group: tab.groupId === null ? null : (groupNumbers.get(tab.groupId) ?? null),
      title: shareableTitle(tab.title, tab.address),
      address: shareableAddress(tab.address),
      daysSinceOpened: daysSinceOpened(tab, takenAt),
      pinned: tab.pinned,
    })),
  };
}

/** Chrome's window IDs go up, so the oldest window is number 1. */
function windowNumbers(tabs: TabInfo[]): Map<number, number> {
  const ids = [...new Set(tabs.map((tab) => tab.windowId))].sort((a, b) => a - b);
  return new Map(ids.map((id, position) => [id, position + 1]));
}

function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const result = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const existing = result.get(k);
    if (existing) existing.push(item);
    else result.set(k, [item]);
  }
  return result;
}

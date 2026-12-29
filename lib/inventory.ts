import { browser } from 'wxt/browser';

const NO_SPLIT_VIEW = -1;

export interface TabInfo {
  id: number;
  windowId: number;
  /** Position in the window, counted from 0. */
  index: number;
  title: string;
  address: string;
  /** `null` when the tab isn't in a group. */
  groupId: number | null;
  /** The tab currently showing in its window. */
  active: boolean;
  pinned: boolean;
  /** Shown side by side with another tab. */
  splitView: boolean;
  audible: boolean;
  /** Chrome unloaded the page to save memory. */
  sleeping: boolean;
  /** Milliseconds since 1970, or `null` if Chrome doesn't know. */
  lastOpened: number | null;
}

export interface GroupInfo {
  id: number;
  windowId: number;
  name: string;
  color: string;
  collapsed: boolean;
  /** Shared with other people. */
  shared: boolean;
}

export interface Inventory {
  /** When this was read, in milliseconds since 1970. */
  takenAt: number;
  /** The window this extension's page is in. */
  ownWindowId: number | null;
  tabs: TabInfo[];
  groups: GroupInfo[];
}

/**
 * Reads every open tab and group. This only reads: it never changes a tab.
 *
 * Left out: pop-up and app windows (they can't hold groups), incognito
 * windows (the manifest blocks them) and this extension's own page.
 */
export async function readInventory(): Promise<Inventory> {
  const [tabs, groups, ownWindow] = await Promise.all([
    browser.tabs.query({ windowType: 'normal' }),
    browser.tabGroups.query({}),
    browser.windows.getCurrent(),
  ]);
  const ownPages = browser.runtime.getURL('/');

  const tabInfos = tabs.flatMap((tab): TabInfo[] => {
    // A tab that is still loading its first page only has a pending address.
    const address = tab.url || tab.pendingUrl || '';
    if (tab.id === undefined || address.startsWith(ownPages)) return [];
    return [
      {
        id: tab.id,
        windowId: tab.windowId,
        index: tab.index,
        title: tab.title || address || 'Untitled',
        address,
        groupId: tab.groupId === browser.tabGroups.TAB_GROUP_ID_NONE ? null : tab.groupId,
        active: tab.active,
        pinned: tab.pinned,
        // Older versions of Chrome don't have split view.
        splitView: (tab.splitViewId ?? NO_SPLIT_VIEW) !== NO_SPLIT_VIEW,
        audible: tab.audible ?? false,
        sleeping: tab.discarded,
        lastOpened: tab.lastAccessed ?? null,
      },
    ];
  });

  return {
    takenAt: Date.now(),
    ownWindowId: ownWindow.id ?? null,
    tabs: tabInfos,
    groups: groups.map((group) => ({
      id: group.id,
      windowId: group.windowId,
      name: group.title?.trim() ?? '',
      color: group.color,
      collapsed: group.collapsed,
      shared: group.shared ?? false,
    })),
  };
}

/**
 * The tabs you can choose to move. Left out: pinned tabs and split views,
 * because moving would unpin or separate them, and groups shared with others.
 */
export function movableTabs({ tabs, groups }: Inventory): Set<number> {
  const shared = new Set(groups.filter((group) => group.shared).map((group) => group.id));
  return new Set(
    tabs
      .filter((tab) => !tab.pinned && !tab.splitView)
      .filter((tab) => tab.groupId === null || !shared.has(tab.groupId))
      .map((tab) => tab.id),
  );
}

/** Shows a tab. Returns false if it was closed in the meantime. */
export async function goToTab(tabId: number): Promise<boolean> {
  try {
    const tab = await browser.tabs.update(tabId, { active: true });
    if (!tab) return false;
    await browser.windows.update(tab.windowId, { focused: true });
    return true;
  } catch {
    return false;
  }
}

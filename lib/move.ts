import { browser, type Browser } from 'wxt/browser';
import { canReopen, isEmptyPage } from './address';
import { movableTabs, readInventory } from './inventory';
import { addToTrash, removeFromTrash, trashKey, type TrashItem } from './trash';

type Tab = Browser.tabs.Tab & { id: number };

/** A `windowId` of `null` means a new window. */
export type Destination =
  /** `takeOut` also takes tabs out of their group when they're in that window already. */
  | { kind: 'window'; windowId: number | null; takeOut?: boolean }
  | { kind: 'newGroup'; windowId: number | null; name: string }
  | { kind: 'group'; groupId: number };

export interface MoveResult {
  moved: number;
  /** Already where you wanted them, so left alone. */
  alreadyThere: number;
  /** Closed or pinned since the list was read. */
  unavailable: number;
}

/** How everything was arranged before a move, so it can be put back. */
export interface MoveRecord {
  tabs: Tab[];
  groups: Browser.tabGroups.TabGroup[];
  moved: Set<number>;
  /** When these tabs were deleted, if they were. Undo then opens them again first. */
  deletedAt?: number;
}

export interface CloseResult {
  closed: number;
  /** Still open, probably because the page asked "Leave site?" first. */
  stillOpen: number;
  /** Left open on purpose: Chrome might not be able to open them again. */
  kept: number;
}

/** How long a tab may take to close before the next one gets its turn. */
const CLOSE_MS = 1500;
const OPEN_AT_ONCE = 5;
/** When more tabs than this come back, they're put to sleep to save memory. */
const OPEN_AWAKE = 10;

/** Take this before `moveTabs`, so a move that stops halfway can be undone too. */
export async function recordArrangement(tabIds: Set<number>): Promise<MoveRecord> {
  const [tabs, groups] = await Promise.all([readTabs(), browser.tabGroups.query({})]);
  return { tabs, groups, moved: new Set(tabIds) };
}

/** Moves tabs to a window or into a group. It never closes any of them. */
export async function moveTabs(tabIds: Set<number>, to: Destination): Promise<MoveResult> {
  const movable = movableTabs(await readInventory());
  const all = await readTabs();
  const chosen = all.filter((tab) => tabIds.has(tab.id) && movable.has(tab.id));
  const unavailable = tabIds.size - chosen.length;

  const wholeGroup = (tab: Tab) =>
    all.every((other) => other.groupId !== tab.groupId || tabIds.has(other.id));
  const moving = chosen.filter((tab) => {
    if (to.kind === 'window') {
      if (tab.windowId !== to.windowId) return true;
      return Boolean(to.takeOut) && isGrouped(tab) && !wholeGroup(tab);
    }
    return to.kind === 'newGroup' || tab.groupId !== to.groupId;
  });
  const result = { moved: moving.length, alreadyThere: chosen.length - moving.length, unavailable };
  if (moving.length === 0) return result;

  const ids = moving.map((tab) => tab.id);

  if (to.kind === 'group') {
    const member = all.find((tab) => tab.groupId === to.groupId);
    if (!member) throw new Error('That group is gone.');
    await gather(ids, member.windowId);
    await browser.tabs.group({ groupId: to.groupId, tabIds: nonEmpty(ids) });
    return result;
  }

  // Leaving a window takes a tab out of its group, so note the groups first.
  const groups = await browser.tabGroups.query({});
  const windowId = await gather(ids, to.windowId);
  if (to.kind === 'newGroup') {
    await makeGroup(ids, windowId, { title: to.name });
    return result;
  }
  for (const tab of moving) {
    if (tab.windowId === windowId) await browser.tabs.ungroup(tab.id);
  }
  // A group stays a group when all of it was chosen. Otherwise only the tabs move.
  for (const group of groups) {
    const members = all.filter((tab) => tab.groupId === group.id).map((tab) => tab.id);
    if (group.windowId !== windowId && members.length > 0 && members.every((id) => ids.includes(id))) {
      await makeGroup(members, windowId, group);
    }
  }
  return result;
}

/**
 * Closes tabs, after saving them to the trash. Call it only for tabs the person
 * chose. `deletedAt` also goes in the record, so undo can find them in the trash.
 */
export async function deleteTabs(tabIds: Set<number>, deletedAt: number): Promise<CloseResult> {
  const inventory = await readInventory();
  const movable = movableTabs(inventory);
  const groups = new Map(inventory.groups.map((group) => [group.id, group]));
  const chosen = inventory.tabs.filter((tab) => tabIds.has(tab.id) && movable.has(tab.id));
  const closing = chosen.filter((tab) => canReopen(tab.address));

  // Save first. If that fails, nothing closes.
  await addToTrash(
    closing
      .filter((tab) => !isEmptyPage(tab.address))
      .map(({ id, title, address, windowId, groupId }): TrashItem => {
        const group = groupId === null ? undefined : groups.get(groupId);
        return {
          key: trashKey(deletedAt, id),
          title,
          address,
          deletedAt,
          tabId: id,
          windowId,
          group: group ? { id: group.id, name: group.name, color: group.color } : null,
        };
      }),
  );
  for (const { id } of closing) {
    // A page with unsaved text can hold this up until you answer its question.
    await Promise.race([browser.tabs.remove(id).catch(() => {}), pause(CLOSE_MS)]);
  }
  const open = new Set((await readTabs()).map((tab) => tab.id));
  const stillOpen = closing.filter((tab) => open.has(tab.id)).length;
  return {
    closed: closing.length - stillOpen,
    stillOpen,
    kept: chosen.length - closing.length,
  };
}

/**
 * Opens deleted tabs again, anywhere. Returns the record with their new IDs, and
 * `undoMove` then puts them in place. The pages load again from their address.
 */
export async function reopenTabs(before: MoveRecord): Promise<MoveRecord> {
  const open = new Set((await readTabs()).map((tab) => tab.id));
  const closed = before.tabs.filter((tab) => before.moved.has(tab.id) && !open.has(tab.id));
  const newIds = await openAll(
    closed.map((tab) => ({
      key: tab.id,
      address: tab.url || tab.pendingUrl || '',
      windowId: tab.windowId,
      sleep: tab.discarded,
    })),
  );
  const back = [...before.moved].filter((id) => open.has(id) || newIds.has(id));
  await removeFromTrash(new Set(back.map((id) => trashKey(before.deletedAt!, id))));

  const newId = (id: number) => newIds.get(id) ?? id;
  return {
    groups: before.groups,
    tabs: before.tabs.map((tab) => ({ ...tab, id: newId(tab.id) })),
    moved: new Set([...before.moved].map(newId)),
  };
}

/**
 * Takes tabs out of the trash and opens them in `to`. Without `to`, each goes
 * back to its old group or window, or to this window if those are gone.
 * Returns the new tab IDs. Tabs that didn't open stay in the trash.
 */
export async function restoreTabs(items: TrashItem[], to?: Destination): Promise<Set<number>> {
  const target = to?.kind === 'window' ? to.windowId : undefined;
  const newIds = await openAll(
    items.map((item) => ({ ...item, windowId: target ?? item.windowId, sleep: false })),
  );
  await removeFromTrash(new Set(newIds.keys()));

  const opened = new Set(newIds.values());
  if (to) {
    if (opened.size > 0) await moveTabs(opened, to);
    return opened;
  }
  for (const group of await browser.tabGroups.query({})) {
    if (group.shared) continue;
    // IDs are used again after Chrome restarts, so the name has to match too.
    const members = items
      .filter(({ group: old }) => old?.id === group.id && old.name === (group.title?.trim() ?? ''))
      .flatMap(({ key }) => newIds.get(key) ?? []);
    if (members.length > 0) {
      await moveTabs(new Set(members), { kind: 'group', groupId: group.id });
    }
  }
  return opened;
}

/** Opens pages in the background. Returns the new tab ID of each one that opened. */
async function openAll<Key>(
  pages: { key: Key; address: string; windowId: number; sleep: boolean }[],
): Promise<Map<Key, number>> {
  const windows = new Set((await readTabs()).map((tab) => tab.windowId));
  const newIds = new Map<Key, number>();
  const waiting = [...pages];
  const openNext = async () => {
    for (let page = waiting.shift(); page; page = waiting.shift()) {
      try {
        const { id } = await browser.tabs.create({
          url: page.address,
          active: false,
          ...(windows.has(page.windowId) && { windowId: page.windowId }),
        });
        if (id === undefined) continue;
        newIds.set(page.key, id);
        if (page.sleep || pages.length > OPEN_AWAKE) newIds.set(page.key, await putToSleep(id));
      } catch {
        // It isn't in the result, so the caller knows.
      }
    }
  };
  await Promise.all(Array.from({ length: OPEN_AT_ONCE }, openNext));
  return newIds;
}

/** Unloads a tab once its page has loaded, so its title stays. Returns its new ID. */
async function putToSleep(tabId: number): Promise<number> {
  for (let tries = 0; tries < 40; tries++) {
    if ((await browser.tabs.get(tabId)).status === 'complete') break;
    await pause(250);
  }
  try {
    return (await browser.tabs.discard(tabId))?.id ?? tabId;
  } catch {
    return tabId;
  }
}

/** Tabs that should end up together. */
export interface GroupPlan {
  tabIds: number[];
  /** Add them to this group, or `null` to make a new one. */
  groupId: number | null;
  name: string;
  color?: string;
}

/** Tabs to bring along to one window. A `windowId` of `null` means a new window. */
export interface Gathering {
  windowId: number | null;
  tabIds: number[];
}

/**
 * Makes several groups in a row. Each lands in the window that holds most of its
 * tabs. With `gathering`, everything then goes to one window, groups included.
 */
export async function applyGroups(
  plans: GroupPlan[],
  gathering?: Gathering,
): Promise<MoveResult> {
  const before = new Map((await readTabs()).map((tab) => [tab.id, tab]));
  const movable = movableTabs(await readInventory());
  const result = { moved: 0, alreadyThere: 0, unavailable: 0 };
  for (const { tabIds, groupId, name, color } of plans) {
    const all = await readTabs();
    const tabs = all.filter((tab) => tabIds.includes(tab.id) && movable.has(tab.id));
    result.unavailable += tabIds.length - tabs.length;
    if (tabs.length === 0) continue;

    // An earlier plan may have taken the last tab out of this group. Then a
    // new one with the same name and color takes its place.
    const member = groupId === null ? undefined : all.find((tab) => tab.groupId === groupId);
    const windowId = member?.windowId ?? busiestWindow(tabs);
    const moving = tabs.filter((tab) => !member || tab.groupId !== groupId).map((tab) => tab.id);
    result.alreadyThere += tabs.length - moving.length;
    if (moving.length === 0) continue;

    await gather(moving, windowId);
    if (member) {
      await browser.tabs.group({ groupId: member.groupId, tabIds: nonEmpty(moving) });
    } else {
      await makeGroup(moving, windowId, {
        title: name,
        color: color as Browser.tabGroups.TabGroup['color'] | undefined,
      });
    }
    result.moved += moving.length;
  }
  if (!gathering) return result;

  // Last, because a group gets a new ID when it goes to another window.
  const { windowId, tabIds } = gathering;
  await moveTabs(new Set(tabIds), { kind: 'window', windowId });
  const present = (await readTabs()).filter((tab) => tabIds.includes(tab.id));
  const moved = present.filter((tab) => {
    const old = before.get(tab.id);
    return old?.windowId !== tab.windowId || old.groupId !== tab.groupId;
  }).length;
  return {
    moved,
    alreadyThere: present.length - moved,
    unavailable: tabIds.length - present.length,
  };
}

/** Groups to line up at the end of a window, from left to right. */
export interface Lineup {
  /** `null` means a new window. */
  windowId: number | null;
  groups: { name: string; tabIds: number[] }[];
}

/** Puts tabs in exactly this order and groups them. A tab on its own stays loose. */
export async function lineUp(lineups: Lineup[]): Promise<MoveResult> {
  const movable = movableTabs(await readInventory());
  const result = { moved: 0, alreadyThere: 0, unavailable: 0 };
  for (const { windowId: to, groups } of lineups) {
    const now = new Map((await readTabs()).map((tab) => [tab.id, tab]));
    const wanted = groups.flatMap((group) => group.tabIds);
    const ids = wanted.filter((id) => movable.has(id) && now.has(id));
    result.unavailable += wanted.length - ids.length;
    if (ids.length === 0) continue;

    const windowId = await gather(ids, to);
    for (const id of ids) {
      if (isGrouped(await browser.tabs.get(id))) await browser.tabs.ungroup(id);
      await browser.tabs.move(id, { index: -1 });
    }
    for (const { name, tabIds } of groups) {
      const members = tabIds.filter((id) => ids.includes(id));
      if (members.length > 1) await makeGroup(members, windowId, { title: name });
    }
    result.moved += ids.length;
  }
  return result;
}

/** The window that holds most of these tabs. */
export function busiestWindow(tabs: { windowId: number }[]): number {
  const counts = new Map<number, number>();
  for (const { windowId } of tabs) counts.set(windowId, (counts.get(windowId) ?? 0) + 1);
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/**
 * Puts moved tabs back in their old window, group and position, and rebuilds
 * groups and windows that disappeared. Returns how many were closed meanwhile.
 */
export async function undoMove(before: MoveRecord): Promise<number> {
  const open = new Set((await readTabs()).map((tab) => tab.id));
  const returning = before.tabs.filter((tab) => before.moved.has(tab.id) && open.has(tab.id));

  for (const oldWindowId of new Set(returning.map((tab) => tab.windowId))) {
    const inOldWindow = (tab: Tab) => tab.windowId === oldWindowId;
    const now = (await readTabs()).filter(inOldWindow).map((tab) => tab.id);
    const windowId = await gather(
      returning.filter(inOldWindow).map((tab) => tab.id),
      now.length > 0 ? oldWindowId : null,
    );
    const wanted = before.tabs.filter(
      (tab) =>
        inOldWindow(tab) &&
        !tab.pinned &&
        ((before.moved.has(tab.id) && open.has(tab.id)) || now.includes(tab.id)),
    );

    // Show the tab that was showing first, because a group can't be folded
    // while one of its tabs is showing.
    const showing = wanted.find((tab) => tab.active && before.moved.has(tab.id));
    if (showing) await browser.tabs.update(showing.id, { active: true });

    const blocks: Block[] = [];
    for (const tab of wanted) {
      const last = blocks.at(-1);
      if (last && isGrouped(tab) && last.groupId === tab.groupId) last.tabs.push(tab);
      else blocks.push({ groupId: tab.groupId, tabs: [tab] });
    }
    for (const block of blocks) await regroup(block, windowId, before);
    await putInOrder(blocks, windowId);
  }
  return before.moved.size - returning.length;
}

/** Chrome gives a tab a new ID when it puts it to sleep. Returns a way to stop listening. */
export function onTabIdChange(listener: (newId: number, oldId: number) => void): () => void {
  browser.tabs.onReplaced.addListener(listener);
  return () => browser.tabs.onReplaced.removeListener(listener);
}

export function withNewId(record: MoveRecord, newId: number, oldId: number): MoveRecord {
  return {
    ...record,
    tabs: record.tabs.map((tab) => (tab.id === oldId ? { ...tab, id: newId } : tab)),
    moved: new Set([...record.moved].map((id) => (id === oldId ? newId : id))),
  };
}

/** One loose tab, or a whole group. `groupId` is updated if the group had to be rebuilt. */
interface Block {
  groupId: number;
  tabs: Tab[];
}

/** Gives a block its old grouping back. Its tabs are already in the right window. */
async function regroup(block: Block, windowId: number, before: MoveRecord) {
  const moved = block.tabs.filter((tab) => before.moved.has(tab.id));
  if (moved.length === 0) return;
  const now = new Map((await readTabs()).map((tab) => [tab.id, tab]));

  const old = before.groups.find((group) => group.id === block.groupId);
  if (!old) {
    for (const { id } of moved) {
      if (isGrouped(now.get(id)!)) await browser.tabs.ungroup(id);
    }
    return;
  }
  const groups = await browser.tabGroups.query({ windowId });
  if (!groups.some((group) => group.id === old.id)) {
    block.groupId = await makeGroup(block.tabs.map((tab) => tab.id), windowId, old);
    return;
  }
  const missing = moved.filter((tab) => now.get(tab.id)!.groupId !== old.id).map((tab) => tab.id);
  if (missing.length > 0) {
    await browser.tabs.group({ groupId: old.id, tabIds: nonEmpty(missing) });
  }
}

/**
 * Brings tabs into one window, one by one, and returns its ID. With `null`,
 * the first tab opens a new window.
 *
 * Don't use `tabGroups.move` to take a group to another window. It's shorter,
 * but Chrome can crash on a later move (seen in versions 159 and 161).
 */
async function gather(tabIds: number[], to: number | null): Promise<number> {
  let windowId = to;
  for (const tabId of tabIds) {
    if (windowId === null) {
      const created = await browser.windows.create({ tabId, focused: false });
      if (created?.id === undefined) throw new Error('Chrome didn’t open a new window.');
      windowId = created.id;
    } else if ((await browser.tabs.get(tabId)).windowId !== windowId) {
      await browser.tabs.move(tabId, { windowId, index: -1 });
    }
  }
  if (windowId === null) throw new Error('There was nothing to move.');
  return windowId;
}

/** Groups tabs that are already in the window. */
async function makeGroup(
  tabIds: number[],
  windowId: number,
  look: Partial<Pick<Browser.tabGroups.TabGroup, 'title' | 'color' | 'collapsed'>>,
): Promise<number> {
  const groupId = await browser.tabs.group({
    tabIds: nonEmpty(tabIds),
    createProperties: { windowId },
  });
  const { title = '', color } = look;
  await browser.tabGroups.update(groupId, color ? { title, color } : { title });
  if (look.collapsed) {
    const members = await browser.tabs.query({ groupId });
    if (!members.some((tab) => tab.active)) {
      await browser.tabGroups.update(groupId, { collapsed: true });
    }
  }
  return groupId;
}

/** Lines blocks up from the left. Tabs opened since the move end up after them. */
async function putInOrder(blocks: Block[], windowId: number) {
  let now = await browser.tabs.query({ windowId });
  let position = now.filter((tab) => tab.pinned).length;
  const indexOf = (id: number) => now.find((tab) => tab.id === id)?.index;

  for (const { groupId, tabs } of blocks) {
    const members = now.filter((tab) => isGrouped(tab) && tab.groupId === groupId);
    if (members.length > 0 && members[0]!.index !== position) {
      await browser.tabGroups.move(groupId, { index: position });
      now = await browser.tabs.query({ windowId });
    }
    for (const [offset, { id }] of tabs.entries()) {
      if (indexOf(id) === position + offset) continue;
      await browser.tabs.move(id, { index: position + offset });
      now = await browser.tabs.query({ windowId });
    }
    position += Math.max(members.length, tabs.length);
  }
}

/** Every tab in a normal window, this extension's own page included. */
async function readTabs(): Promise<Tab[]> {
  const tabs = await browser.tabs.query({ windowType: 'normal' });
  return tabs
    .filter((tab): tab is Tab => tab.id !== undefined)
    .sort((a, b) => a.windowId - b.windowId || a.index - b.index);
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const isGrouped = (tab: Browser.tabs.Tab) => tab.groupId !== browser.tabGroups.TAB_GROUP_ID_NONE;
/** Chrome's types ask for a list with at least one tab. */
const nonEmpty = (tabIds: number[]) => tabIds as [number, ...number[]];

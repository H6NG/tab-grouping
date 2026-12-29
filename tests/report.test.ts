import { describe, expect, it } from 'vitest';
import { movableTabs, type GroupInfo, type TabInfo } from '../lib/inventory';
import { buildExport, buildReport, nameKey } from '../lib/report';

const NOW = Date.UTC(2026, 11, 27, 12);
const DAY = 86_400_000;

let nextId = 1;
const tab = (over: Partial<TabInfo> & { days?: number } = {}): TabInfo => {
  const { days = 0, ...rest } = over;
  const id = nextId++;
  return {
    id, windowId: 1, index: id, title: `Page ${id}`, address: `https://site.example/${id}`,
    groupId: null, active: false, pinned: false, splitView: false, audible: false, sleeping: false,
    lastOpened: NOW - days * DAY, ...rest,
  };
};
const group = (id: number, name = '', over: Partial<GroupInfo> = {}): GroupInfo => ({
  id, windowId: 1, name, color: 'blue', collapsed: false, shared: false, ...over,
});
const report = (tabs: TabInfo[], groups: GroupInfo[] = []) => buildReport({ takenAt: NOW, ownWindowId: 1, tabs, groups });

it('handles no tabs at all', () => {
  const r = report([]);
  expect(r.totals).toEqual({ tabs: 0, groups: 0, windows: 0, sleeping: 0, loose: 0 });
  expect(r.extraCopies).toBe(0);
});

it('counts totals', () => {
  const r = report(
    [tab({ groupId: 7 }), tab({ sleeping: true }), tab({ pinned: true }), tab({ windowId: 2 })],
    [group(7)],
  );
  expect(r.totals).toEqual({ tabs: 4, groups: 1, windows: 2, sleeping: 1, loose: 2 });
});

it('finds duplicates, last used first, and counts only the extra copies', () => {
  const address = 'https://a.example/';
  const older = tab({ address, days: 5 });
  const newest = tab({ address: `${address}?utm_source=x`, days: 1, windowId: 2 });
  const oldest = tab({ address, days: 9 });
  const r = report([older, newest, oldest, tab()]);
  expect(r.duplicates).toEqual([[newest, older, oldest]]);
  expect(r.extraCopies).toBe(2);
});

it('lists empty tabs once, not also as duplicates or old tabs', () => {
  const r = report([tab({ address: 'chrome://newtab/', days: 99 }), tab({ address: 'chrome://newtab/', days: 99 })]);
  expect(r.empty).toHaveLength(2);
  expect(r.duplicates).toEqual([]);
  expect(r.veryOld).toEqual([]);
});

it('does not call tabs with an unknown address duplicates', () => {
  expect(report([tab({ address: '' }), tab({ address: '' })]).duplicates).toEqual([]);
});

it('sorts old tabs into 30 to 89 days and 90 days or more', () => {
  const [d29, d30, d89, d90, d200] = [29, 30, 89, 90, 200].map((days) => tab({ days }));
  const r = report([d29!, d30!, d89!, d90!, d200!]);
  expect(r.old).toEqual([d89, d30]);
  expect(r.veryOld).toEqual([d200, d90]);
});

it('does not call a tab old when it is showing or its last use is unknown', () => {
  const r = report([tab({ days: 200, active: true }), tab({ lastOpened: null })]);
  expect([...r.old, ...r.veryOld]).toEqual([]);
});

it('finds small, unnamed and same-name groups', () => {
  const tabs = [
    ...[1, 1, 1, 2, 2, 3].map((groupId) => tab({ groupId })),
  ];
  const r = report(tabs, [group(1, 'Café ☕'), group(2, 'cafe', { windowId: 2 }), group(3), group(4, 'gone')]);
  expect(r.groups.map((g) => g.id)).toEqual([1, 2, 3]);
  expect(r.smallGroups.map((g) => g.id)).toEqual([2, 3]);
  expect(r.unnamed.map((g) => g.id)).toEqual([3]);
  expect(r.sameName.map((set) => set.map((g) => g.id))).toEqual([[1, 2]]);
});

describe('nameKey', () => {
  it.each([['Work', ' work '], ['École', 'ecole'], ['🇯🇵 Japan', 'japan'], ['To do', 'todo'], ['👩🏽‍💻 Code', 'code'],
    ['1️⃣ Work', 'Work'], ['🏴󠁧󠁢󠁥󠁮󠁧󠁿 Trip', 'Trip'], ['❤️', '❤'], ['Ταξίδι', 'ταξιδι']])(
    '%s = %s', (a, b) => expect(nameKey(a)).toBe(nameKey(b)));
  it.each([['C', 'C++'], ['2025', '2026'], ['🎵', '🎮'], ['की', 'का'], ['旅行', '工作'], ['か', 'が'], ['мой', 'мои']])(
    '%s is not %s', (a, b) => expect(nameKey(a)).not.toBe(nameKey(b)));
});

describe('buildExport', () => {
  it('numbers tabs, groups and windows and keeps private parts out', () => {
    const out = buildExport({
      takenAt: NOW, ownWindowId: 1,
      groups: [group(70, 'Trip me@mail.example', { windowId: 4 })],
      tabs: [
        tab({ windowId: 4, groupId: 70, days: 3, title: 'Hi me@mail.example', address: 'https://a.example/x?token=SECRET' }),
        tab({ windowId: 8, title: 'a.example/y?token=SECRET', address: 'https://a.example/y?token=SECRET#SECRET' }),
        tab({ windowId: 8, title: 'https://a.example/z?t=SECRET', address: 'https://a.example/z?t=SECRET' }),
      ],
    });
    expect(out.groups).toEqual([{ group: 1, window: 1, name: 'Trip [email]', color: 'blue', shared: false }]);
    expect(out.tabs[0]).toEqual({
      tab: 1, window: 1, group: 1, title: 'Hi [email]', address: 'https://a.example/x', daysSinceOpened: 3, pinned: false,
    });
    expect(out.tabs[1]).toMatchObject({ tab: 2, window: 2, group: null, title: 'a.example/y' });
    expect(JSON.stringify(out)).not.toMatch(/SECRET|mail\.example/);
  });
});

it('lists windows oldest first, with groups and loose tabs in their Chrome order', () => {
  const late = tab({ windowId: 9, index: 0 });
  const last = tab({ index: 3 });
  const grouped = [tab({ index: 1, groupId: 5 }), tab({ index: 2, groupId: 5 })];
  const first = tab({ index: 0 });
  const r = report([late, last, ...grouped, first], [group(5, 'Trip')]);
  expect(r.windows.map(({ id, number }) => [id, number])).toEqual([[1, 1], [9, 2]]);
  expect(r.windows[0]!.items).toEqual([first, expect.objectContaining({ name: 'Trip', tabs: grouped }), last]);
});

it('lets you move everything except pinned, split view and shared tabs', () => {
  const loose = tab();
  const grouped = tab({ groupId: 1 });
  const tabs = [loose, grouped, tab({ pinned: true }), tab({ splitView: true }), tab({ groupId: 2 })];
  const groups = [group(1), group(2, '', { shared: true })];
  expect([...movableTabs({ takenAt: NOW, ownWindowId: 1, tabs, groups })]).toEqual([loose.id, grouped.id]);
});

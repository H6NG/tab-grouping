import { expect, it } from 'vitest';
import { groupByDate } from '../lib/dates';
import type { TabInfo } from '../lib/inventory';

// Tuesday 29 December 2026, in local time.
const NOW = new Date(2026, 11, 29, 11).getTime();
const tab = (title: string, lastOpened: Date | null, over: Partial<TabInfo> = {}): TabInfo => ({
  id: 1, windowId: 1, index: 0, title, address: 'https://a.example/', groupId: null, active: false,
  pinned: false, splitView: false, audible: false, sleeping: false,
  lastOpened: lastOpened?.getTime() ?? null, ...over,
});
const names = (tabs: TabInfo[]) =>
  groupByDate(tabs, NOW).map(({ name, tabs }) => [name, ...tabs.map((tab) => tab.title)]);

it('sorts oldest first, by week and then by month', () => {
  expect(names([
    tab('today', new Date(2026, 11, 29, 9)), tab('monday', new Date(2026, 11, 28, 0, 0)),
    tab('sunday', new Date(2026, 11, 27, 23, 59)), tab('first week', new Date(2026, 11, 7)),
    tab('just before', new Date(2026, 11, 6, 23, 59)), tab('october', new Date(2026, 9, 3)),
    tab('a year ago', new Date(2025, 9, 20)), tab('no date', null),
  ])).toEqual([
    ['Oct 2025', 'a year ago'], ['Oct 2026', 'october'], ['Dec 2026', 'just before'],
    ['Week of 7 Dec', 'first week'], ['Week of 21 Dec', 'sunday'], ['Week of 28 Dec', 'monday', 'today'],
  ]);
});

it('counts the tab you are looking at as open now', () => {
  expect(names([tab('open for months', new Date(2026, 5, 1), { active: true }), tab('new', new Date(2026, 11, 29))]))
    .toEqual([['Week of 28 Dec', 'new', 'open for months']]);
});

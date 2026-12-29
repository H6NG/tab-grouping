import { expect, it } from 'vitest';
import { canReopen } from '../lib/address';
import { keepRecent, type TrashItem } from '../lib/trash';

const DAY = 86_400_000;
const now = 100 * DAY;
const item = (daysAgo: number): TrashItem => ({
  key: String(daysAgo), title: '', address: 'https://a.example/', deletedAt: now - daysAgo * DAY,
  tabId: 1, windowId: 1, group: null,
});

it('keeps the newest first and drops items after 30 days', () => {
  expect(keepRecent([item(29), item(30), item(0), item(45)], now).map(({ key }) => key)).toEqual(['0', '29']);
});

it('keeps at most 1000 items', () => {
  const many = Array.from({ length: 1200 }, (_, i) => item(i / 1000));
  expect(keepRecent(many, now)).toHaveLength(1000);
});

it('knows which pages can be opened again', () => {
  for (const address of ['https://a.example/', 'chrome://settings/', 'about:blank']) expect(canReopen(address)).toBe(true);
  for (const address of ['file:///a.pdf', 'blob:https://a.example/1', 'data:text/html,hi', '']) expect(canReopen(address)).toBe(false);
});

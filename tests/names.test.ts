import { expect, it } from 'vitest';
import { matchNames, type WindowName } from '../lib/names';

const saved = (windowId: number, name: string, pages: string[]): WindowName => ({ windowId, name, pages, seenAt: 0 });
const match = (names: WindowName[], windows: [number, string[]][], sameSession: boolean) =>
  Object.fromEntries([...matchNames(names, new Map(windows), sameSession)].map(([id, { name }]) => [id, name]));

it('follows the window ID while Chrome is running, whatever is in it', () => {
  expect(match([saved(5, 'Work', ['a'])], [[5, ['x']], [6, ['a']]], true)).toEqual({ 5: 'Work' });
});

it('finds windows by their pages after a restart, even if IDs were swapped', () => {
  const names = [saved(5, 'Work', ['a', 'b', 'c']), saved(6, 'Trip', ['x', 'y'])];
  expect(match(names, [[5, ['x', 'y', 'z']], [6, ['a', 'b', 'c']]], false)).toEqual({ 5: 'Trip', 6: 'Work' });
});

it('gives a rebuilt window its name back', () => {
  expect(match([saved(5, 'Work', ['a', 'b'])], [[4, ['q']], [9, ['a', 'b']]], true)).toEqual({ 9: 'Work' });
});

it('doesn’t name an older window that received all the tabs', () => {
  expect(match([saved(5, 'Work', ['a', 'b', 'c'])], [[4, ['q', 'a', 'b', 'c']]], true)).toEqual({});
});

it('doesn’t guess when windows have little in common', () => {
  expect(match([saved(5, 'Work', ['a', 'b', 'c', 'd'])], [[5, ['a', 'q', 'r']], [7, []]], false)).toEqual({});
});

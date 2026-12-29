import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const code = ['lib', 'entrypoints']
  .flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => readFileSync(`${dir}/${name}`, 'utf8')),
  )
  .join('\n')
  .replace(/^import .*$/gm, '');

// Keeps what the extension can do to your tabs short and easy to check. A new
// Chrome call has to be added here on purpose.
it('uses only the Chrome calls on this list', () => {
  const uses = [...code.matchAll(/\b(?:browser|chrome)\b(?!:)(\.\w+\.\w+)?/g)].map(([use]) => use);
  expect([...new Set(uses)].sort()).toEqual([
    'browser.action.onClicked',
    'browser.runtime.getURL',
    'browser.storage.local',
    'browser.storage.session',
    'browser.tabGroups.TAB_GROUP_ID_NONE',
    'browser.tabGroups.move',
    'browser.tabGroups.query',
    'browser.tabGroups.update',
    'browser.tabs.create',
    'browser.tabs.discard',
    'browser.tabs.get',
    'browser.tabs.group',
    'browser.tabs.move',
    'browser.tabs.onReplaced',
    'browser.tabs.query',
    'browser.tabs.remove',
    'browser.tabs.ungroup',
    'browser.tabs.update',
    'browser.windows.create',
    'browser.windows.getCurrent',
    'browser.windows.update',
  ]);
});

// The AI and date panels can't get there.
it('closes tabs in one place, after saving them to the trash', () => {
  expect(code.match(/tabs\.remove\(/g)).toHaveLength(1);
  expect(code.indexOf('await addToTrash(')).toBeGreaterThan(-1);
  expect(code.indexOf('await addToTrash(')).toBeLessThan(code.indexOf('tabs.remove('));
  const users = readdirSync('entrypoints/review').filter(
    (name) =>
      /\.tsx$/.test(name) &&
      readFileSync(`entrypoints/review/${name}`, 'utf8').includes('deleteTabs'),
  );
  expect(users).toEqual(['App.tsx']);
});

// Chrome can crash after `tabGroups.move` takes a group to another window.
it('only moves a group inside its own window', () => {
  const moves = [...code.matchAll(/tabGroups\.move\([^,]+, (.*?)\);/g)].map(([, to]) => to);
  expect(moves).toEqual(['{ index: position }']);
});

it('only updates a tab or window to show it', () => {
  const updates = [...code.matchAll(/\.(?:tabs|windows)\.update\([^,]+, (.*?)\);/g)].map(
    ([, change]) => change,
  );
  expect(new Set(updates)).toEqual(new Set(['{ active: true }', '{ focused: true }']));
});

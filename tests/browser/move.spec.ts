/// <reference types="chrome" />
import { expect, test } from '@playwright/test';
import {
  bar, context, layout, lineWith, move, openInFirstWindow, openWindows, section, site, tick, undo,
  useTestBrowser, worker,
} from './setup';

useTestBrowser();

test('groups tabs from two windows, then puts them back', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Hotel');
  await tick(page, 'Window 1 (this one)', 'Select Recipe');
  await tick(page, 'Window 2', 'Select Flights');
  await expect(bar(page)).toContainText('3 tabs selected from 2 windows');
  await page.screenshot({ path: 'test-results/move-light.png' });

  await move(page, 'New group in: Window 2', 'Trip');
  const second = await lineWith('Inbox');
  expect(second.filter((tab) => tab.includes('[Trip')).map((tab) => tab.split(' ')[0]).sort()).toEqual(
    ['Flights?utm_source=mail', 'Hotel', 'Recipe'],
  );
  await expect(section(page, 'Window 2').locator('.label', { hasText: 'Trip' }).first()).toBeVisible();

  await undo(page);
  expect(await layout()).toEqual(before);
});

test('adds tabs to a group in another window', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Recipe');
  await tick(page, 'Window 1 (this one)', 'Select Visa');
  await move(page, 'Read later');
  const grouped = (await lineWith('Inbox')).filter((tab) => tab.includes('[Read later purple]'));
  expect(grouped).toHaveLength(4);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('keeps a group together when all of it moves to a window', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select group Japan');
  await tick(page, 'Window 1 (this one)', 'Select Recipe');
  await move(page, 'Move to: Window 2');
  expect((await lineWith('Inbox')).slice(-4)).toEqual([
    'Flights [Japan red]', 'Hotel [Japan red]', 'Visa [Japan red]', 'Recipe [ green]',
  ]);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('rebuilds a window that closed because all its tabs moved', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 2', 'Select all of window 2');
  await move(page, 'New group in: Window 1', 'All');
  expect(await layout()).toHaveLength(1);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('moves tabs to a new window without leaving a blank tab', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Hotel');
  await tick(page, 'Window 2', 'Select Flights');
  await move(page, 'Move to: A new window');
  expect(await layout()).toContainEqual(['Hotel', 'Flights?utm_source=mail']);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('keeps what you typed in a page, and keeps sleeping tabs asleep', async () => {
  const form = await context.newPage();
  await form.goto(`${site}/Form`);
  await form.evaluate(() => (document.body.innerHTML = '<input id="note">'));
  await form.fill('#note', 'half-written');
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    const [first] = (await chrome.windows.getAll()).sort((a, b) => a.id! - b.id!);
    await chrome.tabs.move(tab!.id!, { windowId: first!.id!, index: -1 });
  }, `${site}/Form`);
  const page = await openInFirstWindow();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Form');
  await tick(page, 'Window 1 (this one)', 'Select Visa');
  // Chrome gives Visa a new ID here, after it was ticked.
  const sleep = (name: string) =>
    worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      await chrome.tabs.discard(tab!.id!);
    }, `${site}/${name}`);
  await sleep('Visa');
  await expect(bar(page)).toContainText('2 tabs selected');
  const before = await layout();
  await move(page, 'Read later');
  expect(await lineWith('Inbox')).toContain('Visa asleep [Read later purple]');
  expect(await form.inputValue('#note')).toBe('half-written');
  await undo(page);
  expect(await layout()).toEqual(before);

  // A moved tab that falls asleep before you undo still goes back.
  await tick(page, 'Window 1 (this one)', 'Select Hotel');
  await move(page, 'Read later');
  await sleep('Hotel');
  await undo(page);
  expect(await layout()).toEqual(before.map((line) => line.map((tab) => tab.replace('Hotel', 'Hotel asleep'))));
});

test('leaves pinned tabs alone and skips tabs closed in the meantime', async () => {
  const change = (name: string, what: 'pin' | 'close') =>
    worker.evaluate(
      async ({ url, what }) => {
        const [tab] = await chrome.tabs.query({ url });
        if (what === 'pin') await chrome.tabs.update(tab!.id!, { pinned: true });
        else await chrome.tabs.remove(tab!.id!);
      },
      { url: `${site}/${name}`, what },
    );
  await change('Recipe', 'pin');
  const page = await openInFirstWindow();
  await openWindows(page);
  const first = section(page, 'Window 1 (this one)');
  await expect(first.getByRole('checkbox', { name: 'Select Recipe', exact: true })).toBeDisabled();
  await tick(page, 'Window 1 (this one)', 'Select all of window 1');
  await expect(bar(page)).toContainText('5 tabs selected');
  await change('Hotel', 'close');
  await move(page, 'Move to: Window 2');
  await expect(bar(page).getByRole('status')).toHaveText(
    'Moved 4 tabs. 1 tab closed or pinned in the meantime.',
  );
  expect(await lineWith('Recipe')).toEqual(['Recipe pinned', 'review.html']);
});

test('undoes random moves exactly, and never loses a tab', async () => {
  test.setTimeout(240_000);
  // Same "random" choices every run, so a failure can be repeated.
  let seed = Number(process.env.SEED ?? 7);
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  await worker.evaluate(async () => {
    const [group] = await chrome.tabGroups.query({ title: 'Japan' });
    await chrome.tabGroups.update(group!.id, { collapsed: true });
  });
  const page = await openInFirstWindow();
  const names = (lines: string[][]) => lines.flat().map((tab) => tab.replace(/ \[.*/, '')).sort();

  for (let round = 0; round < 40; round++) {
    const before = await layout();
    // Open every window's section.
    await page.locator('details', { hasText: /^Window/ }).evaluateAll((all) => {
      for (const section of all) (section as HTMLDetailsElement).open = true;
    });
    const boxes = page.locator('.section', { hasText: /^Window/ }).locator('.row input:enabled');
    const count = await boxes.count();
    for (let i = 0; i < count; i++) if (random(3) === 0) await boxes.nth(i).check();
    if (!(await bar(page).getByLabel('Where to put them').isVisible())) await boxes.first().check();

    const options = bar(page).locator('option:not([value=""])');
    const option = options.nth(random(await options.count()));
    const to = await option.innerText();
    await bar(page).getByLabel('Where to put them').selectOption(await option.getAttribute('value'));
    await bar(page).getByRole('button', { name: 'Move', exact: true }).click();
    await expect(bar(page).getByRole('status')).toHaveText(/^(Moved|Nothing moved)/);
    await expect(bar(page).getByLabel('Where to put them')).toBeHidden();
    const after = await layout();
    expect(names(after), `round ${round}: ${to}`).toEqual(names(before));

    const undoButton = bar(page).getByRole('button', { name: 'Undo' });
    // Every third move stays, so later rounds start from new arrangements.
    if (round % 3 !== 0 && (await undoButton.isVisible())) {
      await undo(page);
      expect(await layout(), `round ${round}: ${to}`).toEqual(before);
    }
    await bar(page).getByRole('button', { name: 'Dismiss' }).click();
  }
});

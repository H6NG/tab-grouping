/// <reference types="chrome" />
import { expect, test, type Page } from '@playwright/test';
import { context, layout, lineWith, openInFirstWindow, undo, useTestBrowser } from './setup';

useTestBrowser();

/** Months since each tab was opened. Chrome itself has no way to fake this. */
const AGES = { Hotel: 6, Recipe: 6, Visa: 9, 'Rail pass': 3, Flights: 3 };
const open = async () => {
  await context.addInitScript((ages) => {
    if (!globalThis.chrome?.tabs) return;
    const query = chrome.tabs.query.bind(chrome.tabs) as (q: object) => Promise<chrome.tabs.Tab[]>;
    (chrome.tabs as { query: unknown }).query = async (q: object) =>
      (await query(q)).map((tab) => {
        const months = (ages as Record<string, number>)[tab.title ?? ''];
        if (!months) return tab;
        const date = new Date();
        date.setDate(15);
        date.setMonth(date.getMonth() - months);
        return { ...tab, lastAccessed: date.getTime() + tab.index };
      });
  }, AGES);
  const page = await openInFirstWindow();
  await page.getByRole('button', { name: 'Group by date' }).click();
  return page;
};
const panel = (page: Page) => page.getByRole('region', { name: 'Group by date' });
const month = (ago: number) => {
  const date = new Date();
  date.setDate(15);
  date.setMonth(date.getMonth() - ago);
  return `${date.toLocaleString('en-US', { month: 'short' })} ${date.getFullYear()}`;
};
/** Without the colors, which Chrome picks. */
const plain = (line: string[]) => line.map((tab) => tab.replace(/ \w+\]$/, ']'));

test('sorts everything into one window, oldest first, and undoes it', async () => {
  const page = await open();
  const before = await layout();
  await panel(page).getByLabel('Leave groups that have a name').uncheck();
  await panel(page).getByLabel('Where').selectOption({ label: 'Bring everything to Window 1 (this one)' });
  await page.screenshot({ path: 'test-results/date.png' });
  expect(await layout()).toEqual(before);
  await panel(page).getByRole('button', { name: /^Apply/ }).click();
  await expect(page.getByText(/^Moved/)).toBeVisible();
  await expect(panel(page)).toBeHidden();

  const line = plain(await lineWith('Recipe'));
  expect(line.slice(0, 7)).toEqual([
    'review.html', 'Visa', `Hotel [${month(6)}]`, `Recipe [${month(6)}]`,
    `Flights [${month(3)}]`, `Flights?utm_source=mail [${month(3)}]`, `Rail pass [${month(3)}]`,
  ]);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('leaves named groups alone and keeps windows separate by default', async () => {
  const page = await open();
  const before = await layout();
  await expect(panel(page)).toContainText(`${month(6)}: 1 tab, stays outside a group`);
  await expect(panel(page)).not.toContainText(month(9));
  await panel(page).getByRole('button', { name: /^Apply/ }).click();
  await expect(page.getByText(/^Moved/)).toBeVisible();
  const after = (await layout()).flat();
  for (const tab of before.flat().filter((tab) => /\[(Japan|japan|Read later)/.test(tab))) {
    expect(after).toContain(tab);
  }
  await undo(page);
  expect(await layout()).toEqual(before);
});

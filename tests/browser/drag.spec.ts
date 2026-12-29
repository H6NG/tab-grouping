import { expect, test, type Page } from '@playwright/test';
import { bar, layout, lineWith, openInFirstWindow, openWindows, section, tick, undo, useTestBrowser } from './setup';

useTestBrowser();

const first = (page: Page) => section(page, 'Window 1 (this one)');
const second = (page: Page) => section(page, 'Window 2');
const row = (page: Page, title: string) => first(page).locator('.row', { hasText: title }).first();

/** Drags with the mouse. `to` may only show up once the drag has started. */
const drag = async (page: Page, from: ReturnType<Page['locator']>, to: ReturnType<Page['locator']>) => {
  await from.hover();
  await page.mouse.down();
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 12, { steps: 4 });
  await expect(page.getByRole('group', { name: 'Drop tabs here' })).toBeVisible();
  await to.hover();
  await to.hover();
  // A group listed in several sections lights up in each of them.
  await expect(page.locator('[data-over]').first()).toBeVisible();
  await page.mouse.up();
  await expect(page.getByRole('group', { name: 'Drop tabs here' })).toBeHidden();
};
const drops = (page: Page) => page.getByRole('group', { name: 'Drop tabs here' });

test('drags one tab into a group in another window', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await drag(page, row(page, 'Recipe'), second(page).locator('.group'));
  await expect(bar(page).getByRole('status')).toHaveText('Moved 1 tab.');
  expect(await lineWith('Inbox')).toContain('Recipe [Read later purple]');
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('drags everything you ticked, using the bar', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Hotel');
  await tick(page, 'Window 2', 'Select Flights');
  await row(page, 'Hotel').hover();
  await drag(page, row(page, 'Hotel'), drops(page).getByText('japan ✈️'));
  await expect(bar(page).getByRole('status')).toHaveText('Moved 2 tabs.');
  expect((await lineWith('Rail pass')).filter((tab) => tab.includes('[japan ✈️ blue]'))).toHaveLength(3);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('drags a whole group by its name to another window', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await drag(page, first(page).locator('h3').first(), drops(page).getByText('Window 2'));
  await expect(bar(page).getByRole('status')).toHaveText('Moved 3 tabs.');
  expect((await lineWith('Inbox')).slice(-3)).toEqual(['Flights [Japan red]', 'Hotel [Japan red]', 'Visa [Japan red]']);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('drags a tab out of its group', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await drag(page, row(page, 'Hotel'), drops(page).getByText('Window 1'));
  await expect(bar(page).getByRole('status')).toHaveText('Moved 1 tab.');
  expect(await lineWith('Recipe')).toContain('Hotel');
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('asks for a name when you drop on New group', async () => {
  const page = await openInFirstWindow();
  await openWindows(page);
  await drag(page, row(page, 'Recipe'), drops(page).getByText('New group…'));
  await expect(bar(page).getByLabel('Group name')).toBeFocused();
  await page.keyboard.type('Cooking');
  await page.keyboard.press('Enter');
  await expect(bar(page).getByRole('status')).toHaveText('Moved 1 tab.');
  expect((await layout()).flat().some((tab) => tab.startsWith('Recipe [Cooking'))).toBe(true);
});

test('changes nothing when you drop somewhere else', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await row(page, 'Hotel').hover();
  await page.mouse.down();
  await page.getByRole('heading', { name: 'Your tabs' }).hover();
  await page.getByRole('heading', { name: 'Your tabs' }).hover();
  await page.mouse.up();
  await expect(drops(page)).toBeHidden();
  expect(await layout()).toEqual(before);
});

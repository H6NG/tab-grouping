import { expect, test, type Page } from '@playwright/test';
import { bar, context, layout, lineWith, openInFirstWindow, openWindows, section, site, tick, undo, useTestBrowser, worker } from './setup';

useTestBrowser();

const trash = (page: Page) => section(page, 'Trash');
const row = (page: Page, window: string, title: string) =>
  section(page, window).locator('.row', { hasText: title }).first();
const status = (page: Page) => bar(page).getByRole('status');
const remove = (page: Page) => bar(page).getByRole('button', { name: 'Delete', exact: true }).click();
const titles = async () => (await layout()).flat().join('|');

const drag = async (page: Page, from: ReturnType<Page['locator']>, to: string) => {
  await from.hover();
  await page.mouse.down();
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 12, { steps: 4 });
  const target = page.getByRole('group', { name: 'Drop tabs here' }).getByText(to, { exact: true });
  await target.hover();
  await target.hover();
  await expect(page.locator('[data-over]').first()).toBeVisible();
  await page.mouse.up();
};

test('deletes ticked tabs, a whole group and a whole window, and undoes it exactly', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Recipe');
  await tick(page, 'Window 1 (this one)', 'Select group Japan');
  await tick(page, 'Window 2', 'Select all of window 2');
  await remove(page);
  await expect(status(page)).toHaveText('Deleted 7 tabs.');
  expect(await layout()).toHaveLength(1);
  await expect(trash(page).locator('.count')).toHaveText('7');
  await undo(page);
  expect(await layout()).toEqual(before);
  await expect(trash(page).locator('.count')).toHaveText('None');
});

test('keeps the trash after the page is closed, and puts a tab back in its group', async () => {
  let page = await openInFirstWindow();
  await openWindows(page);
  await page.getByRole('button', { name: 'Delete Hotel' }).first().click();
  await expect(status(page)).toHaveText('Deleted 1 tab.');
  expect(await titles()).not.toContain('Hotel');
  await page.close();

  page = await openInFirstWindow();
  await trash(page).locator('summary').click();
  await page.screenshot({ path: 'test-results/trash.png', fullPage: true });
  await page.getByRole('button', { name: 'Put back Hotel' }).click();
  await expect(status(page)).toHaveText('Put back 1 tab.');
  expect(await titles()).toContain('Hotel [Japan red]');
  await expect(trash(page).locator('.count')).toHaveText('None');
});

test('drags a tab to the trash and out again into another window’s group', async () => {
  const page = await openInFirstWindow();
  await openWindows(page);
  await drag(page, row(page, 'Window 1 (this one)', 'Recipe'), 'Trash');
  await expect(status(page)).toHaveText('Deleted 1 tab.');
  expect(await titles()).not.toContain('Recipe');

  await trash(page).locator('summary').click();
  await drag(page, trash(page).locator('.row', { hasText: 'Recipe' }), 'Read later');
  await expect(status(page)).toHaveText('Put back 1 tab.');
  expect(await lineWith('Inbox')).toContain('Recipe [Read later purple]');
});

test('drags several ticked tabs out of the trash into a new named group', async () => {
  const page = await openInFirstWindow();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Hotel');
  await tick(page, 'Window 1 (this one)', 'Select Recipe');
  await remove(page);
  await expect(status(page)).toHaveText('Deleted 2 tabs.');
  await trash(page).locator('summary').click();
  await trash(page).getByRole('checkbox', { name: 'Select Hotel in the trash' }).check();
  await trash(page).getByRole('checkbox', { name: 'Select Recipe in the trash' }).check();
  await drag(page, trash(page).locator('.row', { hasText: 'Hotel' }), 'New group…');
  await bar(page).getByLabel('Group name').fill('Rescued');
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText('Moved 2 tabs.');
  const all = await titles();
  expect(all).toContain('Hotel [Rescued');
  expect(all).toContain('Recipe [Rescued');
});

test('puts back many tabs asleep, and empties the trash for good', async () => {
  const page = await openInFirstWindow();
  await worker.evaluate(async (site) => {
    const windowId = (await chrome.windows.create({ url: `${site}/Old 0` }))!.id!;
    for (let i = 1; i < 14; i++) await chrome.tabs.create({ windowId, url: `${site}/Old ${i}`, active: false });
  }, site);
  await expect.poll(() => worker.evaluate(async () => (await chrome.tabs.query({ status: 'loading' })).length)).toBe(0);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await section(page, 'Window 3').locator('summary').click();
  await tick(page, 'Window 3', 'Select all of window 3');
  await remove(page);
  await expect(status(page)).toHaveText('Deleted 14 tabs.', { timeout: 20_000 });
  await trash(page).locator('summary').click();
  await page.getByRole('button', { name: 'Put back all' }).click();
  await expect(status(page)).toHaveText('Put back 14 tabs.', { timeout: 30_000 });
  expect((await titles()).match(/Old \d+ asleep/g)).toHaveLength(14);

  // Their window is gone, so they're in this one.
  await section(page, 'Window 1 (this one)').locator('summary').click();
  await page.getByRole('button', { name: 'Delete Old 3', exact: true }).first().click();
  await expect(status(page)).toHaveText('Deleted 1 tab.');
  await trash(page).locator('summary').click();
  await page.getByRole('button', { name: 'Empty trash' }).click();
  await expect(trash(page).locator('.count')).toHaveText('None');
  expect(await worker.evaluate(async () => (await chrome.storage.local.get('trash')).trash)).toEqual([]);
});

test('keeps a tab when you answer Cancel to “Leave site?”', async () => {
  const form = context.pages().find((page) => page.url().endsWith('/Recipe'))!;
  await form.evaluate(() => {
    document.body.innerHTML = '<textarea></textarea>';
    addEventListener('beforeunload', (event) => event.preventDefault());
  });
  await form.bringToFront();
  await form.locator('textarea').click();
  await form.keyboard.type('unsaved');
  let asked = 0;
  form.on('dialog', (dialog) => {
    asked++;
    void dialog.dismiss();
  });
  const page = await openInFirstWindow();
  await openWindows(page);
  await tick(page, 'Window 1 (this one)', 'Select Recipe');
  await tick(page, 'Window 1 (this one)', 'Select Hotel');
  await remove(page);
  await expect(status(page)).toContainText('Deleted 1 tab.', { timeout: 10_000 });
  await expect(status(page)).toContainText('1 tab still open');
  expect(asked).toBe(1);
  expect(await titles()).toContain('Recipe');
  expect(await form.locator('textarea').inputValue()).toBe('unsaved');
  // It isn't deleted, so it isn't listed.
  await expect(trash(page).locator('.count')).toHaveText('1');
});

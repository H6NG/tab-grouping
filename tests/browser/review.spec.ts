/// <reference types="chrome" />
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ID, context, everything, openInFirstWindow, openReview, section, site, total, useTestBrowser, worker } from './setup';

useTestBrowser();

test('shows numbers that match the browser and changes nothing', async () => {
  const before = await everything();
  const errors: string[] = [];
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (entry) => entry.type() === 'error' && errors.push(entry.text()));
  await page.goto(`chrome-extension://${ID}/review.html`);

  await expect(total(page, 'Tabs')).toHaveText(String(before.tabs.length));
  await expect(total(page, 'Groups')).toHaveText('4');
  await expect(total(page, 'Windows')).toHaveText('2');
  await expect(total(page, 'Not in a group')).toHaveText('2');

  await expect(section(page, 'Duplicates').locator('.count')).toHaveText('1');
  await expect(section(page, 'Empty tabs').locator('.count')).toHaveText('1');
  await expect(section(page, 'Groups with the same name').locator('.count')).toHaveText('1');
  await expect(section(page, 'Groups with 2 tabs or fewer').locator('.count')).toHaveText('3');
  await expect(section(page, 'Groups with no name').locator('.count')).toHaveText('1');

  for (const summary of await page.locator('summary').all()) await summary.click();
  // A page title is shown as text and never runs.
  await expect(page.getByText('<img src=x onerror=alert(1)>').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/review-light.png', fullPage: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: 'test-results/review-dark.png', fullPage: true });

  expect(errors).toEqual([]);
  expect(await everything()).toEqual(before);
});

test('goes to a tab in another window when you click it', async () => {
  const page = await openReview();
  await section(page, 'Duplicates').locator('summary').click();
  await section(page, 'Duplicates').getByRole('button', { name: /Read later/ }).click();
  await expect
    .poll(() =>
      worker.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        return tab?.url;
      }),
    )
    .toBe(`${site}/Flights?utm_source=mail`);
});

test('says so when the tab is already closed', async () => {
  const page = await openReview();
  await section(page, 'Groups with no name').locator('summary').click();
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.tabs.remove(tab!.id!);
  }, `${site}/Recipe`);
  await page.getByRole('button', { name: /^Recipe/ }).click();
  await expect(page.getByRole('status')).toContainText('already closed');
  await expect(total(page, 'Groups')).toHaveText('3');
});

test('counts sleeping tabs without waking them', async () => {
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.tabs.discard(tab!.id!);
  }, `${site}/Visa`);
  const page = await openReview();
  await expect(total(page, 'Asleep')).toHaveText('1');
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(total(page, 'Asleep')).toHaveText('1');
});

test('exports the list without private address parts', async () => {
  // Chrome shows the address as the title of a page that has none.
  const untitled = await context.newPage();
  await untitled.goto(`${site}/untitled?email=x&name=Jean%20SECRET`);
  const page = await openReview();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export list' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^tab-list-\d{4}-\d\d-\d\d\.json$/);
  const text = await readFile(await download.path(), 'utf8');
  const list = JSON.parse(text);
  expect(list.tabs).toHaveLength(10);
  expect(list.groups).toHaveLength(4);
  expect(text).not.toMatch(/SECRET|mail\.example|utm_source/);
});

test('the toolbar button reuses the page even when Chrome put it to sleep', async () => {
  const found = await worker.evaluate(async (url) => {
    const pages = async () => (await chrome.tabs.query({})).filter((tab) => tab.url === url);
    const tab = await chrome.tabs.create({ url, active: false });
    await new Promise((done) => setTimeout(done, 1000));
    await chrome.tabs.discard(tab.id!);
    const asleep = (await pages())[0]!.discarded;
    (chrome.action.onClicked as unknown as { dispatch(): void }).dispatch();
    await new Promise((done) => setTimeout(done, 1000));
    return { asleep, count: (await pages()).length };
  }, `chrome-extension://${ID}/review.html`);
  expect(found).toEqual({ asleep: true, count: 1 });
});

test('the toolbar button opens one page and reuses it', async () => {
  const before = await everything();
  const click = () =>
    worker.evaluate(() =>
      // Same event Chrome sends when you click the button.
      (chrome.action.onClicked as unknown as { dispatch(): void }).dispatch(),
    );
  const pages = () => context.pages().filter((page) => page.url().endsWith('/review.html')).length;
  await click();
  await expect.poll(pages).toBe(1);
  await context.pages().find((page) => page.url().endsWith('/review.html'))!.waitForLoadState();
  await click();
  await new Promise((done) => setTimeout(done, 500));
  expect(pages()).toBe(1);
  expect((await everything()).groups).toEqual(before.groups);
});

test('opens and closes all sections under a heading', async () => {
  const page = await openInFirstWindow();
  const open = page.locator('details.section[open]');
  await page.getByRole('button', { name: 'Open all: Your windows' }).click();
  await expect(open).toHaveCount(2);
  await expect(section(page, 'Window 2').locator('.row').first()).toBeVisible();
  await page.screenshot({ path: 'test-results/open-all.png' });
  // They stay open when the list is read again.
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(open).toHaveCount(2);
  await page.getByRole('button', { name: 'Close all: Your windows' }).click();
  await expect(open).toHaveCount(0);
  await page.getByRole('button', { name: 'Open all: What could be cleaned up' }).click();
  await expect(section(page, 'Duplicates')).toHaveAttribute('open');
  await expect(section(page, 'Window 2')).not.toHaveAttribute('open');
});

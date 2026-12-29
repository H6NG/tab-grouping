/// <reference types="chrome" />
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';

const EXTENSION = path.resolve('dist/chrome-mv3');
export const ID = 'pcbhpihlablhjjddncookbnkjecnolci';

let server: Server;
export let site: string;
export let context: BrowserContext;
export let worker: Worker;

/** Call this in each test file. Every test then gets a new browser with made-up tabs. */
export function useTestBrowser() {
  test.beforeAll(async () => {
    // Each address becomes the page's title: /Flights shows a page called "Flights".
    server = createServer((request, response) => {
      const title = decodeURIComponent(new URL(request.url!, 'http://x').pathname.slice(1));
      response.setHeader('content-type', 'text/html; charset=utf-8');
      if (title === 'untitled') return void response.end('<p>No title</p>');
      response.end(`<title>${title.replace(/</g, '&lt;')}</title>`);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    site = `http://tabs.example:${(server.address() as AddressInfo).port}`;
  });
  test.afterAll(() => void server.close());

  test.beforeEach(async () => {
    context = await chromium.launchPersistentContext('', {
      // Set CHROME_PATH to test in another version, such as the one you use.
      ...(process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: 'chromium' }),
      acceptDownloads: true,
      headless: true,
      viewport: { width: 1000, height: 1100 },
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
        '--host-resolver-rules=MAP *.example 127.0.0.1',
      ],
    });
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

    // 2 windows, 9 tabs, 4 groups. Two groups are both called "japan" in effect.
    await worker.evaluate(async (site) => {
      const open = async (windowId: number, name: string) =>
        (await chrome.tabs.create({ windowId, url: `${site}/${name}`, active: false })).id!;
      const group = async (windowId: number, title: string, color: string, names: string[]) => {
        const tabIds: number[] = [];
        for (const name of names) tabIds.push(await open(windowId, name));
        const groupId = await chrome.tabs.group({
          tabIds: tabIds as [number, ...number[]],
          createProperties: { windowId },
        });
        await chrome.tabGroups.update(groupId, { title, color: color as 'blue' });
      };
      const first = (await chrome.windows.getCurrent()).id!;
      await group(first, 'Japan', 'red', ['Flights', 'Hotel', 'Visa']);
      await group(first, 'japan ✈️', 'blue', ['Rail pass']);
      await group(first, '', 'green', ['Recipe']);
      const second = (await chrome.windows.create({ url: `${site}/Inbox me@mail.example?token=SECRET` }))!.id!;
      await group(second, 'Read later', 'purple', ['Flights?utm_source=mail', '<img src=x onerror=alert(1)>']);
    }, site);
    await expect
      .poll(() => worker.evaluate(async () => (await chrome.tabs.query({ status: 'loading' })).length))
      .toBe(0);
  });
  test.afterEach(() => context.close());
}

export const everything = () =>
  worker.evaluate(async (own) => {
    const tabs = (await chrome.tabs.query({})).filter((tab) => !tab.url!.startsWith(own));
    return {
      tabs: tabs.map(({ id, windowId, index, groupId, url, pinned, discarded }) => ({
        id, windowId, index, groupId, url, pinned, discarded,
      })),
      groups: (await chrome.tabGroups.query({})).sort((a, b) => a.id - b.id),
    };
  }, `chrome-extension://${ID}/`);

export const openReview = async (): Promise<Page> => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${ID}/review.html`);
  await expect(page.getByRole('heading', { name: 'Your tabs' })).toBeVisible();
  return page;
};
export const section = (page: Page, title: string) =>
  page.locator('.section').filter({ has: page.getByText(title, { exact: true }) });
export const total = (page: Page, label: string) =>
  page.locator('.total').filter({ has: page.locator('dt', { hasText: label }) }).locator('.value');

/** Opens the page in window 1, like clicking the toolbar button there. */
export const openInFirstWindow = async (): Promise<Page> => {
  const opened = context.waitForEvent('page', (page) => page.url().endsWith('/review.html'));
  await worker.evaluate(async (url) => {
    const [first] = (await chrome.windows.getAll()).sort((a, b) => a.id! - b.id!);
    await chrome.tabs.create({ windowId: first!.id, url });
  }, `chrome-extension://${ID}/review.html`);
  const page = await opened;
  page.setDefaultTimeout(5000);
  await expect(page.getByRole('heading', { name: 'Your tabs' })).toBeVisible();
  return page;
};

/** Each window as a line of tabs, left to right. Leaves out IDs, which change on undo. */
export const layout = () =>
  worker.evaluate(async () => {
    const groups = new Map((await chrome.tabGroups.query({})).map((group) => [group.id, group]));
    const windows = await chrome.windows.getAll({ populate: true });
    return windows
      .map(({ tabs }) =>
        tabs!.map((tab) => {
          const group = groups.get(tab.groupId);
          const name = decodeURIComponent(tab.url!.replace(/^.*?:\/\/[^/]*\//, ''));
          const suffix = (tab.pinned ? ' pinned' : '') + (tab.discarded ? ' asleep' : '');
          if (!group) return name + suffix;
          return `${name}${suffix} [${group.title} ${group.color}${group.collapsed ? ' folded' : ''}]`;
        }),
      )
      .sort((a, b) => a.join().localeCompare(b.join()));
  });

export const bar = (page: Page) => page.getByRole('form', { name: 'Move tabs' });
export const openWindows = async (page: Page, titles = ['Window 1 (this one)', 'Window 2']) => {
  for (const title of titles) {
    await section(page, title).locator('summary').click();
  }
};
export const tick = (page: Page, window: string, label: string) =>
  section(page, window).getByRole('checkbox', { name: label, exact: true }).check();
export const move = async (page: Page, to: string, name?: string) => {
  const select = bar(page).getByLabel('Where to put them');
  const value = await select.locator('option').filter({ hasText: to }).first().getAttribute('value');
  await select.selectOption(value);
  if (name) await bar(page).getByLabel('Group name').fill(name);
  await bar(page).getByRole('button', { name: 'Move', exact: true }).click();
  await expect(bar(page).getByRole('status')).toContainText('Moved');
};
export const undo = async (page: Page) => {
  await bar(page).getByRole('button', { name: 'Undo' }).click();
  await expect(bar(page).getByRole('status')).toHaveText('Everything is back where it was.');
};
export const lineWith = async (text: string) =>
  (await layout()).find((line) => line.some((tab) => tab.includes(text)))!;

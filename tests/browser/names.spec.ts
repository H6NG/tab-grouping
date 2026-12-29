import { expect, test, type Page } from '@playwright/test';
import { bar, layout, openInFirstWindow, openWindows, section, tick, undo, useTestBrowser, worker } from './setup';

useTestBrowser();

const name = async (page: Page, button: string, text: string, key = 'Enter') => {
  await page.getByRole('button', { name: button }).click();
  await expect(page.getByRole('textbox', { name: /^Name of window/ })).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press(key);
};

test('names a window, uses the name everywhere, and removes it again', async () => {
  const page = await openInFirstWindow();
  const before = await layout();
  await expect(section(page, 'Window 2')).toBeVisible();
  await name(page, 'Add name to window 2', 'My work stuff');
  const named = section(page, 'My work stuff (window 2)');
  await expect(named).toBeVisible();
  // Typing spaces or pressing Enter doesn't open the section.
  await expect(named).not.toHaveAttribute('open');
  await name(page, 'Add name to window 1', 'Trips');
  await expect(section(page, 'Trips (this window)')).toBeVisible();
  await page.screenshot({ path: 'test-results/names.png' });

  await name(page, 'Rename window 1', 'Nope', 'Escape');
  await expect(section(page, 'Trips (this window)')).toBeVisible();

  await page.getByRole('button', { name: 'Group by date' }).click();
  await expect(page.getByRole('region', { name: 'Group by date' }).getByRole('combobox')).toContainText('Bring everything to My work stuff (window 2)');

  await page.getByRole('button', { name: 'Rename window 2' }).click();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(section(page, 'Window 2')).toBeVisible();
  expect(await layout()).toEqual(before);
});

test('remembers names after the page closes, after a restart, and after undo', async () => {
  let page = await openInFirstWindow();
  await name(page, 'Add name to window 2', 'Work');
  await expect(section(page, 'Work (window 2)')).toBeVisible();
  await page.close();

  // What a restart does: this storage is emptied and every window has a new ID.
  await worker.evaluate(async () => {
    await chrome.storage.session.clear();
    const { names } = await chrome.storage.local.get<{ names: { windowId: number }[] }>('names');
    names![0]!.windowId = 1;
    await chrome.storage.local.set({ names });
  });
  page = await openInFirstWindow();
  await expect(section(page, 'Work (window 2)')).toBeVisible();

  await openWindows(page, ['Work (window 2)']);
  await tick(page, 'Work (window 2)', 'Select all of window 2');
  await bar(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(bar(page).getByRole('status')).toHaveText('Deleted 3 tabs.');
  await expect(section(page, 'Work (window 2)')).toHaveCount(0);
  await undo(page);
  await expect(section(page, 'Work (window 2)')).toBeVisible();
});

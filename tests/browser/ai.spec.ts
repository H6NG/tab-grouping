/// <reference types="chrome" />
import { expect, test, type Page } from '@playwright/test';
import { context, layout, openInFirstWindow, site, undo, useTestBrowser, worker } from './setup';

useTestBrowser();

const KEY = 'sk-ant-made-up-key-for-tests';
const panel = (page: Page) => page.getByRole('region', { name: 'Group with AI' });

interface Sent {
  model: string;
  messages: { content: string }[];
}
type Reply = (
  tabs: { tab: number; title: string }[],
  groups: { group: number; name: string }[],
) => { status?: number; body: object };

/** Answers in place of Claude, so no test ever sends or costs anything. */
const fakeClaude = async (reply: Reply) => {
  const calls: { key?: string; body: Sent; text: string }[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const text = route.request().postData() ?? '';
    const body = JSON.parse(text) as Sent;
    calls.push({ key: route.request().headers()['authorization'], body, text });
    const question = JSON.parse(body.messages[0]!.content);
    const { status = 200, body: answer } = reply(question.tabs, question.groups);
    await route.fulfill({ status, headers, json: answer });
  });
  return calls;
};
const message = (groups: object[]) => ({
  id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify({ groups }) }],
  usage: { input_tokens: 5000, output_tokens: 1000 },
});
const open = async (page: Page) => {
  await page.getByRole('button', { name: 'Group with AI' }).click();
  await panel(page).getByLabel('Claude API key').fill(KEY);
  await panel(page).getByRole('button', { name: 'Save key' }).click();
};

test('suggests groups, applies your changes and undoes them', async () => {
  const calls = await fakeClaude((tabs, groups) => {
    const number = (title: string) => tabs.find((tab) => tab.title === title)!.tab;
    return {
      body: message([
        { existing: groups.find(({ name }) => name === 'Japan')!.group, name: 'x', about: 'The trip to Japan', tabs: [number('Rail pass'), ...tabs.filter((tab) => tab.title === 'Flights').map(({ tab }) => tab)] },
        { existing: null, name: 'Mixed', about: 'Other things', tabs: [number('Recipe'), number('<img src=x onerror=alert(1)>')] },
      ]),
    };
  });
  const page = await openInFirstWindow();
  const before = await layout();
  await open(page);
  await panel(page).getByText(/What will be sent/).click();
  await page.screenshot({ path: 'test-results/ai-before.png' });
  expect(calls).toHaveLength(0);
  await panel(page).getByRole('button', { name: 'Ask Claude' }).click();

  await expect(panel(page)).toContainText('The trip to Japan');
  await expect(panel(page)).toContainText('This cost about $0.04');
  await page.screenshot({ path: 'test-results/ai-after.png' });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.key).toBe(`Bearer ${KEY}`);
  expect(calls[0]!.body.model).toBe('claude-opus-5-6');
  expect(calls[0]!.text).not.toMatch(/SECRET|mail\.example|utm_source/);
  expect(await layout()).toEqual(before);

  await panel(page).getByLabel('Name of the new group').fill('Cooking');
  await panel(page).getByRole('button', { name: 'Apply: move 4 tabs' }).click();
  await expect(page.getByText('Moved 4 tabs.')).toBeVisible();
  await expect(panel(page)).toBeHidden();
  const after = (await layout()).flat();
  expect(after.filter((tab) => tab.includes('[Japan red]'))).toHaveLength(5);
  expect(after.filter((tab) => tab.includes('[Cooking'))).toHaveLength(2);
  await undo(page);
  expect(await layout()).toEqual(before);
});

test('moves only what stays ticked, even if a tab falls asleep first', async () => {
  await fakeClaude((tabs) => ({
    body: message([{ existing: null, name: 'All', about: '', tabs: tabs.map(({ tab }) => tab) }]),
  }));
  const page = await openInFirstWindow();
  await open(page);
  await panel(page).getByRole('button', { name: 'Ask Claude' }).click();
  await panel(page).getByRole('checkbox', { name: /Visa/ }).uncheck();
  await worker.evaluate(async (url) => {
    const [tab] = await chrome.tabs.query({ url });
    await chrome.tabs.discard(tab!.id!);
  }, `${site}/Hotel`);
  await panel(page).getByRole('button', { name: /^Apply/ }).click();
  await expect(page.getByText(/^Moved/)).toBeVisible();
  const after = (await layout()).flat();
  expect(after).toContain('Visa [Japan red]');
  expect(after.some((tab) => tab.startsWith('Hotel asleep [All'))).toBe(true);
});

test('explains a wrong key, and forgets the key when you ask', async () => {
  const calls = await fakeClaude(() => ({
    status: 401,
    body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
  }));
  const page = await openInFirstWindow();
  const before = await layout();
  await open(page);
  await expect(page.getByText(KEY)).toHaveCount(0);
  await panel(page).getByRole('button', { name: 'Ask Claude' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('didn’t accept this API key');
  expect(calls).toHaveLength(1);
  expect(await layout()).toEqual(before);

  const saved = () => worker.evaluate(async () => (await chrome.storage.local.get('apiKey')).apiKey);
  expect(await saved()).toBe(KEY);
  await panel(page).getByRole('button', { name: 'Remove API key' }).click();
  await expect(panel(page).getByLabel('Claude API key')).toBeVisible();
  await expect.poll(saved).toBe('');
});

test('leaves out sites you list, and can’t reach any other address', async () => {
  await fakeClaude(() => ({ body: message([]) }));
  const page = await openInFirstWindow();
  await open(page);
  await expect(panel(page).getByText('What will be sent: 8 tabs')).toBeVisible();
  await panel(page).getByLabel('Never send tabs from these sites').fill('tabs.example');
  await expect(panel(page).getByText('What will be sent: 0 tabs')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Ask Claude' })).toBeDisabled();

  const blocked = await page.evaluate(async (url) => {
    const violation = new Promise((done) =>
      document.addEventListener('securitypolicyviolation', (event) => done(event.effectiveDirective)),
    );
    await fetch(url).catch(() => {});
    return violation;
  }, `${site}/x`);
  expect(blocked).toBe('connect-src');
});

test('applies and undoes random suggestions exactly, and never loses a tab', async () => {
  test.setTimeout(240_000);
  // Same "random" choices every run, so a failure can be repeated.
  let seed = Number(process.env.SEED ?? 7);
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  await fakeClaude((tabs) => {
    const groups = [0, 1, 2].map((i) => ({
      existing: random(2) ? 1 + random(4) : null, name: `Group ${i}`, about: '', tabs: [] as number[],
    }));
    for (const { tab } of tabs) if (random(4)) groups[random(3)]!.tabs.push(tab);
    return { body: message(groups) };
  });
  const page = await openInFirstWindow();
  await open(page);
  const names = (lines: string[][]) => lines.flat().map((tab) => tab.replace(/ \[.*/, '')).sort();
  let applied = 0;
  for (let round = 0; round < 25; round++) {
    const before = await layout();
    if (!(await panel(page).isVisible())) await page.getByRole('button', { name: 'Group with AI' }).click();
    await panel(page).getByRole('button', { name: 'Ask Claude' }).click();
    await panel(page).getByRole('button', { name: 'Back' }).waitFor();
    const apply = panel(page).getByRole('button', { name: /^Apply/ });
    if (!(await apply.isVisible())) {
      await panel(page).getByRole('button', { name: 'Back' }).click();
      continue;
    }
    await apply.click();
    await expect(page.getByText(/^Moved/)).toBeVisible();
    await expect(panel(page)).toBeHidden();
    applied++;
    expect(names(await layout()), `round ${round}`).toEqual(names(before));
    if (round % 3 !== 0) {
      await undo(page);
      expect(await layout(), `round ${round}`).toEqual(before);
    }
    await page.getByRole('button', { name: 'Dismiss' }).click();
  }
  expect(applied).toBeGreaterThan(15);
});

for (const where of ['Window 1 (this one)', 'a new window']) {
  test(`brings everything together in ${where}, sorted, and undoes it`, async () => {
    await fakeClaude((tabs, groups) => {
      const number = (title: string) => tabs.find((tab) => tab.title === title)!.tab;
      return {
        body: message([
          { existing: groups.find(({ name }) => name === 'Read later')!.group, name: 'x', about: '', tabs: [number('Rail pass')] },
          { existing: null, name: 'Mixed', about: '', tabs: [number('Recipe'), number('Visa')] },
        ]),
      };
    });
    const page = await openInFirstWindow();
    const before = await layout();
    await open(page);
    await panel(page).getByRole('button', { name: 'Ask Claude' }).click();
    const select = panel(page).getByRole('combobox');
    await select.selectOption({ label: `Bring everything to ${where}` });
    await expect(panel(page)).toContainText('6 tabs not listed below come along too');
    if (where === 'a new window') await page.screenshot({ path: 'test-results/ai-where.png', fullPage: true });
    await panel(page).getByRole('button', { name: 'Apply: move 9 tabs' }).click();
    await expect(page.getByText(/^Moved/)).toBeVisible();

    // The new window leaves this page on its own in the old one.
    const line = (await layout()).find((tabs) => tabs.length > 1)!;
    expect(line.filter((tab) => !tab.includes('review.html'))).toHaveLength(9);
    expect(line.filter((tab) => tab.includes('[Read later purple]'))).toHaveLength(3);
    expect(line.filter((tab) => tab.includes('[Mixed'))).toHaveLength(2);
    expect(line.filter((tab) => tab.includes('[Japan red]'))).toHaveLength(2);
    expect(await layout()).toHaveLength(where === 'a new window' ? 2 : 1);
    await undo(page);
    expect(await layout()).toEqual(before);
  });
}

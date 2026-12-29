import { describe, expect, it } from 'vitest';
import { DEFAULT_LEFT_OUT, prepare, readAnswer } from '../lib/ai';
import type { GroupInfo, Inventory, TabInfo } from '../lib/inventory';

const tab = (id: number, address: string, over: Partial<TabInfo> = {}): TabInfo => ({
  id, windowId: 1, index: id, title: `Page ${id}`, address, groupId: null, active: false,
  pinned: false, splitView: false, audible: false, sleeping: false, lastOpened: 0, ...over,
});
const group = (id: number, name: string, over: Partial<GroupInfo> = {}): GroupInfo => ({
  id, windowId: 1, name, color: 'red', collapsed: false, shared: false, ...over,
});
const inventory = (tabs: TabInfo[], groups: GroupInfo[] = []): Inventory => ({
  takenAt: 0, ownWindowId: 1, tabs, groups,
});

describe('prepare', () => {
  it('leaves out private, local, empty and unmovable tabs', () => {
    const tabs = [
      tab(1, 'https://a.example/x'),
      tab(2, 'https://mail.google.com/mail/u/0'),
      tab(3, 'https://www.mybank.example/account'),
      ...['http://localhost:3000/', 'http://192.168.1.1/', 'http://[::1]/', 'http://nas/', 'http://nas.local/',
        'file:///Users/me/taxes.pdf', 'chrome://settings/', 'about:blank', 'nonsense',
      ].map((address, i) => tab(10 + i, address)),
      tab(30, 'https://a.example/pinned', { pinned: true }),
      tab(31, 'https://a.example/shared', { groupId: 9 }),
      tab(32, 'https://notmybank.example/'),
    ];
    const { tabIds } = prepare(
      inventory(tabs, [group(9, 'Team', { shared: true })]), tabs,
      `${DEFAULT_LEFT_OUT}, https://mybank.example/login`,
    );
    expect(tabIds).toEqual([1, 32]);
  });

  it('sends no Chrome IDs, emails or private address parts', () => {
    const tabs = [
      tab(501, 'https://a.example/x?token=SECRET#SECRET', { title: 'Hi me@mail.example', groupId: 77, windowId: 900 }),
      tab(502, 'https://a.example/y'),
    ];
    const { question } = prepare(inventory(tabs, [group(77, 'For me@mail.example'), group(78, 'Unused')]), tabs, '');
    expect(question).toEqual({
      groups: [{ group: 1, name: 'For [email]' }],
      tabs: [
        { tab: 1, title: 'Hi [email]', address: 'https://a.example/x', window: 1, group: 1 },
        { tab: 2, title: 'Page 502', address: 'https://a.example/y', window: 2, group: null },
      ],
    });
  });
});

describe('readAnswer', () => {
  const all = [
    tab(11, 'https://a.example/1', { groupId: 70 }), tab(12, 'https://a.example/2'), tab(13, 'https://a.example/3'),
    tab(14, 'https://a.example/4', { groupId: 71 }), tab(15, 'https://a.example/5', { groupId: 71 }),
  ];
  const now = inventory(all, [group(70, 'Trip'), group(71, '', { color: 'green' })]);
  const read = (groups: unknown) => readAnswer(JSON.stringify({ groups }), prepare(now, all, ''), now);

  it('adds to a group you have, keeps its name and skips tabs already in it', () => {
    expect(read([{ existing: 1, name: 'Better name', about: 'Travel', tabs: [1, 2] }])).toEqual([
      { groupId: 70, name: 'Trip', color: 'red', tabIds: [12], about: 'Travel' },
    ]);
  });
  it('ignores made-up numbers, repeats and groups of one', () => {
    expect(read([
      { existing: 99, name: 'A', about: '', tabs: [2, 2, 3, 0, -1, 2.5, 99, 'x', null] },
      { existing: null, name: 'B', about: '', tabs: [3, 1] },
      { existing: 1, name: 'C', about: '', tabs: [] },
      null, 'text', {},
    ])).toEqual([{ groupId: null, name: 'A', color: undefined, tabIds: [12, 13], about: '' }]);
  });
  it('names a group that had no name, with all its tabs', () => {
    expect(read([{ existing: 2, name: 'Recipes', about: '', tabs: [4] }])).toEqual([
      { groupId: null, name: 'Recipes', color: 'green', tabIds: [14, 15], about: '' },
    ]);
  });
  it('keeps names short, on one line and without hidden characters', () => {
    const [one] = read([{ existing: null, name: ` a\n\u202eb ${'c'.repeat(99)}`, about: 5, tabs: [2, 3] }]);
    expect(one!.name).toBe(`a b ${'c'.repeat(36)}`);
    expect(one!.about).toBe('');
  });
  it.each(['', 'not json', 'null', '[]', '{"groups":5}'])('says so when the answer is %j', (text) => {
    expect(() => readAnswer(text, prepare(now, all, ''), now)).toThrow('wasn’t usable');
  });
});

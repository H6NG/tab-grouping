import { browser } from 'wxt/browser';

/** Tabs you deleted here, kept on this computer so you can open them again. */
export interface TrashItem {
  key: string;
  title: string;
  address: string;
  /** Milliseconds since 1970. */
  deletedAt: number;
  /** Where it was. These may be gone by the time you put it back. */
  tabId: number;
  windowId: number;
  group: { id: number; name: string; color: string } | null;
}

export const TRASH_DAYS = 30;
const TRASH_MAX = 1000;
const DAY = 86_400_000;

/** Tab IDs are used again after Chrome restarts, so the time is part of the key. */
export const trashKey = (deletedAt: number, tabId: number) => `${deletedAt}-${tabId}`;

/** What stays: the newest items first, up to 30 days old. */
export function keepRecent(items: TrashItem[], now: number): TrashItem[] {
  return items
    .filter((item) => now - item.deletedAt < TRASH_DAYS * DAY)
    .sort((a, b) => b.deletedAt - a.deletedAt)
    .slice(0, TRASH_MAX);
}

export async function readTrash(): Promise<TrashItem[]> {
  const { trash = [] } = await browser.storage.local.get<{ trash?: TrashItem[] }>('trash');
  const kept = keepRecent(trash, Date.now());
  if (kept.length < trash.length) await browser.storage.local.set({ trash: kept });
  return kept;
}

export async function addToTrash(items: TrashItem[]): Promise<void> {
  const trash = keepRecent([...items, ...(await readTrash())], Date.now());
  await browser.storage.local.set({ trash });
}

export async function removeFromTrash(keys: Set<string>): Promise<void> {
  const trash = (await readTrash()).filter((item) => !keys.has(item.key));
  await browser.storage.local.set({ trash });
}

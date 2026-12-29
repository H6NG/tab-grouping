import { browser } from 'wxt/browser';
import { isEmptyPage, pageKey } from './address';
import type { Inventory } from './inventory';

/**
 * A name you gave a window. Chrome doesn't show extensions its own window names,
 * and window IDs change when Chrome restarts. So the pages are saved too, to
 * recognize the window by.
 */
export interface WindowName {
  windowId: number;
  name: string;
  pages: string[];
  /** Milliseconds since 1970. */
  seenAt: number;
}

const KEEP_MS = 30 * 86_400_000;

/**
 * Finds the window each name belongs to. `sameSession` means Chrome hasn't
 * restarted since the names were saved, so the IDs still count.
 */
export function matchNames(
  names: WindowName[],
  windows: Map<number, string[]>,
  sameSession: boolean,
): Map<number, WindowName> {
  const found = new Map<number, WindowName>();
  if (sameSession) {
    for (const name of names) if (windows.has(name.windowId)) found.set(name.windowId, name);
  }
  const placed = new Set(found.values());
  names
    .filter((name) => !placed.has(name))
    .flatMap((name) =>
      [...windows]
        // Undo can rebuild a window, and new windows get higher IDs. An older
        // window can't be this one, even if all its tabs were moved there.
        .filter(([id]) => !sameSession || id > name.windowId)
        .map(([id, pages]) => ({ id, name, score: overlap(name.pages, pages) })),
    )
    .filter(({ score }) => score > 0.5)
    .sort((a, b) => b.score - a.score)
    .forEach(({ id, name }) => {
      if (found.has(id) || placed.has(name)) return;
      found.set(id, name);
      placed.add(name);
    });
  return found;
}

/** Shared pages as a part of all pages, from 0 to 1. */
function overlap(a: string[], b: string[]): number {
  const all = new Set([...a, ...b]);
  const inB = new Set(b);
  return all.size === 0 ? 0 : new Set(a.filter((page) => inB.has(page))).size / all.size;
}

// One at a time, so that a refresh can't overwrite a name you're just saving.
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
}

/** The name of each window that has one. Pass `rename` to change one; an empty name removes it. */
export function windowNames(
  { tabs, takenAt }: Inventory,
  rename?: { windowId: number; name: string },
): Promise<Map<number, string>> {
  return inTurn(async () => {
    const { names = [] } = await browser.storage.local.get<{ names?: WindowName[] }>('names');
    if (names.length === 0 && !rename) return new Map();

    // Chrome empties this storage when it closes.
    const { running } = await browser.storage.session.get<{ running?: boolean }>('running');
    await browser.storage.session.set({ running: true });

    const windows = new Map<number, string[]>();
    for (const tab of tabs) {
      const pages = windows.get(tab.windowId) ?? [];
      if (!isEmptyPage(tab.address)) pages.push(pageKey(tab.address));
      windows.set(tab.windowId, pages);
    }
    const found = matchNames(names, windows, running === true);
    const placed = new Set(found.values());
    const result = new Map([...found].map(([id, { name }]) => [id, name]));
    if (rename?.name) result.set(rename.windowId, rename.name);
    else if (rename) result.delete(rename.windowId);

    const saved = [
      ...[...result].map(([windowId, name]) => ({
        windowId,
        name,
        pages: windows.get(windowId) ?? [],
        seenAt: takenAt,
      })),
      // The window may come back with Undo or after a restart.
      ...names.filter((name) => !placed.has(name) && takenAt - name.seenAt < KEEP_MS),
    ];
    await browser.storage.local.set({ names: saved });
    return result;
  });
}

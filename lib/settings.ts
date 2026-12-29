import { browser } from 'wxt/browser';
import { DEFAULT_LEFT_OUT } from './ai';

export interface Settings {
  /** Your Claude API key. Stays in this extension's storage and is never synced. */
  apiKey: string;
  /** Sites whose tabs are never sent to Claude. */
  leaveOut: string;
}

export async function readSettings(): Promise<Settings> {
  const saved = await browser.storage.local.get<Partial<Settings>>(['apiKey', 'leaveOut']);
  return { apiKey: saved.apiKey ?? '', leaveOut: saved.leaveOut ?? DEFAULT_LEFT_OUT };
}

export async function saveSettings(change: Partial<Settings>): Promise<void> {
  await browser.storage.local.set(change);
}

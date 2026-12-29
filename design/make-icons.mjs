// Turns the logo into the sizes Chrome needs. Run: node design/make-icons.mjs
import { copyFile, readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage();
for (const size of [16, 24, 32, 48, 64, 96, 128, 256, 512]) {
  const file = size === 16 ? 'logo-small.svg' : 'logo.svg';
  const svg = await readFile(new URL(file, import.meta.url), 'utf8');
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg}`);
  // The largest is for a store page or a document, so it isn't put in the extension.
  const path = size === 512 ? 'design/logo-512.png' : `public/icon/${size}.png`;
  await page.screenshot({ path, omitBackground: true });
}
await browser.close();
await copyFile(new URL('logo.svg', import.meta.url), 'public/logo.svg');

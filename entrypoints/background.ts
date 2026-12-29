import { browser } from 'wxt/browser';
import { goToTab } from '../lib/inventory';

export default defineBackground(() => {
  browser.action.onClicked.addListener(async () => {
    const page = browser.runtime.getURL('/review.html');
    // Go back to the page if it's already open, instead of adding another tab.
    const tabs = await browser.tabs.query({});
    const open = tabs.find((tab) => tab.url === page);
    if (open?.id !== undefined && (await goToTab(open.id))) return;
    await browser.tabs.create({ url: page });
  });
});

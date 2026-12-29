<p align="center">
  <img src="design/logo.svg" alt="Tab cleanup logo: three colored tabs lined up on one card" width="128" height="128">
</p>

<h1 align="center">Tab cleanup</h1>

<p align="center">A Chrome extension that turns too many tabs in too many windows into a few clear groups.</p>

Click its button in the Chrome toolbar and a page opens with every tab, group and window you have. From there you can see what's worth cleaning up, and sort it by hand, by date or with AI.

## What it does

- **Shows the mess:** how many tabs, windows and groups you have, and which tabs are duplicates, empty or not opened for 30 or 90 days. It also finds tiny groups, groups with no name and groups that share a name.
- **Moves tabs between windows:** drag tabs or whole groups, or tick several and move them together.
- **Groups by date:** sorts tabs from oldest to newest, by when you last switched to them.
- **Groups with AI:** Claude suggests groups by topic, using your own API key. You can change them before anything moves.
- **Deletes tabs, with a trash:** deleted tabs stay in a list for 30 days, and you can drag them back out.
- **Undoes the last change:** this also rebuilds groups and windows that disappeared.

It only closes tabs that you delete yourself. The AI and date buttons never close any. What's planned next is in [PLAN.md](PLAN.md).

## Privacy

Everything stays on your computer, including the trash, unless you click **Ask Claude**. Then the titles and addresses listed under "What will be sent" go to the Claude API, and nowhere else. It never reads what's on your pages.

## Install

You need Node.js 22 or later.

1. Run `npm install`, then `npm run build`.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist/chrome-mv3` folder.
4. Click the puzzle-piece icon in the toolbar and pin **Tab cleanup**.

Click the button to open the page. After a new build, click the reload arrow on the extension's card.

Chrome will say the extension can "Read your browsing history" and "View and manage your tab groups". The first is Chrome's wording for reading tab titles and addresses.

## Move and group tabs

Drag a tab, or a group by its name, onto another group or window. While you drag, a bar at the bottom lists every window and group. If the tab is ticked, everything you ticked comes along.

Or without dragging:

1. Open a window's section under **Your windows** and tick tabs or whole groups. You can tick tabs from several windows.
2. In the bar at the bottom, choose a new group, an existing group or a window.
3. Click **Move**. **Undo** puts everything back.

## Name a window

Click **Add name** next to a window to call it something like "Work". Names are optional and show only on this page, because Chrome doesn't let extensions change its own window names. They're saved on your computer. After Chrome restarts, a window is recognized by its pages, so one that changed a lot can lose its name.

## Delete tabs

- Click **×** next to a tab, or tick several and click **Delete** in the bar at the bottom.
- Or drag them to **Trash**, which appears in the bar while you drag.
- Under **What could be cleaned up**, you can tick all extra copies or all old tabs at once.

To get a tab back, open the **Trash** section and drag it onto a window or group. **Put back** returns it to its old group or window, or to this window if those are gone.

A tab from the trash loads again from its address. Its back button history and anything you typed in it are gone. If a page asks "Leave site?", choose Cancel to keep it. Tabs that Chrome might not open again, such as local files, are left open.

The trash keeps up to 1,000 tabs for 30 days. **Empty trash** removes them for good.

## Group by date

Click **Group by date** to sort tabs by when you last switched to them, oldest first: one group for each of the last 4 weeks and one for each month before that. You see the result before you click **Apply**, and **Undo** works here too. Chrome doesn't record when a tab was first opened.

Groups that have a name are left alone unless you untick that option or tick their tabs.

## Group with AI

Click **Group with AI**, paste your own [Claude API key](https://platform.claude.com/keys/api-keys) and click **Ask Claude**. You see its suggestions first and can change them. Nothing moves until you click **Apply**, and **Undo** works here too.

- Tick tabs first to use only those. Otherwise it uses all of them.
- **Where** can bring everything into one window, including the tabs Claude didn't sort. Tabs you can't tick stay where they are.
- "What will be sent" lists exactly which titles and addresses go to Claude. Sites on the "never send" list are left out.
- Usage is billed to your API account. The page shows the cost each time.
- The key is stored unencrypted in the extension's storage on your computer. Use a key with an expiry date and a low spending limit.

## Limits

Undo covers the last change only, and only while the page stays open. You can't tick pinned tabs, tabs in split view or tabs in groups shared with other people.

## Development

| Command | What it does |
| --- | --- |
| `npm run dev` | Opens a separate Chrome with live reload |
| `npm test` | Runs the quick tests |
| `npm run test:browser` | Builds, then tests in a real browser (first run `npx playwright install chromium`) |
| `npm run typecheck` | Checks types |
| `node design/make-icons.mjs` | Redraws the icons after you change the logo in `design/` |

To run the browser tests in another version of Chrome, set `CHROME_PATH` to a [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) program. `SEED` changes the random moves that one of the tests makes.

Never commit an exported tab list. Files named `tab-list-*.json` are ignored by git.

## License

[MIT](LICENSE)

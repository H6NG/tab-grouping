import type { TabInfo } from './inventory';

export interface DateGroup {
  name: string;
  /** Oldest first. */
  tabs: TabInfo[];
}

const WEEKS = 4;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Sorts tabs by when you last opened them, oldest first: one group for each of
 * the last 4 weeks, and one for each month before that. The names hold a date
 * instead of "last week", so they stay true. Tabs without a date are left out.
 */
export function groupByDate(tabs: TabInfo[], now: number): DateGroup[] {
  // Setting the day keeps this right when the clocks change.
  const firstWeek = monday(now);
  firstWeek.setDate(firstWeek.getDate() - 7 * (WEEKS - 1));

  const dated = tabs
    .flatMap((tab) => {
      // The tab showing in a window counts as open now.
      const time = tab.active ? now : tab.lastOpened;
      return time === null ? [] : [{ tab, time }];
    })
    .sort((a, b) => a.time - b.time);

  const groups: DateGroup[] = [];
  for (const { tab, time } of dated) {
    const day = time >= firstWeek.getTime() ? monday(time) : new Date(time);
    const month = MONTHS[day.getMonth()];
    const name =
      time >= firstWeek.getTime()
        ? `Week of ${day.getDate()} ${month}`
        : `${month} ${day.getFullYear()}`;
    const last = groups.at(-1);
    if (last?.name === name) last.tabs.push(tab);
    else groups.push({ name, tabs: [tab] });
  }
  return groups;
}

function monday(time: number): Date {
  const day = new Date(time);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}

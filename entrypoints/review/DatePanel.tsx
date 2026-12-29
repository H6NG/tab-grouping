import { useEffect, useRef, useState } from 'react';
import { siteName } from '../../lib/address';
import { groupByDate } from '../../lib/dates';
import { movableTabs, type Inventory, type TabInfo } from '../../lib/inventory';
import type { Lineup } from '../../lib/move';
import { windowLabel, type Report } from '../../lib/report';
import { tabCount } from './MoveBar';
import { stillThere, Where } from './Where';

/** Shows tabs by when you last opened them. Nothing moves until you click Apply. */
export function DatePanel(props: {
  inventory: Inventory;
  report: Report;
  /** Ticked tabs. When there are none, all tabs are used. */
  chosen: TabInfo[];
  busy: boolean;
  onApply: (lineups: Lineup[]) => void;
  onClose: () => void;
}) {
  const { inventory, report, chosen, busy, onApply, onClose } = props;
  const [keepNamed, setKeepNamed] = useState(true);
  /** "each", "new" or a window ID. */
  const [where, setWhere] = useState('each');
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    // In braces, because Chrome returns a promise here and React would take it for a cleanup.
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, []);

  const movable = movableTabs(inventory);
  const named = new Set(inventory.groups.filter((group) => group.name).map((group) => group.id));
  const tabs =
    chosen.length > 0
      ? chosen
      : inventory.tabs.filter(
          (tab) =>
            movable.has(tab.id) &&
            !(keepNamed && tab.groupId !== null && named.has(tab.groupId)),
        );

  const place = stillThere(where, report);
  const parts =
    place === 'each'
      ? report.windows.map((window) => ({
          windowId: window.id as number | null,
          title: windowLabel(window),
          groups: groupByDate(
            tabs.filter((tab) => tab.windowId === window.id),
            inventory.takenAt,
          ),
        }))
      : [
          {
            windowId: place === 'new' ? null : Number(place),
            title: '',
            groups: groupByDate(tabs, inventory.takenAt),
          },
        ];
  const filled = parts.filter((part) => part.groups.length > 0);
  const count = filled.flatMap((part) => part.groups).reduce((sum, { tabs }) => sum + tabs.length, 0);

  return (
    <section className="ai" aria-label="Group by date" ref={panel}>
      <div className="ai-head">
        <h2>Group by date</h2>
        <button type="button" className="plain" onClick={onClose}>
          Close
        </button>
      </div>
      <p>
        Sorts {chosen.length > 0 ? 'the tabs you ticked' : 'your tabs'} by when you last switched to
        them, oldest first. Chrome doesn’t record when a tab was first opened. Nothing moves until
        you click Apply.
      </p>
      <Where
        report={report}
        ownWindowId={inventory.ownWindowId}
        each="Keep each window separate"
        value={place}
        onChange={setWhere}
      />
      {chosen.length === 0 && (
        <label className="all">
          <input
            type="checkbox"
            checked={keepNamed}
            onChange={(event) => setKeepNamed(event.target.checked)}
          />
          Leave groups that have a name as they are
        </label>
      )}

      {filled.map((part) => (
        <div key={part.windowId}>
          {part.title && <h3 className="part">{part.title}</h3>}
          {part.groups.map(({ name, tabs }) => (
            <details className="sent" key={name}>
              <summary>
                {name}: {tabCount(tabs.length)}
                {tabs.length === 1 && ', stays outside a group'}
              </summary>
              <ul>
                {tabs.map((tab) => (
                  <li key={tab.id}>
                    {tab.title} <span className="quiet">{siteName(tab.address)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ))}
      {count === 0 && <p>There are no tabs to sort with these settings.</p>}

      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={busy || count === 0}
          onClick={() =>
            onApply(
              filled.map(({ windowId, groups }) => ({
                windowId,
                groups: groups.map(({ name, tabs }) => ({ name, tabIds: tabs.map((tab) => tab.id) })),
              })),
            )
          }
        >
          Apply: sort {tabCount(count)}
        </button>
      </div>
    </section>
  );
}

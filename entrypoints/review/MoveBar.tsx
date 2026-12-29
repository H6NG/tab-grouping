import { useState } from 'react';
import type { TabInfo } from '../../lib/inventory';
import type { Destination } from '../../lib/move';
import { windowLabel, type Report } from '../../lib/report';

/** The bar at the bottom: where to put the ticked tabs, then the result and Undo. */
export function MoveBar(props: {
  chosen: TabInfo[];
  report: Report;
  ownWindowId: number | null;
  busy: boolean;
  result?: string;
  /** The picked option, such as "group:12" or "newGroup:new". */
  picked: string;
  onPick: (value: string) => void;
  onMove: (to: Destination) => void;
  onDelete: () => void;
  onClear: () => void;
  onUndo?: () => void;
  onDismiss: () => void;
}) {
  const { chosen, report, ownWindowId, busy, result, picked, onPick } = props;
  const { onMove, onDelete, onClear, onUndo, onDismiss } = props;
  const [name, setName] = useState('');

  const windows = report.windows.map((window) => {
    const showing = window.tabs.find((tab) => tab.active)?.title;
    const known = window.name || window.id === ownWindowId || !showing;
    return {
      id: String(window.id),
      label: windowLabel(window, ownWindowId) + (known ? '' : ` (${showing})`),
    };
  });
  windows.push({ id: 'new', label: 'A new window' });
  // Adding a tab to a shared group would show it to other people.
  const groups = report.groups.filter((group) => !group.shared);
  const windowNumber = (id: number) => report.windows.find((window) => window.id === id)?.number;

  // The window or group you picked may be gone by now.
  const [kind, id] = picked.split(':');
  const stillThere =
    kind === 'group'
      ? groups.some((group) => String(group.id) === id)
      : windows.some((window) => window.id === id);
  const choice = stillThere ? picked : '';

  const submit = () => {
    if (!choice) return;
    const windowId = id === 'new' ? null : Number(id);
    if (kind === 'group') onMove({ kind, groupId: Number(id) });
    else if (kind === 'newGroup') onMove({ kind, windowId, name: name.trim() });
    else onMove({ kind: 'window', windowId });
    onPick('');
    setName('');
  };

  const from = new Set(chosen.map((tab) => tab.windowId)).size;

  if (chosen.length === 0 && !result) return null;
  return (
    <form
      className="bar"
      aria-label="Move tabs"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {result && (
        <>
          <p role="status">{result}</p>
          <div className="actions">
            {onUndo && (
              <button type="button" disabled={busy} onClick={onUndo}>
                Undo
              </button>
            )}
            <button type="button" disabled={busy} onClick={onDismiss}>
              Dismiss
            </button>
          </div>
        </>
      )}
      {chosen.length > 0 && (
        <>
          <p>
            <strong>{tabCount(chosen.length)} selected</strong>
            {from > 1 && ` from ${from} windows`}
          </p>
          <select
            aria-label="Where to put them"
            value={choice}
            disabled={busy}
            onChange={(event) => onPick(event.target.value)}
          >
            <option value="">Where to put them…</option>
            <optgroup label="Make a new group in">
              {windows.map((window) => (
                <option key={window.id} value={`newGroup:${window.id}`}>
                  New group in: {window.label}
                </option>
              ))}
            </optgroup>
            {groups.length > 0 && (
              <optgroup label="Add to a group">
                {groups.map((group) => (
                  <option key={group.id} value={`group:${group.id}`}>
                    {group.name || `No name, starts with ${group.tabs[0]!.title}`} (
                    {tabCount(group.tabs.length)}, window {windowNumber(group.windowId)})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Only move to a window">
              {windows.map((window) => (
                <option key={window.id} value={`window:${window.id}`}>
                  Move to: {window.label}
                </option>
              ))}
            </optgroup>
          </select>
          {choice && kind === 'newGroup' && (
            <input
              aria-label="Group name"
              autoFocus
              placeholder="Group name (optional)"
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          )}
          <div className="actions">
            <button type="submit" className="primary" disabled={busy || !choice}>
              {busy ? 'Working…' : 'Move'}
            </button>
            <button
              type="button"
              className="danger-text"
              disabled={busy}
              onClick={onDelete}
            >
              Delete
            </button>
            <button type="button" disabled={busy} onClick={onClear}>
              Clear
            </button>
          </div>
        </>
      )}
    </form>
  );
}

export const tabCount = (count: number) => `${count} ${count === 1 ? 'tab' : 'tabs'}`;

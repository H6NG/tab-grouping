import type { HTMLAttributes } from 'react';
import { siteName } from '../../lib/address';
import { TRASH_DAYS, type TrashItem } from '../../lib/trash';
import { tabCount } from './MoveBar';

/** The list inside the Trash section. */
export function Trash(props: {
  items: TrashItem[];
  picked: Set<string>;
  busy: boolean;
  onPick: (keys: Set<string>) => void;
  draggable: (item: TrashItem) => HTMLAttributes<HTMLElement>;
  onPutBack: (items: TrashItem[]) => void;
  onForget: (items: TrashItem[]) => void;
}) {
  const { items, picked, busy, onPick, draggable, onPutBack, onForget } = props;
  const ticked = items.filter((item) => picked.has(item.key));
  const some = ticked.length > 0;
  const affected = some ? ticked : items;

  const toggle = (key: string) => {
    const keys = new Set(ticked.map((item) => item.key));
    if (!keys.delete(key)) keys.add(key);
    onPick(keys);
  };

  return (
    <>
      <ul>
        {items.map((item) => (
          <li className="row" key={item.key} {...draggable(item)}>
            <input
              type="checkbox"
              aria-label={`Select ${item.title} in the trash`}
              disabled={busy}
              checked={picked.has(item.key)}
              onChange={() => toggle(item.key)}
            />
            <div className="tab" title={item.address}>
              <span className="title">{item.title}</span>
              <span className="notes">
                {item.group && (
                  <span className="label" data-color={item.group.color}>
                    {item.group.name || 'No name'}
                  </span>
                )}
                <span>
                  {siteName(item.address)} · deleted {when(item.deletedAt)}
                </span>
              </span>
            </div>
            <button
              type="button"
              className="plain back"
              aria-label={`Put back ${item.title}`}
              disabled={busy}
              onClick={() => onPutBack([item])}
            >
              Put back
            </button>
          </li>
        ))}
      </ul>
      <div className="actions trash-actions">
        <button type="button" disabled={busy} onClick={() => onPutBack(affected)}>
          Put back {some ? tabCount(ticked.length) : 'all'}
        </button>
        <button
          type="button"
          className="danger-text"
          disabled={busy}
          onClick={() => onForget(affected)}
        >
          {some ? `Delete ${tabCount(ticked.length)} for good` : 'Empty trash'}
        </button>
      </div>
      <p className="quiet">
        The trash is stored only on this computer. Tabs leave it after {TRASH_DAYS} days.
      </p>
    </>
  );
}

const when = (time: number) =>
  new Date(time).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

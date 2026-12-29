import type { HTMLAttributes } from 'react';
import type { Destination } from '../../lib/move';
import { windowLabel, type Report } from '../../lib/report';
import { tabCount } from './MoveBar';

/** Makes an element accept dragged tabs. */
export type DropTarget = (key: string, onDrop: () => void) => HTMLAttributes<HTMLElement>;

/** Shown while you drag, so every window and group is within reach. */
export function DropBar(props: {
  count: number;
  report: Report;
  dropTarget: DropTarget;
  onMove: (to: Destination) => void;
  onNewGroup: () => void;
  /** Not there while you drag something out of the trash. */
  onTrash?: () => void;
}) {
  const { count, report, dropTarget, onMove, onNewGroup, onTrash } = props;
  return (
    <div className="bar drops" role="group" aria-label="Drop tabs here">
      <p>
        <strong>Drop {tabCount(count)} on:</strong>
      </p>
      {onTrash && (
        <span className="drop trash" {...dropTarget('bar-trash', onTrash)}>
          Trash
        </span>
      )}
      <span className="drop" {...dropTarget('bar-new-group', onNewGroup)}>
        New group…
      </span>
      {report.windows.map((window) => (
        <span
          className="drop"
          key={window.id}
          {...dropTarget(`bar-window-${window.id}`, () =>
            onMove({ kind: 'window', windowId: window.id }),
          )}
        >
          {windowLabel(window)}
        </span>
      ))}
      <span
        className="drop"
        {...dropTarget('bar-new-window', () => onMove({ kind: 'window', windowId: null }))}
      >
        New window
      </span>
      {report.groups
        .filter((group) => !group.shared)
        .map((group) => (
          <span
            className="drop"
            data-color={group.color}
            key={group.id}
            {...dropTarget(`bar-group-${group.id}`, () => onMove({ kind: 'group', groupId: group.id }))}
          >
            {group.name || `No name (${group.tabs[0]!.title})`}
          </span>
        ))}
    </div>
  );
}

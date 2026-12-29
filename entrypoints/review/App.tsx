import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { siteName } from '../../lib/address';
import {
  goToTab,
  movableTabs,
  readInventory,
  type Inventory,
  type TabInfo,
} from '../../lib/inventory';
import {
  applyGroups,
  busiestWindow,
  deleteTabs,
  lineUp,
  moveTabs,
  onTabIdChange,
  recordArrangement,
  reopenTabs,
  restoreTabs,
  undoMove,
  withNewId,
  type Destination,
  type Gathering,
  type GroupPlan,
  type Lineup,
  type MoveRecord,
  type MoveResult,
} from '../../lib/move';
import {
  buildExport,
  buildReport,
  daysSinceOpened,
  OLD_DAYS,
  SMALL_GROUP_TABS,
  VERY_OLD_DAYS,
  windowLabel,
  type GroupWithTabs,
} from '../../lib/report';
import { windowNames } from '../../lib/names';
import { readTrash, removeFromTrash, type TrashItem } from '../../lib/trash';
import { AiPanel } from './AiPanel';
import { DatePanel } from './DatePanel';
import { DropBar, type DropTarget } from './DropBar';
import { MoveBar, tabCount } from './MoveBar';
import { Totals } from './Totals';
import { Trash } from './Trash';

export function App() {
  const [inventory, setInventory] = useState<Inventory | null>(null);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [lastMove, setLastMove] = useState<{ text: string; record?: MoveRecord } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState('');
  const [panel, setPanel] = useState<'ai' | 'date' | null>(null);
  const [names, setNames] = useState<Map<number, string>>(new Map());
  /** The window whose name you're typing. */
  const [naming, setNaming] = useState<number | null>(null);
  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [pickedTrash, setPickedTrash] = useState<Set<string>>(new Set());
  const [dragged, setDragged] = useState<{ tabIds: number[] } | { trash: TrashItem[] } | null>(
    null,
  );
  /** The drop target under the mouse. */
  const [over, setOver] = useState('');
  // Windows gain and lose focus during a move, which shouldn't reload a half-moved list.
  const working = useRef(false);
  const newIds = useRef(new Map<number, number>());

  const refresh = useCallback(async () => {
    if (working.current) return;
    try {
      const now = await readInventory();
      setNames(await windowNames(now));
      setInventory(now);
      setTrash(await readTrash());
      setMessage('');
    } catch (error) {
      setMessage(`Couldn't read your tabs: ${errorText(error)}`);
    }
  }, []);

  // Read again each time you come back to this tab or window.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    void refresh();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [refresh]);

  // A tab gets a new ID when Chrome puts it to sleep. Keep it selected and undoable.
  useEffect(
    () =>
      onTabIdChange((newId, oldId) => {
        newIds.current.set(oldId, newId);
        setSelected((ids) => new Set([...ids].map((id) => (id === oldId ? newId : id))));
        setLastMove(
          (last) =>
            last && { ...last, record: last.record && withNewId(last.record, newId, oldId) },
        );
        void refresh();
      }),
    [refresh],
  );

  const report = useMemo(() => inventory && buildReport(inventory, names), [inventory, names]);
  const movable = useMemo(() => inventory && movableTabs(inventory), [inventory]);

  if (!inventory || !report || !movable) {
    return <main>{message ? <p role="alert">{message}</p> : <p>Reading your tabs…</p>}</main>;
  }

  const groupsById = new Map(report.groups.map((group) => [group.id, group]));

  const open = async (tab: TabInfo) => {
    if (await goToTab(tab.id)) return;
    await refresh();
    setMessage('That tab is already closed. The list is up to date again.');
  };

  // Leaves out tabs that were closed after you ticked them.
  const chosen = inventory.tabs.filter((tab) => selected.has(tab.id) && movable.has(tab.id));
  const chosenIds = new Set(chosen.map((tab) => tab.id));

  const select = (tabs: TabInfo[], on: boolean) => {
    const ids = new Set(chosenIds);
    for (const { id } of tabs) {
      if (on && movable.has(id)) ids.add(id);
      else ids.delete(id);
    }
    setSelected(ids);
  };

  const run = async (work: () => Promise<void>) => {
    working.current = true;
    setBusy(true);
    setMessage('');
    try {
      await work();
    } finally {
      working.current = false;
      setBusy(false);
      await refresh();
    }
  };

  const change = (tabIds: Set<number>, work: () => Promise<MoveResult>) =>
    run(async () => {
      let record: MoveRecord | undefined;
      try {
        record = await recordArrangement(tabIds);
        const { moved, alreadyThere, unavailable } = await work();
        const text = [
          moved > 0 ? `Moved ${tabCount(moved)}.` : 'Nothing moved.',
          alreadyThere > 0 && `${tabCount(alreadyThere)} already there.`,
          unavailable > 0 && `${tabCount(unavailable)} closed or pinned in the meantime.`,
        ];
        setLastMove({ text: text.filter(Boolean).join(' '), record: moved > 0 ? record : undefined });
        setSelected(new Set());
      } catch (error) {
        setLastMove({ text: `The move stopped early: ${errorText(error)}`, record });
      }
    });
  const move = (tabIds: Set<number>, to: Destination) => change(tabIds, () => moveTabs(tabIds, to));
  const remove = (tabIds: Set<number>) =>
    run(async () => {
      let record: MoveRecord | undefined;
      try {
        const deletedAt = Date.now();
        record = { ...(await recordArrangement(tabIds)), deletedAt };
        const { closed, stillOpen, kept } = await deleteTabs(tabIds, deletedAt);
        const text = [
          closed > 0 ? `Deleted ${tabCount(closed)}.` : 'Nothing deleted.',
          stillOpen > 0 && `${tabCount(stillOpen)} still open, waiting for your answer in Chrome.`,
          kept > 0 && `${tabCount(kept)} left open, because Chrome might not open them again.`,
        ];
        // Undo also covers a tab that closes later, once you answer its question.
        const undoable = closed + stillOpen > 0;
        setLastMove({ text: text.filter(Boolean).join(' '), record: undoable ? record : undefined });
        setSelected(new Set([...chosenIds].filter((id) => !tabIds.has(id))));
      } catch (error) {
        setLastMove({ text: `Deleting stopped early: ${errorText(error)}`, record });
      }
    });
  /** `name` opens them in this window and lets you type a name for their new group. */
  const restore = (items: TrashItem[], to?: Destination | 'name') =>
    run(async () => {
      try {
        setLastMove({ text: 'Opening your tabs again…' });
        const own = inventory.ownWindowId;
        const opened = await restoreTabs(
          items,
          to === 'name' ? { kind: 'window', windowId: own } : to,
        );
        const missing = items.length - opened.size;
        const text = [
          `Put back ${tabCount(opened.size)}.`,
          missing > 0 && `${tabCount(missing)} couldn’t be opened, so they’re still in the trash.`,
        ];
        setLastMove({ text: text.filter(Boolean).join(' ') });
        setPickedTrash(new Set());
        if (to === 'name') {
          setSelected(opened);
          setPicked(`newGroup:${own}`);
        }
      } catch (error) {
        setLastMove({ text: `Putting back stopped early: ${errorText(error)}` });
      }
    });
  const forget = (items: TrashItem[]) =>
    run(async () => {
      await removeFromTrash(new Set(items.map((item) => item.key)));
      setPickedTrash(new Set());
      setLastMove(null);
    });
  // A tab that's still asking "Leave site?" is saved already, but not deleted yet.
  const openAddresses = new Map(inventory.tabs.map((tab) => [tab.id, tab.address]));
  const deleted = trash.filter((item) => openAddresses.get(item.tabId) !== item.address);

  const saveName = async (windowId: number, name: string) => {
    setNaming(null);
    try {
      setNames(await windowNames(inventory, { windowId, name: name.trim() }));
    } catch (error) {
      setMessage(`Couldn't save the name: ${errorText(error)}`);
    }
  };
  const applySuggestions = async (plans: GroupPlan[], gathering?: Gathering) => {
    const ids = gathering?.tabIds ?? plans.flatMap((plan) => plan.tabIds);
    await change(new Set(ids), () => applyGroups(plans, gathering));
    setPanel(null);
  };
  const applyDates = async (lineups: Lineup[]) => {
    const ids = lineups.flatMap(({ groups }) => groups.flatMap((group) => group.tabIds));
    await change(new Set(ids), () => lineUp(lineups));
    setPanel(null);
  };
  const currentId = (tabId: number) => {
    let id = tabId;
    while (newIds.current.has(id)) id = newIds.current.get(id)!;
    return id;
  };

  const dragSource = (load: () => NonNullable<typeof dragged>) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.stopPropagation();
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', '');
      const what = load();
      // Chrome cancels a drag if the page changes before it has started.
      setTimeout(() => setDragged(what), 0);
    },
    onDragEnd: () => {
      setDragged(null);
      setOver('');
    },
  });
  /** Lets you drag tabs. If they're ticked, everything ticked comes along. */
  const draggable = (tabs: TabInfo[]) => {
    const ids = tabs.filter((tab) => movable.has(tab.id)).map((tab) => tab.id);
    if (busy || ids.length === 0) return {};
    return dragSource(() => ({
      tabIds: ids.every((id) => chosenIds.has(id)) ? [...chosenIds] : ids,
    }));
  };
  const draggableTrash = (item: TrashItem) => {
    if (busy) return {};
    const ticked = deleted.filter((other) => pickedTrash.has(other.key));
    return dragSource(() => ({ trash: ticked.includes(item) ? ticked : [item] }));
  };
  const dropTarget: DropTarget = (key, onDrop) => {
    if (!dragged) return {};
    return {
      'data-over': over === key || undefined,
      onDragOver: (event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        if (over !== key) setOver(key);
      },
      onDrop: (event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        setDragged(null);
        setOver('');
        onDrop();
      },
    } as ReturnType<DropTarget>;
  };
  const drop = (to: Destination) => {
    if (!dragged) return;
    if ('trash' in dragged) return void restore(dragged.trash, to);
    const { tabIds } = dragged;
    const tabs = inventory.tabs.filter((tab) => tabIds.includes(tab.id));
    const takeOut = to.kind === 'window' && tabs.every((tab) => tab.windowId === to.windowId);
    void move(new Set(tabIds), takeOut ? { ...to, takeOut } : to);
  };
  // A new group needs a name, so fill in the bar and let you type it.
  const dropOnNewGroup = () => {
    if (!dragged) return;
    if ('trash' in dragged) return void restore(dragged.trash, 'name');
    const { tabIds } = dragged;
    const tabs = inventory.tabs.filter((tab) => tabIds.includes(tab.id));
    setSelected(new Set(tabIds));
    if (tabs.length > 0) setPicked(`newGroup:${busiestWindow(tabs)}`);
  };
  const dropOnTrash =
    dragged && 'tabIds' in dragged ? () => void remove(new Set(dragged.tabIds)) : undefined;

  const undo = (old: MoveRecord) =>
    run(async () => {
      let record = old;
      try {
        if (old.deletedAt) {
          setLastMove({ text: 'Opening your tabs again…' });
          record = await reopenTabs(old);
        }
        const gone = await undoMove(record);
        const missing =
          gone === 0
            ? ''
            : old.deletedAt
              ? ` ${tabCount(gone)} couldn’t be opened again. Look in the trash.`
              : ` ${tabCount(gone)} closed in the meantime.`;
        setLastMove({ text: `Everything is back where it was.${missing}` });
      } catch (error) {
        setLastMove({ text: `Undo stopped early: ${errorText(error)}`, record });
      }
    });

  const tickAll = (tabs: TabInfo[], text: string) => (
    <button
      type="button"
      className="plain"
      disabled={busy}
      onClick={() => select(tabs, true)}
    >
      {text}
    </button>
  );
  const picker = (tabs: TabInfo[], label: string) => (
    <Picker
      label={label}
      total={tabs.filter((tab) => movable.has(tab.id)).length}
      picked={tabs.filter((tab) => chosenIds.has(tab.id)).length}
      disabled={busy}
      onChange={(on) => select(tabs, on)}
    />
  );
  const row = (tab: TabInfo, showGroup = true) => (
    <TabRow
      key={tab.id}
      tab={tab}
      group={showGroup && tab.groupId !== null ? groupsById.get(tab.groupId) : undefined}
      now={inventory.takenAt}
      onOpen={open}
      picker={picker([tab], `Select ${tab.title}`)}
      drag={draggable([tab])}
      onDelete={movable.has(tab.id) && !busy ? () => void remove(new Set([tab.id])) : undefined}
    />
  );
  const groupBlock = (group: GroupWithTabs) => (
    <GroupBlock
      key={group.id}
      group={group}
      picker={picker(group.tabs, `Select group ${group.name || 'with no name'}`)}
      drag={draggable(group.tabs)}
      target={
        group.shared
          ? {}
          : dropTarget(`group-${group.id}`, () => drop({ kind: 'group', groupId: group.id }))
      }
    >
      {group.tabs.map((tab) => row(tab, false))}
    </GroupBlock>
  );

  return (
    // Reached only when the mouse isn't over a drop target.
    <main onDragOver={() => over && setOver('')}>
      <header>
        <div>
          <h1>
            <img src="/logo.svg" alt="" width="40" height="40" /> Your tabs
          </h1>
          <p className="quiet">
            Drag a tab or a group’s name onto another group or window, or tick several and move them
            together. Deleted tabs go to the trash, and you can undo the last thing you did. Click a
            tab’s title to go to it, which also opens its group and wakes it if it’s asleep.
          </p>
        </div>
        <div className="actions">
          <button type="button" onClick={() => void refresh()}>
            Refresh
          </button>
          <button type="button" onClick={() => saveList(inventory)}>
            Export list
          </button>
          <button
            type="button"
            aria-expanded={panel === 'date'}
            onClick={() => setPanel(panel === 'date' ? null : 'date')}
          >
            Group by date
          </button>
          <button
            type="button"
            className="primary"
            aria-expanded={panel === 'ai'}
            onClick={() => setPanel(panel === 'ai' ? null : 'ai')}
          >
            Group with AI
          </button>
        </div>
      </header>

      <p role="status" className="message">
        {message}
      </p>

      <Totals report={report} />

      {panel === 'date' && (
        <DatePanel
          inventory={inventory}
          report={report}
          chosen={chosen}
          busy={busy}
          onApply={(lineups) => void applyDates(lineups)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'ai' && (
        <AiPanel
          inventory={inventory}
          report={report}
          chosen={chosen}
          busy={busy}
          currentId={currentId}
          onApply={(plans, gathering) => void applySuggestions(plans, gathering)}
          onClose={() => setPanel(null)}
        />
      )}

      <Sections title="Your windows">
      {report.windows.map((window) => {
        const showing = window.tabs.find((tab) => tab.active);
        return (
          <Section
            key={window.id}
            title={windowLabel(window, inventory.ownWindowId)}
            editor={
              naming === window.id && (
                <NameField
                  label={`Name of window ${window.number}`}
                  name={window.name}
                  onSave={(name) => void saveName(window.id, name)}
                  onCancel={() => setNaming(null)}
                />
              )
            }
            onRename={{
              text: window.name ? 'Rename' : 'Add name',
              label: `${window.name ? 'Rename' : 'Add name to'} window ${window.number}`,
              start: () => setNaming(window.id),
            }}
            detail={showing && `showing ${showing.title}`}
            count={window.tabs.length}
            target={dropTarget(`window-${window.id}`, () =>
              drop({ kind: 'window', windowId: window.id }),
            )}
            help="Everything in this window, in the same order as in Chrome."
          >
            <label className="all">
              {picker(window.tabs, `Select all of window ${window.number}`)}
              Select all
            </label>
            {window.items.map((item) =>
              'tabs' in item ? groupBlock(item) : <ul key={item.id}>{row(item)}</ul>,
            )}
          </Section>
        );
      })}
      </Sections>

      <Section
        title="Trash"
        count={deleted.length}
        target={dropOnTrash && dropTarget('trash', dropOnTrash)}
        help="Tabs you deleted here, newest first. Drag them onto a window or group, or click Put back to return them to where they were."
      >
        <Trash
          items={deleted}
          picked={pickedTrash}
          busy={busy}
          onPick={setPickedTrash}
          draggable={draggableTrash}
          onPutBack={(items) => void restore(items)}
          onForget={(items) => void forget(items)}
        />
      </Section>

      <Sections title="What could be cleaned up">
      <Section
        title="Duplicates"
        count={report.extraCopies}
        help="The same page open more than once. The count is how many extra copies there are."
        action={tickAll(
          report.duplicates.flatMap((copies) => copies.slice(1)),
          'Tick the extra copies, keep the one used last',
        )}
      >
        {report.duplicates.map((copies) => (
          <ul className="set" key={copies[0]!.id}>
            {copies.map((tab) => row(tab))}
          </ul>
        ))}
      </Section>

      <Section
        title="Empty tabs"
        count={report.empty.length}
        help="New tabs with nothing in them."
        action={tickAll(report.empty, 'Tick all')}
      >
        <ul>{report.empty.map((tab) => row(tab))}</ul>
      </Section>

      <Section
        title={`Not opened for ${VERY_OLD_DAYS} days or more`}
        count={report.veryOld.length}
        action={tickAll(report.veryOld, 'Tick all')}
        help="Oldest first, counted from when you last switched to the tab."
      >
        <ul>{report.veryOld.map((tab) => row(tab))}</ul>
      </Section>

      <Section
        title={`Not opened for ${OLD_DAYS} to ${VERY_OLD_DAYS - 1} days`}
        count={report.old.length}
        action={tickAll(report.old, 'Tick all')}
        help="Oldest first, counted from when you last switched to the tab."
      >
        <ul>{report.old.map((tab) => row(tab))}</ul>
      </Section>

      <Section
        title="Groups with the same name"
        count={report.sameName.length}
        help="Capitals, accents, spaces and emoji are ignored. The count is how many names are used more than once."
      >
        {report.sameName.map((set) => (
          <div className="set" key={set[0]!.id}>
            {set.map(groupBlock)}
          </div>
        ))}
      </Section>

      <Section
        title={`Groups with ${SMALL_GROUP_TABS} tabs or fewer`}
        count={report.smallGroups.length}
        help="These could probably join a bigger group."
      >
        {report.smallGroups.map(groupBlock)}
      </Section>

      <Section
        title="Groups with no name"
        count={report.unnamed.length}
        help="Hard to tell apart when they’re collapsed."
      >
        {report.unnamed.map(groupBlock)}
      </Section>

      </Sections>

      <h2>Everything in groups</h2>

      <Section
        title="All open groups"
        count={report.groups.length}
        help="Biggest first. Chrome doesn’t let extensions see groups you’ve closed, so those are missing here."
      >
        {report.groups.map(groupBlock)}
      </Section>

      <footer className="quiet">
        <p>
          <strong>Export list</strong> saves a file to your Downloads folder with tab titles, sites
          and groups. It leaves out the part of each address after “?” or “#” and hides email
          addresses. Titles can still be personal, so check the file before you share it.
        </p>
        <p>
          Not counted: this page, incognito windows and pop-up windows. Nothing is sent anywhere
          unless you use Group with AI, which shows what it sends to Claude first.
        </p>
        <p>
          You can’t tick pinned tabs, tabs in split view or tabs in groups you share with other
          people. A group disappears once its last tab leaves it, and so does a window. Tabs close
          only when you delete them.
        </p>
      </footer>

      {dragged ? (
        <DropBar
          count={'trash' in dragged ? dragged.trash.length : dragged.tabIds.length}
          report={report}
          dropTarget={dropTarget}
          onMove={drop}
          onNewGroup={dropOnNewGroup}
          onTrash={dropOnTrash}
        />
      ) : (
        <MoveBar
          chosen={chosen}
          report={report}
          ownWindowId={inventory.ownWindowId}
          busy={busy}
          result={lastMove?.text}
          picked={picked}
          onPick={setPicked}
          onMove={(to) => void move(chosenIds, to)}
          onDelete={() => void remove(chosenIds)}
          onClear={() => setSelected(new Set())}
          onUndo={lastMove?.record && (() => void undo(lastMove.record!))}
          onDismiss={() => setLastMove(null)}
        />
      )}
    </main>
  );
}

/** A heading with its sections, and buttons that open or close all of them. */
function Sections({ title, children }: { title: string; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  const setAll = (open: boolean) => {
    for (const section of list.current?.querySelectorAll<HTMLDetailsElement>('details.section') ?? []) {
      section.open = open;
    }
  };
  return (
    <>
      <div className="heading">
        <h2>{title}</h2>
        <button
          type="button"
          className="plain"
          aria-label={`Open all: ${title}`}
          onClick={() => setAll(true)}
        >
          Open all
        </button>
        <button
          type="button"
          className="plain"
          aria-label={`Close all: ${title}`}
          onClick={() => setAll(false)}
        >
          Close all
        </button>
      </div>
      <div ref={list}>{children}</div>
    </>
  );
}

function Section(props: {
  title: string;
  detail?: string;
  count: number;
  help: string;
  /** Takes the place of the title while you type a name. */
  editor?: ReactNode;
  onRename?: { text: string; label: string; start: () => void };
  /** A shortcut for everything in the section. */
  action?: ReactNode;
  target?: HTMLAttributes<HTMLElement>;
  children: ReactNode;
}) {
  if (props.count === 0) {
    return (
      <div className="section none" {...props.target}>
        <span>{props.title}</span>
        <span className="count">None</span>
      </div>
    );
  }
  return (
    <details className="section" {...props.target}>
      <summary>
        <span>{props.editor || props.title}</span>
        {!props.editor && props.detail && <span className="detail">{props.detail}</span>}
        {!props.editor && props.onRename && (
          <button
            type="button"
            className="plain rename"
            aria-label={props.onRename.label}
            onClick={props.onRename.start}
          >
            {props.onRename.text}
          </button>
        )}
        <span className="count">{props.count}</span>
      </summary>
      <div className="body">
        <p className="quiet">{props.help}</p>
        {props.action}
        {props.children}
      </div>
    </details>
  );
}

/** Saves with Enter or when you click elsewhere. Escape cancels. */
function NameField(props: {
  label: string;
  name: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const cancelled = useRef(false);
  return (
    <input
      className="name"
      aria-label={props.label}
      autoFocus
      maxLength={60}
      placeholder="Name, such as Work"
      defaultValue={props.name}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        // While choosing a character in some languages, Enter belongs to the keyboard.
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') cancelled.current = true;
        if (event.key === 'Escape' || event.key === 'Enter') event.currentTarget.blur();
      }}
      onBlur={(event) => {
        if (cancelled.current) props.onCancel();
        else props.onSave(event.target.value);
      }}
    />
  );
}

/** A checkbox for one tab or for several, half-ticked when only some are picked. */
function Picker(props: {
  label: string;
  total: number;
  picked: number;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const { label, total, picked, disabled, onChange } = props;
  return (
    <input
      type="checkbox"
      aria-label={label}
      disabled={disabled || total === 0}
      checked={total > 0 && picked === total}
      ref={(box) => {
        if (box) box.indeterminate = picked > 0 && picked < total;
      }}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

function GroupBlock(props: {
  group: GroupWithTabs;
  picker: ReactNode;
  drag: HTMLAttributes<HTMLElement>;
  target: HTMLAttributes<HTMLElement>;
  children: ReactNode;
}) {
  const { group, picker, drag, target, children } = props;
  const count = group.tabs.length;
  return (
    <section className="group" data-color={group.color} {...target}>
      <h3 {...drag}>
        {picker}
        <GroupLabel group={group} />
        <span className="quiet">
          {count} {count === 1 ? 'tab' : 'tabs'}
          {group.shared && ', shared with others'}
        </span>
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

function GroupLabel({ group }: { group: GroupWithTabs }) {
  return (
    <span className="label" data-color={group.color}>
      {group.name || 'No name'}
    </span>
  );
}

function TabRow(props: {
  tab: TabInfo;
  group?: GroupWithTabs;
  now: number;
  onOpen: (tab: TabInfo) => void;
  picker: ReactNode;
  drag: HTMLAttributes<HTMLElement>;
  onDelete?: () => void;
}) {
  const { tab, group, now, onOpen, picker, drag, onDelete } = props;
  const notes = [
    siteName(tab.address),
    tab.active ? 'showing now' : ageText(daysSinceOpened(tab, now)),
    tab.pinned && 'pinned',
    tab.splitView && 'in split view',
    tab.audible && 'playing sound',
    tab.sleeping && 'asleep',
  ].filter(Boolean);

  return (
    <li className="row" {...drag}>
      {picker}
      <button type="button" className="tab" onClick={() => onOpen(tab)}>
        <span className="title">{tab.title}</span>
        <span className="notes">
          {group && <GroupLabel group={group} />}
          <span>{notes.join(' · ')}</span>
        </span>
      </button>
      {onDelete && (
        <button
          type="button"
          className="close"
          aria-label={`Delete ${tab.title}`}
          title="Move this tab to the trash"
          onClick={onDelete}
        >
          ×
        </button>
      )}
    </li>
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ageText(days: number | null): string {
  if (days === null) return '';
  if (days === 0) return 'opened in the last day';
  return days === 1 ? 'opened 1 day ago' : `opened ${days} days ago`;
}

function saveList(inventory: Inventory) {
  const file = new Blob([JSON.stringify(buildExport(inventory), null, 2)], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  // Matches the pattern in .gitignore, so an export can't be committed by accident.
  // The Swedish date format is year-month-day, in local time.
  link.download = `tab-list-${new Date(inventory.takenAt).toLocaleDateString('sv-SE')}.json`;
  link.click();
  // Give Chrome time to start the download before the file is released.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

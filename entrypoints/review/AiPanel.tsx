import { useEffect, useMemo, useRef, useState } from 'react';
import { siteName } from '../../lib/address';
import { askClaude, prepare, type Suggestion } from '../../lib/ai';
import { movableTabs, type Inventory, type TabInfo } from '../../lib/inventory';
import { busiestWindow, type Gathering, type GroupPlan } from '../../lib/move';
import { windowLabel, type Report } from '../../lib/report';
import { readSettings, saveSettings, type Settings } from '../../lib/settings';
import { tabCount } from './MoveBar';
import { stillThere, Where } from './Where';

/** A suggestion with your changes on top. */
interface Draft extends Suggestion {
  on: boolean;
  /** Tabs you unticked. */
  without: Set<number>;
}

const KEY_PAGE = 'https://platform.claude.com/keys/api-keys';

/** Asks Claude for groups and shows them. Nothing moves until you click Apply. */
export function AiPanel(props: {
  inventory: Inventory;
  report: Report;
  /** Ticked tabs. When there are none, all tabs are used. */
  chosen: TabInfo[];
  busy: boolean;
  /** Chrome gives a tab a new ID when it falls asleep, maybe while Claude is thinking. */
  currentId: (tabId: number) => number;
  onApply: (plans: GroupPlan[], gathering?: Gathering) => void;
  onClose: () => void;
}) {
  const { inventory, report, chosen, busy, currentId, onApply, onClose } = props;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [newKey, setNewKey] = useState('');
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [where, setWhere] = useState('each');
  const [asking, setAsking] = useState<AbortController | null>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    void readSettings().then(setSettings);
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  // Don't keep paying for an answer nobody will see.
  useEffect(() => () => asking?.abort(), [asking]);

  const change = (update: Partial<Settings>) => {
    setSettings((now) => now && { ...now, ...update });
    void saveSettings(update);
  };

  const leaveOut = settings?.leaveOut ?? '';
  const chosenKey = chosen.map((tab) => tab.id).join();
  const prepared = useMemo(
    () => prepare(inventory, chosen.length > 0 ? chosen : inventory.tabs, leaveOut),
    // `chosen` is a new list on every render, so compare what's in it.
    [inventory, chosenKey, leaveOut],
  );
  if (!settings) return null;
  const count = prepared.tabIds.length;

  const ask = async () => {
    const stop = new AbortController();
    setAsking(stop);
    setError('');
    try {
      const answer = await askClaude(settings.apiKey, prepared, inventory, stop.signal);
      if (stop.signal.aborted) return;
      setCost(answer.cost);
      setDrafts(answer.suggestions.map((item) => ({ ...item, on: true, without: new Set() })));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setAsking(null);
    }
  };

  const tabsById = new Map(inventory.tabs.map((tab) => [tab.id, tab]));
  const labelOf = (id: number) => {
    const window = report.windows.find((window) => window.id === id);
    return window ? windowLabel(window) : '';
  };
  const tabsOf = (draft: Draft) =>
    draft.tabIds.flatMap((id) => {
      const tab = tabsById.get(currentId(id));
      return tab ? [{ id, tab }] : [];
    });
  const update = (position: number, next: Partial<Draft>) =>
    setDrafts((all) => all && all.map((draft, i) => (i === position ? { ...draft, ...next } : draft)));

  const plans = (drafts ?? [])
    .filter((draft) => draft.on)
    .map(({ groupId, name, color, tabIds, without }) => ({
      groupId,
      name: name.trim(),
      color,
      tabIds: tabIds.filter((id) => !without.has(id)).map(currentId),
    }))
    .filter((plan) => plan.tabIds.length > 0);
  const planned = plans.reduce((sum, plan) => sum + plan.tabIds.length, 0);

  const place = stillThere(where, report);
  const gathering = (): Gathering | undefined => {
    if (place === 'each') return undefined;
    const movable = movableTabs(inventory);
    // A group that can't move as a whole would fall apart, so it stays.
    const stuck = new Set(
      inventory.tabs.filter((tab) => !movable.has(tab.id)).map((tab) => tab.groupId ?? 'none'),
    );
    const along =
      chosen.length > 0
        ? chosen
        : inventory.tabs.filter(
            (tab) => movable.has(tab.id) && (tab.groupId === null || !stuck.has(tab.groupId)),
          );
    // A group that gets tabs comes along with everything in it.
    const growing = report.groups.filter((group) => plans.some((plan) => plan.groupId === group.id));
    const ids = [
      ...plans.flatMap((plan) => plan.tabIds),
      ...[...along, ...growing.flatMap((group) => group.tabs)].map((tab) => tab.id),
    ];
    return { windowId: place === 'new' ? null : Number(place), tabIds: [...new Set(ids)] };
  };
  const together = gathering();
  const others = (together?.tabIds.length ?? 0) - planned;

  return (
    <section className="ai" aria-label="Group with AI" ref={panel}>
      <div className="ai-head">
        <h2>Group with AI</h2>
        <button type="button" className="plain" onClick={onClose}>
          Close
        </button>
      </div>

      {!settings.apiKey && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const apiKey = newKey.replace(/\s/g, '');
            if (apiKey) change({ apiKey });
            setNewKey('');
          }}
        >
          <p>
            This uses Claude with your own API key. You can{' '}
            <a href={KEY_PAGE} target="_blank" rel="noreferrer">
              make a key in the Claude Console
            </a>
            . Give it an expiry date and a low spending limit.
          </p>
          <label className="field">
            Claude API key
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-ant-…"
              value={newKey}
              onChange={(event) => setNewKey(event.target.value)}
            />
          </label>
          <p className="quiet">
            The key is stored in this extension on your computer and sent only to Claude. Anyone who
            can use this Chrome profile could find it.
          </p>
          <div className="actions">
            <button type="submit" className="primary" disabled={!newKey.trim()}>
              Save key
            </button>
          </div>
        </form>
      )}

      {settings.apiKey && !drafts && (
        <>
          <p>
            Claude suggests groups for {chosen.length > 0 ? 'the tabs you ticked' : 'all your tabs'}.
            You can change them, and nothing moves until you click Apply. It never closes a tab.
          </p>
          <details className="sent">
            <summary>What will be sent: {tabCount(count)}</summary>
            <p className="quiet">
              Titles, addresses without the part after “?” or “#”, window numbers and your group
              names. Email addresses are hidden. Page contents are never read. Anthropic keeps
              requests for 30 days.
            </p>
            <ul>
              {prepared.question.tabs.map((tab) => (
                <li key={tab.tab}>
                  {tab.title} <span className="quiet">{tab.address}</span>
                </li>
              ))}
            </ul>
          </details>
          <label className="field">
            Never send tabs from these sites
            <textarea
              rows={2}
              spellCheck={false}
              value={settings.leaveOut}
              onChange={(event) => change({ leaveOut: event.target.value })}
            />
          </label>
          <p className="quiet">
            Add your bank, health or work sites here. Local pages, files and tabs you can’t tick are
            always left out.
          </p>
          <div className="actions">
            {asking ? (
              <button type="button" onClick={() => asking.abort()}>
                Stop
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={count < 2 || busy}
                onClick={() => void ask()}
              >
                Ask Claude
              </button>
            )}
            <button type="button" disabled={asking !== null} onClick={() => change({ apiKey: '' })}>
              Remove API key
            </button>
          </div>
          {asking && <p role="status">Claude is sorting {tabCount(count)}. This can take a minute.</p>}
        </>
      )}

      {error && <p role="alert">{error}</p>}

      {drafts && (
        <>
          <p role="status">
            {drafts.length === 0
              ? 'Claude found nothing worth regrouping.'
              : 'Untick what you don’t want, rename new groups, then click Apply.'}
            {cost !== null && (
              <span className="quiet"> This cost {cost < 0.01 ? 'less than $0.01' : `about $${cost.toFixed(2)}`}.</span>
            )}
          </p>
          {drafts.length > 0 && (
            <Where
              report={report}
              ownWindowId={inventory.ownWindowId}
              each="Put each group in the window that has most of its tabs"
              value={place}
              onChange={setWhere}
            />
          )}
          {together && others > 0 && (
            <p className="quiet">
              {tabCount(others)} not listed below {others === 1 ? 'comes' : 'come'} along too and{' '}
              {others === 1 ? 'keeps its' : 'keep their'} current group, if any.
            </p>
          )}
          {drafts.map((draft, position) => {
            const rows = tabsOf(draft);
            if (rows.length === 0) return null;
            const group = report.groups.find((group) => group.id === draft.groupId);
            const target = group?.windowId ?? busiestWindow(rows.map(({ tab }) => tab));
            return (
              <section className="group" data-color={draft.color} key={position}>
                <h3>
                  <input
                    type="checkbox"
                    aria-label={`Use suggestion ${draft.name}`}
                    checked={draft.on}
                    onChange={(event) => update(position, { on: event.target.checked })}
                  />
                  {draft.groupId === null ? (
                    <input
                      className="name"
                      aria-label="Name of the new group"
                      value={draft.name}
                      onChange={(event) => update(position, { name: event.target.value })}
                    />
                  ) : (
                    <span className="label">{draft.name || 'No name'}</span>
                  )}
                  <span className="quiet">
                    {draft.groupId === null ? 'new group' : 'add to this group'} in{' '}
                    {place === 'new' ? 'a new window' : labelOf(together?.windowId ?? target)}
                  </span>
                </h3>
                <p className="quiet">{draft.about}</p>
                <ul>
                  {rows.map(({ id, tab }) => (
                    <li key={id}>
                      <label className="pick">
                        <input
                          type="checkbox"
                          disabled={!draft.on}
                          checked={draft.on && !draft.without.has(id)}
                          onChange={(event) => {
                            const without = new Set(draft.without);
                            if (event.target.checked) without.delete(id);
                            else without.add(id);
                            update(position, { without });
                          }}
                        />
                        <span className="title">{tab.title}</span>
                        <span className="quiet">
                          {siteName(tab.address)}, {labelOf(tab.windowId)}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <div className="actions">
            {drafts.length > 0 && (
              <button
                type="button"
                className="primary"
                disabled={busy || planned === 0}
                onClick={() => onApply(plans, together)}
              >
                Apply: move {tabCount(together?.tabIds.length ?? planned)}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setDrafts(null)}>
              Back
            </button>
          </div>
        </>
      )}
    </section>
  );
}

import { SMALL_GROUP_TABS, type Report } from '../../lib/report';

/** Line drawings on a 20 by 20 grid. */
const ICONS = {
  tabs: 'M2.5 15.5v-10a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2h8a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z',
  windows: 'M3.5 4h13a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM2.5 8h15',
  groups: 'M3 3h5.5v5.5H3zM11.5 3H17v5.5h-5.5zM3 11.5h5.5V17H3zM11.5 11.5H17V17h-5.5z',
  loose: 'M3 3h5.5v5.5H3zM3 11.5h5.5V17H3zM11.5 11.5H17V17h-5.5zM14.25 3.25v5M11.75 5.75h5',
  asleep: 'M16.5 12A7 7 0 0 1 8 3.5a7 7 0 1 0 8.5 8.5z',
};

/** The numbers at the top, each with a line that says what to make of it. */
export function Totals({ report }: { report: Report }) {
  const { totals, windows, smallGroups } = report;
  const share = (part: number) => (totals.tabs === 0 ? 0 : part / totals.tabs);
  const smallWindows = windows.filter((window) => window.tabs.length <= SMALL_GROUP_TABS).length;
  const perWindow = Math.round(totals.tabs / Math.max(1, totals.windows));
  const tiny = (count: number) => `${count || 'None'} with 1–${SMALL_GROUP_TABS} tabs`;

  return (
    <dl className="totals">
      <Total icon="tabs" label="Tabs" value={totals.tabs} note={`About ${perWindow} per window`} />
      <Total icon="windows" label="Windows" value={totals.windows} note={tiny(smallWindows)} />
      <Total
        icon="groups"
        label="Groups"
        value={totals.groups}
        note={totals.groups === 0 ? 'None open' : tiny(smallGroups.length)}
      />
      <Total icon="loose" label="Not in a group" value={totals.loose} share={share(totals.loose)} />
      <Total icon="asleep" label="Asleep" value={totals.sleeping} share={share(totals.sleeping)} />
    </dl>
  );
}

function Total(props: {
  icon: keyof typeof ICONS;
  label: string;
  value: number;
  note?: string;
  /** Part of all tabs, from 0 to 1. Shown as a percentage and a bar. */
  share?: number;
}) {
  const { icon, label, value, note, share } = props;
  return (
    <div className="total">
      <dt>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d={ICONS[icon]} />
        </svg>
        {label}
      </dt>
      <dd className="value">{value.toLocaleString('en')}</dd>
      <dd className="note">
        {note ?? `${percent(share ?? 0)} of your tabs`}
        {share !== undefined && (
          <span className="meter" aria-hidden="true">
            <span style={{ width: `${share * 100}%` }} />
          </span>
        )}
      </dd>
    </div>
  );
}

/** Never says 0% or 100% unless it's exactly that. */
function percent(share: number): string {
  if (share > 0 && share < 0.01) return 'Less than 1%';
  if (share > 0.99 && share < 1) return '99%';
  return `${Math.round(share * 100)}%`;
}

import { windowLabel, type Report } from '../../lib/report';

/** Asks where sorted tabs should go. The value is "each", "new" or a window ID. */
export function Where(props: {
  report: Report;
  ownWindowId: number | null;
  /** What "each" means here. */
  each: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { report, ownWindowId, each, value, onChange } = props;
  return (
    <label className="field">
      Where
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="each">{each}</option>
        {report.windows.map((window) => (
          <option key={window.id} value={window.id}>
            Bring everything to {windowLabel(window, ownWindowId)}
          </option>
        ))}
        <option value="new">Bring everything to a new window</option>
      </select>
    </label>
  );
}

/** The window you picked may be closed by now. */
export const stillThere = (value: string, report: Report) =>
  value === 'new' || report.windows.some((window) => String(window.id) === value) ? value : 'each';

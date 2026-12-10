// Shared pieces for the redesigned workspace pages: date helpers (case time is IST), icons, chip filter.
import React from 'react';
import './vw.css';

export const TZ = 'Asia/Kolkata';

export const toDate = v => (v instanceof Date ? v : new Date(v));
export const fmtTime = (v, tz = TZ) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(toDate(v));
export const fmtTime12 = (v, tz = TZ) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(toDate(v));
export const fmtDay = (v, tz = TZ) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(toDate(v));
/** YYYY-MM-DD in tz */
export const dayKey = (v, tz = TZ) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(toDate(v));
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
};
/** minutes since local midnight in tz */
export const minutesOfDay = (v, tz = TZ) => {
  const [h, m, s] = fmtTime(v, tz).split(':').map(Number);
  return (h % 24) * 60 + m + s / 60;
};
export const tzLabel = tz => (tz === TZ ? 'IST' : tz);

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
export const Icon = {
  Search: () => <svg width="16" height="16" viewBox="0 0 24 24" {...S} stroke="var(--text-muted)"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>,
  Check: () => <svg width="12" height="12" viewBox="0 0 24 24" {...S} strokeWidth="2.4"><path d="M20 6L9 17l-5-5" /></svg>,
  Chevron: ({ className }) => <svg className={className} width="16" height="16" viewBox="0 0 24 24" {...S} strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg>,
  Undo: () => <svg width="14" height="14" viewBox="0 0 24 24" {...S} strokeWidth="1.8"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>,
  Shield: () => <svg width="20" height="20" viewBox="0 0 24 24" {...S} stroke="var(--link)" style={{ flex: 'none' }}><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z" /><path d="M9 12l2 2 4-4" /></svg>,
  Graph: () => <svg width="18" height="18" viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="2.5" /><circle cx="5" cy="6" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="12" cy="20" r="2" /><path d="M6.6 7.3l3.6 3.2M17.4 7.3l-3.6 3.2M12 14.5v3.5" /></svg>,
  Chip: () => <svg width="18" height="18" viewBox="0 0 24 24" {...S}><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" /></svg>,
  Dot: () => <svg width="18" height="18" viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="4" /></svg>,
  Pin: () => <svg width="20" height="20" viewBox="0 0 24 24" {...S}><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>,
};

/** Filter chips. options: [{ key, label, count }] */
export function ChipGroup({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {options.map(o => (
        <button key={o.key} type="button" className="vw-chip" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
          {o.label}{o.count != null && <span className="vw-chip__n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

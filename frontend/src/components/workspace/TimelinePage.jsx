// Timeline: a 24-hour axis per day, the event list, the selected event, and the places panel.
// Events come from GET /api/timeline (already filtered by the recorded-event date window in
// LocationTimeline). Amounts stay in their recorded currency: nothing is converted or compared.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChipGroup, Icon, TZ, dayKey, fmtDay, fmtTime, minutesOfDay } from './shared';

const MONEY = /^(-?[\d,]+(?:\.\d+)?)\s+([A-Z]{3})$/;
const BASIS = {
  synthetic_UTC_assumption: 'Synthetic data, recorded time read as UTC',
  date_only: 'Date only, no time recorded',
  not_supplied: 'Not supplied',
};

function describe(e) {
  const money = MONEY.exec(e.label || '');
  const dateOnly = e.time_basis === 'date_only' || /^\d{4}-\d{2}-\d{2}$/.test(e.event_time || '');
  const base = { ...e, dateOnly, day: dateOnly ? String(e.event_time).slice(0, 10) : dayKey(e.event_time, TZ) };
  if (e.kind === 'transaction') {
    const direction = / · (Credit|Debit) /i.exec(e.label || '')?.[1];
    return { ...base, type: 'Transaction', text: direction || (e.currency ? '' : e.label) };
  }
  if (money) return { ...base, amount: money[1].replace(/,/g, ''), currency: money[2], type: 'Transaction' };
  const call = /^(Call|Message|SMS|Email):\s*(.+)$/i.exec(e.label || '');
  if (call) return { ...base, type: call[1][0].toUpperCase() + call[1].slice(1).toLowerCase(), text: call[2] };
  return { ...base, type: e.kind === 'location' ? 'Location' : e.kind ? e.kind[0].toUpperCase() + e.kind.slice(1).replace(/_/g, ' ') : 'Event', text: e.label };
}
const fmtAmt = e => e.amount == null || e.amount === '' ? 'Amount unavailable'
  : new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 8 }).format(e.amount);

export default function TimelinePage({ caseId, events, openEvent, tools, filtered, places, focusRequest }) {
  const all = useMemo(() => events.filter(e => Number.isFinite(Date.parse(e.event_time))).map(describe)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.dateOnly - b.dateOnly || Date.parse(a.event_time) - Date.parse(b.event_time))), [events]);
  const days = useMemo(() => [...new Set(all.map(e => e.day))], [all]);
  const currencies = useMemo(() => [...new Set(all.filter(e => e.currency).map(e => e.currency))], [all]);

  const [day, setDay] = useState(null);
  const [kind, setKind] = useState('all');
  const [selId, setSelId] = useState(null);
  const listRef = useRef(null);
  const handledFocus = useRef(null);

  useEffect(() => {
    if (!focusRequest || handledFocus.current === focusRequest) return;
    const event = all.find(e => e.evidence_ids?.includes(focusRequest.evidenceId));
    if (!event) return;
    handledFocus.current = focusRequest;
    setDay(event.day);
    setSelId(event.id);
    setKind('all');
  }, [focusRequest, all]);

  const activeDay = days.includes(day) ? day : days[0];
  const dayIndex = days.indexOf(activeDay);
  const dayEvents = all.filter(e => e.day === activeDay);
  const matches = e => kind === 'all' || (kind === 'other' ? !e.currency : e.currency === kind);
  const visible = dayEvents.filter(matches);
  const sel = visible.find(e => e.id === selId) ?? visible[0];
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list.querySelector('[data-selected="true"]');
    if (!row || row === list.firstElementChild) {
      list.scrollTop = 0;
      return;
    }
    // Reveal the selection without moving the outer page or hiding the time axis.
    const bounds = list.getBoundingClientRect();
    const target = row.getBoundingClientRect();
    if (target.top < bounds.top) list.scrollTop += target.top - bounds.top;
    else if (target.bottom > bounds.bottom) list.scrollTop += target.bottom - bounds.bottom;
  }, [activeDay, kind, sel?.id, focusRequest]);
  const tone = e => (!e.currency ? 'other' : currencies.indexOf(e.currency) % 2 === 1 ? 'alt' : '');
  const pickDay = d => { setDay(d); setSelId(null); };
  const others = dayEvents.filter(e => !e.currency).length;
  const options = [
    { key: 'all', label: 'All', count: dayEvents.length },
    ...currencies.map(c => ({ key: c, label: c, count: dayEvents.filter(e => e.currency === c).length })),
    ...(others ? [{ key: 'other', label: 'Calls & other', count: others }] : []),
  ];
  const dayLabel = d => fmtDay(`${d}T12:00:00+05:30`);

  return (
    <div className="vw">
      <div className="vw-timeline-body">
        <section id="recorded-event-list" className="vw-panel vw-col-main" aria-label="Recorded events">
          <div className="vw-panel__head">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginRight: 'auto' }}>
              <span className="vw-eb vw-eb--signal">Recorded events · {caseId}</span>
              {days.length > 1 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button type="button" className="vw-btn vw-btn--sm" aria-label="Previous day" disabled={dayIndex <= 0} onClick={() => pickDay(days[dayIndex - 1])}>←</button>
                  <label htmlFor="tl-day" className="vw-sr">Day</label>
                  <select id="tl-day" className="vw-select vw-select--inline" value={activeDay} onChange={e => pickDay(e.target.value)}>
                    {days.map(d => <option key={d} value={d}>{dayLabel(d)} · {all.filter(e => e.day === d).length}</option>)}
                  </select>
                  <button type="button" className="vw-btn vw-btn--sm" aria-label="Next day" disabled={dayIndex >= days.length - 1} onClick={() => pickDay(days[dayIndex + 1])}>→</button>
                </div>
              ) : (
                <h2 className="vw-panel__title">{activeDay ? dayLabel(activeDay) : 'No dated events'}</h2>
              )}
            </div>
            {options.length > 1 && <ChipGroup label="Filter events" options={options} value={kind} onChange={setKind} />}
          </div>

          {tools && <div className="vw-pad">{tools}</div>}

          {dayEvents.some(e => !e.dateOnly) && (
            <div className="vw-board" style={{ padding: '20px 20px 8px', borderBottom: '1px solid var(--border-subtle)', backgroundImage: 'none' }}>
              <div className="vw-axis">
                <div className="vw-axis__sweep" aria-hidden="true" />
                <div className="vw-axis__line" aria-hidden="true" />
                {visible.filter(e => !e.dateOnly).map(e => (
                  <button key={e.id} type="button" className={`vw-mark${tone(e) ? ` vw-mark--${tone(e)}` : ''}${matches(e) ? '' : ' vw-mark--dim'}`}
                    style={{ left: `${(minutesOfDay(e.event_time) / 1440) * 100}%` }}
                    aria-pressed={e.id === sel?.id} aria-label={`${fmtTime(e.event_time)} IST, ${e.currency ? `${fmtAmt(e)} ${e.currency}` : e.label}`}
                    title={`${fmtTime(e.event_time)} · ${e.currency ? `${fmtAmt(e)} ${e.currency}` : e.label}`}
                    onClick={() => setSelId(e.id)} />
                ))}
              </div>
              <div className="vw-axis__ticks" aria-hidden="true">
                {['00', '03', '06', '09', '12', '15', '18', '21', '24'].map(h => <span key={h}>{h}:00</span>)}
              </div>
            </div>
          )}

          <div ref={listRef} className="vw-scroll vw-tl-list">
            {visible.map(e => (
              <div key={e.id} className="vw-ev" data-selected={e.id === sel?.id}>
                <span className="vw-rail" aria-hidden="true"><span className={tone(e) || undefined} /></span>
                <button type="button" className="vw-ev__pick" aria-pressed={e.id === sel?.id} onClick={() => setSelId(e.id)}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="vw-mono" style={{ fontSize: 14, fontWeight: 500 }}>{e.dateOnly ? 'Date only' : fmtTime(e.event_time)}</span>
                    <span className="vw-muted" style={{ fontSize: 11 }}>{e.dateOnly ? 'no time' : 'IST'}{e.end_time ? ' · range' : ''}</span>
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flexWrap: 'wrap' }}>
                    {e.currency ? <>
                      <span className="vw-amt">{fmtAmt(e)}</span>
                      <span className={`vw-cur${tone(e) ? ` vw-cur--${tone(e)}` : ''}`}>{e.currency}</span>
                      {e.text && e.text !== `${e.amount} ${e.currency}` && <span className="vw-muted">{e.text}</span>}
                    </> : <>
                      <span style={{ fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{e.text}</span>
                    </>}
                    <span className="vw-muted">{e.type}</span>
                  </span>
                </button>
                <button type="button" className="vw-btn vw-btn--sm" onClick={() => { setSelId(e.id); openEvent(e); }}>View source ↗</button>
              </div>
            ))}
            {!all.length && <p className="vw-empty">{filtered ? 'No dated events in this time window.' : 'No dated events recorded for this case yet.'}</p>}
            {all.length > 0 && !visible.length && <p className="vw-empty">No events of this kind on this day.</p>}
          </div>
          <div className="vw-panel__foot">
            <span className="vw-muted">Amounts are shown in their original currency. No conversion is applied.</span>
            <span className="vw-muted">{all.length} events · {days.length} {days.length === 1 ? 'day' : 'days'}{filtered ? ' · filtered by the recorded-event time window' : ''}</span>
          </div>
        </section>

        {sel && (
            <section className="vw-panel vw-pad vw-timeline-selection" aria-label="Selected event">
              <span className="vw-eb">Selected event</span>
              {sel.currency ? (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                  <span className="vw-amt" style={{ fontSize: 30 }}>{fmtAmt(sel)}</span>
                  <span className={`vw-cur${tone(sel) ? ` vw-cur--${tone(sel)}` : ''}`}>{sel.currency}</span>
                </div>
              ) : <h2 className="vw-panel__title" style={{ fontSize: 20, overflowWrap: 'anywhere' }}>{sel.text}</h2>}
              <dl className="vw-kv">
                <dt>Date</dt><dd>{sel.dateOnly ? sel.day : fmtDay(sel.event_time)}</dd>
                <dt>Time</dt><dd className="vw-mono">{sel.dateOnly ? 'Not recorded' : `${fmtTime(sel.event_time)} IST`}</dd>
                {sel.end_time && <><dt>Until</dt><dd className="vw-mono">{sel.dateOnly ? String(sel.end_time).slice(0, 10) : `${fmtDay(sel.end_time)}, ${fmtTime(sel.end_time)} IST`}</dd></>}
                <dt>Type</dt><dd>{sel.type}</dd>
                {sel.time_basis && <><dt>Time basis</dt><dd>{BASIS[sel.time_basis] || sel.time_basis.replace(/_/g, ' ')}</dd></>}
                <dt>Sources</dt><dd>{sel.evidence_ids?.length || 0}</dd>
              </dl>
              <button type="button" className="vw-btn vw-btn--primary" onClick={() => openEvent(sel)}>View source ↗</button>
            </section>
        )}
      </div>
      {places}
    </div>
  );
}

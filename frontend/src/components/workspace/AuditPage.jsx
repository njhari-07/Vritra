// Audit: who did what, on which case, and when (GET /api/audit). Timestamps are stored in UTC
// and shown in IST. Expanded rows show only fields the API returns.
import React, { useMemo, useState } from 'react';
import { ChipGroup, Icon, dayKey, fmtDay, fmtTime12, minutesOfDay } from './shared';

const actionLabel = a => {
  const s = (a || 'unknown').replace(/_/g, ' ');
  return s[0].toUpperCase() + s.slice(1);
};
const kindOf = a => (/read|view|open|export/i.test(a) ? 'read' : /delete|reset|remove|revoke/i.test(a) ? 'danger'
  : /train|import|merge|create|update|write|review|decision|save|publish/i.test(a) ? 'write' : 'other');
const KIND_ICON = { read: <Icon.Graph />, write: <Icon.Chip />, danger: <Icon.Dot />, other: <Icon.Dot /> };

export default function AuditPage({ rows, caseId, query, setQuery }) {
  const entries = rows;
  const [action, setAction] = useState('all');
  const [openId, setOpenId] = useState(null);

  const actions = useMemo(() => {
    const counts = new Map();
    for (const e of entries) counts.set(e.action, (counts.get(e.action) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [entries]);
  const actors = useMemo(() => [...new Set(entries.map(e => e.actor))], [entries]);
  const needle = query.trim().toLowerCase();
  const visible = entries.filter(e => (action === 'all' || e.action === action)
    && (!needle || [actionLabel(e.action), e.action, e.actor, e.case_id, e.object_id].some(s => s && String(s).toLowerCase().includes(needle))));

  const groups = [];
  for (const e of visible) {
    const k = dayKey(e.at);
    if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, label: fmtDay(e.at), items: [] });
    groups[groups.length - 1].items.push(e);
  }
  const todayKey = dayKey(new Date());

  // Activity on the newest day, in 15-minute bins (wider bins when the day's span is long).
  const chart = useMemo(() => {
    if (!entries.length) return null;
    const k = dayKey(entries[0].at);
    const mins = entries.filter(e => dayKey(e.at) === k).map(e => minutesOfDay(e.at));
    const start = Math.floor(Math.min(...mins) / 60) * 60, end = Math.ceil((Math.max(...mins) + 1) / 60) * 60;
    const step = [15, 30, 60].find(s => (end - start) / s <= 32) || 60;
    const bins = [];
    for (let t = start; t < end; t += step) bins.push({ t, n: mins.filter(m => m >= t && m < t + step).length });
    const max = Math.max(...bins.map(b => b.n), 1);
    const hh = t => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    return { day: fmtDay(entries[0].at), step, bins: bins.map(b => ({ ...b, label: hh(b.t), h: b.n ? Math.max((b.n / max) * 100, 6) : 4 })) };
  }, [entries]);

  const exportLog = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(visible, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-${caseId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="vw">
      <div className="vw-audit-top">
        <div className="vw-audit-kpis">
          <div className="vw-panel vw-kpi"><span className="vw-eb">Actions recorded</span><span className="vw-kpi__n">{entries.length}</span></div>
          <div className="vw-panel vw-kpi"><span className="vw-eb">Actors</span><span className="vw-kpi__n">{actors.length}</span>
            <span className="vw-muted" style={{ overflowWrap: 'anywhere' }}>{actors.slice(0, 3).join(', ')}{actors.length > 3 ? '…' : ''}</span></div>
          {actions.slice(0, 2).map(([a, n], i) => (
            <div key={a} className="vw-panel vw-kpi"><span className="vw-eb">{actionLabel(a)}</span><span className="vw-kpi__n" style={{ color: i === 0 ? 'var(--link)' : 'var(--signal-text)' }}>{n}</span></div>
          ))}
        </div>
        {chart && (
          <section className="vw-panel vw-pad" aria-label="Activity over time" style={{ flex: '999 1 520px', minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8 }}>
              <span className="vw-eb vw-eb--signal">Activity · {chart.day}</span>
              <span className="vw-muted">Actions per {chart.step} minutes (IST)</span>
            </div>
            <div className="vw-bars" role="img" aria-label={`Actions per ${chart.step} minutes on ${chart.day}: ` + chart.bins.filter(b => b.n).map(b => `${b.n} at ${b.label}`).join(', ')}>
              {chart.bins.map((b, i) => (
                <div key={b.t} className="vw-bar" title={`${b.label} · ${b.n} ${b.n === 1 ? 'action' : 'actions'}`}>
                  <span style={{ color: 'var(--text-secondary)', fontSize: 11 }}>{b.n || ''}</span>
                  <i className={b.n ? 'hot' : undefined} style={{ height: `${b.h}%`, animationDelay: `${Math.min(i * 40, 900)}ms` }} />
                  <span className="vw-bar__lbl">{b.label}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <section className="vw-panel" aria-label="Activity history">
        <div className="vw-panel__head">
          <h2 className="vw-panel__title">Activity history</h2>
          <div className="vw-search" style={{ flex: '1 1 220px', maxWidth: 320 }}>
            <label htmlFor="audit-q" className="vw-sr">Search activity</label>
            <Icon.Search />
            <input id="audit-q" className="vw-input" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search actions, actors, IDs…" />
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <ChipGroup label="Filter by action" value={action} onChange={k => { setAction(k); setOpenId(null); }}
              options={[{ key: 'all', label: 'All', count: entries.length }, ...actions.map(([a, n]) => ({ key: a, label: actionLabel(a), count: n }))]} />
            <button type="button" className="vw-btn vw-btn--sm" onClick={exportLog} disabled={!visible.length}>Export shown</button>
          </div>
        </div>

        {groups.map(g => (
          <div key={g.k}>
            <div className="vw-daybar"><span className="vw-eb">{g.k === todayKey ? `Today · ${g.label}` : g.label} · {g.items.length}</span></div>
            {g.items.map(e => {
              const open = openId === e.id, kind = kindOf(e.action);
              return (
                <div key={e.id}>
                  <button type="button" className="vw-row-btn vw-log" aria-expanded={open} aria-controls={`log-${e.id}`} onClick={() => setOpenId(open ? null : e.id)}>
                    <span className="vw-mono" style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{fmtTime12(e.at)}</span>
                    <span className={`vw-ic vw-ic--${kind}`} aria-hidden="true">{KIND_ICON[kind]}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 14 }}>{actionLabel(e.action)}</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                        <span className="vw-actor" aria-hidden="true">{(e.actor || '?')[0].toUpperCase()}</span>{e.actor}
                      </span>
                    </span>
                    <span className="vw-casechip">{e.case_id}</span>
                    <Icon.Chevron className="chev" />
                  </button>
                  <div id={`log-${e.id}`} hidden={!open} className="vw-log-detail">
                    <dl className="vw-kv">
                      <dt>Action</dt><dd className="vw-mono">{e.action}</dd>
                      <dt>Actor</dt><dd>{e.actor}</dd>
                      <dt>Case</dt><dd className="vw-mono">{e.case_id}</dd>
                      <dt>Timestamp</dt><dd className="vw-mono">{fmtDay(e.at)}, {fmtTime12(e.at)} IST</dd>
                      {e.object_id && <><dt>Object</dt><dd className="vw-mono">{e.object_id}</dd></>}
                      <dt>Entry</dt><dd className="vw-mono">#{e.id}</dd>
                    </dl>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {!entries.length && <p className="vw-empty">No audit events recorded for this case.</p>}
        {entries.length > 0 && !visible.length && <p className="vw-empty">No activity matches your search.</p>}

        <div className="vw-panel__foot">
          <span className="vw-muted">Showing {visible.length} of {entries.length} actions · times in IST</span>
        </div>
      </section>
    </div>
  );
}

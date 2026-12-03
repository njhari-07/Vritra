// Quality: what each import added, recognised as a repeat, or quarantined (GET /api/quality).
// Outcome wording follows maha/store.py import_records: a repeat is a record already saved in
// this case; a quarantined row failed validation and was not saved.
import React, { useMemo, useState } from 'react';
import { ChipGroup, Icon, fmtDay, fmtTime12 } from './shared';

function kindOf(s) {
  if (s.statement_settings) return 'Bank statement';
  if (s.report_review?.kind === 'calls') return 'Call report';
  if (s.report_review?.kind === 'wires') return 'Wire report';
  if (s.legal_mentions?.length) return 'Court judgment';
  if (s.text_mentions?.length) return 'Text extraction';
  return 'Structured records';
}

export function toBatch(r) {
  const s = r.summary || {};
  return {
    id: r.id, short: r.id.slice(0, 8), caseId: r.case_id, at: r.created, kind: kindOf(s),
    name: s.statement_settings ? s.statement_name || 'Bank statement' : null,
    records: s.rows_seen || 0, accepted: s.accepted_new || 0, repeats: s.recognized_repeat || 0, quarantined: s.quarantined || 0,
    issues: s.issues || [], raw: r,
  };
}

const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);
const ring = (r, frac) => { const c = 2 * Math.PI * r; return `${(c * frac).toFixed(1)} ${c.toFixed(1)}`; };
const status = b => (b.quarantined > 0 ? { label: 'Needs review', tone: 'vw-warn' }
  : b.repeats > 0 ? { label: 'Has repeats', tone: 'vw-note' } : { label: 'Clean', tone: '' });
const locatorText = l => (l && typeof l === 'object'
  ? Object.entries(l).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(' · ')
  : String(l ?? ''));

export default function QualityPage({ rows, renderRecords, onOpenAudit }) {
  const batches = useMemo(() => rows.map(toBatch), [rows]);
  const [filter, setFilter] = useState('all');
  const [selId, setSelId] = useState(null);

  const tot = batches.reduce((t, b) => ({ records: t.records + b.records, accepted: t.accepted + b.accepted, repeats: t.repeats + b.repeats, quarantined: t.quarantined + b.quarantined }),
    { records: 0, accepted: 0, repeats: 0, quarantined: 0 });
  const acc = pct(tot.accepted, tot.records);
  const tests = { all: () => true, rep: b => b.repeats > 0, quar: b => b.quarantined > 0, issues: b => b.issues.length > 0 };
  const shown = batches.filter(tests[filter]);
  const sel = batches.find(b => b.id === selId) ?? shown[0] ?? batches[0];

  if (!batches.length) {
    return <div className="vw"><section className="vw-panel vw-pad" aria-label="Import quality ledger">
      <span className="vw-eb">Import quality ledger</span>
      <p className="vw-sub">No imports recorded for this case yet. Add evidence from Import records or load a sample dataset.</p>
    </section></div>;
  }

  const records = sel ? renderRecords(sel.raw) : null;

  return (
    <div className="vw">
      <section className="vw-strip" aria-label="Import health">
        <div className="vw-panel vw-kpi" style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r="23" fill="none" stroke="var(--bg-subtle)" strokeWidth="6" />
            <circle cx="28" cy="28" r="23" fill="none" stroke="var(--link)" strokeWidth="6" strokeLinecap="round" strokeDasharray={ring(23, acc / 100)} transform="rotate(-90 28 28)" />
          </svg>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}><span className="vw-kpi__n" style={{ color: 'var(--link)' }}>{acc}%</span><span className="vw-eb">Accepted</span></div>
        </div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Batches</span><span className="vw-kpi__n">{batches.length}</span></div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Records</span><span className="vw-kpi__n">{tot.records.toLocaleString('en-IN')}</span></div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Repeats</span><span className="vw-kpi__n" style={{ color: 'var(--sky)' }}>{tot.repeats.toLocaleString('en-IN')}</span></div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Quarantined</span><span className="vw-kpi__n" style={{ color: 'var(--trail)' }}>{tot.quarantined.toLocaleString('en-IN')}</span></div>
      </section>

      <div className="vw-body">
        <section className="vw-panel" aria-label="Import quality ledger" style={{ flex: '999 1 640px', minWidth: 0 }}>
          <div className="vw-panel__head">
            <h2 className="vw-panel__title" style={{ marginRight: 'auto' }}>Import quality ledger</h2>
            <ChipGroup label="Filter batches" value={filter} onChange={setFilter} options={[
              { key: 'all', label: 'All', count: batches.length },
              { key: 'rep', label: 'Has repeats', count: batches.filter(tests.rep).length },
              { key: 'quar', label: 'Has quarantined', count: batches.filter(tests.quar).length },
              { key: 'issues', label: 'Has notes', count: batches.filter(tests.issues).length },
            ]} />
          </div>
          <div style={{ overflowX: 'auto' }}>
            <div className="vw-table">
              <div className="vw-thead" aria-hidden="true">
                {['Batch', 'Records', 'Outcome', 'Status', 'Imported'].map(h => <span key={h} className="vw-eb">{h}</span>)}
              </div>
              {shown.map(b => {
                const st = status(b);
                return (
                  <button key={b.id} type="button" className="vw-row-btn vw-trow" aria-pressed={b.id === sel?.id} onClick={() => setSelId(b.id)}
                    aria-label={`Batch ${b.short}, ${b.kind}, ${b.records} records, ${st.label}`}>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span className="vw-mono" style={{ fontWeight: 500 }}>{b.name || b.short}</span>
                      <span className="vw-muted" style={{ fontSize: 11 }}>{b.kind} · {b.caseId}</span>
                    </span>
                    <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 16 }}>{b.records}</span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span className="vw-stack" aria-hidden="true"><span className="a" style={{ width: `${pct(b.accepted, b.records)}%` }} /><span className="r" style={{ width: `${pct(b.repeats, b.records)}%` }} /><span className="q" style={{ width: `${pct(b.quarantined, b.records)}%` }} /></span>
                      <span className="vw-mono vw-muted" style={{ fontSize: 11 }}>{b.accepted} accepted · {b.repeats} repeats · {b.quarantined} quarantined</span>
                    </span>
                    <span className={`vw-ok ${st.tone}`}>{!st.tone && <Icon.Check />}{st.label}</span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}><span>{fmtDay(b.at)}</span><span className="vw-mono vw-muted" style={{ fontSize: 11 }}>{fmtTime12(b.at)} IST</span></span>
                  </button>
                );
              })}
              {!shown.length && <p className="vw-empty">No batches match this filter.</p>}
            </div>
          </div>
          <div className="vw-panel__foot">
            <span className="vw-muted">Showing {shown.length} of {batches.length} {batches.length === 1 ? 'batch' : 'batches'} · newest first</span>
          </div>
        </section>

        {sel && (
          <aside className="vw-panel" aria-label="Batch detail" style={{ flex: '1 1 340px', maxWidth: '100%' }}>
            <div className="vw-pad" style={{ borderBottom: '1px solid var(--border-subtle)', gap: 6 }}>
              <span className="vw-eb vw-eb--signal">Batch detail · {sel.kind}</span>
              <h2 className="vw-panel__title vw-mono" style={{ fontSize: 20, overflowWrap: 'anywhere' }}>{sel.name || sel.short}</h2>
              <span className="vw-muted">{sel.name && <>{sel.short} · </>}{sel.caseId} · {fmtDay(sel.at)}, {fmtTime12(sel.at)} IST</span>
            </div>
            <div className="vw-pad" style={{ flexDirection: 'row', alignItems: 'center', gap: 18, borderBottom: '1px solid var(--border-subtle)', flexWrap: 'wrap' }}>
              <svg width="96" height="96" viewBox="0 0 96 96" role="img" aria-label={`${pct(sel.accepted, sel.records)}% accepted`}>
                <circle cx="48" cy="48" r="40" fill="none" stroke="var(--bg-subtle)" strokeWidth="10" />
                <circle cx="48" cy="48" r="40" fill="none" stroke="var(--link)" strokeWidth="10" strokeDasharray={ring(40, sel.records ? sel.accepted / sel.records : 0)} transform="rotate(-90 48 48)" />
                <text x="48" y="54" textAnchor="middle" fill="var(--text-primary)" style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 20 }}>{pct(sel.accepted, sel.records)}%</text>
              </svg>
              <dl className="vw-kv" style={{ gridTemplateColumns: 'auto auto' }}>
                <dt>Records</dt><dd className="vw-mono">{sel.records}</dd>
                <dt style={{ color: 'var(--link)' }}>Accepted</dt><dd className="vw-mono">{sel.accepted}</dd>
                <dt style={{ color: 'var(--sky)' }}>Repeats</dt><dd className="vw-mono">{sel.repeats}</dd>
                <dt style={{ color: 'var(--trail)' }}>Quarantined</dt><dd className="vw-mono">{sel.quarantined}</dd>
              </dl>
            </div>
            <div className="vw-pad" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <span className="vw-eb">What the outcomes mean</span>
              <div className="vw-legend"><i style={{ background: 'var(--link)' }} /><span><b style={{ color: 'var(--text-primary)' }}>Accepted</b>: saved as new evidence, linked to its place in the source.</span></div>
              <div className="vw-legend"><i style={{ background: 'var(--sky)' }} /><span><b style={{ color: 'var(--text-primary)' }}>Repeat</b>: the same record was already saved in this case, so it was not added twice.</span></div>
              <div className="vw-legend"><i style={{ background: 'var(--trail)' }} /><span><b style={{ color: 'var(--text-primary)' }}>Quarantined</b>: failed validation and was not saved. The reason is listed below.</span></div>
            </div>
            {sel.issues.length > 0 && (
              <div className="vw-pad" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <span className="vw-eb">Row notes · {sel.issues.length}</span>
                <div className="vw-scroll" style={{ maxHeight: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {sel.issues.map((x, i) => (
                    <div key={i} className={`vw-issue${x.severity === 'warning' ? ' vw-issue--warning' : ''}`}>
                      <span className="vw-mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{locatorText(x.locator)}</span><br />{x.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {records && (
              <div className="vw-pad vw-records" id="quality-records" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <span className="vw-eb">Records in this batch</span>
                {records}
              </div>
            )}
            <div className="vw-panel__foot">
              <button type="button" className="vw-btn" style={{ flex: 1 }} onClick={() => onOpenAudit(sel)}>Open in Audit</button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

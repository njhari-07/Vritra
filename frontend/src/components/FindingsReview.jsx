import React, { useMemo, useState } from 'react';
import { cn } from '../lib/utils';
import { formatCaseTime } from '../case-time';
import EvidenceBoard from './EvidenceBoard';
import './findings-review.css';

/* Findings review (approved handoff): ranked list · evidence board · detail and decision panel.
   Every line of text is built from fields the backend returned. Nothing is inferred or invented.
   Colours use theme tokens, so the panel follows the workspace's light and dark modes:
   review (violet) = isolation forest, loop (coral) = fund-flow loops only,
   trust (blue) = cross-case, signal (teal) = centrality, evidence (gold) = sources and primary action. */

const KIND = {
  isolation_forest: {
    title: 'Unusual amount or time', tech: 'ISOLATION FOREST', tone: 'review',
    blurb: 'Ranked within comparable transaction groups using amount and, when available, hour.',
    icon: 'M3 12h4l3-8 4 16 3-8h4'
  },
  fund_flow: {
    title: 'Possible money loops', tech: 'FUND FLOW', tone: 'loop',
    blurb: 'Date-ordered, same-currency transfers that come back to where they started.',
    icon: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4'
  },
  fund_pattern: {
    title: 'Transfer patterns', tech: 'FUND FLOW PATTERN', tone: 'loop',
    blurb: 'Related transfers within a recorded time window. Open the source rows to evaluate the pattern.',
    icon: 'M3 7h5l8 10h5M3 17h5l8-10h5',
  },
  cross_case: {
    title: 'Seen in more than one case', tech: 'CROSS-CASE', tone: 'trust',
    blurb: 'The same entity referenced in cases your token can open.',
    icon: 'M8 12a4 4 0 1 0 0-.01M16 12a4 4 0 1 0 0-.01'
  },
  centrality: {
    title: 'Central in the network', tech: 'CENTRALITY · COMMUNITY', tone: 'signal',
    blurb: 'Ranked by PageRank. Degree, betweenness and community explain each entity’s position.',
    icon: 'M10 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M3.2 5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M17.2 5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M3.2 19a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M17.2 19a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0M6.4 6.4l4.2 4.2M17.6 6.4l-4.2 4.2M6.4 17.6l4.2-4.2M17.6 17.6l-4.2-4.2'
  }
};
// Static class names per tone (Tailwind needs them spelled out).
const TONE = {
  review: { text: 'tw:text-review', soft: 'tw:bg-review/12', bar: 'tw:bg-review', ring: 'tw:border-review/50' },
  loop: { text: 'tw:text-loop', soft: 'tw:bg-loop/12', bar: 'tw:bg-loop', ring: 'tw:border-loop/50' },
  trust: { text: 'tw:text-trust', soft: 'tw:bg-trust/12', bar: 'tw:bg-trust', ring: 'tw:border-trust/50' },
  signal: { text: 'tw:text-signal', soft: 'tw:bg-signal/12', bar: 'tw:bg-signal', ring: 'tw:border-signal/50' }
};
const STATE = {
  pending: { label: 'PENDING', cls: 'tw:border tw:border-border tw:text-muted-foreground' },
  relevant: { label: '✓ RELEVANT', cls: 'tw:bg-signal/14 tw:text-signal' },
  insufficient_evidence: { label: 'NEEDS EVIDENCE', cls: 'tw:border tw:border-dashed tw:border-evidence/60 tw:text-evidence' },
  not_relevant: { label: 'NOT RELEVANT', cls: 'tw:bg-muted tw:text-muted-foreground tw:line-through' }
};
const DECISIONS = [['relevant', 'Relevant'], ['insufficient_evidence', 'Need evidence'], ['not_relevant', 'Not relevant']];
const DECISION_ON = {
  relevant: 'tw:bg-signal/16 tw:text-signal',
  insufficient_evidence: 'tw:bg-evidence/16 tw:text-evidence',
  not_relevant: 'tw:bg-muted tw:text-foreground'
};

const kindOf = l => (l.techniques.includes('isolation_forest') ? 'isolation_forest'
  : l.techniques.includes('fund_flow') ? 'fund_flow'
    : l.techniques.includes('fund_pattern') ? 'fund_pattern'
      : l.techniques.includes('cross_case') ? 'cross_case' : 'centrality');
const patternLabels = {
  fan_in: 'Fan-in · one recipient',
  fan_out: 'Fan-out · one sender',
  rapid_pass_through: 'Rapid pass-through',
  scatter_gather: 'Split and recombine',
};
const money = (v, cur) => {
  if (v == null || v === '') return 'Amount unavailable';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + (cur ? ' ' + cur : '');
};
const hh = h => (h == null ? '—' : String(h).padStart(2, '0') + ':00 UTC');
const ref = l => 'F-' + l.id.slice(0, 6).toUpperCase();
const scopeLabel = s => s?.split(':').map(part => part === 'date-only' ? 'date only' : part).join(' · ') || '';

const Pill = ({ className, children }) => (
  <span className={cn('tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:px-2.5 tw:py-1 tw:font-mono tw:text-[11px] tw:tracking-[0.04em] tw:whitespace-nowrap', className)}>{children}</span>
);
const Bar = ({ pct, className }) => (
  <div className="tw:h-2 tw:overflow-hidden tw:rounded tw:bg-muted">
    <div className={cn('tw:h-full tw:rounded tw:transition-[width] tw:duration-500', className)} style={{ width: `${Math.max(3, Math.min(100, pct))}%` }} />
  </div>
);
const Icon = ({ d, className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={cn('tw:size-5 tw:fill-none tw:stroke-current tw:[stroke-linecap:round] tw:[stroke-linejoin:round] tw:[stroke-width:1.9]', className)}><path d={d} /></svg>
);

/* ---------- per-technique card bodies ---------- */

function IsolationBody({ l, ctx }) {
  const t = ctx.node(l.subject_ids[0]);
  const a = t?.attrs || {};
  const cur = a.payment_currency || l.score_scope?.split(':')[1];
  const amount = a.amount_paid ?? (l.model_inputs ? Math.expm1(l.model_inputs.log1p_amount_paid) : null);
  const hour = l.model_inputs?.hour_utc;
  const g = ctx.group;
  const amounts = g.items.map(x => Number(ctx.node(x.subject_ids[0])?.attrs?.amount_paid)).filter(Number.isFinite);
  const n = Number(amount);
  const sizeNote = amounts.length > 1 && n === Math.max(...amounts) ? 'Largest flagged in this set'
    : amounts.length > 1 && n === Math.min(...amounts) ? 'Smallest flagged in this set' : null;
  return (
    <div className="fr-anomaly">
      <div className="tw:grid tw:min-w-0 tw:gap-1">
        <span className="tw:text-xs tw:text-muted-foreground">Transaction amount</span>
        <span className="tw:flex tw:flex-wrap tw:items-baseline tw:gap-2">
          <strong className="fr-anomaly-amount">{money(amount)}</strong>
          <span className="tw:font-mono tw:text-[13px] tw:text-muted-foreground">{cur}</span>
        </span>
        <span className="tw:text-[13px] tw:text-muted-foreground">
          {formatCaseTime(a.event_time, a.time_basis)}{a.payment_format ? ` · ${a.payment_format}` : ''}
        </span>
      </div>
      <div className="fr-anomaly-score">
        <div className="fr-anomaly-score-head">
          <span>Unusual in this set</span>
          <span className="fr-anomaly-rank">{l.behavior_score?.toFixed(2)} · #{ctx.rank} of {g.items.length} shown</span>
        </div>
        <Bar pct={(l.behavior_score ?? 0) * 100} className="tw:bg-review" />
        <div className="tw:flex tw:flex-wrap tw:gap-1.5">
          <Pill className="tw:bg-muted tw:text-foreground/80">{hour == null ? 'Amount only' : `Model hour ${hh(hour)}`}</Pill>
          {sizeNote && <Pill className="tw:bg-muted tw:text-foreground/80">{sizeNote}</Pill>}
        </div>
      </div>
    </div>
  );
}

function LoopBody({ l, ctx }) {
  const hops = (l.transaction_ids || [])
    .map(id => ({ id, e: ctx.txEdge(id), t: ctx.node(id) }));
  const route = hops.length && hops[0].e ? [hops[0].e.source, ...hops.map(h => h.e?.target)] : [...l.subject_ids, l.subject_ids[0]];
  const label = id => ctx.node(id)?.label || id?.split(':').pop()?.slice(0, 8) || '?';
  return (
    <div className="tw:grid tw:gap-3.5">
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-1.5">
        {route.map((id, i) => (
          <React.Fragment key={i}>
            {i > 0 && (
              <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true" className="tw:shrink-0 tw:text-loop">
                <path className="tw:animate-lp-dash" d="M1 6h19" stroke="currentColor" strokeWidth="2" strokeDasharray="5 4" fill="none" />
                <path d="M16 2l5 4-5 4" stroke="currentColor" strokeWidth="2" fill="none" />
              </svg>
            )}
            <span className={cn('tw:rounded-[10px] tw:border tw:bg-background tw:px-3 tw:py-1.5 tw:font-mono tw:text-[13px] tw:text-evidence',
              i === route.length - 1 && i > 0 ? 'tw:border-dashed tw:border-evidence/50' : 'tw:border-evidence/45')}>{label(id)}</span>
          </React.Fragment>
        ))}
      </div>
      <div className="tw:grid tw:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] tw:gap-2">
        {hops.map((h, i) => (
          <div key={h.id} className="tw:grid tw:gap-0.5 tw:rounded-xl tw:border tw:border-border tw:bg-background tw:px-3 tw:py-2.5">
            <span className="tw:font-mono tw:text-[11px] tw:text-muted-foreground">Hop {i + 1} · {formatCaseTime(h.e?.attrs?.event_time, h.e?.attrs?.time_basis)}</span>
            <strong className="tw:text-[15px] tw:text-foreground tw:tabular-nums">{money(h.t?.attrs?.amount_paid, h.t?.attrs?.payment_currency)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function CrossBody({ l, ctx }) {
  const n = ctx.node(l.subject_ids[0]);
  const name = n?.label || l.subject_ids[0];
  return (
    <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-4">
      <div className="tw:grid tw:size-14 tw:place-items-center tw:rounded-full tw:border-2 tw:border-trust tw:bg-trust/15 tw:font-display tw:font-semibold tw:text-foreground">
        {name.split(/\s+/).map(w => w[0]).join('').slice(0, 2)}
      </div>
      <div className="tw:grid tw:min-w-[200px] tw:flex-1 tw:gap-1.5">
        <strong className="tw:font-display tw:text-[22px] tw:text-foreground">{name}</strong>
        <div className="tw:flex tw:flex-wrap tw:gap-1.5">{l.case_ids.map(c => <Pill key={c} className="tw:bg-trust/14 tw:text-trust">{c}</Pill>)}</div>
      </div>
    </div>
  );
}

function PatternBody({ l, ctx }) {
  const transfers = l.transaction_ids.map(ctx.txEdge).filter(Boolean);
  return (
    <div className="tw:grid tw:gap-2">
      <strong className="tw:text-lg">{patternLabels[l.pattern]}</strong>
      <ul className="tw:m-0 tw:grid tw:list-none tw:gap-2 tw:p-0">
        {transfers.map(transfer => <li key={transfer.id} className="tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:rounded-lg tw:border tw:border-border tw:bg-background tw:px-3 tw:py-2">
          <span>{ctx.node(transfer.source)?.label || transfer.source} → {ctx.node(transfer.target)?.label || transfer.target}</span>
          <span className="tw:text-sm tw:text-muted-foreground">{money(transfer.attrs.amount_paid, transfer.attrs.payment_currency)} · {formatCaseTime(transfer.attrs.event_time, transfer.attrs.time_basis)}</span>
        </li>)}
      </ul>
    </div>
  );
}

function CentralityBody({ l, ctx }) {
  const n = ctx.node(l.subject_ids[0]);
  const s = l.structural_context || {};
  const max = ctx.maxMetric;
  const metrics = [['Degree', 'degree'], ['Betweenness', 'betweenness'], ['PageRank', 'pagerank']];
  return (
    <div className="tw:grid tw:gap-3.5">
      <div className="tw:flex tw:flex-wrap tw:items-baseline tw:gap-2.5">
        <strong className="tw:font-display tw:text-[22px] tw:text-foreground">{n?.label || l.subject_ids[0]}</strong>
        <span className="tw:text-[13px] tw:text-muted-foreground">{n?.type || 'Entity'}{s.community != null ? ` · community ${s.community + 1}` : ''}</span>
      </div>
      <div className="tw:grid tw:grid-cols-3 tw:gap-3 tw:max-sm:grid-cols-1">
        {metrics.map(([k, key]) => (
          <div key={key} className="tw:grid tw:gap-1.5">
            <span className="tw:flex tw:justify-between tw:text-xs"><span className="tw:text-muted-foreground">{k}</span><span className="tw:font-mono tw:text-signal">{(s[key] ?? 0).toFixed(3)}</span></span>
            <Bar pct={max[key] ? ((s[key] ?? 0) / max[key]) * 100 : 0} className="tw:bg-signal" />
          </div>
        ))}
      </div>
    </div>
  );
}

const BODY = { isolation_forest: IsolationBody, fund_flow: LoopBody, fund_pattern: PatternBody, cross_case: CrossBody, centrality: CentralityBody };

function details(l, kind, ctx) {
  if (kind === 'isolation_forest') return [
    ['Model', l.model], ['Inputs', l.model_inputs ? `log1p(amount) = ${l.model_inputs.log1p_amount_paid.toFixed(2)}${l.model_inputs.hour_utc == null ? '' : ` · UTC hour = ${l.model_inputs.hour_utc}`}` : '—'],
    ['Scope', scopeLabel(l.score_scope)], ['Score meaning', 'Relative anomaly rank within the fitted transaction group']];
  if (kind === 'fund_flow') return [
    ['Rule', 'Chronological, same currency, up to 5 hops'], ['Transactions', String(l.transaction_ids?.length ?? 0)],
    ['Accounts', l.subject_ids.map(id => ctx.node(id)?.label || id).join(', ')], ['Meaning', 'Possible route, not proof of identical funds']];
  if (kind === 'fund_pattern') return [
    ['Matched rows', String(l.transaction_ids.length)], ['Method', 'Time-window rules on completed transfers with matching currency and time basis'],
    ['Review', 'Check account context, supporting docs and ordinary payment explanations']];
  if (kind === 'centrality') return [
    ['Community', l.structural_context?.community != null ? `Louvain #${l.structural_context.community + 1}` : '—'],
    ['Cases', l.case_ids.join(', ')], ['Excluded from scoring', 'Case, document, and evidence nodes'], ['Meaning', 'Position in the observed network']];
  return [['Cases', l.case_ids.join(', ')], ['Visible because', 'Your token covers these cases']];
}

/* ---------- header stats (shown in the workspace page header) ---------- */

export function FindingStats({ leads, analysis, behavior }) {
  const reviewed = leads.filter(l => (l.review_state || 'pending') !== 'pending').length;
  const total = leads.length;
  const coverage = analysis?.traceability_coverage;
  const blocked = analysis?.blocked_untraceable;
  const pct = total ? reviewed / total : 0;
  const R = 15, C = 2 * Math.PI * R;
  return (
    <dl className="fr-stats" aria-label="Review progress">
      <div className="fr-stat fr-stat-ring">
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r={R} className="fr-ring-track" />
          <circle cx="20" cy="20" r={R} className="fr-ring-fill" strokeDasharray={`${Math.max(pct * C, 2)} ${C}`} transform="rotate(-90 20 20)" />
        </svg>
        <div><dd><b>{reviewed}</b><span> / {total}</span></dd><dt>Reviewed</dt></div>
      </div>
      <div className="fr-stat">
        <dd className="fr-signal"><b>{coverage != null ? `${Math.round(coverage * 100)}%` : '—'}</b></dd>
        <dt>Case findings with source references{blocked > 0 ? ` · ${blocked} blocked` : ''}</dt>
      </div>
      <div className="fr-stat">
        <dd><b className="fr-stat-words">{behavior ? 'Transaction patterns' : 'Network structure'}</b></dd>
        <dt>{behavior ? 'Anomaly scores compare records within a fitted group' : 'Based on the relationships in this case graph'}</dt>
      </div>
    </dl>
  );
}

/* ---------- list rows ---------- */

const RANKED_BY = { centrality: 'PageRank', isolation_forest: 'unusualness score', fund_flow: 'route length', fund_pattern: 'matched rows', cross_case: 'cases' };

function rankValue(finding, kind) {
  if (kind === 'centrality') return finding.structural_context?.pagerank ?? 0;
  if (kind === 'isolation_forest') return finding.behavior_score ?? 0;
  if (kind === 'cross_case') return finding.case_count ?? finding.case_ids?.length ?? 0;
  return finding.transaction_ids?.length ?? 0;
}

function metricOf(l, kind) {
  if (kind === 'centrality') return `PR ${(l.structural_context?.pagerank ?? 0).toFixed(3)}`;
  if (kind === 'isolation_forest') return `SCORE ${(l.behavior_score ?? 0).toFixed(2)}`;
  if (kind === 'fund_flow') return `${l.transaction_ids?.length ?? 0} HOPS`;
  if (kind === 'fund_pattern') return `${l.transaction_ids?.length ?? 0} ROWS`;
  return `${rankValue(l, kind)} CASES`;
}

function subOf(l, node) {
  const c = l.structural_context?.community;
  return `${node?.type || 'Entity'}${c != null ? ` · community ${c + 1}` : ''}`;
}

const TypeMark = ({ type, tone }) => (
  type === 'Account' ? <i className="fr-mark fr-mark-square" aria-hidden="true" />
    : type === 'Person' ? <i className="fr-mark fr-mark-dot" aria-hidden="true" />
      : <i className="fr-mark fr-mark-dot" style={{ background: `var(--${tone})` }} aria-hidden="true" />
);

function FindingRow({ l, kind, index, node, selected, onSelect }) {
  const st = STATE[l.review_state] || STATE.pending;
  return (
    <li>
      <button type="button" className={cn('fr-row', selected && 'on')} aria-pressed={selected} onClick={() => onSelect(l.id)}>
        <span className="fr-row-n">{String(index + 1).padStart(2, '0')}</span>
        <TypeMark type={node?.type} tone={KIND[kind].tone} />
        <span className="fr-row-main">
          <b>{node?.label || l.subject_ids?.[0] || ref(l)}</b>
          <small>{subOf(l, node)}</small>
        </span>
        <span className="fr-row-end">
          <Pill className={st.cls}>{st.label}</Pill>
          <small>{metricOf(l, kind)}</small>
        </span>
      </button>
    </li>
  );
}

/* ---------- detail panel ---------- */

function MetricRows({ l, max }) {
  const s = l.structural_context || {};
  return (
    <div className="fr-metrics">
      {[['Degree', 'degree'], ['Betweenness', 'betweenness'], ['PageRank', 'pagerank']].map(([label, key]) => (
        <div key={key} className="fr-metric">
          <span>{label}</span><b>{(s[key] ?? 0).toFixed(3)}</b>
          <div className="fr-bar"><i style={{ width: `${Math.max(3, Math.min(100, max[key] ? ((s[key] ?? 0) / max[key]) * 100 : 0))}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

function FindingDetail({ l, kind, ctx, onReview, onOpen }) {
  const [why, setWhy] = useState(false);
  const k = KIND[kind], tone = TONE[k.tone], st = STATE[l.review_state] || STATE.pending;
  const node = ctx.node(l.subject_ids?.[0]);
  const Body = BODY[kind];
  return (
    <aside className="fr-panel fr-detail" aria-label={`Finding ${ref(l)}`}>
      <div className="fr-detail-scroll">
        <div className="fr-detail-head">
          <div className="fr-detail-pills">
            <Pill className={cn(tone.soft, tone.text)}>{k.tech}</Pill>
            <Pill className={st.cls}>{st.label}</Pill>
          </div>
          <h2>{node?.label || k.title}</h2>
          <p className="fr-detail-sub">{subOf(l, node)}<span>{ref(l)}</span></p>
        </div>
        <div className="fr-detail-body">
          {kind === 'centrality' ? <MetricRows l={l} max={ctx.maxMetric} /> : <Body l={l} ctx={ctx} />}
          <p className="fr-reason">{l.reason}</p>
          <div className="fr-detail-links">
            <span className="fr-sources">
              <Icon d="M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h4" className="tw:size-4" />
              {l.evidence_ids.length} source{l.evidence_ids.length === 1 ? '' : 's'}
            </span>
            <button type="button" className="fr-link" aria-expanded={why} onClick={() => setWhy(w => !w)}>{why ? 'Hide details' : 'Why flagged?'}</button>
          </div>
          {why && (
            <dl className="fr-why">
              {details(l, kind, ctx).map(([dt, dd]) => (
                <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>
              ))}
            </dl>
          )}
        </div>
      </div>
      <div className="fr-decide">
        <p className="fr-eyebrow">Your decision</p>
        <div role="group" aria-label="Your decision" className="fr-segment">
          {DECISIONS.map(([s, label]) => (
            <button key={s} type="button" aria-pressed={l.review_state === s} onClick={() => onReview(l, s)}
              className={cn(l.review_state === s && 'on', 'fr-seg-' + s)}>{label}</button>
          ))}
        </div>
        <button type="button" className="fr-cta" onClick={() => onOpen(l)}>Review evidence <span aria-hidden="true">→</span></button>
      </div>
    </aside>
  );
}

/* ---------- page ---------- */

const VISIBLE_ROWS = 3;

export default function FindingsReview({ leads, graph, analysis, tabLabel, search, setSearch, onReview, onOpen, onOpenGraph }) {
  const [picked, setPicked] = useState(null);
  const [more, setMore] = useState({});

  const ctx0 = useMemo(() => {
    const nodes = new Map((graph?.nodes || []).map(n => [n.id, n]));
    const byTx = new Map();
    (graph?.edges || []).forEach(e => { const t = e.attrs?.transaction_id; if (e.type === 'TRANSACTED_WITH' && t) byTx.set(t, e); });
    return { node: id => nodes.get(id), txEdge: id => byTx.get(id) };
  }, [graph]);

  const q = search.trim().toLowerCase();
  const visible = leads.filter(l => !q || (l.reason + ' ' + l.subject_ids.map(id => ctx0.node(id)?.label || id).join(' ')).toLowerCase().includes(q));

  // Groups: by technique; isolation forest also by score scope. Ranked by score inside each group.
  const groups = useMemo(() => {
    const map = new Map();
    visible.forEach(l => {
      const kind = kindOf(l);
      const key = kind === 'isolation_forest' ? `${kind}|${l.score_scope || ''}` : kind;
      if (!map.has(key)) map.set(key, { key, kind, scope: kind === 'isolation_forest' ? scopeLabel(l.score_scope) : '', items: [] });
      map.get(key).items.push(l);
    });
    const order = ['centrality', 'fund_flow', 'fund_pattern', 'cross_case', 'isolation_forest'];
    return [...map.values()]
      .map(g => ({ ...g, items: [...g.items].sort((a, b) => rankValue(b, g.kind) - rankValue(a, g.kind) || a.id.localeCompare(b.id)) }))
      .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.items.length - a.items.length);
  }, [visible]);

  const maxMetric = useMemo(() => {
    const m = { degree: 0, betweenness: 0, pagerank: 0 };
    leads.forEach(l => Object.keys(m).forEach(k => { m[k] = Math.max(m[k], l.structural_context?.[k] ?? 0); }));
    return m;
  }, [leads]);

  // The selected finding: the one the investigator picked, else the top of the first group.
  const flat = groups.flatMap(g => g.items.map(l => ({ l, g })));
  const current = flat.find(x => x.l.id === picked) || flat[0];
  const selectedGroup = current?.g;
  // The board shows the top findings of the selected finding's group, always including the selected one.
  const boardFindings = useMemo(() => {
    if (!current) return [];
    const top = selectedGroup.items.slice(0, 3);
    return top.some(l => l.id === current.l.id) ? top : [...top.slice(0, 2), current.l];
  }, [current, selectedGroup]);

  const anomalyGroups = analysis?.anomaly_status || [];
  const single = groups.length === 1 ? KIND[groups[0].kind] : null;
  const ctxFor = g => ({ ...ctx0, group: g, maxMetric, rank: g.items.indexOf(current?.l) + 1 });

  return (
    <section className="fr" aria-label={`${tabLabel} findings`}>
      {tabLabel === 'Flagged behaviour' && <section className="tw:grid tw:gap-2 tw:rounded-2xl tw:border tw:border-border tw:bg-card tw:p-4" aria-label="Transaction groups scored">
        <h2 className="tw:m-0 tw:text-base">Transaction groups for Isolation Forest</h2>
        {anomalyGroups.length ? <ul className="tw:m-0 tw:grid tw:list-none tw:gap-2 tw:p-0">
          {anomalyGroups.map((group, index) => <li key={group.scope || index} className="tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:rounded-lg tw:bg-muted/40 tw:px-3 tw:py-2 tw:text-sm">
            <span>{group.dataset} · {group.currency} · {group.count} eligible rows</span>
            <span>{(group.features?.includes('hour_utc') ?? true) ? 'Amount + UTC hour' : 'Amount only'}
              {group.status === 'insufficient_records' ? ` · needs ${group.min_records ?? 8} rows` : ` · ${group.ranked ?? Math.min(group.count, 5)} ranked for review`}</span>
          </li>)}
        </ul> : <p className="tw:m-0 tw:text-sm tw:text-muted-foreground">{analysis
          ? 'No eligible payments in this case graph. Saved statements can be opened in Quality.'
          : 'Transaction group results are unavailable.'}</p>}
      </section>}
      {tabLabel === 'Flagged behaviour' && (analysis?.fund_flow_truncated || analysis?.fund_patterns_truncated) &&
        <p role="status" className="tw:m-0 tw:text-sm tw:text-muted-foreground">A fund-flow search reached its result or scan limit. More routes may exist.</p>}

      <div className="fr-layout">
        {/* ranked list */}
        <section className="fr-panel fr-list" aria-label="Ranked findings">
          <div className="fr-list-head">
            <h2>{single ? single.title : tabLabel}</h2>
            <Pill className="fr-count">{visible.length} FINDING{visible.length === 1 ? '' : 'S'}</Pill>
          </div>
          <label className="fr-search">
            <Icon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5" className="tw:size-4" />
            <span className="tw:sr-only">Search findings</span>
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search entities or accounts…" />
          </label>
          <div className="fr-list-scroll">
            {groups.map(g => {
              const open = q || more[g.key];
              const rows = open ? g.items : g.items.slice(0, VISIBLE_ROWS);
              const hidden = g.items.length - rows.length;
              return (
                <div key={g.key} className="fr-group">
                  {!single && <p className="fr-group-title">{KIND[g.kind].title}{g.scope ? ` · ${g.scope}` : ''} <span>{g.items.length}</span></p>}
                  <p className="fr-eyebrow">Ranked by {RANKED_BY[g.kind]}</p>
                  <ol className="fr-rows">
                    {rows.map((l, i) => (
                      <FindingRow key={l.id} l={l} kind={g.kind} index={i} node={ctx0.node(l.subject_ids?.[0])}
                        selected={current?.l.id === l.id} onSelect={setPicked} />
                    ))}
                  </ol>
                  {hidden > 0 && <button type="button" className="fr-link fr-more" onClick={() => setMore(m => ({ ...m, [g.key]: true }))}>Show {hidden} more finding{hidden === 1 ? '' : 's'}</button>}
                  {!q && more[g.key] && g.items.length > VISIBLE_ROWS && <button type="button" className="fr-link fr-more" onClick={() => setMore(m => ({ ...m, [g.key]: false }))}>Show fewer</button>}
                </div>
              );
            })}
            {!groups.length && <p className="fr-empty">No findings match this view.</p>}
          </div>
        </section>

        <EvidenceBoard findings={boardFindings} selectedId={current?.l.id} onSelect={setPicked} graph={graph} onOpenGraph={onOpenGraph} />

        {current
          ? <FindingDetail key={current.l.id} l={current.l} kind={current.g.kind} ctx={ctxFor(current.g)} onReview={onReview} onOpen={onOpen} />
          : <aside className="fr-panel fr-detail"><p className="fr-empty">Select a finding to review it.</p></aside>}
      </div>
      {current?.l.synthetic && <p className="fr-foot">The selected finding uses synthetic data.</p>}
    </section>
  );
}

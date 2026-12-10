// Resolution: pairwise review of candidate identity matches (GET /api/candidates).
// Decisions go to the existing POST /api/candidates/{id}: Same person = accepted,
// Different people = rejected, undoing an accepted match = revoked. The backend keeps its own
// rules (conflicting authoritative IDs block a match; only accepted matches can be revoked).
// "Not sure" has no backend state, so it is kept in this browser only and says so.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChipGroup, Icon } from './shared';

const nameKey = value => (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const BASIS = {
  normalized_name: 'Same normalized name',
  reordered_name: 'Same name parts in a different order',
  initials: 'Matching name parts and initials',
  spelling_variant: 'Shared name part with a spelling variant',
  similar_name: 'Similar spelling',
};
const LABEL = { same: 'Same person', diff: 'Different people', unsure: 'Not sure' };
const SHORT = { same: 'Same', diff: 'Different', unsure: 'Not sure' };
const KEY = { same: 'S', diff: 'D', unsure: 'N' };
const initials = n => n.split(/\s+/).map(w => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
const sourceText = s => `${s.source}${s.page ? ` · page ${s.page}` : s.document ? ` · document ${s.document}` : ''}${s.event_time ? ` · ${s.event_time.slice(0, 10)}` : ''}`;
const PAIR_PAGE = 60;

function useUnsure(caseId) {
  const storeKey = 'vritra_unsure:' + caseId;
  const [ids, setIds] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem(storeKey) || '[]')); } catch { return new Set(); }
  });
  const set = (id, on) => setIds(current => {
    const next = new Set(current);
    if (on) next.add(id); else next.delete(id);
    try { localStorage.setItem(storeKey, JSON.stringify([...next])); } catch { /* storage full or blocked */ }
    return next;
  });
  return [ids, set];
}

/** Groups candidates by name pair, and lists each group's distinct mentions in first-seen order. */
function buildGroups(matches) {
  const byKey = new Map();
  for (const c of matches) {
    const key = JSON.stringify([nameKey(c.left_name), nameKey(c.right_name)].sort());
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(c);
  }
  return [...byKey].map(([key, items]) => {
    const mentions = new Map();
    const add = (id, name, sources) => {
      if (!mentions.has(id)) {
        const record = id.startsWith('person:');
        mentions.set(id, { id, name, record, identifier: record ? id.split(':').pop() : null, sources: [] });
      }
      const m = mentions.get(id);
      for (const s of sources || []) if (!m.sources.some(x => x.id === s.id)) m.sources.push(s);
    };
    for (const c of items) { add(c.left, c.left_name, c.left_sources); add(c.right, c.right_name, c.right_sources); }
    const list = [...mentions.values()].map((m, i) => ({ ...m, label: `M${i + 1}` }));
    const index = new Map(list.map((m, i) => [m.id, i]));
    const first = items[0];
    const name = nameKey(first.left_name) === nameKey(first.right_name) ? first.left_name : `${first.left_name} ↔ ${first.right_name}`;
    return { key, name, mentions: list, pairs: items.map(c => ({ c, a: index.get(c.left), b: index.get(c.right) })) };
  });
}

export default function ResolutionPage({ caseId, matches, onDecide, onSource, onEvidence }) {
  const groups = useMemo(() => buildGroups(matches), [matches]);
  const [groupKey, setGroupKey] = useState(null);
  const [selId, setSelId] = useState(null);
  const [filter, setFilter] = useState('all');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(PAIR_PAGE);
  const [unsure, setUnsure] = useUnsure(caseId);
  const history = useRef([]);
  const [, bump] = useState(0);
  const reasonInput = useRef(null);

  const group = groups.find(g => g.key === groupKey) ?? groups[0];
  const pairs = group?.pairs ?? [];
  const decOf = c => (c.state === 'accepted' ? 'same' : c.state === 'rejected' ? 'diff' : unsure.has(c.id) ? 'unsure' : undefined);
  const shown = pairs.filter(p => filter === 'all' || (filter === 'pending' ? !decOf(p.c) : decOf(p.c) === filter));
  const cur = shown.find(p => p.c.id === selId) ?? shown[0];
  const curIndex = cur ? pairs.indexOf(cur) : -1;
  const curDec = cur ? decOf(cur.c) : undefined;
  const mentions = group?.mentions ?? [];

  useEffect(() => { setLimit(PAIR_PAGE); }, [group?.key, filter]);
  useEffect(() => { setReason(''); setError(''); }, [cur?.c.id]);

  const go = step => {
    if (!shown.length || saving) return;
    const index = shown.indexOf(cur);
    const next = shown[(index + step + shown.length) % shown.length];
    setSelId(next.c.id);
  };
  const nextPending = (fromIndex, justDecided) => {
    for (let step = 1; step < pairs.length; step++) {
      const p = pairs[(fromIndex + step) % pairs.length];
      if (p.c.id !== justDecided && !decOf(p.c)) return p.c.id;
    }
    return null;
  };

  // Sends one state change to the backend (or the local "not sure" list) and records it for Undo.
  async function apply(c, from, to, why, record = true) {
    setError('');
    if (savedPart(from) !== savedPart(to)) {
      const state = to === 'same' ? 'accepted' : to === 'diff' ? 'rejected' : 'revoked';
      setSaving(true);
      try {
        await onDecide(c, state, why);
      } catch (e) {
        setError(e.message);
        return false;
      } finally {
        setSaving(false);
      }
    }
    setUnsure(c.id, to === 'unsure');
    if (record) { history.current.push({ id: c.id, groupKey: group.key, from, to }); bump(n => n + 1); }
    return true;
  }

  // Which changes the backend allows: a rejection cannot be withdrawn, only replaced by a match.
  const canSet = (from, to) => !(from === 'diff' && (!to || to === 'unsure'));
  // The part of a decision that lives in the backend ("not sure" and pending are both unsaved).
  function savedPart(d) { return d === 'same' || d === 'diff' ? d : null; }

  async function decide(value) {
    if (!cur || saving) return;
    const from = curDec;
    const to = from === value ? null : value;
    if (!canSet(from, to)) { setError('A rejection stays on record. You can still mark this pair Same person.'); return; }
    if (savedPart(from) !== savedPart(to) && reason.trim().length < 3) {
      setError('Write a reason (at least 3 characters) before deciding. It is saved with the decision.');
      reasonInput.current?.focus();
      return;
    }
    const ok = await apply(cur.c, from, to, reason.trim() || 'Cleared by reviewer');
    if (ok && to) { const next = nextPending(curIndex, cur.c.id); if (next) setSelId(next); }
  }

  const last = history.current[history.current.length - 1];
  const undoable = last && canSet(last.to, last.from);
  async function undo() {
    if (!undoable || saving) return;
    const c = matches.find(m => m.id === last.id);
    if (!c) { history.current.pop(); bump(n => n + 1); return; }
    const ok = await apply(c, last.to, last.from, 'Undo of previous decision: ' + (reason.trim() || 'reviewer correction'), false);
    if (!ok) return;
    history.current.pop();
    bump(n => n + 1);
    setGroupKey(last.groupKey);
    setSelId(last.id);
  }

  // Keyboard: S / D / N decide, arrows move between pairs. Ignored while typing or with modifiers.
  useEffect(() => {
    const onKey = e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.closest?.('input, textarea, select, [contenteditable], [role="dialog"], .evidence-drawer')) return;
      const k = e.key.toLowerCase();
      if (k === 's') decide('same');
      else if (k === 'd') decide('diff');
      else if (k === 'n') decide('unsure');
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!groups.length) {
    return (
      <div className="vw">
        <section className="vw-panel vw-pad" aria-label="Candidate identity matches">
          <span className="vw-eb">Candidate identity matches · {caseId}</span>
          <p className="vw-sub">No candidate matches in this case. Exact identifiers merge automatically; similar names appear here for review.</p>
        </section>
      </div>
    );
  }

  const vals = pairs.map(p => decOf(p.c)).filter(Boolean);
  const count = v => vals.filter(x => x === v).length;

  // Circle layout for the mention network.
  const N = mentions.length, C = 200, R = N > 14 ? 150 : 140;
  const pos = mentions.map((_, i) => {
    const ang = (i / Math.max(N, 1)) * Math.PI * 2 - Math.PI / 2;
    return { x: C + Math.cos(ang) * R, y: C + Math.sin(ang) * R, lx: C + Math.cos(ang) * (R + 28), ly: C + Math.sin(ang) * (R + 28) + 4 };
  });
  const edges = pairs.map(p => ({ p, d: decOf(p.c), on: p === cur }))
    .sort((x, y) => (x.on - y.on) || (!!x.d - !!y.d));

  const A = cur ? mentions[cur.a] : null, B = cur ? mentions[cur.b] : null;
  const fields = [
    ['Name as written', m => m.name],
    ['Kind', m => (m.record ? 'Person record' : 'Name mention in a document')],
    ['Identifier', m => m.identifier],
    ['Sources', m => (m.sources.length ? `${m.sources.length} ${m.sources.length === 1 ? 'source' : 'sources'}` : null)],
    ['First source', m => (m.sources[0] ? sourceText(m.sources[0]) : null)],
  ];

  return (
    <div className="vw">
      <section className="vw-strip" aria-label="Review progress">
        <div className="vw-panel vw-kpi">
          <span className="vw-eb">Pairs reviewed</span>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}><span className="vw-kpi__n">{vals.length}</span><span className="vw-muted">of {pairs.length}</span></div>
          <div className="vw-meter" style={{ height: 6 }}><span style={{ width: `${pairs.length ? (vals.length / pairs.length) * 100 : 0}%`, background: 'var(--signal)' }} /></div>
        </div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Same person</span><span className="vw-kpi__n" style={{ color: 'var(--link)' }}>{count('same')}</span></div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Different people</span><span className="vw-kpi__n" style={{ color: 'var(--trail)' }}>{count('diff')}</span></div>
        <div className="vw-panel vw-kpi"><span className="vw-eb">Not sure</span><span className="vw-kpi__n" style={{ color: 'var(--signal-text)' }}>{count('unsure')}</span><span className="vw-muted">Kept in this browser only</span></div>
        <div className="vw-panel vw-kpi" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, background: 'var(--link-soft)', borderColor: 'transparent' }}>
          <Icon.Shield /><span style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' }}>Exact identifiers merge automatically. Name-only matches wait for you.</span>
        </div>
      </section>

      <div className="vw-body">
        {/* queue */}
        <aside className="vw-panel vw-res-queue" aria-label="Review queue">
          <div className="vw-pad" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
            <span className="vw-eb">Candidate identity matches · {groups.length} {groups.length === 1 ? 'group' : 'groups'}</span>
            <div className="vw-scroll" style={{ maxHeight: 240, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {groups.map(g => {
                const done = g.pairs.filter(p => decOf(p.c)).length;
                return (
                  <button key={g.key} type="button" className="vw-res-group" aria-pressed={g.key === group.key}
                    onClick={() => { setGroupKey(g.key); setSelId(null); }}>
                    <span className="vw-avatar" aria-hidden="true">{initials(g.name)}</span>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
                      <span style={{ fontWeight: 600, fontSize: 15, overflowWrap: 'anywhere' }}>{g.name}</span>
                      <span className="vw-muted">{g.mentions.length} mentions · {g.pairs.length} pairs · {done} reviewed</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span className="vw-eb">Pairs</span><span className="vw-muted">{pairs.length - vals.length} left</span></div>
            <ChipGroup label="Filter pairs" value={filter} onChange={setFilter} options={[
              { key: 'all', label: 'All', count: pairs.length },
              { key: 'pending', label: 'Pending', count: pairs.length - vals.length },
              { key: 'unsure', label: 'Not sure', count: count('unsure') },
            ]} />
          </div>
          <div className="vw-scroll" style={{ maxHeight: 520 }}>
            {shown.slice(0, limit).map(p => {
              const d = decOf(p.c);
              return (
                <button key={p.c.id} type="button" className="vw-row-btn vw-pair" aria-pressed={p === cur} onClick={() => setSelId(p.c.id)}>
                  <span className={`vw-dot${d ? ` vw-dot--${d}` : ''}`} aria-hidden="true" />
                  <span className="vw-mono" style={{ flex: 1 }}>{mentions[p.a].label} ↔ {mentions[p.b].label}</span>
                  <span className="vw-muted" style={{ fontSize: 11 }}>{d ? SHORT[d] : 'Pending'}</span>
                </button>
              );
            })}
            {shown.length > limit && <div style={{ padding: 12 }}><button type="button" className="vw-btn vw-btn--sm" onClick={() => setLimit(l => l + PAIR_PAGE)}>Show {Math.min(PAIR_PAGE, shown.length - limit)} more pairs</button></div>}
            {!shown.length && <p className="vw-empty">No pairs match this filter.</p>}
          </div>
        </aside>

        {/* network */}
        <section className="vw-panel vw-board vw-res-net" aria-label="Mention network">
          <div className="vw-panel__head" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2, background: 'var(--bg-surface)' }}>
            <span className="vw-eb vw-eb--signal">Mention network</span>
            <span className="vw-sub">{N} mentions of “{group.name}” · every line is a candidate pair</span>
          </div>
          <div className="vw-net">
            <svg viewBox="-30 -10 460 420" preserveAspectRatio="xMidYMid meet" role="img"
              aria-label={cur ? `${N} mentions, ${pairs.length} pairs. Selected ${A.label} and ${B.label}. ${vals.length} reviewed.` : 'No pairs'}>
              {edges.map(({ p, d, on }) => (
                <g key={p.c.id} onClick={() => setSelId(p.c.id)}>
                  <line x1={pos[p.a].x} y1={pos[p.a].y} x2={pos[p.b].x} y2={pos[p.b].y} className="vw-edge-hit" />
                  <line x1={pos[p.a].x} y1={pos[p.a].y} x2={pos[p.b].x} y2={pos[p.b].y}
                    className={`vw-edge${d ? ` vw-edge--${d}` : ''}${on ? ' vw-edge--sel' : ''}`} />
                </g>
              ))}
              {pos.map((pt, i) => {
                const on = cur && (cur.a === i || cur.b === i);
                return (
                  <g key={mentions[i].id}>
                    <circle className={`vw-halo${on ? ' vw-halo--sel' : ''}`} cx={pt.x} cy={pt.y} r="24" />
                    <circle className={`vw-node${mentions[i].record ? ' vw-node--record' : ''}${on ? ' vw-node--sel' : ''}`} cx={pt.x} cy={pt.y} r="12" />
                    <text className="vw-node-label" x={pt.lx} y={pt.ly} textAnchor="middle">{mentions[i].label}</text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="vw-panel__foot vw-legend-row" style={{ justifyContent: 'flex-start', background: 'var(--bg-surface)' }}>
            <span><span style={{ width: 16, height: 2, background: 'var(--link)' }} />Same person</span>
            <span><span style={{ width: 16, borderTop: '2px dashed var(--trail)' }} />Different</span>
            <span><span style={{ width: 16, borderTop: '2px dotted var(--signal)' }} />Not sure</span>
            <span><span style={{ width: 16, height: 1, background: 'var(--text-muted)' }} />Unreviewed</span>
            <span><span style={{ width: 10, height: 10, borderRadius: 9999, background: 'var(--sky-soft)', border: '1.5px solid var(--sky)' }} />Person record</span>
          </div>
        </section>

        {/* compare */}
        {cur && (
          <section className="vw-panel vw-res-compare" aria-label="Compare pair">
            <div className="vw-panel__head" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="vw-eb">Pair {curIndex + 1} of {pairs.length} · {BASIS[cur.c.match_basis] || 'Similar spelling'}</span>
                <h2 className="vw-panel__title" style={{ fontSize: 22 }}>{A.label} ↔ {B.label}</h2>
              </div>
              <span className={`vw-pill vw-pill--${curDec ?? 'pending'}`}>{curDec ? SHORT[curDec] : 'Pending'}</span>
            </div>
            <div style={{ padding: '8px 20px 16px' }}>
              <div className="vw-field" style={{ borderBottomColor: 'var(--border-strong)' }}>
                <span className="vw-eb">Field</span><span className="vw-eb vw-eb--signal">Mention {A.label}</span><span className="vw-eb vw-eb--signal">Mention {B.label}</span>
              </div>
              {fields.map(([k, get]) => {
                const a = get(A), b = get(B);
                const match = a && b && a === b;
                const cls = v => (!v ? 'vw-field__empty' : match ? 'vw-field__match' : undefined);
                return (
                  <div className="vw-field" key={k}>
                    <span className="vw-field__k">{k}</span>
                    <span className={cls(a)}>{a || 'Not recorded'}</span>
                    <span className={cls(b)}>{b || 'Not recorded'}</span>
                  </div>
                );
              })}
              <div className="vw-field">
                <span className="vw-field__k">Open a source</span>
                {[A, B].map(m => (
                  <span key={m.id} className="vw-srcs">
                    {m.sources.slice(0, 3).map(s => (
                      <button key={s.id} type="button" className="vw-link" onClick={() => onSource(s.id, m.name)}>{sourceText(s)} ↗</button>
                    ))}
                    {m.sources.length > 3 && <span className="vw-muted">{m.sources.length - 3} more in the evidence drawer</span>}
                    {!m.sources.length && <span className="vw-field__empty">Not recorded</span>}
                  </span>
                ))}
              </div>
              <div style={{ marginTop: 10 }}>
                <button type="button" className="vw-btn vw-btn--sm" onClick={() => onEvidence(cur.c)}>All source references</button>
              </div>
            </div>
            <div className="vw-pad" style={{ borderTop: '1px solid var(--border-subtle)' }}>
              <span className="vw-eb">Do these mentions refer to the same person?</span>
              <label className="vw-label" htmlFor="res-reason" style={{ display: 'grid', gap: 6 }}>
                Reason, saved with the decision
                <input id="res-reason" ref={reasonInput} className="vw-input" value={reason} maxLength={2000}
                  placeholder="e.g. Same account number in both sources" onChange={e => setReason(e.target.value)} />
              </label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {['same', 'diff', 'unsure'].map(v => (
                  <button key={v} type="button" className={`vw-dec vw-dec--${v}`} aria-pressed={curDec === v} aria-keyshortcuts={KEY[v]}
                    disabled={saving || !canSet(curDec, curDec === v ? null : v)} onClick={() => decide(v)}>
                    {LABEL[v]}<kbd>{KEY[v]}</kbd>
                  </button>
                ))}
              </div>
              {error && <p role="alert" className="vw-error">{error}</p>}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="vw-btn" onClick={undo} disabled={!undoable || saving}
                  title={last && !undoable ? 'A rejection stays on record and cannot be withdrawn.' : undefined}><Icon.Undo />Undo last</button>
                <span className="vw-muted" style={{ marginRight: 'auto', flex: '1 1 200px' }}>
                  {saving ? 'Saving decision…' : 'A decision links records for review. It does not establish identity in law.'}
                </span>
                <button type="button" className="vw-btn" onClick={() => go(-1)}>← Prev</button>
                <button type="button" className="vw-btn vw-btn--primary" onClick={() => go(1)}>Next pair →</button>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

import React, { useMemo } from 'react';

/* Evidence board: the neighbourhood of the top findings, drawn as community clusters.
   Every node and link comes from the case graph; only the positions are illustrative.
   Colours: person = amber accent, account = blue, connected entity = grey,
   the selected finding gets an amber halo, dashed amber spokes and a slow radar sweep. */

const HIDDEN_TYPES = new Set(['Case', 'Document', 'Evidence']);
const TAU = Math.PI * 2;
const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function neighboursOf(graph, id, limit) {
  const nodes = new Map((graph?.nodes || []).map(n => [n.id, n]));
  const seen = new Set();
  const out = [];
  for (const e of graph?.edges || []) {
    const other = e.source === id ? e.target : e.target === id ? e.source : null;
    if (!other || other === id || seen.has(other)) continue;
    const n = nodes.get(other);
    if (!n || HIDDEN_TYPES.has(n.type)) continue;
    seen.add(other);
    out.push(n);
    if (out.length >= limit) break;
  }
  return out;
}

/* Lays clusters out left to right in abstract units; the SVG viewBox is fitted to the result. */
function layout(findings, graph) {
  const nodeById = new Map((graph?.nodes || []).map(n => [n.id, n]));
  const clusters = [];
  const byKey = new Map();
  findings.forEach(l => {
    const c = l.structural_context?.community;
    const key = c == null ? 'f:' + l.id : 'c:' + c;
    if (!byKey.has(key)) { byKey.set(key, { key, label: c == null ? null : `COMMUNITY ${c + 1}`, members: [] }); clusters.push(byKey.get(key)); }
    byKey.get(key).members.push(l);
  });

  let x = 0;
  const placed = clusters.map(cl => {
    const n = cl.members.length;
    const rx = n === 1 ? 170 : n === 2 ? 150 : 195;
    const ry = n === 1 ? 170 : n === 2 ? 215 : 195;
    const cx = x + rx, cy = 0;
    x += rx * 2 - 12; // clusters touch slightly, as on a pin board
    const spots = n === 1 ? [[0, 0]] : n === 2 ? [[-8, -100], [6, 95]] : [[0, -100], [-88, 55], [88, 55]];
    const members = cl.members.map((l, i) => {
      const id = l.subject_ids?.[0];
      const node = nodeById.get(id);
      const mx = cx + spots[i][0], my = cy + spots[i][1];
      const limit = n === 1 ? 8 : 4;
      const near = neighboursOf(graph, id, limit);
      const reach = n === 1 ? 125 : 78;
      // Single member: full circle. Several: an arc that points away from the cluster centre.
      const away = n === 1 ? -Math.PI / 2 : Math.atan2(my - cy, mx - cx);
      const span = n === 1 ? TAU : Math.PI * 1.25;
      const spokes = near.map((nb, k) => {
        const t = n === 1 ? away + (k / near.length) * span : away - span / 2 + ((k + 0.5) / near.length) * span;
        return { id: nb.id, label: nb.label || nb.id, type: nb.type, x: mx + Math.cos(t) * reach, y: my + Math.sin(t) * reach };
      });
      return { l, id, type: node?.type || 'Entity', label: node?.label || id || l.id, x: mx, y: my, spokes };
    });
    return { ...cl, cx, cy, rx, ry, members };
  });
  const pad = 40;
  const minX = -pad, maxX = x + 12 + pad;
  const maxR = Math.max(...placed.map(c => c.ry), 170);
  // Text grows with the board's width so labels stay readable once the SVG is scaled down to fit.
  const text = Math.max(1, (maxX - minX) / 760);
  return { clusters: placed, text, viewBox: `${minX} ${-maxR - 60 * text} ${maxX - minX} ${maxR * 2 + 110 * text}` };
}

function Marker({ type, x, y, r, selected }) {
  const fill = type === 'Account' ? 'var(--lab-account)' : 'var(--lab-accent)';
  if (type === 'Account') {
    const s = r * 1.7;
    return <rect x={x - s / 2} y={y - s / 2} width={s} height={s} rx={3} style={{ fill, stroke: selected ? 'var(--lab-accent)' : 'none', strokeWidth: 2 }} />;
  }
  return <circle cx={x} cy={y} r={r} style={{ fill }} />;
}

export default function EvidenceBoard({ findings, selectedId, onSelect, graph, onOpenGraph }) {
  const { clusters, viewBox, text } = useMemo(() => layout(findings, graph), [findings, graph]);
  const empty = !findings.length;

  return (
    <section className="fr-panel fr-board" aria-label="Evidence board">
      <div className="fr-board-head">
        <div>
          <p className="fr-eyebrow fr-accent">Evidence board</p>
          {findings.length > 0 && <p className="fr-board-sub">Related entities for {findings.length} {findings.length === 1 ? 'finding' : 'findings'}. Positions illustrate the recorded links.</p>}
        </div>
        {onOpenGraph && <button type="button" className="fr-link" onClick={onOpenGraph}>Open in Graph explorer <span aria-hidden="true">→</span></button>}
      </div>

      <div className="fr-board-canvas">
        {empty ? <p className="fr-empty">No findings to place on the board yet.</p> : (
          <svg viewBox={viewBox} preserveAspectRatio="xMidYMid meet" role="img"
            aria-label="Selected findings and their connected entities"
            style={{ '--fr-text': text }}>
            {clusters.map(c => (
              <g key={c.key}>
                <ellipse cx={c.cx} cy={c.cy} rx={c.rx} ry={c.ry} className="fr-cluster" />
                {c.label && <text x={c.cx} y={c.cy - c.ry - 16 * text} textAnchor="middle" className="fr-cluster-label">{c.label}</text>}
              </g>
            ))}
            {clusters.flatMap(c => c.members).map(m => {
              const on = m.l.id === selectedId;
              return (
                <g key={m.l.id} className={on ? 'fr-member on' : 'fr-member'}>
                  {m.spokes.map(s => (
                    <g key={s.id}>
                      <line x1={m.x} y1={m.y} x2={s.x} y2={s.y} className={on ? 'fr-spoke on' : 'fr-spoke'} />
                      <circle cx={s.x} cy={s.y} r={6} className="fr-neighbour"><title>{`${s.type} · ${s.label}`}</title></circle>
                    </g>
                  ))}
                </g>
              );
            })}
            {clusters.flatMap(c => c.members).map(m => {
              const on = m.l.id === selectedId;
              return (
                <g key={'n' + m.l.id} className="fr-node" role="button" tabIndex={0} aria-pressed={on}
                  aria-label={`${m.type} ${m.label}${on ? ', selected' : ''}`}
                  onClick={() => onSelect(m.l.id)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(m.l.id); } }}>
                  {on && (
                    <>
                      <path className="fr-sweep" style={{ transformOrigin: `${m.x}px ${m.y}px` }} d={`M${m.x} ${m.y} L${m.x + 62} ${m.y} A62 62 0 0 0 ${m.x + 62 * Math.cos(-0.9)} ${m.y + 62 * Math.sin(-0.9)} Z`} />
                      <circle cx={m.x} cy={m.y} r={36} className="fr-halo" />
                      <circle cx={m.x} cy={m.y} r={22} className="fr-halo-ring" />
                    </>
                  )}
                  <circle cx={m.x} cy={m.y} r={26} className="fr-hit" />
                  <Marker type={m.type} x={m.x} y={m.y} r={on ? 12 : 11} selected={on} />
                  <text x={m.x} y={m.y + (on ? 42 : 26) + 12 * text} textAnchor="middle" className={on ? 'fr-node-label on' : 'fr-node-label'}>{truncate(m.label, 24)}</text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      <div className="fr-legend" aria-label="Board legend">
        <span><i className="fr-key-dot" /> Person</span>
        <span><i className="fr-key-square" /> Account</span>
        <span><i className="fr-key-dot fr-key-grey" /> Connected entity</span>
        <span><i className="fr-key-ring" /> Community</span>
      </div>
    </section>
  );
}

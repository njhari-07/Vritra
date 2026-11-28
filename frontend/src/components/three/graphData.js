/* Data helpers for the 3D graph explorer. No rendering code here. */

export function findingLoops(edges, leads = []) {
  const byTransaction = new Map(edges.filter(edge => edge.type === 'TRANSACTED_WITH')
    .map(edge => [edge.attrs.transaction_id, edge]));
  return leads.filter(lead => lead.techniques.includes('fund_flow') && lead.review_state !== 'not_relevant')
    .map(lead => (lead.transaction_ids || []).map(id => byTransaction.get(id)))
    .filter(loop => loop.length >= 2 && loop.every(Boolean));
}

/** Epoch ms for an edge's event time, or null when the relationship has no date. */
export function edgeTime(e) {
  const t = e.attrs?.event_time;
  if (!t) return null;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? ms : null;
}

/** Group key for a node under the chosen grouping mode. */
export function groupKey(node, mode) {
  if (mode === 'community') return node.community == null ? null : `community:${node.community}`;
  if (mode === 'case') return node.cases?.[0] ? `case:${node.cases[0]}` : null;
  return null;
}

export function groupLabel(key) {
  if (!key) return 'Ungrouped';
  const [kind, id] = key.split(':');
  return kind === 'community' ? `Community ${Number(id) + 1}` : id;
}

/** Places group centres evenly on a ring sized to the number of groups. The ring faces
 *  the camera (x/y plane); a flat ring in x/z would be seen edge-on and look stacked. */
export function groupCentres(keys) {
  const n = keys.length;
  const radius = n <= 1 ? 0 : 55 + 22 * Math.sqrt(n);
  const centres = new Map();
  keys.forEach((k, i) => {
    const a = (i / Math.max(n, 1)) * Math.PI * 2;
    centres.set(k, { x: Math.cos(a) * radius, y: Math.sin(a) * radius, z: ((i % 3) - 1) * 18 });
  });
  return centres;
}

export const fmtDate = ms => (ms == null ? '—' : new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
export const fmtDay = ms => (ms == null ? '—' : new Date(ms).toISOString().slice(0, 10));
export function fmtAmount(value, currency) {
  const n = Number(value);
  if (!Number.isFinite(n)) return value ? `${value} ${currency || ''}`.trim() : '—';
  return `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency || ''}`.trim();
}

export const RELATION_LABELS = {
  TRANSACTED_WITH: 'Transfers', SENT_FROM: 'Sent from', SENT_TO: 'Sent to', OWNS_ACCOUNT: 'Owns account',
  COMMUNICATED_WITH: 'Calls', INVOLVED_IN_CASE: 'Case', LOCATED_AT: 'Location', MENTIONED_IN: 'Mentioned in',
  FILED_UNDER: 'Filed under', RELATED_TO: 'Related to'
};

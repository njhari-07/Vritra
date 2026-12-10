/* The "walk through the case" timeline view, ported from Ayaana's prototype
   (index3d.html, Sample v2/v3). The drawing code is hers: a 2D canvas with its own perspective
   maths, depth = time, height = entity layer, icons with rings and badges, curved dashed links
   with travelling dots and labels, wireframe buildings for locations, a radar mini-map, a
   legend, a story panel and a play / scrub bar.
   What changed: it reads the real case graph instead of hard-coded demo cases, every name is
   escaped before it goes into HTML, keyboard and wheel only act while the pointer is over the
   scene, and it cleans up after itself so React can mount and unmount it. */
import { ICON, iconKind, genderOf, hash } from './entityIcons';
import { caseTimeInput, formatCaseTime } from '../../case-time';
import { findingMark, findingStates } from '../graphFindings';

const NT = {
  case: { c: '#b388ff', n: 'Case' },
  doc: { c: '#8fa8ff', n: 'Evidence' },
  person: { c: '#F2B544', n: 'Person' },
  account: { c: '#7CC4FF', n: 'Account' },
  device: { c: '#f72585', n: 'Device' },
  place: { c: '#80ed99', n: 'Location' }
};
const ET = {
  phone: { c: '#4cc9f0', n: 'Related / shared', d: [] },
  money: { c: '#ffb703', n: 'Money', d: [12, 0] },
  ownership: { c: '#a3a0b8', n: 'Account ownership', d: [4, 5] },
  device: { c: '#f72585', n: 'Same device', d: [3, 7] },
  seen: { c: '#80ed99', n: 'Seen at', d: [12, 6] },
  comm: { c: '#b388ff', n: 'Communicated / case', d: [2, 6] },
  doc: { c: '#8fa8ff', n: 'Mentioned in evidence', d: [1, 5] }
};
const DAY_DEPTH = 440, ENTRANCE = -560, FY = -170, CE = 270, XW = 500, NEAR = 30;
const EVENT_DEPTH = 355, EVENT_HEIGHT = FY + 84, FLOOR_PITCH = -0.14;
const TIER = { case: 208, doc: 104, person: 62, account: -8, device: -62 };
const TIERS = [['case', TIER.case, 'CASE'], ['doc', TIER.doc, 'EVIDENCE'], ['person', TIER.person, 'PEOPLE'], ['account', TIER.account, 'ACCOUNTS'], ['device', TIER.device, 'DEVICES'], ['place', FY, 'LOCATIONS']];
const BD = { hub: [130, 90, 46], tower: [56, 56, 120], depot: [120, 70, 34] };
const TYPE = { Person: 'person', Account: 'account', Phone: 'device', Location: 'place', Organization: 'place', Document: 'doc', Case: 'case' };

const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const rrp = (c, x, y, w, h, r) => { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); };

/* ---------------- real case graph -> the prototype's world ---------------- */
const TIME_KEYS = ['event_time', 'filed_date', 'first_seen', 'start_time', 'timestamp', 'date'];
const dayLabel = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const shortDayLabel = new Intl.DateTimeFormat('en-IN', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function recordedTime(attrs) {
  for (const key of TIME_KEYS) {
    const value = attrs?.[key];
    const ms = typeof value === 'number' ? value : Date.parse(value);
    if (!Number.isFinite(ms)) continue;
    const rawDay = typeof value === 'string' && value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    if (rawDay && (attrs.time_basis === 'date_only' || value === rawDay || key === 'filed_date')) {
      return { day: rawDay, ms: null, clock: '' };
    }
    const local = caseTimeInput(ms);
    return { day: local.slice(0, 10), ms, clock: local.slice(11) };
  }
  return null;
}

const amount = a => {
  const v = Number(a?.amount_paid ?? a?.amount);
  if (!Number.isFinite(v)) return '';
  const sym = { INR: '₹', USD: '$', EUR: '€', GBP: '£' }[a.payment_currency] || '';
  const s = v >= 1e7 ? (v / 1e7).toFixed(1) + 'Cr' : v >= 1e5 ? (v / 1e5).toFixed(1) + 'L' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : v.toFixed(0);
  return sym ? sym + s : s + ' ' + (a.payment_currency || '');
};
function edgeKind(e, ta, tb) {
  switch (e.type) {
    case 'TRANSACTED_WITH': return 'money';
    case 'OWNS_ACCOUNT': return 'ownership';
    case 'COMMUNICATED_WITH': case 'INVOLVED_IN_CASE': return 'comm';
    case 'LOCATED_AT': return 'seen';
    case 'MENTIONED_IN': case 'FILED_UNDER': return 'doc';
    default: return ta === 'device' || tb === 'device' ? 'device' : 'phone';
  }
}
function edgeLabel(e) {
  const a = e.attrs || {};
  switch (e.type) {
    case 'TRANSACTED_WITH': return (amount(a) || 'Money') + ' transfer';
    case 'SENT_FROM': return 'Paid from';
    case 'SENT_TO': return 'Paid to';
    case 'OWNS_ACCOUNT': return 'Owns account';
    case 'COMMUNICATED_WITH': return a.duration_seconds != null ? `Call · ${a.duration_seconds} s` : 'Communicated';
    case 'LOCATED_AT': return 'Seen at';
    case 'INVOLVED_IN_CASE': return 'Named in case';
    case 'MENTIONED_IN': return 'Mentioned in';
    case 'FILED_UNDER': return 'Filed under case';
    default: return String(e.type || 'Linked').toLowerCase().replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  }
}

export function buildWorld(graph, analysis, timeline = []) {
  const nodes = graph?.nodes || [];
  const graphEdges = graph?.edges || [];
  const all = nodes.filter(n => TYPE[n.type]);
  const byId = new Map(all.map(n => [n.id, n]));
  const nodeNames = new Map(nodes.map(n => [n.id, n.label]));
  const edges = graphEdges.filter(e => e.source !== e.target && byId.has(e.source) && byId.has(e.target));
  const flagged = findingStates(analysis?.leads);
  const datedEvents = new Map();

  function addEvent(record, attrs, kind) {
    const time = recordedTime(attrs);
    if (time) datedEvents.set(record.id, { ...record, ...time, kind, label: record.label || record.id });
  }

  nodes.forEach(n => addEvent(n, n.attrs, n.type === 'Transaction' ? 'money' : TYPE[n.type]));
  const transactions = new Set(nodes.filter(n => n.type === 'Transaction').map(n => n.id));
  graphEdges.forEach(e => {
    if (e.type === 'TRANSACTED_WITH' && transactions.has(e.attrs?.transaction_id)) return;
    const kind = edgeKind(e, TYPE[byId.get(e.source)?.type], TYPE[byId.get(e.target)?.type]);
    addEvent({ id: e.id, label: `${edgeLabel(e)} · ${nodeNames.get(e.source)} → ${nodeNames.get(e.target)}`,
      evidence_ids: e.evidence_ids }, e.attrs, kind);
  });
  timeline.forEach(e => addEvent(e, e, datedEvents.get(e.id)?.kind ||
    (['document_place', 'location'].includes(e.kind) ? 'place' : 'comm')));

  const frames = [];
  const frameByDay = new Map();
  for (const day of [...new Set([...datedEvents.values()].map(e => e.day))].sort()) {
    const date = new Date(day + 'T00:00:00Z');
    const frame = { day, label: dayLabel.format(date), short: shortDayLabel.format(date),
      z: frames.length * DAY_DEPTH, events: [], nodes: [] };
    frameByDay.set(day, frame);
    frames.push(frame);
  }
  for (const event of datedEvents.values()) frameByDay.get(event.day).events.push(event);
  for (const frame of frames) {
    frame.events.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity) || a.label.localeCompare(b.label));
    const times = [...new Set(frame.events.map(e => e.ms).filter(ms => ms !== null))];
    const first = times[0], span = times.at(-1) - first;
    const markers = new Map();
    for (const event of frame.events) {
      if (!markers.has(event.ms)) {
        const x = event.ms == null ? 235 : span ? -235 + (event.ms - first) / span * 390 : -45;
        markers.set(event.ms, { x, z: frame.z + EVENT_DEPTH, events: [] });
      }
      const marker = markers.get(event.ms);
      event.position = [marker.x, EVENT_HEIGHT, marker.z];
      marker.events.push(event);
    }
    frame.markers = [...markers.values()];
  }

  // A linked date can place an entity in the corridor without creating an event for it.
  const linkedDay = new Map();
  const degree = new Map(all.map(n => [n.id, 0]));
  const adj = new Map(all.map(n => [n.id, []]));
  const link = (id, date) => {
    if (date && byId.has(id) && (!linkedDay.has(id) || date.day < linkedDay.get(id))) linkedDay.set(id, date.day);
  };
  graphEdges.forEach(e => {
    const date = recordedTime(e.attrs) || datedEvents.get(e.source) || datedEvents.get(e.target);
    link(e.source, date);
    link(e.target, date);
  });
  edges.forEach(e => {
    degree.set(e.source, degree.get(e.source) + 1);
    degree.set(e.target, degree.get(e.target) + 1);
    adj.get(e.source).push(e.target);
    adj.get(e.target).push(e.source);
  });
  all.forEach(n => {
    const date = datedEvents.get(n.id);
    if (date) linkedDay.set(n.id, date.day);
  });
  for (let round = 0; round < 4; round++) {
    const available = new Map(linkedDay);
    for (const n of all) {
      if (available.has(n.id)) continue;
      const day = adj.get(n.id).map(id => available.get(id)).filter(Boolean).sort()[0];
      if (day) linkedDay.set(n.id, day);
    }
    if (available.size === linkedDay.size) break;
  }

  if (!frames.length || all.some(n => !linkedDay.has(n.id) && n.type !== 'Case')) {
    frames.push({ day: null, label: 'Date not recorded', short: 'Undated', z: frames.length * DAY_DEPTH,
      events: [], nodes: [], markers: [] });
  }
  const maxDeg = Math.max(1, ...degree.values());
  const N = all.map((n, id) => {
    const type = TYPE[n.type];
    const kind = iconKind({ id: n.id, type: n.type, label: n.label, raw: n });
    const k = kind.art;
    const frame = frameByDay.get(linkedDay.get(n.id)) || (type === 'case' ? frames[0] : frames.at(-1));
    const date = datedEvents.get(n.id);
    const sub = n.type === 'Account' && n.attrs?.bank ? 'Bank ' + n.attrs.bank
      : n.type === 'Document' ? 'Evidence document' : n.type === 'Case' ? 'Case file' : n.type;
    const entity = { id, gid: n.id, raw: n, name: n.label || n.id, type, k, sub, date, frame,
      w: Math.round(degree.get(n.id) / maxDeg * 100), deg: degree.get(n.id),
      g: type === 'person' ? genderOf({ label: n.label, raw: n }) : null, flag: findingMark[flagged.get(n.id)], fileLabel: kind.fileLabel,
      x: 0, y: type === 'place' ? FY + (BD[k] || BD.hub)[2] + 46 : TIER[type],
      z: frame.z + (type === 'case' ? 395 : 340), photo: null, seed: hash(n.id) };
    frame.nodes.push(entity);
    return entity;
  });
  for (const frame of frames) {
    for (const type of Object.keys(NT)) {
      const lane = frame.nodes.filter(n => n.type === type).sort((a, b) => a.name.localeCompare(b.name));
      lane.forEach((n, i) => {
        n.x = lane.length === 1 ? (type === 'case' ? 140 : 0) : -370 + (i / (lane.length - 1)) * 740;
      });
    }
  }
  const idx = new Map(N.map(n => [n.gid, n]));
  const E = edges.map((e, i) => {
    const s = idx.get(e.source), t = idx.get(e.target), date = recordedTime(e.attrs);
    const frame = date && frameByDay.get(date.day);
    const z = frame ? frame.z + 250 : Math.max(s.z, t.z);
    const transfer = e.type === 'TRANSACTED_WITH';
    const event = datedEvents.get(e.attrs?.transaction_id) || datedEvents.get(e.id);
    return { s, t, type: edgeKind(e, s.type, t.type), z, date, label: edgeLabel(e), transfer,
      waypoint: transfer ? event?.position : null, eventId: event?.id, call: e.type === 'COMMUNICATED_WITH',
      ph: ((i * 0.618) % 1) };
  });
  return { N, E, frames, empty: !N.length && !datedEvents.size };
}

/* ---------------- her renderer ---------------- */
export function startCorridor(root, world, { onPick, onLayout, view } = {}) {
  const $ = s => root.querySelector(s);
  const stage = $('.cc-stage'), cv = $('.cc-c'), ctx = cv.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const { N, E, frames } = world;
  const end = frames.at(-1).z + 160;
  const depth = end - ENTRANCE;
  const progress = z => (z - ENTRANCE) / depth;
  const frameAt = z => frames[Math.min(frames.length - 1, Math.max(0, Math.floor(z / DAY_DEPTH)))];
  N.forEach(n => {
    const c = document.createElement('canvas'); c.width = c.height = 192;
    const g = c.getContext('2d'); g.scale(1.5, 1.5);
    const col = NT[n.type].c;
    const bg = g.createLinearGradient(0, 0, 0, 128); bg.addColorStop(0, col + 'aa'); bg.addColorStop(1, '#0a1128'); g.fillStyle = bg; g.fillRect(0, 0, 128, 128);
    ICON[n.type === 'person' ? 'person' : n.k](g, { id: n.seed, name: n.name, g: n.g, role: null, fileLabel: n.fileLabel }, col);
    n.sprite = c;
  });

  let W = 0, H = 0, F = 1, sel = null, hov = null, playing = false, fly = null, sliding = false, sv = 0, raf = 0, over = false;
  const off = { ...view?.off }, offT = { case: true, ...view?.offT };
  const cam = { x: 0, y: 30, z: ENTRANCE, yaw: 0, pitch: FLOOR_PITCH, ...view?.camera };
  const anchor = view && frames.find(frame => frame.day === view.day);
  if (anchor && view.camera.z >= 0) cam.z = anchor.z + view.offset;
  sel = view ? N.find(node => node.gid === view.selectedId && !offT[node.type]) || null : null;
  const resize = () => {
    root.classList.toggle('cc-narrow', root.getBoundingClientRect().width < 900);
    const r = stage.getBoundingClientRect(); W = r.width; H = r.height;
    cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); F = Math.min(W, H * 0.82);
  };
  const ro = new ResizeObserver(resize); ro.observe(root); resize();

  const toCam = p => { const dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z, cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch); const x1 = dx * cy - dz * sy, z1 = dx * sy + dz * cy; return [x1, dy * cp - z1 * sp, dy * sp + z1 * cp]; };
  const pj = c => [W / 2 + c[0] * F / c[2], H / 2 - c[1] * F / c[2]];
  function seg(a, b) { let A = toCam(a), B = toCam(b); if (A[2] < NEAR && B[2] < NEAR) return; if (A[2] < NEAR) { const t = (NEAR - A[2]) / (B[2] - A[2]); A = A.map((v, i) => v + (B[i] - v) * t); } else if (B[2] < NEAR) { const t = (NEAR - B[2]) / (A[2] - B[2]); B = B.map((v, i) => v + (A[i] - v) * t); } const p = pj(A), q = pj(B); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
  const fog = z => Math.max(0.08, Math.min(1, 1 - (z - 500) / 1400)) * Math.min(1, Math.max(0, (z - NEAR) / 60));
  const R = n => 16 + n.w * 0.1;
  const screenRadius = n => Math.min(36, R(n) * n.s);
  const non = n => !offT[n.type];
  const eon = e => !off[e.type] && non(e.s) && non(e.t);
  const eventVisible = e => !offT[e.kind] && !off[e.kind];
  const nbr = n => E.filter(e => eon(e) && (e.s === n || e.t === n));
  let focus = null, focusNodes = new Set(), focusEvents = new Set();
  const isNb = n => !focus || focusNodes.has(n);
  const subOf = n => (n.flag?.label || n.sub);

  function shape(c, n, r) {
    const type = n.type; c.beginPath(); const P = (k, rad, o = 0) => [Math.cos(k + o) * rad, Math.sin(k + o) * rad];
    if (type === 'person') { for (let i = 0; i < 6; i++) { const [x, y] = P(i * Math.PI / 3, r, Math.PI / 6); if (i) c.lineTo(x, y); else c.moveTo(x, y); } }
    else if (type === 'device') { if (n.k === 'laptop') rrp(c, -r * 1.12, -r * 0.76, r * 2.24, r * 1.52, r * 0.12); else rrp(c, -r * 0.62, -r * 1.15, r * 1.24, r * 2.3, r * 0.2); }
    else if (type === 'account') { c.moveTo(-r, -r * 0.8); c.lineTo(r, -r * 0.8); c.lineTo(r, r * 0.1); c.quadraticCurveTo(r, r * 0.8, 0, r * 1.15); c.quadraticCurveTo(-r, r * 0.8, -r, r * 0.1); }
    else if (type === 'place') { c.arc(0, -r * 0.2, r * 0.85, Math.PI * 0.85, Math.PI * 0.15); c.lineTo(0, r * 1.3); c.lineTo(-r * 0.75, r * 0.45); }
    else { c.moveTo(-r * 1.15, -r * 0.95); c.lineTo(-r * 0.3, -r * 0.95); c.lineTo(-r * 0.08, -r * 0.7); c.lineTo(r * 1.15, -r * 0.7); c.lineTo(r * 1.15, r * 0.95); c.lineTo(-r * 1.15, r * 0.95); }
    c.closePath();
  }
  function curve(e, u) {
    if (e.waypoint) {
      // The transfer travels from sender, through the event, to receiver.
      const endpoint = u <= 0.5 ? e.s : e.t;
      const weight = Math.abs(2 * u - 1);
      return [endpoint.x, endpoint.y, endpoint.z].map((v, i) => e.waypoint[i] + (v - e.waypoint[i]) * weight);
    }
    const sag = e.type === 'comm' ? 50 : e.transfer ? -60 : -20;
    const m = (1 - u) ** 2, k = 2 * (1 - u) * u, q = u ** 2;
    const cx = (e.s.x + e.t.x) / 2 + (e.ph - 0.5) * 90;
    const cy = (e.s.y + e.t.y) / 2 + sag, cz = (e.s.z + e.t.z) / 2;
    return [m * e.s.x + k * cx + q * e.t.x, m * e.s.y + k * cy + q * e.t.y, m * e.s.z + k * cz + q * e.t.z];
  }
  function transferArrow(e, u, size) {
    const tip = toCam(curve(e, u)), tail = toCam(curve(e, u - 0.025));
    if (Math.min(tip[2], tail[2]) < NEAR) return;
    const [x, y] = pj(tip), [tx, ty] = pj(tail);
    const distance = Math.hypot(x - tx, y - ty);
    if (distance < 0.5) return;
    const dx = (x - tx) / distance, dy = (y - ty) / distance;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - size * dx - size * 0.48 * dy, y - size * dy + size * 0.48 * dx);
    ctx.lineTo(x - size * dx + size * 0.48 * dy, y - size * dy - size * 0.48 * dx);
    ctx.closePath();
    ctx.fill();
  }
  function drawEdge(e, now) {
    const matchesEvent = highlightedEvent != null && e.eventId === highlightedEvent;
    const emphasis = matchesEvent || focus === e.s || focus === e.t;
    const c = ET[e.type].c, hot = !focus || emphasis;
    const mc = toCam(curve(e, 0.5));
    if (mc[2] < NEAR) return;
    const inDay = frameAt(e.z) === frameAt(cam.z);
    const a = emphasis ? Math.max(0.8, fog(mc[2])) : fog(mc[2]) * (hot ? (inDay ? 0.62 : 0.22) : 0.1);
    const s = F / mc[2];
    ctx.globalAlpha = a; ctx.strokeStyle = c; ctx.lineWidth = emphasis ? 5 : Math.max(1, Math.min(4, s * 2.2)); ctx.setLineDash(ET[e.type].d.map(v => v * Math.max(0.5, Math.min(2, s * 2)))); ctx.shadowColor = c; ctx.shadowBlur = emphasis ? 18 : hot ? 8 : 0;
    ctx.beginPath(); let on = false; for (let i = 0; i <= 20; i++) { const cc = toCam(curve(e, i / 20)); if (cc[2] < NEAR) { on = false; continue; } const p = pj(cc); if (on) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); on = true; } ctx.stroke(); ctx.setLineDash([]); ctx.shadowBlur = 0;
    if (emphasis && e.transfer) {
      ctx.strokeStyle = '#fff2c7';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
    if (e.transfer && hot) {
      ctx.fillStyle = emphasis ? '#fff9e7' : '#ffe0a0';
      transferArrow(e, 0.84, emphasis ? 15 : 11);
      transferArrow(e, 0.05 + ((now * 0.00024 + e.ph) % 1) * 0.89, emphasis ? 12 : 9);
    } else if (e.call && hot) {
      const point = toCam(curve(e, (now * 0.00022 + e.ph) % 1));
      if (point[2] >= NEAR) {
        const [x, y] = pj(point);
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.arc(x, y, 2, 0, 2 * Math.PI); ctx.fill();
      }
    }
    if (hot && emphasis && !e.waypoint) { const p = pj(mc); ctx.font = '600 ' + Math.max(9, Math.min(14, s * 14)) + 'px sans-serif'; const w = ctx.measureText(e.label).width + 12; ctx.globalAlpha = a; ctx.fillStyle = '#070b16e6'; ctx.fillRect(p[0] - w / 2, p[1] - 9, w, 18); ctx.fillStyle = c; ctx.textAlign = 'center'; ctx.fillText(e.label, p[0], p[1] + 4); }
    if (sel && emphasis) { ctx.globalAlpha = fog(mc[2]) * 0.3; ctx.strokeStyle = c; ctx.setLineDash([3, 6]); ctx.lineWidth = 1.5; ctx.beginPath(); let o2 = false; for (let i = 0; i <= 20; i++) { const q = curve(e, i / 20), cc = toCam([q[0], FY, q[2]]); if (cc[2] < NEAR) { o2 = false; continue; } const p = pj(cc); if (o2) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); o2 = true; } ctx.stroke(); ctx.setLineDash([]); }
    ctx.globalAlpha = 1;
  }
  function drawNode(n, now) {
    const c = NT[n.type].c, r = screenRadius(n); ctx.save(); ctx.translate(n.sx, n.sy);
    ctx.globalAlpha = n === focus ? 1 : fog(n.cz) * (isNb(n) ? 1 : 0.22);
    if (n === focus) {
      ctx.strokeStyle = '#fff5db'; ctx.shadowColor = c; ctx.shadowBlur = 18; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.52, 0, 2 * Math.PI); ctx.stroke();
      ctx.shadowBlur = 0;
    }
    ctx.lineWidth = Math.max(2, r * 0.12); ctx.strokeStyle = '#1b2a52'; ctx.beginPath(); ctx.arc(0, 0, r * 1.3, 0, 7); ctx.stroke();
    // ring: share of the busiest entity's links (her prototype used a risk score, which the case data does not have)
    ctx.strokeStyle = n.flag?.color || c; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, r * 1.3, -Math.PI / 2, -Math.PI / 2 + Math.max(0.04, n.w / 100) * 6.283); ctx.stroke();
    if (n === sel) { const p = (now % 1600) / 1600; ctx.save(); ctx.globalAlpha *= (1 - p) * 0.7; ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, r * (1.4 + p * 0.9), 0, 7); ctx.stroke(); ctx.restore(); }
    ctx.shadowColor = c; ctx.shadowBlur = n === hov || n === sel ? 40 : 18; shape(ctx, n, r); ctx.fillStyle = '#0a1128'; ctx.fill(); ctx.shadowBlur = 0;
    ctx.save(); shape(ctx, n, r); ctx.clip(); const k = r * 1.3, im = n.photo; if (im) { const w = im.naturalWidth, h = im.naturalHeight, m = Math.min(w, h); ctx.drawImage(im, (w - m) / 2, (h - m) / 2, m, m, -k, -k, 2 * k, 2 * k); } else ctx.drawImage(n.sprite, -k, -k, 2 * k, 2 * k); ctx.restore();
    shape(ctx, n, r); ctx.strokeStyle = c; ctx.lineWidth = Math.max(1.5, r * 0.07); ctx.stroke();
    if (n.flag) { const bx = r * 0.95, by = -r * 0.95, br = Math.max(6, r * 0.32); ctx.fillStyle = n.flag.color; ctx.beginPath(); ctx.arc(bx, by, br, 0, 7); ctx.fill(); ctx.strokeStyle = '#070b16'; ctx.lineWidth = 2; ctx.stroke(); ctx.fillStyle = '#070b16'; ctx.font = '800 ' + br * 1.25 + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n.flag.symbol, bx, by + 1); ctx.textBaseline = 'alphabetic'; }
    if (r > 9) {
      const ly = r * 1.3 + Math.max(13, r * 0.5); ctx.fillStyle = '#dbe4ff'; ctx.font = '600 ' + Math.max(9, Math.min(15, r * 0.42)) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(n.name, 0, ly);
      if (r > 14) { ctx.fillStyle = '#7d8fc4'; ctx.font = '500 ' + Math.max(8, Math.min(12, r * 0.3)) + 'px sans-serif'; ctx.fillText(subOf(n), 0, ly + Math.max(11, r * 0.36)); }
    }
    ctx.restore();
  }
  function building(n, cz) {
    const [w, d, h] = BD[n.k] || BD.hub, x0 = n.x - w / 2, x1 = n.x + w / 2, z0 = n.z - d / 2, z1 = n.z + d / 2, y0 = FY, y1 = FY + h, a = fog(cz) * 0.6; ctx.strokeStyle = NT.place.c; ctx.lineWidth = 1.4; ctx.globalAlpha = a;
    const ring = y => { seg([x0, y, z0], [x1, y, z0]); seg([x1, y, z0], [x1, y, z1]); seg([x1, y, z1], [x0, y, z1]); seg([x0, y, z1], [x0, y, z0]); };
    ring(y0); ring(y1); [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].forEach(p => seg([p[0], y0, p[1]], [p[0], y1, p[1]]));
    if (n.k === 'tower') { ctx.globalAlpha = a * 0.4; for (let y = y0 + 16; y < y1; y += 16) ring(y); }
    if (n.k === 'hub') { const ry = y1 + 16; seg([x0, y1, z0], [n.x, ry, z0]); seg([x1, y1, z0], [n.x, ry, z0]); seg([x0, y1, z1], [n.x, ry, z1]); seg([x1, y1, z1], [n.x, ry, z1]); seg([n.x, ry, z0], [n.x, ry, z1]); }
    if (n.k === 'depot') { ctx.globalAlpha = a * 0.6; for (let i = 1; i < 3; i++) { const x = x0 + w * i / 3; seg([x, y0, z0], [x, y1, z0]); } }
    ctx.globalAlpha = 1; ctx.lineWidth = 1;
  }
  const STARS = Array.from({ length: 380 }, () => [(Math.random() - 0.5) * 3600, CE + 60 + Math.random() * 1300, -1500 + Math.random() * 4900, Math.random() * 1.6 + 0.4, Math.random() * 6.28, Math.random()]);
  const DUST = Array.from({ length: 140 }, () => [(Math.random() - 0.5) * XW * 2, FY + Math.random() * (CE - FY), ENTRANCE + Math.random() * (depth + DAY_DEPTH), Math.random() * 0.25 + 0.05]);
  function backdrop(now) {
    const hg = ctx.createLinearGradient(0, H * 0.35, 0, H * 0.8); hg.addColorStop(0, '#5b7cff00'); hg.addColorStop(0.55, '#5b7cff1a'); hg.addColorStop(1, '#5b7cff00'); ctx.fillStyle = hg; ctx.fillRect(0, 0, W, H);
    for (const st of STARS) { const cc = toCam([cam.x * 0.92 + st[0], st[1], cam.z * 0.92 + st[2]]); if (cc[2] < NEAR) continue; const p = pj(cc); if (p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H) continue; const tw = 0.55 + 0.45 * Math.sin(now * 0.002 * (0.4 + st[5]) + st[4]); ctx.globalAlpha = Math.min(1, 0.18 + tw * 0.65) * Math.min(1, cc[2] / 300); ctx.fillStyle = st[5] > 0.8 ? '#ffd9a8' : st[5] > 0.5 ? '#a8c4ff' : '#ffffff'; const r = st[3] * (0.6 + 0.6 * Math.min(1, 600 / cc[2])); ctx.fillRect(p[0], p[1], r, r); }
    ctx.fillStyle = '#8fb4ff';
    for (const d of DUST) { d[1] += d[3]; if (d[1] > CE) d[1] = FY; const cc = toCam([d[0], d[1], d[2]]); if (cc[2] < NEAR) continue; const p = pj(cc); ctx.globalAlpha = fog(cc[2]) * 0.5; const r = Math.max(0.8, Math.min(3, F / cc[2] * 2.2)); ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  function frameLabel(text, x, y, z, color, size) {
    const point = toCam([x, y, z]);
    if (point[2] < NEAR) return;
    const [sx, sy] = pj(point);
    if (sx < 0 || sx > W || sy < 14 || sy > H - 6) return;
    ctx.font = `600 ${size}px sans-serif`;
    ctx.textAlign = 'center';
    const width = ctx.measureText(text).width + 16;
    ctx.fillStyle = '#0b1222ee';
    ctx.fillRect(sx - width / 2, sy - size, width, size + 7);
    ctx.fillStyle = color;
    ctx.fillText(text, sx, sy);
  }

  function activeFloor(frame) {
    if (cam.z < frame.z) return;
    const back = frame.z + DAY_DEPTH - 2;
    const corners = [[-XW, FY, frame.z], [XW, FY, frame.z], [XW, FY, back], [-XW, FY, back]].map(toCam);
    const clipped = [];
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      if (a[2] >= NEAR) clipped.push(a);
      if ((a[2] >= NEAR) !== (b[2] >= NEAR)) {
        const step = (NEAR - a[2]) / (b[2] - a[2]);
        clipped.push(a.map((value, axis) => value + (b[axis] - value) * step));
      }
    }
    if (clipped.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(...pj(clipped[0]));
    clipped.slice(1).forEach(point => ctx.lineTo(...pj(point)));
    ctx.closePath();
    ctx.fillStyle = '#2899ed3d';
    ctx.fill();
    ctx.strokeStyle = '#60c9ff';
    ctx.lineWidth = 3;
    seg([-XW, FY, frame.z], [-XW, FY, back]);
    seg([XW, FY, frame.z], [XW, FY, back]);
    ctx.lineWidth = 1;
  }

  function rectangle(z) {
    seg([-XW, FY, z], [-XW, CE, z]);
    seg([-XW, CE, z], [XW, CE, z]);
    seg([XW, CE, z], [XW, FY, z]);
    seg([XW, FY, z], [-XW, FY, z]);
  }

  function drawDateFrames() {
    const active = frameAt(cam.z);
    const first = Math.max(0, Math.floor((cam.z - DAY_DEPTH) / DAY_DEPTH));
    const last = Math.min(frames.length - 1, Math.ceil((cam.z + 2600) / DAY_DEPTH));
    for (let i = last; i >= first; i--) {
      const frame = frames[i], { z } = frame;
      const inside = frame === active && cam.z >= z;
      const color = inside ? '#8adeff' : '#607ec0';
      ctx.strokeStyle = color;
      ctx.lineWidth = inside ? 3.5 : 1;
      ctx.globalAlpha = inside ? 1 : .37;
      rectangle(z);
      if (inside) {
        const back = z + DAY_DEPTH - 2;
        rectangle(back);
        for (const x of [-XW, XW]) seg([x, CE, z], [x, CE, back]);
      }
      ctx.globalAlpha = 1;
      const labelZ = inside ? z + DAY_DEPTH - 2 : z;
      frameLabel(frame.label, inside ? 220 : 0, CE - 50, labelZ, color, inside ? 16 : 12);
    }
    ctx.lineWidth = 1;
  }

  const eventColor = event => NT[event.kind]?.c || ET[event.kind]?.c || '#dbe4ff';
  let eventHits = [];
  let highlightedEvent = null;
  function drawEventPosts(frame) {
    eventHits = [];
    const markers = frame.markers.flatMap(marker => {
      const events = marker.events.filter(eventVisible);
      return events.length ? [{ ...marker, events }] : [];
    });
    if (!markers.length) return;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#a2ccfb';
    const z = markers[0].z;
    seg([-255, FY, z], [255, FY, z]);
    let lastLabel = -Infinity;
    for (const marker of markers) {
      const { x, z, events } = marker;
      const event = events.find(item => item.id === highlightedEvent) || events.find(item => focusEvents.has(item.id)) || events[0];
      const base = toCam([x, FY, z]), top = toCam([x, EVENT_HEIGHT, z]);
      if (Math.min(base[2], top[2]) < NEAR) continue;
      const [sx, sy] = pj(base), [tx, ty] = pj(top);
      const highlighted = event.id === highlightedEvent || focusEvents.has(event.id);
      const color = eventColor(event);
      ctx.globalAlpha = focus && !highlighted ? 0.35 : 1;
      ctx.strokeStyle = highlighted ? '#fff' : color;
      ctx.lineWidth = highlighted ? 3 : 1.5;
      seg([x, FY, z], [x, EVENT_HEIGHT, z]);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(sx, sy, 4, 0, 2 * Math.PI); ctx.fill();
      ctx.strokeStyle = '#0b1222';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx, ty - 7); ctx.lineTo(tx + 7, ty); ctx.lineTo(tx, ty + 7); ctx.lineTo(tx - 7, ty);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      eventHits.push({ x: tx, y: ty, event });
      const label = events.length === 1 || highlighted ? event.label : `${events.length} records`;
      const caption = label.length > 27 ? label.slice(0, 26) + '…' : label;
      if (highlighted || sx - lastLabel > 112 || event.ms == null) {
        frameLabel(event.clock || 'Time unrecorded', x, FY - 14, z, color, 11);
        frameLabel(caption, x, EVENT_HEIGHT + 17, z, color, 12);
        lastLabel = sx;
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }

  function draw(now) {
    focus = sel || hov;
    focusNodes.clear();
    focusEvents.clear();
    if (focus) {
      focusNodes.add(focus);
      for (const edge of nbr(focus)) {
        focusNodes.add(edge.s);
        focusNodes.add(edge.t);
        if (edge.eventId) focusEvents.add(edge.eventId);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.lineWidth = 1; backdrop(now);
    const currentFrame = frameAt(cam.z);
    activeFloor(currentFrame);
    const nearZ = Math.max(ENTRANCE, cam.z - 400), farZ = Math.min(end + DAY_DEPTH, cam.z + 2700);
    ctx.strokeStyle = '#16264a';
    for (let z = Math.floor(nearZ / 80) * 80; z <= farZ; z += 80) seg([-XW, FY, z], [XW, FY, z]);
    for (let x = -XW; x <= XW; x += 100) seg([x, FY, nearZ], [x, FY, farZ]);
    ctx.strokeStyle = '#1f3a78';
    for (const x of [-XW, XW]) seg([x, CE, nearZ], [x, CE, farZ]);
    drawDateFrames();
    for (const [kind, y] of TIERS) {
      if (!N.some(n => n.type === kind && non(n))) continue;
      ctx.strokeStyle = NT[kind].c;
      ctx.globalAlpha = 0.16;
      ctx.setLineDash([6, 8]);
      seg([-XW, y, nearZ], [-XW, y, farZ]);
      seg([XW, y, nearZ], [XW, y, farZ]);
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    const items = [];
    for (const n of N) {
      n.vis = false; if (!non(n) || n.z < nearZ || n.z > farZ) continue;
      const cc = toCam([n.x, n.y, n.z]); n.cz = cc[2];
      if (n.type === 'place') building(n, Math.max(cc[2], NEAR + 60));
      if (cc[2] < NEAR) continue; const p = pj(cc); n.sx = p[0]; n.sy = p[1]; n.s = F / cc[2]; n.vis = true;
      const fc = toCam([n.x, FY, n.z]); if (fc[2] > NEAR) { const q = pj(fc), rr_ = R(n) * n.s * 1.2; ctx.globalAlpha = fog(cc[2]) * 0.2; ctx.fillStyle = NT[n.type].c; ctx.beginPath(); ctx.ellipse(q[0], q[1], rr_, rr_ * 0.25, 0, 0, 7); ctx.fill(); ctx.strokeStyle = NT[n.type].c; ctx.lineWidth = 1; ctx.setLineDash([3, 5]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
      items.push({ z: cc[2], f: () => drawNode(n, now) });
    }
    for (const e of E) if (eon(e) && Math.max(e.s.z, e.t.z) >= nearZ && Math.min(e.s.z, e.t.z) <= farZ) { const mc = toCam(curve(e, 0.5)); items.push({ z: mc[2], f: () => drawEdge(e, now) }); }
    items.sort((a, b) => b.z - a.z); items.forEach(i => i.f());
    drawEventPosts(currentFrame);
  }
  // top-down radar
  const radar = $('.cc-radar'), mc_ = $('.cc-mini'), mx = mc_.getContext('2d');
  function mini() {
    const w = 560, h = 240, U = z => 14 + progress(z) * (w - 28), V = x => h / 2 + x / (XW * 1.3) * (h / 2 - 22);
    mx.clearRect(0, 0, w, h); mx.fillStyle = '#0b1222e6'; mx.fillRect(0, 0, w, h);
    mx.font = '600 14px sans-serif'; mx.fillStyle = '#7d8fc4'; mx.textAlign = 'left'; mx.fillText('TOP-DOWN RADAR · click to jump', 12, 20);
    mx.strokeStyle = '#1d2c52'; mx.lineWidth = 1; mx.font = '13px sans-serif'; mx.textAlign = 'center'; for (const frame of frames.filter((_, i) => i % Math.ceil(frames.length / 7) === 0)) { const u = U(frame.z); mx.beginPath(); mx.moveTo(u, 28); mx.lineTo(u, h - 18); mx.stroke(); mx.fillStyle = '#8499c9'; mx.fillText(frame.short, u, h - 4); }
    for (const e of E) if (eon(e)) { mx.strokeStyle = ET[e.type].c; mx.globalAlpha = focus && e.s !== focus && e.t !== focus ? 0.08 : 0.45; mx.beginPath(); mx.moveTo(U(e.s.z), V(e.s.x)); mx.lineTo(U(e.t.z), V(e.t.x)); mx.stroke(); } mx.globalAlpha = 1;
    for (const n of N) {
      if (!non(n)) continue;
      const u = U(n.z), v = V(n.x), rad = 4 + n.w * 0.04; mx.fillStyle = NT[n.type].c; mx.globalAlpha = isNb(n) ? 1 : 0.25;
      if (n.type === 'place') mx.fillRect(u - rad, v - rad, rad * 2, rad * 2); else { mx.beginPath(); mx.arc(u, v, rad, 0, 7); mx.fill(); }
      if (n === sel) { mx.strokeStyle = '#fff'; mx.lineWidth = 2; mx.beginPath(); mx.arc(u, v, rad + 4, 0, 7); mx.stroke(); } mx.globalAlpha = 1;
    }
    const u = U(cam.z), v = V(cam.x); mx.fillStyle = '#5b7cff55'; mx.beginPath(); mx.moveTo(u, v); mx.arc(u, v, 70, cam.yaw - 0.6, cam.yaw + 0.6); mx.closePath(); mx.fill();
    mx.fillStyle = '#fff'; mx.beginPath(); mx.arc(u, v, 5, 0, 7); mx.fill();
  }
  mc_.onclick = e => { const r = mc_.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 560, py = (e.clientY - r.top) / r.height * 240; fly = { x: (py - 120) / 98 * XW * 1.3, z: ENTRANCE + (px - 14) / 532 * depth }; playing = false; setPlay(); };

  // input: only while the pointer is over the scene, so typing elsewhere in the app is untouched
  const keys = {};
  const cue = $('.cc-cue'), hideCue = () => { cue.style.opacity = 0; };
  const playBtn = $('.cc-play');
  const setPlay = () => { playBtn.textContent = playing ? '❚❚' : '▶'; };
  const onKeyDown = e => {
    if (!over || e.target?.closest?.('button, input, textarea, select, summary, a, [contenteditable]')) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); return; }
    if (e.key === 'PageDown') { e.preventDefault(); sv += 26; }
    if (e.key === 'PageUp') { e.preventDefault(); sv -= 26; }
    if (/^Arrow/.test(e.key)) e.preventDefault();
    hideCue(); keys[e.key.toLowerCase()] = 1; fly = null; playing = false; setPlay();
  };
  const onKeyUp = e => { keys[e.key.toLowerCase()] = 0; };
  window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp);
  function move() {
    const sp = keys.shift ? 9 : 3.5, fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
    if (keys.w || keys.arrowup) { cam.x += fx * sp; cam.z += fz * sp; } if (keys.s || keys.arrowdown) { cam.x -= fx * sp; cam.z -= fz * sp; }
    if (keys.d || keys.arrowright) { cam.x += fz * sp; cam.z -= fx * sp; } if (keys.a || keys.arrowleft) { cam.x -= fz * sp; cam.z += fx * sp; }
    if (keys.e) cam.y += sp; if (keys.q) cam.y -= sp;
    if (sv) { cam.z += sv; sv *= 0.88; if (Math.abs(sv) < 0.05) sv = 0; }
    if (playing) { cam.z += Math.max(3, depth / 2100); cam.x *= 0.98; cam.y += (40 - cam.y) * 0.02; cam.yaw *= 0.96; cam.pitch += (FLOOR_PITCH - cam.pitch) * 0.04; if (cam.z >= end) { playing = false; setPlay(); } }
    if (fly) { let done = true; for (const k in fly) { const d = fly[k] - cam[k]; cam[k] += d * 0.07; if (Math.abs(d) > 0.5) done = false; } if (done) fly = null; }
    cam.z = Math.max(ENTRANCE, Math.min(end, cam.z)); cam.y = Math.max(FY + 20, Math.min(600, cam.y)); cam.x = Math.max(-900, Math.min(900, cam.x));
  }
  let drag = null, moved = 0;
  const hit = (x, y) => N.filter(n => n.vis && Math.hypot(n.sx - x, n.sy - y) < screenRadius(n) * 1.3).sort((a, b) => a.cz - b.cz)[0];
  const hitEvent = (x, y) => eventHits.find(point => Math.hypot(point.x - x, point.y - y) < 12)?.event;
  const tip = $('.cc-tip');
  cv.onmousedown = e => { drag = { x: e.offsetX, y: e.offsetY }; moved = 0; cv.style.cursor = 'grabbing'; fly = null; };
  const onUp = () => {
    if (drag && moved < 4) {
      const event = hitEvent(drag.x, drag.y);
      const node = hit(drag.x, drag.y);
      if (event?.evidence_ids?.length) onPick?.(event);
      else if (node) pick(node);
      else { sel = null; panel(); }
    }
    drag = null;
    cv.style.cursor = 'grab';
  };
  window.addEventListener('mouseup', onUp);
  cv.onmousemove = e => {
    if (drag) {
      const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
      moved += Math.abs(dx) + Math.abs(dy);
      // This camera looks along +Z, and canvas Y increases downward.
      cam.yaw += dx * 0.004;
      cam.pitch = Math.max(-1.2, Math.min(1.2, cam.pitch - dy * 0.004));
      drag = { x: e.offsetX, y: e.offsetY };
    }
    if (drag) return;
    const event = hitEvent(e.offsetX, e.offsetY);
    highlightedEvent = event?.id ?? null;
    hov = event ? null : hit(e.offsetX, e.offsetY);
    tip.style.display = event || hov ? 'block' : 'none';
    if (event || hov) {
      tip.style.left = e.offsetX + 16 + 'px';
      tip.style.top = e.offsetY + 8 + 'px';
      tip.textContent = event
        ? `${event.clock || 'Time unrecorded'} · ${event.label}`
        : `${hov.name} · ${subOf(hov)} · ${hov.deg} links`;
    }
  };
  stage.onmouseenter = () => { over = true; };
  stage.onmouseleave = () => { over = false; hov = null; highlightedEvent = null; tip.style.display = 'none'; };
  const onWheel = e => {
    if (e.target !== cv || e.ctrlKey || !e.deltaY) return;
    const distance = -e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1);
    if ((cam.z <= ENTRANCE && distance < 0) || (cam.z >= end && distance > 0)) return;
    e.preventDefault();
    fly = null;
    playing = false;
    setPlay();
    if (Math.sign(sv) !== Math.sign(distance)) sv = 0;
    sv = Math.max(-65, Math.min(65, sv + distance * 0.18));
    hideCue();
  };
  stage.addEventListener('wheel', onWheel, { passive: false });
  cv.ondragover = e => e.preventDefault();
  cv.ondrop = e => { e.preventDefault(); const n = hit(e.offsetX, e.offsetY) || sel; if (n && e.dataTransfer.files[0]) { sel = n; photoFile(e.dataTransfer.files[0]); } };
  function photoFile(f) { if (!f || !sel || !/^image\//.test(f.type)) return; const target = sel; const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => { target.photo = im; panel(); }; im.src = r.result; }; r.readAsDataURL(f); }
  function pick(n) { sel = n; sv = 0; fly = { x: n.x, y: n.y + 6, z: n.frame.z + 24, yaw: 0, pitch: 0 }; playing = false; setPlay(); panel(); }

  // legend
  const legend = $('.cc-legend');
  const thumbs = t => { const seen = {}, out = []; N.filter(n => n.type === t).forEach(n => { const key = t === 'person' ? n.g : n.k; if (seen[key] || out.length >= 3) return; seen[key] = 1; out.push(`<img src="${n.sprite.toDataURL()}" alt="" style="width:24px;height:24px;border-radius:6px;border:1px solid ${NT[t].c}">`); }); return out.join(''); };
  function buildLegend() {
    const types = Object.entries(NT).filter(([k]) => N.some(n => n.type === k));
    const rels = Object.entries(ET).filter(([k]) => E.some(e => e.type === k));
    legend.innerHTML = '<h4>Entities</h4>' + types.map(([k, v]) => `<button type="button" class="cc-row cc-entity-toggle" data-t="${k}" aria-pressed="${!offT[k]}"><span style="color:${v.c}">${v.n}</span><span class="cc-thumbs">${thumbs(k)}</span></button>`).join('')
      + '<h4>Relationships</h4>' + rels.map(([k, v]) => `<button type="button" class="cc-row" data-k="${k}" aria-pressed="true"><span class="cc-line" style="border-color:${v.c};border-top-style:${v.d.length ? (v.d[0] < 3 ? 'dotted' : 'dashed') : 'solid'}"></span>${v.n}</button>`).join('')
      + `<div class="cc-muted cc-legend-note">Select a category to show or hide it. Rings show share of links. Finding badges reflect your review decisions.</div>`;
  }
  legend.onclick = e => {
    const row = e.target.closest('.cc-row');
    if (!row) return;
    const filters = row.dataset.t ? offT : off;
    const key = row.dataset.t || row.dataset.k;
    filters[key] = !filters[key];
    row.setAttribute('aria-pressed', String(!filters[key]));
    if (sel && !non(sel)) sel = null;
    if (hov && !non(hov)) hov = null;
    panel();
    showDay(frameAt(cam.z));
  };
  $('.cc-ticks').innerHTML = frames.map(frame => `<i style="left:${progress(frame.z) * 100}%"></i>`).join('');
  const range = $('.cc-range');
  range.min = ENTRANCE;
  range.max = end;
  range.oninput = e => { sliding = true; cam.z = Number(e.target.value); fly = null; sv = 0; playing = false; setPlay(); hideCue(); };
  range.onchange = () => { sliding = false; };
  function togglePlay() { playing = !playing; fly = null; sv = 0; if (playing && cam.z >= end) cam.z = ENTRANCE; setPlay(); hideCue(); }
  playBtn.onclick = togglePlay;
  const sbar = $('.cc-sbar'), sthumb = $('.cc-sthumb');
  sbar.onclick = e => { const r = sbar.getBoundingClientRect(); fly = { z: ENTRANCE + Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * depth }; playing = false; sv = 0; setPlay(); hideCue(); };
  root.querySelectorAll('.cc-layout button').forEach(b => { b.onclick = () => onLayout?.(b.dataset.layout); });

  // side panel
  const pnl = $('.cc-panel');
  const src = n => (n.photo ? n.photo.src : n.sprite.toDataURL());
  const when = e => e.date ? formatCaseTime(e.date.ms ?? e.date.day) : 'Date not recorded';
  function panel() {
    if (!sel) {
      const flaggedList = N.filter(n => n.flag && non(n));
      const top = (flaggedList.length ? flaggedList : [...N].filter(non).sort((a, b) => b.deg - a.deg)).slice(0, 4);
      const ev = E.filter(eon).sort((a, b) => a.z - b.z || (a.date?.ms ?? Infinity) - (b.date?.ms ?? Infinity));
      pnl.innerHTML = `<h2>Case overview</h2><div class="cc-muted">Each frame contains one recorded date. Select an entity to move to its frame and review its connections.</div><h4 class="cc-muted">${flaggedList.length ? 'NAMED IN FINDINGS' : 'MOST CONNECTED'}</h4>`
        + top.map(n => `<div class="cc-card" data-pick="${n.id}" style="display:flex;gap:10px;align-items:center"><img src="${src(n)}" width="38" alt="" style="border-radius:8px"><div><b style="color:${NT[n.type].c}">${esc(n.name)}</b><div class="cc-muted">${esc(subOf(n))} · ${n.deg} links</div></div></div>`).join('')
        + `<h4 class="cc-muted">CASE RELATIONSHIPS</h4>`
        + ev.slice(0, 80).map(e => `<div class="cc-card" data-pick="${e.t.id}"><span style="color:${ET[e.type].c}">●</span> ${esc(e.label)}<div class="cc-muted">${esc(e.s.name)} → ${esc(e.t.name)} · ${esc(when(e))}</div></div>`).join('')
        + (ev.length > 80 ? `<div class="cc-muted">…and ${ev.length - 80} more. Walk forward to see them.</div>` : '');
      return;
    }
    const c = NT[sel.type].c, l = nbr(sel).sort((a, b) => a.z - b.z || (a.date?.ms ?? Infinity) - (b.date?.ms ?? Infinity));
    pnl.innerHTML = `<img src="${src(sel)}" width="84" alt="" style="border-radius:14px;border:2px solid ${c};float:right"><h2>${esc(sel.name)}</h2><span class="cc-tag" style="color:${c};border-color:${c}">${esc(sel.sub)}</span> ${sel.flag ? `<span class="cc-tag" style="color:${sel.flag.color};border-color:${sel.flag.color}">${sel.flag.symbol} ${sel.flag.label}</span> ` : ''}<span class="cc-tag" style="color:#9fb0e0;border-color:#3a4d72">${sel.deg} links</span><p class="cc-muted">${esc(sel.date ? formatCaseTime(sel.date.ms ?? sel.date.day) : sel.frame.day ? 'Linked to ' + sel.frame.label : sel.frame.label)} · ${l.length} connections</p><button type="button" class="cc-btn" data-sources="1">View sources</button><label class="cc-btn cc-btn-ghost">Add a photo<input type="file" accept="image/*" hidden></label><div class="cc-muted" style="margin-bottom:6px">(or drag an image onto the entity; it stays in this browser tab only)</div><h4 class="cc-muted">WHY IT'S CONNECTED (chronological)</h4>`
      + l.map(e => {
        const outgoing = e.s === sel;
        const other = outgoing ? e.t : e.s;
        if (!e.transfer) return `<div class="cc-card" data-pick="${other.id}"><span style="color:${ET[e.type].c}">● ${ET[e.type].n}</span><div>${esc(e.label)}</div><div class="cc-muted">${esc(other.name)} · ${esc(when(e))}</div></div>`;
        const direction = outgoing ? 'outgoing' : 'incoming';
        return `<div class="cc-card cc-transfer-card" data-pick="${other.id}" data-direction="${direction}">
          <div class="cc-transfer-head">
            <span class="cc-transfer-badge"><span aria-hidden="true">${outgoing ? '→' : '←'}</span>${outgoing ? 'Outgoing' : 'Incoming'}</span>
            <strong>${esc(e.label)}</strong>
          </div>
          <div class="cc-transfer-party"><span>${outgoing ? 'To' : 'From'}</span> ${esc(other.name)}</div>
          <div class="cc-muted">${esc(when(e))}</div>
        </div>`;
      }).join('')
      + `<button type="button" class="cc-card" data-clear="1" style="text-align:center;width:100%">Clear selection</button>`;
    pnl.querySelector('input[type=file]').onchange = ev => photoFile(ev.target.files[0]);
  }
  pnl.onclick = e => {
    const p = e.target.closest('[data-pick]'); if (p) { pick(N[+p.dataset.pick]); return; }
    if (e.target.closest('[data-clear]')) { sel = null; panel(); }
    if (e.target.closest('[data-sources]') && sel) onPick?.(sel.raw);
  };

  const dateEl = $('.cc-date'), cntEl = $('.cc-cnt'), dayEvents = $('.cc-day-events');
  const frameBadge = $('.cc-frame-status');
  let status = '';
  let activeFrame = null;
  let visibleEvents = [];
  function showDay(frame) {
    activeFrame = frame;
    dateEl.textContent = frame.label;
    visibleEvents = frame.events.filter(eventVisible);
    cntEl.textContent = frame.day ? `${visibleEvents.length} recorded ${visibleEvents.length === 1 ? 'event' : 'events'} · IST` : 'Undated entities';
    dayEvents.setAttribute('aria-label', 'Events for ' + frame.label);
    dayEvents.innerHTML = visibleEvents.map((event, index) => {
      const time = event.clock || 'Time unrecorded';
      const color = eventColor(event);
      return `<button type="button" class="cc-event" data-event="${index}" style="--event-color:${color}" title="${esc(event.label)}"${event.evidence_ids?.length ? '' : ' disabled'}>
        <span class="cc-event-time">${esc(time)}</span><span>${esc(event.label)}</span></button>`;
    }).join('') || '<p class="cc-muted">No visible timed or date-only records.</p>';
    dayEvents.scrollLeft = 0;
  }
  dayEvents.onclick = e => {
    const button = e.target.closest('[data-event]');
    const event = button && visibleEvents[Number(button.dataset.event)];
    if (event?.evidence_ids?.length) onPick?.(event);
  };
  dayEvents.onpointerover = e => {
    const button = e.target.closest('[data-event]');
    highlightedEvent = button ? visibleEvents[Number(button.dataset.event)]?.id : null;
  };
  dayEvents.onpointerleave = () => { highlightedEvent = null; };
  function loop(now) {
    move(); draw(now);
    if (radar.open) mini();
    const frame = frameAt(cam.z);
    if (frame !== activeFrame) showDay(frame);
    const inside = cam.z >= frame.z;
    const nextStatus = inside ? frame.label : 'Next date · ' + frame.label;
    if (status !== nextStatus) {
      status = nextStatus;
      frameBadge.textContent = status;
      frameBadge.dataset.inside = String(inside);
      root.dataset.activeDate = frame.day || '';
      range.setAttribute('aria-valuetext', nextStatus);
    }
    if (!sliding) range.value = cam.z;
    const pg = progress(cam.z);
    sthumb.style.top = 'calc(' + pg * 100 + '% - ' + pg * 36 + 'px)';
    raf = requestAnimationFrame(loop);
  }
  buildLegend(); panel(); showDay(frameAt(cam.z)); raf = requestAnimationFrame(loop);

  function dispose() {
    cancelAnimationFrame(raf); ro.disconnect();
    window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); window.removeEventListener('mouseup', onUp);
    stage.removeEventListener('wheel', onWheel);
    legend.onclick = dayEvents.onclick = pnl.onclick = null;
    dayEvents.onpointerover = dayEvents.onpointerleave = null;
    stage.onmouseenter = stage.onmouseleave = null;
  }
  function focusEntity(id) {
    const node = N.find(item => item.gid === id);
    if (!node) return false;
    if (offT[node.type]) {
      offT[node.type] = false;
      buildLegend();
    }
    pick(node);
    return true;
  }
  return {
    dispose,
    focus: focusEntity,
    getView: () => ({
      camera: { ...cam }, day: frameAt(cam.z).day, offset: cam.z - frameAt(cam.z).z,
      selectedId: sel?.gid, off: { ...off }, offT: { ...offT },
    }),
  };
}

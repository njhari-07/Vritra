import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Box, Network } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCaseTime } from '../case-time';
import CallGraph2D from './CallGraph2D';
import { CALL_GRAPH_LIMIT, callGraphData, callLaneColor, callLaneId } from './call-graph';
import './report-intake.css';

const PAGE_SIZE = 35;
const CallFlowScene = lazy(() => import('./three/CallFlowScene'));

class CallSceneBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed
      ? <p role="status">3D is unavailable. Switch to 2D or choose a source row below.</p>
      : this.props.children;
  }
}

function SavedCallSource({ call, api }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let url;
    api(`/evidence/${encodeURIComponent(call.id)}/source-page?highlight_row=true`, { raw: true, signal: abort.signal })
      .then(response => response.blob())
      .then(blob => { if (!abort.signal.aborted) setSource(url = URL.createObjectURL(blob)); })
      .catch(err => { if (!abort.signal.aborted) setError(err.message); });
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [api, call.id, attempt]);
  return <div className="call-report-source">
    <h3>Original page {call.locator.page} · Table {call.locator.table} · Row {call.locator.row}</h3>
    {source ? <img src={source} alt={`Original call report page ${call.locator.page}`} /> :
      error ? <div>
        <p role="alert">{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => {
          setError('');
          setAttempt(value => value + 1);
        }}>Retry source preview</Button>
      </div> : <p role="status">Loading original page…</p>}
  </div>;
}

export default function CallReportExplorer({ importId, api, onBack, darkMode }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [number, setNumber] = useState('');
  const [cursor, setCursor] = useState(null);
  const [page, setPage] = useState(0);
  const [source, setSource] = useState(null);
  const [laneId, setLaneId] = useState('');
  const [mode, setMode] = useState('2d');
  const selectedPanel = useRef(null);
  const revealSource = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    api(`/quality/${encodeURIComponent(importId)}/call-report`, { signal: abort.signal })
      .then(data => { if (!abort.signal.aborted) setReport(data); })
      .catch(err => { if (!abort.signal.aborted) setError(err.message); });
    return () => abort.abort();
  }, [api, importId]);

  useEffect(() => {
    if (source && revealSource.current) selectedPanel.current?.scrollIntoView({ block: 'nearest' });
    revealSource.current = false;
  }, [source]);

  const times = useMemo(() => [...new Set(report?.calls.map(call => call.time))], [report]);
  const step = cursor ?? Math.max(0, times.length - 1);
  const calls = useMemo(() => report?.calls.filter(call => call.time <= times[step] &&
    (!number || call.caller.includes(number) || call.callee.includes(number))) || [], [report, times, step, number]);

  const sourceIndex = source ? calls.indexOf(source) : -1;
  const includedSource = sourceIndex >= 0 && sourceIndex < calls.length - CALL_GRAPH_LIMIT ? source : null;
  const graph = useMemo(() => callGraphData(calls, includedSource), [calls, includedSource]);
  const lane = graph.lanes.find(item => item.id === laneId);
  const activeLane = source ? callLaneId(source.caller, source.callee) : lane?.id;
  const shown = (lane ? calls.filter(call => call.caller === lane.from && call.callee === lane.to) : calls);
  const paged = shown.slice(Math.max(0, shown.length - (page + 1) * PAGE_SIZE), shown.length - page * PAGE_SIZE).reverse();

  function clearSelection() {
    setLaneId('');
    setPage(0);
    setSource(null);
  }

  function selectNumber(value) {
    setNumber(value);
    clearSelection();
  }

  function selectLane(id) {
    setLaneId(id);
    setPage(0);
    const chosen = graph.lanes.find(item => item.id === id);
    const matching = chosen ? calls.filter(call => call.caller === chosen.from && call.callee === chosen.to) : [];
    setSource(matching.length === 1 ? matching[0] : null);
  }

  function selectCall(call) {
    if (source === call) {
      selectedPanel.current?.scrollIntoView({ block: 'nearest' });
      return;
    }
    revealSource.current = true;
    setSource(call);
  }

  const sceneProps = { graph, activeLane, activeNumber: number, darkMode, onLane: selectLane, onNumber: selectNumber };

  return <main className="call-report-page">
    <div className="call-report-header">
      <Button variant="outline" onClick={onBack}>Back to Quality</Button>
      <div><h1>Call report explorer</h1>{report && <p>{report.case_id} · {report.calls.length} saved calls</p>}</div>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {!report && !error && <p role="status">Loading call records…</p>}
    {report && <section className="panel">
      <div className="call-network-heading">
        <div>
          <h2>Call network</h2>
          <p>Arrows run from caller to callee. Select a link or a call row to trace its direction.</p>
        </div>
        <div className="segmented-control" role="group" aria-label="Call graph view">
          <button type="button" className={`segmented-btn ${mode === '2d' ? 'active' : ''}`} aria-pressed={mode === '2d'}
            onClick={() => setMode('2d')}><Network size={16} aria-hidden="true" /> 2D</button>
          <button type="button" className={`segmented-btn ${mode === '3d' ? 'active' : ''}`} aria-pressed={mode === '3d'}
            onClick={() => setMode('3d')}><Box size={16} aria-hidden="true" /> 3D</button>
        </div>
      </div>
      <div className="call-report-filters">
        <label className="call-report-range">Filter by phone number
          <input type="search" value={number} onChange={event => selectNumber(event.target.value)} />
        </label>
        {times.length > 0 && <label className="call-report-range">Through {formatCaseTime(times[step])}
          <input type="range" min="0" max={times.length - 1} value={step} onChange={event => {
            setCursor(Number(event.target.value));
            clearSelection();
          }} />
        </label>}
      </div>
      {calls.length > CALL_GRAPH_LIMIT && <p>The graph shows up to {CALL_GRAPH_LIMIT} matching calls, including a selected older call.</p>}
      {calls.length > 0 ? mode === '2d' ? <CallGraph2D {...sceneProps} /> :
        <CallSceneBoundary>
          <Suspense fallback={<p role="status">Loading 3D call network…</p>}><CallFlowScene {...sceneProps} /></Suspense>
        </CallSceneBoundary> : <p>No calls match these filters.</p>}
      {graph.lanes.length > 0 && <div className="call-route-controls">
        <label className="call-report-range">Connection
          <select value={lane?.id ?? ''} onChange={event => selectLane(event.target.value)}>
            <option value="">All callers and callees</option>
            {graph.lanes.map(item => <option key={item.id} value={item.id}>{item.from} → {item.to}</option>)}
          </select>
        </label>
        <div className="call-direction-key">
          <span><i style={{ background: callLaneColor({}, darkMode) }} /> Caller → callee</span>
          <span><i style={{ background: callLaneColor({ reverse: true }, darkMode) }} /> Opposite direction on reciprocal links</span>
        </div>
      </div>}
    </section>}

    {source && <section className="panel call-report-detail" ref={selectedPanel} aria-labelledby="selected-call-title">
      <div className="call-network-heading">
        <h2 id="selected-call-title">Selected call</h2>
        <Button variant="outline" onClick={() => setSource(null)}>Close source</Button>
      </div>
      <div className="call-detail-direction">
        <span><small>Caller</small><strong>{source.caller}</strong></span>
        <ArrowRight aria-label="called" />
        <span><small>Callee</small><strong>{source.callee}</strong></span>
      </div>
      <p><time dateTime={source.time}>{formatCaseTime(source.time, source.time_basis)}</time> · {source.duration_seconds} seconds</p>
      {source.time_basis === 'reviewer_report_offset' && <p>Time converted using the timezone selected during import.</p>}
      <SavedCallSource key={source.id} call={source} api={api} />
    </section>}

    {report && <section className="panel call-report-timeline">
      <h2>Call timeline · {shown.length} matching</h2>
      {lane && <p>{lane.from} → {lane.to}</p>}
      <div className="statement-preview-table" role="region" aria-label="Call timeline records" tabIndex={0}>
        <table><thead><tr>{['Time (IST)', 'Caller', 'Callee', 'Duration', 'Source'].map(label =>
          <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{paged.map(call => <tr key={call.id} data-selected={source?.id === call.id} onClick={event => {
            if (!event.target.closest('button')) selectCall(call);
          }}>
            <td><time dateTime={call.time}>{formatCaseTime(call.time, call.time_basis)}</time></td>
            <td>{call.caller}</td><td>{call.callee}</td><td>{call.duration_seconds} s</td>
            <td><Button size="sm" variant="outline" aria-pressed={source?.id === call.id} onClick={() => selectCall(call)}>
              Page {call.locator.page} · Row {call.locator.row}
            </Button></td>
          </tr>)}</tbody>
        </table>
      </div>
      {shown.length > PAGE_SIZE && <div className="call-report-actions">
        <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Newer calls</Button>
        <Button variant="outline" disabled={(page + 1) * PAGE_SIZE >= shown.length} onClick={() => setPage(page + 1)}>Older calls</Button>
      </div>}
    </section>}
  </main>;
}

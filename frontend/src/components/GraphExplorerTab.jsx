import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Box, Network } from 'lucide-react';
import GraphView from './GraphView';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

// three.js is loaded only when the 3D view is opened.
const Graph3D = lazy(() => import('./three/Graph3D'));
const emptyEvents = [];

/**
 * GraphExplorerTab — interactive case graph with a 3D (three.js) and a 2D (vis-network) view.
 * In 3D, clicking an entity opens the details panel; its "View sources" button opens the evidence drawer.
 */
export default function GraphExplorerTab({ graph, analysis, activeCase, search, setSearch, setSelected, darkMode, api, focusRequest }) {
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem('maha_graph_mode') || '3d'; } catch { return '3d'; }
  });
  const [focus, setFocus] = useState(null);
  const target = focus || focusRequest;
  const [timeline, setTimeline] = useState(null);
  useEffect(() => {
    if (!activeCase || !graph || mode !== '3d') return;
    const abort = new AbortController();
    api('/timeline?case=' + encodeURIComponent(activeCase), { signal: abort.signal })
      .then(events => { if (!abort.signal.aborted) setTimeline({ events }); })
      .catch(() => { if (!abort.signal.aborted) setTimeline({ error: true }); });
    return () => abort.abort();
  }, [activeCase, graph, mode, api]);

  const switchMode = m => {
    setMode(m);
    try { localStorage.setItem('maha_graph_mode', m); } catch { /* storage unavailable */ }
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Authorized source graph ({activeCase})</h2>
        <div className="graph-head-tools">
          <Tabs value={mode} onValueChange={switchMode} className="tw:min-w-0 tw:max-w-full">
            <TabsList aria-label="Graph view" className="tw:max-w-full">
              <TabsTrigger value="3d" className="tw:min-h-0 tw:px-2 tw:text-xs"><Box />3D network</TabsTrigger>
              <TabsTrigger value="2d" className="tw:min-h-0 tw:px-2 tw:text-xs"><Network />2D map</TabsTrigger>
            </TabsList>
          </Tabs>
          <input
            aria-label="Search graph"
            placeholder="Find an entity…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>
      {search && (
        <div className="search-results">
          {graph?.nodes
            ?.filter(n => n.label.toLowerCase().includes(search.toLowerCase()))
            .slice(0, 10)
            .map(n => (
              <button key={n.id} onClick={() => setFocus({ id: n.id })}>
                {n.label}
              </button>
            ))}
        </div>
      )}
      {mode === '3d' ? (
        <Suspense fallback={<div className="g3d-empty" style={{ height: '680px' }}>Loading 3D view…</div>}>
          {timeline?.error && <p role="status">Additional timeline records are unavailable. Graph records are still shown.</p>}
          <Graph3D graph={graph} analysis={analysis} timelineEvents={timeline?.events || emptyEvents}
            onSelect={setSelected} focusId={target?.id} height="680px" />
        </Suspense>
      ) : (
        <GraphView graph={graph} analysis={analysis} onSelect={setSelected} darkMode={darkMode} height="650px" focusRequest={target} />
      )}
      <div className="legend">
        {mode === '3d'
          ? 'Click an entity for its connections and findings. Use Loops to trace money hop by hop, Timeline to replay activity by date, and Groups to arrange the network by community or case.'
          : 'Select a node to inspect its assertions and evidence.'}{' '}
        Case and document nodes provide source context. Structural scores use the relationships between entities.
      </div>
    </section>
  );
}

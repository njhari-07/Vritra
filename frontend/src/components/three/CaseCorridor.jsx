import React, { useEffect, useMemo, useRef } from 'react';
import { buildWorld, startCorridor } from './corridorEngine';
import './caseCorridor.css';

/* Timeline layout of the Graph explorer: Ayaana's "walk through the case" prototype
   (index3d.html) running on the real case graph. The engine draws on a canvas and fills
   the legend, radar, story panel and time bar below. */
export default function CaseCorridor({ graph, analysis, events, onSelect, onLayout, focusId, height = '760px' }) {
  const root = useRef(null);
  const engine = useRef(null);
  const savedView = useRef(null);
  const appliedFocus = useRef(null);
  const scope = graph?.case_ids?.join(',') || 'case';
  const world = useMemo(() => buildWorld(graph, analysis, events), [graph, analysis, events]);
  const cb = useRef({});
  cb.current = { onSelect, onLayout };

  useEffect(() => {
    if (!root.current || world.empty) return undefined;
    engine.current = startCorridor(root.current, world, {
      onPick: raw => cb.current.onSelect?.(raw),
      onLayout: m => cb.current.onLayout?.(m),
      view: savedView.current?.scope === scope ? savedView.current.view : null,
    });
    return () => {
      savedView.current = { scope, view: engine.current?.getView() };
      engine.current?.dispose();
      engine.current = null;
    };
  }, [world, scope]);
  useEffect(() => {
    if (focusId && appliedFocus.current !== focusId && engine.current?.focus(focusId)) {
      appliedFocus.current = focusId;
    }
  }, [world, focusId]);

  const layoutSwitch = (
    <div className="cc-layout" role="group" aria-label="Graph layout">
      <button type="button" data-layout="timeline" className="on" onClick={() => onLayout?.('timeline')}>Timeline</button>
      <button type="button" data-layout="network" onClick={() => onLayout?.('network')}>Network</button>
    </div>
  );

  if (world.empty) {
    return (
      <div className="cc cc-empty" style={{ height }}>
        {layoutSwitch}
        <div><b>No entities in this case yet</b><span>Import records or load the sample data to walk through its timeline.</span></div>
      </div>
    );
  }

  return (
    <div className="cc" ref={root} style={{ height }} key={scope}>
      <div className="cc-stage">
        <canvas className="cc-c" />
        <details className="cc-legend-box" open>
          <summary>Legend</summary>
          <div className="cc-legend" />
        </details>
        <div className="cc-tip" />
        <div className="cc-frame-status" aria-live="polite" />
        <details className="cc-radar">
          <summary>Radar</summary>
          <canvas className="cc-mini" width="560" height="240" />
        </details>
        {layoutSwitch}
        <div className="cc-sbar" title="Jump through time"><div className="cc-sthumb" /></div>
        <div className="cc-cue"><i />Scroll up to move forward</div>
        <div className="cc-hint">Scroll up = later · Scroll down = earlier · Drag to look · W A S D to move · Select an entity to inspect it</div>
      </div>
      <div className="cc-panel" />
      <div className="cc-bar">
        <div className="cc-day">
          <div className="cc-read"><div className="cc-date" /><div className="cc-cnt" /></div>
          <div className="cc-day-events" role="region" aria-label="Events for the current date" tabIndex={0} />
        </div>
        <div className="cc-scrub">
          <button type="button" className="cc-play" title="Fly through time">▶</button>
          <div className="cc-track"><div className="cc-ticks" /><input className="cc-range" type="range" step="1" aria-label="Scrub through time" /></div>
        </div>
      </div>
    </div>
  );
}

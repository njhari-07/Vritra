import React, { useEffect, useRef } from 'react';
import './workspace-backdrop.css';

/* Workspace background: a static dot grid, plus a soft glow that follows the mouse.
   Dark theme: a faint amber glow, and the dots under the cursor light up.
   Light theme: only the dots under the cursor darken, so the page never looks smudged.
   The glow dims over graph canvases and maps, and switches off while one is being dragged/panned.
   Touch devices and reduced-motion users get the static grid only. */

// Anything that draws its own picture: the glow stays out of its way.
const CANVAS_AREAS = 'canvas, .vis-network, .g3d, .cc, .maplibregl-map, .graph-shell, [data-backdrop="quiet"]';

export default function WorkspaceBackdrop() {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0, x = 0, y = 0, state = 'off', dragging = false;

    const set = next => { if (next !== state) { state = next; el.dataset.glow = next; } };
    const paint = () => {
      frame = 0;
      el.style.setProperty('--mx', `${x}px`);
      el.style.setProperty('--my', `${y}px`);
    };
    const onMove = e => {
      if (e.pointerType && e.pointerType !== 'mouse') return set('off');
      x = e.clientX; y = e.clientY;
      const overCanvas = e.target instanceof Element && !!e.target.closest(CANVAS_AREAS);
      set(dragging && overCanvas ? 'off' : overCanvas ? 'dim' : 'on');
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onDown = e => {
      if (e.target instanceof Element && e.target.closest(CANVAS_AREAS)) { dragging = true; set('off'); }
    };
    const onUp = () => { dragging = false; };
    const onLeave = e => { if (!e.relatedTarget) set('off'); };
    const onHide = () => { if (document.hidden) set('off'); };

    // Capture phase: graph canvases stop pointer events from bubbling while they pan.
    const opts = { passive: true, capture: true };
    const listeners = [
      [window, 'pointermove', onMove], [window, 'pointerdown', onDown],
      [window, 'pointerup', onUp], [window, 'pointercancel', onUp],
      [document, 'pointerout', onLeave], [document, 'visibilitychange', onHide]
    ];
    let attached = false;
    const toggle = want => {
      if (want === attached) return;
      attached = want;
      listeners.forEach(([target, type, fn]) => (want ? target.addEventListener(type, fn, opts) : target.removeEventListener(type, fn, opts)));
      if (!want) { dragging = false; set('off'); }
    };
    const update = () => toggle(fine.matches && !reduced.matches);
    update();
    fine.addEventListener?.('change', update);
    reduced.addEventListener?.('change', update);
    return () => {
      fine.removeEventListener?.('change', update);
      reduced.removeEventListener?.('change', update);
      toggle(false);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="ws-backdrop" data-glow="off" aria-hidden="true">
      <div className="ws-backdrop-grid" />
      <div className="ws-backdrop-glow" />
      <div className="ws-backdrop-lit" />
    </div>
  );
}

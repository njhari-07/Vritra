import React, { useEffect, useRef } from 'react';
import { DataSet } from 'vis-data';
import { Network } from 'vis-network';
import { Color, DodecahedronGeometry, Euler, Vector3 } from 'three';
import { callLaneColor, useReducedMotion } from './call-graph';

const icons = new Map();
const rotation = new Euler(.38, -.42, .2);
const light = new Vector3(-.5, .7, 1).normalize();

function iconFor(color) {
  if (icons.has(color)) return icons.get(color);
  const geometry = new DodecahedronGeometry(1);
  const { position } = geometry.attributes;
  const faces = new Map();
  for (let i = 0; i < position.count; i += 3) {
    const triangle = [0, 1, 2].map(offset => new Vector3().fromBufferAttribute(position, i + offset).applyEuler(rotation));
    const normal = triangle[1].clone().sub(triangle[0]).cross(triangle[2].clone().sub(triangle[0])).normalize();
    if (normal.z <= 0) continue;
    const key = normal.toArray().map(value => Math.round(value * 1000)).join(',');
    const face = faces.get(key) || { normal, vertices: new Map() };
    for (const point of triangle) face.vertices.set(point.toArray().map(value => Math.round(value * 1000)).join(','), point);
    faces.set(key, face);
  }
  geometry.dispose();

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.translate(48, 48);
  for (const { normal, vertices } of faces.values()) {
    const points = [...vertices.values()];
    const center = points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
    points.sort((a, b) => Math.atan2(a.y - center.y, a.x - center.x) - Math.atan2(b.y - center.y, b.x - center.x));
    const brightness = Math.max(.0, normal.dot(light));
    ctx.beginPath();
    points.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x * 45, -point.y * 45);
      else ctx.lineTo(point.x * 45, -point.y * 45);
    });
    ctx.closePath();
    ctx.fillStyle = new Color(color).multiplyScalar(.37 + brightness * .76).getStyle();
    ctx.fill();
    ctx.strokeStyle = '#172839';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  const icon = canvas.toDataURL();
  icons.set(color, icon);
  return icon;
}

export default function CallGraph2D({ graph, activeLane, activeNumber, darkMode, onLane, onNumber }) {
  const canvas = useRef(null);
  const network = useRef(null);
  const data = useRef(null);
  const handlers = useRef(null);
  handlers.current = { onLane, onNumber };
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const nodes = new DataSet();
    const edges = new DataSet();
    const view = new Network(canvas.current, { nodes, edges }, {
      nodes: { shape: 'image', size: 18, font: { color: darkMode ? '#e1edf7' : '#17334b', size: 12, strokeWidth: 0 } },
      edges: { arrows: { to: { enabled: true, scaleFactor: .72 } },
        font: { color: darkMode ? '#dbeafe' : '#17334b', strokeWidth: 3, strokeColor: darkMode ? '#0a1020' : '#f3f5fa' },
        selfReference: { size: 30 } },
      interaction: { hover: true, selectConnectedEdges: false },
      layout: { randomSeed: 4, improvedLayout: false },
      physics: { stabilization: { iterations: 90 } },
    });
    view.on('click', event => {
      if (event.nodes.length) handlers.current.onNumber(event.nodes[0]);
      else if (event.edges.length) handlers.current.onLane(event.edges[0]);
    });
    network.current = view;
    data.current = { nodes, edges };
    return () => { view.destroy(); network.current = null; data.current = null; };
  }, [darkMode]);

  useEffect(() => {
    const { nodes, edges } = data.current;
    edges.clear();
    nodes.clear();
    nodes.add(graph.nodes.map(({ id, color }) => ({ id, label: id, image: iconFor(color) })));
    edges.add(graph.lanes.map(lane => ({
      id: lane.id, from: lane.from, to: lane.to, label: String(lane.count),
      color: { color: callLaneColor(lane, darkMode), highlight: darkMode ? '#ffffff' : '#0d354c', inherit: false },
      width: 2, smooth: lane.reciprocal ? { enabled: true, type: 'curvedCW', roundness: .25 } : false,
    })));
  }, [graph, darkMode]);

  useEffect(() => {
    const view = network.current;
    if (activeLane && data.current.edges.get(activeLane)) view.selectEdges([activeLane]);
    else if (activeNumber && data.current.nodes.get(activeNumber)) view.selectNodes([activeNumber], false);
    else view.unselectAll();
    if (!activeLane || reducedMotion) return;
    let frame;
    let started;
    let progress = 0;
    const draw = ctx => {
      // vis-network supplies the same sampled curve it uses for the rendered edge.
      const curve = view.body.edges[activeLane]?.edgeType;
      if (!curve?.getPoint) return;
      const point = curve.getPoint(.14 + .72 * progress);
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(point.x, point.y, 4.5, 0, 2 * Math.PI);
      ctx.fillStyle = darkMode ? '#eafffb' : '#12796b';
      ctx.shadowColor = '#51d8cf';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.restore();
    };
    const tick = time => {
      started ??= time;
      progress = ((time - started) % 1450) / 1450;
      view.redraw();
      frame = requestAnimationFrame(tick);
    };
    view.on('afterDrawing', draw);
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); view.off('afterDrawing', draw); };
  }, [graph, activeLane, activeNumber, darkMode, reducedMotion]);

  return <div ref={canvas} className="call-report-graph" aria-label="2D directed caller-to-callee graph" />;
}

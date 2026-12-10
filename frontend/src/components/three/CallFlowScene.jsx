import React, { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { CatmullRomCurve3, QuadraticBezierCurve3, Quaternion, Vector3 } from 'three';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, forceZ } from 'd3-force-3d';
import { callLaneColor, useReducedMotion } from '../call-graph';

const UP = new Vector3(0, 1, 0);
const DEPTH = new Vector3(0, 0, 1);
const NODE_RADIUS = .62;

function positionNodes(graph) {
  const nodes = graph.nodes.map(node => ({ id: node.id }));
  const links = graph.lanes.filter(lane => lane.from !== lane.to)
    .map(lane => ({ source: lane.from, target: lane.to }));
  forceSimulation(nodes, 3)
    .force('links', forceLink(links).id(node => node.id).distance(4.8))
    .force('repel', forceManyBody().strength(-24))
    .force('collision', forceCollide(1.1))
    .force('x', forceX().strength(.06))
    .force('y', forceY().strength(.06))
    .force('z', forceZ().strength(.06))
    .stop().tick(105);

  const positions = nodes.map(node => new Vector3(node.x, node.y, node.z));
  const center = positions.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(Math.max(1, positions.length));
  for (const point of positions) point.sub(center);
  const extent = Math.max(9, ...positions.map(point => point.length()));
  return new Map(nodes.map((node, index) => [node.id, positions[index].multiplyScalar(9 / extent)]));
}

function laneCurve(from, to, reciprocal) {
  const axis = to.clone().sub(from);
  const distance = axis.length();
  if (distance < .001) {
    const points = Array.from({ length: 13 }, (_, index) => {
      const angle = -.75 * Math.PI + (index / 12) * 1.5 * Math.PI;
      return from.clone().add(new Vector3(1.26 + Math.cos(angle) * 1.15, .28 + Math.sin(angle) * 1.15, 0));
    });
    return new CatmullRomCurve3(points);
  }
  const direction = axis.normalize();
  const inset = Math.min(NODE_RADIUS + .04, distance * .27);
  const start = from.clone().addScaledVector(direction, inset);
  const end = to.clone().addScaledVector(direction, -inset);
  const via = start.clone().lerp(end, .5);
  if (reciprocal) {
    const perpendicular = direction.clone().cross(Math.abs(direction.dot(UP)) > .9 ? DEPTH : UP).normalize();
    via.addScaledVector(perpendicular, Math.min(distance * .28, 1.28));
  }
  return new QuadraticBezierCurve3(start, via, end);
}

function CallPulse({ curve, color }) {
  const glow = useRef(null);
  const elapsed = useRef(0);
  useFrame(({ invalidate }, delta) => {
    const mesh = glow.current;
    if (!mesh) return;
    elapsed.current = (elapsed.current + Math.min(.045, delta) / 1.55) % 1;
    const point = .04 + elapsed.current * .88;
    curve.getPoint(point, mesh.position);
    mesh.quaternion.setFromUnitVectors(UP, curve.getTangent(point));
    invalidate();
  });
  return <group ref={glow} position={curve.getPoint(.04)}>
    <mesh><sphereGeometry args={[.22, 12, 8]} /><meshBasicMaterial color={color} transparent opacity={.35} depthWrite={false} /></mesh>
    <mesh><coneGeometry args={[.1, .34, 10]} /><meshBasicMaterial color="#f4ffff" /></mesh>
  </group>;
}

function CallLane({ lane, from, to, selected, dimmed, darkMode, animate, onSelect }) {
  const curve = useMemo(() => laneCurve(from, to, lane.reciprocal), [from, to, lane.reciprocal]);
  const points = useMemo(() => curve.getPoints(16), [curve]);
  const direction = new Quaternion().setFromUnitVectors(UP, curve.getTangent(.93));
  const color = callLaneColor(lane, darkMode);
  const opacity = dimmed ? .27 : 1;
  return <group onClick={event => { event.stopPropagation(); onSelect(lane.id); }}>
    {selected && <Line points={points} color={color} lineWidth={8} transparent opacity={.25} depthWrite={false} />}
    <Line points={points} color={color} lineWidth={selected ? 3.6 : 1.8} transparent opacity={opacity} />
    <mesh position={curve.getPoint(.93)} quaternion={direction}>
      <coneGeometry args={[.13, .32, 12]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} />
    </mesh>
    <mesh>
      <tubeGeometry args={[curve, 12, .15, 5, false]} />
      <meshBasicMaterial visible={false} />
    </mesh>
    {selected && animate && <CallPulse curve={curve} color={color} />}
  </group>;
}

export default function CallFlowScene({ graph, activeLane, activeNumber, darkMode, onLane, onNumber }) {
  const reducedMotion = useReducedMotion();
  const positions = useMemo(() => positionNodes(graph), [graph]);
  const labelLayer = useRef(null);
  const selected = graph.lanes.find(lane => lane.id === activeLane);
  const important = new Set([activeNumber, selected?.from, selected?.to]);
  return (
    <div className="call-report-graph call-report-scene">
      <div className="call-flow-labels" ref={labelLayer} />
      <Canvas frameloop="demand" dpr={[1, 1.5]} camera={{ position: [12, 9, 18], fov: 48 }}
        fallback={<p>3D rendering is unavailable. Switch to 2D or choose a call below.</p>}>
        <color attach="background" args={[darkMode ? '#0b1527' : '#e8eff8']} />
        <ambientLight intensity={1.35} />
        <directionalLight position={[-5, 9, 8]} color="#e5f4ff" intensity={2.4} />
        <directionalLight position={[7, 3, -6]} color="#a6b7ff" intensity={.8} />
        <gridHelper position={[0, -8, 0]} args={[26, 13, darkMode ? '#365271' : '#9cb2c7', darkMode ? '#223851' : '#c4d3e1']} />
        {graph.lanes.map(lane => <CallLane key={lane.id} lane={lane} from={positions.get(lane.from)} to={positions.get(lane.to)}
          selected={activeLane === lane.id} dimmed={Boolean(activeLane && activeLane !== lane.id)}
          darkMode={darkMode} animate={!reducedMotion} onSelect={onLane} />)}
        {graph.nodes.map(({ id, color }) => {
          const showLabel = graph.nodes.length <= 22 || important.has(id);
          return <group key={id} position={positions.get(id)}>
            <mesh rotation={[.38, -.42, .2]} onClick={event => { event.stopPropagation(); onNumber(id); }}>
              <dodecahedronGeometry args={[NODE_RADIUS]} />
              <meshStandardMaterial color={color} emissive={important.has(id) ? color : '#000000'}
                emissiveIntensity={.24} roughness={.47} flatShading />
            </mesh>
            {showLabel && <Html portal={labelLayer} center position={[0, -.9, 0]} distanceFactor={18} zIndexRange={[4, 0]}>
              <button type="button" className="call-flow-label" aria-pressed={activeNumber === id} onClick={() => onNumber(id)}>{id}</button>
            </Html>}
          </group>;
        })}
        <OrbitControls enableDamping={false} minDistance={4} maxDistance={48} />
      </Canvas>
    </div>
  );
}

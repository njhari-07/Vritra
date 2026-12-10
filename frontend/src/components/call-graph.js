import { useEffect, useState } from 'react';

export const CALL_GRAPH_LIMIT = 180;
export const callLaneId = (caller, callee) => JSON.stringify([caller, callee]);

const numberColors = ['#45cbb7', '#8e9aff', '#f2ac59', '#ef85ae', '#8ecb75', '#76bbf3'];

export function callGraphData(calls, selectedCall) {
  let visible = calls.slice(-CALL_GRAPH_LIMIT);
  if (selectedCall && !visible.includes(selectedCall)) visible = [selectedCall, ...visible.slice(1)];
  const lanes = new Map();
  const numbers = new Set();
  for (const { caller, callee } of visible) {
    const id = callLaneId(caller, callee);
    if (!lanes.has(id)) lanes.set(id, { id, from: caller, to: callee, count: 0 });
    lanes.get(id).count += 1;
    numbers.add(caller);
    numbers.add(callee);
  }
  return {
    lanes: [...lanes.values()].map(lane => {
      const reciprocal = lane.from !== lane.to && lanes.has(callLaneId(lane.to, lane.from));
      return { ...lane, reciprocal, reverse: reciprocal && lane.from > lane.to };
    }),
    nodes: [...numbers].sort().map((id, index) => ({ id, color: numberColors[index % numberColors.length] })),
  };
}

export function callLaneColor(lane, darkMode) {
  if (lane.reverse) return darkMode ? '#f7ab72' : '#a2461a';
  return darkMode ? '#51d8cf' : '#126d67';
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return reduced;
}

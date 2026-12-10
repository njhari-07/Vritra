import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Network } from 'vis-network';
import { DataSet } from 'vis-data';
import { findingMark, findingStates } from './graphFindings';

// "Case File Night" entity colours, shared with the 3D views.
const NODE_THEMES = {
  Person: { bg: '#F2B544', border: '#B07A12', highlight: '#FFE1A6', shape: 'dot', size: 20 },
  Account: { bg: '#7CC4FF', border: '#2F6DB5', highlight: '#CDE8FF', shape: 'square', size: 16 },
  Phone: { bg: '#34D399', border: '#167D69', highlight: '#9AF7E2', shape: 'triangle', size: 14 },
  Transaction: { bg: '#8D87B3', border: '#5E5986', highlight: '#A59FC4', shape: 'dot', size: 8 },
  Case: { bg: '#E6EDF5', border: '#A59FC4', highlight: '#FFFFFF', shape: 'diamond', size: 26 },
  Location: { bg: '#A78BFA', border: '#7A5CE0', highlight: '#C7B4FF', shape: 'diamond', size: 15 },
  Organization: { bg: '#C9C3E8', border: '#8D87B3', highlight: '#E3DFF5', shape: 'hexagon', size: 17 },
  Document: { bg: '#4A5B7C', border: '#1F2D40', highlight: '#6B7DA0', shape: 'box', size: 12 },
  Evidence: { bg: '#697589', border: '#425064', highlight: '#A7B5C7', shape: 'box', size: 12 },
};

const EDGE_STYLES = {
  TRANSACTED_WITH: { color: '#F5B544', width: 1.8, dashes: false, arrow: true },
  SENT_FROM: { color: '#C88E1F', width: 1, dashes: false, arrow: true },
  SENT_TO: { color: '#C88E1F', width: 1, dashes: false, arrow: true },
  OWNS_ACCOUNT: { color: '#7CC4FF', width: 2.2, dashes: false, arrow: true },
  COMMUNICATED_WITH: { color: '#34D399', width: 2, dashes: [5, 4], arrow: false },
  INVOLVED_IN_CASE: { color: '#C9C3E8', width: 1.6, dashes: [4, 4], arrow: true },
  LOCATED_AT: { color: '#A78BFA', width: 1.2, dashes: false, arrow: true },
  MENTIONED_IN: { color: '#3A4D72', width: 0.8, dashes: [2, 3], arrow: false },
  FILED_UNDER: { color: '#3A4D72', width: 0.8, dashes: [2, 3], arrow: false }
};

const FULL_VIEW_TYPES = new Set(['Case', 'Document', 'Evidence', 'Transaction']);

function defaultNodeTypes(mode) {
  return Object.fromEntries(Object.keys(NODE_THEMES).map(type => [type, mode === 'full' || !FULL_VIEW_TYPES.has(type)]));
}

export default function GraphView({ graph, analysis, onSelect, darkMode = false, height = '560px', focusRequest }) {
  const containerRef = useRef(null);
  const networkRef = useRef(null);
  const nodesDataSetRef = useRef(null);
  const edgesDataSetRef = useRef(null);
  const fitAfterSettling = useRef(false);

  // View & Filter States
  const [viewMode, setViewMode] = useState('clean'); // 'clean' (Entities & Flow) vs 'full' (All Nodes)
  const [layoutMode, setLayoutMode] = useState('forceAtlas2'); // 'forceAtlas2', 'hierarchical', 'barnesHut'
  const [physicsActive, setPhysicsActive] = useState(true);
  const [colorMode, setColorMode] = useState('entities');
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const states = useMemo(() => findingStates(analysis?.leads), [analysis?.leads]);
  const [searchQuery, setSearchQuery] = useState('');
  const [minDegree, setMinDegree] = useState(0); // 0 = show all, 1 = hide isolated, 2+ = show hubs

  // Available node types with counts in current graph
  const typeCounts = useMemo(() => {
    if (!graph || !graph.nodes) return {};
    const counts = {};
    graph.nodes.forEach(n => {
      counts[n.type] = (counts[n.type] || 0) + 1;
    });
    return counts;
  }, [graph]);

  const [enabledTypes, setEnabledTypes] = useState(() => defaultNodeTypes('clean'));

  const switchView = mode => {
    if (mode === viewMode) return;
    setViewMode(mode);
    setEnabledTypes(defaultNodeTypes(mode));
  };

  const toggleType = type => {
    setEnabledTypes(prev => ({ ...prev, [type]: !prev[type] }));
  };

  // Calculate degrees to support degree filtering
  const degreeMap = useMemo(() => {
    if (!graph?.nodes || !graph.edges) return {};
    const visible = new Set(graph.nodes.filter(n => enabledTypes[n.type]).map(n => n.id));
    const neighbors = new Map([...visible].map(id => [id, new Set()]));
    graph.edges.forEach(e => {
      if (e.source === e.target || !visible.has(e.source) || !visible.has(e.target)) return;
      neighbors.get(e.source).add(e.target);
      neighbors.get(e.target).add(e.source);
    });
    return Object.fromEntries([...neighbors].map(([id, linked]) => [id, linked.size]));
  }, [graph, enabledTypes]);

  // The view presets set the starting filters. Chips control which types are shown.
  const filteredData = useMemo(() => {
    if (!graph || !graph.nodes || !graph.edges) return { nodes: [], edges: [] };

    const candidateNodes = graph.nodes.filter(n => {
      if (!enabledTypes[n.type]) return false;
      const deg = degreeMap[n.id] || 0;
      if (minDegree > 0 && deg < minDegree && n.type !== 'Person' && n.type !== 'Case') return false;
      return true;
    });

    const candidateNodeIds = new Set(candidateNodes.map(n => n.id));

    const candidateEdges = graph.edges.filter(e => candidateNodeIds.has(e.source) && candidateNodeIds.has(e.target));

    // Formatting Vis nodes
    const visNodes = candidateNodes.map(n => {
      const base = NODE_THEMES[n.type] || { bg: '#8D87B3', border: '#5E5986', shape: 'dot', size: 10 };
      // Case nodes are white on the dark canvas; on the light canvas they switch to navy to stay visible.
      const theme = !darkMode && n.type === 'Case' ? { ...base, bg: '#070B12', border: '#070B12', highlight: '#1F2D40' } : base;
      const mark = findingMark[states.get(n.id)];
      const isPerson = n.type === 'Person';
      const isCase = n.type === 'Case';

      let labelText = n.label || n.id;
      if (labelText.length > 24) labelText = labelText.slice(0, 22) + '…';

      return {
        id: n.id,
        label: labelText,
        title: [n.type, n.label || n.id, mark?.label].filter(Boolean).join(' · '),
        shape: theme.shape,
        size: theme.size,
        color: {
          background: colorMode === 'review' ? mark?.color || (darkMode ? '#7385a1' : '#9caec8') : theme.bg,
          border: mark?.color || theme.border,
          highlight: {
            background: theme.highlight,
            border: '#ffffff'
          }
        },
        borderWidth: mark ? 3.5 : 1.5,
        font: {
          size: isPerson || isCase ? 14 : 12,
          bold: isPerson || isCase,
          color: darkMode ? '#f8fafc' : '#0f172a',
          background: darkMode ? 'rgba(15, 23, 42, 0.75)' : 'rgba(255, 255, 255, 0.85)',
          strokeWidth: 0
        },
        shadow: isPerson ? { enabled: true, color: 'rgba(245,158,11,0.3)', size: 8 } : false,
        raw: n
      };
    });

    // Formatting Vis edges
    const visEdges = candidateEdges.map(e => {
      const style = EDGE_STYLES[e.type] || { color: '#94a3b8', width: 1, dashes: false, arrow: false };
      let edgeTitle = e.type;
      if (e.attrs && e.attrs.amount_paid) {
        edgeTitle += `: ${e.attrs.payment_currency || ''} ${Number(e.attrs.amount_paid).toLocaleString()}`;
      }

      return {
        id: e.id,
        from: e.source,
        to: e.target,
        title: edgeTitle,
        color: {
          color: style.color,
          highlight: '#38bdf8',
          hover: '#38bdf8',
          opacity: 0.85
        },
        width: style.width,
        dashes: style.dashes,
        arrows: style.arrow ? { to: { enabled: true, scaleFactor: 0.6 } } : undefined,
        smooth: {
          enabled: true,
          type: 'curvedCW',
          roundness: 0.18
        }
      };
    });

    return { nodes: visNodes, edges: visEdges };
  }, [graph, enabledTypes, minDegree, darkMode, degreeMap, colorMode, states]);

  // Initialize and update Vis Network
  useEffect(() => {
    if (!containerRef.current) return;

    const nodesDataSet = new DataSet();
    const edgesDataSet = new DataSet();
    nodesDataSetRef.current = nodesDataSet;
    edgesDataSetRef.current = edgesDataSet;

    let layoutConfig = {};
    let physicsConfig = {};

    if (layoutMode === 'hierarchical') {
      layoutConfig = {
        hierarchical: {
          enabled: true,
          direction: 'LR',
          sortMethod: 'directed',
          levelSeparation: 190,
          nodeSpacing: 110,
          treeSpacing: 160
        }
      };
      physicsConfig = { enabled: false };
    } else if (layoutMode === 'barnesHut') {
      layoutConfig = { hierarchical: false };
      physicsConfig = {
        solver: 'barnesHut',
        barnesHut: {
          gravitationalConstant: -18000,
          centralGravity: 0.03,
          springLength: 150,
          springConstant: 0.04,
          damping: 0.4,
          avoidOverlap: 0.75
        },
        stabilization: { iterations: 120 }
      };
    } else {
      // Default: forceAtlas2Based
      layoutConfig = { hierarchical: false };
      physicsConfig = {
        solver: 'forceAtlas2Based',
        forceAtlas2Based: {
          gravitationalConstant: -130,
          centralGravity: 0.007,
          springLength: 140,
          springConstant: 0.05,
          damping: 0.45,
          avoidOverlap: 0.85
        },
        stabilization: { iterations: 140, updateInterval: 25 }
      };
    }

    const options = {
      interaction: {
        hover: true,
        tooltipDelay: 150,
        zoomView: true,
        dragView: true,
        selectConnectedEdges: true,
        navigationButtons: true,
        keyboard: true
      },
      layout: { randomSeed: 42, ...layoutConfig },
      physics: physicsConfig
    };

    const network = new Network(containerRef.current, { nodes: nodesDataSet, edges: edgesDataSet }, options);
    networkRef.current = network;
    network.on('stabilized', () => {
      if (!fitAfterSettling.current) return;
      fitAfterSettling.current = false;
      network.fit({ animation: reducedMotion ? false : { duration: 350, easingFunction: 'easeInOutQuad' } });
    });

    // Node Click & Selection Handling with Spotlight effect
    network.on('click', params => {
      if (params.nodes.length > 0) {
        const clickedId = params.nodes[0];
        const rawNode = nodesDataSet.get(clickedId)?.raw;
        if (rawNode) onSelectRef.current?.(rawNode);

        // Spotlight: highlight 1-hop connected neighbors, dim distant nodes
        const connectedNodeIds = new Set(network.getConnectedNodes(clickedId));
        connectedNodeIds.add(clickedId);

        const updateNodes = [];
        nodesDataSet.forEach(node => {
          if (connectedNodeIds.has(node.id)) {
            updateNodes.push({ id: node.id, opacity: 1 });
          } else {
            updateNodes.push({ id: node.id, opacity: 0.15 });
          }
        });
        nodesDataSet.update(updateNodes);
      } else {
        // Reset spotlight on background click
        const resetNodes = [];
        nodesDataSet.forEach(node => {
          resetNodes.push({ id: node.id, opacity: 1 });
        });
        nodesDataSet.update(resetNodes);
      }
    });

    return () => {
      fitAfterSettling.current = false;
      networkRef.current = null;
      network.destroy();
    };
  }, [layoutMode, reducedMotion]);

  useEffect(() => {
    const nodes = nodesDataSetRef.current;
    const edges = edgesDataSetRef.current;
    if (!networkRef.current) return;
    const nodeIds = new Set(filteredData.nodes.map(n => n.id));
    const edgeIds = new Set(filteredData.edges.map(e => e.id));
    const removedNodes = nodes.getIds().filter(id => !nodeIds.has(id));
    const removedEdges = edges.getIds().filter(id => !edgeIds.has(id));
    const changedNodes = nodes.length !== nodeIds.size || removedNodes.length > 0;
    const settling = physicsActive && layoutMode !== 'hierarchical';
    fitAfterSettling.current = settling && (fitAfterSettling.current || changedNodes);
    edges.remove(removedEdges);
    nodes.remove(removedNodes);
    nodes.update(filteredData.nodes);
    edges.update(filteredData.edges);
    if (changedNodes && !settling && nodeIds.size) networkRef.current.fit({ animation: false });
  }, [filteredData, layoutMode, reducedMotion, physicsActive]);

  useEffect(() => {
    networkRef.current?.setOptions({ physics: { enabled: physicsActive && layoutMode !== 'hierarchical' } });
  }, [physicsActive, layoutMode, reducedMotion]);

  useEffect(() => {
    if (!focusRequest) return;
    const node = graph?.nodes.find(item => item.id === focusRequest.id);
    if (!node) return;
    setEnabledTypes(current => current[node.type] ? current : { ...current, [node.type]: true });
    setMinDegree(0);
  }, [focusRequest, graph]);

  useEffect(() => {
    const network = networkRef.current;
    if (!focusRequest || !network || !nodesDataSetRef.current.get(focusRequest.id)) return;
    fitAfterSettling.current = false;
    network.selectNodes([focusRequest.id]);
    network.focus(focusRequest.id, { scale: 1.25, animation: false });
  }, [focusRequest, filteredData, layoutMode]);

  // Search & Focus function
  const handleSearch = e => {
    e.preventDefault();
    if (!searchQuery.trim() || !networkRef.current) return;
    const q = searchQuery.toLowerCase().trim();
    const match = filteredData.nodes.find(
      n => n.id.toLowerCase().includes(q) || n.raw.label?.toLowerCase().includes(q)
    );
    if (match) {
      networkRef.current.focus(match.id, {
        scale: 1.25,
        animation: reducedMotion ? false : { duration: 450, easingFunction: 'easeInOutQuad' }
      });
      networkRef.current.selectNodes([match.id]);
      onSelect?.(match.raw);
    }
  };

  // Fit View / Center
  const handleFitView = () => {
    if (networkRef.current) {
      networkRef.current.fit({ animation: reducedMotion ? false : { duration: 350, easingFunction: 'easeInOutQuad' } });
    }
  };

  // Toggle Physics Play/Pause
  const togglePhysics = () => {
    setPhysicsActive(!physicsActive);
  };

  return (
    <div className="graph-view-wrapper">
      {/* Top Toolbar */}
      <div className="graph-view-toolbar">
        <div className="graph-toolbar-row">
          {/* View Mode Switcher */}
          <div className="segmented-control" role="group" aria-label="Graph View Mode">
            <button
              className={`segmented-btn ${viewMode === 'clean' ? 'active' : ''}`}
              aria-pressed={viewMode === 'clean'}
              onClick={() => switchView('clean')}
              title="Start with key entities and direct flows"
            >
              Key Entities & Flows
            </button>
            <button
              className={`segmented-btn ${viewMode === 'full' ? 'active' : ''}`}
              aria-pressed={viewMode === 'full'}
              onClick={() => switchView('full')}
              title="Start with all entity, transaction and source nodes"
            >
              Full Forensic Topology
            </button>
          </div>

          {/* Layout Selector */}
          <select
            className="graph-select"
            aria-label="Graph layout"
            value={layoutMode}
            onChange={e => setLayoutMode(e.target.value)}
            title="Graph Physics & Layout Algorithm"
          >
            <option value="forceAtlas2">Clustered (ForceAtlas2)</option>
            <option value="hierarchical">Flow Hierarchy (Tree L→R)</option>
            <option value="barnesHut">Organic Spread (Barnes-Hut)</option>
          </select>
          <select className="graph-select" aria-label="Node colours" value={colorMode} onChange={event => setColorMode(event.target.value)}>
            <option value="entities">Colour by entity</option>
            <option value="review">Colour by review status</option>
          </select>
        </div>

        <div className="graph-toolbar-row">
          {/* Quick Node Search */}
          <form onSubmit={handleSearch} className="graph-search-form">
            <input
              type="text"
              aria-label="Find entity"
              placeholder="Find entity…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="graph-search-input"
            />
            <button type="submit" className="graph-icon-btn" title="Focus entity">
              Search
            </button>
          </form>

          {/* Physics Play / Pause */}
          <button
            onClick={togglePhysics}
            disabled={layoutMode === 'hierarchical'}
            className={`graph-icon-btn ${!physicsActive ? 'paused' : ''}`}
            title={physicsActive ? 'Freeze physics positions' : 'Resume layout physics'}
          >
            {physicsActive ? 'Freeze' : 'Relax'}
          </button>

          {/* Fit View */}
          <button onClick={handleFitView} className="graph-icon-btn" title="Zoom to fit all nodes">
            Fit view
          </button>
          <span className="graph-node-count" role="status">
            Showing {filteredData.nodes.length} of {graph?.nodes?.length ?? 0} nodes
          </span>
        </div>
      </div>

      {/* Filter Chips Bar */}
      <div className="graph-filter-bar">
        <span className="filter-label">Filter Entities:</span>
        {Object.entries(NODE_THEMES).map(([type, theme]) => {
          const count = typeCounts[type] || 0;
          if (count === 0) return null;
          const isEnabled = !!enabledTypes[type];
          return (
            <button
              key={type}
              onClick={() => toggleType(type)}
              aria-pressed={isEnabled}
              className="type-pill"
              style={{ '--type-border': theme.border }}
            >
              <span className="type-dot" style={{ backgroundColor: theme.bg }} />
              <span className="type-name">{type}</span>
              <span className="type-badge">{count}</span>
            </button>
          );
        })}

        {/* Degree filter slider */}
        <div className="degree-filter">
          <label title="Filter out peripheral accounts with few connections">
            Min Connections: <strong>{minDegree}+</strong>
          </label>
          <input
            type="range"
            aria-label="Minimum connections"
            min="0"
            max="4"
            step="1"
            value={minDegree}
            onChange={e => setMinDegree(Number(e.target.value))}
            className="degree-slider"
          />
        </div>
      </div>

      {/* Vis Canvas Container */}
      <div
        ref={containerRef}
        className="graph-canvas-container"
        style={{ height }}
        aria-label="Interactive forensic network canvas"
      />

      {/* Footer Legend */}
      <div className="graph-footer-legend">
        <div className="legend-items">
          <span><i style={{ background: '#F5B544' }} /> Transacted With / Fund Flow</span>
          <span><i style={{ background: '#7CC4FF' }} /> Owns Account</span>
          <span><i style={{ background: '#34D399', borderStyle: 'dashed' }} /> Calls</span>
          {Object.values(findingMark).map(mark => <span key={mark.label}><i style={{ background: mark.color }} /> {mark.label}</span>)}
        </div>
        <div className="legend-tip">
          Click any node to spotlight its direct network · Click background to reset
        </div>
      </div>
    </div>
  );
}

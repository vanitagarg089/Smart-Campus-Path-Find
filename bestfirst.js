'use strict';

/**
 * Greedy Best-First Search
 * Uses only heuristic h(n) = Euclidean distance to goal.
 * Greedy — fast but not guaranteed optimal.
 */
function bestFirstSolve(graphData, startId, endId) {
  startId = parseInt(startId);
  endId   = parseInt(endId);
  const { nodes, adjacency } = graphData;

  const h       = id => euclidean(nodes[id], nodes[endId]);
  const visited = [];
  const parent  = { [startId]: null };
  const seen    = new Set();
  // open list: [{id, h}] — sorted by h ascending
  const open    = [{ id: startId, h: h(startId) }];

  while (open.length) {
    open.sort((a, b) => a.h - b.h);
    const { id: cur } = open.shift();

    if (seen.has(cur)) continue;
    seen.add(cur);
    visited.push(cur);
    if (cur === endId) break;

    for (const { id } of (adjacency[cur] || [])) {
      if (!seen.has(id)) {
        if (parent[id] === undefined) parent[id] = cur;
        open.push({ id, h: h(id) });
      }
    }
  }

  const path = reconstructPath(parent, startId, endId);
  return {
    visited,
    path,
    cost:  computePathCost(path, adjacency),
    found: path.length > 0
  };
}

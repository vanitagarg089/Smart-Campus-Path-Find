'use strict';

/**
 * DFS – Depth-First Search
 * Explores as deep as possible before backtracking. Uses a stack.
 * Does NOT guarantee shortest path.
 */
function dfsSolve(graphData, startId, endId) {
  startId = parseInt(startId);
  endId   = parseInt(endId);
  const { adjacency } = graphData;

  const visited = [];
  const parent  = { [startId]: null };
  const seen    = new Set();
  const stack   = [startId];

  while (stack.length) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    visited.push(cur);
    if (cur === endId) break;

    const neighbours = adjacency[cur] || [];
    // push reversed so natural order is explored first
    for (let i = neighbours.length - 1; i >= 0; i--) {
      const { id } = neighbours[i];
      if (!seen.has(id)) {
        if (parent[id] === undefined) parent[id] = cur;
        stack.push(id);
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

'use strict';

/**
 * BFS – Breadth-First Search
 * Explores layer by layer using a queue.
 * Guarantees shortest path by hop count (not weight).
 */
function bfsSolve(graphData, startId, endId) {
  startId = parseInt(startId);
  endId   = parseInt(endId);
  const { adjacency } = graphData;

  const visited = [];
  const parent  = { [startId]: null };
  const seen    = new Set([startId]);
  const queue   = [startId];

  while (queue.length) {
    const cur = queue.shift();
    visited.push(cur);
    if (cur === endId) break;

    for (const { id } of (adjacency[cur] || [])) {
      if (!seen.has(id)) {
        seen.add(id);
        parent[id] = cur;
        queue.push(id);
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

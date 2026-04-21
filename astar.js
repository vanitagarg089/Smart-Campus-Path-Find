'use strict';

/**
 * A* Search
 * Combines actual cost g(n) + heuristic h(n) = f(n).
 * h(n) = Euclidean distance to goal (admissible → optimal).
 * Best algorithm for weighted shortest-path with spatial data.
 */
function astarSolve(graphData, startId, endId) {
  startId = parseInt(startId);
  endId   = parseInt(endId);
  const { nodes, adjacency } = graphData;

  const h       = id => euclidean(nodes[id], nodes[endId]);
  const visited = [];
  const parent  = { [startId]: null };
  const g       = { [startId]: 0 };
  const seen    = new Set();
  // open list: [{id, f}] — sorted by f ascending
  const open    = [{ id: startId, f: h(startId) }];

  while (open.length) {
    open.sort((a, b) => a.f - b.f);
    const { id: cur } = open.shift();

    if (seen.has(cur)) continue;
    seen.add(cur);
    visited.push(cur);
    if (cur === endId) break;

    for (const { id, weight } of (adjacency[cur] || [])) {
      if (seen.has(id)) continue;
      const ng = g[cur] + weight;
      if (g[id] === undefined || ng < g[id]) {
        g[id]      = ng;
        parent[id] = cur;
        open.push({ id, f: ng + h(id) });
      }
    }
  }

  const path = reconstructPath(parent, startId, endId);
  return {
    visited,
    path,
    cost:  path.length > 0 ? (g[endId] ?? 0) : Infinity,
    found: path.length > 0
  };
}

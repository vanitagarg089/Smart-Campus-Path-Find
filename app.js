'use strict';

/* ── Algorithm registry ───────────────────────────────────────────────────── */
const ALGOS = {
  bfs:       { fn: bfsSolve,       name: 'BFS',        full: 'Breadth-First Search',    color: '#3b82f6', desc: 'Explores layer by layer using a queue. Guarantees fewest hops, not lowest weight cost.' },
  dfs:       { fn: dfsSolve,       name: 'DFS',        full: 'Depth-First Search',       color: '#a855f7', desc: 'Dives deep before backtracking. Fast but does not guarantee the shortest or cheapest path.' },
  bestfirst: { fn: bestFirstSolve, name: 'Best First', full: 'Greedy Best-First',        color: '#f59e0b', desc: 'Uses only h(n) = Euclidean distance to goal. Greedy — quick but suboptimal on weighted graphs.' },
  astar:     { fn: astarSolve,     name: 'A* Search',  full: 'A* Search',                color: '#22c55e', desc: 'Combines g(n) (actual cost) + h(n) (heuristic). Optimal & complete — the gold standard.' }
};

/* ── State ────────────────────────────────────────────────────────────────── */
let graph;
let isAnimating = false;
let animAborted = false;

/* ── DOM helpers ──────────────────────────────────────────────────────────── */
const $ = id => document.getElementById(id);

function populateSelect(selId, nodes, placeholder = 'Select building…') {
  const sel  = $(selId);
  const prev = sel.value;
  sel.innerHTML = `<option value="">${placeholder}</option>`;
  // Limit dropdown items for huge graphs
  const limit = nodes.length > 5000 ? 200 : nodes.length;
  nodes.slice(0, limit).forEach(id => {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = graph.getNodeName(id);
    sel.appendChild(o);
  });
  if (nodes.length > limit) {
    const o = document.createElement('option');
    o.disabled = true;
    o.textContent = `… and ${nodes.length - limit} more (type to search)`;
    sel.appendChild(o);
  }
  if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function refreshDropdowns() {
  const ids = graph.getNodeIds();
  ['fromSelect', 'toSelect', 'startSelect', 'endSelect'].forEach(id => populateSelect(id, ids));
  syncStartEnd();
}

function syncStartEnd() {
  graph.startId = parseInt($('startSelect').value) || null;
  graph.endId   = parseInt($('endSelect').value)   || null;
  graph.draw();
}

/* ── Default 1 — Campus ──────────────────────────────────────────────────── */
function loadDefaultCampus() {
  if (isAnimating) abortAnimation();
  graph.reset();

  const W = graph.canvas.width  || 720;
  const H = graph.canvas.height || 520;
  const px = 70, py = 70;
  const aw = W - 2 * px, ah = H - 2 * py;

  const buildings = [
    { name: 'Admin Block',       rx: 0.50, ry: 0.08 },
    { name: 'Library',           rx: 0.18, ry: 0.28 },
    { name: 'Engineering Block', rx: 0.82, ry: 0.28 },
    { name: 'MCA Block',         rx: 0.78, ry: 0.62 },
    { name: 'MBA Block',         rx: 0.22, ry: 0.62 },
    { name: 'Cafeteria',         rx: 0.50, ry: 0.45 },
    { name: 'Sports Complex',    rx: 0.12, ry: 0.88 },
    { name: 'Hostel',            rx: 0.88, ry: 0.88 },
  ];

  const ids = buildings.map(b =>
    graph.addNode(b.name, px + b.rx * aw, py + b.ry * ah));

  const edges = [
    [0,1,150],[0,2,180],[0,5,200],
    [1,5,120],[1,4,160],[1,6,220],
    [2,5,130],[2,3,170],
    [3,5,140],[3,7,155],
    [4,5,110],[4,6,175],
    [5,6,210],[5,7,215],
    [6,7,350]
  ];
  edges.forEach(([f, t, w]) => graph.addEdge(ids[f], ids[t], w));

  refreshDropdowns();
  updateStats();
  showToast('Default 1 campus loaded — drag nodes to rearrange!', 'info');
}

/* ── Default 2 — Complex Random Graph ───────────────────────────────────── */
function loadComplexGraph() {
  if (isAnimating) abortAnimation();

  const raw = parseInt($('complexNodeCount').value);
  const n   = Math.max(4, Math.min(40000, isNaN(raw) ? 40 : raw));

  if ($('complexNodeCount').value != n) $('complexNodeCount').value = n;

  graph.reset();

  showToast(`Generating ${n.toLocaleString()} nodes…`, 'info');

  // Defer to let toast render
  setTimeout(() => {
    try {
      _buildComplexGraph(n);
      graph.fitToView();
      refreshDropdowns();
      updateStats();
      showToast(`Generated ${n.toLocaleString()} nodes, ${graph.edges.length.toLocaleString()} paths!`, 'success');
    } catch (e) {
      showToast('Generation failed — try fewer nodes.', 'error');
      console.error(e);
    }
  }, 50);
}

function _buildComplexGraph(n) {
  // ── place nodes on a jittered grid ─────────────────────────────────────
  const worldSize = Math.max(1200, Math.ceil(Math.sqrt(n)) * 75);
  const cols      = Math.ceil(Math.sqrt(n * 1.5));
  const cellW     = worldSize / cols;
  const cellH     = worldSize / Math.ceil(n / cols);

  const positions = new Array(n);
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    positions[i] = {
      x: (c + 0.15 + Math.random() * 0.7) * cellW,
      y: (r + 0.15 + Math.random() * 0.7) * cellH
    };
  }

  // ── bulk-add nodes (skip per-node draw) ─────────────────────────────────
  const ids = new Array(n);
  const nameFn = n <= 300 ? i => `Node ${i + 1}` : i => `${i + 1}`;
  for (let i = 0; i < n; i++) {
    const id = graph.nextId++;
    graph.nodes[id] = { id, name: nameFn(i), x: positions[i].x, y: positions[i].y };
    graph.adj[id]   = [];
    ids[i]          = id;
  }

  // ── build spatial hash grid ─────────────────────────────────────────────
  const gridCell = Math.max(cellW, cellH) * 2.8;
  const grid     = Object.create(null);
  const key      = (x, y) => `${Math.floor(x / gridCell)},${Math.floor(y / gridCell)}`;

  for (let i = 0; i < n; i++) {
    const k = key(positions[i].x, positions[i].y);
    if (!grid[k]) grid[k] = [];
    grid[k].push(i);
  }

  // k neighbours to connect per node (more for small graphs)
  const k = n <= 5   ? n - 1
          : n <= 20  ? 5
          : n <= 100 ? 4
          : n <= 500 ? 3 : 2;

  // Reusable edge-set for dedup (fromId_toId where from < to)
  const edgeSet = new Set();

  for (let i = 0; i < n; i++) {
    const px = positions[i].x, py = positions[i].y;
    const cx = Math.floor(px / gridCell), cy = Math.floor(py / gridCell);

    // Collect candidates from 5×5 cell neighbourhood
    const cands = [];
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const cell = grid[`${cx + dx},${cy + dy}`];
        if (cell) cell.forEach(j => {
          if (j !== i) cands.push({ j, d: Math.hypot(px - positions[j].x, py - positions[j].y) });
        });
      }
    }

    // Sort by distance, take k nearest
    cands.sort((a, b) => a.d - b.d);
    const take = Math.min(k, cands.length);
    for (let ki = 0; ki < take; ki++) {
      const { j, d } = cands[ki];
      const fi = ids[i], ti = ids[j];
      const ek = fi < ti ? `${fi}_${ti}` : `${ti}_${fi}`;
      if (edgeSet.has(ek)) continue;
      edgeSet.add(ek);
      const w = Math.max(1, Math.round(d * (0.65 + Math.random() * 0.7)));
      graph.edges.push({ from: fi, to: ti, weight: w });
      graph.adj[fi].push({ id: ti, weight: w });
      graph.adj[ti].push({ id: fi, weight: w });
    }
  }

  // Add some random long-range links for interesting routing
  const longLinks = Math.min(n * 0.1, 500);
  for (let i = 0; i < longLinks; i++) {
    const ai = Math.floor(Math.random() * n);
    const bi = Math.floor(Math.random() * n);
    if (ai === bi) continue;
    const fi = ids[ai], ti = ids[bi];
    const ek = fi < ti ? `${fi}_${ti}` : `${ti}_${fi}`;
    if (edgeSet.has(ek)) continue;
    edgeSet.add(ek);
    const d = Math.hypot(positions[ai].x - positions[bi].x, positions[ai].y - positions[bi].y);
    const w = Math.max(1, Math.round(d * (0.8 + Math.random() * 0.4)));
    graph.edges.push({ from: fi, to: ti, weight: w });
    graph.adj[fi].push({ id: ti, weight: w });
    graph.adj[ti].push({ id: fi, weight: w });
  }
}

/* ── Node & edge management ──────────────────────────────────────────────── */
function handleAddNode() {
  const inp  = $('nodeNameInput');
  const name = inp.value.trim();
  if (!name) { shake(inp); showToast('Enter a building name.', 'error'); return; }
  graph.addNode(name);
  inp.value = '';
  inp.focus();
  refreshDropdowns();
  updateStats();
  showToast(`Added "${name}"`, 'success');
}

function handleConnect() {
  const from = parseInt($('fromSelect').value);
  const to   = parseInt($('toSelect').value);
  const dist = parseFloat($('distanceInput').value);

  if (!from || !to)       { showToast('Select both buildings.', 'error'); return; }
  if (from === to)        { showToast('Cannot connect a node to itself.', 'error'); return; }
  if (!dist || dist <= 0) { showToast('Enter a valid distance (> 0).', 'error'); return; }

  const ok = graph.addEdge(from, to, dist);
  if (!ok) { showToast('Connection already exists.', 'warn'); return; }
  $('distanceInput').value = '';
  updateStats();
  showToast(`Connected with distance ${dist} m`, 'success');
}

function handleClear() {
  if (isAnimating) abortAnimation();
  graph.reset();
  refreshDropdowns();
  updateStats();
  clearResults();
  showToast('Canvas cleared.', 'info');
}

function handleReset() {
  if (isAnimating) abortAnimation();
  graph.startId = null; graph.endId = null;
  graph.clearVisual();
  $('startSelect').value = '';
  $('endSelect').value   = '';
  syncStartEnd();
  clearResults();
  showToast('Visual state reset.', 'info');
}

/* ── Algorithm execution ─────────────────────────────────────────────────── */
function handleRun() {
  if (isAnimating) return;

  const startId = parseInt($('startSelect').value);
  const endId   = parseInt($('endSelect').value);
  const algoKey = $('algorithmSelect').value;

  if (!startId || !endId)    { showToast('Select Start and Destination buildings.', 'error'); return; }
  if (startId === endId)     { showToast('Start and destination must be different.', 'error'); return; }
  if (graph.nodeCount() < 2) { showToast('Need at least 2 buildings.', 'error'); return; }

  graph.startId = startId;
  graph.endId   = endId;
  graph.clearVisual();

  const algo   = ALGOS[algoKey];
  const result = algo.fn(graph.getGraphData(), startId, endId);
  runAnimation(result, algo);
}

/* ── Animation engine ────────────────────────────────────────────────────── */
function abortAnimation() {
  animAborted = true;
  isAnimating = false;
  setRunBtn(false);
}

function sleep(ms) {
  return new Promise(res => {
    if (animAborted) res();
    else setTimeout(res, ms);
  });
}

async function runAnimation(result, algo) {
  isAnimating = true;
  animAborted = false;
  setRunBtn(true);

  const { visited, path, cost, found } = result;
  const speed = parseInt($('speedRange').value) || 300;
  const nc    = graph.nodeCount();

  // Adaptive batching — large graphs update multiple nodes per frame
  const batch = nc > 10000 ? Math.ceil(nc / 200)
              : nc > 2000  ? Math.ceil(nc / 150)
              : nc > 500   ? Math.ceil(nc / 100)
              : 1;

  const delay = nc > 2000  ? Math.max(16, speed / 8)
              : nc > 500   ? Math.max(30, speed / 3)
              : speed;

  showRunningPanel(algo, visited.length);

  for (let i = 0; i < visited.length; i += batch) {
    if (animAborted) break;
    await sleep(delay);
    graph.setVisualState({ visited: visited.slice(0, i + batch), path: [] });
  }

  if (animAborted) { isAnimating = false; setRunBtn(false); return; }

  await sleep(delay * 1.5);

  if (found) {
    for (let i = 0; i < path.length; i++) {
      if (animAborted) break;
      await sleep(delay * 0.75);
      graph.setVisualState({ visited, path: path.slice(0, i + 1) });
    }
  }

  if (animAborted) { isAnimating = false; setRunBtn(false); return; }

  isAnimating = false;
  setRunBtn(false);
  showResultsPanel(result, algo);
}

function setRunBtn(running) {
  const btn = $('runBtn');
  btn.disabled    = running;
  btn.textContent = running ? 'Running…' : '▶ Run Algorithm';
}

/* ── Results panel ───────────────────────────────────────────────────────── */
function showRunningPanel(algo, nodeCount) {
  $('resultsContent').innerHTML = `
    <div class="res-running">
      <div class="spinner"></div>
      <div>
        <div class="res-run-title">Running ${algo.full}</div>
        <div class="res-run-sub">Exploring ${nodeCount.toLocaleString()} node${nodeCount !== 1 ? 's' : ''}…</div>
      </div>
    </div>`;
}

function showResultsPanel(result, algo) {
  const { visited, path, cost, found } = result;
  const panel = $('resultsContent');

  if (!found) {
    panel.innerHTML = `
      <div class="res-status error">
        <span class="res-icon">✗</span>
        <div>
          <strong>No path found</strong>
          <div class="res-sub">The buildings may not be connected.</div>
        </div>
      </div>`;
    return;
  }

  const nc         = graph.nodeCount();
  const pathNames  = nc <= 500 ? path.map(id => graph.getNodeName(id)) : path.map(id => `#${id}`);
  const visitNames = nc <= 200 ? visited.map(id => graph.getNodeName(id)) : null;

  panel.innerHTML = `
    <div class="res-status success">
      <span class="res-icon">✓</span>
      <div>
        <strong>${algo.full}</strong>
        <div class="res-sub">Path found successfully</div>
      </div>
    </div>

    <div class="res-grid">
      <div class="res-metric">
        <div class="res-metric-val">${cost}m</div>
        <div class="res-metric-key">Total Distance</div>
      </div>
      <div class="res-metric">
        <div class="res-metric-val">${path.length}</div>
        <div class="res-metric-key">Path Nodes</div>
      </div>
      <div class="res-metric">
        <div class="res-metric-val">${visited.length.toLocaleString()}</div>
        <div class="res-metric-key">Nodes Visited</div>
      </div>
    </div>

    <div class="res-section">
      <div class="res-label">Optimal Path</div>
      <div class="path-chain">
        ${pathNames.map((n, i) => `
          <span class="path-chip ${i === 0 ? 'start-chip' : i === pathNames.length - 1 ? 'end-chip' : ''}">
            ${i === 0 ? '🟦' : i === pathNames.length - 1 ? '🟥' : '🟩'} ${n}
          </span>
          ${i < pathNames.length - 1 ? '<span class="path-sep">→</span>' : ''}
        `).join('')}
      </div>
    </div>

    ${visitNames ? `
    <div class="res-section">
      <div class="res-label">Traversal Order</div>
      <div class="trav-list">
        ${visitNames.map((n, i) => `
          <div class="trav-item">
            <span class="trav-num">${i + 1}</span>
            <span class="trav-name">${n}</span>
          </div>
        `).join('')}
      </div>
    </div>` : `
    <div class="res-section">
      <div class="res-label">Traversal</div>
      <div class="res-sub" style="padding:8px 0;color:#64748b">${visited.length.toLocaleString()} nodes explored (too many to list)</div>
    </div>`}
  `;
}

function clearResults() {
  $('resultsContent').innerHTML = `
    <div class="res-empty">
      <div class="res-empty-icon">⬡</div>
      <p>Select start &amp; end, then<br>hit <strong>Run Algorithm</strong></p>
    </div>`;
}

/* ── Algorithm info card ─────────────────────────────────────────────────── */
function updateAlgoInfo() {
  const key  = $('algorithmSelect').value;
  const algo = ALGOS[key];
  const info = $('algoInfo');
  info.textContent       = algo.desc;
  info.style.borderColor = algo.color;
  info.style.background  = algo.color + '12';
  info.style.color       = '#334155';
}

/* ── Stats ───────────────────────────────────────────────────────────────── */
function updateStats() {
  $('statsNodes').textContent = graph.nodeCount().toLocaleString();
  $('statsEdges').textContent = graph.edges.length.toLocaleString();
}

/* ── Toast ───────────────────────────────────────────────────────────────── */
let toastTimer;
function showToast(msg, type = 'info') {
  clearTimeout(toastTimer);
  const t = $('toast');
  t.textContent = msg;
  t.className   = `toast toast-${type} show`;
  toastTimer    = setTimeout(() => { t.className = 'toast'; }, 3200);
}

/* ── Shake ───────────────────────────────────────────────────────────────── */
function shake(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 420);
}

/* ── Init ────────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  graph = new Graph($('graphCanvas'));

  /* graph controls */
  $('addNodeBtn').addEventListener('click',      handleAddNode);
  $('nodeNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') handleAddNode(); });
  $('connectBtn').addEventListener('click',      handleConnect);
  $('runBtn').addEventListener('click',          handleRun);
  $('resetVisualBtn').addEventListener('click',  handleReset);
  $('clearCanvasBtn').addEventListener('click',  handleClear);

  /* presets */
  $('loadDefaultBtn').addEventListener('click',  loadDefaultCampus);
  $('loadComplexBtn').addEventListener('click',  loadComplexGraph);

  /* clamp node count input */
  $('complexNodeCount').addEventListener('change', () => {
    const v = parseInt($('complexNodeCount').value);
    if (isNaN(v) || v < 4)     $('complexNodeCount').value = 4;
    if (v > 40000)             $('complexNodeCount').value = 40000;
  });

  /* zoom controls */
  $('zoomInBtn').addEventListener('click',  () => graph.zoomBy(1.3));
  $('zoomOutBtn').addEventListener('click', () => graph.zoomBy(0.77));
  $('zoomFitBtn').addEventListener('click', () => graph.fitToView());

  /* algorithm */
  $('algorithmSelect').addEventListener('change', updateAlgoInfo);
  $('startSelect').addEventListener('change',     syncStartEnd);
  $('endSelect').addEventListener('change',       syncStartEnd);

  /* speed label */
  const sr = $('speedRange'), sl = $('speedLabel');
  sr.addEventListener('input', () => {
    const v = parseInt(sr.value);
    sl.textContent = v <= 150 ? 'Fast' : v <= 350 ? 'Normal' : 'Slow';
  });

  updateAlgoInfo();
  clearResults();
  loadDefaultCampus();
});

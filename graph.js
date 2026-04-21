'use strict';

/* ── Shared utilities ─────────────────────────────────────────────────────── */

function reconstructPath(parent, startId, endId) {
  if (!(endId in parent)) return [];
  const path = [], seen = new Set();
  let cur = endId;
  while (cur !== null && cur !== undefined) {
    if (seen.has(cur)) return [];
    seen.add(cur);
    path.unshift(cur);
    cur = parent[cur];
  }
  return path[0] === startId ? path : [];
}

function computePathCost(path, adjacency) {
  let cost = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const edge = (adjacency[path[i]] || []).find(e => e.id === path[i + 1]);
    cost += edge ? edge.weight : 0;
  }
  return cost;
}

function euclidean(a, b) {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
}

/* ── Graph class ──────────────────────────────────────────────────────────── */

class Graph {
  constructor(canvasEl) {
    this.canvas  = canvasEl;
    this.ctx     = canvasEl.getContext('2d');
    this.nodes   = {};
    this.edges   = [];
    this.adj     = {};
    this.nextId  = 1;

    // Visual state
    this.startId     = null;
    this.endId       = null;
    this.visitedAnim = [];
    this.pathAnim    = [];

    // Drag state
    this.dragging   = null;
    this.dragOffset = { x: 0, y: 0 };

    // Viewport  (screen = world * scale + pan)
    this.scale = 1;
    this.panX  = 0;
    this.panY  = 0;
    this._panActive = false;
    this._panOrigin = null;
    this._panStart  = null;

    // Visual effects
    this.ripples     = [];
    this.pathDashOff = 0;

    this._setupResize();
    this._setupInteraction();
    this._setupZoom();
    this._startLoop();
  }

  /* ── viewport ──────────────────────────────────────────────────────────── */

  worldToScreen(wx, wy) {
    return { x: wx * this.scale + this.panX, y: wy * this.scale + this.panY };
  }

  screenToWorld(sx, sy) {
    return { x: (sx - this.panX) / this.scale, y: (sy - this.panY) / this.scale };
  }

  fitToView(padding = 60) {
    const ns = Object.values(this.nodes);
    if (!ns.length) return;
    const xs = ns.map(n => n.x), ys = ns.map(n => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const W = this.canvas.width || 720, H = this.canvas.height || 520;
    const ww = (maxX - minX) || 1, wh = (maxY - minY) || 1;
    this.scale = Math.min((W - 2 * padding) / ww, (H - 2 * padding) / wh, 2);
    this.panX  = (W - ww * this.scale) / 2 - minX * this.scale;
    this.panY  = (H - wh * this.scale) / 2 - minY * this.scale;
    this.draw();
  }

  zoomBy(factor, cx, cy) {
    const W = this.canvas.width / 2, H = this.canvas.height / 2;
    const mx = cx ?? W, my = cy ?? H;
    this.panX  = mx - (mx - this.panX) * factor;
    this.panY  = my - (my - this.panY) * factor;
    this.scale = Math.max(0.01, Math.min(40, this.scale * factor));
    this.draw();
  }

  /* ── setup ─────────────────────────────────────────────────────────────── */

  _setupResize() {
    const sync = () => {
      const p = this.canvas.parentElement;
      if (!p) return;
      this.canvas.width  = p.clientWidth;
      this.canvas.height = p.clientHeight;
      this.draw();
    };
    new ResizeObserver(sync).observe(this.canvas.parentElement);
    setTimeout(sync, 0);
  }

  _setupZoom() {
    const c = this.canvas;
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      this.zoomBy(e.deltaY < 0 ? 1.12 : 0.88, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }

  _setupInteraction() {
    const c = this.canvas;
    const getPos = e => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    c.addEventListener('mousedown', e => {
      const p  = getPos(e);
      const id = this._hitTest(p.x, p.y);
      if (id !== null) {
        this.dragging = id;
        const w = this.screenToWorld(p.x, p.y);
        this.dragOffset = { x: this.nodes[id].x - w.x, y: this.nodes[id].y - w.y };
        c.style.cursor = 'grabbing';
      } else {
        this._panActive = true;
        this._panOrigin = { x: e.clientX, y: e.clientY };
        this._panStart  = { x: this.panX,  y: this.panY };
        c.style.cursor  = 'move';
      }
    });

    c.addEventListener('mousemove', e => {
      const p = getPos(e);
      if (this.dragging !== null) {
        const w = this.screenToWorld(p.x, p.y);
        this.nodes[this.dragging].x = w.x + this.dragOffset.x;
        this.nodes[this.dragging].y = w.y + this.dragOffset.y;
        this.draw();
      } else if (this._panActive) {
        this.panX = this._panStart.x + (e.clientX - this._panOrigin.x);
        this.panY = this._panStart.y + (e.clientY - this._panOrigin.y);
        this.draw();
        c.style.cursor = 'move';
      } else {
        c.style.cursor = this._hitTest(p.x, p.y) !== null ? 'grab' : 'crosshair';
      }
    });

    c.addEventListener('mouseup',    () => { this.dragging = null; this._panActive = false; c.style.cursor = 'crosshair'; });
    c.addEventListener('mouseleave', () => { this.dragging = null; this._panActive = false; });

    /* touch with pinch-to-zoom */
    let lastTouchDist = null;

    c.addEventListener('touchstart', e => {
      e.preventDefault();
      if (e.touches.length === 2) {
        lastTouchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY);
        return;
      }
      const r  = c.getBoundingClientRect();
      const p  = { x: e.touches[0].clientX - r.left, y: e.touches[0].clientY - r.top };
      const id = this._hitTest(p.x, p.y);
      if (id !== null) {
        this.dragging = id;
        const w = this.screenToWorld(p.x, p.y);
        this.dragOffset = { x: this.nodes[id].x - w.x, y: this.nodes[id].y - w.y };
      } else {
        this._panActive = true;
        this._panOrigin = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        this._panStart  = { x: this.panX, y: this.panY };
      }
    }, { passive: false });

    c.addEventListener('touchmove', e => {
      e.preventDefault();
      if (e.touches.length === 2) {
        const d  = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY);
        const r  = c.getBoundingClientRect();
        const mx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
        const my = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
        if (lastTouchDist) this.zoomBy(d / lastTouchDist, mx, my);
        lastTouchDist = d;
        return;
      }
      const r = c.getBoundingClientRect();
      const p = { x: e.touches[0].clientX - r.left, y: e.touches[0].clientY - r.top };
      if (this.dragging !== null) {
        const w = this.screenToWorld(p.x, p.y);
        this.nodes[this.dragging].x = w.x + this.dragOffset.x;
        this.nodes[this.dragging].y = w.y + this.dragOffset.y;
        this.draw();
      } else if (this._panActive) {
        this.panX = this._panStart.x + (e.touches[0].clientX - this._panOrigin.x);
        this.panY = this._panStart.y + (e.touches[0].clientY - this._panOrigin.y);
        this.draw();
      }
    }, { passive: false });

    c.addEventListener('touchend', () => {
      this.dragging = null; this._panActive = false; lastTouchDist = null;
    });
  }

  _hitTest(sx, sy) {
    const w = this.screenToWorld(sx, sy);
    const R = Math.max(20, 28 / this.scale);
    for (const id in this.nodes) {
      const n = this.nodes[id];
      if (Math.hypot(n.x - w.x, n.y - w.y) < R) return parseInt(id);
    }
    return null;
  }

  /* ── data mutations ────────────────────────────────────────────────────── */

  addNode(name, x, y) {
    const id = this.nextId++;
    if (x === undefined) {
      const W = this.canvas.width || 700, H = this.canvas.height || 500;
      const tl = this.screenToWorld(70, 70);
      const br = this.screenToWorld(W - 70, H - 70);
      x = tl.x + Math.random() * (br.x - tl.x);
      y = tl.y + Math.random() * (br.y - tl.y);
    }
    this.nodes[id] = { id, name, x, y };
    this.adj[id]   = [];
    this.draw();
    return id;
  }

  addEdge(fromId, toId, weight) {
    fromId = parseInt(fromId); toId = parseInt(toId); weight = parseFloat(weight);
    if (!this.nodes[fromId] || !this.nodes[toId]) return false;
    const dup = this.edges.find(e =>
      (e.from === fromId && e.to === toId) ||
      (e.from === toId   && e.to === fromId));
    if (dup) return false;
    this.edges.push({ from: fromId, to: toId, weight });
    this.adj[fromId].push({ id: toId,   weight });
    this.adj[toId].push(  { id: fromId, weight });
    this.draw();
    return true;
  }

  reset() {
    this.nodes = {}; this.edges = []; this.adj = {}; this.nextId = 1;
    this.startId = null; this.endId = null;
    this.visitedAnim = []; this.pathAnim = [];
    this.ripples = [];
    this.scale = 1; this.panX = 0; this.panY = 0;
    this.draw();
  }

  getGraphData() { return { nodes: this.nodes, adjacency: this.adj }; }

  setVisualState({ visited = [], path = [] }) {
    const now = performance.now();
    const nc  = Object.keys(this.nodes).length;

    // Ripples for newly visited (small-medium graphs only)
    if (nc <= 800) {
      visited.forEach(id => {
        if (!this.visitedAnim.includes(id) && this.nodes[id]) {
          const n = this.nodes[id];
          this.ripples.push({ x: n.x, y: n.y, t: now, color: '#f59e0b' });
        }
      });
    }

    // Always ripple path nodes (more impactful)
    path.forEach(id => {
      if (!this.pathAnim.includes(id) && this.nodes[id]) {
        const n = this.nodes[id];
        this.ripples.push({ x: n.x, y: n.y, t: now, color: '#22c55e' });
      }
    });

    if (this.ripples.length > 300) this.ripples = this.ripples.slice(-300);

    this.visitedAnim = visited;
    this.pathAnim    = path;
    this.draw();
  }

  clearVisual() {
    this.visitedAnim = []; this.pathAnim = [];
    this.ripples = [];
    this.draw();
  }

  getNodeIds()    { return Object.keys(this.nodes).map(Number); }
  getNodeName(id) { return this.nodes[id]?.name ?? ''; }
  nodeCount()     { return Object.keys(this.nodes).length; }

  /* ── animation loop ────────────────────────────────────────────────────── */

  _startLoop() {
    let lastTs = 0;
    const loop = ts => {
      requestAnimationFrame(loop);
      const nc = Object.keys(this.nodes).length;
      // Throttle: large graphs lower fps
      const minDt = nc > 10000 ? 100 : nc > 2000 ? 40 : 16;
      if (ts - lastTs < minDt) return;

      const hasRipples = this.ripples.length > 0;
      const hasPath    = this.pathAnim.length > 1;
      const hasSpecial = this.startId !== null || this.endId !== null || this.pathAnim.length > 0;

      if (hasRipples || hasPath || hasSpecial) {
        if (hasRipples) this.ripples = this.ripples.filter(r => ts - r.t < 900);
        if (hasPath)    this.pathDashOff = (ts * 0.07) % 50;
        this.draw();
        lastTs = ts;
      }
    };
    requestAnimationFrame(loop);
  }

  /* ── drawing ────────────────────────────────────────────────────────────── */

  _viewBounds(margin = 60) {
    const W = this.canvas.width, H = this.canvas.height;
    const tl = this.screenToWorld(-margin, -margin);
    const br = this.screenToWorld(W + margin, H + margin);
    return { minX: tl.x, maxX: br.x, minY: tl.y, maxY: br.y };
  }

  draw() {
    const ctx = this.ctx;
    const W   = this.canvas.width, H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    this._drawBackground(W, H);

    ctx.save();
    ctx.transform(this.scale, 0, 0, this.scale, this.panX, this.panY);
    this._drawEdges();
    this._drawRipples();
    this._drawNodes();
    ctx.restore();
  }

  _drawBackground(W, H) {
    const ctx     = this.ctx;
    const spacing = 28;
    const ox = ((this.panX % spacing) + spacing) % spacing;
    const oy = ((this.panY % spacing) + spacing) % spacing;
    ctx.fillStyle = 'rgba(148,163,184,0.14)';
    for (let x = ox; x < W; x += spacing)
      for (let y = oy; y < H; y += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
  }

  _isOnPath(edge) {
    const p = this.pathAnim;
    for (let i = 0; i < p.length - 1; i++) {
      if ((p[i] === edge.from && p[i + 1] === edge.to) ||
          (p[i] === edge.to   && p[i + 1] === edge.from)) return true;
    }
    return false;
  }

  _drawEdges() {
    const ctx     = this.ctx;
    const nc      = Object.keys(this.nodes).length;
    const showW   = nc <= 80;
    const isTiny  = nc > 2000;
    const bounds  = this._viewBounds(120);
    const visited = this.visitedAnim;

    // Skip edges when zoomed way out on massive graph
    if (nc > 8000 && this.scale < 0.04) return;

    for (const edge of this.edges) {
      const a = this.nodes[edge.from], b = this.nodes[edge.to];
      if (!a || !b) continue;

      // Viewport cull
      const aIn = a.x >= bounds.minX && a.x <= bounds.maxX && a.y >= bounds.minY && a.y <= bounds.maxY;
      const bIn = b.x >= bounds.minX && b.x <= bounds.maxX && b.y >= bounds.minY && b.y <= bounds.maxY;
      if (!aIn && !bIn) continue;

      const onPath    = this._isOnPath(edge);
      const bothVisit = visited.includes(edge.from) && visited.includes(edge.to);

      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);

      if (onPath) {
        // Thick glowing base
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth   = isTiny ? 1.5 : 5 / this.scale;
        ctx.shadowColor = 'rgba(34,197,94,0.85)';
        ctx.shadowBlur  = isTiny ? 6 : 18;
        ctx.setLineDash([]);
        ctx.stroke();

        if (!isTiny) {
          // Animated bright dashes flowing along path
          const dLen = 14 / this.scale;
          const gLen = 36 / this.scale;
          ctx.strokeStyle   = 'rgba(255,255,255,0.92)';
          ctx.lineWidth     = 2.5 / this.scale;
          ctx.setLineDash([dLen, gLen]);
          ctx.lineDashOffset = -(this.pathDashOff * (dLen + gLen) / 50);
          ctx.shadowColor    = 'rgba(200,255,200,0.6)';
          ctx.shadowBlur     = 8;
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        ctx.strokeStyle = bothVisit ? 'rgba(251,191,36,0.32)' : 'rgba(148,163,184,0.20)';
        ctx.lineWidth   = isTiny ? 0.4 : (bothVisit ? 1.5 / this.scale : 1 / this.scale);
        ctx.shadowBlur  = 0;
        ctx.setLineDash(isTiny ? [] : [4 / this.scale, 4 / this.scale]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.shadowBlur = 0;

      if (showW) {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const lw = 42, lh = 20;
        ctx.fillStyle = onPath ? 'rgba(220,252,231,0.97)' : 'rgba(255,255,255,0.90)';
        this._roundRect(ctx, mx - lw / 2, my - lh / 2, lw, lh, 8);
        ctx.fill();
        ctx.strokeStyle  = onPath ? 'rgba(34,197,94,0.6)' : 'rgba(148,163,184,0.4)';
        ctx.lineWidth    = 1;
        ctx.stroke();
        ctx.fillStyle    = onPath ? '#15803d' : '#64748b';
        ctx.font         = `600 11px 'DM Mono', monospace`;
        ctx.textAlign    = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${edge.weight}m`, mx, my);
      }
    }
  }

  _drawRipples() {
    const ctx = this.ctx;
    const now = performance.now();
    for (const r of this.ripples) {
      const age = now - r.t;
      if (age > 900 || age < 0) continue;
      const t      = age / 900;
      const radius = 28 + t * 65;
      const alpha  = (1 - t) * 0.65;
      const hexA   = Math.floor(alpha * 255).toString(16).padStart(2, '0');
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = r.color + hexA;
      ctx.lineWidth   = (1 - t) * 3.5;
      ctx.shadowBlur  = 0;
      ctx.stroke();
    }
  }

  _drawNodes() {
    const nc     = Object.keys(this.nodes).length;
    const isTiny = nc > 2000;
    const bounds = this._viewBounds(80);

    if (isTiny) {
      // Batch render by state group
      const groups = { normal: [], visited: [], path: [], start: [], end: [] };
      for (const id in this.nodes) {
        const n = this.nodes[id];
        if (n.x < bounds.minX || n.x > bounds.maxX || n.y < bounds.minY || n.y > bounds.maxY) continue;
        const iid = parseInt(id);
        if      (iid === this.startId)           groups.start.push(n);
        else if (iid === this.endId)             groups.end.push(n);
        else if (this.pathAnim.includes(iid))    groups.path.push(n);
        else if (this.visitedAnim.includes(iid)) groups.visited.push(n);
        else                                     groups.normal.push(n);
      }

      const ctx = this.ctx;
      const r   = Math.max(1.2, 3 / this.scale);

      const drawGroup = (nodes, color, radius, glowColor) => {
        if (!nodes.length) return;
        if (glowColor) { ctx.shadowColor = glowColor; ctx.shadowBlur = 8; }
        ctx.fillStyle = color;
        ctx.beginPath();
        nodes.forEach(n => {
          ctx.moveTo(n.x + radius, n.y);
          ctx.arc(n.x, n.y, radius, 0, Math.PI * 2);
        });
        ctx.fill();
        ctx.shadowBlur = 0;
      };

      drawGroup(groups.normal,  'rgba(203,213,225,0.75)', r);
      drawGroup(groups.visited, '#f59e0b', r * 1.8,  'rgba(245,158,11,0.6)');
      drawGroup(groups.path,    '#22c55e', r * 2.2,  'rgba(34,197,94,0.7)');
      drawGroup(groups.start,   '#3b82f6', r * 3,    'rgba(59,130,246,0.8)');
      drawGroup(groups.end,     '#ef4444', r * 3,    'rgba(239,68,68,0.8)');
      return;
    }

    const isSimple = nc > 400;
    for (const id in this.nodes) {
      const n = this.nodes[id];
      if (n.x < bounds.minX || n.x > bounds.maxX || n.y < bounds.minY || n.y > bounds.maxY) continue;
      this._drawNode(n, isSimple);
    }
  }

  _drawNode(node, simple = false) {
    const ctx             = this.ctx;
    const { id, name, x, y } = node;
    const iid             = parseInt(id);
    const now             = performance.now();
    const R               = simple ? Math.max(8, 16 / this.scale) : 26;

    const isStart   = iid === this.startId;
    const isEnd     = iid === this.endId;
    const isPath    = this.pathAnim.includes(iid);
    const isVisited = this.visitedAnim.includes(iid);

    let fill, ring, label, glow, ringW = 2.5;
    if      (isStart)   { fill='#3b82f6'; ring='#1d4ed8'; label='#fff'; glow='rgba(59,130,246,0.75)';  ringW=3.5; }
    else if (isEnd)     { fill='#ef4444'; ring='#991b1b'; label='#fff'; glow='rgba(239,68,68,0.75)';   ringW=3.5; }
    else if (isPath)    { fill='#22c55e'; ring='#15803d'; label='#fff'; glow='rgba(34,197,94,0.75)';   ringW=3; }
    else if (isVisited) { fill='#f59e0b'; ring='#92400e'; label='#fff'; glow='rgba(245,158,11,0.65)'; }
    else                { fill='#fff';    ring='#cbd5e1'; label='#334155'; glow='rgba(0,0,0,0.06)'; }

    ctx.shadowColor = glow;
    ctx.shadowBlur  = (isStart || isEnd || isPath) ? 24 : isVisited ? 14 : 8;

    /* animated pulse rings */
    if (isStart || isEnd) {
      const p = 1 + 0.18 * Math.sin(now * 0.0045);
      ctx.beginPath(); ctx.arc(x, y, R + 8 * p, 0, Math.PI * 2);
      ctx.strokeStyle = ring + '44'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, R + 15 * p, 0, Math.PI * 2);
      ctx.strokeStyle = ring + '1a'; ctx.lineWidth = 1.5; ctx.stroke();
    }

    if (isPath && !isStart && !isEnd) {
      const p = 1 + 0.12 * Math.sin(now * 0.005 + iid * 0.7);
      ctx.beginPath(); ctx.arc(x, y, R * p + 6, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(34,197,94,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    }

    if (isVisited && !isPath && !isStart && !isEnd) {
      const p = 1 + 0.07 * Math.sin(now * 0.003 + iid * 0.5);
      ctx.beginPath(); ctx.arc(x, y, R * p + 3, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(245,158,11,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
    }

    /* main circle */
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fillStyle   = fill;
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth   = ringW;
    ctx.stroke();
    ctx.shadowBlur  = 0;

    if (!simple) {
      const abbr = name.split(/\s+/).map(w => w[0].toUpperCase()).join('').slice(0, 3);
      ctx.fillStyle    = label;
      ctx.font         = `700 10.5px 'DM Mono', monospace`;
      ctx.textAlign    = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(abbr, x, y);

      const nc = Object.keys(this.nodes).length;
      if (nc <= 300) {
        ctx.fillStyle    = '#334155';
        ctx.font         = `500 10px 'Outfit', sans-serif`;
        ctx.textBaseline = 'top';
        const words = name.split(' ');
        if (name.length <= 10 || words.length === 1) {
          ctx.fillText(name, x, y + R + 7);
        } else {
          const mid = Math.ceil(words.length / 2);
          ctx.fillText(words.slice(0, mid).join(' '), x, y + R + 5);
          ctx.fillText(words.slice(mid).join(' '),    x, y + R + 18);
        }
      }
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y,     x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h,     x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y,         x + r, y);
    ctx.closePath();
  }
}

/*
 * netmap.js - canvas map of a water network in the model's projected coordinates (metres).
 * Engineering symbology: cased pipes scaled by diameter, planned and closed pipe styles,
 * flow arrows, diameter labels, junction dots, reservoir / tower / bulk-supply symbols
 * sized by capacity, valve bow-ties (PRV, FCV, TCV, closed boundary valves), pump
 * stations with flow direction, reference layers, labels with collision avoidance,
 * hover tooltips, smooth zoom, coordinate grid, scale bar and north arrow.
 * Two map styles: 'scada' (dark control-room mimic) and 'drawing' (light engineering drawing).
 */
(function (root) {
  'use strict';

  // categorical palettes: the first colours are the most distinct (the biggest zones get them first)
  const PAL_LIGHT = ['#2f6db5', '#d9822b', '#2e8b57', '#b23a48', '#7b5ea7', '#1b998b', '#b5952f', '#8c564b', '#c2549d', '#5c8001',
    '#4c6ef5', '#5f6c75', '#e4572e', '#0e7490', '#a16207', '#9333ea', '#65a30d', '#be123c', '#0891b2', '#78716c', '#c2410c', '#4d7c0f'];
  const PAL_DARK = ['#4fc3f7', '#ffb74d', '#7ee08a', '#ff7b7b', '#c39bff', '#4de0c8', '#ffe066', '#d7a07a', '#ff8fc8', '#b7e36b',
    '#8fa2ff', '#ffab91', '#80deea', '#ce93d8', '#aed581', '#bcaaa4', '#f48fb1', '#90caf9', '#fff59d', '#a5d6a7', '#ffcc80', '#b39ddb'];

  const STYLES = {
    scada: {
      dark: true, bg: '#08131b', bg2: '#0d2130', grid: 'rgba(110,170,205,0.06)', gridMajor: 'rgba(110,170,205,0.12)',
      casing: 'rgba(2,8,13,0.92)', glow: true, fg: '#dbe8ef', fgMuted: '#87a0ae', halo: 'rgba(4,12,18,0.9)',
      pipe: '#4fa3d1', dead: 'rgba(120,145,160,0.33)', closed: '#6f8492', node: '#9db4c1',
      tankFill: '#0b2c3d', tankStroke: '#5fd4ea', water: '#5fd4ea', towerFill: '#0b2c3d', bulk: '#9be15d',
      pump: '#ffb020', pumpOff: '#5d6f7a', prv: '#ff5a5f', valve: '#cfdbe2', fcv: '#b48cff', tcv: '#7fd1c7', closedValve: '#f2f6f8',
      accent: '#5fd4ea', select: '#ffe066', site: '#ff4d6d', arrow: 'rgba(219,232,239,0.75)', label: '#e4eef3',
      press: ['#ff1744', '#ff6e40', '#ffc400', '#00e676', '#40c4ff', '#e040fb'],
      vel: ['#5c7b8c', '#4fc3f7', '#00e676', '#ffd740', '#ff9100', '#ff1744'],
      diam: ['#4a6272', '#4db6ac', '#4fc3f7', '#7c9dff', '#d18cff'],
      pal: PAL_DARK
    },
    drawing: {
      dark: false, bg: '#f7f9fa', bg2: '#eef3f6', grid: 'rgba(25,60,90,0.05)', gridMajor: 'rgba(25,60,90,0.1)',
      casing: 'rgba(255,255,255,0.95)', glow: false, fg: '#10202b', fgMuted: '#5b6c78', halo: 'rgba(255,255,255,0.94)',
      pipe: '#2f6db5', dead: 'rgba(100,112,122,0.38)', closed: '#7d8a94', node: '#546e7a',
      tankFill: '#0e3a5a', tankStroke: '#0e3a5a', water: '#ffffff', towerFill: '#0e3a5a', bulk: '#2e7d32',
      pump: '#e8710a', pumpOff: '#9aa7b0', prv: '#c62828', valve: '#37474f', fcv: '#6a3fb5', tcv: '#00796b', closedValve: '#11181d',
      accent: '#0b6e7f', select: '#e0a100', site: '#d0021b', arrow: 'rgba(16,32,43,0.6)', label: '#10202b',
      press: ['#b3001b', '#e4572e', '#f3a712', '#2e9e5b', '#2f6db5', '#7b2cbf'],
      vel: ['#9aa7b0', '#2f6db5', '#2e9e5b', '#e0a100', '#e4572e', '#b3001b'],
      diam: ['#adb5bd', '#6a994e', '#1b998b', '#2f6db5', '#7b2cbf'],
      pal: PAL_LIGHT
    }
  };

  /** blend two #rrggbb colours (f = share of b) */
  function mix(a, b, f) {
    const pa = /^#?([0-9a-f]{6})$/i.exec(a), pb = /^#?([0-9a-f]{6})$/i.exec(b);
    if (!pa || !pb) return a;
    const ca = parseInt(pa[1], 16), cb = parseInt(pb[1], 16);
    const ch = (c, sh) => (c >> sh) & 255;
    const out = [16, 8, 0].map(sh => Math.round(ch(ca, sh) * (1 - f) + ch(cb, sh) * f));
    return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
  }
  // ---- colour as the eye sees it (CIE Lab, D65): telling colours apart, and line shades of area colours
  function hexRgb(hex) { const n = parseInt(String(hex || '#888888').replace('#', '').slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const toGam = (c) => { const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return Math.round(255 * Math.max(0, Math.min(1, v))); };
  const labCache = new Map();
  function lab(hex) {
    let o = labCache.get(hex);
    if (o) return o;
    const [R, G, B] = hexRgb(hex).map(toLin);
    const f = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    o = [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
    labCache.set(hex, o);
    return o;
  }
  function labLinear(L, a, b) {
    const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const inv = (t) => t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787;
    const X = 0.95047 * inv(fx), Y = inv(fy), Z = 1.08883 * inv(fz);
    return [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z];
  }
  /** the colour of a Lab value, its chroma reduced until the screen can show it */
  function labHex(L, a, b) {
    let k = 1, rgb = labLinear(L, a, b);
    for (let i = 0; i < 30 && rgb.some(c => c < -0.0005 || c > 1.0005); i++) { k *= 0.92; rgb = labLinear(L, a * k, b * k); }
    return '#' + rgb.map(c => toGam(c).toString(16).padStart(2, '0')).join('');
  }
  /** perceived difference of two colours (ΔE, CIE76): below about 10 neighbours read as the same colour */
  function deltaE(p, q) { const a = lab(p), b = lab(q); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
  const shadeCache = new Map();
  /**
   * A line shade of an area colour for a map style: the same hue, with lightness and colour strength brought into the
   * range that reads as a line on that map (pale fills turn stronger, dark ones lighter on the dark map); greys stay grey.
   * dl shifts the lightness (to tell neighbouring zones of similar colour apart).
   */
  function lineShade(hex, dark, dl) {
    const key = hex + (dark ? 'd' : 'l') + (dl || 0);
    let o = shadeCache.get(key);
    if (o) return o;
    const [L, a, b] = lab(hex);
    const C = Math.hypot(a, b);
    const lo = dark ? 64 : 32, hi = dark ? 86 : 58;
    const Lt = Math.max(lo, Math.min(hi, Math.max(lo, Math.min(hi, L)) + (dl || 0)));
    const Ct = C < 5 ? C : Math.max(C, dark ? 30 : 36);
    const k = C ? Ct / C : 0;
    o = labHex(Lt, a * k, b * k);
    shadeCache.set(key, o);
    return o;
  }
  /** a point well inside a polygon for its label: the grid point farthest from the edges (refined once), cached per feature */
  const labelPts = new WeakMap();
  function labelPoint(f) {
    let p = labelPts.get(f);
    if (p) return p;
    const rings = f.r, b = f.b;
    const inside = (x, y) => {
      let ins = false;
      for (const r of rings) {
        const n = r.length / 2;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const xi = r[2 * i], yi = r[2 * i + 1], xj = r[2 * j], yj = r[2 * j + 1];
          if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-300) + xi) ins = !ins;
        }
      }
      return ins;
    };
    const edge = (x, y) => {
      let d = Infinity;
      for (const r of rings) {
        const n = r.length / 2, step = n > 400 ? Math.ceil(n / 400) : 1;
        for (let i = 0; i < n; i += step) {
          const j = Math.min(n - 1, i + step), x1 = r[2 * i], y1 = r[2 * i + 1], x2 = r[2 * j], y2 = r[2 * j + 1];
          d = Math.min(d, segDist(x, y, x1, y1, x2, y2));
        }
      }
      return d;
    };
    let best = null, bd = -1;
    const scan = (x0, y0, x1, y1, n) => {
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const x = x0 + (x1 - x0) * (i + 0.5) / (n + 1), y = y0 + (y1 - y0) * (j + 0.5) / (n + 1);
        if (!inside(x, y)) continue;
        const d = edge(x, y);
        if (d > bd) { bd = d; best = [x, y]; }
      }
    };
    scan(b[0], b[1], b[2], b[3], 10);
    if (best) { const rx = (b[2] - b[0]) / 10, ry = (b[3] - b[1]) / 10; scan(best[0] - rx, best[1] - ry, best[0] + rx, best[1] + ry, 6); }
    p = best || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    labelPts.set(f, p);
    return p;
  }
  function hashIdx(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function hashColor(s, pal) { if (!s) return null; const p = pal || PAL_LIGHT; return p[hashIdx(s) % p.length]; }

  /** pressure class colour (m) */
  function pressureColor(p, crit, st) {
    const c = (st || STYLES.drawing).press;
    const lo = crit ? crit.minPressure : 20, hi = crit ? crit.maxStatic : 90, rec = crit ? crit.recStatic : 60;
    if (!isFinite(p)) return '#8a8f94';
    if (p < 0) return c[0];
    if (p < lo * 0.5) return c[1];
    if (p < lo) return c[2];
    if (p <= rec) return c[3];
    if (p <= hi) return c[4];
    return c[5];
  }
  function velocityColor(v, st) {
    const c = (st || STYLES.drawing).vel;
    if (!isFinite(v)) return c[0];
    return v < 0.1 ? c[0] : v < 0.5 ? c[1] : v < 1 ? c[2] : v < 2 ? c[3] : v < 3 ? c[4] : c[5];
  }
  /** sewer capacity use (peak flow over the capacity limit): green, amber from `warn` (0.85 unless given) to the limit, red over it */
  function ratioColor(r, st, warn) {
    const c = (st || STYLES.drawing).press;
    if (!isFinite(r)) return (st || STYLES.drawing).pipe;
    return r > 1 ? c[0] : r >= (warn > 0 ? warn : 0.85) ? c[2] : c[3];
  }
  function diameterColor(d, st) {
    const c = (st || STYLES.drawing).diam;
    return d >= 450 ? c[4] : d >= 250 ? c[3] : d >= 150 ? c[2] : d >= 100 ? c[1] : c[0];
  }

  const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  class NetMap {
    constructor(canvas, opts = {}) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.opts = opts;
      this.geo = null;
      this.mode = 'zone';
      this.styleName = opts.style || 'scada';
      this.markers = [];
      this.highlight = null;
      this.layers = [];
      this.outline = null;
      this.view = { cx: 0, cy: 0, s: 0.01 };
      this.colors = {};
      this.hits = [];
      this.dpr = Math.max(1, Math.min(2, (typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1)));
      this._bind();
      if (opts.controls !== false) this._controls();
      if (this.c.parentElement) this.c.parentElement.dataset.mapStyle = this.styleName;
      this.resize();
    }
    get st() { return STYLES[this.styleName] || STYLES.scada; }
    setStyle(name) { if (STYLES[name]) { this.styleName = name; if (this.c.parentElement) this.c.parentElement.dataset.mapStyle = name; this.draw(); } }
    setTheme(t) { this.theme = t; this.draw(); } // kept for compatibility; colours come from the map style
    setGeometry(geo, extra = {}) {
      this.geo = geo;
      this.tanks = (extra.tanks || []).filter(t => t.x !== null && t.y !== null);
      this.valves = extra.valves || [];
      this.pumps = extra.pumps || [];
      this.idIndex = new Map(geo.ids.map((id, i) => [id, i]));
      this.lidIndex = new Map(geo.lids.map((id, k) => [id, k]));
      this._buildIndex();
      this._buildSymbols();
      this.fit(null, true);
    }
    setData(d) { this.data = d || null; this.draw(); }
    setMode(m) { this.mode = m; this.draw(); }
    setMarkers(ms) { this.markers = ms || []; this.draw(); }
    setHighlight(h) { this.highlight = h; this.draw(); }
    setLayers(list) { this.layers = list || []; this.draw(); }
    setOutline(rings) { this.outline = rings || null; this.draw(); }
    setPickMode(on) { this.pickMode = !!on; this.c.style.cursor = on ? 'crosshair' : 'grab'; }
    clear() { this.geo = null; this.data = null; this.markers = []; this.highlight = null; this.outline = null; this.layers = []; this.tanks = []; this.valves = []; this.pumps = []; this.stations = []; this.valveSyms = []; this.closedSyms = []; this.hover = null; this.draw(); }

    // ------------------------------------------------------------ indexes
    _buildIndex() {
      const g = this.geo;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < g.nN; i++) {
        const x = g.x[i], y = g.y[i];
        if (!x && !y) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      this.bounds = { x0, y0, x1, y1 };
      const cell = Math.max(100, Math.sqrt(((x1 - x0) * (y1 - y0)) / Math.max(1, g.nN)) * 3);
      this.cell = cell;
      const nx = Math.ceil((x1 - x0) / cell) + 1;
      this.grid = { nx, nodes: new Map(), links: new Map() };
      const key = (ix, iy) => iy * nx + ix;
      for (let i = 0; i < g.nN; i++) {
        const k = key(Math.floor((g.x[i] - x0) / cell), Math.floor((g.y[i] - y0) / cell));
        if (!this.grid.nodes.has(k)) this.grid.nodes.set(k, []);
        this.grid.nodes.get(k).push(i);
      }
      // per-link bounding boxes (for culling) and the grid of links
      this.lbox = new Float64Array(4 * g.nL);
      for (let l = 0; l < g.nL; l++) {
        const a = g.from[l], b = g.to[l];
        let bx0 = Math.min(g.x[a], g.x[b]), bx1 = Math.max(g.x[a], g.x[b]), by0 = Math.min(g.y[a], g.y[b]), by1 = Math.max(g.y[a], g.y[b]);
        for (let v = g.vstart[l]; v < g.vstart[l + 1]; v++) {
          const vx = g.verts[2 * v], vy = g.verts[2 * v + 1];
          if (vx < bx0) bx0 = vx; if (vx > bx1) bx1 = vx; if (vy < by0) by0 = vy; if (vy > by1) by1 = vy;
        }
        this.lbox[4 * l] = bx0; this.lbox[4 * l + 1] = by0; this.lbox[4 * l + 2] = bx1; this.lbox[4 * l + 3] = by1;
        for (let ix = Math.floor((bx0 - x0) / cell); ix <= Math.floor((bx1 - x0) / cell); ix++) {
          for (let iy = Math.floor((by0 - y0) / cell); iy <= Math.floor((by1 - y0) / cell); iy++) {
            const k = key(ix, iy);
            if (!this.grid.links.has(k)) this.grid.links.set(k, []);
            this.grid.links.get(k).push(l);
          }
        }
      }
      // node -> links adjacency (for symbol orientation)
      const deg = new Int32Array(g.nN + 1);
      for (let l = 0; l < g.nL; l++) { deg[g.from[l] + 1]++; deg[g.to[l] + 1]++; }
      for (let i = 0; i < g.nN; i++) deg[i + 1] += deg[i];
      const adj = new Int32Array(2 * g.nL), fillp = deg.slice(0, g.nN);
      for (let l = 0; l < g.nL; l++) { adj[fillp[g.from[l]]++] = l; adj[fillp[g.to[l]]++] = l; }
      this.adjStart = deg; this.adj = adj;
      // links drawn small-to-large so trunk mains sit on top
      const order = Array.from({ length: g.nL }, (_, l) => l);
      const dd = (l) => (g.diam[l] > 3000 ? 300 : g.diam[l]);
      order.sort((a, b) => dd(a) - dd(b));
      this.order = Int32Array.from(order);
    }
    /** direction (radians) of the first ordinary pipe at node i, pointing away from it */
    _dirAt(i, skip) {
      const g = this.geo;
      for (let a = this.adjStart[i]; a < this.adjStart[i + 1]; a++) {
        const l = this.adj[a];
        if (l === skip || g.ltype[l] > 1) continue;
        const pts = this.linkPoints(l);
        const atStart = g.from[l] === i;
        const n = pts.length / 2;
        const [ax, ay, bx, by] = atStart ? [pts[0], pts[1], pts[2], pts[3]] : [pts[2 * n - 2], pts[2 * n - 1], pts[2 * n - 4], pts[2 * n - 3]];
        if (Math.hypot(bx - ax, by - ay) > 0.01) return Math.atan2(by - ay, bx - ax);
      }
      return 0;
    }
    _buildSymbols() {
      const g = this.geo;
      const pos = (id) => { const i = this.idIndex.get(id); return i === undefined ? null : [g.x[i], g.y[i], i]; };
      // pump stations: pumps whose midpoints lie within 30 m of each other
      const st = [];
      for (const p of this.pumps) {
        const a = pos(p.from), b = pos(p.to);
        if (!a || !b) continue;
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        const ang = Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5 ? Math.atan2(b[1] - a[1], b[0] - a[0]) : this._dirAt(b[2], this.lidIndex.get(p.id));
        let s = st.find(q => Math.hypot(q.x - mx, q.y - my) < 30);
        if (!s) { s = { x: mx, y: my, ang, pumps: [], names: {} }; st.push(s); }
        s.pumps.push(p);
        const nm = String(p.station || '').trim();
        if (nm) s.names[nm] = (s.names[nm] || 0) + 1;
      }
      for (const s of st) {
        s.name = Object.entries(s.names).sort((a, b) => b[1] - a[1]).map(e => e[0])[0] || ('Pump ' + s.pumps[0].id);
        s.on = s.pumps.filter(p => !p.off).length;
      }
      this.stations = st;
      // control valves are links of their own
      this.valveSyms = [];
      for (const v of this.valves) {
        const a = pos(v.from), b = pos(v.to);
        if (!a || !b) continue;
        const k = this.lidIndex.get(v.id);
        const ang = Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5 ? Math.atan2(b[1] - a[1], b[0] - a[0]) : this._dirAt(b[2], k);
        this.valveSyms.push({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, ang, v, k });
      }
      // closed pipes (zone boundary valves): a closed-valve symbol at the pipe's middle
      this.closedSyms = [];
      for (let l = 0; l < g.nL; l++) {
        if (g.status[l] !== 0 || g.ltype[l] > 1) continue;
        const pts = this.linkPoints(l);
        const n = pts.length / 2;
        let total = 0;
        for (let k = 0; k + 1 < n; k++) total += Math.hypot(pts[2 * k + 2] - pts[2 * k], pts[2 * k + 3] - pts[2 * k + 1]);
        let acc = 0, x = pts[0], y = pts[1], ang = 0;
        for (let k = 0; k + 1 < n; k++) {
          const sl = Math.hypot(pts[2 * k + 2] - pts[2 * k], pts[2 * k + 3] - pts[2 * k + 1]);
          if (acc + sl >= total / 2 || k + 2 === n) {
            const t = sl ? Math.min(1, (total / 2 - acc) / sl) : 0;
            x = pts[2 * k] + t * (pts[2 * k + 2] - pts[2 * k]); y = pts[2 * k + 1] + t * (pts[2 * k + 3] - pts[2 * k + 1]);
            ang = Math.atan2(pts[2 * k + 3] - pts[2 * k + 1], pts[2 * k + 2] - pts[2 * k]);
            break;
          }
          acc += sl;
        }
        const info = g.linkInfo && g.linkInfo[l];
        this.closedSyms.push({ x, y, ang, l, name: info ? (info.name || '') : '' });
      }
    }

    // ------------------------------------------------------------ queries
    nearestNode(x, y, filter) {
      const g = this.geo, b = this.bounds, cell = this.cell;
      if (!g) return null;
      const ix = Math.floor((x - b.x0) / cell), iy = Math.floor((y - b.y0) / cell);
      let best = -1, bd = Infinity;
      for (let r = 0; r < 60; r++) {
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const list = this.grid.nodes.get((iy + dy) * this.grid.nx + (ix + dx));
          if (!list) continue;
          for (const i of list) {
            if (filter && !filter(i)) continue;
            const d = Math.hypot(g.x[i] - x, g.y[i] - y);
            if (d < bd) { bd = d; best = i; }
          }
        }
        if (best >= 0 && bd < (r - 0.5) * cell) break;
      }
      return best >= 0 ? { i: best, d: bd } : null;
    }
    nearestLink(x, y, maxD) {
      const g = this.geo, b = this.bounds, cell = this.cell;
      if (!g) return null;
      const ix = Math.floor((x - b.x0) / cell), iy = Math.floor((y - b.y0) / cell);
      let best = -1, bd = Infinity;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const list = this.grid.links.get((iy + dy) * this.grid.nx + (ix + dx));
        if (!list) continue;
        for (const l of list) {
          const pts = this.linkPoints(l);
          for (let k = 0; k + 3 < pts.length; k += 2) {
            const d = segDist(x, y, pts[k], pts[k + 1], pts[k + 2], pts[k + 3]);
            if (d < bd) { bd = d; best = l; }
          }
        }
      }
      return best >= 0 && bd <= (maxD || Infinity) ? { l: best, d: bd } : null;
    }
    linkPoints(l) {
      const g = this.geo, a = g.from[l], b = g.to[l];
      const pts = [g.x[a], g.y[a]];
      for (let v = g.vstart[l]; v < g.vstart[l + 1]; v++) pts.push(g.verts[2 * v], g.verts[2 * v + 1]);
      pts.push(g.x[b], g.y[b]);
      return pts;
    }
    /** symbol / node / link under a screen point */
    hitTest(px, py) {
      for (let k = this.hits.length - 1; k >= 0; k--) {
        const h = this.hits[k];
        if (Math.hypot(h.sx - px, h.sy - py) <= h.r + 3) return h;
      }
      if (!this.geo) return null;
      const [x, y] = this.toWorld(px, py);
      const n = this.nearestNode(x, y);
      const nodeHit = n && n.d * this.view.s <= 7 ? { kind: 'node', i: n.i, d: n.d } : null;
      const lk = this.nearestLink(x, y, 7 / this.view.s);
      if (nodeHit && (!lk || n.d <= lk.d + 2 / this.view.s)) return nodeHit;
      if (lk) return { kind: 'link', l: lk.l, d: lk.d };
      return null;
    }

    // ------------------------------------------------------------ view
    resize() {
      const r = this.c.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) { this.hidden = true; return; }
      this.hidden = false;
      this.w = r.width; this.h = r.height;
      this.c.width = Math.round(r.width * this.dpr);
      this.c.height = Math.round(r.height * this.dpr);
      if (this._pending) { const f = this._pending; this._pending = null; f(); } else this.draw();
    }
    fit(b, instant) {
      b = b || this.bounds;
      if (!b) return;
      if (this.hidden || !this.w) { this._pending = () => this.fit(b, true); return; }
      const pl = Math.min(this.padL || 0, this.w * 0.5);
      const s = Math.min((this.w - pl) / Math.max(1, b.x1 - b.x0), this.h / Math.max(1, b.y1 - b.y0)) * 0.92;
      this.animateTo((b.x0 + b.x1) / 2 - pl / (2 * s), (b.y0 + b.y1) / 2, s, instant);
    }
    zoomTo(x, y, halfWidthM, instant) {
      if (this.hidden || !this.w) { this._pending = () => this.zoomTo(x, y, halfWidthM, true); return; }
      const pl = Math.min(this.padL || 0, this.w * 0.5);
      const s = Math.min(this.w - pl, this.h) / (2 * (halfWidthM || 400));
      this.animateTo(x - pl / (2 * s), y, s, instant);
    }
    zoomBy(f, px, py) {
      if (!this.w) return;
      const sx = px === undefined ? this.w / 2 : px, sy = py === undefined ? this.h / 2 : py;
      const [wx, wy] = this.toWorld(sx, sy);
      const s = Math.min(60, Math.max(0.0005, this.view.s * f));
      this.animateTo(wx - (sx - this.w / 2) / s, wy + (sy - this.h / 2) / s, s);
    }
    animateTo(cx, cy, s, instant) {
      cancelAnimationFrame(this._anim || 0);
      if (instant || reduceMotion() || !this.geo || typeof performance === 'undefined') { this.view = { cx, cy, s }; this.draw(); this._emitView(); return; }
      const v0 = Object.assign({}, this.view), t0 = performance.now(), T = 380;
      const ls0 = Math.log(v0.s), ls1 = Math.log(s);
      const step = (now) => {
        const t = Math.min(1, (now - t0) / T), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        this.view = { cx: v0.cx + (cx - v0.cx) * e, cy: v0.cy + (cy - v0.cy) * e, s: Math.exp(ls0 + (ls1 - ls0) * e) };
        this.draw();
        if (t < 1) this._anim = requestAnimationFrame(step); else this._emitView();
      };
      this._anim = requestAnimationFrame(step);
    }
    _emitView() { if (this.onView) this.onView(this.view); }
    toScreen(x, y, v = this.view, w = this.w, h = this.h) { return [w / 2 + (x - v.cx) * v.s, h / 2 - (y - v.cy) * v.s]; }
    toWorld(px, py) { return [this.view.cx + (px - this.w / 2) / this.view.s, this.view.cy - (py - this.h / 2) / this.view.s]; }

    // ------------------------------------------------------------ colours
    linkColor(l) {
      const g = this.geo, d = this.data || {}, mode = this.mode, st = this.st;
      const a = g.from[l], b = g.to[l];
      if (mode === 'zone' || mode === 'fzone' || mode === 'material' || (mode === 'supply' && d.dom)) {
        const cc = this._catColors();
        const name = cc.linkCat[l];
        if (name === null) return st.dead;
        if (this.focusCat !== null && this.focusCat !== undefined && name !== this.focusCat) return cc.dim;
        return cc.colors.get(name) || st.pipe;
      }
      if ((mode === 'pmin' || mode === 'pmax' || mode === 'static') && d[mode]) {
        const arr = d[mode];
        const p = Math.min(isFinite(arr[a]) ? arr[a] : 1e9, isFinite(arr[b]) ? arr[b] : 1e9);
        return pressureColor(p === 1e9 ? NaN : p, d.crit, st);
      }
      if (mode === 'velocity' && d.vmax) return velocityColor(d.vmax[l], st);
      if (mode === 'diameter') return diameterColor(g.diam[l] > 3000 ? 300 : g.diam[l], st);
      if (mode === 'ratio' && d.ratio) return ratioColor(d.ratio[l], st, d.ratioWarn);
      return st.pipe;
    }
    /** category of each link in the zone / supply / material modes, and a colour per category */
    _catColors() {
      const g = this.geo, d = this.data || {}, mode = this.mode, st = this.st;
      const c = this._cat;
      const zf = this.zoneField === 'fzone' ? 'fzone' : 'zone', zp = this.zonePalette || null;
      if (c && c.geo === g && c.mode === mode && c.style === this.styleName && c.dom === d.dom && c.zf === zf && c.zp === zp) return c;
      const nL = g.nL;
      const nodeCat = (i) => {
        if (mode === 'zone') return (zf === 'fzone' ? (g.fzone && g.fzone[i]) || g.zone[i] : g.zone[i] || (g.fzone && g.fzone[i])) || '';
        if (mode === 'fzone') return (g.fzone && g.fzone[i]) || '';
        if (mode === 'supply') { const s = d.dom ? d.dom[i] : -1; return s >= 0 ? (d.sourceName ? d.sourceName(s) : String(s)) : null; }
        return undefined;
      };
      const linkCat = new Array(nL);
      const size = new Map();
      for (let l = 0; l < nL; l++) {
        const a = g.from[l], b = g.to[l];
        let name;
        if (mode === 'material') { const info = g.linkInfo && g.linkInfo[l]; name = ((info && info.material) || '').toUpperCase(); }
        else { const ca = nodeCat(a); name = ca ? ca : (nodeCat(b) || (ca === null ? null : '')); }
        linkCat[l] = name;
        if (name !== null && g.ltype[l] <= 1) size.set(name, (size.get(name) || 0) + (g.len[l] || 1));
      }
      // categories meeting at a node are neighbours
      const adj = new Map();
      const link = (x, y) => { if (x === y || x === null || y === null || x === '' || y === '') return; if (!adj.has(x)) adj.set(x, new Set()); if (!adj.has(y)) adj.set(y, new Set()); adj.get(x).add(y); adj.get(y).add(x); };
      for (let i = 0; i < g.nN; i++) {
        const seen = [];
        for (let k = this.adjStart[i]; k < this.adjStart[i + 1]; k++) { const n = linkCat[this.adj[k]]; if (!seen.includes(n)) seen.push(n); }
        if (mode !== 'material') { const n = nodeCat(i); if (n !== undefined && !seen.includes(n)) seen.push(n); }
        for (let p = 0; p < seen.length; p++) for (let q = p + 1; q < seen.length; q++) link(seen[p], seen[q]);
      }
      // each category takes the palette colour that differs most from its neighbours' colours,
      // preferring colours used least so far (so the biggest categories get the clearest ones)
      const pal = st.pal, used = new Array(pal.length).fill(0);
      const rgb = pal.map(c => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; });
      const dist = (a, b) => Math.sqrt(2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2);
      const colors = new Map(), colorIdx = new Map();
      const order = [...size.keys()].filter(k => k !== '').sort((x, y) => size.get(y) - size.get(x));
      // distribution zones keep the colour the town's palette gives them in every horizon's map
      const shared = mode === 'zone' && zp ? (st.dark ? zp.dark : zp.light) : null;
      if (shared) for (const name of order) { const col = shared.get(name); if (col) { colors.set(name, col); const k = pal.indexOf(col); if (k >= 0) { colorIdx.set(name, k); used[k]++; } } }
      for (const name of order) {
        if (colors.has(name)) continue;
        const nb = [];
        for (const o of adj.get(name) || []) { const k = colorIdx.get(o); if (k !== undefined) nb.push(k); }
        let best = 0, bestScore = -Infinity;
        for (let k = 0; k < pal.length; k++) {
          let dmin = 600;
          for (const j of nb) dmin = Math.min(dmin, dist(rgb[k], rgb[j]));
          const score = (dmin < 120 ? dmin - 300 : Math.min(dmin, 180)) - 100 * used[k] - k * 0.5;
          if (score > bestScore) { bestScore = score; best = k; }
        }
        used[best]++;
        colorIdx.set(name, best);
        colors.set(name, pal[best]);
      }
      colors.set('', st.pipe);
      this._cat = { geo: g, mode, style: this.styleName, dom: d.dom, zf, zp, linkCat, colors, dim: mix(st.pipe, st.bg, 0.72) };
      return this._cat;
    }
    nodeColor(i) {
      const d = this.data || {}, mode = this.mode, st = this.st;
      if ((mode === 'pmin' || mode === 'pmax' || mode === 'static') && d[mode]) return pressureColor(d[mode][i], d.crit, st);
      return st.node;
    }
    pipeWidth(dmm, s) {
      const d = dmm > 3000 ? 300 : Math.max(25, dmm || 100);
      const base = 0.55 + 1.75 * Math.log10(d / 40);
      const z = Math.max(0.55, Math.min(3.4, 0.75 + 0.47 * Math.log2(Math.max(0.01, s) / 0.04)));
      return Math.max(0.5, base * z);
    }

    // ------------------------------------------------------------ drawing
    draw(target) {
      if (!target && (this.hidden || !this.w)) return;
      const ctx = target ? target.ctx : this.ctx;
      const w = target ? target.w : this.w, h = target ? target.h : this.h;
      const v = target ? target.view : this.view;
      const dpr = target ? target.dpr : this.dpr;
      const prevStyle = this.styleName;
      if (target && target.style && STYLES[target.style]) this.styleName = target.style;
      const st = this.st;
      try {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (st.dark) {
          const gr = ctx.createRadialGradient(w * 0.5, h * 0.42, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
          gr.addColorStop(0, st.bg2); gr.addColorStop(1, st.bg);
          ctx.fillStyle = gr;
        } else ctx.fillStyle = st.bg;
        ctx.fillRect(0, 0, w, h);
        if (!this.geo) { if (!target) this.hits = []; return; }
        this._drawNetwork(ctx, w, h, v, st, !!target);
      } finally { this.styleName = prevStyle; }
    }
    _drawNetwork(ctx, w, h, v, st, isSnapshot) {
      const g = this.geo;
      const hits = [];
      const X = (x) => w / 2 + (x - v.cx) * v.s, Y = (y) => h / 2 - (y - v.cy) * v.s;
      const vx0 = v.cx - w / 2 / v.s, vx1 = v.cx + w / 2 / v.s, vy0 = v.cy - h / 2 / v.s, vy1 = v.cy + h / 2 / v.s;
      const inView = (bx0, by0, bx1, by1, m = 0) => !(bx1 < vx0 - m || bx0 > vx1 + m || by1 < vy0 - m || by0 > vy1 + m);
      this._grid(ctx, w, h, v, st, X, Y, vx0, vx1, vy0, vy1);
      const layerLabels = this._layers(ctx, w, h, st, X, Y, inView, v);
      // decommissioned / disconnected pipes
      if (g.dead && v.s > 0.02) {
        ctx.strokeStyle = st.dead; ctx.lineWidth = 0.9; ctx.setLineDash([3, 3]); ctx.beginPath();
        for (const pts of g.dead) {
          if (!inView(pts[0], pts[1], pts[0], pts[1], 600)) continue;
          ctx.moveTo(X(pts[0]), Y(pts[1]));
          for (let k = 2; k < pts.length; k += 2) ctx.lineTo(X(pts[k]), Y(pts[k + 1]));
        }
        ctx.stroke(); ctx.setLineDash([]);
      }
      // ---- pipes: grouped by colour / width / style, small to large
      const lb = this.lbox, info = g.linkInfo || [];
      const groups = new Map();
      for (let o = 0; o < g.nL; o++) {
        const l = this.order[o];
        if (g.ltype[l] > 1) continue; // pumps and valves get symbols
        if (!inView(lb[4 * l], lb[4 * l + 1], lb[4 * l + 2], lb[4 * l + 3])) continue;
        const closed = g.status[l] === 0;
        const li = info[l];
        const planned = !!li && li.exists === 0;
        const col = closed ? st.closed : this.linkColor(l);
        const lw = Math.round(this.pipeWidth(li && li.d0 ? li.d0 : g.diam[l], v.s) * 2) / 2;
        const kind = closed ? 'c' : planned ? 'p' : 'n';
        const key = col + '|' + lw + '|' + kind;
        let gr = groups.get(key);
        if (!gr) { gr = { col, lw, kind, list: [] }; groups.set(key, gr); }
        gr.list.push(l);
      }
      const glist = [...groups.values()].sort((a, b) => a.lw - b.lw);
      const path = (list) => {
        ctx.beginPath();
        for (const l of list) {
          const a = g.from[l], b = g.to[l];
          ctx.moveTo(X(g.x[a]), Y(g.y[a]));
          for (let k = g.vstart[l]; k < g.vstart[l + 1]; k++) ctx.lineTo(X(g.verts[2 * k]), Y(g.verts[2 * k + 1]));
          ctx.lineTo(X(g.x[b]), Y(g.y[b]));
        }
      };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const casing = v.s > 0.035;
      const glowW = this.pipeWidth(250, v.s) - 0.25; // only trunk mains glow in the control-room style
      for (const gr of glist) {
        path(gr.list);
        const dash = gr.kind === 'c' ? [Math.max(3, gr.lw * 2), Math.max(3, gr.lw * 2)] : gr.kind === 'p' ? [Math.max(6, gr.lw * 4), Math.max(4, gr.lw * 2)] : [];
        if (casing && gr.kind === 'n') { ctx.setLineDash([]); ctx.strokeStyle = st.casing; ctx.lineWidth = gr.lw + Math.max(1.2, gr.lw * 0.55); ctx.stroke(); }
        ctx.setLineDash(dash);
        if (st.glow && gr.lw >= Math.max(2.5, glowW) && gr.kind === 'n') { ctx.shadowColor = gr.col; ctx.shadowBlur = Math.min(9, gr.lw * 1.8); }
        ctx.strokeStyle = gr.col; ctx.lineWidth = gr.lw; ctx.globalAlpha = gr.kind === 'p' ? 0.85 : 1;
        ctx.stroke();
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      }
      ctx.setLineDash([]);
      // ---- highlighted links
      if (this.highlight && this.highlight.links && this.highlight.links.length) {
        path(this.highlight.links);
        ctx.strokeStyle = st.select; ctx.globalAlpha = 0.4; ctx.lineWidth = 9; ctx.stroke();
        ctx.globalAlpha = 1; ctx.lineWidth = 2.5; ctx.stroke();
      }
      // ---- flow arrows and diameter labels
      const labelBoxes = [];
      const free = (bx) => { for (const o of labelBoxes) if (bx[0] < o[2] && bx[2] > o[0] && bx[1] < o[3] && bx[3] > o[1]) return false; labelBoxes.push(bx); return true; };
      const q = this.data && this.data.qavg;
      if (v.s > 0.45) {
        for (let o = g.nL - 1; o >= 0; o--) {
          const l = this.order[o];
          if (g.ltype[l] > 1 || g.status[l] === 0) continue;
          if (!inView(lb[4 * l], lb[4 * l + 1], lb[4 * l + 2], lb[4 * l + 3])) continue;
          const mid = this._midpoint(l, X, Y);
          if (!mid || mid.len < 46) continue;
          const li = info[l];
          const dmm = li && li.d0 ? li.d0 : g.diam[l];
          const lw = this.pipeWidth(dmm, v.s);
          if (q && Math.abs(q[l]) > 0.05) {
            const dir = q[l] > 0 ? mid.ang : mid.ang + Math.PI;
            const sz = Math.max(3.2, lw * 0.75 + 2.2);
            ctx.save(); ctx.translate(mid.x, mid.y); ctx.rotate(dir);
            ctx.beginPath(); ctx.moveTo(sz, 0); ctx.lineTo(-sz * 0.7, sz * 0.75); ctx.lineTo(-sz * 0.25, 0); ctx.lineTo(-sz * 0.7, -sz * 0.75); ctx.closePath();
            ctx.fillStyle = st.dark ? 'rgba(4,12,18,0.92)' : 'rgba(255,255,255,0.96)'; ctx.fill();
            ctx.lineWidth = 1; ctx.strokeStyle = st.arrow; ctx.stroke();
            ctx.restore();
          }
          if (v.s > 1.1 && mid.len > 120 && dmm && dmm < 3000) {
            const txt = 'Ø' + Math.round(dmm);
            let ang = mid.ang; if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
            const off = lw / 2 + 7;
            const tx = mid.x + Math.cos(ang - Math.PI / 2) * off + Math.cos(ang) * 26, ty = mid.y + Math.sin(ang - Math.PI / 2) * off + Math.sin(ang) * 26;
            if (free([tx - 18, ty - 8, tx + 18, ty + 8])) {
              ctx.save(); ctx.translate(tx, ty); ctx.rotate(ang);
              ctx.font = '600 10px Barlow, "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
              ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = st.halo; ctx.strokeText(txt, 0, 0); ctx.fillStyle = st.fgMuted; ctx.fillText(txt, 0, 0);
              ctx.restore();
            }
          }
        }
      }
      // ---- junction dots
      if (v.s > 0.55) {
        const r = Math.min(3.6, 1.4 + v.s * 0.8);
        const byCol = new Map();
        for (let i = 0; i < g.nN; i++) {
          if (g.type[i] !== 0) continue;
          const x = g.x[i], y = g.y[i];
          if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
          const col = this.nodeColor(i);
          if (!byCol.has(col)) byCol.set(col, []);
          byCol.get(col).push(i);
        }
        for (const [col, list] of byCol) {
          ctx.beginPath();
          for (const i of list) { const sx = X(g.x[i]), sy = Y(g.y[i]); ctx.moveTo(sx + r, sy); ctx.arc(sx, sy, r, 0, Math.PI * 2); }
          ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = st.casing; ctx.stroke();
        }
      }
      // ---- zone boundary (closed) valves
      if (v.s > 0.06) {
        const sz = Math.min(7, 3.5 + v.s * 2);
        for (const c of this.closedSyms || []) {
          if (c.x < vx0 || c.x > vx1 || c.y < vy0 || c.y > vy1) continue;
          const sx = X(c.x), sy = Y(c.y);
          bowtie(ctx, sx, sy, -c.ang, sz, st.closedValve, st.casing, true);
          hits.push({ kind: 'closed', l: c.l, sx, sy, r: sz + 2, name: c.name });
        }
      }
      // ---- control valves
      for (const s of this.valveSyms || []) {
        if (s.x < vx0 - 50 || s.x > vx1 + 50 || s.y < vy0 - 50 || s.y > vy1 + 50) continue;
        const t = String(s.v.type || '').toUpperCase();
        const isPrv = t === 'PRV' || t === 'PSV';
        if (v.s < 0.02 && !isPrv) continue;
        const sx = X(s.x), sy = Y(s.y);
        const sz = v.s < 0.03 ? 4 : Math.min(9, 5 + v.s * 3);
        const col = isPrv ? st.prv : t === 'FCV' ? st.fcv : t === 'TCV' ? st.tcv : st.valve;
        const closed = s.k !== undefined && g.status[s.k] === 0;
        if (v.s < 0.03) diamond(ctx, sx, sy, sz, col, st.casing);
        else {
          bowtie(ctx, sx, sy, -s.ang, sz, closed ? st.closedValve : col, st.casing, closed);
          // actuator of a control valve: stem and a small box carrying the valve letter
          const nx = Math.cos(-s.ang - Math.PI / 2), ny = Math.sin(-s.ang - Math.PI / 2);
          ctx.strokeStyle = st.casing; ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + nx * sz * 1.25, sy + ny * sz * 1.25); ctx.stroke();
          ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke();
          const bx = sx + nx * sz * 1.9, by = sy + ny * sz * 1.9, bs = sz * 0.75;
          ctx.fillStyle = col; ctx.beginPath(); ctx.rect(bx - bs, by - bs, bs * 2, bs * 2); ctx.fill();
          ctx.lineWidth = 1; ctx.strokeStyle = st.casing; ctx.stroke();
          if (v.s > 0.08) { ctx.fillStyle = st.dark ? '#061016' : '#ffffff'; ctx.font = `700 ${Math.round(bs * 1.5)}px Barlow, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t[0] || 'V', bx, by + 0.5); }
          if (v.s > 0.25 && s.v.name) label(ctx, s.v.name + (isFinite(s.v.tsimSetting) && s.v.tsimSetting ? ` · ${Math.round(s.v.tsimSetting)} m` : ''), sx + 12, sy + 16, st, free, 10, 'left', false);
        }
        hits.push({ kind: 'valve', v: s.v, sx, sy, r: sz + 3 });
      }
      // ---- pump stations
      for (const s of this.stations || []) {
        if (s.x < vx0 - 80 || s.x > vx1 + 80 || s.y < vy0 - 80 || s.y > vy1 + 80) continue;
        const sx = X(s.x), sy = Y(s.y);
        const r = v.s < 0.02 ? 5 : Math.min(12, 7 + v.s * 3);
        const on = s.on > 0;
        ctx.beginPath(); ctx.arc(sx, sy, r + 1.8, 0, Math.PI * 2); ctx.fillStyle = st.casing; ctx.fill();
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = on ? st.pump : (st.dark ? '#14232d' : '#ffffff'); ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = on ? st.pump : st.pumpOff;
        if (st.glow && on) { ctx.save(); ctx.shadowColor = st.pump; ctx.shadowBlur = 10; ctx.stroke(); ctx.restore(); } else ctx.stroke();
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(-s.ang);
        ctx.beginPath(); ctx.moveTo(r * 0.62, 0); ctx.lineTo(-r * 0.42, r * 0.55); ctx.lineTo(-r * 0.42, -r * 0.55); ctx.closePath();
        ctx.fillStyle = on ? (st.dark ? '#1a1206' : '#ffffff') : st.pumpOff; ctx.fill();
        ctx.restore();
        if (s.pumps.length > 1 && v.s > 0.02) {
          const bx = sx + r * 0.85, by = sy - r * 0.85;
          ctx.beginPath(); ctx.arc(bx, by, 6.5, 0, Math.PI * 2); ctx.fillStyle = st.dark ? '#08131b' : '#10202b'; ctx.fill();
          ctx.lineWidth = 1; ctx.strokeStyle = on ? st.pump : st.pumpOff; ctx.stroke();
          ctx.fillStyle = '#ffffff'; ctx.font = '700 9px Barlow, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(s.pumps.length), bx, by + 0.5);
        }
        if (v.s > 0.05) label(ctx, s.name, sx + r + 6, sy + 4, st, free, 11, 'left', false);
        hits.push({ kind: 'pump', s, sx, sy, r: r + 2 });
      }
      // ---- reservoirs, towers, bulk supplies
      const tanks = (this.tanks || []).filter(t => t.live !== false).slice().sort((a, b) => (b.volumeMl || 0) - (a.volumeMl || 0));
      const zoomK = Math.max(0.75, Math.min(1.9, 0.9 + Math.log10(Math.max(0.005, v.s) / 0.03) * 0.42));
      const tsize = (t) => (9 + 4.2 * Math.log10(1 + (t.volumeMl || 0))) * zoomK;
      for (const t of tanks) {
        if (t.x < vx0 - 200 || t.x > vx1 + 200 || t.y < vy0 - 200 || t.y > vy1 + 200) continue;
        const sx = X(t.x), sy = Y(t.y);
        const size = tsize(t);
        const kind = String(t.type || '').toUpperCase();
        if (kind === 'BULK' || (!(t.area > 0) && !(t.volumeMl > 0))) bulkSymbol(ctx, sx, sy, size * 0.9, st);
        else if (kind === 'TOWER') towerSymbol(ctx, sx, sy, size, st, t.planned);
        else reservoirSymbol(ctx, sx, sy, size, st, t.planned, kind === 'SUMP');
        hits.push({ kind: 'tank', t, sx, sy, r: size * 0.75 + 3 });
      }
      // reference points (e.g. pressure critical points) on top of the network
      this._pointHits = [];
      const pointLabels = this._layerPoints(ctx, w, h, st, X, Y, v);
      for (const p of this._pointHits) hits.push(p);
      for (const j of pointLabels) label(ctx, j.text, j.x, j.y, st, free, j.size, j.align, true, null, j.col);
      // labels last, biggest storage first, so they win the space
      if (v.s > 0.006) {
        for (const t of tanks) {
          if (t.x < vx0 || t.x > vx1 || t.y < vy0 || t.y > vy1) continue;
          const vol = t.volumeMl || 0;
          if (v.s < 0.015 && vol < 10) continue;
          const sx = X(t.x), sy = Y(t.y);
          const size = tsize(t);
          const sub = vol > 0 && v.s > 0.02 ? `${vol >= 10 ? Math.round(vol) : Math.round(vol * 10) / 10} Mℓ${t.planned ? ' · planned' : ''}` : (t.planned && v.s > 0.02 ? 'planned' : '');
          label(ctx, t.name, sx + size * 0.8 + 5, sy - 1, st, free, 12, 'left', true, sub);
        }
      }
      // ---- reference layer labels (feature names), only where they fit
      for (const j of layerLabels) label(ctx, j.text, j.x, j.y, st, free, j.size, j.align, !!j.bold, null, j.col);
      // ---- markers
      for (const m of this.markers) {
        const sx = X(m.x), sy = Y(m.y);
        if (m.kind === 'dev') sitePin(ctx, sx, sy, m.color || st.site, st, m.label, free);
        else if (m.kind === 'node') {
          ctx.strokeStyle = st.casing; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = m.color || st.accent; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(sx, sy, 8, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = m.color || st.accent; ctx.beginPath(); ctx.arc(sx, sy, 2.6, 0, Math.PI * 2); ctx.fill();
          if (m.label) label(ctx, m.label, sx + 11, sy + 15, st, free, 11, 'left', false);
        } else {
          ctx.beginPath(); ctx.arc(sx, sy, 7.6, 0, Math.PI * 2); ctx.fillStyle = st.casing; ctx.fill();
          ctx.beginPath(); ctx.arc(sx, sy, 5.6, 0, Math.PI * 2); ctx.fillStyle = m.color || st.accent; ctx.fill();
          ctx.lineWidth = 1.6; ctx.strokeStyle = st.dark ? '#e4eff4' : '#ffffff'; ctx.stroke();
          if (m.label && v.s > 0.012) label(ctx, m.label, sx + 10, sy - 5, st, free, 11, 'left', true);
          hits.push({ kind: 'marker', m, sx, sy, r: 8 });
        }
      }
      // ---- selected element: a ring around it
      if (this.highlight && this.highlight.point) {
        const sx = X(this.highlight.point[0]), sy = Y(this.highlight.point[1]);
        ctx.lineWidth = 4; ctx.strokeStyle = st.casing; ctx.beginPath(); ctx.arc(sx, sy, 16, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 2.2; ctx.strokeStyle = st.select; ctx.beginPath(); ctx.arc(sx, sy, 16, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.35; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(sx, sy, 23, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      }
      // ---- parcel outline
      if (this.outline) {
        ctx.beginPath();
        for (const r of this.outline) { const n = r.length / 2; ctx.moveTo(X(r[0]), Y(r[1])); for (let k = 1; k < n; k++) ctx.lineTo(X(r[2 * k]), Y(r[2 * k + 1])); ctx.closePath(); }
        ctx.fillStyle = st.dark ? 'rgba(255,77,109,0.14)' : 'rgba(208,2,27,0.08)'; ctx.fill();
        ctx.strokeStyle = st.site; ctx.lineWidth = 2.2; ctx.setLineDash([6, 3]); ctx.stroke(); ctx.setLineDash([]);
      }
      // ---- hover
      if (!isSnapshot && this.hover) {
        const hv = this.hover;
        if (hv.kind === 'link') { path([hv.l]); ctx.strokeStyle = st.select; ctx.globalAlpha = 0.55; ctx.lineWidth = this.pipeWidth(g.diam[hv.l], v.s) + 6; ctx.stroke(); ctx.globalAlpha = 1; }
        else {
          const sx = hv.kind === 'node' ? X(g.x[hv.i]) : hv.sx, sy = hv.kind === 'node' ? Y(g.y[hv.i]) : hv.sy;
          ctx.strokeStyle = st.select; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, (hv.r || 5) + 3, 0, Math.PI * 2); ctx.stroke();
        }
      }
      this._scaleBar(ctx, w, h, v, st);
      if (!isSnapshot) this.hits = hits;
    }
    _midpoint(l, X, Y) {
      const pts = this.linkPoints(l);
      const n = pts.length / 2;
      let total = 0;
      const seg = [];
      for (let k = 0; k + 1 < n; k++) { const sl = Math.hypot(X(pts[2 * k + 2]) - X(pts[2 * k]), Y(pts[2 * k + 3]) - Y(pts[2 * k + 1])); seg.push(sl); total += sl; }
      if (total <= 0) return null;
      let acc = 0;
      for (let k = 0; k < seg.length; k++) {
        if (acc + seg[k] >= total / 2) {
          const t = seg[k] ? (total / 2 - acc) / seg[k] : 0;
          const ax = X(pts[2 * k]), ay = Y(pts[2 * k + 1]), bx = X(pts[2 * k + 2]), by = Y(pts[2 * k + 3]);
          return { x: ax + t * (bx - ax), y: ay + t * (by - ay), ang: Math.atan2(by - ay, bx - ax), len: total };
        }
        acc += seg[k];
      }
      return null;
    }
    _grid(ctx, w, h, v, st, X, Y, vx0, vx1, vy0, vy1) {
      const target = 90 / v.s;
      const steps = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000];
      const sp = steps.find(s => s >= target) || 50000;
      const major = sp * (sp === 250 || sp === 2500 || sp === 25000 ? 4 : 5);
      ctx.lineWidth = 1;
      for (const [step, col] of [[sp, st.grid], [major, st.gridMajor]]) {
        ctx.strokeStyle = col; ctx.beginPath();
        for (let x = Math.ceil(vx0 / step) * step; x <= vx1; x += step) { const sx = Math.round(X(x)) + 0.5; ctx.moveTo(sx, 0); ctx.lineTo(sx, h); }
        for (let y = Math.ceil(vy0 / step) * step; y <= vy1; y += step) { const sy = Math.round(Y(y)) + 0.5; ctx.moveTo(0, sy); ctx.lineTo(w, sy); }
        ctx.stroke();
      }
    }
    /** is a reference layer drawn on this map? Some belong to one set of horizons (the status quo zones to the status quo maps) */
    layerOn(L) { return !L.horizons || L.horizons.includes(this.scen || 'sq'); }
    _layers(ctx, w, h, st, X, Y, inView, v) {
      const jobs = [];
      const tone = (c) => st.dark ? mix(c, '#ffffff', 0.38) : c;
      const shade = (c) => lineShade(c, st.dark);
      const zoneMode = this.mode === 'zone';
      const zp = this.zonePalette || null;
      const focus = this.focusCat !== null && this.focusCat !== undefined ? this.focusCat : null;
      const picked = focus !== null && zp && zp.polys ? zp.polys.get(focus) || null : null;
      for (const L of this.layers || []) {
        if (!this.layerOn(L)) continue;
        if (L.kind === 'dots') { this._dots(ctx, w, h, st, L, v, tone); continue; }
        if (!L.feats || !L.feats.length || L.kind === 'point') continue;
        if (L.feats.length > 3000 && v.s < 0.12) continue; // dense layers only when zoomed in
        const base = L.color || '#8a6d3b';
        // distribution zones in the zone colour mode are drawn as the masterplan drawings show them: tinted areas in the
        // zone's colour with a crisp boundary; a zone picked in the legend stands out and the others fall back
        const zoneFill = !!L.zone && L.kind === 'polygon' && zoneMode;
        const band = L.kind === 'line' && L.lineStyle === 'band';
        // works drawn as bands around the model's pipes belong to the zone colours (as on the drawings); in the other colour
        // modes (pressure, velocity, supply …) their colours would read as classes of those modes, so they are left out
        if (band && !zoneMode) continue;
        // features grouped by colour (a layer can be coloured by an attribute, e.g. PRV status) and how they are drawn
        const groups = new Map();
        const lineLabels = new Map();
        for (const f of L.feats) {
          const b = f.b;
          if (!inView(b[0], b[1], b[2], b[3])) continue;
          const c0 = (L.colorOf && L.colorOf(f)) || base;
          const state = zoneFill && picked ? (picked.has(L.nameOf ? L.nameOf(f) : '') ? 1 : -1) : 0;
          const wd = band ? Math.round(this.pipeWidth(L.widthOf ? L.widthOf(f) : 200, v.s) * 2) / 2 : 0;
          const key = c0 + '|' + state + '|' + wd;
          let g = groups.get(key);
          if (!g) { g = { c0, state, wd, list: [] }; groups.set(key, g); }
          g.list.push(f);
          // feature labels: polygons large enough on screen, placed well inside the area
          if (L.label && L.kind === 'polygon' && state >= 0 && (b[2] - b[0]) * v.s > 90 && (b[3] - b[1]) * v.s > 26) {
            const t = L.label(f);
            if (t) { const p = labelPoint(f); jobs.push({ text: t, x: X(p[0]), y: Y(p[1]) + 4, col: shade(c0), size: L.zone ? 11.5 : 11, align: 'center', bold: !!L.zone }); }
          }
          // line labels (e.g. masterplan item numbers) when zoomed in: one per text, on its longest piece in view
          if (L.label && L.kind === 'line' && v.s > 0.05) {
            const t = L.label(f);
            if (!t) continue;
            for (const r of f.r) {
              const n = r.length / 2;
              let len = 0;
              for (let k = 1; k < n; k++) len += Math.hypot(r[2 * k] - r[2 * k - 2], r[2 * k + 1] - r[2 * k - 1]);
              const px = len * v.s;
              const o = lineLabels.get(t);
              if (px > 70 && (!o || px > o.px)) lineLabels.set(t, { px, r, len, col: shade(c0) });
            }
          }
        }
        for (const [t, o] of lineLabels) {
          // the middle of the piece
          const r = o.r, n = r.length / 2;
          let acc = 0;
          for (let k = 1; k < n; k++) {
            const sl = Math.hypot(r[2 * k] - r[2 * k - 2], r[2 * k + 1] - r[2 * k - 1]);
            if (acc + sl >= o.len / 2) {
              const q = sl ? (o.len / 2 - acc) / sl : 0;
              const x = r[2 * k - 2] + q * (r[2 * k] - r[2 * k - 2]), y = r[2 * k - 1] + q * (r[2 * k + 1] - r[2 * k - 1]);
              if (inView(x, y, x, y)) jobs.push({ text: t, x: X(x) + 8, y: Y(y) - 6, col: o.col, size: 10.5, align: 'left', bold: true });
              break;
            }
            acc += sl;
          }
        }
        const outline = L.kind === 'polygon' && (L.style === 'outline' || L.style === 'dashed');
        const dash = L.kind === 'line' ? (L.lineStyle === 'solid' ? [] : [8, 4]) : L.style === 'dashed' ? [10, 5] : [];
        // groups drawn in order: dimmed zones first, the picked one last
        for (const g of [...groups.values()].sort((a, b) => a.state - b.state)) {
          const list = g.list, col = tone(g.c0), lc = shade(g.c0);
          ctx.beginPath();
          for (const f of list) for (const r of f.r) {
            const n = r.length / 2;
            if (n < 2) continue;
            ctx.moveTo(X(r[0]), Y(r[1]));
            for (let k = 1; k < n; k++) ctx.lineTo(X(r[2 * k]), Y(r[2 * k + 1]));
            if (L.kind === 'polygon') ctx.closePath();
          }
          ctx.lineJoin = 'round'; ctx.lineCap = 'round';
          if (zoneFill) {
            if (g.state >= 0) { ctx.fillStyle = st.dark ? col : g.c0; ctx.globalAlpha = g.state > 0 ? (st.dark ? 0.26 : 0.34) : (st.dark ? 0.13 : 0.2); ctx.fill('evenodd'); }
            ctx.setLineDash(L.style === 'dashed' ? [10, 5] : []);
            ctx.globalAlpha = g.state < 0 ? 0.25 : 0.55; ctx.strokeStyle = st.casing; ctx.lineWidth = g.state > 0 ? 5.4 : 3.8; ctx.stroke();
            ctx.globalAlpha = g.state < 0 ? 0.4 : 0.95; ctx.strokeStyle = lc; ctx.lineWidth = g.state > 0 ? 2.8 : 1.6; ctx.stroke();
          } else if (L.kind === 'polygon' && !outline) {
            ctx.fillStyle = col; ctx.globalAlpha = Number.isFinite(L.fillAlpha) ? L.fillAlpha * (st.dark ? 0.8 : 1) : (st.dark ? 0.1 : 0.07); ctx.fill('evenodd');
            ctx.setLineDash([]); ctx.strokeStyle = lc; ctx.lineWidth = 1.2; ctx.globalAlpha = st.dark ? 0.8 : 0.75; ctx.stroke();
          } else if (outline) {
            // zone boundaries: a soft halo under a crisp line, so they read over the pipes
            ctx.setLineDash(dash); ctx.globalAlpha = 0.55; ctx.strokeStyle = st.casing; ctx.lineWidth = 4.2; ctx.stroke();
            ctx.globalAlpha = 0.95; ctx.strokeStyle = lc; ctx.lineWidth = 1.9; ctx.stroke();
            if (L.tint) { ctx.setLineDash([]); ctx.fillStyle = col; ctx.globalAlpha = st.dark ? 0.06 : 0.045; ctx.fill('evenodd'); }
          } else if (band) {
            // works on model pipes: a translucent band in the work's colour around the pipe it follows
            ctx.setLineDash([]); ctx.strokeStyle = col; ctx.lineWidth = g.wd + 5; ctx.globalAlpha = st.dark ? 0.5 : 0.55; ctx.stroke();
          } else {
            ctx.setLineDash(dash); ctx.strokeStyle = lc; ctx.lineWidth = 2.2; ctx.globalAlpha = 0.95; ctx.stroke();
          }
          ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.lineCap = 'butt';
        }
      }
      return jobs;
    }
    /** dense point layers (e.g. dwellings): a density shading when zoomed out, individual dots when zoomed in */
    _dots(ctx, w, h, st, L, v, tone) {
      const s = v.s, n = L.n, X0 = w / 2 - v.cx * s, Y0 = h / 2 + v.cy * s;
      const vx0 = v.cx - w / 2 / s, vx1 = v.cx + w / 2 / s, vy0 = v.cy - h / 2 / s, vy1 = v.cy + h / 2 / s;
      if (s < 0.06) {
        const cs = 4, gw = Math.ceil(w / cs), gh = Math.ceil(h / cs);
        const grid = new Uint16Array(gw * gh);
        let mx = 0;
        for (let j = 0; j < n; j++) {
          const x = L.x[j], y = L.y[j];
          if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
          const gx = ((X0 + x * s) / cs) | 0, gy = ((Y0 - y * s) / cs) | 0;
          if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) continue;
          const c = ++grid[gy * gw + gx]; if (c > mx) mx = c;
        }
        if (!mx) return;
        ctx.fillStyle = tone(L.color || '#e0a100');
        const lm = Math.log(1 + Math.max(4, mx));
        const lev = 6, rects = Array.from({ length: lev }, () => []);
        for (let k = 0; k < grid.length; k++) { const c = grid[k]; if (c) rects[Math.min(lev - 1, Math.floor(lev * Math.log(1 + c) / lm))].push(k); }
        for (let q = 0; q < lev; q++) {
          if (!rects[q].length) continue;
          ctx.globalAlpha = (st.dark ? 0.1 : 0.08) + (st.dark ? 0.38 : 0.32) * (q + 1) / lev;
          ctx.beginPath();
          for (const k of rects[q]) ctx.rect((k % gw) * cs, ((k / gw) | 0) * cs, cs, cs);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        return;
      }
      const r = s < 0.15 ? 1.1 : s < 0.5 ? 1.6 : Math.min(3, 1.4 + s);
      const q = L.colorIdx >= 0 ? L.colorIdx : -1, nf = L.nf || 0;
      const cols = (L.dotColors || []).map(c => tone(c || L.color || '#e0a100'));
      const buckets = q >= 0 ? cols.map(() => []) : [[]];
      for (let j = 0; j < n; j++) {
        const x = L.x[j], y = L.y[j];
        if (x < vx0 || x > vx1 || y < vy0 || y > vy1) continue;
        buckets[q >= 0 ? L.codes[j * nf + q] : 0].push(j);
      }
      ctx.globalAlpha = st.dark ? 0.85 : 0.75;
      buckets.forEach((list, k) => {
        if (!list.length) return;
        ctx.fillStyle = q >= 0 ? cols[k] : tone(L.color || '#e0a100');
        ctx.beginPath();
        for (const j of list) ctx.rect(X0 + L.x[j] * s - r, Y0 - L.y[j] * s - r, 2 * r, 2 * r);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    }
    /** point layers sit on top of the network: a diamond with a halo ring, labelled with the feature or layer name */
    _layerPoints(ctx, w, h, st, X, Y, v) {
      const jobs = [];
      for (const L of this.layers || []) {
        if (L.kind !== 'point' || !L.feats || !this.layerOn(L)) continue;
        const many = L.feats.length > 30;
        const sym = L.symbol || 'diamond';
        for (const f of L.feats) for (const r of f.r) {
          const sx = X(r[0]), sy = Y(r[1]);
          if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
          const c0 = (L.colorOf && L.colorOf(f)) || L.color || '#8a6d3b';
          const col = st.dark ? mix(c0, '#ffffff', 0.38) : c0;
          const sz = v.s < 0.02 ? (many ? 3.6 : 6) : many ? Math.min(7.5, 4.2 + v.s * 2.5) : 9;
          if (sym === 'valve') {
            // boundary valve: a filled bow-tie lying along the pipe it sits on
            bowtie(ctx, sx, sy, -this._featAngle(f, r[0], r[1]), sz, col, st.casing, true);
          } else if (sym === 'target') {
            // critical / monitoring point: ring with cross-hairs
            const k = sz * 0.95;
            const shape = () => { ctx.beginPath(); ctx.arc(sx, sy, k, 0, Math.PI * 2); ctx.moveTo(sx - k * 1.7, sy); ctx.lineTo(sx - k * 0.45, sy); ctx.moveTo(sx + k * 0.45, sy); ctx.lineTo(sx + k * 1.7, sy); ctx.moveTo(sx, sy - k * 1.7); ctx.lineTo(sx, sy - k * 0.45); ctx.moveTo(sx, sy + k * 0.45); ctx.lineTo(sx, sy + k * 1.7); };
            shape(); ctx.lineCap = 'round'; ctx.lineWidth = 4.2; ctx.strokeStyle = st.casing; ctx.stroke();
            shape(); ctx.lineWidth = 1.9; ctx.strokeStyle = col; ctx.stroke();
            ctx.beginPath(); ctx.arc(sx, sy, 1.9, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
          } else {
            if (!many) { ctx.beginPath(); ctx.arc(sx, sy, sz + 5, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.globalAlpha = 0.45; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1; }
            ctx.beginPath(); ctx.moveTo(sx, sy - sz); ctx.lineTo(sx + sz * 0.85, sy); ctx.lineTo(sx, sy + sz); ctx.lineTo(sx - sz * 0.85, sy); ctx.closePath();
            ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = st.casing; ctx.stroke(); ctx.fillStyle = col; ctx.fill();
            ctx.beginPath(); ctx.arc(sx, sy, many ? 1.4 : 2.2, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
          }
          this._pointHits.push({ kind: 'feature', layer: L, f, sx, sy, r: sz + 3 });
          if (many ? v.s > 0.22 : v.s > 0.015) { const t = L.label ? L.label(f) : (many ? '' : L.name); if (t) jobs.push({ text: t, x: sx + sz + 6, y: sy + 4, col, size: many ? 10.5 : 11.5, align: 'left' }); }
        }
      }
      return jobs;
    }
    /** direction of the model pipe nearest to a point feature (cached per network) */
    _featAngle(f, x, y) {
      if (!this.geo) return 0;
      if (!this._angCache || this._angCache.geo !== this.geo) this._angCache = { geo: this.geo, map: new WeakMap() };
      let a = this._angCache.map.get(f);
      if (a === undefined) {
        a = 0;
        const lk = this.nearestLink(x, y, 60);
        if (lk) {
          const pts = this.linkPoints(lk.l);
          let bd = Infinity;
          for (let k = 0; k + 3 < pts.length; k += 2) { const d = segDist(x, y, pts[k], pts[k + 1], pts[k + 2], pts[k + 3]); if (d < bd) { bd = d; a = Math.atan2(pts[k + 3] - pts[k + 1], pts[k + 2] - pts[k]); } }
        }
        this._angCache.map.set(f, a);
      }
      return a;
    }
    _scaleBar(ctx, w, h, v, st) {
      const target = 110 / v.s;
      const pow = Math.pow(10, Math.floor(Math.log10(target)));
      const nice = [1, 2, 5, 10].map(k => k * pow).filter(k => k <= target).pop() || pow;
      const px = nice * v.s;
      const x0 = 16, y0 = h - 18, seg = px / 4;
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = k % 2 ? (st.dark ? '#08131b' : '#ffffff') : st.fg;
        ctx.fillRect(x0 + k * seg, y0 - 5, seg, 5);
      }
      ctx.lineWidth = 1; ctx.strokeStyle = st.fg; ctx.strokeRect(x0 + 0.5, y0 - 5.5, px, 5);
      ctx.font = '600 11px Barlow, "Segoe UI", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const txt = nice >= 1000 ? (nice / 1000) + ' km' : nice + ' m';
      ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = st.halo; ctx.strokeText(txt, x0 + px + 7, y0); ctx.fillStyle = st.fg; ctx.fillText(txt, x0 + px + 7, y0);
      const nx = w - 26, ny = 32;
      ctx.beginPath(); ctx.moveTo(nx, ny - 14); ctx.lineTo(nx + 7, ny + 7); ctx.lineTo(nx, ny + 2); ctx.closePath(); ctx.fillStyle = st.fg; ctx.fill();
      ctx.beginPath(); ctx.moveTo(nx, ny - 14); ctx.lineTo(nx - 7, ny + 7); ctx.lineTo(nx, ny + 2); ctx.closePath(); ctx.strokeStyle = st.fg; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.font = '700 11px Barlow, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('N', nx, ny + 19);
    }

    /** render a snapshot (for reports) centred on (x, y); returns a canvas */
    snapshot(x, y, halfWidthM, wpx, hpx, style) {
      const cv = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(wpx * 2, hpx * 2) : Object.assign(document.createElement('canvas'), { width: wpx * 2, height: hpx * 2 });
      const ctx = cv.getContext('2d');
      const view = { cx: x, cy: y, s: Math.min(wpx, hpx) / (2 * halfWidthM) };
      this.draw({ ctx, w: wpx, h: hpx, view, dpr: 2, style: typeof style === 'string' ? style : 'drawing' });
      return cv;
    }

    // ------------------------------------------------------------ interaction
    _controls() {
      const parent = this.c.parentElement;
      if (!parent) return;
      const box = document.createElement('div');
      box.className = 'mapctl';
      const mk = (txt, title, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); box.append(b); return b; };
      mk('+', 'Zoom in', () => this.zoomBy(1.8));
      mk('−', 'Zoom out', () => this.zoomBy(1 / 1.8));
      mk('⤢', 'Show the whole network', () => this.fit());
      mk('◐', 'Switch between the control-room and drawing styles', () => { this.setStyle(this.styleName === 'scada' ? 'drawing' : 'scada'); if (this.onStyle) this.onStyle(this.styleName); });
      parent.append(box);
      this.tip = document.createElement('div');
      this.tip.className = 'maptip'; this.tip.hidden = true;
      parent.append(this.tip);
    }
    _showTip(hit, px, py) {
      if (!this.tip) return;
      const content = hit && this.tooltip ? this.tooltip(hit) : null;
      if (!content) { this.tip.hidden = true; return; }
      this.tip.replaceChildren();
      const t = document.createElement('div'); t.className = 'tt'; t.textContent = content.title; this.tip.append(t);
      if (content.sub) { const u = document.createElement('div'); u.className = 'ts'; u.textContent = content.sub; this.tip.append(u); }
      for (const [k, val] of content.rows || []) {
        const r = document.createElement('div'); r.className = 'tr';
        const a = document.createElement('span'); a.textContent = k;
        const b = document.createElement('b'); b.textContent = val;
        r.append(a, b); this.tip.append(r);
      }
      this.tip.hidden = false;
      const tw = this.tip.offsetWidth, th = this.tip.offsetHeight;
      let left = px + 16, top = py + 16;
      if (left + tw > this.w - 6) left = px - tw - 16;
      if (top + th > this.h - 6) top = py - th - 16;
      this.tip.style.left = Math.max(6, left) + 'px'; this.tip.style.top = Math.max(6, top) + 'px';
    }
    _bind() {
      const c = this.c;
      let drag = null, moved = false, pinch = null, hoverRaf = 0;
      c.addEventListener('pointerdown', (e) => {
        if (!this.geo) return;
        try { c.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        drag = { x: e.clientX, y: e.clientY, cx: this.view.cx, cy: this.view.cy, id: e.pointerId };
        moved = false;
        cancelAnimationFrame(this._anim || 0);
        if (this.tip) this.tip.hidden = true;
      });
      c.addEventListener('pointermove', (e) => {
        if (drag && !pinch && e.pointerId === drag.id) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; c.style.cursor = 'grabbing'; }
          if (moved) { this.view.cx = drag.cx - dx / this.view.s; this.view.cy = drag.cy + dy / this.view.s; this._schedule(); }
          return;
        }
        if (e.pointerType === 'touch' || !this.geo) return;
        const r = c.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        cancelAnimationFrame(hoverRaf);
        hoverRaf = requestAnimationFrame(() => {
          const hit = this.hitTest(px, py);
          const same = (a, b) => a && b && a.kind === b.kind && a.i === b.i && a.l === b.l && a.t === b.t && a.s === b.s && a.v === b.v && a.m === b.m;
          if (!same(hit, this.hover) && (hit || this.hover)) { this.hover = hit; this.draw(); }
          c.style.cursor = this.pickMode ? 'crosshair' : hit ? 'pointer' : 'grab';
          this._showTip(this.pickMode ? null : hit, px, py);
        });
      });
      c.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.draw(); } if (this.tip) this.tip.hidden = true; });
      const up = (e) => {
        if (drag && !moved && !pinch && this.onClick) {
          const r = c.getBoundingClientRect();
          const px = e.clientX - r.left, py = e.clientY - r.top;
          const [x, y] = this.toWorld(px, py);
          const hit = this.hitTest(px, py);
          this.onClick({ x, y, hit, node: this.nearestNode(x, y), link: this.nearestLink(x, y, 12 / this.view.s) });
        }
        drag = null; c.style.cursor = this.pickMode ? 'crosshair' : 'grab';
        if (moved) this._emitView();
      };
      c.addEventListener('pointerup', up);
      c.addEventListener('pointercancel', () => { drag = null; });
      c.addEventListener('dblclick', (e) => {
        if (!this.geo) return;
        const r = c.getBoundingClientRect();
        this.zoomBy(2.2, e.clientX - r.left, e.clientY - r.top);
      });
      c.addEventListener('wheel', (e) => {
        if (!this.geo) return;
        e.preventDefault();
        cancelAnimationFrame(this._anim || 0);
        const r = c.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        const [wx, wy] = this.toWorld(px, py);
        const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
        this.view.s = Math.min(60, Math.max(0.0005, this.view.s * f));
        this.view.cx = wx - (px - this.w / 2) / this.view.s;
        this.view.cy = wy + (py - this.h / 2) / this.view.s;
        if (this.tip) this.tip.hidden = true;
        this._schedule();
        clearTimeout(this._wheelT); this._wheelT = setTimeout(() => this._emitView(), 250);
      }, { passive: false });
      // touch pinch
      const touches = new Map();
      c.addEventListener('touchstart', (e) => {
        for (const t of e.changedTouches) touches.set(t.identifier, t);
        if (touches.size === 2) {
          const [a, b] = [...touches.values()];
          pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s: this.view.s };
        }
      }, { passive: true });
      c.addEventListener('touchmove', (e) => {
        for (const t of e.changedTouches) touches.set(t.identifier, t);
        if (pinch && touches.size === 2) {
          const [a, b] = [...touches.values()];
          const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
          this.view.s = Math.min(60, Math.max(0.0005, pinch.s * d / pinch.d));
          this._schedule();
        }
      }, { passive: true });
      const tend = (e) => { for (const t of e.changedTouches) touches.delete(t.identifier); if (touches.size < 2) pinch = null; };
      c.addEventListener('touchend', tend, { passive: true });
      c.addEventListener('touchcancel', tend, { passive: true });
      if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.resize()).observe(c);
    }
    _schedule() {
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; this.draw(); });
    }
  }

  // ------------------------------------------------------------ symbol helpers
  function bowtie(ctx, x, y, ang, sz, fill, edge, filled) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(-sz, -sz * 0.62); ctx.lineTo(-sz, sz * 0.62); ctx.lineTo(0, 0); ctx.closePath();
    ctx.moveTo(sz, -sz * 0.62); ctx.lineTo(sz, sz * 0.62); ctx.lineTo(0, 0); ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = edge; ctx.stroke();
    ctx.fillStyle = fill; ctx.fill();
    if (!filled) { ctx.lineWidth = 1.2; ctx.strokeStyle = fill; ctx.stroke(); }
    ctx.restore();
  }
  function diamond(ctx, x, y, sz, fill, edge) {
    ctx.beginPath(); ctx.moveTo(x, y - sz); ctx.lineTo(x + sz, y); ctx.lineTo(x, y + sz); ctx.lineTo(x - sz, y); ctx.closePath();
    ctx.lineWidth = 2.5; ctx.strokeStyle = edge; ctx.stroke(); ctx.fillStyle = fill; ctx.fill();
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function waves(ctx, x, y, w, amp, col, lw) {
    ctx.beginPath();
    const n = 3, step = w / n;
    ctx.moveTo(x, y);
    for (let k = 0; k < n; k++) ctx.quadraticCurveTo(x + step * (k + 0.5), y + (k % 2 ? amp : -amp), x + step * (k + 1), y);
    ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.lineCap = 'round'; ctx.stroke();
  }
  function reservoirSymbol(ctx, x, y, size, st, planned, small) {
    const s = small ? size * 0.75 : size;
    const w = s * 1.5, h = s * 1.05, x0 = x - w / 2, y0 = y - h / 2;
    roundRect(ctx, x0 - 2, y0 - 2, w + 4, h + 4, 5); ctx.fillStyle = st.casing; ctx.fill();
    roundRect(ctx, x0, y0, w, h, 4);
    if (planned) {
      ctx.setLineDash([3, 2]); ctx.lineWidth = 1.6; ctx.strokeStyle = st.tankStroke;
      ctx.fillStyle = st.dark ? 'rgba(95,212,234,0.08)' : 'rgba(14,58,90,0.08)'; ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
    } else {
      ctx.fillStyle = st.tankFill; ctx.fill();
      if (st.glow) { ctx.save(); ctx.shadowColor = st.tankStroke; ctx.shadowBlur = 8; ctx.lineWidth = 1.4; ctx.strokeStyle = st.tankStroke; ctx.stroke(); ctx.restore(); }
      else { ctx.lineWidth = 1.2; ctx.strokeStyle = st.tankStroke; ctx.stroke(); }
    }
    waves(ctx, x0 + w * 0.16, y0 + h * 0.42, w * 0.68, h * 0.1, planned ? st.tankStroke : st.water, Math.max(1.2, s * 0.09));
    waves(ctx, x0 + w * 0.16, y0 + h * 0.68, w * 0.68, h * 0.1, planned ? st.tankStroke : st.water, Math.max(1.2, s * 0.09));
  }
  function towerSymbol(ctx, x, y, size, st, planned) {
    const s = size * 0.9;
    ctx.lineCap = 'round';
    const legs = () => { ctx.beginPath(); ctx.moveTo(x, y + s * 0.15); ctx.lineTo(x, y + s * 0.85); ctx.moveTo(x - s * 0.35, y + s * 0.85); ctx.lineTo(x + s * 0.35, y + s * 0.85); };
    legs(); ctx.strokeStyle = st.casing; ctx.lineWidth = 5; ctx.stroke();
    legs(); ctx.strokeStyle = st.tankStroke; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.62, y - s * 0.62); ctx.lineTo(x + s * 0.62, y - s * 0.62); ctx.lineTo(x + s * 0.32, y + s * 0.18); ctx.lineTo(x - s * 0.32, y + s * 0.18); ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = st.casing; ctx.stroke();
    if (planned) ctx.setLineDash([3, 2]); else { ctx.fillStyle = st.towerFill; ctx.fill(); }
    ctx.lineWidth = 1.5; ctx.strokeStyle = st.tankStroke; ctx.stroke(); ctx.setLineDash([]);
    waves(ctx, x - s * 0.4, y - s * 0.3, s * 0.8, s * 0.08, planned ? st.tankStroke : st.water, Math.max(1.1, s * 0.08));
  }
  function bulkSymbol(ctx, x, y, size, st) {
    const r = size * 0.62;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; const px = x + r * Math.cos(a), py = y + r * Math.sin(a); if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = st.casing; ctx.stroke();
    ctx.fillStyle = st.bulk; ctx.fill();
    ctx.fillStyle = st.dark ? '#061016' : '#ffffff'; ctx.font = `800 ${Math.round(r * 1.05)}px Barlow, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('B', x, y + 0.5);
  }
  function sitePin(ctx, x, y, col, st, text, free) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - 4, y - 8, x - 10, y - 13, x - 10, y - 20);
    ctx.arc(x, y - 20, 10, Math.PI, 0);
    ctx.bezierCurveTo(x + 10, y - 13, x + 4, y - 8, x, y);
    ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.6; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y - 20, 4, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    if (text) label(ctx, text, x + 13, y - 22, st, free, 12, 'left', true, null, null, true);
  }
  /** text with a halo, placed only where it does not collide with earlier labels */
  function label(ctx, text, x, y, st, free, size, align, bold, sub, color, plate) {
    if (!text) return false;
    ctx.font = `${bold ? 700 : 600} ${size}px Barlow, "Segoe UI", sans-serif`;
    const tw = ctx.measureText(text).width;
    let sw = 0;
    if (sub) { ctx.font = `500 ${size - 2}px Barlow, "Segoe UI", sans-serif`; sw = ctx.measureText(sub).width; }
    const bw = Math.max(tw, sw);
    const x0 = align === 'left' ? x : x - bw / 2;
    const box = [x0 - 2, y - size - 1, x0 + bw + 2, y + (sub ? size + 1 : 3)];
    if (free && !free(box)) return false;
    ctx.textAlign = align === 'left' ? 'left' : 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `${bold ? 700 : 600} ${size}px Barlow, "Segoe UI", sans-serif`;
    // a solid plate behind the text where lines must not show between the words (the site label)
    if (plate) { ctx.fillStyle = st.halo; ctx.beginPath(); const r = 4, bx = box[0] - 3, by = box[1] - 1, bwid = box[2] - box[0] + 6, bh = box[3] - box[1] + 2; ctx.moveTo(bx + r, by); ctx.arcTo(bx + bwid, by, bx + bwid, by + bh, r); ctx.arcTo(bx + bwid, by + bh, bx, by + bh, r); ctx.arcTo(bx, by + bh, bx, by, r); ctx.arcTo(bx, by, bx + bwid, by, r); ctx.closePath(); ctx.fill(); }
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = st.halo; ctx.strokeText(text, x, y); ctx.fillStyle = color || st.label; ctx.fillText(text, x, y);
    if (sub) {
      ctx.font = `500 ${size - 2}px Barlow, "Segoe UI", sans-serif`;
      ctx.strokeText(sub, x, y + size - 1); ctx.fillStyle = st.fgMuted; ctx.fillText(sub, x, y + size - 1);
    }
    return true;
  }
  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const L = dx * dx + dy * dy;
    let t = L ? ((px - x1) * dx + (py - y1) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  const api = { NetMap, pressureColor, velocityColor, diameterColor, ratioColor, hashColor, mix, STYLES, lab, labHex, deltaE, lineShade };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NetMapLib = api;
})(typeof self !== 'undefined' ? self : this);

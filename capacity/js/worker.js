/*
 * worker.js - hydraulic engine worker (one per model).
 * Loads a hydraulic model file (.wlz), converts it to EPANET, runs the baseline
 * extended-period simulation and per-request analyses.
 */
/* global importScripts, EpanetEngine, Archive, ModelDB, HydroAnalysis, EPANET_WASM_B64 */
'use strict';
importScripts('epanet-bin.js', 'epanet-wasm.js', 'archive.js', 'model-db.js', 'hydro-analysis.js', 'stages.js');

const C = EpanetEngine.C;
let eng = null;
const M = {};   // loaded models by id

function post(msg, transfer) { self.postMessage(msg, transfer || []); }
function progress(id, task, frac, text) { post({ type: 'progress', id, task, frac, text }); }

function b64ToBytes(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

let engineNote = '';
async function ensureEngine() {
  if (eng) return eng;
  try {
    if (typeof WebAssembly === 'undefined') throw new Error('WebAssembly is not available');
    eng = await EpanetEngine.create(b64ToBytes(EPANET_WASM_B64));
  } catch (e) {
    // WebAssembly blocked (e.g. by a content security policy): use the JavaScript build of the same engine
    importScripts('epanet-asm.js');
    eng = EpanetEngine.createFromAsm(self.EpanetAsmFactory);
    engineNote = 'WebAssembly was not available (' + String(e && e.message || e).slice(0, 120) + '); the slower JavaScript build of the engine is used.';
  }
  return eng;
}

/** Group storage nodes into reservoir complexes (same site, same top water level). */
function reservoirComplexes(model, live) {
  const tanks = model.tanks.filter(t => t.type !== 'BULK' && !t.supply && t.area > 0 && live.has(t.id));
  const twl = (t) => t.bottom + t.maxLevel;
  const groups = [];
  for (const t of tanks) {
    let g = groups.find(g => g.tanks.some(u => Math.hypot(u.x - t.x, u.y - t.y) < 500 && Math.abs(twl(u) - twl(t)) < 3));
    if (!g) { g = { tanks: [] }; groups.push(g); }
    g.tanks.push(t);
  }
  return groups.map((g, k) => {
    const names = g.tanks.map(t => t.name);
    // common name prefix ("Brandkop", "Longridge", "Arboretum")
    let base = names[0].replace(/\s*(No\.?\s*\d+|\d+|Old|New\d*|\(.*\))\s*$/i, '').trim();
    for (const n of names) if (!n.toLowerCase().startsWith(base.toLowerCase())) { base = names.join(' / '); break; }
    const vol = g.tanks.reduce((a, t) => a + (t.volumeMl || 0), 0);
    return {
      key: 'RC' + k, name: base || names[0], tanks: g.tanks.map(t => t.id), tankNames: names,
      volumeMl: vol, twl: Math.max(...g.tanks.map(twl)), type: g.tanks.some(t => t.type === 'TOWER') ? 'Tower' : 'Reservoir',
      x: g.tanks[0].x, y: g.tanks[0].y
    };
  });
}

function pickTopologyArrays(m) {
  const { topo, model, p } = m;
  const nN = topo.nN, nL = topo.nL;
  const byNode = new Map(model.nodes.map(n => [n.id, n]));
  const byTank = new Map(model.tanks.map(t => [t.id, t]));
  const x = new Float64Array(nN), y = new Float64Array(nN), elev = new Float32Array(nN), aadd = new Float32Array(nN);
  const zone = new Array(nN), fzone = new Array(nN), estEl = new Uint8Array(nN);
  for (let i = 0; i < nN; i++) {
    const id = topo.ids[i];
    const n = byNode.get(id) || byTank.get(id);
    x[i] = n ? n.x : 0; y[i] = n ? n.y : 0;
    elev[i] = p.getNode(i + 1, C.ELEVATION);
    aadd[i] = byNode.get(id) ? byNode.get(id).demand : 0;
    zone[i] = n ? (n.zone || '') : ''; fzone[i] = n ? (n.futureZone || '') : '';
    estEl[i] = n && n.elevEstimated ? 1 : 0;
  }
  const diam = new Float32Array(nL), len = new Float32Array(nL), status = new Int8Array(nL);
  const vstart = new Int32Array(nL + 1);
  const verts = [];
  const pipeBy = new Map(model.pipes.map(q => [q.id, q]));
  const linkInfo = new Array(nL);
  for (let k = 0; k < nL; k++) {
    const id = topo.lids[k];
    diam[k] = p.getLink(k + 1, C.DIAMETER);
    len[k] = p.getLink(k + 1, C.LENGTH);
    status[k] = p.getLink(k + 1, C.INITSTATUS);
    vstart[k] = verts.length / 2;
    const pp = pipeBy.get(id);
    if (pp) { for (const v of pp.verts) verts.push(v[0], v[1]); linkInfo[k] = { mp: pp.mpItem || '', material: pp.material || '', zone: pp.zone || '', fzone: pp.futureZone || '', name: pp.name || '', comment: pp.comment || '', d0: pp.diameter, exists: pp.exists }; }
    else linkInfo[k] = null;
  }
  vstart[nL] = verts.length / 2;
  // dead (removed) pipes for display only
  const live = new Set(topo.ids);
  const dead = [];
  const pos = (id) => byNode.get(id) || byTank.get(id);
  for (const q of model.pipes) {
    if (live.has(q.from) && live.has(q.to)) continue;
    const a = pos(q.from), b = pos(q.to);
    if (!a || !b) continue;
    dead.push([a.x, a.y, ...q.verts.flat(), b.x, b.y]);
  }
  return { nN, nL, ids: topo.ids, type: Array.from(topo.type), lids: topo.lids, ltype: Array.from(topo.ltype),
    from: topo.from, to: topo.to, x, y, elev, aadd, zone, fzone, estEl, diam, len, status, vstart, verts: new Float64Array(verts), linkInfo, dead };
}

/**
 * Approved developments added to the model before it is converted: their layout pipes (a pipe end at an existing
 * junction joins it; otherwise a new junction is made, its ground level interpolated from the nearest junctions)
 * and their demand, spread over their erven at the nearest junctions.
 * overlays: [{ id, label, pipes: [{ pts: [[x, y], ...], d (mm), material }], points: [{ x, y, q (l/s AADD) }] }]
 */
const SNAP_M = 25;
function applyOverlays(model, overlays) {
  const out = [];
  if (!overlays || !overlays.length) return out;
  const cell = 100, grid = new Map();
  const keyOf = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  const addToGrid = (n) => { const k = keyOf(n.x, n.y); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(n); };
  for (const n of model.nodes) if (Number.isFinite(n.x) && Number.isFinite(n.y) && n.elev !== null) addToGrid(n);
  const nearest = (x, y, maxD, filter) => {
    const r = Math.ceil(maxD / cell), cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let best = null, bd = maxD;
    for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
      for (const n of grid.get(i + ',' + j) || []) { if (filter && !filter(n)) continue; const d = Math.hypot(n.x - x, n.y - y); if (d <= bd) { bd = d; best = n; } }
    }
    return best ? { n: best, d: bd } : null;
  };
  // ground level of a new junction: inverse-distance weighting of the existing junctions within 300 m
  const elevAt = (x, y) => {
    const r = 3, cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let sw = 0, sz = 0, any = null;
    for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
      for (const n of grid.get(i + ',' + j) || []) { if (n.dev || !Number.isFinite(n.elev)) continue; const d = Math.max(1, Math.hypot(n.x - x, n.y - y)); if (d > 300) continue; const w = 1 / (d * d); sw += w; sz += w * n.elev; any = n; }
    }
    if (sw > 0) return sz / sw;
    const nn = nearest(x, y, 3000, n => !n.dev && Number.isFinite(n.elev));
    return nn ? nn.n.elev : (any ? any.elev : 0);
  };
  const usedIds = new Set([...model.nodes.map(n => n.id), ...model.tanks.map(t => t.id), ...model.pipes.map(q => q.id), ...model.pumps.map(q => q.id), ...model.valves.map(q => q.id)]);
  let seq = 0;
  const newId = (prefix) => { let id; do { id = prefix + (++seq); } while (usedIds.has(id)); usedIds.add(id); return id; };
  // roughness of new pipes: the median of the model's small pipes
  const rs = model.pipes.filter(q => q.diameter > 0 && q.diameter <= 200 && q.roughness > 0).map(q => q.roughness).sort((a, b) => a - b);
  const rough = rs.length ? rs[Math.floor(rs.length / 2)] : 0.1;
  for (const ov of overlays) {
    const rec = { id: ov.id, label: ov.label || '', pipes: 0, length: 0, newNodes: 0, demand: 0, nodes: [], unplaced: 0 };
    seq = 0;
    const tag = 'DV' + String(ov.label || ov.id).replace(/[^A-Za-z0-9]+/g, '').slice(0, 10) + '_';
    const nodeAt = (x, y) => {
      const own = nearest(x, y, 1, n => n.dev === ov.id);
      if (own) return own.n;
      const ex = nearest(x, y, SNAP_M, n => !n.dev || n.dev === ov.id);
      if (ex) return ex.n;
      const z = nearest(x, y, 3000, n => !n.dev);
      const n = { id: newId(tag + 'N'), x, y, elev: elevAt(x, y), demand: 0, tsimDemand: 0, tsimPct: 100, emitter: 0, zone: z ? z.n.zone : '', futureZone: z ? z.n.futureZone : '',
        region: '', exists: 1, comment: 'Development layout ' + (ov.label || ''), dev: ov.id, wad: {} };
      model.nodes.push(n); addToGrid(n); rec.newNodes++;
      return n;
    };
    for (const pp of ov.pipes || []) {
      const pts = (pp.pts || []).filter(q => Number.isFinite(q[0]) && Number.isFinite(q[1]));
      if (pts.length < 2) continue;
      const a = nodeAt(pts[0][0], pts[0][1]), b = nodeAt(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      if (a === b) continue;
      let len = 0;
      for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const d = pp.d > 0 ? pp.d : 110;
      model.pipes.push({ id: newId(tag + 'P'), from: a.id, to: b.id, cv: false, length: Math.max(1, len), diameter: d, roughness: rough, minorLoss: 0,
        status: 'OPEN', tsimStatus: 'OPEN', verts: pts.slice(1, -1), zone: a.zone, futureZone: a.futureZone, material: pp.material || '', name: ov.label || '',
        comment: 'Development layout', mpItem: '', mpDescr: '', mpComment: '', mpCost: '', exists: 1, dev: ov.id, wad: {} });
      rec.pipes++; rec.length += len;
    }
    for (const pt of ov.points || []) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !(pt.q > 0)) continue;
      // this development's own junctions first, then the network
      const hit = nearest(pt.x, pt.y, 150, n => n.dev === ov.id) || nearest(pt.x, pt.y, 2500, n => !n.dev || n.dev === ov.id);
      if (!hit) { rec.unplaced++; continue; }
      const n = hit.n;
      n.demand = (n.demand || 0) + pt.q;
      n.tsimDemand = (n.tsimDemand || 0) + pt.q * 100 / (n.tsimPct || 100);
      rec.demand += pt.q;
      rec.nodes.push([n.id, pt.q]);
    }
    out.push(rec);
  }
  return out;
}

async function loadModel(msg) {
  const { id, label } = msg;
  await ensureEngine();
  progress(id, 'load', 0.05, 'Unpacking model');
  let bytes = msg.bytes ? new Uint8Array(msg.bytes) : b64ToBytes(msg.b64);
  const files = await Archive.unzip(bytes);
  bytes = null;
  const dbf = files.find(f => /\.wadslt$/i.test(f.name)) || files.find(f => f.data && f.data.length > 1000);
  if (!dbf) throw new Error('No model database was found inside the model file');
  progress(id, 'load', 0.25, 'Reading the model tables');
  const db = new Archive.SQLiteReader(dbf.data);
  const model = ModelDB.readModel(db, label);
  // a staged model: the long-term model with the works and demand of later stages taken out
  const stage = msg.stage ? Stages.applyStage(model, msg.stage) : null;
  // approved developments: their layout pipes and their demand become part of the model
  const overlays = applyOverlays(model, msg.overlays || []);
  progress(id, 'load', 0.5, 'Converting to EPANET');
  const opts = Object.assign({ eps: true, includeModelFires: false }, msg.options || {});
  const inp = ModelDB.buildInp(model, opts);
  if (M[id] && M[id].p) { try { M[id].p.close(); } catch (e) { /* ignore */ } }
  // storage capacity: nominal value from the tank name, or the model geometry when the name has none
  for (const t of model.tanks) {
    if (t.type === 'BULK') continue;
    // a "tank" far larger than any service reservoir without a capacity in its name stands in for a supply point (a dam or bulk
    // connection modelled as a tank): it is not storage for the reservoir checks
    if (!(t.volumeMl > 0) && t.geomMl > 2000) { t.supply = true; model.warnings.push(`${t.name}: a very large tank without a capacity in its name (${Math.round(t.geomMl).toLocaleString('en')} Mℓ by its geometry) is taken as a supply point, not as storage.`); continue; }
    if (!(t.volumeMl > 0) && t.geomMl > 0) { t.volumeMl = t.geomMl; model.warnings.push(`${t.name}: no capacity in the tank name; ${t.geomMl.toFixed(2)} Mℓ from the model's surface area and water levels is used.`); }
    else if (t.volumeMl > 0 && t.geomMl > 0 && Math.abs(t.volumeMl - t.geomMl) / Math.max(t.volumeMl, t.geomMl) > 0.3) model.warnings.push(`${t.name}: capacity in the tank name (${t.volumeMl} Mℓ) differs from the model geometry (${t.geomMl.toFixed(2)} Mℓ); the name value is used for storage checks.`);
  }
  const p = eng.project().openInp(inp);
  if (msg.options && msg.options.durationH) p.setTime(C.DURATION, Math.round(msg.options.durationH * 3600));
  const topo = HydroAnalysis.topology(p);
  const live = new Set(topo.ids);
  // tank-event step floor: max(6 min, a quarter of the model's hydraulic step); "fine" detail uses 6 min
  const hydS = Math.round((model.time.hydStepH || 0.1) * 3600);
  const autoStep = Math.max(360, Math.min(900, Math.round(hydS / 4)));
  const detail = msg.options && msg.options.detail;
  const m = { id, label, model, p, topo, inp, opts, overlays, minTankStep: msg.options && msg.options.minTankStep !== undefined ? msg.options.minTankStep : (detail === 'fine' ? 360 : autoStep) };
  M[id] = m;
  // Validation against the results stored in the model file (t = 0 state)
  progress(id, 'load', 0.65, 'Checking against the stored results');
  const val = validateT0(m);
  progress(id, 'load', 0.8, 'Theoretical static pressures');
  const stat = staticHeads(m);
  m.staticHead = stat;
  m.complexes = reservoirComplexes(model, live);
  const geo = pickTopologyArrays(m);
  m.geo = geo;
  const summary = {
    id, label, jobName: model.jobName, scenario: model.scenario, crs: model.crs,
    nodes: model.nodes.length, liveNodes: topo.nN, pipes: model.pipes.length, pumps: model.pumps.length,
    valves: model.valves.length, tanks: model.tanks.length,
    demandAADD: model.nodes.reduce((a, n) => a + n.demand, 0),
    zoneAADD: sumByZone(model, live, 'zone'), fzoneAADD: sumByZone(model, live, 'futureZone'),
    durationH: p.getTime(C.DURATION) / 3600, hydStepH: model.time.hydStepH, minTankStep: m.minTankStep,
    patternMultiplier: (model.patterns[0] || {}).multiplier || 1,
    patternFactors: (model.patterns[0] || {}).factors || [],
    rules: model.rulesOk, rulesDropped: model.rulesDropped, controls: model.controlsOk || 0,
    fires: model.fires, firesIncluded: !!opts.includeModelFires,
    deadNodes: (model.deadNodes || []).length, warnings: model.warnings.slice().concat(engineNote ? [engineNote] : []), engineKind: eng.kind,
    validation: val,
    tanks: model.tanks.map(t => ({ id: t.id, name: t.name, type: t.type, volumeMl: t.volumeMl, ground: t.ground, bottom: t.bottom, minLevel: t.minLevel, maxLevel: t.maxLevel, initLevel: t.initLevel, area: t.area, x: t.x, y: t.y, zone: t.zone, live: live.has(t.id), planned: t.exists === 0 || !!t.mpItem, mpItem: t.mpItem, mpDescr: t.mpDescr })),
    mpItems: mpItemSummary(model),
    pumps: model.pumps.map(q => ({ id: q.id, station: q.station, name: q.name, speed: q.speed, initSpeed: q.initSpeed, from: q.from, to: q.to, off: !!q.permanentlyOff, points: q.points })),
    valves: model.valves.map(v => ({ id: v.id, name: v.name, type: v.type, setting: v.setting, tsimSetting: v.tsimSetting, from: v.from, to: v.to, diameter: v.diameter, status: v.tsimStatus || v.status, zone: v.zone })),
    complexes: m.complexes,
    overlays: overlays.map(o => ({ id: o.id, label: o.label, demand: o.demand, pipes: o.pipes, length: o.length, newNodes: o.newNodes, points: o.nodes.length, unplaced: o.unplaced })),
    stage: stage ? Object.assign({}, stage, { summary: msg.stage.summary || null, unsuppliedAADD: model.nodes.filter(n => n.demand > 0 && !live.has(n.id)).reduce((a, n) => a + n.demand, 0) }) : null
  };
  const transfer = [geo.x.buffer, geo.y.buffer, geo.elev.buffer, geo.aadd.buffer, geo.diam.buffer, geo.len.buffer, geo.verts.buffer, geo.vstart.buffer, geo.estEl.buffer, geo.status.buffer];
  // keep copies for the worker's own use
  m.geoLocal = { x: geo.x.slice(), y: geo.y.slice(), elev: geo.elev.slice(), aadd: geo.aadd.slice(), zone: geo.zone, fzone: geo.fzone, linkInfo: geo.linkInfo, diam: geo.diam.slice(), len: geo.len.slice() };
  progress(id, 'load', 1, 'Model ready');
  post({ type: 'modelLoaded', id, summary, geo, staticHead: stat }, transfer);
}

/** AADD (l/s) of the simulated junctions per distribution-zone name in the model ('zone' or 'futureZone' field). */
function sumByZone(model, live, field) {
  const out = {};
  for (const n of model.nodes) {
    const z = n[field];
    if (!z || !live.has(n.id)) continue;
    out[z] = (out[z] || 0) + (n.demand || 0);
  }
  return out;
}

/** Masterplan items (pipes / tanks carrying an MP item number), with location and length. */
function mpItemSummary(model) {
  const items = {};
  const pos = new Map([...model.nodes, ...model.tanks].map(n => [n.id, n]));
  for (const q of model.pipes) {
    if (!q.mpItem) continue;
    const it = items[q.mpItem] || (items[q.mpItem] = { item: q.mpItem, descr: q.mpDescr || '', comment: q.mpComment || '', cost: q.mpCost || '', length: 0, sx: 0, sy: 0, n: 0, pipes: [], diam: {} });
    it.length += q.length;
    const a = pos.get(q.from), b = pos.get(q.to);
    if (a && b) { it.sx += (a.x + b.x) / 2; it.sy += (a.y + b.y) / 2; it.n++; it.pipes.push([a.x, a.y, b.x, b.y]); }
    it.diam[q.diameter] = (it.diam[q.diameter] || 0) + q.length;
    if (!it.descr && q.mpDescr) it.descr = q.mpDescr;
  }
  // storage items (new reservoirs / towers) carry their MP item on the tank
  for (const t of model.tanks) {
    if (!t.mpItem) continue;
    const it = items[t.mpItem] || (items[t.mpItem] = { item: t.mpItem, descr: t.mpDescr || '', comment: '', cost: '', length: 0, sx: 0, sy: 0, n: 0, pipes: [], diam: {} });
    if (!it.descr && t.mpDescr) it.descr = t.mpDescr;
    (it.tanks = it.tanks || []).push({ name: t.name, volumeMl: t.volumeMl, x: t.x, y: t.y });
    it.pipes.push([t.x, t.y, t.x, t.y]);
    if (!it.n) { it.sx = t.x; it.sy = t.y; it.n = 1; }
  }
  return Object.values(items).map(it => ({ item: it.item, descr: it.descr, comment: it.comment, cost: it.cost, length: it.length,
    x: it.n ? it.sx / it.n : null, y: it.n ? it.sy / it.n : null, pipes: it.pipes.slice(0, 400), tanks: it.tanks || [],
    diameters: Object.entries(it.diam).sort((a, b) => b[1] - a[1]).map(([d, l]) => ({ d: Number(d), length: l })) }));
}

/** Compare the t=0 EPANET state with the state stored in the model file. */
function validateT0(m) {
  const { p, topo, model } = m;
  const eng = p.e;
  eng.ex.wl_set_min_tank_step(m.minTankStep);
  p.openH(); p.initH(); p.runH();
  const head = p.allNodes(C.HEAD), flow = p.allLinks(C.FLOW);
  p.closeH();
  const dn = [], df = [];
  for (const n of model.nodes) {
    if (n.elevEstimated || n.wad.egl === null || n.wad.egl === undefined) continue;
    const i = topo.index.get(n.id);
    if (i === undefined) continue;
    dn.push(Math.abs(head[i] - n.wad.egl));
  }
  for (const l of [...model.pipes, ...model.valves, ...model.pumps]) {
    if (l.wad.flow === null || l.wad.flow === undefined) continue;
    const k = topo.lindex.get(l.id);
    if (k === undefined) continue;
    df.push(Math.abs(flow[k] - l.wad.flow));
  }
  const q = (a, f) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * (s.length - 1)))]; };
  return {
    nodes: dn.length, links: df.length,
    head: { median: q(dn, 0.5), p90: q(dn, 0.9), p99: q(dn, 0.99), within01: dn.filter(v => v <= 0.1).length / Math.max(1, dn.length) },
    flow: { median: q(df, 0.5), p90: q(df, 0.9), p99: q(df, 0.99) }
  };
}

/** Theoretical static heads: zero demand, all storage at top water level. */
function staticHeads(m) {
  const { p, topo } = m;
  const nN = topo.nN;
  const saved = [];
  for (let i = 0; i < nN; i++) {
    if (topo.type[i] === 2) {
      const lvl = p.getNode(i + 1, C.TANKLEVEL), max = p.getNode(i + 1, C.MAXLEVEL);
      saved.push([i, lvl]);
      try { p.setNode(i + 1, C.TANKLEVEL, max); } catch (e) { /* ignore */ }
    }
  }
  const mult = p.getOption(C.DEMANDMULT);
  p.setOption(C.DEMANDMULT, 0);
  let head = null;
  try {
    p.solveSteady(() => { head = p.allNodes(C.HEAD); });
  } finally {
    p.setOption(C.DEMANDMULT, mult);
    for (const [i, lvl] of saved) { try { p.setNode(i + 1, C.TANKLEVEL, lvl); } catch (e) { /* ignore */ } }
  }
  return new Float32Array(head);
}

/** Reservoir supply statistics from a trace result */
function supplyStats(m, trace) {
  const { topo, geoLocal } = m;
  const nN = topo.nN;
  const perSource = {}, perSourceZone = {};
  const dom = new Int32Array(nN).fill(-1), share = new Float32Array(nN);
  const zoneOf = (i) => (m.id !== 'sq' ? (geoLocal.fzone[i] || geoLocal.zone[i]) : (geoLocal.zone[i] || geoLocal.fzone[i])) || '(no zone)';
  for (let j = 0; j < trace.S; j++) {
    const src = topo.ids[trace.sources[j]];
    let s = 0;
    const pz = {};
    for (let i = 0; i < nN; i++) {
      const f = trace.frac[j * nN + i];
      if (f <= 0) continue;
      const q = geoLocal.aadd[i] * f;
      s += q;
      if (q > 0) { const z = zoneOf(i); pz[z] = (pz[z] || 0) + q; }
      if (f > share[i]) { share[i] = f; dom[i] = trace.sources[j]; }
    }
    perSource[src] = s;
    perSourceZone[src] = pz;
  }
  return { perSource, perSourceZone, dom, share };
}

function nodeSources(m, trace, i) {
  const nN = m.topo.nN, out = [];
  for (let j = 0; j < trace.S; j++) { const f = trace.frac[j * nN + i]; if (f > 0.005) out.push([m.topo.ids[trace.sources[j]], f]); }
  return out.sort((a, b) => b[1] - a[1]);
}

async function baseline(msg) {
  const m = M[msg.id];
  if (!m) throw new Error('model not loaded');
  progress(msg.id, 'baseline', 0, 'Baseline simulation');
  const r = HydroAnalysis.runEPS(m.p, m.topo, {
    minTankStep: m.minTankStep, trace: true, tankSeries: true, velocity: true, flow: true,
    onProgress: (f) => progress(msg.id, 'baseline', f, 'Baseline simulation')
  });
  const sup = supplyStats(m, r.trace);
  m.base = { r, sup };
  post({ type: 'baseline', id: msg.id, pmin: new Float32Array(r.pmin), pmax: new Float32Array(r.pmax), pavg: new Float32Array(r.pavg),
    tmin: new Float32Array(r.tmin), vmax: new Float32Array(r.vmax), qavg: r.qavg ? new Float32Array(r.qavg) : null, dom: sup.dom, share: sup.share, perSource: sup.perSource,
    tankSeries: r.tankSeries, tanks: r.tanks, nrep: r.nrep });
}

/** Steady-state "available fire flow" at node i with residual >= pres (m), at hour h of the pattern. */
function availableFireFlow(m, i, hour, minResidual, tankHeads, extra) {
  const { p, topo } = m;
  const dur = p.getTime(C.DURATION), pstart = p.getTime(C.PATTERNSTART);
  const saved = [];
  // tank levels from the EPS at that hour
  for (let k = 0; k < topo.nN; k++) {
    if (topo.type[k] !== 2 || !tankHeads) continue;
    const el = p.getNode(k + 1, C.ELEVATION);
    const lvl0 = p.getNode(k + 1, C.TANKLEVEL);
    saved.push([k, lvl0]);
    const minL = p.getNode(k + 1, C.MINLEVEL), maxL = p.getNode(k + 1, C.MAXLEVEL);
    const lvl = Math.min(maxL, Math.max(minL, tankHeads[k] - el));
    try { p.setNode(k + 1, C.TANKLEVEL, lvl); } catch (e) { /* ignore */ }
  }
  p.setTime(C.PATTERNSTART, Math.round(hour * 3600));
  // the development and any approved developments stay connected while the fire flow is drawn
  const added = [];
  for (const [j, x] of (extra || []).entries()) added.push([x.node + 1, p.addDemand(x.node + 1, x.q, '1', 'xff' + j)]);
  const cat = p.addDemand(i + 1, 0, 'CONST', 'fflow');
  const solve = (q) => {
    p.ex.EN_setbasedemand(p.ph, i + 1, cat, q);
    let pr = NaN;
    p.solveSteady(() => { pr = p.getNode(i + 1, C.PRESSURE); });
    return pr;
  };
  let res = { q: 0, p0: NaN };
  try {
    const p0 = solve(0);
    res.p0 = p0;
    if (!(p0 >= minResidual)) { res.q = 0; }
    else {
      let lo = 0, hi = 25;
      while (hi < 2000 && solve(hi) >= minResidual) { lo = hi; hi *= 2; }
      for (let it = 0; it < 14 && hi - lo > 0.25; it++) {
        const mid = (lo + hi) / 2;
        if (solve(mid) >= minResidual) lo = mid; else hi = mid;
      }
      res.q = lo;
    }
  } finally {
    p.deleteDemand(i + 1, cat);
    for (let a = added.length - 1; a >= 0; a--) p.deleteDemand(added[a][0], added[a][1]);
    p.setTime(C.PATTERNSTART, pstart);
    p.setTime(C.DURATION, dur);
    for (const [k, lvl] of saved) { try { p.setNode(k + 1, C.TANKLEVEL, lvl); } catch (e) { /* ignore */ } }
  }
  return res;
}

/**
 * Analyse one development request on this model.
 * msg: { id, reqId, node (index), devLps, fire: {q, start, end, residual} | null, radius (m), ground (m) }
 */
async function analyse(msg) {
  const m = M[msg.id];
  if (!m) throw new Error('model not loaded');
  const { p, topo, geoLocal } = m;
  const i = msg.node;
  const nN = topo.nN;
  const out = { type: 'analysis', id: msg.id, reqId: msg.reqId, node: i, nodeId: topo.ids[i] };
  // nodes within radius for local statistics
  const R = msg.radius || 500;
  const near = [];
  for (let k = 0; k < nN; k++) {
    if (topo.type[k] !== 0) continue;
    const d = Math.hypot(geoLocal.x[k] - geoLocal.x[i], geoLocal.y[k] - geoLocal.y[i]);
    if (d <= R) near.push(k);
  }
  // 1) EPS with development demand
  progress(msg.id, 'dev', 0, 'Simulation with development');
  // the development's demand: at the connection node, or spread over the junctions that serve its erven
  const spread = (msg.spread || []).filter(x => x.node >= 0 && x.node < nN && x.q > 0);
  const extra = spread.length ? spread.map(x => ({ node: x.node, q: x.q, pattern: 'diurnal' })) : (msg.devLps > 0 ? [{ node: i, q: msg.devLps, pattern: 'diurnal' }] : []);
  const devCount = extra.length;
  // a request that is already in the model as an approved development is tested without its own approved demand
  const own = msg.exclude && m.overlays ? m.overlays.find(o => o.id === msg.exclude) : null;
  if (own) for (const [nid, q] of own.nodes) { const k = topo.index.get(nid); if (k !== undefined) extra.push({ node: k, q: -q, pattern: 'diurnal' }); }
  // previously approved developments (cumulative demand), each at its own connection node
  let approvedLps = 0;
  for (const a of msg.approved || []) {
    if (!(a.node >= 0 && a.node < nN && a.q > 0)) continue;
    extra.push({ node: a.node, q: a.q, pattern: 'diurnal' });
    approvedLps += a.q;
  }
  out.approved = { count: (msg.approved || []).filter(a => a.node >= 0 && a.node < nN && a.q > 0).length, lps: approvedLps };
  out.excluded = own ? { label: own.label, lps: own.demand } : null;
  const r = HydroAnalysis.runEPS(p, topo, {
    minTankStep: m.minTankStep, trace: true, watch: [i], velocity: true, tankSeries: true,
    extraDemand: extra, onProgress: (f) => progress(msg.id, 'dev', f, 'Simulation with development')
  });
  const sup = supplyStats(m, r.trace);
  out.dev = {
    pmin: r.pmin[i], pmax: r.pmax[i], pavg: r.pavg[i], tmin: r.tmin[i],
    series: r.series[0], sources: nodeSources(m, r.trace, i), perSource: sup.perSource, perSourceZone: sup.perSourceZone,
    staticHead: m.staticHead[i] - p.getNode(i + 1, C.ELEVATION),
    staticEGL: m.staticHead[i], elev: p.getNode(i + 1, C.ELEVATION),
    tankSeries: r.tankSeries, tanks: r.tanks
  };
  // local statistics: change in minimum pressure caused by the development
  const base = m.base ? m.base.r : null;
  let worstDrop = 0, worstNode = -1, minNear = Infinity, minNearNode = -1;
  for (const k of near) {
    if (r.pmin[k] < minNear) { minNear = r.pmin[k]; minNearNode = k; }
    if (base) { const d = base.pmin[k] - r.pmin[k]; if (d > worstDrop) { worstDrop = d; worstNode = k; } }
  }
  out.dev.near = { count: near.length, minP: minNear, minNode: minNearNode >= 0 ? topo.ids[minNearNode] : null, worstDrop, worstDropNode: worstNode >= 0 ? topo.ids[worstNode] : null };
  // the junction of the development's layout with the lowest pressure
  if (spread.length) {
    let w = -1;
    for (const x of spread) if (w < 0 || r.pmin[x.node] < r.pmin[w]) w = x.node;
    out.dev.spread = { count: spread.length, worstNode: topo.ids[w], worstPmin: r.pmin[w], worstTmin: r.tmin[w], worstElev: p.getNode(w + 1, C.ELEVATION) };
  }
  out.dev.devCount = devCount;
  // pipes around the connection: max velocity & diameters
  const pipes = [];
  for (let k = 0; k < topo.nL; k++) {
    const a = topo.from[k], b = topo.to[k];
    const da = Math.hypot(geoLocal.x[a] - geoLocal.x[i], geoLocal.y[a] - geoLocal.y[i]);
    const db = Math.hypot(geoLocal.x[b] - geoLocal.x[i], geoLocal.y[b] - geoLocal.y[i]);
    const d = Math.min(da, db);
    if (d > Math.min(R, 300)) continue;
    const info = geoLocal.linkInfo[k] || {};
    pipes.push({ id: topo.lids[k], type: topo.ltype[k], d: geoLocal.diam[k], len: geoLocal.len[k], dist: d, vmax: r.vmax[k], material: info.material || '', mp: info.mp || '' });
  }
  pipes.sort((a, b) => a.dist - b.dist);
  out.dev.pipes = pipes.slice(0, 40);
  // tank heads at the fire hour (for available fire flow)
  let tankHeadsAt = null;
  const fireHour = msg.fire ? msg.fire.start + 1 : 8;
  if (r.tankSeries && r.tankSeries.length) {
    let best = r.tankSeries[0];
    for (const row of r.tankSeries) if (Math.abs(row[0] - fireHour * 3600) < Math.abs(best[0] - fireHour * 3600)) best = row;
    tankHeadsAt = new Float64Array(nN);
    r.tanks.forEach((k, j) => { tankHeadsAt[k] = best[1][j]; });
  }
  // 2) fire flow during the peak window
  if (msg.fire && msg.fire.q > 0) {
    progress(msg.id, 'fire', 0, 'Fire flow simulation');
    const dur0 = p.getTime(C.DURATION);
    const fireEnd = Math.min(dur0 / 3600, msg.fire.end + 1);
    p.setTime(C.DURATION, Math.round(fireEnd * 3600));
    let rf;
    try {
      rf = HydroAnalysis.runEPS(p, topo, {
        minTankStep: m.minTankStep, watch: [i],
        extraDemand: [...extra, { node: i, q: msg.fire.q, pattern: 'window', start: msg.fire.start, end: msg.fire.end }],
        onProgress: (f) => progress(msg.id, 'fire', f, 'Fire flow simulation')
      });
    } finally { p.setTime(C.DURATION, dur0); }
    // minimum pressure at the fire node during the fire window
    let pfire = Infinity, tfire = 0;
    for (const [t, v] of rf.series[0]) if (t >= msg.fire.start * 3600 && t <= msg.fire.end * 3600 && v < pfire) { pfire = v; tfire = t; }
    // rest of system near the fire: min pressure of nodes within radius (excluding the fire node)
    let restMin = Infinity, restNode = -1;
    for (const k of near) { if (k === i) continue; if (rf.pmin[k] < restMin) { restMin = rf.pmin[k]; restNode = k; } }
    out.fire = { q: msg.fire.q, start: msg.fire.start, end: msg.fire.end, pmin: pfire, tmin: tfire, series: rf.series[0],
      restMin, restNode: restNode >= 0 ? topo.ids[restNode] : null };
    progress(msg.id, 'fire', 0.9, 'Available fire flow');
    try {
      // residual is required at ground level: convert to the node's pressure basis
      const elevI = p.getNode(i + 1, C.ELEVATION);
      const adj = Number.isFinite(msg.ground) ? msg.ground - elevI : 0;
      out.fire.available = availableFireFlow(m, i, fireHour, (msg.fire.residual ?? 10) + adj, tankHeadsAt, extra);
      out.fire.available.hour = fireHour;
    } catch (e) { out.fire.available = { error: String(e.message || e) }; }
    progress(msg.id, 'fire', 1, 'Fire flow done');
  }
  progress(msg.id, 'done', 1, 'Done');
  post(out);
}

async function handle(msg) {
  try {
    if (msg.type === 'loadModel') await loadModel(msg);
    else if (msg.type === 'baseline') await baseline(msg);
    else if (msg.type === 'analyse') await analyse(msg);
    else if (msg.type === 'exportInp') { const m = M[msg.id]; if (!m) throw new Error('model not loaded'); post({ type: 'inp', id: msg.id, text: m.inp }); }
    else if (msg.type === 'ping') post({ type: 'pong' });
    else throw new Error('unknown message ' + msg.type);
  } catch (e) {
    post({ type: 'error', id: msg.id, reqId: msg.reqId, task: msg.type, message: String((e && e.message) || e) });
  }
}
// one message at a time, in arrival order (replies match the caller's queue)
let chain = Promise.resolve();
self.onmessage = (ev) => { const msg = ev.data; chain = chain.then(() => handle(msg)); };

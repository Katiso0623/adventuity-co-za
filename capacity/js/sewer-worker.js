/*
 * sewer-worker.js - reads sewer models and runs the sewer capacity analysis off the page's thread.
 * Messages (each answered once, in order):
 *   {type: 'parse', bytes, name}          read a model file -> {model (compact), tables, summary}
 *   {type: 'load', model, overlays, opts}  build the network, run the status quo -> {geo, summary, base}
 *   {type: 'analyse', site, dev, opts}     add a development and compare along its downstream path
 *   {type: 'trace', node}                  catchment and downstream path of a structure
 */
/* global importScripts, Archive, Sewer, SewerModel */
importScripts('archive.js', 'sewer.js', 'sewer-model.js');

let model = null, net = null, base = null, baseOpts = {}, overlays = [];

const post = (m, transfer) => self.postMessage(m, transfer || []);
const f32 = (a) => Float32Array.from(a, v => Number.isFinite(v) ? v : NaN);

function summaryOf(m, n, r) {
  const outs = r.outfalls.slice().sort((a, b) => b.adwfKld - a.adwfKld);
  let gravLen = 0, risingLen = 0;
  for (let k = 0; k < n.nP; k++) { if (n.from[k] < 0) continue; if (n.rising[k]) risingLen += n.len[k]; else gravLen += n.len[k]; }
  const ue = {};
  for (const p of m.pipes) for (const [id, c] of Object.entries(p.uh || {})) ue[id] = (ue[id] || 0) + Number(c);
  return {
    structures: n.nN, pipes: n.nP, gravityKm: gravLen / 1000, risingKm: risingLen / 1000, pumps: (m.pumps || []).length, diversions: (m.diversions || []).length, userHydrographs: (m.userHydrographs || []).length,
    outfalls: outs.slice(0, 12).map(o => ({ node: o.node, id: o.id, name: o.name, adwfKld: o.adwfKld, pdwfLps: o.pdwfLps, pwwfLps: o.pwwfLps, tPeak: o.tPeak })),
    insufficient: r.insufficient, insufficientKm: r.insufficientLen / 1000, ue, uh: (m.uh || []).map(u => ({ id: u.id, name: u.name, ord: u.ord, peak: u.peak, leak: u.leak, aaddPct: u.aaddPct })),
    pumpsShort: r.pumps.filter(p => p.spare < 0).map(p => ({ id: n.nodes[p.node].id, duty: p.duty, maxIn: p.maxIn })),
    warnings: [...(m.meta && m.meta.warnings || []), ...r.warnings], srs: m.srs || null, settings: m.settings || {}
  };
}
/** geometry in the shape the network map draws */
function geoOf(n, r) {
  const nN = n.nN, nL = n.nP;
  const x = new Float64Array(nN), y = new Float64Array(nN), type = new Int8Array(nN);
  const ids = new Array(nN);
  for (let i = 0; i < nN; i++) { const s = n.nodes[i]; x[i] = s.x; y[i] = s.y; ids[i] = String(s.id); type[i] = s.type === 'pump' ? 2 : s.type === 'out' ? 1 : 0; }
  const from = new Int32Array(nL), to = new Int32Array(nL), diam = new Float32Array(nL), len = new Float32Array(nL), ltype = new Int8Array(nL), lids = new Array(nL);
  const vstart = new Int32Array(nL + 1); const verts = []; const linkInfo = new Array(nL); const status = new Int8Array(nL).fill(1);
  for (let k = 0; k < nL; k++) {
    const p = n.pipes[k];
    from[k] = Math.max(0, n.from[k]); to[k] = Math.max(0, n.to[k]); diam[k] = p.d || 0; len[k] = n.len[k]; ltype[k] = n.rising[k] ? 0 : 1; lids[k] = String(p.id);
    // the model files' 'exists' flag is not kept up (most pipes of the status quo models carry 0), so every pipe is drawn as built
    linkInfo[k] = { exists: 1, rising: !!n.rising[k] };
    vstart[k] = verts.length / 2;
    for (const q of p.pts || []) verts.push(q[0], q[1]);
  }
  vstart[nL] = verts.length / 2;
  // each structure's catchment: the outfall it drains to
  const zone = new Array(nN).fill('');
  const outName = (i) => n.nodes[i].name || n.nodes[i].id;
  for (const i of n.nodeOrder.slice().reverse()) {
    const o = n.outs[i];
    if (!o.length) { zone[i] = n.ins[i].length ? outName(i) : ''; continue; }
    let k = o[0]; if (o.length > 1) for (const c of o) if (r.meanFlow[c] > r.meanFlow[k]) k = c;
    zone[i] = zone[n.to[k]] || outName(n.to[k]);
  }
  return { nN, nL, x, y, ids, type, from, to, diam, len, ltype, lids, status, linkInfo, vstart, verts: Float64Array.from(verts), zone, fzone: null, aadd: new Float32Array(nN), sewer: true };
}
function baseOut(r) {
  return { ratio: f32(r.ratio), maxFlow: f32(r.maxFlow), pwwf: f32(r.pwwf), cap: f32(net.qFull), meanFlow: f32(r.meanFlow), outfalls: r.outfalls.map(o => ({ node: o.node, id: o.id, adwfKld: o.adwfKld, pdwfLps: o.pdwfLps, pwwfLps: o.pwwfLps })) };
}
/** where a development joins the network: the upstream structure of the nearest gravity pipe, or a named structure */
function connection(site) {
  if (site.node !== undefined && site.node !== null && net.nIdx.has(String(site.node))) { const i = net.nIdx.get(String(site.node)); const s = net.nodes[i]; return { i, id: s.id, dist: Number.isFinite(site.x) ? Math.hypot(s.x - site.x, s.y - site.y) : 0, chosen: true }; }
  // the nearest gravity sewer to the site: to its pin, or to any corner of its erf when the outline is known (a large erf's
  // middle can be far from the sewer in the street)
  let np = Sewer.nearestPipe(net, site.x, site.y);
  for (const q of site.pts || []) { const c = Sewer.nearestPipe(net, q[0], q[1]); if (c.k >= 0 && (np.k < 0 || c.dist < np.dist)) np = c; }
  if (np.k < 0) return null;
  // join at the downstream end of the nearest pipe's upstream structure: the pipe itself then carries the flow
  return { i: np.node, id: net.nodes[np.node].id, dist: np.dist, pipe: net.pipes[np.k].id };
}

function handle(msg) {
  try {
    if (msg.type === 'parse') {
      return SewerModel.readFile(new Uint8Array(msg.bytes)).then((m) => {
        // where the file holds the program's own results, choose the reading of its settings that reproduces them best:
        // the unit hydrograph set (when the file has none of its own), the inflow method, whether a zero infiltration
        // rate means none, and the routing time step
        m.settings.rExp = SewerModel.fitRadiusExponent(m, Sewer.build);
        const own = !(m.meta && m.meta.uhDefault);
        const sets = own ? [{ name: 'model file', list: m.uh }] : Sewer.UH_SETS.concat([{ name: 'Red Book', list: Sewer.RED_BOOK }]);
        let r = null, v = null, best = null, n = null;
        const tries = [];
        for (const method of ['peak', 'aadd']) for (const zeroInfil of ['default', 'none']) for (const dtMin of [15, 60]) tries.push({ method, zeroInfil, dtMin });
        outer: for (const set of sets) {
          m.uh = set.list;
          n = Sewer.build(m);
          for (const t of tries) {
            const rr = Sewer.analyse(n, t);
            const vv = SewerModel.validate(m, n, rr);
            if (!vv) break outer;
            const score = vv.flow.within10 - Math.abs(vv.flow.median);
            if (!best || score > best.score) { best = { score, t, set }; v = vv; }
          }
        }
        // without stored results the first set is used (the MMM set the Bloemfontein models are run with)
        const set = best ? best.set : sets[0];
        m.uh = set.list; m.meta.uhSource = set.name;
        if (!own) { m.meta.uhDefault = set.name === 'Red Book'; m.meta.warnings = (m.meta.warnings || []).filter(w => !/unit hydrograph table/i.test(w)); if (!m.meta.uhDefault) m.meta.warnings.push(`Unit hydrographs: ${set.name} set${best ? ' (reproduces the stored results best)' : ''}`); }
        n = Sewer.build(m);
        if (best) { Object.assign(m.settings, best.t); v.chosen = Object.assign({ uh: set.name }, best.t); }
        r = Sewer.analyse(n, best ? best.t : {});
        const c = SewerModel.compact(m);
        post({ type: 'parsed', model: c, summary: summaryOf(m, n, r), validation: v, tables: m.meta.tables });
      }).catch(e => post({ type: 'error', message: e.message }));
    }
    if (msg.type === 'load') {
      model = SewerModel.expand(msg.model);
      overlays = msg.overlays || [];
      baseOpts = msg.opts || {};
      net = Sewer.build(model, baseOpts);
      base = Sewer.analyse(net, Object.assign({}, baseOpts, { extra: overlays }));
      const geo = geoOf(net, base);
      post({ type: 'loaded', geo, summary: summaryOf(model, net, base), base: baseOut(base), validation: SewerModel.validate(model, net, base) });
      return;
    }
    if (msg.type === 'analyse') {
      if (!net) throw new Error('No sewer model is loaded');
      const c = connection(msg.site || {});
      if (!c) throw new Error('No gravity sewer was found near the site');
      const dev = msg.dev || {};
      const extra = overlays.filter(o => o.id !== msg.exclude).concat([{ node: c.id, uh: dev.uh, kld: dev.kld, count: dev.count }]);
      const withDev = Sewer.analyse(net, Object.assign({}, baseOpts, { extra, keep: false }));
      const b = msg.exclude && overlays.some(o => o.id === msg.exclude) ? Sewer.analyse(net, Object.assign({}, baseOpts, { extra: overlays.filter(o => o.id !== msg.exclude) })) : base;
      const path = Sewer.downstream(net, c.i, b);
      const cmp = Sewer.compare(net, b, withDev, path);
      const outI = Sewer.outfallOf(net, c.i, b);
      const of0 = b.outfalls.find(o => o.node === outI), of1 = withDev.outfalls.find(o => o.node === outI);
      const coords = path.map(k => Sewer.pipePoints(net, k));
      // the hydrograph at the first pipe and at the outfall, without and with the development
      post({ type: 'analysed', connection: c, path: cmp.rows.map((r, j) => Object.assign(r, { pts: coords[j] })), sq: cmp.sq, dev: cmp.dev, newSections: cmp.newSections,
        outfall: of0 ? { id: of0.id, name: of0.name, node: outI, adwf0: of0.adwfKld, adwf1: of1 ? of1.adwfKld : of0.adwfKld, pdwf0: of0.pdwfLps, pdwf1: of1 ? of1.pdwfLps : of0.pdwfLps, pwwf0: of0.pwwfLps, pwwf1: of1 ? of1.pwwfLps : of0.pwwfLps, hydro0: of0.hydro, hydro1: of1 ? of1.hydro : of0.hydro } : null,
        devFlow: Sewer.devFlow(dev, model.uh), spare: withDev.spare, dt: withDev.dt });
      return;
    }
    if (msg.type === 'trace') {
      if (!net) throw new Error('No sewer model is loaded');
      const i = net.nIdx.get(String(msg.node));
      if (i === undefined) throw new Error('Structure ' + msg.node + ' is not in the model');
      const path = Sewer.downstream(net, i, base), up = Sewer.upstream(net, i);
      post({ type: 'traced', path, upstream: up.length > 50000 ? null : up });
      return;
    }
    throw new Error('Unknown message ' + msg.type);
  } catch (e) {
    post({ type: 'error', message: e.message });
  }
}
let chain = Promise.resolve();
self.onmessage = (ev) => { const msg = ev.data; chain = chain.then(() => handle(msg)); };

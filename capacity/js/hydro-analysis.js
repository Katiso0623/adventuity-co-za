/*
 * hydro-analysis.js - capacity analysis routines on top of the EPANET engine.
 *  - network topology helpers (live / dead nodes, nearest nodes)
 *  - source (reservoir) tracing from link flows
 *  - EPS runs collecting min / max / average pressure per node
 *  - fire-flow runs
 */
(function (root) {
  'use strict';
  const C = (typeof module !== 'undefined' && module.exports) ? require('./epanet-wasm.js').C : root.EpanetEngine.C;

  /** Gather static topology from an open EPANET project. */
  function topology(p) {
    const nN = p.nNodes, nL = p.nLinks;
    const ids = new Array(nN), type = new Int8Array(nN), from = new Int32Array(nL), to = new Int32Array(nL);
    const lids = new Array(nL), ltype = new Int8Array(nL);
    for (let i = 1; i <= nN; i++) { ids[i - 1] = p.nodeId(i); type[i - 1] = p.nodeType(i); }
    for (let k = 1; k <= nL; k++) {
      lids[k - 1] = p.linkId(k); ltype[k - 1] = p.linkType(k);
      const [a, b] = p.linkNodes(k); from[k - 1] = a - 1; to[k - 1] = b - 1;
    }
    const index = new Map(ids.map((id, i) => [id, i]));
    const lindex = new Map(lids.map((id, i) => [id, i]));
    // adjacency (CSR)
    const deg = new Int32Array(nN + 1);
    for (let k = 0; k < nL; k++) { deg[from[k] + 1]++; deg[to[k] + 1]++; }
    for (let i = 0; i < nN; i++) deg[i + 1] += deg[i];
    const adj = new Int32Array(2 * nL), fill = deg.slice(0, nN);
    for (let k = 0; k < nL; k++) { adj[fill[from[k]]++] = k; adj[fill[to[k]]++] = k; }
    return { nN, nL, ids, type, from, to, lids, ltype, index, lindex, adjStart: deg, adj };
  }

  /**
   * Fraction of water at every node that last left each storage node
   * (tank / reservoir), from the current link flows.  Boundary approach:
   * every tank & reservoir is a source of its own "colour".
   * Returns { sources: [nodeIdx...], frac: Float32Array[nSources * nN] }.
   */
  function traceSources(topo, flow) {
    const { nN, nL, type, from, to, adjStart, adj } = topo;
    const sources = [];
    for (let i = 0; i < nN; i++) if (type[i] !== 0) sources.push(i);
    const S = sources.length;
    const sIdx = new Int32Array(nN).fill(-1);
    sources.forEach((n, j) => { sIdx[n] = j; });
    const frac = new Float32Array(S * nN);
    for (let j = 0; j < S; j++) frac[j * nN + sources[j]] = 1;
    // inflow lists and Kahn topological order on the directed flow graph
    const QMIN = 1e-6;
    const indeg = new Int32Array(nN);
    for (let k = 0; k < nL; k++) {
      const q = flow[k];
      if (Math.abs(q) < QMIN) continue;
      const dn = q > 0 ? to[k] : from[k];
      if (sIdx[dn] < 0) indeg[dn]++;
    }
    const queue = [];
    const inflowTot = new Float64Array(nN);
    for (let i = 0; i < nN; i++) if (indeg[i] === 0) queue.push(i);
    const done = new Uint8Array(nN);
    const processNode = (i) => {
      done[i] = 1;
      if (sIdx[i] >= 0) return;
      // mix inflows
      let tot = 0;
      for (let a = adjStart[i]; a < adjStart[i + 1]; a++) {
        const k = adj[a], q = flow[k];
        if (Math.abs(q) < QMIN) continue;
        const up = q > 0 ? from[k] : to[k], dn = q > 0 ? to[k] : from[k];
        if (dn !== i) continue;
        tot += Math.abs(q);
      }
      inflowTot[i] = tot;
      if (tot <= 0) return;
      for (let a = adjStart[i]; a < adjStart[i + 1]; a++) {
        const k = adj[a], q = flow[k];
        if (Math.abs(q) < QMIN) continue;
        const up = q > 0 ? from[k] : to[k], dn = q > 0 ? to[k] : from[k];
        if (dn !== i) continue;
        const w = Math.abs(q) / tot;
        for (let j = 0; j < S; j++) frac[j * nN + i] += w * frac[j * nN + up];
      }
    };
    let head = 0;
    while (head < queue.length) {
      const i = queue[head++];
      processNode(i);
      for (let a = adjStart[i]; a < adjStart[i + 1]; a++) {
        const k = adj[a], q = flow[k];
        if (Math.abs(q) < QMIN) continue;
        const up = q > 0 ? from[k] : to[k], dn = q > 0 ? to[k] : from[k];
        if (up !== i || sIdx[dn] >= 0) continue;
        if (--indeg[dn] === 0) queue.push(dn);
      }
    }
    // nodes in flow cycles (rare): Gauss-Seidel sweeps
    const rest = [];
    for (let i = 0; i < nN; i++) if (!done[i]) rest.push(i);
    for (let it = 0; it < 50 && rest.length; it++) {
      for (const i of rest) {
        for (let j = 0; j < S; j++) frac[j * nN + i] = 0;
        processNode(i);
      }
    }
    return { sources, frac, S };
  }

  /** Per-node dominant source & its share */
  function dominantSource(tr, nN) {
    const best = new Int32Array(nN).fill(-1), share = new Float32Array(nN);
    for (let i = 0; i < nN; i++) {
      let bj = -1, bv = 0;
      for (let j = 0; j < tr.S; j++) { const v = tr.frac[j * nN + i]; if (v > bv) { bv = v; bj = j; } }
      best[i] = bj >= 0 ? tr.sources[bj] : -1; share[i] = bv;
    }
    return { best, share };
  }

  /**
   * Run an EPS and collect statistics.
   * opts: { minTankStep, extraDemand: [{node, q, start, end}] (l/s, hours),
   *         trace: bool (hourly reservoir tracing), watch: [nodeIdx] (time series),
   *         watchLinks: [linkIdx], reportStep (s), onProgress(frac) }
   */
  function runEPS(p, topo, opts = {}) {
    const nN = topo.nN, nL = topo.nL;
    const eng = p.e;
    if (opts.minTankStep !== undefined) eng.ex.wl_set_min_tank_step(opts.minTankStep);
    const dur = p.getTime(C.DURATION);
    const repStep = opts.reportStep || 360;
    const pmin = new Float64Array(nN).fill(Infinity), pmax = new Float64Array(nN).fill(-Infinity), psum = new Float64Array(nN);
    const tmin = new Float64Array(nN);
    const vmax = new Float64Array(nL);
    const qsum = opts.flow ? new Float64Array(nL) : null;
    let nrep = 0;
    const watch = opts.watch || [], series = watch.map(() => []);
    const watchLinks = opts.watchLinks || [], lseries = watchLinks.map(() => []);
    const tankSeries = [];
    const tanks = []; for (let i = 0; i < nN; i++) if (topo.type[i] === 2) tanks.push(i);
    // extra demands: added as separate demand categories.
    //  pattern 'diurnal' -> follows the model's demand pattern "1" (development AADD)
    //  pattern 'window'  -> constant q between start and end hours (fire flow)
    const added = [];
    const patStep = p.getTime(C.PATTERNSTEP) || 3600;
    (opts.extraDemand || []).forEach((x, j) => {
      let pid = '1';
      if (x.pattern === 'window') {
        const n = Math.max(1, Math.ceil(dur / patStep));
        const f = [];
        for (let h = 0; h < n; h++) { const t0 = h * patStep / 3600; f.push(t0 >= x.start - 1e-9 && t0 < x.end - 1e-9 ? 1 : 0); }
        pid = 'XWIN' + j;
        p.setPattern(pid, f);
      } else if (x.pattern === 'const') pid = 'CONST';
      const cat = p.addDemand(x.node + 1, x.q, pid, 'extra' + j);
      added.push([x.node + 1, cat]);
    });
    const traceAcc = opts.trace ? { num: null, den: new Float64Array(nN), sources: null } : null;
    const lastTrace = { t: -1 };
    let lastProg = -1;
    p.openH(); p.initH(C.NOSAVE);
    try {
      let tstep = 0;
      do {
        const t = p.runH();
        if (t % repStep === 0 || t === dur) {
          const pres = p.allNodes(C.PRESSURE);
          for (let i = 0; i < nN; i++) {
            const v = pres[i];
            if (v < pmin[i]) { pmin[i] = v; tmin[i] = t; }
            if (v > pmax[i]) pmax[i] = v;
            psum[i] += v;
          }
          if (opts.velocity) {
            const vel = p.allLinks(C.VELOCITY);
            for (let k = 0; k < nL; k++) { const v = Math.abs(vel[k]); if (v > vmax[k]) vmax[k] = v; }
          }
          if (qsum) { const fl = p.allLinks(C.FLOW); for (let k = 0; k < nL; k++) qsum[k] += fl[k]; }
          nrep++;
          if (watch.length) watch.forEach((i, j) => series[j].push([t, pres[i]]));
          if (watchLinks.length) { const fl = p.allLinks(C.FLOW); watchLinks.forEach((k, j) => lseries[j].push([t, fl[k]])); }
          if (opts.tankSeries) { const hd = p.allNodes(C.HEAD); tankSeries.push([t, tanks.map(i => hd[i])]); }
          if (traceAcc && t % 3600 === 0 && t !== lastTrace.t) {
            lastTrace.t = t;
            const fl = p.allLinks(C.FLOW), dem = p.allNodes(C.DEMAND);
            const tr = traceSources(topo, fl);
            if (!traceAcc.num) { traceAcc.num = new Float64Array(tr.S * nN); traceAcc.sources = tr.sources; }
            for (let i = 0; i < nN; i++) {
              const d = Math.max(dem[i], 0) + 1e-9;
              traceAcc.den[i] += d;
              for (let j = 0; j < tr.S; j++) traceAcc.num[j * nN + i] += d * tr.frac[j * nN + i];
            }
          }
        }
        if (opts.onProgress && dur > 0) { const f = Math.floor(100 * t / dur); if (f !== lastProg) { lastProg = f; opts.onProgress(f / 100); } }
        tstep = p.nextH();
      } while (tstep > 0);
    } finally {
      p.closeH();
      for (let a = added.length - 1; a >= 0; a--) p.deleteDemand(added[a][0], added[a][1]);
    }
    const out = { pmin, pmax, pavg: psum.map(v => v / Math.max(nrep, 1)), tmin, nrep, series, lseries, tanks, tankSeries, vmax,
      qavg: qsum ? qsum.map(v => v / Math.max(nrep, 1)) : null };
    if (traceAcc && traceAcc.num) {
      const S = traceAcc.sources.length;
      const frac = new Float32Array(S * nN);
      for (let i = 0; i < nN; i++) for (let j = 0; j < S; j++) frac[j * nN + i] = traceAcc.num[j * nN + i] / traceAcc.den[i];
      out.trace = { sources: traceAcc.sources, frac, S };
    }
    return out;
  }

  /** Steady state at current settings; returns pressures, heads, flows, velocities */
  function runSteady(p) {
    let r = null;
    p.solveSteady(() => {
      r = { pres: p.allNodes(C.PRESSURE), head: p.allNodes(C.HEAD), flow: p.allLinks(C.FLOW), vel: p.allLinks(C.VELOCITY), hl: p.allLinks(C.HEADLOSS), dem: p.allNodes(C.DEMAND) };
    });
    r.code = p.lastRunCode;
    return r;
  }

  const api = { topology, traceSources, dominantSource, runEPS, runSteady };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HydroAnalysis = api;
})(typeof self !== 'undefined' ? self : this);

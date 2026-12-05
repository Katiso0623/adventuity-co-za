/*
 * sewer.js - gravity sewer capacity analysis by the contributor hydrograph method.
 *
 *  Each pipe contributes a 24-hour hydrograph at its upstream manhole: the land parcels it
 *  serves (counts of unit equivalents per unit hydrograph, or their water demand), leakage,
 *  groundwater infiltration and optionally stormwater ingress. Hydrographs are routed
 *  downstream by time lag at the full-bore (Manning) velocity, without attenuation, and the
 *  maximum flow in each pipe is compared with its full-bore capacity.
 *
 *  Peak wet weather flow follows either a stormwater ingress hydrograph, or the spare
 *  capacity allowance used in the Bloemfontein sewer masterplan:
 *    PWWF = peak dry weather flow incl. infiltration / (1 - spare)
 *
 *  Units: lengths m, diameters mm, flows l/s, volumes kl/day, unit hydrograph peaks and
 *  leakage in l/min per unit equivalent (UE), infiltration in l/min per m length per m diameter.
 *
 *  No external libraries; runs in the browser, a worker or Node.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ unit hydrographs
  // Red Book (CSIR "Neighbourhood planning and design", Table K.5) sewer unit hydrographs,
  // dimensionless hourly ordinates (hour 1..24), peak and leakage in l/min per UE,
  // and the share of the AADD that reaches the sewer.
  const RED_BOOK = [
    [1, 'Residential very low density', [0.15, 0.08, 0.06, 0.05, 0.05, 0.11, 0.67, 1.00, 0.87, 0.85, 0.82, 0.71, 0.56, 0.50, 0.46, 0.44, 0.41, 0.38, 0.45, 0.49, 0.45, 0.50, 0.40, 0.29], 1.69, 0.26, 40],
    [2, 'Residential low density', [0.17, 0.10, 0.05, 0.05, 0.05, 0.44, 1.00, 0.91, 0.94, 0.84, 0.74, 0.59, 0.48, 0.41, 0.40, 0.38, 0.39, 0.48, 0.53, 0.52, 0.51, 0.49, 0.42, 0.28], 1.04, 0.21, 55],
    [3, 'Residential medium density', [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.00, 0.98, 0.73, 0.66, 0.72, 0.65, 0.61, 0.57, 0.63, 0.66, 0.70, 0.68, 0.72, 0.70, 0.68, 0.57, 0.44, 0.22], 0.64, 0.19, 60],
    [4, 'Low-income housing', [0.09, 0.05, 0.06, 0.19, 0.49, 0.80, 0.83, 0.93, 1.00, 0.96, 0.89, 0.75, 0.71, 0.74, 0.76, 0.73, 0.70, 0.66, 0.59, 0.51, 0.38, 0.26, 0.18, 0.13], 0.21, 0.15, 70],
    [5, 'Group / cluster housing', [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.00, 0.98, 0.73, 0.66, 0.72, 0.65, 0.61, 0.57, 0.63, 0.66, 0.70, 0.68, 0.72, 0.70, 0.68, 0.57, 0.44, 0.22], 0.37, 0.14, 80],
    [6, 'Flats', [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.00, 0.98, 0.73, 0.66, 0.72, 0.65, 0.61, 0.57, 0.63, 0.66, 0.70, 0.68, 0.72, 0.70, 0.68, 0.57, 0.44, 0.22], 0.24, 0.21, 90],
    [7, 'Business / commercial', [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.00, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.10, 0.09], 2.46, 1.05, 80],
    [8, 'Educational', [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.00, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.10, 0.09], 4.97, 2.12, 65],
    [9, 'Municipal services / institutional', [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.00, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.10, 0.09], 1.93, 0.83, 80],
    [10, 'Industrial', [0.09, 0.07, 0.06, 0.05, 0.06, 0.10, 0.47, 0.68, 0.84, 0.93, 0.94, 0.89, 0.75, 0.81, 0.95, 1.00, 0.89, 0.66, 0.35, 0.22, 0.17, 0.14, 0.12, 0.10], 2.19, 1.04, 80],
    [11, 'Multipurpose / mixed / other', [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.00, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.10, 0.09], 1.75, 0.75, 60],
    [12, 'Agricultural holdings', [0.17, 0.10, 0.05, 0.05, 0.05, 0.44, 1.00, 0.91, 0.94, 0.84, 0.74, 0.59, 0.48, 0.41, 0.40, 0.38, 0.39, 0.48, 0.53, 0.52, 0.51, 0.49, 0.42, 0.28], 0.59, 0.15, 80],
    [13, 'None (public open space)', new Array(24).fill(0), 0, 0, 0],
    [14, 'Unknown', [0.09, 0.07, 0.06, 0.05, 0.08, 0.25, 0.69, 0.95, 1.00, 0.89, 0.87, 0.83, 0.60, 0.59, 0.53, 0.53, 0.47, 0.37, 0.28, 0.24, 0.20, 0.16, 0.15, 0.13], 0.55, 0.23, 55],
    [15, 'Large users (per kl AADD)', [0.09, 0.07, 0.06, 0.05, 0.08, 0.25, 0.69, 0.95, 1.00, 0.89, 0.87, 0.83, 0.60, 0.59, 0.53, 0.53, 0.47, 0.37, 0.28, 0.24, 0.20, 0.16, 0.15, 0.13], 0.50, 0.21, 60],
    // measured student accommodation hydrograph (Bloemfontein sewer logger, per student)
    [16, 'Student accommodation (measured)', [0.80, 0.73, 0.70, 0.68, 0.66, 0.68, 0.81, 0.91, 0.92, 0.96, 0.95, 1.00, 1.00, 0.96, 0.98, 0.95, 0.96, 0.94, 0.89, 0.94, 0.89, 0.90, 0.85, 0.81], 4.97, 1.24, 65]
  ].map(([id, name, ord, peak, leak, aaddPct]) => ({ id, name, ord, peak, leak, aaddPct }));

  // The unit hydrograph sets of the MMM sewer models (the program keeps them in .SAU files outside the model files). Numbered
  // 1 HRes, 2 MRes, 3 LRes, 4 business/commercial, 5 industrial, 6 large users, 7 day schools; the measured student
  // accommodation hydrograph is added as 16. A model file without its own hydrographs is read with the set that best
  // reproduces the results stored in it.
  const UH_SETS = [
    ["MMM Bloemfontein (Final unit hyd, Schools comm)", [
      [1, "Residential, high income (HRes)", [0.17, 0.1, 0.05, 0.05, 0.05, 0.8, 1.0, 0.91, 0.94, 0.84, 0.74, 0.59, 0.48, 0.41, 0.4, 0.38, 0.39, 0.48, 0.53, 0.52, 0.51, 0.49, 0.42, 0.29], 1.012, 0.208, 60.0],
      [2, "Residential, middle income (MRes)", [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.0, 0.98, 0.73, 0.66, 0.72, 0.7, 0.61, 0.57, 0.63, 0.66, 0.7, 0.68, 0.72, 0.7, 0.68, 0.57, 0.44, 0.22], 0.755, 0.104, 60.0],
      [3, "Residential, low income (LRes)", [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.0, 0.98, 0.73, 0.66, 0.72, 0.7, 0.61, 0.57, 0.63, 0.66, 0.7, 0.68, 0.72, 0.7, 0.68, 0.57, 0.44, 0.22], 0.566, 0.139, 60.0],
      [4, "Business / commercial", [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.0, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.1, 0.08], 3.414, 0.313, 60.0],
      [5, "Industrial", [0.0947, 0.0737, 0.0632, 0.0526, 0.0632, 0.1053, 0.4947, 0.7158, 0.8842, 0.9789, 0.9895, 0.9368, 0.7895, 0.8526, 1.0, 1.0526, 0.9368, 0.6947, 0.3684, 0.2316, 0.1789, 0.1474, 0.1263, 0.0947], 6.84, 0.417, 60.0],
      [6, "Large users", [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0], 0.139, 0.21, 60.0],
      [7, "Day schools", [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.059, 0.279, 0.5, 0.8, 1.0, 0.9, 0.8, 0.6, 0.4, 0.086, 0.005, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], 0.104, 0.002, 60.0]
    ]],
    ["MMM Red Book", [
      [1, "Residential, high income (HRes)", [0.17, 0.1, 0.05, 0.05, 0.05, 0.44, 1.0, 0.91, 0.94, 0.84, 0.74, 0.59, 0.48, 0.41, 0.4, 0.38, 0.39, 0.48, 0.53, 0.52, 0.51, 0.49, 0.42, 0.28], 1.04, 0.21, 55.0],
      [2, "Residential, middle income (MRes)", [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.0, 0.98, 0.73, 0.66, 0.72, 0.65, 0.61, 0.57, 0.63, 0.66, 0.7, 0.68, 0.72, 0.7, 0.68, 0.57, 0.44, 0.22], 0.64, 0.19, 60.0],
      [3, "Residential, low income (LRes)", [0.09, 0.05, 0.06, 0.19, 0.49, 0.8, 0.83, 0.93, 1.0, 0.96, 0.89, 0.75, 0.71, 0.74, 0.76, 0.73, 0.7, 0.66, 0.59, 0.51, 0.38, 0.26, 0.18, 0.13], 0.21, 0.15, 70.0],
      [4, "Business / commercial", [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.0, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.1, 0.09], 2.46, 1.05, 80.0],
      [5, "Industrial", [0.09, 0.07, 0.06, 0.05, 0.06, 0.1, 0.47, 0.68, 0.84, 0.93, 0.94, 0.89, 0.75, 0.81, 0.95, 1.0, 0.89, 0.66, 0.35, 0.22, 0.17, 0.14, 0.12, 0.1], 2.19, 1.04, 80.0],
      [6, "Large users", [0.09, 0.07, 0.06, 0.05, 0.08, 0.25, 0.69, 0.95, 1.0, 0.89, 0.87, 0.83, 0.6, 0.59, 0.53, 0.53, 0.47, 0.37, 0.28, 0.24, 0.2, 0.16, 0.15, 0.13], 0.5, 0.21, 60.0],
      [7, "Day schools", [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.0, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.1, 0.09], 4.97, 2.12, 65.0]
    ]],
    ["MMM Botshabelo master plan", [
      [1, "Residential, high income (HRes)", [0.17, 0.1, 0.05, 0.05, 0.05, 0.44, 1.0, 0.91, 0.94, 0.84, 0.74, 0.59, 0.48, 0.41, 0.4, 0.38, 0.39, 0.48, 0.53, 0.52, 0.51, 0.49, 0.42, 0.28], 1.04, 0.21, 55.0],
      [2, "Residential, middle income (MRes)", [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.0, 0.98, 0.73, 0.66, 0.72, 0.65, 0.61, 0.57, 0.63, 0.66, 0.7, 0.68, 0.72, 0.7, 0.68, 0.57, 0.44, 0.22], 0.64, 0.19, 60.0],
      [3, "Residential, low income (LRes)", [0.15, 0.09, 0.07, 0.05, 0.15, 0.77, 1.0, 0.98, 0.73, 0.66, 0.72, 0.65, 0.61, 0.57, 0.63, 0.66, 0.7, 0.68, 0.72, 0.7, 0.68, 0.57, 0.44, 0.22], 0.37, 0.14, 80.0],
      [4, "Business / commercial", [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.0, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.1, 0.09], 2.46, 1.05, 80.0],
      [5, "Industrial", [0.09, 0.07, 0.06, 0.05, 0.06, 0.1, 0.47, 0.68, 0.84, 0.93, 0.94, 0.89, 0.75, 0.81, 0.95, 1.0, 0.89, 0.66, 0.35, 0.22, 0.17, 0.14, 0.12, 0.1], 2.19, 1.04, 80.0],
      [6, "Large users", [0.09, 0.07, 0.06, 0.05, 0.08, 0.25, 0.69, 0.95, 1.0, 0.89, 0.87, 0.83, 0.6, 0.59, 0.53, 0.53, 0.47, 0.37, 0.28, 0.24, 0.2, 0.16, 0.15, 0.13], 0.5, 0.21, 60.0],
      [7, "Day schools", [0.08, 0.07, 0.06, 0.05, 0.06, 0.08, 0.15, 0.34, 0.83, 0.94, 1.0, 0.98, 0.94, 0.89, 0.88, 0.92, 0.84, 0.35, 0.22, 0.15, 0.12, 0.11, 0.1, 0.09], 4.97, 2.12, 65.0]
    ]]
  ].map(([name, rows]) => ({ name, list: rows.map(([id, nm, ord, peak, leak, aaddPct]) => ({ id, name: nm, ord, peak, leak, aaddPct })).concat([Object.assign({}, RED_BOOK[15], { id: 16 })]) }));

  /** daily volume of one UE of a unit hydrograph (litres): the domestic part and the leakage */
  function uhVolume(u) {
    const mean = u.ord.reduce((a, b) => a + b, 0) / u.ord.length;
    return { domestic: mean * u.peak * 1440, leak: u.leak * 1440, total: mean * u.peak * 1440 + u.leak * 1440 };
  }

  // ------------------------------------------------------------------ hydraulics
  /** full-bore capacity (l/s) and velocity (m/s) of a circular pipe by Manning */
  function manningFull(dmm, slope, n, rExp) {
    const D = dmm / 1000;
    if (!(D > 0) || !(slope > 0) || !(n > 0)) return { q: 0, v: 0 };
    const A = Math.PI * D * D / 4, R = D / 4;
    // rExp: the exponent on the hydraulic radius (2/3; some programs round it to 0.67, about 1 % less capacity)
    const v = Math.pow(R, rExp > 0 ? rExp : 2 / 3) * Math.sqrt(slope) / n;
    return { q: v * A * 1000, v };
  }
  /** slope giving a full-bore velocity v (m/s) */
  function slopeForVelocity(dmm, v, n) {
    const R = dmm / 4000;
    return Math.pow(v * n / Math.pow(R, 2 / 3), 2);
  }
  /** depth (mm) and velocity (m/s) of partly full flow q in a circular pipe (Manning, bisection on the angle) */
  function partFull(q, dmm, slope, n) {
    const D = dmm / 1000;
    const full = manningFull(dmm, slope, n);
    if (!(q > 0) || !(full.q > 0)) return { depth: 0, v: 0 };
    if (q >= full.q) return { depth: dmm, v: full.v };
    let lo = 0, hi = 2 * Math.PI;
    for (let it = 0; it < 50; it++) {
      const th = (lo + hi) / 2;
      const A = D * D / 8 * (th - Math.sin(th)), P = D * th / 2;
      const Q = A * Math.pow(A / P, 2 / 3) * Math.sqrt(slope) / n * 1000;
      if (Q < q) lo = th; else hi = th;
    }
    const th = (lo + hi) / 2;
    const A = D * D / 8 * (th - Math.sin(th));
    return { depth: D / 2 * (1 - Math.cos(th / 2)) * 1000, v: q / 1000 / A };
  }

  // ------------------------------------------------------------------ hydrographs
  /**
   * value of a periodic hydrograph (samples h at spacing dt hours, period 24 h) at time t (hours),
   * with the peak capturing of the contributor hydrograph method: where the flow rises towards
   * the next sample the later (higher) value is taken, otherwise it is interpolated.
   */
  function sampleAt(h, dt, t) {
    const n = h.length, P = n * dt;
    let T = t % P; if (T < 0) T += P;
    const i1 = Math.floor(T / dt + 1e-9) % n, i2 = (i1 + 1) % n;
    const f = T / dt - Math.floor(T / dt + 1e-9);
    if (f < 1e-9) return h[i1];
    const q1 = h[i1], q2 = h[i2];
    if (q2 > q1) return q2;
    return q1 + (q2 - q1) * f;
  }
  /** the 24 hourly ordinates of a unit hydrograph on a time grid of nT steps (ordinate k at hour k) */
  function uhOnGrid(ord, nT) {
    const dt = 24 / nT, out = new Float64Array(nT);
    // ordinates: hour 1..24 -> t = 1..24 h (hour 24 at midnight); put them on an hourly ring starting at t = 0
    const ring = new Float64Array(24);
    for (let k = 0; k < 24; k++) ring[(k + 1) % 24] = ord[k] || 0;
    for (let i = 0; i < nT; i++) out[i] = sampleAt(ring, 1, i * dt);
    return out;
  }
  /** shift a periodic hydrograph later by lag hours, with peak capturing */
  function shift(h, dt, lag, out) {
    const n = h.length;
    if (!(lag > 1e-9)) { out.set(h); return out; }
    for (let i = 0; i < n; i++) out[i] = sampleAt(h, dt, i * dt - lag);
    return out;
  }
  const maxOf = (h) => { let m = -Infinity, k = 0; for (let i = 0; i < h.length; i++) if (h[i] > m) { m = h[i]; k = i; } return [m, k]; };
  const minOf = (h) => { let m = Infinity; for (let i = 0; i < h.length; i++) if (h[i] < m) m = h[i]; return m; };
  const meanOf = (h) => { let s = 0; for (let i = 0; i < h.length; i++) s += h[i]; return s / h.length; };

  // ------------------------------------------------------------------ network
  /**
   * Build an indexed network from a plain model:
   *  nodes: [{id, x, y, ground, type: 'mh' | 'pump' | 'div' | 'out', name}]
   *  pipes: [{id, from, to, d, len, slope, usInv, dsInv, n, kind: 'gravity' | 'rising', exists,
   *           uh: {uhId: count}, aadd (kl/day), pctAadd, infil, addLen, pts: [[x, y]...],
   *           pctFlow (rising mains from one pump structure), res: {maxFlow, ...} stored results}]
   *  pumps: [{node, duty (l/s), kind: 'C' | 'V'}]
   *  diversions: [{node, pipe, table: [{q, pct}]}]  (categories in ascending flow)
   *  userHydrographs: [{node, flows: [24 hourly l/s]}]
   *  uh: unit hydrographs (default: Red Book)
   */
  function build(model, opts) {
    opts = opts || {};
    const nodes = model.nodes || [], pipes = model.pipes || [];
    const nIdx = new Map(nodes.map((n, i) => [String(n.id), i]));
    const warnings = [];
    const nN = nodes.length, nP = pipes.length;
    const from = new Int32Array(nP), to = new Int32Array(nP);
    const nDefault = opts.n || 0.012, minVel = opts.minSlopeVelocity || 0.7;
    const rExp = Number(opts.rExp || (model.settings && model.settings.rExp)) || 2 / 3;
    const qFull = new Float64Array(nP), vFull = new Float64Array(nP), lag = new Float64Array(nP), slope = new Float64Array(nP), len = new Float64Array(nP);
    const rising = new Uint8Array(nP);
    let missing = 0;
    for (let k = 0; k < nP; k++) {
      const p = pipes[k];
      const a = nIdx.get(String(p.from)), b = nIdx.get(String(p.to));
      if (a === undefined || b === undefined) { from[k] = -1; to[k] = -1; missing++; continue; }
      from[k] = a; to[k] = b;
      rising[k] = p.kind === 'rising' ? 1 : 0;
      const A = nodes[a], B = nodes[b];
      let L = Number(p.len);
      if (!(L > 0)) {
        let s = 0, prev = [A.x, A.y];
        for (const q of (p.pts || [])) { s += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
        s += Math.hypot(B.x - prev[0], B.y - prev[1]);
        L = s;
      }
      len[k] = L;
      let S = Number(p.slope);
      if (!(S > 0) && Number.isFinite(p.usInv) && Number.isFinite(p.dsInv) && L > 0) S = (p.usInv - p.dsInv) / L;
      if (!(S > 0)) S = slopeForVelocity(p.d, minVel, p.n || nDefault);
      slope[k] = S;
      if (rising[k]) { qFull[k] = Infinity; vFull[k] = Infinity; lag[k] = 0; continue; }
      const f = manningFull(p.d, S, p.n || nDefault, rExp);
      qFull[k] = f.q; vFull[k] = f.v;
      lag[k] = f.v > 0 ? L / f.v / 3600 : 0;
    }
    if (missing) warnings.push(`${missing} pipe(s) refer to structures that are not in the model and were left out`);
    // downstream adjacency
    const outs = Array.from({ length: nN }, () => []), ins = Array.from({ length: nN }, () => []);
    for (let k = 0; k < nP; k++) if (from[k] >= 0) { outs[from[k]].push(k); ins[to[k]].push(k); }
    // topological order of pipes (Kahn on structures)
    const indeg = new Int32Array(nN);
    for (let k = 0; k < nP; k++) if (from[k] >= 0) indeg[to[k]]++;
    const queue = [];
    for (let i = 0; i < nN; i++) if (indeg[i] === 0) queue.push(i);
    const nodeOrder = [], seen = new Uint8Array(nN);
    while (queue.length) {
      const i = queue.pop(); if (seen[i]) continue; seen[i] = 1; nodeOrder.push(i);
      for (const k of outs[i]) if (--indeg[to[k]] === 0) queue.push(to[k]);
    }
    if (nodeOrder.length < nN) {
      const loop = [];
      for (let i = 0; i < nN; i++) if (!seen[i]) { loop.push(i); nodeOrder.push(i); }
      warnings.push(`${loop.length} structure(s) lie on a closed loop of pipes; flows around the loop are approximate (e.g. ${loop.slice(0, 3).map(i => nodes[i].id).join(', ')})`);
    }
    const pumpAt = new Map();
    for (const pm of model.pumps || []) {
      const i = nIdx.get(String(pm.node)); if (i === undefined) continue;
      const e = pumpAt.get(i) || { duty: 0, kind: pm.kind || 'C', pumps: [] };
      e.duty += Number(pm.duty) || 0; e.pumps.push(pm); if (pm.kind === 'V') e.kind = 'V';
      pumpAt.set(i, e);
    }
    const divAt = new Map();
    for (const dv of model.diversions || []) {
      const i = nIdx.get(String(dv.node)); if (i === undefined) continue;
      const k = pipes.findIndex(p => String(p.id) === String(dv.pipe));
      if (k < 0) continue;
      if (!divAt.has(i)) divAt.set(i, []);
      divAt.get(i).push({ pipe: k, table: (dv.table || []).slice().sort((a, b) => a.q - b.q) });
    }
    const userAt = new Map();
    for (const u of model.userHydrographs || []) { const i = nIdx.get(String(u.node)); if (i !== undefined) { if (!userAt.has(i)) userAt.set(i, []); userAt.get(i).push(u.flows); } }
    const outfalls = [];
    for (let i = 0; i < nN; i++) if (!outs[i].length && ins[i].length) outfalls.push(i);
    const pIdx = new Map(pipes.map((p, k) => [String(p.id), k]));
    return { model, nodes, pipes, nIdx, pIdx, nN, nP, from, to, qFull, vFull, lag, slope, len, rising, outs, ins, nodeOrder, pumpAt, divAt, userAt, outfalls, warnings };
  }

  // ------------------------------------------------------------------ analysis
  /**
   * Analyse a built network.
   *  opts.dtMin     time step (min), default 15
   *  opts.method    'peak' (unit hydrograph peaks) or 'aadd' (volume scaled to % of the AADD), default from the model or 'peak'
   *  opts.infil     infiltration (l/min per m length per m diameter) where a pipe has none, default 0.04
   *  opts.spare     spare capacity a pipe must keep at the peak (fraction; 0.05 by default), used when opts.storm is not given
   *  opts.storm     {peak (mm/h), ingress (%), start, end (h)} stormwater ingress on a 50 m strip along each pipe
   *  opts.extra     added contributors: [{node | pipe, uh, count} | {node | pipe, kld, uh} | {node, flows: [24 l/s]}]
   *  opts.uh        unit hydrographs (default the model's, else Red Book)
   *  opts.keep      keep each pipe's hydrograph (Float32Array per pipe) for charts
   */
  function analyse(net, opts) {
    opts = opts || {};
    const m = net.model;
    const dtMin = opts.dtMin || (m.settings && m.settings.dtMin) || 15;
    const nT = Math.max(24, Math.round(24 * 60 / dtMin)), dt = 24 / nT;
    const method = opts.method || (m.settings && m.settings.method) || 'peak';
    const infilDefault = opts.infil !== undefined ? opts.infil : (m.settings && Number.isFinite(m.settings.infil) ? m.settings.infil : 0.04);
    const addDiam = (m.settings && m.settings.addDiam) || 150;
    const zeroInfilIsDefault = (opts.zeroInfil || (m.settings && m.settings.zeroInfil) || 'default') === 'default';
    const spare = opts.storm ? 0 : (opts.spare !== undefined ? opts.spare : 0.05);
    const uhs = opts.uh || m.uh || RED_BOOK;
    const uhById = new Map(uhs.map(u => [String(u.id), u]));
    const grid = new Map();
    const uhGrid = (u) => { let g = grid.get(u); if (!g) { g = uhOnGrid(u.ord, nT); grid.set(u, g); } return g; };
    const { nN, nP, from, to, qFull, lag, len, rising, outs, ins, nodeOrder, pumpAt, divAt, userAt, pipes } = net;
    // storm pattern (mm/h) on the grid
    let storm = null;
    if (opts.storm && opts.storm.peak > 0 && opts.storm.ingress > 0) {
      storm = new Float64Array(nT);
      const s0 = opts.storm.start || 0, s1 = opts.storm.end || 24, mid = (s0 + s1) / 2;
      for (let i = 0; i < nT; i++) { const t = i * dt; if (t >= s0 && t <= s1) storm[i] = opts.storm.peak * (t <= mid ? (t - s0) / (mid - s0 || 1) : (s1 - t) / (s1 - mid || 1)); }
    }
    // extra contributors, by pipe (local inflow) or by structure (added at the manhole)
    const extraPipe = new Map(), extraNode = new Map();
    // each added hydrograph carries its exact mean flow, so that volumes do not take on the peak capturing
    const pushExtra = (mp, k, h) => { const e = mp.get(k); if (e) { for (let i = 0; i < nT; i++) e[i] += h[i]; e.mean += h.mean; } else { const c = Float64Array.from(h); c.mean = h.mean; mp.set(k, c); } };
    const extraHydro = (x) => {
      const h = new Float64Array(nT);
      if (Array.isArray(x.flows) && x.flows.length) {
        const ring = Float64Array.from(x.flows); const step = 24 / ring.length;
        for (let i = 0; i < nT; i++) h[i] = sampleAt(ring, step, i * dt);
        h.mean = meanOf(ring);
        return h;
      }
      const u = uhById.get(String(x.uh)) || uhById.get('2') || uhs[0];
      const g = uhGrid(u);
      let count = Number(x.count);
      if (!(count > 0) && Number(x.kld) > 0) { const v = uhVolume(u); count = v.total > 0 ? x.kld * 1000 / v.total : 0; }
      if (!(count > 0)) return null;
      for (let i = 0; i < nT; i++) h[i] = count * (u.peak * g[i] + u.leak) / 60;
      h.mean = count * uhVolume(u).total / 86400;
      return h;
    };
    for (const x of opts.extra || []) {
      const h = extraHydro(x); if (!h) continue;
      if (x.pipe !== undefined && net.pIdx.has(String(x.pipe))) pushExtra(extraPipe, net.pIdx.get(String(x.pipe)), h);
      else if (x.node !== undefined && net.nIdx.has(String(x.node))) pushExtra(extraNode, net.nIdx.get(String(x.node)), h);
    }
    // per pipe local inflow; sets localVol[k], its exact mean flow (l/s) for the day's volume
    const localVol = new Float64Array(nP);
    const local = (k) => {
      const p = pipes[k];
      const h = new Float64Array(nT);
      let dom = null, exact = 0, leak = 0;
      const counts = p.uh || {};
      for (const id in counts) {
        const c = Number(counts[id]); if (!(c > 0)) continue;
        const u = uhById.get(String(id)); if (!u) continue;
        const g = uhGrid(u);
        if (!dom) dom = new Float64Array(nT);
        for (let i = 0; i < nT; i++) dom[i] += c * u.peak * g[i] / 60;
        leak += c * u.leak / 60;
        exact += c * uhVolume(u).total / 86400;
      }
      if (method === 'aadd' && Number(p.aadd) > 0) {
        // the composite shape, scaled so that the day's volume (incl. leakage) is the sewer share of the AADD
        const pct = Number.isFinite(Number(p.pctAadd)) && p.pctAadd !== null && p.pctAadd !== '' ? Number(p.pctAadd) : 60;
        const target = p.aadd * pct / 100 / 86.4; // mean l/s
        if (dom && exact > 0) { const f = target / exact; for (let i = 0; i < nT; i++) h[i] = (dom[i] + leak) * f; }
        else for (let i = 0; i < nT; i++) h[i] = target;
        exact = target;
      } else if (dom) { for (let i = 0; i < nT; i++) h[i] = dom[i] + leak; }
      // infiltration through joints, on the pipe and on any secondary pipes it stands for
      if (!rising[k]) {
        // a rate of 0 stored on a pipe can mean 'none' or 'the project's default'; opts.zeroInfil picks ('default' unless told)
        const rate = Number.isFinite(p.infil) && !(p.infil === 0 && zeroInfilIsDefault) ? p.infil : infilDefault;
        const q = rate * (len[k] * (p.d || 0) / 1000 + (Number(p.addLen) || 0) * addDiam / 1000) / 60;
        if (q > 0) { for (let i = 0; i < nT; i++) h[i] += q; exact += q; }
        if (storm) { const f = opts.storm.ingress / 100 * 50 * (len[k] + (Number(p.addLen) || 0)) / 3600; for (let i = 0; i < nT; i++) h[i] += storm[i] * f; exact += meanOf(storm) * f; }
      }
      const e = extraPipe.get(k); if (e) { for (let i = 0; i < nT; i++) h[i] += e[i]; exact += e.mean; }
      localVol[k] = exact;
      return h;
    };
    // route
    const inflow = new Array(nN);         // hydrograph arriving at each structure from upstream pipes
    const pipeQ = new Array(nP);          // hydrograph in each pipe (at its upstream end)
    const maxFlow = new Float64Array(nP), minFlow = new Float64Array(nP), tMax = new Float64Array(nP), meanFlow = new Float64Array(nP), localMean = new Float64Array(nP);
    const usCont = new Float64Array(nP);  // upstream continuous pumping (l/s) carried by each pipe
    const nodeCont = new Float64Array(nN);
    const nodeMax = new Float64Array(nN), overflow = new Uint8Array(nN);
    const nodeVol = new Float64Array(nN), volFlow = new Float64Array(nP); // mean flows (l/s) for the day's volume
    for (const [i, h] of extraNode) nodeVol[i] += h.mean;
    for (const [i, list] of userAt) for (const fl of list) nodeVol[i] += fl.reduce((a, b) => a + b, 0) / (fl.length || 1);
    const pumpRes = [];
    const tmp = new Float64Array(nT);
    const addTo = (i, h) => { if (!inflow[i]) inflow[i] = new Float64Array(nT); const a = inflow[i]; for (let t = 0; t < nT; t++) a[t] += h[t]; };
    for (const i of nodeOrder) {
      let hin = inflow[i] || new Float64Array(nT);
      const xs = extraNode.get(i); if (xs) for (let t = 0; t < nT; t++) hin[t] += xs[t];
      const us = userAt.get(i); if (us) for (const fl of us) { const ring = Float64Array.from(fl), step = 24 / ring.length; for (let t = 0; t < nT; t++) hin[t] += sampleAt(ring, step, t * dt); }
      nodeMax[i] = maxOf(hin)[0];
      let cont = 0;
      for (const k of ins[i]) cont += usCont[k];
      const o = outs[i];
      if (!o.length) { inflow[i] = hin; nodeCont[i] = cont; continue; }
      // pump structure: what leaves through the rising main(s)
      const pm = pumpAt.get(i);
      if (pm) {
        const [qin] = maxOf(hin), mean = meanOf(hin);
        const r = { node: i, duty: pm.duty, kind: pm.kind, maxIn: qin, meanIn: mean, spare: pm.duty > 0 ? (pm.duty - qin) / pm.duty : -Infinity };
        pumpRes.push(r);
        if (pm.kind === 'C' && pm.duty > 0) {
          // a continuous pump delivers its duty flow while it runs (its volume is still what comes in)
          hin = new Float64Array(nT).fill(pm.duty);
          if (pm.duty < mean) r.short = true;
          cont = pm.duty;
        }
      }
      nodeCont[i] = cont;
      // share of the outflow per downstream pipe
      const div = divAt.get(i);
      const shares = o.map(() => new Float64Array(nT));
      if (o.length === 1) shares[0].set(hin);
      else if (div && div.length) {
        // diversion table: the inflow up to each category's flow is split by that category's percentages
        const cats = [...new Set(div.flatMap(d => d.table.map(c => c.q)))].filter(Number.isFinite).sort((a, b) => a - b);
        if (!cats.length) cats.push(Infinity);
        const pctFor = (k, j) => { const d = div.find(x => x.pipe === k); if (!d || !d.table.length) return 0; const c = d.table.find(c => c.q >= cats[j]) || d.table[d.table.length - 1]; return Number(c.pct) || 0; };
        const P = cats.map((_, j) => { const p = o.map(k => pctFor(k, j)); const s = p.reduce((a, b) => a + b, 0); return p.map(v => s > 0 ? v / s : 1 / o.length); });
        for (let t = 0; t < nT; t++) {
          let rem = hin[t], last = 0;
          for (let j = 0; j <= cats.length && rem > 0; j++) {
            const top = j < cats.length ? cats[j] : Infinity;
            const band = Math.min(rem, top - last);
            const w = P[Math.min(j, cats.length - 1)];
            for (let q = 0; q < o.length; q++) shares[q][t] += band * w[q];
            rem -= band; last = top;
          }
        }
      } else {
        // several pipes leave a structure without a diversion table: rising mains by their percentage, gravity pipes by capacity
        const w = o.map(k => rising[k] ? (Number(pipes[k].pctFlow) || 100 / o.length) : qFull[k] || 1);
        const W = w.reduce((a, b) => a + b, 0) || 1;
        for (let j = 0; j < o.length; j++) for (let t = 0; t < nT; t++) shares[j][t] = hin[t] * w[j] / W;
      }
      const hinMean = meanOf(hin);
      for (let j = 0; j < o.length; j++) {
        const k = o[j];
        const h = local(k);
        localMean[k] = meanOf(h);
        const frac = o.length === 1 ? 1 : (hinMean > 0 ? meanOf(shares[j]) / hinMean : 1 / o.length);
        for (let t = 0; t < nT; t++) h[t] += shares[j][t];
        pipeQ[k] = h;
        const [mx, im] = maxOf(h);
        maxFlow[k] = mx; tMax[k] = im * dt; minFlow[k] = minOf(h); meanFlow[k] = meanOf(h);
        // the day's volume is carried separately, so that a continuous pump passes on what it receives
        volFlow[k] = localVol[k] + frac * nodeVol[i];
        nodeVol[to[k]] += volFlow[k];
        usCont[k] = cont * frac;
        if (!rising[k] && mx > qFull[k]) overflow[i] = 1;
        addTo(to[k], shift(h, dt, lag[k], tmp));
      }
      if (!opts.keep) inflow[i] = null;
    }
    // results per pipe
    const pwwf = new Float64Array(nP), ratio = new Float64Array(nP), absSpare = new Float64Array(nP), relSpare = new Float64Array(nP);
    let insufficient = 0, insufficientLen = 0;
    for (let k = 0; k < nP; k++) {
      if (from[k] < 0) { ratio[k] = NaN; continue; }
      pwwf[k] = maxFlow[k] / (1 - spare);
      if (rising[k]) { ratio[k] = NaN; continue; }
      const cap = qFull[k];
      ratio[k] = cap > 0 ? pwwf[k] / cap : Infinity;
      absSpare[k] = cap > 0 ? (cap - maxFlow[k]) / cap * 100 : -Infinity;
      relSpare[k] = cap - usCont[k] > 0 ? (cap - maxFlow[k]) / (cap - usCont[k]) * 100 : -Infinity;
      if (ratio[k] > 1) { insufficient++; insufficientLen += len[k]; }
    }
    // outfalls (treatment works)
    const outfallRes = net.outfalls.map(i => {
      const h = inflow[i] || new Float64Array(nT);
      const [mx, im] = maxOf(h);
      return { node: i, id: net.nodes[i].id, name: net.nodes[i].name || '', adwfKld: nodeVol[i] * 86.4, pdwfLps: mx, pwwfLps: mx / (1 - spare), tPeak: im * dt, hydro: Array.from(h) };
    });
    return { nT, dt, method, spare, maxFlow, minFlow, meanFlow, volFlow, nodeVol, tMax, pwwf, ratio, absSpare, relSpare, usCont, localMean, nodeMax, overflow, pumps: pumpRes, outfalls: outfallRes, insufficient, insufficientLen, pipeQ: opts.keep ? pipeQ : null, warnings: net.warnings.slice() };
  }

  // ------------------------------------------------------------------ tracing
  /** pipes downstream of structure i to the outfall(s), in flow order; at a split every branch that carries flow is followed */
  function downstream(net, i, res) {
    const path = [], seen = new Set();
    let frontier = [i];
    while (frontier.length) {
      const next = [];
      for (const n of frontier) {
        const o = net.outs[n];
        for (const k of o) {
          if (seen.has(k)) continue;
          if (o.length > 1 && res && !(res.meanFlow[k] > 0)) continue;
          seen.add(k); path.push(k); next.push(net.to[k]);
        }
      }
      frontier = next;
      if (path.length > 200000) break;
    }
    return path;
  }
  /** the outfall reached from structure i (following the largest branch at splits) */
  function outfallOf(net, i, res) {
    let n = i, guard = 0;
    const visited = new Set();
    while (net.outs[n].length && guard++ < 1e6) {
      if (visited.has(n)) break; visited.add(n);
      const o = net.outs[n];
      let k = o[0];
      if (o.length > 1 && res) for (const c of o) if (res.meanFlow[c] > res.meanFlow[k]) k = c;
      n = net.to[k];
    }
    return n;
  }
  /** all pipes upstream of structure i (its catchment) */
  function upstream(net, i) {
    const out = [], seen = new Uint8Array(net.nN), stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const n = stack.pop();
      for (const k of net.ins[n]) { out.push(k); const a = net.from[k]; if (!seen[a]) { seen[a] = 1; stack.push(a); } }
    }
    return out;
  }
  /** nearest structure (optionally only those with a downstream gravity pipe) */
  function nearestNode(net, x, y, filter) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < net.nN; i++) {
      const n = net.nodes[i];
      if (!Number.isFinite(n.x)) continue;
      if (filter && !filter(i)) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bd) { bd = d; best = i; }
    }
    return { i: best, dist: bd };
  }
  /** nearest point on a gravity pipe; returns the pipe and its upstream structure */
  function nearestPipe(net, x, y) {
    let best = -1, bd = Infinity;
    for (let k = 0; k < net.nP; k++) {
      if (net.from[k] < 0 || net.rising[k]) continue;
      const pts = pipePoints(net, k);
      for (let j = 1; j < pts.length; j++) {
        const [ax, ay] = pts[j - 1], [bx, by] = pts[j];
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        let t = L2 > 0 ? ((x - ax) * dx + (y - ay) * dy) / L2 : 0; t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(ax + t * dx - x, ay + t * dy - y);
        if (d < bd) { bd = d; best = k; }
      }
    }
    return { k: best, dist: bd, node: best >= 0 ? net.from[best] : -1 };
  }
  function pipePoints(net, k) {
    const a = net.nodes[net.from[k]], b = net.nodes[net.to[k]];
    return [[a.x, a.y], ...(net.pipes[k].pts || []), [b.x, b.y]];
  }

  /**
   * Compare the network without and with a development along its downstream path.
   * Returns the pipes on the path with both ratios, and the sections (runs of consecutive pipes)
   * that are over capacity, grouped by diameter.
   */
  function compare(net, base, withDev, path) {
    const rows = path.map(k => ({
      k, id: net.pipes[k].id, from: net.nodes[net.from[k]].id, to: net.nodes[net.to[k]].id, d: net.pipes[k].d, len: net.len[k],
      cap: net.qFull[k], q0: base.maxFlow[k], q1: withDev.maxFlow[k], pwwf0: base.pwwf[k], pwwf1: withDev.pwwf[k], r0: base.ratio[k], r1: withDev.ratio[k], rising: !!net.rising[k]
    }));
    const sections = (key) => {
      const out = [];
      let cur = null;
      for (const r of rows) {
        const bad = !r.rising && r[key] > 1;
        if (bad && cur && cur.d === r.d && cur.last === r.from) { cur.len += r.len; cur.to = r.to; cur.last = r.to; cur.pipes.push(r.id); cur.worst = Math.max(cur.worst, r[key]); }
        else if (bad) { cur = { d: r.d, len: r.len, from: r.from, to: r.to, last: r.to, pipes: [r.id], worst: r[key] }; out.push(cur); }
        else cur = null;
      }
      // merge sections of the same diameter that are separated only by short sufficient runs
      return out.map(s => ({ d: s.d, len: s.len, from: s.from, to: s.to, pipes: s.pipes, worst: s.worst }));
    };
    const s0 = sections('r0'), s1 = sections('r1');
    const worst = (key) => rows.reduce((a, r) => (!r.rising && r[key] > a ? r[key] : a), 0);
    const byDiam = (ss) => { const m = new Map(); for (const s of ss) m.set(s.d, (m.get(s.d) || 0) + s.len); return [...m].sort((a, b) => a[0] - b[0]).map(([d, l]) => ({ d, len: l })); };
    return { rows, sq: { sections: s0, byDiam: byDiam(s0), worst: worst('r0'), ok: !s0.length }, dev: { sections: s1, byDiam: byDiam(s1), worst: worst('r1'), ok: !s1.length },
      newSections: s1.filter(s => !s0.some(t => t.pipes.some(p => s.pipes.includes(p)))) };
  }

  // ------------------------------------------------------------------ development flows
  /**
   * The sewer flow of a development: its UE count on a unit hydrograph, from units and the
   * unit hydrograph (or the average dry weather flow).
   */
  function devFlow(spec, uhs) {
    uhs = uhs || RED_BOOK;
    const u = uhs.find(x => String(x.id) === String(spec.uh)) || uhs.find(x => x.id === 2) || uhs[0];
    const v = uhVolume(u);
    let count = Number(spec.count);
    if (!(count > 0) && Number(spec.kld) > 0) count = v.total > 0 ? spec.kld * 1000 / v.total : 0;
    const adwfKld = count * v.total / 1000;
    const pdwfLps = count * (u.peak + u.leak) / 60;
    return { uh: u.id, uhName: u.name, count, adwfKld, pdwfLps, peakFactor: adwfKld > 0 ? pdwfLps / (adwfKld / 86.4) : NaN };
  }

  const api = { RED_BOOK, UH_SETS, uhVolume, manningFull, slopeForVelocity, partFull, sampleAt, uhOnGrid, shift, build, analyse, downstream, upstream, outfallOf, nearestNode, nearestPipe, pipePoints, compare, devFlow };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sewer = api;
})(typeof self !== 'undefined' ? self : this);

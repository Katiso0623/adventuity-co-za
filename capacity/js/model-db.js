/*
 * model-db.js - converts a hydraulic model database (from a .wlz model file) into
 *  (1) a structured network model for the capacity-analysis app, and
 *  (2) an EPANET 2.3 input file (.inp) for the hydraulic engine.
 * Requires archive.js (Archive.SQLiteReader, Archive.guidKey, Archive.wkbPoints).
 */
(function (root) {
  'use strict';
  const W = (typeof module !== 'undefined' && module.exports) ? require('./archive.js') : root.Archive;

  const num = (v, d = 0) => (v === null || v === undefined || v === '' || !isFinite(v)) ? d : Number(v);
  const str = (v) => (v === null || v === undefined) ? '' : String(v).trim();
  const fmt = (v, d = 4) => {
    if (!isFinite(v)) return '0';
    const s = Number(v).toFixed(d);
    return s.indexOf('.') >= 0 ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  };

  function parseVolumeMl(subName) {
    // e.g. "136 Ml", "46.409 Ml", "56.826", "0.75 Ml", "9 Mℓ", "2 x 15 Ml", "750 kl", "450 m3"
    const t = str(subName).replace(/(\d),(\d)/g, '$1.$2');
    if (!t) return null;
    const mult = /([0-9]*\.?[0-9]+)\s*[x×]\s*([0-9]*\.?[0-9]+)/i.exec(t);
    let v;
    if (mult) v = Number(mult[1]) * Number(mult[2]);
    else { const m = t.match(/([0-9]*\.?[0-9]+)/); if (!m) return null; v = Number(m[1]); }
    if (/k[lℓ]\b|kilolit|m3|m³/i.test(t)) v /= 1000;
    return isFinite(v) ? v : null;
  }

  function blobDoubles(b) {
    if (!b || !b.length) return [];
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const out = [];
    for (let i = 0; i + 8 <= b.length; i += 8) out.push(dv.getFloat64(i, true));
    return out;
  }

  /** Parse the model's stored rule text into EPANET [RULES] lines. */
  function parseRules(text) {
    if (!text) return [];
    const lines = [];
    for (let raw of text.split('|')) {
      raw = raw.trim();
      if (raw.startsWith('"')) raw = raw.slice(1);
      if (raw.endsWith('"')) raw = raw.slice(0, -1);
      lines.push(raw.replace(/\t/g, '  '));
    }
    return lines;
  }

  /**
   * Group rule lines into rule blocks and translate the model's rule semantics to EPANET:
   *  - "NODE x HEAD" in the model file refers to pressure head -> EPANET "NODE x PRESSURE".
   * Rules referencing unknown objects are dropped (returned in `dropped`).
   */
  function translateRules(lines, has) {
    const blocks = [];
    let cur = null;
    for (const l of lines) {
      const code = l.split(';')[0].trim();
      if (!code) continue;
      if (/^rule\s+/i.test(code)) {
        cur = { name: code.replace(/^rule\s+/i, '').trim().replace(/\s+/g, '_'), lines: [] };
        blocks.push(cur);
        continue;
      }
      if (cur) cur.lines.push(code);
    }
    const ok = [], dropped = [];
    for (const b of blocks) {
      let valid = b.lines.length > 0;
      const out = [];
      for (let l of b.lines) {
        const toks = l.split(/\s+/);
        for (let i = 0; i < toks.length - 1; i++) {
          const k = toks[i].toUpperCase();
          if (['TANK', 'NODE', 'JUNCTION', 'RESERVOIR'].includes(k) && !has.node(toks[i + 1])) valid = false;
          if (['LINK', 'PIPE', 'PUMP', 'VALVE'].includes(k) && !has.link(toks[i + 1])) valid = false;
        }
        // NODE <id> HEAD -> NODE <id> PRESSURE  (the model file's head = pressure head)
        l = l.replace(/\b(node|junction)\s+(\S+)\s+head\b/ig, (m, a, b2) => a + ' ' + b2 + ' PRESSURE');
        out.push(l);
      }
      const nThen = out.filter(x => /^then\b/i.test(x)).length;
      const nIf = out.filter(x => /^if\b/i.test(x)).length;
      if (nThen !== 1 || nIf !== 1) valid = false;
      (valid ? ok : dropped).push({ name: b.name, lines: out });
    }
    return { ok, dropped };
  }

  /**
   * Read a model SQLite database into a structured model.
   */
  function readModel(db, label) {
    const G = W.guidKey;
    const T = (n) => db.hasTable(n) ? db.table(n) : [];
    const byId = (rows) => { const m = new Map(); for (const r of rows) m.set(G(r.ID), r); return m; };

    const proj = T('wa_project_data');
    const pv = (name) => proj.find(r => r.VarName === name) || {};
    const settings = {};
    for (const r of T('Model_Settings')) settings[r.Key] = r.Value;
    const srs = T('spatial_ref_sys')[0];

    const nodeData = T('wa_node_data');
    const nodeMemo = byId(T('wa_node_memo'));
    const nodeRes = byId(T('wa_node_result'));
    const tankData = T('wa_tank_data');
    const tankMemo = byId(T('wa_tank_memo'));
    const tankRes = byId(T('wa_tank_result'));
    const pipeData = T('wa_pipe_data');
    const pipeMemo = byId(T('wa_pipe_memo'));
    const pipeRes = byId(T('wa_pipe_result'));
    const pumpData = T('wa_pump_data');
    const pumpMemo = byId(T('wa_pump_memo'));
    const pumpUser = byId(T('wa_pump_userfield'));
    const pumpRes = byId(T('wa_pump_result'));
    const valveData = T('wa_valve_data');
    const valveMemo = byId(T('wa_valve_memo'));
    const valveRes = byId(T('wa_valve_result'));
    const curves = T('wa_curve_data');
    const linkControls = T('wa_timesim_linkcontrol_data');
    const nodeControls = T('wa_timesim_nodecontrol_data');
    const fires = T('wa_timesim_fire_data');
    const patterns = T('wa_timesim_pattern_data');

    const model = {
      label: label || '',
      jobName: [pv('Job_Name_1').StrVar, pv('Job_Name_2').StrVar, pv('Job_Name_3').StrVar].filter(Boolean).join(' - '),
      scenario: str(pv('Job_Name_2').StrVar),
      crs: srs ? srs.srtext : '',
      settings,
      viscosity: num(pv('Viscosity').RealVar, 1.0e-6),
      emitterExponent: num(pv('Emitter_Exponent').RealVar, 0.5),
      flowEquation: num(pv('Flow_Equation').IntVar1, 1),
      nodes: [], tanks: [], pipes: [], pumps: [], valves: [], curves: [], patterns: [],
      rulesText: str(pv('TimeRuleData').StrVar),
      linkControls: [], nodeControls: [], fires: [],
      time: {
        durationH: num(pv('DurationTime').RealVar, 24),
        hydStepH: num(pv('HydTimeStepTime').RealVar, 1),
        patStepH: num(pv('UsgPatTimeStepTime').RealVar, 1),
        ruleStepH: num(pv('RulesTimeStepTime').RealVar, 0.1),
        reportStepH: num(pv('ReportTimeStepTime').RealVar, 1)
      },
      warnings: []
    };

    // ---- nodes
    for (const r of nodeData) {
      const id = G(r.ID), m = nodeMemo.get(id) || {}, res = nodeRes.get(id) || {};
      const pt = W.wkbPoints(r.Geometry);
      model.nodes.push({
        id: str(r.Node_Code),
        x: pt ? pt[0][0] : null, y: pt ? pt[0][1] : null,
        elev: (r.Elevation === null || r.Elevation === undefined) ? null : Number(r.Elevation),
        demand: num(r.Output),                                         // AADD l/s (steady state)
        tsimDemand: r.Tsim_Output === null || r.Tsim_Output === undefined ? num(r.Output) : num(r.Tsim_Output),
        tsimPct: r.Tsim_Percent_Output1 === null || r.Tsim_Percent_Output1 === undefined ? 100 : num(r.Tsim_Percent_Output1),
        emitter: num(r.Emitter_Coefficient),
        zone: str(m.System),
        futureZone: str(m.Future_System),
        region: str(m.Region),
        exists: m.Exists,
        futureStaticEGL: m.Future_Static_EGL ?? null,
        futureStaticHead: m.Future_Static_Head ?? null,
        comment: str(m.Comment),
        // results stored with the model from its last run (used for validation)
        wad: { egl: res.EGL ?? null, p: res.Head ?? null, q: res.Simulated_Output ?? null,
               pmin: res.Min_TSim_Head ?? null, pmax: res.Max_TSim_Head ?? null, pavg: res.Average_TSim_Head ?? null }
      });
    }
    // ---- tanks / reservoirs
    for (const r of tankData) {
      const id = G(r.ID), m = tankMemo.get(id) || {}, res = tankRes.get(id) || {};
      const pt = W.wkbPoints(r.Geometry);
      model.tanks.push({
        // a reservoir without a name is called by its comment when that says what it is (e.g. a future supply point), else by its code
        id: str(r.Node_Code), type: str(r.Node_Type), name: str(m.Name) || (/^(existing|new|future|proposed)?$/i.test(str(m.Comment)) || str(m.Comment).length > 40 ? '' : str(m.Comment)) || str(r.Node_Code),
        x: pt ? pt[0][0] : null, y: pt ? pt[0][1] : null,
        ground: num(r.Ground_Elevation), bottom: num(r.Tsim_Bottom_Elevation, num(r.Ground_Elevation)),
        minLevel: num(r.Tsim_Min_Water_Level), maxLevel: num(r.Tsim_Max_Water_Level),
        initLevel: num(r.Tsim_Initial_Water_Level), level: num(r.Water_Level),
        area: num(r.Tsim_Surface_Area), minVol: num(r.Tsim_Min_Volume),
        volumeMl: parseVolumeMl(m.Sub_Name) ?? (num(m.Volume) ? num(m.Volume) / 1000 : null),
        geomMl: num(r.Tsim_Surface_Area) > 0 ? num(r.Tsim_Surface_Area) * Math.max(0, num(r.Tsim_Max_Water_Level) - num(r.Tsim_Min_Water_Level)) / 1000 : null,
        zone: str(m.System), comment: str(m.Comment),
        exists: m.Exists === undefined ? null : m.Exists, mpItem: str(m.MP_Item_No), mpDescr: str(m.MP_Project_Descr),
        wad: { egl: res.EGL ?? null, head: res.Head ?? null, flow: res.In_Out_Flow ?? null }
      });
    }
    // ---- pipes
    for (const r of pipeData) {
      const id = G(r.ID), m = pipeMemo.get(id) || {}, res = pipeRes.get(id) || {};
      const pts = W.wkbPoints(r.Geometry) || [];
      model.pipes.push({
        id: str(r.Link_Code), from: str(r.From_Code), to: str(r.To_Code),
        cv: str(r.Link_Type).toUpperCase() === 'CV',
        length: num(r.User_Defined_Length) > 0 ? num(r.User_Defined_Length) : num(r.Length, 1),
        diameter: num(r.Diameter, 100), roughness: num(r.Friction_Coefficient, 0.1),
        minorLoss: num(r.Minor_Loss_Coefficient),
        status: str(r.Pipe_Status).toUpperCase() || 'OPEN',
        tsimStatus: str(r.Tsim_Initial_Status).toUpperCase() || str(r.Pipe_Status).toUpperCase() || 'OPEN',
        verts: pts.length > 2 ? pts.slice(1, -1) : [],
        zone: str(m.System), futureZone: str(m.Future_System),
        material: str(m.Material), name: str(m.Name), comment: str(m.Comment),
        mpItem: str(m.MP_Item_No), mpDescr: str(m.MP_Project_Descr), mpComment: str(m.MP_Comment),
        mpCost: str(m.MP_Cost_Detail), exists: m.Exists,
        wad: { flow: res.Flow ?? null, vel: res.Velocity ?? null, status: res.Balanced_Status ?? null }
      });
    }
    // ---- pumps
    for (const r of pumpData) {
      const id = G(r.ID), m = pumpMemo.get(id) || {}, u = pumpUser.get(id) || {}, res = pumpRes.get(id) || {};
      const pts = [];
      for (const k of [1, 2, 3]) {
        const q = r['Flow_Point' + k], h = r['Head_Point' + k];
        if (q !== null && q !== undefined && h !== null && h !== undefined) pts.push([num(q), num(h)]);
      }
      model.pumps.push({
        id: str(r.Link_Code), from: str(r.From_Code), to: str(r.To_Code),
        points: pts, curveNo: num(r.Curve_No), speed: num(r.Relative_Speed), initSpeed: num(r.Tsim_Initial_Speed),
        station: str(u['Pump station name']) || str(m.Name), name: str(m.Name),
        wad: { status: res.Balanced_Status ?? null, flow: res.Flow ?? null, head: res.Head ?? null }
      });
    }
    // ---- valves
    for (const r of valveData) {
      const id = G(r.ID), m = valveMemo.get(id) || {}, res = valveRes.get(id) || {};
      model.valves.push({
        id: str(r.Link_Code), from: str(r.From_Code), to: str(r.To_Code),
        type: str(r.Link_Type).toUpperCase(), setting: num(r.Valve_Setting),
        tsimSetting: r.Tsim_Initial_Setting === null || r.Tsim_Initial_Setting === undefined ? num(r.Valve_Setting) : num(r.Tsim_Initial_Setting),
        diameter: num(r.Diameter, 100), minorLoss: num(r.Minor_Loss_Coefficient),
        status: str(r.Valve_Status).toUpperCase() || 'OPEN',
        tsimStatus: str(r.Tsim_Initial_Valve_Status).toUpperCase() || 'OPEN',
        name: str(m.Name), zone: str(m.System),
        wad: { status: res.Balanced_Status ?? null, flow: res.Flow ?? null, fromEGL: res.From_EGL ?? null, toEGL: res.To_EGL ?? null }
      });
    }
    // ---- curves
    for (const r of curves) {
      const pts = [];
      for (let k = 1; k <= 20; k++) {
        const x = r['X' + k], y = r['Y' + k];
        if (x === null || x === undefined || y === null || y === undefined) continue;
        if (k > 1 && num(x) === 0 && num(y) === 0) continue;
        pts.push([num(x), num(y)]);
      }
      model.curves.push({ type: str(r.Curve_Type).toUpperCase(), no: num(r.Curve_No), descr: str(r.Curve_Descr), points: pts });
    }
    // ---- patterns (stored as 1-based arrays)
    for (const r of patterns) {
      const f = blobDoubles(r.Factor), mlt = blobDoubles(r.Multiplier);
      const n = num(r.TotalFactors, 24);
      model.patterns.push({ no: num(r.No, 1), descr: str(r.Descr), factors: f.slice(1, 1 + n), multiplier: mlt.length > 1 && mlt[1] ? mlt[1] : 1 });
    }

    const toHours = (v, u) => {
      const x = num(v); u = str(u).toLowerCase();
      if (u.startsWith('m')) return x / 60; if (u.startsWith('s')) return x / 3600; if (u.startsWith('d')) return x * 24;
      return x;
    };
    for (const r of linkControls) model.linkControls.push({ link: str(r.UserLinkNum), setting: num(r.Setting), atH: toHours(r.AtTime, r.TimeUnit) });
    for (const r of nodeControls) model.nodeControls.push({ link: str(r.UserLinkNum), setting: num(r.Setting), node: str(r.IfUserNodeNum), type: str(r.LevelType).toUpperCase(), level: num(r.Level) });
    for (const r of fires) model.fires.push({ node: str(r.UserNodeNum), q: num(r.FireFlow), startH: toHours(r.StartTime, r.TimeUnit), endH: toHours(r.EndTime, r.TimeUnit) });

    fixElevations(model);
    return model;
  }

  /** Nodes without elevation get the average of connected nodes (iterative). */
  function fixElevations(model) {
    const el = new Map();
    for (const n of model.nodes) if (n.elev !== null) el.set(n.id, n.elev);
    for (const t of model.tanks) el.set(t.id, t.ground);
    const adj = new Map();
    const add = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); };
    for (const l of [...model.pipes, ...model.pumps, ...model.valves]) { add(l.from, l.to); add(l.to, l.from); }
    let missing = model.nodes.filter(n => n.elev === null);
    for (let it = 0; it < 50 && missing.length; it++) {
      const still = [];
      for (const n of missing) {
        const nb = (adj.get(n.id) || []).filter(x => el.has(x)).map(x => el.get(x));
        if (nb.length) { n.elev = nb.reduce((a, b) => a + b, 0) / nb.length; n.elevEstimated = true; el.set(n.id, n.elev); }
        else still.push(n);
      }
      missing = still;
    }
    for (const n of missing) { n.elev = 0; n.elevEstimated = true; }
    const est = model.nodes.filter(n => n.elevEstimated).length;
    if (est) model.warnings.push(est + ' node(s) had no elevation in the model file; elevations were estimated from neighbouring nodes.');
  }

  /**
   * Build an EPANET .inp text.
   * opts: { eps: bool, rules: bool, tankMode: 'init'|'max'|'level', demandKey: 'demand'|'tsimDemand',
   *         demandMult: number, prvSetting: 'steady'|'tsim' }
   */
  function buildInp(model, opts = {}) {
    const o = Object.assign({ eps: true, rules: true, tankMode: 'init', demandKey: 'tsimDemand', demandMult: null, prvSetting: null }, opts);
    if (!o.prvSetting) o.prvSetting = o.eps ? 'tsim' : 'steady';
    const L = [];
    const live = liveNodes(model, o.eps);
    model.deadNodes = model.nodes.filter(n => !live.has(n.id)).map(n => n.id);
    const isLive = (id) => live.has(id);
    const nodeIds = new Set(model.nodes.filter(n => isLive(n.id)).map(n => n.id));
    const tankIds = new Set(model.tanks.map(t => t.id));
    const linkIds = new Set([...model.pipes, ...model.pumps, ...model.valves].filter(l => isLive(l.from) && isLive(l.to)).map(l => l.id));
    const pat = model.patterns[0] || { factors: [1], multiplier: 1 };

    L.push('[TITLE]', (model.jobName || 'Hydraulic model') + ' (converted)', '');
    L.push('[JUNCTIONS]', ';ID  Elev  Demand  Pattern');
    for (const n of model.nodes) {
      if (!isLive(n.id)) continue;
      const q = o.demandKey === 'tsimDemand' ? n.tsimDemand * (n.tsimPct / 100) : n.demand;
      L.push(`${n.id}\t${fmt(n.elev, 3)}\t${fmt(q, 6)}\t1`);
    }
    L.push('');
    const reservoirs = [], tanks = [];
    for (const t of model.tanks) {
      if (t.type === 'BULK') reservoirs.push({ id: t.id, head: t.ground + t.level });
      else if (!(t.area > 0)) reservoirs.push({ id: t.id, head: t.bottom + (o.tankMode === 'max' ? t.maxLevel : t.initLevel) });
      else tanks.push(t);
    }
    L.push('[RESERVOIRS]', ';ID  Head');
    for (const r of reservoirs) L.push(`${r.id}\t${fmt(r.head, 3)}`);
    L.push('');
    L.push('[TANKS]', ';ID  Elev  InitLvl  MinLvl  MaxLvl  Diam  MinVol');
    for (const t of tanks) {
      const maxL = Math.max(t.maxLevel, 0.01);
      let init = o.tankMode === 'max' ? maxL : o.tankMode === 'level' ? t.level : t.initLevel;
      init = Math.min(Math.max(init, t.minLevel), maxL);
      const diam = Math.sqrt(4 * t.area / Math.PI);
      L.push(`${t.id}\t${fmt(t.bottom, 3)}\t${fmt(init, 4)}\t${fmt(t.minLevel, 4)}\t${fmt(maxL, 4)}\t${fmt(diam, 3)}\t${fmt(t.minVol, 3)}`);
    }
    L.push('');
    L.push('[PIPES]', ';ID  Node1  Node2  Length  Diam  Roughness  MinorLoss  Status');
    // models use 9999 mm "dummy" connector pipes; such diameters make EPANET's
    // matrix ill-conditioned, so they are capped (they are short, losses negligible).
    const DUMMY_D = 2000;
    for (const p of model.pipes) {
      if (!isLive(p.from) || !isLive(p.to)) continue;
      const pst = o.eps ? p.tsimStatus : p.status;
      const st = pst === 'CLOSED' ? 'Closed' : (p.cv ? 'CV' : 'Open');
      const dummy = p.diameter >= 5000;
      const d = dummy ? DUMMY_D : p.diameter;
      const len = dummy ? Math.max(p.length, 1) : Math.max(p.length, 0.01);
      L.push(`${p.id}\t${p.from}\t${p.to}\t${fmt(len, 3)}\t${fmt(d, 2)}\t${fmt(p.roughness, 4)}\t${fmt(p.minorLoss, 3)}\t${st}`);
    }
    L.push('');
    // pump curves
    const curveLines = [];
    const pumpLines = [], statusLines = [];
    for (const p of model.pumps) {
      if (!isLive(p.from) || !isLive(p.to)) continue;
      let pts = null;
      if (p.curveNo > 0) {
        const c = model.curves.find(c => c.no === p.curveNo && c.type === 'PUMP');
        if (c && c.points.length) pts = c.points;
      }
      if (!pts) pts = p.points.filter(x => !(x[0] === 0 && x[1] === 0));
      const valid = pts && pts.length > 0 && pts.every(x => isFinite(x[0]) && isFinite(x[1])) && validCurve(pts);
      if (!valid) {
        // no usable curve: model as a closed pipe-like pump with default curve, kept closed
        pts = [[1, 1]];
        p.invalidCurve = true;
      }
      const cid = 'PC_' + p.id;
      for (const [x, y] of pts) curveLines.push(`${cid}\t${fmt(x, 4)}\t${fmt(y, 4)}`);
      pumpLines.push(`${p.id}\t${p.from}\t${p.to}\tHEAD ${cid}\tSPEED 1`);
      const forcedOff = (o.forceOffPumps || []).includes(p.id);
      const on = (o.eps ? (p.speed > 0 && p.initSpeed > 0) : p.speed > 0) && !forcedOff;
      if (!on || p.invalidCurve) statusLines.push(`${p.id}\tClosed`);
      p.permanentlyOff = p.speed === 0 || !!p.invalidCurve || forcedOff;
    }
    L.push('[PUMPS]', ';ID  Node1  Node2  Parameters', ...pumpLines, '');
    L.push('[VALVES]', ';ID  Node1  Node2  Diameter  Type  Setting  MinorLoss');
    for (const v of model.valves) {
      if (!isLive(v.from) || !isLive(v.to)) continue;
      const set = o.prvSetting === 'tsim' ? v.tsimSetting : v.setting;
      L.push(`${v.id}\t${v.from}\t${v.to}\t${fmt(v.diameter, 2)}\t${v.type}\t${fmt(set, 4)}\t${fmt(v.minorLoss, 3)}`);
      const st = o.eps ? v.tsimStatus : v.status;
      if (st === 'CLOSED') statusLines.push(`${v.id}\tClosed`);
    }
    L.push('');
    // fire flows stored in the model (optional - usually left over from a previous analysis)
    const firePatterns = [];
    if (o.eps && o.includeModelFires && model.fires.length) {
      const durH = Math.max(1, Math.round(model.time.durationH));
      const stepH = model.time.patStepH || 1;
      const nf = Math.ceil(durH / stepH);
      const dl = ['[DEMANDS]'];
      model.fires.forEach((f, j) => {
        const n = model.nodes.find(x => x.id === f.node);
        if (!n || !isLive(n.id) || !(f.q > 0)) return;
        const q0 = o.demandKey === 'tsimDemand' ? n.tsimDemand * (n.tsimPct / 100) : n.demand;
        const fac = [];
        for (let k = 0; k < nf; k++) { const t = k * stepH; fac.push(t >= f.startH - 1e-9 && t < f.endH - 1e-9 ? 1 : 0); }
        firePatterns.push(['FIRE' + j, fac]);
        dl.push(`${n.id}\t${fmt(q0, 6)}\t1`, `${n.id}\t${fmt(f.q, 4)}\tFIRE${j}\t;model fire flow`);
      });
      if (dl.length > 1) L.push(...dl, '');
    }
    for (const n of model.nodes) if (n.emitter > 0 && isLive(n.id)) { if (!L.includes('[EMITTERS]')) L.push('[EMITTERS]'); L.push(`${n.id}\t${fmt(n.emitter, 6)}`); }
    L.push('');
    L.push('[STATUS]', ...statusLines, '');
    // Demand pattern "1" = the model's hydrograph x category multiplier (7-day summer
    // peak factor 1.5), so that the global demand multiplier stays 1.0 and
    // added constant demands (fire flow) are not scaled.
    // simple time / level controls
    if (o.eps && (model.linkControls.length || model.nodeControls.length)) {
      const kind = new Map();
      for (const p of model.pumps) kind.set(p.id, 'PUMP');
      for (const v of model.valves) kind.set(v.id, 'VALVE');
      for (const p of model.pipes) kind.set(p.id, 'PIPE');
      const offP = new Set(model.pumps.filter(p => p.permanentlyOff).map(p => p.id));
      const act = (link, setting) => {
        const k = kind.get(link);
        if (!k || !linkIds.has(link)) return null;
        if (k === 'PUMP') { if (setting > 0 && offP.has(link)) return null; return setting > 0 ? fmt(setting, 4) : 'CLOSED'; }
        if (k === 'PIPE') return setting > 0 ? 'OPEN' : 'CLOSED';
        return fmt(setting, 4);
      };
      const cl = [];
      for (const c of model.linkControls) {
        const a = act(c.link, c.setting);
        if (a !== null) cl.push(`LINK ${c.link} ${a} AT TIME ${fmt(c.atH, 4)}`);
      }
      for (const c of model.nodeControls) {
        const a = act(c.link, c.setting);
        const dir = /BELOW|</.test(c.type) ? 'BELOW' : 'ABOVE';
        if (a !== null && (nodeIds.has(c.node) || tankIds.has(c.node))) cl.push(`LINK ${c.link} ${a} IF NODE ${c.node} ${dir} ${fmt(c.level, 4)}`);
      }
      if (cl.length) L.push('[CONTROLS]', ...cl, '');
      model.controlsOk = cl.length;
    }
    const mult = o.demandMult !== null ? o.demandMult : (o.eps ? pat.multiplier : 1);
    L.push('[PATTERNS]');
    const f = (pat.factors.length ? pat.factors : [1]).map(x => x * mult);
    for (let i = 0; i < f.length; i += 6) L.push('1\t' + f.slice(i, i + 6).map(x => fmt(x, 6)).join('\t'));
    L.push('CONST\t1');
    for (const [id, fac] of firePatterns) for (let i = 0; i < fac.length; i += 12) L.push(id + '\t' + fac.slice(i, i + 12).join('\t'));
    L.push('');
    L.push('[CURVES]', ...curveLines, '');
    // rules
    const rules = translateRules(parseRules(model.rulesText), {
      node: (id) => nodeIds.has(id) || tankIds.has(id), link: (id) => linkIds.has(id)
    });
    model.rulesOk = rules.ok.length; model.rulesDropped = rules.dropped.map(r => r.name);
    // rules may not switch on pumps the model has removed (relative speed 0)
    const offPumps = new Set(model.pumps.filter(p => p.permanentlyOff).map(p => p.id));
    if (o.eps && o.rules && rules.ok.length) {
      L.push('[RULES]');
      for (const r of rules.ok) {
        const acts = r.lines.join(' ');
        if ([...offPumps].some(id => new RegExp('(pump|link)\\s+' + id + '\\s+status\\s+is\\s+open', 'i').test(acts))) continue;
        L.push('RULE ' + r.name, ...r.lines, '');
      }
    }
    const hstep = hhmm(model.time.hydStepH);
    L.push('[OPTIONS]',
      'Units\tLPS', 'Headloss\tD-W', `Viscosity\t${fmt(model.viscosity / 1.0e-6, 4)}`,
      'Trials\t500', 'Accuracy\t0.001', 'Unbalanced\tCONTINUE 20', 'Pattern\t1',
      'Demand Multiplier\t1', `Emitter Exponent\t${fmt(model.emitterExponent, 3)}`,
      'Quality\tNone', 'CHECKFREQ\t2', 'MAXCHECK\t10', 'DAMPLIMIT\t0', '');
    L.push('[TIMES]',
      `Duration\t${o.eps ? hhmm(model.time.durationH) : '0:00'}`,
      `Hydraulic Timestep\t${hstep}`, `Pattern Timestep\t${hhmm(model.time.patStepH)}`,
      `Report Timestep\t${hstep}`, `Rule Timestep\t${hhmm(Math.min(model.time.ruleStepH, model.time.hydStepH))}`,
      'Quality Timestep\t0:05', 'Statistic\tNONE', '');
    L.push('[REPORT]', 'Status\tNo', 'Summary\tNo', 'Page\t0', '');
    L.push('[END]');
    return L.join('\n');
  }

  /**
   * Nodes that can receive water: reachable from a tank/reservoir through links
   * that are open, are pumps/valves, or are switched by a control rule.
   * Everything else (e.g. decommissioned pipes) is "dead" (REMOVED in the model file).
   */
  function liveNodes(model, eps) {
    const ruleText = (model.rulesText || '').toLowerCase();
    const ruleLinks = new Set();
    for (const m of ruleText.matchAll(/(?:link|pipe|pump|valve)\s+([^\s"|]+)/g)) ruleLinks.add(m[1]);
    const adj = new Map();
    const add = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); };
    for (const pp of model.pipes) {
      const st = eps ? pp.tsimStatus : pp.status;
      if (st !== 'CLOSED' || ruleLinks.has(pp.id.toLowerCase())) { add(pp.from, pp.to); add(pp.to, pp.from); }
    }
    for (const l of [...model.pumps, ...model.valves]) { add(l.from, l.to); add(l.to, l.from); }
    const live = new Set(model.tanks.map(t => t.id));
    const stack = [...live];
    while (stack.length) {
      const u = stack.pop();
      for (const v of adj.get(u) || []) if (!live.has(v)) { live.add(v); stack.push(v); }
    }
    return live;
  }

  function validCurve(pts) {
    if (pts.length === 1) return pts[0][0] > 0 && pts[0][1] > 0;
    for (let i = 1; i < pts.length; i++) {
      if (!(pts[i][0] > pts[i - 1][0])) return false;
      if (pts[i][1] > pts[i - 1][1]) return false;
    }
    return true;
  }

  function hhmm(hours) {
    const mins = Math.round(hours * 60);
    return Math.floor(mins / 60) + ':' + String(mins % 60).padStart(2, '0');
  }

  const api = { readModel, buildInp, parseRules, translateRules, liveNodes };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ModelDB = api;
})(typeof self !== 'undefined' ? self : this);

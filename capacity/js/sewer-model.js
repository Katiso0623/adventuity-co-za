/*
 * sewer-model.js - reads a sewer network model file (.slz: a zip archive holding the model's
 * SQLite database) into the plain network used by sewer.js.
 *
 * The reader finds the pipe, structure, pump, diversion, land parcel and unit hydrograph
 * tables by their names and columns, so that small differences between program versions do
 * not stop it. describe() lists every table and column, for checking a new file.
 * Requires archive.js (Archive.unzip, Archive.SQLiteReader, Archive.guidKey, Archive.wkbPoints).
 */
(function (root) {
  'use strict';
  const W = (typeof module !== 'undefined' && module.exports) ? require('./archive.js') : root.Archive;
  const SW = (typeof module !== 'undefined' && module.exports) ? require('./sewer.js') : root.Sewer;

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const str = (v) => (v === null || v === undefined) ? '' : (v instanceof Uint8Array ? W.guidKey(v) : String(v).trim());
  const num = (v) => { if (v === null || v === undefined || v === '') return NaN; const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  const bool = (v) => v === null || v === undefined || v === '' ? null : (v === true || v === 1 || /^(1|t|true|y|yes)$/i.test(String(v)));

  /** open the model database from the bytes of a .slz (zip) or a bare SQLite file */
  async function openDb(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const isSqlite = (b) => b.length > 16 && new TextDecoder().decode(b.subarray(0, 15)) === 'SQLite format 3';
    if (isSqlite(u8)) return { db: new W.SQLiteReader(u8), inner: '' };
    const files = await W.unzip(u8);
    const dbf = files.filter(f => isSqlite(f.data)).sort((a, b) => b.data.length - a.data.length)[0];
    if (!dbf) throw new Error('No model database was found in the file (' + files.map(f => f.name).slice(0, 6).join(', ') + ')');
    return { db: new W.SQLiteReader(dbf.data), inner: dbf.name, files: files.map(f => ({ name: f.name, size: f.data.length })) };
  }

  /** every table with its columns and row count */
  function describe(db) {
    return Object.keys(db.tables).sort().map(name => {
      let rows = null;
      try { rows = db.table(name).length; } catch (e) { rows = 'unreadable: ' + e.message; }
      return { name, columns: db.tables[name].columns.map(c => c.name), rows };
    });
  }

  // a column resolver for a table: col(row, 'From Structure Code', 'From_Code', ...)
  function columns(db, tname) {
    const cols = db.tables[tname].columns.map(c => c.name);
    const map = new Map(cols.map(c => [norm(c), c]));
    const find = (...cands) => { for (const c of cands) { const k = map.get(norm(c)); if (k) return k; } return null; };
    return { cols, find };
  }
  /** the best table whose name matches re and that has all the required columns */
  function findTable(db, re, required, avoid) {
    let best = null, bestRows = -1;
    for (const name of Object.keys(db.tables)) {
      if (!re.test(name) || (avoid && avoid.test(name))) continue;
      const { find } = columns(db, name);
      if (required.some(alts => !find(...alts))) continue;
      let n = 0; try { n = db.table(name).length; } catch (e) { continue; }
      if (n > bestRows) { best = name; bestRows = n; }
    }
    return best;
  }
  /** rows of a table joined on an ID column to a companion table (memo, result, userfield) */
  function companion(db, base, suffixRe) {
    const out = [];
    const stem = base.replace(/_?data$/i, '');
    for (const name of Object.keys(db.tables)) if (name !== base && name.toLowerCase().startsWith(stem.toLowerCase()) && suffixRe.test(name)) out.push(name);
    return out;
  }
  function byId(db, tname) {
    const m = new Map();
    if (!tname) return m;
    const { find } = columns(db, tname);
    const idc = find('ID', 'GUID', 'Object_ID');
    if (!idc) return m;
    for (const r of db.table(tname)) m.set(str(r[idc]), r);
    return m;
  }

  /**
   * Read the network. Returns {nodes, pipes, pumps, diversions, uh, settings, scenarios,
   * stored: {maxFlow, fullFlow, spare} per pipe (results saved with the model, for checking),
   * meta: {tables, mapping, warnings}}.
   */
  function readDb(db, opts) {
    opts = opts || {};
    const warnings = [], mapping = {};
    // ---- structures (manholes, pump structures, diversion structures)
    const sT = findTable(db, /struct|manhole|node/i, [['Structure_Code', 'Node_Code', 'Code', 'Manhole_Code', 'MH_Code']], /result|memo|user|hydro|land|parcel|scen|control/i);
    if (!sT) throw new Error('No structure (manhole) table was found in the model');
    mapping.structures = sT;
    const S = columns(db, sT);
    const sc = {
      code: S.find('Structure_Code', 'Node_Code', 'Code', 'Manhole_Code', 'MH_Code'), type: S.find('Structure_Type', 'Node_Type', 'Type'),
      x: S.find('X', 'X_Coord', 'XCoord', 'Easting'), y: S.find('Y', 'Y_Coord', 'YCoord', 'Northing'), geom: S.find('Geometry', 'Shape', 'Geom'),
      ground: S.find('Ground_Level', 'Ground_Elevation', 'Ground'), cover: S.find('Cover_Level', 'Cover'), depth: S.find('User_Depth', 'Depth'), id: S.find('ID', 'GUID'),
      exists: S.find('Exists'), name: S.find('Name', 'Structure_Name')
    };
    const sMemo = byId(db, companion(db, sT, /memo/i)[0]);
    const sRes = byId(db, companion(db, sT, /result/i)[0]);
    const nodes = [];
    for (const r of db.table(sT)) {
      const code = str(r[sc.code]); if (!code) continue;
      let x = num(r[sc.x]), y = num(r[sc.y]);
      if ((!Number.isFinite(x) || !Number.isFinite(y)) && sc.geom) { const p = W.wkbPoints(r[sc.geom]); if (p && p.length) { x = p[0][0]; y = p[0][1]; } }
      const m = sMemo.get(str(r[sc.id])) || {};
      const t = str(r[sc.type]).toLowerCase();
      nodes.push({ id: code, x, y, ground: num(r[sc.ground]), cover: num(r[sc.cover]), depth: num(r[sc.depth]),
        type: /pump/.test(t) || t === 'p' || t === 'ps' ? 'pump' : /div/.test(t) || t === 'd' ? 'div' : /out|wwtw|works|end/.test(t) ? 'out' : 'mh',
        rawType: str(r[sc.type]), exists: bool(r[sc.exists] !== undefined ? r[sc.exists] : m.Exists), name: str(r[sc.name] || m.Name || ''), guid: str(r[sc.id]), res: sRes.get(str(r[sc.id])) || null });
    }
    // ---- pipes (gravity pipes and rising mains)
    const pipeCols = [['From_Structure_Code', 'From_Code', 'US_Code', 'From'], ['To_Structure_Code', 'To_Code', 'DS_Code', 'To'], ['Diameter', 'Diam', 'Pipe_Diameter']];
    const pT = findTable(db, /gravity|pipe|link|sewer/i, pipeCols, /result|memo|user|hydro|cost|control|diversion|rising|swmm/i);
    if (!pT) throw new Error('No pipe table was found in the model');
    const rT = findTable(db, /rising/i, pipeCols, /result|memo|user/i);
    mapping.pipes = pT; mapping.rising = rT || null;
    const pipes = [];
    for (const T of [pT, rT].filter(Boolean)) readPipes(T, T === rT);
    function readPipes(pT, isRising) {
    const P = columns(db, pT);
    const pc = {
      code: P.find('Link_Code', 'Pipe_Code', 'Code'), from: P.find('From_Structure_Code', 'From_Code', 'US_Code', 'From'), to: P.find('To_Structure_Code', 'To_Code', 'DS_Code', 'To'),
      d: P.find('Diameter', 'Diam', 'Pipe_Diameter'), len: P.find('Length', 'Calculated_Length'), uLen: P.find('User_Defined_Length'), lenType: P.find('Length_Type'),
      usInv: P.find('From_Invert_Level', 'From_Invert', 'US_Invert', 'Upstream_Invert'), dsInv: P.find('To_Invert_Level', 'To_Invert', 'DS_Invert', 'Downstream_Invert'),
      slope: P.find('Slope', 'Calculated_Slope'), uSlope: P.find('User_Defined_Slope'), slopeType: P.find('Slope_Type'),
      n: P.find('Friction_Coefficient', 'Manning', 'Mannings_N', 'Roughness'), type: P.find('Link_Type', 'Pipe_Type', 'Type'), exists: P.find('Exists'),
      infil: P.find('Infiltration_Rate', 'Infiltration'), addLen: P.find('Additional_Pipe_Length', 'Additional_Length'), pct: P.find('Percentage_Of_Flow', 'Percent_Of_Flow'),
      geom: P.find('Geometry', 'Shape', 'Geom'), id: P.find('ID', 'GUID')
    };
    const pMemo = byId(db, companion(db, pT, /memo/i)[0]);
    const pResT = companion(db, pT, /result/i)[0] || findTable(db, /pipe.*result|result.*pipe/i, [['Max_Flow', 'Maximum_Flow', 'MaxFlow']]);
    const pRes = byId(db, pResT);
    if (pResT || !isRising) mapping[isRising ? 'risingResults' : 'pipeResults'] = pResT || null;
    for (const r of db.table(pT)) {
      const code = str(r[pc.code]) || ('P' + pipes.length);
      const from = str(r[pc.from]), to = str(r[pc.to]);
      if (!from || !to) continue;
      const pts = pc.geom ? (W.wkbPoints(r[pc.geom]) || []) : [];
      const t = str(r[pc.type]).toLowerCase();
      const lt = str(r[pc.lenType]).toUpperCase(), st = str(r[pc.slopeType]).toUpperCase();
      const m = pMemo.get(str(r[pc.id])) || {};
      const res = pRes.get(str(r[pc.id])) || null;
      let len = lt === 'L' && num(r[pc.uLen]) > 0 ? num(r[pc.uLen]) : num(r[pc.len]);
      // the slope in use: the user's (type S), else the one the program calculated (from the inverts, the minimum slope or an estimate)
      let slope = NaN;
      if (st === 'S' && num(r[pc.uSlope]) > 0) slope = num(r[pc.uSlope]);
      else if (num(r[pc.slope]) > 0) slope = num(r[pc.slope]);
      pipes.push({
        id: code, from, to, d: num(r[pc.d]), len: len > 0 ? len : NaN, slope, slopeType: st, usInv: num(r[pc.usInv]), dsInv: num(r[pc.dsInv]),
        n: num(r[pc.n]) > 0 && num(r[pc.n]) < 0.1 ? num(r[pc.n]) : undefined,
        kind: isRising || /ris|rm|press/.test(t) ? 'rising' : 'gravity', rawType: str(r[pc.type]),
        exists: bool(r[pc.exists] !== undefined ? r[pc.exists] : m.Exists),
        infil: Number.isFinite(num(r[pc.infil])) && num(r[pc.infil]) >= 0 ? num(r[pc.infil]) : undefined, addLen: num(r[pc.addLen]) > 0 ? num(r[pc.addLen]) : 0,
        pctFlow: num(r[pc.pct]), pts: pts.length > 2 ? pts.slice(1, -1) : [], guid: str(r[pc.id]),
        stored: res ? storedOf(res) : null, uh: {}, aadd: 0
      });
    }
    }
    // ---- land parcels: counts of unit equivalents per unit hydrograph, and AADD, per pipe or structure
    const scenarios = [];
    const lpT = Object.keys(db.tables).filter(n => /land|parcel|contrib|scen|uh_count|landuse/i.test(n) && !/hydro_?graph_?(data|ord)/i.test(n));
    const byPipe = new Map(pipes.map(p => [p.id, p])), byGuid = new Map(pipes.map(p => [p.guid, p]));
    const outPipe = new Map(); // structure code -> first downstream gravity pipe (land parcels at a structure serve its downstream pipe)
    for (const p of pipes) if (p.kind !== 'rising' && !outPipe.has(p.from)) outPipe.set(p.from, p);
    for (const p of pipes) if (!outPipe.has(p.from)) outPipe.set(p.from, p);
    const structByGuid = new Map(nodes.map(n => [n.guid, n.id]));
    const scen = opts.scenario || 1;
    let parcelsRead = 0;
    for (const t of lpT) {
      // a table per land use scenario (se_scenario1..3): only the chosen one
      const sm = t.match(/scen(?:ario)?_?(\d)/i);
      if (sm && Number(sm[1]) !== scen) continue;
      const C = columns(db, t);
      const link = C.find('Link_Code', 'Pipe_Code'), strc = C.find('Structure_Code', 'Node_Code'), idc = C.find('ID', 'Link_ID', 'Pipe_ID', 'Structure_ID');
      const uhCols = C.cols.filter(c => new RegExp(`^(scen(ario)?_?${scen}_?)?(no_?)?(uh|unit_?hydrograph)_?\\d+$`, 'i').test(c));
      const aaddC = C.find(`Scen${scen}_AADD`, `Scenario${scen}_AADD`, 'AADD'), pctC = C.find(`Scen${scen}_Percentage_AADD`, `Scen${scen}_Percent_AADD`, 'Percentage_AADD', 'Percent_AADD');
      if (!uhCols.length && !aaddC) continue;
      mapping.scenario = scen;
      mapping.landParcels = (mapping.landParcels || []).concat(t);
      for (const r of db.table(t)) {
        let p = link ? byPipe.get(str(r[link])) : null;
        if (!p && idc) p = byGuid.get(str(r[idc])) || outPipe.get(structByGuid.get(str(r[idc])));
        if (!p && strc) p = outPipe.get(str(r[strc]));
        if (!p) continue;
        for (const c of uhCols) { const k = Number(c.match(/(\d+)$/)[1]); const v = num(r[c]); if (v > 0) p.uh[k] = (p.uh[k] || 0) + v; }
        if (aaddC && num(r[aaddC]) > 0) p.aadd += num(r[aaddC]);
        if (pctC && Number.isFinite(num(r[pctC]))) p.pctAadd = num(r[pctC]);
        parcelsRead++;
      }
    }
    // land parcel counts kept on the pipe or structure rows themselves
    if (!parcelsRead) {
      for (const [T, rowsOf, isStruct] of [[pT, () => db.table(pT), false], [sT, () => db.table(sT), true]]) {
        const C = columns(db, T);
        const uhCols = C.cols.filter(c => new RegExp(`^(scen(ario)?_?${scen}_?)?(no_?)?(uh|unit_?hydrograph)_?\\d+$`, 'i').test(c));
        const aaddC = C.find(`Scen${scen}_AADD`, `Scenario${scen}_AADD`), pctC = C.find(`Scen${scen}_Percentage_AADD`, `Scen${scen}_Percent_AADD`);
        if (!uhCols.length && !aaddC) continue;
        const codeC = isStruct ? sc.code : C.find('Link_Code', 'Pipe_Code', 'Code');
        for (const r of rowsOf()) {
          const p = isStruct ? outPipe.get(str(r[codeC])) : byPipe.get(str(r[codeC]));
          if (!p) continue;
          for (const c of uhCols) { const k = Number(c.match(/(\d+)$/)[1]); const v = num(r[c]); if (v > 0) p.uh[k] = (p.uh[k] || 0) + v; }
          if (aaddC && num(r[aaddC]) > 0) p.aadd += num(r[aaddC]);
          if (pctC && Number.isFinite(num(r[pctC]))) p.pctAadd = num(r[pctC]);
          parcelsRead++;
        }
        if (parcelsRead) mapping.landParcels = [T];
      }
    }
    if (!parcelsRead) warnings.push('No land parcel (unit equivalent) data was found; flows come only from infiltration and added developments');
    for (let s = 1; s <= 3; s++) scenarios.push(s);
    // ---- unit hydrographs
    let uh = null;
    const uhT = findTable(db, /hydro|uh/i, [['Hour_1', 'Ord_1', 'Ordinate_1', 'H1', 'T1', 'Flow_1', 'Time_1', 'Hr1', 'Q1']], /result|user_?hydro/i) ||
      findTable(db, /hydro|uh/i, [['Peak', 'Peak_Flow', 'UH_Peak']], /result|user_?hydro/i);
    if (uhT) {
      mapping.unitHydrographs = uhT;
      const C = columns(db, uhT);
      const idC = C.find('UH_No', 'No', 'Number', 'UH', 'ID', 'Hydrograph_No'), nameC = C.find('Description', 'Descr', 'Name', 'Landuse', 'Land_Use');
      const peakC = C.find('Peak', 'Peak_Flow', 'UH_Peak', 'Peak_Flow_Per_UE'), leakC = C.find('Leak', 'Leakage', 'Leak_Flow', 'Leakage_Flow'), pctC = C.find('AADD_Percentage', 'Percentage_AADD', 'AADD', 'Percent_AADD');
      const ordCols = [];
      for (let k = 0; k <= 24; k++) { const c = C.find('Hour_' + k, 'Ord_' + k, 'Ordinate_' + k, 'H' + k, 'T' + k, 'Flow_' + k, 'Time_' + k, 'Hr' + k, 'Q' + k, 'Timestep_' + k); if (c) ordCols.push([k, c]); }
      const rows = db.table(uhT);
      const list = [];
      rows.forEach((r, i) => {
        let ord = ordCols.map(([, c]) => num(r[c]));
        if (ord.length > 24) ord = ordCols[0][0] === 0 ? ord.slice(1, 25) : ord.slice(0, 24);
        if (ord.length !== 24 || ord.some(v => !Number.isFinite(v))) return;
        const mx = Math.max(...ord);
        const id = idC ? (num(r[idC]) || str(r[idC])) : i + 1;
        list.push({ id, name: str(r[nameC]) || 'UH ' + id, ord: mx > 0 ? ord.map(v => v / mx) : ord, peak: num(r[peakC]) || 0, leak: num(r[leakC]) || 0, aaddPct: num(r[pctC]) });
      });
      if (list.length) uh = list;
    }
    let uhDefault = false;
    if (!uh) { warnings.push('No unit hydrograph table was found; the Red Book unit hydrographs are used'); uh = SW.RED_BOOK; uhDefault = true; }
    // ---- pumps
    const pumps = [];
    const puT = findTable(db, /pump/i, [['Structure_Code', 'Node_Code', 'From_Code', 'Code'], ['Pump_Duty_Flow', 'Duty_Flow', 'Capacity', 'Pump_Flow', 'Flow']], /result|memo|curve|cost/i);
    if (puT) {
      mapping.pumps = puT;
      const C = columns(db, puT);
      const node = C.find('Structure_Code', 'Node_Code', 'From_Code', 'Code'), duty = C.find('Pump_Duty_Flow', 'Duty_Flow', 'Capacity', 'Pump_Flow', 'Flow'), type = C.find('Pump_Type', 'Type');
      for (const r of db.table(puT)) pumps.push({ node: str(r[node]), duty: num(r[duty]) || 0, kind: /^v/i.test(str(r[type])) ? 'V' : 'C' });
    }
    // ---- diversions
    const diversions = [];
    const dT = findTable(db, /divers/i, [['From_Structure_Code', 'From_Code', 'Structure_Code'], ['Link_Code', 'Pipe_Code']], /result/i);
    if (dT) {
      mapping.diversions = dT;
      const C = columns(db, dT);
      const from = C.find('From_Structure_Code', 'From_Code', 'Structure_Code'), link = C.find('Link_Code', 'Pipe_Code');
      for (const r of db.table(dT)) {
        const table = [];
        for (let k = 1; k <= 10; k++) { const q = num(r[C.find('Flow_' + k, 'Flow' + k)]), pct = num(r[C.find('Percent_Of_Flow_' + k, 'Percent_Of_Flow' + k, 'Pct_' + k)]); if (Number.isFinite(q) && Number.isFinite(pct)) table.push({ q, pct }); }
        if (table.length) diversions.push({ node: str(r[from]), pipe: str(r[link]), table });
      }
    }
    // ---- user hydrographs: measured or given inflows at a structure (hourly, l/s), for the chosen scenario
    const userHydrographs = [];
    const uT = Object.keys(db.tables).find(n => /user_?hydro/i.test(n) && !/memo|result/i.test(n));
    if (uT) {
      const C = columns(db, uT);
      const node = C.find('structcode', 'Structure_Code', 'Node_Code'), sc = C.find('scenario');
      const hrs = C.cols.filter(c => /^hr_?\d{2}h?\d{0,2}$/i.test(c)).sort();
      if (node && hrs.length >= 24) {
        mapping.userHydrographs = uT;
        for (const r of db.table(uT)) {
          if (sc && num(r[sc]) > 0 && num(r[sc]) !== scen) continue;
          const flows = hrs.slice(0, 24).map(c => num(r[c]) || 0);
          if (flows.some(v => v > 0) && str(r[node])) userHydrographs.push({ node: str(r[node]), flows });
        }
      }
    }
    // ---- settings
    const settings = {};
    for (const t of Object.keys(db.tables).filter(n => /project|setting|option|analysis/i.test(n))) {
      try {
        const rows = db.table(t);
        const C = columns(db, t);
        const k = C.find('VarName', 'Key', 'Name', 'Setting'), v = C.find('RealVar', 'Value', 'Val', 'StrVar');
        if (k && v) for (const r of rows) settings[str(r[k])] = r[v] instanceof Uint8Array ? null : r[v];
      } catch (e) { /* skip */ }
    }
    const pick = (re) => { for (const [k, v] of Object.entries(settings)) if (re.test(k) && Number.isFinite(num(v))) return num(v); return NaN; };
    const s = { infil: pick(/infiltration/i), dtMin: pick(/time_?step/i), minVel: pick(/min.*vel/i), addDiam: pick(/additional.*diam/i), method: /aadd/i.test(String(Object.entries(settings).find(([k]) => /inflow.*method|calc.*method/i.test(k))?.[1] || '')) ? 'aadd' : undefined };
    if (!(s.infil > 0)) delete s.infil;
    if (!(s.dtMin > 0)) delete s.dtMin; else if (s.dtMin < 1.5) s.dtMin *= 60; // hours to minutes
    if (!(s.addDiam > 0)) delete s.addDiam;
    const srs = db.hasTable('spatial_ref_sys') ? db.table('spatial_ref_sys')[0] : null;
    return { nodes, pipes, pumps, diversions, userHydrographs, uh, settings: s, rawSettings: settings, scenarios, srs: srs ? { srid: srs.srid, auth: str(srs.auth_name), name: str(srs.ref_sys_name || ''), wkt: str(srs.srtext || '').slice(0, 400) } : null, meta: { mapping, warnings, uhDefault } };
  }
  function storedOf(res) {
    const get = (...c) => { for (const k of Object.keys(res)) if (c.some(x => norm(x) === norm(k))) { const v = num(res[k]); if (Number.isFinite(v)) return v; } return null; };
    return { maxFlow: get('Max_Flow', 'Maximum_Flow', 'MaxFlow'), fullFlow: get('Full_Flow', 'Capacity', 'FullFlow'), spare: get('Relative_Spare_Capacity', 'Rel_Spare_Capacity'), absSpare: get('Absolute_Spare_Capacity', 'Hydraulic_Spare_Capacity_Pct'), lag: get('Total_Lag', 'Lag') };
  }

  async function readFile(bytes, opts) {
    const { db, inner, files } = await openDb(bytes);
    const model = readDb(db, opts);
    model.meta.inner = inner; model.meta.files = files || [];
    model.meta.tables = describe(db).map(t => ({ name: t.name, rows: t.rows, columns: t.columns.length }));
    return model;
  }

  /** compact a read model for storage (drops the stored results and raw rows, rounds coordinates) */
  function compact(model) {
    const r2 = (v) => Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
    const r3 = (v) => Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null;
    return {
      v: 1,
      nodes: model.nodes.map(n => [n.id, r2(n.x), r2(n.y), r2(n.ground), n.type, n.name || '']),
      pipes: model.pipes.map(p => [p.id, p.from, p.to, p.d, r2(p.len), Number.isFinite(p.slope) ? Number(p.slope.toPrecision(5)) : null, r3(p.usInv), r3(p.dsInv), p.n ?? null, p.kind === 'rising' ? 1 : 0,
        p.exists === false ? 0 : 1, Object.keys(p.uh).length ? p.uh : 0, p.aadd ? r3(p.aadd) : 0, p.pctAadd ?? null, p.infil ?? null, p.addLen || 0, Number.isFinite(p.pctFlow) ? p.pctFlow : null,
        p.pts.length ? p.pts.map(q => [r2(q[0]), r2(q[1])]) : 0,
        p.stored && Number.isFinite(p.stored.maxFlow) ? [r3(p.stored.maxFlow), r3(p.stored.fullFlow)] : 0]),
      pumps: model.pumps, diversions: model.diversions, userHydrographs: model.userHydrographs || [], uh: model.uh, settings: model.settings, srs: model.srs, meta: model.meta
    };
  }
  function expand(c) {
    if (!c || c.v !== 1) return c;
    return {
      nodes: c.nodes.map(([id, x, y, ground, type, name]) => ({ id, x, y, ground, type, name })),
      pipes: c.pipes.map(([id, from, to, d, len, slope, usInv, dsInv, n, rising, exists, uh, aadd, pctAadd, infil, addLen, pctFlow, pts, st]) => ({
        id, from, to, d, len: len ?? NaN, slope: slope ?? NaN, usInv: usInv ?? NaN, dsInv: dsInv ?? NaN, n: n ?? undefined, kind: rising ? 'rising' : 'gravity', exists: !!exists,
        uh: uh || {}, aadd: aadd || 0, pctAadd: pctAadd ?? undefined, infil: infil ?? undefined, addLen: addLen || 0, pctFlow: pctFlow ?? NaN, pts: pts || [], stored: st ? { maxFlow: st[0], fullFlow: st[1] } : null })),
      pumps: c.pumps || [], diversions: c.diversions || [], userHydrographs: c.userHydrographs || [], uh: c.uh, settings: c.settings || {}, srs: c.srs || null, meta: c.meta || {}
    };
  }

  /** how closely this engine reproduces the flows saved with the model (pipes with stored results) */
  function validate(model, net, res) {
    const rows = [];
    for (let k = 0; k < net.nP; k++) {
      const st = model.pipes[k].stored;
      if (!st || !(st.maxFlow > 0) || net.rising[k]) continue;
      rows.push({ k, q: res.maxFlow[k], q0: st.maxFlow, cap: net.qFull[k], cap0: st.fullFlow });
    }
    if (!rows.length) return null;
    const rel = rows.map(r => (r.q - r.q0) / r.q0).sort((a, b) => a - b);
    const capRel = rows.filter(r => r.cap0 > 0).map(r => (r.cap - r.cap0) / r.cap0).sort((a, b) => a - b);
    const pct = (a, p) => a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN;
    const within = (a, t) => a.filter(v => Math.abs(v) <= t).length / (a.length || 1);
    return { pipes: rows.length, flow: { median: pct(rel, 0.5), p10: pct(rel, 0.1), p90: pct(rel, 0.9), within5: within(rel, 0.05), within10: within(rel, 0.1) },
      capacity: capRel.length ? { median: pct(capRel, 0.5), within1: within(capRel, 0.01) } : null,
      worst: rows.map(r => ({ id: model.pipes[r.k].id, q: r.q, q0: r.q0, d: (r.q - r.q0) / r.q0 })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 10) };
  }

  /** how this engine's full-bore capacities sit against those saved with the model: the median relative difference (null: none saved) */
  function capacityFit(model, net) {
    const d = [];
    for (let k = 0; k < net.nP; k++) { const st = model.pipes[k].stored; if (st && st.fullFlow > 0 && !net.rising[k] && net.qFull[k] > 0) d.push((net.qFull[k] - st.fullFlow) / st.fullFlow); }
    if (!d.length) return null;
    d.sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)];
  }
  /** the exponent on the hydraulic radius that reproduces the saved capacities: 2/3, or the rounded 0.67 some programs use */
  function fitRadiusExponent(model, build) {
    const a = capacityFit(model, build(model, { rExp: 2 / 3 })), b = capacityFit(model, build(model, { rExp: 0.67 }));
    return a !== null && b !== null && Math.abs(b) < Math.abs(a) ? 0.67 : 2 / 3;
  }

  const api = { openDb, describe, readDb, readFile, compact, expand, validate, capacityFit, fitRadiusExponent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SewerModel = api;
})(typeof self !== 'undefined' ? self : this);

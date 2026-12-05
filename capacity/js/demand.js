/*
 * demand.js - a zero-based water demand model kept in Excel (.xlsx or .xlsm) as the workbench uses it: population and
 * demand (AADD, GAADD and SDD; low, probable and high growth) per Census small area for the base year and each
 * five-year step, read from the values the workbook last calculated, with checks on what the workbook holds.
 * Requires archive.js (Archive.unzip). No external libraries. Works in the browser and in Node.
 */
(function (root) {
  'use strict';
  const A = (typeof module !== 'undefined' && module.exports) ? require('./archive.js') : root.Archive;
  const dec = new TextDecoder();

  // ------------------------------------------------------------------ workbook cells (stored values only)
  const colIndex = (letters) => { let n = 0; for (let i = 0; i < letters.length; i++) n = n * 26 + letters.charCodeAt(i) - 64; return n - 1; };
  const colName = (j) => { let s = ''; j++; while (j > 0) { const r = (j - 1) % 26; s = String.fromCharCode(65 + r) + s; j = Math.floor((j - 1) / 26); } return s; };
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const unesc = (s) => s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#'
    ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] !== undefined ? ENT[e] : m));
  function textOf(xml) {
    let out = '';
    const re = /<t(?:\s[^>]*)?>([^<]*)<\/t>/g;
    let m;
    const body = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    while ((m = re.exec(body))) out += m[1];
    return unesc(out);
  }
  function sharedStrings(xml) {
    const out = [];
    const re = /<si>([\s\S]*?)<\/si>|<si\/>/g;
    let m;
    while ((m = re.exec(xml))) out.push(m[1] ? textOf(m[1]) : '');
    return out;
  }
  /** a worksheet as Map(row number → values by column index); a cell holding an error is {e: '#N/A'} */
  function sheetRows(xml, ss, maxCol) {
    const rows = new Map();
    const re = /<c r="([A-Z]{1,3})(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = re.exec(xml))) {
      const inner = m[4];
      if (!inner) continue;
      const c = colIndex(m[1]);
      if (maxCol && c > maxCol) continue;
      const tm = /\bt="(\w+)"/.exec(m[3]);
      const t = tm ? tm[1] : 'n';
      let v;
      if (t === 'inlineStr') { const is = /<is>([\s\S]*?)<\/is>/.exec(inner); v = is ? textOf(is[1]) : ''; }
      else {
        const vm = /<v>([^<]*)<\/v>/.exec(inner);
        if (!vm) continue;
        const raw = vm[1];
        if (t === 's') v = ss[+raw] !== undefined ? ss[+raw] : '';
        else if (t === 'str') v = unesc(raw);
        else if (t === 'e') v = { e: raw };
        else if (t === 'b') v = raw === '1';
        else { v = Number(raw); if (!Number.isFinite(v)) v = unesc(raw); }
      }
      const r = +m[2];
      let row = rows.get(r);
      if (!row) rows.set(r, row = []);
      row[c] = v;
    }
    return rows;
  }
  /** the workbook's sheets (names and parts) and a reader for the sheets asked for */
  async function openWorkbook(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let meta;
    try { meta = await A.unzip(u8, (n) => /^xl\/workbook\.xml$|^xl\/_rels\/workbook\.xml\.rels$|^xl\/sharedStrings\.xml$|^docProps\/core\.xml$/i.test(n)); }
    catch (e) { throw new Error('this is not an Excel workbook (.xlsx or .xlsm); an older .xls file has to be saved as .xlsx first'); }
    const get = (re) => { const f = meta.find(x => re.test(x.name)); return f ? dec.decode(f.data) : ''; };
    const wbXml = get(/^xl\/workbook\.xml$/i);
    if (!wbXml) throw new Error('this is not an Excel workbook (.xlsx or .xlsm)');
    const rels = {};
    for (const m of get(/workbook\.xml\.rels$/i).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0]), tg = /\bTarget="([^"]+)"/.exec(m[0]);
      if (id && tg) rels[id[1]] = tg[1];
    }
    const sheets = [];
    for (const m of wbXml.matchAll(/<sheet\b[^>]*>/g)) {
      const name = /\bname="([^"]*)"/.exec(m[0]), rid = /\br:id="([^"]+)"/.exec(m[0]);
      if (!name || !rid || !rels[rid[1]]) continue;
      let path = rels[rid[1]].replace(/^\//, '');
      if (!/^xl\//i.test(path)) path = 'xl/' + path;
      sheets.push({ name: unesc(name[1]), path });
    }
    const ss = sharedStrings(get(/^xl\/sharedStrings\.xml$/i));
    const core = get(/^docProps\/core\.xml$/i);
    const modified = (/<dcterms:modified[^>]*>([^<]+)</.exec(core) || [])[1] || null;
    return {
      sheets, modified,
      async read(names, maxCol) {
        const want = new Map(sheets.filter(s => names.includes(s.name)).map(s => [s.path, s.name]));
        const files = await A.unzip(u8, (n) => want.has(n));
        const out = {};
        for (const f of files) out[want.get(f.name)] = sheetRows(dec.decode(f.data), ss, maxCol);
        return out;
      }
    };
  }

  // ------------------------------------------------------------------ the demand model
  const YEAR_SHEET = /^\s*(\d{4})\s*W\s*Dem\s*$/i, BASE_SHEET = /^\s*Base\s*W\s*Dem\s*$/i, POP_SHEET = /^\s*Pop\s*Sum\s*$/i;
  const UNIT_SHEET = /^\s*Unit[\s_]*Data\s*$/i, INPUT_SHEET = /^\s*INPUTS?\s*$/i, SDF_SHEET = /^\s*SDF\s*$/i;
  const SERIES = ['pop', 'popL', 'popH', 'hh', 'aadd', 'aaddL', 'aaddH', 'gaadd', 'sdd'];
  const isErr = (v) => !!v && typeof v === 'object' && 'e' in v;
  const numOr = (v) => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const str = (v) => v === null || v === undefined || isErr(v) ? '' : String(v).trim();
  const codeOf = (v) => { const s = typeof v === 'number' ? String(Math.round(v)) : str(v).replace(/\.0+$/, ''); return /^\d{4,10}$/.test(s) ? s : ''; };
  const round = (v, d) => v === null ? null : Math.round(v * d) / d;

  /** where a demand sheet keeps each value, from its header row (the row with "Small Area Code") */
  function demandColumns(rows) {
    let hr = null;
    for (let r = 1; r <= 30 && hr === null; r++) { const row = rows.get(r); if (row && row.some(v => typeof v === 'string' && /^small\s*area\s*code/i.test(v.trim()))) hr = r; }
    if (hr === null) return null;
    const H = Array.from(rows.get(hr) || [], v => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
    const first = (re) => H.findIndex(v => re.test(v));
    const last = (re) => { for (let j = H.length - 1; j >= 0; j--) if (re.test(H[j])) return j; return -1; };
    const c = {
      hr, sa: first(/^small area code/i), name: first(/^settlement name/i), sub: first(/^sub.?place (number|name|code)?/i), type: first(/^urban\W+peri.?urban\W+rural/i),
      popL: first(/total estimated population\W+low/i), pop: first(/total estimated population\W+probable/i), popH: first(/total estimated population\W+high/i),
      hh: first(/^households\W+probab/i),
      aaddL: first(/^total aadd (water )?demands\W+low/i), aadd: first(/^total aadd (water )?demands\W+probable/i), aaddH: first(/^total aadd (water )?demands\W+high/i),
      gaadd: first(/^total gaadd (water )?demands\W+probable/i), sdd: first(/^total sdd (water )?demands\W+probable/i)
    };
    if (c.pop < 0) { c.pop = last(/^total population$/i); c.popL = c.popH = -1; if (c.hh < 0) c.hh = first(/^households$/i); }
    return c.sa >= 0 ? c : null;
  }
  /** the rows of a demand sheet, by small area code */
  function demandRows(rows, c) {
    const out = new Map();
    let sdf = 0;
    const maxR = Math.max(...rows.keys());
    for (let r = c.hr + 1; r <= maxR; r++) {
      const row = rows.get(r);
      if (!row) continue;
      const sa = codeOf(row[c.sa]);
      if (!sa) continue;
      if (row.some(v => v === 'SDF')) sdf++;
      const val = (k) => c[k] >= 0 ? numOr(row[c[k]]) : null;
      const rec = { sa, name: c.name >= 0 ? str(row[c.name]) : '', sub: c.sub >= 0 ? str(row[c.sub]) : '', type: c.type >= 0 ? str(row[c.type]) : '' };
      for (const k of SERIES) rec[k] = val(k);
      if (c.popL < 0) { rec.popL = rec.pop; rec.popH = rec.pop; }
      rec.err = c.aadd >= 0 && isErr(row[c.aadd]);
      if (!out.has(sa)) out.set(sa, rec);
    }
    return { rows: out, sdf };
  }
  /**
   * The population summary's small-area table: code → population by year (the first, low-growth block of year columns),
   * for the look-up check. The table is the one under a row of years whose rows below carry the demand sheets' small areas.
   */
  function popTable(rows, known) {
    let best = null;
    for (let r = 1; r <= 40; r++) {
      const row = rows.get(r);
      if (!row) continue;
      const yc = [];
      row.forEach((v, j) => { if (typeof v === 'number' && Number.isInteger(v) && v >= 1990 && v <= 2100) yc.push([j, v]); });
      if (yc.length < 5) continue;
      const block = [yc[0]];
      for (let k = 1; k < yc.length && yc[k][0] === yc[k - 1][0] + 1 && yc[k][1] > yc[k - 1][1]; k++) block.push(yc[k]);
      if (block.length < 4) continue;
      // the code column: the column left of the years whose next rows hold most of the known small areas
      const hits = new Map();
      for (let rr = r + 1; rr <= r + 40; rr++) {
        const x = rows.get(rr);
        if (!x) continue;
        x.forEach((v, j) => { if (j < block[0][0] && known.has(codeOf(v))) hits.set(j, (hits.get(j) || 0) + 1); });
      }
      const top = [...hits].sort((a, b) => b[1] - a[1])[0];
      if (top && top[1] >= 5 && (!best || top[1] > best.n)) best = { r, block, codeCol: top[0], n: top[1] };
    }
    if (!best) return null;
    const out = new Map();
    const maxR = Math.max(...rows.keys());
    for (let rr = best.r + 1; rr <= maxR; rr++) {
      const x = rows.get(rr);
      if (!x) continue;
      const sa = codeOf(x[best.codeCol]);
      if (!sa || out.has(sa)) continue;
      out.set(sa, best.block.map(([j, y]) => [y, numOr(x[j])]));
    }
    return out.size ? out : null;
  }
  const textCells = (rows, maxRow) => { const out = []; for (const [r, row] of rows) if (r <= maxRow) row.forEach((v, j) => { if (typeof v === 'string' && v.trim()) out.push({ r, j, v: v.trim() }); }); return out; };
  /** the domestic unit demands (ℓ/person/day by income band) and the non-domestic norms of the Unit_Data sheet */
  function unitData(rows) {
    const dom = [], cii = [];
    for (const [r, row] of [...rows].sort((a, b) => a[0] - b[0])) {
      const cat = numOr(row[1]), desc = str(row[2]);
      if (Number.isInteger(cat) && cat >= 1 && cat <= 12 && desc && numOr(row[5]) !== null && numOr(row[6]) !== null && r < 20)
        dom.push({ cat, desc: desc.replace(/\s+/g, ' '), from: numOr(row[3]), to: numOr(row[4]), low: numOr(row[5]), prob: numOr(row[6]), high: numOr(row[7]), spf: numOr(row[8]) });
      else if (/equivalent comm/i.test(desc) || /^schools|^hospital|^com+ercial/i.test(desc))
        cii.push({ desc: desc.replace(/\s+/g, ' '), unit: str(row[3]).replace(/\s+/g, ' '), low: numOr(row[4]), prob: numOr(row[5]), high: numOr(row[6]) });
    }
    return { domestic: dom, nonDomestic: cii };
  }

  /**
   * Read a demand model workbook. opts: { fileName, places: names the study area should carry (town, municipality) }.
   * Returns the model: { years, areas: [{sa, sp, set, t, pop[], popL[], popH[], hh[], aadd[], aaddL[], aaddH[], gaadd[], sdd[]}],
   * unitDemands, studyArea, savedAt, checks: [{level: 'bad'|'warn'|'info', text}] }. Throws when the workbook is not a
   * demand model or holds no results at all.
   */
  async function readModel(bytes, opts = {}) {
    const wb = await openWorkbook(bytes);
    const names = wb.sheets.map(s => s.name);
    const yearly = names.map(n => [n, YEAR_SHEET.exec(n)]).filter(([, m]) => m).map(([n, m]) => [n, +m[1]]).sort((a, b) => a[1] - b[1]);
    const base = names.find(n => BASE_SHEET.test(n)), pop = names.find(n => POP_SHEET.test(n));
    const unit = names.find(n => UNIT_SHEET.test(n)), inputs = names.find(n => INPUT_SHEET.test(n)), sdfName = names.find(n => SDF_SHEET.test(n));
    if (!yearly.length || !pop) throw new Error('this workbook is not a demand model: it needs a "Pop Sum" sheet and a demand sheet per year ("2020 WDem", "2025 WDem" …)');
    const want = [...yearly.map(y => y[0]), base, pop, unit, inputs, sdfName].filter(Boolean);
    const R = await wb.read(want);
    const checks = [];
    // base year: from the inputs sheet ("base year"), otherwise the census year 2011
    let baseYear = 2011, studyArea = '';
    if (inputs && R[inputs]) {
      for (const [r, row] of R[inputs]) {
        const t = row.map(str).join(' ');
        if (/base year/i.test(t) && r < 10) { const y = row.find(v => typeof v === 'number' && Number.isInteger(v) && v >= 1990 && v <= 2100); if (y) baseYear = y; }
        if (r === 2 && !studyArea) { const s = row.map(str).filter(Boolean); if (/demand model/i.test(s[0] || '')) studyArea = s.slice(1).find(x => /[a-z]{3}/i.test(x)) || ''; }
      }
    }
    const sheetsData = [];
    if (base && R[base]) {
      const c = demandColumns(R[base]);
      if (c && c.pop >= 0) sheetsData.push({ name: base, year: baseYear, base: true, ...demandRows(R[base], c), yearErr: false });
    }
    for (const [n, y] of yearly) {
      const rows = R[n];
      const c = rows && demandColumns(rows);
      if (!c) { checks.push({ level: 'warn', text: `The ${n} sheet has no "Small Area Code" header row, so it was left out.` }); continue; }
      const r1 = rows.get(1) || [], r2 = rows.get(2) || [];
      const yearErr = isErr(r1[0]) || isErr(r1[3]) || isErr(r2[3]);
      sheetsData.push({ name: n, year: y, ...demandRows(rows, c), yearErr });
    }
    // small areas in the order the sheets list them
    const order = [];
    const seen = new Set();
    for (const s of sheetsData) for (const sa of s.rows.keys()) if (!seen.has(sa)) { seen.add(sa); order.push(sa); }
    if (!order.length) throw new Error('no small areas were found on the demand sheets');
    // which sheets have results: a yearly sheet whose rows are mostly errors has none
    const usable = sheetsData.filter(s => { let ok = 0; for (const r of s.rows.values()) if (r.aadd !== null) ok++; s.ok = ok; return ok >= Math.max(1, s.rows.size * 0.5); });
    const dead = sheetsData.filter(s => !usable.includes(s));
    const deadYearly = dead.filter(s => !s.base);
    if (deadYearly.length === sheetsData.filter(s => !s.base).length) {
      const why = deadYearly.some(s => s.yearErr)
        ? 'Each demand sheet reads its year from its tab name with CELL("filename"), which gave an error when the workbook was last calculated (for example when it was last saved from Excel in a browser). Open the workbook in Excel on a computer, recalculate everything (Ctrl+Alt+F9), save it and add it again.'
        : 'Open the workbook in Excel on a computer, recalculate everything (Ctrl+Alt+F9), save it and add it again.';
      const e = new Error('the demand sheets hold no results, only errors. ' + why);
      e.kind = 'no-results';
      throw e;
    }
    if (deadYearly.length) checks.push({ level: 'bad', text: `${deadYearly.map(s => s.name).join(', ')} ${deadYearly.length > 1 ? 'hold' : 'holds'} errors instead of results, so ${deadYearly.length > 1 ? 'those years are' : 'that year is'} left out.` });
    const years = usable.map(s => s.year);
    const first = new Map();
    for (const s of sheetsData) for (const [sa, r] of s.rows) if (!first.has(sa) || (!first.get(sa).sub && r.sub)) first.set(sa, r);
    const typeCode = (t) => /^peri/i.test(t) ? 'P' : /^rural/i.test(t) ? 'R' : /^urban/i.test(t) ? 'U' : '';
    const areas = order.map(sa => {
      const f = first.get(sa);
      const sub = f.sub && /[a-z]/i.test(f.sub) ? f.sub : '';
      const a = { sa, sp: sub || f.name || sa, set: f.name && f.name !== sub ? f.name : '', t: typeCode(f.type || '') };
      for (const k of SERIES) a[k] = usable.map(s => { const r = s.rows.get(sa); const v = r ? r[k] : null; return round(v, k.startsWith('pop') || k === 'hh' ? 10 : 100); });
      return a;
    });
    // ---- checks on the results
    // 1. small areas without results
    let worst = null;
    for (const s of usable) { const miss = [...s.rows.values()].filter(r => r.aadd === null); if (!worst || miss.length > worst.miss.length) worst = { s, miss }; }
    if (worst && worst.miss.length) {
      const subs = [...new Set(worst.miss.map(r => (r.sub && /[a-z]/i.test(r.sub) ? r.sub : r.name) || r.sa))];
      checks.push({ level: 'warn', text: `${worst.miss.length} small area${worst.miss.length > 1 ? 's have' : ' has'} no results (errors in the workbook), so ${worst.miss.length > 1 ? 'they are' : 'it is'} left out of the totals: ${subs.slice(0, 6).join(', ')}${subs.length > 6 ? ' and others' : ''}.` });
    }
    // 2. the yearly sheets' population against the population summary (the look-up must take the sheet's own year)
    const pt = pop && R[pop] ? popTable(R[pop], new Set(order)) : null;
    if (pt) {
      const wrong = [];
      for (const s of usable) {
        if (s.base) continue;
        const tally = new Map();
        let n = 0;
        for (const [sa, r] of s.rows) {
          const p = pt.get(sa);
          if (!p || r.popL === null) continue;
          const vals = p.filter(x => x[1] !== null);
          if (vals.length < 3 || vals.every(x => Math.abs(x[1] - vals[0][1]) < 1e-6)) continue;
          const m = vals.filter(x => Math.abs(x[1] - r.popL) < 1e-6 * Math.max(1, Math.abs(r.popL))).map(x => x[0]);
          if (!m.length) continue;
          n++;
          if (m.includes(s.year)) { tally.set(s.year, (tally.get(s.year) || 0) + 1); continue; }
          const y = m.reduce((a, b) => Math.abs(b - s.year) < Math.abs(a - s.year) ? b : a);
          tally.set(y, (tally.get(y) || 0) + 1);
        }
        if (n < 10) continue;
        const [ym, cnt] = [...tally].sort((a, b) => b[1] - a[1])[0];
        if (ym !== s.year && cnt >= n * 0.5) wrong.push([s.year, ym]);
      }
      if (wrong.length) {
        const by = new Map();
        for (const [y, ym] of wrong) by.set(ym, [...(by.get(ym) || []), y]);
        const parts = [...by].map(([ym, ys]) => `${ys.join(' and ')} ${ys.length > 1 ? 'use' : 'uses'} ${ym}`);
        checks.push({ level: 'bad', text: `The yearly demand sheets take their population from the wrong year of Pop Sum: ${parts.join(', ')}. The column number in their population look-up (Total Estimated Population, low, probable and high) does not follow the sheet's year, so the demands of those years are not the model's projection.` });
      }
    }
    // 3. totals: summer peak against gross demand, demand per person, negative demands
    const tot = (k) => usable.map((s, i) => areas.reduce((acc, a) => acc + (a[k][i] !== null ? a[k][i] : 0), 0));
    const tAadd = tot('aadd'), tG = tot('gaadd'), tS = tot('sdd'), tP = tot('pop');
    const ratios = usable.map((s, i) => tG[i] > 0 ? tS[i] / tG[i] : null);
    const badR = ratios.map((r, i) => [r, usable[i].year]).filter(([r]) => r !== null && (r > 3 || r < 0.95));
    if (badR.length) {
      const [r, y] = badR.reduce((a, b) => Math.abs(Math.log(b[0])) > Math.abs(Math.log(a[0])) ? b : a);
      const i = years.indexOf(y);
      checks.push({ level: 'bad', text: `The summer daily demand (SDD) is ${r >= 10 ? Math.round(r) : r.toFixed(1)} times the gross demand (GAADD) in ${y} (${fmtMl(tS[i])} against ${fmtMl(tG[i])} Mℓ/day); summer peak factors are usually about 1.2 to 1.6. Check the seasonal and summer peak factors.` });
    }
    const pc = usable.map((s, i) => tP[i] > 0 ? tAadd[i] * 1000 / tP[i] : null);
    const lowPc = pc.map((v, i) => [v, years[i]]).filter(([v]) => v !== null && (v < 90 || v > 450));
    if (lowPc.length) checks.push({ level: 'warn', text: `The demand per person is ${lowPc.map(([v, y]) => `${Math.round(v)} ℓ/day in ${y}`).join(', ')}; a town's average is usually about 120 to 300 ℓ per person per day, non-domestic use included.` });
    const neg = [];
    for (const a of areas) a.aadd.forEach((v, i) => { if (v !== null && v < 0) neg.push([a, years[i]]); });
    if (neg.length) checks.push({ level: 'warn', text: `${neg.length} negative demand${neg.length > 1 ? 's' : ''} (${[...new Set(neg.map(([a, y]) => `${a.sp} ${y}`))].slice(0, 4).join(', ')}${neg.length > 4 ? ', …' : ''}).` });
    // 4. what the workbook adds besides domestic use
    let units = null;
    if (unit && R[unit]) {
      units = unitData(R[unit]);
      const eq = units.nonDomestic.filter(x => /equivalent comm/i.test(x.desc));
      if (eq.length && eq.every(x => !x.prob && !x.low && !x.high)) checks.push({ level: 'info', text: 'No commercial, institutional or industrial allowance per household is set on Unit_Data (only point demands such as schools are added), so non-domestic demand may be counted low.' });
    }
    const sdfLinked = sheetsData.reduce((a, s) => a + (s.sdf || 0), 0);
    if (sdfName && R[sdfName] && !sdfLinked) {
      const title = (textCells(R[sdfName], 3)[0] || {}).v || '';
      checks.push({ level: 'info', text: `No small area is linked to the SDF sheet${title ? ` ("${title}")` : ''}, so the model adds no SDF development growth.` });
    }
    if (opts.recalculated) checks.push({ level: 'info', text: 'The workbook was saved with errors (#VALUE!) in place of its results, because each demand sheet reads its year from its tab name; its formulas were recalculated when it was added, giving what Excel shows after a full recalculation.' });
    const places = (opts.places || []).filter(Boolean);
    if (studyArea && places.length && !places.some(p => studyArea.toLowerCase().includes(String(p).toLowerCase()))) checks.push({ level: 'info', text: `The INPUTS sheet names the study area "${studyArea}".` });
    return {
      v: 1, kind: 'zero-based demand model', fileName: opts.fileName || '', savedAt: opts.savedAt || wb.modified, studyArea, baseYear,
      years, areas, unitDemands: units, recalculated: !!opts.recalculated, checks: orderChecks(checks)
    };
  }
  const fmtMl = (kld) => { const v = kld / 1000; return v >= 100 ? Math.round(v).toLocaleString('en-ZA') : v.toFixed(1); };
  const orderChecks = (c) => c.slice().sort((a, b) => ['bad', 'warn', 'info'].indexOf(a.level) - ['bad', 'warn', 'info'].indexOf(b.level));

  // ------------------------------------------------------------------ using the model
  /** a series at any year: a straight line between the model's years, held flat before the first and after the last */
  function at(years, vals, y) {
    const pts = [];
    years.forEach((yy, i) => { if (vals[i] !== null && vals[i] !== undefined) pts.push([yy, vals[i]]); });
    if (!pts.length) return null;
    if (y <= pts[0][0]) return pts[0][1];
    if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    for (let i = 1; i < pts.length; i++) if (y <= pts[i][0]) { const [y0, v0] = pts[i - 1], [y1, v1] = pts[i]; return v0 + (v1 - v0) * (y - y0) / (y1 - y0); }
    return null;
  }
  /** a series summed over small areas (areas without a value that year are left out) */
  function sum(areas, key, n) {
    const out = new Array(n).fill(0), cnt = new Array(n).fill(0);
    for (const a of areas) for (let i = 0; i < n; i++) { const v = a[key][i]; if (v !== null && v !== undefined) { out[i] += v; cnt[i]++; } }
    return out.map((v, i) => cnt[i] ? v : null);
  }
  /** the small areas grouped by sub-place */
  function bySubPlace(model) {
    const m = new Map();
    for (const a of model.areas) { const k = a.sp || a.sa; if (!m.has(k)) m.set(k, []); m.get(k).push(a); }
    return [...m].map(([sp, areas]) => ({ sp, areas, missing: areas.filter(a => a.aadd.every(v => v === null)).length }));
  }
  const totals = (model, areas) => { const n = model.years.length, A2 = areas || model.areas, out = {}; for (const k of SERIES) out[k] = sum(A2, k, n); return out; };

  const api = { openWorkbook, sheetRows, readModel, at, sum, totals, bySubPlace, SERIES, colName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Demand = api;
})(typeof self !== 'undefined' ? self : this);

/*
 * planning.js - the city's plans as the capacity analysis needs them:
 *  - masterplan development schedule (backlog, short, medium and long term areas),
 *    approved capacity requests, future reservoirs with their required year and the
 *    demand area factors, read from the masterplan report's tables;
 *  - colours for spatial development framework (SDF) categories and planning horizons;
 *  - the role of a map layer (distribution zones, SDF areas, erven, ...) guessed from its name and fields.
 */
(function (root) {
  'use strict';

  /** planning horizons, always in this order */
  // the city's convention (the SDF 2020 phasing and the masterplan drawings): short term yellow, medium term green, long term blue;
  // ink: the shade for lines and text on white paper
  // the backlog: today's demand on today's network with the masterplan's backlog (critical) works in place
  const HORIZONS = [
    { key: 'sq', label: 'Status quo', short: 'Now', color: '#5f6d78', ink: '#4a5862', dark: '#9fb0bc' },
    { key: 'backlog', label: 'Backlog', short: 'Backlog', color: '#c2410c', ink: '#b03a0a', dark: '#ff8a5c' },
    { key: 'short', label: 'Short term', short: 'Short', color: '#f2c200', ink: '#8a6800', dark: '#f2c94c' },
    { key: 'medium', label: 'Medium term', short: 'Medium', color: '#3aa655', ink: '#1f7a3b', dark: '#5fcf7c' },
    { key: 'long', label: 'Long term', short: 'Long', color: '#2f6fd6', ink: '#2358b3', dark: '#6ea2f2' }
  ];
  const BACKLOG = HORIZONS[1];
  const horizon = (k) => HORIZONS.find(h => h.key === k) || null;
  /** a stored model's scenario as a horizon key (older libraries stored the long-term model as "future") */
  const horizonKey = (scen) => scen === 'future' ? 'long' : (HORIZONS.some(h => h.key === scen) ? scen : null);

  const num = (s) => {
    if (s === null || s === undefined) return NaN;
    const t = String(s).replace(/R\s*/i, '').replace(/[\s ]/g, '').replace(/,/g, '');
    const m = /-?\d+(\.\d+)?/.exec(t);
    return m ? parseFloat(m[0]) : NaN;
  };
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

  /** the item number's horizon: B = backlog, ST = short term, MT = medium term, LT = long term */
  function itemHorizon(item) {
    const s = String(item || '').trim().toUpperCase();
    if (/^B\d+[A-Z]?$/.test(s)) return 'backlog';
    if (/^ST\d+[A-Z]?$/.test(s)) return 'short';
    if (/^MT\d+[A-Z]?$/.test(s)) return 'medium';
    if (/^LT\d+[A-Z]?$/.test(s)) return 'long';
    return null;
  }

  /**
   * Read the planning tables from a masterplan's text (tables come through as "| a | b |" lines).
   * Returns { developments, approved, reservoirs, daf, totals, years }.
   */
  function parseMasterplan(text) {
    const lines = String(text || '').split(/\r?\n/);
    const out = { developments: [], approved: [], reservoirs: [], daf: [], totals: { backlog: 0, short: 0, medium: 0, long: 0 }, years: {}, source: '' };
    let header = null, kind = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!/^\s*\|/.test(line)) { header = null; kind = null; continue; }
      const c = cells(line);
      const lower = c.join(' | ').toLowerCase();
      // a header row decides what the following rows are
      if (!header || c.every(x => !/\d/.test(x) || /\(|kℓ|ml|year|mm|m2|ha/i.test(x))) {
        if (/no\.?\s*request|requests?\b.*approved|approved.*request/.test(lower) && /suburb|surbub/.test(lower)) { header = c; kind = 'approved'; continue; }
        if (/requ?i?red year|year/.test(lower) && /size/.test(lower) && /name/.test(lower)) { header = c; kind = 'reservoir'; continue; }
        if (/land use/.test(lower) && /daf/.test(lower)) { header = c; kind = 'daf'; continue; }
        if (/item/.test(lower) && /(suburb|surbub)/.test(lower) && /demand/.test(lower)) { header = c; kind = 'dev'; continue; }
      }
      if (!kind) {
        // development rows can also follow a table caption without a header row we recognised
        if (itemHorizon(c[0]) && c.length >= 5) kind = 'dev'; else continue;
      }
      if (kind === 'dev') {
        const h = itemHorizon(c[0]);
        if (!h) continue;
        const nums = c.slice(2).map(num);
        // columns: item | suburb | area (m²) | unit demand (kℓ/ha/day) | area (ha) | demand (kℓ/day)
        const demand = nums[nums.length - 1];
        const areaHa = nums.length >= 3 ? nums[nums.length - 2] : NaN;
        const daf = nums.length >= 4 ? nums[nums.length - 3] : NaN;
        if (!Number.isFinite(demand)) continue;
        if (out.developments.some(d => d.item === c[0].toUpperCase())) continue;
        out.developments.push({ item: c[0].toUpperCase(), horizon: h, suburb: c[1], areaHa, daf, demandKld: demand });
        out.totals[h] += demand;
      } else if (kind === 'approved') {
        if (/^sum$|^total$/i.test(c[0]) || !c[0]) continue;
        const n = num(c[1]), lps = num(c[2]), kld = num(c[3]);
        if (!Number.isFinite(kld)) continue;
        out.approved.push({ suburb: c[0], count: Number.isFinite(n) ? n : null, lps, kld });
      } else if (kind === 'reservoir') {
        if (/^total$/i.test(c[0]) || !c[0]) continue;
        const year = num(c[1]), size = num(c[2]);
        if (!Number.isFinite(year) || year < 1990 || year > 2100) continue;
        out.reservoirs.push({ name: c[0].replace(/\s+/g, ' '), year, sizeMl: size, cost: c[3] || '' });
      } else if (kind === 'daf') {
        const v = num(c[1]);
        if (!Number.isFinite(v) || !c[0]) continue;
        out.daf.push({ landUse: c[0], kld: v });
      }
    }
    // how far each horizon reaches, from the report's own wording ("over the next 5 years", "approximately 10 years")
    const t = String(text || '');
    const yr = (re) => { const m = re.exec(t); return m ? Number(m[1]) : null; };
    out.years = {
      short: yr(/short[- ]term[^.]{0,200}?next\s+(\d+)\s+years/i) || 5,
      medium: yr(/medium[- ]term[^.]{0,200}?approximately\s+(\d+)\s+years/i) || 10,
      long: yr(/long[- ]term[^.]{0,200}?approximately\s+(\d+)\s+years/i) || 15
    };
    const baseYear = yr(/(?:report date|revision\s*\d)[^\n]{0,80}?(20\d\d)/i) || yr(/\b(20[12]\d)\b/);
    out.baseYear = baseYear || null;
    return out;
  }
  /** reservoir year → horizon (relative to the masterplan's base year and horizon lengths) */
  function yearHorizon(year, plan) {
    const base = (plan && plan.baseYear) || 2023, y = (plan && plan.years) || { short: 5, medium: 10, long: 15 };
    if (!Number.isFinite(year)) return null;
    if (year <= base + y.short) return 'short';
    if (year <= base + y.medium) return 'medium';
    return 'long';
  }

  // ------------------------------------------------------------------ SDF colours
  /** colours for spatial development framework categories, by keyword (land use, spatial planning categories, phasing) */
  const SDF_RULES = [
    [/backlog/i, '#c2410c'],
    [/short[- ]?term|^st\d/i, '#f2c200'], [/medium[- ]?term|^mt\d/i, '#3aa655'], [/long[- ]?term|^lt\d/i, '#2f6fd6'],
    [/\bcore\b|critical biodiversity|\bcba\b|conservation|nature reserve|protected/i, '#2e7d32'],
    [/buffer|ecological support|\besa\b/i, '#8bc34a'],
    [/open space|park|recreation|green|zoo|cemetery|sport/i, '#59a14f'],
    [/agric|small ?holding|holdings|farm|rural/i, '#c8b26b'],
    [/cbd|urban renewal|central business/i, '#a3222c'],
    [/mixed[- ]use.*\b(with|incl\w*)\b.*industr/i, '#9c5fb5'],
    [/mixed[- ]use/i, '#e07b39'],
    [/business|commercial|retail|office/i, '#e34a4a'],
    [/industr|logistic|warehous|light industry/i, '#7b5ea7'],
    [/institution|community|education|school|hospital|clinic|government|municipal|church|worship/i, '#3f7fd1'],
    [/high[- ]density|multi|flats|social housing|gap housing/i, '#e6a23c'],
    [/medium[- ]density/i, '#f2c14e'],
    [/residential|housing|dwelling|low[- ]density|single/i, '#f6d743'],
    [/infrastructure|transport|airport|rail|road|utility|services/i, '#8d99a6'],
    [/urban/i, '#e4572e'],
    [/vacant|undetermined|future/i, '#bfc7cc']
  ];
  function sdfColor(value) {
    const s = String(value === null || value === undefined ? '' : value).trim();
    if (!s) return null;
    for (const [re, c] of SDF_RULES) if (re.test(s)) return c;
    return null;
  }

  // ------------------------------------------------------------------ layer roles
  const ROLES = [
    ['zones', 'Distribution zones (status quo)'], ['zones-future', 'Distribution zones (future)'], ['pressure-zones', 'Pressure zones (PRV)'],
    ['sdf', 'SDF development areas'], ['urban-edge', 'Urban edge'], ['growth-boundary', 'Growth management boundary'], ['phda', 'Priority housing areas'], ['integration', 'Integration zones'],
    ['nodes', 'Nodes and corridors'], ['backlog', 'Service backlog areas'], ['cadastral', 'Erven (cadastral)'], ['suburbs', 'Suburbs and small areas'], ['land-cover', 'Land cover and agriculture'],
    ['register', 'Earlier capacity analysis requests'], ['sewer-catchments', 'Sewer catchments (treatment works)'], ['bv', 'Boundary valves'], ['cp', 'Critical points'], ['households', 'Households and buildings'], ['pipelines', 'Pipelines and projects'], ['development', 'Development layouts'], ['other', 'Other']
  ];
  /** roles grouped as the library and the map legends list them */
  const ROLE_GROUPS = [
    ['Water and sewer networks', ['zones', 'zones-future', 'pressure-zones', 'pipelines', 'bv', 'cp', 'development', 'register', 'sewer-catchments']],
    ['City plans (SDF and masterplan)', ['sdf', 'urban-edge', 'growth-boundary', 'phda', 'integration', 'nodes', 'backlog']],
    ['Land and property', ['cadastral', 'suburbs', 'households', 'land-cover']],
    ['Other reference layers', ['other']]
  ];
  const roleGroup = (r) => (ROLE_GROUPS.find(g => g[1].includes(r)) || ROLE_GROUPS[ROLE_GROUPS.length - 1])[0];
  /** best guess of a layer's role from its name and fields */
  function guessRole(name, fields, kind) {
    const n = String(name || ''), f = (fields || []).join(' ');
    const sep = '(?:^|[\\W_])';
    const has = (re) => re.test(n);
    if (kind === 'point' && (new RegExp(sep + 'BVs?(?:[\\W_]|$)', 'i').test(n) || /boundary.?valve/i.test(n))) return 'bv';
    if (kind === 'point' && (/critical.?point/i.test(n) || new RegExp(sep + 'CPs?(?:[\\W_]|$)', 'i').test(n))) return 'cp';
    if (kind === 'dots' || /household|hh_points|dwelling|roof|building|structure/i.test(n)) return 'households';
    // the register of capacity analysis requests (the GIS "future developments" and "visible selection" layers)
    if (has(/capacity.?analysis|visible.?selection/i) || (/\bRef_?No\b/i.test(f) && /\bAADD/i.test(f))) return 'register';
    if (kind === 'polygon' && has(/wwtw.?(area|catchment)|sewer.?catchment|treatment.?works.?(area|catchment)/i)) return 'sewer-catchments';
    if (has(/growth.?management|growth.?boundary/i)) return 'growth-boundary';
    if (has(/urban.?edge/i)) return 'urban-edge';
    if (has(/backlog/i) && kind === 'polygon') return 'backlog';
    if (has(/agricult|field.?bound|land.?cover|cultivat|crop/i) && kind === 'polygon') return 'land-cover';
    if (has(/phda|phshda|priority.?(human|housing)/i)) return 'phda';
    if (has(/integration.?zone/i)) return 'integration';
    if (has(/node|corridor/i) && kind !== 'point') return 'nodes';
    if (has(/\bsdf\b|sdf_|spatial.?dev/i)) return 'sdf';
    if (has(/prv|pmz|pressure.?(zone|manag)/i) || /PRV_CURREN|\bPMZ\b/i.test(f)) return 'pressure-zones';
    if (has(/future.?zone|zones?.?future/i)) return 'zones-future';
    if (has(/zone/i) && kind === 'polygon') return 'zones';
    if (has(/erf|erven|cadast|parcel|stand/i) || /\bERF|PARCEL|SG_?CODE|LPI/i.test(f)) return 'cadastral';
    if (has(/suburb|township|small.?area|\bsap\b|main.?place|sub.?place/i)) return 'suburbs';
    if (kind === 'line' && has(/pipe|main|line|project|proposal/i)) return 'pipelines';
    return 'other';
  }
  const roleLabel = (r) => (ROLES.find(x => x[0] === r) || [r, 'Other'])[1];

  // ------------------------------------------------------------------ style files
  /** colours from a GIS style file: QGIS .qml or OGC .sld (categories) or ArcGIS Pro .lyrx (unique values) */
  function readStyle(text, ext) {
    const out = { field: null, map: {} };
    const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(+v))).toString(16).padStart(2, '0')).join('');
    if (/lyrx|json/i.test(ext)) {
      let j; try { j = JSON.parse(text); } catch (e) { return out; }
      const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.type === 'CIMUniqueValueRenderer' && Array.isArray(o.groups)) {
          out.field = (o.fields || [])[0] || out.field;
          for (const g of o.groups) for (const c of g.classes || []) {
            const v = (c.values || [])[0]; const key = v && v.fieldValues ? v.fieldValues[0] : c.label;
            const col = findColor(c.symbol);
            if (key !== undefined && col) out.map[String(key)] = col;
          }
          return;
        }
        for (const k of Object.keys(o)) walk(o[k]);
      };
      const findColor = (s) => {
        let col = null;
        const scan = (o) => { if (col || !o || typeof o !== 'object') return; if (o.type === 'CIMSolidFill' && o.color && Array.isArray(o.color.values)) { const v = o.color.values; col = hex(v[0], v[1], v[2]); return; } for (const k of Object.keys(o)) scan(o[k]); };
        scan(s);
        if (!col) { const sc = (o) => { if (col || !o || typeof o !== 'object') return; if (o.color && Array.isArray(o.color.values)) { const v = o.color.values; col = hex(v[0], v[1], v[2]); return; } for (const k of Object.keys(o)) sc(o[k]); }; sc(s); }
        return col;
      };
      walk(j);
      return out;
    }
    if (/qml/i.test(ext)) {
      const attr = /<renderer-v2[^>]*attr="([^"]+)"/i.exec(text);
      if (attr) out.field = attr[1];
      const syms = {};
      for (const m of text.matchAll(/<symbol[^>]*name="([^"]+)"[\s\S]*?<\/symbol>/gi)) {
        const c = /(?:name|k)="(?:color|fill_color)"\s+(?:type="QString"\s+)?value="(\d+),(\d+),(\d+)/i.exec(m[0]) || /<prop\s+k="color"\s+v="(\d+),(\d+),(\d+)/i.exec(m[0]);
        if (c) syms[m[1]] = hex(c[1], c[2], c[3]);
      }
      for (const m of text.matchAll(/<category[^>]*\bvalue="([^"]*)"[^>]*\bsymbol="([^"]+)"/gi)) if (syms[m[2]]) out.map[m[1]] = syms[m[2]];
      for (const m of text.matchAll(/<category[^>]*\bsymbol="([^"]+)"[^>]*\bvalue="([^"]*)"/gi)) if (syms[m[1]] && !(m[2] in out.map)) out.map[m[2]] = syms[m[1]];
      return out;
    }
    // SLD: <Rule> ... <ogc:PropertyName>f</ogc:PropertyName><ogc:Literal>v</ogc:Literal> ... <CssParameter name="fill">#hex</CssParameter>
    for (const m of text.matchAll(/<(?:\w+:)?Rule>([\s\S]*?)<\/(?:\w+:)?Rule>/gi)) {
      const f = /<(?:\w+:)?PropertyName>([^<]+)</i.exec(m[1]), v = /<(?:\w+:)?Literal>([^<]*)</i.exec(m[1]);
      const c = /(?:CssParameter|SvgParameter)\s+name="fill">\s*(#[0-9a-f]{6})/i.exec(m[1]);
      if (f && v && c) { out.field = out.field || f[1].trim(); out.map[v[1]] = c[1].toLowerCase(); }
    }
    return out;
  }

  const api = { HORIZONS, BACKLOG, horizon, horizonKey, itemHorizon, parseMasterplan, yearHorizon, sdfColor, ROLES, ROLE_GROUPS, roleGroup, guessRole, roleLabel, readStyle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Planning = api;
})(typeof self !== 'undefined' ? self : this);

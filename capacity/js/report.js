/*
 * report.js - capacity analysis response: suggested wording from results,
 * and rendering to HTML (preview / download) and Word (.docx).
 * Layout follows the municipal "Water Infrastructure Capacity Analysis
 * Response" form, followed by an annex with the detailed analysis.
 */
(function (root) {
  'use strict';
  const Docx = (typeof module !== 'undefined' && module.exports) ? require('./docx.js') : root.Docx;

  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const f0 = (v) => (v === null || v === undefined || !Number.isFinite(v)) ? '–' : String(Math.round(v));
  const f1 = (v) => (v === null || v === undefined || !Number.isFinite(v)) ? '–' : (Math.round(v * 10) / 10).toFixed(1);
  const f2 = (v) => (v === null || v === undefined || !Number.isFinite(v)) ? '–' : (Math.round(v * 100) / 100).toFixed(2);
  const hhmm = (t) => { if (!Number.isFinite(t)) return '–'; const h = Math.floor(t / 3600), m = Math.round((t % 3600) / 60); const d = Math.floor(h / 24); return (d ? 'day ' + (d + 1) + ' ' : '') + String(h % 24).padStart(2, '0') + ':' + String(m).padStart(2, '0'); };

  const DEFAULT_NOTES = [
    'The conclusions and recommendations above will not prevent the development to proceed. The information will merely inform municipal infrastructure upgrades to accommodate this development.',
    'Where it appears that existing infrastructure does not have sufficient capacity to accommodate the development based on current information; additional information will be requested in order to finalise the conclusion and recommendation of the capacity analysis.',
    'Should further network investigations be recommended, this analysis will only be considered further upon submission of results from recommended investigations.',
    'This analysis response is valid for a period of 3 years from date of issue. Should the development be delayed, reapplication will be required.'
  ];

  const FIRE_TABLE = [
    { key: 'high', label: 'High risk: CBD and high-risk industrial', flow: 100, hydrant: 25, residual: 15, rest: 5, durationH: 6 },
    { key: 'mod1', label: 'Moderate risk 1: Industrial, business, high-rise flats ≥ four storeys', flow: 50, hydrant: 25, residual: 15, rest: 5, durationH: 4 },
    { key: 'mod2', label: 'Moderate risk 2: Cluster & low-income housing, flats ≤ three storeys', flow: 25, hydrant: 25, residual: 10, rest: 5, durationH: 2 },
    { key: 'low', label: 'Low risk: Single residential housing', flow: 15, hydrant: 15, residual: 10, rest: 5, durationH: 1 }
  ];

  function fireCategory(text) {
    const t = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const exact = FIRE_TABLE.find(f => f.label.toLowerCase() === t || f.key === t);
    if (exact) return exact;
    if (/moderate\s*(risk)?\s*(1|i)\b/.test(t)) return FIRE_TABLE[1];
    if (/moderate\s*(risk)?\s*(2|ii)\b/.test(t)) return FIRE_TABLE[2];
    if (/\bhigh\s*risk\b|\bcbd\b/.test(t)) return FIRE_TABLE[0];
    if (/\blow\s*risk\b|single residential/.test(t)) return FIRE_TABLE[3];
    if (/industrial|business|high-rise|four storeys/.test(t)) return FIRE_TABLE[1];
    if (/moderate|cluster|flats|low-income/.test(t)) return FIRE_TABLE[2];
    return FIRE_TABLE[3];
  }

  /** Storage assessment for a reservoir complex. */
  function storageCheck(cx, zoneAADDlps, devLps, settings, future) {
    if (!cx) return null;
    const p = (settings.reservoirs && settings.reservoirs[cx.name]) || {};
    const fluct = (future && p.fluctuationFuture !== undefined && p.fluctuationFuture !== null ? p.fluctuationFuture : p.fluctuation) ?? settings.defaultFluctuation ?? 10;
    const fire = (future && p.fireStorageKlFuture !== undefined && p.fireStorageKlFuture !== null ? p.fireStorageKlFuture : p.fireStorageKl) ?? 0;
    const req = p.requiredHours ?? settings.requiredHours ?? 48;
    const capKl = (cx.volumeMl || 0) * 1000;
    const avail = Math.max(0, capKl * (1 - fluct / 100) - fire);
    const dem = Math.max(1e-6, (zoneAADDlps + devLps) * 86.4);
    const hours = avail / dem * 24;
    return { complex: cx.name, tanks: cx.tankNames, volumeMl: cx.volumeMl, fluctuationPct: fluct, fireStorageKl: fire,
      availableKl: avail, zoneAADDlps, devLps, demandKld: dem, hours, requiredHours: req, ok: hours >= req };
  }

  // ------------------------------------------------------------------ horizons
  const HL = { sq: 'Status quo', backlog: 'Backlog', short: 'Short term', medium: 'Medium term', long: 'Long term' };
  const hl = (k) => HL[k] || 'Future';
  const lc = (k) => hl(k).toLowerCase();
  /** a horizon at the start of a sentence: "In the short term", "With the backlog works" */
  const inH = (k) => k === 'backlog' ? 'With the backlog works' : `In the ${lc(k)}`;
  /** the demand of a horizon: "the zone's short term demand", "the zone's current demand" (the backlog has today's demand) */
  const demandOf = (k) => k === 'backlog' ? 'current' : adj(k);
  /** a horizon before a noun: "the long-term model" */
  const adj = (k) => ({ sq: 'status quo', backlog: 'backlog', short: 'short-term', medium: 'medium-term', long: 'long-term' })[k] || lc(k);
  /** a document's name as it reads in a sentence: "the Bloemfontein Internal Water Masterplan (2023)" */
  const theName = (n) => !n ? 'the water masterplan' : /^the\b/i.test(n) ? n : 'the ' + n;
  const listJoin = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  /** a request's results per horizon: [[key, result]] in order (results from before the horizons kept "sq" and "fu") */
  function horizonsOf(res) {
    if (!res) return [];
    if (res.h) return (res.horizons || Object.keys(res.h)).filter(k => res.h[k]).map(k => [k, res.h[k]]);
    const pr = res.pressure || {}, st = res.storage || {}, con = res.connection || {};
    const out = [['sq', { supply: res.supply && res.supply.current, storage: st.current, pressure: { static: pr.sqStatic, min: pr.sqMin, tmin: pr.sqTmin, staticTWL: pr.sqStaticTWL },
      node: con.sq && con.sq.node, dist: con.sq && con.sq.dist, elev: con.sq && con.sq.elev, sources: res.sq && res.sq.sources, model: res.models && res.models.sq }]];
    if (con.fu) out.push(['long', { supply: res.supply && res.supply.future, storage: st.future, storageExisting: st.futureExisting, plannedTanks: st.plannedTanks,
      pressure: { static: pr.fuStatic, min: pr.fuMin, tmin: pr.fuTmin, staticTWL: pr.fuStaticTWL }, node: con.fu.node, dist: con.fu.dist, elev: con.fu.elev, sources: res.fu && res.fu.sources, model: res.models && res.models.fu }]);
    return out;
  }

  /**
   * Suggested response wording from the analysis results: the status quo, and each of the masterplan's horizons that was analysed.
   * res: analysis results object, req: request document.
   */
  function suggest(req, res, settings) {
    const s = settings || {};
    const out = {};
    const H = horizonsOf(res);
    const fi = res.fire || {};
    const S0 = H.length && H[0][0] === 'sq' ? H[0][1] : null;
    const fut = H.filter(([k]) => k !== 'sq');
    const F = fut.length ? fut[fut.length - 1] : null;
    const mid = fut.slice(0, -1);
    const cur = S0 && S0.supply ? S0.supply : '';
    const mp = theName(s.masterplanName);
    out.isRevision = /rev/i.test(req.requestNo || '') && !/rev\.?\s*0\b/i.test(req.requestNo || '') ? 'Yes' : 'No';
    out.zoningApplied = req.zoningAppliedLabel || req.zoningFuture || '';
    out.futureSDF = req.sdfZoning || req.zoningFuture || '';
    out.additionalInfo = req.description ? req.description.trim() : '';
    out.planningContext = (res.planText || []).join(' ');
    out.zoneCurrent = cur;
    for (const [k, x] of mid) out['zone_' + k] = x.supply || cur;
    out.zoneFuture = F ? (F[1].supply || cur) : cur;
    // storage: today, then what each horizon of the masterplan changes
    const sc = S0 && S0.storage;
    out.storageExisting = sc ? (sc.ok ? 'Sufficient' : 'Insufficient') : '';
    out.backupHours = sc ? f0(sc.hours) : '';
    const fst = F && F[1].storage;
    out.storagePlanned = fst ? (fst.ok ? 'Yes' : 'No') : (sc ? (sc.ok ? 'Yes' : 'No') : '');
    const parts = [];
    if (cur) parts.push(`This area is currently supplied from the ${cur} Reservoir.`);
    let prev = cur;
    for (const [k, x] of fut) if (x.supply && x.supply !== prev) { parts.push(`${k === 'backlog' ? `With the backlog works of ${mp}` : `In the ${adj(k)} network of ${mp}`}, the area is supplied from the ${x.supply} Reservoir.`); prev = x.supply; }
    if (sc) parts.push(sc.ok
      ? `The ${cur} Reservoir has sufficient storage capacity for the zone's current water demand, including this development (theoretical backup storage of ${f0(sc.hours)} hours of AADD).`
      : `The ${cur} Reservoir does not have sufficient storage capacity for the zone's current water demand (theoretical backup storage of ${f0(sc.hours)} hours of AADD against the required ${f0(sc.requiredHours)} hours).`);
    let noted = false;
    for (const [k, x] of fut) {
      const st = x.storage;
      if (!st) continue;
      const se = x.storageExisting, name = x.supply || st.complex;
      if (se && se !== st && !se.ok && st.ok && x.plannedTanks && x.plannedTanks.length) { parts.push(`${inH(k)}, the existing ${name} Reservoir does not have sufficient storage capacity for the zone's demand; the additional storage planned in ${mp} (${x.plannedTanks.join(', ')}) provides sufficient capacity (${f0(st.hours)} hours of AADD).`); noted = true; }
      else if (!st.ok) { parts.push(`${inH(k)}, the storage at the ${name} Reservoir is not sufficient for the zone's demand (${f0(st.hours)} hours of AADD against the required ${f0(st.requiredHours)} hours).`); noted = true; }
      else if ((sc && !sc.ok) || name !== cur) { parts.push(`${inH(k)}, the ${name} Reservoir has sufficient storage capacity for the zone's demand, including this development (${f0(st.hours)} hours of AADD).`); noted = true; }
    }
    if (!noted && fut.length && fut.every(([, x]) => x.storage && x.storage.ok)) parts.push(`The storage remains sufficient in the ${listJoin(fut.map(([k]) => adj(k)))} network${fut.length > 1 ? 's' : ''} of ${mp}.`);
    out.storageConclusion = parts.join(' ');
    // pressure
    const minReq = s.minPressure ?? 20, maxStat = s.maxStatic ?? 90, recStat = s.recStatic ?? 60;
    const p0 = (S0 && S0.pressure) || {};
    out.sqStatic = f0(p0.static); out.sqMin = f0(p0.min);
    for (const [k, x] of mid) { out[`p_${k}_static`] = f0(x.pressure && x.pressure.static); out[`p_${k}_min`] = f0(x.pressure && x.pressure.min); }
    out.fuStatic = F ? f0(F[1].pressure && F[1].pressure.static) : ''; out.fuMin = F ? f0(F[1].pressure && F[1].pressure.min) : '';
    const sqOk = Number.isFinite(p0.min) && p0.min >= minReq;
    out.pressureCapacity = sqOk ? 'Sufficient' : 'Insufficient';
    const pc = [];
    if (sqOk) pc.push('Based on the outcome of the theoretical hydraulic model, there is sufficient capacity in the network to supply the minimum operating pressure during peak times.');
    else pc.push(`Based on the outcome of the theoretical hydraulic model, the minimum operating pressure during peak times (${f0(p0.min)} m) is below the required ${minReq} m.`);
    const low = fut.filter(([, x]) => x.pressure && Number.isFinite(x.pressure.min) && x.pressure.min < minReq);
    for (const [k, x] of low) pc.push(`${inH(k)}, the predicted minimum pressure (${f0(x.pressure.min)} m) is below the required ${minReq} m; the network upgrades proposed in ${mp} should be implemented before the development connects.`);
    if (!sqOk && fut.length && !low.length) pc.push(`The ${listJoin(fut.map(([k]) => adj(k)))} network${fut.length > 1 ? 's' : ''} of ${mp} provide${fut.length > 1 ? '' : 's'} sufficient pressure (${fut.map(([, x]) => f0(x.pressure && x.pressure.min) + ' m').join(', ')}).`);
    const maxS = Math.max(0, ...H.map(([, x]) => x.pressure && Number.isFinite(x.pressure.static) ? x.pressure.static : 0));
    if (maxS > maxStat) pc.push(`The static pressure (${f0(maxS)} m) exceeds the absolute maximum of ${maxStat} m; pressure reduction is required for the development's internal reticulation.`);
    else if (maxS > recStat) pc.push(`Note that the static pressure (${f0(maxS)} m) exceeds the recommended maximum of ${recStat} m.`);
    out.pressureConclusion = pc.join(' ');
    // fire (status quo)
    out.fireMin = f0(fi.pmin);
    out.firePlanned = fi.ok === undefined ? '' : (fi.ok ? 'Yes' : 'No');
    out.fireConclusion = fi.ok === undefined ? '' : fi.ok
      ? 'Based on the outcome of the theoretical hydraulic model, there is sufficient capacity in the network to be able to supply the required fire flow and pressure in the vicinity of the development.'
      : `Based on the outcome of the theoretical hydraulic model, the network cannot supply the required fire flow of ${f0(fi.q)} ℓ/s at the required residual pressure of ${f0(fi.residual)} m in the vicinity of the development (simulated minimum ${f0(fi.pmin)} m${fi.available && Number.isFinite(fi.available.q) ? `; available fire flow at ${f0(fi.residual)} m residual is approximately ${f0(fi.available.q)} ℓ/s` : ''}).`;
    // recommendations
    const recDev = [];
    if (!sqOk || fi.ok === false) recDev.push('The developer must investigate network reinforcement and/or on-site measures (e.g. on-site storage and booster pumping) to obtain the required pressure and fire flow, and submit the results for review.');
    if (maxS > recStat) recDev.push(`The developer should make provision for pressure reduction on the internal plumbing where the static pressure exceeds ${recStat} m.`);
    out.recDeveloper = recDev.join(' ');
    const recM = [];
    if (sc && !sc.ok) recM.push(`It is recommended that the storage capacity shortfall of the ${cur} Reservoir zone be addressed as identified in ${mp}.`);
    const needStore = fut.find(([, x]) => x.storageExisting && x.storageExisting !== x.storage && !x.storageExisting.ok && x.supply);
    if (needStore) recM.push(`It is recommended that the additional storage planned at the ${needStore[1].supply} Reservoir be implemented as identified in ${mp}, to accommodate the zone's ${demandOf(needStore[0])} demand.`);
    else { const shortF = fut.find(([, x]) => x.storage && !x.storage.ok && x.supply); if (shortF) recM.push(`It is recommended that the planning for additional storage at the ${shortF[1].supply} Reservoir be further investigated by MMM to accommodate the zone's ${demandOf(shortF[0])} demand.`); }
    if (low.length) recM.push(`It is recommended that ${low[0][0] === 'backlog' ? `the backlog works of ${mp}` : `the network upgrades of ${mp} for the ${lc(low[0][0])}`} be implemented to maintain the minimum operating pressure.`);
    out.recMMM = recM.join(' ');
    out.addInfoRequested = 'No'; out.addInfoReceived = 'No'; out.reportStatus = 'Finalised';
    return out;
  }

  // ------------------------------------------------------------------ blocks
  /** Build a list of layout blocks for the full response. */
  function blocks(req, resp, res, settings, opts = {}) {
    const B = [];
    const r = resp || {};
    const reqNo = req.requestNo || '';
    const H = horizonsOf(res);
    const fut = H.filter(([k]) => k !== 'sq');
    const fk = res && res.futureKey ? res.futureKey : (fut.length ? fut[fut.length - 1][0] : null);
    const mid = fut.map(([k]) => k).filter(k => k !== fk);
    B.push({ t: 'title', text: 'WATER INFRASTRUCTURE CAPACITY ANALYSIS RESPONSE', org: settings.orgName || '' });
    B.push({ t: 'sec', text: '1) Application details', right: ['Request No:', reqNo] });
    B.push({ t: 'rows', rows: [
      ['Is this a revision to a previous request based on additional information received?', r.isRevision],
      ['Zoning Applied for:', r.zoningApplied],
      ['Future SDF Zoning:', r.futureSDF]] });
    B.push({ t: 'box', label: 'Additional information:', text: r.additionalInfo });
    if (r.planningContext) B.push({ t: 'box', label: 'Planning context (SDF and masterplan):', text: r.planningContext });
    B.push({ t: 'sec', text: '2) Bulk Reservoir Supply Zone' });
    B.push({ t: 'rows', rows: [['Current:', r.zoneCurrent], ...mid.map(k => [hl(k) + ':', r['zone_' + k]]), [(fk ? hl(fk) : 'Future') + ':', r.zoneFuture]], narrowLabel: true });
    B.push({ t: 'sec', text: '3) Storage Capacity' });
    B.push({ t: 'rows', rows: [
      ['Existing Storage Capacity:', r.storageExisting],
      ['Existing Reservoir Theoretical Backup Storage Time:', r.backupHours, 'hours'],
      ['Does planned infrastructure accommodate this development?', r.storagePlanned]] });
    B.push({ t: 'box', label: 'Conclusion:', text: r.storageConclusion });
    B.push({ t: 'sec', text: '4) Operating Pressure' });
    B.push({ t: 'rows', rows: [['Distribution Network Capacity:', r.pressureCapacity]] });
    B.push({ t: 'prow', label: 'Status Quo Theoretical Operating Pressure at Ground Elevation Level:', values: [['Static', r.sqStatic, 'm'], ['Minimum', r.sqMin, 'm']] });
    for (const k of mid) B.push({ t: 'prow', label: `${hl(k)} Predicted Operating Pressure at Ground Elevation Level:`, values: [['Static', r[`p_${k}_static`], 'm'], ['Minimum', r[`p_${k}_min`], 'm']] });
    B.push({ t: 'prow', label: `${fk ? hl(fk) : 'Future'} Predicted Operating Pressure at Ground Elevation Level:`, values: [['Static', r.fuStatic, 'm'], ['Minimum', r.fuMin, 'm']] });
    B.push({ t: 'box', label: 'Conclusion:', text: r.pressureConclusion });
    B.push({ t: 'sec', text: '5) Fire Flow Pressure' });
    B.push({ t: 'prow', label: 'Current Fire Flow Pressure:', values: [['Minimum:', r.fireMin, 'm']] });
    B.push({ t: 'rows', rows: [['Does planned infrastructure accommodate this development?', r.firePlanned]] });
    B.push({ t: 'box', label: 'Conclusion:', text: r.fireConclusion });
    B.push({ t: 'sec', text: '6) Recommendation' });
    B.push({ t: 'box', label: 'For the developer:', text: r.recDeveloper, minH: 2 });
    B.push({ t: 'box', label: 'For MMM:', text: r.recMMM, minH: 2 });
    if (opts.sewer) {
      const sw = r.sewer || {};
      B.push({ t: 'pagebreak' });
      B.push({ t: 'title', text: 'SEWER INFRASTRUCTURE CAPACITY ANALYSIS RESPONSE', org: settings.orgName || '' });
      B.push({ t: 'sec', text: '', right: ['Request No:', reqNo] });
      B.push({ t: 'sec', text: '1) Waste Water Treatment Works (WWTW)' });
      B.push({ t: 'rows', rows: [['Catchment Area', sw.catchment], ['Theoretical Status Quo Capacity:', sw.wwtwSQ], ['Future Predicted Capacity:', sw.wwtwFuture]] });
      B.push({ t: 'sec', text: '2) Sewer Network Capacity' });
      B.push({ t: 'rows', rows: [['Existing Infrastructure Available for the Development:', sw.available], ['Does the preliminary Sewer Masterplan accommodate planning in this area?', sw.masterplan], ['Theoretical Status Quo Capacity:', sw.netSQ], ['Future Predicted Capacity:', sw.netFuture]] });
      B.push({ t: 'box', label: 'Conclusion:', text: sw.conclusion });
      if (opts.sewerImage) B.push({ t: 'img', key: 'sewer', w: 174, h: 104, caption: 'Downstream sewer network: green has sufficient capacity, amber is near capacity and red has insufficient capacity for the peak wet weather flow with the development; the red pin is the development.' });
      B.push({ t: 'sec', text: '3) Recommendation' });
      B.push({ t: 'box', label: '', text: sw.recommendation });
    }
    B.push({ t: 'sec', text: (opts.sewer ? '4' : '7') + ') Report Status' });
    B.push({ t: 'rows', rows: [['Additional Information Requested:', r.addInfoRequested], ['Additional Information Received:', r.addInfoReceived], ['Report Status:', r.reportStatus]] });
    B.push({ t: 'sign', name: settings.signatory || '', title: settings.signatoryTitle || '', date: r.issueDate || '' });
    B.push({ t: 'notes', items: (settings.notes && settings.notes.length ? settings.notes : DEFAULT_NOTES) });
    B.push({ t: 'footerbox', label: 'Request No (Admin):', value: reqNo });
    if (opts.annex !== false && res && res.runAt) annexBlocks(B, req, res, settings);
    return B;
  }

  function annexBlocks(B, req, res, settings) {
    const w = req.water || {};
    const con = res.connection || {};
    const H = horizonsOf(res);
    const mp = theName(settings.masterplanName);
    B.push({ t: 'pagebreak' });
    B.push({ t: 'title', text: 'ANNEX A – DETAILED WATER CAPACITY ANALYSIS', org: '' });
    B.push({ t: 'p', text: `Request ${req.requestNo || ''}: ${[req.devName, req.erf, req.address].filter(Boolean).join(', ')}. Analysis run ${new Date(res.runAt).toLocaleString('en-ZA')} on the ${listJoin(H.map(([k]) => lc(k)))} model${H.length > 1 ? 's' : ''}.`, small: true });
    B.push({ t: 'h', text: 'A1. Development demand' });
    B.push({ t: 'table', widths: [70, 50, 54], head: ['Item', 'Value', 'Basis'], rows: [
      ['Annual average daily demand (AADD)', `${f1(res.devKld)} kℓ/day (${f2(res.devLps)} ℓ/s)`, `${w.units || '–'} × ${w.aaddPerUnit || '–'} ${w.aaddUnit || ''}`],
      ['Peak demand (request)', `${w.peakLps || '–'} ℓ/s`, `Peak factor ${w.peakFactor || '–'}`],
      ['Demand applied in the models', `${f2(res.devLps)} ℓ/s AADD`, 'Follows the model\'s 24-hour demand pattern' + (res.patternNote ? ` (${res.patternNote})` : '')],
      ['Fire risk category (proposed)', res.fire && res.fire.category ? res.fire.category : '–', `${res.fire ? f0(res.fire.q) : '–'} ℓ/s at ≥ ${res.fire ? f0(res.fire.residual) : '–'} m residual`]
    ] });
    B.push({ t: 'h', text: 'A2. Location and connection point' });
    B.push({ t: 'table', widths: [70, 104], rows: [
      ['Development location', req.location && Number.isFinite(req.location.lat) && Number.isFinite(req.location.lon) ? `${Number(req.location.lat).toFixed(5)}°, ${Number(req.location.lon).toFixed(5)}°` : '–'],
      ...H.map(([k, x]) => [`Model connection node (${lc(k)})`, x.node ? `${x.node}, ${f0(x.dist)} m from the site${Number.isFinite(x.elev) ? `, model elevation ${f1(x.elev)} m` : ''}` : '–']),
      ['Ground elevation used for pressures', `${f1(con.ground)} m` + (con.groundSource ? ` (${con.groundSource})` : '')]
    ] });
    if (res.images && res.images.map) B.push({ t: 'img', key: 'map', w: 174, h: 104, caption: 'Network around the development (status quo model). Red pin: development; ring: connection node.' });
    const pipes = (res.h && res.h.sq && res.h.sq.pipes) || (res.sq && res.sq.pipes) || [];
    if (pipes.length) {
      B.push({ t: 'table', widths: [26, 24, 22, 26, 36, 40], head: ['Pipe / link', 'Diameter (mm)', 'Length (m)', 'Distance (m)', 'Max. velocity (m/s)', 'Material / MP item'],
        rows: pipes.slice(0, 12).map(p => [p.id, f0(p.d), f0(p.len), f0(p.dist), f2(p.vmax), [p.material, p.mp].filter(Boolean).join(' / ') || '–']), size: 8 });
    }
    if ((res.planText && res.planText.length) || res.plan) {
      B.push({ t: 'h', text: 'A3. Planning context' });
      const items = [...(res.planText || []), ...(res.growthText || [])];
      if (items.length) B.push({ t: 'list', items });
      const pl = res.plan || {};
      const prow = [];
      if (pl.area) prow.push(['SDF development area', `${pl.area.item}${pl.area.suburb ? ` (${pl.area.suburb})` : ''}`, `${pl.area.horizon === 'backlog' ? 'Backlog' : hl(pl.area.horizon)}${Number.isFinite(pl.area.demandKld) ? `, ${f1(pl.area.demandKld)} kℓ/day in ${mp}` : ''}`]);
      for (const a of (pl.suburbAreas || []).filter(a => !pl.area || a.item !== pl.area.item).slice(0, 5)) prow.push([`Masterplan area in ${pl.suburb}`, a.item, `${a.horizon === 'backlog' ? 'Backlog' : hl(a.horizon)}, ${f1(a.demandKld)} kℓ/day`]);
      if (pl.approvedInSuburb) prow.push([`Approved requests in ${pl.approvedInSuburb.suburb} (masterplan)`, pl.approvedInSuburb.count === null ? '–' : String(pl.approvedInSuburb.count), `${f1(pl.approvedInSuburb.kld)} kℓ/day`]);
      for (const rv of (pl.reservoirs || []).slice(0, 5)) prow.push(['Planned reservoir', rv.name, `${f1(rv.sizeMl)} Mℓ, required by ${rv.year}${rv.horizon ? ` (${lc(rv.horizon)})` : ''}`]);
      const g = res.growth;
      if (g && g.now && g.h && Number.isFinite(g.now.aadd) && Number.isFinite(g.h.long.aadd)) prow.push([`Demand model (${g.title})`, g.sp + (g.sa ? `, small area ${g.sa}` : ''), `${f0(g.now.aadd)} kℓ/day in ${g.now.y} to ${f0(g.h.long.aadd)} kℓ/day by ${g.h.long.y} (probable AADD)`]);
      if (prow.length) B.push({ t: 'table', widths: [60, 44, 70], size: 8, head: ['Plan', 'Item', 'Horizon and demand'], rows: prow });
    }
    B.push({ t: 'h', text: 'A4. Supply zone and storage' });
    const src = (s) => (s || []).map(([n, f]) => `${n} ${Math.round(f * 100)}%`).join(', ') || '–';
    B.push({ t: 'p', text: `Water reaching the connection node was traced back to the reservoir it last left, hour by hour over the simulation (demand-weighted). ${H.map(([k, x]) => `${hl(k)}: ${src(x.sources)}.`).join(' ')}` });
    const srow = (lab, s) => s ? [lab, s.complex, f1(s.volumeMl), `${f0(s.fluctuationPct)}%`, f0(s.fireStorageKl), f1(s.zoneAADDlps * 86.4 / 1000), f1(s.devLps * 86.4), f0(s.hours), `${f0(s.requiredHours)} h`, s.ok ? 'Sufficient' : 'Insufficient'] : [lab, '–', '', '', '', '', '', '', '', ''];
    const srows = [];
    for (const [k, x] of H) {
      if (x.storageExisting && x.storageExisting !== x.storage) { srows.push(srow(`${hl(k)}, existing storage only`, x.storageExisting)); srows.push(srow(`${hl(k)}, with planned storage`, x.storage)); }
      else srows.push(srow(hl(k), x.storage));
      if (k === 'sq' && x.storage && x.storage.alt && Math.abs(x.storage.alt.hours - x.storage.hours) > 0.1 * Math.max(1, x.storage.hours)) srows.push(srow((res.storage && res.storage.method === 'trace') ? 'Status quo, model zone only' : 'Status quo, all water drawn (traced)', x.storage.alt));
    }
    B.push({ t: 'table', widths: [30, 21, 15, 14, 13, 16, 14, 13, 14, 19], size: 8, head: ['Horizon', 'Reservoir complex', 'Capacity Mℓ', 'Op. fluct.', 'Fire kℓ', 'Zone AADD Mℓ/d', 'Dev. kℓ/d', 'Backup h', 'Required', 'Result'], rows: srows });
    const first = H.find(([, x]) => x.storage);
    const basis = first ? first[1].storage.basis : '';
    B.push({ t: 'p', small: true, text: `Backup storage time = (capacity × (1 − operational fluctuation) − fire storage) ÷ (zone AADD + development AADD) × 24 h. Zone AADD: ${basis || 'zone demand'}. Operational fluctuation and fire storage per reservoir as set in the workbench (from the masterplan where available). Required backup time per settings (CSIR 2019: 1 × AADD gravity-fed, 2 × AADD pump-fed, plus fire and operational storage).` });
    B.push({ t: 'h', text: 'A5. Operating pressures' });
    B.push({ t: 'table', widths: [44, 26, 26, 26, 26, 26], size: 8.5, head: ['Horizon', 'Static (max.) m', 'Static, zero demand m', 'Minimum m', 'Time of minimum', 'Criterion'],
      rows: H.map(([k, x]) => { const p = x.pressure || {}; return [`${hl(k)} + development`, f1(p.static), f1(p.staticTWL), f1(p.min), hhmm(p.tmin), `≥ ${settings.minPressure ?? 20} m`]; }) });
    B.push({ t: 'p', small: true, text: 'Pressures are at ground elevation of the development. Static = highest pressure during the simulation (night-time, reservoirs near top water level); static, zero demand = all demands off with reservoirs at top water level (PRV settings and pump shut-off heads apply). Minimum = lowest pressure during the simulation including the peak-week demand pattern.' });
    const multi = H.find(([, x]) => x.seriesDays > 1);
    if (res.images && res.images.chart) B.push({ t: 'img', key: 'chart', w: 174, h: 70, caption: `Pressure at the connection node over 24 hours with the development on each horizon's model, and with the fire flow on the status quo model${multi ? ` (${lc(multi[0])}: day ${multi[1].seriesDay} of ${multi[1].seriesDays}, the day with the lowest pressure)` : ''}.` });
    const fi = res.fire || {};
    B.push({ t: 'h', text: 'A6. Fire flow' });
    if (!res.fire) B.push({ t: 'p', text: 'No fire flow test was run for this request (fire flow set to 0 ℓ/s).' });
    else B.push({ t: 'table', widths: [80, 94], rows: [
      ['Fire risk category / required fire flow', `${fi.category || '–'}: ${f0(fi.q)} ℓ/s at ≥ ${f0(fi.residual)} m residual`],
      ['Fire flow applied', `${f0(fi.q)} ℓ/s at the connection node from ${hhmm(fi.start * 3600)} to ${hhmm(fi.end * 3600)} (peak demand period)`],
      ['Minimum pressure at the fire node during the fire', `${f1(fi.pmin)} m (${hhmm(fi.tmin)}), ${fi.ok ? 'meets' : 'does not meet'} the ${f0(fi.residual)} m criterion`],
      ['Lowest pressure at surrounding nodes during the fire', Number.isFinite(fi.restMin) ? `${f1(fi.restMin)} m at node ${fi.restNode} (criterion ≥ ${f0(fi.rest)} m)` : '–'],
      ['Available fire flow at the node (peak hour)', fi.available && Number.isFinite(fi.available.q) ? `≈ ${f0(fi.available.q)} ℓ/s at ${f0(fi.residual)} m residual (steady state at ${String(fi.available.hour).padStart(2, '0')}:00)` : '–']
    ] });
    const mpAll = [...(res.mpItems || []).map(m => Object.assign({ why: 'Near the site' }, m)), ...(res.mpZone || []).map(m => Object.assign({ why: 'Supply zone' }, m))];
    if (mpAll.length) {
      B.push({ t: 'h', text: 'A7. Masterplan items' });
      B.push({ t: 'p', small: true, text: `Items recorded in the planning models (${mp}): those within 2 km of the development and those for the reservoir zones that supply it.` });
      B.push({ t: 'table', widths: [13, 18, 64, 18, 20, 22, 19], size: 8, head: ['Item', 'Phase', 'Description', 'Pipe length (m)', 'Main diameters (mm)', 'Estimated cost', 'Distance'],
        rows: mpAll.slice(0, 16).map(m => [m.item, m.phases && m.phases.length ? m.phases.join(', ') : m.horizon ? `${hl(m.horizon)} model` : '–', (m.descr || '–') + (m.tanks && m.tanks.length ? ` [${m.tanks.join(', ')}]` : ''), m.length ? f0(m.length) : '–', (m.diameters || []).slice(0, 3).map(d => f0(d.d)).join(', ') || '–', m.cost || '–', Number.isFinite(m.dist) ? (m.dist < 1000 ? f0(m.dist) + ' m' : f1(m.dist / 1000) + ' km') : '–']) });
    }
    if (res.site && res.site.length) {
      B.push({ t: 'h', text: 'A8. Site context from map layers' });
      B.push({ t: 'table', widths: [44, 22, 108], size: 8, head: ['Layer', 'Relation', 'Attributes'],
        rows: res.site.slice(0, 12).map(c => [c.layer, c.where || (c.kind === 'polygon' ? 'Site inside' : `${f0(c.dist)} m away`), (c.kind === 'dots' ? `${Number(c.count || 0).toLocaleString('en-ZA')} points; ` : '') + (c.attrs.map(([f, v]) => `${f}: ${v}`).join('; ') || '–')]) });
    }
    if (res.refs && res.refs.length) {
      B.push({ t: 'h', text: 'A9. References in masterplans and reports' });
      B.push({ t: 'table', widths: [50, 124], size: 8, head: ['Source', 'Passage'],
        rows: res.refs.slice(0, 5).map(r => [[r.doc, r.heading, r.page ? 'p. ' + r.page : ''].filter(Boolean).join(', '), (r.tableHead ? `[${r.tableHead.slice(0, 160)}] ` : '') + r.text.slice(0, 520)]) });
    }
    B.push({ t: 'h', text: 'A10. Models, method and checks' });
    const mrow = (lab, m) => !m ? [lab, '–', '–'] : m.derived
      ? [lab, `Derived from the ${adj(m.derived.from)} model${m.file ? ` (${m.file})` : ''}: the works, reservoirs and demand of later horizons taken out`, `not applicable (see the ${adj(m.derived.from)} model)`]
      : [lab, `${m.jobName || m.label}${m.file ? ` (${m.file})` : ''}`, m.validation && m.validation.head && Number.isFinite(m.validation.head.median) ? `median ${f2(m.validation.head.median)} m, 99% within ${f2(m.validation.head.p99)} m` : '–'];
    B.push({ t: 'table', widths: [30, 84, 60], size: 8, head: ['Horizon', 'Model', 'Check against the results stored in the model file'], rows: H.map(([k, x]) => mrow(hl(k), x.model)) });
    B.push({ t: 'p', small: true, text: 'Hydraulic engine: EPANET 2.3 (open source), run on the converted models with their demand patterns, reservoir levels, pump curves, PRV and FCV settings, control rules and time controls. Extended period simulation over the model duration; pressures sampled every 6 minutes.' });
    if (res.checks && res.checks.length) B.push({ t: 'list', items: res.checks });
  }

  // ------------------------------------------------------------------ HTML
  const CSS = `
  .rp{font-family:Arial,Helvetica,sans-serif;color:#111;background:#fff;font-size:12.5px;line-height:1.35}
  .rp .pg{max-width:780px;margin:0 auto 28px;padding:28px 34px;background:#fff;border:1px solid #d9dedd;box-shadow:0 1px 3px rgba(0,0,0,.06)}
  .rp h1{font-size:15px;margin:0 0 14px;font-weight:700;letter-spacing:.2px;display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
  .rp h1 .org{font-size:11px;font-weight:600;color:#555;text-align:right}
  .rp .sec{display:flex;justify-content:space-between;align-items:center;margin:14px 0 4px;font-weight:700;gap:10px}
  .rp .sec .rq{display:flex;gap:6px;align-items:center;font-weight:400}
  .rp table{border-collapse:collapse;width:100%}
  .rp .rows{table-layout:fixed}
  .rp .rows td{padding:2px 6px;vertical-align:middle}
  .rp .rows td.v{border:1px solid #333}
  .rp .rows td.u{border:1px solid #333}
  .rp .rows tr+tr td.v,.rp .rows tr+tr td.u{border-top:0}
  .rp .box{border:1px solid #333;padding:4px 6px;margin:0 0 2px;min-height:34px;white-space:pre-wrap}
  .rp .box b{font-weight:700}
  .rp .prow td{padding:2px 6px}
  .rp .prow td.k{border:1px solid #333;width:70px;text-align:right}
  .rp .prow td.v{border:1px solid #333;width:70px}
  .rp .prow td.u{border:1px solid #333;width:36px}
  .rp .sign{margin-top:18px;display:flex;justify-content:space-between;gap:20px;align-items:flex-end}
  .rp .sign div{border-top:1px solid #333;padding-top:4px;min-width:220px}
  .rp .notes{font-size:9.5px;font-style:italic;margin-top:12px;color:#222}
  .rp .notes p{margin:1px 0}
  .rp .fb{display:flex;justify-content:flex-end;gap:8px;margin-top:20px;align-items:center}
  .rp .fb span.v{border:1px solid #333;padding:2px 10px;min-width:140px;text-align:right}
  .rp h2{font-size:13px;margin:16px 0 6px}
  .rp .t{width:100%;border-collapse:collapse;margin:4px 0 8px;font-size:11.5px}
  .rp .t th,.rp .t td{border:1px solid #9aa;padding:3px 5px;text-align:left;vertical-align:top}
  .rp .t th{background:#eef2f1;font-weight:700}
  .rp .small{font-size:10.5px;color:#333}
  .rp figure{margin:6px 0 10px}
  .rp figure img{width:100%;border:1px solid #ccd}
  .rp figcaption{font-size:10px;color:#444}
  .rp ul{margin:4px 0 8px 18px;padding:0}
  .rp .sec-empty{height:0}
  `;

  function toHTML(B, images, opts = {}) {
    const img = (k) => images && images[k] ? images[k] : null;
    let html = `<div class="rp"><div class="pg">`;
    for (const b of B) {
      switch (b.t) {
        case 'title': html += `<h1><span>${esc(b.text)}</span>${b.org ? `<span class="org">${esc(b.org)}</span>` : ''}</h1>`; break;
        case 'sec': html += `<div class="sec"><span>${esc(b.text)}</span>${b.right ? `<span class="rq">${esc(b.right[0])} <span style="border:1px solid #333;padding:1px 8px;min-width:150px;display:inline-block">${esc(b.right[1])}</span></span>` : ''}</div>`; break;
        case 'rows':
          html += `<table class="rows"><colgroup><col><col style="width:190px"><col style="width:52px"></colgroup>${b.rows.map(r => `<tr><td${b.narrowLabel ? ' style="text-align:right"' : ''}>${esc(r[0])}</td><td class="v"${r[2] ? '' : ' colspan="2"'}>${esc(r[1])}</td>${r[2] ? `<td class="u">${esc(r[2])}</td>` : ''}</tr>`).join('')}</table>`; break;
        case 'prow':
          html += `<table class="prow">${b.values.map((v, i) => `<tr>${i === 0 ? `<td rowspan="${b.values.length}">${esc(b.label)}</td>` : ''}<td class="k">${esc(v[0])}</td><td class="v">${esc(v[1])}</td><td class="u">${esc(v[2])}</td></tr>`).join('')}</table>`; break;
        case 'box': html += `<div class="box">${b.label ? `<b>${esc(b.label)}</b> ` : ''}${esc(b.text)}</div>`; break;
        case 'sign': html += `<div class="sign"><div>${b.name ? esc(b.name) + (b.title ? ` (${esc(b.title)})` : '') : '<span style="color:#777">Name and signature</span>'}</div><div>Date: ${esc(b.date)}</div></div>`; break;
        case 'notes': html += `<div class="notes"><p>Notes:</p>${b.items.map((n, i) => `<p>${i + 1}.) ${esc(n)}</p>`).join('')}</div>`; break;
        case 'footerbox': html += `<div class="fb"><span>${esc(b.label)}</span><span class="v">${esc(b.value)}</span></div>`; break;
        case 'pagebreak': html += `</div><div class="pg">`; break;
        case 'h': html += `<h2>${esc(b.text)}</h2>`; break;
        case 'p': html += `<p class="${b.small ? 'small' : ''}">${esc(b.text)}</p>`; break;
        case 'list': html += `<ul>${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`; break;
        case 'table':
          html += `<table class="t">${b.head ? `<tr>${b.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>` : ''}${b.rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`; break;
        case 'img': { const src = img(b.key); if (src) html += `<figure><img alt="${esc(b.caption)}" src="${src}"><figcaption>${esc(b.caption)}</figcaption></figure>`; break; }
      }
    }
    html += `</div></div>`;
    return html;
  }

  function htmlDocument(B, images, title) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{margin:0;background:#eef1f0;padding:20px 12px}${CSS}@media print{body{background:#fff;padding:0}.rp .pg{border:0;box-shadow:none;page-break-after:always;max-width:none}}</style></head><body>${toHTML(B, images)}</body></html>`;
  }

  // ------------------------------------------------------------------ DOCX
  function toDocx(B, images, meta = {}) {
    const d = new Docx.Doc({ font: 'Arial', size: 9.5, footer: meta.footer || '', header: meta.header || '' });
    d.title = meta.title || 'Capacity analysis response';
    d.author = meta.author || '';
    const W = d.textWidth;          // ~174 mm
    const box = { borders: true };
    for (const b of B) {
      switch (b.t) {
        case 'title':
          d.table([[{ text: b.text, bold: true, size: 13, noBorder: true }, { text: b.org || '', size: 8, align: 'right', noBorder: true, color: '555555' }]], { widths: [W - 50, 50], borders: false, after: 6 });
          break;
        case 'sec':
          if (b.right) d.table([[{ text: b.text, bold: true, noBorder: true }, { text: b.right[0], align: 'right', noBorder: true }, { text: b.right[1] }]], { widths: [W - 98, 38, 60], borders: false, after: 2 });
          else if (b.text) d.p(b.text, { bold: true, before: 8, after: 2, keepNext: true });
          break;
        case 'rows': {
          const hasUnit = b.rows.some(r => r[2]);
          const rows = b.rows.map(r => r[2]
            ? [{ text: r[0], noBorder: true, align: b.narrowLabel ? 'right' : 'left' }, { text: r[1] }, { text: r[2] }]
            : [{ text: r[0], noBorder: true, align: b.narrowLabel ? 'right' : 'left' }, { text: r[1], span: 2 }]);
          d.table(rows.map(r => r.length === 2 && !hasUnit ? [r[0], Object.assign({}, r[1], { span: 1 })] : r), { widths: hasUnit ? [W - 74, 52, 22] : [W - 74, 74], borders: false, after: 2 });
          break;
        }
        case 'prow': {
          const rows = b.values.map((v, i) => [
            i === 0 ? { text: b.label, noBorder: true, vmerge: b.values.length > 1 ? 'restart' : undefined } : { text: '', noBorder: true, vmerge: 'continue' },
            { text: v[0], align: 'right' }, { text: v[1] }, { text: v[2] }]);
          d.table(rows, { widths: [W - 74, 26, 30, 18], borders: false, after: 2 });
          break;
        }
        case 'box':
          d.table([[{ runs: [[b.label ? b.label + ' ' : '', { bold: true }], [b.text || '', {}]] }]], { widths: [W], after: 2 });
          break;
        case 'sign':
          d.p('', { after: 14 });
          d.table([[{ text: b.name ? b.name + (b.title ? ` (${b.title})` : '') : 'Name and signature', topBorder: true, color: b.name ? undefined : '777777' }, { text: '', noBorder: true }, { text: 'Date: ' + (b.date || ''), topBorder: true }]], { widths: [80, 20, W - 100], borders: false, after: 4 });
          break;
        case 'notes':
          d.p('Notes:', { italic: true, size: 7.5, after: 0 });
          b.items.forEach((n, i) => d.p(`${i + 1}.) ${n}`, { italic: true, size: 7.5, after: 0 }));
          break;
        case 'footerbox':
          d.p('', { after: 6 });
          d.table([[{ text: '', noBorder: true }, { text: b.label, align: 'right', noBorder: true }, { text: b.value, align: 'right' }]], { widths: [W - 98, 38, 60], borders: false });
          break;
        case 'pagebreak': d.pageBreak(); break;
        case 'h': d.h(b.text, 2); break;
        case 'p': d.p(b.text, { size: b.small ? 8 : 9.5, color: b.small ? '333333' : undefined }); break;
        case 'list': b.items.forEach(it => d.p('• ' + it, { size: 8.5, indent: 3, after: 1 })); break;
        case 'table': {
          const widths = b.widths ? b.widths.map(x => x * W / b.widths.reduce((a, c) => a + c, 0)) : null;
          const rows = [];
          if (b.head) rows.push(b.head.map(h => ({ text: h, bold: true, fill: 'E8EEEC', size: b.size || 8.5 })));
          for (const r of b.rows) rows.push(r.map(c => ({ text: c, size: b.size || 8.5 })));
          d.table(rows, { widths, header: !!b.head, borderColor: '8899AA' });
          break;
        }
        case 'img': {
          const png = images && images[b.key + 'Png'];
          if (png) { d.image(png, b.w, b.h); d.p(b.caption, { size: 7.5, italic: true, align: 'center', color: '444444' }); }
          break;
        }
      }
    }
    return d.build();
  }

  // ------------------------------------------------------------------ chart
  /** Draw pressure time-series on a 2D canvas context. series: [{label, color, pts:[[t,p]], dash}] */
  /** '#rrggbb' -> 'rgba(r,g,b,a)' (other colour strings are returned unchanged) */
  function rgba(c, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim());
    if (!m) return c;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  /**
   * Pressure-time chart. series: [{label, color, pts: [[t s, p m]], dash, area}]
   * o: { theme: {bg, fg, muted, grid}, hlines: [{v, label, color}], bands: [{from, to, color, label}],
   *      vbands: [{t0, t1, color, label}] }
   */
  function drawChart(ctx, w, h, series, o = {}) {
    const th = o.theme || {};
    const fg = th.fg || '#16252b', muted = th.muted || '#5b6c78', grid = th.grid || '#e3e8e7';
    ctx.fillStyle = th.bg || '#ffffff'; ctx.fillRect(0, 0, w, h);
    const sans = '600 12px Barlow, "Segoe UI", Arial, sans-serif';
    // the legend first: it may need two lines on a narrow chart
    ctx.font = sans;
    const legend = [];
    { let lx = 46, ly = 14; for (const s of series) { const wl = 40 + ctx.measureText(s.label).width; if (lx > 46 && lx + wl - 16 > w - 8) { lx = 46; ly += 18; } legend.push([s, lx, ly]); lx += wl; } }
    const padL = 46, padR = 14, padT = 20 + (legend.length ? legend[legend.length - 1][2] : 14), padB = 30;
    let tmax = 0, pmin = Infinity, pmax = -Infinity;
    for (const s of series) for (const [t, p] of s.pts) { if (t > tmax) tmax = t; if (p < pmin) pmin = p; if (p > pmax) pmax = p; }
    if (!Number.isFinite(pmin)) return;
    const lines = (o.hlines || []).map(x => x.v);
    pmin = Math.min(pmin, ...lines, 0); pmax = Math.max(pmax, ...lines);
    const step = pmax - pmin > 120 ? 20 : pmax - pmin > 50 ? 10 : 5;
    pmin = Math.floor(pmin / step) * step; pmax = Math.ceil(pmax / step) * step + (pmax % step === 0 ? step : 0);
    const x0 = padL, x1 = w - padR, y0 = padT, y1 = h - padB;
    const X = (t) => x0 + (x1 - x0) * t / Math.max(1, tmax);
    const Y = (p) => y0 + (y1 - y0) * (1 - (p - pmin) / Math.max(1, pmax - pmin));
    const mono = '500 11px Barlow, "Segoe UI", Arial, sans-serif';
    // design band(s) and time windows behind everything
    for (const b of o.bands || []) {
      const top = Y(Math.min(b.to, pmax)), bot = Y(Math.max(b.from, pmin));
      if (bot <= top) continue;
      ctx.fillStyle = b.color; ctx.fillRect(x0, top, x1 - x0, bot - top);
      if (b.label) { ctx.font = sans; ctx.fillStyle = b.textColor || muted; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(b.label, x0 + 6, bot - 4); }
    }
    for (const b of o.vbands || []) {
      if (!(b.t1 > b.t0) || b.t0 >= tmax) continue;
      const a = X(b.t0), c = X(Math.min(b.t1, tmax));
      ctx.fillStyle = b.color; ctx.fillRect(a, y0, c - a, y1 - y0);
      if (b.label) { ctx.font = sans; ctx.fillStyle = b.textColor || muted; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(b.label, (a + c) / 2, y1 - 4); }
    }
    // grid and axes
    ctx.lineWidth = 1; ctx.font = mono; ctx.textBaseline = 'middle';
    for (let p = pmin; p <= pmax + 1e-9; p += step) {
      const y = Math.round(Y(p)) + 0.5;
      ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
      ctx.fillStyle = muted; ctx.textAlign = 'right'; ctx.fillText(String(p), x0 - 7, y);
    }
    const hrs = tmax / 3600;
    const minPx = hrs > 30 ? 46 : 42;
    const tstep = [3, 6, 12, 24, 48].find(st => (hrs > 72 ? st >= 24 : hrs > 30 ? st >= 6 : true) && (x1 - x0) * st / Math.max(1, hrs) >= minPx) || 48;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let hr = 0; hr <= hrs + 1e-9; hr += tstep) {
      const x = Math.round(X(hr * 3600)) + 0.5;
      ctx.strokeStyle = grid; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke();
      ctx.fillStyle = muted; ctx.fillText(hrs > 30 ? (hr % 24 === 0 ? 'day ' + (hr / 24 + 1) : String(hr % 24).padStart(2, '0') + 'h') : String(hr).padStart(2, '0') + ':00', x, y1 + 7);
    }
    ctx.strokeStyle = muted; ctx.beginPath(); ctx.moveTo(x0 + 0.5, y0); ctx.lineTo(x0 + 0.5, y1 + 0.5); ctx.lineTo(x1, y1 + 0.5); ctx.stroke();
    ctx.save(); ctx.translate(12, (y0 + y1) / 2); ctx.rotate(-Math.PI / 2); ctx.font = sans; ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Pressure (m)', 0, 0); ctx.restore();
    // limit lines
    for (const hl of (o.hlines || [])) {
      const y = Y(hl.v);
      ctx.strokeStyle = hl.color || '#c00'; ctx.lineWidth = 1.4; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
      ctx.font = sans; ctx.fillStyle = hl.color || '#c00'; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(hl.label, x1 - 6, y - 3);
    }
    // filled area under series that ask for it, then the lines
    for (const s of series) {
      if (!s.area || !s.pts.length) continue;
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, rgba(s.color, 0.16)); g.addColorStop(1, rgba(s.color, 0));
      ctx.beginPath();
      s.pts.forEach(([t, p], k) => { if (k) ctx.lineTo(X(t), Y(p)); else ctx.moveTo(X(t), Y(p)); });
      ctx.lineTo(X(s.pts[s.pts.length - 1][0]), y1); ctx.lineTo(X(s.pts[0][0]), y1); ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
    }
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const s of series) {
      ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2.2; ctx.setLineDash(s.dash || []);
      ctx.beginPath();
      s.pts.forEach(([t, p], k) => { if (k) ctx.lineTo(X(t), Y(p)); else ctx.moveTo(X(t), Y(p)); });
      ctx.stroke(); ctx.setLineDash([]);
    }
    // minimum of each series marked with a dot
    for (const s of series) {
      let best = null;
      for (const pt of s.pts) if (!best || pt[1] < best[1]) best = pt;
      if (!best) continue;
      ctx.beginPath(); ctx.arc(X(best[0]), Y(best[1]), 3.6, 0, Math.PI * 2);
      ctx.fillStyle = th.bg || '#ffffff'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = s.color; ctx.stroke();
    }
    // legend
    ctx.font = sans; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (const [s, lx, ly] of legend) {
      ctx.strokeStyle = s.color; ctx.lineWidth = 2.6; ctx.setLineDash(s.dash || []);
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 18, ly); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = fg; ctx.fillText(s.label, lx + 24, ly);
    }
  }


  // ------------------------------------------------------------------ sewer wording (standard responses of the analysis guide)
  const SEWER_STD = {
    sufficient: (wwtw) => `The downstream sewer network as well as the ${wwtw || 'WWTW'} has sufficient capacity to accommodate the development's wastewater effluent.`,
    notResidential: "Since this is not a residential development, the development's peak wastewater effluent flow rate period will not coincide with the network's peak flow rate period. This development's effluent will therefore have a negligible effect on the network's peak wet weather flow rate.",
    noInfrastructure: 'There is no existing or planned sewer infrastructure to service the development as the development is situated in an area zoned as peri-urban.',
    bypass: 'The volume of raw wastewater bypassing the Bloemspruit WWTW to the North-Eastern WWTW needs to be reduced to ensure that the bypass pipeline is operated within its as-built capacity.',
    masterplanPipes: (mp) => `It is recommended that the developer liaises with MMM to investigate the possibility of constructing the planned sewer pipelines, as indicated in the ${mp || 'Sewer Masterplan'} as part of their bulk contribution.`,
    investigate: 'It is recommended that MMM prioritises a more detailed investigation of the sections with insufficient capacity. This is necessary to determine whether upgrading of the sections that theoretically do not have sufficient capacity needs to be planned in the future.',
    septicLarge: 'Due to the fact that each of the proposed erven of the development is >5000m², a septic tank and french drain system for each of the erven can be considered given that it should be installed in accordance with the applicable standards.',
    septicSmall: 'Due to the fact that each of the proposed erven of the development is <5000m², a septic tank and french drain system for each of the erven can not be considered. It is recommended that an on-site WWTW be constructed in accordance with the applicable standards.',
    periUrban: "Given that each of the residential units' erf will be >5000m², a septic tank and French drain can be constructed by the developer (the developer's engineer should ensure that the septic tank is designed and constructed in accordance with the applicable national standards).",
    septicTooMuch: (kld, ha, n) => `${fmtNum(kld)}kℓ/day will be too much for a septic tank system. A ${fmtNum(ha)} ha plot can potentially accommodate ${n}x 5000m² units each with a theoretical wastewater effluent volume of 1000ℓ/day that could be accommodated by an individual septic tank, therefore a maximum of ${fmtNum(n * 1000)}ℓ/day. The developer's engineer should discuss options on how the development's wastewater effluent can be handled.`,
    servicesReport: "The developer should indicate how the development's wastewater effluent will be treated in the Services Report.",
    bulkOutfall: 'It is recommended that the developer liaises with MMM: Engineering Services to discuss possible options to upgrade the bulk outfall sewer pipeline to accommodate the wastewater effluent from the development.',
    commercial: "Given the fact that the type of development is commercial, it is assumed that the development peak wastewater effluent period will not coincide with the peak effluent period of the municipal sewer network (mostly residential), therefore the development's wastewater effluent will have a negligible effect on the peak wet weather flow rate in the pipelines with insufficient capacity as indicated above.",
    student: (area) => `Based on the outcome of the theoretical sewer network model, there is insufficient remaining spare capacity in the ${area} area to accommodate further student accommodation densification. To address the matter, MMM: Technical Services is in the process of assessing the current extent of formally approved student densification accommodation and the extent of un-approved (illegal) student accommodation in an effort to confirm the available remaining capacity in the sewer network in ${area}. In addition, MMM: Technical Services is planning and reprioritising with an objective of upgrading the specific bulk pipeline sections which have insufficient capacity${/universitas/i.test(area) ? ' (Paul Kruger Avenue and Groenewoud Street)' : ''}. The feedback provided is therefore interim and the applicant will be kept abreast of progress on a monthly basis.`
  };
  const fmtNum = (v) => { if (!isFinite(v)) return '–'; const a = Math.abs(v); return a >= 100 ? String(Math.round(v)) : a >= 10 ? (Math.round(v * 10) / 10).toString() : (Math.round(v * 100) / 100).toString(); };
  /** "A section of the 150mm Ø network totalling roughly 918m in length from … to …" for one or two sections */
  function sewerSectionsText(secs) {
    const part = (s) => `a section of the ${s.d}mm Ø network totalling roughly ${Math.round(s.len)}m in length from ${s.fromText || 'manhole ' + s.from} to ${s.toText || 'manhole ' + s.to}`;
    if (!secs.length) return '';
    const list = secs.slice(0, 4).map(part);
    const txt = list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ', as well as ' + list[list.length - 1];
    const cap = txt.charAt(0).toUpperCase() + txt.slice(1);
    return `${cap} ${list.length === 1 ? 'has' : 'have'} insufficient capacity for the current theoretical Peak Wet Weather Flow.${secs.length > 4 ? ` A further ${secs.length - 4} shorter section${secs.length - 4 > 1 ? 's' : ''} downstream ${secs.length - 4 > 1 ? 'are' : 'is'} also over capacity.` : ''}`;
  }
  /**
   * Suggested sewer response from a sewer analysis.
   *  sr: the request's sewer results {wwtw, connection, sq, dev, newSections, devFlow, uhResidential, catchment: {sq, future}, noNetwork}
   *  ctx: {masterplanName, standSizeM2, siteHa, periUrban, student: 'Universitas' | 'Brandwag' | ''}
   */
  function sewerSuggest(req, sr, ctx, settings) {
    ctx = ctx || {};
    const out = {};
    const wwtw = sr.wwtw || '';
    out.catchment = wwtw;
    const c = sr.catchment || {};
    out.wwtwSQ = c.sq ? (c.sq.ok ? 'Sufficient' : 'Insufficient') : '';
    out.wwtwFuture = c.future ? (c.future.ok ? 'Sufficient' : 'Insufficient') : '';
    const noInfra = !!sr.noNetwork;
    out.available = noInfra ? 'No' : 'Yes';
    out.masterplan = ctx.inMasterplan === false ? 'No' : 'Yes';
    const kld = sr.devFlow ? sr.devFlow.adwfKld : NaN;
    const conc = [], rec = [];
    if (noInfra) {
      out.netSQ = 'N/A'; out.netFuture = 'N/A';
      conc.push(SEWER_STD.noInfrastructure);
      const stand = ctx.standSizeM2;
      if (Number.isFinite(stand) && stand > 0) rec.push(stand >= 5000 ? SEWER_STD.septicLarge : SEWER_STD.septicSmall);
      else rec.push(SEWER_STD.periUrban);
      if (Number.isFinite(ctx.siteHa) && ctx.siteHa > 0 && isFinite(kld)) {
        const n = Math.max(1, Math.floor(ctx.siteHa / 0.5));
        if (kld * 1000 > n * 1000) rec.push(SEWER_STD.septicTooMuch(kld, ctx.siteHa, n));
      }
      rec.push(SEWER_STD.servicesReport);
    } else {
      const sq = sr.sq || {}, dv = sr.dev || {};
      out.netSQ = sq.ok ? 'Sufficient' : 'Insufficient';
      out.netFuture = dv.ok ? 'Sufficient' : 'Insufficient';
      if (ctx.student) conc.push(SEWER_STD.student(ctx.student));
      else if (sq.ok && dv.ok) conc.push(SEWER_STD.sufficient(wwtw));
      else {
        const secs = (dv.sections && dv.sections.length ? dv.sections : sq.sections) || [];
        conc.push(sewerSectionsText(secs));
        // the sewer masterplan projects that already cover those sections
        const projs = new Map(); for (const s of secs) for (const p of s.projects || []) projs.set(p.no, p);
        if (projs.size) conc.push(`${projs.size > 1 ? 'These sections are' : 'This is'} included in the sewer masterplan under ${[...projs.values()].map(p => `${p.no}${p.name ? ` (${p.name.replace(/\s*\(.*?\)\s*$/, '')})` : ''}`).join(' and ')}.`);
        if (!sr.uhResidential && !(sr.newSections || []).length) conc.push(SEWER_STD.notResidential);
      }
      if (!(sq.ok && dv.ok) && !ctx.student) {
        if ((sr.newSections || []).length) rec.push(SEWER_STD.bulkOutfall);
        rec.push(SEWER_STD.investigate);
        if (!sr.uhResidential && sr.commercial) rec.push(SEWER_STD.commercial);
      }
    }
    if (c.sq && !c.sq.ok && /bloemspruit/i.test(wwtw)) rec.push(SEWER_STD.bypass);
    out.conclusion = conc.filter(Boolean).join(' ');
    out.recommendation = rec.length ? rec.join(' ') : 'None.';
    return out;
  }

  const api = { suggest, sewerSuggest, sewerSectionsText, SEWER_STD, blocks, horizonsOf, toHTML, htmlDocument, toDocx, drawChart, storageCheck, fireCategory, FIRE_TABLE, DEFAULT_NOTES, CSS, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Report = api;
})(typeof self !== 'undefined' ? self : this);

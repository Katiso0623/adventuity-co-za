/* Capacity Analysis Workbench - main application script (built from app/src/*.js) */
/* global Geo, NetMapLib, Report, Docx, Library, Planning, Demand */
(function () {
  'use strict';

  // ================================================================ utils
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = Report.esc;
  const h = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sval] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sval); else e.style[sk] = sval; } }
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };
  /** replace an element's children, skipping null / false placeholders */
  const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false)); return el; };
  const SVGNS = 'http://www.w3.org/2000/svg';
  /** SVG element builder (same calling convention as h) */
  const sv = (tag, attrs = {}, ...kids) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };
  /** a small line icon (24×24 stroke paths) */
  const ICONS = {
    plus: 'M12 5v14M5 12h14', play: 'M7 5v14l11-7z', back: 'M15 5l-7 7 7 7', check: 'M5 12.5l4.5 4.5L19 7.5', copy: 'M9 9h10v10H9zM5 15V5h10',
    file: 'M7 3h7l5 5v13H7zM14 3v5h5', download: 'M12 4v11M7 10l5 5 5-5M5 20h14', mail: 'M4 6h16v12H4zM4 7l8 6 8-6', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16.5 16.5L21 21',
    pin: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0113 0c0 4.8-6.5 11-6.5 11zM12 7.7a2.3 2.3 0 100 4.6 2.3 2.3 0 000-4.6', target: 'M12 5a7 7 0 100 14 7 7 0 000-14zM12 2v4M12 18v4M2 12h4M18 12h4',
    layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', board: 'M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v13h-4z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
    bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', send: 'M4 12l16-8-6 16-3-7z', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', x: 'M6 6l12 12M18 6L6 18', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4'
  };
  const icon = (name, cls) => sv('svg', { class: 'ic' + (cls ? ' ' + cls : ''), viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sv('path', { d: ICONS[name] || '' }));
  const fmt = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(v)) ? '–' : Number(v).toFixed(d);
  const fmt0 = (v) => fmt(v, 0);
  /** thousands with a space, as in South African documents: 12 345 */
  const fmtN = (v, d = 0) => (v === null || v === undefined || !Number.isFinite(v)) ? '–' : Number(v).toLocaleString('en-ZA', { minimumFractionDigits: d, maximumFractionDigits: d });
  /** first number in a text: "1,250.00" -> 1250, "0,28" -> 0.28, "4 000" -> 4000, "12.5 kℓ/day (50 units)" -> 12.5 */
  const num = (v) => {
    if (typeof v === 'number') return v;
    if (v === null || v === undefined) return NaN;
    const m = /(-?)(\d[\d.,]*(?:[  ]\d{3}(?!\d))*(?:[.,]\d+)?)/.exec(String(v));
    if (!m) return NaN;
    let t = m[2].replace(/[  ]/g, '');
    const nc = (t.match(/,/g) || []).length, nd = (t.match(/\./g) || []).length;
    if (nc && nd) { if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(/,/g, ''); }
    else if (nc > 1) t = t.replace(/,/g, '');
    else if (nc === 1) t = /^[1-9]\d{0,2},\d{3}$/.test(t) ? t.replace(',', '') : t.replace(',', '.');
    else if (nd > 1) t = t.replace(/\./g, '');
    const x = parseFloat(t);
    return m[1] ? -x : x;
  };
  const hhmm = (t) => { if (!Number.isFinite(t)) return '–'; const hr = Math.floor(t / 3600), m = Math.round((t % 3600) / 60); const d = Math.floor(hr / 24); return (d ? 'day ' + (d + 1) + ' ' : '') + String(hr % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const slug = (s) => String(s || '').trim().replace(/[^A-Za-z0-9._~:@+-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || uid();
  const isEmail = (s) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(String(s || '').trim());
  const dateZA = (iso) => { if (!iso) return ''; const d = new Date(iso); return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }); };
  /** "today", "3 days", "5 weeks" since a date */
  const age = (iso) => {
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return '';
    const d = Math.floor((Date.now() - t) / 86400000);
    return d <= 0 ? 'today' : d === 1 ? '1 day' : d < 21 ? `${d} days` : d < 120 ? `${Math.round(d / 7)} weeks` : `${Math.round(d / 30)} months`;
  };
  let toastTimer = 0;
  function toast(msg, ms = 3200) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
  function bytesToB64(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
  async function canvasPng(cv) {
    const blob = cv.convertToBlob ? await cv.convertToBlob({ type: 'image/png' }) : await new Promise(r => cv.toBlob(r, 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  }
  async function canvasDataUrl(cv) {
    const png = await canvasPng(cv);
    return 'data:image/png;base64,' + bytesToB64(png);
  }
  /** copy text; when the clipboard is refused, select it in a field so the viewer can copy it themselves */
  async function copyText(text, label, fallbackEl) {
    try { await navigator.clipboard.writeText(text); toast(`${label || 'Text'} copied`); return true; }
    catch (e) {
      if (fallbackEl && fallbackEl.select) { fallbackEl.focus(); fallbackEl.select(); toast('Press Ctrl+C to copy the selected text'); }
      else toast('Copying is not allowed here; select the text and copy it');
      return false;
    }
  }
  const listJoin = (a) => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const round2 = (v) => Math.round(v * 100) / 100;
  function thin(series, n) { if (!series || series.length <= n) return series || []; const out = []; const step = series.length / n; for (let k = 0; k < n; k++) out.push(series[Math.floor(k * step)]); out.push(series[series.length - 1]); return out; }
  function rgbaOf(c, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(c || '').trim());
    if (!m) return `rgba(128,128,128,${a})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  /** a segmented control: options [[key, label, disabled?]] */
  function segmented(options, current, onPick, label, cls) {
    return h('div', { class: 'segm' + (cls ? ' ' + cls : ''), role: 'group', 'aria-label': label || null },
      ...options.map(([k, t, dis]) => h('button', { type: 'button', class: k === current ? 'on' : null, 'aria-pressed': String(k === current), disabled: dis ? true : null, onclick: () => { if (k !== current) onPick(k); } }, t)));
  }
  /** label + value pair for definition-style facts */
  const fact = (k, v, title) => h('div', { class: 'fact', title: title || null }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v === null || v === undefined || v === '' ? '–' : v));

  // ================================================================ state
  const HORIZONS = Planning.HORIZONS;
  const HKEYS = HORIZONS.map(x => x.key);
  const hLabel = (k) => (Planning.horizon(k) || { label: k }).label;
  /** a horizon before a noun: "the long-term model" */
  const hAdj = (k) => ({ sq: 'status quo', backlog: 'backlog', short: 'short-term', medium: 'medium-term', long: 'long-term' })[k] || hLabel(k).toLowerCase();
  /** horizon colour as a CSS value, following the page theme (backlog too) */
  const hVar = (k) => `var(--h-${k})`;
  /** a horizon's colours on an element: --hc its colour, --hi text and lines in it, --ho text on it */
  const hStyle = (k) => ({ '--hc': `var(--h-${k})`, '--hi': `var(--h-${k}-ink)`, '--ho': `var(--h-${k}-on)` });
  /** horizon colour resolved for the current page theme, for canvases */
  const hColor = (k) => cssVar('--h-' + k) || (Planning.horizon(k) || { color: '#888' }).color;
  /** the shade of a horizon's colour for lines and text on the page (the yellow of the short term is too light for a line) */
  const hInk = (k) => cssVar('--h-' + k + '-ink') || (Planning.horizon(k) || {}).ink || hColor(k);
  const DEFAULT_EMAIL_SUBJECT = 'Water capacity analysis response: {requestNo}';
  const DEFAULT_EMAIL_BODY = 'Dear {contact}\n\nThe water infrastructure capacity analysis for {development} ({erf}), request {requestNo}, has been completed and approved.\n\n{outcome}\n\nThe response letter is attached. Please contact us if you have any questions.\n\nKind regards\n{signatory}\n{signatoryTitle}\n{organisation}';
  const DEFAULT_SETTINGS = {
    minPressure: 20, recStatic: 60, maxStatic: 90, fireStart: 7, fireEnd: 9, requiredHours: 48, defaultFluctuation: 10, responseDays: 14,
    detail: 'standard', includeModelFires: false, radius: 500, storageDemand: 'zone', signatory: '', signatoryTitle: 'Pr Eng', orgName: '',
    masterplanName: 'Bloemfontein Internal Water Masterplan (2023)', notes: Report.DEFAULT_NOTES.slice(),
    fireTable: Report.FIRE_TABLE.map(f => Object.assign({}, f)),
    reservoirs: {},
    // demand area factors for a quick estimate (kℓ/ha/day on the net area), from the masterplan
    daf: [{ landUse: 'Low density residential (large stands)', kld: 8 }, { landUse: 'Medium density residential', kld: 9 }, { landUse: 'High density residential (small stands)', kld: 11 },
      { landUse: 'Agricultural holdings (domestic only)', kld: 6 }, { landUse: 'Industrial', kld: 13 }, { landUse: 'Business / commercial', kld: 21 }],
    netAreaFactor: 0.8,
    emailSubject: DEFAULT_EMAIL_SUBJECT, emailBody: DEFAULT_EMAIL_BODY
  };
  const S = {
    caps: {}, me: { id: null, canWrite: true, canEdit: true, isOwner: true }, local: true,
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), settingsDoc: null,
    models: [], requests: [], towns: ['Bloemfontein'], town: lsGet('caw.town', 'Bloemfontein'), extraTowns: lsGet('caw.extraTowns', []),
    engines: {}, view: 'requests', cur: null, maps: {}, unsub: [], approvedCache: null,
    docs: [], layers: [], localDocs: [], localLayers: [], docText: new Map(), layerData: new Map(), mapLayers: [],
    mapStyle: lsGet('caw.mapStyle', 'scada'), reqMapMode: lsGet('caw.reqMapMode', 'zone'), netScen: 'sq', netMode: lsGet('caw.netMode', 'zone'),
    layerVis: lsGet('caw.layerVis', {}), boardView: lsGet('caw.boardView', 'board'), reqTab: 'request',
    // model checks in the Models view: chosen layer and model, and whether every row is listed
    bvSel: { layer: null, scen: 'sq', all: false, orph: false }, cpSel: { layer: null, scen: 'sq', all: false },
    quick: { location: null, kld: '', mode: 'kld', landUse: 0, areaHa: '' }, plansTab: 'areas', plansFilter: 'all'
  };

  // ================================================================ capabilities
  async function initCaps() {
    if (!window.claude || !window.claude.use) return;
    const [db, user, assets, downloads, sample] = await Promise.all(['db', 'user', 'assets', 'downloads', 'sample'].map(n => window.claude.use(n).catch(() => null)));
    S.caps = { db, user, assets, downloads, sample };
    if (user) {
      const me = await user.me();
      const canData = await user.can('data.write');
      S.me = { id: me.id, canWrite: canData !== false, canEdit: me.canEdit, isOwner: me.isOwner };
    }
    S.local = !db;
  }
  const canApprove = () => !!(S.me.canEdit || S.local);

  // ================================================================ persistence
  function townsFromData() {
    const towns = new Set(['Bloemfontein', ...S.models.map(m => m.town).filter(Boolean), ...(S.sewerModels || []).map(m => m.town).filter(Boolean), ...S.extraTowns, S.town]);
    S.towns = [...towns].sort();
  }
  function subscribe() {
    const db = S.caps.db;
    if (!db) {
      S.requests = lsGet('caw.requests', []);
      const st = lsGet('caw.settings', null);
      if (st) S.settings = Object.assign({}, S.settings, st);
      renderAll();
      return;
    }
    S.unsub.push(db.collection('models').onSnapshot((snap) => {
      const all = snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
      // sewer models share the library with the water models
      S.models = all.filter(m => m.kind !== 'sewer');
      S.sewerModels = all.filter(m => m.kind === 'sewer');
      pruneSewerEngines();
      townsFromData();
      if (S.view === 'sewer') renderSewerView();
      renderTownSel();
      ensureEnginesForTown();
      if (S.view === 'models') renderModels();
    }, (e) => toast('The model library is unavailable: ' + e.code)));
    S.unsub.push(db.collection('requests').onSnapshot((snap) => {
      S.requests = snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
      S.approvedCache = null;
      S.requestsReady = true;
      ensureEnginesForTown();
      renderRequests();
      updateReqMapMarkers();
      if (S.maps.net && S.maps.net.geo && S.view === 'network') initNetworkMap();
      if (S.view === 'plans') renderPlans();
      if (S.cur && !S.cur.dirty) {
        const fresh = S.requests.find(r => r._id === S.cur.id);
        if (fresh && fresh.updatedAt !== S.cur.req.updatedAt && !S.cur.saving) { S.cur.req = normaliseRequest(JSON.parse(JSON.stringify(fresh))); if (S.view === 'request') renderRequest(); }
      }
    }, (e) => toast('Requests are unavailable: ' + e.code)));
    S.unsub.push(db.collection('drawings').onSnapshot((snap) => {
      S.drawings = snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
      if (S.view === 'library') renderLibrary();
    }, () => { /* the drawings are optional */ }));
    S.unsub.push(db.collection('letters').onSnapshot((snap) => {
      // the register is kept in a few documents of many letters each (by year); a single letter document is read as well
      S.letters = snap.docs.flatMap(d => { const x = d.data(); return Array.isArray(x.items) ? x.items.map(l => Object.assign({ _id: l.id || (d.id + '-' + l.requestNo) }, l)) : [Object.assign({ _id: d.id }, x)]; });
      if (S.view === 'requests') { const b = $('#lettersBox'); if (b) fill(b, lettersPanel()); }
      if (S.view === 'sewer') renderSewerView();
    }, () => { /* the register is optional */ }));
    S.unsub.push(db.collection('documents').onSnapshot((snap) => {
      S.docs = snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
      S.planCache = null;
      if (S.view === 'library') renderLibrary();
      if (S.view === 'plans') renderPlans();
    }, (e) => toast('The document library is unavailable: ' + e.code)));
    S.unsub.push(db.collection('layers').onSnapshot((snap) => {
      S.layers = snap.docs.map(d => Object.assign({ _id: d.id }, d.data()));
      S.layersReady = true;
      ensureEnginesForTown();
      refreshMapLayers();
      if (S.view === 'library') renderLibrary();
      if (S.view === 'models') refreshModelChecks();
      if (S.view === 'plans') renderPlans();
    }, (e) => toast('Map layers are unavailable: ' + e.code)));
    S.unsub.push(db.doc('settings/app').onSnapshot((snap) => {
      S.settingsDoc = snap.exists ? JSON.parse(JSON.stringify(snap.data())) : null;
      S.settingsReady = true;
      S.settings = Object.assign(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), S.settingsDoc || {});
      if (S.view === 'settings') renderSettings();
      if (S.view === 'models') renderModels();
      reloadEnginesIfOptionsChanged();
    }));
  }
  async function saveRequest(req, cur = S.cur) {
    req.updatedAt = new Date().toISOString();
    if (!req.createdAt) req.createdAt = req.updatedAt;
    const clean = JSON.parse(JSON.stringify(req));
    delete clean._id;
    if (!S.caps.db) {
      const all = lsGet('caw.requests', []);
      const i = all.findIndex(r => r._id === cur.id);
      const row = Object.assign({ _id: cur.id }, clean);
      if (i >= 0) all[i] = row; else all.push(row);
      lsSet('caw.requests', all);
      S.requests = all;
      renderRequests();
      ensureEnginesForTown();
      return;
    }
    cur.saving = true;
    try { await S.caps.db.collection('requests').doc(cur.id).set(clean); }
    finally { cur.saving = false; }
  }
  async function saveSettings() {
    const clean = JSON.parse(JSON.stringify(S.settings));
    if (!S.caps.db) { lsSet('caw.settings', clean); toast('Settings saved in this browser'); return; }
    try { await S.caps.db.doc('settings/app').set(clean); toast('Settings saved'); }
    catch (e) { toast('Settings not saved: ' + (e.code || e.message)); }
  }

  // ================================================================ engines
  class Engine {
    constructor(key, label) {
      this.key = key; this.label = label; this.state = 'idle'; this.text = 'Not loaded'; this.frac = 0;
      this.queue = []; this.summary = null; this.geo = null; this.base = null; this.source = null;
      this.worker = new Worker('js/worker.js');
      this.worker.onmessage = (e) => this._msg(e.data);
      this.worker.onerror = (e) => { this.state = 'error'; this.text = 'The engine failed to start'; renderChips(); const q = this.queue.shift(); if (q) q.reject(new Error(e.message || 'worker error')); };
    }
    _msg(m) {
      if (m.type === 'progress') {
        if (this.onProgress) this.onProgress(m);
        if (this.state === 'ok' || this.state === 'error') return; // late progress after a result
        this.frac = m.frac; this.text = m.text;
        renderChips();
        return;
      }
      const q = this.queue.shift();
      if (!q) return;
      if (m.type === 'error') { this.state = 'error'; this.text = m.message; renderChips(); q.reject(new Error(m.message)); }
      else q.resolve(m);
    }
    call(msg, transfer) { return new Promise((resolve, reject) => { this.queue.push({ resolve, reject }); this.worker.postMessage(Object.assign({ id: this.key }, msg), transfer || []); }); }
    async load(src, options, overlays, stage) {
      this.state = 'busy'; this.text = 'Loading the model'; this.summary = null; this.geo = null; this.base = null; renderChips();
      const msg = { type: 'loadModel', label: this.label, options, overlays: overlays || [] };
      if (stage) msg.stage = stage;
      let transfer = [];
      if (src.bytes) { msg.bytes = src.bytes.buffer; transfer = [msg.bytes]; } else msg.b64 = src.b64;
      const r = await this.call(msg, transfer);
      this.summary = r.summary; this.geo = r.geo; this.staticHead = r.staticHead; this.source = src.meta || {};
      this.state = 'busy'; this.text = 'Baseline simulation'; renderChips();
      return r;
    }
    async baseline() {
      const r = await this.call({ type: 'baseline' });
      this.base = r; this.state = 'ok'; this.text = 'Ready'; renderChips();
      return r;
    }
    async analyse(p) {
      this.state = 'busy'; this.text = 'Analysing'; this.frac = 0; this.analysing = true; renderChips();
      try { const r = await this.call(Object.assign({ type: 'analyse' }, p)); this.state = 'ok'; this.text = 'Ready'; renderChips(); return r; }
      catch (e) { if (this.state !== 'closed') this.state = 'ok'; renderChips(); throw e; }
      finally { this.analysing = false; }
    }
    exportInp() { return this.call({ type: 'exportInp' }); }
    terminate() {
      try { this.worker.terminate(); } catch (e) { /* ignore */ }
      this.state = 'closed';
      for (const q of this.queue.splice(0)) q.reject(new Error('the model was reloaded or the town changed; run the analysis again'));
    }
  }

  /** the models that carry the approved developments: today's demand (the status quo, and the backlog, which has today's demand) */
  const carriesApproved = (hk) => hk === 'sq' || hk === 'backlog';
  function modelOptions() { return { includeModelFires: !!S.settings.includeModelFires, detail: S.settings.detail }; }
  /** the library model for a town and horizon (the newest active one) */
  function activeModel(town, hk) {
    const ms = S.models.filter(m => m.town === town && Planning.horizonKey(m.scenario) === hk && m.active !== false && m.assetId);
    ms.sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')));
    return ms[0] || null;
  }
  /** horizons of this town that have a model (in the library or opened from this computer) */
  const modelHorizons = () => HKEYS.filter(k => activeModel(S.town, k) || (S.engines[k] && S.engines[k].fileBytes));
  /** the furthest horizon with a model, for "future" wording */
  const futureHorizon = () => [...modelHorizons()].reverse().find(k => k !== 'sq') || null;
  const lowMemory = () => !!((navigator.deviceMemory && navigator.deviceMemory <= 4) || window.innerWidth < 700);
  const loadingKey = {};
  S.wanted = {};
  /** start loading what the town needs: the status quo model first, then the other horizons one at a time (on small devices only when asked for) */
  async function ensureEnginesForTown() {
    // wait for the shared settings (simulation options), and for the requests and layers (approved developments go into the status quo model)
    if (S.caps.db && !(S.settingsReady && S.requestsReady && S.layersReady)) return;
    for (const hk of HKEYS) {
      const m = activeModel(S.town, hk);
      const e = S.engines[hk];
      if (e && e.fileBytes) { if (carriesApproved(hk) && e.overlaySig !== undefined && e.overlaySig !== overlaySig() && e.state === 'ok' && !e.analysing) reloadFileEngine(hk); continue; } // a model opened from this computer stays until the town changes
      if (e && e.analysing) { S.reloadPending = true; continue; }
      if (!m) { if (e) { e.terminate(); delete S.engines[hk]; renderChips(); } continue; }
      const key = m._id + '|' + (m.stageAssetId || '') + '|' + JSON.stringify(modelOptions()) + (carriesApproved(hk) ? '|' + overlaySig() : '');
      if (e && e.modelKey === key) continue;
      if (loadingKey[hk] === key) continue;
      if (hk === 'sq' && e && e.modelKey && e.modelKey.split('|')[0] === m._id && e.modelKey !== key && e.overlaySig !== overlaySig()) toast(`The status quo ${activeModel(S.town, 'backlog') ? 'and backlog models are' : 'model is'} being updated with the approved developments`, 5000);
      if (hk !== 'sq') {
        const sq = S.engines.sq;
        if (activeModel(S.town, 'sq') && !(sq && sq.base)) continue;             // the status quo model comes first
        if (HKEYS.some(k => k !== 'sq' && loadingKey[k])) continue;               // one at a time
        if (lowMemory() && !S.wanted[hk]) continue;                               // load on demand on small devices
      }
      loadingKey[hk] = key;
      loadEngineFromAsset(hk, m, key).catch(err => { toast(`The ${hLabel(hk).toLowerCase()} model could not be loaded: ${err.message}`, 6000); });
      if (hk !== 'sq') break;
    }
  }
  /** a horizon's engine once its baseline simulation is done (loads it if needed) */
  function engineReady(hk) {
    const e0 = S.engines[hk];
    if (e0 && e0.base) return Promise.resolve(e0);
    S.wanted[hk] = true;
    ensureEnginesForTown();
    return new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        const x = S.engines[hk];
        if (x && x.base) { resolve(x); return; }
        if (x && x.state === 'error') { reject(new Error(x.text)); return; }
        if (!activeModel(S.town, hk) && !(x && x.fileBytes)) { reject(new Error(`no ${hLabel(hk).toLowerCase()} model`)); return; }
        if (Date.now() - t0 > 15 * 60 * 1000) { reject(new Error('the model took too long to load')); return; }
        setTimeout(tick, 400);
      };
      tick();
    });
  }
  /** the model files already downloaded in this session (a rebuilt model does not download again); derived models share their
   *  base model's file */
  const modelText = new Map();
  const stageData = new Map();
  /** the coordinate system of the town's models (central meridian), known once a model has loaded */
  const townCm = () => (S.cmByTown && S.cmByTown[S.town]) || 27;
  async function loadEngineFromAsset(hk, m, key) {
    if (S.engines[hk]) S.engines[hk].terminate();
    const e = new Engine(hk, hLabel(hk));
    S.engines[hk] = e; e.modelKey = key; e.optsKey = JSON.stringify(modelOptions()); e.state = 'busy'; e.text = 'Downloading the model'; renderChips();
    try {
      let b64 = modelText.get(m.assetId);
      if (!b64) {
        const res = await fetch('/_blob/' + m.assetId);
        if (!res.ok) throw new Error('model file not found (' + res.status + ')');
        b64 = (await res.text()).trim();
        for (const k of [...modelText.keys()]) if (!S.models.some(x => x.assetId === k && x.town === S.town)) modelText.delete(k);
        modelText.set(m.assetId, b64);
      }
      if (S.engines[hk] !== e) return;
      // a model derived from another one: the stage file says what differs from it at this horizon
      let stage = null;
      if (m.stageAssetId) {
        stage = stageData.get(m.stageAssetId);
        if (!stage) {
          e.text = 'Downloading the stage'; renderChips();
          const res = await fetch('/_blob/' + m.stageAssetId);
          if (!res.ok) throw new Error('stage file not found (' + res.status + ')');
          stage = await res.json();
          stageData.set(m.stageAssetId, stage);
        }
        if (S.engines[hk] !== e) return;
      }
      const cm0 = townCm();
      const overlays = carriesApproved(hk) ? await buildOverlays(cm0) : [];
      e.overlaySig = carriesApproved(hk) ? overlaySig() : '';
      const meta = { file: m.fileName, label: m.label, uploadedAt: m.uploadedAt, docId: m._id, derived: m.derived || null };
      await e.load({ b64, meta }, modelOptions(), overlays, stage);
      if (S.engines[hk] !== e) return;
      const cm = Geo.cmFromWkt(e.summary.crs);
      S.cmByTown = Object.assign({}, S.cmByTown, { [S.town]: cm });
      if (overlays.length && cm !== cm0) { e.state = 'busy'; e.text = 'Placing the approved developments'; await e.load({ b64, meta: e.source }, modelOptions(), await buildOverlays(cm), stage); if (S.engines[hk] !== e) return; }
      afterModelLoaded(hk);
      await e.baseline();
      afterBaseline(hk);
    } catch (err) {
      if (S.engines[hk] === e) { e.state = 'error'; e.text = err.message; renderChips(); }
      throw err;
    } finally { if (loadingKey[hk] === key) delete loadingKey[hk]; setTimeout(ensureEnginesForTown, 50); }
  }
  async function loadEngineFromBytes(hk, bytes, meta) {
    if (S.engines[hk]) S.engines[hk].terminate();
    const e = new Engine(hk, hLabel(hk));
    S.engines[hk] = e; e.modelKey = 'file:' + meta.file; e.optsKey = JSON.stringify(modelOptions());
    e.fileBytes = bytes; // kept to reload when the simulation settings change
    renderChips();
    try {
      const overlays = carriesApproved(hk) ? await buildOverlays(townCm()) : [];
      e.overlaySig = carriesApproved(hk) ? overlaySig() : '';
      await e.load({ bytes: bytes.slice(), meta }, modelOptions(), overlays);
      afterModelLoaded(hk);
      await e.baseline();
      afterBaseline(hk);
    } catch (err) {
      if (S.engines[hk] === e) { e.state = 'error'; e.text = err.message; renderChips(); }
      throw err;
    }
  }
  async function loadEngineFromFile(hk, file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await loadEngineFromBytes(hk, bytes, { file: file.name, label: file.name, local: true });
    return bytes;
  }
  function reloadFileEngine(hk) {
    const e = S.engines[hk];
    if (!e || !e.fileBytes) return;
    loadEngineFromBytes(hk, e.fileBytes, e.source || { file: 'model', label: 'model', local: true }).catch(err => toast(`The ${hLabel(hk).toLowerCase()} model could not be reloaded: ${err.message}`, 6000));
  }
  /** Reload models whose simulation options (detail, stored fire flows) no longer match the settings. */
  function reloadEnginesIfOptionsChanged() {
    const want = JSON.stringify(modelOptions());
    for (const hk of HKEYS) {
      const e = S.engines[hk];
      if (e && e.analysing) { S.reloadPending = true; continue; }
      if (!e || !e.optsKey || e.optsKey === want || e.state === 'busy') continue;
      if (e.fileBytes) loadEngineFromBytes(hk, e.fileBytes, e.source || { file: 'model', label: 'model', local: true }).catch(err => toast(`The ${hLabel(hk).toLowerCase()} model could not be reloaded: ${err.message}`, 6000));
    }
    ensureEnginesForTown();
  }
  function afterModelLoaded(hk) {
    renderChips();
    S.zonePal = null;
    if (hk === 'sq') { initRequestMap(); initBoardMap(); initQuickMap(); }
    if (hk === S.netScen) initNetworkMap();
    if (S.view === 'models') renderModels();
    if (S.view === 'request') updateLocationInfo();
  }
  function afterBaseline(hk) {
    renderChips();
    refreshMapData(hk);
    if (S.view === 'models') renderModels();
    if (S.view === 'quick') renderQuickAnswer();
    if (S.view === 'plans' && hk === 'sq') renderPlans();
    if (S.view === 'zones' && hk === S.zoneScen) renderZones();
  }
  const cmOf = (hk) => { const e = S.engines[hk] || S.engines.sq; return e && e.summary ? Geo.cmFromWkt(e.summary.crs) : 27; };
  /** model status in the header: one chip per horizon that has a model */
  function renderChips() {
    const box = $('#engineChips');
    if (!box) return;
    const R = 6, C = 2 * Math.PI * R;
    const keys = HKEYS.filter(k => S.engines[k] || activeModel(S.town, k));
    if (!keys.length) { fill(box, h('span', { class: 'chip none' }, h('span', { class: 'st' }, 'No model for this town yet'))); return; }
    // the summary view shows one indicator for all the models; the engineering view shows each horizon's model
    if (!S.detail) {
      const es = keys.map(k => S.engines[k]);
      const n = keys.length, ready = es.filter(e => e && e.state === 'ok').length, bad = es.filter(e => e && e.state === 'error').length;
      const busy = es.filter(e => e && e.state !== 'ok' && e.state !== 'error').length;
      const frac = es.reduce((a, e) => a + (!e ? 0 : (e.state === 'ok' || e.state === 'error') ? 1 : Math.max(0, Math.min(1, e.frac || 0))), 0) / n;
      const st = bad ? 'bad' : busy ? 'busy' : ready === n ? 'ok' : 'none';
      const text = bad ? `${bad} model${bad > 1 ? 's' : ''} did not load` : busy ? `Loading the models, ${ready} of ${n} ready` : ready === n ? `Models ready` : ready ? `${ready} of ${n} models ready` : 'Models load when needed';
      const title = keys.map(k => `${hLabel(k)}: ${S.engines[k] ? S.engines[k].text || S.engines[k].state : 'loads when needed'}`).join('\n');
      const ring = sv('svg', { class: 'ring', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, sv('circle', { class: 'trk', cx: 8, cy: 8, r: R }),
        sv('circle', { class: 'val', cx: 8, cy: 8, r: R, 'stroke-dasharray': C.toFixed(2), 'stroke-dashoffset': (C * (1 - (st === 'busy' && !(frac > 0.01) ? 0.3 : st === 'none' ? 0 : frac))).toFixed(2) }));
      fill(box, h('button', { class: `chip one ${st}${st === 'busy' && !(frac > 0.01) ? ' spin' : ''}`, type: 'button', title, onclick: () => show('models') }, ring, h('b', {}, text)));
      return;
    }
    fill(box, ...keys.map((k) => {
      const e = S.engines[k];
      const st = !e ? 'none' : e.state === 'ok' ? 'ok' : e.state === 'error' ? 'bad' : 'busy';
      const frac = !e ? 0 : (e.state === 'ok' || e.state === 'error') ? 1 : Math.max(0, Math.min(1, e.frac || 0));
      const spin = st === 'busy' && !(frac > 0.01 && frac < 1);
      const txt = !e ? 'waiting' : e.state === 'ok' ? 'ready' : e.state === 'error' ? 'error' : (frac > 0.01 && frac < 1 ? Math.round(frac * 100) + '%' : 'loading');
      const ring = sv('svg', { class: 'ring', viewBox: '0 0 16 16', 'aria-hidden': 'true' },
        sv('circle', { class: 'trk', cx: 8, cy: 8, r: R }),
        sv('circle', { class: 'val', cx: 8, cy: 8, r: R, 'stroke-dasharray': C.toFixed(2), 'stroke-dashoffset': (C * (1 - (spin ? 0.3 : frac))).toFixed(2) }));
      const title = e && e.summary ? `${hLabel(k)} model: ${e.summary.jobName}. ${e.text}` : (e ? `${hLabel(k)} model: ${e.text}` : `${hLabel(k)} model: loads when needed`);
      return h('span', { class: `chip ${st}${spin ? ' spin' : ''}`, title, style: hStyle(k) }, ring, h('b', {}, k === 'sq' ? 'Status quo' : Planning.horizon(k).short), h('span', { class: 'st' }, txt));
    }));
  }

  // ================================================================ sewer: models, engines and catchments
  // Sewer models are kept in the model library with kind 'sewer', one per treatment works catchment. Each is read once from its
  // model file into a compact network (stored as an asset) and analysed in its own worker when a request or the Sewer view needs it.
  S.sewerModels = [];
  S.sewerEngines = {};
  const SEWER_CELL = 250; // m, the grid that records where a model has pipes (finds the model for a site without loading it)
  class SewerEngine {
    constructor(doc) {
      this.doc = doc; this.state = 'idle'; this.text = ''; this.queue = []; this.geo = null; this.summary = null; this.base = null;
      this.worker = new Worker('js/sewer-worker.js');
      this.worker.onmessage = (e) => { const q = this.queue.shift(); if (!q) return; if (e.data.type === 'error') q.reject(new Error(e.data.message)); else q.resolve(e.data); };
      this.worker.onerror = (e) => { this.state = 'error'; this.text = 'The sewer engine failed to start'; const q = this.queue.shift(); if (q) q.reject(new Error(e.message || 'worker error')); };
    }
    call(msg, transfer) { return new Promise((resolve, reject) => { this.queue.push({ resolve, reject }); this.worker.postMessage(msg, transfer || []); }); }
    parse(bytes) { const b = bytes.slice().buffer; return this.call({ type: 'parse', bytes: b }, [b]); }
    async load(model, overlays) {
      this.state = 'busy'; this.text = 'Analysing the status quo';
      const r = await this.call({ type: 'load', model, overlays: overlays || [], opts: sewerOpts() });
      this.geo = r.geo; this.summary = r.summary; this.base = r.base; this.validation = r.validation; this.state = 'ok'; this.text = 'Ready';
      return r;
    }
    analyse(site, dev, exclude) { return this.call({ type: 'analyse', site, dev, exclude }); }
    terminate() { try { this.worker.terminate(); } catch (e) { /* ignore */ } this.state = 'closed'; for (const q of this.queue.splice(0)) q.reject(new Error('the sewer model was reloaded')); }
  }
  /** analysis settings: the spare capacity a pipe must keep, infiltration and time step */
  function sewerOpts() {
    const s = S.settings.sewer || {};
    // the time step and infiltration follow the model file (as calibrated when it was added) unless set here
    return { spare: (Number.isFinite(num(s.sparePct)) ? num(s.sparePct) : 5) / 100, infil: Number.isFinite(num(s.infil)) ? num(s.infil) : undefined, dtMin: num(s.dtMin) > 0 ? num(s.dtMin) : undefined };
  }
  /**
   * The two capacity lines of the sewer checks, as shares of a pipe's full-bore capacity:
   *  limit   the peak flow beyond which a pipe is insufficient (the final letters call a pipe insufficient once less than about 5 % is spare)
   *  design  the masterplan's design line (30 % kept spare): pipes between the two are sufficient but tight
   * spare: the allowance the stored ratios were computed with (results keep their own)
   */
  function sewerBands(spare) {
    const s = S.settings.sewer || {};
    const sp = Number.isFinite(spare) ? spare : sewerOpts().spare;
    const design = (Number.isFinite(num(s.designSparePct)) ? num(s.designSparePct) : 30) / 100;
    const limit = 1 - sp, dline = Math.min(limit, 1 - design);
    return { spare: sp, limit, design: dline, designSpare: design, warnRatio: limit > 0 ? dline / limit : 0.85 };
  }
  /** whether a request's response covers the sewer: as ticked; otherwise yes where the town has a sewer model and the response is still open */
  const sewerWanted = (req) => typeof req.includeSewer === 'boolean' ? req.includeSewer : (S.sewerModels.some(m => m.town === (req.town || S.town) && m.active !== false && m.assetId) && !['approved', 'sent'].includes(stageOf(req)));
  const townSewerModels = (town = S.town) => S.sewerModels.filter(m => m.town === town && m.active !== false && m.assetId)
    .sort((a, b) => String(a.catchment || a.label).localeCompare(String(b.catchment || b.label)));
  /** the town's sewer models by how close their networks are to a site (0 m: the site is in a cell the model covers) */
  function sewerModelsAt(lat, lon, town = S.town) {
    const out = [];
    for (const m of townSewerModels(town)) {
      const [x, y] = Geo.toTM(lat, lon, m.cm || townCm());
      let d = Infinity;
      const ix = Math.floor(x / SEWER_CELL), iy = Math.floor(y / SEWER_CELL);
      const cells = m.cells || [];
      if (cells.length) {
        for (const c of cells) { const [cx, cy] = c.split(',').map(Number); const dd = Math.max(0, Math.hypot(Math.max(0, Math.abs(cx - ix) - 0.5), Math.max(0, Math.abs(cy - iy) - 0.5)) * SEWER_CELL); if (dd < d) { d = dd; if (!d) break; } }
      } else if (m.bbox) {
        const [x0, y0, x1, y1] = m.bbox;
        d = Math.hypot(Math.max(0, x0 - x, x - x1), Math.max(0, y0 - y, y - y1));
      }
      out.push({ m, d, x, y });
    }
    return out.sort((a, b) => a.d - b.d);
  }
  /** requests approved for a sewer model's catchment since the model was made: added to its network as contributors */
  function sewerOverlays(m) {
    const t0 = m.modelDate || m.uploadedAt || '';
    const out = [];
    for (const r of townRequests()) {
      const sr = r.sewerResults;
      if (!sr || sr.modelId !== m._id || !sr.connection) continue;
      if (!['approved', 'sent'].includes(stageOf(r))) continue;
      const at = (r.approval && r.approval.at) || r.updatedAt || '';
      if (t0 && at && at < t0) continue;
      const d = sr.devFlow || {};
      if (!(d.adwfKld > 0)) continue;
      out.push({ id: r._id, node: sr.connection.id, uh: d.uh, kld: d.adwfKld, label: r.requestNo || r.devName || '' });
    }
    return out;
  }
  const sewerSig = (m) => JSON.stringify([m._id, m.assetId, sewerOpts(), sewerOverlays(m).map(o => [o.id, o.node, o.kld])]);
  const sewerText = new Map();
  /** the loaded engine of a sewer model (downloads and analyses it the first time) */
  async function sewerEngineFor(m) {
    const sig = sewerSig(m);
    let e = S.sewerEngines[m._id];
    if (e && e.sig === sig && e.ready) return e.ready;
    if (e) e.terminate();
    e = new SewerEngine(m); e.sig = sig;
    S.sewerEngines[m._id] = e;
    e.ready = (async () => {
      e.state = 'busy'; e.text = 'Downloading the model';
      let data = sewerText.get(m.assetId);
      if (!data) {
        const res = await fetch('/_blob/' + m.assetId);
        if (!res.ok) throw new Error('sewer model file not found (' + res.status + ')');
        data = await res.json();
        sewerText.set(m.assetId, data);
      }
      await e.load(data, sewerOverlays(m));
      return e;
    })();
    e.ready.catch((err) => { e.state = 'error'; e.text = err.message; });
    return e.ready;
  }
  /** close the engines of another town or of models that left the library */
  function pruneSewerEngines() {
    const keep = new Set(townSewerModels().map(m => m._id));
    for (const id of Object.keys(S.sewerEngines)) if (!keep.has(id)) { S.sewerEngines[id].terminate(); delete S.sewerEngines[id]; }
  }

  // ---------------------------------------------------------------- treatment works catchments (sewer masterplans)
  const wwtwKey = (s) => String(s || '').toLowerCase().replace(/\b(wwtw|wwtp|works|waste ?water|treatment|plant|status quo|sq|v\d+.*|ca|model)\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
  /** the masterplan's treatment works of a town, with any figures the engineer changed under Settings */
  function townCatchments(town = S.town) {
    const base = (typeof Catchments !== 'undefined' ? Catchments.sewer : []).filter(c => c.town === town);
    const over = (S.settings.wwtw || {});
    return base.map(c => Object.assign({}, c, over[c.key] || {}));
  }
  /** the masterplan catchment of a treatment works name (an outfall name, a model name or a letter's wording) */
  function catchmentByName(name, town = S.town) {
    const k = wwtwKey(name);
    if (!k) return null;
    const list = townCatchments(town);
    return list.find(c => wwtwKey(c.wwtw) === k) || list.find(c => { const ck = wwtwKey(c.wwtw); return ck && (k.includes(ck) || ck.includes(k)); }) || null;
  }
  /** the catchment whose masterplan suburbs include a suburb */
  function catchmentBySuburb(suburb, town = S.town) {
    const s = String(suburb || '').toLowerCase().trim();
    if (s.length < 3) return null;
    const list = townCatchments(town);
    return list.find(c => (c.suburbs || []).some(x => String(x).toLowerCase() === s)) ||
      list.find(c => (c.suburbs || []).some(x => { const t = String(x).toLowerCase(); return t.length > 3 && (t.includes(s) || s.includes(t.replace(/\(.*?\)/g, '').trim())); })) || null;
  }
  /** a sewer model's catchment */
  const catchmentOfModel = (m) => (m && (catchmentByName(m.catchment) || catchmentByName(m.label) || catchmentByName(m.fileName))) || null;
  /** flows the requests in this workbench add to a catchment: approved (committed) and pending */
  function catchmentRequests(c, town = S.town) {
    const out = { approved: [], pending: [] };
    for (const r of S.requests.filter(x => !x.town || x.town === town)) {
      const sr = r.sewerResults;
      const name = (sr && sr.wwtw) || (r.response && r.response.sewer && r.response.sewer.catchment) || '';
      const cc = name ? catchmentByName(name, town) : null;
      if (!cc || cc.key !== c.key) continue;
      const kl = sr && sr.devFlow ? sr.devFlow.adwfKld : sewerKld(r);
      const k = stageOf(r);
      (k === 'approved' || k === 'sent' ? out.approved : out.pending).push({ r, kld: Number.isFinite(kl) ? kl : 0 });
    }
    return out;
  }
  /** a request's average dry weather flow (kl/day): as given, else from the water demand and the land use's sewer share */
  function sewerKld(r) {
    const cs = calcSewer(r);
    if (Number.isFinite(num(r.sewer && r.sewer.adwfKld)) && num(r.sewer.adwfKld) > 0) return num(r.sewer.adwfKld);
    if (Number.isFinite(cs.adwf) && cs.adwf > 0) return cs.adwf;
    const w = calcWater(r);
    if (!(w.aaddUsed > 0)) return NaN;
    const u = uhFor(r);
    return w.aaddUsed * (Number.isFinite(u.aaddPct) && u.aaddPct > 0 ? u.aaddPct : 60) / 100;
  }
  /** the unit hydrograph for a request's land use (Red Book numbering) */
  function uhFor(r, list) {
    // a stored list may lack the ordinates (older model records): take them from the Red Book by number
    const full = (u) => {
      if (!u || (Array.isArray(u.ord) && u.ord.length === 24)) return u;
      const rb = Sewer.RED_BOOK.find(x => x.id === Number(u.id)) || Sewer.RED_BOOK[13];
      const o = Object.assign({}, rb, { id: u.id });
      if (u.name) o.name = u.name;
      if (u.peak > 0) { o.peak = u.peak; o.leak = Number(u.leak) || 0; if (Number.isFinite(Number(u.aaddPct))) o.aaddPct = Number(u.aaddPct); }
      return o;
    };
    const uhs = (list && list.length ? list : Sewer.RED_BOOK).map(full);
    // the MMM models number their own seven hydrographs (1 HRes, 2 MRes, 3 LRes, 4 business, 5 industrial, 6 large users,
    // 7 day schools, plus 16 students); other files follow the Red Book's numbering
    const mmm = uhs.some(u => /hres|mres|lres|high income|middle income|low income/i.test(String(u.name || '')));
    const RB2MMM = { 16: 16, 8: 7, 10: 5, 9: 4, 7: 4, 11: 4, 15: 6, 12: 1, 6: 2, 5: 2, 4: 3, 3: 2, 2: 1, 1: 1, 14: 2 };
    const pick = (id) => { const k = mmm ? (RB2MMM[id] || 2) : id; return uhs.find(u => Number(u.id) === k) || Sewer.RED_BOOK.find(u => u.id === id); };
    if (r.sewer && r.sewer.uh) { const u = uhs.find(x => String(x.id) === String(r.sewer.uh)); if (u) return u; }
    const t = `${r.devType || ''} ${r.zoningFuture || ''} ${r.zoningAppliedLabel || ''} ${r.description || ''} ${(r.water && r.water.unitType) || ''} ${(r.sewer && r.sewer.unitType) || ''}`.toLowerCase();
    if (/student|bed\b|beds\b|hostel|commune/.test(t)) return pick(16);
    if (/school|educat|creche|crèche|child ?care|universit|college/.test(t)) return pick(8);
    if (/industr|warehouse|factory|logistic|workshop|storage/.test(t)) return pick(10);
    if (/church|worship|clinic|hospital|institut|municipal|community facility|government/.test(t)) return pick(9);
    if (/business|commerc|retail|office|shop|mall|filling|service station|hotel|guest|restaurant/.test(t)) return pick(7);
    if (/mixed|multi/.test(t)) return pick(11);
    if (/agric|small ?hold|holding|plot|farm/.test(t)) return pick(12);
    if (/flat|apartment|residential ?(3|4)|res ?(3|4)|high density/.test(t)) return pick(6);
    if (/town ?house|cluster|group|residential ?2|res ?2|sectional/.test(t)) return pick(5);
    if (/low.?income|rdp|subsid|informal|breaking new ground|bng/.test(t)) return pick(4);
    if (/medium density/.test(t)) return pick(3);
    if (/residential|dwelling|house|erven|erf/.test(t)) return pick(2);
    return pick(14);
  }
  const isCommercialUH = (u) => !!u && /business|commerc|mixed|multipurpose/i.test(String(u.name || ''));
  const isResidentialUH = (u) => !!u && /resid|hres|mres|lres|housing|flat|student|agric/i.test(String(u.name || ''));

  // ================================================================ maps: shared helpers
  const STAGES = [['received', 'Received'], ['analysed', 'Analysed'], ['approved', 'Approved'], ['sent', 'Sent']];
  const STAGE_COLORS = { received: '#8a99a3', analysed: '#e0a100', approved: '#2e9e5b', sent: '#2f6db5' };
  const VALVE_NAMES = { PRV: 'Pressure reducing valve', PSV: 'Pressure sustaining valve', PBV: 'Pressure breaker valve', FCV: 'Flow control valve', TCV: 'Throttle control valve', GPV: 'General purpose valve', PCV: 'Positional control valve' };
  const LINK_TYPES = ['Pipe with check valve', 'Pipe', 'Pump', 'PRV', 'PSV', 'PBV', 'FCV', 'TCV', 'GPV', 'PCV'];
  const mapStyle = () => NetMapLib.STYLES[S.mapStyle] || NetMapLib.STYLES.scada;
  function makeMap(cv, key, scen) {
    const m = new NetMapLib.NetMap(cv, { style: S.mapStyle });
    m.key = key; m.scen = scen;
    m.onStyle = (name) => setMapStyle(name);
    m.tooltip = (hit) => mapTooltip(m, hit);
    S.maps[key] = m;
    return m;
  }
  /** point a map at a horizon's engine: geometry, zone field, shared zone colours and layers (keepView: stay on the same area) */
  function bindMap(m, hk, e, keepView) {
    m.scen = hk;
    m.zoneField = hk === 'sq' ? 'zone' : 'fzone';
    if (m.geo !== e.geo) {
      const view = keepView ? (m.geo ? Object.assign({}, m.view) : m._lastView) : null;
      m.setGeometry(e.geo, symbolsOf(e)); m.setHighlight(null);
      if (view && view.s) { m.view = view; }
    }
    m._cat = null;
    m.zonePalette = zonePalette().of(hk);
    m.setData(engineMapData(e));
    m.setLayers(S.mapLayers);
  }
  function setMapStyle(name) {
    if (!NetMapLib.STYLES[name]) return;
    S.mapStyle = name; lsSet('caw.mapStyle', name);
    for (const m of Object.values(S.maps)) if (m.styleName !== name) m.setStyle(name);
    const nw = $('#netWrap'); if (nw) nw.dataset.mapStyle = name;
    refreshLegends();
  }
  const symbolsOf = (e) => ({ tanks: e.summary.tanks, valves: e.summary.valves, pumps: e.summary.pumps });
  /** name of the reservoir complex (or tank) behind a traced source index; cached per engine */
  function srcName(e, s) {
    if (!e._srcNames) e._srcNames = new Map();
    let n = e._srcNames.get(s);
    if (n === undefined) { const id = e.geo.ids[s]; const c = complexOf(e.summary, id); n = c ? c.name : tankName(e.summary, id); e._srcNames.set(s, n); }
    return n;
  }
  function complexOf(summary, tankId) { return (summary.complexes || []).find(c => c.tanks.includes(tankId)) || null; }
  function tankName(summary, id) { const t = summary.tanks.find(t => t.id === id); return t ? t.name : id; }
  /** colour data for a map of this engine: baseline pressures, supply trace, velocities, flows, static pressures */
  function engineMapData(e) {
    if (!e || !e.geo) return null;
    if (!e._mapData || e._mapData.base !== e.base) {
      const data = {};
      if (e.base) {
        data.pmin = e.base.pmin; data.pmax = e.base.pmax; data.dom = e.base.dom; data.vmax = e.base.vmax; data.qavg = e.base.qavg;
        data.sourceName = (s) => srcName(e, s);
      }
      if (e.staticHead) { const st = new Float32Array(e.geo.nN); for (let i = 0; i < e.geo.nN; i++) st[i] = e.staticHead[i] - e.geo.elev[i]; data.static = st; }
      e._mapData = { base: e.base, data };
    }
    e._mapData.data.crit = { minPressure: S.settings.minPressure, recStatic: S.settings.recStatic, maxStatic: S.settings.maxStatic };
    return e._mapData.data;
  }
  function refreshMapData(hk) {
    const e = S.engines[hk];
    for (const m of Object.values(S.maps)) if ((m.scen || 'sq') === hk && m.geo && e && m.geo === e.geo) m.setData(engineMapData(e));
    refreshLegends();
  }
  /** a node's zone in a model: the planning models keep their zones in the future-zone field */
  const zoneAt = (g, i, hk) => (hk !== 'sq' ? (g.fzone && g.fzone[i]) || g.zone[i] : g.zone[i] || (g.fzone && g.fzone[i])) || '';
  const zoneKey = (z) => String(z || '').toLowerCase().replace(/reservoir|zone|tower|\bno\.?\s*\d+|\d+/g, '').replace(/[^a-z]+/g, ' ').trim();
  /** the zone layer whose colours a horizon's maps follow: the town's status quo or future zone layer coloured by zone name */
  function zoneLayerFor(hk) {
    const role = hk === 'sq' ? 'zones' : 'zones-future';
    return townLayers().filter(l => l.kind === 'polygon' && layerRole(l) === role && l.colorField && l.colorMap && Object.keys(l.colorMap).length && (l.fields || []).includes(l.colorField))
      .sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || '')))[0] || null;
  }
  /** a zone layer's features, or null while they load (the palette is built again when they arrive) */
  function zoneLayerData(l) {
    if (!l) return null;
    if (!S.zoneLyr) S.zoneLyr = new Map();
    const got = S.zoneLyr.get(l._id);
    if (got) return typeof got === 'string' ? null : got;
    S.zoneLyr.set(l._id, 'loading');
    loadLayer(l).then(d => { S.zoneLyr.set(l._id, d); S.zonePal = null; zonePalette(); refreshLegends(); }).catch(() => S.zoneLyr.set(l._id, 'failed'));
    return null;
  }
  /**
   * Zone colours for every horizon's maps. Where the town's zone layers carry the masterplan drawings' colours (a colour per
   * zone name), each model zone takes the colour of the drawn zone most of its nodes lie in: the status quo maps follow the
   * status quo drawing and the future maps the future drawing. Pipes need a stronger shade than an area fill, so each
   * colour gets a line shade for the light and the dark map style, and a zone whose shade comes too close to a neighbour's
   * is moved in lightness. Zones without a drawing colour take one from the map palette, the same on every horizon, chosen
   * to differ clearly from their neighbours.
   */
  function zonePalette() {
    const list = HKEYS.map(k => [k, S.engines[k]]).filter(([, e]) => e && e.geo);
    const src = { sq: zoneLayerFor('sq'), fu: zoneLayerFor('long') };
    const sig = (l) => l ? `${l._id}:${l.colorField}:${JSON.stringify(l.colorMap)}:${zoneLayerData(l) ? 'ready' : 'wait'}` : '-';
    const key = list.map(([k, e]) => k + ':' + e.geo.nN).join('|') + '#' + sig(src.sq) + '#' + sig(src.fu);
    if (S.zonePal && S.zonePal.key === key) return S.zonePal;
    // zone sizes (pipe length) and neighbours (zones meeting at a pipe), per horizon and over all horizons
    const size = new Map(), adj = new Map(), perH = {};
    const link = (A, x, y) => { if (!x || !y || x === y) return; if (!A.has(x)) A.set(x, new Set()); if (!A.has(y)) A.set(y, new Set()); A.get(x).add(y); A.get(y).add(x); };
    for (const [k, e] of list) {
      const g = e.geo, sz = new Map(), ad = new Map();
      for (let l = 0; l < g.nL; l++) {
        if (g.ltype[l] === 2) continue;
        const za = zoneAt(g, g.from[l], k), zb = zoneAt(g, g.to[l], k), z = za || zb;
        if (z) { size.set(z, (size.get(z) || 0) + (g.len[l] || 1)); sz.set(z, (sz.get(z) || 0) + (g.len[l] || 1)); }
        if (za && zb && za !== zb) { link(adj, za, zb); link(ad, za, zb); }
      }
      // zones side by side on the map count as neighbours too, even where no pipe joins them (400 m cells of their nodes)
      const cell = 400, cells = new Map();
      for (let i = 0; i < g.nN; i++) {
        const z = zoneAt(g, i, k);
        if (!z) continue;
        const key = Math.floor(g.x[i] / cell) * 100003 + Math.floor(g.y[i] / cell);
        let s = cells.get(key);
        if (!s) cells.set(key, s = new Set());
        s.add(z);
      }
      for (const [key, s] of cells) {
        const near = [s, cells.get(key + 1), cells.get(key + 100003 - 1), cells.get(key + 100003), cells.get(key + 100003 + 1)];
        for (const a of s) for (const t of near) if (t) for (const b of t) if (a !== b) { link(adj, a, b); link(ad, a, b); }
      }
      perH[k] = { size: sz, adj: ad };
    }
    // the map palette's colours for zones without a drawing colour (shared by all horizons)
    const pal = NetMapLib.STYLES.drawing.pal, dpal = NetMapLib.STYLES.scada.pal;
    const dE = NetMapLib.deltaE;
    const dist = (k, j) => Math.min(dE(pal[k], pal[j]), dE(dpal[k] || '#888888', dpal[j] || '#888888'));
    const used = new Array(pal.length).fill(0), idx = new Map();
    for (const name of [...size.keys()].sort((x, y) => size.get(y) - size.get(x))) {
      const nb = [];
      for (const o of adj.get(name) || []) { const j = idx.get(o); if (j !== undefined) nb.push(j); }
      let best = 0, bestScore = -Infinity;
      for (let k = 0; k < pal.length; k++) {
        let dmin = 200;
        for (const j of nb) dmin = Math.min(dmin, dist(k, j));
        const score = (dmin < 30 ? dmin - 200 : Math.min(dmin, 70)) - 45 * used[k] - k * 0.3;
        if (score > bestScore) { bestScore = score; best = k; }
      }
      used[best]++;
      idx.set(name, best);
    }
    // per horizon: drawing colours where there are any, line shades kept apart between neighbours
    const byH = {};
    for (const [k, e] of list) {
      const zl = k === 'sq' ? src.sq : src.fu, zd = zl ? zoneLayerData(zl) : null;
      const drawn = zd ? drawingZoneColors(k, e.geo, zl, zd) : { fill: new Map(), polys: new Map() };
      const { size: sz, adj: ad } = perH[k];
      const light = new Map(), dark = new Map();
      for (const z of [...sz.keys()].sort((x, y) => sz.get(y) - sz.get(x))) {
        const nbs = [...(ad.get(z) || [])].filter(o => light.has(o));
        const score = ([cl, cd]) => { let s = 200; for (const o of nbs) s = Math.min(s, dE(cl, light.get(o)), dE(cd, dark.get(o))); return s; };
        const off = drawn.fill.get(z);
        const j = idx.get(z);
        const cands = off ? [0, -12, 12, -22, 22].map(dl => [NetMapLib.lineShade(off, false, dl), NetMapLib.lineShade(off, true, dl)])
          : [[pal[j], dpal[j]], ...pal.map((c, q) => [c, dpal[q]])];
        let best = cands[0], bs = score(cands[0]);
        for (let q = 1; q < cands.length && bs < 18; q++) { const s = score(cands[q]); if (s > bs + 0.5) { best = cands[q]; bs = s; } }
        light.set(z, best[0]); dark.set(z, best[1]);
      }
      byH[k] = { light, dark, fill: drawn.fill, polys: drawn.polys, drawing: drawn.fill.size > 0, layer: zl && zd ? zl.name : '' };
    }
    const empty = { light: new Map(), dark: new Map(), fill: new Map(), polys: new Map(), drawing: false, layer: '' };
    const byKey = new Map([...idx.keys()].map(n => [zoneKey(n), n]));
    S.zonePal = { key, idx,
      /** the colours of one horizon's maps */
      of: (hk) => byH[hk] || (hk !== 'sq' && (byH.long || byH.medium || byH.short)) || byH.sq || empty,
      /** the model zone a zone named in another source stands for (a zone layer, a report): exact name first, then the same name without numbers */
      match: (name) => { if (!name) return null; if (idx.has(name)) return name; const k = zoneKey(name); if (byKey.has(k)) return byKey.get(k); for (const [kk, n] of byKey) if (k && kk && (k.startsWith(kk) || kk.startsWith(k))) return n; return null; } };
    for (const m of Object.values(S.maps)) { m.zonePalette = S.zonePal.of(m.scen || 'sq'); m._cat = null; m.draw && m.geo && m.draw(); }
    return S.zonePal;
  }
  /**
   * The drawing colour of each zone of a model: the zone layer's colour of the drawn zone that most of the zone's nodes lie in
   * (a sample of up to 160 nodes per zone), or of the drawn zone with the same name; and the drawn zones each model zone covers.
   */
  function drawingZoneColors(hk, g, zl, zd) {
    const fill = new Map(), polys = new Map();
    const fi = (zd.fields || []).indexOf(zl.colorField);
    if (fi < 0) return { fill, polys };
    const nameOf = (f) => (f.a && f.a[fi] !== null && f.a[fi] !== undefined ? String(f.a[fi]).trim() : '');
    const colorOf = (nm) => (zl.colorMap || {})[nm] || null;
    const cm = cmOf(hk), lcm = zd.cm || cm;
    const conv = lcm === cm ? (x, y) => [x, y] : (x, y) => { const [lat, lon] = Geo.fromTM(x, y, cm); return Geo.toTM(lat, lon, lcm); };
    const nodes = new Map();
    for (let i = 0; i < g.nN; i++) { if (g.type[i] !== 0) continue; const z = zoneAt(g, i, hk); if (!z) continue; let a = nodes.get(z); if (!a) nodes.set(z, a = []); a.push(i); }
    const names = [...new Set(zd.feats.map(nameOf).filter(Boolean))];
    for (const [z, arr] of nodes) {
      const step = Math.max(1, Math.floor(arr.length / 160));
      const cnt = new Map();
      let n = 0;
      for (let j = 0; j < arr.length; j += step) {
        const i = arr[j];
        n++;
        const [x, y] = conv(g.x[i], g.y[i]);
        for (const f of zd.feats) {
          const b = f.b;
          if (x < b[0] || x > b[2] || y < b[1] || y > b[3] || !Library.pointInRings(x, y, f.r)) continue;
          const nm = nameOf(f);
          if (nm) cnt.set(nm, (cnt.get(nm) || 0) + 1);
          break;
        }
      }
      const ranked = [...cnt].sort((a, b) => b[1] - a[1]);
      if (ranked.length && ranked[0][1] >= 0.3 * n && colorOf(ranked[0][0])) {
        fill.set(z, colorOf(ranked[0][0]));
        polys.set(z, new Set(ranked.filter(([, c]) => c >= 0.2 * n).map(([nm]) => nm)));
        continue;
      }
      const kz = zoneKey(z);
      const nm = names.find(x => x === z) || names.find(x => kz && zoneKey(x) === kz);
      if (nm && colorOf(nm)) { fill.set(z, colorOf(nm)); polys.set(z, new Set([nm])); }
    }
    return { fill, polys };
  }
  function tankKind(t) {
    const k = String(t.type || '').toUpperCase();
    if (k === 'BULK' || (!(t.area > 0) && !(t.volumeMl > 0))) return 'Bulk supply';
    if (k === 'TOWER') return 'Water tower';
    if (k === 'SUMP') return 'Sump';
    return 'Reservoir';
  }
  /** simulated water level of a tank (m above its floor) from the baseline run */
  function tankLevels(e, m, t) {
    const b = e.base;
    if (!b || !b.tankSeries || !b.tankSeries.length || !Number.isFinite(t.bottom) || !m.idIndex) return null;
    const i = m.idIndex.get(t.id);
    const j = i === undefined ? -1 : (b.tanks || []).indexOf(i);
    if (j < 0) return null;
    const pts = b.tankSeries.map(([tt, hd]) => [tt, hd[j] - t.bottom]);
    let lo = Infinity, hi = -Infinity;
    for (const [, v] of pts) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return Number.isFinite(lo) ? { pts, lo, hi, minLevel: t.minLevel, maxLevel: t.maxLevel } : null;
  }
  /** what a map element is, for tooltips and the information card */
  function describeHit(e, hit, m) {
    if (!e || !e.geo || !hit || !m || !m.geo) return null;
    const g = e.geo, b = e.base, hk = m.scen || 'sq';
    const rows = [];
    const add = (k, v) => { if (v === undefined || v === null || v === '' || (typeof v === 'number' && !Number.isFinite(v))) return; rows.push([k, String(v)]); };
    const nodeAt = (id) => { const i = m.idIndex.get(id); return i === undefined ? -1 : i; };
    if (hit.kind === 'tank') {
      const t = hit.t, kind = tankKind(t);
      const cx = complexOf(e.summary, t.id);
      if (t.volumeMl) add('Capacity', `${fmt(t.volumeMl, t.volumeMl >= 10 ? 0 : 1)} Mℓ`);
      if (Number.isFinite(t.bottom) && Number.isFinite(t.maxLevel)) add(kind === 'Bulk supply' ? 'Supply head' : 'Top water level', `${fmt(t.bottom + t.maxLevel, 1)} m`);
      if (Number.isFinite(t.bottom) && Number.isFinite(t.minLevel) && kind !== 'Bulk supply') add('Bottom water level', `${fmt(t.bottom + t.minLevel, 1)} m`);
      if (cx && cx.tanks.length > 1) add('Complex', `${cx.name}: ${cx.tanks.length} tanks, ${fmt(cx.volumeMl, 1)} Mℓ`);
      add('Zone', t.zone);
      const lv = kind === 'Bulk supply' ? null : tankLevels(e, m, t);
      if (lv) add('Simulated level', `${fmt(lv.lo, 1)}–${fmt(lv.hi, 1)} m`);
      if (t.mpItem) add('Masterplan item', t.mpItem);
      return { eyebrow: kind + (t.planned ? ', planned' : ''), title: t.name || t.id, rows, spark: lv, at: [t.x, t.y], zoom: 700 };
    }
    if (hit.kind === 'pump') {
      const s = hit.s;
      add('Pumps', `${s.pumps.length}, ${s.on} in service`);
      for (const p of s.pumps.slice(0, 6)) {
        const l = m.lidIndex.get(p.id);
        const q = b && b.qavg && l !== undefined ? b.qavg[l] : NaN;
        const duty = p.points && p.points.length ? p.points[Math.floor((p.points.length - 1) / 2)] : null;
        add(`Pump ${p.id}`, p.off ? 'out of service' : [Number.isFinite(q) ? `${fmt(q, 1)} ℓ/s average` : '', duty ? `duty ${fmt0(duty[0])} ℓ/s at ${fmt0(duty[1])} m` : ''].filter(Boolean).join(', ') || 'in service');
      }
      const iTo = nodeAt(s.pumps[0].to);
      if (iTo >= 0) add('Delivers into', zoneAt(g, iTo, hk));
      return { eyebrow: 'Pump station', title: s.name, rows, at: [s.x, s.y], zoom: 400 };
    }
    if (hit.kind === 'valve') {
      const v = hit.v, t = String(v.type || '').toUpperCase();
      const set = Number.isFinite(v.tsimSetting) ? v.tsimSetting : v.setting;
      const l = m.lidIndex.get(v.id);
      const iTo = nodeAt(v.to);
      if (t === 'PRV' || t === 'PSV' || t === 'PBV') add('Setting', `${fmt(set, 1)} m`);
      else if (t === 'FCV') add('Setting', `${fmt(set, 1)} ℓ/s`);
      else add('Setting', Number.isFinite(set) ? fmt(set, 1) : '');
      if (t === 'PRV' && iTo >= 0 && Number.isFinite(set)) add('Outlet grade line', `${fmt(g.elev[iTo] + set, 1)} m`);
      if (v.diameter) add('Diameter', `${fmt0(v.diameter)} mm`);
      if (l !== undefined) add('Status', g.status[l] === 0 ? 'Closed' : 'Active');
      if (b && b.qavg && l !== undefined) add('Average flow', `${fmt(Math.abs(b.qavg[l]), 1)} ℓ/s`);
      if (b && iTo >= 0) add('Outlet pressure', `${fmt0(b.pmin[iTo])}–${fmt0(b.pmax[iTo])} m`);
      add('Zone', v.zone || (iTo >= 0 ? zoneAt(g, iTo, hk) : ''));
      const sym = (m.valveSyms || []).find(x => x.v === v || x.v.id === v.id);
      return { eyebrow: VALVE_NAMES[t] || 'Valve', title: v.name || `${t || 'Valve'} ${v.id}`, rows, at: sym ? [sym.x, sym.y] : null, zoom: 250, link: l };
    }
    if (hit.kind === 'closed') {
      const l = hit.l, info = (g.linkInfo && g.linkInfo[l]) || {};
      const a = g.from[l], c = g.to[l];
      const za = zoneAt(g, a, hk), zb = zoneAt(g, c, hk);
      add('Pipe', g.lids[l]); add('Diameter', `${fmt0(info.d0 || g.diam[l])} mm`);
      if (za && zb && za !== zb) add('Between zones', `${za} and ${zb}`); else add('Zone', za || zb);
      add('Material', info.material); add('Comment', info.comment);
      return { eyebrow: 'Closed valve on a zone boundary', title: info.name || `Closed pipe ${g.lids[l]}`, rows, link: l, at: [(g.x[a] + g.x[c]) / 2, (g.y[a] + g.y[c]) / 2], zoom: 250 };
    }
    if (hit.kind === 'feature') {
      const L = hit.layer, f = hit.f;
      (L.fields || []).forEach((fl, i) => {
        const v = f.a && f.a[i];
        if (v === null || v === undefined || String(v).trim() === '') return;
        if (L.blankZero && L.blankZero.includes(fl) && Number(v) === 0) return; // 0 stands for "not recorded" in these fields
        add((L.aliases && L.aliases[fl]) || fl, String(v).trim());
      });
      const r0 = f.r[0];
      if (L.kind === 'polygon' || L.kind === 'line') {
        const it = L.planItem ? L.planItem(f) : null;
        if (it) { add('Masterplan horizon', hLabel(it.horizon) || 'Backlog'); add('Masterplan demand', `${fmtN(it.demandKld)} kℓ/day`); }
        return { eyebrow: L.name, title: (L.label && L.label(f)) || L.name, rows, at: [(f.b[0] + f.b[2]) / 2, (f.b[1] + f.b[3]) / 2], zoom: Math.max(300, (f.b[2] - f.b[0]) * 0.7, (f.b[3] - f.b[1]) * 0.7), feature: true };
      }
      const [lat, lon] = Geo.fromTM(r0[0], r0[1], cmOf(hk));
      if (L.symbol === 'valve') {
        const nc = nearestClosed(e, r0[0], r0[1], 400);
        const pipe = nc && nc.d <= BV_MATCH_M ? null : nearestLinkAny(e, r0[0], r0[1], BV_MATCH_M);
        add('In the model', nc && nc.d <= BV_MATCH_M ? `closed ${linkDesc(g, nc.l)}, ${fmt0(nc.d)} m away`
          : (pipe ? `open ${linkDesc(g, pipe.l)}, ${fmt0(pipe.d)} m away` : `no model pipe within ${BV_MATCH_M} m (main not modelled)`) + (nc ? `; nearest closed link ${fmt0(nc.d)} m` : ''));
      } else if (b && m.nearestNode) {
        const n = m.nearestNode(r0[0], r0[1], (i) => g.type[i] === 0);
        if (n && n.d < CP_MATCH_M) {
          const lo = b.pmin[n.i] < -1 ? 'no supply' : fmt0(b.pmin[n.i]);
          add('Model pressure', `${lo} to ${fmt0(b.pmax[n.i])} m (node ${g.ids[n.i]}, ${fmt0(n.d)} m away)`);
          if (L.symbol === 'target') { add('Lowest at', hhmm(b.tmin[n.i])); add('Model ground level', `${fmt(g.elev[n.i], 1)} m`); }
        }
      }
      add('Coordinates', `${lat.toFixed(5)}, ${lon.toFixed(5)}`);
      const kindName = L.symbol === 'valve' ? 'Boundary valve' : L.symbol === 'target' ? 'Critical point' : '';
      return { eyebrow: kindName && !new RegExp(kindName, 'i').test(L.name) ? `${kindName}, ${L.name}` : L.name, title: (L.label && L.label(f)) || L.name, rows, at: [r0[0], r0[1]], zoom: 300 };
    }
    if (hit.kind === 'marker') {
      const r = S.requests.find(x => x._id === hit.m.id);
      if (!r) return null;
      const w = calcWater(r), res = r.results || {};
      add('Development', r.devName); add('Erf', r.erf);
      add('Demand', Number.isFinite(w.aaddUsed) ? `${fmt(w.aaddUsed, 1)} kℓ/day` : '');
      if (res.supply) add('Supply zone', (res.supply.current || '–') + (res.supply.future && res.supply.future !== res.supply.current ? ' to ' + res.supply.future : ''));
      for (const c of requestChecks(r)) if (c.ok !== undefined) add(c.k, `${c.v}, ${c.ok ? 'sufficient' : 'short'}`);
      return { eyebrow: `Request, ${stageLabel(stageOf(r)).toLowerCase()}`, title: r.requestNo || 'Request', rows, request: r._id, at: [hit.m.x, hit.m.y], zoom: 400 };
    }
    if (hit.kind === 'node') {
      const i = hit.i;
      add('Elevation', `${fmt(g.elev[i], 1)} m${g.estEl[i] ? ' (estimated)' : ''}`);
      if (g.aadd[i]) add('Demand (AADD)', `${fmt(g.aadd[i], 2)} ℓ/s`);
      if (b) { add('Pressure min / max', `${fmt(b.pmin[i], 1)} / ${fmt(b.pmax[i], 1)} m`); add('Lowest at', hhmm(b.tmin[i])); }
      if (e.staticHead) add('Static, zero demand', `${fmt(e.staticHead[i] - g.elev[i], 1)} m`);
      add('Zone', zoneAt(g, i, hk));
      if (b && b.dom && b.dom[i] >= 0) add('Supplied from', `${srcName(e, b.dom[i])} (${Math.round(100 * b.share[i])}%)`);
      return { eyebrow: g.type[i] === 0 ? 'Junction' : g.type[i] === 1 ? 'Supply node' : 'Tank node', title: g.ids[i], rows, node: i, at: [g.x[i], g.y[i]], zoom: 200 };
    }
    if (hit.kind === 'link') {
      const l = hit.l, info = (g.linkInfo && g.linkInfo[l]) || {};
      add('Diameter', `${fmt0(info.d0 || g.diam[l])} mm`); add('Length', `${fmt0(g.len[l])} m`);
      add('Material', info.material);
      add('Zone', (hk === 'sq' ? info.zone : info.fzone || info.zone) || zoneAt(g, g.from[l], hk));
      if (b && b.vmax) add('Peak velocity', `${fmt(b.vmax[l], 2)} m/s`);
      if (b && b.qavg) add('Average flow', `${fmt(Math.abs(b.qavg[l]), 2)} ℓ/s`);
      add('Status', g.status[l] === 0 ? 'Closed' : info.exists === 0 ? 'Planned' : 'Open');
      add('Masterplan item', info.mp); add('Name', info.name); add('Comment', info.comment);
      // masterplan works drawn along this pipe (e.g. the masterplan drawings' pipelines by phase)
      const mid = linkMid(m, l);
      if (mid) for (const L of S.mapLayers) {
        if (L.kind !== 'line' || L.role !== 'pipelines' || !layerOnHorizon(L, hk)) continue;
        const near = Library.featuresAt(L, mid[0], mid[1], 6)[0];
        if (!near) continue;
        const ci = (L.fields || []).indexOf(L.colorField);
        const cat = ci >= 0 && near.f.a && near.f.a[ci] ? String(near.f.a[ci]).trim() : '';
        const lab = L.label ? L.label(near.f) : '';
        add(L.name, [cat, lab && lab !== info.mp ? `item ${lab}` : ''].filter(Boolean).join(', ') || 'along this pipe');
      }
      const a = g.from[l], c = g.to[l];
      return { eyebrow: info.exists === 0 ? 'Planned pipe' : (LINK_TYPES[g.ltype[l]] || 'Pipe'), title: g.lids[l], rows, link: l, at: [(g.x[a] + g.x[c]) / 2, (g.y[a] + g.y[c]) / 2], zoom: Math.max(150, Math.min(1500, g.len[l])) };
    }
    return null;
  }
  /** the point halfway along a model link */
  function linkMid(m, l) {
    const pts = m.linkPoints(l), n = pts.length / 2;
    let total = 0;
    for (let k = 1; k < n; k++) total += Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
    let acc = 0;
    for (let k = 1; k < n; k++) {
      const sl = Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
      if (acc + sl >= total / 2) { const t = sl ? (total / 2 - acc) / sl : 0; return [pts[2 * k - 2] + t * (pts[2 * k] - pts[2 * k - 2]), pts[2 * k - 1] + t * (pts[2 * k + 1] - pts[2 * k - 1])]; }
      acc += sl;
    }
    return n ? [pts[0], pts[1]] : null;
  }
  function mapTooltip(m, hit) {
    const d = describeHit(S.engines[m.scen || 'sq'], hit, m);
    return d ? { title: d.title, sub: d.eyebrow, rows: d.rows.slice(0, 6) } : null;
  }

  // ---- legends
  function categoryCounts(m, e, mode, inView) {
    if (!m || !m.geo || !m.lbox) return [];
    const g = m.geo, lb = m.lbox, d = m.data || {};
    let vx0 = -Infinity, vx1 = Infinity, vy0 = -Infinity, vy1 = Infinity;
    if (inView && m.w) { const v = m.view; vx0 = v.cx - m.w / 2 / v.s; vx1 = v.cx + m.w / 2 / v.s; vy0 = v.cy - m.h / 2 / v.s; vy1 = v.cy + m.h / 2 / v.s; }
    const acc = new Map();
    if (mode === 'supply' && !d.dom) return [];
    const cc = m.mode === mode && m._catColors ? m._catColors() : null;
    const cats = cc ? cc.linkCat : null;
    if (!cats) return [];
    const blank = { supply: '(no supply)', material: '(not recorded)' }[mode] || '(no zone)';
    for (let l = 0; l < g.nL; l++) {
      if (g.ltype[l] > 1 || g.status[l] === 0) continue;
      if (lb[4 * l + 2] < vx0 || lb[4 * l] > vx1 || lb[4 * l + 3] < vy0 || lb[4 * l + 1] > vy1) continue;
      const name = cats[l] === null || cats[l] === '' ? blank : cats[l];
      const o = acc.get(name);
      if (o) o.n += g.len[l] || 1; else acc.set(name, { n: g.len[l] || 1, l, raw: cats[l] });
    }
    return [...acc.entries()].sort((x, y) => y[1].n - x[1].n).map(([name, o]) => [name, (cc.colors && cc.colors.get(o.raw)) || m.linkColor(o.l), o.raw]);
  }
  function legendSymbols(st) {
    const I = (...kids) => sv('svg', { class: 'lsw', viewBox: '-2 -2 24 20', width: 24, height: 20, 'aria-hidden': 'true', style: `background:${st.bg};border-radius:4px` }, ...kids);
    const wave = 'M5.5 6.6q1.5-1.4 3 0t3 0 3 0M5.5 10.2q1.5-1.4 3 0t3 0 3 0';
    const bow = 'M3.5 4.4v7.2L10 8zM16.5 4.4v7.2L10 8z';
    const hex = 'M10 1.6l5.6 3.2v6.4L10 14.4l-5.6-3.2V4.8z';
    const edge = st.casing;
    return [
      ['Reservoir', I(sv('rect', { x: 3, y: 2.5, width: 14, height: 11, rx: 2.5, fill: st.tankFill, stroke: st.tankStroke, 'stroke-width': 1.3 }), sv('path', { d: wave, fill: 'none', stroke: st.water, 'stroke-width': 1.2, 'stroke-linecap': 'round' }))],
      ['Planned reservoir', I(sv('rect', { x: 3, y: 2.5, width: 14, height: 11, rx: 2.5, fill: 'none', stroke: st.tankStroke, 'stroke-width': 1.3, 'stroke-dasharray': '2.4 1.6' }), sv('path', { d: wave, fill: 'none', stroke: st.tankStroke, 'stroke-width': 1.1, 'stroke-linecap': 'round' }))],
      ['Water tower', I(sv('path', { d: 'M10 9v5.2M6.8 14.4h6.4', stroke: st.tankStroke, 'stroke-width': 1.6, 'stroke-linecap': 'round', fill: 'none' }), sv('path', { d: 'M3.6 1.8h12.8l-3 7.2H6.6z', fill: st.towerFill, stroke: st.tankStroke, 'stroke-width': 1.2, 'stroke-linejoin': 'round' }))],
      ['Bulk supply', I(sv('path', { d: hex, fill: st.bulk, stroke: edge, 'stroke-width': 1 }), sv('text', { x: 10, y: 10.9, 'text-anchor': 'middle', 'font-size': 7.6, 'font-weight': 800, 'font-family': 'Barlow, sans-serif', fill: st.dark ? '#061016' : '#ffffff' }, 'B'))],
      ['Pump station', I(sv('circle', { cx: 10, cy: 8, r: 6.2, fill: st.pump, stroke: edge, 'stroke-width': 1 }), sv('path', { d: 'M14 8l-6.2 3.6V4.4z', fill: st.dark ? '#1a1206' : '#ffffff' }))],
      ['Pumps off', I(sv('circle', { cx: 10, cy: 8, r: 6.2, fill: st.dark ? '#14232d' : '#ffffff', stroke: st.pumpOff, 'stroke-width': 1.5 }), sv('path', { d: 'M14 8l-6.2 3.6V4.4z', fill: st.pumpOff }))],
      ['PRV', I(sv('path', { d: bow, fill: st.prv, stroke: edge, 'stroke-width': 0.8 }), sv('path', { d: 'M10 8V3.2', stroke: st.prv, 'stroke-width': 1.3 }), sv('rect', { x: 8, y: 0.4, width: 4, height: 3.4, fill: st.prv }))],
      ['FCV / TCV', I(sv('path', { d: bow, fill: st.fcv, stroke: edge, 'stroke-width': 0.8 }), sv('path', { d: 'M10 8V3.2', stroke: st.fcv, 'stroke-width': 1.3 }), sv('rect', { x: 8, y: 0.4, width: 4, height: 3.4, fill: st.fcv }))],
      ['Closed valve', I(sv('path', { d: bow, fill: st.closedValve, stroke: edge, 'stroke-width': 1.2 }))],
      ['Planned pipe', I(sv('path', { d: 'M1 8h18', stroke: st.pipe, 'stroke-width': 2.6, 'stroke-dasharray': '5 3', fill: 'none' }))],
      ['Closed pipe', I(sv('path', { d: 'M1 8h18', stroke: st.closed, 'stroke-width': 2, 'stroke-dasharray': '3 3', fill: 'none' }))],
      ['Flow direction', I(sv('path', { d: 'M1 8h18', stroke: st.pipe, 'stroke-width': 2.6, fill: 'none' }), sv('path', { d: 'M14 8l-6 3.4 1.6-3.4-1.6-3.4z', fill: st.dark ? '#04121a' : '#ffffff', stroke: st.arrow, 'stroke-width': 0.9 }))]
    ];
  }
  /** legend for a map's colour mode; in the zone modes a zone can be picked to show it on its own */
  function legendFor(m, e, mode, opts = {}) {
    const st = mapStyle();
    const out = [];
    const sw = (c) => h('i', { style: { background: c } });
    const li = (c, t) => h('div', { class: 'li' }, sw(c), h('span', {}, t));
    const crit = { minPressure: S.settings.minPressure, recStatic: S.settings.recStatic, maxStatic: S.settings.maxStatic };
    const max = opts.max || 14;
    const waiting = (e && !e.base) ? h('div', { class: 'li muted' }, 'baseline simulation still running…') : null;
    if (mode === 'zone' || mode === 'supply' || mode === 'material') {
      const items = categoryCounts(m, e, mode, opts.inView);
      const title = { zone: m.scen && m.scen !== 'sq' ? `Zones, ${hLabel(m.scen).toLowerCase()}` : 'Distribution zones', supply: 'Supplied from', material: 'Pipe material' }[mode];
      out.push(h('div', { class: 'lh' }, title + (opts.inView ? ' in view' : '')));
      if (mode === 'zone' && m.zonePalette && m.zonePalette.drawing && m.zonePalette.layer) out.push(h('div', { class: 'li muted hintline' }, `Colours of ${m.zonePalette.layer}`));
      if (mode === 'supply' && waiting) out.push(waiting);
      const pickable = mode === 'zone' && opts.pick;
      for (const [name, col, raw] of items.slice(0, max)) {
        if (!pickable) { out.push(li(col, name)); continue; }
        const on = m.focusCat === raw;
        out.push(h('button', { type: 'button', class: 'li pick' + (on ? ' on' : '') + (m.focusCat !== undefined && m.focusCat !== null && !on ? ' dim' : ''), 'aria-pressed': String(on), title: on ? 'Show all zones' : `Show ${name} on its own`,
          onclick: () => { m.focusCat = on ? null : raw; m.draw(); if (opts.onPick) opts.onPick(m.focusCat); } }, sw(col), h('span', {}, name)));
      }
      if (items.length > max) out.push(h('div', { class: 'li muted' }, `and ${items.length - max} more`));
    } else if (mode === 'diameter') {
      const c = st.diam;
      out.push(h('div', { class: 'lh' }, 'Pipe diameter'), li(c[4], '450 mm and larger'), li(c[3], '250–449 mm'), li(c[2], '150–249 mm'), li(c[1], '100–149 mm'), li(c[0], 'under 100 mm'));
    } else if (mode === 'velocity') {
      const c = st.vel;
      out.push(h('div', { class: 'lh' }, 'Peak velocity'));
      if (waiting) out.push(waiting);
      out.push(li(c[5], 'over 3 m/s'), li(c[4], '2–3 m/s'), li(c[3], '1–2 m/s'), li(c[2], '0.5–1 m/s'), li(c[1], '0.1–0.5 m/s'), li(c[0], 'under 0.1 m/s'));
    } else {
      const c = st.press;
      out.push(h('div', { class: 'lh' }, { pmin: 'Lowest pressure', pmax: 'Highest pressure', static: 'Static pressure, zero demand' }[mode] || 'Pressure'));
      if (waiting && mode !== 'static') out.push(waiting);
      out.push(li(c[5], `over ${crit.maxStatic} m`), li(c[4], `${crit.recStatic}–${crit.maxStatic} m`), li(c[3], `${crit.minPressure}–${crit.recStatic} m`), li(c[2], `${crit.minPressure / 2}–${crit.minPressure} m`), li(c[1], `0–${crit.minPressure / 2} m`), li(c[0], 'below 0 m (no supply)'));
    }
    if (opts.symbols !== false) out.push(h('div', { class: 'lh' }, 'Symbols'), h('div', { class: 'cols' }, ...legendSymbols(st).map(([t, ic]) => h('div', { class: 'li' }, ic, h('span', {}, t)))));
    return out;
  }
  function refreshLegends() { refreshReqLegend(); refreshNetLegend(); }
  /** swatch for a reference layer drawn on the map's own background */
  function layerSwatch(kind, style, col, onPage) {
    const st = onPage ? NetMapLib.STYLES[(document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)) ? 'scada' : 'drawing'] : mapStyle();
    const c = st.dark ? NetMapLib.mix(col, '#ffffff', 0.38) : col;
    const I = (...kids) => sv('svg', { class: 'lsw', viewBox: '-2 -2 24 20', width: 24, height: 20, 'aria-hidden': 'true', style: `background:${st.bg};border-radius:4px` }, ...kids);
    if (kind === 'point' && style === 'valve') return I(sv('path', { d: 'M3.5 4.4v7.2L10 8zM16.5 4.4v7.2L10 8z', fill: c, stroke: st.casing, 'stroke-width': 1 }));
    if (kind === 'point' && style === 'target') return I(sv('circle', { cx: 10, cy: 8, r: 4.2, fill: 'none', stroke: c, 'stroke-width': 1.6 }), sv('path', { d: 'M2.5 8h4.3M13.2 8h4.3M10 0.5v4.3M10 11.2v4.3', stroke: c, 'stroke-width': 1.4, 'stroke-linecap': 'round' }));
    if (kind === 'point') return I(sv('path', { d: 'M10 2.5l5.5 5.5-5.5 5.5L4.5 8z', fill: c, stroke: st.casing, 'stroke-width': 1.2 }));
    if (kind === 'dots') return I(...[[5, 5], [10, 4], [14, 7], [7, 10], [12, 11], [16, 12], [4, 13]].map(([px, py]) => sv('rect', { x: px - 1.3, y: py - 1.3, width: 2.6, height: 2.6, fill: c })));
    if (kind === 'line' && style === 'band') return I(sv('path', { d: 'M2 8h16', stroke: c, 'stroke-width': 7, 'stroke-opacity': 0.55, 'stroke-linecap': 'round', fill: 'none' }), sv('path', { d: 'M1 8h18', stroke: st.pipe, 'stroke-width': 1.6, fill: 'none' }));
    if (kind === 'line') return I(sv('path', { d: 'M1 8h18', stroke: NetMapLib.lineShade(col, st.dark), 'stroke-width': 2.4, 'stroke-dasharray': '5 3', fill: 'none' }));
    const outline = style === 'outline' || style === 'dashed';
    return I(sv('rect', { x: 2.5, y: 2.5, width: 15, height: 11, rx: 1.5, fill: outline ? 'none' : c, 'fill-opacity': outline ? null : 0.32, stroke: NetMapLib.lineShade(col, st.dark), 'stroke-width': outline ? 2 : 1.3, 'stroke-dasharray': style === 'dashed' ? '4 2.5' : null }));
  }
  /** which maps draw a layer, in words, when it is not every map */
  function horizonsText(hz) {
    if (!hz) return '';
    if (hz.length === 1 && hz[0] === 'sq') return 'status quo maps';
    if (!hz.includes('sq') && HKEYS.filter(k => k !== 'sq').every(k => hz.includes(k))) return 'future maps';
    return listJoin(hz.map(k => hLabel(k).toLowerCase())) + ' maps';
  }
  /** the town's layers with their tick boxes; hk: the horizon of the map the legend belongs to */
  function layerLegend(hk) {
    const layers = townLayers();
    if (!layers.length) return [];
    const out = [h('div', { class: 'lh' }, 'Map layers')];
    // grouped as in the library; a group with nothing switched on is folded to one line
    S.legendOpen = S.legendOpen || {};
    for (const [group] of Planning.ROLE_GROUPS) {
      const inGroup = layers.map((l, k) => [l, k]).filter(([l]) => Planning.roleGroup(layerRole(l)) === group);
      if (!inGroup.length) continue;
      const nOn = inGroup.filter(([l]) => layerVisible(l)).length;
      const open = S.legendOpen[group] !== undefined ? S.legendOpen[group] : nOn > 0;
      out.push(h('button', { class: 'lg' + (open ? ' open' : ''), type: 'button', 'aria-expanded': String(open), onclick: () => { S.legendOpen[group] = !open; refreshNetLegend(); } },
        h('span', { class: 'tri' }), h('span', { class: 'grow' }, group), h('span', { class: 'muted' }, `${nOn}/${inGroup.length}`)));
      if (!open) continue;
      for (const [l, k] of inGroup) {
        const on = layerVisible(l);
        const col = l.color || LAYER_COLORS[k % LAYER_COLORS.length];
        const hz = layerHorizons(l), here = !hz || hz.includes(hk || 'sq');
        const sty = l.kind === 'point' ? layerSymbol(l) : l.lineStyle || l.style;
        out.push(h('label', { class: 'li lyr' + (here ? '' : ' away'), title: (on ? 'Hide this layer on your maps' : 'Show this layer on your maps') + (hz ? `; drawn on the ${horizonsText(hz)}` : '') },
          h('input', { type: 'checkbox', checked: on, onchange: (e) => setLayerVisible(l, e.target.checked) }), layerSwatch(l.kind, sty, col), h('span', {}, l.name, here ? null : h('span', { class: 'muted' }, ` (${horizonsText(hz)})`))));
        if (on && here) {
          const L = S.mapLayers.find(x => x.id === l._id);
          if (L && (l.colorField || L.autoColors)) for (const [v, c, n] of layerCategories(L).slice(0, 8)) out.push(h('div', { class: 'li sub' }, layerSwatch(l.kind, sty, c || col), h('span', {}, `${v} (${n})`)));
        }
      }
    }
    return out;
  }
  /** sparkline of a tank's simulated level with its top and bottom water levels */
  function levelSpark(lv) {
    const st = mapStyle();
    const W = 300, H = 76, pl = 2, pr = 2, pt = 8, pb = 15;
    const t1 = lv.pts[lv.pts.length - 1][0] || 1;
    const top = Math.max(lv.hi, Number.isFinite(lv.maxLevel) ? lv.maxLevel : lv.hi);
    const bot = Math.min(lv.lo, Number.isFinite(lv.minLevel) ? lv.minLevel : lv.lo, 0);
    const X = (t) => pl + (W - pl - pr) * t / t1, Y = (v) => pt + (H - pt - pb) * (1 - (v - bot) / Math.max(0.01, top - bot));
    const line = lv.pts.map(([t, v], k) => `${k ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
    const col = st.dark ? st.water : st.accent;
    const kids = [sv('path', { d: `${line}L${X(t1).toFixed(1)} ${Y(bot).toFixed(1)}L${X(0).toFixed(1)} ${Y(bot).toFixed(1)}Z`, fill: col, 'fill-opacity': 0.18 }),
      sv('path', { d: line, fill: 'none', stroke: col, 'stroke-width': 1.8, 'stroke-linejoin': 'round' })];
    for (const [v, t] of [[lv.maxLevel, 'TWL'], [lv.minLevel, 'BWL']]) {
      if (!Number.isFinite(v) || (t === 'BWL' && v <= 0)) continue;
      kids.push(sv('line', { x1: pl, x2: W - pr, y1: Y(v), y2: Y(v), stroke: 'currentColor', 'stroke-opacity': 0.5, 'stroke-dasharray': '4 3' }), sv('text', { x: W - pr, y: Y(v) - 3, 'text-anchor': 'end' }, t));
    }
    const days = t1 / 86400, stepH = days > 2.5 ? 24 : days > 1.2 ? 12 : 6;
    for (let hr = 0; hr * 3600 <= t1 + 1; hr += stepH) kids.push(sv('text', { x: Math.min(W - 14, Math.max(8, X(hr * 3600))), y: H - 3, 'text-anchor': 'middle' }, days > 2.5 ? `d${hr / 24 + 1}` : `${String(hr % 24).padStart(2, '0')}h`));
    return sv('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Simulated water level between ${fmt(lv.lo, 1)} and ${fmt(lv.hi, 1)} m` }, ...kids);
  }

  // ================================================================ library data: documents and map layers
  const LAYER_COLORS = ['#9c6644', '#6a4c93', '#2d6a4f', '#b5179e', '#386641', '#bc4749', '#3a86ff', '#8d6e63'];
  const DOC_KINDS = ['Water masterplan', 'Sewer masterplan', 'Condition assessment', 'Spatial development framework', 'Other report'];
  const inTown = (d) => (!d.town || d.town === S.town) && d.active !== false;
  function townDocs() { return [...S.docs, ...S.localDocs].filter(inTown); }
  function townLayers() { return [...S.layers, ...S.localLayers].filter(inTown); }
  const canStore = () => !!S.caps.assets && !!S.caps.db;
  function loadDocText(d) {
    if (S.docText.has(d._id)) return S.docText.get(d._id);
    const p = (async () => {
      if (typeof d.text === 'string') return { id: d._id, title: d.title, text: d.text, kind: d.kind };
      const r = await fetch('/_blob/' + d.textAssetId);
      if (!r.ok) throw new Error('document text not found (' + r.status + ')');
      return { id: d._id, title: d.title, text: await r.text(), kind: d.kind };
    })();
    S.docText.set(d._id, p);
    p.catch(() => S.docText.delete(d._id));
    return p;
  }
  async function townDocTexts() {
    const out = [];
    for (const d of townDocs()) { if (isDemandDoc(d)) continue; try { out.push(await loadDocText(d)); } catch (e) { /* unavailable */ } }
    return out;
  }
  function loadLayer(l) {
    if (S.layerData.has(l._id)) return S.layerData.get(l._id);
    const p = (async () => {
      if (l.data) return l.data;
      const chunks = [];
      for (const id of l.chunks || []) {
        const r = await fetch('/_blob/' + id);
        if (!r.ok) throw new Error('layer data not found (' + r.status + ')');
        chunks.push(await r.json());
      }
      if (!chunks.length) throw new Error('layer has no data');
      return Library.decodeLayer(chunks);
    })();
    S.layerData.set(l._id, p);
    p.catch(() => S.layerData.delete(l._id));
    return p;
  }
  /** what a layer is for (set in the library, otherwise guessed from its name and fields) */
  const layerRole = (l) => l.role || Planning.guessRole(l.name, l.fields, l.kind);
  /** the field that holds a feature's name or category, for layers coloured automatically */
  function autoField(l, fields) {
    const role = layerRole(l);
    const pick = (re) => fields.find(f => re.test(f));
    if (role === 'sdf') return pick(/^(item|item_?no|ref|sdf_?id|id_?no)$/i) || pick(/phase|horizon|term|priority/i) || pick(/land_?use|landuse|zoning|use|category|spc|type/i) || null;
    if (role === 'zones' || role === 'zones-future') return pick(/res_?zone|zone_?name|^zone$|^name$|reservoir/i) || null;
    return null;
  }
  let layerSeq = 0;
  async function refreshMapLayers() {
    const seq = ++layerSeq;
    const list = [];
    for (const [k, l] of townLayers().entries()) {
      if (!layerVisible(l)) continue;
      try {
        const d = await loadLayer(l);
        const color = l.color || LAYER_COLORS[k % LAYER_COLORS.length];
        if (d.kind === 'dots') {
          const q = l.colorField ? d.fields.indexOf(l.colorField) : -1;
          list.push({ id: l._id, kind: 'dots', n: d.n, x: d.x, y: d.y, codes: d.codes, nf: d.nf, fields: d.fields, cats: d.cats, color, name: l.name, aliases: l.fieldAliases || null,
            colorIdx: q, dotColors: q >= 0 ? d.cats[q].map(v => statusColor(l, v)) : [] });
          continue;
        }
        const colorOf = layerColorFn(l, d);
        const role = layerRole(l), fields = d.fields || l.fields || [];
        const zone = role === 'zones' || role === 'zones-future';
        const ni = zone ? fields.indexOf(l.colorField || autoField(l, fields)) : -1;
        const wi = l.widthField ? fields.indexOf(l.widthField) : -1;
        list.push({ id: l._id, kind: d.kind, feats: d.feats, fields, color, name: l.name, symbol: layerSymbol(l), role,
          label: layerLabelFn(l, d), colorOf, autoColors: !!(colorOf && !l.colorField), colorField: l.colorField || (colorOf ? autoField(l, fields) : null),
          style: l.style || 'fill', tint: !!l.tint, aliases: l.fieldAliases || null, blankZero: l.blankZero || null, planItem: planItemFn(l, d),
          horizons: layerHorizons(l), zone, nameOf: ni >= 0 ? (f) => (f.a && f.a[ni] !== null && f.a[ni] !== undefined ? String(f.a[ni]).trim() : '') : null,
          lineStyle: l.lineStyle || null, widthOf: wi >= 0 ? (f) => num(f.a && f.a[wi]) || 200 : null, fillAlpha: Number.isFinite(l.fillOpacity) ? l.fillOpacity : NaN });
      } catch (e) { /* skip */ }
    }
    if (seq !== layerSeq) return;
    S.mapLayers = list;
    for (const m of Object.values(S.maps)) m.setLayers(list);
    refreshFindList();
    refreshNetLegend();
  }
  /** colours for common status values, used when a layer is coloured by a status-like field */
  const STATUS_HUES = { commissioned: '#2e9e5b', recommissioned: '#2f6db5', decommissioned: '#8a99a3', unknown: '#e0a100', 'not inspected': '#e4572e',
    existing: '#2e9e5b', active: '#2e9e5b', proposed: '#e0a100', planned: '#e0a100', new: '#2f6db5', abandoned: '#8a99a3' };
  /** how a point layer is drawn: boundary valves as valves, critical / monitoring points as targets */
  function layerSymbol(l) {
    if (l.kind !== 'point') return null;
    if (l.symbol) return l.symbol;
    const role = layerRole(l);
    return role === 'bv' ? 'valve' : role === 'cp' ? 'target' : 'diamond';
  }
  /** a layer's colour for one attribute value: the layer's own colours first, then planning colours, status colours and a stable hash */
  function statusColor(l, v) {
    const map = l.colorMap || {}, key = v === null || v === undefined ? '' : String(v).trim();
    if (map[key]) return map[key];
    const role = layerRole(l);
    if (role === 'sdf' || role === 'phda' || role === 'integration' || role === 'nodes') {
      const hz = Planning.itemHorizon(key);
      if (hz) return Planning.horizon(hz).color;
      const c = Planning.sdfColor(key);
      if (c) return c;
    }
    return STATUS_HUES[key.toLowerCase()] || (key ? NetMapLib.hashColor(key) : map[''] || null);
  }
  function layerColorFn(l, d) {
    const fields = d.fields || l.fields || [];
    if (l.colorField) {
      const k = fields.indexOf(l.colorField);
      return k < 0 ? null : (f) => statusColor(l, f.a ? f.a[k] : null);
    }
    const role = layerRole(l);
    if (l.autoColor === false) return null;
    if (role === 'zones' || role === 'zones-future') {
      // distribution zones without colours of their own take the colours of the zones on the network maps
      const k = fields.indexOf(autoField(l, fields)), hk = role === 'zones' ? 'sq' : 'long';
      if (k < 0) return null;
      return (f) => { const zp = S.zonePal || zonePalette(); const n = zp.match(f.a && f.a[k]); return n ? zp.of(hk).light.get(n) : null; };
    }
    if (role === 'sdf') {
      const af = autoField(l, fields), k = fields.indexOf(af);
      if (k < 0) return null;
      return (f) => statusColor(l, f.a ? f.a[k] : null);
    }
    return null;
  }
  /** for SDF development areas carrying masterplan item numbers: the masterplan's entry for a feature */
  function planItemFn(l, d) {
    if (layerRole(l) !== 'sdf') return null;
    const fields = d.fields || [];
    const k = fields.findIndex((f, i) => d.feats.slice(0, 200).some(x => x.a && Planning.itemHorizon(x.a[i])));
    if (k < 0) return null;
    return (f) => { const it = f.a && f.a[k] ? String(f.a[k]).trim().toUpperCase() : ''; const plan = S.planCache && S.planCache.plan; return (plan && plan.developments.find(x => x.item === it)) || (Planning.itemHorizon(it) ? { item: it, horizon: Planning.itemHorizon(it), demandKld: NaN } : null); };
  }
  /**
   * Masterplan works by item number, from the pipelines layers that carry item numbers and a category (the drawings' legend:
   * critical, status quo backlog, short-, medium- or long-term supply, future upgrade): item → categories, longest first.
   */
  async function mpWorksIndex() {
    const acc = new Map();
    for (const l of townLayers()) {
      if (layerRole(l) !== 'pipelines' || !l.colorField) continue;
      let d;
      try { d = await loadLayer(l); } catch (e) { continue; }
      if (d.kind !== 'line') continue;
      const fields = d.fields || [];
      const ii = fields.findIndex(f => /^(item|item_?no|mp_?item)$/i.test(f)), ci = fields.indexOf(l.colorField), li = fields.findIndex(f => /^length/i.test(f));
      if (ii < 0 || ci < 0) continue;
      for (const f of d.feats) {
        const it = f.a && f.a[ii] ? String(f.a[ii]).trim() : '', cat = f.a && f.a[ci] ? String(f.a[ci]).trim() : '';
        if (!it || !cat) continue;
        let o = acc.get(it);
        if (!o) acc.set(it, o = new Map());
        o.set(cat, (o.get(cat) || 0) + (li >= 0 ? num(f.a[li]) || 0 : 1));
      }
    }
    return new Map([...acc].map(([it, o]) => [it, [...o].sort((a, b) => b[1] - a[1]).map(([c]) => c)]));
  }
  /** distinct values of a layer's colour field with their colours and counts (for legends) */
  function layerCategories(L) {
    if (L && L.kind === 'dots') return L.colorIdx >= 0 ? Library.dotCounts(L, L.colorIdx).map(([v, n]) => [v || '(not recorded)', L.dotColors[L.cats[L.colorIdx].indexOf(v)], n]) : [];
    if (!L || !L.colorOf) return [];
    const k = (L.fields || []).indexOf(L.colorField);
    const acc = new Map();
    for (const f of L.feats) { const v = k >= 0 && f.a && f.a[k] !== null && f.a[k] !== undefined && String(f.a[k]).trim() ? String(f.a[k]).trim() : '(not recorded)'; const o = acc.get(v); if (o) o.n++; else acc.set(v, { n: 1, c: L.colorOf(f) || L.color }); }
    return [...acc.entries()].sort((a, b) => b[1].n - a[1].n).map(([v, o]) => [v, o.c, o.n]);
  }
  /** feature label for a reference layer: its name-like field(s), if any */
  function layerLabelFn(l, d) {
    const fields = d.fields || l.fields || [];
    let want = Array.isArray(l.labelFields) ? l.labelFields : l.labelField ? [l.labelField] : null;
    if (!want) { const f = fields.find(x => /^(name|naam|label|title|suburb|township|area_?name|zone_?name|res_?zone|phda_?name|item)$/i.test(x)); want = f ? [f] : null; }
    const idx = (want || []).map(f => fields.indexOf(f)).filter(k => k >= 0);
    if (!idx.length) return null;
    const suffix = l.labelSuffix || '';
    const show = (v) => typeof v === 'number' ? v.toLocaleString('en-ZA') : String(v).trim();
    if (l.labelMode === 'first') {
      const fmtv = l.labelFormat || {};
      return (f) => {
        for (const k of idx) {
          const v = f.a && f.a[k];
          if (v === null || v === undefined || String(v).trim() === '' || v === 0 || v === '0') continue;
          return (fmtv[fields[k]] || '{v}').replace('{v}', show(v)) + suffix;
        }
        return '';
      };
    }
    return (f) => { const t = idx.map(k => (f.a && f.a[k] !== null && f.a[k] !== undefined) ? show(f.a[k]) : '').filter(Boolean).join(', ').slice(0, 48); return t ? t + suffix : ''; };
  }
  /**
   * the horizons whose maps draw a layer (null: every map). The status quo zones belong to the status quo maps and the future
   * zones to the future maps, unless the layer says otherwise.
   */
  function layerHorizons(l) {
    if (Array.isArray(l.horizons) && l.horizons.length) return l.horizons.slice();
    const role = layerRole(l);
    return role === 'zones' ? ['sq'] : role === 'zones-future' ? HKEYS.filter(k => k !== 'sq') : null;
  }
  const layerOnHorizon = (L, hk) => !L.horizons || L.horizons.includes(hk || 'sq');
  /** a viewer's own choice of which layers to show wins over the layer's shared default */
  function layerVisible(l) { return Object.prototype.hasOwnProperty.call(S.layerVis, l._id) ? !!S.layerVis[l._id] : l.show !== false; }
  function setLayerVisible(l, on) { S.layerVis = Object.assign({}, S.layerVis, { [l._id]: !!on }); lsSet('caw.layerVis', S.layerVis); refreshMapLayers(); }

  // ---- model geometry helpers for the checks (closed links, nearest pipe or junction)
  /** closed links of a model (zone-boundary pipes and closed valves, not pumps) with their geometry; cached per model */
  function closedLinks(e) {
    if (e._closed && e._closed.geo === e.geo) return e._closed.list;
    const g = e.geo, list = [];
    for (let l = 0; l < g.nL; l++) {
      if (g.status[l] !== 0 || g.ltype[l] === 2) continue;
      const a = g.from[l], b = g.to[l];
      const pts = [g.x[a], g.y[a]];
      for (let v = g.vstart[l]; v < g.vstart[l + 1]; v++) pts.push(g.verts[2 * v], g.verts[2 * v + 1]);
      pts.push(g.x[b], g.y[b]);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < pts.length; k += 2) { x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]); y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]); }
      list.push({ l, pts, b: [x0, y0, x1, y1] });
    }
    e._closed = { geo: e.geo, list };
    return list;
  }
  const segDistXY = (px, py, x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy; let t = L ? ((px - x1) * dx + (py - y1) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)); };
  function nearestClosed(e, x, y, maxD) {
    let best = null;
    for (const c of closedLinks(e)) {
      if (x < c.b[0] - maxD || x > c.b[2] + maxD || y < c.b[1] - maxD || y > c.b[3] + maxD) continue;
      for (let k = 0; k + 3 < c.pts.length; k += 2) { const d = segDistXY(x, y, c.pts[k], c.pts[k + 1], c.pts[k + 2], c.pts[k + 3]); if (d <= maxD && (!best || d < best.d)) best = { l: c.l, d }; }
    }
    return best;
  }
  function nearestJunction(e, x, y, maxD) {
    const g = e.geo; let bi = -1, bd = maxD;
    for (let i = 0; i < g.nN; i++) { if (g.type[i] !== 0) continue; const dx = g.x[i] - x; if (dx > bd || dx < -bd) continue; const d = Math.hypot(dx, g.y[i] - y); if (d < bd) { bd = d; bi = i; } }
    return bi >= 0 ? { i: bi, d: bd } : null;
  }
  /** grid of every model link except pumps, for "is there a model pipe here" questions; cached per model */
  function linkIndex(e) {
    if (e._lidx && e._lidx.geo === e.geo) return e._lidx;
    const g = e.geo, cell = 100, cells = new Map();
    for (let l = 0; l < g.nL; l++) {
      if (g.ltype[l] === 2) continue;
      const a = g.from[l], b = g.to[l];
      const pts = [g.x[a], g.y[a]];
      for (let v = g.vstart[l]; v < g.vstart[l + 1]; v++) pts.push(g.verts[2 * v], g.verts[2 * v + 1]);
      pts.push(g.x[b], g.y[b]);
      for (let k = 0; k + 3 < pts.length; k += 2) {
        // the segment is filed under the cells of points every half cell along it (queries look one cell further)
        const seg = [l, pts[k], pts[k + 1], pts[k + 2], pts[k + 3]];
        const n = Math.max(1, Math.ceil(Math.hypot(pts[k + 2] - pts[k], pts[k + 3] - pts[k + 1]) / (cell / 2)));
        let last = '';
        for (let t = 0; t <= n; t++) {
          const key = Math.floor((pts[k] + (pts[k + 2] - pts[k]) * t / n) / cell) + ',' + Math.floor((pts[k + 1] + (pts[k + 3] - pts[k + 1]) * t / n) / cell);
          if (key === last) continue;
          last = key;
          const list = cells.get(key);
          if (!list) cells.set(key, [seg]); else if (list[list.length - 1] !== seg) list.push(seg);
        }
      }
    }
    e._lidx = { geo: e.geo, cell, cells };
    return e._lidx;
  }
  /** the nearest model link (any status) within maxD m */
  function nearestLinkAny(e, x, y, maxD) {
    const { cell, cells } = linkIndex(e), r = Math.ceil((maxD + cell / 2) / cell);
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    let best = null;
    for (let ix = cx - r; ix <= cx + r; ix++) for (let iy = cy - r; iy <= cy + r; iy++) {
      const list = cells.get(ix + ',' + iy);
      if (!list) continue;
      for (const s of list) { const d = segDistXY(x, y, s[1], s[2], s[3], s[4]); if (d <= maxD && (!best || d < best.d)) best = { l: s[0], d }; }
    }
    return best;
  }
  /** short description of a model link: a boundary valve is modelled as a 1 m dummy pipe of very large diameter */
  const isValveLink = (g, l) => { const d0 = ((g.linkInfo && g.linkInfo[l]) || {}).d0 || g.diam[l]; return g.ltype[l] <= 1 && d0 >= 5000 && g.len[l] <= 5; };
  function linkDesc(g, l) {
    const d0 = ((g.linkInfo && g.linkInfo[l]) || {}).d0 || g.diam[l];
    if (g.ltype[l] > 2) return `${LINK_TYPES[g.ltype[l]] || 'valve'} ${g.lids[l]}`;
    if (isValveLink(g, l)) return `valve link ${g.lids[l]}`;
    return `pipe ${g.lids[l]} (Ø ${fmt0(d0)})`;
  }
  /** a register valve counts as closed in the model when a closed pipe or valve lies within this distance (m) */
  const BV_MATCH_M = 30;
  /** a critical point is read at the nearest model junction within this distance (m) */
  const CP_MATCH_M = 150;
  /** a layer position in a model's frame (a layer keeps the Lo system it was stored in) */
  function toModelXY(d, x, y, hk) {
    const cm = cmOf(hk), lcm = d.cm || cm;
    if (lcm === cm) return [x, y];
    const [lat, lon] = Geo.fromTM(x, y, lcm);
    return Geo.toTM(lat, lon, cm);
  }

  // ---- site context and document references for a request
  async function siteContextFor(req) {
    if (!req.location) return [];
    const out = [];
    for (const l of townLayers()) {
      if (l.siteContext === false) continue; // superseded copies (e.g. an older register) stay out of the response
      let d;
      try { d = await loadLayer(l); } catch (e) { continue; }
      const [x, y] = Geo.toTM(req.location.lat, req.location.lon, d.cm || 27);
      const alias = (f) => (l.fieldAliases && l.fieldAliases[f]) || f;
      if (d.kind === 'dots') {
        const R = S.settings.radius || 500;
        const near = Library.dotsNear(d, x, y, R);
        const attrs = [['Points', `${near.length.toLocaleString('en-ZA')}`]];
        if (near.length) d.fields.slice(0, 4).forEach((f, q) => { const c = Library.dotCounts(d, q, near).filter(e => e[0] !== ''); if (c.length) attrs.push([alias(f), c.slice(0, 4).map(([v, n]) => `${v} ${n.toLocaleString('en-ZA')}`).join(', ')]); });
        out.push({ layer: l.name, role: layerRole(l), kind: 'dots', where: `Within ${R} m`, dist: 0, count: near.length, attrs: attrs.slice(1) });
        continue;
      }
      const ai = (d.fields || []).indexOf('Area_m2');
      if (d.kind === 'polygon' && ai >= 0) {
        const pc = req.parcel && req.parcel.rings ? req.parcel.rings.map(r => Float64Array.from(r)) : null;
        const on = d.feats.filter(f => pc ? Library.pointInRings((f.b[0] + f.b[2]) / 2, (f.b[1] + f.b[3]) / 2, pc) : Library.distToRings(x, y, f.r, true) <= 15);
        if (on.length) out.push({ layer: l.name, role: layerRole(l), kind: 'measure', where: pc ? 'On the erf' : 'At the site', dist: 0, attrs: [['Total', `${on.reduce((a, f) => a + (Number(f.a[ai]) || 0), 0).toLocaleString('en-ZA')} m² in ${on.length} outline${on.length > 1 ? 's' : ''}`]] });
        continue;
      }
      const hits = Library.featuresAt(d, x, y, 250).slice(0, d.kind === 'polygon' ? 2 : 3);
      for (const hit of hits) {
        const attrs = [];
        d.fields.forEach((f, i) => {
          const v = hit.f.a ? hit.f.a[i] : null;
          if (v === null || v === undefined || String(v).trim() === '') return;
          if (l.blankZero && l.blankZero.includes(f) && Number(v) === 0) return;
          attrs.push([alias(f), String(v).trim()]);
        });
        out.push({ layer: l.name, role: layerRole(l), kind: d.kind, dist: Math.round(hit.d), attrs: attrs.slice(0, 8) });
      }
    }
    // areas the site lies in first, then counts and measures, then nearby points and lines (nearest first)
    const rank = (c) => c.kind === 'polygon' && !c.dist ? 0 : c.kind === 'polygon' ? 1 : c.kind === 'dots' || c.kind === 'measure' ? 2 : 3;
    return out.map((c, k) => [c, k]).sort((a, b) => (rank(a[0]) - rank(b[0])) || (rank(a[0]) === 3 ? a[0].dist - b[0].dist : 0) || (a[1] - b[1])).map(([c]) => c);
  }
  function suburbOf(addr) {
    const parts = String(addr || '').split(',').map(x => x.trim()).filter(Boolean);
    let c = parts.length > 1 ? parts[parts.length - 1] : (parts[0] || '');
    c = c.replace(/\s+in\s+.*$/i, '').replace(/^\d+[a-z]?\s+/i, '').replace(/\b(street|str|road|rd|avenue|ave|drive|dr|crescent|cres|lane|way)\b.*$/i, '').trim();
    return /^(bloemfontein|mangaung|botshabelo|thaba nchu)$/i.test(c) ? '' : c;
  }
  function refTerms(req, res) {
    const terms = [];
    const add = (t, w, exact) => { t = String(t || '').trim(); if (t.length < 2 || terms.some(x => x.t.toLowerCase() === t.toLowerCase())) return; terms.push({ t, w, exact: !!exact }); };
    for (const z of [res.supply && res.supply.current, res.supply && res.supply.future]) if (z) add(z.split(/\s*\/\s*/)[0], 3);
    for (const m of [...(res.mpZone || []), ...(res.mpItems || [])].slice(0, 8)) if (/\d/.test(m.item)) add(m.item, 4, true);
    if (res.plan && res.plan.area && res.plan.area.item) add(res.plan.area.item, 4, true);
    add(suburbOf(req.address), 3);
    for (const c of res.site || []) if (c.kind !== 'dots' && c.kind !== 'measure') for (const [f, v] of c.attrs) if (/zone|suburb|township|area|name/i.test(f) && /[a-z]{4,}/i.test(v) && v.length < 40) add(v, 1);
    return terms;
  }
  async function documentRefs(req, res) {
    const docs = await townDocTexts();
    if (!docs.length) return [];
    const terms = refTerms(req, res);
    return Library.searchDocs(docs, terms, { max: 8 }).map(r => ({ doc: r.doc, heading: r.heading || '', page: r.page || '', tableHead: r.tableHead ? r.tableHead.slice(0, 300) : '', text: Library.excerpt(r.text, r.hits, 600), hits: r.hits }));
  }
  function markHits(text, hits) {
    const frag = document.createDocumentFragment();
    if (!hits || !hits.length) { frag.append(text); return frag; }
    const re = new RegExp('(' + hits.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    let last = 0;
    for (const m of text.matchAll(re)) { frag.append(text.slice(last, m.index), h('mark', {}, m[0])); last = m.index + m[0].length; }
    frag.append(text.slice(last));
    return frag;
  }
  function refBlock(r) {
    return h('div', { class: 'ref' }, h('div', { class: 'src' }, [r.doc, r.heading, r.page ? 'p. ' + r.page : ''].filter(Boolean).join(', ')),
      r.tableHead ? h('div', { class: 'small muted' }, 'Table: ' + r.tableHead) : null, h('div', {}, markHits(r.text, r.hits)));
  }

  // ---- erf look-up on cadastral layers
  function keyLayers() { return townLayers().filter(l => l.kind === 'polygon' && l.keyField); }
  async function findErf(erfText, addr) {
    let found = [];
    // the town's own layers first, then the layers shared by all towns
    for (const l of keyLayers().sort((a, b) => (a.town ? 0 : 1) - (b.town ? 0 : 1))) {
      let d;
      try { d = await loadLayer(l); } catch (e) { continue; }
      for (const m of Library.findErf(d, l.keyField, erfText, addr)) found.push({ l, d, m });
    }
    // a layer that has exactly what was asked for (the whole erf, or the portion named) outranks another's portions of it
    if (found.some(x => x.m.exact)) found = found.filter(x => x.m.exact);
    return found;
  }
  /** the useful attributes of a cadastral parcel, by field name or alias: erf text, suburb, zoning, land use, size */
  function parcelFacts(l, d, m) {
    const f = m.f, fields = d.fields || [], al = l.fieldAliases || {};
    const get = (re) => { const i = fields.findIndex(x => re.test(x) || re.test(al[x] || '')); const v = i >= 0 ? f.a[i] : null; return v === null || v === undefined || String(v).trim() === '' || /^investigate/i.test(String(v)) ? '' : String(v).trim(); };
    const tc = (s) => s.replace(/\b[A-Z]{2,}\b/g, w => w.charAt(0) + w.slice(1).toLowerCase()).replace(/\bsz\b/gi, 'SZ');
    const key = l.keyField ? get(new RegExp('^' + l.keyField.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i')) : '';
    const k = Library.parcelKey(key) || { parcel: key, portion: '0' };
    const farm = get(/farm/i), suburb = get(/suburb|township|sub.?place/i);
    const zoning = get(/^zoning$/i), newZoning = get(/proposed zoning|new.?zoning/i), landUse = get(/land.?use/i);
    const size = Number(get(/siz|extent|^area|shape_?area/i).replace(/[^\d.]/g, ''));
    const farmText = farm ? `the farm ${tc(farm)}` : '';
    const erf = !key ? '' : k.portion === 'RE' ? `Remainder of ${farmText || 'Erf ' + k.parcel}` : k.portion !== '0' && k.portion !== '?' ? `Portion ${k.portion} of ${farmText || 'Erf ' + k.parcel}` : farmText ? farmText.replace(/^the farm/, 'Farm') : `Erf ${key}`;
    const street = /^(str|streets?|roads?|road reserve|street reserve)$/i.test(landUse) || /^(street|road)$/i.test(zoning);
    return { erf, suburb, zoning: tc(zoning), newZoning: tc(newZoning), landUse: /^str$/i.test(landUse) ? 'street' : /^p o s$/i.test(landUse) ? 'public open space' : tc(landUse), size: Number.isFinite(size) && size > 0 ? Math.round(size) : null, farm: tc(farm), street };
  }
  /** a short description of a parcel: "Erf 8145, Universitas (Single Residential 2, 1 201 m²)" */
  function parcelLabel(l, d, m) {
    const p = parcelFacts(l, d, m);
    const detail = [p.zoning || p.landUse || (p.newZoning ? `proposed ${p.newZoning}` : ''), p.size ? `${fmtN(p.size)} m²` : ''].filter(Boolean).join(', ');
    // without a suburb, say which area's layer the parcel comes from ("Cadastral parcels, Southern towns (…)" → "Southern towns")
    const area = (/^cadastral parcels,?\s*([^(]+)/i.exec(l.name) || [])[1];
    const head = [p.erf || l.name, p.suburb || (p.farm ? '' : (area || '').trim())].filter(Boolean).join(', ');
    return !detail ? head : /[()]/.test(detail) ? `${head} – ${detail}` : `${head} (${detail})`;
  }
  /** a parcel found on a cadastral layer as a site: centre, outline, label and the facts the plan context uses */
  function parcelSite(l, d, m) {
    const [lat, lon] = Geo.fromTM(m.c[0], m.c[1], d.cm || 27);
    const p = parcelFacts(l, d, m);
    return { location: { lat, lon }, parcel: { layer: l.name, label: parcelLabel(l, d, m), erf: p.erf, suburb: p.suburb, zoning: p.zoning, newZoning: p.newZoning, landUse: p.landUse, size: p.size, street: p.street, rings: m.f.r.map(r => Array.from(r, v => Math.round(v * 10) / 10)) } };
  }

  // ---- development layouts: shapefiles of a request's erven and water pipes
  const layoutLayers = (reqId) => reqId ? townLayers().filter(l => l.requestId === reqId) : [];
  /** a request's layout in a model's frame: its pipes (with diameters where a field gives them) and the points that carry its demand (erf centres, stands) */
  async function layoutGeometry(reqId, cm) {
    const out = { pipes: [], points: [], erven: 0, length: 0, layers: 0 };
    for (const l of layoutLayers(reqId)) {
      let d;
      try { d = await loadLayer(l); } catch (e) { continue; }
      if (!d || !d.feats) continue;
      out.layers++;
      const lcm = d.cm || cm;
      const conv = (x, y) => { if (lcm === cm) return [x, y]; const [lat, lon] = Geo.fromTM(x, y, lcm); return Geo.toTM(lat, lon, cm); };
      const fields = d.fields || [];
      if (d.kind === 'line') {
        let kd = fields.findIndex(f => /^(diam|dia|diameter|size|nom_?dia|nominal_?d|pipe_?dia|pipe_?size|d_?mm|dn)$/i.test(f));
        if (kd < 0) kd = fields.findIndex(f => /diam/i.test(f));
        const km = fields.findIndex(f => /material|^mat$/i.test(f));
        for (const f of d.feats) {
          let dmm = kd >= 0 && f.a ? num(f.a[kd]) : NaN;
          if (Number.isFinite(dmm) && dmm > 0 && dmm < 3) dmm *= 1000; // a diameter in metres
          for (const ring of f.r) {
            const pts = [];
            for (let k = 0; k + 1 < ring.length; k += 2) pts.push(conv(ring[k], ring[k + 1]));
            if (pts.length < 2) continue;
            for (let k = 1; k < pts.length; k++) out.length += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
            out.pipes.push({ pts: pts.map(p => [round2(p[0]), round2(p[1])]), d: Number.isFinite(dmm) && dmm > 0 ? dmm : 0, material: km >= 0 && f.a && f.a[km] ? String(f.a[km]).slice(0, 30) : '' });
          }
        }
      } else if (d.kind === 'polygon') {
        for (const f of d.feats) { const c = Library.centroid(f.r); if (c) { out.points.push(conv(c[0], c[1])); out.erven++; } }
      } else if (d.kind === 'point') {
        for (const f of d.feats) { const r0 = f.r && f.r[0]; if (r0) out.points.push(conv(r0[0], r0[1])); }
      }
    }
    return out;
  }
  /** approved developments that the status quo model carries: their demand (spread over their erven) and their layout pipes */
  function approvedForModel() {
    if (S.settings.bakeApproved === false) return [];
    return townRequests().filter(r => ['approved', 'sent'].includes(stageOf(r)) && r.location && (((r.results && r.results.devLps) || calcWater(r).devLps) > 0));
  }
  /** what decides whether the status quo model must be rebuilt: the approved developments and their layouts */
  const overlaySig = () => approvedForModel().map(r => `${r._id}:${(r.results && r.results.devLps) || calcWater(r).devLps}:${layoutLayers(r._id).map(l => l._id).join('+')}`).sort().join('|');
  async function buildOverlays(cm) {
    const out = [];
    for (const r of approvedForModel()) {
      const lps = (r.results && r.results.devLps) || calcWater(r).devLps;
      const lay = await layoutGeometry(r._id, cm);
      const pts = lay.points.length ? lay.points : [Geo.toTM(r.location.lat, r.location.lon, cm)];
      out.push({ id: r._id, label: r.requestNo || r.devName || 'approved development', pipes: lay.pipes, points: pts.map(([x, y]) => ({ x: round2(x), y: round2(y), q: lps / pts.length })) });
    }
    return out;
  }

  // ================================================================ the city's plans (masterplan schedule and SDF)
  /** the town's masterplan development schedule, read from the water masterplan in the library (cached) */
  async function townPlan() {
    const docs = townDocs().filter(d => !isDemandDoc(d) && (/water masterplan/i.test(d.kind || '') || /master\s*plan/i.test(d.title || '')));
    const key = S.town + '|' + docs.map(d => d._id).join('|');
    if (S.planCache && S.planCache.key === key) return S.planCache;
    let plan = null, doc = null;
    for (const d of docs) {
      try {
        const t = await loadDocText(d);
        const p = Planning.parseMasterplan(t.text);
        if (p.developments.length || p.reservoirs.length) { plan = p; doc = d; break; }
      } catch (e) { /* unreadable document */ }
    }
    S.planCache = { key, town: S.town, plan, doc };
    return S.planCache;
  }
  const normName = (s) => String(s || '').toLowerCase().replace(/\b(sh|ah|nu|ext|inf|phase|park|rural|small ?holdings?)\b\.?/g, ' ').replace(/[^a-z]+/g, ' ').trim();
  const sameSuburb = (a, b) => { const x = normName(a), y = normName(b); return x.length > 3 && y.length > 3 && (x === y || x.startsWith(y) || y.startsWith(x)); };
  /**
   * The site's place in the city's plans: the SDF development area it falls in and its masterplan horizon, priority housing
   * and integration areas, the urban edge, nodes and corridors nearby, its suburb, the masterplan areas and approved requests
   * in that suburb, and the future reservoirs planned for its supply zones.
   */
  async function planContext(loc, opts = {}) {
    const out = { area: null, sdf: [], urbanEdge: null, growthBoundary: null, backlog: null, landCover: null, phda: null, integration: null, nodes: [], suburb: opts.suburb || null, parcel: null, suburbAreas: [], approvedInSuburb: null, reservoirs: [], plan: false, planDoc: '', growth: null, earlier: [] };
    const pc = await townPlan();
    const plan = pc.plan;
    out.plan = !!plan; out.planDoc = pc.doc ? (pc.doc.title || pc.doc.fileName || '') : '';
    // the erf the site was set to (found by number) is the parcel; otherwise the parcel under the coordinates is looked up
    const given = opts.parcel && (opts.parcel.erf || opts.parcel.zoning || opts.parcel.landUse) ? opts.parcel : null;
    if (given) { out.parcel = { layer: given.layer, erf: given.erf || '', suburb: given.suburb || '', zoning: given.zoning || '', landUse: given.landUse || '', newZoning: given.newZoning || '', size: given.size || null, street: !!given.street, chosen: true }; if (!out.suburb && given.suburb) out.suburb = given.suburb; }
    if (loc) {
      let edgeLayers = 0, gmbLayers = 0;
      // the horizon an SDF feature names in its attributes ("Short Term", "LT12"), when the layer has no masterplan item numbers
      const horizonIn = (attrs) => { for (const [, v] of attrs) { const t = String(v); if (/short/i.test(t) && /term/i.test(t)) return 'short'; if (/medium/i.test(t) && /term/i.test(t)) return 'medium'; if (/long/i.test(t) && /term/i.test(t)) return 'long'; if (/backlog/i.test(t)) return 'backlog'; } return null; };
      for (const l of townLayers()) {
        const role = layerRole(l);
        if (!['sdf', 'phda', 'integration', 'urban-edge', 'growth-boundary', 'backlog', 'land-cover', 'nodes', 'suburbs', 'cadastral', 'register'].includes(role) || l.siteContext === false) continue;
        // the erven (a large layer) are read only when they are already loaded, e.g. after a site was found by erf number
        if (role === 'cadastral' && (out.parcel || !S.layerData.has(l._id))) continue;
        let d;
        try { d = await loadLayer(l); } catch (e) { continue; }
        if (d.kind !== 'polygon' && d.kind !== 'line') continue;
        const [x, y] = Geo.toTM(loc.lat, loc.lon, d.cm || 27);
        const label = layerLabelFn(l, d);
        const describe = (f) => { const attrs = []; (d.fields || []).forEach((fl, i) => { const v = f.a ? f.a[i] : null; if (v !== null && v !== undefined && String(v).trim() !== '') attrs.push([(l.fieldAliases && l.fieldAliases[fl]) || fl, String(v).trim()]); }); return attrs.slice(0, 6); };
        if (role === 'urban-edge') { edgeLayers++; if (d.kind === 'polygon' && Library.featuresAt(d, x, y).length) out.urbanEdge = 'inside'; continue; }
        if (role === 'growth-boundary') { gmbLayers++; if (d.kind === 'polygon') { const hit = Library.featuresAt(d, x, y)[0]; if (hit) out.growthBoundary = { state: 'inside', town: (label && label(hit.f)) || '', layer: l.name }; } continue; }
        if (role === 'register') { earlierRequests(l, d, x, y, out.earlier); continue; }
        const hits = Library.featuresAt(d, x, y, role === 'nodes' ? 600 : 0);
        if (!hits.length) continue;
        const f = hits[0].f, name = (label && label(f)) || '';
        if (role === 'sdf') {
          const pi = planItemFn(l, d);
          const it = pi ? pi(f) : null;
          const attrs = describe(f);
          out.sdf.push({ layer: l.name, name, attrs, item: it, horizon: it ? it.horizon : horizonIn(attrs) });
          if (it && !out.area) out.area = it;
        } else if (role === 'phda') out.phda = out.phda || { layer: l.name, name: name || 'a priority housing development area', attrs: describe(f) };
        else if (role === 'integration') out.integration = out.integration || { layer: l.name, name: name || 'an integration zone', attrs: describe(f) };
        else if (role === 'backlog') out.backlog = out.backlog || { layer: l.name, name: name || 'a service backlog area', attrs: describe(f) };
        else if (role === 'land-cover') { const a = describe(f); out.landCover = out.landCover || { layer: l.name, use: (a.find(([k]) => /use|cover|class|cat/i.test(k)) || a[0] || [])[1] || '', area: (a.find(([k]) => /area|ha/i.test(k)) || [])[1] || '', attrs: a }; }
        else if (role === 'cadastral') { if (!out.parcel) { const p = parcelFacts(l, d, hits[0]); out.parcel = Object.assign({ layer: l.name, chosen: false }, p); if (!out.suburb && p.suburb) out.suburb = p.suburb; } }
        else if (role === 'nodes') for (const hit of hits.slice(0, 3)) out.nodes.push({ layer: l.name, name: (label && label(hit.f)) || l.name, dist: hit.d });
        else if (role === 'suburbs' && !out.suburb) out.suburb = name;
      }
      if (edgeLayers && !out.urbanEdge) out.urbanEdge = 'outside';
      if (gmbLayers && !out.growthBoundary) out.growthBoundary = { state: 'outside' };
    }
    if (plan) {
      if (out.area && Number.isNaN(out.area.demandKld)) out.area = plan.developments.find(x => x.item === out.area.item) || out.area;
      if (out.suburb) {
        out.suburbAreas = plan.developments.filter(dv => sameSuburb(dv.suburb, out.suburb)).slice(0, 6);
        out.approvedInSuburb = plan.approved.find(a => sameSuburb(a.suburb, out.suburb)) || null;
      }
      const zones = (opts.zones || []).map(zoneKey).filter(z => z.length > 2);
      out.reservoirs = plan.reservoirs.filter(r => { const k = zoneKey(r.name); return zones.some(z => k.startsWith(z) || z.startsWith(k)); })
        .map(r => Object.assign({ horizon: Planning.yearHorizon(r.year, plan) }, r));
    }
    try { out.growth = await demandGrowth(loc, out.suburb); } catch (e) { out.growth = null; }
    return out;
  }
  /** earlier capacity analysis requests on the site (or within 25 m of it) from a register layer, newest first */
  function earlierRequests(l, d, x, y, into) {
    const fi = (re) => (d.fields || []).findIndex(f => re.test(f));
    const iRef = fi(/^ref/i), iType = fi(/^type$/i), iQ = fi(/aadd/i), iTerm = fi(/^term$/i), iDesc = fi(/^desc/i), iFut = fi(/fut.*model/i), iSla = fi(/sla.*stat/i);
    if (iRef < 0) return;
    const val = (f, i) => (i >= 0 && f.a && f.a[i] !== null && f.a[i] !== undefined ? String(f.a[i]).trim() : '');
    const year = (ref) => { const m = /\/\s*(\d{4})/.exec(ref); return m ? Number(m[1]) : 0; };
    // requests whose outline holds the site, or comes within 25 m of it (a site point on the street edge of the erf)
    const hits = Library.featuresAt(d, x, y, 25);
    if (d.kind === 'polygon') for (const f of d.feats || []) {
      const b = f.b; if (x < b[0] - 25 || x > b[2] + 25 || y < b[1] - 25 || y > b[3] + 25 || hits.some(h => h.f === f)) continue;
      const dd = Library.distToRings(x, y, f.r, true); if (dd <= 25) hits.push({ f, d: dd });
    }
    for (const hit of hits) {
      const f = hit.f, ref = val(f, iRef);
      if (!ref || into.some(e => e.ref === ref)) continue;
      const q = Number(String(val(f, iQ)).replace(',', '.'));
      into.push({ ref, type: val(f, iType), aaddLps: Number.isFinite(q) ? q : null, term: val(f, iTerm), desc: val(f, iDesc), futModel: val(f, iFut), sla: val(f, iSla), dist: hit.d, layer: l.name, year: year(ref) });
    }
    into.sort((a, b) => (b.year - a.year) || String(b.ref).localeCompare(String(a.ref)));
  }
  /** the planning context in plain sentences, for the results and the response */
  function planSentences(ctx, devKld) {
    if (!ctx) return [];
    const out = [];
    const mp = S.settings.masterplanName ? (/^the\b/i.test(S.settings.masterplanName) ? S.settings.masterplanName : 'the ' + S.settings.masterplanName) : 'the water masterplan';
    const Mp = mp.charAt(0).toUpperCase() + mp.slice(1);
    const a = ctx.area;
    if (a) {
      const hz = a.horizon === 'backlog' ? 'a current backlog area' : `${hLabel(a.horizon).toLowerCase()} development`;
      out.push(`The site lies in SDF development area ${a.item}${a.suburb ? ` (${a.suburb})` : ''}, which ${mp} plans as ${hz}${Number.isFinite(a.demandKld) ? ` with ${fmtN(a.demandKld)} kℓ/day allowed` : ''}.`);
      if (Number.isFinite(a.demandKld) && Number.isFinite(devKld) && devKld > a.demandKld * 0.5) out.push(`The development's demand (${fmt(devKld, 1)} kℓ/day) is ${devKld > a.demandKld ? 'more than' : 'a large share of'} the demand the masterplan allows for this area.`);
    } else if (ctx.sdf && ctx.sdf.length) {
      const s = ctx.sdf[0];
      const src = /sdf\s*20\d\d/i.exec(s.layer) ? `the ${/sdf\s*20\d\d/i.exec(s.layer)[0].toUpperCase().replace(/\s+/, ' ')}` : s.layer;
      if (s.horizon) out.push(`${src.charAt(0).toUpperCase() + src.slice(1)} marks the site as a ${s.horizon === 'backlog' ? 'backlog' : hAdj(s.horizon)} development area${s.name && !/term/i.test(s.name) ? ` (${s.name})` : ''}${/human settlements/i.test(s.layer) ? ', from the Human Settlements plans' : ''}.`);
      else out.push(`The site lies in ${s.layer}${s.name ? ` (${s.name})` : ''}.`);
    } else if (ctx.suburbAreas && ctx.suburbAreas.length) {
      out.push(`${Mp} lists development areas in ${ctx.suburb}: ${ctx.suburbAreas.slice(0, 3).map(x => `${x.item} (${hLabel(x.horizon) ? hLabel(x.horizon).toLowerCase() : 'backlog'}, ${fmtN(x.demandKld)} kℓ/day)`).join(', ')}.`);
    }
    if (ctx.urbanEdge === 'outside') out.push('The site is outside the urban edge.');
    else if (ctx.urbanEdge === 'inside') out.push('The site is inside the urban edge.');
    const gb = ctx.growthBoundary;
    if (gb && gb.state === 'inside') out.push(`The site is inside the ${gb.town ? gb.town + ' ' : ''}growth management boundary of the SDF 2020.`);
    else if (gb && gb.state === 'outside') out.push('The site is outside the growth management boundaries of the SDF 2020: the city does not plan to extend services there.');
    if (ctx.backlog) out.push(`The site is in ${/^a |^an /i.test(ctx.backlog.name) ? ctx.backlog.name : `the ${ctx.backlog.name} service backlog area`}.`);
    if (ctx.landCover && ctx.landCover.use) out.push(`The site is on mapped agricultural land: ${ctx.landCover.use.toLowerCase().replace(/\s*\/\s*/g, ' / ')}${ctx.landCover.area ? ` (field of ${fmt(Number(ctx.landCover.area), 1)} ha)` : ''}.`);
    const pc = ctx.parcel;
    if (pc && pc.street && !pc.chosen) out.push('The coordinates fall on a street reserve, not on an erf (cadastral data, 2019): find the erf by its number or pick it on the map.');
    else if (pc && (pc.zoning || pc.landUse || pc.newZoning)) {
      const what = (pc.erf ? (/^(Erf|Portion|Remainder)/.test(pc.erf) ? pc.erf : `the ${pc.erf.charAt(0).toLowerCase() + pc.erf.slice(1)}`) : 'the erf') + (pc.suburb && !pc.chosen ? ` (${pc.suburb})` : '');
      const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();
      let s;
      if (pc.zoning) s = `${what} is zoned ${pc.zoning}${pc.newZoning && !same(pc.newZoning, pc.zoning) ? `, with ${pc.newZoning} proposed in the new scheme` : ''}${pc.landUse && !same(pc.landUse, pc.zoning) ? `; its recorded land use is ${pc.landUse.toLowerCase()}` : ''}`;
      else if (pc.newZoning) s = `${what} has ${pc.newZoning} as its proposed zoning in the new scheme${pc.landUse && !same(pc.landUse, pc.newZoning) ? `; its recorded land use is ${pc.landUse.toLowerCase()}` : ''}`;
      else s = `${what} has a recorded land use of ${pc.landUse.toLowerCase()}`;
      out.push(`${s.charAt(0).toUpperCase() + s.slice(1)} (${pc.size ? `${fmtN(pc.size)} m²; ` : ''}cadastral data, 2019).`);
    }
    if (ctx.phda) out.push(`The site is in ${/^a |^an /i.test(ctx.phda.name) ? ctx.phda.name : `the ${ctx.phda.name} priority housing development area`}.`);
    if (ctx.integration) out.push(`The site is in ${/^a |^an /i.test(ctx.integration.name) ? ctx.integration.name : `integration zone ${ctx.integration.name}`}.`);
    if (ctx.earlier && ctx.earlier.length) {
      const e = ctx.earlier.filter(x => !(S.cur && S.cur.req && x.ref === S.cur.req.requestNo));
      if (e.length) out.push(`Earlier capacity analysis request${e.length > 1 ? 's' : ''} on this site (register of requests): ${e.slice(0, 4).map(x => `${x.ref}${[x.type, Number.isFinite(x.aaddLps) ? `${fmt(x.aaddLps * 86.4, 1)} kℓ/day` : '', x.term ? x.term.toLowerCase() : '', /^y/i.test(x.futModel) ? 'in the future model' : ''].filter(Boolean).length ? ` (${[x.type, Number.isFinite(x.aaddLps) ? `${fmt(x.aaddLps * 86.4, 1)} kℓ/day` : '', x.term ? x.term.toLowerCase() : '', /^y/i.test(x.futModel) ? 'in the future model' : ''].filter(Boolean).join(', ')})` : ''}`).join('; ')}${e.length > 4 ? ` and ${e.length - 4} more` : ''}.`);
    }
    if (ctx.reservoirs && ctx.reservoirs.length) out.push(`Planned storage for the supply zone: ${ctx.reservoirs.map(r => `${r.name} (${fmt(r.sizeMl, r.sizeMl >= 10 ? 0 : 1)} Mℓ, required by ${r.year}${r.horizon ? `, ${hLabel(r.horizon).toLowerCase()}` : ''})`).join(', ')}.`);
    return out;
  }
  /** model demand per horizon (Mℓ/day) for the town, from the loaded models */
  function modelDemand(hk) {
    const e = S.engines[hk];
    return e && e.summary ? e.summary.demandAADD * 86.4 / 1000 : NaN;
  }

  // ================================================================ requests board
  const normStatus = (s) => s === 'Finalised' ? 'Approved' : (s || 'Draft');
  /** where a request is in its life: received, analysed, approved (ready to send) or sent */
  function stageOf(r) {
    const st = normStatus(r.status);
    if (st === 'Sent') return 'sent';
    if (st === 'Approved') return 'approved';
    if (r.results) return 'analysed';
    return 'received';
  }
  const stageLabel = (k) => (STAGES.find(s => s[0] === k) || [k, k])[1];
  const stagePill = (r) => { const k = stageOf(r); return h('span', { class: 'stage ' + k }, stageLabel(k)); };
  /** storage / pressure / fire outcome of a request's latest run (every analysed horizon must meet the pressure criterion) */
  function requestChecks(r) {
    const res = r.results || {};
    const minP = S.settings.minPressure;
    const st = res.storage && res.storage.current;
    let pOk, pv = '–';
    if (res.h) {
      const mins = Object.keys(res.h).map(k => res.h[k].pressure && res.h[k].pressure.min).filter(Number.isFinite);
      if (mins.length) { pOk = mins.every(v => v >= minP); pv = fmt0(res.h.sq && res.h.sq.pressure ? res.h.sq.pressure.min : mins[0]) + ' m'; }
    } else if (res.pressure && Number.isFinite(res.pressure.sqMin)) {
      const p = res.pressure;
      pOk = p.sqMin >= minP && (!Number.isFinite(p.fuMin) || p.fuMin >= minP); pv = fmt0(p.sqMin) + ' m';
    }
    return [
      { k: 'Storage', ok: st ? st.ok : undefined, v: st ? fmt0(st.hours) + ' h' : '–' },
      { k: 'Pressure', ok: pOk, v: pv },
      { k: 'Fire', ok: res.fire ? res.fire.ok : undefined, v: res.fire ? fmt0(res.fire.pmin) + ' m' : '–' }
    ];
  }
  const townRequests = () => S.requests.filter(r => !r.town || r.town === S.town);
  const DAY = 86400000;
  /** when a request came in: its received date, else when it was first saved */
  const receivedAt = (r) => { const t = new Date(r.createdAt || r.updatedAt || 0).getTime(); return Number.isFinite(t) && t > 0 ? t : NaN; };
  /** how long a request has been (or was) open, and whether it is past the response target */
  function turnaround(r) {
    const t0 = receivedAt(r), target = Number(S.settings.responseDays) > 0 ? Number(S.settings.responseDays) : 14;
    if (!Number.isFinite(t0)) return { days: NaN, target, overdue: false, left: NaN, closed: false };
    const closed = stageOf(r) === 'sent';
    const t1 = closed && r.sent && r.sent.at ? new Date(r.sent.at).getTime() : Date.now();
    const days = Math.max(0, (t1 - t0) / DAY);
    return { days, target, overdue: !closed && days > target, left: target - days, closed };
  }
  const median = (a) => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  /** the request load at a glance: open, overdue, ready to send, sent recently and the typical turnaround */
  function boardKpis(all) {
    const open = all.filter(r => stageOf(r) !== 'sent');
    const overdue = open.filter(r => turnaround(r).overdue);
    const sent30 = all.filter(r => stageOf(r) === 'sent' && r.sent && Date.now() - new Date(r.sent.at).getTime() < 30 * DAY);
    const sentAll = all.filter(r => stageOf(r) === 'sent');
    const med = median(sentAll.map(r => turnaround(r).days).filter(Number.isFinite));
    const target = turnaround({}).target;
    const kpi = (k, v, sub, cls, onclick) => h('button', { class: 'kpi' + (cls ? ' ' + cls : ''), type: 'button', onclick }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, v), sub ? h('span', { class: 's' }, sub) : null);
    const filt = (f) => () => { S.regFilter = ''; S.boardFlag = S.boardFlag === f ? null : f; renderRequests(); };
    return h('div', { class: 'kpis', role: 'group', 'aria-label': 'Requests at a glance' },
      kpi('Open', String(open.length), open.length === 1 ? 'request' : 'requests', S.boardFlag === 'open' ? 'on' : '', filt('open')),
      kpi('Past the target', String(overdue.length), `${target}-day response target`, overdue.length ? (S.boardFlag === 'overdue' ? 'bad on' : 'bad') : (S.boardFlag === 'overdue' ? 'on' : ''), filt('overdue')),
      kpi('Ready to send', String(all.filter(r => stageOf(r) === 'approved').length), 'approved, not yet sent', S.boardFlag === 'approved' ? 'on' : '', filt('approved')),
      kpi('Sent, last 30 days', String(sent30.length), sentAll.length ? `${sentAll.length} in all` : '', S.boardFlag === 'sent' ? 'on' : '', filt('sent')),
      kpi('Typical turnaround', Number.isFinite(med) ? `${Math.round(med)} d` : '–', Number.isFinite(med) ? 'median, received to sent' : 'no responses sent yet'));
  }
  /** what is waiting on the engineers, most urgent first: overdue and nearly due requests, approvals, responses to send, incomplete requests */
  function attentionItems(all) {
    const out = [];
    for (const r of all) {
      const k = stageOf(r);
      if (k === 'sent') continue;
      const t = turnaround(r), w = calcWater(r);
      const short = r.results && requestChecks(r).some(c => c.ok === false);
      const noMail = (k === 'analysed' || k === 'approved') && !isEmail(r.developerEmail);
      let prio = 5, reason = '', cls = '';
      if (t.overdue) { prio = 1; cls = 'bad'; reason = `${Math.round(t.days)} days open, ${Math.ceil(t.days - t.target)} past the ${t.target}-day target`; }
      else if (Number.isFinite(t.left) && t.left <= 3) { prio = 2; cls = 'warn'; reason = t.left < 1 ? 'response due today' : `response due in ${Math.ceil(t.left)} day${Math.ceil(t.left) === 1 ? '' : 's'}`; }
      const todo = k === 'approved' ? `approved${r.approval ? ' ' + age(r.approval.at) + ' ago' : ''}, not yet sent` : k === 'analysed' ? `analysed${short ? ' with a shortfall' : ''}, awaiting approval`
        : !r.location ? 'no site set yet' : !Number.isFinite(w.aaddUsed) ? 'no demand entered yet' : 'ready to analyse';
      if (!reason) { prio = k === 'approved' ? 3 : k === 'analysed' ? 3 : (!r.location || !Number.isFinite(w.aaddUsed)) ? 4 : 5; reason = todo; }
      else reason += `; ${todo}`;
      if (noMail) reason += '; no developer email';
      if (prio <= 4) out.push({ r, prio, reason, cls, days: t.days || 0 });
    }
    return out.sort((a, b) => (a.prio - b.prio) || (b.days - a.days));
  }
  function attentionPanel(all) {
    const items = attentionItems(all);
    const LIM = 7;
    return h('section', { class: 'panel attention', 'aria-label': 'Needs attention' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Needs attention'), h('p', { class: 'small muted' }, items.length ? `${items.length} request${items.length === 1 ? '' : 's'} waiting on the team.` : 'Nothing is waiting: every open request is within the response target.'))),
      items.length ? h('ul', { class: 'attn' }, ...items.slice(0, LIM).map(x => h('li', { class: x.cls }, h('button', { class: 'attn-row', type: 'button', onclick: () => openRequest(x.r._id) },
        h('span', { class: 'a-no' }, x.r.requestNo || 'No number'), h('span', { class: 'a-name' }, x.r.devName || 'Unnamed development'), h('span', { class: 'a-why' }, x.reason), stagePill(x.r))))) : null,
      items.length > LIM ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.boardFlag = 'open'; S.boardView = 'list'; renderRequests(); } }, `Show all ${items.length} in the list`) : null);
  }
  /** requests received and responses sent per month over the last twelve months */
  function activityPanel(all) {
    const now = new Date(), months = [];
    for (let k = 11; k >= 0; k--) { const d = new Date(now.getFullYear(), now.getMonth() - k, 1); months.push({ y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleDateString('en-ZA', { month: 'short' }), rec: 0, sent: 0 }); }
    const slot = (iso) => { const t = new Date(iso); if (!Number.isFinite(t.getTime())) return null; return months.find(x => x.y === t.getFullYear() && x.m === t.getMonth()) || null; };
    for (const r of all) {
      const t0 = receivedAt(r); if (Number.isFinite(t0)) { const s = slot(new Date(t0).toISOString()); if (s) s.rec++; }
      if (r.sent && r.sent.at) { const s = slot(r.sent.at); if (s) s.sent++; }
    }
    const totRec = months.reduce((a, x) => a + x.rec, 0), totSent = months.reduce((a, x) => a + x.sent, 0);
    const head = h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Activity, last 12 months'), h('p', { class: 'small muted' }, `${totRec} request${totRec === 1 ? '' : 's'} received, ${totSent} response${totSent === 1 ? '' : 's'} sent.`)));
    if (totRec + totSent < 3) return h('section', { class: 'panel activity', 'aria-label': 'Activity' }, head, h('p', { class: 'small muted' }, 'The monthly chart appears once a few requests have been logged.'));
    const max = Math.max(1, ...months.map(x => Math.max(x.rec, x.sent)));
    const W = 520, H = 150, pl = 26, pr = 6, pt = 8, pb = 22;
    const cw = (W - pl - pr) / 12, bw = Math.min(14, cw * 0.32);
    const Y = (v) => pt + (H - pt - pb) * (1 - v / max);
    const kids = [];
    const stepY = max <= 5 ? 1 : Math.ceil(max / 5);
    for (let v = 0; v <= max; v += stepY) kids.push(sv('line', { class: 'grid', x1: pl, x2: W - pr, y1: Y(v), y2: Y(v) }), sv('text', { class: 'lab', x: pl - 6, y: Y(v) + 3.5, 'text-anchor': 'end' }, String(v)));
    months.forEach((x, i) => {
      const cx = pl + cw * (i + 0.5);
      kids.push(sv('rect', { class: 'rec', x: cx - bw - 1, y: Y(x.rec), width: bw, height: Y(0) - Y(x.rec), rx: 2 }, sv('title', {}, `${x.label}: ${x.rec} received`)));
      kids.push(sv('rect', { class: 'sent', x: cx + 1, y: Y(x.sent), width: bw, height: Y(0) - Y(x.sent), rx: 2 }, sv('title', {}, `${x.label}: ${x.sent} sent`)));
      kids.push(sv('text', { class: 'lab', x: cx, y: H - 6, 'text-anchor': 'middle' }, x.label));
    });
    const chart = sv('svg', { class: 'actchart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Requests received and responses sent per month: ${months.map(x => `${x.label} ${x.rec} received, ${x.sent} sent`).join('; ')}` }, ...kids);
    return h('section', { class: 'panel activity', 'aria-label': 'Activity' }, head, chart,
      h('div', { class: 'row small muted legendline' }, h('span', { class: 'sw rec' }), 'Received', h('span', { class: 'sw sent' }), 'Responses sent'));
  }
  function boardRows() {
    const q = (S.regFilter || '').toLowerCase(), f = S.boardFlag;
    return townRequests()
      .filter(r => !q || [r.requestNo, r.devName, r.erf, r.address, r.developer, r.applicant, r.developerEmail, r.developerContact].join(' ').toLowerCase().includes(q))
      .filter(r => !f || (f === 'open' ? stageOf(r) !== 'sent' : f === 'overdue' ? turnaround(r).overdue : stageOf(r) === f))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }
  /** the register as a CSV file (UTF-8 with a byte-order mark, so spreadsheet programs read ℓ and – correctly) */
  function exportRegister() {
    const rows = [['Request', 'Stage', 'Received', 'Days open', 'Past target', 'Sent', 'Development', 'Erf', 'Address', 'Developer', 'Developer email', 'Demand kl/day', 'Supply zone', 'Storage', 'Pressure', 'Fire flow', 'Outcome']];
    const cell = (v) => { const s = v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v); return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    for (const r of boardRows()) {
      const res = r.results || {}, w = calcWater(r), t = turnaround(r), ch = requestChecks(r);
      const verdict = res.runAt ? (ch.some(c => c.ok === false) ? 'Shortfall' : 'Capacity available') : '';
      const chk = (k) => { const c = ch.find(x => x.k === k); return !c || c.ok === undefined ? '' : `${c.ok ? 'sufficient' : 'insufficient'} (${c.v})`; };
      rows.push([r.requestNo, stageLabel(stageOf(r)), Number.isFinite(receivedAt(r)) ? new Date(receivedAt(r)).toISOString().slice(0, 10) : '', Number.isFinite(t.days) ? Math.round(t.days) : '', t.overdue ? 'yes' : '', r.sent && r.sent.at ? String(r.sent.at).slice(0, 10) : '',
        r.devName, r.erf, r.address, r.developer, r.developerEmail, Number.isFinite(w.aaddUsed) ? w.aaddUsed.toFixed(1) : '', res.supply ? res.supply.current : '', chk('Storage'), chk('Pressure'), chk('Fire'), verdict]);
    }
    const name = `Capacity analysis register ${S.town} ${new Date().toISOString().slice(0, 10)}.csv`;
    offerDownload(name, '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n');
  }
  function renderRequests() {
    const v = $('#view-requests');
    if (!v) return;
    const all = townRequests();
    const open = all.filter(r => stageOf(r) !== 'sent').length;
    const rc = $('#reqCount'); if (rc) rc.textContent = open || '';
    if (!$('#boardBody', v) || v.dataset.town !== S.town) {
      v.dataset.town = S.town;
      fill(v,
        h('div', { class: 'pagehead' },
          h('div', { class: 'ph-text' }, h('h1', {}, 'Requests'), h('p', { class: 'ph-sub', id: 'boardSub' })),
          h('div', { class: 'ph-actions' },
            h('button', { class: 'btn', id: 'regImport', onclick: () => importPdfNew() }, icon('file'), 'Import request PDF'),
            h('button', { class: 'btn primary', onclick: () => newRequest() }, icon('plus'), 'New request'))),
        h('div', { id: 'boardKpis' }),
        h('div', { class: 'insight', id: 'boardInsight' }),
        h('div', { class: 'toolbar' }, h('div', { id: 'boardSwitch' }),
          h('label', { class: 'search' }, icon('search'), h('span', { class: 'sr-only' }, 'Search requests'),
            h('input', { id: 'regSearch', type: 'search', placeholder: 'Search number, erf, developer', value: S.regFilter || '', oninput: (e) => { S.regFilter = e.target.value; renderRequestsBody(); } })),
          S.caps.downloads ? h('button', { class: 'btn quiet', type: 'button', title: 'The register as a CSV file for a spreadsheet', onclick: () => exportRegister() }, icon('download'), 'Export') : null),
        h('div', { id: 'boardFlag' }),
        h('div', { id: 'boardBody' }),
        h('div', { id: 'lettersBox' }));
    }
    fill($('#boardKpis'), boardKpis(all));
    const ins = $('#boardInsight'); if (ins) fill(ins, all.length ? [attentionPanel(all), activityPanel(all)] : null);
    const flagBox = $('#boardFlag');
    if (flagBox) fill(flagBox, S.boardFlag ? h('p', { class: 'small muted row' }, h('span', {}, `Showing ${S.boardFlag === 'open' ? 'open requests' : S.boardFlag === 'overdue' ? 'requests past the response target' : S.boardFlag === 'approved' ? 'requests ready to send' : 'sent requests'} only.`), h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.boardFlag = null; renderRequests(); } }, 'Show all')) : null);
    const imp = $('#regImport');
    if (imp) { imp.disabled = !S.caps.sample; imp.title = S.caps.sample ? 'Reads the filled-in request form and starts a request from it' : 'Reading request forms is not available in this view'; }
    const cnt = (k) => all.filter(r => stageOf(r) === k).length;
    const short = all.filter(r => stageOf(r) !== 'sent' && requestChecks(r).some(c => c.ok === false)).length;
    const parts = [`${open} open request${open === 1 ? '' : 's'}`];
    if (cnt('approved')) parts.push(`${cnt('approved')} ready to send`);
    if (cnt('sent')) parts.push(`${cnt('sent')} sent`);
    const sub = $('#boardSub'); if (sub) sub.textContent = all.length ? `${S.town}: ${listJoin(parts)}.${short ? ` ${short} open request${short > 1 ? 's show' : ' shows'} a shortfall.` : ''}` : `${S.town}: no requests yet.`;
    fill($('#boardSwitch'), segmented([['board', 'Board'], ['list', 'List'], ['map', 'Map']], S.boardView, (k) => { S.boardView = k; lsSet('caw.boardView', k); renderRequests(); }, 'Show requests as'));
    renderRequestsBody();
    const lb = $('#lettersBox'); if (lb && !lb.contains(document.activeElement)) fill(lb, lettersPanel());
  }
  function renderRequestsBody() {
    const box = $('#boardBody');
    if (!box) return;
    if (S.boardView === 'map') {
      fill(box, h('div', { class: 'boardmap' }, boardMapEl()));
      initBoardMap();
      return;
    }
    const rows = boardRows();
    if (!rows.length) {
      fill(box, h('div', { class: 'empty' }, S.requests.length && S.regFilter ? h('p', {}, 'No requests match the search.') : [
        h('p', {}, 'No requests yet.'), h('p', { class: 'muted' }, 'Start one with New request, or import the filled-in request form as a PDF.'),
        h('div', { class: 'row center' }, h('button', { class: 'btn primary', onclick: () => newRequest() }, icon('plus'), 'New request'))]));
      return;
    }
    if (S.boardView === 'list') { fill(box, requestTable(rows)); return; }
    const hints = { received: 'Set the site and demand, then run the analysis', analysed: 'Review the response and approve it', approved: 'Send the response to the developer', sent: 'Responses issued' };
    fill(box, h('div', { class: 'board' }, ...STAGES.map(([k, label]) => {
      let list = rows.filter(r => stageOf(r) === k);
      const total = list.length;
      const limit = k === 'sent' && !S.boardAllSent ? 12 : Infinity;
      list = list.slice(0, limit);
      return h('section', { class: 'lane ' + k, 'aria-label': label },
        h('header', {}, h('h2', {}, label), h('span', { class: 'count' }, String(total))),
        h('p', { class: 'lane-hint' }, hints[k]),
        h('div', { class: 'cards' }, ...list.map(requestCard),
          total > list.length ? h('button', { class: 'btn quiet', onclick: () => { S.boardAllSent = true; renderRequestsBody(); } }, `Show all ${total}`) : null,
          !total ? h('p', { class: 'lane-empty' }, 'None') : null));
    })));
  }
  function requestCard(r) {
    const w = calcWater(r), res = r.results || {}, k = stageOf(r);
    const zone = res.supply ? res.supply.current : '';
    const checks = requestChecks(r);
    const noMail = (k === 'analysed' || k === 'approved') && !isEmail(r.developerEmail);
    const shortfall = checks.some(c => c.ok === false);
    return h('article', { class: 'rcard', tabindex: 0, role: 'button', 'aria-label': `Open request ${r.requestNo || ''}`, onclick: () => openRequest(r._id), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRequest(r._id); } } },
      h('div', { class: 'rc-top' }, h('span', { class: 'rc-no' }, r.requestNo || 'No number yet'), h('span', { class: 'rc-age' + (turnaround(r).overdue ? ' late' : ''), title: (r.createdAt ? 'Received ' + dateZA(r.createdAt) : '') + (turnaround(r).overdue ? `; past the ${turnaround(r).target}-day response target` : '') }, age(k === 'sent' && r.sent ? r.sent.at : r.createdAt || r.updatedAt))),
      h('div', { class: 'rc-name' }, r.devName || 'Unnamed development'),
      h('div', { class: 'rc-meta' }, [r.erf, suburbOf(r.address)].filter(Boolean).join(', ') || r.developer || ''),
      h('div', { class: 'rc-foot' },
        h('span', { class: 'rc-demand' }, Number.isFinite(w.aaddUsed) ? `${fmt(w.aaddUsed, 1)} kℓ/day` : 'demand not set'),
        zone ? h('span', { class: 'rc-zone' }, zone) : null,
        res.runAt ? h('span', { class: 'rc-checks' }, ...checks.map(c => h('i', { class: c.ok === undefined ? 'na' : c.ok ? 'ok' : 'bad', title: `${c.k}: ${c.ok === undefined ? 'not assessed' : c.ok ? 'sufficient' : 'insufficient'} (${c.v})` }, c.k[0]))) : null),
      shortfall || noMail || turnaround(r).overdue ? h('div', { class: 'rc-flags' }, turnaround(r).overdue ? h('span', { class: 'flag bad' }, `${Math.round(turnaround(r).days)} days open`) : null, shortfall ? h('span', { class: 'flag bad' }, 'Shortfall') : null, noMail ? h('span', { class: 'flag' }, 'No developer email') : null) : null);
  }
  function requestTable(rows) {
    const tb = h('tbody');
    for (const r of rows) {
      const res = r.results || {}, w = calcWater(r);
      tb.append(h('tr', { class: 'click', tabindex: 0, onclick: () => openRequest(r._id), onkeydown: (e) => { if (e.key === 'Enter') openRequest(r._id); } },
        h('td', {}, h('div', { class: 'reqno' }, r.requestNo || '–'), h('div', { class: 'small muted' }, Number.isFinite(receivedAt(r)) ? 'received ' + dateZA(new Date(receivedAt(r)).toISOString()) : '')),
        h('td', {}, stagePill(r), turnaround(r).overdue ? h('div', { class: 'small bad' }, `${Math.round(turnaround(r).days)} days open`) : (stageOf(r) !== 'sent' && Number.isFinite(turnaround(r).days) ? h('div', { class: 'small muted' }, `${Math.round(turnaround(r).days)} d`) : null)),
        h('td', {}, h('div', {}, r.devName || '–'), h('div', { class: 'muted small' }, [r.erf, r.address].filter(Boolean).join(', ') || r.developer || '')),
        h('td', { class: 'num' }, fmt(w.aaddUsed, 1)),
        h('td', { class: 'small' }, res.supply ? res.supply.current || '–' : h('span', { class: 'muted' }, '–')),
        h('td', {}, res.runAt ? h('span', { class: 'rc-checks' }, ...requestChecks(r).map(c => h('i', { class: c.ok === undefined ? 'na' : c.ok ? 'ok' : 'bad', title: `${c.k}: ${c.v}` }, c.k[0]))) : h('span', { class: 'muted small' }, 'not analysed')),
        h('td', { class: 'small' }, isEmail(r.developerEmail) ? r.developerEmail : h('span', { class: 'muted' }, '–'))));
    }
    return h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
      h('thead', {}, h('tr', {}, ...['Request', 'Stage', 'Development', 'Demand kℓ/day', 'Supply zone', 'Outcome', 'Developer email'].map((t, i) => h('th', { class: i === 3 ? 'num' : null }, t)))), tb));
  }
  // ---- map of the request sites
  function boardMapEl() {
    if (S.boardMapEl) return S.boardMapEl;
    S.boardMapEl = h('div', { class: 'mapbox', id: 'boardMapBox' },
      h('canvas', { id: 'boardMap', 'aria-label': 'Map of the request sites on the water network' }),
      h('div', { class: 'legend' }, h('div', { class: 'lh' }, 'Requests'), ...STAGES.map(([k, t]) => h('div', { class: 'li' }, h('span', { class: 'dotc', style: { background: STAGE_COLORS[k] } }), t))),
      h('div', { class: 'placeholder' }, 'The network appears here once the status quo model has loaded.'));
    return S.boardMapEl;
  }
  function initBoardMap() {
    const el = S.boardMapEl, e = S.engines.sq;
    if (el && (!e || !e.geo)) el.querySelector('.placeholder').hidden = false;
    if (!el || !e || !e.geo || !el.isConnected) return;
    const cv = el.querySelector('canvas');
    el.querySelector('.placeholder').hidden = true;
    let m = S.maps.board;
    if (!m || m.c !== cv) {
      m = makeMap(cv, 'board', 'sq');
      m.onClick = (p) => { if (p.hit && p.hit.kind === 'marker' && p.hit.m.id) openRequest(p.hit.m.id); };
      const touched = () => { m._touched = true; };
      cv.addEventListener('pointerdown', touched); cv.addEventListener('wheel', touched, { passive: true });
    }
    const fresh = m.geo !== e.geo;
    bindMap(m, 'sq', e);
    if (fresh) { m._fitKey = null; m._touched = false; }
    if (m.mode !== 'zone') m.setMode('zone');
    updateBoardMarkers();
  }
  function updateBoardMarkers() {
    const m = S.maps.board, e = S.engines.sq;
    if (!m || !m.geo || !e) return;
    const cm = Geo.cmFromWkt(e.summary.crs);
    const ms = townRequests().filter(r => r.location).map(r => {
      const [x, y] = Geo.toTM(r.location.lat, r.location.lon, cm);
      return { kind: 'pt', x, y, id: r._id, label: r.requestNo || '', color: STAGE_COLORS[stageOf(r)] };
    });
    m.setMarkers(ms);
    const key = ms.map(p => p.id).sort().join('|');
    if (m._fitKey !== key && !m._touched) {
      m._fitKey = key;
      if (ms.length) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const p of ms) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
        const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = Math.max(2500, (x1 - x0) * 0.65, (y1 - y0) * 0.65);
        m.fit({ x0: cx - hw, x1: cx + hw, y0: cy - hw, y1: cy + hw }, true);
      } else m.fit(null, true);
    }
  }

  // ================================================================ register of final letters (2024 to 2026)
  // The signed final feedback letters issued before this workbench, read into a register: what each said about the supply zone,
  // storage, pressure, fire flow and the treatment works. They count on the zone and catchment ledgers as earlier decisions.
  S.letters = [];
  const townLetters = () => S.letters.filter(l => !l.town || l.town === S.town);
  const normZone = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\b(reservoirs?|tower|zone|complex|supply|distribution|the)\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
  /** earlier letters on a supply zone, by the zone name they gave */
  function lettersForZone(name) {
    const k = normZone(name);
    if (k.length < 3) return [];
    return townLetters().filter(l => { const z = normZone(l.water && l.water.zoneCurrent); return z && (z === k || z.startsWith(k + ' ') || k.startsWith(z + ' ') || z.split(' ')[0] === k.split(' ')[0] && z.split(' ')[0].length > 4); });
  }
  /** earlier letters on a treatment works catchment */
  const lettersForWwtw = (c) => townLetters().filter(l => l.sewer && l.sewer.wwtw && (catchmentByName(l.sewer.wwtw) || {}).key === c.key);
  const letterOk = (v) => /^suff/i.test(String(v || '')) ? true : /^insuff/i.test(String(v || '')) ? false : null;
  /** a letter's water outcome: all sufficient, a shortfall, or not stated */
  function letterWater(l) {
    const w = l.water || {};
    if (!w.present) return null;
    const v = [w.storage, w.pressure, w.fire].map(letterOk);
    if (v.some(x => x === false)) return false;
    return v.some(x => x === true) ? true : null;
  }
  function letterSewer(l) {
    const s = l.sewer || {};
    if (!s.present) return null;
    const v = [s.wwtwSq, s.networkSq, s.networkFuture].map(letterOk);
    if (/no existing|no .*infrastructure/i.test(s.conclusion || '')) return false;
    if (v.some(x => x === false)) return false;
    return v.some(x => x === true) ? true : null;
  }
  const okPill = (v, t) => h('span', { class: 'okpill ' + (v === true ? 'ok' : v === false ? 'bad' : 'na') }, v === true ? 'Sufficient' : v === false ? (t || 'Shortfall') : 'Not read');
  const letterYear = (l) => { const m = String(l.requestNo || '').match(/(\d{4})/); return m ? Number(m[1]) : null; };
  function lettersPanel() {
    const all = townLetters();
    if (!all.length) return null;
    const q = String(S.letterQ || '').trim().toLowerCase();
    const has = (s) => String(s || '').toLowerCase().includes(q);
    const scans = all.filter(l => l.unread).length;
    const list = all.filter(l => (S.letterScans || !l.unread) && (!q || [l.requestNo, l.site, l.erf, l.address, l.suburb, l.water && l.water.zoneCurrent, l.sewer && l.sewer.wwtw].some(has)))
      .sort((a, b) => (letterYear(b) || 0) - (letterYear(a) || 0) || String(b.requestNo).localeCompare(String(a.requestNo), 'en', { numeric: true }));
    const read = all.filter(l => (l.water && l.water.present) || (l.sewer && l.sewer.present)).length;
    const short = all.filter(l => letterWater(l) === false || letterSewer(l) === false).length;
    const open = !!S.lettersOpen;
    const max = S.lettersAll ? list.length : 60;
    const tb = h('tbody');
    for (const l of list.slice(0, max)) {
      const isOpen = S.letterOpen === l._id;
      const tog = () => { S.letterOpen = isOpen ? null : l._id; fill($('#lettersBox'), lettersPanel()); };
      tb.append(h('tr', { class: 'click' + (isOpen ? ' open' : ''), tabindex: 0, 'aria-expanded': String(isOpen), onclick: tog, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tog(); } } },
        h('td', { class: 'nowrap' }, `${l.requestNo || '–'}${l.rev ? ` Rev. ${l.rev}` : ''}`),
        h('td', {}, h('div', {}, l.site || l.erf || '–'), h('div', { class: 'small muted' }, [l.address, l.suburb].filter(Boolean).join(', '))),
        h('td', { 'data-k': 'Zone' }, (l.water && l.water.zoneCurrent) || h('span', { class: 'muted' }, '–')),
        h('td', { 'data-k': 'Water' }, l.unread ? h('span', { class: 'small muted' }, 'scanned') : okPill(letterWater(l))),
        h('td', { 'data-k': 'Works' }, (l.sewer && l.sewer.wwtw) || h('span', { class: 'muted' }, '–')),
        h('td', { 'data-k': 'Sewer' }, l.unread ? h('span', { class: 'small muted' }, 'scanned') : okPill(letterSewer(l))),
        h('td', { 'data-k': 'Status', class: 'small' }, l.reportStatus || h('span', { class: 'muted' }, '–'))));
      if (isOpen) tb.append(h('tr', { class: 'detail' }, h('td', { colspan: 7 }, letterDetail(l))));
    }
    const head = h('button', { class: 'disclose', type: 'button', 'aria-expanded': String(open), onclick: () => { S.lettersOpen = !open; fill($('#lettersBox'), lettersPanel()); } },
      h('span', { class: 'h2' }, 'Final letters, 2024 to 2026'),
      h('span', { class: 'small muted' }, `${all.length} letters, ${read} with readable text${short ? `, ${short} with a shortfall` : ''}`));
    if (!open) return h('section', { class: 'panel letters' }, head);
    return h('section', { class: 'panel letters' }, head,
      h('p', { class: 'small muted measure' }, `The signed final feedback letters issued before this workbench. They count on the supply zone and treatment works ledgers as earlier decisions.${scans ? ` ${scans} are scans without a text layer: they are listed by number only.` : ''}`),
      h('div', { class: 'toolbar' }, segmented([['text', `With text (${read})`], ['all', `All letters (${all.length})`]], S.letterScans ? 'all' : 'text', (k) => { S.letterScans = k === 'all'; fill($('#lettersBox'), lettersPanel()); }, 'Letters to list'),
      h('label', { class: 'search' }, icon('search'), h('span', { class: 'sr-only' }, 'Search the letters'),
        h('input', { type: 'search', placeholder: 'Search number, erf, suburb, zone, works', value: S.letterQ || '', oninput: (e) => { S.letterQ = e.target.value; const b = $('#lettersBox'); const pos = e.target.selectionStart; fill(b, lettersPanel()); const inp = b.querySelector('input[type=search]'); if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (err) { /* ignore */ } } } }))),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid letters' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Request'), h('th', {}, 'Site'), h('th', {}, 'Supply zone'), h('th', {}, 'Water'), h('th', {}, 'Treatment works'), h('th', {}, 'Sewer'), h('th', {}, 'Status'))), tb)),
      list.length > max ? h('div', { class: 'row' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.lettersAll = true; fill($('#lettersBox'), lettersPanel()); } }, `Show all ${list.length}`)) : null,
      !list.length ? h('p', { class: 'small muted' }, 'No letter matches the search.') : null);
  }
  function letterDetail(l) {
    const w = l.water || {}, s = l.sewer || {};
    const kv = (k, v) => v === null || v === undefined || v === '' ? null : h('li', {}, h('span', { class: 'muted' }, k + ': '), String(v));
    return h('div', { class: 'zdetail' },
      h('div', { class: 'zcol' }, h('h3', {}, 'Water'),
        w.present ? h('ul', { class: 'plainlist small' }, kv('Zone now', w.zoneCurrent), kv('Zone in future', w.zoneFuture), kv('Storage', w.storage), kv('Backup', Number.isFinite(num(w.backupHours)) ? `${w.backupHours} h` : null), kv('Pressure', w.pressure),
          kv('Static / minimum pressure', Number.isFinite(num(w.sqStatic)) ? `${w.sqStatic} / ${w.sqMin ?? '–'} m` : null), kv('Fire flow', w.fire), kv('For the developer', w.recDeveloper), kv('For MMM', w.recMMM)) : h('p', { class: 'small muted' }, 'No water part, or the scan has no text.')),
      h('div', { class: 'zcol' }, h('h3', {}, 'Sewer'),
        s.present ? h('ul', { class: 'plainlist small' }, kv('Works', s.wwtw), kv('Works now / future', [s.wwtwSq, s.wwtwFuture].filter(Boolean).join(' / ')), kv('Network now / with the development', [s.networkSq, s.networkFuture].filter(Boolean).join(' / ')),
          kv('Conclusion', s.conclusion), kv('Recommendation', s.recommendation)) : h('p', { class: 'small muted' }, 'No sewer part, or the scan has no text.'),
        l.zoningApplied || l.additionalInfo ? h('p', { class: 'small muted' }, [l.zoningApplied, l.additionalInfo].filter(Boolean).join('. ')) : null));
  }

  // ================================================================ request: data
  function blankRequest() {
    return {
      requestNo: '', applicant: '', applicantEmail: '', developer: '', developerContact: '', developerEmail: '', developerPhone: '',
      devName: '', date: new Date().toLocaleDateString('en-ZA'), address: '', erf: '',
      zoningCurrent: '', devType: '', zoningFuture: '', constructionStart: '', connectionDate: '', unitsExisting: '', unitsFuture: '', gla: '',
      description: '', sdf: 'Yes', urbanEdge: 'Yes', maxFloorArea: '', standSize: '', bathroomsExisting: '', toiletsExisting: '', bathroomsFuture: '', toiletsFuture: '', roofArea: '',
      water: { aaddPerUnit: '', aaddUnit: 'ℓ/unit/day', unitType: '', units: '', aaddKld: '', peakFactor: '', peakLps: '', fireRiskCurrent: 'Low risk', fireRiskProposed: 'Low risk', fireFlow: '', onsiteStorage: 'No', storageVolume: '' },
      sewer: { adwfPerUnit: '', adwfUnit: 'ℓ/unit/day', unitType: '', units: '', adwfKld: '', peakFactor: '', pdwfLps: '' },
      requestedBy: '', onBehalfOf: '', signedDate: '',
      town: S.town, location: null, analysis: { nodes: {}, ground: '', fireKey: '', fireFlow: '', residual: '' },
      status: 'Draft', results: null, response: {}, responseEdited: [], zoningAppliedLabel: '', sdfZoning: '', log: []
    };
  }
  /** a stored request with today's defaults filled in (older requests kept "nodeSQ / nodeFU" and the status "Finalised") */
  function normaliseRequest(r) {
    const b = blankRequest();
    const req = Object.assign(b, r);
    req.water = Object.assign(blankRequest().water, r.water || {});
    req.sewer = Object.assign(blankRequest().sewer, r.sewer || {});
    req.analysis = Object.assign(blankRequest().analysis, r.analysis || {});
    req.analysis.nodes = Object.assign({}, req.analysis.nodes || {});
    if (req.analysis.nodeSQ && !req.analysis.nodes.sq) req.analysis.nodes.sq = req.analysis.nodeSQ;
    if (req.analysis.nodeFU && !req.analysis.nodes.long) req.analysis.nodes.long = req.analysis.nodeFU;
    req.status = normStatus(req.status);
    req.log = Array.isArray(r.log) ? r.log : [];
    return req;
  }
  function newRequest(prefill) {
    const req = Object.assign(blankRequest(), prefill || {});
    S.cur = { id: uid(), req, dirty: true, isNew: true };
    S.reqTab = 'request';
    show('request');
  }
  function openRequest(id) {
    const r = S.requests.find(x => x._id === id);
    if (!r) return;
    const req = normaliseRequest(JSON.parse(JSON.stringify(r)));
    S.cur = { id, req, dirty: false };
    const k = stageOf(req);
    S.reqTab = k === 'approved' || k === 'sent' ? 'approve' : k === 'analysed' ? 'capacity' : (req.location ? 'site' : 'request');
    show('request');
  }
  function getPath(o, p) { return p.split('.').reduce((a, k) => (a ? a[k] : undefined), o); }
  function setPath(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (!a[ks[i]]) a[ks[i]] = {}; a = a[ks[i]]; } a[ks[ks.length - 1]] = v; }
  function markDirty() { if (S.cur) { S.cur.dirty = true; const b = $('#saveBtn'); if (b) b.disabled = false; } }
  function logEvent(req, action, extra) { req.log = req.log || []; req.log.push(Object.assign({ at: new Date().toISOString(), by: S.me.id || '', action }, extra || {})); }

  // computed demands
  function calcWater(req) {
    const w = req.water || {};
    const per = num(w.aaddPerUnit), n = num(w.units), pf = num(w.peakFactor);
    const unitIsKl = /kℓ|kl\b|kilolit|m3|m³/i.test(w.aaddUnit || '');
    const aadd = Number.isFinite(per) && Number.isFinite(n) ? per * n / (unitIsKl ? 1 : 1000) : NaN;
    const aaddUsed = Number.isFinite(num(w.aaddKld)) ? num(w.aaddKld) : aadd;
    const peak = Number.isFinite(aaddUsed) && Number.isFinite(pf) ? aaddUsed * pf / 86.4 : NaN;
    return { aadd, aaddUsed, peak, devLps: Number.isFinite(aaddUsed) ? aaddUsed / 86.4 : 0 };
  }
  function calcSewer(req) {
    const s = req.sewer || {};
    const per = num(s.adwfPerUnit), n = num(s.units), pf = num(s.peakFactor);
    const unitIsKl = /kℓ|kl\b|kilolit|m3|m³/i.test(s.adwfUnit || '');
    const adwf = Number.isFinite(per) && Number.isFinite(n) ? per * n / (unitIsKl ? 1 : 1000) : NaN;
    const used = Number.isFinite(num(s.adwfKld)) ? num(s.adwfKld) : adwf;
    const pdwf = Number.isFinite(used) && Number.isFinite(pf) ? used * pf / 86.4 : NaN;
    return { adwf, pdwf };
  }
  function fireSpec(req) {
    const a = req.analysis || {};
    const table = S.settings.fireTable || Report.FIRE_TABLE;
    let cat = table.find(f => f.key === a.fireKey);
    if (!cat) { const g = Report.fireCategory(req.water && req.water.fireRiskProposed); cat = table.find(f => f.key === g.key) || g; }
    const q = Number.isFinite(num(a.fireFlow)) ? num(a.fireFlow) : Number.isFinite(num(req.water && req.water.fireFlow)) && num(req.water.fireFlow) > 0 ? num(req.water.fireFlow) : cat.flow;
    const residual = Number.isFinite(num(a.residual)) ? num(a.residual) : cat.residual;
    return { cat, q, residual, rest: cat.rest, start: S.settings.fireStart, end: S.settings.fireEnd };
  }

  // ================================================================ request: page
  const FIELDS = {
    application: [
      ['requestNo', 'Request number'], ['date', 'Date received'], ['devName', 'Development name'], ['erf', 'Erf, holding or farm number'], ['address', 'Street address', 'wide2'],
      ['zoningCurrent', 'Current zoning'], ['devType', 'Type of development (new, re-zoning, consent use)'], ['zoningFuture', 'Future zoning'],
      ['constructionStart', 'Construction starts'], ['connectionDate', 'Connection to the municipal network'],
      ['unitsExisting', 'Existing residential units'], ['unitsFuture', 'Future residential units'], ['gla', 'Commercial floor area (m²)'],
      ['sdf', 'In line with the latest SDF?', 'yn'], ['urbanEdge', 'Inside the latest urban edge?', 'yn'],
      ['description', 'Type and extent of the development', 'text']
    ],
    contacts: [
      ['developer', 'Developer'], ['developerContact', 'Contact person'], ['developerEmail', 'Developer email', 'email'], ['developerPhone', 'Phone'],
      ['applicant', "Developer's civil engineer"], ['applicantEmail', 'Engineer email', 'email']
    ],
    specifics: [
      ['maxFloorArea', 'Maximum floor area allowed (m²)'], ['standSize', 'Stand size (m²)'], ['bathroomsExisting', 'Current bathrooms or showers'],
      ['toiletsExisting', 'Current toilets'], ['bathroomsFuture', 'Future bathrooms or showers'], ['toiletsFuture', 'Future toilets'], ['roofArea', 'Total roof area (m²)']
    ],
    water: [
      ['water.unitType', 'Unit type'], ['water.units', 'Number of units'], ['water.aaddPerUnit', 'Demand per unit'], ['water.aaddUnit', 'Per-unit basis (e.g. ℓ/bed/day)'],
      ['water.aaddKld', 'Annual average daily demand (kℓ/day)', 'calcW'], ['water.peakFactor', 'Peak factor'], ['water.peakLps', 'Peak demand (ℓ/s)', 'calcP'],
      ['water.fireRiskCurrent', 'Current fire risk category', 'fire'], ['water.fireRiskProposed', 'Proposed fire risk category', 'fire'], ['water.fireFlow', 'Fire flow (ℓ/s, if stated)'],
      ['water.onsiteStorage', 'On-site storage planned', 'yn'], ['water.storageVolume', 'On-site storage volume (kℓ)']
    ],
    sewer: [
      ['sewer.unitType', 'Unit type'], ['sewer.units', 'Number of units'], ['sewer.adwfPerUnit', 'Flow per unit'], ['sewer.adwfUnit', 'Per-unit basis'],
      ['sewer.adwfKld', 'Average dry weather flow (kℓ/day)', 'calcS'], ['sewer.peakFactor', 'Peak factor'], ['sewer.pdwfLps', 'Peak dry weather flow (ℓ/s)', 'calcPS']
    ],
    sign: [['requestedBy', 'Requested by'], ['onBehalfOf', 'On behalf of'], ['signedDate', 'Date signed']]
  };
  function fieldEl(key, label, kind) {
    const req = S.cur.req;
    const id = 'f_' + key.replace(/\./g, '_');
    let input;
    const val = getPath(req, key) ?? '';
    const onch = (e) => { setPath(req, key, e.target.value); markDirty(); if (/^water\.|^sewer\./.test(key)) updateCalcHints(); if (kind === 'email') checkEmail(e.target); if (key === 'requestNo' || key === 'devName') renderReqHeadText(); };
    if (kind === 'yn') input = h('select', { id, onchange: onch }, ...['Yes', 'No'].map(o => h('option', { selected: val === o }, o)));
    else if (kind === 'fire') {
      const opts = (S.settings.fireTable || Report.FIRE_TABLE).map(f => f.label);
      const cur = opts.find(o => Report.fireCategory(o).key === Report.fireCategory(val).key) || val;
      input = h('select', { id, onchange: onch }, ...opts.map(o => h('option', { selected: o === cur, value: o }, o)));
      if (!val) setPath(req, key, cur);
    } else if (kind === 'text') input = h('textarea', { id, oninput: onch }, val);
    else input = h('input', { id, value: val, oninput: onch, type: kind === 'email' ? 'email' : null, autocomplete: kind === 'email' ? 'email' : null, inputmode: /units|Size|Area|Factor|PerUnit|Kld|Lps|Flow|Volume|gla/i.test(key) ? 'decimal' : null });
    const wrap = h('div', { class: 'field' + (kind === 'text' || kind === 'wide2' ? ' wide' : '') }, h('label', { for: id }, label), input);
    if (kind && kind.startsWith('calc')) wrap.append(h('span', { class: 'calc', id: id + '_hint' }));
    if (kind === 'email') { wrap.append(h('span', { class: 'hint', id: id + '_hint' })); setTimeout(() => checkEmail(input), 0); }
    return wrap;
  }
  function checkEmail(inp) {
    const hint = $('#' + inp.id + '_hint');
    const v = inp.value.trim();
    if (hint) hint.textContent = v && !isEmail(v) ? 'This does not look like an email address' : '';
    inp.classList.toggle('invalid', !!v && !isEmail(v));
  }
  function updateCalcHints() {
    if (!S.cur) return;
    const cw = calcWater(S.cur.req), cs = calcSewer(S.cur.req);
    const set = (id, text) => { const e = $('#' + id); if (e) e.textContent = text; };
    set('f_water_aaddKld_hint', Number.isFinite(cw.aadd) ? `calculated: ${fmt(cw.aadd, 2)} kℓ/day` : '');
    set('f_water_peakLps_hint', Number.isFinite(cw.peak) ? `calculated: ${fmt(cw.peak, 2)} ℓ/s` : '');
    set('f_sewer_adwfKld_hint', Number.isFinite(cs.adwf) ? `calculated: ${fmt(cs.adwf, 2)} kℓ/day` : '');
    set('f_sewer_pdwfLps_hint', Number.isFinite(cs.pdwf) ? `calculated: ${fmt(cs.pdwf, 2)} ℓ/s (excluding infiltration)` : '');
    renderReqHeadText();
  }
  const REQ_TABS = [['request', 'Request'], ['site', 'Site'], ['capacity', 'Capacity'], ['response', 'Response'], ['approve', 'Approve and send']];
  function renderRequest() {
    const v = $('#view-request');
    togglePick(false);
    if (!S.cur) {
      fill(v, h('div', { class: 'empty' }, h('p', {}, 'No request is open.'), h('div', { class: 'row center' }, h('button', { class: 'btn primary', onclick: () => newRequest() }, icon('plus'), 'New request'), h('button', { class: 'btn', onclick: () => show('requests') }, 'All requests'))));
      return;
    }
    const req = S.cur.req;
    const tab = S.reqTab || 'request';
    const done = { request: !!(req.requestNo && Number.isFinite(calcWater(req).aaddUsed)), site: !!req.location, capacity: !!req.results, response: !!(req.results && req.response && req.response.storageConclusion), approve: stageOf(req) === 'sent' };
    const head = h('div', { class: 'reqhead' },
      h('button', { class: 'btn quiet back', onclick: () => show('requests') }, icon('back'), 'All requests'),
      h('div', { class: 'rh-main' },
        h('div', { class: 'rh-title' }, h('h1', { id: 'rhTitle' }), stagePill(req)),
        h('div', { class: 'rh-actions' },
          h('button', { class: 'btn', id: 'saveBtn', disabled: S.cur.dirty ? null : true, onclick: () => doSave() }, 'Save'),
          h('button', { class: 'btn primary', id: 'runBtn', onclick: () => { S.reqTab = 'capacity'; renderRequest(); runAnalysis(); } }, icon('play'), 'Run analysis'))),
      h('p', { class: 'rh-sub', id: 'rhSub' }),
      requestTimeline(req, S.cur),
      h('nav', { class: 'steps', role: 'tablist', 'aria-label': 'Request steps' }, ...REQ_TABS.map(([k, t], i) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), class: (k === tab ? 'on' : '') + (done[k] ? ' done' : ''), onclick: () => { S.reqTab = k; renderRequest(); } },
        h('span', { class: 'n' }, done[k] && k !== tab ? icon('check') : String(i + 1)), h('span', { class: 't' }, t)))));
    const withMap = tab === 'site' || tab === 'capacity';
    const body = tab === 'request' ? requestTab() : tab === 'site' ? siteTab() : tab === 'capacity' ? capacityTab() : tab === 'response' ? responseTab() : approveTab();
    fill(v, head, withMap ? h('div', { class: 'workspace' }, h('div', { class: 'col' }, body), h('aside', { class: 'mapdock', 'aria-label': 'Site map' }, reqMapEl(), h('div', { class: 'facts', id: 'reqFacts' }))) : body);
    renderReqHeadText();
    if (tab === 'request') updateCalcHints();
    if (withMap) { initRequestMap(); updateLocationInfo(); }
    if (tab === 'site') { renderErfFinder(); renderPlanCard(); renderLayoutCard(); }
    if (tab === 'capacity') { renderFireHint(); renderResults(); updateSewerHint(); renderSewerResults(); }
    if (tab === 'response') renderResponse();
  }
  /** where the request stands: received, analysed, approved, sent, with dates and the response due date */
  function requestTimeline(req, cur) {
    const k = stageOf(req), idx = STAGES.findIndex(s => s[0] === k);
    const t = turnaround(req), t0 = receivedAt(req);
    const at = { received: Number.isFinite(t0) ? new Date(t0).toISOString() : null, analysed: req.results && req.results.runAt, approved: req.approval && req.approval.at, sent: req.sent && req.sent.at };
    const sub = {
      received: cur && cur.isNew ? 'not saved yet' : Number.isFinite(t0) ? dateZA(at.received) : 'date unknown',
      analysed: at.analysed ? dateZA(at.analysed) : idx < 1 ? 'next: run the analysis' : '',
      approved: at.approved ? `${dateZA(at.approved)}${req.approval && req.approval.name ? ', ' + req.approval.name : ''}` : idx === 1 ? 'next: approve the response' : '',
      sent: at.sent ? `${dateZA(at.sent)}${req.sent && req.sent.to ? ' to ' + req.sent.to : ''}` : idx === 2 ? 'next: send to the developer' : ''
    };
    const due = Number.isFinite(t0) && k !== 'sent' ? h('span', { class: 'due' + (t.overdue ? ' late' : '') }, t.overdue ? `${Math.ceil(t.days - t.target)} days past the ${t.target}-day target` : `respond by ${dateZA(new Date(t0 + t.target * 86400000).toISOString())}`) : null;
    return h('ol', { class: 'timeline', 'aria-label': 'Progress of the request' }, ...STAGES.map(([s, label], i) => h('li', { class: (i <= idx ? 'done' : '') + (i === idx ? ' now' : '') + (i === idx + 1 ? ' next' : '') },
      h('span', { class: 'tdot', 'aria-hidden': 'true' }, i < idx ? icon('check') : null), h('span', { class: 'tl' }, label), h('span', { class: 'ts' }, sub[s]), s === 'received' ? due : null)));
  }
  function renderReqHeadText() {
    if (!S.cur) return;
    const req = S.cur.req, w = calcWater(req);
    const t = $('#rhTitle'); if (t) t.textContent = req.requestNo || 'New request';
    const s = $('#rhSub'); if (s) s.textContent = [req.devName, [req.erf, suburbOf(req.address)].filter(Boolean).join(', '), Number.isFinite(w.aaddUsed) ? `${fmt(w.aaddUsed, 1)} kℓ/day` : ''].filter(Boolean).join('. ') || 'Fill in the request details';
  }
  function requestTab() {
    const fs = (t, list, open) => h('section', { class: 'fsec' }, h('h2', {}, t), h('div', { class: 'fgrid' }, ...list.map(([k, l, kind]) => fieldEl(k, l, kind))));
    const more = (t, list, open) => h('details', { class: 'fsec more', open: open ? true : null }, h('summary', {}, t), h('div', { class: 'fgrid' }, ...list.map(([k, l, kind]) => fieldEl(k, l, kind))));
    const req = S.cur.req;
    return h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, 'Request details'), h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => importPdfInto(), disabled: !S.caps.sample ? true : null, title: S.caps.sample ? 'Reads the filled-in request form and fills in the details' : 'Reading request forms is not available in this view' }, icon('file'), 'Fill from request PDF'),
        req.pdf && req.pdf.assetId ? h('a', { class: 'btn quiet', href: '/_blob/' + req.pdf.assetId, target: '_blank', rel: 'noopener' }, 'Open the request PDF') : null)),
      h('div', { class: 'formstack' },
        fs('Application', FIELDS.application), fs('Developer and contacts', FIELDS.contacts), fs('Water demand', FIELDS.water),
        more('Development specifics', FIELDS.specifics), more('Sewer contribution', FIELDS.sewer, sewerWanted(req)), more('Signed by', FIELDS.sign)),
      h('div', { class: 'panel-foot' }, h('button', { class: 'btn primary', onclick: async () => { if (S.cur.dirty && S.cur.req.requestNo) await doSave(true); S.reqTab = 'site'; renderRequest(); } }, 'Next: the site')));
  }
  async function doSave(silent, cur = S.cur) {
    if (!cur) return false;
    const req = cur.req;
    if (!req.requestNo) { toast('Enter the request number before saving'); if (S.cur === cur && S.reqTab !== 'request') { S.reqTab = 'request'; renderRequest(); } setTimeout(() => { const i = $('#f_requestNo'); if (i) i.focus(); }, 50); return false; }
    if (cur.isNew) { cur.id = slug(req.requestNo) + '-' + uid().slice(-4); cur.isNew = false; logEvent(req, 'received'); }
    try {
      await saveRequest(req, cur); cur.dirty = false;
      if (S.cur === cur) { const b = $('#saveBtn'); if (b) b.disabled = true; }
      if (!silent) toast('Saved');
      return true;
    } catch (e) { toast('Not saved: ' + (e.code || e.message)); return false; }
  }

  // ---------------------------------------------------------------- site
  function siteTab() {
    const req = S.cur.req;
    const nodeFields = HKEYS.filter(k => S.engines[k] || activeModel(S.town, k)).map(k => h('div', { class: 'field' }, h('label', { for: 'node_' + k }, `Connection node, ${hLabel(k).toLowerCase()}`),
      h('input', { id: 'node_' + k, value: req.analysis.nodes[k] || '', placeholder: 'nearest node', onchange: (e) => { req.analysis.nodes[k] = e.target.value.trim(); markDirty(); updateLocationInfo(); } })));
    return h('div', { class: 'stack' },
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Where is the site?')),
        h('div', { class: 'formstack' },
          h('div', { class: 'field' }, h('label', { for: 'latlon' }, 'Coordinates (latitude, longitude)'),
            h('div', { class: 'row nowrap' }, h('input', { id: 'latlon', class: 'grow', placeholder: '-29.11658, 26.17505', value: req.location ? `${Number(req.location.lat).toFixed(6)}, ${Number(req.location.lon).toFixed(6)}` : '', onkeydown: (e) => { if (e.key === 'Enter') setLocationFromInput(); } }),
              h('button', { class: 'btn', id: 'setLoc', onclick: () => setLocationFromInput() }, 'Set'),
              h('button', { class: 'btn', onclick: () => { togglePick(true); const mb = $('#reqMapBox'); if (mb) mb.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } }, icon('pin'), 'Pick on the map'))),
          h('div', { id: 'erfFind' }),
          h('div', { id: 'locInfo' }),
          h('details', { class: 'more' }, h('summary', {}, 'Connection nodes and ground level'),
            h('p', { class: 'muted small' }, 'Leave blank to use the model node nearest to the site.'),
            h('div', { class: 'fgrid' }, ...nodeFields,
              h('div', { class: 'field' }, h('label', { for: 'ground' }, 'Ground level for pressures (m)'), h('input', { id: 'ground', inputmode: 'decimal', value: req.analysis.ground || '', placeholder: 'model elevation', onchange: (e) => { req.analysis.ground = e.target.value.trim(); markDirty(); updateLocationInfo(); } })))))),
      h('div', { class: 'panel', id: 'nearCard', hidden: true }),
      h('div', { class: 'panel', id: 'planCard' }),
      h('div', { class: 'panel', id: 'layoutCard' }));
  }
  /** other requests at or near the site: the same erf (a duplicate or a revision), and developments within a kilometre */
  function renderNearCard() {
    const box = $('#nearCard');
    if (!box || !S.cur) return;
    const req = S.cur.req, cur = S.cur;
    const erf = Library.erfNumber(req.erf), ptn = Library.portionNumber(req.erf) || null;
    // the words of an address that place it (suburb, street), for telling two erven with the same number apart
    const STOP = new Set(['bloemfontein', 'botshabelo', 'thaba', 'nchu', 'mangaung', 'street', 'straat', 'road', 'avenue', 'drive', 'crescent', 'south', 'africa', 'erf', 'portion', 'farm', 'stand']);
    const words = (a) => new Set(String(a || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length > 3 && !STOP.has(w)));
    const mine = words(req.address);
    const xy = req.location ? Geo.toTM(req.location.lat, req.location.lon, 27) : null;
    const rows = [];
    for (const r of townRequests()) {
      if (r._id === cur.id) continue;
      const rxy = r.location ? Geo.toTM(r.location.lat, r.location.lon, 27) : null;
      const dist = xy && rxy ? Math.hypot(rxy[0] - xy[0], rxy[1] - xy[1]) : NaN;
      const theirs = words(r.address);
      const placeMatch = [...mine].some(w => theirs.has(w)) || (!mine.size && !theirs.size) || (Number.isFinite(dist) && dist < 400);
      const sameErf = !!erf && Library.erfNumber(r.erf) === erf && (Library.portionNumber(r.erf) || null) === ptn && placeMatch;
      if (sameErf || (Number.isFinite(dist) && dist <= 1000)) rows.push({ r, dist, sameErf });
    }
    if (!rows.length) { box.hidden = true; fill(box); return; }
    rows.sort((a, b) => (b.sameErf ? 1 : 0) - (a.sameErf ? 1 : 0) || (a.dist || 0) - (b.dist || 0));
    const dup = rows.filter(x => x.sameErf);
    const line = (x) => { const w = calcWater(x.r), res = x.r.results || {}; return h('li', {}, h('button', { class: 'linkbtn', type: 'button', onclick: () => openRequest(x.r._id) }, x.r.requestNo || 'No number'), ` ${x.r.devName || ''}`.trimEnd(), ' ', stagePill(x.r),
      h('span', { class: 'muted' }, ` – ${[x.r.erf, Number.isFinite(w.aaddUsed) ? `${fmt(w.aaddUsed, 1)} kℓ/day` : '', res.supply && res.supply.current ? res.supply.current : '', Number.isFinite(x.dist) ? (x.dist < 50 ? 'same site' : `${fmt0(x.dist)} m away`) : ''].filter(Boolean).join(', ')}`)); };
    box.hidden = false;
    fill(box, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Other requests here'), h('p', { class: 'small muted' }, `${rows.length} request${rows.length === 1 ? '' : 's'} on this erf or within a kilometre of the site. Their approved demand is already in the status quo model; pending ones are not.`))),
      dup.length ? h('div', { class: 'notice warn' }, `${req.erf || 'This erf'} already has ${dup.length === 1 ? 'a request' : dup.length + ' requests'}: ${listJoin(dup.map(x => `${x.r.requestNo || 'no number'} (${stageLabel(stageOf(x.r))})`))}. Check that this is a new application or a revision, not a duplicate.`) : null,
      h('ul', { class: 'plainlist small' }, ...rows.slice(0, 8).map(line)));
  }
  /** the development's layout: its erven and water pipes as shapefiles */
  async function renderLayoutCard() {
    const box = $('#layoutCard');
    if (!box || !S.cur) return;
    const cur = S.cur;
    const ls = cur.isNew ? [] : layoutLayers(cur.id);
    const canAdd = !cur.isNew && (canStore() || !S.caps.db);
    const head = h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Development layout'),
      h('p', { class: 'small muted measure' }, 'The erven and water pipes of the development, as shapefiles. The analysis spreads the demand over the erven. Once the request is approved, the layout and its demand become part of the status quo model for the requests that follow.')),
      h('button', { class: 'btn', type: 'button', disabled: canAdd ? null : true, title: cur.isNew ? 'Save the request first' : null, onclick: () => addLayout() }, icon('plus'), ls.length ? 'Add more' : 'Add layout'));
    if (cur.isNew) { fill(box, head, h('p', { class: 'muted small' }, 'Save the request first.')); return; }
    if (!ls.length) { fill(box, head); return; }
    fill(box, head, h('p', { class: 'muted small' }, 'Reading the layout…'));
    const g = await layoutGeometry(cur.id, cmOf('sq'));
    if (!box.isConnected || S.cur !== cur) return;
    const diam = {};
    for (const p of g.pipes) if (p.d) diam[p.d] = (diam[p.d] || 0) + 1;
    const ds = Object.keys(diam).map(Number).sort((a, b) => a - b);
    fill(box, head,
      h('div', { class: 'facts' }, fact('Erven', g.erven ? fmtN(g.erven) : (g.points.length ? `${fmtN(g.points.length)} points` : '–')),
        fact('Water pipes', g.pipes.length ? `${fmtN(g.pipes.length)}, ${fmtN(g.length)} m` : '–'),
        fact('Diameters', ds.length ? ds.slice(0, 5).map(d => `${fmt0(d)}`).join(', ') + ' mm' : (g.pipes.length ? '110 mm (not given)' : '–'))),
      h('ul', { class: 'plainlist small' }, ...ls.map(l => h('li', {}, `${l.name}: ${fmtN(l.count || 0)} ${KIND_LABEL[l.kind] || l.kind} `,
        l.local || canStore() ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => { await removeLayer(l); setTimeout(renderLayoutCard, 500); } }, 'Remove') : null))));
  }
  async function addLayout() {
    const cur = S.cur;
    if (!cur || cur.isNew) return;
    const added = await addLayers({ role: 'development', requestId: cur.id, requestNo: cur.req.requestNo || '', show: true });
    if (added.length) setTimeout(() => { if (S.cur === cur) renderLayoutCard(); }, 600);
  }
  /** the site in the city's plans (SDF, masterplan horizon, urban edge, priority areas) */
  async function renderPlanCard() {
    renderNearCard();
    const box = $('#planCard');
    if (!box || !S.cur) return;
    const req = S.cur.req;
    fill(box, h('div', { class: 'panel-head' }, h('h2', {}, 'In the city\'s plans')), h('p', { class: 'muted small' }, req.location ? 'Looking up the plans for this site…' : 'Set the site to see where it falls in the SDF and the masterplan.'));
    if (!req.location) return;
    const res = req.results;
    const zones = res && res.h ? Object.values(res.h).map(x => x.supply).filter(Boolean) : [];
    const ctx = await planContext(req.location, { suburb: suburbOf(req.address), zones, parcel: req.parcel || null });
    if (!box.isConnected) return;
    const sentences = planSentences(ctx, calcWater(req).aaddUsed);
    const growth = growthSentences(ctx.growth, calcWater(req).aaddUsed);
    const noLayers = !townLayers().some(l => ['sdf', 'urban-edge', 'phda', 'integration'].includes(layerRole(l)));
    // the request form's answer about the urban edge against what the map says
    const ue = ctx.urbanEdge === 'inside' ? 'Yes' : ctx.urbanEdge === 'outside' ? 'No' : null;
    const edgeNote = ue && req.urbanEdge !== ue ? h('div', { class: 'notice warn row' }, h('span', { class: 'grow' }, `The map puts the site ${ctx.urbanEdge} the urban edge; the request form says "${req.urbanEdge || 'not answered'}".`),
      h('button', { class: 'btn', type: 'button', onclick: () => { req.urbanEdge = ue; markDirty(); renderPlanCard(); toast(`"Inside the latest urban edge?" set to ${ue}`); } }, `Set to ${ue}`)) : null;
    const hz = (ctx.area && ctx.area.horizon) || (ctx.sdf && ctx.sdf[0] && ctx.sdf[0].horizon) || null;
    fill(box, h('div', { class: 'panel-head' }, h('h2', {}, 'In the city\'s plans'), hz ? horizonTag(hz) : null),
      edgeNote,
      sentences.length ? h('ul', { class: 'plainlist' }, ...sentences.map(s => h('li', {}, s))) : h('p', { class: 'muted' }, 'This site is not in any SDF development area, priority area or masterplan schedule in the library.'),
      growth.length ? growthBlock(ctx.growth, growth) : null,
      ctx.sdf.length > 1 || (ctx.sdf.length && ctx.sdf[0].attrs.length) ? h('details', { class: 'more' }, h('summary', {}, 'SDF details'), ...ctx.sdf.map(s => h('div', { class: 'small' }, h('b', {}, s.layer), ': ', s.attrs.map(([k, v]) => `${k} ${v}`).join(', ')))) : null,
      noLayers ? h('p', { class: 'muted small' }, 'Add the SDF shapefiles in the library (development areas, urban edge, priority housing and integration zones) to see them here.') : null,
      !ctx.plan ? h('p', { class: 'muted small' }, 'Add the water masterplan in the library to read its backlog, short-, medium- and long-term development schedule.') : null);
  }
  const horizonTag = (k) => { const x = Planning.horizon(k); return x ? h('span', { class: 'htag', style: hStyle(k) }, x.label) : null; };

  // ---------------------------------------------------------------- location
  let picking = false;
  function togglePick(on) {
    picking = on === undefined ? !picking : !!on;
    const b = $('#pickBtn');
    if (b) { b.classList.toggle('on', picking); b.lastChild.textContent = picking ? 'Click the site…' : 'Pick site'; }
    if (S.reqMapEl) S.reqMapEl.classList.toggle('picking', picking);
    if (S.maps.req) S.maps.req.setPickMode(picking);
  }
  function setLocationFromInput() {
    const ll = Geo.parseLatLon($('#latlon').value);
    if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1]) || Math.abs(ll[0]) > 90) { toast('Enter coordinates like -29.11658, 26.17505'); return; }
    S.cur.req.location = { lat: ll[0], lon: ll[1] };
    markDirty(); updateLocationInfo(); zoomToDev(); renderPlanCard();
  }
  function devXY(hk = 'sq', req = S.cur && S.cur.req) {
    const L = req && req.location;
    if (!L) return null;
    return Geo.toTM(L.lat, L.lon, cmOf(hk));
  }
  /** the model node a horizon's analysis connects to: the engineer's choice, or the junction nearest to the site */
  function connectionFor(hk, req = S.cur && S.cur.req) {
    const e = S.engines[hk];
    if (!e || !e.geo || !req) return null;
    const g = e.geo;
    const override = (req.analysis.nodes || {})[hk];
    let i = -1, d = NaN;
    const xy = devXY(hk, req);
    if (override) {
      i = g.ids.indexOf(override);
      if (i < 0) return { error: `Node ${override} is not in the ${hLabel(hk).toLowerCase()} model` };
      if (xy) d = Math.hypot(g.x[i] - xy[0], g.y[i] - xy[1]);
    } else if (xy) {
      let bd = Infinity;
      for (let k = 0; k < g.nN; k++) {
        if (g.type[k] !== 0) continue;
        const dd = Math.hypot(g.x[k] - xy[0], g.y[k] - xy[1]);
        if (dd < bd) { bd = dd; i = k; }
      }
      d = bd;
    }
    if (i < 0) return null;
    return { i, id: g.ids[i], dist: d, elev: g.elev[i], zone: zoneAt(g, i, hk), estimated: !!g.estEl[i], x: g.x[i], y: g.y[i] };
  }
  function groundElevation(req = S.cur.req) {
    if (Number.isFinite(num(req.analysis.ground))) return { z: num(req.analysis.ground), src: 'entered' };
    for (const k of HKEYS) { const c = connectionFor(k, req); if (c && !c.error) return { z: c.elev, src: `${hLabel(k).toLowerCase()} model node ${c.id}` }; }
    return { z: NaN, src: '' };
  }
  function updateLocationInfo() {
    if (!S.cur) return;
    const req = S.cur.req;
    const cs = connectionFor('sq');
    const fk = futureHorizon(), cf = fk ? connectionFor(fk) : null;
    const gr = groundElevation();
    const facts = $('#reqFacts');
    if (facts) {
      fill(facts,
        fact('Site', req.location ? `${Number(req.location.lat).toFixed(5)}, ${Number(req.location.lon).toFixed(5)}` : 'not set'),
        fact('Model zone now', cs && !cs.error ? cs.zone : ''),
        fk ? fact(`Model zone, ${hLabel(fk).toLowerCase()}`, cf && !cf.error ? cf.zone : '') : null,
        fact('Node', cs && !cs.error ? `${cs.id}, ${fmt0(cs.dist)} m away` : ''),
        fact('Ground level', Number.isFinite(gr.z) ? `${fmt(gr.z, 1)} m` : '', gr.src ? 'From the ' + gr.src : null));
    }
    const box = $('#locInfo');
    if (box) {
      const items = [];
      if (req.location) items.push(h('p', { class: 'small' }, h('a', { href: `https://www.google.com/maps/search/?api=1&query=${Number(req.location.lat).toFixed(6)},${Number(req.location.lon).toFixed(6)}`, target: '_blank', rel: 'noopener' }, 'Check the site on Google Maps')));
      for (const k of HKEYS) { const c = connectionFor(k); if (c && c.error) items.push(h('div', { class: 'notice warn' }, c.error)); }
      if (cs && !cs.error && cs.dist > 150) items.push(h('div', { class: 'notice warn' }, `The nearest model node is ${fmt0(cs.dist)} m from the site. Check the coordinates, or enter the node the developer will connect to.`));
      if (!S.engines.sq || !S.engines.sq.geo) items.push(h('p', { class: 'muted small' }, 'Connection nodes are found once the status quo model has loaded.'));
      fill(box, ...items);
    }
    updateReqMapMarkers();
  }

  // ---------------------------------------------------------------- request map
  function reqMapEl() {
    if (S.reqMapEl) return S.reqMapEl;
    const mode = S.reqMapMode;
    const modeBtn = (k, l) => h('button', { type: 'button', 'data-mode': k, class: mode === k ? 'on' : null, 'aria-pressed': String(mode === k), onclick: () => setReqMapMode(k) }, l);
    S.reqMapEl = h('div', { class: 'mapbox', id: 'reqMapBox' },
      h('canvas', { id: 'reqMap', 'aria-label': 'Network map around the development' }),
      h('div', { class: 'ovl' },
        h('button', { class: 'mapbtn', id: 'pickBtn', type: 'button', onclick: () => togglePick() }, sv('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sv('path', { d: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0113 0c0 4.8-6.5 11-6.5 11z' }), sv('circle', { cx: 12, cy: 10, r: 2.3 })), h('span', {}, 'Pick site')),
        h('button', { class: 'mapbtn', type: 'button', onclick: () => zoomToDev() }, sv('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sv('circle', { cx: 12, cy: 12, r: 7 }), sv('path', { d: 'M12 2v4M12 18v4M2 12h4M18 12h4' })), 'Site'),
        h('div', { class: 'mapseg', role: 'group', 'aria-label': 'Colour pipes by' }, modeBtn('zone', 'Zones'), modeBtn('supply', 'Supply'), modeBtn('pmin', 'Pressure'), modeBtn('diameter', 'Ø')),
        h('button', { class: 'mapbtn tog' + (lsGet('caw.reqLegend', true) ? ' on' : ''), id: 'reqLegendBtn', type: 'button', 'aria-label': 'Show or hide the legend', onclick: () => { const lg = S.reqMapEl.querySelector('.legend'); lsSet('caw.reqLegend', !!(lg && lg.hidden)); refreshReqLegend(); } }, 'Legend')),
      h('div', { class: 'legend', id: 'reqLegend', hidden: true }),
      h('div', { class: 'placeholder' }, 'The network appears here once the status quo model has loaded.'));
    return S.reqMapEl;
  }
  function setReqMapMode(k) {
    S.reqMapMode = k; lsSet('caw.reqMapMode', k);
    if (S.reqMapEl) for (const b of S.reqMapEl.querySelectorAll('.mapseg button')) { const on = b.dataset.mode === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    if (S.maps.req) S.maps.req.setMode(k);
    refreshReqLegend();
  }
  function refreshReqLegend() {
    const el = S.reqMapEl;
    if (!el) return;
    const lg = el.querySelector('.legend'), m = S.maps.req;
    const pref = lsGet('caw.reqLegend', null);
    const showIt = pref === null ? el.clientWidth >= 420 || el.clientWidth === 0 : !!pref;
    const btn = el.querySelector('#reqLegendBtn'); if (btn) btn.classList.toggle('on', showIt);
    lg.hidden = !showIt || !m || !m.geo;
    if (!lg.hidden) fill(lg, legendFor(m, S.engines.sq, m.mode, { inView: true, max: 6, symbols: false }));
  }
  function initRequestMap() {
    const el = S.reqMapEl, e = S.engines.sq;
    if (el && (!e || !e.geo)) el.querySelector('.placeholder').hidden = false;
    if (!el || !e || !e.geo || !el.isConnected) return;
    const cv = el.querySelector('canvas');
    el.querySelector('.placeholder').hidden = true;
    let m = S.maps.req;
    if (!m || m.c !== cv) m = makeMap(cv, 'req', 'sq');
    m.onView = () => refreshReqLegend();
    m.onClick = (p) => {
      if (!picking || !S.cur) return;
      const req = S.cur.req;
      const [lat, lon] = Geo.fromTM(p.x, p.y, cmOf('sq'));
      req.location = { lat, lon };
      if (req.parcel && req.parcel.rings && !insideRings(req.parcel.rings, p.x, p.y)) delete req.parcel;
      const ll = $('#latlon'); if (ll) ll.value = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
      togglePick(false); markDirty(); renderErfFinder(); updateLocationInfo(); renderPlanCard();
    };
    if (m.resize) m.resize();
    bindMap(m, 'sq', e, true);
    m.setMode(S.reqMapMode);
    m.setPickMode(picking);
    updateReqMapMarkers();
    if (S.cur && m._reqId !== S.cur.id) { m._reqId = S.cur.id; zoomToDev(true); }
    refreshReqLegend();
  }
  /** the request map, also when it is not on screen (the letter uses a snapshot of it) */
  function ensureReqMap() {
    const e = S.engines.sq;
    if (!e || !e.geo) return S.maps.req || null;
    let m = S.maps.req;
    const cv = reqMapEl().querySelector('canvas');
    if (!m || m.c !== cv) m = makeMap(cv, 'req', 'sq');
    if (m.geo !== e.geo || !m.zonePalette) bindMap(m, 'sq', e);
    return m;
  }
  function insideRings(rings, x, y) {
    let inside = false;
    for (const r of rings) {
      const n = r.length / 2;
      for (let a = 0, b = n - 1; a < n; b = a++) {
        const xa = r[2 * a], ya = r[2 * a + 1], xb = r[2 * b], yb = r[2 * b + 1];
        if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) inside = !inside;
      }
    }
    return inside;
  }
  function updateReqMapMarkers() {
    const m = S.maps.req;
    if (!m || !m.geo || !S.cur) return;
    const ms = [];
    const cm = cmOf('sq');
    for (const r of S.requests) {
      if (r._id === S.cur.id || !r.location || (r.town && r.town !== S.town)) continue;
      const [x, y] = Geo.toTM(r.location.lat, r.location.lon, cm);
      ms.push({ kind: 'pt', x, y, id: r._id, label: r.requestNo || '', color: STAGE_COLORS[stageOf(r)] });
    }
    const cs = connectionFor('sq');
    if (cs && !cs.error) ms.push({ kind: 'node', x: cs.x, y: cs.y, label: 'Node ' + cs.id });
    const xy = devXY('sq');
    if (xy) ms.push({ kind: 'dev', x: xy[0], y: xy[1], label: S.cur.req.erf || S.cur.req.requestNo || 'Site' });
    m.setMarkers(ms);
    const pc = S.cur.req.parcel;
    m.setOutline(pc && pc.rings ? pc.rings.map(r => Float64Array.from(r)) : null);
  }
  function zoomToDev(instant) {
    const m = S.maps.req;
    if (!m || !m.geo) return;
    const xy = devXY('sq');
    if (xy) m.zoomTo(xy[0], xy[1], 650, instant); else m.fit(null, instant);
  }

  // ---- erf look-up on cadastral layers
  function renderErfFinder() {
    const box = $('#erfFind');
    if (!box || !S.cur) return;
    const req = S.cur.req;
    const kl = keyLayers();
    const pc = req.parcel;
    if (!kl.length) { fill(box, h('p', { class: 'muted small' }, 'Add the erven (cadastral) shapefile in the library to find sites by erf number.')); return; }
    fill(box, h('div', { class: 'row' },
      h('button', { class: 'btn', id: 'findErf', onclick: () => findErfForRequest(true) }, icon('search'), `Find ${req.erf ? 'erf ' + Library.erfNumber(req.erf) : 'the erf'}`),
      pc ? h('span', { class: 'small muted' }, `Site taken from ${pc.layer}: ${pc.label}`) : null),
      h('div', { class: 'chooser', id: 'erfChooser' }));
  }
  async function findErfForRequest(interactive) {
    if (!S.cur) return false;
    const req = S.cur.req;
    const erf = Library.erfNumber(req.erf);
    if (!erf) { if (interactive) toast('Enter the erf number in the request details first'); return false; }
    const found = await findErf(req.erf, req.address);
    const box = $('#erfChooser');
    if (!found.length) { if (interactive) toast(`Erf ${erf} was not found on the erven layer`); return false; }
    const pick = (x) => applyParcel(x.l, x.d, x.m);
    const strong = found.filter(x => x.m.subHit && x.m.exact);
    if (found.length === 1 || strong.length === 1) { pick(strong[0] || found[0]); return true; }
    if (box && interactive) {
      const divided = found.every(x => !x.m.exact), MAX = 12;
      fill(box, h('p', { class: 'small muted' }, divided ? `Erf ${erf} is subdivided into ${found.length} portions. Choose one, or name the portion in the erf field ("Portion 3 of Erf ${erf}"):`
        : `${found.length} erven carry the number ${erf}. Choose one, or add the suburb to the site address${found.length > MAX ? ` (the first ${MAX} are listed)` : ''}:`),
        ...found.slice(0, MAX).map(x => h('button', { class: 'btn', type: 'button', onclick: () => { pick(x); fill(box); } }, parcelLabel(x.l, x.d, x.m))));
    }
    return false;
  }
  function applyParcel(l, d, m) {
    const req = S.cur.req;
    const site = parcelSite(l, d, m);
    req.location = site.location; req.parcel = site.parcel;
    const ll = $('#latlon'); if (ll) ll.value = `${site.location.lat.toFixed(6)}, ${site.location.lon.toFixed(6)}`;
    markDirty(); renderErfFinder(); updateLocationInfo(); zoomToDev(); renderPlanCard();
    toast('Site set to the centre of the erf');
  }

  // ================================================================ capacity: analysis
  function capacityTab() {
    const req = S.cur.req;
    const fireOpts = (S.settings.fireTable || Report.FIRE_TABLE);
    return h('div', { class: 'stack' },
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Capacity'), h('span', { class: 'muted small', id: 'anaMeta' })), detailToggle()),
        h('details', { class: 'more eng' }, h('summary', {}, 'Analysis options'),
          h('div', { class: 'fgrid' },
            h('div', { class: 'field' }, h('label', { for: 'fireKey' }, 'Fire risk category for the test'),
              h('select', { id: 'fireKey', onchange: (e) => { req.analysis.fireKey = e.target.value; req.analysis.fireFlow = ''; req.analysis.residual = ''; markDirty(); renderFireHint(); } },
                h('option', { value: '' }, 'From the request (proposed category)'), ...fireOpts.map(f => h('option', { value: f.key, selected: req.analysis.fireKey === f.key }, f.label)))),
            h('div', { class: 'field' }, h('label', { for: 'fireFlowA' }, 'Fire flow to test (ℓ/s)'), h('input', { id: 'fireFlowA', inputmode: 'decimal', value: req.analysis.fireFlow || '', onchange: (e) => { req.analysis.fireFlow = e.target.value; markDirty(); renderFireHint(); } })),
            h('div', { class: 'field' }, h('label', { for: 'residualA' }, 'Required residual pressure (m)'), h('input', { id: 'residualA', inputmode: 'decimal', value: req.analysis.residual || '', onchange: (e) => { req.analysis.residual = e.target.value; markDirty(); renderFireHint(); } }))),
          h('p', { class: 'small muted', id: 'fireHint' })),
        h('div', { id: 'runBox' }),
        h('div', { id: 'outcomeBox' }),
        h('div', { id: 'resultsBox' })),
      sewerPanel());
  }
  function renderFireHint() {
    const f = fireSpec(S.cur.req);
    const e = $('#fireHint');
    if (e) e.textContent = `Fire test: ${fmt0(f.q)} ℓ/s at the connection node from ${String(f.start).padStart(2, '0')}:00 to ${String(f.end).padStart(2, '0')}:00 (morning peak), with at least ${fmt0(f.residual)} m at the node and ${fmt0(f.rest)} m at the surrounding nodes (${f.cat.label}).`;
  }

  async function runAnalysis() {
    const cur = S.cur;
    const req = cur.req;
    if (req.town && req.town !== S.town) { toast(`This request is for ${req.town}; switch the town to ${req.town} to analyse it`); return; }
    const hks = modelHorizons();
    if (!hks.includes('sq')) { toast('There is no status quo model for this town yet. Add one under Models.'); return; }
    const sq = S.engines.sq;
    if (!sq || !sq.geo) { toast('The status quo model is still loading'); return; }
    if (HKEYS.some(k => S.engines[k] && S.engines[k].analysing)) { toast('An analysis is already running'); return; }
    if (!req.location && !(req.analysis.nodes || {}).sq) { toast('Set the site first'); S.reqTab = 'site'; renderRequest(); return; }
    const w = calcWater(req);
    if (!(w.devLps > 0)) { toast('Enter the development demand first'); S.reqTab = 'request'; renderRequest(); setTimeout(() => { const i = $('#f_water_aaddKld'); if (i) i.focus(); }, 60); return; }
    const fire = fireSpec(req);
    const gr = groundElevation(req);
    const runBtn = $('#runBtn'); if (runBtn) runBtn.disabled = true;
    const bars = {};
    const box = () => $('#runBox');
    const mk = (k) => { const i = h('i', { style: { background: hVar(k) } }); const t = h('span', { class: 'small muted' }, 'waiting'); bars[k] = { i, t }; return h('div', { class: 'runrow' }, h('span', {}, hLabel(k)), h('div', { class: 'progress' }, i), t); };
    const progressEl = h('div', { class: 'runbox' }, ...hks.map(mk));
    if (box()) fill(box(), progressEl);
    const setBar = (k, frac, text) => { const b = bars[k]; if (!b) return; b.i.style.width = Math.round(100 * frac) + '%'; b.t.textContent = text; };
    const t0 = Date.now();
    // a development layout spreads the demand over the junctions nearest to its erven
    let lay = null;
    try { lay = await layoutGeometry(cur.id, cmOf('sq')); } catch (e) { lay = null; }
    const spreadFor = (e) => {
      if (!lay || !lay.points.length) return null;
      const g = e.geo, acc = new Map();
      const cm = cmOf(e.key), conv = cm === cmOf('sq') ? (p) => p : (p) => { const [lat, lon] = Geo.fromTM(p[0], p[1], cmOf('sq')); return Geo.toTM(lat, lon, cm); };
      for (const p0 of lay.points) {
        const [x, y] = conv(p0);
        let bi = -1, bd = Infinity;
        for (let k = 0; k < g.nN; k++) { if (g.type[k] !== 0) continue; const dx = g.x[k] - x; if (dx > bd || -dx > bd) continue; const d = Math.hypot(dx, g.y[k] - y); if (d < bd) { bd = d; bi = k; } }
        if (bi >= 0) acc.set(bi, (acc.get(bi) || 0) + 1);
      }
      return [...acc].map(([node, n]) => ({ node, q: w.devLps * n / lay.points.length }));
    };
    const ground = Number.isFinite(gr.z) ? gr.z : undefined;
    const runs = {}, failed = [];
    try {
      await Promise.all(hks.map(async (k) => {
        try {
          let e = S.engines[k];
          if (!e || !e.base) { setBar(k, 0.02, 'loading the model'); e = await engineReady(k); }
          const c = connectionFor(k, req);
          if (!c || c.error) throw new Error(c && c.error ? c.error : 'no connection node');
          e.onProgress = (m) => setBar(k, m.frac, m.text);
          const r = await e.analyse({ node: c.i, devLps: w.devLps, ground, fire: k === 'sq' && fire.q > 0 ? { q: fire.q, start: fire.start, end: fire.end, residual: fire.residual } : null, radius: S.settings.radius || 500, approved: [], spread: spreadFor(e), exclude: cur.id });
          e.onProgress = null;
          runs[k] = { r, c, e };
          setBar(k, 1, 'done');
        } catch (err) {
          failed.push([k, err.message]);
          setBar(k, 1, 'not run: ' + err.message);
          if (k === 'sq') throw err;
        }
      }));
      const results = composeResults(req, runs, fire, gr, w, lay);
      // the masterplan's phase of each item, where the masterplan drawings' pipelines are in the library
      try { const works = await mpWorksIndex(); for (const m of [...(results.mpItems || []), ...(results.mpZone || [])]) { const c = works.get(m.item); if (c) m.phases = c; } } catch (e) { /* no pipelines layer */ }
      for (const [k, msg] of failed) results.checks.push(`The ${hLabel(k).toLowerCase()} model was not analysed (${msg}).`);
      const zones = Object.values(results.h).map(x => x.supply).filter(Boolean);
      try { results.plan = await planContext(req.location, { suburb: suburbOf(req.address), zones, parcel: req.parcel || null }); results.planText = planSentences(results.plan, w.aaddUsed); } catch (e) { results.plan = null; results.planText = []; }
      results.growth = results.plan && results.plan.growth ? results.plan.growth : null;
      results.growthText = growthSentences(results.growth, w.aaddUsed);
      try { results.site = await siteContextFor(req); } catch (e) { results.site = []; }
      try { results.refs = await documentRefs(req, results); } catch (e) { results.refs = []; }
      results.elapsedS = (Date.now() - t0) / 1000;
      const stage0 = stageOf(req);
      req.results = results;
      if (stage0 === 'sent') toast('This response was already sent; the new results are kept with the request', 6000);
      else { if (stage0 === 'approved') { delete req.approval; setTimeout(() => toast('The approval was withdrawn because the results changed', 6000), 3500); } req.status = 'Analysed'; }
      logEvent(req, 'analysed');
      refillResponse(false, req);
      cur.dirty = true;
      const visible = S.cur === cur;
      if (visible) { markDirty(); if (S.view === 'request') renderRequest(); }
      const saved = await doSave(true, cur);
      toast(`Analysis of ${req.requestNo || 'the request'} done in ${fmt0(results.elapsedS)} s${saved ? ' and saved' : ' (not saved)'}`);
      // the sewer side of the same request, where the town has a sewer model
      if (sewerWanted(req) && S.cur === cur && townSewerModels().length) { req.includeSewer = true; if (S.view === 'request' && S.reqTab === 'capacity') renderSewerPanel(); await runSewer(); }
    } catch (e) {
      toast('Analysis failed: ' + e.message, 7000);
      if (box()) box().append(h('div', { class: 'notice bad' }, 'Analysis failed: ' + e.message));
    } finally {
      const rb = $('#runBtn'); if (rb) rb.disabled = false;
      for (const k of HKEYS) if (S.engines[k]) S.engines[k].onProgress = null;
      if (S.reloadPending) { S.reloadPending = false; reloadEnginesIfOptionsChanged(); }
    }
  }

  /** the demand of a reservoir complex's own zone(s) in a model's zone field (AADD ℓ/s), or null */
  function zoneFieldDemand(cx, summary, future) {
    const maps = future ? [summary.fzoneAADD, summary.zoneAADD] : [summary.zoneAADD];
    const names = [cx.name, ...cx.tankNames].map(x => x.toLowerCase());
    for (const mp of maps) {
      if (!mp || !Object.keys(mp).length) continue;
      let keys = Object.keys(mp).filter(z => names.includes(z.toLowerCase()));
      if (!keys.length) keys = Object.keys(mp).filter(z => z.toLowerCase().split(/\s*\/\s*/).some(part => names.includes(part)));
      if (!keys.length) keys = Object.keys(mp).filter(z => z.toLowerCase().startsWith(cx.name.toLowerCase()));
      if (keys.length) return { lps: keys.reduce((a, k) => a + mp[k], 0), zones: keys };
    }
    return null;
  }
  /** backup storage of a reservoir complex for a horizon: the zone demand from the model's zone field or from the hydraulic trace */
  function assessStorage(cx, run, summary, future, w, set, method) {
    const tracedAADD = cx.tanks.reduce((a, t) => a + (run.dev.perSource[t] || 0), 0);
    const tracedZones = () => {
      const acc = {};
      for (const t of cx.tanks) for (const [z, q] of Object.entries((run.dev.perSourceZone || {})[t] || {})) acc[z] = (acc[z] || 0) + q;
      return Object.entries(acc).filter(([, q]) => q > 0.5).sort((a, b) => b[1] - a[1]);
    };
    const zf = zoneFieldDemand(cx, summary, future);
    const useZone = method === 'zone' && zf && zf.lps > 0;
    const main = Report.storageCheck(cx, useZone ? zf.lps : tracedAADD, w.devLps, set, future);
    main.basis = useZone ? `model zone${zf.zones.length > 1 ? 's' : ''} ${zf.zones.join(', ')}` : 'water drawn from the reservoir (hydraulic trace)';
    main.tracedZones = tracedZones();
    const altLps = useZone ? tracedAADD : (zf ? zf.lps : null);
    if (altLps !== null && altLps > 0) {
      main.alt = Report.storageCheck(cx, altLps, w.devLps, set, future);
      main.alt.basis = useZone ? 'water drawn from the reservoir (hydraulic trace)' : `model zone${zf.zones.length > 1 ? 's' : ''} ${zf.zones.join(', ')}`;
    }
    return main;
  }
  function composeResults(req, runs, fire, gr, w, lay) {
    const set = S.settings;
    const sqRun = runs.sq;
    const ground = Number.isFinite(gr.z) ? gr.z : sqRun.r.dev.elev;
    const atGround = (p, elev) => Number.isFinite(p) ? p + (elev - ground) : NaN;
    const keys = HKEYS.filter(k => runs[k]);
    const res = { v: 2, runAt: new Date().toISOString(), devLps: w.devLps, devKld: w.aaddUsed, horizons: keys, h: {}, connection: {}, checks: [], models: {} };
    const sqE = sqRun.e;
    res.patternNote = sqE.summary.patternMultiplier && sqE.summary.patternMultiplier !== 1 ? `summer peak-week factor ${sqE.summary.patternMultiplier} applied in the status quo model` : '';
    const mInfo = (e) => { const d = e.source && !e.source.local ? e.source.derived : null; return { label: e.label, jobName: e.summary.jobName, file: (e.source && e.source.file) || '', durationH: e.summary.durationH, validation: d ? null : e.summary.validation, uploadedAt: e.source && e.source.uploadedAt, derived: d ? { from: d.from || 'long', fromFile: d.fromFile || '', year: d.year || null } : null }; };
    const srcList = (summary, list) => (list || []).map(([id, f]) => { const c = complexOf(summary, id); return [c ? c.name : tankName(summary, id), f]; })
      .reduce((acc, [n, f]) => { const e = acc.find(a => a[0] === n); if (e) e[1] += f; else acc.push([n, f]); return acc; }, []).sort((a, b) => b[1] - a[1]);
    // dominant supply: fractions summed per reservoir complex (several tanks on one site count together)
    const dominant = (summary, list) => {
      const acc = new Map();
      for (const [id, f] of list || []) {
        const c = complexOf(summary, id);
        const k = c ? 'cx:' + c.key : 'tank:' + id;
        const e = acc.get(k) || { c, id, f: 0 };
        e.f += f; acc.set(k, e);
      }
      let best = null;
      for (const e of acc.values()) if (!best || e.f > best.f) best = e;
      return best;
    };
    const method = set.storageDemand === 'trace' ? 'trace' : 'zone';
    for (const k of keys) {
      const { r, c, e } = runs[k];
      const future = k !== 'sq';
      const dom = dominant(e.summary, r.dev.sources);
      let cx = dom ? dom.c : null, viaZone = false;
      // water traced straight from a bulk supply main (no reservoir in between): the storage of the connection's model zone is the
      // one the zone relies on, as the final letters take it
      if (!cx && c.zone) {
        const zk = (x) => String(x || '').toLowerCase().replace(/reservoir|tower|zone|\(.*?\)|no\.?\s*\d+/g, ' ').replace(/[^a-z]+/g, ' ').trim();
        const z = zk(c.zone);
        const cz = z ? (e.summary.complexes || []).find(x => zk(x.name) === z) || (e.summary.complexes || []).find(x => { const n = zk(x.name); return n && (n.startsWith(z) || z.startsWith(n)); }) : null;
        if (cz) { cx = cz; viaZone = true; }
      }
      const hr = { node: c.id, dist: c.dist, elev: r.dev.elev, zone: c.zone, supply: cx ? cx.name : (dom ? tankName(e.summary, dom.id) : ''), sources: srcList(e.summary, r.dev.sources), model: mInfo(e),
        pressure: { static: atGround(r.dev.pmax, r.dev.elev), min: atGround(r.dev.pmin, r.dev.elev), tmin: r.dev.tmin, staticTWL: atGround(r.dev.staticHead, r.dev.elev) } };
      // with a layout, the lowest pressure is the lowest at any junction that serves the development's erven
      const sp = r.dev.spread;
      if (sp && Number.isFinite(sp.worstPmin)) {
        hr.spread = { count: sp.count, node: sp.worstNode, pmin: sp.worstPmin, tmin: sp.worstTmin };
        if (sp.worstPmin < hr.pressure.min) { hr.pressure.siteMin = hr.pressure.min; hr.pressure.min = sp.worstPmin; hr.pressure.tmin = sp.worstTmin; hr.pressure.minNode = sp.worstNode; }
      }
      if (cx) {
        hr.storage = assessStorage(cx, r, e.summary, future, w, set, viaZone ? 'zone' : method);
        if (viaZone) res.checks.push(`${hLabel(k)}: the model traces the site's water straight from ${dom ? tankName(e.summary, dom.id) : 'a bulk supply main'}; the storage of its model zone, ${cx.name}, was assessed.`);
        const planned = future ? e.summary.tanks.filter(t => cx.tanks.includes(t.id) && t.planned) : [];
        if (planned.length) {
          const existing = Object.assign({}, cx, { volumeMl: cx.volumeMl - planned.reduce((a, t) => a + (t.volumeMl || 0), 0), tankNames: cx.tankNames.filter(n => !planned.some(p => p.name === n)) });
          hr.storageExisting = Report.storageCheck(existing, hr.storage.zoneAADDlps, w.devLps, set, true);
          hr.storageExisting.basis = hr.storage.basis;
          hr.plannedTanks = planned.map(t => `${t.name} (${fmt(t.volumeMl, 1)} Mℓ${t.mpItem ? ', masterplan item ' + t.mpItem : ''})`);
        }
      } else if (dom) res.checks.push(`${hLabel(k)}: the site is supplied directly from ${tankName(e.summary, dom.id)} (no storage reservoir in between); storage was not assessed.`);
      // the pressure over a day: a model run over several days is charted on the day with the lowest pressure
      const series = r.dev.series || [];
      const days = series.length ? Math.max(1, Math.round(series[series.length - 1][0] / 86400)) : 1;
      if (days > 1) {
        const day = Math.floor((Number.isFinite(r.dev.tmin) ? r.dev.tmin : 0) / 86400), t0 = day * 86400;
        hr.series = thin(series.filter(([t]) => t >= t0 && t <= t0 + 86400).map(([t, p]) => [t - t0, p]), 300).map(([t, p]) => [t, round2(atGround(p, r.dev.elev))]);
        hr.seriesDay = day + 1; hr.seriesDays = days;
      } else hr.series = thin(series, 400).map(([t, p]) => [t, round2(atGround(p, r.dev.elev))]);
      if (k === 'sq') { hr.pipes = r.dev.pipes; hr.near = r.dev.near; }
      res.h[k] = hr;
      // a reservoir that carries more (or less) than its own zone, e.g. when another reservoir's zone is bypassed through it
      const st = hr.storage;
      if (st && st.alt) {
        const a = st.zoneAADDlps, b = st.alt.zoneAADDlps;
        if (Math.abs(a - b) / Math.max(a, b, 1e-6) >= 0.2) {
          const tz = (st.tracedZones || []).slice(0, 4).map(([z, q]) => `${z} ${fmt(q * 86.4 / 1000, 1)} Mℓ/day`).join(', ');
          const traced = method === 'zone' ? st.alt : st;
          res.checks.push(`${st.complex}, ${hLabel(k).toLowerCase()}: the simulation draws ${fmt(traced.zoneAADDlps * 86.4 / 1000, 1)} Mℓ/day (AADD) from this reservoir${tz ? ` (${tz})` : ''}, against ${fmt((method === 'zone' ? st.zoneAADDlps : st.alt.zoneAADDlps) * 86.4 / 1000, 1)} Mℓ/day for its own model zone. On the traced demand the backup storage time is ${fmt0(traced.hours)} h instead of ${fmt0(method === 'zone' ? st.hours : st.alt.hours)} h.`);
        }
      }
    }
    // the status quo and the furthest horizon, in the form's "current" and "future" terms
    const fk = [...keys].reverse().find(k => k !== 'sq') || null;
    res.futureKey = fk;
    const S0 = res.h.sq, F = fk ? res.h[fk] : null;
    res.connection = { sq: { node: S0.node, dist: S0.dist, elev: S0.elev }, fu: F ? { node: F.node, dist: F.dist, elev: F.elev } : null, ground, groundSource: gr.src };
    res.models = { sq: S0.model }; if (F) res.models.fu = F.model;
    res.supply = { current: S0.supply, future: F ? F.supply : '' };
    res.sq = { sources: S0.sources, pipes: S0.pipes, near: S0.near };
    if (F) res.fu = { sources: F.sources };
    res.storage = { method, current: S0.storage };
    if (F && F.storage) { res.storage.future = F.storage; res.storage.futureExisting = F.storageExisting || F.storage; if (F.plannedTanks) res.storage.plannedTanks = F.plannedTanks; }
    res.pressure = { sqStatic: S0.pressure.static, sqMin: S0.pressure.min, sqTmin: S0.pressure.tmin, sqStaticTWL: S0.pressure.staticTWL,
      fuStatic: F ? F.pressure.static : NaN, fuMin: F ? F.pressure.min : NaN, fuTmin: F ? F.pressure.tmin : NaN, fuStaticTWL: F ? F.pressure.staticTWL : NaN };
    res.series = { sq: S0.series, fu: F ? F.series : [], fuDay: F ? F.seriesDay : undefined, fuDays: F ? F.seriesDays : undefined };
    // fire (status quo)
    const rs = sqRun.r;
    if (rs.fire) {
      const pf = atGround(rs.fire.pmin, rs.dev.elev);
      res.fire = { category: fire.cat.label, key: fire.cat.key, q: fire.q, residual: fire.residual, rest: fire.rest, start: fire.start, end: fire.end,
        pmin: pf, tmin: rs.fire.tmin, restMin: rs.fire.restMin, restNode: rs.fire.restNode,
        ok: pf >= fire.residual && (!Number.isFinite(rs.fire.restMin) || rs.fire.restMin >= fire.rest || rs.fire.restMin >= Math.min(fire.rest, rs.dev.near.minP)),
        available: rs.fire.available && Number.isFinite(rs.fire.available.q) ? { q: rs.fire.available.q, hour: rs.fire.available.hour } : null,
        series: thin(rs.fire.series, 300).map(([t, p]) => [t, round2(atGround(p, rs.dev.elev))]) };
    }
    // masterplan items recorded in the planning models: near the site, and for the supplying reservoir zones
    const items = new Map();
    for (const k of keys) {
      if (k === 'sq') continue;
      const e = runs[k].e;
      for (const m of e.summary.mpItems || []) if (!items.has(m.item)) items.set(m.item, Object.assign({ horizon: k }, m));
    }
    if (items.size) {
      const c = (F && F.node) ? runs[fk].c : sqRun.c;
      const xy = devXY(fk || 'sq', req) || [c.x, c.y];
      const all = [...items.values()].map(m => {
        let d = Infinity;
        for (const [ax, ay, bx, by] of m.pipes) d = Math.min(d, Math.hypot((ax + bx) / 2 - xy[0], (ay + by) / 2 - xy[1]));
        return { item: m.item, horizon: m.horizon, descr: m.descr || m.comment || '', cost: m.cost || '', length: m.length, diameters: (m.diameters || []).slice(0, 4), tanks: (m.tanks || []).map(t => `${t.name} (${fmt(t.volumeMl, 1)} Mℓ)`), dist: d };
      }).filter(m => m.descr && !/^changed|existing\?$/i.test(m.item));
      res.mpItems = all.filter(m => m.dist < 2000).sort((a, b) => a.dist - b.dist).slice(0, 10);
      const zones = [...new Set(Object.values(res.h).map(x => x.supply).filter(Boolean))].map(z => z.toLowerCase().split(/\s*\/\s*/)[0]);
      res.mpZone = all.filter(m => !res.mpItems.some(n => n.item === m.item) && zones.some(z => z.length > 3 && m.descr.toLowerCase().includes(z))).sort((a, b) => a.dist - b.dist).slice(0, 12);
    }
    // checks and notes
    const cs = sqRun.c;
    if (cs.estimated) res.checks.push(`The status quo model had no elevation for node ${cs.id}; it was estimated from neighbouring nodes. Enter the surveyed ground level for an exact pressure.`);
    if (cs.dist > 150) res.checks.push(`The connection node is ${fmt0(cs.dist)} m from the site; confirm the connection point with the developer's services layout.`);
    for (const k of keys) {
      const p = res.h[k].pressure;
      if (Number.isFinite(p.static) && p.static > set.maxStatic) res.checks.push(`${hLabel(k)}: the static pressure of ${fmt0(p.static)} m exceeds the absolute maximum of ${set.maxStatic} m.`);
      const e = runs[k].e;
      const fz = e.summary.fires || [];
      if (fz.length && !e.summary.firesIncluded) res.checks.push(`The ${hLabel(k).toLowerCase()} model holds ${fz.length} stored fire flow${fz.length > 1 ? 's' : ''} from earlier analyses (e.g. ${fz.filter(f => f.q > 0).map(f => `${f.q} ℓ/s at node ${f.node}`).slice(0, 2).join(', ') || 'zero flows'}); ${fz.length > 1 ? 'they were' : 'it was'} left out so that only this development is tested.`);
      if (e.summary.rulesDropped && e.summary.rulesDropped.length) res.checks.push(`${hLabel(k)} model: ${e.summary.rulesDropped.length} control rule(s) refer to missing elements and were ignored (${e.summary.rulesDropped.slice(0, 4).join(', ')}).`);
    }
    if (rs.dev.near && rs.dev.near.worstDrop > 0.5) res.checks.push(`The development lowers the lowest pressure near the site by up to ${fmt(rs.dev.near.worstDrop, 1)} m (node ${rs.dev.near.worstDropNode}).`);
    // the development layout and the approved developments carried by the status quo model
    if (lay && lay.points.length) {
      const parts = Object.entries(res.h).filter(([, x]) => x.spread).map(([k, x]) => `${hLabel(k).toLowerCase()}: lowest ${fmt0(x.spread.pmin)} m at node ${x.spread.node}`);
      res.layout = { erven: lay.erven, points: lay.points.length, pipes: lay.pipes.length, length: lay.length };
      res.checks.push(`The demand was spread over the ${lay.erven ? `${fmtN(lay.erven)} erven` : `${fmtN(lay.points.length)} points`} of the development layout, at the nearest junctions${parts.length ? ` (${parts.join('; ')})` : ''}.`);
    }
    const ov = (sqE.summary.overlays || []).filter(o => o.demand > 0 || o.pipes);
    if (ov.length) {
      const tot = ov.reduce((a, o) => a + o.demand, 0);
      res.approvedInModel = { count: ov.length, kld: tot * 86.4, pipes: ov.reduce((a, o) => a + o.pipes, 0) };
      res.checks.push(`The status quo model includes ${ov.length} approved development${ov.length > 1 ? 's' : ''} (${fmt(tot * 86.4, 1)} kℓ/day in total${res.approvedInModel.pipes ? `, with ${res.approvedInModel.pipes} layout pipes` : ''}) added after the model file was made.`);
    }
    if (rs.excluded) res.checks.push(`This request is already in the status quo model as an approved development; its own demand (${fmt(rs.excluded.lps * 86.4, 1)} kℓ/day) was taken out before it was tested again.`);
    return res;
  }

  // ================================================================ capacity: results
  /** a request's results per horizon (results from before the horizons were introduced have "sq" and "fu") */
  function resultHorizons(res) {
    if (res.h) return res.horizons.filter(k => res.h[k]).map(k => [k, res.h[k]]);
    const out = [['sq', { supply: res.supply && res.supply.current, storage: res.storage && res.storage.current, pressure: { static: res.pressure.sqStatic, min: res.pressure.sqMin, tmin: res.pressure.sqTmin, staticTWL: res.pressure.sqStaticTWL }, node: res.connection.sq && res.connection.sq.node, dist: res.connection.sq && res.connection.sq.dist, series: res.series && res.series.sq }]];
    if (res.connection.fu) out.push(['long', { supply: res.supply.future, storage: res.storage.future, storageExisting: res.storage.futureExisting, plannedTanks: res.storage.plannedTanks, pressure: { static: res.pressure.fuStatic, min: res.pressure.fuMin, tmin: res.pressure.fuTmin, staticTWL: res.pressure.fuStaticTWL }, node: res.connection.fu.node, dist: res.connection.fu.dist, series: res.series && res.series.fu, seriesDay: res.series && res.series.fuDay, seriesDays: res.series && res.series.fuDays }]);
    return out;
  }
  /** overall outcome over every horizon: storage and pressure must hold in each, fire flow in the status quo */
  function outcomeOf(res) {
    const set = S.settings;
    const hz = resultHorizons(res);
    const st = hz.map(([, x]) => x.storage).filter(Boolean);
    const sOk = st.length ? st.every(s => s.ok) : undefined;
    const mins = hz.map(([, x]) => x.pressure && x.pressure.min).filter(Number.isFinite);
    const pOk = mins.length ? mins.every(v => v >= set.minPressure) : undefined;
    const fOk = res.fire ? res.fire.ok : undefined;
    return { storage: sOk, pressure: pOk, fire: fOk };
  }
  function verdictText(res) {
    const o = outcomeOf(res);
    const list = [['storage', o.storage], ['pressure', o.pressure], ['fire flow', o.fire]];
    const short = list.filter(c => c[1] === false).map(c => c[0]);
    const open = list.filter(c => c[1] === undefined).map(c => c[0]);
    return { cls: short.length ? 'bad' : open.length ? 'warn' : 'ok', text: short.length ? `Shortfall in ${listJoin(short)}` : open.length ? `Capacity available; ${listJoin(open)} not assessed` : 'Capacity available for this development' };
  }
  function renderResults() {
    const box = $('#resultsBox');
    if (!box || !S.cur) return;
    const res = S.cur.req.results;
    const meta = $('#anaMeta');
    if (!res) {
      const hz = modelHorizons();
      fill(box, h('div', { class: 'empty' }, h('p', {}, 'No results yet.'), h('p', { class: 'muted' }, `Run the analysis to test the development on ${hz.length > 1 ? `the ${listJoin(hz.map(k => hLabel(k).toLowerCase()))} models` : 'the status quo model'}.`),
        h('div', { class: 'row center' }, h('button', { class: 'btn primary', onclick: () => runAnalysis() }, icon('play'), 'Run analysis'))));
      if (meta) meta.textContent = '';
      renderOutcome();
      return;
    }
    if (meta) meta.textContent = `Run on ${new Date(res.runAt).toLocaleString('en-ZA')}${res.elapsedS ? `, ${fmt0(res.elapsedS)} s` : ''}`;
    const v = verdictText(res);
    const conn = res.connection || {};
    const verdict = h('div', { class: 'verdict eng ' + v.cls }, verdictIcon(v.cls),
      h('div', { class: 'grow' }, h('div', { class: 'vt' }, v.text),
        h('div', { class: 'small muted' }, `${fmt(res.devKld, 1)} kℓ/day (${fmt(res.devLps, 2)} ℓ/s) at node ${conn.sq ? conn.sq.node : '–'}, ground level ${fmt(conn.ground, 1)} m`)));
    const fi = res.fire;
    const fireRow = fi ? h('div', { class: 'firerow eng ' + (fi.ok ? 'ok' : 'bad') },
      h('div', {}, h('div', { class: 'k' }, 'Fire flow, status quo'), h('div', { class: 'v' }, `${fmt0(fi.pmin)} m residual at ${fmt0(fi.q)} ℓ/s`), h('div', { class: 'small muted' }, `${fi.ok ? 'Meets' : 'Below'} the ${fmt0(fi.residual)} m required. ${fi.available ? `About ${fmt0(fi.available.q)} ℓ/s is available at ${fmt0(fi.residual)} m.` : ''}`)),
      fireBar(fi)) : null;
    const chartWrap = h('div', { class: 'chartbox eng' }, h('canvas', { id: 'presChart', 'aria-label': 'Pressure at the connection node over the simulated day' }));
    const planBox = (res.planText && res.planText.length) || (res.growthText && res.growthText.length) ? h('div', { class: 'planbox' }, h('h3', {}, 'In the city\'s plans'),
      res.planText && res.planText.length ? h('ul', { class: 'plainlist' }, ...res.planText.map(s => h('li', {}, s))) : null,
      res.growthText && res.growthText.length ? growthBlock(res.growth, res.growthText) : null) : null;
    const checks = (res.checks || []).length ? h('details', { class: 'more eng' }, h('summary', {}, `Notes and model checks (${res.checks.length})`), h('ul', {}, ...res.checks.map(c => h('li', { class: 'small' }, c)))) : null;
    const pipesList = (res.h && res.h.sq && res.h.sq.pipes) || (res.sq && res.sq.pipes) || [];
    const pipes = pipesList.length ? h('details', { class: 'more eng' }, h('summary', {}, 'Pipes near the connection'),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ...['Link', 'Ø mm', 'Length m', 'Distance m', 'Peak velocity m/s', 'Material or item'].map((t, i) => h('th', { class: i && i < 5 ? 'num' : null }, t)))),
        h('tbody', {}, ...pipesList.slice(0, 15).map(p => h('tr', {}, h('td', {}, p.id), h('td', { class: 'num' }, fmt0(p.d)), h('td', { class: 'num' }, fmt0(p.len)), h('td', { class: 'num' }, fmt0(p.dist)), h('td', { class: 'num' }, fmt(p.vmax, 2)), h('td', {}, [p.material, p.mp].filter(Boolean).join(', ') || '–'))))))) : null;
    const mpLi = (m) => h('li', { class: 'small' }, h('b', {}, m.item), ` ${m.descr || 'no description'}`, m.phases && m.phases.length ? `, ${listJoin(m.phases.map(x => x.toLowerCase()))}` : '', m.length ? `, ${fmt0(m.length)} m of pipe` : '', m.cost ? `, ${m.cost}` : '', Number.isFinite(m.dist) ? `, ${m.dist < 1000 ? fmt0(m.dist) + ' m' : fmt(m.dist / 1000, 1) + ' km'} away` : '');
    const mpList = [...(res.mpItems || []), ...(res.mpZone || [])];
    const mp = mpList.length ? h('details', { class: 'more eng' }, h('summary', {}, `Masterplan items (${mpList.length})`),
      res.mpItems && res.mpItems.length ? [h('p', { class: 'small muted' }, 'Within 2 km of the site'), h('ul', {}, ...res.mpItems.map(mpLi))] : null,
      res.mpZone && res.mpZone.length ? [h('p', { class: 'small muted' }, 'For the supply zones'), h('ul', {}, ...res.mpZone.map(mpLi))] : null) : null;
    const site = res.site && res.site.length ? h('details', { class: 'more eng' }, h('summary', {}, `Map layers at the site (${res.site.length})`),
      h('ul', {}, ...res.site.map(c => h('li', { class: 'small' }, h('b', {}, c.layer), `: ${(c.where || (c.kind === 'polygon' ? 'site inside' : `${fmt0(c.dist)} m away`)).toLowerCase()}. `, c.kind === 'dots' ? `${(c.count || 0).toLocaleString('en-ZA')} points. ` : '', c.attrs.filter(([f]) => f !== 'Points').map(([f, v]) => `${f} ${v}`).join(', ') || '')))) : null;
    const refs = res.refs && res.refs.length ? h('details', { class: 'more eng' }, h('summary', {}, `In the masterplans and reports (${res.refs.length})`), ...res.refs.map(refBlock)) : null;
    renderOutcome();
    fill(box, h('div', { class: 'formstack' }, verdict, h('div', { class: 'eng' }, horizonBand(res)), fireRow, planBox, chartWrap, checks, mp, site, refs, pipes,
      h('div', { class: 'panel-foot' }, h('button', { class: 'btn primary', onclick: () => { S.reqTab = 'response'; renderRequest(); } }, 'Next: the response'))));
    requestAnimationFrame(() => drawResultChart());
  }
  /** the development on each horizon's model, side by side: supply zone, backup storage, lowest and highest pressure */
  function horizonBand(res, opts = {}) {
    const set = S.settings;
    const hz = resultHorizons(res);
    const cell = (cls, main, sub, title) => h('td', { class: cls || null, title: title || null }, h('div', { class: 'cv' }, main), sub ? h('div', { class: 'cs' }, sub) : null);
    const mark = (ok) => ok === undefined ? '' : ok ? 'ok' : 'bad';
    const rows = [
      ['Supply zone', ([, x]) => cell('', x.supply || '–', x.sources && x.sources.length > 1 ? x.sources.slice(0, 2).map(([n, f]) => `${n} ${Math.round(f * 100)}%`).join(', ') : (x.zone ? `model zone ${x.zone}` : ''))],
      ['Backup storage', ([k, x]) => x.storage ? cell(mark(x.storage.ok), `${fmt0(x.storage.hours)} h`, x.storageExisting && x.storageExisting !== x.storage && Math.abs(x.storageExisting.hours - x.storage.hours) > 0.5 ? `${fmt0(x.storageExisting.hours)} h without the planned storage` : `${x.storage.complex}, need ${fmt0(x.storage.requiredHours)} h`, x.storage.basis) : cell('', '–', 'not assessed')],
      ['Lowest pressure', ([, x]) => { const p = x.pressure || {}; return cell(Number.isFinite(p.min) ? mark(p.min >= set.minPressure) : '', Number.isFinite(p.min) ? (p.min < -1 ? 'no supply' : `${fmt0(p.min)} m`) : '–', Number.isFinite(p.tmin) ? `${p.minNode ? `node ${p.minNode} of the layout, ` : ''}at ${hhmm(p.tmin)}, need ${set.minPressure} m` : ''); }],
      ['Highest pressure', ([, x]) => { const p = x.pressure || {}; return cell(Number.isFinite(p.static) ? (p.static > set.maxStatic ? 'bad' : p.static > set.recStatic ? 'warn' : '') : '', `${fmt0(p.static)} m`, Number.isFinite(p.staticTWL) ? `${fmt0(p.staticTWL)} m at zero demand` : ''); }],
      ['Connection', ([, x]) => cell('', x.node ? `node ${x.node}` : '–', Number.isFinite(x.dist) ? `${fmt0(x.dist)} m from the site` : '')]
    ];
    if (opts.compact) rows.pop();
    // a horizon still loading (quick check) gets one cell over all the rows
    const pendingCell = (x) => h('td', { class: 'pending', rowspan: rows.length }, ...(x.pendingEl ? x.pendingEl() : [h('div', { class: 'cs' }, x.pending)]));
    const many = hz.length >= 4;
    return h('div', { class: 'tablewrap hbandwrap' }, h('table', { class: 'hband' + (many ? ' many' : ''), style: { '--hn': String(hz.length) } },
      h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr-only' }, 'Check')), ...hz.map(([k]) => h('th', { scope: 'col', style: hStyle(k), title: hLabel(k) }, h('span', { class: 'hname' }, many && k !== 'sq' ? Planning.horizon(k).short : hLabel(k)))))),
      h('tbody', {}, ...rows.map(([label, fn], ri) => h('tr', {}, h('th', { scope: 'row' }, label), ...hz.map((p) => p[1].pending ? (ri === 0 ? pendingCell(p[1]) : null) : fn(p)))))));
  }
  function verdictIcon(cls) {
    const path = cls === 'ok' ? 'M7 12.5l3.2 3.2L17 9' : 'M12 7v6M12 16.6v.4';
    return sv('svg', { class: 'vicon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sv('circle', { cx: 12, cy: 12, r: 10.5 }), sv('path', { d: path }));
  }
  /** residual pressure against the requirement during the fire test */
  function fireBar(fi) {
    const W = 260, H = 36;
    const max = Math.max(fi.residual * 2, (fi.pmin || 0) * 1.15, 10);
    const X = (p) => 2 + (W - 4) * Math.min(1, Math.max(0, p / max));
    const kids = [sv('rect', { x: 2, y: 6, width: W - 4, height: 11, rx: 5.5, class: 'track' })];
    if (Number.isFinite(fi.pmin) && fi.pmin > 0) kids.push(sv('rect', { x: 2, y: 6, width: Math.max(6, X(fi.pmin) - 2), height: 11, rx: 5.5, class: 'gbar ' + (fi.ok ? 'ok' : 'bad') }));
    const xr = X(fi.residual);
    kids.push(sv('line', { x1: xr, x2: xr, y1: 1, y2: 22, class: 'greq' }), sv('text', { x: xr, y: 33, 'text-anchor': 'middle', class: 'glab' }, `${fmt0(fi.residual)} m required`));
    return sv('svg', { class: 'gauge', viewBox: `0 0 ${W} ${H}`, style: 'width:100%;max-width:300px;height:auto', role: 'img', 'aria-label': `Residual ${fmt0(fi.pmin)} m against ${fmt0(fi.residual)} m required` }, ...kids);
  }
  function chartOpts(res, onPage) {
    const set = S.settings;
    const o = {
      hlines: [{ v: set.minPressure, label: `minimum ${set.minPressure} m`, color: onPage ? cssVar('--bad') : '#b42318' }],
      bands: [{ from: set.minPressure, to: set.recStatic, color: onPage ? rgbaOf(cssVar('--ok'), 0.08) : 'rgba(46,158,91,0.09)', label: `design range ${set.minPressure}–${set.recStatic} m` }],
      vbands: res.fire ? [{ t0: res.fire.start * 3600, t1: res.fire.end * 3600, color: onPage ? rgbaOf(cssVar('--bad'), 0.07) : 'rgba(180,35,24,0.07)', label: `fire test ${fmt0(res.fire.q)} ℓ/s` }] : []
    };
    if (onPage) o.theme = { bg: cssVar('--surface'), fg: cssVar('--ink'), muted: cssVar('--ink-2'), grid: cssVar('--rule-2') };
    return o;
  }
  function drawResultChart() {
    const cv = $('#presChart');
    if (!cv || !S.cur || !S.cur.req.results) return;
    const r = cv.getBoundingClientRect();
    if (r.width < 10) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = r.width * dpr; cv.height = r.height * dpr;
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Report.drawChart(ctx, r.width, r.height, chartSeries(S.cur.req.results, true), chartOpts(S.cur.req.results, true));
  }
  function chartSeries(res, onPage) {
    const s = [];
    for (const [k, x] of resultHorizons(res)) {
      if (!x.series || !x.series.length) continue;
      const hz = Planning.horizon(k);
      s.push({ label: x.seriesDays > 1 ? `${hz.label} (day ${x.seriesDay} of ${x.seriesDays})` : hz.label, color: onPage ? hInk(k) : (hz.ink || hz.color), pts: x.series, area: k === 'sq', dash: k === 'sq' ? null : k === 'backlog' ? [4, 2, 1, 2] : k === 'short' ? [2, 3] : k === 'medium' ? [7, 4] : [10, 4, 2, 4] });
    }
    if (res.fire && res.fire.series && res.fire.series.length) s.push({ label: `With fire flow ${fmt0(res.fire.q)} ℓ/s`, color: onPage ? cssVar('--bad') : '#b42318', pts: res.fire.series });
    return s;
  }

  // ================================================================ capacity: sewer
  // The sewer half of a request: the treatment works catchment and its capacity in the masterplan, and the gravity network from
  // the site to the works, analysed on the catchment's sewer model without and with the development.
  const sewerSet = () => Object.assign({ sparePct: 5, designSparePct: 30, maxConnDist: 150, dtMin: 15 }, S.settings.sewer || {});
  /** the sewer models to choose from for a request, nearest network first */
  function sewerChoices(req) {
    if (!req.location) return townSewerModels().map(m => ({ m, d: NaN }));
    const list = sewerModelsAt(req.location.lat, req.location.lon);
    // the model of the treatment works catchment the site lies in (the masterplan's catchment boundaries) comes first
    const at = req.sewerIn && req.sewerIn.areaKey;
    if (at) list.sort((a, b) => Number((catchmentOfModel(b.m) || {}).key === at) - Number((catchmentOfModel(a.m) || {}).key === at));
    return list;
  }
  /** the treatment works catchment whose boundary (a sewer catchments layer) holds a point */
  async function catchmentAt(loc) {
    if (!loc) return null;
    for (const l of townLayers()) {
      if (layerRole(l) !== 'sewer-catchments') continue;
      let d; try { d = await loadLayer(l); } catch (e) { continue; }
      if (d.kind !== 'polygon') continue;
      const [x, y] = Geo.toTM(loc.lat, loc.lon, d.cm || 27);
      const hit = Library.featuresAt(d, x, y, 0)[0];
      if (!hit) continue;
      for (const v of hit.f.a || []) { const c = v ? catchmentByName(String(v)) : null; if (c) return c; }
    }
    return null;
  }
  /** pipelines layers that carry masterplan project numbers (the sewer masterplan project lists) */
  async function projectLayers() {
    const out = [];
    for (const l of townLayers()) {
      if (layerRole(l) !== 'pipelines' || !(l.fields || []).some(f => /^project_?no$|^number$/i.test(f))) continue;
      try { const d = await loadLayer(l); if (d.kind === 'line') out.push(d); } catch (e) { /* skip */ }
    }
    return out;
  }
  /** masterplan projects that run along a set of pipes (within 12 m of the middle of each pipe) */
  function projectsAlong(layers, rows) {
    const found = new Map();
    for (const d of layers) {
      const iNo = d.fields.findIndex(f => /^project_?no$|^number$/i.test(f)), iName = d.fields.findIndex(f => /^project_?na|^name$/i.test(f));
      for (const r of rows) {
        const p = r.pts && r.pts.length ? r.pts[Math.floor(r.pts.length / 2)] : null;
        if (!p) continue;
        for (const hit of Library.featuresAt(d, p[0], p[1], 12)) {
          const no = String(hit.f.a[iNo] || '').trim();
          if (no && !found.has(no)) found.set(no, { no, name: iName >= 0 ? String(hit.f.a[iName] || '').replace(/\s+/g, ' ').trim() : '' });
        }
      }
    }
    return [...found.values()];
  }
  function sewerPanel() {
    const req = S.cur.req;
    req.sewerIn = req.sewerIn || {};
    const si = req.sewerIn;
    const on = sewerWanted(req);
    const choices = sewerChoices(req);
    const uhs = (choices[0] && choices[0].m.uh) || Sewer.RED_BOOK;
    const u = uhFor(req, uhs);
    const kl = sewerKld(req);
    const head = h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Sewer capacity'), h('p', { class: 'small muted' }, 'Treatment works catchment and the gravity network from the site to the works.')),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => { req.includeSewer = e.target.checked; markDirty(); renderSewerPanel(); renderOutcome(); } }), h('span', {}, 'Include the sewer in this response')));
    if (!on) return h('div', { class: 'panel', id: 'sewerPanel' }, head, h('p', { class: 'small muted' }, 'This request has no sewer part. Tick the box to analyse the sewer and add the sewer page to the letter.'));
    const modelSel = h('select', { id: 'sewModel', onchange: (e) => { si.modelId = e.target.value; markDirty(); } },
      h('option', { value: '' }, choices.length ? 'Nearest network to the site' : 'No sewer model for this town yet'),
      ...choices.map(({ m, d }) => h('option', { value: m._id, selected: si.modelId === m._id }, `${m.catchment || m.label}${Number.isFinite(d) ? (d === 0 ? ' (covers the site)' : ` (${fmtN(d)} m away)`) : ''}`)));
    const uhSel = h('select', { id: 'sewUH', onchange: (e) => { req.sewer.uh = e.target.value; markDirty(); updateSewerHint(); } },
      ...uhs.filter(x => x.peak > 0).map(x => h('option', { value: x.id, selected: String(x.id) === String(u.id) }, `${x.name} (UH ${x.id})`)));
    return h('div', { class: 'panel', id: 'sewerPanel' }, head,
      h('div', { class: 'fgrid eng' },
        h('div', { class: 'field' }, h('label', { for: 'sewUH' }, 'Land use (', term('unit hydrograph'), ')'), uhSel),
        h('div', { class: 'field' }, h('label', { for: 'sewKld' }, 'Average dry weather flow (kℓ/day)', ' ', term('ADWF', '?')),
          h('input', { id: 'sewKld', inputmode: 'decimal', value: req.sewer.adwfKld || '', placeholder: Number.isFinite(kl) ? fmt(kl, 2) : 'from the water demand', oninput: (e) => { req.sewer.adwfKld = e.target.value; markDirty(); updateSewerHint(); } }),
          h('span', { class: 'hint small muted', id: 'sewKldHint' })),
        h('div', { class: 'field' }, h('label', { for: 'sewModel' }, 'Sewer model'), modelSel),
        h('div', { class: 'field' }, h('label', { for: 'sewNode' }, 'Connection manhole'),
          h('input', { id: 'sewNode', value: si.node || '', placeholder: 'nearest gravity sewer', oninput: (e) => { si.node = e.target.value.trim(); markDirty(); } }))),
      h('div', { class: 'row eng' }, h('button', { class: 'btn', id: 'sewRun', type: 'button', onclick: () => runSewer() }, icon('play'), 'Analyse the sewer only'),
        h('span', { class: 'small muted', id: 'sewMeta' }, req.sewerResults ? `Last run ${new Date(req.sewerResults.runAt).toLocaleString('en-ZA')}` : '')),
      h('div', { id: 'sewBox' }));
  }
  function renderSewerPanel() {
    const old = $('#sewerPanel');
    if (!old || !S.cur) return;
    old.replaceWith(sewerPanel());
    updateSewerHint();
    renderSewerResults();
  }
  function updateSewerHint() {
    const e = $('#sewKldHint'); if (!e || !S.cur) return;
    const req = S.cur.req;
    const w = calcWater(req), u = uhFor(req, (sewerChoices(req)[0] || {}).m ? sewerChoices(req)[0].m.uh : null);
    const given = num(req.sewer.adwfKld) > 0;
    const d = Sewer.devFlow({ uh: u.id, kld: sewerKld(req) }, [u]);
    e.textContent = given ? `${fmt(d.count, 1)} unit equivalents; peak dry weather flow ${fmt(d.pdwfLps, 2)} ℓ/s (excluding infiltration)`
      : w.aaddUsed > 0 ? `${fmt0(u.aaddPct || 60)} % of the water demand (${fmt(w.aaddUsed, 2)} kℓ/day) reaches the sewer: ${fmt(sewerKld(req), 2)} kℓ/day, peak ${fmt(d.pdwfLps, 2)} ℓ/s` : 'Enter the flow, or the water demand on the request tab';
  }

  /** the treatment works check from the masterplan: today's inflow, the approved requests and this development against the capacity */
  /**
   * Flow diverted between works (Bloemspruit sends a fixed 15 Mℓ/day of its catchment's flow to the North-Eastern works through
   * the bypass): out is what this works sends away, in what it receives, both in Mℓ/day. The engineer can change it under Settings.
   */
  function wwtwDiversion(c) {
    const div = (x) => { const o = (S.settings.wwtw || {})[x.key] || {}; const d = Object.assign({}, x.divert || {}, o.divert || {}); return d.to && Number.isFinite(num(d.mld)) && num(d.mld) > 0 ? { to: d.to, mld: num(d.mld) } : null; };
    const own = div(c);
    const ins = townCatchments().map(x => ({ x, d: div(x) })).filter(o => o.d && o.d.to === c.key);
    return { out: own ? own.mld : 0, outTo: own ? (townCatchments().find(x => x.key === own.to) || {}).wwtw || own.to : '', in: ins.reduce((a, o) => a + o.d.mld, 0), inFrom: ins.map(o => o.x.wwtw) };
  }
  /** the treatment works check from the masterplan: today's inflow, the approved requests and this development against the capacity */
  function wwtwCheck(c, devKld, excludeId) {
    if (!c) return null;
    const cap = c.wwtwCapacity || {};
    const design = num(cap.designMld);
    const gen = Number.isFinite(num(cap.currentInflowMld)) ? num(cap.currentInflowMld) : num(c.statusQuoAdwfMld);
    const dv = wwtwDiversion(c);
    // what reaches the works: the catchment's flow, less what is diverted away, plus what is diverted in
    const current = Number.isFinite(gen) ? gen - dv.out + dv.in : NaN;
    const rq = catchmentRequests(c);
    const committed = rq.approved.filter(x => x.r._id !== excludeId).reduce((a, x) => a + (x.kld || 0), 0) / 1000;
    const dev = (devKld || 0) / 1000;
    const sqTotal = (Number.isFinite(current) ? current : 0) + committed + dev;
    const sq = Number.isFinite(design) && Number.isFinite(current) ? { ok: sqTotal <= design, design, current, generated: gen, divertedOut: dv.out, divertedIn: dv.in, committed, dev, total: sqTotal, spare: design - sqTotal, used: sqTotal / design } : null;
    const fut = (c.future || []).filter(f => Number.isFinite(num(f.adwfMld))).slice(-1)[0];
    const upg = (c.wwtwUpgrades || []).reduce((a, x) => a + (num(x.capacityMld) || 0), 0);
    // the masterplan's future flow is the catchment's own; the receiving works' future flow already counts the bypass
    const futDemand = fut ? num(fut.adwfMld) - dv.out + dev : NaN;
    const future = fut && Number.isFinite(design) ? { ok: futDemand <= design + upg, demand: futDemand, capacity: design + upg, upgrades: upg, divertedOut: dv.out, year: fut.year || null, horizon: fut.horizon || '' } : null;
    // what earlier letters for this works said (the register of final letters)
    const past = lettersForWwtw(c);
    const said = { n: past.length, sqOk: past.filter(l => /^suff/i.test(l.sewer.wwtwSq || '')).length };
    return { c, sq, future, said, diversion: dv, inflow: current, hydraulic: num(cap.hydraulicMld), notes: cap.notes || '' };
  }

  async function runSewer() {
    const cur = S.cur, req = cur.req;
    if (!req.location) { toast('Set the site first'); S.reqTab = 'site'; renderRequest(); return; }
    const box = () => $('#sewBox');
    const btn = $('#sewRun'); if (btn) btn.disabled = true;
    const kl = sewerKld(req);
    try {
      const area = await catchmentAt(req.location);
      req.sewerIn = req.sewerIn || {};
      req.sewerIn.areaKey = area ? area.key : null;
      const choices = sewerChoices(req);
      const si = req.sewerIn;
      const pick = si.modelId ? choices.find(x => x.m._id === si.modelId) : choices[0];
      const set = sewerSet();
      const suburb = (req.parcel && req.parcel.suburb) || suburbOf(req.address);
      let sr = { v: 1, runAt: new Date().toISOString(), modelId: null, assetId: null, wwtw: '', devFlow: null };
      const u0 = uhFor(req, pick ? pick.m.uh : null);
      if (pick && (si.modelId || pick.d <= 1500)) {
        if (box()) fill(box(), h('div', { class: 'runbox' }, h('div', { class: 'runrow' }, h('span', {}, pick.m.catchment || pick.m.label), h('div', { class: 'progress' }, h('i', { style: { width: '30%' } })), h('span', { class: 'small muted' }, 'loading the sewer model'))));
        const e = await sewerEngineFor(pick.m);
        if (box()) fill(box(), h('div', { class: 'runbox' }, h('div', { class: 'runrow' }, h('span', {}, pick.m.catchment || pick.m.label), h('div', { class: 'progress' }, h('i', { style: { width: '70%' } })), h('span', { class: 'small muted' }, 'routing the hydrographs'))));
        const u = uhFor(req, e.summary.uh && e.summary.uh.length ? e.summary.uh : null);
        // the erf's corners (when the site was found by erf number), so that the connection is the sewer nearest to the erf
        const ring = req.parcel && req.parcel.rings && req.parcel.rings[0] ? req.parcel.rings[0] : null;
        const pts = [];
        if (ring) { const n = ring.length / 2, step = Math.max(1, Math.floor(n / 24)); for (let i = 0; i < n; i += step) pts.push([ring[2 * i], ring[2 * i + 1]]); }
        const r = await e.analyse({ x: pick.x, y: pick.y, node: si.node || null, pts }, { uh: u.id, kld: Number.isFinite(kl) ? kl : 0 }, cur.id);
        const of = r.outfall || {};
        const c = catchmentOfModel(pick.m) || catchmentByName(of.name || of.id) || area || catchmentBySuburb(suburb);
        // the masterplan projects along each section over capacity
        const pls = await projectLayers().catch(() => []);
        const secRowP = (s) => Object.assign(secRow(s), pls.length ? { projects: projectsAlong(pls, r.path.filter(x => s.pipes.includes(x.id))).slice(0, 4) } : {});
        const rows = r.path.slice(0, 600).map(x => ({ k: x.k, id: x.id, from: x.from, to: x.to, d: x.d, len: round2(x.len), cap: round2(x.cap), q0: round2(x.q0), q1: round2(x.q1), r0: round2(x.r0), r1: round2(x.r1), rising: x.rising || undefined }));
        Object.assign(sr, {
          modelId: pick.m._id, assetId: pick.m.assetId, model: pick.m.catchment || pick.m.label, modelFile: pick.m.fileName || '',
          wwtw: (c && c.wwtw) || pick.m.catchment || of.name || '', catchmentKey: c ? c.key : null,
          connection: { id: r.connection.id, dist: round2(r.connection.dist), pipe: r.connection.pipe || null, chosen: !!r.connection.chosen },
          noNetwork: r.connection.dist > set.maxConnDist && !r.connection.chosen,
          path: rows, pathLen: r.path.reduce((a, x) => a + x.len, 0), pathPipes: r.path.length,
          sq: { ok: r.sq.ok, worst: round2(r.sq.worst), sections: r.sq.sections.map(secRowP), byDiam: r.sq.byDiam },
          dev: { ok: r.dev.ok, worst: round2(r.dev.worst), sections: r.dev.sections.map(secRowP), byDiam: r.dev.byDiam },
          newSections: r.newSections.map(secRow), area: area ? area.wwtw : null,
          outfall: { id: of.id, name: of.name, adwf0: round2(of.adwf0), adwf1: round2(of.adwf1), pdwf0: round2(of.pdwf0), pdwf1: round2(of.pdwf1), pwwf0: round2(of.pwwf0), pwwf1: round2(of.pwwf1),
            hydro0: thinHydro(of.hydro0), hydro1: thinHydro(of.hydro1) },
          devFlow: { uh: r.devFlow.uh, uhName: r.devFlow.uhName, count: round2(r.devFlow.count), adwfKld: round2(r.devFlow.adwfKld), pdwfLps: round2(r.devFlow.pdwfLps), peakFactor: round2(r.devFlow.peakFactor) },
          uhResidential: isResidentialUH(u), commercial: isCommercialUH(u), spare: r.spare
        });
      } else {
        const c = area || catchmentBySuburb(suburb) || (pick ? catchmentOfModel(pick.m) : null);
        const d = Sewer.devFlow({ uh: u0.id, kld: Number.isFinite(kl) ? kl : 0 });
        Object.assign(sr, { wwtw: c ? c.wwtw : '', catchmentKey: c ? c.key : null, noModel: true, noNetwork: !!pick && pick.d > set.maxConnDist,
          devFlow: { uh: d.uh, uhName: d.uhName, count: round2(d.count), adwfKld: round2(d.adwfKld), pdwfLps: round2(d.pdwfLps), peakFactor: round2(d.peakFactor) }, uhResidential: isResidentialUH(u0), commercial: isCommercialUH(u0) });
        if (!c) toast(choices.length ? 'No sewer model covers the site; set the catchment in the response' : `There is no sewer model for ${S.town} yet; the catchment comes from the masterplan suburbs`, 6000);
      }
      const c = sr.catchmentKey ? townCatchments().find(x => x.key === sr.catchmentKey) : null;
      const wc = wwtwCheck(c, sr.devFlow ? sr.devFlow.adwfKld : 0, cur.id);
      sr.catchment = wc ? { sq: wc.sq, future: wc.future, said: wc.said } : null;
      req.sewerResults = sr;
      logEvent(req, 'sewer analysed');
      refillSewerResponse(req);
      cur.dirty = true;
      if (S.cur === cur) { markDirty(); renderSewerResults(); renderOutcome(); const m = $('#sewMeta'); if (m) m.textContent = `Last run ${new Date(sr.runAt).toLocaleString('en-ZA')}`; }
      const saved = await doSave(true, cur);
      toast(`Sewer analysis of ${req.requestNo || 'the request'} done${saved ? ' and saved' : ''}`);
    } catch (err) {
      toast('Sewer analysis failed: ' + err.message, 7000);
      if (box()) fill(box(), h('div', { class: 'notice bad' }, 'Sewer analysis failed: ' + err.message));
    } finally { const b = $('#sewRun'); if (b) b.disabled = false; }
  }
  const secRow = (s) => ({ d: s.d, len: Math.round(s.len), from: s.from, to: s.to, worst: round2(s.worst), pipes: s.pipes.length });
  const thinHydro = (hy) => { if (!hy || !hy.length) return []; const step = Math.max(1, Math.round(hy.length / 48)); const out = []; for (let i = 0; i < hy.length; i += step) out.push(round2(Math.max(...hy.slice(i, i + step)))); return out; };
  /** the sewer fields of the response from the latest sewer results (the engineer's own wording is kept) */
  function refillSewerResponse(req, all) {
    const sr = req.sewerResults; if (!sr) return;
    req.response = req.response || {}; req.response.sewer = req.response.sewer || {};
    const suburb = String((req.parcel && req.parcel.suburb) || suburbOf(req.address) || '');
    const student = Number(sr.devFlow && sr.devFlow.uh) === 16 && /universitas|brandwag/i.test(suburb) && !(sr.dev && sr.dev.ok) ? (/brandwag/i.test(suburb) ? 'Brandwag' : 'Universitas') : '';
    const ctx = { standSizeM2: num(req.standSize), siteHa: req.parcel && req.parcel.areaM2 ? req.parcel.areaM2 / 10000 : NaN, inMasterplan: req.urbanEdge === 'No' ? false : true, student };
    const sug = Report.sewerSuggest(req, sr, ctx, S.settings);
    const kept = new Set(all ? [] : (req.sewerEdited || []));
    for (const [k, v] of Object.entries(sug)) if (!kept.has(k)) req.response.sewer[k] = v;
  }

  // ---------------------------------------------------------------- results
  function renderSewerResults() {
    const box = $('#sewBox');
    if (!box || !S.cur) return;
    const req = S.cur.req, sr = req.sewerResults;
    if (!sr) { fill(box, h('p', { class: 'small muted' }, townSewerModels().length ? 'Run the sewer analysis to check the network from the site to the treatment works.' : `There is no sewer model for ${S.town} in the library yet. The analysis then reports the treatment works catchment from the masterplan only; add the catchments' sewer models under Models.`)); return; }
    const set = sewerSet();
    const c = sr.catchmentKey ? townCatchments().find(x => x.key === sr.catchmentKey) : null;
    const wc = sr.catchment || {};
    const tile = (k, verdict, ok, sub) => h('div', { class: 'svd ' + (ok === true ? 'ok' : ok === false ? 'bad' : 'na') }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, verdict), sub ? h('span', { class: 's' }, sub) : null);
    const pct = (v) => Number.isFinite(v) ? `${Math.round(v * 100)} %` : '–';
    // the stored ratios are against the capacity limit; shown as the share of the full-bore capacity in use
    const bands = sewerBands(sr.spare);
    const use = (v) => pct(v * bands.limit);
    const tightRows = (sr.path || []).filter(r => !r.rising && r.r1 * bands.limit >= bands.design && r.r1 <= 1);
    const tightLen = tightRows.reduce((a, r) => a + (r.len || 0), 0);
    const tightNote = tightRows.length ? `; ${fmtN(tightRows.length)} pipe${tightRows.length > 1 ? 's' : ''} (${fmtN(tightLen)} m) use more than ${pct(bands.design)}, inside the ${pct(bands.designSpare)} design spare` : '';
    const tiles = h('div', { class: 'svds eng', role: 'group', 'aria-label': 'Sewer verdicts' },
      tile('Treatment works, status quo', wc.sq ? (wc.sq.ok ? 'Sufficient' : 'Insufficient') : '–', wc.sq ? wc.sq.ok : undefined,
        wc.sq ? `${fmt(wc.sq.total, 1)} of ${fmt(wc.sq.design, 1)} Mℓ/day (${pct(wc.sq.used)}) at ${sr.wwtw}${wc.sq.divertedOut ? `, after ${fmt(wc.sq.divertedOut, 0)} Mℓ/day diverted away` : wc.sq.divertedIn ? `, incl. ${fmt(wc.sq.divertedIn, 0)} Mℓ/day diverted in` : ''}` : sr.wwtw ? `${sr.wwtw}: no capacity figures in the masterplan data` : 'catchment not found'),
      tile('Treatment works, future', wc.future ? (wc.future.ok ? 'Sufficient' : 'Insufficient') : '–', wc.future ? wc.future.ok : undefined,
        wc.future ? `${fmt(wc.future.demand, 1)} Mℓ/day against ${fmt(wc.future.capacity, 1)} Mℓ/day${wc.future.upgrades ? ` after the ${fmt(wc.future.upgrades, 1)} Mℓ/day upgrade` : ''}` : 'no future figures'),
      tile('Network, status quo', sr.noModel ? 'Not analysed' : sr.noNetwork ? 'No sewer nearby' : sr.sq.ok ? 'Sufficient' : 'Insufficient', sr.noModel || sr.noNetwork ? undefined : sr.sq.ok,
        sr.noModel ? 'no sewer model covers the site' : sr.noNetwork ? `nearest gravity sewer ${fmtN(sr.connection.dist)} m away` : sr.sq.ok ? `fullest pipe on the way to the works at ${use(sr.sq.worst)} of its capacity` : `${sr.sq.sections.length} section${sr.sq.sections.length > 1 ? 's' : ''} over the limit, fullest at ${use(sr.sq.worst)} of its capacity`),
      tile('Network with the development', sr.noModel ? 'Not analysed' : sr.noNetwork ? '–' : sr.dev.ok ? 'Sufficient' : 'Insufficient', sr.noModel || sr.noNetwork ? undefined : sr.dev.ok,
        sr.noModel || sr.noNetwork ? '' : sr.dev.ok ? `fullest pipe at ${use(sr.dev.worst)} of its capacity${tightNote}` : sr.newSections.length ? `${sr.newSections.length} more section${sr.newSections.length > 1 ? 's' : ''} pushed over the limit` : 'no new sections over the limit'));
    const d = sr.devFlow || {};
    const facts = h('div', { class: 'facts eng' },
      fact('Development', d.adwfKld > 0 ? `${fmt(d.adwfKld, 2)} kℓ/day` : '–', `${d.uhName || ''}: ${fmt(d.count, 1)} unit equivalents, peak dry weather ${fmt(d.pdwfLps, 2)} ℓ/s`),
      sr.connection ? fact('Connection', `manhole ${sr.connection.id}`, sr.connection.chosen ? 'chosen by the engineer' : `${fmtN(sr.connection.dist)} m from the site`) : null,
      sr.outfall && sr.outfall.id ? fact('To the works', `${fmt(sr.pathLen / 1000, 1)} km`, `${fmtN(sr.pathPipes)} pipes to ${sr.outfall.name || 'outfall ' + sr.outfall.id}`) : null,
      sr.outfall && sr.outfall.id ? fact('Works inflow (model)', `${fmt(sr.outfall.adwf0 / 1000, 2)} Mℓ/day`, `theoretical peak ${fmtN(sr.outfall.pdwf0)} ℓ/s, +${fmt((sr.outfall.pdwf1 - sr.outfall.pdwf0), 2)} ℓ/s with the development`) : null);
    const parts = [tiles, facts];
    if (sr.path && sr.path.length && !sr.noNetwork) parts.push(h('div', { class: 'sstrip-wrap eng' }, h('h3', {}, 'Capacity used along the way to the works'), pathStrip(sr), h('p', { class: 'small muted' }, `Theoretical peak flow as a share of each pipe's full-bore capacity, from the connection (left) to the works (right). A pipe is insufficient above the ${pct(bands.limit)} line (less than ${pct(bands.spare)} spare, as in the final letters); above the ${pct(bands.design)} line it is inside the masterplan's ${pct(bands.designSpare)} design spare. The bar is with the development; the tick is the status quo.`)));
    const secs = (sr.dev && sr.dev.sections && sr.dev.sections.length ? sr.dev.sections : (sr.sq && sr.sq.sections) || []);
    if (secs.length && !sr.noNetwork) {
      const newIds = new Set((sr.newSections || []).map(s => s.from + '>' + s.to));
      parts.push(h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Section over the limit'), h('th', { class: 'num' }, 'Ø'), h('th', { class: 'num' }, 'Length'), h('th', { class: 'num' }, 'Capacity used'), h('th', {}, ''))),
        h('tbody', {}, ...secs.map(s => h('tr', {}, h('td', {}, `manhole ${s.from} to ${s.to}`,
          s.projects ? h('div', { class: 'small muted' }, s.projects.length ? ['Masterplan project ', ...s.projects.map((p, j) => h('span', { title: p.name }, (j ? ', ' : '') + p.no.replace(/^MMM_/, '')))] : 'No masterplan project on this section') : null), h('td', { class: 'num' }, `${s.d} mm`), h('td', { class: 'num' }, `${fmtN(s.len)} m`), h('td', { class: 'num bad' }, use(s.worst)), h('td', { class: 'small' }, newIds.has(s.from + '>' + s.to) ? h('span', { class: 'bad' }, 'new with the development') : h('span', { class: 'muted' }, 'already in the status quo'))))))));
    // the masterplan projects on those sections, in words
    const projs = new Map(); for (const s of secs) for (const p of s.projects || []) projs.set(p.no, p);
    if (projs.size && !sr.noNetwork) parts.push(h('ul', { class: 'plainlist small' }, ...[...projs.values()].map(p => h('li', {}, h('b', {}, p.no.replace(/^MMM_/, '')), p.name ? `: ${p.name}` : ''))));
    }
    if (wc.said && wc.said.n) parts.push(h('p', { class: 'small muted eng' }, `Earlier final letters for ${sr.wwtw}: ${wc.said.sqOk} of ${wc.said.n} gave its status quo capacity as sufficient.`));
    if (c && (c.statusQuoConstraints || []).length) parts.push(h('details', { class: 'more eng' }, h('summary', {}, `Masterplan: ${c.statusQuoConstraints.length} sections below the spare capacity criterion in this catchment`),
      h('ul', { class: 'plainlist small' }, ...c.statusQuoConstraints.slice(0, 40).map(x => h('li', {}, `${x.section}: ${x.diameterMm || '–'} mm, ${fmtN(num(x.lengthM))} m${Number.isFinite(num(x.spareCapacityPct)) ? `, ${fmt(num(x.spareCapacityPct), 1)} % spare` : ''}`)))));
    // the map
    if (sr.path && sr.path.length && S.sewerEngines[sr.modelId] && S.sewerEngines[sr.modelId].geo) parts.push(sewerMapBox());
    else if (sr.path && sr.path.length && sr.modelId) parts.push(h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: async () => { const m = S.sewerModels.find(x => x._id === sr.modelId); if (!m) { toast('That sewer model is no longer in the library'); return; } try { await sewerEngineFor(m); renderSewerResults(); } catch (e) { toast(e.message); } } }, icon('map'), 'Show the downstream network on a map')));
    fill(box, ...parts);
    drawSewerMap();
  }
  /** the capacity strip: one bar per pipe on the path, its width the pipe's length */
  function pathStrip(sr) {
    const W = 1000, H = 112, top = 16, base = 110;
    const rows = sr.path;
    const bands = sewerBands(sr.spare), U = (r) => r * bands.limit; // share of the full-bore capacity in use
    const max = Math.max(1.2, Math.min(2, Math.max(...rows.map(r => r.rising ? 0 : U(r.r1) || 0)) * 1.08));
    const L = rows.reduce((a, r) => a + (r.len || 0), 0) || 1;
    const Y = (v) => base - (base - top) * Math.min(max, Math.max(0, v)) / max;
    const kids = [];
    const cls = (r) => !Number.isFinite(r) ? 'na' : r > 1 ? 'bad' : U(r) >= bands.design ? 'warn' : 'ok';
    let x = 0;
    for (const r of rows) {
      const w = Math.max(0.6, W * (r.len || 0) / L);
      if (r.rising) kids.push(sv('rect', { class: 'rm', x: x.toFixed(1), y: Y(0.12), width: w.toFixed(1), height: (base - Y(0.12)).toFixed(1) }));
      else {
        kids.push(sv('rect', { class: 'b ' + cls(r.r1), x: x.toFixed(1), y: Y(U(r.r1)).toFixed(1), width: w.toFixed(1), height: (base - Y(U(r.r1))).toFixed(1) }, sv('title', {}, `${r.id}: ${r.d} mm, ${fmtN(r.len)} m, ${Math.round(U(r.r0) * 100)} % → ${Math.round(U(r.r1) * 100)} % of ${fmt(r.cap, 1)} ℓ/s`)));
        if (w > 1.5) kids.push(sv('line', { class: 'sq', x1: x.toFixed(1), x2: (x + w).toFixed(1), y1: Y(U(r.r0)).toFixed(1), y2: Y(U(r.r0)).toFixed(1) }));
      }
      x += w;
    }
    kids.push(sv('line', { class: 'lim', x1: 0, x2: W, y1: Y(bands.limit), y2: Y(bands.limit) }));
    if (bands.design < bands.limit - 0.02) kids.push(sv('line', { class: 'des', x1: 0, x2: W, y1: Y(bands.design), y2: Y(bands.design) }));
    kids.push(sv('line', { class: 'ax', x1: 0, x2: W, y1: base, y2: base }));
    // labels are HTML over the drawing, so that they keep their shape when the strip stretches
    const labels = [h('span', { class: 'lim', style: { top: `${(Y(bands.limit) / H * 100).toFixed(1)}%` } }, `limit ${Math.round(bands.limit * 100)} %`)];
    if (bands.design < bands.limit - 0.02) labels.push(h('span', { class: 'lim des', style: { top: `${(Y(bands.design) / H * 100).toFixed(1)}%` } }, `design ${Math.round(bands.design * 100)} %`));
    let pos = 0, lastD = null, lastX = -999;
    for (const r of rows) { const px = 100 * pos / L; if (r.d !== lastD && px - lastX > 9 && px < 86) { labels.push(h('span', { class: 'dia', style: { left: `${px.toFixed(1)}%` } }, `${r.d}`)); lastX = px; } lastD = r.d; pos += r.len || 0; }
    return h('div', { class: 'sstrip-box' },
      sv('svg', { class: 'sstrip', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Capacity used by ${rows.length} pipes from the site to the works; fullest ${Math.round(U((sr.dev && sr.dev.worst) || 0) * 100)} % with the development` }, ...kids),
      ...labels,
      h('div', { class: 'sstrip-axis small muted' }, h('span', {}, 'site'), h('span', {}, `${sr.outfall && sr.outfall.name ? sr.outfall.name : 'works'}, ${fmt(L / 1000, 1)} km`)));
  }
  /** the three capacity bands in words, for map legends */
  function sewerLegend() {
    const b = sewerBands(), p = (v) => `${Math.round(v * 100)} %`;
    return [['ok', `under ${p(b.design)}`], ['warn', `${p(b.design)} to ${p(b.limit)} (tight)`], ['bad', `over ${p(b.limit)} (insufficient)`]];
  }
  function sewerMapBox() {
    return h('div', { class: 'mapbox sewmap', id: 'sewMapBox' }, h('canvas', { id: 'sewMap', 'aria-label': 'Sewer network from the site to the treatment works' }),
      h('div', { class: 'legend' }, h('div', { class: 'lh' }, 'Peak flow / pipe capacity'),
        ...sewerLegend().map(([k, t]) => h('div', { class: 'li' }, h('i', { style: { background: NetMapLib.ratioColor(k === 'ok' ? 0.5 : k === 'warn' ? 0.9 : 1.2, NetMapLib.STYLES[S.mapStyle] || NetMapLib.STYLES.scada) } }), h('span', {}, t)))));
  }
  /** draw the sewer map of the open request: the network coloured by capacity use, the path highlighted */
  function drawSewerMap() {
    const req = S.cur && S.cur.req, sr = req && req.sewerResults;
    const cv = $('#sewMap');
    if (!cv || !sr) return;
    const e = S.sewerEngines[sr.modelId];
    if (!e || !e.geo) return;
    let m = S.maps.sewer;
    if (!m || m.c !== cv) { m = new NetMapLib.NetMap(cv, { style: S.mapStyle }); S.maps.sewer = m; m.onStyle = (n) => setMapStyle(n); }
    if (m.geo !== e.geo) m.setGeometry(e.geo, {});
    const ratio = Float32Array.from(e.base.ratio);
    const same = sr.assetId === e.doc.assetId;
    if (same) for (const r of sr.path) if (r.k < ratio.length) ratio[r.k] = r.r1;
    m.setMode('ratio');
    m.setData({ ratio, ratioWarn: sewerBands().warnRatio });
    if (same) m.setHighlight({ links: sr.path.map(r => r.k) });
    const [x, y] = Geo.toTM(req.location.lat, req.location.lon, e.doc.cm || townCm());
    m.setMarkers([{ kind: 'dev', x, y, label: req.requestNo || 'Site' }]);
    m.tooltip = (hit) => sewerTooltip(e, m, hit, ratio);
    m.resize();
    m.zoomTo(x, y, 700, true);
  }
  function sewerTooltip(e, m, hit, ratio) {
    if (!hit) return null;
    const g = e.geo;
    if (hit.kind === 'link') {
      const l = hit.l !== undefined ? hit.l : hit.i;
      if (l === undefined) return null;
      const r = ratio ? ratio[l] : e.base.ratio[l];
      return { title: `Sewer ${g.lids[l]}`, sub: g.ltype[l] === 0 ? 'rising main' : `${g.diam[l]} mm gravity`, rows: [['Length', `${fmtN(g.len[l])} m`], ['Capacity', `${fmt(e.base.cap[l], 1)} ℓ/s`], ['Peak dry weather', `${fmt(e.base.maxFlow[l], 2)} ℓ/s`], ['Capacity used', Number.isFinite(r) ? `${Math.round(r * 100)} %` : '–']] };
    }
    if (hit.kind === 'node') { const i = hit.i; return { title: `Manhole ${g.ids[i]}`, sub: g.zone[i] ? `drains to ${g.zone[i]}` : '', rows: [] }; }
    return null;
  }

  // ================================================================ the outcome in plain words
  // The capacity step opens on a summary an official can read at a glance: one line per check, in words, with the
  // figure that decides it. The engineering detail (the models side by side, charts, pipes, notes) is one click away
  // and the choice is remembered on this computer.
  S.detail = lsGet('caw.detail', false) === true;
  if (document.body) document.body.classList.toggle('show-eng', S.detail);
  function setDetail(on) {
    S.detail = !!on; lsSet('caw.detail', S.detail);
    document.body.classList.toggle('show-eng', S.detail);
    renderChips();
    if (S.view === 'request') renderRequest();
  }
  const detailToggle = () => segmented([['0', 'Summary'], ['1', 'Engineering detail']], S.detail ? '1' : '0', (v) => setDetail(v === '1'), 'Level of detail', 'small');
  /** an explained term: the abbreviation with its meaning on hover and for screen readers */
  const TERMS = {
    AADD: 'Annual average daily demand: the water a development uses on an average day of the year',
    ADWF: 'Average dry weather flow: the sewage a development sends to the sewer on an average dry day',
    PWWF: 'Peak wet weather flow: the highest sewer flow of the day, with the allowance for rain and groundwater getting into the sewer',
    'static pressure': 'The pressure in the pipe when no water is being used; the highest pressure the plumbing must withstand',
    'residual pressure': 'The pressure left in the network while a fire flow is being drawn',
    'backup storage': 'How long the reservoir could supply its zone at average demand if its inflow stopped',
    'unit hydrograph': 'The pattern of sewage flow over a day for one unit of a land use',
    'full-bore capacity': 'The flow a sewer pipe carries when it runs full'
  };
  const term = (t, label) => h('abbr', { class: 'term', title: TERMS[t] || '', tabindex: 0 }, label || t);

  /** the checks of a request in plain words: [{key, group, label, state: ok|bad|warn|na, text, figure, later}] */
  function outcomeRows(req) {
    const set = S.settings, res = req.results, sr = req.sewerResults;
    const rows = [];
    const hz = res ? resultHorizons(res) : [];
    const sq = hz.find(([k]) => k === 'sq'), fut = hz.length > 1 ? hz[hz.length - 1] : null;
    const futName = fut ? hLabel(fut[0]).toLowerCase() : '';
    if (res && sq) {
      const x = sq[1], st = x.storage, p = x.pressure || {}, fx = fut ? fut[1] : null;
      // storage
      if (st) {
        const f = fx && fx.storage;
        rows.push({ key: 'storage', group: 'Water', label: 'Reservoir storage', state: st.ok ? (f && !f.ok ? 'warn' : 'ok') : 'bad', figure: `${fmt0(st.hours)} h`,
          text: `${st.complex || x.supply || 'The'} reservoir can supply its zone for ${fmt0(st.hours)} hours if its inflow stops, with this development included. ${fmt0(st.requiredHours)} hours are required.`,
          later: f ? `In the ${futName}: ${fmt0(f.hours)} hours${fx.supply && fx.supply !== x.supply ? ` from ${fx.supply}` : ''}${f.ok ? '' : ', short of the requirement unless the planned storage is built'}.` : '',
          note: (() => {
            // where every earlier final letter for this reservoir said the opposite, say so: the criterion may need the engineer's eye
            const past = lettersForZone(st.complex || x.supply).filter(l => l.water && /^(suff|insuff)/i.test(l.water.storage || ''));
            if (past.length < 3) return '';
            const suff = past.filter(l => /^suff/i.test(l.water.storage)).length, hrs = past.map(l => Number(l.water.backupHours)).filter(Number.isFinite)[0];
            if (!st.ok && suff === past.length) return `All ${past.length} earlier letters for this reservoir gave its storage as sufficient${Number.isFinite(hrs) ? ` (at ${fmt0(hrs)} hours)` : ''}. If the municipality accepts that, set this reservoir's required hours under Models.`;
            if (st.ok && suff === 0) return `All ${past.length} earlier letters for this reservoir gave its storage as insufficient${Number.isFinite(hrs) ? ` (at ${fmt0(hrs)} hours)` : ''}. Check the reservoir's figures under Models before sending.`;
            return '';
          })() });
      } else rows.push({ key: 'storage', group: 'Water', label: 'Reservoir storage', state: 'na', figure: '–', text: 'The storage of the supply zone could not be assessed from the model.' });
      // pressure
      if (Number.isFinite(p.min)) {
        const ok = p.min >= set.minPressure, high = Number.isFinite(p.static) && p.static > set.recStatic, tooHigh = Number.isFinite(p.static) && p.static > set.maxStatic;
        const f = fx && fx.pressure && Number.isFinite(fx.pressure.min) ? fx.pressure : null;
        rows.push({ key: 'pressure', group: 'Water', label: 'Water pressure', state: !ok || tooHigh ? 'bad' : high || (f && f.min < set.minPressure) ? 'warn' : 'ok', figure: p.min < -1 ? 'no supply' : `${fmt0(p.min)} m`,
          text: p.min < -1 ? 'The network cannot supply this demand at the connection point: the pressure drops away at the peak.' :
            `At the busiest time of day the pressure at the site is ${fmt0(p.min)} m. At least ${set.minPressure} m is required.${tooHigh ? ` With no water in use it rises to ${fmt0(p.static)} m, above the ${set.maxStatic} m maximum.` : high ? ` With no water in use it rises to ${fmt0(p.static)} m, above the recommended ${set.recStatic} m: the plumbing needs pressure reduction.` : ''}`,
          later: f ? `In the ${futName}: ${f.min < -1 ? 'no supply' : `${fmt0(f.min)} m`} at the busiest time${f.min < set.minPressure ? ', below the requirement' : ''}.` : '',
          note: Number.isFinite(x.dist) && x.dist > 100 ? `The nearest water main in the model is ${fmtN(x.dist)} m from the site, so these pressures are for that point. Confirm where the development will connect.` : '' });
      }
      // fire
      const fi = res.fire;
      if (fi) rows.push({ key: 'fire', group: 'Water', label: 'Fire flow', state: fi.ok ? 'ok' : 'bad', figure: `${fmt0(fi.pmin)} m`,
        text: `While ${fmt0(fi.q)} ℓ/s is drawn for fire fighting, ${fi.pmin < 0 ? 'the network cannot hold any pressure' : `${fmt0(fi.pmin)} m of pressure remains`}. ${fmt0(fi.residual)} m is required${fi.category ? ` for ${String(fi.category).split(':')[0].toLowerCase()}` : ''}.`,
        later: fi.available && fi.ok ? `About ${fmt0(fi.available.q)} ℓ/s could be drawn before the pressure reaches the minimum.` : '' });
      else rows.push({ key: 'fire', group: 'Water', label: 'Fire flow', state: 'na', figure: '–', text: 'No fire flow was tested for this request.' });
    } else {
      rows.push({ key: 'water', group: 'Water', label: 'Water supply', state: 'na', figure: '–', text: modelHorizons().includes('sq') ? 'Not analysed yet. Run the analysis to check storage, pressure and fire flow.' : `There is no water model for ${S.town} yet.` });
    }
    // sewer
    if (sewerWanted(req)) {
      if (sr && sr.runAt) {
        const b = sewerBands(sr.spare), pc = (v) => `${Math.round(v * b.limit * 100)} %`;
        const wc = sr.catchment || {};
        if (sr.noModel) rows.push({ key: 'sewnet', group: 'Sewer', label: 'Sewer pipes', state: 'na', figure: '–', text: 'No sewer model covers this site, so the pipes to the works were not checked.' });
        else if (sr.noNetwork) rows.push({ key: 'sewnet', group: 'Sewer', label: 'Sewer pipes', state: 'warn', figure: `${fmtN(sr.connection.dist)} m`, text: `There is no municipal sewer near the site: the nearest one is ${fmtN(sr.connection.dist)} m away. The development needs its own sanitation or a new connecting sewer.` });
        else {
          const secs = (sr.dev && sr.dev.sections) || [], len = secs.reduce((a, s) => a + (s.len || 0), 0), nw = (sr.newSections || []).length;
          const ok = sr.dev && sr.dev.ok;
          rows.push({ key: 'sewnet', group: 'Sewer', label: 'Sewer pipes', state: ok ? 'ok' : 'bad', figure: sr.dev ? pc(sr.dev.worst) : '–',
            text: ok ? `The sewer from the site to ${sr.wwtw || 'the works'} (${fmt(sr.pathLen / 1000, 1)} km) can carry the flow with this development: its fullest pipe runs at ${pc(sr.dev.worst)} of its capacity at the peak.` :
              `${secs.length} section${secs.length > 1 ? 's' : ''} of sewer between the site and ${sr.wwtw || 'the works'} (${fmtN(len)} m in all) ${secs.length > 1 ? 'are' : 'is'} too full at the peak; the fullest runs at ${pc(sr.dev.worst)} of its capacity.`,
            later: ok ? '' : nw ? `${nw} of these ${nw > 1 ? 'are' : 'is'} caused by this development; the rest ${secs.length - nw === 1 ? 'is' : 'are'} already too full today.` : 'These sections are already too full today; the development adds to them.' });
        }
        if (wc.sq) rows.push({ key: 'works', group: 'Sewer', label: 'Treatment works', state: wc.sq.ok ? (wc.future && !wc.future.ok ? 'warn' : 'ok') : 'bad', figure: `${Math.round(wc.sq.used * 100)} %`,
          text: `${sr.wwtw} receives ${fmt(wc.sq.total, 1)} of the ${fmt(wc.sq.design, 1)} Mℓ/day it is designed for, with this development included${wc.sq.divertedOut ? ` (after ${fmt(wc.sq.divertedOut, 0)} Mℓ/day is diverted to another works)` : ''}.`,
          later: wc.future ? `Future: ${fmt(wc.future.demand, 1)} Mℓ/day against ${fmt(wc.future.capacity, 1)} Mℓ/day${wc.future.upgrades ? ' after the planned upgrade' : ''}${wc.future.ok ? '' : ', a shortfall'}.` : '',
          note: wc.said && wc.said.n && !wc.sq.ok && wc.said.sqOk === wc.said.n ? `All ${wc.said.n} earlier letters for this works gave it as sufficient: confirm the works' capacity under Settings before sending.` : '' });
        else rows.push({ key: 'works', group: 'Sewer', label: 'Treatment works', state: 'na', figure: '–', text: sr.wwtw ? `${sr.wwtw}: the masterplan data holds no capacity figures for this works.` : 'The treatment works catchment of this site was not found.' });
      } else rows.push({ key: 'sewer', group: 'Sewer', label: 'Sewer', state: 'na', figure: '–', text: townSewerModels().length ? 'Not analysed yet. Run the analysis to check the sewer pipes and the treatment works.' : `There is no sewer model for ${S.town} yet.` });
    }
    return rows;
  }
  /** the overall result of the checks: all sufficient, a shortfall, or still open */
  function outcomeOverall(rows) {
    const bad = rows.filter(r => r.state === 'bad'), open = rows.filter(r => r.state === 'na'), warn = rows.filter(r => r.state === 'warn');
    if (bad.length) return { cls: 'bad', title: 'Shortfall', text: `Not enough capacity for: ${listJoin(bad.map(r => r.label.toLowerCase()))}.` };
    if (open.length === rows.length) return { cls: 'na', title: 'Not analysed yet', text: 'Run the analysis to see whether the networks can serve this development.' };
    if (open.length) return { cls: 'warn', title: 'Capacity available so far', text: `Still to check: ${listJoin(open.map(r => r.label.toLowerCase()))}.` };
    if (warn.length) return { cls: 'ok', title: 'Capacity available, with conditions', text: `Read the notes on ${listJoin(warn.map(r => r.label.toLowerCase()))}.` };
    return { cls: 'ok', title: 'Capacity available', text: 'The water and sewer networks can serve this development.' };
  }
  const STATE_WORD = { ok: 'Sufficient', bad: 'Insufficient', warn: 'Sufficient, see note', na: 'Not assessed' };
  /** the outcome card */
  function outcomeCard(req) {
    const rows = outcomeRows(req);
    const o = outcomeOverall(rows);
    const w = calcWater(req);
    const mark = (st) => sv('svg', { class: 'omark ' + st, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, sv('circle', { cx: 12, cy: 12, r: 10.5 }),
      sv('path', { d: st === 'ok' ? 'M7 12.5l3.2 3.2L17 9' : st === 'bad' ? 'M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6' : st === 'warn' ? 'M12 7v6M12 16.6v.4' : 'M8 12h8' }));
    const groups = [];
    for (const r of rows) { let g = groups.find(x => x.name === r.group); if (!g) { g = { name: r.group, rows: [] }; groups.push(g); } g.rows.push(r); }
    return h('section', { class: 'outcome ' + o.cls, 'aria-label': 'Outcome' },
      h('div', { class: 'ohead' }, mark(o.cls === 'na' ? 'na' : o.cls),
        h('div', { class: 'grow' }, h('div', { class: 'ot' }, o.title), h('div', { class: 'os' }, o.text)),
        Number.isFinite(w.aaddUsed) ? h('div', { class: 'odem' }, h('span', { class: 'k' }, 'Development'), h('span', { class: 'v' }, `${fmt(w.aaddUsed, 1)} kℓ/day`), h('span', { class: 'k' }, 'average water demand')) : null),
      ...groups.map(g => h('div', { class: 'ogroup' }, h('h3', {}, g.name),
        h('ul', { class: 'orows' }, ...g.rows.map(r => h('li', { class: 'orow ' + r.state },
          mark(r.state),
          h('div', { class: 'grow' }, h('div', { class: 'ol' }, r.label, h('span', { class: 'ow' }, STATE_WORD[r.state])),
            h('p', { class: 'otx' }, r.text), r.later ? h('p', { class: 'otx muted' }, r.later) : null, r.note ? h('p', { class: 'otx onote' }, r.note) : null),
          h('div', { class: 'ofig' }, r.figure)))))),
      h('p', { class: 'ofoot small muted' }, 'Theoretical results from the municipal network models. ', S.detail ? 'The engineering detail is shown below.' : h('button', { class: 'linkbtn', type: 'button', onclick: () => setDetail(true) }, 'Show the engineering detail')));
  }
  /** (re)draw the outcome card of the open request */
  function renderOutcome() {
    const box = $('#outcomeBox');
    if (!box || !S.cur) return;
    const req = S.cur.req;
    if (!req.results && !(req.sewerResults && req.sewerResults.runAt)) { fill(box); return; }
    fill(box, outcomeCard(req));
  }

  // ================================================================ response
  /** the response form; supply zone and pressure rows follow the horizons that were analysed */
  function respGroups(res) {
    const hz = res && res.h ? res.horizons.filter(k => k !== 'sq') : (res && res.connection && res.connection.fu ? ['long'] : []);
    const fk = res && res.futureKey ? res.futureKey : (hz.length ? hz[hz.length - 1] : 'long');
    const mid = hz.filter(k => k !== fk);
    const fLab = res ? hLabel(fk) : 'Future';
    return [
      ['Application details', [['isRevision', 'Revision of a previous request?'], ['zoningApplied', 'Zoning applied for'], ['futureSDF', 'Future SDF zoning'], ['additionalInfo', 'Additional information', 'text'], ['planningContext', 'Planning context (SDF and masterplan)', 'text']]],
      ['Bulk reservoir supply zone', [['zoneCurrent', 'Status quo'], ...mid.map(k => [`zone_${k}`, hLabel(k)]), ['zoneFuture', fLab]]],
      ['Storage capacity', [['storageExisting', 'Existing storage capacity'], ['backupHours', 'Backup storage time (hours)'], ['storagePlanned', 'Planned infrastructure accommodates the development?'], ['storageConclusion', 'Conclusion', 'text']]],
      ['Operating pressure', [['pressureCapacity', 'Distribution network capacity'], ['sqStatic', 'Status quo static (m)'], ['sqMin', 'Status quo minimum (m)'],
        ...mid.flatMap(k => [[`p_${k}_static`, `${hLabel(k)} static (m)`], [`p_${k}_min`, `${hLabel(k)} minimum (m)`]]),
        ['fuStatic', `${fLab} static (m)`], ['fuMin', `${fLab} minimum (m)`], ['pressureConclusion', 'Conclusion', 'text']]],
      ['Fire flow pressure', [['fireMin', 'Fire flow pressure, minimum (m)'], ['firePlanned', 'Planned infrastructure accommodates the development?'], ['fireConclusion', 'Conclusion', 'text']]],
      ['Recommendation', [['recDeveloper', 'For the developer', 'text'], ['recMMM', 'For the municipality', 'text']]],
      ['Report status', [['addInfoRequested', 'Additional information requested'], ['addInfoReceived', 'Additional information received'], ['reportStatus', 'Report status'], ['issueDate', 'Date of issue']]]
    ];
  }
  const SEWER_FIELDS = [['catchment', 'WWTW catchment area'], ['wwtwSQ', 'WWTW status quo capacity'], ['wwtwFuture', 'WWTW future capacity'], ['available', 'Existing infrastructure available'],
    ['masterplan', 'Sewer masterplan accommodates the area'], ['netSQ', 'Network status quo capacity'], ['netFuture', 'Network future capacity'], ['conclusion', 'Sewer conclusion', 'text'], ['recommendation', 'Sewer recommendation', 'text']];
  function refillResponse(all, req = S.cur && S.cur.req) {
    if (!req) return;
    if (!req.results) { toast('Run the analysis first'); return; }
    const sug = Report.suggest(req, req.results, S.settings);
    // wording typed by the engineer is kept; wording improved automatically for earlier results is regenerated
    const edited = new Set(all ? [] : (req.responseEdited || []).filter(k => !(req.responsePolished || []).includes(k)));
    req.response = req.response || {};
    for (const [k, v] of Object.entries(sug)) if (!edited.has(k)) req.response[k] = v;
    req.responseKept = all ? [] : [...edited];
    req.responseEdited = all ? [] : [...edited];
    req.responsePolished = [];
    req.responseFor = req.results.runAt;
    if (!req.response.issueDate) req.response.issueDate = new Date().toLocaleDateString('en-ZA');
    if (req === (S.cur && S.cur.req)) markDirty();
    if (all) renderResponse();
  }
  function responseTab() {
    return h('div', { class: 'resplayout' },
      h('div', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Response'), h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: () => refillResponse(true), title: 'Replace all wording with the suggested text from the latest results' }, icon('undo'), 'Suggested wording'),
          h('button', { class: 'btn', id: 'polishBtn', onclick: () => polishWording(), disabled: !S.caps.sample ? true : null, title: S.caps.sample ? 'Tightens the conclusions and recommendations using the results' : 'Not available in this view' }, icon('edit'), 'Improve wording'))),
        h('div', { id: 'respBox' })),
      h('div', { class: 'panel previewpanel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Letter'), h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: () => downloadDocx() }, icon('download'), 'Word'),
          h('button', { class: 'btn', onclick: () => downloadHtml() }, icon('download'), 'HTML'))),
        h('div', { class: 'preview', id: 'preview' })));
  }
  function renderResponse() {
    const box = $('#respBox');
    if (!box || !S.cur) return;
    const req = S.cur.req;
    req.response = req.response || {};
    if (req.results && !Object.keys(req.response).length) refillResponse(false);
    const r = req.response;
    const edited = new Set(req.responseEdited || []);
    const groups = respGroups(req.results);
    const fld = (obj, k, label, kind, onEdit) => {
      const id = 'r_' + k;
      const on = (e) => { obj[k] = e.target.value; onEdit && onEdit(k); markDirty(); schedulePreview(); };
      const rows = Math.min(8, Math.max(2, Math.ceil(String(obj[k] || '').length / 110) + 1));
      return h('div', { class: 'field' + (kind === 'text' ? ' wide' : '') }, h('label', { for: id }, label),
        kind === 'text' ? h('textarea', { id, rows, oninput: on }, obj[k] || '') : h('input', { id, value: obj[k] || '', oninput: on }));
    };
    const markEdited = (k) => { edited.add(k); req.responseEdited = [...edited]; req.responsePolished = (req.responsePolished || []).filter(x => x !== k); };
    r.sewer = r.sewer || {};
    const sewerOn = sewerWanted(req);
    const labelOf = (k) => (groups.flatMap(g => g[1]).find(f => f[0] === k) || [k, k])[1];
    fill(box,
      !req.results ? h('div', { class: 'notice' }, 'Run the analysis to fill in the response, or type it yourself.') : null,
      req.results && req.responseKept && req.responseKept.length ? h('div', { class: 'notice warn' }, `Your own wording was kept after the latest analysis for: ${req.responseKept.map(labelOf).join(', ')}. Check that it still matches the results, or use Suggested wording.`) : null,
      h('div', { class: 'formstack' }, ...groups.map(([title, list], i) => h('section', { class: 'fsec' }, h('h3', {}, `${i + 1}. ${title}`), h('div', { class: 'fgrid' }, ...list.map(([k, l, kind]) => fld(r, k, l, kind, markEdited)))))),
      h('details', { class: 'more', open: sewerOn },
        h('summary', {}, 'Sewer response'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'incSewer', checked: sewerOn, onchange: (e) => { req.includeSewer = e.target.checked; markDirty(); schedulePreview(); } }), h('span', {}, 'Add the sewer page to the letter')),
        req.sewerResults ? h('div', { class: 'row' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => { refillSewerResponse(req, true); req.sewerEdited = []; markDirty(); renderResponse(); } }, icon('undo'), 'Suggested sewer wording'),
          h('span', { class: 'small muted' }, `From the sewer analysis of ${new Date(req.sewerResults.runAt).toLocaleDateString('en-ZA')}${req.sewerResults.model ? ` on the ${req.sewerResults.model} model` : ''}.`)) : h('p', { class: 'small muted' }, 'Run the sewer analysis on the Capacity step to fill these in, or type them.'),
        h('div', { class: 'fgrid' }, ...SEWER_FIELDS.map(([k, l, kind]) => fld(r.sewer, k, l, kind, (key) => { req.sewerEdited = [...new Set([...(req.sewerEdited || []), key])]; })))),
      h('div', { class: 'panel-foot' }, h('button', { class: 'btn primary', onclick: async () => { if (S.cur.dirty) await doSave(true); S.reqTab = 'approve'; renderRequest(); } }, 'Next: approve and send')));
    schedulePreview();
  }
  let previewTimer = 0;
  function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, 250); }
  async function reportImages(forDocx) {
    const req = S.cur.req, res = req.results;
    const out = {};
    if (!res) return out;
    try {
      const m = ensureReqMap();
      const xy = devXY('sq');
      if (m && m.geo && xy) {
        updateReqMapMarkers();
        // the report map: drawing style, zones, without other applicants' request pins
        const saved = { markers: m.markers, mode: m.mode };
        m.markers = m.markers.filter(x => x.kind !== 'pt'); m.mode = 'zone';
        let cv;
        try { cv = m.snapshot(xy[0], xy[1], 420, 900, 540, 'drawing'); } finally { m.markers = saved.markers; m.mode = saved.mode; }
        out.map = await canvasDataUrl(cv);
        if (forDocx) out.mapPng = await canvasPng(cv);
      }
      // the sewer figure: the downstream network coloured by capacity use, in the drawing style
      const sm = S.maps.sewer, sr = req.sewerResults;
      if (sewerWanted(req) && sm && sm.geo && sr && sr.path && sr.path.length && req.location) {
        const e = S.sewerEngines[sr.modelId];
        if (e && e.geo === sm.geo) {
          const [sx, sy] = Geo.toTM(req.location.lat, req.location.lon, e.doc.cm || townCm());
          // frame the first kilometres of the path around the site
          let x0 = sx, x1 = sx, y0 = sy, y1 = sy, run = 0;
          for (const r of sr.path) { const g = e.geo, b = g.to[r.k]; if (b === undefined) continue; x0 = Math.min(x0, g.x[b]); x1 = Math.max(x1, g.x[b]); y0 = Math.min(y0, g.y[b]); y1 = Math.max(y1, g.y[b]); run += r.len || 0; if (run > 2500) break; }
          const half = Math.max(300, Math.min(2500, Math.max(x1 - x0, (y1 - y0) * 900 / 540) / 2 * 1.15));
          const cvs = sm.snapshot((x0 + x1) / 2, (y0 + y1) / 2, half, 900, 540, 'drawing');
          out.sewer = await canvasDataUrl(cvs);
          if (forDocx) out.sewerPng = await canvasPng(cvs);
        }
      }
      const cv2 = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(1000, 400) : Object.assign(document.createElement('canvas'), { width: 1000, height: 400 });
      const ctx = cv2.getContext('2d');
      Report.drawChart(ctx, 1000, 400, chartSeries(res, false), chartOpts(res, false));
      out.chart = await canvasDataUrl(cv2);
      if (forDocx) out.chartPng = await canvasPng(cv2);
    } catch (e) { /* images are optional */ }
    return out;
  }
  function letterBlocks(imgs) {
    const req = S.cur.req;
    const res = req.results ? Object.assign({}, req.results) : null;
    if (res) res.images = { map: !!imgs.map, chart: !!imgs.chart };
    return Report.blocks(req, req.response || {}, res, S.settings, { sewer: sewerWanted(req), sewerImage: !!imgs.sewer });
  }
  async function renderPreview() {
    const box = $('#preview');
    if (!box || !S.cur) return;
    const imgs = await reportImages(false);
    box.innerHTML = `<style>${Report.CSS}</style>` + Report.toHTML(letterBlocks(imgs), imgs);
  }
  function fileBase(req = S.cur.req) { return `Water response ${String(req.requestNo || 'request').replace(/[\\/:*?"<>|]+/g, '-')}`; }
  async function offerDownload(filename, data) {
    const dl = S.caps.downloads;
    if (!dl) { toast('Downloads are not available in this view'); return; }
    try { const r = await dl.save({ filename, data }); if (r.status === 'saved') toast('Saved ' + filename); }
    catch (e) { if (e.code !== 'declined') toast('Download failed: ' + (e.code || e.message)); }
  }
  async function downloadDocx() {
    const req = S.cur.req;
    const imgs = await reportImages(true);
    const bytes = Report.toDocx(letterBlocks(imgs), imgs, { footer: `Request No (Admin): ${req.requestNo || ''}`, title: fileBase() });
    await offerDownload(fileBase() + '.docx', new Blob([bytes]));
  }
  async function downloadHtml() {
    const imgs = await reportImages(false);
    await offerDownload(fileBase() + '.html', Report.htmlDocument(letterBlocks(imgs), imgs, fileBase()));
  }

  // ================================================================ approve and send
  function emailParts(req) {
    const st = S.settings;
    const res = req.results;
    const v = res ? verdictText(res) : null;
    const outcome = v ? (v.cls === 'ok' ? 'Outcome: there is capacity for the development.' : v.cls === 'bad' ? `Outcome: ${v.text.toLowerCase()}. Please see the conclusions and recommendations in the letter.` : `Outcome: ${v.text.charAt(0).toLowerCase() + v.text.slice(1)}.`) : '';
    const vars = { requestNo: req.requestNo || '', development: req.devName || 'the development', erf: req.erf || '', address: req.address || '', contact: req.developerContact || req.developer || 'Sir or Madam',
      outcome, signatory: st.signatory || '', signatoryTitle: st.signatoryTitle || '', organisation: st.orgName || '', town: req.town || S.town };
    const fillIn = (t) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).replace(/\(\)\s*/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return { to: (req.developerEmail || '').trim(), cc: (req.applicantEmail || '').trim(), subject: fillIn(req.emailSubject || st.emailSubject || DEFAULT_EMAIL_SUBJECT), body: fillIn(req.emailBody || st.emailBody || DEFAULT_EMAIL_BODY) };
  }
  function approveTab() {
    const req = S.cur.req;
    const k = stageOf(req);
    const res = req.results;
    const editor = canApprove();
    const check = (ok, text, fix) => h('li', { class: ok ? 'ok' : 'todo' }, h('span', { class: 'tick' }, ok ? icon('check') : ''), h('span', {}, text), !ok && fix ? h('button', { class: 'btn quiet', onclick: fix }, 'Fix') : null);
    const goto = (tab, focus) => () => { S.reqTab = tab; renderRequest(); if (focus) setTimeout(() => { const i = $('#' + focus); if (i) i.focus(); }, 60); };
    const respOk = !!(req.response && req.response.storageConclusion && req.response.pressureConclusion);
    const list = h('ul', { class: 'checklist' },
      check(!!res, res ? `Analysed on ${dateZA(res.runAt)}` : 'Run the analysis', goto('capacity')),
      check(respOk, respOk ? 'Response filled in' : 'Fill in the response conclusions', goto('response')),
      check(isEmail(req.developerEmail), isEmail(req.developerEmail) ? `Developer email: ${req.developerEmail}` : 'Add the developer\'s email address', goto('request', 'f_developerEmail')),
      check(!!S.settings.signatory, S.settings.signatory ? `Signed by ${S.settings.signatory}` : 'Set the signatory in Settings', () => show('settings')));
    const approval = k === 'received' || k === 'analysed'
      ? h('div', { class: 'approvebox' },
        h('p', {}, editor ? 'Approving fixes the response as final. It then waits here to be sent to the developer.' : 'An editor of this workbench approves the response.'),
        h('button', { class: 'btn primary', disabled: editor && res ? null : true, onclick: () => approveRequest() }, icon('check'), 'Approve response'))
      : h('div', { class: 'approvebox done' },
        h('p', {}, h('b', {}, 'Approved'), req.approval ? ` on ${dateZA(req.approval.at)}${req.approval.name ? ` by ${req.approval.name}` : ''}.` : '.'),
        k === 'approved' && editor ? h('button', { class: 'btn', onclick: () => withdrawApproval() }, icon('undo'), 'Withdraw approval') : null);
    const ep = emailParts(req);
    const toId = 'em_to', subId = 'em_sub', bodyId = 'em_body';
    const save = () => { markDirty(); };
    const mail = k === 'approved' || k === 'sent' ? h('div', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, k === 'sent' ? 'Sent to the developer' : 'Send to the developer'), k === 'sent' && req.sent ? h('span', { class: 'muted small' }, `on ${dateZA(req.sent.at)}${req.sent.to ? ` to ${req.sent.to}` : ''}`) : null),
      h('p', { class: 'muted small' }, 'Copy the email into your email program and attach the Word letter. Then mark the response as sent.'),
      h('div', { class: 'formstack' },
        h('div', { class: 'field' }, h('label', { for: toId }, 'To'), h('div', { class: 'row nowrap' }, h('input', { id: toId, type: 'email', value: ep.to, oninput: (e) => { req.developerEmail = e.target.value.trim(); save(); } }), h('button', { class: 'btn', type: 'button', onclick: () => copyText($('#' + toId).value, 'Address', $('#' + toId)) }, icon('copy'), 'Copy'))),
        ep.cc ? h('div', { class: 'field' }, h('label', { for: 'em_cc' }, 'Copy to (the developer\'s engineer)'), h('div', { class: 'row nowrap' }, h('input', { id: 'em_cc', value: ep.cc, readonly: true }), h('button', { class: 'btn', type: 'button', onclick: () => copyText(ep.cc, 'Address', $('#em_cc')) }, icon('copy'), 'Copy'))) : null,
        h('div', { class: 'field' }, h('label', { for: subId }, 'Subject'), h('div', { class: 'row nowrap' }, h('input', { id: subId, value: ep.subject, oninput: (e) => { req.emailSubject = e.target.value; save(); } }), h('button', { class: 'btn', type: 'button', onclick: () => copyText($('#' + subId).value, 'Subject', $('#' + subId)) }, icon('copy'), 'Copy'))),
        h('div', { class: 'field' }, h('label', { for: bodyId }, 'Message'), h('textarea', { id: bodyId, rows: 12, oninput: (e) => { req.emailBody = e.target.value; save(); } }, ep.body),
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => copyText($('#' + bodyId).value, 'Message', $('#' + bodyId)) }, icon('copy'), 'Copy message'))),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: () => downloadDocx() }, icon('download'), 'Download the Word letter'),
          isEmail(ep.to) ? h('a', { class: 'btn quiet', href: `mailto:${encodeURIComponent(ep.to)}?subject=${encodeURIComponent($('#' + subId) ? $('#' + subId).value : ep.subject)}&body=${encodeURIComponent(ep.body)}${ep.cc ? '&cc=' + encodeURIComponent(ep.cc) : ''}`, title: 'Opens your email program where this page allows it' }, icon('mail'), 'Open in your email program') : null),
        k === 'approved'
          ? h('div', { class: 'row' }, h('button', { class: 'btn primary', disabled: editor ? null : true, onclick: () => markSent() }, icon('send'), 'Mark as sent'))
          : h('div', { class: 'row' }, h('button', { class: 'btn', disabled: editor ? null : true, onclick: () => unmarkSent() }, icon('undo'), 'Mark as not sent')))) : null;
    const log = (req.log || []).length ? h('details', { class: 'more' }, h('summary', {}, 'History'), h('ul', { class: 'plainlist small' }, ...req.log.slice().reverse().map(x => h('li', {}, `${dateZA(x.at)}: ${x.action}${x.to ? ` to ${x.to}` : ''}`)))) : null;
    return h('div', { class: 'stack' }, h('div', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Approve and send')), list, approval, log), mail);
  }
  async function approveRequest() {
    const req = S.cur.req;
    if (!req.results) { toast('Run the analysis first'); return; }
    req.status = 'Approved';
    req.approval = { at: new Date().toISOString(), by: S.me.id || '', name: S.settings.signatory || '' };
    req.response = req.response || {};
    req.response.reportStatus = 'Finalised';
    if (!req.response.issueDate) req.response.issueDate = new Date().toLocaleDateString('en-ZA');
    logEvent(req, 'approved');
    markDirty();
    if (await doSave(true)) toast('Approved. Send it to the developer next.');
    renderRequest();
  }
  async function withdrawApproval() {
    const req = S.cur.req;
    req.status = 'Analysed'; delete req.approval;
    logEvent(req, 'approval withdrawn');
    markDirty();
    if (await doSave(true)) toast('Approval withdrawn');
    renderRequest();
  }
  async function markSent() {
    const req = S.cur.req;
    const to = ($('#em_to') && $('#em_to').value.trim()) || req.developerEmail || '';
    req.status = 'Sent';
    req.sent = { at: new Date().toISOString(), to, by: S.me.id || '' };
    logEvent(req, 'sent', { to });
    markDirty();
    if (await doSave(true)) toast('Marked as sent');
    renderRequest();
  }
  async function unmarkSent() {
    const req = S.cur.req;
    req.status = 'Approved'; delete req.sent;
    logEvent(req, 'marked as not sent');
    markDirty();
    if (await doSave(true)) toast('Marked as not sent');
    renderRequest();
  }

  // ================================================================ reading request forms and drafting wording
  function pickPdf() {
    return new Promise((resolve) => {
      const inp = $('#filePDF'); inp.value = '';
      inp.onchange = () => resolve(inp.files[0] || null);
      inp.click();
    });
  }
  async function pdfToImages(file, maxPages) {
    const doc = await Library.openPdf(new Uint8Array(await file.arrayBuffer()));
    const n = Math.min(doc.numPages, maxPages || 4);
    const out = [];
    for (let k = 1; k <= n; k++) {
      const page = await doc.getPage(k);
      const vp = page.getViewport({ scale: 1.6 });
      const cv = document.createElement('canvas'); cv.width = vp.width; cv.height = vp.height;
      await page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
      out.push(await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.86)));
    }
    return out;
  }
  const INTAKE_PROMPT = `These images are the pages of a municipal "Water and Sewer Infrastructure Capacity Analysis Request" form (South Africa).
Read the filled-in values exactly as written and reply with ONLY one JSON object with these keys (use "" when a value is blank or illegible, keep units out of numeric fields):
{"requestNo":"","applicant":"","applicantEmail":"","developer":"","developerContact":"","developerEmail":"","developerPhone":"","devName":"","date":"","address":"","erf":"","zoningCurrent":"","devType":"","zoningFuture":"","constructionStart":"","connectionDate":"","unitsExisting":"","unitsFuture":"","gla":"","description":"","sdf":"Yes|No","urbanEdge":"Yes|No","maxFloorArea":"","standSize":"","bathroomsExisting":"","toiletsExisting":"","bathroomsFuture":"","toiletsFuture":"","roofArea":"",
"water":{"aaddPerUnit":"","aaddUnit":"e.g. ℓ/bed/day","unitType":"","units":"","aaddKld":"","peakFactor":"","peakLps":"","fireRiskCurrent":"","fireRiskProposed":"","fireFlow":"","onsiteStorage":"Yes|No","storageVolume":""},
"sewer":{"adwfPerUnit":"","adwfUnit":"","unitType":"","units":"","adwfKld":"","peakFactor":"","pdwfLps":""},
"requestedBy":"","onBehalfOf":"","signedDate":"","locationHint":"street, suburb and town as written"}
"applicant" is the developer's civil engineer; take email addresses and phone numbers only where they are written on the form.`;
  async function readRequestPdf() {
    const sample = S.caps.sample;
    if (!sample) { toast('Reading request forms is not available in this view'); return null; }
    const file = await pickPdf();
    if (!file) return null;
    toast('Reading the PDF…', 60000);
    try {
      const limits = await sample.limits().catch(() => null);
      if (!limits || !limits.images) { toast('Reading scanned forms is not available in this view'); return null; }
      const imgs = (await pdfToImages(file, Math.min(4, limits.images.maxCount || 4)));
      toast('Reading the request form… this can take up to a minute', 90000);
      const data = await sample.json(INTAKE_PROMPT, { images: imgs, modelTier: 'default' });
      toast('Form filled in from the PDF. Please check the values.', 5000);
      return data && typeof data === 'object' ? { data, file } : null;
    } catch (e) {
      const code = e && e.code;
      toast(code === 'not_granted' ? 'Reading the form was not allowed' : 'Could not read the PDF: ' + (code || e.message), 6000);
      return null;
    }
  }
  /** copy only the form fields from the reading of the PDF (the PDF is untrusted input) */
  function mergeIntake(req, d) {
    const allowed = new Set([...FIELDS.application, ...FIELDS.contacts, ...FIELDS.specifics, ...FIELDS.water, ...FIELDS.sewer, ...FIELDS.sign].map(f => f[0]));
    const val = (v) => (v === null || v === undefined || typeof v === 'object') ? '' : String(v).trim().slice(0, 2000);
    for (const key of allowed) {
      let v = val(key.includes('.') ? getPath(d, key) : d[key]);
      if (/Email$/.test(key) && v && !isEmail(v)) v = '';
      if (v) setPath(req, key, v);
    }
    const hint = val(d.locationHint);
    if (hint) req.locationHint = hint;
  }
  async function attachPdf(req, file) {
    req.pdf = { name: file.name, size: file.size };
    if (!canStore() || file.size > 19e6) return;
    try { const up = await S.caps.assets.upload(file, { type: 'application/pdf' }); req.pdf.assetId = up.id; markDirty(); }
    catch (e) { toast('The request PDF was read but not stored: ' + (e.code || e.message), 6000); }
  }
  async function importPdfNew() {
    const r = await readRequestPdf();
    if (!r) return;
    const req = blankRequest(); mergeIntake(req, r.data);
    S.cur = { id: uid(), req, dirty: true, isNew: true };
    S.reqTab = 'request';
    show('request');
    await attachPdf(req, r.file);
    if (S.cur && S.cur.req === req) { if (!req.location) await findErfForRequest(false); renderRequest(); }
  }
  async function importPdfInto() {
    const r = await readRequestPdf();
    if (!r) return;
    const req = S.cur.req;
    mergeIntake(req, r.data); markDirty();
    await attachPdf(req, r.file);
    if (!req.location) await findErfForRequest(false);
    renderRequest();
  }
  async function polishWording() {
    const sample = S.caps.sample;
    const req = S.cur.req;
    if (!sample || !req.results) { toast(req.results ? 'Improving wording is not available in this view' : 'Run the analysis first'); return; }
    const btn = $('#polishBtn'); if (btn) { btn.disabled = true; btn.lastChild.textContent = 'Improving…'; }
    const r = req.response || {}, res = req.results;
    const hz = resultHorizons(res).map(([k, x]) => ({ horizon: hLabel(k), supplyZone: x.supply, backupStorageHours: x.storage ? Math.round(x.storage.hours) : null, storageSufficient: x.storage ? x.storage.ok : null, minPressureM: Number.isFinite(x.pressure.min) ? Math.round(x.pressure.min) : null, staticPressureM: Number.isFinite(x.pressure.static) ? Math.round(x.pressure.static) : null }));
    const facts = {
      development: { requestNo: req.requestNo, name: req.devName, erf: req.erf, address: req.address, description: req.description, aaddKld: res.devKld, fireCategory: res.fire && res.fire.category },
      horizons: hz, fire: res.fire && { q: res.fire.q, residual: res.fire.residual, pmin: res.fire.pmin, ok: res.fire.ok, available: res.fire.available },
      criteria: { minPressure: S.settings.minPressure, recStatic: S.settings.recStatic, maxStatic: S.settings.maxStatic }, notes: res.checks,
      planning: res.planText || [],
      masterplanItems: [...(res.mpItems || []), ...(res.mpZone || [])].slice(0, 10).map(m => ({ item: m.item, description: m.descr, cost: m.cost })),
      siteContext: (res.site || []).slice(0, 6),
      documentExcerpts: (res.refs || []).slice(0, 6).map(x => ({ source: [x.doc, x.heading, x.page ? 'p. ' + x.page : ''].filter(Boolean).join(', '), text: x.text.slice(0, 600) })),
      current: { additionalInfo: r.additionalInfo, planningContext: r.planningContext, storageConclusion: r.storageConclusion, pressureConclusion: r.pressureConclusion, fireConclusion: r.fireConclusion, recDeveloper: r.recDeveloper, recMMM: r.recMMM }
    };
    const prompt = `You are helping a municipal water engineer in South Africa write the conclusions of a water infrastructure capacity analysis response for a development application. Use formal, concise municipal engineering language (South African English, "ℓ/s", "kℓ/day", "m"). Do not invent facts or numbers; use only the facts below. The horizons are the status quo, the backlog (today's demand with the masterplan's backlog works in place) and the masterplan's short-, medium- and long-term networks: say when a shortfall is resolved by planned infrastructure in a later horizon. The planning facts place the site in the spatial development framework and the masterplan's backlog, short-, medium- and long-term schedule: use them in the planning context. The document excerpts are from the municipality's masterplans and reports: use them only where they bear on this development (e.g. planned reservoirs or pipelines, zone changes), naming the masterplan. Keep each conclusion to 1-3 sentences, in the style "Based on the outcome of the theoretical hydraulic model, ...". Recommendations may be empty strings when nothing is required.
Facts (JSON):
${JSON.stringify(facts).slice(0, 14000)}
Reply with only a JSON object: {"additionalInfo":"","planningContext":"","storageConclusion":"","pressureConclusion":"","fireConclusion":"","recDeveloper":"","recMMM":""}`;
    try {
      const out = await sample.json(prompt, { modelTier: 'default' });
      const edited = new Set(req.responseEdited || []);
      const polished = new Set(req.responsePolished || []);
      for (const k of ['additionalInfo', 'planningContext', 'storageConclusion', 'pressureConclusion', 'fireConclusion', 'recDeveloper', 'recMMM']) if (typeof out[k] === 'string') { r[k] = out[k]; edited.add(k); polished.add(k); }
      req.responseEdited = [...edited];
      req.responsePolished = [...polished];
      markDirty(); renderResponse(); toast('Wording updated. Review it before approving.');
    } catch (e) { toast(e.code === 'not_granted' ? 'Improving wording was not allowed' : 'The wording could not be improved: ' + (e.code || e.message)); }
    finally { const b = $('#polishBtn'); if (b) { b.disabled = false; b.lastChild.textContent = 'Improve wording'; } }
  }

  // ================================================================ quick check: an answer from the models before there is a request
  /** demand area factors for a land-use estimate: the settings, or the masterplan's table */
  const dafList = () => (S.settings.daf && S.settings.daf.length ? S.settings.daf : ((S.planCache && S.planCache.plan && S.planCache.plan.daf) || []));
  /** a stand-in request for the connection helpers */
  const quickReq = () => ({ location: S.quick.location, analysis: { nodes: {}, ground: '' } });
  /** the quick check's demand (kℓ/day): typed in, or land use × area × net area × demand area factor */
  function quickDemand() {
    const q = S.quick;
    if (q.mode !== 'area') { const v = num(q.kld); return { kld: Number.isFinite(v) && v > 0 ? v : NaN, text: '', landUse: '' }; }
    const dafs = dafList();
    const d = dafs[q.landUse] || dafs[0];
    const ha = num(q.areaHa);
    const f = Number.isFinite(num(S.settings.netAreaFactor)) ? num(S.settings.netAreaFactor) : 0.8;
    const kld = d && Number.isFinite(ha) && ha > 0 ? d.kld * ha * f : NaN;
    return { kld, landUse: d ? d.landUse : '', areaHa: ha, text: d && Number.isFinite(kld) ? `${fmt(ha, 2)} ha × ${fmt0(f * 100)}% net area × ${fmt(d.kld, 1)} kℓ/ha/day` : '' };
  }
  let quickTimer = 0;
  function scheduleQuick() { clearTimeout(quickTimer); quickTimer = setTimeout(() => { updateQuickDemandInfo(); renderQuickAnswer(); }, 180); }

  function renderQuick() {
    const v = $('#view-quick');
    if (!v) return;
    if (!$('#quickAnswer', v) || v.dataset.town !== S.town) {
      v.dataset.town = S.town;
      fill(v,
        h('div', { class: 'pagehead' }, h('div', { class: 'ph-text' }, h('h1', {}, 'Quick check'),
          h('p', { class: 'ph-sub' }, `Is there water and sewer capacity for a development in ${S.town}? Set the site and the demand: the answer comes from the models straight away.`))),
        h('div', { class: 'workspace' },
          h('div', { class: 'col' },
            h('div', { class: 'panel' }, h('div', { class: 'formstack', id: 'quickForm' })),
            h('div', { class: 'panel', id: 'quickAnswer', 'aria-live': 'polite' })),
          h('aside', { class: 'mapdock', 'aria-label': 'Site map' }, quickMapEl())));
    }
    renderQuickForm();
    initQuickMap();
    renderQuickAnswer();
  }
  function renderQuickForm() {
    const box = $('#quickForm');
    if (!box) return;
    const q = S.quick;
    const dafs = dafList();
    if (q.landUse >= dafs.length) q.landUse = 0;
    const site = h('section', { class: 'fsec' }, h('h2', {}, 'Site'),
      h('div', { class: 'field' }, h('label', { for: 'qSite' }, 'Erf number or coordinates'),
        h('div', { class: 'row nowrap' },
          h('input', { id: 'qSite', class: 'grow', value: q.siteText || '', placeholder: 'e.g. 12345 or -29.1166, 26.2150', autocomplete: 'off',
            oninput: (e) => { q.siteText = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') findQuickSite(); } }),
          h('button', { class: 'btn', type: 'button', onclick: () => findQuickSite() }, icon('search'), 'Find'))),
      h('p', { class: 'hint', id: 'qSiteInfo' }),
      h('div', { class: 'chooser', id: 'qChooser' }));
    const demand = h('section', { class: 'fsec' }, h('h2', {}, 'Demand'),
      segmented([['kld', 'Daily demand'], ['area', 'Land use and area']], q.mode, (k) => { q.mode = k; renderQuickForm(); renderQuickAnswer(); }, 'Demand from'),
      q.mode !== 'area'
        ? h('div', { class: 'field' }, h('label', { for: 'qKld' }, 'Annual average daily demand (kℓ/day)'),
          h('input', { id: 'qKld', inputmode: 'decimal', value: q.kld || '', placeholder: 'e.g. 25', oninput: (e) => { q.kld = e.target.value; scheduleQuick(); } }))
        : dafs.length ? h('div', { class: 'fgrid' },
          h('div', { class: 'field' }, h('label', { for: 'qUse' }, 'Land use'),
            h('select', { id: 'qUse', onchange: (e) => { q.landUse = Number(e.target.value); scheduleQuick(); } }, ...dafs.map((d, i) => h('option', { value: i, selected: i === q.landUse }, `${d.landUse} (${fmt(d.kld, 1)} kℓ/ha/day)`)))),
          h('div', { class: 'field' }, h('label', { for: 'qHa' }, 'Gross area (ha)'),
            h('input', { id: 'qHa', inputmode: 'decimal', value: q.areaHa || '', placeholder: 'e.g. 4.5', oninput: (e) => { q.areaHa = e.target.value; scheduleQuick(); } })))
          : h('p', { class: 'muted small' }, 'Add demand area factors in Settings to estimate the demand from the land use.'),
      h('p', { class: 'hint', id: 'qDemandInfo' }));
    fill(box, site, demand);
    updateQuickSiteInfo(); updateQuickDemandInfo();
  }
  function updateQuickSiteInfo() {
    const el = $('#qSiteInfo');
    if (!el) return;
    const q = S.quick, L = q.location;
    if (!L) { el.textContent = 'Or click the map to set the site.'; return; }
    const c = connectionFor('sq', quickReq());
    el.textContent = [`${Number(L.lat).toFixed(5)}, ${Number(L.lon).toFixed(5)}`, q.parcel ? q.parcel.label : '', c && !c.error ? `nearest node ${c.id}, ${fmt0(c.dist)} m away` : ''].filter(Boolean).join('; ');
  }
  function updateQuickDemandInfo() {
    const el = $('#qDemandInfo');
    if (!el) return;
    const d = quickDemand();
    el.textContent = !Number.isFinite(d.kld) ? 'Without a demand, the answer shows the supply zone and today\'s pressures.'
      : `${fmt(d.kld, 1)} kℓ/day, ${fmt(d.kld / 86.4, 2)} ℓ/s average${d.text ? ` (${d.text})` : ''}.`;
  }
  /** the site from the text box: coordinates, or an erf number on the erven layer */
  async function findQuickSite() {
    const q = S.quick;
    const t = String((($('#qSite') || {}).value) || q.siteText || '').trim();
    q.siteText = t;
    const ch = $('#qChooser'); if (ch) fill(ch);
    if (!t) { toast('Enter an erf number or coordinates, or click the map'); return; }
    const ll = Geo.parseLatLon(t);
    if (ll && Number.isFinite(ll[0]) && Number.isFinite(ll[1]) && Math.abs(ll[0]) <= 90 && Math.abs(ll[1]) <= 180 && Math.abs(ll[0]) > 1) { setQuickSite({ lat: ll[0], lon: ll[1] }, null); return; }
    if (!Library.erfNumber(t)) { toast('Enter an erf number or coordinates like -29.11658, 26.17505'); return; }
    if (!keyLayers().length) { toast('Add the erven (cadastral) shapefile in the library to find erven by number'); return; }
    const found = await findErf(t, t);
    if (!found.length) { toast(`Erf ${Library.erfNumber(t)} was not found on the erven layer`); return; }
    const pick = (x) => { const s = parcelSite(x.l, x.d, x.m); setQuickSite(s.location, s.parcel); };
    const strong = found.filter(x => x.m.subHit && x.m.exact);
    if (found.length === 1 || strong.length === 1) { pick(strong[0] || found[0]); return; }
    const divided = found.every(x => !x.m.exact);
    const MAX = 12;
    if (ch) fill(ch, h('p', { class: 'small muted' }, divided ? `This erf is subdivided into ${found.length} portions. Choose one, or type the portion ("Portion 3 of Erf ${Library.erfNumber(t)}"):`
      : `${found.length} erven carry this number. Choose one, or add the suburb after the number${found.length > MAX ? ` (the first ${MAX} are listed)` : ''}:`),
      ...found.slice(0, MAX).map(x => h('button', { class: 'btn', type: 'button', onclick: () => { pick(x); fill(ch); } }, parcelLabel(x.l, x.d, x.m))));
  }
  function setQuickSite(loc, parcel, fromMap) {
    const q = S.quick;
    q.location = loc; q.parcel = parcel || null; q.ctx = null;
    updateQuickSiteInfo();
    updateQuickMarkers(!fromMap);
    renderQuickAnswer();
  }

  // ---- the answer
  /** a horizon's answer at the site from its baseline run: supply zone, pressures, and backup storage with the development */
  function quickHorizon(k, devLps) {
    const e = S.engines[k];
    if (!e || !e.geo) return { k, pending: e && e.state === 'error' ? `${e.text}` : e ? 'Loading the model…' : 'Not loaded yet', canLoad: !e };
    const c = connectionFor(k, quickReq());
    if (!c || c.error) return { k, pending: c ? c.error : 'No node near the site' };
    const g = e.geo, b = e.base, i = c.i;
    const x = { k, node: c.id, dist: c.dist, zone: c.zone, elev: c.elev, pressure: {} };
    if (e.staticHead) x.pressure.staticTWL = e.staticHead[i] - g.elev[i];
    if (!b) { x.pending = 'Simulating…'; return x; }
    x.pressure.min = b.pmin[i]; x.pressure.static = b.pmax[i]; x.pressure.tmin = b.tmin[i];
    const s = b.dom ? b.dom[i] : -1;
    if (s >= 0) {
      const tid = g.ids[s];
      const cx = complexOf(e.summary, tid);
      x.supply = cx ? cx.name : tankName(e.summary, tid);
      if (b.share && b.share[i] < 0.95) x.sources = [[x.supply, b.share[i]], ['other sources', 1 - b.share[i]]];
      if (cx) {
        const future = k !== 'sq';
        const zf = S.settings.storageDemand === 'trace' ? null : zoneFieldDemand(cx, e.summary, future);
        const traced = cx.tanks.reduce((a, t) => a + ((b.perSource || {})[t] || 0), 0);
        const useZone = zf && zf.lps > 0;
        x.storage = Report.storageCheck(cx, useZone ? zf.lps : traced, devLps || 0, S.settings, future);
        x.storage.basis = useZone ? `model zone ${zf.zones.join(', ')}` : 'water drawn from the reservoir (hydraulic trace)';
      }
    }
    return x;
  }
  const whenOf = (k) => k === 'sq' ? 'now' : `in the ${hLabel(k).toLowerCase()}`;
  function quickVerdict(rows, hasDemand) {
    const set = S.settings;
    const ready = rows.filter(r => !r.pending);
    if (!ready.length) return null;
    const bad = (r) => (r.storage && !r.storage.ok) || (Number.isFinite(r.pressure.min) && r.pressure.min < set.minPressure);
    const shortS = ready.filter(r => r.storage && !r.storage.ok), lowP = ready.filter(r => Number.isFinite(r.pressure.min) && r.pressure.min < set.minPressure);
    const highP = ready.filter(r => Number.isFinite(r.pressure.static) && r.pressure.static > set.maxStatic);
    const when = (list) => listJoin(list.map(r => whenOf(r.k)));
    const out = [];
    let cls = 'ok';
    if (!shortS.length && !lowP.length) out.push(hasDemand ? `Capacity is likely available ${when(ready)}.` : `The site has supply and pressure ${when(ready)}.`);
    else {
      cls = 'bad';
      if (shortS.length) out.push(`Backup storage is short ${when(shortS)}.`);
      if (lowP.length) out.push(`The lowest pressure is below ${set.minPressure} m ${when(lowP)}.`);
      const last = ready[ready.length - 1];
      if (ready.length > 1 && last.k !== 'sq' && !bad(last)) { out.push(`The ${hLabel(last.k).toLowerCase()} network meets the criteria.`); cls = 'warn'; }
    }
    if (highP.length) out.push(`Static pressure exceeds ${set.maxStatic} m ${when(highP)}: pressure reduction may be needed.`);
    return { cls, text: out.join(' ') };
  }
  let quickSeq = 0;
  async function renderQuickAnswer() {
    const box = $('#quickAnswer');
    if (!box) return;
    const q = S.quick;
    updateQuickSiteInfo();
    const hz = modelHorizons();
    if (!hz.length) { fill(box, h('div', { class: 'empty' }, h('p', {}, `There is no model for ${S.town} yet.`), h('p', { class: 'muted' }, 'Add the status quo model under Models.'), h('div', { class: 'row center' }, h('button', { class: 'btn', onclick: () => show('models') }, 'Models')))); return; }
    if (!q.location) { fill(box, h('div', { class: 'empty' }, h('p', {}, 'Set the site to see the answer.'), h('p', { class: 'muted' }, 'Type an erf number or coordinates, or click the map.'))); return; }
    const d = quickDemand();
    const devLps = Number.isFinite(d.kld) ? d.kld / 86.4 : 0;
    const rows = hz.map(k => quickHorizon(k, devLps));
    const res = { horizons: rows.map(r => r.k), h: Object.fromEntries(rows.map(r => [r.k, r])) };
    const v = quickVerdict(rows, devLps > 0);
    const loadBtn = (r) => r.canLoad ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { engineReady(r.k).then(() => renderQuickAnswer()).catch(err => toast(err.message)); renderQuickAnswer(); } }, 'Load') : null;
    for (const r of rows) if (r.pending) r.pendingEl = () => [h('div', { class: 'cs' }, r.pending), loadBtn(r)];
    const seq = ++quickSeq;
    fill(box,
      v ? h('div', { class: 'verdict ' + v.cls }, verdictIcon(v.cls), h('div', { class: 'grow' }, h('div', { class: 'vt' }, v.text),
        h('div', { class: 'small muted' }, devLps > 0 ? `${fmt(d.kld, 1)} kℓ/day at the nearest model node. Storage includes the development; pressures are the models' without it.` : 'Add the demand to include the development in the storage check.'))) : null,
      horizonBand(res, { compact: false }),
      h('div', { class: 'planbox', id: 'quickSewer' }, h('h3', {}, 'Sewer'), h('p', { class: 'muted small' }, 'Finding the treatment works catchment…')),
      h('div', { class: 'planbox', id: 'quickPlan' }, h('h3', {}, 'In the city\'s plans'), h('p', { class: 'muted small' }, 'Looking up the plans for this site…')),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => startRequestFromQuick() }, icon('plus'), 'Start a request from this'),
        h('button', { class: 'btn', type: 'button', onclick: () => { const xy = devXY('sq', quickReq()); S.netScen = 'sq'; show('network'); const m = S.maps.net; if (m && m.geo && xy) m.zoomTo(xy[0], xy[1], 700); } }, icon('map'), 'Show on the network map')),
      h('p', { class: 'small muted' }, 'A request runs the full analysis: the development\'s demand over the simulated day on each model, and the fire flow test.'));
    // the planning context (SDF, masterplan horizon, urban edge) is looked up from the library
    const key = `${q.location.lat.toFixed(6)},${q.location.lon.toFixed(6)}|${rows.map(r => r.supply || '').join('/')}`;
    if (!q.ctx || q.ctx.key !== key) {
      try { q.ctx = { key, ctx: await planContext(q.location, { zones: rows.map(r => r.supply).filter(Boolean), parcel: q.parcel || null }) }; } catch (e) { q.ctx = { key, ctx: null }; }
    }
    if (seq !== quickSeq) return;
    // the sewer: the treatment works catchment (boundary, model network or suburb) and the works' capacity in the masterplan
    try {
      const sb = $('#quickSewer');
      if (sb) {
        let c = await catchmentAt(q.location);
        if (!c) { const near = sewerModelsAt(q.location.lat, q.location.lon)[0]; if (near && near.d <= 300) c = catchmentOfModel(near.m); }
        if (!c && q.parcel && q.parcel.suburb) c = catchmentBySuburb(q.parcel.suburb);
        if (seq !== quickSeq) return;
        const kld = Number.isFinite(d.kld) ? d.kld * 0.8 : 0; // sewage at about 80 % of the water demand, as the masterplans take it
        const wc = c ? wwtwCheck(c, kld) : null;
        const lines = [];
        if (!c) lines.push(townCatchments().length ? 'The site is not in a known treatment works catchment: no municipal sewer may be near.' : `There are no sewer masterplan figures for ${S.town} yet.`);
        else if (wc && wc.sq) lines.push(`${c.wwtw} receives ${fmt(wc.sq.total, 1)} of the ${fmt(wc.sq.design, 1)} Mℓ/day it is designed for (${Math.round(wc.sq.used * 100)} %)${kld > 0 ? ', with this development' : ''}: ${wc.sq.ok ? 'sufficient' : 'over its design capacity'}.`);
        else lines.push(`${c.wwtw}: the masterplan holds no capacity figures for this works.`);
        if (c && wc && wc.future) lines.push(`Future: ${fmt(wc.future.demand, 1)} Mℓ/day against ${fmt(wc.future.capacity, 1)} Mℓ/day${wc.future.upgrades ? ' after the planned upgrade' : ''}.`);
        if (c) lines.push('The sewer pipes from the site to the works are checked when a request is analysed.');
        fill(sb, h('div', { class: 'panel-head' }, h('h3', {}, 'Sewer'), wc && wc.sq ? h('span', { class: 'okpill ' + (wc.sq.ok ? 'ok' : 'bad') }, wc.sq.ok ? 'Works sufficient' : 'Works over capacity') : null),
          h('ul', { class: 'plainlist' }, ...lines.map(t => h('li', {}, t))));
      }
    } catch (e) { /* the sewer line is a convenience */ }
    const pb = $('#quickPlan');
    if (!pb) return;
    const sentences = planSentences(q.ctx.ctx, d.kld);
    fill(pb, h('div', { class: 'panel-head' }, h('h3', {}, 'In the city\'s plans'), q.ctx.ctx && q.ctx.ctx.area ? horizonTag(q.ctx.ctx.area.horizon) : null),
      sentences.length ? h('ul', { class: 'plainlist' }, ...sentences.map(s => h('li', {}, s)))
        : h('p', { class: 'muted small' }, townLayers().some(l => ['sdf', 'urban-edge', 'phda', 'integration'].includes(layerRole(l))) ? 'The site is not in an SDF development area or priority area in the library.' : 'Add the SDF shapefiles in the library to see the site\'s place in the plans.'));
  }
  function startRequestFromQuick() {
    const q = S.quick, d = quickDemand();
    const water = Object.assign(blankRequest().water, Number.isFinite(d.kld) ? { aaddKld: String(round2(d.kld)) } : {});
    const pre = { location: q.location, water };
    if (q.parcel) { pre.parcel = q.parcel; if (q.parcel.erf) pre.erf = q.parcel.erf; else { const m = /(\d{2,})/.exec(q.siteText || ''); if (m) pre.erf = 'Erf ' + m[1]; } if (q.parcel.suburb) pre.address = q.parcel.suburb; }
    if (d.landUse) pre.description = `${d.landUse}, ${fmt(d.areaHa, 2)} ha`;
    newRequest(pre);
    toast('Request started from the quick check. Add the request number and the developer\'s details.', 5000);
  }

  // ---- the quick check map: a click sets the site
  function quickMapEl() {
    if (S.quickMapEl) return S.quickMapEl;
    S.quickMapEl = h('div', { class: 'mapbox picking-soft', id: 'quickMapBox' },
      h('canvas', { id: 'quickMap', 'aria-label': 'Network map: click to set the site' }),
      h('div', { class: 'ovl' }, h('span', { class: 'mapbtn static' }, icon('pin'), 'Click the map to set the site')),
      h('div', { class: 'placeholder' }, 'The network appears here once the status quo model has loaded.'));
    return S.quickMapEl;
  }
  function initQuickMap() {
    const el = S.quickMapEl, e = S.engines.sq;
    if (el && (!e || !e.geo)) el.querySelector('.placeholder').hidden = false;
    if (!el || !e || !e.geo || !el.isConnected) return;
    el.querySelector('.placeholder').hidden = true;
    const cv = el.querySelector('canvas');
    let m = S.maps.quick;
    if (!m || m.c !== cv) {
      m = makeMap(cv, 'quick', 'sq');
      m.onClick = (p) => { const [lat, lon] = Geo.fromTM(p.x, p.y, cmOf('sq')); S.quick.siteText = ''; const i = $('#qSite'); if (i) i.value = ''; setQuickSite({ lat, lon }, null, true); };
    }
    if (m.resize) m.resize();
    const fresh = m.geo !== e.geo;
    bindMap(m, 'sq', e);
    if (m.mode !== 'zone') m.setMode('zone');
    m.setPickMode(true);
    updateQuickMarkers(fresh);
  }
  function updateQuickMarkers(zoom) {
    const m = S.maps.quick;
    if (!m || !m.geo) return;
    const q = S.quick, ms = [];
    const xy = q.location ? devXY('sq', quickReq()) : null;
    const c = q.location ? connectionFor('sq', quickReq()) : null;
    if (c && !c.error) ms.push({ kind: 'node', x: c.x, y: c.y, label: 'Node ' + c.id });
    if (xy) ms.push({ kind: 'dev', x: xy[0], y: xy[1], label: (q.parcel && q.parcel.label.split(',')[0]) || 'Site' });
    m.setMarkers(ms);
    m.setOutline(q.parcel && q.parcel.rings ? q.parcel.rings.map(r => Float64Array.from(r)) : null);
    if (zoom) { if (xy) m.zoomTo(xy[0], xy[1], 900); else m.fit(null, true); }
  }

  // ================================================================ plans: the masterplan's horizons and the spatial development framework
  const PLAN_COLS = ['sq', 'backlog', 'short', 'medium', 'long'];
  const natCmp = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
  async function renderPlans() {
    const v = $('#view-plans');
    if (!v) return;
    const seq = (v._seq = (v._seq || 0) + 1);
    if (!$('#plansBody', v) || v.dataset.town !== S.town) {
      v.dataset.town = S.town;
      fill(v,
        h('div', { class: 'pagehead' }, h('div', { class: 'ph-text' }, h('h1', {}, 'Plans'),
          h('p', { class: 'ph-sub', id: 'plansSub' }, `How ${S.town}'s demand grows: the current backlog and the short-, medium- and long-term development of the water masterplan, and the spatial development framework it was drawn from.`))),
        h('div', { class: 'panel', id: 'plansStrip' }),
        h('div', { id: 'plansBody' }));
    }
    const pc = await townPlan();
    if (seq !== v._seq || S.view !== 'plans') return;
    renderPlanStrip(pc.plan, pc.doc);
    await renderPlanBody();
  }
  /** approved requests in this workbench for the town */
  const approvedHere = () => townRequests().filter(r => ['approved', 'sent'].includes(stageOf(r)));
  function renderPlanStrip(plan, doc) {
    const box = $('#plansStrip');
    if (!box) return;
    const sqMl = modelDemand('sq');
    if (!plan) {
      fill(box, h('div', { class: 'panel-head' }, h('h2', {}, 'Demand by horizon')),
        h('div', { class: 'empty' }, h('p', {}, 'No masterplan schedule is available for this town yet.'),
          h('p', { class: 'muted' }, 'Add the water masterplan report in the library. Its development tables (items B, ST, MT and LT), approved requests and future reservoirs are read from it.'),
          h('div', { class: 'row center' }, h('button', { class: 'btn', onclick: () => show('library') }, 'Library'))));
      return;
    }
    const t = plan.totals;
    const add = { backlog: t.backlog / 1000, short: t.short / 1000, medium: t.medium / 1000, long: t.long / 1000 };
    const segs = [['sq', Number.isFinite(sqMl) ? sqMl : 0], ...['backlog', 'short', 'medium', 'long'].map(k => [k, add[k]])].filter(([, v]) => v > 0);
    const total = segs.reduce((a, [, v]) => a + v, 0) || 1;
    const label = (k) => k === 'backlog' ? 'Backlog' : hLabel(k);
    const bar = h('div', { class: 'hbar', role: 'img', 'aria-label': 'Demand by horizon: ' + segs.map(([k, v]) => `${label(k)} ${fmt(v, 1)} Mℓ/day`).join(', ') },
      ...segs.map(([k, v]) => h('div', { class: 'seg ' + k, style: Object.assign({ flexGrow: String(v) }, hStyle(k)), title: `${label(k)}: ${fmt(v, 1)} Mℓ/day` },
        h('span', { class: 'sl' }, v / total > 0.09 ? label(k) : ''), h('span', { class: 'sv' }, v / total > 0.06 ? fmt(v, v >= 10 ? 0 : 1) : ''))));
    const ends = h('div', { class: 'hbar-scale' }, h('span', {}, '0'), h('span', {}, `${fmt(total, 0)} Mℓ/day AADD when the long-term development is complete`));
    const areas = (k) => plan.developments.filter(d => d.horizon === k).length;
    const res = (k) => plan.reservoirs.filter(r => Planning.yearHorizon(r.year, plan) === k);
    const cell = (main, sub) => h('td', {}, h('div', { class: 'cv' }, main), sub ? h('div', { class: 'cs' }, sub) : null);
    const yearsOf = (k) => k === 'sq' ? (plan.baseYear ? `${plan.baseYear}` : '') : k === 'backlog' ? 'now' : plan.baseYear ? `to ${plan.baseYear + plan.years[k]}` : `${plan.years[k]} years`;
    const modelOf = (k) => { const m = activeModel(S.town, k); return m && m.derived ? `derived from the ${hAdj(m.derived.from || 'long')} model` : m || (S.engines[k] && S.engines[k].fileBytes) ? 'model loaded' : 'no model yet'; };
    const app = approvedHere(), appKld = app.reduce((a, r) => a + ((r.results && r.results.devKld) || calcWater(r).aaddUsed || 0), 0);
    const table = h('div', { class: 'tablewrap hbandwrap' }, h('table', { class: 'hband', style: { '--hn': String(PLAN_COLS.length) } },
      h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr-only' }, 'Measure')), ...PLAN_COLS.map(k => h('th', { scope: 'col', style: hStyle(k) }, h('span', { class: 'hname' }, label(k)), h('div', { class: 'cs' }, yearsOf(k)))))),
      h('tbody', {},
        h('tr', {}, h('th', { scope: 'row' }, 'Demand'), ...PLAN_COLS.map(k => k === 'sq' ? cell(Number.isFinite(sqMl) ? `${fmt(sqMl, 1)} Mℓ/day` : '–', 'status quo model') : cell(`+${fmt(add[k], 1)} Mℓ/day`, `${fmtN(t[k])} kℓ/day`))),
        h('tr', {}, h('th', { scope: 'row' }, 'Development areas'), ...PLAN_COLS.map(k => k === 'sq' ? cell(`${fmtN(plan.approved.reduce((a, x) => a + (x.count || 0), 0))} approved requests`, `${fmtN(plan.approved.reduce((a, x) => a + x.kld, 0))} kℓ/day`) : cell(String(areas(k)), areas(k) ? 'areas' : ''))),
        h('tr', {}, h('th', { scope: 'row' }, 'New storage'), ...PLAN_COLS.map(k => { if (k === 'sq' || k === 'backlog') return cell('–'); const r = res(k); return cell(r.length ? `${fmt(r.reduce((a, x) => a + (x.sizeMl || 0), 0), 0)} Mℓ` : '–', r.length ? `${r.length} reservoir${r.length > 1 ? 's' : ''}` : ''); })),
        h('tr', {}, h('th', { scope: 'row' }, 'Model'), ...PLAN_COLS.map(k => cell(modelOf(k) || '–'))))));
    fill(box, h('div', { class: 'panel-head' }, h('h2', {}, 'Demand by horizon'), h('span', { class: 'muted small' }, doc ? `From ${doc.title || doc.fileName}` : '')),
      bar, ends, table,
      app.length ? h('p', { class: 'small muted' }, `Requests approved in this workbench add ${fmtN(appKld, 1)} kℓ/day (${app.length} request${app.length > 1 ? 's' : ''}).`) : null);
  }
  let planBodySeq = 0;
  async function renderPlanBody() {
    const box = $('#plansBody');
    if (!box) return;
    const my = ++planBodySeq;
    const plan = (await townPlan()).plan;
    const tab = S.plansTab || 'areas';
    const tabs = segmented([['areas', 'Development areas'], ['demand', 'Demand model'], ['reservoirs', 'Planned reservoirs'], ['approved', 'Approved requests'], ['sdf', 'SDF on the map']], tab, (k) => { S.plansTab = k; renderPlanBody(); }, 'Show');
    let body;
    if (tab === 'sdf') body = await plansSdf();
    else if (tab === 'demand') body = await plansDemand();
    else if (!plan) body = h('div', { class: 'empty' }, h('p', {}, 'Add the water masterplan in the library to list its plans.'));
    else if (tab === 'areas') body = await plansAreas(plan);
    else if (tab === 'reservoirs') body = plansReservoirs(plan);
    else body = plansApproved(plan);
    if (my !== planBodySeq || !box.isConnected) return;
    fill(box, h('div', { class: 'toolbar' }, tabs), h('div', { class: 'panel' }, body));
  }
  /** SDF development-area features by masterplan item number, for "show on the map" */
  async function sdfItemIndex() {
    const out = new Map();
    for (const l of townLayers()) {
      if (layerRole(l) !== 'sdf') continue;
      let d; try { d = await loadLayer(l); } catch (e) { continue; }
      if (d.kind !== 'polygon') continue;
      const fields = d.fields || [];
      const k = fields.findIndex((f, i) => d.feats.slice(0, 200).some(x => x.a && Planning.itemHorizon(x.a[i])));
      if (k < 0) continue;
      for (const f of d.feats) { const it = f.a && f.a[k] ? String(f.a[k]).trim().toUpperCase() : ''; if (it && !out.has(it)) out.set(it, { l, d, f }); }
    }
    return out;
  }
  async function plansAreas(plan) {
    const filt = S.plansFilter || 'all';
    const idx = await sdfItemIndex();
    const counts = (k) => plan.developments.filter(d => d.horizon === k).length;
    const opts = [['all', `All (${plan.developments.length})`], ...['backlog', 'short', 'medium', 'long'].map(k => [k, `${k === 'backlog' ? 'Backlog' : hLabel(k)} (${counts(k)})`, !counts(k)])];
    const rows = plan.developments.filter(d => filt === 'all' || d.horizon === filt).slice().sort((a, b) => PLAN_COLS.indexOf(a.horizon) - PLAN_COLS.indexOf(b.horizon) || natCmp(a.item, b.item));
    const LIM = 60, shown = S.plansAll ? rows : rows.slice(0, LIM);
    const sum = rows.reduce((a, d) => a + d.demandKld, 0);
    return h('div', { class: 'stack' },
      h('div', { class: 'row spread' }, segmented(opts, filt, (k) => { S.plansFilter = k; S.plansAll = false; renderPlanBody(); }, 'Horizon', 'small'),
        h('span', { class: 'small muted' }, `${rows.length} area${rows.length === 1 ? '' : 's'}, ${fmtN(sum)} kℓ/day`)),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, ...['Item', 'Horizon', 'Suburb or area', 'Area (ha)', 'Demand factor (kℓ/ha/day)', 'Demand (kℓ/day)', ''].map((t, i) => h('th', { class: i >= 3 && i <= 5 ? 'num' : null }, t)))),
        h('tbody', {}, ...shown.map(d => {
          const f = idx.get(d.item);
          return h('tr', {},
            h('td', { class: 'nm' }, d.item), h('td', {}, horizonTag(d.horizon)), h('td', {}, d.suburb || '–'),
            h('td', { class: 'num' }, fmt(d.areaHa, 1)), h('td', { class: 'num' }, fmt(d.daf, 1)), h('td', { class: 'num' }, fmtN(d.demandKld, 1)),
            h('td', {}, f ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { const L = mapLayerOf(f.l, f.d); openOnNetwork('sq', { kind: 'feature', layer: L, f: f.f }, [(f.f.b[0] + f.f.b[2]) / 2, (f.f.b[1] + f.f.b[3]) / 2], Math.max(400, (f.f.b[2] - f.f.b[0]) * 0.8), f.l); } }, 'Map') : null));
        })))),
      rows.length > LIM ? h('div', { class: 'row center' }, h('button', { class: 'btn quiet', onclick: () => { S.plansAll = !S.plansAll; renderPlanBody(); } }, S.plansAll ? 'Show fewer' : `Show all ${rows.length}`)) : null,
      !idx.size ? h('p', { class: 'small muted' }, 'Add the SDF development areas shapefile (with the item numbers) in the library to show the areas on the map.') : null);
  }
  function plansReservoirs(plan) {
    if (!plan.reservoirs.length) return h('p', { class: 'muted' }, 'The masterplan lists no future reservoirs.');
    const inModels = (r) => {
      const k = zoneKey(r.name), found = [];
      for (const hk of HKEYS) { const e = S.engines[hk]; if (!e || !e.summary || hk === 'sq') continue; if (e.summary.tanks.some(t => t.planned && zoneKey(t.name) && (zoneKey(t.name).startsWith(k) || k.startsWith(zoneKey(t.name))))) found.push(hLabel(hk).toLowerCase()); }
      return found;
    };
    return h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
      h('thead', {}, h('tr', {}, ...['Reservoir', 'Size (Mℓ)', 'Required by', 'Horizon', 'In the models', 'Estimated cost'].map((t, i) => h('th', { class: i === 1 ? 'num' : null }, t)))),
      h('tbody', {}, ...plan.reservoirs.slice().sort((a, b) => a.year - b.year || natCmp(a.name, b.name)).map(r => {
        const m = inModels(r);
        return h('tr', {}, h('td', { class: 'nm' }, r.name), h('td', { class: 'num' }, fmt(r.sizeMl, r.sizeMl >= 10 ? 0 : 1)), h('td', {}, String(r.year)), h('td', {}, horizonTag(Planning.yearHorizon(r.year, plan))),
          h('td', { class: 'small' }, m.length ? `planned tank in the ${listJoin(m)} model` : h('span', { class: 'muted' }, 'not found in the loaded models')), h('td', { class: 'small' }, r.cost || '–'));
      }))));
  }
  function plansApproved(plan) {
    const app = approvedHere().sort((a, b) => String((b.approval && b.approval.at) || b.updatedAt || '').localeCompare(String((a.approval && a.approval.at) || a.updatedAt || '')));
    const mp = plan.approved.slice().sort((a, b) => b.kld - a.kld);
    return h('div', { class: 'stack' },
      h('section', { class: 'fsec' }, h('h3', {}, 'Approved in this workbench'),
        app.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
          h('thead', {}, h('tr', {}, ...['Request', 'Development', 'Suburb', 'Demand (kℓ/day)', 'Approved', 'Stage'].map((t, i) => h('th', { class: i === 3 ? 'num' : null }, t)))),
          h('tbody', {}, ...app.map(r => h('tr', { class: 'click', tabindex: 0, onclick: () => openRequest(r._id), onkeydown: (e) => { if (e.key === 'Enter') openRequest(r._id); } },
            h('td', { class: 'nm' }, r.requestNo || '–'), h('td', {}, r.devName || '–'), h('td', {}, suburbOf(r.address) || '–'),
            h('td', { class: 'num' }, fmt((r.results && r.results.devKld) || calcWater(r).aaddUsed, 1)), h('td', { class: 'small' }, r.approval ? dateZA(r.approval.at) : '–'), h('td', {}, stagePill(r))))))) : h('p', { class: 'muted small' }, 'No request has been approved in this workbench yet.')),
      h('section', { class: 'fsec' }, h('h3', {}, 'Approved requests in the masterplan'),
        mp.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
          h('thead', {}, h('tr', {}, ...['Suburb', 'Requests', 'Demand (ℓ/s)', 'Demand (kℓ/day)'].map((t, i) => h('th', { class: i ? 'num' : null }, t)))),
          h('tbody', {}, ...mp.map(a => h('tr', {}, h('td', {}, a.suburb), h('td', { class: 'num' }, a.count === null ? '–' : String(a.count)), h('td', { class: 'num' }, fmt(a.lps, 2)), h('td', { class: 'num' }, fmtN(a.kld, 1))))))) : h('p', { class: 'muted small' }, 'The masterplan lists no approved requests.')));
  }
  /** the SDF layers on the map with their colour keys */
  async function plansSdf() {
    const roles = ['sdf', 'urban-edge', 'phda', 'integration', 'nodes', 'suburbs', 'cadastral', 'zones', 'zones-future'];
    const layers = townLayers().filter(l => roles.includes(layerRole(l)));
    if (!layers.length) return h('div', { class: 'empty' }, h('p', {}, 'No SDF or base map layers yet.'), h('p', { class: 'muted' }, 'Add the SDF shapefiles (development areas, urban edge, priority housing, integration zones, nodes and corridors), suburbs and erven in the library.'), h('div', { class: 'row center' }, h('button', { class: 'btn', onclick: () => show('library') }, 'Library')));
    const rows = [];
    for (const r of roles) for (const l of layers.filter(x => layerRole(x) === r)) {
      const L = S.mapLayers.find(x => x.id === l._id);
      const cats = L ? layerCategories(L).slice(0, 12) : [];
      const col = l.color || LAYER_COLORS[0];
      rows.push(h('div', { class: 'lyrrow' },
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: layerVisible(l), onchange: (e) => { setLayerVisible(l, e.target.checked); setTimeout(() => renderPlanBody(), 400); } }),
          layerSwatch(l.kind, l.kind === 'point' ? layerSymbol(l) : l.lineStyle || l.style, col, true), h('span', { class: 'lname' }, h('b', {}, l.name), h('span', { class: 'muted small' }, ` ${Planning.roleLabel(r).toLowerCase()}, ${fmtN(l.count || 0)} features`))),
        cats.length ? h('div', { class: 'catkey' }, ...cats.map(([v, c, n]) => h('span', { class: 'ck' }, h('i', { style: { background: c || col } }), `${v} (${n})`))) : null,
        h('button', { class: 'btn quiet', type: 'button', onclick: () => {
          if (!layerVisible(l)) setLayerVisible(l, true);
          const hz = layerHorizons(l);
          S.netScen = !hz || hz.includes('sq') ? 'sq' : (modelHorizons().find(k => hz.includes(k)) || hz[0]);
          show('network');
          const fitIt = () => { const m = S.maps.net; if (!m || !m.geo || !Array.isArray(l.bbox)) return false; const [x0, y0, x1, y1] = l.bbox; m.fit({ x0, y0, x1, y1 }); return true; };
          if (!fitIt()) engineReady(S.netScen).then(() => setTimeout(fitIt, 80)).catch(() => {});
        } }, 'Show on the map')));
    }
    return h('div', { class: 'stack' }, h('p', { class: 'small muted' }, 'Development areas carry the masterplan horizon of their item number (B, ST, MT, LT); other SDF categories take the SDF colours. Status quo zones are drawn on the status quo maps and future zones on the future maps; the other layers ticked here are drawn on every map.'), ...rows);
  }

  // ================================================================ demand models: population and demand per small area over time
  function isDemandDoc(d) { return !!d && d.kind === 'Demand model'; }
  function townDemandDocs() { return townDocs().filter(isDemandDoc).sort((a, b) => String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || ''))); }
  /** the demand model the requests are set against: the one marked in use, otherwise the latest */
  function demandInUse() { const ds = townDemandDocs(); return ds.find(d => d.inUse) || ds[0] || null; }
  function loadDemand(d) {
    if (!d) return Promise.resolve(null);
    S.demandData = S.demandData || new Map();
    if (S.demandData.has(d._id)) return S.demandData.get(d._id);
    const p = (async () => {
      if (d.data) return d.data;
      const r = await fetch('/_blob/' + d.dataAssetId);
      if (!r.ok) throw new Error('the demand model data was not found (' + r.status + ')');
      return r.json();
    })();
    S.demandData.set(d._id, p);
    p.catch(() => S.demandData.delete(d._id));
    return p;
  }
  /** the year each horizon reaches: this year, then the masterplan's short, medium and long term from its base year */
  function horizonYears() {
    const now = new Date().getFullYear();
    const plan = S.planCache && S.planCache.town === S.town ? S.planCache.plan : null;
    const base = (plan && plan.baseYear) || now, y = (plan && plan.years) || { short: 5, medium: 10, long: 15 };
    const out = { sq: now };
    for (const k of ['short', 'medium', 'long']) out[k] = Math.max(now, base + y[k]);
    return out;
  }
  /** a series of the model summed over some of its small areas, at any year */
  const dmAt = (m, areas, key, y) => Demand.at(m.years, Demand.sum(areas, key, m.years.length), y);
  const MLD = (kld) => Number.isFinite(kld) ? fmt(kld / 1000, kld >= 100000 ? 0 : 1) : '–';

  /**
   * The demand model's growth for the site's sub-place: found on a small-areas layer carrying the census codes, otherwise
   * by the suburb name. Returns null when there is no demand model or the sub-place is not in it.
   */
  async function demandGrowth(loc, suburb) {
    const doc = demandInUse();
    if (!doc) return null;
    let m;
    try { m = await loadDemand(doc); } catch (e) { return null; }
    if (!m || !m.areas || !m.areas.length) return null;
    let areas = null, via = '', sa = null;
    if (loc) {
      const codes = new Set(m.areas.map(a => a.sa));
      const code = (v) => String(v === null || v === undefined ? '' : v).trim().replace(/\.0+$/, '');
      for (const l of townLayers()) {
        if (layerRole(l) !== 'suburbs' || l.kind !== 'polygon' || areas) continue;
        let d;
        try { d = await loadLayer(l); } catch (e) { continue; }
        const fi = (d.fields || []).findIndex((f, i) => d.feats.slice(0, 80).filter(x => x.a && codes.has(code(x.a[i]))).length >= 8);
        if (fi < 0) continue;
        const [x, y] = Geo.toTM(loc.lat, loc.lon, d.cm || 27);
        const hit = Library.featuresAt(d, x, y)[0];
        const a = hit && hit.f.a ? m.areas.find(z => z.sa === code(hit.f.a[fi])) : null;
        if (a) { sa = a.sa; areas = m.areas.filter(z => z.sp === a.sp); via = 'small area'; }
      }
    }
    if (!areas && suburb) {
      const groups = new Map();
      for (const a of m.areas) if (sameSuburb(a.sp, suburb)) { if (!groups.has(a.sp)) groups.set(a.sp, []); groups.get(a.sp).push(a); }
      if (groups.size) {
        const exact = [...groups.keys()].find(k => normName(k) === normName(suburb));
        areas = groups.get(exact || [...groups].sort((a, b) => b[1].length - a[1].length)[0][0]);
        via = 'suburb';
      }
    }
    if (!areas || !areas.length) return null;
    await townPlan();
    const Y = horizonYears();
    const at = (y) => ({ y, aadd: dmAt(m, areas, 'aadd', y), pop: dmAt(m, areas, 'pop', y) });
    return { title: doc.title || doc.fileName, docId: doc._id, sp: areas[0].sp, via, sa, n: areas.length, missing: areas.filter(a => a.aadd.every(v => v === null)).length,
      now: at(Y.sq), h: { short: at(Y.short), medium: at(Y.medium), long: at(Y.long) } };
  }
  /** the growth in plain sentences (for the engineer: shown with the plans and in the annex, not in the letter) */
  function growthSentences(g, devKld) {
    if (!g || !Number.isFinite(g.now.aadd) || !Number.isFinite(g.h.long.aadd)) return [];
    const out = [];
    const grow = g.h.long.aadd - g.now.aadd;
    const none = grow < Math.max(1, g.now.aadd * 0.01);
    if (none) out.push(`The demand model projects no growth in ${g.sp}: ${fmtN(g.now.aadd)} kℓ/day now and ${fmtN(g.h.long.aadd)} kℓ/day by ${g.h.long.y} (probable AADD).`);
    else out.push(`The demand model projects the probable demand of ${g.sp} to grow from ${fmtN(g.now.aadd)} kℓ/day now to ${fmtN(g.h.long.aadd)} kℓ/day by ${g.h.long.y}, the end of the long term (${fmtN(grow)} kℓ/day more).`);
    if (Number.isFinite(devKld) && devKld > 0) {
      if (none) out.push(`The development's ${fmt(devKld, 1)} kℓ/day is therefore not part of the projected demand.`);
      else if (devKld > grow) out.push(`The development's ${fmt(devKld, 1)} kℓ/day is more than the growth projected for the whole of ${g.sp}.`);
      else out.push(`The development's ${fmt(devKld, 1)} kℓ/day is ${fmt0(100 * devKld / grow)}% of that growth.`);
    }
    if (g.missing) out.push(`${g.missing} of the ${g.n} small areas of ${g.sp} have no results in the demand model, so its demand is understated.`);
    return out;
  }

  /** the growth sentences with the model they come from (for the engineer; the response letter leaves them out) */
  function growthBlock(g, lines) {
    return h('div', { class: 'growthbox' }, h('div', { class: 'row spread' }, h('span', { class: 'flabel' }, `Demand model: ${g.sp}${g.via === 'small area' ? `, small area ${g.sa}` : ''}`),
      h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.plansTab = 'demand'; S.dmSel = g.docId; S.dmQ = g.sp; show('plans'); } }, 'Plans')),
      h('ul', { class: 'plainlist' }, ...lines.map(s => h('li', {}, s))),
      h('p', { class: 'small muted' }, `From ${g.title}; it goes into the technical annex, not the letter.`));
  }

  // ---------------------------------------------------------------- the Plans page: the demand model by horizon
  const DM_SERIES = { aadd: ['aadd', 'aaddL', 'aaddH', 'Mℓ/day', 'Average demand (AADD)'], gaadd: ['gaadd', null, null, 'Mℓ/day', 'Gross demand, with losses (GAADD)'], sdd: ['sdd', null, null, 'Mℓ/day', 'Summer peak day (SDD)'], pop: ['pop', 'popL', 'popH', 'people', 'Population'] };
  async function plansDemand() {
    const docs = townDemandDocs();
    if (!docs.length) return h('div', { class: 'empty' }, h('p', {}, 'No demand model yet.'),
      h('p', { class: 'muted' }, 'Add the demand model workbook (.xlsm or .xlsx, with a demand sheet per year) in the library. Its population and demand per small area are shown here by horizon, and each request is set against the growth the model projects for its sub-place.'),
      h('div', { class: 'row center' }, h('button', { class: 'btn', onclick: () => show('library') }, 'Library')));
    const used = demandInUse();
    const doc = docs.find(d => d._id === S.dmSel) || used;
    let m;
    try { m = await loadDemand(doc); } catch (e) { return h('div', { class: 'notice bad' }, `${doc.title} could not be loaded: ${e.message}`); }
    await townPlan();
    const Y = horizonYears();
    const subs = Demand.bySubPlace(m);
    const yr0 = m.years[0], yr1 = m.years[m.years.length - 1];
    const editable = (doc.local || canStore()) && S.me.canEdit !== false;
    const pick = docs.length > 1 ? h('label', { class: 'field dmpick' }, h('span', { class: 'sr-only' }, 'Demand model'),
      h('select', { onchange: (e) => { S.dmSel = e.target.value; renderPlanBody(); } }, ...docs.map(d => h('option', { value: d._id, selected: d._id === doc._id }, d.title || d.fileName)))) : h('h3', {}, doc.title || doc.fileName);
    const head = h('div', { class: 'row spread' }, h('div', { class: 'row grow' }, pick,
      doc._id === used._id ? h('span', { class: 'pill ok' }, 'Used for requests') : editable ? h('button', { class: 'btn', type: 'button', onclick: () => useDemand(doc) }, 'Use for requests') : h('span', { class: 'pill neutral' }, 'Not used for requests')));
    const scope = h('p', { class: 'small muted' }, `${fmtN(m.areas.length)} Census small areas in ${subs.length} sub-places, ${yr0} to ${yr1} in five-year steps with low, probable and high growth. From ${doc.fileName || 'the workbook'}${m.savedAt ? `, saved ${dateZA(m.savedAt)}` : ''}.`);
    // the horizon band: the model at each horizon's year
    const all = m.areas, val = (key, y) => dmAt(m, all, key, y);
    const cols = ['sq', 'short', 'medium', 'long'];
    const cell = (main, ...subl) => h('td', {}, h('div', { class: 'cv' }, main), ...subl.filter(Boolean).map(s => h('div', { class: 'cs' }, s)));
    const delta = (key, k, unit) => { if (k === 'sq') return ''; const d = val(key, Y[k]) - val(key, Y.sq); return Number.isFinite(d) ? `${d >= 0 ? '+' : '−'}${unit === 'people' ? fmtN(Math.abs(d)) : MLD(Math.abs(d))} from now` : ''; };
    const band = h('div', { class: 'tablewrap hbandwrap' }, h('table', { class: 'hband', style: { '--hn': '4' } },
      h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr-only' }, 'Measure')), ...cols.map(k => h('th', { scope: 'col', style: hStyle(k) }, h('span', { class: 'hname' }, k === 'sq' ? 'Now' : hLabel(k)), h('div', { class: 'cs' }, k === 'sq' ? String(Y.sq) : `to ${Y[k]}`))))),
      h('tbody', {},
        h('tr', {}, h('th', { scope: 'row' }, 'Average demand'), ...cols.map(k => cell(`${MLD(val('aadd', Y[k]))} Mℓ/day`, delta('aadd', k), `${MLD(val('aaddL', Y[k]))} to ${MLD(val('aaddH', Y[k]))} (low to high)`))),
        h('tr', {}, h('th', { scope: 'row' }, 'With losses'), ...cols.map(k => cell(`${MLD(val('gaadd', Y[k]))} Mℓ/day`))),
        h('tr', {}, h('th', { scope: 'row' }, 'Summer peak day'), ...cols.map(k => cell(`${MLD(val('sdd', Y[k]))} Mℓ/day`))),
        h('tr', {}, h('th', { scope: 'row' }, 'People'), ...cols.map(k => cell(fmtN(val('pop', Y[k])), delta('pop', k, 'people')))))));
    const sqMl = modelDemand('sq'), nowMl = val('aadd', Y.sq) / 1000;
    const cover = Number.isFinite(sqMl) && Number.isFinite(nowMl) && sqMl > 0 ? h('p', { class: 'small muted' }, `The status quo model carries ${fmt(sqMl, 1)} Mℓ/day; this demand model's probable demand now is ${fmt(nowMl, 1)} Mℓ/day (${fmt0(100 * nowMl / sqMl)}%) for the ${subs.length} sub-places it covers. Demands are averages without losses unless marked; the years between the model's steps are read off a straight line.`) : null;
    // the chart, with a choice of series
    const key = DM_SERIES[S.dmKey] ? S.dmKey : 'aadd';
    const chartBox = h('div', { class: 'dmchart', role: 'img' });
    const chartSec = h('section', { class: 'fsec' });
    const drawSec = (k) => {
      chartBox.setAttribute('aria-label', `${DM_SERIES[k][4]} from ${yr0} to ${yr1}, with the horizons marked`);
      fill(chartSec, h('div', { class: 'row spread' }, h('h3', {}, DM_SERIES[k][4]),
        segmented(Object.keys(DM_SERIES).map(x => [x, x === 'aadd' ? 'Average' : x === 'gaadd' ? 'With losses' : x === 'sdd' ? 'Summer peak' : 'Population']), k, (x) => { S.dmKey = x; drawSec(x); }, 'Chart', 'small fit')),
        chartBox);
      requestAnimationFrame(() => drawDemandChart(chartBox, m, k, Y));
    };
    drawSec(key);
    // checks on the workbook
    const checks = (m.checks || []).length ? h('section', { class: 'fsec' }, h('h3', {}, 'What the workbook shows'),
      h('div', { class: 'stack' }, ...m.checks.map(c => h('div', { class: 'notice' + (c.level === 'bad' ? ' bad' : c.level === 'warn' ? ' warn' : '') }, c.text)))) : null;
    // sub-places
    const tbl = h('div', {});
    const q = h('input', { type: 'search', placeholder: 'Find a sub-place', value: S.dmQ || '', oninput: (e) => { S.dmQ = e.target.value; S.dmAll = false; fillSubTable(tbl, m, subs, Y); } });
    fillSubTable(tbl, m, subs, Y);
    const units = m.unitDemands && m.unitDemands.domestic && m.unitDemands.domestic.length ? h('details', { class: 'more' }, h('summary', {}, 'Unit demands in the workbook'),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, ...['Consumer category', 'Household income (R a year)', 'ℓ per person a day: low', 'probable', 'high', 'Peak factor'].map((t, i) => h('th', { class: i >= 2 ? 'num' : null }, t)))),
        h('tbody', {}, ...m.unitDemands.domestic.map(u => h('tr', {}, h('td', {}, u.desc), h('td', { class: 'small' }, u.to ? `${fmtN(u.from)} to ${fmtN(u.to)}` : u.from ? `${fmtN(u.from)} and more` : 'none'),
          h('td', { class: 'num' }, fmtN(u.low)), h('td', { class: 'num' }, fmtN(u.prob)), h('td', { class: 'num' }, fmtN(u.high)), h('td', { class: 'num' }, fmt(u.spf, 1))))))),
      (m.unitDemands.nonDomestic || []).length ? h('ul', { class: 'plainlist small' }, ...m.unitDemands.nonDomestic.map(u => h('li', {}, `${u.desc}${u.unit ? ` (${u.unit})` : ''}: ${[u.low, u.prob, u.high].map(v => Number.isFinite(v) ? fmtN(v, v < 10 && v % 1 ? 1 : 0) : '–').join(', ')} (low, probable, high)`))) : null) : null;
    const out = h('div', { class: 'stack' }, head, scope, band, cover,
      chartSec,
      checks,
      h('section', { class: 'fsec' }, h('div', { class: 'row spread' }, h('h3', {}, 'Sub-places'), h('label', { class: 'search' }, icon('search'), h('span', { class: 'sr-only' }, 'Find a sub-place'), q)), tbl),
      units);
    return out;
  }
  function fillSubTable(box, m, subs, Y) {
    const qs = String(S.dmQ || '').trim().toLowerCase();
    const rows = subs.map(g => {
      const now = dmAt(m, g.areas, 'aadd', Y.sq), long = dmAt(m, g.areas, 'aadd', Y.long);
      return { g, now, long, grow: Number.isFinite(now) && Number.isFinite(long) ? long - now : NaN, popNow: dmAt(m, g.areas, 'pop', Y.sq), popLong: dmAt(m, g.areas, 'pop', Y.long) };
    }).filter(r => !qs || r.g.sp.toLowerCase().includes(qs)).sort((a, b) => (Number.isFinite(b.grow) ? b.grow : -1e12) - (Number.isFinite(a.grow) ? a.grow : -1e12) || natCmp(a.g.sp, b.g.sp));
    const LIM = 15, shown = S.dmAll ? rows : rows.slice(0, LIM);
    fill(box, rows.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
      h('thead', {}, h('tr', {}, ...['Sub-place', 'Small areas', `People ${Y.sq}`, `People ${Y.long}`, `Demand ${Y.sq} (kℓ/day)`, `Demand ${Y.long} (kℓ/day)`, 'Growth (kℓ/day)'].map((t, i) => h('th', { class: i ? 'num' : null }, t)))),
      h('tbody', {}, ...shown.map(r => h('tr', {},
        h('td', { class: 'nm' }, r.g.sp, r.g.missing ? h('div', { class: 'sub' }, `${r.g.missing} without results`) : null),
        h('td', { class: 'num' }, String(r.g.areas.length)), h('td', { class: 'num' }, fmtN(r.popNow)), h('td', { class: 'num' }, fmtN(r.popLong)),
        h('td', { class: 'num' }, fmtN(r.now)), h('td', { class: 'num' }, fmtN(r.long)),
        h('td', { class: 'num' }, Number.isFinite(r.grow) ? (Math.abs(r.grow) < 0.5 ? '0' : `${r.grow > 0 ? '+' : '−'}${fmtN(Math.abs(r.grow))}`) : '–')))))) : h('p', { class: 'muted small' }, 'No sub-place matches.'),
      rows.length > LIM ? h('div', { class: 'row center' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.dmAll = !S.dmAll; fillSubTable(box, m, subs, Y); } }, S.dmAll ? 'Show fewer' : `Show all ${rows.length}`)) : null);
  }
  /** round a chart's top to 1, 2, 2.5 or 5 × 10ⁿ */
  function niceTop(v) {
    if (!(v > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const s of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (s * p >= v) return s * p;
    return 10 * p;
  }
  /** the model's total over time: probable line, low-to-high band and the horizons */
  function drawDemandChart(box, m, key, Y) {
    if (!box || !box.isConnected) return;
    const [k, kl, kh, unit] = DM_SERIES[key];
    const W = Math.max(300, Math.min(980, Math.round(box.clientWidth || 720))), narrow = W < 520;
    const H = narrow ? 230 : 260, L = narrow ? 40 : 54, R = 12, T = 40, B = 26;
    const n = m.years.length, sc = unit === 'people' ? 1 : 1 / 1000;
    const series = (s) => s ? Demand.sum(m.areas, s, n).map(v => v === null ? null : v * sc) : null;
    const mid = series(k), lo = series(kl), hi = series(kh);
    const top = niceTop(Math.max(...[...mid, ...(hi || [])].filter(v => v !== null)) * 1.04);
    const x0 = m.years[0], x1 = Math.max(m.years[n - 1], Y.long);
    const X = (y) => L + (y - x0) / (x1 - x0) * (W - L - R), V = (v) => T + (1 - v / top) * (H - T - B);
    const kids = [];
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const v = top * i / ticks;
      kids.push(sv('line', { class: 'gl', x1: L, x2: W - R, y1: V(v), y2: V(v) }));
      kids.push(sv('text', { class: 'yl', x: L - 6, y: V(v) + 4, 'text-anchor': 'end' }, unit === 'people' ? (v >= 1000 ? fmtN(v / 1000) + 'k' : fmtN(v)) : fmtN(v, v % 1 ? 1 : 0)));
    }
    kids.push(sv('text', { class: 'yl', x: L - 6, y: T - 26, 'text-anchor': 'end' }, unit));
    for (const y of m.years) if (!narrow || y % 10 === 0 || y === x0 || y === m.years[n - 1]) kids.push(sv('text', { class: 'xl', x: X(y), y: H - 7, 'text-anchor': 'middle' }, String(y)));
    const pts = (arr) => m.years.map((y, i) => arr[i] === null ? null : [X(y), V(arr[i])]).filter(Boolean);
    if (lo && hi) {
      const a = pts(hi), b = pts(lo).reverse();
      if (a.length > 1 && b.length > 1) kids.push(sv('polygon', { class: 'band', points: [...a, ...b].map(p => p.map(c => c.toFixed(1)).join(',')).join(' ') }));
    }
    // the horizons: a line at the year each reaches, labels in two rows so that close years stay readable
    ['sq', 'short', 'medium', 'long'].forEach((hk, i) => {
      const x = X(Y[hk]);
      kids.push(sv('line', { class: 'hz hz-' + hk, x1: x, x2: x, y1: T - (i % 2 ? 4 : 18), y2: H - B }));
      kids.push(sv('text', { class: 'hzl hz-' + hk, x, y: T - (i % 2 ? 7 : 21), 'text-anchor': x > W - 60 ? 'end' : 'middle' }, narrow ? String(Y[hk]) : `${hk === 'sq' ? 'Now' : hLabel(hk).replace(/ term$/, '')} ${Y[hk]}`));
    });
    const line = pts(mid);
    kids.push(sv('polyline', { class: 'ln', points: line.map(p => p.map(c => c.toFixed(1)).join(',')).join(' ') }));
    m.years.forEach((y, i) => {
      if (mid[i] === null) return;
      const tip = `${y}: ${unit === 'people' ? fmtN(mid[i]) + ' people' : fmt(mid[i], 1) + ' Mℓ/day'}${lo && lo[i] !== null && hi[i] !== null ? ` (low ${unit === 'people' ? fmtN(lo[i]) : fmt(lo[i], 1)}, high ${unit === 'people' ? fmtN(hi[i]) : fmt(hi[i], 1)})` : ''}`;
      kids.push(sv('circle', { class: 'pt', cx: X(y), cy: V(mid[i]), r: 3.6 }, sv('title', {}, tip)));
    });
    fill(box, sv('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'dmsvg' }, ...kids),
      h('div', { class: 'legendrow' }, h('span', {}, h('i', { class: 'lgline' }), 'Probable'), lo ? h('span', {}, h('i', { class: 'lgband' }), 'Low to high') : null));
    if (!box._ro && window.ResizeObserver) {
      let w0 = W, tmr = 0;
      box._ro = new ResizeObserver(() => { const w = Math.round(box.clientWidth); if (Math.abs(w - w0) < 24) return; w0 = w; clearTimeout(tmr); tmr = setTimeout(() => drawDemandChart(box, m, S.dmKey && DM_SERIES[S.dmKey] ? S.dmKey : 'aadd', Y), 120); });
      box._ro.observe(box);
    }
  }
  async function useDemand(doc) {
    const ds = townDemandDocs();
    if (doc.local || !canStore()) { for (const d of ds) d.inUse = d === doc; S.dmSel = doc._id; renderPlanBody(); return; }
    try {
      for (const d of ds) if (!!d.inUse !== (d._id === doc._id)) await S.caps.db.collection('documents').doc(d._id).update({ inUse: d._id === doc._id });
      S.dmSel = doc._id;
      toast(`${doc.title || doc.fileName} is used for requests from now on`, 5000);
    } catch (e) { toast('Not saved: ' + (e.code || e.message)); }
  }

  // ---------------------------------------------------------------- adding a demand model workbook to the library
  async function addDemandWorkbook(file, bytes) {
    toast(`Reading the demand model ${file.name}…`, 120000);
    const model = await Demand.readModel(bytes, { fileName: file.name, places: [S.town, S.settings.orgName, ...S.towns, 'Mangaung'] });
    const subs = Demand.bySubPlace(model).length;
    const first = !townDemandDocs().length;
    const title = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    const meta = { town: S.town, title, kind: 'Demand model', fileName: file.name, active: true, inUse: first, uploadedAt: new Date().toISOString(), savedAt: model.savedAt || null,
      summary: { years: model.years, areas: model.areas.length, subPlaces: subs, bad: model.checks.filter(c => c.level === 'bad').length, warn: model.checks.filter(c => c.level === 'warn').length } };
    if (canStore()) {
      toast(`Storing ${file.name}…`, 60000);
      const up = await S.caps.assets.upload(new Blob([JSON.stringify(model)], { type: 'application/json' }), { type: 'application/json' });
      meta.dataAssetId = up.id; meta.uploadedBy = S.me.id || '';
      await S.caps.db.collection('documents').doc(slug(S.town + '-demand-' + title).slice(0, 60) + '-' + uid().slice(-4)).set(meta);
    } else S.localDocs.push(Object.assign({ _id: 'local-' + uid(), local: true, data: model }, meta));
    const issues = meta.summary.bad + meta.summary.warn;
    toast(`${file.name}: demand model with ${fmtN(model.areas.length)} small areas in ${subs} sub-places, ${model.years[0]} to ${model.years[model.years.length - 1]}${first ? ', used for requests' : '; choose it for requests on the Plans page'}${issues ? `. ${issues} point${issues > 1 ? 's' : ''} to check on the Plans page` : ''}`, 9000);
  }

  // ================================================================ supply zones: the capacity ledger
  // Every reservoir complex of a horizon's model against the demand it carries, the requests in this workbench that draw on it,
  // the backup storage time and the headroom left before the required hours are breached.
  /** the reservoir complex that supplies a request in a horizon's model: from its analysis, else from the baseline trace at its connection node */
  function requestComplex(hk, r, e) {
    const s = e.summary, cxs = s.complexes || [];
    const byName = (n) => cxs.find(c => c.name === n) || null;
    const res = r.results;
    if (res && res.h && res.h[hk] && res.h[hk].supply) { const c = byName(res.h[hk].supply); if (c) return c; }
    if (res && res.supply && res.supply.current && (hk === 'sq' || hk === 'backlog')) { const c = byName(res.supply.current); if (c) return c; }
    if (!r.location || !e.base || !e.base.dom) return null;
    const c = connectionFor(hk, r.analysis ? r : Object.assign({}, r, { analysis: {} }));
    if (!c || c.error) return null;
    const d = e.base.dom[c.i];
    return d >= 0 ? complexOf(s, e.geo.ids[d]) : null;
  }
  /** simulated level of a complex's largest tank over the baseline run (m above its floor) */
  function complexLevels(e, cx) {
    const b = e.base, g = e.geo;
    if (!b || !b.tankSeries || !b.tankSeries.length || !b.tanks) return null;
    const tanks = e.summary.tanks.filter(t => cx.tanks.includes(t.id) && t.live && t.area > 0).sort((a, c) => (c.volumeMl || 0) - (a.volumeMl || 0));
    for (const t of tanks) {
      const i = g.ids.indexOf(t.id), j = i < 0 ? -1 : b.tanks.indexOf(i);
      if (j < 0 || !Number.isFinite(t.bottom)) continue;
      const pts = b.tankSeries.map(([tt, hd]) => [tt, hd[j] - t.bottom]);
      let lo = Infinity, hi = -Infinity;
      for (const [, v] of pts) { if (v < lo) lo = v; if (v > hi) hi = v; }
      if (Number.isFinite(lo)) return { tank: t.name, pts, lo, hi, minLevel: t.minLevel, maxLevel: t.maxLevel, empty: lo <= (t.minLevel || 0) + 0.05 };
    }
    return null;
  }
  /** masterplan reservoirs planned for a complex's zone */
  function plannedForComplex(plan, cx) {
    if (!plan || !plan.reservoirs) return [];
    const k = zoneKey(cx.name);
    if (k.length < 3) return [];
    return plan.reservoirs.filter(r => { const rk = zoneKey(r.name); return rk.length > 2 && (rk === k || rk.startsWith(k) || k.startsWith(rk)); })
      .map(r => Object.assign({ horizon: Planning.yearHorizon(r.year, plan) }, r));
  }
  /** the ledger of a horizon: one row per reservoir complex */
  function zoneLedger(hk, plan) {
    const e = S.engines[hk];
    if (!e || !e.geo || !e.base || !e.summary) return null;
    const g = e.geo, b = e.base, s = e.summary, set = S.settings, future = hk !== 'sq';
    const cxs = (s.complexes || []).filter(c => c.volumeMl > 0);
    const byTank = new Map(); for (const c of cxs) for (const t of c.tanks) byTank.set(t, c);
    // junctions with demand by the reservoir that supplies them, and how many of them are below the pressure criteria
    const stats = new Map(cxs.map(c => [c.key, { n: 0, low: 0, neg: 0 }]));
    if (b.dom) for (let i = 0; i < g.nN; i++) {
      if (g.type[i] !== 0 || !(g.aadd[i] > 0)) continue;
      const d = b.dom[i]; if (d < 0) continue;
      const c = byTank.get(g.ids[d]); if (!c) continue;
      const st = stats.get(c.key); st.n++; if (b.pmin[i] < set.minPressure) st.low++; if (b.pmin[i] < 0) st.neg++;
    }
    // the requests that draw on each complex: approved ones (in today's models) and the pending ones still to be decided
    const byCx = new Map(cxs.map(c => [c.key, { approved: [], pending: [] }]));
    for (const r of townRequests()) {
      const lps = (r.results && r.results.devLps) || calcWater(r).devLps;
      if (!(lps > 0)) continue;
      const c = requestComplex(hk, r, e); if (!c || !byCx.has(c.key)) continue;
      const k = stageOf(r);
      (k === 'approved' || k === 'sent' ? byCx.get(c.key).approved : byCx.get(c.key).pending).push({ r, lps });
    }
    const inModel = new Set((s.overlays || []).map(o => o.id));
    // the model's zone field names a zone per reservoir; where two complexes claim the same zone (an old and a new reservoir on
    // one zone, say), or a reservoir supplies next to nothing in the simulation, the hydraulic trace says what each one carries
    const zfOf = new Map(cxs.map(cx => [cx.key, set.storageDemand === 'trace' ? null : zoneFieldDemand(cx, s, future)]));
    const claims = new Map();
    for (const zf of zfOf.values()) if (zf) for (const z of zf.zones) claims.set(z, (claims.get(z) || 0) + 1);
    const rows = cxs.map(cx => {
      const traced = cx.tanks.reduce((a, t) => a + ((b.perSource || {})[t] || 0), 0);
      const zf0 = zfOf.get(cx.key);
      const shared = !!(zf0 && zf0.zones.some(z => claims.get(z) > 1));
      const idle = zf0 && zf0.lps * 86.4 >= 200 ? traced * 86.4 < 50 : traced * 86.4 < 5; // named on a zone but supplying next to nothing of it, or supplying nothing at all
      const zf = shared || idle ? null : zf0;
      const useZone = zf && zf.lps > 0;
      const zoneLps = useZone ? zf.lps : traced;
      const rq = byCx.get(cx.key);
      const approvedLps = rq.approved.reduce((a, x) => a + x.lps, 0), pendingLps = rq.pending.reduce((a, x) => a + x.lps, 0);
      const now = Report.storageCheck(cx, zoneLps, 0, set, future);
      const withPending = pendingLps > 0 ? Report.storageCheck(cx, zoneLps, pendingLps, set, future) : now;
      const capacityKld = now.availableKl * 24 / now.requiredHours; // the demand the usable storage carries for the required hours
      const headroomKld = capacityKld - now.demandKld;
      const lv = complexLevels(e, cx);
      const planned = s.tanks.filter(t => cx.tanks.includes(t.id) && t.planned);
      return { cx, zoneLps, traced, basis: useZone ? `model zone${zf.zones.length > 1 ? 's' : ''} ${zf.zones.join(', ')}` : 'water drawn from the reservoir (hydraulic trace)',
        shared: shared ? zf0.zones.join(', ') : '', idle, tower: cx.type === 'Tower',
        now, withPending, capacityKld, headroomKld, used: now.demandKld < 1 ? 0 : capacityKld > 1 ? now.demandKld / capacityKld : Infinity, approved: rq.approved, pending: rq.pending, approvedLps, pendingLps,
        approvedInModel: rq.approved.filter(x => inModel.has(x.r._id)).length, stats: stats.get(cx.key), planned, mpPlanned: plannedForComplex(plan, cx), lv, empty: !!(lv && lv.empty) };
    });
    return { hk, e, rows, future, carries: carriesApproved(hk) };
  }
  const kld = (lps) => lps * 86.4;
  /** a demand in the unit that reads best: kℓ/day below 1 Mℓ/day, else Mℓ/day */
  const fmtDemand = (kl) => !Number.isFinite(kl) ? '–' : Math.abs(kl) >= 1000 ? `${fmt(kl / 1000, kl >= 10000 ? 0 : 1)} Mℓ/day` : `${fmtN(kl)} kℓ/day`;
  /** the storage used against the required hours, as a bar: demand now, pending requests on top, the limit at 100 % */
  function usedBar(row) {
    const u = row.used, pend = row.pendingLps > 0 && row.capacityKld > 1 ? kld(row.pendingLps) / row.capacityKld : 0;
    const cls = u > 1 ? 'bad' : u + pend > 1 ? 'warn' : u > 0.85 ? 'warn' : 'ok';
    const pct = (v) => `${Math.min(100, Math.max(0, v * 100)).toFixed(1)}%`;
    const txt = !Number.isFinite(u) || u > 9.99 ? '>999 %' : `${Math.round(u * 100)} %`;
    return h('div', { class: 'ubar ' + cls, role: 'img', 'aria-label': `${txt} of the storage capacity for ${row.now.requiredHours} hours is used${pend ? `, ${Math.round(pend * 100)} % more if the pending requests are approved` : ''}` },
      h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: pct(Number.isFinite(u) ? u : 1) } }), pend ? h('div', { class: 'pend', style: { left: pct(u), width: pct(Math.min(pend, Math.max(0, 1 - u))) } }) : null),
      h('span', { class: 'pct' }, txt));
  }
  /** a small level chart for the ledger (page colours) */
  function miniLevel(lv) {
    const W = 220, H = 48, pt = 4, pb = 4;
    const t1 = lv.pts[lv.pts.length - 1][0] || 1;
    const top = Math.max(lv.hi, Number.isFinite(lv.maxLevel) ? lv.maxLevel : lv.hi), bot = Math.min(lv.lo, 0);
    const X = (t) => (W - 2) * t / t1 + 1, Y = (v) => pt + (H - pt - pb) * (1 - (v - bot) / Math.max(0.01, top - bot));
    const line = lv.pts.map(([t, v], k) => `${k ? 'L' : 'M'}${X(t).toFixed(1)} ${Y(v).toFixed(1)}`).join('');
    const kids = [sv('path', { class: 'area', d: `${line}L${X(t1).toFixed(1)} ${Y(bot).toFixed(1)}L${X(0).toFixed(1)} ${Y(bot).toFixed(1)}Z` }), sv('path', { class: 'line', d: line })];
    if (Number.isFinite(lv.minLevel) && lv.minLevel > 0) kids.push(sv('line', { class: 'lim', x1: 1, x2: W - 1, y1: Y(lv.minLevel), y2: Y(lv.minLevel) }));
    kids.push(sv('line', { class: 'lim', x1: 1, x2: W - 1, y1: Y(top), y2: Y(top) }));
    return sv('svg', { class: 'minilevel', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${lv.tank}: simulated level between ${fmt(lv.lo, 1)} and ${fmt(lv.hi, 1)} m` }, ...kids);
  }
  /** open the network map on a reservoir complex, coloured by supplying reservoir */
  function showComplexOnMap(hk, cx) {
    const e = S.engines[hk];
    const t = e && e.summary.tanks.filter(x => cx.tanks.includes(x.id)).sort((a, b) => (b.volumeMl || 0) - (a.volumeMl || 0))[0];
    S.netMode = 'supply'; lsSet('caw.netMode', 'supply');
    openOnNetwork(hk, t ? { kind: 'tank', t } : null, [cx.x, cx.y], 1800);
  }
  function exportLedger(led) {
    const rows = [['Reservoir', 'Tanks', 'Storage Ml', 'Usable kl', 'Demand kl/day', 'Demand basis', 'Approved requests', 'Approved kl/day', 'Pending requests', 'Pending kl/day', 'Backup hours', 'Backup hours with pending', 'Required hours', 'Capacity kl/day', 'Headroom kl/day', 'Junctions', 'Below minimum pressure', 'Below 0 m', 'Runs empty', 'Planned storage']];
    const cell = (v) => { const s = v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v); return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    for (const x of led.rows) rows.push([x.cx.name, x.cx.tankNames.join('; '), fmt(x.cx.volumeMl, 2), Math.round(x.now.availableKl), Math.round(x.now.demandKld), x.basis, x.approved.length, Math.round(kld(x.approvedLps)), x.pending.length, Math.round(kld(x.pendingLps)),
      Math.round(x.now.hours), Math.round(x.withPending.hours), x.now.requiredHours, Math.round(x.capacityKld), Math.round(x.headroomKld), x.stats.n, x.stats.low, x.stats.neg, x.empty ? 'yes' : '', x.planned.map(t => `${t.name} ${fmt(t.volumeMl, 1)} Ml`).concat(x.mpPlanned.map(r => `${r.name} ${fmt(r.sizeMl, 1)} Ml by ${r.year}`)).join('; ')]);
    offerDownload(`Supply zones ${S.town} ${hLabel(led.hk)} ${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n');
  }
  async function renderZones() {
    const v = $('#view-zones');
    if (!v) return;
    const avail = modelHorizons();
    if (!avail.includes(S.zoneScen)) S.zoneScen = avail.includes('sq') ? 'sq' : (avail[0] || 'sq');
    const hk = S.zoneScen;
    const seg = () => { const lab = (k) => [h('i', { class: 'hdot', style: { background: hVar(k) } }), k === 'sq' ? 'Status quo' : Planning.horizon(k).short]; return segmented(HKEYS.map(k => [k, lab(k), !avail.includes(k)]), hk, (k) => { S.zoneScen = k; renderZones(); }, 'Model horizon', 'hseg'); };
    const head = h('div', { class: 'pagehead' },
      h('div', { class: 'ph-text' }, h('h1', {}, 'Supply zones'), h('p', { class: 'ph-sub', id: 'zonesSub' }, `Each reservoir's storage against the demand it carries in the ${hAdj(hk)} model, with the requests in this workbench that draw on it.`)),
      h('div', { class: 'ph-actions' }, seg()));
    if (!avail.length) { fill(v, head, h('div', { class: 'empty' }, h('p', {}, `There is no model for ${S.town} yet.`), h('p', { class: 'muted' }, 'Add the status quo model under Models.'), h('div', { class: 'row center' }, h('button', { class: 'btn', onclick: () => show('models') }, 'Models')))); return; }
    const e = S.engines[hk];
    if (!e || !e.base) {
      const loading = e && e.state !== 'error';
      fill(v, head, h('div', { class: 'empty' }, h('p', {}, loading ? `Loading the ${hAdj(hk)} model…` : e && e.state === 'error' ? `The ${hAdj(hk)} model could not be loaded: ${e.text}` : `The ${hAdj(hk)} model is not loaded yet.`),
        !e ? h('div', { class: 'row center' }, h('button', { class: 'btn primary', type: 'button', onclick: () => { engineReady(hk).then(() => { if (S.view === 'zones') renderZones(); }).catch(err => toast(err.message)); renderZones(); } }, 'Load the model')) : h('p', { class: 'muted small' }, 'The ledger appears when the baseline simulation is done.')));
      if (!e) return;
      engineReady(hk).then(() => { if (S.view === 'zones' && S.zoneScen === hk) renderZones(); }).catch(() => {});
      return;
    }
    const pc = await townPlan();
    if (S.view !== 'zones' || S.zoneScen !== hk) return;
    const led = zoneLedger(hk, pc.plan);
    if (!led) return;
    const set = S.settings, req = set.requiredHours;
    const sortKey = S.zoneSort || 'headroom';
    // reservoirs first, then the towers (balancing storage fed by pumps) and the reservoirs that supply nothing in the simulation
    const group = (x) => x.idle ? 2 : x.tower ? 1 : 0;
    const rows = led.rows.slice().sort((a, b) => (group(a) - group(b)) || (sortKey === 'name' ? a.cx.name.localeCompare(b.cx.name) : sortKey === 'demand' ? b.now.demandKld - a.now.demandKld : sortKey === 'storage' ? b.cx.volumeMl - a.cx.volumeMl : a.headroomKld - b.headroomKld));
    const res = led.rows.filter(x => !x.tower && !x.idle);
    const short = res.filter(x => !x.now.ok), tight = res.filter(x => x.now.ok && x.used >= 0.85), empty = led.rows.filter(x => x.empty && !x.idle);
    const pending = led.rows.flatMap(x => x.pending), approved = led.rows.flatMap(x => x.approved);
    const pendLps = pending.reduce((a, x) => a + x.lps, 0), apprLps = approved.reduce((a, x) => a + x.lps, 0);
    const willShort = res.filter(x => x.now.ok && !x.withPending.ok);
    const names = (list) => listJoin(list.slice(0, 3).map(x => x.cx.name)) + (list.length > 3 ? ` and ${list.length - 3} more` : '');
    const kpi = (k, val, sub, cls) => h('div', { class: 'kpi static' + (cls ? ' ' + cls : '') }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, val), sub ? h('span', { class: 's' }, sub) : null);
    const kpis = h('div', { class: 'kpis', role: 'group', 'aria-label': 'Supply zones at a glance' },
      kpi(`Reservoirs below ${req} h`, `${short.length} of ${res.length}`, short.length ? names(short) : `every reservoir zone meets the criterion`, short.length ? 'bad' : ''),
      kpi('Nearly full (over 85 %)', String(tight.length), tight.length ? names(tight) : 'no reservoir zone is close to the limit', tight.length ? 'warn' : ''),
      kpi('Pending requests', pending.length ? `${pending.length}` : '0', pending.length ? `${fmtDemand(kld(pendLps))} not yet approved${willShort.length ? `; would push ${listJoin(willShort.map(x => x.cx.name))} below ${req} h` : ''}` : 'none awaiting a decision', willShort.length ? 'warn' : ''),
      led.carries ? kpi('Approved in the model', String(approved.length), approved.length ? `${fmtDemand(kld(apprLps))} added to today's demand` : 'no approved developments yet') : kpi('Approved requests', String(approved.length), approved.length ? `${fmtDemand(kld(apprLps))}; the masterplan growth stands in for them here` : 'none'),
      kpi('Running empty', String(empty.length), empty.length ? names(empty) : 'none in the baseline simulation', empty.length ? 'bad' : ''));
    const open = S.zoneOpen || null;
    const tb = h('tbody');
    const hoursText = (st) => st.demandKld < 1 ? '–' : st.hours >= 1000 ? '>999 h' : `${fmt0(st.hours)} h`;
    const hoursCell = (x) => h('td', { class: 'num', 'data-k': 'Backup' }, h('div', { class: 'hrs ' + (x.now.demandKld < 1 ? 'muted' : x.now.ok ? 'ok' : 'bad') }, hoursText(x.now)),
      x.pendingLps > 0 && Math.abs(x.withPending.hours - x.now.hours) >= 0.5 ? h('div', { class: 'small ' + (x.withPending.ok ? 'muted' : 'bad') }, `${hoursText(x.withPending)} with pending`) : null);
    let lastGroup = -1;
    const GROUP_HEAD = { 1: ['Water towers', 'Balancing storage filled by pumps; the backup for their zones is in the reservoirs that feed them.'], 2: ['Not supplying in the simulation', 'Named on a zone in the model but delivering next to nothing in the baseline run (closed outlet, standby or decommissioned storage).'] };
    for (const x of rows) {
      const st = x.stats, isOpen = open === x.cx.key, gp = group(x);
      if (gp !== lastGroup && GROUP_HEAD[gp]) tb.append(h('tr', { class: 'group' }, h('th', { colspan: 8, scope: 'rowgroup' }, GROUP_HEAD[gp][0], ' ', h('span', { class: 'sub' }, GROUP_HEAD[gp][1]))));
      lastGroup = gp;
      // what the masterplan adds to this zone that is not in the model yet
      const mpNew = x.mpPlanned.filter(r => !x.planned.some(t => zoneKey(t.name) === zoneKey(r.name) && Math.abs((t.volumeMl || 0) - (r.sizeMl || 0)) < 0.5));
      const mpMl = mpNew.reduce((a, r) => a + (r.sizeMl || 0), 0), mpYear = mpNew.length ? Math.min(...mpNew.map(r => r.year || 9999)) : 0;
      const traceDiff = x.basis.startsWith('model zone') && Math.abs(x.traced - x.zoneLps) / Math.max(x.zoneLps, x.traced, 1e-6) >= 0.2;
      const tr = h('tr', { class: 'click' + (isOpen ? ' open' : ''), tabindex: 0, 'aria-expanded': String(isOpen), onclick: () => { S.zoneOpen = isOpen ? null : x.cx.key; renderZones(); }, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); S.zoneOpen = isOpen ? null : x.cx.key; renderZones(); } } },
        h('td', {}, h('div', { class: 'zname' }, x.cx.name), h('div', { class: 'small muted' }, `${x.cx.type}${x.cx.tanks.length > 1 ? `, ${x.cx.tanks.length} tanks` : ''}${x.planned.length ? `, ${x.planned.length} planned in this model` : ''}${x.empty && !x.idle ? ' · runs empty' : ''}${x.shared ? ` · shares zone ${x.shared}` : ''}`),
          mpNew.length ? h('div', { class: 'small plan' }, `Masterplan: +${fmt(mpMl, mpMl >= 10 ? 0 : 1)} Mℓ${mpYear < 9999 ? ` by ${mpYear}` : ''}`) : null),
        h('td', { class: 'num', 'data-k': 'Storage' }, `${fmt(x.cx.volumeMl, x.cx.volumeMl >= 10 ? 0 : 1)} Mℓ`, h('div', { class: 'small muted' }, `${fmt(x.now.availableKl / 1000, 1)} Mℓ usable`)),
        h('td', { class: 'num', 'data-k': 'Demand' }, fmtDemand(x.now.demandKld), h('div', { class: 'small muted' }, led.carries && x.approvedLps > 0 ? `incl. ${fmtDemand(kld(x.approvedLps))} approved` : (x.basis.startsWith('model zone') ? 'model zone' : 'traced')),
          traceDiff ? h('div', { class: 'small muted' }, `trace ${fmtDemand(kld(x.traced))}`) : null),
        h('td', { class: 'num', 'data-k': 'Pending requests' }, x.pending.length ? [`${x.pending.length}`, h('div', { class: 'small muted' }, fmtDemand(kld(x.pendingLps)))] : h('span', { class: 'muted' }, '–')),
        hoursCell(x),
        h('td', { class: 'num', 'data-k': 'Headroom' }, x.now.demandKld < 1 ? fmtDemand(x.capacityKld) : x.headroomKld >= 0 ? fmtDemand(x.headroomKld) : h('span', { class: 'bad' }, `short by ${fmtDemand(-x.headroomKld)}`)),
        h('td', { class: 'barcell', 'data-k': `Storage used (${req} h)` }, usedBar(x)),
        h('td', { class: 'num', 'data-k': `Junctions below ${set.minPressure} m` }, st.n ? [h('span', { class: st.neg ? 'bad' : st.low ? 'warn' : '' }, `${fmtN(st.low)} of ${fmtN(st.n)}`), st.neg ? h('div', { class: 'small bad' }, `${fmtN(st.neg)} below 0 m`) : null] : h('span', { class: 'muted' }, '–')));
      tb.append(tr);
      if (isOpen) tb.append(h('tr', { class: 'detail' }, h('td', { colspan: 8 }, zoneDetail(led, x))));
    }
    const sortSel = h('select', { class: 'cell', 'aria-label': 'Sort the zones', onchange: (ev) => { S.zoneSort = ev.target.value; renderZones(); } }, ...[['headroom', 'Least headroom first'], ['demand', 'Largest demand first'], ['storage', 'Largest storage first'], ['name', 'By name']].map(([k, t]) => h('option', { value: k, selected: sortKey === k }, t)));
    const table = h('div', { class: 'tablewrap' }, h('table', { class: 'grid zones' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Reservoir'), h('th', { class: 'num' }, 'Storage'), h('th', { class: 'num' }, 'Demand'), h('th', { class: 'num' }, 'Pending requests'), h('th', { class: 'num' }, 'Backup'), h('th', { class: 'num' }, 'Headroom'), h('th', {}, `Storage used (${req} h)`), h('th', { class: 'num' }, `Below ${set.minPressure} m`))), tb));
    fill(v, head, kpis,
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, `${led.rows.length} reservoir zones, ${hAdj(hk)} model`),
          h('p', { class: 'small muted measure' }, `Backup storage must last ${req} hours at the zone's average demand (usable storage after the operational fluctuation). The headroom is the demand that can still be added before that limit; pending requests are the ones received or analysed but not yet approved. Pressure counts the junctions with demand that fall below ${set.minPressure} m in the baseline simulation. Select a zone for its reservoir levels and requests.`)),
          h('div', { class: 'row' }, sortSel, S.caps.downloads ? h('button', { class: 'btn quiet', type: 'button', title: 'The ledger as a CSV file for a spreadsheet', onclick: () => exportLedger(led) }, icon('download'), 'Export') : null)),
        table,
        h('p', { class: 'small muted' }, `Demand per zone from ${set.storageDemand === 'trace' ? 'the water each reservoir supplies in the simulation (hydraulic trace)' : "the model's zone field, or the hydraulic trace where the zone field has no demand"}; the method and each reservoir's fluctuation and required hours are set under Settings and Models.`)));
  }
  /** the open zone: reservoirs and their simulated levels, the requests that draw on it, planned storage */
  function zoneDetail(led, x) {
    const hk = led.hk, s = led.e.summary;
    const tanks = s.tanks.filter(t => x.cx.tanks.includes(t.id)).sort((a, b) => (b.volumeMl || 0) - (a.volumeMl || 0));
    const reqRow = (q, stage) => h('li', {}, h('button', { class: 'linkbtn', type: 'button', onclick: (ev) => { ev.stopPropagation(); openRequest(q.r._id); } }, q.r.requestNo || 'No number'), ` ${q.r.devName || ''}`.trimEnd(), h('span', { class: 'muted' }, ` – ${fmtDemand(kld(q.lps))}`), ' ', h('span', { class: 'stage ' + stageOf(q.r) }, stageLabel(stageOf(q.r))));
    const pl = x.mpPlanned;
    return h('div', { class: 'zdetail', onclick: (ev) => ev.stopPropagation() },
      h('div', { class: 'zcol' },
        h('h3', {}, 'Reservoirs'),
        h('ul', { class: 'plainlist small' }, ...tanks.map(t => h('li', {}, `${t.name}: ${fmt(t.volumeMl, t.volumeMl >= 10 ? 0 : 1)} Mℓ${Number.isFinite(t.bottom) && Number.isFinite(t.maxLevel) ? `, top water level ${fmt(t.bottom + t.maxLevel, 1)} m` : ''}${t.planned ? ' (planned)' : ''}`))),
        x.lv ? h('div', {}, miniLevel(x.lv), h('div', { class: 'small muted' }, `${x.lv.tank}: simulated level ${fmt(x.lv.lo, 1)}–${fmt(x.lv.hi, 1)} m over the ${fmt0(s.durationH)} h baseline${x.lv.empty ? '; it reaches its bottom water level' : ''}.`)) : null,
        h('p', { class: 'small muted' }, `Usable storage ${fmt(x.now.availableKl / 1000, 2)} Mℓ after a ${fmt0(x.now.fluctuationPct)} % operational fluctuation${x.now.fireStorageKl ? ` and ${fmtN(x.now.fireStorageKl)} kℓ fire storage` : ''}; demand ${fmtDemand(x.now.demandKld)} from ${x.basis}${Math.abs(x.traced - x.zoneLps) / Math.max(x.zoneLps, x.traced, 1e-6) >= 0.2 ? ` (the trace gives ${fmtDemand(kld(x.traced))})` : ''}.`)),
      h('div', { class: 'zcol' },
        h('h3', {}, 'Requests on this reservoir'),
        x.approved.length ? [h('div', { class: 'small muted' }, `${led.carries ? 'Approved, in the model' : 'Approved'}: ${fmtDemand(kld(x.approvedLps))}`), h('ul', { class: 'plainlist small' }, ...x.approved.slice(0, 8).map(q => reqRow(q)))] : null,
        x.pending.length ? [h('div', { class: 'small muted' }, `Pending: ${fmtDemand(kld(x.pendingLps))}; backup storage ${fmt0(x.withPending.hours)} h if all are approved`), h('ul', { class: 'plainlist small' }, ...x.pending.slice(0, 8).map(q => reqRow(q)))] : null,
        !x.approved.length && !x.pending.length ? h('p', { class: 'small muted' }, 'No request in this workbench draws on this reservoir.') : null,
        (() => { const ds = drawingsForZone(x.cx.name); return ds.length ? h('div', { class: 'row' }, ...ds.map(d => h('button', { class: 'btn quiet', type: 'button', onclick: (ev) => { ev.stopPropagation(); openDrawing(d); } }, icon('map'), `Zone drawing ${d.code}${/sheet/.test(d.title) ? ' ' + d.title.match(/\(sheet.*\)/)[0] : ''}`))) : null; })(),
        (() => { const ls = lettersForZone(x.cx.name); if (!ls.length) return null; const st = ls.filter(l => letterOk(l.water.storage) === false).length; return h('p', { class: 'small muted' }, `Final letters 2024 to 2026 on this zone: ${ls.length}${st ? `; ${st} gave the storage as insufficient` : ''}.`); })(),
        pl.length ? [h('h3', {}, 'Masterplan'), h('ul', { class: 'plainlist small' }, ...pl.map(r => h('li', {}, `${r.name}: ${fmt(r.sizeMl, r.sizeMl >= 10 ? 0 : 1)} Mℓ required by ${r.year}${r.horizon ? ` (${hLabel(r.horizon).toLowerCase()})` : ''}`)))] : null,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => showComplexOnMap(hk, x.cx) }, icon('map'), 'Show on the network map'),
          h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.quick.location = null; show('quick'); toast('Pick a site in this zone on the map, or type an erf number'); } }, icon('bolt'), 'Quick check a site'))));
  }

  // ================================================================ sewer catchments: treatment works ledger and networks
  function catchmentLedger() {
    const rows = townCatchments().map(c => {
      const wc = wwtwCheck(c, 0, null);
      const rq = catchmentRequests(c);
      const live = rq.approved, pastN = lettersForWwtw(c).length;
      const apprKld = live.reduce((a, x) => a + (x.kld || 0), 0), pendKld = rq.pending.reduce((a, x) => a + (x.kld || 0), 0);
      const models = townSewerModels().filter(m => { const mc = catchmentOfModel(m); return mc && mc.key === c.key; });
      return { c, wc, rq, apprKld, pendKld, pastN, models, proposed: /proposed/i.test(c.wwtw) };
    });
    return rows;
  }
  function wwtwBar(x) {
    const sq = x.wc && x.wc.sq;
    if (!sq) return h('span', { class: 'muted small' }, 'no figures');
    const u = sq.used, pend = x.pendKld > 0 ? x.pendKld / 1000 / sq.design : 0;
    const cls = u > 1 ? 'bad' : u + pend > 1 ? 'warn' : u > 0.85 ? 'warn' : 'ok';
    const p = (v) => `${Math.min(100, Math.max(0, v * 100)).toFixed(1)}%`;
    return h('div', { class: 'ubar ' + cls, role: 'img', 'aria-label': `${Math.round(u * 100)} % of the design capacity used${pend ? `, ${Math.round(pend * 100)} % more with the pending requests` : ''}` },
      h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: p(u) } }), pend ? h('div', { class: 'pend', style: { left: p(u), width: p(Math.min(pend, Math.max(0, 1 - u))) } }) : null),
      h('span', { class: 'pct' }, u > 9.99 ? '>999 %' : `${Math.round(u * 100)} %`));
  }
  const mld = (v, d) => Number.isFinite(v) ? `${fmt(v, d === undefined ? (v >= 10 ? 1 : 2) : d)} Mℓ/day` : '–';
  function renderSewerView() {
    const v = $('#view-sewer');
    if (!v) return;
    const rows = catchmentLedger();
    const models = townSewerModels();
    const head = h('div', { class: 'pagehead' },
      h('div', { class: 'ph-text' }, h('h1', {}, 'Sewer catchments'), h('p', { class: 'ph-sub' }, `Each treatment works in ${S.town} against the flow it receives in the sewer masterplan, the requests in this workbench that drain to it, and the gravity network of its catchment model.`)),
      h('div', { class: 'ph-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => show('models') }, icon('layers'), 'Sewer models')));
    if (!rows.length && !models.length) {
      fill(v, head, h('div', { class: 'empty' }, h('p', {}, `There is no sewer masterplan data or sewer model for ${S.town} yet.`), h('p', { class: 'muted' }, 'Add the catchment sewer models under Models; the masterplan figures for Bloemfontein and Botshabelo are built in.')));
      return;
    }
    const works = rows.filter(x => !x.proposed && x.wc && x.wc.sq);
    const over = works.filter(x => !x.wc.sq.ok), tight = works.filter(x => x.wc.sq.ok && x.wc.sq.used >= 0.85);
    const futShort = rows.filter(x => x.wc && x.wc.future && !x.wc.future.ok);
    const apprKld = rows.reduce((a, x) => a + x.apprKld, 0), pendKld = rows.reduce((a, x) => a + x.pendKld, 0);
    const nAppr = rows.reduce((a, x) => a + x.rq.approved.length, 0), nPend = rows.reduce((a, x) => a + x.rq.pending.length, 0);
    const names = (list) => listJoin(list.slice(0, 3).map(x => x.c.wwtw.replace(/ WWTW$/, ''))) + (list.length > 3 ? ` and ${list.length - 3} more` : '');
    const kpi = (k, val, sub, cls) => h('div', { class: 'kpi static' + (cls ? ' ' + cls : '') }, h('span', { class: 'k' }, k), h('span', { class: 'v' }, val), sub ? h('span', { class: 's' }, sub) : null);
    const kpis = h('div', { class: 'kpis', role: 'group', 'aria-label': 'Sewer catchments at a glance' },
      kpi('Works over design capacity', `${over.length} of ${works.length}`, over.length ? names(over) : 'every works carries its masterplan inflow', over.length ? 'bad' : ''),
      kpi('Nearly full (over 85 %)', String(tight.length), tight.length ? names(tight) : 'none close to the limit', tight.length ? 'warn' : ''),
      kpi('Short in the future', String(futShort.length), futShort.length ? `${names(futShort)} even after the planned upgrades` : 'the planned upgrades cover the masterplan growth', futShort.length ? 'warn' : ''),
      kpi('Requests approved', String(nAppr), nAppr ? `${fmtDemand(apprKld)} committed on top of the masterplan inflow` : 'none in this workbench yet'),
      kpi('Pending requests', String(nPend), nPend ? `${fmtDemand(pendKld)} awaiting a decision` : 'none awaiting a decision'),
      kpi('Catchment models', `${models.length}`, models.length ? `${models.reduce((a, m) => a + (m.pipes || 0), 0).toLocaleString('en-ZA')} pipes in the library` : 'add them under Models', models.length ? '' : 'warn'));
    const open = S.sewerOpen || null;
    const tb = h('tbody');
    for (const x of rows) {
      const isOpen = open === x.c.key, sq = x.wc && x.wc.sq, fu = x.wc && x.wc.future;
      const tog = () => { S.sewerOpen = isOpen ? null : x.c.key; renderSewerView(); };
      tb.append(h('tr', { class: 'click' + (isOpen ? ' open' : ''), tabindex: 0, 'aria-expanded': String(isOpen), onclick: tog, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tog(); } } },
        h('td', {}, h('div', { class: 'zname' }, x.c.wwtw), h('div', { class: 'small muted sub2', title: (x.c.suburbs || []).join(', ') }, `${(x.c.suburbs || []).slice(0, 4).join(', ')}${(x.c.suburbs || []).length > 4 ? '…' : ''}`)),
        h('td', { class: 'num', 'data-k': 'Design capacity' }, sq ? mld(sq.design) : '–', x.wc && Number.isFinite(x.wc.hydraulic) ? h('div', { class: 'small muted' }, `hydraulic ${mld(x.wc.hydraulic)}`) : null),
        h('td', { class: 'num', 'data-k': 'Inflow' }, sq ? mld(sq.current) : x.wc && Number.isFinite(x.wc.inflow) ? mld(x.wc.inflow) : '–', h('div', { class: 'small muted' }, x.wc && x.wc.diversion && x.wc.diversion.out && sq ? `${mld(sq.generated)} less ${fmt(x.wc.diversion.out, 0)} to ${x.wc.diversion.outTo.replace(/ WWTW$/, '')}` : x.wc && x.wc.diversion && x.wc.diversion.in ? `incl. ${fmt(x.wc.diversion.in, 0)} from ${x.wc.diversion.inFrom.map(n => n.replace(/ WWTW$/, '')).join(', ')}` : 'masterplan ADWF')),
        h('td', { class: 'num', 'data-k': 'Approved' }, x.rq.approved.length ? [String(x.rq.approved.length), h('div', { class: 'small muted' }, fmtDemand(x.apprKld))] : h('span', { class: 'muted' }, '–'), x.pastN ? h('div', { class: 'small muted' }, `${x.pastN} earlier letters`) : null),
        h('td', { class: 'num', 'data-k': 'Pending' }, x.rq.pending.length ? [String(x.rq.pending.length), h('div', { class: 'small muted' }, fmtDemand(x.pendKld))] : h('span', { class: 'muted' }, '–')),
        h('td', { class: 'barcell', 'data-k': 'Capacity used' }, x.proposed ? h('span', { class: 'small muted' }, 'proposed works') : wwtwBar(x)),
        h('td', { class: 'num', 'data-k': 'Future' }, fu ? [h('span', { class: fu.ok ? '' : 'bad' }, `${mld(fu.demand)}`), h('div', { class: 'small muted' }, `on ${mld(fu.capacity)}${fu.upgrades ? ` (+${fmt(fu.upgrades, 1)} upgrade)` : ''}`)] : h('span', { class: 'muted' }, '–')),
        h('td', { 'data-k': 'Model' }, x.models.length ? x.models.map(m => h('div', { class: 'small' }, `${fmtN(m.pipes || 0)} pipes`, m.insufficient ? h('span', { class: 'bad' }, ` · ${fmtN(m.insufficient)} over capacity`) : null)) : h('span', { class: 'small muted' }, 'no model'))));
      if (isOpen) tb.append(h('tr', { class: 'detail' }, h('td', { colspan: 8 }, catchmentDetail(x))));
    }
    const table = h('div', { class: 'tablewrap' }, h('table', { class: 'grid zones wwtwtab' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Treatment works'), h('th', { class: 'num' }, 'Design capacity'), h('th', { class: 'num' }, 'Inflow'), h('th', { class: 'num' }, 'Approved'), h('th', { class: 'num' }, 'Pending'), h('th', {}, 'Capacity used'), h('th', { class: 'num' }, 'Future'), h('th', {}, 'Model'))), tb));
    const sel = S.sewerSel && models.find(m => m._id === S.sewerSel) ? S.sewerSel : (models[0] && models[0]._id) || null;
    S.sewerSel = sel;
    const mapPanel = models.length ? h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Catchment network'), h('p', { class: 'small muted measure' }, 'Status quo peak flow as a share of each gravity pipe\'s full-bore capacity, with the approved requests added at their manholes.')),
        h('div', { class: 'row' }, h('select', { class: 'cell', 'aria-label': 'Sewer model', onchange: (ev) => { S.sewerSel = ev.target.value; renderSewerView(); } }, ...models.map(m => h('option', { value: m._id, selected: m._id === sel }, m.catchment || m.label))))),
      h('div', { class: 'mapbox sewmap big', id: 'sewViewBox' }, h('canvas', { id: 'sewViewMap', 'aria-label': 'Sewer network of the catchment' }),
        h('div', { class: 'legend' }, h('div', { class: 'lh' }, 'Capacity used'), ...[[sewerLegend()[0][1], 0.1], [sewerLegend()[1][1], (1 + sewerBands().warnRatio) / 2], [sewerLegend()[2][1], 1.2], ['rising main', NaN]].map(([t, r]) => h('div', { class: 'li' }, h('i', { style: { background: NetMapLib.ratioColor(r, NetMapLib.STYLES[S.mapStyle] || NetMapLib.STYLES.scada) } }), h('span', {}, t)))),
        h('div', { class: 'placeholder', id: 'sewViewPh' }, 'Loading the catchment model…')),
      h('div', { id: 'sewViewFacts' })) : null;
    fill(v, head, kpis,
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, `${rows.length} treatment works`), h('p', { class: 'small muted measure' }, `Inflow is the status quo average dry weather flow in the sewer masterplan that reaches each works${rows.some(x => x.wc && x.wc.diversion && (x.wc.diversion.out || x.wc.diversion.in)) ? ', after the Bloemspruit bypass of 15 Mℓ/day to the North-Eastern works' : ''}; approved requests in this workbench are added on top of it, and pending ones are shown hatched. Future is the masterplan\'s full-development flow against the design capacity after the planned upgrades. Select a works for its suburbs, constraints and planned works.`))),
        table, h('p', { class: 'small muted' }, 'Figures as the masterplan reports state them; they can be corrected per works under Settings.')),
      mapPanel);
    if (sel) drawSewerView(models.find(m => m._id === sel));
  }
  async function drawSewerView(m) {
    let e;
    try { e = await sewerEngineFor(m); } catch (err) { const ph = $('#sewViewPh'); if (ph) ph.textContent = 'The model could not be loaded: ' + err.message; return; }
    if (S.view !== 'sewer' || S.sewerSel !== m._id) return;
    const cv = $('#sewViewMap'); if (!cv) return;
    const ph = $('#sewViewPh'); if (ph) ph.hidden = true;
    let mp = S.maps.sewerView;
    if (!mp || mp.c !== cv) { mp = new NetMapLib.NetMap(cv, { style: S.mapStyle }); S.maps.sewerView = mp; mp.onStyle = (n) => setMapStyle(n); }
    if (mp.geo !== e.geo) mp.setGeometry(e.geo, {});
    mp.setMode('ratio'); mp.setData({ ratio: e.base.ratio, ratioWarn: sewerBands().warnRatio });
    mp.tooltip = (hit) => sewerTooltip(e, mp, hit, null);
    mp.resize(); mp.draw();
    const s = e.summary;
    const box = $('#sewViewFacts');
    if (box) fill(box, h('div', { class: 'facts' },
      fact('Gravity sewers', `${fmt(s.gravityKm, 1)} km`, `${fmtN(s.pipes)} pipes, ${fmtN(s.structures)} structures`),
      fact('Over capacity', `${fmtN(s.insufficient)} pipes`, `${fmt(s.insufficientKm, 1)} km at peak wet weather flow`),
      fact('Pump stations', String(s.pumps), s.pumpsShort.length ? `${s.pumpsShort.length} below their peak inflow` : 'all carry their peak inflow'),
      ...s.outfalls.slice(0, 2).map(o => fact(o.name || `Outfall ${o.id}`, mld(o.adwfKld / 1000), Number.isFinite(o.pdwfLps) ? `theoretical peak ${fmtN(o.pdwfLps)} ℓ/s` : ''))),
      e.validation ? h('p', { class: 'small muted' }, `Check against the flows stored in the model file: median difference ${fmt(e.validation.flow.median * 100, 1)} %, ${fmt0(e.validation.flow.within10 * 100)} % of ${fmtN(e.validation.pipes)} pipes within 10 %.`) : null,
      (s.warnings || []).length ? h('details', { class: 'more' }, h('summary', {}, `Notes on the model (${s.warnings.length})`), h('ul', { class: 'plainlist small' }, ...s.warnings.map(w => h('li', {}, w)))) : null);
  }
  function catchmentDetail(x) {
    const c = x.c;
    const reqRow = (q) => h('li', {}, h('button', { class: 'linkbtn', type: 'button', onclick: (ev) => { ev.stopPropagation(); openRequest(q.r._id); } }, q.r.requestNo || 'No number'), ` ${q.r.devName || q.r.address || ''}`.trimEnd(), h('span', { class: 'muted' }, q.kld ? ` – ${fmtDemand(q.kld)}` : ''), ' ', h('span', { class: 'stage ' + stageOf(q.r) }, stageLabel(stageOf(q.r))));
    const cons = c.statusQuoConstraints || [];
    const newP = c.newPipelines || [];
    const byH = {};
    for (const p of newP) { const k = p.horizon || 'other'; byH[k] = byH[k] || { len: 0, cost: 0 }; byH[k].len += num(p.lengthM) || 0; byH[k].cost += num(p.costR) || 0; }
    return h('div', { class: 'zdetail', onclick: (ev) => ev.stopPropagation() },
      h('div', { class: 'zcol' },
        h('h3', {}, 'Treatment works'),
        x.wc && x.wc.notes ? h('p', { class: 'small' }, x.wc.notes) : null,
        (c.wwtwUpgrades || []).length ? h('ul', { class: 'plainlist small' }, ...c.wwtwUpgrades.map(u => h('li', {}, `${u.what || 'Upgrade'}${Number.isFinite(num(u.capacityMld)) ? `: +${fmt(num(u.capacityMld), 1)} Mℓ/day` : ''}${Number.isFinite(num(u.costR)) ? `, R${fmt(num(u.costR) / 1e6, 1)} m` : ''}`))) : null,
        (c.suburbs || []).length ? h('p', { class: 'small muted' }, `Suburbs: ${c.suburbs.join(', ')}.`) : null,
        c.conclusions ? h('details', { class: 'more' }, h('summary', {}, 'Masterplan findings'), h('p', { class: 'small' }, c.conclusions)) : null,
        h('p', { class: 'small muted' }, c.report || '')),
      h('div', { class: 'zcol' },
        h('h3', {}, 'Requests draining here'),
        x.rq.approved.length ? [h('div', { class: 'small muted' }, `Approved: ${fmtDemand(x.apprKld)}${x.pastN ? ` (plus ${x.pastN} earlier letters)` : ''}`), h('ul', { class: 'plainlist small' }, ...x.rq.approved.slice(0, 10).map(reqRow))] : null,
        x.rq.pending.length ? [h('div', { class: 'small muted' }, `Pending: ${fmtDemand(x.pendKld)}`), h('ul', { class: 'plainlist small' }, ...x.rq.pending.slice(0, 10).map(reqRow))] : null,
        !x.rq.approved.length && !x.rq.pending.length ? h('p', { class: 'small muted' }, 'No request in this workbench drains to this works yet.') : null,
        x.pastN ? (() => { const ls = lettersForWwtw(c); const ok = ls.filter(l => letterSewer(l) === true).length, bad = ls.filter(l => letterSewer(l) === false).length; return h('p', { class: 'small muted' }, `Final letters 2024 to 2026: ${x.pastN} drain here; ${ok} found the sewer sufficient${bad ? `, ${bad} found a shortfall` : ''}.`); })() : null,
        cons.length ? [h('h3', {}, `Network sections below the spare capacity criterion (${cons.length})`), h('ul', { class: 'plainlist small' }, ...cons.slice(0, 12).map(s => h('li', {}, `${s.section}: ${s.diameterMm || '–'} mm, ${fmtN(num(s.lengthM))} m${Number.isFinite(num(s.spareCapacityPct)) ? `, ${fmt(num(s.spareCapacityPct), 1)} % spare` : ''}`)), cons.length > 12 ? h('li', { class: 'muted' }, `and ${cons.length - 12} more`) : null)] : null,
        Object.keys(byH).length ? [h('h3', {}, 'New bulk sewers in the masterplan'), h('ul', { class: 'plainlist small' }, ...Object.entries(byH).map(([k, v]) => h('li', {}, `${Planning.horizon(k) ? Planning.horizon(k).label : k}: ${fmt(v.len / 1000, 1)} km${v.cost ? `, R${fmt(v.cost / 1e6, 1)} m` : ''}`)))] : null));
  }

  // ================================================================ network explorer
  const NET_MODES = [['zone', 'Distribution zone'], ['supply', 'Supplying reservoir (traced)'], ['pmin', 'Minimum pressure'], ['pmax', 'Maximum pressure'], ['static', 'Static pressure, zero demand'], ['velocity', 'Peak velocity'], ['diameter', 'Pipe diameter'], ['material', 'Pipe material']];
  const netPadL = () => (window.innerWidth > 860 ? 352 : 0);
  function renderNetwork() {
    const v = $('#view-network');
    if (!NET_MODES.some(([k]) => k === S.netMode)) S.netMode = 'zone';
    if (!$('#netMap')) {
      fill(v, h('div', { class: 'netwrap', id: 'netWrap', 'data-map-style': S.mapStyle },
        h('div', { class: 'mapbox', id: 'netMapBox' },
          h('canvas', { id: 'netMap', 'aria-label': 'Network map' }),
          h('div', { class: 'placeholder', id: 'netPh' }, 'Loading the network…')),
        h('div', { class: 'netpanel' },
          h('div', { class: 'glass' },
            h('h2', { id: 'netTitle' }, `${S.town} water network`),
            h('p', { class: 'meta', id: 'netMeta' }),
            h('div', { class: 'k' }, 'Model'),
            h('div', { id: 'netSeg' }),
            h('label', { class: 'k', for: 'netLayer' }, 'Colour pipes by'),
            h('select', { id: 'netLayer', onchange: (e) => { S.netMode = e.target.value; lsSet('caw.netMode', S.netMode); updateNetworkMap(); } }, ...NET_MODES.map(([k, l]) => h('option', { value: k, selected: S.netMode === k }, l))),
            h('label', { class: 'k', for: 'netFind' }, 'Find'),
            h('input', { id: 'netFind', type: 'search', list: 'netFindList', placeholder: 'Node, pipe, reservoir, pump station', autocomplete: 'off', onkeydown: (e) => { if (e.key === 'Enter') findOnMap(e.target.value.trim()); }, onchange: (e) => { const t = e.target.value.trim(); if (t && $$('#netFindList option').some(o => o.value === t)) findOnMap(t); } }),
            h('datalist', { id: 'netFindList' })),
          h('div', { class: 'glass legend', id: 'netLegend' })),
        h('div', { class: 'netinfo glass', id: 'netInfo', hidden: true, 'aria-live': 'polite' })));
    }
    syncNetSeg();
    initNetworkMap();
  }
  /** the horizon switch: every horizon, the ones without a model greyed out */
  function syncNetSeg() {
    const box = $('#netSeg');
    if (!box) return;
    const avail = modelHorizons();
    if (avail.length && !avail.includes(S.netScen)) S.netScen = avail[0];
    const lab = (k) => [h('i', { class: 'hdot', style: { background: hVar(k) } }), k === 'sq' ? 'Status quo' : Planning.horizon(k).short];
    fill(box, segmented(HKEYS.map(k => [k, lab(k), !avail.includes(k)]), S.netScen, (k) => { S.netScen = k; syncNetSeg(); showNetInfo(null); initNetworkMap(); }, 'Model horizon', 'hseg'));
  }
  function initNetworkMap() {
    const cv = $('#netMap');
    if (!cv) return;
    const hk = S.netScen;
    const e = S.engines[hk];
    const ph = $('#netPh');
    if (!e || !e.geo) {
      const has = !!activeModel(S.town, hk);
      if (ph) { ph.hidden = false; ph.textContent = has || e ? `Loading the ${hLabel(hk).toLowerCase()} model…` : `There is no ${hLabel(hk).toLowerCase()} model for ${S.town} yet. Add one under Models.`; }
      const m0 = S.maps.net;
      if (m0 && m0.c === cv && m0.geo) { m0._lastView = Object.assign({}, m0.view); m0.clear(); }
      if (has && !(e && e.state === 'error')) engineReady(hk).then(() => { if (S.view === 'network' && S.netScen === hk) initNetworkMap(); }).catch(() => {});
      const t = $('#netTitle'); if (t) t.textContent = `${S.town}, ${hLabel(hk).toLowerCase()}`;
      const mt = $('#netMeta'); if (mt) mt.textContent = '';
      refreshNetLegend();
      return;
    }
    if (ph) ph.hidden = true;
    let m = S.maps.net;
    if (!m || m.c !== cv) {
      m = makeMap(cv, 'net', hk);
      m.onClick = (p) => showNetInfo(p.hit, p.hit ? null : areaInfo(p.x, p.y));
      m.onView = () => refreshNetLegend();
    }
    m.padL = netPadL();
    bindMap(m, hk, e, true);
    const cm = cmOf(hk);
    m.setMarkers(townRequests().filter(r => r.location).map(r => { const [x, y] = Geo.toTM(r.location.lat, r.location.lon, cm); return { kind: 'pt', x, y, id: r._id, label: r.requestNo || '', color: STAGE_COLORS[stageOf(r)] }; }));
    const s = e.summary;
    const nRes = s.tanks.filter(t => t.live && t.area > 0).length, nSt = (m.stations || []).length, nPrv = s.valves.filter(x => /^(PRV|PSV)$/i.test(x.type)).length;
    $('#netTitle').textContent = `${S.town}, ${hLabel(hk).toLowerCase()}`;
    $('#netMeta').textContent = `${fmtN(s.liveNodes)} nodes, ${fmtN(s.pipes)} pipes, ${nRes} reservoirs and towers, ${nSt} pump stations, ${nPrv} pressure reducing valves`;
    refreshFindList();
    updateNetworkMap();
  }
  /** suggestions for the Find box: reservoirs, pump stations, named valves and reference points */
  function refreshFindList() {
    const dl = $('#netFindList'), m = S.maps.net;
    if (!dl || !m || !m.geo) return;
    const e = S.engines[m.scen || 'sq'];
    if (!e || !e.summary) return;
    const names = new Set();
    for (const t of e.summary.tanks) if (t.live && t.name) names.add(t.name);
    for (const st of m.stations || []) if (st.name) names.add(st.name);
    for (const x of e.summary.valves) if (x.name) names.add(x.name);
    for (const L of S.mapLayers) if (L.kind === 'point') for (const f of L.feats) names.add((L.label && L.label(f)) || L.name);
    fill(dl, ...[...names].sort().slice(0, 3000).map(n => h('option', { value: n })));
  }
  function updateNetworkMap() {
    const m = S.maps.net;
    if (!m || !m.geo) return;
    const e = S.engines[m.scen || 'sq'];
    m.setData(engineMapData(e));
    m.setMode(S.netMode);
    // a zone picked in the legend stays picked across horizons while it exists in the model shown
    if (m.focusCat !== null && m.focusCat !== undefined && !(m.mode === 'zone' && categoryCounts(m, e, 'zone', false).some(c => c[2] === m.focusCat))) { m.focusCat = null; m.draw(); }
    const sel = $('#netLayer'); if (sel && sel.value !== S.netMode) sel.value = S.netMode;
    refreshNetLegend();
  }
  function refreshNetLegend() {
    const lg = $('#netLegend');
    if (!lg) return;
    const m = S.maps.net;
    if (!m || !m.geo) { fill(lg); lg.hidden = true; return; }
    lg.hidden = false;
    const st = mapStyle();
    fill(lg, legendFor(m, S.engines[m.scen || 'sq'], m.mode, { inView: true, max: 16, pick: true, onPick: () => refreshNetLegend(), symbols: false }),
      m.mode === 'zone' ? h('p', { class: 'li muted hintline' }, m.focusCat !== null && m.focusCat !== undefined ? 'Select the zone again to show all zones.' : 'Select a zone to show it on its own.') : null,
      h('div', { class: 'lh' }, 'Symbols'), h('div', { class: 'cols' }, ...legendSymbols(st).map(([t, ic]) => h('div', { class: 'li' }, ic, h('span', {}, t)))),
      layerLegend(m.scen || 'sq'));
  }
  /** reference-layer areas (SDF, priority areas, zones…) under a map point */
  function areaInfo(x, y) {
    const rows = [];
    let title = '';
    const hk = (S.maps.net && S.maps.net.scen) || 'sq';
    const here = S.mapLayers.filter(L => layerOnHorizon(L, hk));
    for (const L of here) {
      if (L.kind !== 'polygon') continue;
      for (const hit of Library.featuresAt(L, x, y).slice(0, 2)) {
        const lab = L.label ? L.label(hit.f) : '';
        const attrs = (L.fields || []).map((f, i) => [(L.aliases && L.aliases[f]) || f, hit.f.a ? hit.f.a[i] : null]).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '').slice(0, 4).map(([f, v]) => `${f} ${String(v).trim()}`).join(', ');
        const it = L.planItem ? L.planItem(hit.f) : null;
        rows.push([L.name, [lab, attrs && attrs !== lab ? attrs : '', it ? `${it.horizon === 'backlog' ? 'backlog' : hLabel(it.horizon).toLowerCase()} in the masterplan${Number.isFinite(it.demandKld) ? `, ${fmtN(it.demandKld)} kℓ/day` : ''}` : ''].filter(Boolean).join('; ') || 'inside']);
        if (!title && lab) title = lab;
      }
    }
    // dense point layers: how many points around here, and inside the zone found here
    for (const D of here) {
      if (D.kind !== 'dots') continue;
      const near = Library.dotsNear(D, x, y, 150);
      const split = (idx) => D.colorIdx >= 0 && idx.length ? ' (' + Library.dotCounts(D, D.colorIdx, idx).map(([v, n]) => `${v || 'not recorded'}: ${n.toLocaleString('en-ZA')}`).join(', ') + ')' : '';
      if (near.length) rows.push([`${D.name}, within 150 m`, near.length.toLocaleString('en-ZA') + split(near)]);
      const polys = here.filter(L => L.kind === 'polygon' && Library.featuresAt(L, x, y).length);
      const rank = (L) => L.role === 'zones' ? 0 : L.role === 'zones-future' ? 1 : /zone/i.test(L.name) ? 2 : 3;
      const zoneL = polys.sort((a, b) => rank(a) - rank(b))[0];
      if (zoneL) {
        const f = Library.featuresAt(zoneL, x, y)[0].f;
        const inside = Library.dotsInRings(D, f.r, f.b);
        rows.push([`${D.name}, in ${(zoneL.label && zoneL.label(f)) || zoneL.name}`, inside.length.toLocaleString('en-ZA') + split(inside)]);
      }
    }
    if (!rows.length) return null;
    return { eyebrow: 'Map layers here', title: title || rows[0][0], rows, at: [x, y], zoom: 600, stack: true };
  }
  function showNetInfo(hit, desc) {
    const m = S.maps.net, box = $('#netInfo');
    if (!m || !box) return;
    const hk = m.scen || 'sq';
    const e = S.engines[hk];
    const d = desc || (hit && e ? describeHit(e, hit, m) : null);
    if (!d) { box.hidden = true; m.setHighlight(null); return; }
    const isPipe = hit && (hit.kind === 'link' || hit.kind === 'closed');
    m.setHighlight({ links: isPipe && d.link !== undefined && d.link !== null ? [d.link] : null, point: !isPipe && d.at ? d.at : null });
    const acts = [];
    if (d.at) acts.push(h('button', { class: 'btn', onclick: () => m.zoomTo(d.at[0], d.at[1], d.zoom || 300) }, 'Zoom to'));
    if (d.request) acts.push(h('button', { class: 'btn primary', onclick: () => openRequest(d.request) }, 'Open request'));
    if (d.node !== undefined && S.cur && e.geo.type[d.node] === 0) {
      const i = d.node, g = e.geo;
      acts.push(h('button', { class: 'btn', onclick: () => {
        const req = S.cur.req;
        if (!req.location) { const [lat, lon] = Geo.fromTM(g.x[i], g.y[i], cmOf(hk)); req.location = { lat, lon }; }
        req.analysis.nodes = Object.assign({}, req.analysis.nodes, { [hk]: g.ids[i] });
        markDirty(); S.reqTab = 'site'; show('request');
        toast(`Node ${g.ids[i]} set as the ${hLabel(hk).toLowerCase()} connection`);
      } }, `Use as the connection for ${S.cur.req.requestNo || 'the open request'}`));
    }
    box.hidden = false;
    fill(box,
      h('div', { class: 'hd' }, h('div', { style: { minWidth: 0 } }, h('div', { class: 'eyebrow' }, d.eyebrow), h('h2', {}, d.title)),
        h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: () => showNetInfo(null) }, icon('x'))),
      d.spark ? levelSpark(d.spark) : null,
      h('dl', { class: d.stack ? 'stack' : null }, ...d.rows.flatMap(([k, val]) => [h('dt', {}, k), h('dd', {}, val)])),
      acts.length ? h('div', { class: 'acts' }, ...acts) : null);
  }
  function findOnMap(q) {
    const m = S.maps.net;
    if (!m || !m.geo || !q) return;
    const g = m.geo, ql = q.toLowerCase();
    const go = (hit, x, y, hw) => { m.zoomTo(x, y, hw); showNetInfo(hit); };
    const i = m.idIndex.get(q);
    if (i !== undefined) { go({ kind: 'node', i }, g.x[i], g.y[i], 250); return; }
    const l = m.lidIndex.get(q);
    if (l !== undefined) { const a = g.from[l]; go({ kind: 'link', l }, g.x[a], g.y[a], 250); return; }
    const byName = (list, name) => list.find(o => (name(o) || '').toLowerCase() === ql) || list.find(o => (name(o) || '').toLowerCase().includes(ql));
    const t = byName((m.tanks || []).filter(x => x.live !== false), x => x.name);
    if (t) { go({ kind: 'tank', t }, t.x, t.y, 700); return; }
    const st = byName(m.stations || [], x => x.name);
    if (st) { go({ kind: 'pump', s: st }, st.x, st.y, 400); return; }
    const vs = byName(m.valveSyms || [], x => x.v.name || x.v.id);
    if (vs) { go({ kind: 'valve', v: vs.v }, vs.x, vs.y, 250); return; }
    for (const L of S.mapLayers) {
      if (L.kind !== 'point') continue;
      const f = byName(L.feats, x => (L.label && L.label(x)) || L.name);
      if (f) { go({ kind: 'feature', layer: L, f }, f.r[0][0], f.r[0][1], 300); return; }
    }
    toast(`${q} is not in the ${hLabel(m.scen || 'sq').toLowerCase()} model`);
  }
  /** a library layer as the network map draws it (for the information card) */
  function mapLayerOf(l, d) {
    return S.mapLayers.find(x => x.id === l._id) || { id: l._id, kind: d.kind, feats: d.feats, fields: d.fields || [], color: l.color, name: l.name, symbol: layerSymbol(l), role: layerRole(l),
      label: layerLabelFn(l, d), colorOf: layerColorFn(l, d), aliases: l.fieldAliases || null, blankZero: l.blankZero || null, planItem: planItemFn(l, d) };
  }
  /** open the network map on something found elsewhere (a check, a plan item) */
  function openOnNetwork(hk, hit, at, zoom, layer) {
    if (layer && !layerVisible(layer)) { setLayerVisible(layer, true); toast(`${layer.name} is now shown on the maps`); }
    S.netScen = hk;
    show('network');
    const go = () => { const m = S.maps.net; if (!m || !m.geo) return false; m.zoomTo(at[0], at[1], zoom || 300); showNetInfo(hit); return true; };
    if (!go()) engineReady(hk).then(() => setTimeout(go, 60)).catch(() => {});
  }

  // ================================================================ models: one page per town, one model per horizon
  const HORIZON_NOTES = {
    sq: 'The existing network, as operated today.',
    backlog: 'Today\'s demand on the network with the masterplan\'s backlog works in place.',
    short: 'The masterplan network at the end of the short term, with the backlog and short-term development.',
    medium: 'The masterplan network at the end of the medium term, with the development up to then.',
    long: 'The masterplan network for the long term, with all planned development.'
  };
  /** how a derived model was made: its base model, the rules, and what this horizon has and lacks */
  function derivedBlock(k, der, s) {
    const sm = (s && s.stage && s.stage.summary) || der.summary || {};
    const lc = hLabel(k).toLowerCase();
    const km = (o) => o ? `${fmtN(o.pipes)} pipes, ${fmt(o.km, 1)} km` : '–';
    const li = [];
    if (Number.isFinite(sm.demandMld)) li.push(`Demand ${fmt(sm.demandMld, 1)} Mℓ/day: today's ${fmt(Number.isFinite(sm.todayMld) ? sm.todayMld : sm.demandMld - (sm.growthMld || 0) - (sm.developmentMld || 0), 1)}, growth in existing suburbs ${fmt(sm.growthMld || 0, 1)}, new development ${fmt(sm.developmentMld || 0, 1)}.`);
    if (sm.worksLeftOut) li.push(`Works of later horizons left out: ${km(sm.worksLeftOut)}.`);
    if ((sm.reservoirsLeftOut || []).length) li.push(`Reservoirs not built yet: ${listJoin(sm.reservoirsLeftOut)}.`);
    if ((sm.reservoirsAsToday || []).length) li.push(`Reservoirs as they are today: ${listJoin(sm.reservoirsAsToday)}.`);
    if ((sm.zonesNotYetRezoned || []).length) li.push(`Zones whose new reservoirs come later, so that their re-zoning waits: ${listJoin(sm.zonesNotYetRezoned)}.`);
    if ((sm.areasNotYetMoved || []).length) li.push(`Areas still supplied as today, moving zone later: ${sm.areasNotYetMoved.map(x => typeof x === 'string' ? x.replace(' -> ', ' to ') : `${x.from} to ${x.to} (${fmtN(x.kld)} kℓ/day today)`).join('; ')}.`);
    if (sm.todaysPipesKept) li.push(`Today's pipes kept until the works that replace them are in place: ${km(sm.todaysPipesKept)}${sm.reopened ? `; ${fmtN(sm.reopened)} pipes the long-term model decommissions stay in service because nothing else supplies their area yet` : ''}.`);
    if (sm.demandMovedKld > 0) li.push(`${fmtN(sm.demandMovedKld)} kℓ/day of existing demand that the long-term model supplies through later works is taken at the nearest supplied junction.`);
    const bf = Object.entries(sm.broughtForward || {}).filter(([, m]) => m > 0);
    const base = activeModel(S.town, der.from || 'long'), sqNow = activeModel(S.town, 'sq');
    const stale = (base && der.fromAssetId && base.assetId !== der.fromAssetId) || (sqNow && der.sqAssetId && sqNow.assetId !== der.sqAssetId);
    return h('details', { class: 'more', open: true },
      h('summary', {}, 'How this model was made'),
      h('p', { class: 'small measure' }, `The ${hAdj(der.from || 'long')} model${der.fromFile ? ` (${der.fromFile})` : ''} with the works, reservoirs and demand of later horizons taken out, and today's supply where re-zoning is not due yet${der.year ? `: the network as the masterplan has it ${k === 'backlog' ? 'now' : `by ${der.year}`}` : ''}.`),
      stale ? h('div', { class: 'notice warn' }, 'The status quo or long-term model was replaced after this model was derived from them. This model still follows the earlier files and needs to be derived again.') : null,
      bf.length ? h('div', { class: 'notice warn' }, `Later works this model needs to connect its development, which the masterplan phases after the ${lc}: ${bf.map(([i, m]) => `${i} (${fmtN(m)} m)`).join(', ')}.`) : null,
      h('ul', { class: 'plainlist small' }, ...li.map(t => h('li', {}, t))),
      (der.rules || []).length ? h('details', { class: 'more' }, h('summary', {}, 'Rules used for every derived model'), h('ol', { class: 'small' }, ...der.rules.map(t => h('li', {}, t)))) : null);
  }
  /** what the baseline simulation shows: junctions with demand below the minimum pressure (where), and reservoirs that run empty */
  function baselineFacts(e, k) {
    const g = e.geo, b = e.base, s = e.summary;
    if (!g || !b) return null;
    let n = 0, low = 0, neg = 0;
    const byZone = new Map();
    for (let i = 0; i < g.nN; i++) {
      if (g.type[i] !== 0 || !(g.aadd[i] > 0)) continue;
      n++;
      if (b.pmin[i] < S.settings.minPressure) low++;
      if (b.pmin[i] < 0) { neg++; const z = zoneAt(g, i, k) || 'no zone'; byZone.set(z, (byZone.get(z) || 0) + 1); }
    }
    const empty = [];
    if (b.tanks && b.tankSeries && b.tankSeries.length) {
      const byId = new Map(s.tanks.map(t => [t.id, t]));
      b.tanks.forEach((ti, j) => {
        const t = byId.get(g.ids[ti]);
        if (!t || !t.live || !(t.area > 0)) return;
        let lo = Infinity; for (const row of b.tankSeries) lo = Math.min(lo, row[1][j] - t.bottom);
        if (lo <= t.minLevel + 0.05) empty.push(t.name || t.id);
      });
    }
    const where = [...byZone].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([z, c]) => `${z} ${fmtN(c)}`).join(', ');
    return h('div', { class: 'basefacts' },
      h('p', { class: 'small muted' }, `Baseline simulation, ${fmt0(s.durationH)} h, without any request:`),
      h('div', { class: 'facts' },
        fact(`Junctions below ${S.settings.minPressure} m`, `${fmtN(low)} of ${fmtN(n)}`, `junctions with demand whose lowest pressure in the simulation is below ${S.settings.minPressure} m`),
        fact('Below 0 m', fmtN(neg), 'junctions where the model cannot meet the demand at some time'),
        fact('Reservoirs that run empty', empty.length ? `${empty.length}` : 'none')),
      neg || empty.length ? h('p', { class: 'small muted' }, [neg ? `Below 0 m mostly in ${where}.` : '', empty.length ? `Running empty: ${listJoin(empty)}.` : ''].filter(Boolean).join(' ')) : null);
  }
  function renderModels() {
    const v = $('#view-models');
    if (!v) return;
    const store = canStore() && S.me.canEdit !== false;
    fill(v,
      h('div', { class: 'pagehead' },
        h('div', { class: 'ph-text' }, h('h1', {}, `${S.town} models`),
          h('p', { class: 'ph-sub' }, 'One hydraulic model per horizon. Each request is tested on every model here, so the response speaks to today, to the backlog works and to the masterplan\'s short-, medium- and long-term networks.')),
        h('div', { class: 'ph-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => toggleAddTown() }, icon('plus'), 'Add a town'))),
      h('div', { id: 'addTown', hidden: true }),
      h('div', { class: 'hlist' }, ...HKEYS.map(k => modelCard(k, store))),
      sewerModelsPanel(store),
      !store ? h('p', { class: 'small muted' }, S.local ? 'Local mode: a model opened here is used in this browser session only.' : 'Only editors of this workbench can add models to the library. You can open a model from your computer for this session.') : null,
      complexTable(),
      h('div', { class: 'panel', id: 'bvCheck', hidden: true }),
      h('div', { class: 'panel', id: 'cpCheck', hidden: true }));
    refreshModelChecks();
  }
  function toggleAddTown() {
    const box = $('#addTown');
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    const add = () => {
      const name = String($('#newTown').value || '').trim().replace(/\s+/g, ' ');
      if (name.length < 2) { toast('Enter the name of the town'); return; }
      const pretty = name.replace(/\b\w/g, c => c.toUpperCase());
      if (!S.extraTowns.includes(pretty)) { S.extraTowns.push(pretty); lsSet('caw.extraTowns', S.extraTowns); }
      townsFromData(); renderTownSel(); switchTown(pretty);
      toast(`${pretty} added. Add its status quo model next.`, 5000);
    };
    fill(box, h('div', { class: 'panel' }, h('div', { class: 'row' },
      h('label', { class: 'sr-only', for: 'newTown' }, 'Town name'),
      h('input', { id: 'newTown', class: 'grow', placeholder: 'Town, e.g. Botshabelo or Thaba Nchu', onkeydown: (e) => { if (e.key === 'Enter') add(); } }),
      h('button', { class: 'btn primary', type: 'button', onclick: add }, 'Add town'),
      h('button', { class: 'btn quiet', type: 'button', onclick: () => { box.hidden = true; } }, 'Cancel')),
      h('p', { class: 'small muted' }, 'A town appears for everyone once a model is added to the library for it.')));
    setTimeout(() => { const i = $('#newTown'); if (i) i.focus(); }, 30);
  }
  function modelCard(k, store) {
    const e = S.engines[k];
    const doc = activeModel(S.town, k);
    const s = e && e.summary;
    const val = s && s.validation;
    const hz = Planning.horizon(k);
    const der = (e && e.source && e.source.local) ? null : (doc && doc.derived) || (e && e.source && e.source.derived) || null;
    const status = s ? (der ? `Derived from the ${hAdj(der.from || 'long')} model${der.fromFile ? ` (${der.fromFile})` : ''}` : `${s.jobName}${e.source && e.source.local ? ', opened from this computer' : ''}`)
      : e ? e.text : doc ? (der ? `Derived from the ${hAdj(der.from || 'long')} model; loads when needed` : 'In the library; loads when needed') : 'No model yet';
    const acts = [];
    if (store) acts.push(h('button', { class: 'btn' + (doc ? '' : ' primary'), type: 'button', title: der ? 'Use a model file for this horizon instead of the derived model' : null, onclick: () => uploadModel(k) }, icon('plus'), doc ? (der ? 'Replace with a file' : 'Replace') : 'Add model'));
    acts.push(h('button', { class: 'btn', type: 'button', onclick: () => openLocalModel(k) }, 'Open from this computer'));
    if (doc && !e) acts.push(h('button', { class: 'btn', type: 'button', onclick: () => { engineReady(k).catch(err => toast(err.message)); renderModels(); } }, 'Load now'));
    if (s) acts.push(h('button', { class: 'btn', type: 'button', onclick: () => { S.netScen = k; show('network'); } }, icon('map'), 'Show on the map'));
    if (s && S.caps.downloads) acts.push(h('button', { class: 'btn quiet', type: 'button', title: 'The model as an EPANET input file, in a zip', onclick: () => exportModel(k) }, icon('download'), 'EPANET file'));
    let body = null;
    if (s) {
      const nRes = s.tanks.filter(t => t.live && t.area > 0).length, nOn = s.pumps.filter(q => !q.off).length, nPrv = s.valves.filter(x => /^(PRV|PSV)$/i.test(x.type)).length;
      const planned = s.tanks.filter(t => t.planned).length;
      const rows = [];
      rows.push(['File', (e.source && e.source.file) || (doc && doc.fileName) || '–']);
      if (doc && doc.uploadedAt) rows.push(['Added', dateZA(doc.uploadedAt)]);
      rows.push(['Simulation', `${fmt0(s.durationH)} h, hydraulic step ${fmt(s.hydStepH * 60, 0)} min, demand pattern × ${s.patternMultiplier}, ${s.rules} rules and ${s.controls} time controls, EPANET 2.3 (${s.engineKind === 'js' ? 'JavaScript' : 'WebAssembly'})`]);
      rows.push(['Check against the stored results', der ? `not applicable: the stored results are those of the ${hAdj(der.from || 'long')} model` : val && val.head && Number.isFinite(val.head.median) ? `heads: median difference ${fmt(val.head.median, 3)} m, 99% within ${fmt(val.head.p99, 2)} m (${fmtN(val.nodes)} nodes); flows: 99% within ${fmt(val.flow.p99, 2)} ℓ/s` : 'the model file holds no stored results to compare']);
      rows.push(['Stored fire flows', s.fires && s.fires.length ? `${s.fires.length} (${s.fires.slice(0, 4).map(f => `${f.q} ℓ/s at ${f.node}`).join(', ')}${s.fires.length > 4 ? ', …' : ''}), ${s.firesIncluded ? 'included in' : 'left out of'} the simulations` : 'none']);
      if (s.deadNodes) rows.push(['Disconnected nodes', `${fmtN(s.deadNodes)} (decommissioned or closed pipes, left out of the simulation)`]);
      for (const w of s.warnings || []) rows.push(['Note', w]);
      const ovs = (s.overlays || []).filter(o => o.demand > 0 || o.pipes);
      body = [h('div', { class: 'facts' },
        fact('Junctions', fmtN(s.nodes)), fact('Pipes', fmtN(s.pipes)), fact('Reservoirs and towers', planned ? `${nRes} (${planned} planned)` : String(nRes)),
        fact('Pumps in service', `${nOn} of ${s.pumps.length}`), fact('Pressure reducing valves', String(nPrv)), fact('Demand', `${fmt(s.demandAADD * 86.4 / 1000, 1)} Mℓ/day`),
        der ? null : fact('Heads match', val && val.head && Number.isFinite(val.head.p99) ? `${fmt(val.head.p99, 2)} m` : '–', '99% of the heads are within this of the results stored in the model file')),
      baselineFacts(e, k),
      der ? derivedBlock(k, der, s) : null,
      ovs.length ? h('details', { class: 'more' }, h('summary', {}, `Approved developments added to this model (${ovs.length}, ${fmt(ovs.reduce((a, o) => a + o.demand, 0) * 86.4, 1)} kℓ/day)`),
        h('ul', { class: 'plainlist small' }, ...ovs.map(o => h('li', {}, `${o.label}: ${fmt(o.demand * 86.4, 1)} kℓ/day${o.pipes ? `, ${o.pipes} layout pipes (${fmtN(o.length)} m, ${o.newNodes} new junctions)` : ''}${o.unplaced ? `; ${o.unplaced} points too far from the network` : ''}`)))) : null,
      h('details', { class: 'more' }, h('summary', {}, 'Model details'), h('dl', { class: 'deflist' }, ...rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])))];
    } else if (e && e.state !== 'error') {
      body = h('div', { class: 'runrow' }, h('span', {}, 'Loading'), h('div', { class: 'progress' }, h('i', { style: { width: Math.round(100 * (e.frac || 0)) + '%', background: hVar(k) } })), h('span', { class: 'small muted' }, e.text));
    } else if (e && e.state === 'error') body = h('div', { class: 'notice bad' }, e.text);
    return h('section', { class: 'hcard' + (s || doc ? '' : ' none'), style: hStyle(k), 'aria-label': `${hz.label} model` },
      h('div', { class: 'hc-head' },
        h('div', { class: 'hc-title' }, h('h2', {}, hz.label), h('p', { class: 'small muted' }, HORIZON_NOTES[k])),
        h('div', { class: 'row hc-acts' }, ...acts)),
      h('p', { class: 'hc-status' + (s ? '' : ' muted') }, status),
      body);
  }
  /** pick a model file */
  function pickModelFile() { return new Promise((resolve) => { const inp = $('#fileWLZ'); inp.value = ''; inp.onchange = () => resolve(inp.files[0] || null); inp.click(); }); }
  async function openLocalModel(k) {
    const file = await pickModelFile(); if (!file) return;
    try { toast(`Opening ${file.name}…`, 20000); await loadEngineFromFile(k, file); toast(`${file.name} opened as the ${hLabel(k).toLowerCase()} model for this session`); }
    catch (e) { toast('The model could not be opened: ' + e.message, 7000); }
    if (S.view === 'models') renderModels();
  }
  async function uploadModel(k) {
    const file = await pickModelFile(); if (!file) return;
    try {
      toast(`Checking ${file.name}…`, 30000);
      const bytes = await loadEngineFromFile(k, file);
      const s = S.engines[k].summary;
      toast('Adding the model to the library…', 60000);
      const up = await S.caps.assets.upload(new Blob([bytesToB64(bytes)], { type: 'text/plain' }), { type: 'text/plain' });
      const doc = { town: S.town, scenario: k, label: s.jobName, jobName: s.jobName, fileName: file.name, assetId: up.id, sizeBytes: file.size, uploadedAt: new Date().toISOString(), uploadedBy: S.me.id || '', active: true, nodes: s.nodes, pipes: s.pipes };
      for (const old of S.models.filter(m => m.town === S.town && Planning.horizonKey(m.scenario) === k && m.active !== false)) await S.caps.db.collection('models').doc(old._id).update({ active: false });
      await S.caps.db.collection('models').doc(slug(S.town + '-' + k + '-' + Date.now())).set(doc);
      // the engine opened from the file is kept; the library copy is used from the next visit
      toast(`${hLabel(k)} model added to the library for ${S.town}`);
    } catch (e) { toast('The model was not stored: ' + (e.code || e.message), 7000); }
    if (S.view === 'models') renderModels();
  }
  async function exportModel(k) {
    const e = S.engines[k];
    if (!e || !e.summary) return;
    try {
      const r = await e.exportInp();
      const d = e.source && !e.source.local ? e.source.derived : null;
      const base = d ? `${S.town} ${hLabel(k).toLowerCase()} model, derived from ${String(d.fromFile || 'the long-term model').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, '-')}` : `${S.town} ${hLabel(k).toLowerCase()} ${String(e.summary.jobName || 'model').replace(/[\\/:*?"<>|]+/g, '-')}`;
      const bytes = Docx.zip([{ name: base + '.inp', data: r.text }]);
      await offerDownload(base + ' EPANET.zip', new Blob([bytes], { type: 'application/zip' }));
    } catch (err) { toast('The model could not be exported: ' + err.message); }
  }
  /** reservoir complexes of every loaded horizon with the storage parameters the backup storage check uses */
  function complexTable() {
    const engs = HKEYS.map(k => [k, S.engines[k]]).filter(([, e]) => e && e.summary);
    if (!engs.length) return null;
    const names = new Map();
    for (const [k, e] of engs) for (const c of e.summary.complexes || []) { const n = names.get(c.name) || { name: c.name, by: {} }; n.by[k] = c; names.set(c.name, n); }
    if (!names.size) return null;
    const res = S.settings.reservoirs || {};
    const canEdit = canApprove();
    const inp = (name, key, def) => h('input', { class: 'cell', inputmode: 'decimal', 'aria-label': `${name}: ${key}`, value: res[name] && res[name][key] !== undefined ? res[name][key] : '', placeholder: String(def), disabled: canEdit ? null : true,
      onchange: (ev) => { S.settings.reservoirs = S.settings.reservoirs || {}; const r = S.settings.reservoirs[name] = S.settings.reservoirs[name] || {}; const x = num(ev.target.value); if (Number.isFinite(x)) r[key] = x; else delete r[key]; const b = $('#saveRes'); if (b) b.disabled = false; } });
    const first = (n) => n.by.sq || Object.values(n.by)[0];
    const all = [...names.values()].sort((a, b) => (first(b).volumeMl || 0) - (first(a).volumeMl || 0));
    const LIM = 10, rows = S.cxAll ? all : all.slice(0, LIM);
    const maxCap = Math.max(1, ...all.flatMap(r => Object.values(r.by).map(c => c.volumeMl || 0)));
    const capCell = (c) => c ? h('div', { class: 'cap' }, h('span', {}, fmt(c.volumeMl, 1)), h('i', { style: { width: Math.max(2, Math.round(100 * (c.volumeMl || 0) / maxCap)) + '%' } })) : h('span', { class: 'muted' }, '–');
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Reservoir complexes'), h('p', { class: 'small muted' }, 'Tanks on one site at the same top water level are assessed together. Operational fluctuation is the share of the capacity cycled in normal operation, not counted as backup. Leave a value blank to use the default.')),
        canEdit ? h('button', { class: 'btn primary', id: 'saveRes', type: 'button', disabled: true, onclick: async () => { await saveSettings(); const b = $('#saveRes'); if (b) b.disabled = true; } }, 'Save parameters') : null),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Complex'), ...engs.map(([k]) => h('th', { class: 'num', style: hStyle(k) }, h('span', { class: 'hname' }, Planning.horizon(k).short), h('div', { class: 'cs' }, 'Mℓ'))),
          h('th', { class: 'num' }, 'Top water level (m)'), h('th', {}, 'Fluctuation %, now and future'), h('th', {}, 'Fire storage kℓ, now and future'), h('th', {}, 'Required hours'))),
        h('tbody', {}, ...rows.map(r => h('tr', {}, h('td', {}, h('div', { class: 'nm' }, r.name), h('div', { class: 'sub' }, (first(r).tankNames || []).join(', '))),
          ...engs.map(([k]) => h('td', { class: 'num' }, capCell(r.by[k]))), h('td', { class: 'num' }, fmt(first(r).twl, 1)),
          h('td', {}, h('div', { class: 'row nowrap tight' }, inp(r.name, 'fluctuation', S.settings.defaultFluctuation), inp(r.name, 'fluctuationFuture', 'same'))),
          h('td', {}, h('div', { class: 'row nowrap tight' }, inp(r.name, 'fireStorageKl', 0), inp(r.name, 'fireStorageKlFuture', 'same'))),
          h('td', {}, inp(r.name, 'requiredHours', S.settings.requiredHours))))))),
      all.length > LIM ? h('div', { class: 'row center' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.cxAll = !S.cxAll; renderModels(); } }, S.cxAll ? 'Show the largest only' : `Show all ${all.length} complexes`)) : null);
  }

  // ---- model checks: boundary-valve registers and critical points from the library against a model
  /** point layers drawn with a symbol ('valve' or 'target'): current registers before superseded copies, shown layers first, then the bigger ones */
  function pointLayers(sym) {
    return townLayers().filter(l => l.kind === 'point' && layerSymbol(l) === sym)
      .sort((a, b) => (Number(b.siteContext !== false) - Number(a.siteContext !== false)) || (Number(layerVisible(b)) - Number(layerVisible(a))) || ((b.count || 0) - (a.count || 0)));
  }
  function refreshModelChecks() {
    const bv = $('#bvCheck'), cp = $('#cpCheck');
    if (bv) fillBvCheck(bv);
    if (cp) fillCpCheck(cp);
  }
  function checkHead(title, meta, tools) {
    return h('div', { class: 'panel-head' }, h('div', { class: 'grow' }, h('h2', {}, title), h('p', { class: 'small muted measure' }, meta)), h('div', { class: 'row tools' }, ...tools));
  }
  function checkTools(cands, l, hk, onLayer, onHk) {
    const out = [];
    if (cands.length > 1) out.push(h('select', { class: 'cell', 'aria-label': 'Layer to check', onchange: (ev) => onLayer(ev.target.value) }, ...cands.map(x => h('option', { value: x._id, selected: x === l }, x.name))));
    out.push(segmented(HKEYS.map(k => [k, k === 'sq' ? 'Status quo' : Planning.horizon(k).short, !(S.engines[k] && S.engines[k].geo)]), hk, onHk, 'Model', 'small'));
    return out;
  }
  /** a check's table as a CSV file (UTF-8 with a byte-order mark, so spreadsheet programs read Ø and – correctly) */
  const csvCell = (v) => { const s = v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v); return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  function csvButton(head, filename, rowsFn) {
    if (!S.caps.downloads) return;
    const tools = head.querySelector('.tools');
    if (tools) tools.prepend(h('button', { class: 'btn', type: 'button', title: 'Save the full table as a CSV file', onclick: () => offerDownload(filename, '﻿' + rowsFn().map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n') }, icon('download'), 'CSV'));
  }
  const latLonOf = (x, y, hk) => { const [lat, lon] = Geo.fromTM(x, y, cmOf(hk)); return [lat.toFixed(6), lon.toFixed(6)]; };
  const rowKeys = (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.currentTarget.click(); } };
  /** shared start of both checks: which layer, which model, the layer's data */
  async function checkSetup(box, sym, sel, refill) {
    const seq = box._seq = (box._seq || 0) + 1;
    const cands = pointLayers(sym);
    if (!cands.length) { box.hidden = true; fill(box); return null; }
    box.hidden = false;
    const l = cands.find(x => x._id === sel.layer) || cands[0];
    sel.layer = l._id;
    const hk = S.engines[sel.scen] && S.engines[sel.scen].geo ? sel.scen : 'sq';
    const e = S.engines[hk];
    const tools = checkTools(cands, l, hk, (id) => { sel.layer = id; sel.all = false; sel.orph = false; refill(); }, (s) => { sel.scen = s; refill(); });
    if (!e || !e.geo) return { seq, l, hk, e: null, tools };
    let d = null, err = null;
    try { d = await loadLayer(l); } catch (x) { err = x; }
    if (box._seq !== seq) return null;
    return { seq, l, hk, e, d, err, tools };
  }
  /** what a boundary-valve register says about a valve: 'closed' (a zone boundary), 'open' (decommissioned, or not a valve) or 'proposed' */
  function bvExpect(texts, status, hk) {
    const s = String(status === null || status === undefined ? '' : status).trim().toLowerCase();
    if (texts.some(t => /\bnot an? (bv|boundary)/i.test(t))) return 'open';
    if (/decommission|abandon|removed|redundant|^open/.test(s)) return 'open';
    const proposed = s ? /propos|planned|future/.test(s) : texts.some(t => /\bpropos/i.test(t));
    if (proposed) return hk !== 'sq' ? 'closed' : 'proposed';
    return 'closed';
  }
  /** each register valve against the model's closed pipes and valves, and the closed links no register valve explains */
  function compareBoundaryValves(e, hk, l, d) {
    const g = e.geo, fields = d.fields || [];
    const stField = l.colorField && fields.includes(l.colorField) ? l.colorField : fields.find(f => /^status$/i.test(f)) || null;
    const txt = (v) => v === null || v === undefined ? '' : String(v).trim();
    const zc = fields.map((f, k) => [f, k]).filter(([f]) => /zone|^pmz/i.test(f) || /zone/i.test((l.fieldAliases || {})[f] || ''))
      .map(([f, k]) => [f, d.feats.filter(x => x.a && txt(x.a[k])).length]).sort((p, q) => q[1] - p[1]);
    const zField = zc.length && zc[0][1] ? zc[0][0] : null;
    const ks = stField ? fields.indexOf(stField) : -1, kz = zField ? fields.indexOf(zField) : -1;
    const label = layerLabelFn(l, d);
    const rows = d.feats.map((f, i) => {
      const [x, y] = toModelXY(d, f.r[0][0], f.r[0][1], hk);
      const nc = nearestClosed(e, x, y, 400);
      const closed = !!(nc && nc.d <= BV_MATCH_M);
      const pipe = closed ? nc : nearestLinkAny(e, x, y, BV_MATCH_M);
      const a = f.a || [];
      const status = ks >= 0 ? txt(a[ks]) : '';
      const expect = bvExpect(a.filter(v => typeof v === 'string'), status, hk);
      const verdict = expect === 'proposed' ? 'proposed' : expect === 'open' ? (closed ? 'closed' : 'agree') : closed ? 'agree' : pipe ? 'open' : 'nopipe';
      return { f, i, x, y, nc, closed, pipe, status, zone: kz >= 0 ? txt(a[kz]) : '', expect, verdict, name: (label && label(f)) || `Valve ${i + 1}` };
    });
    const list = closedLinks(e), orphans = [];
    for (const c of list) {
      let best = Infinity;
      for (const r of rows) {
        if (r.x < c.b[0] - 3000 || r.x > c.b[2] + 3000 || r.y < c.b[1] - 3000 || r.y > c.b[3] + 3000) continue;
        for (let q = 0; q + 3 < c.pts.length; q += 2) { const dd = segDistXY(r.x, r.y, c.pts[q], c.pts[q + 1], c.pts[q + 2], c.pts[q + 3]); if (dd < best) best = dd; }
      }
      if (best <= BV_MATCH_M) continue;
      const a = g.from[c.l], b = g.to[c.l], za = zoneAt(g, a, hk), zb = zoneAt(g, b, hk);
      orphans.push({ l: c.l, d: best, za, zb, between: !!(za && zb && za !== zb), valve: isValveLink(g, c.l) || g.ltype[c.l] > 2, at: [(g.x[a] + g.x[b]) / 2, (g.y[a] + g.y[b]) / 2] });
    }
    const far = (o) => Number.isFinite(o.d) ? o.d : 1e9;
    orphans.sort((p, q) => (q.between - p.between) || (q.valve - p.valve) || (far(q) - far(p)));
    return { rows, orphans, nClosed: list.length, stField, zField };
  }
  /** each critical point read at its nearest model junction: ground level and the baseline pressure range */
  function compareCriticalPoints(e, hk, l, d) {
    const g = e.geo, b = e.base, fields = d.fields || [], crit = S.settings;
    const kel = fields.findIndex(f => /^(elev|height|ground|z$)/i.test(f));
    const ksrc = fields.findIndex(f => /^source$/i.test(f));
    const label = layerLabelFn(l, d);
    return d.feats.map((f, i) => {
      const [x, y] = toModelXY(d, f.r[0][0], f.r[0][1], hk);
      const a = f.a || [];
      const n = nearestJunction(e, x, y, CP_MATCH_M);
      const el = kel >= 0 ? Number(a[kel]) : NaN;
      const r = { f, i, x, y, n, name: (label && label(f)) || `Point ${i + 1}`, src: ksrc >= 0 && a[ksrc] ? String(a[ksrc]).trim() : '', survey: el > 0 ? el : NaN, ground: NaN, zone: '', pmin: NaN, pmax: NaN, tmin: NaN };
      if (n) {
        r.ground = g.elev[n.i]; r.zone = zoneAt(g, n.i, hk);
        if (b) { r.pmin = b.pmin[n.i]; r.pmax = b.pmax[n.i]; r.tmin = b.tmin[n.i]; }
      }
      r.verdict = !n ? 'off' : !b ? 'wait' : r.pmin < -1 ? 'nosupply' : r.pmin < crit.minPressure ? 'low' : r.pmax > crit.maxStatic ? 'high' : 'ok';
      return r;
    });
  }
  const BV_VERDICT = { open: ['warn', 'Open in the model'], closed: ['warn', 'Still closed in the model'], agree: ['ok', 'Agrees'], nopipe: ['neutral', 'Pipe not modelled'], proposed: ['neutral', 'Proposed'] };
  async function fillBvCheck(box) {
    const sel = S.bvSel;
    const c = await checkSetup(box, 'valve', sel, () => fillBvCheck(box));
    if (!c) return;
    const { l, hk, e, d, tools } = c;
    const head = checkHead('Boundary valves against the model',
      `A register valve counts as closed in the ${hLabel(hk).toLowerCase()} model when a closed pipe or valve lies within ${BV_MATCH_M} m of it. Decommissioned valves, and points the register marks as not a boundary valve, should be open. Where no model pipe passes within ${BV_MATCH_M} m the main is not in the model and the valve is not compared. Select a row to see it on the map.`, tools);
    if (!e) { fill(box, head, h('p', { class: 'muted small' }, 'Waiting for the model…')); return; }
    if (!d) { fill(box, head, h('div', { class: 'notice warn' }, `${l.name} could not be read: ${c.err ? c.err.message : 'no data'}`)); return; }
    const cmp = compareBoundaryValves(e, hk, l, d), R = cmp.rows, g = e.geo, L = mapLayerOf(l, d);
    const cnt = (v) => R.filter(r => r.verdict === v).length;
    const nAgree = cnt('agree'), nOpen = cnt('open'), nStill = cnt('closed'), nProp = cnt('proposed'), nNo = cnt('nopipe'), comparable = nAgree + nOpen + nStill;
    const nBetween = cmp.orphans.filter(o => o.between).length;
    const stats = h('div', { class: 'facts' },
      fact('Valves in the register', fmtN(R.length)),
      fact('Agree with the model', comparable ? `${fmtN(nAgree)} of ${fmtN(comparable)} (${Math.round(100 * nAgree / comparable)}%)` : fmtN(nAgree)),
      fact('Closed in the register, open in the model', String(nOpen)),
      nStill ? fact('Should be open, closed in the model', String(nStill)) : null,
      fact('Pipe not in the model', String(nNo)),
      nProp ? fact('Proposed', String(nProp)) : null,
      fact('Closed in the model, not in the register', `${cmp.orphans.length} of ${cmp.nClosed}`, `${nBetween} of them lie between two zones`));
    const groups = new Map();
    for (const r of R) {
      const k = cmp.stField ? (r.status || 'Not recorded') : 'All valves';
      const o = groups.get(k) || { n: 0, agree: 0, differ: 0, other: 0, col: cmp.stField ? statusColor(l, r.status) || l.color : l.color };
      o.n++; if (r.verdict === 'agree') o.agree++; else if (r.verdict === 'proposed' || r.verdict === 'nopipe') o.other++; else o.differ++;
      groups.set(k, o);
    }
    const pc = (a, n) => (100 * a / n).toFixed(2) + '%';
    const brk = h('div', { class: 'brk' }, ...[...groups.entries()].sort((a, b) => b[1].n - a[1].n).flatMap(([k, o]) => [
      h('div', { class: 'st' }, h('span', { class: 'dot', style: { background: o.col || '#8a99a3' } }), k),
      h('div', { class: 'bar', role: 'img', 'aria-label': `${o.agree} agree, ${o.differ} differ, ${o.other} not compared` },
        h('i', { class: 'a', style: { width: pc(o.agree, o.n) } }), h('i', { class: 'b', style: { width: pc(o.differ, o.n) } }), h('i', { class: 'c', style: { width: pc(o.other, o.n) } })),
      h('div', { class: 'n' }, `${o.agree} of ${o.n} agree${o.differ ? `, ${o.differ} differ` : ''}${o.other ? `, ${o.other} not compared` : ''}`)]));
    const key = h('div', { class: 'legendrow' },
      h('span', {}, h('i', { style: { background: 'var(--ok)' } }), 'agrees with the model'),
      h('span', {}, h('i', { style: { background: 'var(--warn)' } }), 'differs from the model'),
      h('span', {}, h('i', { style: { background: 'var(--ink-3)' } }), 'not compared: pipe not modelled, or proposed'));
    const order = { open: 0, closed: 1, nopipe: 2, agree: 3, proposed: 4 };
    const sorted = R.slice().sort((a, b) => (order[a.verdict] - order[b.verdict]) || natCmp(a.name, b.name));
    const LIM = 25, shown = sel.all ? sorted : sorted.slice(0, LIM);
    const inModel = (r) => r.closed ? [h('div', {}, `Closed ${linkDesc(g, r.nc.l)}`), h('div', { class: 'sub' }, `${fmt0(r.nc.d)} m from the register position`)]
      : [h('div', {}, r.pipe ? `Open ${linkDesc(g, r.pipe.l)}, ${fmt0(r.pipe.d)} m away` : `No model pipe within ${BV_MATCH_M} m`),
        h('div', { class: 'sub' }, r.nc ? `nearest closed link ${fmt0(r.nc.d)} m away` : 'no closed link within 400 m')];
    const cols = ['Valve', cmp.stField ? 'Register status' : null, cmp.zField ? 'Zone' : null, 'In the model', 'Result'].filter(Boolean);
    const table = h('div', { class: 'tablewrap' }, h('table', { class: 'grid mc' },
      h('thead', {}, h('tr', {}, ...cols.map(t => h('th', {}, t)))),
      h('tbody', {}, ...shown.map(r => h('tr', { class: 'click', tabindex: 0, title: 'Show on the map', onkeydown: rowKeys,
        onclick: () => openOnNetwork(hk, { kind: 'feature', layer: L, f: r.f }, [r.x, r.y], 250, l) },
        h('td', { class: 'nm' }, r.name),
        cmp.stField ? h('td', {}, r.status ? h('span', { class: 'row nowrap tight' }, h('span', { class: 'dot', style: { background: statusColor(l, r.status) || l.color } }), r.status) : h('span', { class: 'muted' }, '–')) : null,
        cmp.zField ? h('td', { class: 'small' }, r.zone || '–') : null,
        h('td', { class: 'small' }, inModel(r)),
        h('td', {}, h('span', { class: 'pill ' + BV_VERDICT[r.verdict][0] }, BV_VERDICT[r.verdict][1])))))));
    const more = sorted.length > LIM ? h('div', { class: 'row center' }, h('button', { class: 'btn quiet', onclick: () => { sel.all = !sel.all; fillBvCheck(box); } }, sel.all ? 'Show fewer' : `Show all ${sorted.length} valves`)) : null;
    const O = cmp.orphans, OL = 30, oShown = sel.orph ? O : O.slice(0, OL);
    const orph = O.length ? h('details', { class: 'more', open: sel.orphOpen ? true : null, ontoggle: (ev) => { sel.orphOpen = ev.target.open; } },
      h('summary', {}, `Closed in the model, no register valve within ${BV_MATCH_M} m (${O.length})`),
      h('p', { class: 'small muted measure' }, `Closed pipes and valves of the ${hLabel(hk).toLowerCase()} model that no valve in ${l.name} accounts for. The ${nBetween} between two different zones come first, modelled valve links before closed pipes, the farthest from any register valve first: these are boundary valves missing from the register, or boundaries that have moved.`),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid mc' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Model link'), h('th', {}, 'Zones either side'), h('th', { class: 'num' }, 'Nearest register valve'))),
        h('tbody', {}, ...oShown.map(o => h('tr', { class: 'click', tabindex: 0, title: 'Show on the map', onkeydown: rowKeys, onclick: () => openOnNetwork(hk, { kind: 'closed', l: o.l }, o.at, 250) },
          h('td', {}, h('div', { class: 'nm' }, `Closed ${linkDesc(g, o.l)}`), h('div', { class: 'sub' }, o.valve ? 'modelled boundary valve' : `${fmt0(g.len[o.l])} m long`)),
          h('td', { class: 'small' }, o.between ? `${o.za} and ${o.zb}` : (o.za || o.zb || '–')),
          h('td', { class: 'num' }, Number.isFinite(o.d) ? `${fmt0(o.d)} m` : 'over 3 km')))))),
      O.length > OL ? h('div', { class: 'row center' }, h('button', { class: 'btn quiet', onclick: () => { sel.orph = !sel.orph; sel.orphOpen = true; fillBvCheck(box); } }, sel.orph ? 'Show fewer' : `Show all ${O.length}`)) : null) : null;
    csvButton(head, `Boundary valves against the ${hLabel(hk).toLowerCase()} model.csv`, () => [
      ['Register', 'Valve', 'Register status', 'Zone', 'Result', 'Model link', 'Model link status', 'Distance (m)', 'Nearest closed link', 'Nearest closed link (m)', 'Latitude', 'Longitude'],
      ...sorted.map(r => { const lk = r.closed ? r.nc : r.pipe; return [l.name, r.name, r.status, r.zone, BV_VERDICT[r.verdict][1], lk ? g.lids[lk.l] : '', r.closed ? 'closed' : lk ? 'open' : 'no model pipe', lk ? Math.round(lk.d) : '', r.nc ? g.lids[r.nc.l] : '', r.nc ? Math.round(r.nc.d) : '', ...latLonOf(r.x, r.y, hk)]; }),
      ...O.map(o => [`${hLabel(hk)} model`, '', '', o.between ? `${o.za} | ${o.zb}` : (o.za || o.zb), 'Closed in the model, not in the register', g.lids[o.l], 'closed', '', '', Number.isFinite(o.d) ? Math.round(o.d) : '', ...latLonOf(o.at[0], o.at[1], hk)])]);
    fill(box, head, stats, brk, key, table, more, orph);
  }
  /** model pressure range at a point against the design band (minimum pressure to maximum static) */
  function pressStrip(pmin, pmax, crit) {
    const W = 132, H = 14, top = Math.max(100, crit.maxStatic + 10);
    const X = (p) => 1 + (W - 2) * Math.max(0, Math.min(1, p / top));
    const kids = [sv('rect', { class: 'trk', x: 0, y: 5, width: W, height: 4, rx: 2 }),
      sv('rect', { class: 'band', x: X(crit.minPressure), y: 3, width: Math.max(0, X(crit.maxStatic) - X(crit.minPressure)), height: 8, rx: 2 })];
    if (Number.isFinite(pmin) && Number.isFinite(pmax)) {
      const cls = pmin < -1 ? 'rng bad' : pmin < crit.minPressure || pmax > crit.maxStatic ? 'rng warn' : 'rng';
      const x0 = X(pmin), x1 = Math.max(X(pmax), x0 + 3);
      kids.push(sv('rect', { class: cls, x: x0, y: 4, width: x1 - x0, height: 6, rx: 3 }));
      if (pmin < -1) kids.push(sv('rect', { class: 'cap', x: 0, y: 1, width: 2.5, height: 12, rx: 1 }));
    }
    for (const p of [crit.minPressure, crit.maxStatic]) kids.push(sv('line', { class: 'tick', x1: X(p), x2: X(p), y1: 0, y2: H }));
    return sv('svg', { class: 'pstrip', width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `model ${fmt0(pmin)} to ${fmt0(pmax)} m; design range ${crit.minPressure} to ${crit.maxStatic} m` }, ...kids);
  }
  const CP_VERDICT = { nosupply: ['bad', 'No supply in the model'], low: ['warn', 'Below minimum'], high: ['warn', 'Above maximum'], ok: ['ok', 'Within criteria'], off: ['neutral', 'Not on the model'], wait: ['neutral', 'Simulating…'] };
  async function fillCpCheck(box) {
    const sel = S.cpSel;
    const c = await checkSetup(box, 'target', sel, () => fillCpCheck(box));
    if (!c) return;
    const { l, hk, e, d, tools } = c, crit = S.settings;
    const head = checkHead('Critical points in the model',
      `Each point is read at the nearest junction of the ${hLabel(hk).toLowerCase()} model (within ${CP_MATCH_M} m) over the baseline simulation and checked against ${crit.minPressure} m minimum and ${crit.maxStatic} m maximum pressure. A negative minimum means the model cannot meet the demand there at that time (for example a reservoir running empty), not a real pressure.`, tools);
    if (!e) { fill(box, head, h('p', { class: 'muted small' }, 'Waiting for the model…')); return; }
    if (!d) { fill(box, head, h('div', { class: 'notice warn' }, `${l.name} could not be read: ${c.err ? c.err.message : 'no data'}`)); return; }
    const R = compareCriticalPoints(e, hk, l, d), g = e.geo, L = mapLayerOf(l, d);
    const cnt = (v) => R.filter(r => r.verdict === v).length;
    const on = R.filter(r => r.n).length, okMin = R.filter(r => r.n && r.pmin >= crit.minPressure).length;
    const stats = h('div', { class: 'facts' },
      fact('Critical points', String(R.length)),
      fact('On the model', `${on}`, `within ${CP_MATCH_M} m of a junction`),
      fact(`At least ${crit.minPressure} m throughout`, e.base ? String(okMin) : '–'),
      fact(`Below ${crit.minPressure} m`, e.base ? String(cnt('low')) : '–'),
      fact('No supply in the model', e.base ? String(cnt('nosupply')) : '–'),
      fact(`Above ${crit.maxStatic} m`, e.base ? String(R.filter(r => r.n && r.pmax > crit.maxStatic).length) : '–'));
    const order = { nosupply: 0, low: 1, high: 2, ok: 3, wait: 4, off: 5 };
    const sev = (r) => r.verdict === 'nosupply' || r.verdict === 'low' ? r.pmin : r.verdict === 'high' ? -r.pmax : 0;
    const sorted = R.slice().sort((a, b) => (order[a.verdict] - order[b.verdict]) || ((sev(a) - sev(b)) || 0) || natCmp(a.name, b.name));
    const LIM = 25, shown = sel.all ? sorted : sorted.slice(0, LIM);
    const ground = (r) => {
      if (!r.n) return '–';
      const dz = Number.isFinite(r.survey) ? r.survey - r.ground : NaN;
      return [h('div', {}, `${Number.isFinite(r.survey) ? fmt0(r.survey) : '–'} / ${fmt0(r.ground)}`), Number.isFinite(dz) && Math.abs(dz) >= 5 ? h('div', { class: 'sub' }, `survey ${dz > 0 ? '+' : ''}${fmt0(dz)} m`) : null];
    };
    const low = (r) => !r.n || !Number.isFinite(r.pmin) ? '–' : [h('div', {}, r.pmin < -1 ? 'no supply' : `${fmt0(r.pmin)} m`), h('div', { class: 'sub' }, `at ${hhmm(r.tmin)}`)];
    const table = h('div', { class: 'tablewrap' }, h('table', { class: 'grid mc' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Point'), h('th', {}, 'Zone and model node'), h('th', { class: 'num' }, 'Ground (m), survey / model'), h('th', {}, 'Pressure in the model'), h('th', { class: 'num' }, 'Lowest'), h('th', { class: 'num' }, 'Highest'), h('th', {}, 'Result'))),
      h('tbody', {}, ...shown.map(r => h('tr', { class: 'click', tabindex: 0, title: 'Show on the map', onkeydown: rowKeys, onclick: () => openOnNetwork(hk, { kind: 'feature', layer: L, f: r.f }, [r.x, r.y], 250, l) },
        h('td', { class: 'nm' }, r.name, r.src ? h('div', { class: 'sub' }, r.src) : null),
        h('td', { class: 'small' }, r.n ? [h('div', {}, r.zone || '–'), h('div', { class: 'sub' }, `node ${g.ids[r.n.i]}, ${fmt0(r.n.d)} m away`)] : `no junction within ${CP_MATCH_M} m`),
        h('td', { class: 'num' }, ground(r)),
        h('td', {}, r.n && e.base ? pressStrip(r.pmin, r.pmax, crit) : null),
        h('td', { class: 'num' }, low(r)),
        h('td', { class: 'num' }, r.n && Number.isFinite(r.pmax) ? `${fmt0(r.pmax)} m` : '–'),
        h('td', {}, h('span', { class: 'pill ' + CP_VERDICT[r.verdict][0] }, CP_VERDICT[r.verdict][1])))))));
    const key = h('div', { class: 'legendrow' },
      h('span', {}, h('i', { style: { background: 'var(--ok-soft)', border: '1px solid var(--rule)' } }), `design band ${crit.minPressure}–${crit.maxStatic} m`),
      h('span', {}, h('i', { style: { background: 'var(--accent)' } }), 'lowest to highest in the model'),
      h('span', {}, h('i', { style: { background: 'var(--bad)', width: '4px' } }), 'below zero: no supply'));
    const more = sorted.length > LIM ? h('div', { class: 'row center' }, h('button', { class: 'btn quiet', onclick: () => { sel.all = !sel.all; fillCpCheck(box); } }, sel.all ? 'Show fewer' : `Show all ${sorted.length} points`)) : null;
    csvButton(head, `Critical points in the ${hLabel(hk).toLowerCase()} model.csv`, () => [
      ['Point', 'Source', 'Zone', 'Model node', 'Node distance (m)', 'Survey elevation (m)', 'Model ground (m)', 'Lowest pressure (m)', 'Lowest at', 'Highest pressure (m)', 'Result', 'Latitude', 'Longitude'],
      ...sorted.map(r => [r.name, r.src, r.zone, r.n ? g.ids[r.n.i] : '', r.n ? Math.round(r.n.d) : '', Number.isFinite(r.survey) ? r.survey : '', Number.isFinite(r.ground) ? r.ground.toFixed(1) : '',
        Number.isFinite(r.pmin) ? (r.pmin < -1 ? 'no supply' : r.pmin.toFixed(1)) : '', Number.isFinite(r.tmin) ? hhmm(r.tmin) : '', Number.isFinite(r.pmax) ? r.pmax.toFixed(1) : '', CP_VERDICT[r.verdict][1], ...latLonOf(r.x, r.y, hk)])]);
    fill(box, head, stats, table, key, more);
  }

  // ================================================================ models: the sewer models of the catchments
  function sewerModelsPanel(store) {
    const list = townSewerModels();
    const cats = townCatchments();
    const missing = cats.filter(c => !/proposed/i.test(c.wwtw) && !list.some(m => { const mc = catchmentOfModel(m); return mc && mc.key === c.key; }));
    const row = (m) => {
      const e = S.sewerEngines[m._id];
      const val = m.validation;
      return h('li', { class: 'smodel' },
        h('div', { class: 'grow' }, h('div', { class: 'zname' }, m.catchment || m.label),
          h('div', { class: 'small muted' }, `${m.fileName || ''}${m.uploadedAt ? `, added ${dateZA(m.uploadedAt)}` : ''}`),
          h('div', { class: 'small' }, `${fmtN(m.pipes || 0)} pipes, ${fmtN(m.structures || 0)} structures, ${fmt(m.gravityKm || 0, 1)} km gravity${m.pumps ? `, ${m.pumps} pump stations` : ''}${m.insufficient ? ` · ${fmtN(m.insufficient)} pipes over capacity` : ''}`),
          val ? h('div', { class: 'small muted' }, `Flows against the model file's stored results: ${fmt0(val.within10 * 100)} % of ${fmtN(val.pipes)} pipes within 10 %${m.uhSource ? ` (${m.uhSource} unit hydrographs)` : ''}`) : m.uhSource ? h('div', { class: 'small muted' }, `${m.uhSource} unit hydrographs`) : null,
          e && e.state === 'error' ? h('div', { class: 'small bad' }, e.text) : null),
        h('div', { class: 'row' },
          h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.sewerSel = m._id; show('sewer'); } }, icon('map'), 'Map'),
          store ? h('button', { class: 'btn quiet', type: 'button', onclick: () => uploadSewerModel(m) }, 'Replace') : null,
          store ? h('button', { class: 'btn quiet', type: 'button', onclick: async () => { try { await S.caps.db.collection('models').doc(m._id).update({ active: false }); toast(`${m.catchment || m.label} model removed from the library`); } catch (err) { toast('Not removed: ' + (err.code || err.message)); } } }, 'Remove') : null));
    };
    return h('section', { class: 'panel', id: 'sewerModels' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Sewer models'), h('p', { class: 'small muted measure' }, 'One sewer network model per treatment works catchment (.slz). The workbench reads the pipes, manholes, pump stations and land parcels, and analyses each request from its connection manhole to the works.')),
        store ? h('button', { class: 'btn primary', type: 'button', onclick: () => uploadSewerModel(null) }, icon('plus'), 'Add sewer model') : null),
      list.length ? h('ul', { class: 'plainlist smodels' }, ...list.map(row)) : h('p', { class: 'small muted' }, `No sewer model for ${S.town} yet.`),
      missing.length ? h('p', { class: 'small muted' }, `Masterplan catchments without a model: ${missing.map(c => c.wwtw).join(', ')}.`) : null,
      h('div', { id: 'sewUpload' }, ...(S.sewUp || [])));
  }
  function pickSewerFile() { return new Promise((resolve) => { const inp = $('#fileSLZ'); inp.value = ''; inp.onchange = () => resolve(inp.files[0] || null); inp.click(); }); }
  /** read a sewer model file, show what was found, and store it for a catchment */
  async function uploadSewerModel(replace) {
    const file = await pickSewerFile(); if (!file) return;
    // the panel can be redrawn while a file is read (the library updates), so the message is kept and put back each time
    const say = (...k) => { S.sewUp = k; const box = $('#sewUpload'); if (box) fill(box, ...k); };
    say(h('div', { class: 'runrow' }, h('span', {}, file.name), h('div', { class: 'progress' }, h('i', { style: { width: '40%' } })), h('span', { class: 'small muted' }, 'reading the model')));
    const tmp = new SewerEngine({});
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const r = await tmp.parse(bytes);
      const s = r.summary;
      const cm = s.srs && s.srs.wkt ? Geo.cmFromWkt(s.srs.wkt) : townCm();
      const cells = new Set(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const n of r.model.nodes) { const x = n[1], y = n[2]; if (!Number.isFinite(x) || !Number.isFinite(y)) continue; cells.add(`${Math.floor(x / SEWER_CELL)},${Math.floor(y / SEWER_CELL)}`); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      const guess = (replace && catchmentOfModel(replace)) || catchmentByName(file.name) || catchmentByName((s.outfalls[0] || {}).name || '');
      const cats = townCatchments();
      const sel = h('select', { id: 'sewCat' }, ...cats.map(c => h('option', { value: c.key, selected: guess && guess.key === c.key }, c.wwtw)), h('option', { value: '', selected: !guess }, 'Another works (type its name)'));
      const other = h('input', { id: 'sewCatName', placeholder: 'Treatment works name', value: guess ? '' : file.name.replace(/\.[^.]+$/, '').replace(/\s*(sq|status quo|_v\d+|_ca).*$/i, '') });
      const val = r.validation;
      say(h('div', { class: 'notice' },
        h('p', {}, `${file.name}: ${fmtN(s.pipes)} pipes (${fmt(s.gravityKm, 1)} km gravity, ${fmt(s.risingKm, 1)} km rising mains), ${fmtN(s.structures)} structures, ${s.pumps} pump stations, ${s.diversions} diversions${s.userHydrographs ? `, ${s.userHydrographs} measured or given inflows` : ''}.`),
        h('p', { class: 'small' }, `Land parcels: ${Object.entries(s.ue).map(([k, v]) => `${fmtN(v)} UE on UH ${k}`).slice(0, 6).join(', ') || 'none found'}. Outfall${s.outfalls.length > 1 ? 's' : ''}: ${s.outfalls.slice(0, 3).map(o => `${o.name || o.id} ${fmt(o.adwfKld / 1000, 2)} Mℓ/day`).join(', ')}.`),
        val ? h('p', { class: 'small' }, `Peak flows against the results stored in the file: median ${fmt(val.flow.median * 100, 1)} %, ${fmt0(val.flow.within10 * 100)} % of ${fmtN(val.pipes)} pipes within 10 %${val.chosen && val.chosen.uh ? `, with the ${val.chosen.uh} unit hydrographs` : ''}.`) : h('p', { class: 'small muted' }, 'The file holds no stored results to check against.'),
        (s.warnings || []).length ? h('ul', { class: 'plainlist small' }, ...s.warnings.map(w => h('li', {}, w))) : null,
        h('details', { class: 'more' }, h('summary', {}, `Tables in the file (${(r.tables || []).length})`), h('p', { class: 'small muted' }, (r.tables || []).map(t => `${t.name} (${t.rows})`).join(', '))),
        h('div', { class: 'fgrid' }, h('div', { class: 'field' }, h('label', { for: 'sewCat' }, 'Treatment works catchment'), sel), h('div', { class: 'field' }, h('label', { for: 'sewCatName' }, 'Name, if not listed'), other)),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', type: 'button', onclick: async (ev) => {
            ev.target.disabled = true;
            const c = cats.find(x => x.key === sel.value);
            const name = c ? c.wwtw : String(other.value || '').trim() || file.name;
            try {
              toast('Adding the sewer model to the library…', 60000);
              // the works the main outfall discharges to carries the catchment's name (model files hold the suburb there)
              const main = s.outfalls[0];
              if (main) for (const nd of r.model.nodes) if (String(nd[0]) === String(main.id)) nd[5] = name;
              const up = await S.caps.assets.upload(new Blob([JSON.stringify(r.model)], { type: 'application/json' }), { type: 'application/json' });
              const doc = { kind: 'sewer', town: S.town, catchment: name, label: name, fileName: file.name, assetId: up.id, sizeBytes: file.size, uploadedAt: new Date().toISOString(), uploadedBy: S.me.id || '', active: true,
                modelDate: file.lastModified ? new Date(file.lastModified).toISOString() : null, cm, bbox: [x0, y0, x1, y1].map(v => Math.round(v)), cells: [...cells],
                pipes: s.pipes, structures: s.structures, gravityKm: round2(s.gravityKm), pumps: s.pumps, insufficient: s.insufficient,
                outfalls: s.outfalls.slice(0, 4).map((o, j) => ({ id: o.id, name: j ? o.name : name, adwfKld: round2(o.adwfKld), pdwfLps: round2(o.pdwfLps) })),
                uh: s.uh, uhSource: (r.model.meta && r.model.meta.uhSource) || null, validation: val ? { pipes: val.pipes, median: round2(val.flow.median), within10: round2(val.flow.within10) } : null };
              const olds = S.sewerModels.filter(m => m.town === S.town && m.active !== false && (replace ? m._id === replace._id : (catchmentOfModel(m) && c && catchmentOfModel(m).key === c.key)));
              for (const o of olds) await S.caps.db.collection('models').doc(o._id).update({ active: false });
              await S.caps.db.collection('models').doc(slug(S.town + '-sewer-' + name + '-' + Date.now())).set(doc);
              toast(`${name} sewer model added for ${S.town}`);
              say();
            } catch (err) { toast('The sewer model was not stored: ' + (err.code || err.message), 7000); ev.target.disabled = false; }
          } }, 'Add to the library'),
          h('button', { class: 'btn quiet', type: 'button', onclick: () => say() }, 'Cancel'))));
    } catch (err) {
      say(h('div', { class: 'notice bad' }, `${file.name} could not be read: ${err.message}`));
    } finally { tmp.terminate(); }
  }

  // ================================================================ library: documents and map layers
  const KIND_LABEL = { polygon: 'areas', line: 'lines', point: 'points', dots: 'points (dense)' };
  /** how a new layer is drawn, from what it shows */
  const ROLE_DEFAULTS = {
    zones: { style: 'outline' }, 'zones-future': { style: 'dashed', show: false }, 'pressure-zones': { style: 'outline', show: false },
    sdf: { style: 'fill' }, 'urban-edge': { style: 'dashed' }, 'growth-boundary': { style: 'dashed' }, phda: { style: 'fill', show: false }, integration: { style: 'fill', show: false }, nodes: { style: 'fill', show: false },
    backlog: { style: 'fill' }, cadastral: { style: 'outline', show: false }, suburbs: { style: 'outline' }, households: { show: false }, 'land-cover': { style: 'fill', show: false }, development: { style: 'fill' }, register: { style: 'outline', show: false }, 'sewer-catchments': { style: 'outline', show: false },
    bv: { show: false }, cp: { show: false }, other: { show: false }
  };
  function renderLibrary() {
    const v = $('#view-library');
    if (!v) return;
    const store = canStore() && S.me.canEdit !== false;
    const can = (x) => x.local || (store && !x.local);
    fill(v,
      h('div', { class: 'pagehead' }, h('div', { class: 'ph-text' }, h('h1', {}, 'Library'),
        h('p', { class: 'ph-sub' }, `${S.town}'s masterplans, reports and map layers. Each request is checked against the map layers at its site and searched for in the documents.`))),
      docsPanel(townDocs(), store, can),
      drawingsPanel(),
      layersPanel(townLayers(), store, can),
      !store ? h('p', { class: 'small muted' }, S.local ? 'Local mode: documents and layers opened here are kept for this session only.' : 'Only editors of this workbench can add documents and layers. You can still search them and choose which layers you see.') : null);
  }
  function docsPanel(docs, store, can) {
    const used = demandInUse();
    const dmSub = (d) => { const s = d.summary || {}; const ys = s.years || []; return [d.fileName !== d.title ? d.fileName : '', s.areas ? `${fmtN(s.areas)} small areas in ${s.subPlaces} sub-places` : '', ys.length ? `${ys[0]} to ${ys[ys.length - 1]}` : '', used && used._id === d._id ? 'used for requests' : ''].filter(Boolean).join(', '); };
    const rows = docs.map(d => h('tr', {},
      h('td', {}, h('div', { class: 'nm' }, d.title || d.fileName), h('div', { class: 'sub' }, isDemandDoc(d) ? dmSub(d) : [d.fileName !== d.title ? d.fileName : '', d.pages ? `${d.pages} pages${d.emptyPages ? `, ${d.emptyPages} without text` : ''}` : (d.kindOfFile || ''), d.chars ? `${fmtN(Math.round(d.chars / 1000))}k characters` : ''].filter(Boolean).join(', '))),
      h('td', {}, isDemandDoc(d) ? 'Demand model'
        : can(d) ? h('select', { class: 'cell', 'aria-label': `Type of ${d.title || d.fileName}`, onchange: (e) => updateDoc(d, { kind: e.target.value }) }, ...DOC_KINDS.map(k => h('option', { selected: d.kind === k }, k))) : (d.kind || '–')),
      h('td', { class: 'small muted' }, d.uploadedAt ? dateZA(d.uploadedAt) : (d.local ? 'this session' : '')),
      h('td', { class: 'right' }, h('div', { class: 'row nowrap tight', style: { justifyContent: 'flex-end' } },
        isDemandDoc(d) ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { S.plansTab = 'demand'; S.dmSel = d._id; S.dmQ = ''; show('plans'); } }, 'Show') : null,
        can(d) ? h('button', { class: 'btn quiet', type: 'button', onclick: () => removeDoc(d) }, 'Remove') : null))));
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Masterplans and reports'),
        h('p', { class: 'small muted' }, 'PDF, Word (.docx) or text, and the demand model workbook (.xlsm or .xlsx). The water masterplan\'s development schedule and the demand model\'s growth per sub-place feed the Plans page. Scanned PDFs without a text layer cannot be read.')),
        h('button', { class: 'btn primary', type: 'button', onclick: () => addDocuments() }, icon('plus'), store ? 'Add document' : 'Open a document')),
      S.libNotice ? h('div', { class: 'notice ' + (S.libNotice.level || 'bad') + ' row nowrap' }, h('span', { class: 'grow' }, S.libNotice.text),
        h('button', { class: 'btn quiet', type: 'button', 'aria-label': 'Dismiss', onclick: () => { S.libNotice = null; renderLibrary(); } }, icon('x'))) : null,
      docs.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ...['Document', 'Type', 'Added', ''].map(t => h('th', {}, t)))), h('tbody', {}, ...rows)))
        : h('div', { class: 'empty' }, h('p', {}, 'No documents yet.'), h('p', { class: 'muted' }, 'Add the water masterplan first, then the SDF report, condition assessments and other reports.')),
      docs.length ? h('div', { class: 'row' },
        h('label', { class: 'search grow' }, icon('search'), h('span', { class: 'sr-only' }, 'Search the documents'),
          h('input', { id: 'docQ', type: 'search', placeholder: 'Search the documents, e.g. Brandkop, LT12, Universitas', onkeydown: (e) => { if (e.key === 'Enter') runDocSearch(); } })),
        h('button', { class: 'btn', type: 'button', onclick: () => runDocSearch() }, 'Search')) : null,
      h('div', { id: 'docResults' }));
  }
  function layersPanel(layers, store, can) {
    const rows = [];
    const q = (S.libQ || '').trim().toLowerCase();
    const shown = layers.map((l, k) => [l, k]).filter(([l]) => !q || [l.name, Planning.roleLabel(layerRole(l)), l.note, l.source, l.sourceFile].join(' ').toLowerCase().includes(q));
    // grouped as the roles are grouped, each group under its own heading
    for (const [group, roles] of Planning.ROLE_GROUPS) {
      const inGroup = shown.filter(([l]) => Planning.roleGroup(layerRole(l)) === group);
      if (!inGroup.length) continue;
      const on = inGroup.filter(([l]) => layerVisible(l)).length;
      rows.push(h('tr', { class: 'group' }, h('th', { colspan: 5, scope: 'rowgroup' }, h('span', {}, group), h('span', { class: 'muted small' }, ` ${inGroup.length} layer${inGroup.length > 1 ? 's' : ''}, ${on} on your maps`))));
      inGroup.sort((a, b) => (roles.indexOf(layerRole(a[0])) - roles.indexOf(layerRole(b[0]))) || a[0].name.localeCompare(b[0].name));
      for (const [l, k] of inGroup) rows.push(...layerRows(l, k, can));
    }
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Map layers'),
        h('p', { class: 'small muted' }, 'Shapefiles (a zip per layer, or the .shp, .shx, .dbf, .prj and .cpg together) and KML or KMZ files. "On my maps" is your own choice; the layer\'s default for everyone is set under Edit.')),
        h('div', { class: 'row' },
          layers.length > 6 ? h('label', { class: 'search' }, icon('search'), h('span', { class: 'sr-only' }, 'Find a layer'), h('input', { type: 'search', placeholder: 'Find a layer', value: S.libQ || '', oninput: (e) => { S.libQ = e.target.value; renderLibrary(); const i = $('#view-library input[type=search]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } })) : null,
          h('button', { class: 'btn primary', type: 'button', onclick: () => addLayers() }, icon('plus'), store ? 'Add layer' : 'Open a layer'))),
      layers.length ? (rows.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'grid layers' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Layer'), h('th', {}, 'Shows'), h('th', { class: 'center' }, 'On my maps'), h('th', {}, 'Colour'), h('th', {}, ''))), h('tbody', {}, ...rows))) : h('p', { class: 'muted small' }, 'No layer matches.'))
        : h('div', { class: 'empty' }, h('p', {}, 'No map layers yet.'), h('p', { class: 'muted' }, 'Start with the erven (to find sites by erf number), suburbs and the SDF development areas.')));
  }
  /** a layer's row in the library table (and its editing row when open) */
  function layerRows(l, k, can) {
    const rows = [];
    {
      const col = l.color || LAYER_COLORS[k % LAYER_COLORS.length];
      const ed = can(l);
      const role = layerRole(l);
      const open = S.libEdit === l._id;
      rows.push(h('tr', { class: open ? 'sel' : null },
        h('td', {}, h('div', { class: 'row nowrap tight' }, layerSwatch(l.kind, l.kind === 'point' ? layerSymbol(l) : l.lineStyle || l.style, col, true),
          h('div', { class: 'grow' }, h('div', { class: 'nm' }, l.name), h('div', { class: 'sub' }, `${fmtN(l.count || 0)} ${KIND_LABEL[l.kind] || l.kind}${l.requestNo ? `, request ${l.requestNo}` : ''}${l.town ? '' : ', whole municipality'}`), l.note ? h('div', { class: 'sub' }, l.note) : null))),
        h('td', {}, ed ? h('select', { class: 'cell', 'aria-label': `What ${l.name} shows`, onchange: (e) => updateLayer(l, Object.assign({ role: e.target.value }, e.target.value === 'cadastral' && !l.keyField ? { keyField: Library.guessKeyField(l.fields || []) } : {})) },
          ...Planning.ROLES.map(([r, t]) => h('option', { value: r, selected: role === r }, t))) : Planning.roleLabel(role)),
        h('td', { class: 'center' }, h('input', { type: 'checkbox', checked: layerVisible(l), 'aria-label': `Show ${l.name} on my maps`, onchange: (e) => setLayerVisible(l, e.target.checked) })),
        h('td', {}, h('input', { type: 'color', class: 'swatchpick', value: col, 'aria-label': `Colour of ${l.name}`, disabled: ed ? null : true, onchange: (e) => updateLayer(l, { color: e.target.value }) })),
        h('td', { class: 'right' }, h('button', { class: 'btn quiet', type: 'button', 'aria-expanded': String(open), onclick: () => { S.libEdit = open ? null : l._id; renderLibrary(); } }, open ? 'Done' : 'Edit'))));
      if (open) rows.push(h('tr', { class: 'detail' }, h('td', { colspan: 5 }, layerDetails(l, ed, col))));
    }
    return rows;
  }
  /** the editing row of a layer: drawing, colours, labels, erf numbers and a GIS style file */
  function layerDetails(l, ed, col) {
    const fields = l.fields || [];
    const dis = ed ? null : true;
    const role = layerRole(l);
    const sel = (label, value, options, onch, id) => h('div', { class: 'field' }, h('label', { for: id }, label), h('select', { id, disabled: dis, onchange: (e) => onch(e.target.value) }, ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
    const autoOk = !!autoField(l, fields);
    const colourBy = l.colorField || (l.autoColor === false || !autoOk ? '__one' : '');
    const parts = [];
    if (l.kind === 'polygon') parts.push(sel('Drawing', l.style || 'fill', [['fill', 'Filled'], ['outline', 'Outline'], ['dashed', 'Dashed outline']], (v) => updateLayer(l, { style: v }), 'ld_style'));
    if (l.kind === 'point') parts.push(sel('Symbol', layerSymbol(l), [['diamond', 'Marker'], ['valve', 'Boundary valve'], ['target', 'Critical point']], (v) => updateLayer(l, { symbol: v }), 'ld_sym'));
    if (fields.length) parts.push(sel('Colour', colourBy, [...(autoOk ? [['', role === 'zones' || role === 'zones-future' ? 'Same as the network zones' : 'Automatic (SDF and masterplan colours)']] : []), ['__one', 'One colour'], ...fields.map(f => [f, 'By ' + f])],
      (v) => updateLayer(l, v === '__one' ? { colorField: null, autoColor: false } : v === '' ? { colorField: null, autoColor: true } : { colorField: v }), 'ld_col'));
    if (fields.length && l.kind !== 'dots') parts.push(sel('Labels', Array.isArray(l.labelFields) && l.labelFields.length === 1 ? l.labelFields[0] : '', [['', l.kind === 'point' ? 'Layer name' : 'Automatic'], ...fields.map(f => [f, f])], (v) => updateLayer(l, { labelFields: v ? [v] : null }), 'ld_lab'));
    if (l.kind === 'polygon') parts.push(sel('Erf number field', l.keyField || '', [['', 'None (not used to find erven)'], ...fields.map(f => [f, f])], (v) => updateLayer(l, { keyField: v || null }), 'ld_key'));
    {
      // which horizons' maps draw the layer
      const fut = HKEYS.filter(k => k !== 'sq');
      const cur = !Array.isArray(l.horizons) || !l.horizons.length ? '' : HKEYS.every(k => l.horizons.includes(k)) ? 'all' : l.horizons.length === 1 && l.horizons[0] === 'sq' ? 'sq' : fut.every(k => l.horizons.includes(k)) && !l.horizons.includes('sq') ? 'future' : '';
      const auto = horizonsText(layerHorizons(Object.assign({}, l, { horizons: null })));
      parts.push(sel('Maps', cur, [['', `Automatic (${auto || 'every map'})`], ['all', 'Every map'], ['sq', 'Status quo maps'], ['future', 'Future maps']],
        (v) => updateLayer(l, { horizons: v === '' ? null : v === 'all' ? HKEYS.slice() : v === 'sq' ? ['sq'] : fut }), 'ld_hz'));
    }
    const L = S.mapLayers.find(x => x.id === l._id);
    const cats = L ? layerCategories(L).slice(0, 16) : [];
    return h('div', { class: 'stack' },
      h('div', { class: 'fgrid' }, ...parts,
        h('div', { class: 'field' }, h('span', { class: 'flabel' }, 'For everyone'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: l.show !== false, disabled: dis, onchange: (e) => { const vis = Object.assign({}, S.layerVis); delete vis[l._id]; S.layerVis = vis; lsSet('caw.layerVis', vis); updateLayer(l, { show: e.target.checked }); } }), h('span', {}, 'Shown on the maps by default')))),
      (role === 'zones' || role === 'zones-future') && l.colorField && l.colorMap && Object.keys(l.colorMap).length ? h('p', { class: 'small muted' }, `The ${role === 'zones' ? 'status quo' : 'future'} maps colour their distribution zones with these colours: each model zone takes the colour of the area most of its nodes lie in.`) : null,
      cats.length && (l.colorField || (L && L.autoColors)) ? h('div', {}, h('p', { class: 'flabel' }, 'Category colours'),
        h('div', { class: 'catedit' }, ...cats.map(([v, c, n]) => h('label', { class: 'ck' }, h('input', { type: 'color', class: 'swatchpick', value: c || col, disabled: dis, 'aria-label': `Colour of ${v}`, onchange: (e) => updateLayer(l, { colorMap: Object.assign({}, l.colorMap || {}, { [v]: e.target.value }) }) }), h('span', {}, `${v} (${n})`))))) : null,
      h('div', { class: 'row' },
        ed && fields.length ? h('button', { class: 'btn', type: 'button', onclick: () => importStyle(l), title: 'Colours from a QGIS (.qml), SLD (.sld) or ArcGIS Pro (.lyrx) style file' }, icon('layers'), 'Colours from a style file') : null,
        l.colorMap && Object.keys(l.colorMap).length && ed ? h('button', { class: 'btn quiet', type: 'button', onclick: () => updateLayer(l, { colorMap: null }) }, 'Reset colours') : null,
        h('span', { class: 'grow' }),
        ed ? h('button', { class: 'btn quiet danger', type: 'button', onclick: () => removeLayer(l) }, 'Remove layer') : null),
      l.source || l.sourceFile ? h('p', { class: 'small muted' }, `Source: ${[l.source, l.sourceFile].filter(Boolean).join(' — ')}`) : null,
      (l.warnings || []).length ? h('p', { class: 'small muted' }, (l.warnings || []).join(' ')) : null);
  }
  async function importStyle(l) {
    const files = await pickFiles('#fileStyle');
    const f = files[0];
    if (!f) return;
    try {
      const st = Planning.readStyle(await f.text(), (f.name.split('.').pop() || '').toLowerCase());
      const n = Object.keys(st.map).length;
      if (!n) { toast('No category colours were found in ' + f.name); return; }
      const fields = l.fields || [];
      const field = st.field && fields.includes(st.field) ? st.field : (st.field ? fields.find(x => x.toLowerCase() === st.field.toLowerCase()) : null);
      await updateLayer(l, Object.assign({ colorMap: st.map }, field ? { colorField: field } : {}));
      toast(`${n} colours read from ${f.name}${field ? `, by ${field}` : st.field ? `; the field ${st.field} is not in this layer` : ''}`, 6000);
    } catch (e) { toast('The style file could not be read: ' + e.message); }
  }
  async function runDocSearch() {
    const q = ($('#docQ') || {}).value || '';
    const box = $('#docResults');
    if (!box) return;
    const words = q.split(/[,;]+|\s{2,}/).map(x => x.trim()).filter(Boolean);
    const terms = (words.length > 1 ? words : q.split(/\s+/)).filter(x => x.length >= 2).map(t => ({ t, w: /\d/.test(t) && t.length <= 8 ? 4 : 2, exact: /\d/.test(t) && t.length <= 8 }));
    if (!terms.length) { fill(box); return; }
    fill(box, h('p', { class: 'small muted' }, 'Searching…'));
    const docs = await townDocTexts();
    const res = Library.searchDocs(docs, terms, { max: 20 });
    fill(box, res.length ? res.map(r => refBlock({ doc: r.doc, heading: r.heading, page: r.page, tableHead: r.tableHead, text: Library.excerpt(r.text, r.hits, 700), hits: r.hits })) : h('p', { class: 'muted' }, 'Nothing found.'));
  }
  function pickFiles(sel) { return new Promise((resolve) => { const inp = $(sel); inp.value = ''; inp.onchange = () => resolve(Array.from(inp.files || [])); inp.click(); }); }
  const docKindOf = (name) => /sdf|spatial.?dev/i.test(name) ? 'Spatial development framework' : /sewer|sanitation/i.test(name) ? 'Sewer masterplan' : /condition|assessment/i.test(name) ? 'Condition assessment' : /master/i.test(name) ? 'Water masterplan' : 'Other report';
  async function addDocuments() {
    const files = await pickFiles('#fileDoc');
    for (const file of files) {
      try {
        toast(`Reading ${file.name}…`, 120000);
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (/\.xls[xm]$/i.test(file.name)) { await addDemandWorkbook(file, bytes); continue; }
        if (/\.xls$/i.test(file.name)) throw new Error('an older .xls workbook; save it as .xlsx or .xlsm in Excel first');
        const r = await Library.extractText(file.name, bytes, (f) => toast(`Reading ${file.name}… ${Math.round(f * 100)}%`, 120000));
        if (!r.text || r.text.replace(/\s+/g, '').length < 50) throw new Error('no readable text found (a scanned document?)');
        const title = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
        const meta = { town: S.town, title, kind: docKindOf(file.name), fileName: file.name, chars: r.text.length, pages: r.pages || null, emptyPages: r.emptyPages || 0, kindOfFile: r.kind, active: true, uploadedAt: new Date().toISOString() };
        if (canStore()) {
          toast(`Storing ${file.name}…`, 60000);
          const up = await S.caps.assets.upload(new Blob([r.text], { type: 'text/plain' }), { type: 'text/plain' });
          meta.textAssetId = up.id; meta.uploadedBy = S.me.id || '';
          await S.caps.db.collection('documents').doc(slug(S.town + '-' + title).slice(0, 60) + '-' + uid().slice(-4)).set(meta);
        } else {
          S.localDocs.push(Object.assign({ _id: 'local-' + uid(), local: true, text: r.text }, meta));
          S.planCache = null;
        }
        toast(`${file.name}: ${Math.round(r.text.length / 1000)}k characters of text added${r.warning ? '. ' + r.warning : ''}`, 7000);
      } catch (e) {
        const msg = e.message || String(e.code || e);
        if (msg.length > 110) { S.libNotice = { level: 'bad', text: `${file.name} could not be added: ${msg}` }; toast(`${file.name} could not be added; see the note in the library`, 6000); }
        else toast(`${file.name} could not be added: ${e.code || msg}`, 8000);
      }
    }
    renderLibrary();
  }
  async function updateDoc(d, patch) {
    if (d.local) { Object.assign(d, patch); S.planCache = null; renderLibrary(); return; }
    try { await S.caps.db.collection('documents').doc(d._id).update(patch); }
    catch (e) { toast('Not saved: ' + (e.code || e.message)); }
  }
  async function removeDoc(d) {
    if (d.local) { S.localDocs = S.localDocs.filter(x => x !== d); S.docText.delete(d._id); if (S.demandData) S.demandData.delete(d._id); S.planCache = null; renderLibrary(); return; }
    try { await S.caps.db.collection('documents').doc(d._id).update({ active: false }); toast('Document removed from the library'); }
    catch (e) { toast('Not removed: ' + (e.code || e.message)); }
  }
  /**
   * Add shapefile or KML layers. What a layer shows (erven, suburbs, zones, SDF areas …) is guessed from its name and fields
   * and decides how it is drawn; extra: fields stored with each layer (e.g. the request a development layout belongs to).
   */
  async function addLayers(extra) {
    const files = await pickFiles('#fileShp');
    if (!files.length) return [];
    const added = [];
    try {
      toast('Reading the layer…', 120000);
      const list = await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      const shps = await Library.readShapefiles(list);
      for (const sk of shps.skipped || []) toast(`${sk.name}: the .shp file is missing (only ${sk.have.map(x => '.' + x).join(', ')} selected), so it cannot be drawn`, 8000);
      if (!shps.length) throw new Error('no .shp, .kml or .kmz file found');
      const mcm = S.engines.sq && S.engines.sq.summary ? Geo.cmFromWkt(S.engines.sq.summary.crs) : 27;
      for (const shp of shps) {
        const enc = Library.encodeLayer(shp, mcm);
        if (!enc.count) { toast(`${shp.name}: no features`, 5000); continue; }
        const role = (extra && extra.role) || Planning.guessRole(shp.name, enc.fields, enc.kind);
        const def = ROLE_DEFAULTS[role] || {};
        const keyField = enc.kind === 'polygon' ? Library.guessKeyField(enc.fields) : null;
        const color = LAYER_COLORS[townLayers().length % LAYER_COLORS.length];
        const meta = Object.assign({ town: S.town, name: shp.name, kind: enc.kind, count: enc.count, fields: enc.fields, keyField, bbox: enc.bbox, cm: mcm, color, role, style: def.style || 'fill', show: def.show !== false,
          warnings: enc.warnings, crs: enc.crs ? JSON.parse(JSON.stringify(Object.assign({}, enc.crs, { wkt: undefined }))) : null, active: true, uploadedAt: new Date().toISOString() }, extra || {});
        let id;
        if (canStore()) {
          const { chunks } = Library.chunkLayer(enc);
          const ids = [];
          for (let k = 0; k < chunks.length; k++) {
            toast(`Storing ${shp.name} (${k + 1} of ${chunks.length})…`, 120000);
            const up = await S.caps.assets.upload(new Blob([chunks[k]], { type: 'application/json' }), { type: 'application/json' });
            ids.push(up.id);
          }
          meta.chunks = ids; meta.uploadedBy = S.me.id || '';
          id = slug(S.town + '-' + shp.name).slice(0, 60) + '-' + uid().slice(-4);
          await S.caps.db.collection('layers').doc(id).set(meta);
        } else {
          id = 'local-' + uid();
          const data = Library.decodeLayer([JSON.parse(JSON.stringify(enc))]);
          S.layerData.set(id, Promise.resolve(data));
          S.localLayers.push(Object.assign({ _id: id, local: true, data }, meta));
        }
        added.push(Object.assign({ _id: id }, meta));
        toast(`${shp.name}: ${fmtN(enc.count)} ${KIND_LABEL[enc.kind] || enc.kind} added as ${Planning.roleLabel(role).toLowerCase()}${keyField && role === 'cadastral' ? `; erf numbers read from ${keyField}` : ''}`, 7000);
      }
      refreshMapLayers();
      if (S.view === 'library') renderLibrary();
      if (S.view === 'request') renderErfFinder();
    } catch (e) { toast('The layer was not added: ' + (e.code || e.message), 8000); }
    return added;
  }
  async function updateLayer(l, patch) {
    if (l.local) { Object.assign(l, patch); refreshMapLayers(); renderLibrary(); return; }
    try { await S.caps.db.collection('layers').doc(l._id).update(patch); }
    catch (e) { toast('Not saved: ' + (e.code || e.message)); }
  }
  async function removeLayer(l) {
    if (l.local) { S.localLayers = S.localLayers.filter(x => x !== l); S.layerData.delete(l._id); S.libEdit = null; refreshMapLayers(); renderLibrary(); return; }
    try { await S.caps.db.collection('layers').doc(l._id).update({ active: false }); S.libEdit = null; toast('Layer removed'); }
    catch (e) { toast('Not removed: ' + (e.code || e.message)); }
  }

  // ================================================================ drawings: the masterplan's zone sheets
  // Each sheet is kept as a picture to look at here (with its PDF to save); the supply zone pages link to their sheet.
  S.drawings = [];
  const drawingItems = () => S.drawings.filter(d => !d.town || d.town === S.town).flatMap(d => (d.items || []).map(it => Object.assign({ set: d }, it)));
  /** the zone sheets of a supply zone, by its name */
  function drawingsForZone(name) {
    const k = normZone(name);
    if (k.length < 3) return [];
    return drawingItems().filter(it => { const z = normZone(it.zone); return z && (z === k || z.split(' ')[0] === k.split(' ')[0] && z.split(' ')[0].length > 4); });
  }
  function drawingsPanel() {
    const items = drawingItems();
    if (!items.length) return null;
    const sets = [...new Set(items.map(it => it.set))];
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Drawings'), h('p', { class: 'small muted' }, sets.map(s => `${s.title} (${s.set}, ${s.items.length} sheets)`).join('; ')))),
      h('ul', { class: 'drawings' }, ...items.map(it => h('li', {},
        h('button', { class: 'dthumb', type: 'button', onclick: () => openDrawing(it), 'aria-label': `Open ${it.title}` },
          h('img', { src: '/_blob/' + it.thumbId, alt: '', loading: 'lazy', width: 520, height: Math.round(520 * it.h / it.w) }),
          h('span', { class: 'dcap' }, h('span', { class: 'dt' }, it.title.replace(/^Future infrastructure /, '')), h('span', { class: 'small muted' }, `${it.code}${it.date ? ` · ${it.date}` : ''}`)))))));
  }
  /** the sheet viewer: the picture with zoom and pan, and the PDF to save */
  function openDrawing(it) {
    closeDrawing();
    let z = 1, x = 0, y = 0, drag = null;
    const img = h('img', { src: '/_blob/' + it.imageId, alt: it.title, draggable: 'false' });
    const stage = h('div', { class: 'dstage' }, img);
    const apply = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${z})`; };
    const zoomAt = (f, cx, cy) => { const r = stage.getBoundingClientRect(); const px = (cx ?? r.width / 2) - img.offsetLeft, py = (cy ?? r.height / 2) - img.offsetTop; const nz = Math.min(8, Math.max(1, z * f)); x = px - (px - x) * nz / z; y = py - (py - y) * nz / z; z = nz; if (z === 1) { x = 0; y = 0; } apply(); };
    stage.addEventListener('wheel', (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    stage.addEventListener('pointerdown', (e) => { drag = { sx: e.clientX - x, sy: e.clientY - y }; stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', (e) => { if (!drag || z === 1) return; x = e.clientX - drag.sx; y = e.clientY - drag.sy; apply(); });
    stage.addEventListener('pointerup', () => { drag = null; });
    stage.addEventListener('dblclick', (e) => { const r = stage.getBoundingClientRect(); zoomAt(z < 2 ? 2.5 : 1 / z, e.clientX - r.left, e.clientY - r.top); });
    const savePdf = async () => {
      try { const res = await fetch('/_blob/' + it.pdfId); if (!res.ok) throw new Error(String(res.status)); await offerDownload(`${it.number}.pdf`, await res.blob()); }
      catch (e) { toast('The PDF could not be fetched: ' + e.message); }
    };
    const box = h('div', { class: 'dview', role: 'dialog', 'aria-modal': 'true', 'aria-label': it.title, tabindex: -1, onkeydown: (e) => { if (e.key === 'Escape') closeDrawing(); else if (e.key === '+' || e.key === '=') zoomAt(1.25); else if (e.key === '-') zoomAt(0.8); } },
      h('div', { class: 'dbar' },
        h('div', { class: 'grow' }, h('div', { class: 'dt' }, it.title), h('div', { class: 'small muted' }, `${it.number}${it.date ? `, ${it.date}` : ''}, ${it.set.sheet || ''} sheet`)),
        h('div', { class: 'row nowrap' },
          h('button', { class: 'btn quiet', type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomAt(0.8) }, '−'),
          h('button', { class: 'btn quiet', type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomAt(1.25) }, '+'),
          h('button', { class: 'btn quiet', type: 'button', onclick: () => { z = 1; x = 0; y = 0; apply(); } }, 'Fit'),
          S.caps.downloads ? h('button', { class: 'btn', type: 'button', onclick: savePdf }, icon('download'), 'Save PDF') : null,
          h('button', { class: 'btn quiet', type: 'button', 'aria-label': 'Close', onclick: closeDrawing }, icon('x')))),
      stage);
    document.body.append(box);
    box.focus();
  }
  function closeDrawing() { for (const el of $$('.dview')) el.remove(); }

  // ================================================================ settings
  const EMAIL_VARS = ['contact', 'development', 'erf', 'requestNo', 'outcome', 'signatory', 'signatoryTitle', 'organisation'];
  function renderSettings() {
    const v = $('#view-settings');
    if (!v) return;
    const st = S.settings;
    const canEdit = canApprove();
    const dis = canEdit ? null : true;
    const dirty = () => { const b = $('#saveSettings'); if (b) b.disabled = false; };
    const nf = (key, label, unit, scale) => h('div', { class: 'field' }, h('label', { for: 's_' + key }, `${label}${unit ? ' (' + unit + ')' : ''}`),
      h('input', { id: 's_' + key, value: st[key] === undefined || st[key] === null ? '' : (scale ? round2(st[key] * scale) : st[key]), inputmode: 'decimal', disabled: dis, onchange: (e) => { const x = num(e.target.value); if (Number.isFinite(x)) { st[key] = scale ? x / scale : x; dirty(); } } }));
    const tf = (key, label, ph) => h('div', { class: 'field' }, h('label', { for: 's_' + key }, label), h('input', { id: 's_' + key, value: st[key] || '', placeholder: ph || null, disabled: dis, oninput: (e) => { st[key] = e.target.value; dirty(); } }));
    const sel = (key, label, options) => h('div', { class: 'field' }, h('label', { for: 's_' + key }, label),
      h('select', { id: 's_' + key, disabled: dis, onchange: (e) => { const o = options.find(x => String(x[0]) === e.target.value); st[key] = o ? o[0] : e.target.value; dirty(); } }, ...options.map(([val, t]) => h('option', { value: String(val), selected: st[key] === val }, t))));
    st.fireTable = st.fireTable || Report.FIRE_TABLE.map(f => Object.assign({}, f));
    const fireRows = st.fireTable.map((f, k) => h('tr', {}, h('td', {}, f.label),
      ...['flow', 'hydrant', 'residual', 'rest', 'durationH'].map(key => h('td', { class: 'num' }, h('input', { class: 'cell num', value: f[key], disabled: dis, inputmode: 'decimal', 'aria-label': `${f.label}: ${key}`, onchange: (e) => { const x = num(e.target.value); if (Number.isFinite(x)) { st.fireTable[k][key] = x; dirty(); } } })))));
    st.daf = Array.isArray(st.daf) ? st.daf : [];
    const dafRows = st.daf.map((d, k) => h('tr', {},
      h('td', {}, h('input', { class: 'cell wide', value: d.landUse, disabled: dis, 'aria-label': 'Land use', oninput: (e) => { st.daf[k].landUse = e.target.value; dirty(); } })),
      h('td', { class: 'num' }, h('input', { class: 'cell num', value: d.kld, disabled: dis, inputmode: 'decimal', 'aria-label': `${d.landUse}: kℓ/ha/day`, onchange: (e) => { const x = num(e.target.value); if (Number.isFinite(x)) { st.daf[k].kld = x; dirty(); } } })),
      h('td', { class: 'right' }, canEdit ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { st.daf.splice(k, 1); dirty(); renderSettings(); } }, 'Remove') : null)));
    const planDaf = S.planCache && S.planCache.plan && S.planCache.plan.daf && S.planCache.plan.daf.length ? S.planCache.plan.daf : null;
    fill(v,
      h('div', { class: 'pagehead' }, h('div', { class: 'ph-text' }, h('h1', {}, 'Settings'),
        h('p', { class: 'ph-sub' }, 'Design criteria, demand factors, the response letter and the email to the developer. Everyone using this workbench shares these settings.')),
        canEdit ? h('div', { class: 'ph-actions' }, h('button', { class: 'btn primary', id: 'saveSettings', type: 'button', disabled: true, onclick: async () => { await saveSettings(); const b = $('#saveSettings'); if (b) b.disabled = true; reloadEnginesIfOptionsChanged(); } }, 'Save settings')) : null),
      !canEdit ? h('div', { class: 'notice' }, 'Only editors of this workbench can change the settings.') : null,
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Design criteria'), h('p', { class: 'small muted' }, 'CSIR Neighbourhood Planning and Design Guide (2019) and SANS 10090.'))),
        h('div', { class: 'fgrid' }, nf('minPressure', 'Minimum pressure at peak', 'm'), nf('recStatic', 'Recommended maximum static pressure', 'm'), nf('maxStatic', 'Absolute maximum static pressure', 'm'),
          nf('requiredHours', 'Backup storage required (default)', 'hours'), nf('defaultFluctuation', 'Operational fluctuation (default)', '%'),
          nf('fireStart', 'Fire flow test starts', 'hour'), nf('fireEnd', 'Fire flow test ends', 'hour'), nf('radius', 'Radius for the checks around the site', 'm'),
          nf('responseDays', 'Response target from receipt', 'days'),
          sel('storageDemand', 'Zone demand for backup storage', [['zone', 'The reservoir\'s model zone (masterplan method)'], ['trace', 'All water drawn from the reservoir (traced)']]),
          sel('detail', 'Simulation detail', [['standard', 'Standard (faster)'], ['fine', 'Fine (6-minute tank events)']]),
          sel('includeModelFires', 'Fire flows stored in the model files', [[false, 'Leave out (test this development only)'], [true, 'Include in the simulations']]),
          sel('bakeApproved', 'Approved developments', [[true, 'Added to the status quo model'], [false, 'Not added']]))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Sewer design criteria'), h('p', { class: 'small muted' }, 'A pipe is insufficient once its peak flow leaves less than the least spare capacity (the final letters of 2024 to 2026 follow about 5 %). Pipes inside the masterplan\'s design spare capacity are shown as tight, not as insufficient.'))),
        h('div', { class: 'fgrid' }, ...[['sparePct', 'Least spare capacity for a sufficient pipe', '%', 5], ['designSparePct', 'Design spare capacity (masterplan criterion)', '%', 30], ['infil', 'Infiltration where the model has none', 'ℓ/min per m length per m Ø', 0.04], ['maxConnDist', 'Furthest connection to an existing sewer', 'm', 150], ['dtMin', 'Time step of the routing', 'min', 15]].map(([key, label, unit, dflt]) => {
          st.sewer = st.sewer || {};
          return h('div', { class: 'field' }, h('label', { for: 'ss_' + key }, `${label} (${unit})`),
            h('input', { id: 'ss_' + key, value: st.sewer[key] === undefined || st.sewer[key] === null ? '' : st.sewer[key], placeholder: String(dflt), inputmode: 'decimal', disabled: dis, onchange: (e) => { const x = num(e.target.value); st.sewer = st.sewer || {}; if (Number.isFinite(x)) st.sewer[key] = x; else delete st.sewer[key]; dirty(); } }));
        }),
        ...townCatchments().filter(c => c.divert).map(c => {
          const o = ((st.wwtw = st.wwtw || {})[c.key] = st.wwtw[c.key] || {});
          const to = (townCatchments().find(x => x.key === c.divert.to) || {}).wwtw || c.divert.to;
          return h('div', { class: 'field' }, h('label', { for: 'dv_' + c.key }, `Diverted from ${c.wwtw} to ${to} (Mℓ/day)`),
            h('input', { id: 'dv_' + c.key, inputmode: 'decimal', disabled: dis, value: o.divert && Number.isFinite(num(o.divert.mld)) ? o.divert.mld : '', placeholder: String(c.divert.mld),
              onchange: (e) => { const x = num(e.target.value); if (Number.isFinite(x)) o.divert = { to: c.divert.to, mld: x }; else delete o.divert; dirty(); } }));
        }))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Fire risk categories'), h('p', { class: 'small muted' }, 'Flow at the connection node and the residual pressures required.'))),
        h('div', { class: 'tablewrap' }, h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, ...['Category', 'Total fire flow (ℓ/s)', 'Per hydrant (ℓ/s)', 'Residual at the node (m)', 'Rest of the system (m)', 'Duration (h)'].map((t, i) => h('th', { class: i ? 'num' : null }, t)))), h('tbody', {}, ...fireRows)))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Demand area factors'), h('p', { class: 'small muted' }, 'Used by the quick check to estimate the demand from the land use and area: gross area × net area × factor.'))),
        h('div', { class: 'fgrid' }, nf('netAreaFactor', 'Net area of the gross area', '%', 100)),
        h('div', { class: 'tablewrap' }, h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, h('th', {}, 'Land use'), h('th', { class: 'num' }, 'Demand (kℓ/ha/day)'), h('th', {}, ''))), h('tbody', {}, ...dafRows))),
        canEdit ? h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => { st.daf.push({ landUse: 'New land use', kld: 10 }); dirty(); renderSettings(); } }, icon('plus'), 'Add land use'),
          planDaf ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { st.daf = planDaf.map(d => ({ landUse: d.landUse, kld: d.kld })); dirty(); renderSettings(); } }, 'Use the masterplan\'s factors') : null) : null),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Response letter')),
        h('div', { class: 'fgrid' }, tf('orgName', 'Organisation on the letter'), tf('signatory', 'Signatory'), tf('signatoryTitle', 'Signatory title'), tf('masterplanName', 'Masterplan referred to')),
        h('div', { class: 'field' }, h('label', { for: 's_notes' }, 'Notes printed on the response, one per line'),
          h('textarea', { id: 's_notes', rows: 6, disabled: dis, oninput: (e) => { st.notes = e.target.value.split('\n').map(x => x.trim()).filter(Boolean); dirty(); } }, (st.notes || []).join('\n')))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Email to the developer'), h('p', { class: 'small muted' }, `Filled in for each approved request. Words in braces are replaced: ${EMAIL_VARS.map(x => '{' + x + '}').join(', ')}.`)),
        canEdit ? h('button', { class: 'btn quiet', type: 'button', onclick: () => { st.emailSubject = DEFAULT_EMAIL_SUBJECT; st.emailBody = DEFAULT_EMAIL_BODY; dirty(); renderSettings(); } }, icon('undo'), 'Default wording') : null),
        h('div', { class: 'formstack' }, tf('emailSubject', 'Subject', DEFAULT_EMAIL_SUBJECT),
          h('div', { class: 'field' }, h('label', { for: 's_emailBody' }, 'Message'), h('textarea', { id: 's_emailBody', rows: 12, disabled: dis, oninput: (e) => { st.emailBody = e.target.value; dirty(); } }, st.emailBody || DEFAULT_EMAIL_BODY)))),
      canEdit ? h('p', { class: 'small muted' }, 'Changing the simulation detail or the stored fire flows reloads the models.') : null);
  }

  // ================================================================ help: how the workbench works, in plain language
  const GLOSSARY = [
    ['Annual average daily demand (AADD)', 'The water a development uses on an average day over a year, in kilolitres per day (kℓ/day; 1 kℓ = 1 000 litres). The request form gives it per unit (ℓ/bed/day, ℓ/unit/day) and the workbench multiplies it out. It is the figure the whole analysis is based on.'],
    ['Peak factor and peak demand', 'Water use is not even through the day. The peak factor scales the average up to the busiest hour (a factor of 4 means the peak hour draws four times the average), giving the peak demand in litres per second (ℓ/s).'],
    ['Supply zone and reservoir', 'Every suburb is fed from a reservoir (or tower) through its own pipes: that reservoir\'s area is the supply zone. The workbench finds the zone from where the water at the site comes from in the simulation, not from a lookup table.'],
    ['Backup storage (hours)', 'How long the supplying reservoir can keep the zone going if the bulk supply stops: the usable water in the reservoir divided by the zone\'s average demand including the development. The city requires 48 hours; less than that is a storage shortfall.'],
    ['Operational fluctuation', 'The top slice of a reservoir that empties and refills every day in normal operation (10 % by default). It is not counted as backup.'],
    ['Minimum pressure', 'The lowest pressure at the connection point during the simulated day, usually in the morning peak. Pressure is given in metres of water (10 m ≈ 1 bar). The city requires at least 20 m; below 0 m means the model cannot supply the demand there at that time at all.'],
    ['Static (maximum) pressure', 'The pressure when nothing is being drawn, set by the height difference between the reservoir and the site. Above 60 m is more than recommended and above 90 m the developer must install pressure reduction.'],
    ['Fire flow and residual pressure', 'The extra water the network must deliver for firefighting (for a low-risk residential area, 15 ℓ/s for 2 hours) while keeping a residual pressure of at least 10 m at the hydrant. It is tested on the status quo model only.'],
    ['Status quo', 'The network as it exists and is operated today, with the developments already approved in this workbench added to it.'],
    ['Backlog', 'Today\'s demand on the network once the masterplan\'s backlog (critical) works are in place: what the city should be building now.'],
    ['Short, medium and long term', 'The water masterplan\'s three horizons: to 2028, 2033 and 2038. Each has its own model with the planned pipes and reservoirs of that horizon and the development the masterplan expects by then. The short- and medium-term models are derived from the long-term model; the Models page says how.'],
    ['Treatment works capacity', 'The sewage a wastewater treatment works (WWTW) is designed to treat each day, in megalitres (Mℓ/day). The inflow is the masterplan\'s average dry weather flow for the works\' catchment, after any diversion (15 Mℓ/day of Bloemspruit\'s flow goes to the North-Eastern works), plus the requests approved since. Above the design capacity the works is insufficient.'],
    ['Sewer pipe capacity', 'A sewer pipe\'s full-bore capacity is the flow it carries when running full. The workbench routes each catchment\'s daily flow pattern through the sewer model from the site to the treatment works and compares the theoretical peak in every pipe with its capacity. A pipe with less than 5 % of its capacity spare is insufficient, as in the final letters; between 70 % and 95 % it is sufficient but inside the masterplan\'s 30 % design spare, and is shown as tight.'],
    ['Unit hydrograph', 'The pattern of sewage flow over a day for one unit of a land use (a house, a business, a school). The MMM sewer models use their own seven: high, middle and low income residential, business, industrial, large users and day schools, at 1 000, 750 and 650 ℓ/day per house for the residential ones.'],
    ['Shortfall', 'One of the three checks fails on at least one horizon: backup storage under 48 hours, minimum pressure under 20 m, or the fire flow not delivered at 10 m. The letter then recommends what the developer or the municipality must do.'],
    ['Connection node', 'The junction of the model nearest to the site, where the development\'s demand is added. If the developer will connect somewhere else, enter that node on the Site step.'],
    ['Erf, portion and SG code', 'An erf is a surveyed stand in a township; a portion is part of a farm. The 21-digit SG code is the Surveyor-General\'s key for a parcel. The workbench finds a site by erf number on the cadastral layer; add the suburb when the number is used in more than one township.'],
    ['Headroom', 'On the Supply zones page: the average demand a reservoir zone can still take before its backup storage falls below the required hours. A negative headroom means the zone is already short; pending requests (received or analysed, not yet approved) are shown on top of it so you can see what approving them would do.'],
    ['Urban edge and growth management boundary', 'Lines from the Spatial Development Framework (SDF). Inside the urban edge the city supports development; the growth management boundary is the outer limit it plans to service. A site outside both is unlikely to get a bulk connection.']
  ];
  const FAQ = [
    ['The site was not found by erf number', 'Check the number and add the suburb (for example "8145 Universitas"): many erf numbers exist in several townships. For a subdivided erf, name the portion ("Portion 3 of Erf 954", or "3/954"; "RE/954" is the remainder). If the erf is new, it may not be in the 2019 cadastral data yet; set the site by coordinates or by picking it on the map instead.'],
    ['The plans say the coordinates fall on a street', 'The point was set on the road reserve next to the erf, so the cadastral record under it is the street\'s. Find the erf by its number or pick it on the map; the site then moves to the centre of the erf and its zoning is read.'],
    ['The models take long to load', 'The status quo model loads first and is enough for a quick check and for the site step. The other four load one at a time in the background; an analysis waits for them. On a phone or a small laptop the later models load only when asked for.'],
    ['Can I change a result?', 'No. The analysis comes from the hydraulic models and is recorded with the request. You can change the inputs (demand, site, connection node, fire category) and run it again, and you can edit the wording of the response before approving it.'],
    ['Who can approve a response?', 'Editors of this workbench. Approving records the engineer\'s name and the date; changing the results afterwards withdraws the approval. The email to the developer is sent from your own mailbox: copy the message, attach the Word letter and then mark the response as sent.'],
    ['What do the colours on the map mean?', 'Zones are coloured as on the masterplan drawings. In the pressure view, blue and green pipes are within the design range, yellow is below 20 m and red is below 0 m (no supply). Planned pipes are dashed; the legend on each map explains the symbols.'],
    ['Which zones are close to their limit?', 'Open Supply zones. Every reservoir is listed with its storage, the demand it carries, the requests that draw on it and the hours of backup left; the least headroom comes first. Select a reservoir for its simulated levels, its requests and the storage the masterplan plans for it. Switch the horizon to see the same ledger on the backlog, short-, medium- and long-term models.'],
    ['How do I find something quickly?', 'Use the search box at the top (press / to jump to it). It finds requests by number, development, erf or developer; reservoirs and zones; node and pipe numbers in the model; and erven on the cadastral layer, which open in the quick check.'],
    ['Why does the backlog model differ from the status quo?', 'It is the long-term model with everything after the backlog taken out again, so the network is the same as today plus the critical works, operated as the masterplan intends. The Models page lists what each derived model includes and leaves out.']
  ];
  function renderHelp() {
    const v = $('#view-help');
    if (!v) return;
    const target = Number(S.settings.responseDays) > 0 ? Number(S.settings.responseDays) : 14;
    const steps = [
      ['Receive', 'Log the request: the request number, the development, the developer\'s contact details and the demand. Import the filled-in request form as a PDF to have the details read for you.', 'Requests → New request'],
      ['Site', 'Find the site by erf number, by coordinates or by picking it on the map. The workbench finds the nearest connection node, the supply zone and the site\'s place in the city\'s plans, and can take the development\'s layout as shapefiles.', 'Request → Site'],
      ['Analyse', 'Press Run analysis once. The development is added to the water models and simulated over the day (backup storage, pressure, fire flow), then routed through the sewer model from the site to the treatment works. The outcome is given in plain words; choose Engineering detail to see every figure behind it. It takes a few minutes.', 'Request → Capacity'],
      ['Respond', 'The response letter is drafted from the results in the municipality\'s format: supply zone, storage, pressure, fire flow and recommendations. Edit the wording where needed; the letter preview updates as you type.', 'Request → Response'],
      ['Approve and send', 'An editor approves the response. Copy the email and attach the Word letter in your own mailbox, then mark the response as sent. The approved development becomes part of the status quo model for the requests that follow.', 'Request → Approve and send']
    ];
    fill(v,
      h('div', { class: 'pagehead' }, h('div', { class: 'ph-text' }, h('h1', {}, 'Help'),
        h('p', { class: 'ph-sub' }, 'How a capacity analysis request moves through the workbench, what the figures in the results mean, and answers to common questions.'))),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'A request, step by step'), h('p', { class: 'small muted' }, `The response target is ${target} days from receipt; requests past it are flagged on the Requests page.`))),
        h('ol', { class: 'howto' }, ...steps.map(([t, d, where]) => h('li', {}, h('div', { class: 'ht' }, t), h('p', {}, d), h('div', { class: 'hw' }, where)))),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => newRequest() }, icon('plus'), 'New request'), h('button', { class: 'btn', type: 'button', onclick: () => show('quick') }, 'Quick check of a site'))),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Quick check or full request?'), h('p', { class: 'small muted' }, 'Two ways to get an answer.'))),
        h('div', { class: 'twocol' },
          h('div', {}, h('h3', {}, 'Quick check'), h('p', {}, 'For a pre-application enquiry or a counter query. Set the site and a demand: the supply zone, backup storage and today\'s pressures come straight from the models\' baseline runs, in seconds. Nothing is recorded; start a request from it when the application comes in.')),
          h('div', {}, h('h3', {}, 'Request'), h('p', {}, 'For a formal application. The development is simulated on every model with its own demand and the fire flow test, the result is recorded with the request, and the response letter and email are prepared for approval.')))),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'What the figures mean'), h('p', { class: 'small muted' }, `The criteria (${S.settings.minPressure} m minimum pressure, ${S.settings.maxStatic} m maximum static pressure, ${S.settings.requiredHours} hours of backup storage) are set under Settings.`))),
        h('dl', { class: 'glossary' }, ...GLOSSARY.flatMap(([t, d]) => [h('dt', {}, t), h('dd', {}, d)]))),
      accuracyPanel(),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Common questions')),
        ...FAQ.map(([q, a]) => h('details', { class: 'more' }, h('summary', {}, q), h('p', { class: 'measure' }, a)))),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Where the answers come from'), h('p', { class: 'small muted' }, 'Everything in a response is traceable to a model, a plan or a map layer in the library.'))),
        h('ul', { class: 'plainlist' },
          h('li', {}, h('b', {}, 'Hydraulic models'), ': the municipality\'s water models, converted and run with EPANET 2.3 in your browser. The Models page shows each model, how it checks against its stored results, and how the derived horizons were made.'),
          h('li', {}, h('b', {}, 'Supply zones'), ': the storage of each reservoir in the models against the demand it carries in the baseline simulation, with the requests of this workbench added.'),
          h('li', {}, h('b', {}, 'Plans'), ': the water masterplan\'s development schedule and reservoir programme, the demand model\'s growth per suburb, and the Spatial Development Framework. The Plans page shows them by horizon.'),
          h('li', {}, h('b', {}, 'Map layers'), ': distribution zones, the SDF\'s development areas and boundaries, erven, suburbs, valves and critical points. Each request is checked against the layers at its site; the Library page lists them and who sees which.'),
          h('li', {}, h('b', {}, 'Documents'), ': the masterplan and SDF reports are searched for the site\'s suburb and supply zone; the passages found are listed with the results.'))));
  }

  // ================================================================ global search: requests, reservoirs, erven, network elements, pages
  const PAGES = [['requests', 'Requests'], ['quick', 'Quick check'], ['network', 'Network map'], ['zones', 'Supply zones'], ['plans', 'Plans'], ['models', 'Models'], ['library', 'Library'], ['settings', 'Settings'], ['help', 'Help']];
  function searchResults(q) {
    const ql = q.trim().toLowerCase();
    if (ql.length < 2) return [];
    const out = [];
    const has = (s) => String(s || '').toLowerCase().includes(ql);
    // requests: number, development, erf, address, developer
    const reqs = townRequests().filter(r => [r.requestNo, r.devName, r.erf, r.address, r.developer, r.applicant].some(has))
      .sort((a, b) => (has(b.requestNo) ? 1 : 0) - (has(a.requestNo) ? 1 : 0) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    for (const r of reqs.slice(0, 6)) out.push({ group: 'Requests', title: r.requestNo || 'No number', sub: [r.devName, r.erf, suburbOf(r.address)].filter(Boolean).join(', '), pill: stagePill(r), go: () => openRequest(r._id) });
    // the register of final letters
    const lets = townLetters().filter(l => [l.requestNo, l.site, l.erf, l.address, l.suburb].some(has)).slice(0, 5);
    for (const l of lets) out.push({ group: 'Final letters 2024 to 2026', title: `${l.requestNo || 'No number'}${l.rev ? ` Rev. ${l.rev}` : ''}`, sub: [l.site || l.erf, l.suburb, l.water && l.water.zoneCurrent].filter(Boolean).join(', '), go: () => { S.lettersOpen = true; S.letterQ = l.requestNo || ''; S.letterOpen = l._id; show('requests'); const b = $('#lettersBox'); if (b) { fill(b, lettersPanel()); b.scrollIntoView({ block: 'start' }); } } });
    // reservoirs and their zones, from the loaded models
    const seen = new Set();
    for (const hk of HKEYS) {
      const e = S.engines[hk];
      if (!e || !e.summary) continue;
      for (const cx of e.summary.complexes || []) {
        if (seen.has(cx.name) || !(has(cx.name) || cx.tankNames.some(has))) continue;
        seen.add(cx.name);
        out.push({ group: 'Reservoirs and zones', title: cx.name, sub: `${cx.type}, ${fmt(cx.volumeMl, cx.volumeMl >= 10 ? 0 : 1)} Mℓ${cx.tanks.length > 1 ? `, ${cx.tanks.length} tanks` : ''} – capacity ledger`, go: () => { S.zoneScen = hk; S.zoneOpen = cx.key; show('zones'); } });
        if (out.length > 14) break;
      }
      const zones = new Set();
      if (e.geo && hk === 'sq') for (let i = 0; i < e.geo.nN && zones.size < 3; i++) { const z = e.geo.zone[i]; if (z && has(z) && !zones.has(z) && !seen.has(z)) zones.add(z); }
      for (const z of zones) out.push({ group: 'Reservoirs and zones', title: z, sub: 'distribution zone on the network map', go: () => { S.netMode = 'zone'; lsSet('caw.netMode', 'zone'); S.netScen = hk; show('network'); const m = S.maps.net; if (m) { m.focusCat = z; m.draw(); refreshNetLegend(); } } });
    }
    // a node or pipe id in the status quo model
    const sq = S.engines.sq;
    if (sq && sq.geo) {
      const g = sq.geo, id = q.trim();
      const i = g.ids.indexOf(id);
      if (i >= 0) out.push({ group: 'Network', title: `Node ${id}`, sub: `${zoneAt(g, i, 'sq') || 'no zone'}, ${fmt(g.elev[i], 1)} m`, go: () => openOnNetwork('sq', { kind: 'node', i }, [g.x[i], g.y[i]], 250) });
      const l = g.lids.indexOf(id);
      if (l >= 0) { const a = g.from[l]; out.push({ group: 'Network', title: `Pipe ${id}`, sub: `${fmt0(g.diam[l])} mm, ${fmtN(g.len[l])} m`, go: () => openOnNetwork('sq', { kind: 'link', l }, [g.x[a], g.y[a]], 250) }); }
      const tank = sq.summary.tanks.find(t => t.live && t.name && t.name.toLowerCase() === ql);
      if (tank && !seen.has(tank.name)) out.push({ group: 'Network', title: tank.name, sub: 'on the network map', go: () => openOnNetwork('sq', { kind: 'tank', t: tank }, [tank.x, tank.y], 700) });
    }
    // an erf number: look it up on the cadastral layer through the quick check
    if (keyLayers().length && /\d{2,}/.test(q)) {
      const erf = Library.erfNumber(q), ptn = Library.portionNumber(q);
      const words = q.replace(/\b(erf|erven|portion|ptn|re|rem|remainder|of|the|farm)\b/gi, ' ').replace(/[\d\/.,]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (erf) out.push({ group: 'Erven', title: `${ptn ? (ptn === 'RE' ? 'Remainder of ' : `Portion ${ptn} of `) : ''}Erf ${erf}${words ? ` (${words})` : ''}`, sub: 'find it on the cadastral layer and check the site', go: () => { S.quick.siteText = q.trim(); S.quick.location = null; show('quick'); setTimeout(() => findQuickSite(), 50); } });
    }
    for (const [k, t] of PAGES) if (has(t)) out.push({ group: 'Pages', title: t, sub: 'open the page', go: () => show(k) });
    return out.slice(0, 16);
  }
  let gsActive = -1, gsTimer = 0;
  function renderSearchResults(items) {
    const box = $('#gsResults');
    if (!box) return;
    gsActive = -1;
    if (!items.length) { box.hidden = true; fill(box); return; }
    box.hidden = false;
    let group = '';
    const kids = [];
    items.forEach((it, i) => {
      if (it.group !== group) { group = it.group; kids.push(h('li', { class: 'gs-group', role: 'presentation' }, group)); }
      kids.push(h('li', { class: 'gs-item', role: 'option', id: 'gs-' + i, 'aria-selected': 'false', 'data-i': i, onmousedown: (e) => e.preventDefault(), onclick: () => pickSearch(i) },
        h('span', { class: 'gs-t' }, it.title, it.pill ? [' ', it.pill] : null), it.sub ? h('span', { class: 'gs-s' }, it.sub) : null));
    });
    fill(box, ...kids);
    box._items = items;
  }
  function pickSearch(i) {
    const box = $('#gsResults'), inp = $('#gsInput');
    const it = box && box._items && box._items[i];
    if (!it) return;
    renderSearchResults([]);
    if (inp) { inp.value = ''; inp.blur(); }
    const wrap = $('#gsearch'); if (wrap) wrap.classList.remove('open');
    it.go();
  }
  function moveSearch(d) {
    const box = $('#gsResults');
    if (!box || box.hidden) return;
    const items = $$('.gs-item', box);
    if (!items.length) return;
    gsActive = (gsActive + d + items.length) % items.length;
    items.forEach((el, k) => el.setAttribute('aria-selected', String(k === gsActive)));
    const inp = $('#gsInput'); if (inp) inp.setAttribute('aria-activedescendant', items[gsActive].id);
    items[gsActive].scrollIntoView({ block: 'nearest' });
  }
  function initSearch() {
    const inp = $('#gsInput'), wrap = $('#gsearch');
    if (!inp) return;
    const run = () => renderSearchResults(searchResults(inp.value));
    inp.addEventListener('input', () => { clearTimeout(gsTimer); gsTimer = setTimeout(run, 120); });
    inp.addEventListener('focus', () => { if (inp.value.trim().length >= 2) run(); });
    inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) renderSearchResults([]); }, 150));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSearch(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSearch(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); const box = $('#gsResults'); if (box && !box.hidden) pickSearch(gsActive >= 0 ? gsActive : 0); }
      else if (e.key === 'Escape') { inp.value = ''; renderSearchResults([]); inp.blur(); if (wrap) wrap.classList.remove('open'); }
    });
    const tog = $('#gsToggle');
    if (tog) tog.addEventListener('click', () => { wrap.classList.toggle('open'); if (wrap.classList.contains('open')) setTimeout(() => inp.focus(), 30); });
    // "/" focuses the search from anywhere on the page
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target, tag = t && t.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
      e.preventDefault(); if (wrap && window.innerWidth <= 900) wrap.classList.add('open'); inp.focus();
    });
  }

  // ================================================================ help: how the results compare with the final letters
  /** the back-test of the workbench against the final letters (js/accuracy.js, made by tools/backtest_summary.js) */
  function accuracyPanel() {
    const A = typeof Accuracy !== 'undefined' ? Accuracy : null;
    if (!A || !A.water || !A.sewer) return null;
    const w = A.water, s = A.sewer;
    const pct = (a, b) => b > 0 ? `${Math.round(100 * a / b)} %` : '–';
    const row = (name, same, n, note) => h('tr', {}, h('td', {}, name), h('td', { class: 'num' }, fmtN(n)), h('td', { class: 'num' }, n ? `${fmtN(same)} (${pct(same, n)})` : '–'), h('td', { class: 'small muted' }, note || ''));
    const rows = [
      h('tr', { class: 'grp' }, h('th', { colspan: 4, scope: 'colgroup' }, 'Water')),
      row('Supply zone today', w.zoneCurrent.same, w.zoneCurrent.n, 'the reservoir zone named in the letter'),
      row('Supply zone, long term', w.zoneFuture.same, w.zoneFuture.n, ''),
      row('Backup storage time', w.backupHours.within, w.backupHours.n, `within ${w.backupHours.tol} hours of the letter; typical difference ${fmt(w.backupHours.medianAbs, 1)} h`),
      row('Storage: sufficient or not', w.storage.same, w.storage.n, 'with Arboretum at 46 hours, as in the letters'),
      row('Static pressure today', w.sqStatic.within, w.sqStatic.n, `within ${w.sqStatic.tol} m of the letter; typical difference ${fmt(w.sqStatic.medianAbs, 1)} m`),
      row('Lowest pressure today', w.sqMin.within, w.sqMin.n, `within ${w.sqMin.tol} m; typical difference ${fmt(w.sqMin.medianAbs, 1)} m`),
      row('Static pressure, long term', w.futStatic.within, w.futStatic.n, `within ${w.futStatic.tol} m; typical difference ${fmt(w.futStatic.medianAbs, 1)} m`),
      row('Pressure: sufficient or not', w.pressure.same, w.pressure.n, ''),
      row('Fire flow: sufficient or not', w.fire.same, w.fire.n, 'the letters do not record the fire category; it was taken from the land use'),
      h('tr', { class: 'grp' }, h('th', { colspan: 4, scope: 'colgroup' }, 'Sewer')),
      row('Treatment works catchment', s.catchment[0], s.catchment[1], ''),
      row('Sewer pipes: sufficient or not', s.network[0], s.network[1], `a pipe counts as insufficient with less than ${s.sparePct} % of its capacity spare`),
      row('Treatment works: sufficient or not', s.works[0], s.works[1], 'from the masterplan\'s capacity and inflow figures')
    ];
    return h('section', { class: 'panel', id: 'accuracy' },
      h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Checked against the final letters'),
        h('p', { class: 'small muted measure' }, `The workbench was run on the sites and demands of the final letters of 2024 to 2026 (${fmtN(w.analysed)} for water, ${fmtN(s.letters)} for sewer) and its answers compared with what each letter said. Checked on ${dateZA(A.madeAt)}.`))),
      h('div', { class: 'tablewrap' }, h('table', { class: 'grid acc' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Check'), h('th', { class: 'num' }, 'Letters compared'), h('th', { class: 'num' }, 'Same answer'), h('th', {}, 'How it was compared'))),
        h('tbody', {}, ...rows))),
      h('details', { class: 'more' }, h('summary', {}, 'Why some answers differ'),
        h('ul', { class: 'plainlist small measure' },
          h('li', {}, 'The models have moved on: developments approved since a letter was written are now part of the status quo, so an older letter can read "sufficient" where today\'s model is fuller.'),
          h('li', {}, 'The site of each letter was taken from the register of requests (the middle of its outline) and connected to the nearest pipe. Where the engineer chose another connection point, the pressures differ; set the connection node on the Site step to match.'),
          h('li', {}, 'Storage: the letters quote the masterplan\'s backup time for each reservoir and follow the municipality\'s standing position on it. The Arboretum zone is given as sufficient at 46 hours, two hours under the 48-hour criterion, so its required time is set to 46 hours under Models.'),
          h('li', {}, 'Treatment works: the letters give every works as sufficient. On the masterplan\'s figures Sterkwater and Selosesha receive more than their design capacity; confirm their capacities under Settings.'),
          h('li', {}, 'Some engineers analyse a request in a copy of the model saved with that request; where that copy differs from the catchment model in the library, so does the answer.'))));
  }
  // ================================================================ users (website only: the administrator adds and manages accounts)
  /** after sign-in on the website: show the Users view to administrators */
  function hostShell() {
    const H = window.CAW_HOST;
    if (!H) return;
    const b = $('#rail button[data-view="users"]');
    if (b) b.hidden = !H.isAdmin();
    const foot = $('#railFoot');
    if (foot && H.me) foot.textContent = '';
  }
  const ROLE_HELP = {
    official: 'Logs requests, runs the analyses and drafts the response letters. Cannot change models, settings or approve letters.',
    engineer: 'Everything an official does, and approves letters, loads models and documents, and changes the settings.',
    admin: 'Everything an engineer does, and adds and manages user accounts.'
  };
  const fmtDate = (s) => s ? new Date(s).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  /** the sign-in details for a new or reset account, to pass on (the workbench sends no e-mail) */
  function credentialBox(name, email, temp) {
    const H = window.CAW_HOST;
    const text = `Good day ${name.split(/\s+/)[0]},\n\nYou now have access to the Capacity Analysis Workbench for water and sewer capacity analysis requests.\n\nWebsite: ${H.siteUrl()}\nE-mail: ${email}\nTemporary password: ${temp}\n\nYou will be asked to choose your own password when you first sign in.`;
    const ta = h('textarea', { class: 'mono', rows: 9, readonly: true, 'aria-label': 'Message with the sign-in details' }, text);
    return h('div', { class: 'notice', style: { display: 'grid', gap: '8px' } },
      h('strong', {}, `Sign-in details for ${name}`),
      h('p', { class: 'small' }, 'Pass these on yourself (by e-mail from your own mailbox, or by phone). The temporary password is shown only now.'),
      h('div', { class: 'field' }, ta),
      h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: async () => {
        try { await navigator.clipboard.writeText(text); toast('Copied'); } catch (e) { ta.select(); toast('Press Ctrl+C to copy'); }
      } }, icon('copy'), 'Copy message')));
  }
  async function renderUsers() {
    const v = $('#view-users');
    const H = window.CAW_HOST;
    if (!v) return;
    if (!H || !H.isAdmin()) { fill(v, h('p', { class: 'muted' }, 'Only the workbench administrator manages users.')); return; }
    const out = h('div', {});
    const nameI = h('input', { id: 'u_name', autocomplete: 'off', required: true });
    const emailI = h('input', { id: 'u_email', type: 'email', autocomplete: 'off', required: true, inputmode: 'email' });
    const orgI = h('input', { id: 'u_org', autocomplete: 'off', placeholder: 'e.g. Mangaung Metro, Water and Sanitation' });
    const roleS = h('select', { id: 'u_role' }, ['official', 'engineer', 'admin'].map(r => h('option', { value: r }, H.roleLabel(r))));
    const roleHint = h('p', { class: 'hint' }, ROLE_HELP.official);
    roleS.addEventListener('change', () => { roleHint.textContent = ROLE_HELP[roleS.value]; });
    const addBtn = h('button', { class: 'btn primary', type: 'submit' }, icon('plus'), 'Add user');
    const form = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      addBtn.disabled = true;
      try {
        const r = await H.addUser({ full_name: nameI.value, email: emailI.value, organisation: orgI.value, role: roleS.value });
        const name = nameI.value.trim(), email = emailI.value.trim().toLowerCase();
        fill(out, r.temp_password ? credentialBox(name, email, r.temp_password) : h('div', { class: 'notice' }, `${name} already had an Adventuity account and now has workbench access. They sign in with their existing password.`));
        form.reset(); roleHint.textContent = ROLE_HELP.official;
        loadList();
      } catch (err) { toast(err.message, 6000); }
      addBtn.disabled = false;
    } },
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'u_name' }, 'Name and surname'), nameI),
        h('div', { class: 'field' }, h('label', { for: 'u_email' }, 'E-mail address'), emailI),
        h('div', { class: 'field' }, h('label', { for: 'u_org' }, 'Organisation or department'), orgI),
        h('div', { class: 'field' }, h('label', { for: 'u_role' }, 'Role'), roleS, roleHint)),
      h('div', { class: 'row' }, addBtn));
    const listBox = h('div', {}, h('p', { class: 'muted small' }, 'Loading the users…'));
    fill(v,
      h('div', { class: 'pagehead' }, h('div', { class: 'ph-text' }, h('h1', {}, 'Users'),
        h('p', { class: 'muted measure' }, 'The people who can sign in to the workbench. Add municipal officials and engineers here; each gets a temporary password that you pass on, and chooses their own at the first sign-in.'))),
      h('div', { class: 'stack' },
        h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Add a user'), h('p', { class: 'small muted' }, 'No e-mail is sent from the workbench.'))), form, out),
        h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('div', {}, h('h2', {}, 'Accounts'), h('p', { class: 'small muted' }, 'Switch an account off to stop that person signing in; their earlier work stays.'))), listBox)));

    async function loadList() {
      let rows;
      try { rows = await H.listUsers(); } catch (e) { fill(listBox, h('p', { class: 'small bad' }, e.message)); return; }
      const meId = H.me && H.me.id;
      const act = async (fn, okText) => { try { await fn(); if (okText) toast(okText); loadList(); } catch (e) { toast(e.message, 6000); } };
      fill(listBox, h('div', { class: 'tablewrap' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Person'), h('th', {}, 'Role'), h('th', {}, 'Status'), h('th', {}, 'Last signed in'), h('th', {}, ''))),
        h('tbody', {}, rows.map(u => {
          const self = u.user_id === meId;
          const roleSel = h('select', { class: 'cell', 'aria-label': 'Role of ' + u.full_name, disabled: self ? true : null, onchange: (e) => act(() => H.updateUser(u.user_id, { role: e.target.value }), 'Role changed') },
            ['official', 'engineer', 'admin'].map(r => h('option', { value: r, selected: u.role === r }, H.roleLabel(r))));
          return h('tr', {},
            h('td', {}, h('strong', {}, u.full_name || u.email), h('div', { class: 'small muted', style: { overflowWrap: 'anywhere' } }, u.email + (u.organisation ? ' · ' + u.organisation : '')), self ? h('div', { class: 'small muted' }, 'You') : null),
            h('td', {}, roleSel),
            h('td', {}, !u.active ? h('span', { class: 'pill neutral' }, 'Switched off') : u.must_change_password ? h('span', { class: 'pill warn' }, 'Not signed in yet') : h('span', { class: 'pill ok' }, 'Active')),
            h('td', { class: 'small' }, u.last_seen ? fmtDate(u.last_seen) : h('span', { class: 'muted' }, 'Never')),
            h('td', { class: 'right' }, self ? null : h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
              h('button', { class: 'btn quiet', type: 'button', onclick: () => act(async () => { const r = await H.resetUser(u.user_id); fill(out, credentialBox(u.full_name || u.email, u.email, r.temp_password)); out.scrollIntoView({ behavior: 'smooth', block: 'center' }); }) }, 'Reset password'),
              h('button', { class: 'btn quiet', type: 'button', onclick: () => act(() => H.updateUser(u.user_id, { active: !u.active }), u.active ? 'Account switched off' : 'Account switched on') }, u.active ? 'Switch off' : 'Switch on'))));
        })))));
    }
    loadList();
  }

  // ================================================================ navigation and start-up
  const VIEWS = ['requests', 'request', 'quick', 'network', 'zones', 'sewer', 'plans', 'models', 'library', 'settings', 'help', 'users'];
  function show(view) {
    if (view === 'register') view = 'requests';
    if (!VIEWS.includes(view)) view = 'requests';
    if (view === 'request' && !S.cur) view = 'requests';
    if (view === 'users' && !(window.CAW_HOST && window.CAW_HOST.isAdmin())) view = 'requests';
    if (S.view === 'request' && view !== 'request') togglePick(false);
    S.view = view;
    const railView = view === 'request' ? 'requests' : view;
    for (const b of $$('#rail button')) b.setAttribute('aria-current', b.dataset.view === railView ? 'page' : 'false');
    for (const k of VIEWS) { const el = $('#view-' + k); if (el) el.hidden = k !== view; }
    document.body.dataset.view = view;
    if (view === 'requests') renderRequests();
    else if (view === 'request') renderRequest();
    else if (view === 'quick') renderQuick();
    else if (view === 'network') renderNetwork();
    else if (view === 'zones') renderZones();
    else if (view === 'sewer') renderSewerView();
    else if (view === 'plans') renderPlans();
    else if (view === 'models') renderModels();
    else if (view === 'library') renderLibrary();
    else if (view === 'settings') renderSettings();
    else if (view === 'help') renderHelp();
    else if (view === 'users') renderUsers();
    try { history.replaceState(null, '', '#' + railView); } catch (e) { /* ignore */ }
    window.scrollTo(0, 0);
  }
  function renderAll() { renderRequests(); if (S.view !== 'requests') show(S.view); }
  function renderTownSel() {
    const sel = $('#townSel');
    if (!sel) return;
    townsFromData();
    fill(sel, ...S.towns.map(t => h('option', { value: t, selected: t === S.town }, t)));
  }
  /** change the town: its models, requests, layers and plans */
  function switchTown(t) {
    if (!t || t === S.town) { renderTownSel(); return; }
    S.town = t; lsSet('caw.town', t);
    for (const k of Object.keys(S.engines)) { S.engines[k].terminate(); delete S.engines[k]; }
    for (const k of Object.keys(loadingKey)) delete loadingKey[k];
    S.wanted = {};
    for (const m of Object.values(S.maps)) { m.clear(); m._fitKey = null; m._touched = false; m._reqId = null; }
    S.zonePal = null; S.planCache = null; S.netScen = 'sq'; pruneSewerEngines(); S.sewerSel = null;
    Object.assign(S.quick, { location: null, parcel: null, ctx: null, siteText: '' });
    if (S.cur && S.cur.req.town && S.cur.req.town !== S.town) S.cur = null;
    renderTownSel(); renderChips(); refreshMapLayers(); ensureEnginesForTown();
    show(S.view === 'request' ? 'requests' : S.view);
  }
  function bindShell() {
    for (const b of $$('#rail button')) b.addEventListener('click', () => show(b.dataset.view));
    $('#townSel').addEventListener('change', (e) => switchTown(e.target.value));
    // the page theme changes the chart and the horizon colours drawn on canvases
    const themed = () => { drawResultChart(); renderChips(); if (S.maps.sewer) S.maps.sewer.draw(); if (S.maps.sewerView) S.maps.sewerView.draw(); };
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themed);
    new MutationObserver(themed).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    let rz = 0;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { drawResultChart(); if (S.maps.net) S.maps.net.padL = netPadL(); }, 150); });
    window.addEventListener('beforeunload', (e) => { if (S.cur && S.cur.dirty && S.cur.req.requestNo) e.preventDefault(); });
  }
  async function start() {
    bindShell();
    initSearch();
    renderTownSel();
    renderChips();
    const hash = (location.hash || '').replace('#', '');
    S.view = 'requests';
    renderRequests();
    show(VIEWS.includes(hash) && hash !== 'request' ? hash : 'requests');
    await initCaps();
    const foot = $('#railFoot'); if (foot) foot.textContent = S.local ? 'Local mode: requests stay in this browser' : '';
    hostShell();
    if (S.view === 'requests' && hash === 'users') show('users');
    subscribe();
    if (S.local && S.view === 'models') renderModels();
  }
  start();

  // for checking the state in the browser console
  window.CAW = S;
  window.CAW_API = { engineReady, modelHorizons, openRequest, show, renderRequest, switchTown };
})();

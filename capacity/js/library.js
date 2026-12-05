/*
 * library.js - reference material for capacity analyses:
 *  - documents (masterplans, condition assessments, reports): text extraction from
 *    PDF / DOCX / TXT / MD and passage search for a development's supply zones,
 *    masterplan items and suburb;
 *  - map layers (ESRI shapefiles): .shp/.dbf/.prj/.cpg reading, conversion to the
 *    model's Transverse Mercator frame, compact storage encoding, point-in-polygon
 *    site context and erf look-up.
 * Browser globals used: Archive (unzip), Geo, pdfjsLib (loaded on demand from cdnjs).
 */
(function (root) {
  'use strict';
  const Geo = (typeof module !== 'undefined' && module.exports) ? require('./geo.js') : root.Geo;
  const Archive = (typeof module !== 'undefined' && module.exports) ? require('./archive.js') : root.Archive;

  // ================================================================== PDF.js loader
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('could not load ' + src)); document.head.append(s); });
  }
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  let pdfjsPromise = null;
  /** pdf.js runs in this thread (the worker script is loaded as a plain script, so no cross-origin worker is needed) */
  function pdfjs() {
    if (root.pdfjsLib && root.pdfjsWorker) return Promise.resolve(root.pdfjsLib);
    if (!pdfjsPromise) {
      pdfjsPromise = (async () => {
        await loadScript(PDFJS + 'pdf.min.js');
        await loadScript(PDFJS + 'pdf.worker.min.js');
        root.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
        return root.pdfjsLib;
      })().catch((e) => { pdfjsPromise = null; throw e; });
    }
    return pdfjsPromise;
  }
  async function openPdf(bytes) {
    const lib = await pdfjs();
    return lib.getDocument({ data: bytes, isEvalSupported: false, disableFontFace: false }).promise;
  }

  // ================================================================== text extraction
  async function pdfText(bytes, onProgress) {
    const doc = await openPdf(bytes);
    const pages = [];
    for (let k = 1; k <= doc.numPages; k++) {
      const page = await doc.getPage(k);
      const tc = await page.getTextContent();
      let s = '';
      for (const it of tc.items) {
        if (typeof it.str !== 'string') continue;
        s += it.str;
        if (it.hasEOL) s += '\n'; else if (it.str && !/\s$/.test(it.str)) s += ' ';
      }
      pages.push(s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
      if (onProgress) onProgress(k / doc.numPages);
    }
    const text = pages.map((p, i) => `[Page ${i + 1}]\n${p}`).join('\n\n');
    return { text, pages: doc.numPages, emptyPages: pages.filter(p => p.length < 30).length };
  }

  const WNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  function docxXmlToText(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const body = doc.getElementsByTagNameNS(WNS, 'body')[0];
    if (!body) throw new Error('This file has no Word document body');
    const out = [];
    const runText = (el) => {
      let s = '';
      const walk = (n) => {
        for (let c = n.firstChild; c; c = c.nextSibling) {
          if (c.nodeType !== 1) continue;
          const ln = c.localName;
          if (ln === 't') s += c.textContent;
          else if (ln === 'tab') s += '\t';
          else if (ln === 'br' || ln === 'cr') s += '\n';
          else if (ln === 'delText' || ln === 'instrText') continue;
          else walk(c);
        }
      };
      walk(el);
      return s;
    };
    const headingLevel = (p) => {
      const ppr = p.getElementsByTagNameNS(WNS, 'pPr')[0];
      if (!ppr) return 0;
      const st = ppr.getElementsByTagNameNS(WNS, 'pStyle')[0];
      const v = st ? (st.getAttributeNS(WNS, 'val') || st.getAttribute('w:val') || '') : '';
      const m = /heading\s*(\d)|kop\s*(\d)|^(\d)$/i.exec(v);
      if (m) return Number(m[1] || m[2] || m[3]);
      if (/^title$/i.test(v)) return 1;
      const ol = ppr.getElementsByTagNameNS(WNS, 'outlineLvl')[0];
      if (ol) { const n = Number(ol.getAttributeNS(WNS, 'val') || ol.getAttribute('w:val')); if (n >= 0 && n < 6) return n + 1; }
      return 0;
    };
    const block = (n) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1) continue;
        if (c.localName === 'p') {
          const t = runText(c).replace(/[ \t]+/g, ' ').trim();
          if (!t) continue;
          const lv = headingLevel(c);
          out.push(lv ? '#'.repeat(Math.min(lv, 6)) + ' ' + t : t);
        } else if (c.localName === 'tbl') {
          for (const tr of Array.from(c.getElementsByTagNameNS(WNS, 'tr'))) {
            if (tr.parentNode !== c) continue; // nested tables are read inside their cell
            const cells = Array.from(tr.childNodes).filter(x => x.nodeType === 1 && x.localName === 'tc').map(tc => runText(tc).replace(/\s+/g, ' ').trim());
            if (cells.some(Boolean)) out.push('| ' + cells.join(' | ') + ' |');
          }
          out.push('');
        } else if (c.localName === 'sdt') {
          const sc = c.getElementsByTagNameNS(WNS, 'sdtContent')[0];
          if (sc) block(sc);
        }
      }
    };
    block(body);
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
  }
  async function docxText(bytes) {
    const files = await Archive.unzip(bytes, n => n === 'word/document.xml');
    if (!files.length) throw new Error('Not a Word .docx file (word/document.xml missing)');
    const xml = new TextDecoder('utf-8').decode(files[0].data);
    return { text: docxXmlToText(xml) };
  }
  function cleanMarkdown(s) {
    return s.replace(/<img[^>]*>/gi, '').replace(/<\/?(span|sup|sub|col|colgroup|caption|p|strong|em|b|i|u|br)[^>]*>/gi, ' ')
      .replace(/<\/?(table|thead|tbody|tr)[^>]*>/gi, '\n').replace(/<\/?(td|th)[^>]*>/gi, ' | ').replace(/<[^>]+>/g, ' ')
      .replace(/\*\*([^*]+)\*\*/g, '$1').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
  }
  function isZip(u8) { return u8.length > 4 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04; }
  function isPdf(u8) { return u8.length > 4 && u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46; }
  /** Extract searchable text from an uploaded document. Returns {text, kind, pages?, emptyPages?, warning?} */
  async function extractText(name, bytes, onProgress) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (isPdf(u8)) {
      const r = await pdfText(u8, onProgress);
      r.kind = 'pdf';
      if (r.pages && r.emptyPages / r.pages > 0.5) r.warning = `${r.emptyPages} of ${r.pages} pages have no text layer (scanned images); those pages cannot be searched.`;
      return r;
    }
    if (isZip(u8)) { const r = await docxText(u8); r.kind = 'docx'; return r; }
    if (/\.(doc|xls|ppt)$/i.test(name) && u8[0] === 0xd0 && u8[1] === 0xcf) throw new Error('Old binary Word (.doc) files cannot be read here. Save the file as .docx or PDF and add it again.');
    let text = new TextDecoder('utf-8').decode(u8);
    if (/\.(md|markdown|html?)$/i.test(name) || /<(span|img|table)\b/i.test(text.slice(0, 20000))) text = cleanMarkdown(text);
    return { text, kind: 'text' };
  }

  // ================================================================== passage search
  /** Split document text into passages with section context. */
  function passages(text) {
    const lines = text.split('\n');
    const out = [];
    let heading = '', page = '', tableHead = '', buf = [], start = 0;
    const flush = () => {
      const t = buf.join(' ').replace(/\s+/g, ' ').trim();
      if (t.length > 2) out.push({ text: t, heading, page, at: start });
      buf = [];
    };
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i].trim();
      const pg = /^\[Page (\d+)\]$/.exec(ln);
      if (pg) { flush(); page = pg[1]; continue; }
      if (/^#{1,6}\s/.test(ln)) { flush(); heading = ln.replace(/^#+\s*/, ''); tableHead = ''; continue; }
      if (/^\d+(\.\d+){0,3}\s+[A-Z][^.]{2,80}$/.test(ln) && ln.length < 90) { flush(); heading = ln; continue; } // numbered heading in PDFs
      if (!ln) { flush(); tableHead = ''; continue; }
      if (ln.startsWith('|')) {
        flush();
        if (/^\|[\s:|-]+\|?$/.test(ln)) continue; // markdown separator row
        const row = ln.replace(/^\||\|$/g, '').split('|').map(c => c.trim()).filter((c, k, a) => c || k < a.length - 1).join(' | ');
        if (!tableHead) { tableHead = row; out.push({ text: row, heading, page, at: i, header: true }); }
        else out.push({ text: row, heading, page, at: i, tableHead });
        continue;
      }
      if (!buf.length) start = i;
      buf.push(ln);
      if (buf.join(' ').length > 900) flush();
    }
    flush();
    return out;
  }
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /**
   * Find the passages of the documents most relevant to a development.
   * terms: [{t: 'Brandkop', w: 3, exact: false}] - exact = case-sensitive whole word (item codes)
   */
  function searchDocs(docs, terms, opts = {}) {
    const max = opts.max || 12;
    const res = [];
    const tre = terms.filter(t => t.t && t.t.trim().length >= 2).map(t => ({ w: t.w || 1, t: t.t.trim(), re: new RegExp((t.exact ? '(?<![A-Za-z0-9])' : '\\b') + escRe(t.t.trim()) + (t.exact ? '(?![A-Za-z0-9.])' : '\\b'), t.exact ? 'g' : 'gi') }));
    if (!tre.length) return [];
    for (const d of docs) {
      if (!d.passages) d.passages = passages(d.text || '');
      for (const p of d.passages) {
        if (p.header) continue;
        let score = 0;
        const hit = new Set();
        for (const t of tre) {
          t.re.lastIndex = 0;
          const n = (p.text.match(t.re) || []).length;
          if (n) { score += t.w * Math.min(3, n); hit.add(t.t); }
        }
        if (!score) continue;
        if (hit.size > 1) score *= 1 + 0.5 * (hit.size - 1);
        if (p.text.length < 60) score *= 0.6;
        res.push({ doc: d.title, docId: d.id, heading: p.heading, page: p.page, tableHead: p.tableHead || '', text: p.text, score, hits: [...hit] });
      }
    }
    res.sort((a, b) => b.score - a.score);
    // keep variety: at most 4 passages per heading
    const per = new Map(), out = [];
    for (const r of res) {
      const k = r.docId + '|' + r.heading;
      if ((per.get(k) || 0) >= 3) continue;
      per.set(k, (per.get(k) || 0) + 1);
      out.push(r);
      if (out.length >= max) break;
    }
    return out;
  }
  /** Shorten a passage to the window holding the most distinct search terms */
  function excerpt(text, hits, len = 520) {
    if (text.length <= len) return text;
    const low = text.toLowerCase();
    const occ = [];
    for (const h of hits || []) { const t = String(h).toLowerCase(); let i = low.indexOf(t); while (i >= 0) { occ.push([i, t]); i = low.indexOf(t, i + 1); } }
    let best = 0, bestN = -1;
    for (const [i] of occ) {
      const a = Math.max(0, i - Math.floor(len / 4)), b = a + len;
      const n = new Set(occ.filter(([j]) => j >= a && j < b).map(([, t]) => t)).size;
      if (n > bestN) { bestN = n; best = a; }
    }
    let a = Math.max(0, Math.min(text.length - len, best));
    // start at a sentence or word boundary
    const dot = text.lastIndexOf('. ', a + 40);
    if (dot > a - 120 && dot >= 0 && dot < a + 40) a = dot + 2; else { const sp = text.indexOf(' ', a); if (sp > 0 && sp - a < 20) a = sp + 1; }
    return (a > 0 ? '…' : '') + text.slice(a, a + len).trim() + (a + len < text.length ? '…' : '');
  }

  // ================================================================== shapefiles
  function parseShp(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 100 || dv.getInt32(0, false) !== 9994) throw new Error('not an ESRI .shp file');
    const type = dv.getInt32(32, true);
    const geoms = [];
    let p = 100;
    while (p + 12 <= u8.length) {
      const len = dv.getInt32(p + 4, false) * 2;
      // some programs leave stray bytes after the last record (the header's length counts them): stop at the first record that cannot be one
      if (len < 0 || p + 8 + len > u8.length) break;
      const c = p + 8;
      p = c + len;
      if (len < 4 || c + 4 > u8.length) { geoms.push(null); continue; }
      const st = dv.getInt32(c, true);
      if (st === 0) { geoms.push(null); continue; }
      if (st === 1 || st === 11 || st === 21) { geoms.push([new Float64Array([dv.getFloat64(c + 4, true), dv.getFloat64(c + 12, true)])]); continue; }
      if (st === 8 || st === 18 || st === 28) {
        const n = dv.getInt32(c + 36, true), parts = [];
        for (let k = 0; k < n; k++) parts.push(new Float64Array([dv.getFloat64(c + 40 + 16 * k, true), dv.getFloat64(c + 48 + 16 * k, true)]));
        geoms.push(parts); continue;
      }
      if (st === 3 || st === 5 || st === 13 || st === 15 || st === 23 || st === 25) {
        const np = dv.getInt32(c + 36, true), npt = dv.getInt32(c + 40, true);
        const ps = c + 44, pts = ps + 4 * np;
        const parts = [];
        for (let i = 0; i < np; i++) {
          const s = dv.getInt32(ps + 4 * i, true), e = i + 1 < np ? dv.getInt32(ps + 4 * (i + 1), true) : npt;
          const ring = new Float64Array(Math.max(0, e - s) * 2);
          for (let k = s; k < e; k++) { ring[2 * (k - s)] = dv.getFloat64(pts + 16 * k, true); ring[2 * (k - s) + 1] = dv.getFloat64(pts + 16 * k + 8, true); }
          parts.push(ring);
        }
        geoms.push(parts); continue;
      }
      geoms.push(null); // multipatch etc.
    }
    const base = type % 10;
    const kind = base === 1 || base === 8 ? 'point' : base === 3 ? 'line' : base === 5 ? 'polygon' : 'other';
    return { type, kind, geoms };
  }
  function parseDbf(u8, encoding) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const n = dv.getUint32(4, true), hlen = dv.getUint16(8, true), rlen = dv.getUint16(10, true);
    const fields = [];
    let td;
    try { td = new TextDecoder(encoding || 'windows-1252'); } catch (e) { td = new TextDecoder('windows-1252'); }
    for (let o = 32; o + 32 <= hlen && u8[o] !== 0x0d; o += 32) {
      let e = o; while (e < o + 11 && u8[e]) e++;
      fields.push({ name: td.decode(u8.subarray(o, e)).trim(), type: String.fromCharCode(u8[o + 11]), len: u8[o + 16], dec: u8[o + 17] });
    }
    const recs = [];
    let p = hlen;
    const pools = fields.map(() => new Map());
    const text = (a, b, pool) => {
      let ascii = true;
      for (let i = a; i < b; i++) if (u8[i] > 0x7e) { ascii = false; break; }
      if (!ascii) return td.decode(u8.subarray(a, b));
      while (b > a && (u8[b - 1] === 0x20 || u8[b - 1] === 0)) b--;
      while (a < b && (u8[a] === 0x20 || u8[a] === 0)) a++;
      if (b - a > 40) return String.fromCharCode.apply(null, u8.subarray(a, b));
      let key = '';
      for (let i = a; i < b; i++) key += String.fromCharCode(u8[i]);
      let v = pool.get(key);
      if (v === undefined) { v = key; if (pool.size < 5000) pool.set(key, v); }
      return v;
    };
    for (let r = 0; r < n && p + rlen <= u8.length; r++, p += rlen) {
      const del = u8[p] === 0x2a;
      let q = p + 1;
      const rec = [];
      for (let fi = 0; fi < fields.length; fi++) {
        const f = fields[fi];
        let v = text(q, q + f.len, pools[fi]).replace(/\0/g, '').trim();
        q += f.len;
        if ((f.type === 'N' || f.type === 'F') && v !== '') { const x = Number(v); v = isFinite(x) ? x : v; }
        else if (f.type === 'L') v = /^[YyTt]/.test(v) ? 'Yes' : /^[NnFf]/.test(v) ? 'No' : '';
        rec.push(v === '' ? null : v);
      }
      recs.push(del ? null : rec);
    }
    return { fields, recs };
  }
  function crsFromPrj(wkt) {
    if (!wkt) return null;
    const num = (k) => { const m = new RegExp('"?' + k + '"?\\s*,\\s*([-0-9.eE]+)', 'i').exec(wkt); return m ? Number(m[1]) : null; };
    const cape = /Cape|Clarke_1880|Clarke 1880/i.test(wkt);
    if (/PROJCS/i.test(wkt)) {
      if (!/Transverse_Mercator|Transverse Mercator|Gauss_Kruger|Gauss Conformal/i.test(wkt)) return { kind: 'unsupported', wkt, cape };
      return { kind: 'tm', cm: num('Central_Meridian') ?? num('longitude_of_center') ?? 27, k0: num('Scale_Factor') ?? 1, fe: num('False_Easting') ?? 0, fn: num('False_Northing') ?? 0,
        south: /South_Orientated|South Orientated|Westing|Southing/i.test(wkt), cape, name: (/PROJCS\["([^"]+)"/.exec(wkt) || [])[1] || '' };
    }
    if (/GEOGCS/i.test(wkt)) return { kind: 'geo', cape, name: (/GEOGCS\["([^"]+)"/.exec(wkt) || [])[1] || '' };
    return null;
  }
  /** function (x, y) -> [x, y] in the model frame (TM, central meridian mcm, scale 1, no false origin) */
  function makeTransform(crs, mcm, sample) {
    let c = crs;
    let guessed = false, mismatch = '';
    const looksDegrees = sample && Math.abs(sample[0]) <= 180 && Math.abs(sample[1]) <= 90;
    // a .prj that contradicts the coordinates (e.g. says degrees while the values are metres) is overruled
    if (c && c.kind === 'geo' && sample && !looksDegrees) { mismatch = 'The .prj file says longitude / latitude, but the coordinates are in metres'; c = null; }
    else if (c && c.kind === 'tm' && looksDegrees) { mismatch = 'The .prj file says projected metres, but the coordinates are in degrees'; c = null; }
    if (!c || c.kind === 'unsupported') {
      guessed = true;
      if (looksDegrees) c = { kind: 'geo' };
      else c = { kind: 'tm', cm: mcm, k0: 1, fe: 0, fn: 0 };
    }
    let f;
    if (c.kind === 'geo') f = (x, y) => Geo.toTM(y, x, mcm);
    else if (c.cm === mcm && c.k0 === 1 && !c.fe && !c.fn && !c.south) f = (x, y) => [x, y];
    else f = (x, y) => { let X = x - c.fe, Y = y - c.fn; if (c.south) { X = -X; Y = -Y; } const [lat, lon] = Geo.fromTM(X, Y, c.cm, c.k0); return Geo.toTM(lat, lon, mcm); };
    return { f, crs: c, guessed, mismatch };
  }
  function basename(n) { return n.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, ''); }
  /**
   * Read shapefiles from a list of files [{name, data}] (a zipped shapefile is unzipped first).
   * Returns [{name, kind, fields, recs, geoms, prj, cpg, warnings}]
   */
  async function readShapefiles(files) {
    let all = [];
    const kml = [];
    for (const f of files) {
      if (/\.kmz$/i.test(f.name)) { for (const k of await Archive.unzip(f.data, n => /\.kml$/i.test(n))) kml.push({ name: basename(f.name), data: k.data }); }
      else if (/\.kml$/i.test(f.name)) kml.push({ name: basename(f.name), data: f.data });
      else if (/\.zip$/i.test(f.name) || isZip(f.data)) all.push(...await Archive.unzip(f.data, n => /\.(shp|dbf|prj|cpg|shx|kml)$/i.test(n) && !/__MACOSX/.test(n)));
      else all.push(f);
    }
    for (const f of all.filter(x => /\.kml$/i.test(x.name))) kml.push({ name: basename(f.name), data: f.data });
    all = all.filter(x => !/\.kml$/i.test(x.name));
    const groups = new Map();
    for (const f of all) {
      const ext = (/\.([^.]+)$/.exec(f.name) || [])[1];
      if (!ext) continue;
      const key = basename(f.name).toLowerCase();
      const g = groups.get(key) || { name: basename(f.name) };
      g[ext.toLowerCase()] = f.data;
      groups.set(key, g);
    }
    const out = [];
    out.skipped = [];
    for (const g of groups.values()) {
      if (!g.shp) { out.skipped.push({ name: g.name, have: Object.keys(g).filter(k => k !== 'name') }); continue; }
      const warnings = [];
      const shp = parseShp(g.shp);
      const cpg = g.cpg ? new TextDecoder().decode(g.cpg).trim() : '';
      const enc = /utf-?8/i.test(cpg) ? 'utf-8' : /1252|ansi/i.test(cpg) || !cpg ? 'windows-1252' : cpg;
      const dbf = g.dbf ? parseDbf(g.dbf, enc) : { fields: [], recs: [] };
      if (!g.dbf) warnings.push('No .dbf file: the features have no attributes.');
      const prj = g.prj ? new TextDecoder().decode(g.prj) : '';
      if (!g.prj) warnings.push('No .prj file: the coordinate system was guessed from the coordinates.');
      if (g.dbf) repairShapeRecords(shp.geoms, dbf.recs, warnings);
      out.push({ name: g.name, kind: shp.kind, fields: dbf.fields, recs: dbf.recs, geoms: shp.geoms, prj, warnings });
    }
    for (const k of kml) out.push(...readKml(new TextDecoder('utf-8').decode(k.data), k.name));
    return out;
  }
  /**
   * Some editors move a feature by emptying its old shape and appending the moved shape at the end of the .shp,
   * without adding a .dbf record. When the number of extra shapes equals the number of records with an empty
   * shape, the records are paired with the appended shapes in order (and the user is told).
   */
  function repairShapeRecords(geoms, recs, warnings) {
    const isNull = (gm) => !gm || !gm.some(r => r && r.length >= 2);
    const nRec = recs.length, extra = geoms.length - nRec;
    const s = (n, one, many) => n === 1 ? one : many;
    if (extra > 0) {
      const empty = [];
      for (let k = 0; k < nRec; k++) if (recs[k] !== null && isNull(geoms[k])) empty.push(k);
      const tail = geoms.slice(nRec);
      if (empty.length === extra && tail.every(t => !isNull(t))) {
        empty.forEach((k, j) => { geoms[k] = tail[j]; });
        geoms.length = nRec;
        warnings.push(`${extra} ${s(extra, 'record had an empty shape', 'records had empty shapes')} and the .shp ended with ${extra} ${s(extra, 'shape', 'shapes')} without a record – what an edit that moves features leaves behind. They were paired in order; check ${s(extra, 'its position', 'their positions')}.`);
      } else warnings.push(`The .shp has ${extra} more ${s(extra, 'shape', 'shapes')} than the .dbf has records; ${s(extra, 'that shape has', 'those shapes have')} no attributes.`);
    } else if (extra < 0) warnings.push(`The .dbf has ${-extra} more ${s(-extra, 'record', 'records')} than the .shp has shapes; ${s(-extra, 'it is', 'they are')} left out.`);
  }
  const WGS84_WKT = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  function xmlText(s) {
    return String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCharCode(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ').trim();
  }
  /**
   * Google Earth KML (from a .kml or .kmz): placemarks become features, one layer per geometry kind.
   * Attributes come from ExtendedData and from two-column tables in the description (spreadsheet exports).
   */
  function readKml(text, name) {
    const pms = text.match(/<Placemark\b[\s\S]*?<\/Placemark>/g) || [];
    const fieldNames = ['Name'];
    const kinds = { point: [], line: [], polygon: [] };
    const coords = (t) => { const v = []; for (const c of t.trim().split(/\s+/)) { const p = c.split(','); if (p.length >= 2 && isFinite(+p[0]) && isFinite(+p[1])) v.push(+p[0], +p[1]); } return Float64Array.from(v); };
    for (const pm of pms) {
      const attrs = { Name: xmlText((/<name>([\s\S]*?)<\/name>/.exec(pm) || [])[1]) };
      const add = (k, v) => { k = xmlText(k).slice(0, 40); if (!k || k === 'Name') return; if (!fieldNames.includes(k)) fieldNames.push(k); attrs[k] = xmlText(v); };
      for (const m of pm.matchAll(/<Data\s+name="([^"]+)"[^>]*>[\s\S]*?<value>([\s\S]*?)<\/value>/g)) add(m[1], m[2]);
      for (const m of pm.matchAll(/<SimpleData\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/SimpleData>/g)) add(m[1], m[2]);
      const desc = (/<description>([\s\S]*?)<\/description>/.exec(pm) || [])[1] || '';
      const html = desc.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      let rows = 0;
      for (const m of html.matchAll(/<tr[^>]*>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)) { add(m[1], m[2]); rows++; }
      if (!rows && xmlText(desc)) add('Description', xmlText(desc).slice(0, 250));
      const geo = pm.replace(/<LookAt>[\s\S]*?<\/LookAt>/g, '');
      for (const m of geo.matchAll(/<Point>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)) { const c = coords(m[1]); if (c.length >= 2) kinds.point.push({ attrs, geom: [c.subarray(0, 2)] }); }
      for (const m of geo.matchAll(/<LineString>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/g)) { const c = coords(m[1]); if (c.length >= 4) kinds.line.push({ attrs, geom: [c] }); }
      for (const m of geo.matchAll(/<Polygon>([\s\S]*?)<\/Polygon>/g)) {
        const rings = [...m[1].matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/g)].map(r => coords(r[1])).filter(r => r.length >= 6);
        if (rings.length) kinds.polygon.push({ attrs, geom: rings });
      }
    }
    const fields = fieldNames.map(n => ({ name: n, type: 'C', len: 254, dec: 0 }));
    const used = Object.entries(kinds).filter(([, v]) => v.length);
    return used.map(([kind, list]) => ({
      name: used.length > 1 ? `${name} (${kind}s)` : name, kind, fields,
      recs: list.map(x => fieldNames.map(n => (x.attrs[n] === undefined || x.attrs[n] === '') ? null : x.attrs[n])),
      geoms: list.map(x => x.geom), prj: WGS84_WKT, warnings: []
    }));
  }
  /**
   * Convert a read shapefile into a stored layer (model frame, decimetre deltas).
   * keep: field names to keep (default: up to 12 first text/number fields)
   */
  function encodeLayer(shp, mcm, opts = {}) {
    let sample = null;
    for (const g of shp.geoms) if (g && g[0] && g[0].length >= 2) { sample = [g[0][0], g[0][1]]; break; }
    const crs = crsFromPrj(shp.prj);
    const tr = makeTransform(crs, mcm, sample);
    const warnings = shp.warnings.slice();
    if (tr.mismatch) warnings.push(tr.mismatch + '; ' + (tr.crs.kind === 'geo' ? 'they were read as longitude / latitude (WGS84).' : `they were read in the model's Lo${mcm} system.`));
    else if (tr.guessed) warnings.push(tr.crs.kind === 'geo' ? 'Coordinates read as longitude / latitude (WGS84).' : `Coordinates assumed to be in the model's Lo${mcm} system.`);
    if (crs && crs.cape) warnings.push('The layer uses the old Cape datum (Clarke 1880); positions can be out by about 200–300 m. Re-project it to Hartebeesthoek94 for accurate results.');
    if (shp.kind === 'point' && shp.geoms.length >= DOTS_MIN) return encodeDots(shp, mcm, tr, warnings, opts);
    const fieldIdx = shp.fields.map((f, i) => [f, i]);
    // keep up to 12 informative fields: never-empty ones first; fields blank in every record (e.g. KML leftovers) are dropped,
    // and when there are too many, fields holding the same value in every record go too
    const filled = (i) => shp.recs.some(r => r && r[i] !== null && r[i] !== undefined && String(r[i]).trim() !== '');
    const varied = (i) => { let v; for (const r of shp.recs) { if (!r) continue; const x = r[i] === null || r[i] === undefined ? '' : String(r[i]).trim(); if (v === undefined) v = x; else if (x !== v) return true; } return false; };
    let cand = fieldIdx.filter(([f, i]) => f.type !== 'M' && f.type !== 'B' && f.type !== 'G' && !kmlJunk.test(f.name) && filled(i));
    if (cand.length > 12 && shp.recs.length > 1) cand = cand.filter(([, i]) => varied(i));
    const keepNames = opts.keep || cand.slice(0, 12).map(([f]) => f.name);
    const idx = keepNames.map(n => shp.fields.findIndex(f => f.name === n)).filter(i => i >= 0);
    // polygons without any attribute (e.g. building outlines) get their area, in m², as an attribute
    const areaOnly = shp.kind === 'polygon' && !idx.length;
    const feats = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    // a feature stored in the other unit than the rest of the layer (degrees among metres, or the reverse) is converted on its own
    const geoF = (x, y) => Geo.toTM(y, x, mcm), lonlat = (r) => Math.abs(r[0]) <= 180 && Math.abs(r[1]) <= 90;
    const odd = [];
    let noShape = 0;
    for (let k = 0; k < shp.geoms.length; k++) {
      const g = shp.geoms[k];
      const rec = shp.recs[k];
      if (rec === null) continue;
      if (!g || !g.some(r => r && r.length >= 2)) { noShape++; continue; }
      let f = tr.f;
      const first = g.find(r => r && r.length >= 2);
      if (first && tr.crs.kind !== 'geo' && lonlat(first)) { f = geoF; odd.push(k); }
      else if (first && tr.crs.kind === 'geo' && !lonlat(first)) { f = (x, y) => [x, y]; odd.push(k); }
      const parts = [];
      let area = 0;
      for (const ring of g) {
        const n = ring.length / 2;
        if (!n) continue;
        const enc = new Array(2 * n);
        let px = 0, py = 0, qx = NaN, qy = NaN, fx = NaN, fy = NaN, a2 = 0;
        for (let v = 0; v < n; v++) {
          const [x, y] = f(ring[2 * v], ring[2 * v + 1]);
          if (!isFinite(x) || !isFinite(y)) continue;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (isFinite(qx)) a2 += qx * y - x * qy; else { fx = x; fy = y; }
          qx = x; qy = y;
          const ix = Math.round(x * 10), iy = Math.round(y * 10);
          enc[2 * v] = ix - px; enc[2 * v + 1] = iy - py; px = ix; py = iy;
        }
        if (isFinite(qx)) a2 += qx * fy - fx * qy;
        area += a2 / 2;
        parts.push(enc);
      }
      if (!parts.length) continue;
      const attrs = rec ? idx.map(i => rec[i]) : [];
      if (areaOnly) attrs.push(Math.round(Math.abs(area)));
      feats.push([attrs, parts]);
    }
    if (noShape) warnings.push(`${noShape} ${noShape === 1 ? 'record has an empty shape (no location) and is' : 'records have empty shapes (no location) and are'} not on the map.`);
    if (odd.length) {
      const txt = (k) => { const r = shp.recs[k] || []; const v = r.find(x => typeof x === 'string' && x.trim()); return v ? `"${v.trim()}"` : `record ${k + 1}`; };
      warnings.push(`${odd.length} feature${odd.length > 1 ? 's were' : ' was'} stored in ${tr.crs.kind === 'geo' ? 'metres' : 'longitude / latitude'} unlike the rest of the layer (${odd.slice(0, 3).map(txt).join(', ')}${odd.length > 3 ? ', …' : ''}); converted.`);
    }
    return { v: 1, name: shp.name, kind: shp.kind, cm: mcm, fields: idx.map(i => shp.fields[i].name).concat(areaOnly ? ['Area_m2'] : []), count: feats.length,
      bbox: [x0, y0, x1, y1], crs: tr.crs, warnings, feats };
  }
  const kmlJunk = /^(tessellate|extrude|visibility|draworder|altitudemo(de)?|icon|snippet|timestamp|begin|end)$/i;
  /** point layers with this many points or more are stored as compact "dots" */
  const DOTS_MIN = 20000;
  function bytesToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToBytes(b) { const s = atob(b); const u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
  /**
   * Dense point layer (e.g. a dwelling inventory with 100 000+ points): positions on a 1–4 m grid
   * (two Uint16 per point, relative to the south-west corner) and up to 6 categorical fields as one byte each.
   */
  function encodeDots(shp, mcm, tr, warnings, opts) {
    const n = shp.geoms.length;
    const maxF = opts.keep ? opts.keep.length : 6;
    const cats = [];
    for (let i = 0; i < shp.fields.length && cats.length < maxF; i++) {
      const f = shp.fields[i];
      if (kmlJunk.test(f.name) || (opts.keep && !opts.keep.includes(f.name))) continue;
      const vals = new Map();
      let ok = true;
      for (let k = 0; k < n; k++) {
        const r = shp.recs[k];
        const v = r && r[i] !== null && r[i] !== undefined ? String(r[i]).trim() : '';
        if (!vals.has(v)) { vals.set(v, vals.size); if (vals.size > 250) { ok = false; break; } }
      }
      if (ok && vals.size >= 2) cats.push({ name: f.name, i, vals });
    }
    const geoF = (x, y) => Geo.toTM(y, x, mcm), lonlat = (x, y) => Math.abs(x) <= 180 && Math.abs(y) <= 90;
    const xs = new Float64Array(n), ys = new Float64Array(n), src = new Int32Array(n);
    let m = 0, odd = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const g = shp.geoms[k];
      if (!g || !g[0] || g[0].length < 2 || shp.recs[k] === null) continue;
      const px = g[0][0], py = g[0][1];
      let f = tr.f;
      if (tr.crs.kind !== 'geo' && lonlat(px, py)) { f = geoF; odd++; }
      else if (tr.crs.kind === 'geo' && !lonlat(px, py)) { f = (x, y) => [x, y]; odd++; }
      const [x, y] = f(px, py);
      if (!isFinite(x) || !isFinite(y)) continue;
      xs[m] = x; ys[m] = y; src[m] = k; m++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (odd) warnings.push(`${odd} point${odd > 1 ? 's were' : ' was'} stored in a different unit from the rest of the layer; converted.`);
    const step = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / 65535));
    const xy = new Uint16Array(2 * m), codes = new Uint8Array(m * cats.length);
    for (let j = 0; j < m; j++) {
      xy[2 * j] = Math.round((xs[j] - x0) / step); xy[2 * j + 1] = Math.round((ys[j] - y0) / step);
      const r = shp.recs[src[j]];
      for (let q = 0; q < cats.length; q++) { const c = cats[q]; const v = r && r[c.i] !== null && r[c.i] !== undefined ? String(r[c.i]).trim() : ''; codes[j * cats.length + q] = c.vals.get(v); }
    }
    warnings.push(`${m.toLocaleString('en-ZA')} points stored on a ${step} m grid${cats.length ? ` with ${cats.map(c => c.name).join(', ')}` : ''}.`);
    return { v: 2, name: shp.name, kind: 'dots', cm: mcm, count: m, bbox: [x0, y0, x1, y1], origin: [x0, y0], step,
      fields: cats.map(c => c.name), cats: cats.map(c => [...c.vals.keys()]), xy: bytesToB64(new Uint8Array(xy.buffer)), codes: bytesToB64(codes),
      crs: tr.crs, warnings };
  }
  function decodeDots(c) {
    const xyb = b64ToBytes(c.xy), xy = new Uint16Array(xyb.buffer, 0, xyb.length >> 1);
    const n = c.count, x = new Float64Array(n), y = new Float64Array(n);
    for (let j = 0; j < n; j++) { x[j] = c.origin[0] + xy[2 * j] * c.step; y[j] = c.origin[1] + xy[2 * j + 1] * c.step; }
    const head = Object.assign({}, c); delete head.xy; delete head.codes;
    return Object.assign(head, { n, x, y, codes: b64ToBytes(c.codes), nf: c.fields.length });
  }
  /** indices of the points of a dots layer within r metres of (x, y) */
  function dotsNear(L, x, y, r) {
    const out = [];
    for (let j = 0; j < L.n; j++) { const dx = L.x[j] - x; if (dx > r || dx < -r) continue; const dy = L.y[j] - y; if (dy > r || dy < -r) continue; if (dx * dx + dy * dy <= r * r) out.push(j); }
    return out;
  }
  /** indices of the points of a dots layer inside polygon rings (bbox b first) */
  function dotsInRings(L, rings, b) {
    const out = [];
    for (let j = 0; j < L.n; j++) { const x = L.x[j], y = L.y[j]; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (pointInRings(x, y, rings)) out.push(j); }
    return out;
  }
  /** counts per value of field q of a dots layer, over the given indices (or all points) */
  function dotCounts(L, q, idx) {
    const cnt = new Array(L.cats[q].length).fill(0);
    if (idx) for (const j of idx) cnt[L.codes[j * L.nf + q]]++;
    else for (let j = 0; j < L.n; j++) cnt[L.codes[j * L.nf + q]]++;
    return L.cats[q].map((v, k) => [v, cnt[k]]).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]);
  }
  /**
   * Store repeated text values once: fields whose values repeat (land use, zoning, suburb …) are kept as a list per field, and
   * each feature holds the index. Large layers (a town's erven) shrink by half. Decoding puts the text back.
   */
  function dictEncode(layer, minSaving = 20000) {
    if (!layer.feats || layer.kind === 'dots') return layer;
    const nf = layer.fields.length, dictFields = [], dict = [];
    for (let i = 0; i < nf; i++) {
      const vals = new Map();
      let saving = 0, ok = true;
      for (const [a] of layer.feats) {
        const v = a[i];
        if (v === null || v === undefined) continue;
        if (typeof v !== 'string') { ok = false; break; }
        const n = vals.get(v); if (n === undefined) { vals.set(v, 1); if (vals.size > 20000) { ok = false; break; } } else { vals.set(v, n + 1); saving += v.length - 1; }
      }
      if (!ok || saving < minSaving) continue;
      const list = [...vals.keys()];
      const idx = new Map(list.map((v, k) => [v, k]));
      for (const [a] of layer.feats) if (typeof a[i] === 'string') a[i] = idx.get(a[i]);
      dictFields.push(i); dict.push(list);
    }
    if (dictFields.length) { layer.dictFields = dictFields; layer.dict = dict; }
    return layer;
  }
  /** Split an encoded layer into JSON chunks below maxBytes each. */
  function chunkLayer(layer, maxBytes = 12e6) {
    if (layer.kind === 'dots') { const head = Object.assign({}, layer); delete head.xy; delete head.codes; return { head, chunks: [JSON.stringify(layer)] }; }
    const head = Object.assign({}, layer); delete head.feats;
    const chunks = [];
    let cur = [], size = 0;
    for (const f of layer.feats) {
      const s = JSON.stringify(f).length + 1;
      if (cur.length && size + s > maxBytes) { chunks.push(cur); cur = []; size = 0; }
      cur.push(f); size += s;
    }
    if (cur.length) chunks.push(cur);
    return { head, chunks: chunks.map(c => JSON.stringify(Object.assign({}, head, { feats: c }))) };
  }
  /** Decode stored chunk JSON objects into drawable features {a: attrs, r: [Float64Array rings], b: bbox} */
  function decodeLayer(chunks) {
    if (chunks[0] && chunks[0].kind === 'dots') return decodeDots(chunks[0]);
    const head = Object.assign({}, chunks[0]); delete head.feats;
    const feats = [];
    const df = head.dictFields || null, dict = head.dict || null;
    delete head.dictFields; delete head.dict;
    for (const ch of chunks) {
      for (const [attrs, parts] of ch.feats) {
        if (df) for (let q = 0; q < df.length; q++) { const i = df[q], v = attrs[i]; if (typeof v === 'number') attrs[i] = dict[q][v]; }
        const rings = [];
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
        for (const enc of parts) {
          const n = enc.length / 2, r = new Float64Array(enc.length);
          let x = 0, y = 0;
          for (let v = 0; v < n; v++) {
            x += enc[2 * v] || 0; y += enc[2 * v + 1] || 0;
            const X = x / 10, Y = y / 10;
            r[2 * v] = X; r[2 * v + 1] = Y;
            if (X < bx0) bx0 = X; if (X > bx1) bx1 = X; if (Y < by0) by0 = Y; if (Y > by1) by1 = Y;
          }
          rings.push(r);
        }
        feats.push({ a: attrs, r: rings, b: [bx0, by0, bx1, by1] });
      }
    }
    head.feats = feats;
    return head;
  }

  // ================================================================== geometry helpers
  function pointInRings(x, y, rings) {
    let inside = false;
    for (const r of rings) {
      const n = r.length / 2;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = r[2 * i], yi = r[2 * i + 1], xj = r[2 * j], yj = r[2 * j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi + 1e-300) + xi) inside = !inside;
      }
    }
    return inside;
  }
  function distToRings(x, y, rings, closed) {
    let d = Infinity;
    for (const r of rings) {
      const n = r.length / 2;
      if (n === 1) { d = Math.min(d, Math.hypot(r[0] - x, r[1] - y)); continue; }
      for (let i = 0; i + 1 < n + (closed ? 1 : 0); i++) {
        const j = (i + 1) % n;
        const x1 = r[2 * i], y1 = r[2 * i + 1], x2 = r[2 * j], y2 = r[2 * j + 1];
        const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
        let t = L ? ((x - x1) * dx + (y - y1) * dy) / L : 0;
        t = Math.max(0, Math.min(1, t));
        d = Math.min(d, Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy)));
      }
    }
    return d;
  }
  /** area-weighted centroid of the outer ring (largest ring) */
  function centroid(rings) {
    let best = null, bestA = -1;
    for (const r of rings) {
      const n = r.length / 2;
      let a = 0, cx = 0, cy = 0;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const f = r[2 * j] * r[2 * i + 1] - r[2 * i] * r[2 * j + 1];
        a += f; cx += (r[2 * j] + r[2 * i]) * f; cy += (r[2 * j + 1] + r[2 * i + 1]) * f;
      }
      if (Math.abs(a) > bestA) { bestA = Math.abs(a); best = a ? [cx / (3 * a), cy / (3 * a)] : [r[0], r[1]]; }
    }
    return best;
  }
  /** Features of a decoded layer at / near a point: polygons containing it, or lines / points within maxD metres */
  function featuresAt(layer, x, y, maxD = 250) {
    const out = [];
    if (!layer.feats) return out;
    for (const f of layer.feats) {
      const b = f.b;
      if (layer.kind === 'polygon') {
        if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
        if (pointInRings(x, y, f.r)) out.push({ f, d: 0 });
      } else {
        if (x < b[0] - maxD || x > b[2] + maxD || y < b[1] - maxD || y > b[3] + maxD) continue;
        const d = distToRings(x, y, f.r, false);
        if (d <= maxD) out.push({ f, d });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }
  /** Guess the field holding erf / stand numbers */
  function guessKeyField(fields) {
    const names = fields.map(f => (typeof f === 'string' ? f : f.name));
    const pri = [/^erf(_?no|_?num|nr|number)?$/i, /^(stand|parcel)(_?no|_?num|nr|number)?$/i, /erf/i, /parcel|stand|lpi|sg_?code|prop/i];
    for (const re of pri) { const n = names.find(x => re.test(x)); if (n) return n; }
    return null;
  }
  /** Erf (or farm) number from request text like "Erf 8145", "Erf 8145 Universitas", "Portion 3 of Erf 120", "3/120", "Ptn 5 of the farm Brandkop 702" */
  function erfNumber(s) {
    const t = String(s || '');
    const m = /erf\s*(?:no\.?|number)?\s*(\d+)/i.exec(t) || /(?:portion|ptn\.?|remainder|rem\.?|re)\s*\d*\s*(?:of)?\s*(?:the\s+)?(?:erf|farm|plot|holding)?\s*[A-Za-z' ]*?(\d+)/i.exec(t)
      || /\b(?:\d+|RE)\s*\/\s*(\d+)\b/i.exec(t) || /(\d{2,})/.exec(t);
    return m ? String(Number(m[1])) : null;
  }
  /** The portion asked for in request text: "Portion 3 of Erf 120" and "3/120" give '3', "Remainder of Erf 120" and "RE/120" give 'RE', otherwise null (the whole erf) */
  function portionNumber(s) {
    const t = String(s || '');
    const m = /(?:portion|ptn\.?)\s*(\d+)/i.exec(t) || /\b(\d+)\s*\/\s*\d+\b/.exec(t);
    if (m) return String(Number(m[1]));
    return /\b(?:remainder|rem\.?|re)\b\s*(?:of|\/)/i.test(t) ? 'RE' : null;
  }
  /** parcel and portion of a cadastral key: "8145" → 8145/0, "336/654" → 654/336, "RE/654" → 654/RE, a 21-digit SG code → stand/portion */
  function parcelKey(v) {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    if (/^[A-Z][0-9A-Z]{7}\d{13}$/i.test(s)) return { parcel: String(Number(s.slice(8, 16))), portion: String(Number(s.slice(16))) }; // region (8), stand (8), portion (5)
    const m = /^(?:(RE|R|REM|\d+)\s*[\/-]\s*)?(\d+)\s*$/i.exec(s);
    if (m) return { parcel: String(Number(m[2])), portion: m[1] ? (/^R/i.test(m[1]) ? 'RE' : String(Number(m[1]))) : '0' };
    const d = /(\d+)/.exec(s);
    return d ? { parcel: String(Number(d[1])), portion: /[\/-]\s*[1-9]/.test(s.replace(d[1], '')) ? '?' : '0' } : null;
  }
  /** does a cadastral key name this erf; with a portion given, that portion of it (the remainder also matches the undivided erf) */
  function keyMatches(v, erf, portion) {
    const k = parcelKey(v);
    if (!k || k.parcel !== erf) return false;
    if (portion === null || portion === undefined) return k.portion === '0' || k.portion === 'RE';
    return portion === 'RE' ? (k.portion === 'RE' || k.portion === '0') : k.portion === portion;
  }
  const SUBURB_STOP = new Set(['erf', 'erven', 'portion', 'portions', 'remainder', 'farm', 'stand', 'plot', 'holding', 'street', 'road', 'avenue', 'drive', 'crescent', 'number', 'township', 'extension', 'bloemfontein', 'botshabelo', 'thaba', 'nchu', 'mangaung']);
  /**
   * Find an erf in a decoded polygon layer. Matches the whole erf (or the portion asked for); when the erf has only portions, those are
   * returned instead. Each match says whether the suburb words were found in its attributes (subHit) and whether it is exactly what was
   * asked (exact). Sorted: suburb hits first, then exact matches.
   */
  function findErf(layer, key, erfText, suburb) {
    const erf = erfNumber(erfText);
    if (!erf) return [];
    const ki = layer.fields.indexOf(key);
    if (ki < 0) return [];
    const portion = portionNumber(erfText);
    const sub = String(suburb || '').toLowerCase().split(/[\s,;()]+/).filter(w => w.length > 3 && !/^\d+$/.test(w) && !SUBURB_STOP.has(w));
    const texts = layer.fields.map((f, i) => i !== ki && !/sg.?code|^sap$|size|area|code$/i.test(f));
    let out = [];
    const all = [];
    for (const f of layer.feats) {
      const k = parcelKey(f.a[ki]);
      if (!k || k.parcel !== erf) continue;
      const exact = keyMatches(f.a[ki], erf, portion);
      const attrs = f.a.map((v, i) => texts[i] && v !== null ? String(v).toLowerCase() : '').join(' ');
      const hits = sub.filter(w => attrs.includes(w)).length;
      const m = { f, c: centroid(f.r), subHit: hits > 0, hits, exact, portion: k.portion };
      (exact ? out : all).push(m);
    }
    if (!out.length) out = all; // the erf is subdivided: offer its portions
    return out.sort((a, b) => (b.hits - a.hits) || ((b.exact ? 1 : 0) - (a.exact ? 1 : 0)) || (Number(a.portion) || 0) - (Number(b.portion) || 0));
  }

  const api = { pdfjs, openPdf, extractText, docxXmlToText, cleanMarkdown, passages, searchDocs, excerpt,
    parseShp, parseDbf, crsFromPrj, makeTransform, readShapefiles, encodeLayer, dictEncode, chunkLayer, decodeLayer,
    pointInRings, distToRings, centroid, featuresAt, guessKeyField, erfNumber, portionNumber, parcelKey, keyMatches, findErf, dotsNear, dotsInRings, dotCounts, readKml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Library = api;
})(typeof self !== 'undefined' ? self : this);

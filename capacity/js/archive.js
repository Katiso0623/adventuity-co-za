/*
 * archive.js - reads zipped model files (.wlz) and their SQLite model database in the browser (or Node).
 *  - unzips the .WLZ (zip archive, deflate) using DecompressionStream
 *  - reads the SQLite database inside (read-only, full table scans)
 * No external libraries.
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ ZIP
  async function inflateRaw(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  /** Returns [{name, data: Uint8Array}] for the files in a zip archive (all, or those accepted by filter(name)) */
  async function unzip(bytes, filter) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    // find end of central directory
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a zip archive (no central directory found)');
    let n = dv.getUint16(eocd + 10, true);
    let cdOff = dv.getUint32(eocd + 16, true);
    let cdSize = dv.getUint32(eocd + 12, true);
    // ZIP64?
    if (cdOff === 0xffffffff || n === 0xffff) {
      const loc = eocd - 20;
      if (dv.getUint32(loc, true) === 0x07064b50) {
        const z64 = Number(dv.getBigUint64(loc + 8, true));
        n = Number(dv.getBigUint64(z64 + 32, true));
        cdOff = Number(dv.getBigUint64(z64 + 48, true));
      }
    }
    const out = [];
    let p = cdOff;
    const dec = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Bad zip central directory');
      const method = dv.getUint16(p + 10, true);
      let csize = dv.getUint32(p + 20, true);
      let usize = dv.getUint32(p + 24, true);
      const fnLen = dv.getUint16(p + 28, true);
      const exLen = dv.getUint16(p + 30, true);
      const cmLen = dv.getUint16(p + 32, true);
      let lho = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + fnLen));
      // zip64 extra field
      let ex = p + 46 + fnLen;
      const exEnd = ex + exLen;
      while (ex + 4 <= exEnd) {
        const id = dv.getUint16(ex, true), sz = dv.getUint16(ex + 2, true);
        if (id === 0x0001) {
          let q = ex + 4;
          if (usize === 0xffffffff) { usize = Number(dv.getBigUint64(q, true)); q += 8; }
          if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(q, true)); q += 8; }
          if (lho === 0xffffffff) { lho = Number(dv.getBigUint64(q, true)); q += 8; }
        }
        ex += 4 + sz;
      }
      p += 46 + fnLen + exLen + cmLen;
      if (name.endsWith('/')) continue;
      if (filter && !filter(name)) continue;
      const lfnLen = dv.getUint16(lho + 26, true);
      const lexLen = dv.getUint16(lho + 28, true);
      const start = lho + 30 + lfnLen + lexLen;
      const comp = u8.subarray(start, start + csize);
      let data;
      if (method === 0) data = comp.slice();
      else if (method === 8) data = await inflateRaw(comp);
      else throw new Error('Unsupported zip compression method ' + method + ' for ' + name);
      out.push({ name, data });
    }
    return out;
  }

  // --------------------------------------------------------------- SQLite
  class SQLiteReader {
    constructor(bytes) {
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      this.u8 = u8;
      this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const magic = new TextDecoder().decode(u8.subarray(0, 15));
      if (magic !== 'SQLite format 3') throw new Error('Not an SQLite database');
      let ps = this.dv.getUint16(16, false);
      this.pageSize = ps === 1 ? 65536 : ps;
      this.reserved = u8[20];
      this.usable = this.pageSize - this.reserved;
      const enc = this.dv.getUint32(56, false);
      this.textDecoder = new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8');
      this.schema = this.readTable(1, ['type', 'name', 'tbl_name', 'rootpage', 'sql']);
      this.tables = {};
      for (const r of this.schema) {
        if (r.type === 'table') this.tables[r.name] = { root: r.rootpage, columns: SQLiteReader.parseColumns(r.sql) };
      }
    }
    static parseColumns(sql) {
      const a = sql.indexOf('('), b = sql.lastIndexOf(')');
      const body = sql.substring(a + 1, b);
      const parts = []; let depth = 0, cur = '';
      for (const ch of body) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
      }
      if (cur.trim()) parts.push(cur);
      const cols = [];
      for (let p of parts) {
        p = p.trim();
        if (/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b/i.test(p)) continue;
        let m = p.match(/^\[([^\]]+)\]/) || p.match(/^"([^"]+)"/) || p.match(/^`([^`]+)`/) || p.match(/^(\S+)/);
        const name = m[1];
        const ipk = /INTEGER\s+PRIMARY\s+KEY/i.test(p);
        cols.push({ name, ipk });
      }
      return cols;
    }
    pageOffset(pg) { return (pg - 1) * this.pageSize; }
    varint(pos) {
      let v = 0n, i = 0;
      const u8 = this.u8;
      for (; i < 8; i++) {
        const b = u8[pos + i];
        v = (v << 7n) | BigInt(b & 0x7f);
        if (!(b & 0x80)) return [v, i + 1];
      }
      v = (v << 8n) | BigInt(u8[pos + 8]);
      return [v, 9];
    }
    varintNum(pos) {
      // fast path for small varints
      const u8 = this.u8;
      let v = 0;
      for (let i = 0; i < 8; i++) {
        const b = u8[pos + i];
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return [v, i + 1];
      }
      const [big, n] = this.varint(pos);
      return [Number(BigInt.asIntN(64, big)), n];
    }
    /** read the full payload of a cell (handles overflow pages) */
    payload(cellPos, payloadLen, headerLen, pageType) {
      const U = this.usable;
      const X = pageType === 0x0d ? U - 35 : Math.floor((U - 12) * 64 / 255) - 23;
      const start = cellPos + headerLen;
      if (payloadLen <= X) return this.u8.subarray(start, start + payloadLen);
      const M = Math.floor((U - 12) * 32 / 255) - 23;
      const K = M + ((payloadLen - M) % (U - 4));
      const local = K <= X ? K : M;
      const out = new Uint8Array(payloadLen);
      out.set(this.u8.subarray(start, start + local), 0);
      let got = local;
      let ovfl = this.dv.getUint32(start + local, false);
      while (ovfl && got < payloadLen) {
        const off = this.pageOffset(ovfl);
        const next = this.dv.getUint32(off, false);
        const n = Math.min(U - 4, payloadLen - got);
        out.set(this.u8.subarray(off + 4, off + 4 + n), got);
        got += n;
        ovfl = next;
      }
      return out;
    }
    decodeRecord(rec) {
      const dv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength);
      let [hdrLen, n] = this.varintNumIn(rec, 0);
      let hp = n, dp = hdrLen;
      const vals = [];
      while (hp < hdrLen) {
        const [st, k] = this.varintNumIn(rec, hp);
        hp += k;
        let v = null;
        switch (st) {
          case 0: v = null; break;
          case 1: v = dv.getInt8(dp); dp += 1; break;
          case 2: v = dv.getInt16(dp, false); dp += 2; break;
          case 3: v = (dv.getInt8(dp) << 16) | (rec[dp + 1] << 8) | rec[dp + 2]; dp += 3; break;
          case 4: v = dv.getInt32(dp, false); dp += 4; break;
          case 5: v = dv.getInt16(dp, false) * 4294967296 + dv.getUint32(dp + 2, false); dp += 6; break;
          case 6: v = Number(dv.getBigInt64(dp, false)); dp += 8; break;
          case 7: v = dv.getFloat64(dp, false); dp += 8; break;
          case 8: v = 0; break;
          case 9: v = 1; break;
          default:
            if (st >= 12 && st % 2 === 0) { const len = (st - 12) / 2; v = rec.slice(dp, dp + len); dp += len; }
            else if (st >= 13) { const len = (st - 13) / 2; v = this.textDecoder.decode(rec.subarray(dp, dp + len)); dp += len; }
        }
        vals.push(v);
      }
      return vals;
    }
    varintNumIn(buf, pos) {
      let v = 0;
      for (let i = 0; i < 8; i++) {
        const b = buf[pos + i];
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return [v, i + 1];
      }
      v = v * 256 + buf[pos + 8];
      return [v, 9];
    }
    /** iterate all rows of a table b-tree rooted at page `root` */
    *scan(root) {
      const stack = [root];
      while (stack.length) {
        const pg = stack.pop();
        const base = this.pageOffset(pg);
        const hdr = pg === 1 ? base + 100 : base;
        const type = this.u8[hdr];
        const ncell = this.dv.getUint16(hdr + 3, false);
        if (type === 0x05) {
          const right = this.dv.getUint32(hdr + 8, false);
          const kids = [];
          for (let i = 0; i < ncell; i++) {
            const cp = base + this.dv.getUint16(hdr + 12 + 2 * i, false);
            kids.push(this.dv.getUint32(cp, false));
          }
          kids.push(right);
          for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
        } else if (type === 0x0d) {
          for (let i = 0; i < ncell; i++) {
            const cp = base + this.dv.getUint16(hdr + 8 + 2 * i, false);
            const [plen, a] = this.varintNum(cp);
            const [rowid, b] = this.varintNum(cp + a);
            const rec = this.payload(cp, plen, a + b, 0x0d);
            yield { rowid, values: this.decodeRecord(rec) };
          }
        } else {
          throw new Error('Unexpected b-tree page type ' + type + ' on page ' + pg);
        }
      }
    }
    readTable(root, columns) {
      const rows = [];
      for (const { rowid, values } of this.scan(root)) {
        const o = {};
        for (let i = 0; i < columns.length; i++) {
          const c = typeof columns[i] === 'string' ? { name: columns[i] } : columns[i];
          o[c.name] = c.ipk ? rowid : (i < values.length ? values[i] : null);
        }
        rows.push(o);
      }
      return rows;
    }
    table(name) {
      const t = this.tables[name];
      if (!t) return null;
      return this.readTable(t.root, t.columns);
    }
    hasTable(name) { return !!this.tables[name]; }
  }

  // GUIDs are stored as 16-byte blobs - convert to a hex key
  function guidKey(v) {
    if (v == null) return null;
    if (typeof v === 'string') return v.toUpperCase();
    let s = '';
    for (let i = 0; i < v.length; i++) s += (v[i] < 16 ? '0' : '') + v[i].toString(16);
    return s;
  }

  // WKB geometry decoding (points and polylines, optional Z/M)
  function wkbPoints(blob) {
    if (!blob || !blob.length) return null;
    const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    const le = blob[0] === 1;
    let t = dv.getUint32(1, le);
    let dims = 2;
    if (t & 0x80000000) dims++;
    if (t & 0x40000000) dims++;
    t = t & 0x0fffffff;
    const code = Math.floor(t / 1000);
    if (code === 1 || code === 2) dims += 1; else if (code === 3) dims += 2;
    const bt = t % 1000;
    let p = 5;
    if (bt === 1) return [[dv.getFloat64(p, le), dv.getFloat64(p + 8, le)]];
    if (bt === 2) {
      const n = dv.getUint32(p, le); p += 4;
      const pts = [];
      for (let i = 0; i < n; i++) { pts.push([dv.getFloat64(p, le), dv.getFloat64(p + 8, le)]); p += 8 * dims; }
      return pts;
    }
    return null;
  }

  const api = { unzip, SQLiteReader, guidKey, wkbPoints };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Archive = api;
})(typeof self !== 'undefined' ? self : this);

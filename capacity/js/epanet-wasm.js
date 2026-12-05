/*
 * epanet-wasm.js - thin JavaScript wrapper around the EPANET 2.3 engine
 * (OpenWaterAnalytics, MIT licence) compiled to WebAssembly.
 * Works in browsers and Node.js. Usage:
 *   const En = await EpanetEngine.create(wasmBytes);
 *   const p = En.project(); p.openInp(text); p.solveSteady(); ...
 */
(function (root) {
  'use strict';

  // EPANET enumerations used by the app
  const C = {
    // node properties
    ELEVATION: 0, BASEDEMAND: 1, PATTERN: 2, EMITTER: 3, INITQUAL: 4, SOURCEQUAL: 5,
    SOURCEPAT: 6, SOURCETYPE: 7, TANKLEVEL: 8, DEMAND: 9, HEAD: 10, PRESSURE: 11,
    QUALITY: 12, SOURCEMASS: 13, INITVOLUME: 14, MIXMODEL: 15, MIXZONEVOL: 16,
    TANKDIAM: 17, MINVOLUME: 18, VOLCURVE: 19, MINLEVEL: 20, MAXLEVEL: 21,
    MIXFRACTION: 22, TANK_KBULK: 23, TANKVOLUME: 24, MAXVOLUME: 25, CANOVERFLOW: 26,
    DEMANDDEFICIT: 27, NODE_INCONTROL: 28, EMITTERFLOW: 29, LEAKAGEFLOW: 30,
    DEMANDFLOW: 31, FULLDEMAND: 32,
    // link properties
    DIAMETER: 0, LENGTH: 1, ROUGHNESS: 2, MINORLOSS: 3, INITSTATUS: 4, INITSETTING: 5,
    KBULK: 6, KWALL: 7, FLOW: 8, VELOCITY: 9, HEADLOSS: 10, STATUS: 11, SETTING: 12,
    ENERGY: 13, LINKQUAL: 14, LINKPATTERN: 15, PUMP_STATE: 16, PUMP_EFFIC: 17,
    PUMP_POWER: 18, PUMP_HCURVE: 19, PUMP_ECURVE: 20, PUMP_ECOST: 21, PUMP_EPAT: 22,
    // counts
    NODECOUNT: 0, TANKCOUNT: 1, LINKCOUNT: 2, PATCOUNT: 3, CURVECOUNT: 4, CONTROLCOUNT: 5, RULECOUNT: 6,
    // node types
    JUNCTION: 0, RESERVOIR: 1, TANK: 2,
    // link types
    CVPIPE: 0, PIPE: 1, PUMP: 2, PRV: 3, PSV: 4, PBV: 5, FCV: 6, TCV: 7, GPV: 8, PCV: 9,
    // time parameters
    DURATION: 0, HYDSTEP: 1, QUALSTEP: 2, PATTERNSTEP: 3, PATTERNSTART: 4, REPORTSTEP: 5,
    REPORTSTART: 6, RULESTEP: 7, STATISTIC: 8, PERIODS: 9, STARTTIME: 10, HTIME: 11,
    QTIME: 12, HALTFLAG: 13, NEXTEVENT: 14, NEXTEVENTTANK: 15,
    // analysis options
    TRIALS: 0, ACCURACY: 1, TOLERANCE: 2, EMITEXPON: 3, DEMANDMULT: 4, HEADERROR: 5,
    FLOWCHANGE: 6, HEADLOSSFORM: 7, GLOBALEFFIC: 8, GLOBALPRICE: 9, GLOBALPATTERN: 10,
    DEMANDCHARGE: 11, SP_GRAVITY: 12, SP_VISCOS: 13, UNBALANCED: 14, CHECKFREQ: 15,
    MAXCHECK: 16, DAMPLIMIT: 17, SP_DIFFUS: 18, BULKORDER: 19, WALLORDER: 20,
    TANKORDER: 21, CONCENLIMIT: 22,
    // misc
    NOSAVE: 0, SAVE: 1, INITFLOW: 10,
    QUAL_NONE: 0, QUAL_CHEM: 1, QUAL_AGE: 2, QUAL_TRACE: 3,
    // object types
    NODE: 0, LINK: 1, TIMEPAT: 2, CURVE: 3,
    // status
    CLOSED: 0, OPEN: 1
  };

  const IMPORTS = () => ({
    env: {
      pow: Math.pow, log: Math.log, exp: Math.exp, log10: Math.log10,
      sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2,
      fmod: (a, b) => a % b,
      wl_abort: (code) => { throw new Error('EPANET engine aborted (' + code + ')'); }
    }
  });

  class EpanetEngine {
    static async create(wasmBytes) {
      const { instance } = await WebAssembly.instantiate(wasmBytes, IMPORTS());
      return EpanetEngine._init(instance.exports, 'wasm');
    }
    /** same engine compiled to plain JavaScript (binaryen wasm2js) for pages that cannot compile WebAssembly */
    static createFromAsm(factory) {
      return EpanetEngine._init(factory(IMPORTS()), 'js');
    }
    static _init(exports, kind) {
      const eng = new EpanetEngine();
      eng.ex = exports;
      eng.kind = kind;
      eng.C = C;
      eng.enc = new TextEncoder();
      eng.dec = new TextDecoder();
      eng.scratch = eng.ex.wl_malloc(1024);
      return eng;
    }
    get mem() { return this.ex.memory.buffer; }
    // allocate a NUL terminated string; caller frees
    cstr(s) {
      const b = this.enc.encode(String(s));
      const p = this.ex.wl_malloc(b.length + 1);
      const u8 = new Uint8Array(this.mem, p, b.length + 1);
      u8.set(b); u8[b.length] = 0;
      return p;
    }
    readCstr(p, max = 1024) {
      const u8 = new Uint8Array(this.mem, p, max);
      let n = 0; while (n < max && u8[n] !== 0) n++;
      return this.dec.decode(u8.subarray(0, n));
    }
    withStr(s, fn) { const p = this.cstr(s); try { return fn(p); } finally { this.ex.wl_free(p); } }
    writeFile(name, text) {
      const data = typeof text === 'string' ? this.enc.encode(text) : text;
      const p = this.ex.wl_malloc(data.length + 1);
      new Uint8Array(this.mem, p, data.length).set(data);
      const r = this.withStr(name, (np) => this.ex.wl_vfs_write(np, p, data.length));
      this.ex.wl_free(p);
      if (r !== 0) throw new Error('VFS write failed');
    }
    readFile(name) {
      return this.withStr(name, (np) => {
        const n = this.ex.wl_vfs_size(np);
        if (n < 0) return null;
        const p = this.ex.wl_vfs_data(np);
        return this.dec.decode(new Uint8Array(this.mem, p, n).slice());
      });
    }
    removeFile(name) { this.withStr(name, (np) => this.ex.wl_vfs_remove(np)); }
    project() { return new EpanetProject(this); }
    errorText(code) {
      const p = this.ex.wl_malloc(300);
      this.ex.EN_geterror(code, p, 255);
      const s = this.readCstr(p, 300);
      this.ex.wl_free(p);
      return s;
    }
  }

  let fileCounter = 0;

  class EpanetProject {
    constructor(eng) {
      this.e = eng; this.ex = eng.ex; this.C = C;
      const pp = this.ex.wl_malloc(8);
      this.check(this.ex.EN_createproject(pp));
      this.ph = new Int32Array(eng.mem, pp, 1)[0];
      this.ex.wl_free(pp);
      this.warnings = [];
    }
    check(code, what) {
      if (code > 100) throw new Error((what ? what + ': ' : '') + 'EPANET error ' + code + ' - ' + this.e.errorText(code));
      if (code > 0) this.warnings.push(code);
      return code;
    }
    openInp(text) {
      const name = 'net' + (++fileCounter) + '.inp';
      this.e.writeFile(name, text);
      const r = this.e.withStr(name, (n) => this.e.withStr('', (empty) => this.ex.EN_open(this.ph, n, empty, empty)));
      this.e.removeFile(name);
      this.check(r, 'Opening network');
      this.nNodes = this.count(C.NODECOUNT);
      this.nLinks = this.count(C.LINKCOUNT);
      this.buf = this.ex.wl_malloc(8 * Math.max(this.nNodes, this.nLinks, 16));
      return this;
    }
    count(type) {
      const p = this.e.scratch;
      this.check(this.ex.EN_getcount(this.ph, type, p));
      return new Int32Array(this.e.mem, p, 1)[0];
    }
    nodeIndex(id) {
      return this.e.withStr(id, (s) => {
        const r = this.ex.EN_getnodeindex(this.ph, s, this.e.scratch);
        return r ? 0 : new Int32Array(this.e.mem, this.e.scratch, 1)[0];
      });
    }
    linkIndex(id) {
      return this.e.withStr(id, (s) => {
        const r = this.ex.EN_getlinkindex(this.ph, s, this.e.scratch);
        return r ? 0 : new Int32Array(this.e.mem, this.e.scratch, 1)[0];
      });
    }
    nodeId(i) { this.ex.EN_getnodeid(this.ph, i, this.e.scratch); return this.e.readCstr(this.e.scratch, 64); }
    linkId(i) { this.ex.EN_getlinkid(this.ph, i, this.e.scratch); return this.e.readCstr(this.e.scratch, 64); }
    nodeType(i) { this.ex.EN_getnodetype(this.ph, i, this.e.scratch); return new Int32Array(this.e.mem, this.e.scratch, 1)[0]; }
    linkType(i) { this.ex.EN_getlinktype(this.ph, i, this.e.scratch); return new Int32Array(this.e.mem, this.e.scratch, 1)[0]; }
    linkNodes(i) {
      const p = this.e.scratch;
      this.ex.EN_getlinknodes(this.ph, i, p, p + 4);
      const a = new Int32Array(this.e.mem, p, 2);
      return [a[0], a[1]];
    }
    getNode(i, prop) {
      const r = this.ex.EN_getnodevalue(this.ph, i, prop, this.e.scratch);
      return r > 100 ? NaN : new Float64Array(this.e.mem, this.e.scratch, 1)[0];
    }
    getLink(i, prop) {
      const r = this.ex.EN_getlinkvalue(this.ph, i, prop, this.e.scratch);
      return r > 100 ? NaN : new Float64Array(this.e.mem, this.e.scratch, 1)[0];
    }
    setNode(i, prop, v) { return this.check(this.ex.EN_setnodevalue(this.ph, i, prop, v), 'setnodevalue'); }
    setLink(i, prop, v) { return this.check(this.ex.EN_setlinkvalue(this.ph, i, prop, v), 'setlinkvalue'); }
    setBaseDemand(i, v, cat = 1) { return this.check(this.ex.EN_setbasedemand(this.ph, i, cat, v), 'setbasedemand'); }
    getBaseDemand(i, cat = 1) {
      const r = this.ex.EN_getbasedemand(this.ph, i, cat, this.e.scratch);
      return r > 100 ? 0 : new Float64Array(this.e.mem, this.e.scratch, 1)[0];
    }
    allNodes(prop) {
      this.ex.wl_get_node_values(this.ph, prop, this.buf);
      return new Float64Array(this.e.mem, this.buf, this.nNodes).slice();
    }
    allLinks(prop) {
      this.ex.wl_get_link_values(this.ph, prop, this.buf);
      return new Float64Array(this.e.mem, this.buf, this.nLinks).slice();
    }
    getTime(p) {
      this.check(this.ex.EN_gettimeparam(this.ph, p, this.e.scratch));
      return new Int32Array(this.e.mem, this.e.scratch, 1)[0];
    }
    setTime(p, v) { return this.check(this.ex.EN_settimeparam(this.ph, p, Math.round(v)), 'settimeparam'); }
    getOption(o) { this.ex.EN_getoption(this.ph, o, this.e.scratch); return new Float64Array(this.e.mem, this.e.scratch, 1)[0]; }
    setOption(o, v) { return this.check(this.ex.EN_setoption(this.ph, o, v), 'setoption'); }
    setPatternValue(pat, period, v) { return this.check(this.ex.EN_setpatternvalue(this.ph, pat, period, v)); }
    patternIndex(id) {
      return this.e.withStr(id, (s) => {
        const r = this.ex.EN_getpatternindex(this.ph, s, this.e.scratch);
        return r ? 0 : new Int32Array(this.e.mem, this.e.scratch, 1)[0];
      });
    }
    /** create (or overwrite) a time pattern with the given factors; returns its index */
    setPattern(id, factors) {
      let idx = this.patternIndex(id);
      if (!idx) { this.e.withStr(id, (s) => this.check(this.ex.EN_addpattern(this.ph, s), 'addpattern')); idx = this.patternIndex(id); }
      const n = factors.length;
      const p = this.ex.wl_malloc(8 * n);
      new Float64Array(this.e.mem, p, n).set(factors);
      const r = this.ex.EN_setpattern(this.ph, idx, p, n);
      this.ex.wl_free(p);
      this.check(r, 'setpattern');
      return idx;
    }
    numDemands(i) { this.ex.EN_getnumdemands(this.ph, i, this.e.scratch); return new Int32Array(this.e.mem, this.e.scratch, 1)[0]; }
    /** add a demand category to node i; returns the new category index */
    addDemand(i, q, patternId, name = 'extra') {
      this.e.withStr(patternId || '', (pp) => this.e.withStr(name, (nn) => this.check(this.ex.EN_adddemand(this.ph, i, q, pp, nn), 'adddemand')));
      return this.numDemands(i);
    }
    deleteDemand(i, cat) { return this.check(this.ex.EN_deletedemand(this.ph, i, cat), 'deletedemand'); }
    // ---- hydraulics ------------------------------------------------------
    openH() { this.check(this.ex.EN_openH(this.ph), 'openH'); this.hOpen = true; }
    initH(flag = C.NOSAVE) { this.check(this.ex.EN_initH(this.ph, flag), 'initH'); }
    runH() {
      const r = this.ex.EN_runH(this.ph, this.e.scratch);
      this.check(r, 'runH');
      this.lastRunCode = r;
      return new Int32Array(this.e.mem, this.e.scratch, 1)[0];
    }
    nextH() {
      const r = this.ex.EN_nextH(this.ph, this.e.scratch);
      this.check(r, 'nextH');
      return new Int32Array(this.e.mem, this.e.scratch, 1)[0];
    }
    closeH() { if (this.hOpen) { this.ex.EN_closeH(this.ph); this.hOpen = false; } }
    openQ() { this.check(this.ex.EN_openQ(this.ph), 'openQ'); this.qOpen = true; }
    initQ(flag = C.NOSAVE) { this.check(this.ex.EN_initQ(this.ph, flag), 'initQ'); }
    runQ() { const r = this.ex.EN_runQ(this.ph, this.e.scratch); this.check(r, 'runQ'); return new Int32Array(this.e.mem, this.e.scratch, 1)[0]; }
    nextQ() { const r = this.ex.EN_nextQ(this.ph, this.e.scratch); this.check(r, 'nextQ'); return new Int32Array(this.e.mem, this.e.scratch, 1)[0]; }
    closeQ() { if (this.qOpen) { this.ex.EN_closeQ(this.ph); this.qOpen = false; } }
    setQualType(type, chem = '', units = '', traceNode = '') {
      return this.e.withStr(chem, (a) => this.e.withStr(units, (b) => this.e.withStr(traceNode, (c) =>
        this.check(this.ex.EN_setqualtype(this.ph, type, a, b, c), 'setqualtype'))));
    }
    /** Run an extended period simulation; cb(t, project) is called at every hydraulic time step. */
    runEPS(cb, opts = {}) {
      const quality = !!opts.quality;
      this.openH(); this.initH(C.NOSAVE);
      if (quality) { this.openQ(); this.initQ(C.NOSAVE); }
      let tstep = 0, steps = 0;
      try {
        do {
          const t = this.runH();
          if (quality) this.runQ();
          if (cb) cb(t, this);
          tstep = this.nextH();
          if (quality) this.nextQ();
          if (++steps > 100000) throw new Error('Too many time steps');
        } while (tstep > 0);
      } finally {
        if (quality) this.closeQ();
        this.closeH();
      }
      return steps;
    }
    /** Single-period (steady state) solution at time 0. */
    solveSteady(cb) {
      const dur = this.getTime(C.DURATION);
      this.setTime(C.DURATION, 0);
      this.openH(); this.initH(C.NOSAVE);
      try { const t = this.runH(); if (cb) cb(t, this); }
      finally { this.closeH(); this.setTime(C.DURATION, dur); }
    }
    saveInp() {
      const name = 'save' + (++fileCounter) + '.inp';
      this.e.withStr(name, (n) => this.check(this.ex.EN_saveinpfile(this.ph, n)));
      const t = this.e.readFile(name);
      this.e.removeFile(name);
      return t;
    }
    close() {
      this.closeQ(); this.closeH();
      if (this.buf) { this.ex.wl_free(this.buf); this.buf = 0; }
      this.ex.EN_deleteproject(this.ph);
      this.ph = 0;
    }
  }

  EpanetEngine.C = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = { EpanetEngine, C };
  else root.EpanetEngine = EpanetEngine;
})(typeof self !== 'undefined' ? self : this);

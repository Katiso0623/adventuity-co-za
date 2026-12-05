/*
 * stages.js - a staged model: the long-term model with the works and demand of later stages taken out.
 * A stage file lists what differs from the long-term model at that stage:
 *   remove: { pipes, tanks, pumps, valves }   planned works not yet in place
 *   pipes:  { id: [diameter, roughness, minorLoss, status, tsimStatus] }   existing pipes as they are today (re-zoning or
 *           upgrade not yet done)
 *   valves: { id: [setting, tsimSetting, status, tsimStatus] }, pumps: { id: [speed, initSpeed] },
 *   tanks:  { id: [bottom, minLevel, maxLevel, initLevel, area, minVol] }   reservoirs as they are today
 *   demand: { id: [AADD l/s, time-simulation demand l/s] }   the demand at that stage
 *   zone:   { id: zone name }   nodes still in today's zone
 *   add:    { nodes, pipes }   today's pipes (and junctions) the long-term model replaced, kept until the replacement is in place
 *   rules:  operating rules ('|'-separated lines), controls: time controls (null: the long-term model's)
 * Works in browsers (the hydraulic worker) and Node.js.
 */
(function (root) {
  'use strict';
  function applyStage(model, st) {
    if (!st) return null;
    const out = { key: st.key, label: st.label, year: st.year, removed: { pipes: 0, tanks: 0, pumps: 0, valves: 0 } };
    const rm = (arr, ids, k) => {
      if (!ids || !ids.length) return arr;
      const s = new Set(ids);
      const kept = arr.filter(x => !s.has(x.id));
      out.removed[k] = arr.length - kept.length;
      return kept;
    };
    const r = st.remove || {};
    model.pipes = rm(model.pipes, r.pipes, 'pipes');
    model.tanks = rm(model.tanks, r.tanks, 'tanks');
    model.pumps = rm(model.pumps, r.pumps, 'pumps');
    model.valves = rm(model.valves, r.valves, 'valves');
    // today's pipes (and the junctions between them) that the long-term model replaced, where this stage still has them
    const known = new Set(model.nodes.map(n => n.id));
    for (const n of (st.add && st.add.nodes) || []) if (!known.has(n.id)) { model.nodes.push(Object.assign({ demand: 0, tsimDemand: 0, tsimPct: 100, emitter: 0, zone: '', futureZone: '', exists: 1, comment: '', wad: {} }, n)); known.add(n.id); }
    for (const p of (st.add && st.add.pipes) || []) model.pipes.push(Object.assign({ cv: false, verts: [], wad: {}, exists: 1, mpItem: '', mpDescr: '', mpComment: '', mpCost: '' }, p));
    out.added = ((st.add && st.add.pipes) || []).length;
    out.addedNodes = ((st.add && st.add.nodes) || []).length;
    // links to a reservoir that is not built yet are not built either; any link left without both of its ends goes too
    const ends = new Set([...model.nodes.map(n => n.id), ...model.tanks.map(t => t.id)]);
    const whole = (l) => ends.has(l.from) && ends.has(l.to);
    const n0 = model.pipes.length + model.pumps.length + model.valves.length;
    model.pipes = model.pipes.filter(whole); model.pumps = model.pumps.filter(whole); model.valves = model.valves.filter(whole);
    out.removed.dangling = n0 - (model.pipes.length + model.pumps.length + model.valves.length);
    for (const p of model.pipes) {
      const v = st.pipes && st.pipes[p.id];
      if (!v) continue;
      p.diameter = v[0]; p.roughness = v[1]; p.minorLoss = v[2]; p.status = v[3]; p.tsimStatus = v[4];
    }
    for (const x of model.valves) {
      const v = st.valves && st.valves[x.id];
      if (!v) continue;
      x.setting = v[0]; x.tsimSetting = v[1]; x.status = v[2]; x.tsimStatus = v[3];
    }
    for (const x of model.pumps) {
      const v = st.pumps && st.pumps[x.id];
      if (!v) continue;
      x.speed = v[0]; x.initSpeed = v[1];
    }
    for (const t of model.tanks) {
      const v = st.tanks && st.tanks[t.id];
      if (!v) continue;
      t.bottom = v[0]; t.minLevel = v[1]; t.maxLevel = v[2]; t.initLevel = v[3]; t.area = v[4]; t.minVol = v[5];
      t.geomMl = t.area > 0 ? t.area * Math.max(0, t.maxLevel - t.minLevel) / 1000 : null;
    }
    const zoneOf = new Map();
    for (const n of model.nodes) {
      const d = st.demand && st.demand[n.id];
      if (d) { n.demand = d[0]; n.tsimDemand = d[1]; n.tsimPct = 100; }
      const z = st.zone && st.zone[n.id];
      if (z !== undefined && z !== null) { n.futureZone = z; zoneOf.set(n.id, z); }
    }
    // pipes follow the zone of their nodes
    if (zoneOf.size) for (const p of model.pipes) { const z = zoneOf.get(p.from) || zoneOf.get(p.to); if (z) p.futureZone = z; }
    // operating rules and time controls of the stage (today's where a zone keeps today's supply); any that refer to a
    // removed link or reservoir are left out when the model is converted
    if (typeof st.rules === 'string') model.rulesText = st.rules;
    if (Array.isArray(st.controls)) model.linkControls = st.controls;
    model.stage = out;
    model.scenario = st.label || model.scenario;
    model.jobName = `${model.jobName || 'Model'} (${String(st.label || st.key || 'stage').toLowerCase()}, derived)`;
    return out;
  }
  const api = { applyStage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Stages = api;
})(typeof self !== 'undefined' ? self : this);

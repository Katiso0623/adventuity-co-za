/*
 * host.js - runs the workbench as a website (www.adventuity.co.za/capacity) instead of a claude.ai page.
 * It signs people in (each person has their own account, added by an administrator), and gives the
 * application the same services it uses on claude.ai, backed by a private store:
 *   db         documents (requests, models, layers, settings ...) in table caw_docs, with live updates
 *   assets     files (models, drawings, PDFs) in the private bucket 'caw', cached in this browser by id
 *   user       who is signed in and what they may change (administrator, engineer, official)
 *   downloads  saving a generated file
 * Files are fetched by the application as '/_blob/<id>'; those requests are answered from the private store.
 * Needs supabase-js (UMD) loaded before it.
 */
(function () {
  'use strict';
  const CFG = { url: 'https://sxbpjowkcpysoxurfqzo.supabase.co', key: 'sb_publishable_K6kU-7Ghj5kPH-6cKP3BJg_8Htk1mmp', bucket: 'caw', cache: 'caw-files-v1' };
  const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'caw-auth' } });
  const ROLE_LABEL = { admin: 'Administrator', engineer: 'Engineer', official: 'Municipal official' };
  let me = null;               // { id, email, name, organisation, role }
  let readyResolve; const ready = new Promise((r) => { readyResolve = r; });

  // ------------------------------------------------------------------ small DOM helper
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }
  const errText = (e) => {
    const m = String((e && (e.message || e.error_description || e.msg)) || e || '');
    if (/invalid login credentials/i.test(m)) return 'The e-mail address or password is not right.';
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
    if (/failed to fetch|network/i.test(m)) return 'The workbench cannot be reached. Check the internet connection and try again.';
    if (/row-level security|42501|permission denied/i.test(m)) return 'Your account cannot change this. Ask an engineer or the administrator.';
    return m || 'Something went wrong. Try again.';
  };

  // ------------------------------------------------------------------ sign-in screens
  const STYLE = `
  .cawgate{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:24px 16px;background:var(--paper,#edf1f2);overflow:auto;font-family:var(--f,"Barlow",system-ui,sans-serif);color:var(--ink,#14232b)}
  .cawgate .card{width:min(420px,100%);background:var(--surface,#fff);border:1px solid var(--rule,#d4dde2);border-radius:12px;box-shadow:0 1px 2px rgba(20,35,43,.05),0 18px 44px rgba(20,35,43,.10);padding:26px 26px 20px;display:grid;gap:14px}
  .cawgate .brand{display:flex;gap:12px;align-items:center}
  .cawgate .brand svg{width:40px;height:40px;flex:none}
  .cawgate h1{margin:0;font-size:21px;font-weight:600;line-height:1.15}
  .cawgate .sub{margin:2px 0 0;color:var(--ink-2,#546570);font-size:14px}
  .cawgate form{display:grid;gap:10px}
  .cawgate label{display:grid;gap:4px;font-size:13.5px;font-weight:500;color:var(--ink-2,#546570)}
  .cawgate input{font:inherit;font-size:16px;color:var(--ink,#14232b);background:var(--surface-2,#f5f7f8);border:1px solid var(--rule,#d4dde2);border-radius:8px;padding:10px 12px;width:100%;box-sizing:border-box}
  .cawgate input:focus-visible,.cawgate button:focus-visible{outline:2px solid var(--focus,#2a8fb3);outline-offset:2px}
  .cawgate button.go{margin-top:6px;font:inherit;font-size:16px;font-weight:600;background:var(--btn,#14232b);color:var(--btn-ink,#fff);border:0;border-radius:8px;padding:11px 14px;cursor:pointer}
  .cawgate button.go[disabled]{opacity:.6;cursor:progress}
  .cawgate button.link{font:inherit;font-size:14px;background:none;border:0;padding:0;color:var(--accent,#0c6a85);cursor:pointer;text-decoration:underline;text-underline-offset:3px;justify-self:start}
  .cawgate .msg{min-height:1.2em;font-size:14px}
  .cawgate .msg.err{color:var(--bad,#b42318)}
  .cawgate .fine{font-size:13px;color:var(--ink-3,#8796a0);border-top:1px solid var(--rule-2,#e6ecef);padding-top:12px;margin:0}
  .cawacct{position:relative;margin-left:8px}
  .cawacct>button{display:flex;align-items:center;gap:8px;font:inherit;font-size:14px;color:var(--ink,#14232b);background:var(--surface,#fff);border:1px solid var(--rule,#d4dde2);border-radius:999px;padding:3px 10px 3px 3px;cursor:pointer;max-width:230px}
  .cawacct>button .av{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;background:var(--ink,#14232b);color:var(--surface,#fff);font-size:12.5px;font-weight:600;flex:none}
  .cawacct>button .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .cawacct .menu{position:absolute;right:0;top:calc(100% + 6px);z-index:60;width:260px;background:var(--surface,#fff);border:1px solid var(--rule,#d4dde2);border-radius:10px;box-shadow:0 10px 28px rgba(20,35,43,.16);padding:12px;display:grid;gap:8px}
  .cawacct .menu .who{font-size:14px;line-height:1.35}
  .cawacct .menu .who small{display:block;color:var(--ink-2,#546570);font-size:12.5px;overflow-wrap:anywhere}
  .cawacct .menu .role{display:inline-block;margin-top:4px;font-size:12px;font-weight:600;color:var(--accent,#0c6a85);background:var(--accent-soft,#dcebf0);border-radius:999px;padding:1px 8px}
  .cawacct .menu button{font:inherit;font-size:14px;text-align:left;background:none;border:0;border-top:1px solid var(--rule-2,#e6ecef);padding:8px 2px 2px;color:var(--ink,#14232b);cursor:pointer}
  @media (max-width:760px){.cawacct>button .nm{display:none}.cawacct>button{padding:3px}}
  `;
  function addStyle() { if (!document.getElementById('cawHostStyle')) document.head.append(el('style', { id: 'cawHostStyle' }, STYLE)); }
  const MARK = () => {
    const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 30 30'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<rect x="1" y="1" width="28" height="28" rx="7" fill="var(--ink,#14232b)"/><path d="M6.5 11.5h10v7.5h-10z" fill="none" stroke="var(--surface,#fff)" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.3 14.8q1.2-1 2.4 0t2.4 0 2.4 0" fill="none" stroke="var(--surface,#fff)" stroke-width="1.3" stroke-linecap="round"/><path d="M16.5 16h4.5v6h3" fill="none" stroke="var(--mark-pipe,#f2c200)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="22" r="1.9" fill="var(--surface,#fff)"/>';
    return s;
  };
  let gate = null;
  function gateCard(...body) {
    addStyle();
    if (!gate) { gate = el('div', { class: 'cawgate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cawGateTitle' }); document.body.append(gate); }
    gate.replaceChildren(el('div', { class: 'card' },
      el('div', { class: 'brand' }, MARK(), el('div', {}, el('h1', { id: 'cawGateTitle' }, 'Capacity Analysis Workbench'), el('p', { class: 'sub' }, 'Water and sewer capacity analysis for development applications'))),
      ...body));
    const f = gate.querySelector('input'); if (f) setTimeout(() => f.focus(), 30);
  }
  function closeGate() { if (gate) { gate.remove(); gate = null; } }

  function showSignIn(note) {
    const msg = el('div', { class: 'msg' + (note && note.err ? ' err' : ''), role: 'status', 'aria-live': 'polite' }, note ? note.text : '');
    const email = el('input', { type: 'email', name: 'email', autocomplete: 'username', required: true, inputmode: 'email' });
    const pw = el('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
    const go = el('button', { class: 'go', type: 'submit' }, 'Sign in');
    const form = el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      go.disabled = true; msg.className = 'msg'; msg.textContent = 'Signing in…';
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
      if (error) { go.disabled = false; msg.className = 'msg err'; msg.textContent = errText(error); return; }
      afterSignIn();
    } }, el('label', {}, 'E-mail address', email), el('label', {}, 'Password', pw), go);
    gateCard(form, msg,
      el('button', { class: 'link', type: 'button', onclick: () => { msg.className = 'msg'; msg.textContent = 'Ask the workbench administrator to reset your password. You will get a temporary password and choose your own when you sign in.'; } }, 'Forgot your password?'),
      el('p', { class: 'fine' }, 'For municipal officials and engineers with a workbench account. Accounts are added by the workbench administrator.'));
  }
  function showSetPassword(first) {
    const msg = el('div', { class: 'msg', role: 'status', 'aria-live': 'polite' });
    const p1 = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '10' });
    const p2 = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: '10' });
    const go = el('button', { class: 'go', type: 'submit' }, 'Save password');
    const form = el('form', { onsubmit: async (ev) => {
      ev.preventDefault();
      msg.className = 'msg err';
      if (p1.value.length < 10) { msg.textContent = 'Use at least 10 characters.'; return; }
      if (p1.value !== p2.value) { msg.textContent = 'The two passwords are not the same.'; return; }
      go.disabled = true; msg.className = 'msg'; msg.textContent = 'Saving…';
      const { error } = await sb.auth.updateUser({ password: p1.value });
      if (error) { go.disabled = false; msg.className = 'msg err'; msg.textContent = /same|different/i.test(error.message) ? 'Choose a password different from the temporary one.' : errText(error); return; }
      await sb.rpc('caw_password_set');
      if (first) afterSignIn(); else { closeGate(); toastHost('Password changed'); }
    } }, el('label', {}, 'New password', p1), el('label', {}, 'New password again', p2), go);
    gateCard(el('p', { class: 'sub' }, first ? 'Welcome. Choose your own password to replace the temporary one. Use at least 10 characters.' : 'Choose a new password of at least 10 characters.'), form, msg,
      first ? null : el('button', { class: 'link', type: 'button', onclick: closeGate }, 'Cancel'));
  }
  function showNoAccess() {
    gateCard(el('p', {}, 'This account does not have access to the workbench, or its access has been switched off.'),
      el('p', { class: 'sub' }, 'Ask the workbench administrator to add you.'),
      el('button', { class: 'go', type: 'button', onclick: async () => { await sb.auth.signOut(); showSignIn(); } }, 'Sign in with another account'));
  }
  async function afterSignIn() {
    const { data, error } = await sb.rpc('caw_me');
    if (error) { showSignIn({ err: true, text: errText(error) }); return; }
    if (!data || !data.active) { showNoAccess(); return; }
    if (data.mustChange) { showSetPassword(true); return; }
    me = { id: data.id, email: data.email, name: data.name || data.email, organisation: data.organisation || '', role: data.role };
    await loadReference();
    closeGate();
    readyResolve(me);
  }
  /** the masterplan reference data (treatment works catchments and capacities) is published encrypted; its key comes with the sign-in */
  async function loadReference() {
    if (!window.CAW_REF || window.Catchments) return;
    try {
      const { data: k, error } = await sb.from('caw_keys').select('value').eq('name', 'reference').maybeSingle();
      if (error || !k) throw error || new Error('no key');
      const hex = k.value.match(/../g).map(x => parseInt(x, 16));
      const key = await crypto.subtle.importKey('raw', new Uint8Array(hex), 'AES-GCM', false, ['decrypt']);
      const buf = new Uint8Array(await (await realFetch(window.CAW_REF)).arrayBuffer());
      const gz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
      const text = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      window.Catchments = JSON.parse(text);
    } catch (e) {
      console.warn('The masterplan reference data could not be opened', e);
    }
  }
  function toastHost(text) { const t = document.getElementById('toast'); if (!t) return; t.textContent = text; t.hidden = false; clearTimeout(toastHost.t); toastHost.t = setTimeout(() => { t.hidden = true; }, 3500); }

  // ------------------------------------------------------------------ account button in the header
  function accountButton() {
    const top = document.querySelector('header.top'); if (!top || document.getElementById('cawAcct')) return;
    addStyle();
    const initials = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(s => s[0].toUpperCase()).join('') || '?';
    const menu = el('div', { class: 'menu', hidden: true, role: 'menu' },
      el('div', { class: 'who' }, me.name, el('small', {}, me.email + (me.organisation ? ' · ' + me.organisation : '')), el('span', { class: 'role' }, ROLE_LABEL[me.role] || me.role)),
      me.role === 'admin' ? el('button', { type: 'button', role: 'menuitem', onclick: () => { menu.hidden = true; if (window.CAW_API) window.CAW_API.show('users'); } }, 'Users') : null,
      el('button', { type: 'button', role: 'menuitem', onclick: () => { menu.hidden = true; showSetPassword(false); } }, 'Change password'),
      el('button', { type: 'button', role: 'menuitem', onclick: () => signOut() }, 'Sign out'));
    const btn = el('button', { type: 'button', 'aria-haspopup': 'menu', 'aria-label': 'Account: ' + me.name, onclick: (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; } }, el('span', { class: 'av' }, initials), el('span', { class: 'nm' }, me.name));
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') menu.hidden = true; });
    top.append(el('div', { class: 'cawacct', id: 'cawAcct' }, btn, menu));
  }
  async function signOut() {
    try { await caches.delete(CFG.cache); } catch (e) { /* no cache */ }
    await sb.auth.signOut();
    location.reload();
  }

  // ------------------------------------------------------------------ files
  const inflight = new Map();
  const gunzip = async (blob, type) => new Blob([await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()], { type });
  const gzip = async (blob) => new Blob([await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()], { type: 'application/gzip' });
  const cacheKey = (id) => new URL('_files/' + id, location.href).href;
  async function storedBlob(id) {
    // files never change once stored (a new version gets a new id), so this browser keeps them
    let cache = null;
    try { cache = await caches.open(CFG.cache); const hit = await cache.match(cacheKey(id)); if (hit) return await hit.blob(); } catch (e) { cache = null; }
    const { data, error } = await sb.storage.from(CFG.bucket).download(id);
    if (error || !data) { const err = new Error('File ' + id + ' is not available'); err.status = 404; throw err; }
    if (cache) try { await cache.put(cacheKey(id), new Response(data, { headers: { 'Content-Type': data.type || 'application/octet-stream' } })); } catch (e) { /* storage full: fine */ }
    return data;
  }
  function fileBlob(id) {
    if (!inflight.has(id)) {
      const p = (async () => {
        await ready;
        const b = await storedBlob(id);
        return b.type === 'application/gzip' || b.type === 'application/x-gzip' ? gunzip(b, 'application/octet-stream') : b;
      })();
      inflight.set(id, p);
      p.then(() => setTimeout(() => inflight.delete(id), 60000), () => inflight.delete(id));
    }
    return inflight.get(id);
  }
  const BLOB_RE = /(?:^|\/)_blob\/([0-9a-f]{32})(?:[?#].*)?$/;
  const realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const u = typeof input === 'string' ? input : (input && input.url) || '';
    const m = BLOB_RE.exec(u);
    if (!m) return realFetch(input, init);
    return fileBlob(m[1]).then((b) => new Response(b, { status: 200, headers: { 'Content-Type': b.type || 'application/octet-stream' } }),
      (e) => new Response('Not found', { status: e.status || 404 }));
  };
  // pictures and links to stored files
  const objUrls = new Map();
  async function objectUrl(id) { if (!objUrls.has(id)) objUrls.set(id, fileBlob(id).then(b => URL.createObjectURL(b))); return objUrls.get(id); }
  function resolveImages(root) {
    const imgs = root.querySelectorAll ? root.querySelectorAll('img[src*="_blob/"]') : [];
    for (const img of (root.tagName === 'IMG' && /_blob\//.test(root.getAttribute('src') || '') ? [root] : imgs)) {
      const m = BLOB_RE.exec(img.getAttribute('src') || ''); if (!m) continue;
      img.removeAttribute('src'); img.dataset.cawFile = m[1];
      objectUrl(m[1]).then((u) => { img.src = u; }, () => { img.alt = img.alt || 'Picture not available'; });
    }
  }
  new MutationObserver((list) => { for (const r of list) for (const n of r.addedNodes) if (n.nodeType === 1) resolveImages(n); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href*="_blob/"]'); if (!a) return;
    const m = BLOB_RE.exec(a.getAttribute('href') || ''); if (!m) return;
    e.preventDefault();
    const w = window.open('', '_blank');
    objectUrl(m[1]).then((u) => { if (w) w.location.href = u; else location.href = u; }, () => { if (w) w.close(); toastHost('The file is not available'); });
  }, true);

  const assets = {
    async upload(blob, opts) {
      const type = (opts && opts.type) || blob.type || 'application/octet-stream';
      const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      const body = /json|text|xml|csv/.test(type) && window.CompressionStream ? await gzip(blob) : blob;
      const { error } = await sb.storage.from(CFG.bucket).upload(id, body, { contentType: body.type || type, upsert: false, cacheControl: '31536000' });
      if (error) { const e = new Error(errText(error)); e.code = 'upload_failed'; throw e; }
      return { id, url: '_blob/' + id, sizeBytes: blob.size, contentType: type };
    },
    async list() { return { assets: [], usage: null }; },
    async delete() { const e = new Error('Not available'); e.code = 'not_supported'; throw e; }
  };

  // ------------------------------------------------------------------ documents
  const cols = new Map();          // collection -> Map(id -> data)
  const loaded = new Map();        // collection -> Promise
  const listeners = new Map();     // collection -> Set(fn)
  const docListeners = new Map();  // 'col/id' -> Set(fn)
  let lastStamp = null, channel = null, poll = 0;
  const colMap = (c) => { if (!cols.has(c)) cols.set(c, new Map()); return cols.get(c); };
  const snapOf = (c) => { const m = colMap(c); const docs = [...m].map(([id, d]) => ({ id, exists: true, data: () => d })); return { docs, size: docs.length, empty: !docs.length }; };
  const docSnap = (c, id) => { const d = colMap(c).get(id); return { id, exists: d !== undefined, data: () => d }; };
  function notify(c, id) {
    for (const fn of listeners.get(c) || []) try { fn(snapOf(c)); } catch (e) { console.error(e); }
    if (id !== undefined) for (const fn of docListeners.get(c + '/' + id) || []) try { fn(docSnap(c, id)); } catch (e) { console.error(e); }
  }
  const stamp = (t) => { if (t && (!lastStamp || t > lastStamp)) lastStamp = t; };
  async function loadCollection(c) {
    if (!loaded.has(c)) loaded.set(c, (async () => {
      await ready;
      const m = colMap(c);
      for (let from = 0; ; from += 500) {
        const { data, error } = await sb.from('caw_docs').select('id,data,updated_at').eq('collection', c).order('id').range(from, from + 499);
        if (error) throw error;
        for (const r of data) { m.set(r.id, r.data); stamp(r.updated_at); }
        if (data.length < 500) break;
      }
      watch();
    })());
    return loaded.get(c);
  }
  async function refetch(c, id) {
    const { data, error } = await sb.from('caw_docs').select('data,updated_at').eq('collection', c).eq('id', id).maybeSingle();
    if (error) return;
    if (data) { colMap(c).set(id, data.data); stamp(data.updated_at); } else colMap(c).delete(id);
    notify(c, id);
  }
  function watch() {
    if (!channel) {
      channel = sb.channel('caw-docs').on('postgres_changes', { event: '*', schema: 'public', table: 'caw_docs' }, (p) => {
        const r = (p.new && p.new.collection) ? p.new : p.old;
        if (r && r.collection && loaded.has(r.collection)) refetch(r.collection, r.id);
      }).subscribe();
    }
    // a light check every minute, in case a live update was missed (the connection dropped, the laptop slept)
    if (!poll) poll = setInterval(async () => {
      if (document.hidden || !lastStamp) return;
      const { data } = await sb.from('caw_docs').select('collection,id,updated_at').gt('updated_at', lastStamp).limit(200);
      for (const r of data || []) if (loaded.has(r.collection)) refetch(r.collection, r.id);
    }, 60000);
  }
  async function writeDoc(c, id, data) {
    const now = new Date().toISOString();
    const clean = JSON.parse(JSON.stringify(data));
    const { error } = await sb.from('caw_docs').upsert({ collection: c, id, data: clean, updated_at: now, updated_by: me && me.id }, { onConflict: 'collection,id' });
    if (error) { const e = new Error(errText(error)); e.code = error.code === '42501' ? 'permission_denied' : (error.code || 'write_failed'); throw e; }
    colMap(c).set(id, clean); stamp(now);
    notify(c, id);
  }
  function docRef(c, id) {
    return {
      id,
      async get() { await loadCollection(c); return docSnap(c, id); },
      async set(data) { await loadCollection(c); return writeDoc(c, id, data); },
      async update(patch) {
        await loadCollection(c);
        const cur = colMap(c).get(id);
        if (cur === undefined) { const e = new Error('The document no longer exists'); e.code = 'not_found'; throw e; }
        const next = Object.assign({}, cur);
        for (const [k, v] of Object.entries(patch || {})) { if (v && typeof v === 'object' && v.__delete__ === true) delete next[k]; else next[k] = v; }
        return writeDoc(c, id, next);
      },
      async delete() {
        const { error } = await sb.from('caw_docs').delete().eq('collection', c).eq('id', id);
        if (error) throw new Error(errText(error));
        colMap(c).delete(id); notify(c, id);
      },
      onSnapshot(fn, onErr) {
        const k = c + '/' + id;
        if (!docListeners.has(k)) docListeners.set(k, new Set());
        docListeners.get(k).add(fn);
        loadCollection(c).then(() => fn(docSnap(c, id)), (e) => { if (onErr) onErr(Object.assign(new Error(errText(e)), { code: e.code || 'unavailable' })); });
        return () => docListeners.get(k).delete(fn);
      }
    };
  }
  const db = {
    collection(c) {
      return {
        doc: (id) => docRef(c, id),
        async get() { await loadCollection(c); return snapOf(c); },
        onSnapshot(fn, onErr) {
          if (!listeners.has(c)) listeners.set(c, new Set());
          listeners.get(c).add(fn);
          loadCollection(c).then(() => fn(snapOf(c)), (e) => { if (onErr) onErr(Object.assign(new Error(errText(e)), { code: e.code || 'unavailable' })); });
          return () => listeners.get(c).delete(fn);
        }
      };
    },
    doc(path) { const [c, id] = String(path).split('/'); return docRef(c, id); }
  };

  // ------------------------------------------------------------------ the services the application asks for
  const user = {
    async me() { await ready; return { id: me.id, canEdit: me.role !== 'official', isOwner: me.role === 'admin' }; },
    async id() { await ready; return me.id; },
    async can() { return true; },
    isOwner: () => !!me && me.role === 'admin',
    canEdit: () => !!me && me.role !== 'official'
  };
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const u = URL.createObjectURL(blob);
      const a = el('a', { href: u, download: filename || 'download' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000);
      return { status: 'saved' };
    }
  };
  const caps = { db, user, assets, downloads };
  window.claude = { use: async (name) => { await ready; return caps[name] || null; } };

  // ------------------------------------------------------------------ for the Users page
  async function adminCall(action, payload) {
    const { data: s } = await sb.auth.getSession();
    const r = await realFetch(CFG.url + '/functions/v1/caw-admin', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.key, Authorization: 'Bearer ' + (s.session ? s.session.access_token : '') }, body: JSON.stringify(Object.assign({ action }, payload)) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || 'The change could not be saved');
    return j;
  }
  window.CAW_HOST = {
    ready,
    get me() { return me; },
    roleLabel: (r) => ROLE_LABEL[r] || r,
    isAdmin: () => !!me && me.role === 'admin',
    siteUrl: () => location.origin + location.pathname,
    async listUsers() {
      const { data, error } = await sb.from('caw_users').select('user_id,email,full_name,organisation,role,active,must_change_password,created_at,last_seen').order('full_name');
      if (error) throw new Error(errText(error));
      return data;
    },
    addUser: (p) => adminCall('add', p),
    resetUser: (id) => adminCall('reset', { user_id: id }),
    updateUser: (id, patch) => adminCall('update', Object.assign({ user_id: id }, patch)),
    changePassword: () => showSetPassword(false),
    signOut
  };

  // ------------------------------------------------------------------ start
  ready.then(() => { const go = () => accountButton(); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go(); });
  async function begin() {
    const { data } = await sb.auth.getSession();
    if (data && data.session) afterSignIn(); else showSignIn();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin); else begin();
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && me) location.reload(); });
})();

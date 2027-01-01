// Verborgen dingen (Settings > Appearance > Hidden Items).
// Shows content that the Leet client hides, only in your own client:
//  - profile frames 21-25: they exist on the CDN but the server's GET_CUSTOMIZE_DATA (IN 430)
//    list stops at 20; the incoming packet gets the missing ids appended (price 0, not bought).
//    Do not press "Koop" on them: that sends a real buy packet.
//  - name icons whose number the server list skips (127): appended the same way.
//  - clothing sets and palette colours with selectable=false in FigureData: the isSelectable
//    getters of the set class and the colour class are patched, the original value stays in
//    _isSelectable so the avatar editor can mark those items red.
//  - shop pages the server leaves out of the catalog index (IN 1032) but still serves on
//    GetCatalogPage: found by a scan at every login, added as a red "Verborgen" tab.
//  - every login the scan compares frames / clothes / colours / pages with what was seen
//    before (localStorage __ghk_verborgen_seen) and shows a red bubble for new ones.
// Toggling applies live: the customize list and the avatar-editor categories are rebuilt.
(function () {
  if (window.__ghk_uit && window.__ghk_uit('verborgen')) return; // hidden in the menu = off
  if (window.__ghk_verborgen) return;
  const KEY = '__ghk_verborgen_settings';
  let on = true;
  try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); if (s.on === false) on = false; } catch (_) {}

  const SEEN_KEY = '__ghk_verborgen_seen';
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null'); } catch (_) {}
  if (!seen || typeof seen !== 'object') seen = { first: true, frames: [21, 22, 23, 24, 25], sets: [], colors: [], pages: {}, deepCursor: 1 };
  function saveSeen() { try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch (_) {} }
  // pages known from other browsers (verborgen_start.js): merged once per list version
  const START = window.__ghk_verborgen_start;
  if (START && seen.startV !== START.v) {
    seen.pages = seen.pages || {};
    for (const id in START.pages) if (!seen.pages[id]) seen.pages[id] = Object.assign({ at: Date.now() }, START.pages[id]);
    seen.startV = START.v; saveSeen();
  }
  const FRAME_NAMES = { 21: 'Goud', 22: 'Spookjes', 23: 'Zonnebloem', 24: 'Zeus', 25: 'Sterren' };
  const extraFrames = () => (seen.frames || []).map(id => [id, (FRAME_NAMES[id] || 'Frame ' + id) + ' (verborgen)']);
  const extraIds = () => seen.frames || [];
  let serverFrameIds = null;

  // ---------- React helpers ----------
  function fiberOf(el) { const k = Object.keys(el).find(k => k.indexOf('__reactFiber') === 0); return k ? el[k] : null; }
  function findFiber(marker) {
    const rootEl = document.getElementById('root') || document.body.firstElementChild;
    if (!rootEl) return null;
    const rk = Object.keys(rootEl).find(k => k.indexOf('__reactContainer') === 0);
    if (!rk) return null;
    const start = rootEl[rk]; const stack = [start.stateNode && start.stateNode.current || start];
    while (stack.length) {
      const f = stack.pop();
      if (typeof f.type === 'function' && String(f.type).indexOf(marker) >= 0) return f;
      if (f.sibling) stack.push(f.sibling); if (f.child) stack.push(f.child);
    }
    return null;
  }

  // ---------- customize window: frames / trails / auras ----------
  // Since 2026-12-22 every tab has its own list (no type string any more):
  //   request OUT 437/439/441/443 -> IN 430 frames / 431 banners / 432 trails / 433 auras,
  //   each {i:n} + n * {i:id}{s:name}{i:price}{i:currency}{b:bought};
  //   wear/buy OUT 438/440/442/444 {i:id} (0 = take off).
  // Hidden = frames whose image is on the CDN but not in the list (login scan), and for
  // trails/auras every id missing between 1 and the highest listed id. They are appended
  // red, named "(verborgen)"; wearing one is blocked here, it never reaches the server.
  const enc = new TextEncoder(), dec = new TextDecoder();
  function readStr(dv, o) { const n = dv.getUint16(o); return o + 2 + n; }
  const LISTS = { 430: 'frames', 432: 'trails', 433: 'auras' };
  const WEAR = { 438: 'frames', 442: 'trails', 444: 'auras' };
  const NAMES = { frames: FRAME_NAMES, trails: {}, auras: {} };
  const hiddenNow = { frames: new Set(), trails: new Set(), auras: new Set() };
  function rewriteList(raw, kind) {
    const dv = new DataView(raw); let o = 6; const count = dv.getInt32(o); o += 4;
    if (count < 0 || count > 2000) return;
    const have = [];
    try { for (let i = 0; i < count; i++) { have.push(dv.getInt32(o)); o += 4; o = readStr(dv, o); o += 9; } } catch (e) { return; }
    if (o !== raw.byteLength) return;                 // unknown layout: leave it alone
    if (kind === 'frames') serverFrameIds = have.slice();
    const set = new Set(have); let add = [];
    if (kind === 'frames') add = extraIds().filter(id => !set.has(id));
    else { const mx = Math.max(0, ...have); for (let id = 1; id < mx; id++) if (!set.has(id)) add.push(id); }
    hiddenNow[kind] = new Set(add);
    if (!on || !add.length) return;
    const parts = []; let extra = 0;
    for (const id of add) {
      const nm = enc.encode((NAMES[kind][id] || (kind === 'frames' ? 'Frame ' : kind === 'trails' ? 'Trail ' : 'Aura ') + id) + ' (verborgen)');
      const b = new Uint8Array(4 + 2 + nm.length + 9), d = new DataView(b.buffer); let p = 0;
      d.setInt32(p, id); p += 4; d.setUint16(p, nm.length); p += 2; b.set(nm, p); p += nm.length;
      d.setInt32(p, 0); p += 4; d.setInt32(p, 103); p += 4; d.setUint8(p, 0);
      parts.push(b); extra += b.length;
    }
    const out = new Uint8Array(raw.byteLength + extra);
    out.set(new Uint8Array(raw), 0); let q = raw.byteLength;
    for (const b of parts) { out.set(b, q); q += b.length; }
    const odv = new DataView(out.buffer);
    odv.setUint32(0, out.length - 4);
    odv.setInt32(6, count + add.length);
    return { buffer: out.buffer };
  }
  window._incomingManipulators = window._incomingManipulators || [];
  window._incomingManipulators.push(function (raw, id) { try { if (LISTS[id]) return rewriteList(raw, LISTS[id]); } catch (e) { } });
  // wearing a hidden one would send a real buy/wear packet: stop it here
  window._outgoingManipulators = window._outgoingManipulators || [];
  window._outgoingManipulators.push(function (raw, id) {
    try {
      const kind = WEAR[id]; if (!kind || !on || raw.byteLength < 10) return;
      const item = new DataView(raw).getInt32(6);
      if (!hiddenNow[kind].has(item)) return;
      setTimeout(() => bubble('Verborgen, niet verstuurd', (kind === 'frames' ? 'Frame ' : kind === 'trails' ? 'Trail ' : 'Aura ') + item + ' is niet echt te koop'), 0);
      return { block: true };
    } catch (e) { }
  });

  // name icons (tab since 2026-12-29): OUT 453 -> IN 438 {i:current}{i:n} + n * {i:id}{s:name}{s:icon}
  // {i:price}{i:currency}{b:bought}; icon is a character or {icon:N} = c_images/customize/icons/N.png.
  // Hidden = picture numbers skipped in the list (127, a pink flower). Added with a made-up id
  // (900000 + N) that the server does not know; wearing it (OUT 454) is blocked here as well.
  const ICON_ID = 900000;
  function rewriteIcons(raw) {
    const dv = new DataView(raw); let o = 10; const count = dv.getInt32(o); o += 4;
    if (count < 0 || count > 5000) return;
    const have = new Set();
    try {
      for (let i = 0; i < count; i++) {
        o = readStr(dv, o + 4); const s = o; o = readStr(dv, o);
        const m = /^\{icon:(\d+)\}$/.exec(dec.decode(new Uint8Array(raw, s + 2, o - s - 2)));
        if (m) have.add(+m[1]); o += 9;
      }
    } catch (e) { return; }
    if (o !== raw.byteLength) return;                 // unknown layout: leave it alone
    const add = [], mx = Math.max(0, ...have);
    for (let n = 1; n < mx; n++) if (!have.has(n)) add.push(n);
    if (!on || !add.length || add.length > 50) return;
    const parts = [new Uint8Array(raw)]; let len = raw.byteLength;
    for (const n of add) {
      const nm = enc.encode('Icoon ' + n + ' (verborgen)'), ic = enc.encode('{icon:' + n + '}');
      const b = new Uint8Array(4 + 2 + nm.length + 2 + ic.length + 9), d = new DataView(b.buffer); let p = 0;
      d.setInt32(p, ICON_ID + n); p += 4; d.setUint16(p, nm.length); p += 2; b.set(nm, p); p += nm.length;
      d.setUint16(p, ic.length); p += 2; b.set(ic, p); p += ic.length;
      d.setInt32(p, 0); p += 4; d.setInt32(p, 103); p += 4; d.setUint8(p, 0);
      parts.push(b); len += b.length;
    }
    const out = new Uint8Array(len); let q = 0;
    for (const b of parts) { out.set(b, q); q += b.length; }
    const odv = new DataView(out.buffer);
    odv.setUint32(0, len - 4); odv.setInt32(10, count + add.length);
    return { buffer: out.buffer };
  }
  window._incomingManipulators.push(function (raw, id) { try { if (id === 438) return rewriteIcons(raw); } catch (e) { } });
  window._outgoingManipulators.push(function (raw, id) {
    if (id !== 454 || raw.byteLength < 10) return;
    const item = new DataView(raw).getInt32(6); if (item <= ICON_ID) return;
    setTimeout(() => bubble('Verborgen, niet verstuurd', 'Icoon ' + (item - ICON_ID) + ' is niet echt te koop'), 0);
    return { block: true };
  });

  // lists already open: ask them again so the window gets the rewritten version
  function refreshFrames() {
    if (!document.querySelector('.user-customize')) return;
    for (const id of [437, 441, 443, 453]) try { window.sendPacket('OUT', id, ''); } catch (_) {}
  }
  // red marking in the customize window (items carry their name as title, or in props)
  function markCustomize() {
    const win = document.querySelector('.user-customize');
    if (!win) return;
    for (const el of win.querySelectorAll('.layout-grid-item')) {
      let name = el.getAttribute('title') || '';
      if (!name) { let fb = fiberOf(el); for (let i = 0; i < 4 && fb && !name; i++) { const p = fb.memoizedProps || {}; name = p.title || (p.item && (p.item.name || p.item._name)) || ''; fb = fb.return; } }
      const fr = /\/frames\/(\d+)-profile/.exec(el.style.backgroundImage || '');   /* frames: no title, id in the image url */
      el.classList.toggle('ghk-verborgen', on && (/ \(verborgen\)$/.test(String(name)) || !!(fr && hiddenNow.frames.has(+fr[1]))));
    }
  }

  // ---------- clothing + colours ----------
  const css = document.createElement('style');
  css.textContent =
    '.user-customize .layout-grid-item.ghk-verborgen,.nitro-avatar-editor .layout-grid-item.ghk-verborgen{box-shadow:inset 0 0 0 2px #e0303a!important;background-color:rgba(224,48,58,.30)!important;position:relative}' +
    '.nitro-avatar-editor .layout-grid-item.ghk-verborgen-kleur{outline:2px solid #e0303a!important;outline-offset:-2px;position:relative}' +
    '.user-customize .layout-grid-item.ghk-verborgen::after,.nitro-avatar-editor .layout-grid-item.ghk-verborgen::after,.nitro-avatar-editor .layout-grid-item.ghk-verborgen-kleur::after{content:"";position:absolute;right:0;top:0;border-style:solid;border-width:0 9px 9px 0;border-color:transparent #e0303a transparent transparent;pointer-events:none}';
  (document.head || document.documentElement).appendChild(css);

  function modelOf(el) {
    let f = fiberOf(el);
    for (let i = 0; i < 6 && f; i++) {
      const p = f.memoizedProps || {};
      for (const k in p) {
        const v = p[k];
        if (!v || typeof v !== 'object' || k === 'children' || k === 'style') continue;
        if (v._partSet) return { set: v._partSet, item: v };
        if (v._partColor && '_rgb' in v._partColor) return { color: v._partColor };
        if ('_rgb' in v && '_isSelectable' in v) return { color: v };
      }
      f = f.return;
    }
    return null;
  }

  let patched = false;
  function patchGetters(editor) {
    let structure = null;
    for (const el of editor.querySelectorAll('.layout-grid-item')) {
      const m = modelOf(el);
      if (m && m.item && m.item._renderManager) { structure = m.item._renderManager._structure; break; }
    }
    if (!structure || !structure._figureData) return false;
    const fd = structure._figureData;
    let anySet = null, anyColor = null;
    fd._setTypes.forEach(t => { const s = t._partSets; if (s && !anySet) anySet = s.getValues ? s.getValues()[0] : s.values().next().value; });
    fd._palettes.forEach(p => { if (!anyColor) { const c = p._colors; anyColor = c.values ? c.values().next().value : c.getValues()[0]; } });
    if (!anySet || !anyColor) return false;
    const getter = { get: function () { return on ? true : this._isSelectable; }, configurable: true };
    Object.defineProperty(Object.getPrototypeOf(anySet), 'isSelectable', getter);
    Object.defineProperty(Object.getPrototypeOf(anyColor), 'isSelectable', getter);
    return true;
  }

  // editor categories are built once and cached: call the useCallback that builds them (new XB/KB...)
  function rebuildEditor() {
    const f = findFiber('eventUrlPrefix:"avatar-editor/"');
    if (!f) return;
    for (let h = f.memoizedState; h; h = h.next) {
      const v = h.memoizedState;
      if (Array.isArray(v) && typeof v[0] === 'function' && /\.TORSO,new/.test(String(v[0]))) { try { v[0](); } catch (_) {} return; }
    }
  }

  // Order: the editor sorts each list with static clubSorter / noobSorter (parts) and
  // colorSorter (colours) while it builds a category. Wrapping exactly those comparators puts
  // hidden clothes first and hidden colours last at build time: no extra re-render needed.
  const hidPart = x => { const ps = x && (x._partSet || x.partSet); return !!(ps && ps._isSelectable === false); };
  const hidColor = x => { const c = x && (x._partColor || x.partColor || x); return !!(c && c._isSelectable === false && '_rgb' in c); };
  const noPart = x => !(x && (x._partSet || x.partSet)); /* the clear (X) item stays first */
  const origSort = Array.prototype.sort;
  Array.prototype.sort = function (fn) {
    if (on && typeof fn === 'function') {
      const n = fn.name;
      if (n === 'clubSorter' || n === 'noobSorter') return origSort.call(this, (a, b) => (noPart(b) - noPart(a)) || (hidPart(b) - hidPart(a)) || fn(a, b));
      if (n === 'colorSorter') return origSort.call(this, (a, b) => (hidColor(a) - hidColor(b)) || fn(a, b));
    }
    return origSort.apply(this, arguments);
  };

  const markCache = new WeakMap(); let markOn = null;
  function mark(editor) {
    for (const el of editor.querySelectorAll('.layout-grid-item')) {
      const fb = fiberOf(el), key = fb && fb.memoizedProps;
      if (key && markCache.get(el) === key && markOn === on) continue;
      if (key) markCache.set(el, key);
      const m = on ? modelOf(el) : null;
      const hidSet = !!(m && m.set && m.set._isSelectable === false);
      const hidCol = !!(m && m.color && m.color._isSelectable === false);
      el.classList.toggle('ghk-verborgen', hidSet);
      el.classList.toggle('ghk-verborgen-kleur', hidCol);
      if (hidSet) el.title = 'Verborgen: ' + m.set._type + '-' + m.set._id;
      else if (hidCol) el.title = 'Verborgen kleur ' + m.color._id;
      else if (el.title && el.title.indexOf('Verborgen') === 0) el.title = '';
    }
    markOn = on;
  }

  let busy = false;
  function onDom() {
    if (busy) return; busy = true;
    setTimeout(() => {
      busy = false;
      try { markCatalog(); } catch (_) {}
      try { markCustomize(); } catch (_) {}
      const editor = document.querySelector('.nitro-avatar-editor');
      if (!editor) return;
      if (!patched && on && patchGetters(editor)) { patched = true; rebuildEditor(); return; }
      mark(editor);
    }, 150);
  }
  window.__ghk_onDom(onDom);

  // login: once the client is in (selfName known), ask for the catalog index ourselves; the
  // client only does that when the shop opens. Its arrival starts the login scan (rewriteIndex).
  (function waitLogin() {
    if (!(window._selfName && typeof window.sendPacket === 'function')) return setTimeout(waitLogin, 2000);
    setTimeout(() => { if (!indexIds) refreshIndex(); }, 6000);
  })();

  // ---------- shop: hidden catalog pages ----------
  // Index (IN 1032): recursive node {bool visible, int icon, int pageId, str name, str loc,
  // int n + n*int offerIds, int n + n*node}, then bool newAdditions + str catalogType.
  // Page (IN 804) starts with int pageId. Request: OUT 1195 GetCatalogIndex {s:mode},
  // OUT 412 GetCatalogPage {i:pageId}{i:-1}{s:mode}.
  const IN_INDEX = 1032, IN_PAGE = 804, OUT_INDEX = 1195, OUT_PAGE = 412;
  let indexIds = null;          // page ids the server listed this session
  const pending = new Set();    // page ids we probe: their answers are blocked from the client
  let scanned = false;

  function skipNode(dv, raw, o, ids) {
    o += 1 + 4; const pid = dv.getInt32(o); o += 4;
    if (ids) ids.push(pid);
    o = readStr(dv, o); o = readStr(dv, o);
    const nOff = dv.getInt32(o); o += 4 + nOff * 4;
    let nCh = dv.getInt32(o); o += 4;
    while (nCh-- > 0) o = skipNode(dv, raw, o, ids);
    if (o > raw.byteLength) throw new Error('eof');
    return o;
  }
  function encNode(vis, icon, pid, name, loc, children) {
    const nm = enc.encode(name), lc = enc.encode(loc);
    const head = new Uint8Array(1 + 4 + 4 + 2 + nm.length + 2 + lc.length + 4 + 4), d = new DataView(head.buffer); let p = 0;
    d.setUint8(p, vis ? 1 : 0); p += 1; d.setInt32(p, icon); p += 4; d.setInt32(p, pid); p += 4;
    d.setUint16(p, nm.length); p += 2; head.set(nm, p); p += nm.length;
    d.setUint16(p, lc.length); p += 2; head.set(lc, p); p += lc.length;
    d.setInt32(p, 0); p += 4; d.setInt32(p, children.length);
    const total = head.length + children.reduce((a, c) => a + c.length, 0);
    const out = new Uint8Array(total); out.set(head, 0); let q = head.length;
    for (const c of children) { out.set(c, q); q += c.length; }
    return out;
  }
  let _shownPages = 0;
  function rewriteIndex(raw) {
    const dv = new DataView(raw);
    const ids = [];
    // root header, remember where its child count sits
    let o = 6 + 1 + 4; const rootPid = dv.getInt32(o); o += 4; ids.push(rootPid);
    o = readStr(dv, o); o = readStr(dv, o);
    const nOff = dv.getInt32(o); o += 4 + nOff * 4;
    const childPos = o; let nCh = dv.getInt32(o); o += 4;
    while (nCh-- > 0) o = skipNode(dv, raw, o, ids);
    const treeEnd = o;
    if (raw.byteLength - treeEnd < 3) return;
    indexIds = new Set(ids);
    if (!scanned) { scanned = true; setTimeout(loginScan, 4000); }
    const pages = Object.keys(seen.pages || {}).map(Number).filter(id => !indexIds.has(id)).sort((a, b) => b - a);
    if (!on || !pages.length) return;
    _shownPages = pages.length;
    const kids = pages.map(id => encNode(true, 1, id, 'ghk_verborgen_' + id, (seen.pages[id].title || ('Pagina ' + id)) + ' #' + id, []));
    const branch = encNode(true, 1, -1, 'ghk_verborgen', 'Verborgen', kids);
    const out = new Uint8Array(raw.byteLength + branch.length);
    out.set(new Uint8Array(raw, 0, treeEnd), 0);
    out.set(branch, treeEnd);
    out.set(new Uint8Array(raw, treeEnd), treeEnd + branch.length);
    const odv = new DataView(out.buffer);
    odv.setUint32(0, out.length - 4);
    odv.setInt32(childPos, dv.getInt32(childPos) + 1);
    return { buffer: out.buffer };
  }
  // readable strings in a page packet: header images + offer/product codes
  function pageInfo(raw) {
    const u = new Uint8Array(raw), strs = [];
    for (let i = 10; i < u.length - 2; i++) {
      const n = (u[i] << 8) | u[i + 1];
      if (n >= 2 && n < 120 && i + 2 + n <= u.length) {
        const s = dec.decode(u.slice(i + 2, i + 2 + n));
        if (/^[\x20-\x7e\u00c0-\u024f]+$/.test(s)) { strs.push(s); i += 1 + n; }
      }
    }
    const items = strs.filter(s => /_/.test(s) && /^[A-Za-z0-9_*.-]+$/.test(s) && !/^catalog|^ctlg_|^NORMAL$|^default_/.test(s));
    const nice = items.length ? items[0].replace(/^(cstm_)?[a-z]+\d*_/i, '').replace(/_/g, ' ') : '';
    return { items: items.slice(0, 30), title: nice ? nice + (items.length > 1 ? ' +' + (items.length - 1) : '') : '' };
  }
  // number of offers in a page packet: {i:pid}{s:type}{s:layout}{i:n}n*{s}{i:n}n*{s}{i:offers}
  function offerCount(raw) {
    try {
      const dv = new DataView(raw); let o = readStr(dv, readStr(dv, 10));
      for (let k = 0; k < 2; k++) { let n = dv.getInt32(o); o += 4; while (n-- > 0) o = readStr(dv, o); }
      return dv.getInt32(o);
    } catch (_) { return -1; }   // unknown layout: treat as filled
  }
  const catalogOpen = () => !!document.querySelector('.nitro-catalog');
  // A new index makes the client rebuild the shop (search, chosen item and Koop button are
  // gone), so a refresh of ours waits until the shop is closed.
  let indexTimer = 0;
  function refreshIndex() {
    if (indexTimer) return;
    (function go() {
      if (catalogOpen()) { indexTimer = setTimeout(go, 1000); return; }
      indexTimer = 0;
      try { window.sendPacket('OUT', OUT_INDEX, '{s:"NORMAL"}'); } catch (_) {}
    })();
  }

  const foundNow = {};
  // Every answer is kept right away: a scan takes minutes, and a reload or closed browser
  // halfway used to throw all finds away.
  let newPages = [], keepTimer = 0;
  function keepPage(pid, info) {
    seen.pages = seen.pages || {};
    const old = seen.pages[pid];
    if (info.n === 0) {           // the server has the page but no offers on it: nothing to show
      if (!old) return;
      delete seen.pages[pid];
    } else {
      seen.pages[pid] = { title: info.title, items: info.items, at: old ? old.at : Date.now() };
      if (!old) {
        const p = Object.assign({ id: pid }, info); newPages.push(p);
        if (!seen.first && newPages.length <= 4) setTimeout(() => pageBubble(p), 0);
      }
    }
    saveSeen();
    if (!!old !== (info.n !== 0)) { clearTimeout(keepTimer); keepTimer = setTimeout(refreshIndex, 3000); }
  }
  let lastPagePid = 0;
  // Pages asked by the client itself (your click): their answer always goes through, also when
  // the scan asked the same page at that moment.
  let probing = false, lastWanted = 0;
  const wanted = new Set();
  window._outgoingManipulators.push(function (raw, id) {
    try {
      if (id !== OUT_PAGE || probing || raw.byteLength < 10) return;
      lastWanted = new DataView(raw).getInt32(6); wanted.add(lastWanted);
    } catch (e) { }
  });
  function onPage(raw) {
    const pid = new DataView(raw).getInt32(6);
    if (wanted.delete(pid) || !pending.has(pid)) { lastPagePid = pid; openedPid = 0; return; }
    pending.delete(pid);
    foundNow[pid] = Object.assign(pageInfo(raw), { n: offerCount(raw) });
    try { keepPage(pid, foundNow[pid]); } catch (_) {}
    return { block: true };
  }
  window._incomingManipulators.push(function (raw, logId) {
    try {
      if (logId === IN_INDEX) return rewriteIndex(raw);
      if (logId === IN_PAGE) return onPage(raw);
    } catch (e) { }
  });

  // no scan traffic while you're reading packets (Packet Logger / Packet Database open)
  function busyLogging() {
    for (const id of ['__hbl', '__pdb']) { const el = document.getElementById(id); if (el && getComputedStyle(el).display !== 'none' && el.getClientRects().length) return true; }
    return false;
  }
  function probePages(ids, msEach) {
    return new Promise(res => {
      let i = 0;
      (function next() {
        if (i >= ids.length) return setTimeout(res, 2500);
        // the server drops page requests when too many come in: pause while the shop is open,
        // so the user's own clicks always get an answer
        if (document.querySelector('.nitro-catalog') || busyLogging()) return setTimeout(next, 1000);
        const id = ids[i++];
        pending.add(id); probing = true;
        try { window.sendPacket('OUT', OUT_PAGE, '{i:' + id + '}{i:-1}{s:"NORMAL"}'); } catch (_) {} finally { probing = false; }
        setTimeout(next, msEach);
      })();
    });
  }

  // ---------- login scan ----------
  async function scanFrames() {
    if (!serverFrameIds) {      // the frame list only comes when asked: ask it ourselves
      try { window.sendPacket('OUT', 437, ''); } catch (_) {}
      for (let i = 0; i < 30 && !serverFrameIds; i++) await new Promise(r => setTimeout(r, 100));
    }
    const known = new Set(serverFrameIds || []);
    const top = Math.max(25, ...(serverFrameIds || [20]), ...(seen.frames || []));
    const probe = id => new Promise(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = 'https://images.leet.city/c_images/customize/frames/' + id + '-profile.gif'; });
    const found = [];
    for (let id = 1; id <= top + 15; id++) if (!known.has(id) && await probe(id)) found.push(id);
    return serverFrameIds ? found : null;
  }
  async function scanFigure() {
    const url = (performance.getEntriesByType('resource').map(e => e.name).find(u => /FigureData\.json/.test(u))) || 'https://images.leet.city/leet-asset-bundles/gamedata/avatar/FigureData.json';
    const fd = await (await fetch(url)).json();
    const sets = [], colors = [];
    for (const t of (fd.setTypes || fd.settypes || [])) for (const s of t.sets) if (!s.selectable) sets.push(t.type + '-' + s.id);
    for (const p of (fd.palettes || [])) for (const c of p.colors) if (!c.selectable) colors.push(c.id);
    return { sets, colors: [...new Set(colors)] };
  }
  async function scanPages() {
    if (!indexIds) return;
    const mx = Math.max(...indexIds);
    const known = Object.keys(seen.pages || {}).map(Number).filter(id => !indexIds.has(id));
    const top = Math.max(mx, ...known), low = Math.max(1, mx - 300);
    const skip = new Set([...indexIds, ...known]);
    const range = (from, to) => { const r = []; for (let i = from; i >= to; i--) if (i > 0 && !skip.has(i)) r.push(i); return r; };
    for (const k in foundNow) delete foundNow[k];
    // new pages get the next free numbers: look just around the highest known one first
    await probePages(range(top + 20, top - 40), 700);
    // pages already in the menu: ones without offers leave it (keepPage)
    await probePages(known, 700);
    await probePages(known.filter(id => !foundNow[id]), 700);   // lost answers: once more
    await probePages(range(top - 41, low), 700);
    await probePages(range(top + 200, top + 21), 700);
    // deep part: 400 older ids per login in blocks, the cursor is saved after every block
    for (let block = 0; block < 10; block++) {
      let cur = seen.deepCursor || 1; const ids = [];
      while (ids.length < 40 && cur < low) { if (!skip.has(cur)) ids.push(cur); cur++; }
      await probePages(ids, 700);
      seen.deepCursor = cur >= low ? 1 : cur; saveSeen();
      if (cur >= low) break;
    }
    pending.clear();
  }

  async function loginScan() {
    if (!on) return;
    const neu = { pages: [], frames: [], sets: [], colors: [] };
    try {
      const fr = await scanFrames();
      if (fr) { neu.frames = fr.filter(id => !(seen.frames || []).includes(id)); seen.frames = fr; }
    } catch (_) {}
    try {
      const fg = await scanFigure();
      const oldS = new Set(seen.sets || []), oldC = new Set(seen.colors || []);
      neu.sets = fg.sets.filter(x => !oldS.has(x)); neu.colors = fg.colors.filter(x => !oldC.has(x));
      seen.sets = fg.sets; seen.colors = fg.colors;
    } catch (_) {}
    saveSeen();
    let pagesChanged = false; newPages = [];
    try {
      await scanPages();
      for (const id in seen.pages) if (indexIds.has(+id)) { delete seen.pages[id]; pagesChanged = true; }
    } catch (_) {}
    neu.pages = newPages;
    const first = !!seen.first; delete seen.first;
    saveSeen();
    if (pagesChanged) refreshIndex();
    if (neu.frames.length) { try { refreshFrames(); } catch (_) {} }
    notify(neu, first);
  }

  // ---------- bubbles (same look as the Marktplaats alerts, red) ----------
  const RED = '#e0303a';
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  window.__ghk_bubble = bubble;
  function bubble(title, line, icon, onClick) {
    const native = document.querySelector('.nitro-notification-bubble:not(.__ghv_bubble)');
    let stack = (window.__ghk_meldingVak && window.__ghk_meldingVak()) || (native && native.parentElement);
    if (!stack) {
      stack = document.getElementById('__ghv_stack');
      if (!stack) {
        stack = document.createElement('div'); stack.id = '__ghv_stack';
        stack.style.cssText = 'position:fixed;top:110px;right:16px;z-index:99998;display:flex;flex-direction:column;gap:6px;max-width:340px;pointer-events:none;align-items:flex-end';
        document.body.appendChild(stack);
      }
    }
    const wrap = document.createElement('div');
    wrap.className = 'd-flex flex-column gap-1 __ghv_bubble_wrap';
    wrap.innerHTML =
      '<div class="d-flex gap-2 align-items-center cursor-pointer nitro-notification-bubble default-bubble rounded p-2 __ghv_bubble" style="border:2px solid ' + RED + ';box-shadow:inset 0 0 0 999px ' + RED + '1f">' +
      '<div class="d-flex bubble-image-container"><div class="icon bubble-image" style="background-image:url(&quot;' + esc(icon || 'https://images.leet.city/c_images/notifications/level.png') + '&quot;)"></div></div>' +
      '<div class="d-flex flex-column notification-bubble-text fw-bold"><span>' + esc(title) + '</span>' +
      '<span style="background:' + RED + '26;color:' + RED + ';border-radius:4px;padding:0 4px;font-size:11px">' + esc(line) + '</span></div></div>';
    wrap.style.cssText = 'pointer-events:all;opacity:0;transition:opacity 220ms ease-out';
    stack.appendChild(wrap);
    requestAnimationFrame(() => { wrap.style.opacity = '1'; });
    const gone = () => { wrap.style.transition = 'opacity 1500ms linear'; wrap.style.opacity = '0'; setTimeout(() => wrap.remove(), 1600); };
    wrap.firstElementChild.addEventListener('click', () => { if (onClick) onClick(); gone(); });
    setTimeout(gone, 15000);
  }
  function openHiddenShop() {
    const icon = document.querySelector('.navigation-item.icon-catalog');
    if (!icon) return; icon.click();
    const t0 = Date.now();
    (function tick() {
      const b = [...document.querySelectorAll('.nitro-catalog .btn, .nitro-catalog [class*=tab]')].find(e => /^Verborgen/.test(e.textContent.trim()));
      if (b) return b.click();
      if (Date.now() - t0 < 2000) setTimeout(tick, 50);
    })();
  }
  const furniIcon = cls => 'https://images.leet.city/library/hof_furni/icons/' + encodeURIComponent(String(cls).replace(/\*/g, '_')) + '_icon.png';
  function pageBubble(p) { bubble('Nieuwe verborgen shoppagina', (p.title || 'Pagina') + ' #' + p.id, p.items[0] ? furniIcon(p.items[0]) : null, openHiddenShop); }
  function notify(n, first) {
    if (first) {
      bubble('Verborgen-scan klaar', Object.keys(seen.pages || {}).length + ' shoppagina\'s, ' + (seen.frames || []).length + ' frames, ' + (seen.sets || []).length + ' kleding, ' + (seen.colors || []).length + ' kleuren', null, openHiddenShop);
      return;
    }
    // the first 4 pages already got their bubble when they were found (keepPage)
    if (n.pages.length > 4) bubble('Nog ' + (n.pages.length - 4) + ' verborgen shoppagina\'s', 'Shop > Verborgen', null, openHiddenShop);
    if (n.frames.length) bubble('Nieuw verborgen frame', 'Frame ' + n.frames.join(', '), 'https://images.leet.city/c_images/customize/frames/' + n.frames[0] + '-profile.gif', null);
    if (n.sets.length) bubble(n.sets.length + ' nieuwe verborgen kleding', n.sets.slice(0, 4).join(', ') + (n.sets.length > 4 ? ' ...' : ''), null, null);
    if (n.colors.length) bubble(n.colors.length + ' nieuwe verborgen kleuren', 'In de avatar-editor, rood gemarkeerd', null, null);
  }

  // a click on a hidden page that gets no answer (server busy) is asked again
  document.addEventListener('click', ev => {
    const nav = ev.target && ev.target.closest && ev.target.closest('[class*=nitro-catalog-navigation]');
    if (!nav) return;
    let f = fiberOf(ev.target.closest('.cursor-pointer') || ev.target), pid = 0;
    for (let i = 0; i < 8 && f && !pid; i++) { const nd = f.memoizedProps && f.memoizedProps.node; if (nd && /^ghk_verborgen_/.test(nd._pageName || '')) pid = nd._pageId; f = f.return; }
    if (!pid) return;
    let tries = 0;
    (function check() {
      setTimeout(() => {
        // answered, or you clicked another page since: asking again would throw you back
        if (lastPagePid === pid || lastWanted !== pid || !catalogOpen() || tries++ >= 3) return;
        try { window.sendPacket('OUT', OUT_PAGE, '{i:' + pid + '}{i:-1}{s:"NORMAL"}'); } catch (_) {}
        check();
      }, 1500);
    })();
  }, true);

  // The injected shop tab looks like the other tabs, with a crossed-out eye and the number of pages
  css.textContent += '.nitro-catalog .ghk-verborgen-cat{display:inline-flex!important;align-items:center;justify-content:center;gap:6px}' +
    '.nitro-catalog .ghk-verborgen-cat::before{content:"";width:14px;height:14px;flex-shrink:0;background:currentColor;opacity:.75;-webkit-mask:var(--ghk-oog) center/contain no-repeat;mask:var(--ghk-oog) center/contain no-repeat;' +
    '--ghk-oog:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 16 16\' fill=\'none\' stroke=\'%23000\' stroke-width=\'1.6\' stroke-linecap=\'round\'%3E%3Cpath d=\'M1.500 8S4 3.700 8 3.700 14.500 8 14.500 8 12 12.300 8 12.300 1.500 8 1.500 8z\'/%3E%3Ccircle cx=\'8\' cy=\'8\' r=\'1.700\'/%3E%3Cpath d=\'M2.800 13.200L13.200 2.800\'/%3E%3C/svg%3E")}' +
    '.nitro-catalog .ghk-verborgen-cat::after{content:attr(data-aantal);min-width:20px;padding:0 6px;border-radius:9px;background:color-mix(in srgb,currentColor 16%,transparent);font-size:11px;line-height:17px;font-weight:600;text-align:center}';
  function markCatalog() {
    const cat = document.querySelector('.nitro-catalog');
    if (!cat) return;
    for (const el of cat.querySelectorAll('.menu > .btn')) {
      const hit = on && (el.textContent || '').trim() === 'Verborgen';
      el.classList.toggle('ghk-verborgen-cat', hit);
      if (hit) el.dataset.aantal = _shownPages;
    }
    fixIcons(cat);
    openFirst(cat);
  }

  // Some furni have no icon under the name the shop asks (class + "_2"): the tile looked empty.
  // The icon without that number is used, else the name as text.
  const iconUrls = new Map();   // asked url -> url that works, '' = none
  const loads = url => new Promise(r => { const im = new Image(); im.onload = () => r(true); im.onerror = () => r(false); im.src = url; });
  function fixIcons(cat) {
    for (const el of cat.querySelectorAll('.g-col-8 .layout-grid-item, .g-col-8 .layout-grid-item .unique-bg-override')) {
      const m = /url\("(https:[^"]+\/icons\/([^"\/]+)_icon\.png)"\)/.exec(el.style.backgroundImage || '');
      if (!m) { if (el.dataset.ghkNaam) delete el.dataset.ghkNaam; continue; }
      const url = m[1];
      if (!iconUrls.has(url)) {
        iconUrls.set(url, url);
        (async () => {
          if (await loads(url)) return;
          const plain = url.replace(/_\d+_icon\.png$/, '_icon.png');
          iconUrls.set(url, plain !== url && await loads(plain) ? plain : '');
          onDom();
        })();
      }
      const good = iconUrls.get(url);
      if (good === url) { if (el.dataset.ghkNaam) delete el.dataset.ghkNaam; }
      else if (good) el.style.backgroundImage = 'url("' + good + '")';
      else if (!el.dataset.ghkNaam) el.dataset.ghkNaam = m[2].replace(/_/g, ' ');
    }
  }
  // A hidden page opens on its first furni, so you see at once what is in it
  let openedPid = 0;
  function openFirst(cat) {
    const pid = lastPagePid;
    if (pid === openedPid) return;
    if (!on || !(seen.pages || {})[pid] || (indexIds && indexIds.has(pid))) { openedPid = pid; return; }
    const tile = cat.querySelector('.g-col-8 .layout-grid-item');
    if (!tile) return;
    /* still the tile of the page before this one? React keeps two copies of its state, either can be the old one */
    let mine = false;
    for (let i = 0, f = fiberOf(tile); i < 14 && f && !mine; i++, f = f.return) {
      for (const c of [f, f.alternate]) { const o = c && c.memoizedProps && c.memoizedProps.offer; if (o && o._page && o._page._pageId === pid) mine = true; }
    }
    if (!mine) return;
    openedPid = pid;
    if (!cat.querySelector('.room-preview-container')) tile.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  }
  css.textContent += '.nitro-catalog [data-ghk-naam]::after{content:attr(data-ghk-naam);position:absolute;inset:1px;overflow:hidden;font-size:8px;line-height:9px;word-break:break-word;text-align:center}';

  window.__ghk_verborgen = {
    get on() { return on; },
    set(v) {
      on = !!v;
      try { localStorage.setItem(KEY, JSON.stringify({ on })); } catch (_) {}
      try { refreshFrames(); } catch (_) {}
      if (patched) try { rebuildEditor(); } catch (_) {}
      refreshIndex();
      if (on && !scanned && indexIds) { scanned = true; loginScan(); }
      onDom();
    },
    scanNow() { return loginScan(); },
    get seen() { return seen; },
  };
})();

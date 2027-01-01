// Lokaal toepassen: when the server silently refuses an OUT packet (no answer within
// WAIT ms), show the result anyway in your OWN client by injecting the IN packet the
// server would have sent, plus a small red bubble. Nobody else sees it; the server state
// is unchanged, so it disappears on reload / room re-entry.
// Always off when the hotel starts (owner, 2026-12-28); nothing is stored. Toggle row lives in content.js.
// Packet layouts measured live with 4 accounts (2026-12-18), see REAL in packet-database.js.
(function () {
  if (window.__ghk_uit && window.__ghk_uit('lokaal')) return; // hidden in the menu = off
  'use strict';
  if (window.__ghk_lokaal) return;
  const WAIT = 1500;          // ms without an answer = refused
  const LATE = 5000;          // a real answer this late after a fake gets blocked (no doubles)
  let on = false;

  // ---------- byte helpers ----------
  function reader(raw) {
    const dv = new DataView(raw), u = new Uint8Array(raw); let p = 6;
    return {
      i() { const v = dv.getInt32(p); p += 4; return v; },
      s() { const L = dv.getUint16(p); const v = new TextDecoder().decode(u.subarray(p + 2, p + 2 + L)); p += 2 + L; return v; },
      left() { return u.length - p; }
    };
  }
  const S = s => '{s:"' + unescape(encodeURIComponent(String(s))).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n') + '"}';
  const I = v => '{i:' + (v | 0) + '}';

  // ---------- own avatar state (from the real IN packets) ----------
  const me = { index: null, pos: false, lastSay: null, x: 0, y: 0, z: '0.0', head: 2, body: 2, st: {}, figure: '', gender: 'm', motto: '', score: 0, frame: 0 };
  function selfName() { return window._selfName || (window.__ghk_self && window.__ghk_self.name) || ''; }
  function parseStatus(a) { const st = {}; String(a || '').split('/').forEach(x => { x = x.trim(); if (!x) return; const k = x.split(' ')[0]; st[k] = x.slice(k.length).trim(); }); return st; }
  function statusStr(st) { let s = '/'; for (const k in st) s += k + (st[k] !== '' ? ' ' + st[k] : '') + '/'; return s + '/'; }
  // Users (374): the client's own parser only reads the first entry, so find our own
  // name in the raw bytes: {i:id}{s:name}{s:motto}{s:figure}{i:frame}{i:index}{i:x}{i:y}{s:z}{i:dir}...
  function onUsers(p) {
    const name = selfName(); if (!name) return;
    const u = new Uint8Array(p.raw), dv = new DataView(p.raw), nb = new TextEncoder().encode(name);
    for (let q = 10; q + 2 + nb.length <= u.length; q++) {
      if (dv.getUint16(q) !== nb.length) continue;
      let k = 0; while (k < nb.length && u[q + 2 + k] === nb[k]) k++;
      if (k < nb.length) continue;
      try {
        let r = q + 2 + nb.length; const str = () => { const L = dv.getUint16(r); const v = new TextDecoder().decode(u.subarray(r + 2, r + 2 + L)); r += 2 + L; return v; };
        const motto = str(), fig = str(); if (!/hd-/.test(fig)) continue;
        // Leet: {i:frame} comes before {i:index}{i:x}{i:y}{s:z}{i:dir} (measured 2026-12-18)
        me.frame = dv.getInt32(r); r += 4;
        const idx = dv.getInt32(r); r += 4;
        me.x = dv.getInt32(r); r += 4; me.y = dv.getInt32(r); r += 4; me.z = str();
        me.head = me.body = dv.getInt32(r);
        me.index = idx; me.pos = true; me.st = {}; me.motto = motto; me.figure = fig;
        return;
      } catch (e) {}
    }
  }
  function onUserUpdate(raw) {
    try {
      const r = reader(raw); const n = r.i();
      for (let k = 0; k < n && r.left() > 0; k++) {
        const idx = r.i(), x = r.i(), y = r.i(), z = r.s(), hd = r.i(), bd = r.i(), a = r.s();
        if (idx === me.index) { me.pos = true; me.x = x; me.y = y; me.z = z; me.head = hd; me.body = bd; me.st = parseStatus(a); delete me.st.mv; delete me.st.sign; }
        else continue;
      }
    } catch (e) {}
  }
  function onUserChange(raw) {
    try { const r = reader(raw); const idx = r.i(); if (idx !== me.index && idx !== -1) return; me.figure = r.s(); me.gender = r.s(); me.motto = r.s(); me.score = r.i(); me.frame = r.left() >= 4 ? r.i() : 0; } catch (e) {}
  }
  // does this IN packet carry our own index as its first int (or in a UserUpdate list)?
  function mine(id, raw) {
    try {
      const r = reader(raw);
      if (id === 1640) { const n = r.i(); for (let k = 0; k < n && r.left() > 0; k++) { const idx = r.i(); r.i(); r.i(); r.s(); r.i(); r.i(); r.s(); if (idx === me.index) return true; } return false; }
      if (id === 2429) return true;              // FigureUpdate is only ever about you
      const idx = r.i(); return idx === me.index || (id === 3920 && idx === -1);
    } catch (e) { return false; }
  }

  // ---------- OUT -> expected IN + fake IN ----------
  const upd = st => '{i:1}' + I(me.index) + I(me.x) + I(me.y) + S(me.z) + I(me.head) + I(me.body) + S(statusStr(st));
  const chat = (idx, text, style) => I(idx) + S(text) + I(0) + I(style) + I(0) + I(text.length);
  const MAP = {
    1314: { n: 'Chat', ex: [1446], fake(r) { const t = r.s(), st = r.left() >= 4 ? r.i() : 0; return [[1446, chat(me.index, t, st)]]; } },
    2085: { n: 'Roepen', ex: [1036], fake(r) { const t = r.s(), st = r.left() >= 4 ? r.i() : 0; return [[1036, chat(me.index, t, st)]]; } },
    1543: { n: 'Fluisteren', ex: [2704], fake(r) { const t = r.s(), st = r.left() >= 4 ? r.i() : 0; return [[2704, chat(me.index, t.replace(/^\S+\s?/, ''), st)]]; } },
    2080: { n: 'Dansen', ex: [2233], fake(r) { return [[2233, I(me.index) + I(r.i())]]; } },
    2456: { n: 'Expressie', ex: [1631], fake(r) { return [[1631, I(me.index) + I(r.i())]]; } },
    1975: { n: 'Bord', ex: [1640], fake(r) { const st = Object.assign({}, me.st); st.sign = String(r.i()); setTimeout(() => { if (on && me.index !== null) inject(1640, upd(me.st)); }, 5000); return [[1640, upd(st)]]; } },
    2235: { n: 'Zitten', ex: [1640], fake(r) { const st = Object.assign({}, me.st); if (r.i() === 1) st.sit = '0.5'; else delete st.sit; me.st = st; return [[1640, upd(st)]]; } },
    2730: { n: 'Look', ex: [3920, 2429], fake(r) { const g = r.s(), f = r.s(); me.figure = f; me.gender = g.toLowerCase(); return [[3920, I(me.index) + S(f) + S(me.gender) + S(me.motto) + I(me.score) + I(me.frame)], [2429, S(f) + S(g)]]; } },
    2228: { n: 'Motto', ex: [3920], fake(r) { me.motto = r.s(); return [[3920, I(me.index) + S(me.figure) + S(me.gender) + S(me.motto) + I(me.score) + I(me.frame)]]; } },
    1752: { n: 'Effect', ex: [1167], fake(r) { return [[1167, I(me.index) + I(r.i()) + I(0)]]; } }
  };

  let injecting = false;
  function inject(id, expr) { injecting = true; try { window.sendPacket('IN', id, expr); } finally { injecting = false; } }

  const pend = [];            // {id, t, ex:Set, raw}
  const faked = [];           // {ids:Set, until}
  function onOut(p) {
    if (p.header === 1314 || p.header === 2085) { try { me.lastSay = { t: reader(p.raw).s(), at: Date.now() }; } catch (e) {} }
    const m = MAP[p.header]; if (!m || !on || me.index === null) return;
    /* chat commands (":duw name") never come back as our own chat line, so no answer is not a refusal */
    if (p.header === 1314 || p.header === 2085) { try { if (reader(p.raw).s()[0] === ':') return; } catch (e) {} }
    if (m.ex[0] === 1640 && !me.pos) return;   // position unknown: a fake status would teleport you
    const it = { id: p.header, t: Date.now(), ex: new Set(m.ex), raw: p.raw.slice(0) };
    pend.push(it);
    setTimeout(() => {
      const k = pend.indexOf(it); if (k < 0) return; pend.splice(k, 1);
      if (!on) return;
      let list; try { list = m.fake(reader(it.raw)); } catch (e) { return; }
      faked.push({ ids: new Set(m.ex), until: Date.now() + LATE });
      for (const [id, expr] of list) inject(id, expr);
      window.__ghk_lokaal.fakes++;
      bubble('Server weigerde ' + m.n, 'Alleen lokaal getoond (niemand anders ziet het)');
    }, WAIT);
  }
  function onIn(p) {
    const id = p.header;
    if ((id === 1446 || id === 1036) && me.lastSay && !injecting) {
      try { const r = reader(p.raw), idx = r.i(), t = r.s(); if (t === me.lastSay.t && Date.now() - me.lastSay.at < 3000) { if (me.index !== idx) me.pos = false; me.index = idx; me.lastSay = null; } } catch (e) {}
    }
    if (id === 374) onUsers(p);
    else if (id === 1640 && !injecting) onUserUpdate(p.raw);
    else if (id === 3920 && !injecting) onUserChange(p.raw);
    if (injecting || !pend.length) return;
    if (!mine(id, p.raw)) return;
    for (let k = pend.length - 1; k >= 0; k--) if (pend[k].ex.has(id)) { pend.splice(k, 1); break; }
  }
  // a real answer that arrives after we already faked it: drop it, no doubles
  window._incomingManipulators.push(function (raw, id) {
    if (injecting || !faked.length) return;
    const now = Date.now();
    for (let k = faked.length - 1; k >= 0; k--) {
      if (faked[k].until < now) { faked.splice(k, 1); continue; }
      if (faked[k].ids.has(id) && id !== 1640 && mine(id, raw)) { faked.splice(k, 1); return { block: true }; }
    }
  });
  function hook() {
    if (!window.PacketStore || !window.PacketStore.subscribe) return setTimeout(hook, 500);
    window.PacketStore.subscribe(function (p) {
      if (!p || !p.raw || p.raw.byteLength < 6) return;
      if (p.direction === 'OUT') onOut(p); else onIn(p);
    });
  }
  hook();

  // ---------- bubble (same red look as Hidden Items) ----------
  const RED = '#e0303a';
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  function bubble(title, line) {
    let stack = (window.__ghk_meldingVak && window.__ghk_meldingVak()) || document.getElementById('__ghl_stack');
    if (!stack) {
      stack = document.createElement('div'); stack.id = '__ghl_stack';
      stack.style.cssText = 'position:fixed;top:110px;right:16px;z-index:99998;display:flex;flex-direction:column;gap:6px;max-width:340px;pointer-events:none;align-items:flex-end';
      document.body.appendChild(stack);
    }
    const w = document.createElement('div');
    w.innerHTML = '<div class="d-flex gap-2 align-items-center nitro-notification-bubble default-bubble rounded p-2" style="border:2px solid ' + RED + ';box-shadow:inset 0 0 0 999px ' + RED + '1f">' +
      '<div class="d-flex flex-column notification-bubble-text fw-bold"><span>' + esc(title) + '</span>' +
      '<span style="background:' + RED + '26;color:' + RED + ';border-radius:4px;padding:0 4px;font-size:11px">' + esc(line) + '</span></div></div>';
    w.style.cssText = 'pointer-events:all;opacity:0;transition:opacity 220ms ease-out';
    stack.appendChild(w);
    requestAnimationFrame(() => { w.style.opacity = '1'; });
    setTimeout(() => { w.style.transition = 'opacity 1200ms linear'; w.style.opacity = '0'; setTimeout(() => w.remove(), 1300); }, 4000);
  }

  window.__ghk_lokaal = {
    get on() { return on; },
    set(v) { on = !!v; },
    me, MAP, fakes: 0,
    // test helper: apply an OUT packet locally right now, without sending it
    apply(id, expr) { const m = MAP[id]; if (!m) return false; const raw = window.GPacket.fromExpression(expr); for (const [i, e] of m.fake(reader(raw))) inject(i, e); return true; }
  };
})();

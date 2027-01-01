// Iedereen Look: effect 660, Claude's zwarte look of dezelfde look in fel groen op
// (een selectie van) de spelers in de kamer. ALLEEN LOKAAL: alles gaat rechtstreeks naar
// de avatars in de eigen client (RoomEngine), er gaat niets naar de server en niemand
// anders ziet het. Opent via Gheloo > Fun > Iedereen Look.
(function () {
  if (window.__ghk_uit && window.__ghk_uit('iedereenlook')) return; // hidden in the menu = off
  'use strict';
  if (window.__ghk_iedereen) return;

  const FX = 660;
  const LOOK = 'hd-99999-97556.lg-10883-107556';      // Claude, 2026-12-19: alles #000000
  // Er zit geen fel groen in het huidpalet: eigen kleur toevoegen aan de client-paletten.
  const GREEN_ID = 990014, GREEN_RGB = 0x39FF14;
  const LOOKS = { zwart: LOOK, groen: 'hd-99999-' + GREEN_ID + '.lg-10883-' + GREEN_ID };
  const KEY = '__ghk_iedereen';

  // fx: normaal | aan (660) | weg (geen effect).  look: normaal | zwart | groen.
  // sel = {id: naam}. inv=true: iedereen BEHALVE de selectie; false: alleen de selectie.
  const st = { fx: 'normaal', look: 'normaal', inv: true, sel: {} };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (typeof s.inv === 'boolean') st.inv = s.inv;
    if (s.sel && typeof s.sel === 'object') st.sel = s.sel;
  } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ inv: st.inv, sel: st.sel })); } catch (e) {} }

  // Room.users blijft oud staan in het hotel-overzicht: alleen wie echt een avatar heeft telt.
  function avatar(u) { const R = window.RoomEngine; try { return (R && R.activeRoomId > 0 && R.getRoomObjectUser(R.activeRoomId, u.index)) || null; } catch (e) { return null; } }
  const players = () => Object.values((window.Room && window.Room.users) || {}).filter(u => u && u.type === 1 && avatar(u));
  const isMe = u => !!window._selfName && u.name === window._selfName;
  const isTarget = u => (u.id in st.sel) !== st.inv;

  // ---------- toepassen ----------
  // Per speler onthouden we de echte waarde (orig) en wat wij zetten (set). Staat er iets
  // anders op de avatar dan wij zetten, dan kwam dat van de server: dat is de nieuwe orig.
  let track = {}, trackRoom = null;

  // De paletten zijn gedeeld door alle avatars: een geladen avatar is genoeg voor iedereen,
  // ook voor spelers buiten beeld (die hebben nog geen _avatarImage).
  let greenReady = false;
  function ensureGreen(obj) {
    const av = obj.visualization && obj.visualization._avatarImage;
    const fd = av && av._structure && av._structure._figureData;
    if (!fd) return false;
    for (const pid of ['1', '3']) {                    // 1 = huid, 3 = kleding
      const pal = fd._palettes.getValue ? fd._palettes.getValue(pid) : fd._palettes.get(pid);
      if (!pal) return false;
      if (pal.getColor(GREEN_ID)) continue;
      const base = pal.getColor(pid === '1' ? 97556 : 107556);
      if (!base) return false;
      const c = Object.assign(Object.create(Object.getPrototypeOf(base)), base);
      c._id = GREEN_ID; c._rgb = GREEN_RGB;
      pal._colors.add(String(GREEN_ID), c);
    }
    return true;
  }

  function sync(t, field, now, want, apply) {
    const f = t[field];
    if (!f) {                                          // nog niet van ons
      if (want === null || want === now) return;
      t[field] = { orig: now, set: want }; apply(want); return;
    }
    if (now !== f.set) f.orig = now;
    if (want === null) { delete t[field]; if (now !== f.orig) apply(f.orig); return; }
    f.set = want;
    if (now !== want) apply(want);
  }

  function tick() {
    const R = window.RoomEngine; if (!R || !R.getRoomObjectUser) return;
    const room = R.activeRoomId;
    if (room !== trackRoom) { track = {}; trackRoom = room; }
    const list = players();
    if (st.look === 'groen' && !greenReady) greenReady = list.some(u => { try { return ensureGreen(avatar(u)); } catch (e) { return false; } });
    for (const u of list) {
      try {
        const obj = avatar(u);
        if (!obj || !obj.model) continue;
        let t = track[u.index];
        if (!t || t.id !== u.id || t.obj !== obj) t = track[u.index] = { id: u.id, obj };
        const on = isTarget(u), m = obj.model;
        const fig = m.getValue('figure'); if (!fig) continue;
        const wantFx = !on || st.fx === 'normaal' ? null : st.fx === 'aan' ? FX : 0;
        let wantLook = !on || st.look === 'normaal' ? null : LOOKS[st.look];
        if (st.look === 'groen' && wantLook && !greenReady) continue;   // nog geen avatar geladen
        // Bij F zet de client zelf een shirt bij een look zonder shirt; Claude's look is M.
        if (!t.look || fig !== t.look.set) t.gender = m.getValue('gender');
        sync(t, 'look', fig, wantLook, v => R.updateRoomObjectUserFigure(room, u.index, v, v === wantLook ? 'M' : t.gender));
        sync(t, 'fx', Number(m.getValue('figure_effect')) || 0, wantFx, v => R.updateRoomObjectUserEffect(room, u.index, v));
      } catch (e) { console.warn('[Iedereen Look]', u.name, e); }
    }
  }

  // ---------- paneel ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let panel, q = '', lastList = '';
  const seg = (key, opts) => '<div class="__ied_seg">' + opts.map(o => '<span data-k="' + key + '" data-v="' + o[0] + '">' + o[1] + '</span>').join('') + '</div>';

  function build() {
    const css = document.createElement('style');
    css.textContent = [
      '#__ied{position:fixed;top:60px;left:80px;width:330px;z-index:1000;font-family:-apple-system,"Segoe UI",system-ui,sans-serif;font-size:12px;color:#eceefb;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}',
      '#__ied *{box-sizing:border-box}',
      '.__ied_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;user-select:none;font:600 13px system-ui}',
      '.__ied_hdr span{flex:1}.__ied_hdr b{cursor:pointer;color:#82849a;font-size:16px;padding:0 6px}.__ied_hdr b:hover{color:#eceefb}',
      '.__ied_body{padding:10px 12px;display:flex;flex-direction:column;gap:7px}',
      '.__ied_lbl{color:#a2a4b8;font-size:11px;margin-top:2px}',
      '.__ied_seg{display:flex;gap:4px}',
      '.__ied_seg span,.__ied_btn{flex:1;text-align:center;background:#1c1e2a;color:#b4b6c8;border:1px solid #2b2e3b;border-radius:8px;padding:6px 4px;cursor:pointer;user-select:none;font-size:11px}',
      '.__ied_seg span:hover,.__ied_btn:hover{color:#fff}',
      '.__ied_seg span.on{background:rgba(108,124,255,.2);color:#A6B0FF;border-color:#6C7CFF}',
      '#__ied_q{background:#0A0B10;border:1px solid #2b2e3b;border-radius:8px;color:#eceefb;padding:6px 9px;font-size:11px;outline:none;width:100%}',
      '#__ied_list{height:220px;overflow:auto;background:#0d0e14;border-radius:8px}',
      '.__ied_row{display:flex;align-items:center;gap:8px;padding:6px 9px;cursor:pointer;user-select:none;border-bottom:1px solid rgba(255,255,255,.04)}',
      '.__ied_row:hover{background:rgba(255,255,255,.05)}',
      '.__ied_box{width:14px;height:14px;border:1px solid #5c5e6b;border-radius:4px;font:700 11px/12px system-ui;text-align:center}',
      '.__ied_row.sel .__ied_box{background:#A6B0FF;border-color:#A6B0FF;color:#12131A}',
      '.__ied_nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.__ied_tag{font-size:10px;color:#82849a}.__ied_row.hit .__ied_tag{color:#A6B0FF}',
      '.__ied_note{color:#82849a;font-size:10px}'
    ].join('');
    document.head.appendChild(css);
    panel = document.createElement('div');
    panel.id = '__ied'; panel.style.display = 'none';
    panel.innerHTML = '<div class="__ied_hdr"><span>Iedereen Look</span><b data-a="dicht">&times;</b></div><div class="__ied_body">' +
      '<div class="__ied_lbl">Effect</div>' + seg('fx', [['aan', '660 aan'], ['weg', 'Effect weg'], ['normaal', 'Normaal']]) +
      '<div class="__ied_lbl">Look</div>' + seg('look', [['zwart', "Claude's look"], ['groen', 'Fel groen'], ['normaal', 'Normaal']]) +
      '<div class="__ied_lbl">Voor wie</div>' + seg('inv', [['true', 'Iedereen behalve selectie'], ['false', 'Alleen selectie']]) +
      '<input id="__ied_q" placeholder="Speler zoeken..." spellcheck="false">' +
      '<div id="__ied_list"></div>' +
      '<div class="__ied_seg"><span data-a="ik">Mezelf</span><span data-a="alles">Alles selecteren</span><span data-a="wis">Selectie wissen</span></div>' +
      '<div class="__ied_btn" data-a="uit">Alles uitzetten</div>' +
      '<div class="__ied_note">Alleen jij ziet dit. Andere spelers en de server merken niets.</div></div>';
    document.body.appendChild(panel);

    panel.addEventListener('click', e => {
      const k = e.target.closest('[data-k]'), a = e.target.closest('[data-a]'), r = e.target.closest('[data-id]');
      if (k) { const key = k.dataset.k; st[key] = key === 'inv' ? k.dataset.v === 'true' : k.dataset.v; }
      else if (r) toggle(r.dataset.id, r.dataset.nm);
      else if (a) {
        const d = a.dataset.a;
        if (d === 'dicht') { panel.style.display = 'none'; return; }
        if (d === 'uit') st.fx = st.look = 'normaal';
        if (d === 'wis') st.sel = {};
        if (d === 'alles') players().forEach(u => { st.sel[u.id] = u.name; });
        if (d === 'ik') { const me = players().find(isMe); if (me) toggle(me.id, me.name); }
      } else return;
      save(); tick(); render();
    });
    const inp = panel.querySelector('#__ied_q');
    inp.addEventListener('input', () => { q = inp.value.trim().toLowerCase(); render(); });
    ['keydown', 'keyup', 'keypress'].forEach(n => inp.addEventListener(n, e => e.stopPropagation()));
    let drag = null;
    panel.querySelector('.__ied_hdr').addEventListener('mousedown', e => {
      if (e.target.closest('[data-a]')) return;
      const b = panel.getBoundingClientRect(); drag = [e.clientX - b.left, e.clientY - b.top]; e.preventDefault();
    });
    document.addEventListener('mousemove', e => { if (drag) { panel.style.left = (e.clientX - drag[0]) + 'px'; panel.style.top = (e.clientY - drag[1]) + 'px'; } });
    document.addEventListener('mouseup', () => { drag = null; });
    render();
  }

  function toggle(id, name) { if (id in st.sel) delete st.sel[id]; else st.sel[id] = name; }

  function render() {
    panel.querySelectorAll('[data-k]').forEach(x => x.classList.toggle('on', String(st[x.dataset.k]) === x.dataset.v));
    const list = players().filter(u => !q || u.name.toLowerCase().includes(q))
      .sort((a, b) => isMe(b) - isMe(a) || a.name.localeCompare(b.name));
    const html = list.map(u => '<div class="__ied_row' + (u.id in st.sel ? ' sel' : '') + (isTarget(u) ? ' hit' : '') + '" data-id="' + esc(u.id) + '" data-nm="' + esc(u.name) + '">' +
      '<span class="__ied_box">' + (u.id in st.sel ? '&#10003;' : '') + '</span><span class="__ied_nm">' + esc(u.name) + (isMe(u) ? ' (ik)' : '') + '</span>' +
      '<span class="__ied_tag">' + (isTarget(u) ? 'doet mee' : 'niet') + '</span></div>').join('') ||
      '<div class="__ied_row">Geen spelers gevonden</div>';
    if (html !== lastList) { lastList = html; panel.querySelector('#__ied_list').innerHTML = html; }
  }

  function start() {
    if (!document.body) return setTimeout(start, 200);
    build();
    setInterval(() => { tick(); if (panel.style.display !== 'none') render(); }, 400);
  }
  window.__ghk_iedereen = { st, tick, LOOKS, get track() { return track; } };
  start();
})();

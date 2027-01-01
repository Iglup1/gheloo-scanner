// Undo and redo.
//  1. Building: at the top left, under FPS and ms, in every room where you have rights: a switch for the
//     building helps of Build Mode and one for playtest. With building on also undo, redo and more.
//     They use the hotel's own history (the one of the "kamer constructie tool"), which also works
//     while that tool is closed. Playtest takes your rights away: then only its button works.
//     Also in Sneltoetsen. Playtest and clicking through players (:ct, in every room) are in the hotel's
//     own column at the left; the magnifier is gone there (:zoom does the same) and YouTube is only
//     shown while something is on or when you have rights. Purple = on, grey = off.
//  2. The wired window: two buttons in its title bar go back and forward through what you changed in
//     that wired: options, texts, sliders, sources and the picked furni. Kept per wired until you log
//     in again, so also after Klaar. Nothing is sent before you press Klaar.
//  3. Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z), also with building off: in the wired while its window is open
//     and you changed something in it, else building. In a text you are typing (chat, note) they do what
//     they always do, until you click in the room again. Fast presses wait for their turn, none is lost.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_bouw) return;

  const UNDO = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3 2.5 6.5 6 10M2.5 6.5h7a4 4 0 0 1 0 8H7"/></svg>';
  const REDO = UNDO.replace('<path', '<path transform="matrix(-1 0 0 1 16 0)"');
  const HISTORY = 399; // OUT, string "undo" or "redo"

  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); }; // Build Mode > Opties

  // ── 1. Building ──
  function mayBuild() {
    const e = window.RoomEngine, id = e ? e.activeRoomId : -1;
    if (id == null || id === -1 || !document.querySelector('.nitro-room-chatinput-component, [class*=chat-input], .nitro-chat-input')) return false;
    try { return e._roomSessionManager.getSession(id).controllerLevel >= 1; } catch (_) { return false; }
  }
  const GAP = 120, MOST = 30; // ms between two steps, and how many can wait
  let _steps = [], _stepAt = -1e9, _stepTimer = 0;
  function nextStep() {
    _stepTimer = 0;
    const s = _steps[0];
    if (!s) return;
    if (s.room !== window.RoomEngine.activeRoomId || !mayBuild()) { _steps = []; return; }
    const left = _stepAt + GAP - performance.now();
    if (left > 0) { _stepTimer = setTimeout(nextStep, left); return; }
    _steps.shift();
    _stepAt = performance.now();
    window.sendPacket('OUT', HISTORY, '{s:"' + s.what + '"}');
    if (_steps.length) _stepTimer = setTimeout(nextStep, GAP);
  }
  window.__ghk_bouw = function(what) {
    if (!mayBuild() || _steps.length >= MOST) return;
    _steps.push({ what: what === 'redo' ? 'redo' : 'undo', room: window.RoomEngine.activeRoomId });
    if (!_stepTimer) nextStep();
  };

  const style = document.createElement('style');
  style.id = '__ghk_ongedaan_style';
  style.textContent =
    '#__ghk_ongedaan{position:fixed;left:12px;z-index:390;display:none;gap:6px}#__ghk_ongedaan.show{display:flex}' +
    '#__ghk_ongedaan button{display:flex;align-items:center;justify-content:center;width:34px;height:26px;padding:0;background:#0A0B10;color:#A6B0FF;border:1px solid #23252f;border-radius:8px;cursor:pointer}' +
    '#__ghk_ongedaan button.uit{color:#4a4c5e}#__ghk_ongedaan button:hover{background:#1c1e2a}#__ghk_ongedaan button:active{transform:translateY(1px)}' +
    '.nitro-room-tools .icon.__ghk_kolom{display:flex;align-items:center;justify-content:center;background-image:none;order:5;color:#9b9dab}' +
    // The hotel draws its own icons again now and then: fixed order. The thumb is in Kamerinfo now, see thumb()
    '.nitro-room-tools .icon-room-construction-tool{order:1}.nitro-room-tools #__me_roomtools_icon{order:2}.nitro-room-tools .icon.__ghk_play{order:3}.nitro-room-tools .icon:is(.__ghk_through,.__ghk_ruil,.__ghk_xmouse){order:4}' +
    '.nitro-room-tools .icon-like-room{display:none!important}.nitro-room-info .__ghk_duim{margin-left:6px;cursor:pointer}.nitro-room-info .__ghk_duim:hover{filter:brightness(1.15)}' +
    '.nitro-room-tools .icon.__ghk_kolom:hover{color:#eceefb}.nitro-room-tools .icon.__ghk_kolom.aan{color:#A6B0FF}.nitro-room-tools .icon.__ghk_kolom svg{width:17px;height:17px}' +
    '.nitro-room-tools :is(.icon-zoom-less,.icon-zoom-more),body.__ghk_geen_yt .nitro-room-tools .icon-youtube-display{display:none!important}' +
    // The title bar: copy and paste of the hotel, undo and redo, all in the same 24 x 24 box; the note next to the cross
    '.nitro-wired .ghk-wu,.nitro-wired .nitro-card-header .position-absolute:is(.start-1,.start-4){position:absolute;top:50%;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:5px;color:#fff;cursor:pointer}' +
    '.nitro-wired .nitro-card-header .position-absolute.start-1{left:6px!important}.nitro-wired .nitro-card-header .position-absolute.start-4{left:32px!important}' +
    '.nitro-wired .nitro-card-header .position-absolute:is(.start-1,.start-4)>div{display:flex}.nitro-wired .nitro-card-header .position-absolute:is(.start-1,.start-4):hover{background:rgba(255,255,255,.16)}.nitro-wired .nitro-card-header .position-absolute:is(.start-1,.start-4) svg{width:15px;height:15px}' +
    '.nitro-wired .ghk-wu:hover{background:rgba(255,255,255,.16)}.nitro-wired .ghk-wu.uit{opacity:.3;pointer-events:none}';
  (document.head || document.documentElement).appendChild(style);

  // Playtest: walk around in your own room without rights, a setting of the hotel. IN 406 and OUT 407 carry
  // it with two other settings of the wired window, OUT 375 asks for it
  const SVG = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';
  const POWER = SVG + '<path d="M8 2v5.500M4.600 4.300a5.300 5.300 0 1 0 6.800 0"/></svg>', PLAYER = SVG + '<circle cx="8" cy="5.200" r="2.900"/><path d="M2.600 14c.4-3 2.500-4.500 5.400-4.500s5 1.500 5.400 4.500"/></svg>';
  let _prefs = null, _asked = 0;
  // Rooms where you had rights. Kept: after a new login in playtest you have none, and the button to stop has to be there
  const HAD = '__ghk_playtest_kamers';
  let _had = new Set();
  try { _had = new Set(JSON.parse(localStorage.getItem(HAD) || '[]')); } catch (_) {}
  function had(id) {
    if (_had.has(id)) return;
    _had = new Set(Array.from(_had).slice(-99)).add(id);
    try { localStorage.setItem(HAD, JSON.stringify(Array.from(_had))); } catch (_) {}
  }
  const known = function(id) { return _had.has(id) || !!window._selfName && window.Room.ownerName === window._selfName; };
  const three = function(raw) { const v = new Uint8Array(raw); return raw.byteLength >= 9 ? [v[6], v[7], v[8]] : _prefs; };
  window._incomingManipulators.push(function(raw, id) { if (id === 406) _prefs = three(raw); });
  window._outgoingManipulators.push(function(raw, id) { if (id === 407) _prefs = three(raw); });
  const testing = function() { return !!_prefs && !!_prefs[2]; };
  const roomId = function() { const e = window.RoomEngine; return e && e.activeRoomId > 0 && window.Room ? window.Room.id : 0; };
  let _tested = 0; // when playtest was last on
  function mine() { // rights, or playtest took them
    const id = roomId();
    if (!id) return false;
    if (mayBuild()) { had(id); return true; }
    if (testing()) _tested = Date.now();
    return Date.now() - _tested < 3000 && known(id); // just stopped: the hotel gives your rights back a moment later
  }
  // Your own room by name, also when the rights are not known (yet). Playtest and YouTube do not depend on the options of Build Mode
  const own = function() { return roomId() > 0 && !!window._selfName && String(window.Room.ownerName || '').toLowerCase() === String(window._selfName).toLowerCase(); };
  function playtest() {
    if (!_prefs) { window.sendPacket('OUT', 375, ''); return; }
    window.sendPacket('OUT', 407, '{b:' + !!_prefs[0] + '}{b:' + !!_prefs[1] + '}{b:' + !_prefs[2] + '}');
  }

  // Clicking through players. The hotel only has a command for it, which switches; IN 448 says what it is now
  const THROUGH = 448, SAY = 1314;
  const GHOST = SVG + '<path d="M9.700 6.600A3.300 3.300 0 1 0 4.200 6.400M1.500 13.500c.2-2.300 1.300-3.800 3-4.400" stroke-dasharray="2 2.200"/><path d="M7.200 7.600l6.600 2.500-2.900 1.200-1.300 2.900z" fill="currentColor"/></svg>';
  let _through = false;
  // Buttons that say a command. Clicking fast never mutes you: a click only changes what you want, and the
  // command goes out when that is not what it is now, in the rhythm the hotel allows (measured 2026-12-26,
  // duw-trek.js: 500 ms, after three in a row a pause of 800). What you type yourself counts along.
  const SHORT = 500, PAUSE = 850, ANSWER = 1500, TRIES = 4;
  const _say = {
    through: { text: ':ct', is: function() { return _through; }, want: null, at: 0, tries: 0 },
    ruil: { text: ':ruil', is: function() { return _trade; }, want: null, at: 0, tries: 0 }
  };
  let _chat = { last: -1e9, streak: 0 }, _muted = 0, _mine = false, _pumping = 0;
  function said() { const t = performance.now(); _chat = { last: t, streak: t - _chat.last >= PAUSE ? 1 : _chat.streak + 1 }; }
  window.PacketStore.subscribe(function(p) {
    if (p.direction === 'OUT') { if (/^(Chat|Shout|Whisper)$/.test(p.name)) { if (_mine) _mine = false; else said(); } return; }
    if (p.name !== 'FloodControl' && p.name !== 'RemainingMutePeriod') return;
    try { const s = window.makeReader(p.raw).int(); if (s > 0) _muted = performance.now() + s * 1000 + 500; } catch (_) {}
  });
  const wished = function(s) { return s.want === null || s.want === 'other' ? s.is() : s.want; }; // shown at once
  function click(s) {
    const is = wished(s);
    s.want = is === null ? 'other' : !is; // null: not known yet, then one time the other way
    s.tries = 0;
    pump();
  }
  // Pause = trading, Delete (Suppr) = clicking through players, also while you type (like Scroll Lock for X-Mouse;
  // owner 2026-12-27). A key you chose yourself for something else stays yours.
  const HOTKEYS = { Pause: 'ruil', Delete: 'through' };
  // Delete keeps its own work: in a line with text in it, and in windows of Gheloo (WallAligner, Macro Editor, cutting a video)
  const open = function(id) { const p = document.getElementById(id); return !!p && p.getClientRects().length > 0; };
  const deletes = function(e) {
    if (e.key !== 'Delete') return false;
    const el = e.composedPath()[0], typing = !!el && /^(INPUT|TEXTAREA)$/.test(el.tagName);
    return !!el && (!!el.value || el.isContentEditable || !!(el.closest && el.closest('[id^="__"]'))) || !typing && (open('__me_panel') || open('__wa_panel'));
  };
  window.addEventListener('keydown', function(e) {
    const k = HOTKEYS[e.key] || HOTKEYS[e.code];
    if (!e.isTrusted || !k || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || !roomId() || deletes(e)) return;
    const rec = window.__ghk_opname && window.__ghk_opname.settings;
    if (rec && (rec.key === e.key || rec.recKey === e.key) || window.__st_neemt && window.__st_neemt(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) { click(_say[k]); bar(); }
  }, true);
  function answered(s) { s.at = 0; if (s.want === 'other') s.want = null; setTimeout(function() { pump(); bar(); }, 0); }
  function pump() {
    clearTimeout(_pumping);
    let again = 0;
    for (const k in _say) {
      const s = _say[k], t = performance.now();
      if (s.want === null) continue;
      if (s.at && t - s.at < ANSWER) { again = again || 100; continue; }
      s.at = 0;
      if (s.want === s.is() || s.tries >= TRIES || !roomId()) { s.want = null; continue; }
      const free = Math.max(_muted, _chat.last + (_chat.streak >= 3 ? PAUSE : SHORT));
      if (t < free) { again = Math.max(10, Math.min(again || 1e9, free - t + 5)); continue; }
      s.at = t; s.tries++;
      said();
      _mine = true;
      window.sendPacket('OUT', SAY, '{s:"' + s.text + '"}{i:0}{i:0}');
      setTimeout(function() { _mine = false; }, 60);
      again = again || 100;
    }
    if (again) _pumping = setTimeout(pump, again);
  }
  window._incomingManipulators.push(function(raw, id) {
    if (id !== THROUGH || raw.byteLength < 7) return;
    _through = !!new Uint8Array(raw)[6];
    answered(_say.through);
  });

  // Trading on or off. The command switches and the hotel says in words what it is now; at the start it is in the
  // settings of your account, that only the site itself is asked for
  const SAYS = 2704, TRADE = SVG + '<path d="M2 5.500h10.500M9.800 2.700l2.800 2.800-2.800 2.800M14 10.700H3.500M6.200 7.900l-2.800 2.800 2.800 2.800"/></svg>';
  let _trade = null, _tradeAsked = false;
  window._incomingManipulators.push(function(raw, id) {
    if (id !== SAYS || raw.byteLength < 24 || raw.byteLength > 80) return;
    const m = /Ruilen staat (aan|uit)/.exec(new TextDecoder().decode(raw));
    if (!m) return;
    _trade = m[1] === 'aan';
    answered(_say.ruil);
  });
  async function askTrade() {
    _tradeAsked = true;
    const token = localStorage.getItem('browser_token');
    if (!token) return;
    try {
      const r = await fetch('/api/auth/data', { headers: { accept: 'application/json', authorization: 'Bearer ' + token } }), d = r.ok && await r.json();
      if (!d || !d.playerSettings || String(d.username).toLowerCase() !== String(window._selfName).toLowerCase() || _trade !== null) return;
      _trade = !!d.playerSettings.allowTrade;
      bar();
    } catch (_) {}
  }
  window.__ghk_ruilStaat = function(on) { _trade = on; bar(); }; // changed in voorkeuren.js

  // YouTube of the room: IN 1112 comes when you enter and at every change. How many videos, and at the end whose list it is
  const VIDEOS = 1112;
  let _tv = { of: 0, n: 0 };
  window._incomingManipulators.push(function(raw, id) {
    if (id !== VIDEOS || raw.byteLength < 14) return;
    const v = new DataView(raw);
    _tv = { of: v.getInt32(raw.byteLength - 4), n: v.getInt32(6) };
    setTimeout(bar, 0);
  });

  // The thumb of the hotel is hidden in the column; in Kamerinfo, behind the score, one that presses it.
  // The hotel only has it while you can still vote
  function thumb() {
    const info = document.querySelector('.nitro-room-info');
    if (!info) return;
    const real = document.querySelector('.nitro-room-tools .icon-like-room'), old = info.querySelector('.__ghk_duim');
    if (!real) { if (old) old.remove(); return; }
    if (old) return;
    const row = Array.from(info.querySelectorAll('.d-flex.gap-1.align-items-center')).find(function(e) { return /^(Cijfer|Rating|Score)/.test(e.textContent); });
    if (!row) return;
    const el = document.createElement('i');
    el.className = 'icon icon-like-room flex-shrink-0 __ghk_duim';
    el.title = real.title || 'Vind ik leuk';
    el.addEventListener('click', function() { const b = document.querySelector('.nitro-room-tools .icon-like-room'); if (b) b.click(); setTimeout(thumb, 100); });
    row.appendChild(el);
  }

  const MOUSE = SVG + '<rect x="3.500" y="1.500" width="9" height="13" rx="4.500"/><path d="M8 1.500v5M3.500 6.500h9"/><path d="M7.200 2.400v3.300H4.300c0-1.900 1.200-3.100 2.900-3.300z" fill="currentColor" stroke="none"/></svg>';
  // The hotel makes its column again now and then: the buttons go back in
  function column(may) {
    const none = !may && !(_tv.n > 0 && _tv.of === roomId());
    if (document.body.classList.contains('__ghk_geen_yt') !== none) document.body.classList.toggle('__ghk_geen_yt', none);
    const box = document.querySelector('.nitro-room-tools-container .nitro-room-tools');
    if (!box) return;
    const put = function(k, html, click, is, isOn, title) {
      let el = _b[k];
      if (!el) {
        el = _b[k] = document.createElement('div');
        el.innerHTML = html;
        el.addEventListener('click', function(e) { e.stopPropagation(); click(); bar(); });
      }
      if (!is) { if (el.isConnected) el.remove(); return; }
      const name = 'cursor-pointer icon __ghk_kolom __ghk_' + k + (isOn ? ' aan' : '');
      if (el.className !== name) el.className = name;
      if (el.title !== title) el.title = title;
      if (el.parentElement !== box) box.insertBefore(el, box.querySelector('.__rh_toolbar_icon'));
    };
    const test = testing();
    put('play', PLAYER, playtest, may, test, test ? 'Playtest stoppen: je krijgt je rechten terug' : 'Playtest: speel in je kamer zonder rechten');
    const thru = wished(_say.through), swap = wished(_say.ruil);
    put('through', GHOST, function() { click(_say.through); }, roomId() > 0, thru, thru ? 'Je klikt nu door spelers heen. Klik of Suppr: weer gewoon' : 'Door spelers heen klikken (:ct). Toets: Suppr');
    const x = window.__ghk_xmouse; // settings/xmouse.js
    put('xmouse', MOUSE, function() { x.set(!x.on()); }, !!x && roomId() > 0, !!x && x.on(), x && x.on() ? 'X-Mouse staat aan: elke klik telt dubbel. Klik of Scroll Lock: uit' : 'X-Mouse: elke klik in de kamer telt dubbel (Scroll Lock)');
    if (!_tradeAsked && roomId() > 0 && window._selfName) askTrade();
    put('ruil', TRADE, function() { click(_say.ruil); }, roomId() > 0, swap === true, swap === null ? 'Ruilen aan of uit (:ruil). Toets: Pause' : swap ? 'Ruilen staat aan. Klik: niemand kan nog een ruil met je starten (:ruil). Toets: Pause' : 'Ruilen staat uit. Klik: weer aan (:ruil). Toets: Pause');
  }

  // First the switch. The rest is there once building is on
  let _bar = null, _b = {};
  function bar() {
    const build = window.__ghk_build;
    if (!_prefs && roomId() && Date.now() - _asked > 5000 && (mayBuild() || known(roomId()))) { _asked = Date.now(); window.sendPacket('OUT', 375, ''); }
    const may = mine(), shown = !!build && build.any() && may;
    if (document.body) { column(may || own()); thumb(); }
    if (!_bar) {
      if (!shown || !document.body) return;
      _bar = document.createElement('div');
      _bar.id = '__ghk_ongedaan';
      const add = function(k, html, title, click) {
        const el = document.createElement('button');
        el.type = 'button';
        el.title = title;
        el.innerHTML = html;
        el.addEventListener('click', function() { el.blur(); click(); bar(); });
        _b[k] = _bar.appendChild(el);
      };
      add('power', POWER, '', function() { window.__ghk_build.start(!window.__ghk_build.live()); });
      add('undo', UNDO, window.__ghk_invoer.tekst('Bouwen: ongedaan maken (Ctrl+Z)'), function() { window.__ghk_bouw('undo'); });
      add('redo', REDO, window.__ghk_invoer.tekst('Bouwen: opnieuw doen (Ctrl+Y)'), function() { window.__ghk_bouw('redo'); });
      add('log', '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.3 1.6"/></svg>', 'Geschiedenis van deze kamer', function() { window.__ghk_build.open('log'); });
      add('groups', '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M8 1.500 14 5 8 8.500 2 5zM2 8l6 3.500L14 8M2 11l6 3.500 6-3.500"/></svg>', 'Groepen van meubels', function() { if (window.__ghk_groepen) window.__ghk_groepen.toggle(); });
      add('axes', '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9V2M6 4l2-2 2 2M8 9l5.500 3.500M13.700 10v2.700H11M8 9l-5.500 3.500M2.300 10v2.700H5"/></svg>', '', function() { window.__ghk_build.set(['assen'], !on('assen')); });
      _b.axes.id = '__ghk_assen_knop';
      document.body.appendChild(_bar);
    }
    _bar.classList.toggle('show', shown);
    if (shown) {
      const live = build.live(), test = testing(), show = function(k, is) { const d = is ? '' : 'none'; if (_b[k].style.display !== d) _b[k].style.display = d; };
      _b.power.classList.toggle('uit', !live);
      _b.power.disabled = test;
      _b.power.title = test ? 'Stop eerst playtest om te bouwen' : live ? 'Bouwen staat aan. Klik: uit' : 'Bouwen aanzetten: snelbalk, assen, groepen en de rest';
      show('undo', on('pijlen')); show('redo', on('pijlen')); show('log', live); show('groups', on('groepen')); show('axes', live);
      _b.log.classList.toggle('uit', !build.logOpen()); // grey: that window is closed
      _b.groups.classList.toggle('uit', !window.__ghk_groepen || !window.__ghk_groepen.isOpen());
      const is = on('assen');
      _b.axes.classList.toggle('uit', !is);
      _b.axes.title = window.__ghk_invoer.tekst('Assen: middelste muisknop op een meubel (') + (is ? 'aan' : 'uit') + ')';
    }
    const top = window.__ghk_fpsOverlayOn || window.__ghk_pingOverlayOn ? '46px' : '12px';
    if (_bar.style.top !== top) _bar.style.top = top;
    if (window.__ghk_undoOn !== shown) { window.__ghk_undoOn = shown; if (window.__ghk_updatePillsWrapPos) window.__ghk_updatePillsWrapPos(); }
  }

  // ── 2. The wired window ──
  const STABLE_MS = 450, MAX = 60;
  const _history = new Map(); // wired id -> { list: [state as text], at }
  let _last = '', _since = 0, _busy = false, _held = false;
  window.addEventListener('mousedown', function() { _held = true; }, true);
  window.addEventListener('mouseup', function() { _held = false; }, true);

  const setter = function(el, prop) { return Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), prop).set; };
  function press(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }
  // The window shows a click a moment later
  async function changed(done) { for (let i = 0; i < 12 && !done(); i++) await wait(i < 4 ? 0 : 10); }
  // Everything you can change in the window, from top to bottom: { kind, value, set(value) }
  function controls() {
    const area = document.querySelector('.nitro-wired .content-area'), out = [];
    if (!area) return out;
    area.querySelectorAll('input, select, textarea, .nitro-slider, .wired-button').forEach(function(el) {
      if (el.closest('.ghk-wk')) return;
      if (el.matches('input[type=radio], input[type=checkbox]')) {
        out.push({ kind: el.type, value: el.checked, set: function(v) { if (el.checked !== v && (v || el.type === 'checkbox')) el.click(); } });
      } else if (el.matches('input, textarea, select')) {
        out.push({ kind: 'text', value: el.value, set: function(v) { setter(el, 'value').call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); } });
      } else if (el.matches('.nitro-slider')) {
        const now = function() { const t = el.querySelector('.thumb'); return t ? +t.getAttribute('aria-valuenow') : 0; };
        out.push({ kind: 'slider', value: now(), set: async function(v) {
          for (let i = 0; i < 500 && now() !== v; i++) {
            const was = now(), b = was < v ? el.nextElementSibling : el.previousElementSibling, arrow = b && b.querySelector('svg');
            if (!arrow) return;
            press(arrow);
            await changed(function() { return now() !== was; });
            if (now() === was || (was < v) !== (now() < v) && now() !== v) return;
          }
        } });
      } else {
        // Arrow, name, arrow: where the wired gets its furni or users from
        const label = el.nextElementSibling, next = label && label.nextElementSibling;
        if (!label || !next || label.matches('.nitro-slider') || !next.matches('.wired-button')) return;
        out.push({ kind: 'source', value: label.textContent, set: async function(v) {
          // The client makes this row again at every step: look it up each time
          const nr = out.findIndex(function(c) { return c.el === el; });
          const row = function() { const c = controls()[nr]; return c && c.kind === 'source' ? c : null; };
          for (let i = 0, c = row(); i < 40 && c && c.value !== v; i++, c = row()) {
            const was = c.value;
            press(c.next.querySelector('svg'));
            await changed(function() { const n = row(); return !n || n.value !== was; });
          }
        }, el: el, next: next });
      }
    });
    return out;
  }
  function read() { return JSON.stringify({ c: controls().map(function(c) { return [c.kind, c.value]; }), p: window.__ghk_wired.picks() }); }
  const wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  async function restore(id, text) {
    const want = JSON.parse(text);
    // An option can bring other options along, hence more than one round
    for (let round = 0; round < 4 && window.__ghk_wired.box() === id && read() !== text; round++) {
      for (let i = 0; i < want.c.length; i++) {
        const c = controls()[i], w = want.c[i];
        if (!c || c.kind !== w[0] || c.value === w[1]) continue;
        await c.set(w[1]);
        await wait(15);
        if (window.__ghk_wired.box() !== id) return;
      }
      const have = window.__ghk_wired.picks();
      have.filter(function(p) { return want.p.indexOf(p) === -1; }).concat(want.p.filter(function(p) { return have.indexOf(p) === -1; })).forEach(window.__ghk_wired.toggle);
      await wait(40);
    }
  }
  let _todo = []; // pressed while a step was still being put back
  async function go(by) {
    const id = window.__ghk_wired.box(), h = _history.get(id);
    if (_busy) { if (_todo.length < 20) _todo.push({ id: id, by: by }); return; }
    if (!h) return;
    _busy = true;
    try {
      remember(id, h, read()); // what changed just now
      const to = h.at + by;
      if (h.list[to] === undefined) return;
      h.at = to;
      await restore(id, h.list[to]);
      if (window.__ghk_wired.box() === id) h.list[to] = read(); // a furni that is gone cannot come back
      _last = '';
    } finally {
      _busy = false; buttons();
      const n = _todo.shift();
      if (n && n.id === window.__ghk_wired.box()) go(n.by); else _todo = [];
    }
  }
  // Nothing was changed in this wired: then the keys are for building
  function untouched(id) { const h = _history.get(id); return !_busy && (!h || h.list.length < 2 && h.list[0] === read()); }
  function remember(id, h, now) {
    if (h.list[h.at] === now) return;
    h.list.length = h.at + 1;
    h.list.push(now);
    if (h.list.length > MAX) h.list.shift();
    h.at = h.list.length - 1;
  }
  function buttons() {
    const w = document.querySelector('.nitro-wired'), head = w && w.querySelector('.nitro-card-header > *');
    if (!head) return;
    if (!on('wiredundo')) { head.querySelectorAll('.ghk-wu').forEach(function(b) { b.remove(); }); return; }
    const h = _history.get(window.__ghk_wired.box());
    [['undo', UNDO, window.__ghk_invoer.tekst('Ongedaan maken (Ctrl+Z)'), 60, -1], ['redo', REDO, window.__ghk_invoer.tekst('Opnieuw doen (Ctrl+Y)'), 86, 1]].forEach(function(b) {
      let el = head.querySelector('.ghk-wu.' + b[0]);
      if (!el) {
        el = document.createElement('div');
        el.className = 'ghk-wu ' + b[0];
        el.style.left = b[3] + 'px';
        el.title = b[2];
        el.innerHTML = b[1];
        el.addEventListener('mousedown', function(e) { e.stopPropagation(); });
        el.addEventListener('click', function() { go(b[4]); });
        head.appendChild(el);
      }
      el.classList.toggle('uit', !h || h.list[h.at + b[4]] === undefined);
    });
  }
  let _open = 0;
  function watch() {
    const id = window.__ghk_wired ? window.__ghk_wired.box() : 0;
    if (!id) { _open = 0; return; }
    buttons();
    if (_busy || _held) return;
    const now = read(), key = id + now;
    if (key !== _last) { _last = key; _since = performance.now(); return; }
    if (performance.now() - _since < STABLE_MS) return;
    let h = _history.get(id);
    if (!h) _history.set(id, h = { list: [now], at: 0 });
    else if (_open !== id) {
      // Opened again: after Annuleren the wired stands at an earlier step
      const at = h.list.lastIndexOf(now);
      if (at !== -1) h.at = at; else { h.at = h.list.length - 1; remember(id, h, now); }
    } else remember(id, h, now);
    _open = id;
    buttons();
  }
  // ── 3. Keys ──
  let _pressed = 0;
  // What you did last: typed something, or clicked in the room
  let _typedAt = 0, _clickAt = 0;
  window.addEventListener('input', function(e) { if (e.isTrusted) _typedAt = performance.now(); }, true);
  window.addEventListener('mousedown', function(e) { const el = e.composedPath()[0]; if (el && el.tagName === 'CANVAS') _clickAt = performance.now(); }, true);
  const OWN = ['__wa_panel', '__me_panel']; // Gheloo windows with their own undo
  window.addEventListener('keydown', function(e) {
    if (!e.ctrlKey && !e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(), by = k === 'z' ? (e.shiftKey ? 1 : -1) : k === 'y' && !e.shiftKey ? 1 : 0;
    if (!by || !on('toetsen')) return;
    const el = e.composedPath()[0], typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName || '') && !/^(radio|checkbox|range|button)$/.test(el.type));
    let wired = window.__ghk_wired && window.__ghk_wired.box();
    if (wired && !(typing && el.closest('.nitro-wired')) && untouched(wired)) wired = 0;
    if (typing && !(wired && el.closest('.nitro-wired')) && !(_clickAt > _typedAt && !el.closest('.nitro-wired'))) {
      // The chat line is nearly always the active field: empty means you are not typing
      if (el.value !== '' || !el.closest('.nitro-room-chatinput-component, [class*=chat-input]')) return;
    }
    if (e.composedPath().some(function(p) { return OWN.indexOf(p.id) !== -1; })) return;
    const drawing = document.getElementById('__wa_panel'); // wall art: also draws over the room
    if (!wired && drawing && drawing.isConnected && drawing.style.display !== 'none') return;
    if (!wired && (!mayBuild() || document.querySelector('.nitro-avatar-editor'))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat && performance.now() - _pressed < 120) return; // key held down
    _pressed = performance.now();
    if (wired && on('wiredundo')) go(by); else window.__ghk_bouw(by < 0 ? 'undo' : 'redo');
  }, true);

  setInterval(watch, 150);
  setInterval(bar, 300);
  if (window.__ghk_onDom) window.__ghk_onDom(bar);
})();

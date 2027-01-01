// Bouwhoogte, staat en richting (:bh, :bs, :bd) as three switches in the Snelbalk.
// The commands and the hotel's "kamer constructie tool" are the same thing on the server (measured
// 2026-12-26): one packet sets all three, without a message in the chat. So this follows whatever you
// do: a switch here, the tool itself, or typing :bh 2 (read from the hotel's answer).
//  - click the letters = on/off, - and + or the mouse wheel = the value (Shift = 0.1 higher or lower)
//  - with a wall furni on the mouse these do nothing; then there are two fields instead: the
//    space between two pieces in pixels when you paint a wall with Ctrl (0 = against each other), and
//    the layer: higher = more to the front, for placing and for moving. It starts at 0 after a login
//  - after going to another room the values are sent again, so the bar is always right
//  - plaats-fix.js draws the preview at that height, in that direction
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_bouwstand) return;

  const TOOL = 397, FIELDS = 'bibibibibbbbbbbiiiibbbb';
  // at: place of the on/off field, the value is the next one
  const KINDS = [
    { k: 'h', at: 0, cmd: 'bh', name: 'Bouwhoogte', word: 'bouwhoogte', step: 1, min: -25, max: 63, first: 1 },
    { k: 's', at: 4, cmd: 'bs', name: 'Staat', word: 'staat', step: 1, min: 0, max: 999, first: 1 },
    { k: 'd', at: 6, cmd: 'bd', name: 'Richting', word: 'draaipositie', step: 2, min: 0, max: 7, first: 2 }
  ];
  const _all = FIELDS.split('').map(function() { return 0; }); // the tool as it is set now
  const _value = { h: 1, s: 1, d: 2 };                         // also remembered while off
  try { Object.assign(_value, JSON.parse(localStorage.getItem('__ghk_bouwstand') || '{}')); } catch (_) {}
  let _wallKind = 0, _tilesUntil = -1e9;
  let _mine = false, _wall = false, _forced = null;
  const WALLS = [
    { k: 'g', name: 'Tussenruimte', min: -64, max: 320, title: 'Pixels tussen twee stuks bij inkleuren met Ctrl + slepen\n0 = tegen elkaar, onder 0 = over elkaar\nWordt per muurmeubel onthouden' },
    { k: 'l', name: 'Laag', min: -40, max: 40, title: 'Wat ligt ervoor? Hoger = verder naar voren, ook voor meubels langs\n0 = gewoon op de muur' }
  ];
  _value.g = +_value.g || 0;
  _value.m = _value.m && typeof _value.m === 'object' ? _value.m : {}; // the space last used with each wall furni: type id -> pixels
  _value.l = 0;
  _value.o = false; // wall furni anywhere: always off after a login
  _value.k = _value.k === 'l' ? 'l' : 'r';
  _value.c = !!_value.c; // corners of a slanting path

  const live = function() { return !window.__ghk_build || window.__ghk_build.live(); };
  const isOn = function(kind) { return !!_all[kind.at]; };
  const round = function(v) { return Math.round(v * 100) / 100; };
  function send() {
    try { localStorage.setItem('__ghk_bouwstand', JSON.stringify(_value)); } catch (_) {}
    const now = _all.slice();
    if (_forced !== null) { now[0] = 1; now[1] = _forced; }
    packet(now);
    draw();
  }
  const _sent = [-1e9, -1e9]; // the last two times: the server ignores a third one within some 150 ms
  function packet(now) {
    let i = -1;
    _sent.shift(); _sent.push(performance.now());
    _mine = true;
    try { window.sendPacket('OUT', TOOL, FIELDS.replace(/./g, function(f) { i++; return '{' + f + ':' + now[i] + '}'; })); } finally { _mine = false; }
  }
  function set(kind, on, value) {
    if (value !== undefined && !isNaN(value)) _value[kind.k] = Math.max(kind.min, Math.min(kind.max, kind.k === 'h' ? round(value) : Math.round(value)));
    _all[kind.at] = on ? 1 : 0;
    _all[kind.at + 1] = on ? (kind.k === 'h' ? Math.round(_value.h * 100) : _value[kind.k]) : 0;
    send();
  }

  // ── Following the tool and the commands ──
  window._outgoingManipulators.push(function(raw, id) {
    if (id !== TOOL || _mine || window.__ghk_build && window.__ghk_build.working && window.__ghk_build.working()) return;
    const r = window.makeReader(raw), copying = performance.now() < _tilesUntil;
    try { for (let i = 0; i < FIELDS.length; i++) if (i === 19 || i === 20) { const v = r.bool() ? 1 : 0; if (!copying) _all[i] = v; } else _all[i] = FIELDS[i] === 'b' ? (r.bool() ? 1 : 0) : r.int(); } catch (_) { return; }
    KINDS.forEach(function(k) { if (isOn(k)) _value[k.k] = k.k === 'h' ? _all[k.at + 1] / 100 : _all[k.at + 1]; });
    draw();
  });
  window.onPacket('Whisper', function(p) {
    if (!p.raw || p.raw.byteLength > 600) return;
    const m = /Custom (bouwhoogte|staat|draaipositie) is (?:veranderd naar: (-?[\d.]+)!|uitgeschakeld)/.exec(new TextDecoder().decode(p.raw));
    if (!m) return;
    const kind = KINDS.find(function(k) { return k.word === m[1]; });
    _all[kind.at] = m[2] === undefined ? 0 : 1;
    if (m[2] !== undefined) _value[kind.k] = +m[2];
    _all[kind.at + 1] = m[2] === undefined ? 0 : kind.k === 'h' ? Math.round(m[2] * 100) : +m[2];
    draw();
  });
  let _room = 0;
  setInterval(function() {
    const id = window.Room && window.Room.id;
    if (!id || id === _room) return;
    const was = _room;
    _room = id;
    if (was && KINDS.some(isOn)) setTimeout(send, 1500);
  }, 1000);

  // ── The switches ──
  const style = document.createElement('style');
  style.textContent =
    '.__bs_rij{display:flex;gap:4px}.__bs{display:flex;align-items:center;flex:1;height:24px;border-radius:7px;background:#1c1e2a;overflow:hidden}' +
    '#__sb_balk .__bs button{width:22px;height:24px;border-radius:0;background:transparent;color:#82849a;font-size:13px}#__sb_balk .__bs button:hover{background:#23252f;color:#eceefb}' +
    '#__sb_balk .__bs button.naam{width:32px;font-size:11px;font-weight:600}.__bs input{flex:1;width:34px;min-width:0;height:24px;padding:0;border:0;outline:0;background:transparent;color:#82849a;font:inherit;text-align:center}' +
    '#__sb_balk .__bs.muur{}.__bs.muur span{padding-left:9px;white-space:nowrap}' +
    '#__sb_balk button.__bs_kies{flex:none;width:auto;height:24px;padding:0 9px;color:#82849a;font-size:11px;font-weight:600}#__sb_balk button.__bs_kies.aan{background:#6c7cff;color:#fff;box-shadow:none}' +
    '.__bs_pad{display:none;flex:1;align-items:center;justify-content:center;gap:5px;height:24px;color:#82849a}.__bs_rij.pad>*{display:none!important}.__bs_rij.pad>.__bs_pad{display:flex!important}#__sb_balk .__bs_pad button{width:auto;height:24px;gap:6px;padding:0 9px;font-size:11px;font-weight:600;color:#82849a}#__sb_balk .__bs_pad button.aan{background:#6c7cff;color:#fff;box-shadow:none}' +
    '#__sb_balk .__bs.aan button.naam{background:#6c7cff;color:#fff}.__bs.aan input{color:#eceefb;font-weight:600}.__bs input:focus{background:#0a0b10}';
  (document.head || document.documentElement).appendChild(style);
  const _row = document.createElement('div');
  _row.className = '__bs_rij';
  KINDS.forEach(function(kind) {
    const box = document.createElement('div'), input = document.createElement('input');
    const button = function(cls, text, title, click) { const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = text; b.title = title; b.addEventListener('click', function(e) { b.blur(); click(e); }); return b; };
    const by = function(n, e) { const v = _value[kind.k] + n * (kind.k === 'h' && e.shiftKey ? 0.1 : kind.step); set(kind, true, kind.k === 'd' ? (v + 8) % 8 : v); }; // the direction goes round
    box.className = '__bs';
    input.type = 'text';
    input.inputMode = 'decimal';
    input.maxLength = 6;
    input.title = kind.name + (kind.k === 'h' ? ' boven de vloer' : kind.k === 'd' ? ' (0 tot 7)' : '') + window.__ghk_invoer.tekst('\nMuiswiel: hoger of lager') + (kind.k === 'h' ? ', met Shift per 0.1' : '');
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { input.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') input.blur(); }); }); // hotel hotkeys
    input.addEventListener('focus', function() { input.select(); });
    input.addEventListener('change', function() { const v = parseFloat(input.value.replace(',', '.')); if (isNaN(v)) draw(); else set(kind, true, v); });
    input.addEventListener('blur', function() { setTimeout(draw, 0); });
    box.addEventListener('wheel', function(e) { e.preventDefault(); const d = e.deltaY || e.deltaX; if (d) by(d < 0 ? 1 : -1, e); }, { passive: false }); // with Shift the wheel goes sideways
    box.append(button('naam', kind.cmd, kind.name + ' aan of uit (:' + kind.cmd + ')', function() { set(kind, !isOn(kind)); }),
      button('', '−', 'Lager', function(e) { by(-1, e); }), input, button('', '+', 'Hoger', function(e) { by(1, e); }));
    kind.box = box;
    kind.input = input;
    _row.appendChild(box);
  });
  const _path = document.createElement('div');
  const _store = function() { try { localStorage.setItem('__ghk_bouwstand', JSON.stringify(_value)); } catch (_) {} };
  WALLS.forEach(function(f) {
    const box = document.createElement('div'), i = document.createElement('input'), name = document.createElement('span');
    const put = function(v) { if (!isNaN(v)) _value[f.k] = Math.max(f.min, Math.min(f.max, Math.round(v))); if (f.k === 'g' && _wallKind) _value.m[_wallKind] = _value.g; _store(); draw(); };
    const b = function(text, n) { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.addEventListener('click', function(e) { x.blur(); put(_value[f.k] + n * (e.shiftKey ? 10 : 1)); }); return x; };
    box.className = '__bs muur ' + f.k;
    box.title = window.__ghk_invoer.tekst(f.title + '\nMuiswiel: 1 meer of minder, met Shift 10');
    name.textContent = f.name;
    i.type = 'text'; i.inputMode = 'numeric'; i.maxLength = 4;
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { i.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') i.blur(); }); });
    i.addEventListener('focus', function() { i.select(); });
    i.addEventListener('change', function() { put(parseInt(i.value, 10)); });
    box.addEventListener('wheel', function(e) { e.preventDefault(); const d = e.deltaY || e.deltaX; if (d) put(_value[f.k] + (d < 0 ? 1 : -1) * (e.shiftKey ? 10 : 1)); }, { passive: false });
    box.append(name, b('−', -1), i, b('+', 1));
    f.box = box;
    f.input = i;
    _row.appendChild(box);
  });
  // While Shift is down with a furni on the mouse this comes in the place of the switches
  _path.className = '__bs_pad';
  const tiles = function(all) { // three steps of a slanting path, with or without the tiles beside it
    const at = all ? [[0, 2], [1, 2], [0, 1], [1, 1], [2, 1], [1, 0], [2, 0]] : [[0, 2], [1, 1], [2, 0]];
    return '<svg viewBox="0 0 30 16" width="30" height="16" fill="currentColor">' + at.map(function(t) { const x = 15 + (t[0] - t[1]) * 5, y = 2.700 + (t[0] + t[1]) * 2.700; return '<path d="M' + x + ' ' + (y - 2.300) + 'l4.300 2.300-4.300 2.300-4.300-2.300z"/>'; }).join('') + '</svg>';
  };
  const _ways = [false, true].map(function(all) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = tiles(all) + '<span>' + (all ? 'Met hoeken' : 'Zonder hoeken') + '</span>';
    b.title = (all ? 'Een schuin pad wordt dicht: ook de tegels ernaast' : 'Een schuin pad raakt elkaar alleen met de punten') + '\nMuiswiel of toets H wisselt';
    b.addEventListener('click', function() { b.blur(); corners(all); });
    return b;
  });
  const _label = document.createElement('span');
  _label.textContent = 'Schuin pad (scrol):';
  _path.append(_label, _ways[0], _ways[1]);
  let _shift = false;
  ['keydown', 'keyup'].forEach(function(t) { window.addEventListener(t, function(e) { if (e.key === 'Shift') { _shift = t === 'keydown'; way(); } }, true); });
  window.addEventListener('blur', function() { _shift = false; way(); });
  // Only with a floor furni really on the mouse: piece() also counts the ones still under way or refused
  function way() {
    const p = window.__ghk_plaatsen, is = _shift && !!p && p.holding() && !!p.piece() && !p.wall() && (!window.__ghk_build || window.__ghk_build.on('pad'));
    _row.classList.toggle('pad', is);
  }
  setInterval(function() { if (_shift || _row.classList.contains('pad')) way(); }, 150); // the last one placed with Shift still down
  const corners = function(is) {
    if (is === undefined) return _value.c;
    _value.c = !!is;
    _store();
    draw();
    if (window.__ghk_plaatsen) window.__ghk_plaatsen.redraw();
  };
  _row.appendChild(_path);
  const _any = document.createElement('button'), _side = document.createElement('button');
  _any.type = _side.type = 'button';
  _any.className = _side.className = '__bs_kies';
  _any.textContent = 'Overal';
  _any.title = 'Muurmeubels overal zetten: op de vloer, in de lucht en buiten de kamer\nUit = alleen op een muur, zoals het hotel';
  _any.addEventListener('click', function() { _any.blur(); _value.o = !_value.o; draw(); });
  _side.title = 'Welke kant het meubel op kijkt';
  _side.addEventListener('click', function() { _side.blur(); _value.k = _value.k === 'l' ? 'r' : 'l'; _store(); draw(); });
  const _pile = document.createElement('button');
  _pile.type = 'button';
  _pile.className = '__bs_kies';
  _pile.textContent = 'Furni stackable';
  _pile.title = 'Elk meubel kan op elk ander meubel, ook waar het hotel dat niet toelaat\nDe bouwhoogte gaat per stuk vanzelf goed. Staat bh aan, dan geldt die hoogte';
  _pile.addEventListener('click', function() { _pile.blur(); _value.p = !_value.p; _store(); draw(); });
  const _keep = document.createElement('button');
  _keep.type = 'button';
  _keep.className = '__bs_kies';
  _keep.textContent = 'Hoogte houden';
  _keep.title = 'Een meubel dat je verplaatst of draait blijft op zijn hoogte\nUit = het springt bovenop wat er al staat, zoals het hotel';
  _keep.addEventListener('click', function() { _keep.blur(); _value.z = !_value.z; _store(); draw(); });
  _row.append(_pile, _keep, _any, _side);
  function draw() {
    _pile.style.display = _wall ? 'none' : '';
    _pile.classList.toggle('aan', !!_value.p);
    _keep.style.display = _wall ? 'none' : '';
    _keep.classList.toggle('aan', !!_value.z);
    _any.style.display = _wall ? '' : 'none';
    _side.style.display = _wall && _value.o ? '' : 'none';
    _any.classList.toggle('aan', _value.o);
    _side.textContent = _value.k === 'l' ? '◣ Links' : 'Rechts ◢';
    _ways.forEach(function(b, i) { b.classList.toggle('aan', _value.c === !!i); });
    KINDS.forEach(function(k) { k.box.style.display = _wall ? 'none' : ''; });
    WALLS.forEach(function(f) {
      f.box.style.display = _wall ? '' : 'none';
      f.box.classList.toggle('aan', _value[f.k] !== 0);
      if (document.activeElement !== f.input) f.input.value = _value[f.k];
    });
    KINDS.forEach(function(k) {
      k.box.classList.toggle('aan', isOn(k));
      if (document.activeElement !== k.input) k.input.value = _value[k.k];
    });
  }
  draw();

  // Another wall furni on the mouse: its own space back
  function ownGap() {
    const p = window.__ghk_plaatsen, kind = p ? p.wallKind() : 0;
    if (!kind || kind === _wallKind) return;
    _wallKind = kind;
    _value.g = +_value.m[kind] || 0;
    draw();
  }
  // One tool for everybody: placing, moving along the axes, copying and putting back all set it. Who is busy with it
  // has the turn, or a piece lands on the height of another one. A turn that is not renewed ends by itself
  const TURN_MS = 8000;
  let _turn = '', _turnAt = -1e9, _quiet = 0;
  window.__ghk_bouwstand = {
    row: _row,
    claim: function(who) { const t = performance.now(); if (_turn && _turn !== who && t - _turnAt < TURN_MS) return false; _turn = who; _turnAt = t; return true; },
    release: function(who) { if (_turn === who) _turn = ''; },
    // For one piece of a tower: this height above the floor; null = the player's own setting again
    // again: also when it was sent already, for when the server may have missed it
    force: function(h, again) { const v = h === null ? null : Math.round(h * 100); if (v === _forced && !again) return; _forced = v; clearTimeout(_quiet); const quiet = v === null ? this.wait() : 0; if (quiet) _quiet = setTimeout(function() { if (_forced === null) send(); }, quiet); else send(); },
    wait: function() { return Math.max(0, Math.ceil(_sent[0] + 220 - performance.now())); }, // this long until the server listens to the next one
    // The tile tools of the same packet: select a tile, copy it. tiles(false, false) = the player's setting again
    // Never left on: with the copy tool on, every click in the room places one more
    tiles: function(select, copy) { clearTimeout(_quiet); /* or it would switch the copy tool off halfway */ _tilesUntil = performance.now() + 5000; if (!select && !copy) { _forced = null; _all[19] = _all[20] = 0; send(); } else packet(_all.map(function(v, i) { return i === 19 ? +select : i === 20 ? +copy : 0; })); },
    forced: function() { return _forced === null ? null : _forced / 100; },
    // Building is switched off: nothing of this stays behind
    off: function() { _value.o = false; _value.l = 0; if (KINDS.some(isOn)) { KINDS.forEach(function(k) { _all[k.at] = _all[k.at + 1] = 0; }); send(); } else draw(); },
    keep: function() { return !!_value.z && live(); }, // moving and turning leave the height as it is
    corners: corners, // on or off; with a value: set it
    pile: function() { return !!_value.p && !isOn(KINDS[0]) && live(); }, // everything can stand on everything
    anywhere: function() { return _value.o && live() ? _value.k : ''; }, // 'l' or 'r', the way it looks; '' = walls only
    gap: function() { ownGap(); return _value.g; },
    layer: function(k) { if (k !== undefined && k !== _value.l) { _value.l = k; draw(); } return _value.l; }, // with a number: set it
    wall: function(is) { if (is) ownGap(); if (is !== _wall) { _wall = is; draw(); } },
    any: function() { return KINDS.some(isOn); },
    // The value, or null when it is off
    get: function(k) { const kind = KINDS.find(function(x) { return x.k === k; }); return isOn(kind) ? _value[k] : null; }
  };
})();

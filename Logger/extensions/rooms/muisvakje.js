// Muisvakje: the square under your mouse in a room, in your own colour, filled in, and on top of the furni.
// Interaction > Mouse > Klikeffect, tab Muisvakje. Only on your screen. It stays the square of the hotel itself (object -2, 'tile_cursor'):
// only the picture and the depth it asks for are changed, so where it is and what a click does stays the same.
// While you press the mouse button the square is pushed in (smaller) or filled from the middle, or nothing: your choice (owner, 2026-12-27).
// That also works on the white square of the hotel, and it stays on the tile you clicked when your mouse is already gone.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('klikeffect')) return; // hidden in the menu = off
  if (window.__ghk_vakje) return;
  const KEY = '__ghk_muisvakje', FRONT = 100000; // depth: nothing in a room comes near this
  const COLOURS = [['#ffffff', 'Wit'], ['#ffd23f', 'Goud'], ['#ff9f40', 'Oranje'], ['#ff5a4f', 'Rood'], ['#ff6fae', 'Roze'], ['#9a7cff', 'Paars'], ['#5cc8ff', 'Blauw'], ['#5fd97a', 'Groen'], ['#111111', 'Zwart']];
  const CLICKS = [['druk', 'Indrukken'], ['vul', 'Opvullen'], ['geen', 'Geen']];
  const _set = { on: false, kleur: '#ffffff', vol: true, door: 75, boven: true, klik: 'druk' }; // door: how see-through the inside is, in %
  try {
    const was = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    ['on', 'vol', 'boven'].forEach(function(k) { if (typeof was[k] === 'boolean') _set[k] = was[k]; });
    if (/^#[0-9a-f]{6}$/i.test(was.kleur)) _set.kleur = was.kleur;
    if (CLICKS.some(function(c) { return c[0] === was.klik; })) _set.klik = was.klik; else if (was.druk === false) _set.klik = 'geen';
    if (was.door >= 0 && was.door <= 100) _set.door = was.door;
  } catch (_) {}

  // ── The picture: that of the hotel, white becomes your colour ──
  let _made = new Map(); // texture of the hotel -> ours, for every step of being pushed in
  let _step = 0; // 0 = at rest
  const DEEP = { druk: 4, vul: 6 };
  function paint(tex) {
    const had = _made.get(tex) || [];
    if (had[_step]) return had[_step];
    _made.set(tex, had);
    const base = tex.baseTexture, src = base && base.resource && base.resource.source, f = tex._frame, r = base && base.resolution || 1;
    if (!src || !tex.valid || tex.trim || tex.rotate) return tex;
    const w = Math.round(f.width * r), h = Math.round(f.height * r), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    c.width = w; c.height = h;
    g.drawImage(src, f.x * r, f.y * r, w, h, 0, 0, w, h);
    const fill = _set.klik === 'vul' ? _step / DEEP.vul : 0, s = fill ? 0 : Math.round(_step * r), rest = _set.on && _set.vol ? 1 - _set.door / 100 : 0, img = g.getImageData(0, 0, w, h), d = img.data, own = [1, 3, 5].map(function(i) { return parseInt((_set.on ? _set.kleur : '#ffffff').substr(i, 2), 16); }), a = Math.min(1, rest + (fill ? 0 : _step * 0.07));
    // An inside that is nearly full already gets another shade, or you would see nothing
    const to = own[0] + own[1] + own[2] > 480 ? 0 : 255, full = rest > 0.6 ? own.map(function(v) { return v + (to - v) * 0.35; }) : own, strong = Math.max(rest, 0.8);
    // Smaller: the upper half goes down and the lower half up, so the slanting lines stay as sharp as they are
    let wide = 0, top = 0, end = 0, half = 0;
    if (s || fill) {
      const was = d.slice(), row = w * 4; // the widest rows are the middle; there is a shadow below, so it is not half the picture
      for (let y = 0; y < h; y++) {
        let first = -1, last = -1;
        for (let x = 0; x < w; x++) if (was[y * row + x * 4 + 3] > 200) { if (first < 0) first = x; last = x; }
        const n = first < 0 ? 0 : last - first + 1;
        if (n && !half) half = y + 1; // the first row, for now
        if (n > wide) { wide = n; top = y; }
        if (n && n === wide) end = y;
      }
      const mid = (top + end + 1) / 2;
      half = mid - half + 1;
      if (s) for (let y = 0; y < h; y++) {
        const from = y < mid ? y - s : y + s;
        if (from >= 0 && from < h) d.set(was.subarray(from * row, (from + 1) * row), y * row); else d.fill(0, y * row, (y + 1) * row);
      }
    }
    for (let y = 0; y < h; y++) {
      let first = -1, last = -1;
      for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 200) { if (first < 0) first = x; last = x; }
      if (s && first >= 0) for (let x = 0; x < w; x++) if (x < first - 2 * r || x > last + 2 * r) d[(y * w + x) * 4 + 3] = 0; // shadow that sticks out at the corners
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, over = d[i + 3] / 255, inside = x > first && x < last, lit = inside && fill && Math.abs(x + 0.5 - w / 2) / (wide / 2) + Math.abs(y + 0.5 - (top + end + 1) / 2) / half <= fill, under = inside ? (lit ? strong : a) * (1 - over) : 0, all = over + under;
        if (!all) continue;
        for (let k = 0; k < 3; k++) d[i + k] = (d[i + k] * own[k] / 255 * over + (lit ? full : own)[k] * under) / all;
        d[i + 3] = all * 255;
      }
    }
    g.putImageData(img, 0, 0);
    const out = tex.constructor.from(c, { scaleMode: base.scaleMode, resolution: r });
    had[_step] = out;
    return out;
  }
  let _v = null, _id = '';
  function hook() {
    const e = window.RoomEngine, o = e && e.activeRoomId > 0 && e.getRoomObjectCursor && e.getRoomObjectCursor(e.activeRoomId), v = o && o.visualization;
    if (!v || v.__ghk_vk || typeof v.getAsset !== 'function' || typeof v.getLayerZOffset !== 'function') return;
    v.__ghk_vk = true;
    _v = v;
    _id = String(o.instanceId);
    const asset = v.getAsset, depth = v.getLayerZOffset;
    v.getAsset = function() {
      const a = asset.apply(this, arguments);
      if (!_set.on && !_step || !a || !a.texture) return a;
      try { return Object.create(a, { texture: { value: paint(a.texture) } }); } catch (_) { return a; }
    };
    v.getLayerZOffset = function() { return depth.apply(this, arguments) - (_set.on && _set.boven ? FRONT : 0); };
    // Mouse moves on while the click still shows: the square follows a moment later
    const tell = o.processUpdateMessage;
    o.processUpdateMessage = function(m) {
      if (_hold) { _late.push(function() { tell.call(o, m); }); return; }
      return tell.apply(this, arguments);
    };
    again();
  }
  function again() { // draw it anew with what you chose
    try { if (_v && _v._scale && _v.object) { _v.updateSprites(_v._scale, true, 0); _v.updateSpriteCounter++; } } catch (_) {}
  }
  setInterval(hook, 500);

  // ── A click ── at once, at least a moment, then back
  let _down = null, _until = 0, _timer = 0, _hold = false, _late = [];
  function move() {
    _timer = 0;
    const to = _down || performance.now() < _until ? DEEP[_set.klik] || 0 : 0;
    if (_step !== to) { _step = to > _step ? Math.min(to, _step + 2) : _step - 1; again(); }
    if (!_step && !to) { _hold = false; _late.splice(0).forEach(function(go) { go(); }); }
    if (_step || _down) _timer = setTimeout(move, 24);
  }
  window.addEventListener('mousedown', function(e) {
    if (!e.isTrusted || e.button !== 0 || _set.klik === 'geen' || !e.target || e.target.tagName !== 'CANVAS') return;
    _down = { x: e.clientX, y: e.clientY };
    _hold = false;
    _until = performance.now() + 110;
    if (!_timer) move();
  }, true);
  window.addEventListener('mousemove', function(e) {
    if (!e.isTrusted || !_timer) return;
    _hold = true;
    if (_down && (!e.buttons || Math.hypot(e.clientX - _down.x, e.clientY - _down.y) > 4)) _down = null; // moving the room
  }, true);
  window.addEventListener('mouseup', function(e) { if (e.isTrusted) _down = null; }, true);
  window.addEventListener('blur', function() { _down = null; });

  function save() {
    const old = _made;
    _made = new Map();
    try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {}
    again();
    old.forEach(function(all) { setTimeout(function() { all.forEach(function(ours) { ours.destroy(true); }); }, 1000); }); // not while it is still being drawn
  }

  // ── The window ──
  let panel = null, body = null, look = null;
  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function knob(on, title, click) {
    const b = el('button', '__vk_sw' + (on ? ' aan' : ''));
    b.type = 'button'; b.title = title;
    b.setAttribute('role', 'switch'); b.setAttribute('aria-label', title); b.setAttribute('aria-checked', String(!!on));
    b.addEventListener('click', click);
    return b;
  }
  function change(k, v) { _set[k] = v; _set.on = true; save(); show(); }
  function show() {
    const sw = panel.querySelector('.__vk_aan .__vk_sw');
    sw.classList.toggle('aan', _set.on);
    sw.setAttribute('aria-checked', String(_set.on));
    look.setAttribute('stroke', _set.on ? _set.kleur : '#ffffff');
    look.setAttribute('fill', _set.kleur);
    look.setAttribute('fill-opacity', _set.on && _set.vol ? 1 - _set.door / 100 : 0);
  }
  function line(name, on, title, k) {
    const row = el('div', '__vk_kop');
    row.append(el('span', '', name), knob(on, title, function() { change(k, !_set[k]); draw(); }));
    return row;
  }
  function draw() {
    if (!body) return;
    show();
    body.textContent = '';
    const row = el('div', '__vk_kleuren'), known = COLOURS.some(function(c) { return c[0] === _set.kleur; });
    COLOURS.forEach(function(c) {
      const b = el('button', '__vk_kleur' + (_set.kleur === c[0] ? ' aan' : ''));
      b.type = 'button'; b.title = c[1]; b.setAttribute('aria-label', c[1]); b.style.background = c[0];
      b.addEventListener('click', function() { change('kleur', c[0]); draw(); });
      row.appendChild(b);
    });
    const own = el('label', '__vk_kleur __vk_eigen' + (known ? '' : ' aan')), pick = el('input');
    own.title = 'Eigen kleur';
    if (!known) own.style.background = _set.kleur;
    pick.type = 'color'; pick.value = _set.kleur; pick.setAttribute('aria-label', 'Eigen kleur');
    pick.addEventListener('input', function() { change('kleur', pick.value); });
    pick.addEventListener('change', draw);
    own.appendChild(pick);
    row.appendChild(own);
    const head = el('div', '__vk_kop');
    head.appendChild(el('span', '', 'Kleur'));
    body.append(head, row, line('Opvullen', _set.vol, 'De binnenkant van het vakje ook kleuren', 'vol'));
    if (_set.vol) {
      const r = el('label', '__vk_rij'), i = el('input'), n = el('b', '', _set.door + '%');
      i.type = 'range'; i.min = 0; i.max = 100; i.step = 5; i.value = _set.door;
      i.addEventListener('input', function() { change('door', +i.value); n.textContent = i.value + '%'; });
      r.append(el('span', '', 'Doorzichtig'), i, n);
      body.appendChild(r);
    }
    body.appendChild(line('Altijd bovenop', _set.boven, 'Het vakje ook door meubels heen tonen', 'boven'));
    const title = el('div', '__vk_kop'), picks = el('div', '__vk_klik');
    title.appendChild(el('span', '', 'Bij klik'));
    CLICKS.forEach(function(c) {
      const b = el('button', '__ke_soort' + (_set.klik === c[0] ? ' aan' : ''), c[1]);
      b.type = 'button'; b.setAttribute('aria-pressed', String(_set.klik === c[0]));
      b.addEventListener('click', function() { _set.klik = c[0]; save(); draw(); }); // also on the square of the hotel, so it does not turn yours on
      picks.appendChild(b);
    });
    body.append(title, picks);
  }
  // The tab in the window of Klikeffect (settings/klikeffect.js)
  function inhoud() {
    if (panel) return panel;
    const style = el('style');
    style.textContent =
      '.__vk_sw{position:relative;flex-shrink:0;width:34px;height:18px;padding:0;border:0;border-radius:9px;background:#2a2c38;cursor:pointer}.__vk_sw:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .12s}.__vk_sw.aan{background:#6C7CFF}.__vk_sw.aan:after{transform:translateX(16px)}' +
      '.__vk_klik{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;padding-top:4px}.__vk_beeld{display:flex;justify-content:center;margin:12px 14px 0;padding:14px;border-radius:10px;background:#1c1e2a}.__vk_lijst{padding:2px 14px 14px}.__vk_paneel .__vk_aan{padding:12px 14px 0}' +
      '.__vk_kop{display:flex;align-items:center;justify-content:space-between;padding:12px 0 4px;font-weight:600}' +
      '.__vk_rij{display:flex;align-items:center;gap:10px;padding:4px 0;color:#82849a}.__vk_rij input{flex:1;min-width:0;accent-color:#6C7CFF;cursor:pointer}.__vk_rij b{width:38px;text-align:right;font-weight:500;color:#eceefb}' +
      '.__vk_kleuren{display:flex;justify-content:space-between;padding:8px 0 4px}.__vk_kleur{position:relative;width:21px;height:21px;padding:0;border:0;border-radius:6px;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)}.__vk_kleur.aan{outline:2px solid #6C7CFF;outline-offset:2px}' +
      '.__vk_eigen{background:conic-gradient(#ff5a4f,#ffd23f,#5fd97a,#5cc8ff,#6c7cff,#ff6fae,#ff5a4f)}.__vk_eigen input{position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;opacity:0;cursor:pointer}' +
      '.__vk_paneel button:focus-visible{outline:2px solid #6C7CFF;outline-offset:2px}';
    document.head.appendChild(style);
    panel = el('div', '__vk_paneel');
    const top = el('div', '__vk_kop __vk_aan'), field = el('div', '__vk_beeld');
    top.append(el('span', '', 'Eigen muisvakje'), knob(_set.on, 'Muisvakje aan of uit', function() { window.__ghk_vakje.set(!_set.on); }));
    field.innerHTML = '<svg width="132" height="70" viewBox="0 0 132 70" aria-hidden="true"><path d="M66 5L126 35 66 65 6 35z" stroke-width="7"/></svg>';
    look = field.querySelector('path');
    body = el('div', '__vk_lijst');
    panel.append(top, field, body);
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { panel.addEventListener(t, function(e) { e.stopPropagation(); }); });
    draw();
    return panel;
  }
  window.__ghk_vakje = {
    on: function() { return _set.on; },
    set: function(is) { _set.on = !!is; save(); draw(); },
    inhoud: inhoud,
    naam: function() { return _set.on || _step ? _id : ''; } // settings/opname.js leaves it out of the video
  };
})();

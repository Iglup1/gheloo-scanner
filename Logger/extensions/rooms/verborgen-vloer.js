// Verborgen vloer (Interaction > Mouse): walk where a room hides its floor (the area hider of the hotel, conf_area_hide).
// The server still lets you walk there, but the hotel draws no floor, so there is nothing to click on. While this is on:
//  - a click on such a tile walks to it, and the square under your mouse shows there too (owner, 2026-12-27)
//  - "Tegels": the hidden tiles get a thin outline, drawn behind all furni. Only on your screen, not in your video
// A tile where walking is blocked as well stays blocked: the server decides. Tiles without any floor are left out.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('verborgenvloer')) return; // hidden in the menu = off
  if (window.__ghk_vloer) return;
  const KEY = '__ghk_verborgen_vloer';
  const _set = { on: false, tegels: true };
  try { const was = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; ['on', 'tegels'].forEach(function(k) { if (typeof was[k] === 'boolean') _set[k] = was[k]; }); } catch (_) {}

  const engine = function() { return window.RoomEngine; };
  let _room = 0, _sig = '', _tiles = new Map(), _heights = [], _version = 0; // "x,y" -> height of the floor there

  // ── Which tiles ── the hotel keeps every hidden area as a hole in the floor
  function scan() {
    const e = engine(), id = e && e.activeRoomId;
    if (!_set.on || !(id > 0)) { if (_tiles.size) { _tiles = new Map(); _version++; } _sig = ''; return; }
    const own = e.getRoomObject(id, -1, 0), parser = own && own.logic && own.logic._planeParser, map = e.getFurnitureStackingHeightMap(id), floor = e.getLegacyWallGeometry(id);
    if (!parser || !parser._floorHoles || !map || !floor) return;
    const holes = Array.from(parser._floorHoles.values()).map(function(h) { return { x: h.x, y: h.y, w: h.width, h: h.height, not: !!h.invert }; });
    const sig = id + JSON.stringify(holes) + map.width + 'x' + map.height;
    if (sig === _sig) return;
    _sig = sig; _room = id; _tiles = new Map(); _version++;
    if (holes.length) for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
      if (!map._isRoomTile[y * map.width + x]) continue;
      if (holes.some(function(h) { return (x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h) !== h.not; })) _tiles.set(x + ',' + y, floor.getHeight(x, y));
    }
    _heights = Array.from(new Set(_tiles.values()));
  }

  // ── Places ── screen = o + x·X + y·Y + z·Z, in the pixels of the room
  function view(cv) {
    const e = engine(), g = cv._geometry, c = e.getRoomObjectCursor(e.activeRoomId), loc = c && c.getLocation();
    if (!g || !loc) return null;
    const p = function(x, y, z) { return g.getScreenPoint(Object.create(loc, { x: { value: x }, y: { value: y }, z: { value: z } })); };
    const o = p(0, 0, 0), a = p(1, 0, 0), b = p(0, 1, 0), d = p(0, 0, 1);
    return { o: [o.x + cv._width / 2, o.y + cv._height / 2], x: [a.x - o.x, a.y - o.y], y: [b.x - o.x, b.y - o.y], z: [d.x - o.x, d.y - o.y] };
  }
  // The hidden tile under this point of the canvas; the one in front when there are more
  function tileAt(cv, px, py) {
    const v = _tiles.size && _room === engine().activeRoomId ? view(cv) : null;
    if (!v) return null;
    const det = v.x[0] * v.y[1] - v.y[0] * v.x[1];
    let best = null;
    _heights.forEach(function(z) {
      const dx = px - v.o[0] - z * v.z[0], dy = py - v.o[1] - z * v.z[1], x = Math.round((dx * v.y[1] - v.y[0] * dy) / det), y = Math.round((v.x[0] * dy - dx * v.x[1]) / det);
      if (_tiles.get(x + ',' + y) === z && (!best || x + y > best.x + best.y)) best = { x: x, y: y, z: z };
    });
    return best;
  }

  // ── The mouse ──
  let _walked = false, _mine = false, _n = 0;
  const busy = function(e) { try { return !!e.getSelectedRoomObjectData(e.activeRoomId); } catch (_) { return false; } }; // a furni on your mouse
  function onPlayer(cv, x, y) { // a click on a player is for that player
    const e = engine(), names = new Set((e.getRoomObjects(e.activeRoomId, 100) || []).map(function(o) { return String(o.instanceId); }));
    for (let i = cv._activeSpriteCount - 1; i >= 0; i--) {
      const s = cv.getExtendedSprite(i);
      if (s && names.has(String(s.name)) && !s.skipMouseHandling && s.containsPixelPerfectPoint({ x: x - s.x, y: y - s.y })) return true;
    }
    return false;
  }
  function square(t, seen) { // the hotel's own square under the mouse
    const e = engine(), h = e._roomObjectEventHandler, o = e.getRoomObjectCursor(e.activeRoomId), m = o && h.handleMouseOverTile({ tileXAsInt: t.x, tileYAsInt: t.y, tileZAsInt: t.z, eventId: 'ghk_vloer_' + ++_n }, e.activeRoomId);
    if (!m) return;
    o.processUpdateMessage(seen ? m : Object.create(m, { visible: { value: false } }));
  }
  function hook(cv) {
    const h = engine()._roomObjectEventHandler;
    if (h && !h.__ghk_vl) {
      h.__ghk_vl = true;
      const walk = h.sendWalkUpdate;
      h.sendWalkUpdate = function() { _walked = true; return walk.apply(this, arguments); };
    }
    if (cv.__ghk_vl || typeof cv.checkMouseHits !== 'function') return;
    cv.__ghk_vl = true;
    const check = cv.checkMouseHits, draw = cv.render;
    cv.checkMouseHits = function(x, y, type, alt, ctrl, shift) {
      const e = engine(), kind = String(type), move = /move/i.test(kind), click = /click/i.test(kind) && !/double/i.test(kind);
      let t = null;
      try { t = _set.on && _tiles.size && (move || click) && !busy(e) ? tileAt(this, x, y) : null; } catch (_) {}
      if (move && _mine && (!t || t.x !== _mine.x || t.y !== _mine.y)) { try { if (!t) square(_mine, false); } catch (_) {} _mine = false; }
      _walked = false;
      const out = check.apply(this, arguments);
      try {
        if (t && move) { // a moment later: the hotel first puts its square away, because it finds no floor
          _mine = t;
          Promise.resolve().then(function() { if (_mine === t) try { square(t, true); } catch (_) {} });
        }
        if (t && click && !_walked && !alt && !ctrl && !shift && !busy(e) && !onPlayer(this, x, y)) e._roomObjectEventHandler.onRoomObjectTileMouseEvent(e.activeRoomId, { tileXAsInt: t.x, tileYAsInt: t.y });
      } catch (_) {}
      return out;
    };
    cv.render = function() {
      const out = draw.apply(this, arguments);
      try { place(this); } catch (_) {}
      return out;
    };
  }

  // ── The outlines ── one small picture for all tiles, in a layer before the furni
  let _layer = null, _drawn = '', _pixi = null;
  function pixi(cv) {
    if (_pixi) return _pixi;
    for (let i = 0; i < cv._activeSpriteCount; i++) {
      const s = cv.getExtendedSprite(i), T = s && s.texture && s.texture.constructor;
      if (!T || !T.from || !s.texture.baseTexture.resource) continue;
      const Sprite = Object.getPrototypeOf(s.constructor);
      return _pixi = { Sprite: Sprite, Container: Object.getPrototypeOf(Sprite), Texture: T };
    }
    return null;
  }
  function picture(v) {
    const w = Math.abs(v.x[0]) + Math.abs(v.y[0]), h = Math.abs(v.x[1]) + Math.abs(v.y[1]), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.ceil(w) + 2; c.height = Math.ceil(h) + 2;
    const d = g.createImageData(c.width, c.height);
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const far = (1 - Math.abs(x + 0.5 - c.width / 2) / (w / 2) - Math.abs(y + 0.5 - c.height / 2) / (h / 2)) * h / 2;
      if (far < 0) continue;
      const i = (y * c.width + x) * 4;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = 255;
      d.data[i + 3] = far < 1 ? 105 : 16;
    }
    g.putImageData(d, 0, 0);
    return c;
  }
  function place(cv) {
    const v = _set.on && _set.tegels && _tiles.size && _room === engine().activeRoomId ? view(cv) : null, P = v && pixi(cv);
    if (!P) { if (_layer && !_layer.destroyed && _layer.visible) { _layer.visible = false; cv._canvasUpdated = true; } return; }
    if (!_layer || _layer.destroyed || _layer.parent !== cv._master) {
      _layer = new P.Container();
      _layer.__ghk = true;
      cv._master.addChildAt(_layer, cv._master.children.indexOf(cv._display));
      _drawn = '';
    }
    const look = _version + '|' + [v.o, v.x, v.y, v.z].join();
    if (!_layer.visible) cv._canvasUpdated = true;
    _layer.visible = true;
    _layer.position.set(cv.screenOffsetX, cv.screenOffsetY);
    _layer.scale.set(cv.scale);
    if (look === _drawn) return;
    _drawn = look;
    const c = picture(v), tex = P.Texture.from(c), old = _layer.children[0] && _layer.children[0].texture;
    tex.baseTexture.scaleMode = 0;
    let n = 0;
    _tiles.forEach(function(z, k) {
      const p = k.split(','), s = _layer.children[n] || _layer.addChild(new P.Sprite());
      n++;
      s.texture = tex; s.visible = true;
      s.position.set(Math.round(v.o[0] + p[0] * v.x[0] + p[1] * v.y[0] + z * v.z[0] - c.width / 2), Math.round(v.o[1] + p[0] * v.x[1] + p[1] * v.y[1] + z * v.z[1] - c.height / 2));
    });
    for (let i = _layer.children.length - 1; i >= n; i--) _layer.removeChildAt(i).destroy();
    if (old) old.destroy(true);
    cv._canvasUpdated = true;
  }

  function tick() {
    const e = engine(), cv = e && e.activeRoomId > 0 && e.getRoomInstanceRenderingCanvas(e.activeRoomId, 1);
    if (cv && _set.on) hook(cv);
    try { scan(); } catch (_) {}
  }
  setInterval(tick, 500);
  function show() {
    if (!window.Gheloo || !window.Gheloo.setActive) return;
    window.Gheloo.setActive('verborgenvloer', _set.on);
    window.Gheloo.setActive('verborgenvloer_tegels', _set.tegels);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {} show(); tick(); }
  window.__ghk_vloer = {
    on: function() { return _set.on; },
    set: function(on) { _set.on = !!on; save(); },
    tegels: function(on) { if (on === undefined) return _set.tegels; _set.tegels = !!on; save(); },
    lijst: function() { return Array.from(_tiles.keys()); }
  };
  if (window.__ghk_ready) window.__ghk_ready(show); else show();
})();

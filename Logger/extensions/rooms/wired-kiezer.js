// Wired: easier picking of furni (Build Mode).
//  - The picked furni get a pulsing aura in your theme colour instead of the client's flat grey
//    paint. What stands in front of a piece also covers its aura. The wired box you are editing is
//    gold (cyan when your theme is yellow), so you see it apart from what you picked.
//  - Under "Kies Meubi [2/20]": "Toon meubels" first shows all picked furni at once, the rest turns
//    see-through and the aura shines through everything; the arrows then go one by one. "Zelfde
//    soort" lights up only the picked furni of one kind (type id), with how many you picked and how
//    many of them the room has; with several kinds picked the arrows go to the next kind. "Haal weg"
//    takes these out, "Wis alles" can be taken back with "Zet terug".
//  - "Alleen deze stapel" (button in the title bar, wired-notities.js): the wired boxes on other tiles
//    turn see-through and a click goes through them to the stack of the box that is open. Where
//    nothing of the stack is under the mouse the others can still be clicked.
//  - The extra settings ("Geavanceerde instellingen") are always open, and the blue of the slider
//    follows your theme colour.
// Picking goes through the client's own click on a furni, so Klaar saves exactly what you see.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_wiredkiezer) return;
  window.__ghk_wiredkiezer = true;

  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); }; // Build Mode > Opties
  const FLOOR = 10, WALL = 20, CANVAS = 1;
  const ALPHA = 'furniture_alpha_multiplier', FADE = 0.28;
  const PULSE_MS = 1700;
  const MANY = 60; // more pieces than this share one aura

  const _picked = new Set();  // furni ids in the order you picked them
  let _box = 0;               // id of the wired box that is open
  let _mode = '';             // '' = off, 'all' = the picked furni, 'same' = the picked furni of one kind
  let _focus = 0;             // the one that is shown now; 0 = all of them together
  let _kind = 0, _same = new Set(); // mode 'same': the type id and the picked furni of it
  let _hint = 0;              // until when the panel says that you have to pick something first
  let _faded = null;          // Map(room object -> its own alpha) while _mode is on
  let _alone = false;         // "Alleen deze stapel"
  let _undo = null;           // what "Wis alles" took out
  let _zone = null;           // in the area of the open wired (wired-gebied.js): Set of ids
  let _gone = new Set(), _goneNames = new Set(); // hidden groups (groepen.js): category + ':' + id, and the names of their sprites
  let _sel = null;            // chosen for the axes (assen.js): { ids: Set, category, hide }
  let _point = 0, _pointed = 0; // a furni another tool points at, until this time

  const engine = function() { return window.RoomEngine; };
  const room = function() { const e = engine(); return e ? e.activeRoomId : -1; };
  const object = function(id) { return engine().getRoomObject(room(), id, FLOOR); };
  const item = function(id) { return window.Room && window.Room.floorItems && window.Room.floorItems[id]; };
  const isWired = function(f) { return !!f && /^wf_/.test(f.classname || ''); };
  // All wired boxes on the tile of this one, the highest first
  function stackOf(id) {
    const f = item(id);
    return f ? Object.values(window.Room.floorItems).filter(function(i) { return i.x === f.x && i.y === f.y && isWired(i); })
      .sort(function(a, b) { return b.z - a.z || b.id - a.id; }).map(function(i) { return i.id; }) : [];
  }
  const wiredWindow = function() { return document.querySelector('.nitro-wired'); };

  // ── The aura ──
  const FRAG = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;
uniform vec4 inputClamp;
uniform vec3 glow;
uniform float strength;
uniform float fill;
uniform float size;
float solid(vec2 o) {
  return smoothstep(0.35, 0.65, texture2D(uSampler, clamp(vTextureCoord + o * inputSize.zw, inputClamp.xy, inputClamp.zw)).a);
}
void main(void) {
  float own = solid(vec2(0.0));
  // From the furni outwards: a white edge, a full band of colour, a wide glow that fades out
  float edge = 0.0, band = 0.0, halo = 0.0;
  for (int i = 0; i < 16; i++) {
    float t = float(i) * 0.3926991;
    vec2 d = vec2(cos(t), sin(t));
    edge = max(edge, solid(d * 1.6));
    band = max(band, solid(d * 4.4));
    halo += solid(d * 5.0 * size) * 0.34 + solid(d * 9.0 * size) * 0.28 + solid(d * 13.0 * size) * 0.22 + solid(d * 17.0 * size) * 0.16;
  }
  halo = min(1.0, halo / 16.0 * 3.0);
  float a = mix(max(max(edge, band), halo * 0.95) * strength, fill, own);
  vec3 c = mix(glow, vec3(1.0), edge * (1.0 - own) * 0.85);
  gl_FragColor = vec4(c * a, a);
}`;
  let _layer = null, _canvas = null, _Sprite = null, _Filter = null;
  const _auras = new Map(); // key -> { box: container, filter }

  function color() {
    const c = window.__ghk_hoofdkleur || [236, 0.9, 0.7];
    const h = c[0], s = c[1] < 0.12 ? 0 : Math.max(0.95, c[1]), l = 0.64, a = s * Math.min(l, 1 - l);
    return [0, 8, 4].map(function(n) { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); });
  }
  function editing() { // gold, or cyan next to a theme that looks like it
    const h = (window.__ghk_hoofdkleur || [236])[0];
    return h > 5 && h < 90 ? [0.1, 0.85, 1] : [1, 0.72, 0.08];
  }
  function aura(key) {
    let a = _auras.get(key);
    if (a) return a;
    // whole: the aura and, on top, what stands in front of the furni: that rubs the aura out. The
    // empty filter gives the two their own picture, else the room itself would be rubbed out.
    a = { whole: new _canvas._display.constructor(), box: new _canvas._display.constructor(), front: new _canvas._display.constructor(), filter: new _Filter(undefined, FRAG, { glow: new Float32Array(3), strength: 0, fill: 0, size: 1 }) };
    a.filter.padding = 26;
    a.box.filters = [a.filter];
    a.whole.addChild(a.box, a.front);
    a.whole.filters = [new _Filter()];
    a.whole.filterArea = new (_canvas._master.filterArea.constructor)(0, 0, 1, 1);
    _layer.addChild(a.whole);
    _auras.set(key, a);
    return a;
  }
  function dropLayer() {
    _auras.clear();
    if (_layer) try { if (_layer.parent) _layer.parent.removeChild(_layer); _layer.destroy({ children: true }); } catch (_) {}
    _layer = null;
  }
  // Copies the sprites of one room object, as the client has just drawn them
  function mirror(a, obj, from) {
    const cached = obj && _canvas._objectCache.getObjectCache(obj.instanceId);
    const list = cached ? cached.sprites : null, n = list ? list.spriteCount : 0;
    for (let i = 0; i < n; i++) {
      const at = list.getSprite(i), s = at && at.sprite;
      if (!s || !s.texture || s.blendMode === 1) continue; // blendMode 1: light, has no outline
      copyOf(a.box, from, s, at);
      a.z = from ? Math.min(a.z, at.z) : at.z;
      from++;
    }
    return from;
  }
  function copyOf(parent, i, s, at) {
    let copy = parent.children[i];
    if (!copy) copy = parent.addChild(new _Sprite(s.texture));
    else if (copy.texture !== s.texture) copy.texture = s.texture;
    copy.visible = true;
    copy.x = at.x; copy.y = at.y;
    copy.scale.set(s.flipH ? -1 : 1, s.flipV ? -1 : 1);
    return copy;
  }
  function hideFrom(parent, i) { for (; i < parent.children.length; i++) parent.children[i].visible = false; }
  // The place of every aura on the screen, and what covers it
  function cover(used) {
    const REACH = 26, scale = _layer.scale.x || 1, auras = [];
    used.forEach(function(n, key) {
      const a = _auras.get(key);
      if (!n) return;
      let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
      for (let i = 0; i < n; i++) {
        const c = a.box.children[i], w = c.texture.width, h = c.texture.height;
        x1 = Math.min(x1, c.scale.x < 0 ? c.x - w : c.x); x2 = Math.max(x2, c.scale.x < 0 ? c.x : c.x + w);
        y1 = Math.min(y1, c.scale.y < 0 ? c.y - h : c.y); y2 = Math.max(y2, c.scale.y < 0 ? c.y : c.y + h);
      }
      const m = REACH / scale, area = a.whole.filterArea;
      a.x1 = x1 - m; a.y1 = y1 - m; a.x2 = x2 + m; a.y2 = y2 + m; a.n = 0;
      area.x = Math.floor(_layer.x + a.x1 * scale); area.y = Math.floor(_layer.y + a.y1 * scale);
      area.width = Math.ceil((a.x2 - a.x1) * scale) + 1; area.height = Math.ceil((a.y2 - a.y1) * scale) + 1;
      auras.push(a);
    });
    if (!_mode) {
      // Smaller z = drawn later = in front
      const far = auras.reduce(function(m, a) { return Math.max(m, a.z); }, -Infinity);
      const sprites = _canvas._sortableSprites;
      for (let k = sprites.length - 1; k >= 0; k--) {
        const at = sprites[k], s = at.sprite;
        if (at.z >= far) break;
        if (!s || !s.texture || !s.visible || s.blendMode === 1) continue;
        const w = s.texture.width, h = s.texture.height;
        const x1 = s.flipH ? at.x - w : at.x, y1 = s.flipV ? at.y - h : at.y;
        for (let i = 0; i < auras.length; i++) {
          const a = auras[i];
          if (at.z >= a.z || x1 > a.x2 || y1 > a.y2 || x1 + w < a.x1 || y1 + h < a.y1) continue;
          const c = copyOf(a.front, a.n++, s, at);
          c.blendMode = 26; // ERASE
          c.alpha = s.alpha / 255;
        }
      }
    }
    auras.forEach(function(a) { hideFrom(a.front, a.n); });
  }
  function draw() {
    if (_point && performance.now() > _pointed) _point = 0;
    const glow = on('gloed'), lit = _mode === 'same' ? _same : _zone && !_mode ? _zone : _picked;
    const sel = _sel && !wiredWindow() ? _sel : null;
    if (!sel && (!glow && !_mode && !_point || !_picked.size && !_zone && !_box && !_point && !_mode)) { if (_layer) dropLayer(); return; }
    const display = _canvas._display, master = _canvas._master;
    if (!display || !master || !display.children.length) return;
    if (!_layer || _layer.parent !== master) {
      dropLayer();
      _Sprite = Object.getPrototypeOf(display.children[0].constructor);
      _Filter = Object.getPrototypeOf(window.__gh_FurniSelect._selectionShader.constructor);
      _layer = new display.constructor();
      _layer.__ghk = true;
      _layer.interactiveChildren = false;
      master.addChildAt(_layer, master.getChildIndex(display) + 1);
    }
    _layer.position.set(display.x, display.y);
    _layer.scale.set(display.scale.x, display.scale.y);

    const wave = 0.5 - 0.5 * Math.cos(performance.now() / PULSE_MS * 2 * Math.PI), main = color(), used = new Map();
    const add = function(key, id, glow, strength, fill, category) {
      const a = aura(key);
      a.filter.uniforms.glow = glow;
      a.filter.uniforms.strength = strength;
      a.filter.uniforms.fill = fill;
      a.filter.uniforms.size = 0.75 + 0.45 * wave;
      used.set(key, mirror(a, category ? engine().getRoomObject(room(), id, category) : object(id), used.get(key) || 0));
    };
    if (glow || _mode) lit.forEach(function(id) {
      if (id === _focus) return;
      add(lit.size > MANY ? 'all' : id, id, main, _focus ? 0.45 : 1, _focus ? 0.12 : 0.32 + 0.33 * wave);
    });
    if (glow && _box && !lit.has(_box)) add('box', _box, editing(), 1, 0.5 + 0.1 * wave); // the box you are editing: another colour, and steadier than the picked furni
    if (sel) sel.ids.forEach(function(id) { add(sel.ids.size > MANY ? 'keuze' : 'k' + id, id, main, 1, 0.12 + 0.12 * wave, sel.category); });
    if (_point) add('point', _point, [1, 1, 1], 0.4 + 0.6 * wave, 0.35 * wave);
    if (_focus) add('focus', _focus, main.map(function(v) { return v + (1 - v) * 0.35 * wave; }), 1, 0.05 + 0.3 * wave);
    _auras.forEach(function(a, key) {
      const n = used.get(key) || 0;
      if (!n) { _layer.removeChild(a.whole); a.whole.destroy({ children: true }); _auras.delete(key); return; }
      hideFrom(a.box, n);
    });
    cover(used);
    _canvas._canvasUpdated = true;
  }

  // ── Previous / next: the rest see-through, the view on that piece ──
  function fade() {
    const e = engine(), here = !_mode && _alone && _box && on('stapels') ? item(_box) : null;
    const sel = !_mode && !here && _sel && _sel.hide && !wiredWindow() ? _sel : null;
    const some = !!(_mode || here || sel);
    _goneNames = new Set();
    if (!some && !_gone.size) {
      if (_faded) _faded.forEach(function(own, obj) { if (obj.model) obj.model.setValue(ALPHA, own); });
      _faded = null;
      return;
    }
    if (!_faded) _faded = new Map();
    [FLOOR, WALL].forEach(function(cat) {
      e.getRoomObjects(room(), cat).forEach(function(obj) {
        if (!obj.model) return;
        const f = here && cat === FLOOR && item(obj.id), gone = _gone.size > 0 && _gone.has(cat + ':' + obj.id);
        if (gone) _goneNames.add(String(obj.instanceId));
        const shown = gone ? false : !some ? true : sel ? cat === sel.category && sel.ids.has(obj.id) : here ? !isWired(f) || f.x === here.x && f.y === here.y : cat === FLOOR && (_focus ? obj.id === _focus : (_mode === 'same' ? _same : _picked).has(obj.id));
        const to = gone ? 0 : sel ? 0.25 : here ? 0.22 : FADE;
        if (_faded.has(obj) && !shown) { const v = _faded.get(obj) * to; if (obj.model.getValue(ALPHA) !== v) obj.model.setValue(ALPHA, v); return; }
        if (shown) {
          if (_faded.has(obj)) { obj.model.setValue(ALPHA, _faded.get(obj)); _faded.delete(obj); }
        } else if (!_faded.has(obj)) {
          const v = obj.model.getValue(ALPHA), own = typeof v === 'number' && !isNaN(v) ? v : 1;
          _faded.set(obj, own);
          obj.model.setValue(ALPHA, own * to);
        }
      });
    });
  }
  // A click or mouse move where the stack is: only the stack gets it
  function hits(own) {
    return function(x, y) {
      if (_goneNames.size) { // a click goes through what is hidden
        const all = this.getExtendedSprite;
        this.getExtendedSprite = function(i) { const s = all.call(this, i); return s && _goneNames.has(s.name) ? null : s; };
        try { return stacked.apply(this, arguments); } finally { delete this.getExtendedSprite; }
      }
      return stacked.apply(this, arguments);
    };
    function stacked(x, y) {
      if (!_alone || _mode || !_box || !on('stapels') || !wiredWindow()) return own.apply(this, arguments);
      const mine = new Set(stackOf(_box).map(object).filter(Boolean).map(function(o) { return String(o.instanceId); }));
      const get = this.getExtendedSprite, Point = this._mouseLocation.constructor;
      let hit = false;
      for (let i = this._activeSpriteCount - 1; i >= 0 && !hit; i--) {
        const s = get.call(this, i);
        hit = !!s && mine.has(s.name) && !s.skipMouseHandling && s.containsPixelPerfectPoint(new Point(x - s.x, y - s.y));
      }
      if (!hit) return own.apply(this, arguments);
      const had = Object.prototype.hasOwnProperty.call(this, 'getExtendedSprite');
      this.getExtendedSprite = function(i) { const s = get.call(this, i); return s && mine.has(s.name) ? s : null; };
      try { return own.apply(this, arguments); } finally { if (had) this.getExtendedSprite = get; else delete this.getExtendedSprite; }
    }
  }
  let _glide = 0;
  // Where a furni is on the screen, and whether a place there is free of windows
  function spot(id) {
    const obj = object(id), canvas = engine().getRoomInstanceRenderingCanvas(room(), CANVAS);
    const p = obj && canvas && canvas.geometry.getScreenPoint(obj.getLocation());
    if (!p) return null;
    const scale = canvas.scale, w = canvas.width / scale, h = canvas.height / scale;
    const px = p.x * scale + canvas.width / 2, py = p.y * scale + canvas.height / 2; // without the offset
    return { canvas: canvas, scale: scale, w: w, h: h, px: px, py: py, x: px + canvas.screenOffsetX, y: py + canvas.screenOffsetY, free: function(x, y) {
      const el = x > w * 0.08 && x < w * 0.92 && y > h * 0.12 && y < h * 0.85 && document.elementFromPoint(x, y);
      return !!el && el.tagName === 'CANVAS';
    } };
  }
  function look(id) {
    const e = engine(), at = spot(id);
    if (!at || at.free(at.x, at.y)) return;
    const canvas = at.canvas, scale = at.scale, w = at.w, h = at.h, px = at.px, py = at.py, free = at.free;
    const from = [canvas.screenOffsetX, canvas.screenOffsetY];
    const place = [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.75]].find(function(s) { return free(w * s[0], h * s[1]); }) || [0.5, 0.5];
    const to = [Math.round(w * place[0] - px), Math.round(h * place[1] - py)];
    const data = e.getRoomInstanceData(room()), cam = data && data.roomCamera, mine = ++_glide, start = performance.now(), rid = room();
    (function step() {
      if (mine !== _glide || room() !== rid) return;
      const t = Math.min(1, (performance.now() - start) / 260), k = 1 - Math.pow(1 - t, 3);
      const x = Math.round(from[0] + (to[0] - from[0]) * k), y = Math.round(from[1] + (to[1] - from[1]) * k);
      // The client's own camera only works at scale 1; it must not pull the view back
      if (cam && scale === 1) { cam._targetLoc = null; cam.resetLocation({ x: -x, y: -y, z: 0 }); }
      e.setRoomInstanceRenderingCanvasOffset(rid, CANVAS, { x: x, y: y });
      if (t < 1) requestAnimationFrame(step);
    })();
  }
  const inView = function(id) { const s = spot(id); return !!s && s.free(s.x, s.y); };
  // id: in mode 'all' the furni to show or 0 for all of them, in mode 'same' the kind
  function show(mode, id) {
    _mode = mode;
    _focus = mode === 'all' ? id : 0;
    if (mode === 'same') { _kind = id; _same = pickedOf(id); }
    fade();
    const ids = Array.from(mode === 'same' ? _same : _picked);
    if (_focus) look(_focus);
    else if (mode && ids.length && !ids.some(inView)) look(ids[0]);
    panel();
  }
  // In mode 'all' the round is: all together, 1, 2, ... n, all together
  function step(by) {
    const list = _mode === 'same' ? kinds() : [0].concat(Array.from(_picked)), i = list.indexOf(_mode === 'same' ? _kind : _focus);
    if (list.length) show(_mode, list[((i < 0 ? 0 : i + by) + list.length) % list.length]);
  }

  // ── Picking ──
  // The same as a click on the furni in the room: picks it, or takes it out
  function toggle(id) { engine()._roomObjectEventHandler.setSelectedObject(room(), id, FLOOR); }
  function typeOf(obj) { return obj.model.getValue('furniture_type_id'); }
  function kinds() { return Array.from(new Set(Array.from(_picked).map(object).filter(Boolean).map(typeOf))); }
  function pickedOf(type) { return new Set(Array.from(_picked).filter(function(id) { const o = object(id); return o && typeOf(o) === type; })); }
  // All of this kind in the room, the closest first
  function ofKind(type) {
    const e = engine(), near = Array.from(_picked).map(object).filter(function(o) { return o && typeOf(o) === type; }).pop();
    const l = near && near.getLocation(), far = function(o) { const p = o.getLocation(); return l ? Math.hypot(p.x - l.x, p.y - l.y, p.z - l.z) : 0; };
    return e.getRoomObjects(room(), FLOOR).filter(function(o) { return o.id > 0 && typeOf(o) === type; })
      .sort(function(a, b) { return far(a) - far(b); }).map(function(o) { return o.id; });
  }
  function sameKind() {
    if (_mode === 'same') { show('', 0); return; }
    const obj = object(_focus || Array.from(_picked).pop());
    if (!obj) { _hint = performance.now() + 4000; panel(); return; }
    show('same', typeOf(obj));
  }
  // The kind that is shown: add = what can still be picked, out = what is picked, all = in the room
  function kindTodo() {
    const ids = ofKind(_kind), add = ids.filter(function(id) { return !_picked.has(id); }).slice(0, Math.max(0, limit() - _picked.size));
    return { add: add, all: ids.length, out: ids.filter(function(id) { return _picked.has(id); }) };
  }
  // Takes what is shown out of the choice
  function pickShown() {
    if (_mode === 'same') {
      kindTodo().out.forEach(toggle);
      const left = kinds();
      show(left.length ? 'same' : '', left[0] || 0);
      return;
    }
    const ids = Array.from(_picked), id = _focus, i = ids.indexOf(id);
    if (i === -1) return;
    toggle(id);
    show(ids.length > 1 ? 'all' : '', ids[i + 1] || ids[i - 1] || 0);
  }
  function wipe() {
    if (_undo && !_picked.size) { const back = _undo; _undo = null; back.forEach(function(id) { if (object(id)) toggle(id); }); return; }
    const ids = Array.from(_picked);
    show('', 0);
    ids.forEach(toggle);
    _undo = ids;
  }

  // ── The bar in the wired window ──
  const style = document.createElement('style');
  style.textContent = `
    .ghk-wk { display:flex; flex-direction:column; gap:5px; margin-top:4px; width:100%; min-width:0; }
    .ghk-wk > div { display:flex; align-items:center; gap:5px; }
    .ghk-wk button { flex:1; min-height:24px; padding:2px 8px; border:0; border-radius:6px; background:#3d3f4a; color:#e4e5ec; font-size:12px; white-space:nowrap; cursor:pointer; transition:background .12s; }
    .ghk-wk button:hover:not(:disabled) { background:#5a60b5; color:#fff; }
    .ghk-wk button:disabled { opacity:.45; cursor:default; }
    .ghk-wk button.on { background:#5a60b5; color:#fff; }
    .ghk-wk button.arrow { flex:0 0 28px; padding:0; font-size:15px; line-height:1; }
    .ghk-wk .item { flex:1; min-width:0; display:flex; align-items:center; gap:7px; height:38px; padding:0 8px; border-radius:6px; background:#26272e; color:#e4e5ec; }
    .ghk-wk .item img { max-width:28px; max-height:30px; image-rendering:pixelated; }
    .ghk-wk .item span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; line-height:15px; }
    .ghk-wk .item small { color:#a9acba; font-size:11px; }
    :is(html.ghk-dark, html.ghk-kleur) .nitro-wired .nitro-slider .track.track-0 { background-color:#5a60b5; }
    :is(html.ghk-dark, html.ghk-kleur) .nitro-wired .form-check-input:checked { background-color:#5a60b5; border-color:#5a60b5; }`;
  (document.head || document.documentElement).appendChild(style);
  if (window.__ghk_thema) window.__ghk_thema(style);

  function caption() {
    const w = wiredWindow();
    return w && Array.from(w.querySelectorAll('div')).find(function(d) {
      return !d.children.length && d.nextElementSibling && /\[\d+\/\d+\]\s*$/.test(d.textContent);
    }) || null;
  }
  function limit() { const c = caption(), m = c && /\/(\d+)\]/.exec(c.textContent); return m ? +m[1] : 0; }

  let _bar = null, _shown = '';
  function build() {
    _bar = document.createElement('div');
    _bar.className = 'ghk-wk';
    _bar.innerHTML = '<div class="view"><button type="button" class="arrow" data-do="prev" title="Vorige">&#8249;</button>' +
      '<div class="item"><img alt=""><span></span></div><button type="button" class="arrow" data-do="next" title="Volgende">&#8250;</button></div>' +
      '<div><button type="button" data-do="show"></button><button type="button" data-do="same" title="Laat zien welke meubels van dezelfde soort je gekozen hebt">Zelfde soort</button></div>' +
      '<div><button type="button" data-do="out">Haal weg</button><button type="button" data-do="wipe"></button></div>';
    _bar.addEventListener('click', function(ev) {
      const b = ev.target.closest('button');
      if (!b) return;
      ({ prev: function() { step(-1); }, next: function() { step(1); }, show: function() { show(_mode === 'all' ? '' : 'all', 0); }, same: sameKind, out: pickShown, wipe: wipe })[b.dataset.do]();
      setTimeout(panel, 30);
    });
  }
  function panel() {
    const c = caption();
    if (!c || !on('tonen')) { if (_mode) { _mode = ''; _focus = 0; fade(); } if (_bar && _bar.isConnected) _bar.remove(); return; }
    if (!_bar) build();
    // With arrows on both sides ("Gebruik gekozen meubi [1/20]") the bar goes under that row, not in it
    const box = c.parentElement, look = getComputedStyle(box), row = look.display.indexOf('flex') >= 0 && look.flexDirection.indexOf('row') === 0;
    if (row ? box.nextElementSibling !== _bar : _bar.parentElement !== box) { if (row) box.after(_bar); else box.appendChild(_bar); _shown = ''; }
    if (_picked.size) _undo = null;
    if (_mode === 'same') { const n = pickedOf(_kind); if (n.size !== _same.size || Array.from(n).some(function(id) { return !_same.has(id); })) { _same = n; fade(); } }
    const ids = Array.from(_picked), obj = _focus && object(_focus), l = obj && obj.getLocation();
    const hint = performance.now() < _hint && !ids.length, state = [ids.join(), _mode, _focus, _kind, hint, _same.size, l && [l.x, l.y, l.z].join(), limit(), !!_undo].join('|');
    if (state === _shown) return;
    _shown = state;
    const q = function(s) { return _bar.querySelector(s); };
    q('.view').style.display = _mode || hint ? '' : 'none';
    const type = _mode === 'same' ? _kind : obj ? typeOf(obj) : 0, data = type && engine()._sessionDataManager.getFloorItemData(type), todo = _mode === 'same' && kindTodo();
    q('[data-do=prev]').style.display = q('[data-do=next]').style.display = hint || _mode === 'same' && kinds().length < 2 ? 'none' : '';
    const img = q('img'), text = q('.item span'), icon = type && engine().getFurnitureFloorIconUrl(type);
    img.style.display = icon ? '' : 'none';
    if (icon && img.getAttribute('src') !== icon) img.src = icon;
    if (hint) text.textContent = 'Klik eerst een meubel aan in de kamer';
    else if (_mode === 'same') {
      const small = document.createElement('small');
      small.textContent = todo.out.length + ' gekozen, ' + todo.all + ' in deze kamer';
      text.textContent = data && data.name || 'Meubel';
      text.append(document.createElement('br'), small);
    } else if (_mode && !_focus) text.textContent = ids.length === 1 ? 'Je gekozen meubel' : 'Alle ' + ids.length + ' gekozen meubels';
    else if (_mode) {
      const small = document.createElement('small');
      text.textContent = (ids.indexOf(_focus) + 1) + '/' + ids.length + '  ' + (obj ? data && data.name || obj.type : 'Staat niet meer in de kamer');
      if (l) { small.textContent = 'x ' + l.x + ', y ' + l.y + ', hoogte ' + Math.round(l.z * 100) / 100; text.append(document.createElement('br'), small); }
    }
    const all = q('[data-do=show]'), same = q('[data-do=same]'), out = q('[data-do=out]');
    all.textContent = _mode === 'all' ? 'Stop tonen' : 'Toon meubels';
    all.classList.toggle('on', _mode === 'all');
    all.disabled = !ids.length;
    same.classList.toggle('on', _mode === 'same');
    out.style.display = _focus || todo && todo.out.length ? '' : 'none';
    const w = q('[data-do=wipe]');
    w.textContent = _undo && !ids.length ? 'Zet terug' : 'Wis alles';
    w.disabled = !ids.length && !_undo;
  }

  // ── Taking over from the client ──
  function install() {
    const F = window.__gh_FurniSelect, e = engine();
    if (F && !F.__ghk) {
      F.__ghk = true;
      const show = F.show, hide = F.hide, clearFrom = F.clearSelectionShaderFromFurni;
      // Only the wired window uses these two
      const paint = F.applySelectionShaderToFurni;
      F.applySelectionShaderToFurni = function(ids) { if (!on('gloed')) paint.call(F, ids); for (const id of ids) _picked.add(id); };
      F.clearSelectionShaderFromFurni = function(ids) { clearFrom.call(F, ids); for (const id of ids) _picked.delete(id); };
      // These also serve Kamer kopieren and the like: those keep the paint
      F.show = function(id) { if (wiredWindow() && caption()) { _picked.add(id); if (on('gloed')) return; } show.call(F, id); };
      F.hide = function(id) { if (!_picked.delete(id) || !on('gloed')) hide.call(F, id); };
    }
    const H = e && e._roomObjectHighLighter;
    if (H && !H.__ghk) {
      H.__ghk = true;
      const mark = H.highlightActiveWired, unmark = H.unhighlightActiveWired;
      H.highlightActiveWired = function(id) { _box = id; if (!on('gloed')) mark.call(H, id); };
      H.unhighlightActiveWired = function(id) { if (id === _box) _box = 0; unmark.call(H, id); };
    }
    const canvas = e && room() !== -1 && e.getRoomInstanceRenderingCanvas(room(), CANVAS);
    if (canvas && canvas !== _canvas) {
      dropLayer();
      _canvas = canvas;
      if (!canvas.__ghk_wk) {
        canvas.__ghk_wk = true;
        canvas.checkMouseHits = hits(canvas.checkMouseHits);
        const render = canvas.render;
        canvas.render = function() {
          const r = render.apply(this, arguments);
          if (this === _canvas && (_layer || _picked.size || _box || _point || _mode || _sel)) try { draw(); } catch (err) { if (!_told) { _told = true; console.error('[wired-kiezer]', err); } }
          return r;
        };
      }
    }
  }
  // The extra settings always open, without the line to fold them
  function unfold() {
    const w = wiredWindow();
    if (w && on('geavanceerd')) w.querySelectorAll('.text-decoration-underline.text-center').forEach(function(link) {
      if (!/instellingen (weergeven|verbergen)/i.test(link.textContent)) return;
      if (/weergeven/i.test(link.textContent) && link.style.display !== 'none') link.click();
      link.style.setProperty('display', 'none', 'important');
    });
  }
  window.__ghk_onDom(unfold);

  // For the notes (wired-notities.js)
  window.__ghk_wired = {
    zone: function(ids) { _zone = ids ? new Set(ids) : null; },
    picks: function() { return Array.from(_picked); },
    toggle: toggle,
    box: function() { return wiredWindow() ? _box : 0; },
    stack: stackOf,
    alone: function(value) { if (value !== undefined) { _alone = value; fade(); } return _alone; },
    // An aura around these furni, and the rest three quarters see-through; null = no more
    select: function(ids, category, hide) { _sel = ids && ids.length ? { ids: new Set(ids), category: category, hide: !!hide } : null; if (room() !== -1) fade(); },
    // Hidden for you alone: a Set of category + ':' + furni id
    hide: function(set) { if (!set.size && !_gone.size) return; _gone = set; if (room() !== -1) fade(); },
    hidden: function(category, id) { return _gone.has(category + ':' + id); },
    pointAt: function(id) { if (!object(id)) return; _point = id; _pointed = performance.now() + 3 * PULSE_MS; look(id); }
  };

  let _before = '', _tile = '';
  let _told = false, _closed = 0;
  setInterval(function() {
    install();
    if (wiredWindow()) {
      _closed = 0;
      // Picked or taken out in the room, or by undo
      if (_mode === 'all' && (_focus ? !_picked.has(_focus) : !_picked.size)) show(_picked.size ? 'all' : '', 0);
      const now = Array.from(_picked).join();
      if (now !== _before) { _before = now; if (_mode === 'all' && !_focus) fade(); }
      panel();
      const f = _alone && !_mode && item(_box), tile = f ? f.x + ',' + f.y + ',' + Object.keys(window.Room.floorItems).length : '';
      if (tile !== _tile) { _tile = tile; fade(); }
    } else if ((_faded && !_sel && !_gone.size || _mode || _picked.size || _box || _focus || _undo) && ++_closed > 2) {
      _picked.clear(); _box = 0; _tile = ''; _undo = null; _mode = ''; _focus = 0; fade();
    }
  }, 150);
})();

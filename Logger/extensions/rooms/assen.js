// Axes around the furni you clicked with the middle mouse button (the wheel), in rooms where you have rights (Build Mode > Assen, or the button
// with the three arrows at the top left).
//  - drag x or y: over the floor at the same height. Drag z: up and down. You see it move at once; the
//    server gets one move when you let go. A click on an arrow is one step, a right click one back
//  - the size of a step is in the bar under it: tiles for x and y, height for z, on a wall 16 to a tile.
//    It is remembered. Shift while dragging = as small as possible: 1 tile, 0.01 high, 1/16 tile
//  - what you chose has an aura and the rest is 75% see-through until you click a place without furni
//    ("Rest tonen" in the bar, or a short press on Alt, turns that off and on)
//  - a click outside the room, Ctrl + A and Escape let go of it as well
//  - Ctrl + Shift + dragging chooses an area: from the floor the furni, from a wall the wall furni.
//    A click takes all on that tile. Choose again, also after letting go of the keys: it comes on top of what you had.
//    The wheel changes between a square, a lasso and one by one (every click puts a furni in or takes it out), also before you drag; next to the mouse you see which one. Afterwards the wheel moves what you chose: up and
//    down, with Shift along x (or the wall), with Alt along y
//  - Ctrl + Alt + dragging is the same area, but takes furni out of what you chose; the wheel changes the shape there too
//  - Alt + click, or dragging over them, takes furni out of what you chose (with more than one chosen)
//  - "Snap": up and down goes from the top of one furni to the next, and along x and y it lands on top of
//    what stands there. Hold Ctrl while dragging for the same without the button
//  - the arrows also work with Ctrl, Alt or Shift down; with Ctrl + Shift a click goes through them, for an area
//  - on a wall: along it and up; the layer stays as it was
//    The dot in the middle: drag it anywhere, also to another wall. "Laag": more to the front or back;
//    a piece that you move (also with "Verplaats" of the hotel) keeps the layer it had
//  - buttons: pick up, move (it hangs on the mouse until you click), copy, state, turn. Everything is
//    in the history (Ctrl+Z). The hotel's own build mode has a menu above the furni with the same: that
//    one stays away where the axes are
//  - copy, one furni: the same kind on your mouse, turned the same way. More furni, or a whole tile:
//    you see the copy at your mouse and every click puts it down, with the hotel's own tile copy where
//    it can: that keeps heights, states and wired settings. Escape stops; what you clicked already
//    still comes, Escape once more throws that away
//  - the height goes with the hotel's building height tool, which gets your own setting back after it
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_assen) return;
  window.__ghk_assen = true;

  const FLOOR = 10, WALL = 20, MOVE = 248, MOVE_WALL = 168, PICK = 3456, LEN = 54;
  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); };
  const stand = function() { return window.__ghk_bouwstand; };
  const engine = function() { return window.RoomEngine; };
  const room = function() { return engine().activeRoomId; };
  const rights = function() { try { return engine()._roomSessionManager.getSession(room()).controllerLevel >= 1; } catch (_) { return false; } };
  const round = function(v) { return Math.round(v * 100) / 100; };

  const style = document.createElement('style');
  style.textContent =
    '#__as{position:fixed;left:0;top:0;width:0;height:0;z-index:40;display:none;font:11px/13px Ubuntu,sans-serif;user-select:none}#__as.show{display:block}#__as svg.lijnen{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}' +
    '#__as .knoppen .waar{display:flex;gap:4px;padding:0 5px;color:#a9abc0}#__as .knoppen .plek{display:inline-flex;align-items:center;justify-content:space-between;gap:7px;min-width:36px;height:22px;box-sizing:border-box;padding:0 7px;border-radius:6px;background:#0a0b10;color:#eceefb;font-weight:600;font-variant-numeric:tabular-nums}#__as .knoppen .plek b{font-weight:700}#__as .knoppen .plek input{width:34px;height:20px;padding:0;border:0;outline:0;background:transparent;color:inherit;font:inherit;text-align:right}#__as .knoppen .plek:focus-within{box-shadow:0 0 0 1.500px #6c7cff}' +
    '#__as.kies .knoppen{pointer-events:none;opacity:.3}#__as.door g{pointer-events:none!important}#__as_vlak{position:fixed;inset:0;width:100vw;height:100vh;z-index:39;pointer-events:none}#__as_vlak.min polygon{fill:#ff6b6b!important;stroke:#ff9b9b!important}#__as_tel.min{color:#ff9b9b}#__as_vlak polygon{fill:#6c7cff;fill-opacity:.16;stroke:#a6b0ff;stroke-width:2;stroke-dasharray:6 4;stroke-linejoin:round}#__as_tel{position:fixed;z-index:60;display:flex;align-items:center;gap:6px;padding:4px 7px;border-radius:8px;background:#12131a;color:#eceefb;border:1px solid #23252f;font:600 12px/16px Ubuntu,sans-serif;pointer-events:none;white-space:nowrap}#__as .knoppen button.woord{width:auto;padding:0 8px;font:600 11px Ubuntu,sans-serif}#__as .knoppen button.aan{background:#6c7cff;color:#fff}' +
    '#__as g{pointer-events:auto;cursor:grab}#__as.sleept g{cursor:grabbing}#__as g path{fill:none;stroke-linecap:round;stroke-linejoin:round}#__as g .rand{stroke:#0a0b10;stroke-width:7;opacity:.55}#__as g .kleur{stroke-width:3.500}#__as g .pak{stroke:transparent;stroke-width:18}#__as g:hover .kleur{stroke-width:5}' +
    '#__as text{fill:#eceefb;stroke:#0a0b10;stroke-width:3;paint-order:stroke;font-weight:700;text-anchor:middle;dominant-baseline:middle}' +
    '#__as .knoppen{position:absolute;display:flex;align-items:center;gap:3px;padding:3px;transform:translateX(-50%);border-radius:9px;background:#12131a;color:#eceefb;border:1px solid #23252f;box-shadow:0 4px 14px rgba(0,0,0,.45);white-space:nowrap}' +
    '#__as .knoppen button{display:flex;align-items:center;justify-content:center;width:28px;height:26px;padding:0;border:0;border-radius:6px;background:#1c1e2a;color:#a6b0ff;cursor:pointer}#__as .knoppen button:hover{background:#6c7cff;color:#fff}#__as .knoppen label{display:flex;align-items:center;gap:5px;height:26px;padding-left:7px;border-radius:6px;background:#1c1e2a;color:#82849a;overflow:hidden}#__as .knoppen input{width:34px;height:26px;padding:0;border:0;outline:0;background:transparent;color:#eceefb;font:inherit;font-weight:600;text-align:center}#__as .knoppen input:focus{background:#0a0b10}#__as .knoppen span{padding:0 6px;color:#82849a;font-variant-numeric:tabular-nums}';
  style.textContent += '#__as_zeg{position:fixed;z-index:86;max-width:320px;padding:5px 9px;border-radius:7px;background:#12131a;color:#eceefb;border:1px solid #23252f;box-shadow:0 4px 14px rgba(0,0,0,.45);font:12px/15px Ubuntu,sans-serif;pointer-events:none}#__as_zeg.fout{color:#ff8f94}';
  (document.head || document.documentElement).appendChild(style);

  const COLORS = { x: '#ff6b72', y: '#4ecb8b', z: '#5aa9ff' };
  const ICON = function(d) { return '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>'; };
  // The steps: t = tiles (x, y), z = height, p = pixels on a wall
  const STEPS = {
    t: { name: 'x/y', min: 1, max: 64, by: 1, title: 'Stap voor x en y, in tegels' },
    z: { name: 'z', min: 0.01, max: 40, by: 0.1, title: 'Stap voor z, in hoogte (1 = een blok)' },
    p: { name: 'Stap', min: 1, max: 320, by: 1, title: 'Stap langs de muur en omhoog (16 = een tegel)' }
  };
  const _step = { t: 1, z: 0.1, p: 1 };
  try { const was = JSON.parse(localStorage.getItem('__ghk_assen_stap') || '{}'); Object.keys(_step).forEach(function(k) { if (was[k] >= STEPS[k].min && was[k] <= STEPS[k].max) _step[k] = was[k]; }); } catch (_) {}
  function setStep(k, v) {
    if (!isNaN(v)) _step[k] = round(Math.max(STEPS[k].min, Math.min(STEPS[k].max, k === 'z' ? v : Math.round(v))));
    try { localStorage.setItem('__ghk_assen_stap', JSON.stringify(_step)); } catch (_) {}
    STEPS[k].input.value = _step[k];
  }
  const kindOf = function(axis) { return _it.category === WALL ? 'p' : axis === 'z' ? 'z' : 't'; };
  let _box = null, _lines = {}, _panel = null, _text = null, _turn = null, _use = null, _moveB = null;
  let _dot = null, _layerBox = null, _layerIn = null, _want = null;
  let _it = null;     // { id, category, room }
  let _more = [];     // ids of the others that were chosen with it, same category
  let _hideRest = true;
  try { _hideRest = localStorage.getItem('__ghk_assen_rest') !== 'tonen'; } catch (_) {}
  function toggleRest() {
    _hideRest = !_hideRest;
    try { localStorage.setItem('__ghk_assen_rest', _hideRest ? 'weg' : 'tonen'); } catch (_) {}
    light();
  }
  let _restB = null, _snapB = null, _snap = false, _ctrl = false;
  try { _snap = localStorage.getItem('__ghk_assen_snap') === 'aan'; } catch (_) {}
  let _drag = null;   // { axis, x, y, unit, from, to, obj }

  function make() {
    _box = document.createElement('div');
    _box.id = '__as';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'lijnen');
    ['x', 'y', 'z'].forEach(function(a) {
      const g = document.createElementNS(svg.namespaceURI, 'g'), t = document.createElementNS(svg.namespaceURI, 'text');
      ['rand', 'kleur', 'pak'].forEach(function(k) { const p = document.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('class', k); if (k === 'kleur') p.setAttribute('stroke', COLORS[a]); g.appendChild(p); });
      g.setAttribute('class', 'as');
      t.textContent = a;
      g.appendChild(t);
      g.addEventListener('mousedown', function(e) { if (e.button === 0) start(a, e); });
      g.addEventListener('contextmenu', function(e) { e.preventDefault(); e.stopPropagation(); if (_drag) return; start(a, e); if (_drag) { if (!step(-1)) go(-1, e.shiftKey); drop(); } });
      svg.appendChild(g);
      _lines[a] = g;
    });
    _dot = document.createElementNS(svg.namespaceURI, 'g');
    _dot.innerHTML = '<circle r="13" fill="transparent"/><circle r="7" fill="#eceefb" stroke="#0a0b10" stroke-width="3"/><title>Vrij slepen, ook naar een andere muur</title>';
    _dot.addEventListener('mousedown', function(e) { if (e.button === 0) free(e); });
    svg.appendChild(_dot);
    _panel = document.createElement('div');
    _panel.className = 'knoppen';
    _text = document.createElement('span');
    _text.className = 'waar';
    const button = function(icon, title, click) { const b = document.createElement('button'); b.type = 'button'; b.title = title; b.innerHTML = ICON(icon); b.addEventListener('click', function() { b.blur(); click(); }); _panel.appendChild(b); return b; };
    button('M2.500 4.500h11M6 4.500V2.500h4v2M4 4.500l.700 9h6.600l.700-9M6.700 7v4M9.300 7v4', 'Oppakken', pick);
    _moveB = button('M8 1.800v12.400M1.800 8h12.400M6 3.800l2-2 2 2M6 12.200l2 2 2-2M3.800 6l-2 2 2 2M12.200 6l2 2-2 2', 'Verplaatsen: hangt aan je muis tot je klikt', carry);
    button('M5.500 5.500h8v8h-8zM10.500 5.500v-3h-8v8h3', 'Kopiëren: nog eens bouwen', copy);
    _use = button('M8 2v5M4.700 4a5.500 5.500 0 1 0 6.600 0', 'Staat veranderen', use);
    _turn = button('M13 8a5 5 0 1 1-1.500-3.600M13 2v3h-3', 'Draaien', turn);
    const word = function(text, title, click) { const b = button('', title, click); b.className = 'woord'; b.textContent = text; return b; };
    _snapB = word('Snap', window.__ghk_invoer.tekst('Omhoog en omlaag telkens naar de bovenkant van een meubel, langs x en y erbovenop\nZonder deze knop: Ctrl inhouden tijdens het slepen'), function() { _snap = !_snap; try { localStorage.setItem('__ghk_assen_snap', _snap ? 'aan' : 'uit'); } catch (_) {} });
    _restB = word('Rest tonen', window.__ghk_invoer.tekst('De andere meubels gewoon of doorzichtig laten zien (tik op Alt)'), toggleRest);
    _panel.appendChild(_text);
    Object.keys(STEPS).forEach(function(k) {
      const f = STEPS[k], box = document.createElement('label'), i = document.createElement('input');
      box.title = f.title + window.__ghk_invoer.tekst('\nMuiswiel: groter of kleiner');
      box.textContent = k === 'p' ? f.name : 'Stap ' + f.name;
      i.type = 'text'; i.inputMode = 'decimal'; i.maxLength = 5; i.value = _step[k];
      ['keydown', 'keyup', 'keypress'].forEach(function(t) { i.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') i.blur(); }); }); // hotel hotkeys
      i.addEventListener('focus', function() { i.select(); });
      i.addEventListener('change', function() { setStep(k, parseFloat(i.value.replace(',', '.'))); });
      box.addEventListener('wheel', function(e) {
        if (e.ctrlKey) return;
        e.preventDefault(); e.stopPropagation();
        const up = (e.deltaY || e.deltaX) < 0, by = k === 'z' && (_step.z < 0.1 || _step.z === 0.1 && !up) ? 0.01 : f.by;
        setStep(k, _step[k] + (up ? by : -by));
      }, { passive: false });
      box.appendChild(i);
      f.box = box; f.input = i;
      _panel.appendChild(box);
    });
    _layerBox = document.createElement('label');
    _layerBox.title = window.__ghk_invoer.tekst('Laag: hoger = verder naar voren\nMuiswiel: 1 meer of minder');
    _layerBox.textContent = 'Laag';
    _layerIn = document.createElement('input');
    _layerIn.type = 'text'; _layerIn.inputMode = 'numeric'; _layerIn.maxLength = 3;
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { _layerIn.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') _layerIn.blur(); }); });
    _layerIn.addEventListener('focus', function() { _layerIn.select(); });
    _layerIn.addEventListener('change', function() { const v = parseInt(_layerIn.value, 10); if (!isNaN(v)) toLayer(v); });
    _layerBox.addEventListener('wheel', function(e) { if (e.ctrlKey) return; e.preventDefault(); e.stopPropagation(); toLayer(layerNow() + ((e.deltaY || e.deltaX) < 0 ? 1 : -1)); }, { passive: false });
    _layerBox.appendChild(_layerIn);
    _panel.append(_layerBox, _snapB, _restB); // these two at the end
    _box.append(svg, _panel);
    ['mousedown', 'mouseup', 'click', 'dblclick'].forEach(function(t) { _box.addEventListener(t, function(e) { e.stopPropagation(); }); });
    document.body.appendChild(_box);
  }

  // ── Where is it ──
  const thing = function() { return _it && _it.room === room() ? engine().getRoomObject(_it.room, _it.id, _it.category) : null; };
  const point = function(like, x, y, z) { const p = Object.create(Object.getPrototypeOf(like)); p.x = x; p.y = y; p.z = z; return p; };
  function screen(p) {
    const c = engine().getRoomInstanceRenderingCanvas(room(), 1), s = engine().getRoomInstanceGeometry(room(), 1).getScreenPoint(p);
    return [s.x * c.scale + c.width / 2 + c.screenOffsetX, s.y * c.scale + c.height / 2 + c.screenOffsetY];
  }
  // One step on an axis as a vector in the room; a wall furni goes along its wall and up
  function vector(obj, axis) {
    if (axis === 'z') return [0, 0, 1];
    if (_it.category === WALL) return Math.round(obj.getDirection().x / 90) % 2 ? [0, 1, 0] : [1, 0, 0];
    return axis === 'x' ? [1, 0, 0] : [0, 1, 0];
  }
  function size(obj) {
    const w = Math.max(1, obj.model.getValue('furniture_size_x') || 1), h = Math.max(1, obj.model.getValue('furniture_size_y') || 1);
    return Math.round(obj.getDirection().x / 90) % 2 ? [h, w] : [w, h];
  }
  function floorAt(x, y) { try { const g = engine().getLegacyWallGeometry(room()), m = engine().getFurnitureStackingHeightMap(room()); return x >= 0 && y >= 0 && (!m || x < m.width && y < m.height) /* next to the map it gives a height too */ && g.isRoomTile(x, y) ? g.getHeight(x, y) : null; } catch (_) { return null; } }

  // ── Dragging ──
  function start(axis, e) {
    const obj = thing();
    if (!obj) return;
    e.preventDefault();
    const l = obj.getLocation(), v = vector(obj, axis), a = screen(l), b = screen(point(l, l.x + v[0], l.y + v[1], l.z + v[2]));
    _drag = { axis: axis, x: e.clientX, y: e.clientY, unit: [b[0] - a[0], b[1] - a[1]], v: v, n: 0, all: ids().map(function(id) {
      const o = engine().getRoomObject(room(), id, _it.category), at = o && placeOf(id, o, _it.category);
      return o && { id: id, obj: o, from: point(at, at.x, at.y, at.z), to: null };
    }).filter(Boolean).sort(function(a, b) { return a.from.z - b.from.z; }), ctrl: e.ctrlKey && e.type === 'mousedown' }; // the lowest first
    _box.classList.add('sleept');
  }
  window.addEventListener('mousemove', function(e) {
    const d = _drag;
    if (!d || d.wheel) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const u = d.unit, px = (e.clientX - d.x) * u[0] + (e.clientY - d.y) * u[1];
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true;
    if (d.moved && snapping(e) && d.axis === 'z') toTop(d.all[0].from.z + px / (u[0] * u[0] + u[1] * u[1]));
    else if (d.moved) go(Math.round(px / (u[0] * u[0] + u[1] * u[1]) / size1(e.shiftKey)), e.shiftKey, snapping(e));
  }, true);
  // One step in the units of the room
  function size1(small) { const k = kindOf(_drag.axis), v = small ? STEPS[k].min : _step[k]; return k === 'p' ? v / 16 : v; }
  // The furni n steps from where it was
  function go(n, small, snap) {
    const by = n * size1(small);
    if (!put(_drag.v[0] * by, _drag.v[1] * by, _drag.v[2] * by, snap)) return false;
    _drag.n = n;
    return true;
  }
  // All that is chosen, this far from where it was; snap: on top of what stands there
  function put(x, y, z, snap) {
    const d = _drag, out = [];
    if (snap && d.axis !== 'z') { const t = tops(d, x, y); if (t.length) z = t[t.length - 1] - d.all[0].from.z; }
    for (const m of d.all) {
      const to = point(m.from, m.from.x + x, m.from.y + y, m.from.z + z);
      if (_it.category === FLOOR) {
        const s = size(m.obj);
        to.z = round(to.z);
        if (to.z < -25 || to.z > 63) return false;
        if (d.axis !== 'z') for (let i = 0; i < s[0]; i++) for (let j = 0; j < s[1]; j++) if (floorAt(to.x + i, to.y + j) === null) return false; // off the floor
      }
      out.push(to);
    }
    d.same = !x && !y && !z;
    d.all.forEach(function(m, i) { m.to = out[i]; m.obj.setLocation(out[i]); });
    return true;
  }
  // ── Snap ──
  const snapping = function(e) { return _it.category === FLOOR && (_snap || !!e.ctrlKey); };
  // The heights that the lowest one can stand on there: the floor and the tops of the others
  function tops(d, x, y) {
    const m = d.all[0], s = size(m.obj), x1 = Math.round(m.from.x + x), y1 = Math.round(m.from.y + y), mine = new Set(d.all.map(function(o) { return o.id; })), out = new Set();
    for (let i = 0; i < s[0]; i++) for (let j = 0; j < s[1]; j++) { const f = floorAt(x1 + i, y1 + j); if (f !== null) out.add(f); }
    engine().getRoomObjects(room(), FLOOR).forEach(function(o) {
      if (o.id < 1 || mine.has(o.id) || !covers(o, x1, y1, x1 + s[0] - 1, y1 + s[1] - 1)) return;
      const f = window.Room.floorItems[o.id], h = f ? parseFloat(f.sizeZ) : NaN;
      out.add(round(o.getLocation().z + (isNaN(h) ? o.model.getValue('furniture_size_z') || 0 : window.__ghk_plaatsen ? window.__ghk_plaatsen.high(o, h) : h)));
    });
    return Array.from(out).sort(function(a, b) { return a - b; });
  }
  function toTop(z) {
    const d = _drag, best = tops(d, 0, 0).reduce(function(a, b) { return Math.abs(b - z) < Math.abs(a - z) ? b : a; });
    put(0, 0, best - d.all[0].from.z);
  }
  // One top higher or lower; false when Snap is off
  function step(by) {
    const d = _drag;
    if (!_snap || d.axis !== 'z' || _it.category !== FLOOR) return false;
    const at = (d.all[0].to || d.all[0].from).z, list = tops(d, 0, 0), to = by > 0 ? list.find(function(z) { return z > at + 0.004; }) : list.reverse().find(function(z) { return z < at - 0.004; });
    if (to !== undefined) put(0, 0, to - d.all[0].from.z);
    return true;
  }
  window.addEventListener('mouseup', function(e) {
    const d = _drag;
    if (!d || d.wheel) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!d.moved && d.ctrl) { // Ctrl + click is of the hotel: pick up
      _drag = null;
      _box.classList.remove('sleept');
      ['mousemove', 'mousemove', 'click'].forEach(function(t) { engine().dispatchMouseEvent(1, d.x, d.y, t, false, true, false, false); });
      return;
    }
    if (!d.moved && e.altKey && ids().length > 1) { _drag = null; _box.classList.remove('sleept'); takeOut(e); return; } // Alt + click: the furni behind the arrow out of it
    if (!d.moved && !step(1)) go(1, e.shiftKey, _snap); // a click
    drop();
  }, true);
  // A typed place; one that is off the floor does nothing
  function typed(axis, v) {
    const obj = thing();
    if (!obj || isNaN(v)) return;
    const l = placeOf(_it.id, obj, _it.category), by = (axis === 'z' ? v : Math.round(v)) - l[axis];
    if (!by) return;
    start(axis, { preventDefault: function() {}, clientX: 0, clientY: 0 });
    if (!_drag) return;
    if (put(axis === 'x' ? by : 0, axis === 'y' ? by : 0, axis === 'z' ? by : 0, false)) drop(); else { _drag = null; _box.classList.remove('sleept'); }
  }
  function drop() {
    const d = _drag;
    _drag = null;
    _box.classList.remove('sleept');
    d.all.forEach(function(m) { // from the floor up
      if (!m.to || d.same) m.obj.setLocation(m.from);
      else if (_it.category === WALL) moveWall(m); else move(m.id, m.obj, m.to, turnOf(m.id, m.obj), m.from);
    });
  }

  // ── One move at a time ──
  // The next move goes when the server has answered the one before it. Steps that come in between on the
  // same furni become one move, to where it stands on the screen. No answer: once more, then back.
  // Another height each time takes twice as long: 100 ms 2 of 8 arrived, 160 ms 6, 200 ms all 8.
  const HIGHER = 210;
  const rest = function(m) { return m.higher ? HIGHER : REST[m.category]; };
  let _lastZ = null;
  const REST = { 10: 100, 20: 360 }; // what the server needs between two moves (measured 2026-12-26)
  let _moves = [], _sending = null, _turnTimer = 0;
  function post(m) { // { id, category, obj, from, to, z, text }
    const waiting = _moves.find(function(o) { return o.id === m.id && o.category === m.category; }), before = waiting || _sending && _sending.id === m.id && _sending;
    if (before) m.from = before.from;
    if (waiting) _moves[_moves.indexOf(waiting)] = m; else _moves.push(m);
    nextMove();
  }
  function nextMove() {
    if (_sending) return;
    if (_moves.length && stand() && !stand().claim('assen')) { clearTimeout(_turnTimer); _turnTimer = setTimeout(nextMove, 60); return; }
    const m = _sending = _moves.shift() || null;
    if (!m) { _lastZ = null; if (stand()) { stand().force(null); stand().release('assen'); } return; }
    m.room = room();
    m.tries = 0;
    m.done = false;
    sendMove(m);
  }
  function sendMove(m) {
    if (m.room !== room()) { _moves = []; _sending = null; if (stand()) { stand().force(null); stand().release('assen'); } return; }
    m.tries++;
    m.at = performance.now();
    m.higher = m.category === FLOOR && m.z !== _lastZ;
    _lastZ = m.category === FLOOR ? m.z : null;
    if (stand()) stand().force(m.z === undefined ? null : m.z);
    window.sendPacket('OUT', m.category === WALL ? MOVE_WALL : MOVE, '{i:' + m.id + '}' + m.text);
    m.timer = setTimeout(function() {
      if (m.tries < 2) { sendMove(m); return; }
      const more = _moves.some(function(o) { return o.id === m.id; });
      if (!more && m.from) try { m.obj.setLocation(m.from); } catch (_) {}
      _sending = null;
      nextMove();
    }, 2000);
  }
  [['ItemUpdate', WALL], ['ObjectUpdate', FLOOR]].forEach(function(kind) {
    window.onPacket(kind[0], function(p) {
      const m = _sending;
      if (!m || !p.parsed || m.category !== kind[1] || m.id !== +p.parsed.id || m.done) return;
      clearTimeout(m.timer);
      // "It stays where it was" is also an answer: something was in the way, or too many turns within two seconds (the 7th). The others go first, then again
      if (m.category === FLOOR && m.to && (+p.parsed.x !== Math.round(m.to.x) || +p.parsed.y !== Math.round(m.to.y) || Math.abs(+p.parsed.z - m.to.z) > 0.011 || m.dir !== undefined && +p.parsed.facing !== (Math.round(m.dir / 45) % 8 + 8) % 8)) {
        m.again = (m.again || 0) + 1;
        if (m.again < 4 && !_moves.some(function(o) { return o.id === m.id && o.category === m.category; })) {
          setTimeout(function() { if (m.obj && m.room === room()) try { m.obj.setLocation(m.to); } catch (_) {} }, 0);
          _moves.push(m);
          setTimeout(function() { _sending = null; nextMove(); }, _moves.length > 1 ? HIGHER : 300 * m.again);
          m.done = true;
          return;
        }
      }
      m.done = true;
      setTimeout(function() { // the client has put it where the server says; you can be further already
        const more = _moves.find(function(o) { return o.id === m.id && o.category === m.category; });
        if (more) { more.from = null; if (more.to) try { more.obj.setLocation(more.to); } catch (_) {} }
      }, 0);
      setTimeout(function() { _sending = null; nextMove(); }, Math.max(0, rest(m) - (performance.now() - m.at)));
    });
  });

  // ── What the server gets ──
  // Which way it stands, or will stand when the server has done what was asked already
  const onItsWay = function(id, category) { return _moves.find(function(o) { return o.id === id && o.category === category; }) || _sending && _sending.id === id && _sending.category === category && _sending || null; };
  // Where a furni really is: the hotel lets it jump 1/16 up and down while it turns, so what is drawn is not
  // its height (every quick second turn used to lift it 0.06)
  function placeOf(id, obj, category) {
    const l = obj.getLocation(), m = category === FLOOR && onItsWay(id, FLOOR), f = category === FLOOR && window.Room && window.Room.floorItems[id];
    return m && m.to ? m.to : f && isFinite(f.z) ? point(l, +f.x, +f.y, +f.z) : l;
  }
  function turnOf(id, obj) { const m = onItsWay(id, FLOOR), f = window.Room && window.Room.floorItems[id]; return m && m.dir !== undefined ? m.dir : f && f.facing >= 0 ? f.facing * 45 : obj.getDirection().x; }
  function move(id, obj, to, dir, from) {
    const x = Math.round(to.x), y = Math.round(to.y), floor = floorAt(x, y) || 0;
    post({ id: id, category: FLOOR, obj: obj, from: from || null, to: to, dir: dir, z: round(to.z - floor), text: '{i:' + x + '}{i:' + y + '}{i:' + (Math.round(dir / 45) % 8 + 8) % 8 + '}' });
  }
  // The place in the room also says in which layer it is, so that stays
  function moveWall(d) {
    post({ id: d.id, category: WALL, obj: d.obj, from: d.from, to: d.to, text: '{s:"' + window.__ghk_plaatsen.wallText(d.to, d.obj.getDirection().x) + '"}' });
  }
  // ── Layers of a wall furni (see plaats-fix.js) ──
  const read = function(t) { const m = /:w=(-?\d+),(-?\d+) l=(-?\d+),(-?\d+) ([lr])/.exec(t || ''); return m && [+m[1], +m[2], +m[3], +m[4], m[5]]; };
  const place = function(id) { const i = window.Room.wallItems && window.Room.wallItems[id]; return read(i && i.location); };
  // How many tiles it stands in front of (or behind) the wall itself: the tile next to the floor
  function layerOf(p) {
    const wall = function(k) { const x = p[0] - k, y = p[1] - k; return floorAt(x, y) === null && floorAt(p[4] === 'l' ? x + 1 : x, p[4] === 'l' ? y : y + 1) !== null; };
    for (let k = 0; k <= 40; k++) { if (wall(k)) return k; if (wall(-k)) return -k; }
    return 0;
  }
  function layerNow() { if (_want && _want.id === _it.id) return _want.k; const p = place(_it.id); return p ? layerOf(p) : 0; }
  function toLayer(k) { // several steps of the wheel are one move
    const id = _it.id, all = ids();
    k = Math.max(-40, Math.min(40, k));
    if (_want) clearTimeout(_want.timer);
    _want = { id: id, k: k, timer: setTimeout(function() {
      const was = place(id), d = was ? k - layerOf(was) : 0;
      setTimeout(function() { if (_want && _want.sent) _want = null; }, 400);
      _want.sent = true;
      if (!d) return;
      const g = engine().getLegacyWallGeometry(room());
      all.forEach(function(id) {
        const p = place(id);
        if (!p) return;
        const up = g.getHeight(p[0] + d, p[1] + d) - g.getHeight(p[0], p[1]);
        post({ id: id, category: WALL, obj: null, from: null, to: null, text: '{s:":w=' + (p[0] + d) + ',' + (p[1] + d) + ' l=' + p[2] + ',' + (p[3] - 16 * d + Math.round(up * 16)) + ' ' + p[4] + '"}' });
      });
    }, 180) };
  }
  function carry() {
    const id = _it.id, category = _it.category;
    hide();
    engine()._roomObjectEventHandler.modifyRoomObject(room(), id, category, 'OBJECT_MOVE');
    keepLayer();
  }
  // The hotel's own moving, which also goes to another wall; let go = put down
  let _free = false;
  function free(e) {
    const h = engine()._roomObjectEventHandler, id = _it.id, x = e.clientX, y = e.clientY;
    e.preventDefault();
    h.modifyRoomObject(room(), id, WALL, 'OBJECT_MOVE');
    keepLayer();
    hide();
    _free = true;
    engine().dispatchMouseEvent(1, x, y, 'mousemove', false, false, false, true);
  }
  window.addEventListener('mouseup', function(e) {
    if (!_free) return;
    _free = false;
    const x = e.clientX, y = e.clientY;
    setTimeout(function() {
      if (!window.__ghk_plaatsen.holding()) return; // Escape let go of it
      window.__ghk_plaatsen.moveTo(x, y);
      engine().dispatchMouseEvent(1, x, y, 'click', false, false, false, false);
      keepLayer();
    }, 0);
  }, true);
  // A wall furni that is being moved starts in the layer it had; afterwards your own setting is back
  let _kept = null;
  function keepLayer() {
    let m = null;
    try { m = engine().getSelectedRoomObjectData(room()); } catch (_) {}
    const build = window.__ghk_build, moving = (!build || build.live()) && m && m.operation === 'OBJECT_MOVE' && m.category === WALL ? m.id : 0; // with building off it is all of the hotel
    if (!stand() || _kept && _kept.id === moving || !_kept && !moving) return;
    if (_kept) { stand().layer(_kept.was); _kept = null; }
    const p = moving && place(moving);
    if (p) { _kept = { id: moving, was: stand().layer() }; stand().layer(layerOf(p)); }
  }

  // For all that is chosen, one by one: the next when the server has done this one
  let _each = false;
  async function each(send, ready) {
    if (!_it || _each) return;
    const list = ids(), category = _it.category, at = room();
    _each = true;
    try {
      for (const id of list) {
        if (room() !== at) return;
        if (!engine().getRoomObject(at, id, category)) continue;
        const t = performance.now();
        send(id, category);
        if (list.length > 1) do await new Promise(function(r) { setTimeout(r, 110); }); while (ready && !ready(id, category) && performance.now() - t < 1500);
      }
    } finally { _each = false; }
  }
  // The server says with every furni if using it does something. A wired box opens and a one way door lets you through: no states
  const states = function(obj) { return !!obj && obj.model.getValue('furniture_usage_policy') > 0 && !/^(wf_(act|trg|cnd|slc|xtra|var)_|one_way_door)/.test(obj.type); };
  const some = function(can) { return ids().some(function(id) { const o = engine().getRoomObject(room(), id, _it.category); return !!o && can(o); }); };
  function use() { each(function(id, category) { if (!states(engine().getRoomObject(room(), id, category))) return; engine().useRoomObject ? engine().useRoomObject(id, category) : window.sendPacket('OUT', 99, '{i:' + id + '}{i:0}'); }); }
  const directions = function(obj) { const can = obj.model.getValue('furniture_allowed_directions'); return _it.category === FLOOR && can ? Array.from(can) : []; };
  // A wall furni on the other side of the corner, at the same spot of the screen. Going along the line of
  // sight does not show: that brings it to the middle of a tile, where the text for the server can say it
  function flip() {
    ids().forEach(function(id) {
      const obj = engine().getRoomObject(room(), id, WALL), going = onItsWay(id, WALL), f = window.Room.wallItems[id];
      if (!obj) return;
      if (going && going.back) { post({ id: id, category: WALL, obj: null, from: null, to: null, text: going.back, back: going.text }); return; } // clicked twice: where it was
      const l = obj.getLocation(), side = Math.round(obj.getDirection().x / 90) % 2 ? 180 : 90, v = side === 90 ? l.x : l.y, t = Math.round(v - 0.5) + 0.5 - v;
      post({ id: id, category: WALL, obj: null, from: null, to: null, text: '{s:"' + window.__ghk_plaatsen.wallText(point(l, l.x + t, l.y + t, l.z + t), side) + '"}', back: f && '{s:"' + String(f.location).trim() + '"}' });
    });
  }
  function turn() {
    if (_it.category === WALL) { flip(); return; }
    ids().forEach(function(id) {
      const obj = engine().getRoomObject(room(), id, _it.category), can = obj && directions(obj);
      if (!can || can.length < 2) return;
      move(id, obj, placeOf(id, obj, FLOOR), can[(can.indexOf((Math.round(turnOf(id, obj)) % 360 + 360) % 360) + 1) % can.length]);
    });
  }
  function pick() { each(function(id, category) { window.sendPacket('OUT', PICK, '{i:' + (category === FLOOR ? 2 : 1) + '}{i:' + id + '}'); }, function(id, category) { return !engine().getRoomObject(room(), id, category); }); }

  // ── Copying ──
  const _pause = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  const typeOf = function(obj) { return obj.model.getValue('furniture_type_id'); };
  const nameOf = function(category, typeId) { const f = window.FurniData && window.FurniData[category === FLOOR ? 'floor' : 'wall'][typeId]; return f ? f.name : 'meubel'; };
  let _copy = null, _ghosts = 0, _say = null, _sayEnd = 0;
  // A few words next to the mouse
  function say(text, wrong, ms) {
    clearTimeout(_sayEnd);
    if (!text) { if (_say) _say.remove(); _say = null; return; }
    if (!_say) { _say = document.createElement('div'); _say.id = '__as_zeg'; document.body.appendChild(_say); }
    if (_say.textContent !== text) _say.textContent = text;
    _say.classList.toggle('fout', !!wrong);
    if (_mouse) { _say.style.left = _mouse[0] + 20 + 'px'; _say.style.top = _mouse[1] + 18 + 'px'; }
    if (ms) _sayEnd = setTimeout(function() { say(''); }, ms);
  }
  const have = function(category, typeId) { const b = window.__ghk_plaatsen; return b.items().filter(function(i) { return i.typeId === typeId && i.type === (category === FLOOR ? 'S' : 'I') && !b.pending(i.placementId); }); };
  // Opens the shop at a furni that you have too few of
  function toShop(category, typeId) {
    const f = window.FurniData[category === FLOOR ? 'floor' : 'wall'][typeId], k = { k: (category === FLOOR ? 'S' : 'I') + typeId, c: f && f.classname, n: f && f.name };
    if (!f || !window.__sp_mappen || !window.__ghk_koopbaar || window.__ghk_koopbaar(k) !== true) return false;
    window.__sp_mappen.buy(k);
    return true;
  }
  async function copy() {
    const obj = thing(), category = _it && _it.category, all = obj && category === FLOOR ? ids().map(function(id) { return engine().getRoomObject(room(), id, FLOOR); }).filter(Boolean) : [], at = room();
    if (!obj) return;
    const f = category === FLOOR && window.Room.floorItems[obj.id], state = f && f.stuff && f.stuff.state !== undefined ? String(f.stuff.state) : undefined;
    const typeId = typeOf(obj), turned = obj.getDirection().x, picture = /^poster(\d+)$/.exec(obj.type), group = all.length && planOf(all, obj), plan = group && (all.length > 1 || group.tiles[0].tool && group.parts[0].own) && group; // one wired too: with its settings
    letGo();
    if (window.__ghk_voorraad && !(window.Inventory && window.Inventory.loaded) && !window.__ghk_plaatsen.items().length) { /* while it loads again: as it was */ say('Inventaris laden…'); await window.__ghk_voorraad(); say(''); }
    if (room() !== at) return;
    if (plan) { begin(plan); return; }
    const list = have(category, typeId), item = picture && list.find(function(i) { return i.stuff && i.stuff.data && String(i.stuff.data.state) === picture[1]; }) || !picture && (state !== undefined && list.find(function(i) { return window.__ghk_plaatsen.stateOf(i) === state; }) || list[0]);
    if (item) window.__ghk_plaatsen.start(item, turned, state);
    else if (!toShop(category, typeId)) say('Geen ' + nameOf(category, typeId) + ' meer in je inventaris', true, 2500);
  }
  // The pieces with their place, and the tiles that the hotel's tool can copy: everything on it is chosen and stands on that tile
  function planOf(all, main) {
    const m = placeOf(main.id, main, FLOOR), chosen = new Set(all.map(function(o) { return o.id; })), tiles = new Map(), room1 = engine().getRoomObjects(room(), FLOOR).filter(function(o) { return o.id > 0; });
    let owner = false;
    try { owner = engine()._roomSessionManager.getSession(room()).isRoomOwner; } catch (_) {}
    const parts = all.map(function(o) {
      const l = placeOf(o.id, o, FLOOR), s = size(o), f = window.Room.floorItems[o.id], x = Math.round(l.x), y = Math.round(l.y);
      const p = { typeId: typeOf(o), x: x, y: y, z: l.z, turned: o.getDirection().x, w: s[0], h: s[1], state: f && f.stuff && +f.stuff.state || 0, own: /^wf_/.test(o.type), like: l, ghost: 0 };
      if (!tiles.has(x + ',' + y)) tiles.set(x + ',' + y, { x: x, y: y, parts: [], tool: false });
      tiles.get(x + ',' + y).parts.push(p);
      return p;
    });
    tiles.forEach(function(t) {
      t.parts.sort(function(a, b) { return a.z - b.z; });
      const there = room1.filter(function(o) { return covers(o, t.x, t.y, t.x, t.y); });
      t.tool = !!owner && !!stand() && t.parts.length <= 30 && (t.parts.length > 1 || t.parts[0].state > 0 || t.parts[0].own) && there.every(function(o) { const l = o.getLocation(); return chosen.has(o.id) && Math.round(l.x) === t.x && Math.round(l.y) === t.y; });
    });
    return { room: room(), x: Math.round(m.x), y: Math.round(m.y), parts: parts, tiles: Array.from(tiles.values()), jobs: [], busy: false, dx: 0, dy: 0, shown: false, down: null };
  }
  // A copy keeps its height above the floor, as with the tool of the hotel: this much higher is the floor there
  const rise = function(p, by) { return (floorAt(p.x + by.dx, p.y + by.dy) || 0) - (floorAt(p.x, p.y) || 0); };
  function begin(plan) {
    stopCopy();
    _copy = plan;
    if (_mouse) showCopy();
  }
  // What you clicked already still comes, as with placing; all: that goes away too
  function stopCopy(all) {
    const c = _copy;
    if (!c) return;
    _copy = null;
    if (all) c.jobs.length = 0;
    c.parts.forEach(function(p) { if (p.ghost) try { engine().removeRoomObjectFloor(c.room, p.ghost); } catch (_) {} });
    say('');
  }
  // What you have too few of: [type, how many], or null. Copies that are still on their way count too
  function lacking(c) {
    const need = new Map();
    c.parts.forEach(function(p) { need.set(p.typeId, (need.get(p.typeId) || 0) + 1); });
    for (const [typeId, n] of need) { const left = have(FLOOR, typeId).length - n * c.jobs.length; if (left < n) return [typeId, n - Math.max(0, left)]; }
    return null;
  }
  function showCopy() {
    const c = _copy, at = tileAt(c.parts[0].like, _mouse[0], _mouse[1]), moved = !c.shown || at.x - c.x !== c.dx || at.y - c.y !== c.dy;
    c.dx = at.x - c.x; c.dy = at.y - c.y; c.shown = true;
    if (moved) {
      c.fits = c.parts.every(function(p) { for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) if (floorAt(p.x + c.dx + i, p.y + c.dy + j) === null) return false; return true; });
      c.parts.slice(0, 400).forEach(function(p) {
        const to = point(p.like, p.x + c.dx, p.y + c.dy, p.z + rise(p, c)), e = engine();
        try {
          if (!p.ghost) { p.ghost = -(950000000 + ++_ghosts); e.addFurnitureFloor(c.room, p.ghost, p.typeId, to, point(p.like, p.turned, 0, 0), p.state, null, NaN, -1, 0, 0, '', false); }
          const o = e.getRoomObject(c.room, p.ghost, FLOOR);
          if (o) { o.setLocation(to); o.model.setValue('furniture_alpha_multiplier', c.fits ? 0.55 : 0.2); }
        } catch (_) {}
      });
    }
    const few = lacking(c);
    c.few = few;
    if (few) say('Te weinig: nog ' + few[1] + '× ' + nameOf(FLOOR, few[0]) + ' nodig, klik voor de shop', true);
    else say(c.fits ? c.parts.length + (c.parts.length === 1 ? ' meubel' : ' meubels') + ': klik om neer te zetten, Esc = stop' : 'Past hier niet', !c.fits);
  }
  let _own = false, _armed = false, _steps = null, _works = []; // armed: the copy tool is on, every step to a tile would copy there
  const _walk = function(x, y) { _own = true; try { window.sendPacket('OUT', 3320, '{i:' + x + '}{i:' + y + '}'); } finally { _own = false; } };
  window._outgoingManipulators.push(function(raw, id) { // your own steps wait until the tool is off
    if (id !== 3320 || !_armed || _own) return;
    const v = new DataView(raw);
    _steps = [v.getInt32(6), v.getInt32(10)];
    return { block: true };
  });
  const jobsLeft = function() { return _works.reduce(function(n, c) { return n + c.jobs.length; }, 0); };
  // One copy after another
  async function work(c) {
    if (c.busy) return;
    c.busy = true;
    _works.push(c);
    const build = window.__ghk_plaatsen, tool = stand(), here = function() { return room() === c.room; }, on = function(x, y) { return Object.values(window.Room.floorItems || {}).filter(function(f) { return +f.x === x && +f.y === y; }).length; };
    let ready = null; // the tile that is in the tool now
    const off = function() {
      if (!ready) return;
      ready = null; _armed = false;
      tool.tiles(false, false);
      tool.release('kopie');
      if (_steps && here()) _walk(_steps[0], _steps[1]);
      _steps = null;
    };
    let missed = 0;
    try {
      while (_works[0] !== c && here()) await _pause(50); // another group that you copied before this one
      while (c.jobs.length && here()) {
        const job = c.jobs[0];
        if (!_copy) say('Nog ' + jobsLeft() + (jobsLeft() === 1 ? ' kopie' : ' kopieën') + ' onderweg, Esc = weggooien');
        for (const t of c.tiles.filter(function(t) { return t.tool; })) {
          if (build.waiting()) off(); // placing uses the same tool
          while (here() && (build.waiting() || !tool.claim('kopie'))) await _pause(25);
          if (!here()) return;
          if (ready !== t) {
            ready = t; _armed = true;
            await _pause(tool.wait());
            tool.tiles(true, false); await _pause(100);
            _walk(t.x, t.y); await _pause(100);
            tool.tiles(true, true); await _pause(100);
            tool.tiles(false, true); await _pause(100);
            if (!here()) return;
          }
          const x = t.x + job.dx, y = t.y + job.dy, was = on(x, y), sent = performance.now();
          _walk(x, y);
          await _pause(100);
          while (here() && on(x, y) < was + t.parts.length && performance.now() - sent < 2500) await _pause(15);
          if (here() && on(x, y) < was + t.parts.length) missed += was + t.parts.length - on(x, y);
        }
        const single = c.tiles.filter(function(t) { return !t.tool; });
        if (single.length) { off(); await _pause(100); }
        if (!here()) return;
        single.forEach(function(t) { t.parts.forEach(function(p) { if (!build.put(p.typeId, p.x + job.dx, p.y + job.dy, round(p.z + rise(p, job)), p.turned, p.w, p.h, p.state)) missed++; }); });
        c.jobs.shift();
      }
    } finally {
      c.busy = false;
      _works.splice(_works.indexOf(c), 1);
      if (ready) { off(); setTimeout(function() { if (!_armed && tool.claim('kopie')) { tool.tiles(false, false); tool.release('kopie'); } }, 700); } // once more: it must not stay on
      if (missed && here()) say(missed + (missed === 1 ? ' meubel' : ' meubels') + ' niet gekopieerd', true, 3000);
      else if (!_copy && !_works.length) say('');
    }
  }
  window.addEventListener('mousemove', function(e) { if (_copy && !_copy.held) { _mouse = inRoom(e) ? [e.clientX, e.clientY] : _mouse; if (inRoom(e)) showCopy(); } }, true);
  window.addEventListener('mousedown', function(e) { if (_copy && inRoom(e)) { _copy.down = [e.clientX, e.clientY]; _copy.held = true; } }, true);
  window.addEventListener('mouseup', function() { if (_copy) _copy.held = false; }, true);
  ['click', 'dblclick'].forEach(function(t) {
    window.addEventListener(t, function(e) {
      const c = _copy;
      if (!c || !inRoom(e)) return;
      stop(e);
      if (t !== 'click' || !c.down || Math.hypot(e.clientX - c.down[0], e.clientY - c.down[1]) > 6) return; // the room was dragged
      _mouse = [e.clientX, e.clientY];
      showCopy();
      if (c.few) { const few = c.few; if (toShop(FLOOR, few[0])) stopCopy(); return; }
      if (!c.fits) return;
      c.jobs.push({ dx: c.dx, dy: c.dy });
      work(c);
    }, true);
  });
  window.addEventListener('keydown', function(e) {
    const el = e.composedPath()[0];
    if (e.key !== 'Escape' && !((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a' && !(el && el.value))) return;
    if (!_copy) { // once more: what still waits goes away
      if (!jobsLeft() || _it || _area || window.__ghk_plaatsen.holding()) return;
      stop(e);
      _works.forEach(function(c, i) { c.jobs.length = i ? 0 : Math.min(c.jobs.length, 1); }); // the one that is being made is finished
      return;
    }
    stop(e);
    stopCopy();
  }, true);

  // ── What is chosen ──
  function ids() { return _it ? [_it.id].concat(_more) : []; }
  function light() { if (window.__ghk_wired) window.__ghk_wired.select(_it ? ids() : null, _it && _it.category, _hideRest); }
  function choose(list, category) {
    const was = !!_it;
    if (!_box) make();
    _it = { id: list[0], category: category, room: room() };
    _more = list.slice(1);
    _box.classList.add('show');
    light();
    if (!was) draw();
  }
  // Some are gone: go on with the others
  function still() {
    const left = ids().filter(function(id) { return engine().getRoomObject(_it.room, id, _it.category); });
    if (_it.room !== room() || !left.length) return false;
    if (left.length !== 1 + _more.length) { _it.id = left[0]; _more = left.slice(1); light(); }
    return true;
  }
  const covers = function(obj, x1, y1, x2, y2) { const l = obj.getLocation(), s = size(obj), x = Math.round(l.x), y = Math.round(l.y); return x <= x2 && x + s[0] - 1 >= x1 && y <= y2 && y + s[1] - 1 >= y1; };

  // ── An area: Ctrl + Shift + dragging ──
  const SHAPES = ['M2.500 2.500h11v11h-11z', 'M8 2.500c3.600 0 6 1.700 6 4s-2.400 4-6 4-6-1.700-6-4 2.400-4 6-4M5.200 10.200c-1.700.300-2.200 2-.900 2.700 1.200.600 2.300-.500 1.700-1.500M4 13c.200 1 .900 1.600 2 1.700', 'M2.500 2l3.300 8.500 1.500-3.200L10.500 5.800zM12 9.500v5M9.500 12h5'].map(function(d, i) {
    return '<svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"><path' + (i ? '' : ' stroke-dasharray="2.800 2.400"') + ' d="' + d + '"/></svg>';
  });
  const SHAPE = function() { return SHAPES[_tool]; }; // the picture of the tool
  let _tool = 0; // 0 square, 1 lasso, 2 one by one: every click puts a furni in or takes it out
  // Ctrl + Shift: choose. Ctrl + Alt: out of what is chosen
  const areaKeys = function(e) { return !!e.ctrlKey && !!e.shiftKey !== !!e.altKey && (!e.altKey || !!_it); };
  let _area = null, _swallow = false, _press = null;
  const inRoom = function(e) { return e.target && e.target.tagName === 'CANVAS' && !e.target.closest('.nitro-card'); };
  const stop = function(e) { e.preventDefault(); e.stopImmediatePropagation(); };
  // All heights of the floor in this room, looked up again after a second
  let _levels = [0], _levelsAt = -1e9;
  function levels() {
    if (performance.now() - _levelsAt < 1000) return _levels;
    const map = engine().getFurnitureStackingHeightMap(room()), out = new Set();
    if (map) for (let x = 0; x < map.width; x++) for (let y = 0; y < map.height; y++) { const v = floorAt(x, y); if (v !== null) out.add(v); }
    _levelsAt = performance.now();
    return _levels = Array.from(out);
  }
  // The tile under a point of the screen, also when it is outside the room
  function tileAt(like, x, y) {
    const scr = function(px, py, pz) { return screen(point(like, px, py, pz)); };
    let z = 0, tx = 0, ty = 0, best = null;
    // Every height of the floor gives another tile there; the one in front that really has that height is what you see
    levels().forEach(function(l) {
      const o = scr(0, 0, l), a = scr(1, 0, l), d = scr(0, 1, l), ax = a[0] - o[0], ay = a[1] - o[1], dx = d[0] - o[0], dy = d[1] - o[1], det = ax * dy - ay * dx;
      const i = Math.round(((x - o[0]) * dy - (y - o[1]) * dx) / det), j = Math.round((ax * (y - o[1]) - ay * (x - o[0])) / det);
      if (floorAt(i, j) === l && (!best || i + j > best.x + best.y)) best = { x: i, y: j, z: l, floor: true };
    });
    if (best) return best;
    for (let i = 0; i < 4; i++) {
      const o = scr(0, 0, z), a = scr(1, 0, z), d = scr(0, 1, z), ax = a[0] - o[0], ay = a[1] - o[1], dx = d[0] - o[0], dy = d[1] - o[1], det = ax * dy - ay * dx;
      tx = Math.round(((x - o[0]) * dy - (y - o[1]) * dx) / det);
      ty = Math.round((ax * (y - o[1]) - ay * (x - o[0])) / det);
      const up = floorAt(tx, ty);
      if (up === null || up === z) break;
      z = up;
    }
    return { x: tx, y: ty, z: z, floor: floorAt(tx, ty) !== null };
  }
  // The furni that you see at this point of the screen
  function below(x, y) {
    try {
      const c = engine().getRoomInstanceRenderingCanvas(room(), 1), Point = c._mouseLocation.constructor, px = (x - c.screenOffsetX) / c.scale, py = (y - c.screenOffsetY) / c.scale;
      for (let i = c._activeSpriteCount - 1; i >= 0; i--) {
        const s = c.getExtendedSprite(i);
        if (!s || s.skipMouseHandling || !s.containsPixelPerfectPoint(new Point(px - s.x, py - s.y))) continue;
        for (const category of [FLOOR, WALL]) { const o = engine().getRoomObjects(room(), category).find(function(o) { return String(o.instanceId) === s.name; }); if (o && window.__ghk_wired && window.__ghk_wired.hidden(category, o.id)) break; if (o) return o.id > 0 ? { obj: o, category: category } : null; }
        return null;
      }
    } catch (_) {}
    return null;
  }
  const inside = function(p, poly) { // is the point in the shape
    let is = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (poly[i][1] > p[1] !== poly[j][1] > p[1] && p[0] < (poly[j][0] - poly[i][0]) * (p[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) is = !is;
    return is;
  };
  function shape() {
    const a = _area, end = a.pts[a.pts.length - 1];
    if (_tool === 2) return [];
    if (_tool === 1 && a.pts.some(function(p) { return Math.hypot(p[0] - a.x, p[1] - a.y) > 8; })) return a.pts; // a click is the tile, with the lasso too
    if (a.category === WALL) return [[a.x, a.y], [end[0], a.y], end, [a.x, end[1]]];
    const t = tileAt(a.like, end[0], end[1]);
    t.x += a.off[0]; t.y += a.off[1];
    const x1 = Math.min(a.tile.x, t.x), x2 = Math.max(a.tile.x, t.x), y1 = Math.min(a.tile.y, t.y), y2 = Math.max(a.tile.y, t.y);
    a.rect = [x1, y1, x2, y2];
    return [[x1 - 0.5, y1 - 0.5], [x2 + 0.5, y1 - 0.5], [x2 + 0.5, y2 + 0.5], [x1 - 0.5, y2 + 0.5]].map(function(p) { return screen(point(a.like, p[0], p[1], a.tile.z)); });
  }
  function found(category, poly) {
    return engine().getRoomObjects(room(), category).filter(function(o) {
      if (o.id < 1 || window.__ghk_wired && window.__ghk_wired.hidden(category, o.id)) return false;
      if (category === FLOOR && _area.category === FLOOR && _tool !== 1) return covers(o, _area.rect[0], _area.rect[1], _area.rect[2], _area.rect[3]);
      const l = o.getLocation(), s = category === FLOOR ? size(o) : [1, 1];
      return inside(screen(point(l, l.x + (s[0] - 1) / 2, l.y + (s[1] - 1) / 2, l.z)), poly);
    }).map(function(o) { return o.id; });
  }
  function showArea() {
    const a = _area, poly = shape(), end = a.pts[a.pts.length - 1];
    if (_tool === 2) { oneByOne(a, end); return; }
    let list = found(a.category, poly), category = a.category;
    if (!list.length || a.only && a.only !== category) { const other = a.category === FLOOR ? WALL : FLOOR, more = found(other, poly); if (more.length || a.only === other) { list = more; category = other; } else if (a.only) list = []; }
    if (a.minus) list = a.base.filter(function(id) { return list.indexOf(id) === -1; });
    else if (a.base.length) list = a.base.concat(list.filter(function(id) { return a.base.indexOf(id) === -1; }));
    a.path.setAttribute('points', poly.map(function(p) { return p.join(); }).join(' '));
    mark(a, list, category, end);
  }
  // The furni under the mouse; the first one says if the rest goes in or out too
  function oneByOne(a, end) {
    const under = below(end[0], end[1]);
    let category = a.only || a.is2;
    a.path.setAttribute('points', '');
    if (under && (!category || under.category === category)) {
      category = a.is2 = under.category;
      if (!a.hit) { a.hit = new Set(); a.out = a.minus || a.base.indexOf(under.obj.id) !== -1; }
      a.hit.add(under.obj.id);
    }
    const hit = a.hit || new Set();
    mark(a, a.out ? a.base.filter(function(id) { return !hit.has(id); }) : a.base.concat(Array.from(hit).filter(function(id) { return a.base.indexOf(id) === -1; })), category || FLOOR, end);
  }
  function mark(a, list, category, end) {
    a.list = list; a.is = category;
    a.sign.innerHTML = SHAPE() + '<span>' + (a.minus ? '−' + (a.base.length - list.length) : list.length) + '</span>';
    a.sign.style.left = end[0] + 18 + 'px';
    a.sign.style.top = end[1] - 34 + 'px';
    const key = category + ':' + list.join();
    if (key !== a.key) { a.key = key; if (window.__ghk_wired) window.__ghk_wired.select(list, category, false); }
  }
  function endArea(take) {
    const a = _area;
    if (!a) return;
    if (take) showArea();
    _area = null;
    a.svg.remove();
    a.sign.remove();
    if (take && a.list.length) choose(a.list, a.is);
    else if (a.base.length && !(take && a.out)) choose(a.base, a.only); // a miss keeps what you had
    else light();
  }
  // The middle button takes the furni under the mouse, with Ctrl it comes on top of what you had or goes out
  // of it. The left button stays with the hotel (change state, open a wired) and lets go of what you had
  const wiredOpen = function() { return !!document.querySelector('.nitro-wired'); };
  const ready = function() { const b = window.__ghk_plaatsen; return on('assen') && rights() && !_copy && !_area && !_drag && !wiredOpen() && !(b && b.busy()); };
  window.addEventListener('mousedown', function(e) {
    if (e.button !== 1 || !inRoom(e) || !on('assen') || !rights()) return;
    stop(e); // no scrolling by itself, and nothing of the hotel
    if (!ready()) return;
    const u = below(e.clientX, e.clientY);
    if (!u) { if (!e.ctrlKey) letGo(); return; }
    const id = u.obj.id, had = e.ctrlKey && _it ? ids() : [];
    if (had.length && _it.category !== u.category) return; // floor and wall furni do not go together
    const list = had.indexOf(id) === -1 ? had.concat(id) : had.filter(function(x) { return x !== id; });
    hide();
    if (list.length) choose(list, u.category);
  }, true);
  ['mouseup', 'auxclick'].forEach(function(t) { window.addEventListener(t, function(e) { if (e.button === 1 && inRoom(e) && on('assen') && rights()) stop(e); }, true); });
  // Alt + click takes a furni out of what you chose. With one furni Alt stays the hotel's own way to move it
  let _out = false;
  function takeOut(e) {
    const u = below(e.clientX, e.clientY), had = ids();
    if (!u || !_it || u.category !== _it.category || had.indexOf(u.obj.id) === -1) return;
    const list = had.filter(function(x) { return x !== u.obj.id; }), category = _it.category;
    hide();
    if (list.length) choose(list, category);
  }
  window.addEventListener('mousedown', function(e) {
    if (e.button !== 0 || !e.altKey || e.ctrlKey || e.shiftKey || !inRoom(e) || !_it || ids().length < 2 || !ready()) return;
    stop(e);
    _out = true;
    takeOut(e);
  }, true);
  window.addEventListener('mousemove', function(e) { if (!_out) return; stop(e); if (_it) takeOut(e); }, true);
  window.addEventListener('mouseup', function(e) { if (!_out) return; stop(e); _out = false; _swallow = true; }, true);
  window.addEventListener('blur', function() { _out = false; });
  window.addEventListener('mousedown', function(e) {
    _swallow = false;
    _press = inRoom(e) ? [e.clientX, e.clientY] : null;
    const build = window.__ghk_plaatsen;
    const like = !_copy && _press && e.button === 0 && areaKeys(e) && on('assen') && !(build && build.busy()) && rights() && (engine().getRoomObjects(room(), FLOOR)[0] || engine().getRoomObjects(room(), WALL)[0]);
    if (!like) return;
    stop(e);
    if (_tip) { _tip.remove(); _tip = null; }
    // What you had stays and the rest comes on top of it, also after letting go of the keys. A plain click or Esc starts over
    const minus = !!e.altKey, base = _it ? ids() : [], only = base.length ? _it.category : 0, under = below(e.clientX, e.clientY);
    hide();
    const l = like.getLocation(), tile = tileAt(l, e.clientX, e.clientY), at = under && under.category === FLOOR ? under.obj.getLocation() : null, svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(svg.namespaceURI, 'polygon'), sign = document.createElement('div');
    svg.id = '__as_vlak';
    sign.id = '__as_tel';
    svg.appendChild(path);
    svg.classList.toggle('min', minus); sign.classList.toggle('min', minus);
    document.body.append(svg, sign);
    _area = { minus: minus, out: minus, x: e.clientX, y: e.clientY, pts: [[e.clientX, e.clientY]], like: l, base: base, only: only,
      // Started on a furni: its own tile, not the floor you would see behind it
      off: at ? [Math.round(at.x) - tile.x, Math.round(at.y) - tile.y] : [0, 0], tile: at ? { x: Math.round(at.x), y: Math.round(at.y), z: floorAt(Math.round(at.x), Math.round(at.y)) || 0 } : tile,
      category: under ? under.category : tile.floor ? FLOOR : WALL, svg: svg, path: path, sign: sign, list: [], key: '' };
    showArea();
  }, true);
  window.addEventListener('mousemove', function(e) {
    if (!_area) return;
    stop(e);
    const last = _area.pts[_area.pts.length - 1];
    if (Math.hypot(e.clientX - last[0], e.clientY - last[1]) < 3) return;
    _area.pts.push([e.clientX, e.clientY]);
    showArea();
  }, true);
  window.addEventListener('mouseup', function(e) { if (!_area) return; stop(e); _swallow = true; endArea(true); }, true);
  window.addEventListener('click', function(e) {
    if (_swallow) { _swallow = false; stop(e); return; }
    if (_it && e.button === 0 && _press && inRoom(e) && Math.hypot(e.clientX - _press[0], e.clientY - _press[1]) < 6) hide(); // not when the room was dragged
  }, true);
  function letGo() {
    try { engine()._roomObjectEventHandler.deselectObject(room()); } catch (_) {}
    hide();
  }
  window.addEventListener('keydown', function(e) {
    if (!_it || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'a') return;
    const el = e.composedPath()[0], typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName || ''));
    if (typing && (el.value !== '' || !el.closest('.nitro-room-chatinput-component, [class*=chat-input]'))) return;
    stop(e);
    letGo();
  }, true);
  window.addEventListener('blur', function() { endArea(false); });
  window.addEventListener('keydown', function(e) { if (e.key === 'Escape' && (_area || _it)) { stop(e); if (_area) { _swallow = true; endArea(false); } else letGo(); } }, true);
  // The wheel: another shape while you drag, moving what you chose after it
  // Ctrl + Shift down: which shape it will be, next to the mouse
  let _tip = null, _mouse = null;
  function tip(e) {
    if (e.type === 'mousemove') _mouse = inRoom(e) ? [e.clientX, e.clientY] : null;
    const build = window.__ghk_plaatsen, is = areaKeys(e) && !!_mouse && !_area && !_drag && on('assen') && !(build && build.busy()) && rights();
    if (!is) { if (_tip) { _tip.remove(); _tip = null; } return false; }
    if (!_tip) { _tip = document.createElement('div'); _tip.id = '__as_tel'; document.body.appendChild(_tip); }
    _tip.innerHTML = SHAPE() + (e.altKey ? '<span>−</span>' : '');
    _tip.classList.toggle('min', !!e.altKey);
    _tip.style.left = _mouse[0] + 18 + 'px';
    _tip.style.top = _mouse[1] - 34 + 'px';
    return true;
  }
  ['keydown', 'keyup', 'mousemove', 'mousedown', 'mouseup'].forEach(function(t) { window.addEventListener(t, tip); });
  window.addEventListener('blur', function() { if (_tip) { _tip.remove(); _tip = null; } });
  let _notch = 0, _wheelEnd = 0;
  const other = function(by) { _tool = (_tool + (by > 0 ? 1 : 2)) % 3; };
  window.__ghk_gebied = function() { return !!_area; };
  window.addEventListener('wheel', function(e) {
    const by = e.deltaY || e.deltaX;
    if (by && !_area && inRoom(e) && tip(e)) {
      stop(e);
      if (performance.now() - _notch > 150) { _notch = performance.now(); other(by); tip(e); }
      return;
    }
    if (!by || !_area && (!_it || e.ctrlKey || !inRoom(e) || _drag && !_drag.wheel)) return;
    stop(e);
    if (_area) { if (performance.now() - _notch > 150) { _notch = performance.now(); other(by); showArea(); } return; }
    const axis = e.shiftKey ? 'x' : e.altKey && _it.category === FLOOR ? 'y' : 'z';
    if (_drag && _drag.axis !== axis) drop();
    if (!_drag) { start(axis, e); if (!_drag) return; _drag.wheel = true; }
    if (!step(by < 0 ? 1 : -1)) go(_drag.n + (by < 0 ? 1 : -1), false, _snap && _it.category === FLOOR);
    clearTimeout(_wheelEnd);
    _wheelEnd = setTimeout(function() { if (_drag && _drag.wheel) drop(); }, 250);
  }, { capture: true, passive: false });
  // The hotel's own keys: the click has to reach the furni under the axes
  const through = function(e) {
    if (_box) _box.classList.toggle('kies', areaKeys(e) || !!e.altKey && !e.ctrlKey && !e.shiftKey && ids().length > 1);
    _ctrl = !!e.ctrlKey && !e.shiftKey && !e.altKey; if (_box && !_drag) { _box.classList.toggle('door', areaKeys(e)); } };
  ['keydown', 'keyup', 'mousemove'].forEach(function(t) { window.addEventListener(t, through, true); });
  // A short press on Alt alone = Rest tonen. Alt with the mouse, the wheel or another key is something else
  let _tap = 0;
  window.addEventListener('keydown', function(e) {
    if (e.key === 'Alt' && e.repeat) return;
    _tap = e.key === 'Alt' && !e.ctrlKey && !e.shiftKey && !e.metaKey && _it && !_drag ? performance.now() : 0;
  }, true);
  ['mousedown', 'wheel'].forEach(function(t) { window.addEventListener(t, function() { _tap = 0; }, { capture: true, passive: true }); });
  window.addEventListener('blur', function() { _tap = 0; }); // Alt+Tab
  window.addEventListener('keyup', function(e) {
    if (e.key !== 'Alt' || !_tap) return;
    const short = performance.now() - _tap < 400;
    _tap = 0;
    if (!short || !_it) return;
    e.preventDefault(); // or the browser opens its menu
    toggleRest();
  }, true);

  // For the groups (groepen.js)
  window.__ghk_assen_keuze = {
    get: function() { return { ids: ids(), category: _it ? _it.category : 0 }; },
    set: function(list, category) {
      if (_copy) stopCopy();
      hide();
      if (list.length && on('assen') && rights() && !wiredOpen()) choose(list.slice(), category);
    }
  };

  // ── Drawing ──
  function arrow(a, x, y, dx, dy) {
    const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, ex = x + ux * LEN, ey = y + uy * LEN, w = 7, g = _lines[a];
    const d = 'M' + (x + ux * 6) + ' ' + (y + uy * 6) + 'L' + ex + ' ' + ey + 'M' + (ex - ux * 9 - uy * w) + ' ' + (ey - uy * 9 + ux * w) + 'L' + ex + ' ' + ey + 'L' + (ex - ux * 9 + uy * w) + ' ' + (ey - uy * 9 - ux * w);
    g.querySelectorAll('path').forEach(function(p) { p.setAttribute('d', d); });
    const t = g.lastChild;
    t.setAttribute('x', ex + ux * 12);
    t.setAttribute('y', ey + uy * 12);
  }
  function hide() { if (_it) { if (_drag && _drag.wheel) drop(); _it = null; _more = []; _drag = null; light(); if (_box) _box.classList.remove('show', 'sleept'); } }
  let _frame = 0;
  function draw() {
    cancelAnimationFrame(_frame); // chosen again in the same frame: still once per frame
    if (!_it) return;
    const obj = thing();
    if (!obj) { if (still()) _frame = requestAnimationFrame(draw); else hide(); return; }
    _frame = requestAnimationFrame(draw);
    const l = obj.getLocation(), wall = _it.category === WALL, s = size(obj), tall = obj.model.getValue('furniture_size_z') || 1;
    const mid = wall ? l : point(l, l.x + (s[0] - 1) / 2, l.y + (s[1] - 1) / 2, l.z + Math.min(tall, 3) / 2), at = screen(mid);
    ['x', 'y', 'z'].forEach(function(a) {
      const v = vector(obj, a), to = screen(point(l, mid.x + v[0], mid.y + v[1], mid.z + v[2]));
      _lines[a].style.display = wall && a === 'y' ? 'none' : '';
      arrow(a, at[0], at[1], to[0] - at[0], to[1] - at[1]);
    });
    _panel.style.left = at[0] + 'px';
    _panel.style.top = at[1] + LEN * 0.7 + 12 + 'px';
    _moveB.style.display = _more.length ? 'none' : '';
    _turn.title = wall ? 'Naar de andere muur, zelfde plek' : 'Draaien';
    _turn.style.display = wall || some(function(o) { return directions(o).length > 1; }) ? '' : 'none';
    _use.style.display = some(states) ? '' : 'none';
    STEPS.t.box.style.display = STEPS.z.box.style.display = wall ? 'none' : '';
    STEPS.p.box.style.display = _layerBox.style.display = wall ? '' : 'none';
    _dot.style.display = wall && !_more.length ? '' : 'none';
    _snapB.style.display = wall ? 'none' : '';
    _snapB.classList.toggle('aan', _snap || _ctrl); // also while Ctrl does it
    _restB.classList.toggle('aan', !_hideRest);
    if (wall) { _dot.setAttribute('transform', 'translate(' + at[0] + ' ' + at[1] + ')'); if (document.activeElement !== _layerIn) { const k = String(layerNow()); if (_layerIn.value !== k) _layerIn.value = k; } }
    const many = _more.length ? _more.length + 1 + ' meubels' : '', at3 = wall || many ? '' : [Math.round(l.x), Math.round(l.y), round(l.z)].join();
    if (_text.dataset.is !== many + at3 && !(at3 && _text.contains(document.activeElement))) {
      _text.dataset.is = many + at3;
      _text.textContent = many;
      _text.style.display = many || at3 ? '' : 'none';
      if (at3) at3.split(',').forEach(function(v, i) {
        const part = document.createElement('label'), name = document.createElement('b');
        part.className = 'plek';
        name.textContent = 'xyz'[i];
        name.style.color = COLORS['xyz'[i]];
        const field = document.createElement('input');
        field.type = 'text'; field.inputMode = 'decimal'; field.maxLength = 6; field.value = v;
        ['keydown', 'keyup', 'keypress'].forEach(function(t) { field.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') field.blur(); }); }); // hotel hotkeys
        field.addEventListener('focus', function() { field.select(); });
        field.addEventListener('change', function() { typed('xyz'[i], parseFloat(field.value.replace(',', '.'))); });
        field.addEventListener('blur', function() { _text.dataset.is = ''; });
        part.title = 'Typ de plaats en druk op Enter';
        part.append(name, field);
        _text.appendChild(part);
      });
    }
  }
  // The menu above a furni in the hotel's build mode: move, turn, pick up. Folded in it is only a foot,
  // like the menu of an avatar, so then it goes by what the hotel has selected
  const menu = document.createElement('style');
  menu.textContent = 'body.ghk-as .nitro-context-menu:has(> .menu-list-split-3 svg.fa-icon),body.ghk-as-nu .nitro-context-menu:has(> .menu-footer:only-child){display:none!important}';
  (document.head || document.documentElement).appendChild(menu);
  setInterval(function() {
    const e = engine(), h = e && e._roomObjectEventHandler, build = window.__ghk_plaatsen;
    document.body.classList.toggle('ghk-as', !!e && on('assen') && !!rights());
    const cat = h && h._selectedObjectId > 0 ? h._selectedObjectCategory : 0;
    document.body.classList.toggle('ghk-as-nu', !!e && on('assen') && rights() && (cat === FLOOR || cat === WALL));
    if (e) keepLayer();
    if (_copy && (_copy.room !== room() || !rights() || !on('assen') || build && build.holding())) stopCopy(_copy.room !== room() || !rights());
    if (_drag || _area || _copy) return;
    if (_it && (wiredOpen() || build && build.busy() || !on('assen') || !rights() || !still())) hide();
  }, 100);
})();

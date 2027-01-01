// Meubels plaatsen uit je inventaris (Build Mode > Beter plaatsen en Inkleuren).
//
// The server takes one piece per 0.355 s, no matter how fast or how many at a time you send (measured
// 2026-12-26). The copy tool of the hotel takes one per 0.1 s, in the order of sending (50 of 50
// arrived; at 0.085 s 1 of 30 got lost), so four or more of the same at one height go that way. The client waits for that answer before it gives you
// the next piece, so fast clicks were lost or made your avatar walk. Here a click never waits:
//  - a click puts a see-through copy on the tile and the next piece of the same kind on your mouse at
//    once; a queue sends them to the server, which replaces the copies one by one
//  - every piece is watched until the server says it left your inventory. No answer: it is tried again,
//    five times in all, the later ones with a pause (someone can be standing on the tile). It keeps
//    its place in the queue: only pieces that do not go on top of it can go first. What still fails keeps its copy, blinking, until you press "Opnieuw" or
//    the cross in the bar of bouw-teller.js
//  - moving the mouse a little while clicking is still a click; only a real drag moves the room
//  - two fast clicks are two pieces, not a double click; the next piece keeps the direction
//  - a click on a tile where the piece does not fit is ignored (the client took it off your mouse)
//  - Ctrl + holding the mouse button paints: every tile you pass gets a piece, side by side in steps
//    of the size of the furni, so without gaps or overlap, and not where this furni already is
//    With the building height on it also goes over what is there: only where this furni already covers
//    every tile at that height nothing is added.
//    On a wall: next to and above each other in steps of the picture plus the space of bouwstand.js,
//    on the wall you started on.
//    You first see it, and can add to it with Ctrl; the next click places it, Escape
//    or Ctrl+Z throws it away, also while you are still dragging
//  - Shift + dragging = a path from where you press to where you let go; every next drag adds one. Or
//    Shift + click on A and then on B, and so on. It is shown until you let go of Shift and click, and
//    Ctrl and Shift can add to the same plan ("Inkleuren eerst bekijken" off: placed at once). The wheel, H, or
//    the choice in the bar while Shift is down, fills the two corners next to every slanting step
//  - Ctrl + Shift + dragging = a rectangle, filled in steps of the furni; also Ctrl + Shift + click on two corners.
//    Shown first and placed with a click, like the path
//  - wall furni on the mouse: a click on the floor lets go of it (owner, 2026-12-27), a moved one goes back to its
//    place. Escape does that for every furni on the mouse
//  - stopping (Ctrl+A, Escape, the cross) lets go of the piece on the mouse; what you clicked already is still placed.
//    Stopping once more throws away what waits
//  - Alt + dragging up = a tower: as many on top of each other as the mouse is high, in steps of the
//    height of the furni. They are placed when you let go of the button
//  - pieces that wait for the server count for the height of a tile, so the next one goes on top
//  - wall furni with "Overal" on: anywhere, also on the floor, in the air and outside the room. The
//    server takes every place (measured 2026-12-26); only the client keeps you to the walls
//  - "Furni stackable" on: every furni can stand on every other. Each piece gets the building height of
//    what is there already, the highest point under it
//  - the server refuses a piece on the door and where someone stands, but moving one there is fine
//    (measured 2026-12-26): it is placed beside it at the right height and then moved
//  - dragging the room with a piece on the mouse: the spot you grabbed stays under the mouse and the
//    piece stays on its tile
//  - the client moves the preview from tile to tile in jumps -> it slides (Build Mode > Vloeiend voorbeeld)
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_plaatsfix) return;
  window.__ghk_plaatsfix = true;

  const PLACE = 1258, FURNI_GONE = 159; // out: place, in: FurniListRemove
  const AT_ONCE = 1;       // one by one is as fast, and nothing gets lost when the server is slow
  const MAX_QUEUE = 300;
  const TRIES = 5, PAUSE_MS = 1200; // pause before the third try and later
  const FAST_MS = 900;     // this long after a piece a click never ends the placing or walks
  const DRAG_PX = 6, CLICK_PX = 24, CLICK_MS = 180; // from here the room moves along; let go within these two and it was a click after all
  const FLOOR = 10, WALL = 20;

  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); }; // Build Mode > Opties
  let _engine = null, _dispatch = null, _place = null, _cancel = null;
  let _args = null;        // the piece on the mouse: arguments of processRoomObjectPlacement
  let _look = '';          // posters are one kind of furni: the picture that is being placed
  let _out = false;        // the last one of its kind is on its way
  let _mouse = null;       // arguments of the last mouse move over the room
  let _down = null;        // { args, at } while the mouse button is down
  let _brush = null;       // while painting
  let _plan = null;        // painted, waiting for the click that places it: a brush with list: "x,y" -> { text, loc, tiles, ghost }
  let _line = null;        // while making a path with Shift: a brush with { from, show, ghosts }
  let _eat = false;        // the click that ends painting
  let _tower = null;       // while making a tower: a brush with { n, ghosts, base, step }
  let _queue = [];         // { id, text, room, category, ghost, tries, timer, sent, tiles, typeId, not: not before, failed }
  let _known = {};
  let _speed = 350, _last = -1e9, _ghosts = 0;
  let _follow = -1e9, _going = false; // the client is about to go on with its own next piece

  const now = function() { return performance.now(); };
  const room = function() { return _engine.activeRoomId; };
  function _onMouse() { try { return _engine.getSelectedRoomObjectData(room()); } catch (_) { return null; } }
  const pending = function(id) { return _queue.some(function(q) { return q.id === id; }); };

  // The icon that is shown where the piece cannot stand: at the mouse, also while the room is dragged
  function _icon(canvas, x, y) {
    try {
      const e = _engine, icon = e.getOverlayIconSprite(e.getRenderingCanvasOverlay(e.getRoomInstanceRenderingCanvas(room(), canvas)), 'object_icon_sprite');
      if (!icon) return;
      const b = icon.getLocalBounds();
      icon.x = x - b.width / 2; icon.y = y - b.height / 2;
    } catch (_) {}
  }

  // ── The queue ──
  function _drop(q) {
    clearTimeout(q.timer);
    const i = _queue.indexOf(q);
    if (i !== -1) _queue.splice(i, 1);
    if (q.ghost) setTimeout(function() { try { _engine[q.category === FLOOR ? 'removeRoomObjectFloor' : 'removeRoomObjectWall'](q.room, q.ghost); } catch (_) {} }, q.done ? 60 : 0);
  }
  let _forcing = false, _later = 0;
  const _claim = function() { const t = window.__ghk_bouwstand; return !t || t.claim('plaatsen'); };
  // The turn for the tool (bouwstand.js) is kept as long as something is on its way
  function _pump() {
    _pumpOn();
    if (window.__ghk_bouwstand && !_copying && !_detouring && !_queue.some(function(q) { return q.sent; })) window.__ghk_bouwstand.release('plaatsen');
  }
  function _pumpOn() {
    _queue.filter(function(q) { return q.room !== room(); }).forEach(_drop);
    if (_forcing && !_queue.length) { _forcing = false; window.__ghk_bouwstand.force(null); }
    if (_copying || _detouring) return;
    if ((_wrong.length || _queue.some(function(q) { return !q.failed; })) && !_claim()) { clearTimeout(_later); _later = setTimeout(_pump, 60); return; }
    let busy = _queue.filter(function(q) { return q.sent; }).length;
    if (!busy && _wrong.length) { _repair(_wrong.shift()); return; }
    for (const q of _queue) {
      if (busy >= AT_ONCE) break;
      if (q.sent || q.failed || q.not > now() || _under(q)) continue;
      if (_startCopy(q)) return;
      if (!q.id && !(q.id = _spare(q) || _again(q))) { q.gone = true; continue; } // no copy left for it: see _tidy
      if (q.tiles && (q.tries > 0 || _taken(q.tiles))) { if (busy) break; _detour(q); return; }
      const quiet = (_forcing || q.h !== null) && window.__ghk_bouwstand.forced() !== q.h ? window.__ghk_bouwstand.wait() : 0;
      if (quiet) { setTimeout(_pump, quiet); return; } // or the height is ignored and it lands on that of the piece before
      busy++;
      q.sent = now();
      q.tries++;
      if (q.h === null && q.tiles && q.tries > 1 && _pile()) q.h = _exact({ x: q.tiles.x, y: q.tiles.y, z: q.z }); // "Furni stackable" was put on in the meantime
      if (_forcing || q.h !== null) { _forcing = q.h !== null; window.__ghk_bouwstand.force(q.h); }
      q.timer = setTimeout(function() { _silent(q); }, Math.max(2000, _speed * 5));
      window.sendPacket('OUT', PLACE, '{s:"' + q.id + ' ' + q.text + '"}');
    }
  }
  // ── On the door or under someone: beside it first, then moved ──
  const MOVE = 248, PICK = 3456;
  let _detouring = null;
  function _taken(t) {
    const on = function(x, y) { return x >= t.x && y >= t.y && x < t.x + t.w && y < t.y + t.h; };
    if (Object.values(window.Room.users || {}).some(function(u) { return on(+u.x, +u.y); })) return true;
    try { return on(+_engine.getRoomInstanceVariable(room(), 'room_door_x'), +_engine.getRoomInstanceVariable(room(), 'room_door_y')); } catch (_) { return false; }
  }
  // The nearest place without anyone on it
  function _beside(t) {
    const walls = _engine.getLegacyWallGeometry(room());
    for (let r = 1; r < 12; r++) for (let x = t.x - r; x <= t.x + r; x++) for (let y = t.y - r; y <= t.y + r; y++) {
      if (Math.max(Math.abs(x - t.x), Math.abs(y - t.y)) !== r) continue;
      let fine = !_taken({ x: x, y: y, w: t.w, h: t.h });
      for (let i = 0; fine && i < t.w; i++) for (let j = 0; fine && j < t.h; j++) try { fine = walls.isRoomTile(x + i, y + j); } catch (_) { fine = false; }
      if (fine) return { x: x, y: y };
    }
    return null;
  }
  const _until = async function(is, ms) { const t = now(); while (!is() && now() - t < ms) await _wait(15); return is(); };
  async function _detour(q) {
    const tool = window.__ghk_bouwstand, by = _beside(q.tiles), at = room(), id = q.id, here = function() { return window.Room.floorItems[id]; };
    if (!tool || !by) { q.failed = true; return; }
    const there = function() { const f = here(); return !!f && f.x === q.tiles.x && f.y === q.tiles.y; };
    let floor = 0;
    try { floor = _engine.getLegacyWallGeometry(at).getHeight(q.tiles.x, q.tiles.y); } catch (_) {}
    _detouring = q;
    q.sent = now();
    q.tries++;
    try {
      await _wait(tool.wait());
      tool.force(q.h === null ? Math.round((q.z - floor) * 100) / 100 : q.h, true);
      window.sendPacket('OUT', PLACE, '{s:"' + id + ' ' + by.x + ' ' + by.y + ' ' + q.dir + '"}');
      if (!await _until(here, 2000) || room() !== at) return;
      for (let i = 0; i < 4 && !there() && room() === at; i++) {
        await _wait(210); // the server needs this between two when the height is set
        window.sendPacket('OUT', MOVE, '{i:' + id + '}{i:' + q.tiles.x + '}{i:' + q.tiles.y + '}{i:' + q.dir + '}');
        await _until(there, 700);
      }
      if (room() !== at) return;
      if (there()) { q.done = true; _landed(q, id); _drop(q); return; }
      window.sendPacket('OUT', PICK, '{i:2}{i:' + id + '}'); // it may not lie around beside it
      await _until(function() { return !here(); }, 1000);
      q.id = 0;
      q.tries = TRIES;
    } finally {
      _detouring = null;
      tool.force(null);
      _forcing = false;
      if (!q.done) _silent(q); else setTimeout(_pump, 100);
    }
  }
  // ── A piece that got a height of its own is looked at once more: on another height it is moved ──
  const _wrong = []; // { id, x, y, dir, z, h, room }
  function _landed(q, id) {
    if (q.h === null || !q.tiles) return;
    setTimeout(function() {
      const f = window.Room.floorItems[id];
      if (q.room !== room() || !f || f.x !== q.tiles.x || f.y !== q.tiles.y || Math.abs(f.z - q.z) < 0.02) return;
      _wrong.push({ id: id, x: f.x, y: f.y, dir: f.facing, z: q.z, h: q.h, room: q.room });
      _pump();
    }, 80);
  }
  async function _repair(w) {
    const tool = window.__ghk_bouwstand, good = function() { const f = window.Room.floorItems[w.id]; return !f || Math.abs(f.z - w.z) < 0.02; };
    _detouring = w;
    try {
      for (let i = 0; i < 3 && !good() && room() === w.room; i++) {
        await _wait(Math.max(tool.wait(), i ? 210 : 0));
        tool.force(w.h, true);
        window.sendPacket('OUT', MOVE, '{i:' + w.id + '}{i:' + w.x + '}{i:' + w.y + '}{i:' + w.dir + '}');
        await _until(good, 700);
      }
    } finally {
      tool.force(null);
      _forcing = false;
      _detouring = null;
      setTimeout(_pump, 100);
    }
  }
  const _same = function(a, b) { const s = a.tiles, t = b.tiles; return !!s && !!t && s.x < t.x + t.w && t.x < s.x + s.w && s.y < t.y + t.h && t.y < s.y + s.h; };
  // An earlier piece that waits on the same tile
  function _under(q) {
    for (const o of _queue) { if (o === q) return false; if (_same(o, q)) return true; }
    return false;
  }
  // With few copies there is no other one to take: the one that was not taken before gets another chance
  function _again(q) {
    const held = _onMouse(), type = q.category === FLOOR ? 'S' : 'I', list = Object.values(_known).filter(function(i) { return i.type === type && i.typeId === q.typeId && !pending(i.placementId) && !(held && held.id === i.placementId); });
    const i = list.find(function(i) { return i.placementId === q.old; }) || list[0];
    return i ? i.placementId : 0;
  }
  // A see-through copy for which there is no furni any more (placed somewhere else meanwhile) goes away
  function _tidy() {
    if (_copying || _detouring || !window.Inventory || !window.Inventory.loaded) return;
    _queue.filter(function(q) { return !q.sent && (q.failed || q.gone); }).forEach(function(q) {
      if (q.id && !Object.values(_known).some(function(i) { return i.placementId === q.id; })) q.id = 0;
      if (q.id || _again(q)) { q.gone = false; return; }
      const held = _onMouse();
      if (!held || !_args || _args[3] !== q.typeId) _drop(q);
    });
  }
  function _spare(q) {
    if (q.tiles && (!_args || _args[3] !== q.typeId)) { const o = Object.values(window.Inventory.items || {}).find(function(i) { return i.type === 'S' && i.typeId === q.typeId && !pending(i.placementId) && !_bad.has(i.placementId); }); return o ? o.placementId : 0; }
    const i = _stock()[0], held = _onMouse(); return i ? i.placementId : held && _args && held.id === _args[1] ? (_cancel.call(_engine), _out = true, held.id) : 0;
  }

  // ── Fast: with the copy tool ──
  // Select a tile where this furni stands alone, then every "walk" to a tile copies it there: same
  // height, direction and state. The pieces come out of the inventory, the first ones first.
  // Strictly one by one: the next one goes when the server has shown this one in the room.
  const COPY_MS = 100, ARM_MS = 60, COPY_FROM = 4, LATE_MS = 2500;
  let _noCopy = -1e9; // until then the usual way: on a shaky connection the tool misses pieces
  let _answer = 0; // how long the server takes to show a copy; 0 = not known yet
  let _copying = null, _walk = null, _own = false;
  // The copy tool counts from the floor too (measured 2026-12-28): on a floor that is 2 higher the copy stands 2 higher
  const _over = function(q) { return q.over !== undefined ? q.over : q.z - _floor(q.tiles.x, q.tiles.y); };
  const _like = function(q, a) { return !q.sent && !q.failed && !q.placed && !!q.tiles && !_taken(q.tiles) && q.typeId === a.typeId && q.dir === a.dir && Math.abs(_over(q) - _over(a)) < 0.004 && _over(q) >= 0; };
  function _source(q, likes) { // likes: the states of the pieces that are in the inventory
    const items = Object.values(window.Room.floorItems || {}), set = _stand('s'), states = set !== null ? [set] : _like0 !== null ? [+_like0 || 0] : likes, w = q.tiles.w, h = q.tiles.h;
    const size = function(f) { const k = window.FurniData && window.FurniData.floor[f.typeId], a = k && k.xdim || 1, b = k && k.ydim || 1; return f.facing % 4 === 2 ? { x: f.x, y: f.y, w: b, h: a } : { x: f.x, y: f.y, w: a, h: b }; };
    const can = items.filter(function(f) { return f.typeId === q.typeId && f.facing === q.dir && Math.abs(f.z - _floor(f.x, f.y) - _over(q)) < 0.004 && f.stuff && (f.stuff.state === undefined || f.stuff.state === '' || states.indexOf(+f.stuff.state || 0) !== -1); }).slice(-12).reverse();
    if (!can.length) return null;
    const all = items.map(function(f) { return { f: f, tiles: size(f) }; });
    return can.find(function(f) { const mine = { tiles: { x: f.x, y: f.y, w: w, h: h } }; return !all.some(function(o) { return o.f !== f && _same(o, mine); }); }) || null;
  }
  // That kind is on the mouse, or nothing at all: you stopped and the rest is still being placed
  const _kindOk = function(typeId) { return _args ? _args[2] === FLOOR && _args[3] === typeId : !_onMouse(); };
  function _startCopy(first) {
    if (!first.tiles || first.placed || _taken(first.tiles) || !_kindOk(first.typeId) || !on('turbo') || now() < _noCopy || !window.__ghk_bouwstand || _queue.some(function(q) { return q.sent; })) return false;
    if (_queue.filter(function(q) { return _like(q, first); }).length < COPY_FROM) return false;
    const item = _args ? _stock()[0] : Object.values(_known).find(function(i) { return i.type === 'S' && i.typeId === first.typeId; });
    if (!item || item.stuff && item.stuff.category) return false; // with a badge, text, number: not all the same
    // Bought and used pieces mixed: every state that at least a third of them has will do
    const mine = _args ? _stock() : Object.values(_known).filter(function(i) { return i.type === 'S' && i.typeId === first.typeId; }), count = {};
    mine.forEach(function(i) { const s = +_stateOf(i) || 0; count[s] = (count[s] || 0) + 1; });
    const from = _source(first, Object.keys(count).filter(function(s) { return count[s] * 3 >= mine.length; }).map(Number));
    if (!from) return false;
    _copy(first, from);
    return true;
  }
  // A timer that never comes back would keep the queue waiting forever: the clock below ends it then
  const _waits = new Set();
  const _wait = function(ms) { return new Promise(function(r) { const w = { due: now() + ms, end: function() { _waits.delete(w); r(); } }; _waits.add(w); setTimeout(w.end, ms); }); };
  const _overdue = function() { _waits.forEach(function(w) { if (now() - w.due > 400) w.end(); }); };
  function _tile(x, y) { _own = true; try { window.sendPacket('OUT', 3320, '{i:' + x + '}{i:' + y + '}'); } finally { _own = false; } }
  async function _copy(first, from) {
    const ARM = Math.max(ARM_MS, Math.min(400, _answer));
    const tool = window.__ghk_bouwstand, at = room(), like = { typeId: first.typeId, dir: first.dir, over: _over(first) };
    _copying = like;
    _forcing = false;
    try {
      await _wait(tool.wait());
      tool.tiles(true, false); await _wait(ARM);
      _tile(from.x, from.y); await _wait(ARM);
      tool.tiles(true, true); await _wait(ARM);
      tool.tiles(false, true); await _wait(ARM);
      while (room() === at) {
        // Up to the first piece of another kind that something else waits for
        const q = _queue.find(function(x) { return _like(x, like) && !_under(x); });
        if (!q || !_kindOk(like.typeId)) break;
        _claim();
        q.placed = q.sent = now(); // one try this way, then as usual
        _tile(q.tiles.x, q.tiles.y);
        await _wait(COPY_MS);
        const most = _answer ? Math.max(1000, Math.min(4000, _answer * 4)) : 4000;
        while (!q.done && room() === at && now() - q.placed < most) await _wait(10);
        if (!q.done) { q.not = now() + LATE_MS; _noCopy = now() + 60000; break; } // it can still come: only then the usual way
      }
    } finally {
      tool.tiles(false, false);
      setTimeout(function() { if (!_copying) tool.tiles(false, false); }, 700); // once more: it must not stay on
      _queue.filter(function(q) { return q.stopped; }).forEach(_drop);
      _queue.forEach(function(q) { q.sent = 0; });
      _copying = null;
      if (_walk && room() === at) _tile(_walk[0], _walk[1]);
      _walk = null;
      setTimeout(_pump, ARM_MS);
    }
  }
  // The piece is in the room: placed, also when the message about the inventory did not come
  window.onPacket('ObjectAdd', function(p) {
    const f = p.parsed, q = f && !_copying && !_detouring && _queue.find(function(x) { return x.tiles && x.typeId === f.typeId && x.tiles.x === f.x && x.tiles.y === f.y && (x.id === f.id || x.old === f.id); });
    if (!q) return;
    setTimeout(function() { if (_queue.indexOf(q) === -1) return; q.done = true; _landed(q, f.id); _drop(q); _pump(); }, 150);
  });
  window.onPacket('ObjectAdd', function(p) {
    // Also when it comes late, or the same piece would be placed twice
    const f = p.parsed, q = f && _queue.find(function(x) { return x.placed && !x.done && x.typeId === f.typeId && x.tiles.x === f.x && x.tiles.y === f.y; });
    if (!q) return;
    q.done = true;
    _answer = _answer ? _answer + (now() - q.placed - _answer) * 0.3 : now() - q.placed;
    _drop(q);
    if (_out && !_queue.some(function(x) { return !x.failed; })) _last = now();
  });
  // Another piece of the same kind on the mouse, when the server took this one
  function _hold(item) {
    const hidden = !!(_brush || _plan || _line || _tower), dir = (_onMouse() || {}).dir, a = _args.slice();
    _cancel.call(_engine);
    if (!item) { _out = true; return; }
    a[1] = item.placementId;
    if (!_place.apply(_engine, a)) return;
    _args = a;
    if (hidden) { try { _engine.removeRoomObjectFloor(room(), item.placementId); } catch (_) {} return; }
    if (_mouse) _moveTo(_mouse);
    if (dir) _turn(dir.x);
  }
  window._outgoingManipulators.push(function(raw, id) { // your own steps wait until the tool is off
    if (id !== 3320 || !_copying || _own) return;
    const v = new DataView(raw);
    _walk = [v.getInt32(6), v.getInt32(10)];
    return { block: true };
  });

  const _bad = new Set(); // pieces the server did not take; forgotten when the inventory is loaded again
  function _silent(q) {
    q.sent = 0;
    if (q.stopped) { _drop(q); _pump(); return; }
    if (q.tries >= TRIES) { // and with it everything that had to go on top
      q.failed = true;
      _queue.forEach(function(o) { if (!o.sent && _queue.indexOf(o) > _queue.indexOf(q) && _same(o, q)) o.failed = true; });
    } else if (q.tries > 1) {
      if (q.tries === 2 && q.id) { _bad.add(q.id); q.old = q.id; q.id = 0; } // perhaps you do not have this one any more: take another
      q.not = now() + PAUSE_MS; setTimeout(_pump, PAUSE_MS + 20); }
    _pump();
  }
  setInterval(function() { // the ones that failed blink
    _overdue();
    try { _tidy(); } catch (_) {}
    const dim = Math.floor(now() / 500) % 2 ? 0.2 : 0.75;
    _queue.forEach(function(q) {
      const obj = q.failed && q.ghost && _engine.getRoomObject(q.room, q.ghost, q.category);
      if (obj) obj.model.setValue('furniture_alpha_multiplier', dim);
    });
  }, 500);
  const _busyOnes = function() { return _queue.filter(function(q) { return !q.failed; }); };
  function _ghost(id, category, typeId, loc, dir, alpha, exact) {
    try {
      const a = _args || [];
      if (category === FLOOR) _engine.addFurnitureFloor(room(), id, typeId, loc, dir, 0, a[5], parseFloat(a[4]), -1, 0, 0, '', false);
      else _engine.addFurnitureWall(room(), id, typeId, loc, dir, 0, a[4], 0);
      const obj = _engine.getRoomObject(room(), id, category);
      if (!obj) return false;
      if (category === WALL) loc = _deep(loc);
      const up = category === FLOOR && !exact ? _lift(loc) : null;
      if (up !== null) loc.z = up;
      obj.setLocation(loc); obj.setDirection(dir); obj.model.setValue('furniture_alpha_multiplier', alpha);
      return true;
    } catch (_) { return false; }
  }
  function _add(id, category, typeId, text, loc, dir, tiles, h) { // h: this height above the floor, whatever the setting is
    const q = { id: id, category: category, typeId: typeId, text: text, dir: +text.split(' ')[2], z: 0, placed: 0, room: room(), tries: 0, sent: 0, not: 0, failed: false, timer: 0, tiles: tiles || null, h: h === undefined ? null : h, ghost: -(900000000 + ++_ghosts) };
    if (!_ghost(q.ghost, category, typeId, loc, dir, 0.65, q.h !== null)) q.ghost = 0;
    if (tiles) { const up = q.h === null ? _lift(loc) : null; q.z = up === null ? loc.z : up; q.top = q.z + (_pile() ? _high(q.ghost && _engine.getRoomObject(room(), q.ghost, FLOOR), _tall(typeId).h) : _tall(typeId).h); }
    _queue.push(q);
    const used = window.__ghk_plaatsen.used, item = used && Object.values(_known).find(function(i) { return i.placementId === id; });
    if (item) used(item); // the last three of snelbalk.js
    _last = now();
    _pump();
  }

  // ── Heights ──
  const _pile = function() { return !!window.__ghk_bouwstand && window.__ghk_bouwstand.pile(); };
  // The building height for a piece that has to stand exactly there, or undefined: as the hotel does it
  function _exact(at) {
    if (!_pile()) return undefined;
    let floor = 0;
    try { floor = _engine.getLegacyWallGeometry(room()).getHeight(Math.trunc(at.x), Math.trunc(at.y)); } catch (_) {}
    return Math.round((at.z - floor) * 100) / 100;
  }
  // How high a furni is: as it stands in this room, else as measured (meubel-hoogte.js)
  function _tall(typeId) {
    const f = window.FurniData && window.FurniData.floor[typeId], known = f && window.__ghk_meubelhoogte ? window.__ghk_meubelhoogte(f.classname) : { h: 1, stack: false };
    const here = Object.values(window.Room.floorItems || {}).find(function(i) { return i.typeId === typeId && parseFloat(i.sizeZ) >= 0; });
    return { h: here ? parseFloat(here.sizeZ) : known.h, stack: known.stack };
  }
  // Some furni count as flat for the hotel but are not (0.001 high): then the height of the picture.
  // A box of 1 x 1 x h reaches 32 * h + 16 pixels above the middle of its first tile, a thin pole just 32 * h
  function _high(obj, h) {
    if (h >= 0.1 || !obj) return h;
    const g = _engine.getRoomInstanceGeometry(room(), 1), list = (obj.visualization && obj.visualization.sprites || []).filter(function(s) { return s.visible && s.width > 1 && s.height > 1 && s.alpha > 60 && s.blendMode !== 1; });
    if (!g || !list.length) return h;
    const up = -Math.min.apply(null, list.map(function(s) { return s.offsetY; })) * 64 / g.scale;
    const wide = (Math.max.apply(null, list.map(function(s) { return s.offsetX + s.width; })) - Math.min.apply(null, list.map(function(s) { return s.offsetX; }))) * 64 / g.scale;
    const seen = Math.round((up - Math.min(16, wide / 4)) / 32 * 20) / 20;
    return seen >= 0.2 ? Math.max(h, seen) : h;
  }
  // "Furni stackable": the highest top on every tile, without the furni that is being moved
  let _tops = null, _topsOf = 0, _topsAt = 0;
  ['ObjectAdd', 'ObjectUpdate', 'ObjectRemove', 'ObjectRemoveMultiple'].forEach(function(n) { window.onPacket(n, function() { _tops = null; }); });
  function _topMap(skip) {
    if (_tops && _topsOf === skip && now() - _topsAt < 400) return _tops;
    _tops = new Map(); _topsOf = skip; _topsAt = now();
    Object.values(window.Room.floorItems || {}).forEach(function(f) {
      const kind = window.FurniData && window.FurniData.floor[f.typeId], swap = f.facing % 4 === 2, a = kind && kind.xdim || 1, b = kind && kind.ydim || 1, w = swap ? b : a, h = swap ? a : b;
      const size = parseFloat(f.sizeZ) || 0, top = +f.z + (size >= 0.1 ? size : _high(_engine.getRoomObject(room(), f.id, FLOOR), size));
      for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
        const key = (f.x + x) + ',' + (f.y + y), t = _tops.get(key) || { top: -Infinity, own: false };
        if (+f.id === skip) t.own = true; else t.top = Math.max(t.top, top);
        _tops.set(key, t);
      }
    });
    return _tops;
  }
  const _moved = function() { const p = _onMouse(); return p && p.operation === 'OBJECT_MOVE' && p.category === FLOOR ? p.id : 0; };
  function _floor(x, y) { try { return _engine.getLegacyWallGeometry(room()).getHeight(Math.trunc(x), Math.trunc(y)); } catch (_) { return 0; } }
  function _topAt(x, y, hotel) {
    const t = _topMap(_moved()).get(x + ',' + y);
    if (!t) return hotel;
    return t.own ? Math.max(_floor(x, y), t.top) : Math.max(hotel, t.top);
  }

  // "Hoogte houden": what is moved or turned stays at its own height above the floor
  const _keep = function() { return !!window.__ghk_bouwstand && window.__ghk_bouwstand.keep(); };
  function _ownHeight(id) { const f = window.Room.floorItems && window.Room.floorItems[id]; return f ? Math.round((f.z - _floor(f.x, f.y)) * 100) / 100 : null; }
  let _keptAt = null, _keptTimer = 0;
  window._outgoingManipulators.push(function(raw, id) {
    if (id !== 248 || raw.byteLength < 10 || !_engine || !_keep() || window.__ghk_build && window.__ghk_build.working()) return;
    const tool = window.__ghk_bouwstand, set = tool.forced(), h = set === null || set === _keptAt ? _ownHeight(new DataView(raw).getInt32(6)) : null;
    if (h === null) return; // moved along the axes: that has a height of its own
    clearTimeout(_keptTimer);
    _keptAt = h;
    tool.force(h);
    _keptTimer = setTimeout(function() { if (tool.forced() === _keptAt) tool.force(null); _keptAt = null; }, 250);
  });

  // Put down where it stood, without having been anywhere else: that is no move. The server would put it on top
  // of what stands on it. In the hotel's own build mode every click on a furni does this: pressing takes it,
  // letting go puts it down.
  let _carried = { id: 0, away: false }, _grab = null, _stay = 0;
  function _carry() { // after every step of the mouse with a floor furni on it
    const id = _moved(), f = id && window.Room.floorItems[id], obj = f && _engine.getRoomObject(room(), id, FLOOR);
    if (id !== _carried.id) _carried = { id: id, away: false };
    if (!obj) return;
    const l = obj.getLocation();
    if (Math.round(l.x) !== f.x || Math.round(l.y) !== f.y) _carried.away = true;
  }
  function _putBack() { // at the click that puts it down
    _grab = null;
    _carry();
    const tool = window.__ghk_bouwstand;
    if (!_carried.id || _carried.away || tool && tool.any()) return; // with a height, state or direction set it does change something
    _stay = _carried.id;
    setTimeout(function() { _stay = 0; _carried = { id: 0, away: false }; }, 0);
  }
  window._outgoingManipulators.push(function(raw, id) {
    if (!_stay || id !== 248 || raw.byteLength < 22) return;
    const v = new DataView(raw), f = window.Room.floorItems[_stay];
    if (f && v.getInt32(6) === _stay && v.getInt32(10) === f.x && v.getInt32(14) === f.y && v.getInt32(18) === f.facing) return { block: true };
  });

  // The client only knows the height of what the server has placed. Here the waiting pieces count too
  function _heights() {
    const map = _engine.getFurnitureStackingHeightMap(room());
    if (!map || map.__ghk_wait) return map;
    map.__ghk_wait = true;
    const height = map.getTileHeight, valid = map.validateLocation;
    const on = function(x, y) { // the last waiting piece on this tile
      for (let i = _queue.length - 1; i >= 0; i--) { const q = _queue[i], t = q.tiles; if (t && !q.failed && q.room === room() && x >= t.x && y >= t.y && x < t.x + t.w && y < t.y + t.h) return q; }
      return null;
    };
    let under = null; // the tiles that were looked at last: the client asks for the height of the first one after it
    map.getTileHeight = function(x, y) {
      if (under && under.x === x && under.y === y && _pile()) return under.top;
      const q = _queue.length && on(x, y); return q ? q.top : _pile() ? _topAt(x, y, height.call(map, x, y)) : height.call(map, x, y);
    };
    map.validateLocation = function(x, y, w, h) {
      under = null;
      if (_keep() && (_moved() || !_onMouse())) { // moving and turning: it fits everywhere
        for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) if (!map.validPosition(i, j) || !map._isRoomTile[j * map._width + i]) return false;
        return true;
      }
      if (_stand('h') !== null) { // the building height is on: it stands in or over anything
        for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) if (!map.validPosition(i, j) || !map._isRoomTile[j * map._width + i]) return false;
        return true;
      }
      if (_pile()) {
        let top = -Infinity;
        for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) {
          if (!map.validPosition(i, j) || !map._isRoomTile[j * map._width + i]) return false;
          top = Math.max(top, map.getTileHeight(i, j));
        }
        under = { x: x, y: y, top: top };
        return true;
      }
      if (!_queue.length) return valid.apply(map, arguments);
      const was = [];
      for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) {
        const q = map.validPosition(i, j) && on(i, j), at = j * map._width + i;
        if (!q) continue;
        was.push([at, map._heights[at], map._isNotStackable[at]]);
        map._heights[at] = q.top;
        map._isNotStackable[at] = !_tall(q.typeId).stack;
      }
      try { return valid.apply(map, arguments); } finally { was.forEach(function(v) { map._heights[v[0]] = v[1]; map._isNotStackable[v[0]] = v[2]; }); }
    };
    return map;
  }

  // ── The next piece ──
  // Building on with a copy: the pieces in the same state go first (furni keep their state in the inventory)
  let _like0 = null;
  const _stateOf = function(i) { const s = i.stuff; return s ? String(s.state !== undefined ? s.state : s.data && s.data.state !== undefined ? s.data.state : 0) : '0'; };
  function _stock() {
    const inv = window.Inventory, a = _args, type = a && (a[2] === FLOOR ? 'S' : 'I'), held = _onMouse();
    if (!a || !inv) return [];
    if (inv.loaded) _known = inv.items; // while it loads again: as it was
    const list = Object.values(_known).filter(function(i) {
      return i.typeId === a[3] && i.type === type && (!held || held.id !== i.placementId) && !pending(i.placementId) && !_bad.has(i.placementId) && (!_look || JSON.stringify(i.stuff) === _look);
    });
    if (_like0 !== null) list.sort(function(p, q) { return (_stateOf(q) === _like0) - (_stateOf(p) === _like0); });
    return list;
  }
  // Bouwhoogte and richting (bouwstand.js): the server uses these, so the preview does too
  const _stand = function(k) { return window.__ghk_bouwstand ? window.__ghk_bouwstand.get(k) : null; };
  function _lift(at) { // at: a place on the floor -> its real height, or null when that is the same
    const move = _keep() && _moved(), h = move ? _ownHeight(move) : _stand('h');
    if (h === null) return null;
    let floor = 0;
    try { floor = _engine.getLegacyWallGeometry(room()).getHeight(Math.trunc(at.x), Math.trunc(at.y)); } catch (_) {}
    return floor + h === at.z ? null : floor + h;
  }
  // sure: this kind can stand that way. Then it also works while the piece is hidden, on a tile where it does not fit
  function _turn(dir, sure) {
    const p = _onMouse(), other = p && p.category === FLOOR && p.dir && p.dir.x !== dir, obj = other && _engine.getRoomObject(room(), p.id, FLOOR);
    if (!other || !obj && !sure || !_mouse) return;
    const can = obj && obj.model.getValue('furniture_allowed_directions'), to = Object.create(Object.getPrototypeOf(p.dir));
    if (can && can.length && can.indexOf(dir) === -1) return;
    to.assign(p.dir);
    to.x = dir;
    _engine._roomObjectEventHandler.updateSelectedObjectData(room(), p.id, p.category, p.loc, to, p.operation, p.typeId, p.instanceData, p.stuffData, p.state, p.animFrame, p.posture);
    _moveTo(_mouse);
  }
  function _next(dir) {
    const item = _stock()[0];
    _out = !item;
    if (!item) return false;
    const a = _args.slice();
    a[1] = item.placementId;
    if (!_place.apply(_engine, a)) return false;
    _args = a;
    if (_mouse) _moveTo(_mouse);
    if (dir) _turn(dir.x, true);
    return true;
  }

  // The client looks at one mouse move per frame; without this the piece can still be on the tile
  // before (or nowhere) when you click. And coming from another surface (wall, block, floor) the first
  // move only counts as "the mouse came in here", so it is given twice.
  // On a tile where it does not fit the piece is taken out of the room; when it comes back the client
  // has forgotten which way it was turned
  function _sameWay(move) {
    const was = _onMouse(), dir = was && was.category === FLOOR && was.dir && !_engine.getRoomObject(room(), was.id, FLOOR) ? was.dir.x : null, out = move(), p = dir === null ? null : _onMouse();
    if (p && p.id === was.id && p.dir && p.dir.x !== dir) _turn(dir);
    return out;
  }
  function _moveTo(at) {
    if (_anywhere() && !_plan && !_line && !_brush) { _air(at); return; }
    const move = at.slice(), canvas = _engine.getRoomInstanceRenderingCanvas(room(), at[0]);
    move[3] = 'mousemove';
    for (let i = 0; i < 2; i++) {
      if (canvas) { canvas._mouseCheckCount = 0; canvas._mouseOldX = -1e6; }
      _sameWay(function() { return _dispatch.apply(_engine, move); });
    }
  }
  // A worn mouse button gives two clicks within a few hundredths of a second; nobody clicks that fast
  const BOUNCE_MS = 80;
  let _bounce = { text: '', at: -1e9 };
  const _onFloor = function(e) { return !!e && /CLICK/.test(e.type) && e.tileXAsInt !== undefined && !!e.object && e.object.type === 'room'; };
  // Lets go of what is on the mouse: a new piece goes back to the inventory, a moved one to its place
  function _release() {
    const p = _onMouse();
    if (p && p.operation === 'OBJECT_MOVE') { _grab = null; _engine._roomObjectEventHandler.resetSelectedObjectData(room()); } else window.__ghk_plaatsen.stop();
  }
  // Asks the client what is under the mouse, without anything happening
  function _clickedFloor(args) {
    const handler = _engine._roomObjectEventHandler;
    let floor = false;
    handler.handleRoomObjectEvent = function(e) { if (_onFloor(e)) floor = true; };
    try { _dispatch.apply(_engine, args); } finally { delete handler.handleRoomObjectEvent; }
    return floor;
  }
  function _click(args) {
    _moveTo(args);
    const piece = _onMouse(), obj = piece && _engine.getRoomObject(room(), piece.id, piece.category);
    if (!piece) return _dispatch.apply(_engine, args);
    if (!obj) {
      if (piece.category === WALL && now() - _last > 300 && _clickedFloor(args)) { _release(); return; }
      // Where the piece cannot stand the client takes the ghost out of the room. A click on such a tile
      // or furni goes no further; next to the room there is no tile and the client cancels as always.
      const handler = _engine._roomObjectEventHandler, own = handler.handleRoomObjectEvent;
      handler.handleRoomObjectEvent = function(e) {
        if (e && /CLICK/.test(e.type) && (e.tileXAsInt !== undefined || e.object && e.object.type !== 'room' || now() - _last < FAST_MS)) return;
        return own.apply(this, arguments);
      };
      try { return _dispatch.apply(_engine, args); } finally { delete handler.handleRoomObjectEvent; }
    }
    // These have an extra step of their own in the client
    if (obj.model.getValue('furniture_is_stickie') !== undefined || obj.type === 'wf_trg_mobi_ssortants') { _args = null; return _dispatch.apply(_engine, args); }
    if (_queue.length >= MAX_QUEUE) return;
    const loc = obj.getLocation(), at = Object.create(Object.getPrototypeOf(loc)), dir = obj.getDirection();
    at.assign(loc);
    const turn = Object.create(Object.getPrototypeOf(dir));
    turn.assign(dir);
    let text, tiles = null;
    if (piece.category === FLOOR) {
      const s = _size(obj), x = Math.trunc(at.x), y = Math.trunc(at.y);
      tiles = { x: x, y: y, w: s.w, h: s.h };
      text = x + ' ' + y + ' ' + (turn.x / 45 % 8 + 8) % 8;
    } else text = _engine.getLegacyWallGeometry(room()).getOldLocationString(at, turn.x);
    if (piece.category === WALL) text = _layered(text);
    const again = text === _bounce.text && now() - _bounce.at < BOUNCE_MS;
    _bounce = { text: text, at: now() };
    if (again) return;
    _cancel.call(_engine);
    _add(piece.id, piece.category, piece.typeId, text, at, turn, tiles, piece.category === FLOOR ? _exact(at) : undefined);
    _next(turn);
  }

  // ── Painting: Ctrl + the mouse button held ──
  function _size(obj) {
    const w = Math.max(1, obj.model.getValue('furniture_size_x') || 1), h = Math.max(1, obj.model.getValue('furniture_size_y') || 1);
    return Math.floor((Math.trunc(obj.getDirection().x) + 45) % 360 / 90) % 2 ? { w: h, h: w } : { w: w, h: h };
  }
  const _screen = function(b, p) {
    const c = _engine.getRoomInstanceRenderingCanvas(room(), b.canvas), s = _engine.getRoomInstanceGeometry(room(), b.canvas).getScreenPoint(p);
    return [s.x * c.scale + c.width / 2 + c.screenOffsetX, s.y * c.scale + c.height / 2 + c.screenOffsetY];
  };
  // The place on the floor under a point of the screen. The floor can have several heights: every height gives
  // another tile there, and only one that really has that height counts; the one in front wins.
  // (Guessing and correcting from the height of the start jumped between two tiles at every step in the floor.)
  function _spot(b, x, y) {
    if (b.wall) return _wallSpot(b, x, y);
    const p = Object.create(Object.getPrototypeOf(b.loc)), scr = function(px, py, pz) { p.x = px; p.y = py; p.z = pz; return _screen(b, p); };
    const flat = function(up) {
      const z = b.z + up, o = scr(0, 0, z), a = scr(1, 0, z), d = scr(0, 1, z), ax = a[0] - o[0], ay = a[1] - o[1], dx = d[0] - o[0], dy = d[1] - o[1], det = ax * dy - ay * dx;
      return { x: ((x - o[0]) * dy - (y - o[1]) * dx) / det + b.dx, y: (ax * (y - o[1]) - ay * (x - o[0])) / det + b.dy };
    };
    const up = function(t) { return b.floor(Math.round(t.x), Math.round(t.y)); };
    let best = null;
    (b.levels || [0]).forEach(function(l) {
      const t = flat(l);
      if (up(t) === l && (!best || Math.round(t.x) + Math.round(t.y) > Math.round(best.x) + Math.round(best.y))) best = t;
    });
    if (best) b.seen = best;
    else { // on the side of a step: the tile you came from; next to the room: go on at the height of the start
      best = flat(0);
      if (up(best) !== null && b.seen) best = b.seen;
    }
    return best;
  }
  // All heights of the floor, counted from the one the painting starts on
  function _levels(floor) {
    const map = _engine.getFurnitureStackingHeightMap(room()), out = new Set([0]);
    if (map) for (let x = 0; x < map.width; x++) for (let y = 0; y < map.height; y++) { const v = floor(x, y); if (v !== null) out.add(v); }
    return Array.from(out);
  }
  // ── Layers of wall furni ──
  // The tile in ":w=X,Y l=OX,OY l" decides what is in front. X+k, Y+k and OY-16k is the same spot on
  // the screen, k layers to the front (tools/claude-maze/onderzoek/MUURMEUBELS.md).
  const _layer = function() { return window.__ghk_bouwstand ? window.__ghk_bouwstand.layer() : 0; };
  function _layered(text) {
    const k = _layer(), m = k && /^:w=(-?\d+),(-?\d+) l=(-?\d+),(-?\d+) ([lr])/.exec(text);
    if (!m) return text;
    const g = _engine.getLegacyWallGeometry(room()), x = +m[1], y = +m[2], up = g.getHeight(x + k, y + k) - g.getHeight(x, y);
    return ':w=' + (x + k) + ',' + (y + k) + ' l=' + m[3] + ',' + (+m[4] - 16 * k + Math.round(up * 16)) + ' ' + m[5];
  }
  function _deep(at) {
    const k = _layer(), p = Object.create(Object.getPrototypeOf(at));
    p.x = at.x + k; p.y = at.y + k; p.z = at.z + k;
    return p;
  }
  // ── Wall furni anywhere ──
  const _anywhere = function() { const p = window.__ghk_bouwstand && window.__ghk_bouwstand.anywhere(), m = p && _onMouse(); return m && m.category === WALL ? p : ''; };
  // The text for the server of any place in the room; the opposite of getLocation of the client: 16 to a tile
  function _wallText(at, degrees) {
    const g = _engine.getLegacyWallGeometry(room()), left = Math.round(degrees / 90) % 2 === 1, E = 1e-6;
    let x, y, ox;
    if (left) { x = Math.round(at.x - 0.5); y = Math.floor(at.y + 0.5 + E); ox = 16 - (at.y + 0.5 - y) * 16; }
    else { y = Math.round(at.y - 0.5); x = Math.floor(at.x + 0.5 + E); ox = (at.x + 0.5 - x) * 16; }
    let oy = (g.getHeight(x, y) - at.z) * 16 + (left ? 16 - ox : ox) / 2;
    if (!x && !y) { oy -= 16 - 16 * (g.getHeight(1, 1) - g.getHeight(0, 0)); x = y = 1; ox += 0; } // 0,0 means "choose yourself"
    return ':w=' + x + ',' + y + ' l=' + Math.round(ox) + ',' + Math.round(oy) + ' ' + (left ? 'l' : 'r');
  }
  // The place that is seen at this spot of the screen, on the tile that is there: in front of the floor
  // and the walls, behind what stands before it
  function _airSpot(args, like, side) {
    const b = { canvas: args[0] }, p = Object.create(Object.getPrototypeOf(like)), scr = function(x, y, z) { p.x = x; p.y = y; p.z = z; return _screen(b, p); };
    const o = scr(0, 0, 0), a = scr(1, 0, 0), d = scr(0, 1, 0), ax = a[0] - o[0], ay = a[1] - o[1], dx = d[0] - o[0], dy = d[1] - o[1], det = ax * dy - ay * dx, mx = args[1] - o[0], my = args[2] - o[1];
    const tx = Math.max(0, Math.round((mx * dy - my * dx) / det)), ty = Math.max(0, Math.round((ax * my - ay * mx) / det));
    if (side === 'l') { p.x = tx + 0.5; p.z = 0; p.y = (args[1] - o[0] - p.x * ax) / dx; } else { p.y = ty + 0.5; p.z = 0; p.x = (args[1] - o[0] - p.y * dx) / ax; }
    const s = _screen(b, p), up = _screen(b, Object.assign(Object.create(Object.getPrototypeOf(like)), { x: p.x, y: p.y, z: 1 }))[1] - s[1];
    p.z = (args[2] - s[1]) / up;
    return p;
  }
  // Puts the piece on the mouse there; the client itself takes it away outside a wall
  function _air(args) {
    const side = _anywhere(), piece = _onMouse(), e = _engine;
    let obj = e.getRoomObject(room(), piece.id, WALL);
    const like = obj ? obj.getLocation() : piece.loc || piece.dir, at = _airSpot(args, like, side), dir = Object.create(Object.getPrototypeOf(like));
    dir.x = side === 'l' ? 90 : 180; dir.y = 0; dir.z = 0;
    if (!obj) { e.addFurnitureWall(room(), piece.id, piece.typeId, at, dir, 0, _args ? _args[4] : piece.instanceData, 0); obj = e.getRoomObject(room(), piece.id, WALL); }
    if (!obj) return null;
    obj.setLocation(at); obj.setDirection(dir);
    obj.model.setValue('furniture_alpha_multiplier', 0.5);
    try { e.setObjectMoverIconSpriteVisible(false); } catch (_) {}
    return { obj: obj, piece: piece, at: at, dir: dir };
  }
  function _airClick(args) {
    const a = _air(args);
    if (!a) return;
    const text = _layered(_wallText(a.at, a.dir.x));
    if (a.piece.operation === 'OBJECT_MOVE') {
      window.sendPacket('OUT', 168, '{i:' + a.piece.id + '}{s:"' + text + '"}');
      a.obj.model.setValue('furniture_alpha_multiplier', 1);
      _engine._roomObjectEventHandler.resetSelectedObjectData(room());
      return;
    }
    if (_queue.length >= MAX_QUEUE) return;
    _cancel.call(_engine);
    _add(a.piece.id, WALL, a.piece.typeId, text, a.at, a.dir, null);
    if (_next(null)) _air(args);
  }
  // ── Painting a wall ──
  // x and y are now the distance to the first piece along the wall and upwards, in tiles
  function _wallSpot(b, x, y) {
    const o = _screen(b, b.loc), a = _screen(b, _along(b, 1, 0)), u = _screen(b, _along(b, 0, 1));
    const ax = a[0] - o[0], ay = a[1] - o[1], ux = u[0] - o[0], uy = u[1] - o[1], det = ax * uy - ay * ux;
    return { x: ((x - o[0]) * uy - (y - o[1]) * ux) / det + b.dx, y: (ax * (y - o[1]) - ay * (x - o[0])) / det + b.dy };
  }
  function _along(b, along, up) {
    const p = Object.create(Object.getPrototypeOf(b.loc));
    ['x', 'y', 'z'].forEach(function(k) { p[k] = b.loc[k] + b.side[k] * along + b.up[k] * up; });
    return p;
  }
  // The size of the picture on the wall in tiles. The sprite is as wide as the furni, but leans: half its width comes on top of the height
  function _picture(obj, canvas) {
    const g = _engine.getRoomInstanceGeometry(room(), canvas), list = (obj.visualization && obj.visualization.sprites || []).filter(function(s) { return s.visible && s.width > 1 && s.height > 1; });
    if (!list.length) return { w: obj.model.getValue('furniture_size_x') || 1, h: obj.model.getValue('furniture_size_z') || 1 };
    const span = function(at, size) { return (Math.max.apply(null, list.map(function(s) { return s[at] + s[size]; })) - Math.min.apply(null, list.map(function(s) { return s[at]; }))) * 64 / g.scale; };
    const w = span('offsetX', 'width'), h = span('offsetY', 'height');
    return { w: w / 32, h: (h - w / 2 > 4 ? h - w / 2 : h) / 32 };
  }
  function _startWall(args, line) {
    const handler = _engine._roomObjectEventHandler, own = handler.handleWallItemMove;
    let wall = null; // the wall under the mouse: its corner, and along and up as vectors
    handler.handleWallItemMove = function(o, d, corner, along, up) { wall = { corner: corner, along: along, up: up }; return own.apply(this, arguments); };
    const air = _anywhere() && _air(args);
    if (air) { const left = air.dir.x === 90; wall = { corner: air.at, along: { x: left ? 0 : 1, y: left ? 1 : 0, z: 0 }, up: { x: 0, y: 0, z: 1 } }; delete handler.handleWallItemMove; }
    else try { _moveTo(args); } finally { delete handler.handleWallItemMove; }
    const piece = _onMouse(), obj = piece && _engine.getRoomObject(room(), piece.id, WALL);
    if (!wall || !obj || obj.model.getValue('furniture_is_stickie') !== undefined) return false;
    const l = obj.getLocation(), copy = function(v, by) { const p = Object.create(Object.getPrototypeOf(l)); p.x = v.x * by; p.y = v.y * by; p.z = v.z * by; return p; };
    const len = function(v) { return Math.hypot(v.x, v.y, v.z); }, size = _picture(obj, args[0]), gap = (window.__ghk_bouwstand ? window.__ghk_bouwstand.gap() : 0) / 32;
    const b = { wall: true, air: !!air, canvas: args[0], typeId: piece.typeId, loc: copy(l, 1), dir: copy(obj.getDirection(), 1), side: copy(wall.along, 1 / len(wall.along)), up: copy(wall.up, 1 / len(wall.up)),
      w: Math.max(1 / 32, size.w + gap), h: Math.max(1 / 32, size.h + gap), dx: 0, dy: 0, done: new Set(), taken: [], last: null, stopped: false };
    const from = function(p) { // along and up from the first piece
      const d = { x: p.x - b.loc.x, y: p.y - b.loc.y, z: p.z - b.loc.z };
      return [d.x * b.side.x + d.y * b.side.y + d.z * b.side.z, d.x * b.up.x + d.y * b.up.y + d.z * b.up.z];
    };
    // What fits on the wall, as the client checks it: half the furni from the sides, its centre and top from below and above
    const sx = obj.model.getValue('furniture_size_x') || 1, sz = obj.model.getValue('furniture_size_z') || 1, cz = obj.model.getValue('furniture_center_z') || 0, c = from(wall.corner);
    b.fits = air ? [-1e9, 1e9, -1e9, 1e9] : [c[0] + sx / 2, c[0] + len(wall.along) - sx / 2, c[1] + cz, c[1] + len(wall.up) - (sz - cz)];
    _engine.getRoomObjects(room(), WALL).forEach(function(o) {
      if (o === obj || o.model.getValue('furniture_type_id') !== b.typeId || o.getDirection().x !== b.dir.x) return;
      const s = _screen(b, o.getLocation()), t = _wallSpot(b, s[0], s[1]); // as you see it, whatever its layer
      b.taken.push([t.x, t.y]);
    });
    const at = _wallSpot(b, args[1], args[2]);
    b.dx = -at.x; b.dy = -at.y;
    b.last = { x: 0, y: 0 };
    if (line) _line = b; else _brush = b;
    b.room = room();
    if (on('bevestigen')) b.list = new Map();
    try { _engine.removeRoomObjectWall(room(), piece.id); } catch (_) {}
    _dab(b, b.last);
    return true;
  }
  function _wallFree(b, i, j) {
    const x = i * b.w, y = j * b.h, E = 0.001;
    if (x < b.fits[0] - E || x > b.fits[1] + E || y < b.fits[2] - E || y > b.fits[3] + E) return null;
    if (b.taken.some(function(t) { return Math.abs(t[0] - x) < b.w * 0.9 && Math.abs(t[1] - y) < b.h * 0.9; })) return null;
    const loc = _along(b, x, y), text = b.air ? _wallText(loc, b.dir.x) : _engine.getLegacyWallGeometry(room()).getOldLocationString(loc, b.dir.x);
    return text ? { text: _layered(text), loc: loc, tiles: null } : null;
  }
  // Both make the brush and put the first piece down; line: for a path
  function _startBrush(args, line) {
    if ((_onMouse() || {}).category === WALL) return _startWall(args, line);
    _moveTo(args);
    const piece = _onMouse(), obj = piece && piece.category === FLOOR && _engine.getRoomObject(room(), piece.id, FLOOR);
    if (!obj || obj.model.getValue('furniture_is_stickie') !== undefined) return false;
    const s = _size(obj), l = obj.getLocation(), loc = Object.create(Object.getPrototypeOf(l)), dir = Object.create(Object.getPrototypeOf(l)), walls = _engine.getLegacyWallGeometry(room());
    loc.assign(l); dir.assign(obj.getDirection());
    const map = _engine.getFurnitureStackingHeightMap(room()); // next to the map the walls still give a height, of a tile that is not there
    const high = function(x, y) { try { return x >= 0 && y >= 0 && (!map || x < map.width && y < map.height) && walls.isRoomTile(x, y) ? walls.getHeight(x, y) : null; } catch (_) { return null; } }, base = high(loc.x, loc.y);
    const b = { canvas: args[0], w: s.w, h: s.h, sw: s.w, sh: s.h, x: loc.x, y: loc.y, loc: loc, dir: dir, dx: 0, dy: 0, typeId: piece.typeId, any: obj.model.getValue('furniture_always_stackable') === 1,
      done: new Set(), taken: new Map(), last: null, stopped: false, // taken: "x,y" -> heights of this kind of furni
      floor: function(x, y) { const v = high(x, y); return v === null || base === null ? null : v - base; } };
    b.levels = _levels(b.floor);
    // Where this kind of furni is already; next to one of the same size the pieces follow on from it
    const kind = window.FurniData && window.FurniData.floor[b.typeId], own = [];
    Object.values(window.Room.floorItems || {}).forEach(function(f) {
      if (f.typeId !== b.typeId) return;
      const swap = f.facing % 4 === 2, w = kind && kind.xdim || s.w, h = kind && kind.ydim || s.h;
      own.push({ x: f.x, y: f.y, w: swap ? h : w, h: swap ? w : h, z: +f.z });
    });
    _queue.forEach(function(q) { if (q.typeId === b.typeId && q.tiles) own.push({ x: q.tiles.x, y: q.tiles.y, w: q.tiles.w, h: q.tiles.h, z: q.z }); });
    own.forEach(function(t) {
      for (let x = 0; x < t.w; x++) for (let y = 0; y < t.h; y++) { const key = (t.x + x) + ',' + (t.y + y); if (b.taken.has(key)) b.taken.get(key).push(t.z); else b.taken.set(key, [t.z]); }
      if (t.w === s.w && t.h === s.h && loc.x >= t.x && loc.y >= t.y && loc.x < t.x + t.w && loc.y < t.y + t.h) { b.x = t.x; b.y = t.y; }
    });
    // Pointing at the side of a block is not pointing at the floor behind it: start from the preview
    // The height the mouse points at: the preview stands on it, but with a building height on it hangs above or below it
    const top = _topMap(0).get(loc.x + ',' + loc.y), hit = function(p) { return Math.round(p.x) === loc.x && Math.round(p.y) === loc.y; };
    const planes = (_stand('h') === null ? [loc.z, base] : [base, top && top.top, loc.z]).filter(function(z) { return isFinite(z) && z !== null; });
    let at = null;
    for (const z of planes) { b.z = z; b.seen = null; at = _spot(b, args[1], args[2]); if (hit(at)) break; }
    if (!hit(at)) {
      b.z = planes[0]; b.seen = null;
      at = _spot(b, args[1], args[2]);
      b.dx = loc.x - at.x; b.dy = loc.y - at.y;
      at = { x: loc.x, y: loc.y };
    }
    b.last = b.seen = at;
    if (line) _line = b; else _brush = b;
    b.room = room();
    if (on('bevestigen')) b.list = new Map();
    try { _engine.removeRoomObjectFloor(room(), piece.id); } catch (_) {}
    _dab(b, b.last);
    return true;
  }
  // The floor or wall in steps of the furni, counted from the first piece
  function _cell(b, at) {
    if (b.wall) return [Math.round(at.x / b.w), Math.round(at.y / b.h)];
    return [Math.floor((Math.round(at.x) - b.x) / b.sw), Math.floor((Math.round(at.y) - b.y) / b.sh)];
  }
  function _dab(b, at) { _fill(b, _cell(b, at)); }
  function _fill(b, cell) {
    const key = cell.join();
    if (b.stopped || b.done.has(key)) return;
    const to = _free(b, cell[0], cell[1]);
    if (!to) return; // not remembered: with the building height on it can fit after all
    b.done.add(key);
    if (!b.list) { _paintOne(b, to.text, to.loc, to.tiles, to.h); return; }
    if (b.list.size >= Math.min(_stock().length + 1, MAX_QUEUE - _queue.length)) { b.stopped = true; return; }
    to.ghost = -(900000000 + ++_ghosts);
    _ghost(to.ghost, b.wall ? WALL : FLOOR, b.typeId, to.loc, b.dir, 0.5);
    b.list.set(key, to);
  }
  // What goes there, or null when it does not fit or this furni is there already
  function _free(b, cx, cy) {
    if (b.wall) return _wallFree(b, cx, cy);
    const x = b.x + cx * b.sw, y = b.y + cy * b.sh, map = _heights(), set = _stand('h');
    let covered = 0;
    for (let i = 0; i < b.w; i++) for (let j = 0; j < b.h; j++) {
      const there = b.taken.get((x + i) + ',' + (y + j));
      if (!there) continue;
      if (set === null) return null;
      if (there.some(function(z) { return Math.abs(z - _floor(x, y) - set) < 0.02; })) covered++;
    }
    if (covered === b.w * b.h) return null;
    if (!map || !map.validateLocation(x, y, b.w, b.h, -100, -100, b.w, b.h, b.any)) return null;
    const loc = Object.create(Object.getPrototypeOf(b.loc));
    loc.x = x; loc.y = y; loc.z = map.getTileHeight(x, y);
    return { text: x + ' ' + y + ' ' + (b.dir.x / 45 % 8 + 8) % 8, loc: loc, tiles: { x: x, y: y, w: b.w, h: b.h }, h: _exact(loc) };
  }
  function _paintOne(b, text, loc, tiles, h) {
    if (_queue.length >= MAX_QUEUE) { b.stopped = true; return; }
    const held = _onMouse(), item = _stock()[0], id = item ? item.placementId : held && held.id; // the one on the mouse goes last
    if (!id) { b.stopped = true; return; }
    if (!item) { _cancel.call(_engine); _out = b.stopped = true; }
    _add(id, b.wall ? WALL : FLOOR, b.typeId, text, loc, b.dir, tiles, h);
  }
  function _paint(args) {
    const b = _brush, to = _spot(b, args[1], args[2]), from = b.last, n = Math.min(400, Math.max(1, Math.ceil(Math.max(Math.abs(to.x - from.x) / b.w, Math.abs(to.y - from.y) / b.h) * 3 * (b.wall ? 1 : Math.max(b.w, b.h)))));
    for (let i = 1; i <= n; i++) _dab(b, { x: from.x + (to.x - from.x) * i / n, y: from.y + (to.y - from.y) * i / n });
    b.last = to;
  }
  // ── A path: Shift + click ──
  // All steps from a to b; a slanting step also gets the two corners beside it when they are on
  function _route(a, b, corners) {
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])), out = [a];
    let was = a;
    for (let i = 1; i <= n; i++) {
      const to = [a[0] + Math.round((b[0] - a[0]) * i / n), a[1] + Math.round((b[1] - a[1]) * i / n)];
      if (corners && to[0] !== was[0] && to[1] !== was[1]) out.push([to[0], was[1]], [was[0], to[1]]);
      out.push(to);
      was = to;
    }
    return out;
  }
  const _corners = function() { return !!window.__ghk_bouwstand && window.__ghk_bouwstand.corners(); };
  // Ctrl + Shift: all steps in the rectangle between a and b, row by row from a
  function _block(a, b) {
    const out = [], dx = b[0] < a[0] ? -1 : 1, dy = b[1] < a[1] ? -1 : 1;
    for (let y = a[1]; y !== b[1] + dy && out.length < 5000; y += dy) for (let x = a[0]; x !== b[0] + dx; x += dx) out.push([x, y]);
    return out;
  }
  const _cells = function(b, from, to) { return b.rect ? _block(from, to) : _route(from, to, _corners()); };
  function _startLine(args) {
    if (_plan) { _line = _plan; _plan = null; _line.last = _spot(_line, args[1], args[2]); _dab(_line, _line.last); }
    else { if (!_startBrush(args, true)) return false; }
    _line.rect = !!args[5];
    _line.from = _line.press = _cell(_line, _line.last);
    _line.ghosts = new Map(); // "x,y" -> id
    _line.look = '';
    _line.args = args;
    if (_line.stopped) _endLine();
    return true;
  }
  // Dragging: from where the button went down; clicking: from the last point
  const _dragged = function(b, to) { return !!b.press && b.press.join() !== to.join(); };
  const _begin = function(b, to) { return _dragged(b, to) ? b.press : b.from; };
  function _showLine(args) {
    const b = _line;
    if (args) b.args = args;
    const to = _cell(b, _spot(b, b.args[1], b.args[2])), begin = _begin(b, to), look = (begin || []).join() + '>' + to.join() + _corners() + '/' + !!b.rect + _layer() + '/' + _stand('h');
    b.to = to;
    if (b.look === look) return;
    if (b.look && b.look.split(/true|false/)[1] !== look.split(/true|false/)[1]) _hideLine(b); // other height or layer
    b.look = look;
    const want = new Map(), most = Math.min(_stock().length + 1, MAX_QUEUE - _queue.length) - (b.list ? b.list.size : 0);
    for (const cell of begin ? _cells(b, begin, to) : []) {
      if (want.size >= most) break;
      const key = cell.join();
      if (want.has(key) || b.done.has(key)) continue;
      const spot = _free(b, cell[0], cell[1]);
      if (spot) want.set(key, spot);
    }
    b.ghosts.forEach(function(id, key) { if (!want.has(key)) { _unghost(b, id); b.ghosts.delete(key); } });
    want.forEach(function(spot, key) {
      if (b.ghosts.has(key)) return;
      const id = -(900000000 + ++_ghosts);
      if (_ghost(id, b.wall ? WALL : FLOOR, b.typeId, spot.loc, b.dir, 0.4)) b.ghosts.set(key, id);
    });
  }
  function _unghost(b, id) { try { _engine[b.wall ? 'removeRoomObjectWall' : 'removeRoomObjectFloor'](b.room, id); } catch (_) {} }
  function _hideLine(b) { b.ghosts.forEach(function(id) { _unghost(b, id); }); b.ghosts.clear(); b.look = ''; }
  function _pressLine(args) {
    const b = _line;
    if (b.rect !== !!args[5]) { b.rect = !!args[5]; b.from = null; } // a path and a rectangle do not go on from each other
    b.press = _cell(b, _spot(b, args[1], args[2]));
    if (!b.from) b.from = b.press; // after a drag a new path starts here
    _showLine(args);
  }
  // The button goes up: the path that you see is added
  function _upLine() {
    const b = _line;
    if (!b || !b.press) return;
    _showLine();
    const route = _cells(b, _begin(b, b.to), b.to);
    _hideLine(b);
    route.forEach(function(cell) { _fill(b, cell); });
    b.from = _dragged(b, b.to) ? null : b.to;
    b.press = null;
    if (b.stopped) _endLine();
  }
  function _endLine(drop) {
    if (drop && _line) _line.press = null; // the path that you are drawing goes away
    _upLine(); // Shift was let go before the button
    const b = _line;
    if (!b) return;
    _line = null;
    _hideLine(b);
    if (b.list && b.list.size) { _plan = b; return; }
    if (_onMouse() && _mouse) _moveTo(_mouse);
  }
  window.addEventListener('keyup', function(e) { if (e.key === 'Shift') _endLine(); }, true);
  window.addEventListener('blur', function() { _endLine(); });
  window.addEventListener('keydown', function(e) {
    if (!_line || e.code !== 'KeyH' || e.ctrlKey || e.altKey || e.metaKey || !window.__ghk_bouwstand) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) window.__ghk_bouwstand.corners(!_corners());
  }, true);

  // ── A tower: Alt + dragging up ──
  function _startTower(args) {
    _moveTo(args);
    const piece = _onMouse(), obj = piece && piece.category === FLOOR && _engine.getRoomObject(room(), piece.id, FLOOR);
    if (!obj || obj.model.getValue('furniture_is_stickie') !== undefined) return false;
    const s = _size(obj), l = obj.getLocation(), copy = function(v) { const p = Object.create(Object.getPrototypeOf(l)); p.assign(v); return p; }, loc = copy(l), up = _lift(loc), kind = _tall(piece.typeId);
    if (_pile()) kind.h = _high(obj, kind.h);
    let floor = 0;
    try { floor = _engine.getLegacyWallGeometry(room()).getHeight(loc.x, loc.y); } catch (_) {}
    if (up !== null) loc.z = up;
    const b = { canvas: args[0], y0: args[2], w: s.w, h: s.h, loc: loc, dir: copy(obj.getDirection()), typeId: piece.typeId, floor: floor, tall: kind.h, room: room(), ghosts: new Map(), stopped: false,
      // Things that nothing can stand on, or with a fixed building height: every piece gets its own height
      exact: !!window.__ghk_bouwstand && (!kind.stack || _pile() || up !== null) };
    const above = copy(loc);
    above.z += kind.h;
    b.step = Math.max(8, _screen(b, loc)[1] - _screen(b, above)[1]); // flat things: 8 pixels for each
    try { _engine.removeRoomObjectFloor(room(), piece.id); } catch (_) {}
    _tower = b;
    _showTower(args);
    return true;
  }
  function _level(b, i) { const p = Object.create(Object.getPrototypeOf(b.loc)); p.assign(b.loc); p.z = b.loc.z + i * b.tall; return p; }
  function _showTower(args) {
    const b = _tower, most = Math.min(_stock().length + 1, MAX_QUEUE - _queue.length, b.tall > 0 ? Math.floor((63 - b.loc.z) / b.tall) + 1 : 300);
    const n = Math.max(1, Math.min(most, 1 + Math.round((b.y0 - args[2]) / b.step)));
    for (let i = n; i < (b.n || 0); i++) if (b.ghosts.has(i)) { _unghost(b, b.ghosts.get(i)); b.ghosts.delete(i); }
    for (let i = b.n || 0; i < n; i++) {
      const id = -(900000000 + ++_ghosts);
      if (_ghost(id, FLOOR, b.typeId, _level(b, i), b.dir, 0.5, true)) b.ghosts.set(i, id);
    }
    b.n = n;
  }
  function _endTower(place) {
    const b = _tower;
    if (!b) return;
    _tower = null;
    b.ghosts.forEach(function(id) { _unghost(b, id); });
    if (place && b.room === room()) {
      const x = Math.trunc(b.loc.x), y = Math.trunc(b.loc.y), text = x + ' ' + y + ' ' + (b.dir.x / 45 % 8 + 8) % 8;
      for (let i = 0; i < b.n && !b.stopped; i++) { const at = _level(b, i); _paintOne(b, text, at, { x: x, y: y, w: b.w, h: b.h }, b.exact ? at.z - b.floor : undefined); }
    }
    if (_onMouse() && _mouse) _moveTo(_mouse);
  }
  window.addEventListener('blur', function() { _endTower(false); });
  window.addEventListener('keyup', function(e) { if (e.key === 'Alt' && _engine && _args && _onMouse()) e.preventDefault(); }, true); // or the browser opens its menu

  let _undone = false; // Ctrl+Z threw a plan away and is still down
  // Painted and shown: place it, or throw it away
  function _endPlan(place) {
    const b = _plan || _brush && _brush.list && _brush;
    if (!b) return;
    _plan = _brush = null;
    b.stopped = false;
    const list = Array.from(b.list.values());
    list.forEach(function(t) { _unghost(b, t.ghost); });
    if (place && b.room === room()) list.forEach(function(t) { if (!b.stopped) _paintOne(b, t.text, t.loc, t.tiles, t.h); });
    if (_onMouse() && _mouse) _moveTo(_mouse);
  }
  window.addEventListener('keydown', function(e) {
    const el = e.composedPath()[0], undo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z' && !(el && el.value) && (!window.__ghk_build || window.__ghk_build.on('toetsen'));
    if (undo && e.repeat && _undone) { e.preventDefault(); e.stopImmediatePropagation(); return; } // still held: not on to what you really built
    if (e.key === 'Escape' && _engine && !_plan && !_line && !_tower && !(_brush && _brush.list) && (_onMouse() || window.__ghk_plaatsen.finishing())) {
      e.preventDefault();
      e.stopImmediatePropagation();
      _release();
      return;
    }
    if (e.key !== 'Escape' && !undo || !_plan && !_line && !_tower && !(_brush && _brush.list)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    _undone = undo;
    _endLine(true); _endPlan(false); _endTower(false);
  }, true);
  window.addEventListener('keyup', function() { _undone = false; }, true);

  function _endBrush() {
    if (!_brush) return;
    const b = _brush;
    _brush = null;
    if (b.list && b.list.size) { _plan = b; return; }
    if (_onMouse() && _mouse) _moveTo(_mouse);
  }
  // With the button down the bars at the bottom let the mouse through, so a row or a drag goes on under them
  const style = document.createElement('style');
  style.textContent = 'body.__ghk_sleept :is(#__sb_balk,#__bt_balk){pointer-events:none}';
  (document.head || document.documentElement).appendChild(style);
  const _held = function(is) { document.body.classList.toggle('__ghk_sleept', is); };
  window.addEventListener('blur', function() { _held(false); });
  window.addEventListener('mouseup', function() { _held(false); _down = null; _upLine(); if (_brush) setTimeout(_endBrush, 0); if (_tower) _endTower(true); }, true);
  window.addEventListener('blur', _endBrush);

  // The wheel while the path is shown: with or without corners
  window.addEventListener('wheel', function(e) {
    if (!_line || e.ctrlKey || !window.__ghk_bouwstand || !(e.deltaY || e.deltaX)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (now() - _turned < 150) return; // one turn of the wheel is one change
    _turned = now();
    window.__ghk_bouwstand.corners(!_corners());
  }, { capture: true, passive: false });
  let _turned = -1e9;

  // ── For bouw-teller.js and snelbalk.js ──
  let _stopped = -1e9, _finishing = false;
  // After picking something up or buying the server only says "your inventory changed"; the client asks
  // for the new one when you open it. While you build it is asked here, when it has been quiet for a second.
  let _stale = 0, _askedAt = -1e9;
  window.onPacket('FurniListInvalidate', function() { _stale = now(); });
  window.onPacket('FurniList', function(p) { if (p.parsed && p.parsed.pageIndex === 0) { _stale = 0; _bad.clear(); } });
  setInterval(function() {
    const inv = window.Inventory;
    if (inv && inv.loaded) _known = inv.items;
    if (!_stale || !inv || !inv.loaded || now() - _stale < 1000 || now() - _askedAt < 4000 || _queue.length || _copying) return;
    if (document.querySelector('.nitro-inventory') || !document.body.classList.contains('__sb_aan') && !(_engine && _onMouse())) return;
    _stale = 0;
    _askedAt = now();
    window.sendPacket('OUT', 3150, '');
  }, 300);
  window.__ghk_plaatsen = {
    wallText: _wallText,
    high: function(obj, h) { return _engine ? _high(obj, h) : h; }, // how high it looks, when the hotel calls it flat
    moveTo: function(x, y) { _moveTo([1, x, y, 'mousemove', false, false, false, false]); }, // at once, not at the next frame
    items: function() { return Object.values(_known); }, // what you have; while it loads again: as it was
    // The piece that is being placed; also while the last ones are on their way
    piece: function() {
      if (!_engine) return null;
      const p = _onMouse();
      if (p) return p.operation === 'OBJECT_PLACE' && p.id > 0 && (p.category === FLOOR || p.category === WALL) ? { id: p.id } : null;
      return _queue.length ? { id: _queue[_queue.length - 1].id } : null; // also the ones that failed
    },
    finishing: function() { return _finishing && _busyOnes().length > 0; }, // stopped, the last ones are still going
    busy: function() { return !!this.piece() || !!(_engine && _onMouse()); },
    waiting: function() { return _busyOnes().length; },
    failed: function() { return _queue.length - _busyOnes().length; },
    retry: function() { _bad.clear(); _queue.forEach(function(q) { if (q.failed) { q.failed = false; q.tries = q.not = 0; } }); _pump(); },
    // A wall furni on the mouse, also one that you are moving
    wall: function() { const p = _engine && _onMouse(); return !!p && p.category === WALL; },
    wallKind: function() { const p = _engine && _onMouse(); return p && p.category === WALL ? p.typeId || _args && _args[3] || 0 : 0; },
    holding: function() { return !!(_engine && _onMouse()); },
    pending: pending,
    // Pieces in the path that you see now, or -1
    plan: function() { const b = _plan || _brush || _line; return b && b.list ? b.list.size : 0; },
    tower: function() { return _tower ? _tower.n : 0; },
    path: function() { return _line ? _line.ghosts.size : -1; },
    redraw: function() { if (_line) _showLine(); },
    // One piece exactly there, as part of a copied group (assen.js)
    stateOf: _stateOf, // of a furni in the inventory
    put: function(typeId, x, y, z, degrees, w, h, state) {
      const list = Object.values(_known).filter(function(i) { return i.type === 'S' && i.typeId === typeId && !pending(i.placementId) && !_bad.has(i.placementId); });
      const item = list.find(function(i) { return _stateOf(i) === String(state || 0); }) || list[0];
      if (!item || !_engine) return false;
      const like = Object.values(_engine.getRoomObjects(room(), FLOOR))[0], loc = like && Object.create(Object.getPrototypeOf(like.getLocation())), dir = like && Object.create(Object.getPrototypeOf(like.getLocation()));
      if (!like) return false;
      loc.x = x; loc.y = y; loc.z = z; dir.x = degrees; dir.y = dir.z = 0;
      let floor = 0;
      try { floor = _engine.getLegacyWallGeometry(room()).getHeight(x, y); } catch (_) {}
      _add(item.placementId, FLOOR, typeId, x + ' ' + y + ' ' + (degrees / 45 % 8 + 8) % 8, loc, dir, { x: x, y: y, w: w, h: h }, Math.round((z - floor) * 100) / 100);
      return true;
    },
    // item: one from window.Inventory.items; the direction starts at the furni's first one, or at this one
    start: function(item, degrees, state) {
      _like0 = state === undefined ? null : String(state);
      _endTower(false); _endLine(true); _endPlan(false);
      if (!_engine || !item) return false;
      const wall = item.type !== 'S';
      if (_onMouse()) _cancel.call(_engine);
      _stopped = _follow = -1e9; _going = _finishing = false; // this one is asked for
      const ok = _engine.processRoomObjectPlacement('inventory', item.placementId, wall ? WALL : FLOOR, item.typeId, wall && item.stuff && item.stuff.data ? String(item.stuff.data.state || '') : String(item.extra || 0), null);
      if (ok && _mouse) _moveTo(_mouse);
      if (ok && degrees !== undefined && !wall) _turn(degrees, true);
      return ok;
    },
    // Lets go of the piece on the mouse; what was clicked already is still placed. With nothing to let go of, or
    // all: that goes away too
    stop: function(all) {
      const rest = !all && !!_engine && !!(_onMouse() || _plan || _line || _tower || _brush) && _busyOnes().length > 0;
      _endLine(true);
      _endPlan(false);
      _endTower(false);
      if (!rest) {
        _queue.filter(function(q) { return !q.sent; }).forEach(_drop); // also the ones that failed
        _queue.forEach(function(q) { q.stopped = true; }); // on its way: not tried again
      }
      _finishing = rest;
      _args = null; _brush = null; _out = false; _last = -1e9;
      _stopped = now();
      if (_engine) _cancel.call(_engine);
    }
  };

  // ── Sliding preview ──
  // The room object really stands on the new tile at once (placing uses that); only while the room is
  // being drawn it gives a place in between.
  const SLIDE_MS = 38;    // time constant: about 0.1 s for a tile
  let _slide = null;      // { id, category, obj, x, y, z, dir, at, seen }
  function _step() {
    const held = _onMouse(), piece = on('vloeiend') && held, t = performance.now();
    if (held && !piece && (held.category === FLOOR || held.category === WALL)) { // no sliding, but the height still has to be right
      const obj = _engine.getRoomObject(_engine.activeRoomId, held.id, held.category), to = obj && _place3(obj, held.category);
      _slide = null;
      return to && to.lifted ? _show(obj, to) : null;
    }
    if (piece && (piece.category === FLOOR || piece.category === WALL)) {
      const obj = _engine.getRoomObject(_engine.activeRoomId, piece.id, piece.category);
      if (!obj) return null; // off the floor: remember for a moment where it was
      const to = _place3(obj, piece.category), dir = obj.getDirection().x, s = _slide;
      const hidden = obj.model.getValue('furniture_alpha_multiplier') === 0;
      if (!s || s.id !== piece.id || s.category !== piece.category || t - s.seen > 250 || hidden ||
          piece.category === WALL && s.dir !== dir || Math.abs(to.x - s.x) + Math.abs(to.y - s.y) > 12) {
        _slide = { id: piece.id, category: piece.category, obj: obj, x: to.x, y: to.y, z: to.z, dir: dir, at: t, seen: t };
        return to.lifted ? _show(obj, to) : null;
      }
      s.obj = obj; s.dir = dir; s.seen = t;
    } else if (!_slide || !_slide.obj || t - _slide.seen > 250) { _slide = null; return null; }
    const s = _slide, to = _place3(s.obj, s.category), k = 1 - Math.exp(-Math.min(t - s.at, 100) / SLIDE_MS);
    s.at = t;
    if (s.x === to.x && s.y === to.y && s.z === to.z) return to.lifted ? _show(s.obj, s) : null;
    ['x', 'y', 'z'].forEach(function(a) { s[a] += (to[a] - s[a]) * k; });
    if (Math.abs(to.x - s.x) + Math.abs(to.y - s.y) + Math.abs(to.z - s.z) < 0.02) { s.x = to.x; s.y = to.y; s.z = to.z; }
    return _show(s.obj, s);
  }
  // Where the preview has to end up: on the build height when that is on
  function _place3(obj, category) {
    const at = obj.getLocation(), up = category === FLOOR ? _lift(at) : null;
    if (category === WALL && _layer()) { const p = _deep(at); return { x: p.x, y: p.y, z: p.z, lifted: true }; }
    return { x: at.x, y: at.y, z: up === null ? at.z : up, lifted: up !== null };
  }
  function _show(obj, at) {
    const here = Object.create(obj.getLocation(), { x: { value: at.x }, y: { value: at.y }, z: { value: at.z } });
    obj.getLocation = function() { return here; };
    obj._updateCounter++;
    return obj;
  }
  function _smooth() {
    const canvas = _engine.getRoomInstanceRenderingCanvas(_engine.activeRoomId, 1);
    if (!canvas || canvas.__ghk_slide || typeof canvas.render !== 'function') return;
    canvas.__ghk_slide = true;
    const draw = canvas.render;
    canvas.render = function() {
      let obj = null;
      try { obj = _step(); } catch (_) { _slide = null; }
      try { return draw.apply(this, arguments); } finally { if (obj) delete obj.getLocation; }
    };
  }

  function _install() {
    if (_engine && window.RoomEngine === _engine) { try { _smooth(); _heights(); if (_plan && _plan.room !== room()) _plan = null; if (_line && _line.room !== room()) _line = null; if (_queue.length) _pump(); } catch (_) {} }
    const e = window.RoomEngine;
    if (!e || e === _engine || typeof e.dispatchMouseEvent !== 'function' || typeof e.processRoomObjectPlacement !== 'function') return;
    _engine = e;
    _dispatch = e.dispatchMouseEvent;
    _place = e.processRoomObjectPlacement;
    _cancel = e.cancelRoomObjectPlacement;
    // When a piece leaves the inventory the client cancels it and starts its own next one. The next
    // one is on the mouse already, so both are left out.
    e.cancelRoomObjectPlacement = function() {
      if (now() < _follow) { _going = true; setTimeout(function() { _going = false; }, 0); return; }
      return _cancel.apply(this, arguments);
    };
    e.processRoomObjectPlacement = function(source, id, category) {
      if (_going) { _going = false; return true; }
      // Stopped while the last piece was on its way: the client would go on with the next one by itself
      if (source === 'inventory' && (now() - _stopped < 1500 || _finishing) && now() < _follow) return false;
      const ok = _place.apply(this, arguments);
      _args = ok && on('plaatsen') && source === 'inventory' && id > 0 && (category === FLOOR || category === WALL) ? Array.from(arguments) : null;
      _out = false;
      if (_args) {
        const inv = window.Inventory, item = inv && inv.items && Object.values(inv.items).find(function(i) { return i.placementId === id; });
        _look = item && item.classname === 'poster' ? JSON.stringify(item.stuff) : '';
        requestAnimationFrame(function() { if (_args && _onMouse() && _mouse) _moveTo(_mouse); });
      }
      return ok;
    };
    e.dispatchMouseEvent = function(canvas, x, y, type, alt, ctrl, shift) {
      const args = Array.from(arguments), click = type === 'click' || type === 'double_click';
      // A furni of the room on the mouse (Alt + click): the piece you placed before that is over, or this would place more of it
      if (_args && (_onMouse() || {}).operation === 'OBJECT_MOVE') { _args = null; _out = false; }
      if (type === 'mousemove') {
        _mouse = args;
        // Taken by this press and the hand only shook: it stays where it is
        if (_grab) { if (_moved() === _grab.id && Math.hypot(x - _grab.x, y - _grab.y) < DRAG_PX) return; _grab = null; }
        setTimeout(_carry, 0);
        if (_brush || _tower || _line || _down || _plan) _icon(canvas, x, y);
        if (_brush) { _paint(args); return; }
        if (_tower) { _showTower(args); return; }
        if (_line && !shift) _endLine();
        if (_line) { _showLine(args); return; }
        // Mouse button down: the piece stays on its tile, it is a click or the room is dragged
        if (_down) {
          const far = Math.hypot(x - _down.args[1], y - _down.args[2]) >= DRAG_PX, view = e.getRoomInstanceRenderingCanvas(room(), canvas);
          if (far && !_down.drag && e._roomAllowsDragging) {
            _down.view = { x: view.screenOffsetX, y: view.screenOffsetY };
            _down.drag = e._activeRoomIsDragged = e._activeRoomWasDragged = true;
            e._activeRoomDragX += e._activeRoomActiveCanvasMouseX - _down.args[1]; // the part before it counted as dragging
            e._activeRoomDragY += e._activeRoomActiveCanvasMouseY - _down.args[2];
          }
          if (_down.drag) e.handleRoomDragging(view, x, y, type, alt, ctrl, shift);
          e._activeRoomActiveCanvasMouseX = x;
          e._activeRoomActiveCanvasMouseY = y;
          return;
        }
        if (!_plan && _anywhere()) { _icon(canvas, x, y); _air(args); e._activeRoomActiveCanvasMouseX = x; e._activeRoomActiveCanvasMouseY = y; return; }
        if (_plan) return; // the piece itself is not shown now
        const out = _args ? _sameWay(function() { return _dispatch.apply(e, args); }) : _dispatch.apply(this, arguments), d = _args ? _stand('d') : null;
        if (d !== null) _turn(d * 45);
        return out;
      }
      if (type === 'mousedown') {
        _eat = false; _down = null; _press = null;
        _held(!!_onMouse());
        if (_line) { _eat = true; if (shift) { _pressLine(args); return; } _endLine(); return; }
        if (!_onMouse()) {
          const out = _dispatch.apply(this, arguments), id = _moved();
          _carried = { id: id, away: false };
          _grab = id ? { id: id, x: x, y: y } : null;
          return out;
        }
        if (!on('plaatsen')) return _dispatch.apply(this, arguments);
        if (_plan && ctrl && !shift && !_plan.stopped) { _brush = _plan; _plan = null; _eat = true; _brush.last = _spot(_brush, x, y); _dab(_brush, _brush.last); return; }
        if (_args && !(_plan && _plan.stopped) && shift && on('pad') && _startLine(args)) { _eat = true; return; }
        if (_args && !_plan && alt && on('toren') && _startTower(args)) { _eat = true; return; }
        if (_args && !_plan && ctrl && on('inkleuren') && _startBrush(args)) { _eat = true; return; }
        _down = _press = { args: args, at: now() };
        const out = _dispatch.apply(this, arguments);
        e._activeRoomIsDragged = e._activeRoomWasDragged = false;
        return out;
      }
      if (type === 'mouseup' && _press && _press.drag && now() - _press.at < CLICK_MS && Math.hypot(x - _press.args[1], y - _press.args[2]) < CLICK_PX) {
        e._activeRoomIsDragged = e._activeRoomWasDragged = false; // a quick click with a shaky hand
        e._activeRoomDragX = e._activeRoomDragY = 0;
        e.setRoomInstanceRenderingCanvasOffset(room(), canvas, _press.view);
      }
      if (!click) return _dispatch.apply(this, arguments);
      if (_eat) { _eat = false; _endBrush(); return; }
      const mine = _onMouse();
      if (!e._activeRoomWasDragged && _moved()) _putBack();
      if (!_plan && _anywhere() && !e._activeRoomWasDragged && (mine.operation === 'OBJECT_MOVE' || _args)) {
        if (_press) { args[1] = _press.args[1]; args[2] = _press.args[2]; }
        _press = null;
        if (type === 'click' || _args) _airClick(args);
        return;
      }
      const moved = mine && mine.operation === 'OBJECT_MOVE' && mine.category === FLOOR && _pile() && !_keep() && e.getRoomObject(room(), mine.id, FLOOR);
      if (moved && !e._activeRoomWasDragged) {
        window.__ghk_bouwstand.force(_exact(moved.getLocation()));
        setTimeout(function() { window.__ghk_bouwstand.force(null); }, 150);
        return _dispatch.apply(this, arguments);
      }
      if (mine && mine.operation === 'OBJECT_MOVE' && mine.category === WALL && _layer()) {
        _moving = mine.id;
        try { return _dispatch.apply(this, arguments); } finally { _moving = 0; }
      }
      const press = _press;
      _press = null;
      if (e._activeRoomWasDragged) return _dispatch.apply(this, arguments);
      if (_plan) { _endPlan(true); return; }
      if (_args && _onMouse()) {
        args[3] = 'click';
        if (press) { args[1] = press.args[1]; args[2] = press.args[2]; } // where the button went down
        return _click(args);
      }
      // Clicking on after the last piece must not make you walk
      if (_args && _out && now() - _last < FAST_MS) return;
      return _dispatch.apply(this, arguments);
    };
  }
  let _press = null;       // like _down, but until the click
  let _moving = 0;         // a wall furni that is put down in another layer right now
  window._outgoingManipulators.push(function(raw, id) {
    if (!_moving || id !== 168) return;
    const r = window.makeReader(raw);
    if (r.int() !== _moving) return;
    // Not moved: this is the place it already has, its layer is in it. Adding that again sent it further each time
    const where = r.str(), f = window.Room.wallItems && window.Room.wallItems[_moving];
    if (f && String(f.location).trim() === where.trim()) return { block: true };
    const text = new TextEncoder().encode(_layered(where)), v = new DataView(new ArrayBuffer(12 + text.length)), old = new DataView(raw);
    v.setInt32(0, 8 + text.length);
    v.setInt16(4, old.getInt16(4));
    v.setInt32(6, _moving);
    v.setInt16(10, text.length);
    new Uint8Array(v.buffer).set(text, 12);
    return { buffer: v.buffer };
  });

  window._incomingManipulators.push(function(raw, id) {
    if (id !== FURNI_GONE || raw.byteLength < 10) return;
    if (window.Inventory && window.Inventory.loaded && (pending(new DataView(raw).getInt32(6)) || _copying && (_onMouse() || {}).id === new DataView(raw).getInt32(6))) _follow = now() + 400;
  });
  window.onPacket('FurniListRemove', function(p) {
    const q = p.parsed && _queue.find(function(x) { return x.id === p.parsed.itemId || x.old === p.parsed.itemId; });
    if (_copying) { // it says which piece is gone, not for which tile: that is in ObjectAdd
      if (q) q.id = 0;
      else if (p.parsed && _args && (_onMouse() || {}).id === p.parsed.itemId) _hold(_stock().pop());
      return;
    }
    if (!q || q === _detouring) return;
    if (!q.sent && q.old !== p.parsed.itemId) { q.id = 0; return; } // taken for a copy that came late: this one still has to go, with another piece
    if (q.sent) _speed += (now() - q.sent - _speed) * 0.2;
    q.done = true;
    _landed(q, p.parsed.itemId);
    _drop(q);
    if (_queue.length < COPY_FROM) _pump(); else setTimeout(_pump, 15); // the piece in the room comes just after this
  });

  setInterval(_install, 1000);
})();

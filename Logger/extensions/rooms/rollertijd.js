// Rollertijd: telt boven je hoofd af hoeveel ms het nog duurt voor de roller je verder rolt (cijfers als effect 617).
// Settings > Interaction > Mouse. Ook bij anderen (uit te zetten). Alleen op jouw scherm: er gaat niets naar het hotel.
//
// How rollers work here (measured 2026-12-27): the room ticks every 500 ms. A roller counts the ticks while something
// is on it (someone walking counts from the start of the step) and rolls at tick N: :setspeed 0 and 1 = 1 tick,
// 2 and 3 = 2, 4 and 5 = 4, 6 = 6. Rolled from one roller to the next, the tick of arriving counts too if the next one
// has its turn later in that same tick: then it takes one tick less. That order is fixed per pair, so it is remembered.
// Someone in front of you (in a room where you can't walk through each other): the roller loses its turn and counts N ticks
// again from there, it does not go as soon as the way is free (measured with two accounts, 2026-12-27: N 4 -> rolls at 4, 8
// or 12, N 6 -> 6 or 12). So a long wait says nothing about the speed.
// More (measured 2026-12-28): odd N = N - 1 for every speed, so 4 and 5 can't be told apart; above 20 ("onbeperkte seconden")
// the rollers stand still; a negative number = 3. The count is fixed when something gets on the roller: a new :setspeed
// doesn't change the counts that are running, and standing still freezes them. Some rollers (roller_invisible) are sent
// with id -1: then the roller is the one on the tile it came from.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('rollertijd')) return; // hidden in the menu = off
  if (window.__ghk_rollertijd) return;
  const KEY = '__ghk_rollertijd', ROOMS = '__ghk_rollertijd_kamers2', TICK = 500;
  const _set = { on: false, anderen: true };
  try { Object.assign(_set, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  if (localStorage.getItem('__ghk_rollertijd_kamers') !== null || !_set.v) { // before 12-27: speeds learned wrong, and the others were off
    try { localStorage.removeItem('__ghk_rollertijd_kamers'); } catch (_) {}
    _set.v = 2; _set.anderen = true;
    try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {}
  }
  const now = function() { return performance.now(); };
  const engine = function() { return window.RoomEngine; };

  // ── What is a roller: by class name, and every furni that was seen rolling something ──
  const NAMES = /^(queue_tile\d|roller_|(pa|sf|bt|lt_c26|room_info15)_roller|nft_h23_mecharoller|nft_ff23_ffroller)/i;
  const _seen = new Set();
  let _tiles = new Map(), _tilesAt = -1e9;
  function rollerAt(x, y) { // its id, or undefined
    if (now() - _tilesAt > 1000) {
      _tilesAt = now();
      _tiles = new Map();
      const items = window.Room && window.Room.floorItems || {}, data = window.FurniData && window.FurniData.floor || {}, kind = new Map();
      for (const id in items) {
        const f = items[id];
        if (!kind.has(f.typeId)) kind.set(f.typeId, _seen.has(f.typeId) || NAMES.test(data[f.typeId] && data[f.typeId].classname || ''));
        if (kind.get(f.typeId)) _tiles.set(f.x + ',' + f.y, f.id);
      }
    }
    return _tiles.get(x + ',' + y);
  }

  // ── The clock of this room ──
  let _room = 0, _ticks = 4, _known = false, _doubt = { n: 0, times: 0 }, _phase = null; // rolls at this many ticks; the moment of the ticks (ms, modulo 500)
  let _still = 0, _from = ''; // since when the rollers stand still (above 20); how we know the speed: '' (not), oud (last visit), gezien (seen), gezegd (told)
  let _less = new Map(); // 'roller>next roller' -> true if the next one takes a tick less
  const _who = new Map(), _things = new Map(); // room index of a player / id of a furni -> { x, y, since, from, roller }
  function rooms() { try { return JSON.parse(localStorage.getItem(ROOMS) || '{}'); } catch (_) { return {}; } }
  function check() {
    const id = window.Room && window.Room.id;
    if (id === _room) return;
    _still = 0; _from = '';
    _room = id; _phase = null; _tilesAt = -1e9;
    _ticks = +rooms()[id] || 4;
    _known = !!rooms()[id];
    if (_known) _from = 'oud';
    _doubt = { n: 0, times: 0 };
    [_who, _things, _less].forEach(function(m) { m.clear(); });
  }
  // Slower than we thought can also be turns that were lost: only when it is the same three times in a row
  function slower(ticks, p) {
    if (ticks <= _ticks) { _doubt.times = 0; return false; }
    if (!_known && !p.front) return false;
    _doubt = { n: ticks, times: _doubt.n === ticks ? _doubt.times + 1 : 1 };
    return _doubt.times < 3;
  }
  // The hotel tells the new speed (0 = they stand still)
  function told(ticks) {
    const t = now();
    if (_still) { // go on where they stopped
      const gone = Math.round((t - _still) / TICK) * TICK;
      each(function(p) { if (p.since && p.n !== 0) p.since += gone; });
      _still = 0;
    } else each(function(p) { if (p.n === undefined) p.n = _known ? _ticks : 0; }); // what is counting keeps its old speed (0 = unknown)
    if (ticks) speed(ticks, 'gezegd'); else { _still = t; _from = 'gezegd'; }
  }
  function each(f) { _who.forEach(f); _things.forEach(f); }
  function speed(ticks, from) {
    _doubt.times = 0;
    if (!(from === undefined && _from === 'gezegd' && ticks === _ticks)) _from = from || 'gezien';
    if (ticks === _ticks && _known) return;
    if (!from) _less.clear(); // the order was worked out with a wrong speed
    _known = true;
    _ticks = ticks;
    const all = rooms();
    delete all[_room];
    all[_room] = ticks; // newest last
    const ids = Object.keys(all);
    if (ids.length > 200) delete all[ids.find(function(k) { return +k !== _room; })];
    try { localStorage.setItem(ROOMS, JSON.stringify(all)); } catch (_) {}
  }
  // Something was rolled off at t: what does that tell about the speed?
  function learn(p, t) {
    const d = t - p.since;
    if (!p.since || d > 60000 || p.n !== undefined) return;
    if (!p.from) { // came walking: the ticks between are whole, the first one is not
      const n = Math.max(1, Math.ceil((d - 25) / TICK));
      if ((n === 1 || n % 2 === 0) && !slower(n, p)) speed(n);
      return;
    }
    const n = Math.round(d / TICK);
    if (slower(n + n % 2, p)) {
      if (n === 1 && _ticks === 1) _less.set(p.from + '>' + p.roller, false); // speed 1: this pair takes the whole tick
      return;
    }
    if (n === 0) speed(1);
    else if (n === 1) { if (_ticks !== 1) speed(2); }
    else speed(n + n % 2);
    _less.set(p.from + '>' + p.roller, n < _ticks);
  }
  // ms until it rolls, or null
  function left(p) {
    const N = p.n === undefined ? _ticks : p.n;
    if (!p.since || !p.roller || _still || !N) return null;
    let end;
    if (p.from) {
      const k = _less.get(p.from + '>' + p.roller);
      end = p.since + (N - (k === undefined || k ? 1 : 0)) * TICK;
    } else end = p.since + (_phase === null ? 0.35 * TICK : (((_phase - p.since) % TICK) + TICK) % TICK) + (N - 1) * TICK;
    let ms = Math.round(end - now());
    if (ms < -LATE && p.front) { const turn = N * TICK; ms += Math.ceil((-LATE - ms) / turn) * turn; } // lost its turn: the next one
    return ms < -1200 ? null : Math.max(0, ms); // it doesn't roll (a wall or furni in the way)
  }
  const LATE = 150, STEP = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  // Remember of everybody on a roller if someone was in front of them
  function fronts() {
    const taken = new Set();
    _who.forEach(function(p) { taken.add(p.x + ',' + p.y); });
    _who.forEach(function(p) {
      const f = p.roller && !p.front && window.Room.floorItems[p.roller], s = f && STEP[f.facing & 7];
      if (s && taken.has((p.x + s[0]) + ',' + (p.y + s[1]))) p.front = true;
    });
  }
  function at(index, x, y) { // walks to this tile, or was put there by something else than a roller
    const p = _who.get(index);
    if (p && p.x === x && p.y === y) return;
    _who.set(index, { x: x, y: y, since: p ? now() : 0, from: 0, roller: rollerAt(x, y), front: false });
  }
  function rolled(map, key, x, y, roller, t) {
    const p = map.get(key);
    if (p && p.roller === roller) learn(p, t);
    map.set(key, { x: x, y: y, since: t, from: roller, roller: rollerAt(x, y), front: map === _things }); // of furni we don't look what is in front
  }
  if (window.onPacket) {
    window.onPacket('UserUpdate', function(k) {
      if (k.direction !== 'IN' || !k.parsed) return;
      check();
      k.parsed.all.forEach(function(u) {
        const go = /\/mv (\d+),(\d+)/.exec(u.action || '');
        if (go) at(u.index, +go[1], +go[2]); else at(u.index, u.x, u.y);
      });
      fronts();
    });
    window.onPacket('SlideObjectBundle', function(k) {
      const s = k.parsed, t = now();
      if (k.direction !== 'IN' || !s) return;
      check();
      if (s.rollerId === undefined) { s.users.forEach(function(u) { if (u.x !== undefined) at(u.index, u.x, u.y); }); return; }
      const id = window.Room && window.Room.floorItems[s.rollerId] ? s.rollerId : rollerAt(s.oldX, s.oldY) || s.rollerId;
      const f = window.Room && window.Room.floorItems[id];
      if (_still) { _still = 0; each(function(p) { p.n = 0; }); _from = _known ? 'oud' : ''; } // someone else made them go again
      if (f && !_seen.has(f.typeId)) { _seen.add(f.typeId); _tilesAt = -1e9; }
      _phase = t % TICK;
      if (_things.size > 500) _things.clear();
      s.items.forEach(function(i) { rolled(_things, i.id, i.x, i.y, id, t); });
      s.users.forEach(function(u) { rolled(_who, u.index, u.x, u.y, id, t); });
      fronts();
    });
    window.onPacket('UserRemove', function(k) { if (k.parsed && k.parsed.index !== undefined) _who.delete(+k.parsed.index); });
    window.onPacket('Whisper', function(k) { // the answer to :setspeed
      let m = null;
      try { m = /roller ?snelheid .*?: ?(\d+|onbeperkt)/i.exec(JSON.stringify(k.parsed || '')); } catch (_) {}
      if (m && k.direction === 'IN') { check(); told(isNaN(m[1]) ? 0 : Math.max(1, 2 * Math.floor(+m[1] / 2))); }
    });
  }

  // ── Drawing: in the picture of the room itself (PIXI), above everything ──
  const PIX = [
    '...... oooooo oooooo oo..oo oo..oo oo..oo oo..oo oo..oo oo..oo oo..oo oo..oo oooooo oooooo',
    '...... ..oo.. .ooo.. .ooo.. ..oo.. ..oo.. ..oo.. ..oo.. ..oo.. ..oo.. ..oo.. oooooo oooooo',
    '...... oooooo oooooo ....oo ....oo ....oo oooooo oooooo oo.... oo.... oo.... oooooo oooooo',
    '...... oooooo oooooo ....oo ....oo ....oo oooooo oooooo ....oo ....oo ....oo oooooo oooooo',
    '...... oo..oo oo..oo oo..oo oo..oo oo..oo oooooo oooooo ....oo ....oo ....oo ....oo ....oo',
    '...... oooooo oooooo oo.... oo.... oo.... oooooo oooooo ....oo ....oo ....oo oooooo oooooo',
    '...... oooooo oooooo oo.... oo.... oo.... oooooo oooooo oo..oo oo..oo oo..oo oooooo oooooo',
    '...... oooooo oooooo ....oo ....oo ....oo ...oo. ...oo. ...oo. ..oo.. ..oo.. ..oo.. ..oo..',
    '...... oooooo oooooo oo..oo oo..oo oo..oo oooooo oooooo oo..oo oo..oo oo..oo oooooo oooooo',
    '...... oooooo oooooo oo..oo oo..oo oo..oo oooooo oooooo ....oo ....oo ....oo oooooo oooooo',
    '.......... .......... .......... .......... .......... oooooooooo oooooooooo oo..oo..oo oo..oo..oo oo..oo..oo oo..oo..oo oo..oo..oo oo..oo..oo', // m
    '...... ...... ...... ...... ...... oooooo oooooo oo.... oooooo oooooo ....oo oooooo oooooo' // s
  ].map(function(s) { return s.split(' '); });
  const H = 17; // 13 high and 2 black around it
  let _world = null, _pixi = null;
  const _made = {};
  function pixi(cv) { // the classes of the hotel, from what it draws
    for (let i = 0; !_pixi && i < cv._activeSpriteCount; i++) {
      const s = cv.getExtendedSprite(i), T = s && s.texture && s.texture.constructor;
      if (!T || !T.from || !s.texture.baseTexture.resource) continue;
      const Sprite = Object.getPrototypeOf(s.constructor);
      _pixi = { Sprite: Sprite, Container: Object.getPrototypeOf(Sprite), Texture: T };
    }
    return _pixi;
  }
  function letter(n, P) {
    if (_made[n]) return _made[n];
    const rows = PIX[n], top = rows.findIndex(function(r) { return r.includes('o'); }), w = rows[0].length + 4;
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = w; c.height = H;
    g.fillStyle = '#000';
    g.fillRect(1, top, w - 2, H - top);
    g.fillRect(0, top + 1, w, H - top - 2);
    g.fillStyle = '#fff';
    rows.forEach(function(r, y) { for (let x = 0; x < r.length; x++) if (r[x] === 'o') g.fillRect(x + 2, y + 2, 1, 1); });
    const t = P.Texture.from(c);
    t.baseTexture.scaleMode = 0;
    return _made[n] = t;
  }
  function place(cv) {
    const list = [];
    if (_set.on && _who.size && window.Room && window.Room.id === _room) {
      const e = engine(), s = e._roomSessionManager.getSession(e.activeRoomId), me = s ? s.ownRoomIndex : -1;
      _who.forEach(function(p, index) {
        if (index !== me && !_set.anderen) return;
        const ms = left(p), obj = ms !== null && e.getRoomObject(e.activeRoomId, index, 100);
        if (obj && obj.model) list.push([ms, obj]);
      });
    }
    const P = list.length && cv._geometry && pixi(cv);
    if (!P) { if (_world && !_world.destroyed && _world.visible) { _world.visible = false; cv._canvasUpdated = true; } return; }
    if (!_world || _world.destroyed || _world.parent !== cv._master) {
      _world = new P.Container();
      _world.__ghk = true;
      cv._master.addChild(_world);
    }
    _world.visible = true;
    _world.position.set(cv.screenOffsetX, cv.screenOffsetY);
    _world.scale.set(cv.scale);
    list.forEach(function(it, i) {
      const loc = it[1].getLocation(), g = cv._geometry, a = g.getScreenPoint(loc);
      const b = g.getScreenPoint(Object.create(loc, { x: { value: loc.x + 1 }, y: { value: loc.y }, z: { value: loc.z } })), size = Math.abs(b.x - a.x) / 32;
      const row = _world.children[i] || _world.addChild(new P.Container()), text = Array.from(String(it[0]), Number).concat(10, 11);
      let x = 0;
      text.forEach(function(n, k) {
        const s = row.children[k] || row.addChild(new P.Sprite());
        s.visible = true;
        s.texture = letter(n, P);
        s.position.set(x, 0);
        x += PIX[n][0].length + 2;
      });
      for (let k = text.length; k < row.children.length; k++) row.children[k].visible = false;
      row.visible = true;
      row.position.set(Math.round(a.x + cv._width / 2 - x / 2 - 1), Math.round(a.y + cv._height / 2 - UP * size - H));
    });
    for (let i = list.length; i < _world.children.length; i++) _world.children[i].visible = false;
    cv._canvasUpdated = true;
  }
  const UP = 86; // feet to just above the hair
  setInterval(function() {
    const e = engine(), cv = e && e.activeRoomId > 0 && e.getRoomInstanceRenderingCanvas(e.activeRoomId, 1);
    if (!cv || cv.__ghk_rt || typeof cv.render !== 'function' || typeof cv.getExtendedSprite !== 'function') return;
    cv.__ghk_rt = true;
    const draw = cv.render;
    cv.render = function() {
      const out = draw.apply(this, arguments);
      try { place(this); } catch (_) {}
      return out;
    };
  }, 500);

  function lamps() { if (window.Gheloo && window.Gheloo.setActive) { window.Gheloo.setActive('rollertijd', _set.on); window.Gheloo.setActive('rollertijd_anderen', _set.on && _set.anderen); } }
  window.__ghk_rollertijd = {
    on: function() { return _set.on; },
    set: function(v) { _set.on = !!v; this.save(); },
    anderen: function(v) { // asking for the others also switches it on
      if (v === undefined) return _set.on && _set.anderen;
      _set.anderen = !!v; if (v) _set.on = true; this.save();
    },
    save: function() { try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {} lamps(); },
    lamps: lamps,
wie: function() { return Array.from(_who, function(e) { return [e[0], left(e[1])]; }).filter(function(e) { return e[1] !== null; }); },
    klok: function() { return { tikken: _ticks, bekend: _known, stil: !!_still, van: _from, fase: _phase, minder: Array.from(_less) }; }
  };
})();

// Groups of furni, like the layers of a drawing program (Build Mode > Groepen). A small window at the bottom
// right, in rooms where you have rights; the button with the layers at the top left opens and closes it.
//  - a click on a group chooses all of it, with the axes and the bar of assen.js: drag, copy, turn, pick
//    up. Ctrl + click takes another group with it. Floor and wall furni cannot be chosen together: with
//    both in a group a second click takes the wall furni
//  - the eye hides a group, only for you and until you leave the room; clicks go through it
//  - "+ Nieuw" makes a group of what is chosen, "Erin" and "Eruit" put it in or take it out of the group that
//    is lit. A furni is in one group at most
//  - every group has a small picture of its furni; with the mouse on it you see it larger
//  - the arrow opens a group: every furni in it apart, the highest one first, as it stands there. A click
//    chooses that one, Ctrl + click adds it or takes it out, its eye hides only that one
//  - drag a furni from the list onto another group (or onto + Nieuw) to move it there; is it one of what you
//    chose, then all of that goes. Straight from the room: drag it with the middle mouse button
//  - double click on the name = another name. Deleting a group leaves the furni where they are
//
// Furni ids are new at every login, so a group is kept as kind + place of every furni and looked up again.
// While you are in the room it follows them, also when wired moves them. What you pick up stays known until
// you change the group, so it is back in it after an undo.
// Storage, this browser only: { room id: [{ n: name, l: [[typeId, x, y, z] or [typeId, wall place]] }] }.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_groepen) return;

  const KEY = '__ghk_groepen', FLOOR = 10, WALL = 20, MOST = 3000;
  const on = function() { return !window.__ghk_build || window.__ghk_build.on('groepen'); };
  const now = function() { return performance.now(); };
  const session = function() { try { return window.RoomEngine._roomSessionManager.getSession(window.RoomEngine.activeRoomId); } catch (_) { return null; } };
  const inRoom = function() { return !!(window.Room && window.Room.id && window.RoomEngine && window.RoomEngine.activeRoomId > 0 && session()); };
  const rights = function() { const s = session(); return !!s && s.controllerLevel >= 1; };
  const live = function(category, id) { const r = window.Room, all = r && (category === FLOOR ? r.floorItems : r.wallItems); return all && all[id]; };
  const axes = function() { return window.__ghk_assen_keuze; };

  let _db = null, _open = null; // _open: true or false once you pressed the button or the cross
  function db() {
    if (!_db) { try { _db = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { _db = {}; } if (typeof _db.open === 'boolean') _open = _db.open; }
    return _db;
  }
  db();

  // The groups of this room: { name, off, items: [{ c: category, id, t: typeId, p: [x, y, z] or [place] }] }
  let _room = 0, _groups = [], _active = null, _came = 0, _count = -1, _dirty = 0;
  const where = function(c, f) { return c === FLOOR ? [f.x, f.y, Math.round(f.z * 100) / 100] : [String(f.location)]; };
  function write() {
    _dirty = 0;
    if (!_room) return;
    // Another tab may have written about another room
    try { const other = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; _db = other; } catch (_) {}
    if (_groups.length) _db[_room] = _groups.map(function(g) { return { n: g.name, l: g.items.map(function(i) { return [i.t].concat(i.p); }) }; });
    else delete _db[_room];
    if (_open !== null) _db.open = _open;
    try { localStorage.setItem(KEY, JSON.stringify(_db)); } catch (e) { console.warn('[Groepen] opslaan mislukt:', e); note('Opslaan lukt niet: de opslag van je browser is vol'); }
  }
  function enter(id) {
    if (_dirty) write();
    _room = id; _active = null; _came = now(); _count = -1; _rename = null; _sure = false;
    _db = null;
    _groups = (db()[id] || []).map(function(g) {
      return { name: g.n, off: false, items: g.l.map(function(i) { return { c: i.length > 2 ? FLOOR : WALL, id: 0, t: i[0], p: i.slice(1) }; }) };
    });
  }
  // Ties what is stored to what stands in the room now, and follows it
  function bind() {
    const r = window.Room, lost = [], used = new Set();
    _groups.forEach(function(g) {
      g.items.forEach(function(i) {
        const f = i.id && live(i.c, i.id);
        if (!f) { lost.push(i); return; }
        used.add(i.c + ':' + i.id);
        const p = where(i.c, f);
        if (p.join() !== i.p.join()) { i.p = p; if (!_dirty) _dirty = now(); }
      });
    });
    const count = Object.keys(r.floorItems || {}).length + Object.keys(r.wallItems || {}).length;
    if (!lost.length || count === _count && now() - _came > 10000) { _count = count; return; }
    _count = count;
    const exact = new Map(), tile = new Map(), kinds = new Set(lost.map(function(i) { return i.c + ':' + i.t; }));
    const add = function(m, k, v) { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    [[FLOOR, r.floorItems], [WALL, r.wallItems]].forEach(function(s) {
      Object.values(s[1] || {}).forEach(function(f) {
        if (!kinds.has(s[0] + ':' + f.typeId) || used.has(s[0] + ':' + f.id)) return;
        const p = where(s[0], f), k = s[0] + ':' + f.typeId + ':';
        add(exact, k + p.join(), f.id);
        if (s[0] === FLOOR) add(tile, k + p[0] + ',' + p[1], f.id);
      });
    });
    const take = function(i, id) { i.id = +id; used.add(i.c + ':' + id); i.p = where(i.c, live(i.c, id)); };
    const free = function(m, k, c) { return (m.get(k) || []).filter(function(id) { return !used.has(c + ':' + id); }); };
    const left = lost.filter(function(i) {
      const id = free(exact, i.c + ':' + i.t + ':' + i.p.join(), i.c)[0];
      if (id !== undefined) take(i, id);
      return id === undefined;
    });
    // Another height by now: certain when only one of that kind stands on the tile
    if (now() - _came > 3000) left.forEach(function(i) {
      const ids = i.c === FLOOR ? free(tile, i.c + ':' + i.t + ':' + i.p[0] + ',' + i.p[1], i.c) : [];
      if (ids.length === 1 && !i.id) { take(i, ids[0]); if (!_dirty) _dirty = now(); }
    });
  }
  const here = function(g, c) { return g.items.filter(function(i) { return i.id && (!c || i.c === c) && live(i.c, i.id); }); };

  // ── What you do with them ──
  function chosen() { const a = axes(); return a ? a.get() : { ids: [], category: 0 }; }
  function select(g, more) {
    _active = g;
    _note = '';
    const a = axes();
    if (!a) return;
    if (window.__ghk_build && !window.__ghk_build.on('assen')) window.__ghk_build.set(['assen'], true); // these do the moving
    if (g.off) { g.off = false; hide(); }
    const was = a.get(), floor = here(g, FLOOR).map(function(i) { return i.id; }), wall = here(g, WALL).map(function(i) { return i.id; });
    const all = function(ids) { return ids.length > 0 && ids.every(function(id) { return was.ids.indexOf(id) !== -1; }); };
    if (more && was.ids.length) {
      const mine = was.category === FLOOR ? floor : wall;
      if (!mine.length) { note(was.category === FLOOR ? 'Deze groep heeft alleen muurmeubels' : 'Deze groep heeft alleen vloermeubels'); return; }
      a.set(all(mine) ? was.ids.filter(function(id) { return mine.indexOf(id) === -1; }) : was.ids.concat(mine.filter(function(id) { return was.ids.indexOf(id) === -1; })), was.category);
      return;
    }
    const second = wall.length && (!floor.length || was.category === FLOOR && was.ids.length === floor.length && all(floor));
    a.set(second ? wall : floor, second ? WALL : FLOOR);
    if (floor.length && wall.length) note(second ? 'Muurmeubels gekozen. Nog eens klikken = vloer' : 'Vloermeubels gekozen. Nog eens klikken = muur');
  }
  function remove(ids, category) {
    const set = new Set(ids);
    _groups.forEach(function(g) { g.items = g.items.filter(function(i) { return i.c !== category || !set.has(i.id); }); });
  }
  function put(g) {
    const s = chosen();
    if (g.items.length + s.ids.length > MOST) { note('Meer dan ' + MOST + ' meubels in een groep kan niet'); return; }
    remove(s.ids, s.category);
    g.items = here(g); // what is no longer in the room goes out of it now
    s.ids.forEach(function(id) { const f = live(s.category, id); if (f) g.items.push({ c: s.category, id: +id, t: f.typeId, p: where(s.category, f) }); });
    write();
  }
  function blank() {
    let nr = _groups.length + 1;
    while (_groups.some(function(g) { return g.name === 'Groep ' + nr; })) nr++;
    return { name: 'Groep ' + nr, off: false, items: [] };
  }
  function make() {
    const g = blank();
    _groups.unshift(g);
    _active = g;
    put(g);
    write();
    _rename = g;
    draw();
  }
  function out() { const s = chosen(), set = new Set(s.ids); if (!_active) return; _active.items = here(_active).filter(function(i) { return i.c !== s.category || !set.has(i.id); }); write(); }
  function erase() { _groups = _groups.filter(function(g) { return g !== _active; }); _active = null; hide(); write(); }
  let _hid = '';
  function hide() {
    const set = new Set();
    _groups.forEach(function(g) { here(g).forEach(function(i) { if (g.off || i.off) set.add(i.c + ':' + i.id); }); });
    const key = Array.from(set).join();
    if (key === _hid) return;
    _hid = key;
    if (window.__ghk_wired) window.__ghk_wired.hide(set);
  }

  // ── The pictures ──
  // Drawn from the sprites that the room itself uses, so with the right colours, state and direction
  const THUMB = [54, 38], LARGE = [240, 180];
  const objectOf = function(i) { const e = window.RoomEngine; return e.getRoomObject(e.activeRoomId, i.id, i.c); };
  const _tinted = new WeakMap(); // texture -> { colour: canvas }
  function pictureOf(t, color) {
    const b = t.baseTexture, src = b && b.resource && b.resource.source, r = b && b.resolution || 1, f = t._frame;
    if (!src || !t.valid || !f || t._rotate) return null;
    const cut = { img: src, x: f.x * r, y: f.y * r, w: f.width * r, h: f.height * r };
    if ((color & 0xffffff) === 0xffffff) return cut;
    let mine = _tinted.get(t);
    if (!mine) _tinted.set(t, mine = {});
    if (!mine[color]) {
      const c = document.createElement('canvas'), g = c.getContext('2d');
      c.width = Math.max(1, cut.w); c.height = Math.max(1, cut.h);
      const paint = function() { g.drawImage(src, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height); };
      paint();
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = '#' + (color & 0xffffff).toString(16).padStart(6, '0');
      g.fillRect(0, 0, c.width, c.height);
      g.globalCompositeOperation = 'destination-in';
      paint();
      mine[color] = c;
    }
    return { img: mine[color], x: 0, y: 0, w: mine[color].width, h: mine[color].height };
  }
  // The sprites of these furni, back to front, with the box around them
  function spritesOf(items) {
    const e = window.RoomEngine, geo = e.getRoomInstanceGeometry(e.activeRoomId, 1), list = [], box = [Infinity, Infinity, -Infinity, -Infinity];
    items.forEach(function(i) {
      const o = objectOf(i), sprites = o && o.visualization && o.visualization.sprites;
      if (!sprites) return;
      const at = geo.getScreenPoint(o.getLocation()), dim = o.model.getValue('furniture_alpha_multiplier'), full = dim > 0 ? dim : 1; // faded for now: draw it whole
      sprites.forEach(function(s, n) {
        const t = s.texture;
        if (!s.visible || !t || !(s.alpha > 0)) return;
        const w = t.orig ? t.orig.width : t.width, h = t.orig ? t.orig.height : t.height;
        if (w < 2 || h < 2) return;
        const pic = pictureOf(t, s.color);
        if (!pic) return;
        const x = at.x + s.offsetX - (s.flipH ? w : 0), y = at.y + s.offsetY - (s.flipV ? h : 0);
        list.push({ i: i, s: s, t: t, pic: pic, x: x, y: y, w: w, h: h, solid: s.alpha / full >= 60, a: Math.min(1, s.alpha / 255 / full), z: at.z + s.relativeDepth - n * 1e-6 });
        if (s.alpha / full < 60 || s.blendMode === 1) return; // shadow and light do not count for the size
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x + w); box[3] = Math.max(box[3], y + h);
      });
    });
    list.sort(function(a, b) { return b.z - a.z; });
    return { list: list, box: box };
  }
  // Fits them into this part of a canvas; says how small they had to be
  function paint(ctx, what, x, y, w, h, glow) {
    const edge = (glow || 1) + 0.5;
    x += edge; y += edge; w -= 2 * edge; h -= 2 * edge;
    const b = what.box, bw = b[2] - b[0], bh = b[3] - b[1];
    if (!(bw > 0)) return 0;
    const k = Math.min(w / bw, h / bh, 1), dx = x + (w - bw * k) / 2 - b[0] * k, dy = y + (h - bh * k) / 2 - b[1] * k;
    const some = function(on, list) { list.forEach(function(p) { sprite(on, p); }); };
    const loud = what.one ? what.list.filter(function(p) { return p.i === what.one; }) : what.list;
    ctx.save();
    ctx.beginPath(); ctx.rect(x - edge, y - edge, w + 2 * edge, h + 2 * edge); ctx.clip();
    ctx.imageSmoothingQuality = 'high';
    if (what.one) some(ctx, what.list.filter(function(p) { return p.i !== what.one; }));
    // A thin line of light around them: their shape in one colour, a bit to every side
    const layer = document.createElement('canvas'), on = layer.getContext('2d'), real = ctx.getTransform();
    layer.width = ctx.canvas.width; layer.height = ctx.canvas.height;
    on.setTransform(real);
    on.imageSmoothingQuality = 'high';
    some(on, loud.filter(function(p) { return p.s.blendMode !== 1 && p.solid; }));
    on.setTransform(1, 0, 0, 1, 0, 0);
    on.globalCompositeOperation = 'source-in';
    on.fillStyle = glowColor();
    on.fillRect(0, 0, layer.width, layer.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const far = (glow || 1) * real.a;
    for (let n = 0; n < 12; n++) ctx.drawImage(layer, Math.cos(n * Math.PI / 6) * far, Math.sin(n * Math.PI / 6) * far);
    ctx.setTransform(real);
    some(ctx, loud);
    ctx.restore();
    return k;
    function sprite(ctx, p) {
      const trim = p.t.trim, f = p.t._frame, tx = trim ? trim.x : 0, ty = trim ? trim.y : 0;
      ctx.save();
      ctx.translate(dx + (p.s.flipH ? p.x + p.w : p.x) * k, dy + (p.s.flipV ? p.y + p.h : p.y) * k);
      ctx.scale(p.s.flipH ? -k : k, p.s.flipV ? -k : k);
      ctx.globalAlpha = p.a;
      if (p.s.blendMode === 1) ctx.globalCompositeOperation = 'lighter';
      try { ctx.drawImage(p.pic.img, p.pic.x, p.pic.y, p.pic.w, p.pic.h, tx, ty, f.width, f.height); } catch (_) {}
      ctx.restore();
    }
  }
  // White; with a colour chosen for the Gheloo windows the light one of that, as on the buttons
  const glowColor = function() { const c = _new ? getComputedStyle(_new).color : ''; return !c || c === 'rgb(166, 176, 255)' ? '#fff' : c; };
  function canvasOf(size, className) { const c = document.createElement('canvas'), r = Math.max(1, Math.ceil(window.devicePixelRatio || 1)); c.width = size[0] * r; c.height = size[1] * r; c.style.width = size[0] + 'px'; c.style.height = size[1] + 'px'; c.className = className; return c; }
  function wipe(c, size) { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.scale(c.width / size[0], c.height / size[1]); return g; }
  // Spread over the room they would be dots: then the kinds side by side, the most used first
  function thumb(g) { picture(g, here(g), THUMB, g.off); }
  // Also of one furni: g is then the furni itself
  function picture(g, items, size, off) {
    if (!g.pic) g.pic = canvasOf(size, 'plaat');
    if (off) return; // hidden: the picture stays as it was
    if (!items.length) { if (g.look) { g.look = ''; wipe(g.pic, size); } return; } // nothing left in the room
    items = items.filter(function(i) { return !i.off; });
    if (!items.length) return;
    const look = items.map(function(i) {
      const o = objectOf(i), v = o && o.visualization && o.visualization.sprites;
      return i.id + ':' + i.p.join() + ':' + (o ? o.getDirection().x + ':' + o.getState(0) + ':' + (v ? v.filter(function(s) { return s.texture && s.texture.valid; }).length + ':' + v.map(function(s) { return s.alpha; }).join() + ':' + o.model.getValue('furniture_alpha_multiplier') : 0) : '');
    }).join(';') + glowColor();
    if (look === g.look) return;
    g.look = look;
    const ctx = wipe(g.pic, size), all = spritesOf(items), b = all.box, k = Math.min(size[0] / (b[2] - b[0]), size[1] / (b[3] - b[1]));
    if (k >= 0.2 || items.length === 1) { paint(ctx, all, 0, 0, size[0], size[1]); return; }
    const kinds = new Map();
    items.forEach(function(i) { const key = i.c + ':' + i.t; if (kinds.has(key)) kinds.get(key).n++; else kinds.set(key, { i: i, n: 1 }); });
    const some = Array.from(kinds.values()).sort(function(a, b) { return b.n - a.n; }).slice(0, 3), w = size[0] / some.length;
    some.forEach(function(s, n) { paint(ctx, spritesOf([s.i]), n * w + 1, 0, w - 2, size[1]); });
  }
  let _large = null, _largeOf = null, _again = 0;
  function large(g, row, one, twice) { // one: this furni in its place, the others faint
    if (_large) { _large.remove(); _large = null; }
    _largeOf = null;
    if (!g || g.off) return;
    const what = spritesOf(here(g).filter(function(i) { return !i.off; }));
    what.one = one;
    if (one) what.list.forEach(function(p) { if (p.i !== one) p.a *= 0.18; });
    if (!what.list.length) return;
    const c = canvasOf(LARGE, ''), r = _box.getBoundingClientRect(), at = row.getBoundingClientRect();
    paint(wipe(c, LARGE), what, 0, 0, LARGE[0], LARGE[1], 1.5);
    // Just chosen or let go: the room fades them a moment later than it says, so once more after that
    clearTimeout(_again);
    if (!twice) _again = setTimeout(function() { if (_largeOf === row && row.isConnected) large(g, row, one, true); }, 250);
    _large = document.createElement('div');
    _large.id = '__gr_groot';
    _large.appendChild(c);
    _large.style.right = Math.round(innerWidth - r.left + 8) + 'px';
    _large.style.top = Math.round(Math.max(8, Math.min(innerHeight - LARGE[1] - 30, at.top + at.height / 2 - LARGE[1] / 2 - 9))) + 'px';
    _largeOf = row;
    document.body.appendChild(_large);
  }

  // ── The window ──
  const style = document.createElement('style');
  style.textContent =
    '#__gr{position:fixed;right:12px;bottom:66px;z-index:83;display:none;flex-direction:column;width:240px;border-radius:10px;background:#12131a;color:#eceefb;border:1px solid #23252f;box-shadow:0 6px 20px rgba(0,0,0,.45);font-size:12px;line-height:15px;overflow:hidden;user-select:none}#__gr.show{display:flex}' +
    '#__gr button{display:flex;align-items:center;justify-content:center;height:26px;padding:0 8px;border:0;border-radius:6px;background:#1c1e2a;color:#a6b0ff;font:inherit;font-weight:600;cursor:pointer}#__gr button:hover{background:#6c7cff;color:#fff}#__gr button:disabled{opacity:.35;pointer-events:none}' +
    '#__gr .kop{display:flex;align-items:center;gap:6px;height:30px;padding:0 4px 0 10px;background:#0a0b10;font-weight:600}#__gr .kop span{flex:1}#__gr .kop button{width:22px;height:22px;padding:0;background:transparent}#__gr .kop button:hover{background:#6c7cff}' +
    '#__gr .lijst{max-height:min(400px,46vh);overflow-y:auto;padding:5px 5px 2px;scrollbar-width:thin;scrollbar-color:#6c7cff transparent}' +
    '#__gr .rij{display:flex;align-items:center;gap:6px;height:44px;margin-bottom:3px;padding:0 9px 0 3px;border-radius:6px;background:#1c1e2a;cursor:pointer;box-shadow:inset 0 0 0 1px transparent}#__gr .rij:hover{box-shadow:inset 0 0 0 1px #6c7cff}#__gr .rij.actief{box-shadow:inset 0 0 0 2px #6c7cff}#__gr .rij.gekozen{background:#6c7cff;color:#fff}' +
    '#__gr .rij span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#__gr .rij b{font-weight:600;opacity:.7;font-variant-numeric:tabular-nums}#__gr .rij button{width:24px;height:24px;padding:0;background:transparent;color:inherit;opacity:.8}#__gr .rij button:hover{background:rgba(255,255,255,.16);opacity:1}#__gr .rij.weg span,#__gr .rij.weg b{opacity:.45}' +
    '#__gr .rij .plaat{flex:none;border-radius:5px;background:#0a0b10}#__gr .rij.weg .plaat{opacity:.3}#__gr_groot{position:fixed;z-index:84;padding:8px;border-radius:10px;background:#12131a;border:1px solid #23252f;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none}#__gr_groot canvas{display:block}' +
    '#__gr .rij .open{width:16px;margin-right:-4px}#__gr .rij .open svg{transition:transform .12s}#__gr .rij .open.is svg{transform:rotate(90deg)}' +
    '#__gr .stuk{display:flex;align-items:center;gap:6px;height:36px;margin:0 0 3px 16px;padding:0 9px 0 3px;border-radius:6px;background:#181a24;cursor:pointer;box-shadow:inset 0 0 0 1px transparent}#__gr .stuk:hover{box-shadow:inset 0 0 0 1px #6c7cff}#__gr .stuk.gekozen{background:#6c7cff;color:#fff}#__gr .stuk .plaat{flex:none;border-radius:5px;background:#0a0b10}#__gr .stuk.weg .plaat,#__gr .stuk.weg span{opacity:.35}' +
    '#__gr .stuk span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#__gr .stuk small{display:block;font-size:10px;line-height:12px;opacity:.65}#__gr .stuk button{width:24px;height:24px;padding:0;background:transparent;color:inherit;opacity:.8}#__gr .stuk button:hover{background:rgba(255,255,255,.16);opacity:1}#__gr .lijst>.meer{width:calc(100% - 16px);margin:0 0 3px 16px}' +
    '#__gr .doel{box-shadow:inset 0 0 0 2px #a6b0ff!important;background:#23263a!important}#__gr .voet .doel:disabled{opacity:1}#__gr_sleep{position:fixed;z-index:400;display:flex;align-items:center;gap:6px;padding:4px 9px 4px 4px;border-radius:8px;background:#12131a;color:#eceefb;border:1px solid #6c7cff;box-shadow:0 6px 20px rgba(0,0,0,.45);font-size:12px;font-weight:600;pointer-events:none}#__gr_sleep canvas{border-radius:5px;background:#0a0b10}' +
    '#__gr .rij input{flex:1;min-width:0;height:22px;padding:0 6px;border:1px solid #6c7cff;border-radius:5px;outline:0;background:#0a0b10;color:#eceefb;font:inherit}' +
    '#__gr .uitleg{padding:2px 10px 7px;color:#82849a;font-size:11px;line-height:14px}#__gr .uitleg:empty{display:none}' +
    '#__gr .voet{display:flex;gap:4px;padding:5px;border-top:1px solid #23252f}#__gr .voet button{flex:1}#__gr .voet .prul{flex:0 0 28px;padding:0}#__gr .voet .prul.zeker{flex:0 0 58px;background:#6c7cff;color:#fff}';
  (document.head || document.documentElement).appendChild(style);

  const ICON = function(d) { return '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  const EYE = ICON('<path d="M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8z"/><circle cx="8" cy="8" r="2"/>'), SHUT = ICON('<path d="M2 6.500C3.500 9 5.500 10 8 10s4.500-1 6-3.500M8 10v2.500M4 9l-1.300 2M12 9l1.300 2"/>');
  const BIN = ICON('<path d="M2.500 4.500h11M6 4.500V2.500h4v2M4 4.500l.700 9h6.600l.700-9"/>');
  let _box = null, _list = null, _help = null, _new = null, _in = null, _outB = null, _bin = null, _seen = '', _rename = null, _sure = false, _sureEnd = 0, _note = '', _noteEnd = 0;
  function note(t) { _note = t; _noteEnd = now() + 4000; _seen = ''; }
  function build() {
    _box = document.createElement('div');
    _box.id = '__gr';
    _box.innerHTML = '<div class="kop"><span>Groepen</span><button type="button" title="Sluiten (open met de knop linksboven)">&#10005;</button></div><div class="lijst"></div><div class="uitleg"></div><div class="voet"></div>';
    _list = _box.querySelector('.lijst');
    _help = _box.querySelector('.uitleg');
    _box.querySelector('.kop button').addEventListener('click', function() { _open = false; write(); tick(); });
    const foot = _box.querySelector('.voet');
    const button = function(html, title, click) { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = html; b.title = title; b.addEventListener('click', function() { b.blur(); click(); _seen = ''; tick(); }); foot.appendChild(b); return b; };
    _new = button('+ Nieuw', 'Nieuwe groep van de meubels die je gekozen hebt', make);
    _in = button('Erin', 'Zet de gekozen meubels in de groep met de rand', function() { put(_active); });
    _outB = button('Eruit', 'Haal de gekozen meubels uit de groep met de rand', out);
    _bin = button(BIN, 'Groep weg, de meubels blijven staan', function() {
      if (!_sure) { _sure = true; clearTimeout(_sureEnd); _sureEnd = setTimeout(function() { _sure = false; _seen = ''; }, 3000); return; }
      _sure = false;
      erase();
    });
    _bin.className = 'prul';
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { _box.addEventListener(t, function(e) { if (e.target.tagName === 'INPUT') e.stopPropagation(); }); }); // the hotel's hotkeys
    document.body.appendChild(_box);
  }
  function rowOf(g, sel) {
    const r = document.createElement('div'), eye = document.createElement('button'), count = document.createElement('b'), n = here(g).length, gone = g.items.length - n;
    r.__g = g;
    r.className = 'rij' + (g === _active ? ' actief' : '') + (sel ? ' gekozen' : '') + (g.off ? ' weg' : '');
    eye.type = 'button';
    eye.title = g.off ? 'Weer tonen' : 'Verbergen, alleen voor jou';
    eye.innerHTML = g.off ? SHUT : EYE;
    eye.addEventListener('click', function(e) {
      e.stopPropagation();
      g.off = !g.off;
      if (g.off && sel) axes().set([], 0);
      hide(); tick();
    });
    count.textContent = n;
    try { thumb(g); } catch (e) { console.warn('[Groepen] plaatje mislukt:', e); }
    r.addEventListener('mouseenter', function() { try { large(g, r); } catch (_) {} });
    r.addEventListener('mouseleave', function() { large(null); });
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = 'open' + (g.open ? ' is' : '');
    arrow.title = g.open ? 'Dichtklappen' : 'Alle meubels apart tonen';
    arrow.innerHTML = ICON('<path d="M6 4l4 4-4 4"/>');
    arrow.addEventListener('click', function(e) { e.stopPropagation(); g.open = !g.open; g.most = STEP; tick(); });
    if (_rename === g) {
      const i = document.createElement('input');
      i.maxLength = 40;
      i.value = g.name;
      let done = false;
      const end = function(keep) { if (done) return; done = true; if (keep && i.value.trim()) { g.name = i.value.trim(); write(); } _rename = null; _seen = ''; tick(); };
      i.addEventListener('keydown', function(e) { if (e.key === 'Enter') end(true); else if (e.key === 'Escape') { e.preventDefault(); end(false); } });
      i.addEventListener('blur', function() { end(true); });
      r.append(arrow, eye, g.pic, i, count);
      setTimeout(function() { i.focus(); i.select(); }, 0);
      return r;
    }
    const name = document.createElement('span');
    name.textContent = g.name;
    r.title = g.name + ': ' + n + (n === 1 ? ' meubel' : ' meubels') + (gone ? ', ' + gone + ' niet meer in de kamer' : '') + '\nKlik: alles kiezen. Ctrl + klik: erbij kiezen\nDubbelklik: andere naam';
    r.append(arrow, eye, g.pic, name, count);
    name.addEventListener('dblclick', function() { _rename = g; _seen = ''; tick(); });
    r.addEventListener('click', function(e) {
      if (e.detail > 1) return;
      select(g, e.ctrlKey || e.metaKey); tick();
    });
    return r;
  }
  // One furni of an opened group
  const STEP = 60, SMALL = [38, 30];
  const heightOf = function(i) { return i.c === FLOOR ? i.p[2] : -1000; };
  const piecesOf = function(g) { return here(g).sort(function(a, b) { return heightOf(b) - heightOf(a) || (b.p[0] + b.p[1]) - (a.p[0] + a.p[1]) || a.id - b.id; }).slice(0, g.most); }; // highest, then nearest
  function pieceRow(g, i, sel) {
    const r = document.createElement('div'), eye = document.createElement('button'), name = document.createElement('span'), at = document.createElement('small');
    const f = window.FurniData && window.FurniData[i.c === FLOOR ? 'floor' : 'wall'][i.t], off = g.off || i.off;
    r.__g = g;
    r.addEventListener('pointerdown', function(e) { if (e.button === 0 && !e.target.closest('button')) _pull = { i: i, x: e.clientX, y: e.clientY }; });
    r.className = 'stuk' + (sel ? ' gekozen' : '') + (off ? ' weg' : '');
    eye.type = 'button';
    eye.title = off ? 'Weer tonen' : 'Alleen dit meubel verbergen, alleen voor jou';
    eye.innerHTML = off ? SHUT : EYE;
    eye.addEventListener('click', function(e) {
      e.stopPropagation();
      if (g.off) { g.off = false; here(g).forEach(function(x) { x.off = x !== i; }); } // the others stay hidden
      else i.off = !i.off;
      if (i.off && sel) pick(i, true);
      hide(); tick();
    });
    name.textContent = f && f.name || 'Meubel';
    at.textContent = i.c === FLOOR ? 'x ' + i.p[0] + '  y ' + i.p[1] + '  z ' + i.p[2] : 'Muur';
    name.appendChild(at);
    r.title = (f && f.name || 'Meubel') + '\nKlik: alleen dit meubel. Ctrl + klik: erbij of eruit\nSlepen: naar een andere groep';
    try { picture(i, [i], SMALL, off); } catch (_) {}
    r.append(eye, i.pic || canvasOf(SMALL, 'plaat'), name);
    r.addEventListener('mouseenter', function() { try { large(i.off ? null : g, r, i); } catch (_) {} });
    r.addEventListener('mouseleave', function() { large(null); });
    r.addEventListener('click', function(e) { _active = g; if (off) { if (g.off) { g.off = false; here(g).forEach(function(x) { x.off = true; }); } i.off = false; hide(); } pick(i, e.ctrlKey || e.metaKey || e.altKey); tick(); });
    return r;
  }
  function pick(i, more) {
    const a = axes();
    if (!a) return;
    _note = '';
    if (window.__ghk_build && !window.__ghk_build.on('assen')) window.__ghk_build.set(['assen'], true);
    const was = a.get();
    if (!more || !was.ids.length) { a.set([i.id], i.c); return; }
    if (was.category !== i.c) { note('Vloer en muur kunnen niet samen'); return; }
    a.set(was.ids.indexOf(i.id) === -1 ? was.ids.concat(i.id) : was.ids.filter(function(id) { return id !== i.id; }), i.c);
  }
  // Dragging furni to a group
  let _pull = null, _noClick = false; // { i: the row it began on, or null = from the room, x, y, items, ghost, over }
  function moveTo(g, items) {
    if (g.items.length + items.length > MOST) { note('Meer dan ' + MOST + ' meubels in een groep kan niet'); return; }
    [FLOOR, WALL].forEach(function(c) { const ids = items.filter(function(i) { return i.c === c; }).map(function(i) { return i.id; }); if (ids.length) remove(ids, c); });
    items.forEach(function(i) { const f = live(i.c, i.id); if (f) g.items.push({ c: i.c, id: i.id, t: f.typeId, p: where(i.c, f) }); });
    _active = g;
    hide(); write();
    note(items.length + (items.length === 1 ? ' meubel' : ' meubels') + ' naar ' + g.name);
  }
  function overOf(e) {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || !_box || !_box.contains(el)) return null;
    return el.closest('.rij, .stuk') || (_new.contains(el) || el.closest('.voet') && Math.abs(e.clientX - _new.getBoundingClientRect().x - _new.offsetWidth / 2) < _new.offsetWidth / 2 ? _new : null);
  }
  function letGo() {
    if (_pull && _pull.ghost) _pull.ghost.remove();
    if (_box) _box.querySelectorAll('.doel').forEach(function(x) { x.classList.remove('doel'); });
    _pull = null;
  }
  // Pointer events: those of the mouse in the room are taken by assen.js
  window.addEventListener('pointerdown', function(e) { if (e.button === 1 && e.target.tagName === 'CANVAS' && on() && rights() && _box && _box.classList.contains('show')) _pull = { i: null, x: e.clientX, y: e.clientY }; }, true);
  window.addEventListener('pointermove', function(e) {
    if (!_pull) return;
    if (!e.buttons) { letGo(); return; }
    if (!_pull.items) {
      if (Math.hypot(e.clientX - _pull.x, e.clientY - _pull.y) < 6) return;
      const s = chosen(), all = s.ids.map(function(id) { return { c: s.category, id: +id }; });
      _pull.items = !_pull.i || s.category === _pull.i.c && s.ids.indexOf(_pull.i.id) !== -1 ? all : [{ c: _pull.i.c, id: _pull.i.id }];
      if (!_pull.items.length) { _pull = null; return; }
      large(null);
      const ghost = _pull.ghost = document.createElement('div'), c = canvasOf(SMALL, '');
      ghost.id = '__gr_sleep';
      try { paint(wipe(c, SMALL), spritesOf([_pull.i || _pull.items[0]]), 0, 0, SMALL[0], SMALL[1]); } catch (_) {}
      ghost.append(c, _pull.items.length + (_pull.items.length === 1 ? ' meubel' : ' meubels'));
      document.body.appendChild(ghost);
    }
    _pull.ghost.style.left = e.clientX + 14 + 'px';
    _pull.ghost.style.top = e.clientY + 10 + 'px';
    const over = overOf(e), r = _list.getBoundingClientRect();
    if (e.clientX > r.left && e.clientX < r.right) { if (e.clientY < r.top + 18) _list.scrollTop -= 9; else if (e.clientY > r.bottom - 18 && e.clientY < r.bottom + 6) _list.scrollTop += 9; }
    _box.querySelectorAll('.doel').forEach(function(x) { x.classList.remove('doel'); });
    if (over === _new) _new.classList.add('doel');
    else if (over) _list.querySelectorAll('.rij').forEach(function(x) { if (x.__g === over.__g) x.classList.add('doel'); });
  }, true);
  window.addEventListener('pointerup', function(e) {
    if (!_pull) return;
    const p = _pull, over = p.items && overOf(e);
    letGo();
    if (!p.items) return;
    _noClick = true;
    setTimeout(function() { _noClick = false; }, 0);
    if (!over) return;
    const inside = function(g, i) { return g.items.some(function(x) { return x.c === i.c && x.id === i.id; }); };
    if (over === _new) { const g = blank(); _groups.unshift(g); moveTo(g, p.items); _rename = g; }
    else if (_groups.indexOf(over.__g) !== -1) { const fresh = p.items.filter(function(i) { return !inside(over.__g, i); }); if (fresh.length) moveTo(over.__g, fresh); }
    _seen = '';
    tick();
  }, true);
  window.addEventListener('click', function(e) { if (_noClick && _box && _box.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  function draw() {
    const s = chosen(), set = new Set(s.ids);
    const all = _groups.map(function(g) { const l = s.category ? here(g, s.category) : []; return l.length > 0 && l.every(function(i) { return set.has(i.id); }); });
    if (_note && now() > _noteEnd) _note = '';
    const inside = _active ? here(_active, s.category || undefined).filter(function(i) { return set.has(i.id); }).length : 0;
    const pieces = _groups.map(function(g) { return g.open ? piecesOf(g) : []; });
    const key = JSON.stringify([pieces.map(function(l) { return l.map(function(i) { return [i.id, i.p, !!i.off, i.c === s.category && set.has(i.id)]; }); }), _groups.map(function(g, n) { return [!!g.open, g.most, g.name, g.off, here(g).length, g.items.length, g === _active, all[n], g === _rename]; }), s.ids.length, inside, _sure, _note]);
    if (key === _seen) return;
    _seen = key;
    if (!(_rename && _list.querySelector('input'))) { // not while you type a name
      const top = _list.scrollTop;
      _list.textContent = '';
      _groups.forEach(function(g, n) {
        _list.appendChild(rowOf(g, all[n]));
        if (!g.open) return;
        pieces[n].forEach(function(i) { _list.appendChild(pieceRow(g, i, i.c === s.category && set.has(i.id))); });
        const rest = here(g).length - pieces[n].length;
        if (rest < 1) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'meer';
        b.textContent = 'Nog ' + rest + ' tonen';
        b.addEventListener('click', function() { g.most += STEP; tick(); });
        _list.appendChild(b);
      });
      _list.scrollTop = top;
    }
    _help.textContent = _note || (!_groups.length && !s.ids.length ? 'Kies meubels met Ctrl + Shift + slepen, en druk dan op + Nieuw.' : s.ids.length ? s.ids.length + (s.ids.length === 1 ? ' meubel gekozen' : ' meubels gekozen. Alt + klik in de kamer: eruit') : '');
    _new.disabled = !s.ids.length;
    _in.disabled = !_active || !s.ids.length || inside === s.ids.length;
    _outB.disabled = !_active || !inside;
    _bin.disabled = !_active;
    _bin.classList.toggle('zeker', _sure);
    _bin.innerHTML = _sure ? 'Zeker?' : BIN;
  }
  // Left of what the hotel shows about a furni or player
  function place() {
    const e = document.querySelector('.nitro-infostand-container, .nitro-infostand'), r = e && e.getBoundingClientRect();
    const right = r && r.width && r.right > innerWidth - 60 && r.bottom > innerHeight / 2 ? Math.round(innerWidth - r.left + 10) + 'px' : '12px';
    if (_box.style.right !== right) _box.style.right = right;
  }
  function tick() {
    if (_largeOf && !(_largeOf.isConnected && _largeOf.matches(':hover'))) large(null);
    if (!inRoom()) { if (_box) _box.classList.remove('show'); return; }
    if (window.Room.id !== _room) { _hid = ''; if (window.__ghk_wired) window.__ghk_wired.hide(new Set()); enter(window.Room.id); }
    const show = on() && rights() && _open !== false && (_open === true || _groups.length > 0 || chosen().ids.length > 1);
    if (!_box) { if (!show || !document.body) return; build(); }
    _box.classList.toggle('show', show);
    if (!show) return;
    draw();
    place();
  }
  window.__ghk_groepen = { isOpen: function() { return !!_box && _box.classList.contains('show'); }, toggle: function() { _open = !(_box && _box.classList.contains('show')); write(); tick(); } };

  window.onPacket('RoomReady', function() { if (_dirty) write(); _room = 0; });
  setInterval(tick, 200);
  setInterval(function() {
    if (!inRoom() || window.Room.id !== _room || !_groups.length) return;
    bind();
    if (_box && _box.classList.contains('show')) _groups.forEach(function(g) { try { thumb(g); if (g.open) piecesOf(g).forEach(function(i) { picture(i, [i], SMALL, g.off || i.off); }); } catch (_) {} }); // turned, moved or loaded by now
    if (_groups.some(function(g) { return g.off || g.items.some(function(i) { return i.off; }); })) { if (!on() || !rights()) _groups.forEach(function(g) { g.off = false; g.items.forEach(function(i) { i.off = false; }); }); _hid += ' '; hide(); }
    if (_dirty && now() - _dirty > 3000) write();
  }, 1000);
  window.addEventListener('pagehide', function() { if (_dirty) write(); });
})();

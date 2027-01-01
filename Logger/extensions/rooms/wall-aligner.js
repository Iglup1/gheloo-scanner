(function() {
  if (window.__ghk_uit && window.__ghk_uit('wallaligner')) return; // hidden in the menu = off
  if (document.getElementById('__wa_panel')) return;

  // WallAligner and Poster Mover are one tool with two modes (user, 2026-11-11): the mode
  // buttons in either header hide the current panel and show the other at the same spot.
  // Defined in both files (same code), whichever loads first wins.
  if (!window.__ghk_wallMode) window.__ghk_wallMode = function(to) {
    const wa = document.getElementById('__wa_panel'), pm = document.getElementById('__pm_panel');
    if (!wa || !pm) return;
    const from = to === 'poster' ? wa : pm, dest = to === 'poster' ? pm : wa;
    if (dest.style.display !== 'none' && from.style.display === 'none') return;
    const r = from.getBoundingClientRect();
    from.style.display = 'none';
    dest.style.right = 'auto';
    dest.style.left = Math.max(0, r.left) + 'px';
    dest.style.top = Math.max(0, r.top) + 'px';
    dest.style.display = '';
    if (window.__ghk_bringToFront) window.__ghk_bringToFront(dest);
  };

  // WallAligner — port of QDaves/WallAligner (github.com/QDaves/WallAligner, a G-Earth/
  // Xabbo C# + Avalonia extension, credits there to Rob/b7c) onto this repo's own packet
  // plumbing. Same feature set: room canvas with every wall item, select/drag/resize/
  // rotate, nudge + z-layer, text/SVG/draw patterns that pull existing wall items into a
  // shape, grid alignment (with load/save), undo/redo, live in-client preview and the
  // "click-through" overlay over the game.
  //
  // Mapped differently because this runs inside the page instead of a separate window:
  //  - Overlay = the canvas detaches into a fixed layer over the hotel; clicks fall
  //    through to the game except on items/objects/handles (or with Alt/Ctrl/Shift held,
  //    or "Move view / select area" on). "Align to room" lines it up with the real room
  //    through window.RoomEngine (core/eval-hook.js); otherwise pan it by hand like the
  //    original.
  //  - Live preview = injected IN ItemUpdate packets (the client-only update the C#
  //    version sends through G-Earth). Our own injected copies are ignored by the state
  //    tracker below so they never count as a server confirmation.
  //  - Text outlines come from a rasterised canvas glyph trace instead of SkiaSharp glyph
  //    paths; SVG uses the browser's own SVGGeometryElement path measuring.
  // Untested live: everything here was ported from source without a hotel session.

  const WALL_RE = /:w=(-?\d+),(-?\d+)\s+l=(-?\d+),(-?\d+)\s+([lr])/;
  const PREVIEW_LIMIT = 350;
  const WALL_CATEGORY = 20;   // Nitro RoomObjectCategory.WALL
  const ROOM_CANVAS_ID = 1;   // same main-canvas id jason.js uses

  function _outId(name) {
    if (!window.PKT || !window.PKT.OUT) return null;
    for (const id in window.PKT.OUT) if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return parseInt(id);
    return null;
  }
  function _inId(name) {
    if (!window.PKT || !window.PKT.IN) return null;
    for (const id in window.PKT.IN) if (window.shortName(window.PKT.IN[id], 'IN') === name) return parseInt(id);
    return null;
  }
  function _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  // C# Math.Round defaults to banker's rounding; the layout math depends on it at .5 offsets.
  function roundEven(x) { return Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : Math.round(x); }
  function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
  // Build cooldown (core/ws.js): PlaceObject/PurchaseFromCatalog < ~300 ms apart are dropped.
  const BUILD_GAP_MS = window.__GH_BUILD_GAP_MS || 350;

  // ── Geometry ──
  function P(x, y) { return { x: x, y: y }; }
  function add(a, b) { return P(a.x + b.x, a.y + b.y); }
  function sub(a, b) { return P(a.x - b.x, a.y - b.y); }
  function mul(a, k) { return P(a.x * k, a.y * k); }
  function len(a) { return Math.sqrt(a.x * a.x + a.y * a.y); }
  function boundsOf(points) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity, n = 0;
    for (const p of points) { n++; if (p.x < l) l = p.x; if (p.y < t) t = p.y; if (p.x > r) r = p.x; if (p.y > b) b = p.y; }
    return n === 0 ? rect(0, 0, 0, 0) : rect(l, t, r - l, b - t);
  }
  function rect(x, y, w, h) { return { x: x, y: y, w: w, h: h }; }
  function rCenter(r) { return P(r.x + r.w / 2, r.y + r.h / 2); }
  function rInflate(r, d) { return rect(r.x - d, r.y - d, r.w + d * 2, r.h + d * 2); }
  function rContains(r, p) { return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; }
  function rIntersects(a, b) { return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h; }
  function rNorm(a, b) { return rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); }
  function rTL(r) { return P(r.x, r.y); }
  function rBR(r) { return P(r.x + r.w, r.y + r.h); }

  // ── Wall locations ── ":w=W1,W2 l=L1,L2 dir"
  function parseLoc(str) {
    const m = WALL_RE.exec(str || '');
    return m ? { wx: +m[1], wy: +m[2], ox: +m[3], oy: +m[4], o: m[5] } : null;
  }
  function fmtLoc(l) { return ':w=' + l.wx + ',' + l.wy + ' l=' + l.ox + ',' + l.oy + ' ' + l.o; }
  function sameLoc(a, b) { return !!a && !!b && a.wx === b.wx && a.wy === b.wy && a.ox === b.ox && a.oy === b.oy && a.o === b.o; }

  // ── WallLayout (core/WallLayout.cs) ──
  function planAt(plan, x, y) { return plan.tiles[y][x]; }
  function wallHeightAt(room, x, y) {
    const plan = room.plan;
    if (x < 0 || y < 0 || x >= plan.width || y >= plan.length) return 0;
    const isEntry = room.entry.x === x && room.entry.y === y;
    if (planAt(plan, x, y) >= 0 && !isEntry) return planAt(plan, x, y);
    const baseline = 3.59375;
    if (plan.wallHeight >= 0) return baseline + plan.wallHeight * (isEntry ? 1 : 2);
    return baseline + (isEntry ? 0 : Math.max(0, plan.maxTile));
  }
  function project(room, l) {
    const unit = 64 / room.plan.scale;
    return P((l.wx - l.wy) * 32 + l.ox * unit - (l.o === 'r' ? 32 : 0),
      (l.wx + l.wy) * 16 + l.oy * unit - wallHeightAt(room, l.wx, l.wy) * 32);
  }
  function locate(room, point, original, layer) {
    const unit = 64 / room.plan.scale;
    const wy = clamp(layer, 0, room.plan.length);
    const adjusted = point.x + (original.o === 'r' ? 32 : 0);
    const wx = Math.floor(adjusted / 32) + wy;
    const lx = roundEven((adjusted - (wx - wy) * 32) / unit);
    const ly = roundEven((point.y - (wx + wy) * 16 + wallHeightAt(room, wx, wy) * 32) / unit);
    return { wx: wx, wy: wy, ox: lx, oy: ly, o: original.o };
  }
  function locateFront(room, point, original, front) { return locate(room, point, original, front ? room.plan.length : 0); }

  // ── Events ──
  function Emitter() { const subs = []; return { on: function(f) { subs.push(f); return function() { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }, emit: function() { const a = arguments; subs.slice().forEach(function(f) { try { f.apply(null, a); } catch (e) { console.error('[WallAligner]', e); } }); } }; }

  // ── Cancellation (stand-in for CancellationTokenSource) ──
  class Cancelled extends Error { constructor() { super('Cancelled'); } }
  function makeToken(parent) {
    const t = { cancelled: false, subs: [], children: [] };
    t.cancel = function() {
      if (t.cancelled) return;
      t.cancelled = true;
      t.subs.splice(0).forEach(function(f) { try { f(); } catch (e) {} });
      t.children.forEach(function(c) { c.cancel(); });
    };
    t.onCancel = function(f) { if (t.cancelled) f(); else t.subs.push(f); };
    if (parent) { parent.children.push(t); if (parent.cancelled) t.cancel(); }
    return t;
  }
  function throwIfCancelled(t) { if (t && t.cancelled) throw new Cancelled(); }
  function untilCancelled(promise, t) {
    return new Promise(function(resolve, reject) {
      t.onCancel(function() { reject(new Cancelled()); });
      promise.then(resolve, reject);
    });
  }
  function sleepTok(ms, t) { return untilCancelled(sleep(ms), t); }

  // ════════════════════════════════════════════════════════════════════════════
  // Session (core/WallSession.cs) — room snapshot, client preview, server moves.
  // ════════════════════════════════════════════════════════════════════════════
  const S = {
    room: null,
    status: 'Enter or reload a room',
    pickStart: false,
    changed: Emitter(),
    itemChanged: Emitter(),
    startPicked: Emitter(),
  };
  let _generation = 0;
  let _roomId = null;
  let _plan = null;
  let _entry = { x: -1, y: -1 };
  let _rights = null;            // null = unknown (treated as editable), true/false once the server says
  let _itemsLoaded = false;
  const _items = new Map();      // id → { id, kind, location, state, ownerId, ownerName }
  const _previews = new Map();   // id → target location currently shown client-side
  let _previewGeneration = -1;
  let _injecting = false;
  const _injectTokens = new Map(); // id → { loc, until } — worker mode delivers injected packets async

  function _parsePlan(str, scaleFlag, wallHeight) {
    if (!str) return null;
    const rows = String(str).split(/\r\n|\r|\n/).filter(function(r) { return r.length > 0; });
    if (!rows.length) return null;
    const width = rows.reduce(function(m, r) { return Math.max(m, r.length); }, 0);
    let maxTile = 0;
    const tiles = rows.map(function(r) {
      const row = [];
      for (let x = 0; x < width; x++) {
        const c = (r[x] || 'x').toLowerCase();
        let h = -1;
        if (c >= '0' && c <= '9') h = c.charCodeAt(0) - 48;
        else if (c >= 'a' && c <= 'z') h = c.charCodeAt(0) - 87;
        if (h > maxTile) maxTile = h;
        row.push(h);
      }
      return row;
    });
    return { width: width, length: rows.length, tiles: tiles, maxTile: maxTile,
      scale: scaleFlag ? 32 : 64, wallHeight: typeof wallHeight === 'number' ? wallHeight : -1 };
  }

  function _itemName(it) {
    const fd = window.FurniData && window.FurniData.wall && window.FurniData.wall[it.kind];
    if (fd && fd.classname === 'poster') return 'Poster ' + it.state;
    return fd && fd.name ? fd.name : 'Wall item ' + it.kind;
  }

  // Posters all share one typeId and differ only in their state (the poster number), so a
  // kind of just the typeId lumped every poster together (grid/select-all/drawings picked
  // random posters). Posters get 'room:<typeId>:<number>' instead; everything else keeps
  // the plain typeId.
  function roomKind(typeId, state) {
    const fd = window.FurniData && window.FurniData.wall && window.FurniData.wall[typeId];
    return fd && fd.classname === 'poster' ? 'room:' + typeId + ':' + state : typeId;
  }
  function isInvKind(k) { return typeof k === 'string' && k.indexOf('inv:') === 0; }

  function _refresh() {
    if (_roomId != null && _plan && _itemsLoaded) {
      const items = [];
      _items.forEach(function(it) { items.push({ id: it.id, kind: roomKind(it.kind, it.state), typeId: it.kind, name: _itemName(it), location: it.location }); });
      S.room = { id: _roomId, generation: _generation, name: (window.Room && window.Room.name) || 'Room',
        plan: _plan, entry: _entry, canEdit: _rights !== false, items: items,
        byId: new Map(items.map(function(i) { return [i.id, i]; })) };
      S.status = _rights === false ? 'Room is read-only' : 'Connected';
    } else {
      S.room = null;
      S.status = 'Enter or reload a room';
    }
    S.changed.emit();
  }

  function _store(f) {
    const loc = parseLoc(f.location);
    if (!loc) return null;
    const it = { id: f.id, kind: f.typeId, location: loc, state: f.state || '', ownerId: f.ownerId || 0, ownerName: f.ownerName || '' };
    _items.set(f.id, it);
    return it;
  }

  window.onPacket('RoomReady', function(p) {
    _generation++;
    _roomId = p.parsed ? p.parsed.roomId : (window.Room && window.Room.id);
    _plan = null; _entry = { x: -1, y: -1 }; _rights = null; _itemsLoaded = false;
    _items.clear(); _previews.clear(); _injectTokens.clear();
    _refresh();
  });
  window.onPacket('FloorHeightMap', function(p) {
    if (!p.parsed) return;
    _plan = _parsePlan(p.parsed.floorPlan, p.parsed.scale, p.parsed.wallHeight);
    _refresh();
  });
  window.onPacket('RoomEntryTile', function(p) {
    const r = p.raw && window.makeReader(p.raw);
    if (!r) return;
    try { _entry = { x: r.int(), y: r.int() }; _refresh(); } catch (e) {}
  });
  window.onPacket('YouAreController', function() { _rights = true; _refresh(); });
  window.onPacket('YouAreOwner', function() { _rights = true; _refresh(); });
  window.onPacket('YouAreNotController', function() { _rights = false; _refresh(); });
  window.onPacket('Items', function(p) {
    if (!p.parsed) return;
    _items.clear();
    p.parsed.items.forEach(_store);
    _itemsLoaded = true;
    if (_roomId == null && window.Room) _roomId = window.Room.id;
    _refresh();
  });
  window.onPacket('ItemAdd', function(p) {
    if (!p.parsed) return;
    const it = _store(p.parsed);
    _refresh();
    if (it && S.room) S.itemChanged.emit(S.room.byId.get(it.id));
  });
  window.onPacket('ItemUpdate', function(p) {
    if (!p.parsed) return;
    const loc = parseLoc(p.parsed.location);
    const tok = _injectTokens.get(p.parsed.id);
    if (_injecting) { _injectTokens.delete(p.parsed.id); return; }
    if (tok && loc && sameLoc(tok.loc, loc) && Date.now() < tok.until) { _injectTokens.delete(p.parsed.id); return; }
    const it = _store(p.parsed);
    if (!it) return;
    _refresh();
    if (S.room) S.itemChanged.emit(S.room.byId.get(it.id));
  });
  window.onPacket('ItemRemove', function(p) {
    if (!p.parsed) return;
    _items.delete(p.parsed.id);
    _refresh();
  });
  // ── Wall furni in your inventory: placed instead of moved ──
  // Each inventory wall item becomes a virtual entry (id = −inventory id, so it never
  // collides with a room item; kind 'inv:<typeId>' or 'inv:<typeId>:<poster>'; no location)
  // that drawings and the grid can pick like room items. Applying places them with
  // PlaceObject "<placementId> :w=… l=… l|r" (room-clone.js's wall format).
  const INV = { changed: Emitter() };
  function _invName(typeId, st) {
    const fd = window.FurniData && window.FurniData.wall && window.FurniData.wall[typeId];
    if (fd && fd.classname === 'poster') return 'Poster ' + (st || '?');
    return fd && fd.name ? fd.name : 'Wall item ' + typeId;
  }
  function invWallEntries() {
    const out = [], items = (window.Inventory && window.Inventory.items) || {};
    Object.keys(items).forEach(function(k) {
      const it = items[k];
      if (!it || it.type === 'S') return;
      const fd = window.FurniData && window.FurniData.wall && window.FurniData.wall[it.typeId];
      const st = it.stuff && it.stuff.data && it.stuff.data.state;
      const poster = fd && fd.classname === 'poster' && st;
      out.push({ id: -it.id, invId: it.id, placementId: it.placementId, typeId: it.typeId, inv: true, location: null,
        kind: 'inv:' + it.typeId + (poster ? ':' + st : ''), name: _invName(it.typeId, poster ? st : null) });
    });
    return out;
  }
  let _invTimer = null;
  ['FurniList', 'FurniListAddOrUpdate', 'FurniListRemove'].forEach(function(n) {
    window.onPacket(n, function() { clearTimeout(_invTimer); _invTimer = setTimeout(function() { INV.changed.emit(); }, 150); });
  });
  function requestInventory() {
    const id = _outId('RequestFurniInventory');
    if (id !== null) window.sendPacket('OUT', id, '');
  }
  // ── Buying wall furni ──
  // Offers come from the catalogue cache room-clone.js fills from every CatalogPage you
  // open in-game (room-clone IndexedDB via window.__ghl_rcCatalog(): {pageId, offerId, name, ints:[typeIds]}).
  function _catalog() { try { return window.__ghl_rcCatalog ? window.__ghl_rcCatalog() : JSON.parse(localStorage.getItem('__ghk_rc_catalog') || '[]'); } catch (e) { return []; } }
  // Posters share one typeId; only an offer named after the poster number is safe to buy.
  function wallOffer(kind) {
    const m = /^inv:(\d+)(?::(.+))?$/.exec(kind || '');
    if (!m) return null;
    const typeId = +m[1], poster = m[2];
    const offers = _catalog().filter(function(o) { return Array.isArray(o.ints) && o.ints.length === 1 && o.ints[0] === typeId; });
    if (poster) return offers.find(function(o) { return new RegExp('(^|[^0-9])' + poster + '$').test(String(o.name || '')); }) || null;
    return offers[0] || null;
  }
  // Wall types the catalogue cache knows, for buying types you don't own yet.
  function catalogWallKinds() {
    const wall = (window.FurniData && window.FurniData.wall) || {}, seen = new Set(), out = [];
    _catalog().forEach(function(o) {
      if (!Array.isArray(o.ints) || o.ints.length !== 1 || !wall[o.ints[0]] || wall[o.ints[0]].classname === 'poster') return;
      const k = 'inv:' + o.ints[0];
      if (seen.has(k)) return;
      seen.add(k);
      out.push({ kind: k, name: wall[o.ints[0]].name || ('Wall item ' + o.ints[0]), count: 0 });
    });
    return out;
  }
  let _purchaseOk = 0;
  window.onPacket('PurchaseOK', function() { _purchaseOk++; });
  window.onPacket('PurchaseError', function() { _purchaseOk++; });
  function inventoryLoaded(ms) {
    return new Promise(function(resolve) {
      let done = false;
      const t = setTimeout(function() { if (!done) { done = true; resolve(false); } }, ms || 8000);
      window.onPacket('FurniList', function(p) {
        if (done || !p.parsed || p.parsed.pageIndex < p.parsed.totalPages - 1) return;
        done = true; clearTimeout(t); setTimeout(function() { resolve(true); }, 100);
      });
      requestInventory();
    });
  }
  // need: Map kind → count missing. Batches of 100 with room-clone.js's packet encoding.
  async function buyWall(need, onStatus, stopped) {
    const pid = _outId('PurchaseFromCatalog');
    if (pid === null) throw new Error('PurchaseFromCatalog not found in PKT.');
    const unknown = [], jobs = [];
    need.forEach(function(n, kind) {
      const o = wallOffer(kind);
      if (!o) { unknown.push(kind.replace(/^inv:/, 'type ') + ' ×' + n); return; }
      for (let left = n; left > 0; left -= 100) jobs.push({ o: o, amount: Math.min(100, left) });
    });
    if (unknown.length) throw new Error('No catalogue offer known for ' + unknown.join(', ') + ' — open that catalogue page in-game once, then try again.');
    for (let i = 0; i < jobs.length && !stopped(); i++) {
      const j = jobs[i], before = _purchaseOk;
      onStatus('Buying ' + j.amount + '× ' + (j.o.name || j.o.offerId) + ' (' + (i + 1) + '/' + jobs.length + ')', i, jobs.length);
      window.sendPacket('OUT', pid, '{i:' + j.o.pageId + '}{i:' + j.o.offerId + '}{i:0}{u:' + j.amount + '}');
      const until = Date.now() + 3000;
      while (_purchaseOk === before && Date.now() < until && !stopped()) await sleep(50);
      await sleep(BUILD_GAP_MS);
    }
    await inventoryLoaded(8000);
  }

  // Placement watchdog in room-clone.js's shape: one PlaceObject per build cooldown (350 ms), 2.5 s grace,
  // then resend whatever no ItemAdd confirmed every 1.5 s until 3 rounds bring nothing.
  const PL = { pending: null, done: null };
  window.onPacket('ItemAdd', function(p) {
    if (!PL.pending || !p.parsed) return;
    const loc = parseLoc(p.parsed.location);
    let hit = null;
    PL.pending.forEach(function(e, k) { if (hit === null && e.entry.typeId === p.parsed.typeId && sameLoc(e.loc, loc)) hit = k; });
    if (hit === null) PL.pending.forEach(function(e, k) { if (hit === null && e.entry.typeId === p.parsed.typeId) hit = k; });
    if (hit === null) return;
    const e = PL.pending.get(hit);
    PL.pending.delete(hit);
    e.roomId = p.parsed.id;
    e.landed = loc;
    PL.done.push(e);
  });
  async function placeWallItems(list, onStatus, stopped) {
    const pid = _outId('PlaceObject');
    if (pid === null) throw new Error('PlaceObject not found in PKT.');
    PL.pending = new Map(); PL.done = [];
    try {
      for (let i = 0; i < list.length; i++) {
        if (stopped()) break;
        const m = list[i], str = m.before.placementId + ' ' + fmtLoc(m.after);
        const e = { entry: m.before, loc: m.after, send: function() { window.sendPacket('OUT', pid, '{s:"' + str + '"}'); } };
        PL.pending.set(m.before.invId, e);
        e.send();
        onStatus('Placing ' + (i + 1) + ' / ' + list.length + ' (' + PL.done.length + ' confirmed)', i + 1, list.length);
        await sleep(BUILD_GAP_MS);
      }
      // Done waiting once everything is confirmed or 500 ms pass without a new ItemAdd.
      const settle = async function(maxMs) {
        const end = Date.now() + maxMs;
        let last = PL.pending.size, quiet = Date.now();
        while (PL.pending.size && Date.now() < end && !stopped()) {
          await sleep(50);
          if (PL.pending.size !== last) { last = PL.pending.size; quiet = Date.now(); }
          else if (Date.now() - quiet > 500) break;
        }
      };
      await settle(2500);
      for (let stagnant = 0, round = 1; PL.pending.size && !stopped() && stagnant < 3; round++) {
        const before = PL.pending.size;
        onStatus('Retrying ' + before + ' unconfirmed placement(s), round ' + round, list.length - before, list.length);
        for (const e of Array.from(PL.pending.values())) { e.send(); await sleep(BUILD_GAP_MS); }
        await settle(1500);
        stagnant = PL.pending.size === before ? stagnant + 1 : 0;
      }
      return { done: PL.done.slice(), failed: Array.from(PL.pending.values()) };
    } finally { PL.pending = null; PL.done = null; }
  }

  // FurniData arrives async from parsers.js — names only, so refresh once it lands.
  (function waitFurniData() {
    if (window.FurniData && window.FurniData.ready) { if (S.room) _refresh(); return; }
    setTimeout(waitFurniData, 1000);
  })();
  // Extension can be injected mid-room: bootstrap from parsers.js' own room state.
  (function bootstrap() {
    const R = window.Room;
    if (!R || R.id == null || !R.floorPlan) return;
    _roomId = R.id;
    _plan = _parsePlan(R.floorPlan, R.floorPlanScale, R.wallHeight);
    Object.keys(R.wallItems || {}).forEach(function(k) { _store(R.wallItems[k]); });
    _itemsLoaded = true;
  })();

  // Grid "Pick start": the next native wall-item drag is blocked and its target taken as
  // the grid's start instead (WallSession's MoveWallItem intercept).
  window._outgoingManipulators.push(function(raw, logicalId) {
    if (!S.pickStart || logicalId !== _outId('MoveWallItem')) return;
    try {
      const r = window.makeReader(raw.slice(6));
      const id = r.int(); const loc = parseLoc(r.str());
      if (!loc) return;
      S.pickStart = false;
      const item = _items.get(id);
      if (item) _display(id, item.location);
      setTimeout(function() { S.startPicked.emit(loc); }, 0);
      return { block: true };
    } catch (e) { return; }
  });

  // Worker-mode sockets bypass _outgoingManipulators: the drag can't be blocked there,
  // but its target still becomes the start.
  window.onPacket('MoveWallItem', function(pkt) {
    if (!S.pickStart || pkt.direction !== 'OUT' || !pkt.raw) return;
    try {
      const r = window.makeReader(pkt.raw);
      r.int();
      const loc = parseLoc(r.str());
      if (!loc) return;
      S.pickStart = false;
      S.startPicked.emit(loc);
    } catch (e) {}
  });

  function _display(id, location) {
    if (!location) return;
    const src = _items.get(id);
    if (!src) return;
    const hdr = _inId('ItemUpdate');
    if (hdr === null) throw new Error('The client wall-item update is not available yet. Reload the room.');
    _injectTokens.set(id, { loc: location, until: Date.now() + 3000 });
    _injecting = true;
    try {
      window.sendPacket('IN', hdr, '{s:"' + src.id + '"}{i:' + src.kind + '}{s:"' + fmtLoc(location) + '"}{s:"' +
        String(src.state).replace(/"/g, '\\"') + '"}{i:-1}{i:0}{i:' + src.ownerId + '}{s:"' + String(src.ownerName).replace(/"/g, '\\"') + '"}');
    } finally { _injecting = false; }
  }

  S.preview = function(moves) {
    const current = S.room;
    if (!current || !current.canEdit) return;
    if (moves.length > PREVIEW_LIMIT) { S.restorePreview(); return; }
    if (_previewGeneration !== current.generation) { _previews.clear(); _previewGeneration = current.generation; }
    const ids = new Set(moves.map(function(m) { return m.before.id; }));
    Array.from(_previews.keys()).forEach(function(id) {
      if (ids.has(id)) return;
      const it = current.byId.get(id);
      _display(id, it && it.location);
      _previews.delete(id);
    });
    moves.forEach(function(m) {
      if (!current.byId.has(m.before.id)) return;
      const shown = _previews.get(m.before.id);
      if (shown && sameLoc(shown, m.after)) return;
      _display(m.before.id, m.after);
      _previews.set(m.before.id, m.after);
    });
  };
  S.restorePreview = function() {
    const current = S.room;
    if (current && current.generation === _previewGeneration)
      _previews.forEach(function(_, id) { const it = current.byId.get(id); _display(id, it && it.location); });
    _previews.clear();
  };

  // Fire-and-forget move for the pipelined queue (confirmation comes via S.changed).
  S.sendMove = function(item, target) {
    const mid = _outId('MoveWallItem');
    if (mid === null) throw new Error('MoveWallItem not found in PKT.');
    _injectTokens.delete(item.id);
    _previews.delete(item.id);
    window.sendPacket('OUT', mid, '{i:' + item.id + '}{s:"' + fmtLoc(target) + '"}');
  };
  S.move = function(item, target, generation, token) {
    if (sameLoc(item.location, target)) return Promise.resolve(true);
    return new Promise(function(resolve, reject) {
      let done = false;
      function finish(v, err) {
        if (done) return;
        done = true; off(); clearTimeout(timer);
        if (err) reject(err); else resolve(v);
      }
      function check() {
        const cur = S.room;
        if (!cur || cur.generation !== generation) return finish(null, new Cancelled());
        const found = cur.byId.get(item.id);
        if (!found) finish(false);
        else if (sameLoc(found.location, target)) finish(true);
      }
      const off = S.changed.on(check);
      const timer = setTimeout(function() { finish(false); }, 2000);
      token.onCancel(function() { finish(null, new Cancelled()); });
      const mid = _outId('MoveWallItem');
      if (mid === null) return finish(null, new Error('MoveWallItem not found in PKT.'));
      _injectTokens.delete(item.id);
      _previews.delete(item.id);
      window.sendPacket('OUT', mid, '{i:' + item.id + '}{s:"' + fmtLoc(target) + '"}');
      check();
    });
  };

  // ════════════════════════════════════════════════════════════════════════════
  // MoveQueue (core/MoveQueue.cs) — 4 in flight, 66 ms apart, confirm or retry ×4.
  // ════════════════════════════════════════════════════════════════════════════
  const Q = {
    undoStack: [], redoStack: [], current: null, batch: null, pauseWaiter: null,
    targets: new Map(), liveEdit: false, generation: -1, lastSend: 0, gate: Promise.resolve(),
    progress: Emitter(), started: Emitter(), itemConfirmed: Emitter(),
  };
  Q.busy = function() { return Q.current !== null; };
  Q.canRevise = function() { return Q.current !== null && Q.liveEdit; };
  Q.paused = function() { return Q.pauseWaiter !== null; };
  Q.canUndo = function() { return Q.current === null && Q.undoStack.length > 0; };
  Q.canRedo = function() { return Q.current === null && Q.redoStack.length > 0; };

  function _qRoomChanged() {
    const next = S.room ? S.room.generation : -1;
    if (next === Q.generation) return;
    Q.generation = next;
    if (Q.current) Q.current.cancel();
    Q.undoStack.length = 0; Q.redoStack.length = 0;
  }
  S.changed.on(_qRoomChanged);

  Q.cancel = function() { if (Q.current) Q.current.cancel(); };
  Q.pause = function() {
    if (!Q.current || !Q.liveEdit) return false;
    if (!Q.pauseWaiter) { let res; const pr = new Promise(function(r) { res = r; }); Q.pauseWaiter = { promise: pr, resolve: res }; }
    if (Q.batch) Q.batch.cancel();
    return true;
  };
  Q.resume = function(changes) {
    const waiter = Q.pauseWaiter;
    if (!waiter) return;
    if (changes) changes.forEach(function(m) {
      const prev = Q.targets.get(m.before.id);
      Q.targets.set(m.before.id, prev ? { before: prev.before, after: m.after } : m);
    });
    Q.pauseWaiter = null;
    waiter.resolve();
  };
  Q.apply = async function(moves) {
    if (Q.busy()) return;
    const finished = await _qRun(moves, true);
    if (!finished.length) return;
    Q.undoStack.push(finished);
    if (Q.undoStack.length > 30) Q.undoStack.splice(0, Q.undoStack.length - 30);
    Q.redoStack.length = 0;
  };
  Q.undo = async function() {
    if (!Q.canUndo()) return;
    const original = Q.undoStack[Q.undoStack.length - 1];
    const inverse = original.map(function(m) { return { before: Object.assign({}, m.before, { location: m.after }), after: m.before.location }; });
    const restored = await _qRun(inverse);
    if (!restored.length || !Q.undoStack.length || Q.undoStack[Q.undoStack.length - 1] !== original) return;
    Q.undoStack.pop();
    const ids = new Set(restored.map(function(x) { return x.before.id; }));
    Q.redoStack.push(original.filter(function(m) { return ids.has(m.before.id); }));
    const remaining = original.filter(function(m) { return !ids.has(m.before.id); });
    if (remaining.length) Q.undoStack.push(remaining);
  };
  Q.redo = async function() {
    if (!Q.canRedo()) return;
    const original = Q.redoStack[Q.redoStack.length - 1];
    const restored = await _qRun(original);
    if (!restored.length || !Q.redoStack.length || Q.redoStack[Q.redoStack.length - 1] !== original) return;
    Q.redoStack.pop();
    Q.undoStack.push(restored);
    const ids = new Set(restored.map(function(x) { return x.before.id; }));
    const remaining = original.filter(function(m) { return !ids.has(m.before.id); });
    if (remaining.length) Q.redoStack.push(remaining);
  };

  async function _forEachParallel(list, degree, token, fn) {
    let index = 0, error = null;
    async function worker() {
      while (error === null && !token.cancelled && index < list.length) {
        const item = list[index++];
        try { await fn(item); } catch (e) { if (error === null) error = e; }
      }
    }
    const workers = [];
    for (let i = 0; i < Math.min(degree, list.length); i++) workers.push(worker());
    await Promise.all(workers);
    if (error) throw error;
    if (token.cancelled) throw new Cancelled();
  }

  async function _qRun(moves, editable) {
    const room = S.room;
    if (!room) throw new Error('Enter a room first.');
    if (!room.canEdit) throw new Error('You need building rights in this room.');
    if (Q.current) return [];
    _qRoomChanged();
    const cancellation = makeToken();
    Q.current = cancellation;
    Q.liveEdit = !!editable;
    Q.targets = new Map();
    moves.forEach(function(m) { if (!sameLoc(m.before.location, m.after) && !Q.targets.has(m.before.id)) Q.targets.set(m.before.id, m); });
    const accepted = new Map(), expected = new Map();
    let pending = [], completed = 0, failed = 0, failure = null, finalStatus = null;
    try {
      while (true) {
        if (Q.pauseWaiter) await untilCancelled(Q.pauseWaiter.promise, cancellation);
        throwIfCancelled(cancellation);
        const cycle = makeToken(cancellation);
        if (Q.pauseWaiter) continue;
        Q.batch = cycle;
        pending = Array.from(Q.targets.values());
        pending.forEach(function(m) { if (!expected.has(m.before.id)) expected.set(m.before.id, m.before.location); });
        completed = failed = 0; failure = null;
        Q.started.emit(pending);
        Q.progress.emit('', 0, pending.length);
        try {
          // room-clone.js's way: fire every move back to back (66 ms apart) without waiting
          // for each confirmation, collect ItemUpdates as they come, then resend whatever is
          // still off every 1.2 s until three rounds in a row confirm nothing new. The old
          // send-and-wait loop (4 in flight, up to 2 s per item) was what made it slow.
          const open = new Map(pending.map(function(m) { return [m.before.id, m]; }));
          const confirm = function() {
            const now = S.room;
            if (!now || now.generation !== room.generation) return;
            open.forEach(function(move, id) {
              const found = now.byId.get(id);
              if (!found) { open.delete(id); failed++; completed++; return; }
              if (!sameLoc(found.location, move.after)) return;
              open.delete(id);
              accepted.set(id, move);
              expected.set(id, move.after);
              Q.itemConfirmed.emit(move);
              completed++;
            });
            Q.progress.emit('', completed, pending.length);
          };
          const off = S.changed.on(confirm);
          try {
            confirm();
            const sendOpen = async function() {
              for (const move of Array.from(open.values())) {
                throwIfCancelled(cycle);
                const now = S.room;
                if (!now || now.generation !== room.generation) throw new Cancelled();
                if (!open.has(move.before.id)) continue;
                const found = now.byId.get(move.before.id);
                if (!found || found.kind !== move.before.kind) continue;
                S.sendMove(found, move.after);
                await sleepTok(66, cycle);
              }
            };
            // Wait until everything is confirmed or nothing new has come in for 400 ms
            // (capped), instead of a fixed grace period.
            const settle = async function(maxMs) {
              const end = performance.now() + maxMs;
              let last = open.size, quietSince = performance.now();
              while (open.size && performance.now() < end) {
                await sleepTok(50, cycle);
                if (open.size !== last) { last = open.size; quietSince = performance.now(); }
                else if (performance.now() - quietSince > 400) break;
              }
            };
            await sendOpen();
            await settle(1500);
            for (let stagnant = 0; open.size && stagnant < 3;) {
              const before = open.size;
              await sendOpen();
              await settle(1200);
              stagnant = open.size === before ? stagnant + 1 : 0;
            }
            if (open.size) { failed += open.size; completed += open.size; failure = failure || 'the server never confirmed them'; }
            Q.progress.emit('', completed, pending.length);
          } finally { off(); }
        } catch (e) {
          if (!(e instanceof Cancelled && !cancellation.cancelled && cycle.cancelled)) throw e;
        } finally {
          if (Q.batch === cycle) Q.batch = null;
        }
        if (Q.pauseWaiter || cycle.cancelled) continue;
        Q.liveEdit = false;
        break;
      }
      finalStatus = failed === 0 ? '' : failed + ' moves were not confirmed' + (failure === null ? '' : ': ' + failure);
    } catch (e) {
      if (!(e instanceof Cancelled)) throw e;
      const now = S.room;
      if (now && now.generation === room.generation) {
        pending.forEach(function(m) { if (now.items.some(function(x) { return x.id === m.before.id && sameLoc(x.location, m.after); })) accepted.set(m.before.id, m); });
      } else accepted.clear();
      finalStatus = '';
    } finally {
      Q.current = null; Q.batch = null; Q.pauseWaiter = null; Q.liveEdit = false; Q.targets.clear();
      if (!S.room || S.room.generation !== room.generation) accepted.clear();
      Q.progress.emit(finalStatus || '', completed, pending.length);
    }
    return Array.from(accepted.values()).filter(function(m) { return !sameLoc(m.before.location, m.after); });
  }

  async function _qSend(move, roomGeneration, token, dispatch) {
    let release;
    const prev = Q.gate;
    Q.gate = new Promise(function(r) { release = r; });
    let confirmation;
    try {
      await prev;
      throwIfCancelled(dispatch);
      if (Q.lastSend) {
        const remaining = 66 - (performance.now() - Q.lastSend);
        if (remaining > 0) await sleepTok(remaining, dispatch);
      }
      const room = S.room;
      if (!room || room.generation !== roomGeneration) throw new Cancelled();
      const item = room.byId.get(move.before.id);
      if (item && sameLoc(item.location, move.after)) return true;
      if (!item || item.kind !== move.before.kind || !sameLoc(item.location, move.before.location)) return false;
      throwIfCancelled(dispatch);
      confirmation = S.move(move.before, move.after, roomGeneration, token);
      Q.lastSend = performance.now();
    } finally { release(); }
    return await confirmation;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // WallGrid (core/WallGrid.cs)
  // ════════════════════════════════════════════════════════════════════════════
  function WallGrid() {
    return { columns: 5, rows: 5, spacingX: 8, spacingY: 8, slope: 0, layer: 0, start: null, cells: [], customCells: false };
  }
  function gridAssign(g, ids, room) {
    if (g.columns < 1 || g.columns > 20000) throw new Error('Choose a valid column count first.');
    const unique = Array.from(new Set(ids));
    if (unique.length > 20000) throw new Error('A grid supports up to 20,000 items.');
    g.cells = unique.map(function(id, i) { return { id: id, column: i % g.columns, row: Math.floor(i / g.columns), saved: null }; });
    g.rows = Math.max(1, Math.floor((g.cells.length + g.columns - 1) / g.columns));
    g.customCells = false;
    if (!g.start) { const set = new Set(unique); const f = room.items.find(function(x) { return set.has(x.id); }); g.start = f ? f.location : null; }
  }
  function gridValidate(g) {
    if (g.columns < 1 || g.columns > 20000 || g.rows < 1 || g.rows > 20000 || g.columns * g.rows > 20000)
      throw new Error('Choose grid dimensions between 1 and 20,000 total cells.');
    if (g.spacingX < 1 || g.spacingX > 9999 || g.spacingY < 1 || g.spacingY > 9999 || Math.abs(g.slope) > 9999 || Math.abs(g.layer) > 9999)
      throw new Error('Grid spacing or layer is outside its supported range.');
  }
  function gridMoves(g, room) {
    gridValidate(g);
    if (!g.start || !g.cells.length) return [];
    const inv = new Map(invWallEntries().map(function(e) { return [e.id, e]; }));
    const lookup = function(id) { return id < 0 ? inv.get(id) : room.byId.get(id); };
    const missing = g.cells.filter(function(c) { return !lookup(c.id); }).length;
    if (missing > 0) throw new Error(missing + ' grid items are missing from this room / your inventory.');
    const unit = 64 / room.plan.scale;
    const origin = project(room, g.start);
    const result = [];
    g.cells.forEach(function(cell, i) {
      const column = g.customCells ? cell.column : i % g.columns;
      const row = g.customCells ? cell.row : Math.floor(i / g.columns);
      if (column >= g.columns || row >= g.rows) return;
      const target = add(origin, P(column * g.spacingX * unit, (row * g.spacingY + column * g.slope) * unit));
      result.push({ before: lookup(cell.id), after: locate(room, target, g.start, clamp(g.layer - column, 0, room.plan.length)) });
    });
    return result;
  }
  function gridShift(g, room, x, y) {
    if (!g.start) return;
    const unit = 64 / room.plan.scale;
    g.start = locate(room, add(project(room, g.start), P(x * unit, y * unit)), g.start, 0);
  }
  function gridTurn(g) { if (g.start) g.start = Object.assign({}, g.start, { o: g.start.o === 'r' ? 'l' : 'r' }); }
  function gridInfer(g, room) {
    const ordered = g.cells.slice().sort(function(a, b) { return a.row - b.row || a.column - b.column; });
    const first = ordered.find(function(c) { return room.byId.has(c.id); });
    if (!first) return;
    g.start = room.byId.get(first.id).location;
    const origin = project(room, g.start);
    const unit = 64 / room.plan.scale;
    const right = g.cells.filter(function(c) { return c.row === first.row && c.column > first.column && room.byId.has(c.id); })
      .sort(function(a, b) { return a.column - b.column; })[0];
    if (right) {
      const delta = sub(project(room, room.byId.get(right.id).location), origin);
      const distance = right.column - first.column;
      g.spacingX = clamp(roundEven(delta.x / distance / unit), 1, 9999);
      g.slope = clamp(roundEven(delta.y / distance / unit), -9999, 9999);
    }
    const down = g.cells.filter(function(c) { return c.column === first.column && c.row > first.row && room.byId.has(c.id); })
      .sort(function(a, b) { return a.row - b.row; })[0];
    if (down) g.spacingY = clamp(roundEven((project(room, room.byId.get(down.id).location).y - origin.y) / (down.row - first.row) / unit), 1, 9999);
  }
  function gridGroups(room) {
    const map = new Map();
    room.items.forEach(function(x) { const s = String(x.id); const k = s.length > 5 ? s.slice(0, 5) : s; if (!map.has(k)) map.set(k, []); map.get(k).push(x); });
    const out = [];
    map.forEach(function(list, k) {
      if (list.length < 3) return;
      out.push({ name: k + '… (' + list.length + ')', ids: list.map(function(x) { return x.id; }).sort(function(a, b) { return a - b; }) });
    });
    return out;
  }
  function parseIds(text) {
    if (text.length > 1000000) throw new Error('The ID list is too large.');
    const out = [];
    text.split(/[\r\n,; \t]+/).filter(Boolean).forEach(function(x) {
      if (!/^-?\d+$/.test(x) || +x === 0) throw new Error('Invalid furniture ID: ' + x);
      if (out.indexOf(+x) < 0) out.push(+x);
    });
    return out;
  }
  function gridLoad(text, room) {
    if (text.length > 4000000) throw new Error('The grid file is too large.');
    const g = WallGrid(); g.customCells = true;
    const values = {};
    text.split(/[\r\n]+/).filter(Boolean).forEach(function(line) {
      if (line.trimStart().startsWith('#')) {
        line.split(/[ \t]+/).filter(Boolean).forEach(function(part) {
          const pair = part.split('=');
          if (pair.length === 2 && /^-?\d+$/.test(pair[1])) values[pair[0]] = parseInt(pair[1], 10);
        });
        return;
      }
      const f = line.split('\t');
      if (f.length < 3 || !/^-?\d+$/.test(f[0]) || +f[0] === 0 || !/^\d+$/.test(f[1]) || !/^\d+$/.test(f[2]))
        throw new Error('Each grid row needs an ID, column and row separated by tabs.');
      const saved = f.length >= 4 && f[3].trim() ? parseLoc(f[3]) : null;
      g.cells.push({ id: +f[0], column: +f[1], row: +f[2], saved: saved });
    });
    if (!g.cells.length || g.cells.length > 20000) throw new Error('The grid needs between 1 and 20,000 items.');
    if (new Set(g.cells.map(function(c) { return c.id; })).size !== g.cells.length) throw new Error('The grid contains duplicate furniture IDs.');
    const v = function(k, d) { return values[k] !== undefined ? values[k] : d; };
    g.columns = v('cols', Math.max.apply(null, g.cells.map(function(c) { return c.column; })) + 1);
    g.rows = v('rows', Math.max.apply(null, g.cells.map(function(c) { return c.row; })) + 1);
    const ratio = room.plan.scale / Math.max(1, v('scale', room.plan.scale));
    g.spacingX = Math.max(1, roundEven(v('spacingx', 8) * ratio));
    g.spacingY = Math.max(1, roundEven(v('spacingy', 8) * ratio));
    g.slope = roundEven(v('offset', 0) * ratio);
    g.layer = v('layer', 0);
    const first = g.cells.slice().sort(function(a, b) { return a.row - b.row || a.column - b.column; })[0];
    const live = room.byId.get(first.id);
    g.start = live ? live.location : first.saved;
    if (values.spacingx === undefined || values.spacingy === undefined) gridInfer(g, room);
    gridValidate(g);
    return g;
  }
  function gridSave(g, room) {
    const target = new Map(gridMoves(g, room).map(function(m) { return [m.before.id, m.after]; }));
    const lines = ['# wga cols=' + g.columns + ' rows=' + g.rows + ' spacingx=' + g.spacingX + ' spacingy=' + g.spacingY +
      ' offset=' + g.slope + ' layer=' + g.layer + ' scale=' + room.plan.scale];
    g.cells.forEach(function(cell, i) {
      const column = g.customCells ? cell.column : i % g.columns;
      const row = g.customCells ? cell.row : Math.floor(i / g.columns);
      const cur = room.byId.get(cell.id);
      const loc = target.get(cell.id) || cell.saved || (cur && cur.location);
      lines.push(cell.id + '\t' + column + '\t' + row + '\t' + (loc ? fmtLoc(loc) : ''));
    });
    return lines.join('\n') + '\n';
  }

  // ════════════════════════════════════════════════════════════════════════════
  // PatternBuilder (core/PatternBuilder.cs)
  // ════════════════════════════════════════════════════════════════════════════
  function textMetrics(value, family) {
    const c = document.createElement('canvas').getContext('2d');
    c.font = '100px "' + family + '"';
    const lines = String(value).split('\n');
    let width = 0;
    lines.forEach(function(l) { width = Math.max(width, c.measureText(l).width); });
    return { width: width, height: lines.length * 120, lines: lines };
  }

  // A family the system doesn't have silently falls back to the browser default, which made
  // text "work, but oddly". Detected by measuring against two different generic fallbacks:
  // if both widths equal the bare fallbacks, the family itself was never used.
  const _fontCheck = new Map();
  function fontAvailable(family) {
    if (_fontCheck.has(family)) return _fontCheck.get(family);
    const c = document.createElement('canvas').getContext('2d'), probe = 'mmmmmmmmmmlli1WQ@#';
    let ok = false;
    const bases = ['monospace', 'serif', 'sans-serif'], widths = [];
    bases.forEach(function(base, i) {
      c.font = '72px ' + base;
      widths[i] = c.measureText(probe).width;
      c.font = '72px "' + family + '", ' + base;
      if (c.measureText(probe).width !== widths[i]) ok = true;
    });
    // Generic families that all render alike make the test meaningless: don't block then.
    if (widths[0] === widths[1] && widths[1] === widths[2]) ok = true;
    _fontCheck.set(family, ok);
    return ok;
  }

  // Outline of the rendered glyphs (stand-in for SkiaSharp glyph paths): rasterise at up to
  // 200 px, then marching squares on the anti-aliased alpha at the 50% level, interpolated
  // along each cell edge — smooth outlines straight from the coverage, no pixel staircase to
  // smooth away and no ambiguous pixel-corner joins (the old edge tracer crossed contours
  // there and closed dead ends with straight lines through letters). Coordinates come out
  // in the 100 px units the C# text_layout uses; then resampled every ~2 units like flatten().
  function patternText(value, family) {
    if (!value || !value.trim()) throw new Error('Enter some text.');
    if (!fontAvailable(family)) throw new Error('Font "' + family + '" is not installed on this PC — pick another one.');
    const m = textMetrics(value, family);
    let size = 200;
    const area = (m.width * 2 + 200) * (m.height * 2 + 200);
    if (area > 8000000) size = Math.max(16, Math.floor(200 * Math.sqrt(8000000 / area)));
    const k = size / 100;
    const probe = document.createElement('canvas').getContext('2d');
    probe.font = size + 'px "' + family + '"';
    // Room for overhangs (italics, script fonts, tall accents) instead of a fixed 10 px.
    let left = 0, right = 0;
    m.lines.forEach(function(l) {
      const mm = probe.measureText(l);
      left = Math.max(left, mm.actualBoundingBoxLeft || 0);
      right = Math.max(right, mm.actualBoundingBoxRight || mm.width);
    });
    const pad = Math.ceil(size * 0.6) + 2, ox = pad + Math.ceil(left);
    const cw = ox + Math.ceil(Math.max(right, m.width * k)) + pad, ch = Math.ceil(m.height * k) + pad * 2;
    const cv = document.createElement('canvas');
    cv.width = cw; cv.height = ch;
    const ctx = cv.getContext('2d');
    ctx.font = size + 'px "' + family + '"';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    const fm = ctx.measureText('Hg');
    const ascent = fm.fontBoundingBoxAscent || size * 0.8, descent = fm.fontBoundingBoxDescent || size * 0.2;
    const lineH = 120 * k;
    m.lines.forEach(function(line, i) { ctx.fillText(line, ox, pad + i * lineH + (lineH - ascent - descent) / 2 + ascent); });
    const data = ctx.getImageData(0, 0, cw, ch).data;
    const a = function(x, y) { return data[(y * cw + x) * 4 + 3]; };
    const T = 127.5;
    // Edge points: 'h'+x+','+y on the edge (x,y)-(x+1,y), 'v'+x+','+y on (x,y)-(x,y+1).
    const pos = new Map(), segs = [], byPoint = new Map();
    function point(id, x0, y0, x1, y1) {
      if (!pos.has(id)) {
        const v0 = a(x0, y0), v1 = a(x1, y1), t = v1 === v0 ? 0.5 : (T - v0) / (v1 - v0);
        pos.set(id, P(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t));
      }
      return id;
    }
    function seg(p, q) {
      const i = segs.length;
      segs.push([p, q]);
      [p, q].forEach(function(id) { let l = byPoint.get(id); if (!l) { l = []; byPoint.set(id, l); } l.push(i); });
    }
    for (let y = 0; y < ch - 1; y++) for (let x = 0; x < cw - 1; x++) {
      const tl = a(x, y) > T, tr = a(x + 1, y) > T, br = a(x + 1, y + 1) > T, bl = a(x, y + 1) > T;
      const idx = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      const top = function() { return point('h' + x + ',' + y, x, y, x + 1, y); };
      const bot = function() { return point('h' + x + ',' + (y + 1), x, y + 1, x + 1, y + 1); };
      const lft = function() { return point('v' + x + ',' + y, x, y, x, y + 1); };
      const rgt = function() { return point('v' + (x + 1) + ',' + y, x + 1, y, x + 1, y + 1); };
      switch (idx) {
        case 1: case 14: seg(lft(), bot()); break;
        case 2: case 13: seg(bot(), rgt()); break;
        case 3: case 12: seg(lft(), rgt()); break;
        case 4: case 11: seg(top(), rgt()); break;
        case 6: case 9: seg(top(), bot()); break;
        case 7: case 8: seg(lft(), top()); break;
        case 5: case 10: {
          // Saddle: the cell centre decides whether the two filled corners connect.
          const centre = (a(x, y) + a(x + 1, y) + a(x + 1, y + 1) + a(x, y + 1)) / 4 > T;
          if ((idx === 5) === centre) { seg(lft(), top()); seg(bot(), rgt()); }
          else { seg(lft(), bot()); seg(top(), rgt()); }
          break;
        }
      }
    }
    // Every edge point joins exactly two segments (the padding keeps ink off the border),
    // so walking segment to segment always closes the loop.
    const used = new Uint8Array(segs.length), contours = [];
    for (let s = 0; s < segs.length; s++) {
      if (used[s]) continue;
      used[s] = 1;
      const first = segs[s][0], loop = [pos.get(first)];
      let cur = segs[s][1];
      while (cur !== first) {
        loop.push(pos.get(cur));
        const next = (byPoint.get(cur) || []).find(function(i) { return !used[i]; });
        if (next === undefined) break;
        used[next] = 1;
        cur = segs[next][0] === cur ? segs[next][1] : segs[next][0];
      }
      if (loop.length < 3) continue;
      loop.push(loop[0]);
      contours.push(loop.map(function(q) { return P((q.x - ox) / k, (q.y - pad) / k); }));
    }
    return flatten(contours);
  }

  // Resample each polyline at ~2 units (count clamp 2..12000, ≤1000 contours / 200k pts).
  function flatten(polys) {
    const out = [];
    let total = 0;
    polys.forEach(function(poly) {
      const d = [0];
      for (let i = 1; i < poly.length; i++) d.push(d[i - 1] + len(sub(poly[i], poly[i - 1])));
      const length = d[d.length - 1];
      if (!isFinite(length) || length <= 0) return;
      const count = clamp(Math.ceil(length / 2), 2, 12000);
      const pts = [];
      let seg = 1;
      for (let i = 0; i <= count; i++) {
        const dist = length * i / count;
        while (seg < d.length - 1 && d[seg] < dist) seg++;
        const s0 = d[seg - 1], sl = d[seg] - s0;
        const t = sl > 0 ? clamp((dist - s0) / sl, 0, 1) : 0;
        pts.push(add(poly[seg - 1], mul(sub(poly[seg], poly[seg - 1]), t)));
      }
      out.push(pts);
      total += pts.length;
      if (out.length > 1000 || total > 200000) throw new Error('The drawing has too many paths.');
    });
    if (!out.length) throw new Error('No visible paths were found.');
    return out;
  }

  let _svgHost = null;
  function patternSvg(value) {
    if (value.length > 4000000) throw new Error('The SVG is too large.');
    const NS = 'http://www.w3.org/2000/svg';
    if (!_svgHost) {
      _svgHost = document.createElement('div');
      _svgHost.style.cssText = 'position:fixed;left:-100000px;top:0;width:10px;height:10px;overflow:hidden;visibility:hidden;pointer-events:none';
      document.body.appendChild(_svgHost);
    }
    _svgHost.innerHTML = '';
    let root;
    if (!value.trimStart().startsWith('<')) {
      root = document.createElementNS(NS, 'svg');
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', value);
      root.appendChild(path);
    } else {
      if (/<!DOCTYPE|<!ENTITY/i.test(value)) throw new Error('The SVG contains a DTD, which is not allowed.');
      const doc = new DOMParser().parseFromString(value, 'image/svg+xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid SVG.');
      if (!doc.documentElement || doc.documentElement.localName !== 'svg') throw new Error('Empty SVG.');
      root = document.importNode(doc.documentElement, true);
      root.querySelectorAll('script,foreignObject').forEach(function(n) { n.remove(); });
    }
    // Strip the viewport so getCTM() is only the element/group transforms, like the C#
    // matrix chain (which never applies viewBox either).
    root.removeAttribute('viewBox'); root.removeAttribute('width'); root.removeAttribute('height');
    root.setAttribute('width', '10'); root.setAttribute('height', '10');
    root.style.overflow = 'visible';
    _svgHost.appendChild(root);
    const polys = [];
    try {
      const shapes = root.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon');
      for (const el of shapes) {
        if (el.closest('defs,clipPath,mask,metadata')) continue;
        let hidden = false;
        for (let n = el; n && n !== root.parentNode; n = n.parentNode) if (n.getAttribute && n.getAttribute('display') === 'none') hidden = true;
        if (hidden || typeof el.getTotalLength !== 'function') continue;
        let total;
        try { total = el.getTotalLength(); } catch (e) { continue; }
        if (!isFinite(total) || total <= 0) continue;
        const m = el.getCTM() || root.createSVGMatrix();
        const n = clamp(Math.ceil(total / 2), 2, 12000);
        let cur = [], prev = null;
        for (let i = 0; i <= n; i++) {
          const pt = el.getPointAtLength(total * i / n);
          const q = P(m.a * pt.x + m.c * pt.y + m.e, m.b * pt.x + m.d * pt.y + m.f);
          // A moveto inside one path shows up as a jump between samples — split there.
          if (prev && len(sub(q, prev)) > Math.max(6, total / n * 3)) { if (cur.length > 1) polys.push(cur); cur = []; }
          cur.push(q);
          prev = q;
        }
        if (cur.length > 1) polys.push(cur);
      }
    } finally { _svgHost.innerHTML = ''; }
    return flatten(polys);
  }

  function patternShape(shape) {
    const range = function(n, f) { const a = []; for (let i = 0; i < n; i++) a.push(f(i)); return a; };
    switch (shape) {
      case 'Rectangle': return [[P(0, 0), P(200, 0), P(200, 140), P(0, 140), P(0, 0)]];
      case 'Triangle': return [[P(100, 0), P(200, 170), P(0, 170), P(100, 0)]];
      case 'Line': return [[P(0, 0), P(200, 0)]];
      case 'Star': return [range(11, function(i) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 === 0 ? 100 : 45; return P(Math.cos(a) * r, Math.sin(a) * r); })];
      case 'Heart': return [range(97, function(i) {
        const a = i * Math.PI / 48;
        return P(16 * Math.pow(Math.sin(a), 3), -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)));
      })];
      default: return [range(97, function(i) { return P(100 + Math.cos(i * Math.PI / 48) * 100, 100 + Math.sin(i * Math.PI / 48) * 100); })];
    }
  }

  function outlineOf(contours, width, rotation) {
    const all = [].concat.apply([], contours);
    if (!all.length) return [];
    const b = boundsOf(all);
    const center = rCenter(b);
    const factor = width / Math.max(1, b.w);
    const cos = Math.cos(rotation * Math.PI / 180), sin = Math.sin(rotation * Math.PI / 180);
    return contours.map(function(path) {
      return path.map(function(p) { const d = mul(sub(p, center), factor); return P(d.x * cos - d.y * sin, d.x * sin + d.y * cos); });
    });
  }

  function sampleOf(contours, count, width, rotation) {
    if (count < 1 || count > 20000) throw new Error('Item count is out of range.');
    const all = [].concat.apply([], contours);
    if (!all.length) return [];
    const b = boundsOf(all);
    const left = b.x, right = b.x + b.w, top = b.y, bottom = b.y + b.h;
    const factor = width / Math.max(1, right - left);
    const a = rotation * Math.PI / 180;
    const normalize = function(p) {
      const x = (p.x - (left + right) / 2) * factor, y = (p.y - (top + bottom) / 2) * factor;
      return P(x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a));
    };
    const paths = [];
    contours.forEach(function(contour) {
      const points = contour.map(normalize);
      const d = [0];
      for (let i = 1; i < contour.length; i++) d.push(d[i - 1] + len(sub(points[i], points[i - 1])));
      if (d.length > 1 && d[d.length - 1] > 0) {
        const f = points[0], l = points[points.length - 1];
        paths.push({ points: points, distances: d, length: d[d.length - 1], closed: f.x === l.x && f.y === l.y });
      }
    });
    if (!paths.length) { const n = normalize(all[0]); return Array.from({ length: count }, function() { return n; }); }
    const minimum = count >= paths.length ? 1 : 0;
    let low = 0, high = paths.reduce(function(s, x) { return s + x.length; }, 0) * Math.max(1, count);
    const need = function(step) { return paths.reduce(function(s, x) { return s + Math.max(minimum, x.length / step + (minimum > 0 && !x.closed ? 1 : 0)); }, 0); };
    for (let it = 0; it < 64; it++) { const step = (low + high) / 2; if (need(step) > count) low = step; else high = step; }
    const quotas = paths.map(function(x) { return Math.max(minimum, x.length / high + (minimum > 0 && !x.closed ? 1 : 0)); });
    const counts = count === paths.length ? paths.map(function() { return 1; }) : quotas.map(function(x) { return Math.floor(x); });
    let remainder = count - counts.reduce(function(s, x) { return s + x; }, 0);
    paths.map(function(_, i) { return i; }).sort(function(i, j) { return (quotas[j] - counts[j]) - (quotas[i] - counts[i]); })
      .slice(0, Math.max(0, remainder)).forEach(function(i) { counts[i]++; });
    const output = [];
    paths.forEach(function(path, pi) {
      const amount = counts[pi];
      let segment = 1;
      for (let i = 0; i < amount; i++) {
        const distance = amount === 1 ? path.length / 2 : path.length * i / (path.closed ? amount : amount - 1);
        while (segment < path.distances.length - 1 && path.distances[segment] <= distance) segment++;
        const start = path.distances[segment - 1], l = path.distances[segment] - start;
        output.push(add(path.points[segment - 1], mul(sub(path.points[segment], path.points[segment - 1]), l > 0 ? clamp((distance - start) / l, 0, 1) : 0)));
      }
    });
    return output;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // WallDrawing (core/WallDrawing.cs)
  // ════════════════════════════════════════════════════════════════════════════
  function Drawing(number, tool) {
    return { number: number, tool: tool, text: 'Hello', font: 'Segoe UI', svg: '', shape: 'Freehand', kind: 0,
      requestedCount: 50, useAll: false, width: 300, rotation: 0, origin: P(0, 0), contours: [], points: [], outline: [],
      bounds: rect(0, 0, 0, 0), items: [], error: null, placementError: null, assignmentNote: null };
  }
  function drawingLabel(d) {
    return d.tool === 'text' ? d.number + '. ' + d.text.replace(/\n/g, ' ').trim() : d.number + '. ' + (d.tool === 'svg' ? 'SVG' : d.shape);
  }
  function refreshGeometry(d) { d.bounds = boundsOf([].concat.apply([], d.outline)); }
  function pathLength(path) { let s = 0; for (let p = 1; p < path.length; p++) s += len(sub(path[p], path[p - 1])); return s; }

  function layoutDrawings(drawings, room, preferred) {
    const previous = new Map(drawings.map(function(x) { return [x, x.items]; }));
    const owners = new Map();
    drawings.forEach(function(d) { d.items.forEach(function(it) { if (!owners.has(it.id)) owners.set(it.id, d); }); });
    drawings.forEach(function(d) {
      d.placementError = null; d.items = []; d.points = [];
      d.outline = outlineOf(d.contours, d.width, d.rotation);
      refreshGeometry(d);
    });
    const groups = new Map();
    drawings.filter(function(x) { return x.contours.length > 0 && x.error === null; }).forEach(function(d) {
      if (!groups.has(d.kind)) groups.set(d.kind, []);
      groups.get(d.kind).push(d);
    });
    groups.forEach(function(objects, kind) {
      const available = (isInvKind(kind) ? invWallEntries() : room.items).filter(function(x) { return x.kind === kind; }).sort(function(a, b) { return a.id - b.id; });
      if (available.length < objects.length)
        objects.forEach(function(d) { d.placementError = objects.length + ' objects need at least ' + objects.length + ' items of this type; ' + available.length + ' available.'; });
      const counts = objects.map(function(x) { return Math.max(1, x.requestedCount); });
      const unlimited = objects.map(function(_, i) { return i; }).filter(function(i) { return objects[i].useAll; });
      if (unlimited.length) {
        const fixedSum = objects.reduce(function(s, o, i) { return s + (o.useAll ? 0 : counts[i]); }, 0);
        const remaining = Math.max(unlimited.length, available.length - fixedSum);
        const weights = unlimited.map(function(i) { return Math.max(1, objects[i].outline.reduce(function(s, p) { return s + pathLength(p); }, 0)); });
        const total = weights.reduce(function(s, x) { return s + x; }, 0);
        const quotas = weights.map(function(l) { return 1 + (remaining - unlimited.length) * l / total; });
        unlimited.forEach(function(oi, i) { counts[oi] = Math.floor(quotas[i]); });
        const left = remaining - unlimited.reduce(function(s, i) { return s + counts[i]; }, 0);
        unlimited.map(function(_, i) { return i; }).sort(function(i, j) { return (quotas[j] - Math.floor(quotas[j])) - (quotas[i] - Math.floor(quotas[i])); })
          .slice(0, Math.max(0, left)).forEach(function(i) { counts[unlimited[i]]++; });
      }
      if (counts.reduce(function(s, x) { return s + x; }, 0) > available.length) {
        const minimum = available.length >= objects.length ? 1 : 0;
        const priority = preferred && !preferred.useAll ? objects.indexOf(preferred) : -1;
        const allocated = priority >= 0 ? Math.min(counts[priority], available.length - (objects.length - 1) * minimum) : 0;
        const indices = objects.map(function(_, i) { return i; }).filter(function(i) { return i !== priority; });
        const remaining = available.length - allocated - indices.length * minimum;
        const total = indices.reduce(function(s, i) { return s + (counts[i] - minimum); }, 0);
        const quotas = indices.map(function(i) { return total === 0 ? 0 : remaining * (counts[i] - minimum) / total; });
        indices.forEach(function(oi, i) { counts[oi] = minimum + Math.floor(quotas[i]); });
        if (priority >= 0) counts[priority] = allocated;
        const left = available.length - counts.reduce(function(s, x) { return s + x; }, 0);
        indices.map(function(_, i) { return i; }).sort(function(i, j) { return (quotas[j] - Math.floor(quotas[j])) - (quotas[i] - Math.floor(quotas[i])); })
          .slice(0, Math.max(0, left)).forEach(function(i) { counts[indices[i]]++; });
      }
      const current = new Map(available.map(function(x) { return [x.id, x]; }));
      let reserved = new Set();
      const assignments = objects.map(function(d, i) {
        return previous.get(d).filter(function(it) { if (!current.has(it.id) || reserved.has(it.id)) return false; reserved.add(it.id); return true; })
          .slice(0, counts[i]).map(function(it) { return current.get(it.id); });
      });
      reserved = new Set([].concat.apply([], assignments).map(function(x) { return x.id; }));
      const free = available.filter(function(x) { return !reserved.has(x.id); });
      objects.forEach(function(d, i) {
        while (assignments[i].length < counts[i] && free.length) assignments[i].push(free.shift());
        d.points = counts[i] > 0 ? sampleOf(d.contours, counts[i], d.width, d.rotation) : [];
        d.items = assignments[i];
        const prevIds = previous.get(d).map(function(x) { return x.id; }).join(',');
        if (d.items.map(function(x) { return x.id; }).join(',') !== prevIds) {
          const assigned = new Set(d.items.map(function(x) { return x.id; }));
          const borrowed = d.items.filter(function(it) { const o = owners.get(it.id); return o && o !== d; }).length;
          const removed = previous.get(d).filter(function(it) { return !assigned.has(it.id); }).length;
          d.assignmentNote = borrowed > 0 ? borrowed + ' ' + (borrowed === 1 ? 'item' : 'items') + ' reassigned from other objects.'
            : removed > 0 && preferred !== d ? removed + ' ' + (removed === 1 ? 'item' : 'items') + ' released to other objects.' : null;
        }
      });
    });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // UI — panel (MainWindow.axaml), canvas (WallCanvas.cs), grid window (GridView)
  // ════════════════════════════════════════════════════════════════════════════
  function init() {
    const style = document.createElement('style');
    style.textContent = [
      '#__wa_panel{position:fixed;top:60px;left:60px;width:920px;height:640px;min-width:640px;min-height:440px;z-index:1000;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px;resize:both;overflow:hidden;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55)}',
      '#__wa_panel.__wa_max{top:0!important;left:0!important;width:100vw!important;height:100vh!important;border-radius:0}',
      '#__wa_panel *,#__wa_grid *,#__wa_ov *{box-sizing:border-box}',
      '.__wa_wrap{display:flex;flex-direction:column;height:100%;background:#12131A;color:#eceefb}',
      '.__wa_hdr{display:flex;align-items:center;gap:8px;padding:9px 12px;background:#0A0B10;cursor:move;user-select:none;flex:none}',
      '.__wa_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__wa_title{font:600 13px system-ui;color:#eceefb}',
      '.__wa_roomt{flex:1;color:#82849a;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__wa_mstat{color:#82849a;font-size:11px;min-width:110px;text-align:right}',
      '.__wa_x{cursor:pointer;color:#5c5e6b;font-size:15px;line-height:1;padding:2px 6px;border-radius:5px}',
      '.__wa_x:hover{color:#eceefb;background:#23252f}',
      '.__wa_main{flex:1;display:flex;min-height:0}',
      '.__wa_tools{width:244px;flex:none;display:flex;flex-direction:column;border-right:1px solid #23252f;background:#161821;min-height:0}',
      '.__wa_tools.__wa_hide{display:none}',
      '.__wa_toolhdr{padding:10px 12px;border-bottom:1px solid #23252f;display:flex;flex-direction:column;gap:6px}',
      '.__wa_tgrid{display:grid;grid-template-columns:1fr 1fr;gap:5px}',
      '.__wa_scroll{flex:1;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:7px}',
      '.__wa_foot{padding:6px 12px 10px;display:flex;flex-direction:column;gap:5px}',
      '.__wa_btn{font-size:11px;font-weight:600;padding:6px 9px;border-radius:7px;border:1px solid transparent;cursor:pointer;color:#eceefb;background:#23252f;position:relative;overflow:hidden}',
      '.__wa_btn:hover{filter:brightness(1.15)}',
      '.__wa_btn.on{background:rgba(108,124,255,0.16);color:#A6B0FF;border-color:#6C7CFF}',
      '.__wa_btn.primary{background:#A6B0FF;color:#0A0B10}',
      '.__wa_btn.flat{background:transparent;color:#82849a}',
      '.__wa_btn:disabled{opacity:.4;cursor:not-allowed;filter:none}',
      '.__wa_fill{position:absolute;left:0;top:0;bottom:0;width:0;background:rgba(255,255,255,.35);pointer-events:none;transition:width .1s}',
      '.__wa_h{font-weight:600;color:#eceefb}',
      '.__wa_lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#82849a}',
      '.__wa_hint{font-size:10px;color:#5c5e6b;line-height:1.45}',
      '.__wa_rule{height:1px;background:#23252f;margin:5px 0}',
      '.__wa_row{display:flex;gap:6px;align-items:center}',
      '.__wa_panel_in input[type=text],.__wa_panel_in select,.__wa_panel_in textarea{font-size:11px;padding:5px 7px;border:1px solid #23252f;border-radius:6px;background:#0A0B10;color:#eceefb;outline:none;width:100%;font-family:inherit}',
      '.__wa_panel_in input[type=text]:focus,.__wa_panel_in textarea:focus{border-color:#6C7CFF}',
      '.__wa_panel_in input.invalid{border-color:#e74c3c}',
      '.__wa_panel_in select[multiple]{min-height:44px;max-height:120px}',
      '.__wa_panel_in input[type=range]{width:100%;accent-color:#6C7CFF}',
      '.__wa_panel_in label{display:flex;gap:6px;align-items:center;color:#c9cbe0;font-size:11px;cursor:pointer}',
      '.__wa_nudge{display:grid;grid-template-columns:repeat(3,40px);grid-template-rows:repeat(2,34px);gap:3px;justify-content:center}',
      '.__wa_nudge input{text-align:center;padding:0!important}',
      '.__wa_invrow{display:flex;justify-content:space-between;gap:6px;font-size:10px;color:#c9cbe0;background:#0A0B10;border-radius:4px;padding:3px 6px}',
      '.__wa_invrow b{color:#A6B0FF}',
      '.__wa_status{font-size:10px;color:#e8806f;line-height:1.4;max-height:44px;overflow:hidden;display:none}',
      '.__wa_area{flex:1;position:relative;min-width:0;background:#1b1d26}',
      '.__wa_host{position:absolute;inset:0;overflow:hidden}',
      '.__wa_host canvas{position:absolute;left:0;top:0;width:100%;height:100%;outline:none;touch-action:none}',
      '.__wa_tbar{position:absolute;top:10px;right:10px;display:flex;gap:3px;padding:4px;background:#161821;border-radius:8px;z-index:2;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100% - 20px)}',
      '.__wa_ovnote{position:absolute;inset:0;display:none;align-items:center;justify-content:center;color:#82849a;font-size:13px;text-align:center;padding:30px}',
      '#__wa_ov{position:fixed;inset:0;z-index:900;pointer-events:none}',
      '#__wa_ov .__wa_host canvas{pointer-events:none}',
      '.__wa_editor{position:absolute;display:none;resize:none;overflow:hidden;white-space:pre;background:transparent;border:1px solid #85C8E8;color:#F2C464;caret-color:#F2C464;padding:5px;outline:none;pointer-events:auto;transform-origin:50% 50%;line-height:1}',
      '#__wa_grid{position:fixed;top:90px;left:340px;width:560px;z-index:1001;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px;border-radius:14px;overflow:hidden;box-shadow:0 12px 34px rgba(0,0,0,.55)}',
      '.__wa_gbody{padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:12px;max-height:72vh;overflow-y:auto}',
      '.__wa_gcol{display:flex;flex-direction:column;gap:7px;min-width:0}',
      '.__wa_spin{display:grid;grid-template-columns:1fr 26px 64px 26px;gap:4px;align-items:center}',
      '.__wa_spin input{text-align:center}',
    ].join('');
    document.head.appendChild(style);

    // ── Main panel ──
    const p = document.createElement('div');
    p.id = '__wa_panel';
    p.className = '__wa_panel_in';
    p.innerHTML =
      '<div class="__wa_wrap">' +
        '<div class="__wa_hdr" id="__wa_hdr">' +
          '<button class="__wa_btn flat" id="__wa_settings" title="Show / hide settings">&#9776;</button>' +
          '<span class="__wa_eyebrow">Gheloo</span><span class="__wa_title">WallAligner</span>' +
          '<span class="__wa_row" style="gap:4px;margin-left:6px">' +
            '<button class="__wa_btn on" data-wamode="aligner">Aligner</button>' +
            '<button class="__wa_btn" data-wamode="poster" title="Nudge one wall item: tile, pixel offset, wall side">Poster Mover</button>' +
          '</span>' +
          '<span class="__wa_roomt" id="__wa_roomt"></span>' +
          '<span class="__wa_mstat" id="__wa_mstat"></span>' +
          '<span class="__wa_x" id="__wa_min" title="Minimize">&#8211;</span>' +
          '<span class="__wa_x" id="__wa_maxb" title="Maximize / restore">&#9633;</span>' +
          '<span class="__wa_x" id="__wa_close" title="Close">&times;</span>' +
        '</div>' +
        '<div class="__wa_main" id="__wa_main">' +
          '<div class="__wa_tools" id="__wa_tools">' +
            '<div class="__wa_toolhdr">' +
              '<div class="__wa_tgrid">' +
                '<button class="__wa_btn on" data-tool="select">Select</button>' +
                '<button class="__wa_btn" data-tool="text">Text</button>' +
                '<button class="__wa_btn" data-tool="svg">SVG / path</button>' +
                '<button class="__wa_btn" data-tool="draw">Draw</button>' +
              '</div>' +
              '<button class="__wa_btn" id="__wa_gridbtn">Grid alignment</button>' +
            '</div>' +
            '<div class="__wa_scroll">' +
              '<div id="__wa_objects" style="display:none;flex-direction:column;gap:6px">' +
                '<div class="__wa_h">Objects</div>' +
                '<select multiple id="__wa_objlist"></select>' +
                '<div class="__wa_row"><button class="__wa_btn" id="__wa_objdel" style="flex:1" title="Delete the selected objects (Del)">Delete</button><button class="__wa_btn" id="__wa_objdelall" style="flex:1">Delete all</button></div>' +
                '<div class="__wa_rule"></div>' +
              '</div>' +
              '<div style="display:flex;flex-direction:column;gap:6px">' +
                '<div class="__wa_row" style="justify-content:space-between"><span class="__wa_h">Inventory</span><span class="__wa_hint" id="__wa_invcount">—</span></div>' +
                '<div id="__wa_invlist" style="max-height:110px;overflow-y:auto;display:flex;flex-direction:column;gap:2px"></div>' +
                '<div class="__wa_row"><button class="__wa_btn" id="__wa_invrefresh" style="flex:1">Refresh inventory</button>' +
                  '<select id="__wa_placeo" style="flex:1" title="Wall side for items placed from the inventory"><option value="l">Left wall</option><option value="r">Right wall</option></select></div>' +
                '<div class="__wa_hint">Pick an inventory type under Text / SVG / Draw ("Place from inventory") or in Grid alignment to place new wall furni in the shape instead of moving ones already in the room.</div>' +
                '<div class="__wa_rule"></div>' +
              '</div>' +
              '<div id="__wa_selpanel" style="display:flex;flex-direction:column;gap:6px">' +
                '<div class="__wa_row" style="justify-content:space-between"><span class="__wa_h">Selection</span><span class="__wa_hint" id="__wa_selcount">0 items</span></div>' +
                '<select id="__wa_seltype"><option value="">Furniture type</option></select>' +
                '<button class="__wa_btn" id="__wa_selectall" disabled>Select all of this type</button>' +
                '<div id="__wa_layerpanel" style="display:none;flex-direction:column;gap:4px">' +
                  '<div class="__wa_row"><span style="flex:1">Z-index</span><input type="text" id="__wa_layer" value="0" style="width:60px"></div>' +
                  '<input type="range" id="__wa_layerslider" min="0" max="64" step="1" value="0">' +
                '</div>' +
              '</div>' +
              '<div id="__wa_patpanel" style="display:none;flex-direction:column;gap:6px">' +
                '<div class="__wa_row"><button class="__wa_btn" id="__wa_new" style="flex:1">New text</button><button class="__wa_btn" id="__wa_dup" style="flex:1">Duplicate</button></div>' +
                '<div id="__wa_pated" style="display:flex;flex-direction:column;gap:6px">' +
                  '<div class="__wa_lbl">Furniture to arrange</div>' +
                  '<select id="__wa_furni"></select>' +
                  '<div class="__wa_hint" id="__wa_avail">Uses furniture already in the room.</div>' +
                  '<div id="__wa_textpanel" style="display:flex;flex-direction:column;gap:5px">' +
                    '<div class="__wa_lbl">Font</div><select id="__wa_font"></select>' +
                    '<div class="__wa_hint">Double-click a text object on the canvas to edit it.</div>' +
                  '</div>' +
                  '<div id="__wa_svgpanel" style="display:none;flex-direction:column;gap:5px">' +
                    '<div class="__wa_lbl">SVG or path data</div>' +
                    '<textarea id="__wa_svg" rows="5" placeholder="Paste an SVG or path"></textarea>' +
                    '<button class="__wa_btn" id="__wa_opensvg">Open SVG file</button>' +
                  '</div>' +
                  '<div id="__wa_drawpanel" style="display:none;flex-direction:column;gap:5px">' +
                    '<div class="__wa_lbl">Shape</div>' +
                    '<select id="__wa_shape"><option>Freehand</option><option>Rectangle</option><option>Ellipse</option><option>Triangle</option><option>Line</option><option>Star</option><option>Heart</option></select>' +
                    '<div class="__wa_hint">For freehand, drag on the canvas. Press Move to place the drawing.</div>' +
                  '</div>' +
                  '<div class="__wa_row" style="margin-top:4px"><div style="flex:1"><div style="margin-bottom:4px">Width (px)</div><input type="text" id="__wa_width" value="300"></div>' +
                    '<div style="flex:1"><div style="margin-bottom:4px">Rotation</div><input type="text" id="__wa_angle" value="0"></div></div>' +
                  '<div class="__wa_row" style="justify-content:space-between;margin-top:6px"><span>Item count</span><label><input type="checkbox" id="__wa_all"> All available</label></div>' +
                  '<input type="text" id="__wa_count" value="50">' +
                  '<div class="__wa_row"><button class="__wa_btn" id="__wa_preview" style="flex:1">Refresh preview</button><button class="__wa_btn" id="__wa_buy" style="flex:1" title="Buy what the inventory objects are short of">Buy missing</button></div>' +
                '</div>' +
              '</div>' +
              '<div class="__wa_rule"></div>' +
              '<div class="__wa_nudge">' +
                '<input type="text" id="__wa_step" value="1" title="Movement step">' +
                '<button class="__wa_btn" id="__wa_up" title="Move up">&uarr;</button><span></span>' +
                '<button class="__wa_btn" id="__wa_left" title="Move left">&larr;</button>' +
                '<button class="__wa_btn" id="__wa_down" title="Move down">&darr;</button>' +
                '<button class="__wa_btn" id="__wa_right" title="Move right">&rarr;</button>' +
              '</div>' +
              '<label id="__wa_frontwrap" style="display:none" title="Use a wall position beyond the room so the items render in front."><input type="checkbox" id="__wa_front"> Place on top layer</label>' +
              '<button class="__wa_btn" id="__wa_capture" style="display:none" title="Temporarily capture the whole overlay for selecting or panning. Turn off to click the game.">Move view / select area</button>' +
            '</div>' +
            '<div class="__wa_foot">' +
              '<div class="__wa_status" id="__wa_status"></div>' +
              '<div id="__wa_objactions" style="display:none;flex-direction:column;gap:5px">' +
                '<button class="__wa_btn primary" id="__wa_apply"><span class="__wa_fill" id="__wa_fillbar"></span><span style="position:relative">Move</span></button>' +
                '<button class="__wa_btn flat" id="__wa_clearprev">Remove selection</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="__wa_area" id="__wa_area">' +
            '<div class="__wa_host" id="__wa_host"><canvas id="__wa_canvas" tabindex="0"></canvas><textarea class="__wa_editor" id="__wa_editor" spellcheck="false"></textarea></div>' +
            '<div class="__wa_ovnote" id="__wa_ovnote">Overlay is on: the room canvas is drawn over the hotel.<br>Use "Align to room" (or drag with the middle mouse button) to line it up.</div>' +
            '<div class="__wa_tbar">' +
              '<button class="__wa_btn" id="__wa_undo" title="Undo (Ctrl+Z)">Undo</button>' +
              '<button class="__wa_btn" id="__wa_redo" title="Redo (Ctrl+Y)">Redo</button>' +
              '<button class="__wa_btn" id="__wa_zoom" title="Half size. Click again for original size.">Zoom</button>' +
              '<button class="__wa_btn" id="__wa_overlay" title="Draw over the hotel; clicks on empty areas reach the game.">Click-through</button>' +
              '<button class="__wa_btn" id="__wa_align" style="display:none" title="Line the overlay up with the real room (needs the room engine hook)">Align to room</button>' +
              '<button class="__wa_btn" id="__wa_follow" style="display:none" title="Keep the overlay aligned while the room camera moves">Follow</button>' +
              '<button class="__wa_btn" id="__wa_center" title="Center the room without changing its size">Center</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(p);
    p.style.display = 'none';
    window.__ghk_makeDraggable(p, p.querySelector('#__wa_hdr'), '__ghk_wa_pos', function(e) {
      return !!e.target.closest('.__wa_x,button');
    });
    p.querySelector('[data-wamode="poster"]').addEventListener('click', function() { window.__ghk_wallMode('poster'); });

    const ov = document.createElement('div');
    ov.id = '__wa_ov';
    ov.style.display = 'none';
    document.body.appendChild(ov);

    const $ = function(sel) { return p.querySelector(sel); };
    const host = $('#__wa_host');
    const cv = $('#__wa_canvas');
    const ctx = cv.getContext('2d');
    const editor = $('#__wa_editor');

    // ════════════════════════════════════════════════════════════════════════
    // Canvas state (WallCanvas.cs)
    // ════════════════════════════════════════════════════════════════════════
    const C = {
      selected: new Set(), drawings: [], selectedDrawings: new Set(), active: null, draft: null,
      overlay: false, capture: false, front: false, drawing: false, locked: false, selectingItems: true,
      pickGrid: false, gridMoves: [], step: 1, zoom: 1, center: P(0, 0), editingText: null,
      dragging: new Map(), pending: new Map(), drawingTargets: new Map(), layers: new Map(), moving: new Map(), confirmed: new Set(),
      movementText: '', movementProgress: 0, dragItems: [], stroke: [], gesture: 'none', start: P(0, 0),
      panCenter: P(0, 0), panZoom: 1, editing: false, resizeAnchor: P(0, 0), resizeVector: P(0, 0),
      rotationCenter: P(0, 0), rotationStart: 0, moveBounds: rect(0, 0, 0, 0), snapX: [], snapY: [],
      guideX: null, guideY: null, guideAngle: null, originals: new Map(), selection: rect(0, 0, 0, 0), selectionAdditive: false,
      roomGeneration: -1, roomId: -1, w: 0, h: 0, placeO: 'l',
    };
    let _lastPress = { t: 0, x: 0, y: 0 };

    function screen(pt) { return P((pt.x - C.center.x) * C.zoom + C.w / 2, (pt.y - C.center.y) * C.zoom + C.h / 2); }
    function world(pt) { return P((pt.x - C.w / 2) / C.zoom + C.center.x, (pt.y - C.h / 2) / C.zoom + C.center.y); }
    function placement(item) {
      return C.dragging.get(item.id) || C.drawingTargets.get(item.id) || C.pending.get(item.id) || item.location;
    }
    function position(item) { return S.room ? project(S.room, placement(item)) : P(0, 0); }
    function chosen() { return S.room ? S.room.items.filter(function(x) { return C.selected.has(x.id); }) : []; }
    function layerOf(item) { return C.layers.has(item.id) ? C.layers.get(item.id) : item.location.wy; }
    function pruneLayers() { Array.from(C.layers.keys()).forEach(function(id) { if (!C.selected.has(id)) C.layers.delete(id); }); }
    function hasLayerPreview() { return Array.from(C.layers.keys()).some(function(id) { return C.selected.has(id); }); }
    function itemPreview() { return C.dragging.size > 0 || C.pending.size > 0 || C.drawingTargets.size > 0; }
    function interacting() { return C.gesture !== 'none'; }

    function canvasRefresh() {
      const room = S.room;
      if (!room || room.generation !== C.roomGeneration || room.id !== C.roomId) {
        C.roomGeneration = room ? room.generation : -1;
        C.roomId = room ? room.id : -1;
        C.selected.clear(); C.drawings = []; C.selectedDrawings.clear(); C.active = null; C.draft = null;
        C.gridMoves = []; C.pending.clear(); C.layers.clear();
        clearMovement(); resetDrag();
        onDrawingSelected(null);
        C.zoom = 1;
        centerView();
      }
      if (room && C.selected.size) Array.from(C.selected).forEach(function(id) { if (!room.byId.has(id)) C.selected.delete(id); });
      if (room && C.layers.size) {
        Array.from(C.layers.keys()).forEach(function(id) { const it = room.byId.get(id); if (!it || it.location.wy === C.layers.get(id)) C.layers.delete(id); });
        pruneLayers();
      }
      redraw();
    }

    function selectDrawing(item, additive) {
      if (item && C.drawings.indexOf(item) < 0 && item !== C.draft) throw new Error('The drawing is not in this room.');
      if (!additive) C.selectedDrawings.clear();
      if (item) {
        if (additive && C.selectedDrawings.has(item)) C.selectedDrawings.delete(item);
        else C.selectedDrawings.add(item);
      }
      C.active = item && C.selectedDrawings.has(item) ? item : Array.from(C.selectedDrawings).pop() || null;
      C.selected.clear();
      pruneLayers();
      onDrawingSelected(C.active);
      redraw();
    }
    function selectDrawings(items) {
      const sel = items.filter(function(x) { return C.drawings.indexOf(x) >= 0; });
      C.selectedDrawings = new Set(sel);
      C.active = sel.length ? sel[sel.length - 1] : null;
      C.selected.clear();
      pruneLayers();
      onDrawingSelected(C.active);
      redraw();
    }
    function moveSelected(delta) { C.selectedDrawings.forEach(function(d) { d.origin = add(d.origin, delta); }); requestPreview(); redraw(); }
    function centerView() {
      const room = S.room;
      if (!room) return;
      const pts = room.items.map(function(x) { return project(room, x.location); });
      for (let y = 0; y < room.plan.length; y++) for (let x = 0; x < room.plan.width; x++)
        if (room.plan.tiles[y][x] >= 0) pts.push(P((x - y) * 32, (x + y) * 16 - room.plan.tiles[y][x] * 32));
      if (pts.length) C.center = rCenter(boundsOf(pts));
      redraw();
    }
    function selectAll(kind) {
      C.active = null; C.selectedDrawings.clear(); onDrawingSelected(null); C.selected.clear();
      if (S.room) S.room.items.forEach(function(it) { if (kind == null || it.kind === kind) C.selected.add(it.id); });
      pruneLayers(); redraw();
    }
    function setLayer(value) {
      chosen().forEach(function(it) { if (it.location.wy === value) C.layers.delete(it.id); else C.layers.set(it.id, value); });
      requestLayerPreview(); redraw();
    }
    function beginDrawing(item) { C.draft = item; selectDrawing(item); }
    function completeDrawingCanvas() {
      if (!C.draft) return;
      const item = C.draft;
      C.drawings.push(item); C.draft = null;
      selectDrawing(item);
    }
    function beginMovement(moves) {
      C.moving.clear(); C.confirmed.clear();
      moves.forEach(function(m) { C.moving.set(m.before.id, m.after); });
      C.movementProgress = 0; C.movementText = 'Moving 0 / ' + C.moving.size;
      redraw();
    }
    function confirmMovement(m) { if (C.moving.has(m.before.id)) C.confirmed.add(m.before.id); redraw(); }
    function clearMovement() { C.moving.clear(); C.confirmed.clear(); C.movementText = ''; C.movementProgress = 0; }

    function layerMoves() {
      const room = S.room;
      if (!C.layers.size || !room) return [];
      return room.items.filter(function(it) { return C.selected.has(it.id) && C.layers.has(it.id); })
        .map(function(it) { return { before: it, after: locate(room, project(room, it.location), it.location, layerOf(it)) }; });
    }
    function transformChosen(map) {
      const room = S.room;
      if (!room) return [];
      return chosen().map(function(it, i) { return { before: it, after: locate(room, map(position(it), i), it.location, layerOf(it)) }; });
    }
    function drawingMoves(selection) {
      const room = S.room;
      if (!room) return [];
      const out = [];
      selection.forEach(function(d) {
        const n = Math.min(d.items.length, d.points.length);
        for (let i = 0; i < n; i++) {
          const pt = add(d.origin, d.points[i]);
          if (d.items[i].inv) { out.push({ before: d.items[i], after: newItemLoc(room, pt) }); continue; }
          const latest = room.byId.get(d.items[i].id);
          if (!latest) continue;
          out.push({ before: latest, after: C.layers.has(latest.id) ? locate(room, pt, latest.location, C.layers.get(latest.id)) : locateFront(room, pt, latest.location, C.front) });
        }
      });
      return out;
    }
    // New items go on the chosen wall side, in the same wall layer as an existing item on
    // that side (so the coordinates look like the room's own), else layer 0 / top layer.
    function refLoc(room) {
      const it = room.items.find(function(x) { return x.location.o === C.placeO; });
      return it ? it.location : { wx: 0, wy: 0, ox: 0, oy: 0, o: C.placeO };
    }
    function newItemLoc(room, pt) {
      const ref = refLoc(room);
      return C.front ? locateFront(room, pt, ref, true) : locate(room, pt, ref, ref.wy);
    }
    function patternMoves() { return drawingMoves(C.drawings); }
    function selectedMoves() { return drawingMoves(Array.from(C.selectedDrawings)); }
    function previewMoves() {
      if (C.dragging.size) return C.dragItems.map(function(x) { return { before: x, after: C.dragging.get(x.id) || x.location }; });
      if ((C.pending.size || C.drawingTargets.size) && S.room)
        return S.room.items.filter(function(x) { return C.pending.has(x.id) || C.drawingTargets.has(x.id); }).map(function(x) { return { before: x, after: placement(x) }; });
      return selectedMoves();
    }
    function present(moves) { C.pending.clear(); moves.forEach(function(m) { C.pending.set(m.before.id, m.after); }); redraw(); }
    function revisePositions(moves) { moves.forEach(function(m) { C.pending.set(m.before.id, m.after); }); redraw(); }
    function finishMove() { C.pending.clear(); redraw(); }
    function setZoom(out) { C.zoom = out ? 0.5 : 1; redraw(); }
    function beginPan(pt) { C.start = pt; C.panCenter = C.center; C.panZoom = C.zoom; C.gesture = 'pan'; }

    function box(d) {
      const tl = screen(add(d.origin, rTL(d.bounds)));
      return rInflate(rect(tl.x, tl.y, d.bounds.w * C.zoom, d.bounds.h * C.zoom), 14);
    }
    function transformable() { return Array.from(C.selectedDrawings).some(function(x) { return x.outline.length > 0; }) || C.selected.size > 1; }
    function patternBox() {
      if (C.selectedDrawings.size) {
        const pts = [];
        C.selectedDrawings.forEach(function(d) { const b = box(d); pts.push(rTL(b), rBR(b)); });
        return boundsOf(pts);
      }
      return C.selected.size > 1 ? rInflate(boundsOf(chosen().map(function(it) { return screen(position(it)); })), 14) : rect(0, 0, 0, 0);
    }
    function handles() {
      const a = patternBox(), c = rCenter(a);
      return [P(a.x, a.y), P(c.x, a.y), P(a.x + a.w, a.y), P(a.x + a.w, c.y), P(a.x + a.w, a.y + a.h), P(c.x, a.y + a.h), P(a.x, a.y + a.h), P(a.x, c.y)];
    }
    function rotationHandle() { const b = patternBox(); return P(rCenter(b).x, b.y - 24); }
    function clearPattern() {
      if (C.draft && C.selectedDrawings.has(C.draft)) C.draft = null;
      C.drawings = C.drawings.filter(function(d) { return !C.selectedDrawings.has(d); });
      selectDrawing(null);
      requestPreview(); redraw();
    }
    function hitRegions() {
      const out = [];
      if (S.room) S.room.items.forEach(function(it) { const s = screen(position(it)); out.push(rect(s.x - 11, s.y - 11, 22, 22)); });
      C.drawings.forEach(function(d) { if (d.outline.length) out.push(rInflate(box(d), 16)); });
      if (transformable()) { out.push(rInflate(patternBox(), 16)); const r = rotationHandle(); out.push(rect(r.x - 12, r.y - 12, 24, 24)); }
      if (_editedText) out.push(_editorArea);
      return out;
    }
    function deselectAt(pt) {
      if (interacting() || !S.room) return;
      if (hitRegions().some(function(a) { return rContains(a, pt); })) return;
      selectDrawing(null);
    }

    function beginItemDrag() {
      C.dragging.clear();
      C.dragItems = C.locked || !S.room || !S.room.canEdit ? [] : chosen().map(function(it) {
        const l = C.pending.get(it.id);
        return l ? Object.assign({}, it, { location: l }) : it;
      });
      C.dragItems.forEach(function(e) { C.dragging.set(e.id, e.location); });
    }
    function selectItem(item, additive) {
      C.active = null; C.selectedDrawings.clear();
      if (additive) { if (C.selected.has(item.id)) C.selected.delete(item.id); else C.selected.add(item.id); }
      else { if (!C.selected.has(item.id)) C.selected.clear(); C.selected.add(item.id); }
      pruneLayers();
      onDrawingSelected(null);
      beginItemDrag();
      if (C.dragging.size) C.gesture = 'item';
    }
    function snapshotOriginals() {
      C.originals.clear();
      C.selectedDrawings.forEach(function(d) { C.originals.set(d, { origin: d.origin, points: d.points, outline: d.outline, width: d.width, rotation: d.rotation }); });
    }
    function dragDrawing(item, pt) {
      if (C.locked) return;
      if (!C.selectedDrawings.has(item)) selectDrawing(item);
      C.start = pt; C.gesture = 'drawing';
      snapshotOriginals(); prepareSnaps(); beginEdit();
    }
    function beginEdit() { if (C.editing) return; C.editing = true; onEditStarted(); }

    function pressed(pt, btn, mods) {
      // btn: 0 left, 1 middle, 2 right. mods: {alt, ctrl, shift}
      if (btn === 0 && C.locked) return;
      C.start = pt;
      const now = performance.now();
      const dbl = now - _lastPress.t < 400 && len(sub(pt, _lastPress)) < 6;
      _lastPress = { t: now, x: pt.x, y: pt.y };
      const tr = transformable();
      const hs = tr ? handles() : [];
      const corner = tr ? hs.findIndex(function(h) { return len(sub(h, pt)) <= 14; }) : -1;
      const overRotation = tr && len(sub(pt, rotationHandle())) <= 12;
      const additive = mods.alt || mods.ctrl;
      let hit = null, best = Infinity;
      if (S.room) S.room.items.forEach(function(x) { const d = len(sub(screen(position(x)), pt)); if (d <= 11 && d < best) { best = d; hit = x; } });
      const drawingHit = C.drawings.slice().reverse().find(function(x) { return x.outline.length > 0 && rContains(box(x), pt); }) || null;
      if (btn === 0 && !additive && dbl && corner < 0 && !overRotation) {
        const text = C.drawings.slice().reverse().find(function(d) { return d.tool === 'text' && rContains(box(d), pt); });
        if (text) { selectDrawing(text); beginTextEdit(text); return; }
      }
      if (btn === 1 || btn === 2) beginPan(pt);
      else if (btn === 0 && C.pickGrid) { C.pickGrid = false; onGridPicked(world(pt)); }
      else if (btn === 0 && !additive && overRotation) {
        C.gesture = 'rotate'; snapshotOriginals();
        if (!C.selectedDrawings.size) beginItemDrag();
        C.rotationCenter = world(rCenter(patternBox()));
        const off = sub(world(pt), C.rotationCenter);
        C.rotationStart = Math.atan2(off.y, off.x);
      } else if (btn === 0 && !additive && corner >= 0) {
        C.gesture = 'resize'; snapshotOriginals();
        if (!C.selectedDrawings.size) beginItemDrag();
        C.resizeAnchor = world(hs[(corner + 4) % 8]);
        C.resizeVector = sub(world(pt), C.resizeAnchor);
      } else if (btn === 0 && !additive && C.selected.size > 1 && rContains(patternBox(), pt) && (!hit || C.selected.has(hit.id))) {
        beginItemDrag(); C.gesture = 'item';
      } else if (btn === 0 && hit && (C.selectingItems || additive)) selectItem(hit, additive);
      else if (btn === 0 && (mods.shift || additive && !drawingHit)) {
        C.gesture = 'select'; C.selection = rect(pt.x, pt.y, 0, 0); C.selectionAdditive = additive;
      } else if (btn === 0 && C.drawing && !additive) {
        C.gesture = 'stroke'; C.stroke = [world(pt)];
      } else if (btn === 0) {
        if (drawingHit) {
          if (additive || !C.selectedDrawings.has(drawingHit)) selectDrawing(drawingHit, additive);
          if (C.selectedDrawings.has(drawingHit)) { C.gesture = 'drawing'; snapshotOriginals(); prepareSnaps(); }
        } else if (S.room) {
          if (!hit) selectDrawing(null); else selectItem(hit, additive);
        }
      }
      if (['item', 'drawing', 'resize', 'rotate'].indexOf(C.gesture) >= 0) beginEdit();
      redraw();
    }

    function motion(pt, mods) {
      const active = C.active;
      const room = S.room;
      switch (C.gesture) {
        case 'pan': C.center = sub(C.panCenter, mul(sub(pt, C.start), 1 / C.panZoom)); break;
        case 'select': C.selection = rNorm(C.start, pt); break;
        case 'stroke': {
          const next = world(pt);
          if (C.stroke.length < 20000 && len(sub(next, C.stroke[C.stroke.length - 1])) > 2 / C.zoom) C.stroke.push(next);
          break;
        }
        case 'resize': {
          if (!active && C.dragItems.length <= 1) break;
          const delta = sub(world(pt), C.resizeAnchor);
          const den = C.resizeVector.x * C.resizeVector.x + C.resizeVector.y * C.resizeVector.y;
          let scale = (delta.x * C.resizeVector.x + delta.y * C.resizeVector.y) / Math.max(1, den);
          const origs = Array.from(C.originals.values());
          scale = clamp(scale, origs.length ? Math.max.apply(null, origs.map(function(x) { return 1 / Math.max(1, x.width); })) : 0.01,
            origs.length ? Math.min.apply(null, origs.map(function(x) { return 10000 / Math.max(1, x.width); })) : 100);
          C.originals.forEach(function(o, d) {
            d.points = o.points.map(function(q) { return mul(q, scale); });
            d.outline = o.outline.map(function(c) { return c.map(function(q) { return mul(q, scale); }); });
            refreshGeometry(d);
            d.origin = add(C.resizeAnchor, mul(sub(o.origin, C.resizeAnchor), scale));
            d.width = o.width * scale;
          });
          if (active) onPatternResized(active.width);
          else if (room) C.dragItems.forEach(function(e) {
            const pos = project(room, e.location);
            C.dragging.set(e.id, locate(room, add(C.resizeAnchor, mul(sub(pos, C.resizeAnchor), scale)), e.location, layerOf(e)));
          });
          break;
        }
        case 'rotate': {
          if (!active && C.dragItems.length <= 1) break;
          const off = sub(world(pt), C.rotationCenter);
          let angle = Math.atan2(off.y, off.x) - C.rotationStart;
          const origAngle = active ? C.originals.get(active).rotation : 0;
          const degrees = origAngle + angle * 180 / Math.PI;
          const interval = mods.shift ? 15 : 45;
          const nearest = roundEven(degrees / interval) * interval;
          C.guideAngle = null;
          if (!mods.alt && (interval === 15 || Math.abs(nearest - degrees) <= 3)) {
            angle = (nearest - origAngle) * Math.PI / 180;
            C.guideAngle = ((nearest % 360) + 360) % 360;
          }
          const rot = function(q) { return P(q.x * Math.cos(angle) - q.y * Math.sin(angle), q.x * Math.sin(angle) + q.y * Math.cos(angle)); };
          C.originals.forEach(function(o, d) {
            d.origin = add(C.rotationCenter, rot(sub(o.origin, C.rotationCenter)));
            d.points = o.points.map(rot);
            d.outline = o.outline.map(function(c) { return c.map(rot); });
            d.rotation = (o.rotation + angle * 180 / Math.PI) % 360;
            refreshGeometry(d);
          });
          if (active) onPatternRotated(active.rotation);
          else if (room) C.dragItems.forEach(function(e) {
            const pos = project(room, e.location);
            C.dragging.set(e.id, locate(room, add(C.rotationCenter, rot(sub(pos, C.rotationCenter))), e.location, layerOf(e)));
          });
          break;
        }
        case 'drawing': {
          const shift = alignMove(mul(sub(pt, C.start), 1 / C.zoom), mods);
          C.originals.forEach(function(o, d) { d.origin = add(o.origin, shift); });
          break;
        }
        case 'item': {
          if (!room) break;
          let movement = mul(sub(pt, C.start), 1 / C.zoom);
          if (mods.shift) movement = Math.abs(movement.x) >= Math.abs(movement.y) ? P(movement.x, 0) : P(0, movement.y);
          C.dragItems.forEach(function(e) { C.dragging.set(e.id, locate(room, add(project(room, e.location), movement), e.location, layerOf(e))); });
          break;
        }
        default: {
          const tr = transformable();
          const overHandle = tr && handles().some(function(h) { return len(sub(h, pt)) <= 14; });
          const overRotation = tr && len(sub(pt, rotationHandle())) <= 12;
          cv.style.cursor = overRotation ? 'pointer' : overHandle ? 'nwse-resize' : '';
          cv.title = overRotation ? 'Drag to rotate' : overHandle ? 'Drag to resize' : '';
          return;
        }
      }
      if (['resize', 'rotate', 'drawing', 'item'].indexOf(C.gesture) >= 0) {
        C.drawingTargets.clear();
        if (C.selectedDrawings.size) selectedMoves().forEach(function(m) { C.drawingTargets.set(m.before.id, m.after); });
        requestPreview();
      }
      redraw();
    }

    function released() {
      const room = S.room;
      if (C.gesture === 'select' && room && (!C.selectionAdditive || C.selection.w > 3 || C.selection.h > 3)) {
        const objects = C.drawings.filter(function(x) { return x.outline.length > 0 && rIntersects(C.selection, box(x)); });
        if (!C.selectingItems && objects.length) selectDrawings(C.selectionAdditive ? Array.from(C.selectedDrawings).concat(objects) : objects);
        else {
          if (!C.selectionAdditive) { C.selected.clear(); C.selectedDrawings.clear(); C.active = null; }
          room.items.forEach(function(it) { if (rContains(C.selection, screen(position(it)))) C.selected.add(it.id); });
          if (C.selected.size) { C.selectedDrawings.clear(); C.active = null; }
          pruneLayers();
          onDrawingSelected(C.active);
        }
      }
      if (C.gesture === 'stroke' && C.stroke.length > 1) onDrawn([C.stroke.slice()]);
      if ((C.gesture === 'item' || ((C.gesture === 'rotate' || C.gesture === 'resize') && C.dragItems.length > 0))) {
        const moves = C.dragItems.map(function(x) { return { before: x, after: C.dragging.get(x.id) || x.location }; })
          .filter(function(m) { return !sameLoc(m.before.location, m.after); });
        if (moves.length) { present(moves); onMoved(moves); }
      }
      resetDrag(true);
      redraw();
    }

    function cancelEdit() {
      if (['drawing', 'resize', 'rotate'].indexOf(C.gesture) >= 0)
        C.originals.forEach(function(o, d) { d.origin = o.origin; d.points = o.points; d.outline = o.outline; refreshGeometry(d); d.width = o.width; d.rotation = o.rotation; });
      resetDrag();
      selectDrawing(null);
      requestPreview();
    }
    function resetDrag(accepted) {
      const wasEditing = C.editing;
      C.editing = false;
      if (accepted) C.drawingTargets.forEach(function(v, k) { C.pending.set(k, v); });
      C.drawingTargets.clear(); C.dragging.clear(); C.dragItems = []; C.stroke = []; C.originals.clear();
      C.snapX = []; C.snapY = []; C.guideX = C.guideY = C.guideAngle = null;
      C.gesture = 'none';
      requestPreview();
      redraw();
      if (wasEditing) onEditFinished(!!accepted);
    }
    function prepareSnaps() {
      const pts = [];
      C.originals.forEach(function(o) { o.outline.forEach(function(c) { c.forEach(function(q) { pts.push(add(o.origin, q)); }); }); });
      C.moveBounds = boundsOf(pts);
      const targets = C.drawings.filter(function(d) { return !C.selectedDrawings.has(d) && d.outline.length; })
        .map(function(d) { return boundsOf([].concat.apply([], d.outline).map(function(q) { return add(d.origin, q); })); });
      C.snapX = [].concat.apply([], targets.map(function(b) { return [b.x, b.x + b.w / 2, b.x + b.w]; }));
      C.snapY = [].concat.apply([], targets.map(function(b) { return [b.y, b.y + b.h / 2, b.y + b.h]; }));
    }
    function alignMove(movement, mods) {
      C.guideX = C.guideY = null;
      const mb = C.moveBounds, mc = rCenter(mb);
      if (mods.alt) return movement;
      if (mods.shift) {
        if (Math.abs(movement.x) >= Math.abs(movement.y)) { C.guideY = mc.y; return P(movement.x, 0); }
        C.guideX = mc.x; return P(0, movement.y);
      }
      const tol = 5 / C.zoom;
      let ax = tol, ay = tol;
      const xa = [mb.x, mc.x, mb.x + mb.w], ya = [mb.y, mc.y, mb.y + mb.h];
      C.snapX.forEach(function(t) { xa.forEach(function(a) { const d = t - a - movement.x; if (Math.abs(d) < Math.abs(ax)) { ax = d; C.guideX = t; } }); });
      C.snapY.forEach(function(t) { ya.forEach(function(a) { const d = t - a - movement.y; if (Math.abs(d) < Math.abs(ay)) { ay = d; C.guideY = t; } }); });
      if (C.guideX !== null) movement = P(movement.x + ax, movement.y);
      else if (Math.abs(movement.x) < tol && Math.abs(movement.y) > tol * 2) { movement = P(0, movement.y); C.guideX = mc.x; }
      if (C.guideY !== null) movement = P(movement.x, movement.y + ay);
      else if (Math.abs(movement.y) < tol && Math.abs(movement.x) > tol * 2) { movement = P(movement.x, 0); C.guideY = mc.y; }
      return movement;
    }
    function wheel(pt, deltaY) {
      const act = C.active;
      if (act && act.outline.length && rContains(rInflate(box(act), 16), pt)) {
        const sel = Array.from(C.selectedDrawings);
        const scale = clamp(Math.pow(1.1, -Math.sign(deltaY)), Math.max.apply(null, sel.map(function(x) { return 1 / Math.max(1, x.width); })),
          Math.min.apply(null, sel.map(function(x) { return 10000 / Math.max(1, x.width); })));
        const anchor = world(rCenter(patternBox()));
        sel.forEach(function(d) {
          d.points = d.points.map(function(q) { return mul(q, scale); });
          d.outline = d.outline.map(function(c) { return c.map(function(q) { return mul(q, scale); }); });
          refreshGeometry(d);
          d.origin = add(anchor, mul(sub(d.origin, anchor), scale));
          d.width *= scale;
        });
        onPatternResized(act.width);
        requestPreview();
      } else {
        const fixed = world(pt);
        C.zoom = deltaY > 0 ? 0.5 : 1;
        C.center = add(C.center, sub(fixed, world(pt)));
      }
      redraw();
      return true;
    }

    // ── Render ──
    let _rafPending = false;
    function redraw() {
      if (_rafPending) return;
      _rafPending = true;
      requestAnimationFrame(function() { _rafPending = false; render(); selectionChanged(); positionTextEditor(); });
    }
    function sizeCanvas() {
      const r = host.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      C.w = r.width; C.h = r.height;
      const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function circle(c, r, fill, stroke, lw) {
      ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
    }
    function render() {
      sizeCanvas();
      ctx.clearRect(0, 0, C.w, C.h);
      if (!C.overlay) { ctx.fillStyle = 'rgba(48,55,51,0.85)'; ctx.fillRect(0, 0, C.w, C.h); }
      const room = S.room;
      if (!room) {
        if (!C.overlay) {
          ctx.fillStyle = '#D6DDD6'; ctx.font = '18px system-ui'; ctx.textAlign = 'center';
          ctx.fillText('Open a room to start aligning', C.w / 2, C.h / 2);
          ctx.textAlign = 'left';
        }
        return;
      }
      // floor
      ctx.save();
      ctx.translate(C.w / 2, C.h / 2); ctx.scale(C.zoom, C.zoom); ctx.translate(-C.center.x, -C.center.y);
      ctx.beginPath();
      for (let y = 0; y < room.plan.length; y++) for (let x = 0; x < room.plan.width; x++) {
        const h = room.plan.tiles[y][x];
        if (h < 0) continue;
        const o = P((x - y) * 32, (x + y) * 16 - h * 32);
        ctx.moveTo(o.x, o.y - 16); ctx.lineTo(o.x + 32, o.y); ctx.lineTo(o.x, o.y + 16); ctx.lineTo(o.x - 32, o.y); ctx.closePath();
      }
      ctx.strokeStyle = C.overlay ? '#789287' : '#465149'; ctx.lineWidth = 0.75 / C.zoom; ctx.stroke();
      ctx.restore();

      const normal = '#F2F3EA', activeC = '#F2C464', outline = '#18251D';
      room.items.forEach(function(it) {
        const pt = screen(position(it));
        const isChosen = C.selected.has(it.id);
        const target = C.moving.get(it.id);
        if (target) {
          const actual = screen(project(room, it.location));
          const done = C.confirmed.has(it.id) && sameLoc(it.location, target) && sameLoc(placement(it), it.location);
          const color = done ? '#83D6A3' : '#F2C464';
          if (!done && len(sub(pt, actual)) > 2) {
            ctx.beginPath(); ctx.moveTo(actual.x, actual.y); ctx.lineTo(pt.x, pt.y); ctx.strokeStyle = 'rgba(135,152,135,0.4)'; ctx.lineWidth = 1; ctx.stroke();
            circle(actual, 3, normal, outline, 2);
          }
          circle(pt, 6, done ? color : null, color, 2);
          return;
        }
        circle(pt, isChosen ? 6 : 4.5, isChosen ? activeC : normal, outline, 2);
        if (isChosen) circle(pt, 10, null, activeC, 1);
      });
      C.drawings.forEach(function(d) {
        if (!d.outline.length || d === C.editingText) return;
        const isChosen = C.selectedDrawings.has(d);
        const o = screen(d.origin);
        ctx.beginPath();
        d.outline.forEach(function(c) {
          if (c.length < 2) return;
          ctx.moveTo(o.x + c[0].x * C.zoom, o.y + c[0].y * C.zoom);
          for (let i = 1; i < c.length; i++) ctx.lineTo(o.x + c[i].x * C.zoom, o.y + c[i].y * C.zoom);
        });
        ctx.strokeStyle = isChosen ? activeC : '#85C8E8'; ctx.lineWidth = 1.5; ctx.stroke();
        for (let i = 0; i < d.points.length; i++)
          if (i >= d.items.length || !C.moving.has(d.items[i].id)) circle(screen(add(d.origin, d.points[i])), 4.5, isChosen ? activeC : normal, outline, 2);
      });
      C.gridMoves.forEach(function(m) { circle(screen(project(room, m.after)), 4.5, '#85C8E8', outline, 2); });
      ctx.save();
      ctx.setLineDash([4, 3]); ctx.strokeStyle = '#85C8E8'; ctx.lineWidth = 1;
      if (C.guideX !== null) { const sx = screen(P(C.guideX, 0)).x; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, C.h); ctx.stroke(); }
      if (C.guideY !== null) { const sy = screen(P(0, C.guideY)).y; ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(C.w, sy); ctx.stroke(); }
      ctx.restore();
      if (C.guideAngle !== null) {
        const rh = rotationHandle();
        ctx.fillStyle = '#85C8E8'; ctx.font = '12px system-ui';
        ctx.fillText(Math.round(C.guideAngle) + '°', rh.x + 14, rh.y + 4);
      }
      if (!C.editingText && transformable()) {
        const pb = patternBox();
        ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = activeC; ctx.lineWidth = 1; ctx.strokeRect(pb.x, pb.y, pb.w, pb.h); ctx.restore();
        handles().forEach(function(h) { ctx.fillStyle = activeC; ctx.fillRect(h.x - 6, h.y - 6, 12, 12); ctx.strokeStyle = outline; ctx.lineWidth = 2; ctx.strokeRect(h.x - 6, h.y - 6, 12, 12); });
        const rh = rotationHandle();
        ctx.beginPath(); ctx.moveTo(rCenter(pb).x, pb.y); ctx.lineTo(rh.x, rh.y); ctx.strokeStyle = activeC; ctx.lineWidth = 1; ctx.stroke();
        circle(rh, 6, activeC, outline, 2);
      }
      if (C.gesture === 'select') {
        ctx.fillStyle = 'rgba(60,162,117,0.15)'; ctx.fillRect(C.selection.x, C.selection.y, C.selection.w, C.selection.h);
        ctx.strokeStyle = '#80CCA6'; ctx.lineWidth = 1; ctx.strokeRect(C.selection.x, C.selection.y, C.selection.w, C.selection.h);
      }
      if (C.stroke.length > 1) {
        ctx.beginPath();
        const s0 = screen(C.stroke[0]); ctx.moveTo(s0.x, s0.y);
        for (let i = 1; i < C.stroke.length; i++) { const s = screen(C.stroke[i]); ctx.lineTo(s.x, s.y); }
        ctx.strokeStyle = activeC; ctx.lineWidth = 2; ctx.stroke();
      }
    }

    // ── Pointer wiring: normal mode = canvas listeners; overlay = window capture listeners
    // that only swallow events which land on our hit regions (click-through elsewhere). ──
    function localOf(e) { const r = cv.getBoundingClientRect(); return P(e.clientX - r.left, e.clientY - r.top); }
    function modsOf(e) { return { alt: e.altKey, ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }; }
    let _ptrDown = false;
    cv.addEventListener('pointerdown', function(e) {
      if (C.overlay) return;
      cv.focus();
      e.preventDefault();
      _ptrDown = true;
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      pressed(localOf(e), e.button, modsOf(e));
    });
    cv.addEventListener('pointermove', function(e) { if (!C.overlay) motion(localOf(e), modsOf(e)); });
    cv.addEventListener('pointerup', function(e) { if (C.overlay || !_ptrDown) return; _ptrDown = false; released(); });
    cv.addEventListener('pointercancel', function() { if (_ptrDown) { _ptrDown = false; resetDrag(); } });
    cv.addEventListener('contextmenu', function(e) { e.preventDefault(); });
    cv.addEventListener('wheel', function(e) { if (C.overlay) return; e.preventDefault(); wheel(localOf(e), e.deltaY); }, { passive: false });

    let _ovActive = false, _ovSwallowUntil = 0;
    function _ovOurs(e) { return !!(e.target && e.target.closest && e.target.closest('#__wa_panel,#__wa_grid,.__wa_editor')); }
    function _ovWants(e) {
      if (!C.overlay || p.style.display === 'none' || _ovOurs(e)) return false;
      if (C.capture || C.drawing || C.pickGrid || e.altKey || e.ctrlKey || e.shiftKey || e.button === 1) return true;
      const pt = localOf(e);
      return hitRegions().some(function(a) { return rContains(a, pt); });
    }
    window.addEventListener('pointerdown', function(e) {
      if (!_ovWants(e)) {
        // Plain click on the game: original deselects objects on a click through empty space.
        if (C.overlay && p.style.display !== 'none' && !_ovOurs(e) && e.button === 0) deselectAt(localOf(e));
        return;
      }
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      _ovActive = true;
      _ovSwallowUntil = performance.now() + 400;
      cv.focus({ preventScroll: true });
      pressed(localOf(e), e.button, modsOf(e));
    }, true);
    window.addEventListener('pointermove', function(e) {
      if (!C.overlay) return;
      if (_ovActive) { e.preventDefault(); e.stopPropagation(); }
      motion(localOf(e), modsOf(e));
    }, true);
    window.addEventListener('pointerup', function(e) {
      if (!_ovActive) return;
      _ovActive = false;
      _ovSwallowUntil = performance.now() + 400;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      released();
    }, true);
    ['mousedown', 'mouseup', 'click', 'contextmenu'].forEach(function(t) {
      window.addEventListener(t, function(e) { if (_ovActive || performance.now() < _ovSwallowUntil) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } }, true);
    });
    window.addEventListener('wheel', function(e) {
      if (!C.overlay || p.style.display === 'none' || _ovOurs(e)) return;
      const pt = localOf(e);
      const act = C.active;
      if (!(C.capture || (act && act.outline.length && rContains(rInflate(box(act), 16), pt)))) return;
      e.preventDefault(); e.stopPropagation();
      wheel(pt, e.deltaY);
    }, { capture: true, passive: false });

    // ════════════════════════════════════════════════════════════════════════
    // MainWindow logic
    // ════════════════════════════════════════════════════════════════════════
    let tool = 'select', switching = false, drawingNumber = 0, furnitureSignature = '';
    let clientDirty = false, layerWaiting = false, layerDragging = false, movePaused = false, revisedMoves = null;
    let previewRevision = 0, roomGeneration = -1, layerSelection = '', layerDisplay = '0', updatingLayer = false;
    const scheduledMoves = new Map();
    const numbers = {};
    let previewTimer = null, settleTimer = null, progressReset = null, movementReset = null, moveTimer = null;
    let choices = [], invChoices = [], buyChoices = [];

    function showStatus(text) {
      const el = $('#__wa_status');
      el.textContent = text;
      el.style.display = text && ['Connected', 'Enter or reload a room'].indexOf(text) < 0 ? 'block' : 'none';
    }
    function bind(id, fn) { $(id).addEventListener('click', function() { try { fn(); } catch (e) { showStatus(e.message); } }); }
    function run(action) {
      if (Q.busy()) return Promise.resolve();
      return Promise.resolve().then(action).catch(function(e) { showStatus(e.message); }).finally(function() {
        finishMove();
        try { S.restorePreview(); } catch (e) { showStatus(e.message); }
        clientDirty = false;
        selectionChanged();
        if (hasLayerPreview()) requestPreview();
      });
    }

    function requestPreview() {
      clientDirty = true;
      if (!previewTimer) previewTimer = setTimeout(function() { previewTimer = null; clientPreview(); }, 100);
      clearTimeout(settleTimer);
      settleTimer = setTimeout(onSettle, 800);
    }
    function requestLayerPreview() {
      clientDirty = true; layerWaiting = true;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(onSettle, 800);
    }
    function onSettle() {
      settleTimer = null;
      if (interacting() || layerDragging) return;
      layerWaiting = false; clientDirty = true;
      clientPreview();
    }
    function gridPreviewOn() { return gridPanel.style.display !== 'none'; }
    function clientPreview() {
      if (!clientDirty || (Q.busy() && !Q.paused())) return;
      clientDirty = false;
      try {
        const drawingPreview = C.selectedDrawings.size > 0;
        if (!itemPreview() && !drawingPreview && !gridPreviewOn() && (layerWaiting || !hasLayerPreview())) { if (!layerWaiting) S.restorePreview(); return; }
        let moves;
        if (itemPreview()) moves = previewMoves();
        else if (gridPreviewOn()) moves = C.gridMoves;
        else if (drawingPreview) {
          const seen = new Set();
          moves = previewMoves().concat(layerWaiting ? [] : layerMoves()).filter(function(m) { if (seen.has(m.before.id)) return false; seen.add(m.before.id); return true; });
        } else moves = layerMoves();
        moves = moves.slice(0, PREVIEW_LIMIT + 1);
        if (!moves.length || moves.length > PREVIEW_LIMIT) S.restorePreview(); else S.preview(moves);
      } catch (e) { showStatus(e.message); }
    }

    function onDrawingSelected(item) { showDrawing(item); }
    function onEditStarted() {
      clearTimeout(moveTimer); moveTimer = null;
      movePaused = Q.pause() || movePaused;
      revisedMoves = null;
      if (movePaused) $('#__wa_mstat').textContent = 'Paused';
    }
    function onEditFinished(accepted) {
      const changes = accepted ? revisedMoves || selectedMoves() : null;
      revisedMoves = null;
      if (scheduledMoves.size) {
        if (changes) scheduleMoves(changes); else startMoveTimer();
        return;
      }
      if (!movePaused) return;
      movePaused = false;
      Q.resume(changes);
    }
    function onMoved(moves) {
      if (movePaused || scheduledMoves.size) revisedMoves = moves;
      else if (!Q.busy()) run(function() { return Q.apply(moves); });
    }
    function onDrawn(points) {
      let item = C.active;
      if (!item || item.tool !== 'draw' || item.contours.length) item = newDrawing('draw', false);
      item.shape = 'Freehand';
      const b = boundsOf([].concat.apply([], points));
      item.width = Math.max(1, b.w);
      item.origin = rCenter(b);
      item.contours = points;
      item.error = null;
      completeDrawing(item);
      showDrawing(item);
      layoutScene();
      C.drawing = true;
    }
    function onPatternResized(width) { const prev = switching; switching = true; setNum('__wa_width', Math.round(width * 10) / 10); switching = prev; }
    function onPatternRotated(angle) { const prev = switching; switching = true; setNum('__wa_angle', Math.round(angle * 10) / 10); switching = prev; }
    function onGridPicked(pt) {
      const room = S.room;
      if (!room) return;
      const anchor = grid.start || (room.items[0] && room.items[0].location) || { wx: 0, wy: 0, ox: 0, oy: 0, o: 'r' };
      grid.start = locate(room, pt, anchor, 0);
      setGridPick(false);
      refreshGrid();
    }

    function setNum(id, v) { numbers[id] = v; $('#' + id).value = String(v); $('#' + id).classList.remove('invalid'); }
    function numberInput(id, min, max, initial, integer) {
      numbers[id] = initial;
      const input = $('#' + id);
      input.title = min + ' to ' + max;
      input.addEventListener('input', function() {
        if (id === '__wa_count' && C.active && C.active.useAll) { input.classList.remove('invalid'); return; }
        const v = Number(input.value.replace(',', '.'));
        const valid = input.value.trim() !== '' && isFinite(v) && v >= min && v <= max && (!integer || v === Math.trunc(v));
        input.classList.toggle('invalid', !valid);
        if (!valid) return;
        numbers[id] = v;
        if (id === '__wa_step') C.step = v;
        else schedulePreview();
      });
      input.addEventListener('blur', function() { if (input.classList.contains('invalid')) { input.value = String(numbers[id]); input.classList.remove('invalid'); } });
    }

    function toggleSettings() {
      const before = cv.getBoundingClientRect();
      const anchor = P(before.left + screen(P(0, 0)).x, before.top + screen(P(0, 0)).y);
      $('#__wa_tools').classList.toggle('__wa_hide');
      const after = cv.getBoundingClientRect();
      sizeCanvas();
      const cur = P(after.left + screen(P(0, 0)).x, after.top + screen(P(0, 0)).y);
      C.center = add(C.center, mul(sub(cur, anchor), 1 / C.zoom));
      redraw();
    }

    function refresh() {
      const room = S.room;
      if (roomGeneration !== (room ? room.generation : -1)) {
        roomGeneration = room ? room.generation : -1;
        clearTimeout(moveTimer); moveTimer = null;
        scheduledMoves.clear(); revisedMoves = null; movePaused = false;
      }
      canvasRefresh();
      $('#__wa_roomt').textContent = room ? room.name + ' / ' + room.items.length + ' wall items' : S.status;
      if (!Q.busy()) showStatus(S.status);
      const groups = new Map();
      if (room) room.items.forEach(function(x) { const k = x.kind + '\u0000' + x.name; if (!groups.has(k)) groups.set(k, { kind: x.kind, name: x.name, count: 0 }); groups.get(k).count++; });
      choices = Array.from(groups.values()).sort(function(a, b) { return a.name.localeCompare(b.name); });
      const ig = new Map();
      invWallEntries().forEach(function(x) { if (!ig.has(x.kind)) ig.set(x.kind, { kind: x.kind, name: x.name, count: 0 }); ig.get(x.kind).count++; });
      invChoices = Array.from(ig.values()).sort(function(a, b) { return a.name.localeCompare(b.name); });
      buyChoices = catalogWallKinds().filter(function(c) { return !ig.has(c.kind); }).sort(function(a, b) { return a.name.localeCompare(b.name); });
      renderInventory();
      const signature = choices.concat(invChoices, buyChoices).map(function(x) { return x.kind + ':' + x.name + ':' + x.count; }).join('|');
      if (signature !== furnitureSignature) {
        furnitureSignature = signature;
        fillFurniture($('#__wa_furni'), false, true);
        fillFurniture($('#__wa_seltype'), true);
        layoutScene();
        refreshGridSources();
      }
      resetGridRoom();
      selectionChanged();
      if (Q.paused()) { clientDirty = true; clientPreview(); }
    }
    function fillFurniture(sel, placeholder, withInv) {
      const prev = sel.value;
      const opt = function(c) { return '<option value="' + _esc(c.kind) + '">' + _esc(c.name) + ' (' + c.count + ')</option>'; };
      const all = withInv ? invChoices.concat(choices, buyChoices) : choices;
      sel.innerHTML = (placeholder ? '<option value="">Furniture type</option>' : '') +
        (withInv && invChoices.length ? '<optgroup label="Place from inventory">' + invChoices.map(opt).join('') + '</optgroup>' : '') +
        (withInv ? '<optgroup label="Move, already in room">' : '') + choices.map(opt).join('') + (withInv ? '</optgroup>' : '') +
        (withInv && buyChoices.length ? '<optgroup label="Buy from catalogue">' + buyChoices.map(function(c) { return '<option value="' + _esc(c.kind) + '">' + _esc(c.name) + ' (buy)</option>'; }).join('') + '</optgroup>' : '');
      if (all.some(function(c) { return String(c.kind) === prev; })) sel.value = prev;
      else if (!placeholder && all.length) sel.value = String(all[0].kind);
    }
    function selKind(sel) { const v = sel.value; return v === '' ? null : /^(inv|room):/.test(v) ? v : Number(v); }
    function renderInventory() {
      const list = $('#__wa_invlist');
      if (!list) return;
      const total = invChoices.reduce(function(s, c) { return s + c.count; }, 0);
      $('#__wa_invcount').textContent = total + ' wall item' + (total === 1 ? '' : 's');
      list.innerHTML = invChoices.length ? invChoices.map(function(c) {
        return '<div class="__wa_invrow"><span>' + _esc(c.name) + '</span><b>' + c.count + '</b></div>';
      }).join('') : '<div class="__wa_hint">No wall furni in your inventory (or not loaded yet — press Refresh).</div>';
    }

    function selectionChanged() {
      $('#__wa_selcount').textContent = C.selectedDrawings.size
        ? C.selectedDrawings.size + ' ' + (C.selectedDrawings.size === 1 ? 'object' : 'objects')
        : C.selected.size + ' ' + (C.selected.size === 1 ? 'item' : 'items');
      $('#__wa_zoom').classList.toggle('on', C.zoom === 0.5);
      if (!Q.busy()) {
        $('#__wa_undo').disabled = !(scheduledMoves.size === 0 && Q.canUndo());
        $('#__wa_redo').disabled = !(scheduledMoves.size === 0 && Q.canRedo());
      }
      C.locked = Q.busy() && !Q.canRevise();
      const writable = !!(S.room && S.room.canEdit);
      const seltype = $('#__wa_seltype');
      const kinds = Array.from(new Set(chosen().map(function(x) { return x.kind; }))).slice(0, 2);
      if (kinds.length === 1 && selKind(seltype) !== kinds[0] && choices.some(function(c) { return c.kind === kinds[0]; })) seltype.value = String(kinds[0]);
      $('#__wa_selectall').disabled = Q.busy() || selKind(seltype) === null;
      const count = $('#__wa_count');
      count.disabled = !!(C.active && C.active.useAll);
      if (C.active && C.active.useAll && document.activeElement !== count) count.value = String(C.active.items.length);
      refreshLayer(writable);
      ['#__wa_left', '#__wa_right', '#__wa_up', '#__wa_down'].forEach(function(id) { $(id).disabled = !(writable && (C.selected.size > 0 || C.selectedDrawings.size > 0)); });
      $('#__wa_apply').disabled = !(Q.busy() || scheduledMoves.size > 0 || (writable && C.drawings.length > 0 &&
        // Inventory objects that are only short of furni stay clickable: Move buys the rest first.
        C.drawings.every(function(x) { return x.error === null && (isInvKind(x.kind) && x.contours.length > 0 || x.placementError === null && x.points.length > 0); })));
      $('#__wa_objactions').style.display = C.drawings.length ? 'flex' : 'none';
      $('#__wa_objects').style.display = C.drawings.length ? 'flex' : 'none';
      $('#__wa_pated').style.opacity = C.active ? '1' : '.45';
      $('#__wa_pated').style.pointerEvents = C.active ? '' : 'none';
      $('#__wa_dup').disabled = !(writable && C.active && C.drawings.indexOf(C.active) >= 0);
      $('#__wa_clearprev').disabled = !(writable && C.active);
      $('#__wa_objdel').disabled = !C.selectedDrawings.size;
      // objects list
      const list = $('#__wa_objlist');
      const sig = C.drawings.map(drawingLabel).join('\u0001');
      if (list.dataset.sig !== sig) {
        list.dataset.sig = sig;
        list.innerHTML = C.drawings.map(function(d, i) { return '<option value="' + i + '">' + _esc(drawingLabel(d)) + '</option>'; }).join('');
      }
      Array.from(list.options).forEach(function(o) { o.selected = C.selectedDrawings.has(C.drawings[+o.value]); });
      $('#__wa_align').style.display = C.overlay ? '' : 'none';
      $('#__wa_follow').style.display = C.overlay ? '' : 'none';
      $('#__wa_capture').style.display = C.overlay ? '' : 'none';
      $('#__wa_capture').classList.toggle('on', C.capture);
    }

    function panels() {
      p.querySelectorAll('[data-tool]').forEach(function(b) { b.classList.toggle('on', b.getAttribute('data-tool') === tool); });
      $('#__wa_selpanel').style.display = tool === 'select' ? 'flex' : 'none';
      $('#__wa_patpanel').style.display = tool !== 'select' ? 'flex' : 'none';
      $('#__wa_textpanel').style.display = tool === 'text' ? 'flex' : 'none';
      $('#__wa_svgpanel').style.display = tool === 'svg' ? 'flex' : 'none';
      $('#__wa_drawpanel').style.display = tool === 'draw' ? 'flex' : 'none';
      $('#__wa_frontwrap').style.display = tool !== 'select' ? 'flex' : 'none';
      $('#__wa_new').textContent = tool === 'text' ? 'New text' : tool === 'svg' ? 'New SVG' : 'New drawing';
    }
    function chooseTool(selected) {
      if (switching) return;
      endTextEdit(false);
      ++previewRevision;
      tool = selected;
      C.selectingItems = selected === 'select';
      if (tool === 'select') { C.drawing = false; selectDrawing(null); panels(); }
      else if (!C.active || C.active.tool !== tool) newDrawing(tool, true);
      else { panels(); C.drawing = tool === 'draw' && C.active.shape === 'Freehand'; }
      redraw();
    }
    function newDrawing(kind, generate) {
      let item;
      if (C.draft && C.draft.tool === kind) item = C.draft;
      else {
        item = Drawing(++drawingNumber, kind);
        item.kind = selKind($('#__wa_furni')) || 0;
        item.font = $('#__wa_font').value || 'Segoe UI';
        item.requestedCount = numbers.__wa_count;
        const last = C.drawings[C.drawings.length - 1];
        item.origin = last ? add(last.origin, P(24, 24)) : C.center;
      }
      C.selectingItems = false;
      beginDrawing(item);
      if (generate !== false) updatePreview(false);
      C.drawing = kind === 'draw' && item.shape === 'Freehand';
      return item;
    }
    function completeDrawing(item) {
      if (C.draft !== item || item.error !== null || !item.contours.some(function(c) { return c.length > 1; })) return;
      const prev = switching; switching = true;
      try { completeDrawingCanvas(); } finally { switching = prev; }
      showDrawing(item);
    }
    function duplicateDrawing() {
      if (Q.busy()) return;
      const sel = Array.from(C.selectedDrawings);
      if (!sel.length || sel.some(function(d) { return C.drawings.indexOf(d) < 0; })) return;
      updatePreview(false);
      const copies = sel.map(function(o) {
        const c = Drawing(++drawingNumber, o.tool);
        Object.assign(c, { kind: o.kind, text: o.text, font: o.font, svg: o.svg, shape: o.shape, width: o.width, rotation: o.rotation,
          requestedCount: o.requestedCount, useAll: o.useAll, contours: o.contours, origin: add(o.origin, P(24, 24)), error: o.error });
        return c;
      });
      copies.forEach(function(c) { C.drawings.push(c); });
      selectDrawings(copies);
      layoutScene();
    }
    function showDrawing(item) {
      if (switching) return;
      switching = true;
      ++previewRevision;
      if (item) {
        $('#__wa_all').checked = item.useAll;
        tool = item.tool;
        C.selectingItems = false;
        panels();
        $('#__wa_svg').value = item.svg;
        ensureFont(item.font);
        $('#__wa_font').value = item.font;
        if (choices.concat(invChoices, buyChoices).some(function(c) { return c.kind === item.kind; })) $('#__wa_furni').value = String(item.kind);
        $('#__wa_shape').value = item.shape;
        setNum('__wa_width', Math.round(item.width * 100) / 100);
        setNum('__wa_angle', Math.round(item.rotation * 100) / 100);
        setNum('__wa_count', item.requestedCount);
        C.drawing = false;
      }
      switching = false;
      selectionChanged();
      requestPreview();
    }
    function layoutScene() {
      const room = S.room;
      if (!room) return;
      layoutDrawings(C.drawings, room, C.active);
      requestPreview(); redraw();
      const item = C.active;
      if (item) $('#__wa_avail').textContent = item.error || item.placementError ||
        (item.items.length + ' items assigned to this object.' + (item.assignmentNote ? ' ' + item.assignmentNote : ''));
      selectionChanged();
    }
    function schedulePreview() {
      if (switching || tool === 'select' || !C.active) return;
      const revision = ++previewRevision;
      setTimeout(function() { if (revision === previewRevision && tool !== 'select') updatePreview(false); }, 120);
    }
    function updatePreview(reportErrors) {
      const item = C.active;
      if (!item) return;
      try {
        const k = selKind($('#__wa_furni'));
        if (k !== null) item.kind = k;
        if (!item.useAll) item.requestedCount = numbers.__wa_count;
        item.width = numbers.__wa_width;
        item.rotation = numbers.__wa_angle;
        item.svg = $('#__wa_svg').value;
        item.font = $('#__wa_font').value || 'Segoe UI';
        item.shape = $('#__wa_shape').value || 'Freehand';
        if (item.tool === 'text') item.contours = patternText(item.text, item.font);
        else if (item.tool === 'svg') item.contours = patternSvg(item.svg);
        else if (item.tool === 'draw' && item.shape !== 'Freehand') item.contours = patternShape(item.shape);
        item.error = null;
      } catch (e) {
        item.error = e.message;
        item.contours = [];
        if (reportErrors) showStatus(e.message);
      }
      completeDrawing(item);
      layoutScene();
    }
    function nudge(x, y) {
      const room = S.room;
      if (!room || !room.canEdit || (!C.selected.size && !C.selectedDrawings.size)) return;
      if (Q.busy() && !Q.canRevise()) return;
      if (Q.busy()) movePaused = Q.pause() || movePaused;
      const unit = 64 / room.plan.scale;
      const delta = P(x * C.step * unit, y * C.step * unit);
      if (C.selectedDrawings.size) {
        moveSelected(delta);
        if (movePaused || scheduledMoves.size) scheduleMoves(selectedMoves());
      } else scheduleMoves(transformChosen(function(pt) { return add(pt, delta); }));
    }
    function startMoveTimer() { clearTimeout(moveTimer); moveTimer = setTimeout(flushMoves, 1500); }
    function scheduleMoves(moves) {
      moves.forEach(function(m) { const prev = scheduledMoves.get(m.before.id); scheduledMoves.set(m.before.id, prev ? { before: prev.before, after: m.after } : m); });
      if (!scheduledMoves.size) return;
      clearTimeout(movementReset); clearTimeout(progressReset);
      revisePositions(moves);
      clientDirty = true; clientPreview();
      startMoveTimer();
      $('#__wa_mstat').textContent = movePaused ? 'Paused' : 'Waiting';
      selectionChanged();
    }
    function flushMoves() {
      clearTimeout(moveTimer); moveTimer = null;
      if (interacting() || !scheduledMoves.size) return;
      if (Q.busy() && !Q.canRevise()) { startMoveTimer(); return; }
      const moves = Array.from(scheduledMoves.values());
      scheduledMoves.clear();
      if (movePaused) { movePaused = false; Q.resume(moves); }
      else if (Q.busy()) { Q.pause(); Q.resume(moves); }
      else run(function() { return Q.apply(moves); });
    }
    function cancelMoves() {
      clearTimeout(moveTimer); moveTimer = null;
      scheduledMoves.clear(); movePaused = false; revisedMoves = null;
      Q.cancel();
      finishMove();
      try { S.restorePreview(); } catch (e) {}
      $('#__wa_mstat').textContent = '';
    }
    function layerValue() {
      const v = $('#__wa_layer').value;
      if (!/^\d+$/.test(v)) return null;
      const n = +v;
      return n <= (S.room ? S.room.plan.length : 0) ? n : null;
    }
    function refreshLayer(writable) {
      const items = C.selectedDrawings.size === 0 ? chosen() : [];
      const panel = $('#__wa_layerpanel');
      panel.style.display = items.length ? 'flex' : 'none';
      panel.style.opacity = writable ? '1' : '.5';
      panel.style.pointerEvents = writable ? '' : 'none';
      const selection = items.map(function(it) { return it.id + ':' + layerOf(it); }).join(';');
      if (selection === layerSelection) return;
      layerSelection = selection;
      updatingLayer = true;
      const slider = $('#__wa_layerslider');
      slider.max = String(S.room ? S.room.plan.length : 0);
      slider.value = String(items.length ? clamp(layerOf(items[0]), 0, +slider.max) : 0);
      const mixed = new Set(items.map(layerOf)).size > 1;
      layerDisplay = mixed ? '' : slider.value;
      $('#__wa_layer').value = layerDisplay;
      $('#__wa_layer').placeholder = mixed ? 'Mixed' : '';
      $('#__wa_layer').classList.remove('invalid');
      updatingLayer = false;
    }

    // Queue → UI
    Q.started.on(function(moves) { clearTimeout(movementReset); if (!Q.paused()) present(moves); beginMovement(moves); });
    Q.itemConfirmed.on(confirmMovement);
    Q.progress.on(function(text, count, total) {
      const running = Q.busy();
      if (!running && text.length && text !== 'Stopped') showStatus(text);
      clearTimeout(progressReset);
      $('#__wa_fillbar').style.width = (total > 0 ? clamp(count / total, 0, 1) * 100 : 0) + '%';
      $('#__wa_apply').title = running ? count + ' / ' + total + '. Click to stop.' : 'Move objects';
      C.movementText = Q.paused() ? 'Paused' : scheduledMoves.size ? 'Waiting' : total === 0 ? '' : (running ? 'Moving' : 'Moved') + ' ' + C.confirmed.size + ' / ' + total;
      $('#__wa_mstat').textContent = C.movementText;
      C.movementProgress = total > 0 ? C.confirmed.size / total : 0;
      redraw();
      if (!running) {
        progressReset = setTimeout(function() { if (!Q.busy()) $('#__wa_fillbar').style.width = '0'; }, 180);
        movementReset = setTimeout(function() { if (Q.busy()) return; clearMovement(); $('#__wa_mstat').textContent = ''; redraw(); }, 1400);
      }
      selectionChanged();
    });
    let _refreshQueued = false;
    let _refreshTimer = null;
    function _queueRefresh(ms) {
      clearTimeout(_refreshTimer);
      _refreshQueued = true;
      _refreshTimer = setTimeout(function() { _refreshQueued = false; refresh(); }, ms);
    }
    function _hidden() { return p.style.display === 'none' && gridPanel.style.display === 'none' && !Q.busy(); }
    // With the window closed it can wait until the room has loaded; opening it catches up at once.
    S.changed.on(function() { if (!_refreshQueued) _queueRefresh(_hidden() ? 1500 : 0); });

    // ── Wiring ──
    bind('#__wa_close', function() { p.style.display = 'none'; setOverlay(false); gridPanel.style.display = 'none'; try { S.restorePreview(); } catch (e) {} });
    bind('#__wa_settings', toggleSettings);
    bind('#__wa_min', function() { const m = $('#__wa_main'); const hide = m.style.display !== 'none'; m.style.display = hide ? 'none' : ''; p.style.height = hide ? 'auto' : ''; p.style.resize = hide ? 'none' : 'both'; });
    bind('#__wa_maxb', function() { p.classList.toggle('__wa_max'); redraw(); });
    bind('#__wa_zoom', function() { setZoom(C.zoom !== 0.5); });
    bind('#__wa_center', centerView);
    bind('#__wa_undo', function() { run(Q.undo); });
    bind('#__wa_redo', function() { run(Q.redo); });
    bind('#__wa_new', function() { newDrawing(tool, true); });
    bind('#__wa_dup', duplicateDrawing);
    bind('#__wa_clearprev', function() {
      if (Q.busy()) return;
      clearPattern(); layoutScene();
      C.drawing = tool === 'draw' && $('#__wa_shape').value === 'Freehand';
    });
    bind('#__wa_preview', function() { updatePreview(true); });
    bind('#__wa_buy', function() {
      if (Q.busy() || _placing) return;
      run(async function() {
        if (C.active) updatePreview(false);
        const need = drawingShortage();
        if (!need.size) { showStatus('Nothing missing: your inventory covers every object.'); return; }
        await buyShortage(need);
        layoutScene();
        showStatus('Bought. Press Move to place.');
      });
    });
    let _placing = false, _placeStop = false;
    bind('#__wa_apply', function() {
      if (_placing) { _placeStop = true; return; }
      if (Q.busy() || scheduledMoves.size) { cancelMoves(); return; }
      run(async function() {
        if (C.active) updatePreview(false);
        if (await buyShortage(drawingShortage())) await sleep(300);
        layoutScene();
        const invalid = C.drawings.find(function(x) { return x.error !== null || x.placementError !== null || !x.contours.length; });
        if (invalid) throw new Error(invalid.error || invalid.placementError || 'Finish or remove the empty drawing first.');
        const moves = patternMoves();
        if (!moves.length) throw new Error('Create a drawing first.');
        await applyMixed(moves);
      });
    });
    // How many of each inventory kind the drawings ask for beyond what you own ("All
    // available" objects ask for nothing extra).
    function drawingShortage() {
      const want = new Map(), have = new Map();
      C.drawings.forEach(function(d) {
        if (!isInvKind(d.kind) || d.error !== null || !d.contours.length || d.useAll) return;
        want.set(d.kind, (want.get(d.kind) || 0) + Math.max(1, d.requestedCount));
      });
      invWallEntries().forEach(function(e) { have.set(e.kind, (have.get(e.kind) || 0) + 1); });
      const need = new Map();
      want.forEach(function(n, k) { const m = n - (have.get(k) || 0); if (m > 0) need.set(k, m); });
      return need;
    }
    function gridShortage() {
      const k = selKind(g$('#__wa_gfurni'));
      if (!isInvKind(k)) return new Map();
      const have = invWallEntries().filter(function(e) { return e.kind === k; }).length;
      const want = grid.columns * grid.rows;
      return want > have ? new Map([[k, want - have]]) : new Map();
    }
    async function buyShortage(need) {
      if (!need.size) return false;
      _placing = true;
      try {
        await buyWall(need, function(text, n, total) { $('#__wa_mstat').textContent = text; showStatus(text); $('#__wa_fillbar').style.width = (total ? n / total * 100 : 0) + '%'; },
          function() { return _placeStop; });
      } finally { _placing = false; _placeStop = false; $('#__wa_fillbar').style.width = '0'; }
      furnitureSignature = '';
      refresh();
      return true;
    }
    // Inventory entries are placed first, room items then moved through the normal queue.
    // Placed items replace their virtual entries in the drawing so they can be moved after.
    async function applyMixed(moves) {
      const room = S.room;
      if (!room || !room.canEdit) throw new Error('You need building rights in this room.');
      const place = moves.filter(function(m) { return m.before.inv; }), move = moves.filter(function(m) { return !m.before.inv; });
      if (place.length) {
        _placing = true;
        try {
          const r = await placeWallItems(place, function(text, n, total) {
            $('#__wa_mstat').textContent = text;
            $('#__wa_fillbar').style.width = (total ? n / total * 100 : 0) + '%';
          }, function() { return _placeStop; });
          const byInv = new Map(r.done.map(function(e) { return [e.entry.invId, e]; }));
          C.drawings.forEach(function(d) {
            if (!d.items.some(function(it) { return it.inv; })) return;
            d.items = d.items.map(function(it) {
              const e = it.inv && byInv.get(it.invId);
              const st = /^inv:\d+:(.+)$/.exec(it.kind);
              return e ? { id: e.roomId, kind: roomKind(it.typeId, st ? st[1] : '0'), typeId: it.typeId, name: it.name, location: e.landed } : it;
            });
            if (d.items.every(function(it) { return !it.inv; })) d.kind = d.items.length ? d.items[0].kind : d.kind;
          });
          showStatus(r.done.length + ' / ' + place.length + ' placed from inventory' + (r.failed.length ? ', ' + r.failed.length + ' not confirmed (no rights, wall blocked or flood limit).' : '.'));
          $('#__wa_mstat').textContent = 'Placed ' + r.done.length + ' / ' + place.length;
        } finally {
          _placing = false; _placeStop = false;
          setTimeout(function() { $('#__wa_fillbar').style.width = '0'; }, 400);
        }
        await sleep(400);
        layoutScene();
      }
      if (move.length) { present(move); await Q.apply(move); }
    }
    bind('#__wa_opensvg', function() {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.svg,image/svg+xml';
      inp.onchange = function() {
        const f = inp.files && inp.files[0];
        if (!f) return;
        if (f.size > 4000000) { showStatus('The SVG is too large.'); return; }
        f.text().then(function(t) { $('#__wa_svg').value = t; schedulePreview(); });
      };
      inp.click();
    });
    bind('#__wa_left', function() { nudge(-1, 0); });
    bind('#__wa_right', function() { nudge(1, 0); });
    bind('#__wa_up', function() { nudge(0, -1); });
    bind('#__wa_down', function() { nudge(0, 1); });
    bind('#__wa_selectall', function() { const k = selKind($('#__wa_seltype')); if (!Q.busy() && k !== null) selectAll(k); });
    $('#__wa_seltype').addEventListener('change', selectionChanged);
    p.querySelectorAll('[data-tool]').forEach(function(b) { b.addEventListener('click', function() { chooseTool(b.getAttribute('data-tool')); }); });
    bind('#__wa_overlay', function() { setOverlay(!C.overlay); });
    bind('#__wa_capture', function() { C.capture = !C.capture; selectionChanged(); });
    $('#__wa_front').addEventListener('change', function() { C.front = $('#__wa_front').checked; requestPreview(); });
    const slider = $('#__wa_layerslider');
    slider.addEventListener('input', function() { if (!updatingLayer) { $('#__wa_layer').value = slider.value; onLayerInput(); } });
    slider.addEventListener('pointerdown', function() { layerDragging = true; clearTimeout(settleTimer); });
    slider.addEventListener('pointerup', function() { layerDragging = false; requestLayerPreview(); });
    $('#__wa_layer').addEventListener('input', onLayerInput);
    function onLayerInput() {
      const input = $('#__wa_layer');
      if (updatingLayer || input.value === layerDisplay) return;
      const v = layerValue();
      input.classList.toggle('invalid', v === null);
      if (v === null) return;
      layerDisplay = input.value;
      slider.value = String(v);
      if (!Q.busy() && S.room && S.room.canEdit) setLayer(v);
    }
    numberInput('__wa_step', 1, 64, 1, true);
    numberInput('__wa_width', 1, 10000, 300, false);
    numberInput('__wa_angle', -360, 360, 0, false);
    numberInput('__wa_count', 1, 20000, 50, true);
    $('#__wa_svg').addEventListener('input', schedulePreview);
    $('#__wa_furni').addEventListener('change', schedulePreview);
    $('#__wa_all').addEventListener('change', function() {
      const item = C.active;
      if (switching || !item) return;
      item.useAll = $('#__wa_all').checked;
      if (!item.useAll) setNum('__wa_count', item.requestedCount);
      updatePreview(false);
    });
    const FONTS = ['Segoe UI', 'Arial', 'Arial Black', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Georgia', 'Times New Roman', 'Courier New', 'Consolas', 'Impact', 'Comic Sans MS', 'Lucida Console', 'Palatino Linotype', 'Ubuntu'];
    function ensureFont(name) {
      const sel = $('#__wa_font');
      if (name && !Array.from(sel.options).some(function(o) { return o.value === name; })) sel.insertAdjacentHTML('beforeend', fontOption(name));
    }
    // Missing fonts stay listed (a saved drawing may use one) but are marked and disabled.
    function fontOption(f) {
      const ok = fontAvailable(f);
      return '<option value="' + _esc(f) + '" style="font-family:&quot;' + _esc(f) + '&quot;"' + (ok ? '' : ' disabled') + '>' + _esc(f) + (ok ? '' : ' (not installed)') + '</option>';
    }
    $('#__wa_font').innerHTML = FONTS.map(fontOption).join('');
    $('#__wa_font').value = FONTS.find(fontAvailable) || 'Arial';
    // Installed fonts too, where the browser exposes them (Local Font Access API).
    if (window.queryLocalFonts) $('#__wa_font').addEventListener('focus', function once() {
      $('#__wa_font').removeEventListener('focus', once);
      window.queryLocalFonts().then(function(list) {
        Array.from(new Set(list.map(function(f) { return f.family; }))).sort().forEach(ensureFont);
      }).catch(function() {});
    });
    $('#__wa_font').addEventListener('change', schedulePreview);
    $('#__wa_shape').value = 'Freehand';
    $('#__wa_shape').addEventListener('change', function() {
      if (switching) return;
      C.drawing = tool === 'draw' && $('#__wa_shape').value === 'Freehand';
      schedulePreview();
    });
    $('#__wa_objlist').addEventListener('change', function() {
      if (switching) return;
      const sel = Array.from($('#__wa_objlist').selectedOptions).map(function(o) { return C.drawings[+o.value]; }).filter(Boolean);
      selectDrawings(sel);
    });
    // Deleting an object only removes the drawing; furni already placed/moved stay where they are.
    function deleteObjects(all) {
      if (Q.busy() || _placing) return;
      endTextEdit(false);
      if (all) selectDrawings(C.drawings.slice());
      if (!C.selectedDrawings.size) return;
      clearPattern();
      layoutScene();
      C.drawing = tool === 'draw' && $('#__wa_shape').value === 'Freehand';
    }
    bind('#__wa_objdel', function() { deleteObjects(false); });
    bind('#__wa_objdelall', function() { if (C.drawings.length && confirm('Delete all ' + C.drawings.length + ' objects?')) deleteObjects(true); });
    $('#__wa_objlist').addEventListener('keydown', function(e) {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      e.preventDefault(); e.stopPropagation();
      deleteObjects(false);
    });
    $('#__wa_objlist').addEventListener('dblclick', function() { if (C.active && C.active.tool === 'text') beginTextEdit(C.active); });

    // Keys only while focus is in the canvas or the panel (not while typing in a field).
    document.addEventListener('keydown', function(e) {
      if (p.style.display === 'none') return;
      const ae = document.activeElement;
      const inside = ae === cv || (ae && ae.closest && ae.closest('#__wa_panel')) || (C.overlay && _ovActive);
      if (!inside) return;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key === '0') setZoom(false);
      else if (ctrl && (e.key === 'a' || e.key === 'A')) {
        if (C.selectingItems) { const k = selKind($('#__wa_seltype')); selectAll(k === null ? undefined : k); }
        else if (C.drawings.length) selectDrawings(C.drawings.slice());
      } else if (ctrl && (e.key === 'z' || e.key === 'Z')) run(Q.undo);
      else if (ctrl && (e.key === 'y' || e.key === 'Y')) run(Q.redo);
      else if (e.key === 'Escape') { cancelMoves(); cancelEdit(); C.capture = false; selectionChanged(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && C.active) { clearPattern(); layoutScene(); }
      else if (e.key.indexOf('Arrow') === 0) nudge(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0);
      else return;
      e.preventDefault(); e.stopPropagation();
    }, true);

    // ── Overlay (click-through) ──
    let _follow = false;
    function setOverlay(on) {
      C.overlay = !!on;
      $('#__wa_overlay').classList.toggle('on', C.overlay);
      ov.style.display = C.overlay ? '' : 'none';
      if (C.overlay) ov.appendChild(host); else $('#__wa_area').insertBefore(host, $('#__wa_area').firstChild);
      $('#__wa_ovnote').style.display = C.overlay ? 'flex' : 'none';
      if (!C.overlay) { C.capture = false; _follow = false; $('#__wa_follow').classList.remove('on'); }
      else if (window.RoomEngine) { alignToRoom(true); }
      redraw();
    }
    // Fit screen = s·world + t across every visible wall item, using the room engine's own
    // on-screen anchor for each one; zoom/center fall straight out of s and t.
    function alignToRoom(quiet) {
      const E = window.RoomEngine, room = S.room;
      if (!E || typeof E.getRoomObjectScreenLocation !== 'function') { if (!quiet) showStatus('Room engine not detected — pan the overlay by hand (middle mouse).'); return false; }
      if (!room || !room.items.length) { if (!quiet) showStatus('Alignment needs at least one wall item in the room.'); return false; }
      const rid = (E.activeRoomId != null && E.activeRoomId !== -1) ? E.activeRoomId : room.id;
      const canvases = Array.from(document.querySelectorAll('canvas')).filter(function(c) { return c !== cv; });
      let best = null, area = 0;
      canvases.forEach(function(c) { const r = c.getBoundingClientRect(); if (r.width * r.height > area) { area = r.width * r.height; best = r; } });
      if (!best) return false;
      const dpr = window.devicePixelRatio || 1;
      const pairs = [];
      const step = Math.max(1, Math.floor(room.items.length / 200));
      for (let i = 0; i < room.items.length; i += step) {
        const it = room.items[i];
        let q = null;
        try { q = E.getRoomObjectScreenLocation(rid, it.id, WALL_CATEGORY, ROOM_CANVAS_ID); } catch (e) {}
        if (!q || !isFinite(q.x) || !isFinite(q.y)) continue;
        pairs.push({ w: project(room, it.location), s: P(best.left + q.x / dpr, best.top + q.y / dpr) });
      }
      if (!pairs.length) { if (!quiet) showStatus('Room engine returned no wall item positions yet.'); return false; }
      const mw = P(0, 0), ms = P(0, 0);
      pairs.forEach(function(x) { mw.x += x.w.x; mw.y += x.w.y; ms.x += x.s.x; ms.y += x.s.y; });
      mw.x /= pairs.length; mw.y /= pairs.length; ms.x /= pairs.length; ms.y /= pairs.length;
      let num = 0, den = 0;
      pairs.forEach(function(x) { const a = sub(x.w, mw), b = sub(x.s, ms); num += a.x * b.x + a.y * b.y; den += a.x * a.x + a.y * a.y; });
      let s = den > 1 ? num / den : C.zoom;
      if (!isFinite(s) || s <= 0.05 || s > 8) s = C.zoom;
      // Nitro only renders at 1× or ½×; snap so rounding noise doesn't drift the overlay.
      if (Math.abs(s - 1) < 0.08) s = 1; else if (Math.abs(s - 0.5) < 0.05) s = 0.5;
      const t = sub(ms, mul(mw, s));
      const r = cv.getBoundingClientRect();
      C.zoom = s;
      C.center = P((r.left + r.width / 2 - t.x) / s, (r.top + r.height / 2 - t.y) / s);
      redraw();
      return true;
    }
    bind('#__wa_align', function() { if (alignToRoom(false)) showStatus(''); });
    bind('#__wa_follow', function() { _follow = !_follow; $('#__wa_follow').classList.toggle('on', _follow); if (_follow) alignToRoom(false); });
    let _followAt = 0;
    (function followLoop() {
      requestAnimationFrame(followLoop);
      const now = performance.now();
      if (now - _followAt < 100) return;
      _followAt = now;
      if (C.overlay && _follow && !interacting() && p.style.display !== 'none') {
        const z = C.zoom, c = C.center;
        if (alignToRoom(true) && (z !== C.zoom || Math.abs(c.x - C.center.x) > 0.01 || Math.abs(c.y - C.center.y) > 0.01)) redraw();
      }
    })();
    window.addEventListener('resize', redraw);
    if (window.ResizeObserver) new ResizeObserver(function() { redraw(); }).observe(p);

    // ════════════════════════════════════════════════════════════════════════
    // Inline text editor (MainWindow.Text.cs)
    // ════════════════════════════════════════════════════════════════════════
    let _editedText = null, _origText = '', _origWidth = 0, _origOrigin = P(0, 0), _textAnchor = P(0, 0), _textScale = 1, _updatingEditor = false;
    let _editorArea = rect(0, 0, 0, 0);
    function textBounds(item) { return boundsOf([].concat.apply([], item.contours)); }
    function rotateVec(v, angle) { const r = angle * Math.PI / 180; return P(v.x * Math.cos(r) - v.y * Math.sin(r), v.x * Math.sin(r) + v.y * Math.cos(r)); }
    function beginTextEdit(item) {
      if (Q.busy() || item.tool !== 'text') return;
      if (_editedText === item) { editor.focus(); return; }
      endTextEdit(false);
      selectDrawing(item);
      _editedText = item;
      _origText = item.text; _origWidth = item.width; _origOrigin = item.origin;
      const ink = textBounds(item);
      _textScale = item.width / Math.max(1, ink.w);
      _textAnchor = sub(item.origin, rotateVec(mul(rCenter(ink), _textScale), item.rotation));
      _updatingEditor = true; editor.value = item.text; _updatingEditor = false;
      editor.style.display = 'block';
      C.editingText = item;
      positionTextEditor();
      redraw();
      setTimeout(function() { if (_editedText !== item) return; editor.focus(); editor.selectionStart = editor.selectionEnd = editor.value.length; }, 0);
    }
    function endTextEdit(cancel) {
      const item = _editedText;
      if (!item) return;
      _editedText = null;
      C.editingText = null;
      editor.style.display = 'none';
      _editorArea = rect(0, 0, 0, 0);
      if (cancel) {
        item.text = _origText; item.width = _origWidth; item.origin = _origOrigin;
        setTextWidth(item.width);
        rebuildText(item);
      }
      redraw();
    }
    function setTextWidth(w) { const prev = switching; switching = true; setNum('__wa_width', Math.round(w * 100) / 100); switching = prev; }
    function rebuildText(item) {
      try { item.contours = patternText(item.text, item.font); item.error = null; }
      catch (e) { item.contours = []; item.error = e.message; }
      if (_editedText === item) {
        const ink = textBounds(item);
        item.width = Math.max(1, ink.w * _textScale);
        item.origin = add(_textAnchor, rotateVec(mul(rCenter(ink), _textScale), item.rotation));
        setTextWidth(item.width);
      }
      layoutScene();
    }
    function positionTextEditor() {
      const item = _editedText;
      if (!item) return;
      if (C.drawings.indexOf(item) < 0) { endTextEdit(false); return; }
      const m = textMetrics(item.text || ' ', item.font);
      const scale = _textScale * C.zoom;
      const width = Math.max(24, m.width * scale + 14);
      const height = Math.max(26, m.height * scale + 12);
      const topLeft = sub(screen(_textAnchor), rotateVec(P(6, 6), item.rotation));
      const center = add(topLeft, rotateVec(P(width / 2, height / 2), item.rotation));
      editor.style.fontFamily = '"' + item.font + '"';
      editor.style.fontSize = Math.max(1, 100 * scale) + 'px';
      editor.style.lineHeight = (120 * scale) + 'px';
      editor.style.width = width + 'px';
      editor.style.height = height + 'px';
      editor.style.left = (center.x - width / 2) + 'px';
      editor.style.top = (center.y - height / 2) + 'px';
      editor.style.transform = 'rotate(' + item.rotation + 'deg)';
      const r = item.rotation * Math.PI / 180;
      const hx = (Math.abs(Math.cos(r)) * width + Math.abs(Math.sin(r)) * height) / 2;
      const hy = (Math.abs(Math.sin(r)) * width + Math.abs(Math.cos(r)) * height) / 2;
      _editorArea = rect(center.x - hx, center.y - hy, hx * 2, hy * 2);
    }
    editor.addEventListener('input', function() {
      if (_updatingEditor || !_editedText) return;
      _editedText.text = editor.value;
      rebuildText(_editedText);
    });
    editor.addEventListener('blur', function() { endTextEdit(false); });
    editor.addEventListener('keydown', function(e) {
      e.stopPropagation();
      if (e.key === 'Escape') { endTextEdit(true); cv.focus(); e.preventDefault(); }
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { endTextEdit(false); cv.focus(); e.preventDefault(); }
    });
    // Border (or Alt) drag on the editor moves the text object instead of selecting text.
    editor.addEventListener('pointerdown', function(e) {
      const item = _editedText;
      if (!item || e.button !== 0) return;
      const r = editor.getBoundingClientRect();
      const lx = e.clientX - r.left, ly = e.clientY - r.top;
      const onBorder = lx < 7 || ly < 7 || lx > r.width - 7 || ly > r.height - 7;
      if (!onBorder && !e.altKey) return;
      e.preventDefault(); e.stopPropagation();
      endTextEdit(false);
      cv.focus();
      dragDrawing(item, localOf(e));
      if (C.overlay) _ovActive = true;
      else { _ptrDown = true; try { cv.setPointerCapture(e.pointerId); } catch (_) {} }
    });
    editor.addEventListener('pointermove', function(e) {
      const r = editor.getBoundingClientRect();
      const lx = e.clientX - r.left, ly = e.clientY - r.top;
      editor.style.cursor = (lx < 7 || ly < 7 || lx > r.width - 7 || ly > r.height - 7) ? 'move' : 'text';
    });

    // ════════════════════════════════════════════════════════════════════════
    // Grid alignment window (MainWindow.Grid.cs + GridView.axaml)
    // ════════════════════════════════════════════════════════════════════════
    let grid = WallGrid(), gridLoading = false, gridAscending = true, gridGeneration = -1, gridRoom = -1;
    const gridPanel = document.createElement('div');
    [p, gridPanel].forEach(function(e) {
      new MutationObserver(function() { if (_refreshQueued && !_hidden()) _queueRefresh(0); }).observe(e, { attributes: true, attributeFilter: ['style'] });
    });
    gridPanel.id = '__wa_grid';
    gridPanel.className = '__wa_panel_in';
    const spin = function(id, label, value) {
      return '<div class="__wa_spin"><span>' + label + '</span><button class="__wa_btn" id="' + id + '_less" title="Decrease">&minus;</button>' +
        '<input type="text" id="' + id + '" value="' + value + '"><button class="__wa_btn" id="' + id + '_more" title="Increase">+</button></div>';
    };
    gridPanel.innerHTML =
      '<div class="__wa_wrap">' +
        '<div class="__wa_hdr" id="__wa_ghdr"><span class="__wa_eyebrow">Gheloo</span><span class="__wa_title" style="flex:1">Grid alignment</span><span class="__wa_x" id="__wa_gclose">&times;</span></div>' +
        '<div class="__wa_gbody">' +
          '<div class="__wa_gcol">' +
            '<div class="__wa_row"><select id="__wa_gfurni" style="flex:1"></select><button class="__wa_btn" id="__wa_gimport">Add type</button></div>' +
            '<button class="__wa_btn" id="__wa_gfromsel">Use selection</button>' +
            '<select id="__wa_ggroups"><option value="">Detected ID groups</option></select>' +
            '<textarea id="__wa_gids" rows="6" placeholder="Furniture IDs, one per line"></textarea>' +
            '<div class="__wa_row"><button class="__wa_btn" id="__wa_gcapture" style="flex:1" title="Add every wall item you place or move in-game">Capture IDs</button><button class="__wa_btn" id="__wa_gsort" style="flex:1">Sort IDs</button></div>' +
            '<div class="__wa_lbl">Cells</div>' +
            '<select id="__wa_gcells" size="6"></select>' +
            '<div class="__wa_row"><input type="text" id="__wa_gccol" value="0" title="Selected cell column"><input type="text" id="__wa_gcrow" value="0" title="Selected cell row"><button class="__wa_btn" id="__wa_gsetcell">Set cell</button></div>' +
          '</div>' +
          '<div class="__wa_gcol">' +
            spin('__wa_gcols', 'Columns', 5) + spin('__wa_grows', 'Rows', 5) + spin('__wa_gsx', 'Spacing X', 8) +
            spin('__wa_gsy', 'Spacing Y', 8) + spin('__wa_goff', 'Column slope', 0) + spin('__wa_glayer', 'Layer', 0) +
            '<div class="__wa_row"><button class="__wa_btn" id="__wa_gpick" style="flex:1" title="Click the canvas, or drag a wall item in-game (that move is blocked and used as the start)">Pick start</button><button class="__wa_btn" id="__wa_grotate" style="flex:1">Turn furniture</button></div>' +
            '<div class="__wa_nudge">' +
              '<input type="text" id="__wa_gstep" value="1" title="Movement step">' +
              '<button class="__wa_btn" id="__wa_gup" title="Move grid up">&uarr;</button><span></span>' +
              '<button class="__wa_btn" id="__wa_gleft" title="Move grid left">&larr;</button>' +
              '<button class="__wa_btn" id="__wa_gdown" title="Move grid down">&darr;</button>' +
              '<button class="__wa_btn" id="__wa_gright" title="Move grid right">&rarr;</button>' +
            '</div>' +
            '<div class="__wa_hint" id="__wa_ginfo">Add furniture or use the current selection.</div>' +
            '<div class="__wa_row"><button class="__wa_btn" id="__wa_gload" style="flex:1">Load</button><button class="__wa_btn" id="__wa_gsave" style="flex:1">Save</button><button class="__wa_btn" id="__wa_gclear" style="flex:1">Clear</button></div>' +
            '<button class="__wa_btn primary" id="__wa_gapply">Apply grid</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(gridPanel);
    gridPanel.style.display = 'none';
    window.__ghk_makeDraggable(gridPanel, gridPanel.querySelector('#__wa_ghdr'), '__ghk_wa_grid_pos', function(e) { return e.target.id === '__wa_gclose'; });
    const g$ = function(sel) { return gridPanel.querySelector(sel); };
    const GRID_FIELDS = [['__wa_gcols', 'columns'], ['__wa_grows', 'rows'], ['__wa_gsx', 'spacingX'], ['__wa_gsy', 'spacingY'], ['__wa_goff', 'slope'], ['__wa_glayer', 'layer']];
    let gridCapture = false;

    function gbind(id, fn) { g$(id).addEventListener('click', function() { try { fn(); } catch (e) { gridError(e.message); } }); }
    function setGridPick(on) {
      C.pickGrid = !!on; S.pickStart = C.pickGrid;
      g$('#__wa_gpick').classList.toggle('on', C.pickGrid);
      redraw();
    }
    function setGridCapture(on) { gridCapture = !!on; g$('#__wa_gcapture').classList.toggle('on', gridCapture); }
    function showGrid(show) {
      gridPanel.style.display = show ? '' : 'none';
      if (!show) { setGridPick(false); setGridCapture(false); }
      else if (window.__ghk_bringToFront) window.__ghk_bringToFront(gridPanel);
      refreshGrid();
    }
    bind('#__wa_gridbtn', function() { showGrid(true); });
    bind('#__wa_invrefresh', function() { requestInventory(); $('#__wa_invcount').textContent = 'loading…'; });
    $('#__wa_placeo').addEventListener('change', function() { C.placeO = $('#__wa_placeo').value; requestPreview(); layoutScene(); refreshGrid(); });
    INV.changed.on(function() { furnitureSignature = ''; refresh(); });
    gbind('#__wa_gclose', function() { showGrid(false); });
    gbind('#__wa_gup', function() { shiftGrid(0, -1); });
    gbind('#__wa_gdown', function() { shiftGrid(0, 1); });
    gbind('#__wa_gleft', function() { shiftGrid(-1, 0); });
    gbind('#__wa_gright', function() { shiftGrid(1, 0); });
    GRID_FIELDS.forEach(function(f) {
      g$('#' + f[0]).addEventListener('input', function() { if (!gridLoading) readGrid(); });
      gbind('#' + f[0] + '_less', function() { adjustGrid(f[0], -1); });
      gbind('#' + f[0] + '_more', function() { adjustGrid(f[0], 1); });
    });
    g$('#__wa_gids').addEventListener('input', function() {
      if (gridLoading || !S.room) return;
      try { gridAssign(grid, parseIds(g$('#__wa_gids').value), S.room); writeGrid(true); } catch (e) { gridError(e.message); }
    });
    gbind('#__wa_gimport', function() {
      const room = S.room, k = selKind(g$('#__wa_gfurni'));
      if (!room || k === null) return;
      const src = isInvKind(k) ? invWallEntries() : room.items;
      gridAssign(grid, src.filter(function(x) { return x.kind === k; }).sort(function(a, b) { return a.id - b.id; }).map(function(x) { return x.id; }), room);
      // Inventory-only grids have no item to take the start from: use the chosen wall side.
      if (!grid.start) grid.start = refLoc(room);
      writeGrid();
    });
    gbind('#__wa_gfromsel', function() { if (!S.room) return; gridAssign(grid, chosen().map(function(x) { return x.id; }), S.room); writeGrid(); });
    gbind('#__wa_gsort', function() {
      if (!S.room) return;
      const ids = grid.cells.map(function(c) { return c.id; }).sort(function(a, b) { return gridAscending ? a - b : b - a; });
      gridAssign(grid, ids, S.room);
      gridAscending = !gridAscending;
      writeGrid();
    });
    gbind('#__wa_grotate', function() { gridTurn(grid); refreshGrid(); });
    gbind('#__wa_gclear', function() { grid = WallGrid(); writeGrid(); });
    gbind('#__wa_gapply', function() {
      run(async function() {
        if (!S.room) return;
        setGridCapture(false);
        // Inventory grid short of furni: buy the rest, then refill the cells from the inventory.
        if (await buyShortage(gridShortage())) {
          const k = selKind(g$('#__wa_gfurni')), start = grid.start;
          gridAssign(grid, invWallEntries().filter(function(x) { return x.kind === k; }).sort(function(a, b) { return a.id - b.id; }).map(function(x) { return x.id; }), S.room);
          grid.start = start;
          writeGrid();
        }
        await applyMixed(gridMoves(grid, S.room));
        // Placed cells now exist in the room: swap their virtual ids for the real ones.
        grid.cells = grid.cells.filter(function(c) { return c.id > 0 || invWallEntries().some(function(e) { return e.id === c.id; }); });
        writeGrid();
      });
    });
    gbind('#__wa_gsetcell', function() {
      const idx = g$('#__wa_gcells').selectedIndex;
      if (idx < 0) return;
      const cells = displayCells();
      const cell = cells[idx];
      const column = +g$('#__wa_gccol').value, row = +g$('#__wa_gcrow').value;
      if (!/^\d+$/.test(g$('#__wa_gccol').value) || column >= grid.columns || !/^\d+$/.test(g$('#__wa_gcrow').value) || row >= grid.rows) { gridError('Choose a cell inside the grid.'); return; }
      if (!grid.customCells) grid.cells = grid.cells.map(function(x, i) { return Object.assign({}, x, { column: i % grid.columns, row: Math.floor(i / grid.columns) }); });
      grid.customCells = true;
      const at = grid.cells.findIndex(function(x) { return x.id === cell.id; });
      grid.cells[at] = Object.assign({}, cell, { column: column, row: row });
      refreshGrid();
    });
    g$('#__wa_gcells').addEventListener('change', function() {
      const cell = displayCells()[g$('#__wa_gcells').selectedIndex];
      if (!cell) return;
      g$('#__wa_gccol').value = cell.column; g$('#__wa_gcrow').value = cell.row;
    });
    g$('#__wa_ggroups').addEventListener('change', function() {
      const room = S.room, v = g$('#__wa_ggroups').value;
      if (gridLoading || !room || v === '') return;
      const group = gridGroups(room)[+v];
      if (!group) return;
      gridAssign(grid, group.ids, room);
      writeGrid();
    });
    gbind('#__wa_gpick', function() { setGridPick(!C.pickGrid); });
    gbind('#__wa_gcapture', function() { setGridCapture(!gridCapture); });
    gbind('#__wa_gsave', function() {
      if (!S.room) return;
      const blob = new Blob([gridSave(grid, S.room)], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'grid.txt';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function() { URL.revokeObjectURL(a.href); }, 2000);
    });
    gbind('#__wa_gload', function() {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.txt,text/plain';
      inp.onchange = function() {
        const f = inp.files && inp.files[0];
        const room = S.room;
        if (!f || !room) return;
        if (f.size > 4000000) { gridError('The grid file is too large.'); return; }
        f.text().then(function(t) {
          try {
            const loaded = gridLoad(t, room);
            if (!S.room || S.room.generation !== room.generation) throw new Error('The room changed while loading the grid.');
            grid = loaded; writeGrid();
          } catch (e) { gridError(e.message); }
        });
      };
      inp.click();
    });
    gridPanel.addEventListener('keydown', function(e) {
      if (e.target.closest('input,textarea,select')) return;
      if (e.key.indexOf('Arrow') !== 0) return;
      shiftGrid(e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0);
      e.preventDefault(); e.stopPropagation();
    }, true);

    S.itemChanged.on(function(item) {
      if (Q.busy() || !gridCapture || !S.room || !item || grid.cells.some(function(c) { return c.id === item.id; })) return;
      gridAssign(grid, grid.cells.map(function(c) { return c.id; }).concat([item.id]), S.room);
      writeGrid();
    });
    S.startPicked.on(function(loc) { grid.start = loc; setGridPick(false); refreshGrid(); });

    function shiftGrid(x, y) {
      if (Q.busy() || !S.room) return;
      const step = +g$('#__wa_gstep').value;
      if (!/^\d+$/.test(g$('#__wa_gstep').value) || step < 1 || step > 9999) { gridError('Choose a step between 1 and 9999.'); return; }
      gridShift(grid, S.room, x * step, y * step);
      refreshGrid();
    }
    function adjustGrid(id, delta) {
      if (Q.busy()) return;
      const input = g$('#' + id);
      if (!/^-?\d+$/.test(input.value)) { gridError('Enter a whole number first.'); return; }
      const min = id === '__wa_goff' || id === '__wa_glayer' ? -9999 : 1;
      const max = id === '__wa_gcols' ? Math.floor(20000 / Math.max(1, grid.rows)) : id === '__wa_grows' ? Math.floor(20000 / Math.max(1, grid.columns)) : 9999;
      input.value = String(clamp(+input.value + delta, min, max));
      readGrid();
    }
    function resetGridRoom() {
      const room = S.room;
      if (gridGeneration === (room ? room.generation : -1) && gridRoom === (room ? room.id : -1)) return;
      gridGeneration = room ? room.generation : -1;
      gridRoom = room ? room.id : -1;
      grid = WallGrid();
      setGridCapture(false); setGridPick(false);
      writeGrid();
    }
    function refreshGridSources() {
      gridLoading = true;
      try {
        fillFurniture(g$('#__wa_gfurni'), false, true);
        const groups = S.room ? gridGroups(S.room) : [];
        g$('#__wa_ggroups').innerHTML = '<option value="">Detected ID groups</option>' + groups.map(function(gr, i) { return '<option value="' + i + '">' + _esc(gr.name) + '</option>'; }).join('');
      } finally { gridLoading = false; }
    }
    function readGrid() {
      const values = {};
      for (const f of GRID_FIELDS) {
        const input = g$('#' + f[0]);
        const valid = /^-?\d+$/.test(input.value);
        input.classList.toggle('invalid', !valid);
        if (!valid) { gridError('Enter whole numbers for the grid settings.'); return; }
        values[f[1]] = +input.value;
      }
      if (values.columns < 1 || values.rows < 1 || values.columns * values.rows > 20000 || values.spacingX < 1 || values.spacingX > 9999 ||
        values.spacingY < 1 || values.spacingY > 9999 || Math.abs(values.slope) > 9999 || Math.abs(values.layer) > 9999) { gridError('Check the grid dimensions, spacing and layer.'); return; }
      if (GRID_FIELDS.every(function(f) { return grid[f[1]] === values[f[1]]; })) return;
      GRID_FIELDS.forEach(function(f) { grid[f[1]] = values[f[1]]; });
      refreshGrid();
    }
    function writeGrid(keepIds) {
      gridLoading = true;
      try {
        GRID_FIELDS.forEach(function(f) { g$('#' + f[0]).value = String(grid[f[1]]); g$('#' + f[0]).classList.remove('invalid'); });
        if (!keepIds) g$('#__wa_gids').value = grid.cells.map(function(c) { return c.id; }).join('\n');
      } finally { gridLoading = false; }
      refreshGrid();
    }
    function displayCells() {
      return grid.cells.map(function(x, i) { return grid.customCells ? x : Object.assign({}, x, { column: i % grid.columns, row: Math.floor(i / grid.columns) }); });
    }
    function refreshGrid() {
      try {
        const room = S.room;
        const moves = room ? gridMoves(grid, room) : [];
        C.gridMoves = gridPreviewOn() ? moves : [];
        const cells = displayCells();
        const list = g$('#__wa_gcells');
        const sig = cells.map(function(c) { return c.id + ':' + c.column + ':' + c.row; }).join(',');
        if (list.dataset.sig !== sig) {
          const sel = list.selectedIndex >= 0 && list.dataset.ids ? list.dataset.ids.split(',')[list.selectedIndex] : null;
          list.dataset.sig = sig;
          list.dataset.ids = cells.map(function(c) { return c.id; }).join(',');
          list.innerHTML = cells.map(function(c) { return '<option>' + c.id + '   [' + c.column + ', ' + c.row + ']</option>'; }).join('');
          const idx = sel === null ? -1 : cells.findIndex(function(c) { return String(c.id) === sel; });
          list.selectedIndex = idx;
        }
        g$('#__wa_ginfo').textContent = moves.length ? moves.length + ' items in this grid.' : 'Add furniture or use the current selection.';
        g$('#__wa_gapply').disabled = !(room && room.canEdit && !Q.busy() && moves.length > 0);
        requestPreview();
        redraw();
      } catch (e) { gridError(e.message); }
    }
    function gridError(message) {
      C.gridMoves = [];
      redraw();
      g$('#__wa_ginfo').textContent = message;
      g$('#__wa_gapply').disabled = true;
    }

    panels();
    refresh();
    // Opened from the Gheloo menu (showPanelById just flips display) — refresh + center then,
    // not on every style write (dragging the panel rewrites left/top constantly).
    let _shown = false;
    new MutationObserver(function() {
      const shown = p.style.display !== 'none';
      if (shown && !_shown) { refresh(); centerView(); if (!window.Inventory || !window.Inventory.loaded) requestInventory(); }
      _shown = shown;
    }).observe(p, { attributes: true, attributeFilter: ['style'] });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  } else {
    window.__ghk_ready(init);
  }
})();

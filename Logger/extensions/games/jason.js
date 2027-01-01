(function() {
  if (document.getElementById('__js')) return;

  // Jason (Leet Hotel) — one main room with 5 teleporters leading into 15 separate rooms;
  // after 3 minutes the taggers are let loose. This panel knows which room each teleporter
  // leads to and how many people are in that room, and floats that count above the
  // teleporter furni itself so you can pick the quiet one without opening anything.
  //
  // Teleporters are keyed by tile (x,y), never by item id — this hotel's furni ids shift on
  // room reload/relog while positions don't. A teleporter's destination is either set by
  // hand (dropdown in the panel) or learned: a UseFurniture/EnterOneWayDoor on it followed by
  // RoomReady in a different room fills it in, unless you already set it manually.
  //
  // Discovery: while Recording is on, every furni use, room change (with the tile/furni that
  // caused it and the packets around it) and each room's tele-looking furni is traced and
  // can be exported as JSON. That export is what HARDCODED below gets filled in from.
  //
  // Counting people: the room you're in is counted live off window.Room.users (real users
  // only, minus yourself). Every other room comes from the navigator, same idea as
  // marktplaats.js's GetMarketplaceOffers poll: send the search ourselves, read the reply,
  // the native UI never opens. One owner search ("Death" owns every Jason room) returns all
  // rooms with name, id and userCount in a single packet. Our own polls are kept out of the
  // Packet Logger via window.__ghk_logHideFilters; searches you do by hand still show.
  //
  // This hotel's NewNavigatorSearch shape differs from stock Nitro (room-deleter.js found
  // that out the hard way), so the request isn't guessed: the first NewNavigatorSearch YOU
  // send whose bytes contain the owner name is captured verbatim (payload only) and replayed
  // from then on. The reply is read with room-deleter's string-anchor scan for the same
  // reason — core/parsers.js's NavigatorSearchResultBlocks wrapper doesn't match these bytes.

  const BUILD = 'b1023r'; // shown in the panel header — tells at a glance whether a reload picked up the latest code
  const STORE_KEY = '__ghk_jason_v2';
  const CFG_KEY   = '__ghk_jason_cfg';
  const LINK_WINDOW_MS = 25000; // tele click -> RoomReady in another room within this = a link
  const NAV_POLL_MS    = 1000;
  const NAV_TIMEOUT_MS = 2500;  // a reply this late counts as lost, the next tick sends fresh
  const FLOOR_CATEGORY = 10;    // Nitro RoomObjectCategory.FLOOR
  const ROOM_CANVAS_ID = 1;     // the main room canvas, same id nitro-react's own overlays use

  function _outId(name) {
    if (!window.PKT || !window.PKT.OUT) return null;
    for (const id in window.PKT.OUT) {
      if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return parseInt(id);
    }
    return null;
  }

  // ── persisted state ────────────────────────────────────────────────────────
  // rooms: roomId -> { name, users, usersAt, owned }   (owned = came from the owner search)
  // teles: fromRoomId -> "x,y" -> { x, y, typeId, furni, label, dest, manual }
  let _data = { mainRoomId: null, rooms: {}, teles: {}, roomTeles: {}, worldMainType: {} };
  try { const s = localStorage.getItem(STORE_KEY); if (s) _data = Object.assign(_data, JSON.parse(s)); } catch(_) {}
  // bumped by anything the safest route depends on (links, room change, radar sightings) so
  // the route is recomputed right away instead of waiting out its short cache — var, not
  // let: _save() already runs while the rest of the file is still loading
  var _planStamp = 0;
  // Several tabs run this (your account + the radar account) and share one STORE_KEY. Each
  // used to write its own in-memory copy over the other's — the radar tab, which never links
  // anything, wiped out a whole world of walked links that way (confirmed live). Now every
  // save first merges in what's stored, and other tabs' saves are merged in as they happen.
  // Room deletes / undos carry timestamps so a stale copy can't resurrect or re-delete them.
  function _isDead(d, rid) {
    const del = ((d.deleted || {})[rid]) || 0, res = ((d.restored || {})[rid]) || 0;
    return del > res;
  }
  function _walked(T) { return T && T.dest != null && !T.inferred; }
  // Something NEW was just learned about this room: it's alive again. Without this a room
  // once deleted (🗑 / Forget links) kept its tombstone forever and every fresh link in it
  // was thrown away on the next save (confirmed live: "learned" in the log, links empty).
  function _alive(rid) {
    if (rid == null || !_isDead(_data, String(rid))) return;
    (_data.restored = _data.restored || {})[String(rid)] = Date.now();
  }
  function _mergeInto(dst, src) {
    if (!src || typeof src !== 'object') return;
    ['deleted', 'restored'].forEach(function(f) {
      dst[f] = dst[f] || {};
      Object.keys(src[f] || {}).forEach(function(rid) { if ((src[f][rid] || 0) > (dst[f][rid] || 0)) dst[f][rid] = src[f][rid]; });
    });
    Object.keys(src.rooms || {}).forEach(function(id) {
      const a = dst.rooms[id], b = src.rooms[id];
      if (!b) return;
      if (!a) { dst.rooms[id] = b; return; }
      if (!a.name && b.name) a.name = b.name;
      if ((b.usersAt || 0) > (a.usersAt || 0)) { a.users = b.users; a.usersAt = b.usersAt; }
      a.owned = !!(a.owned || b.owned);
      if (!a.owner && b.owner) a.owner = b.owner;
    });
    Object.keys(src.teles || {}).forEach(function(rid) {
      if (_isDead(dst, rid)) return;
      const A = dst.teles[rid] || (dst.teles[rid] = {});
      Object.keys(src.teles[rid] || {}).forEach(function(k) {
        const a = A[k], b = src.teles[rid][k];
        const bOk = _walked(b) && !_isDead(dst, String(b.dest));
        if (!a) A[k] = bOk || !b || b.dest == null || !_isDead(dst, String(b.dest)) ? b : Object.assign({}, b, { dest: null });
        else if (bOk && !_walked(a)) A[k] = b; // a walked link beats a guess or nothing
      });
    });
    Object.keys(src.roomTeles || {}).forEach(function(rid) {
      dst.roomTeles = dst.roomTeles || {};
      if (!dst.roomTeles[rid] && !_isDead(dst, rid)) dst.roomTeles[rid] = src.roomTeles[rid];
    });
    Object.keys(src.roomCannons || {}).forEach(function(rid) {
      dst.roomCannons = dst.roomCannons || {};
      if (dst.roomCannons[rid] == null) dst.roomCannons[rid] = src.roomCannons[rid];
    });
    Object.keys(src.worldMainType || {}).forEach(function(w) {
      dst.worldMainType = dst.worldMainType || {};
      if (dst.worldMainType[w] == null) dst.worldMainType[w] = src.worldMainType[w];
    });
    // drop anything a (newer) delete in either copy says is gone
    Object.keys(dst.teles).forEach(function(rid) {
      if (_isDead(dst, rid)) { delete dst.teles[rid]; return; }
      Object.values(dst.teles[rid]).forEach(function(T) { if (T.dest != null && _isDead(dst, String(T.dest))) { T.dest = null; T.inferred = false; } });
    });
    Object.keys(dst.roomTeles || {}).forEach(function(rid) { if (_isDead(dst, rid)) delete dst.roomTeles[rid]; });
    if (!dst.round && src.round) dst.round = src.round;
    if (!dst.lastStart && src.lastStart) dst.lastStart = src.lastStart;
  }
  function _save() {
    _planStamp++;
    try {
      const cur = localStorage.getItem(STORE_KEY);
      if (cur) _mergeInto(_data, JSON.parse(cur));
      localStorage.setItem(STORE_KEY, JSON.stringify(_data));
    } catch(_) {}
  }
  window.addEventListener('storage', function(e) {
    if (e.key !== STORE_KEY || !e.newValue) return;
    try { _mergeInto(_data, JSON.parse(e.newValue)); } catch(_) { return; }
    _planStamp++;
    try { _telesSig = null; _ovListAt = 0; _roomsSig = null; } catch(_) {} // panel/overlay state may not exist yet
  });
  // drop the ⬛⬛⬛ divider "rooms" an older version stored from the navigator
  Object.keys(_data.rooms || {}).forEach(function(k) {
    const n = _data.rooms[k] && _data.rooms[k].name;
    if (n && !/[\p{L}\p{N}]/u.test(n)) delete _data.rooms[k];
  });

  // owners: comma-separated room owners to track (Death owns every Jason room).
  // navTpls: lowercased owner -> hex of that owner's captured NewNavigatorSearch payload
  // (no length/header). One learned search per owner, polled round-robin.
  // ovOff: nudge for every scoreboard; typeOff: extra nudge per furni typeId (same furni
  // type = same sprite, so one correction fits it in every room). px at normal zoom.
  let _cfg = { live: true, overlay: true, discover: true, owners: 'Death', navTpls: {}, ovOff: { dx: 0, dy: 0 }, typeOff: {}, autoIgnore: false, ignoreExcept: 'Death', risk: {} };
  try { const s = localStorage.getItem(CFG_KEY); if (s) _cfg = Object.assign(_cfg, JSON.parse(s)); } catch(_) {}
  if (_cfg.owner) { // single-owner config from before
    if (_cfg.navTpl) _cfg.navTpls[_cfg.owner.toLowerCase()] = _cfg.navTpl;
    if (_cfg.owners.toLowerCase().split(/\s*,\s*/).indexOf(_cfg.owner.toLowerCase()) === -1) _cfg.owners = _cfg.owner + ', ' + _cfg.owners;
    delete _cfg.owner; delete _cfg.navTpl;
  }
  // one-off: kadetj was only a test owner — back to tracking just Death's rooms
  if (!_cfg.ownersV2) {
    _cfg.owners = _cfg.owners.split(',').map(function(x) { return x.trim(); }).filter(function(x) { return x && x.toLowerCase() !== 'kadetj'; }).join(', ') || 'Death';
    _cfg.ownersV2 = true;
  }
  // Record and Overlay (which also drives the live navigator counts) are opt-in per
  // session: always off after a reload/relog, and never saved as on.
  _cfg.discover = false;
  _cfg.overlay = false;
  _cfg.live = false;
  _cfg.hitNearby = false;
  function _saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(Object.assign({}, _cfg, { discover: false, overlay: false, live: false, hitNearby: false }))); } catch(_) {} }
  function _owners() { return _cfg.owners.split(',').map(function(s) { return s.trim(); }).filter(Boolean); }
  function _isTrackedOwner(name) { return _owners().some(function(o) { return o.toLowerCase() === String(name).toLowerCase(); }); }
  // An owner whose search was never captured gets one made from any captured search: the
  // length-prefixed string holding the old owner's name is rewritten with the new name
  // (confirmed live: owners switched to "kadetj", only "death" was learned, so nothing was
  // ever polled and counts only moved when the real navigator was opened).
  function _navTplFor(owner) {
    const k = owner.toLowerCase();
    if (_cfg.navTpls[k]) return _cfg.navTpls[k];
    const known = Object.keys(_cfg.navTpls || {});
    for (let i = 0; i < known.length; i++) {
      const hex = _cfg.navTpls[known[i]];
      const u8 = new Uint8Array(hex.length / 2);
      for (let j = 0; j < u8.length; j++) u8[j] = parseInt(hex.substr(j * 2, 2), 16);
      for (let off = 0; off + 2 <= u8.length; off++) {
        const n = (u8[off] << 8) | u8[off + 1];
        if (n <= 0 || off + 2 + n > u8.length) continue;
        let str;
        try { str = new TextDecoder('utf-8', { fatal: true }).decode(u8.subarray(off + 2, off + 2 + n)); } catch(_) { continue; }
        const at = str.toLowerCase().indexOf(known[i]);
        if (at === -1) continue;
        const repl = new TextEncoder().encode(str.slice(0, at) + owner + str.slice(at + known[i].length));
        const out = new Uint8Array(u8.length - n + repl.length);
        out.set(u8.subarray(0, off), 0);
        out[off] = (repl.length >> 8) & 255; out[off + 1] = repl.length & 255;
        out.set(repl, off + 2);
        out.set(u8.subarray(off + 2 + n), off + 2 + repl.length);
        let h = ''; for (let j = 0; j < out.length; j++) h += (out[j] < 16 ? '0' : '') + out[j].toString(16);
        return h;
      }
    }
    return null;
  }
  function _learnedOwners() { return _owners().filter(function(o) { return !!_navTplFor(o); }); }

  // The real map, filled in from a Discovery export (see _exportDiscovery). Same shape as
  // _data.rooms/_data.teles. Applied on every load as hand-set links, so it always wins
  // over anything learned — except links you change yourself in the panel afterwards.
  const HARDCODED = {
    mainRoomId: null,
    rooms: {},  // roomId -> name
    teles: {},  // fromRoomId -> "x,y" -> { label, dest, typeId, furni }
  };
  (function _applyHardcoded() {
    Object.keys(HARDCODED.rooms).forEach(function(rid) {
      const R = _room(rid);
      if (!R.name) R.name = HARDCODED.rooms[rid];
      R.owned = true;
    });
    Object.keys(HARDCODED.teles).forEach(function(rid) {
      const map = _telesOf(rid);
      Object.keys(HARDCODED.teles[rid]).forEach(function(key) {
        const H = HARDCODED.teles[rid][key];
        const T = map[key];
        if (T && T.manual && !T.hardcoded) return; // you changed it yourself since
        const xy = key.split(',').map(Number);
        map[key] = { x: xy[0], y: xy[1], typeId: H.typeId, furni: H.furni, label: H.label, dest: H.dest, manual: true, hardcoded: true };
      });
    });
  })();

  function _room(id) {
    const k = String(id);
    if (!_data.rooms[k]) _data.rooms[k] = { name: null, users: null, usersAt: 0, owned: false };
    return _data.rooms[k];
  }
  function _roomLabel(id) {
    const r = _data.rooms[String(id)];
    return (r && r.name) ? r.name : ('#' + id);
  }
  // Room names spell JASON in math-bold letters ("💀[01] 𝐉𝐀𝐒𝐎𝐍 🩸 Arctic Forest"); NFKC
  // folds those to plain ASCII so the patterns below match either spelling.
  function _norm(text) { try { return String(text).normalize('NFKC'); } catch(_) { return String(text); } }
  // Jason rooms are named "<world emoji>[NN] JASON 🩸 <name>"; shortened to
  // "<name> <N> <world emoji>" — all that fits (and matters) on a scoreboard.
  function _shortLabel(id) {
    const full = _roomLabel(id);
    if (_data.rooms[String(id)] && _isStartRoom(id)) return '🩸 Start';
    const m = /^\s*(.*?)\s*\[(\d+)\]\s*JASON[^\p{L}\p{N}]*(\S.*)$/u.exec(_norm(full));
    if (m) return m[3].trim() + ' ' + parseInt(m[2], 10) + (m[1] ? ' ' + m[1] : ''); // "Arctic Forest 1 💀"
    return full;
  }
  function _curRoom() { return window.Room ? window.Room.id : null; }
  function _telesOf(rid) {
    const k = String(rid);
    if (!_data.teles[k]) _data.teles[k] = {};
    return _data.teles[k];
  }

  // ── session state ──────────────────────────────────────────────────────────
  let _pickArmed = false;
  let _pendingTele = null;  // { fromRoom, key, t, teleLike }
  let _cameFrom = null;     // { fromRoom, key } of the tele that brought you here
  let _navSentAt = 0;
  let _navReplyAt = 0;
  let _navAwaiting = 0;  // searches in flight (one per learned owner per tick)
  let _navSent = 0, _navReplies = 0, _navLostLogged = false;
  const _navSamples = []; // last few raw navigator replies (payload hex + what the scan made of them)
  let _open = false;
  const _log = [];
  const _t0 = Date.now();
  function _push(line) {
    _log.push(((Date.now() - _t0) / 1000).toFixed(1).padStart(7) + 's  ' + line);
    if (_log.length > 400) _log.shift();
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // ── discovery trace ────────────────────────────────────────────────────────
  // Everything needed to hardcode the map later: every furni you use, every room you land
  // in (id + name + which furni/tile brought you there), each room's tele-looking furni, and
  // the raw packet sequence around each room change. Persisted so it survives reloads while
  // you walk the whole map; exported as one JSON blob.
  const TRACE_KEY = '__ghk_jason_trace';
  const TRACE_CAP = 600;
  let _trace = [];
  try { const s = localStorage.getItem(TRACE_KEY); if (s) _trace = JSON.parse(s) || []; } catch(_) {}
  let _traceSaveTimer = null;
  function _traceSave() {
    if (_traceSaveTimer) return;
    _traceSaveTimer = setTimeout(function() {
      _traceSaveTimer = null;
      try { localStorage.setItem(TRACE_KEY, JSON.stringify(_trace)); } catch(_) {}
    }, 500);
  }
  function _trace_(ev) {
    if (!_cfg.discover) return null;
    ev.t = Date.now();
    _trace.push(ev);
    if (_trace.length > TRACE_CAP) _trace.shift();
    _traceSave();
    return ev;
  }

  // Short rolling window of raw packets, attached to each room change so the teleport flow
  // (UseFurniture -> ... -> RoomForward/OpenFlatConnection -> RoomReady) is visible in the
  // export. Movement/chat spam is skipped; small payloads keep their hex.
  const PKT_RING_MS = 8000;
  const PKT_SKIP = new Set(['UserUpdate', 'MoveAvatar', 'Chat', 'Shout', 'Whisper', 'UserTyping', 'StartTyping', 'CancelTyping', 'Ping', 'Pong', 'LatencyPingRequest', 'LatencyPingResponse', 'NavigatorSearchResultBlocks', 'NewNavigatorSearch']);
  const _pktRing = [];
  function _pktHex(raw) {
    if (!raw || raw.byteLength <= 6 || raw.byteLength > 96) return null;
    const u8 = new Uint8Array(raw, 6);
    let s = ''; for (let i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16);
    return s;
  }
  if (window.PacketStore && window.PacketStore.subscribe) {
    window.PacketStore.subscribe(function(p) {
      if (!_cfg.discover || !p.name || PKT_SKIP.has(p.name)) return;
      const now = Date.now();
      _pktRing.push({ t: now, d: p.direction, n: p.name, len: p.raw ? p.raw.byteLength - 6 : 0, hex: _pktHex(p.raw) });
      while (_pktRing.length && now - _pktRing[0].t > PKT_RING_MS) _pktRing.shift();
    });
  }
  function _pktWindow(since) {
    return _pktRing.filter(function(x) { return x.t >= since; }).map(function(x) {
      return { dt: x.t - since, d: x.d, n: x.n, len: x.len, hex: x.hex || undefined };
    });
  }

  // Every teleporter typeId in the hotel's catalog teleport page (page 31), taken from
  // furnis.databin.uk's catalog table. Names don't work for this: plenty of real
  // teleporters are called things like "Martelkist" (rare_ironmaiden) or "Lift".
  const TELE_TYPE_IDS = new Set([
    202, 204, 205, 2693, 2978, 3014, 3020, 3053, 3071, 3161, 3190, 3214, 3251, 3306, 3399,
    3420, 3550, 3659, 3752, 3789, 4633, 4644, 4743, 4817, 4957, 5325,
    778315, 778522, 778636, 778750, 779060, 779184, 779215, 779216, 779217, 779218, 779237,
    779241, 779334, 779350, 779491, 779562, 779572, 779652, 779879, 779929,
    886729387, 886729388, 886729496, 886729598, 886729616, 886729945, 886730098, 886735059,
    886732839, 886732840, 886732841, 886732842, // Draak Teleports (BC Shop, page 2132)
    // Everything else in furnis.databin.uk's furni_master/catalog whose classname marks it
    // as a teleporter (…tele, …teleport, …_TP_…, hoppers, teleport lifts), hand-filtered:
    // TVs, telephones, telescopes, decorative doors, doormats, one-way doors, sci-fi gates,
    // WIRED and Banzai tiles are left out on purpose.
    1505, 4828, 778263, 779185, 779186, 779908,
    886601980, 886601984, 886603602, 886606825, 886607336, 886607337, 886610015, 886610016,
    886610017, 886610499, 886610500, 886615342, 886636243, 886638389, 886642171, 886649035,
    886656455, 886661602, 886661603, 886664981, 886665909, 886729932, 886730143, 886732652,
    886732920, 886734028, 886734272, 886734471, 886734802, 886734925, 886734945,
    886734958, 886735088, 886735094, 886735176, 886735245, 886735761, 886737053, 886737296,
    886737500, 886737995, 886738475, 886738485, 886738632, 886739990, 886740001, 886740073,
    886740249, 886740463, 886740494, 886740917, 886740918, 886741690, 886741942, 886742752,
    886742753, 886744522, 886745925, 886745926, 886745997, 886746246, 886746284, 886796663,
    886797511, 886797950, 886797951, 886798518, 886798601, 886801964, 886807039, 886807253,
    10973530, 10973565,
  ]);
  // Never teleporters, even though the name fallback below would say so.
  const NOT_TELE_TYPE_IDS = new Set([
    886734539, // Magische Teleport (xmas_c16_tele) — the "you're dead" exit, always to the start room
  ]);
  function _isTeleLike(item) {
    if (!item) return false;
    if (NOT_TELE_TYPE_IDS.has(Number(item.typeId))) return false;
    if (TELE_TYPE_IDS.has(Number(item.typeId))) return true;
    // Fallback for furni newer than the list above. Deliberately narrow ("deur"/"door"
    // pulled in every decorative door), and never Banzai/WIRED teleport tiles, which
    // aren't room-to-room teleporters.
    const s = (item.classname || '') + ' ' + (item.furniName || '');
    if (/banzai|^bb_|^wf_|wired/i.test(s)) return false;
    return /teleport|hopper/i.test(s);
  }
  function _furniLabel(item) { return item.furniName || item.classname || ('type ' + item.typeId); }

  // Every teleporter worth showing in the current room: whatever's saved for it, plus any
  // tele-looking furni actually standing here that isn't saved yet.
  function _currentTeles() {
    const rid = _curRoom();
    if (rid == null) return [];
    const saved = _data.teles[String(rid)] || {};
    const out = {};
    Object.keys(saved).forEach(function(k) { out[k] = { key: k, T: saved[k], saved: true }; });
    if (window.Room.floorItems) {
      Object.values(window.Room.floorItems).forEach(function(f) {
        if (!_isTeleLike(f)) return;
        const k = f.x + ',' + f.y;
        if (!out[k]) out[k] = { key: k, T: { x: f.x, y: f.y, typeId: f.typeId, furni: _furniLabel(f), label: null, dest: null, manual: false }, saved: false };
      });
    }
    return Object.values(out).sort(function(a, b) { return (a.T.x - b.T.x) || (a.T.y - b.T.y); });
  }
  // Materialize an unsaved (auto-detected) teleporter into _data so it can be edited.
  function _ensureTele(rid, key, T) {
    _alive(rid);
    const map = _telesOf(rid);
    if (!map[key]) {
      map[key] = Object.assign({}, T);
      if (!map[key].label) map[key].label = 'Tele ' + Object.keys(map).length;
    }
    return map[key];
  }
  // The live furni at a teleporter's tile right now (ids aren't stable, positions are).
  // The live teleporter at a saved tile. Must be the SAME furni type (or, typeId unknown, a
  // real teleporter): any furni used to do, so a saved teleporter whose tile now holds
  // something else after a room rebuild got a scoreboard floating in the wrong place.
  function _itemAt(T) {
    if (!window.Room || !window.Room.floorItems) return null;
    const items = Object.values(window.Room.floorItems);
    for (let i = 0; i < items.length; i++) {
      const f = items[i];
      if (f.x !== T.x || f.y !== T.y) continue;
      if (T.typeId != null ? String(f.typeId) === String(T.typeId) : _isTeleLike(f)) return f;
    }
    return null;
  }
  // Once a room's furni are in: saved teleporters that aren't standing there any more (room
  // rebuilt / furni moved) are dropped — here and on the shared map.
  function _pruneStaleTeles() {
    const rid = _curRoom();
    if (rid == null || !window.Room || !window.Room.floorItems || !Object.keys(window.Room.floorItems).length) return;
    const map = _data.teles[String(rid)];
    if (!map) return;
    let gone = 0;
    Object.keys(map).forEach(function(key) {
      const T = map[key];
      if (T.hardcoded || _itemAt(T)) return;
      delete map[key];
      gone++;
      _push('removed stale teleporter ' + (T.furni || T.label || '?') + ' @ ' + key + ' in ' + _shortLabel(rid) + ' (not in the room any more)');
      _sbQueue({ id: 'L' + rid + '|' + key, op: 'delete', table: 'jason_links', filter: 'from_room=eq.' + Number(rid) + '&tile=eq.' + encodeURIComponent(key) });
    });
    if (gone) { _save(); _ovListAt = 0; _telesSig = null; }
  }

  // ── teleporter use (OUT) ───────────────────────────────────────────────────
  function _onUse(p) {
    if (p.direction !== 'OUT' || !p.raw) return;
    const r = window.makeReader(p.raw);
    if (!r) return;
    let itemId;
    try { itemId = r.int(); } catch(_) { return; }
    const rid = _curRoom();
    const item = window.Room && window.Room.floorItems && window.Room.floorItems[itemId];
    _trace_({ ev: 'use', pkt: p.name, room: rid, roomName: rid != null ? _roomLabel(rid) : null, itemId: itemId,
      x: item ? item.x : null, y: item ? item.y : null, typeId: item ? item.typeId : null, furni: item ? _furniLabel(item) : null });
    if (rid == null || !item) return;
    // "Mark teleporter": the double-click marks the furni instead of using it — the
    // UseFurniture is swallowed so you don't actually teleport away.
    if (_pickArmed && p.name === 'UseFurniture') {
      window._pendingBlockOutgoing = true;
      _pickArmed = false;
      const key = item.x + ',' + item.y;
      const T = _ensureTele(rid, key, { x: item.x, y: item.y, typeId: item.typeId, furni: _furniLabel(item), label: null, dest: null, manual: false });
      _save();
      _ovListAt = 0; _telesSig = null;
      _push('marked ' + T.label + ' = ' + T.furni + ' @ ' + key);
      if (_open) _render();
      return;
    }
    // The Magische Teleport is how dead players leave — it always goes to the start room and
    // living players can't use it, so a trip through it must teach nothing at all (no link,
    // no reverse link from where you land, no start-room typeId).
    if (NOT_TELE_TYPE_IDS.has(Number(item.typeId))) {
      _deathExit = { fromRoom: rid, t: Date.now() };
      _pendingTele = null;
      return;
    }
    const teleLike = _isTeleLike(item) || p.name === 'EnterOneWayDoor';
    if (!teleLike) return; // only real teleporters get linked
    _pendingTele = {
      fromRoom: rid, key: item.x + ',' + item.y, teleLike: teleLike, t: Date.now(),
      T: { x: item.x, y: item.y, typeId: item.typeId, furni: _furniLabel(item), label: null, dest: null, manual: false },
    };
  }
  let _deathExit = null; // { fromRoom, t } — left through the death teleport, see _onUse
  window.onPacket('UseFurniture', _onUse);
  window.onPacket('EnterOneWayDoor', _onUse);

  // ── own tile, as a second way to tell which teleporter you left through ────
  // Walking into a teleporter always ends with you standing on its tile, so the tile you
  // were last on when the room changed points at the teleporter even if its UseFurniture
  // never showed up (or something else was clicked after it). The shared UserUpdate parser
  // only reads the first entity, so every entity is walked here, same as fire-rush.js.
  let _selfIdx = null;
  let _self = null;      // { room, x, y, t }
  let _teleSnap = null;  // { room, list } — teleporters of the room you're in, kept fresh
  function _findSelf() {
    if (!window._selfName || !window.Room || !window.Room.users) return;
    const u = Object.values(window.Room.users).find(function(u) { return u.name === window._selfName; });
    if (u) { _selfIdx = u.index; _self = { room: _curRoom(), x: u.x, y: u.y, t: Date.now() }; _onArrivedAt(u.x, u.y); }
    _linkArrival();
  }
  window.onPacket('Users', function() { setTimeout(_findSelf, 50); });
  window.onPacket('Objects', function() { setTimeout(_linkArrival, 120); });

  // Teleporters come in pairs: arriving through one puts you on its partner, so walking
  // A -> B once also teaches that B's arrival teleporter leads back to A. Needs both your
  // spawn tile (Users) and the room's furni (Objects), whichever lands last triggers it.
  let _arrival = null; // { fromRoom, room, t }
  function _linkArrival() {
    if (!_cfg.discover) { _arrival = null; return; }
    const a = _arrival;
    if (!a || !_self || String(_self.room) !== String(a.room) || String(_curRoom()) !== String(a.room)) return;
    if (Date.now() - a.t > 15000) { _arrival = null; return; }
    let best = null, bestD = 99;
    _currentTeles().forEach(function(e) {
      const d = Math.max(Math.abs(e.T.x - _self.x), Math.abs(e.T.y - _self.y));
      if (d <= 1 && d < bestD) { best = e; bestD = d; }
    });
    if (!best) return; // furni not loaded yet — the other packet retries
    _arrival = null;
    const T = _ensureTele(a.room, best.key, best.T);
    if (!T.hardcoded && (String(T.dest) !== String(a.fromRoom) || T.inferred)) {
      T.dest = a.fromRoom; T.manual = false; T.inferred = false; _alive(a.fromRoom);
      _save();
      _push((T.furni || T.label) + ' (' + best.key + ') in ' + _roomLabel(a.room) + ' -> ' + _roomLabel(a.fromRoom) + ' (learned, arrived on it)');
      _sbLink(a.room, best.key, T);
      _telesSig = null; _ovListAt = 0;
    }
  }
  window.onPacket('UserUpdate', function(p) {
    if (!p.raw) return;
    try {
      const r = window.makeReader(p.raw);
      if (!r) return;
      const count = r.int();
      for (let i = 0; i < count; i++) {
        const index = r.int(), x = r.int(), y = r.int();
        r.str(); r.int(); r.int(); r.str(); // z, headDir, bodyDir, action
        _pos[index] = { x: x, y: y };
        if (index === _selfIdx) _self = { room: _curRoom(), x: x, y: y, t: Date.now() };
      }
    } catch(_) {}
    _hitNearbyCheck();
  });

  // ── hit players nearby ─────────────────────────────────────────────────────
  // While on: anyone on your own tile or one of the 8 around it gets clicked once, with the
  // exact packet sequence the client sends when you click an avatar (taken from a G-Earth
  // capture in the user's own Leet Tools script): LookTo their tile, header 431 with their
  // ROOM INDEX (the actual "clicked a user" packet — unnamed in our table), then
  // GetSelectedBadges + GetRelationshipStatusInfo with their user id. They're clicked again
  // only after leaving that 3x3 square and coming back.
  const _pos = {};          // room index -> { x, y } for every entity, kept fresh off UserUpdate
  const _hitRing = new Set(); // indexes currently next to you that were already clicked
  function _hitNearbyCheck() {
    if (!_cfg.hitNearby || !_self || String(_self.room) !== String(_curRoom()) || !window.Room || !window.Room.users) return;
    Object.values(window.Room.users).forEach(function(u) {
      if (!u || !u.isUser || u.index === _selfIdx || u.name === window._selfName) return;
      const q = _pos[u.index] || u;
      const d = Math.max(Math.abs(q.x - _self.x), Math.abs(q.y - _self.y));
      if (d > 1) { _hitRing.delete(u.index); return; } // 0 = standing in you, 1 = next to you
      if (_hitRing.has(u.index)) return;
      _hitRing.add(u.index);
      _hitUser(u, q);
    });
  }
  const CLICK_USER_HEADER = 431; // not in core/pkt.js; same numbering as G-Earth here (LookTo 3301, MoveAvatar 3320)
  function _hitUser(u, q) {
    const look = _outId('LookTo'), badges = _outId('GetSelectedBadges'), rel = _outId('GetRelationshipStatusInfo');
    if (look !== null) window.sendPacket('OUT', look, '{i:' + q.x + '}{i:' + q.y + '}');
    window.sendPacket('OUT', CLICK_USER_HEADER, '{i:' + u.index + '}');
    if (u.id != null) {
      if (badges !== null) window.sendPacket('OUT', badges, '{i:' + u.id + '}');
      if (rel !== null) window.sendPacket('OUT', rel, '{i:' + u.id + '}');
    }
    _push('hit ' + u.name + ' @ ' + q.x + ',' + q.y);
  }
  window.onPacket('Users', function() {
    setTimeout(function() {
      Object.values((window.Room && window.Room.users) || {}).forEach(function(u) { if (u && u.index != null) _pos[u.index] = { x: u.x, y: u.y }; });
      _hitNearbyCheck();
    }, 60);
  });
  window.onPacket('UserRemove', function(p) {
    if (p.parsed && p.parsed.index != null) { delete _pos[p.parsed.index]; _hitRing.delete(Number(p.parsed.index)); }
  });
  window.onPacket('RoomReady', function() {
    Object.keys(_pos).forEach(function(k) { delete _pos[k]; });
    _hitRing.clear();
  });
  setInterval(function() {
    const rid = _curRoom();
    if (rid == null) return;
    const dead = Object.values((window.Room && window.Room.floorItems) || {}).filter(function(f) { return NOT_TELE_TYPE_IDS.has(Number(f.typeId)); }).map(function(f) { return f.x + ',' + f.y; });
    _teleSnap = { room: rid, list: _currentTeles(), dead: dead };
  }, 1000);
  // The teleporter on (or, failing that, right next to) the tile you were last on.
  function _teleUnderSelf(fromRoom) {
    if (!_self || !_teleSnap || String(_self.room) !== String(fromRoom) || String(_teleSnap.room) !== String(fromRoom)) return null;
    if (Date.now() - _self.t > LINK_WINDOW_MS) return null;
    if ((_teleSnap.dead || []).indexOf(_self.x + ',' + _self.y) !== -1) return null; // standing on the death teleport
    let best = null, bestD = 99;
    _teleSnap.list.forEach(function(e) {
      const d = Math.max(Math.abs(e.T.x - _self.x), Math.abs(e.T.y - _self.y));
      if (d <= 1 && d < bestD) { best = e; bestD = d; }
    });
    return best;
  }

  // ── room change ────────────────────────────────────────────────────────────
  let _roomNow = null;
  window.onPacket('RoomReady', function(p) {
    if (!p.parsed) return;
    const newId = p.parsed.roomId;
    const oldId = _roomNow;
    _roomNow = newId;
    _room(newId);
    _cameFrom = null;
    _overlayClear();
    let pt = _pendingTele;
    _pendingTele = null;
    const died = _deathExit && String(_deathExit.fromRoom) === String(oldId) && Date.now() - _deathExit.t < LINK_WINDOW_MS;
    _deathExit = null;
    if (died) pt = null;
    let how = 'used';
    const ptOk = pt && pt.fromRoom !== newId && Date.now() - pt.t < LINK_WINDOW_MS;
    // Fall back to the tile you were standing on — also preferred over a used furni
    // that isn't a teleporter at all.
    if (!died && oldId != null && oldId !== newId && (!ptOk || !pt.teleLike)) {
      const e = _teleUnderSelf(oldId);
      if (e) { pt = { fromRoom: oldId, key: e.key, teleLike: true, t: _self.t, T: e.T }; how = 'stood on'; }
    }
    const viaTele = pt && pt.fromRoom !== newId && Date.now() - pt.t < LINK_WINDOW_MS;
    if (died) _push('left ' + _roomLabel(oldId) + ' through the death teleport — nothing learned');
    else if (oldId != null && oldId !== newId && !viaTele) {
      _push('left ' + _roomLabel(oldId) + ' without a teleporter link — ' +
        (_pendingTele === null && !pt ? 'no furni used' : 'last use too old / same room') +
        (_self ? ', you were last on ' + _self.x + ',' + _self.y + ' in ' + _roomLabel(_self.room) : ', own tile unknown'));
    }
    _lastRoomEv = _trace_({
      ev: 'room', roomId: newId, roomName: _data.rooms[String(newId)] && _data.rooms[String(newId)].name || null,
      from: viaTele ? { room: pt.fromRoom, roomName: _roomLabel(pt.fromRoom), x: pt.T.x, y: pt.T.y, typeId: pt.T.typeId, furni: pt.T.furni } : null,
      packets: _pktWindow(viaTele ? pt.t - 500 : Date.now() - 3000),
    });
    // Links are only learned while Record is on — walking around otherwise changes nothing.
    if (viaTele && _cfg.discover) {
      const T = _ensureTele(pt.fromRoom, pt.key, pt.T);
      _cameFrom = { fromRoom: pt.fromRoom, key: pt.key };
      if (!T.hardcoded && (String(T.dest) !== String(newId) || T.inferred)) {
        T.dest = newId; T.manual = false; T.inferred = false; _alive(newId);
        _push((T.furni || T.label) + ' (' + pt.key + ') in ' + _roomLabel(pt.fromRoom) + ' -> ' + _roomLabel(newId) + ' (learned, ' + how + ')');
        _sbLink(pt.fromRoom, pt.key, T);
      }
      _learnWorldMainType(pt.fromRoom, newId, pt.T.typeId);
      _save();
      // you arrive standing on the paired teleporter — link that one back (see _linkArrival)
      _arrival = { fromRoom: pt.fromRoom, room: newId, t: Date.now() };
    } else _arrival = null;
    _roundCheckWorld(newId);
    if (_isStartRoom(newId) && String(_data.lastStart) !== String(newId)) { _data.lastStart = String(newId); _startCacheAt = 0; _save(); }
    _planStamp++;
    _push('now in ' + _roomLabel(newId) + ' (#' + newId + ')');
    _self = null; _selfIdx = null; _teleSnap = null;
    if (_open) _render();
  });

  // ── auto-ignore ────────────────────────────────────────────────────────────
  // While on, every player in (or entering) the room you're in gets {out:IgnoreUser}{s:name}
  // — except you and the names in "except" (default: Death). Each name is sent once per
  // session, queued 250ms apart so a full room doesn't flood the server.
  const _ignored = new Set();
  let _ignoredCount = 0, _ignQueue = [], _ignTimer = null;
  function _ignorePump() {
    _ignTimer = null;
    const name = _ignQueue.shift();
    if (name == null) return;
    const id = _outId('IgnoreUser');
    if (id !== null && window.sendPacket('OUT', id, '{s:"' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"}')) {
      _ignoredCount++;
      _push('ignored ' + name);
    }
    if (_ignQueue.length) _ignTimer = setTimeout(_ignorePump, 250);
  }
  function _autoIgnoreScan() {
    if (!_cfg.autoIgnore || !window.Room || !window.Room.users) return;
    const except = new Set(String(_cfg.ignoreExcept || '').split(',').map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean));
    if (window._selfName) except.add(window._selfName.toLowerCase());
    Object.values(window.Room.users).forEach(function(u) {
      if (!u || !u.isUser || !u.name) return;
      const k = u.name.toLowerCase();
      if (except.has(k) || _ignored.has(k)) return;
      _ignored.add(k);
      _ignQueue.push(u.name);
    });
    if (_ignQueue.length && !_ignTimer) _ignorePump();
  }
  window.onPacket('Users', function() { setTimeout(_autoIgnoreScan, 60); });

  // ── live count of the room you're in ───────────────────────────────────────
  function _countHere() {
    const id = _curRoom();
    if (id == null || !window.Room.users) return;
    let n = 0;
    Object.values(window.Room.users).forEach(function(u) {
      if (u && u.isUser && u.name !== window._selfName) n++;
    });
    const R = _room(id);
    R.users = n; R.usersAt = Date.now();
  }
  window.onPacket('Users',      function() { setTimeout(_countHere, 30); });
  window.onPacket('UserRemove', function() { setTimeout(_countHere, 30); });
  // The round's world comes from the room name ("👹 [01] …"), and that name sometimes only
  // arrives AFTER the room change (confirmed live: "now in #5048295", round never set) — so
  // it's checked on the room change and again whenever the current room's name comes in.
  function _roundCheckWorld(rid) {
    const r = _round();
    if (!r.on || r.world || rid == null || String(rid) !== String(_curRoom())) return;
    const w = _worldOf(rid);
    if (!w) return; // name not known yet — the GetGuestRoomResult below retries
    r.world = w;
    _save();
    _push('-- this round’s world: ' + w + ' --');
  }
  window.onPacket('GetGuestRoomResult', function(p) {
    if (!p.parsed || !p.parsed.room || !p.parsed.room.roomName) return;
    const info = p.parsed.room;
    // "entered" isn't always set on a teleport into the room; the room you're in counts anyway
    if (!p.parsed.entered && String(info.flatId) !== String(_curRoom())) return;
    _room(info.flatId).name = info.roomName;
    _roundCheckWorld(info.flatId);
    // Arrives around RoomReady (either side of it) — fill the name into that room's trace event.
    if (_lastRoomEv && String(_lastRoomEv.roomId) === String(info.flatId)) {
      _lastRoomEv.roomName = info.roomName; _lastRoomEv.owner = info.ownerName; _traceSave();
    }
  });

  // Per room, once its furni have loaded: the tele-looking furni, plus the 25 most common
  // furni types (in case the teleporters here are named something the regex doesn't catch).
  // ── world pairs ────────────────────────────────────────────────────────────
  // Within one world (rooms sharing the same emoji, "💀[01] …" … "💀[15] …") every teleporter
  // typeId is used exactly twice: the two ends of one pair. So once a typeId has been seen
  // in two different rooms of the same world, those two teleporters lead to each other —
  // no need to walk through them. Every room you enter (with Record on) has its teleporters
  // remembered in _data.roomTeles; walked links always win over inferred ones, and a typeId
  // seen in 3+ rooms of a world is left alone (the rule doesn't hold there). The main room
  // has teleporters into every world, so it's never part of a pair.
  function _worldOf(rid) {
    const n = _data.rooms[String(rid)] && _data.rooms[String(rid)].name;
    const m = n && /^\s*(.*?)\s*\[\d+\]/u.exec(n);
    return m && m[1] ? m[1] : null;
  }
  function _rememberRoomTeles() {
    const rid = _curRoom();
    if (!_cfg.discover || rid == null || !window.Room.floorItems) return;
    if (!_worldOf(rid) && !_isStartRoom(rid)) return; // only Jason rooms + start rooms
    const list = Object.values(window.Room.floorItems).filter(_isTeleLike).map(function(f) {
      return { key: f.x + ',' + f.y, x: f.x, y: f.y, typeId: f.typeId, furni: _furniLabel(f) };
    });
    // stored even when empty: a visited room without teleporters still counts towards a
    // world being complete (see _inferMainLinks)
    if (!_data.roomTeles) _data.roomTeles = {};
    _alive(rid);
    _data.roomTeles[String(rid)] = list;
    _sbRoomTeles(rid, list);
    _save();
    _inferPairs();
  }
  const _ambiguousLogged = {};
  function _inferPairs() {
    const byWorldType = {}; // "world|typeId" -> [{ rid, t }]
    Object.keys(_data.roomTeles || {}).forEach(function(rid) {
      const w = _worldOf(rid);
      if (!w || _isStartRoom(rid)) return;
      _data.roomTeles[rid].forEach(function(t) {
        if (_isWorldMainType(w, t.typeId)) return; // that one leads to the start room, see _inferMainLinks
        const k = w + '|' + t.typeId;
        (byWorldType[k] = byWorldType[k] || []).push({ rid: rid, t: t });
      });
    });
    let made = 0;
    Object.keys(byWorldType).forEach(function(k) {
      const ends = byWorldType[k];
      const rooms = new Set(ends.map(function(e) { return e.rid; }));
      if (rooms.size > 2 || ends.length > 2) {
        if (!_ambiguousLogged[k]) { _ambiguousLogged[k] = true; _push('pair rule broken: typeId ' + k.split('|')[1] + ' seen ' + ends.length + 'x in world ' + k.split('|')[0] + ' — not inferring it'); }
        // undo any guess made for it before the extra one turned up (walked links stay)
        ends.forEach(function(e) {
          const T = _data.teles[e.rid] && _data.teles[e.rid][e.t.key];
          if (T && T.inferred) { T.dest = null; T.inferred = false; made++; }
        });
        return;
      }
      if (ends.length !== 2 || rooms.size !== 2) return;
      [[ends[0], ends[1]], [ends[1], ends[0]]].forEach(function(pr) {
        const from = pr[0], to = pr[1];
        const T = _ensureTele(from.rid, from.t.key, { x: from.t.x, y: from.t.y, typeId: from.t.typeId, furni: from.t.furni, label: null, dest: null, manual: false });
        if (T.hardcoded || (T.dest != null && !T.inferred)) return; // walked/hardcoded wins
        if (String(T.dest) === String(to.rid)) return;
        T.dest = Number(to.rid); T.inferred = true; _alive(to.rid);
        made++;
        _push((T.furni || T.label) + ' in ' + _shortLabel(from.rid) + ' -> ' + _shortLabel(to.rid) + ' (paired by typeId ' + from.t.typeId + ')');
      });
    });
    made += _inferMainLinks();
    if (made) { _save(); _telesSig = null; _ovListAt = 0; _roomsSig = null; }
  }
  // Start-room teleporters. Every world has ONE typeId for the way back to the start room:
  // the start room's teleporters into world W are all that typeId, and every teleporter of
  // that typeId inside W leads to the start room (there can be several). It's learned the
  // first time you walk between the start room and a room of W (either direction), and from
  // then on every room of W you visit gets those teleporters linked to the start room — no
  // need to walk them. Strictly per world: another world can use the same typeId as a plain
  // pair, and there it stays a plain pair.
  function _isWorldMainType(w, typeId) {
    const m = (_data.worldMainType || {})[w];
    return m != null && String(m) === String(typeId);
  }
  function _learnWorldMainType(fromRoom, toRoom, typeId) {
    if (typeId == null) return;
    let w = null;
    if (_isStartRoom(fromRoom)) w = _worldOf(toRoom);
    else if (_isStartRoom(toRoom)) w = _worldOf(fromRoom);
    if (!w) return;
    if (!_data.worldMainType) _data.worldMainType = {};
    if (String(_data.worldMainType[w]) === String(typeId)) return;
    _data.worldMainType[w] = typeId;
    _sbWorld(w, typeId);
    _push('world ' + w + ': start-room teleporters are typeId ' + typeId + ' — linking them everywhere in ' + w);
    _inferPairs();
  }
  function _inferMainLinks() {
    const main = _mainRoomId();
    if (main == null) return 0;
    let made = 0;
    Object.keys(_data.roomTeles || {}).forEach(function(rid) {
      const w = _worldOf(rid);
      if (!w || _isStartRoom(rid) || (_data.worldMainType || {})[w] == null) return; // start-room typeId not known yet
      _data.roomTeles[rid].forEach(function(t) {
        if (!_isWorldMainType(w, t.typeId)) return;
        const T = _ensureTele(rid, t.key, { x: t.x, y: t.y, typeId: t.typeId, furni: t.furni, label: null, dest: null, manual: false });
        if (T.hardcoded || (T.dest != null && !T.inferred) || String(T.dest) === main) return; // walked wins; wrong-start guesses get fixed
        T.dest = Number(main); T.inferred = true; _alive(main);
        made++;
        _push((T.furni || T.label) + ' in ' + _shortLabel(rid) + ' -> start room (world ' + w + ' start-room typeId)');
      });
    });
    return made;
  }
  // Piraten Kanon: other players can fire it at you and it can't always be dodged — so a room
  // with cannons is risky only while there are other players in it (see risk() in _safePlan)
  const CANNON_TYPE_IDS = new Set([778437]);
  function _rememberCannons() {
    const rid = _curRoom();
    if (rid == null || !window.Room || !window.Room.floorItems || !Object.keys(window.Room.floorItems).length) return;
    if (!_worldOf(rid) && !_isStartRoom(rid)) return; // only Jason rooms (not the lobby etc.)
    const n = Object.values(window.Room.floorItems).filter(function(f) { return CANNON_TYPE_IDS.has(Number(f.typeId)); }).length;
    _data.roomCannons = _data.roomCannons || {};
    if (_data.roomCannons[String(rid)] === n) return;
    _data.roomCannons[String(rid)] = n;
    _save();
    _sbQueue({ id: 'C' + rid, op: 'upsert', table: 'jason_room_teles', conflict: 'room_id',
      row: { room_id: Number(rid), world: _worldOf(rid), cannons: n, updated_at: new Date().toISOString() } });
  }
  window.onPacket('Objects', function() { setTimeout(function() { _pruneStaleTeles(); _rememberRoomTeles(); _rememberCannons(); }, 400); });
  // names arrive with the navigator replies — rooms visited before that can pair now
  setTimeout(_inferPairs, 3000);

  let _lastRoomEv = null;
  let _snapRoom = null;
  window.onPacket('Objects', function() {
    setTimeout(function() {
      const rid = _curRoom();
      if (rid == null || _snapRoom === rid || !window.Room.floorItems) return;
      _snapRoom = rid;
      const items = Object.values(window.Room.floorItems);
      const teles = items.filter(_isTeleLike).map(function(f) { return { itemId: f.id, x: f.x, y: f.y, typeId: f.typeId, furni: _furniLabel(f) }; });
      const types = {};
      items.forEach(function(f) {
        const k = String(f.typeId);
        if (!types[k]) types[k] = { typeId: f.typeId, furni: _furniLabel(f), count: 0 };
        types[k].count++;
      });
      const topTypes = Object.values(types).sort(function(a, b) { return b.count - a.count; }).slice(0, 25);
      _trace_({ ev: 'furni', room: rid, roomName: _roomLabel(rid), total: items.length, teles: teles, types: topTypes });
      if (_open) _render();
    }, 300);
  });
  window.onPacket('RoomReady', function() { _snapRoom = null; });

  // ── remote counts via the navigator ────────────────────────────────────────
  function _hex(u8) { let s = ''; for (let i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16); return s; }
  function _unhex(s) { const u8 = new Uint8Array(s.length / 2); for (let i = 0; i < u8.length; i++) u8[i] = parseInt(s.substr(i * 2, 2), 16); return u8; }
  function _containsAscii(u8, needle) {
    const n = needle.toLowerCase();
    outer: for (let i = 0; i + n.length <= u8.length; i++) {
      for (let j = 0; j < n.length; j++) {
        const c = u8[i + j];
        if (String.fromCharCode(c >= 65 && c <= 90 ? c + 32 : c) !== n[j]) continue outer;
      }
      return true;
    }
    return false;
  }

  // The native navigator fires its own searches while open — don't fight it, just listen.
  function _navigatorOpen() { return !!document.querySelector('.nitro-navigator'); }

  // Keep our own poll traffic out of the Packet Logger. Anything sent/received while the
  // real navigator is open is yours, so it stays visible.
  if (window.__ghk_logHideFilters) {
    window.__ghk_logHideFilters.push(function(p) {
      if (_navigatorOpen()) return false;
      if (p.name === 'NewNavigatorSearch' && p.direction === 'OUT') return Date.now() - _navSentAt < 1000;
      if (p.name === 'NavigatorSearchResultBlocks' && p.direction === 'IN') return _navAwaiting > 0;
      return false;
    });
  }

  // Learn the request: the first search per owner you do yourself in the real navigator.
  window.onPacket('NewNavigatorSearch', function(p) {
    if (p.direction !== 'OUT' || !p.raw || p.raw.byteLength <= 6) return;
    if (Date.now() - _navSentAt < 1000 && !_navigatorOpen()) return; // our own replay
    const payload = new Uint8Array(p.raw.slice(6));
    const owner = _owners().find(function(o) { return _containsAscii(payload, o); });
    if (!owner) return;
    const hex = _hex(payload);
    const k = owner.toLowerCase();
    if (hex === _cfg.navTpls[k]) return;
    _cfg.navTpls[k] = hex; _saveCfg();
    _push('navigator search for ' + owner + ' learned (' + payload.length + ' bytes) — live counts on');
  });

  function _sendNavSearch(owner) {
    const tpl = _navTplFor(owner);
    if (!tpl || !window.__ghk_buildRawPacket) return false;
    const id = _outId('NewNavigatorSearch');
    if (id === null) return false;
    const head = window.__ghk_buildRawPacket('OUT', id, ''); // [len:4][wireId:2], fresh offsets
    if (!head) return false;
    const payload = _unhex(tpl);
    const raw = new Uint8Array(6 + payload.length);
    raw.set(new Uint8Array(head.slice(0, 6)), 0);
    raw.set(payload, 6);
    new DataView(raw.buffer).setInt32(0, 2 + payload.length);
    _navSentAt = Date.now();
    _navAwaiting++;
    _navSent++;
    if (window._ws && window._ws.readyState === 1) { window._ws.send(raw.buffer); return true; }
    const ww = window._ws_worker || window._worker;
    if (ww) { const c = raw.buffer.slice(0); ww.postMessage({ __n: 'send', buf: c }, [c]); return true; }
    _navAwaiting--;
    _navSent--;
    return false;
  }

  // Same string-anchor scan as room-deleter.js's _parseMyWorldRooms: a room record is a
  // (name, owner) string pair with exactly one int32 (ownerId) between them, flatId right
  // before the name. HNavigatorRoom continues doorMode(int), userCount(int), maxUsers(int).
  function _scanNavRooms(raw) {
    const bytes = new Uint8Array(raw);
    const dv = new DataView(raw);
    // Jason room names are full of emoji ("💀[01] JASON 💧 Arctic Forest"), so strings are
    // UTF-8: any byte >= 32 is allowed and the run must decode cleanly as UTF-8.
    const strs = [];
    const dec = new TextDecoder('utf-8', { fatal: true });
    for (let i = 0; i < bytes.length - 2; i++) {
      const n = (bytes[i] << 8) | bytes[i + 1];
      if (n <= 0 || n >= 160 || i + 2 + n > bytes.length) continue;
      let ok = true;
      for (let j = 0; j < n; j++) { if (bytes[i + 2 + j] < 32) { ok = false; break; } }
      if (!ok) continue;
      let text;
      try { text = dec.decode(bytes.subarray(i + 2, i + 2 + n)); } catch(_) { continue; }
      strs.push({ off: i, len: n, text: text });
    }
    const rooms = [];
    for (let i = 0; i < strs.length - 1; i++) {
      const a = strs[i], b = strs[i + 1];
      if (b.off !== a.off + 2 + a.len + 4 || a.off < 4) continue;
      const end = b.off + 2 + b.len;
      if (end + 12 > bytes.length) continue;
      const users = dv.getInt32(end + 4);
      const max = dv.getInt32(end + 8);
      if (users < 0 || users > 1000 || max < 0 || max > 10000) continue;
      rooms.push({ flatId: dv.getInt32(a.off - 4), name: a.text, owner: b.text, users: users, max: max });
    }
    return rooms;
  }

  // Passive too: also picks up your own searches in the real navigator.
  window.onPacket('NavigatorSearchResultBlocks', function(p) {
    if (_navAwaiting > 0) { _navAwaiting--; _navReplies++; }
    if (!p.raw) return;
    let rooms;
    try { rooms = _scanNavRooms(p.raw); } catch(_) { return; }
    // Raw sample for the Discovery export, so the reply layout can be decoded properly
    // offline instead of trusting the heuristic scan above.
    if (rooms.some(function(r) { return _isTrackedOwner(r.owner); }) && p.raw.byteLength <= 60000) {
      _navSamples.push({ t: Date.now(), hex: _hex(new Uint8Array(p.raw, 6)), scanned: rooms });
      if (_navSamples.length > 3) _navSamples.shift();
    }
    const cur = _curRoom();
    let hits = 0;
    rooms.forEach(function(r) {
      if (!_isTrackedOwner(r.owner)) return;
      if (!/[\p{L}\p{N}]/u.test(r.name)) return; // ⬛⬛⬛ divider rooms between the worlds
      hits++;
      const R = _room(r.flatId);
      R.name = r.name; R.owned = true; R.owner = r.owner;
      // the room you're in is counted live (and excludes you); don't let this overwrite it
      if (String(r.flatId) !== String(cur)) { R.users = r.users; R.usersAt = Date.now(); }
    });
    if (!hits) return;
    _navReplyAt = Date.now();
    _save();
    if (_open) _render();
  });

  setInterval(function() {
    const learned = _learnedOwners();
    if (!_cfg.live || !learned.length || _navigatorOpen()) return;
    // "Live counts" is its own switch — it no longer depends on the panel being open or on
    // the room you're in having linked teleporters (that tied it to Record, confirmed live)
    if (_navAwaiting > 0 && Date.now() - _navSentAt < NAV_TIMEOUT_MS) return; // still waiting
    if (_navAwaiting > 0) {
      _navAwaiting = 0;
      if (!_navLostLogged) { _navLostLogged = true; _push('navigator reply missing — server may be throttling searches'); }
    } else _navLostLogged = false;
    learned.forEach(function(o) { _sendNavSearch(o); });
  }, NAV_POLL_MS);

  // ── overlay above the teleporter furni ─────────────────────────────────────
  // Positioned off Nitro's own RoomEngine (exposed by core/eval-hook.js), same call
  // nitro-react uses to pin its infostand/name bubbles above room objects.
  let _overlayEl = null;
  const _bubbles = {}; // key -> element
  function _overlayClear() {
    _ovList = []; _ovListAt = 0;
    Object.keys(_bubbles).forEach(function(k) { _bubbles[k].remove(); delete _bubbles[k]; });
  }
  // The engine's coordinates are relative to the room canvas, which isn't necessarily at the
  // page's 0,0 — use the biggest canvas on the page as the room view.
  let _canvasEl = null, _canvasAt = 0;
  function _roomCanvasRect() {
    const now = Date.now();
    if (!_canvasEl || !_canvasEl.isConnected || now - _canvasAt > 2000) {
      _canvasAt = now;
      let best = null, area = 0;
      document.querySelectorAll('canvas').forEach(function(c) {
        const r = c.getBoundingClientRect();
        if (r.width * r.height > area) { area = r.width * r.height; best = c; }
      });
      _canvasEl = best;
    }
    return _canvasEl ? _canvasEl.getBoundingClientRect() : { left: 0, top: 0 };
  }
  // ── fallback positioning: calibrate off your own floor clicks ──────────────
  // When core/eval-hook.js fails to expose window.RoomEngine (its source patch stops
  // matching whenever the game bundle changes), screen positions are worked out from plain
  // isometric geometry instead. Nitro draws tile (x,y) at height z at
  //   sx = (x - y) * S/2,   sy = (x + y) * S/4 - z * S/2      (S = 64, or 32 zoomed out)
  // plus an unknown camera offset. Each floor click gives one sample: the mouse position
  // and — via the MoveAvatar it sends — the tile it was on. The median of those samples'
  // offsets pins the camera; dragging the room shifts every sample by the drag delta.
  const CAL_MAX = 12;
  const CAL_LOCK = 6; // clicks after which consistent clicks stop nudging the scoreboards
  let _calSamples = []; // { cx, cy, x, y, z }
  let _calS = null, _calOff = null;
  let _ptrDown = null, _lastClick = null;
  function _tileZ(x, y) {
    const fp = window.Room && window.Room.floorPlan;
    if (!fp) return 0;
    const row = fp.split(/\r\n|\r|\n/)[y];
    const ch = row && row[x];
    if (!ch || ch === 'x' || ch === 'X') return 0;
    const n = parseInt(ch, 36);
    return isNaN(n) ? 0 : n;
  }
  function _iso(S, x, y, z) { return { x: (x - y) * S / 2, y: (x + y) * S / 4 - z * S / 2 }; }
  function _median(a) { const s = a.slice().sort(function(p, q) { return p - q; }); return s[Math.floor(s.length / 2)]; }
  function _recalibrate() {
    if (!_calSamples.length) { _calOff = null; return; }
    // 64 is Nitro's normal zoom. The FloorHeightMap scale flag turned out NOT to say which
    // zoom you're at (confirmed live: flag said 32, room was drawn at 64), so another scale
    // only wins when the clicks clearly fit it better — a wrong scale's error grows with
    // the distance between clicked tiles, the right one stays within half a tile.
    function fit(S) {
      const mid = _calSamples.length >= 3 ? _median : function(a) { return a.reduce(function(p, q) { return p + q; }, 0) / a.length; };
      const ox = mid(_calSamples.map(function(s) { return s.cx - _iso(S, s.x, s.y, s.z).x; }));
      const oy = mid(_calSamples.map(function(s) { return s.cy - _iso(S, s.x, s.y, s.z).y; }));
      const err = _calSamples.reduce(function(acc, s) {
        const p = _iso(S, s.x, s.y, s.z);
        return acc + Math.hypot(s.cx - p.x - ox, (s.cy - p.y - oy) * 2);
      }, 0) / _calSamples.length;
      return { S: S, ox: ox, oy: oy, err: err };
    }
    let best = fit(64);
    let spread = 0;
    _calSamples.forEach(function(a) { _calSamples.forEach(function(b) { spread = Math.max(spread, Math.abs(a.x - b.x) + Math.abs(a.y - b.y)); }); });
    if (_calSamples.length >= 3 && spread >= 3) {
      [32, 128].forEach(function(S) { const f = fit(S); if (f.err < best.err * 0.6) best = f; });
    }
    _calS = best.S;
    _calOff = _diamondFit(best.S) || { x: best.ox, y: best.oy };
    _storeRoomCal();
  }
  // Every click lands somewhere inside its tile's diamond (half-size S/2 × S/4), so the
  // camera offset must lie inside each sample's diamond — intersecting them pins it down
  // far tighter than a median of where in the tile you happened to click (that median is
  // what made positions drift room to room). In rotated coords u = x/a + y/b,
  // v = x/a − y/b a diamond is just the box |u|,|v| ≤ 1, so the intersection is two
  // intervals. Newest samples first; an older one that contradicts them is dropped.
  function _diamondFit(S) {
    const a = S / 2, b = S / 4, slack = 1.06;
    let uLo = -Infinity, uHi = Infinity, vLo = -Infinity, vHi = Infinity, used = 0;
    for (let i = _calSamples.length - 1; i >= 0; i--) {
      const s = _calSamples[i];
      const p = _iso(S, s.x, s.y, s.z);
      const cx = s.cx - p.x, cy = s.cy - p.y;
      const u = cx / a + cy / b, v = cx / a - cy / b;
      const nuLo = Math.max(uLo, u - slack), nuHi = Math.min(uHi, u + slack);
      const nvLo = Math.max(vLo, v - slack), nvHi = Math.min(vHi, v + slack);
      if (nuLo > nuHi || nvLo > nvHi) break;
      uLo = nuLo; uHi = nuHi; vLo = nvLo; vHi = nvHi; used++;
    }
    if (!used) return null;
    const uo = (uLo + uHi) / 2, vo = (vLo + vHi) / 2;
    return { x: a * (uo + vo) / 2, y: b * (uo - vo) / 2 };
  }
  function _resetCalibration() { _calSamples = []; _calOff = null; _calS = null; _drag = { x: 0, y: 0 }; _calSuspect = null; }

  // Nitro's camera on entering a room depends on the room AND where you arrive (confirmed
  // live: arriving via the right-hand teleporter shows a different part of the room), so a
  // calibration is remembered per room + arrival tile + window size: stored minus whatever
  // you've dragged since arriving, restored the next time you arrive the same way.
  const CAL_KEY = '__ghk_jason_cal';
  let _roomCals = {};
  try { const s = localStorage.getItem(CAL_KEY); if (s) _roomCals = JSON.parse(s) || {}; } catch(_) {}
  let _drag = { x: 0, y: 0 };
  let _calSaveTimer = null;
  let _arriveKey = null;     // "room@x,y" of where you appeared in the current room
  let _arrivePending = null; // room id still waiting for its first own position
  function _storeRoomCal() {
    if (!_arriveKey || !_calOff || !_calS) return;
    _roomCals[_arriveKey] = { S: _calS, x: _calOff.x - _drag.x, y: _calOff.y - _drag.y, w: window.innerWidth, h: window.innerHeight };
    if (_calSaveTimer) return;
    _calSaveTimer = setTimeout(function() {
      _calSaveTimer = null;
      try { localStorage.setItem(CAL_KEY, JSON.stringify(_roomCals)); } catch(_) {}
    }, 1000);
  }
  function _restoreRoomCal(key) {
    const c = _roomCals[key];
    if (!c || c.w !== window.innerWidth || c.h !== window.innerHeight) return false;
    _calS = c.S; _calOff = { x: c.x, y: c.y };
    return true;
  }
  function _onGameCanvas(e) { return e.target && e.target.tagName === 'CANVAS'; }
  window.addEventListener('pointerdown', function(e) {
    // any press can become a click (UI clicks never send MoveAvatar, so they never turn
    // into samples), but only a press on the game canvas can drag the room
    _ptrDown = { x0: e.clientX, y0: e.clientY, ax: 0, ay: 0, drag: false, ui: !_onGameCanvas(e) };
  }, true);
  // The camera follows the mouse 1:1 from where the press started. Track the TOTAL
  // displacement since the press and apply only what isn't applied yet — the old per-move
  // version skipped the first few pixels of every drag (the click/drag threshold), which
  // added up to scoreboards drifting tens of pixels after a lot of dragging.
  function _dragTo(e) {
    const tx = e.clientX - _ptrDown.x0, ty = e.clientY - _ptrDown.y0;
    if (!_ptrDown.drag && Math.abs(tx) + Math.abs(ty) < 4) return; // still a click
    _ptrDown.drag = true;
    if (_ptrDown.ui) return; // dragging a window, not the room
    const dx = tx - _ptrDown.ax, dy = ty - _ptrDown.ay;
    if (!dx && !dy) return;
    _ptrDown.ax = tx; _ptrDown.ay = ty;
    _calSamples.forEach(function(s) { s.cx += dx; s.cy += dy; });
    _drag.x += dx; _drag.y += dy;
    if (_calOff) { _calOff.x += dx; _calOff.y += dy; }
  }
  window.addEventListener('pointermove', function(e) {
    if (_ptrDown && (e.buttons & 1)) _dragTo(e);
  }, true);
  window.addEventListener('pointerup', function(e) {
    if (_ptrDown) {
      _dragTo(e);
      if (!_ptrDown.drag) _lastClick = { x: e.clientX, y: e.clientY, t: Date.now() };
    }
    _ptrDown = null;
  }, true);
  window.addEventListener('resize', _resetCalibration);
  // Mouse wheel over the Jason panels scrolls them. The game grabs the wheel itself (room
  // zoom) so lists like Rooms never scrolled (confirmed live); this capture listener is
  // registered at document_start, before the game's own, and does the scrolling by hand.
  window.addEventListener('wheel', function(e) {
    const panel = e.target && e.target.closest && e.target.closest('#__js, #__js_rd');
    if (!panel) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    for (let el = e.target; el && el !== panel.parentNode; el = el.parentNode) {
      const st = el.nodeType === 1 && getComputedStyle(el);
      if (st && /(auto|scroll)/.test(st.overflowY) && el.scrollHeight > el.clientHeight + 1) {
        const before = el.scrollTop;
        el.scrollTop += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        if (el.scrollTop !== before) return; // scrolled this one; at its end, let the next one up take it
      }
    }
  }, { capture: true, passive: false });
  window.onPacket('MoveAvatar', function(p) {
    if (p.direction !== 'OUT' || !p.raw || !_lastClick || Date.now() - _lastClick.t > 400) return;
    const r = window.makeReader(p.raw);
    if (!r) return;
    let x, y;
    try { x = r.int(); y = r.int(); } catch(_) { return; }
    const s = { cx: _lastClick.x, cy: _lastClick.y, x: x, y: y, z: _tileZ(x, y) };
    _lastClick = null;
    // Once placed, scoreboards only move when a click proves the camera moved — re-fitting on
    // every click made them twitch a few px each time (annoying, confirmed live).
    if (_calOff && _calS && _calSamples.length >= 3) {
      if (_fitsOffset(s, _calS, _calOff)) {
        _calSuspect = null;
        _calSamples.push(s);
        if (_calSamples.length > CAL_MAX) _calSamples.shift();
        // agrees with where they already are: the first few clicks still fine-tune (small
        // steps), after that the scoreboards stay put
        if (_calSamples.length <= CAL_LOCK) _recalibrate();
        return;
      }
      // One odd click is usually a click on a furni sprite (walks to its tile but sits far
      // above the floor). Two odd clicks in a row that agree with each other = the camera
      // really moved (Nitro follows your avatar): start over from those two.
      const prev = _calSuspect;
      _calSuspect = s;
      if (!prev || !_samplesAgree(prev, s, _calS)) return;
      _calSuspect = null;
      _calSamples = [prev, s];
      _recalibrate();
      return;
    }
    _calSamples.push(s);
    if (_calSamples.length > CAL_MAX) _calSamples.shift();
    _recalibrate();
  });
  let _calSuspect = null;
  // Is offset `off` possible for this click, i.e. does the click land inside its tile's
  // diamond (with the same slack _diamondFit uses)?
  function _fitsOffset(s, S, off) {
    const p = _iso(S, s.x, s.y, s.z);
    const cx = s.cx - p.x - off.x, cy = s.cy - p.y - off.y;
    const u = cx / (S / 2) + cy / (S / 4), v = cx / (S / 2) - cy / (S / 4);
    return Math.abs(u) <= 1.12 && Math.abs(v) <= 1.12;
  }
  // Can a single camera offset explain both clicks (their diamonds overlap)?
  function _samplesAgree(a, b, S) {
    const r = function(s) { const p = _iso(S, s.x, s.y, s.z); const cx = s.cx - p.x, cy = s.cy - p.y; return { u: cx / (S / 2) + cy / (S / 4), v: cx / (S / 2) - cy / (S / 4) }; };
    const A = r(a), B = r(b);
    return Math.abs(A.u - B.u) <= 2.12 && Math.abs(A.v - B.v) <= 2.12;
  }
  window.onPacket('RoomReady', function(p) {
    _resetCalibration();
    _arriveKey = null;
    _arrivePending = p.parsed ? p.parsed.roomId : null;
  });
  // first own position in a new room = the arrival tile (see _findSelf)
  function _onArrivedAt(x, y) {
    if (_arrivePending == null || String(_arrivePending) !== String(_curRoom())) return;
    _arriveKey = _arrivePending + '@' + x + ',' + y;
    _arrivePending = null;
    if (!_calOff) _restoreRoomCal(_arriveKey);
  }
  const NUDGE_STEP = 5; // px per arrow click, at normal zoom
  function _calibratedRect(item, T) {
    if (!_calOff || !_calS) return null;
    const z = typeof item.z === 'number' && isFinite(item.z) ? item.z : _tileZ(item.x, item.y);
    const p = _iso(_calS, item.x, item.y, z);
    // No sprite bounds without the room engine, so the bubble floats a typical
    // teleporter's height above its tile; the ◀▲▼▶ nudges (_nudgeFor) fine-tune it.
    const lift = _calS * 2.4;
    // Measured live: click-calibrated tile centres sit a little right of the sprites'
    // visual centre at normal zoom.
    const nudgeX = -_calS * 0.16;
    return { x: p.x + _calOff.x + nudgeX, y: p.y + _calOff.y - lift, w: 0, h: 0 };
  }
  function _applyArrow(o, dir) {
    if (dir === 'l') o.dx -= NUDGE_STEP;
    else if (dir === 'r') o.dx += NUDGE_STEP;
    else if (dir === 'u') o.dy -= NUDGE_STEP;
    else if (dir === 'd') o.dy += NUDGE_STEP;
  }
  function _nudgeFor(typeId) {
    const g = _cfg.ovOff || { dx: 0, dy: 0 };
    const t = (_cfg.typeOff || {})[String(typeId)] || { dx: 0, dy: 0 };
    const k = _calS ? _calS / 64 : 1;
    return { x: (g.dx + t.dx) * k, y: (g.dy + t.dy) * k };
  }

  let _ovReason = '';
  function _objectRect(itemId) {
    const E = window.RoomEngine;
    if (!E) { _ovReason = 'room engine not exposed (eval-hook)'; return null; }
    const rid = (E.activeRoomId != null && E.activeRoomId !== -1) ? E.activeRoomId : _curRoom();
    const id = Number(itemId);
    const dpr = window.devicePixelRatio || 1;
    const c = _roomCanvasRect();
    // Preferred: full sprite bounds (what nitro-react pins its own bubbles to).
    if (typeof E.getRoomObjectBoundingRectangle === 'function') {
      let r = null;
      try { r = E.getRoomObjectBoundingRectangle(rid, id, FLOOR_CATEGORY, ROOM_CANVAS_ID); } catch(e) { _ovReason = 'bounds threw: ' + e.message; }
      if (r && isFinite(r.x) && isFinite(r.y)) return { x: c.left + r.x / dpr, y: c.top + r.y / dpr, w: r.width / dpr, h: r.height / dpr };
      if (!r && !_ovReason) _ovReason = 'bounds returned nothing (room ' + rid + ', item ' + id + ')';
    }
    // Fallback: the object's anchor point only (bubble then sits at its foot + a fixed lift).
    if (typeof E.getRoomObjectScreenLocation === 'function') {
      let p = null;
      try { p = E.getRoomObjectScreenLocation(rid, id, FLOOR_CATEGORY, ROOM_CANVAS_ID); } catch(e) { _ovReason = 'location threw: ' + e.message; }
      if (p && isFinite(p.x) && isFinite(p.y)) return { x: c.left + p.x / dpr, y: c.top + p.y / dpr - 90, w: 0, h: 0 };
    }
    if (typeof E.getRoomObjectBoundingRectangle !== 'function' && typeof E.getRoomObjectScreenLocation !== 'function') _ovReason = 'no position method on RoomEngine';
    return null;
  }
  let _ovList = [], _ovListAt = 0, _ovWarnedRoom = null, _ovStat = null;
  function _overlayTick() {
    requestAnimationFrame(_overlayTick);
    if (!_overlayEl) return;
    const live = {};
    if (_cfg.overlay && _curRoom() != null) {
      // Saved + auto-detected teleporters; rescanning floorItems every frame is wasteful,
      // twice a second is plenty for furni that never move.
      const now = Date.now();
      if (now - _ovListAt > 500) { _ovList = _currentTeles(); _ovListAt = now; }
      let found = 0, placed = 0;
      _ovReason = '';
      _ovList.forEach(function(e) {
        const key = e.key, T = e.T;
        const item = _itemAt(T);
        if (!item) return;
        found++;
        // exact sprite bounds when the room engine is reachable; otherwise the click-
        // calibrated estimate, which is what the d-pad nudges exist to correct
        const exact = _objectRect(item.id);
        const rect = exact || _calibratedRect(item, T);
        if (!rect) return;
        placed++;
        live[key] = true;
        let b = _bubbles[key];
        if (!b) {
          b = document.createElement('div');
          b.className = '__js_bubble';
          // Same classes as nitro-react's own high-score widget (also an ObjectLocationView
          // pinned above a furni), so it picks up the client's native context-menu look.
          b.innerHTML = '<div class="__js_ctx"><div class="__js_ctxh"></div><div class="__js_ctxrow"></div></div>';
          b.__h = b.querySelector('.__js_ctxh');
          b.__r = b.querySelector('.__js_ctxrow');
          _overlayEl.appendChild(b);
          _bubbles[key] = b;
        }
        const head = T.dest != null ? _shortLabel(T.dest) : (T.furni || T.label || '?');
        if (b.__h.textContent !== head) b.__h.textContent = head;
        const best = T.dest != null && _bestDests().has(String(T.dest));
        if (b.__best !== best) { b.__best = best; b.__h.classList.toggle('best', best); }
        const off = T.dest != null && !_inRound(T.dest); // into a world that isn't this round's
        if (b.__off !== off) { b.__off = off; b.style.opacity = off ? '.3' : ''; }
        const bl = _blocks(T.dest, '__js_blks');
        if (b.__r.__html !== bl) { b.__r.innerHTML = bl; b.__r.__html = bl; }
        // nitro-react's ObjectLocationView: centred on the sprite, bottom edge 10px into its top
        const nd = exact ? { x: 0, y: 0 } : _nudgeFor(item.typeId);
        b.style.transform = 'translate(' + Math.round(rect.x + rect.w / 2 + nd.x) + 'px,' + Math.round(rect.y + 10 + nd.y) + 'px) translate(-50%,-100%)';
      });
      _ovStat = { teles: _ovList.length, found: found, placed: placed, reason: _ovReason };
      // Furni found but no screen position from the room engine — log it once per room.
      if (found > placed && _ovWarnedRoom !== _curRoom()) {
        _ovWarnedRoom = _curRoom();
        _push('overlay: no screen position for ' + (found - placed) + ' teleporter(s) — ' + (_ovReason || 'unknown'));
      }
    } else _ovStat = null;
    Object.keys(_bubbles).forEach(function(k) { if (!live[k]) { _bubbles[k].remove(); delete _bubbles[k]; } });
  }

  // Everything needed to see why the overlay isn't showing, as one pasteable blob.
  function _diagnose() {
    const E = window.RoomEngine;
    _startCacheAt = 0;
    const out = { build: BUILD, startRooms: Array.from(_startInfo().set), startRoom: _mainRoomId(), startRoomName: _mainRoomId() ? _roomLabel(_mainRoomId()) : null,
      // every room without "[NN]": what the start-room match sees, char by char
      startCandidates: Object.keys(_data.rooms).filter(function(id) { return !/\[\d+\]/.test(_data.rooms[id].name || ''); }).slice(0, 15).map(function(id) {
        const raw = _data.rooms[id].name || '';
        const n = _norm(raw).trim();
        return { id: id, raw: raw, norm: n, owned: !!_data.rooms[id].owned, match: /^[^\p{L}\p{N}\[]*JASON/u.test(n),
          codes: Array.from(raw).slice(0, 8).map(function(c) { return 'U+' + c.codePointAt(0).toString(16).toUpperCase(); }).join(' ') };
      }),
      at: new Date().toISOString(), dpr: window.devicePixelRatio, overlayOn: _cfg.overlay, room: _curRoom(),
      floorItems: window.Room && window.Room.floorItems ? Object.keys(window.Room.floorItems).length : null,
      ovStat: _ovStat, ovReason: _ovReason, bubbles: Object.keys(_bubbles).length,
      overlayEl: _overlayEl ? { connected: _overlayEl.isConnected, z: getComputedStyle(_overlayEl).zIndex } : null };
    try { const c = _roomCanvasRect(); out.canvas = { left: c.left, top: c.top, width: c.width, height: c.height, px: _canvasEl ? [_canvasEl.width, _canvasEl.height] : null, count: document.querySelectorAll('canvas').length }; } catch(e) { out.canvas = String(e); }
    out.engine = !E ? null : (function() {
      const names = new Set();
      let o = E; for (let d = 0; o && d < 4; d++, o = Object.getPrototypeOf(o)) Object.getOwnPropertyNames(o).forEach(function(n) { names.add(n); });
      const list = Array.from(names);
      let activeRoomId; try { activeRoomId = E.activeRoomId; } catch(e) { activeRoomId = 'threw ' + e.message; }
      return {
        activeRoomId: activeRoomId,
        hasBounds: typeof E.getRoomObjectBoundingRectangle, hasLocation: typeof E.getRoomObjectScreenLocation,
        objectMethods: list.filter(function(n) { return /object|screen|canvas|bound|location|geometry/i.test(n); }).slice(0, 80),
      };
    })();
    out.teles = _currentTeles().map(function(e) {
      const item = _itemAt(e.T);
      const r = { key: e.key, saved: e.saved, label: e.T.label, dest: e.T.dest, furni: e.T.furni, itemId: item ? item.id : null };
      if (item && E) {
        const rid = (E.activeRoomId != null && E.activeRoomId !== -1) ? E.activeRoomId : _curRoom();
        [[rid, 'activeRoomId'], [_curRoom(), 'Room.id'], [String(rid), 'string id']].forEach(function(a) {
          ['getRoomObjectBoundingRectangle', 'getRoomObjectScreenLocation'].forEach(function(m) {
            if (typeof E[m] !== 'function') return;
            try { const v = E[m](a[0], Number(item.id), FLOOR_CATEGORY, ROOM_CANVAS_ID); r[m.replace('getRoomObject', '') + '@' + a[1]] = v ? { x: v.x, y: v.y, w: v.width, h: v.height } : v; }
            catch(err) { r[m.replace('getRoomObject', '') + '@' + a[1]] = 'threw ' + err.message; }
          });
        });
      }
      return r;
    });
    // first few furni here, in case the teleporters aren't among the detected ones
    out.sampleFurni = window.Room && window.Room.floorItems ? Object.values(window.Room.floorItems).slice(0, 30).map(function(f) { return [f.id, f.typeId, f.x, f.y, _furniLabel(f)]; }) : null;
    out.evalHook = window.__gh_evalStats || 'no stats (old eval-hook or it never ran)';
    out.furniSelect = !!window.__gh_FurniSelect;
    out.log = _log.slice(-60);
    // what an Export file used to carry: enough to hardcode the map from
    out.mainRoomId = _mainRoomId();
    out.links = _data.teles;
    out.roomTeles = _data.roomTeles;
    out.radarLog = _radarLog.slice(-40);
    out.sharedMap = { status: _sbStatus, outbox: _sbBox().length };
    out.navigator = { sent: _navSent, replies: _navReplies, lastReplyAgoS: _navReplyAt ? Math.round((Date.now() - _navReplyAt) / 1000) : null, awaiting: _navAwaiting };
    out.jasonStepMs = { used: _jasonStepMs(), samples: (_radar.steps || []).length,
      routes: Object.keys(_radar.trans || {}).map(function(f) { return _shortLabel(f) + ' -> ' + Object.keys(_radar.trans[f]).map(function(t) { return _shortLabel(t) + ' x' + _radar.trans[f][t]; }).join(', '); }) };
    // the safest-next-room maths for the room you're in
    try {
      const D = _jasonDistances(), cur = _curRoom();
      const dd = function(r) { const v = D.dist[String(r)]; return v == null ? 'unreachable' : v; };
      out.safest = { jasonsLocated: D.any, here: dd(cur), yellow: (_bestAt = 0, Array.from(_bestDests())),
        dests: Object.values((_data.teles[String(cur)] || {})).filter(function(T) { return T.dest != null; }).map(function(T) { return _shortLabel(T.dest) + ': ' + dd(T.dest); }),
        sightings: Object.keys(_radar.seen).map(function(k) { const sg = _radar.seen[k]; return sg.name + ' @ ' + sg.roomId + ' (' + Math.round((Date.now() - sg.t) / 1000) + 's, ' + (_isJason(k) ? 'jason' : 'not in list') + ')'; }) };
    } catch(e) { out.safest = String(e); }
    return JSON.stringify(out, null, 1);
  }

  // ── start room ─────────────────────────────────────────────────────────────
  // The start room's name always begins with "🩸 𝐉𝐀𝐒𝐎𝐍" — the rest of it changes (the round
  // time etc.), so that prefix is all that's matched. World rooms have "[NN]" in front.
  // There can be several rooms with that name (confirmed live: Death's 4999947 and the
  // 5048301 actually played in) — every one of them counts as a start room. When ONE start
  // room is needed (to point a world's start-room teleporters at), it's the one with the
  // most teleporter links touching it, then visited, then the room you're in — never just
  // whichever came first in the list.
  let _startCache = null, _startCacheAt = 0; // looked up once a second, not per scoreboard per frame
  function _startInfo() {
    if (Date.now() - _startCacheAt < 1000 && _startCache) return _startCache;
    _startCacheAt = Date.now();
    const set = new Set();
    Object.keys(_data.rooms).forEach(function(id) {
      const n = _norm(_data.rooms[id].name || '').trim();
      // "🩸 𝐉𝐀𝐒𝐎𝐍 …" — matched loosely: any emoji / variation selector / odd space before JASON
      // is fine, world rooms carry "[NN]"
      if (/^[^\p{L}\p{N}\[]*JASON/u.test(n) && !/\[\d+\]/.test(n)) set.add(String(id));
    });
    if (HARDCODED.mainRoomId != null) set.add(String(HARDCODED.mainRoomId));
    let best = HARDCODED.mainRoomId != null ? String(HARDCODED.mainRoomId) : null, bestScore = -1;
    if (best == null) set.forEach(function(id) {
      let score = Object.keys(_data.teles[id] || {}).length * 10;
      Object.keys(_data.teles).forEach(function(r) {
        Object.values(_data.teles[r] || {}).forEach(function(T) { if (String(T.dest) === id) score += 10; });
      });
      if ((_data.roomTeles || {})[id]) score += 5;
      if (String(_curRoom()) === id) score += 3;
      if (String(_data.lastStart) === id) score += 1000; // the start room you were actually in last wins outright
      if (_data.rooms[id] && _data.rooms[id].owned) score += 1;
      if (score > bestScore) { bestScore = score; best = id; }
    });
    return (_startCache = { set: set, main: best });
  }
  function _mainRoomId() { return _startInfo().main; }
  function _isStartRoom(id) { return id != null && _startInfo().set.has(String(id)); }
  // ── Jason radar ────────────────────────────────────────────────────────────
  // A second account (another tab of this same browser) cycles `:stalk <name>` through the
  // Jasons' names. The server then tries to send it to that player's room — which is locked,
  // so instead of entering you get the doorbell prompt, and with it the room. That forward is
  // swallowed (the radar account stays put, no popups) and the sighting is written to
  // localStorage, which every tab of this browser shares: the account you actually play on
  // reads it and shows Jasons per room on the scoreboards.
  //
  // Which packet carries the room isn't confirmed live yet, so several are tried: RoomForward
  // (room id), GetGuestRoomResult (id + name), and any notification/alert/whisper/doorbell
  // packet whose text contains a known room name. Misses are logged with every packet that
  // did arrive, to pin it down from a real run.
  const RADAR_KEY = '__ghk_jason_radar';
  const RADAR_WAIT_MS = 2000; // how long after a :stalk its answer may take before the next one goes out
  // after a stalk without answer (offline / stalk off / slow server): stay quiet this long, so
  // a late answer arrives with nothing pending and is dropped instead of booked on the NEXT name
  const RADAR_LATE_MS = 2500;
  let _radar = { names: [], seen: {}, home: '863864' };
  function _radarLoad() {
    try { const t = localStorage.getItem(RADAR_KEY); if (t) _radar = Object.assign({ names: [], seen: {}, home: '863864' }, JSON.parse(t)); } catch(_) {}
  }
  _radarLoad();
  // Shared between tabs two ways: localStorage (same browser storage) and the extension's
  // background script (core/bridge.js), which also reaches a second account in an incognito
  // window — that one has its own localStorage (live: player tab never saw the radar tab).
  // Tabs MERGE what they get (newest sighting per Jason wins) instead of taking it whole,
  // so a tab with old data can't wipe the radar tab's fresh sightings.
  function _radarSave() {
    const txt = JSON.stringify(_radar);
    try { localStorage.setItem(RADAR_KEY, txt); } catch(_) {}
    window.postMessage({ type: '__ghk_jason_radar_put', data: txt }, '*');
  }
  function _radarMerge(src) {
    if (!src || typeof src !== 'object') return false;
    let changed = false;
    if (Array.isArray(src.names) && (src.namesAt || 0) > (_radar.namesAt || 0)) { _radar.names = src.names.slice(); _radar.namesAt = src.namesAt; changed = true; }
    else if (Array.isArray(src.names) && !src.namesAt && !_radar.namesAt) { // lists from before namesAt: combine
      src.names.forEach(function(n) {
        if (!_radar.names.some(function(x) { return x.toLowerCase() === n.toLowerCase(); })) { _radar.names.push(n); changed = true; }
      });
    }
    if (src.home != null && (src.homeAt || 0) > (_radar.homeAt || 0)) { _radar.home = src.home; _radar.homeAt = src.homeAt; changed = true; }
    Object.keys(src.seen || {}).forEach(function(k) {
      const a = _radar.seen[k], b = src.seen[k];
      if (b && (!a || (b.t || 0) > (a.t || 0))) { _radar.seen[k] = b; changed = true; }
    });
    Object.keys(src.miss || {}).forEach(function(k) {
      _radar.miss = _radar.miss || {};
      if ((src.miss[k] || 0) > (_radar.miss[k] || 0)) { _radar.miss[k] = src.miss[k]; changed = true; }
    });
    if ((src.steps || []).length > (_radar.steps || []).length) _radar.steps = src.steps.slice();
    Object.keys(src.trans || {}).forEach(function(f) {
      const tr = (_radar.trans = _radar.trans || {}), row = (tr[f] = tr[f] || {});
      Object.keys(src.trans[f]).forEach(function(t) { row[t] = Math.max(row[t] || 0, src.trans[f][t]); });
    });
    Object.keys(src.departed || {}).forEach(function(r) {
      const dep = (_radar.departed = _radar.departed || {});
      const have = (dep[r] = dep[r] || []);
      src.departed[r].forEach(function(x) { if (!have.some(function(y) { return y.key === x.key && y.left === x.left; })) have.push(x); });
    });
    return changed;
  }
  function _radarReceive(txt) {
    let src = null;
    try { src = JSON.parse(txt); } catch(_) { return; }
    if (!_radarMerge(src)) return;
    try { localStorage.setItem(RADAR_KEY, JSON.stringify(_radar)); } catch(_) {} // no re-broadcast
    _telesSig = null; _planStamp++;
  }
  window.addEventListener('storage', function(e) { if (e.key === RADAR_KEY && e.newValue) _radarReceive(e.newValue); });
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data) return;
    if (e.data.type === '__ghk_jason_radar_in') _radarReceive(e.data.data);
    else if (e.data.type === '__ghk_jason_radar_hello') _radarSave(); // a new tab asks for what we know
  });
  // a fresh tab: ask the others for their radar (and give them ours)
  setTimeout(function() { window.postMessage({ type: '__ghk_jason_radar_put', data: JSON.stringify(_radar), hello: true }, '*'); }, 1500);
  // a sighting counts until the whole name list has gone round ~4 times without refreshing it
  function _radarStaleMs() { return Math.max(15000, Math.ceil(_radar.names.length / RADAR_BATCH) * (RADAR_COOLDOWN_MS + 400) * 4); }
  function _isJason(key) { return _radar.names.some(function(n) { return n.toLowerCase() === key; }); }
  // ── round ──────────────────────────────────────────────────────────────────
  // Only ONE world is playable per round, even though the start room has teleporters into
  // every world. "Start round" waits for the first trip from the start room into a world
  // (or takes the world you're already standing in); from then on only that world + the
  // start rooms count for Jasons, distances and the safest route, and start-room teleporters
  // into other worlds are dimmed. "End round" forgets the world again — the learned map stays.
  function _round() { return _data.round || (_data.round = { on: false, world: null }); }
  // A reload or a fresh login always ends the round (the next one may be a different world).
  _data.round = { on: false, world: null };
  window.onPacket('UserObject', function() {
    if (_round().on) { _push('-- relogged: round ended --'); _roundEnd(); }
  });
  function _roundWorld() { const r = _round(); return r.on ? r.world : null; }
  function _inRound(rid) {
    const w = _roundWorld();
    return !w || rid == null || _isStartRoom(rid) || _worldOf(rid) === w;
  }
  function _roundStart() {
    const r = _round();
    r.on = true; r.world = _worldOf(_curRoom()) || null;
    _save();
    _push(r.world ? '-- round started: world ' + r.world + ' --' : '-- round started — walk from the start room into this round\u2019s world --');
  }
  function _roundEnd() {
    const r = _round();
    _push('-- round ended' + (r.world ? ': forgot world ' + r.world : '') + ' --');
    r.on = false; r.world = null;
    _save();
  }

  function _jasonsIn(rid) {
    if (rid == null || !_inRound(rid)) return 0;
    const now = Date.now(), stale = _radarStaleMs();
    let n = 0;
    Object.keys(_radar.seen).forEach(function(k) {
      const sg = _radar.seen[k];
      if (_isJason(k) && !sg.left && sg.roomId != null && String(sg.roomId) === String(rid) && now - sg.t < stale) n++; // 'left' = just gone through a teleporter here
    });
    return n;
  }
  // Jasons one teleporter beyond `rid` (not counting `rid` itself or the room you're in).
  // known = false when rid's own teleporters haven't been walked yet; allMain = every one of
  // them is sitting in the main room (shown as a blue bar — a different kind of threat).
  function _jasonsBeyond(rid) {
    const out = rid != null ? _data.teles[String(rid)] : null;
    const here = String(_curRoom()), seen = {}, main = _mainRoomId();
    let n = 0, known = false, inMain = 0;
    if (out) Object.values(out).forEach(function(T) {
      if (T.dest == null) return;
      known = true;
      const d = String(T.dest);
      if (d === String(rid) || d === here || seen[d]) return;
      seen[d] = true;
      const j = _jasonsIn(d);
      n += j;
      if (_isStartRoom(d)) inMain += j;
    });
    return { n: n, known: known, allMain: n > 0 && inMain === n };
  }
  // ── safest next room ───────────────────────────────────────────────────────
  // Multi-source BFS over every known teleporter link (both directions, start room
  // included) from all rooms with a located Jason: dist[room] = teleporter hops to the
  // nearest Jason. The teleporters here whose destination is furthest from any Jason get a
  // yellow scoreboard header — but only if that's further than the room you're already in
  // (staying put is then just as good). Ties: all of them. No located Jasons: nothing.
  let _bestAt = 0;
  function _jasonDistances() {
    const adj = {};
    const link = function(a, b) { (adj[a] = adj[a] || new Set()).add(b); (adj[b] = adj[b] || new Set()).add(a); };
    Object.keys(_data.teles).forEach(function(from) {
      if (!_inRound(from)) return;
      Object.values(_data.teles[from] || {}).forEach(function(T) { if (T.dest != null && _inRound(T.dest)) link(String(from), String(T.dest)); });
    });
    // seeded straight from the radar's sightings — a Jason's room needn't be one we've ever
    // stored (it used to only look in _data.rooms, so a Jason in an unvisited room counted
    // for nothing and nothing ever went yellow — confirmed live)
    const dist = {}, queue = [];
    const now = Date.now(), stale = _radarStaleMs();
    Object.keys(_radar.seen).forEach(function(k) {
      const sg = _radar.seen[k];
      if (!_isJason(k) || sg.roomId == null || now - sg.t >= stale) return;
      const rid = String(sg.roomId);
      if (!_inRound(rid)) return; // a Jason in another world can't reach this round
      if (dist[rid] == null) { dist[rid] = 0; queue.push(rid); }
    });
    for (let i = 0; i < queue.length; i++) {
      const r = queue[i];
      (adj[r] || []).forEach(function(n) { if (dist[n] == null) { dist[n] = dist[r] + 1; queue.push(n); } });
    }
    return { dist: dist, any: queue.length > 0 };
  }
  // Safest move — a risk model, not hop counting. Every located Jason is assumed to wander:
  // each step it takes one of its room's teleporters, all equally likely (a room with many
  // exits — like the start room's 6 — sends it towards any one of them only rarely). That
  // gives, per step t, the expected number of Jasons in each room; the risk of being in a
  // room at step t is that, plus half of the Jasons already there a step earlier (they may
  // just stay). The start room is different: Jasons can't tag you there, but its moving
  // furni can kill you, so it carries a fixed START_RISK instead — great when you're boxed in,
  // a bad place to camp when it's quiet.
  // Each teleporter here is scored as risk on arrival + 0.6 × the best next step from there
  // (another teleporter or staying), and compared with staying put; the best one(s) go
  // yellow only if they beat staying by a clear margin.
  const START_RISK = 0.25, RISK_MARGIN = 0.05, RISK_STEPS = 3;
  // the start room is a short escape hatch, not a hiding place (user): a small Jason-level
  // risk to go in, a lot more for each step you'd stay
  const START_J = 0.12, START_STAY = 0.3;
  const FAR = 99; // kept for the Diagnose distance view
  let _planCache = null;
  function _riskOut(r) {
    const set = new Set();
    Object.values(_data.teles[String(r)] || {}).forEach(function(T) { if (T.dest != null && String(T.dest) !== String(r) && _inRound(T.dest)) set.add(String(T.dest)); });
    return Array.from(set);
  }
  // Every teleporter in a room as one equally likely choice for a Jason: the known ones by
  // destination, the not-yet-linked ones as null ("somewhere else"). Counted per teleporter,
  // so 2 to A + 1 to B is A 2/3. The room's full teleporter list comes from the per-room
  // record kept on every visit (and the shared map); teleporters into another world don't
  // count during a round — no one can take them.
  function _jasonChoices(r) {
    const keys = new Set();
    ((_data.roomTeles || {})[String(r)] || []).forEach(function(t) { keys.add(t.key); });
    Object.keys(_data.teles[String(r)] || {}).forEach(function(k) { keys.add(k); });
    const list = [];
    keys.forEach(function(k) {
      const T = (_data.teles[String(r)] || {})[k];
      if (T && T.dest != null) { if (_inRound(T.dest) && String(T.dest) !== String(r)) list.push(String(T.dest)); }
      else list.push(null);
    });
    return list;
  }
  // A sighting is only exact the moment it's made: one that's JASON_STEP_MS old counts as a
  // Jason who may already have taken a teleporter, spread over that room's exits (up to 3
  // steps for very old ones). A Jason just seen LEAVING your room is spread over your room's
  // exits right away.
  // How long a Jason takes per teleporter isn't fixed (obstacles in front of each one) — so
  // it's measured: whenever a sighting shows a Jason in a NEW room, the time he spent in the
  // previous one is kept; the median of the last 20 is the step time (12s until measured).
  function _jasonStepMs() {
    const s = (_radar.steps || []).slice().sort(function(a, b) { return a - b; });
    if (s.length < 3) return 12000;
    return Math.max(4000, Math.min(60000, s[Math.floor(s.length / 2)]));
  }
  // Live crowd: players in a room (Jasons not counted). Per-room dwell averages were rejected
  // (user): they mostly say how busy the room happened to be.
  function _playersIn(r) {
    const R = _data.rooms[String(r)];
    return R && R.users != null ? Math.max(0, R.users - _jasonsInCount(r)) : 0;
  }
  // More → Risk: route choices + the parts of the Jason model, each switchable
  // [key, label, tooltip, default]
  const RISK_ASPECTS = [
    ['noStart',  'Avoid start room',             'only route through the start room when there’s really no other way', false],
    ['noCannon', 'Avoid cannon rooms w/ players', 'only enter a cannon room with players in it when there’s really no other way', false],
    ['exits',    'Prefer many teleporters',      'rooms with more teleporters are harder to get cornered in', false],
    ['start',    'Start room risk',              'moving furni: a short escape, not a place to stay', true],
    ['cannons',  'Cannon risk',                  'cannons are dangerous with other players around', true],
    ['pull',     'Jasons follow crowds',         'Jasons head for rooms with players (unconfirmed)', false],
    ['routes',   'Logged Jason routes',          'teleporters Jasons were seen taking count extra (unconfirmed)', false],
    ['aging',    'Old sightings move on',        'an old sighting may already have moved on', true],
  ];
  function _on(aspect) {
    const v = _cfg.risk && _cfg.risk[aspect];
    if (typeof v === 'boolean') return v;
    const a = RISK_ASPECTS.filter(function(x) { return x[0] === aspect; })[0];
    return a ? a[3] : true;
  }
  // weight of a Jason in room `from` picking the teleporter to `to`: rooms with players pull,
  // and teleporters Jasons were actually seen taking (logged A -> B moves) count extra
  function _choiceWeight(from, to) {
    if (to == null) return 1;
    const seen = ((_radar.trans || {})[String(from)] || {})[String(to)] || 0;
    // players pull him less (0.25 each) than they distract him once he's there (0.5 each, see
    // risk() in _safePlan) — the busy lane really is the safer one (user)
    return (_on('pull') ? 1 + 0.25 * _playersIn(to) : 1) * (_on('routes') ? 1 + 0.5 * Math.min(seen, 6) : 1);
  }
  // A Jason leaving room R: kept for a minute so R's (possibly older) navigator count can
  // still be corrected for him — see _jasonsInCount
  function _noteDeparture(key, rid, arrivedAt, leftAt) {
    const dep = (_radar.departed = _radar.departed || {});
    const lst = (dep[String(rid)] = (dep[String(rid)] || []).filter(function(x) { return leftAt - x.left < 60000 && x.key !== key; }));
    lst.push({ key: key, at: arrivedAt || leftAt, left: leftAt });
  }
  // Jasons included in room r's player count. That count comes from the navigator and can be
  // a few seconds old (sometimes stale until the real navigator is opened — confirmed live):
  // a Jason who was there when it was counted and has left since is still in it; one who
  // only arrived after it isn't in it yet. Counting either way wrong showed a "1 normal
  // player" right after a Jason walked out.
  function _jasonsInCount(r) {
    const R = _data.rooms[String(r)];
    const at = R && R.usersAt ? R.usersAt : Date.now();
    const now = Date.now(), stale = _radarStaleMs();
    let n = 0;
    Object.keys(_radar.seen).forEach(function(k) {
      const sg = _radar.seen[k];
      if (!_isJason(k) || sg.left || sg.roomId == null || String(sg.roomId) !== String(r) || now - sg.t >= stale) return;
      if ((sg.firstAt || sg.t) <= at + 500) n++; // there when counted
    });
    ((_radar.departed || {})[String(r)] || []).forEach(function(x) {
      if (_isJason(x.key) && x.at <= at + 500 && x.left > at) n++; // counted, then left
    });
    return n;
  }
  // every sighting goes through here so room changes can be timed
  function _setSighting(key, sg) {
    const prev = _radar.seen[key];
    if (prev && prev.roomId != null && !prev.left && (sg.left || String(prev.roomId) !== String(sg.roomId))) {
      _noteDeparture(key, prev.roomId, prev.firstAt || prev.t, sg.t);
    }
    if (prev && prev.roomId != null && sg.roomId != null && !sg.left) {
      if (String(prev.roomId) === String(sg.roomId) && !prev.left) sg.firstAt = prev.firstAt || prev.t;
      else {
        const since = prev.firstAt || prev.t, d = sg.t - since;
        if (d > 1500 && d < 120000) {
          (_radar.steps = _radar.steps || []).push(d); if (_radar.steps.length > 20) _radar.steps.shift();
        }
        // which teleporter Jasons actually take: count A -> B when B is one hop from A
        const from = String(prev.roomId), to = String(sg.roomId);
        if (_jasonChoices(from).indexOf(to) !== -1) {
          const tr = (_radar.trans = _radar.trans || {});
          const row = (tr[from] = tr[from] || {});
          row[to] = (row[to] || 0) + 1;
        }
      }
    }
    if (!sg.firstAt) sg.firstAt = sg.t;
    _radar.seen[key] = sg;
  }
  function _walkStep(prev) {
    const next = {};
    Object.keys(prev).forEach(function(r) {
      const ch = _jasonChoices(r);
      if (!ch.length) { next[r] = (next[r] || 0) + prev[r]; return; } // no teleporter known: stays
      // he always moves on (user: a Jason doesn't wait at players, he follows them out)
      const moving = prev[r];
      const ws = ch.map(function(m) { return _choiceWeight(r, m); });
      const tot = ws.reduce(function(a, b) { return a + b; }, 0);
      ch.forEach(function(m, i) { if (m != null) next[m] = (next[m] || 0) + moving * ws[i] / tot; }); // null: gone elsewhere
    });
    return next;
  }
  function _jasonWalk() {
    const now = Date.now(), stale = _radarStaleMs();
    const P0 = {};
    let any = false;
    Object.keys(_radar.seen).forEach(function(k) {
      const sg = _radar.seen[k];
      if (!_isJason(k) || sg.roomId == null || now - sg.t >= stale || !_inRound(sg.roomId)) return;
      any = true;
      let dist = {}; dist[String(sg.roomId)] = 1;
      const steps = Math.min(3, (_on('aging') ? Math.floor((now - sg.t) / _jasonStepMs()) : 0) + (sg.left ? 1 : 0));
      for (let i = 0; i < steps; i++) dist = _walkStep(dist);
      Object.keys(dist).forEach(function(r) { P0[r] = (P0[r] || 0) + dist[r]; });
    });
    const P = [P0];
    for (let t = 1; t <= RISK_STEPS; t++) P.push(_walkStep(P[t - 1]));
    return { P: P, any: any };
  }

  // Jasons in YOUR room are tracked live off the room's own packets — no waiting for the
  // radar: entering sets their room to here, leaving marks them as just gone through one of
  // this room's teleporters. Written to the shared radar store, so every tab gets it.
  const _idxName = {}; // room index -> name, for UserRemove (the shared parser drops the user first)
  function _jasonSeenHere(name, left) {
    const key = String(name).toLowerCase();
    if (!_isJason(key)) return;
    const cur = _curRoom();
    if (cur == null) return;
    _setSighting(key, { name: name, roomId: cur, roomName: _roomLabel(cur), t: Date.now(), via: left ? 'left your room' : 'in your room', left: !!left });
    _radarSave();
    _planStamp++; _telesSig = null;
  }
  window.onPacket('Users', function() {
    setTimeout(function() {
      Object.values((window.Room && window.Room.users) || {}).forEach(function(u) {
        if (!u || !u.isUser || !u.name) return;
        _idxName[u.index] = u.name;
        _jasonSeenHere(u.name, false);
      });
    }, 40);
  });
  window.onPacket('UserRemove', function(p) {
    if (!p.parsed || p.parsed.index == null) return;
    const name = _idxName[p.parsed.index];
    delete _idxName[p.parsed.index];
    if (name) _jasonSeenHere(name, true);
  });
  window.onPacket('RoomReady', function() { Object.keys(_idxName).forEach(function(k) { delete _idxName[k]; }); });
  function _safePlan() {
    if (_planCache && _planCache.stamp === _planStamp && Date.now() - _bestAt < 100) return _planCache;
    _bestAt = Date.now();
    const plan = { stamp: _planStamp, firsts: new Set(), path: [], target: null, targetRisk: null, hereRisk: null, located: false };
    const cur = _curRoom();
    const W = _jasonWalk();
    plan.located = W.any;
    if (!W.any || cur == null) return (_planCache = plan);
    const here = String(cur);
    // Two layers (user): j = the real danger, a Jason getting you; o = possible dangers (the
    // start room's moving furni, cannons with people around). A lower j ALWAYS wins — even if
    // the way goes through the start room or a cannon room; o only decides between options
    // whose Jason risk is (practically) equal.
    const risk = function(room, t) {
      // no tagging in the start room, but its moving furni are a real danger too: a small
      // Jason-level risk on arrival (more for every extra step — see START_STAY below)
      if (_isStartRoom(room)) return _on('start') ? { j: START_J, o: START_RISK } : { j: 0, o: 0 };
      const tt = Math.min(t, RISK_STEPS);
      const jasons = (W.P[tt][room] || 0) + 0.5 * (W.P[tt - 1][room] || 0);
      // players don't change the Jason risk (user: crowd choices are made by hand) — only cannons use them
      const others = _playersIn(room); // your own room's count already leaves you out
      // cannons only hurt when someone's there to fire them: 0.06 per cannon per player, max 0.5
      const cannons = Math.min(3, ((_data.roomCannons || {})[String(room)]) || 0);
      const r = { j: Math.min(1, jasons), o: _on('cannons') ? Math.min(0.5, 0.06 * cannons * others) : 0 };
      const teles = (_data.roomTeles || {})[String(room)];
      if (_on('exits') && teles) { // more teleporters: less Jason risk, and a tie-break when there's none (rooms never seen: neutral)
        const n = teles.length;
        r.j /= 1 + 0.1 * Math.min(n, 8);
        r.o += 0.03 * Math.max(0, 4 - n);
      }
      return r;
    };
    // "Avoid …" isn't a wall (user): an avoided room costs AVOID_J extra Jason risk per step,
    // so you only get sent there when everything else is clearly worse
    const AVOID_J = 0.3;
    const avoided = function(room) {
      if (_on('noStart') && _isStartRoom(room)) return true;
      return _on('noCannon') && ((_data.roomCannons || {})[String(room)] || 0) > 0 && _playersIn(room) > 0;
    };
    const exits = _riskOut;
    const J_EPS = 0.02; // Jason risks closer than this count as equal
    const less = function(a, b) { return a.j < b.j - J_EPS || (Math.abs(a.j - b.j) <= J_EPS && a.o < b.o - 1e-9); };
    // value of being in `room` at step t, then playing on as well as possible for `depth` more
    // steps (staying or taking any known teleporter each time); later steps weigh 0.6× less
    const LOOKAHEAD = 2; // + the step of arriving = 3 steps
    const V = function(room, t, depth) {
      const r = risk(room, t);
      if (avoided(room)) r.j += AVOID_J;
      if (depth === 0) return { j: r.j, o: r.o, path: [] };
      let best = V(room, t + 1, depth - 1), bestTo = room;
      // you can't hang around in the start room: every extra step there costs more
      if (_isStartRoom(room) && _on('start')) best = { j: best.j + START_STAY, o: best.o, path: best.path };
      exits(room).forEach(function(m) { const x = V(m, t + 1, depth - 1); if (less(x, best)) { best = x; bestTo = m; } });
      return { j: r.j + 0.6 * best.j, o: r.o + 0.6 * best.o, path: [bestTo].concat(best.path) };
    };
    const stay = V(here, 1, LOOKAHEAD);
    if (_isStartRoom(here) && _on('start')) stay.j += START_STAY; // already in it: staying on is the costly part
    plan.hereRisk = stay.j; plan.hereOther = stay.o;
    let best = null;
    const scored = exits(here).map(function(n) { const v = V(n, 1, LOOKAHEAD); if (!best || less(v, best)) best = v; return { n: n, v: v }; });
    // move only if it's clearly less Jason risk — or the same Jason risk and clearly less of the rest
    const worth = best && (best.j < stay.j - RISK_MARGIN || (Math.abs(best.j - stay.j) <= J_EPS && best.o < stay.o - RISK_MARGIN));
    if (!worth) return (_planCache = plan); // staying is as good
    scored.forEach(function(x) { if (Math.abs(x.v.j - best.j) <= 1e-9 && Math.abs(x.v.o - best.o) <= 1e-9) plan.firsts.add(x.n); });
    const first = scored.filter(function(x) { return plan.firsts.has(x.n); })[0];
    plan.target = first.n; plan.targetRisk = first.v.j; plan.targetOther = first.v.o;
    plan.path = [first.n];
    first.v.path.forEach(function(r) { if (r !== plan.path[plan.path.length - 1]) plan.path.push(r); });
    return (_planCache = plan);
  }
  function _bestDests() { return _safePlan().firsts; }

  function _jasonColor(n) {
    return n <= 0 ? null : n === 1 ? '#e53935' : n === 2 ? '#c62828' : n === 3 ? '#961c1c' : '#6a1010';
  }
  // the "one room further" block: same idea in orange, darker per Jason
  function _jasonFarColor(n) {
    return n <= 0 ? null : n === 1 ? '#fb8c00' : n === 2 ? '#e67300' : n === 3 ? '#c25e00' : '#934600';
  }
  // [players in next room] [Jasons in next room] [Jasons one room further]
  function _blocks(dest, cls) {
    if (dest == null) return '<span class="' + cls + '"><span class="__js_blk unk">?</span><span class="__js_blk unk">?</span><span class="__js_blk unk">?</span></span>';
    const R = _data.rooms[String(dest)];
    const j1 = _jasonsIn(dest), j2 = _jasonsBeyond(dest);
    // the room's user count includes the Jasons in it — they're shown in their own block, so
    // the first block is everyone else (confirmed live: 1 Jason alone showed as "1 | 1")
    const p = R && R.users != null ? Math.max(0, R.users - _jasonsInCount(dest)) : null;
    const jb = function(n, known, tip, far, mainBar) {
      const c = far ? _jasonFarColor(n) : _jasonColor(n);
      return '<span class="__js_blk ' + (c ? 'j' : 'z') + (known ? '' : ' guess') + (mainBar ? ' mainj' : '') + '"' + (c ? ' style="background:' + c + '"' : '') + ' title="' + tip + '">' + (known ? n : '?') + '</span>';
    };
    return '<span class="' + cls + '">' +
      '<span class="__js_blk ' + (p == null ? 'unk' : p > 0 ? 'g' : 'z') + '" title="players in that room (Jasons not counted)">' + (p == null ? '?' : p) + '</span>' +
      jb(j1, true, 'Jasons in that room', false, j1 > 0 && _isStartRoom(dest)) + // blue bar: that room is the main/start room
      jb(j2.n, j2.known, j2.known ? 'Jasons one teleporter further' : 'that room’s teleporters aren’t linked yet', true, j2.known && j2.allMain) +
      '</span>';
  }

  // radar engine — only runs in the tab where Start was pressed
  // One :stalk, its answer (or RADAR_WAIT_MS without one), a 0.8s cooldown, the next name.
  // Batching several stalks at once was tried and didn't work live; the queue below still
  // matches answers first-in-first-out should RADAR_BATCH ever go above 1 again.
  const RADAR_GAP_MS = 100;
  const RADAR_BATCH = 1;         // :stalks per batch — 3 at once didn't work live, so one at a time
  const RADAR_COOLDOWN_MS = 800; // pause between batches
  let _radarOn = false, _radarIdx = -1, _radarTimer = null;
  let _radarQueue = []; // [{ name, t, saw }] stalks sent, answer not seen yet — oldest first
  let _radarQuietUntil = 0;
  const _radarLog = [];
  function _rlog(line) {
    _radarLog.push(new Date().toTimeString().slice(0, 8) + '  ' + line);
    if (_radarLog.length > 200) _radarLog.shift();
  }
  function _radarExpire() {
    const now = Date.now();
    while (_radarQueue.length && now - _radarQueue[0].t >= RADAR_WAIT_MS) {
      const q = _radarQueue.shift();
      _radarQuietUntil = now + RADAR_LATE_MS;
      (_radar.miss = _radar.miss || {})[q.name.toLowerCase()] = now;
      _radarSave();
      _rlog(q.name + ': no room found — packets seen: ' + (q.saw.join(', ') || 'none'));
    }
  }
  function _radarPending() { _radarExpire(); return _radarQueue.length > 0; }
  function _radarHit(roomId, roomName, via) {
    _radarExpire();
    const pd = _radarQueue.shift();
    if (!pd) return;
    if (roomId == null && roomName) roomId = _roomIdByText(roomName);
    const key = pd.name.toLowerCase();
    _setSighting(key, { name: pd.name, roomId: roomId, roomName: roomName || (roomId != null ? _roomLabel(roomId) : null), t: Date.now(), via: via });
    _radarSave();
    _telesSig = null;
    _planStamp++;
    if (_radar.miss) delete _radar.miss[key];
    _rlog(pd.name + ' → ' + (roomId != null ? _shortLabel(roomId) : (roomName || '?')) + '  (' + via + ', ' + (Date.now() - pd.t) + 'ms)');
  }
  function _radarSendStalk(name) {
    if (!_radarOn) return;
    const id = _outId('Chat');
    if (id === null) { _rlog('Chat packet id unknown — not connected yet?'); return; }
    _radarQueue.push({ name: name, t: Date.now(), saw: [] });
    window.sendPacket('OUT', id, '{s:":stalk ' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"}{i:0}');
  }
  // The radar account has a home room (default 863864). A :stalk into an OPEN room really
  // takes it there, and from then on its next ":stalk x" would be said out loud in that room
  // (confirmed live) — so away from home it never stalks, and it walks itself straight back.
  const HOME_RETRY_MS = 3000;
  let _homeSentAt = 0;
  function _radarAtHome() {
    const home = String(_radar.home || '').trim();
    return !home || String(_curRoom()) === home;
  }
  function _radarGoHome(why) {
    const home = parseInt(_radar.home, 10);
    if (!Number.isFinite(home) || Date.now() - _homeSentAt < HOME_RETRY_MS) return;
    const id = _outId('OpenFlatConnection');
    if (id === null) return;
    _homeSentAt = Date.now();
    _radarQueue = [];
    window.sendPacket('OUT', id, '{i:' + home + '}{b:false}{b:false}');
    _rlog('not in home room ' + home + (why ? ' (' + why + ')' : '') + ' — going back, stalking paused');
  }
  window.onPacket('RoomReady', function(p) {
    if (!_radarOn || !p.parsed || _radarAtHome()) return;
    setTimeout(function() { if (_radarOn && !_radarAtHome()) _radarGoHome('landed in #' + p.parsed.roomId); }, 300);
  });
  function _radarTick() {
    _radarTimer = null;
    if (!_radarOn) return;
    _radarTimer = setTimeout(_radarTick, RADAR_COOLDOWN_MS);
    if (!_radarAtHome()) { _radarGoHome(); return; } // never :stalk out loud in someone else's room
    if (!_radar.names.length || _radarPending()) return; // previous batch still answering
    if (Date.now() < _radarQuietUntil) return; // a late answer may still come in
    const n = Math.min(RADAR_BATCH, _radar.names.length);
    for (let i = 0; i < n; i++) {
      _radarIdx = (_radarIdx + 1) % _radar.names.length;
      const name = _radar.names[_radarIdx];
      if (i === 0) _radarSendStalk(name);
      else setTimeout(function() { _radarSendStalk(name); }, i * RADAR_GAP_MS);
    }
  }
  function _radarSetOn(on) {
    _radarOn = on;
    _radarQueue = [];
    if (_radarTimer) { clearTimeout(_radarTimer); _radarTimer = null; }
    _rlog(on ? '-- radar started (' + _radar.names.length + ' names, ' + RADAR_BATCH + ' per batch, ' + (RADAR_COOLDOWN_MS / 1000) + 's cooldown) --' : '-- radar stopped --');
    if (on) _radarTick();
  }
  // every UTF-8 string in a packet body, for matching room names in notification texts
  function _pktStrings(raw) {
    const bytes = new Uint8Array(raw), out = [];
    const dec = new TextDecoder('utf-8', { fatal: true });
    for (let i = 6; i < bytes.length - 2; i++) {
      const n = (bytes[i] << 8) | bytes[i + 1];
      if (n < 3 || n > 400 || i + 2 + n > bytes.length) continue;
      let ok = true;
      for (let j = 0; j < n; j++) { const c = bytes[i + 2 + j]; if (c < 32 && c !== 10 && c !== 13 && c !== 9) { ok = false; break; } }
      if (!ok) continue;
      try { out.push(dec.decode(bytes.subarray(i + 2, i + 2 + n))); i += 1 + n; } catch(_) {}
    }
    return out;
  }
  // Room whose name (or its "<name>" part, e.g. "Arctic Forest") appears in a text.
  function _roomIdByText(text) {
    let best = null, bestLen = 0;
    Object.keys(_data.rooms).forEach(function(k) {
      const full = _data.rooms[k].name;
      if (!full) return;
      const m = /JASON[^\p{L}\p{N}]*(\S.*)$/u.exec(_norm(full));
      [full, _norm(full), m ? m[1].trim() : null].forEach(function(cand) {
        if (cand && cand.length >= 4 && cand.length > bestLen && (text.indexOf(cand) !== -1 || _norm(text).indexOf(cand) !== -1)) { best = k; bestLen = cand.length; }
      });
    });
    return best;
  }
  window.onPacket('RoomForward', function(p) {
    if (!_radarPending() || p.direction !== 'IN' || !p.raw) return;
    const r = window.makeReader(p.raw);
    try { _radarHit(r.int(), null, 'RoomForward'); } catch(_) {}
  });
  window.onPacket('GetGuestRoomResult', function(p) {
    if (!_radarPending() || !p.parsed || !p.parsed.room || p.parsed.entered) return;
    _radarHit(p.parsed.room.flatId, p.parsed.room.roomName, 'GetGuestRoomResult');
  });
  if (window.PacketStore && window.PacketStore.subscribe) {
    window.PacketStore.subscribe(function(p) {
      if (!_radarPending() || p.direction !== 'IN' || !p.name) return;
      if (/^(Users|UserUpdate|UserRemove|Objects|ObjectUpdate|ObjectAdd|ObjectRemove|Ping|Pong)$/.test(p.name)) return;
      _radarQueue[0].saw.push(p.name);
      if (!/Notification|Alert|Whisper|Chat|Shout|Error|Doorbell|Broadcast|Follow|CantConnect|Flat|Forward|Message/i.test(p.name) || !p.raw) return;
      const text = _pktStrings(p.raw).join(' | ');
      const rid = _roomIdByText(text);
      if (rid != null) _radarHit(rid, null, p.name);
      else if (text) _rlog('  ' + p.name + ': "' + text.slice(0, 120) + '"');
    });
  }
  // Keep the radar account where it is: swallow the forward/doorbell the stalk triggers.
  (function _radarBlock() {
    ['RoomForward', 'GetGuestRoomResult', 'Doorbell'].forEach(function(name) {
      if (!window.PKT || !window.PKT.IN) return;
      let id = null;
      for (const k in window.PKT.IN) if (window.shortName(window.PKT.IN[k], 'IN') === name) { id = parseInt(k); break; }
      if (id === null) return;
      const prev = window._blockIncomingFilters[id];
      window._blockIncomingFilters[id] = function(raw) {
        if (prev !== undefined && (typeof prev === 'function' ? prev(raw) : true)) return true;
        return _radarPending();
      };
    });
  })();

  // ── logged rooms: delete + undo ────────────────────────────────────────────
  // A "logged room" is a room with at least one teleporter linked out of it. Deleting one
  // drops its teleporters AND every link pointing into it, so it's as if it was never
  // walked; each delete goes on an undo stack (kept across reloads) so it can be restored.
  const TRASH_KEY = '__ghk_jason_trash';
  let _trash = [];
  try { const t = localStorage.getItem(TRASH_KEY); if (t) _trash = JSON.parse(t) || []; } catch(_) {}
  function _saveTrash() { try { localStorage.setItem(TRASH_KEY, JSON.stringify(_trash.slice(-30))); } catch(_) {} }
  function _loggedRooms() {
    return Object.keys(_data.teles).filter(function(rid) {
      return Object.values(_data.teles[rid] || {}).some(function(T) { return T.dest != null; });
    }).sort(function(a, b) { return String(_shortLabel(a)).localeCompare(String(_shortLabel(b)), undefined, { numeric: true }); });
  }
  // Removes one room's links (its own teleporters + every link pointing into it) and returns
  // what's needed to put it back. Also deleted from the shared map.
  function _removeRoom(rid) {
    const entry = { rid: rid, teles: _data.teles[rid] || {}, inbound: [], roomTeles: (_data.roomTeles || {})[rid] || null };
    Object.keys(_data.teles).forEach(function(from) {
      if (from === rid) return;
      Object.keys(_data.teles[from]).forEach(function(key) {
        const T = _data.teles[from][key];
        if (String(T.dest) === String(rid)) { entry.inbound.push({ from: from, key: key }); T.dest = null; }
      });
    });
    delete _data.teles[rid];
    if (_data.roomTeles) delete _data.roomTeles[rid];
    (_data.deleted = _data.deleted || {})[rid] = Date.now();
    _sbDeleteRoom(rid);
    return entry;
  }
  function _restoreRoom(entry) {
    (_data.restored = _data.restored || {})[entry.rid] = Date.now();
    _data.teles[entry.rid] = entry.teles;
    if (entry.roomTeles) { if (!_data.roomTeles) _data.roomTeles = {}; _data.roomTeles[entry.rid] = entry.roomTeles; }
    entry.inbound.forEach(function(l) {
      const T = _data.teles[l.from] && _data.teles[l.from][l.key];
      if (T && T.dest == null) T.dest = Number(entry.rid);
    });
    Object.keys(entry.teles).forEach(function(k) { _sbLink(entry.rid, k, entry.teles[k]); });
    entry.inbound.forEach(function(l) { const T = _data.teles[l.from] && _data.teles[l.from][l.key]; if (T) _sbLink(l.from, l.key, T); });
    if (entry.roomTeles) _sbRoomTeles(entry.rid, entry.roomTeles);
  }
  function _deleteRoom(rid) {
    const entry = _removeRoom(rid);
    _trash.push(entry);
    _save(); _saveTrash();
    _push('deleted ' + _shortLabel(rid) + ' (' + Object.keys(entry.teles).length + ' teleporters, ' + entry.inbound.length + ' links into it)');
  }
  // "Clear all rooms": every logged room at once, as ONE undo step.
  function _deleteAllRooms() {
    const rooms = _loggedRooms().concat(Object.keys(_data.roomTeles || {})).filter(function(r, i, a) { return a.indexOf(r) === i; });
    if (!rooms.length) return 0;
    const entries = rooms.map(_removeRoom);
    _trash.push({ bulk: entries, rid: null });
    _save(); _saveTrash();
    _push('cleared all ' + rooms.length + ' rooms');
    return rooms.length;
  }
  function _undoDelete() {
    const entry = _trash.pop();
    if (!entry) return;
    if (entry.bulk) {
      entry.bulk.slice().reverse().forEach(_restoreRoom);
      _push('restored all ' + entry.bulk.length + ' rooms');
    } else {
      _restoreRoom(entry);
      _push('restored ' + _shortLabel(entry.rid));
    }
    _save(); _saveTrash();
  }

  // ── shared map on Supabase ─────────────────────────────────────────────────
  // The Macro Editor's Supabase project (same anon key as extensions/scripting/macros.js),
  // tables from sql/jason_map.sql. Shared by every Gheloo user: walked links, the
  // teleporters seen per room and each world's start-room typeId go up as they're learned;
  // everything is pulled on load and every minute and merged in (walked beats inferred,
  // local deletes beat stale rows). Deleting a room in the Rooms list deletes it here too.
  // Writes go through a localStorage outbox drained one request at a time, so an outage or
  // a reload never loses anything and a burst never floods the API.
  const SB_URL = 'https://argxsgmqhrqoicfaqngt.supabase.co/rest/v1';
  const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFyZ3hzZ21xaHJxb2ljZmFxbmd0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUyNjI1NDgsImV4cCI6MjEwMDgzODU0OH0.eeyd52VAqu7xCTX2tsE1krzAbBvhFe2E2lxRdyfxcII';
  const SB_OUTBOX = '__ghk_jason_sb_outbox';
  const SB_PULL_MS = 60000;
  function _sbHeaders(extra) { return Object.assign({ apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' }, extra || {}); }
  function _sbBox() { try { return JSON.parse(localStorage.getItem(SB_OUTBOX) || '[]'); } catch(_) { return []; } }
  function _sbSetBox(b) { try { localStorage.setItem(SB_OUTBOX, JSON.stringify(b.slice(-2000))); } catch(_) {} }
  function _sbQueue(item) {
    item._k = Date.now() + '_' + Math.random().toString(36).slice(2);
    // one pending write per row: a newer upsert/delete of the same row replaces the older one
    const b = _sbBox().filter(function(x) { return x.id !== item.id; });
    b.push(item);
    _sbSetBox(b);
  }
  function _sbLink(rid, key, T) {
    if (!T || T.dest == null || T.inferred) return; // only walked links are shared
    const row = { from_room: Number(rid), tile: String(key), type_id: T.typeId != null ? Number(T.typeId) : null, furni: T.furni || null,
      dest: Number(T.dest), world: _worldOf(rid), updated_at: new Date().toISOString() };
    _sbQueue({ id: 'L' + rid + '|' + key, op: 'upsert', table: 'jason_links', conflict: 'from_room,tile', row: row });
  }
  function _sbRoomTeles(rid, list) {
    _sbQueue({ id: 'R' + rid, op: 'upsert', table: 'jason_room_teles', conflict: 'room_id',
      row: { room_id: Number(rid), world: _worldOf(rid), teles: list || [], cannons: ((_data.roomCannons || {})[String(rid)]) || 0, updated_at: new Date().toISOString() } });
  }
  function _sbWorld(w, typeId) {
    if (!w || typeId == null) return;
    _sbQueue({ id: 'W' + w, op: 'upsert', table: 'jason_worlds', conflict: 'world', row: { world: w, main_type: Number(typeId), updated_at: new Date().toISOString() } });
  }
  function _sbDeleteRoom(rid) {
    const id = Number(rid);
    _sbQueue({ id: 'L' + rid + '|*', op: 'delete', table: 'jason_links', filter: 'from_room=eq.' + id });
    _sbQueue({ id: 'L*|' + rid, op: 'delete', table: 'jason_links', filter: 'dest=eq.' + id });
    _sbQueue({ id: 'R' + rid, op: 'delete', table: 'jason_room_teles', filter: 'room_id=eq.' + id });
  }
  let _sbBusy = false, _sbBackoff = 0, _sbWarned = false, _sbStatus = 'not synced yet';
  function _sbDrain() {
    if (_sbBusy || Date.now() < _sbBackoff) return;
    const b = _sbBox();
    if (!b.length) return;
    const it = b[0];
    _sbBusy = true;
    const req = it.op === 'upsert'
      ? fetch(SB_URL + '/' + it.table + '?on_conflict=' + it.conflict, { method: 'POST', headers: _sbHeaders({ Prefer: 'resolution=merge-duplicates,return=minimal' }), body: JSON.stringify(it.row) })
      : fetch(SB_URL + '/' + it.table + '?' + it.filter, { method: 'DELETE', headers: _sbHeaders({ Prefer: 'return=minimal' }) });
    req.then(function(r) {
      if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 404 && r.status !== 401 && r.status !== 429)) {
        // done — or a row the server will never accept (bad data): drop it so the queue can't jam
        if (!r.ok) _push('shared map: ' + it.table + ' rejected a write (' + r.status + ') — dropped');
        _sbSetBox(_sbBox().filter(function(x) { return x._k !== it._k; }));
        return;
      }
      if (r.status === 404 && !_sbWarned) { _sbWarned = true; _push('shared map: tables missing — run sql/jason_map.sql in the Supabase SQL editor'); }
      _sbBackoff = Date.now() + 5000;
    }).catch(function() { _sbBackoff = Date.now() + 5000; })
      .then(function() { _sbBusy = false; });
  }
  setInterval(_sbDrain, 300);
  function _sbGet(table) {
    return fetch(SB_URL + '/' + table + '?select=*&limit=20000', { headers: _sbHeaders() }).then(function(r) {
      if (!r.ok) throw new Error(table + ' ' + r.status);
      return r.json();
    });
  }
  let _sbPulledOnce = false;
  function _sbPull() {
    Promise.all([_sbGet('jason_links'), _sbGet('jason_room_teles'), _sbGet('jason_worlds')]).then(function(res) {
      const links = res[0], rts = res[1], worlds = res[2];
      const src = { rooms: {}, teles: {}, roomTeles: {}, worldMainType: {} };
      const remote = {};
      links.forEach(function(r) {
        const xy = String(r.tile).split(',').map(Number);
        (src.teles[String(r.from_room)] = src.teles[String(r.from_room)] || {})[r.tile] =
          { x: xy[0], y: xy[1], typeId: r.type_id, furni: r.furni, label: null, dest: Number(r.dest), manual: false, inferred: false };
        remote[r.from_room + '|' + r.tile] = Number(r.dest);
      });
      src.roomCannons = {};
      rts.forEach(function(r) {
        if (r.teles && r.teles.length) src.roomTeles[String(r.room_id)] = r.teles;
        if (r.cannons != null) src.roomCannons[String(r.room_id)] = r.cannons;
      });
      worlds.forEach(function(r) { src.worldMainType[r.world] = r.main_type; });
      _mergeInto(_data, src);
      // first sync: share what this browser already knew and the server doesn't
      if (!_sbPulledOnce) {
        _sbPulledOnce = true;
        const haveRT = {}; rts.forEach(function(r) { haveRT[String(r.room_id)] = true; });
        const haveW = {}; worlds.forEach(function(r) { haveW[r.world] = true; });
        let up = 0;
        Object.keys(_data.teles).forEach(function(rid) {
          Object.keys(_data.teles[rid]).forEach(function(k) {
            const T = _data.teles[rid][k];
            if (_walked(T) && remote[rid + '|' + k] !== Number(T.dest)) { _sbLink(rid, k, T); up++; }
          });
        });
        Object.keys(_data.roomTeles || {}).forEach(function(rid) { if (!haveRT[rid]) { _sbRoomTeles(rid, _data.roomTeles[rid]); up++; } });
        Object.keys(_data.worldMainType || {}).forEach(function(w) { if (!haveW[w]) { _sbWorld(w, _data.worldMainType[w]); up++; } });
        _push('shared map: ' + links.length + ' links, ' + rts.length + ' rooms, ' + worlds.length + ' worlds loaded' + (up ? ' · uploading ' + up + ' of ours' : ''));
      }
      _inferPairs();
      _save();
      _sbStatus = links.length + ' shared links · synced ' + new Date().toTimeString().slice(0, 5);
    }).catch(function(e) {
      _sbStatus = 'offline (' + e.message + ')';
      if (/ 404$/.test(e.message) && !_sbWarned) { _sbWarned = true; _push('shared map: tables missing — run sql/jason_map.sql in the Supabase SQL editor'); }
    });
  }
  setTimeout(_sbPull, 2000);
  setInterval(_sbPull, SB_PULL_MS);

  // ── radar panel ─────────────────────────────────────────────────────────────
  let _rdEl = null;
  function _buildRadarPanel() {
    if (_rdEl) return;
    const rd = _rdEl = document.createElement('div');
    rd.id = '__js_rd';
    rd.style.display = 'none';
    rd.innerHTML =
      '<div class="__js_card_outer">' +
        '<div class="__js_hdr" id="__js_rdhdr"><span class="__js_eyebrow">Jason</span><span class="__js_title">Radar</span><span class="__js_close" id="__js_rdclose">&times;</span></div>' +
        '<div class="__js_body">' +
          '<div class="__js_mini">Start this on your <b style="color:#A6B0FF">second account</b>. It :stalks each name in turn; where they are shows up on the scoreboards in every tab of this browser.</div>' +
          '<div class="__js_btns"><input class="__js_in" id="__js_rdin" placeholder="Jason name, Enter to add"><button class="__js_minibtn" id="__js_rdadd" style="flex:none;padding:6px 10px">Add</button></div>' +
          '<div id="__js_rdlist" style="display:flex;flex-direction:column;gap:5px"></div>' +
          '<div class="__js_btns" style="align-items:center"><span class="__js_mini" style="flex:none">Home room</span>' +
            '<input class="__js_in" id="__js_rdhome" title="the radar account stays in (and returns to) this room id"></div>' +
          '<div class="__js_btns"><button class="__js_btn" id="__js_rdgo"></button>' +
            '</div>' +
          '<div class="__js_rdrow" style="padding:6px 8px;gap:8px;flex-wrap:wrap">' +
            '<button class="__js_btn" id="__js_ign" style="flex:1 1 100%"></button>' +
            '<span class="__js_mini" style="flex:none">except</span>' +
            '<input class="__js_in" id="__js_ignex" title="names never ignored, comma-separated">' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(rd);
    window.__ghk_makeDraggable(rd, rd.querySelector('#__js_rdhdr'), '__ghk_jsrd_pos', function(e) { return e.target.id === '__js_rdclose'; });
    rd.querySelector('#__js_rdclose').addEventListener('click', function() { rd.style.display = 'none'; });
    const inp = rd.querySelector('#__js_rdin');
    function add() {
      const v = inp.value.trim();
      if (!v) return;
      if (!_radar.names.some(function(n) { return n.toLowerCase() === v.toLowerCase(); })) { _radar.names.push(v); _radar.namesAt = Date.now(); _radarSave(); }
      inp.value = '';
      _telesSig = null;
      _radarRender();
    }
    rd.querySelector('#__js_rdadd').addEventListener('click', add);
    inp.addEventListener('keydown', function(e) { if (e.key === 'Enter') add(); e.stopPropagation(); });
    inp.addEventListener('keyup', function(e) { e.stopPropagation(); });
    rd.querySelector('#__js_rdlist').addEventListener('click', function(e) {
      const bin = e.target.closest('.__js_bin[data-name]');
      if (!bin) return;
      const n = bin.dataset.name;
      _radar.names = _radar.names.filter(function(x) { return x !== n; });
      _radar.namesAt = Date.now();
      delete _radar.seen[n.toLowerCase()];
      _radarSave(); _telesSig = null;
      _radarRender();
    });
    rd.querySelector('#__js_rdgo').addEventListener('click', function() { _radarSetOn(!_radarOn); _radarRender(); });
    const homeIn = rd.querySelector('#__js_rdhome');
    homeIn.value = _radar.home || '';
    homeIn.addEventListener('keydown', function(e) { e.stopPropagation(); });
    homeIn.addEventListener('keyup', function(e) { e.stopPropagation(); });
    homeIn.addEventListener('change', function() {
      const v = this.value.replace(/[^0-9]/g, '');
      _radar.home = v; _radar.homeAt = Date.now(); this.value = v; _radarSave();
      _rlog('home room set to ' + (v || 'none'));
    });
    rd.querySelector('#__js_ign').addEventListener('click', function() {
      _cfg.autoIgnore = !_cfg.autoIgnore; _saveCfg();
      _push(_cfg.autoIgnore ? '-- auto-ignore on (except ' + _cfg.ignoreExcept + ') --' : '-- auto-ignore off --');
      if (_cfg.autoIgnore) _autoIgnoreScan();
      _radarRender();
    });
    const ex = rd.querySelector('#__js_ignex');
    ex.value = _cfg.ignoreExcept;
    ex.addEventListener('keydown', function(e) { e.stopPropagation(); });
    ex.addEventListener('keyup', function(e) { e.stopPropagation(); });
    ex.addEventListener('change', function() {
      _cfg.ignoreExcept = this.value.split(',').map(function(x) { return x.trim(); }).filter(Boolean).join(', ') || 'Death';
      this.value = _cfg.ignoreExcept; _saveCfg();
    });

    setInterval(function() { if (rd.style.display !== 'none') _radarRender(); }, 500);
  }
  let _rdListSig = null;
  function _radarRender() {
    if (!_rdEl) return;
    const now = Date.now(), stale = _radarStaleMs();
    const rows = _radar.names.map(function(n) {
      const sg = _radar.seen[n.toLowerCase()];
      const fresh = sg && now - sg.t < stale;
      let where = sg ? (sg.roomId != null ? _shortLabel(sg.roomId) : (sg.roomName || 'not in a room')) : '—';
      const miss = (_radar.miss || {})[n.toLowerCase()];
      if (miss && (!sg || miss > sg.t)) where = 'no answer' + (sg ? ' · was ' + where : ''); // offline / stalk off
      const age = sg ? Math.round((now - sg.t) / 1000) + 's' : '';
      return { n: n, html: '<div class="__js_rdrow"><span class="__js_rdname">' + esc(n) + '</span>' +
        '<span class="__js_rdroom' + (fresh && sg.roomId != null ? '' : ' none') + '" title="' + esc(miss && (!sg || miss > sg.t) ? 'last :stalk got no answer (offline or stalk off?)' : sg && sg.via ? 'via ' + sg.via : '') + '">' + esc(where) + '</span>' +
        '<span class="__js_mini" style="min-width:24px;text-align:right">' + age + '</span>' +
        '<span class="__js_bin" data-name="' + esc(n) + '" title="remove"><svg viewBox="0 0 16 16"><path d="M6 1h4l1 1h3v2H2V2h3zM3 5h10l-1 10H4z"/></svg></span></div>' };
    });
    const html = rows.length ? rows.map(function(r) { return r.html; }).join('') : '<div class="__js_mini">No names yet.</div>';
    if (html !== _rdListSig) { _rdListSig = html; _rdEl.querySelector('#__js_rdlist').innerHTML = html; }
    const go = _rdEl.querySelector('#__js_rdgo');
    go.innerHTML = '<span class="__js_dot"></span>' + (_radarOn ? 'Radar running — stop' : 'Start radar (this account)');
    go.className = '__js_btn' + (_radarOn ? ' rec' : '');
    const ign = _rdEl.querySelector('#__js_ign');
    ign.innerHTML = (_cfg.autoIgnore ? '<span class="__js_dot"></span>Auto-ignore on' : 'Auto-ignore everyone who enters') + (_ignoredCount ? ' · ' + _ignoredCount + ' ignored' : '');
    ign.className = '__js_btn' + (_cfg.autoIgnore ? ' rec' : '');
  }

  // ── panel ──────────────────────────────────────────────────────────────────
  let _panel = null;
  let _roomsOpen = false, _roomsSig = null;
  const _roomFolderOpen = {}; // world emoji -> folder expanded (kept across re-renders)
  let _selKey = null; // teleporter row picked as the d-pad's target (null = all scoreboards)
  function _countBadge(rid) {
    const R = rid != null && _data.rooms[String(rid)];
    if (!R || R.users == null) return '<span class="__js_cnt unk">?</span>';
    const cls = R.users === 0 ? 'zero' : (R.users <= 2 ? 'few' : 'many');
    return '<span class="__js_cnt ' + cls + '">' + R.users + '</span>';
  }
  function _roomOptions(selected) {
    const ids = Object.keys(_data.rooms).filter(function(k) { const R = _data.rooms[k]; return R.owned || R.name || String(k) === String(selected); });
    ids.sort(function(a, b) { return String(_data.rooms[a].name || a).localeCompare(String(_data.rooms[b].name || b), undefined, { numeric: true }); });
    let html = '<option value="">not linked</option>';
    ids.forEach(function(k) {
      html += '<option value="' + esc(k) + '"' + (String(k) === String(selected) ? ' selected' : '') + '>' + esc(_shortLabel(k)) + '</option>';
    });
    return html;
  }
  function _selEntry() {
    if (_selKey == null) return null;
    return _currentTeles().find(function(x) { return x.key === _selKey; }) || null;
  }
  function _typeIdOf(entry) {
    if (!entry) return null;
    if (entry.T.typeId != null) return entry.T.typeId;
    const item = _itemAt(entry.T);
    return item ? item.typeId : null;
  }

  // The tele list holds <select>s — rebuilding it while one is open would snap it shut, so
  // it's only rebuilt when its content actually changes and nothing in it has focus.
  let _telesSig = null;
  function _renderTeles() {
    const box = _panel.querySelector('#__js_teles');
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
    const list = _currentTeles();
    if (_selKey != null && !list.some(function(e) { return e.key === _selKey; })) _selKey = null;
    const roomsSig = Object.keys(_data.rooms).map(function(k) { const R = _data.rooms[k]; return k + ':' + R.name + ':' + R.users; }).join('|');
    const radarSig = list.map(function(e) { return e.T.dest == null ? '' : _jasonsIn(e.T.dest) + '/' + _jasonsBeyond(e.T.dest).n; }).join(',') + '|' + Array.from(_bestDests()).join(',');
    const sig = _curRoom() + '#' + JSON.stringify(list) + '#' + roomsSig + '#' + _selKey + '#' + radarSig;
    if (sig === _telesSig) return;
    _telesSig = sig;
    let html = '';
    list.forEach(function(e) {
      const T = e.T;
      html +=
        '<div class="__js_tele' + (e.key === _selKey ? ' sel' : '') + (T.dest != null && _bestDests().has(String(T.dest)) ? ' best' : '') + '" data-key="' + esc(e.key) + '">' +
          '<span class="__js_tname" title="' + esc(e.key) + '">' + esc(T.label && !/^Tele \d+$/.test(T.label) ? T.label : (T.furni || T.label || '?')) + '</span>' +
          '<span class="__js_dest" title="' + esc(T.dest != null ? _roomLabel(T.dest) : 'walk through it once to link') + '">' + esc(T.dest != null ? _shortLabel(T.dest) : '—') + '</span>' +
          _blocks(T.dest, '__js_blks sm') +
          '<span class="__js_mv' + (e.key === _selKey ? ' on' : '') + '" data-key="' + esc(e.key) + '" title="move only this furni type’s scoreboard with the d-pad">' +
            '<svg viewBox="0 0 16 16"><path d="M8 1l2.2 2.6H8.8v3.6h3.6V5.8L15 8l-2.6 2.2V8.8H8.8v3.6h1.4L8 15l-2.2-2.6h1.4V8.8H3.6v1.4L1 8l2.6-2.2v1.4h3.6V3.6H5.8z"/></svg>' +
          '</span>' +
        '</div>';
    });
    if (!html) html = '<div class="__js_mini">No teleporters in this room.</div>';
    box.innerHTML = html;
  }

  function _render() {
    if (!_panel || !_open) return;
    const routeEl = _panel.querySelector('#__js_route');
    const plan = _safePlan();
    if (!plan.located) routeEl.style.display = 'none';
    else {
      routeEl.style.display = '';
      const pct = function(v) { return Math.round(Math.min(1, v) * 100) + '%'; };
      routeEl.innerHTML = plan.target
        ? '<b>Safest:</b> ' + esc(_shortLabel(plan.target)) + ' <span>(risk ' + pct(plan.targetRisk) + ' vs ' + pct(plan.hereRisk) + ' here)</span><br>' +
          '<span>then ' + plan.path.map(function(r) { return esc(_shortLabel(r)); }).join(' → ') + '</span>'
        : '<b>Stay here</b> <span>(risk ' + pct(plan.hereRisk) + ' — no move is clearly safer)</span>';
    }
    const hint = _panel.querySelector('#__js_hint');
    const missing = _owners().filter(function(o) { return !_cfg.navTpls[o.toLowerCase()]; });
    if (!_learnedOwners().length) { hint.style.display = ''; hint.innerHTML = 'Search ' + missing.map(function(o) { return '<b>' + esc(o) + '</b>'; }).join(' / ') + ' once in the navigator to get live counts.'; }
    else if (_cfg.overlay && !window.RoomEngine && !_calOff && _ovStat && _ovStat.teles) { hint.style.display = ''; hint.innerHTML = 'New room: click the floor once to place the scoreboards — remembered for next time.'; }
    else hint.style.display = 'none';

    _renderTeles();

    const se = _selEntry();
    _panel.querySelector('#__js_padtarget').textContent = window.RoomEngine ? 'Exact positions (room engine) — no nudging needed'
      : (se ? (se.T.furni || se.T.label || 'this type') : 'All scoreboards');
    _panel.querySelector('#__js_padmid').textContent = se ? 'TYPE' : 'ALL';

    const rec = _panel.querySelector('#__js_rec');
    rec.innerHTML = '<span class="__js_dot"></span>' + (_cfg.discover ? 'Recording' : 'Record');
    rec.className = '__js_btn' + (_cfg.discover ? ' rec' : '');
    const roundBtn = _panel.querySelector('#__js_round');
    const rd0 = _round();
    roundBtn.innerHTML = !rd0.on ? 'Start round'
      : rd0.world ? '<span class="__js_dot" style="background:#ffd54f;box-shadow:0 0 6px #ffd54f"></span>Round: ' + esc(rd0.world) + ' \u2014 end round'
      : '<span class="__js_dot" style="background:#ffd54f"></span>Round: go into this round\u2019s world\u2026 (end)';
    roundBtn.className = '__js_btn' + (rd0.on ? ' on' : '');
    const hit = _panel.querySelector('#__js_hit');
    hit.innerHTML = _cfg.hitNearby ? '<span class="__js_dot"></span>Hit players nearby: on' : 'Hit players nearby: off';
    hit.className = '__js_btn' + (_cfg.hitNearby ? ' rec' : '');
    const radarBtn = _panel.querySelector('#__js_radarbtn');
    const jTotal = Object.keys(_radar.seen).filter(function(k) { return _isJason(k) && _radar.seen[k].roomId != null && Date.now() - _radar.seen[k].t < _radarStaleMs(); }).length;
    radarBtn.innerHTML = (_radarOn ? '<span class="__js_dot"></span>' : '') + 'Jason radar' + (_radar.names.length ? ' · ' + jTotal + '/' + _radar.names.length + ' located' : '');
    radarBtn.className = '__js_btn' + (_radarOn ? ' rec' : '');
    const ov = _panel.querySelector('#__js_ov');
    ov.innerHTML = _cfg.overlay ? '<span class="__js_dot" style="background:#2fa84f;box-shadow:0 0 6px #2fa84f"></span>Overlay on' : 'Overlay off';
    ov.className = '__js_btn' + (_cfg.overlay ? ' on' : '');

    const rooms = _loggedRooms();
    const rb = _panel.querySelector('#__js_roomsbtn');
    rb.textContent = 'Rooms (' + rooms.length + ')';
    rb.className = '__js_btn' + (_roomsOpen ? ' on' : '');
    const box = _panel.querySelector('#__js_roomsbox');
    box.style.display = _roomsOpen ? '' : 'none';
    if (_roomsOpen) {
      const sig = rooms.join(',') + '#' + _trash.length + '#' + rooms.map(_shortLabel).join('|') + '#' + _mainRoomId();
      if (sig !== _roomsSig) {
        _roomsSig = sig;
        const undo = _trash.length
          ? '<button class="__js_minibtn" id="__js_undo">↶ Undo ' + esc(_trash[_trash.length - 1].bulk ? 'clear all (' + _trash[_trash.length - 1].bulk.length + ')' : _shortLabel(_trash[_trash.length - 1].rid)) + (_trash.length > 1 ? ' (+' + (_trash.length - 1) + ')' : '') + '</button>'
          : '<button class="__js_minibtn" disabled style="opacity:.4">↶ Undo</button>';
        const main = _mainRoomId();
        const row = function(rid) {
          const n = Object.values(_data.teles[rid]).filter(function(T) { return T.dest != null; }).length;
          const isMain = _isStartRoom(rid);
          return '<div class="__js_room' + (isMain ? ' start' : '') + '"><span class="__js_tname" title="' + esc(_roomLabel(rid)) + '">' + esc(_shortLabel(rid)) + '</span>' +
            '<span class="__js_mini">' + n + ' tele' + (n === 1 ? '' : 's') + '</span>' +
            '<span class="__js_bin" data-rid="' + esc(rid) + '" title="delete this room’s links">' +
              '<svg viewBox="0 0 16 16"><path d="M6 1h4l1 1h3v2H2V2h3zM3 5h10l-1 10H4z"/></svg>' +
            '</span></div>';
        };
        const num = function(rid) { const m = /\[(\d+)\]/.exec(_roomLabel(rid)); return m ? parseInt(m[1], 10) : 999; };
        const worlds = {}, order = [];
        let startRow = '';
        rooms.forEach(function(rid) {
          if (_isStartRoom(rid)) { startRow += row(rid); return; }
          const w = _worldOf(rid) || 'Other';
          if (!worlds[w]) { worlds[w] = []; order.push(w); }
          worlds[w].push(rid);
        });
        const folders = order.map(function(w) {
          const list = worlds[w].sort(function(a, b) { return num(a) - num(b); });
          return '<details class="__js_wf" data-w="' + esc(w) + '"' + (_roomFolderOpen[w] ? ' open' : '') + '>' +
            '<summary><span class="__js_wfname">' + esc(w) + '</span><span class="__js_mini">' + list.length + ' room' + (list.length === 1 ? '' : 's') + '</span></summary>' +
            '<div class="__js_wfbody">' + list.map(row).join('') + '</div></details>';
        }).join('');
        box.innerHTML =
          '<div class="__js_btns">' + undo + (rooms.length ? '<button class="__js_minibtn" id="__js_clearall" style="color:#ff6b5e">Clear all rooms</button>' : '') + '</div>' +
          (rooms.length ? startRow + folders : '<div class="__js_mini">No rooms logged yet — turn Record on and walk through teleporters.</div>');
      }
    }

  }

  function init() {
    const style = document.createElement('style');
    style.textContent = [
      '#__js{position:fixed;top:16px;right:16px;width:310px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__js *{box-sizing:border-box}',
      '.__js_card_outer{background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb;display:flex;flex-direction:column}',
      '.__js_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__js_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__js_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__js_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__js_close:hover{color:#eceefb}',
      '.__js_body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:10px;max-height:78vh;overflow-y:auto}',
      '.__js_label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#5c5e6b}',
      '.__js_mini{font-size:10px;color:#5c5e6b}',
      '#__js_hint{font-size:10px;color:#A6B0FF;background:rgba(108,124,255,.1);border:1px solid rgba(108,124,255,.25);border-radius:7px;padding:6px 8px}',
      '#__js_hint b{color:#eceefb}',
      '#__js_route{font-size:10px;line-height:1.45;color:#eceefb;background:rgba(255,213,79,.08);border:1px solid rgba(255,213,79,.35);border-radius:7px;padding:6px 8px}',
      '#__js_route b{color:#ffd54f}',
      '#__js_route span{color:#b9bac6}',

      '.__js_tele{display:flex;align-items:center;gap:6px;background:#0A0B10;border:1px solid #23252f;border-radius:8px;padding:5px 6px 5px 9px}',
      '.__js_mv{flex:none;width:24px;height:24px;display:flex;align-items:center;justify-content:center;border-radius:6px;border:1px solid #23252f;background:#1c1e2a;color:#6f7288;cursor:pointer}',
      '.__js_mv:hover{color:#eceefb;border-color:#34374a}',
      '.__js_mv.on{color:#0A0B10;background:#A6B0FF;border-color:#A6B0FF}',
      '.__js_mv svg{width:13px;height:13px;fill:currentColor}',
      '.__js_tele:hover{border-color:#34374a}',
      '.__js_tele.best{box-shadow:inset 3px 0 0 #ffd54f}',
      '.__js_tele.sel{border-color:#6C7CFF;box-shadow:0 0 0 1px rgba(108,124,255,.35) inset}',
      '.__js_tname{flex:1 1 auto;min-width:90px;font:700 11px system-ui;color:#eceefb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__js_dest{flex:0 1 auto;max-width:110px;min-width:0;font:600 10px system-ui;color:#A6B0FF;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}',
      '.__js_sel{width:96px;font-size:10px;padding:3px 4px;border:1px solid #23252f;border-radius:6px;background:#1c1e2a;color:#eceefb;outline:none;cursor:pointer}',
      '.__js_sel:focus{border-color:#6C7CFF}',
      '.__js_cnt{min-width:24px;text-align:center;border-radius:6px;padding:3px 6px;font:800 11px monospace}',
      '.__js_cnt.zero{background:rgba(46,204,113,.18);color:#2ecc71}',
      '.__js_cnt.few{background:rgba(230,126,34,.18);color:#e67e22}',
      '.__js_cnt.many{background:rgba(231,76,60,.2);color:#e74c3c}',
      '.__js_cnt.unk{background:#1c1e2a;color:#5c5e6b}',

      // PlayStation-style d-pad: one grey cross, each arm a pressable arrow, round centre.
      '.__js_padwrap{display:flex;align-items:center;gap:12px;background:#1c1e2a;border:1px solid #23252f;border-radius:10px;padding:10px 12px}',
      '.__js_pad{position:relative;width:96px;height:96px;flex:none}',
      '.__js_pad:before{content:"";position:absolute;left:32px;top:0;width:32px;height:96px;border-radius:7px;background:linear-gradient(90deg,#2b2d38,#3a3d4c 50%,#2b2d38);box-shadow:0 2px 0 #0a0b10,inset 0 1px 0 rgba(255,255,255,.08)}',
      '.__js_pad:after{content:"";position:absolute;top:32px;left:0;height:32px;width:96px;border-radius:7px;background:linear-gradient(#3a3d4c,#2b2d38);box-shadow:0 2px 0 #0a0b10,inset 0 1px 0 rgba(255,255,255,.08)}',
      '.__js_pb{position:absolute;width:32px;height:32px;display:flex;align-items:center;justify-content:center;z-index:1;cursor:pointer;border-radius:6px;color:#8e91a6;transition:transform .05s,color .1s}',
      '.__js_pb:hover{color:#eceefb}',
      '.__js_pb:active{transform:scale(.88);color:#A6B0FF}',
      '.__js_pb svg{width:12px;height:12px;fill:currentColor}',
      '.__js_pb.u{left:32px;top:0}.__js_pb.d{left:32px;top:64px}.__js_pb.l{left:0;top:32px}.__js_pb.r{left:64px;top:32px}',
      '.__js_pmid{position:absolute;left:36px;top:36px;width:24px;height:24px;border-radius:50%;z-index:1;background:radial-gradient(circle at 40% 35%,#3f4253,#262833);box-shadow:inset 0 1px 2px rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font:800 6px/1 system-ui;letter-spacing:.3px;color:#6f7288;cursor:pointer}',
      '.__js_pmid:hover{color:#eceefb}',
      '.__js_padinfo{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}',
      '#__js_padtarget{font:700 11px system-ui;color:#eceefb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',

      '.__js_btns{display:flex;gap:6px}',
      '.__js_btn{flex:1;display:flex;align-items:center;justify-content:center;gap:6px;border:1px solid #23252f;border-radius:8px;background:#1c1e2a;color:#82849a;font:700 11px system-ui;padding:8px;cursor:pointer}',
      '.__js_btn:hover{color:#eceefb}',
      '.__js_btn.on{background:rgba(108,124,255,0.14);color:#A6B0FF;border-color:rgba(108,124,255,0.32)}',
      '.__js_btn.rec{background:rgba(231,76,60,0.14);color:#ff6b5e;border-color:rgba(231,76,60,0.35)}',
      '.__js_dot{width:8px;height:8px;border-radius:50%;background:#5c5e6b}',
      '.__js_btn.rec .__js_dot{background:#ff4b3e;box-shadow:0 0 6px #ff4b3e;animation:__js_blink 1s infinite}',
      '@keyframes __js_blink{50%{opacity:.35}}',
      '.__js_minibtn{flex:1;border:1px solid #23252f;border-radius:6px;background:#12131A;color:#82849a;font:700 10px system-ui;padding:6px;cursor:pointer;white-space:nowrap}',
      '.__js_minibtn:hover{color:#eceefb}',
      '.__js_chk{display:flex;align-items:center;gap:7px;font-size:11px;color:#c9cad3;cursor:pointer;padding:2px 2px}',
      '.__js_chk input{accent-color:#6C7CFF;margin:0;cursor:pointer}',
      '.__js_chk:hover span{color:#eceefb}',
      '#__js_roomsbox{display:flex;flex-direction:column;gap:5px;background:#1c1e2a;border:1px solid #23252f;border-radius:10px;padding:8px;max-height:300px;overflow-y:auto;overscroll-behavior:contain}',
      '.__js_room{display:flex;align-items:center;gap:8px;background:#0A0B10;border:1px solid #23252f;border-radius:7px;padding:5px 6px 5px 9px}',
      '.__js_bin{flex:none;width:24px;height:24px;display:flex;align-items:center;justify-content:center;border-radius:6px;border:1px solid #23252f;background:#1c1e2a;color:#6f7288;cursor:pointer}',
      '.__js_bin:hover{color:#ff6b5e;border-color:rgba(231,76,60,.45);background:rgba(231,76,60,.12)}',
      '.__js_bin svg{width:12px;height:12px;fill:currentColor}',
      '.__js_in{flex:1;min-width:0;font-size:10px;font-family:monospace;padding:4px 6px;border:1px solid #23252f;border-radius:6px;background:#0A0B10;color:#eceefb;outline:none;user-select:text}',
      '.__js_in:focus{border-color:#6C7CFF}',

      'details.__js_more{background:#1c1e2a;border-radius:8px;border:1px solid #23252f;overflow:hidden}',
      'details.__js_more>summary{cursor:pointer;padding:7px 12px;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#5c5e6b;list-style:none}',
      'details.__js_more>summary:hover{color:#eceefb}',
      '.__js_more_body{padding:0 10px 10px;display:flex;flex-direction:column;gap:6px}',

      // In-room overlay: sits below Gheloo panels (z 1000) but above the game canvas.
      '#__js_overlay{position:fixed;left:0;top:0;width:0;height:0;z-index:900;pointer-events:none}',
      '.__js_bubble{position:absolute;left:0;top:0;will-change:transform;opacity:.8;pointer-events:none}',
      // Own look, modelled on Nitro's dark context menus (the native classes drag in layout
      // rules meant for full-size menus): dark card, lighter title strip, pointer below.
      '.__js_ctx{position:relative;min-width:58px;max-width:140px;border-radius:7px;background:rgba(24,24,27,.94);border:1px solid #000;box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 3px 8px rgba(0,0,0,.5);font-family:Ubuntu,-apple-system,"Segoe UI",system-ui,sans-serif;color:#fff;text-align:center}',
      '.__js_ctx:after{content:"";position:absolute;left:50%;bottom:-8px;margin-left:-8px;border:8px solid transparent;border-bottom:0;border-top-color:#000}',
      '.__js_ctx:before{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-7px;border:7px solid transparent;border-bottom:0;border-top-color:rgba(24,24,27,.94);z-index:1}',
      '.__js_ctxh.best{background:linear-gradient(#ffe066,#f5c518);color:#1a1400;text-shadow:none}',
      '.__js_ctxh{font:700 11px/1.2 Ubuntu,-apple-system,"Segoe UI",system-ui,sans-serif;letter-spacing:.2px;padding:4px 9px 3px;background:linear-gradient(#45454b,#38383d);border-bottom:1px solid #000;border-radius:6px 6px 0 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e9e9ec}',
      '.__js_ctxn{font:800 19px/1 Ubuntu,-apple-system,"Segoe UI",system-ui,sans-serif;padding:4px 9px 5px;text-shadow:0 1px 0 #000}',
      '.__js_ctxn.zero{color:#3ddc84}',
      '.__js_ctxn.few{color:#ffa63d}',
      '.__js_ctxn.many{color:#ff5a4e}',
      '.__js_ctxn.unk{color:#8d8d96}',
      '.__js_ctxrow{display:flex;justify-content:center;padding:7px 6px 6px}',
      // the three count blocks: players (green) · Jasons here · Jasons one room further (red,
      // darker per Jason); grey = 0, dimmed "?" = not known yet
      '.__js_blks{display:inline-flex;gap:3px}',
      '.__js_blk{min-width:21px;height:21px;padding:0 4px;border-radius:5px;display:inline-flex;align-items:center;justify-content:center;font:800 13px/1 Ubuntu,-apple-system,"Segoe UI",system-ui,sans-serif;color:#fff;text-shadow:0 1px 0 rgba(0,0,0,.6);box-shadow:inset 0 1px 0 rgba(255,255,255,.15),inset 0 -1px 0 rgba(0,0,0,.35)}',
      '.__js_blk.g{background:#2fa84f}',
      '.__js_blk.z{background:#4a4c57;color:#c9cad3}',
      '.__js_blk.unk{background:#33353f;color:#7d7f8c}',
      '.__js_blk.guess{opacity:.55}',
      '.__js_blk{position:relative}',
      // blue bar on top of the far block: every Jason counted there is in the main room
      '.__js_blk.mainj:before{content:"";position:absolute;left:1px;right:1px;top:-5px;height:3px;border-radius:2px;background:#42a5f5;box-shadow:0 0 4px rgba(66,165,245,.8)}',
      '.__js_blks.sm{gap:2px}',
      '.__js_blks.sm .__js_blk{min-width:18px;height:18px;font-size:10px;border-radius:4px;padding:0 3px}',

      '#__js_rd{position:fixed;top:80px;right:320px;width:280px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__js_rd *{box-sizing:border-box}',
      '.__js_rdrow{display:flex;align-items:center;gap:6px;background:#0A0B10;border:1px solid #23252f;border-radius:8px;padding:5px 6px 5px 9px}',
      '.__js_rdname{flex:1;min-width:0;font:700 11px system-ui;color:#eceefb;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__js_rdroom{max-width:120px;font:600 10px system-ui;color:#ff8a80;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__js_rdroom.none{color:#5c5e6b}',
      '#__js_rdlogbox{max-height:140px;overflow-y:auto;background:#0A0B10;border-radius:6px;padding:6px}',
      '#__js_rdlog{margin:0;font:10px/1.4 monospace;color:#82849a;white-space:pre-wrap;user-select:text}',
      'details.__js_wf{background:#12131A;border:1px solid #23252f;border-radius:8px;overflow:hidden}',
      'details.__js_wf>summary{display:flex;align-items:center;gap:8px;cursor:pointer;padding:6px 9px;list-style:none}',
      'details.__js_wf>summary::-webkit-details-marker{display:none}',
      'details.__js_wf>summary:before{content:"\u25B8";color:#5c5e6b;font-size:10px;transition:transform .12s}',
      'details.__js_wf[open]>summary:before{transform:rotate(90deg)}',
      '.__js_wfname{flex:1;font-size:14px}',
      '.__js_wfbody{display:flex;flex-direction:column;gap:4px;padding:0 6px 6px}',
      '.__js_room.start{border-color:rgba(255,213,79,.5);box-shadow:inset 3px 0 0 #ffd54f}',
    ].join('');
    document.head.appendChild(style);

    _overlayEl = document.createElement('div');
    _overlayEl.id = '__js_overlay';
    document.body.appendChild(_overlayEl);
    requestAnimationFrame(_overlayTick);

    const tri = function(rot) { return '<svg viewBox="0 0 12 12" style="transform:rotate(' + rot + 'deg)"><path d="M6 2 L11 9 L1 9 Z"/></svg>'; };
    const el = document.createElement('div');
    el.id = '__js';
    el.style.display = 'none';
    el.innerHTML =
      '<div class="__js_card_outer">' +
        '<div class="__js_hdr" id="__js_hdr">' +
          '<span class="__js_eyebrow">Gheloo</span>' +
          '<span class="__js_title">Jason <span style="font:600 9px monospace;color:#5c5e6b">· ' + BUILD + '</span></span>' +
          '<span class="__js_close" id="__js_close">&times;</span>' +
        '</div>' +
        '<div class="__js_body">' +
          '<div class="__js_btns"><button class="__js_btn" id="__js_hit" title="click once on anyone standing in you or on one of the 8 tiles around you"></button></div>' +
          '<div class="__js_btns" style="margin-top:-4px"><button class="__js_btn" id="__js_round" title="limit everything to this round\u2019s world"></button></div>' +
          '<div id="__js_hint" style="display:none"></div>' +
          '<div id="__js_route" style="display:none"></div>' +
          '<div class="__js_label">Teleporters</div>' +
          '<div id="__js_teles" style="display:flex;flex-direction:column;gap:5px;margin-top:-4px"></div>' +
          '<div class="__js_btns">' +
            '<button class="__js_btn" id="__js_rec" title="record teleporter paths (links) while walking"></button>' +
            '<button class="__js_btn" id="__js_ov" title="scoreboards above the teleporters + live player counts from the navigator"></button>' +
            '<button class="__js_btn" id="__js_roomsbtn"></button>' +
          '</div>' +
          '<div id="__js_roomsbox" style="display:none"></div>' +
          '<div class="__js_btns"><button class="__js_btn" id="__js_radarbtn">Jason radar</button></div>' +
          '<details class="__js_more">' +
            '<summary>More</summary>' +
            '<div class="__js_more_body">' +
              '<div class="__js_padwrap">' +
                '<div class="__js_pad" id="__js_pad">' +
                  '<span class="__js_pb u" data-dir="u" title="up">' + tri(0) + '</span>' +
                  '<span class="__js_pb r" data-dir="r" title="right">' + tri(90) + '</span>' +
                  '<span class="__js_pb d" data-dir="d" title="down">' + tri(180) + '</span>' +
                  '<span class="__js_pb l" data-dir="l" title="left">' + tri(270) + '</span>' +
                  '<span class="__js_pmid" data-dir="0" id="__js_padmid" title="reset">ALL</span>' +
                '</div>' +
                '<div class="__js_padinfo">' +
                  '<span class="__js_label">Moving</span>' +
                  '<span id="__js_padtarget"></span>' +
                  '<span class="__js_mini">Press ✥ on a teleporter to move only that furni type (remembered everywhere); press it again for all. Centre = reset.</span>' +
                '</div>' +
              '</div>' +
              '<div class="__js_btns">' +
                '<button class="__js_minibtn" id="__js_diag">Diagnose (copy)</button>' +
              '</div>' +
              '<div class="__js_label" style="margin-top:4px">Risk</div>' +
              '<div id="__js_risk" style="display:flex;flex-direction:column;gap:3px">' +
                RISK_ASPECTS.map(function(a) {
                  return '<label class="__js_chk" title="' + esc(a[2]) + '"><input type="checkbox" data-aspect="' + a[0] + '"' + (_on(a[0]) ? ' checked' : '') + '><span>' + esc(a[1]) + '</span></label>';
                }).join('') +
              '</div>' +
              '<div class="__js_btns"><input class="__js_in" id="__js_owner" title="room owners to track, comma-separated"></div>' +
              '<div class="__js_btns">' +
                '<button class="__js_minibtn" id="__js_forgetnav">Forget search</button>' +
                '<button class="__js_minibtn" id="__js_wipe">Forget links</button>' +
              '</div>' +
            '</div>' +
          '</details>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    _panel = el;

    window.__ghk_makeDraggable(el, el.querySelector('#__js_hdr'), '__ghk_js_pos', function(e) { return e.target.id === '__js_close'; });
    el.querySelector('#__js_close').addEventListener('click', function() { el.style.display = 'none'; _open = false; });

    el.querySelector('#__js_rec').addEventListener('click', function() {
      _cfg.discover = !_cfg.discover; // never saved: Recording always starts off
      _push(_cfg.discover ? '-- recording on --' : '-- recording off --');
      _render();
    });
    // one switch for both: the scoreboards are pointless without fresh counts, and the
    // navigator polling has nothing to show without the scoreboards
    el.querySelector('#__js_ov').addEventListener('click', function() {
      _cfg.overlay = _cfg.live = !_cfg.overlay;
      _push(_cfg.overlay ? '-- overlay + live counts on --' : '-- overlay + live counts off --');
      _render();
    });
    el.querySelector('#__js_roomsbtn').addEventListener('click', function() { _roomsOpen = !_roomsOpen; _roomsSig = null; _render(); });
    el.querySelector('#__js_round').addEventListener('click', function() {
      if (_round().on) _roundEnd(); else _roundStart();
      _planStamp++; _telesSig = null; _render();
    });
    el.querySelector('#__js_hit').addEventListener('click', function() {
      _cfg.hitNearby = !_cfg.hitNearby;
      _hitRing.clear();
      _push(_cfg.hitNearby ? '-- hit players nearby on --' : '-- hit players nearby off --');
      if (_cfg.hitNearby) _hitNearbyCheck();
      _render();
    });
    el.querySelector('#__js_radarbtn').addEventListener('click', function() {
      const rd = document.getElementById('__js_rd');
      if (!rd) return;
      const show = rd.style.display === 'none';
      if (show) { const r = el.getBoundingClientRect(); rd.style.left = Math.max(8, r.left - 292) + 'px'; rd.style.top = r.top + 'px'; rd.style.right = 'auto'; }
      rd.style.display = show ? '' : 'none';
      if (show && window.__ghk_bringToFront) window.__ghk_bringToFront(rd);
      _radarRender();
    });
    _buildRadarPanel();
    // <details> 'toggle' doesn't bubble — catch it on the way down to remember open folders
    el.querySelector('#__js_roomsbox').addEventListener('toggle', function(e) {
      const d = e.target;
      if (d && d.classList && d.classList.contains('__js_wf')) _roomFolderOpen[d.dataset.w] = d.open;
    }, true);
    el.querySelector('#__js_roomsbox').addEventListener('click', function(e) {
      const bin = e.target.closest('.__js_bin[data-rid]');
      if (bin) { _deleteRoom(bin.dataset.rid); }
      else if (e.target.closest('#__js_undo')) { _undoDelete(); }
      else if (e.target.closest('#__js_clearall')) {
        const n = _loggedRooms().length;
        if (!confirm('Delete ALL ' + n + ' logged rooms?\n\nThis also removes them from the shared map for everyone. Undo brings them all back.')) return;
        _deleteAllRooms();
      }
      else return;
      _roomsSig = null; _telesSig = null; _ovListAt = 0;
      _render();
    });

    el.querySelector('#__js_pad').addEventListener('click', function(e) {
      const b = e.target.closest('[data-dir]');
      if (!b) return;
      const se = _selEntry();
      const typeId = _typeIdOf(se);
      if (b.dataset.dir === '0') {
        if (se && typeId != null) { if (_cfg.typeOff) delete _cfg.typeOff[String(typeId)]; }
        else if (confirm('Reset every scoreboard position (all + per furni type)?')) { _cfg.ovOff = { dx: 0, dy: 0 }; _cfg.typeOff = {}; }
      } else if (se && typeId != null) {
        if (!_cfg.typeOff) _cfg.typeOff = {};
        _applyArrow(_cfg.typeOff[String(typeId)] || (_cfg.typeOff[String(typeId)] = { dx: 0, dy: 0 }), b.dataset.dir);
      } else {
        if (!_cfg.ovOff) _cfg.ovOff = { dx: 0, dy: 0 };
        _applyArrow(_cfg.ovOff, b.dataset.dir);
      }
      _saveCfg();
    });

    el.querySelector('#__js_diag').addEventListener('click', function() {
      const btn = this;
      const text = _diagnose();
      navigator.clipboard.writeText(text).catch(function() {});
      _push('diagnose copied (' + text.length + ' chars)');
      btn.textContent = '✓ copied';
      setTimeout(function() { btn.textContent = 'Diagnose (copy)'; }, 1500);
    });

    el.querySelector('#__js_risk').addEventListener('change', function(e) {
      const box = e.target.closest('input[data-aspect]');
      if (!box) return;
      if (!_cfg.risk) _cfg.risk = {};
      _cfg.risk[box.dataset.aspect] = box.checked;
      _saveCfg();
      _planStamp++;
      _push('risk: ' + box.dataset.aspect + ' ' + (box.checked ? 'on' : 'off'));
    });
    const ownerIn = el.querySelector('#__js_owner');
    ownerIn.value = _cfg.owners;
    ownerIn.addEventListener('change', function() {
      const v = this.value.split(',').map(function(s) { return s.trim(); }).filter(Boolean).join(', ');
      if (!v || v === _cfg.owners) { this.value = _cfg.owners; return; }
      _cfg.owners = v; this.value = v; _saveCfg();
      _push('owners: ' + v + ' — search each new one once in the navigator');
      _render();
    });
    el.querySelector('#__js_forgetnav').addEventListener('click', function() {
      _cfg.navTpls = {}; _navReplyAt = 0; _saveCfg();
      _push('learned navigator search forgotten');
      _render();
    });
    el.querySelector('#__js_wipe').addEventListener('click', function() {
      if (!confirm('Forget every teleporter link and room?')) return;
      const deleted = {}, now = Date.now();
      Object.keys(_data.teles).concat(Object.keys(_data.roomTeles || {})).forEach(function(rid) { deleted[rid] = now; });
      // room names/counts are kept — they aren't links, and the round's world is read off them
      _data = { mainRoomId: null, rooms: _data.rooms, teles: {}, roomTeles: {}, worldMainType: {}, deleted: deleted, restored: {} };
      try { localStorage.setItem(STORE_KEY, JSON.stringify(_data)); } catch(_) {} // a wipe overwrites on purpose
      _planStamp++;
      _telesSig = null;
      _push('-- links wiped --');
      _render();
    });

    const telesBox = el.querySelector('#__js_teles');
    telesBox.addEventListener('change', function(e) {
      const sel = e.target.closest('.__js_sel');
      const rid = _curRoom();
      if (!sel || rid == null) return;
      const entry = _currentTeles().find(function(x) { return x.key === sel.dataset.key; });
      if (!entry) return;
      const T = _ensureTele(rid, entry.key, entry.T);
      T.dest = sel.value ? Number(sel.value) : null;
      T.manual = !!sel.value;
      T.hardcoded = false;
      _save();
      _push((T.furni || T.label) + ' (' + entry.key + ') linked to ' + (T.dest != null ? _roomLabel(T.dest) : 'nothing') + ' by hand');
      sel.blur();
      _telesSig = null;
      _render();
    });
    // The ✥ button picks that row as the d-pad target; again = back to all scoreboards.
    telesBox.addEventListener('click', function(e) {
      const mv = e.target.closest('.__js_mv[data-key]');
      if (!mv) return;
      _selKey = _selKey === mv.dataset.key ? null : mv.dataset.key;
      _telesSig = null;
      _render();
    });

    window.__js_render = function() { _open = true; _countHere(); _telesSig = null; _render(); };
    setInterval(function() { if (_open) _render(); }, 250); // route line + yellow rows follow the Jasons near-live
    _push('Jason ready — owners ' + _cfg.owners + ' (search learned for: ' + (_learnedOwners().join(', ') || 'none') + ')');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

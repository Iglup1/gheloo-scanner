// Height of every furni, and if something can stand on it, measured in the hotel (tools/meubeltest).
// The list is on the site (core/data.js, made by tools/meubeltest/maak_hoogtes.js) and is fetched when the hotel
// opens; after the first time it comes from the browser itself.
// Furni that are not in it are logged while you walk around, for everybody: table furni_gezien on data.databin.uk
// (tools/meubeltest/gezien.sql), shown on data.databin.uk/meubels/.
//  - in every room: what the hotel sends with a furni (height, size, state, directions)
//  - where you may inspect wired (your own rooms, rooms with rights): all its wired variables, one question a second
// Only type numbers and numbers go out: no player, room, owner, furni id, place, or text on a furni.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let _map = null, _kinds = null, _asked = -1e9;
  function load() {
    if (_map || !window.__ghk_data || Date.now() - _asked < 10000) return;
    _asked = Date.now();
    window.__ghk_data('hoogtes').then(function(d) {
      const map = new Map();
      for (let i = 0; i < d.data.length; i += 7) map.set(d.data.substr(i, 5), ABC.indexOf(d.data[i + 5]) + 64 * ABC.indexOf(d.data[i + 6]));
      _kinds = d.soorten.split(' ');
      _map = map;
    }).catch(function(e) { console.warn('[Gheloo] meubelhoogtes:', e.message); }); // asked again at the next furni
  }
  setTimeout(load, 3000); // the hotel itself first
  window.__ghk_meubelhoogte = function(name) {
    if (!_map) { load(); return { h: 1, stack: true }; } // not there yet: let the hotel put it on top by itself
    const own = _own[name], v = measured(name) || (own ? own[0] + (own[1] ? '' : 'x') : '1x'); // unknown: 1 high, nothing on top
    return { h: parseFloat(v), stack: v.slice(-1) !== 'x' };
  };
  function measured(name) { // '1.5' or '1.5x' (nothing on top), '' = not measured
    let h = 2166136261, key = '';
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    h = (h >>> 0) % 1073741824;
    for (let i = 0; i < 5; i++) { key += ABC[h % 64]; h = Math.floor(h / 64); }
    return _map.has(key) ? _kinds[_map.get(key)] : '';
  }

  // ── Furni that are not in the list ──
  const URL = 'https://data.databin.uk/rest/v1/', KEY = '__ghk_hoogte_zelf', SENT = '__ghk_furni_gemeld';
  const ASK = 372, ANSWER = 371, MOST = 400; // the inspector of the wired tool; questions in one room
  const stored = function(key) { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (_) { return {}; } };
  const store = function(key, all) {
    const names = Object.keys(all);
    if (names.length > 6000) names.slice(0, 1000).forEach(function(n) { delete all[n]; });
    try { localStorage.setItem(key, JSON.stringify(all)); } catch (_) {}
  };
  const _own = stored(KEY);    // class name -> [height, 1 = something can stand on it, 0 = not, null = not known yet]
  const _level = stored(SENT); // type ('w' in front: wall item) -> on the site: 1 = seen, 2 = with its variables
  const _queue = new Map(), _tried = new Set(), _mute = new Set(); // type -> what still has to go out; types the site doesn't know yet; types without an answer in this room
  let _site = false, _room = 0, _silent = 0, _asks = 0, _wait = null, _sending = false, _pause = 0, _fails = 0;
  function keep(name, h, top) {
    const was = _own[name];
    if (!(h >= 0) || was && was[0] === h && (top === null || was[1] === top)) return;
    _own[name] = [h, top === null && was ? was[1] : top];
    store(KEY, _own);
  }
  // What others logged already
  function fetchSite() {
    fetch(URL + 'furni_gezien?select=type_id,muur,classname,hoogte,vars_op,top:vars->@is_stackable').then(function(r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function(rows) {
      rows.forEach(function(f) {
        _level[(f.muur ? 'w' : '') + f.type_id] = f.vars_op ? 2 : 1;
        if (!f.muur && f.hoogte !== null) _own[f.classname] = [+f.hoogte, f.vars_op ? (f.top === null ? 0 : 1) : _own[f.classname] ? _own[f.classname][1] : null];
      });
    }).catch(function(e) { console.warn('[Gheloo] geziene meubels:', e.message); }).then(function() { _site = true; });
  }
  setTimeout(fetchSite, 6000);

  function answer(raw) { // kind, number of variables, then for each: 8 bytes, name, value, 3 bytes
    const v = new DataView(raw), out = {};
    let o = 14;
    const text = function() { const n = v.getUint16(o), t = new TextDecoder().decode(new Uint8Array(raw, o + 2, n)); o += 2 + n; return t; };
    for (let i = v.getInt32(10); i > 0; i--) { o += 8; const k = text(); out[k] = text(); o += 3; }
    return out;
  }
  const number = function(v) { return /^-?\d{1,12}(\.\d{1,6})?$/.test(String(v)) ? +v : null; };
  function put(to, key, v) { const n = number(v); if (n !== null) to[key] = n; }
  function seen(f, d, wall) { // what comes with a furni in every room
    const out = {};
    put(out, 'breed', d.xdim); put(out, 'lang', d.ydim);
    put(out, 'extra', f.extra); put(out, 'gebruik', f.usagePolicy);
    put(out, 'stand', f.stuff && typeof f.stuff === 'object' ? f.stuff.state : f.state);
    try {
      const obj = window.RoomEngine.getRoomObject(window.RoomEngine.activeRoomId, f.id, wall ? 20 : 10), can = obj && obj.model && obj.model.getValue('furniture_allowed_directions');
      if (can) out.richtingen = can.length;
    } catch (_) {}
    return out;
  }
  function look() {
    const room = window.Room, id = room && room.id, data = window.FurniData;
    if (!_map || !_site || !id || !data || !data.floor) return;
    if (id !== _room) { _room = id; _silent = 0; _asks = 0; _wait = null; _mute.clear(); }
    if (_wait && Date.now() - _wait.t > 2000) { _mute.add(_wait.key); _wait = null; _silent++; }
    let next = null;
    [[room.floorItems, data.floor, ''], [room.wallItems, data.wall, 'w']].forEach(function(l) {
      const items = l[0] || {}, types = new Set();
      for (const k in items) {
        const f = items[k];
        if (types.has(f.typeId)) continue;
        types.add(f.typeId);
        const d = l[1] && l[1][f.typeId], name = d && d.classname, key = l[2] + f.typeId, level = _level[key] || 0;
        if (!name || level > 1 || _tried.has(key) || !l[2] && measured(name)) continue;
        if (!l[2]) keep(name, parseFloat(f.sizeZ), null);
        if (!level && !_queue.has(key)) _queue.set(key, { t: f.typeId, m: l[2] ? 1 : 0, h: l[2] ? null : f.sizeZ, d: seen(f, d, !!l[2]) });
        if (!next && !l[2] && !_mute.has(key) && !(_queue.get(key) || {}).v) next = { id: f.id, type: f.typeId, name: name, key: key };
      }
    });
    // One question at a time; no answer twice = you may not inspect in this room. Not while the wired tool is open: it would show this furni
    if (!next || _wait || _silent > 1 || _asks >= MOST || document.querySelector('[class*="nitro-wired"]')) return;
    _asks++;
    _wait = { type: next.type, name: next.name, key: next.key, t: Date.now(), room: id };
    window.sendPacket('OUT', ASK, '{i:0}{i:' + next.id + '}');
  }
  if (window.PacketStore) window.PacketStore.subscribe(function(p) {
    if (!_wait || p.direction !== 'IN' || !p.raw || new DataView(p.raw).getUint16(4) !== ANSWER) return;
    const w = _wait;
    _wait = null; _silent = 0;
    try {
      const a = answer(p.raw), v = {};
      if (w.room !== window.Room.id || String(a['@class_id']) !== String(w.type)) return; // the answer to someone else's question
      Object.keys(a).forEach(function(k) { if (k[0] === '@' && !/owner|position|^@id$/.test(k)) put(v, k, a[k]); });
      keep(w.name, +a['@height'] / 100, '@is_stackable' in a ? 1 : 0);
      _queue.set(w.key, Object.assign({}, _queue.get(w.key) || { t: w.type, m: 0, h: null }, { v: v })); // a new one: the old one may be on its way
    } catch (_) {}
  });
  function send() {
    if (!_queue.size || _sending || Date.now() < _pause) return;
    const list = Array.from(_queue).slice(0, 40), all = list.map(function(e) { return !!e[1].v; });
    _sending = true;
    fetch(URL + 'rpc/log_furni', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p: list.map(function(e) { return e[1]; }) }) })
      .then(function(r) { if (!r.ok) throw new Error('site geeft ' + r.status); return r.json(); })
      .then(function(done) {
        const ok = new Set(done.map(Number));
        list.forEach(function(e, i) {
          if (_queue.get(e[0]) === e[1]) _queue.delete(e[0]);
          if (ok.has(+e[1].t)) _level[e[0]] = all[i] ? 2 : 1; else _tried.add(e[0]); // not known there yet: next time
        });
        store(SENT, _level);
        _fails = 0;
      })
      .catch(function(e) { _pause = Date.now() + Math.min(600000, 30000 * Math.pow(2, _fails++)); console.warn('[Gheloo] meubels melden:', e.message); })
      .then(function() { _sending = false; });
  }
  setInterval(look, 1000);
  setInterval(send, 5000);
})();

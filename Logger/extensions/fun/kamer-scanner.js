// Kamerscanner: visits every open room from the hotel view and logs the rare furni in it (LTD, SS, Rare,
// Pokémon, Bel-Credits, Diamanten) on data.databin.uk/zeldzaam/. The site remembers per room what happened and hands
// out blocks of 200 room ids, so several accounts can scan at once and a stopped scan goes on where it was.
//
// Measured 2026-12-28: the hotel takes one room request per ±650 ms per account and answers within 90 ms.
// Meanwhile we ask the info of the next rooms (GetGuestRoom): only open rooms are entered, so a doorbell
// never rings. While scanning, room messages stay out of the client and the other tools (__ghk_stil, core/ws.js).
(function () {
  if (window.__ghk_uit && window.__ghk_uit('kamerscanner')) return; // hidden in the menu = off
  if (window.__ghk_kamerscan) return;
  const API = 'https://data.databin.uk/rest/v1/', SITE = 'https://data.databin.uk/zeldzaam/';
  const ROOM_MS = 700, PACKET_MS = 92, QUEUE = 8, KNOWN_ROOM = 5065577;
  const MODES = [['nieuw', 'Nieuwe kamers'], ['slot', 'Op slot'], ['gemist', 'Gemist']];
  const UITLEG = {
    nieuw: 'Alle kamers die nog niet gedaan zijn, vanaf kamer 1.',
    slot: 'Kijkt opnieuw bij kamers die op slot waren. Alleen wat nu open is, wordt gescand.',
    gemist: 'Kamers die geen antwoord gaven, vol waren of je weigerden.',
  };
  const QUIET = ['YouAreOwner', 'Users', 'LoadWiredToolPreferences', 'RoomRating', 'RoomEntryInfo', 'OpenConnection', 'OpenConnectionConfirmation', 'YouAreController',
    'YouAreNotController', 'YoutubeDisplayPlaylists', 'FloorHeightMap', 'Items', 'ObjectsDataUpdate', 'UserUpdate', 'Objects', 'RoomEvent', 'PetFigureUpdate', 'RoomReady',
    'HabboGroupBadges', 'RoomProperty', 'UserRemove', 'HeightMap', 'HeightMapUpdate', 'RoomVisualizationSettings', 'AvatarEffect', 'Chat', 'Shout', 'Whisper', 'UserTyping',
    'Dance', 'Expression', 'CarryObject', 'Sleep', 'UserChange', 'ObjectAdd', 'ObjectUpdate', 'ObjectRemove', 'ObjectDataUpdate', 'ItemAdd', 'ItemUpdate', 'ItemRemove',
    'ItemDataUpdate', 'SlideObjectBundle', 'WiredMovements', 'DiceValue', 'RoomEntryTile', 'FurnitureAliases', 'CloseConnection', 'CantConnect', 'Doorbell',
    'FlatAccessDenied', 'RoomForward'];

  const S = { on: false, mode: 'nieuw', text: 'Staat uit', rooms: 0, rares: 0, late: 0, since: 0, found: [], site: null };
  let run = 0;             // number of the current scan; a loop with an older number stops
  let ours = false;        // true while we send a room request ourselves
  let cur = null;          // room being visited
  let asked = new Map();   // room id -> info not answered yet
  let queue = [];          // open rooms waiting for a visit
  let out = [], sending = null, sendFails = 0, sendAfter = 0;
  let quietIds = null, IN = {}, lastPacket = 0, lastRoom = 0, known = KNOWN_ROOM, lastInfo = 0, lastAsk = 0, wake = null, oldEnter = null;
  let panel = null; const E = {};

  const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  // Waits until something came in, or at most ms
  const waitNews = function (ms) { return new Promise(function (r) { const t = setTimeout(done, ms); function done() { clearTimeout(t); wake = null; r(); } wake = done; }); };
  const news = function () { if (wake) wake(); };
  function id(dir, name) {
    const all = window.PKT[dir];
    for (const k in all) if (window.shortName(all[k], dir) === name) return +k;
    return null;
  }
  async function send(name, expr) {
    const d = PACKET_MS - (Date.now() - lastPacket);
    if (d > 0) await sleep(d);
    lastPacket = Date.now();
    ours = true;
    try { return window.sendPacket('OUT', id('OUT', name), expr || ''); } finally { ours = false; }
  }

  // ── What counts as rare. "(geen SS)" and "(geen rare)" do not match on purpose. ──
  function kind(name, cls, serial) {
    if (serial || /\(LTD\)/i.test(name)) return 'LTD';
    if (/\(SS\)/i.test(name)) return 'SS';
    if (/\(Rare\)/i.test(name)) return 'Rare';
    if (/^BCL_/i.test(cls) || /\(BC\)/i.test(name)) return 'Bel-Credits';
    if (/^\d+ Diamanten/i.test(name)) return 'Diamanten';
    if (/^pokeweebz/i.test(cls) || /pok[eé]mon/i.test(name)) return 'Pokémon';
    return null;
  }
  function rares(items, wall) {
    const list = window.FurniData[wall ? 'wall' : 'floor'], res = [];
    items.forEach(function (it) {
      const f = list[it.typeId] || {}, serial = it.stuff && it.stuff.uniqueSerial, c = kind(f.name || '', f.classname || '', serial);
      if (c) res.push({ i: it.id, w: wall ? 1 : 0, t: it.typeId, k: f.classname || '', n: f.name || f.classname || 'Meubel ' + it.typeId, c: c, o: it.ownerId, on: it.ownerName, s: serial || null, z: (it.stuff && it.stuff.uniqueSerialSize) || null, x: wall ? null : it.x, y: wall ? null : it.y });
    });
    return res;
  }

  // ── Incoming ──
  function quiet(raw, h) {
    if (h === IN.info) {
      const p = window.PacketParsers.IN.GetGuestRoomResult(raw);
      if (!p || p.entered) return false;
      lastInfo = Date.now();
      const a = asked.get(p.room.flatId);
      if (a && a.n > 1) S.late++;
      if (!a) return a === null;
      asked.set(p.room.flatId, null);
      known = p.room.flatId;
      if (p.room.doorMode === 0) queue.push(p.room); else report(p.room, 'slot');
      news();
      return true;
    }
    if (!quietIds.has(h)) return false;
    if (cur) {
      if (h === IN.ready) { const p = window.PacketParsers.IN.RoomReady(raw); if (p && p.roomId === cur.room.flatId) cur.ready = true; }
      else if (h === IN.floor && cur.ready) cur.floor = raw;
      else if (h === IN.wall && cur.ready) cur.wall = raw;
      else if (h === IN.cant) cur.no = new DataView(raw).getInt32(6) === 1 ? 'vol' : 'geweigerd';
      else if (h === IN.bell || h === IN.denied) cur.no = 'slot';
      else return true;
      news();
    }
    return true;
  }

  // ── Site ──
  async function rpc(fn, body) {
    const r = await fetch(API + 'rpc/' + fn, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (!r.ok) throw new Error('site ' + r.status);
    return r.json();
  }
  function report(room, status, count, items) {
    out.push({ id: room.flatId, s: status, d: room.doorMode, n: room.roomName, o: room.ownerId, on: room.ownerName, sc: room.score, c: count, i: items });
    if (status === 'ok') S.rooms++;
  }
  // Sends what is waiting; what fails stays in the list. extra = the state of the block, only with the last part.
  function flush(extra) {
    if (sending) return sending.then(function () { return flush(extra); });
    if (!out.length && !extra) return Promise.resolve(true);
    let n = 0, items = 0;
    while (n < out.length && n < 100 && items < 5000) items += (out[n++].i || []).length;
    const part = out.slice(0, n), last = n === out.length;
    sending = rpc('scan_submit', Object.assign({ p: Object.assign({ worker: window._selfName, rooms: part }, last && extra) })).then(function () {
      out.splice(0, n); sendFails = 0; return true;
    }, function (e) {
      sendFails++; sendAfter = Date.now() + Math.min(60000, 3000 * sendFails);
      console.warn('[Kamerscanner]', e.message); return false;
    });
    const p = sending;
    return p.then(function (ok) { sending = null; return ok && !last ? flush(extra) : ok; });
  }
  async function flushAll(me, extra) {
    while (!(await flush(extra))) {
      if (me !== run) return false;
      say('Site niet bereikbaar, probeert het zo opnieuw');
      await sleep(Math.max(500, sendAfter - Date.now()));
    }
    return true;
  }

  // ── Scanning ──
  // Is the hotel answering? Asks a room that exists until it does.
  async function alive(me) {
    let was = true;
    while (me === run) {
      const t = Date.now();
      if (!asked.has(known)) asked.set(known, null);
      await send('GetGuestRoom', '{i:' + known + '}{i:0}{i:0}');
      while (lastInfo < t && Date.now() - t < 2500) await waitNews(200);
      if (lastInfo >= t) return was;
      was = false;
      say('Het hotel antwoordt niet, wacht even');
      await sleep(5000);
    }
    return false;
  }
  async function visit(me, room) {
    const c = cur = { room: room };
    await send('OpenFlatConnection', '{i:' + room.flatId + '}{s:""}');
    lastRoom = Date.now();
    while (!c.ready && !c.no && Date.now() - lastRoom < 3000) await waitNews(100);
    if (c.ready && !c.no) {
      await send('GetHeightMap');
      const t = Date.now();
      while (!(c.floor && c.wall) && !c.no && Date.now() - t < 6000) await waitNews(100);
    }
    cur = null;
    if (me !== run) return true;
    if (c.no) { if (c.no === 'slot') await send('Quit'); report(room, c.no); return true; }
    if (!c.floor || !c.wall) return false;
    const f = window.PacketParsers.IN.Objects(c.floor), w = window.PacketParsers.IN.Items(c.wall);
    // A list that could not be read to the end is a missed room, not an empty one
    if (!f || !w || !whole(c.floor, f.count) || !whole(c.wall, w.count)) return false;
    const items = rares(f.items, false).concat(rares(w.items, true));
    report(room, 'ok', f.count + w.count, items);
    if (items.length) {
      S.rares += items.length;
      S.found.unshift({ room: room, items: items }); S.found.length = Math.min(S.found.length, 30);
    }
    return true;
  }
  function whole(raw, count) {
    const r = window.makeReader(raw);
    for (let i = r.int(); i > 0; i--) { r.int(); r.str(); }
    return r.int() === count;
  }
  // One list of room ids: ask info, visit what is open. Returns how many do not exist, or -1 when stopped.
  async function scanIds(me, ids, label, isBlock) {
    const late = S.late;
    let todo = ids.slice(), again = [], misses = 0;
    const tried = new Set();
    asked = new Map(); queue = [];
    ids.forEach(function (i) { asked.set(i, { n: 0 }); });
    while (me === run) {
      if (Date.now() > sendAfter && (out.length >= 25 || out.reduce(function (n, r) { return n + (r.i || []).length; }, 0) > 3000)) flush();
      if (out.length > 400) { say('Site niet bereikbaar, wacht even'); await sleep(2000); continue; }
      if (queue.length && Date.now() - lastRoom >= ROOM_MS) {
        const room = queue.shift();
        say(label + ' · ' + room.roomName);
        if (await visit(me, room)) misses = 0;
        else {
          misses++;
          if (tried.has(room.flatId)) report(room, 'gemist'); else { tried.add(room.flatId); again.push(room); }
          if (misses >= 3) { await send('Quit'); await alive(me); misses = 0; }
        }
      } else if (todo.length && queue.length < QUEUE) {
        const i = todo.shift(), a = asked.get(i);
        if (a) { a.n++; await send('GetGuestRoom', '{i:' + i + '}{i:0}{i:0}'); lastAsk = Date.now(); }
      } else if (queue.length) await sleep(Math.max(1, ROOM_MS - (Date.now() - lastRoom)));
      else if (again.length) { queue = again; again = []; }
      else {
        // Everything asked. No answer = the room does not exist, but only if the hotel is answering at all.
        // Answers do not come in order: a room the hotel has to look up can take longer than the check below.
        if (Date.now() - lastAsk < 900) { await waitNews(100); continue; }
        const ok = await alive(me);
        const open = ids.filter(function (i) { return asked.get(i); });
        // Measured: an answer never got lost (0 of 350). So 1 in 5 is asked twice, all of them once that ever brings up a room, and rooms we know always.
        const more = ok ? open.filter(function (i) { return asked.get(i).n < 2 && (!isBlock || i % 5 === 0 || S.late > late); }) : open;
        if (!ok) open.forEach(function (i) { asked.get(i).n = 0; });
        if (more.length) { todo = more; continue; }
        if (queue.length) continue;
        if (!isBlock) open.forEach(function (i) { out.push({ id: i, s: 'weg' }); });
        return open.length;
      }
    }
    return -1;
  }
  async function claim(me, mode, before) {
    while (me === run) {
      try { return await rpc('scan_claim', { p_worker: window._selfName, p_mode: mode, p_before: before }); }
      catch (e) { say('Site niet bereikbaar, probeert het zo opnieuw'); await sleep(5000); }
    }
    return {};
  }
  async function loop(me, mode) {
    const before = new Date().toISOString();
    while (me === run) {
      say('Volgende kamers ophalen');
      const c = await claim(me, mode, before);
      if (me !== run) { if (c.block != null) await flush({ block: c.block, los: true }); return; }
      if (mode === 'nieuw') {
        if (c.block == null) return stop('Klaar: alle kamers zijn gedaan');
        const skip = new Set(c.skip), ids = [];
        for (let i = c.from; i <= c.to; i++) if (i > 0 && !skip.has(i)) ids.push(i);
        const gone = await scanIds(me, ids, 'Kamers ' + c.from + ' - ' + c.to, true);
        if (gone < 0) { await flush({ block: c.block, los: true }); return; }
        if (!(await flushAll(me, { block: c.block, done: true, gone: gone }))) return;
      } else {
        if (!c.ids || !c.ids.length) return stop('Klaar: deze lijst is helemaal nagekeken');
        if (await scanIds(me, c.ids, mode === 'slot' ? 'Op slot' : 'Gemist', false) < 0) { await flush(); return; }
        if (!(await flushAll(me))) return;
      }
    }
  }
  async function start() {
    if (S.on) return;
    if (!window._selfName || !window.FurniData.ready) { say('Het hotel laadt nog, probeer het zo opnieuw'); return; }
    IN = { info: id('IN', 'GetGuestRoomResult'), ready: id('IN', 'RoomReady'), floor: id('IN', 'Objects'), wall: id('IN', 'Items'), cant: id('IN', 'CantConnect'), bell: id('IN', 'Doorbell'), denied: id('IN', 'FlatAccessDenied') };
    quietIds = new Set(QUIET.map(function (n) { return id('IN', n); }).filter(function (n) { return n !== null; }));
    const me = ++run;
    S.on = true; S.rooms = S.rares = 0; S.found = []; S.since = Date.now();
    oldEnter = window._lastRoomEnterPacket;
    say('Naar het hotel-overzicht');
    await send('Quit');
    await sleep(900);
    if (me !== run) return;
    window.__ghk_stil = quiet;
    loop(me, S.mode).catch(function (e) { console.error('[Kamerscanner]', e); if (me === run) stop('Gestopt door een fout: ' + e.message); });
  }
  // keepRoom: the player walked into a room, so do not leave it again
  function stop(text, keepRoom) {
    if (!S.on) return;
    run++; S.on = false; cur = null; news();
    window.__ghk_stil = null;
    if (!keepRoom) { window._lastRoomEnterPacket = oldEnter; send('Quit'); }
    say(text || 'Gestopt. Start gaat verder waar je was.');
    setTimeout(stats, 1500);
  }
  window.onPacket('OpenFlatConnection', function (p) { if (S.on && !ours && p.direction === 'OUT') stop('Gestopt omdat je een kamer in ging', true); });

  // ── Panel ──
  function say(t) { S.text = t; draw(); }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  const nl = function (n) { return Number(n || 0).toLocaleString('nl-BE'); };
  async function stats() {
    if (!panel || panel.style.display === 'none') return;
    try { S.site = await rpc('scan_overzicht'); } catch (e) { /* keep the last numbers */ }
    draw();
  }
  function draw() {
    if (!panel || panel.style.display === 'none') return;
    const st = (S.site && S.site.status) || {}, missed = (st.gemist || 0) + (st.vol || 0) + (st.geweigerd || 0);
    E.tabs.forEach(function (b) {
      const k = b.dataset.k, n = k === 'slot' ? st.slot : k === 'gemist' ? missed : 0;
      b.classList.toggle('aan', k === S.mode); b.setAttribute('aria-pressed', String(k === S.mode)); b.disabled = S.on;
      b.textContent = MODES.find(function (m) { return m[0] === k; })[1] + (n ? ' ' + nl(n) : '');
    });
    E.uitleg.textContent = UITLEG[S.mode];
    E.go.textContent = S.on ? 'Stop' : 'Start'; E.go.classList.toggle('stop', S.on);
    E.text.textContent = S.text;
    const h = (Date.now() - S.since) / 3600000;
    E.nu.textContent = S.since ? nl(S.rooms) + ' kamers gescand, ' + nl(S.rares) + ' zeldzaam' + (S.on && h > 0.01 ? ' · ' + nl(Math.round(S.rooms / h)) + ' kamers per uur' : '') : '';
    if (S.site) {
      E.bar.style.width = 100 * S.site.blokken / S.site.totaal + '%';
      E.site.textContent = (100 * S.site.blokken / S.site.totaal).toFixed(2).replace('.', ',') + '% van het hotel · ' + nl(st.ok) + ' gescand · ' + nl(st.slot) + ' op slot · ' + nl(missed) + ' gemist';
    }
    E.found.textContent = '';
    if (!S.found.length) E.found.append(el('div', '__ks_leeg', 'Nog niets gevonden in deze ronde'));
    S.found.forEach(function (f) {
      const by = {};
      f.items.forEach(function (i) { by[i.n] = (by[i.n] || 0) + 1; });
      const names = Object.keys(by), r = el('div', '__ks_vondst');
      r.append(el('b', '', names.slice(0, 3).map(function (n) { return n + (by[n] > 1 ? ' ×' + by[n] : ''); }).join(', ') + (names.length > 3 ? ' en ' + (names.length - 3) + ' andere' : '')),
        el('small', '', f.room.roomName + ' · ' + f.room.ownerName));
      E.found.append(r);
    });
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__ks_panel{position:fixed;top:16px;right:16px;width:320px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}#__ks_panel *{box-sizing:border-box}' +
      '.__ks_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__ks_hdr span:first-child{flex:1}' +
      '.__ks_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__ks_close:hover{color:#eceefb}' +
      '.__ks_body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:8px}.__ks_grijs{color:#82849a;font-size:11px}' +
      '.__ks_tabs{display:flex;gap:4px;padding:3px;border-radius:9px;background:#0A0B10}.__ks_tabs button{flex:1 1 auto;padding:6px 4px;border:0;border-radius:7px;background:none;color:#82849a;font:inherit;cursor:pointer}.__ks_tabs button:hover{color:#eceefb}.__ks_tabs button.aan{background:#23252f;color:#eceefb}.__ks_tabs button:disabled{cursor:default}' +
      '.__ks_go{border:0;border-radius:8px;padding:9px;background:#6C7CFF;color:#0A0B10;font:600 13px system-ui;cursor:pointer}.__ks_go.stop{background:#23252f;color:#eceefb}.__ks_go:hover{filter:brightness(1.1)}' +
      '.__ks_text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__ks_track{height:4px;border-radius:2px;background:#23252f;overflow:hidden}.__ks_track div{height:100%;min-width:2px;background:#6C7CFF}' +
      '.__ks_found{max-height:200px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent;display:flex;flex-direction:column;gap:4px}.__ks_vondst{padding:6px 9px;border-radius:8px;background:#1c1e2a}.__ks_vondst b{display:block;font-weight:500}.__ks_vondst small,.__ks_leeg{color:#82849a;font-size:11px}' +
      '.__ks_link{color:#A6B0FF;font-size:12px;text-decoration:none}.__ks_link:hover{text-decoration:underline}#__ks_panel button:focus-visible{outline:2px solid #6C7CFF}';
    document.head.appendChild(style);
    panel = el('div'); panel.id = '__ks_panel'; panel.style.display = 'none';
    const hdr = el('div', '__ks_hdr'), close = el('span', '__ks_close', '×'), body = el('div', '__ks_body'), tabs = el('div', '__ks_tabs'), track = el('div', '__ks_track');
    hdr.append(el('span', '', 'Kamerscanner'), close);
    E.tabs = MODES.map(function (m) {
      const b = el('button', '', m[1]); b.dataset.k = m[0];
      b.addEventListener('click', function () { S.mode = m[0]; draw(); });
      tabs.append(b); return b;
    });
    E.uitleg = el('div', '__ks_grijs'); E.go = el('button', '__ks_go'); E.text = el('div', '__ks_text'); E.nu = el('div', '__ks_grijs');
    E.bar = el('div'); track.append(E.bar); E.site = el('div', '__ks_grijs', 'Stand ophalen'); E.found = el('div', '__ks_found');
    E.go.addEventListener('click', function () { if (S.on) stop(); else start(); });
    const link = el('a', '__ks_link', 'Alles bekijken op de site'); link.href = SITE; link.target = '_blank'; link.rel = 'noopener';
    body.append(tabs, E.uitleg, E.go, E.text, E.nu, track, E.site, E.found, link);
    panel.append(hdr, body);
    document.body.appendChild(panel);
    close.addEventListener('click', function () { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_ks_pos', function (e) { return e.target === close; });
    setInterval(stats, 15000);
  }
  window.__ghk_kamerscan = { state: S, start: start, stop: stop, open: function () { draw(); stats(); }, mode: function (m) { if (!S.on) { S.mode = m; draw(); } }, kind: kind };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

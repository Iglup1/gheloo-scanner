// Build Mode (Rooms > Build Mode): one window with
//  - Opties: every building help on or off (undo arrows, Ctrl+Z, wired aura, notes, ...). The other
//    files ask window.__ghk_build.on(key).
//  - Geschiedenis: what was placed, moved, turned, picked up or saved in this room, by you and by
//    others with rights, and what wired moved, since you came in. The newest is at the bottom. A
//    line has a button to put it back (or do it again); a click on it opens the details.
//
// Who did it: the server only says so for picking up (picker) and placing (owner). Of a move it does
// not. Yours are known from what this client sent. For another one: the only other person with rights
// in the room gets "waarschijnlijk", with several it is "Iemand met rechten", and with nobody there
// it was a wired. The same goes for a furni that keeps moving. Wired usually moves furni with a packet
// of its own, so then it is sure. As long as wired keeps moving things (a game) it stays one line,
// that remembers where every furni stood before the first move.
// Furni ids are only good until the room is loaded again, so nothing is saved.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_build) return;

  const KEY = '__ghk_buildmode';
  const OPTIONS = [
    ['Bouwen'],
    ['pijlen', 'Undo- en redo-pijltjes', 'Linksboven, als bouwen aan staat'],
    ['toetsen', 'Ctrl+Z, Ctrl+Y en Ctrl+A', 'Ongedaan, opnieuw en stoppen met bouwen. Ook als bouwen uit staat'],
    ['teller', 'Teller tijdens het plaatsen', 'Welk meubel en hoeveel je over hebt, klik = shop'],
    ['plaatsen', 'Beter plaatsen', 'Snel klikken mag, het meubel blijft aan je muis. Ook als bouwen uit staat'],
    ['inkleuren', 'Inkleuren met Ctrl', 'Ctrl + slepen = een hele rij, ook op de muur'],
    ['bevestigen', 'Inkleuren en pad eerst bekijken', 'Nog eens klikken = plaatsen, Escape of Ctrl+Z = weg'],
    ['turbo', 'Rijen sneller plaatsen', 'Vanaf 4 dezelfde met de kopieertool van het hotel'],
    ['pad', 'Pad met Shift', 'Shift + slepen, of klik op A en dan op B. Scrollen = met of zonder hoeken. Ctrl + Shift + slepen = een gevulde rechthoek'],
    ['toren', 'Toren met Alt', 'Alt + naar boven slepen = op elkaar stapelen'],
    ['snelbalk', 'Snelbalk', '6 vakjes en de laatste 3, toetsen 1 tot 9, en hoogte, staat en richting'],
    ['assen', 'Assen om een meubel', 'Middelste muisknop op een meubel: slepen langs x, y of z. Ctrl + Shift + slepen = een gebied kiezen, Ctrl + Alt + slepen = eruit halen'],
    ['touchpad', 'Touchpad', 'Tik met twee vingers op een meubel = middelste muisknop, zodra je een touchpad gebruikt'],
    ['groepen', 'Groepen', 'Venstertje rechtsonder: zet meubels samen in een groep, zoals lagen'],
    ['vloeiend', 'Vloeiend voorbeeld', 'Het meubel glijdt mee bij plaatsen en verplaatsen. Ook als bouwen uit staat'],
    ['geschiedenis', 'Geschiedenis bijhouden', 'Wat jij, anderen en wired in de kamer veranderen'],
    ['Wired'],
    ['gloed', 'Aura om gekozen meubels', 'Uit = de grijze kleur van het hotel'],
    ['tonen', 'Toon meubels en Zelfde soort', 'Zie wat je gekozen hebt, ook per soort'],
    ['wiredundo', 'Undo en redo in de wired', 'Pijltjes in de titelbalk'],
    ['wiredterug', 'Instellingen bij ongedaan maken', 'Opgepakte wired komt terug zoals hij was'],
    ['leren', 'Wired delen om van te leren', 'Stuurt wat je in een wired opslaat naar databin, met je naam en de teksten erin'],
    ['notities', 'Notities', 'Per wired en per stapel, met de stapels die eraan gekoppeld zijn'],
    ['stapels', 'Alleen deze stapel', 'Knop in de titelbalk: andere wireds doorschijnend'],
    ['logo', 'Plaatje van de wired', 'Naast de naam'],
    ['geavanceerd', 'Geavanceerde instellingen altijd open', '']
  ];
  const T = window.__ghk_invoer.tekst; // Cmd on a Mac, two fingers on a touchpad
  const OPT = OPTIONS.filter(function(o) { return o[1]; }).map(function(o) { return o[0]; });
  // The building helps wait for the switch at the top left (ongedaan.js): off again after a reload. Keeping
  // the history and everything of wired does not need it, and neither do Ctrl+Z, placing and moving smoothly: only their own option turns those off
  const ALWAYS = ['geschiedenis', 'plaatsen', 'vloeiend', 'turbo', 'toetsen']; /* not 'teller': the bar is only there while building (owner) */
  const BUILDING = new Set(OPT.slice(0, OPT.indexOf('gloed')).filter(function(k) { return ALWAYS.indexOf(k) === -1; }));
  let _live = false;
  // The height, state and direction tools go off when the last pieces that you placed with them are there
  function quiet() {
    if (_live) return;
    if (window.__ghk_plaatsen && window.__ghk_plaatsen.finishing()) { setTimeout(quiet, 200); return; }
    if (window.__ghk_bouwstand) window.__ghk_bouwstand.off();
  }
  function start(value) {
    if (_live === !!value) return;
    _live = !!value;
    if (!_live) {
      if (window.__ghk_plaatsen && window.__ghk_plaatsen.busy()) window.__ghk_plaatsen.stop();
      quiet();
    } else if (window.__ghk_voorraad) window.__ghk_voorraad(); // what you have, so you do not have to open your inventory first
    draw();
  }
  let _cfg = {};
  try { _cfg = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) {}
  function on(key) { return _cfg[key] !== false; }
  function set(keys, value) {
    keys.forEach(function(k) { _cfg[k] = value; });
    try { localStorage.setItem(KEY, JSON.stringify(_cfg)); } catch (_) {}
    if (window.Gheloo) window.Gheloo.setActive('buildmode', OPT.some(on));
    draw();
  }

  // ── What happens in the room ──
  const OUT = { place: 1258, move: 248, moveWall: 168, pick: 3456, tool: 397, history: 399, walk: 3320, use: 99 };
  const WIRED_SAVE = [1520, 2281, 3203, 358, 363, 366];
  const IN = { 1534: 'ObjectAdd', 3776: 'ObjectUpdate', 2703: 'ObjectRemove', 402: 'ObjectRemoveMultiple', 2187: 'ItemAdd', 2009: 'ItemUpdate', 3208: 'ItemRemove' };
  const MAX = 300, GROUP_MS = 1300, WIRED_MOVES = 360;
  let _log = [], _room = 0, _nr = 0;
  const _sent = new Map();   // furni key -> until when a change of it is mine
  const _mute = new Map();   // furni key -> until when its changes are my own "put back"
  const _busyMoves = new Map(); // furni key -> times it was moved by somebody else
  let _mineUntil = 0;        // after a click with the construction tool or undo/redo: all changes
  let _tool = '';            // the construction tool as the player has set it ('' = nothing on)
  let _working = 0;          // number of the line that is being put back
  let _halt = false;         // pressed stop meanwhile

  const now = function() { return performance.now(); };
  const live = function(k) { const r = window.Room; return r && (k[0] === 'S' ? r.floorItems : r.wallItems)[k.slice(1)]; };
  const posOf = function(f) { return f.location !== undefined ? { a: f.location } : { x: f.x, y: f.y, z: +f.z, d: f.facing }; };
  function samePos(p, q) { return p.a !== undefined || q.a !== undefined ? p.a === q.a : p.x === q.x && p.y === q.y && p.d === q.d && Math.abs(p.z - q.z) < 0.011; }
  function session() { try { return window.RoomEngine._roomSessionManager.getSession(window.RoomEngine.activeRoomId); } catch (_) { return null; } }
  function me() { return Object.values(window.Room.users || {}).find(function(u) { return u.name === window._selfName; }); }
  function others() { // names of the others with rights who are in the room
    const e = window.RoomEngine;
    try {
      return e.getRoomObjects(e.activeRoomId, 100).filter(function(o) { return !o.model.getValue('own_user') && o.model.getValue('figure_flat_control') >= 1; })
        .map(function(o) { const u = Object.values(window.Room.users).find(function(x) { return x.index === o.id; }); return u && u.name; }).filter(Boolean);
    } catch (_) { return []; }
  }
  function nameOf(kind, typeId) {
    const f = window.FurniData && window.FurniData[kind === 'S' ? 'floor' : 'wall'][typeId];
    return f && f.name || 'Meubel';
  }
  // who: name; sure: false = a guess
  function add(what, who, mine, sure, item) {
    const wired = who === WIRED;
    // What you do and what wired does can go on at the same time
    const last = _log.slice(0, 4).find(function(e) { return e.what === what && e.who === who && !e.undone && now() - e.last < GROUP_MS && e.items.length < (wired ? 3000 : 500); });
    if (last) {
      const had = last.map.get(item.k);
      if (had) {
        had.to = item.to;
        // Wired that goes around comes past the start again: that is only "nothing changed" at the end
        if (!wired && had.from && had.to && samePos(had.from, had.to)) { last.items.splice(last.items.indexOf(had), 1); last.map.delete(item.k); }
      } else { last.items.push(item); last.map.set(item.k, item); }
      if (!last.items.length) _log.splice(_log.indexOf(last), 1);
      else last.last = now();
    } else {
      _log.unshift({ nr: ++_nr, what: what, who: who, mine: mine, sure: sure, items: [item], map: new Map([[item.k, item]]), last: now(), time: new Date().toTimeString().slice(0, 8), undone: false, note: '' });
      if (_log.length > MAX) _log.pop();
    }
    drawSoon(wired);
  }
  const WIRED = 'Wired';
  function byWired(k, f, to) {
    const from = posOf(f);
    if (_mute.get(k) > now() || samePos(from, to)) return;
    add('verplaats', WIRED, false, true, { k: k, typeId: f.typeId, from: from, to: to, owner: f.ownerName });
  }
  // A wired that has finished and left things where they were is no change
  setInterval(function() {
    const n = _log.length;
    _log = _log.filter(function(e) {
      if (e.who !== WIRED || e.checked || now() - e.last < GROUP_MS) return true;
      e.checked = true;
      e.items = e.items.filter(function(i) { return !samePos(i.from, i.to); });
      return e.items.length;
    });
    if (_log.length !== n) drawSoon();
  }, 1000);
  function changed(k, typeId, from, to, owner, picker) {
    if (from && to && samePos(from, to) || !from && !to) return;
    if (_mute.get(k) > now()) return;
    const self = me(), mine = picker !== undefined ? !!self && picker === self.id : _sent.get(k) > now() || now() < _mineUntil;
    let who = window._selfName, sure = true;
    if (!mine) {
      if (picker !== undefined) {
        const u = Object.values(window.Room.users || {}).find(function(x) { return x.id === picker; });
        if (!picker) return; // no picker: the hotel or a wired took it away
        who = u ? u.name : 'Iemand';
      } else if (!from) { who = owner || 'Iemand'; if (owner === window._selfName) return add('plaats', who, true, true, { k: k, typeId: typeId, from: from, to: to, owner: owner }); } // your own furni: only you can place it (a copy with the tool)
      else {
        const there = others(), n = (_busyMoves.get(k) || 0) + 1;
        _busyMoves.set(k, n);
        if (!there.length || n > 6) { byWired(k, live(k), to); return; }
        who = there.length === 1 ? there[0] : 'Iemand met rechten';
        sure = there.length !== 1;
      }
    }
    const turned = from && to && from.a === undefined && from.x === to.x && from.y === to.y && Math.abs(from.z - to.z) < 0.011;
    add(!from ? 'plaats' : !to ? 'pak' : turned ? 'draai' : 'verplaats', who, mine, sure, { k: k, typeId: typeId, from: from, to: to, owner: owner });
  }
  setInterval(function() { _busyMoves.clear(); }, 30000);

  function ready() {
    const id = window.Room && window.Room.id;
    if (id !== _room) { _room = id; _log = []; _sent.clear(); _mute.clear(); _busyMoves.clear(); drawSoon(); }
    const s = session();
    return on('geschiedenis') && id && s && s.controllerLevel >= 1;
  }
  // Runs before window.Room takes the change over, so the old place is still known there
  window._incomingManipulators.push(function(raw, id) {
    if (id === WIRED_MOVES) {
      if (!ready()) return;
      const p = window.PacketParsers.IN.SlideObjectBundle(raw);
      if (p) p.items.forEach(function(i) { const f = live('S' + i.id); if (f) byWired('S' + i.id, f, { x: i.x, y: i.y, z: i.z, d: i.facing }); });
      return;
    }
    const name = IN[id];
    if (!name || !ready()) return;
    const kind = name.indexOf('Item') === 0 ? 'I' : 'S';
    if (name === 'ObjectRemoveMultiple') {
      const p = window.PacketParsers.IN[name](raw);
      if (p && p.pickerId !== -1) p.ids.forEach(function(i) { const f = live('S' + i); if (f) changed('S' + i, f.typeId, posOf(f), null, f.ownerName, p.pickerId); });
      return;
    }
    if (name === 'ObjectRemove' || name === 'ItemRemove') {
      const r = window.makeReader(raw), fid = parseInt(r.str()), f = live(kind + fid);
      if (kind === 'S') r.bool(); // rented item that ran out
      if (f) changed(kind + fid, f.typeId, posOf(f), null, f.ownerName, r.int());
      return;
    }
    const p = window.PacketParsers.IN[name](raw);
    if (!p) return;
    const was = live(kind + p.id);
    changed(kind + p.id, p.typeId, was ? posOf(was) : null, posOf(p), p.ownerName);
  });
  window._outgoingManipulators.push(function(raw, id) {
    if (id === OUT.tool) { if (!_working) _tool = toolText(raw); return; }
    if (id === OUT.history) { _mineUntil = now() + 1500; return; }
    if (id === OUT.walk) { if (_tool) _mineUntil = now() + 1500; return; }
    const isSave = WIRED_SAVE.indexOf(id) !== -1;
    if (!isSave && id !== OUT.place && id !== OUT.move && id !== OUT.moveWall && id !== OUT.pick) return;
    const r = window.makeReader(raw);
    if (isSave) {
      const fid = r.int(), f = live('S' + fid);
      if (f && ready()) add('wired', window._selfName, true, true, { k: 'S' + fid, typeId: f.typeId, from: posOf(f), to: posOf(f) });
      return;
    }
    let k;
    if (id === OUT.place) { const t = r.str().split(' '); k = (t.length > 1 && t[1][0] === ':' ? 'I' : 'S') + t[0]; }
    else if (id === OUT.pick) { const c = r.int(); k = (c === 2 || c === 10 ? 'S' : 'I') + r.int(); }
    else k = (id === OUT.move ? 'S' : 'I') + r.int();
    _sent.set(k, now() + 3000);
    if (_tool) _mineUntil = now() + 1500; // "same furni" of the tool changes others along
  });

  // ── The construction tool: sets the exact height for a move or a new furni ──
  const FIELDS = 'bibibibibbbbbbbiiiibbbb';
  function toolText(raw) {
    const r = window.makeReader(raw);
    let out = '', any = false;
    try {
      for (const f of FIELDS) {
        const v = f === 'b' ? (r.bool() ? 1 : 0) : r.int();
        if (f === 'b' && v) any = true;
        out += '{' + f + ':' + v + '}';
      }
    } catch (_) { return ''; }
    return any ? out : '';
  }
  function height(z) {
    let i = 0;
    return FIELDS.replace(/./g, function(f) { i++; return '{' + f + ':' + (z === null || i > 2 ? 0 : i === 1 ? 1 : Math.round(z * 100)) + '}'; });
  }

  // ── Put back, and do again ──
  const wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  const send = function(id, text) { window.sendPacket('OUT', id, text); };
  // null = fine, else why not
  function cannot(item, to) {
    if (to && !live(item.k) && item.owner && item.owner !== window._selfName) return 'van ' + item.owner;
    if (!to && !live(item.k)) return 'al weg';
    return null;
  }
  async function bring(list, note, nr) { // list: [{ item, to }]
    if (_working) return 0;
    _working = nr;
    _halt = false;
    const tool = window.__ghk_bouwstand;
    while (tool && !tool.claim('terug') && !_halt) await wait(50); // what is being placed or moved goes first
    let h; // height above the floor the tool is set to
    const floor = function(x, y) { try { return window.RoomEngine.getLegacyWallGeometry(window.RoomEngine.activeRoomId).getHeight(x, y) || 0; } catch (_) { return 0; } };
    const done = function(e) { const f = live(e.item.k); return e.to ? f && samePos(posOf(f), e.to) : !f; };
    async function round(list) {
      const rid = _room, start = now();
      list.sort(function(a, b) { return (a.to && a.to.z || 0) - (b.to && b.to.z || 0); }); // from the floor up
      for (let i = 0; i < list.length && window.Room.id === rid && !_halt; i++) {
        if (done(list[i])) continue;
        const k = list[i].item.k, to = list[i].to, id = k.slice(1), here = live(k), up = to && to.a === undefined ? Math.round((to.z - floor(to.x, to.y)) * 100) / 100 : 0;
        if (tool) tool.claim('terug');
        _mute.set(k, now() + 5000);
        if (list.length > 5 && i % 5 === 0) {
          const left = i > 9 ? Math.ceil((now() - start) / i * (list.length - i) / 1000) : 0;
          note(i + ' van ' + list.length + (left ? ', nog ' + (left > 90 ? Math.round(left / 60) + ' min' : left + ' s') : ''));
        }
        const e = list[i], sent = now(), higher = to && to.a === undefined && h !== up, answer = async function(rest) { // one by one: the next when this one is done
          await wait(rest);
          while (!done(e) && now() - sent < 1500 && !_halt && window.Room.id === rid) await wait(15);
        };
        if (!to) { if (here) { send(OUT.pick, '{i:' + (k[0] === 'S' ? 2 : 1) + '}{i:' + id + '}'); await answer(110); } continue; }
        if (to.a !== undefined) {
          if (here) send(OUT.moveWall, '{i:' + id + '}{s:"' + to.a + '"}'); else send(OUT.place, '{s:"' + id + ' ' + to.a + '"}');
        } else {
          if (h !== up) { h = up; send(OUT.tool, height(h)); await wait(60); }
          if (here) send(OUT.move, '{i:' + id + '}{i:' + to.x + '}{i:' + to.y + '}{i:' + to.d + '}');
          else send(OUT.place, '{s:"' + id + ' ' + to.x + ' ' + to.y + ' ' + to.d + '"}');
        }
        await answer(!here || to.a !== undefined ? 370 : higher ? 210 : 110); // another height takes twice as long
      }
    }
    try {
      await round(list);
      const left = list.filter(function(e) { return !done(e); }); // the hotel sometimes skips one
      if (left.length && left.length < 30 && !_halt) await round(left);
      return list.filter(done).length;
    } finally {
      if (h !== undefined) send(OUT.tool, _tool || height(null));
      list.forEach(function(e) { _mute.delete(e.item.k); }); // what happens to it from here on is new
      _working = 0;
      if (tool) tool.release('terug');
    }
  }
  async function putBack(entry) {
    const side = entry.undone ? 'to' : 'from', all = entry.items.map(function(i) { return { item: i, to: i[side] }; });
    const list = all.filter(function(e) { return !cannot(e.item, e.to); });
    const say = function(t) { entry.note = t; drawSoon(); };
    if (!list.length) { say(cannot(all[0].item, all[0].to) === 'al weg' ? 'Staat niet meer in de kamer' : 'Kan niet: is ' + cannot(all[0].item, all[0].to)); return; }
    const n = await bring(list, say, entry.nr);
    if (n) entry.undone = !entry.undone;
    say(n === all.length ? '' : n + ' van ' + all.length + ' gelukt');
  }
  // Ctrl + click: this line and everything after it back. On one that is back already: again up to there
  async function upTo(entry, shown) { // shown: the lines in the list, newest first
    const again = !!entry.undone, at = shown.indexOf(entry), side = again ? 'to' : 'from';
    const lines = (again ? shown.slice(at) : shown.slice(0, at + 1)).filter(function(e) { return e.what !== 'wired' && !!e.undone === again; });
    if (again) lines.reverse(); // oldest first
    const goal = new Map(); // furni -> where it ends; nothing in between has to be shown
    lines.forEach(function(e) { e.items.forEach(function(i) { goal.set(i.k, { item: i, to: i[side] }); }); });
    const reached = function(g) { const f = live(g.item.k); return g.to ? !!f && samePos(posOf(f), g.to) : !f; };
    const can = Array.from(goal.values()).filter(function(g) { return reached(g) || !cannot(g.item, g.to); });
    const say = function(t) { entry.note = t; drawSoon(); };
    if (!can.length) { say(goal.size ? 'Kan niet: niet meer van jou of al weg' : 'Hier is niets terug te zetten'); return; }
    await bring(can.slice(), say, entry.nr);
    const fine = can.filter(reached).length;
    lines.forEach(function(e) {
      const mine = e.items.map(function(i) { return goal.get(i.k); }).filter(function(g) { return can.includes(g); });
      if (mine.length && mine.every(reached)) { e.undone = !again; if (e !== entry) e.note = ''; }
    });
    say(fine === goal.size ? '' : fine + ' van ' + goal.size + ' gelukt');
  }
  async function pickUp(entry) {
    const list = entry.items.filter(function(i) { return live(i.k); });
    const from = list.map(function(i) { return posOf(live(i.k)); });
    const say = function(t) { entry.note = t; drawSoon(); };
    const n = await bring(list.map(function(i) { return { item: i, to: null }; }), say, entry.nr);
    say(n === list.length ? '' : n + ' van ' + list.length + ' opgepakt');
    // A line of its own, so this can be put back too
    const gone = list.map(function(i, x) { return { k: i.k, typeId: i.typeId, from: from[x], to: null }; }).filter(function(i) { return !live(i.k); });
    if (gone.length) { add('pak', window._selfName, true, true, gone[0]); _log[0].items = gone; _log[0].last = 0; }
  }

  // ── Window ──
  let _panel = null, _body = null, _tab = 'opties', _who = 'alles', _sure = 0, _timer = 0, _openNr = 0, _bottom = true, _held = false;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(cls, text, click, title) { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', click); return b; }
  function drawSoon(slow) {
    if (_timer) return;
    _timer = setTimeout(function() {
      _timer = 0;
      if (_tab !== 'log') return;
      if (_held) drawSoon(); else draw(); // a new list under a pressed mouse button would lose the click
    }, slow === true ? 400 : 80);
  }
  function draw() {
    if (!_panel || _panel.style.display === 'none') return;
    _panel.querySelectorAll('.__bm_tabs button').forEach(function(b) { b.classList.toggle('aan', b.dataset.tab === _tab); });
    const old = _body.querySelector('.__bm_log'), top = old ? old.scrollTop : 0;
    if (old) _bottom = old.scrollHeight - old.clientHeight - top < 12; // scrolled up to read: stay there
    _body.textContent = '';
    if (_tab === 'opties') drawOptions(); else {
      drawLog();
      const box = _body.querySelector('.__bm_log'), row = _openNr && box.querySelector('.open');
      box.scrollTop = _bottom ? box.scrollHeight : top;
      if (row && !_bottom && row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight + 6;
    }
  }
  function toggle(title, sub, isOn, click) {
    const row = button('__bm_row' + (isOn ? ' aan' : ''), null, click), text = el('span', '__bm_naam', title);
    row.setAttribute('role', 'switch'); row.setAttribute('aria-checked', String(isOn));
    if (sub) text.appendChild(el('small', '', sub));
    row.append(text, el('span', '__bm_knop'));
    return row;
  }
  function drawOptions() {
    const all = OPT.every(on), box = el('div', '__bm_opties');
    box.appendChild(toggle('Alles', '', all, function() { set(OPT, !all); }));
    box.appendChild(toggle('Bouwen staat ' + (_live ? 'aan' : 'uit'), 'Zelfde als de aan/uit-knop linksboven. Na herladen weer uit', _live, function() { start(!_live); }));
    OPTIONS.forEach(function(o) {
      box.appendChild(o[1] ? toggle(T(o[1]), o[0] === 'touchpad' ? o[2] : T(o[2]), on(o[0]), function() { set([o[0]], !on(o[0])); }) : el('div', '__bm_groep', o[0]));
    });
    _body.appendChild(box);
  }
  const WORD = { plaats: 'geplaatst', verplaats: 'verplaatst', draai: 'gedraaid', pak: 'opgepakt', wired: 'opgeslagen' };
  function where(p) { return !p ? '' : p.a !== undefined ? 'muur' : 'x ' + p.x + ', y ' + p.y + ', hoogte ' + Math.round(p.z * 100) / 100; }
  function drawLog() {
    const bar = el('div', '__bm_balk'), seg = el('div', '__bm_seg');
    [['alles', 'Alles'], ['ik', 'Ik'], ['anderen', 'Anderen'], ['wired', 'Wired']].forEach(function(w) {
      seg.appendChild(button(_who === w[0] ? 'aan' : '', w[1], function() { _who = w[0]; const b = _body.querySelector('.__bm_log'); b.scrollTop = b.scrollHeight; draw(); }));
    });
    bar.append(seg, button('__bm_btn', 'Leegmaken', function() { _log = []; draw(); }, 'Alleen de lijst: aan de kamer verandert niets'));
    const box = el('div', '__bm_log');
    const list = _log.filter(function(e) { return _who === 'alles' || (e.who === WIRED ? 'wired' : e.mine ? 'ik' : 'anderen') === _who; });
    if (!list.length) box.appendChild(el('div', '__bm_leeg', on('geschiedenis') ? 'Nog niets veranderd sinds je binnenkwam.' : 'Bijhouden staat uit bij Opties.'));
    list.slice(0, 150).reverse().forEach(function(e) { box.appendChild(line(e, list)); });
    _body.append(bar, box);
  }
  function line(e, list) {
    const first = e.items[0], many = e.items.length, types = new Set(e.items.map(function(i) { return i.k[0] + i.typeId; })), isOpen = _openNr === e.nr;
    const row = el('div', '__bm_regel' + (e.undone ? ' terug' : '') + (isOpen ? ' open' : '')), head = el('div', '__bm_kop');
    // Undoing "geplaatst" is picking it up
    const undo = e.what === 'plaats' ? e.undone ? 'Opnieuw plaatsen' : 'Oppakken' : e.undone ? 'Opnieuw' : 'Terugzetten';
    const run = function(f) { return function(ev) { if (_working) return; if (ev && (ev.ctrlKey || ev.metaKey) && f === putBack) upTo(e, list); else f(e); }; };
    const main = button('__bm_hoofd', null, function(ev) {
      if (ev.ctrlKey || ev.metaKey) { if (!_working) upTo(e, list); return; }
      _openNr = isOpen ? 0 : e.nr;
      _sure = 0;
      draw();
    });
    main.setAttribute('aria-expanded', String(isOpen));
    const img = el('img'), pic = el('span', '__bm_img');
    img.alt = '';
    try { const g = window.RoomEngine; img.src = first.k[0] === 'S' ? g.getFurnitureFloorIconUrl(first.typeId) : g.getFurnitureWallIconUrl(first.typeId); } catch (_) {}
    img.onerror = function() { img.style.visibility = 'hidden'; };
    pic.appendChild(img);
    const who = e.mine ? 'Jij' : (e.sure ? '' : 'Waarschijnlijk ') + e.who;
    main.append(pic, el('b', '', (many > 1 ? many + '× ' : '') + (types.size > 1 ? 'meubels' : nameOf(first.k[0], first.typeId)) + ' ' + WORD[e.what]),
      el('small', '', (e.mine ? '' : (e.sure ? e.who : e.who + '?') + ' ') + e.time));
    main.title = who + ', ' + e.time + T('\nCtrl + klik: ') + (e.undone ? 'alles tot en met deze regel opnieuw' : 'alles vanaf nu tot en met deze regel terugzetten');
    head.appendChild(main);
    if (e.what !== 'wired') {
      const back = button('__bm_terug', null, _working === e.nr ? function() { _halt = true; } : run(putBack), _working === e.nr ? 'Stoppen' : undo);
      if (_working === e.nr) back.textContent = '✕';
      else back.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path' + (e.undone ? ' transform="matrix(-1 0 0 1 16 0)"' : '') + ' d="M6 3 2.5 6.5 6 10M2.5 6.5h7a4 4 0 0 1 0 8H7"/></svg>';
      head.appendChild(back);
    }
    row.appendChild(head);
    if (e.note || e.undone && isOpen) row.appendChild(el('small', '__bm_noot', e.note || (e.what === 'plaats' ? 'Opgepakt' : 'Teruggezet')));
    if (!isOpen) return row;

    const more = el('div', '__bm_meer'), SHOW = 6;
    more.appendChild(el('small', '', who + (who === WIRED && now() - e.last < GROUP_MS ? ' · is nog bezig' : '')));
    e.items.slice(0, SHOW).forEach(function(i) {
      const at = e.what === 'verplaats' ? where(i.from) + ' → ' + where(i.to) : where(i.to || i.from);
      more.appendChild(el('small', '', (types.size > 1 ? nameOf(i.k[0], i.typeId) + ': ' : '') + at));
    });
    if (many > SHOW) more.appendChild(el('small', '', 'en nog ' + (many - SHOW)));
    const acts = el('div', '__bm_acts'), here = e.items.filter(function(i) { return live(i.k); });
    if (e.what === 'wired') { if (here.length) acts.appendChild(button('__bm_btn hoofd', 'Openen', function() { send(OUT.use, '{i:' + first.k.slice(1) + '}{i:0}'); })); }
    else acts.appendChild(button('__bm_btn hoofd', _working === e.nr ? 'Stoppen' : undo, _working === e.nr ? function() { _halt = true; } : run(putBack)));
    const floor = here.find(function(i) { return i.k[0] === 'S'; });
    if (floor && window.__ghk_wired) acts.appendChild(button('__bm_btn', 'Toon', function() { window.__ghk_wired.pointAt(+floor.k.slice(1)); }));
    if (here.length && e.what !== 'pak' && e.what !== 'plaats' && e.who !== WIRED) acts.appendChild(button('__bm_btn weg', _sure === e.nr ? 'Zeker? ' + here.length + '×' : 'Oppakken', run(function() {
      if (here.length > 1 && _sure !== e.nr) { _sure = e.nr; draw(); return; } // several at once: ask first
      _sure = 0;
      pickUp(e);
    })));
    acts.appendChild(button('__bm_btn kruis', '×', function() { _log.splice(_log.indexOf(e), 1); draw(); }, 'Regel uit de lijst halen'));
    more.appendChild(acts);
    row.appendChild(more);
    return row;
  }
  function open(tab) {
    if (!_panel) return;
    const same = _panel.style.display !== 'none' && (!tab || _tab === tab);
    if (tab) _tab = tab;
    _panel.style.display = same ? 'none' : 'block';
    if (!same) { const b = _body.querySelector('.__bm_log'); if (b) b.scrollTop = b.scrollHeight; _bottom = true; }
    if (!same && window.__ghk_bringToFront) window.__ghk_bringToFront(_panel);
    draw();
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__bm_panel{position:fixed;top:16px;right:16px;width:330px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__bm_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__bm_hdr span:first-child{flex:1}' +
      '.__bm_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__bm_close:hover{color:#eceefb}' +
      '.__bm_tabs,.__bm_seg{display:flex;gap:4px;padding:3px;border-radius:9px;background:#0A0B10}.__bm_tabs{margin:10px 12px 0}.__bm_seg{flex:1}' +
      '.__bm_tabs button,.__bm_seg button{flex:1;border:0;border-radius:7px;padding:6px 4px;background:none;color:#82849a;font:inherit;cursor:pointer}.__bm_tabs button:hover,.__bm_seg button:hover{color:#eceefb}.__bm_tabs button.aan,.__bm_seg button.aan{background:#23252f;color:#eceefb}' +
      '.__bm_opties{padding:8px 10px 12px;max-height:min(560px,calc(100vh - 160px));overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}.__bm_groep{padding:10px 6px 4px;color:#82849a;font-size:11px}' +
      '.__bm_row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 6px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}.__bm_row:hover{background:#1c1e2a}' +
      '.__bm_naam{flex:1}.__bm_naam small{display:block;color:#82849a;font-size:11px;margin-top:1px}' +
      '.__bm_knop{position:relative;width:34px;height:18px;flex-shrink:0;border-radius:9px;background:#2a2c38;transition:background .15s}' +
      '.__bm_knop:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .15s}' +
      '.__bm_row.aan .__bm_knop{background:#6C7CFF}.__bm_row.aan .__bm_knop:after{transform:translateX(16px)}' +
      '.__bm_balk{display:flex;align-items:center;gap:8px;padding:10px 12px 6px}' +
      '.__bm_log{height:min(420px,calc(100vh - 210px));overflow-y:auto;position:relative;padding:4px 10px 10px;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}' +
      '.__bm_leeg{padding:30px 10px;text-align:center;color:#82849a}' +
      '.__bm_regel{margin-bottom:2px;border-radius:7px;background:#1c1e2a}.__bm_regel.open{margin:4px 0}.__bm_regel.terug .__bm_img,.__bm_regel.terug b{opacity:.5}' +
      '#__bm_panel.ctrl .__bm_regel:not(.terug):hover,#__bm_panel.ctrl .__bm_regel:not(.terug):hover~.__bm_regel:not(.terug),#__bm_panel.ctrl .__bm_regel.terug:hover,#__bm_panel.ctrl .__bm_regel.terug:has(~.terug:hover){background:#2a2c38;box-shadow:inset 3px 0 #6C7CFF}' + // what Ctrl + click takes along
      '.__bm_kop{display:flex;align-items:center}.__bm_hoofd{display:flex;align-items:center;gap:7px;flex:1;min-width:0;height:26px;padding:0 4px 0 5px;border:0;border-radius:7px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}.__bm_hoofd:hover{background:#23252f}' +
      '.__bm_hoofd b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}.__bm_hoofd small{flex-shrink:0;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#82849a;font-size:11px}' +
      '#__bm_panel.ctrl .__bm_hoofd:hover{background:none}' +
      '.__bm_img{display:flex;align-items:center;justify-content:center;width:20px;height:20px;flex-shrink:0;overflow:hidden}.__bm_img img{max-width:20px;max-height:20px}' +
      '.__bm_terug{display:flex;align-items:center;justify-content:center;width:26px;height:26px;flex-shrink:0;border:0;border-radius:7px;background:none;color:#82849a;cursor:pointer}.__bm_terug:hover{background:#23252f;color:#eceefb}' +
      '.__bm_meer{padding:2px 8px 8px 32px}.__bm_meer small{display:block;margin-top:2px;color:#82849a;font-size:11px;overflow-wrap:anywhere}.__bm_noot{display:block;padding:0 8px 5px 32px;color:#A6B0FF;font-size:11px}' +
      '.__bm_acts{display:flex;gap:4px;margin-top:6px}' +
      '.__bm_btn{padding:4px 8px;border:0;border-radius:6px;background:#23252f;color:#eceefb;font:inherit;font-size:11px;white-space:nowrap;cursor:pointer}.__bm_btn:hover{background:#2a2c38}' +
      '.__bm_btn.hoofd{background:#6C7CFF;color:#fff}.__bm_btn.hoofd:hover{filter:brightness(1.1)}.__bm_btn.weg:hover{background:#a8343c}.__bm_btn.kruis{margin-left:auto;color:#82849a}' +
      '#__bm_panel button:focus-visible{outline:2px solid #6C7CFF}';
    document.head.appendChild(style);
    _panel = el('div');
    _panel.id = '__bm_panel';
    _panel.style.display = 'none';
    const hdr = el('div', '__bm_hdr'), close = el('span', '__bm_close', '×'), tabs = el('div', '__bm_tabs');
    hdr.append(el('span', '', 'Build Mode'), close);
    [['opties', 'Opties'], ['log', 'Geschiedenis']].forEach(function(t) {
      const b = button('', t[1], function() { _tab = t[0]; draw(); });
      b.dataset.tab = t[0];
      tabs.appendChild(b);
    });
    _body = el('div');
    _panel.append(hdr, tabs, _body);
    document.body.appendChild(_panel);
    close.addEventListener('click', function() { _panel.style.display = 'none'; });
    ['keydown', 'keyup', 'pointermove'].forEach(function(t) { window.addEventListener(t, function(e) { const is = (e.ctrlKey || e.metaKey) && _tab === 'log'; if (is !== _panel.classList.contains('ctrl')) _panel.classList.toggle('ctrl', is); }, true); });
    _panel.addEventListener('pointerdown', function() { _held = true; });
    window.addEventListener('pointerup', function() { setTimeout(function() { _held = false; }, 0); }, true);
    window.addEventListener('pointercancel', function() { _held = false; }, true);
    window.__ghk_makeDraggable(_panel, hdr, '__ghk_bm_pos', function(e) { return e.target === close; });
    if (window.Gheloo) window.Gheloo.setActive('buildmode', OPT.some(on));
    setInterval(function() { const was = _room; ready(); if (was !== _room) draw(); }, 1000);
  }
  // In a room where you have no rights (Playtest takes them away too) everything of Build Mode is off
  let _may = true;
  setInterval(function() {
    const s = session(), was = _may;
    _may = !s || s.controllerLevel >= 1;
    if (was && !_may && window.__ghk_plaatsen && window.__ghk_plaatsen.busy()) window.__ghk_plaatsen.stop(true);
  }, 200);
  window.__ghk_build = { working: function() { return !!_working; }, on: function(k) { return _may && (_live || !BUILDING.has(k)) && on(k); }, live: function() { return _may && _live; }, start: start, logOpen: function() { return !!_panel && _panel.style.display !== 'none' && _tab === 'log'; }, any: function() { return OPT.some(function(k) { return BUILDING.has(k) && on(k); }); }, set: set, open: open, draw: draw };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

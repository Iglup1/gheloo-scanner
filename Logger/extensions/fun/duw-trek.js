/* Duw & Trek: pushes / pulls everybody around you with the hotel commands ":duw name" and ":trek name".
   Measured live 2026-12-26 (Claude1-3, tools/wired-lab/leer/RESULTATEN.md "Duw en trek"):
   - :duw  works on the 8 tiles next to you; the target moves 1 tile in the direction YOU look, so we send LookTo first.
   - :trek works only at exactly 2 tiles in a straight line (not diagonal); the target comes 1 tile closer.
   - Mute: 3 messages, then a pause >= 800 ms, repeat = never muted; pause 780 or less = FloodControl (10 s) on the 4th. Failed commands count too.
     An even rhythm needs 750 ms, so 3-and-pause is faster.
   - Commands less than ~475 ms after the previous one are silently ignored (450: 61 of 66 answered, 475 and 500: 66 of 66).
   - Result: 500/500/800 ms. We use 850 for the pause as margin for lag.
   - Steering: only MY look direction counts, not where I stand, so from any tile next to somebody I can push in all 8 directions.
     LookTo 45 degrees away from the current direction turns only the head -> look the opposite way first. LookTo while walking is ignored.
   - Pirate cannon (pirate_cannon, 2x1): UseFurniture kicks whoever stands on the ONE tile in front of the barrel (gone after ~1.5 s), not people with
     rights. You can fire from any tile with dx*dx + dy*dy <= 4 counted from the anchor tile of the cannon; ~1.5 s between shots.
     It may be moved (by hand, wired, or picked up and placed again): we go along to a tile to fire from, and never stay in front of the barrel (owner, 2026-12-27). */
(function () {
  const CORE = {
    SHORT: 500, MIN: 800, DEFAULT: 850, /* ms between quick messages; pause after 3 of them (minimum / default) */
    /* chat state c: {last, streak}. When may the next message go, and what is the state after one at time t? */
    next(c, pause) { return c.last + (c.streak >= 3 ? pause : CORE.SHORT); },
    sent(c, t, pause) { return { last: t, streak: t - c.last >= pause ? 1 : c.streak + 1 }; },
    DIRS: [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]],
    /* distance (in pushes) from every tile to the nearest goal. g: {w, h, step(x1,y1,x2,y2) -> cost or Infinity}; Dijkstra from the goals backwards */
    field(g, goals) {
      const D = new Float64Array(g.w * g.h).fill(Infinity), B = [[]]; const put = (c, i) => { const k = Math.round(c * 2); (B[k] = B[k] || []).push(i); };
      for (const q of goals) { const i = q.y * g.w + q.x; D[i] = 0; put(0, i); }
      for (let k = 0; k < B.length; k++) for (const i of B[k] || []) { if (Math.round(D[i] * 2) !== k) continue; const x = i % g.w, y = (i - x) / g.w;
        for (const [dx, dy] of CORE.DIRS) { const a = x - dx, b = y - dy; if (a < 0 || b < 0 || a >= g.w || b >= g.h) continue;
          const c = D[i] + g.step(a, b, x, y); if (c < D[b * g.w + a]) { D[b * g.w + a] = c; put(c, b * g.w + a); } } }
      return D;
    },
    /* pirate cannon: tile in front of the barrel, its own 2 tiles, and from where it can be fired */
    FRONT: { 0: [-1, 0], 2: [0, -1], 4: [2, 0], 6: [0, 2] },
    front(c) { const f = CORE.FRONT[c.facing] || CORE.FRONT[0]; return { x: c.x + f[0], y: c.y + f[1] }; },
    body: c => [{ x: c.x, y: c.y }, c.facing === 2 || c.facing === 6 ? { x: c.x, y: c.y + 1 } : { x: c.x + 1, y: c.y }],
    canFire: (c, q) => (q.x - c.x) ** 2 + (q.y - c.y) ** 2 <= 4,
    /* moving furni. h = [{x,y,t}] (one entry per move); where is it at time `when`? Repeating route -> follow the route, else straight on (max 3 tiles) */
    predict(h, now, when) {
      const L = h.length, e = h[L - 1]; if (L < 2) return { x: e.x, y: e.y };
      const gaps = []; for (let i = Math.max(1, L - 8); i < L; i++) gaps.push(h[i].t - h[i - 1].t); const ms = Math.max(50, [...gaps].sort((a, b) => a - b)[gaps.length >> 1]);
      if (now - e.t > ms * 2.5) return { x: e.x, y: e.y }; /* stands still */
      const n = Math.floor((when - e.t) / ms); if (n < 1) return { x: e.x, y: e.y };
      for (let p = 2; p * 2 <= L; p++) { let ok = true; for (let i = 0; i < p && ok; i++) { const a = h[L - 1 - i], b = h[L - 1 - i - p]; ok = a.x === b.x && a.y === b.y; } if (ok) { const q = h[L - p + (n - 1) % p]; return { x: q.x, y: q.y }; } }
      const a = h[L - 2], dx = e.x - a.x, dy = e.y - a.y, m = Math.min(n, L > 2 && a.x - h[L - 3].x === dx && a.y - h[L - 3].y === dy ? 3 : 1);
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 2) return { x: e.x, y: e.y }; let x = e.x + dx * m, y = e.y + dy * m;
      if (L >= 6) { const X = h.map(q => q.x), Y = h.map(q => q.y); x = Math.max(Math.min(...X), Math.min(Math.max(...X), x)); y = Math.max(Math.min(...Y), Math.min(Math.max(...Y), y)); } /* never outside the area it was seen in */
      return { x, y };
    },
    /* where can somebody at u catch the moving furni first? A push lands at `soon`, the next ones every 620 ms. stay = may stand and wait */
    meet(h, now, soon, u, stay) {
      for (let k = 0; k <= 32; k++) { const when = soon + k * 250, q = CORE.predict(h, now, when), m = CORE.near(u, q); if (m === 0 ? stay : soon + 620 * (m - 1) <= when) return q; }
      return CORE.predict(h, now, soon);
    },
    near: (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)),
    /* one decision. s: {g, D, me, t, taken(x,y), meFree(x,y)} -> {to (next tile of the target), dir, act: 'duw'|'trek'|null, walk: tile for me or null} | null = no way */
    steer(s) {
      const { g, D, me, t } = s, d = (x, y) => x < 0 || y < 0 || x >= g.w || y >= g.h ? Infinity : D[y * g.w + x];
      let best = null; for (let k = 0; k < 8; k++) { const x = t.x + CORE.DIRS[k][0], y = t.y + CORE.DIRS[k][1]; if (s.taken(x, y)) continue;
        const c = d(x, y) + (d(x, y) < Infinity ? g.step(t.x, t.y, x, y) : 0) + (me.x === x && me.y === y ? 0.75 : 0) + (s.aim ? 0.01 * Math.hypot(x - s.aim.x, y - s.aim.y) : 0); /* I am in the way: only if there is nothing as good */
        if (c < Infinity && (!best || c < best.c)) best = { c, x, y, dir: k }; }
      if (!best) return null;
      const to = { x: best.x, y: best.y }, v = CORE.DIRS[best.dir], out = { to, dir: best.dir, act: null, walk: null }, inWay = me.x === to.x && me.y === to.y, dist = CORE.near(me, t);
      if (dist === 1 && !inWay) out.act = 'duw'; else if (CORE.can(t.x - me.x, t.y - me.y) === 'trek' && (me.x + t.x) / 2 === to.x && (me.y + t.y) / 2 === to.y) out.act = 'trek';
      return out.act ? out : Object.assign(out, { walk: CORE.stand(s, t, v, to) });
    },
    /* best tile for me next to `t`, when it goes on in direction v; `no` = tile to keep free */
    stand(s, t, v, no) {
      let b = null; for (const [dx, dy] of CORE.DIRS) { const x = t.x + dx, y = t.y + dy; if ((no && no.x === x && no.y === y) || s.taken(x, y) || !s.meFree(x, y)) continue;
        const c = CORE.near(s.me, { x, y }) * 10 + (CORE.near({ x, y }, { x: t.x + v[0], y: t.y + v[1] }) > 1 ? 1 : 0) + (x - s.me.x === v[0] && y - s.me.y === v[1] ? 0 : 2) + (x === t.x + v[0] && y === t.y + v[1] ? 6 : 0) + (s.route && s.route(x, y) ? 8 : 0) + (s.like && !s.like(x, y) ? 3 : 0);
        if (!b || c < b.c) b = { c, x, y }; }
      return b && { x: b.x, y: b.y };
    },
    /* which command works on somebody at offset dx,dy? */
    can(dx, dy) { const a = Math.abs(dx), b = Math.abs(dy); if (Math.max(a, b) === 1) return 'duw'; if ((a === 2 && b === 0) || (a === 0 && b === 2)) return 'trek'; return null; },
    /* s: {me:{x,y}, users:[{name,x,y}], mode:'duw'|'trek'|'beide', only, skip:[], last:{name:time}} -> {cmd,name,x,y} | null; longest not targeted goes first */
    pick(s) {
      let best = null; const only = (s.only || '').trim().toLowerCase(), skip = (s.skip || []).map(n => n.trim().toLowerCase());
      for (const u of s.users) { const n = u.name.toLowerCase(); if (only ? n !== only : skip.includes(n)) continue;
        const cmd = CORE.can(u.x - s.me.x, u.y - s.me.y); if (!cmd || (s.mode !== 'beide' && s.mode !== cmd)) continue;
        const at = s.last[u.name] || 0; if (s.busy && s.busy(u.name)) continue; if (!best || at < best.at) best = { cmd, name: u.name, x: u.x, y: u.y, at }; }
      return best;
    }
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = CORE; return; }
  if (window.__DUW_TREK) return;

  const KEY = '__ghk_duwtrek', CHAT = 1314, LOOK = 3301, WALK = 3320, CLICK = 355, USE = 99, CANNON = 'pirate_cannon', CHAT_OUT = ['Chat', 'Shout', 'Whisper'];
  let cfg = { mode: 'beide', only: '', skip: '', pause: CORE.DEFAULT, all: false };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { } };
  let on = false, timer = null, msg = '', room = null, last = {}, chat = { last: 0, streak: 0 }, mine = null, moved = {}, muteUntil = 0, count = { duw: 0, trek: 0, mute: 0, kick: 0 };
  const now = () => Date.now(), people = () => Object.values((window.Room && Room.users) || {}).filter(u => u.type === 1);
  /* somebody who is walking already counts as standing on the next tile (server, measured) */
  const at = u => ({ name: u.name, x: u.nextX != null ? u.nextX : u.x, y: u.nextY != null ? u.nextY : u.y });
  /* where to run when somebody walks away: a few tiles ahead of them, the further away I am the further ahead */
  const ahead = (me, u, raw) => { if (!raw || raw.nextX == null) return u; const n = Math.min(4, CORE.near(me, u) - 1), dx = raw.nextX - raw.x, dy = raw.nextY - raw.y; let q = u;
    for (let i = 1; i <= n; i++) { const x = u.x + dx * i, y = u.y + dy * i; if (hm && (x < 0 || y < 0 || x >= hm.w || y >= hm.h || height(x, y) === null)) break; q = { name: u.name, x, y }; } return q; };
  const gap = () => Math.max(CORE.MIN, +cfg.pause || CORE.DEFAULT);

  /* ---- to a chosen furni ---- */
  let guns = [], solid = new Set(), shot = null, shots = {}, hist = {}, tick = 0, hold = null, goal = null, picking = false, hm = null, bad = {}, cur = null, walkTo = null, walkAt = 0, walkSent = 0, tried = null, myBad = {}, skipP = {};
  function readHm(p) { try { const r = window.makeReader(p.raw), w = r.int(), n = r.int(), a = []; for (let i = 0; i < n; i++) a.push(r.short() & 0xFFFF); hm = { w, h: Math.ceil(n / w), a, room: Room.id }; } catch (e) { } }
  const height = (x, y) => { const v = hm.a[y * hm.w + x]; return v === undefined || v & 0x8000 ? null : (v & 0x3FFF) / 256; };
  function goals() {
    guns = []; solid = new Set(); if (!goal) return []; if (goal.id == null) return [{ x: goal.x, y: goal.y }];
    const items = Object.values(Room.floorItems || {}); let one = items.find(i => i.id === goal.id);
    if (!one && goal.cannon && (one = items.find(i => i.typeId === goal.typeId))) goal.id = one.id; /* picked up and placed again: it has a new number */
    return (cfg.all ? items.filter(i => i.typeId === goal.typeId) : one ? [one] : []).flatMap(i => {
      if (goal.cannon) { guns.push(i); CORE.body(i).forEach(q => solid.add(key(q.x, q.y))); const q = CORE.front(i), h = hist[i.id] = hist[i.id] || [], e = h[h.length - 1];
        if (!e || e.x !== q.x || e.y !== q.y || e.ax !== i.x || e.ay !== i.y) { if (e) fresh(); if (e && now() - e.t > 4000) h.length = 0; h.push({ x: q.x, y: q.y, ax: i.x, ay: i.y, t: now() }); if (h.length > 80) h.splice(0, 20); }
        return [{ x: q.x, y: q.y, gun: i, h: h.length > 2 && now() - h[h.length - 1].t < 4000 ? h : undefined }]; } /* only a cannon that keeps moving has a route */
      const h = hist[i.id] = hist[i.id] || [], e = h[h.length - 1]; if (!e || e.x !== i.x || e.y !== i.y) { h.push({ x: i.x, y: i.y, t: now() }); if (h.length > 80) h.splice(0, 20); }
      const d = window.FurniData && FurniData.floor[i.typeId] || {}, turn = i.facing === 2 || i.facing === 6, w = (turn ? d.ydim : d.xdim) || 1, l = (turn ? d.xdim : d.ydim) || 1, out = [];
      if (w * l === 1) return [{ x: i.x, y: i.y, h }];
      for (let a = 0; a < w; a++) for (let b = 0; b < l; b++) out.push({ x: i.x + a, y: i.y + b, h: h.map(q => ({ x: q.x + a, y: q.y + b, t: q.t })) }); return out; });
  }
  const key = (x, y) => x + ',' + y;
  /* the cannon stands somewhere else: what we knew about closed tiles, shots and where to walk is about the old place */
  function fresh() { bad = {}; myBad = {}; shots = {}; skipP = {}; tried = walkTo = step = hold = null; if (shot) shot.name = null; }
  function grid() {
    const t = now(), rows = (Room.floorPlan || '').split(/[\r\n]+/), base = (x, y) => { const c = (rows[y] || '')[x]; return c === undefined || /x/i.test(c) ? null : parseInt(c, 36); };
    return { w: hm.w, h: hm.h, step(a, b, x, y) { if (solid.has(key(x, y)) || bad[key(x, y)] > t || bad[a + ',' + b + '>' + key(x, y)] > t) return Infinity; const z = height(x, y), z0 = height(a, b); if (z === null || z0 === null || z - z0 > 1.5) return Infinity;
      if (a !== x && b !== y && (height(a, y) === null || height(x, b) === null)) return Infinity;
      const f = base(x, y); return 1 + (f !== null && z - f > 0.05 ? 2 : 0); /* prefer the bare floor: raised furni may be solid */ } };
  }
  function face(me, dir) { const [dx, dy] = CORE.DIRS[dir]; window.sendPacket('OUT', LOOK, '{i:' + (me.x - 3 * dx) + '}{i:' + (me.y - 3 * dy) + '}'); window.sendPacket('OUT', LOOK, '{i:' + (me.x + 3 * dx) + '}{i:' + (me.y + 3 * dy) + '}'); }
  let ban = null, step = null; /* ban(x,y): tiles I may never step on (goal + route of the moving furni) */
  function walk(q) {
    if (!q) return; const t = now(), raw = people().find(u => u.name === window._selfName), m = at(raw);
    let detour = false; if (ban) for (let x = Math.min(m.x, q.x) - 1; x <= Math.max(m.x, q.x) + 1 && !detour; x++) for (let y = Math.min(m.y, q.y) - 1; y <= Math.max(m.y, q.y) + 1; y++) if (ban(x, y)) { detour = true; break; }
    if (detour) { /* the server picks its own route over the goal, so walk tile by tile */
      if (m.x === q.x && m.y === q.y) return;
      const g = grid(), occ = new Set(people().filter(u => u !== raw).map(u => { const z = at(u); return key(z.x, z.y); })), G = { w: g.w, h: g.h, step: (a, b, x, y) => ban(x, y) || occ.has(key(x, y)) || myBad[key(x, y)] > t ? Infinity : g.step(a, b, x, y) };
      const D = CORE.field(G, [q]); let b = null; for (const [dx, dy] of CORE.DIRS) { const x = m.x + dx, y = m.y + dy; if (x < 0 || y < 0 || x >= G.w || y >= G.h) continue; const c = D[y * G.w + x] + G.step(m.x, m.y, x, y); if (c < Infinity && (!b || c < b.c)) b = { c, x, y }; }
      if (!b) { myBad[key(q.x, q.y)] = t + 5000; return; }
      const k = key(m.x, m.y) + '>' + key(b.x, b.y); if (!step || step.k !== k) step = { k, at: t, sent: 0 };
      if (t - step.at > 1500) { myBad[key(b.x, b.y)] = t + 10000; step = null; return; }
      if (t - step.sent < 600) return; step.sent = t; walkTo = null; window.sendPacket('OUT', WALK, '{i:' + b.x + '}{i:' + b.y + '}'); return;
    }
    const same = walkTo && walkTo.x === q.x && walkTo.y === q.y; if (same && t - walkSent < 700) return; if (!same) walkAt = t; walkTo = { x: q.x, y: q.y }; walkSent = t; /* walkAt = since when we want to go there */ window.sendPacket('OUT', WALK, '{i:' + q.x + '}{i:' + q.y + '}');
  }
  function say(cmd, name) { mine = ':' + cmd + ' ' + name; last[name] = now(); chat = CORE.sent(chat, now(), gap()); count[cmd]++; window.sendPacket('OUT', CHAT, '{s:' + JSON.stringify(mine) + '}{i:0}'); }
  function needHm() { if (!hm || hm.room !== Room.id) { hm = null; const p = window.PacketStore.latestByName && window.PacketStore.latestByName.HeightMap; if (p) readHm(p); } return !!hm; }
  const open = (x, y, others, t) => x >= 0 && y >= 0 && x < hm.w && y < hm.h && !ban(x, y) && height(x, y) !== null && !(myBad[key(x, y)] > t) && !others.some(u => u.x === x && u.y === y);
  /* nearest tile from where one of these cannons can be fired; quick = only a tile next to me */
  function fireSpot(G, me, others, t, quick) {
    let b = null; for (const q of G) for (let x = q.gun.x - 2; x <= q.gun.x + 2; x++) for (let y = q.gun.y - 2; y <= q.gun.y + 2; y++) { if (!CORE.canFire(q.gun, { x, y }) || !open(x, y, others, t)) continue;
      const c = CORE.near(me, { x, y }) + Math.hypot(x - me.x, y - me.y) / 100; if (quick && c >= 2) continue; if (!b || c < b.c) b = { c, x, y }; }
    return b && { x: b.x, y: b.y };
  }
  const away = (me, others, t) => CORE.DIRS.map(d => ({ x: me.x + d[0], y: me.y + d[1] })).find(q => open(q.x, q.y, others, t)) || null;
  /* sent there but still standing here: that tile is closed */
  function stuck(me, raw, t) { if (walkTo && t - walkAt > 1500 && raw.nextX == null && key(walkTo.x, walkTo.y) !== key(me.x, me.y)) { myBad[key(walkTo.x, walkTo.y)] = t + 10000; walkTo = null; } }
  function steerLoop() { /* returns ms until the next look */
    if (!needHm()) { { msg = 'ga de kamer uit en weer in (hoogtekaart mist)'; return 500; } }
    const G = goals(); if (!G.length) { msg = 'doelmeubel staat er niet meer'; return 300; }
    const all = people(), raw = all.find(u => u.name === window._selfName); if (!raw) return 200;
    const me = at(raw), only = cfg.only.trim().toLowerCase(), skip = cfg.skip.split(',').map(n => n.trim().toLowerCase()), t = now();
    const others = all.filter(u => u !== raw).map(at), soon = tick + 500 * Math.ceil((t + 30 - tick) / 500) + 500; /* a push sent now has them on the new tile at this moment */
    /* on it now, and still on it by the time a push could land: a moving furni that is about to leave does not count */
    const onGoal = u => G.some(q => q.x === u.x && q.y === u.y) && G.some(q => { const z = q.h && q.h.length > 1 ? CORE.predict(q.h, t, soon) : q; return z.x === u.x && z.y === u.y; });
    if (goal.cannon) {
      /* out of the line of fire first, also when there is nobody to push */
      const line = new Set(G.flatMap(q => q.h ? [q, CORE.predict(q.h, t, soon), CORE.predict(q.h, t, soon + 500)] : [q]).map(q => key(q.x, q.y)));
      ban = (x, y) => line.has(key(x, y)) || solid.has(key(x, y));
      if (ban(me.x, me.y)) { const q = fireSpot(G, me, others, t, true) || away(me, others, t); msg = 'gaat uit de schietbaan'; if (q) { walk(q); return 40; } }
      if (shot && shot.name && !others.some(u => u.name === shot.name)) { if (t - shot.at < 3500) count.kick++; shot = null; }
      const wanted = u => (only ? u.name.toLowerCase() === only : !skip.includes(u.name.toLowerCase())) && !(skipP[u.name] > t);
      for (const q of G) { const v = others.find(u => u.x === q.x && u.y === q.y && wanted(u)); if (!v) continue;
        if (shot && t - shot.at < 1600) { msg = 'vuurt op ' + v.name; return 40; }
        if ((shots[v.name] || 0) >= 3) { shots[v.name] = 0; skipP[v.name] = t + 60000; msg = v.name + ' wordt niet gekickt (rechten in deze kamer?)'; return 500; }
        if (CORE.canFire(q.gun, me)) { window.sendPacket('OUT', USE, '{i:' + q.gun.id + '}{i:0}'); shot = { name: v.name, at: t }; shots[v.name] = (shots[v.name] || 0) + 1; msg = 'vuurt op ' + v.name; return 40; }
        msg = 'loopt naar het kanon'; stuck(me, raw, t); walk(fireSpot([q], me, others, t)); return 30; } }
    const todo = others.filter(u => (only ? u.name.toLowerCase() === only : !skip.includes(u.name.toLowerCase())) && !onGoal(u) && !(skipP[u.name] > t));
    if (!todo.length && goal.cannon && !G.some(q => CORE.canFire(q.gun, me))) { const q = fireSpot(G, me, others, t); if (q) { cur = null; msg = 'loopt naar het kanon'; stuck(me, raw, t); walk(q); return 40; } }
    if (!todo.length) { cur = null; msg = only && !others.some(u => u.name.toLowerCase() === only) ? 'die persoon is niet in de kamer' : 'klaar: iedereen die kan staat op het doel'; return 200; }
    if (!todo.some(u => u.name === cur)) { cur = todo.sort((a, b) => CORE.near(me, a) - CORE.near(me, b))[0].name; tried = null; }
    const u = todo.find(q => q.name === cur), wasMoved = moved[cur] > last[cur];
    /* did the last push work? "*duwt*" without a move = that tile is closed */
    if (tried && tried.name === cur) {
      if (u.x !== tried.x || u.y !== tried.y || wasMoved) tried = null;
      else if (t - tried.at < 700) return 40;
      else { bad[tried.x + ',' + tried.y + '>' + key(tried.to.x, tried.to.y)] = t + 20000; const k = key(tried.to.x, tried.to.y); bad['n' + k] = (bad['n' + k] || 0) + 1; if (bad['n' + k] >= 2) { bad[k] = t + 30000; bad['n' + k] = 0; } tried = null; }
    }
    const occ = new Set(others.filter(q => q !== u).map(q => key(q.x, q.y)));
    let free = G.filter(q => !occ.has(key(q.x, q.y))); const moving = free.some(q => q.h && q.h.length > 1 && t - q.h[q.h.length - 1].t < 4000);
    if (moving) { const stay = !(hold && hold.k === key(u.x, u.y) && t - hold.at > 2500); /* waited long enough here: maybe we block the furni */
      free = free.map(q => q.h ? Object.assign({ src: q }, CORE.meet(q.h, t, soon, u, stay)) : q).filter(q => q.x >= 0 && q.y >= 0 && q.x < hm.w && q.y < hm.h);
      if (stay && free.some(q => q.x === u.x && q.y === u.y)) { if (!hold || hold.k !== key(u.x, u.y)) hold = { k: key(u.x, u.y), at: t }; msg = 'wacht tot het meubel onder ' + cur + ' komt'; return 25; } }
    const route = new Set(); if (moving) for (const q of G) for (const e of (q.h || []).slice(-24)) route.add(key(e.x, e.y));
    const goalSet = new Set(G.concat(free).map(q => key(q.x, q.y))); ban = (x, y) => route.has(key(x, y)) || goalSet.has(key(x, y)) || solid.has(key(x, y));
    const g = grid(), s = { g, like: goal.cannon ? (x, y) => guns.some(c => CORE.canFire(c, { x, y })) : null, aim: free.length ? free.reduce((a, b) => CORE.near(u, a) <= CORE.near(u, b) ? a : b) : null, route: (x, y) => route.has(key(x, y)), D: CORE.field(g, free), me, t: u, taken: (x, y) => occ.has(key(x, y)) || solid.has(key(x, y)), meFree: (x, y) => !ban(x, y) && x >= 0 && y >= 0 && x < g.w && y < g.h && height(x, y) !== null && !(myBad[key(x, y)] > t) };
    const o = free.length ? CORE.steer(s) : null;
    if (!o) { skipP[cur] = t + 8000; msg = cur + (free.length ? ': geen weg naar het doel' : ': doel is bezet'); cur = null; return 200; }
    if (ban(me.x, me.y)) { const q = CORE.stand(s, u, CORE.DIRS[o.dir], o.to); msg = 'gaat zelf van het doel af'; walk(q); return 40; }
    if (!o.act && !o.walk) { msg = 'kan niet bij ' + cur + ' zonder zelf op het doel te staan'; return 200; }
    if (!o.act) { if (walkTo && t - walkAt > 1500 && raw.nextX == null && key(walkTo.x, walkTo.y) !== key(me.x, me.y)) { myBad[key(walkTo.x, walkTo.y)] = t + 10000; walkTo = null; } msg = 'loopt naar ' + cur; const a = ahead(me, u, all.find(q => q.name === cur));
      walk(a === u ? o.walk : CORE.stand(s, a, CORE.DIRS[o.dir], null) || o.walk); return 40; }
    if (moving) { const q = free.find(q => q.src && q.x === o.to.x && q.y === o.to.y); if (q) { const z = CORE.predict(q.src.h, t, soon); if (z.x !== q.x || z.y !== q.y) { msg = 'wacht op het goede moment'; return 20; } } }
    if (o.act === 'duw' && raw.nextX != null && raw.bodyDir !== o.dir) return 30; /* cannot turn while walking */
    const wait = Math.max(CORE.next(chat, gap()), muteUntil) - t; if (wait > 0) return Math.min(wait, moving ? 25 : 60);
    if (o.act === 'duw' && raw.nextX == null) face(me, o.dir);
    tried = { name: cur, x: u.x, y: u.y, to: o.to, at: t }; say(o.act, cur); msg = ':' + o.act + ' ' + cur + ', nog ' + Math.round(CORE.near(u, free.reduce((a, b) => CORE.near(u, a) <= CORE.near(u, b) ? a : b))) + ' tegels';
    /* walk along at once, so I am next to the new tile in the same server tick */
    if (o.act === 'duw' && !free.some(q => q.x === o.to.x && q.y === o.to.y) && CORE.near(me, o.to) > 1) { const b4 = s.taken; s.taken = (x, y) => b4(x, y) || (x === u.x && y === u.y); walkTo = null; walk(CORE.stand(s, o.to, CORE.DIRS[o.dir], null)); }
    return 40;
  }
  function choose(id, x, y) {
    const items = Object.values(Room.floorItems || {}); let it = id != null ? items.find(i => i.id === id) : null;
    if (!it && x != null) it = items.filter(i => i.x === x && i.y === y).sort((a, b) => b.z - a.z)[0];
    if (!it && x == null) return false;
    goal = it ? { cannon: it.classname === CANNON, id: it.id, typeId: it.typeId, name: it.furniName || it.classname || 'meubel', room: Room.id } : { id: null, x, y, name: 'tegel ' + x + ',' + y, room: Room.id };
    bad = {}; skipP = {}; hist = {}; cur = null; return true;
  }

  function loop() {
    timer = null; if (!on) return;
    if (!window.Room || Room.id !== room) { stop(); msg = 'andere kamer: zet hem daar opnieuw aan'; return; }
    if (cfg.mode === 'doel') { let ms = 200; try { if (goal && goal.room === Room.id) ms = steerLoop(); else msg = 'kies eerst een meubel'; } catch (e) { msg = 'fout: ' + e.message; } timer = setTimeout(loop, Math.max(15, ms)); return; }
    const wait = Math.max(CORE.next(chat, gap()), muteUntil) - now();
    if (wait > 0) { timer = setTimeout(loop, wait); return; }
    needHm(); const all = people(), me = all.find(u => u.name === window._selfName);
    const t = me && CORE.pick({ me: at(me), users: all.filter(u => u !== me).map(at), mode: cfg.mode, only: cfg.only, skip: cfg.skip.split(','), last,
      /* after a command it takes up to 500 ms (server tick) before we see the move: do not aim at the old tile again */
      busy: n => last[n] && !(moved[n] > last[n]) && now() - last[n] < 600 });
    if (t) {
      const m = at(me); if (t.cmd === 'duw') face(m, CORE.DIRS.findIndex(d => d[0] === t.x - m.x && d[1] === t.y - m.y)); /* push goes where we look: away from us */
      say(t.cmd, t.name); msg = ':' + t.cmd + ' ' + t.name;
    } else { const only = cfg.only.trim().toLowerCase(), raw = only && all.find(u => u.name.toLowerCase() === only); /* one name filled in: go after them */
      if (me && raw && raw !== me) { const m = at(me), u = at(raw), a = ahead(m, u, raw), k = cfg.mode === 'trek' ? 2 : 1, occ = new Set(all.filter(q => q !== me).map(q => { const z = at(q); return key(z.x, z.y); }));
        const q = CORE.DIRS.filter(d => k === 1 || !d[0] || !d[1]).map(d => ({ x: a.x + d[0] * k, y: a.y + d[1] * k })).filter(z => z.x >= 0 && z.y >= 0 && !occ.has(key(z.x, z.y)) && (!hm || (z.x < hm.w && z.y < hm.h && height(z.x, z.y) !== null))).sort((b, c) => CORE.near(m, b) - CORE.near(m, c))[0];
        if (q && (CORE.near(m, u) > 1 || k === 2)) walk(q); msg = 'loopt naar ' + u.name; }
      else msg = only ? 'die persoon is niet in de kamer' : 'niemand binnen bereik'; }
    timer = setTimeout(loop, t ? CORE.SHORT : 40);
  }
  if (window.PacketStore) window.PacketStore.subscribe(p => {
    if (p.name === 'HeightMap' && p.direction === 'IN') { setTimeout(() => readHm(p), 0); return; }
    if (p.name === 'HeightMapUpdate' && p.direction === 'IN' && hm && p.raw) { try { const v = new DataView(p.raw), o = v.byteLength - 1 - 4 * Math.floor((v.byteLength - 1) / 4), n = v.getUint8(o); for (let k = 0, q = o + 1; k < n && q + 4 <= v.byteLength; k++, q += 4) hm.a[v.getUint8(q + 1) * hm.w + v.getUint8(q)] = v.getUint16(q + 2); } catch (e) { } return; }
    if (picking && p.direction === 'OUT' && p.raw && (p.header === CLICK || p.header === WALK)) { try { const r = window.makeReader(p.raw), a = r.int(); /* a furni click beats the walk click that comes with it */
      if (p.header === CLICK) { if (choose(a)) picking = false; } else { const b = r.int(); setTimeout(() => { if (picking && choose(null, a, b)) picking = false; }, 200); } } catch (e) { } }
    if (p.direction === 'OUT') { if (CHAT_OUT.includes(p.name) && p.raw) { let s = null; try { s = window.makeReader(p.raw).str(); } catch (e) { } if (s !== null && s === mine) mine = null; else chat = CORE.sent(chat, now(), gap()); } return; } /* what you type yourself counts for the limit too */
    if (!on || !p.raw) return;
    try {
      if (p.name === 'UserUpdate' && p.parsed) { tick = now(); for (const e of p.parsed.all) { const u = Room.users[e.index]; if (u && /\/mv /.test(e.action || '')) moved[u.name] = now(); } return; }
      if (p.name === 'FloodControl' || p.name === 'RemainingMutePeriod') { const s = window.makeReader(p.raw).int(); if (s > 0) { muteUntil = now() + s * 1000 + 500; count.mute++; chat = { last: muteUntil, streak: 3 }; cfg.pause = gap() + 50; save(); } }
      else if (p.name === 'Whisper') { const r = window.makeReader(p.raw); r.int(); if (/via wired uitgeschakeld/i.test(r.str())) { stop(); msg = 'duwen/trekken staat uit in deze kamer'; } }
    } catch (e) { }
  });
  function start() { stop(); ban = step = null; if (!window.Room || !Room.id) { msg = 'ga eerst een kamer in'; return; } room = Room.id; last = {}; moved = {}; bad = {}; myBad = {}; skipP = {}; cur = tried = walkTo = null; count = { duw: 0, trek: 0, mute: 0, kick: 0 }; shot = null; shots = {}; on = true; loop(); }
  function stop() { on = false; msg = ''; clearTimeout(timer); timer = null; }

  function panel() {
    const el = document.createElement('div'); el.id = '__dt';
    el.style.cssText = 'position:fixed;top:16px;right:250px;width:270px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:#eceefb;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden';
    const inp = 'width:100%;box-sizing:border-box;background:#1c1e2a;border:1px solid #23252f;border-radius:8px;color:#eceefb;padding:7px 8px;margin:3px 0 8px;font:12px system-ui;user-select:text', lab = 'color:#82849a;font-size:11px';
    el.innerHTML = '<div id="__dt_h" style="display:flex;padding:11px 13px;background:#0A0B10;cursor:move;font-weight:700"><span style="flex:1">Duw &amp; Trek</span><span id="__dt_x" style="cursor:pointer;color:#82849a">\u2715</span></div><div style="padding:12px 13px">' +
      '<div id="__dt_m" style="display:flex;gap:5px;margin-bottom:9px">' + [['duw', 'Duw'], ['trek', 'Trek'], ['beide', 'Beide'], ['doel', 'Naar meubel']].map(m => '<button data-m="' + m[0] + '" style="flex:' + (m[0] === 'doel' ? 2 : 1) + ';border:0;border-radius:8px;padding:8px 0;font:600 12px system-ui;cursor:pointer">' + m[1] + '</button>').join('') + '</div>' +
      '<div id="__dt_g" style="background:#1c1e2a;border-radius:8px;padding:8px;margin-bottom:9px"><button id="__dt_c" style="width:100%;border:0;border-radius:8px;padding:8px;font:600 12px system-ui;cursor:pointer;background:#6C7CFF;color:#fff"></button><label style="display:flex;gap:6px;margin-top:7px;color:#82849a;font-size:11px;cursor:pointer"><input id="__dt_a" type="checkbox">Alle meubels van deze soort zijn goed</label></div>' +
      '<div style="' + lab + '">Alleen deze persoon (leeg = iedereen, naam = achterna lopen)</div><input id="__dt_o" style="' + inp + '">' +
      '<div style="' + lab + '">Niet deze namen (komma ertussen)</div><input id="__dt_k" style="' + inp + '">' +
      '<div style="' + lab + '">Pauze na 3 snelle commando\'s in ms (min. 800)</div><input id="__dt_t" type="number" min="800" step="10" style="' + inp + '">' +
      '<button id="__dt_p" style="width:100%;border:0;border-radius:10px;padding:10px;font:700 12px system-ui;cursor:pointer;color:#0b1a10"></button>' +
      '<div id="__dt_s" style="margin-top:8px;color:#A6B0FF;min-height:30px"></div><div style="margin-top:4px;color:#5c5e6b;font-size:11px">Duw: wie direct naast je staat. Trek: wie precies 2 tegels recht van je staat. Naar meubel: loopt zelf mee en stuurt, ook als het meubel beweegt. Kies een Piraten Kanon: duwt iemand voor de loop en vuurt.</div></div>';
    document.body.appendChild(el); const $ = q => el.querySelector(q);
    if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('#__dt_h'), '__ghk_dt_pos', e => e.target.id === '__dt_x');
    const render = () => {
      el.querySelectorAll('#__dt_m button').forEach(b => { const a = b.dataset.m === cfg.mode; b.style.background = a ? '#A6B0FF' : '#1c1e2a'; b.style.color = a ? '#0A0B10' : '#eceefb'; });
      $('#__dt_g').style.display = cfg.mode === 'doel' ? 'block' : 'none'; $('#__dt_c').textContent = picking ? 'Klik nu op een meubel of tegel...' : goal && window.Room && goal.room === Room.id ? 'Doel: ' + goal.name + ' (klik = ander)' : 'Kies meubel';
      if (document.activeElement !== $('#__dt_t')) $('#__dt_t').value = cfg.pause;
      const b = $('#__dt_p'); b.textContent = on ? 'Stop' : 'Start'; b.style.background = on ? '#e74c3c' : '#2ecc71';
      const m = Math.ceil((muteUntil - now()) / 1000);
      $('#__dt_s').textContent = (on && m > 0 ? 'mute, nog ' + m + ' s' : msg || 'uit') + (count.duw + count.trek ? ' \u00b7 ' + count.duw + 'x duw, ' + count.trek + 'x trek' + (count.kick ? ', ' + count.kick + 'x weggeschoten' : '') + (count.mute ? ', ' + count.mute + 'x mute' : '') : '');
    };
    $('#__dt_o').value = cfg.only; $('#__dt_k').value = cfg.skip;
    $('#__dt_x').onclick = () => { el.style.display = 'none'; };
    $('#__dt_m').onclick = e => { if (e.target.dataset.m) { cfg.mode = e.target.dataset.m; save(); render(); } };
    $('#__dt_a').checked = cfg.all; $('#__dt_a').onchange = e => { cfg.all = e.target.checked; save(); }; $('#__dt_c').onclick = () => { picking = !picking; render(); };
    $('#__dt_o').oninput = e => { cfg.only = e.target.value; save(); };
    $('#__dt_k').oninput = e => { cfg.skip = e.target.value; save(); };
    $('#__dt_t').onchange = e => { cfg.pause = Math.max(CORE.MIN, +e.target.value || CORE.DEFAULT); e.target.value = cfg.pause; save(); };
    for (const q of ['#__dt_o', '#__dt_k', '#__dt_t']) for (const ev of ['keydown', 'keyup', 'keypress']) $(q).addEventListener(ev, e => e.stopPropagation());
    $('#__dt_p').onclick = () => { on ? stop() : start(); render(); };
    setInterval(() => { if (el.style.display !== 'none') render(); }, 250); render();
  }
  window.__DUW_TREK = { start, stop, choose, goal: () => goal, set: o => { Object.assign(cfg, o); save(); }, info: () => ({ on, msg, cfg, count, muteUntil }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

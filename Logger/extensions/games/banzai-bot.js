/* Banzai-bot: hops over the random teleporter tiles to the colour tiles that give points (source: tools/loterij/banzai/bot_bron.js + kern.js, build: node tools/loterij/banzai/maak.js).
   Replaces the macro 'loterij banzai'. Field, colours and start spots are read from the room. Rules and measurements: tools/loterij/banzai/LEESMIJ.md. */
(function () {
  if (window.__BANZAI_BOT) return;
  /* Banzai planner, shared by the extension and the simulation (built in by maak.js).
     Measured 12-27: teleporter tile = step (0.5 s) + jump, next step possible 1.0 s after the first; colour tile = points, back at a start spot after 1.5 s, next step 2.0 s after the first.
     So every choice costs time. V[t][tile] = most points still to get with t half seconds left; from that the best step on each tile follows. */
  const CORE = (function () {
    const HOP = 2, COLOUR = 4, STEADY = 120; /* half seconds; STEADY = how far the bot looks ahead (the game has no clock) */
    /* M: {tiles:[{x,y,z,tele,v}], starts:[{x,y,z,n}]} */
    /* a random wait makes a step miss server beats: average duration in half seconds of a jump and of a colour tile, for a wait between a and b ms.
       Room before the next beat: about 200 ms after the destination lights up, about 440 ms after the return to a start cushion (there the bot waits at most CUSHION ms) */
    const CUSHION = 150;
    function durations(a, b) { let h = 0, c = 0; const n = 200; for (let i = 0; i < n; i++) { const w = a + (b - a) * (i + 0.5) / n; h += Math.max(0, Math.ceil((w - 200) / 500)); c += Math.max(0, Math.ceil((Math.min(w, CUSHION) - 440) / 500)); } return { hop: HOP + h / n, colour: COLOUR + c / n }; }
    const mix = (a, t) => { if (t <= 0) return 0; const f = Math.floor(t); return f === t ? a[f] : a[f] + (a[f + 1] - a[f]) * (t - f); };
    function solve(M, maxT, D) {
      const dh = D ? D.hop : HOP, dc = D ? D.colour : COLOUR;
      const A = M.tiles.concat(M.starts.map(s => ({ x: s.x, y: s.y, z: s.z, start: true, n: s.n || 1 }))), N = A.length, at = {}; A.forEach((a, i) => { const k = a.x + ',' + a.y; if (!(k in at)) at[k] = i; });
      const nb = A.map(a => { const r = []; M.tiles.forEach((b, j) => { if (Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1 && Math.abs(a.z - b.z) < 1.3) r.push(j); }); return r; });
      const tele = A.map((a, i) => i).filter(i => A[i].tele), st = A.map((a, i) => i).filter(i => A[i].start), sw = st.reduce((s, i) => s + A[i].n, 0);
      const V = [], hop = [], back = [];
      for (let t = 0; t <= maxT; t++) {
        const v = new Float64Array(N); hop[t] = back[t] = 0; V[t] = v;
        if (t) for (let i = 0; i < N; i++) { let b = V[t - 1][i]; for (const j of nb[i]) { const q = gain(j, t); if (q > b) b = q; } v[i] = b; }
        if (tele.length) hop[t] = tele.reduce((s, i) => s + v[i], 0) / tele.length;
        back[t] = st.length ? st.reduce((s, i) => s + v[i] * A[i].n, 0) / sw : hop[t];
      }
      function gain(j, t, wait) { t -= wait || 0; if (t < 1) return -1e9; const a = A[j]; return a.tele ? mix(hop, t - dh) : t < 2 ? -1e9 : a.v + mix(back, t - dc); } /* points need the step itself + a little */
      /* best step from tile (x,y) with t half seconds left. busy(x,y) -> 0 free, n = half seconds until it is free, Infinity = never */
      function best(x, y, t, busy) {
        const i = at[x + ',' + y]; if (i === undefined) return null; t = Math.max(1, Math.min(maxT, Math.round(t))); let r = null;
        for (const j of nb[i]) { if (A[j].v < 0) continue; /* never onto a tile that costs points, also not when all the rest is taken: then wait */ const w = busy ? busy(A[j].x, A[j].y) : 0; if (!isFinite(w)) continue; const q = gain(j, t, w); if (!r || q > r.q + 1e-9) r = { x: A[j].x, y: A[j].y, tele: !!A[j].tele, v: A[j].v || 0, q, wait: w }; }
        return r && r.q > -1e8 ? r : null;
      }
      return { best, V, back, hop, maxT, known: (x, y) => (x + ',' + y) in at };
    }
    return { solve, durations, CUSHION, HOP, COLOUR, STEADY };
  })();
  const LS = k => { try { return JSON.parse(localStorage.getItem('__ghk_bzb_' + k)); } catch (e) { return null; } }, SLS = (k, v) => { try { localStorage.setItem('__ghk_bzb_' + k, JSON.stringify(v)); } catch (e) { } };
  const TELE = 'bb_rnd_tele', TILE = 'sowford_dalleblanche';
  const COL = { 0: ['Wit', '#c9f4fb', 7], 1: ['Geel', '#f4ec3a', 1], 2: ['Oranje', '#fbc66a', 2], 3: ['Rood', '#f78a8a', -2], 4: ['Roze', '#f3a6ee', 5], 5: ['Blauw', '#8fc7f5', 0], 6: ['Groen', '#7fe38a', 0] };
  const points = () => { const o = LS('punten') || {}, r = {}; for (const k in COL) r[k] = isFinite(o[k]) ? +o[k] : COL[k][2]; return r; };
  /* random wait before every walk packet, in ms [min, max]; 0-0 = none */
  const WAIT = [80, 350], waitMs = () => { const o = LS('wacht') || [], g = i => { const v = Number(o[i] ?? WAIT[i]); return isFinite(v) ? Math.max(0, Math.min(5000, v)) : WAIT[i]; }, a = g(0), b = g(1); return [Math.min(a, b), Math.max(a, b)]; };
  const RID = () => window.Room && Room.id, now = () => performance.now(), cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));
  let on = false, room = null, msg = '', timer = null, M = null, P = null, U = {}, me = null, starts = {}, act = null, light = [], row = [], stat = null, pend = null;
  const fresh = () => ({ score: 0, hops: 0, early: 0, tiles: 0, clicks: 0, err: 0, gaps: [], mv: 0, red: 0, reds: [], waits: [], cush: [], t0: 0, t1: 0 }); stat = fresh();
  /* average points per hour since Start (stands still after Stop); null in the first minute, too little to go by */
  const ran = () => stat.t0 ? (stat.t1 || now()) - stat.t0 : 0, perHour = () => ran() < 60000 ? null : Math.round(stat.score * 3600000 / ran());
  const clock = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0'); return (h ? h + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60); };

  /* ---- field: every teleporter tile, plus the colour tiles next to one ---- */
  function read() {
    const I = Object.values((window.Room && Room.floorItems) || {}), pt = points(), T = [], at = {}, ids = {}, seen = {};
    for (const i of I) if (i.classname === TELE) { const t = { x: i.x, y: i.y, z: +i.z || 0, tele: true, v: 0 }; T.push(t); at[i.x + ',' + i.y] = t; ids[i.id] = t; }
    const n = T.length, type = {};  for (const i of I) if (i.classname === TELE || i.classname === TILE) type[i.typeId] = 1;
    for (const i of I) if (i.classname === TILE && !at[i.x + ',' + i.y] && T.slice(0, n).some(t => cheb(t.x, t.y, i.x, i.y) === 1 && Math.abs(t.z - (+i.z || 0)) < 1.3)) { const s = i.stuff ? String(i.stuff.state) : '0', t = { x: i.x, y: i.y, z: +i.z || 0, tele: false, s, v: pt[s] || 0 }; T.push(t); at[i.x + ',' + i.y] = t; ids[i.id] = t; seen[s] = (seen[s] || 0) + 1; }
    M = { tiles: T, at, ids, type, teles: n, seen }; P = null; return M;
  }
  function plan() { if (!P) { const l = Object.values(starts); P = CORE.solve({ tiles: M.tiles, starts: l }, CORE.STEADY, CORE.durations(...waitMs())); } return P; }
  const floorZ = (x, y) => { const c = (String(Room.floorPlan || '').split(/\r\n|\r|\n/)[y] || '')[x]; return c && c !== 'x' ? parseInt(c, 36) : NaN; };
  const beside = (x, y) => { const z = floorZ(x, y); return M.tiles.some(t => cheb(t.x, t.y, x, y) === 1 && Math.abs(t.z - z) < 1.3); };

  /* ---- who stands where ---- */
  function busy(x, y) { let w = 0; const t = now(), k = M.at[x + ',' + y]; for (const i in U) { const u = U[i]; if (+i === me.i || !(u.nx === x && u.ny === y)) continue; if (k && k.tele && t - u.mt < 1200 && u.walked) { w = Math.max(w, 1); continue; } if (k && !k.tele && u.walked && t - u.mt < 2200) { w = Math.max(w, Math.ceil((1500 - (t - u.mt)) / 500) + 1, 1); continue; } return Infinity; } return w; }

  let _mv = 0; const moveId = () => { if (!_mv) for (const k of Object.keys(window.PKT.OUT)) if (window.shortName(window.PKT.OUT[k], 'OUT') === 'MoveAvatar') _mv = +k; return _mv; };
  /* every step goes through here: wait a random time, then look again and click. Dropped when the avatar turns out to be somewhere else */
  const drop = () => { if (pend) clearTimeout(pend.h); pend = null; };
  function later(x, y, early) {
    drop(); let [a, b] = waitMs(); if (!M.at[x + ',' + y]) { b = Math.min(b, CORE.CUSHION); a = Math.min(a, b / 2); } /* on a start cushion: short wait, else lag makes it miss the beat (0.5 s) */
    const ms = Math.round(a + Math.random() * (b - a)); if (!ms) return step(x, y, early);
    const p = pend = { x, y }, old = act; p.h = setTimeout(() => {
      if (pend !== p) return; pend = null; if (!on || !me || RID() !== room) return;
      try {
        const air = early && act && act === old; /* still on the way to (x,y) */
        if (!air && (act || me.walking || me.x !== x || me.y !== y)) return;
        if (step(x, y, air)) { stat.waits.push(ms); if (stat.waits.length > 200) stat.waits.shift(); }
      } catch (e) { stat.err++; msg = 'fout: ' + e.message; }
    }, ms); return true;
  }
  /* no step seen yet after a click from a spot where I surely stand: click the same tile again every REPEAT ms (the server ignores some clicks, on a cushion most of all). Harmless when the first one did count */
  const REPEAT = 200;
  let sent = 0; const gap = () => { const [a, b] = waitMs(); return REPEAT + a + Math.random() * (b - a); };
  function again1(t) {
    if (act.early || act.from[0] !== me.x || act.from[1] !== me.y || t - act.t > 700 || t - (act.last || act.t) < (act.gap || (act.gap = gap())) || busy(act.x, act.y)) return false;
    act.last = sent = t; act.gap = gap(); stat.repeats = (stat.repeats || 0) + 1; window.sendPacket('OUT', moveId(), '{i:' + act.x + '}{i:' + act.y + '}'); return true;
  }
  /* red tile r on a way from q to the target; <= because the server walks around people */
  const redOnWay = (q, b) => M.tiles.some(r => r.v < 0 && cheb(r.x, r.y, q.x, q.y) === 1 && cheb(r.x, r.y, b.x, b.y) <= cheb(q.x, q.y, b.x, b.y));
  /* somebody active can take the target in the same beat, and a red tile lies next to both me and the target: the server might put me on the red one */
  const SAFE = 0.05; /* points given up for a target without red beside it */
  const redBeside = (x, y, a, b) => M.tiles.some(r => r.v < 0 && cheb(r.x, r.y, x, y) === 1 && cheb(r.x, r.y, a, b) === 1);
  const contested = (x, y, a, b) => { const t = now(); if (!redBeside(x, y, a, b)) return false; for (const i in U) { const u = U[i]; if (+i !== me.i && t - u.mt < 20000 && !(u.walked && t - u.mt < 1000 && M.at[u.nx + ',' + u.ny]) /* on his way out by jump or return */ && cheb(u.nx, u.ny, a, b) <= 1) return true; } return false; };
  /* choose and click the step from tile (x,y). early = the server put us there already, the client hears it 230 ms later */
  function step(x, y, early) {
    if (now() - sent < 85) return false; /* packet limit */
    const t = now(), other = early && act && act.lits ? act.lits.filter(q => !(q.x === x && q.y === y)) : [], /* where I may land instead: no target with red on the way from there, and not that tile itself: somebody else lands on it */
      pick = no => plan().best(x, y, CORE.STEADY, (a, c) => no(x, y, a, c) || other.some(q => (q.x === a && q.y === c) || redOnWay(q, { x: a, y: c })) ? Infinity : busy(a, c)), loose = pick(contested), strict = pick(redBeside);
    const b = strict && loose && !strict.wait && strict.q > loose.q - SAFE ? strict : loose; /* same worth: take the tile without red beside it */
    if (!b) { msg = 'alles om je heen is bezet'; return false; }
    if (b.wait) { msg = 'wacht op vrije tegel'; return false; }
    act = { x: b.x, y: b.y, tele: b.tele, v: b.v, t, from: [x, y], early: !!early, mv: 0 }; light = []; msg = ''; sent = t; stat.clicks++; if (early) stat.early++;
    window.sendPacket('OUT', moveId(), '{i:' + b.x + '}{i:' + b.y + '}'); return true;
  }
  function decide() { /* runs on every own move and 10x per second: only clicks when nothing is under way */
    if (!on) return; if (RID() !== room) { stop(); msg = 'andere kamer: zet hem daar opnieuw aan'; return; }
    try {
      if (!me || !M.teles || pend) return; const t = now(), k = M.at[me.x + ',' + me.y];
      if (act) { if (!act.mv) { if (again1(t)) return; if (t - act.t < (act.early ? 1500 : 750)) return; /* early click and no landing seen yet: I am no longer where I think */ act = null; } /* click got lost or tile taken: again */ else if (t - act.mv < (act.tele ? 1700 : 2600)) return; else act = null; }
      if (me.walking && t - me.mt < 700) return;
      if (!k) { if (!me.inside || !beside(me.x, me.y)) { msg = 'wacht: je staat niet in het veld'; return; } const s = me.x + ',' + me.y; if (!starts[s]) learn(s); }
      later(me.x, me.y, false);
    } catch (e) { stat.err++; msg = 'fout: ' + e.message; }
  }
  function learn(k) { const [x, y] = k.split(',').map(Number); if (!starts[k]) starts[k] = { x, y, z: floorZ(x, y), n: 0 }; starts[k].n++; const o = LS('starts') || {}; o[RID()] = starts; SLS('starts', o); P = null; }

  /* ---- packets ---- */
  const hear = (name, fn) => { if (typeof window.onPacket === 'function') window.onPacket(name, p => { if (!on || p.direction !== 'IN' || RID() !== room) return; try { fn(window.makeReader(p.raw)); } catch (e) { stat.err++; } }); };
  hear('UserUpdate', r => {
    let c = r.int(), mine = false; const t = now();
    while (c-- > 0) { const i = r.int(), x = r.int(), y = r.int(); r.str(); r.int(); r.int(); const m = /\/mv (\d+),(\d+)/.exec(r.str()), nx = m ? +m[1] : x, ny = m ? +m[2] : y, u = U[i] || (U[i] = { nx, ny, mt: t, walked: false });
      const jump = !(x === u.nx && y === u.ny) && !(x === u.x && y === u.y) && u.x !== undefined; if (u.nx !== nx || u.ny !== ny) { u.mt = t; u.walked = !!m; } u.x = x; u.y = y; u.nx = nx; u.ny = ny; u.jump = jump; u.walking = !!m; if (me && i === me.i) mine = m ? [nx, ny] : [x, y, jump]; }
    if (!mine) return; const u = U[me.i]; me.x = u.x; me.y = u.y; me.mt = t; me.walking = u.walking;
    if (u.walking && me.cush) { stat.cush.push(Math.round(t - me.cush)); if (stat.cush.length > 200) stat.cush.shift(); me.cush = 0; }
    if (u.walking) { if (act && u.nx === act.x && u.ny === act.y) { if (!act.mv) { act.mv = t; if (stat.mv) { stat.gaps.push(t - stat.mv); if (stat.gaps.length > 200) stat.gaps.shift(); } stat.mv = t; if (act.tele) stat.hops++; else { stat.score += act.v; stat.tiles++; } } }
      else { const k = u.mt === t && M.at[u.nx + ',' + u.ny], old = act; act = null; /* walked onto another tile than the one clicked: count that one */
        if (k) { act = { x: u.nx, y: u.ny, tele: k.tele, v: k.v, t, from: [u.x, u.y], early: false, mv: t }; light = []; stat.mv = t; if (k.tele) stat.hops++; else { stat.score += k.v; stat.tiles++; if (k.v < 0) { stat.red++; stat.reds.push({ at: Math.round(t - stat.t0), tile: [u.nx, u.ny], from: [u.x, u.y], click: old && [old.x, old.y], clickFrom: old && old.from, early: !!(old && old.early) }); if (stat.reds.length > 50) stat.reds.shift(); } } } } me.inside = !!M.at[u.nx + ',' + u.ny]; return; } /* early click: jump and next step arrive in one update */
    if (u.jump) { me.inside = true; const k = me.x + ',' + me.y; me.cush = M.at[k] ? 0 : t; /* time on the start cushion, for the panel */ if (act && act.mv && !act.tele && !M.at[k] && beside(me.x, me.y)) learn(k); if (act && !act.mv && act.from[0] === me.x && act.from[1] === me.y) return; act = null; if (pend && (pend.x !== me.x || pend.y !== me.y)) drop(); decide(); }
  });
  hear('UserRemove', r => { delete U[+r.str()]; });
  /* a teleporter tile lights up: at the start of somebody's step, or 730-820 ms after it on the tile where he comes out. That is 200+ ms before the client sees him there: click right away and the next step is not half a second late.
     Several people in the same beat: the tiles they come out on light up in the order in which they stepped (volgorde.js), so mine has the same number in the row as my own step had */
  function lit(L) { const t = now(); for (const q of L) {
      if (Object.values(U).some(u => u.walked && u.nx === q.x && u.ny === q.y && t - u.mt < 150)) { if (!row.length || t - row[0].t > 250) row = []; row.push({ x: q.x, y: q.y, t }); continue; }
      if (act && act.tele && act.mv && t - act.mv > 550 && t - act.mv < 990) light.push(q); }
    if (!act || !act.tele || !act.mv || act.asked || !light.length) return; let n = row.findIndex(r => r.x === act.x && r.y === act.y && t - r.t < 990);
    if (n < 0) { if (light.length > 1 || Object.keys(U).some(i => +i !== me.i && U[i].walked && t - U[i].mt > 550 && t - U[i].mt < 990 && (M.at[U[i].nx + ',' + U[i].ny] || {}).tele)) return; n = 0; } /* my own step not seen in the row: only when nobody else is jumping */
    if (light.length <= n) return; if (!sure(t)) return; act.asked = true; act.lits = light.slice(); later(light[n].x, light[n].y, true); }
  /* a click for the wrong landing tile makes the avatar WALK to the clicked tile, over whatever lies in between, also red (owner saw it 12-27). So click early only when that cannot happen:
     as many tiles lit as people jumping, and only to a target without red on the way from any other lit tile (step/redOnWay). Else wait for the landing. A lamp lit by somebody's step always comes after his UserUpdate (47 of 47 in the recording), so those are never mistaken for a landing */
  function sure(t) {
    const O = Object.keys(U).filter(i => +i !== me.i).map(i => U[i]), jump = u => u.walked && t - u.mt > 550 && t - u.mt < 990 && (M.at[u.nx + ',' + u.ny] || {}).tele;
    if (light.length !== O.filter(jump).length + 1) return false;
    return true;
  }
  hear('ObjectsDataUpdate', r => { let c = r.int(), L = []; while (c-- > 0) { const id = r.int(), cat = r.int(); if (cat & 0xff) return lit(L); const s = r.str(); if (change(id, s)) L.push(M.ids[id]); } if (L.length) lit(L); });
  hear('ObjectDataUpdate', r => { const id = +r.str(), cat = r.int(); if (cat & 0xff) return; const s = r.str(); if (change(id, s)) lit([M.ids[id]]); });
  function change(id, s) { const k = M.ids[id]; if (!k) return false; if (k.tele) return s === '1'; if (k.s !== s) { k.s = s; k.v = points()[s] || 0; P = null; } return false; }
  const again = () => { clearTimeout(again.t); again.t = setTimeout(() => { if (on && RID() === room) read(); }, 200); }, watch = r => { const id = r.int(), ty = r.int(); if (M.ids[id] || M.type[ty]) again(); };
  hear('ObjectAdd', watch); hear('ObjectUpdate', watch); hear('ObjectRemove', r => { if (M.ids[+r.str()]) again(); });

  /* everybody in the room from the Gheloo core (Room.users, core/parsers.js), whatever their room number is (it keeps counting up in a busy room); the hotel's own list fills in who is missing. Returns my own number */
  function roster() {
    const E = window.RoomEngine, add = (n, x, y, nx, ny) => { if (!U[n] && isFinite(x) && isFinite(y)) U[n] = { x, y, nx: nx ?? x, ny: ny ?? y, mt: now() - 5000, walked: false }; }; let i = -1, all = [];
    try { all = Object.values(Room.users || {}); } catch (e) { } for (const u of all) add(u.index, u.x, u.y, u.nextX, u.nextY);
    try { i = E._roomSessionManager.getSession(room).ownRoomIndex; } catch (e) { }
    if (!(i >= 0)) { const u = all.find(u => u.type === 1 && (u.name || u.username) === window._selfName); if (u) i = u.index; }
    const see = n => { if (!U[n]) try { const l = E.getRoomObject(room, n, 100).getLocation(); add(n, Math.round(l.x), Math.round(l.y)); } catch (e) { } };
    see(i); if (!all.length) for (let n = 0; n < Math.max(300, i + 100); n++) see(n); return i;
  }
  /* somebody comes in, or I come back into this room with a new number */
  if (typeof window.onPacket === 'function') window.onPacket('Users', () => { if (on) setTimeout(() => { if (!on || RID() !== room) return; const i = roster(); if (me && U[i] && i !== me.i) { drop(); act = null; me = { i, x: U[i].x, y: U[i].y, mt: now(), walking: false, inside: true }; } }, 0); });
  function start() {
    stop(); if (!RID()) { msg = 'ga eerst een kamer in'; return false; } read(); if (!M.teles) { msg = 'geen teleporttegels in deze kamer'; return false; } if (M.tiles.length === M.teles) { msg = 'geen kleurtegels bij de teleporttegels'; return false; }
    room = RID(); U = {}; me = null; act = null; light = []; row = []; starts = (LS('starts') || {})[room] || {}; stat = fresh(); msg = '';
    const i = roster(); if (!U[i]) { msg = 'ik vind je poppetje niet: ga de kamer uit en weer in'; return false; } me = { i, x: U[i].x, y: U[i].y, mt: now(), walking: false, inside: true }; on = true; stat.t0 = now(); plan(); timer = setInterval(decide, 50); decide(); return true;
  }
  function stop() { if (on) stat.t1 = now(); on = false; clearInterval(timer); drop(); act = null; }

  /* ---- panel ---- */
  let render = () => { }; const sec = ms => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
  function panel() {
    const css = document.createElement('style'); css.textContent = [
      '#__bzb{position:fixed;top:16px;right:250px;width:250px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:var(--ghk-tekst,#eceefb);background:var(--ghk-venster,#12131a);border:1px solid var(--ghk-rand,#23252f);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.6);overflow:hidden}#__bzb *{box-sizing:border-box}',
      '#__bzb_h{display:flex;padding:11px 13px;background:var(--ghk-kop,#0a0b10);cursor:move;font-weight:700}#__bzb_h span:first-child{flex:1}#__bzb_x{cursor:pointer;opacity:.6}#__bzb_x:hover{opacity:1}#__bzb .b{padding:10px 12px 12px}',
      '#__bzb_p{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px}#__bzb_p label{display:flex;align-items:center;gap:6px;background:var(--ghk-vak,#1c1e2a);border:1px solid var(--ghk-rand,#23252f);border-radius:10px;padding:6px 8px}#__bzb_p i{width:12px;height:12px;border-radius:3px;flex:none}#__bzb_p span{flex:1}',
      '#__bzb input{width:36px;background:transparent;border:1px solid var(--ghk-rand,#23252f);border-radius:7px;color:inherit;padding:4px 5px;font:12px system-ui;text-align:center;user-select:text}#__bzb input:focus{outline:0;border-color:var(--ghk-accent,#6c7cff)}',
      '#__bzb_w{display:flex;align-items:center;gap:6px;margin-bottom:8px;padding:6px 8px;background:var(--ghk-vak,#1c1e2a);border:1px solid var(--ghk-rand,#23252f);border-radius:10px}#__bzb_w span:first-child{flex:1}#__bzb #__bzb_w input{width:44px}',
      '#__bzb_go{width:100%;padding:11px;border:0;border-radius:10px;font:700 12px system-ui;cursor:pointer;background:#4ade80;color:#0b1a10}#__bzb_go:hover{filter:brightness(1.08)}#__bzb_go.on{background:#ef6a6a}#__bzb_s{margin-top:8px;line-height:1.5;white-space:pre-line}#__bzb_s:empty{display:none}'].join('');
    document.head.appendChild(css); const el = document.createElement('div'); el.id = '__bzb';
    el.innerHTML = '<div id="__bzb_h"><span>Banzai-bot</span><span id="__bzb_x">&times;</span></div><div class="b"><div id="__bzb_p"></div><div id="__bzb_w" title="Voor elke loopklik wacht de bot een willekeurige tijd tussen deze twee. 0 en 0 = niet wachten"><span>Wachttijd (ms)</span><input data-w="0" inputmode="numeric"><span>tot</span><input data-w="1" inputmode="numeric"></div><button id="__bzb_go"></button><div id="__bzb_s"></div></div>';
    document.body.appendChild(el); const $ = q => el.querySelector(q); if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('#__bzb_h'), '__ghk_bzb_pos', e => e.target.id === '__bzb_x');
    let shown = '';
    render = () => {
      if (!on && RID()) read(); const seen = M && Object.keys(M.seen).length ? Object.keys(M.seen) : ['0', '4', '2', '1', '3'], pt = points(), L = seen.filter(k => COL[k]).sort((a, b) => COL[b][2] - COL[a][2]), key = L.join();
      if (key !== shown) { shown = key; $('#__bzb_p').innerHTML = L.map(k => '<label title="Punten voor deze kleur"><i style="background:' + COL[k][1] + '"></i><span>' + COL[k][0] + '</span><input data-k="' + k + '" value="' + pt[k] + '" inputmode="numeric"></label>').join(''); }
      $('#__bzb_go').textContent = on ? 'Stop' : 'Start'; $('#__bzb_go').className = on ? 'on' : '';
      $('#__bzb_s').textContent = [msg, stat.t0 ? stat.score + ' punten \u00b7 ' + stat.tiles + ' tegels \u00b7 ' + clock(ran()) + (stat.red ? ' \u00b7 rood ' + stat.red : '') + (stat.cush.length ? '\nKussen: gem ' + sec(stat.cush.reduce((a, b) => a + b, 0) / stat.cush.length) + ' \u00b7 langst ' + sec(Math.max(...stat.cush)) : '') + '\nGemiddeld per uur: ' + (perHour() === null ? 'na 1 minuut' : perHour().toLocaleString('nl-NL')) : ''].filter(Boolean).join('\n');
    };
    $('#__bzb_p').addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; const o = LS('punten') || {}, v = parseInt(e.target.value, 10); if (isFinite(v)) o[k] = v; else delete o[k]; SLS('punten', o); e.target.value = points()[k]; if (M) { for (const t of M.tiles) if (!t.tele) t.v = points()[t.s] || 0; P = null; } });
    const W = [...$('#__bzb_w').querySelectorAll('input')], showW = () => { const v = waitMs(); W.forEach((e, i) => { e.value = v[i]; }); }; showW();
    /* the box you fill in keeps its value; the other one moves along when 'from' would be above 'to' */
    const setW = i => { const v = waitMs(), n = parseInt(W[i].value, 10); if (!isFinite(n)) return; v[i] = Math.max(0, Math.min(5000, n)); if (v[0] > v[1]) v[1 - i] = v[i]; SLS('wacht', v); P = null; };
    W.forEach((e, i) => { e.addEventListener('change', () => { setW(i); showW(); }); e.addEventListener('focus', () => e.select()); e.addEventListener('keydown', k => { if (k.key === 'Enter') e.blur(); }); });
    ['keydown', 'keyup', 'keypress'].forEach(k => ['#__bzb_p', '#__bzb_w'].forEach(q => $(q).addEventListener(k, e => e.stopPropagation())));
    $('#__bzb_x').onclick = () => { el.style.display = 'none'; }; $('#__bzb_go').onclick = () => { on ? stop() : start(); render(); };
    setInterval(() => { if (el.style.display !== 'none' && getComputedStyle(el).display !== 'none') render(); }, 500); render();
  }
  window.__BANZAI_BOT = { start: () => { const r = start(); render(); return r; }, stop: () => { stop(); render(); }, info: () => ({ on, perHour: perHour(), msg, me, act, stat, starts, teles: M && M.teles, tiles: M && M.tiles.length, seen: M && M.seen }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

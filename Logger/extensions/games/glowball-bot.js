// Glowball-bot (Gheloo): dodges bouncing balls ("glowball" / Snowball Showdown style rooms), solo or with others.
// Measured in room 4999997 (12-23): balls (xm09_man_b) slide 1 tile per ~500 ms straight or diagonal, start from podiums,
// bounce in a random direction when they hit a wall, another ball or a person. Hit = out; highscore = longest time.
// Everything is learned per room: balls = furni that slide one tile at a time over many different tiles, field = where they go,
// podiums = where they enter, gate = the tile you were teleported from into the field. Planner: 2 steps ahead, edges and players avoided.
// Source of the live tests: tools/glowball/ (bot.js = the same planner as a page script). Never chats.
(function () {
  const PRESET = { 4999997: { cls: ['xm09_man_b'], veld: [9, 9, 21, 21], pods: [[18, 8], [12, 8], [8, 12], [8, 18]], gate: [37, 24] } };
  const W = {};
  /* GB_CORE: copy of tools/glowball/core.js (python tools/glowball/bouw_ext.py) */
  /*CORE-BEGIN*/
  /* Glowball planner (pure). Used by sim.js, bot.js (page) and Logger/extensions/games/glowball-bot.js (copy of this block).
     s = { me:{x,y,mv}, lastClick:{x,y}|null, balls:[{x,y,vx,vy}], players:[{x,y,nx,ny}], veld:[x0,y0,x1,y1], pods:[[x,y]], lastUT, now }
     Hit rule (measured 12-23): a ball whose next tile (x+vx,y+vy) is a player's server tile hits him. A blocked ball (wall, ball, person)
     jumps to a random free neighbour in the same tick. Clicks land on the next user tick at least lat ms away. */
  const GB_CORE = (function () {
    const D = { w1: 100, w1n: 18, w2: 45, w2n: 10, near: 4, pod: 25, mate: 12, edge: 8, k2: 0.6, rand: 45, miss: 0.25, latMin: 30, latMax: 110, centre: 0.15, corner: 30 };
    function plan(s, W) {
      W = Object.assign({}, D, W || {}); const v = s.veld;
      const ok = (x, y) => x >= v[0] && x <= v[2] && y >= v[1] && y <= v[3];
      const cx = (v[0] + v[2]) / 2, cy = (v[1] + v[3]) / 2;
      let p = { x: s.me.x, y: s.me.y }; if (!ok(p.x, p.y)) return null;
      let u1 = s.lastUT || s.now; while (u1 <= s.now) u1 += 500; const gap = u1 - s.now;
      const amb = false, late = gap <= W.latMax, sendAt = late && gap >= W.latMin ? u1 + 15 : s.now; /* unsure window: send just after u1 so it surely lands one tick later */ /* late: the click misses the next user tick, so at the next ball tick I still stand on p */
      if (s.lastClick && (s.me.mv || s.pending) && (s.lastClick.x !== p.x || s.lastClick.y !== p.y)) p = { x: p.x + Math.sign(s.lastClick.x - p.x), y: p.y + Math.sign(s.lastClick.y - p.y) };
      const occ = {}, nxt = {}, ppl = {};
      for (const b of s.balls) { occ[b.x + ',' + b.y] = 1; const k = (b.x + b.vx) + ',' + (b.y + b.vy); nxt[k] = (nxt[k] || 0) + 1; }
      for (const o of s.players) { ppl[o.nx + ',' + o.ny] = 1; ppl[o.x + ',' + o.y] = 1; }
      const L = s.balls.map(b => { const px = b.x + b.vx, py = b.y + b.vy, k = px + ',' + py; return { x: b.x, y: b.y, vx: b.vx, vy: b.vy, blk: !ok(px, py) || !!occ[k] || nxt[k] > 1 || !!ppl[k] }; });
      function ballAt(b, k) { let x = b.x, y = b.y, vx = b.vx, vy = b.vy, bounced = false;
        for (let i = 0; i < k; i++) { if (!ok(x + vx, y)) { vx = -vx; bounced = true; } if (!ok(x, y + vy)) { vy = -vy; bounced = true; } let nx = x + vx, ny = y + vy; if (!ok(nx, ny)) { nx = x; ny = y; } x = nx; y = ny; }
        return { x, y, bounced }; }
      function danger(x, y, k) {
        let d = 0;
        for (const b of L) {
          const c0 = Math.max(Math.abs(x - b.x), Math.abs(y - b.y));
          if (k === 1) {
            if (b.blk) { if (c0 === 1) d += W.rand; }
            else { const c1 = Math.max(Math.abs(x - b.x - b.vx), Math.abs(y - b.y - b.vy)); if (c1 === 0) d += W.w1; else if (c1 === 1) d += W.w1n; }
            if (c0 === 0) d += W.w1;
            if (c0 > 0 && c0 <= 3) d += W.near / c0;
          } else {
            if (b.blk) { if (c0 <= 2 && c0 > 0) d += W.w2n; }
            else { const q = ballAt(b, 2), c2 = Math.max(Math.abs(x - q.x), Math.abs(y - q.y)); if (c2 === 0) d += W.w2; else if (c2 === 1) d += q.bounced ? W.w2n * 2 : W.w2n; }
          }
        }
        if (k === 1) {
          for (const [px, py] of s.pods) { const c = Math.max(Math.abs(x - px), Math.abs(y - py)); if (c <= 2) d += W.pod / Math.max(1, c); }
          for (const m of s.players) { const c = Math.max(Math.abs(x - m.nx), Math.abs(y - m.ny)); if (c === 0) d += 60; else if (c === 1) d += W.mate; else if (c === 2) d += W.mate / 3; }
          const e = Math.min(x - v[0], v[2] - x, y - v[1], v[3] - y), e2 = Math.min(x - v[0], v[2] - x) + Math.min(y - v[1], v[3] - y);
          d += e === 0 ? W.edge : e === 1 ? W.edge / 3 : 0; if (e2 <= 1) d += W.corner; else if (e2 <= 2) d += W.corner / 3;
          d += W.centre * (Math.abs(x - cx) + Math.abs(y - cy));
        }
        return d;
      }
      const stay = danger(p.x, p.y, 1); let best = null; const all = {};
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const x = p.x + dx, y = p.y + dy; if (!ok(x, y)) continue;
        let m2 = 1e9; for (let ex = -1; ex <= 1; ex++) for (let ey = -1; ey <= 1; ey++) if (ok(x + ex, y + ey)) m2 = Math.min(m2, danger(x + ex, y + ey, 2));
        const d1 = late ? danger(x, y, 2) : amb ? Math.max(danger(x, y, 1), danger(x, y, 2) + stay) : danger(x, y, 1), c = d1 + W.k2 * m2 + (dx || dy ? 0.3 : 0);
        all[x + ',' + y] = c; if (!best || c < best.c) best = { x, y, c, late, amb, from: p, sendAt, all, gap };
      }
      return best;
    }
    function plan2(s, W) { return mc(s, W); }
  
    /* Monte Carlo: per first step, R rollouts of H ball ticks with random bounces; later steps greedy on the intended ball tiles. Returns min hit chance + heuristic tie-break. */
    function mc(s, W) {
      W = Object.assign({ R: 40, H: 3 }, D, W || {}); const v = s.veld, ok = (x, y) => x >= v[0] && x <= v[2] && y >= v[1] && y <= v[3];
      const h = plan(s, W); if (!h) return null; const p = h.from, late0 = h.late, amb = h.amb;
      const lateK = k => { let g = (h.gap - k * ((W.bt || 513) - 500)) % 500; if (g <= 0) g += 500; return g <= W.latMax; };
      const DIRS = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (dx || dy) DIRS.push([dx, dy]);
      let seed = (s.now | 0) ^ 0x5bd1e995; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
      const others = s.players.map(o => [o.nx, o.ny]);
      function tickBalls(B, me) { /* one ball tick; returns true if me is hit */
        const occ = new Set(B.map(b => b.x + ',' + b.y)); let hit = false;
        for (const b of B) {
          const ix = b.x + b.vx, iy = b.y + b.vy;
          if (ix === me[0] && iy === me[1]) hit = true;
          const blockedP = others.some(o => o[0] === ix && o[1] === iy) || (ix === me[0] && iy === me[1]);
          if (!blockedP && ok(ix, iy) && !occ.has(ix + ',' + iy)) { occ.delete(b.x + ',' + b.y); b.x = ix; b.y = iy; occ.add(ix + ',' + iy); continue; }
          const free = DIRS.filter(([dx, dy]) => ok(b.x + dx, b.y + dy) && !occ.has((b.x + dx) + ',' + (b.y + dy)) && !(dx === b.vx && dy === b.vy));
          if (!free.length) continue; const [dx, dy] = free[rnd() * free.length | 0];
          if (b.x + dx === me[0] && b.y + dy === me[1]) hit = true;
          occ.delete(b.x + ',' + b.y); b.x += dx; b.y += dy; b.vx = dx; b.vy = dy; occ.add(b.x + ',' + b.y);
        }
        return hit;
      }
      function greedy(B, me) { /* step for the next tick: avoid intended tiles and neighbours of blocked balls */
        const occ = new Set(B.map(b => b.x + ',' + b.y)); let best = null;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const x = me[0] + dx, y = me[1] + dy; if (!ok(x, y)) continue; let c = (dx || dy) ? 0.1 : 0;
          for (const b of B) { const ix = b.x + b.vx, iy = b.y + b.vy, blk = !ok(ix, iy) || occ.has(ix + ',' + iy); if (!blk && ix === x && iy === y) c += 10; else if (blk && Math.max(Math.abs(b.x - x), Math.abs(b.y - y)) === 1) c += 1.5; if (b.x === x && b.y === y) c += 3; }
          if (!best || c < best.c) best = { x, y, c }; }
        return [best.x, best.y];
      }
      let best = null;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const T = [p.x + dx, p.y + dy]; if (!ok(T[0], T[1])) continue; let hits = 0;
        for (let r = 0; r < W.R; r++) {
          const B = s.balls.map(b => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy })); const late = late0 || (amb && r % 2 === 1);
          const pend = [{ t: T, at: late ? 2 : 1 }]; let cur = [p.x, p.y];
          for (let j = 1; j <= W.H; j++) {
            for (const q of pend) if (q.at === j) cur = q.t;
            if (tickBalls(B, cur)) { hits += Math.pow(W.decay || 0.8, j - 1); break; }
            const ahead = pend.filter(q => q.at > j).pop(), base = ahead ? ahead.t : cur;
            pend.push({ t: greedy(B, base), at: j + (lateK(j) ? 2 : 1) });
          }
        }
        const pr = hits / W.R, c = pr * (W.mcw || 300) + h.all[T[0] + ',' + T[1]];
        const hc = (function () { const s2 = Object.assign({}, s); return 0; })();
        if (!best || c < best.c) best = { x: T[0], y: T[1], c, pr, late: late0, from: p, sendAt: h.sendAt };
      }
      /* tie-break with the heuristic: among moves within 2 % hit chance of the best, take the heuristic's favourite if it is one */
      return best;
    }
    return { plan, mc, D };
  })();
  /*CORE-END*/
  const now = () => Date.now();
  let mode = null, msg = '', rejoin = false, room = 0, S = null, rounds = [];
  try { rounds = JSON.parse(localStorage.getItem('__ghk_gb_rounds')) || []; } catch (e) { }
  const PK = () => '__ghk_gb_room_' + Room.id;
  function learned() { let o = {}; try { o = JSON.parse(localStorage.getItem(PK())) || {}; } catch (e) { } return Object.assign({ cls: [], veld: null, pods: [], gate: null }, PRESET[Room.id] || {}, o); }
  function keep(L) { try { localStorage.setItem(PK(), JSON.stringify(L)); } catch (e) { } }
  const ses = () => { try { return window.RoomEngine._roomSessionManager.getSession(Room.id); } catch (e) { return null; } };
  const myIndex = () => { const s = ses(); return s ? s.ownRoomIndex : -1; };
  const nameOf = i => { try { return ses().userDataManager.getUserDataByIndex(i).name || ''; } catch (e) { return ''; } };
  const spot = i => { try { const l = window.RoomEngine.getRoomObject(Room.id, i, 100).getLocation(); return { x: Math.round(l.x), y: Math.round(l.y) }; } catch (e) { return null; } };
  const ids = () => { const r = {}; for (const k of Object.keys(window.PKT.OUT)) { const n = window.shortName(window.PKT.OUT[k], 'OUT'); if (n === 'MoveAvatar') r.move = +k; } return r; };
  const walk = (x, y) => window.sendPacket('OUT', ids().move, '{i:' + x + '}{i:' + y + '}');

  function fresh() {
    room = Room.id; S = { L: learned(), B: {}, seen: {}, U: {}, round: null, walkAt: 0, best: null, bts: [], bt: 513 };
    for (let i = 0; i < 200; i++) { const q = spot(i); if (q) S.U[i] = { x: q.x, y: q.y, nx: q.x, ny: q.y, t: 0 }; }
  }
  const V = () => S.L.veld;
  const ok = (x, y) => { const v = V(); return !!v && x >= v[0] && x <= v[2] && y >= v[1] && y <= v[3]; };
  const me = () => { const u = S.U[myIndex()]; if (u && now() - u.t < 3000) return { x: u.nx, y: u.ny }; const q = spot(myIndex()); return q; };
  const inField = p => !!p && ok(p.x, p.y);

  function tick() {
    const p = me(), t = now(); if (!inField(p)) return;
    if (!S.round) S.round = { start: t, moves: 0 };
    const o = myIndex(), u = S.U[o] || {}, v = V();
    const s = { me: { x: p.x, y: p.y, mv: !!u.mv }, lastClick: S.lastClick, pending: !!(S.clickAt && S.clickAt > (S.lastUT || 0) - 20),
      balls: Object.values(S.B).map(q => t - q.t > 700 ? { x: q.x, y: q.y, vx: 0, vy: 0 } : { x: q.x, y: q.y, vx: q.vx, vy: q.vy }),
      players: Object.entries(S.U).filter(([i, q]) => +i !== o && ok(q.nx, q.ny)).map(([i, q]) => ({ x: q.x, y: q.y, nx: q.nx, ny: q.ny })), veld: v, pods: S.L.pods, lastUT: S.lastUT || t, now: t };
    const b = GB_CORE.mc(s, Object.assign({ latMin: 0, latMax: 40, bt: S.bt || 513 }, W)); S.best = b;
    if (mode === 'speel' && b && (b.x !== p.x || b.y !== p.y || u.mv || s.pending)) {
      const go = () => { if (mode !== 'speel') return; walk(b.x, b.y); S.lastClick = { x: b.x, y: b.y }; S.clickAt = now(); };
      const w = (b.sendAt || t) - now(); w > 0 ? setTimeout(go, w) : go(); S.round.moves++;
    }
  }
  function watch() {
    if (!mode || !S) return; if (!window.Room || Room.id !== room) { stop(); msg = 'andere kamer: zet hem daar opnieuw aan'; return; }
    const p = me(), t = now();
    if (S.round && p && !inField(p)) { const s = +((t - S.round.start) / 1000).toFixed(1); rounds.push({ room, s, at: t }); rounds = rounds.slice(-100); try { localStorage.setItem('__ghk_gb_rounds', JSON.stringify(rounds)); } catch (e) { } S.round = null; }
    if (mode === 'speel' && rejoin && S.L.gate && p && !inField(p) && t - S.walkAt > 4000) { S.walkAt = t; walk(S.L.gate[0], S.L.gate[1]); }
  }
  function learnSlide(id, cls, ox, oy, x, y) { /* a ball = slides one tile at a time over at least 4 different tiles */
    const s = S.seen[id] = S.seen[id] || { cls, tiles: {}, n: 0 }; s.tiles[x + ',' + y] = 1; s.n++;
    const step = Math.max(Math.abs(x - ox), Math.abs(y - oy));
    if (S.L.cls.length === 0 && step === 1 && Object.keys(s.tiles).length >= 4 && cls) { S.L.cls = [cls]; keep(S.L); }
    if (!S.L.cls.includes(cls)) return false;
    if (step === 1) { /* the field grows with every ball tile */
      const v = S.L.veld; if (!v) S.L.veld = [x, y, x, y]; else if (!PRESET[room] || !PRESET[room].veld) { const n = [Math.min(v[0], x), Math.min(v[1], y), Math.max(v[2], x), Math.max(v[3], y)]; if (n.join() !== v.join()) { S.L.veld = n; keep(S.L); } }
    } else if (step > 1 && ok(x + Math.sign(ox - x), y + Math.sign(oy - y)) === false && !ok(x, y)) { /* jumped onto a podium just outside the field */
      if (!S.L.pods.some(q => q[0] === x && q[1] === y) && S.L.pods.length < 12) { S.L.pods.push([x, y]); keep(S.L); }
    }
    return true;
  }
  if (typeof window.onPacket === 'function') {
    window.onPacket('SlideObjectBundle', p => { if (!mode || p.direction !== 'IN' || !S) return; try {
      const r = window.makeReader(p.raw), n = r.int(), t = now(); let any = false;
      for (let k = 0; k < n; k++) { if (r.int() !== 1) break; const ox = r.int(), oy = r.int(), x = r.int(), y = r.int(); r.str(); r.str(); const id = r.int(); r.int(); r.int();
        const it = Room.floorItems && Room.floorItems[id], cls = it ? String(it.classname || '').split('*')[0] : (S.seen[id] && S.seen[id].cls) || '';
        if (!learnSlide(id, cls, ox, oy, x, y)) continue; any = true;
        if (!ok(x, y)) { delete S.B[id]; continue; } S.B[id] = { x, y, vx: Math.sign(x - ox), vy: Math.sign(y - oy), t };
      }
      if (any) { if (S.lastBT && t - S.lastBT > 400 && t - S.lastBT < 650) { S.bts.push(t - S.lastBT); if (S.bts.length > 40) S.bts.shift(); S.bt = S.bts.slice().sort((a, c) => a - c)[S.bts.length >> 1]; } S.lastBT = t; tick(); }
    } catch (e) { msg = 'fout: ' + e.message; } });
    window.onPacket('UserUpdate', p => { if (!mode || p.direction !== 'IN' || !S) return; try {
      S.lastUT = now(); const r = window.makeReader(p.raw), n = r.int(), mine = myIndex();
      for (let k = 0; k < n; k++) { const i = r.int(), x = r.int(), y = r.int(); r.str(); r.int(); r.int(); const m = /\/mv (\d+),(\d+)/.exec(r.str());
        const q = { x, y, nx: m ? +m[1] : x, ny: m ? +m[2] : y, mv: !!m, t: now() }, o = S.U[i];
        if (i === mine && o && !ok(o.nx, o.ny) && ok(q.nx, q.ny) && Math.max(Math.abs(q.x - o.x), Math.abs(q.y - o.y)) > 2) { S.L.gate = [o.nx, o.ny]; keep(S.L); } /* teleported in: that was the gate */
        S.U[i] = q; }
    } catch (e) { msg = 'fout: ' + e.message; } });
    window.onPacket('UserRemove', p => { if (!mode || p.direction !== 'IN' || !S) return; try { delete S.U[+window.makeReader(p.raw).str()]; } catch (e) { } });
  }
  let iv = null;
  function start(m) {
    stop(); if (!window.Room || !Room.id) { msg = 'ga eerst een kamer in'; return; } if (!ids().move) { msg = 'loop-pakket niet gevonden'; return; }
    fresh(); mode = m; msg = ''; iv = setInterval(watch, 500);
  }
  function stop() { mode = null; clearInterval(iv); iv = null; }

  function panel() {
    const el = document.createElement('div'); el.id = '__gbb';
    el.style.cssText = 'position:fixed;top:16px;right:250px;width:250px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:#eceefb;background:#12141d;border:1px solid #23263a;border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.6);overflow:hidden';
    const Bs = 'width:100%;border:0;border-radius:10px;padding:10px;margin-top:8px;font:700 12px system-ui;cursor:pointer;';
    el.innerHTML = '<div id="__gbb_h" style="display:flex;padding:11px 13px;background:#0A0B10;cursor:move;font-weight:700"><span style="flex:1">Glowball-bot</span><span id="__gbb_x" style="cursor:pointer;color:#82849a">&times;</span></div><div style="padding:4px 13px 13px">' +
      '<button id="__gbb_p" style="' + Bs + '"></button><button id="__gbb_v" style="' + Bs + 'background:#1e2132;color:#dfe2f5"></button>' +
      '<label style="display:flex;gap:7px;align-items:center;margin-top:10px;cursor:pointer"><input type="checkbox" id="__gbb_r"> Na af zelf opnieuw instappen (via de poort)</label>' +
      '<div id="__gbb_s" style="margin-top:9px;color:#b8bfff;line-height:1.5"></div><div id="__gbb_l" style="margin-top:5px;color:#9a9cb0;line-height:1.5"></div>' +
      '<div style="margin-top:7px;color:#7d8098;font-size:11px;line-height:1.4">Werkt solo en met meer spelers. Ballen, veld, podia en poort leert hij zelf per kamer (eerst even kijken tot de ballen rollen). Andere spelers ontwijkt hij ook: ballen kaatsen op personen.</div></div>';
    document.body.appendChild(el); const $ = i => el.querySelector(i);
    if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('#__gbb_h'), '__ghk_gb_pos', e => e.target.id === '__gbb_x');
    $('#__gbb_x').onclick = () => { el.style.display = 'none'; };
    const render = () => {
      const p = $('#__gbb_p'), sp = mode === 'speel'; p.textContent = sp ? 'Stop' : 'Zelf laten spelen'; p.style.background = sp ? '#ef6a6a' : '#4ade80'; p.style.color = '#0b1a10';
      $('#__gbb_v').textContent = 'Geleerde kamer-gegevens wissen';
      let t = msg || 'uit';
      if (mode && !msg && S) { const L = S.L, b = Object.values(S.B).filter(q => now() - q.t < 1500).length; t = (L.cls.length ? 'bal: ' + L.cls.join(',') : 'zoekt de ballen...') + (L.veld ? ' \u00b7 veld ' + L.veld.join(',') : '') + ' \u00b7 ' + b + ' ballen' + (S.round ? ' \u00b7 in het veld ' + ((now() - S.round.start) / 1000 | 0) + ' s' : ' \u00b7 wacht') + (L.gate ? ' \u00b7 poort ' + L.gate.join(',') : ''); }
      $('#__gbb_s').textContent = t;
      const R = rounds.filter(r => !Room || r.room === Room.id), s = R.map(r => r.s).sort((a, b) => a - b);
      $('#__gbb_l').textContent = R.length ? R.length + ' rondes \u00b7 beste ' + s[s.length - 1] + ' s \u00b7 mediaan ' + s[s.length >> 1] + ' s \u00b7 laatste ' + R.slice(-3).map(r => r.s).join(', ') : '';
    };
    $('#__gbb_r').onchange = e => { rejoin = e.target.checked; };
    $('#__gbb_p').onclick = () => { mode === 'speel' ? stop() : start('speel'); render(); };
    $('#__gbb_v').onclick = () => { if (window.Room && Room.id) { try { localStorage.removeItem(PK()); } catch (e) { } if (S) S.L = learned(); } render(); };
    setInterval(() => { if (mode || el.style.display !== 'none') render(); }, 500); render();
  }
  window.__GB_BOT = { start, stop, rejoin: v => { rejoin = !!v; }, state: () => S, W };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

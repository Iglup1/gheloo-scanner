/* Fairyhunt (was: Pionnen-bot): walks to appearing pawns before the others do (source: tools/loterij/bot_bron.js + kern.js, build: node tools/loterij/maak.js).
   Field = drawn boxes, pawns = furni types picked by double click (same way as the LMS-bot). Rules and measurements: tools/loterij/LEESMIJ.md.
   Runs in every room (owner, 2026-12-27). */
(function () {
  if (window.__PION_BOT) return;
  /* Pawn-hunt planner v2, shared by the extension, the simulation and the replay (built into pionnen-bot.js by maak.js).
     Measured 12-26: a pawn is taken as soon as an avatar's (target) tile is within 1 tile of it (reach 1); reach 0 = stand on it. The game checks every ~500 ms; a step takes ~500 ms, 8 directions.
     v2: every rival's target is guessed from his last steps, his next moves are played out N times, and that gives a real chance per pawn per moment: a 50/50 pawn first and the safe ones after it comes out by itself. */
  const CORE = (function () {
    const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1], INF = 999;
    const W = { aim: 1.5, turn: 0.5, noise: 0.8, react: 0.6, runs: 16, disc: 0.95, edge: 0.012, hope: 0, mid: 1, blur: 0.4, deep: 6, wide: 60 };
    const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));
    let sd = 1; const rnd = () => { sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff; return sd / 0x7fffffff; };
    function bfs(F, x, y) { /* F: {x0,y0,w,h,free:Uint8Array} */
      const D = new Int16Array(F.w * F.h).fill(INF); if (x < F.x0 || y < F.y0 || x >= F.x0 + F.w || y >= F.y0 + F.h) return D;
      const Q = [(y - F.y0) * F.w + x - F.x0]; D[Q[0]] = 0;
      for (let q = 0; q < Q.length; q++) { const i = Q[q], a = i % F.w, b = (i / F.w) | 0; for (let k = 0; k < 8; k++) { const c = a + DX[k], d = b + DY[k]; if (c < 0 || d < 0 || c >= F.w || d >= F.h) continue; const j = d * F.w + c; if (D[j] === INF && F.free[j]) { D[j] = D[i] + 1; Q.push(j); } } }
      return D;
    }
    const at = (F, D, x, y) => (x < F.x0 || y < F.y0 || x >= F.x0 + F.w || y >= F.y0 + F.h) ? INF : D[(y - F.y0) * F.w + x - F.x0];
    /* How much does this rival walk towards p? 1 = every one of his last steps brought him closer, -1 = away. path = [[x,y],...] oldest first, last = where he is (going) now. */
    function aim(o, p) { const h = o.path; if (!h || h.length < 2) return 0; let s = 0, w = 0, g = 1; for (let k = h.length - 1; k > 0 && k > h.length - 5; k--) { s += g * (cheb(h[k - 1][0], h[k - 1][1], p.x, p.y) - cheb(h[k][0], h[k][1], p.x, p.y)); w += g; g *= 0.7; } return s / w; }
    const cost = (o, p, reach) => Math.max(0, cheb(o.x, o.y, p.x, p.y) - reach) - W.aim * aim(o, p);
    /* gone[run][pawn] = step at which a rival takes it */
    function rivals(S, reach) {
      const n = S.pawns.length, out = [], O = S.others, base = O.map(o => S.pawns.map(p => cost(o, p, reach)));
      for (let run = 0; run < W.runs; run++) {
        const gone = new Float32Array(n).fill(INF), R = O.map((o, k) => ({ x: o.x, y: o.y, t: (o.still || 0) > 3 ? 2 + rnd() * 6 : (o.still || 0) > 1 ? rnd() * 2 : 0, g: -1, k, first: true }));
        const pickGoal = r => { let b = INF, g = -1; for (let i = 0; i < n; i++) { if (gone[i] <= r.t) continue; const p = S.pawns[i], c = (r.first ? base[r.k][i] : Math.max(0, cheb(r.x, r.y, p.x, p.y) - reach)) + W.noise * -Math.log(1e-6 + rnd()); if (c < b) { b = c; g = i; } } r.g = g; r.a = g < 0 ? INF : r.t + Math.max(0, cheb(r.x, r.y, S.pawns[g].x, S.pawns[g].y) - reach); };
        for (const r of R) pickGoal(r);
        for (let it = 0; it < n * 4; it++) { let m = null; for (const r of R) if (r.a < INF && (!m || r.a < m.a)) m = r; if (!m || m.a > 24) break; const g = m.g, p = S.pawns[g];
          if (gone[g] < INF) { /* someone was first: he turns around on the way */ const e = Math.max(0, gone[g] - m.t), d = cheb(m.x, m.y, p.x, p.y), f = d ? Math.min(1, e / d) : 0; m.x = Math.round(m.x + (p.x - m.x) * f); m.y = Math.round(m.y + (p.y - m.y) * f); m.t = Math.max(m.t, gone[g]) + W.turn; }
          else { gone[g] = m.a; const d = cheb(m.x, m.y, p.x, p.y); if (d > reach) { m.x = p.x - reach * Math.sign(p.x - m.x); m.y = p.y - reach * Math.sign(p.y - m.y); } m.t = m.a + rnd() * 2 * W.react; }
          m.first = false; pickGoal(m); }
        out.push(gone);
      }
      return out;
    }
    /* best place to wait for the next wave: most tiles that are nearer to me than to anybody else */
    function mid(S, base, reach) {
      const F = S.F, N = F.w * F.h, rd = new Uint8Array(N).fill(60); let b = null; for (const o of S.others) for (let j = 0; j < N; j++) { const d = cheb(F.x0 + j % F.w, F.y0 + (j / F.w | 0), o.x, o.y); if (d < rd[j]) rd[j] = d; }
      for (let j = 0; j < N; j++) { if (!F.free[j] || base[j] > (W.mid ? 5 : 40)) continue; const a = F.x0 + j % F.w, c = F.y0 + (j / F.w | 0); let s = 0; if (!W.mid) { s = -cheb(a, c, F.x0 + (F.w - 1) / 2, F.y0 + (F.h - 1) / 2) - base[j] * 0.01; for (const o of S.others) { const d = cheb(a, c, o.x, o.y); if (d < 5) s -= (5 - d) * 0.5; } if (!b || s > b.s) b = { s, x: a, y: c }; continue; } for (let q = (j & 1); q < N; q += 2) { if (F.base && !F.base[q]) continue; const d = cheb(F.x0 + q % F.w, F.y0 + (q / F.w | 0), a, c); s += (d < rd[q] ? 1 : d === rd[q] ? 0.5 : 0) / (3 + d); } s -= base[j] * 0.05; if (!b || s > b.s) b = { s, x: a, y: c }; }
      return b ? { x: b.x, y: b.y, route: [[b.x, b.y]], ids: [], odds: [], value: 0, wait: true } : null;
    }
    /* S: {F, me:{x,y}, pawns:[{id,x,y}], others:[{x,y,path,still}], need, keep:[x,y], reach} -> {x,y,route,ids,odds,value}; still = steps he has not moved */
    function plan(S) {
      const F = S.F, reach = S.reach === 0 ? 0 : 1, cx = F.x0 + (F.w - 1) / 2, cy = F.y0 + (F.h - 1) / 2, base = bfs(F, S.me.x, S.me.y); sd = 77;
      if (!S.pawns.length) return mid(S, base, reach);
      const G = S.gone || rivals(S, reach), DD = new Map([[S.me.x + ',' + S.me.y, base]]), dist = (x, y) => { const k = x + ',' + y; let d = DD.get(k); if (!d) DD.set(k, d = bfs(F, x, y)); return d; };
      const memo = new Map(), chance = (i, t) => { const k = i * 64 + Math.min(63, t); let c = memo.get(k); if (c === undefined) { c = 0; const u = 0.5 + W.blur * Math.min(6, t); for (const g of G) { const d = g[i] - t; c += d > u ? 1 : d < -u ? 0 : 0.5 + d / u * 0.5 * (W.blur > 0); } c = (c + 0.3) / (G.length + 0.6); memo.set(k, c); } return c; }; /* same check = 50/50 */
      const need = S.need > 0 ? S.need : 99; let beam = [{ x: S.me.x, y: S.me.y, t: 0, v: 0, got: 0, m: 0, r: [], ids: [], odds: [] }], best = null;
      for (let depth = 0; depth < Math.min(W.deep, S.pawns.length); depth++) {
        const nx = [];
        for (const n of beam) { if (n.got >= need) continue; const D = dist(n.x, n.y);
          const c = S.pawns.map((p, i) => [i, cheb(n.x, n.y, p.x, p.y)]).filter(q => !(n.m >> q[0] & 1)).sort((a, b) => a[1] - b[1]).slice(0, 8);
          for (const [i] of c) { const p = S.pawns[i], T = []; for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) { const d = at(F, D, p.x + a, p.y + b); if (d < INF) T.push([p.x + a, p.y + b, d]); } if (!T.length) continue;
            const lo = Math.min(...T.map(q => q[2])); for (const [x, y, d] of T) { if (d > lo + 1) continue; const t = n.t + d, q = chance(i, t), v = n.v + q * Math.pow(W.disc, t); nx.push({ x, y, t, v, got: n.got + q, m: n.m | 1 << i, i, q, p: n }); } } }
        if (!nx.length) break; for (const n of nx) { const f = n.p.f || n; n.f = f; n.s = n.v - W.edge * cheb(n.x, n.y, cx, cy) + (S.keep && f.x === S.keep[0] && f.y === S.keep[1] ? 0.02 : 0); } nx.sort((a, b) => b.s - a.s); const seen = new Set(); beam = [];
        for (const n of nx) { const k = n.m + ':' + n.x + ',' + n.y; if (seen.has(k)) continue; seen.add(k); beam.push(n); if (beam.length >= W.wide) break; }
        if (!best || beam[0].s > best.s) best = beam[0];
      }
      if (!best || best.v < W.hope) return mid(S, base, reach); /* nothing left to win: get ready for the next wave */ const R = []; for (let n = best; n.p; n = n.p) R.unshift(n); let k = 0; while (k < R.length - 1 && R[k].x === S.me.x && R[k].y === S.me.y) k++; /* already standing there: go on to the next stop */
      return { x: R[k].x, y: R[k].y, route: R.map(n => [n.x, n.y]), ids: R.map(n => S.pawns[n.i].id), odds: R.map(n => n.q), value: best.v };
    }
    return { plan, bfs, at, cheb, rivals, aim, cost, W, INF };
  })();
  const LS = k => { try { return JSON.parse(localStorage.getItem('__ghk_pion_' + k)); } catch (e) { return null; } };
  const SLS = (k, v) => { try { localStorage.setItem('__ghk_pion_' + k, JSON.stringify(v)); return true; } catch (e) { msg = 'opslag vol: niet bewaard'; return false; } };
  const RID = () => window.Room && Room.id, now = () => Date.now();
  let on = false, room = null, msg = '', timer = null, wakeT = null, drawing = false, picking = false, drawNo = 0, S = null;
  const fresh = () => ({ U: {}, P: {}, sentAt: 0, sent: '', plan: null, got: 0, seen: 0, others: 0, waves: 0, ms: 0, err: 0, clickAt: 0, clicks: 0 }); S = fresh();

  /* ---- field and pawn types, kept per room ---- */
  const boxes = () => (LS('vakken') || {})[RID()] || [], types = () => (LS('types') || {})[RID()] || [];
  const put = (k, v) => { const o = LS(k) || {}; if (v && v.length) o[RID()] = v; else delete o[RID()]; const r = SLS(k, o); cache.key = ''; return r; };
  const cache = { key: '', F: null };
  const STAND = { naast: ['Ernaast', 'pakt door ernaast te staan'], op: ['Erop', 'pakt door op de pion te staan'], klik: ['Ernaast + klik', 'gaat ernaast staan en klikt de pion aan'] };
  const mode = () => { const m = (LS('standen') || {})[RID()]; return STAND[m] ? m : 'naast'; }, reach = () => mode() === 'op' ? 0 : 1; /* kept per room */
  function field() {
    const b = boxes(); if (!b.length) return null; const key = RID() + JSON.stringify(b); if (cache.key === key) return cache.F;
    const x0 = Math.min(...b.map(q => q[0])), y0 = Math.min(...b.map(q => q[1])), x1 = Math.max(...b.map(q => q[2])), y1 = Math.max(...b.map(q => q[3]));
    const F = { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; F.base = new Uint8Array(F.w * F.h); const plan = String(Room.floorPlan || '').split(/\r\n|\r|\n/);
    for (const [a, c, d, e] of b) for (let x = a; x <= d; x++) for (let y = c; y <= e; y++) { const row = plan[y]; if (row && (row[x] === undefined || row[x] === 'x')) continue; F.base[(y - y0) * F.w + x - x0] = 1; } /* no floor there = not walkable */
    F.free = F.base; cache.key = key; cache.F = F; return F;
  }
  const inF = (F, x, y) => x >= F.x0 && y >= F.y0 && x < F.x0 + F.w && y < F.y0 + F.h && !!F.base[(y - F.y0) * F.w + x - F.x0];

  /* ---- room state ---- */
  const ses = () => { try { return window.RoomEngine._roomSessionManager.getSession(RID()); } catch (e) { return null; } };
  const myIndex = () => { const s = ses(); return s ? s.ownRoomIndex : -1; };
  const spot = i => { try { const l = window.RoomEngine.getRoomObject(RID(), i, 100).getLocation(); return { x: Math.round(l.x), y: Math.round(l.y) }; } catch (e) { return null; } };
  function load() {
    S = fresh(); room = RID(); const ty = types();
    for (let i = 0; i < 300; i++) { const q = spot(i); if (q) S.U[i] = { x: q.x, y: q.y, nx: q.x, ny: q.y, t: 0, mt: now(), path: [[q.x, q.y]] }; }
    for (const i of Object.values(Room.floorItems || {})) if (ty.includes(+i.typeId)) S.P[i.id] = { id: +i.id, x: i.x, y: i.y };
  }
  function pawns(F) { return Object.values(S.P).filter(p => inF(F, p.x, p.y)); }
  function usable(F, m) { /* a pawn that stays while we stand next to it (> 1.3 s, the game checks every 0.5 s) does not count for us now: leave it alone for 4 s */
    const t = now(); return pawns(F).filter(p => { if (p.skip > t) return false; if (dist(m.x, m.y, p.x, p.y) > reach()) { p.near = 0; return true; } if (!p.near) p.near = t; if (t - p.near > 1300) { p.near = 0; p.skip = t + 4000; return false; } return true; }); }
  function me() { const u = S.U[myIndex()]; return u ? { x: u.nx, y: u.ny, u } : null; }
  const dist = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));

  function moved(id, x, y, F) { /* a pawn appeared, or left the field = taken */
    const p = S.P[id]; if (!p) return false; const was = inF(F, p.x, p.y), is = inF(F, x, y), ox = p.x, oy = p.y; p.x = x; p.y = y;
    if (!was && is) S.seen++;
    if (x !== ox || y !== oy) { p.near = 0; p.skip = 0; p.clicked = 0; }
    if (was && !is) { const m = me(), idx = myIndex(); if (m) { const mine = dist(m.x, m.y, ox, oy) <= reach(), rival = Object.entries(S.U).some(([i, u]) => +i !== idx && inF(F, u.nx, u.ny) && dist(u.nx, u.ny, ox, oy) <= reach()); if (mine) S.got += rival ? 0.5 : 1; else S.others++; } } /* two next to it: nobody can see who got it, count half */
    return true;
  }
  const wake = ms => { if (!on) return; clearTimeout(wakeT); wakeT = setTimeout(decide, ms); }; /* bundles arrive together: decide once, right after them */

  function decide() {
    if (!on) return; if (RID() !== room) { stop(); msg = 'andere kamer: zet hem daar opnieuw aan'; return; }
    try {
      const F = field(), m = me(); if (!F || !m) return;
      if (!inF(F, m.x, m.y)) { S.plan = null; msg = 'wacht: je staat niet in het veld'; return; } msg = '';
      const goal = +LS('doel') || 0; if (goal && Math.floor(S.got) >= goal) { S.plan = null; msg = 'doel gehaald'; return; }
      const idx = myIndex(), others = [], free = F.base.slice();
      for (const [i, u] of Object.entries(S.U)) { if (+i === idx || !inF(F, u.nx, u.ny)) continue; const still = Math.max(0, (now() - u.mt) / 500 - 1), walking = still < 1; others.push({ x: u.nx, y: u.ny, path: u.path, still }); if (!walking) free[(u.ny - F.y0) * F.w + u.nx - F.x0] = 0; } /* standing people block a tile */
      const a = performance.now(), r = CORE.plan({ F: Object.assign({}, F, { free }), me: m, pawns: usable(F, m), others, need: goal ? goal - S.got : 0, reach: reach(), keep: S.plan && [S.plan.x, S.plan.y] }); S.ms = performance.now() - a; S.plan = r;
      if (mode() === 'klik') click(F, m);
      if (!r || (r.x === m.x && r.y === m.y)) return;
      const key = r.x + ',' + r.y, t = now(), stuck = t - Math.max(S.sentAt, m.u.t) > 900; /* clicked but not walking: click again */
      if (key === S.sent && !stuck) return; const left = 120 - (t - S.sentAt); if (left > 0) { wake(left); return; } /* packet limit 85 ms */
      S.sent = key; S.sentAt = t; window.sendPacket('OUT', moveId(), '{i:' + r.x + '}{i:' + r.y + '}');
    } catch (e) { S.err++; msg = 'fout: ' + e.message; }
  }
  function click(F, m) { /* mode 'klik': every pawn within reach, at once and again every 300 ms until it is gone; one packet per 90 ms */
    const t = now(); if (t - S.clickAt < 90) { wake(90); return; } const c = usable(F, m).filter(p => dist(m.x, m.y, p.x, p.y) <= 1 && t - (p.clicked || 0) > 300).sort((a, b) => (a.clicked || 0) - (b.clicked || 0)); if (!c.length) return;
    c[0].clicked = S.clickAt = t; S.clicks++; window.sendPacket('OUT', 355, '{i:' + c[0].id + '}'); if (c.length > 1) wake(95);
  }
  let _mv = 0; const moveId = () => { if (!_mv) for (const k of Object.keys(window.PKT.OUT)) if (window.shortName(window.PKT.OUT[k], 'OUT') === 'MoveAvatar') _mv = +k; return _mv; };

  /* ---- packets ---- */
  const hear = (name, fn) => { if (typeof window.onPacket === 'function') window.onPacket(name, p => { if (!on || p.direction !== 'IN') return; try { fn(window.makeReader(p.raw), p); } catch (e) { S.err++; } }); };
  hear('UserUpdate', r => { let c = r.int(), mine = false; const t = now(), idx = myIndex(); while (c-- > 0) { const i = r.int(), x = r.int(), y = r.int(); r.str(); r.int(); r.int(); const m = /\/mv (\d+),(\d+)/.exec(r.str()); const nx = m ? +m[1] : x, ny = m ? +m[2] : y, o = S.U[i] || { path: [], mt: t }; if (o.nx !== nx || o.ny !== ny) { o.mt = t; o.path.push([nx, ny]); if (o.path.length > 6) o.path.shift(); } S.U[i] = { x, y, nx, ny, t, mt: o.mt, path: o.path }; if (i === idx) mine = true; } wake(mine ? 5 : 25); });
  hear('SlideObjectBundle', r => { const F = field(); if (!F) return; let c = r.int(), hit = false; while (c-- > 0) { if (r.int() !== 1) break; r.int(); r.int(); const x = r.int(), y = r.int(); r.str(); r.str(); const id = r.int(); r.int(); r.int(); hit = moved(id, x, y, F) || hit; } if (hit) wake(10); });
  const upd = r => { const F = field(); if (!F) return; const id = r.int(), ty = r.int(), x = r.int(), y = r.int(); if (!types().includes(ty)) return; if (!S.P[id]) S.P[id] = { id, x: -99, y: -99 }; moved(id, x, y, F); wake(10); };
  hear('ObjectUpdate', upd); hear('ObjectAdd', upd);
  hear('ObjectRemove', r => { const F = field(), id = +r.str(); if (F && S.P[id]) { moved(id, -99, -99, F); delete S.P[id]; wake(10); } });
  hear('UserRemove', r => { delete S.U[+r.str()]; });
  if (typeof window.onPacket === 'function') window.onPacket('UseFurniture', p => { /* choosing pawns: a double click switches that type on or off and is not sent */
    if (!picking || p.direction !== 'OUT') return; const r = window.makeReader(p.raw), it = r && Room.floorItems && Room.floorItems[r.int()]; if (!it) return; window._pendingBlockOutgoing = true;
    const ty = types(), t = +it.typeId, i = ty.indexOf(t); if (i >= 0) ty.splice(i, 1); else ty.push(t); put('types', ty); const n = LS('namen') || {}; n[t] = it.furniName || it.classname || 'type ' + t; SLS('namen', n); if (on) load(); render();
  });

  function start() {
    stop(); if (!RID()) { msg = 'ga eerst een kamer in'; return false; }
    if (!RID()) { msg = 'ga eerst een kamer in'; return false; }
    if (!field()) { msg = 'teken eerst het veld'; return false; } if (!types().length) { msg = 'kies eerst de pionnen'; return false; }
    load(); on = true; msg = ''; timer = setInterval(decide, 250); OV.start(); decide(); return true;
  }
  function stop() { on = false; clearInterval(timer); clearTimeout(wakeT); if (S) S.plan = null; }

  /* ---- overlay: field, pawns, route; tile -> screen is fitted on furni screen positions (method of the LMS-bot) ---- */
  const OV = (function () {
    let cv = null, fit = null, fitT = 0, refs = [];
    const canvas = () => { let b = null, a = 0; for (const c of document.querySelectorAll('canvas')) { if (c === cv) continue; const r = c.getBoundingClientRect(); if (r.width * r.height > a) { a = r.width * r.height; b = r; } } return b; };
    const solve = Q => { const n = Q.length; if (n < 2) return null; const m = [0, 1, 2, 3].map(k => Q.reduce((s, p) => s + p[k], 0) / n); let u = 0, d = 0; for (const p of Q) { u += (p[0] - m[0]) * (p[2] - m[2]) + (p[1] - m[1]) * (p[3] - m[3]); d += (p[0] - m[0]) ** 2 + (p[1] - m[1]) ** 2; } if (!d) return null; const s = u / d; return { s, tx: m[2] - s * m[0], ty: m[3] - s * m[1] }; };
    const err = (f, p) => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]);
    function measure(list) { const E = window.RoomEngine, c = canvas(); if (!E || !c || typeof E.getRoomObjectScreenLocation !== 'function') return []; const dpr = window.devicePixelRatio || 1, rid = (E.activeRoomId != null && E.activeRoomId !== -1) ? E.activeRoomId : RID(), P = [];
      for (const r of list) { let q = null; try { q = E.getRoomObjectScreenLocation(rid, r[1], r[0], 1); } catch (e) { } if (q && isFinite(q.x) && isFinite(q.y)) P.push([r[2], r[3], c.left + q.x / dpr, c.top + q.y / dpr, r]); } return P; }
    function full() { const its = Object.values(Room.floorItems || {}).filter(i => !S.P[i.id]), st = Math.max(1, Math.floor(its.length / 120)), L = []; for (let i = 0; i < its.length; i += st) { const it = its[i], z = +it.z || 0; L.push([10, it.id, (it.x - it.y) * 32, (it.x + it.y) * 16 - z * 32]); }
      const P = measure(L); let f = solve(P); for (const lim of [23, 3]) { if (!f) break; const g = f; f = solve(P.filter(p => err(g, p) < lim)) || f; } if (f) refs = P.filter(p => err(f, p) < 3).slice(0, 12).map(p => p[4]); return f; }
    const busy = () => drawing || picking || on;
    function draw() {
      if (!cv) return; if (!busy()) { cv.remove(); cv = null; return; } requestAnimationFrame(draw);
      if (!fit || now() - fitT > 2000) { fit = full() || fit; fitT = now(); } else fit = solve(measure(refs)) || fit;
      if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; } const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); const F = field(); if (!fit) return;
      const pt = (x, y) => [fit.s * (x - y) * 32 + fit.tx, fit.s * (x + y) * 16 + fit.ty];
      const tile = (x, y, fill, line) => { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const q = pt(x + a, y + b); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fillStyle = fill; g.fill(); if (line) { g.strokeStyle = line; g.lineWidth = 1.5; g.stroke(); } };
      if (drawing && F) for (let x = F.x0; x < F.x0 + F.w; x++) for (let y = F.y0; y < F.y0 + F.h; y++) if (inF(F, x, y)) tile(x, y, 'rgba(74,222,128,.28)', 'rgba(74,222,128,.9)');
      if (picking) { const ty = types(); for (const i of Object.values(Room.floorItems || {})) if (ty.includes(+i.typeId)) tile(i.x, i.y, 'rgba(250,204,21,.5)', '#facc15'); }
      if (on && F) { const r = S.plan, ids = r ? r.ids : []; for (const p of pawns(F)) tile(p.x, p.y, ids.includes(p.id) ? 'rgba(250,204,21,.6)' : 'rgba(250,204,21,.18)', ids.includes(p.id) ? '#facc15' : null);
        const m = me(); if (r && m) { g.strokeStyle = '#38bdf8'; g.lineWidth = 3; g.beginPath(); let q = pt(m.x, m.y); g.moveTo(q[0], q[1]); for (const [x, y] of r.route) { q = pt(x, y); g.lineTo(q[0], q[1]); } g.stroke(); tile(r.x, r.y, 'rgba(56,189,248,.5)', '#38bdf8'); g.font = '700 12px system-ui'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = '#000'; r.ids.forEach((id, i) => { const p = S.P[id]; if (!p) return; const c = pt(p.x, p.y), o = Math.round(100 * r.odds[i]) + '%'; g.fillStyle = r.odds[i] > .7 ? '#4ade80' : r.odds[i] > .35 ? '#fb923c' : '#f87171'; g.strokeText(o, c[0], c[1] - 14); g.fillText(o, c[0], c[1] - 14); }); } }
    }
    return { start() { if (cv) return; cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; document.body.appendChild(cv); fit = null; draw(); }, fit: () => fit };
  })();
  function drawStart() {
    const R = window.RoomEngine; if (!R) { msg = 'kamer niet gevonden'; drawing = false; return; } const mgr = R.areaSelectionManager(); if (mgr.areaSelectionState !== 0) try { mgr.deactivate(); } catch (e) { }
    const mine = ++drawNo; mgr.activate((x, y, w, h) => { if (mine !== drawNo || !drawing || !(w && h)) return; drawNo++; const b = boxes(); b.push([x, y, x + w - 1, y + h - 1]); put('vakken', b); render(); setTimeout(() => { if (drawing) drawStart(); }, 60); }); mgr.startSelecting();
  }
  function drawStop() { drawing = false; drawNo++; try { const m = window.RoomEngine.areaSelectionManager(); if (m.areaSelectionState !== 0) m.deactivate(); } catch (e) { } }

  /* ---- panel ---- */
  let render = () => { };
  function panel() {
    const css = document.createElement('style'); css.textContent = [
      '#__pion{position:fixed;top:16px;right:250px;width:262px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:var(--ghk-tekst,#eceefb);background:var(--ghk-venster,#12131a);border:1px solid var(--ghk-rand,#23252f);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.6);overflow:hidden}#__pion *{box-sizing:border-box}',
      '#__pion_h{display:flex;padding:11px 13px;background:var(--ghk-kop,#0a0b10);cursor:move;font-weight:700}#__pion_h span:first-child{flex:1}#__pion_x{cursor:pointer;opacity:.6}#__pion_x:hover{opacity:1}',
      '#__pion .b{padding:10px 12px 12px}#__pion .c{display:flex;align-items:center;gap:6px;background:var(--ghk-vak,#1c1e2a);border:1px solid var(--ghk-rand,#23252f);border-radius:10px;padding:8px 9px;margin-bottom:6px}#__pion .c div{flex:1;min-width:0}#__pion .c small{display:block;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '#__pion button{border:1px solid var(--ghk-rand,#23252f);background:transparent;color:inherit;border-radius:8px;padding:6px 9px;font:700 11px system-ui;cursor:pointer}#__pion button:hover{border-color:var(--ghk-accent,#6c7cff)}#__pion button.on{background:var(--ghk-accent,#6c7cff);color:#0a0b10}',
      '#__pion .m{display:grid;grid-template-columns:1fr 1fr 1.5fr;gap:5px;margin-bottom:6px}#__pion .m button{padding:8px 4px}',
      '#__pion input{width:52px;background:transparent;border:1px solid var(--ghk-rand,#23252f);border-radius:7px;color:inherit;padding:6px 7px;font:12px system-ui;user-select:text}#__pion #__pion_go{width:100%;padding:11px;border:0;border-radius:10px;font-size:12px;background:#4ade80;color:#0b1a10}#__pion #__pion_go.on{background:#ef6a6a}#__pion_s{margin-top:8px;line-height:1.5}#__pion_i{opacity:.65;font-size:11px;line-height:1.4}'].join('');
    document.head.appendChild(css); const el = document.createElement('div'); el.id = '__pion';
    el.innerHTML = '<div id="__pion_h"><span>Fairyhunt</span><span id="__pion_x">&times;</span></div><div class="b"><div class="m">' + Object.keys(STAND).map(k => '<button data-m="' + k + '" title="' + STAND[k][1] + '">' + STAND[k][0] + '</button>').join('') + '</div><div class="c"><div><b>Veld</b><small id="__pion_v"></small></div><button id="__pion_vt"></button><button id="__pion_vw">Wis</button></div><div class="c"><div><b>Pionnen</b><small id="__pion_t"></small></div><button id="__pion_tk"></button><button id="__pion_tw">Wis</button></div><div class="c"><div><b>Doel deze ronde</b><small>leeg = blijf pakken</small></div><input id="__pion_d" inputmode="numeric"></div><button id="__pion_go"></button><div id="__pion_s"></div><div id="__pion_i"></div></div>';
    document.body.appendChild(el); const $ = q => el.querySelector(q); if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('#__pion_h'), '__ghk_pion_pos', e => e.target.id === '__pion_x');
    render = () => {
      const F = RID() && field(), ty = RID() ? types() : [], n = LS('namen') || {}; $('#__pion_v').textContent = F ? F.base.reduce((a, b) => a + b, 0) + ' tegels' : 'nog niet getekend'; $('#__pion_t').textContent = ty.length ? ty.map(t => n[t] || t).join(', ') : 'nog niet gekozen';
      el.querySelectorAll('[data-m]').forEach(b => { b.className = b.dataset.m === mode() ? 'on' : ''; }); $('#__pion_vt').textContent = drawing ? 'Klaar' : 'Tekenen'; $('#__pion_vt').className = drawing ? 'on' : ''; $('#__pion_tk').textContent = picking ? 'Klaar' : 'Kiezen'; $('#__pion_tk').className = picking ? 'on' : ''; $('#__pion_go').textContent = on ? 'Stop' : 'Start'; $('#__pion_go').className = on ? 'on' : '';
      $('#__pion_s').textContent = msg || (on ? 'gepakt ' + S.got + ' \u00b7 anderen ' + S.others + ' \u00b7 in veld ' + (F ? pawns(F).length : 0) : '');
      $('#__pion_i').textContent = drawing ? 'Sleep een of meer vakken over het veld.' : picking ? 'Dubbelklik een pion. Nog eens = weg.' : ''; };
    el.querySelector('.m').onclick = e => { const b = e.target.closest('[data-m]'); if (!b || !RID()) return; const o = LS('standen') || {}; o[RID()] = b.dataset.m; SLS('standen', o); for (const p of Object.values(S.P)) { p.near = 0; p.skip = 0; } decide(); render(); };
    $('#__pion_x').onclick = () => { el.style.display = 'none'; if (drawing) drawStop(); picking = false; render(); };
    $('#__pion_vt').onclick = () => { if (drawing) drawStop(); else if (RID()) { drawing = true; OV.start(); drawStart(); } render(); }; $('#__pion_tk').onclick = () => { picking = !picking; if (picking) OV.start(); render(); };
    $('#__pion_vw').onclick = () => { stop(); put('vakken', []); render(); }; $('#__pion_tw').onclick = () => { stop(); put('types', []); render(); }; $('#__pion_go').onclick = () => { on ? stop() : start(); render(); };
    const d = $('#__pion_d'); d.value = LS('doel') || ''; d.onchange = () => { const v = Math.max(0, parseInt(d.value, 10) || 0); d.value = v || ''; SLS('doel', v); S.got = 0; decide(); render(); }; ['keydown', 'keyup', 'keypress'].forEach(k => d.addEventListener(k, e => e.stopPropagation()));
    setInterval(() => { if (on || el.style.display !== 'none') render(); }, 400); render();
  }
  window.__PION_BOT = { start, stop, set: (b, t) => { if (b) put('vakken', b); if (t) put('types', t); render(); }, info: () => ({ on, msg, mode: mode(), clicks: S.clicks, got: S.got, others: S.others, seen: S.seen, ms: S.ms, err: S.err, plan: S.plan, me: me(), pawns: field() ? pawns(field()).length : 0, fit: OV.fit() }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

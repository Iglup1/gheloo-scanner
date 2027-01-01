/* Biljard: aim help and auto player for Leet's Billiards window (gamepad button).
   The game runs its whole physics in the client with a fixed 1 ms step, so the same formulas give the exact result of a shot beforehand.
   Shots go through the window's own power bar handler: the game itself plays and sends them. */
(function () {
  /* CORE is also turned into a worker by its source text: keep it free of outside references. */
  const CORE_SRC = function () {
    const W = 800, H = 400, R = 10.2, HEAD = 200, DT = .001, SPIN = 1.25;
    const POCKETS = [-4, 404].flatMap(y => [{ x: -4, y, r: 23 }, { x: 400, y: y < 0 ? -12 : 412, r: 20 }, { x: 804, y, r: 23 }]);
    const CUSHIONS = [[34, 0, 375, 0], [34, 0, 14, -15], [375, 0, 381, -24], [0, 34, 0, 200], [0, 34, -15, 14]].flatMap(([a, b, c, d]) =>
      [false, true].flatMap(fx => [false, true].map(fy => { const X = v => fx ? W - v : v, Y = v => fy ? H - v : v; return [X(a), Y(b), X(c), Y(d)]; })));
    const group = id => id < 8 ? 'solid' : 'stripe';
    const moving = b => !b.potted && !!(b.vx || b.vy || b.rx || b.ry);
    const free = (balls, p, id = 0) => p.x >= R && p.x <= 789.8 && p.y >= R && p.y <= 389.8 && balls.every(b => b.potted || b.id === id || 20.9 < Math.hypot(b.x - p.x, b.y - p.y));

    /* --- physics: same operations in the same order as the client, otherwise results drift apart --- */
    function strike(b, { angle, power, side, top }) {
      const v = 90 + 2480 * Math.pow(power, 1.5);
      b.vx = v * Math.cos(angle); b.vy = v * Math.sin(angle); b.rx = b.vx * top * SPIN; b.ry = b.vy * top * SPIN; b.side = -v * side * SPIN;
    }
    function roll(b) {
      const sx = b.vx - b.rx, sy = b.vy - b.ry, s = Math.hypot(sx, sy);
      if (2.45 < s) { const n = 700 * DT / s; b.vx -= n * sx; b.vy -= n * sy; b.rx += 2.5 * n * sx; b.ry += 2.5 * n * sy; }
      else { const x = (5 * b.vx + 2 * b.rx) / 7, y = (5 * b.vy + 2 * b.ry) / 7, v = Math.hypot(x, y), n = .091 < v ? 1 - .091 / v : 0; b.vx = b.rx = x * n; b.vy = b.ry = y * n; }
      b.side = moving(b) ? Math.sign(b.side) * Math.max(0, Math.abs(b.side) - 570 * DT) : 0;
      b.x += b.vx * DT; b.y += b.vy * DT;
    }
    function collide(a, b, res) {
      let dx = b.x - a.x, dy = b.y - a.y; const over = 40.8 * R - dx * dx - dy * dy; if (over <= 0) return;
      const vx = b.vx - a.vx, vy = b.vy - a.vy; let d = dx * vx + dy * vy; if (0 <= d) return;
      const vv = vx * vx + vy * vy; d = Math.min(DT, (d + Math.sqrt(d * d + vv * over)) / vv);
      a.x -= a.vx * d; a.y -= a.vy * d; b.x -= b.vx * d; b.y -= b.vy * d;
      dx = b.x - a.x; dy = b.y - a.y; const l = Math.hypot(dx, dy); dx /= l; dy /= l;
      const c = 1.95 * Math.min(0, dx * vx + dy * vy) / 2;
      a.vx += c * dx; a.vy += c * dy; b.vx -= c * dx; b.vy -= c * dy;
      if (a.id === 0 && !res.first) res.first = b.id;
      if (res.log) res.log.push(['hit', a.id, b.id]);
    }
    function cushion(b, [x1, y1, x2, y2], res) {
      const o = Math.max(0, Math.min(1, ((b.x - x1) * (x2 - x1) + (b.y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)));
      let nx = b.x - x1 - o * (x2 - x1), ny = b.y - y1 - o * (y2 - y1); const d = Math.hypot(nx, ny); if (d >= R || !d) return;
      let n = -(b.vx * (nx /= d) + b.vy * (ny /= d)); if (n <= 0) return;
      let i = .18 * 1.76 * n, f = b.vy * nx - b.vx * ny; n = .76 * n;
      f -= i = Math.max(-i, Math.min(i, 2 * (.35 * f - b.side) / 7));
      b.side += 2.5 * i; b.x += nx * (R - d); b.y += ny * (R - d);
      b.vx = n * nx - f * ny; b.vy = n * ny + f * nx; b.rx = n * nx / 2 - f * ny; b.ry = n * ny / 2 + f * nx;
      if (res.first) res.cushion = true;
      if (res.log) res.log.push(['rail', b.id, b.x, b.y]);
    }
    function edge(b, res) {
      if (b.x > R && b.x < 789.8 && b.y > R && b.y < 389.8) return;
      if (b.x < -10.2 || 810.2 < b.x || b.y < -10.2 || 410.2 < b.y || POCKETS.some(p => Math.hypot(b.x - p.x, b.y - p.y) < p.r)) { b.potted = true; b.vx = b.vy = b.rx = b.ry = b.side = 0; res.potted.push(b.id); if (res.log) res.log.push(['pot', b.id]); }
      else for (const c of CUSHIONS) cushion(b, c, res);
    }
    function step(balls, res) {
      const m = balls.filter(moving); for (const b of m) roll(b);
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i];
        for (let k = i + 1; k < balls.length && !a.potted; k++) { const b = balls[k]; if (!b.potted && Math.abs(a.x - b.x) < 20.4 && (moving(a) || moving(b))) collide(a, b, res); }
        if (moving(a)) edge(a, res);
      }
      return m.length > 0;
    }
    /* legal: stop early (null) when the first ball hit is not allowed. trace: paths for drawing. */
    function simulate(balls, shot, cue, legal, trace, log) {
      const bs = balls.map(b => ({ ...b })), res = { first: 0, potted: [], cushion: false }; if (log) res.log = []; Object.assign(bs[0], { x: cue.x, y: cue.y }); strike(bs[0], shot);
      let n = 0, checked = !legal;
      if (trace) for (const b of bs) if (!b.potted) trace[b.id] = [[b.x, b.y]];
      while (step(bs, res)) {
        if (!checked && res.first) { if (!legal.includes(res.first)) return null; checked = true; }
        if (trace && ++n % 8 === 0) for (const b of bs) { const t = trace[b.id]; if (!t) continue; const l = t[t.length - 1]; if (Math.hypot(l[0] - b.x, l[1] - b.y) > 2) t.push([b.x, b.y]); }
      }
      return { ...res, balls: bs };
    }

    /* --- rules --- */
    const left = (s, who) => s.balls.filter(b => b.id && b.id !== 8 && !b.potted && group(b.id) === s.groups[who]).map(b => b.id);
    function targets(s) {
      const all = s.balls.filter(b => b.id && !b.potted).map(b => b.id); if (s.isBreak) return all;
      if (s.groups[s.turn]) { const l = left(s, s.turn); return l.length ? l : [8]; }
      return all.filter(i => i !== 8);
    }
    function judge(s, r) {
      const own = r.potted.filter(i => i && i !== 8); let foul = null;
      if (r.potted.includes(0)) foul = 'scratch'; else if (!r.first) foul = 'miss'; else if (!s.targets.includes(r.first)) foul = 'wrong'; else if (!(s.isBreak || r.cushion || r.potted.length)) foul = 'rail';
      const g = s.groups[s.turn] != null ? s.groups[s.turn] : foul || s.isBreak || !own.length ? null : group(own[0]);
      const keeps = !foul && own.some(i => !g || group(i) === g); let winner = null;
      if (r.potted.includes(8) && !s.isBreak) winner = !foul && s.targets.includes(8) ? s.turn : 1 - s.turn;
      return { foul, group: g, keeps, winner };
    }
    function spot(balls, id, x) { while (!free(balls, { x, y: 200 }, id)) x = x < 788.8 ? x + 1 : R; Object.assign(balls[id], { x, y: 200, potted: false }); }
    function after(s, r, j) {
      const n = { balls: r.balls, turn: s.turn, groups: [...s.groups], isBreak: false, ballInHand: !!j.foul, winner: j.winner };
      if (j.group) { n.groups[s.turn] = j.group; n.groups[1 - s.turn] = j.group === 'solid' ? 'stripe' : 'solid'; }
      if (s.isBreak && r.potted.includes(8)) spot(n.balls, 8, 600);
      if (r.potted.includes(0)) spot(n.balls, 0, HEAD);
      if (j.winner === null && !j.keeps) n.turn = 1 - s.turn;
      n.targets = targets(n); return n;
    }

    /* --- planner --- */
    const dir = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
    function clear(s, a, b, skip) {
      const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy || 1e-9;
      return s.balls.every(q => { if (!q.id || q.potted || q.id === skip) return true; const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l)); return 20.4 <= Math.hypot(a.x + dx * t - q.x, a.y + dy * t - q.y); });
    }
    /* direct pots, best first; score about 0..1 */
    function direct(s) {
      const out = [], cue0 = s.balls[0];
      for (const id of s.targets) for (const p of POCKETS) {
        const b = s.balls[id], a = dir(b, p); if (p.x === 400 && Math.abs(Math.sin(a)) < .45) continue; if (!clear(s, b, p, id)) continue;
        const ghost = { x: b.x - Math.cos(a) * 20.4, y: b.y - Math.sin(a) * 20.4 }, cues = [];
        if (s.ballInHand) for (const d of [60, 110, 170]) for (const o of [0, .35, -.35]) { const c = { x: ghost.x - Math.cos(a + o) * d, y: ghost.y - Math.sin(a + o) * d }; if (free(s.balls, c) && (!s.isBreak || c.x <= HEAD)) cues.push(c); }
        if (!cues.length) cues.push({ x: cue0.x, y: cue0.y });
        for (const c of cues) {
          const ang = dir(c, ghost), cut = Math.cos(ang - a); if (cut < .15 || !clear(s, c, ghost, id)) continue;
          out.push({ cue: c, angle: ang, score: 150 * cut / (Math.hypot(ghost.x - c.x, ghost.y - c.y) + 1.3 * Math.hypot(p.x - b.x, p.y - b.y) + 60) });
        }
      }
      return out.sort((x, y) => y.score - x.score);
    }
    const ease = s => { const d = direct(s); return d.length ? Math.min(1, d[0].score) + .3 * Math.min(1, (d.find(q => Math.abs(q.angle - d[0].angle) > .05) || { score: 0 }).score) : 0; };
    function rate(s, r) {
      const j = judge(s, r), n = after(s, r, j), me = s.turn; let v;
      if (j.winner !== null) v = j.winner === me ? 1000 : -1000;
      else {
        const g = n.groups[me], own = r.potted.filter(i => i && i !== 8 && (!g || group(i) === g)).length, opp = r.potted.filter(i => i && i !== 8).length - own;
        v = 3 * own - 2 * opp + (j.keeps ? 10 + 6 * ease(n) : j.foul ? -30 : -6 * ease(n));
      }
      return { v, j, n };
    }
    /* how special a shot is, from its log; only balls that count for the player give points */
    function style(s, r, j) {
      const g = j.group || s.groups[s.turn], good = id => id && (id === 8 ? j.winner === s.turn : !g || group(id) === g);
      const rails = {}, by = {}, depth = {}, via = {}; let cueRails = 0, touched = 0, pots = 0, points = 0; const names = [];
      const say = (n, p) => { points += p; if (!names.includes(n)) names.push(n); };
      for (const [what, a, b, y] of r.log) {
        if (what === 'rail') { if (POCKETS.some(p => Math.hypot(b - p.x, y - p.y) < 55)) continue; /* pocket jaws are no bank shot */ if (!a) cueRails++; else rails[a] = (rails[a] || 0) + 1; }
        else if (what === 'hit') {
          if (!a) { if (via[b] === undefined) { via[b] = [cueRails, touched]; touched++; } by[b] = 0; if (!depth[b]) depth[b] = 1; }
          else if (!depth[a]) { by[a] = b; depth[a] = (depth[b] || 0) + 1; } else { by[b] = a; if (!depth[b]) depth[b] = depth[a] + 1; }
        } else if (good(a)) {
          pots++; const n = rails[a] || 0, d = depth[a] || 1;
          if (n) say(n > 1 ? 'bal via ' + n + ' banden' : 'bal via band', 6 * Math.min(6, n));
          if (by[a]) { if (d > 2) say('ketting van ' + d, 8 * (d - 1)); else say('combinatie', 6); }
          else if (via[a]) { const [cr, before] = via[a]; if (cr) say(cr > 1 ? 'wit via ' + cr + ' banden' : 'wit via band', 5 * Math.min(8, cr)); if (before) say('carambole', 7 * Math.min(3, before)); }
        }
      }
      if (pots > 1) say(pots === 2 ? 'dubbel' : pots + ' tegelijk', 14 * (pots - 1));
      return { points, names };
    }
    /* trick shots: random directions, powers and spins first, then small changes to the craziest finds; only shots that surely pot */
    function trick(s, ms) {
      const t0 = Date.now(), base = s.balls[0], pool = []; let sims = 0;
      const own = s.balls.filter(b => b.id && !b.potted && s.targets.includes(b.id)).length;
      const go = (shot, cue) => {
        const r = simulate(s.balls, shot, cue, s.targets, null, true); sims++; if (!r) return;
        const e = rate(s, r); if (e.j.winner !== null ? e.j.winner !== s.turn : !e.j.keeps) return;
        const st = style(s, r, e.j); if (st.points < 5) return;
        const total = st.points + (own > 1 || e.v >= 1000 ? .15 * Math.min(30, e.v) : 0);
        if (pool.length < 16 || total > pool[pool.length - 1].total) { pool.push({ shot, cue, e, st, total }); pool.sort((a, b) => b.total - a.total); if (pool.length > 16) pool.pop(); }
      };
      const rnd = k => (Math.random() - .5) * 2 * k;
      while (Date.now() - t0 < ms) {
        if (pool.length > 3 && Date.now() - t0 > ms * .45 && Math.random() < .7) {
          const q = pool[Math.floor(Math.random() * Math.random() * pool.length)], k = Math.pow(10, -1 - 3 * Math.random()); let side = q.shot.side + rnd(k * 3), top = q.shot.top + rnd(k * 3); const l = Math.max(1, Math.hypot(side, top));
          go({ angle: q.shot.angle + rnd(k), power: Math.max(.1, Math.min(1, q.shot.power + rnd(k * 2))), side: side / l, top: top / l }, q.cue); continue;
        }
        let cue = { x: base.x, y: base.y };
        if (s.ballInHand && Math.random() < .8) { cue = { x: 20 + 760 * Math.random(), y: 20 + 360 * Math.random() }; if (!free(s.balls, cue)) continue; }
        const a = Math.random() * 2 * Math.PI, m = Math.random() < .6 ? Math.random() : 0;
        go({ angle: Math.random() * 2 * Math.PI, power: .45 + .55 * Math.random(), side: m * Math.cos(a), top: m * Math.sin(a) }, cue);
      }
      const best = pool[0];
      return best && { shot: best.shot, cue: best.cue, value: best.e.v, keeps: best.e.j.keeps, foul: null, wins: best.e.j.winner === s.turn, trick: best.st.names, points: best.st.points, total: best.total, how: best.st.names.join(' + '), sims, ms: Date.now() - t0 };
    }
    /* --- one big shot: first park the balls at the pockets, then pot all that are left at once --- */
    const near = b => { const d = Math.min(...POCKETS.map(p => Math.hypot(b.x - p.x, b.y - p.y) - p.r)); return .7 * Math.exp(-Math.max(0, d) / 14) + .3 * Math.max(0, 1 - d / 160); };
    /* measured 12-26: all 7 at once is found when they lie at the pockets of one side, not when spread over all six */
    const SIDES = [[0, 1, 2], [3, 4, 5], [0, 3], [2, 5]];
    const parked = (balls, ids) => Math.max(...SIDES.map(side => ids.reduce((t, i) => { const b = balls[i]; if (b.potted) return t; const d = Math.max(0, Math.min(...side.map(k => Math.hypot(b.x - POCKETS[k].x, b.y - POCKETS[k].y) - POCKETS[k].r))); return t + .55 * Math.exp(-d / 16) + .2 * Math.max(0, 1 - d / 160) + .25 * Math.max(0, 1 - d / 800); }, 0)));
    /* random search plus small changes to the best finds; fit gives a number or null, stops at goal */
    function climb(s, ms, fit, goal, seeds) {
      const t0 = Date.now(), base = s.balls[0], pool = [], rnd = k => (Math.random() - .5) * 2 * k; let sims = 0;
      const go = (shot, cue) => { const r = simulate(s.balls, shot, cue, null); sims++; const v = fit(r); if (v === null) return; if (pool.length < 24 || v > pool[pool.length - 1].v) { pool.push({ shot, cue, r, v }); pool.sort((a, b) => b.v - a.v); if (pool.length > 24) pool.pop(); } };
      const place = q => { if (!s.ballInHand) return { x: base.x, y: base.y }; for (let i = 0; i < 60; i++) { const c = q ? q() : { x: 11 + (s.isBreak ? 189 : 778) * Math.random(), y: 11 + 378 * Math.random() }; if (free(s.balls, c) && (!s.isBreak || c.x <= HEAD)) return c; } return { x: base.x, y: base.y }; };
      while (Date.now() - t0 < ms && !(pool.length && pool[0].v >= goal)) {
        if (pool.length > 5 && Date.now() - t0 > ms * .3 && Math.random() < .75) {
          const q = pool[Math.floor(Math.random() * Math.random() * pool.length)], k = Math.pow(10, -1 - 3.5 * Math.random()); let side = q.shot.side + rnd(3 * k), top = q.shot.top + rnd(3 * k); const l = Math.max(1, Math.hypot(side, top));
          go({ angle: q.shot.angle + rnd(k), power: Math.max(.05, Math.min(1, q.shot.power + rnd(2 * k))), side: side / l, top: top / l }, s.ballInHand && Math.random() < .4 ? place(() => ({ x: q.cue.x + rnd(200 * k), y: q.cue.y + rnd(200 * k) })) : q.cue); continue;
        }
        const cue = place(), a = Math.random() * 2 * Math.PI, m = Math.random() < .6 ? Math.random() : 0; let angle = Math.random() * 2 * Math.PI;
        if (seeds.length && Math.random() < .5) { const b = s.balls[seeds[Math.floor(Math.random() * seeds.length)]], d = Math.hypot(b.x - cue.x, b.y - cue.y); angle = dir(cue, b) + rnd(Math.asin(Math.min(1, 20.4 / d))); }
        go({ angle, power: goal > 50 ? .55 + .45 * Math.random() : .05 + .95 * Math.random() ** 1.5, side: m * Math.cos(a), top: m * Math.sin(a) }, cue);
      }
      return { pool, sims };
    }
    /* duo: both turns are ours, so balls can be parked without potting. Otherwise every shot has to pot one ball to keep the turn. */
    function collect(s, ms, duo, tries, finish) {
      const t0 = Date.now(), mine = s.groups[s.turn], G = duo ? s.groups[0] || s.groups[1] ? (left(s, 0).length && s.groups[0] && (!left(s, 1).length || left(s, 0).length >= left(s, 1).length) ? s.groups[0] : s.groups[1]) : null : mine;
      const ids = g => s.balls.filter(b => b.id && b.id !== 8 && !b.potted && group(b.id) === g).map(b => b.id); let sims = 0;
      const out = (q, how, count) => { const e = rate(s, q.r); return { shot: q.shot, cue: q.cue, value: q.v, total: q.v, keeps: e.j.keeps, foul: e.j.foul, wins: e.j.winner === s.turn, how, count, sims, ms: Date.now() - t0 }; };
      const lose = r => r.potted.includes(8) && !s.isBreak;
      if (s.targets.length === 1 && s.targets[0] === 8) return null; /* only the 8 left: normal or trick shot */
      const sets = G ? [G] : ['solid', 'stripe'], may = !mine || !G || mine === G;
      if (may && !s.isBreak) {
        const sizes = sets.map(g => ids(g)), need = Math.min(...sizes.map(l => l.length)); if (need < 2) return null;
        const fit = q => { if (lose(q) || q.potted.includes(0)) return null; let v = 0; for (const l of sizes) { const c = l.filter(i => q.balls[i].potted).length; v = Math.max(v, c + .1 * l.filter(i => !q.balls[i].potted).reduce((t, i) => t + near(q.balls[i]), 0) / l.length + (c === l.length ? 100 : 0)); } if (v >= 100 && !judge(s, q).keeps) return null; return v; };
        const ready = Math.max(...sizes.map(l => (duo ? parked(s.balls, l) : l.reduce((t, i) => t + near(s.balls[i]), 0)) / l.length));
        const c = climb(s, duo ? ready > .72 ? finish : 100 : ms * (ready > .55 ? .75 : ready > .35 ? .5 : .15), fit, 100, sizes.flat()); sims += c.sims; const b = c.pool[0];
        if (b && (b.v >= 100 || tries > 24 && b.v >= need - 1 && judge(s, b.r).keeps)) return out(b, Math.floor(b.v % 100) + ' in 1x', Math.floor(b.v % 100));
      }
      const all = ids('solid').concat(ids('stripe')), pot = (balls, g) => parked(balls, ids(g));
      const fit = q => {
        if (lose(q)) return null; const j = judge(s, q);
        if (duo) { let v = Math.max(...sets.map(g => pot(q.balls, g) - .6 * ids(g).filter(i => q.balls[i].potted).length)); if (j.foul) v += .3; if (G && mine !== G && j.keeps) v -= .3; if (!s.groups[0] && j.group) v -= .4; /* no groups yet = both turns may finish */ return v + .05 * q.potted.length; }
        if (!j.keeps) return null; const n = after(s, q, j), l = n.groups[s.turn]; const e = ease(n), rest = l ? left(n, s.turn) : n.targets; if (!rest.length) return .1;
        return rest.reduce((t, i) => t + near(n.balls[i]), 0) + 1.2 * Math.min(.5, e);
      };
      const c = climb(s, duo ? ms : Math.max(400, ms - (Date.now() - t0)) * .6, fit, 1e9, G ? ids(G) : all); sims += c.sims; if (!c.pool.length) return null;
      let best = c.pool[0];
      if (!duo) { /* does a parked table really give the big shot? try it out for the best ones */
        let top = -1; const l = c.pool.slice(0, 5), share = Math.max(100, (ms - (Date.now() - t0)) / l.length);
        for (const q of l) { const n = after(s, q.r, judge(s, q.r)), rest = n.groups[s.turn] ? left(n, s.turn) : []; if (rest.length < 2) continue;
          const f = climb(n, share, x => x.potted.includes(8) || x.potted.includes(0) ? null : rest.filter(i => x.balls[i].potted).length + (rest.every(i => x.balls[i].potted) && judge(n, x).keeps ? 100 : 0), 100, rest); sims += f.sims;
          const v = (f.pool[0] ? f.pool[0].v : 0) + q.v * .5; if (v > top) { top = v; best = q; } }
        best.v += Math.max(0, top); }
      return out(best, 'ballen klaarleggen', 0);
    }
    const POWERS = [.3, .45, .2, .62, .8], SPINS = [[0, 0], [0, .8], [0, -.8], [.7, 0], [-.7, 0]];
    function plan(s, opt) {
      if (opt && opt.big) { const b = collect(s, opt.ms || 5000, !!opt.duo, opt.tries || 0, opt.finish || 15000); if (b) return b; opt = { ms: 2000, trick: opt.trick }; }
      if (opt && opt.trick && !s.isBreak) { const t = trick(s, opt.ms || 2000); if (t) return t; opt = { ms: 1500 }; }
      const t0 = Date.now(), ms = opt && opt.ms || 2000, end = t0 + ms, mid = t0 + ms * .55; let sims = 0, best = null; const keep = [];
      const base = s.balls[0], late = t => Date.now() > t;
      const test = (state, c, power, side, top) => {
        const shot = { angle: c.angle, power, side, top }, r = simulate(state.balls, shot, c.cue, state.targets); sims++; if (!r) return null;
        return { shot, cue: { x: c.cue.x, y: c.cue.y }, ...rate(state, r) };
      };
      const add = e => { if (!e) return false; if (!best || e.v > best.v) best = e; if (e.j.keeps || e.v >= 1000) keep.push(e); return e.v >= 1000; };
      const done = how => ({ shot: best.shot, cue: best.cue, value: best.v, keeps: best.j.keeps, foul: best.j.foul, wins: best.v >= 1000 && best.j.winner === s.turn, how, sims, ms: Date.now() - t0 });
      if (s.isBreak) {
        for (let i = 0; !best || !late(end); i++) {
          const cue = i ? { x: 60 + 140 * Math.random(), y: 60 + 280 * Math.random() } : { x: base.x, y: 200 }; if (!free(s.balls, cue)) continue;
          add(test(s, { cue, angle: dir(cue, { x: 600, y: 200 }) + (i ? (Math.random() - .5) * .06 : 0) }, i % 3 ? 1 : .85, 0, 0));
        }
        return done('afstoot');
      }
      const list = direct(s).slice(0, s.ballInHand ? 40 : 18);
      search: for (const [side, top] of SPINS) for (const power of POWERS) for (const c of list) { if (add(test(s, c, power, side, top))) return done('direct'); if (late(mid)) break search; }
      let how = 'direct';
      if (!keep.length) { /* no direct pot: try all directions (banks, combinations); the best safe shot remains as fallback */
        how = 'band/combinatie'; const from = { x: base.x, y: base.y }, off = Math.random() * .02;
        const powers = [.5, .8, .3];
        sweep: for (const power of powers) for (let i = 0; i < 360; i++) { if (add(test(s, { cue: from, angle: off + ((i * 137) % 360) * Math.PI / 180 }, power, 0, 0))) return done(how); if (late(mid) && (keep.length || late(end))) break sweep; }
        if (!best) for (let i = 0; i < 40 && !best; i++) { const r = simulate(s.balls, { angle: i * Math.PI / 20, power: .5, side: 0, top: 0 }, from, null); best = { shot: { angle: i * Math.PI / 20, power: .5, side: 0, top: 0 }, cue: from, ...rate(s, r) }; }
        if (!keep.length) return done('veilig');
      }
      /* look ahead: play the best shots on and see whether the next pot really works */
      const ahead = (n, depth) => {
        let top = -8; const l = direct(n).slice(0, 4);
        for (const p of [.3, .5]) for (const [sd, tp] of SPINS.slice(0, 3)) for (const c of l) {
          if (late(end)) return top; const e = test(n, c, p, sd, tp); if (!e || !e.j.keeps && e.v < 1000) continue; if (e.v >= 1000) return 60;
          const v = e.v + (depth > 1 && e.v > top ? .9 * ahead(e.n, depth - 1) : 0); if (v > top) top = v;
        }
        return top;
      };
      keep.sort((a, b) => b.v - a.v); let pick = null;
      for (const e of keep.slice(0, 14)) { if (pick && late(end)) break; const v = e.v + ahead(e.n, 1); if (!late(end) || !pick) if (!pick || v > pick.total) pick = Object.assign(e, { total: v }); }
      best = pick || keep[0]; return done(how);
    }
    return { climb, near, style, simulate, judge, after, targets, plan, direct, ease, free };
  };
  const CORE = CORE_SRC();
  if (typeof module !== 'undefined' && module.exports) { module.exports = CORE; return; }
  if (window.__BILJARD) return;

  const KEY = '__ghk_biljard', opt = Object.assign({ line: true, auto: false, online: false, trick: false, big: false }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })());
  opt.auto = false; /* never starts playing by itself after a reload */
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch (e) { } };
  let msg = '', plan = null, planFor = '', planTrick = '', bigGame = null, tries = 0, busy = false, shots = 0, over = null, drawn = '', worker = null, job = 0, lastError = 0;

  /* --- the open game, read from React --- */
  const fiberOf = el => { const k = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')); return k && el[k]; };
  const propsOf = el => { const k = Object.keys(el).find(k => k.startsWith('__reactProps$') || k.startsWith('__reactEventHandlers$')); return k && el[k]; };
  function table() {
    const canvas = document.querySelector('.nitro-billiards canvas:not(#__bilj_c)'); if (!canvas) return null;
    let f = fiberOf(canvas); while (f && !(f.memoizedProps && f.memoizedProps.game && f.memoizedProps.game.balls)) f = f.return; if (!f) return null;
    let h = f.memoizedState, cue = null; while (h) { const m = h.memoizedState; if (m && m.current && typeof m.current.angle === 'number' && 'power' in m.current) { cue = m.current; break; } h = h.next; }
    const p = f.memoizedProps; return cue && { canvas, game: p.game, cue, online: !!p.onShoot, gone: !!p.hasOpponentLeft, bar: document.querySelector('.nitro-billiards .billiards-power') };
  }
  const mine = t => !t.gone && !t.game.isMoving && !t.game.isOpponentTurn && t.game.winner === null;
  const stateOf = g => ({ balls: g.balls.map(b => ({ ...b })), turn: g.turn, groups: [...g.groups], isBreak: g.isBreak, ballInHand: g.ballInHand, targets: [...g.targets] });
  /* cue ball left out on purpose while it may be placed: dragging it must not start a new search */
  const sign = g => [g.turn, g.isBreak, g.ballInHand, ...g.wins, ...g.balls.map(b => b.potted ? 'x' : !b.id && g.ballInHand ? 'h' : b.x.toFixed(3) + ',' + b.y.toFixed(3))].join('|');

  /* one worker for a normal shot; for trick shots and the big shot several search at the same time and the best find wins */
  const CORES = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
  const newWorker = () => new Worker(URL.createObjectURL(new Blob(['const C=(' + CORE_SRC.toString() + ')();onmessage=e=>postMessage({id:e.data.id,plan:C.plan(e.data.s,e.data.o)});'], { type: 'text/javascript' })));
  function ask(w, s, o) {
    return new Promise((ok, fail) => {
      const id = ++job, stop = () => { clearTimeout(tm); w.removeEventListener('message', got); w.removeEventListener('error', bad); };
      const got = e => { if (e.data.id === id) { stop(); ok(e.data.plan); } }, bad = () => { stop(); fail(new Error('worker')); }, tm = setTimeout(bad, o.ms * 3 + (o.finish || 0) + 5000);
      w.addEventListener('message', got); w.addEventListener('error', bad); w.postMessage({ id, s, o });
    });
  }
  const rank = p => (p.count ? 1e7 + 1e5 * p.count : 0) + (p.count !== undefined ? 1e6 : 0) + (p.trick ? 1e5 + p.total : p.value);
  async function think(s, o) {
    const n = (o.trick || o.big) && !s.isBreak || o.duo ? CORES : 1;
    if (worker !== false) try {
      if (!worker) worker = [];
      while (worker.length < n) worker.push(newWorker());
      const asked = worker.slice(0, n).map(w => ask(w, s, o)); let early = null;
      const hit = new Promise(ok => asked.forEach(a => a.then(p => { if (p.count) ok(early = p); }, () => { })));
      const all = await Promise.race([hit, Promise.all(asked)]);
      if (early) { if (n > 1) { worker.forEach(w => w.terminate()); worker = []; } return early; } /* one core found the big shot: the others need not go on */
      return all.sort((a, b) => rank(b) - rank(a))[0];
    } catch (e) { if (worker) worker.forEach(w => w.terminate()); worker = false; }
    await wait(20); return CORE.plan(s, { ...o, ms: Math.min(o.ms, 700), finish: 1500 });
  }
  function aim(t, p) { if (t.game.ballInHand) t.game.place(p.cue); Object.assign(t.cue, { angle: p.shot.angle, side: p.shot.side, top: p.shot.top }); }
  function shoot(t, p) {
    aim(t, p); const b = t.game.balls[0]; if (Math.hypot(b.x - p.cue.x, b.y - p.cue.y) > .001) { msg = 'witte bal ligt anders, opnieuw rekenen'; planFor = ''; return false; }
    const h = t.bar && propsOf(t.bar); if (!h || !h.onPointerUp) { msg = 'krachtbalk niet gevonden'; return false; }
    const ev = (type, buttons) => ({ type, buttons, pointerId: 1, clientX: p.shot.power, clientY: 0, currentTarget: { setPointerCapture() { }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) } });
    h.onPointerDown(ev('pointerdown', 1)); h.onPointerUp(ev('pointerup', 0)); shots++; tries++; plan = null; return true;
  }
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const allowed = t => !t.online || opt.online;
  async function best(fire) {
    if (busy) return; const t = table(); if (!t) { msg = 'open eerst een potje biljart'; return; } if (!mine(t)) { msg = 'niet jouw beurt'; return; }
    busy = true; msg = 'rekent...'; render();
    try {
      const k = sign(t.game), duo = t.game.localSeat === null, tr = [opt.trick, opt.big].join(); if (t.game !== bigGame || t.game.isBreak) { bigGame = t.game; tries = 0; } if (!plan || planFor !== k || planTrick !== tr) { if (opt.big) { msg = 'zoekt de grote klap... (kan 20 s duren)'; render(); }
        plan = await think(stateOf(t.game), { ms: opt.big ? duo ? 3000 : 5000 : t.game.isBreak ? 1500 : opt.trick ? 5000 : 2000, trick: opt.trick, big: opt.big && (duo || !t.game.isBreak), duo: opt.big && duo, tries, finish: 20000 }); planFor = k; planTrick = tr; }
      const n = table(); if (!n || n.game !== t.game || !mine(n) || sign(n.game) !== k) { plan = null; msg = ''; return; }
      aim(n, plan); msg = plan.count ? 'GROTE KLAP: ' + plan.how + '!' : plan.count === 0 ? plan.how : (plan.trick ? 'trickshot ' + plan.points + ' punten, ' : '') + (plan.wins ? 'wint' : plan.keeps ? 'raak' : plan.foul ? 'lastig' : 'veilig') + ' \u00b7 ' + plan.how + ' \u00b7 kracht ' + Math.round(plan.shot.power * 100) + '%';
      if (fire === 'auto') { await wait(plan.trick || plan.count ? 1800 : 500); /* a trick shot: time to see the lines */ const m = table(); if (!opt.auto || !m || m.game !== t.game || !mine(m) || !allowed(m) || sign(m.game) !== k) return; shoot(m, plan); }
      else if (fire) shoot(n, plan);
    } catch (e) { msg = 'fout: ' + e.message; plan = null; lastError = Date.now(); console.error('[Biljard]', e); } finally { busy = false; render(); }
  }

  /* --- lines: where every ball goes with the current aim --- */
  const COL = ['#ffffff', '#f2b705', '#4d7dff', '#ff5a5e', '#a76be0', '#f07818', '#2fd07f', '#c9485d', '#111111'];
  function draw() {
    requestAnimationFrame(draw); const t = opt.line && table(), show = t && allowed(t) && mine(t);
    if (!show) { if (over) { over.remove(); over = null; } drawn = ''; return; }
    if (!over || over.parentNode !== document.body) { over = document.createElement('canvas'); over.id = '__bilj_c'; over.width = 1744; over.height = 944; over.style.cssText = 'position:fixed;pointer-events:none;z-index:999'; document.body.appendChild(over); drawn = ''; }
    const r = t.canvas.getBoundingClientRect(), pos = [r.left, r.top, r.width, r.height].join(); if (over.dataset.pos !== pos) { over.dataset.pos = pos; Object.assign(over.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); }
    const g = t.game, c = t.cue, planned = plan && planFor === sign(g) && Math.abs(plan.shot.angle - c.angle) < 1e-9, power = c.power > .04 ? c.power : planned ? plan.shot.power : .45;
    const k = [g.balls[0].x, g.balls[0].y, c.angle, power, c.side, c.top, sign(g)].join(); if (k === drawn) return; drawn = k;
    const tr = {}, res = CORE.simulate(g.balls, { angle: c.angle, power, side: c.side, top: c.top }, g.balls[0], null, tr), j = CORE.judge(stateOf(g), res), x = over.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, 1744, 944); x.setTransform(2, 0, 0, 2, 72, 72); x.lineJoin = 'round';
    for (const id in tr) { const l = tr[id]; if (l.length < 2) continue; x.strokeStyle = COL[id > 8 ? id - 8 : id]; x.lineWidth = 2; x.globalAlpha = .85; x.setLineDash(+id > 8 ? [6, 4] : []); x.beginPath(); l.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.stroke();
      const b = res.balls[id]; x.setLineDash([]); x.beginPath(); x.arc(b.x, b.y, b.potted ? 14 : 10.2, 0, 7); x.lineWidth = b.potted ? 3 : 1.5; x.stroke(); }
    x.globalAlpha = 1; x.font = 'bold 13px Ubuntu, sans-serif'; x.textAlign = 'center'; const good = j.winner === g.turn || j.keeps;
    x.fillStyle = good ? '#7dffa8' : j.foul || j.winner !== null ? '#ff8080' : '#ffe08a';
    x.fillText(j.winner === g.turn ? 'WINT' : j.winner !== null ? 'VERLIEST' : j.foul ? 'FOUT' : j.keeps ? 'RAAK' : 'mis', 400, -15);
  }

  /* --- window --- */
  let el = null, render = () => { };
  function panel() {
    el = document.createElement('div'); el.id = '__bilj';
    el.style.cssText = 'position:fixed;top:16px;left:60px;width:240px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:#eceefb;background:#12141d;border:1px solid #23263a;border-radius:14px;box-shadow:0 16px 40px #0009;overflow:hidden';
    const chk = (id, txt) => '<label style="display:flex;gap:8px;align-items:center;margin-bottom:7px;cursor:pointer"><input type="checkbox" id="' + id + '">' + txt + '</label>', btn = 'width:100%;border:0;border-radius:10px;padding:9px;margin-top:6px;font:700 12px system-ui;cursor:pointer;';
    el.innerHTML = '<div id="__bilj_h" style="display:flex;padding:11px 13px;background:#0A0B10;cursor:move;font-weight:700"><span style="flex:1">Biljart</span><span id="__bilj_x" style="cursor:pointer;color:#82849a">&times;</span></div><div style="padding:12px 13px">' +
      chk('__bilj_l', 'Toon waar elke bal heen gaat') + chk('__bilj_t', 'Ziekste trickshots (denkt 5 s)') + chk('__bilj_b', 'Klaarleggen, dan alles in 1x') + chk('__bilj_o', 'Ook in online potjes') +
      '<button id="__bilj_a" style="' + btn + 'background:#2a2d40;color:#eceefb">Richt beste stoot</button><button id="__bilj_f" style="' + btn + 'background:#5b6cff;color:#fff">Speel beste stoot</button><button id="__bilj_p" style="' + btn + 'color:#0b1a10"></button><div id="__bilj_s" style="margin-top:8px;color:#b8bfff;min-height:15px"></div></div>';
    document.body.appendChild(el); const $ = q => el.querySelector('#__bilj_' + q);
    if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('h'), '__ghk_biljard_pos', e => e.target.id === '__bilj_x');
    $('x').onclick = () => { el.style.display = 'none'; };
    render = () => { $('l').checked = opt.line; $('o').checked = opt.online; $('t').checked = opt.trick; $('b').checked = opt.big; $('p').textContent = opt.auto ? 'Stop automatisch' : 'Speel automatisch'; $('p').style.background = opt.auto ? '#ef6a6a' : '#4ade80'; $('s').textContent = msg || (table() ? 'klaar' : 'open een potje via de gamepad-knop'); };
    $('l').onchange = e => { opt.line = e.target.checked; save(); }; $('t').onchange = e => { opt.trick = e.target.checked; save(); }; $('b').onchange = e => { opt.big = e.target.checked; save(); }; $('o').onchange = e => { opt.online = e.target.checked; save(); };
    const hand = fire => () => { const t = table(); if (t && !allowed(t)) { msg = 'online potje: vink dat eerst aan'; render(); return; } best(fire).then(render); };
    $('a').onclick = hand(false); $('f').onclick = hand(true); $('p').onclick = () => { opt.auto = !opt.auto; msg = ''; render(); };
    setInterval(() => {
      if (opt.auto && !busy && Date.now() - lastError > 3000) { const t = table(); if (t && t.game.winner !== null) msg = 'potje klaar \u00b7 stand ' + t.game.wins.join('-'); else if (t && !allowed(t)) msg = 'online potje: vink dat eerst aan'; else if (t && mine(t)) best('auto'); }
      if (el.style.display !== 'none') render();
    }, 250);
    render(); requestAnimationFrame(draw);
  }
  window.__BILJARD = { core: CORE, table, best, set: o => { Object.assign(opt, o); render(); }, info: () => { const t = table(); return { opt, msg, busy, shots, worker: worker === false ? 'nee' : !!worker, plan, game: t && { online: t.online, turn: t.game.turn, wins: t.game.wins, winner: t.game.winner, foul: t.game.foul, moving: t.game.isMoving, left: t.game.balls.filter(b => !b.potted).map(b => b.id) } }; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

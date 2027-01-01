// Meteoriet-bot (Gheloo): plays or highlights "meteorietenregen" (meteors fall tile by tile down the columns, recycled at a bottom line).
// Measured in room 5059971 (12-19): all meteors fall 1 tile per ~511 ms in one burst, a random waiting one starts every 200-500 ms, hit = out at once.
// The planner (CORE) is pure and is tested offline by tools/meteoriet/sim.js. Announces itself in the chat whenever other players are in the room.
(function () {
  const CORE = (function () {
    const RISK = [0, 1, 0.6, 0.12, 0.02]; /* chance that a meteor starting above hits before you can leave, by rows below the start row */
    const HOOG = [0, 30, 12, 3], COIN = 90;
    /* row of a meteor at time T (client clock); waiting ones stay on the start row */
    const rowAt = (m, T, s) => m.y <= s.top ? s.top : m.y + (T < s.nextFall ? 0 : Math.floor((T - s.nextFall) / s.fallMs) + 1);
    /* stuk = skipped a fall: it hangs above a player it just hit (recording: 1.4 s, 2 falls) and drops on once he is gone. So its own tile and everything it can reach count as danger */
    const hit = (x, y, a, b, s) => { const L = s.byCol[x]; if (!L) return false; for (const m of L) { if (m.y <= s.top) continue; if (m.stuk ? y >= m.y && y <= rowAt(m, b, s) : rowAt(m, a, s) <= y && rowAt(m, b, s) >= y) return true; } return false; };
    /* s: {me:{x,y}, stepAt, tickMs, fallMs, nextFall, launchMs, top, line, cols:[x], mets:[{x,y}], others:[{x,y}]} -> {x,y,cost} = tile for the next step */
    function options(s, H) {
      H = H || 10; s.byCol = {}; for (const m of s.mets) (s.byCol[m.x] = s.byCol[m.x] || []).push(m);
      const cols = new Set(s.cols), y0 = s.top + 1, y1 = s.line - 1, xs = [...cols].sort((a, b) => a - b); if (!xs.length || y1 < y0) return null;
      const xMin = Math.min(xs[0], s.me.x), W = Math.max(xs[xs.length - 1], s.me.x) - xMin + 1, N = y1 - y0 + 1, mid = (xs[0] + xs[xs.length - 1]) / 2;
      const waiting = Math.max(1, s.mets.filter(m => m.y <= s.top).length), lam = Math.min(1, s.tickMs / s.launchMs / waiting), oth = new Set((s.others || []).map(o => o.x + ',' + o.y));
      const cost = (x, y, k) => { const a = s.stepAt + k * s.tickMs, b = a + s.tickMs; let c = 0;
        if (hit(x, y, a, b, s)) c += 1000; else if (hit(x, y, a - (s.margin || 90), b + (s.margin || 90), s)) c += s.mcost || 100; /* margin for jitter */
        const r = RISK[y - s.top] || 0; if (r) { const L = s.byCol[x] || []; const w = L.some(m => m.y <= s.top || rowAt(m, a, s) >= s.line); if (w) c += 1000 * lam * r; }
        if (oth.has(x + ',' + y)) c += k ? 30 : 5000;
        const up = (s.hoog || HOOG)[y - s.top]; if (up && y1 - y0 > 2) c += up; /* owner: first rows leave no time to react */
        if (y === y1 && y1 - y0 > 2) c += 1; /* the line shrinks the field row by row: last row only when it is better */
        return c * Math.pow(0.97, k) + Math.abs(x - mid) * 0.05; };
      const coin = (s.coins || []).filter(c => cols.has(c.x) && c.y >= y0 && c.y <= y1), isCoin = new Map(coin.map(c => [(c.x - xMin) * N + c.y - y0, (s.coinPay || COIN) * (c.w || 1)])), after = [];
      /* on the rows just under the start row a coin only counts while no meteor is waiting above that column (sim: nearly all deaths for coins happened there) */
      const open = (x, y, k) => y - s.top > (s.coinRows == null ? 4 : s.coinRows) || !(s.byCol[x] || []).some(m => m.y <= s.top || rowAt(m, s.stepAt + (k + 2) * s.tickMs, s) >= s.line);
      let out = [];
      /* pass 0 = no coin; pass 1 = the coin still lies there: stepping on it pays COIN once, then go on as in pass 0. COIN stays below the price of a tile inside the safety margin (100), so a coin is never worth a risk */
      for (let pass = 0; pass < (isCoin.size ? 2 : 1); pass++) { let V = new Float64Array(W * N); out = [];
      for (let k = H - 1; k >= 0; k--) {
        const C = new Float64Array(W * N).fill(1e6); for (const x of xs) for (let y = y0; y <= y1; y++) { const i = (x - xMin) * N + y - y0; C[i] = pass && isCoin.has(i) && open(x, y, k) ? cost(x, y, k) - (HOOG[y - s.top] || 0) * Math.pow(0.97, k) - isCoin.get(i) * Math.pow(0.93, k) + after[k][i] : cost(x, y, k) + V[i]; } if (!pass) after[k] = V;
        if (k === 0) { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const x = s.me.x + dx, y = s.me.y + dy; if (!cols.has(x) || y < y0 || y > y1) continue; const c = C[(x - xMin) * N + y - y0] + (dx || dy ? 0.6 : 0); out.push({ x, y, cost: c }); } break; }
        const U = new Float64Array(W * N).fill(1e6);
        for (let i = 0; i < W; i++) for (let j = 0; j < N; j++) { let m = 1e6; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= N) continue; const c = C[a * N + b] + (di || dj ? 0.6 : 0); if (c < m) m = c; } U[i * N + j] = m; }
        V = U;
      } }
      return out;
    }
    const low = o => o.reduce((a, b) => (!a || b.cost < a.cost ? b : a), null);
    /* where would a person step next: the easy way out. Straight steps and standing still are likely, a diagonal between two meteors is not */
    function human(o, s) {
      const a = s.stepAt, P = []; let sum = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const x = o.x + dx, y = o.y + dy; if (!s.cols.includes(x) || y <= s.top || y >= s.line || hit(x, y, a, a + 2 * s.tickMs, s)) continue;
        const gap = dx && dy && (hit(o.x + dx, o.y, a, a + s.tickMs, s) || hit(o.x, o.y + dy, a, a + s.tickMs, s)); const w = !dx && !dy ? 1.2 : dx && dy ? (gap ? 0.1 : 0.4) : 1; P.push([x, y, w]); sum += w; }
      return P.map(p => [p[0], p[1], p[2] / sum]);
    }
    /* hectic style (owner 12-19): keep moving, take the tile others want, prefer tiles with many free ways on so nobody can lock me in. Only tiles that are as good as safe */
    function wild(s, mine, best, near) {
      const want = {}; for (const o of near) for (const [x, y, p] of human(o, s)) want[x + ',' + y] = (want[x + ',' + y] || 0) + p * (o.w == null ? 1 : o.w);
      const prey = (s.others || []).filter(o => o.w > 1 && o.y > s.top && o.y < s.line);
      let pick = best, score = -1e9; const a = s.stepAt + s.tickMs;
      for (const t of mine) { if (t.cost > best.cost + (s.risk || 8)) continue; const moved = t.x !== s.me.x || t.y !== s.me.y; let v = -(t.cost - best.cost) * 0.25 + (moved ? 1.2 : 0) + 4 * (want[t.x + ',' + t.y] || 0);
        let out = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (!dx && !dy) continue; const x = t.x + dx, y = t.y + dy; if (!s.cols.includes(x) || y <= s.top || y >= s.line || hit(x, y, a, a + s.tickMs, s)) continue; out += near.some(o => o.x === x && o.y === y) ? 0 : 1 - 0.5 * Math.min(1, want[x + ',' + y] || 0); }
        v += 0.25 * out - (out < 2 ? 2 : 0); if (s.prev && t.x === s.prev.x && t.y === s.prev.y) v -= 0.5; /* not the same two tiles all the time */
        for (const o of near) { const d = Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)); const w = o.w == null ? 1 : o.w; if (d === 1) v += 0.5 * w; else if (d === 2) v += 0.25 * w; if (!w && d <= 1) v -= 1; /* leave this one alone */ }
        for (const o of prey) v -= 0.6 * Math.max(0, Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)) - 1); /* chosen target: go to him from anywhere */
        if (v > score) { score = v; pick = t; } }
      return pick;
    }
    /* measured (LMS lobby): a click on a tile where someone stands = no step at all; two players on the same free tile = one arrives, the other does not move.
       So a step can fail: its value is (1-p)*tile + p*staying. s.block = also take the tile an opponent needs, but only out of the tiles that are as good as safe for me. */
    function plan(s, H) {
      if (s.wild && (s.coins || []).length) s = { ...s, wild: false }; /* a coin lies in the field: go straight for it, no dancing */
      const mine = options(s, H); if (!mine || !mine.length) return null; const near = (s.others || []).filter(o => o.y > s.top && o.y < s.line && Math.max(Math.abs(o.x - s.me.x), Math.abs(o.y - s.me.y)) <= 4).slice(0, 4); if (!near.length) { const b = low(mine); return s.wild && b.cost <= 50 ? wild(s, mine, b, near) : b; }
      const stay = (mine.find(o => o.x === s.me.x && o.y === s.me.y) || { cost: 1500 }).cost, foe = near.map(o => { const op = options({ ...s, me: o, others: [s.me] }, 6) || []; return { o, op, want: low(op) }; });
      for (const t of mine) { if (t.x === s.me.x && t.y === s.me.y) continue; let free = 1; for (const { o, want } of foe) { if (want && want.x === t.x && want.y === t.y && (want.x !== o.x || want.y !== o.y)) free *= 0.5; else if (Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)) === 1) free *= 0.93; } if (t.cost < 1e5) t.cost = free * t.cost + (1 - free) * Math.max(stay, t.cost); }
      { /* klem (eigenaar 12-25: 'iemand drijft me naar de muur en loopt met de meteoriet mee, ik kan niet langs de andere kant eruit'): with an opponent close, a tile costs extra at the field edge, with him on my open side, or with few free ways on */
        const K = s.klem || (s.block || s.wild ? [0, 0, 0] : [6, 8, 10]), /* duel sim vs a pinning player: Overleven 33 -> 51 %, plain 55 -> 63 %; Hectisch/Blokken lose 4-6 % with it (they block back), so off there */ xs = s.cols, lo = Math.min(...xs), hi = Math.max(...xs), mid = (lo + hi) / 2, a = s.stepAt + s.tickMs, b = a + 2 * s.tickMs;
        if (K[0] || K[1] || K[2]) for (const t of mine) { if (t.cost >= 1e5) continue; const opp = near.filter(o => (o.drijf == null || o.drijf >= (s.drijfMin == null ? 0.75 : s.drijfMin)) && Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)) <= 2); /* drijf = share of my last 8 steps he stood within 2 tiles: only someone who follows me */ if (!opp.length) continue; let c = 0;
          if (t.x === lo || t.x === hi) c += K[0];
          const side = Math.sign(mid - t.x); if (side && opp.some(o => Math.sign(o.x - t.x) === side && Math.abs(o.x - t.x) <= 2 && Math.abs(o.y - t.y) <= 1)) c += K[1];
          let out = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { if (!dx && !dy) continue; const x = t.x + dx, y = t.y + dy; if (!xs.includes(x) || y <= s.top || y >= s.line || hit(x, y, a, b, s)) continue; if (opp.some(o => Math.max(Math.abs(o.x - x), Math.abs(o.y - y)) <= (o.x === x && o.y === y ? 0 : 0))) continue; out++; }
          if (out < 2) c += K[2]; else if (out === 2) c += K[2] / 3; t.cost += c; } }
      if (s.shy) for (const t of mine) for (const o of near) { const d = Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)); t.cost += d <= 1 ? 4 : d === 2 ? 1 : 0; } /* survive style: bodies close by take away ways out */
      const best = low(mine); if (s.wild && best.cost <= 50) return wild(s, mine, best, near);
      if (!s.block || best.cost > 50 || s.line - s.top < 6) return best; /* duel sim: blocking wins 61-66 % on 6 rows, nothing on 4 rows */
      let pick = best, score = 0;
      for (const t of mine) { if (t.cost > best.cost + 6) continue; let v = -(t.cost - best.cost) * 0.3;
        for (const { o, op } of foe) { const st = op.find(q => q.x === o.x && q.y === o.y), out = op.filter(q => q.cost < 200 && (q.x !== o.x || q.y !== o.y)); if (o.w === 0) continue; if (st && st.cost > 500 && out.some(q => q.x === t.x && q.y === t.y)) v += 20 / out.length; /* opponent must leave: stand on one of the ways out */
          if (Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)) <= 1) v += 0.8; else if (Math.max(Math.abs(o.x - t.x), Math.abs(o.y - t.y)) === 2) v += 0.4; }
        if (v > score) { score = v; pick = t; } }
      return pick;
    }
    /* next fall not yet seen in the positions: one period after the last seen fall; a fall that is up to 120 ms late still counts as due */
    const nextFall = (seen, per, t) => seen + Math.max(1, Math.ceil((t - 120 - seen) / per)) * per;
    /* learning: L = {lead, margin}. Every click: step on time -> lead slowly down, missed the server step -> lead up (settles near 1 % misses). Every death: say why, and adjust what caused it */
    const learnClick = (L, ok) => { L.lead = Math.max(140, Math.min(420, L.lead + (ok ? -0.25 : 25))); };
    const learnDeath = (L, missed, cost) => { const why = missed ? 'klik te laat' : cost < 50 ? 'dacht veilig' : 'geen uitweg'; if (why === 'dacht veilig') L.margin = Math.min(200, L.margin + 10); else if (why === 'geen uitweg') L.margin = Math.max(60, L.margin - 2); return why; };
    return { plan, options, rowAt, hit, nextFall, learnClick, learnDeath };
  })();
  if (typeof module !== 'undefined' && module.exports) { module.exports = CORE; return; }

  const OWN = ['kadetj', 'kadet', 'Claude', 'Claude1', 'Claude2', 'Claude3'], MET_CLASS = /^ny2013_aftermath$/, LINE_CLASS = /^wf_colortile$/, ENTRY_CLASS = /^cstm_remy23_wired_deur$/, COIN_CLASS = /^CF_(1|10)_coin_(bronze|gold)$/, GOLD = /gold|goud/i;
  /* rooms where the red tiles do not show the field (seen live 12-19): field columns 18-25, rows 12-20, meteors start on row 11 */
  const PRESET = { 4898203: { met: [779282], line: [886742759], veld: [18, 12, 25, 20], munt: [2063, 2064] } };
  const TICK = 500, START = { lead: 240, margin: 90 }; /* lead = click this long before the server step: has to cover the ping (sim: 240 clearly better than 160 at 60 ms delay) */
  const cls = i => i.classname || i.furniName || '';
  let mode = null /* null | 'speel' | 'toon' */, room = null, msg = '', S = null, timer = null, clicks = 0, trace = [], learn = { ...START }, lives = [], rejoin = false, style = 'hectisch', picking = null /* 'met' | 'line' | 'veld' */;
  const near = s => s.mets.filter(m => Math.abs(m.x - s.me.x) <= 2 && m.y > s.top).map(m => [m.x, m.y]);
  const note = r => { trace.push(r); if (trace.length > 3000) trace.splice(0, 500); }; /* in memory only, read by tools/meteoriet/lab */
  const KEY = () => '__ghk_met_leer_' + Room.id;
  const save = () => { try { localStorage.setItem(KEY(), JSON.stringify({ learn, lives: lives.slice(-60) })); } catch (e) { } };
  const load = () => { learn = { ...START }; lives = []; try { const o = JSON.parse(localStorage.getItem(KEY())); if (o) { Object.assign(learn, o.learn); lives = o.lives || []; } } catch (e) { } };
  const now = () => Date.now();
  const inside = (o, f) => o.y > f.top && o.y < f.line && o.x >= Math.min(...f.cols) && o.x <= Math.max(...f.cols);
  const own = () => OWN.includes(Room.ownerName); let go = false; /* own training room: tools/meteoriet/lab/rondes.js opens every round */
  const med = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
  /* Room.users misses everyone who was already inside (its parser reads only the first user), so ask the game client itself */
  const myIndex = () => { try { const E = window.RoomEngine, i = E._roomSessionManager.getSession(Room.id).ownRoomIndex; if (i >= 0) return i; } catch (e) { } const u = Object.values((window.Room && Room.users) || {}).find(u => (u.name || u.username) === window._selfName); return u ? u.index : -1; };
  const STYLES = { overleven: ['Overleven', 'Blokt niemand, wil alleen niet dood en blijft uit de buurt van anderen.'], blokken: ['Blokken', 'Blokt alleen als het veilig is.'], hectisch: ['Hectisch', 'Beweegt steeds en pakt de plekken waar anderen heen willen.'] };
  try { const v = localStorage.getItem('__ghk_met_stijl'); if (STYLES[v]) style = v; } catch (e) { }
  const nameOf = i => { try { return window.RoomEngine._roomSessionManager.getSession(Room.id).userDataManager.getUserDataByIndex(i).name || ''; } catch (e) { const u = Room.users && Room.users[i]; return u ? u.name || u.username || '' : ''; } };
  const norm = t => (Array.isArray(t) ? t : String(t || '').split(',')).map(n => n.trim().toLowerCase()).filter(Boolean); let doel = [], niet = []; try { const o = JSON.parse(localStorage.getItem('__ghk_met_namen')) || {}; doel = norm(o.doel); niet = norm(o.niet); } catch (e) { }
  const weight = i => { if (!doel.length && !niet.length) return 1; const n = nameOf(i).toLowerCase(); return niet.includes(n) ? 0 : doel.includes(n) ? 4 : doel.length ? 0.3 : 1; }; /* with a target the others hardly count */
  const spot = i => { try { const l = window.RoomEngine.getRoomObject(Room.id, i, 100).getLocation(); return { x: Math.round(l.x), y: Math.round(l.y) }; } catch (e) { return null; } };
  const moveId = () => { if (moveId.v) return moveId.v; for (const k of Object.keys(window.PKT.OUT)) { const n = window.shortName(window.PKT.OUT[k], 'OUT'); if (n === 'MoveAvatar') moveId.v = +k; if (n === 'Chat') moveId.chat = +k; } return moveId.v; };

  function fresh() { /* read the room: which furni are meteors, start row, bottom line */
    S = { met: {}, line: {}, munt: {}, users: {}, seen: {}, fallAt: 0, tickAt: 0, falls: [], starts: [], lastStart: 0, dead: 0, hist: [], fallLog: [] }; room = Room.id;
    const C = S.pick = chosen(); for (const i of Object.values(Room.floorItems || {})) { const c = cls(i), ty = +i.typeId; if (C.met.length ? C.met.includes(ty) : MET_CLASS.test(c)) S.met[i.id] = { x: i.x, y: i.y, t: Date.now() }; else if (C.line.length ? C.line.includes(ty) : LINE_CLASS.test(c)) S.line[i.id] = { x: i.x, y: i.y }; else if (C.munt.length ? C.munt.includes(ty) : COIN_CLASS.test(c)) S.munt[i.id] = { x: i.x, y: i.y, w: GOLD.test(c + (i.furniName || '')) ? 1 : 0.8 }; }
    for (const u of Object.values(Room.users || {})) S.users[u.index] = { x: u.x, y: u.y };
    for (let i = 0; i < 200; i++) { const q = spot(i); if (q) S.users[i] = q; }
  }
  function field() { /* top = start row, line = first row you may not stand on; a drawn field fills in what the red tiles do not show */
    const V = S.pick.veld, M = Object.values(S.met), L = Object.values(S.line); if (!M.length) return null;
    const rows = {}; for (const t of L) if (!V || (t.x >= V[0] && t.x <= V[2])) rows[t.y] = (rows[t.y] || 0) + 1; const ys = Object.keys(rows).map(Number).filter(y => rows[y] >= 3 && (!V || (y >= V[1] - 1 && y <= V[3] + 1))).sort((a, b) => a - b);
    let top, line; if (ys.length >= 2) { top = ys[0]; line = ys[ys.length - 1]; } else if (V) { const y = ys[0]; top = V[1] - 1; line = V[3] + 1; if (y != null) { if (y - V[1] < V[3] - y) top = y; else line = y; } } else return null;
    const under = new Set(Object.values(S.users).map(u => u.x + ',' + u.y)); /* eigenaar 12-25: someone right below a meteor is hit (or just was): it stops above him, so it hangs from that moment on and must not be stepped on */
    const mets = M.filter(m => m.y >= top && m.y <= line && (!V || (m.x >= V[0] && m.x <= V[2]))).map(m => ({ x: m.x, y: m.y, stuk: m.y > top && (S.fallAt - m.t > 250 || under.has(m.x + ',' + (m.y + 1))) })), cols = [...new Set(mets.map(m => m.x))]; return cols.length ? { top, line, mets, cols } : null; /* a column without a moving meteor is left out: standing there is no game */
  }
  /* own choice per room: double-click furni = this type is a meteor / red tile; field = dragged box */
  const PK = () => '__ghk_met_kies_' + Room.id;
  function chosen() { try { return Object.assign({ met: [], line: [], veld: null, munt: [] }, PRESET[Room.id], JSON.parse(localStorage.getItem(PK()))); } catch (e) { return Object.assign({ met: [], line: [], veld: null, munt: [] }, PRESET[Room.id]); } }
  function store(c) { try { localStorage.setItem(PK(), JSON.stringify(c)); } catch (e) { msg = 'opslag vol: keuze niet bewaard'; } if (mode && Room.id === room) { fresh(); if (!field()) msg = 'geen veld meer gevonden: kies meteoriet, rode tegel en veld'; } }
  const area = () => window.RoomEngine && window.RoomEngine.areaSelectionManager && window.RoomEngine.areaSelectionManager();
  function pickStop() { if (picking === 'veld') try { const m = area(); if (m.areaSelectionState !== 0) m.deactivate(); } catch (e) { } picking = null; }
  function pickStart(k) {
    const same = picking === k; pickStop(); if (same || !window.Room || !Room.id) return; picking = k; msg = '';
    if (k === 'veld') { const m = area(); if (!m) { picking = null; msg = 'veld selecteren lukt hier niet'; return; } if (m.areaSelectionState !== 0) try { m.deactivate(); } catch (e) { }
      m.activate((x, y, w, h) => { if (picking !== 'veld' || !(w && h)) return; const c = chosen(); c.veld = [x, y, x + w - 1, y + h - 1]; setTimeout(() => { pickStop(); store(c); }, 60); }); m.startSelecting(); }
  }
  if (typeof window.onPacket === 'function') window.onPacket('UseFurniture', p => { if (p.direction !== 'OUT' || (picking !== 'met' && picking !== 'line' && picking !== 'munt')) return; const r = window.makeReader(p.raw), it = r && Room.floorItems && Room.floorItems[r.int()]; if (!it) return; window._pendingBlockOutgoing = true; /* choosing only: do not really use the furni */
    const c = chosen(), t = +it.typeId, L = c[picking], i = L.indexOf(t); if (i >= 0) L.splice(i, 1); else L.push(t); store(c); });
  function next(t, per, after) { return t + Math.ceil((after - t) / per) * per; }
  function state() {
    const f = field(), mine = myIndex(), p = S.users[mine]; if (!f || !p) return null; const t = now();
    const fallMs = S.falls.length >= 5 ? med(S.falls) : 511, stepAt = next(S.tickAt || t, TICK, t + 1);
    return { ...f, coins: Object.values(S.munt).filter(c => c.y > f.top && c.y < f.line && f.cols.includes(c.x)), margin: learn.margin, block: style === 'blokken', wild: style === 'hectisch', shy: style === 'overleven', prev: S.prev, me: p, stepAt, tickMs: TICK, fallMs, nextFall: S.fallAt ? CORE.nextFall(S.fallAt, fallMs, t) : t + 1e5, launchMs: S.starts.length >= 5 ? Math.max(200, Math.min(500, med(S.starts))) : 350,
      others: Object.entries(S.users).filter(([i]) => +i !== mine).map(([i, o]) => ({ ...o, w: weight(+i), drijf: S.volg && S.volg[i] ? S.volg[i].filter(Boolean).length / 8 : 0 })), inField: f.cols.length > 0 && p.y > f.top && p.y <= f.line + 1 /* the line can move up over you: then step back in */ && p.x >= Math.min(...f.cols) - 1 && p.x <= Math.max(...f.cols) + 1 };
  }
  function loop() {
    timer = null; if (!mode) return; if (!window.Room || !Room.id) { timer = setTimeout(loop, 500); return; } if (Room.id !== room) { stop(); msg = 'andere kamer: zet hem daar opnieuw aan'; return; }
    try { const s = state(), t = now();
      if (S.click && t > S.click.at + 200) { if (mode === 'speel') CORE.learnClick(learn, false); S.missed = t; note(['mis', t, S.click.x, S.click.y, S.click.at]); S.click = null; }
      S.hist.push({ t, lead: learn.lead, margin: learn.margin, missed: S.missed || 0, cost: null }); S.hist.splice(0, S.hist.length - 12);
      if (s && s.inField && !S.born) S.born = t;
      if (s && !s.inField && mode === 'speel' && rejoin && S.dead && t - S.diedAt > 2000 && t - (S.walkAt || 0) > 8000 && (own() ? go : !s.others.some(o => inside(o, s)) && t - S.fallAt < 2000)) { const d = Object.values(Room.floorItems).find(i => ENTRY_CLASS.test(cls(i))); if (d) { S.walkAt = t; window.sendPacket('OUT', moveId(), '{i:' + d.x + '}{i:' + d.y + '}'); } } /* practice on its own: back in through the entry tile, only while nobody else is in the field */
      if (s && s.inField) { S.volg = S.volg || {}; for (const [i, o] of Object.entries(S.users)) { if (+i === myIndex()) continue; const L = S.volg[i] = S.volg[i] || []; L.push(Math.max(Math.abs(o.x - s.me.x), Math.abs(o.y - s.me.y)) <= 2); if (L.length > 8) L.shift(); } const b = CORE.plan(s); S.best = b; S.hist[S.hist.length - 1].cost = b ? b.cost : 999; if (mode === 'speel' && b && (b.x !== s.me.x || b.y !== s.me.y)) { window.sendPacket('OUT', moveId(), '{i:' + b.x + '}{i:' + b.y + '}'); clicks++; S.prev = { x: s.me.x, y: s.me.y }; S.click = { x: b.x, y: b.y, at: s.stepAt }; note(['klik', t, s.me.x, s.me.y, b.x, b.y, s.stepAt, Math.round(b.cost), s.others.filter(o => Math.max(Math.abs(o.x - b.x), Math.abs(o.y - b.y)) <= 1).length, S.tickAt, s.nextFall, s.line, near(s)]); } else if (b) note(['blijf', t, s.me.x, s.me.y, s.stepAt, Math.round(b.cost), s.nextFall, near(s)]); } else S.best = null; } catch (e) { msg = 'fout: ' + e.message; }
    const t = now(); let at = next(S.tickAt || t, TICK, t + 1) - learn.lead; while (at < t + 20) at += TICK; timer = setTimeout(loop, at - t); /* one decision per server step, with the newest positions */
  }
  if (typeof window.onPacket === 'function') {
    const payload = p => { const r = window.makeReader(p.raw); return r; };
    window.onPacket('SlideObjectBundle', p => { if (!mode || p.direction !== 'IN') return; try {
      const r = payload(p), n = r.int(), t = now(); for (let k = 0; k < n; k++) { if (r.int() !== 1) return; const ox = r.int(), oy = r.int(), x = r.int(), y = r.int(); r.str(); r.str(); const id = r.int(); r.int(); r.int();
        if (S.line[id]) S.line[id] = { x, y }; if (S.munt[id]) { S.munt[id].x = x; S.munt[id].y = y; }
        if (S.met[id]) { const f = field(), start = f && oy === f.top; S.met[id] = { x, y, t };
          if (x === ox && y === oy + 1) { if (start) { if (S.lastStart && t - S.lastStart < 1500) { S.starts.push(t - S.lastStart); S.starts.splice(0, S.starts.length - 25); } S.lastStart = t; }
            else if (t - S.fallAt > 150) { const d = t - S.fallAt; if (d > 400 && d < 650) { S.falls.push(d); S.falls.splice(0, S.falls.length - 25); } S.fallAt = t; S.fallLog.push(t); S.fallLog.splice(0, S.fallLog.length - 8); } } } }
    } catch (e) { msg = 'fout: ' + e.message; } });
    window.onPacket('UserUpdate', p => { if (!mode || p.direction !== 'IN') return; try {
      const r = payload(p), n = r.int(), f = field(), mine = myIndex(); S.tickAt = now();
      for (let k = 0; k < n; k++) { const i = r.int(), x = r.int(), y = r.int(); r.str(); r.int(); r.int(); const m = /\/mv (\d+),(\d+)/.exec(r.str()), o = S.users[i]; const q = m ? { x: +m[1], y: +m[2] } : { x, y };
        if (i === mine && S.click && q.x === S.click.x && q.y === S.click.y) { if (mode === 'speel') CORE.learnClick(learn, true); S.click = null; }
        if (i === mine && f && o && o.y > f.top && o.y <= f.line && f.cols.includes(o.x) && Math.max(Math.abs(q.x - o.x), Math.abs(q.y - o.y)) > 2) { const t = now(); S.dead++; S.diedAt = t; note(['af', t, o.x, o.y, S.best && Math.round(S.best.cost), S.fallAt, Object.values(S.met).filter(a => Math.abs(a.x - o.x) <= 1 && Math.abs(a.y - o.y) <= 2).map(a => [a.x, a.y])]); if (S.born) { /* measured 12-19 (box flashes): the hit is when the meteor tries to enter your tile; you are frozen then and only moved ~1 s later. So judge the decision before the hit and undo what was "learned" from clicks while frozen */
            const at = S.fallLog.filter(f => t - f > 950 && t - f < 1650).pop() || t - 1250, h = S.hist.filter(e => e.t <= at).pop() || S.hist[0] || { lead: learn.lead, margin: learn.margin, missed: 0, cost: 999 }; learn.lead = h.lead; learn.margin = h.margin; const why = CORE.learnDeath(learn, h.missed && at - h.missed < 900, h.cost == null ? 999 : h.cost); note(['raak', at, why, h.cost]); if (mode === 'speel') { lives.push({ t, s: Math.round((t - S.born) / 1000), why, start: S.starts.length ? med(S.starts) : 0, lead: Math.round(learn.lead), margin: learn.margin }); save(); } } S.born = 0; S.click = null; }
        if (i === mine) note(['ik', S.tickAt, x, y, m ? +m[1] : null, m ? +m[2] : null]); S.users[i] = q; }
    } catch (e) { msg = 'fout: ' + e.message; } });
    window.onPacket('UserRemove', p => { if (!mode || p.direction !== 'IN') return; try { delete S.users[+payload(p).str()]; } catch (e) { } });
  }
  function start(m) {
    stop(); if (!window.Room || !Room.id) { msg = 'ga eerst een kamer in'; return; } if (!moveId()) { msg = 'loop-pakket niet gevonden'; return; }
    load(); fresh(); if (!field()) { msg = 'geen meteorietenveld gevonden in deze kamer'; return; }
    mode = m; msg = ''; clicks = 0; OV.on(); loop();
  }
  function stop() { if (mode === 'speel') save(); mode = null; clearTimeout(timer); timer = null; OV.off(); }

  const OV = (function () { /* tile overlay; tile -> screen is fitted on furni screen positions (same method as lms-bot) */
    let cv = null, raf = 0, fit = null, fitT = 0;
    const roomRect = () => { let b = null, a = 0; for (const c of document.querySelectorAll('canvas')) { if (c === cv) continue; const r = c.getBoundingClientRect(); if (r.width * r.height > a) { a = r.width * r.height; b = r; } } return b; };
    const solve = Q => { const n = Q.length; if (n < 2) return null; const a = [0, 0, 0, 0]; for (const p of Q) for (let i = 0; i < 4; i++) a[i] += p[i] / n; let u = 0, d = 0; for (const p of Q) { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; } if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] }; };
    function measure() {
      const E = window.RoomEngine, c = roomRect(); if (!E || !c) return null; const dpr = window.devicePixelRatio || 1, rid = (E.activeRoomId != null && E.activeRoomId !== -1) ? E.activeRoomId : Room.id, P = [];
      for (const i of Object.values(Room.floorItems)) { if (S.met[i.id] || P.length >= 24) continue; try { const q = E.getRoomObjectScreenLocation(rid, i.id, 10, 1); if (q && isFinite(q.x) && isFinite(q.y)) P.push([(i.x - i.y) * 32, (i.x + i.y) * 16 - (+i.z || 0) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (e) { } }
      const f = solve(P); if (!f) return null; return solve(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f;
    }
    function draw() {
      raf = requestAnimationFrame(draw); if (!S || !window.Room || Room.id !== room) return; const t = now(); if (!fit || t - fitT > 100) { fit = measure() || fit; fitT = t; }
      if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; } const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); const s = fit && state(); if (!s) return;
      s.byCol = {}; for (const m of s.mets) (s.byCol[m.x] = s.byCol[m.x] || []).push(m);
      const tile = (x, y) => { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const X = fit.s * (x + a - y - b) * 32 + fit.tx, Y = fit.s * (x + a + y + b) * 16 + fit.ty; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); };
      for (const x of s.cols) for (let y = s.top + 1; y < s.line; y++) { const c = CORE.hit(x, y, t, t + 500, s) ? 'rgba(239,68,68,.5)' : CORE.hit(x, y, t, t + 1000, s) ? 'rgba(251,146,60,.4)' : null; if (c) { tile(x, y); g.fillStyle = c; g.fill(); } }
      for (const c of s.coins) { tile(c.x, c.y); g.lineWidth = 3; g.strokeStyle = '#facc15'; g.stroke(); }
      if (S.best) { tile(S.best.x, S.best.y); g.lineWidth = 3; g.strokeStyle = '#4ade80'; g.stroke(); }
    }
    return { on() { if (cv) return; cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; document.body.appendChild(cv); fit = null; draw(); }, off() { cancelAnimationFrame(raf); if (cv) cv.remove(); cv = null; } };
  })();

  /* recorder (eigenaar 12-25: 'record je alle potjes die ik speel?'): every round in a meteor field, also with the bot off. Positions of players, meteors and coins + own clicks, never chat.
     IndexedDB gheloo_met (survives a reload), button 'Opnames downloaden' in the panel; read with tools/meteoriet/opname.js */
  const REC = (function () {
    const DBN = 'gheloo_met'; let db = null, buf = [], on = false, rid = null, t0 = 0, n = 0, ids = {}, idsT = 0, names = {};
    const open = () => new Promise((res, rej) => { const q = indexedDB.open(DBN, 1); q.onupgradeneeded = () => q.result.createObjectStore('rij', { autoIncrement: true }); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    const getDb = async () => db || (db = await open());
    const flush = async () => { if (!buf.length) return; const b = buf; buf = []; const s = (await getDb()).transaction('rij', 'readwrite').objectStore('rij'); for (const x of b) s.add(x); };
    const push = r => { buf.push({ room: rid, t0, me: window._selfName, r }); n++; };
    const who = () => { const o = []; try { const m = window.RoomEngine._roomSessionManager.getSession(Room.id).userDataManager; for (let i = 0; i < 200; i++) { const u = m.getUserDataByIndex(i); if (u && u.type === 1) { const q = spot(i); o.push([i, u.name, q ? q.x : null, q ? q.y : null]); names[i] = u.name; } } } catch (e) { } return o; };
    const kinds = () => { if (Date.now() - idsT < 3000) return ids; idsT = Date.now(); ids = {}; const C = chosen(); for (const i of Object.values(Room.floorItems || {})) { const c = cls(i), ty = +i.typeId; if (C.met.length ? C.met.includes(ty) : MET_CLASS.test(c)) ids[i.id] = 'm'; else if (C.munt.length ? C.munt.includes(ty) : COIN_CLASS.test(c)) ids[i.id] = 'c'; else if (C.line.length ? C.line.includes(ty) : LINE_CLASS.test(c)) ids[i.id] = 'r'; } return ids; };
    const last = {}; let deadT = 0; const inMet = P => { const M = Object.values(Room.floorItems || {}).filter(i => kinds()[i.id] === 'm'); return M.some(m => m.x === P[0]) && P[1] > Math.min(...M.map(m => m.y)); };
    const sub = p => { if (!on) return; try { const t = Date.now() - t0;
      if (p.direction === 'OUT') { if (p.name === 'MoveAvatar') { const q = window.makeReader(p.raw); push(['K', t, q.int(), q.int()]); lastClick = Date.now(); } return; }
      if (p.name === 'SlideObjectBundle') { const q = window.makeReader(p.raw), c = q.int(), K = kinds(), o = []; for (let k = 0; k < c; k++) { if (q.int() !== 1) return; const ox = q.int(), oy = q.int(), x = q.int(), y = q.int(); q.str(); q.str(); const id = q.int(); q.int(); q.int(); if (K[id]) o.push([id, K[id], ox, oy, x, y]); } if (o.length) push(['M', t, o]); }
      else if (p.name === 'UserUpdate') { const q = window.makeReader(p.raw), c = q.int(), o = []; for (let k = 0; k < c; k++) { const i = q.int(), x = q.int(), y = q.int(); q.str(); q.int(); q.int(); const m = /\/mv (\d+),(\d+)/.exec(q.str()); o.push(m ? [i, x, y, +m[1], +m[2]] : [i, x, y]); if (i === myIndex()) { const P = last[i], Q = m ? [+m[1], +m[2]] : [x, y]; if (P && Math.max(Math.abs(P[0] - Q[0]), Math.abs(P[1] - Q[1])) > 2 && inMet(P)) { clearTimeout(deadT); deadT = setTimeout(trim, 4000); } last[i] = Q; } if (!(i in names)) { names[i] = null; setTimeout(() => push(['P', Date.now() - t0, who()]), 300); } } push(['U', t, o]); }
      else if (p.name === 'UserRemove') push(['X', t, window.makeReader(p.raw).str()]);
    } catch (e) { } };
    const start = () => { rid = Room.id; t0 = Date.now(); names = {}; idsT = 0; on = true; const K = kinds(); push(['P', 0, who()]); push(['F', 0, Object.values(Room.floorItems || {}).filter(i => K[i.id]).map(i => [i.id, K[i.id], i.x, i.y]), chosen().veld]); };
    let lastSave = Date.now(), lastClick = 0, saving = false;
    const save = async why => { if (saving) return; saving = true; try { const rows = await all(); if (!rows.length) return; const id = Math.random().toString(36).slice(2), name = 'meteoriet_' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '_' + rows.length + '.json';
        const ok = await new Promise(res => { const f = e => { if (e.source !== window || !e.data || e.data.type !== '__ghk_met_save_resp' || e.data.id !== id) return; window.removeEventListener('message', f); res(e.data.ok); }; window.addEventListener('message', f); window.postMessage({ type: '__ghk_met_save', id, name, text: JSON.stringify(rows) }, '*'); setTimeout(() => { window.removeEventListener('message', f); res(false); }, 15000); });
        if (ok) { await clear(); lastSave = Date.now(); savedN++; savedMsg = 'opgeslagen (' + why + '): Downloads/gheloo-meteoriet'; } else savedMsg = 'opslaan lukte niet: Gheloo herladen?'; } catch (e) { savedMsg = 'opslaan: ' + e.message; } finally { saving = false; } };
    let savedN = 0, savedMsg = '';
    /* A file is only made with the button, never by itself. The browser keeps the newest MOST rows (about 2 MB) */
    const MOST = 20000;
    const trim = async () => { try { const extra = await count() - MOST; if (extra <= 0) return; const s = (await getDb()).transaction('rij', 'readwrite').objectStore('rij'), q = s.getAllKeys(null, extra); q.onsuccess = () => { if (q.result.length) s.delete(IDBKeyRange.upperBound(q.result[q.result.length - 1])); }; } catch (e) { } };
    const stop = () => { const was = on; on = false; flush().then(() => { if (was) trim(); }).catch(() => { }); };
    if (window.PacketStore) window.PacketStore.subscribe(sub);
    setInterval(() => { const ok = window.Room && Room.id && Object.values(kinds()).filter(k => k === 'm').length >= 6; if (ok && (!on || rid !== Room.id)) { stop(); start(); } else if (!ok && on) stop(); flush().catch(() => { }); if (on && Date.now() - lastSave > 600000 && Date.now() - lastClick > 20000) { lastSave = Date.now(); trim(); } }, 3000);
    const all = async () => { await flush(); const s = (await getDb()).transaction('rij').objectStore('rij'); return new Promise(r => { const q = s.getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); }); };
    const clear = async () => { const s = (await getDb()).transaction('rij', 'readwrite').objectStore('rij'); s.clear(); };
    const count = async () => { try { const s = (await getDb()).transaction('rij').objectStore('rij'); return await new Promise(r => { const q = s.count(); q.onsuccess = () => r(q.result); q.onerror = () => r(-1); }); } catch (e) { return -1; } };
    return { on: () => on, n: () => n, all, clear, count, save, info: () => savedMsg };
  })();
  window.__MET_REC = REC;

  function panel() {
    const el = document.createElement('div'); el.id = '__met';
    el.style.cssText = 'position:fixed;top:16px;right:250px;width:250px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:#eceefb;background:#12141d;border:1px solid #23263a;border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.6);overflow:hidden';
    const B = 'width:100%;border:0;border-radius:10px;padding:10px;margin-top:8px;font:700 12px system-ui;cursor:pointer;';
    el.innerHTML = '<div id="__met_h" style="display:flex;padding:11px 13px;background:#0A0B10;cursor:move;font-weight:700"><span style="flex:1">Meteoriet-bot</span><span id="__met_x" style="cursor:pointer;color:#82849a">&times;</span></div><div style="padding:6px 12px 12px">' +
      '<div style="display:flex;gap:6px;margin-top:8px">' + [['met', 'Meteoriet'], ['line', 'Rode tegel'], ['munt', 'Munt'], ['veld', 'Veld']].map(([k, n]) => '<button data-k="' + k + '" style="flex:1;border:1px solid #2a2d40;border-radius:8px;padding:8px 2px;font:700 11px system-ui;cursor:pointer;background:#1e2132;color:#dfe2f5">' + n + '</button>').join('') + '</div><div id="__met_k" style="margin-top:6px;color:#9a9cb0;line-height:1.4"></div>' +
      '<div style="display:flex;gap:6px;margin-top:8px">' + Object.keys(STYLES).map(k => '<button data-st="' + k + '" style="flex:1;border:1px solid #2a2d40;border-radius:8px;padding:8px 2px;font:700 11px system-ui;cursor:pointer">' + STYLES[k][0] + '</button>').join('') + '</div><div id="__met_sd" style="margin-top:5px;color:#9a9cb0;line-height:1.4"></div>' +
      '<button id="__met_p" style="' + B + '"></button><button id="__met_t" style="' + B + '"></button>' +
      [['doel', 'Wel targeten'], ['niet', 'Niet targeten']].map(([k, n]) => '<div style="display:flex;align-items:center;gap:6px;margin-top:7px"><span style="width:84px;color:#9a9cb0">' + n + '</span><input id="__met_' + k + '" placeholder="naam, naam" style="flex:1;min-width:0;background:#1a1c28;border:1px solid #2a2d40;border-radius:7px;color:#eceefb;padding:6px 7px;font:12px system-ui;user-select:text"></div>').join('') +
      '<label style="display:flex;gap:7px;align-items:center;margin-top:10px;cursor:pointer"><input type="checkbox" id="__met_r"> Zelf oefenen: na af opnieuw het veld in (alleen als het leeg is)</label>' +
      '<div style="margin-top:9px;color:#9a9cb0;line-height:1.5"><span style="color:#ef4444">&#9632;</span> raak binnen 0,5 s &nbsp;<span style="color:#fb923c">&#9632;</span> binnen 1 s &nbsp;<span style="color:#4ade80">&#9633;</span> beste tegel</div>' +
      '<div id="__met_s" style="margin-top:7px;color:#b8bfff;line-height:1.5"></div><div id="__met_l" style="margin-top:5px;color:#9a9cb0;line-height:1.5"></div><div style="display:flex;gap:6px;align-items:center;margin-top:8px"><span id="__met_rc" style="flex:1;color:#9a9cb0;font-size:11px"></span><button id="__met_dl" style="border:1px solid #2a2d40;border-radius:8px;padding:6px 8px;font:700 11px system-ui;cursor:pointer;background:#1e2132;color:#dfe2f5">Opnames downloaden</button></div><div style="margin-top:7px;color:#7d8098;font-size:11px;line-height:1.4">Zijn er anderen in de kamer, dan meldt hij zich in de chat. Valt er iets te winnen (BC, credits, munten)? Vraag de eigenaar van de kamer eerst of een bot mag.</div></div>';
    document.body.appendChild(el); const $ = i => el.querySelector(i);
    if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('#__met_h'), '__ghk_met_pos', e => e.target.id === '__met_x');
    $('#__met_x').onclick = () => { el.style.display = 'none'; };
    const render = () => {
      const p = $('#__met_p'), q = $('#__met_t'), sp = mode === 'speel', to = mode === 'toon'; p.textContent = sp ? 'Stop' : 'Zelf laten spelen'; p.style.background = sp ? '#ef6a6a' : '#4ade80'; p.style.color = '#0b1a10'; q.textContent = to ? 'Stop' : 'Alleen gevaar tonen'; q.style.background = to ? '#ef6a6a' : '#23263a'; q.style.color = to ? '#1a0b0b' : '#dfe2f5';
      let t = msg || 'uit'; if (mode && !msg) { const s = state(); t = s ? (s.inField ? 'in het veld' : 'wacht tot je in het veld staat') + ' \u00b7 ' + s.mets.length + ' meteorieten \u00b7 rij ' + (s.top + 1) + '-' + (s.line - 1) + ' \u00b7 start elke ' + Math.round(s.launchMs) + ' ms \u00b7 af: ' + S.dead : 'geen veld'; } $('#__met_s').textContent = t; $('#__met_r').checked = rejoin; $('#__met_sd').textContent = STYLES[style][1]; el.querySelectorAll('[data-st]').forEach(b => { const on = b.dataset.st === style; b.style.background = on ? '#6C7CFF' : '#1e2132'; b.style.color = on ? '#0A0B10' : '#dfe2f5'; });
      el.querySelectorAll('[data-k]').forEach(b => { const on = b.dataset.k === picking; b.style.background = on ? '#6C7CFF' : '#1e2132'; b.style.color = on ? '#0A0B10' : '#dfe2f5'; }); const C = window.Room && Room.id ? chosen() : null;
      $('#__met_k').textContent = picking === 'veld' ? 'Sleep een vak over het speelveld.' : picking ? 'Dubbelklik op ' + (picking === 'met' ? 'een meteoriet' : picking === 'munt' ? 'een munt' : 'een rode tegel') + ' in de kamer. Nog eens = weg. Klik de knop om te stoppen.' : C ? 'meteoriet: ' + (C.met.length ? 'gekozen' : 'automatisch') + ' \u00b7 rood: ' + (C.line.length ? 'gekozen' : 'automatisch') + ' \u00b7 munt: ' + (C.munt.length ? 'gekozen' : 'automatisch') + ' \u00b7 veld: ' + (C.veld ? C.veld.join(',') : 'automatisch') : '';
      const c = {}; lives.forEach(l => { c[l.why] = (c[l.why] || 0) + 1; }); $('#__met_l').textContent = lives.length ? 'geleerd van ' + lives.length + ' potjes \u00b7 mediaan ' + med(lives.map(l => l.s)) + ' s \u00b7 ' + Object.entries(c).map(([k, v]) => k + ' ' + v).join(', ') + ' \u00b7 klik ' + Math.round(learn.lead) + ' ms vooraf, marge ' + learn.margin : ''; };
    el.querySelectorAll('[data-k]').forEach(b => { b.onclick = () => { if (b.dataset.k === 'veld' && chosen().veld && picking !== 'veld') { const c = chosen(); c.veld = null; store(c); } pickStart(b.dataset.k); render(); }; });
    $('#__met_doel').value = doel.join(', '); $('#__met_niet').value = niet.join(', '); ['doel', 'niet'].forEach(k => { const f = $('#__met_' + k); f.oninput = () => { doel = norm($('#__met_doel').value); niet = norm($('#__met_niet').value); try { localStorage.setItem('__ghk_met_namen', JSON.stringify({ doel, niet })); } catch (e) { } }; ['keydown', 'keyup', 'keypress'].forEach(n => f.addEventListener(n, e => e.stopPropagation())); }); /* typing must not reach the game chat */
    el.querySelectorAll('[data-st]').forEach(b => { b.onclick = () => { style = b.dataset.st; try { localStorage.setItem('__ghk_met_stijl', style); } catch (e) { } render(); }; });
    $('#__met_r').onchange = e => { rejoin = e.target.checked; };
    $('#__met_p').onclick = () => { mode === 'speel' ? stop() : start('speel'); render(); }; $('#__met_t').onclick = () => { mode === 'toon' ? stop() : start('toon'); render(); };
    let nr = 0; setInterval(() => REC.count().then(v => { nr = v; }), 5000);
    $('#__met_dl').onclick = async () => { const n = await REC.count(); if (n <= 0) { msg = 'nog geen opnames (Gheloo herladen voor het potje?)'; return; } await REC.save('knop'); msg = REC.info(); };
    setInterval(() => { if (mode || el.style.display !== 'none') { render(); $('#__met_rc').textContent = 'opname: ' + (REC.on() ? 'loopt' : 'wacht op veld') + ' \u00b7 ' + Math.max(0, nr) + ' rijen nog niet opgeslagen' + (REC.info() ? ' \u00b7 ' + REC.info() : ''); } }, 500); render();
  }
  window.__MET_BOT = { start, stop, state: () => (mode ? state() : null), practice: v => { rejoin = !!v; }, style: v => { if (STYLES[v]) style = v; }, go: v => { go = !!v; if (go && S) { S.dead = S.dead || 1; S.diedAt = S.diedAt || 1; S.walkAt = 0; } }, trace: () => trace.splice(0), names: (a, b) => { doel = norm(a); niet = norm(b); }, info: () => ({ mode, msg, clicks, dead: S && S.dead, rejoin, learn, lives }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

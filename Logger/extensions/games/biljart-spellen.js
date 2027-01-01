/* Three extra games inside Leet's Billiards window (gamepad button): Tic tac toe, Battleships and Uno.
   The gamepad button opens a hub with a tile per game; every game has its own board, drawn in the flat framed style of the billiards table, with the window's own buttons and player bars. Everything runs on this screen only:
   bots or several people on one screen, nothing is sent to the hotel.
   CORE = rules + bots, without any page access: node tools/biljard/spellen-test.js */
(function () {
  if (window.__ghk_uit && window.__ghk_uit('biljard')) return; // hidden in the menu = off
  const CORE = (function () {
    const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];
    const shuffle = (a, rnd) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

    /* --- tic tac toe --- */
    const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
    const lineOf = c => LINES.find(([a, b, d]) => c[a] !== null && c[a] === c[b] && c[a] === c[d]) || null;
    const open = c => c.map((v, i) => v === null ? i : -1).filter(i => i >= 0);
    const ttt = {
      make: start => ({ cells: Array(9).fill(null), turn: start, winner: null, line: null, last: -1 }),
      play(s, i) {
        if (s.winner !== null || s.cells[i] !== null) return false;
        s.cells[i] = s.turn; s.last = i; s.line = lineOf(s.cells);
        if (s.line) s.winner = s.turn; else if (!open(s.cells).length) s.winner = 'draw'; else s.turn = 1 - s.turn;
        return true;
      },
      bot(s, level, rnd) {
        const me = s.turn, c = s.cells.slice(), free = open(c);
        const wins = who => free.find(i => { c[i] = who; const w = lineOf(c); c[i] = null; return !!w; });
        if (level === 'easy') { const w = wins(me); return w !== undefined && rnd() < .5 ? w : pick(free, rnd); }
        if (level === 'normal') { const w = wins(me), b = wins(1 - me); return w !== undefined ? w : b !== undefined ? b : pick(free, rnd); }
        const value = (who, depth) => { if (lineOf(c)) return who === me ? depth - 10 : 10 - depth; const f = open(c); if (!f.length) return 0;
          let v = who === me ? -99 : 99; for (const i of f) { c[i] = who; const x = value(1 - who, depth + 1); c[i] = null; v = who === me ? Math.max(v, x) : Math.min(v, x); } return v; };
        let top = -99, best = []; for (const i of free) { c[i] = me; const v = value(1 - me, 1); c[i] = null; if (v > top) { top = v; best = []; } if (v === top) best.push(i); }
        return pick(best, rnd);
      }
    };

    /* --- battleships: shots per field are 0 = none, 1 = miss, 2 = hit, 3 = sunk --- */
    const SHIPS = [5, 4, 3, 3, 2];
    const cellsOf = s => Array.from({ length: s.len }, (_, i) => s.v ? (s.y + i) * 10 + s.x : s.y * 10 + s.x + i);
    const inside = s => s.x >= 0 && s.y >= 0 && (s.v ? s.x < 10 && s.y + s.len <= 10 : s.y < 10 && s.x + s.len <= 10);
    const around = i => [i % 10 ? i - 1 : -1, i % 10 < 9 ? i + 1 : -1, i - 10, i + 10 < 100 ? i + 10 : -1].filter(n => n >= 0);
    const sea = {
      SHIPS, cellsOf,
      fits(ships, ship, skip) { if (!inside(ship)) return false; const mine = cellsOf(ship); return ships.every((o, i) => i === skip || !cellsOf(o).some(c => mine.includes(c))); },
      layout(rnd) {
        const ships = [];
        for (const len of SHIPS) { let s; do s = { len, v: rnd() < .5, x: Math.floor(rnd() * 10), y: Math.floor(rnd() * 10) }; while (!sea.fits(ships, s, -1)); ships.push(s); }
        return ships;
      },
      make: (start, rnd) => ({ boards: [0, 1].map(() => ({ ships: sea.layout(rnd), shots: Array(100).fill(0), last: -1 })), turn: start, winner: null }),
      sunk: b => b.ships.filter(s => cellsOf(s).every(c => b.shots[c] === 3)),
      left: b => b.ships.filter(s => cellsOf(s).some(c => b.shots[c] < 2)).map(s => s.len),
      play(s, i) {
        const b = s.boards[1 - s.turn]; if (s.winner !== null || !(i >= 0 && i < 100) || b.shots[i]) return null;
        const ship = b.ships.find(q => cellsOf(q).includes(i)); b.last = i; b.shots[i] = ship ? 2 : 1; let res = ship ? 'hit' : 'miss';
        if (ship && cellsOf(ship).every(c => b.shots[c])) { cellsOf(ship).forEach(c => { b.shots[c] = 3; }); res = 'sunk'; }
        if (!sea.left(b).length) s.winner = s.turn; else s.turn = 1 - s.turn;
        return res;
      },
      /* only gets what a player can see: the shots and the lengths still afloat */
      bot(shots, left, level, rnd) {
        const free = [], hits = []; shots.forEach((v, i) => { if (!v) free.push(i); else if (v === 2) hits.push(i); });
        const near = [...new Set(hits.flatMap(around))].filter(i => !shots[i]);
        if (level === 'easy') return near.length && rnd() < .5 ? pick(near, rnd) : pick(free, rnd);
        if (level === 'normal') {
          const line = near.filter(i => around(i).some(h => shots[h] === 2 && shots[2 * h - i] === 2 && around(h).includes(2 * h - i)));
          return pick(line.length ? line : near.length ? near : free, rnd);
        }
        const score = Array(100).fill(0);
        for (const len of left) for (const v of [false, true]) for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) {
          const s = { len, v, x, y }; if (!inside(s)) continue; const c = cellsOf(s); if (c.some(i => shots[i] === 1 || shots[i] === 3)) continue;
          const k = c.filter(i => shots[i] === 2).length, w = k ? 40 ** k : 1; for (const i of c) if (!shots[i]) score[i] += w;
        }
        const top = Math.max(...free.map(i => score[i])); return pick(free.filter(i => score[i] === top), rnd);
      }
    };

    /* --- uno: colours 0-3, 4 = wild; v = 0-9, skip, reverse, +2, wild, +4 --- */
    const top = s => s.pile[s.pile.length - 1];
    const step = (s, n) => (((s.turn + s.dir * n) % s.hands.length) + s.hands.length) % s.hands.length;
    const uno = {
      top, next: s => step(s, 1),
      deck() {
        const d = []; for (let c = 0; c < 4; c++) for (const v of [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 'skip', 'skip', 'reverse', 'reverse', '+2', '+2']) d.push({ c, v });
        for (let i = 0; i < 4; i++) d.push({ c: 4, v: 'wild' }, { c: 4, v: '+4' });
        return d.map((k, id) => ({ ...k, id }));
      },
      make(n, start, rnd) {
        const deck = shuffle(uno.deck(), rnd), hands = Array.from({ length: n }, () => deck.splice(0, 7)), first = deck.splice(deck.findIndex(k => typeof k.v === 'number'), 1)[0];
        return { hands, deck, pile: [first], color: first.c, turn: start, dir: 1, drawn: null, said: Array(n).fill(false), risk: null, winner: null, log: [] };
      },
      can(s, seat, k) {
        if (s.drawn !== null && k.id !== s.drawn) return false; /* after drawing only the new card may still be played */
        if (k.v === '+4') return !s.hands[seat].some(o => o.c === s.color);
        return k.c === 4 || k.c === s.color || k.v === top(s).v;
      },
      options: s => s.hands[s.turn].filter(k => uno.can(s, s.turn, k)),
      take(s, seat, n, rnd) {
        let got = 0;
        for (; got < n; got++) {
          if (!s.deck.length) { if (s.pile.length < 2) break; const t = s.pile.pop(); s.deck = shuffle(s.pile, rnd); s.pile = [t]; }
          s.hands[seat].push(s.deck.pop());
        }
        if (got) s.said[seat] = false; return got;
      },
      call(s, seat) { if (s.risk === seat) s.risk = null; else if (s.hands[seat].length > 2) return false; s.said[seat] = true; return true; },
      /* forgot to call uno before the next move: two cards */
      settle(s, rnd) { if (s.risk === null) return; const seat = s.risk; s.risk = null; s.log.push({ t: 'forgot', seat, n: uno.take(s, seat, 2, rnd) }); },
      play(s, id, color, rnd) {
        const seat = s.turn, h = s.hands[seat], at = h.findIndex(k => k.id === id), k = h[at];
        if (s.winner !== null || !k || !uno.can(s, seat, k) || k.c === 4 && !(color >= 0 && color < 4)) return false;
        s.log = []; uno.settle(s, rnd); h.splice(h.indexOf(k), 1); s.pile.push(k); s.color = k.c === 4 ? color : k.c; s.drawn = null; s.log.push({ t: 'play', seat, k });
        if (!h.length) { s.winner = seat; return true; }
        if (h.length === 1 && !s.said[seat]) s.risk = seat;
        let n = 1; if (k.v === 'reverse') { s.dir = -s.dir; if (s.hands.length === 2) n = 2; }
        if (k.v === 'skip') n = 2;
        if (k.v === '+2' || k.v === '+4') { const v = step(s, 1); s.log.push({ t: 'take', seat: v, n: uno.take(s, v, +k.v[1], rnd) }); n = 2; }
        if (n === 2 && k.v[0] !== '+') s.log.push({ t: 'skip', seat: s.hands.length === 2 ? 1 - seat : step(s, 1) });
        s.turn = step(s, n); return true;
      },
      draw(s, rnd) {
        if (s.winner !== null || s.drawn !== null) return false; const seat = s.turn; s.log = []; uno.settle(s, rnd);
        const n = uno.take(s, seat, 1, rnd), k = s.hands[seat][s.hands[seat].length - 1]; s.log.push({ t: 'draw', seat, n });
        if (n) { s.drawn = k.id; if (uno.can(s, seat, k)) return true; }
        s.drawn = null; s.turn = step(s, 1); return true;
      },
      pass(s) { if (s.winner !== null || s.drawn === null) return false; s.drawn = null; s.log = [{ t: 'keep', seat: s.turn }]; s.turn = step(s, 1); return true; },
      /* looks at its own hand and at how many cards the others hold, nothing else */
      bot(s, level, rnd) {
        const hand = s.hands[s.turn], can = uno.options(s), count = [0, 1, 2, 3].map(c => hand.filter(k => k.c === c).length);
        const color = level === 'easy' ? Math.floor(rnd() * 4) : count.indexOf(Math.max(...count));
        if (!can.length) return { draw: true };
        if (level === 'easy') return { id: pick(can, rnd).id, color, call: rnd() > .25 };
        const danger = s.hands[step(s, 1)].length <= 2, act = k => typeof k.v !== 'number';
        const worth = k => { let v = k.c === 4 ? -20 : count[k.c]; if (level === 'hard') { if (danger && act(k) && k.v !== 'wild') v += 40; else if (act(k)) v -= 2; else v += k.v / 10; if (hand.length <= 2 && k.c === 4) v += 15; } return v + rnd() * .05; };
        return { id: can.map(k => [worth(k), k]).sort((a, b) => b[0] - a[0])[0][1].id, color, call: true };
      }
    };
    return { ttt, sea, uno };
  })();
  if (typeof module !== 'undefined' && module.exports) { module.exports = CORE; return; }
  if (window.__BILJSPEL || window.top !== window) return;

  const { ttt, sea, uno } = CORE, rnd = Math.random;
  const GAMES = [['pool', 'Billiards'], ['ttt', 'Tic tac toe'], ['sea', 'Battleships'], ['uno', 'Uno']];
  const KEY = '__ghk_biljspel', saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
  let tab = 'hub', players = Math.min(6, Math.max(2, saved.players || 4)), G = null, card = null, sizes = null, pane = null, canvas = null, timer = 0, raf = 0;
  let mouse = { x: -99, y: -99 }, drag = null, wild = null, animFrom = 0;
  /* G = { kind, level (null = one screen), seats: names, wins, start, s: state, seen: seat whose secrets are on screen, cover, setup, note } */

  /* --- game flow --- */
  const human = seat => G.level === null || seat === 0;
  const over = () => G.s.winner !== null;
  const secret = () => G.level === null && G.kind !== 'ttt';
  function start(kind, level, n) {
    const me = window._selfName || 'You', two = n === 2;
    G = { kind, level, seats: Array.from({ length: n }, (_, i) => !i ? me : level === null ? 'Player ' + (i + 1) : two ? 'Bot' : 'Bot ' + i), wins: Array(n).fill(0), start: 0 };
    round();
  }
  function round() {
    const n = G.seats.length; wild = drag = null;
    G.s = G.kind === 'ttt' ? ttt.make(G.start) : G.kind === 'sea' ? sea.make(G.start, rnd) : uno.make(n, G.start, rnd);
    G.start = (G.start + 1) % n; G.seen = 0; G.note = ''; G.setup = G.kind === 'sea' ? 0 : null; G.cover = null;
    if (secret() && G.setup === null) G.seen = G.cover = G.s.turn;
    changed();
  }
  /* after every move: count a win, hide secrets when the screen goes to somebody else, let a bot think */
  function changed(moved) {
    if (moved && over() && G.s.winner !== 'draw') G.wins[G.s.winner]++;
    if (moved && secret() && !over() && G.setup === null && G.s.turn !== G.seen) { G.cover = G.s.turn; }
    if (moved) animFrom = performance.now();
    render(); think();
  }
  function think() {
    clearTimeout(timer); if (!G || !pane || tab !== G.kind || over() || G.setup !== null || G.cover !== null || human(G.s.turn)) return;
    timer = setTimeout(() => { if (G && pane && pane.isConnected && tab === G.kind) botMove(); }, G.kind === 'uno' ? 1300 : 800);
  }
  function botMove() {
    const s = G.s, seat = s.turn; if (over() || human(seat)) return;
    if (G.kind === 'ttt') ttt.play(s, ttt.bot(s, G.level, rnd));
    else if (G.kind === 'sea') { const b = s.boards[1 - seat]; shot(sea.bot(b.shots, sea.left(b), G.level, rnd)); return; }
    else if (s.drawn !== null) { const m = uno.bot(s, G.level, rnd); if (m.draw || !uno.play(s, m.id, m.color, rnd)) uno.pass(s); }
    else { const m = uno.bot(s, G.level, rnd); if (m.draw) uno.draw(s, rnd); else { if (m.call) uno.call(s, seat); uno.play(s, m.id, m.color, rnd); } }
    changed(true);
  }
  function shot(i) {
    const seat = G.s.turn, res = sea.play(G.s, i); if (!res) return;
    G.note = G.seats[seat] + { miss: ' misses.', hit: ' hits a ship!', sunk: ' sinks a ship!' }[res]; changed(true);
  }
  const myTurn = () => G && !over() && G.cover === null && G.setup === null && human(G.s.turn);
  function throwCard(k, color) { if (k.c === 4 && color === undefined) { wild = k; render(); return; } wild = null; if (uno.play(G.s, k.id, color, rnd)) changed(true); }

  /* --- drawing: the flat, framed style of the billiards table, but every game on its own board --- */
  const BALL = ['#fdfbf0', '#f2b705', '#1d4fd0', '#d8262c', '#5e2ca5', '#f07818', '#0f7a43', '#7c1526', '#111111'];
  const FONT = 'Ubuntu, sans-serif';
  const disc = (x, cx, cy, r, c) => { x.fillStyle = c; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  const stroke = (x, a, b, c, d, col, w) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke(); };
  const box = (x, a, b, w, h, r, fill) => { x.beginPath(); x.roundRect(a, b, w, h, r); if (fill) { x.fillStyle = fill; x.fill(); } };
  const text = (x, t, cx, cy, size, col, align) => { x.font = 'bold ' + size + 'px ' + FONT; x.textAlign = align || 'center'; x.fillStyle = col || '#fff'; x.fillText(t, cx, cy); };
  const ball = (x, cx, cy, r, c, label) => { disc(x, cx + r * .2, cy + r * .3, r, '#00000040'); disc(x, cx, cy, r, c); if (label !== undefined) { disc(x, cx, cy, r * .52, '#fff'); text(x, label, cx, cy + 1, r * .7, '#000'); } disc(x, cx - r * .4, cy - r * .45, r * .18, '#ffffff90'); };
  const DIM = { ttt: [400, 400], sea: [800, 400], uno: [800, 400] }; /* playing field; the frame around it is 36 wide */
  const FRAME = { ttt: ['#5f3a1a', '#a56a35', '#7d4b22', '#d6a566'], sea: ['#1b2a35', '#4d6879', '#2b404e', '#14557a'], uno: ['#15121f', '#2d2740', '#d9a531', '#43286b'] };
  function board(x, kind, W, H) {
    const c = FRAME[kind], thin = kind === 'uno' ? 7 : 9; [[36, c[0]], [32, c[1]], [thin, c[2]], [kind === 'uno' ? 4 : 0, c[3]]].forEach(([m, col], i) => box(x, -m, -m, W + 2 * m, H + 2 * m, i < 2 ? 10 : 6, col));
    x.save(); x.beginPath(); x.rect(0, 0, W, H); x.clip();
    if (kind === 'ttt') { for (let y = 0; y < H; y += 80) { x.fillStyle = y / 80 % 2 ? '#00000009' : '#ffffff10'; x.fillRect(0, y, W, 80); stroke(x, 0, y, W, y, '#7d4b2255', 1.5);
      for (let i = 1; i < 5; i++) { x.strokeStyle = '#7d4b2226'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, y + i * 16); x.bezierCurveTo(W * .3, y + i * 16 - 9 + i * 3, W * .6, y + i * 16 + 8 - i * 2, W, y + i * 16); x.stroke(); } } }
    if (kind === 'sea') { x.fillStyle = '#17618a'; x.fillRect(0, 0, W, H); x.strokeStyle = '#ffffff24'; x.lineWidth = 2;
      for (let y = 12, n = 0; y < H; y += 24, n++) for (let a = n % 2 * 34 - 20; a < W; a += 68) { x.beginPath(); x.arc(a, y, 8, .3, 2.84); x.stroke(); x.beginPath(); x.arc(a + 15, y, 8, .3, 2.84); x.stroke(); } }
    if (kind === 'uno') { x.fillStyle = '#4d2f7d'; x.fillRect(0, 0, W, H); x.fillStyle = '#5b3a91'; x.beginPath(); x.ellipse(W / 2, H * .46, W * .36, H * .33, 0, 0, 7); x.fill(); }
    x.restore();
    if (kind === 'sea') for (const a of [-20.5, W + 20.5]) for (let y = -20.5; y <= H + 21; y += (H + 41) / 4) { disc(x, a, y, 3.6, '#1b2a35'); disc(x, a - .8, y - .8, 2.4, '#a9c0cd'); }
  }
  /* tic tac toe pieces: thick, with a darker side below */
  const MARK = [['#e23b3f', '#97161c', '#ff8d8a'], ['#2f74e0', '#143f91', '#8dbbff']];
  function piece(x, v, cx, cy, r) {
    const shape = () => { x.beginPath(); if (v) x.arc(0, 0, r * .78, 0, 7); else { const d = r * .72; x.moveTo(-d, -d); x.lineTo(d, d); x.moveTo(d, -d); x.lineTo(-d, d); } }, c = MARK[v];
    x.save(); x.translate(cx, cy); x.lineCap = 'round'; const w = r * .44;
    for (const [dy, col, lw] of [[r * .3, '#00000038', w], [r * .13, c[1], w], [0, c[0], w]]) { x.save(); x.translate(dy > r * .2 ? r * .06 : 0, dy); shape(); x.strokeStyle = col; x.lineWidth = lw; x.stroke(); x.restore(); }
    x.translate(-r * .03, -r * .08); x.strokeStyle = c[2]; x.lineWidth = w * .2; x.beginPath(); if (v) x.arc(0, 0, r * .8, 3.5, 5); else { x.moveTo(-r * .72, -r * .72); x.lineTo(-r * .2, -r * .2); x.moveTo(r * .72, -r * .72); x.lineTo(r * .2, -r * .2); } x.stroke(); x.restore();
  }
  function slot(x, a, b, size, on) { const q = size / 12; box(x, a, b, size, size, q, on ? '#c98a1c' : '#8d5a2b'); box(x, a, b + q * .45, size, size - q * .45, q, on ? '#ffd766' : '#e9c18a'); box(x, a + q * .3, b + q * .5, size - q * .6, size - q * .85, q * .8, on ? '#f6bf3f' : '#b98247'); }
  /* painted wooden ships seen from above, bow to the right: flat colours with a darker side below, like the X and O.
     k = 0 carrier, 1 battleship, 2 cruiser, 3 submarine, 4 patrol boat; [hull, side, deck] */
  const PAINT = [['#5d7383', '#33434f', '#9db1bd'], ['#d8262c', '#8a1217', '#d9a860'], ['#2563d8', '#143a86', '#d9a860'], ['#f2b705', '#a87400', '#ffd44d'], ['#1f9d4d', '#0c5a2c', '#d9a860']], WRECK = ['#4a413d', '#231e1c', '#6b5d55'];
  function ship(x, k, len, c, sunk, v) {
    const L = len * c - 8, h = c * (k === 3 ? .56 : .7), l = -L / 2, [hull, side, deck] = sunk ? WRECK : PAINT[k], cream = sunk ? '#8d827a' : '#fdfbf0', shade = sunk ? '#3a322f' : '#b9b09a', dark = '#2b2f38';
    const down = (d, f) => { x.save(); x.translate(v ? -d : 0, v ? 0 : d); f(); x.restore(); }; /* "below" on the screen, also for a ship that stands upright */
    const body = (g, col) => { const a = l + g, e = L / 2 - g, t = h / 2 - g, bow = k === 0 ? c * .4 : c * .8; x.beginPath(); if (k === 3) x.roundRect(a, -t, e - a, 2 * t, t); else { x.moveTo(a + 6, -t); x.lineTo(e - bow, -t); x.quadraticCurveTo(e - bow * .3, -t * .85, e, 0); x.quadraticCurveTo(e - bow * .3, t * .85, e - bow, t); x.lineTo(a + 6, t); x.quadraticCurveTo(a, t, a, t - 6); x.lineTo(a, 6 - t); x.quadraticCurveTo(a, -t, a + 6, -t); } x.fillStyle = col; x.fill(); };
    const block = (a, w, b) => { down(2, () => box(x, a, -b / 2, w, b, 3, shade)); box(x, a, -b / 2, w, b, 3, cream); }, funnel = a => { down(1.6, () => disc(x, a, 0, 4.6, side)); disc(x, a, 0, 4.6, hull); disc(x, a, 0, 2.1, dark); };
    const gun = (a, d) => { box(x, d > 0 ? a : a - 13, -1.9, 13, 3.8, 1.5, dark); down(1.6, () => disc(x, a, 0, 5.6, shade)); disc(x, a, 0, 5.6, cream); };
    down(5, () => body(-.5, '#00000038')); down(3, () => body(0, side)); body(0, hull); body(3.6, deck);
    if (k === 0) { x.setLineDash([9, 6]); stroke(x, l + 12, 2.5, L / 2 - 20, 2.5, cream, 2.4); x.setLineDash([]); down(2, () => box(x, -8, -h / 2 + 3, 34, 6, 2, shade)); box(x, -8, -h / 2 + 3, 34, 6, 2, cream); }
    else if (k === 3) { block(-11, 22, 10); disc(x, 5, 0, 2, dark); x.fillStyle = side; x.fillRect(l + 5, -h / 2 - 2, 4, h + 4); }
    else if (k === 4) { block(-16, 18, 12); disc(x, -3, 0, 2.2, dark); gun(10, 1); }
    else { block(-c * .5, c * (k === 1 ? 1.15 : .9), 13); funnel(-c * .22); if (k === 1) funnel(c * .28); gun(l + 17, -1); gun(L / 2 - (k === 1 ? 36 : 29), 1); }
  }
  function drawShip(x, x0, y0, c, s, k, sunk) { x.save(); x.translate(x0 + (s.x + (s.v ? .5 : s.len / 2)) * c, y0 + (s.y + (s.v ? s.len / 2 : .5)) * c - 1); if (s.v) x.rotate(-Math.PI / 2); ship(x, k, s.len, c, sunk, s.v); x.restore(); }
  const burst = (x, cx, cy, r, n, col, turn) => { x.beginPath(); for (let i = 0; i < n * 2; i++) { const a = turn + i * Math.PI / n, d = i % 2 ? r * .55 : r; x.lineTo(cx + d * Math.cos(a), cy + d * Math.sin(a)); } x.closePath(); x.fillStyle = col; x.fill(); };
  function boom(x, cx, cy, r) { burst(x, cx, cy, r, 9, '#c8261b', .2); burst(x, cx, cy, r * .78, 8, '#ff8a1f', .5); burst(x, cx, cy, r * .5, 7, '#ffe066', .1); disc(x, cx, cy, r * .18, '#fff'); }
  function splash(x, cx, cy, r) { disc(x, cx, cy, r, '#ffffff26'); x.strokeStyle = '#ffffffb0'; x.lineWidth = 1.6; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke(); x.beginPath(); x.arc(cx, cy, r * .6, 0, 7); x.stroke(); disc(x, cx, cy, r * .28, '#fff'); }
  /* 0..1 since the last move; asks for another frame while it runs */
  function moving(ms) { const t = Math.min(1, (performance.now() - animFrom) / ms); if (t < 1) redraw(); return 1 - (1 - t) ** 3; }
  function redraw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }
  function draw() {
    if (!canvas || !canvas.isConnected || !G) return; const [W, H] = DIM[G.kind], x = canvas.getContext('2d'); 
    x.setTransform(2, 0, 0, 2, 72, 72); x.clearRect(-36, -36, W + 72, H + 72); x.textBaseline = 'middle'; x.lineCap = 'butt'; x.globalAlpha = 1; x.setLineDash([]); board(x, G.kind, W, H);
    if (G.cover !== null) { text(x, 'Pass the screen to ' + G.seats[G.cover], W / 2, 180, 24); text(x, G.note || 'No peeking!', W / 2, 215, 14, '#ffffffb0'); canvas.style.cursor = 'default'; return; }
    canvas.style.cursor = DRAW[G.kind](x) ? 'pointer' : 'default';
  }
  const cell = p => { const c = Math.floor((p.x - 20) / 120), r = Math.floor((p.y - 20) / 120); return c >= 0 && c < 3 && r >= 0 && r < 3 ? r * 3 + c : -1; };
  function cue(x, cx, cy, a, len) { const c = Math.cos(a), s = Math.sin(a), l = (p, q, col, w) => stroke(x, cx + c * p, cy + s * p, cx + c * q, cy + s * q, col, w); const h = len / 2;
    x.save(); x.translate(3, 4); l(-h, h, '#00000040', 9); x.restore(); l(-h, h, '#d9a860', 8); l(h * .2, h, '#4a2412', 9); l(-h - 5, -h, '#3f8fd0', 8); }
  const SEA = { mine: 40, enemy: 434, y: 42, c: 34 };
  const gridCell = (p, x0) => { const c = Math.floor((p.x - x0) / SEA.c), r = Math.floor((p.y - SEA.y) / SEA.c); return c >= 0 && c < 10 && r >= 0 && r < 10 ? r * 10 + c : -1; };
  function seaGrid(x, x0, b, title, ships) {
    const { y, c } = SEA; text(x, title, x0 + 170, 13, 14); box(x, x0 - 4, y - 4, 348, 348, 7, '#1b2a35'); box(x, x0 - 2, y - 2, 344, 344, 5, '#5f7f92'); box(x, x0, y, 340, 340, 3, '#2380ae');
    for (let i = 0; i < 10; i++) for (let j = i % 2; j < 10; j += 2) { x.fillStyle = '#ffffff0d'; x.fillRect(x0 + j * c, y + i * c, c, c); }
    for (let i = 1; i < 10; i++) { stroke(x, x0 + i * c, y, x0 + i * c, y + 340, '#ffffff38', 1); stroke(x, x0, y + i * c, x0 + 340, y + i * c, '#ffffff38', 1); }
    for (let i = 0; i < 10; i++) { text(x, 'ABCDEFGHIJ'[i], x0 + (i + .5) * c, y - 11, 10, '#ffffffc8'); text(x, i + 1, x0 - 13, y + (i + .5) * c, 10, '#ffffffc8'); }
    for (const [s, a] of ships) { x.globalAlpha = a; drawShip(x, x0, y, c, s, b.ships.indexOf(s), sea.cellsOf(s).every(q => b.shots[q] === 3)); x.globalAlpha = 1; }
    b.shots.forEach((v, i) => { if (!v) return; const cx = x0 + (i % 10 + .5) * c, cy = y + (Math.floor(i / 10) + .5) * c, now = i === b.last ? moving(320) : 1;
      if (v === 1) splash(x, cx, cy, 10 * (.3 + .7 * now)); else if (v === 2) boom(x, cx, cy, 14 * (1.7 - .7 * now)); else boom(x, cx, cy, 8 * (2 - now));
      if (i === b.last) { x.strokeStyle = '#ffe066'; x.lineWidth = 2; x.strokeRect(x0 + (i % 10) * c + 1, y + Math.floor(i / 10) * c + 1, c - 2, c - 2); } });
  }
  /* --- uno cards: flat colours with a darker side below, cream like the billiard balls. Drawn once per card, large (100 x 150 units, 3x), then only copied --- */
  const TONE = [['#d8262c', '#8a1217'], ['#f2b705', '#b07a00'], ['#1f9d4d', '#0c5a2c'], ['#2563d8', '#143a86']], CREAM = '#fdfbf0', NIGHT = ['#2d2740', '#15121f'], sprites = {};
  function cardSprite(k) {
    const key = k ? k.c + '|' + k.v : 'back'; if (sprites[key]) return sprites[key];
    const c = sprites[key] = document.createElement('canvas'); c.width = 324; c.height = 474; const x = c.getContext('2d'); x.scale(3, 3); x.translate(54, 79); x.lineJoin = 'round'; x.lineCap = 'round'; x.textAlign = 'center'; x.textBaseline = 'middle';
    /* everything on a card is drawn twice: its dark side a little lower, then the thing itself */
    const twice = (d, dark, main, f) => { x.save(); x.translate(0, d); f(dark, 1); x.restore(); f(main, 0); };
    const word = (t, cx, cy, size, main, dark, d) => { x.font = 'bold ' + size + 'px "Ubuntu Custom", ' + FONT; twice(d, dark, main, col => { x.fillStyle = x.strokeStyle = col; x.lineWidth = size * .07; x.strokeText(t, cx, cy); x.fillText(t, cx, cy); }); };
    const oval = (rx, ry, col) => { x.save(); x.rotate(.48); x.beginPath(); x.ellipse(0, 0, rx, ry, 0, 0, 7); x.restore(); if (col) { x.fillStyle = col; x.fill(); } };
    const four = (rx, ry) => { x.save(); oval(rx, ry); x.clip(); [[0, -1, -1], [3, 0, -1], [1, -1, 0], [2, 0, 0]].forEach(([i, a, b]) => { x.fillStyle = TONE[i][0]; x.fillRect(a * 80, b * 80, 80, 80); }); x.fillStyle = CREAM; const w = rx * .11; x.fillRect(-80, -w / 2, 160, w); x.fillRect(-w / 2, -80, w, 160); x.restore(); };
    const stop = (s, main, dark, d) => twice(d, dark, main, col => { x.strokeStyle = col; x.lineWidth = 9 * s; x.beginPath(); x.arc(0, 0, 21 * s, 0, 7); x.moveTo(-14 * s, 14 * s); x.lineTo(14 * s, -14 * s); x.stroke(); });
    const swap = (s, main, dark, d) => twice(d, dark, main, col => { x.fillStyle = x.strokeStyle = col; x.lineWidth = 3 * s; for (const t of [0, Math.PI]) { x.save(); x.rotate(t - .6); x.beginPath(); [[-19, -8], [-19, -15], [3, -15], [3, -23], [20, -11.5], [3, -1], [3, -8]].forEach(([a, b], i) => i ? x.lineTo(a * s, b * s) : x.moveTo(a * s, b * s)); x.closePath(); x.fill(); x.stroke(); x.restore(); } });
    const mini = (a, b, s, t) => { x.save(); x.translate(a, b); x.rotate(.16); box(x, -11.5 * s, -17.5 * s, 23 * s, 37 * s, 5 * s, t[1]); box(x, -10 * s, -16 * s, 20 * s, 31 * s, 4 * s, CREAM); box(x, -7.5 * s, -13.5 * s, 15 * s, 26 * s, 2.5 * s, t[0]); x.restore(); };
    const t = k && k.c < 4 ? TONE[k.c] : NIGHT;
    box(x, -50, -71, 100, 146, 12, '#a89f88'); box(x, -50, -75, 100, 145, 12, CREAM); box(x, -42, -67, 84, 129, 7, t[1]); box(x, -42, -63.5, 84, 125.5, 7, t[0]);
    x.save(); x.translate(0, -2.5); oval(33, 56, k && k.c === 4 ? CREAM : k ? CREAM : TONE[0][0]);
    if (!k) { x.save(); x.rotate(-.34); word('UNO', 0, 0, 38, CREAM, TONE[0][1], 4); x.restore(); }
    else if (k.v === 'wild') four(29, 52); else if (k.v === '+4') { mini(13, -19, .95, TONE[3]); mini(-9, -9, .95, TONE[2]); mini(11, 9, .95, TONE[0]); mini(-11, 18, .95, TONE[1]); }
    else if (k.v === '+2') { mini(9, -9, 1.35, t); mini(-9, 9, 1.35, t); } else if (k.v === 'skip') stop(1.1, t[0], t[1], 4); else if (k.v === 'reverse') swap(1.15, t[0], t[1], 4);
    else { word(String(k.v), 0, 3, 74, t[0], t[1], 4.5); if (k.v === 6 || k.v === 9) twice(3, t[1], t[0], col => box(x, -14, 33, 28, 5, 2.5, col)); }
    x.restore(); if (!k) return c;
    for (const turn of [0, 1]) { x.save(); x.translate(turn ? 30 : -30, turn ? 48 : -50); if (turn) x.rotate(Math.PI); const dark = t[1], d = turn ? -1.8 : 1.8;
      if (k.v === 'skip') stop(.36, CREAM, dark, d); else if (k.v === 'reverse') swap(.4, CREAM, dark, d); else if (k.v === 'wild') { oval(7, 11, CREAM); four(5.6, 9.6); } else word(String(k.v), k.v[0] === '+' ? 2 : 0, 0, k.v[0] === '+' ? 19 : 23, CREAM, dark, d); x.restore(); }
    return c;
  }
  function unoCard(x, k, cx, cy, h, dim, rot) {
    const f = h / 150; x.save(); x.imageSmoothingQuality = 'high'; x.translate(cx, cy); if (rot) x.rotate(rot);
    box(x, -46 * f, -68 * f, 100 * f, 148 * f, 12 * f, '#00000038');
    x.drawImage(cardSprite(k), -54 * f, -79 * f, 108 * f, 158 * f); if (dim) box(x, -50 * f, -75 * f, 100 * f, 150 * f, 11 * f, '#150a2a66'); x.restore();
  }
  const mySeat = () => G.level === null ? G.seen : 0;
  const HAND = 112;
  function handSpots() { const h = G.s.hands[mySeat()].slice().sort((a, b) => a.c - b.c || String(a.v).localeCompare(String(b.v))), n = h.length - 1, gap = Math.min(64, 620 / Math.max(1, n)), turn = Math.min(.05, .34 / Math.max(1, n));
    return h.map((k, i) => { const a = (i - n / 2) * turn; return { k, a, x: 400 + (i - n / 2) * gap, y: 330 + 300 * a * a }; }); }
  function overHand(p) { const l = handSpots(); for (let i = l.length - 1; i >= 0; i--) { const q = l[i], dx = p.x - q.x, dy = p.y - q.y, u = dx * Math.cos(q.a) + dy * Math.sin(q.a), v = dy * Math.cos(q.a) - dx * Math.sin(q.a); if (Math.abs(u) < 37 && v > -70 && v < 60) return q; } return null; }
  const others = () => { const n = G.seats.length, me = mySeat(); return Array.from({ length: n - 1 }, (_, i) => ({ seat: (me + i + 1) % n, x: 800 * (i + .5) / (n - 1) + (n === 2 ? 130 : n === 4 ? (i - 1) * 6 : 0), y: 42 })); };
  const DECK = { x: 325, y: 180 }, PILE = { x: 455, y: 180 }, picks = () => TONE.map((c, i) => ({ c, i, x: 310 + i * 60, y: 195 }));
  const near = (p, q, w, h) => Math.abs(p.x - q.x) < w && Math.abs(p.y - q.y) < h;
  const DRAW = {
    ttt(x) {
      const s = G.s, hover = myTurn() ? cell(mouse) : -1, hot = hover >= 0 && s.cells[hover] === null;
      s.cells.forEach((v, i) => { const a = 20 + i % 3 * 120, b = 20 + Math.floor(i / 3) * 120, win = s.line && s.line.includes(i); slot(x, a + 5, b + 5, 110, win);
        if (v === null) { if (hot && i === hover) { x.globalAlpha = .35; piece(x, s.turn, a + 60, b + 58, 34); x.globalAlpha = 1; } return; }
        const t = i === s.last ? moving(250) : 1; x.globalAlpha = s.line && !win ? .5 : .3 + .7 * t; piece(x, v, a + 60, b + 58, 36 + 26 * (1 - t)); x.globalAlpha = 1; });
      return hot;
    },
    sea(x) {
      const s = G.s, me = G.setup !== null ? G.setup : G.level === null ? G.seen : 0, mine = s.boards[me], foe = s.boards[1 - me];
      seaGrid(x, SEA.mine, mine, 'Your fleet', mine.ships.map((q, i) => [q, drag && drag.i === i ? .35 : 1]));
      if (G.setup !== null) {
        if (drag) { const q = drag.ship, w = (q.v ? 1 : q.len) * SEA.c, h = (q.v ? q.len : 1) * SEA.c; box(x, SEA.mine + q.x * SEA.c, SEA.y + q.y * SEA.c, w, h, 5, sea.fits(mine.ships, q, drag.i) ? '#7dffa8a0' : '#ff5a5ec0'); drawShip(x, SEA.mine, SEA.y, SEA.c, q, drag.i, false); }
        box(x, 474, 118, 260, 128, 10, '#0c2c4099');
        text(x, 'Place your fleet', 604, 150, 24); text(x, 'Drag a ship to move it', 604, 190, 15, '#ffffffc0'); text(x, 'Click a ship to turn it', 604, 214, 15, '#ffffffc0');
        const c = gridCell(mouse, SEA.mine); return !!drag || mine.ships.some(q => sea.cellsOf(q).includes(c));
      }
      const down = sea.sunk(foe); seaGrid(x, SEA.enemy, foe, 'Enemy waters', foe.ships.filter(q => over() || down.includes(q)).map(q => [q, down.includes(q) ? 1 : .5]));
      const c = myTurn() ? gridCell(mouse, SEA.enemy) : -1, hot = c >= 0 && !foe.shots[c];
      if (hot) { const cx = SEA.enemy + (c % 10 + .5) * SEA.c, cy = SEA.y + (Math.floor(c / 10) + .5) * SEA.c; x.strokeStyle = '#fff'; x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, 10, 0, 7); x.stroke(); stroke(x, cx - 15, cy, cx + 15, cy, '#fff', 1.5); stroke(x, cx, cy - 15, cx, cy + 15, '#fff', 1.5); }
      return hot;
    },
    uno(x) {
      const s = G.s, me = mySeat(), t = moving(300), play = s.log.find(l => l.t === 'play'), list = others(); let hot = false;
      for (const o of list) {
        const n = s.hands[o.seat].length, w = Math.min(84, 800 / list.length - 70), show = Math.min(n, 12), gap = show > 1 ? Math.min(12, w / (show - 1)) : 0, on = !over() && s.turn === o.seat;
        if (on) { const z = Math.min(75, 400 / list.length - 4); box(x, o.x - z, 6, 2 * z, 92, 10, '#d9a531'); box(x, o.x - z + 2, 8, 2 * z - 4, 88, 8, '#6d49a8'); }
        for (let i = 0; i < show; i++) { const a = (i - (show - 1) / 2) * Math.min(.07, .5 / show); unoCard(x, over() ? s.hands[o.seat][i] : null, o.x + (i - (show - 1) / 2) * gap, o.y + 60 * a * a, 58, false, a); }
        text(x, G.seats[o.seat] + ' \u00b7 ' + n, o.x, o.y + 43, 12, on ? '#ffe08a' : '#fff'); if (n === 1) text(x, s.risk === o.seat ? 'forgot to call uno?' : 'UNO!', o.x, o.y + 64, 11, '#ffe08a');
      }
      /* playing direction and current colour */
      const tint = TONE[s.color][0], mid = (DECK.x + PILE.x) / 2, my = PILE.y; x.lineCap = 'round';
      for (const a of [0, Math.PI]) { x.strokeStyle = CREAM; x.lineWidth = 5; x.beginPath(); x.ellipse(mid, my, 178, 80, 0, a - .5, a + .5); x.stroke(); const e = a + .5 * s.dir, ex = mid + 178 * Math.cos(e), ey = my + 80 * Math.sin(e), g = Math.atan2(80 * Math.cos(e) * s.dir, -178 * Math.sin(e) * s.dir), at = (d, k) => [ex + d * Math.cos(g + k), ey + d * Math.sin(g + k)]; x.fillStyle = CREAM; x.beginPath(); x.moveTo(...at(16, 0)); x.lineTo(...at(11, 2)); x.lineTo(...at(11, -2)); x.fill(); }
      x.lineCap = 'butt';
      for (let i = Math.min(4, s.deck.length); i > 0; i--) unoCard(x, null, DECK.x - i * 1.6 + 1.6, DECK.y - i * 1.6 + 1.6, 104);
      disc(x, PILE.x, PILE.y + 4, 72, TONE[s.color][1]); disc(x, PILE.x, PILE.y, 72, tint);
      const lean = k => ((k.id * 37) % 23 - 11) * .018, last = uno.top(s), fly = t < 1 && play && s.pile.length > 1; s.pile.slice(-4, -1).forEach(k => unoCard(x, k, PILE.x + lean(k) * 22, PILE.y - lean(k) * 14, 104, false, lean(k) * 1.6));
      if (fly) { const o = list.find(q => q.seat === play.seat) || { x: 400, y: 330 }, z = (o.y > 200 ? HAND : 58) * (1 - t) + 104 * t; unoCard(x, last, o.x + (PILE.x - o.x) * t, o.y + (PILE.y - o.y) * t, z, false, lean(last) * .5 + (1 - t) * .6); } else unoCard(x, last, PILE.x, PILE.y, 104, false, lean(last) * .5);
      const mine = myTurn(), at = mine && !wild ? overHand(mouse) : null;
      for (const q of handSpots()) { const ok = mine && uno.can(s, me, q.k), up = at && at.k === q.k && ok; if (up) hot = true; const d = up ? 20 : ok ? 9 : 0; unoCard(x, q.k, q.x + Math.sin(q.a) * d, q.y - d, HAND, mine && !ok, q.a); }
      if (mine && !wild && s.drawn === null && near(mouse, DECK, 36, 53)) hot = true;
      if (wild) { box(x, 254, 122, 292, 124, 13, '#d9a531'); box(x, 257, 125, 286, 118, 11, '#241640'); text(x, 'Pick a colour', 400, 145, 14); for (const q of picks()) { const h = near(mouse, q, 24, 30), z = h ? 27 : 24; if (h) hot = true; box(x, q.x - z, q.y + 3 - z, 2 * z, 2 * z, 9, '#fff'); box(x, q.x - z + 3, q.y + 6 - z, 2 * z - 6, 2 * z - 6, 7, TONE[q.i][0]); } }
      return hot;
    }
  };

  /* --- mouse on the table --- */
  const point = e => { const r = canvas.getBoundingClientRect(); return { x: canvas.width / 2 * (e.clientX - r.left) / r.width - 36, y: 472 * (e.clientY - r.top) / r.height - 36 }; };
  function onDown(e) {
    mouse = point(e); if (!G || e.button) return;
    if (G.setup !== null && G.cover === null) {
      const c = gridCell(mouse, SEA.mine), ships = G.s.boards[G.setup].ships, i = ships.findIndex(q => sea.cellsOf(q).includes(c)); if (i < 0) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { } drag = { i, ship: { ...ships[i] }, dx: c % 10 - ships[i].x, dy: Math.floor(c / 10) - ships[i].y, moved: false }; redraw(); return;
    }
    if (!myTurn()) return;
    if (G.kind === 'ttt') { const c = cell(mouse); if (c >= 0 && ttt.play(G.s, c)) changed(true); }
    else if (G.kind === 'sea') { const c = gridCell(mouse, SEA.enemy); if (c >= 0) shot(c); }
    else if (wild) { const q = picks().find(k => near(mouse, k, 25, 30)), k = wild; wild = null; if (q) throwCard(k, q.i); else render(); }
    else { const q = overHand(mouse); if (q) { if (uno.can(G.s, G.s.turn, q.k)) throwCard(q.k); } else if (near(mouse, DECK, 36, 53)) drawCard(); }
  }
  function onMove(e) {
    mouse = point(e);
    if (drag) { const q = drag.ship, x = Math.floor((mouse.x - SEA.mine) / SEA.c) - drag.dx, y = Math.floor((mouse.y - SEA.y) / SEA.c) - drag.dy; if (x !== q.x || y !== q.y) { q.x = x; q.y = y; drag.moved = true; } }
    redraw();
  }
  function onUp() {
    if (!drag) return; const ships = G.s.boards[G.setup].ships, d = drag, old = ships[d.i]; drag = null;
    if (d.moved) { if (sea.fits(ships, d.ship, d.i)) ships[d.i] = d.ship; }
    else for (const k of [0, -1, 1, -2, 2, -3, 3, -4, 4]) { /* turn; slide along when there is no room */ const q = { ...old, v: !old.v }; if (q.v) q.y += k; else q.x += k; if (sea.fits(ships, q, d.i)) { ships[d.i] = q; break; } }
    redraw();
  }
  function drawCard() { if (myTurn() && uno.draw(G.s, rnd)) changed(true); }

  /* --- window parts, with the classes of the hotel itself --- */
  const el = (cls, txt, click, title) => { const e = document.createElement('div'); e.className = cls; if (txt !== undefined) e.textContent = txt; if (click) e.addEventListener('click', click); if (title) e.title = title; return e; };
  const btn = (txt, click, kind) => el('d-flex align-items-center justify-content-center btn btn-' + (kind || 'primary') + ' btn-sm', txt, click);
  const line = (t, bold) => el('d-inline text-black text-center' + (bold ? ' fw-bold' : ''), t);
  const go = id => { tab = id; wild = drag = null; render(); think(); };
  /* leaving the billiards menu while waiting for an opponent: cancel that, otherwise a match starts out of nowhere */
  const back = () => btn('Back', () => { if (tab === 'pool') { const c = card.querySelector('.content-area:not(.__bjs_vak)>.btn-danger'); if (c) c.click(); } go('hub'); }, 'danger');
  /* small table per game for the hub, 268 x 168 */
  const ART = {
    pool(x) { [[150, 84, 1], [172, 71, 11], [172, 97, 3], [194, 58, 6], [194, 84, 8], [194, 110, 14]].forEach(([a, b, n]) => ball(x, a, b, 12.5, BALL[n > 8 ? n - 8 : n], n)); cue(x, 40, 84, Math.PI, 76); ball(x, 98, 84, 12.5, BALL[0]); },
    ttt(x) { [0, null, 1, null, 0, 1, null, null, 0].forEach((v, i) => { const a = 72 + i % 3 * 42, b = 22 + Math.floor(i / 3) * 42; slot(x, a, b, 39); if (v !== null) piece(x, v, a + 19.5, b + 18.5, 12.5); }); },
    sea(x) { drawShip(x, 38, 26, 32, { x: 0, y: 0, len: 4, v: false }, 1, false); drawShip(x, 38, 26, 32, { x: 1, y: 2.4, len: 5, v: false }, 0, false); boom(x, 118, 43, 19); splash(x, 208, 46, 12); splash(x, 48, 110, 12); splash(x, 226, 78, 9); },
    uno(x) { [[{ c: 0, v: 7 }, -.36], [{ c: 1, v: 'reverse' }, -.1], [{ c: 3, v: '+2' }, .12], [{ c: 4, v: 'wild' }, .34]].forEach(([k, a]) => { x.save(); x.translate(134, 230); x.rotate(a * 1.25); unoCard(x, k, 0, -142, 96); x.restore(); }); }
  };
  function hub() {
    const grid = el('__bjs_hub'); GAMES.forEach(([id, name]) => {
      const t = el('__bjs_tegel', undefined, () => go(id)), c = document.createElement('canvas'); c.width = 536; c.height = 336; const x = c.getContext('2d'); x.scale(2, 2); x.textBaseline = 'middle';
      if (id !== 'pool') { x.save(); x.scale(.5, .5); x.translate(36, 36); board(x, id, 464, 264); x.restore(); }
      else { for (const [m, col] of [[0, '#5b3216'], [3, '#7a4722'], [10, '#0c5f45'], [15, '#128262']]) { x.fillStyle = col; x.fillRect(m, m, 268 - 2 * m, 168 - 2 * m); } for (const a of [13, 255]) for (const b of [13, 155]) disc(x, a, b, 9, '#0b0b0b'); }
      ART[id](x); t.append(c, btn(name)); grid.append(t);
    }); return [line('What do you want to play?', true), grid];
  }
  function menu() {
    const list = [line('Who do you want to play against?', true)], n = () => tab === 'uno' ? players : 2;
    if (tab === 'uno') {
      const row = el('d-flex gap-1'); for (let i = 2; i <= 6; i++) { const b = btn(i, () => { players = i; try { localStorage.setItem(KEY, JSON.stringify({ players })); } catch (e) { } render(); }, i === players ? 'success' : 'primary'); b.classList.add('__bjs_vol'); row.append(b); }
      list.unshift(line('How many players?', true), row);
    }
    const s = tab === 'uno' && players > 2 ? ' bots' : ' bot'; for (const [l, t] of [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]) list.push(btn(t + s, () => start(tab, l, n())));
    list.push(line('Together', true), btn((n() === 2 ? 'Two' : n()) + ' players, one screen', () => start(tab, null, n()), 'success'), back()); return list;
  }
  function status() {
    const s = G.s, name = i => G.seats[i]; if (G.cover !== null) return name(G.cover) + ' is up.';
    if (s.winner !== null) return s.winner === 'draw' ? 'Draw!' : name(s.winner) + ' wins!';
    if (G.setup !== null) return name(G.setup) + ' is placing ships.';
    if (G.kind === 'uno') {
      const say = s.log.map(l => ({ forgot: name(l.seat) + ' forgot to call uno: +' + l.n + '.', take: name(l.seat) + ' takes ' + l.n + '.', skip: name(l.seat) + ' is skipped.', draw: name(l.seat) + ' draws a card.', keep: name(l.seat) + ' keeps the card.' })[l.t]).filter(Boolean);
      return say.concat(name(s.turn) + ' is up.', myTurn() && s.drawn !== null ? 'Play the new card or keep it.' : myTurn() && !uno.options(s).length ? 'No card fits: draw one.' : []).join(' ');
    }
    return (G.note ? G.note + ' ' : '') + name(s.turn) + ' is up.';
  }
  function bar() {
    const row = el('d-flex gap-2 align-items-center'), s = G.s, add = b => { row.append(b); return b; };
    const mid = add(el('d-flex gap-2 __bjs_vol'));
    if (G.cover !== null) mid.append(btn('Show my ' + (G.kind === 'uno' ? 'cards' : 'fleet'), () => { G.seen = G.cover; G.cover = null; changed(); }, 'success'));
    else if (G.setup !== null) mid.append(btn('Shuffle', () => { G.s.boards[G.setup].ships = sea.layout(rnd); render(); }), btn('Ready', ready, 'success'));
    else if (G.kind === 'uno' && !over()) {
      const me = mySeat(), can = myTurn(), h = s.hands[me].length, d = btn(s.drawn !== null && can ? 'Keep card' : 'Draw a card', () => { if (!myTurn()) return; if (G.s.drawn !== null) { uno.pass(G.s); wild = null; changed(true); } else drawCard(); });
      const u = btn(s.said[me] && h <= 2 ? 'UNO called' : 'UNO!', () => { if (uno.call(G.s, mySeat())) render(); }, 'danger'); d.classList.toggle('disabled', !can); u.classList.toggle('disabled', s.said[me] || h > 2 || h === 2 && !can); u.title = 'Call this before you play your second to last card, or before the next player moves'; mid.append(d, u);
    }
    if (over()) add(btn('Play again', round, 'success')); add(btn('Stop', () => { clearTimeout(timer); G = null; wild = drag = null; render(); }, 'danger')); return row;
  }
  function ready() {
    drag = null; if (G.level === null && G.setup === 0) { G.setup = 1; G.cover = G.seen = 1; changed(); return; }
    G.setup = null; G.seen = 0; if (secret()) G.seen = G.cover = G.s.turn; changed();
  }
  function render() {
    if (!pane) return; const busy = G && G.kind === tab; card.setAttribute('data-ghkspel', tab === 'pool' ? 'pool' : busy ? tab : 'menu');
    const h = card.querySelector('.nitro-card-header-text'); if (h) { if (!h.dataset.ghk) h.dataset.ghk = h.textContent; const title = tab === 'hub' ? 'Games' : tab === 'pool' ? h.dataset.ghk : GAMES.find(t => t[0] === tab)[1]; if (h.textContent !== title) h.firstChild.nodeValue = title; }
    if (!busy) { pane.replaceChildren(...(tab === 'hub' ? hub() : tab === 'pool' ? [back()] : menu())); fit(); return; }
    const bars = el('d-flex gap-2'); G.seats.forEach((n, i) => {
      const s = G.s, on = s.winner !== null ? s.winner === i : (G.cover !== null ? G.cover : G.setup !== null ? G.setup : s.turn) === i, p = el('d-flex gap-1 align-items-center billiards-player __bjs_vol' + (on ? ' active' : '')); p.append(el('d-inline text-black fw-bold text-truncate', n), el('d-inline text-black', G.wins[i]));
      const r = el('d-flex gap-1 ms-auto align-items-center'); if (G.kind === 'sea') sea.left(s.boards[i]).forEach(l => { const b = el('__bjs_schip'); b.style.width = l * 5 + 'px'; r.append(b); }); else if (G.kind === 'uno') r.append(el('d-inline text-black', s.hands[i].length + (G.seats.length < 5 ? ' cards' : ''))); else { const b = el('d-inline fw-bold', i ? 'O' : 'X'); b.style.color = MARK[i][0]; r.append(b); }
      p.append(r); bars.append(p);
    });
    const wide = (DIM[G.kind][0] + 72) * 2; if (canvas.width !== wide) canvas.width = wide; /* before fit(): it sets the height of the window */
    pane.replaceChildren(bars, canvas, line(status()), bar()); fit(); draw();
  }
  /* every screen in the middle, plus how far the player dragged the window (the hotel keeps that in the transform); never off the screen */
  function fit() {
    if (!card || !card.isConnected) return; card.style.marginLeft = card.style.marginTop = '';
    const r = card.getBoundingClientRect(), t = getComputedStyle(card.closest('.draggable-window') || card).transform, m = t && t !== 'none' ? new DOMMatrix(t) : { e: 0, f: 0 };
    const x = Math.max(5, Math.min((innerWidth - r.width) / 2 + m.e, innerWidth - r.width - 5)), y = Math.max(5, Math.min((innerHeight - r.height) / 2 + m.f, innerHeight - r.height - 5));
    card.style.marginLeft = Math.round(x - r.left) + 'px'; card.style.marginTop = Math.round(y - r.top) + 'px';
  }
  function mount() {
    const c = document.querySelector('.nitro-billiards.billiards-menu'); if (c && c === card && pane.isConnected) return;
    if (!c) { if (card) { clearTimeout(timer); card = pane = null; }
      /* closed: the button opens the hub again, unless a game is still going. A billiards match (window without menu) comes back to its own menu. */
      if (!document.querySelector('.nitro-billiards')) tab = G ? G.kind : 'hub'; return; }
    if (!document.getElementById('__bjs_css')) { const s = document.createElement('style'); s.id = '__bjs_css'; s.textContent =
      '.nitro-billiards.billiards-menu:not([data-ghkspel=pool])>.content-area:not(.__bjs_vak){display:none!important}.nitro-billiards[data-ghkspel=pool]>.__bjs_vak{padding-top:0!important;flex-shrink:0;height:auto}' +
      /* the hotel's own match window: both players at full width pushed player 2 out of sight */
      '.nitro-billiards:not(.billiards-menu) .billiards-player{flex:1 1 0;width:auto!important}' +
      '.nitro-billiards.billiards-menu[data-ghkspel=sea],.nitro-billiards.billiards-menu[data-ghkspel=uno]{width:min(872px,100vw - 10px,(100vh - 190px)*1.85)}.nitro-billiards.billiards-menu[data-ghkspel=ttt]{width:min(488px,100vw - 10px,100vh - 174px)}' +
      '.nitro-billiards .__bjs_vol{flex:1 1 0;min-width:0}.nitro-billiards .__bjs_vol>.btn{flex:1 1 0}.nitro-billiards .btn.disabled{pointer-events:none}' +
      '.nitro-billiards .__bjs_hub{display:grid;grid-template-columns:1fr 1fr;gap:8px}.nitro-billiards .__bjs_tegel{display:flex;flex-direction:column;gap:4px;cursor:pointer}.nitro-billiards .__bjs_tegel canvas{cursor:pointer}.nitro-billiards .__bjs_tegel:hover canvas{filter:brightness(1.12)}' +
      '.nitro-billiards .__bjs_schip{height:7px;border-radius:4px;background:#8296a3;box-shadow:0 0 0 1px #0004}'; document.head.appendChild(s); }
    if (!canvas) { canvas = document.createElement('canvas'); canvas.id = '__bjs_c'; canvas.width = 1744; canvas.height = 944; canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', () => { drag = null; redraw(); }); canvas.addEventListener('pointerleave', () => { if (!drag) { mouse = { x: -99, y: -99 }; redraw(); } }); }
    card = c; pane = el('d-flex overflow-auto flex-column gap-2 container-fluid content-area __bjs_vak'); c.append(pane); render(); think(); requestAnimationFrame(fit); /* the hotel places its new window just after this */
    if (sizes) sizes.disconnect(); sizes = new ResizeObserver(fit); sizes.observe(c); /* the hotel's own menu changes height too, for example while waiting online */
  }
  window.__BILJSPEL = { core: CORE, info: () => ({ tab, players, mounted: !!pane, wild, G }), spots: () => ({ hand: G && G.kind === 'uno' ? handSpots() : [], DECK, picks: picks(), SEA }), mount, render };
  const boot = () => { if (window.__ghk_onDom) window.__ghk_onDom(mount); mount(); };
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();

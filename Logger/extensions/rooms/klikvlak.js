// Klikvlakken (Interaction > Mouse): one-way doors and floor levers get a flat tile of your own to click on.
//  - the door or lever itself is not drawn ("Meubel zelf verbergen", owner 2026-12-26): only a plate on the floor in
//    its place, drawn above all other furni. Players in front of it or on it are drawn once more, over the plate.
//    It is hidden with furniture_alpha_multiplier 0: the hotel still finds it under the mouse
//  - the tile is pixel art of our own (5 styles), only on your screen. The arrow on it is
//    the way through the door, a lever shows its state / highest state with a lamp for each, and it goes down when you click. A click on it is a click on that
//    furni itself: the canvas is told that the mouse is on it and on nothing else, so the hotel does the rest
//  - "Alleen het vlak telt": the posts of the door and the lever itself do not catch the mouse any more
//  - Ctrl held: a click where a door, lever or tile is only walks to the floor there; the plates stay in sight.
//    That is without rights in the room. With rights:
//  - changing the furni itself through its plate (owner, 2026-12-27): Alt = move, Ctrl = pick up, Shift = turn, also with
//    building off. While Shift is held a small sign shows where the door points after the click
//  - a furni on the mouse goes through it, as if there is no tile
//  - doors inside each other (same place, other direction): one tile, for the door you can take from where you
//    stand. You enter a door at its front, so it is the one with the nearest free front.
//    You see it on the plate: an arrow for every way, the lit one is the door you can take. A click on a dim arrow
//    chooses that door, until you went through it
//  - Shift + click (with rights: Ctrl + Shift) on a door or its plate: you go in and stay standing in it (owner, 2026-12-26). Right after the
//    "enter" the server gets the place of the door as the place to walk to. The next click without Shift takes you out
//  - a click on a door plate is one whole way through (measured 2026-12-26: a second
//    click while you are in the door sends you back to its front or leaves you standing in it). Clicks on the same
//    door are left out until you are through, at the front it goes on by itself, and stuck in it you step out
//  - where two tiles overlap, the one whose middle is nearest to the mouse gets the click. The plates are drawn from back to
//    front, and beside another plate one is never larger than its own tile
// xmouse.js asks over(x, y) what is there, also when this is switched off.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('klikvlak')) return; // hidden in the menu = off
  if (window.__ghk_klikvlak) return;
  const KEY = '__ghk_klikvlak', FLOOR = 10, NS = 'http://www.w3.org/2000/svg', PRESS = 140;
  const KINDS = [['poort', 'Poortjes'], ['hendel', 'Hendels']];
  const COLOURS = [['#b9bcc8', 'Grijs'], ['#ffffff', 'Wit'], ['#6c7cff', 'Paars'], ['#5cc8ff', 'Blauw'], ['#5fd97a', 'Groen'], ['#ffd23f', 'Geel'], ['#ff6fae', 'Roze'], ['#ff5a4f', 'Rood']];
  // ── The tiles themselves ── painted pixel by pixel, so they stay sharp and fit between the furni of the hotel
  const STYLES = [['neon', 'Neon'], ['staal', 'Staal'], ['kristal', 'Kristal'], ['rune', 'Runensteen'], ['snoep', 'Snoep']];
  const rgb = function(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; };
  const mix = function(a, b, t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
  const DARK = [16, 14, 34], WHITE = [255, 255, 255], INK = [18, 17, 28];
  const noise = function(x, y) { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  // A door: a corner arrow for the way through, lit in the colour of the door. Doors inside each other: the same arrow for
  // every way (4 = a cross, 3 = a T), the ones you do not take all in one dark tone (shape chosen by the owner, 2026-12-27)
  function arrow(d, u, v) { // d = the way, u v = the place on the plate, 1 = the edge
    const f = u * d[0] + v * d[1], s = Math.abs(u * d[1] - v * d[0]);
    return s < 0.36 && s < f - 0.05 && f + s > 0.42 && f + s < 0.78;
  }
  // The screen on a lever: its state, dimmer "/ highest", and under it a lamp for each state. Upright: lying
  // on the floor like the plate the digits could not be read
  const DIGIT = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001010010010', '111101111101111', '111101111001111'];
  function glyph(n, x, y, size) { x = Math.floor(x / size); y = Math.floor(y / size); return x >= 0 && x < 3 && y >= 0 && y < 5 && DIGIT[n][y * 3 + x] === '1'; }
  function screen(o, x, y) { // pixels from the middle: 0 = dark, 1 = bright, 2 = dim
    const z = Math.max(1, Math.round(Math.min(o.a, o.b) * 4)), now = String(o.state), top = String(o.max), wide = function(t) { return t.length * 4 * z - z; };
    const all = wide(now) + wide(top) + 4 * z, mid = x;
    x = Math.floor(x + all / 2); y = Math.floor(y + 2.5 * z);
    for (let i = 0; i < now.length; i++) if (glyph(+now[i], x - i * 4 * z, y, z)) return 1;
    x -= wide(now) + z / 2;
    if (y >= 0 && y < 5 * z && x >= 0 && x < 3 * z && Math.floor(x / z) === (y < 2 * z ? 2 : y < 3 * z ? 1 : 0)) return 2;
    x -= 3.5 * z;
    for (let i = 0; i < top.length; i++) if (glyph(+top[i], x - i * 4 * z, y, z)) return 2;
    const n = o.max + 1, lamp = n > 5 ? Math.max(1, z / 2) : z, gap = Math.max(1, z / 2), lx = mid + (n * (lamp + gap) - gap) / 2, k = Math.floor(lx / (lamp + gap));
    return y >= 6 * z && y < 7 * z && k >= 0 && k < n && lx - k * (lamp + gap) < lamp ? (k === o.state ? 1 : 2) : 0;
  }
  const PAINT = {
    neon: function(o, p, c) {
      const hot = mix(c, WHITE, 0.55), body = mix([13, 14, 27], c, 0.07 + 0.1 * Math.max(0, 1 - p.e / 13));
      if (p.side) return p.depth === 2 ? c.concat(1) : mix(DARK, c, 0.12).concat(1);
      if (p.e < 1) return mix(DARK, c, 0.35).concat(1);
      if (p.e < 2) return c.concat(1);
      if (p.e < 3) return hot.concat(1);
      if (p.e < 4) return c.concat(1);
      return (p.grid ? mix(body, c, 0.16) : body).concat(o.solid);
    },
    staal: function(o, p, c) {
      const base = mix([128, 137, 156], [176, 184, 200], noise(Math.floor(p.v * 32), 3) * 0.45 + (p.back + 1) * 0.22);
      if (p.side) return mix(p.left ? [98, 104, 122] : [70, 75, 92], INK, p.depth === p.thick ? 0.85 : 0).concat(1);
      if (p.e < 1) return INK.concat(1);
      if (p.e < 2.2) return (p.rear ? [226, 231, 242] : [152, 160, 178]).concat(1);
      if (p.rivet < 1) return (p.rivet < 0.5 ? [236, 240, 248] : [62, 66, 82]).concat(1);
      if (p.e >= 5 && p.e < 6) return mix(base, INK, 0.5).concat(o.solid);
      if (p.e >= 6 && p.e < 7) return mix(base, WHITE, 0.4).concat(o.solid);
      return base.concat(o.solid);
    },
    kristal: function(o, p, c) {
      if (p.side) return mix(c, DARK, p.depth === p.thick ? 0.75 : p.left ? 0.3 : 0.5).concat(1);
      if (p.e < 1) return mix(c, DARK, 0.65).concat(1);
      if (p.e < 8) return mix(p.edge === 0 ? mix(c, WHITE, 0.62) : p.edge === 1 ? mix(c, WHITE, 0.4) : p.edge === 2 ? c : mix(c, DARK, 0.24), WHITE, p.e < 2 ? 0.35 : 0).concat(Math.max(o.solid, 0.8));
      if (p.e < 9) return mix(c, WHITE, 0.72).concat(1);
      const band = p.dx + p.dy * 0.6, shine = band > -9 && band < -4 || band > -1 && band < 1;
      return mix(c, p.back > 0 ? WHITE : DARK, shine ? 0 : Math.abs(p.back) * 0.16).map(function(n) { return shine ? n + (255 - n) * 0.42 : n; }).concat(o.solid * 0.85);
    },
    rune: function(o, p, c) {
      const n = noise(Math.floor(p.dx / 2), Math.floor(p.dy)), stone = mix([88, 86, 104], [122, 119, 138], n * 0.55 + (p.back + 1) * 0.2);
      if (p.side) return mix(p.left ? [80, 77, 96] : [58, 56, 74], INK, p.depth === p.thick ? 0.8 : n * 0.25).concat(1);
      if (p.e < 1) return INK.concat(1);
      if (p.e < 2.5) return (p.rear ? mix(stone, WHITE, 0.38) : mix(stone, WHITE, 0.14)).concat(1);
      if (p.e >= 5 && p.e < 6.2) return (noise(Math.floor(p.u * 9), Math.floor(p.v * 9)) > 0.3 ? mix(INK, c, 0.62) : mix(stone, INK, 0.45)).concat(1);
      if (Math.abs(p.u * 0.8 + Math.sin(p.v * 17) * 0.035 - 0.27) < 0.016 && p.v < 0.05) return mix(stone, INK, 0.55).concat(o.solid);
      return stone.concat(o.solid);
    },
    snoep: function(o, p, c) {
      if (p.side) return mix(c, DARK, p.depth === p.thick ? 0.72 : p.left ? 0.3 : 0.42).concat(1);
      if (p.e < 1) return mix(c, DARK, 0.6).concat(1);
      if (p.rear && p.e >= 3 && p.e < 5 && Math.abs(p.dx) > 4) return mix(c, WHITE, 0.8).concat(1);
      if (p.e < 2) return mix(c, WHITE, p.rear ? 0.55 : 0.2).concat(1);
      return mix(c, p.back > 0 ? WHITE : DARK, Math.abs(p.back) * (p.back > 0 ? 0.34 : 0.14)).concat(o.solid);
    }
  };
  const WAYS = [[0, 1], [0, 1], [-1, 0], [-1, 0], [0, -1], [0, -1], [1, 0], [1, 0]]; // direction of a door -> the way through
  // The small upright sign on the front corner: an arrow of where the door points after a turn, while Shift is held
  const CORNER = ['10001', '01001', '00101', '00011', '11111']; // an arrow to the bottom right, turned over for the other three
  function badge(o) { // x, y, a, b, dir, colour as in paint
    const z = Math.max(1, Math.round(Math.min(o.a, o.b) * 4)), b = z > 1 ? 3 : 2;
    const w = 5 * z + b * 2, h = 5 * z + b * 2, rim = mix(rgb(o.colour), WHITE, 0.35), ink = mix(rgb(o.colour), WHITE, 0.45), out = new Uint8ClampedArray(w * h * 4);
    const to = WAYS[o.dir & 7], right = to[0] * o.x[0] + to[1] * o.y[0] > 0, down = to[0] * o.x[1] + to[1] * o.y[1] > 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if ((x === 0 || x === w - 1) && (y === 0 || y === h - 1)) continue;
      let col = INK;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) col = rim;
      else {
        const u = Math.floor((x - b) / z), v = Math.floor((y - b) / z);
        if (u >= 0 && u < 5 && v >= 0 && v < 5 && CORNER[down ? v : 4 - v][right ? u : 4 - u] === '1') col = ink;
      }
      const i = (y * w + x) * 4;
      out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = 255;
    }
    const low = Math.ceil(o.a * Math.abs(o.x[1]) + o.b * Math.abs(o.y[1])) + Math.max(2, Math.round(Math.abs(o.z[1]) * 0.15));
    return { w: w, h: h, left: -Math.round(w / 2), top: low - h, data: out };
  }
  // o: x, y, z (pixels of one step), a, b (half the size in tiles), style, colour, solid 0-1, kind, dir 0-7, state, max
  function paint(o) {
    const X = o.x, Y = o.y, det = X[0] * Y[1] - Y[0] * X[1], unit = Math.abs(X[0]), thick = Math.max(2, Math.round(Math.abs(o.z[1]) * 0.15));
    const hw = Math.ceil(o.a * Math.abs(X[0]) + o.b * Math.abs(Y[0])), hh = Math.ceil(o.a * Math.abs(X[1]) + o.b * Math.abs(Y[1]));
    const W = hw * 2, H = hh * 2 + thick, out = new Uint8ClampedArray(W * H * 4), c = rgb(o.colour), half = Math.min(o.a, o.b);
    const to = WAYS[(o.dir || 0) & 7], others = (o.ways || []).map(function(w) { return WAYS[w]; });
    const at = function(px, py) {
      const dx = px + 0.5 - hw, dy = py + 0.5 - hh, u = (dx * Y[1] - Y[0] * dy) / det, v = (X[0] * dy - dx * X[1]) / det, eu = (o.a - Math.abs(u)) * unit, ev = (o.b - Math.abs(v)) * unit;
      if (eu < 0 || ev < 0) return null;
      return { dx: dx, dy: dy, u: u, v: v, eu: eu, ev: ev, e: Math.min(eu, ev) };
    };
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      let p = at(px, py), col;
      if (p) {
        p.edge = p.ev < p.eu ? (p.v < 0 ? 1 : 2) : (p.u < 0 ? 0 : 3);
        p.rear = p.edge < 2;
        p.back = -(p.u / o.a + p.v / o.b) / 2;
        p.grid = Math.abs(p.u * 4 - Math.round(p.u * 4)) < 0.065 || Math.abs(p.v * 4 - Math.round(p.v * 4)) < 0.065;
        p.rivet = Math.hypot((Math.abs(p.u) - o.a + 0.17) * unit, (Math.abs(p.v) - o.b + 0.17) * unit) / 2.6;
        col = PAINT[o.style](o, p, c);
        if (o.kind === 'poort' && p.e >= 4) {
          const u = p.u / half, v = p.v / half, deep = mix([13, 14, 27], c, 0.08);
          col = (arrow(to, u, v) ? mix(c, WHITE, 0.15) : others.some(function(d) { return arrow(d, u, v); }) ? mix(deep, c, 0.3) : deep).concat(1);
        }
        if (o.kind === 'hendel' && p.e >= 3.5) {
          const deep = mix(mix(c, DARK, 0.88), [10, 11, 20], 0.35), g = screen(o, p.dx, p.dy), m = g ? g : p.e < 4.5 ? -2 : p.e < 5.5 ? -1 : 0, lit = mix(c, WHITE, 0.55);
          if (m > -2) col = (m < 0 ? mix(deep, p.rear ? [0, 0, 0] : c, p.rear ? 0.5 : 0.35) : m === 1 ? lit : m === 2 ? mix(deep, c, 0.62) : deep).concat(1);
        }
      } else {
        let d = 1;
        while (d <= thick && !at(px, py - d)) d++;
        if (d > thick || py - d < 0) continue;
        p = at(px, py - d);
        col = PAINT[o.style](o, { side: true, depth: d, thick: thick, left: p.dx < (o.a - o.b) * unit, dx: p.dx, dy: p.dy }, c);
      }
      const i = (py * W + px) * 4;
      out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = col[3] * 255;
    }
    return { w: W, h: H, left: -hw, top: -hh, data: out };
  }

  const _set = { on: false, alleen: true, dicht: 100, weg: true, poort: { on: true, stijl: 'neon', verf: 'zelf', maat: 100, z: 0.15 }, hendel: { on: true, stijl: 'neon', verf: 'zelf', maat: 100, z: 0.15 } };
  const between = function(v, a, b, own) { return typeof v === 'number' && v >= a && v <= b ? v : own; };
  try {
    const was = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    _set.on = was.on === true;
    _set.alleen = was.alleen !== false;
    _set.weg = was.weg !== false;
    _set.dicht = between(was.dicht, 0, 100, _set.dicht);
    KINDS.forEach(function(k) {
      const w = was[k[0]] || {}, s = _set[k[0]];
      s.on = w.on !== false;
      if (STYLES.some(function(c) { return c[0] === w.stijl; })) s.stijl = w.stijl;
      if (COLOURS.some(function(c) { return c[0] === w.verf; })) s.verf = w.verf;
      s.maat = between(w.maat, 40, 200, s.maat);
      s.z = between(w.z, 0, 3, s.z);
    });
  } catch (_) {}

  // ── Which furni ──
  const _kindOf = new Map(); // typeId -> 'poort', 'hendel' or ''
  function kindOf(typeId) {
    let k = _kindOf.get(typeId);
    if (k !== undefined) return k;
    const f = window.FurniData && window.FurniData.floor && window.FurniData.floor[typeId];
    if (!f) return '';
    k = /^one_?way_?door/i.test(f.classname) || /eenrichtingsdeur/i.test(f.name) ? 'poort'
      : /floor_switch|levier|lever$/i.test(f.classname) || /vloerhendel/i.test(f.name) ? 'hendel' : '';
    _kindOf.set(typeId, k);
    return k;
  }
  // The colour of the furni itself, from its own pictures: the kind of colour that covers most of it, in a light shade
  const _own = new Map(); // typeId -> '#rrggbb'
  // Measured once for all of them (2026-12-27), so a plate has its colour before the pictures are there. A new kind is read from its pictures
  const KNOWN = {
    'one_way_door*1': '#7d999a', 'one_way_door*2': '#958d7c', 'one_way_door*3': '#d0cec1', 'one_way_door*4': '#b5ac8a', 'one_way_door*5': '#af5c79',
    'one_way_door*6': '#457db6', 'one_way_door*7': '#5b8227', 'one_way_door*8': '#bb9e28', 'one_way_door*9': '#a53012', 'wf_floor_switch2': '#7d5136',
    'wf_floor_switch1': '#aae3e1', 'Habblet_Bday_01': '#f98e47', 'Habblet_Bday_16': '#2cabca', 'surff01_blever': '#31c9ef', 'paque02_blever': '#3badbf',
    'hc_bleuu_levier1': '#81b9da', 'hc_jaune_levier1': '#d2da81', 'hc_orang_levier1': '#daaa81', 'hc_rosee_levier1': '#ef61ed', 'hc_rouge_levier1': '#da8181',
    'hc_vertt_levier1': '#81da9a', 'lb_floor_switch1': '#cccdcc', 'leviernothen_jaune': '#bea81b', 'leviernothen_orange': '#be5b1b', 'leviernothen_rouge': '#be291b',
    'leviernothen_vert': '#40691b', 'leviernothen_violet': '#3f299a', 'yvess5_Levier_Bleu_Coulis': '#aedafa', 'yvess5_Levier_Color_Coulis': '#f7acac', 'yvess5_Levier_Jaune_Coulis': '#f9f688',
    'yvess5_Levier_Orang_Coulis': '#f7d4ac', 'yvess5_Levier_Rose_Coulis': '#f4acf7', 'yvess5_Levier_Rouge_Coulis': '#f7acac', 'yvess5_Levier_Vert_Coulis': '#b6f7ac', 'roze_vloerhendel_2': '#d91978',
    'onewaydoor_c22_rosegold': '#e4bea8'
  };
  const OWN = '#b9bcc8';  // until the pictures are there
  function ownColour(typeId, obj, kind, hid) { // hid: we made it see-through already, its pictures are still there
    if (_own.has(typeId)) return _own.get(typeId);
    const known = KNOWN[window.FurniData.floor[typeId].classname];
    if (known) { _own.set(typeId, known); return known; }
    const groups = new Map(), sprites = obj.visualization && obj.visualization.sprites || [];
    let ready = false;
    sprites.forEach(function(s) {
      const t = s.texture, b = t && t.baseTexture, src = b && b.resource && b.resource.source, f = t && t._frame, r = b && b.resolution || 1;
      if (!(hid || s.visible && s.alpha > 100) || s.blendMode || !src || !t.valid || !f || f.width < 3 || f.height < 3) return;
      const c = document.createElement('canvas'), w = c.width = Math.round(f.width * r), h = c.height = Math.round(f.height * r), g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(src, f.x * r, f.y * r, w, h, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data, tint = [s.color >> 16 & 255, s.color >> 8 & 255, s.color & 255];
      ready = true;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 200) continue;
        const p = [d[i] * tint[0] / 255, d[i + 1] * tint[1] / 255, d[i + 2] * tint[2] / 255], hi = Math.max(p[0], p[1], p[2]), lo = Math.min(p[0], p[1], p[2]), span = hi - lo;
        if (hi < 45) continue; // the black lines
        const hue = span / hi < 0.18 ? 'grey' : Math.round((hi === p[0] ? (p[1] - p[2]) / span + 6 : hi === p[1] ? (p[2] - p[0]) / span + 2 : (p[0] - p[1]) / span + 4) * 2) % 12;
        if (!groups.has(hue)) groups.set(hue, []);
        groups.get(hue).push(p);
      }
    });
    if (!ready) return OWN;
    let most = [], all = 0;
    groups.forEach(function(l) { all += l.length; });
    if (kind === 'hendel') { // the colour of the handle, not of the grey box
      let best = 0;
      groups.forEach(function(l, k) { if (k !== 'grey' && l.length > best) best = l.length; });
      if (best > all * 0.06) groups.delete('grey');
    }
    groups.forEach(function(l) { if (l.length > most.length) most = l; });
    most.sort(function(a, b) { return a[0] + a[1] + a[2] - b[0] - b[1] - b[2]; });
    const c = most.length ? most[Math.floor(most.length * 0.75)] : [70, 70, 80], up = Math.max(1, 105 / Math.max(c[0], c[1], c[2])); // a black door stays visible
    const hex = '#' + c.map(function(n) { return Math.min(255, Math.round(n * up)).toString(16).padStart(2, '0'); }).join('');
    _own.set(typeId, hex);
    return hex;
  }
  let _list = []; // { obj, kind, w, h, el, sx, sy, at }
  const engine = function() { return window.RoomEngine; };
  function canvasNow() { const e = engine(); return e && e.activeRoomId > 0 ? e.getRoomInstanceRenderingCanvas(e.activeRoomId, 1) : null; }
  function scan() {
    const e = engine(), items = canvasNow() && window.Room && window.Room.floorItems, old = new Map(_list.map(function(t) { return [t.id, t]; })), now = [];
    for (const id in items || {}) {
      const f = items[id], kind = kindOf(f.typeId), state = Math.max(0, Math.trunc(+(f.stuff && f.stuff.state) || 0));
      if (!kind) continue;
      const obj = e.getRoomObject(e.activeRoomId, +id, FLOOR);
      if (!obj) continue;
      const d = window.FurniData.floor[f.typeId], turned = f.facing % 4 === 2, w = (turned ? d.ydim : d.xdim) || 1, h = (turned ? d.xdim : d.ydim) || 1, was = old.get(+id);
      if (was && was.obj === obj && was.w === w && was.h === h) { was.dir = f.facing; was.state = state; now.push(was); old.delete(+id); }
      else now.push({ id: +id, type: f.typeId, obj: obj, kind: kind, w: w, h: h, dir: f.facing, state: state, el: null, at: '' });
    }
    old.forEach(drop);
    _list = now;
    _list.forEach(function(t) { try { t.own = ownColour(t.type, t.obj, t.kind, t.hid); } catch (_) { t.own = OWN; } });
    hide();
    _from = '';
    choose();
  }
  function drop(t) {
    [t.el, t.sign, t.top].forEach(function(o) { if (o && !o.destroyed) { if (o.parent) o.parent.removeChild(o); o.destroy({ children: true }); } });
    t.el = t.sign = t.top = null;
    t.look = '';
  }
  // The furni itself away, or back when this is off. Its colour is read first; the one on your mouse stays
  function hide() {
    let held = null;
    try { held = engine().getSelectedRoomObjectData(engine().activeRoomId); } catch (_) {}
    _list.forEach(function(t) {
      const m = t.obj.model, away = _set.on && _set.weg && _set[t.kind].on && !(held && held.id === t.id);
      if (!m) return;
      if (away) {
        if (!_own.has(t.type) && (t.wait = (t.wait || 0) + 1) < 12) return;
        t.hid = true;
        if (m.getValue('furniture_alpha_multiplier') !== 0) m.setValue('furniture_alpha_multiplier', 0);
      } else if (t.hid) { t.hid = false; if (m.getValue('furniture_alpha_multiplier') === 0) m.setValue('furniture_alpha_multiplier', 1); }
    });
  }
  // The highest state: measured for every lever of the hotel (tools/meubeltest), more when a higher one is seen
  const _high = new Map();
  function highest(t) {
    let n = _high.get(t.type);
    if (n === undefined) { const c = window.FurniData.floor[t.type].classname; n = /leviernothen/i.test(c) ? 7 : /yvess5_|switch2$/i.test(c) ? 3 : 1; }
    if (t.state > n) n = t.state;
    _high.set(t.type, n);
    return n;
  }
  let _from = ''; // where you stood at the last choice
  const FRONT = [[0, -1], [0, -1], [1, 0], [1, 0], [0, 1], [0, 1], [-1, 0], [-1, 0]];
  function me() {
    const e = engine(), s = e._roomSessionManager && e._roomSessionManager.getSession(e.activeRoomId), o = s && e.getRoomObject(e.activeRoomId, s.ownRoomIndex, 100);
    return o ? o.getLocation() : null;
  }
  const _pick = new Map(); // place -> the door you chose with the sign
  const spot = function(t) { const p = t.obj.getLocation(); return Math.round(p.x) + ',' + Math.round(p.y); };
  // Of the doors inside each other only one gets the tile (t.off = not this one)
  function choose() {
    if (!engine()) return; // the hotel is still loading
    const l = me(), x = l && Math.round(l.x), y = l && Math.round(l.y), at = x + ',' + y;
    if (at === _from) return;
    _from = at;
    const e = engine(), room = e.getRoomInstanceData(e.activeRoomId), map = room && room.furnitureStackingHeightMap, sets = new Map(), flat = new Map();
    _list.forEach(function(t) {
      t.off = false;
      t.ways = null;
      t.near = false;
      if (t.kind !== 'poort' || !t.obj.model) return;
      const p = t.obj.getLocation(), f = FRONT[t.dir & 7], fx = Math.round(p.x) + f[0], fy = Math.round(p.y) + f[1], key = spot(t);
      t.far = (l ? Math.hypot(fx - x, fy - y) : 0) + (map && map.getTileHeight(fx, fy) < 0 ? 1000 : 0);
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(t);
    });
    sets.forEach(function(all, key) {
      if (all.length < 2) return;
      all.sort(function(a, b) { return a.dir - b.dir || a.id - b.id; });
      const own = _pick.get(key), top = all.find(function(t) { return t.id === own; }) || all.reduce(function(a, b) { return b.far < a.far ? b : a; });
      all.forEach(function(t) { t.off = t !== top; });
      if (new Set(all.map(function(t) { return WAYS[t.dir & 7].join(); })).size > 1) top.ways = all;
    });
    const seen = _list.filter(function(t) { return !t.off && t.obj.model && _set[t.kind].on; });
    seen.forEach(function(t) { flat.set(spot(t), t); });
    seen.forEach(function(t) {
      const p = t.obj.getLocation(), px = Math.round(p.x), py = Math.round(p.y);
      for (let i = -1; i <= t.w && !t.near; i++) for (let j = -1; j <= t.h; j++) {
        const o = flat.get((px + i) + ',' + (py + j));
        if (o && o !== t && Math.abs(o.obj.getLocation().z - p.z) < 0.6) { t.near = o.near = true; break; }
      }
    });
  }
  // How large a plate is, 100 = its own tile
  function size(t) { const n = _set[t.kind].maat; return t.near ? Math.min(100, n) : n; }

  // ── Places ── screen = zero + x·X + y·Y + z·Z, in the pixels of the room
  function view(cv) {
    const g = cv._geometry, any = _list[0];
    if (!g || !any) return null;
    const loc = any.obj.getLocation(), p = function(x, y, z) { return g.getScreenPoint(Object.create(loc, { x: { value: x }, y: { value: y }, z: { value: z } })); };
    const o = p(0, 0, 0), a = p(1, 0, 0), b = p(0, 1, 0), c = p(0, 0, 1);
    return { o: [o.x + cv._width / 2, o.y + cv._height / 2], x: [a.x - o.x, a.y - o.y], y: [b.x - o.x, b.y - o.y], z: [c.x - o.x, c.y - o.y] };
  }
  function middle(t) {
    const l = t.obj.getLocation();
    return { x: l.x + (t.w - 1) / 2, y: l.y + (t.h - 1) / 2, z: l.z + _set[t.kind].z };
  }
  // The furni whose tile lies under this point of the canvas
  function tileAt(cv, px, py) {
    if (!_set.on || !_list.length) return null;
    choose();
    const v = view(cv);
    if (!v) return null;
    const det = v.x[0] * v.y[1] - v.y[0] * v.x[1];
    let best = null, near = 0;
    _list.forEach(function(t) {
      const s = _set[t.kind];
      if (!s.on || t.off || !t.obj.model) return;
      const m = middle(t), dx = px - v.o[0] - m.z * v.z[0], dy = py - v.o[1] - m.z * v.z[1];
      const u = Math.abs((dx * v.y[1] - v.y[0] * dy) / det - m.x) / (t.w * size(t) / 200), w = Math.abs((v.x[0] * dy - dx * v.x[1]) / det - m.y) / (t.h * size(t) / 200);
      const far = Math.max(u, w);
      if (far <= 1 && (!best || far < near - 0.001 || far < near + 0.001 && m.z > middle(best).z)) { best = t; near = far; }
    });
    return best;
  }
  // On a plate with more ways: the other door whose arrow lies under this point
  function arrowAt(cv, px, py) {
    const t = tileAt(cv, px, py), v = t && t.ways && view(cv);
    if (!v) return null;
    const m = middle(t), det = v.x[0] * v.y[1] - v.y[0] * v.x[1], dx = px - v.o[0] - m.z * v.z[0], dy = py - v.o[1] - m.z * v.z[1], half = Math.min(t.w, t.h) * size(t) / 200;
    const x = ((dx * v.y[1] - v.y[0] * dy) / det - m.x) / half, y = ((v.x[0] * dy - dx * v.x[1]) / det - m.y) / half, mine = WAYS[t.dir & 7].join();
    return t.ways.find(function(w) {
      const d = WAYS[w.dir & 7], f = x * d[0] + y * d[1], s = Math.abs(x * d[1] - y * d[0]);
      return d.join() !== mine && f > 0.28 && s < 0.33 && f + s < 0.86;
    }) || null;
  }
  let _switched = -1e9;
  function following(t) { // X-Mouse presses twice for one click
    if (now() - _switched < 120) return;
    _switched = now();
    _pick.set(spot(t), t.id);
    _from = '';
    choose();
    light(t);
  }

  // ── The mouse ──
  let _hover = null, _taken = null; // taken: the furni that this press of the button took, and where
  function light(t) { _hover = t; }
  // ── Through a door ──
  const TICK = 60, AGAIN = 900, STUCK = 1300, LONGEST = 9000, AFTER = 500;
  let _byTile = -1e9, _shift = false, _way = null, _done = { id: 0, at: -1e9 };
  const now = function() { return performance.now(); };
  window.addEventListener('mousedown', function(e) { if (e.isTrusted) _shift = standing(e); }, true);
  const standing = function(e) { return e.shiftKey && !e.altKey && !e.metaKey && e.ctrlKey === rights(); };
  let _turning = false; // Shift is down: the sign shows where the door points after a turn
  ['keydown', 'keyup', 'mousemove'].forEach(function(n) { window.addEventListener(n, function(e) { _turning = e.shiftKey && !e.ctrlKey && !e.altKey; }, true); });
  window.addEventListener('blur', function() { _turning = false; });
  // Where you are on the screen, and if you stand still there. What the server says last is a step behind
  function where() {
    const e = engine(), s = e._roomSessionManager.getSession(e.activeRoomId), o = s && e.getRoomObject(e.activeRoomId, s.ownRoomIndex, 100), l = o && o.getLocation(), d = o && o.logic && o.logic._locationDelta;
    return l ? { at: Math.round(l.x) + ',' + Math.round(l.y), still: !d || !(d.length > 0) } : null;
  }
  function through(id, enter, again) {
    const t = _list.find(function(t) { return t.id === id && t.kind === 'poort'; });
    if (!t) return enter();
    if (_way && _way.id === id && _way.stay === _shift || _done.id === id && now() - _done.at < AFTER) return;
    if (_way) clearInterval(_way.timer);
    const p = t.obj.getLocation(), f = FRONT[t.dir & 7], x = Math.round(p.x), y = Math.round(p.y);
    const w = _way = { id: id, room: engine().activeRoomId, front: (x + f[0]) + ',' + (y + f[1]), door: x + ',' + y, out: [x - f[0], y - f[1]], start: now(), sent: now(), last: '', since: now(), been: false, tries: 0, stay: again || _shift };
    const go = function() {
      enter();
      if (w.stay) window.sendPacket('OUT', 3320, '{i:' + x + '}{i:' + y + '}'); // once and at once: 10 of 10; repeated or 0.2 s later it goes wrong
    };
    const begin = where();
    if (begin && begin.still && begin.at === w.door) { // already in it: stay, or out of it
      _way = null;
      if (!w.stay) window.sendPacket('OUT', 3320, '{i:' + w.out[0] + '}{i:' + w.out[1] + '}');
      return;
    }
    go();
    w.timer = setInterval(function() {
      const stop = function() { clearInterval(w.timer); if (_way === w) _way = null; }, me = engine().activeRoomId === w.room ? where() : null, t = now();
      if (_way !== w || !me || t - w.start > LONGEST) return stop();
      const at = me.at, pose = me.still ? at : 'loopt';
      if (pose !== w.last) { w.last = pose; w.since = t; }
      if (at === w.out.join() && w.been) { stop(); if (w.stay && me.still && !again) return through(id, enter, true); _done = { id: id, at: t }; _pick.delete(w.door); _from = ''; return; }
      if (at === w.door) {
        w.been = true;
        if (w.stay) { if (me.still && t - w.since > 600) stop(); return; }
        if (me.still && t - w.since > STUCK && t - w.sent > STUCK) { w.sent = t; window.sendPacket('OUT', 3320, '{i:' + w.out[0] + '}{i:' + w.out[1] + '}'); }
      } else if (!me.still) return;
      else if (at === w.front) { if (t - w.sent > (w.since > w.sent + 100 && !w.tries ? 0 : AGAIN)) { if (++w.tries > 4) return stop(); w.sent = t; go(); } }
      else if (t - w.since > 1500) stop(); // not walking: no way there
    }, TICK);
  }
  function hookDoors() {
    const h = engine() && engine()._roomObjectEventHandler;
    if (!h || h.__ghk_kv || typeof h.useObject !== 'function') return;
    h.__ghk_kv = true;
    const use = h.useObject, walk = h.sendWalkUpdate;
    h.useObject = function(room, id) {
      const self = this, args = arguments, go = function() { return use.apply(self, args); };
      if (!(_shift || now() - _byTile < 300)) return go();
      try { return through(id, go); } catch (_) { return go(); }
    };
    h.sendWalkUpdate = function() { if (_way && !_shift) { clearInterval(_way.timer); _way = null; } return walk.apply(this, arguments); }; // you want to go somewhere else
  }
  function press(t) {
    if (t.kind === 'poort') _byTile = now();
    t.down = now() + PRESS;
  }
  function holding() { const e = engine(); try { return !!e.getSelectedRoomObjectData(e.activeRoomId); } catch (_) { return false; } }
  function rights() { // Ctrl and Shift are for the furni itself
    const e = engine();
    try { return e._roomSessionManager.getSession(e.activeRoomId).controllerLevel >= 1; } catch (_) { return false; }
  }
  // Only this furni is under the mouse, whatever is drawn there
  function only(cv, t, run) {
    const all = cv.getExtendedSprite, name = String(t.obj.instanceId);
    let given = false;
    cv.getExtendedSprite = function(i) {
      const s = given ? null : all.call(cv, i);
      if (!s || String(s.name) !== name) return null;
      given = true;
      return Object.create(s, { containsPixelPerfectPoint: { value: function() { return true; } }, skipMouseHandling: { value: false }, clickHandling: { value: false } });
    };
    try { return run(); } finally { delete cv.getExtendedSprite; }
  }
  function ownNames() { return new Map(_list.filter(function(o) { return _set[o.kind].on; }).map(function(o) { return [String(o.obj.instanceId), o.kind]; })); }
  // The kind of the first of these furni whose picture is under this point
  function spriteAt(cv, x, y, names) {
    for (let i = names.size ? cv._activeSpriteCount - 1 : -1; i >= 0; i--) {
      const s = cv.getExtendedSprite(i), k = s && names.get(String(s.name));
      if (k && !s.skipMouseHandling && s.containsPixelPerfectPoint({ x: x - s.x, y: y - s.y })) return k;
    }
    return '';
  }
  function hook(cv) {
    if (cv.__ghk_kv || typeof cv.checkMouseHits !== 'function' || typeof cv.getExtendedSprite !== 'function') return;
    cv.__ghk_kv = true;
    const check = cv.checkMouseHits, draw = cv.render;
    cv.checkMouseHits = function(x, y, type, alt, ctrl, shift) {
      if (!alt && !ctrl && !shift && _set.on && _list.length && !holding()) {
        const t = arrowAt(this, x, y);
        if ((t || now() - _switched < 250) && !/move/i.test(String(type))) { if (t && /down/i.test(String(type))) following(t); return true; } // the picture follows a frame
      }
      // Alt + click without moving: the click would also hit the floor beside the thin furni and put it down again at once
      if (_taken && /click/i.test(String(type))) {
        const cv = this, given = arguments, k = _taken, e = engine(), held = e.getSelectedRoomObjectData(e.activeRoomId);
        _taken = null;
        if (held && held.id === k.t.id && Math.hypot(x - k.x, y - k.y) < 6) return only(this, k.t, function() { return check.apply(cv, given); });
      }
      if (_set.on && _list.length && (alt ? !ctrl && !shift : ctrl !== shift && rights()) && !holding()) {
        const cv = this, given = arguments, t = tileAt(this, x, y);
        light(t);
        _taken = t && alt && /down/i.test(String(type)) ? { t: t, x: x, y: y } : null;
        return t ? only(this, t, function() { return check.apply(cv, given); }) : check.apply(this, given);
      }
      if (_set.on && _list.length && ctrl && !alt && !shift && !holding()) {
        light(null);
        const every = this.getExtendedSprite, mine = ownNames(), walk = Array.from(arguments);
        if (tileAt(this, x, y) || spriteAt(this, x, y, mine)) walk[4] = false; // else Ctrl keeps its own meaning
        this.getExtendedSprite = function(i) { const s = every.call(this, i); return s && mine.has(String(s.name)) ? null : s; };
        try { return check.apply(this, walk); } finally { delete this.getExtendedSprite; }
      }
      if (!_set.on || !_list.length || alt || ctrl && !(shift && rights()) || holding()) { light(null); return check.apply(this, arguments); }
      const t = tileAt(this, x, y), all = this.getExtendedSprite, args = Array.from(arguments);
      light(t);
      if (t && /down|click/i.test(String(type))) press(t);
      if (t) {
        const cv = this;
        args[4] = args[5] = false; // Shift would turn the furni
        return only(this, t, function() { return check.apply(cv, args); });
      } else if (_set.alleen || _set.weg) {
        const names = new Set();
        _list.forEach(function(o) { if (_set[o.kind].on) names.add(String(o.obj.instanceId)); });
        this.getExtendedSprite = function(i) { const s = all.call(this, i); return s && names.has(String(s.name)) ? null : s; };
      }
      try { return check.apply(this, args); } finally { delete this.getExtendedSprite; }
    };
    cv.render = function() {
      const out = draw.apply(this, arguments);
      try { place(this); } catch (_) {}
      return out;
    };
  }
  // What a press at this place of the window is on: 'poort', 'hendel' or ''
  function over(clientX, clientY) {
    const cv = canvasNow();
    if (!cv) return '';
    const x = Math.trunc((clientX - cv.screenOffsetX) / cv.scale), y = Math.trunc((clientY - cv.screenOffsetY) / cv.scale), t = tileAt(cv, x, y);
    if (t) return t.kind;
    const names = new Map();
    _list.forEach(function(o) { if (!(_set.on && (_set.alleen || _set.weg) && _set[o.kind].on)) names.set(String(o.obj.instanceId), o.kind); });
    return spriteAt(cv, x, y, names);
  }

  // ── Drawing ──
  // In the picture of the room itself (PIXI), a layer after all furni
  let _world = null, _pixi = null, _layers = [];
  function pixi(cv) { // the classes of the hotel, from what it draws
    if (_pixi) return _pixi;
    for (let i = 0; i < cv._activeSpriteCount; i++) {
      const s = cv.getExtendedSprite(i), T = s && s.texture && s.texture.constructor;
      if (!T || !T.from || !s.texture.baseTexture.resource) continue;
      const Sprite = Object.getPrototypeOf(s.constructor);
      return _pixi = { Sprite: Sprite, Container: Object.getPrototypeOf(Sprite), Texture: T };
    }
    return null;
  }
  function place(cv) {
    const shown = _set.on && _list.length > 0, v = shown && view(cv), P = v && pixi(cv);
    if (!P) { if (_world && !_world.destroyed && _world.visible) { _world.visible = false; cv._canvasUpdated = true; } return; }
    choose();
    if (!_world || _world.destroyed || _world.parent !== cv._master) {
      _list.forEach(function(t) { t.el = t.sign = t.top = null; t.look = ''; });
      _world = new P.Container();
      _layers = [0, 1, 2].map(function() { const c = _world.addChild(new P.Container()); c.sortableChildren = true; return c; }); // plates, signs, players over them
      _world.__ghk = true;
      cv._master.addChildAt(_world, cv._master.children.indexOf(cv._display) + 1);
    }
    _world.visible = true;
    _world.position.set(cv.screenOffsetX, cv.screenOffsetY);
    _world.scale.set(cv.scale);
    const users = engine().getRoomObjects(engine().activeRoomId, 100), over = new Map(); // player -> plates it stands in front of
    _list.forEach(function(t) {
      const s = _set[t.kind];
      if (!s.on || t.off || !t.obj.model) { if (t.el) drop(t); return; }
      const press = t.down > now() ? 2 : t === _hover ? 1 : 0, m = middle(t);
      if (!t.el || t.el.destroyed) {
        t.el = _layers[0].addChild(new P.Container());
        t.plate = t.el.addChild(new P.Sprite());
        t.sign = _layers[1].addChild(new P.Sprite());
        t.top = _layers[2].addChild(new P.Container());
        t.cut = t.top.addChild(new P.Sprite());
        t.players = t.top.addChild(new P.Container());
        t.players.mask = t.cut;
        t.look = '';
      }
      shape(t, v, s, press, P);
      t.el.alpha = t.sign.alpha = t.top.alpha = _set.dicht / 100; // the whole plate: edge, arrow, digits and all; at 0 you can still click it
      t.at = [r1(v.o[0] + m.x * v.x[0] + m.y * v.y[0] + m.z * v.z[0]), r1(v.o[1] + m.x * v.x[1] + m.y * v.y[1] + m.z * v.z[1]) + (press === 2 ? 2 : 0)];
      t.el.position.set(t.at[0], t.at[1]);
      t.top.position.set(t.at[0], t.at[1]);
      if (t.badge) t.sign.position.set(t.at[0] + t.badge.left, t.at[1] + t.badge.top);
      const deep = (m.x + m.y) * 1000 + m.z; // the front one covers the edge of the one behind it
      if (t.el.zIndex !== deep) t.el.zIndex = t.sign.zIndex = t.top.zIndex = deep;
      t.used = 0;
      const p = t.obj.getLocation(), mid = t.at[0], low = t.at[1];
      users.forEach(function(u) {
        const l = u.getLocation();
        if (l.x + l.y < p.x + p.y - 0.4) return; // behind it
        const x = v.o[0] + l.x * v.x[0] + l.y * v.y[0] + l.z * v.z[0], y = v.o[1] + l.x * v.x[1] + l.y * v.y[1] + l.z * v.z[1], far = 2.2 * Math.abs(v.x[0]);
        if (Math.abs(x - mid) > far || y < low - far || y > low + 5 * Math.abs(v.x[0])) return;
        const k = String(u.instanceId);
        if (!over.has(k)) over.set(k, []);
        over.get(k).push(t);
      });
    });
    for (let i = 0; over.size && i < cv._activeSpriteCount; i++) {
      const a = cv.getExtendedSprite(i), l = a && over.get(String(a.name));
      if (l && a.visible && a.texture) l.forEach(function(t) {
        const c = t.players.children[t.used] || t.players.addChild(new P.Sprite());
        t.used++;
        c.visible = true; c.texture = a.texture; c.tint = a.tint; c.alpha = a.alpha; c.blendMode = a.blendMode;
        c.anchor.copyFrom(a.anchor); c.scale.copyFrom(a.scale);
        c.position.set(a.x - t.at[0], a.y - t.at[1]);
      });
    }
    _list.forEach(function(t) {
      if (!t.el) return;
      for (let i = t.used; i < t.players.children.length; i++) t.players.children[i].visible = false;
      t.players.visible = t.cut.visible = t.used > 0;
    });
    cv._canvasUpdated = true;
  }
  const r1 = Math.round; // whole pixels, like the furni
  const _made = new Map(); // look -> picture; the same tile is painted once
  function picture(o, by) {
    const key = JSON.stringify(o);
    let m = _made.get(key);
    if (!m) {
      const p = (by || paint)(o), c = document.createElement('canvas');
      c.width = p.w; c.height = p.h;
      if (o.light) for (let i = 0, d = p.data; i < d.length; i++) if (i % 4 < 3) d[i] = d[i] * o.light + 14;
      c.getContext('2d').putImageData(new ImageData(p.data, p.w, p.h), 0, 0);
      m = { key: key, left: p.left, top: p.top, w: p.w, h: p.h, canvas: c, url: o.thumb ? c.toDataURL() : '' };
      keep(key, m);
    }
    return m;
  }
  function keep(key, m) { if (_made.size > 300) _made.clear(); _made.set(key, m); return m; }
  function sprite(m, P) { if (!m.texture) { m.texture = P.Texture.from(m.canvas); m.texture.baseTexture.scaleMode = 0; } return m.texture; }
  // Plate and sign together in white, for the players in front of it: a mask counts the colour too
  function white(m, b) {
    const key = 'wit' + m.key + (b ? b.key : ''), was = _made.get(key);
    if (was) return was;
    const c = document.createElement('canvas'), g = c.getContext('2d'), left = b ? Math.min(m.left, b.left) : m.left, top = b ? Math.min(m.top, b.top) : m.top;
    c.width = Math.max(m.left + m.w, b ? b.left + b.w : -1e9) - left;
    c.height = Math.max(m.top + m.h, b ? b.top + b.h : -1e9) - top;
    g.drawImage(m.canvas, m.left - left, m.top - top);
    if (b) g.drawImage(b.canvas, b.left - left, b.top - top);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    return keep(key, { left: left, top: top, canvas: c });
  }
  // Where the furni points after one turn, or -1
  function turned(t) {
    if (t.kind !== 'poort' || t !== _hover || !_turning || !rights() || holding()) return -1;
    try { return Math.round(engine()._roomObjectEventHandler.getValidRoomObjectDirection(t.obj, true) / 45) & 7; } catch (_) { return -1; }
  }
  function shape(t, v, s, press, P) {
    const colour = s.verf === 'zelf' ? t.own || OWN : s.verf, turn = turned(t), big = size(t);
    const ways = t.ways ? t.ways.map(function(w) { return w.dir & 7; }) : undefined;
    const look = [v.x, v.y, v.z, s.stijl, colour, big, t.w, t.h, t.dir, t.state, press, turn, ways].join();
    if (t.look === look) return;
    t.look = look;
    const a = t.w * big / 200, b = t.h * big / 200;
    const m = picture({ x: v.x, y: v.y, z: v.z, a: a, b: b, style: s.stijl, colour: colour, solid: 1, kind: t.kind, dir: t.dir, state: t.state, max: t.kind === 'hendel' ? highest(t) : 0, light: [0, 1.2, 1.4][press], ways: ways });
    t.badge = turn >= 0 ? picture({ x: v.x, y: v.y, z: v.z, a: a, b: b, dir: turn, colour: colour }, badge) : null;
    const w = white(m, t.badge);
    t.plate.texture = sprite(m, P);
    t.plate.position.set(m.left, m.top);
    t.sign.visible = !!t.badge;
    if (t.badge) t.sign.texture = sprite(t.badge, P);
    t.cut.texture = sprite(w, P);
    t.cut.position.set(w.left, w.top);
  }

  setInterval(function() {
    const cv = canvasNow();
    if (cv) { hook(cv); hookDoors(); }
    scan();
  }, 400);

  // ── The window ──
  let panel = null, body = null;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {}
    if (window.Gheloo && window.Gheloo.setActive) window.Gheloo.setActive('klikvlak_aan', _set.on);
    try { hide(); } catch (_) {}
  }
  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function knob(on, title, click) {
    const b = el('button', '__kv_sw' + (on ? ' aan' : ''));
    b.type = 'button';
    b.title = title;
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-label', title);
    b.setAttribute('aria-checked', String(!!on));
    b.addEventListener('click', click);
    return b;
  }
  function slider(name, min, max, step, get, set, text) {
    const row = el('label', '__kv_rij'), i = el('input'), n = el('b', '', text(get()));
    i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = get();
    i.addEventListener('input', function() { set(+i.value); n.textContent = text(+i.value); save(); });
    row.append(el('span', '', name), i, n);
    return row;
  }
  function sample(kind) { const t = _list.find(function(t) { return t.kind === kind; }); return t && t.own || OWN; }
  function colours(s) {
    const row = el('div', '__kv_kleuren');
    [['zelf', 'Kleur van het meubel zelf']].concat(COLOURS).forEach(function(c) {
      const b = el('button', '__kv_kleur' + (s.verf === c[0] ? ' aan' : ''));
      b.type = 'button'; b.title = c[1]; b.setAttribute('aria-label', c[1]); b.style.background = c[0] === 'zelf' ? 'conic-gradient(#ff5a4f,#ffd23f,#5fd97a,#5cc8ff,#6c7cff,#ff6fae,#ff5a4f)' : c[0];
      b.addEventListener('click', function() { s.verf = c[0]; save(); draw(); });
      row.appendChild(b);
    });
    return row;
  }
  function draw() {
    if (!body) return;
    const sw = panel.querySelector('.__kv_hdr .__kv_sw');
    sw.classList.toggle('aan', _set.on);
    sw.setAttribute('aria-checked', String(_set.on));
    body.textContent = '';
    KINDS.forEach(function(k) {
      const s = _set[k[0]], head = el('div', '__kv_kop');
      head.append(el('span', '', k[1]), knob(s.on, k[1], function() { s.on = !s.on; save(); draw(); }));
      body.appendChild(head);
      if (!s.on) return;
      const looks = el('div', '__kv_stijlen');
      STYLES.forEach(function(st) {
        const m = picture({ x: [32, 16], y: [-32, 16], z: [0, -32], a: 0.5, b: 0.5, style: st[0], colour: s.verf === 'zelf' ? sample(k[0]) : s.verf, solid: 1, kind: k[0], dir: 6, state: 2, max: 3, thumb: 1 });
        const b = el('button', '__kv_stijl' + (s.stijl === st[0] ? ' aan' : '')), i = el('img');
        b.type = 'button'; b.title = st[1]; b.setAttribute('aria-label', st[1]); i.src = m.url; i.alt = '';
        b.appendChild(i);
        b.addEventListener('click', function() { s.stijl = st[0]; save(); draw(); });
        looks.appendChild(b);
      });
      body.append(looks, colours(s), slider('Grootte', 40, 200, 5, function() { return s.maat; }, function(v) { s.maat = v; }, function(v) { return v + '%'; }),
        slider('Hoogte', 0, 3, 0.05, function() { return s.z; }, function(v) { s.z = v; }, function(v) { return String(Math.round(v * 100) / 100); }));
    });
    const away = el('div', '__kv_kop');
    away.append(el('span', '', 'Meubel zelf verbergen'), knob(_set.weg, 'Het poortje of de hendel zelf niet tonen, alleen de plaat', function() { _set.weg = !_set.weg; save(); draw(); }));
    body.append(away);
    const only = el('div', '__kv_kop');
    only.append(el('span', '', 'Alleen het vlak telt'), knob(_set.alleen, 'Alleen het vlak telt: het poortje of de hendel zelf vangt geen klik meer', function() { _set.alleen = !_set.alleen; save(); draw(); }));
    if (_set.weg) only.style.display = 'none'; // a hidden furni catches no click anyway
    body.append(only, slider('Dekking', 0, 100, 5, function() { return _set.dicht; }, function(v) { _set.dicht = v; }, function(v) { return v + '%'; }));
  }
  function init() {
    const style = el('style');
    style.textContent =
      '#__kv_panel{position:fixed;top:16px;right:16px;width:290px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__kv_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__kv_hdr span:first-child{flex:1}' +
      '.__kv_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__kv_close:hover{color:#eceefb}' +
      '.__kv_sw{position:relative;flex-shrink:0;width:34px;height:18px;padding:0;border:0;border-radius:9px;background:#2a2c38;cursor:pointer}.__kv_sw:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .12s}.__kv_sw.aan{background:#6C7CFF}.__kv_sw.aan:after{transform:translateX(16px)}' +
      '.__kv_lijst{padding:4px 14px 14px}.__kv_kop{display:flex;align-items:center;justify-content:space-between;padding:12px 0 4px;font-weight:600}' +
      '.__kv_rij{display:flex;align-items:center;gap:10px;padding:4px 0;color:#82849a}.__kv_rij span{width:52px}.__kv_rij input{flex:1;min-width:0;accent-color:#6C7CFF;cursor:pointer}.__kv_rij b{width:38px;text-align:right;font-weight:500;color:#eceefb}' +
      '.__kv_kleuren{display:flex;justify-content:space-between;padding:8px 0 6px}.__kv_kleur{width:21px;height:21px;padding:0;border:0;border-radius:6px;cursor:pointer}.__kv_kleur.aan{outline:2px solid #6C7CFF;outline-offset:2px}' +
      '.__kv_stijlen{display:flex;gap:6px;padding:6px 0 2px}.__kv_stijl{flex:1;min-width:0;height:36px;padding:0;display:flex;align-items:center;justify-content:center;border:0;border-radius:8px;background:#1C1E29;cursor:pointer}.__kv_stijl img{width:48px;height:auto}.__kv_stijl:hover{background:#2a2c38}.__kv_stijl.aan{outline:2px solid #6C7CFF}' +
      '#__kv_panel button:focus-visible{outline:2px solid #6C7CFF;outline-offset:2px}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = '__kv_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__kv_hdr'), close = el('span', '__kv_close', '×'), sw = knob(_set.on, 'Klikvlakken aan of uit', function() { window.__ghk_klikvlak.set(!_set.on); });
    hdr.append(el('span', '', 'Klikvlakken'), sw, close);
    body = el('div', '__kv_lijst');
    panel.append(hdr, body);
    document.body.appendChild(panel);
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { panel.addEventListener(t, function(e) { e.stopPropagation(); }); });
    close.addEventListener('click', function() { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_kv_pos', function(e) { return e.target === close || e.target === sw; });
    save();
    draw();
  }
  window.__ghk_klikvlak = { on: function() { return _set.on; }, set: function(is) { _set.on = !!is; save(); draw(); }, over: over, edits: rights,
    platen: function() { return _world && !_world.destroyed && _world.visible ? _list.filter(function(t) { return t.el; }).length : 0; }, kruis: function() { // for the tests: the first plate with more ways, and where its arrows are in the window
      const cv = canvasNow(), t = _list.find(function(t) { return t.ways && !t.off && t.at; }), v = t && view(cv);
      return t ? { id: t.id, dir: t.dir, arrows: t.ways.map(function(w) { const d = WAYS[w.dir & 7], n = 0.55 * size(t) / 200; return { id: w.id, dir: w.dir, x: Math.round((t.at[0] + n * (d[0] * v.x[0] + d[1] * v.y[0])) * cv.scale + cv.screenOffsetX), y: Math.round((t.at[1] + n * (d[0] * v.x[1] + d[1] * v.y[1])) * cv.scale + cv.screenOffsetY) }; }) } : null;
    }, druk: function() { return _list.filter(function(t) { return t.down > now(); }).length; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

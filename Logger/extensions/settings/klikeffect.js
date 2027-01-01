(function() {
  if (window.__ghk_uit && window.__ghk_uit('klikeffect')) return; // hidden in the menu = off
  // Interaction > Mouse > Klikeffect: a small effect where you click. The second tab is the square under your mouse (rooms/muisvakje.js).
  // Only you see it; always off when the hotel starts (owner, 2026-12-28); the look you chose is kept. It never takes a click and leaves your mouse as it is.
  // Every effect is a few elements that move with transform and opacity only, so the video card does it.
  if (window.__ghk_klik) return;
  const KEY = '__ghk_klikeffect', MOST = 10; // effects at the same time
  const KINDS = [['ring', 'Ring'], ['golf', 'Golf'], ['tegel', 'Tegel'], ['stralen', 'Stralen'], ['vonken', 'Vonken'], ['sterren', 'Sterren'], ['hartjes', 'Hartjes'], ['sneeuw', 'Sneeuw'], ['bubbels', 'Bubbels'], ['confetti', 'Confetti'], ['pixels', 'Pixels'], ['noten', 'Muzieknoten']];
  const COLOURS = [['#ffffff', 'Wit'], ['hoofd', 'Je Gheloo-kleur'], ['#ffd23f', 'Goud'], ['#ff6fae', 'Roze'], ['#ff5a4f', 'Rood'], ['#5fd97a', 'Groen'], ['#5cc8ff', 'Blauw'], ['mix', 'Regenboog']];
  const SIZES = [[0.7, 'Klein'], [1, 'Gewoon'], [1.5, 'Groot']];
  const RAINBOW = ['#ff5a4f', '#ff9f40', '#ffd23f', '#5fd97a', '#5cc8ff', '#9a7cff', '#ff6fae'];
  const _set = { on: false, soort: 'ring', kleur: '#ffffff', maat: 0.7, gebruik: false }; // on is never read back: off at every start
  try {
    const was = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (typeof was.gebruik === 'boolean') _set.gebruik = was.gebruik; // only when you use a furni
    if (KINDS.some(function(k) { return k[0] === was.soort; })) _set.soort = was.soort;
    if (COLOURS.some(function(c) { return c[0] === was.kleur; })) _set.kleur = was.kleur;
    if (SIZES.some(function(s) { return s[0] === was.maat; })) _set.maat = was.maat;
  } catch (_) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {}
    if (window.Gheloo && window.Gheloo.setActive) window.Gheloo.setActive('klikeffect_aan', _set.on);
    draw();
  }

  // ── The effects ──
  const rnd = function(a, b) { return a + Math.random() * (b - a); };
  const SHAPES = {
    ster: '<path d="M8 .8l2.100 4.700 5.100.500-3.900 3.400 1.200 5L8 11.800 3.500 14.400l1.200-5L.800 6l5.100-.500z"/>',
    hart: '<path d="M8 14.200C2.500 10.300.900 7.700.900 5.300.900 3.200 2.500 1.700 4.400 1.700c1.500 0 2.800.800 3.600 2.200.800-1.400 2.100-2.200 3.600-2.200 1.900 0 3.500 1.500 3.500 3.600 0 2.400-1.600 5-7.100 8.900z"/>',
    vlok: '<path d="M8 .8v14.400M1.800 4.400l12.400 7.200M14.200 4.400L1.800 11.600M6 2.200l2 1.800 2-1.800M6 13.800l2-1.800 2 1.800" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round"/>',
    noot: '<path d="M5.500 12V3l7.500-1.700v8.900" fill="none" stroke="currentColor" stroke-width="1.700"/><ellipse cx="3.700" cy="12.300" rx="2.500" ry="2"/><ellipse cx="11.200" cy="10.500" rx="2.500" ry="2"/>'
  };
  // The tile you point at: its middle on the screen, and how far you are zoomed in
  function tile() {
    try {
      const e = window.RoomEngine, r = e.activeRoomId, o = e.getRoomObjectCursor(r), cv = e.getRoomInstanceRenderingCanvas(r, 1), box = document.querySelector('canvas').getBoundingClientRect();
      if (o.getState(0) === 1) return null; // hidden: you do not point at a tile
      const s = e.getRoomInstanceGeometry(r, 1).getScreenPoint(o.getLocation());
      return { x: box.left + s.x * cv.scale + cv.width / 2 + cv.screenOffsetX, y: box.top + s.y * cv.scale + cv.height / 2 + cv.screenOffsetY, m: cv.scale };
    } catch (_) { return null; }
  }
  function show(x, y, where, on) {
    const at = _set.soort === 'tegel' && on || null;
    if (at) { x = at.x; y = at.y; }
    const box = document.createElement('div'), kind = _set.soort, m = _set.maat * (at ? at.m : 1);
    box.className = '__ghk_klik';
    box.style.left = x + 'px';
    box.style.top = y + 'px';
    let n = Math.floor(Math.random() * RAINBOW.length), longest = 0;
    const colour = function() { return _set.kleur === 'mix' ? RAINBOW[n++ % RAINBOW.length] : _set.kleur === 'hoofd' ? 'var(--ghk-accent,' + (window.__ghk_hoofdkleur || '#6c7cff') + ')' : _set.kleur; };
    // One piece: w × h pixels, from one place to another; extra: more css
    const piece = function(w, h, css, from, to, ms, wait, ease, shape) {
      const p = document.createElement('i');
      p.style.cssText = 'width:' + w * m + 'px;height:' + h * m + 'px;margin:' + -h * m / 2 + 'px 0 0 ' + -w * m / 2 + 'px;color:' + colour() + ';' + css;
      if (shape) p.innerHTML = '<svg viewBox="0 0 16 16" width="100%" height="100%" fill="currentColor">' + SHAPES[shape] + '</svg>';
      box.appendChild(p);
      const place = function(s) { return 'translate(' + (s.x || 0) * m + 'px,' + (s.y || 0) * m + 'px) ' + (s.before || '') + ' rotate(' + (s.r || 0) + 'deg) scale(' + (s.s === undefined ? 1 : s.s) + ')'; };
      p.animate([{ transform: place(from), opacity: from.o === undefined ? 1 : from.o }, { opacity: to.mid === undefined ? 0.9 : to.mid, offset: 0.55 }, { transform: place(to), opacity: 0 }], { duration: ms, delay: wait || 0, easing: ease || 'cubic-bezier(.15,.7,.3,1)', fill: 'both' });
      longest = Math.max(longest, ms + (wait || 0));
    };
    const circle = 'box-sizing:border-box;border:3px solid currentColor;border-radius:50%;', around = function(count, each) { const turn = rnd(0, 6.28); for (let i = 0; i < count; i++) each(turn + i * 6.283 / count, i); };
    if (kind === 'ring') piece(46, 46, circle, { s: 0.2 }, { s: 1, mid: 0.6 }, 420);
    else if (kind === 'golf') for (let i = 0; i < 3; i++) piece(64, 64, circle.replace('3px', '2.500px'), { s: 0.08, o: 0.95 }, { s: 1, mid: 0.5 }, 620, i * 120);
    // The shape of a floor tile: a square on its point, half as high
    else if (kind === 'tegel') for (let i = 0; i < 2; i++) piece(46, 46, 'box-sizing:border-box;border:3px solid currentColor;', { before: 'scaleY(.5)', r: 45, s: 0.2 }, { before: 'scaleY(.5)', r: 45, s: 1, mid: 0.6 }, 480, i * 130);
    else if (kind === 'stralen') around(8, function(a) { const r = a * 57.296 + 90; piece(3, 13, 'border-radius:2px;background:currentColor;', { x: Math.cos(a) * 9, y: Math.sin(a) * 9, r: r, s: 0.5 }, { x: Math.cos(a) * 27, y: Math.sin(a) * 27, r: r, s: 0.7 }, 400); });
    else if (kind === 'vonken') around(12, function(a) { const d = rnd(18, 40), z = rnd(4, 7); piece(z, z, 'border-radius:50%;background:currentColor;box-shadow:0 0 6px currentColor;', {}, { x: Math.cos(a) * d, y: Math.sin(a) * d + 8, s: 0.2 }, rnd(420, 640)); });
    else if (kind === 'sterren') around(6, function(a) { const d = rnd(22, 38); piece(13, 13, '', { s: 0.3 }, { x: Math.cos(a) * d, y: Math.sin(a) * d, r: rnd(-160, 160), s: 0.8 }, rnd(520, 700), 0, '', 'ster'); });
    else if (kind === 'hartjes') for (let i = 0; i < 5; i++) piece(15, 15, '', { x: rnd(-6, 6), s: 0.3 }, { x: (i - 2) * 11 + rnd(-4, 4), y: rnd(-52, -30), r: rnd(-25, 25), s: rnd(0.7, 1.1) }, rnd(700, 950), i * 45, '', 'hart');
    else if (kind === 'sneeuw') for (let i = 0; i < 7; i++) piece(13, 13, '', { x: (i - 3) * 5, y: -8, s: 0.4 }, { x: (i - 3) * 12 + rnd(-6, 6), y: rnd(22, 48), r: rnd(-140, 140), s: rnd(0.6, 1) }, rnd(800, 1100), i * 25, 'ease-out', 'vlok');
    else if (kind === 'bubbels') for (let i = 0; i < 6; i++) { const z = rnd(7, 15); piece(z, z, 'box-sizing:border-box;border:2px solid currentColor;border-radius:50%;', { x: rnd(-8, 8), s: 0.3 }, { x: rnd(-24, 24), y: rnd(-54, -26), s: 1 }, rnd(650, 950), i * 40, 'ease-out'); }
    else if (kind === 'confetti') for (let i = 0; i < 14; i++) { const a = rnd(-2.7, -0.44), d = rnd(20, 46); piece(5, 9, 'border-radius:1px;background:currentColor;', {}, { x: Math.cos(a) * d, y: Math.sin(a) * d + rnd(26, 48), r: rnd(-400, 400) }, rnd(650, 950), 0, 'cubic-bezier(.2,.6,.5,1)'); }
    else if (kind === 'pixels') around(8, function(a, i) { const far = i % 2 ? 20 : 28, d = Math.round(i * 45) * 0.01745; piece(7, 7, 'background:currentColor;', { x: Math.cos(d) * 6, y: Math.sin(d) * 6 }, { x: Math.cos(d) * far, y: Math.sin(d) * far, s: 0.3 }, 420, 0, 'steps(6,end)'); });
    else for (let i = 0; i < 3; i++) piece(17, 17, '', { x: (i - 1) * 8, s: 0.3 }, { x: (i - 1) * 20, y: rnd(-50, -34), r: rnd(-20, 20) }, rnd(750, 950), i * 90, '', 'noot');
    const host = where || document.documentElement;
    if (!where) { const old = host.querySelectorAll(':scope > .__ghk_klik'); if (old.length >= MOST) old[0].remove(); }
    host.appendChild(box);
    setTimeout(function() { box.remove(); }, longest + 40);
  }
  // Only a real click: when the mouse moves while the button is down (moving the room, a window, a selection) nothing shows
  let down = null, last = null;
  window.addEventListener('mousedown', function(e) { down = _set.on && !(panel && panel.contains(e.target)) ? { x: e.clientX, y: e.clientY, b: e.button, on: _set.soort === 'tegel' && e.target && e.target.tagName === 'CANVAS' ? tile() : null } : null; }, true);
  window.addEventListener('mousemove', function(e) { if (down && (!e.buttons || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4)) down = null; }, true);
  window.addEventListener('mouseup', function(e) { const d = down; down = null;
    if (!d || d.b !== e.button || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    if (!_set.gebruik) return show(d.x, d.y, null, d.on);
    if (e.target && e.target.tagName === 'CANVAS') last = { x: d.x, y: d.y, on: d.on, t: performance.now(), twice: e.detail > 1 };
  }, true);
  // Only when you use a furni: the hotel says so right after your click
  function used(twice) {
    const l = last;
    if (!l || !_set.on || !_set.gebruik || performance.now() - l.t > 600 || twice && !l.twice) return;
    last = null;
    show(l.x, l.y, null, l.on);
  }
  setInterval(function() {
    const h = window.RoomEngine && window.RoomEngine._roomObjectEventHandler;
    if (!h || h.__ghk_ke) return;
    h.__ghk_ke = true;
    [['useObject'], ['changeRoomObjectState'], ['onRoomObjectFurnitureActionEvent'], ['onRoomObjectWidgetRequestEvent', true]].forEach(function(w) {
      const was = h[w[0]];
      if (typeof was !== 'function') return;
      h[w[0]] = function(e, id, type, what) {
        try { if (!/MOUSE/.test(e && e.type || what)) used(w[1]); } catch (_) {} // the action event also asks for another mouse pointer
        return was.apply(this, arguments);
      };
    });
  }, 1000);

  // ── The window where you choose ──
  let panel = null, body = null, page = null, square = null;
  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function choose(cls, on, title, click) {
    const b = el('button', cls + (on ? ' aan' : ''));
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-pressed', String(!!on));
    b.addEventListener('click', click);
    return b;
  }
  // Shows it in the big field, also while the effect is off
  function sample() { const f = panel && panel.querySelector('.__ke_veld'); if (f) show(f.clientWidth / 2, f.clientHeight / 2 + 6, f); }
  function change(k, v) { _set[k] = v; _set.on = true; save(); sample(); }
  function draw() {
    if (!body) return;
    const sw = page.querySelector('.__ke_sw');
    sw.classList.toggle('aan', _set.on);
    sw.setAttribute('aria-checked', String(_set.on));
    body.textContent = '';
    const kinds = el('div', '__ke_soorten');
    KINDS.forEach(function(k) { const b = choose('__ke_soort', _set.soort === k[0], k[1], function() { change('soort', k[0]); }); b.textContent = k[1]; kinds.appendChild(b); });
    body.append(el('div', '__ke_kop', 'Soort'), kinds, el('div', '__ke_kop', 'Kleur'));
    const colours = el('div', '__ke_rij');
    COLOURS.forEach(function(c) {
      const b = choose('__ke_kleur', _set.kleur === c[0], c[1], function() { change('kleur', c[0]); });
      b.style.background = c[0] === 'mix' ? 'conic-gradient(' + RAINBOW.join(',') + ',' + RAINBOW[0] + ')' : c[0] === 'hoofd' ? 'var(--ghk-accent,' + (window.__ghk_hoofdkleur || '#6c7cff') + ')' : c[0];
      b.setAttribute('aria-label', c[1]);
      colours.appendChild(b);
    });
    const sizes = el('div', '__ke_soorten');
    SIZES.forEach(function(s) { const b = choose('__ke_soort', _set.maat === s[0], s[1], function() { change('maat', s[0]); }); b.textContent = s[1]; sizes.appendChild(b); });
    const when = el('div', '__ke_soorten __ke_twee');
    [[false, 'Bij elke klik'], [true, 'Meubel gebruiken']].forEach(function(w) { const b = choose('__ke_soort', _set.gebruik === w[0], w[0] ? 'Alleen als je een meubel gebruikt, zoals met dubbelklikken' : 'Overal waar je klikt', function() { change('gebruik', w[0]); }); b.textContent = w[1]; when.appendChild(b); });
    body.append(colours, el('div', '__ke_kop', 'Grootte'), sizes, el('div', '__ke_kop', 'Wanneer'), when);
  }
  function init() {
    const style = el('style');
    style.textContent =
      '.__ghk_klik{position:fixed;z-index:2147483645;pointer-events:none;width:0;height:0}.__ke_veld .__ghk_klik{position:absolute;z-index:1}' +
      '.__ghk_klik i{position:absolute;left:0;top:0;display:block;opacity:0;filter:drop-shadow(0 0 1px rgba(0,0,0,.7))}.__ghk_klik svg{display:block}' +
      '#__ke_panel{position:fixed;top:16px;right:16px;width:300px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__ke_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__ke_hdr span:first-child{flex:1}' +
      '.__ke_tabs{display:grid;grid-template-columns:1fr 1fr;gap:5px;padding:12px 12px 0}.__ke_aan{display:flex;align-items:center;justify-content:space-between;padding:12px 14px 0;font-weight:600}' +
      '.__ke_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__ke_close:hover{color:#eceefb}' +
      '.__ke_sw{position:relative;width:34px;height:18px;padding:0;border:0;border-radius:9px;background:#2a2c38;cursor:pointer}.__ke_sw:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .15s}.__ke_sw.aan{background:#6C7CFF}.__ke_sw.aan:after{transform:translateX(16px)}' +
      '.__ke_veld{position:relative;height:118px;margin:12px 12px 0;border-radius:10px;background:#1c1e2a;overflow:hidden;cursor:pointer}.__ke_veld small{position:absolute;left:0;right:0;bottom:7px;text-align:center;color:#82849a;font-size:11px}' +
      '.__ke_lijst{padding:2px 12px 14px}.__ke_kop{padding:12px 0 6px;color:#82849a;font-size:11px}.__ke_soorten{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}' +
      '.__ke_twee{grid-template-columns:1fr 1fr}.__ke_soort{padding:7px 4px;border:0;border-radius:8px;background:#1c1e2a;color:#eceefb;font:inherit;cursor:pointer}.__ke_soort:hover{background:#2a2c38}.__ke_soort.aan{background:#6C7CFF;color:#fff}' +
      '.__ke_rij{display:flex;justify-content:space-between}.__ke_kleur{width:26px;height:26px;padding:0;border:0;border-radius:50%;cursor:pointer}.__ke_kleur.aan{outline:2px solid #6C7CFF;outline-offset:3px}' +
      '#__ke_panel button:focus-visible{outline:2px solid #6C7CFF;outline-offset:2px}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = '__ke_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__ke_hdr'), close = el('span', '__ke_close', '×'), tabs = el('div', '__ke_tabs'), top = el('div', '__ke_aan'), sw = choose('__ke_sw', false, 'Aan of uit', function() { window.__ghk_klik.set(!_set.on); });
    sw.setAttribute('role', 'switch');
    sw.removeAttribute('aria-pressed');
    hdr.append(el('span', '', 'Klikeffect'), close);
    top.append(el('span', '', 'Klikeffect tonen'), sw);
    const field = el('div', '__ke_veld');
    field.appendChild(el('small', '', 'Klik hier om te proberen'));
    field.addEventListener('mousedown', function(e) { const r = field.getBoundingClientRect(); show(e.clientX - r.left, e.clientY - r.top, field); });
    body = el('div', '__ke_lijst');
    page = el('div');
    page.append(top, field, body);
    square = window.__ghk_vakje ? window.__ghk_vakje.inhoud() : el('div');
    [['Klikeffect', page], ['Muisvakje', square]].forEach(function(t, i, all) {
      const b = choose('__ke_soort', !i, t[0], function() {
        all.forEach(function(o, k) { const on = o === t; o[1].style.display = on ? '' : 'none'; tabs.children[k].classList.toggle('aan', on); tabs.children[k].setAttribute('aria-pressed', String(on)); });
      });
      b.textContent = t[0];
      t[1].style.display = i ? 'none' : '';
      tabs.appendChild(b);
    });
    panel.append(hdr, tabs, page, square);
    document.body.appendChild(panel);
    close.addEventListener('click', function() { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_ke_pos', function(e) { return e.target === close; });
    draw();
  }
  window.__ghk_klik = {
    on: function() { return _set.on; },
    set: function(on) { _set.on = !!on; save(); if (on) sample(); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

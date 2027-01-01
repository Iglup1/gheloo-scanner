// Snelbalk (Build Mode > Snelbalk): six places for furni above the chat line, next to them the last
// three kinds you placed: those move along by themselves. The clock turns them into three more places
// of your own. It is there while your inventory is open or you are building, and a few
// seconds after; the pin keeps it there.
//  - The six keys above the letters take a furni on the mouse: 1-9 on qwerty, & é " ' ( § è ! ç on azerty
//    (the place of the key counts, not the letter). The same key again puts it away. Only while you
//    are building or the inventory is open, and never while there is text in the chat line: a pinned
//    bar that you are not using leaves the keys alone.
//  - Filling a place is done in the inventory: point at a furni (or select it) and press the key, or
//    drag it onto the place, or click an empty place. The number is then on that furni in the
//    inventory. While you are building an empty place does nothing.
//  - Under it the switches for :bh, :bs and :bd (bouwstand.js). While one is on the bar stays, so
//    you do not forget it.
//  - The middle mouse button: on a furni in the inventory = into the first empty place, on a place = out
//  - Ran out: grey, a click opens the shop at that furni if it is for sale. What ran out and is not
//    for sale does not stay with the last three. Right click empties the place.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_snelbalk) return;
  window.__ghk_snelbalk = true;

  const KEY = '__ghk_snelbalk', SLOTS = 6, RECENT = 3, TAIL_MS = 8000, PLACE = 1258;
  const on = function() { return !window.__ghk_build || window.__ghk_build.on('snelbalk'); };
  const build = function() { return window.__ghk_plaatsen; };
  let _d = { slots: [], recent: [], pin: false, last: true };
  try { _d = Object.assign(_d, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  if (!Array.isArray(_d.slots)) _d.slots = [];
  if (!Array.isArray(_d.recent)) _d.recent = [];
  const slots = function() { return _d.last ? SLOTS : SLOTS + RECENT; };
  const sold = function(f) { return !window.__ghk_koopbaar || window.__ghk_koopbaar(f) === true; };
  function save() { try { localStorage.setItem(KEY, JSON.stringify(_d)); } catch (_) {} }

  // ── Furni: { k: 'S123' (type + type id), c: class name, n: name, s: picture of a poster } ──
  const items = function() { return build() ? build().items() : []; };
  function kindOf(i) {
    const f = window.FurniData && window.FurniData[i.type === 'S' ? 'floor' : 'wall'][i.typeId];
    return { k: i.type + i.typeId, c: f ? f.classname : '', n: f ? f.name : 'Meubel', s: i.classname === 'poster' ? String(i.stuff && i.stuff.data && i.stuff.data.state || '') : '' };
  }
  const same = function(a, b) { return !!a && !!b && a.k === b.k && (a.s || '') === (b.s || ''); };
  const stock = function(f) {
    return items().filter(function(i) { return i.type === f.k[0] && i.typeId === +f.k.slice(1) && (!f.s || same(kindOf(i), f)) && !build().pending(i.placementId); });
  };
  const byId = function(id) { return items().find(function(i) { return i.placementId === id; }); };
  let _held = null, _heldId = 0; // the kind on the mouse
  function held() {
    const p = build() && build().piece();
    if (!p) { _heldId = 0; return _held = null; }
    if (p.id !== _heldId) { const i = byId(p.id); if (i) { _held = kindOf(i); _heldId = p.id; } }
    return _held;
  }
  // Without ever having opened the inventory the page does not know what you have
  let _asked = 0;
  async function loaded() {
    if (window.Inventory && window.Inventory.loaded) return true;
    if (Date.now() - _asked > 10000) {
      _asked = Date.now();
      for (const id in window.PKT.OUT) if (window.shortName(window.PKT.OUT[id], 'OUT') === 'RequestFurniInventory') { window.sendPacket('OUT', +id, ''); break; }
    }
    for (let i = 0; i < 80 && !window.Inventory.loaded; i++) await new Promise(function(r) { setTimeout(r, 100); });
    return window.Inventory.loaded;
  }
  window.__ghk_voorraad = loaded; // loads the inventory when that did not happen yet
  function closeInventory() { const x = document.querySelector('.nitro-inventory .nitro-card-header-close'); if (x) x.click(); }
  async function take(f) {
    if (same(held(), f) && build().holding()) { build().stop(); draw(); return; }
    if (!await loaded()) return;
    const item = stock(f)[0];
    if (item) { closeInventory(); build().start(item); } else if (window.__sp_mappen && sold(f)) window.__sp_mappen.buy({ k: f.k, c: f.c, n: f.n });
    draw();
  }
  function fill(n, f) {
    const was = _d.slots.findIndex(function(x) { return same(x, f); });
    if (was !== -1) _d.slots[was] = null; // it moves to this place
    _d.slots[n] = f;
    save();
    draw();
  }
  // The furni that is meant in the open inventory: under the mouse, else the selected one
  const chosen = function() { return document.querySelector('.nitro-inventory') && !build().holding() && (window.__ghk_invMuis && window.__ghk_invMuis() || window.__ghk_invKeuze && window.__ghk_invKeuze()) || null; };
  // The number of its place on every furni in the inventory
  function numbers(ok) {
    if (!window.__ghk_invVakjes) return;
    window.__ghk_invVakjes().forEach(function(v) {
      const n = ok && v[1] ? _d.slots.slice(0, slots()).findIndex(function(f) { return f && f.k === v[1]; }) : -1;
      if (n === -1) v[0].removeAttribute('data-ghk-vak'); else if (v[0].getAttribute('data-ghk-vak') !== _names[n]) v[0].setAttribute('data-ghk-vak', _names[n]);
    });
  }
  function use(n, replace) {
    if (n >= slots()) { const f = _shownLast[n - SLOTS]; if (f) take(f); return !!f; }
    const f = _d.slots[n], mine = chosen();
    if ((!f || replace) && mine) { fill(n, mine); return true; }
    if (!f) return false;
    take(f);
    return true;
  }

  // ── What you used last ──
  window._outgoingManipulators.push(function(raw, id) {
    if (id !== PLACE || raw.byteLength < 9) return;
    used(byId(parseInt(new TextDecoder().decode(new Uint8Array(raw, 8)), 10)));
  });
  // Also called by plaats-fix.js at the click: a fast row is copied by the hotel, without that packet
  function used(i) {
    if (!i) return;
    const f = kindOf(i);
    if (same(_d.recent[0], f)) return;
    _d.recent = [f].concat(_d.recent.filter(function(x) { return !same(x, f); })).slice(0, SLOTS + RECENT);
    save();
  }
  if (build()) build().used = used;

  // ── The bar ──
  const style = document.createElement('style');
  style.textContent =
    '#__sb_balk{position:fixed;left:50%;bottom:66px;transform:translateX(-50%);z-index:84;display:none;flex-direction:column;gap:4px;padding:5px;border-radius:10px;background:#12131a;color:#eceefb;border:1px solid #23252f;box-shadow:0 6px 20px rgba(0,0,0,.45);font:11px/13px Ubuntu,sans-serif;user-select:none}#__sb_balk.show,#__sb_balk .rij{display:flex}#__sb_balk .rij{align-items:center;justify-content:center;gap:4px}' +
    'body.__sb_aan #__bt_balk{bottom:150px}' +
    '#__sb_balk button{position:relative;display:flex;align-items:center;justify-content:center;width:40px;height:40px;padding:0;border:0;border-radius:7px;background:#1c1e2a;color:inherit;font:inherit;cursor:pointer;transition:background-color .12s}#__sb_balk button:hover{background:#23252f}' +
    '#__sb_balk button.aan{box-shadow:inset 0 0 0 2px #6c7cff}#__sb_balk img{max-width:30px;max-height:30px;image-rendering:pixelated}#__sb_balk button.op img{opacity:.3;filter:grayscale(1)}' +
    '#__sb_balk i{position:absolute;top:2px;left:4px;font-style:normal;font-size:10px;line-height:11px;color:#82849a}#__sb_balk b{position:absolute;right:2px;bottom:2px;padding:0 3px;border-radius:4px;background:#0a0b10;font-weight:600;font-size:10px;line-height:12px}' +
    '.nitro-inventory .layout-grid-item[data-ghk-vak]::after{content:attr(data-ghk-vak);position:absolute;left:2px;bottom:2px;z-index:2;min-width:14px;height:14px;padding:0 3px;border-radius:4px;background:#6c7cff;color:#fff;font:700 10px/14px Ubuntu,sans-serif;text-align:center;pointer-events:none}' +
    '#__sb_balk .streep{align-self:stretch;width:1px;margin:3px 3px;background:#23252f}#__sb_balk button.pin{width:22px;background:transparent;color:#82849a}#__sb_balk button.pin.aan{box-shadow:none;color:#6c7cff}';
  (document.head || document.documentElement).appendChild(style);

  // The letter on the key, where the browser can tell
  let _names = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then(function(m) { _names = _names.map(function(n) { return m.get('Digit' + n) || n; }); _shown = ''; }).catch(function() {});

  let _shownLast = [];
  let _bar = null, _cells = null, _shown = '', _busyAt = -1e9, _active = false, _inside = false;
  function make() {
    _bar = document.createElement('div');
    _bar.id = '__sb_balk';
    _cells = document.createElement('div');
    _cells.className = 'rij';
    _bar.appendChild(_cells);
    if (window.__ghk_bouwstand) _bar.appendChild(window.__ghk_bouwstand.row);
    _bar.addEventListener('pointerdown', function() { _inside = true; });
    window.addEventListener('pointerup', function(e) {
      // A furni dragged out of the inventory is let go on a place
      const b = !_inside && held() && e.target.closest && e.target.closest('#__sb_balk [data-n]');
      _inside = false;
      if (b) { fill(+b.dataset.n, held()); build().stop(); }
    }, true);
    _bar.addEventListener('click', function(e) {
      const b = e.target.closest('button');
      if (!b || !_cells.contains(b)) return;
      b.blur();
      if (b.classList.contains('klok')) { _d.last = !_d.last; save(); } else if (b.classList.contains('pin')) { _d.pin = !_d.pin; save(); } else if (b.dataset.r) use(SLOTS + +b.dataset.r); else use(+b.dataset.n, e.shiftKey);
      draw();
    });
    _bar.addEventListener('contextmenu', function(e) {
      const b = e.target.closest('[data-n]');
      e.preventDefault();
      if (b) { _d.slots[+b.dataset.n] = null; save(); draw(); }
    });
    // The middle button empties a place too
    _bar.addEventListener('mousedown', function(e) {
      const b = e.button === 1 && e.target.closest('[data-n]');
      if (e.button === 1) e.preventDefault();
      if (b) { _d.slots[+b.dataset.n] = null; save(); draw(); }
    });
    document.body.appendChild(_bar);
  }
  // The middle button on a furni in the inventory: into the first empty place, once more = out of it
  window.addEventListener('mousedown', function(e) {
    if (e.button !== 1 || !e.target.closest || !e.target.closest('.nitro-inventory .layout-grid-item') || !on() || !rights()) return;
    const f = window.__ghk_invMuis && window.__ghk_invMuis();
    if (!f) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const at = _d.slots.slice(0, slots()).findIndex(function(x) { return same(x, f); });
    if (at !== -1) { _d.slots[at] = null; save(); draw(); return; }
    for (let n = 0; n < slots(); n++) if (!_d.slots[n]) { fill(n, f); return; }
    full();
  }, true);
  function full() { // no room: the bar shakes
    if (_bar) _bar.animate([{ marginLeft: '0' }, { marginLeft: '-6px' }, { marginLeft: '6px' }, { marginLeft: '-4px' }, { marginLeft: '0' }], 260);
  }
  const recent = function() { return _d.recent.filter(function(f) { return !window.Inventory || !window.Inventory.loaded || stock(f).length > 0 || same(held(), f) || sold(f); }).slice(0, RECENT); };
  function icon(f) {
    const e = window.RoomEngine;
    try { return (f.k[0] === 'S' ? e.getFurnitureFloorIconUrl(+f.k.slice(1)) : e.getFurnitureWallIconUrl(+f.k.slice(1), f.s || undefined)) || ''; } catch (_) { return ''; }
  }
  function rights() { try { return window.RoomEngine._roomSessionManager.getSession(window.RoomEngine.activeRoomId).controllerLevel >= 1; } catch (_) { return false; } }
  function draw() {
    if (!build()) return;
    const mine = held(), ok = on() && rights(), t = performance.now();
    numbers(ok);
    if (mine || build().wall() || document.querySelector('.nitro-inventory')) _busyAt = t;
    _active = ok && t - _busyAt < TAIL_MS;
    const stand = window.__ghk_bouwstand, show = _active || ok && (_d.pin || !!stand && stand.any());
    document.body.classList.toggle('__sb_aan', show);
    if (!show) { if (_bar) _bar.classList.remove('show'); return; }
    if (!_bar) make();
    if (stand) stand.wall(mine ? mine.k[0] === 'I' : build().wall());
    const know = items().length > 0, last = _shownLast = _d.last ? recent() : [];
    const cell = function(f, n) { return { f: f, n: n, left: f && know ? stock(f).length : -1, on: same(mine, f) }; };
    const list = [];
    for (let n = 0; n < slots(); n++) list.push(cell(_d.slots[n], n));
    const old = last.map(function(f) { const x = cell(f, -1); x.sold = x.left !== 0 || sold(f); return x; });
    list.forEach(function(x) { x.sold = x.left !== 0 || sold(x.f); });
    const state = JSON.stringify([list, old, _d.pin, _d.last, _names]);
    _bar.classList.add('show');
    if (state === _shown) return;
    _shown = state;
    _cells.textContent = '';
    const put = function(c, r) {
      const b = document.createElement('button'), f = c.f;
      b.type = 'button';
      const k = document.createElement('i');
      k.textContent = _names[r === undefined ? c.n : SLOTS + r];
      b.appendChild(k);
      if (r === undefined) b.dataset.n = c.n; else b.dataset.r = r;
      if (f) {
        const img = document.createElement('img'), src = icon(f);
        img.alt = f.n;
        if (src) img.src = src;
        b.appendChild(img);
        if (c.left >= 0) { const x = document.createElement('b'); x.textContent = c.left > 999 ? '999+' : c.left; b.appendChild(x); }
        b.title = f.n + (c.left === 0 ? c.sold ? '\nOp: klik om te kopen' : '\nOp, en niet in de shop' : '') + (r === undefined ? window.__ghk_invoer.tekst('\nMiddelste of rechtermuisknop: leegmaken\nShift + klik: vervangen') : '\nLaatst gebruikt');
      } else b.title = window.__ghk_invoer.tekst('Leeg. Vullen: open je inventaris, klik met de middelste muisknop op een meubel,\nof wijs het aan en druk ') + _names[c.n];
      b.classList.toggle('aan', c.on);
      b.classList.toggle('op', c.left === 0);
      _cells.appendChild(b);
    };
    const line = function() { const s = document.createElement('span'); s.className = 'streep'; _cells.appendChild(s); };
    list.forEach(function(c) { put(c); });
    if (old.length) { line(); old.forEach(put); }
    const clock = document.createElement('button');
    clock.type = 'button';
    clock.className = 'pin klok' + (_d.last ? ' aan' : '');
    clock.title = _d.last ? 'De laatste 3 schuiven vanzelf mee. Klik voor 3 extra eigen vakjes' : 'Klik om hier de laatste 3 gebruikte meubels te tonen';
    clock.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M8 4.700V8l2.300 1.500"/></svg>';
    _cells.appendChild(clock);
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'pin' + (_d.pin ? ' aan' : '');
    pin.title = _d.pin ? 'Blijft altijd staan. Klik om los te maken' : 'Altijd laten staan';
    pin.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor"><path d="M10 1.5 14.5 6l-1.2.6-.9-.1-2.6 2.6.2 2.7-1 1L6 9.8 2.6 13.4l-.9.3.3-.9L5.8 9.400 3.200 7l1-1 2.700.2 2.600-2.600-.1-.9z"/></svg>';
    _cells.appendChild(pin);
  }
  setInterval(draw, 200);

  // ── The keys ──
  window.addEventListener('keydown', function(e) {
    const m = /^Digit([1-9])$/.exec(e.code);
    if (!m || e.ctrlKey || e.altKey || e.metaKey || !_active) return;
    const el = e.composedPath()[0], typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ''));
    if (typing && (el.value !== '' || !el.closest('.nitro-room-chatinput-component, [class*=chat-input]'))) return;
    const n = m[1] - 1, mine = n < slots() && chosen();
    if (!mine && !held() && !(n < slots() ? _d.slots[n] : _shownLast[n - SLOTS])) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) use(n, !!mine);
  }, true);
})();

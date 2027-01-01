(function() {
  if (window.__ghk_uit && window.__ghk_uit('photooverlay')) return; // hidden in the menu = off
  // Photo Overlay — a reference photo over the room (replaces DeskPins + PeekThrough), plus
  // the 320×320 camera grid that used to be Grid Spawner. Only you see it.
  //
  // - Photo: choose a file or paste (Ctrl+V while the panel is open). Transparency, size,
  //   arrows/step and "Slepen" (drag it with the mouse; otherwise it is click-through so you
  //   can keep building underneath).
  // - Grid Overlay (own window, opened with the button in Photo Overlay): cols × rows cells of
  //   320×320 px (camera photo size); dropping the hotel camera above
  //   it snaps the viewfinder to the nearest cell center.
  // - Both are pinned to the room, not the screen: they move with the room camera and :zoom,
  //   and are back in the same spot when you re-enter the room. Everything is saved per room
  //   (settings in localStorage '__ghk_po', the photo in IndexedDB 'gheloo-photo-overlay').
  //
  // Room pinning: a client-only scoreboard (fake incoming ObjectAdd, height 63 so it sits above
  // everything) is put on the tile you stand on; its screen position from Nitro's RoomEngine
  // (getRoomObjectScreenLocation, exposed by core/eval-hook.js) minus its height gives the floor
  // point of that tile = the origin. Zoom factor = rendering canvas scale × geometry scale / 64
  // (measured 2026-11-11: :zoom 2 → 2, one height unit = 32 px at zoom 1). The client ignores an
  // ObjectAdd for an id it already has, so moving the anchor removes the old one first.
  if (!/(^|\.)leet\.city$/i.test(location.hostname)) return;
  if (window.top !== window) return;
  if (window.__ghk_photoOverlay) return;
  window.__ghk_photoOverlay = true;

  const ANCHOR_TYPE = 886734221;     // highscore_classic*1 — Highscore Klassiek - Totaal (Team)
  const ANCHOR_Z = 63;
  const CELL = 320;                  // camera photo size in screen px at zoom 1
  const FLOOR_CATEGORY = 10, ROOM_CANVAS_ID = 1;
  const CFG_KEY = '__ghk_po';
  const DB_NAME = 'gheloo-photo-overlay', DB_STORE = 'img';

  // rooms[roomId] = { x, y, img: { on, ix, iy, size, op, has }, grid: { on, cols, rows, dx, dy } }
  let _cfg = { rooms: {}, snap: true };
  try { Object.assign(_cfg, JSON.parse(localStorage.getItem(CFG_KEY) || '{}')); } catch (_) {}
  if (!_cfg.rooms) _cfg.rooms = {};
  function _save() { try { localStorage.setItem(CFG_KEY, JSON.stringify(_cfg)); } catch (_) {} }
  function _rid() { return window.Room && window.Room.id ? window.Room.id : null; }
  function _room(create) {
    const rid = _rid();
    if (!rid) return null;
    if (!_cfg.rooms[rid] && create) {
      _cfg.rooms[rid] = { x: null, y: null,
        img: { on: true, ix: 0, iy: 0, size: 100, op: 50, has: false },
        grid: { on: false, cols: 5, rows: 3, dx: 0, dy: 0 } };
    }
    return _cfg.rooms[rid] || null;
  }

  // ── photo storage (IndexedDB; localStorage is too small for images) ────────
  let _db = null;
  function _openDb() {
    if (_db) return Promise.resolve(_db);
    return new Promise(function(res, rej) {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function() { r.result.createObjectStore(DB_STORE); };
      r.onsuccess = function() { _db = r.result; res(_db); };
      r.onerror = function() { rej(r.error); };
    });
  }
  function _dbPut(key, blob) {
    return _openDb().then(function(db) { return new Promise(function(res, rej) {
      const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).put(blob, String(key));
      tx.oncomplete = function() { res(); }; tx.onerror = function() { rej(tx.error); };
    }); });
  }
  function _dbGet(key) {
    return _openDb().then(function(db) { return new Promise(function(res) {
      const r = db.transaction(DB_STORE).objectStore(DB_STORE).get(String(key));
      r.onsuccess = function() { res(r.result || null); }; r.onerror = function() { res(null); };
    }); });
  }
  function _dbDel(key) {
    return _openDb().then(function(db) { return new Promise(function(res) {
      const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).delete(String(key));
      tx.oncomplete = function() { res(); }; tx.onerror = function() { res(); };
    }); });
  }

  // ── room anchor (client-only scoreboard) ───────────────────────────────────
  let _anchorId = null, _anchorRoom = null;
  function _me() {
    const users = window.Room && window.Room.users;
    return users ? Object.values(users).find(function(u) { return u.name === window._selfName; }) : null;
  }
  function _inId(name) {
    if (!window.PKT || !window.PKT.IN) return null;
    for (const id in window.PKT.IN) if (window.shortName(window.PKT.IN[id], 'IN') === name) return parseInt(id, 10);
    return null;
  }
  function _spawnAnchor(rc) {
    const add = _inId('ObjectAdd'), rm = _inId('ObjectRemove'), me = _me();
    if (add === null || !window.Room || rc.x == null) return null;
    if (_anchorId && _anchorRoom === window.Room.id && rm !== null) window.sendPacket('IN', rm, '{s:"' + _anchorId + '"}{b:false}{i:0}{i:0}');
    _anchorId = 990000000 + Math.floor(Math.random() * 9999999); _anchorRoom = window.Room.id;
    const ownerId = me ? me.id : 1, owner = String(me ? me.name : 'a').replace(/["\\]/g, '');
    window.sendPacket('IN', add, '{i:' + _anchorId + '}{i:' + ANCHOR_TYPE + '}{i:' + rc.x + '}{i:' + rc.y + '}{i:0}' +
      '{s:"' + ANCHOR_Z + '"}{s:"0.65"}{i:0}{i:0}{s:"0"}{i:-1}{i:0}{i:' + ownerId + '}{s:"' + owner + '"}');
    return _anchorId;
  }
  function _anchorHere() {
    const rc = _room(true), me = _me();
    if (!rc || !me) return false;
    rc.x = me.x; rc.y = me.y; _save();
    return !!_spawnAnchor(rc);
  }

  let _canvasEl = null, _canvasAt = 0;
  function _canvasRect() {
    const now = Date.now();
    if (!_canvasEl || !_canvasEl.isConnected || now - _canvasAt > 2000) {
      _canvasAt = now;
      let best = null, area = 0;
      document.querySelectorAll('canvas').forEach(function(c) {
        const r = c.getBoundingClientRect();
        if (r.width * r.height > area) { area = r.width * r.height; best = c; }
      });
      _canvasEl = best;
    }
    return _canvasEl ? _canvasEl.getBoundingClientRect() : { left: 0, top: 0 };
  }
  function _zoomK() {
    const E = window.RoomEngine;
    let sc = 64, z = 1;
    try {
      const g = E.getRoomInstanceGeometry(E.activeRoomId, ROOM_CANVAS_ID);
      if (g && g.scale > 0) sc = g.scale;
      const rc = E.getRoomInstanceRenderingCanvas(E.activeRoomId, ROOM_CANVAS_ID);
      if (rc && isFinite(rc.scale)) z = rc.scale;
    } catch (_) {}
    return z * sc / 64;
  }
  // Screen point of the anchor tile's floor, or null.
  function _origin(k) {
    const E = window.RoomEngine;
    if (!E || !_anchorId || _anchorRoom !== _rid()) return null;
    let p = null;
    try { p = E.getRoomObjectScreenLocation(E.activeRoomId, _anchorId, FLOOR_CATEGORY, ROOM_CANVAS_ID); } catch (_) {}
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return null;
    const dpr = window.devicePixelRatio || 1, c = _canvasRect();
    return { x: c.left + p.x / dpr, y: c.top + (p.y + ANCHOR_Z * 32 * k) / dpr };
  }

  // ── DOM ──────────────────────────────────────────────────────────────────
  let _imgEl = null, _gridEl = null, _panel = null, _gpanel = null, _imgUrl = null, _imgRoom = null;
  let _dragging = null;
  // Off after every (re)login (user, 2026-11-11): nothing is shown or anchored until it is
  // opened from the menu; then everything comes back at its saved spot.
  let _on = false;

  function _build() {
    const style = document.createElement('style');
    style.textContent = [
      // The hotel page gives every <img> object-fit:none — then a bigger box only showed a bigger
      // crop of the photo at real size (user 2026-11-11). fill = the whole photo scales.
      '#__po_img{position:fixed;left:0;top:0;z-index:39;display:none;pointer-events:none;user-select:none;-webkit-user-drag:none;max-width:none!important;max-height:none!important;object-fit:fill!important;object-position:0 0!important}',
      '#__po_img.drag{pointer-events:auto;cursor:move;outline:2px dashed rgba(108,124,255,.9)}',
      '#__po_grid{position:fixed;left:0;top:0;pointer-events:none;z-index:40;display:none;outline:2px solid rgba(255,214,0,.95);',
      'background-image:linear-gradient(to right,rgba(255,214,0,.9) 2px,transparent 2px),linear-gradient(to bottom,rgba(255,214,0,.9) 2px,transparent 2px);',
      'background-size:' + CELL + 'px ' + CELL + 'px;box-shadow:0 0 0 1px rgba(0,0,0,.5)}',
      '.__po_panel{position:fixed;left:20px;top:140px;z-index:1001;display:none;font:12px system-ui,sans-serif;user-select:none;width:270px}',
      '#__po_gpanel{left:300px}',
      '.__po_panel *{box-sizing:border-box}',
      '.__po_w{background:#12131A;color:#eceefb;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.55);padding:9px;display:flex;flex-direction:column;gap:7px}',
      '.__po_h{display:flex;align-items:center;gap:6px;cursor:move}',
      '.__po_t{font:600 12px system-ui;flex:1}',
      '.__po_e{font:700 8px/1 monospace;letter-spacing:1.2px;color:#6C7CFF;text-transform:uppercase}',
      '.__po_x{cursor:pointer;color:#5c5e6b;font-size:15px;line-height:1;padding:0 4px}',
      '.__po_x:hover{color:#eceefb}',
      '.__po_sec{font:700 9px system-ui;letter-spacing:.6px;text-transform:uppercase;color:#5c5e6b;margin-top:2px}',
      '.__po_r{display:flex;align-items:center;gap:5px}',
      '.__po_l{color:#82849a;font-size:11px;min-width:74px}',
      '.__po_i{width:44px;font-size:12px;padding:3px 5px;border:1px solid #23252f;border-radius:6px;background:#0A0B10;color:#eceefb;outline:none;text-align:center}',
      '.__po_i:focus{border-color:#6C7CFF}',
      '.__po_rng{flex:1;accent-color:#6C7CFF}',
      '.__po_v{width:34px;text-align:right;color:#c9cbe0;font-size:11px}',
      '.__po_b{font:600 11px system-ui;padding:4px 7px;border-radius:6px;border:none;cursor:pointer;background:#23252f;color:#eceefb}',
      '.__po_b:hover{filter:brightness(1.2)}',
      '.__po_b.on{background:#A6B0FF;color:#0A0B10}',
      '.__po_b.flex{flex:1}',
      '.__po_pad{display:grid;grid-template-columns:repeat(3,26px);gap:2px}',
      '.__po_pad .__po_b{padding:3px 0}',
      '.__po_s{font-size:10px;color:#5c5e6b}',
      '.__po_drop{font-size:10px;color:#5c5e6b;text-align:center;padding:2px 0}',
    ].join('');
    document.head.appendChild(style);

    _imgEl = document.createElement('img');
    _imgEl.id = '__po_img';
    _imgEl.draggable = false;
    document.body.appendChild(_imgEl);
    _gridEl = document.createElement('div');
    _gridEl.id = '__po_grid';
    document.body.appendChild(_gridEl);

    // Arrow pad + step buttons; `which` = 'img' or 'grid' (what the arrows move).
    function pad(which, steps, def) {
      return '<div class="__po_r">' +
        '<div class="__po_pad">' +
          '<span></span><button class="__po_b" data-mv="0,-1">↑</button><span></span>' +
          '<button class="__po_b" data-mv="-1,0">←</button><button class="__po_b" data-reset="1" title="Terug naar het ankerpunt">⟲</button><button class="__po_b" data-mv="1,0">→</button>' +
          '<span></span><button class="__po_b" data-mv="0,1">↓</button><span></span>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:3px;margin-left:6px">' +
          '<span class="__po_s">Stap</span>' +
          '<div class="__po_r">' + steps.map(function(n) { return '<button class="__po_b' + (n === def ? ' on' : '') + '" data-step="' + n + '">' + n + '</button>'; }).join('') +
            '<input class="__po_i" data-stepin="1" type="text" inputmode="decimal" placeholder="eigen" title="Eigen stap, bv. 0.01 of 0,01" style="width:48px">' +
          '</div>' +
          '<span class="__po_s" data-off="' + which + '"></span>' +
        '</div>' +
      '</div>';
    }
    function panel(id, title, body) {
      const el = document.createElement('div');
      el.id = id; el.className = '__po_panel';
      el.innerHTML = '<div class="__po_w">' +
        '<div class="__po_h"><span class="__po_e">Gheloo</span><span class="__po_t">' + title + '</span><span class="__po_x" title="Venster sluiten (overlay blijft staan)">&times;</span></div>' +
        body + '</div>';
      document.body.appendChild(el);
      window.__ghk_makeDraggable(el, el.querySelector('.__po_h'), '__ghk_' + id + '_pos', function(e) { return e.target.classList.contains('__po_x'); });
      el.querySelector('.__po_x').addEventListener('click', function() { el.style.display = 'none'; });
      ['mousedown', 'pointerdown', 'click', 'dblclick', 'wheel', 'keydown'].forEach(function(t) { el.addEventListener(t, function(e) { e.stopPropagation(); }); });
      return el;
    }
    // Wires the arrow pad of one panel to the photo ('img') or grid offset.
    function wirePad(el, which) {
      let step = Number(el.querySelector('[data-step].on').dataset.step);
      const own = el.querySelector('[data-stepin]');
      el.querySelectorAll('[data-step]').forEach(function(b) {
        b.addEventListener('click', function() {
          step = Number(b.dataset.step);
          own.value = ''; own.classList.remove('on');
          el.querySelectorAll('[data-step]').forEach(function(o) { o.classList.toggle('on', o === b); });
        });
      });
      // Own step value, comma or dot (0.01 / 0,01).
      own.addEventListener('input', function() {
        const v = parseFloat(String(own.value).replace(',', '.'));
        if (!(v > 0)) return;
        step = v;
        el.querySelectorAll('[data-step]').forEach(function(o) { o.classList.remove('on'); });
      });
      el.querySelectorAll('[data-mv]').forEach(function(b) {
        b.addEventListener('click', function() {
          const rc = _room(true); if (!rc) return;
          const d = b.dataset.mv.split(',').map(Number);
          const r4 = function(x) { return Math.round(x * 10000) / 10000; };
          if (which === 'img') { rc.img.ix = r4(rc.img.ix + d[0] * step); rc.img.iy = r4(rc.img.iy + d[1] * step); }
          else { rc.grid.dx = r4(rc.grid.dx + d[0] * step); rc.grid.dy = r4(rc.grid.dy + d[1] * step); }
          _save(); _sync();
        });
      });
      el.querySelector('[data-reset]').addEventListener('click', function() {
        const rc = _room(true); if (!rc) return;
        if (which === 'img') { rc.img.ix = 0; rc.img.iy = 0; } else { rc.grid.dx = 0; rc.grid.dy = 0; }
        _save(); _sync();
      });
    }

    // ── Photo Overlay window ──
    _panel = panel('__po_panel', 'Photo Overlay',
      '<div class="__po_r">' +
        '<button class="__po_b flex" id="__po_pick">Kies foto</button>' +
        '<button class="__po_b" id="__po_imgshow">Verberg</button>' +
        '<button class="__po_b" id="__po_imgdel" title="Foto weghalen uit deze kamer">✕</button>' +
        '<input type="file" id="__po_file" accept="image/*" style="display:none">' +
      '</div>' +
      '<div class="__po_drop">of plak een afbeelding met Ctrl+V</div>' +
      '<div class="__po_r"><span class="__po_l">Transparantie</span><input type="range" class="__po_rng" id="__po_op" min="5" max="100"><span class="__po_v" id="__po_opv"></span></div>' +
      '<div class="__po_r"><span class="__po_l">Grootte %</span><input type="range" class="__po_rng" id="__po_size" min="5" max="400"><input class="__po_i" id="__po_sizen" type="number" min="1" max="1000" title="Exacte grootte in %"></div>' +
      '<div class="__po_r"><span class="__po_l">Slepen met muis</span><button class="__po_b" id="__po_fit" style="margin-left:auto" title="Foto op 75% van je schermhoogte, midden in beeld">Passend</button><button class="__po_b" id="__po_drag">Uit</button></div>' +
      '<div class="__po_sec">Verplaatsen</div>' +
      pad('img', [1, 10, 50], 10) +
      '<div class="__po_r">' +
        '<button class="__po_b flex" id="__po_anchor" title="Zet het ankerpunt (linksboven) op de tegel waar je nu staat">Anker naar mijn plek</button>' +
      '</div>' +
      '<div class="__po_s" id="__po_status"></div>' +
      '<div class="__po_sec" style="border-top:1px solid #23252f;padding-top:8px;margin-top:2px">Grid Overlay</div>' +
      '<button class="__po_b" id="__po_opengrid" style="width:100%;padding:7px" title="Apart venster: 320×320 camera raster">Open Grid Overlay</button>');

    // ── Grid Overlay window (opened from Photo Overlay) ──
    _gpanel = panel('__po_gpanel', 'Grid Overlay',
      '<div class="__po_r">' +
        '<input class="__po_i" id="__po_cols" type="number" min="1" max="50" title="Vakken breed">' +
        '<span class="__po_s">×</span>' +
        '<input class="__po_i" id="__po_rows" type="number" min="1" max="50" title="Vakken hoog">' +
        '<span class="__po_s">vakken van 320×320</span>' +
      '</div>' +
      '<div class="__po_r"><span class="__po_l">Raster</span><button class="__po_b" id="__po_gridshow" style="margin-left:auto">Toon</button></div>' +
      '<div class="__po_r"><span class="__po_l">Camera vastklikken</span><button class="__po_b" id="__po_snap" style="margin-left:auto">Aan</button></div>' +
      '<div class="__po_sec">Verplaatsen</div>' +
      pad('grid', [1, 10, 320], 10));

    const $ = function(s) { return _panel.querySelector(s); };
    const $g = function(s) { return _gpanel.querySelector(s); };
    $('#__po_pick').addEventListener('click', function() { $('#__po_file').click(); });
    $('#__po_file').addEventListener('change', function() { if (this.files && this.files[0]) _setPhoto(this.files[0]); this.value = ''; });
    $('#__po_imgshow').addEventListener('click', function() { const rc = _room(true); if (!rc) return; rc.img.on = !rc.img.on; _save(); _sync(); });
    $('#__po_imgdel').addEventListener('click', function() {
      const rc = _room(false), rid = _rid(); if (!rc || !rid) return;
      rc.img.has = false; _save(); _dbDel(rid); _loadPhoto(true); _sync();
    });
    $('#__po_op').addEventListener('input', function() { const rc = _room(true); if (!rc) return; rc.img.op = Number(this.value); _save(); _sync(); });
    // Resizing keeps the photo's center on the same spot (it used to grow from its top-left
    // corner, which mostly looked like it moved off screen instead of getting bigger).
    function resize(v) {
      const rc = _room(true); if (!rc) return;
      const n = Math.max(1, Math.min(1000, Number(v) || rc.img.size));
      const w = _imgEl.naturalWidth || 0, h = _imgEl.naturalHeight || 0;
      rc.img.ix = Math.round(rc.img.ix + w * (rc.img.size - n) / 200);
      rc.img.iy = Math.round(rc.img.iy + h * (rc.img.size - n) / 200);
      rc.img.size = n; _save(); _sync();
    }
    $('#__po_size').addEventListener('input', function() { resize(this.value); });
    $('#__po_sizen').addEventListener('change', function() { resize(this.value); });
    $('#__po_drag').addEventListener('click', function() { _imgEl.classList.toggle('drag'); _sync(); });
    $('#__po_fit').addEventListener('click', function() { _fitPhoto(); });
    $('#__po_anchor').addEventListener('click', function() { _anchorHere(); _sync(); });
    $('#__po_opengrid').addEventListener('click', function() {
      _gpanel.style.display = 'block';
      if (window.__ghk_bringToFront) window.__ghk_bringToFront(_gpanel);
      const rc = _room(true);
      if (rc && !rc.grid.on) { rc.grid.on = true; _save(); } // opening the grid window shows the grid
      _sync();
    });
    wirePad(_panel, 'img');

    const cols = $g('#__po_cols'), rows = $g('#__po_rows');
    function onGrid() {
      const rc = _room(true); if (!rc) return;
      const n = function(el, v) { const x = parseInt(el.value, 10); return Math.max(1, Math.min(50, Number.isFinite(x) ? x : v)); };
      rc.grid.cols = n(cols, rc.grid.cols); rc.grid.rows = n(rows, rc.grid.rows); _save(); _sync();
    }
    cols.addEventListener('input', onGrid); rows.addEventListener('input', onGrid);
    $g('#__po_gridshow').addEventListener('click', function() { const rc = _room(true); if (!rc) return; rc.grid.on = !rc.grid.on; _save(); _sync(); });
    $g('#__po_snap').addEventListener('click', function() { _cfg.snap = !_cfg.snap; _save(); _sync(); });
    wirePad(_gpanel, 'grid');

    // Drag the photo with the mouse (only in "Slepen" mode; otherwise it is click-through).
    _imgEl.addEventListener('mousedown', function(e) {
      if (!_imgEl.classList.contains('drag')) return;
      e.preventDefault(); e.stopPropagation();
      const rc = _room(true); if (!rc) return;
      _dragging = { x: e.clientX, y: e.clientY, ix: rc.img.ix, iy: rc.img.iy };
    });
    document.addEventListener('mousemove', function(e) {
      if (!_dragging) return;
      const rc = _room(false); if (!rc) return;
      const f = (window.devicePixelRatio || 1) / (_zoomK() || 1);
      rc.img.ix = Math.round(_dragging.ix + (e.clientX - _dragging.x) * f);
      rc.img.iy = Math.round(_dragging.iy + (e.clientY - _dragging.y) * f);
    }, true);
    document.addEventListener('mouseup', function() { if (_dragging) { _dragging = null; _save(); _sync(); } }, true);

    // Paste an image while the panel is open (not while typing in the chat).
    document.addEventListener('paste', function(e) {
      if (!_panel || _panel.style.display === 'none') return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') && !_panel.contains(t)) return;
      const items = (e.clipboardData && e.clipboardData.items) || [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          const f = items[i].getAsFile();
          if (f) { e.preventDefault(); _setPhoto(f); return; }
        }
      }
    });
  }

  // Photos are often far bigger than the screen (e.g. 2048×2732): then a bigger size only pushes
  // more of it off screen, which looks like cropping. "Passend" (and every new photo) sizes it
  // to 75% of the window height and puts its center in the middle of the window.
  function _fitPhoto() {
    const rc = _room(false), k = _zoomK();
    if (!rc || !_imgEl.naturalWidth || !(k > 0)) return false;
    const o = _origin(k);
    if (!o) return false;
    const f = k / (window.devicePixelRatio || 1);
    const size = Math.max(1, Math.min(1000, Math.round(window.innerHeight * 0.75 / (_imgEl.naturalHeight * f) * 100)));
    const w = _imgEl.naturalWidth * size / 100, h = _imgEl.naturalHeight * size / 100;
    rc.img.size = size;
    rc.img.ix = Math.round((window.innerWidth / 2 - o.x) / f - w / 2);
    rc.img.iy = Math.round((window.innerHeight / 2 - o.y) / f - h / 2);
    _save(); _sync();
    return true;
  }

  function _status(t) { if (_panel) _panel.querySelector('#__po_status').textContent = t || ''; }

  function _setPhoto(blob) {
    const rid = _rid(), rc = _room(true);
    if (!rid || !rc) { _status('Ga eerst een kamer binnen.'); return; }
    if (rc.x == null) _anchorHere();
    _dbPut(rid, blob).then(function() {
      rc.img.has = true; rc.img.on = true; rc.img.ix = 0; rc.img.iy = 0; _save();
      _imgEl.addEventListener('load', function once() { _imgEl.removeEventListener('load', once); setTimeout(_fitPhoto, 50); });
      _loadPhoto(true);
      _status('Foto opgeslagen voor deze kamer.');
    }).catch(function() { _status('Opslaan mislukt.'); });
  }
  function _loadPhoto(force) {
    const rid = _rid();
    if (!_imgEl || (!force && _imgRoom === rid)) return;
    _imgRoom = rid;
    if (_imgUrl) { URL.revokeObjectURL(_imgUrl); _imgUrl = null; }
    _imgEl.removeAttribute('src');
    const rc = _room(false);
    if (!rid || !rc || !rc.img.has) return;
    _dbGet(rid).then(function(b) {
      if (!b || _rid() !== rid) return;
      _imgUrl = URL.createObjectURL(b);
      _imgEl.src = _imgUrl;
    });
  }

  function _sync() {
    if (!_panel) return;
    const rc = _room(false), $ = function(s) { return _panel.querySelector(s); }, $g = function(s) { return _gpanel.querySelector(s); };
    const img = rc ? rc.img : { on: true, ix: 0, iy: 0, size: 100, op: 50, has: false };
    const grid = rc ? rc.grid : { on: false, cols: 5, rows: 3, dx: 0, dy: 0 };
    $('#__po_pick').textContent = img.has ? 'Andere foto' : 'Kies foto';
    $('#__po_imgshow').textContent = img.on ? 'Verberg' : 'Toon';
    $('#__po_imgshow').classList.toggle('on', !img.on);
    $('#__po_op').value = img.op; $('#__po_opv').textContent = img.op + '%';
    $('#__po_size').value = Math.min(400, img.size);
    if (document.activeElement !== $('#__po_sizen')) $('#__po_sizen').value = img.size;
    const drag = _imgEl.classList.contains('drag');
    $('#__po_drag').textContent = drag ? 'Aan' : 'Uit'; $('#__po_drag').classList.toggle('on', drag);
    $('[data-off="img"]').textContent = img.ix + ', ' + img.iy;
    if (document.activeElement !== $g('#__po_cols')) $g('#__po_cols').value = grid.cols;
    if (document.activeElement !== $g('#__po_rows')) $g('#__po_rows').value = grid.rows;
    $g('#__po_gridshow').textContent = grid.on ? 'Verberg' : 'Toon';
    $g('#__po_gridshow').classList.toggle('on', grid.on);
    $g('#__po_snap').textContent = _cfg.snap ? 'Aan' : 'Uit'; $g('#__po_snap').classList.toggle('on', !!_cfg.snap);
    $g('[data-off="grid"]').textContent = grid.dx + ', ' + grid.dy;
  }

  // Every frame: place photo + grid at the room anchor.
  let _gridSig = '';
  function _tick() {
    requestAnimationFrame(_tick);
    if (!_imgEl) return;
    const rc = _on ? _room(false) : null, k = _zoomK();
    const o = rc && k > 0 ? _origin(k) : null;
    if (!o) { _imgEl.style.display = 'none'; _gridEl.style.display = 'none'; return; }
    const dpr = window.devicePixelRatio || 1, f = k / dpr;
    if (rc.img.has && rc.img.on && _imgEl.naturalWidth) {
      _imgEl.style.display = 'block';
      _imgEl.style.opacity = String(rc.img.op / 100);
      _imgEl.style.width = (_imgEl.naturalWidth * rc.img.size / 100 * f) + 'px';
      _imgEl.style.height = (_imgEl.naturalHeight * rc.img.size / 100 * f) + 'px';
      _imgEl.style.left = (o.x + rc.img.ix * f) + 'px';
      _imgEl.style.top = (o.y + rc.img.iy * f) + 'px';
    } else _imgEl.style.display = 'none';
    if (rc.grid.on) {
      // Cells stay 320 screen px at every zoom = exactly one camera shot (user, 2026-11-11);
      // only the grid's corner is pinned to the room.
      const cell = CELL / dpr, sig = rc.grid.cols + 'x' + rc.grid.rows + '@' + cell;
      if (sig !== _gridSig) {
        _gridSig = sig;
        _gridEl.style.width = (rc.grid.cols * cell) + 'px';
        _gridEl.style.height = (rc.grid.rows * cell) + 'px';
        _gridEl.style.backgroundSize = cell + 'px ' + cell + 'px';
      }
      _gridEl.style.display = 'block';
      _gridEl.style.left = (o.x + rc.grid.dx * f) + 'px';
      _gridEl.style.top = (o.y + rc.grid.dy * f) + 'px';
    } else _gridEl.style.display = 'none';
  }

  // Entering a room with a saved overlay: put the anchor back and load its photo.
  let _seenRoom = null;
  setInterval(function() {
    const rid = _rid();
    if (!rid || rid === _seenRoom) return;
    if (!window.Room.floorItems || !Object.keys(window.Room.floorItems).length) return; // not loaded yet
    _seenRoom = rid;
    _anchorId = null;
    if (!_imgEl) _build();
    _loadPhoto(true);
    _sync();
    const rc = _room(false);
    if (_on && rc && rc.x != null) setTimeout(function() { if (_rid() === rid) _spawnAnchor(rc); }, 1000);
  }, 1000);

  // ── camera snap (hotel camera viewfinder → nearest grid cell center) ────────
  // .draggable-window's left/top/transform belong to React, so the correction goes into margin.
  // Only after a real drag: the shutter button sits inside the drag area, and a plain click on
  // it used to snap (= the camera jumped) — user, 2026-11-11.
  let _camDrag = null; // { win, x, y } window position at mousedown
  document.addEventListener('mousedown', function(e) {
    const t = e.target;
    _camDrag = null;
    if (!t || !t.closest || !t.closest('.camera-canvas.drag-handler') || t.closest('.camera-button, button, .btn')) return;
    const vf = document.querySelector('.camera-view-finder');
    const win = vf && vf.closest('.draggable-window');
    if (!win) return;
    const r = win.getBoundingClientRect();
    _camDrag = { win: win, x: r.left, y: r.top };
  }, true);
  document.addEventListener('mouseup', function() {
    const d = _camDrag;
    _camDrag = null;
    if (!d) return;
    setTimeout(function() {
      const r = d.win.getBoundingClientRect();
      if (Math.abs(r.left - d.x) + Math.abs(r.top - d.y) < 4) return; // not moved: just a click
      _snapCamera();
    }, 30);
  }, true);
  function _snapCamera() {
    if (!_cfg.snap || !_gridEl || _gridEl.style.display === 'none') return;
    const vf = document.querySelector('.camera-view-finder');
    const win = vf && vf.closest('.draggable-window');
    if (!vf || !win) return;
    const v = vf.getBoundingClientRect(), g = _gridEl.getBoundingClientRect();
    const cell = parseFloat(_gridEl.style.backgroundSize) || CELL;
    const cx = v.left + v.width / 2, cy = v.top + v.height / 2;
    if (cx < g.left - cell / 2 || cx > g.right + cell / 2 || cy < g.top - cell / 2 || cy > g.bottom + cell / 2) return;
    const cols = Math.max(1, Math.round(g.width / cell)), rows = Math.max(1, Math.round(g.height / cell));
    const col = Math.max(0, Math.min(cols - 1, Math.floor((cx - g.left) / cell)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor((cy - g.top) / cell)));
    const ml = parseFloat(win.style.marginLeft) || 0, mt = parseFloat(win.style.marginTop) || 0;
    win.style.marginLeft = Math.round(ml + g.left + (col + 0.5) * cell - cx) + 'px';
    win.style.marginTop = Math.round(mt + g.top + (row + 0.5) * cell - cy) + 'px';
  }

  (function _start() {
    if (!document.body || !window.__ghk_makeDraggable || (!window.RoomEngine && !window.PKT)) { setTimeout(_start, 500); return; }
    if (!_imgEl) _build();
    requestAnimationFrame(_tick);
  })();

  // Menu (Rooms > Room Tools > Photo Overlay): open the panel; first time in a room anchors it
  // on your tile.
  window.__po_open = function() {
    _on = true;
    if (!_panel) _build();
    const rc = _room(true);
    if (rc && rc.x == null) _anchorHere();
    else if (rc && !_anchorId) _spawnAnchor(rc);
    _panel.style.display = 'block';
    if (window.__ghk_bringToFront) window.__ghk_bringToFront(_panel);
    _sync();
  };
})();

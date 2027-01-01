(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  // Zoom+ — :zoom with any number, and the zoom remembered per room.
  //
  // Leet's own :zoom only takes whole numbers (:zoom 2 = 2×, :zoom 0 = scale 0 = nothing drawn).
  // This catches ":zoom X" in the chat box before the client sees it and sets the room's
  // rendering-canvas scale itself (RoomEngine.setRoomInstanceRenderingCanvasScale, measured
  // 2026-11-11: 1.5 works and Grid Spawner follows it):
  //   X > 0  → that scale        (:zoom 1.5, :zoom 3)
  //   X <= 0 → zoom further out  (:zoom 0 = ½, :zoom -1 = ¼, :zoom -2 = ⅛)
  // The zoom (scale != 1) is saved per room and put back when you enter that room again.
  if (!/(^|\.)leet\.city$/i.test(location.hostname)) return;
  if (window.top !== window) return;
  if (window.__ghk_zoomPlus) return;
  window.__ghk_zoomPlus = true;

  const KEY = '__ghk_zoom_views'; // { roomId: { s: scale } }
  const CANVAS = 1;
  let _views = {};
  try { _views = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) {}
  function _save() { try { localStorage.setItem(KEY, JSON.stringify(_views)); } catch (_) {} }

  function _E() { return window.RoomEngine; }
  function _rid() { const E = _E(); return E && E.activeRoomId != null && E.activeRoomId !== -1 ? E.activeRoomId : null; }

  // Never so small that the room is a dot.
  function _scaleFor(x) { return Math.max(1 / 16, x > 0 ? x : Math.pow(2, x - 1)); }

  function _setZoom(scale) {
    const E = _E(), rid = _rid();
    if (!E || rid == null || !(scale > 0)) return false;
    try { E.setRoomInstanceRenderingCanvasScale(rid, CANVAS, scale, null, null, true); } catch (_) { return false; }
    return true;
  }

  // ── catch ":zoom X" typed in the room chat box ─────────────────────────────
  const ZOOM_RE = /^\s*:zoom\s+(-?\d+(?:[.,]\d+)?)\s*$/i;
  function _clearInput(inp) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(inp, '');
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  }
  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Enter') return;
    const inp = e.target;
    if (!inp || inp.tagName !== 'INPUT' || !inp.closest || !inp.closest('.nitro-room-chatinput-component, [class*=chat-input]')) return;
    const m = ZOOM_RE.exec(inp.value || '');
    if (!m) return;
    const x = parseFloat(m[1].replace(',', '.'));
    if (!isFinite(x)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    _clearInput(inp);
    _entryUntil = 0;
    _setZoom(Math.min(16, _scaleFor(x)));
  }, true);

  // ── on entry: the zoom of that room back, and the view on your own avatar ────────────────
  // The offset is not saved: a saved spot could lie outside the room, which gave an empty screen after
  // a relog, and with a door far from the room (or the client's camera-follow off) the avatar was out
  // of sight. So every entry looks at the avatar (2026-12-26).
  // At scale 1 the client's own camera glides to the avatar; that glide is finished at once, so the
  // two never pull at the view against each other (that was the flicker of 2026-11-15).
  let _room = null, _entryUntil = 0, _last = 0, _dragged = false;
  const ENTRY_MS = 2500;
  window.onPacket('RoomReady', function() { _room = null; });
  document.addEventListener('mousedown', function() { _dragged = true; }, true);
  document.addEventListener('wheel', function() { _dragged = true; }, { capture: true, passive: true });

  function _moveTo(E, rid, cam, x, y) {
    if (cam) { cam._targetLoc = null; cam.resetLocation({ x: -x, y: -y, z: 0 }); }
    E.setRoomInstanceRenderingCanvasOffset(rid, CANVAS, { x: x, y: y });
  }

  // Returns true once the avatar is there and in view.
  function _lookAtAvatar(E, rid, scale) {
    const data = E.getRoomInstanceData(rid), cam = data && data.roomCamera;
    const canvas = E.getRoomInstanceRenderingCanvas(rid, CANVAS);
    const me = cam && E.getRoomObject(rid, cam.targetId, cam.targetCategory);
    if (!me || !canvas || !canvas.geometry) return false;
    if (scale === 1 && cam.isMoving) _moveTo(E, rid, cam, -cam._targetLoc.x, -cam._targetLoc.y);
    const p = canvas.geometry.getScreenPoint(me.getLocation());
    if (!p) return false;
    // canvas.width/height grow with the zoom; the screen does not.
    const w = canvas.width / scale, h = canvas.height / scale;
    const px = p.x * scale + canvas.width / 2, py = p.y * scale + canvas.height / 2; // without the offset
    const x = px + canvas.screenOffsetX, y = py + canvas.screenOffsetY;
    if (x < w * 0.12 || x > w * 0.88 || y < h * 0.15 || y > h * 0.85) _moveTo(E, rid, scale === 1 ? cam : null, Math.round(w / 2 - px), Math.round(h / 2 - py));
    return true;
  }

  setInterval(function() {
    const E = _E(), rid = _rid();
    if (!E || rid == null) { _room = null; return; }
    let s;
    try { s = E.getRoomInstanceRenderingCanvasScale(rid, CANVAS); } catch (_) { return; }
    if (!(s > 0) || !E.getRoomInstanceRenderingCanvas(rid, CANVAS)) return;
    if (rid !== _room) {
      _room = rid; _dragged = false; _last = s;
      _entryUntil = Date.now() + ENTRY_MS;
    }
    if (_entryUntil) {
      // Until the avatar is there; a big room can take a while, but never against the player's own mouse.
      if (_dragged || Date.now() > _entryUntil) _entryUntil = 0;
      else {
        const v = _views[rid];
        if (v && s !== v.s) { _setZoom(v.s); s = v.s; }
        // What the player did before the avatar was there does not count
        try { if (!_lookAtAvatar(E, rid, s)) _dragged = false; } catch (_) {}
        _last = s;
        return;
      }
    }
    if (s === _last) return;
    _last = s;
    if (s === 1) delete _views[rid]; else _views[rid] = { s: s };
    _save();
  }, 50);

  // ── Ctrl + mouse wheel: the room zooms, not the page ────────────────────────────────
  // The spot under the mouse stays where it is. Ctrl with + and - still zooms the page.
  const STEPS = [1 / 16, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16];
  const GLIDE_MS = 130;
  let _glide = null, _wheel = 0, _wheelAt = 0; // _glide: { from, to, x, y, t, rid }
  // spot: the place in the room that has to stay at x,y of the screen
  function _spotAt(x, y) {
    const c = _E().getRoomInstanceRenderingCanvas(_rid(), CANVAS);
    return { x: (x - c.screenOffsetX - c.width / 2) / c.scale, y: (y - c.screenOffsetY - c.height / 2) / c.scale };
  }
  function _zoomAt(scale, x, y, spot) {
    const E = _E(), rid = _rid(), canvas = E.getRoomInstanceRenderingCanvas(rid, CANVAS);
    if (!canvas) return;
    E.setRoomInstanceRenderingCanvasScale(rid, CANVAS, scale, null, null, true);
    E.setRoomInstanceRenderingCanvasOffset(rid, CANVAS, { x: Math.round(x - canvas.width / 2 - spot.x * scale), y: Math.round(y - canvas.height / 2 - spot.y * scale) });
    const data = E.getRoomInstanceData(rid), cam = data && data.roomCamera; // as after dragging, or it glides back
    if (cam) { cam._targetLoc = null; cam.centeredLocX = cam.centeredLocY = false; cam.resetLocation({ x: -canvas.screenOffsetX, y: -canvas.screenOffsetY, z: 0 }); }
  }
  function _step() {
    const g = _glide;
    if (!g || g.rid !== _rid()) { _glide = null; return; }
    const k = Math.min(1, (performance.now() - g.t) / GLIDE_MS), soft = 1 - (1 - k) * (1 - k);
    try { _zoomAt(k === 1 ? g.to : g.from * Math.pow(g.to / g.from, soft), g.x, g.y, g.spot); } catch (_) { _glide = null; return; }
    if (k === 1) _glide = null; else requestAnimationFrame(_step);
  }
  // How far you are zoomed in, next to the mouse. Click on it to type your own percentage
  let _sign = null, _signOff = 0, _at = [0, 0];
  const _busy = function() { return document.activeElement === _sign || _sign.matches(':hover'); };
  function _hideSoon() {
    clearTimeout(_signOff);
    _signOff = setTimeout(function() { if (_busy()) _hideSoon(); else { _sign.style.opacity = 0; _sign.style.pointerEvents = 'none'; } }, 2000);
  }
  function _makeSign() {
    _sign = document.createElement('input');
    _sign.id = '__zp_proc';
    _sign.type = 'text'; _sign.inputMode = 'decimal'; _sign.maxLength = 6; _sign.autocomplete = 'off';
    _sign.title = 'Klik en typ je eigen zoom, Enter = klaar';
    _sign.style.cssText = 'position:fixed;z-index:60;box-sizing:border-box;width:62px;height:28px;padding:0 6px;text-align:center;border-radius:8px;outline:0;background:#12131a;color:#eceefb;border:1px solid #23252f;box-shadow:0 4px 14px rgba(0,0,0,.45);font:700 13px/16px Ubuntu,sans-serif;cursor:text;transition:opacity .2s';
    ['mousedown', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup', 'keypress'].forEach(function(t) { _sign.addEventListener(t, function(e) {
      e.stopPropagation(); // not for the room or the hotel's keys
      if (t !== 'keydown' || e.key !== 'Enter' && e.key !== 'Escape') return;
      if (e.key === 'Escape') _sign.value = '';
      _sign.blur();
    }); });
    _sign.addEventListener('focus', function() { _sign.style.borderColor = '#6c7cff'; _sign.select(); });
    _sign.addEventListener('blur', function() {
      _sign.style.borderColor = '#23252f';
      const v = parseFloat(_sign.value.replace(',', '.')), rid = _rid();
      if (rid == null) return;
      const now = _E().getRoomInstanceRenderingCanvasScale(rid, CANVAS);
      if (v > 0 && Math.round(now * 100) !== Math.round(v)) _glideTo(Math.max(1 / 16, Math.min(16, v / 100)), _at[0], _at[1]);
      else _sign.value = Math.round(now * 100) + '%';
      _hideSoon();
    });
    document.body.appendChild(_sign);
  }
  function _tell(scale) {
    if (!_sign) _makeSign();
    _sign.value = Math.round(scale * 100) + '%';
    if (_sign.style.opacity !== '1') { // stays where it came up, so you can get to it
      _sign.style.left = Math.min(innerWidth - 70, _at[0] + 18) + 'px';
      _sign.style.top = Math.max(6, _at[1] - 40) + 'px';
    }
    _sign.style.opacity = 1;
    _sign.style.pointerEvents = '';
    _hideSoon();
  }
  function _glideTo(to, x, y) {
    const rid = _rid(), now = _E().getRoomInstanceRenderingCanvasScale(rid, CANVAS);
    const busy = !!_glide, spot = busy && _glide.x === x && _glide.y === y ? _glide.spot : _spotAt(x, y);
    _glide = { from: now, to: to, x: x, y: y, t: performance.now(), rid: rid, spot: spot };
    _tell(to);
    if (!busy) _step();
  }
  window.addEventListener('wheel', function(e) {
    if (!e.ctrlKey || e.defaultPrevented || window.__ghk_gebied && window.__ghk_gebied()) return; // assen.js: choosing an area
    e.preventDefault();
    if (e.shiftKey) return; // Ctrl + Shift chooses an area, Ctrl + Alt takes one out of what is chosen
    if (e.altKey && window.__ghk_assen_keuze && window.__ghk_assen_keuze.get().ids.length) return;
    const rid = _rid();
    if (rid == null || !e.target || e.target.tagName !== 'CANVAS' || e.target.closest('.nitro-card')) return;
    e.stopImmediatePropagation();
    _dragged = true;
    _entryUntil = 0;
    const t = performance.now(), d = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    if (t - _wheelAt > 300 || d * _wheel < 0) _wheel = 0;
    _wheelAt = t;
    _wheel += d;
    if (Math.abs(_wheel) < 40) return; // a touchpad sends many small ones
    const E = _E(), now = E.getRoomInstanceRenderingCanvasScale(rid, CANVAS), at = _glide ? _glide.to : now;
    const to = _wheel < 0 ? STEPS.find(function(s) { return s > at * 1.01; }) : STEPS.slice().reverse().find(function(s) { return s < at * 0.99; });
    _wheel = 0;
    if (!to) return;
    if (_sign && _sign.style.opacity === '1' && Math.hypot(e.clientX - _at[0], e.clientY - _at[1]) > 150) _sign.style.opacity = 0; // the mouse is somewhere else now
    _at = [e.clientX, e.clientY];
    _glideTo(to, e.clientX, e.clientY);
  }, { capture: true, passive: false });

  window.__zp_setZoom = function(x) { _entryUntil = 0; return _setZoom(_scaleFor(Number(x))); };
})();

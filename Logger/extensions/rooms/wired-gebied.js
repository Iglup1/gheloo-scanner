// The area of a wired ("Meubi in gebied" and the like): instead of the hotel's bright white floor a
// see-through area in your theme colour with an edge, its size, and an aura around the furni that the
// wired takes. That is what the server counts: the furni whose own (first) tile is in the area.
// Build Mode > Aura om gekozen meubels; off = the hotel's way.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_wiredgebied) return;
  window.__ghk_wiredgebied = true;

  const on = function() { return !window.__ghk_build || window.__ghk_build.on('gloed'); };
  const FLOOR = 10, WALL = 20, REST = 0.25, ALPHA = 'furniture_alpha_multiplier';
  let _engine = null, _zone = null, _svg = null, _path = null, _sign = null, _key = '', _closing = false;
  const room = function() { return _engine.activeRoomId; };

  const style = document.createElement('style');
  style.textContent =
    '#__wg_vlak{position:fixed;inset:0;width:100vw;height:100vh;z-index:39;pointer-events:none}#__wg_vlak polygon{fill:#6c7cff;fill-opacity:.16;stroke:#a6b0ff;stroke-width:2;stroke-dasharray:6 4;stroke-linejoin:round}' +
    '#__wg_tel{position:fixed;z-index:40;transform:translate(-50%,8px);padding:3px 8px;border-radius:7px;background:#12131a;color:#eceefb;border:1px solid #23252f;font:600 12px/16px Ubuntu,sans-serif;white-space:nowrap;pointer-events:none}';
  (document.head || document.documentElement).appendChild(style);

  function screen(x, y, z) {
    const c = _engine.getRoomInstanceRenderingCanvas(room(), 1), any = _engine.getRoomObjects(room(), FLOOR)[0], p = Object.create(Object.getPrototypeOf(any.getLocation()));
    p.x = x; p.y = y; p.z = z;
    const s = _engine.getRoomInstanceGeometry(room(), 1).getScreenPoint(p);
    return [s.x * c.scale + c.width / 2 + c.screenOffsetX, s.y * c.scale + c.height / 2 + c.screenOffsetY];
  }
  // Which furni are in it: only for a wired that takes furni
  function taken() {
    const z = _zone, box = window.__ghk_wired && window.Room.floorItems[window.__ghk_wired.box()];
    if (!z || box && !/furni/.test(box.classname)) return null;
    return Object.values(window.Room.floorItems).filter(function(f) { return f.x >= z.x && f.y >= z.y && f.x < z.x + z.w && f.y < z.y + z.h; }).map(function(f) { return +f.id; });
  }
  function light() {
    const ids = taken(), key = ids ? ids.join() : 'geen';
    if (key === _key) {
      if (ids) ids.forEach(function(id) { const o = _engine.getRoomObject(room(), id, FLOOR); if (o && o.model && o.model.getValue(ALPHA) !== 1) o.model.setValue(ALPHA, 1); }); // the hotel fades them again now and then
      return ids;
    }
    _key = key;
    const mine = new Set(ids || []);
    if (window.__ghk_wired) window.__ghk_wired.zone(ids && ids.length ? ids : null);
    if (!_closing && _engine.areaSelectionManager().areaSelectionState) [FLOOR, WALL].forEach(function(c) {
      _engine.getRoomObjects(room(), c).forEach(function(o) { if (o.model) o.model.setValue(ALPHA, c === FLOOR && mine.has(o.id) ? 1 : REST); });
    });
    return ids;
  }
  function show(x, y, w, h) {
    const was = !!_zone;
    _zone = { x: x, y: y, w: w, h: h };
    if (!_svg) {
      _svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      _svg.id = '__wg_vlak';
      _path = document.createElementNS(_svg.namespaceURI, 'polygon');
      _svg.appendChild(_path);
      _sign = document.createElement('div');
      _sign.id = '__wg_tel';
    }
    if (!_svg.isConnected) document.body.append(_svg, _sign);
    if (!was) draw();
  }
  function hide() {
    if (!_zone) return;
    _zone = null;
    _svg.remove(); _sign.remove();
    light();
    _key = '';
  }
  function draw() {
    const z = _zone;
    if (!z) return;
    requestAnimationFrame(draw);
    try {
      const ids = light();
      let up = 0;
      try { up = _engine.getLegacyWallGeometry(room()).getHeight(z.x, z.y); } catch (_) {}
      const c = [[z.x - 0.5, z.y - 0.5], [z.x + z.w - 0.5, z.y - 0.5], [z.x + z.w - 0.5, z.y + z.h - 0.5], [z.x - 0.5, z.y + z.h - 0.5]].map(function(p) { return screen(p[0], p[1], up); });
      _path.setAttribute('points', c.join(' '));
      _sign.style.left = c[2][0] + 'px';
      _sign.style.top = c[2][1] + 'px';
      const text = z.w + ' × ' + z.h + (ids ? ' · ' + ids.length + (ids.length === 1 ? ' meubel' : ' meubels') : '');
      if (_sign.textContent !== text) _sign.textContent = text;
    } catch (_) {}
  }

  setInterval(function() {
    const e = window.RoomEngine;
    if (_zone && (!document.querySelector('.nitro-wired') || !_engine.areaSelectionManager().areaSelectionState)) hide();
    if (!e || e === _engine || typeof e.areaSelectionManager !== 'function') return;
    const m = e.areaSelectionManager();
    if (!m || typeof m.setHighlight !== 'function') return;
    _engine = e;
    const set = m.setHighlight, clear = m.clearHighlightSilent, stop = m.deactivate;
    // The hotel shows everything again and only then clears the area
    m.deactivate = function() { _closing = true; try { return stop.apply(this, arguments); } finally { _closing = false; } };
    m.setHighlight = function(x, y, w, h) {
      if (!on() || !document.querySelector('.nitro-wired') || !m.areaSelectionState) return set.apply(this, arguments);
      this._highlightRootX = x; this._highlightRootY = y; this._highlightWidth = w; this._highlightHeight = h;
      if (w > 0 && h > 0) show(x, y, w, h); else hide();
    };
    m.clearHighlightSilent = function() { hide(); return clear.apply(this, arguments); };
  }, 300);
})();

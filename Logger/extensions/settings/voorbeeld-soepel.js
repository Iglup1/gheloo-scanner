(function() {
  // The little room that shows a furni (inventory, shop) glides to the next furni.
  //
  // The hotel moves it 10 pixels per step and stops dead, and copies the picture to the window only
  // some 20 times a second. Here: a movement on the clock that starts and ends softly, and a copy for
  // every picture while it moves (1.4 ms each). Standing still nothing changes.
  if (window.__ghk_voorbeeld) return;
  window.__ghk_voorbeeld = true;
  const TIME = 0.075;      // seconds: about a third of the whole way
  const FRAME_MS = 6;      // not more often than this
  const _shown = new Set(); // { el, draw, room }: previews on the screen
  const _state = new WeakMap(); // preview room -> { x, y, vx, vy, at, sx, sy }
  let _running = false, _last = 0;

  function roomOf(el) {
    const k = Object.keys(el).find(function(k) { return k.indexOf('__reactFiber') === 0; });
    for (let f = k && el[k], i = 0; f && i < 10; i++, f = f.return) if (f.memoizedProps && f.memoizedProps.roomPreviewer) return f.memoizedProps.roomPreviewer;
    return null;
  }
  // A spring without swinging: [new place, new speed]
  function glide(at, to, speed, dt) {
    const o = 2 / TIME, x = o * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), d = at - to, t = (speed + o * d) * dt;
    return [to + (d + t) * e, (speed - o * t) * e];
  }
  function patch(room) {
    const proto = Object.getPrototypeOf(room), old = proto.getCanvasOffset;
    if (!old || old.__ghk) return;
    const mine = function(from) {
      const first = old.call(this, from);
      if (!first || first === from) { _state.delete(this); return first; }
      // Where it is going: the hotel's own steps, all at once
      let to = first;
      for (let i = 0; i < 400; i++) { const next = old.call(this, to); if (!next || next === to) break; to = next; }
      const t = performance.now();
      let s = _state.get(this);
      if (!s || Math.abs(s.sx - from.x) > 1 || Math.abs(s.sy - from.y) > 1) _state.set(this, s = { x: from.x, y: from.y, vx: 0, vy: 0, at: t - 8 });
      const dt = Math.min(0.05, (t - s.at) / 1000);
      s.at = t;
      if (dt > 0) { const a = glide(s.x, to.x, s.vx, dt), b = glide(s.y, to.y, s.vy, dt); s.x = a[0]; s.vx = a[1]; s.y = b[0]; s.vy = b[1]; }
      if (Math.abs(s.x - to.x) < 0.6 && Math.abs(s.y - to.y) < 0.6) { _state.delete(this); return to; }
      first.x = s.sx = Math.round(s.x);
      first.y = s.sy = Math.round(s.y);
      if (!_running) { _running = true; requestAnimationFrame(frame); }
      return first;
    };
    mine.__ghk = true;
    proto.getCanvasOffset = mine;
  }
  function frame() {
    let busy = false;
    const t = performance.now();
    _shown.forEach(function(p) {
      if (!p.el.isConnected) { _shown.delete(p); return; }
      if (!_state.has(p.room)) return;
      busy = true;
      if (t - _last < FRAME_MS) return;
      p.room.modifyRoomCanvas = function() {}; // drawing goes through the hotel's "size changed": the size did not
      try { p.draw([]); } catch (_) { _state.delete(p.room); } finally { delete p.room.modifyRoomCanvas; }
    });
    if (t - _last >= FRAME_MS) _last = t;
    if (busy) requestAnimationFrame(frame); else _running = false;
  }

  const Old = window.ResizeObserver;
  if (!Old) return;
  window.ResizeObserver = class ResizeObserver extends Old {
    constructor(call) { super(call); this.__ghkCall = call; }
    observe(el, how) {
      try {
        const room = el && el.classList && el.classList.contains('room-preview-image') && roomOf(el);
        if (room) { patch(room); _shown.forEach(function(p) { if (!p.el.isConnected || p.el === el) _shown.delete(p); }); _shown.add({ el: el, draw: this.__ghkCall, room: room }); }
      } catch (e) { console.warn('[Voorbeeld]', e); }
      return super.observe(el, how);
    }
  };
})();

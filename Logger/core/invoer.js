// Mac and touchpad: turns their keys, taps and scrolling into what the tools already know, before any tool sees it.
// It has to load first: listeners on the window run in the order they were added.
//  - Mac: Cmd counts as Ctrl (Ctrl + click is the right button there, so its menu stays away in the room)
//  - a tap with two fingers in the room, or on a furni in the inventory, counts as the middle button while the
//    building option "Touchpad" is on
//  - scrolling with two fingers sends dozens of small events: over the room and over our own number boxes it becomes
//    steps like those of a mouse wheel, without the part that rolls on after you let go
//  - pinching in the room zooms (zoom-plus.js), and swiping sideways there does not leave the page any more
(function() {
  if (window.__ghk_invoer) return;
  const mac = /Mac/.test(navigator.platform || '');
  const SEEN = '__ghk_touchpad'; // a touchpad was used on this computer
  let _seen = false;
  try { _seen = localStorage.getItem(SEEN) === '1'; } catch (_) {}
  const build = function(k) { return !!window.__ghk_build && window.__ghk_build.on(k); };
  const set = function(e, values) { for (const k in values) Object.defineProperty(e, k, { value: values[k], configurable: true }); };
  const room = function(t) { return !!t && t.tagName === 'CANVAS' && !t.closest('.nitro-card,.draggable-window,[id^="__"]'); };
  const item = function(t) { return !!t && !!t.closest && !!t.closest('.nitro-inventory .layout-grid-item'); };
  const taps = function(t) { return (mac || _seen) && build('touchpad') && (room(t) && build('assen') || item(t) && build('snelbalk')); };

  window.__ghk_invoer = {
    mac: mac,
    touch: function() { return mac || _seen; },
    // The names of keys and buttons as they are on this computer
    tekst: function(s) {
      if (mac) s = s.replace(/Ctrl ?\+ ?Y/g, 'Cmd+Shift+Z').replace(/\bCtrl\b/g, 'Cmd').replace(/\bAlt\b/g, 'Option');
      if (mac || _seen) s = s.replace(/klik met de middelste muisknop/g, 'tik met twee vingers').replace(/Middelste (of rechter)?muisknop/g, 'Tik met twee vingers')
        .replace(/middelste muisknop/g, 'tik met twee vingers').replace(/Muiswiel:/g, 'Scrollen:');
      return s;
    }
  };

  // ── Keys and buttons ──
  let _ctrl = false; // the real Ctrl key: a pinch says ctrlKey without it
  const key = function(e) { if (e.key === 'Control') _ctrl = e.type === 'keydown'; if (mac && e.metaKey && !e.ctrlKey) set(e, { ctrlKey: true }); };
  ['keydown', 'keyup'].forEach(function(t) { window.addEventListener(t, key, true); });
  window.addEventListener('blur', function() { _ctrl = false; });
  ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'auxclick'].forEach(function(t) {
    window.addEventListener(t, function(e) {
      if (mac && e.metaKey) set(e, { ctrlKey: true, metaKey: false });
      if ((e.button === 2 || e.buttons & 2) && taps(e.target)) set(e, { button: e.button === 2 ? 1 : e.button, buttons: e.buttons & ~2 | (e.buttons & 2 ? 4 : 0) });
    }, true);
  });
  window.addEventListener('contextmenu', function(e) { if (taps(e.target) || mac && e.ctrlKey && room(e.target)) e.preventDefault(); }, true);

  // ── Scrolling ──
  const STEP = 50, QUIET = 160, FASTEST = 70; // pixels for a step, ms without events = a new gesture, ms between two steps
  let _g = { at: -1e9, fine: false, sum: 0, peak: 0, step: -1e9 };
  window.addEventListener('wheel', function(e) {
    const t = performance.now(), d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX, size = Math.abs(d), wd = Math.abs(e.wheelDeltaY || e.wheelDeltaX || 0);
    const pinch = e.ctrlKey && !_ctrl && !e.metaKey, held = e.ctrlKey || e.metaKey;
    if (mac && e.metaKey) set(e, { ctrlKey: true, metaKey: false });
    if (t - _g.at > QUIET) _g = { at: t, fine: e.deltaMode === 0 && !(wd >= 120 && wd % 120 === 0), sum: 0, peak: 0, step: -1e9 }; // a wheel turns in whole clicks of 120
    _g.at = t;
    const inRoom = room(e.target), box = !inRoom && !!e.target.closest && !!e.target.closest('.__bs,#__as label');
    if (!inRoom && !box) return;
    if (_g.fine && !_seen && e.deltaX && e.deltaY) { _seen = true; try { localStorage.setItem(SEEN, '1'); } catch (_) {} }
    if (inRoom && held) { // zooming adds the small ones up by itself
      if (pinch) set(e, { deltaY: e.deltaY * 4 });
      else if (!_g.fine && e.deltaMode === 0 && size && size < 40) set(e, { deltaY: Math.sign(d) * 100 });
      if (!_g.fine || !e.shiftKey && !e.altKey) return;
    }
    if (!_g.fine) { // a mouse on a Mac: one click of the wheel is only 4 pixels
      if (e.deltaMode === 0 && size && size < 40) set(e, { deltaY: Math.sign(d) * 100, deltaX: 0 });
      return;
    }
    e.preventDefault(); // also no "back" by swiping sideways
    if (d * _g.sum < 0) { _g.sum = 0; _g.peak = 0; }
    _g.peak = Math.max(_g.peak, size);
    const rolling = _g.peak > 30 && size < _g.peak * 0.5; // you let go, it only runs out
    if (!rolling && !(pinch && box)) _g.sum += d;
    if (Math.abs(_g.sum) < STEP || t - _g.step < FASTEST) { e.stopImmediatePropagation(); if (Math.abs(_g.sum) > STEP) _g.sum = Math.sign(_g.sum) * STEP; return; }
    _g.sum = 0;
    _g.step = t;
    set(e, { deltaY: Math.sign(d) * 100, deltaX: 0 });
  }, { capture: true, passive: false });
})();

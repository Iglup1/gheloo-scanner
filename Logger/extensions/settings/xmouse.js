// X-Mouse: every click in the room counts twice, and already when the button goes down (Interaction > Mouse).
// The same as "Left Button = Double Click" of the program X-Mouse Button Control:
//  - pressing sends down, up, click, down, up, click at once, so you walk or use a furni without waiting for
//    the button to come up. The hotel makes a double click of the second one itself (within 300 ms)
//  - the real "up" and click that come after it are left out
//  - only in the room: in windows and in Gheloo a double click would buy twice or switch on and off again
//  - an ordinary click stays with a furni on the mouse or with Ctrl, Alt or Shift: placing, turning and
//    picking up must not happen twice
//  - with Shift down you never walk, also when X-Mouse is off (owner, 2026-12-26): a click beside a one-way door
//    does nothing. On a door
//    or lever, and on every furni where you have no rights, it is the same double click as without Shift
//  - the room cannot be dragged while it is on (owner, 2026-12-26): it would move during fast clicking
// The button in the left column (rooms/ongedaan.js) shows if it is on. Scroll Lock (Arrêt défil) switches it, also while you are typing in the chat. Another key: Sneltoetsen.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('xmouse')) return; // hidden in the menu = off
  if (window.__ghk_xmouse) return;
  const KEY = '__ghk_xmouse';
  let _on = localStorage.getItem(KEY) === '1';
  let _press = null; // { el, x, y } while the button is down
  let _skip = 0;     // the real click after a press is left out until then
  const now = function() { return performance.now(); };

  function send(type, e, el) {
    const ev = new MouseEvent(type, { bubbles: true, cancelable: true, view: window, detail: 1, button: 0, buttons: type === 'mousedown' ? 1 : 0,
      clientX: e.x, clientY: e.y, screenX: e.sx, screenY: e.sy });
    ev.__ghk_xmouse = true;
    el.dispatchEvent(ev);
  }
  function holding() { // a furni on the mouse
    const e = window.RoomEngine;
    try { return !!e.getSelectedRoomObjectData(e.activeRoomId); } catch (_) { return false; }
  }
  const stop = function(e) { e.stopImmediatePropagation(); e.preventDefault(); };

  let _still = false; // this click does not walk
  const quiet = function(e) { return e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey; };
  setInterval(function() {
    const h = window.RoomEngine && window.RoomEngine._roomObjectEventHandler;
    if (!h || h.__ghk_still || typeof h.sendWalkUpdate !== 'function') return;
    h.__ghk_still = true;
    const walk = h.sendWalkUpdate;
    h.sendWalkUpdate = function() { if (!_still) return walk.apply(this, arguments); };
  }, 1000);
  function rights() { const e = window.RoomEngine; try { return e._roomSessionManager.getSession(e.activeRoomId).controllerLevel >= 1; } catch (_) { return false; } }

  window.addEventListener('mousedown', function(e) {
    if (!e.isTrusted || e.button !== 0) return;
    _press = null;
    _still = quiet(e);
    _skip = 0;
    const el = e.target;
    if (!_on || e.ctrlKey || e.altKey || e.metaKey || !el || el.tagName !== 'CANVAS' || !el.onmousedown || !(window.RoomEngine && window.RoomEngine.activeRoomId > 0) || holding()) return;
    if (e.shiftKey && rights()) return; // turning furni
    const p = _press = { el: el, x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY };
    // First the hotel gets the real "down"
    const c = new MessageChannel();
    c.port1.onmessage = function() {
      c.port1.close();
      ['mouseup', 'click', 'mousedown', 'mouseup', 'click'].forEach(function(t) { send(t, p, p.el); });
    };
    c.port2.postMessage(0);
  }, true);
  window.addEventListener('mouseup', function(e) {
    const p = _press;
    if (!p || !e.isTrusted || e.button !== 0) return;
    _press = null;
    _skip = now() + 50;
    if (e.target === p.el) stop(e);
  }, true);
  window.addEventListener('click', function(e) {
    if (e.isTrusted && quiet(e)) _still = true; // Shift went down after the button
    if (!e.isTrusted || now() > _skip) return;
    _skip = 0;
    if (e.target && e.target.tagName === 'CANVAS') stop(e);
  }, true);

  // ── On and off ──
  function set(is) {
    _on = !!is;
    try { localStorage.setItem(KEY, _on ? '1' : '0'); } catch (_) {}
    if (window.Gheloo) window.Gheloo.setActive('xmouse', _on);
  }
  // On window and before the hotel, so the chat line does not matter
  window.addEventListener('keydown', function(e) {
    if (e.key !== 'ScrollLock' && e.code !== 'ScrollLock') return;
    stop(e);
    if (!e.repeat) set(!_on);
  }, true);
  window.__ghk_xmouse = { on: function() { return _on; }, set: set };
})();

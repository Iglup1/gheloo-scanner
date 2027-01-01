(function() {
  window.__ghk_ok = true;
  // Runs cb now if the page has a body, else once the DOM is there.
  window.__ghk_ready = function(cb) {
    if (document.body) cb();
    else document.addEventListener('DOMContentLoaded', function() { cb(); }, { once: true });
  };

  // Work that can wait: runs once you are in a room (or on the hotel view) for a few seconds, one
  // job after the other. At page start everything else competes with the hotel's own loading.
  const _later = [];
  let _laterState = 0; // 0 waiting for the hotel, 1 almost, 2 running
  function _laterNext() {
    const job = _later.shift();
    if (!job) return;
    try { job(); } catch (e) { console.error('[Gheloo later]', e); }
    setTimeout(_laterNext, 700);
  }
  function _laterCheck() {
    if (_laterState || !document.querySelector('.nitro-toolbar')) return;
    const room = window.Room && window.Room.id;
    if (!room && performance.now() < 12000) return;
    _laterState = 1;
    setTimeout(function() { _laterState = 2; _laterNext(); }, 3000);
  }
  window.__ghk_later = function(cb) {
    _later.push(cb);
    if (_laterState === 2) { if (_later.length === 1) setTimeout(_laterNext, 700); } else if (_later.length === 1) window.__ghk_onDom(_laterCheck);
  };
  // Data only one window needs: fetched the first time that window opens
  window.__ghk_firstOpen = function(panel, cb) {
    if (getComputedStyle(panel).display !== 'none') { cb(); return; }
    const seen = new MutationObserver(function() {
      if (getComputedStyle(panel).display === 'none') return;
      seen.disconnect();
      cb();
    });
    seen.observe(panel, { attributes: true, attributeFilter: ['style', 'class'] });
  };

  // One shared "something on the page changed" watcher. Every feature used to have its own
  // MutationObserver on the whole body and searched the page on every single change, which
  // adds up in a busy room. Here a change runs all callbacks at once: immediately if the last
  // run was over ON_DOM_MS ago, otherwise one catch-up run at the end of that window.
  const ON_DOM_MS = 150;
  const _domCbs = [];
  let _domLast = 0, _domTimer = 0, _domOn = false;
  function _domRun() {
    _domTimer = 0;
    _domLast = performance.now();
    for (let i = 0; i < _domCbs.length; i++) {
      try { _domCbs[i](); } catch (e) { console.error('[Gheloo onDom]', e); }
    }
  }
  // A window that opens or gets another page: at once, before the browser draws it. Otherwise you see
  // the hotel's own version for a moment before our changes come in.
  let _windowFrom = 0, _windowRuns = 0; // at most 5 times per 50 ms: our own changes in a window end up here too
  function _isWindow(changes) {
    for (let i = 0; i < changes.length; i++) {
      const added = changes[i].addedNodes;
      if (!added.length) continue;
      if (changes[i].target.closest && changes[i].target.closest('.nitro-card')) return true;
      for (let k = 0; k < added.length; k++) if (added[k].nodeType === 1 && (added[k].classList.contains('nitro-card') || added[k].querySelector('.nitro-card'))) return true;
    }
    return false;
  }
  function _domChanged(changes) {
    const now = performance.now();
    if (now - _windowFrom > 50) { _windowFrom = now; _windowRuns = 0; }
    if (_windowRuns < 5 && _isWindow(changes)) {
      _windowRuns++;
      clearTimeout(_domTimer);
      _domRun();
      return;
    }
    // The hotel swaps the browser's timers while it loads (HackTimer): a timer set just before can
    // get lost. Waiting for that one forever would stop every feature that listens here.
    if (_domTimer && performance.now() - _domLast < 1000) return;
    const wait = _domLast + ON_DOM_MS - performance.now();
    if (wait <= 0) _domRun(); else _domTimer = setTimeout(_domRun, wait);
  }
  window.__ghk_onDom = function(cb) {
    _domCbs.push(cb);
    if (_domOn) return;
    _domOn = true;
    window.__ghk_ready(function() {
      new MutationObserver(_domChanged).observe(document.body, { childList: true, subtree: true });
    });
  };
})();

// Shared draggable-panel helper — every extension/tool panel wires its own header-drag
// logic; this centralizes it AND persists the dragged position per panel (keyed by
// storageKey) so closing and reopening a panel (or reloading the page) puts it back
// where it was left, instead of resetting to its default corner every time. Defined
// here (the very first file loaded) rather than content.js because content.js loads
// AFTER several ui-*.js files that call window.__ghk_ready(init) synchronously at their
// own load time — content.js wouldn't exist yet when they'd need this.
window.__ghk_makeDraggable = function(panel, handleEl, storageKey, shouldSkip) {
  panel.classList.add('__ghk_venster'); // opens smoothly, see soepel.js
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch (_) {}
  if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
    panel.style.right = 'auto';
    panel.style.left = saved.left + 'px';
    panel.style.top = saved.top + 'px';
  }
  // Moved with `transform` while dragging (smooth, nothing is laid out again), left/top on release
  let dragging = false, sx = 0, sy = 0, dx = 0, dy = 0;
  handleEl.addEventListener('mousedown', function(e) {
    if (shouldSkip && shouldSkip(e)) return;
    dragging = true; sx = e.clientX; sy = e.clientY; dx = dy = 0;
  });
  document.addEventListener('mousemove', function(e) {
    if (!dragging) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    panel.style.willChange = 'transform';
    panel.style.transition = 'transform 60ms linear';
    panel.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  });
  document.addEventListener('mouseup', function() {
    if (!dragging) return;
    dragging = false;
    if (!dx && !dy) return;
    const left = panel.offsetLeft + dx, top = panel.offsetTop + dy;
    panel.style.transition = panel.style.transform = panel.style.willChange = '';
    panel.style.right = panel.style.bottom = 'auto';
    panel.style.left = left + 'px'; panel.style.top = top + 'px';
    try { localStorage.setItem(storageKey, JSON.stringify({ left: panel.offsetLeft, top: panel.offsetTop })); } catch (_) {}
  });
};

// Force preserveDrawingBuffer on the game's own WebGL canvas so Room Clone's screenshot
// thumbnails aren't just solid black. By default the browser clears a WebGL canvas's
// buffer right after each frame is presented, so toDataURL() from outside the renderer
// reads nothing — there's no fixing that after the context already exists, so this has
// to patch getContext BEFORE the game creates it, which only works because this content
// script runs at document_start, ahead of the page's own scripts.
(function() {
  const _getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, options) {
    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
      options = Object.assign({}, options, { preserveDrawingBuffer: true });
    }
    return _getContext.call(this, type, options);
  };
})();

// Shared coordination between the Gheloo top-left overlay row (FPS + Ping chips, Shadow
// DOM) and the #__nitro_pills_wrap stack (Color Party / Friend Adder / Mimic pills, light
// DOM) so the pill stack sits in the top corner by default, and moves below the overlay
// row only while at least one chip in it is actually visible. Both chips share the same
// row/height, so which one (or both) is on doesn't change the offset needed — only
// whether the row has anything visible at all.
(function() {
  window.__ghk_fpsOverlayOn = false;
  window.__ghk_pingOverlayOn = false;
  window.__ghk_updatePillsWrapPos = function() {
    const wrap = document.getElementById('__nitro_pills_wrap');
    // The undo/redo buttons (ongedaan.js) come in between
    if (wrap) wrap.style.top = ((window.__ghk_fpsOverlayOn || window.__ghk_pingOverlayOn ? 48 : 12) + (window.__ghk_undoOn ? 34 : 0)) + 'px';
  };
})();

// FPS cap: throttle requestAnimationFrame at the source so it caps whatever
// render loop the page uses, regardless of the renderer.
(function() {
  const _rAF = window.requestAnimationFrame.bind(window);
  const _cAF = window.cancelAnimationFrame.bind(window);
  let _capInterval = 0; // ms between frames; 0 = unlimited
  let _lastFrameTime = 0;

  window.requestAnimationFrame = function(cb) {
    if (!_capInterval) return _rAF(cb);
    const now = performance.now();
    const delay = Math.max(0, _capInterval - (now - _lastFrameTime));
    return setTimeout(function() {
      _lastFrameTime = performance.now();
      cb(_lastFrameTime);
      if (window.__ghk_kost) window.__ghk_kost('tekenen', _lastFrameTime); // for settings/haperingen.js: here it runs on a timer
    }, delay);
  };

  window.cancelAnimationFrame = function(id) {
    clearTimeout(id);
    _cAF(id);
  };

  window.__ghk_setFpsCap = function(fps) {
    _capInterval = fps ? 1000 / fps : 0;
    window.__ghk_fpsCap = fps || 0;
  };
})();

(function() {
  const _RealWS = window.WebSocket;
  const _spy = new Proxy(_RealWS, {
    construct(target, args) {
      const ws = Reflect.construct(target, args);
      window.__wsUrl = args[0];
      setTimeout(() => window.dispatchEvent(new CustomEvent('__ws_connect', { detail: { url: args[0] } })), 0);
      return ws;
    }
  });
  try {
    Object.defineProperty(window, 'WebSocket', { value: _spy, writable: true, configurable: true });
  } catch(e) {
    window.WebSocket = _spy;
  }

  const _RealWorker = window.Worker;
  const _workerSpy = new Proxy(_RealWorker, {
    construct(target, args) {
      const worker = Reflect.construct(target, args);
      worker.addEventListener('message', function(ev) {
        if (ev.data && ev.data.__n === 'url') {
          window.__wsUrl = ev.data.url;
          setTimeout(() => window.dispatchEvent(new CustomEvent('__ws_connect', { detail: { url: ev.data.url } })), 0);
        }
      });
      return worker;
    }
  });
  try {
    Object.defineProperty(window, 'Worker', { value: _workerSpy, writable: true, configurable: true });
  } catch(e) {
    window.Worker = _workerSpy;
  }
})();

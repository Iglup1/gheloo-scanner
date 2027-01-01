// The hotel swaps the timers of the browser while it loads (HackTimer), and that one counts from 0 again.
// A timer that was started before the swap could then no longer be stopped: clearInterval went to the new clock,
// the old one kept running, and the new timer that happened to have the same number was thrown away instead.
// Something in the page then waited forever (the copy tool stuck after one piece, for example).
// So: timers from before the swap get a number of their own, and stopping one goes to the clock it came from.
// It has to load before everything else.
(function() {
  if (window.__ghk_klokken) return;
  window.__ghk_klokken = true;
  const FIRST = 1e9; // the hotel never counts this far
  ['Timeout', 'Interval'].forEach(function(kind) {
    const start = window['set' + kind], stop = window['clear' + kind];
    // Each new one keeps the one it was given: something that wraps the old one must not end up at itself
    const make = function(hotel) { return function(id) { if (id >= FIRST) stop.call(window, id - FIRST); else hotel.call(window, id); }; };
    let clear = make(stop);
    window['set' + kind] = function() { return FIRST + start.apply(window, arguments); };
    Object.defineProperty(window, 'clear' + kind, {
      configurable: true, enumerable: true,
      get: function() { return clear; },
      set: function(f) { if (f !== clear) clear = make(f); }
    });
  });
})();

(function() {
  // Dragging hotel windows (shop, inventory, navigator...) smoothly.
  //
  // The hotel moves a window with a new `transform` for every mouse event, and redraws the whole
  // window with its shadow filter each time. Two things fix that:
  //  - will-change makes the window one picture on the video card while you hold its title bar, so moving
  //    it costs nothing. Not all the time: the hotel puts windows on half pixels, and such a picture
  //    is then drawn blurry.
  //    The shadow becomes a box-shadow of the wrapper, because a filter would be redrawn.
  //  - a very short transition lets the video card fill in the steps between two mouse events,
  //    also while the game itself is busy.
  //
  // Opening: every window (the hotel's and Gheloo's own, see __ghk_makeDraggable) grows out a little.
  // `scale` and `opacity` run on the video card, also while the window is still filling itself. The
  // hotel positions a window with `transform` on its wrapper, so that one only fades its shadow in.
  if (window.__ghk_soepel) return;
  window.__ghk_soepel = true;
  const style = document.createElement('style');
  style.textContent =
    '.draggable-window{transition:transform 60ms linear}.draggable-window:has(.drag-handler:active){will-change:transform}' +
    '.draggable-window>.nitro-card{filter:none!important}' +
    '.draggable-window:has(>.nitro-card){border-radius:8px;box-shadow:3px 4px 8px rgba(0,0,0,.4)}' +
    '@keyframes __ghk_open{from{opacity:0;scale:.93}}@keyframes __ghk_schaduw{from{box-shadow:3px 4px 8px transparent}}@keyframes __ghk_schuif{from{opacity:0;translate:-14px}}' +
    '.draggable-window>.nitro-card,.__ghk_venster{animation:__ghk_open .18s cubic-bezier(.2,.8,.3,1)}.draggable-window:has(>.nitro-card){animation:__ghk_schaduw .18s}#__fn{animation:__ghk_schuif .16s cubic-bezier(.2,.8,.3,1)}' +
    '@media (prefers-reduced-motion:reduce){.draggable-window,.draggable-window>.nitro-card,.__ghk_venster,#__fn{animation:none!important}}';
  (document.head || document.documentElement).appendChild(style);
})();

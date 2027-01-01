// A furni whose picture failed to load once stays a grey box with dashed lines: the hotel never asks for
// it again until you reload the page. Here it is asked again, after 4, 8, 16 and 32 seconds.
(function() {
  if (window.__ghk_herladen) return;
  window.__ghk_herladen = true;

  const FIRST_MS = 4000, TRIES = 4;
  const _missing = new Map(); // type -> { at: when to ask again, n: how often it was asked }

  setInterval(function() {
    const e = window.RoomEngine, loader = e && e._roomContentLoader;
    if (!loader || !(e.activeRoomId > 0) || !Array.isArray(loader._pendingContentTypes)) return;
    const types = new Set(), t = performance.now();
    [10, 20].forEach(function(category) { e.getRoomObjects(e.activeRoomId, category).forEach(function(o) { types.add(o.type); }); });
    _missing.forEach(function(m, type) { if (!types.has(type)) _missing.delete(type); });
    types.forEach(function(type) {
      if (!type || loader.getCollection(type)) { _missing.delete(type); return; }
      const m = _missing.get(type);
      if (!m) { _missing.set(type, { at: t + FIRST_MS, n: 0 }); return; }
      if (t < m.at || m.n >= TRIES) return;
      m.n++;
      m.at = t + FIRST_MS * Math.pow(2, m.n);
      const i = loader._pendingContentTypes.indexOf(type); // in this list = "asked already"
      if (i !== -1) loader._pendingContentTypes.splice(i, 1);
      try { loader.downloadAsset(type); } catch (_) {}
    });
  }, 1000);
})();

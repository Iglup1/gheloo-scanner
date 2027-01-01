// Which furni does the shop sell right now? Used by the bars that offer to buy something (Net op,
// Snelbalk, the counter while placing), so they only offer what you can really buy.
// The list is in the catalog index (178 KB, once per login, about 0.1 s): every page names its offers.
// An offer number is not the number of the furni: only for newer furni they happen to be the same.
// It is asked for the first time somebody wants to know; that answer does not go to the client.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_koopbaar) return;
  const ASK = 1195, INDEX = 1032, CHANGED = 1866;
  let _sold = null, _asked = -1e9, _mine = false;
  window._incomingManipulators.push(function(raw, id) {
    if (id === CHANGED) { _sold = null; _asked = -1e9; return; }
    if (id !== INDEX) return;
    try {
      const r = window.makeReader(raw), sold = new Map();
      const page = function(shown) {
        const here = r.bool() && shown;
        r.int(); const id = r.int(); r.str(); r.str();
        for (let n = r.int(); n > 0; n--) { const offer = r.int(); if (here && !sold.has(offer)) sold.set(offer, id); }
        for (let n = r.int(); n > 0; n--) page(here);
      };
      page(true);
      _sold = sold;
    } catch (_) {}
    if (_mine) { _mine = false; return { block: true }; }
  });
  function offerOf(f) {
    const s = window.RoomEngine && window.RoomEngine._sessionDataManager, id = +f.k.slice(1);
    let d = null;
    try { d = f.k[0] === 'I' ? s.getWallItemData(id) : s.getFloorItemData(id); } catch (_) {}
    return d ? d._purchaseOfferId : id;
  }
  // The shop page that sells it, or null
  window.__ghk_koopPagina = function(f) { return _sold && _sold.get(offerOf(f)) || null; };
  // f: { k: 'S123' } -> true, false, or null while that is not known yet
  window.__ghk_koopbaar = function(f) {
    if (_sold) return _sold.has(offerOf(f));
    const t = performance.now();
    if (t - _asked > 20000) {
      _asked = t;
      _mine = true;
      setTimeout(function() { _mine = false; }, 5000);
      window.sendPacket('OUT', ASK, '{s:"NORMAL"}');
    }
    return null;
  };
})();

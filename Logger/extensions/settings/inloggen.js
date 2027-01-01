// Logging in (Settings > Vensters en kamer):
//  - "Welkomstbericht verbergen" (default on): the window "Welkom op Leet Hotel!" of every login stays away.
//    IN 1992 with that text; other alerts of the hotel still come
//  - "Starten in hotel-overzicht" (default off): the server sends you to your home room or the Welkomstlounge
//    with the second number of IN 2875 {i:home room}{i:go to}. Made 0, you stay in the hotel view.
//    Our own Claude accounts switch this on with #ghk-overzicht behind the address (open1.ps1)
(function() {
  if (window.__ghk_uit && window.__ghk_uit('inlog_welkom', 'inlog_overzicht')) return; // hidden in the menu = off
  if (window.__ghk_inloggen) return;
  const START = 2875, ALERT = 1992, KEYS = { welkom: '__ghk_welkom_weg', overzicht: '__ghk_start_overzicht' }, _on = { welkom: true, overzicht: false };
  try {
    for (const k in KEYS) { const v = localStorage.getItem(KEYS[k]); if (v !== null) _on[k] = v === '1'; }
    if (location.hash === '#ghk-overzicht') { _on.overzicht = true; localStorage.setItem(KEYS.overzicht, '1'); }
  } catch (_) {}
  for (const k in _on) if (window.__ghk_uit && window.__ghk_uit('inlog_' + k)) _on[k] = false;
  let _first = true; // only at the login itself, not when the home room changes later
  window._incomingManipulators.push(function(raw, id) {
    if (id === ALERT && _on.welkom && /<b>Welkom op Leet Hotel/.test(new TextDecoder().decode(new Uint8Array(raw, 6)))) return { block: true };
    if (id !== START || !_first || raw.byteLength < 14) return;
    _first = false;
    if (!_on.overzicht) return;
    const out = raw.slice(0);
    new DataView(out).setInt32(10, 0);
    return { buffer: out };
  });
  window.__ghk_inloggen = {
    on: function(k) { return _on[k]; },
    set: function(k, is) {
      _on[k] = !!is;
      try { localStorage.setItem(KEYS[k], is ? '1' : '0'); } catch (_) {}
      if (window.Gheloo) window.Gheloo.setActive('inlog_' + k, _on[k]);
    }
  };
})();

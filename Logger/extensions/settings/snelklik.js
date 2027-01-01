(function() {
  // Shop and navigator: ask again when the server ignored a request.
  //
  // Measured 2026-12-26: the server silently drops requests that follow each other too fast (12 shop
  // categories clicked 120 ms apart: 7 answers, 50 ms apart: 5), and the hotel never asks again. The
  // list then shows the new category and the page still shows the old one, or nothing at all.
  // Only the last request counts: whoever clicks on does not need the earlier pages any more.
  if (window.__ghk_snelklik) return;
  window.__ghk_snelklik = true;
  const FIRST = 350, QUIET = 230, NEXT = 500, TRIES = 5; // answers normally take 30-60 ms

  function resend(raw) {
    const buf = raw.slice(0), ws = window._ws, worker = window._ws_worker || window._worker;
    if (ws && ws.readyState === 1) ws.send(buf);
    else if (worker) worker.postMessage({ __n: 'send', buf: buf }, [buf]);
  }
  // `id`: the answer starts with the same number as the request
  function watch(out, inn, where, id) {
    let last = null, timer = 0, own = false, before = 0;
    const number = function(p) { return id && p.raw && p.raw.byteLength >= 10 ? new DataView(p.raw).getInt32(6) : 0; };
    function again() {
      if (!last || !document.querySelector(where)) { last = null; return; }
      if (last.tries++ >= TRIES) { last = null; return; }
      own = true;
      try { resend(last.raw); } finally { own = false; }
      timer = setTimeout(again, NEXT);
    }
    window.onPacket(out, function(p) {
      if (own || !p.raw) return;
      if (last && last.tries && last.id === number(p)) return; // our own request, seen later
      clearTimeout(timer);
      last = { raw: p.raw, id: number(p), tries: 0 };
      // Right after another one it is probably dropped: no need to wait long for an answer
      const now = performance.now();
      timer = setTimeout(again, now - before < QUIET ? QUIET : FIRST);
      before = now;
    });
    window.onPacket(inn, function(p) {
      if (!last || last.id !== number(p)) return;
      clearTimeout(timer);
      last = null;
    });
  }
  watch('GetCatalogPage', 'CatalogPage', '.nitro-catalog', true);
  watch('GetProductOffer', 'ProductOffer', '.nitro-catalog', true);
  watch('GetMarketplaceOffers', 'MarketPlaceOffers', '.nitro-catalog-layout-marketplace-grid', false);
  watch('NewNavigatorSearch', 'NavigatorSearchResultBlocks', '.nitro-navigator', false);
})();

(function() {
  // Runs on furnis.databin.uk (isolated world). Lets the Kleding tab's outfit builder talk to
  // the Gheloo extension: page → postMessage → here → background.js (looklink_site) → the
  // chosen leet hotel tab (core/bridge.js → extensions/fun/look-link.js) → back.
  // Only these ops pass: tabs, info, render, apply, local.
  var OPS = { tabs: 1, info: 1, render: 1, apply: 1, local: 1, effect: 1, carry: 1, buy: 1, buylist: 1, buystop: 1, buystatus: 1 };

  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghsite_q') return;
    var d = e.data;
    if (!OPS[d.op]) return;
    try {
      chrome.runtime.sendMessage({ type: 'looklink_site', op: d.op, tabId: d.tabId | 0, data: d.data || {} }, function(res) {
        var err = chrome.runtime.lastError;
        window.postMessage({ type: '__ghsite_r', id: d.id, res: res || { error: err ? err.message : 'geen antwoord' } }, '*');
      });
    } catch (_) {
      window.postMessage({ type: '__ghsite_r', id: d.id, res: { error: 'extensie herladen nodig' } }, '*');
    }
  });

  function hello() { window.postMessage({ type: '__ghsite_ready', version: chrome.runtime.getManifest().version }, '*'); }
  hello();
  window.addEventListener('message', function(e) {
    if (e.source === window && e.data && e.data.type === '__ghsite_ping') hello();
  });
})();

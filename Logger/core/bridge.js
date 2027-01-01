(function() {
  // Look Link (extensions/fun/look-link.js): background.js → MAIN world → back. Every frame
  // of the hotel tab gets the message; only the game frame answers with data, the others
  // answer null after msg.wait ms so the real answer always wins the race.
  var _llSeq = 0, _llWait = {};
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_looklink_r') return;
    var cb = _llWait[e.data.id];
    if (cb) { delete _llWait[e.data.id]; cb(e.data.res); }
  });
  chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse) {
    if (!msg || msg.type !== 'looklink') return;
    var rid = 'll' + (++_llSeq) + '_' + Date.now();
    var done = false;
    function reply(res) { if (done) return; done = true; try { sendResponse(res); } catch (_) {} }
    _llWait[rid] = function(res) { if (res) reply(res); else setTimeout(function() { reply(null); }, msg.wait || 2500); };
    window.postMessage({ type: '__ghk_looklink_q', id: rid, op: msg.op, data: msg.data }, '*');
    setTimeout(function() { delete _llWait[rid]; reply(null); }, (msg.wait || 2500) + 500);
    return true;
  });

  chrome.runtime.onMessage.addListener(function(msg) {
    if (msg && msg.type === 'apply_figure') {
      window.postMessage({ type: '__ghk_apply_figure', figure: msg.figure, gender: msg.gender }, '*');
    }
    // Jason radar from another hotel tab (also an incognito one — own localStorage)
    if (msg && msg.type === 'jason_radar') {
      window.postMessage({ type: '__ghk_jason_radar_in', data: msg.data }, '*');
      if (msg.hello) window.postMessage({ type: '__ghk_jason_radar_hello' }, '*');
    }
  });

  // Meteoriet-bot recorder: MAIN world -> background.js -> file in Downloads/gheloo-meteoriet
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_met_save') return;
    try { chrome.runtime.sendMessage({ type: 'met_save', name: e.data.name, text: e.data.text }, function(resp) { void chrome.runtime.lastError; window.postMessage({ type: '__ghk_met_save_resp', id: e.data.id, ok: !!(resp && resp.ok), error: resp && resp.error }, '*'); }); } catch(_) {}
  });

  // Live Log (extensions/games/live-log.js): MAIN world -> background.js -> localhost file
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_livelog') return;
    try {
      chrome.runtime.sendMessage({ type: 'live_log', data: e.data.data }, function(resp) {
        if (chrome.runtime.lastError || !resp) return;
        window.postMessage(Object.assign({}, resp, { type: '__ghk_livelog_resp' }), '*');
      });
    } catch(_) {}
  });

  // Spotify box (extensions/settings/spotify.js): MAIN world <-> background <-> tools/spotify-host
  let _spPort = null;
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_spotify_q') return;
    if (e.data.op === 'stop') { if (_spPort) _spPort.disconnect(); _spPort = null; return; }
    if (e.data.op === 'cmd') { if (_spPort) _spPort.postMessage({ cmd: e.data.cmd, vol: e.data.vol }); return; }
    if (e.data.op !== 'start') return;
    const open = function() {
      try {
        const port = _spPort = chrome.runtime.connect({ name: 'spotify' });
        port.onMessage.addListener(function(m) { window.postMessage({ type: '__ghk_spotify_r', data: m }, '*'); });
        port.onDisconnect.addListener(function() { // the background stopped, or Gheloo was reloaded (then connect throws)
          void chrome.runtime.lastError;
          if (_spPort !== port) return;
          window.postMessage({ type: '__ghk_spotify_r', data: { type: 'leeg' } }, '*');
          setTimeout(function() { if (_spPort === port) open(); }, 5000);
        });
      } catch (_) { _spPort = null; }
    };
    if (_spPort) _spPort.disconnect(); // host installed meanwhile: a new port asks again
    open();
  });

  // Lists on the site (core/data.js): MAIN world -> background.js fetches and checks them
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_data_q') return;
    const id = e.data.id;
    const answer = function(r) { window.postMessage({ type: '__ghk_data_r', id: id, ok: !!(r && r.ok), text: r && r.text, error: r && r.error }, '*'); };
    try {
      chrome.runtime.sendMessage({ type: 'site_data', name: e.data.name, sum: e.data.sum }, function(r) {
        void chrome.runtime.lastError; // no answer: the browser still runs the background of an older Gheloo
        answer(r || { error: 'herlaad Gheloo bij de extensies van je browser' });
      });
    } catch (_) { answer({ error: 'herlaad het hotel' }); }
  });

  // Games load on request only (content.js openGame): MAIN world -> background.js injects the file
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_load_game') return;
    const id = e.data.id;
    // Gheloo was reloaded or updated while this page stayed open: this old half can not reach it any more, only a refresh helps
    const stale = function() { try { return !chrome.runtime.id; } catch (_) { return true; } };
    const answer = function(r) { window.postMessage({ type: '__ghk_game_loaded', id: id, ok: !!(r && r.ok), error: r && r.error, stale: stale() }, '*'); };
    try {
      chrome.runtime.sendMessage({ type: 'load_game', id: id }, function(r) {
        const err = chrome.runtime.lastError;
        answer(r || { error: err && err.message });
      });
    } catch (err) { answer({ error: String(err && err.message || err) }); }
  });

  // Jason radar (extensions/games/jason.js): MAIN world -> background.js -> every other hotel tab
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_jason_radar_put') return;
    try { chrome.runtime.sendMessage({ type: 'jason_radar_put', data: e.data.data, hello: !!e.data.hello }); } catch(_) {}
  });

  // MAIN world (core/update-toast.js) can't touch chrome.storage/getManifest directly,
  // so relay the update-check result background.js already computed.
  chrome.storage.local.get(['updateAvailable', 'latestVersion'], function(r) {
    window.postMessage({
      type: '__ghk_update_status',
      updateAvailable: !!r.updateAvailable,
      latestVersion: r.latestVersion || null,
      installedVersion: chrome.runtime.getManifest().version,
      released: (/\d{1,2}-\d{1,2}-\d{4}/.exec(chrome.runtime.getManifest().description) || [null])[0] // the date stands in the description
    }, '*');
  });

  // Room Viewer's renderer bundle: MAIN world asks here, this relays to background.js
  // (the actual fetch+IndexedDB-cache logic lives there, not here — a content script's
  // fetch is bound by the page's CORS policy same as the page's own JS, so it can't reach
  // across GitHub's redirect to Azure blob storage; the background service worker's fetch
  // isn't restricted that way). See background.js's getRoomViewerBundle for why.
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_rv_request_bundle') return;
    chrome.runtime.sendMessage({ type: 'get_room_viewer_bundle' }, function(response) {
      window.postMessage({ type: '__ghk_rv_bundle', ok: !!(response && response.ok), error: response && response.error, diag: response && response.diag }, '*');
    });
  });

  // Marktplaats Scanner (extensions/fun/marktplaats.js) runs in the MAIN world and has no
  // chrome.tabs access — relays open/close through background.js the same way as every
  // other MAIN-world -> extension-API call in this file.
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data) return;
    if (e.data.type === '__ghk_mp_scan_start') {
      chrome.runtime.sendMessage({ type: 'mp_scan_start' }, function(resp) {
        window.postMessage({ type: '__ghk_mp_scan_started', tabIds: (resp && resp.tabIds) || [] }, '*');
      });
    } else if (e.data.type === '__ghk_mp_scan_stop') {
      chrome.runtime.sendMessage({ type: 'mp_scan_stop' });
    }
  });
})();

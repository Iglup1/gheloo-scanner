// The background of Gheloo (was background.js). The browser keeps running the old text of this file, also after a
// restart and with a higher version (measured 2026-12-26). So after a change here: give it another name in manifest.json.
// Marktplaats Scanner — one background tab per category, each running
// extensions/fun/marktplaats-scan-worker.js (matched via manifest.json against
// leet.city/ruilwaarde) tagged by a #ghscan=<slug> hash so that file knows which category
// tab to click and never touches a tab a user opened by hand.
var MP_SCAN_CATEGORIES = ['club-cadeau', 'ltd', 'rares', 'ss'];
var MP_SCAN_URL_BASE = 'https://www.leet.city/ruilwaarde';

function mpSleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }

// chrome.tabs.remove() has been seen live to just not close a tab (still shows up in the
// next tabs.query a moment later — a busy/loading tab occasionally ignores the first
// remove) — this re-queries and retries the removal instead of firing it once and trusting
// it worked, giving up only after several real attempts.
function closeAllScanTabsUntilGone(maxAttempts) {
  maxAttempts = maxAttempts || 5;
  function attempt(n) {
    return chrome.tabs.query({ url: MP_SCAN_URL_BASE + '*' }).then(function(tabs) {
      if (!tabs.length) return;
      return Promise.all(tabs.map(function(t) { return chrome.tabs.remove(t.id).catch(function() {}); }))
        .then(function() { return mpSleep(300); })
        .then(function() {
          if (n >= maxAttempts) return; // a tab that survives this many removes isn't going to close — stop hammering it
          return attempt(n + 1);
        });
    });
  }
  return attempt(1);
}

// Games: not in the manifest, injected only when the user opens one (content.js openGame).
const GAME_FILES = {
  colorparty: 'extensions/games/colorparty.js',
  guitarhero: 'extensions/games/guitarhero.js',
  bingo: 'extensions/games/bingo.js',
  stoelendans: 'extensions/games/stoelendans.js',
  lmsbot: 'extensions/games/lms-bot.js',
  meteoriet: 'extensions/games/meteoriet-bot.js',
  glowball: 'extensions/games/glowball-bot.js',
  munten: 'extensions/games/munten-bot.js',
  pionnen: 'extensions/games/pionnen-bot.js',
  banzai: 'extensions/games/banzai-bot.js',
  biljard: 'extensions/games/biljard-bot.js',
  overleefhuis: 'extensions/games/overleefhuis.js',
  firerush: 'extensions/games/fire-rush.js',
  jason: 'extensions/games/jason.js',
  diceundo: 'extensions/games/dice-undo.js',
  nervousgame: 'extensions/games/nervous-game.js',
  duwtrek: 'extensions/fun/duw-trek.js'
};
// Spotify box (extensions/settings/spotify.js). This is the ONLY thing the "nativeMessaging" permission is for: the one
// program that Gheloo talks to is com.gheloo.spotify. Do not use it for anything else (owner, 2026-12-29). One native host (tools/spotify-host) for all hotel tabs of this
// browser. It runs as long as a tab asks for it. Host not installed = 'geen', and no new tries.
const _spTabs = new Set();
let _spHost = null, _spNow = null, _spCover = null, _spVol = null, _spLike = null;
function spAll(m) { _spTabs.forEach(function(p) { try { p.postMessage(m); } catch (_) {} }); }
function spStart() {
  if (_spHost || !_spTabs.size) return;
  const born = Date.now(), host = _spHost = chrome.runtime.connectNative('com.gheloo.spotify');
  host.onMessage.addListener(function(m) {
    if (_spHost !== host) return;
    if (m.type === 'vol') _spVol = m;
    else if (m.type === 'like') _spLike = m;
    else if (m.type === 'hoes') _spCover = m;
    else {
      if (m.type === 'nu') m.at = Date.now();
      if (!_spNow || _spNow.titel !== m.titel || _spNow.artiest !== m.artiest) _spCover = _spLike = null;
      _spNow = m;
    }
    spAll(m);
  });
  host.onDisconnect.addListener(function() {
    const err = chrome.runtime.lastError;
    if (_spHost !== host) return;
    _spHost = _spNow = _spCover = _spVol = _spLike = null;
    if (/not found|forbidden/i.test(err && err.message || '')) { spAll({ type: 'geen' }); return; }
    spAll({ type: 'leeg' });
    setTimeout(spStart, Date.now() - born > 60000 ? 1000 : 30000);
  });
}
chrome.runtime.onConnect.addListener(function(port) {
  if (port.name !== 'spotify') return;
  _spTabs.add(port);
  port.onMessage.addListener(function(m) {
    if (!_spHost || !m) return;
    if (['toggle', 'next', 'prev'].indexOf(m.cmd) >= 0) _spHost.postMessage({ cmd: m.cmd });
    else if (m.cmd === 'vol' && m.vol >= 0 && m.vol <= 100) _spHost.postMessage({ vol: Math.round(m.vol) });
    else if (m.cmd === 'seek' && m.vol >= 0 && m.vol < 9e7) _spHost.postMessage({ seek: Math.round(m.vol) });
    else if (m.cmd === 'like') _spHost.postMessage({ like: m.vol ? 1 : 0 });
  });
  port.onDisconnect.addListener(function() {
    void chrome.runtime.lastError;
    _spTabs.delete(port);
    if (!_spTabs.size && _spHost) { const h = _spHost; _spHost = _spNow = _spCover = _spVol = _spLike = null; h.disconnect(); }
  });
  if (_spVol) port.postMessage(_spVol);
  if (_spNow) { port.postMessage(_spNow); if (_spCover) port.postMessage(_spCover); if (_spLike) port.postMessage(_spLike); }
  spStart();
});

chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse) {
  if (msg && msg.type === 'load_game') {
    const file = Object.prototype.hasOwnProperty.call(GAME_FILES, msg.id) && GAME_FILES[msg.id];
    if (!file || !sender.tab) { sendResponse({ ok: false, error: 'unknown game' }); return; }
    chrome.scripting.executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, world: 'MAIN', files: [file] })
      .then(function() { sendResponse({ ok: true }); })
      .catch(function(e) { sendResponse({ ok: false, error: String(e && e.message || e) }); });
    return true;
  }
  if (msg && msg.type === 'site_data') {
    // Lists of core/data.js. The sum is part of the name, so the browser may keep the file for good
    if (!/^[a-z-]{1,30}$/.test(msg.name) || !/^[0-9a-f]{64}$/.test(msg.sum)) { sendResponse({ ok: false, error: 'onbekend' }); return; }
    const url = 'https://data.databin.uk/gheloo/' + msg.name + '-' + msg.sum.slice(0, 12) + '.json';
    const get = async function(cache) {
      const r = await fetch(url, { cache: cache, credentials: 'omit' });
      if (!r.ok) throw new Error('site geeft ' + r.status);
      const bytes = await r.arrayBuffer(), sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(sum, function(b) { return b.toString(16).padStart(2, '0'); }).join('') !== msg.sum) throw new Error('bestand klopt niet');
      return new TextDecoder().decode(bytes);
    };
    get('force-cache').catch(function() { return get('reload'); }) // a broken copy in the cache: once more from the site
      .then(function(text) { sendResponse({ ok: true, text: text }); })
      .catch(function(e) { sendResponse({ ok: false, error: e instanceof TypeError ? 'geen verbinding met de site' : e.message }); });
    return true;
  }
  if (msg && msg.type === 'met_save') {
    // Meteoriet-bot recorder (owner 12-25: 'onthou gwn hoe ik speel, lokaal schrijven'): rounds as a file in Downloads/gheloo-meteoriet, no dialog
    try {
      const url = 'data:application/json;base64,' + btoa(unescape(encodeURIComponent(msg.text || '')));
      chrome.downloads.download({ url: url, filename: 'gheloo-meteoriet/' + String(msg.name || 'opname.json').replace(/[^\w.-]/g, '_'), conflictAction: 'uniquify', saveAs: false }, function(id) { const e = chrome.runtime.lastError; sendResponse({ ok: !e && id != null, error: e && e.message }); });
    } catch (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); }
    return true;
  }
  if (msg && msg.type === 'live_log') {
    // Live Log: a server on this pc that you start yourself appends to a file and answers with pending replies.
    fetch('http://127.0.0.1:7777/log', { method: 'POST', body: JSON.stringify(msg.data) })
      .then(function(r) { return r.json(); })
      .then(function(d) { sendResponse(Object.assign({}, d, { ok: true })); })
      .catch(function() { sendResponse({ ok: false, answers: [] }); });
    return true;
  }
  if (msg && msg.type === 'jason_radar_put') {
    // Jason radar: pass one hotel tab's radar state to every other hotel tab — incognito
    // ones too (they have their own localStorage, so that sharing doesn't reach them)
    var from = sender.tab && sender.tab.id;
    chrome.tabs.query({ url: 'https://www.leet.city/hotel*' }).then(function(tabs) {
      tabs.forEach(function(t) {
        if (t.id === from) return;
        chrome.tabs.sendMessage(t.id, { type: 'jason_radar', data: msg.data, hello: msg.hello }).catch(function() {});
      });
    }).catch(function() {});
  }
  // Look Link: furnis.databin.uk's outfit builder (via core/site-bridge.js) → leet hotel tabs.
  if (msg && msg.type === 'looklink_site') {
    if (!sender.url || sender.url.indexOf('https://furnis.databin.uk/') !== 0) { sendResponse({ error: 'niet toegestaan' }); return; }
    var LL_WAIT = { info: 2500, render: 30000, apply: 15000, local: 15000, effect: 5000, carry: 5000, buy: 8000 };
    var askTab = function(tabId, op, data) {
      return new Promise(function(resolve) {
        try {
          chrome.tabs.sendMessage(tabId, { type: 'looklink', op: op, data: data, wait: LL_WAIT[op] || 2500 }, function(res) {
            void chrome.runtime.lastError;
            resolve(res || null);
          });
        } catch (_) { resolve(null); }
      });
    };
    if (msg.op === 'tabs') {
      chrome.tabs.query({ url: 'https://www.leet.city/hotel*' }, function(tabs) {
        Promise.all((tabs || []).map(function(t) {
          return askTab(t.id, 'info', {}).then(function(info) { return info && info.name ? Object.assign({ tabId: t.id, incognito: !!t.incognito }, info) : null; });
        })).then(function(list) { sendResponse({ tabs: list.filter(Boolean) }); });
      });
      return true;
    }
    if (!msg.tabId) { sendResponse({ error: 'geen hotel-tab gekozen' }); return; }
    askTab(msg.tabId, msg.op, msg.data).then(function(res) { sendResponse(res || { error: 'hotel-tab antwoordt niet (herladen?)' }); });
    return true;
  }
  if (msg && msg.type === 'apply_figure_to_tab') {
    chrome.tabs.sendMessage(msg.tabId, { type: 'apply_figure', figure: msg.figure, gender: msg.gender });
  }
  if (msg && msg.type === 'mp_scan_start') {
    // Close any scan tabs already open before opening fresh ones — toggling Scanner on
    // twice in a row (or an extension reload re-triggering the saved "on" state while old
    // tabs from before the reload are still alive) used to just pile up a second set of 4
    // tabs on top of the first, all scanning the same 4 categories in parallel with
    // themselves.
    closeAllScanTabsUntilGone().then(function() {
      return Promise.all(MP_SCAN_CATEGORIES.map(function(slug) {
        return chrome.tabs.create({ url: MP_SCAN_URL_BASE + '#ghscan=' + slug, active: false });
      }));
    }).then(function(tabs) {
      sendResponse({ tabIds: tabs.map(function(t) { return t.id; }) });
    }).catch(function() {
      sendResponse({ tabIds: [] });
    });
    return true; // keep the message channel open for the async sendResponse above
  }
  if (msg && msg.type === 'mp_scan_stop') {
    // Queried by URL instead of trusting passed-in tab ids — those only ever lived in the
    // hotel tab's in-memory state, so a reload between start and stop would otherwise leave
    // the scan tabs orphaned with nothing able to close them.
    closeAllScanTabsUntilGone();
  }
  if (msg && msg.type === 'get_room_viewer_bundle') {
    var tabId = sender.tab && sender.tab.id;
    if (tabId == null) { sendResponse({ ok: false, error: 'no sender tab' }); return; }
    getRoomViewerBundle().then(function(code) {
      // Injected via chrome.scripting.executeScript, NOT a page-created <script src="blob:">
      // tag — the latter is a DOM element the page's own CSP evaluates (indistinguishable
      // from the page adding it itself), which is why that approach could silently fail
      // partway through on strict host pages with no catchable JS exception to explain why.
      // Content scripts injected through this API (like every other file in this extension,
      // declared in manifest.json's content_scripts) are exempt from the page's CSP — same
      // exemption, just invoked dynamically instead of declaratively at document_start.
      return chrome.scripting.executeScript({
        target: { tabId: tabId },
        world: 'MAIN',
        func: function(src) {
          var hadBefore = !!window.__rv_renderThumbnail;
          try {
            new Function(src)();
          } catch (e) {
            window.__rv_loadError = (e && e.stack) ? e.stack : String(e);
          }
          // No devtools access on the target machine — return real numbers instead of
          // guessing again next time this fails. srcLength close to 0 means the fetch
          // itself was bad (not a page-context problem at all); a length matching the
          // real bundle but still no registration and no loadError means something is
          // silently eating the injected code between here and execution.
          return {
            srcLength: src ? src.length : 0,
            srcTail: src ? src.slice(-80) : '',
            hadBefore: hadBefore,
            hasThumbnailFn: !!window.__rv_renderThumbnail,
            loadError: window.__rv_loadError || null
          };
        },
        args: [code]
      });
    }).then(function(results) {
      var diag = results && results[0] && results[0].result;
      sendResponse({ ok: true, diag: diag });
    }).catch(function(err) {
      sendResponse({ ok: false, error: String(err) });
    });
    return true; // keep the message channel open for the async sendResponse above
  }
});

// Room Viewer's renderer bundle lives outside this repo entirely (a separate public repo,
// geitur/gheloo-assets) so a normal Gheloo update never re-ships its 3.6MB — fetched once
// and cached in IndexedDB from then on. This has to happen here in the service worker, not
// in core/bridge.js (a content script) — content script fetches are bound by the *page's*
// CORS policy same as the page's own JS would be, so host_permissions doesn't bypass CORS
// for them the way it does here. Confirmed live: the release asset's actual bytes get
// served from Azure blob storage after GitHub's redirect, and that response has no CORS
// headers at all — a content-script fetch to it fails with a generic "Failed to fetch",
// while the exact same fetch from the background service worker succeeds.
// NOTE: 'roomviewer-v1' is permanently retired as a version string — it was reused for the
// final v1 release, but it was ALSO the tag of the very first throwaway debug build from the
// start of Room Viewer's development. getRoomViewerBundle() below caches by this exact string
// in IndexedDB and never re-checks once a key has a cached entry, so anyone who had that early
// debug build cached silently kept it forever after the "real" v1 was published under the same
// name — no error, it just never re-fetched. Confirmed live: reloading the extension after the
// v1 release swap brought back pre-fix behavior (no floor/wall, wrong wall item locations) for
// exactly this reason. Always bump to a version string that has never been used before.
var RV_BUNDLE_VERSION = 'roomviewer-v2'; // bump only when the compiled bundle itself changes
var RV_BUNDLE_URL = 'https://github.com/geitur/gheloo-assets/releases/download/' + RV_BUNDLE_VERSION + '/room-viewer.bundle.js';

function rvOpenDb() {
  return new Promise(function(resolve, reject) {
    var req = indexedDB.open('gheloo-room-viewer', 1);
    req.onupgradeneeded = function() { req.result.createObjectStore('bundles'); };
    req.onsuccess = function() { resolve(req.result); };
    req.onerror = function() { reject(req.error); };
  });
}
function rvGetCached() {
  return rvOpenDb().then(function(db) {
    return new Promise(function(resolve) {
      var tx = db.transaction('bundles', 'readonly');
      var req = tx.objectStore('bundles').get(RV_BUNDLE_VERSION);
      req.onsuccess = function() { resolve(req.result || null); };
      req.onerror = function() { resolve(null); };
    });
  });
}
function rvSetCached(code) {
  return rvOpenDb().then(function(db) {
    var tx = db.transaction('bundles', 'readwrite');
    tx.objectStore('bundles').put(code, RV_BUNDLE_VERSION);
  });
}
// A truncated fetch (confirmed live: a partial download got cached and every retry after
// that just kept returning the same broken copy forever, with reloading the extension not
// helping since IndexedDB survives that) used to poison the cache permanently with no way
// to detect it — the esbuild footer (see esbuild.config.mjs's banner/footer) is always the
// literal last thing in a complete bundle, so its absence is a cheap, reliable signal that
// what's stored (or what a fetch just produced) is bad and must not be trusted or kept.
function _rvLooksComplete(code) {
  return typeof code === 'string' && code.length > 0 &&
    code.slice(-200).indexOf('window.__rv_loadError') !== -1;
}

async function getRoomViewerBundle() {
  var cached = await rvGetCached();
  if (cached && _rvLooksComplete(cached)) return cached;

  var res = await fetch(RV_BUNDLE_URL);
  if (!res.ok) throw new Error('fetch failed: ' + res.status);
  var code = await res.text();
  if (!_rvLooksComplete(code)) {
    throw new Error('fetch truncated: got ' + code.length + ' chars, bundle is missing its closing footer');
  }
  await rvSetCached(code);
  return code;
}

// gist.githubusercontent.com's raw CDN caches aggressively and ignores cache-busting query
// strings, so a freshly-edited gist can read stale for several minutes there. The Gists API
// isn't behind that CDN and reflects edits immediately, so use that instead.
var UPDATE_CHECK_URL = 'https://api.github.com/gists/f4ef3677067e8529037fcbe37879134f';
var RELEASES_URL     = 'https://github.com/geitur/gheloo/releases/latest';

function compareVersions(a, b) {
  var pa = String(a).split('.').map(Number);
  var pb = String(b).split('.').map(Number);
  for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
    var na = pa[i] || 0, nb = pb[i] || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

async function checkForUpdate() {
  try {
    var res = await fetch(UPDATE_CHECK_URL);
    if (!res.ok) return;
    var gist = await res.json();
    var file = gist.files && gist.files['version.json'];
    if (!file || !file.content) return;
    var data = JSON.parse(file.content);
    var current = chrome.runtime.getManifest().version;
    var hasUpdate = !!data.version && compareVersions(data.version, current) > 0;

    await chrome.storage.local.set({ updateAvailable: hasUpdate, latestVersion: data.version });
    if (hasUpdate) {
      chrome.action.setBadgeText({ text: '!' });
      chrome.action.setBadgeBackgroundColor({ color: '#e11d48' });
      chrome.action.setTitle({ title: 'Gheloo — update available (v' + data.version + ')' });
    } else {
      chrome.action.setBadgeText({ text: '' });
      chrome.action.setTitle({ title: 'Gheloo' });
    }
  } catch (e) {
    console.warn('[Gheloo] update check failed:', e);
  }
}

chrome.action.onClicked.addListener(function() {
  chrome.storage.local.get('updateAvailable', function(r) {
    if (r.updateAvailable) chrome.tabs.create({ url: RELEASES_URL });
  });
});

chrome.runtime.onStartup.addListener(checkForUpdate);
chrome.runtime.onInstalled.addListener(checkForUpdate);
// Only when missing: this script runs again at every service worker start, and creating the
// alarm anew would restart its three hours each time.
chrome.alarms.get('ghelooUpdateCheck', function(alarm) {
  if (!alarm) chrome.alarms.create('ghelooUpdateCheck', { periodInMinutes: 180 });
});
chrome.alarms.onAlarm.addListener(function(alarm) {
  if (alarm.name === 'ghelooUpdateCheck') checkForUpdate();
});

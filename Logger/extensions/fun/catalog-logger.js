(function () {
  if (window.__ghk_uit && window.__ghk_uit('datalog')) return; // hidden in the menu = off
  // Catalog Logger — passive, no panel, sends no packets. Whenever this client receives a
  // CatalogIndex (opening the shop, Room Clone's quick update, LTD Sniper …) the whole page
  // tree — including pages the server marks visible=false — is flattened and copied to
  // furnis.databin.uk (assets/clothing/catalog-<mode>.json). The "Geheime shop" tab there
  // compares it with Room Clone's full page scan (furnis table) to list hidden pages.
  if (window.top !== window) return;
  var API = 'https://furnis.databin.uk/api/architect';
  var MIN_GAP_MS = 60 * 1000;      // LTD Sniper can pull the index every few seconds
  var _lastCheck = {}, _lastHash = {};

  function log() { var a = [].slice.call(arguments); a.unshift('[CatalogLogger]'); console.log.apply(console, a); }
  function hashStr(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return s.length + ':' + h; }

  // Same format as ltd-sniper.js _parseIndex (verified live there).
  function parseIndex(raw) {
    var r = window.makeReader(raw);
    var pages = [];
    function node(parent, path, depth) {
      var n = { visible: r.bool(), icon: r.int(), id: r.int(), code: r.str(), name: r.str() };
      var c = r.int(); n.offers = []; for (var i = 0; i < c; i++) n.offers.push(r.int());
      var p = path.concat(n.name || n.code);
      // the 'Verborgen' tab is added by settings/verborgen.js, the server never listed it: uploading
      // it made the site believe those pages are in the normal menu
      if (!/^ghk_verborgen/.test(n.code)) pages.push({ id: n.id, parent: parent, code: n.code, name: n.name, visible: n.visible, icon: n.icon, offers: n.offers, path: p.slice(1).join(' › '), depth: depth });
      var k = r.int();
      for (var j = 0; j < k; j++) node(n.id, p, depth + 1);
    }
    node(-1, [], 0);
    r.bool(); // newAdditionsAvailable
    return { pages: pages, mode: r.str() };
  }

  function hook() {
    if (typeof window.onPacket !== 'function') { setTimeout(hook, 500); return; }
    window.onPacket('CatalogIndex', function (p) {
      if (!p || !p.raw) return;
      var idx;
      try { idx = parseIndex(p.raw); } catch (e) { log('index niet gelezen:', e.message); return; }
      var mode = String(idx.mode || 'NORMAL').toLowerCase() === 'builders_club' ? 'builders_club' : 'normal';
      if (Date.now() - (_lastCheck[mode] || 0) < MIN_GAP_MS) return;
      _lastCheck[mode] = Date.now();
      var body = JSON.stringify({ at: Date.now(), account: window._selfName || '', mode: mode, pages: idx.pages });
      var h = hashStr(JSON.stringify(idx.pages));
      var stored = null;
      try { stored = localStorage.getItem('__gh_catalogIdx_' + mode); } catch (e) {}
      if (_lastHash[mode] === h || stored === h) return;
      fetch(API + '/clothing-file?name=catalog-' + mode, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })
        .then(function (res) {
          if (!res.ok) return;
          _lastHash[mode] = h;
          try { localStorage.setItem('__gh_catalogIdx_' + mode, h); } catch (e) {}
          var hidden = idx.pages.filter(function (x) { return !x.visible; }).length;
          log(mode + ': ' + idx.pages.length + ' pagina\'s gelogd, ' + hidden + ' verborgen in het menu');
        })
        .catch(function () {});
    });
  }
  hook();

  // ── New secret page bubble ──────────────────────────────────────────────────────────
  // Every 5 min asks the VM which catalog pages are secret (furnis scan minus the merged
  // index, no Leet VIP — same list as the Geheime shop tab). A page id never seen before
  // gets a bubble in the Marktplaats-alert style; click opens the Geheime shop tab.
  // First run only remembers the current list (no bubbles for what already existed).
  var GEHEIM_URL = API + '/geheim';
  var KNOWN_KEY = '__gh_geheimKnown';
  var POLL_MS = 5 * 60 * 1000;

  function known() { try { return JSON.parse(localStorage.getItem(KNOWN_KEY) || 'null'); } catch (e) { return null; } }
  function saveKnown(ids) { try { localStorage.setItem(KNOWN_KEY, JSON.stringify(ids)); } catch (e) {} }
  var FRESH_S = 15 * 60;
  function claim(id) {
    try {
      var k = '__gh_geheimShown_' + id;
      if (localStorage.getItem(k)) return false;
      localStorage.setItem(k, String(Date.now()));
      return true;
    } catch (e) { return true; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function iconUrl(c) { return 'https://images.leet.city/library/hof_furni/icons/' + encodeURIComponent(String(c || '').replace(/\*/g, '_')) + '_icon.png'; }

  function css() {
    if (document.getElementById('__ghg_css')) return;
    var st = document.createElement('style');
    st.id = '__ghg_css';
    st.textContent = [
      '#__ghg_stack{position:fixed;top:16px;right:16px;z-index:99998;display:flex;flex-direction:column;gap:6px;align-items:flex-end;pointer-events:none}',
      '.__ghg_bubble{pointer-events:all;cursor:pointer;display:flex;gap:8px;align-items:center;width:200px;min-height:76px;box-sizing:border-box;padding:8px 10px;border-radius:10px;',
      'background:rgba(46,46,44,0.92);box-shadow:0 4px 14px rgba(0,0,0,.4),inset 0 0 0 999px #a46bf51f;border:2px solid #a46bf5;color:#fff;font:700 9px/1.35 system-ui;opacity:0;transition:opacity 220ms ease-out}',
      '.__ghg_img{width:44px;height:44px;flex-shrink:0;background-size:contain;background-repeat:no-repeat;background-position:center;image-rendering:pixelated}',
      '.__ghg_txt{min-width:0;overflow:hidden;display:flex;flex-direction:column}',
      '.__ghg_name{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.__ghg_chip{margin-top:3px;padding:2px 6px;border-radius:8px;font-weight:800;max-width:fit-content;background:#a46bf526;color:#c9a6ff}',
    ].join('');
    document.head.appendChild(st);
  }

  function bubble(title, sub, icon) {
    css();
    var stack = (window.__ghk_meldingVak && window.__ghk_meldingVak()) || document.getElementById('__ghg_stack');
    if (!stack) { stack = document.createElement('div'); stack.id = '__ghg_stack'; document.body.appendChild(stack); }
    var b = document.createElement('div');
    b.className = '__ghg_bubble';
    b.innerHTML = '<div class="__ghg_img" style="background-image:url(&quot;' + esc(icon || 'https://images.leet.city/c_images/notifications/level.png') + '&quot;)"></div>'
      + '<div class="__ghg_txt"><span style="color:#c9a6ff">Nieuwe geheime shop</span><span class="__ghg_name">' + esc(title) + '</span><span class="__ghg_chip">' + esc(sub) + '</span></div>';
    var gone = false;
    function close() { if (gone) return; gone = true; b.style.transition = 'opacity 2000ms linear'; b.style.opacity = '0'; setTimeout(function () { b.remove(); }, 2000); }
    b.addEventListener('click', function () { window.open('https://furnis.databin.uk/#geheim', '_blank'); close(); });
    stack.appendChild(b);
    requestAnimationFrame(function () { b.style.opacity = '1'; });
    setTimeout(close, 20000);
  }

  function checkGeheim() {
    if (!window._selfName || !document.body) return;
    fetch(GEHEIM_URL, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !Array.isArray(d.pages)) return;
      var ids = d.pages.map(function (p) { return p.id; });
      var prev = known();
      if (prev === null) { saveKnown(ids); log('geheime shop: ' + ids.length + ' pagina\'s onthouden'); return; }
      var seen = {}; prev.forEach(function (i) { seen[i] = 1; });
      // Only pages the VM first saw in the last 15 minutes: every browser/profile has its own
      // memory, so without this the same page was announced again in each one.
      var now = Date.now() / 1000;
      var fresh = d.pages.filter(function (p) { return !seen[p.id] && p.first && now - p.first < FRESH_S; });
      saveKnown(prev.concat(d.pages.filter(function (p) { return !seen[p.id]; }).map(function (p) { return p.id; })));
      // Several leet tabs share this storage and poll on their own: the first tab claims the bubble.
      fresh = fresh.filter(function (p) { return claim(p.id); });
      if (!fresh.length) return;
      log('nieuwe geheime pagina\'s:', fresh.map(function (p) { return p.id; }).join(', '));
      fresh.slice(0, 3).forEach(function (p) {
        var first = p.items[0] || {};
        var name = p.title ? String(p.title).slice(0, 60) : (first.furni_name || first.name || 'Pagina ' + p.id);
        bubble(name, 'Pagina #' + p.id + ' · ' + p.n + ' artikel' + (p.n === 1 ? '' : 's'), iconUrl(first.name));
      });
      if (fresh.length > 3) bubble('+' + (fresh.length - 3) + ' andere pagina\'s', 'Klik voor de lijst', null);
    }).catch(function () {});
  }
  setTimeout(checkGeheim, 20000);
  setInterval(checkGeheim, POLL_MS);
})();

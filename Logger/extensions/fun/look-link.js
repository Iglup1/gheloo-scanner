(function () {
  if (window.__ghk_uit && window.__ghk_uit('looks')) return; // hidden in the menu = off
  // Look Link — lets the outfit builder on furnis.databin.uk (Kleding tab) see which leet
  // account this hotel tab is logged in as, render previews with Gheloo's headless Nitro
  // engine, and wear the finished look.
  //
  //   furnis page → core/site-bridge.js → background.js → core/bridge.js → here (MAIN world)
  //
  // ops: info   → { name, id, figure, gender, inRoom }
  //      render → { png } (data URL)
  //      apply  → sends UpdateFigureData (server, everyone sees it). Parts that are not
  //               selectable in the normal wardrobe (hidden/staff sets) are stripped first.
  //      local  → fake IN UserChange + FigureUpdate (only this client sees it), any part.
  // One packet per call, 3 s cooldown between applies.
  var APPLY_COOLDOWN_MS = 3000;
  var FIGURE_RE = /^[a-z]{2}-\d{1,10}(-\d{1,6}){0,2}(\.[a-z]{2}-\d{1,10}(-\d{1,6}){0,2}){0,20}$/;
  var RANK_EFFECTS = { 102: 'Staff', 178: 'Ambassador', 560: 'MOD1' };
  var _self = { id: null, name: null, figure: null, gender: null };
  var _lastApply = 0;
  var _fdPromise = null;

  function hookPackets() {
    if (typeof window.onPacket !== 'function') { setTimeout(hookPackets, 500); return; }
    window.onPacket('UserObject', function (p) {
      if (!p.parsed) return;
      _self.id = p.parsed.id; _self.name = p.parsed.name;
      _self.figure = p.parsed.figure; _self.gender = (p.parsed.sex || 'M').toUpperCase();
    });
    window.onPacket('FigureUpdate', function (p) {
      if (!p.parsed) return;
      _self.figure = p.parsed.figure; _self.gender = (p.parsed.gender || _self.gender || 'M').toUpperCase();
    });
    // Replies to a 'buy' from the furnis Geheime shop tab.
    ['PurchaseOK', 'NotEnoughBalance', 'PurchaseError', 'PurchaseNotAllowed', 'LimitedEditionSoldOut'].forEach(function (n) {
      window.onPacket(n, function () {
        if (_buy) _buy(n);
        else if (_list) { if (n === 'PurchaseOK') _list.ok++; else _list.fail++; } // counted only, never stops the run
      });
    });
  }
  var _buy = null, _lastBuy = 0;
  var BUY_GAP_MS = window.__GH_BUILD_GAP_MS || 350, BUY_WAIT_MS = 6000; // build cooldown: purchases < ~300 ms apart are dropped

  // 'buylist' (Koop alles): one PurchaseFromCatalog per build cooldown, fire-and-forget — no
  // waiting for replies, no auto-stop. Only 'buystop' or the end of the list stops it.
  var LIST_GAP_MS = window.__GH_BUILD_GAP_MS || 350;
  var _list = null;
  function startList(items) {
    var pid = outId('PurchaseFromCatalog');
    if (!pid) return { error: 'PurchaseFromCatalog niet gevonden — game verbonden?' };
    if (_list && _list.running) return { error: 'loopt al' };
    var L = _list = { items: items, i: 0, ok: 0, fail: 0, running: true, timer: null };
    L.timer = setInterval(function () {
      if (L.i >= L.items.length) { clearInterval(L.timer); L.running = false; return; }
      var it = L.items[L.i++];
      _lastBuy = Date.now();
      window.sendPacket('OUT', pid, '{i:' + it.page + '}{i:' + it.offer + '}{i:0}{b:false}{b:true}');
    }, LIST_GAP_MS);
    return { ok: true, total: items.length };
  }
  function listStatus() {
    return _list ? { running: _list.running, sent: _list.i, total: _list.items.length, ok: _list.ok, fail: _list.fail } : { running: false, sent: 0, total: 0, ok: 0, fail: 0 };
  }
  hookPackets();

  function selfInRoom() {
    var users = (window.Room && window.Room.users) || {};
    var name = _self.name || window._selfName;
    for (var k in users) if (users[k] && users[k].name === name) return users[k];
    return null;
  }

  function list(c) {
    if (!c) return [];
    if (c instanceof Map) return Array.from(c.values());
    if (typeof c.getValues === 'function') return Array.from(c.getValues());
    if (Array.isArray(c._array)) return c._array;
    if (Array.isArray(c)) return c;
    return Object.values(c);
  }
  function val(o, k) { return typeof o[k] === 'function' ? o[k]() : o[k]; }

  function figureData() {
    if (_fdPromise) return _fdPromise;
    _fdPromise = new Promise(function (ok, err) { window.__rv_ensureLoaded(ok, err); })
      .then(function () { return window.__rv_getEngine(); })
      .then(function (nitro) {
        return new Promise(function (ok, err) {
          var t0 = Date.now();
          (function wait() {
            if (nitro.avatar && nitro.avatar.isReady) return ok(nitro.avatar.structure.figureData);
            if (Date.now() - t0 > 30000) return err(new Error('avatar renderer niet klaar'));
            setTimeout(wait, 150);
          })();
        });
      });
    _fdPromise.catch(function () { _fdPromise = null; });
    return _fdPromise;
  }

  function findSet(fd, type, id) {
    var st = fd.getSetType(type);
    if (!st) return null;
    var sets = val(st, 'partSets');
    if (sets && typeof sets.getValue === 'function') { var s = sets.getValue(id); if (s) return { st: st, set: s }; }
    if (sets instanceof Map && sets.get(id)) return { st: st, set: sets.get(id) };
    var hit = list(sets).find(function (x) { return val(x, 'id') === id; });
    return hit ? { st: st, set: hit } : null;
  }
  function defaultColor(fd, st) {
    try {
      var pal = fd.getPalette(val(st, 'paletteID'));
      var cols = list(pal && val(pal, 'colors')).filter(function (c) { return val(c, 'isSelectable') !== false; });
      return cols[0] ? val(cols[0], 'id') : 0;
    } catch (e) { return 0; }
  }

  // Parts without a colour get the set's first wardrobe colour. serverSafe drops sets the
  // normal wardrobe doesn't offer (isSelectable === false).
  function normalize(figure, serverSafe) {
    return figureData().then(function (fd) {
      var dropped = [];
      var parts = String(figure).split('.').filter(Boolean).map(function (p) {
        var bits = p.split('-');
        var type = bits[0], id = parseInt(bits[1], 10);
        var f = findSet(fd, type, id);
        if (!f) { dropped.push(p + ' (onbekend)'); return null; }
        if (serverSafe && val(f.set, 'isSelectable') === false) { dropped.push(type + '-' + id + ' (verborgen)'); return null; }
        if (bits.length < 3) bits[2] = String(defaultColor(fd, f.st));
        return bits.join('-');
      }).filter(Boolean);
      return { figure: parts.join('.'), dropped: dropped };
    });
  }

  function outId(name) {
    for (var id in (window.PKT && window.PKT.OUT) || {}) if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return +id;
    return null;
  }
  function inId(name) {
    for (var id in (window.PKT && window.PKT.IN) || {}) if (window.shortName(window.PKT.IN[id], 'IN') === name) return +id;
    return null;
  }
  function q(s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

  function handle(op, data) {
    var name = _self.name || window._selfName;
    if (!name) return Promise.resolve(null); // not the game frame / not logged in
    var me = selfInRoom();
    if (op === 'info') {
      return Promise.resolve({
        name: name, id: _self.id || (me && me.id),
        figure: (me && me.figure) || _self.figure, gender: ((me && me.gender) || _self.gender || 'M').toUpperCase(),
        inRoom: !!me,
      });
    }
    // Avatar effects. server = AvatarEffectSelected (the server only enables effects in your
    // own effect inventory; -1 = off). Rank effects are never sent to the server — local only.
    // local = fake IN AvatarEffect for your own room unit (0 = off).
    if (op === 'effect') {
      var fxId = parseInt(data.id, 10);
      if (!(fxId >= -1 && fxId < 100000)) return Promise.resolve({ error: 'ongeldig effect' });
      if (data.mode === 'server') {
        if (RANK_EFFECTS[fxId]) return Promise.resolve({ error: 'rang-effect (' + RANK_EFFECTS[fxId] + ') gaat niet naar de server — gebruik lokaal' });
        var fw = _lastApply + APPLY_COOLDOWN_MS - Date.now();
        if (fw > 0) return Promise.resolve({ error: 'even wachten (' + Math.ceil(fw / 1000) + ' s)' });
        var sid = outId('AvatarEffectSelected');
        if (!sid) return Promise.resolve({ error: 'AvatarEffectSelected niet gevonden' });
        _lastApply = Date.now();
        return Promise.resolve(window.sendPacket('OUT', sid, '{i:' + fxId + '}') ? { ok: true } : { error: 'versturen mislukt' });
      }
      if (!me) return Promise.resolve({ error: 'ga eerst een kamer in' });
      var lid = inId('AvatarEffect');
      if (!lid) return Promise.resolve({ error: 'AvatarEffect niet gevonden' });
      window.sendPacket('IN', lid, '{i:' + me.index + '}{i:' + Math.max(0, fxId) + '}{i:0}');
      return Promise.resolve({ ok: true });
    }

    // Drinks / hand items: there is no outgoing packet to give yourself one, incoming only.
    if (op === 'carry') {
      var itemId = parseInt(data.id, 10);
      if (!(itemId >= 0 && itemId < 100000)) return Promise.resolve({ error: 'ongeldig item' });
      if (!me) return Promise.resolve({ error: 'ga eerst een kamer in' });
      var cid = inId('CarryObject');
      if (!cid) return Promise.resolve({ error: 'CarryObject niet gevonden' });
      window.sendPacket('IN', cid, '{i:' + me.index + '}{i:' + itemId + '}');
      return Promise.resolve({ ok: true });
    }

    // Buy one catalog offer (furnis Geheime shop tab). One packet, one at a time, waits for
    // the server's answer. Same packet shape as ltd-sniper.js.
    if (op === 'buylist') {
      var items = (Array.isArray(data.items) ? data.items : []).map(function (x) {
        return { page: parseInt(x.page, 10), offer: parseInt(x.offer, 10) };
      }).filter(function (x) { return x.page > 0 && x.offer > 0; });
      if (!items.length) return Promise.resolve({ error: 'lege lijst' });
      if (_buy) return Promise.resolve({ error: 'losse aankoop loopt nog' });
      return Promise.resolve(startList(items));
    }
    if (op === 'buystop') {
      if (_list && _list.running) { clearInterval(_list.timer); _list.running = false; }
      return Promise.resolve(listStatus());
    }
    if (op === 'buystatus') return Promise.resolve(listStatus());
    if (op === 'buy') {
      if (_list && _list.running) return Promise.resolve({ error: 'Koop alles loopt nog' });
      var pageId = parseInt(data.page, 10), offerId = parseInt(data.offer, 10);
      if (!(pageId > 0 && offerId > 0)) return Promise.resolve({ error: 'ongeldige pagina/offer' });
      if (_buy) return Promise.resolve({ error: 'vorige aankoop loopt nog' });
      var pid = outId('PurchaseFromCatalog');
      if (!pid) return Promise.resolve({ error: 'PurchaseFromCatalog niet gevonden — game verbonden?' });
      // Build cooldown: at least __GH_BUILD_GAP_MS between purchases — wait, don't fail.
      var bw = Math.max(0, _lastBuy + BUY_GAP_MS - Date.now());
      _buy = function () {}; // reserve the slot while waiting
      return new Promise(function (r) { setTimeout(r, bw); }).then(function () { return new Promise(function (resolve) {
        _lastBuy = Date.now();
        var t = setTimeout(function () { _buy = null; resolve({ error: 'geen antwoord van de server' }); }, BUY_WAIT_MS);
        _buy = function (kind) {
          clearTimeout(t); _buy = null;
          var msg = { PurchaseOK: null, NotEnoughBalance: 'niet genoeg saldo', PurchaseError: 'aankoop geweigerd (PurchaseError)',
            PurchaseNotAllowed: 'niet toegestaan (club/VIP?)', LimitedEditionSoldOut: 'LTD uitverkocht' }[kind];
          resolve(msg ? { error: msg } : { ok: true });
        };
        if (!window.sendPacket('OUT', pid, '{i:' + pageId + '}{i:' + offerId + '}{i:0}{b:false}{b:true}')) {
          clearTimeout(t); _buy = null; resolve({ error: 'versturen mislukt' });
        }
      }); });
    }

    var gender = String(data.gender || 'M').toUpperCase() === 'F' ? 'F' : 'M';
    var figure = String(data.figure || '');
    if (!FIGURE_RE.test(figure) || figure.length > 500) return Promise.resolve({ error: 'ongeldige figure' });

    if (op === 'render') {
      return normalize(figure, false).then(function (n) {
        return window.__gh_avatarImg(n.figure, { gender: gender, direction: data.direction == null ? 3 : data.direction | 0 })
          .then(function (png) { return { png: png, figure: n.figure }; });
      });
    }
    if (op === 'apply') {
      var wait = _lastApply + APPLY_COOLDOWN_MS - Date.now();
      if (wait > 0) return Promise.resolve({ error: 'even wachten (' + Math.ceil(wait / 1000) + ' s)' });
      return normalize(figure, true).then(function (n) {
        if (!n.figure) return { error: 'niets over om te dragen', dropped: n.dropped };
        var id = outId('UpdateFigureData');
        if (!id) return { error: 'UpdateFigureData niet gevonden — game verbonden?' };
        _lastApply = Date.now();
        var ok = window.sendPacket('OUT', id, '{s:"' + gender + '"}{s:"' + q(n.figure) + '"}');
        return ok ? { ok: true, figure: n.figure, dropped: n.dropped } : { error: 'versturen mislukt' };
      });
    }
    if (op === 'local') {
      if (!me) return Promise.resolve({ error: 'ga eerst een kamer in' });
      return normalize(figure, false).then(function (n) {
        var uc = inId('UserChange'), fu = inId('FigureUpdate');
        if (!uc) return { error: 'UserChange niet gevonden' };
        window.sendPacket('IN', uc, '{i:' + me.index + '}{s:"' + q(n.figure) + '"}{s:"' + gender + '"}{s:"' + q(me.motto || '') + '"}{i:' + me.id + '}');
        if (fu) window.sendPacket('IN', fu, '{s:"' + q(n.figure) + '"}{s:"' + gender + '"}');
        return { ok: true, figure: n.figure, dropped: n.dropped };
      });
    }
    return Promise.resolve({ error: 'onbekende actie' });
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_looklink_q') return;
    var rid = e.data.id;
    Promise.resolve().then(function () { return handle(e.data.op, e.data.data || {}); })
      .then(function (res) { window.postMessage({ type: '__ghk_looklink_r', id: rid, res: res }, '*'); },
            function (err) { window.postMessage({ type: '__ghk_looklink_r', id: rid, res: { error: String(err && err.message || err) } }, '*'); });
  });
})();

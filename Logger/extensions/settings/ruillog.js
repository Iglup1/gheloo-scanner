(function() {
  if (window.__ghk_uit && window.__ghk_uit('ruillog')) return; // hidden in the menu = off
  if (window.__rl_all) return;

  // Trade log: every completed trade and marketplace sale of the accounts in this browser, newest first.
  // Stays in this browser (localStorage). Click on one: pictures of the player and the furni.
  // One trade: { t: time, me, id: partner's id, u: partner's name, r: room id, g: gave, k: got },
  // g and k: { c: credits, i: [[type key, name, number of copies, LTD serial or 0, classname, note]] },
  // f: partner's outfit, s: M or F, mf and ms: your own (note and outfits since 2026-12-27).
  // One sale, or with b: 1 something you bought: { t: when Gheloo saw it, me, o: offer id, p: price in Belcredits, i: [one line as above] }.
  const KEY = '__ghk_ruillog', SOLD_KEY = '__ghk_mplog', SEEN_KEY = '__ghk_mplog_gezien', MAX = 2000, MAX_ROWS = 150;

  function read(key) {
    try { const l = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(l) ? l : []; } catch (_) { return []; }
  }
  function load() { return read(KEY); }
  function store(key, log) {
    if (log.length > MAX) log.length = MAX;
    try { localStorage.setItem(key, JSON.stringify(log)); } catch (e) { console.warn('[Ruillog] opslaan mislukt:', e); }
    if (panel && panel.style.display !== 'none') render();
  }
  // Notes of the furni in the open trade, by id: read while they are still in the inventory
  let _noted = {};
  window.onPacket('TradingOpen', function() { _noted = {}; });
  window.onPacket('TradingItemList', function() {
    const t = window.Trade;
    if (t && window.__fn_note) t.me.items.forEach(function(i) { _noted[i.id] = window.__fn_note(i.id) || _noted[i.id] || ''; });
  });
  function side(s) {
    const lines = {};
    s.items.forEach(function(i) {
      const f = window.FurniData[i.type === 'S' ? 'floor' : 'wall'][i.typeId];
      const serial = i.stuff.uniqueSerial || 0, key = i.type + i.typeId, note = _noted[i.id] || '';
      const line = lines[key + '#' + serial + note] = lines[key + '#' + serial + note] || [key, f ? f.name : key, 0, serial, f ? f.classname : '', note];
      line[2]++;
    });
    return { c: s.credits, i: Object.values(lines) };
  }
  window.onPacket('TradingCompleted', function() {
    const t = window.Trade;
    if (!t || !(t.me.items.length + t.other.items.length + t.me.credits + t.other.credits)) return;
    const user = Object.values(window.Room.users || {}).find(function(u) { return u.isUser && u.id === t.other.id; });
    const log = load(); // read again: another tab may have added one
    const trade = { t: Date.now(), me: t.me.name, id: t.other.id, u: t.other.name, r: window.Room.id, g: side(t.me), k: side(t.other) };
    if (user && user.figure) { trade.f = user.figure; trade.s = String(user.gender).toUpperCase(); }
    const self = Object.values(window.Room.users || {}).find(function(u) { return u.isUser && u.name === t.me.name; });
    if (self && self.figure) { trade.mf = self.figure; trade.ms = String(self.gender).toUpperCase(); }
    log.unshift(trade);
    store(KEY, log);
  });

  // ── Marketplace ──
  // A sold offer stays in the list of your own offers (status 2) until you collect the credits. Which ones of
  // that list are in the log already is kept per account; an id that left the list may be used again.
  const SOLD = 2, EVERY = 60000;
  let _open = {}, _lists = 0; // account -> offers still for sale; lists received
  const noteOf = function(offer) { return window.__fn_offerNote && window.__fn_offerNote(offer) || window.__mbn_get && window.__mbn_get(offer) || ''; };
  function lineOf(o, note) {
    const wall = o.category === 2, f = window.FurniData[wall ? 'wall' : 'floor'][o.classId], key = (wall ? 'I' : 'S') + o.classId;
    return [key, f ? f.name : key, 1, o.uniqueSerial || 0, f ? f.classname : '', note];
  }
  function sold(offers, me) {
    if (!me || me !== window._selfName) return;
    let all = {};
    try { all = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (_) {}
    const seen = all[me] || [], list = offers.filter(function(o) { return o.status === SOLD; }), log = read(SOLD_KEY);
    let changed = false;
    list.forEach(function(o) {
      const note = noteOf(o.offerId);
      if (seen.indexOf(o.offerId) !== -1) { // the notes can come in later than the list
        const old = note && log.find(function(x) { return x.me === me && x.o === o.offerId && !x.b; });
        if (old && !old.i[0][5]) { old.i[0][5] = note; changed = true; }
        return;
      }
      log.unshift({ t: Date.now(), me: me, o: o.offerId, p: o.price, i: [lineOf(o, note)] });
      changed = true;
    });
    all[me] = list.map(function(o) { return o.offerId; });
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(all)); } catch (_) {}
    if (changed) store(SOLD_KEY, log);
  }
  window.onPacket('MarketPlaceOwnOffers', function(p) {
    const me = window._selfName;
    if (!p.parsed || !me) return;
    _open[me] = p.parsed.offers.filter(function(o) { return o.status !== SOLD && !o.expired; }).length;
    const nr = ++_lists; // an older list must not come after a newer one: its sales would be logged again
    [0, 4000].forEach(function(ms) { setTimeout(function() { if (nr === _lists) sold(p.parsed.offers, me); }, ms); });
  });
  // Bought: the answer only has the offer id, what it was is in the list that you saw it in
  const _public = new Map(); // offer id -> offer
  window.onPacket('MarketPlaceOffers', function(p) {
    if (!p.parsed) return;
    p.parsed.offers.forEach(function(o) { _public.delete(o.offerId); _public.set(o.offerId, o); });
    for (const id of _public.keys()) { if (_public.size <= 3000) break; _public.delete(id); }
  });
  let _buying = null; // as it was at the click: the list can change before the answer
  window.onPacket('BuyMarketplaceOffer', function(p) { const id = window.makeReader(p.raw).int(); _buying = { id: id, offer: _public.get(id) }; });
  window.onPacket('MarketplaceBuyOfferResult', function(p) { // result (1 = bought), new offer id, new price, offer id asked for
    const r = window.makeReader(p.raw), ok = r.int() === 1, me = window._selfName;
    r.int(); r.int();
    const id = r.int(), was = _buying, o = was && was.id === id ? was.offer : _public.get(id);
    _buying = null;
    if (!ok || !me) return;
    const log = read(SOLD_KEY);
    log.unshift({ t: Date.now(), me: me, o: id, b: 1, p: o ? o.price : null, i: [o ? lineOf(o, '') : ['', 'Onbekend meubel', 1, 0, '', '']] });
    store(SOLD_KEY, log);
  });
  // The hotel does not say when something is sold: ask, only while you have something for sale and not in the shop
  setInterval(function() {
    const me = window._selfName;
    if (!me || _open[me] === 0 || !window.__mbn_refresh || document.querySelector('.nitro-catalog-layout-marketplace-grid')) return;
    window.__mbn_refresh();
  }, EVERY);

  function text(s) {
    const parts = s.i.map(function(l) { return (l[2] > 1 ? l[2] + '× ' : '') + l[1] + (l[3] ? ' #' + l[3] : '') + (l[5] ? ' (' + l[5] + ')' : ''); });
    if (s.c) parts.push(s.c + ' credits');
    return parts.join(', ') || 'niets';
  }

  let panel = null, list = null, search = null;
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  const TABS = [['alles', 'Alles'], ['ruil', 'Ruilen'], ['mp', 'Marktplaats']];
  let _tab = 'alles', _wide = null, tabs = null; // _wide: the row that is open
  const isSale = function(x) { return x.o !== undefined; };
  const idOf = function(x) { return isSale(x) ? 'm' + x.me + x.o + x.t + !!x.b : 'r' + x.t; };
  const words = function(x) { return isSale(x) ? x.me + ' ' + text({ i: x.i }) + ' marktplaats ' + (x.b ? 'gekocht' : 'verkocht') : x.u + ' ' + x.me + ' ' + text(x.g) + ' ' + text(x.k); };
  const money = function(n) { return Number(n).toLocaleString('nl-BE') + ' BC'; };

  // Who it was: the outfit at the trade, else the one Gheloo saw last
  const _looks = {};
  function look(x) {
    if (x.f) return Promise.resolve({ figure: x.f, gender: x.s });
    if (!_looks[x.id]) {
      _looks[x.id] = window.__udb_speler ? window.__udb_speler(x.id) : Promise.resolve(null);
      _looks[x.id].catch(function() { delete _looks[x.id]; });
    }
    return _looks[x.id];
  }
  function myLook(x) {
    const u = x.mf ? null : Object.values(window.Room.users || {}).find(function(u) { return u.isUser && u.name === x.me; });
    return Promise.resolve(x.mf ? { figure: x.mf, gender: x.ms } : u ? { figure: u.figure, gender: u.gender } : null);
  }
  const nameOf = function(l) { return (l[2] > 1 ? l[2] + '× ' : '') + l[1] + (l[3] ? ' #' + l[3] : ''); };
  function slot(l) { // one square with a furni, or empty
    const c = el('div', '__rl_vak' + (l && l[5] ? ' noot' : ''));
    if (!l) return c;
    if (l[4]) {
      const img = el('img');
      img.alt = '';
      img.src = 'https://images.leet.city/library/hof_furni/icons/' + encodeURIComponent(l[4].replace(/\*/g, '_')) + '_icon.png';
      img.addEventListener('error', function() { img.remove(); });
      c.appendChild(img);
    }
    if (l[2] > 1) c.appendChild(el('span', '__rl_aantal', l[2]));
    if (l[3]) c.appendChild(el('span', '__rl_ltd', '#' + l[3]));
    c.title = nameOf(l) + (l[5] ? '\n' + l[5] : '');
    return c;
  }
  // Like the trade window of the hotel: nine squares for each, more rows when there was more
  const SLOTS = 9;
  function half(name, s, looks) {
    const box = el('div', '__rl_helft'), head = el('div', '__rl_kop'), face = el('span', '__rl_hoofd'), grid = el('div', '__rl_vakken');
    head.append(face, el('span', '__rl_wie', name));
    looks.then(function(p) {
      if (!p || !p.figure || !window.__gh_avatarImg) return;
      return window.__gh_avatarImg(p.figure, { gender: String(p.gender).toUpperCase(), direction: 2, headOnly: true }).then(function(src) { const img = el('img'); img.alt = ''; img.src = src; face.appendChild(img); });
    }).catch(function() {}); // no picture then
    for (let i = 0; i < Math.max(SLOTS, Math.ceil(s.i.length / 3) * 3); i++) grid.appendChild(slot(s.i[i]));
    box.append(head, grid, el('div', '__rl_geld', (s.c || 0) + ' credits'));
    return box;
  }
  function detail(x) {
    const d = el('div', '__rl_detail');
    if (isSale(x)) {
      const info = el('div', '__rl_info');
      info.appendChild(el('div', '', nameOf(x.i[0])));
      if (x.i[0][5]) info.appendChild(el('div', '__rl_noot', x.i[0][5]));
      d.append(slot(x.i[0]), info);
      return d;
    }
    d.classList.add('ruil');
    d.append(half(x.me, x.g, myLook(x)), half(x.u || 'Speler ' + x.id, x.k, look(x)));
    x.g.i.concat(x.k.i).filter(function(l) { return l[5]; }).forEach(function(l) {
      const n = el('div', '__rl_regel', nameOf(l) + ': ');
      n.appendChild(el('span', '__rl_noot', l[5]));
      d.appendChild(n);
    });
    return d;
  }

  function render() {
    const q = search.value.trim().toLowerCase();
    const all = (_tab === 'mp' ? [] : load()).concat(_tab === 'ruil' ? [] : read(SOLD_KEY)).sort(function(a, b) { return b.t - a.t; });
    const rows = all.filter(function(x) { return !q || words(x).toLowerCase().indexOf(q) !== -1; });
    Array.from(tabs.children).forEach(function(b) { b.classList.toggle('aan', b.dataset.tab === _tab); });
    list.textContent = '';
    if (!rows.length) list.appendChild(el('div', '__rl_leeg', q ? 'Niets gevonden.' : _tab === 'mp' ? 'Nog niets. Vanaf nu komt alles wat je koopt en verkoopt hier.' : 'Nog niets. Vanaf nu komt elke ruil, koop en verkoop hier.'));
    rows.slice(0, MAX_ROWS).forEach(function(x) {
      const id = idOf(x), row = el('div', '__rl_row' + (_wide === id ? ' open' : '')), top = el('div', '__rl_top');
      top.appendChild(el('span', '__rl_wie', isSale(x) ? (x.b ? 'Gekocht op marktplaats' : 'Verkocht op marktplaats') : x.u || 'Speler ' + x.id));
      top.appendChild(el('span', '__rl_tijd', new Date(x.t).toLocaleString('nl-BE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })));
      row.appendChild(top);
      const line = function(label, value) {
        const l = el('div', '__rl_line');
        l.append(el('span', '__rl_lbl', label), el('span', '', value));
        row.appendChild(l);
      };
      if (_wide === id) row.appendChild(detail(x));
      else if (isSale(x)) line(x.b ? 'Gekocht' : 'Verkocht', text({ i: x.i }));
      else { line('Gegeven', text(x.g)); line('Gekregen', text(x.k)); }
      if (isSale(x)) line('Voor', x.p === null ? 'onbekend' : money(x.p));
      row.appendChild(el('div', '__rl_me', 'Account: ' + x.me));
      row.addEventListener('click', function() {
        if (String(window.getSelection())) return; // selecting text
        _wide = _wide === id ? null : id;
        const at = list.scrollTop;
        render();
        list.scrollTop = at;
      });
      list.appendChild(row);
    });
    if (rows.length > MAX_ROWS) list.appendChild(el('div', '__rl_leeg', 'Eerste ' + MAX_ROWS + ' van ' + rows.length + '. Zoek om verder te kijken.'));
  }

  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__rl_panel{position:fixed;top:16px;right:16px;width:320px;z-index:1000;user-select:none;font:400 11.5px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__rl_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__rl_hdr span:first-child{flex:1}' +
      '.__rl_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__rl_close:hover{color:#eceefb}' +
      '#__rl_panel>input{display:block;width:calc(100% - 20px);margin:10px 10px 0;box-sizing:border-box;background:#0A0B10;color:#eceefb;border:1px solid #23252f;border-radius:8px;padding:6px 8px;font:inherit;outline:none}#__rl_panel>input:focus{border-color:#6C7CFF}' +
      '.__rl_list{max-height:380px;overflow-y:auto;padding:8px 10px;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}' +
      '.__rl_row{padding:8px 0;border-bottom:1px solid #1c1e2a;line-height:1.45;user-select:text}.__rl_row:last-child{border:0}' +
      '.__rl_top{display:flex;justify-content:space-between;gap:8px;margin-bottom:2px}.__rl_wie{font-weight:600}.__rl_tijd,.__rl_me,.__rl_leeg{color:#82849a}' +
      '.__rl_line{display:flex;gap:8px;overflow-wrap:anywhere}.__rl_lbl{width:56px;flex-shrink:0;color:#A6B0FF}.__rl_leeg{padding:16px 0;text-align:center}' +
      '.__rl_tabs{display:flex;gap:6px;padding:10px 10px 0}.__rl_tabs span{flex:1;padding:5px 0;text-align:center;border-radius:7px;background:#1c1e2a;color:#82849a;cursor:pointer}.__rl_tabs span:hover{background:#2a2c38}.__rl_tabs span.aan{background:#6C7CFF;color:#0A0B10;font-weight:600}' +
      '.__rl_row{cursor:pointer;margin:0 -6px;padding:8px 6px;border-radius:6px}.__rl_row:hover{background:#1c1e2a}' +
      '.__rl_detail{display:flex;gap:8px;margin:6px 0;align-items:center}.__rl_detail.ruil{display:grid;grid-template-columns:1fr 1fr;align-items:start}.__rl_helft{min-width:0;padding:6px;border-radius:8px;background:#0A0B10}' +
      '.__rl_kop{display:flex;align-items:center;gap:6px;height:30px;margin-bottom:5px}.__rl_kop .__rl_wie{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__rl_hoofd{width:30px;height:30px;flex-shrink:0;display:flex;align-items:center;justify-content:center;overflow:hidden}.__rl_hoofd img{max-width:none;transform:translateY(5px);image-rendering:pixelated}' +
      '.__rl_vakken{display:grid;grid-template-columns:repeat(3,1fr);gap:4px}.__rl_vak{position:relative;height:38px;min-width:38px;display:flex;align-items:center;justify-content:center;border-radius:6px;background:#1c1e2a;border:1px solid #23252f;box-sizing:border-box}.__rl_vak img{max-width:32px;max-height:32px;image-rendering:pixelated}.__rl_vak.noot{border-color:#6C7CFF}' +
      '.__rl_aantal,.__rl_ltd{position:absolute;right:2px;bottom:0;font:600 9.5px/12px system-ui;color:#eceefb;text-shadow:0 0 3px #000,0 0 3px #000}.__rl_ltd{right:auto;left:2px;bottom:auto;top:0}.__rl_geld{margin-top:5px;color:#82849a;text-align:center}' +
      '.__rl_regel{grid-column:1/-1;overflow-wrap:anywhere}.__rl_info{min-width:0;overflow-wrap:anywhere}.__rl_noot{color:#A6B0FF}';
    document.head.appendChild(style);
    if (window.__ghk_thema) window.__ghk_thema(style);
    panel = el('div');
    panel.id = '__rl_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__rl_hdr'), close = el('span', '__rl_close', '×');
    hdr.appendChild(el('span', '', 'Ruillog'));
    hdr.appendChild(close);
    search = el('input');
    search.placeholder = 'Zoek op speler, meubel of notitie';
    tabs = el('div', '__rl_tabs');
    TABS.forEach(function(t) { const b = tabs.appendChild(el('span', '', t[1])); b.dataset.tab = t[0]; b.addEventListener('click', function() { _tab = t[0]; list.scrollTop = 0; render(); }); });
    list = el('div', '__rl_list');
    [hdr, tabs, search, list].forEach(function(e) { panel.appendChild(e); });
    document.body.appendChild(panel);
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { search.addEventListener(t, function(e) { e.stopPropagation(); }); }); // hotel hotkeys
    search.addEventListener('input', render);
    close.addEventListener('click', function() { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_rl_pos', function(e) { return e.target === close; });
  }

  window.__rl_all = load;
  window.__rl_render = function() { if (panel) render(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

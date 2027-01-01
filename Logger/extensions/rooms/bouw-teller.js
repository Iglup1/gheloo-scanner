// While you are placing furni from your inventory: a small bar above the chat line with the picture of
// the piece on your mouse and how many you have left. A click on it opens the shop at that furni, the
// cross or Ctrl+A stops building (nothing is placed, the inventory stays closed).
// It also remembers what ran out while placing: inventaris-mappen.js shows those as "Net op".
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_teller) return;
  window.__ghk_teller = true;

  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); }; // Build Mode > Opties
  const PLACE = 1258;
  const build = function() { return window.__ghk_plaatsen; };

  // ── What ran out ──
  const KEY = '__ghk_net_op', KEEP = 24 * 3600 * 1000, MAX = 10;
  let _out = [];
  try { _out = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(_out)) _out = []; } catch (_) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(_out)); } catch (_) {} }
  window.__ghk_netOp = {
    list: function() { const t = Date.now(); return _out.filter(function(x) { return t - x.t < KEEP; }); },
    drop: function(keys) { const n = _out.length; _out = _out.filter(function(x) { return keys.indexOf(x.k) === -1; }); if (_out.length !== n) save(); },
    clear: function() { _out = []; save(); }
  };

  const items = function() { return build() ? build().items() : []; };
  function find(id) { const own = window.Inventory && window.Inventory.items[id]; return own && own.placementId === id ? own : items().find(function(i) { return i.placementId === id; }) || own || null; }
  const state = function(i) { return i.classname === 'poster' ? JSON.stringify(i.stuff) : ''; }; // posters: one kind, the picture is in the state
  function furni(i) { const f = window.FurniData && window.FurniData[i.type === 'S' ? 'floor' : 'wall'][i.typeId]; return { k: i.type + i.typeId, c: f ? f.classname : '', n: f ? f.name : 'Meubel' }; }
  const _placed = new Map(); // id -> the item, from sending it until the server takes it from the inventory
  window._outgoingManipulators.push(function(raw, id) {
    if (id !== PLACE || raw.byteLength < 9) return;
    const fid = parseInt(new TextDecoder().decode(new Uint8Array(raw, 8)), 10), i = fid > 0 && find(fid);
    if (!i) return;
    if (_placed.size > 200) _placed.clear();
    _placed.set(fid, i);
  });
  window.onPacket('FurniListRemove', function(p) {
    _dirty = true;
    const i = p.parsed && _placed.get(p.parsed.itemId);
    if (!i) return;
    _placed.delete(p.parsed.itemId);
    if (!window.Inventory.loaded || items().some(function(x) { return x.typeId === i.typeId && x.type === i.type && x !== i; })) return;
    const f = furni(i);
    if (!f.c) return;
    _out = [Object.assign(f, { t: Date.now() })].concat(_out.filter(function(x) { return x.k !== f.k; })).slice(0, MAX);
    save();
  });
  ['FurniListAddOrUpdate', 'FurniList'].forEach(function(n) { window.onPacket(n, function() { _dirty = true; }); });

  const sold = function(f) { return !window.__ghk_koopbaar || window.__ghk_koopbaar(f) === true; };

  // ── The bar ──
  const style = document.createElement('style');
  style.textContent =
    '#__bt_balk{position:fixed;left:50%;bottom:66px;transform:translateX(-50%);z-index:85;display:none;align-items:stretch;max-width:480px;border-radius:10px;overflow:hidden;background:#12131a;color:#eceefb;border:1px solid #23252f;box-shadow:0 6px 20px rgba(0,0,0,.45);font:12px/15px Ubuntu,sans-serif;user-select:none}#__bt_balk.show{display:flex}' +
    '#__bt_balk button{border:0;background:transparent;color:inherit;font:inherit;cursor:pointer;transition:background-color .12s}#__bt_balk button:hover{background:#1c1e2a}' +
    '#__bt_koop{display:flex;align-items:center;gap:9px;min-width:0;height:44px;padding:0 12px 0 8px;text-align:left}#__bt_koop img{max-width:34px;max-height:34px;flex-shrink:0;image-rendering:pixelated}' +
    '#__bt_koop span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#__bt_koop small{display:block;font-size:11px;color:#82849a;overflow:hidden;text-overflow:ellipsis}' +
    '#__bt_koop b{flex-shrink:0;min-width:26px;padding:3px 7px;border-radius:7px;background:#6c7cff;color:#fff;text-align:center;font-weight:700}#__bt_koop.bezig{opacity:.6}' +
    '#__bt_opnieuw{flex-shrink:0;padding:0 11px;border-left:1px solid #23252f!important;color:#ff8f94!important;font-weight:600!important}' +
    '#__bt_stop{width:34px;flex-shrink:0;border-left:1px solid #23252f!important;font-size:13px!important}';
  (document.head || document.documentElement).appendChild(style);

  let _bar = null, _dirty = true, _id = 0, _kind = null, _none = '', _busy = '';
  function make() {
    _bar = document.createElement('div');
    _bar.id = '__bt_balk';
    _bar.innerHTML = '<button type="button" id="__bt_koop"><img alt=""><span></span><b></b></button><button type="button" id="__bt_opnieuw" title="Deze knipperen in de kamer: de server nam ze niet aan. Staat er iemand op de tegel?"></button><button type="button" id="__bt_stop" title="Stop met bouwen (Ctrl+A)">&#10005;</button>';
    const buy = _bar.firstChild;
    buy.addEventListener('click', async function() {
      buy.blur();
      const f = _kind, shop = window.__sp_mappen;
      if (!f || !shop || !sold(f) || buy.classList.contains('bezig')) return;
      buy.classList.add('bezig');
      let found = false;
      try { found = await shop.buy(f); } catch (_) {}
      buy.classList.remove('bezig');
      _none = found ? '' : f.k;
      _dirty = true;
    });
    _bar.querySelector('#__bt_opnieuw').addEventListener('click', function() { this.blur(); build().retry(); draw(); });
    _bar.lastChild.addEventListener('click', function() { build().stop(); draw(); });
    document.body.appendChild(_bar);
  }
  function draw() {
    const piece = on('teller') && build() && build().piece();
    if (!piece) { if (_id) { _id = 0; _kind = null; _none = ''; _bar.classList.remove('show'); } return; }
    const wait = build().waiting(), failed = build().failed(), path = build().path(), can = sold(_kind || { k: 'S0' }), busy = can + '/' + wait + '/' + failed + '/' + path + '/' + build().tower() + '/' + build().plan();
    if (piece.id === _id && !_dirty && busy === _busy) return;
    const i = find(piece.id) || _placed.get(piece.id);
    if (!i) return; // between two pieces: keep what is there
    if (!_bar) make();
    _id = piece.id; _dirty = false; _busy = busy; _kind = furni(i);
    const left = items().filter(function(x) { return x.typeId === i.typeId && x.type === i.type && state(x) === state(i) && !build().pending(x.placementId); }).length;
    const e = window.RoomEngine, img = _bar.querySelector('img'), text = _bar.querySelector('span'), small = document.createElement('small');
    let icon = '';
    try { icon = i.type === 'S' ? e.getFurnitureFloorIconUrl(i.typeId) : e.getFurnitureWallIconUrl(i.typeId, i.stuff && i.stuff.data && i.stuff.data.state); } catch (_) {}
    if (img.getAttribute('src') !== icon) img.src = icon;
    const tower = build().tower(), plan = build().plan();
    small.textContent = build().finishing() ? 'Nog ' + wait + ' te plaatsen, kruisje = weggooien' : plan > 0 ? plan + Math.max(0, path) + (plan + path === 1 ? ' stuk' : ' stuks') + (path >= 0 ? ': laat Shift los en klik' : ': klik om te plaatsen, Esc = weg') : tower > 0 ? 'Toren van ' + tower + ', laat los om te plaatsen' : path >= 0 ? 'Pad: ' + path + (path === 1 ? ' stuk' : ' stuks') + ' erbij, klik om te plaatsen' : _none === _kind.k ? 'Nu niet te koop in de shop' : wait > 2 ? 'Nog ' + wait + ' onderweg' : (!left ? 'Op! ' : left > 1 ? '' : 'Laatste! ') + (can ? 'Klik om bij te kopen' : 'Niet in de shop');
    text.textContent = _kind.n;
    text.appendChild(small);
    _bar.querySelector('b').textContent = '×' + left;
    _bar.firstChild.title = (left ? 'Nog ' + left + ' over, ' + (left === 1 ? 'de laatste zit' : 'de volgende zit') + ' aan je muis' : 'Alles geplaatst') + (can ? '\nKlik: opent de shop bij ' + _kind.n : '') + (window.__ghk_build && !window.__ghk_build.live() ? '' : window.__ghk_invoer.tekst('\nCtrl + slepen: inkleuren\nShift + slepen: een pad\nCtrl + Shift + slepen: een rechthoek\nDaarna loslaten en klikken\nAlt + omhoog slepen: een toren'));
    const again = _bar.querySelector('#__bt_opnieuw');
    again.style.display = failed ? '' : 'none';
    again.textContent = failed + ' niet geplaatst: opnieuw';
    _bar.classList.add('show');
  }
  setInterval(draw, 80);

  // ── Ctrl+A: stop building ──
  window.addEventListener('keydown', function(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'a' || !on('toetsen') || !build() || !build().busy()) return;
    const el = e.composedPath()[0], typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName || ''));
    // The chat line is nearly always the active field: empty means you are not typing
    if (typing && (el.value !== '' || !el.closest('.nitro-room-chatinput-component, [class*=chat-input]'))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    build().stop();
    draw();
  }, true);
})();

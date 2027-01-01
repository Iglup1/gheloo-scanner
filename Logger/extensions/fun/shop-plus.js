(function() {
  if (window.__ghk_uit && window.__ghk_uit('shopplus')) return; // hidden in the menu = off
  if (window.__sp_open) return;

  // Shop extras: favourite furni, favourite categories, purchases that stay after a new login (the
  // hotel's own "Recente Aankopen" starts empty every time) and earlier searches.
  // Everything stays in this browser: { furni: [{k: 'S12', c: classname, n: name}],
  // cat: [[tab, category, ...]], koop: [{k, c, n, a: amount, t: time, p: price text}], zoek: [text],
  // map: [{ n: folder name, f: [furni] }] }.
  const KEY = '__ghk_shop', MAX_BUYS = 300, MAX_SEARCHES = 15, MAX_FOLDER = 1000;
  const POINTS = { 0: 'duckets', 102: 'Sterren', 103: 'Bel-Credits' };

  // Every player has a list of their own in this browser: KEY_name. Before, there was one for all accounts (KEY):
  // the first player that comes along gets that one; it stays where it is as a copy.
  function mine() {
    const name = window._selfName;
    if (!name) return '';
    const key = KEY + '_' + name.toLowerCase();
    try {
      if (localStorage.getItem(key) === null && localStorage.getItem(KEY) !== null && !localStorage.getItem(KEY + 'Van')) {
        localStorage.setItem(key, localStorage.getItem(KEY));
        localStorage.setItem(KEY + 'Van', name);
      }
    } catch (_) {}
    return key;
  }
  function read(key) {
    let d;
    try { d = JSON.parse(key && localStorage.getItem(key) || '{}'); } catch (_) {}
    d = d || {};
    ['furni', 'cat', 'koop', 'zoek', 'map'].forEach(function(k) { if (!Array.isArray(d[k])) d[k] = []; });
    return d;
  }
  function load() { return read(mine()); }
  function change(fn) {
    const key = mine();
    if (!key) return;
    const d = read(key);
    fn(d);
    d.wie = window._selfName;
    try { localStorage.setItem(key, JSON.stringify(d)); } catch (e) { console.warn('[Shop+] opslaan mislukt:', e); }
  }

  // ── Purchases ──
  let _sent = []; // purchases on their way: amount
  window.onPacket('PurchaseFromCatalog', function(p) { if (p.parsed) _sent.push({ offer: p.parsed.offerId, n: Math.max(1, p.parsed.amount), t: Date.now() }); });
  ['PurchaseError', 'PurchaseNotAllowed', 'NotEnoughBalance', 'LimitedEditionSoldOut'].forEach(function(n) { window.onPacket(n, function() { _sent.shift(); }); });
  window.onPacket('PurchaseOK', function(p) {
    _sent = _sent.filter(function(s) { return Date.now() - s.t < 10000; });
    const at = p.parsed ? _sent.findIndex(function(s) { return s.offer === p.parsed.offerId; }) : -1;
    if (at === -1) return; // a present for someone else
    const n = _sent.splice(at, 1)[0].n, o = p.parsed;
    const furni = o.products.filter(function(x) { return x.type === 'S' || x.type === 'I'; });
    if (!furni.length) return;
    // meubelnotities.js counts on this: bought copies come first in the order
    window.dispatchEvent(new CustomEvent('ghk-gekocht', { detail: { products: furni.map(function(x) { return { key: x.type + x.typeId, amount: x.amount * n }; }) } }));
    const price = [o.credits ? o.credits + ' credits' : '', o.points ? o.points + ' ' + (POINTS[o.pointsType] || 'punten') : ''].filter(Boolean).join(' + ');
    change(function(d) {
      furni.forEach(function(x) {
        const f = window.FurniData[x.type === 'S' ? 'floor' : 'wall'][x.typeId], k = x.type + x.typeId;
        const old = d.koop.findIndex(function(b) { return b.k === k; });
        const a = (old === -1 ? 0 : d.koop.splice(old, 1)[0].a) + x.amount * n;
        d.koop.unshift({ k: k, c: f ? f.classname : o.name, n: f ? f.name : o.name, a: a, t: Date.now(), p: price });
      });
      d.koop.length = Math.min(d.koop.length, MAX_BUYS);
    });
    if (_tab === 'koop') draw();
  });

  // ── The hotel's shop window ──
  function shop() { return document.querySelector('.nitro-catalog'); }
  // React keeps two versions of everything and an element may point to the old one (the furni of the page before).
  // The new one is the one with the element's own props; a parent is new when it has that one as a child.
  function props(el, test) {
    const keys = Object.keys(el), k = keys.find(function(k) { return k.indexOf('__reactFiber') === 0; }), own = keys.find(function(k) { return k.indexOf('__reactProps') === 0; });
    let f = k && el[k];
    if (f && own && f.memoizedProps !== el[own] && f.alternate && f.alternate.memoizedProps === el[own]) f = f.alternate;
    const has = function(p, x) { for (let c = p.child; c; c = c.sibling) if (c === x) return true; return false; };
    for (let i = 0; f && i < 14; i++) {
      if (f.memoizedProps && test(f.memoizedProps)) return f.memoizedProps;
      const p = f.return;
      f = p && p.alternate && !has(p, f) && has(p.alternate, f) ? p.alternate : p;
    }
    return null;
  }
  const wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  async function until(fn, step, most) { for (let t = Date.now(); Date.now() - t < (most || 4000);) { const v = fn(); if (v) return v; await wait(step || 100); } return null; }
  function tiles() {
    return Array.from(shop().querySelectorAll('.g-col-8 .layout-grid-item')).map(function(el) {
      const p = props(el, function(p) { return p.offer; }), x = p && p.offer.product, f = x && x._furnitureData;
      return f ? { el: el, active: !!p.itemActive, k: f._type.toUpperCase() + f._id, c: f._fullName, n: f._localizedName } : null;
    }).filter(Boolean);
  }
  // The furni in the preview
  function current() {
    const box = shop() && shop().querySelector('.room-preview-container');
    if (!box) return null;
    const name = box.parentElement.querySelector('.fw-bold');
    const all = tiles(), named = all.filter(function(t) { return name && t.n === name.textContent.trim(); });
    return named.find(function(t) { return t.active; }) || named[0] || null;
  }
  function rows() {
    return Array.from(shop().querySelectorAll('.nitro-catalog-navigation-grid-container .layout-grid-item')).map(function(el) {
      const p = props(el, function(p) { return p.node; });
      return p ? { el: el, node: p.node } : null;
    }).filter(Boolean);
  }
  function tabs() { return Array.from(shop().querySelectorAll('.menu > .btn')); }
  // Path of the open category, e.g. ['Catalogus', 'Meubi Shop', 'Kleden']
  function category() {
    const on = rows().filter(function(r) { return r.node.isActive; }).sort(function(a, b) { return b.node.depth - a.node.depth; })[0];
    const tab = tabs().find(function(t) { return t.classList.contains('active'); });
    if (!on || !tab) return null;
    const path = [];
    for (let n = on.node; n && n.depth > 1; n = n.parent) path.unshift(n.localization);
    return [tab.textContent.trim()].concat(path);
  }
  // The icon number of a category in the shop's menu, looked up by its path
  let _root = null;
  // A search lists copies of the categories: those are not the hotel's own, so keep the ones from before
  function findRoot() {
    const r = rows()[0], typed = field();
    if (!r || _root && typed && typed.value) return;
    for (_root = r.node; _root.parent;) _root = _root.parent;
  }
  function categoryIcon(path) {
    findRoot();
    let n = _root;
    path.forEach(function(name) { n = n && n.children.find(function(c) { return c.localization === name; }); });
    return n && n.iconId > 0 ? n.iconId : 0;
  }
  // The hotel's own "open the page with this name": one step, instead of a page from the server for every folder on the way.
  // Names are not always unique, so the page gets a name of its own while the hotel looks it up.
  function straight(node) {
    try {
      const icon = document.querySelector('.icon-catalog');
      let f = icon[Object.keys(icon).find(function(k) { return k.indexOf('__reactFiber') === 0; })];
      while (f.return) f = f.return;
      const todo = [f.stateNode.current];
      while (todo.length) {
        f = todo.pop();
        let h = f.tag === 0 || f.tag === 11 || f.tag === 15 ? f.memoizedState : null;
        for (; h && typeof h === 'object' && 'next' in h; h = h.next) {
          const s = h.memoizedState;
          if (!s || !s.create || !s.deps || !/eventUrlPrefix:\s*["']catalog\//.test(String(s.create))) continue;
          const go = s.deps.find(function(d) { return typeof d === 'function' && /requestByName/.test(String(d)); });
          if (!go) return false;
          const name = node._pageName;
          if (node.isOpen) node.close(); // the hotel folds a folder that is open already; now it opens it
          node._pageName = '__ghk_naar';
          try { go('__ghk_naar'); } finally { node._pageName = name; }
          return node.isActive === true;
        }
        if (f.sibling) todo.push(f.sibling);
        if (f.child) todo.push(f.child);
      }
    } catch (_) {}
    return false;
  }
  function nodeOf(path) {
    findRoot();
    let n = _root;
    path.forEach(function(name) { n = n && (n.children || []).find(function(c) { return c.localization === name && c.isVisible !== false; }); });
    return n && n !== _root ? n : null;
  }
  function showRow(node) {
    setTimeout(function() { const r = shop() && rows().find(function(r) { return r.node === node; }); if (r) r.el.scrollIntoView({ block: 'nearest' }); }, 60);
  }
  async function openCategory(path, node, again) {
    close();
    _turn++;
    _hold = null;
    node = node || nodeOf(path);
    // Open already, and not covered by a search: opening it again would load it again
    if (!again && node && node.isActive && !node.children.some(function(c) { return c.isActive; }) && !(field() || {}).value) return;
    if (node && (field() || {}).value) type(''); // else the search comes back over the page
    if (node && straight(node)) { showRow(node); return; }
    const tab = tabs().find(function(t) { return t.textContent.trim() === path[0]; });
    if (!tab) return;
    tab.click();
    let depth = 2;
    for (const name of path.slice(1)) {
      const row = await until(function() { return rows().find(function(r) { return r.node.depth === depth && r.node.localization === name && (depth === 2 || r.node.parent.localization === path[depth - 2]); }); });
      if (!row) return;
      if (!(row.node.isOpen && row.node.isActive)) row.el.click();
      row.el.scrollIntoView({ block: 'nearest' });
      await wait(150);
      depth++;
    }
  }
  // The category that sells this furni, or null when that is not known
  function nodeFor(f) {
    const o = window.__ghk_offersFor && window.__ghk_offersFor([f]).get(f.k), own = window.__ghk_koopPagina && window.__ghk_koopPagina(f);
    findRoot();
    // The tab with hidden pages (verborgen.js) only when no normal page sells it
    const secret = function(n) { return /^ghk_verborgen/.test(n._pageName || ''); };
    const find = function(n, id, all) { if (!all && secret(n)) return null; if (n.pageId === id && n.isVisible !== false && n !== _root) return n; for (const c of n.children || []) { const x = find(c, id, all); if (x) return x; } return null; };
    return _root && (own && find(_root, own) || o && (find(_root, o.pageId) || !own && find(_root, o.pageId, true))) || null;
  }
  // Opens that category with the furni chosen; not found there: by its name
  let _hold = null; // { k, till }: a late answer from the server about the furni before must not take its place
  function hold() {
    if (!_hold) return;
    if (Date.now() > _hold.till) { _hold = null; return; }
    const t = tiles().find(function(t) { return t.k === _hold.k; });
    if (t && !t.active) press(t.el);
  }
  window.addEventListener('mousedown', function(e) { if (e.isTrusted) _hold = null; }, true);
  let _want = ''; // the furni to choose as soon as its page is there (pickFirst)
  async function toCategory(f, tile) {
    const node = nodeFor(f);
    if (!node) return pick(f, tile);
    const path = [];
    for (let n = node; n && n !== _root; n = n.parent) path.unshift(n.localization);
    _want = f.k;
    let t = null, turn = 0;
    for (let i = 0; !t && i < 3; i++) { // a page that does not come is asked for again
      const going = openCategory(path, node, i > 0);
      turn = _turn;
      await going;
      t = await until(function() { return _turn !== turn || tiles().find(function(t) { return t.k === f.k; }); }, 25, i ? 1500 : 900);
    }
    if (_want === f.k) _want = '';
    if (!t || !t.el) return !!t; // true: something else was chosen meanwhile
    t.el.scrollIntoView({ block: 'nearest' });
    if (!t.active) press(t.el);
    _hold = { k: f.k, till: Date.now() + 2500 };
    return true;
  }
  function press(el) { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true })); }
  let _turn = 0; // the last thing chosen wins
  let _pages = 0;
  window.onPacket('CatalogPage', function() { _pages++; }); // no fade on a new page: fading redraws its text and that looks like jumping
  function type(text) {
    const input = field();
    _own = true;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    _own = false;
  }
  function field() { return shop().querySelector('.g-col-4 input.form-control'); }
  // `keep`: the list you clicked in stays until the furni is there; resolves to false if the shop has none
  async function search(text, key, keep) {
    if (!keep) close();
    const turn = ++_turn, input = field();
    if (!input) return false;
    const tab = tabs()[0]; // the search looks through the first tab's furni
    if (key && tab && !tab.classList.contains('active')) {
      const seen = _pages;
      tab.click();
      for (let i = 0; i < 24 && _pages === seen; i++) await wait(25); // its page must not arrive after the search
      if (_turn !== turn) return true;
    }
    // The shop searches by itself 0.3 s after typing; its button before that only empties the field
    type(text);
    if (!key) return true;
    await wait(380); // a tile that is there sooner belongs to the page before the search
    const chosen = function() {
      const box = shop() && shop().querySelector('.room-preview-container'), name = box && box.parentElement.querySelector('.fw-bold');
      return _turn !== turn || (name && name.textContent.trim() === text);
    };
    for (let i = 0; i < 5 && !chosen(); i++) {
      const tile = await until(function() { return _turn !== turn || tiles().find(function(t) { return t.k === key; }); });
      if (!tile) return false;
      if (!tile.el) return true;
      tile.el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); // once: every press asks the server for the price again
      for (let k = 0; k < 20 && !chosen(); k++) await wait(50);
    }
    if (keep && _turn === turn) close();
    return true;
  }

  // ── Earlier searches ──
  let _own = false;
  function remember() {
    const input = field(), text = input && input.value.trim();
    if (_own || !text || text.length < 2) return;
    change(function(d) {
      d.zoek = [text].concat(d.zoek.filter(function(z) { return text.toLowerCase().indexOf(z.toLowerCase()) !== 0; })).slice(0, MAX_SEARCHES);
    });
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  let menu = null;
  function hideMenu() { if (menu) menu.remove(); menu = null; }
  function showMenu() {
    hideMenu();
    const input = field(), typed = input.value.trim().toLowerCase();
    const list = load().zoek.filter(function(z) { return z.toLowerCase().indexOf(typed) !== -1 && z.toLowerCase() !== typed; });
    if (!list.length) return;
    menu = el('div', '__sp_menu');
    list.forEach(function(z) {
      const row = el('div', '__sp_zoek'), x = el('span', '__sp_x', '×');
      row.appendChild(el('span', '', z));
      x.title = 'Vergeten';
      row.appendChild(x);
      // mousedown: before the field loses focus
      row.addEventListener('mousedown', function(e) {
        e.preventDefault();
        if (e.target === x) { change(function(d) { d.zoek = d.zoek.filter(function(y) { return y !== z; }); }); showMenu(); return; }
        hideMenu(); input.blur(); search(z);
      });
      menu.appendChild(row);
    });
    input.parentElement.appendChild(menu);
  }

  // ── Favorites / purchases, over the right side of the shop ──
  let _tab = null, page = null, _folder = null, _sure = false; // _folder: name of the open folder
  function close() {
    _tab = null;
    const old = page;
    page = null;
    if (old) { old.classList.add('weg'); setTimeout(function() { old.remove(); }, 150); }
    mark();
  }
  function open(tab) { _turn++; if (_tab === tab) { close(); return; } _tab = tab; _folder = null; draw(); }
  function icon(c) {
    const i = el('img');
    i.src = 'https://images.leet.city/library/hof_furni/icons/' + c.replace(/\*/g, '_') + '_icon.png';
    i.loading = 'lazy';
    return i;
  }
  async function pick(f, tile) {
    page.querySelectorAll('.bezig').forEach(function(t) { t.classList.remove('bezig'); });
    tile.classList.add('bezig');
    const found = await search(f.n, f.k, true);
    tile.classList.remove('bezig');
    if (!found) { tile.classList.add('niet'); tile.title = f.n + '\nNu niet te koop in de shop'; }
  }
  function draw() {
    const col = shop() && shop().querySelector('.g-col-8');
    if (!col) return;
    hideFolderMenu();
    const top = page ? page.scrollTop : 0, d = load();
    const fresh = !page;
    if (page) page.remove();
    page = el('div', '__sp_page' + (fresh ? ' in' : ''));
    // `pickList`: finds this list in the saved data; with it you can fill in amounts and buy
    const grid = function(list, empty, onRemove, pickList) {
      if (!list.length) { page.appendChild(el('div', '__sp_leeg', empty)); return; }
      const g = el('div', '__sp_grid' + (pickList ? ' koop' : '')), bar = pickList && buyBar(list, pickList);
      list.forEach(function(f) {
        const t = el('div', '__sp_tile'), x = el('span', '__sp_x', '×');
        t.title = f.n + (f.t ? '\n' + f.a + '× gekocht, laatst ' + new Date(f.t).toLocaleDateString('nl-BE') + (f.p ? '\n' + f.p : '') : '') + (pickList ? '\nKlik: wel of niet mee kopen\nDubbelklik: naar de categorie in de shop' : '\nKlik: naar de categorie in de shop');
        t.appendChild(icon(f.c));
        t.appendChild(el('span', '__sp_naam', f.n));
        if (f.a > 1) t.appendChild(el('span', '__sp_aantal', f.a > 999 ? '999+' : f.a));
        x.title = 'Weghalen';
        t.appendChild(x);
        t.addEventListener('click', function(e) { if (e.target === x) { onRemove(f); draw(); mark(); } else if (e.target.closest('.__sp_tel')) return; else if (bar) bar.flip(f); else toCategory(f, t); });
        if (bar) t.addEventListener('dblclick', function(e) { if (e.target !== x && !e.target.closest('.__sp_tel')) toCategory(f, t); });
        if (bar) t.appendChild(bar.counter(f, t));
        g.appendChild(t);
      });
      page.appendChild(g);
      if (bar) page.appendChild(bar.el);
    };
    if (_tab === 'koop') {
      page.appendChild(el('div', '__sp_kop', 'Recent gekocht'));
      grid(d.koop, 'Nog niets gekocht. Vanaf nu blijft elke aankoop hier staan.', function(f) { change(function(d) { d.koop = d.koop.filter(function(b) { return b.k !== f.k; }); }); });
    } else if (_tab === 'map') {
      drawFolders(d, grid);
    } else {
      page.appendChild(el('div', '__sp_kop', 'Favoriete categorieën'));
      if (!d.cat.length) page.appendChild(el('div', '__sp_leeg', 'Open een categorie en klik op de ster naast de titel.'));
      d.cat.forEach(function(c) {
        const row = el('div', '__sp_cat'), x = el('span', '__sp_x', '×'), logo = categoryIcon(c);
        if (logo) { const i = el('img', '__sp_logo'); i.src = 'https://images.leet.city/c_images/catalogue/icon_' + logo + '.png'; i.onerror = function() { i.style.visibility = 'hidden'; }; row.appendChild(i); }
        row.appendChild(el('span', '', c[c.length - 1]));
        if (c.length > 2) row.appendChild(el('span', '__sp_pad', c.slice(1, -1).join(' › ')));
        x.title = 'Weghalen';
        row.appendChild(x);
        row.addEventListener('click', function(e) { if (e.target === x) { toggleCat(c); draw(); } else openCategory(c); });
        page.appendChild(row);
      });
      page.appendChild(el('div', '__sp_kop', 'Favoriete meubels'));
      grid(d.furni, 'Kies een meubel en klik op de ster bij het voorbeeld.', function(f) { toggleFurni(f); }, function(d) { return d.furni; });
    }
    col.appendChild(page);
    page.scrollTop = top;
    mark();
  }
  // ── Folders ──
  const FOLDER = '<svg viewBox="0 0 20 18" width="19" height="17" fill="currentColor"><path d="M2 3a2 2 0 012-2h3.6l2 2.4H16a2 2 0 012 2V14a2 2 0 01-2 2H4a2 2 0 01-2-2z"/></svg>';
  // The little folder in its own colour (chosen in the inventory)
  function folderMark(m) { const s = el('span', '__sp_mapje'); s.innerHTML = FOLDER; if (m.kl) s.style.color = m.kl; return s; }
  function folder(d, name) { return d.map.find(function(m) { return m.n === name; }); }
  function newFolder(name) {
    name = name.trim().slice(0, 40);
    if (!name) return '';
    change(function(d) { const m = folder(d, name); if (!m) d.map.unshift({ n: name, f: [] }); else delete m.a; }); // a: in the archive
    return name;
  }
  function archive(name, on) { change(function(d) { const m = folder(d, name); if (m) { if (on) m.a = 1; else delete m.a; } }); }
  function addTo(name, list) {
    let added = 0;
    change(function(d) {
      const m = folder(d, name);
      if (!m) return;
      const have = new Set(m.f.map(function(x) { return x.k; }));
      list.forEach(function(x) {
        if (have.has(x.k) || m.f.length >= MAX_FOLDER) return;
        have.add(x.k);
        m.f.push({ k: x.k, c: x.c, n: x.n });
        added++;
      });
    });
    return added;
  }
  function removeFrom(name, k) { change(function(d) { const m = folder(d, name); if (m) m.f = m.f.filter(function(x) { return x.k !== k; }); }); }
  // Every kind of furni in the room you are in, once, by name
  function roomFurni() {
    const kinds = {};
    [['S', window.Room.floorItems, window.FurniData.floor], ['I', window.Room.wallItems, window.FurniData.wall]].forEach(function(p) {
      Object.values(p[1] || {}).forEach(function(i) {
        const f = p[2][i.typeId];
        if (f) kinds[p[0] + i.typeId] = { k: p[0] + i.typeId, c: f.classname, n: f.name };
      });
    });
    return Object.values(kinds).sort(function(a, b) { return a.n.localeCompare(b.n); });
  }
  function textField(placeholder, value, onDone) {
    const i = el('input', '__sp_veld');
    i.placeholder = placeholder;
    i.value = value;
    i.maxLength = 40;
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { i.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') onDone(i.value); }); }); // hotel hotkeys
    return i;
  }
  function button(text, onClick) { const b = el('span', '__sp_knop', text); b.addEventListener('click', onClick); return b; }
  function drawFolders(d, grid) {
    const m = _folder && folder(d, _folder);
    if (!m) {
      _folder = null;
      page.appendChild(el('div', '__sp_kop', 'Mappen'));
      const make = function(v) { const n = newFolder(v); if (n) { _folder = n; draw(); } };
      const row = el('div', '__sp_rij'), input = textField('Naam van een nieuwe map', '', make);
      row.appendChild(input);
      row.appendChild(button('Maak', function() { make(input.value); }));
      page.appendChild(row);
      const old = d.map.filter(function(x) { return x.a; });
      d.map.filter(function(x) { return !x.a; }).concat(old).forEach(function(x) {
        if (x === old[0]) page.appendChild(el('div', '__sp_kop', 'Archief'));
        const r = el('div', '__sp_cat');
        const title = el('span', '', x.n);
        title.prepend(folderMark(x));
        r.appendChild(title);
        r.appendChild(el('span', '__sp_pad', x.f.length + (x.f.length === 1 ? ' meubel' : ' meubels')));
        if (x.a) {
          r.style.opacity = '.65';
          r.title = 'Klik om de map terug te zetten';
          r.appendChild(el('span', '__sp_pad', '\u21a9 Terugzetten'));
        }
        r.addEventListener('click', function() { if (x.a) archive(x.n, false); else _folder = x.n; draw(); });
        page.appendChild(r);
      });
      if (!d.map.length) page.appendChild(el('div', '__sp_leeg', 'Nog geen mappen. Maak er bijvoorbeeld een per kamer die je bouwt.'));
      return;
    }
    const head = el('div', '__sp_rij'), back = button('‹', function() { _folder = null; draw(); });
    back.title = 'Alle mappen';
    head.appendChild(back);
    const name = textField('Naam', m.n, function() { name.blur(); });
    name.classList.add('titel');
    name.title = 'Klik om de naam te wijzigen';
    name.addEventListener('change', function() {
      const n = name.value.trim();
      if (n && !folder(load(), n)) { change(function(d) { const x = folder(d, m.n); if (x) x.n = n; }); _folder = n; }
      draw();
    });
    head.appendChild(name);
    const away = button('Archiveer', function() { archive(m.n, true); _folder = null; draw(); });
    away.title = 'Map opbergen, je kan hem altijd terugzetten';
    head.appendChild(away);
    const del = button(_sure ? 'Zeker?' : 'Wis map', function() {
      if (!_sure) { _sure = true; draw(); setTimeout(function() { if (_sure) { _sure = false; if (_tab === 'map') draw(); } }, 3000); return; }
      _sure = false;
      change(function(d) { d.map = d.map.filter(function(x) { return x.n !== m.n; }); });
      _folder = null;
      draw();
    });
    if (_sure) del.classList.add('gevaar');
    head.appendChild(del);
    page.appendChild(head);
    const list = window.Room && window.Room.id ? roomFurni() : [];
    const have = new Set(m.f.map(function(x) { return x.k; })), fresh = list.filter(function(x) { return !have.has(x.k); });
    if (fresh.length) {
      const b = button('+ Alle meubels van deze kamer (' + fresh.length + ')', function() { addTo(m.n, fresh); draw(); });
      b.classList.add('breed');
      page.appendChild(b);
    }
    grid(m.f, 'Leeg. Kies een meubel in de shop en klik op het mapje bij het voorbeeld.', function(f) { removeFrom(m.n, f.k); }, function(d) { const x = folder(d, m.n); return x ? x.f : []; });
  }
  // ── Buying a whole list: an amount at every furni, one button for all of it ──
  let _times = 1; // "Alles ×": so many of each
  let _buying = null; // { stop, text } while a list is being bought
  function money(offers) { // [[offer, amount]] → '12 credits + 5 Sterren'
    const sum = new Map();
    const add = function(name, n) { if (n) sum.set(name, (sum.get(name) || 0) + n); };
    offers.forEach(function(p) { add('credits', (p[0].credits || 0) * p[1]); add(POINTS[p[0].pointType] || 'punten', (p[0].points || 0) * p[1]); });
    return Array.from(sum).map(function(s) { return s[1].toLocaleString('nl-NL') + ' ' + s[0]; }).join(' + ') || 'gratis';
  }
  function buyBar(list, pickList) {
    const offers = window.__ghk_offersFor && window.__ghk_freshPages ? window.__ghk_offersFor(list) : new Map();
    const box = el('div', '__sp_kassa'), text = el('span', '__sp_som'), all = el('span', '__sp_knop __sp_alles', 'Alles ×'), times = el('input'), none = button('Leeg', function() { setAll(0); });
    const buy = button('Koop', go), inputs = new Map();
    buy.classList.add('groen');
    [text, all, none, buy].forEach(function(e) { box.appendChild(e); });
    all.title = 'Alles kiezen, zoveel van elk\nEen ander getal geldt meteen voor wat gekozen is';
    all.appendChild(times);
    all.addEventListener('click', function(e) { if (e.target !== times) setAll(_times); });
    times.type = 'text'; times.inputMode = 'numeric'; times.maxLength = 4; times.value = _times;
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { times.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') { times.blur(); if (!chosen().length) setAll(_times); } }); }); // hotel hotkeys
    times.addEventListener('focus', function() { times.select(); });
    times.addEventListener('input', function() {
      const n = parseInt(times.value.replace(/\D/g, ''), 10);
      if (_buying || !(n > 0)) return;
      _times = n; sure = false;
      list.forEach(function(f) { if (f.q > 0) f.q = n; });
      save(); show();
    });
    times.addEventListener('blur', function() { times.value = _times; });
    let sure = false;
    const chosen = function() { return list.filter(function(f) { return f.q > 0 && offers.has(f.k); }); };
    const save = function() { change(function(d) { pickList(d).forEach(function(x) { const f = list.find(function(y) { return y.k === x.k; }); if (f) { if (f.q > 0) x.q = f.q; else delete x.q; } }); }); };
    function flip(f) { if (_buying || !offers.has(f.k)) return; f.q = f.q > 0 ? 0 : _times; sure = false; save(); show(); }
    function setAll(n) { if (_buying) return; sure = false; list.forEach(function(f) { if (offers.has(f.k)) f.q = n; }); save(); show(); }
    function show(message) {
      inputs.forEach(function(i, f) { if (document.activeElement !== i) i.value = f.q || 0; i.closest('.__sp_tile').classList.toggle('gekozen', f.q > 0); });
      const c = chosen(), n = c.reduce(function(a, f) { return a + f.q; }, 0);
      text.textContent = _buying ? _buying.text : message || (n ? n + (n === 1 ? ' meubel, ' : ' meubels, ') + money(c.map(function(f) { return [offers.get(f.k), f.q]; })) : 'Kies aantallen om te kopen');
      buy.textContent = _buying ? 'Stop' : sure ? 'Zeker?' : 'Koop';
      buy.classList.toggle('uit', !_buying && !n);
      [all, none].forEach(function(b) { b.style.display = _buying ? 'none' : ''; });
    }
    async function go() {
      if (_buying) { _buying.stop = true; if (window.__ghk_shopStop) window.__ghk_shopStop(); return; }
      const c = chosen();
      if (!c.length) return;
      const step = function(t) { _buying.text = t; show(); };
      if (!sure) { // first the prices of this moment, then ask
        _buying = { stop: false, text: '' };
        step('Prijzen nakijken…');
        const pages = Array.from(new Set(c.map(function(f) { return offers.get(f.k).pageId; })));
        const got = await window.__ghk_freshPages(pages), now = window.__ghk_offersFor(c);
        c.forEach(function(f) { const o = now.get(f.k); if (o && got.has(o.pageId)) offers.set(f.k, o); else { offers.delete(f.k); lock(f); } });
        const stopped = _buying.stop, gone = c.filter(function(f) { return !offers.has(f.k); }).length;
        _buying = null;
        if (stopped || !chosen().length) { show(gone ? 'Nu niet te koop' : ''); return; }
        sure = true;
        show();
        if (gone) text.textContent += ' (' + gone + ' nu niet te koop)';
        setTimeout(function() { if (sure) { sure = false; show(); } }, 6000);
        return;
      }
      sure = false;
      _buying = { stop: false, text: '' };
      const total = c.reduce(function(a, f) { return a + f.q; }, 0);
      let done = 0, why = '';
      for (const f of c) {
        if (_buying.stop) break;
        step(done + ' van ' + total + ' gekocht: ' + f.n);
        const o = offers.get(f.k), r = await window.__ghk_shopBuy(o.pageId, o.offerId, f.q);
        done += r.bought;
        f.q = Math.max(0, f.q - r.bought);
        save();
        if (r.error && !_buying.stop) { why = f.n + ': ' + r.error.replace(/^Gestopt na [^:]*: /, ''); if (/saldo/.test(r.error)) break; }
      }
      _buying = null;
      show(done + ' van ' + total + ' gekocht' + (why ? '. ' + why : ''));
    }
    const lock = function(f) { const i = inputs.get(f); if (i) { i.closest('.__sp_tel').replaceWith(el('span', '__sp_nietkoop', 'Niet te koop')); inputs.delete(f); } };
    const counter = function(f, tile) {
      const o = offers.get(f.k);
      if (!o) return el("span", "__sp_nietkoop", /\(LTD\)/.test(f.n) ? "LTD" : "Niet te koop");
      tile.title += '\n' + money([[o, 1]]);
      const row = el('div', '__sp_tel'), i = el('input');
      const set = function(n) { if (_buying) return; f.q = Math.max(0, Math.min(9999, n || 0)); sure = false; save(); show(); };
      i.type = 'text'; i.inputMode = 'numeric'; i.maxLength = 4;
      ['keydown', 'keyup', 'keypress'].forEach(function(t) { i.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') i.blur(); }); }); // hotel hotkeys
      i.addEventListener('focus', function() { i.select(); });
      i.addEventListener('input', function() { set(parseInt(i.value.replace(/\D/g, ''), 10)); });
      i.addEventListener('blur', function() { setTimeout(show, 0); });
      row.appendChild(button('−', function() { set((f.q || 0) - 1); }));
      row.appendChild(i);
      row.appendChild(button('+', function() { set((f.q || 0) + 1); }));
      inputs.set(f, i);
      return row;
    };
    setTimeout(show, 0);
    return { el: box, counter: counter, flip: flip };
  }
  // ── Presents ──
  // A furni from the search is sent with page -1, which the server refuses: fill in its real page
  let _wrapping = false; // the client only opens the present window once it got the wrapping list
  window.onPacket('GiftWrappingConfiguration', function() { _wrapping = true; });
  let _giftId = null;
  const _outId = function(name) { for (const id in window.PKT.OUT) if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return +id; return null; };
  window._outgoingManipulators.push(function(raw, id) {
    if (_giftId === null) _giftId = _outId('PurchaseFromCatalogAsGift');
    if (id !== _giftId || raw.byteLength < 14) return;
    const v = new DataView(raw);
    if (v.getInt32(6) !== -1) return;
    const page = window.__ghk_offerPage && window.__ghk_offerPage(v.getInt32(10));
    if (!page) return;
    const copy = raw.slice(0);
    new DataView(copy).setInt32(6, page);
    return { buffer: copy };
  });
  document.addEventListener('click', function(e) {
    const b = e.target.closest && e.target.closest('.nitro-catalog .btn');
    if (_wrapping || !b || b.textContent.trim() !== 'Cadeau') return;
    window.sendPacket('OUT', _outId('GetGiftWrappingConfiguration'), '');
    until(function() { return _wrapping; }).then(function(ok) { if (ok) setTimeout(function() { if (b.isConnected && !document.querySelector('.nitro-catalog-gift')) b.click(); }, 100); });
  }, true);
  // Menu at the preview: in which folders is this furni?
  let folderMenu = null, menuAt = 0;
  function hideFolderMenu() { if (folderMenu) folderMenu.remove(); folderMenu = null; }
  document.addEventListener('mousedown', function(e) { if (folderMenu && !folderMenu.contains(e.target) && !e.target.closest('.__sp_sm')) hideFolderMenu(); }, true);
  function showFolderMenu(f, at) {
    hideFolderMenu();
    folderMenu = el('div', '__sp_menu map');
    ['mousedown', 'click'].forEach(function(t) { folderMenu.addEventListener(t, function(e) { e.stopPropagation(); }); });
    load().map.filter(function(m) { return !m.a; }).forEach(function(m) {
      const on = m.f.some(function(x) { return x.k === f.k; }), row = el('div', '__sp_zoek', (on ? '✓ ' : '') + m.n);
      row.prepend(folderMark(m));
      row.addEventListener('click', function() { if (on) removeFrom(m.n, f.k); else addTo(m.n, [f]); showFolderMenu(f, at); mark(); });
      folderMenu.appendChild(row);
    });
    folderMenu.appendChild(textField('Nieuwe map + Enter', '', function(v) { const n = newFolder(v); if (n) { addTo(n, [f]); showFolderMenu(f, at); mark(); } }));
    at.appendChild(folderMenu);
  }
  // For inventaris-mappen.js: the same folders
  window.__sp_mappen = {
    list: function() { return load().map.filter(function(m) { return !m.a; }); },
    archived: function() { return load().map.filter(function(m) { return m.a; }); },
    archive: archive,
    order: function(names) { change(function(d) { const at = function(m) { const i = names.indexOf(m.n); return i === -1 ? names.length : i; }; d.map.sort(function(a, b) { return at(a) - at(b); }); }); },
    favorites: function() { return load().furni; },
    favorite: toggleFurni, // on or off
    make: newFolder,
    add: addTo,
    drop: removeFrom,
    remove: function(name) { change(function(d) { d.map = d.map.filter(function(x) { return x.n !== name; }); }); },
    rename: function(name, to) {
      to = to.trim().slice(0, 40);
      if (!to || folder(load(), to)) return '';
      change(function(d) { const m = folder(d, name); if (m) m.n = to; });
      return to;
    },
    color: function(name, hex) { change(function(d) { const m = folder(d, name); if (m) { if (hex) m.kl = hex; else delete m.kl; } }); },
    svg: FOLDER,
    icon: function(which) { return folderIcon(which); },
    current: function() { return current(); }, // the furni that is chosen in the shop now
    // Opens the shop at this furni; resolves to false when the shop does not sell it
    buy: async function(f) {
      const root = document.documentElement, cold = !shop();
      if (cold) {
        const b = document.querySelector('.icon-catalog');
        if (!b) return false;
        root.classList.add('__sp_stil'); // not seen until it shows the right furni
        setTimeout(function() { root.classList.remove('__sp_stil'); }, 1500);
        b.click();
      }
      try {
        const c = await until(function() { return shop() && field() && tabs().length && (_root || rows().length) && shop(); }, 25);
        if (!c) return false;
        c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); // to the front
        // In its own category; not known or not found there: by its name
        if (nodeFor(f) && await toCategory(f)) { if (cold) await until(function() { const t = current(); return !t || t.k === f.k; }, 25); return true; }
        if (cold) await wait(400); // its first page must not arrive after the search
        return await search(f.n, f.k);
      } finally { root.classList.remove('__sp_stil'); }
    }
  };
  function folderIcon(which) {
    const s = star('__sp_sm', 'In een map zetten', function() {
      const f = which();
      if (folderMenu) { if (Date.now() - menuAt > 400) hideFolderMenu(); } // a double click leaves it open
      else if (f) { showFolderMenu(f, s.parentElement); menuAt = Date.now(); }
    });
    s.innerHTML = FOLDER;
    return s;
  }
  function toggleFurni(f) {
    change(function(d) {
      const n = d.furni.length;
      d.furni = d.furni.filter(function(x) { return x.k !== f.k; });
      if (d.furni.length === n) d.furni.unshift({ k: f.k, c: f.c, n: f.n });
    });
  }
  function toggleCat(path) {
    const id = JSON.stringify(path);
    change(function(d) {
      const n = d.cat.length;
      d.cat = d.cat.filter(function(x) { return JSON.stringify(x) !== id; });
      if (d.cat.length === n) d.cat.unshift(path);
    });
  }

  // ── Buttons in the shop window (React redraws it: put back what is missing) ──
  function star(cls, title, onClick) {
    const s = el('span', '__sp_ster ' + cls, '★');
    s.title = title;
    s.addEventListener('mousedown', function(e) { e.stopPropagation(); }); // the header drags the window
    s.addEventListener('click', function(e) { e.stopPropagation(); onClick(); mark(); if (_tab) draw(); });
    return s;
  }
  function mark() {
    const c = shop();
    if (!c) return;
    c.querySelectorAll('.__sp_bar [data-tab]').forEach(function(b) { b.classList.toggle('aan', b.dataset.tab === _tab); });
    const d = load(), s1 = c.querySelector('.__sp_sf'), s2 = c.querySelector('.__sp_sc');
    const s3 = c.querySelector('.__sp_sm');
    if (s3) { const f = current(); s3.style.display = f ? '' : 'none'; s3.classList.toggle('aan', !!f && d.map.some(function(m) { return m.f.some(function(x) { return x.k === f.k; }); })); }
    if (s1) { const f = current(); s1.style.display = f ? '' : 'none'; s1.classList.toggle('aan', !!f && d.furni.some(function(x) { return x.k === f.k; })); }
    if (s2) { const p = category(), id = JSON.stringify(p); s2.style.display = p && p.length > 1 ? '' : 'none'; s2.classList.toggle('aan', d.cat.some(function(x) { return JSON.stringify(x) === id; })); }
  }
  // ── Marketplace: one search bar instead of three tabs ──
  // The hotel's "Geavanceerd" tab can do everything the other two can, so that one is always used.
  const SORTS = { 7: 'Nieuwste eerst', 1: 'Duurste eerst', 2: 'Goedkoopste eerst', 3: 'Meest verhandeld vandaag', 4: 'Minst verhandeld vandaag', 5: 'Meeste aanbod', 6: 'Minste aanbod' };
  function market(c) {
    const group = c.querySelector('.g-col-8 > .btn-group'), all = group && group.lastElementChild;
    if (!all || group.children.length !== 3 || all.textContent.trim() !== 'Geavanceerd') return;
    const col = group.parentElement;
    if (!all.classList.contains('active')) {
      if (Date.now() - (col.__ghkAll || 0) > 1000) { col.__ghkAll = Date.now(); all.click(); if (all.classList.contains('active')) market(c); } // in the same frame
      return;
    }
    const bar = group.nextElementSibling;
    if (!bar || bar.__ghkMarkt) return;
    const sort = bar.querySelector('select'), name = bar.querySelector('input[type=text]'), price = bar.querySelectorAll('input[type=number]'), go = bar.querySelector(':scope > .btn');
    if (!sort || !name || price.length !== 2 || !go) return;
    bar.__ghkMarkt = true;
    group.classList.add('__sp_weg');
    bar.classList.add('__sp_markt');
    Array.from(sort.options).forEach(function(o) { if (SORTS[o.value]) o.textContent = SORTS[o.value]; });
    name.placeholder = 'Zoek op naam';
    price[0].title = 'Laagste prijs';
    price[1].title = 'Hoogste prijs (0 = geen grens)';
    sort.addEventListener('change', function() { setTimeout(function() { go.click(); }, 60); });
    // Searching while you type: 0.35 s after the last key. The hotel answers about one marketplace question per second
    // and drops the rest, so never sooner than that after the one before
    let wait = 0, asked = 0, was = name.value;
    go.addEventListener('click', function() { clearTimeout(wait); asked = Date.now(); was = name.value; });
    name.addEventListener('input', function() {
      clearTimeout(wait);
      wait = setTimeout(function() { if (go.isConnected && name.value !== was) go.click(); }, Math.max(350, asked + 1100 - Date.now()));
    });
    [name, price[0], price[1]].forEach(function(i) { i.addEventListener('keydown', function(e) { if (e.key === 'Enter') setTimeout(function() { go.click(); }, 60); }); });
  }
  // The hotel opens a category without a chosen furni: a picture, "Selecteer een item!" and another
  // layout, which jumps when you pick one. The first furni is picked at once, before anything is drawn.
  // Once per page: a page whose first furni cannot be picked is left as it is.
  let _opened = null;
  function pickFirst(c) {
    if (_tab) return;
    hold();
    const empty = c.querySelector('.g-col-8 .catalog-teaser-image'), grid = empty && empty.parentElement.querySelector('.nitro-catalog-item-grid-container'), first = grid && grid.querySelector('.layout-grid-item');
    if (!first || grid.querySelector('.layout-grid-item.active')) { if (!empty) _opened = null; return; }
    const name = (c.querySelector('.ctlg-title') || {}).textContent + '|' + grid.querySelectorAll('.layout-grid-item').length + '|' + first.innerHTML.length + first.style.backgroundImage;
    if (name === _opened) return;
    const wanted = _want && tiles().find(function(t) { return t.k === _want; });
    if (_want && !wanted) return; // on the way to another page
    _opened = name;
    press(wanted ? wanted.el : first);
  }
  // Searching lists a category and also its subcategories; with the category open those are there twice
  function noDoubles() {
    const seen = new Set();
    rows().forEach(function(r) {
      const key = [r.node.pageId, r.node.localization, r.node.parent && r.node.parent.localization].join('|'); // the search makes copies of them
      if (seen.has(key)) r.el.style.setProperty('display', 'none', 'important'); else r.el.style.display = ''; // the hotel's own class is !important
      seen.add(key);
    });
  }
  let _empty = 0;
  function ensure() {
    const c = shop();
    if (folderMenu && !folderMenu.isConnected) folderMenu = null;
    if (!c) { _tab = null; page = null; menu = null; return; } // the folder menu may be open in the inventory
    noDoubles();
    market(c);
    pickFirst(c);
    // After a search, closing and opening the shop leaves the category list empty with an empty search field
    const names = c.querySelector('.nitro-catalog-navigation-grid-container'), typed = field();
    if (names && typed && !typed.value && !names.querySelector('.layout-grid-item')) {
      if (!_empty) _empty = setTimeout(function() {
        _empty = 0;
        const x = shop(), i = x && field(), on = x && tabs().find(function(t) { return t.classList.contains('active'); });
        if (on && i && !i.value && !x.querySelector('.nitro-catalog-navigation-grid-container .layout-grid-item')) on.click();
      }, 500);
    }
    if (_tab && page && !page.isConnected) { _tab = null; page = null; }
    const nav = c.querySelector('.nitro-catalog-navigation-grid-container');
    if (nav && !c.querySelector('.__sp_bar')) {
      const bar = el('div', '__sp_bar');
      [['fav', 'Favoriet'], ['map', 'Mappen'], ['koop', 'Recent']].forEach(function(t) {
        const b = el('span', '', t[1]);
        b.dataset.tab = t[0];
        b.addEventListener('click', function() { open(t[0]); });
        bar.appendChild(b);
      });
      nav.parentElement.insertBefore(bar, nav);
      // Any click in the hotel's own list or tabs goes back to the hotel's page
      nav.addEventListener('click', function(e) {
        if (!e.isTrusted) return;
        const r = e.target.closest('.layout-grid-item');
        if (r && r.textContent.trim() === 'Recente Aankopen') { if (_tab !== 'koop') open('koop'); } else if (_tab) close();
      });
    }
    const input = field();
    if (input && !input.dataset.ghkZoek) {
      input.dataset.ghkZoek = '1';
      input.setAttribute('autocomplete', 'off');
      ['focus', 'input'].forEach(function(n) { input.addEventListener(n, function() { if (!_own) showMenu(); }); });
      let typing = 0;
      input.addEventListener('input', function() { if (_own) return; clearTimeout(typing); typing = setTimeout(remember, 1200); });
      input.addEventListener('blur', function() { hideMenu(); remember(); });
      input.addEventListener('keydown', function(e) { if (e.key === 'Enter') { remember(); hideMenu(); if (_tab) close(); } }, true);
      c.querySelector('.catalog-search-button').addEventListener('click', function() { remember(); if (_tab) close(); }, true);
    }
    const box = c.querySelector('.room-preview-container');
    if (box && !box.parentElement.querySelector('.__sp_sf')) {
      const s = star('__sp_sf', 'Favoriet meubel', function() { const f = current(); if (f) toggleFurni(f); });
      s.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M10.00 2.10L12.29 7.54L18.18 8.04L13.71 11.91L15.05 17.66L10.00 14.60L4.95 17.66L6.29 11.91L1.82 8.04L7.71 7.54z"/></svg>'; // drawn: the letter is never quite in the middle
      box.parentElement.appendChild(s);
    }
    if (box && !box.parentElement.querySelector('.__sp_sm')) box.parentElement.appendChild(folderIcon(current));
    const title = c.querySelector('.ctlg-title');
    if (title && !c.querySelector('.__sp_sc')) title.insertAdjacentElement('afterend', star('__sp_sc', 'Favoriete categorie', function() { const p = category(); if (p) toggleCat(p); }));
    mark();
  }

  function init() {
    const style = document.createElement('style');
    style.textContent =
      '.__sp_stil .nitro-catalog{opacity:0!important;transition:none!important}' +
      '.__sp_bar{display:flex;gap:4px}.__sp_bar span{flex:1;text-align:center;padding:4px 0;border-radius:7px;font-size:12px;cursor:pointer;background:rgba(108,124,255,.16);color:inherit;user-select:none;white-space:nowrap}.__sp_bar span:hover{background:rgba(108,124,255,.3)}.__sp_bar span.aan{background:#5a60b5;color:#fff}' +
      '.nitro-catalog .g-col-8{position:relative}.nitro-catalog-item-grid-container .overflow-auto{grid-template-rows:none;align-content:start}' +
      '.__sp_page{position:absolute;inset:0;z-index:20;overflow-y:auto;padding:2px 6px 6px 2px;background:#e9e9e1;color:#1c1c22}html.ghk-dark .__sp_page{background:#303138;color:#e4e5ec}' +
      '.__sp_page{transition:opacity .13s}.__sp_page.in{animation:__sp_in .14s ease-out}.__sp_page.weg{opacity:0;pointer-events:none}@keyframes __sp_in{from{opacity:0}}' +
      '.__sp_tile{transition:background-color .12s,opacity .12s}.__sp_tile.bezig{background:rgba(108,124,255,.4);animation:__sp_bezig .7s ease-in-out infinite alternate}@keyframes __sp_bezig{to{opacity:.6}}.__sp_tile.niet{opacity:.45}' +
      '.nitro-catalog-layout-marketplace-grid .layout-grid-item{content-visibility:auto;contain-intrinsic-size:auto 72px}' +
      '.__sp_grid.koop .__sp_tile{height:100px}.__sp_tile.gekozen{box-shadow:inset 0 0 0 1px rgba(140,152,255,.75);background:rgba(108,124,255,.2)}' +
      '.__sp_tel{display:flex;align-items:center;gap:2px;cursor:default}.__sp_tel .__sp_knop{padding:0;width:20px;height:20px;line-height:19px;text-align:center;border-radius:6px;font-size:14px;background:rgba(108,124,255,.22)}.__sp_tel input{width:32px;height:20px;padding:0;border:0;border-radius:6px;outline:0;text-align:center;font-size:12px;background:rgba(0,0,0,.18);color:inherit}.__sp_tel input:focus{box-shadow:0 0 0 1px #6c7cff}' +
      '.__sp_nietkoop{font-size:10px;line-height:20px;opacity:.55}' +
      '.__sp_knop.__sp_alles{padding-top:2px;padding-bottom:2px}.__sp_alles{display:flex;align-items:center;gap:4px}.__sp_alles input{width:34px;height:18px;padding:0;border:0;border-radius:4px;outline:0;background:rgba(0,0,0,.25);color:inherit;font:inherit;text-align:center}.__sp_grid.koop .__sp_tile{user-select:none}' +
      '.__sp_kassa{position:sticky;bottom:-6px;display:flex;gap:6px;align-items:center;margin:8px 0 6px;padding:7px 8px;border-radius:8px;font-size:12px;background:#dcdcd2;box-shadow:0 -6px 10px -6px rgba(0,0,0,.35)}html.ghk-dark .__sp_kassa{background:#3a3c46}.__sp_som{flex:1;min-width:0;line-height:15px}.__sp_kassa .__sp_knop{flex:none}.__sp_knop.groen{background:#2f7a48;color:#fff;min-width:56px;text-align:center}.__sp_knop.groen:hover{background:#399257}.__sp_knop.uit{opacity:.45;pointer-events:none}' +
      '.__sp_kop{font-weight:700;font-size:13px;margin:8px 0 6px}.__sp_kop:first-child{margin-top:0}.__sp_leeg{font-size:12px;opacity:.7;margin-bottom:6px}' +
      '.__sp_grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(78px,1fr));gap:6px}' +
      '.__sp_tile{position:relative;height:74px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:5px;border-radius:8px;background:rgba(127,130,150,.16);cursor:pointer}.__sp_tile:hover,.__sp_cat:hover{background:rgba(108,124,255,.28)}' +
      '.__sp_tile img{max-width:44px;max-height:36px;image-rendering:pixelated}.__sp_naam{max-width:100%;font-size:11px;line-height:1.15;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.__sp_aantal{position:absolute;left:4px;top:4px;font-size:10px;padding:0 4px;border-radius:5px;background:#5a60b5;color:#fff}' +
      '.__sp_x{position:absolute;right:3px;top:1px;width:15px;text-align:center;font-size:14px;line-height:16px;opacity:0;cursor:pointer}.__sp_tile:hover .__sp_x,.__sp_cat:hover .__sp_x,.__sp_zoek:hover .__sp_x{opacity:.7}.__sp_x:hover{opacity:1!important;color:#ff7a80}' +
      '.__sp_logo{width:20px;height:20px;object-fit:contain;flex:none;align-self:center;margin:-2px 0}' +
      '.__sp_cat{position:relative;display:flex;gap:8px;align-items:baseline;padding:6px 22px 6px 9px;margin-bottom:4px;border-radius:7px;font-size:12px;background:rgba(127,130,150,.16);cursor:pointer}.__sp_cat .__sp_x{top:5px;right:6px}.__sp_pad{font-size:11px;opacity:.6}' +
      '.__sp_mapje{color:#8f91a0;margin-right:6px}.__sp_mapje svg{width:13px;height:12px;vertical-align:-1px}' +
      '.__sp_ster{cursor:pointer;user-select:none;color:#8f91a0;text-shadow:0 1px 2px rgba(0,0,0,.6);transition:color .12s}.__sp_ster:hover{color:#d9dbe8}.__sp_ster.aan{color:#ffd257}' +
      '.__sp_sf,.__sp_sm{position:absolute;right:10px;bottom:10px;width:26px;height:26px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(24,25,32,.72);z-index:5;font-size:17px;line-height:1;transition:background-color .12s,color .12s}.__sp_ster.__sp_sf:not(.aan),.__sp_ster.__sp_sm:not(.aan){color:#fff}.__sp_sf:hover,.__sp_sm:hover{background:#5a60b5}.__sp_sc{position:absolute;right:14px;top:10px;font-size:20px;line-height:1;z-index:5}.nitro-catalog .catalog-header{position:relative}' +
      '.nitro-catalog .btn-group.__sp_weg{display:none!important}' +
      '.nitro-catalog .__sp_markt{display:grid!important;grid-template-columns:1fr 1fr;gap:6px!important}.__sp_markt>:nth-child(1){order:2}.__sp_markt>:nth-child(2){order:1}.__sp_markt>:nth-child(3){order:3}.__sp_markt>:nth-child(4){order:4;margin:0!important;width:100%}' +
      '.__sp_markt>:nth-child(1)>.d-inline,.__sp_markt>:nth-child(2)>.d-inline{display:none!important}.__sp_markt>:nth-child(3)>.d-inline{font-size:0;width:auto;flex:none}.__sp_markt>:nth-child(3)>.d-inline::after{content:"Prijs";font-size:12px}' +
      '.nitro-catalog-layout-marketplace-grid .btn{white-space:nowrap}' +
      '.__sp_markt :is(input,select){height:28px;min-height:28px;border-radius:7px;font-size:12px;min-width:0}' +
      '.__sp_sm{right:40px}.__sp_sm svg{width:15px;height:14px;display:block}.__sp_sf svg{display:block}' +
      '.__sp_menu.map{left:auto;right:8px;top:auto;bottom:34px;width:170px}.__sp_menu.map input{width:100%;margin-top:4px}' +
      '.nitro-catalog input.__sp_veld{flex:1;min-width:0;box-sizing:border-box;height:27px;padding:4px 8px;border:1px solid rgba(127,130,150,.35)!important;border-radius:7px;background:rgba(0,0,0,.18);color:inherit;font:inherit;font-size:12px;outline:none}.nitro-catalog input.__sp_veld:focus{border-color:#6c7cff!important}.nitro-catalog input.__sp_veld.titel{font-size:13px;background:none;border-color:transparent!important}.nitro-catalog input.__sp_veld.titel:is(:hover,:focus){border-color:rgba(127,130,150,.35)!important}' +
      '.__sp_rij{display:flex;gap:6px;align-items:center;margin-bottom:8px}.__sp_knop{padding:5px 10px;border-radius:7px;font-size:12px;background:rgba(108,124,255,.2);cursor:pointer;user-select:none;white-space:nowrap}.__sp_knop:hover{background:rgba(108,124,255,.36)}.__sp_knop.breed{display:block;text-align:center;margin-bottom:8px}.__sp_knop.gevaar{background:#8a3f5b;color:#fff}' +
      '.__sp_menu{position:absolute;left:0;right:0;top:100%;z-index:40;margin-top:3px;padding:4px;border-radius:8px;background:#1f2026;color:#e4e5ec;box-shadow:0 6px 18px rgba(0,0,0,.45);max-height:230px;overflow-y:auto}' +
      '.__sp_zoek{position:relative;padding:5px 20px 5px 8px;border-radius:6px;font-size:12px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__sp_zoek:hover{background:#3a3e63}.__sp_zoek .__sp_x{top:4px}';
    document.head.appendChild(style);
    if (window.__ghk_thema) window.__ghk_thema(style);
    ensure();
    window.__ghk_onDom(ensure);
  }
  window.__sp_open = open;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

(function() {
  if (window.__ghk_uit && window.__ghk_uit('shopplus')) return; // hidden in the menu = off
  if (window.__im_ready) return;
  window.__im_ready = true;

  // Folders in the inventory: the same folders as in the shop (shop-plus.js keeps them). A folder is
  // a filter on the hotel's own grid, so selecting, placing, trading and the page numbers work as always.
  const ALL = null;
  let _open = ALL, _pick = false, _sure = false, _new = false;
  let _source = null, _query = '', _count = 0, _tries = 0; // what the last filter was made from
  let _goneOpen = false; // the furni that ran out, unfolded
  let _unfolded = false; // the row of folders under Alles and Favoriet
  try { _unfolded = localStorage.getItem('__ghk_mappenOpen') === '1'; } catch (_) {}
  const COLORS = ['#ff7a80', '#ff9f5a', '#ffd257', '#8fd16a', '#4fcfb4', '#5ab8ff', '#a08bff', '#f08bd0'];
  let _shelf = '';    // 'archief' while that row is shown under the folders
  let _drag = null;   // a folder that is being dragged to another place: { el, x, y, on }
  let _dropped = false; // just put down: the click that follows does not open the folder
  let bar = null, drawn = '', _gone = []; // _gone: furni of the open folder you have none of

  const store = function() { return window.__sp_mappen; };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function fiber(e) { const k = Object.keys(e).find(function(k) { return k.indexOf('__reactFiber') === 0; }); return k && e[k]; }
  const keyOf = function(g) { return (g.isWallItem ? 'I' : 'S') + g.type; };

  function card() { return document.querySelector('.nitro-inventory'); }
  function field(c) {
    const input = c.querySelector('.content-area input.form-control');
    let f = input && fiber(input);
    for (let i = 0; f && i < 8; i++, f = f.return) if (f.memoizedProps && f.memoizedProps.setGroupItems) return { input: input, f: f };
    return null; // another tab (pets, badges, bots)
  }
  // React keeps two versions of every component; only the one hanging under the live root is up to date
  function live(f) {
    const type = f.type;
    let root = f;
    while (root.return) root = root.return;
    let n = root.stateNode.current;
    const top = n;
    while (n) {
      if (n.type === type && n.memoizedProps && n.memoizedProps.setGroupItems) return n.memoizedProps;
      if (n.child) { n = n.child; continue; }
      while (n && n !== top && !n.sibling) n = n.return;
      if (!n || n === top) return null;
      n = n.sibling;
    }
    return null;
  }
  // The favourites of the shop (its star) are a folder that is always there
  const FAV = '\u2605';
  // ── Speciaal: what you have that is worth something ──
  // The hotel puts most kinds in the name of the furni. What was sold for duckets, diamonds or stars is in a
  // list on the site (made from the prices of the shop, tools/gheloo-data).
  const SPEC = '\u25c6';
  const tag = function(t) { return function(k, c, n) { return n.indexOf('(' + t + ')') !== -1; }; };
  const priced = function(t) { return function(k) { return !!_prices && _prices[t].has(k); }; };
  const BARS = /^(CF|CFC|BCL)_/;
  const TYPES = [ // [id, name, test(key, classname, name in small letters)], the second list is behind "Andere"
    [['vbc', 'BC', function(k, c) { return /^BCL_/.test(c); }],
      ['vdia', 'Diamanten', function(k, c, n) { return /^CF_/.test(c) && /^\d+ diamanten$|^geheime diamant$/.test(n); }],
      ['vtok', 'Ecotron Tokens', function(k, c, n) { return n.trim() === 'ecotron token'; }],
      ['vduc', 'Duckets', function(k, c, n) { return /^CF_/.test(c) && n.indexOf('ducket') === 0; }],
      ['ss', 'SS', tag('ss')],
      ['ltd', 'LTD', tag('ltd')],
      ['rare', 'Rares', tag('rare')],
      ['club', 'Club Cadeau', tag('club cadeau')],
      ['poke', 'Pokémon', function(k, c, n) { return /pok(e\u0301|[eé]) ?(mon|ball)/.test(n) || /pokemon|pokebulb/i.test(c); }]],
    [['trof', 'Trofeeën', function(k, c, n) { return /^prizetrophy/i.test(c) || /trofee(?!ë)|\baward\b|bokaal/.test(n); }],
      ['foto', 'Foto\'s', function(k, c) { return /^external_image_wallitem/.test(c); }],
      ['slot', 'Slotjes', function(k, c) { return /lovelock/.test(c); }],
      ['cad', 'Cadeautjes', function(k, c, n) { return /^present_(gen|wrap)|^ecotron_box$|^newbie_present$/.test(c) || /\(crackable\)|mystery ?box|cadeaudoos/.test(n); }],
      ['duc', 'Ducket-items', function(k, c) { return !BARS.test(c) && (/^ducket_/.test(c) || priced('ducket')(k)); }],
      ['dia', 'Diamant-items', function(k, c) { return !BARS.test(c) && priced('diamant')(k); }],
      ['ster', 'Sterren-items', priced('ster')],
      ['eco', 'Ecotron', function(k, c, n) { return n !== 'ecotron token' && c !== 'ecotron_box' && (/ecotron/.test(n) || /^(recycler|eco)_/.test(c)); }],
      ['bc', 'BC Shop', function(k, c, n) { return n.indexOf('(bc shop)') !== -1 || !BARS.test(c) && priced('bc')(k); }]]];
  let _other = 0, _types = new Set(), _prices = null, _pricesFailed = false, _kinds = new Map();
  function prices() {
    if (_prices) return;
    window.__ghk_data('prijzen').then(function(d) {
      _prices = {};
      ['ducket', 'diamant', 'ster', 'bc'].forEach(function(k) { _prices[k] = new Set(d[k]); });
      _pricesFailed = false;
    }).catch(function(e) { _pricesFailed = true; console.warn('[Mappen] prijslijst:', e); }).then(function() {
      _kinds.clear();
      const c = card();
      if (c && _open === SPEC) { filter(c, true); draw(); }
    });
  }
  // The types a furni belongs to, in both lists
  function typesOf(g) {
    const k = keyOf(g);
    let t = _kinds.get(k);
    if (!t) {
      const f = kind(g), n = String(f.n).toLowerCase();
      t = TYPES.map(function(list) { return list.filter(function(x) { return x[2](k, f.c, n); }).map(function(x) { return x[0]; }); });
      _kinds.set(k, t);
    }
    return t;
  }
  function special(g) { const t = typesOf(g)[_other]; return _types.size ? t.some(function(x) { return _types.has(x); }) : t.length > 0; }
  // How many you have of every type; and in total per list
  function counts(c) {
    const at = field(c), p = at && live(at.f), out = { all: [0, 0] };
    (p ? p.groupItems : []).forEach(function(g) {
      const n = g._items ? g._items.length : 1;
      typesOf(g).forEach(function(t, i) { if (t.length) out.all[i] += n; t.forEach(function(x) { out[x] = (out[x] || 0) + n; }); });
    });
    return out;
  }
  function folder() { return _open === ALL ? null : _open === SPEC ? { n: SPEC, f: [], spec: true } : _open === FAV ? { n: FAV, f: store().favorites(), fav: true } : store().list().find(function(m) { return m.n === _open; }) || null; }
  function groupOf(tile) {
    let f = fiber(tile);
    for (let i = 0; f && i < 8; i++, f = f.return) if (f.memoizedProps && f.memoizedProps.groupItem && f.memoizedProps.groupItem._items) return f.memoizedProps.groupItem;
    return null;
  }
  function tiles(c) { return Array.from(c.querySelectorAll('.g-col-7 .layout-grid-item')); }

  function filter(c, force) {
    const at = field(c), m = folder();
    if (!at) return;
    const chosen = m && !_pick ? new Set(m.f.map(function(x) { return x.k; })) : null;
    const keys = !chosen ? null : m.spec ? special : function(g) { return chosen.has(keyOf(g)); }; // does it belong here?
    if (!keys && !force) { _source = null; return; }
    const p = live(at.f);
    if (!p) return;
    const q = at.input.value.toLocaleLowerCase();
    // Still on a page the short list does not have (no page numbers left to click): show all for a moment
    if (!force && keys && _count && !tiles(c).length && !c.querySelector('.g-col-7 .page-item') && _tries++ < 3) { p.setGroupItems(p.groupItems.slice()); setTimeout(function() { const x = card(); if (x) filter(x, true); }, 40); return; }
    // The hotel fills the grid again after a search or a change in the inventory
    if (!force && p.groupItems === _source && q === _query && tiles(c).every(function(t) { const g = groupOf(t); return !g || keys(g); })) return;
    _source = p.groupItems; _query = q;
    // The hotel keeps the page number, also when the new list is shorter: back to page 1 first
    const first = keys && Array.from(c.querySelectorAll('.g-col-7 .page-item:not(.custom-active) .custom-page-link')).find(function(x) { return x.textContent === '1'; });
    if (first) first.click();
    const list = p.groupItems.filter(function(g) { return (!keys || keys(g)) && (!q || g.name.toLocaleLowerCase().indexOf(q) !== -1); });
    _count = list.length;
    p.setGroupItems(list);
  }
  function gone(c) {
    const at = field(c), m = folder(), op = !m && window.__ghk_netOp;
    if (m && m.spec || !m && !(op && op.list().length)) return [];
    const p = !_pick && at && live(at.f);
    if (!p || !p.groupItems.length) return []; // not loaded yet
    const have = new Set(p.groupItems.map(keyOf));
    if (op) { // whole inventory: what ran out while placing (bouw-teller.js), until you have it again
      op.drop(op.list().map(function(x) { return x.k; }).filter(function(k) { return have.has(k); }));
      return op.list();
    }
    return m.f.filter(function(x) { return !have.has(x.k); });
  }
  const sold = function(f) { return !window.__ghk_koopbaar || window.__ghk_koopbaar(f) === true; }; // only what the shop sells
  const state = function() { return JSON.stringify([store().favorites().length, store().list().map(function(x) { return [x.n, x.f.length, x.kl]; }), _gone.map(function(x) { return x.k; }), store().archived().length, _open === SPEC && card() ? counts(card()) : 0]); };
  async function buy(f, tile) {
    if (tile.classList.contains('bezig')) return;
    tile.classList.add('bezig');
    const found = await store().buy(f);
    tile.classList.remove('bezig');
    if (!found) { tile.classList.add('niet'); tile.title = f.n + '\nNu niet te koop in de shop'; }
  }
  function open(name) {
    if (name === SPEC) prices();
    _tries = 0; _open = name; _pick = false; _shelf = ''; _sure = false; _new = false;
    const c = card();
    if (!c) return;
    const grid = c.querySelector('.g-col-7 .overflow-auto.grid');
    if (grid) grid.scrollTop = 0;
    filter(c, true);
    draw();
  }
  function make(v) {
    const n = store().make(v);
    if (!n) return;
    open(n);
    pick(true);
  }
  function pick(on) { _pick = on; _sure = false; const c = card(); if (c) filter(c, true); draw(); marks(); }

  function text(placeholder, value, done) {
    const i = el('input', '__im_veld');
    i.placeholder = placeholder; i.value = value; i.maxLength = 40;
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { i.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') done(i.value); if (t === 'keydown' && e.key === 'Escape') { _new = false; draw(); } }); });
    return i;
  }
  function chip(name, cls, title, onClick) { const b = el('span', '__im_chip' + (cls ? ' ' + cls : ''), name); b.title = title; b.addEventListener('click', onClick); return b; }
  const PEN = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 13l.6-2.8L11 2.8 13.2 5l-7.4 7.4z"/></svg>';
  // A chip with a little folder or star in front; color: its own colour
  function marked(b, svg, color) {
    const i = el('span', '__im_teken');
    i.innerHTML = svg;
    b.prepend(i);
    if (color) paint(b, color);
    return b;
  }
  function paint(b, color) { // dark or light letters on it, whichever you can read
    const v = parseInt(color.slice(1), 16), light = (v >> 16) * 0.3 + (v >> 8 & 255) * 0.59 + (v & 255) * 0.11 > 120;
    b.classList.add('kleur');
    b.style.setProperty('--k', color);
    b.style.setProperty('--t', light ? '#1b1c24' : '#ffffff');
  }
  const STAR = '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor"><path d="M10 1.500l2.600 5.500 6 .8-4.400 4.200 1.100 6L10 15.100 4.700 18l1.100-6L1.400 7.800l6-.8z"/></svg>';
  function unfold(on) { _unfolded = on; try { localStorage.setItem('__ghk_mappenOpen', on ? '1' : '0'); } catch (_) {} }
  const GEM = '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor"><path d="M5.500 3h9L18 8l-8 9.500L2 8z"/></svg>';
  const BOX = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round" stroke-linecap="round"><path d="M2 3h12v3H2zM3 6v7h10V6M6.500 8.700h3"/></svg>';
  // Which kinds of special furni you see: nothing chosen = all of that list
  function specials(c) {
    const n = counts(c), rows = el('div', '__im_mappen');
    const pick = function(list, x) {
      if (_other !== list) { _other = list; _types.clear(); }
      if (x) { if (_types.has(x)) _types.delete(x); else _types.add(x); } else _types.clear();
      _tries = 0;
      filter(c, true);
      draw();
    };
    const add = function(row, list, x) {
      if (!n[x[0]]) return; // only what you have
      const on = _other === list && _types.has(x[0]);
      row.appendChild(chip(x[1] + ' ' + n[x[0]], on ? 'aan' : '', on ? 'Niet meer hierop filteren' : 'Alleen dit tonen, je kan er meer aanklikken', function() { pick(list, x[0]); }));
    };
    TYPES[0].forEach(function(x) { add(rows, 0, x); });
    const other = chip('Andere ' + n.all[1], '', _other ? 'Terug naar geld en rares' : 'Trofeeën, foto\'s, slotjes, cadeautjes en wat je met duckets, diamanten, sterren of BC koopt', function() { pick(_other ? 0 : 1); });
    other.appendChild(el('span', '__im_pijl', _other ? '\u25be' : '\u25b8'));
    if (n.all[1]) rows.appendChild(other);
    bar.appendChild(rows);
    if (_other) {
      const under = el('div', '__im_mappen __im_onder');
      TYPES[1].forEach(function(x) { add(under, 1, x); });
      bar.appendChild(under);
    }
    if (!n.all[_other]) bar.appendChild(el('div', '__im_uitleg', _other ? 'Hier heb je niets van.' : 'Je hebt geen geld-meubels of rares in je inventaris.'));
    if (_pricesFailed) bar.appendChild(el('div', '__im_uitleg', 'De prijslijst laadde niet, dus wat je met duckets, diamanten of sterren koopt kan ontbreken.'));
  }
  // Dragging a folder to another place in the row
  document.addEventListener('mousemove', function(e) {
    if (!_drag) return;
    if (!_drag.on) {
      if (Math.hypot(e.clientX - _drag.x, e.clientY - _drag.y) < 5) return;
      _drag.on = true;
      _drag.el.classList.add('sleep');
    }
    e.preventDefault();
    const over = document.elementFromPoint(e.clientX, e.clientY), t = over && over.closest('.__im_chip[data-map]');
    if (!t || t === _drag.el || t.parentElement !== _drag.el.parentElement) return;
    const r = t.getBoundingClientRect();
    if (e.clientX > r.left + r.width / 2) t.after(_drag.el); else t.before(_drag.el);
  }, true);
  document.addEventListener('mouseup', function() {
    const d = _drag;
    _drag = null;
    if (!d || !d.on) return;
    _dropped = true;
    store().order(Array.from(d.el.parentElement.querySelectorAll('[data-map]')).map(function(x) { return x.dataset.map; }));
    draw();
  }, true);
  function sideways(line) { line.addEventListener('wheel', function(e) { if (line.scrollWidth > line.clientWidth) { line.scrollLeft += e.deltaY || e.deltaX; e.preventDefault(); } }, { passive: false }); }
  function draw() {
    if (!bar || _drag) return;
    const c = card();
    _gone = c ? gone(c).filter(sold) : [];
    const was = bar.querySelector('.__im_mappen:not(.__im_onder)'), scroll = was ? was.scrollTop : 0, m = folder();
    bar.textContent = '';
    const line = el('div', '__im_lijn');
    line.appendChild(chip('Alles', _open === ALL ? 'aan' : '', 'Hele inventaris', function() { open(ALL); }));
    line.appendChild(marked(chip('Speciaal', _open === SPEC ? 'aan' : '', 'Je geld-meubels, SS, LTD, rares en meer', function() { open(_open === SPEC ? ALL : SPEC); }), GEM));
    line.appendChild(marked(chip('Favoriet', _open === FAV ? 'aan' : '', 'Je favorieten uit de shop (' + store().favorites().length + ' soorten)', function() { open(_open === FAV ? ALL : FAV); }), STAR, '#ffd257'));
    // The folders unfold under it; folded, the one that is open is still named here
    const spec = !!m && !!m.spec, unfolded = _unfolded && !spec; // Speciaal has rows of its own: the folders stay folded there
    const all = store().list(), inside = !unfolded && m && !m.fav && !m.spec ? m : null;
    const head = chip(inside ? inside.n : 'Mappen' + (all.length ? ' (' + all.length + ')' : ''), inside ? 'aan' : '', unfolded ? 'Mappen inklappen' : 'Mappen uitklappen', function() { unfold(!unfolded); if (spec) { open(ALL); return; } _new = false; draw(); });
    head.appendChild(el('span', '__im_pijl', unfolded ? '\u25be' : '\u25b8'));
    line.classList.add('__im_top');
    line.appendChild(marked(head, store().svg, inside && inside.kl));
    const old = store().archived();
    if (!old.length) _shelf = '';
    const shelf = function(k) { return function() { _shelf = _shelf === k ? '' : k; draw(); }; };
    if (old.length) line.appendChild(marked(chip('Archief (' + old.length + ')', _shelf === 'archief' ? 'aan' : '', 'Opgeborgen mappen', shelf('archief')), BOX));
    bar.appendChild(line);
    if (m && m.spec) specials(c);
    const rows = el('div', '__im_mappen');
    if (unfolded) {
      bar.appendChild(rows);
      all.forEach(function(x) {
        const b = chip(x.n, x.n === _open ? 'aan' : '', x.n + ' (' + x.f.length + ' soorten). Slepen = verplaatsen', function() { if (!_dropped) open(x.n === _open ? ALL : x.n); });
        b.dataset.map = x.n;
        b.addEventListener('mousedown', function(e) { if (!e.button) { e.preventDefault(); _dropped = false; _drag = { el: b, x: e.clientX, y: e.clientY, on: false }; } });
        rows.appendChild(marked(b, store().svg, x.kl));
      });
      if (!_new) rows.appendChild(chip('+ Map', '', 'Nieuwe map', function() { _new = true; draw(); bar.querySelector('.__im_veld').focus(); }));
      rows.scrollTop = scroll;
    }
    if (_shelf) {
      const row = el('div', '__im_mappen __im_onder');
      bar.appendChild(el('div', '__im_uitleg', 'Klik op een map om hem terug te zetten.'));
      old.forEach(function(x) { row.appendChild(marked(chip(x.n, '', 'Terugzetten (' + x.f.length + ' soorten)', function() { store().archive(x.n, false); draw(); }), store().svg, x.kl)); });
      bar.appendChild(row);
    }
    if (_new) {
      const row = el('div', '__im_lijn'), input = text('Naam van de map', '', make);
      // Clicking somewhere else without a name typed: the field goes away again
      input.addEventListener('blur', function() { setTimeout(function() { if (_new && input.isConnected && document.activeElement !== input && !input.value.trim()) { _new = false; draw(); } }, 150); });
      row.appendChild(input);
      row.appendChild(chip('Maak', 'vol', 'Map maken', function() { make(input.value); }));
      row.appendChild(chip('×', '', 'Stoppen', function() { _new = false; draw(); }));
      bar.appendChild(row);
    } else if (m && _pick) {
      const row = el('div', '__im_lijn'), name = text('Naam', m.n, function() { name.blur(); });
      if (m.fav) name.disabled = true, name.value = 'Favoriet'; else name.title = 'Naam wijzigen';
      name.addEventListener('change', function() { const n = store().rename(m.n, name.value); if (n) _open = n; draw(); });
      row.appendChild(name);
      if (!m.fav) {
        const away = chip('', 'pen', 'Archiveren: opbergen, je kan hem altijd terugzetten', function() { store().archive(m.n, true); open(ALL); });
        away.innerHTML = BOX;
        row.appendChild(away);
      }
      if (!m.fav) row.appendChild(chip(_sure ? 'Zeker?' : 'Wis', _sure ? 'gevaar' : '', 'Map weghalen (je meubels blijven)', function() {
        if (!_sure) { _sure = true; draw(); setTimeout(function() { if (_sure) { _sure = false; draw(); } }, 3000); return; }
        store().remove(m.n);
        open(ALL);
      }));
      row.appendChild(chip('Klaar' + (m.f.length ? ' (' + m.f.length + ')' : ''), 'vol', 'Alleen deze map tonen', function() { pick(false); }));
      bar.appendChild(row);
      if (!m.fav) {
        const colors = el('div', '__im_lijn __im_kleuren');
        [''].concat(COLORS).forEach(function(k) {
          const b = el('span', '__im_kleur' + ((m.kl || '') === k ? ' aan' : '') + (k ? '' : ' geen'));
          b.title = k ? 'Kleur van de map' : 'Geen kleur';
          if (k) b.style.background = k;
          b.addEventListener('mousedown', function(e) { e.preventDefault(); name.blur(); store().color(_open, k); draw(); }); // a new name in the field is saved first
          colors.appendChild(b);
        });
        // Any other colour
        const own = m.kl && COLORS.indexOf(m.kl) === -1, other = el('label', '__im_kleur ander' + (own ? ' aan' : '')), choose = el('input');
        choose.type = 'color';
        choose.value = m.kl || '#6c7cff';
        other.title = 'Zelf een kleur kiezen';
        if (own) other.style.background = m.kl;
        other.addEventListener('mousedown', function(e) { // a new name in the field is saved first, that draws all of this again
          if (name.value.trim() === m.n) return;
          e.preventDefault();
          name.blur();
          const x = bar.querySelector('.__im_kleur.ander input');
          if (x) x.click();
        });
        choose.addEventListener('input', function() { other.style.background = choose.value; const c = bar.querySelector('.__im_chip.aan'); if (c) paint(c, choose.value); });
        choose.addEventListener('change', function() { store().color(m.n, choose.value); draw(); });
        other.appendChild(choose);
        colors.appendChild(other);
        bar.appendChild(colors);
      }
      if (!m.f.length) bar.appendChild(el('div', '__im_uitleg', m.fav ? 'Klik meubels aan om ze favoriet te maken.' : 'Klik meubels aan om ze in de map te zetten.'));
    } else if (m && !m.spec) {
      const b = chip('', '', m.fav ? 'Favorieten kiezen' : 'Meubels kiezen, naam of kleur wijzigen, wissen', function() { pick(true); });
      b.innerHTML = PEN;
      b.classList.add('pen');
      bar.querySelector('.__im_chip.aan').after(b);
      if (!m.f.length) bar.appendChild(el('div', '__im_uitleg', 'Nog leeg. Klik op het potlood en kies meubels.'));
    }
    if (_gone.length && !_new) {
      const row = el('div', '__im_lijn __im_op');
      // Folded until you want to see it
      const head = el('span', '__im_optekst __im_opvouw', (m ? 'Op' : 'Net op') + ' (' + _gone.length + ') ' + (_goneOpen ? '\u25be' : '\u25b8'));
      head.title = _goneOpen ? 'Inklappen' : 'Tonen wat op is, klik daarna op een meubel om bij te kopen';
      head.addEventListener('click', function() { _goneOpen = !_goneOpen; draw(); });
      row.appendChild(head);
      if (_goneOpen) _gone.forEach(function(f) {
        const t = el('span', '__im_koop'), i = el('img');
        i.src = 'https://images.leet.city/library/hof_furni/icons/' + f.c.replace(/\*/g, '_') + '_icon.png';
        t.title = f.n + '\nKlik om bij te kopen in de shop';
        t.appendChild(i);
        t.addEventListener('click', function() { buy(f, t); });
        row.appendChild(t);
      });
      if (!m && _goneOpen) {
        const x = el('span', '__im_opweg', '×');
        x.title = 'Lijstje leegmaken';
        x.addEventListener('click', function() { window.__ghk_netOp.clear(); draw(); });
        row.appendChild(x);
      }
      sideways(row);
      bar.appendChild(row);
    }
    drawn = state();
  }
  // While choosing: which tiles are in the folder
  function marks() {
    const c = card(), m = folder();
    if (!c) return;
    const keys = m && _pick ? new Set(m.f.map(function(x) { return x.k; })) : null;
    c.classList.toggle('__im_kies', !!keys);
    tiles(c).forEach(function(t) {
      const g = keys && groupOf(t);
      if (g && keys.has(keyOf(g))) t.setAttribute('data-ghk-map', ''); else t.removeAttribute('data-ghk-map');
    });
  }
  function clicked(e) {
    const t = _pick && e.target.closest('.g-col-7 .layout-grid-item'), g = t && groupOf(t), m = folder();
    if (!g || !m) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== 'mousedown' || e.button) return;
    const k = keyOf(g);
    if (m.fav) store().favorite(kind(g));
    else if (m.f.some(function(x) { return x.k === k; })) store().drop(m.n, k);
    else {
      const f = window.FurniData[g.isWallItem ? 'wall' : 'floor'][g.type];
      store().add(m.n, [{ k: k, c: f ? f.classname : g.name, n: f ? f.name : g.name }]);
    }
    draw();
    marks();
  }
  // For snelbalk.js: the furni that is selected in the open inventory
  window.__ghk_invKeuze = function() { const c = document.querySelector('.nitro-inventory'); return c && c.querySelector('.g-col-7') ? selected(c) : null; };
  // The furni under the mouse in it
  window.__ghk_invMuis = function() { const t = document.querySelector('.nitro-inventory .g-col-7 .layout-grid-item:hover'), g = t && groupOf(t); return g ? kind(g) : null; };
  // Every tile with its furni: [element, 'S123']
  window.__ghk_invVakjes = function() { const c = document.querySelector('.nitro-inventory'); return !c ? [] : tiles(c).map(function(t) { const g = groupOf(t); return [t, g ? keyOf(g) : '']; }); };
  function kind(g) { const f = window.FurniData[g.isWallItem ? 'wall' : 'floor'][g.type]; return { k: keyOf(g), c: f ? f.classname : g.name, n: f ? f.name : g.name }; }
  function selected(c) {
    const t = c.querySelector('.g-col-7 .layout-grid-item.active'), g = t && groupOf(t);
    return g ? kind(g) : null;
  }
  function ensure() {
    const c = card();
    if (!c || !store()) { _pick = false; _source = null; _new = false; return; }
    sizes(c);
    const at = field(c);
    if (!at) return;
    if (!bar) bar = el('div', '__im_balk');
    const search = at.input.parentElement;
    if (search.nextSibling !== bar) {
      search.after(bar);
      drawn = '';
      _tries = 0;
      if (_open !== ALL) filter(c, true); // the window was closed and opened again
      if (!c.__ghkMap) { c.__ghkMap = true; ['mousedown', 'mouseup', 'dblclick'].forEach(function(t) { c.addEventListener(t, clicked, true); }); }
    }
    if (_open !== ALL && !folder()) { open(ALL); return; } // removed in the shop
    if (!_drag && !bar.contains(document.activeElement)) { _gone = gone(c).filter(sold); if (drawn !== state()) draw(); }
    filter(c, false);
    marks();
    const box = c.querySelector('.room-preview-container');
    if (box && !box.parentElement.querySelector('.__sp_sm')) box.parentElement.appendChild(store().icon(function() { const x = card(); return x && selected(x); }));
    const s = c.querySelector('.__sp_sm'), f = s && selected(c);
    if (s) s.classList.toggle('aan', !!f && store().list().some(function(m) { return m.f.some(function(x) { return x.k === f.k; }); }));
  }
  // Small or large: a button beside the cross. Small unless you chose large (owner, 2026-12-27)
  let _large = false;
  try { _large = localStorage.getItem('__ghk_invGroot') === '1'; } catch (_) {}
  const arrows = function(d) { return '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  function sizes(c) {
    if (c.hasAttribute('data-ghk-groot') !== _large) c.toggleAttribute('data-ghk-groot', _large);
    const x = c.querySelector('.nitro-card-header-close');
    if (!x || x.parentElement.querySelector('.__im_maat')) return;
    const b = el('button', '__im_maat');
    b.type = 'button';
    const show = function() {
      b.title = _large ? 'Kleiner venster' : 'Groter venster';
      b.setAttribute('aria-label', b.title);
      b.innerHTML = _large ? arrows('M10.500 1.500 7 5M7 2v3h3M1.500 10.500 5 7M2 7h3v3') : arrows('M7 5l3.500-3.500M7.500 1.500h3v3M5 7l-3.500 3.500M4.500 10.500h-3v-3');
    };
    show();
    ['mousedown', 'pointerdown', 'touchstart'].forEach(function(t) { b.addEventListener(t, function(e) { e.stopPropagation(); }); }); // not dragging the window
    b.addEventListener('click', function(e) {
      e.stopPropagation();
      _large = !_large;
      try { localStorage.setItem('__ghk_invGroot', _large ? '1' : '0'); } catch (_) {}
      c.style.width = c.style.height = ''; // the size you dragged it to
      sizes(c);
      show();
    });
    x.before(b);
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '.__im_balk{display:flex;flex-direction:column;gap:5px;flex-shrink:0;min-width:0}.__im_lijn{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;align-items:center}.nitro-card .__im_lijn::-webkit-scrollbar{display:none}' +
      '.__im_chip{flex:0 0 auto;display:inline-flex;align-items:center;min-height:22px;max-width:110px;padding:0 9px;border-radius:7px;font-size:12px;line-height:22px;background:rgba(108,124,255,.16);cursor:pointer;user-select:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:background-color .12s}.__im_chip:hover{background:rgba(108,124,255,.3)}.__im_chip.aan,.__im_chip.vol{background:#5a60b5;color:#fff}.__im_chip.gevaar{background:#8a3f5b;color:#fff}' +
      // Two sizes; making it bigger or smaller by hand still works
      '.draggable-window>.nitro-card.nitro-inventory{width:min(570px,94vw);height:min(380px,72vh)}.draggable-window>.nitro-card.nitro-inventory[data-ghk-groot]{width:min(760px,94vw);height:min(520px,72vh)}' +
      '.__im_maat{position:absolute;right:26px;top:50%;transform:translateY(-50%);width:20px;height:20px;padding:0;display:flex;align-items:center;justify-content:center;border:0;border-radius:4px;background:rgba(127,130,150,.25);color:inherit;cursor:pointer}.__im_maat:hover{background:rgba(108,124,255,.5)}.__im_maat:focus-visible{outline:2px solid #6c7cff}' +
      '.__im_lijn.__im_top{flex-wrap:wrap;gap:5px}.__im_top .__im_chip{max-width:140px}' +
      '.__im_mappen{display:flex;flex-wrap:wrap;gap:5px;max-height:100px;overflow-y:auto;flex-shrink:0}.__im_teken{display:inline-flex;flex-shrink:0;margin-right:5px;opacity:.75}.__im_teken svg{width:13px;height:13px}.__im_lijn .__im_chip{padding:0 7px}.__im_chip.pen{padding:0 5px}.__im_pijl{margin-left:4px;opacity:.7}' +
      '.__im_chip.kleur{background:color-mix(in srgb,var(--k) 20%,transparent)}.__im_chip.kleur:hover{background:color-mix(in srgb,var(--k) 36%,transparent)}.__im_chip.kleur .__im_teken{color:var(--k);opacity:1;filter:drop-shadow(0 1px 1px rgba(0,0,0,.45))}.__im_chip.kleur.aan{background:var(--k);color:var(--t)}.__im_chip.kleur.aan .__im_teken{color:var(--t);filter:none}' +
      '.__im_onder{padding-left:8px;border-left:2px solid rgba(127,130,150,.35)}.__im_chip[data-map]{cursor:grab}.__im_chip.sleep{opacity:.6;cursor:grabbing;outline:1px dashed currentColor;outline-offset:-1px}' +
      '.__im_kleuren{gap:6px;padding:2px}.__im_kleur{flex:0 0 auto;width:16px;height:16px;border-radius:50%;cursor:pointer;box-sizing:border-box;transition:transform .12s}.__im_kleur:hover{transform:scale(1.15)}.__im_kleur.geen{border:2px solid rgba(127,130,150,.7)}.__im_kleur.ander{position:relative;overflow:hidden;background:conic-gradient(#ff5a5a,#ffd257,#6fd16a,#4fc6e0,#6c7cff,#e07be0,#ff5a5a)}.__im_kleur.ander input{position:absolute;inset:0;width:100%;height:100%;padding:0;border:0;opacity:0;cursor:pointer}.__im_kleur.aan{box-shadow:0 0 0 2px #6c7cff}' +
      '.nitro-card input.__im_veld{flex:1;min-width:0;height:24px;padding:0 8px;border:1px solid rgba(127,130,150,.4);border-radius:7px;background:rgba(0,0,0,.18);color:inherit;font:inherit;font-size:12px;outline:none}.nitro-card input.__im_veld:focus{border-color:#6c7cff}' +
      '.__im_uitleg{font-size:11px;line-height:1.3;opacity:.7}.nitro-inventory .g-col-7>.overflow-auto.grid{flex:1 1 0;min-height:0;grid-template-rows:none;align-content:start}' +
      '.__im_kies .g-col-7 .layout-grid-item:not([data-ghk-map]){opacity:.6}.nitro-inventory .layout-grid-item[data-ghk-map]{box-shadow:inset 0 0 0 2px #6c7cff;border-radius:7px}' +
      '.__im_optekst{flex:0 0 auto;font-size:11px;opacity:.7}.__im_opvouw{cursor:pointer;user-select:none}.__im_opvouw:hover{opacity:1}.__im_koop{flex:0 0 auto;width:30px;height:30px;display:flex;align-items:center;justify-content:center;border-radius:7px;background:rgba(127,130,150,.16);border:1px dashed rgba(127,130,150,.55);box-sizing:border-box;cursor:pointer}.__im_koop:hover{background:rgba(108,124,255,.35)}.__im_koop img{max-width:24px;max-height:24px;opacity:.6}.__im_koop:hover img{opacity:1}.__im_koop.bezig{background:rgba(108,124,255,.4)}.__im_koop.niet{opacity:.45}.__im_koop{position:relative}.__im_koop::after{content:"+";position:absolute;right:-1px;bottom:-1px;width:12px;height:12px;border-radius:6px 0 6px 0;background:#5a60b5;color:#fff;font-size:11px;line-height:11px;text-align:center}.__im_opweg{flex:0 0 auto;padding:0 6px;font-size:14px;line-height:30px;opacity:.6;cursor:pointer}.__im_opweg:hover{opacity:1}' +
      '.nitro-inventory .__sp_menu.map{max-height:104px}.nitro-inventory .__sp_sm{right:10px}';
    document.head.appendChild(style);
    if (window.__ghk_thema) window.__ghk_thema(style);
    ensure();
    window.__ghk_onDom(function() { try { ensure(); } catch (e) { console.warn('[Mappen]', e); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

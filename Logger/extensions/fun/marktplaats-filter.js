(function() {
  if (window.__ghk_uit && window.__ghk_uit('marktplaatsscannersettings')) return; // hidden in the menu = off
  // Filters above the marketplace offers in the shop, the same ones as "Marktplaats Offers" on the site:
  // kind (SS, LTD, Rare, ...), minimum discount, period of the average, and sorting on discount or sales.
  // core/eval-hook.js puts three hooks in the client's own offer list: __ghk_mpBar (an empty div for the
  // bar), __ghk_mpList (the offers that are drawn) and __ghk_mpBadge (the discount in a row). The client
  // draws the rows itself, so "Koop" always belongs to the offer it stands next to.
  if (window.__ghk_mpList) return;

  const KINDS = [
    ['Super Zeldzaam (SS)', 'SS'], ['Limited Edition (LTD)', 'LTD'], ['Rares', 'Rare'], ['Pokémon', 'Pokémon'],
    ['Club Cadeau', 'Club Cadeau'], ['Ecotron', 'Ecotron'], ['', 'Overig'],
  ];
  const SUFFIX = { SS: 'Super Zeldzaam (SS)', LTD: 'Limited Edition (LTD)', Rare: 'Rares', 'Club Cadeau': 'Club Cadeau', Ecotron: 'Ecotron' };
  const FRESH_MS = 5 * 60 * 1000;

  const set = { kinds: new Set(), min: 0, days: 0, sort: '' }; // kept until the page is reloaded
  let items = new Map(), sales = new Map(); // name -> row of mp_items, name -> its sales (old to new)
  let loadedAt = 0, loading = false, failed = false;
  let averages = new Map(), counts = new Map();
  let bar = null, redraw = null, shown = null;

  function info(offer) {
    const fd = window.FurniData || {};
    return ((offer.furniType === 2 ? fd.wall : fd.floor) || {})[offer.furniId] || null;
  }
  function nameOf(offer) { const i = info(offer); return (i && i.name) || ''; }
  function kindOf(offer) {
    const i = info(offer), name = (i && i.name) || '', row = items.get(name);
    // The name goes first: the site's list has an LTD in the SS category (Kerst 2026 Hitteflipper).
    const m = name.match(/\(([^()]+)\)\s*$/);
    if (m && SUFFIX[m[1]]) return SUFFIX[m[1]];
    if (i && /^pokeweebz/.test(i.classname || '')) return 'Pokémon';
    return row && KINDS.some(function(k) { return k[0] === row.category; }) ? row.category : '';
  }

  // Same average as the site: suspicious sales left out (the calculation lives in marktplaats.js).
  function calculate() {
    const calc = window.__mpa_calc;
    averages = new Map(); counts = new Map();
    if (!calc) return;
    const from = set.days ? Date.now() - set.days * 86400000 : 0;
    const names = new Set(items.keys());
    sales.forEach(function(_, name) { names.add(name); });
    names.forEach(function(name) {
      let list = sales.get(name) || [];
      if (from) list = list.filter(function(s) { return Date.parse(s.sold_at) >= from; });
      const st = calc.stats(list, calc.opts(items.get(name)));
      const avg = st.cleanAvg != null ? st.cleanAvg : st.rawAvg;
      if (avg > 0) averages.set(name, avg);
      counts.set(name, list.length);
    });
  }
  async function load() {
    const calc = window.__mpa_calc;
    if (!calc || loading || Date.now() - loadedAt < FRESH_MS) return;
    loading = true;
    try {
      const get = function(path) {
        return fetch(calc.url + path, { headers: calc.headers }).then(function(r) { if (!r.ok) throw new Error(r.status); return r.json(); });
      };
      const got = await Promise.all([
        get('/mp_items?select=name,category,custom_value,custom_value_currency&limit=20000'),
        get('/mp_sales?select=item_name,price,sold_at,manual_suspicious&order=sold_at.desc&limit=50000'),
      ]);
      items = new Map(got[0].map(function(r) { return [r.name, r]; }));
      sales = new Map();
      got[1].reverse().forEach(function(r) {
        const l = sales.get(r.item_name);
        if (l) l.push(r); else sales.set(r.item_name, [r]);
      });
      calculate();
      loadedAt = Date.now();
      failed = false;
    } catch (e) {
      failed = true;
      console.warn('[MarktplaatsFilter] prices not loaded:', e);
    }
    loading = false;
    again();
  }

  function discount(offer) {
    const avg = averages.get(nameOf(offer));
    return avg ? (avg - offer.price) / avg * 100 : null;
  }
  const SORTS = {
    discount: function(o) { const p = discount(o); return p == null ? -Infinity : p; },
    traded: function(o) { return counts.get(nameOf(o)) || 0; },
    oldest: function(o) { return -o.offerId; },
  };

  window.__ghk_mpList = function(offers, setOffers) {
    redraw = setOffers;
    const perKind = {};
    let list = offers.filter(function(o) {
      const k = kindOf(o);
      const p = set.min ? discount(o) : null;
      if (set.min && (p == null || p < set.min)) return false;
      perKind[k] = (perKind[k] || 0) + 1; // what you get when you press that kind
      return !set.kinds.size || set.kinds.has(k);
    });
    const value = SORTS[set.sort];
    if (value) {
      list = list.map(function(o) { return [value(o), o]; })
        .sort(function(a, b) { return a[0] === b[0] ? 0 : b[0] > a[0] ? 1 : -1; }).map(function(x) { return x[1]; });
    }
    shown = { perKind: perKind, list: list.length, all: offers.length };
    queueMicrotask(paint);
    return list;
  };
  function again() { if (bar && redraw) redraw(function(m) { return new Map(m); }); }

  window.__ghk_mpBadge = function(offer) {
    const p = discount(offer), r = p == null ? 0 : Math.round(p);
    if (p == null) return { hidden: true };
    const color = r === 0 ? '#70757e' : window.__mpa_calc.color(p);
    return {
      className: '__mpf_badge',
      title: 'Vergeleken met de gemiddelde verkoopprijs, zonder verdachte verkopen',
      children: [r ? (r > 0 ? '-' : '+') + Math.abs(r) + '%' : '0%', ' \u00b7 gem. ' + Math.round(averages.get(nameOf(offer))).toLocaleString('nl-NL') + ' BC'].join(''),
      style: { background: 'color-mix(in srgb, ' + color + ' 50%, transparent)' }, // the text stays solid
    };
  };

  function select(key, options) {
    return '<select class="form-select form-select-sm" data-k="' + key + '">' + options.map(function(o) {
      return '<option value="' + o[0] + '"' + (String(set[key]) === String(o[0]) ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('') + '</select>';
  }
  window.__ghk_mpBar = function(el) {
    if (!el) { bar = null; redraw = null; return; }
    bar = el;
    el.innerHTML = '<div class="__mpf_kinds"></div><div class="__mpf_row">' +
      select('sort', [['', 'Hotelvolgorde'], ['discount', 'Meeste korting'], ['traded', 'Meest verhandeld'], ['oldest', 'Oudste aanbod']]) +
      select('min', [[0, 'Alle kortingen'], [20, '20%+ korting'], [30, '30%+ korting'], [40, '40%+ korting'], [50, '50%+ korting']]) +
      select('days', [[0, 'Gem.: alle tijd'], [90, 'Gem.: 90 dagen'], [30, 'Gem.: 30 dagen'], [10, 'Gem.: 10 dagen'], [1, 'Gem.: vandaag']]) +
      '</div><div class="__mpf_info"></div>';
    el.onclick = function(e) {
      const b = e.target.closest('[data-kind]');
      if (!b) return;
      const k = b.dataset.kind;
      if (k === '*') set.kinds.clear();
      else if (set.kinds.has(k)) set.kinds.delete(k);
      else set.kinds.add(k);
      top();
    };
    el.onchange = function(e) {
      const k = e.target.dataset.k;
      if (!k) return;
      set[k] = k === 'sort' ? e.target.value : Number(e.target.value);
      if (k === 'days') calculate();
      top();
    };
    paint();
    load();
  };
  function top() {
    const grid = bar && bar.parentElement.querySelector('.nitro-catalog-layout-marketplace-grid');
    if (grid) grid.scrollTop = 0;
    load();
    again();
  }
  // The hotel's own order chosen: ours gives way, otherwise that choice seems to do nothing.
  document.addEventListener('change', function(e) {
    if (!bar || !set.sort || e.target.tagName !== 'SELECT' || bar.contains(e.target)) return;
    const shop = bar.closest('.nitro-catalog');
    if (!shop || !shop.contains(e.target)) return;
    set.sort = '';
    bar.querySelector('[data-k=sort]').value = '';
    again();
  }, true);

  function paint() {
    if (!bar || !shown) return;
    const button = function(k, text, on) {
      return '<span data-kind="' + k + '"' + (on ? ' class="aan"' : '') + '>' + text + '</span>';
    };
    const html = button('*', 'Alle', !set.kinds.size) + KINDS.filter(function(k) {
      return shown.perKind[k[0]] || set.kinds.has(k[0]);
    }).map(function(k) { return button(k[0], k[1] + ' <i>' + (shown.perKind[k[0]] || 0) + '</i>', set.kinds.has(k[0])); }).join('');
    const box = bar.querySelector('.__mpf_kinds');
    if (box.__html !== html) box.innerHTML = box.__html = html;
    const needs = set.min || set.sort === 'discount' || set.sort === 'traded';
    let text = '';
    if (failed && !loadedAt) text = 'Prijzen van de site niet geladen: korting is nu onbekend.';
    else if (!loadedAt && needs) text = 'Prijzen laden...';
    else if (shown.list !== shown.all) text = shown.list ? shown.list + ' van ' + shown.all + ' getoond' : 'Niets gevonden met deze filters.';
    bar.querySelector('.__mpf_info').textContent = text;
  }

  function init() {
    const style = document.createElement('style');
    style.textContent =
      '.__mpf{flex:none;display:flex;flex-direction:column;gap:5px}' +
      '.__mpf_kinds{display:flex;flex-wrap:wrap;gap:4px}' +
      '.__mpf_kinds span{padding:3px 8px;border-radius:7px;font-size:12px;line-height:16px;cursor:pointer;user-select:none;white-space:nowrap;background:rgba(108,124,255,.16);color:inherit}' +
      '.__mpf_kinds span:hover{background:rgba(108,124,255,.3)}.__mpf_kinds span.aan{background:#5a60b5;color:#fff}' +
      '.__mpf_kinds i{font-style:normal;font-size:10px;opacity:.65}' +
      '.__mpf_row{display:flex;gap:4px}.__mpf_row select{flex:1 1 0;min-width:0;height:28px;min-height:28px;border-radius:7px;font-size:12px}' +
      '.__mpf_info{font-size:11px;opacity:.8}.__mpf_info:empty{display:none}' +
      '.__mpf_badge{align-self:flex-start;margin-top:2px;padding:0 6px;border-radius:6px;font-size:11px;line-height:16px;font-weight:700;color:#fff;white-space:nowrap}';
    document.head.appendChild(style);
    if (window.__ghk_thema) window.__ghk_thema(style);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

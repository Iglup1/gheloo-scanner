// Hidden in the menu = off. What is under "Verborgen" (content.js, edit mode) does not start at all: the first line
// of its file asks __ghk_uit('id of its row') and stops there, so it makes no requests, timers or listeners.
// A file that serves more rows names them all and only stays off when every one of them is hidden.
// Decided once, when the page loads: putting something back or hiding it counts after a refresh.
//
// Also the arrangements (layouts) as text, to use the same one on another computer:
//   https://www.leet.city/hotel#ghk-layout=<text>   opens the hotel with that arrangement from the first moment
// It has to load before everything that asks (second in manifest.json, after klokken.js).
(function() {
  if (window.__ghk_uit) return;
  const KEY = '__ghk_menu_layout', SAVED = '__ghk_menu_layouts', HASH = /[#&]ghk-layout=([\w-]+)/;
  // Hidden for who never arranged the menu
  const START = ['lokaal', 'masstools', 'friendadder', 'areamover', 'afkbuilder', 'roomdeleter', 'diceundo', 'defaultdesign', 'reeksen'];

  // Only what an arrangement consists of, whatever the text says
  function clean(l) {
    if (!l || typeof l !== 'object' || !l.lists || typeof l.lists !== 'object' || !Array.isArray(l.lists.__hidden)) return null;
    const ids = function(a) { return Array.isArray(a) ? a.filter(function(x) { return typeof x === 'string' && /^\w{1,40}$/.test(x); }).slice(0, 300) : []; };
    const out = { v: Number(l.v) || 0, lists: {}, folders: {}, rail: ids(l.rail) }; // v: content.js brings older ones up to date
    Object.keys(l.lists).slice(0, 200).forEach(function(k) { if (/^[\w:]{1,40}$/.test(k)) out.lists[k] = ids(l.lists[k]); });
    Object.keys(l.folders || {}).slice(0, 100).forEach(function(k) { if (/^\w{1,40}$/.test(k)) out.folders[k] = String(l.folders[k]).slice(0, 30); });
    return out;
  }
  function pack(name, layout) {
    const bytes = new TextEncoder().encode(JSON.stringify({ n: name, l: layout }));
    let s = '';
    bytes.forEach(function(b) { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // Takes the text itself or a whole address with it; null = not an arrangement
  function unpack(text) {
    text = String(text || '').trim();
    const m = HASH.exec(text);
    try {
      const s = atob((m ? m[1] : text).replace(/-/g, '+').replace(/_/g, '/'));
      const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(s, function(c) { return c.charCodeAt(0); })));
      const layout = clean(d.l);
      return layout ? { name: String(d.n || '').trim().slice(0, 30) || 'Layout', layout: layout } : null;
    } catch (_) { return null; }
  }
  function read(key) { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; } }
  function all() {
    const a = read(SAVED);
    return Array.isArray(a) ? a.filter(function(x) { return x && typeof x.name === 'string' && clean(x.layout); }) : [];
  }
  // Same name = replaced. Throws when the browser has no room left
  function keep(name, layout) {
    const a = all(), at = a.findIndex(function(x) { return x.name === name; });
    if (at < 0) a.push({ name: name, layout: layout }); else a[at].layout = layout;
    localStorage.setItem(SAVED, JSON.stringify(a));
  }
  function drop(name) { try { localStorage.setItem(SAVED, JSON.stringify(all().filter(function(x) { return x.name !== name; }))); } catch (_) {} }

  // The list online (tools/gheloo-data/layouts.sql): everyone with Gheloo can read it, only the browser that put one
  // there can replace it or take it away. Asked for when the Layouts part of the menu is opened, never by itself.
  const SITE = 'https://data.databin.uk/rest/v1/', ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6ImdoZWxvby1zZWxmaG9zdCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.9uAMhqRJOL-m_xtTO5duAUOAw-4pKk4LEENcT47crXU';
  function ask(path, body) {
    return fetch(SITE + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', body: body ? JSON.stringify(body) : undefined,
      headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' }
    }).then(function(r) { if (!r.ok) throw new Error('site geeft ' + r.status); return r.json(); });
  }
  function secret() {
    const k = '__ghk_layout_sleutel';
    let v = localStorage.getItem(k);
    if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(24)), function(b) { return b.toString(16).padStart(2, '0'); }).join(''); localStorage.setItem(k, v); }
    return v;
  }
  const online = {
    list: function() {
      return ask('layouts?select=name,layout&order=name').then(function(a) {
        return a.map(function(x) { return { name: String(x.name), layout: clean(x.layout) }; }).filter(function(x) { return x.layout; });
      });
    },
    put: function(name, layout) { return ask('rpc/layout_save', { p_name: name, p_layout: layout, p_key: secret() }); }, // 'ok' | 'bezet' | 'vol'
    drop: function(name) { return ask('rpc/layout_drop', { p_name: name, p_key: secret() }); } // false = put there by another browser
  };

  // Opened with an arrangement in the address: it is the one from now on. The one that was there stays in the list.
  try {
    if (HASH.test(location.hash)) {
      const got = unpack(location.hash), old = clean(read(KEY));
      if (got) {
        if (old && JSON.stringify(old) !== JSON.stringify(got.layout) && !all().some(function(x) { return JSON.stringify(clean(x.layout)) === JSON.stringify(old); })) keep('Vorige indeling', old);
        keep(got.name, got.layout);
        localStorage.setItem(KEY, JSON.stringify(got.layout));
      } else console.warn('[Gheloo] layout in het adres is niet leesbaar');
      history.replaceState(history.state, '', location.pathname + location.search); // a refresh must not put it back again
    }
  } catch (e) { console.warn('[Gheloo] layout uit het adres:', e); }

  // The address pasted in a tab where the hotel is already open changes nothing by itself
  window.addEventListener('hashchange', function() { if (HASH.test(location.hash) && unpack(location.hash)) location.reload(); });

  // An account of the Gheloo Scanner (Scanner/bestanden/farm.js writes this before the hotel opens): the arrangement
  // chosen there, and the tools the scanner works with, which start even when that arrangement hides them
  const FARM = read('__ghk_farm') || {}, NEED = Array.isArray(FARM.nodig) ? FARM.nodig : [];
  if (FARM.layout) {
    const got = unpack(FARM.layout);
    try { if (got) localStorage.setItem(KEY, JSON.stringify(got.layout)); else console.warn('[Gheloo] layout van de scanner is niet leesbaar'); } catch (_) {}
  }

  const saved = clean(read(KEY)), off = new Set(saved ? saved.lists.__hidden : START);
  NEED.forEach(function(id) { off.delete(id); });
  window.__ghk_uit = function() {
    for (let i = 0; i < arguments.length; i++) if (!off.has(arguments[i])) return false;
    return arguments.length > 0;
  };
  window.__ghk_layouts = {
    start: START, nodig: NEED, all: all, keep: keep, drop: drop, unpack: unpack, online: online,
    link: function(name, layout) { return 'https://www.leet.city/hotel#ghk-layout=' + pack(name, layout); }
  };
})();

(function() {
  if (window.__ghk_uit && window.__ghk_uit('sneltoetsen')) return; // hidden in the menu = off
  if (window.__st_isOn) return;

  // Keyboard shortcuts: open (and close again) any Gheloo tool, Gheloo itself or a hotel window.
  // Off until switched on in Settings. Saved as { on: bool, keys: { tool id: 'Alt+G' } }.
  // Several keys together are fine too (Shift+Tab+E). There has to be a Ctrl, Alt, Tab, Scroll Lock, Pause or F-key in it:
  // letters alone, with or without Shift, are what you type in the chat.
  const KEY = '__ghk_sneltoetsen';
  const HOTEL = [['gheloo', 'Gheloo menu'], ['@catalog', 'Shop'], ['@inventory', 'Inventaris'], ['@rooms', 'Navigator'], ['undo', 'Bouwen: ongedaan'], ['redo', 'Bouwen: opnieuw']];
  // The browser keeps these for itself, or you need them while typing
  const TAKEN = /^(Ctrl\+(Shift\+)?[TNW]|Ctrl\+[ACVXZYRFPLDHJ]|Ctrl\+[0-9]|Alt\+F4|Alt\+D|Alt\+Arrow.*|F5|F11|F12|Ctrl\+F[45]|Ctrl\+Shift\+[IJCR]|(Ctrl|Alt)\+(Alt\+)?(Shift\+)?Tab)$/;

  let _set = { on: false, keys: { gheloo: 'Alt+G', pktsender: 'Alt+P', pktlogger: 'Alt+L' } };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.keys && typeof s.keys === 'object') _set = { on: !!s.on, keys: s.keys };
  } catch (_) {}
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {}
    if (window.Gheloo) window.Gheloo.setActive('sneltoetsen_aan', _set.on);
  }

  // The keys that are down right now, in the order they went down: code -> { name, eaten }
  const _down = new Map();
  const MODS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'Dead', 'Process'];
  function label(e) { return e.key === ' ' ? 'Spatie' : e.key === '+' ? 'Plus' : e.key.length === 1 ? e.key.toUpperCase() : e.key; }
  function mods(e) { return (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : ''); }
  function split(c) {
    const m = /^(Ctrl\+)?(Alt\+)?(Shift\+)?/.exec(c)[0];
    return { mods: m, keys: c.slice(m.length).split('+') };
  }
  function same(a, b) { return a.mods === b.mods && a.keys.length === b.keys.length && a.keys.every(function(k) { return b.keys.indexOf(k) !== -1; }); }
  function partOf(a, b) { return a.mods === b.mods && a.keys.length < b.keys.length && a.keys.every(function(k) { return b.keys.indexOf(k) !== -1; }); }
  function allowed(c) {
    const p = split(c);
    if (p.keys.some(function(k) { return /^(F\d{1,2}|ScrollLock|Pause)$/.test(k); }) || /Ctrl|Alt/.test(p.mods)) return true;
    return p.keys.indexOf('Tab') !== -1 && (!!p.mods || p.keys.length > 1);
  }
  // The browser acts on the first key already, so none of the keys may be its own with these modifiers
  function taken(c) { const p = split(c); return p.keys.some(function(k) { return TAKEN.test(p.mods + k); }); }
  function find(c) {
    const p = split(c);
    return Object.keys(_set.keys).find(function(k) { return same(split(_set.keys[k]), p); });
  }
  function release(e) {
    if (_down.has(e.code)) _down.delete(e.code);
    else if (e.key === 'Meta') _down.clear(); // a Mac gives no keyup for the others
  }
  window.addEventListener('blur', function() { _down.clear(); _wait = null; });

  // ── Running ──
  let _busy = null; // the tool being opened, until the next one
  const _panels = {}; // tool id -> its window
  window.__ghk_panelShown = function(el) { if (_busy) _panels[_busy] = el; }; // from content.js
  function run(id) {
    if (id === 'gheloo') { window.Gheloo.toggle(); return; }
    if (id === 'undo' || id === 'redo') { if (window.__ghk_bouw) window.__ghk_bouw(id); return; }
    if (id[0] === '@') { const icon = document.querySelector('.icon-' + id.slice(1)); if (icon) icon.click(); return; }
    const p = _panels[id];
    if (p && p.isConnected && p.style.display !== 'none') { p.style.display = 'none'; return; }
    const tool = (window.__ghk_tools || []).find(function(t) { return t.id === id; });
    if (!tool) return;
    _busy = id;
    tool.run();
  }
  function go(id) { try { run(id); } catch (err) { console.warn('[Sneltoetsen]', id, err); } }
  let _wait = null; // a shortcut that is also the start of a longer one: runs when the keys go up
  window.addEventListener('keydown', function(e) {
    if (!e.key || MODS.indexOf(e.key) !== -1) { if (_catch) stop(e); return; }
    const alt = e.metaKey || e.getModifierState('AltGraph'); // AltGr types a character
    if (e.repeat) { const d = _down.get(e.code); if (_catch || (d && d.eaten)) stop(e); return; }
    const me = { name: label(e), eaten: false };
    if (!alt) _down.set(e.code, me);
    const c = mods(e) + Array.from(_down.values(), function(d) { return d.name; }).join('+');
    if (_catch) { stop(e); if (!alt) caught(e, c); return; }
    if (!_set.on || alt) return;
    const p = split(c), longer = allowed(c) && Object.keys(_set.keys).some(function(k) { return partOf(p, split(_set.keys[k])); });
    // Typing fast, the previous key may still be down: then only the new one counts
    const id = find(c) || (longer ? null : find(mods(e) + me.name));
    if (!id && !longer) return;
    stop(e);
    me.eaten = true;
    _wait = longer ? id : null;
    if (id && !longer) go(id);
  }, true);
  window.addEventListener('keyup', function(e) {
    release(e);
    if (_catch) { stop(e); if (_seen) take(); return; }
    if (_wait) { const id = _wait; _wait = null; go(id); }
  }, true);
  function stop(e) { e.preventDefault(); e.stopImmediatePropagation(); }

  // ── Panel ──
  let panel = null, list = null, search = null, note = null, _catch = null, _seen = '';
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function name(id) { const t = all().find(function(x) { return x[0] === id; }); return t ? t[1] : id; }
  function all() { return HOTEL.concat((window.__ghk_tools || []).filter(function(t) { return t.id !== 'sneltoetsen'; }).map(function(t) { return [t.id, t.title]; })); }
  // Choosing: the keys add up until the first one is let go.
  function caught(e, c) {
    if (e.key === 'Escape') { _catch = null; _seen = note.textContent = ''; render(); return; }
    if (c === 'Backspace' || c === 'Delete') { delete _set.keys[_catch]; _catch = null; _seen = note.textContent = ''; save(); render(); return; }
    _seen = c;
    render();
  }
  function take() {
    const c = _seen;
    _seen = '';
    if (!allowed(c)) { note.textContent = 'Er moet Ctrl, Alt, Tab, Scroll Lock, Pause of een F-toets bij, zoals Alt+G of Shift+Tab+E.'; render(); return; }
    if (taken(c)) { note.textContent = c + ' is al van je browser. Kies een andere.'; render(); return; }
    const other = Object.keys(_set.keys).find(function(k) { return k !== _catch && same(split(_set.keys[k]), split(c)); });
    if (other) delete _set.keys[other];
    note.textContent = other ? c + ' stond op ' + name(other) + ', dat is nu leeg.' : '';
    _set.keys[_catch] = c;
    _set.on = true;
    _catch = null;
    save();
    render();
  }
  function render() {
    const q = search.value.trim().toLowerCase();
    const rows = all().filter(function(t) { return !q || t[1].toLowerCase().indexOf(q) !== -1; });
    rows.sort(function(a, b) { return !!_set.keys[b[0]] - !!_set.keys[a[0]]; }); // the ones in use on top
    const top = list.scrollTop;
    list.textContent = '';
    if (!rows.length) list.appendChild(el('div', '__st_leeg', 'Niets gevonden.'));
    rows.forEach(function(t) {
      const row = el('div', '__st_row'), k = _set.keys[t[0]], on = _catch === t[0];
      row.appendChild(el('span', '__st_naam', t[1]));
      const b = el('span', '__st_toets' + (on ? ' wacht' : k ? ' vol' : ''), on ? _seen || 'Druk toetsen…' : k || 'Kies');
      b.title = 'Klik en druk de toetsen, ook meer tegelijk (Shift+Tab+E). Backspace = weghalen, Esc = stoppen';
      b.addEventListener('click', function() { _catch = on ? null : t[0]; _seen = ''; note.textContent = ''; if (document.activeElement) document.activeElement.blur(); render(); });
      row.appendChild(b);
      list.appendChild(row);
    });
    list.scrollTop = top;
    panel.classList.toggle('uit', !_set.on);
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__st_panel{position:fixed;top:16px;right:16px;width:300px;z-index:1000;user-select:none;font:400 11.5px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__st_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__st_hdr span:first-child{flex:1}' +
      '.__st_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__st_close:hover{color:#eceefb}' +
      '#__st_panel input{display:block;width:calc(100% - 20px);margin:10px 10px 0;box-sizing:border-box;background:#0A0B10;color:#eceefb;border:1px solid #23252f;border-radius:8px;padding:6px 8px;font:inherit;outline:none}#__st_panel input:focus{border-color:#6C7CFF}' +
      '.__st_note{padding:6px 12px 0;color:#f2b27a}.__st_note:empty{display:none}' +
      '.__st_list{max-height:380px;overflow-y:auto;padding:8px 10px;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}#__st_panel.uit .__st_list{opacity:.6}' +
      '.__st_row{display:flex;align-items:center;gap:8px;padding:4px 0}.__st_naam{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__st_leeg{padding:16px 0;text-align:center;color:#82849a}' +
      '.__st_toets{min-width:62px;text-align:center;padding:4px 8px;border-radius:6px;background:#1c1e2a;color:#82849a;cursor:pointer}.__st_toets:hover{background:#2a2c38}.__st_toets.vol{color:#A6B0FF}.__st_toets.wacht{background:#6C7CFF;color:#0A0B10}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = '__st_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__st_hdr'), close = el('span', '__st_close', '×');
    hdr.appendChild(el('span', '', 'Sneltoetsen'));
    hdr.appendChild(close);
    search = el('input');
    search.placeholder = 'Zoek een tool';
    note = el('div', '__st_note');
    list = el('div', '__st_list');
    [hdr, search, note, list].forEach(function(e) { panel.appendChild(e); });
    document.body.appendChild(panel);
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { search.addEventListener(t, function(e) { e.stopPropagation(); }); }); // hotel hotkeys
    search.addEventListener('input', render);
    close.addEventListener('click', function() { _catch = null; panel.style.display = 'none'; });
    document.addEventListener('mousedown', function(e) { if (_catch && !panel.contains(e.target)) { _catch = null; render(); } }, true);
    window.__ghk_makeDraggable(panel, hdr, '__ghk_st_pos', function(e) { return e.target === close; });
    save();
  }
  // Does this key belong to a shortcut you chose, or are you choosing one now? (ongedaan.js: Pause and Delete)
  window.__st_neemt = function(k) { return !!_catch || _set.on && Object.keys(_set.keys).some(function(id) { return _set.keys[id] === k; }); };
  window.__st_isOn = function() { return _set.on; };
  window.__st_toggle = function() { _set.on = !_set.on; save(); if (panel) render(); };
  window.__st_render = function() { if (panel) render(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

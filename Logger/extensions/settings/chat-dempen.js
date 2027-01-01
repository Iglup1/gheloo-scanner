// Chat Dempen (Interaction > Chat): hides incoming chat of players, bots and wired, each with its
// own switch, except from the names on the list. Only in this client; nothing is sent.
// Wired has no packet of its own: it arrives as normal chat on somebody's avatar (see isWired).
// Your own chat always stays, also the whispers the hotel sends to you on your own avatar.
(function () {
  if (window.__ghk_uit && window.__ghk_uit('mutechat')) return; // hidden in the menu = off
  if (window.__ghk_dempen) return;
  const KEY = '__ghk_mutechat_settings'; // same key as the old all-or-nothing switch: { on }
  const KINDS = [['spelers', 'Spelers', 'Praten, roepen en fluisteren van anderen'], ['bots', 'Bots en huisdieren', 'Alles wat een bot of huisdier zegt'],
    ['wired', 'Wired', 'Berichten van wired, ook op je eigen poppetje']];
  const cfg = { on: false, spelers: true, bots: true, wired: true, namen: [] };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  if (!Array.isArray(cfg.namen)) cfg.namen = [];
  const low = function (s) { return String(s).trim().toLowerCase(); };

  const WIRED_STYLE = 34; // measured: the server gives every wired message this bubble and turns 34 from a player into 0
  function isWired(m) { return m.style === WIRED_STYLE; }

  function parse(raw) {
    const r = window.makeReader(raw);
    if (!r) return null;
    const m = { index: r.int(), text: r.str() };
    r.int(); // gesture
    m.style = r.int();
    return m;
  }
  // true = do not show this message
  function mutes(raw) {
    if (!cfg.on) return false;
    let m = null;
    try { m = parse(raw); } catch (_) {}
    if (!m) return false;
    if (isWired(m)) return cfg.wired;
    const u = window.Room && window.Room.users && window.Room.users[m.index];
    if (u && u.isUser && window._selfName && low(u.name) === low(window._selfName)) return false;
    if (u && cfg.namen.some(function (n) { return low(n) === low(u.name); })) return false;
    return u && (u.isBot || u.isPet) ? cfg.bots : cfg.spelers;
  }

  // One filter per packet for good; ws.js asks it on both socket paths. Another tool's filter keeps working.
  function hook() {
    Object.keys(window.PKT && window.PKT.IN || {}).forEach(function (id) {
      if (['Chat', 'Shout', 'Whisper'].indexOf(window.shortName(window.PKT.IN[id], 'IN')) < 0) return;
      const prev = window._blockIncomingFilters[id];
      window._blockIncomingFilters[id] = function (raw) {
        return mutes(raw) || (typeof prev === 'function' ? prev(raw) : !!prev);
      };
    });
  }

  function apply() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) {}
    if (window.Gheloo) { window.Gheloo.setActive('mutechat', cfg.on); window.Gheloo.setActive('mutechat_aan', cfg.on); }
    draw();
  }
  function add(text) {
    String(text).split(/[,;]/).forEach(function (n) {
      n = n.trim();
      if (n && !cfg.namen.some(function (x) { return low(x) === low(n); })) cfg.namen.push(n);
    });
    apply();
  }

  // ── Panel ─────────────────────────────────────────────────────────────────────────
  let panel = null, list = null, names = null, input = null, inRoom = null;
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function row(key, title, sub) {
    const on = cfg[key], b = el('button', '__cd_row' + (on ? ' aan' : '')), text = el('span', '__cd_naam', title);
    b.type = 'button'; b.dataset.k = key;
    b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(on));
    text.appendChild(el('small', '', sub));
    b.appendChild(text); b.appendChild(el('span', '__cd_knop'));
    b.addEventListener('click', function () { cfg[key] = !cfg[key]; apply(); });
    return b;
  }
  function draw() {
    if (!panel) return;
    list.textContent = '';
    list.appendChild(row('on', 'Chat dempen', cfg.on ? 'Staat aan' : 'Staat uit, je ziet alles'));
    list.appendChild(el('div', '__cd_groep', 'Wat dempen'));
    const kinds = el('div', cfg.on ? '' : '__cd_uit');
    KINDS.forEach(function (k) { kinds.appendChild(row(k[0], k[1], k[2])); });
    list.appendChild(kinds);
    names.textContent = '';
    cfg.namen.forEach(function (n) {
      const c = el('span', '__cd_chip', n), x = el('button', '', '×');
      x.type = 'button'; x.title = n + ' weghalen';
      x.addEventListener('click', function () { cfg.namen = cfg.namen.filter(function (y) { return y !== n; }); apply(); });
      c.appendChild(x); names.appendChild(c);
    });
    if (!cfg.namen.length) names.appendChild(el('span', '__cd_leeg', 'Nog niemand'));
  }
  function suggest() { // names in the room, bots included
    inRoom.textContent = '';
    Object.values(window.Room && window.Room.users || {}).forEach(function (u) {
      if (!u.name || u.name === window._selfName || cfg.namen.some(function (n) { return low(n) === low(u.name); })) return;
      const o = el('option'); o.value = u.name; inRoom.appendChild(o);
    });
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__cd_panel{position:fixed;top:16px;right:16px;width:290px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__cd_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__cd_hdr span:first-child{flex:1}' +
      '.__cd_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__cd_close:hover{color:#eceefb}' +
      '.__cd_body{padding:8px 10px 12px}.__cd_groep{padding:10px 6px 6px;color:#82849a;font-size:11px}.__cd_uitleg{padding:8px 6px 0;color:#82849a;font-size:11px}.__cd_uit{opacity:.5}' +
      '.__cd_row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 6px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}' +
      '.__cd_row:hover{background:#1c1e2a}.__cd_naam{flex:1}.__cd_naam small{display:block;color:#82849a;font-size:11px;margin-top:1px}' +
      '.__cd_row:focus-visible,.__cd_add button:focus-visible,.__cd_chip button:focus-visible{outline:2px solid #6C7CFF}' +
      '.__cd_knop{position:relative;width:34px;height:18px;flex-shrink:0;border-radius:9px;background:#2a2c38;transition:background .15s}' +
      '.__cd_knop:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .15s}' +
      '.__cd_row.aan .__cd_knop{background:#6C7CFF}.__cd_row.aan .__cd_knop:after{transform:translateX(16px)}' +
      '.__cd_names{display:flex;flex-wrap:wrap;gap:5px;padding:0 6px 8px;max-height:120px;overflow-y:auto}.__cd_leeg{color:#82849a}' +
      '.__cd_chip{display:inline-flex;align-items:center;gap:2px;padding:3px 4px 3px 9px;border-radius:8px;background:#23252f}' +
      '.__cd_chip button{border:0;border-radius:5px;background:none;color:#82849a;font:inherit;font-size:14px;line-height:1;padding:1px 5px;cursor:pointer}.__cd_chip button:hover{color:#eceefb}' +
      '.__cd_add{display:flex;gap:6px;padding:0 6px}.__cd_add input{flex:1;min-width:0;border:1px solid #23252f;border-radius:8px;padding:7px 9px;background:#0A0B10;color:#eceefb;font:inherit;outline:none}.__cd_add input:focus{border-color:#6C7CFF}' +
      '.__cd_add button{border:0;border-radius:8px;padding:7px 11px;background:#23252f;color:#eceefb;font:inherit;cursor:pointer}.__cd_add button:hover{background:#2a2c38}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = '__cd_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__cd_hdr'), close = el('span', '__cd_close', '×'), body = el('div', '__cd_body');
    hdr.appendChild(el('span', '', 'Chat dempen')); hdr.appendChild(close);
    list = el('div'); names = el('div', '__cd_names');
    const form = el('div', '__cd_add'), plus = el('button', '', 'Toevoegen');
    input = el('input'); input.placeholder = 'Naam van speler of bot'; input.setAttribute('list', '__cd_inroom'); input.autocomplete = 'off';
    inRoom = el('datalist'); inRoom.id = '__cd_inroom'; plus.type = 'button';
    form.appendChild(input); form.appendChild(plus); form.appendChild(inRoom);
    body.appendChild(list); body.appendChild(el('div', '__cd_groep', 'Nooit dempen')); body.appendChild(names); body.appendChild(form);
    body.appendChild(el('div', '__cd_uitleg', 'Je eigen chat zie je altijd. Alleen op jouw scherm.'));
    panel.appendChild(hdr); panel.appendChild(body);
    document.body.appendChild(panel);
    function send() { const v = input.value; input.value = ''; add(v); }
    plus.addEventListener('click', send);
    input.addEventListener('focus', suggest);
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { // typing here must not reach the hotel's chat field
      input.addEventListener(t, function (e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') send(); });
    });
    close.addEventListener('click', function () { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_cd_pos', function (e) { return e.target === close; });
    apply();
  }
  window.__ghk_dempen = { cfg: cfg, apply: apply, add: add, mutes: mutes, toggle: function () { cfg.on = !cfg.on; apply(); } };
  hook();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

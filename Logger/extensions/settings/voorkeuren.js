(function() {
  if (window.__ghk_uit && window.__ghk_uit('voorkeuren')) return; // hidden in the menu = off
  if (window.__vk_render) return;

  // "Mijn voorkeuren" of www.leet.city/settings, inside the hotel. Same requests as that page: read
  // from /api/auth/data, saved one by one with /api/player/preferences, signed with the website login
  // of this browser (localStorage browser_token). That token only ever goes to the hotel's own site.
  // With several accounts in one browser that login can be another one than the player in this tab:
  // then nothing can be changed here.
  // [key, text, group]; the hide* ones are stored the other way round.
  const ROWS = [
    ['allowFriendRequests', 'Vriendenverzoeken krijgen', 'Contact'],
    ['allowFriendAlerts', 'Melding als vrienden on- of offline gaan', 'Contact'],
    ['allowWhisper', 'Anderen mogen fluisteren', 'Contact'],
    ['allowTrade', 'Anderen mogen een ruil starten', 'Contact'],
    ['allowGifts', 'Anderen mogen cadeaus sturen', 'Contact'],
    ['allowFollow', 'Anderen mogen je volgen', 'Contact'],
    ['allowMimic', 'Anderen mogen je look kopiëren', 'Contact'],
    ['hideFriends', 'Je vrienden op je profiel', 'Zichtbaar voor anderen'],
    ['hideOnline', 'Je online status', 'Zichtbaar voor anderen'],
    ['hideLastOnline', 'Wanneer je laatst gezien bent', 'Zichtbaar voor anderen'],
  ];
  let _set = null, _name = '', _busy = '', _note = '', _asked = 0;

  async function api(path, body) {
    const token = localStorage.getItem('browser_token');
    if (!token) throw new Error('login');
    const res = await fetch('/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { accept: 'application/json', 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: body && JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) throw new Error('login');
    if (res.status === 429) throw new Error('busy');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res;
  }
  async function read() {
    const mine = ++_asked, d = await (await api('auth/data')).json();
    if (mine !== _asked) return;
    _set = d.playerSettings || null;
    _name = d.username || '';
  }
  function failed(e) {
    _note = e.message === 'login' ? 'Je bent niet ingelogd op de Leet-site. Log daar in en open dit opnieuw.' :
      e.message === 'busy' ? 'Even te veel na elkaar. Wacht een paar tellen en probeer opnieuw.' : 'Lukt nu niet, probeer het zo opnieuw.';
    console.warn('[Voorkeuren]', e);
  }
  function wrong() { return !!(_name && window._selfName && _name.toLowerCase() !== window._selfName.toLowerCase()); }
  function shown(key) { return /^hide/.test(key) ? !_set[key] : !!_set[key]; }
  async function change(key) {
    if (_busy || !_set || wrong()) return;
    const want = !_set[key];
    _busy = key; _note = ''; draw();
    try {
      await api('player/preferences', { key: key, value: want });
      if (key === 'allowTrade' && window.__ghk_ruilStaat) window.__ghk_ruilStaat(want);
      _set[key] = want; // no reading back: Leet refuses more than about ten requests in a row
    } catch (e) { failed(e); }
    _busy = ''; draw();
  }

  let panel = null, list = null;
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function draw() {
    list.textContent = '';
    const note = wrong() ? 'Op de Leet-site ben je ingelogd als ' + _name + ', hier als ' + window._selfName + '. Log op de site in met dit account.' : _note;
    if (note) list.appendChild(el('div', '__vk_note', note));
    if (!_set) { if (!note) list.appendChild(el('div', '__vk_leeg', 'Laden…')); return; }
    let group = '';
    ROWS.forEach(function(r) {
      if (typeof _set[r[0]] !== 'boolean') return; // Leet took this one away
      if (r[2] !== group) list.appendChild(el('div', '__vk_groep', group = r[2]));
      const on = shown(r[0]), row = el('button', '__vk_row' + (on ? ' aan' : '') + (_busy === r[0] ? ' bezig' : ''));
      row.type = 'button';
      row.dataset.key = r[0];
      row.disabled = wrong();
      row.setAttribute('role', 'switch');
      row.setAttribute('aria-checked', String(on));
      row.appendChild(el('span', '__vk_naam', r[1]));
      row.appendChild(el('span', '__vk_knop'));
      row.addEventListener('click', function() { change(r[0]); });
      list.appendChild(row);
    });
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__vk_panel{position:fixed;top:16px;right:16px;width:310px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__vk_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__vk_hdr span:first-child{flex:1}' +
      '.__vk_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__vk_close:hover{color:#eceefb}' +
      '.__vk_list{padding:6px 10px 12px}.__vk_groep{padding:10px 6px 4px;color:#82849a;font-size:11px}' +
      '.__vk_note{margin:8px 4px 4px;color:#f2b27a;line-height:1.45}.__vk_leeg{padding:20px 0;text-align:center;color:#82849a}' +
      '.__vk_row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 6px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}' +
      '.__vk_row:hover{background:#1c1e2a}.__vk_row:focus-visible{outline:2px solid #6C7CFF}.__vk_row:disabled{opacity:.5;cursor:default}.__vk_row.bezig{opacity:.6}.__vk_naam{flex:1}' +
      '.__vk_knop{position:relative;width:34px;height:18px;flex-shrink:0;border-radius:9px;background:#2a2c38;transition:background .15s}' +
      '.__vk_knop:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .15s}' +
      '.__vk_row.aan .__vk_knop{background:#6C7CFF}.__vk_row.aan .__vk_knop:after{transform:translateX(16px)}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = '__vk_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__vk_hdr'), close = el('span', '__vk_close', '×');
    hdr.appendChild(el('span', '', 'Accountvoorkeuren'));
    hdr.appendChild(close);
    list = el('div', '__vk_list');
    panel.appendChild(hdr);
    panel.appendChild(list);
    document.body.appendChild(panel);
    close.addEventListener('click', function() { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_vk_pos', function(e) { return e.target === close; });
  }
  // Every time the window opens: it may have been changed on the site
  window.__vk_render = async function() {
    if (!panel) return;
    _note = '';
    draw();
    try { await read(); } catch (e) { _set = null; failed(e); }
    draw();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

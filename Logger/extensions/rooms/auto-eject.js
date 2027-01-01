// Auto Eject (Rooms): a list of names and a list of groups. When one of them comes into the room you leave by yourself:
// say :exit (games with wired), go to the hotel view, or go to another room. When one of them
// leaves the room, your own packet is sent (same text as in the Packet Sender).
// The server only reports people leaving while you are in that room yourself.
(function () {
  if (window.__ghk_uit && window.__ghk_uit('autoeject')) return; // hidden in the menu = off
  if (window.__ghk_eject) return;
  const KEY = '__ghk_auto_eject', GAP_MS = 1000; // two of them at once = one reaction
  const HOW = [['zeg', 'Zeggen'], ['hotel', 'Hotel'], ['kamer', 'Kamer'], ['niets', 'Niets']];
  const cfg = { on: false, namen: [], groepen: [], hoe: 'zeg', tekst: ':exit', kamer: '', kamerNaam: '', alBinnen: false, uit: true, pakket: '' };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  if (!Array.isArray(cfg.namen)) cfg.namen = [];
  if (!Array.isArray(cfg.groepen)) cfg.groepen = []; // group names or numbers
  const low = function (s) { return String(s || '').trim().toLowerCase(); };
  // Every open hotel tab has its own cfg. Only what changed in this tab is written, so an older tab
  // does not put its own old values (such as off) back over a change made in another tab.
  const _saved = {};
  Object.keys(cfg).forEach(function (k) { _saved[k] = JSON.stringify(cfg[k]); });
  const save = function () {
    const changed = Object.keys(cfg).filter(function (k) { return JSON.stringify(cfg[k]) !== _saved[k]; });
    if (!changed.length) return;
    try {
      let now = {};
      try { now = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) {}
      changed.forEach(function (k) { now[k] = cfg[k]; });
      localStorage.setItem(KEY, JSON.stringify(now));
      changed.forEach(function (k) { _saved[k] = JSON.stringify(cfg[k]); });
    } catch (_) {}
  };

  function outId(name) {
    for (const id in window.PKT.OUT) if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return +id;
    return null;
  }
  // null = fine, otherwise what is wrong with the packet text
  function wrong(text) {
    if (!String(text).trim()) return 'Nog geen pakket ingevuld';
    const list = window.__snd_parse ? window.__snd_parse(text.trim()) : [];
    if (!list.length) return 'Een pakket begint met {out:Naam}';
    const bad = list.find(function (p) { return p.id === null; });
    return bad ? 'Onbekend pakket: ' + bad.name : null;
  }
  // The packet in plain words: Chat "hallo", 0
  function inWords(text) {
    return window.__snd_parse(text.trim()).map(function (p) {
      const v = (p.payload.match(/\{s:"(?:\\.|[^"\\])*"\}|\{[a-zA-Z]+:[^{}]*\}/g) || []).map(function (t) { return t.slice(t.indexOf(':') + 1, -1); });
      return p.name + (v.length ? ' met ' + v.join(', ') : '');
    }).join(' + ');
  }
  function sendOwn() {
    if (wrong(cfg.pakket)) return false;
    return window.__snd_parse(cfg.pakket.trim()).every(function (p) { return window.sendPacket(p.dir, p.id, p.payload); });
  }

  let _last = -GAP_MS;
  function eject(name, why) {
    if (cfg.hoe === 'niets' || performance.now() - _last < GAP_MS) return;
    let did;
    if (cfg.hoe === 'zeg') {
      if (!cfg.tekst.trim()) return note(name + ' ' + why + ', maar er is geen tekst ingevuld');
      window.Game.say(cfg.tekst.trim()); did = '"' + cfg.tekst.trim() + '" gezegd';
    } else if (cfg.hoe === 'hotel') {
      window.sendPacket('OUT', outId('Quit')); did = 'naar hotel-overzicht';
    } else {
      const id = parseInt(cfg.kamer, 10);
      if (!id) return note(name + ' ' + why + ', maar er is geen kamer ingevuld');
      if (id === window.Room.id) return note(name + ' ' + why + ', je bent al in die kamer');
      window.sendPacket('OUT', outId('OpenFlatConnection'), '{i:' + id + '}{b:false}{b:false}');
      did = 'naar kamer ' + (cfg.kamerNaam || id);
    }
    _last = performance.now();
    note(name + ' ' + why + ': ' + did);
  }

  // Who is here: index -> { id, name, groups, fresh }. Kept here because Room.users has already
  // dropped someone when UserRemove arrives. Entering a room: RoomReady, Users (you), RoomEntryInfo,
  // Users (everybody inside), UserUpdate. Everyone after that really walks in.
  let _here = {}, _phase = 0; // 0 loading, 1 RoomEntryInfo seen, 2 list received, 3 in the room
  const isListed = function (name) { return cfg.namen.some(function (x) { return low(x) === low(name); }); };
  // Why somebody counts: '' = on the names list, ' (groep X)' = through a group, null = not
  function reason(u) {
    if (low(u.name) === low(window._selfName)) return null;
    if (isListed(u.name)) return '';
    const g = u.groups.find(function (g) { return cfg.groepen.some(function (x) { return low(x) === low(g.name) || low(x) === String(g.id); }); });
    return g ? ' (groep ' + g.name + ')' : null;
  }
  function check(u) {
    const why = u.fresh && cfg.on ? reason(u) : null;
    if (why === null) return;
    const how = u.fresh; u.fresh = null;
    eject(u.name + why, how);
  }
  const reset = function (p) { if (p.direction === 'IN') { _here = {}; _phase = 0; _queue = []; } };
  window.onPacket('RoomReady', reset);
  window.onPacket('CloseConnection', reset);
  window.onPacket('RoomEntryInfo', function (p) { if (p.direction === 'IN' && _phase === 0) _phase = 1; });
  window.onPacket('UserUpdate', function (p) { if (p.direction === 'IN' && _phase === 2) _phase = 3; });
  window.onPacket('Users', function (p) {
    if (p.direction !== 'IN' || !p.parsed) return;
    const how = _phase === 3 ? 'kwam binnen' : cfg.alBinnen ? 'was al binnen' : null;
    if (_phase === 1) _phase = 2;
    p.parsed.users.forEach(function (x) {
      if (!x.isUser) return;
      const old = Object.keys(_here).find(function (i) { return _here[i].id === x.id; });
      if (old !== undefined) { const u = _here[old]; delete _here[old]; _here[x.index] = u; return; } // the server also repeats people who are already in
      // Users only tells the favourite group; the others come from the profile (scan)
      const u = _here[x.index] = { id: x.id, name: x.name, groups: x.groupId > 0 ? [{ id: x.groupId, name: x.favoriteGroup }] : [], asked: false, fresh: cfg.on ? how : null };
      check(u);
    });
    scan();
  });
  window.onPacket('UserRemove', function (p) {
    if (p.direction !== 'IN' || !p.parsed) return;
    const u = _here[p.parsed.index];
    delete _here[p.parsed.index];
    const why = u && cfg.on && cfg.uit ? reason(u) : null;
    if (why === null) return;
    note(u.name + why + ' ging weg: ' + (sendOwn() ? 'pakket gestuurd' : 'niets gestuurd (' + (wrong(cfg.pakket) || 'geen verbinding').toLowerCase() + ')'));
  });

  // All groups of the people here, from their profile (answer in about 30 ms). One question per
  // 50 ms. Receiving a profile opens its window, so the answers to our own questions are held back.
  let _queue = [], _timer = null;
  const _asked = {}; // user id -> time of our question
  function scan() {
    if (!cfg.on || !cfg.groepen.length) return;
    Object.values(_here).forEach(function (u) {
      if (u.asked || low(u.name) === low(window._selfName)) return;
      u.asked = true;
      if (u.fresh === 'kwam binnen') _queue.unshift(u); else _queue.push(u);
    });
    if (!_timer) next();
  }
  function next() {
    _timer = null;
    const u = _queue.shift();
    if (!u) return;
    _asked[u.id] = performance.now();
    window.sendPacket('OUT', outId('GetExtendedProfile'), '{i:' + u.id + '}{b:false}');
    _timer = setTimeout(next, 50);
  }
  function readGroups(raw) {
    const r = window.makeReader(raw), list = [];
    r.int(); r.str(); r.str(); r.str(); r.str(); // id, name, figure, motto, registered
    r.int(); r.int(); r.bool(); r.bool(); r.bool(); // score, friends, is friend, asked, online
    for (let n = r.int(); n > 0; n--) {
      list.push({ id: r.int(), name: r.str() });
      r.str(); r.str(); r.str(); r.bool(); r.int(); r.bool(); // badge, 2 colours, favourite, owner, forum
    }
    return list;
  }
  Object.keys(window.PKT && window.PKT.IN || {}).forEach(function (id) {
    if (window.shortName(window.PKT.IN[id], 'IN') !== 'ExtendedProfile') return;
    const prev = window._blockIncomingFilters[id];
    window._blockIncomingFilters[id] = function (raw) {
      let ours = false;
      try {
        const uid = window.makeReader(raw).int();
        ours = performance.now() - _asked[uid] < 5000;
        if (ours) {
          delete _asked[uid];
          const u = Object.values(_here).find(function (x) { return x.id === uid; });
          if (u) { u.groups = readGroups(raw); check(u); }
        }
      } catch (e) { console.warn('[Auto Eject] profiel niet gelezen', e); }
      return (typeof prev === 'function' ? prev(raw) : !!prev) || ours;
    };
  });

  // ── Panel ─────────────────────────────────────────────────────────────────────────
  let panel = null, E = {}, _log = [];
  function note(text) {
    _log.unshift(new Date().toLocaleTimeString('nl-BE') + '  ' + text);
    _log.length = Math.min(_log.length, 4);
    if (E.log) E.log.textContent = _log.join('\n');
  }
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    if (tag === 'button') e.type = 'button';
    return e;
  }
  function apply() {
    save(); scan();
    if (window.Gheloo) { window.Gheloo.setActive('autoeject', cfg.on); window.Gheloo.setActive('autoeject_aan', cfg.on); }
    draw();
  }
  function add(text, key) {
    const list = cfg[key || 'namen'];
    String(text).split(/[,;\n]/).forEach(function (n) {
      n = n.trim();
      if (n && !list.some(function (x) { return low(x) === low(n); })) list.push(n);
    });
    apply();
  }
  // Chips + input for one of the lists; suggest() gives the names to choose from
  function listBox(key, placeholder, empty, suggest) {
    const box = el('div'), chips = el('div', '__ej_names'), form = el('div', '__ej_lijn'), plus = el('button', '__ej_btn', 'Toevoegen'), opts = el('datalist'), i = field('input', placeholder);
    opts.id = '__ej_kies_' + key; i.setAttribute('list', opts.id);
    const send = function () { const v = i.value; i.value = ''; add(v, key); };
    plus.addEventListener('click', send);
    i.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
    i.addEventListener('focus', function () {
      opts.textContent = '';
      new Set(suggest()).forEach(function (n) { const o = el('option'); o.value = n; opts.appendChild(o); });
    });
    form.append(i, plus, opts); box.append(chips, form);
    box._draw = function () {
      chips.textContent = '';
      cfg[key].forEach(function (n) {
        const c = el('span', '__ej_chip', n), x = el('button', '', '×');
        x.title = n + ' weghalen';
        x.addEventListener('click', function () { cfg[key] = cfg[key].filter(function (y) { return y !== n; }); apply(); });
        c.appendChild(x); chips.appendChild(c);
      });
      if (!cfg[key].length) chips.appendChild(el('span', '__ej_leeg', empty));
    };
    return box;
  }
  function sw(key, title, sub) {
    const b = el('button', '__ej_row'), t = el('span', '__ej_naam', title);
    b.setAttribute('role', 'switch');
    t.appendChild(el('small', '', sub));
    b.append(t, el('span', '__ej_knop'));
    b.addEventListener('click', function () { cfg[key] = !cfg[key]; apply(); });
    b._draw = function () { b.classList.toggle('aan', cfg[key]); b.setAttribute('aria-checked', String(cfg[key])); };
    return b;
  }
  function field(tag, placeholder, onInput) {
    const i = el(tag, '__ej_in');
    i.placeholder = placeholder; i.autocomplete = 'off'; i.spellcheck = false;
    ['keydown', 'keyup', 'keypress'].forEach(function (t) { i.addEventListener(t, function (e) { e.stopPropagation(); }); }); // not into the hotel's chat field
    if (onInput) i.addEventListener('input', function () { onInput(i.value); save(); draw(); });
    return i;
  }
  function draw() {
    if (!panel) return;
    [E.on, E.al, E.uit, E.namen, E.groepen].forEach(function (b) { b._draw(); });
    E.tabs.forEach(function (b) { const is = b.dataset.k === cfg.hoe; b.classList.toggle('aan', is); b.setAttribute('aria-pressed', String(is)); });
    E.tekst.style.display = cfg.hoe === 'zeg' ? '' : 'none';
    E.kamerRij.style.display = cfg.hoe === 'kamer' ? '' : 'none';
    E.uitleg.textContent = cfg.hoe === 'zeg' ? 'Zegt dit in de chat. Werkt in kamers waar de wired erop reageert.'
      : cfg.hoe === 'hotel' ? 'Je verlaat de kamer en staat in het hotel-overzicht.'
      : cfg.hoe === 'kamer' ? (cfg.kamerNaam ? 'Je gaat naar: ' + cfg.kamerNaam : 'Het nummer van de kamer waar je heen wil.')
      : 'Alleen het pakket bij weggaan werkt dan.';
    E.uitVak.style.display = cfg.uit ? '' : 'none';
    const bad = wrong(cfg.pakket), leeg = !cfg.pakket.trim();
    E.fout.className = '__ej_stand' + (leeg ? '' : bad ? ' fout' : ' goed');
    E.fout.textContent = leeg ? 'Nog leeg: er wordt niets gestuurd' : bad ? bad : 'Klaar. Stuurt: ' + inWords(cfg.pakket);
    E.test.disabled = !!bad; E.vb.style.display = leeg ? '' : 'none';
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__ej_panel{position:fixed;top:16px;right:16px;width:300px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}#__ej_panel *{box-sizing:border-box}' +
      '.__ej_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__ej_hdr span:first-child{flex:1}' +
      '.__ej_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__ej_close:hover{color:#eceefb}' +
      '.__ej_body{padding:8px 10px 12px;max-height:calc(100vh - 90px);overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}' +
      '.__ej_groep{padding:12px 6px 6px;color:#82849a;font-size:11px}.__ej_uitleg{padding:6px 6px 2px;color:#82849a;font-size:11px}.__ej_stand{padding:5px 6px 0;color:#82849a;font-size:11px;overflow-wrap:anywhere}.__ej_stand.fout{color:#ff8f96}.__ej_stand.goed{color:#2ecc71}' +
      '.__ej_row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 6px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}.__ej_row:hover{background:#1c1e2a}' +
      '.__ej_naam{flex:1}.__ej_naam small{display:block;color:#82849a;font-size:11px;margin-top:1px}' +
      '.__ej_knop{position:relative;width:34px;height:18px;flex-shrink:0;border-radius:9px;background:#2a2c38;transition:background .15s}.__ej_knop:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .15s}' +
      '.__ej_row.aan .__ej_knop{background:#6C7CFF}.__ej_row.aan .__ej_knop:after{transform:translateX(16px)}' +
      '.__ej_names{display:flex;flex-wrap:wrap;gap:5px;padding:0 6px 8px;max-height:100px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}.__ej_leeg{color:#82849a}' +
      '.__ej_chip{display:inline-flex;align-items:center;gap:2px;padding:3px 4px 3px 9px;border-radius:8px;background:#23252f}.__ej_chip button{border:0;border-radius:5px;background:none;color:#82849a;font:inherit;font-size:14px;line-height:1;padding:1px 5px;cursor:pointer}.__ej_chip button:hover{color:#eceefb}' +
      '.__ej_lijn{display:flex;gap:6px;padding:0 6px}.__ej_in{flex:1;width:100%;min-width:0;border:1px solid #23252f;border-radius:8px;padding:7px 9px;background:#0A0B10;color:#eceefb;font:inherit;outline:none;user-select:text}.__ej_in:focus{border-color:#6C7CFF}.__ej_in::placeholder{color:#5c5e6b}' +
      'textarea.__ej_in{height:52px;resize:vertical;font:11px monospace}' +
      '.__ej_btn{flex-shrink:0;border:0;border-radius:8px;padding:7px 11px;background:#23252f;color:#eceefb;font:inherit;cursor:pointer}.__ej_btn:hover{background:#2a2c38}.__ej_btn:disabled{opacity:.45;cursor:default}' +
      '.__ej_tabs{display:flex;gap:4px;margin:0 6px 8px;padding:3px;border-radius:9px;background:#0A0B10}.__ej_tabs button{flex:1;padding:6px 2px;border:0;border-radius:7px;background:none;color:#82849a;font:inherit;cursor:pointer}.__ej_tabs button:hover{color:#eceefb}.__ej_tabs button.aan{background:#23252f;color:#eceefb}' +
      '.__ej_log{padding:0 6px;color:#82849a;font-size:11px;line-height:1.5;white-space:pre-wrap}#__ej_panel button:focus-visible{outline:2px solid #6C7CFF}';
    document.head.appendChild(style);
    panel = el('div'); panel.id = '__ej_panel'; panel.style.display = 'none';
    const hdr = el('div', '__ej_hdr'), close = el('span', '__ej_close', '×'), body = el('div', '__ej_body');
    hdr.append(el('span', '', 'Auto Eject'), close);

    E.on = sw('on', 'Auto Eject', 'Let op de namen en groepen hieronder');
    const others = function () { return Object.values(window.Room.users).filter(function (u) { return u.isUser && u.name !== window._selfName; }); };
    E.namen = listBox('namen', 'Naam, of meer met komma\'s', 'Nog niemand', function () { return others().map(function (u) { return u.name; }).filter(function (n) { return !isListed(n); }); });
    E.groepen = listBox('groepen', 'Naam of nummer van de groep', 'Nog geen groep', function () { return others().map(function (u) { return u.favoriteGroup; }).filter(Boolean); });

    const tabs = el('div', '__ej_tabs');
    E.tabs = HOW.map(function (h) {
      const b = el('button', '', h[1]); b.dataset.k = h[0];
      b.addEventListener('click', function () { cfg.hoe = h[0]; apply(); });
      tabs.appendChild(b); return b;
    });
    E.tekst = el('div', '__ej_lijn');
    const tekst = field('input', ':exit', function (v) { cfg.tekst = v; });
    tekst.value = cfg.tekst; tekst.maxLength = 85; E.tekst.appendChild(tekst);
    E.kamerRij = el('div', '__ej_lijn');
    const kamer = field('input', 'Kamernummer', function (v) { cfg.kamer = (v.match(/\d+/) || [''])[0]; cfg.kamerNaam = ''; });
    kamer.value = cfg.kamer;
    const deze = el('button', '__ej_btn', 'Deze kamer');
    deze.title = 'De kamer waar je nu bent';
    deze.addEventListener('click', function () { if (!window.Room.id) return; cfg.kamer = kamer.value = String(window.Room.id); cfg.kamerNaam = window.Room.name || ''; apply(); });
    E.kamerRij.append(kamer, deze);
    E.uitleg = el('div', '__ej_uitleg');
    E.al = sw('alBinnen', 'Ook als ze er al zijn', 'Wanneer jij zelf een kamer binnenkomt');

    E.uit = sw('uit', 'Pakket sturen', 'Vanzelf, zodra iemand van je lijst de kamer verlaat');
    E.uitVak = el('div');
    const pak = field('textarea', 'Plak hier je pakket', function (v) { cfg.pakket = v; }), lijn = el('div', '__ej_lijn'), testLijn = el('div', '__ej_lijn');
    pak.value = cfg.pakket; lijn.appendChild(pak);
    E.fout = el('div');
    E.test = el('button', '__ej_btn', 'Test: nu 1 keer sturen');
    E.test.addEventListener('click', function () { note(sendOwn() ? 'Test: pakket gestuurd' : 'Test: pakket NIET gestuurd'); });
    E.vb = el('button', '__ej_btn', 'Voorbeeld');
    E.vb.title = 'Vult een pakket in dat "hallo" zegt';
    E.vb.addEventListener('click', function () { cfg.pakket = pak.value = '{out:Chat}{s:"hallo"}{i:0}'; apply(); });
    testLijn.style.paddingTop = '6px'; testLijn.append(E.vb, E.test);
    E.uitVak.append(el('div', '__ej_uitleg', 'Kopieer het uit de Packet Logger of schrijf het zelf, zoals in de Packet Sender. Werkt alleen zolang jij zelf nog in de kamer bent.'), lijn, E.fout, testLijn);
    lijn.style.paddingTop = '4px';
    E.log = el('div', '__ej_log', 'Nog niets gebeurd');

    body.append(E.on, el('div', '__ej_groep', 'Namen'), E.namen, el('div', '__ej_groep', 'Iedereen uit deze groepen'), E.groepen,
      el('div', '__ej_groep', 'Als iemand binnenkomt'), tabs, E.tekst, E.kamerRij, E.uitleg, E.al,
      el('div', '__ej_groep', 'Als iemand weggaat'), E.uit, E.uitVak, el('div', '__ej_groep', 'Laatst gebeurd'), E.log);
    panel.append(hdr, body);
    document.body.appendChild(panel);
    close.addEventListener('click', function () { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_ej_pos', function (e) { return e.target === close; });
    apply();
  }
  window.__ghk_eject = { cfg: cfg, apply: apply, add: add, draw: draw, log: function () { return _log.slice(); }, toggle: function () { cfg.on = !cfg.on; apply(); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

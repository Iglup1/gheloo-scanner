// Haperingen (Settings): when the game stands still for a moment, who did it? (owner, 2026-12-27: "soms lagspikes")
// The browser itself measures every frame that takes over 50 ms and tells which script was busy. This only keeps the
// last ones, in memory: nothing is saved or sent. "Kopieer" puts them on the clipboard. It costs nothing while all goes well.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('haperingen')) return; // hidden in the menu = off
  if (window.__ghk_haper) return;
  const FROM = 70, MOST = 150; // ms, and how many are kept
  const HERE = (/[a-z-]+-extension:\/\/[^/]+\//.exec(new Error().stack || '') || [''])[0]; // where Gheloo's own files come from
  const _list = [], CLOCK = 'Klok (timers, en tekenen met FPS-limiet)';
  let _did = ['', -1e9], panel = null, body = null, uitslag = null;
  const now = function() { return performance.now(); };
  window.addEventListener('mousedown', function(e) { _did = ['klik', now()]; }, true);
  window.addEventListener('keydown', function(e) { if (!e.repeat) _did = ['toets', now()]; }, true);

  function who(s) {
    const url = s.sourceURL || '', file = url.replace(/[?#].*/, '').split('/').pop(), own = url.indexOf('-extension://') >= 0;
    if (own && file === 'eval-hook.js') return 'Hotel';
    if (own && HERE && url.indexOf(HERE) !== 0) return 'Andere extensie: ' + file;
    if (own) return 'Gheloo: ' + file + (s.sourceFunctionName ? ' ' + s.sourceFunctionName : '');
    if (/^Worker\.|MessagePort/i.test(s.invoker || '')) return CLOCK; // the hotel runs every timer through a worker (HackTimer), and with an FPS limit the drawing too
    if (/WebSocket\.on(message|open)/i.test(s.invoker || '')) return 'Hotel: bericht van de server';
    if (/onmessage/i.test(s.invoker || '')) return 'Hotel: bericht van een venster';
    if (/FrameRequest/.test(s.invoker || '')) return 'Hotel: kamer tekenen';
    if (/\.then|IMG/.test(s.invoker || '')) return 'Hotel: plaatjes en meubels laden';
    return 'Hotel' + (file ? ': ' + file : '');
  }
  // Which messages of the server were in this frame: the slowest kinds, with the part of Gheloo, of the hotel and what came after them
  function messages(e) {
    const kinds = new Map(), end = e.startTime + e.duration, all = (window.__ghk_berichten || []).filter(function(m) { return m[0] >= e.startTime - 1 && m[0] <= end; });
    if (!all.length) return '';
    let own = 0, hotel = 0, script = 0;
    all.forEach(function(m) {
      const n = window.shortName(((window.PKT || {}).IN || {})[m[1]] || '', 'IN') || String(m[1]), k = kinds.get(n) || [0, 0];
      own += m[2]; hotel += m[3];
      kinds.set(n, [k[0] + 1, k[1] + m[2] + m[3]]);
    });
    (e.scripts || []).forEach(function(s) { if (who(s) === 'Hotel: bericht van de server') script += s.duration; });
    const top = Array.from(kinds).sort(function(a, b) { return b[1][1] - a[1][1]; }).slice(0, 3).map(function(k) { return k[0] + (k[1][0] > 1 ? ' x' + k[1][0] : '') + ' ' + Math.round(k[1][1]) + ' ms'; });
    return top.join(', ') + ' (Gheloo ' + Math.round(own) + ', hotel ' + Math.round(hotel) + ', erna ' + Math.max(0, Math.round(script - own - hotel)) + ')';
  }
  // Which parts of Gheloo (or a script of your own) took 2 ms or more in this frame, slowest first
  function costs(e) {
    const by = new Map(), end = e.startTime + e.duration;
    (window.__ghk_kosten || []).forEach(function(k) { if (k[0] >= e.startTime - 1 && k[0] <= end) by.set(k[1], (by.get(k[1]) || 0) + k[2]); });
    return Array.from(by).sort(function(a, b) { return b[1] - a[1]; }).slice(0, 4).map(function(k) { return k[0] + ' ' + Math.round(k[1]) + ' ms'; }).join(', ');
  }
  function add(e) {
    if (e.duration < FROM || document.hidden) return;
    watch();
    const by = new Map();
    let busy = 0;
    (e.scripts || []).forEach(function(s) { const k = who(s); by.set(k, (by.get(k) || 0) + s.duration); busy += s.duration; });
    const rest = e.duration - busy;
    if (rest > 25) by.set('Browser of videokaart', rest);
    const film = window.__ghk_opname && window.__ghk_opname.stat().last, r = window.Room;
    const row = {
      at: new Date(performance.timeOrigin + e.startTime), ms: Math.round(e.duration), by: Array.from(by).sort(function(a, b) { return b[1] - a[1]; }).slice(0, 3).map(function(x) { return x[0] + ' ' + Math.round(x[1]) + ' ms'; }),
      room: r && r.name || 'geen kamer', items: r && r.floorItems ? Object.keys(r.floorItems).length : 0, windows: document.querySelectorAll('.draggable-window').length, msg: messages(e), wie: costs(e), fps: _now,
      after: e.startTime + e.duration - _did[1] < e.duration + 400 ? 'na ' + _did[0] : '', film: film && film[0] >= e.startTime - 1 && film[0] <= e.startTime + e.duration ? Math.round(film[1]) : 0
    };
    _list.unshift(row);
    if (_list.length > MOST) _list.pop();
    draw();
  }
  try { new PerformanceObserver(function(l) { l.getEntries().forEach(function(e) { try { add(e); } catch (_) {} }); }).observe({ type: 'long-animation-frame', buffered: true }); } catch (_) {}

  // ── The fps, always noted (owner, 2026-12-28): one line per minute in a room, and at every hitch ──
  const MINUTES = 30, _minutes = [];
  let _run = 0, _tickAt = -1e9, _gaps = [], _from = 0, _in = 0, _second = [0, 0], _now = 0;
  function recorder() {
    const op = window.__ghk_opname;
    if (!op) return '';
    if (op.busy() >= 0) return 'F10-opname bezig';
    return !op.on() ? 'opname uit' : (op.stat() || {}).slow ? 'opname aan, minder beelden' : 'opname aan';
  }
  function minute() { // closes the minute that runs
    const ms = _gaps.reduce(function(a, b) { return a + b; }, 0);
    if (ms > 10000) {
      _minutes.unshift(new Date(Date.now()).toLocaleTimeString('nl-NL').slice(0, 5) + '  ' + sum(_gaps) + ', ' + Object.keys(window.Room.floorItems || {}).length + ' meubels, ' + Object.keys(window.Room.users || {}).length + ' spelers, ' + recorder());
      if (_minutes.length > MINUTES) _minutes.pop();
      draw();
    }
    _gaps = [];
  }
  function frame(run) {
    if (run !== _run) return;
    requestAnimationFrame(function() { frame(run); });
    const t = now(), gap = t - _tickAt, room = window.Room && window.Room.id || 0;
    _tickAt = t;
    if (document.hidden || gap > 2000 || room !== _in || _busy) { // away, another room, or 'Meet fps' that stops the recording: start again
      if (room !== _in) _in = room;
      _gaps = []; _from = t; _second = [t, 0]; _now = 0;
      return;
    }
    if (t - _second[0] >= 1000) { _now = Math.round(1000 * _second[1] / (t - _second[0])); _second = [t, 0]; }
    _second[1]++;
    if (!room) return;
    _gaps.push(gap);
    if (t - _from >= 60000) { minute(); _from = t; }
  }
  function watch() { if (!document.hidden && now() - _tickAt > 3000) { _tickAt = now(); frame(++_run); } } // a timer from while the hotel loads can get lost

  // ── How many fps, with and without the recording that always runs (opname.js) ──
  // In turns with, without, without, with: then a room that gets busier meanwhile counts for both
  const PART = 4000, SETTLE = 400;
  let _fps = '', _busy = false;
  function count(ms) { // frames of the page in this time: { fps, slow: the slowest 5 % in ms }
    return new Promise(function(done) {
      const from = now() + SETTLE, gaps = [];
      let last = 0;
      const step = function() {
        const t = now();
        if (t >= from) { if (last) gaps.push(t - last); last = t; }
        if (t < from + ms) requestAnimationFrame(step); else done(gaps);
      };
      requestAnimationFrame(step);
    });
  }
  function sum(gaps) {
    const all = gaps.reduce(function(a, b) { return a + b; }, 0), s = gaps.slice().sort(function(a, b) { return a - b; });
    return s.length ? Math.round(1000 * s.length / all) + ' fps (traagste beelden ' + Math.round(s[Math.floor(s.length * 0.95)]) + ' ms)' : 'niets gemeten';
  }
  async function measure(say) {
    if (_busy) return;
    if (!window.Room || !window.Room.id) { say('Ga eerst een kamer in'); return; }
    _busy = true;
    const op = window.__ghk_opname, both = !!op && op.on() && op.busy() < 0, room = window.Room.id, turns = both ? [0, 1, 1, 0] : [0, 0], out = [[], []];
    let wrong = document.hidden ? 'tabblad was niet in beeld' : '';
    const hid = function() { if (document.hidden) wrong = 'tabblad was niet in beeld'; };
    document.addEventListener('visibilitychange', hid);
    try {
      for (let i = 0; i < turns.length && !wrong; i++) {
        say('Meten... nog ' + Math.round((turns.length - i) * (PART + SETTLE) / 1000) + ' s');
        window.__ghk_opnamePauze = !!turns[i];
        const gaps = await count(PART);
        if (window.Room.id !== room) wrong = 'je ging naar een andere kamer';
        out[turns[i]] = out[turns[i]].concat(gaps);
      }
    } finally { window.__ghk_opnamePauze = false; document.removeEventListener('visibilitychange', hid); _busy = false; }
    _fps = wrong ? 'Fps-meting mislukt: ' + wrong : (both ? 'Met opname ' + sum(out[0]) + ', zonder opname ' + sum(out[1]) : 'Opname ' + (op && op.busy() >= 0 ? 'bezig' : 'uit') + ': ' + sum(out[0])) +
      ', limiet ' + (window.__ghk_fpsCap || 'geen') + ', ' + Object.keys(window.Room.floorItems || {}).length + ' meubels, ' + Object.keys(window.Room.users || {}).length + ' spelers, beeld ' + innerWidth + 'x' + innerHeight;
    say('');
  }

  const text = function(r) { return r.at.toLocaleTimeString('nl-NL') + '  ' + r.ms + ' ms  ' + r.by.join(' + ') + (r.film ? '  (opname ' + r.film + ' ms)' : '') + (r.msg ? '  [' + r.msg + ']' : '') + (r.wie ? '  {' + r.wie + '}' : '') + '  | ' + r.items + ' meubels, ' + r.windows + ' vensters' + (r.fps ? ', ' + r.fps + ' fps' : '') + (r.after ? ', ' + r.after : ''); };
  const all = function() { return (_fps ? _fps + '\n' : '') + (_minutes.length ? 'Fps per minuut:\n' + _minutes.join('\n') + '\n\nHaperingen:\n' : '') + (_list.map(text).join('\n') || 'geen haperingen'); };
  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function draw() {
    if (!body || panel.style.display === 'none') return;
    watch();
    body.textContent = '';
    if (_minutes.length) body.appendChild(el('div', '__hp_uitleg __hp_fps', 'Laatste minuut: ' + _minutes[0].slice(7)));
    if (!_list.length) body.appendChild(el('div', '__hp_leeg', 'Nog geen haperingen. Speel gewoon verder en kijk hier na een lagspike.'));
    _list.slice(0, 60).forEach(function(r) {
      const row = el('div', '__hp_rij'), t = el('div', '__hp_wie', r.by.join(' + ') || 'Onbekend');
      row.append(el('b', r.ms > 200 ? 'erg' : '', r.ms + ' ms'), t);
      t.appendChild(el('small', '', r.at.toLocaleTimeString('nl-NL') + ' · ' + r.room + ' · ' + r.items + ' meubels' + (r.fps ? ' · ' + r.fps + ' fps' : '') + (r.after ? ' · ' + r.after : '') + (r.film ? ' · opname ' + r.film + ' ms' : '')));
      if (r.msg) t.appendChild(el('small', '', r.msg));
      if (r.wie) t.appendChild(el('small', '', 'Traagste: ' + r.wie));
      body.appendChild(row);
    });
  }
  function init() {
    const style = el('style');
    style.textContent =
      '#__hp_panel{position:fixed;top:16px;right:16px;width:360px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__hp_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__hp_hdr span:first-child{flex:1}.__hp_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__hp_close:hover{color:#eceefb}' +
      '.__hp_uitleg{padding:10px 14px 0;color:#82849a}.__hp_lijst{max-height:340px;overflow-y:auto;padding:8px 14px;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}.__hp_leeg{padding:18px 0;text-align:center;color:#82849a}' +
      '.__hp_uitleg.__hp_fps{padding:0 0 8px}.__hp_rij{display:flex;gap:10px;padding:6px 0;border-bottom:1px solid #1c1e2a}.__hp_rij b{width:58px;flex-shrink:0;text-align:right;font-weight:600}.__hp_rij b.erg{color:#ff5a4f}.__hp_wie{min-width:0;overflow-wrap:anywhere}.__hp_rij small{display:block;color:#82849a}' +
      '.__hp_knoppen{display:flex;gap:6px;padding:4px 14px 14px}.__hp_knoppen button{flex:1;padding:8px;border:0;border-radius:8px;background:#1c1e2a;color:#eceefb;font:inherit;cursor:pointer}.__hp_knoppen button:hover{background:#2a2c38}#__hp_panel button:focus-visible{outline:2px solid #6C7CFF;outline-offset:2px}';
    document.head.appendChild(style);
    panel = el('div'); panel.id = '__hp_panel'; panel.style.display = 'none';
    const hdr = el('div', '__hp_hdr'), close = el('span', '__hp_close', '×'), foot = el('div', '__hp_knoppen'), copy = el('button', '', 'Kopieer'), meet = el('button', '', 'Meet fps'), wipe = el('button', '', 'Wissen');
    hdr.append(el('span', '', 'Haperingen'), close);
    body = el('div', '__hp_lijst');
    copy.type = wipe.type = meet.type = 'button';
    uitslag = el('div', '__hp_uitleg'); uitslag.setAttribute('role', 'status');
    meet.title = 'Duurt 18 seconden. Blijf in de kamer en laat dit tabblad open. De opname staat er even voor stil.';
    meet.addEventListener('click', function() { measure(function(s) { uitslag.textContent = s || _fps; }); });
    copy.addEventListener('click', function() { navigator.clipboard.writeText(all()).then(function() { copy.textContent = 'Gekopieerd'; setTimeout(function() { copy.textContent = 'Kopieer'; }, 1500); }); });
    wipe.addEventListener('click', function() { _list.length = 0; draw(); });
    foot.append(meet, copy, wipe);
    panel.append(hdr, el('div', '__hp_uitleg', 'Elke keer dat je spel langer dan ' + FROM + ' ms stilstaat, met wat er toen bezig was.'), uitslag, body, foot);
    document.body.appendChild(panel);
    close.addEventListener('click', function() { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_hp_pos', function(e) { return e.target === close; });
    watch();
    document.addEventListener('visibilitychange', watch);
    new MutationObserver(draw).observe(panel, { attributes: true, attributeFilter: ['style'] });
  }
  window.__ghk_haper = { lijst: function() { return _list.map(text); }, alles: all, meet: function() { return measure(function() {}).then(function() { return _fps; }); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); }); else window.__ghk_ready(init);
})();

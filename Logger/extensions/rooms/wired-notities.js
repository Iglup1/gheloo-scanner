// Wired: a note per wired box, and the picture of the box you are editing in the wired window
// (always on). The note button sits in the title bar; once open the notes stay open for every
// wired you click, until you close them or log in again.
//
// Furni ids are new at every login, so a note hangs on room + kind of wired + x, y, height. While you
// are in the room it follows the box when that is moved, also by a wired, and within one login it
// comes along when you pick the box up and place it again (it then keeps its id).
// A stack (all wired on one tile) can have a note of its own: { s: 1, t, x, y }. The panel also lists
// the boxes of the stack, a click opens one, and the stacks it is tied to (wired-koppelingen.js).
// Storage, this browser only: { room id: { name, list: [{ t, c, x, y, z }] } }.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_wirednotities) return;
  window.__ghk_wirednotities = true;

  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); }; // Build Mode > Opties
  const KEY = '__ghk_wirednotities', MAX = 300;
  const USE = 99; // OUT UseFurniture: a double click on the box
  let _db = null, _open = false;
  const _byId = new Map(); // furni id -> { room, note }, this login

  function db() {
    if (!_db) try { _db = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { _db = {}; }
    return _db;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(_db)); } catch (e) { console.warn('[Wirednotities] opslaan mislukt:', e); } }
  // Another tab wrote: take that over, the notes are looked up again by their place
  window.addEventListener('storage', function(e) { if (e.key === KEY) { _db = null; _byId.clear(); } });

  const item = function(id) { return window.Room && window.Room.floorItems && window.Room.floorItems[id]; };
  const near = function(a, b) { return Math.abs(a - b) < 0.011; };
  function list(room) { const r = db()[room]; return r ? r.list : []; }
  function drop(room, note) {
    const r = db()[room];
    if (!r) return;
    r.list = r.list.filter(function(n) { return n !== note; });
    if (!r.list.length) delete db()[room];
  }
  function put(room, note) {
    const r = db()[room] = db()[room] || { name: '', list: [] };
    r.name = window.Room.name || r.name;
    r.list.push(note);
  }
  function place(note, f) { note.c = f.classname; note.x = f.x; note.y = f.y; note.z = f.z; }

  // ── Notes of a stack ──
  const _stood = new Map(); // note -> ids of the wired that stood on its tile, to follow it when moved
  function wiredAt(x, y) { return Object.values(window.Room.floorItems).filter(function(f) { return f.x === x && f.y === y && /^wf_/.test(f.classname || ''); }); }
  function stackNote(f) { return f && list(window.Room.id).find(function(n) { return n.s && n.x === f.x && n.y === f.y; }) || null; }
  function writeStack(f, text) {
    const was = stackNote(f);
    if (!text.trim()) { if (was) drop(window.Room.id, was); else return; }
    else if (was) was.t = text;
    else put(window.Room.id, { s: 1, t: text, x: f.x, y: f.y });
    save();
  }
  function follow() {
    list(window.Room.id).filter(function(n) { return n.s; }).forEach(function(n) {
      const now = wiredAt(n.x, n.y), was = _stood.get(n);
      if (now.length) { _stood.set(n, now.map(function(f) { return f.id; })); return; }
      const left = (was || []).map(item).filter(Boolean), to = left[0];
      if (!to || !left.every(function(f) { return f.x === to.x && f.y === to.y; }) || stackNote(to)) return;
      n.x = to.x; n.y = to.y;
      save();
    });
  }

  // Ties the notes of this room to the boxes that stand there now
  function bind() {
    const R = window.Room;
    if (!R || !R.id || !R.floorItems) return;
    follow();
    let changed = false;
    const busy = new Set();
    _byId.forEach(function(b, id) {
      const f = item(id);
      if (!f) return;
      if (b.room !== R.id) { drop(b.room, b.note); put(R.id, b.note); b.room = R.id; changed = true; } // placed in another room
      busy.add(b.note);
      if (f.x !== b.note.x || f.y !== b.note.y || !near(f.z, b.note.z)) { place(b.note, f); changed = true; }
    });
    const open = list(R.id).filter(function(n) { return !n.s && !busy.has(n); });
    if (open.length) {
      const boxes = Object.values(R.floorItems).filter(function(f) { return !_byId.has(f.id) && open.some(function(n) { return n.c === f.classname && n.x === f.x && n.y === f.y; }); });
      const take = function(n, f) { _byId.set(f.id, { room: R.id, note: n }); busy.add(n); boxes.splice(boxes.indexOf(f), 1); };
      open.forEach(function(n) { const f = boxes.find(function(b) { return b.classname === n.c && b.x === n.x && b.y === n.y && near(b.z, n.z); }); if (f) take(n, f); });
      // The stack became higher or lower: certain when only one of that kind stands on the tile
      open.filter(function(n) { return !busy.has(n); }).forEach(function(n, _, rest) {
        const same = function(o) { return (o.c || o.classname) === n.c && o.x === n.x && o.y === n.y; };
        const f = boxes.filter(same);
        if (f.length === 1 && rest.filter(same).length === 1) { take(n, f[0]); place(n, f[0]); changed = true; }
      });
    }
    if (changed) save();
  }
  function noteOf(id) { const b = _byId.get(id); return b && b.room === window.Room.id ? b.note : null; }
  function write(id, text) {
    const f = item(id), was = noteOf(id);
    if (!f) return;
    if (!text.trim()) { if (was) { drop(window.Room.id, was); _byId.delete(id); save(); } return; }
    if (was) was.t = text;
    else {
      const note = { t: text };
      place(note, f);
      put(window.Room.id, note);
      _byId.set(id, { room: window.Room.id, note: note });
    }
    save();
  }

  // ── Suggestions: earlier notes that look like what you type ──
  function words(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean); }
  function pairs(w) { const out = []; for (let i = 0; i < w.length - 1; i++) out.push(w.substr(i, 2)); return out; }
  function alike(a, b) { // two words, 0..1
    if (b.indexOf(a) === 0) return 1;
    const p = pairs(a), q = pairs(b);
    if (!p.length || !q.length) return 0;
    let n = 0;
    p.forEach(function(x) { const i = q.indexOf(x); if (i !== -1) { n++; q.splice(i, 1); } });
    return 2 * n / (p.length + pairs(b).length);
  }
  function suggest(text, kind, own) {
    const typed = words(text), found = new Map();
    Object.keys(db()).forEach(function(room) {
      db()[room].list.forEach(function(n) {
        const t = n.t.trim();
        if (n === own || t === text.trim() || !!n.s !== (kind === null)) return; // kind null: for a stack
        let score = 0;
        if (typed.join('').length >= 2) {
          const have = words(t);
          typed.forEach(function(w) { score += have.reduce(function(m, h) { return Math.max(m, alike(w, h)); }, 0); });
          score /= typed.length;
          if (score < 0.55) return;
        } else if (kind === null || n.c !== kind) return; // nothing typed yet: what you wrote at this kind of wired
        if (n.c === kind) score += 0.15;
        const f = found.get(t);
        if (f) { f.n++; f.score = Math.max(f.score, score); } else found.set(t, { t: t, c: n.c, n: 1, score: score });
      });
    });
    return Array.from(found.values()).sort(function(a, b) { return b.score - a.score || b.n - a.n; }).slice(0, 4);
  }

  // ── Window ──
  const PEN = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2h10v8l-4 4H3zM13 10H9v4M5.5 5.5h5M5.5 8.5h2.5"/></svg>';
  const style = document.createElement('style');
  style.textContent = `
    .nitro-wired .ghk-wn-naam { cursor:pointer; } .nitro-wired .ghk-wn-naam:hover { filter:brightness(1.25); }
    .nitro-wired .ghk-wn-logo { flex-shrink:0; } /* 30 x 30: at any other size the pixels get blurred */
    .nitro-wired .ghk-wn-knop { position:absolute; right:32px; top:50%; transform:translateY(-50%); display:flex; align-items:center; justify-content:center; width:24px; height:24px; border-radius:5px; color:#fff; cursor:pointer; }
    .nitro-wired .ghk-wn-knop.stapel { right:58px; }
    .nitro-wired .ghk-wn-regel.stapel { border-left-style:double; }
    .nitro-wired .ghk-wn-regel.stapel::before { content:"Stapel: "; opacity:.7; }
    .nitro-wired .ghk-wn-knop:hover, .nitro-wired .ghk-wn-knop.aan { background:#5a60b5; }
    .nitro-wired .ghk-wn-knop.vol::after { content:""; position:absolute; right:1px; top:1px; width:6px; height:6px; border-radius:50%; background:#8f96f0; }
    .nitro-wired .ghk-wn-regel { padding:4px 8px; border-left:3px solid #5a60b5; border-radius:4px; background:#26272e; color:#e4e5ec; font-size:12px; line-height:15px; white-space:pre-wrap; overflow-wrap:anywhere; max-height:50px; overflow:hidden; cursor:pointer; }
    .ghk-wn { position:absolute; top:0; left:calc(100% + 6px); width:250px; border-radius:8px; background:#2c2d35; color:#e4e5ec; font-size:12px; line-height:15px; box-shadow:0 6px 20px rgba(0,0,0,.45); overflow:hidden; }
    .ghk-wn.links { left:auto; right:calc(100% + 6px); }
    .ghk-wn .kop { display:flex; align-items:center; gap:7px; height:32px; padding:0 8px 0 10px; background:#1e1f26; font-size:13px; font-weight:600; }
    .ghk-wn .kop span { flex:1; }
    .ghk-wn .kop i { font-style:normal; width:20px; height:20px; line-height:19px; text-align:center; border-radius:5px; cursor:pointer; }
    .ghk-wn .kop i:hover { background:#5a60b5; }
    .ghk-wn .body { padding:9px 10px 10px; overflow-y:auto; scrollbar-width:thin; }
    .ghk-wn .body, .ghk-wn .rijen, .ghk-wn .kamer { scrollbar-color:#5a60b5 transparent; }
    .ghk-wn textarea { display:block; width:100%; height:62px; resize:vertical; padding:6px 8px; border:1px solid #3d3f4a; border-radius:6px; outline:0; background:#26272e; color:#e4e5ec; font:inherit; }
    .ghk-wn .stapel textarea { height:32px; }
    .ghk-wn .stapel .rijen { max-height:148px; overflow-y:auto; scrollbar-width:thin; margin-top:5px; }
    .ghk-wn .rij svg { flex-shrink:0; width:30px; }
    .ghk-wn .rij small { opacity:.7; }
    .ghk-wn .koppel .rijen { max-height:190px; overflow-y:auto; scrollbar-width:thin; }
    .ghk-wn .koppel .sub { display:flex; align-items:center; }
    .ghk-wn .koppel .sub span { flex:1; }
    .ghk-wn .koppel .sub i { font-style:normal; width:18px; height:18px; line-height:17px; text-align:center; border-radius:5px; font-size:13px; cursor:pointer; }
    .ghk-wn .koppel .sub i:hover { background:#5a60b5; color:#fff; }
    .ghk-wn .koppel .rij small { display:block; overflow:hidden; text-overflow:ellipsis; line-height:13px; }
    .ghk-wn .koppel .rij.naam span { white-space:pre-wrap; overflow-wrap:anywhere; }
    .ghk-wn .koppel .rij.naam small { white-space:nowrap; }
    .ghk-wn .koppel .rij.los { min-height:24px; margin-left:19px; padding:2px 7px 2px 3px; background:#26272e; }
    .ghk-wn .koppel .rij.los:hover { background:#5a60b5; }
    .ghk-wn .koppel .rij.los img { width:20px; height:20px; }
    .ghk-wn .koppel .rij.los span { white-space:pre-wrap; overflow-wrap:anywhere; }
    .ghk-wn .koppel .rij em { flex-shrink:0; font-style:normal; font-size:11px; opacity:.7; }
    .ghk-wn .koppel .rij b { flex-shrink:0; width:12px; text-align:center; font-weight:600; }
    .ghk-wn textarea:focus { border-color:#5a60b5; }
    .ghk-wn textarea::placeholder { color:#a9acba; }
    .ghk-wn .sub { margin:9px 0 4px; color:#a9acba; font-size:11px; }
    .ghk-wn .rij { display:flex; align-items:center; gap:7px; min-height:34px; padding:2px 7px 2px 4px; margin-bottom:3px; border-radius:6px; background:#3d3f4a; cursor:pointer; }
    .ghk-wn .rij:hover, .ghk-wn .rij.nu { background:#5a60b5; color:#fff; }
    .ghk-wn .rij.weg { opacity:.6; }
    .ghk-wn .rij img { flex-shrink:0; border-radius:5px; }
    .ghk-wn .kamer .rij:not(.weg) img:hover { box-shadow:0 0 0 2px #fff; }
    .ghk-wn .rij span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .ghk-wn .kamer { max-height:225px; overflow-y:auto; scrollbar-width:thin; }`;
  (document.head || document.documentElement).appendChild(style);
  if (window.__ghk_thema) window.__ghk_thema(style);

  const LAYERS = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M8 1.5 14 5 8 8.5 2 5zM2 8l6 3.5L14 8M2 11l6 3.5 6-3.5"/></svg>';
  let _panel = null, _id = 0, _seen = '';
  let _pile = '';
  const openBox = function(id) { window.sendPacket('OUT', USE, '{i:' + id + '}{i:0}'); };
  function logo(cls) {
    const f = Object.values(window.Room.floorItems).find(function(i) { return i.classname === cls; });
    if (f) try { return window.RoomEngine.getFurnitureFloorIconUrl(f.typeId) || ''; } catch (_) {}
    return cls ? 'https://images.leet.city/library/hof_furni/icons/' + cls + '_icon.png' : '';
  }
  function row(cls, text, title, click) {
    const r = document.createElement('div'), s = document.createElement('span');
    r.className = 'rij';
    r.title = title;
    s.textContent = text;
    if (cls === null) { r.innerHTML = LAYERS; r.append(s); } // a stack
    else {
      const img = document.createElement('img');
      img.alt = '';
      img.src = logo(cls);
      img.onerror = function() { img.style.visibility = 'hidden'; };
      r.append(img, s);
    }
    r.addEventListener('mousedown', function(e) { e.preventDefault(); }); // the field keeps the cursor
    r.addEventListener('click', click);
    return r;
  }
  function build() {
    _panel = document.createElement('div');
    _panel.className = 'ghk-wn';
    _panel.innerHTML = '<div class="kop"><span>Notitie</span><i title="Sluiten">&#10005;</i></div><div class="body"><textarea maxlength="' + MAX + '" placeholder="Waar dient deze wired voor?"></textarea>' +
      '<div class="tips"></div><div class="stapel"><div class="sub"></div><textarea maxlength="' + MAX + '" placeholder="Waar dient deze stapel voor?"></textarea><div class="tips"></div><div class="rijen"></div></div>' +
      '<div class="koppel"><div class="sub"><span></span><i title="Opnieuw lezen, als iemand anders iets veranderd heeft">&#8635;</i></div><div class="rijen"></div></div><div class="kamer"></div></div>';
    _panel.querySelector('.koppel i').addEventListener('click', function() { window.__ghk_koppel.again(); tick(); });
    _panel.querySelector('.kop i').addEventListener('click', function() { _open = false; tick(); });
    _ties = '';
    const field = _panel.querySelector('textarea');
    field.addEventListener('input', function() { write(_id, field.value); tick(); });
    const pile = _panel.querySelector('.stapel textarea');
    pile.addEventListener('input', function() { writeStack(item(_id), pile.value); tick(); });
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { // the hotel's hotkeys must not see typing
      _panel.addEventListener(t, function(e) {
        e.stopPropagation();
        const first = (e.target === pile ? pile.parentElement : _panel.querySelector('.body')).querySelector(':scope > .tips .rij');
        if (t === 'keydown' && e.key === 'Tab' && first) { e.preventDefault(); first.click(); }
      });
    });
  }
  // The stacks this one is tied to: by a signal, "activate stack", timers or a variable
  const nameOf = function(f) { const d = window.FurniData && window.FurniData.floor[f.typeId]; return d && d.name || f.classname; };
  let _ties = '';
  function koppel(f) {
    const K = window.__ghk_koppel, part = _panel.querySelector('.koppel');
    if (!K) { part.style.display = 'none'; return; }
    const found = K.of(f.x, f.y), todo = K.todo();
    const head = K.denied() ? 'Gekoppeld: alleen te lezen met rechten' : 'Gekoppelde stapels (' + found.filter(function(r) { return r.id; }).length + ')' + (todo ? ', nog ' + todo + ' te lezen' : '');
    const line = part.querySelector('.sub span');
    if (line.textContent !== head) line.textContent = head;
    const rows = found.map(function(r) {
      // A stack is called by its note, else by what starts it; under it the notes of its boxes
      const to = r.id && item(r.id), pile = to && stackNote(to);
      const notes = !to ? [] : wiredAt(to.x, to.y).sort(function(a, b) { return b.z - a.z; }).map(function(b) { const n = noteOf(b.id); return n && { id: b.id, cls: b.classname, name: nameOf(b), t: n.t }; }).filter(Boolean);
      const start = to && wiredAt(to.x, to.y).find(function(b) { return /^wf_trg_/.test(b.classname); }) || to;
      return { r: r, to: to, notes: notes, pile: !!pile, cls: start && start.classname, text: !to ? r.what[0] : pile ? pile.t : nameOf(start).replace(/^WIRED [^:]*: /, ''), self: !!to && to.x === f.x && to.y === f.y };
    }).sort(function(a, b) { return (a.r.dir === 'van') - (b.r.dir === 'van'); });
    const seen = JSON.stringify([f.x, f.y, rows]);
    if (seen === _ties) return;
    _ties = seen;
    const box = part.querySelector('.rijen'), top = box.scrollTop;
    box.textContent = '';
    rows.forEach(function(q) {
      const r = q.r, out = r.dir === 'naar', what = r.what.join(', ');
      const place = q.to ? (q.self ? 'deze stapel zelf' : 'x ' + r.x + ', y ' + r.y) : '';
      const el = row(q.to ? q.cls : (item(r.by) || f).classname, q.text, !q.to ? what : (out ? 'Van deze stapel naar ' : 'Naar deze stapel, van ') + place + '\n' + what + '\n' + q.text + '\nKlik: opent ' + (q.to ? nameOf(q.to) : 'die wired'), function() {
        const id = r.id || r.by;
        window.__ghk_wired.pointAt(id);
        if (id !== _id) openBox(id);
      });
      const arrow = document.createElement('b');
      arrow.textContent = out ? '\u2192' : '\u2190';
      el.prepend(arrow);
      if (q.to) { const s = document.createElement('small'); s.textContent = what + (q.self ? ' (deze stapel)' : ''); el.querySelector('span').appendChild(s); if (!q.self) { const at = document.createElement('em'); at.textContent = r.x + ', ' + r.y; el.appendChild(at); } }
      else el.classList.add('weg');
      if (q.pile) el.classList.add('naam');
      box.appendChild(el);
      q.notes.forEach(function(n) {
        const line = row(n.cls, n.t, n.name + '\n' + n.t + '\nKlik: opent deze wired', function() { window.__ghk_wired.pointAt(n.id); if (n.id !== _id) openBox(n.id); });
        line.classList.add('los');
        box.appendChild(line);
      });
    });
    box.scrollTop = top;
  }
  function fill(id) {
    const f = item(id), note = noteOf(id), field = _panel.querySelector('textarea'), text = note ? note.t : '';
    if (id !== _id) { _id = id; field.value = text; }
    else if (document.activeElement !== field && field.value.trim() !== text.trim()) field.value = text;
    const here = list(window.Room.id), ids = new Map();
    _byId.forEach(function(b, k) { if (item(k)) ids.set(b.note, k); });
    const pile = _panel.querySelector('.stapel textarea'), own = stackNote(f), about = own ? own.t : '', ownStack = f.x + ',' + f.y;
    if (ownStack !== _pile) { _pile = ownStack; pile.value = about; }
    else if (document.activeElement !== pile && pile.value.trim() !== about.trim()) pile.value = about;
    koppel(f);
    const boxes = window.__ghk_wired.stack(id);
    const seen = JSON.stringify([id, field.value, pile.value, boxes.map(function(b) { const n = noteOf(b); return [b, n && n.t]; }), here.map(function(n) { return [n.t, ids.get(n), n.x, n.y]; })]);
    if (seen === _seen) return;
    _seen = seen;
    const tips = _panel.querySelector('.tips'), room = _panel.querySelector('.kamer');
    tips.textContent = ''; room.textContent = '';
    const sub = function(to, t) { const d = document.createElement('div'); d.className = 'sub'; d.textContent = t; to.appendChild(d); };
    const found = suggest(field.value, f.classname, note);
    if (found.length) sub(tips, field.value.trim() ? 'Lijkt op (Tab = eerste)' : 'Eerder bij deze wired');
    found.forEach(function(s) {
      tips.appendChild(row(s.c, s.t, s.t, function() { field.value = s.t; write(_id, s.t); field.focus(); tick(); }));
    });
    const stack = _panel.querySelector('.stapel'), rows = stack.querySelector('.rijen'), hints = stack.querySelector('.tips'), top = rows.scrollTop;
    stack.querySelector('.sub').textContent = 'Deze stapel (' + boxes.length + (boxes.length === 1 ? ' wired)' : ' wireds, van boven naar onder)');
    rows.textContent = ''; hints.textContent = '';
    if (pile.value.trim()) suggest(pile.value, null, own).slice(0, 2).forEach(function(s) {
      hints.appendChild(row(null, s.t, s.t, function() { pile.value = s.t; writeStack(item(_id), s.t); pile.focus(); tick(); }));
    });
    if (boxes.length > 1) boxes.forEach(function(b) {
      const o = item(b), n = noteOf(b), data = window.FurniData && window.FurniData.floor[o.typeId], name = data && data.name || o.classname;
      const r = row(o.classname, n ? n.t : name, name + (n ? '\n' + n.t : '') + '\nHoogte ' + Math.round(o.z * 100) / 100 + (b === id ? '\nDeze staat nu open' : '\nKlik: opent deze wired'), function() { if (b !== id) { window.__ghk_wired.pointAt(b); openBox(b); } });
      if (b === id) r.classList.add('nu');
      rows.appendChild(r);
    });
    rows.scrollTop = top;
    if (here.length) sub(room, 'In deze kamer (' + here.length + ')');
    here.forEach(function(n) {
      if (n.s) {
        const high = wiredAt(n.x, n.y).sort(function(a, b) { return b.z - a.z; })[0];
        const r = row(null, n.t, 'Stapel op x ' + n.x + ', y ' + n.y + '\n' + n.t + (high ? '\nKlik: opent de bovenste wired' : '\nHier staat geen wired meer'), function() { if (high && n !== own) { window.__ghk_wired.pointAt(high.id); openBox(high.id); } });
        r.classList.toggle('nu', n === own);
        r.classList.toggle('weg', !high);
        room.appendChild(r);
        return;
      }
      const at = ids.get(n), move = !at && !note && n.c === f.classname;
      const r = row(n.c, n.t, n.t + '\n' + (at ? 'Klik op het plaatje: opent deze wired. Klik op de tekst: laat zien waar hij staat' : move ? 'Niet meer gevonden. Klik: zet deze notitie bij de wired die nu open is' : 'Deze wired staat niet meer op zijn plek'), function(e) {
        if (at) {
          window.__ghk_wired.pointAt(at);
          if (e.target.tagName === 'IMG' && at !== id) openBox(at);
        }
        else if (move) { place(n, f); _byId.set(id, { room: window.Room.id, note: n }); save(); tick(); }
      });
      if (at === id) r.classList.add('nu');
      if (!at) r.classList.add('weg');
      room.appendChild(r);
    });
  }

  function tick() {
    const w = document.querySelector('.nitro-wired'), id = window.__ghk_wired ? window.__ghk_wired.box() : 0, f = w && id && item(id);
    if (!f) { if (_panel && _panel.isConnected && !w) _panel.remove(); return; }
    const notes = on('notities');
    if (notes && !noteOf(id)) bind();
    const note = notes ? noteOf(id) : null;
    // The picture of this wired, next to its name
    const sign = w.querySelector('.content-area .icon[class*=icon-wired-]');
    if (sign) {
      // A click on the name: the room goes to where this wired stands, and it lights up
      const name = sign.parentElement;
      if (!name.classList.contains('ghk-wn-naam')) {
        name.classList.add('ghk-wn-naam');
        name.title = 'Ga naar deze wired';
        name.addEventListener('click', function() { const at = window.__ghk_wired.box(); if (at) window.__ghk_wired.pointAt(at); });
      }
      let img = sign.parentElement.querySelector('.ghk-wn-logo');
      if (!on('logo')) { if (img) img.remove(); }
      else if (!img) { img = document.createElement('img'); img.className = 'ghk-wn-logo'; img.alt = ''; sign.after(img); }
      const src = logo(f.classname);
      if (img && img.getAttribute('src') !== src) img.src = src;
      const box = sign.parentElement.parentElement;
      [['stapel', notes ? stackNote(f) : null], ['een', note]].forEach(function(p) {
        let line = box.querySelector('.ghk-wn-regel.' + p[0]);
        if (!p[1] || _open) { if (line) line.remove(); return; }
        if (!line) { line = document.createElement('div'); line.className = 'ghk-wn-regel ' + p[0]; line.title = 'Notitie aanpassen'; line.addEventListener('click', function() { _open = true; tick(); }); box.appendChild(line); }
        if (line.textContent !== p[1].t) line.textContent = p[1].t;
      });
    }
    const head = w.querySelector('.nitro-card-header > *');
    let alone = w.querySelector('.ghk-wn-knop.stapel');
    if (!on('stapels')) { if (alone) alone.remove(); }
    else if (!alone && head) {
      alone = document.createElement('div');
      alone.className = 'ghk-wn-knop stapel';
      alone.title = 'Alleen deze stapel: andere wireds doorschijnend, je klikt erdoorheen';
      alone.innerHTML = LAYERS;
      alone.addEventListener('mousedown', function(e) { e.stopPropagation(); });
      alone.addEventListener('click', function() { window.__ghk_wired.alone(!window.__ghk_wired.alone()); tick(); });
      head.appendChild(alone);
    }
    if (alone) alone.classList.toggle('aan', window.__ghk_wired.alone());
    let btn = w.querySelector('.ghk-wn-knop:not(.stapel)');
    if (!notes) { if (btn) btn.remove(); if (_panel) _panel.remove(); return; }
    if (!btn && head) {
      btn = document.createElement('div');
      btn.className = 'ghk-wn-knop';
      btn.title = 'Notitie';
      btn.innerHTML = PEN;
      btn.addEventListener('mousedown', function(e) { e.stopPropagation(); });
      btn.addEventListener('click', function() { _open = !_open; tick(); if (_open) _panel.querySelector('textarea').focus(); });
      head.appendChild(btn);
    }
    if (btn) { btn.classList.toggle('aan', _open); btn.classList.toggle('vol', !!(note || stackNote(f))); }
    if (!_open) { if (_panel) _panel.remove(); return; }
    if (!_panel) build();
    if (_panel.parentElement !== w.parentElement) w.parentElement.appendChild(_panel);
    const r = w.getBoundingClientRect();
    _panel.classList.toggle('links', r.right + 262 > innerWidth && r.left > 262);
    fill(id);
    // Low on the screen: up as far as needed, above the bar of the hotel
    const scale = _panel.getBoundingClientRect().height / _panel.offsetHeight || 1, body = _panel.querySelector('.body'), most = Math.round((innerHeight - 64) / scale) - 32 + 'px';
    if (body.style.maxHeight !== most) body.style.maxHeight = most; // a small screen: the panel scrolls
    const high = _panel.offsetHeight, base = _panel.offsetParent ? _panel.offsetParent.getBoundingClientRect().top : r.top;
    const top = Math.round(Math.min(0, Math.max(6 - base, innerHeight - 58 - base - high * scale)) / scale) + 'px';
    if (_panel.style.top !== top) _panel.style.top = top;
  }
  setInterval(tick, 200);
  setInterval(function() { if (_byId.size || window.Room && window.Room.id && list(window.Room.id).length) bind(); }, 1000);
  window.__ghk_onDom(tick);
})();

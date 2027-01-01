(function() {
  if (window.__ghk_uit && window.__ghk_uit('livelog')) return; // hidden in the menu = off
  // Live Log: pipes room chat (users + bots), room info and notification/wired text — plus every
  // packet, to a separate file — to tools/live-log-server.js, so Claude can read along live.
  // MAIN world can't reach localhost reliably (Private Network Access), so batches go
  // bridge.js -> background.js -> fetch. Timestamps are added server side. Off on every load.
  // Claude's answers come back in the /log response: shown client-side as an orange whisper
  // from yourself (only you see it), or said out loud by your avatar.
  // Autoplay: Claude writes tools/live-logs/rooms/<roomId>/bot.js from that room's permanent
  // packet archive; the server hands it over and it runs here (only in that room, only while
  // Autoplay is on), so it can react to incoming packets instantly instead of at Claude's latency.
  let _llOn = false;
  let _llServerOk = null;
  let _llMode = 'client';
  let _llInjecting = false;
  let _llNotes = '';
  // Message look: color tag per role + chat bubble style. Defaults = the player's choice; the server can
  // push rooms/0/ui.json to change it without reloading the extension.
  let _ui = { version: 0, style: 34, colors: { own: '', step: '@green@', confirm: '@red@', tip: '@orange@', answer: '@purple@', msg: '@red@' } };
  try { const c = JSON.parse(localStorage.getItem('__ghk_ll_ui')); if (c && c.colors) _ui = c; } catch (_) {}
  let _llAuto = false;
  let _llShowLogs = false;
  let _llRooms = [];
  const queue = { chat: [], pkt: [], meta: [], req: [] };

  // Flushes even when empty — the round trip doubles as the poll for Claude's answers.
  setInterval(function() {
    if (!_llOn) return;
    const room = window.Room && window.Room.id;
    window.postMessage({ type: '__ghk_livelog', data: { chat: queue.chat, pkt: queue.pkt, meta: queue.meta, requests: queue.req, wantRooms: !!(window.__ll_botsOpen && window.__ll_botsOpen()), skillsVersion: _skillsVersion, behaviorsVersion: _behaviorsVersion, uiVersion: _ui.version, room: room, botVersion: _bot ? _bot.version : 0 } }, '*');
    queue.chat = []; queue.pkt = []; queue.meta = []; queue.req = [];
  }, 500);

  function findId(dir, name) {
    if (typeof name === 'number' || /^\d+$/.test(name)) return parseInt(name);
    const tbl = (window.PKT && window.PKT[dir]) || {};
    for (const k in tbl) if (window.shortName(tbl[k], dir) === name) return parseInt(k);
    return null;
  }

  function sendRaw(dir, name, expr) {
    const id = findId(dir, name);
    if (id === null) { send('[BOT FOUT] onbekend pakket ' + dir + ' ' + name); return false; }
    return window.sendPacket(dir, id, expr || '');
  }

  // ── Runtime for Claude-written code: room bots + global behaviors ──
  // Both get the same api; listeners/timers are tracked per owner and dropped on unload, and
  // every callback checks owner.alive so a stopped script can't act anymore.
  function makeApi(owner, tag, storeKey) {
    function guard(fn, where) {
      return function() { if (owner.alive) try { return fn.apply(null, arguments); } catch (e) { send('[' + tag + ' FOUT] ' + where + ': ' + e.message); } };
    }
    return {
      room: window.Room,
      state: {},
      history: _history,                           // [huidige kamer, vorige, …]
      on: function(name, fn) { const w = guard(fn, name); window.onPacket(name, w); owner.listeners.push([name, w]); },
      send: function(name, expr, dir) { return sendRaw(dir || 'OUT', name, expr); },
      say: function(t) { return window.Game.say(String(t)); },
      walk: function(x, y) { return window.Game.walkTo(x, y); },
      goto: function(id) { return sendRaw('OUT', 'OpenFlatConnection', '{i:' + parseInt(id) + '}{b:false}{b:false}'); },
      log: function(t) { send('[' + tag + '] ' + t); },
      tip: function(t) { deliver({ kind: 'tip', text: String(t), role: 'confirm' }); },
      msg: function(t) { deliver({ kind: 'tip', text: String(t), role: 'msg' }); },
      every: function(ms, fn) { const t = setInterval(guard(fn, 'every'), ms); owner.timers.push(t); return t; },
      after: function(ms, fn) { const t = setTimeout(guard(fn, 'after'), ms); owner.timers.push(t); return t; },
      self: function() { const i = selfIndex(); return i === null ? null : window.Room.users[i]; },
      user: function(name) { const n = String(name).toLowerCase(); return Object.values(window.Room.users).find(function(u) { return String(u.name).toLowerCase() === n; }) || null; },
      decode: function(p) { return window.__hbl_decode ? window.__hbl_decode(p.raw) : []; },
      reader: function(p) { return window.makeReader(p.raw); },
      // Furni ids shift when a room reloads (x/y stay put) — find furni by name + position instead.
      find: function(name, x, y) {
        return Object.values(window.Room.floorItems).filter(function(f) {
          return (name == null || f.furniName === name || f.classname === name) && (x == null || f.x === x) && (y == null || f.y === y);
        });
      },
      // Persistent memory (survives reloads / new versions) for self-learning scripts.
      store: (function() {
        let data = {};
        try { data = JSON.parse(localStorage.getItem(storeKey)) || {}; } catch (_) {}
        Object.defineProperty(data, 'save', { value: function() { try { localStorage.setItem(storeKey, JSON.stringify(data)); } catch (_) {} } });
        return data;
      })(),
      // Result/mistake report — lands in Claude's stream so the script can be improved.
      report: function(t) { send('[' + tag + ' RAPPORT] ' + (owner.label || '') + ': ' + t); },
      start: function(name, args) { return startBehavior(name, args); },
      stop: function(name) { return stopBehavior(name || owner.label); },
    };
  }

  function dropOwner(owner) {
    owner.alive = false;
    owner.listeners.forEach(function(l) {
      const arr = window.PacketListeners[l[0]] || [];
      const i = arr.indexOf(l[1]); if (i !== -1) arr.splice(i, 1);
    });
    owner.timers.forEach(function(t) { clearInterval(t); clearTimeout(t); });
  }

  // Room bot (rooms/<id>/bot.js) — only in that room, only while Autoplay is on.
  let _bot = null;

  function unloadBot(reason) {
    if (!_bot) return;
    dropOwner(_bot);
    send('[BOT UIT] room ' + _bot.room + ' — ' + reason);
    _bot = null;
    if (window.__ll_render) window.__ll_render();
  }

  function loadBot(b) {
    unloadBot('nieuwe versie');
    if (!b.code || !_llAuto || String(b.room) !== String(window.Room && window.Room.id)) return;
    const bot = { room: b.room, version: b.version, label: 'room ' + b.room, listeners: [], timers: [], alive: true };
    _bot = bot;
    try { (new Function('api', b.code))(makeApi(bot, 'BOT', '__ghk_bot_' + b.room)); send('[BOT AAN] room ' + b.room + ' v' + b.version); }
    catch (e) { send('[BOT FOUT] laden: ' + e.message); unloadBot('fout bij laden'); }
    if (window.__ll_render) window.__ll_render();
  }

  // Global behaviors (rooms/0/behaviors/<name>.js) — started by a skill / Claude with args, keep
  // running across rooms and page reloads until stopped. api.args = the start arguments.
  let _behaviorCode = {};   // name -> { version, code }
  const _running = {};      // name -> owner
  let _runArgs = {};
  try { _runArgs = JSON.parse(localStorage.getItem('__ghk_ll_running')) || {}; } catch (_) {}
  function saveRunning() { try { localStorage.setItem('__ghk_ll_running', JSON.stringify(_runArgs)); } catch (_) {} }

  function stopBehavior(name, quiet) {
    const o = _running[name];
    if (o) { dropOwner(o); delete _running[name]; }
    if (!quiet) { delete _runArgs[name]; saveRunning(); }
    if (o && !quiet) send('[GEDRAG STOP] ' + name);
    return !!o;
  }

  function startBehavior(name, args) {
    const b = _behaviorCode[name];
    _runArgs[name] = args || {}; saveRunning();
    if (!b) { send('[GEDRAG FOUT] ' + name + ': bestaat (nog) niet'); return false; }
    stopBehavior(name, true);
    const owner = { label: name, version: b.version, listeners: [], timers: [], alive: true };
    _running[name] = owner;
    const api = makeApi(owner, 'GEDRAG', '__ghk_beh_' + name);
    api.args = args || {};
    try { (new Function('api', b.code))(api); send('[GEDRAG START] ' + name + ' ' + JSON.stringify(api.args)); return true; }
    catch (e) { send('[GEDRAG FOUT] ' + name + ' laden: ' + e.message); stopBehavior(name, true); return false; }
  }

  // New code from the server: hot-swap running behaviors, resume ones that were on before a reload.
  function setBehaviors(map) {
    _behaviorCode = map || {};
    Object.keys(_runArgs).forEach(function(name) {
      const o = _running[name], b = _behaviorCode[name];
      if (!b) return;
      if (!o || o.version !== b.version) startBehavior(name, _runArgs[name]);
    });
  }

  // Console capture: page errors/warnings go to the log so Claude can debug without the player
  // copying DevTools output. Our own code's errors ([CONSOLE FOUT], matched below) reach Claude's
  // live stream; everything else ([CONSOLE]) only lands in chat.log.
  (function() {
    const OURS = /live-log|onPacket|parser|ws\.js|bridge|Gheloo|BOT|GEDRAG|SKILL|sendPacket|Worker/i;
    const recent = {};
    function fmt(a) {
      return Array.prototype.map.call(a, function(x) {
        if (x instanceof Error) return x.message + ' @ ' + String(x.stack || '').split('\n').slice(1, 3).map(function(l) { return l.trim(); }).join(' < ');
        if (typeof x === 'object') { try { return JSON.stringify(x).slice(0, 300); } catch (_) { return String(x); } }
        return String(x);
      }).join(' ').slice(0, 600);
    }
    function capture(level, text) {
      if (!_llOn || recent[text] > Date.now() - 10000) return;
      recent[text] = Date.now();
      send((OURS.test(text) ? '[CONSOLE FOUT] ' : '[CONSOLE] ') + level + ': ' + text);
    }
    ['error', 'warn'].forEach(function(level) {
      const orig = console[level];
      console[level] = function() { try { capture(level, fmt(arguments)); } catch (_) {} return orig.apply(console, arguments); };
    });
    window.addEventListener('error', function(e) { capture('uncaught', (e.message || '') + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno); });
    window.addEventListener('unhandledrejection', function(e) { capture('promise', fmt([e.reason])); });
  })();

  function selfIndex() {
    const users = (window.Room && window.Room.users) || {};
    for (const k in users) if (users[k].name === window._selfName) return users[k].index;
    return null;
  }

  // Guess mode: say candidates one by one (chat flood limit ~0.8s). In wired quiz rooms a correct
  // answer comes back as a whisper from yourself, a wrong one as normal chat — so the first own
  // whisper matching a tried guess stops the run.
  const GUESS_MS = 850;
  let _guessList = [];
  let _guessTried = [];
  let _guessTimer = null;

  function stopGuessing(reason) {
    if (!_guessTimer) return;
    clearInterval(_guessTimer);
    _guessTimer = null;
    send('[GOK STOP] ' + reason + ' (' + _guessTried.length + ' geprobeerd, ' + _guessList.length + ' over)');
    _guessList = [];
    if (window.__ll_render) window.__ll_render();
  }

  function startGuessing(list) {
    stopGuessing('nieuwe lijst');
    _guessList = list.slice();
    _guessTried = [];
    send('[GOK START] ' + list.length + ' kandidaten');
    _guessTimer = setInterval(function() {
      if (!_guessList.length) { stopGuessing('lijst op, niks goed'); return; }
      const g = _guessList.shift();
      _guessTried.push(g.toLowerCase());
      window.Game.say(g);
      if (window.__ll_render) window.__ll_render();
    }, GUESS_MS);
  }

  window.onPacket('Whisper', function(p) {
    if (!_guessTimer || _llInjecting || p.direction !== 'IN' || !p.parsed || p.parsed.userIndex !== selfIndex()) return;
    if (_guessTried.indexOf(String(p.parsed.text).toLowerCase()) !== -1) stopGuessing('GOED: ' + p.parsed.text);
  });
  window.onPacket('FloodControl', function() { stopGuessing('flood control — te snel'); });
  window.onPacket('RoomReady', function() { stopGuessing('andere kamer'); unloadBot('andere kamer'); });

  // Habbo chat is Latin-1: characters above U+00FF render as a broken glyph.
  const SAFE = { '→': '>', '←': '<', '—': '-', '–': '-', '…': '...', '‘': "'", '’': "'", '“': '"', '”': '"', '•': '*', '✓': 'v' };
  function habboSafe(t) { return String(t).replace(/[^\u0000-ÿ]/g, function(c) { return SAFE[c] !== undefined ? SAFE[c] : ''; }); }

  // Tips always stay client-side; only answers follow the panel's mode.
  function deliver(a) {
    if (a.kind === 'guess') { startGuessing(a.list || []); return; }
    if (a.kind === 'stop') { stopGuessing('gestopt door Claude'); return; }
    // Room teleport on the player's own :log request — allowed without Autoplay.
    if (a.kind === 'goto') { sendRaw('OUT', 'OpenFlatConnection', '{i:' + parseInt(a.text) + '}{b:false}{b:false}'); return; }
    if (a.kind === 'msg') { deliver({ kind: 'tip', text: a.text, role: 'msg' }); return; }
    if (a.kind === 'say') {
      // "/w naam tekst" → fluister terug (AFK-modus antwoordt op fluisteraars), anders gewoon zeggen.
      const w = /^\/w\s+(\S+)\s+([\s\S]+)$/.exec(String(a.text));
      if (w) window.Game.whisper(w[1], w[2]); else window.Game.say(String(a.text));
      return;
    }
    if (a.kind === 'packet') {
      if (!_llAuto) { send('[BOT] pakket genegeerd, Autoplay staat uit: ' + a.dir + ' ' + a.name); return; }
      sendRaw(a.dir, a.name, a.expr);
      return;
    }
    let text = a.text;
    if (a.kind !== 'tip' && _llMode === 'say') { window.Game.say(text); return; }
    const idx = selfIndex();
    const id = (window.PKT && Object.keys(window.PKT.IN).find(function(k) { return window.shortName(window.PKT.IN[k], 'IN') === 'Whisper'; }));
    if (idx === null || !id) { console.warn('[Live Log] no self index / Whisper id for answer:', text); return; }
    const role = a.role || (a.kind === 'answer' ? 'answer' : 'tip');
    text = habboSafe(text);
    const s = ((a.color || _ui.colors[role] || '') + text).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    _llInjecting = true;
    try { window.sendPacket('IN', parseInt(id), '{i:' + idx + '}{s:"' + s + '"}{i:0}{i:' + _ui.style + '}{i:0}{i:-1}'); }
    finally { _llInjecting = false; }
  }

  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_livelog_resp') return;
    let changed = _llServerOk !== e.data.ok;
    _llServerOk = e.data.ok;
    (e.data.answers || []).forEach(function(a) { if (_llOn) deliver(a); });
    if (e.data.bot) {
      if (!e.data.bot.code) unloadBot('script verwijderd');
      else if (_llAuto && (!_bot || _bot.version !== e.data.bot.version)) loadBot(e.data.bot);
    }
    if (e.data.behaviors) { _behaviorsVersion = e.data.behaviors.version; setBehaviors(e.data.behaviors.map); }
    if (e.data.ui && e.data.ui.colors) { _ui = e.data.ui; try { localStorage.setItem('__ghk_ll_ui', JSON.stringify(_ui)); } catch (_) {} }
    if (e.data.skills) {
      _skills = e.data.skills.list || []; _skillsVersion = e.data.skills.version;
      try { localStorage.setItem('__ghk_ll_skills', JSON.stringify(e.data.skills)); } catch (_) {}
    }
    if (Array.isArray(e.data.rooms)) { _llRooms = e.data.rooms; changed = true; }
    if (typeof e.data.notes === 'string' && e.data.notes !== _llNotes) { _llNotes = e.data.notes; changed = true; }
    if (changed && window.__ll_render) window.__ll_render();
  });

  function send(line) { if (_llOn && !_llInjecting) queue.chat.push(line); }

  // Watch mode (":log nu komen er vragen van papler" … ":log stop met antwoorden"): that player's
  // chat is tagged [WATCH] so it reaches Claude's filtered stream, Claude answers via /say.
  const _watch = new Set();

  function who(index) {
    const u = window.Room && window.Room.users[index];
    if (!u) return '#' + index;
    return u.name + (u.isBot ? ' [BOT]' : u.isPet ? ' [PET]' : '');
  }

  ['Chat', 'Shout', 'Whisper'].forEach(function(kind) {
    window.onPacket(kind, function(p) {
      if (p.direction !== 'IN' || !p.parsed) return;
      // [ZELF …] = your own avatar's lines (wired quiz questions/answers show up there); Claude's
      // live stream filters on it, other players' chat only lands in the log.
      const own = p.parsed.userIndex === selfIndex();
      const u = window.Room && window.Room.users[p.parsed.userIndex];
      const watched = u && _watch.has(String(u.name).toLowerCase());
      send('[' + (watched ? 'WATCH ' : '') + (own ? 'ZELF ' : '') + kind.toUpperCase() + '] ' + who(p.parsed.userIndex) + ': ' + p.parsed.text);
    });
  });

  // Your own steps: furni you click / doors you walk through, with the furni name.
  function furniName(id, wall) {
    const f = window.Room && (wall ? window.Room.wallItems : window.Room.floorItems)[id];
    return f ? (f.furniName || f.classname || 'furni') + ' #' + id + (wall ? '' : ' (' + f.x + ',' + f.y + ')') : 'furni #' + id;
  }
  [['UseFurniture', false], ['UseWallItem', true], ['EnterOneWayDoor', false]].forEach(function(e) {
    window.onPacket(e[0], function(p) {
      if (p.direction !== 'OUT') return;
      const r = window.makeReader(p.raw); if (!r) return;
      send('[IK] ' + (e[0] === 'EnterOneWayDoor' ? 'loopt door ' : 'klikt ') + furniName(r.int(), e[1]));
    });
  });

  // ── Jarvis skills ──
  // The first time the player asks something via :log, Claude handles it and saves a reusable
  // skill (tools/live-logs/rooms/0/skills.json: {name, pattern, code}). The server pushes the set
  // here; after that a matching :log runs the skill instantly in the page, no Claude round trip.
  let _skills = [];
  let _skillsVersion = 0;
  let _behaviorsVersion = 0;
  try { const c = JSON.parse(localStorage.getItem('__ghk_ll_skills')); if (c) { _skills = c.list || []; _skillsVersion = c.version || 0; } } catch (_) {}

  let _history = [];
  try { _history = JSON.parse(localStorage.getItem('__ghk_ll_history')) || []; } catch (_) {}
  window.onPacket('RoomReady', function(p) {
    const id = p.parsed && p.parsed.roomId;
    if (id && _history[0] !== id) {
      _history.unshift(id);
      _history = _history.slice(0, 30);
      try { localStorage.setItem('__ghk_ll_history', JSON.stringify(_history)); } catch (_) {}
    }
  });

  function skillApi() {
    return {
      room: window.Room,
      history: _history,                           // [huidige kamer, vorige, …]
      goto: function(id) { return sendRaw('OUT', 'OpenFlatConnection', '{i:' + parseInt(id) + '}{b:false}{b:false}'); },
      send: function(name, expr, dir) { return sendRaw(dir || 'OUT', name, expr); },
      say: function(t) { return window.Game.say(String(t)); },
      walk: function(x, y) { return window.Game.walkTo(x, y); },
      tip: function(t) { deliver({ kind: 'tip', text: String(t), role: 'confirm' }); },
      log: function(t) { send('[SKILL] ' + t); },
      self: function() { const i = selfIndex(); return i === null ? null : window.Room.users[i]; },
      find: function(name, x, y) {
        return Object.values(window.Room.floorItems).filter(function(f) {
          return (name == null || f.furniName === name || f.classname === name) && (x == null || f.x === x) && (y == null || f.y === y);
        });
      },
      after: function(ms, fn) { return setTimeout(fn, ms); },
      start: function(name, args) { return startBehavior(name, args); },
      stop: function(name) { return stopBehavior(name); },
      running: function() { return Object.keys(_running); },
      msg: function(t) { deliver({ kind: 'tip', text: String(t), role: 'msg' }); },
      user: function(name) { const n = String(name).toLowerCase(); return Object.values(window.Room.users).find(function(u) { return String(u.name).toLowerCase() === n; }) || null; },
    };
  }

  function runSkill(text) {
    for (let i = 0; i < _skills.length; i++) {
      const sk = _skills[i];
      let m = null;
      try { m = new RegExp(sk.pattern, 'i').exec(text); } catch (_) { continue; }
      if (!m) continue;
      try { (new Function('api', 'm', sk.code))(skillApi(), m); send('[SKILL] ' + sk.name + ': ' + text); return true; }
      catch (e) { send('[SKILL FOUT] ' + sk.name + ': ' + e.message + ' — vraag: ' + text); return true; }
    }
    return false;
  }

  // ── Panel state, shared by the buttons and the ":log …" chat controls ──
  function setOn(on) {
    if (_llOn === on) return;
    _llOn = on;
    if (!_llOn) { stopGuessing('Live Log uit'); unloadBot('Live Log uit'); queue.chat = []; queue.pkt = []; _llServerOk = null; }
    else if (window.Room && window.Room.id) send('=== ROOM ' + window.Room.id + (window.Room.name ? ' — ' + window.Room.name + ' (eigenaar: ' + window.Room.ownerName + ')' : '') + ' ===');
    if (window.__ll_render) window.__ll_render();
  }
  function setMode(m) { _llMode = m; if (window.__ll_render) window.__ll_render(); }
  function setAuto(on) {
    _llAuto = on;
    if (!_llAuto) unloadBot('Autoplay uit');
    if (window.__ll_render) window.__ll_render();
  }

  // Natural-language panel control: ":log aan", ":log doe log aan", ":log antwoorden op alleen ik",
  // ":log autoplay uit", ":log maak een autoplay bot hiervan". Works while Live Log is off too.
  const ON = /\b(aan|on|start|aanzetten)\b/i, OFF = /\b(uit|off|stop|uitzetten)\b/i;
  function control(q) {
    const t = q.toLowerCase();
    if (/stop.*(antwoord|beantwoord|letten|vragen)|niet meer (antwoorden|beantwoorden)/.test(t)) {
      if (!_watch.size) return 'Ik beantwoordde niemand';
      const names = Array.from(_watch).join(', ');
      _watch.clear(); send('[WATCH STOP] ' + names);
      return 'Gestopt met antwoorden (' + names + ')';
    }
    const w = /(vragen|berichten|chat|let op)\b.*?\bvan\s+(?:de\s+)?(?:gebruiker|speler|user)?\s*@?([^\s,.!?]+)/.exec(q);
    if (w) {
      if (!_llOn) setOn(true);
      _watch.add(w[2].toLowerCase());
      send('[WATCH START] ' + w[2] + ' — instructie: ' + q);
      return 'Ik let op vragen van ' + w[2];
    }
    if (/(maak|bouw|verbeter|leer).*(bot|autoplay)|(bot|autoplay).*(maken|bouwen|hiervan)/.test(t)) {
      const id = window.Room && window.Room.id;
      if (!id) return 'Geen kamer gevonden';
      if (!_llOn) setOn(true);
      queue.req.push({ room: String(id) });
      return 'Bot aangevraagd bij Claude voor deze kamer';
    }
    if (/autoplay|auto play|bot spelen/.test(t) && (ON.test(t) || OFF.test(t))) { setAuto(!OFF.test(t)); return 'Autoplay ' + (_llAuto ? 'aan' : 'uit'); }
    if (/antwoord|antwoorden/.test(t)) {
      if (/alleen ik|alleen mij|mij|prive|privé|oranje|stil/.test(t)) { setMode('client'); return 'Antwoorden: alleen ik'; }
      if (/poppetje|hardop|zeg|zegt|iedereen|publiek/.test(t)) { setMode('say'); return 'Antwoorden: poppetje zegt het'; }
    }
    if ((/^(aan|uit|on|off)$/.test(t) || /log|live|meelezen|meelees/.test(t)) && (ON.test(t) || OFF.test(t))) {
      setOn(!OFF.test(t)); return 'Live Log ' + (_llOn ? 'aan' : 'uit');
    }
    return null;
  }

  // ":log <vraag>" in chat goes to Claude only — blocked before it reaches the server.
  function onLogCmd(raw, logId) {
    if (logId !== 1314 || raw.byteLength <= 8) return;
    const len = new DataView(raw).getUint16(6);
    const txt = new TextDecoder().decode(new Uint8Array(raw, 8, len));
    if (!/^:log(\s|$)/i.test(txt)) return;
    const isStep = txt.charAt(4) === '\u00a0' || txt.charAt(5) === '\u00a0';   // stap uit een reeks (skill)
    const q = txt.slice(4).replace(/\u00a0/g, ' ').trim();
    deliver({ kind: 'tip', text: q || '(vastgelopen)', role: isStep ? 'step' : 'own' });   // eigen vraag terugzien
    const done = q && control(q);
    if (done) { deliver({ kind: 'tip', text: done, role: 'confirm' }); return { block: true }; }
    if (!_llOn) { deliver({ kind: 'tip', text: 'Live Log staat uit — typ :log aan', role: 'confirm' }); return { block: true }; }
    if (!q || !runSkill(q)) queue.chat.push('[VRAAG] ' + (q || 'ik weet niet wat ik moet doen'));
    return { block: true };
  }
  window._outgoingManipulators.push(onLogCmd);
  // Worker mode: the worker itself drops ":log" chat (core/ws.js); this only handles it.
  if (window.__ghk_workerOutHooks) window.__ghk_workerOutHooks.push(onLogCmd);

  window.onPacket('RoomReady', function(p) {
    send('=== ROOM ' + (p.parsed ? p.parsed.roomId : '?') + ' ===');
  });

  let lastInfo = '';
  window.onPacket('GetGuestRoomResult', function(p) {
    if (!p.parsed || !p.parsed.room) return;
    const info = '[ROOM INFO] ' + p.parsed.room.roomName + ' — eigenaar: ' + p.parsed.room.ownerName;
    if (info !== lastInfo && _llOn) send(lastInfo = info);
    if (_llOn) queue.meta.push({ id: p.parsed.room.flatId, name: p.parsed.room.roomName, owner: p.parsed.room.ownerName });
  });

  function fmt(tokens) {
    return tokens.map(function(t) {
      return t.t === 's' ? '{s:"' + t.v + '"}' : t.t === 'x' ? '{x:' + t.v.toString(16) + '}' : '{' + t.t + ':' + t.v + '}';
    }).join('');
  }

  // Notification-style packets have no shared layout — dump every readable string they carry.
  const NOTIFY = /Notification|Broadcast|Alert|Wired|Moderator|MOTD|Bubble|Caution|Thread|Forum/;
  // Fallback for packets the heuristic decoder mangles (forum posts start with binary fields):
  // pull readable text runs straight out of the UTF-8 bytes.
  function textRuns(raw) {
    try { return (new TextDecoder().decode(raw.slice(6)).match(/[\p{L}\p{N}\p{P}\p{Zs}\n<>+()]{12,}/gu) || []).map(function(t) { return t.replace(/\s+/g, ' ').trim(); }).filter(function(t) { return /\p{L}{3}/u.test(t); }); }
    catch (_) { return []; }
  }
  window.PacketStore.subscribe(function(p) {
    if (!_llOn || !window.__hbl_decode) return;
    let tokens = [];
    try { tokens = window.__hbl_decode(p.raw); } catch (_) {}
    const body = fmt(tokens);
    queue.pkt.push([window.Room && window.Room.id, p.direction + ' ' + (p.name || '?') + '(' + p.header + ') ' + body]);

    if (p.direction !== 'IN' || !p.name || !NOTIFY.test(p.name)) return;
    let strs = tokens.filter(function(t) { return t.t === 's' && t.v.trim(); }).map(function(t) { return t.v; });
    if (/Thread|Forum/.test(p.name)) strs = textRuns(p.raw);
    send('[' + p.name + '] ' + (strs.length ? strs.join(' | ') : '(no text)'));
  });

  function buildLiveLogPanel() {
    const style = document.createElement('style');
    style.textContent = [
      '#__ll,#__llb{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__ll *,#__llb *{box-sizing:border-box}',
      '.__ll_card_outer{background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb;display:flex;flex-direction:column}',
      '.__ll_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__ll_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__ll_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__ll_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__ll_close:hover{color:#eceefb}',
      '.__ll_btn{border:none;border-radius:8px;font-size:12px;font-weight:800;padding:10px;cursor:pointer;width:100%}',
      '.__ll_btn_secondary{background:#1c1e2a;color:#82849a;border:1px solid #23252f}',
      '.__ll_btn_secondary:hover{color:#eceefb}',
      '.__ll_btn_armed{background:#A6B0FF;color:#0A0B10}',
      '.__ll_btn_armed:hover{filter:brightness(1.08)}',
      '.__ll_small{margin-top:8px;background:none;border:none;color:#5c5e6b;font-size:11px;cursor:pointer;padding:2px 0}',
      '.__ll_small:hover{color:#eceefb}',
      '.__ll_notes{margin-top:6px;max-height:260px;overflow:auto;white-space:pre-wrap;user-select:text;background:#0A0B10;border:1px solid #23252f;border-radius:8px;padding:8px;font:11px/1.45 ui-monospace,Consolas,monospace;color:#d5d7e6}',
      '.__ll_info{margin-top:6px;color:#82849a;font-size:11px;line-height:1.4}',
      '.__ll_search{width:100%;margin-top:8px;padding:8px 10px;border-radius:8px;border:1px solid #23252f;background:#0A0B10;color:#eceefb;font-size:12px;outline:none;user-select:text}',
      '.__ll_list{margin-top:8px;max-height:300px;overflow:auto;display:flex;flex-direction:column;gap:6px}',
      '.__ll_row{background:#0A0B10;border:1px solid #23252f;border-radius:8px;padding:8px}',
      '.__ll_row_t{font-weight:700;color:#eceefb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.__ll_row_s{color:#82849a;font-size:11px;margin:2px 0 6px}',
      '.__ll_row .__ll_btn{padding:6px;font-size:11px}',
    ].join('');
    document.head.appendChild(style);

    function card(id, title, width, body) {
      const el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:fixed;top:16px;right:16px;width:' + width + 'px;z-index:1000;user-select:none;display:none';
      el.innerHTML =
        '<div class="__ll_card_outer">' +
          '<div class="__ll_hdr" id="' + id + '_hdr">' +
            '<span class="__ll_eyebrow">Gheloo</span>' +
            '<span class="__ll_title">' + title + '</span>' +
            '<span class="__ll_close" id="' + id + '_close">&times;</span>' +
          '</div>' +
          '<div style="padding:12px">' + body + '</div>' +
        '</div>';
      document.body.appendChild(el);
      window.__ghk_makeDraggable(el, el.querySelector('#' + id + '_hdr'), '__ghk' + id + '_pos', e => e.target.id === id + '_close');
      el.querySelector('#' + id + '_close').addEventListener('click', () => { el.style.display = 'none'; window.__ll_render(); });
      return el;
    }

    const ll = card('__ll', 'Live Log', 280,
      '<button id="__ll_toggle" class="__ll_btn __ll_btn_secondary">Uit</button>' +
      '<button id="__ll_bots" class="__ll_btn __ll_btn_secondary" style="margin-top:6px"></button>' +
      '<button id="__ll_guess" class="__ll_btn __ll_btn_armed" style="margin-top:6px;display:none"></button>' +
      '<button id="__ll_logs" class="__ll_small"></button>' +
      '<div id="__ll_logs_box" style="display:none">' +
        '<div class="__ll_info" id="__ll_info"></div>' +
        '<div class="__ll_notes" id="__ll_notes"></div>' +
      '</div>');

    const lb = card('__llb', 'Autoplay bots', 300,
      '<button id="__llb_auto" class="__ll_btn __ll_btn_secondary"></button>' +
      '<input id="__llb_q" class="__ll_search" placeholder="Zoek kamer (naam, eigenaar of id)">' +
      '<div class="__ll_list" id="__llb_list"></div>' +
      '<div class="__ll_info" id="__llb_info"></div>');
    lb.style.right = '308px';

    function esc(t) {
      return String(t == null ? '' : t).replace(/[&<>"]/g, function(c) {
        return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;';
      });
    }

    // Kamers komen uit het archief op de server (rooms/<id>/meta + bot.js), ververst zolang dit venster open is.
    function renderBots() {
      const au = lb.querySelector('#__llb_auto');
      au.textContent = !_llAuto ? 'Autoplay: uit' : _bot ? 'Autoplay: aan — bot speelt (' + _bot.room + ')' : 'Autoplay: aan — geen bot hier';
      au.className = _llAuto ? '__ll_btn __ll_btn_armed' : '__ll_btn __ll_btn_secondary';
      const q = lb.querySelector('#__llb_q').value.trim().toLowerCase();
      const here = String(window.Room && window.Room.id);
      const rows = _llRooms
        .filter(function(r) { return !q || (r.name + ' ' + r.owner + ' ' + r.id).toLowerCase().indexOf(q) !== -1; })
        .sort(function(a, b) { return (b.id === here) - (a.id === here) || (b.lastSeen || 0) - (a.lastSeen || 0); })
        .slice(0, 50);
      const html = rows.map(function(r) {
        const status = r.bot ? 'bot klaar' : r.requested ? 'aangevraagd bij Claude…' : 'nog geen bot';
        return '<div class="__ll_row">' +
          '<div class="__ll_row_t">' + (r.id === here ? '● ' : '') + esc(r.name || ('Kamer ' + r.id)) + '</div>' +
          '<div class="__ll_row_s">' + esc(r.owner || '?') + ' · #' + esc(r.id) + ' · ' + status + '</div>' +
          '<button class="__ll_btn __ll_btn_secondary" data-req="' + esc(r.id) + '">' + (r.bot ? 'Verbeter bot met Claude' : 'Maak bot met Claude') + '</button>' +
        '</div>';
      }).join('');
      const list = lb.querySelector('#__llb_list');
      if (list.__html !== html) { list.innerHTML = html; list.__html = html; }
      lb.querySelector('#__llb_info').textContent = !_llOn ? 'Zet Live Log aan om kamers te laden.'
        : _llRooms.length ? rows.length + ' van ' + _llRooms.length + ' gelogde kamers' : 'Laden…';
    }

    lb.querySelector('#__llb_list').addEventListener('click', function(e) {
      const id = e.target && e.target.getAttribute('data-req');
      if (!id) return;
      queue.req.push({ room: id });
      const r = _llRooms.find(function(x) { return x.id === id; });
      if (r) r.requested = true;
      renderBots();
    });
    lb.querySelector('#__llb_q').addEventListener('input', renderBots);
    lb.querySelector('#__llb_auto').addEventListener('click', () => { setAuto(!_llAuto); });

    window.__ll_botsOpen = function() { return lb.style.display !== 'none'; };

    window.__ll_render = function() {
      const btn = ll.querySelector('#__ll_toggle');
      btn.textContent = _llOn ? 'Aan — Claude leest mee' : 'Uit';
      btn.className = _llOn ? '__ll_btn __ll_btn_armed' : '__ll_btn __ll_btn_secondary';
      const bb = ll.querySelector('#__ll_bots');
      bb.textContent = 'Autoplay bots…' + (_llAuto ? (_bot ? '  (speelt)' : '  (aan)') : '');
      bb.className = _llAuto ? '__ll_btn __ll_btn_armed' : '__ll_btn __ll_btn_secondary';
      const g = ll.querySelector('#__ll_guess');
      g.style.display = _guessTimer ? 'block' : 'none';
      if (_guessTimer) g.textContent = 'Stop gokken (' + _guessTried.length + ' gedaan, ' + _guessList.length + ' over)';
      ll.querySelector('#__ll_logs').textContent = (_llShowLogs ? '▾ ' : '▸ ') + 'Logs' + (_llOn ? (_llServerOk === false ? ' · server offline' : ' · verbonden') : '');
      ll.querySelector('#__ll_logs_box').style.display = _llShowLogs ? 'block' : 'none';
      ll.querySelector('#__ll_info').textContent = !_llOn
        ? 'Chat, bots, wired en pakketten naar tools/live-logs.'
        : _llServerOk === false ? 'Server niet bereikbaar — start: node tools/live-log-server.js'
        : 'Verbonden met server.';
      const notesEl = ll.querySelector('#__ll_notes');
      notesEl.style.display = _llNotes.trim() ? 'block' : 'none';
      if (notesEl.textContent !== _llNotes) notesEl.textContent = _llNotes;
      if (window.__ll_botsOpen()) renderBots();
    };

    ll.querySelector('#__ll_guess').addEventListener('click', () => { stopGuessing('gestopt door jou'); });
    ll.querySelector('#__ll_logs').addEventListener('click', () => { _llShowLogs = !_llShowLogs; window.__ll_render(); });
    ll.querySelector('#__ll_bots').addEventListener('click', () => {
      lb.style.display = window.__ll_botsOpen() ? 'none' : 'block';
      window.__ll_render();
    });

    ll.querySelector('#__ll_toggle').addEventListener('click', () => { setOn(!_llOn); });
    window.__ll_render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(buildLiveLogPanel); }); else window.__ghk_ready(buildLiveLogPanel);
})();

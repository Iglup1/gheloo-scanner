(function() {
  if (window.__ghk_uit && window.__ghk_uit('afkbuilder')) return; // hidden in the menu = off
  if (document.getElementById('__arb_panel')) return;

  // AFK Room Builder — builds a tiny 3-tile AFK room in one click: new room, custom floor,
  // a "Herhaal reactie (lang)" trigger + "Geef effect" action stacked on (5,5), room
  // settings, rights for one user, then ":wired" to hide the wired.
  //
  // Every packet below is replayed from a real hand-built capture (Live Log, room 5064956,
  // 2026-11-02) — the expr strings re-encode to the same bytes, only the room id / item ids /
  // room name are substituted. Don't "clean up" odd-looking fields (e.g. SaveRoomSettings'
  // {i:196608}): they're byte runs the logger split at int boundaries, not real values.
  //  1. CreateFlat {s:name}{s:""}{s:"model_e"}{i:32}{i:10}{i:0}   → IN FlatCreated {i:roomId}{s:name}
  //     (category 32 / max 10 / trade 0 — other values earned a "Leet Regels" warning before)
  //  2. OpenFlatConnection → RoomReady
  //  3. UpdateFloorProperties (3 tiles 3..5,5, door 3,5 dir 2) → server reloads the room → re-enter
  //  4. GetCatalogPage + PurchaseFromCatalog per wired → IN UnseenItems {i:1}{i:1}{i:1}{i:itemId}
  //     (inventory id == room item id after placing)
  //  5. PlaceObject {s:"id 5 5 0"} → ObjectAdd, then UpdateTrigger/UpdateAction → WiredSaveSuccess
  //  6. SaveRoomSettings, AssignRights {i:userId}, Chat ":wired"

  const PLAN = ['xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxx000xxxxxx',
    'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx',
    'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx'].join('\\r');
  const TRIGGER = { page: 143, offer: 232243, name: 'wf_trg_period_long' };   // WIRED: Herhaal reactie (lang)
  const ACTION  = { page: 144, offer: 232095, name: 'wf_cstm_enable' };       // WIRED Reactie: Geef effect
  const WIRED_X = 5, WIRED_Y = 5;
  const DEFAULT_RIGHTS_ID = 4502029;   // kadet
  const RIGHTS_KEY = '__arb_rights';
  // Room name = random everyday Dutch word, new one per build.
  const WORDS = ('appel banaan boom bloem wolk zon maan ster regen sneeuw wind storm zee strand duin bos weide rivier ' +
    'brug molen kaas fiets tulp klomp boot haven kasteel toren tuin vijver eend uil vos beer haas egel mus kikker ' +
    'vlinder bij mier slak paard koe schaap geit kip hond kat muis lamp stoel tafel bank kussen deken spiegel klok ' +
    'sleutel deur raam dak muur trap kelder zolder keuken oven pan lepel vork beker thee koffie soep brood taart ' +
    'koek snoep drop pannenkoek wafel ijsje honing jam boter melk peer kers druif citroen oranje groen blauw paars ' +
    'rust stilte droom slaap nacht ochtend avond zomer winter lente herfst feest muziek liedje dans spel puzzel boek ' +
    'pen papier brief kaart reis koffer trein bus auto vliegtuig raket planeet komeet regenboog').split(' ');
  function _randomName() { return WORDS[Math.floor(Math.random() * WORDS.length)]; }

  function _outId(name) {
    if (!window.PKT || !window.PKT.OUT) return null;
    for (const id in window.PKT.OUT) {
      if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return parseInt(id);
    }
    return null;
  }
  function _send(name, expr) {
    const id = _outId(name);
    if (id === null) throw new Error(name + ' not found in PKT');
    window.sendPacket('OUT', id, expr || '');
  }
  function _sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
  function _esc(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

  // One-shot waiter per IN packet name: resolves with the first packet `match` accepts, or
  // null on timeout. window.onPacket has no unsubscribe, so listeners are registered once and
  // look up the current waiter list.
  const _waiters = {};
  function _listen(name) {
    if (_waiters[name]) return;
    _waiters[name] = [];
    window.onPacket(name, function(p) {
      _waiters[name].slice().forEach(function(w) {
        let v;
        try { v = w.match(p); } catch (_) { v = undefined; }
        if (v === undefined || v === false) return;
        _waiters[name].splice(_waiters[name].indexOf(w), 1);
        clearTimeout(w.timer);
        w.resolve(v);
      });
    });
  }
  function _waitFor(name, match, ms) {
    _listen(name);
    return new Promise(function(resolve) {
      const w = { match: match || function() { return true; }, resolve: resolve };
      w.timer = setTimeout(function() {
        const i = _waiters[name].indexOf(w);
        if (i >= 0) _waiters[name].splice(i, 1);
        resolve(null);
      }, ms || 6000);
      _waiters[name].push(w);
    });
  }
  ['FlatCreated', 'RoomReady', 'UnseenItems', 'ObjectAdd', 'WiredSaveSuccess'].forEach(_listen);

  function _firstInt(p) { const r = window.makeReader(p.raw); return r ? r.int() : undefined; }
  // UnseenItems: {i:categoryCount} then per category {i:category}{i:n}{i:id}*n — last id wins.
  function _unseenId(p) {
    const r = window.makeReader(p.raw); if (!r) return undefined;
    let id;
    const cats = r.int();
    for (let c = 0; c < cats; c++) { r.int(); const n = r.int(); for (let i = 0; i < n; i++) id = r.int(); }
    return id;
  }

  async function _enter(roomId) {
    const ready = _waitFor('RoomReady', null, 8000);
    _send('OpenFlatConnection', '{i:' + roomId + '}{b:false}{b:false}');
    return ready;
  }

  async function _buy(item) {
    _send('GetCatalogPage', '{i:' + item.page + '}{i:-1}{s:"NORMAL"}');
    await _sleep(400);
    const got = _waitFor('UnseenItems', _unseenId, 6000);
    _send('PurchaseFromCatalog', '{i:' + item.page + '}{i:' + item.offer + '}{i:0}{b:false}{b:true}');
    return got;
  }

  async function _place(itemId) {
    const added = _waitFor('ObjectAdd', function(p) { return _firstInt(p) === itemId ? true : undefined; }, 6000);
    _send('PlaceObject', '{s:"' + itemId + ' ' + WIRED_X + ' ' + WIRED_Y + ' 0"}');
    return added;
  }

  let _running = false, _stop = false;

  async function build(name, rightsId, log) {
    function step(msg) { if (_stop) throw new Error('gestopt'); log(msg); }

    step('Kamer maken…');
    const created = _waitFor('FlatCreated', function(p) { const r = window.makeReader(p.raw); return { roomId: r.int(), name: r.str() }; }, 6000);
    _send('CreateFlat', '{s:"' + _esc(name) + '"}{s:""}{s:"model_e"}{i:32}{i:10}{i:0}');
    const room = await created;
    if (!room) throw new Error('geen FlatCreated');
    const roomId = room.roomId;

    step('Kamer ' + roomId + ' binnengaan…');
    if (!await _enter(roomId)) throw new Error('kamer niet binnengekomen');
    await _sleep(600);

    step('Vloer instellen…');
    _send('UpdateFloorProperties', '{s:"' + PLAN + '"}{i:3}{i:5}{i:2}{i:0}{i:0}{i:-1}');
    await _sleep(1500);   // server reloads the room ("kamermodel is aangepast")
    // The reload can take longer (slow VPN route) — try the re-enter up to 3 times.
    let back = false;
    for (let i = 0; i < 3 && !back; i++) { if (i) await _sleep(2000); back = !!(await _enter(roomId)); }
    if (!back) throw new Error('opnieuw binnengaan na vloer mislukt (kamer ' + roomId + ')');
    await _sleep(800);

    step('Wired kopen…');
    const trgId = await _buy(TRIGGER);
    if (!trgId) throw new Error('trigger kopen mislukt');
    await _sleep(500);
    const actId = await _buy(ACTION);
    if (!actId) throw new Error('reactie kopen mislukt');
    await _sleep(500);

    step('Trigger plaatsen + instellen…');
    if (!await _place(trgId)) throw new Error('trigger plaatsen mislukt');
    await _sleep(400);
    let saved = _waitFor('WiredSaveSuccess', null, 5000);
    _send('UpdateTrigger', '{i:' + trgId + '}{i:1}{i:38}{i:0}{i:0}{i:0}{i:0}{i:0}{b:false}{b:false}');
    if (!await saved) throw new Error('trigger opslaan mislukt');
    await _sleep(400);

    step('Reactie plaatsen + instellen…');
    if (!await _place(actId)) throw new Error('reactie plaatsen mislukt');
    await _sleep(400);
    saved = _waitFor('WiredSaveSuccess', null, 5000);
    _send('UpdateAction', '{i:' + actId + '}{i:0}{s:"0"}{i:0}{i:0}{i:0}{i:0}{i:1}{i:0}{i:0}');
    if (!await saved) throw new Error('reactie opslaan mislukt');
    await _sleep(400);

    step('Kamerinstellingen…');
    _send('SaveRoomSettings', '{i:' + roomId + '}{s:"' + _esc(name) + '"}{i:0}{i:196608}{i:10}{i:32}{i:0}{i:0}{i:256}{i:0}{i:0}{i:0}{i:1}{i:0}{i:0}{i:0}{i:0}{i:0}{i:0}');
    await _sleep(600);

    if (rightsId) {
      step('Rechten geven aan ' + rightsId + '…');
      _send('AssignRights', '{i:' + rightsId + '}');
      await _sleep(600);
    }

    step('Wired verbergen (:wired)…');
    _send('Chat', '{s:":wired"}{i:0}');
    await _sleep(300);
    return roomId;
  }

  // Automation hook for the Gheloo Scanner's "Sterren farm" (Scanner/farm.js),
  // which drives AFK accounts through this exact builder instead of re-implementing it:
  //   await window.__arb.build(rightsId)  -> roomId (new room, random name)
  //   await window.__arb.enter(roomId)    -> true once RoomReady arrives (false on timeout)
  // build() refuses while a build (button or hook) is already running.
  window.__arb = {
    build: async function(rightsId) {
      if (_running) throw new Error('er loopt al een build');
      _running = true; _stop = false;
      try { return await build(_randomName(), parseInt(rightsId, 10) || 0, function() {}); }
      finally { _running = false; }
    },
    enter: async function(roomId) { return !!(await _enter(parseInt(roomId, 10))); },
    isRunning: function() { return _running; },
  };

  function init() {
    const style = document.createElement('style');
    style.textContent = [
      '#__arb_panel{position:fixed;top:16px;right:16px;width:280px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__arb_panel *{box-sizing:border-box}',
      '.__arb_wrap{display:flex;flex-direction:column;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}',
      '.__arb_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__arb_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__arb_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__arb_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__arb_close:hover{color:#eceefb}',
      '#__arb_body{padding:12px;display:flex;flex-direction:column;gap:8px}',
      '.__arb_lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#82849a}',
      '.__arb_in{width:100%;background:#1c1e2a;border:1px solid #23252f;border-radius:6px;color:#eceefb;padding:6px 8px;font-size:12px;user-select:text}',
      '.__arb_row{display:flex;gap:6px}',
      '.__arb_btn{font-size:11px;font-weight:600;padding:7px 10px;border-radius:8px;border:none;cursor:pointer;color:#0A0B10;background:#A6B0FF}',
      '.__arb_btn:hover{filter:brightness(1.08)}',
      '.__arb_btn:disabled{opacity:0.45;cursor:not-allowed;filter:none}',
      '.__arb_desc{font-size:9px;color:#5c5e6b;line-height:1.5}',
      '#__arb_status{font-size:10px;color:#82849a;min-height:14px}',
    ].join('');
    document.head.appendChild(style);

    const p = document.createElement('div');
    p.id = '__arb_panel';
    p.innerHTML =
      '<div class="__arb_wrap">' +
        '<div class="__arb_hdr" id="__arb_hdr">' +
          '<span class="__arb_eyebrow">Gheloo</span>' +
          '<span class="__arb_title">AFK Room Builder</span>' +
          '<span class="__arb_close" id="__arb_close">&times;</span>' +
        '</div>' +
        '<div id="__arb_body">' +
          '<div class="__arb_lbl">Rechten voor (user id)</div>' +
          '<input class="__arb_in" id="__arb_rights" placeholder="leeg = geen rechten">' +
          '<div class="__arb_row">' +
            '<button class="__arb_btn" id="__arb_go" style="flex:1">Bouw AFK kamer</button>' +
            '<button class="__arb_btn" id="__arb_stop" disabled>Stop</button>' +
          '</div>' +
          '<div id="__arb_status"></div>' +
          '<div class="__arb_desc">Nieuwe kamer (3 tegels), wired "Herhaal reactie (lang)" + "Geef effect" op 5,5, instellingen, rechten, dan :wired. Koopt 2 wired (credits).</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(p);
    p.style.display = 'none';

    window.__ghk_makeDraggable(p, p.querySelector('#__arb_hdr'), '__ghk_arb_pos', function(e) {
      return e.target.id === '__arb_close';
    });
    p.querySelector('#__arb_close').addEventListener('click', function() { p.style.display = 'none'; });

    const rightsIn = p.querySelector('#__arb_rights');
    const goBtn = p.querySelector('#__arb_go'), stopBtn = p.querySelector('#__arb_stop'), status = p.querySelector('#__arb_status');
    try { const r = localStorage.getItem(RIGHTS_KEY); rightsIn.value = r === null ? String(DEFAULT_RIGHTS_ID) : r; } catch (_) { rightsIn.value = String(DEFAULT_RIGHTS_ID); }

    function log(msg) { status.textContent = msg; }

    goBtn.addEventListener('click', async function() {
      if (_running) return;
      const name = _randomName();
      const rights = parseInt(rightsIn.value, 10) || 0;
      try { localStorage.setItem(RIGHTS_KEY, rightsIn.value.trim()); } catch (_) {}
      _running = true; _stop = false; goBtn.disabled = true; stopBtn.disabled = false;
      try {
        const roomId = await build(name, rights, log);
        log('Klaar — kamer "' + name + '" (' + roomId + ')');
      } catch (e) {
        log('Fout: ' + e.message);
      } finally {
        _running = false; goBtn.disabled = false; stopBtn.disabled = true;
      }
    });
    stopBtn.addEventListener('click', function() { _stop = true; log('Stoppen na deze stap…'); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  } else {
    window.__ghk_ready(init);
  }
})();

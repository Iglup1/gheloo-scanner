// Undo of a picked up wired: with its settings (Build Mode > Instellingen bij ongedaan maken).
// The hotel puts the box back under the same number, but empty (measured 2026-12-26). So just before a
// wired is picked up it is opened unseen and "Klaar" is pressed: the message that the client would then
// send holds every setting. It is kept here instead of sent. After an undo that message is sent, so the box
// is as it was. Not kept: the values of variables, and boxes picked up in a big sweep (more than 25 at once).
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_wiredterug) return;
  window.__ghk_wiredterug = true;

  const CHANGES = [1534, 3776, 2703, 402, 2187, 2009, 3208]; // furni put down, moved or picked up
  const PICK = 3456, USE = 99, HISTORY = 399, MOST = 25;
  const BOX = /^wf_(act|trg|cnd|slc|xtra|var)_/;
  const on = function(k) { return !window.__ghk_build || window.__ghk_build.on(k); };
  const wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  const now = function() { return performance.now(); };
  const until = async function(is, ms) { const t = now(); while (!is() && now() - t < ms) await wait(20); return !!is(); };
  const room = function() { return window.Room ? window.Room.id : 0; };
  const box = function() { return window.__ghk_wired ? window.__ghk_wired.box() : 0; };

  const _kept = new Map();   // furni id -> { room, raw }
  let _skips = 0, _changeAt = -1e9; // sending the settings back is a step in the hotel's history too, one that undo does nothing with
  const _back = new Set();   // put back by an undo, still empty
  let _queue = [], _busy = false, _own = false, _catch = 0, _caught = null, _undoUntil = -1e9, _timer = 0;

  const style = document.createElement('style');
  style.textContent = 'body.ghk-wt .nitro-wired{opacity:0!important;pointer-events:none!important}';
  (document.head || document.documentElement).appendChild(style);

  function press(what) {
    const w = document.querySelector('.nitro-wired');
    const b = w && (what === 'dicht' ? w.querySelector('.nitro-card-header-close') : Array.from(w.querySelectorAll('.btn,button,div')).filter(function(x) { return x.textContent.trim() === 'Klaar'; }).pop());
    if (b) b.click();
    return !!b;
  }
  async function keep(id) {
    if (box()) return; // you are busy in another wired: leave that window alone
    _caught = null;
    window.__ghk_wiredstil = now() + 2500; // ai-architect.js: this is not the player
    document.body.classList.add('ghk-wt');
    try {
      window.sendPacket('OUT', USE, '{i:' + id + '}{i:0}');
      if (!await until(function() { return box() === id; }, 1200)) return;
      await wait(80); // the window fills in
      _catch = id;
      if (press('klaar')) await until(function() { return _caught; }, 400);
      _catch = 0;
      if (_caught) _kept.set(id, { room: room(), raw: _caught });
      press('dicht');
      await until(function() { return !document.querySelector('.nitro-wired'); }, 400);
    } finally { _catch = 0; window.__ghk_wiredstil = now() + 300; document.body.classList.remove('ghk-wt'); }
  }
  async function work() {
    if (_busy) return;
    _busy = true;
    try {
      while (_queue.length) {
        const q = _queue[0];
        if (q.room === room()) {
          try { await keep(q.id); } catch (_) {}
          if (q.room === room()) { _own = true; try { window.sendPacket('OUT', PICK, '{i:2}{i:' + q.id + '}'); } finally { _own = false; } await wait(110); }
        }
        _queue.shift();
      }
    } finally { _busy = false; }
  }
  window._outgoingManipulators.push(function(raw, id) {
    if (raw.byteLength < 10) return;
    const v = new DataView(raw);
    if (_catch && id !== USE && id !== PICK && v.getInt32(6) === _catch) { _caught = raw.slice(0); return { block: true }; }
    if (id === HISTORY) {
      const t = now(), here = room();
      _undoUntil = t + 4000;
      if (_skips && /undo/.test(new TextDecoder().decode(raw))) setTimeout(function() {
        if (!_skips || _changeAt > t || room() !== here) return;
        _skips--; // that was the empty step: on to the real one
        window.sendPacket('OUT', HISTORY, '{s:"undo"}');
      }, 450);
      return;
    }
    if (id !== PICK || _own || raw.byteLength < 14 || v.getInt32(6) !== 2) return;
    const item = v.getInt32(10), f = window.Room && window.Room.floorItems && window.Room.floorItems[item];
    if (!f || !BOX.test(f.classname || '') || !on('wiredterug')) return;
    if (_queue.some(function(q) { return q.id === item; })) return { block: true };
    if (_queue.length >= MOST) return;
    _queue.push({ id: item, room: room() });
    setTimeout(work, 0);
    return { block: true };
  });

  let _in = 0;
  window._incomingManipulators.push(function(raw, id) {
    if (room() !== _in) { _in = room(); _skips = 0; }
    if (CHANGES.indexOf(id) !== -1) _changeAt = now();
  });
  window.onPacket('ObjectAdd', function(p) {
    const id = p.parsed && +p.parsed.id, k = _kept.get(id);
    if (!k || k.room !== room() || now() > _undoUntil && !(window.__ghk_build && window.__ghk_build.working && window.__ghk_build.working())) return;
    _back.add(id);
    clearTimeout(_timer);
    _timer = setTimeout(restore, 600); // the furni that it picked can come back after it
  });
  async function restore() {
    const list = Array.from(_back);
    _back.clear();
    for (const id of list) {
      const k = _kept.get(id);
      if (!k || k.room !== room() || !window.Room.floorItems[id]) continue;
      window.__ghk_wiredstil = now() + 1000;
      window._ws.send(k.raw.slice(0));
      _skips++;
      await wait(120);
    }
  }
})();

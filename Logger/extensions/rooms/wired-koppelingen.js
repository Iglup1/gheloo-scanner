// Wired: which stacks are tied to each other, for the notes panel (wired-notities.js).
//   signal          send_signal / neg_send_signal -> receive signal, by the antenna both have picked
//   start a stack   call_stacks / cond_stacks / neg_call_stacks -> the tile of the picked furni
//   timers          reset_timers -> the tile of the picked furni
//   variable        a box that writes a variable -> the trigger "variable changes" on that variable
//
// The client only knows what a box has picked once that box is opened. So while the panel is open the
// boxes of these kinds are asked one by one, and their windows are held back. Boxes you open yourself
// are read along, saved ones are asked again. Kept until you leave the room.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_koppel) return;

  const USE = 99;                                        // OUT UseFurniture
  const DIALOG = [383, 1434, 1108, 362, 356, 368];       // IN: the window of a wired box, per sort
  const NAMES = 369, NAMED = 370;                        // OUT ask, IN get: the variables of the room
  const GAP = 110, LATE = 1500;                          // ms between two questions; no answer after this
  const KINDS = [
    ['signaal', /^wf_act_send_signal/, 'Signaal'],
    ['signaal', /^wf_act_neg_send_signal/, 'Signaal als het niet klopt'],
    ['stapel', /^wf_act_call_stacks/, 'Activeert stapel'],
    ['stapel', /^wf_act_cond_stacks/, 'Activeert stapel met condities'],
    ['stapel', /^wf_act_neg_call_stacks/, 'Activeert stapel als het niet klopt'],
    ['stapel', /^wf_act_reset_timers/, 'Zet timers terug'],
    ['var', /^wf_act_(change_var_val|give_var|remove_var)/, 'Variabele verandert'],
    ['ontvangt', /^wf_trg_recv_signal/, ''],
    ['varstart', /^wf_trg_var_changed/, '']
  ];
  const now = function() { return performance.now(); };
  const wait = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  const items = function() { return window.Room && window.Room.floorItems || {}; };
  const kindOf = function(f) { const c = f && f.classname || ''; return c.indexOf('wf_') === 0 && KINDS.find(function(k) { return k[1].test(c); }) || null; };

  let _room = 0, _run = 0, _busy = false, _wanted = -1e9, _silent = 0;
  let _todo = 0;
  const _read = new Map();  // box id -> { ids: picked furni, vars }
  const _asked = new Map(); // box id -> when: its window is ours to hold back
  const _none = new Set();  // gave no answer
  const _names = new Map(); // variable -> name
  let _askNames = 0;        // the box we asked the names with

  function forget() { _run++; _read.clear(); _none.clear(); _names.clear(); _askNames = 0; _silent = 0; _todo = 0; }

  // bool, limit, [picked], sprite, id, text, [ints], [64-bit variables], …
  function parse(raw) {
    const v = new DataView(raw);
    let o = 7;
    const int = function() { o += 4; return v.getInt32(o - 4); };
    const list = function(one) { const n = int(), a = []; if (n < 0 || n > 1000) throw new RangeError('list'); for (let i = 0; i < n; i++) a.push(one()); return a; };
    int();
    const ids = list(int);
    int();
    const id = int();
    o += 2 + v.getUint16(o);
    list(int);
    return { id: id, ids: ids, vars: list(function() { o += 8; return String(v.getBigInt64(o - 8)); }) };
  }

  // box, mode, n x (64-bit variable, int, name, 3 flags)
  function readNames(raw) {
    const v = new DataView(raw), n = v.getInt32(14), text = new TextDecoder();
    let o = 18;
    for (let i = 0; i < n; i++) {
      const long = v.getUint16(o + 12);
      _names.set(String(v.getBigInt64(o)), text.decode(new Uint8Array(raw, o + 14, long)));
      o += 17 + long;
    }
  }

  window._incomingManipulators.push(function(raw, id) {
    if (id === NAMED) {
      try { readNames(raw); if (_askNames && new DataView(raw).getInt32(6) === _askNames) return { block: true }; } catch (_) {}
      return;
    }
    if (DIALOG.indexOf(id) === -1) return;
    let d;
    try { d = parse(raw); } catch (_) { return; }
    if (kindOf(items()[d.id])) { _read.set(d.id, d); _none.delete(d.id); }
    if (_asked.delete(d.id)) return { block: true };
  });
  let _own = false;
  window._outgoingManipulators.push(function(raw, id) {
    if (_own || raw.byteLength < 10) return;
    const box = new DataView(raw).getInt32(6);
    if (id === NAMES && box === _askNames) _askNames = -1; // the window itself asks
    if (id === USE) { _asked.delete(box); return; } // you open it yourself: let the window through
    // A longer packet that starts with a box we know: it was saved
    if (raw.byteLength > 26 && _read.has(box)) setTimeout(function() { _read.delete(box); }, 500);
  });
  window.onPacket('RoomReady', forget);

  // The own stack first, then signals and stacks, variables last and only when something starts on them
  function open(x, y) {
    const all = Object.values(items()).filter(kindOf);
    const starts = all.some(function(f) { return kindOf(f)[0] === 'varstart'; });
    const rank = function(f) { return (f.x === x && f.y === y ? 0 : 2) + (/^var/.test(kindOf(f)[0]) ? 1 : 0); };
    return all.filter(function(f) { return !_read.has(f.id) && !_none.has(f.id) && (starts || kindOf(f)[0] !== 'var'); })
      .sort(function(a, b) { return rank(a) - rank(b); });
  }
  const held = function() { // someone else is sending: a box being read by an undo, furni being placed
    return document.body.classList.contains('ghk-wt') || !!(window.__ghk_build && window.__ghk_build.working && window.__ghk_build.working());
  };
  async function work(x, y) {
    if (_busy) return;
    _busy = true;
    const run = _run;
    try {
      while (run === _run && now() - _wanted < 1500 && _silent < 3) {
        const left = open(x, y);
        _todo = left.length;
        if (!left.length) break;
        if (held()) { await wait(300); continue; }
        const id = left[0].id, t = now();
        _asked.set(id, t);
        window.__ghk_wiredstil = Math.max(window.__ghk_wiredstil || 0, t + 300); // ai-architect.js: this is not the player
        _own = true;
        try { window.sendPacket('OUT', USE, '{i:' + id + '}{i:0}'); } finally { _own = false; }
        while (run === _run && !_read.has(id) && now() - t < LATE) await wait(15);
        if (run !== _run) break;
        if (_read.has(id)) _silent = 0; else { _none.add(id); _silent++; } // three in a row: no rights here
        await wait(Math.max(0, GAP - (now() - t)));
      }
      // What the variables are called
      if (run === _run) _todo = open(x, y).length;
      const start = run === _run && !_todo && !_askNames && Object.values(items()).find(function(f) { const d = _read.get(f.id); return d && kindOf(f)[0] === 'varstart' && d.vars.some(function(a) { return !_names.has(a); }); });
      if (start) { // list 2 has them all
        _own = true; _askNames = start.id;
        try { window.sendPacket('OUT', NAMES, '{i:' + start.id + '}{i:2}'); } finally { _own = false; }
      }
    } finally { _busy = false; if (run === _run && _silent < 3) _todo = open(x, y).length; }
  }

  // Every tie of the room: { from: box id, to: box id, what }
  function ties() {
    const I = items(), out = [], ears = new Map(), starts = new Map(), tiles = new Map();
    const add = function(m, k, id) { if (m.has(k)) m.get(k).push(id); else m.set(k, [id]); };
    Object.values(I).forEach(function(f) { if (/^wf_(trg|act|cnd|slc|xtra)_/.test(f.classname || '')) add(tiles, f.x + ',' + f.y, f); });
    _read.forEach(function(d, id) {
      const k = kindOf(I[id]);
      if (!k) return;
      if (k[0] === 'ontvangt') d.ids.forEach(function(a) { add(ears, a, id); });
      if (k[0] === 'varstart') d.vars.forEach(function(a) { add(starts, a, id); });
    });
    _read.forEach(function(d, id) {
      const k = kindOf(I[id]);
      if (!k) return;
      const to = new Set();
      if (k[0] === 'signaal') d.ids.forEach(function(a) { (ears.get(a) || []).forEach(function(r) { to.add(r); }); });
      if (k[0] === 'var') (starts.get(d.vars[0]) || []).forEach(function(r) { to.add(r); });
      if (k[0] === 'stapel') d.ids.forEach(function(a) {
        const f = I[a], on = f && tiles.get(f.x + ',' + f.y);
        if (on) to.add((on.find(function(b) { return b.id === a; }) || on.slice().sort(function(p, q) { return q.z - p.z; })[0]).id);
      });
      const name = k[0] === 'var' && _names.get(d.vars[0]);
      to.forEach(function(t) { out.push({ from: id, to: t, what: name ? 'Variabele ' + name + ' verandert' : k[2] }); });
      if (k[0] === 'signaal' && !to.size) out.push({ from: id, to: 0, what: d.ids.length ? 'Signaal zonder ontvanger' : 'Signaal zonder antenne' });
    });
    return out;
  }

  window.__ghk_koppel = {
    // The ties of the stack on this tile, one row per other stack. Asks what is not known yet.
    of: function(x, y) {
      if (window.Room.id !== _room) { _room = window.Room.id; forget(); }
      _wanted = now();
      if (!_busy && _silent < 3) work(x, y);
      const I = items(), rows = new Map();
      const here = function(id) { const f = I[id]; return !!f && f.x === x && f.y === y; };
      ties().forEach(function(t) {
        [['naar', t.from, t.to], ['van', t.to, t.from]].forEach(function(s) {
          if (!here(s[1])) return;
          const f = I[s[2]];
          if (!f && _todo) return; // the receiver may still have to be read
          const key = s[0] + (f ? f.x + ',' + f.y : t.what), r = rows.get(key);
          if (!r) rows.set(key, { dir: s[0], id: f ? f.id : 0, by: t.from, x: f && f.x, y: f && f.y, what: [t.what] });
          else if (r.what.indexOf(t.what) === -1) r.what.push(t.what);
        });
      });
      return Array.from(rows.values());
    },
    todo: function() { return _todo; },
    denied: function() { return _silent >= 3; },
    again: forget
  };
})();

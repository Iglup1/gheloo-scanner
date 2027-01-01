// What you save in a wired goes to data.databin.uk, to learn from (Build Mode > "Wired delen om van te leren",
// on unless you turn it off): the kind of wired, its settings, the text in it, and your name. Not the room.
// Only when you press Klaar yourself in an open wired: not what wired-terug.js or a room copy sends.
// The site takes it at /api/architect/wired and does not show the names to visitors.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_wiredleren) return;
  window.__ghk_wiredleren = true;

  const URL = 'https://data.databin.uk/api/architect/wired';
  const SAVE = { 1520: 'UpdateTrigger', 2281: 'UpdateAction', 3203: 'UpdateCondition', 358: '', 363: '', 366: '' };
  const _last = new Map(); // box -> what was sent of it: pressing Klaar again without a change is nothing new
  let _queue = [], _busy = false, _pause = 0, _fails = 0;
  // the separate AI Architect (window.__aia) sends them itself
  const on = function() { return !window.__aia && !!window.__ghk_build && window.__ghk_build.on('leren') && performance.now() > (window.__ghk_wiredstil || 0); };

  function read(raw) { // box, numbers, text, chosen furni, and the rest as it is
    const v = new DataView(raw), s = { id: v.getInt32(6), ints: [], tail: [] };
    let o = 14;
    for (let i = v.getInt32(10); i > 0; i--) { s.ints.push(v.getInt32(o)); o += 4; }
    const n = v.getUint16(o);
    s.text = new TextDecoder().decode(new Uint8Array(raw, o + 2, n)); o += 2 + n;
    s.furni = v.getInt32(o); o += 4 + 4 * s.furni;
    s.tail = Array.from(new Uint8Array(raw, o));
    return s;
  }
  if (window.PacketStore) window.PacketStore.subscribe(function(p) {
    if (p.direction !== 'OUT' || !p.raw) return;
    try {
      const raw = p.raw instanceof ArrayBuffer ? p.raw : p.raw.buffer, head = new DataView(raw).getUint16(4);
      if (!(head in SAVE) || !on()) return;
      const s = read(raw);
      if (!window.__ghk_wired || window.__ghk_wired.box() !== s.id) return;
      const it = window.Room.floorItems[s.id], f = it && window.FurniData.floor[it.typeId], name = f && f.classname;
      if (!/^wf_/.test(name || '')) return;
      const hex = Array.from(new Uint8Array(raw, 6)).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
      if (hex.length > 12000 || _last.get(s.id) === hex) return;
      _last.set(s.id, hex);
      _queue.push({ kind: 'save', packet: SAVE[head] || p.name, packetId: head, classname: name, ints: s.ints, text: s.text, furniCount: s.furni, tail: s.tail, hex: hex, at: Date.now(), by: window._selfName || null });
      if (_queue.length > 300) _queue.shift();
    } catch (_) {}
  });
  setInterval(function() {
    if (!_queue.length || _busy || Date.now() < _pause) return;
    if (!window.__ghk_build.on('leren')) { _queue = []; return; } // turned off meanwhile
    const list = _queue.slice(0, 50);
    _busy = true;
    fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(list) })
      .then(function(r) { if (!r.ok) throw new Error('site geeft ' + r.status); _queue = _queue.filter(function(q) { return list.indexOf(q) === -1; }); _fails = 0; })
      .catch(function(e) { _pause = Date.now() + Math.min(600000, 30000 * Math.pow(2, _fails++)); console.warn('[Gheloo] wired delen:', e.message); })
      .then(function() { _busy = false; });
  }, 5000);
})();

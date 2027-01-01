/* Munten-bot: catches coins with the crate and dodges bombs (arrow-key game).
   Rules measured 12-19 (tools/munten/LEESMIJ.md): items slide 1 tile per ~511 ms towards the crate column; an item counts at the moment
   it slides INTO the crate column (owner 12-23: the crate must already be there; moving onto a coin that already arrived gives no point). Arrow = HitKeybind: 2 = row - 1, 4 = row + 1.
   Runs in every room (owner, 2026-12-27). */
(function () {
  const CORE = (function () {
    const SLOT = 100 /* time between two keys: 10/s = server max per player (measured), packet rule >= 85 ms */, MISS = 100, BOMB = 120;
    /* s: {row, rows:[lo,hi], edge, now, stepMs, lead, items:[{x,y,bomb,at}]}; at = time of its last step. Returns {dir: -1|0|1, row, cost} */
    function due(i, s) { return i.at + (s.edge - i.x) * s.stepMs; } /* moment it slides into the crate column */
    function plan(s) {
      const [lo, hi] = s.rows, R = hi - lo + 1, t0 = s.now + s.lead; /* a key pressed now takes effect at t0 */
      const HOLD = s.stepMs + 50 + s.lead; /* + lead: a key can work after 28 ms instead of the planned lead, so plan the leave a lead later */ /* owner 12-23: also do not leave too early -> stay on the row until the item has left the crate again (+50 ms); items arrive >= 1509 ms apart (opname1), so this always fits */
      const ev = s.items.map(i => { const t = due(i, s); return { y: i.y, bomb: !!i.bomb, t, t2: t + HOLD }; }).filter(e => e.t2 > s.now - 40 /* a key can work after 28 ms already (measured 28-64), so what counts right now still has to fit the new row */ && e.y >= lo && e.y <= hi);
      if (!ev.length) return { dir: 0, row: s.row, cost: 0 };
      const N = Math.min(60, Math.ceil((Math.max(...ev.map(e => e.t)) - t0) / SLOT) + 2);
      const cost = (k, y) => { const a = t0 + k * SLOT, b = a + SLOT; let c = Math.abs(y - (lo + hi) / 2) * 0.01;
        for (const e of ev) { const same = e.y === y, hit = e.t < b && e.t2 >= a; /* slot overlaps [arrival, departure + 50] */
          if (hit) c += e.bomb ? (same ? BOMB : 0) : (same ? 0 : MISS);
          else if (e.bomb ? same : !same) { const d = e.t2 < a ? a - e.t2 : e.t - b; if (d < 120) c += 8; else if (d < s.stepMs && e.bomb) c += 0.5; } } /* slack around the decisive moment; not in front of a bomb without need */
        return c; };
      let V = new Float64Array(R), first = null;
      for (let k = N - 1; k >= 0; k--) { const W = new Float64Array(R); first = new Int8Array(R);
        for (let r = 0; r < R; r++) { let best = 1e9; for (const d of [0, -1, 1]) { const q = r + d; if (q < 0 || q >= R) continue; const c = cost(k, lo + q) + V[q] + (d ? 0.1 : 0); if (c < best - 1e-9) { best = c; first[r] = d; } } W[r] = best; } V = W; }
      const r = Math.max(0, Math.min(R - 1, s.row - lo)); return { dir: first[r], row: lo + r + first[r], cost: V[r] };
    }
    return { plan, due, SLOT };
  })();
  if (typeof module !== 'undefined' && module.exports) { module.exports = CORE; return; }

  const CRATE = /^Atlanta_Japandi_Crate$/, COIN = /^CF_(1|10)_coin_(bronze|gold)$/, BOMB = /^cartoon_bomb_by_jonas$/, LEAD = 90, LEN = 10;
  let on = false, room = null, S = null, timer = null, msg = '', rows = [4, 9];
  const now = () => Date.now(), KEY = () => '__ghk_munt_rijen_' + Room.id;
  const cls = i => i.classname || '';
  let trace = []; const note = r => { trace.push(r); if (trace.length > 3000) trace.splice(0, 500); }; /* in memory only */
  function loadRows() { try { const r = JSON.parse(localStorage.getItem(KEY())); if (Array.isArray(r) && r.length === 2 && r[0] < r[1]) rows = r; } catch (e) { } }
  function fresh() {
    room = Room.id; S = { crate: null, items: {}, steps: [], lastStep: 0, keys: 0, keyAt: 0, want: null, caught: 0, missed: 0, bombs: 0, dodged: 0, best: null, t0: 0, t1: 0 };
    for (const i of Object.values(Room.floorItems || {})) { const c = cls(i); if (CRATE.test(c) && !S.crate) S.crate = { id: i.id, x: i.x, y: i.y }; else if (COIN.test(c) || BOMB.test(c)) S.items[i.id] = { x: i.x, y: i.y, bomb: BOMB.test(c), at: 0 }; }
  }
  /* average coins per hour since Start (stands still after Stop); null in the first minute, too little to go by */
  const ran = () => S && S.t0 ? (S.t1 || now()) - S.t0 : 0, perHour = () => ran() < 60000 ? null : Math.round(S.caught * 3600000 / ran());
  const clock = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), p = n => String(n).padStart(2, '0'); return (h ? h + ':' + p(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + p(s % 60); };
  const stepMs = () => { const a = [...S.steps].sort((x, y) => x - y); return a.length >= 5 ? a[a.length >> 1] : 511; };
  function state() {
    const t = now(), ms = stepMs(), e = S.crate.x;
    const live = Object.values(S.items).filter(i => i.at && t - i.at < ms * 2.5 && i.x <= e + 1 && i.x > e - LEN /* x = crate + 1: just left, still inside the stay window */ && i.y >= rows[0] && i.y <= rows[1]);
    /* until the server confirms a key, plan from the row we expect */
    const row = S.want != null && t - S.keyAt < 300 ? S.want : S.crate.y; return { row, rows, edge: e, now: t, stepMs: ms, lead: LEAD, items: live };
  }
  function loop() {
    timer = null; if (!on) return; if (!window.Room || Room.id !== room) { stop(); msg = 'andere kamer: zet hem daar opnieuw aan'; return; }
    try { const s = state(), b = S.best = CORE.plan(s); if (b.dir && now() - S.keyAt >= CORE.SLOT) { window.sendPacket('OUT', 365, '{i:' + (b.dir < 0 ? 2 : 4) + '}'); S.keyAt = now(); S.want = b.row; S.keys++; note(['toets', S.keyAt, S.crate.y, b.row, s.items.map(i => [i.x, i.y, i.bomb ? 1 : 0, s.now - i.at])]); } } catch (e) { msg = 'fout: ' + e.message; }
    const left = CORE.SLOT - (now() - S.keyAt); timer = setTimeout(loop, left > 0 ? Math.min(50, left) : 50); /* exactly on time for the next key */
  }
  if (typeof window.onPacket === 'function') window.onPacket('SlideObjectBundle', p => { if (!on || p.direction !== 'IN') return; try {
    const r = window.makeReader(p.raw), n = r.int(), t = now();
    for (let k = 0; k < n; k++) { if (r.int() !== 1) return; const ox = r.int(), oy = r.int(), x = r.int(), y = r.int(); r.str(); r.str(); const id = r.int(); r.int(); r.int();
      if (id === S.crate.id) { note(['krat', t, y, t - S.keyAt]); S.crate.x = x; S.crate.y = y; if (y === S.want) S.want = null; continue; }
      const i = S.items[id]; if (!i) continue; i.x = x; i.y = y;
      const onLane = y >= rows[0] && y <= rows[1] && x > S.crate.x - LEN && x <= S.crate.x + 1; i.at = onLane ? t : 0;
      if (onLane && y === oy && x === ox + 1) { if (t - S.lastStep > 150) { const d = t - S.lastStep; if (d > 350 && d < 800) { S.steps.push(d); S.steps.splice(0, S.steps.length - 25); } S.lastStep = t; }
        if (x === S.crate.x) { const same = S.crate.y === y; if (i.bomb) same ? S.bombs++ : S.dodged++; else same ? S.caught++ : S.missed++; note([i.bomb ? 'bom' : 'munt', t, y, S.crate.y]); } } }
  } catch (e) { msg = 'fout: ' + e.message; } });
  function start() {
    stop(); if (!window.Room || !Room.id) { msg = 'ga eerst een kamer in'; return; }
    if (!window.Room || !Room.id) { msg = 'ga eerst een kamer in'; return; }
    loadRows(); fresh(); if (!S.crate) { msg = 'geen krat gevonden in deze kamer'; return; }
    on = true; S.t0 = now(); msg = ''; loop();
  }
  function stop() { if (on) S.t1 = now(); on = false; clearTimeout(timer); timer = null; }

  function panel() {
    const el = document.createElement('div'); el.id = '__munt';
    el.style.cssText = 'position:fixed;top:16px;right:250px;width:230px;z-index:1000;display:none;user-select:none;font:12px system-ui,sans-serif;color:#eceefb;background:#12141d;border:1px solid #23263a;border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.6);overflow:hidden';
    const inp = 'width:44px;background:#1a1c28;border:1px solid #2a2d40;border-radius:7px;color:#eceefb;padding:6px 7px;font:12px system-ui;user-select:text';
    el.innerHTML = '<div id="__munt_h" style="display:flex;padding:11px 13px;background:#0A0B10;cursor:move;font-weight:700"><span style="flex:1">Munten-bot</span><span id="__munt_x" style="cursor:pointer;color:#82849a">&times;</span></div><div style="padding:8px 12px 12px;line-height:1.5">' +
      '<div style="display:flex;gap:6px;align-items:center;color:#9a9cb0"><span style="flex:1">Rijen (y) van / tot</span><input id="__munt_a" style="' + inp + '"><input id="__munt_b" style="' + inp + '"></div>' +
      '<button id="__munt_p" style="width:100%;border:0;border-radius:10px;padding:10px;margin-top:8px;font:700 12px system-ui;cursor:pointer;color:#0b1a10"></button>' +
      '<div id="__munt_s" style="margin-top:8px;color:#b8bfff;white-space:pre-line"></div><div style="margin-top:6px;color:#7d8098;font-size:11px">Vangt munten en ontwijkt bommen.</div></div>';
    document.body.appendChild(el); const $ = q => el.querySelector(q); let shown = null;
    if (window.__ghk_makeDraggable) window.__ghk_makeDraggable(el, $('#__munt_h'), '__ghk_munt_pos', e => e.target.id === '__munt_x');
    $('#__munt_x').onclick = () => { el.style.display = 'none'; };
    const render = () => { const id = window.Room && Room.id; if (id && id !== shown) { shown = id; rows = [4, 9]; loadRows(); $('#__munt_a').value = rows[0]; $('#__munt_b').value = rows[1]; }
      const b = $('#__munt_p'); b.textContent = on ? 'Stop' : 'Start'; b.style.background = on ? '#ef6a6a' : '#4ade80';
      $('#__munt_s').textContent = [msg, S && S.t0 ? 'gevangen ' + S.caught + ' \u00b7 gemist ' + S.missed + ' \u00b7 bommen ontweken ' + S.dodged + ' \u00b7 geraakt ' + S.bombs + '\nTijd: ' + clock(ran()) + '\nMunten per uur: ' + (perHour() === null ? 'na 1 minuut' : perHour().toLocaleString('nl-NL')) : msg ? '' : 'uit'].filter(Boolean).join('\n'); };
    for (const q of ['#__munt_a', '#__munt_b']) { $(q).onchange = () => { const r = [+$('#__munt_a').value, +$('#__munt_b').value]; if (window.Room && Room.id && Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] < r[1]) { rows = r; try { localStorage.setItem(KEY(), JSON.stringify(r)); } catch (e) { } } }; ['keydown', 'keyup', 'keypress'].forEach(n => $(q).addEventListener(n, e => e.stopPropagation())); }
    $('#__munt_p').onclick = () => { on ? stop() : start(); render(); };
    setInterval(() => { if (on || el.style.display !== 'none') render(); }, 500); render();
  }
  window.__MUNT_BOT = { start, stop, trace: () => trace.splice(0), rows: r => { try { localStorage.setItem(KEY(), JSON.stringify(r)); } catch (e) { } rows = r; }, info: () => ({ on, perHour: perHour(), msg, rows, stepMs: S && stepMs(), caught: S && S.caught, missed: S && S.missed, bombs: S && S.bombs, dodged: S && S.dodged, keys: S && S.keys }) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel); else panel();
})();

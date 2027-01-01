(function() {
  if (document.getElementById('__du')) return;

  // Dobbel Undo — every dice YOU throw sends one construction-tool undo (OUT 399 {s:"undo"}),
  // timed so it reaches the server together with the dice result. Typical setup: place your
  // furni, pick them up one by one; each undo then puts the last picked-up furni back, so every
  // dice result "reveals" the next furni.
  //
  // Timing model (measured 2026-11-16 at ~83 ms ping and again 2026-11-17 at ~20 ms):
  //   - ThrowDice (OUT) -> server echoes ObjectDataUpdate state "-1" after 1 RTT.
  //   - The result (1..6) is broadcast on a fixed 500 ms server tick (same arrival phase
  //     mod 500, drifting ~1 ms per few seconds).
  //   - It lands on the FIRST tick >= (local arrival of the "-1") + 2000 ms; grey zone ~+-10 ms.
  // So ~2 s ahead we know when the result shows. The undo is sent at tick - RTT + offset.
  // RTT is measured live from our own ThrowDice -> "-1".

  const KEY_CFG = '__ghk_du_cfg';
  const TICK = 500;
  const ROLL_MS = 2000;
  const GREY_MS = 12;

  let cfg = { on: false, offset: 0, gap: 100 };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY_CFG) || '{}')); } catch (_) {}
  function saveCfg() { try { localStorage.setItem(KEY_CFG, JSON.stringify(cfg)); } catch (_) {} }

  const now = () => performance.timeOrigin + performance.now();
  let phase = null;        // result tick phase (arrival ms mod 500)
  let thrown = {};         // dice id -> local send time of our ThrowDice
  let rolling = {};        // dice id -> { m1, tick, undoAt }
  let rtts = [];           // last measured ThrowDice -> "-1" times
  let lastSendAt = 0;
  let sent = 0;
  let waitEcho = null;     // { at, resultT } -> first furni change after our undo
  let _log = [];

  function rtt() {
    if (rtts.length) { const s = rtts.slice().sort((a, b) => a - b); return s[s.length >> 1]; }
    const v = window.__ghk_rtt; return typeof v === 'number' && v > 0 ? v : 80;
  }

  function log(s) {
    const d = new Date();
    _log.push(d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0') + ' ' + s);
    if (_log.length > 200) _log.shift();
    const el = document.getElementById('__du_log');
    if (el) { el.textContent = _log.slice(-60).join('\n'); el.parentNode.scrollTop = 1e9; }
  }

  // ── precise send: build the buffer ahead, sleep until ~4 ms before, spin to the exact ms ──
  function rawOut(id, expr) { return window.__ghk_buildRawPacket ? window.__ghk_buildRawPacket('OUT', id, expr) : null; }
  let _ourSend = 0;
  function fireRaw(raw, id, expr) {
    _ourSend = now();
    if (raw && window._ws && window._ws.readyState === 1) { window._ws.send(raw); return; }
    window.sendPacket('OUT', id, expr);
  }
  function sendAt(at, label, onSent) {
    const id = 399, expr = '{s:"undo"}';
    const raw = rawOut(id, expr);
    const go = function() {
      if (!cfg.on) { log(label + ' geannuleerd (uit)'); return; }
      while (now() < at) {}
      const late = now() - at;
      fireRaw(raw, id, expr);
      sent++;
      log(label + ' verstuurd' + (late > 2 ? ' (+' + late.toFixed(0) + ' ms te laat)' : ''));
      if (onSent) onSent();
      render();
    };
    const wait = at - now();
    if (wait > 6) setTimeout(go, wait - 4); else go();
  }
  function reserve(at) {
    const t = Math.max(at, lastSendAt + (cfg.gap | 0));
    lastSendAt = t;
    return t;
  }

  function nextTickAtOrAfter(t) {
    let tick = Math.floor(t / TICK) * TICK + phase;
    while (tick < t) tick += TICK;
    while (tick - TICK >= t) tick -= TICK;
    return tick;
  }

  // ── packets ────────────────────────────────────────────────────────────────
  window.onPacket('ThrowDice', function(p) {
    try { thrown[window.makeReader(p.raw).int()] = p.t || now(); } catch (_) {}
  });

  function onRollStart(id, m1) {
    const t0 = thrown[id];
    delete thrown[id];
    if (t0 == null || m1 - t0 > 1500) return; // not our throw
    const r = m1 - t0;
    if (r > 0) { rtts.push(r); if (rtts.length > 7) rtts.shift(); }
    if (!cfg.on) return;
    if (phase === null) {
      rolling[id] = { m1, tick: null };
      log('dobbel ' + id + ' rolt, tik-fase onbekend: undo bij uitslag');
      return;
    }
    const tick = nextTickAtOrAfter(m1 + ROLL_MS);
    const margin = tick - (m1 + ROLL_MS);
    const target = tick - rtt() + cfg.offset;
    const at = reserve(target);
    rolling[id] = { m1, tick, at };
    log('dobbel ' + id + ' rolt: uitslag over ' + Math.round(tick - now()) + ' ms' +
      (margin < GREY_MS ? ' (ONZEKER, ' + margin.toFixed(0) + ' ms van grens)' : '') +
      (at - target > 1 ? ', +' + Math.round(at - target) + ' ms door gap' : ''));
    sendAt(at, 'undo (' + id + ')', function() { waitEcho = { at: now(), tick }; });
  }

  window.onPacket('ObjectDataUpdate', function(p) {
    if (!p.parsed) return;
    const id = p.parsed.id, st = p.parsed.state, n = parseInt(st, 10);
    if (n >= 1 && n <= 6) phase = p.t % TICK; // every result re-learns the phase (drift)
    if (st === '-1') { onRollStart(id, p.t); return; }
    if (!(n >= 1 && n <= 6)) return;
    const r = rolling[id];
    if (!r) return;
    delete rolling[id];
    if (r.tick != null) {
      const d = p.t - r.tick;
      log('dobbel ' + id + ' = ' + st + ', ' + (d >= 0 ? '+' : '') + Math.round(d) + ' ms t.o.v. voorspelling');
      if (waitEcho && waitEcho.tick === r.tick) waitEcho.resultT = p.t;
    } else if (cfg.on) {
      sendAt(reserve(now()), 'undo (' + id + ', laat)', function() { waitEcho = { at: now(), resultT: p.t }; });
    }
  });

  // What the undo did and when it came back, relative to the result arrival.
  function echo(what) {
    return function(p) {
      if (!waitEcho || now() - waitEcho.at > 1000) return;
      const id = p.parsed && (p.parsed.id || p.parsed.itemId);
      const base = waitEcho.resultT || waitEcho.tick;
      const d = base != null ? p.t - base : null;
      log('  → ' + what + ' ' + (id || '') + (d != null ? ', ' + (d >= 0 ? '+' : '') + Math.round(d) + ' ms na uitslag' : ''));
      waitEcho = null;
    };
  }
  window.onPacket('ObjectAdd', echo('furni terug'));
  window.onPacket('ObjectRemove', echo('furni weg'));
  window.onPacket('ObjectUpdate', echo('furni verplaatst'));

  // ── panel ──────────────────────────────────────────────────────────────────
  let render = function() {};

  function init() {
    const style = document.createElement('style');
    style.textContent = [
      '#__du{position:fixed;top:16px;right:16px;width:290px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__du *{box-sizing:border-box}',
      '.__du_outer{background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb;display:flex;flex-direction:column}',
      '.__du_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__du_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__du_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__du_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__du_close:hover{color:#eceefb}',
      '.__du_body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:8px}',
      '.__du_card{background:#1c1e2a;border-radius:8px;padding:8px 12px;border:1px solid #23252f;display:flex;flex-direction:column;gap:5px}',
      '.__du_row{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.__du_label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#5c5e6b}',
      '.__du_val{font:600 11px monospace;color:#eceefb}',
      '.__du_btn{border:none;border-radius:8px;font-size:12px;font-weight:800;padding:9px;cursor:pointer;width:100%}',
      '.__du_on{background:rgba(231,76,60,0.15);color:#e74c3c}',
      '.__du_off{background:#A6B0FF;color:#0A0B10}',
      '.__du_mini{border:none;border-radius:6px;font-size:10px;font-weight:600;padding:4px 8px;cursor:pointer;background:#23252f;color:#eceefb}',
      '.__du_in{font-size:10px;font-family:monospace;padding:4px 6px;border:1px solid #23252f;border-radius:6px;background:#0A0B10;color:#eceefb;outline:none;width:70px;text-align:right}',
      '.__du_in:focus{border-color:#6C7CFF}',
      '.__du_hint{font-size:10px;color:#82849a;line-height:1.4}',
      '.__du_logbox{height:150px;overflow:auto;background:#0A0B10;border-radius:8px;border:1px solid #23252f;padding:6px 8px}',
      '#__du_log{margin:0;font:400 9.5px/1.45 monospace;color:#82849a;white-space:pre;user-select:text}',
    ].join('');
    document.head.appendChild(style);

    const el = document.createElement('div');
    el.id = '__du';
    el.style.display = 'none';
    el.innerHTML =
      '<div class="__du_outer">' +
        '<div class="__du_hdr" id="__du_hdr"><span class="__du_eyebrow">Gheloo</span><span class="__du_title">Dobbel Undo</span><span class="__du_close" id="__du_close">&times;</span></div>' +
        '<div class="__du_body">' +
          '<button id="__du_toggle" class="__du_btn"></button>' +
          '<div class="__du_hint">Elke dobbel die jij gooit = 1 undo, precies op de uitslag. Leg furni neer en pak ze op: elke undo zet de laatst opgepakte terug.</div>' +
          '<div class="__du_card">' +
            '<div class="__du_row"><span class="__du_label">Ping / tik-fase</span><span class="__du_val" id="__du_rtt">—</span></div>' +
            '<div class="__du_row"><span class="__du_label">Undo\'s verstuurd</span><span style="display:flex;gap:6px;align-items:center"><span class="__du_val" id="__du_cnt">0</span><button class="__du_mini" id="__du_reset">0</button></span></div>' +
            '<div class="__du_row"><span class="__du_label" title="+ = na de uitslag op de server, - = ervoor">Offset ms</span><input id="__du_off" class="__du_in"></div>' +
            '<div class="__du_row"><span class="__du_label" title="minimale tijd tussen twee undo\'s (2 dobbels op dezelfde tik)">Gap ms</span><input id="__du_gap" class="__du_in"></div>' +
          '</div>' +
          '<div class="__du_logbox"><pre id="__du_log"></pre></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(el);
    window.__ghk_makeDraggable(el, el.querySelector('#__du_hdr'), '__ghk_du_pos', function(e) { return e.target.id === '__du_close'; });
    el.querySelector('#__du_close').addEventListener('click', function() { el.style.display = 'none'; });

    const $ = (s) => el.querySelector(s);
    const toggle = $('#__du_toggle');
    toggle.addEventListener('click', function() { cfg.on = !cfg.on; saveCfg(); rolling = {}; log(cfg.on ? 'AAN' : 'UIT'); render(); });
    $('#__du_reset').addEventListener('click', function() { sent = 0; render(); });
    $('#__du_off').addEventListener('change', function() { cfg.offset = parseInt(this.value, 10) || 0; this.value = cfg.offset; saveCfg(); });
    $('#__du_gap').addEventListener('change', function() { cfg.gap = Math.max(0, parseInt(this.value, 10) || 0); this.value = cfg.gap; saveCfg(); });

    render = function() {
      toggle.textContent = cfg.on ? 'Stop' : 'Start';
      toggle.className = '__du_btn ' + (cfg.on ? '__du_on' : '__du_off');
      $('#__du_cnt').textContent = sent;
      $('#__du_off').value = cfg.offset;
      $('#__du_gap').value = cfg.gap;
    };
    render();

    setInterval(function() {
      if (el.style.display === 'none') return;
      $('#__du_rtt').textContent = Math.round(rtt()) + ' ms' + (rtts.length ? '' : ' (gok)') + ' / ' + (phase === null ? '?' : Math.round(phase));
    }, 500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

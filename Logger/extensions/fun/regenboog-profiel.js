// Regenboog profiel: laat de achtergrondkleur van je profielkaart (infostand) rond het
// kleurenwiel lopen met OUT 445 {s:"#rrggbb"} — hetzelfde pakket als de kleurkiezer bij
// het potloodje. De server stuurt elke kleur door naar de kamer, dus iedereen ziet het.
// Elke wissel kost de server ~6 antwoordpakketten. Regenboog: minimaal 100 ms per stap
// (gemeten 2026-12-22: 15/15 beantwoord op 150 en 100 ms). Ondergrens 70 ms op wens van de eigenaar. Stoppen zet je eigen kleur terug.
// Geen eigen venster: de bediening staat in Leets eigen kleurkiezer (potloodje op je profielkaart).
(function () {
  if (window.__ghk_uit && window.__ghk_uit('reeksen', 'auraeffecten')) return; // hidden in the menu = off
  'use strict';
  if (window.__ghk_regenboog) return;
  const OUT_COLOR = 445, IN_USERCHANGE = 3920;
  const KEY = '__ghk_regenboog';
  const st = { ms: 400, stap: 12, stijl: 'fel', eigen: null, banner: 1, lijst: [] };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ms: st.ms, stap: st.stap, stijl: st.stijl, eigen: st.eigen, banner: st.banner, lijst: st.lijst })); } catch (e) {} };
  const STANDAARD = '#3d3d3d';   // de server negeert een lege kleur (gemeten 2026-12-24), dus reset = dit grijs
  let timer = null, hue = 0, pos = 0, sending = false, lastColor = null;
  // banner-tijdlijn: gemiddelde kleur per gif-frame + duur; afgespeeld vanaf bannerT0
  let bannerTL = null, bannerId = null, bannerTotal = 0, bannerT0 = 0, bannerLoading = false;
  async function loadBanner(id) {
    if (bannerId === id && bannerTL) return bannerTL;
    if (typeof ImageDecoder === 'undefined') return null;
    bannerLoading = true; render();
    try {
      const buf = await (await fetch('https://images.leet.city/c_images//customize/banners/' + id + '.gif', { cache: 'force-cache' })).arrayBuffer();
      const dec = new ImageDecoder({ data: buf, type: 'image/gif' });
      await dec.tracks.ready; const n = dec.tracks.selectedTrack.frameCount;
      const c = document.createElement('canvas'); c.width = 1; c.height = 1; const x = c.getContext('2d', { willReadFrequently: true });
      const tl = []; let tot = 0;
      for (let i = 0; i < n; i++) {
        const r = await dec.decode({ frameIndex: i }); x.drawImage(r.image, 0, 0, 1, 1);
        const d = x.getImageData(0, 0, 1, 1).data;
        const ms = Math.round((r.image.duration || 100000) / 1000) || 100;
        tl.push({ c: '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join(''), ms }); tot += ms; r.image.close();
      }
      bannerTL = tl; bannerId = id; bannerTotal = tot || 1; bannerT0 = Date.now();
      return tl;
    } catch (e) { bannerTL = null; return null; } finally { bannerLoading = false; render(); }
  }
  function bannerColorNow() {
    if (!bannerTL) return null;
    let t = (Date.now() - bannerT0) % bannerTotal;
    for (const f of bannerTL) { if (t < f.ms) return f.c; t -= f.ms; }
    return bannerTL[bannerTL.length - 1].c;
  }

  // HSL -> #rrggbb
  function hex(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
  }
  const STIJL = { fel: [1, 0.5], pastel: [0.7, 0.78], donker: [0.8, 0.3] };
  // Disco: willekeurige kleur, steeds ver van de vorige. Max ~3 wissels/s, geen
  // verzadigd rood (hue 345-15) en geen zwart/wit: harde, snelle flitsen kunnen bij
  // fotogevoelige epilepsie een aanval geven, en andere spelers zien dit ook.
  const MIN_MS = 70;
  function discoHue() { let h; do { h = Math.random() * 360; } while ((h > 345 || h < 15) || Math.abs(((h - hue + 540) % 360) - 180) < 90); return h; }

  // eigen kleur onthouden: laatste string van onze eigen UserChange (index -1) is "#rrggbb"
  function onIn(p) {
    if (sending || p.direction !== 'IN' || p.header !== IN_USERCHANGE || !p.raw) return;
    try {
      const dv = new DataView(p.raw), u = new Uint8Array(p.raw);
      if (dv.getInt32(6) !== -1) return;
      for (let o = u.length - 9; o > 10; o--) {
        if (dv.getUint16(o) === 7 && u[o + 2] === 35) {
          const c = new TextDecoder().decode(u.subarray(o + 2, o + 9));
          if (/^#[0-9a-f]{6}$/i.test(c)) { st.eigen = c.toLowerCase(); save(); render(); }
          return;
        }
      }
    } catch (e) {}
  }
  // ---------- Leets kleurkiezer ----------
  let kiezer = null;
  // onChange van de kiezer zelf: kaart en kiezer kleuren live mee zolang hij open staat
  function kiezerProp(test) {   // zoekt omhoog vanaf de kiezer naar het React-onderdeel met deze props
    if (!kiezer || !kiezer.isConnected) return null;
    const k = Object.keys(kiezer).find(x => x.indexOf('__reactFiber') === 0);
    for (let f = k && kiezer[k], i = 0; f && i < 20; i++, f = f.return) if (f.memoizedProps && test(f.memoizedProps)) return f.memoizedProps;
    return null;
  }
  function toon(c) {
    const p = kiezerProp(p => typeof p.onSave === 'function' && typeof p.onChange === 'function');
    if (p) try { p.onChange(c.toUpperCase()); } catch (e) {}
  }
  function inKiezer() {
    const k = document.querySelector('.infostand-color-picker');
    if (!k) { kiezer = null; return; }
    if (k !== kiezer) {
      kiezer = k;
      k.addEventListener('mousedown', e => {
        if (panel.contains(e.target)) return;
        const knop = e.target.closest('button,.btn');
        if (!knop) { if (timer) stop(true); }                                              // zelf een kleur kiezen = regenboog uit
        else if (knop.title || !knop.textContent.trim()) { st.eigen = STANDAARD; save(); if (timer) stop(true); render(); setTimeout(() => { if (!timer) send(STANDAARD); }, 300); }   // reset-knop; Opslaan laat hem lopen
      }, true);
    }
    if (panel.parentElement !== k) { k.appendChild(panel); render(); }
    // kiezer is nu hoger: omhoog schuiven zodat hij boven de werkbalk blijft
    k.style.marginTop = '0px';
    const over = k.getBoundingClientRect().bottom - (window.innerHeight - 60);
    if (over > 0) k.style.marginTop = -Math.ceil(over) + 'px';
  }

  function send(c) { toon(c); const f = () => window.sendPacket('OUT', OUT_COLOR, '{s:"' + c + '"}'); try { window.__ghk_rem ? window.__ghk_rem('kleur', f) : f(); } catch (e) {} }

  function tick() {
    if (st.stijl === 'volg') {
      if (!bannerTL) { if (!bannerLoading) loadBanner(st.banner); timer = setTimeout(tick, 400); return; }
      const c = bannerColorNow(); if (c && c !== lastColor) { lastColor = c; send(c); }
      timer = setTimeout(tick, 120); return;
    }
    if (st.stijl === 'lijst') {   // eigen kleuren: stap 60 = springen, kleiner = vloeiend overlopen
      const l = st.lijst; if (!l.length) return stop();
      pos = (pos + Math.min(1, st.stap / 60)) % l.length;
      const a = l[Math.floor(pos)], b = l[(Math.floor(pos) + 1) % l.length], f = pos % 1;
      const c = '#' + [1, 3, 5].map(i => Math.round(parseInt(a.substr(i, 2), 16) * (1 - f) + parseInt(b.substr(i, 2), 16) * f).toString(16).padStart(2, '0')).join('');
      if (c !== lastColor) { lastColor = c; send(c); }
      timer = setTimeout(tick, Math.max(MIN_MS, st.ms)); return;
    }
    const disco = st.stijl === 'disco';
    const [s, l] = disco ? [1, 0.55] : (STIJL[st.stijl] || STIJL.fel);
    hue = disco ? discoHue() : (hue + st.stap) % 360;
    send(hex(hue, s, l));
    timer = setTimeout(tick, Math.max(MIN_MS, st.ms));
  }
  function start() {
    if (timer || (st.stijl === 'lijst' && !st.lijst.length)) return;
    pos = Math.max(0, (st.lijst.length || 1) - Math.min(1, st.stap / 60));
    if (st.eigen === null) {   // eigen kleur nog niet gezien: van de kaart lezen (geen = standaard)
      const p = kiezerProp(p => p.avatarInfo);
      if (p) { const c = p.avatarInfo.customizeColor || ''; st.eigen = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : STANDAARD; save(); }
    }
    sending = true; tick(); render(); }
  function stop(zelf) {   // zelf: de speler kiest al een andere kleur, dan niets terugzetten
    if (timer) { clearTimeout(timer); timer = null; }
    lastColor = null;
    if (sending && st.eigen && !zelf) setTimeout(() => { if (!timer) send(st.eigen); }, 300);
    setTimeout(() => { sending = false; }, 1500);
    render();
  }

  // ---------- paneel ----------
  let panel;
  function build() {
    const css = document.createElement('style');
    css.textContent = [
      '#__rbp{width:225px;margin-top:4px;padding:0 0 8px;font:12px system-ui,sans-serif;color:#eceefb;background:#12131A;border-radius:4px;overflow:hidden;display:flex;flex-direction:column;gap:7px}',
      '#__rbp *{box-sizing:border-box}#__rbp>:not(.__rbp_bar){margin-left:8px;margin-right:8px}',
      '.__rbp_bar{height:5px;background:linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)}',
      '.__rbp_row{display:flex;align-items:center;gap:6px}.__rbp_row label{width:46px;color:#a2a4b8;font-size:11px}',
      '.__rbp_row input[type=range]{flex:1;min-width:0}.__rbp_row i{width:52px;text-align:right;font:11px monospace;color:#c4c6d6;font-style:normal}',
      '.__rbp_seg{display:flex;flex-wrap:wrap;gap:4px;flex:1}',
      '.__rbp_seg span,.__rbp_btn{flex:1;text-align:center;background:#1c1e2a;color:#b4b6c8;border:1px solid #2b2e3b;border-radius:8px;padding:6px 4px;cursor:pointer;user-select:none;font-size:11px}',
      '.__rbp_seg span.on{background:rgba(166,176,255,.16);color:#c9cfff;border-color:#A6B0FF}',
      '.__rbp_btn.go{background:#2f7d32;color:#fff;border-color:#3c9a40;font-weight:600}.__rbp_btn.stop{background:#a3262e;border-color:#c4343d;color:#fff;font-weight:600}',
      '.__rbp_note{color:#82849a;font-size:10px;line-height:1.4}',
      '.__rbp_sw{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;border:1px solid #444}',
      '.__rbp_prev{width:22px;height:42px;border-radius:4px;border:1px solid #444;background-size:cover;background-position:50% 0}'
    ].join('');
    document.head.appendChild(css);
    panel = document.createElement('div');
    panel.id = '__rbp'; panel.className = '__rbp_body';
    panel.innerHTML = '<div class="__rbp_bar"></div>' +
      '<div class="__rbp_row"><label>Snelheid</label><input type="range" id="__rbp_ms" min="70" max="2000" step="1"><input type="number" id="__rbp_msv" min="70" max="10000" step="1" title="Delay in ms" style="width:52px;font-size:11px;padding:2px 3px;color:#111;background:#fff;border:1px solid #888;border-radius:4px"></div>' +
      '<div class="__rbp_row"><label>Stap</label><input type="range" id="__rbp_stap" min="2" max="60" step="1"><i id="__rbp_stapv"></i></div>' +
      '<div class="__rbp_row"><label>Kleuren</label><div class="__rbp_seg"><span data-s="fel">Fel</span><span data-s="pastel">Pastel</span><span data-s="donker">Donker</span><span data-s="disco">Disco</span><span data-s="volg">Volg banner</span><span data-s="lijst" style="border-color:#7c4dff;color:#c9b6ff">Eigen kleuren</span></div></div>' +
      '<div id="__rbp_lijstrow"><div class="__rbp_btn" data-a="plus" style="border-color:#7c4dff;color:#c9b6ff">+ kleur uit de kiezer hierboven</div><div id="__rbp_lijst" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px"></div></div>' +
      '<div class="__rbp_row" id="__rbp_volgrow"><label>Banner #</label><input id="__rbp_banner" type="number" min="1" max="500" style="flex:1;background:#0A0B10;border:1px solid #2b2e3b;border-radius:8px;color:#eceefb;padding:5px 8px;font:11px monospace;outline:none"><div class="__rbp_prev" id="__rbp_prev"></div></div>' +
      '<div class="__rbp_row" id="__rbp_shiftrow"><label>Gelijk-tik</label><div class="__rbp_seg" style="flex:1">' +
        '<span class="__rbp_btn" data-a="shift" data-d="-500">&#9664;&#9664;</span><span class="__rbp_btn" data-a="shift" data-d="-75">&#9664;</span>' +
        '<span class="__rbp_btn" data-a="shift" data-d="75">&#9654;</span><span class="__rbp_btn" data-a="shift" data-d="500">&#9654;&#9654;</span></div></div>' +
      '<div class="__rbp_btn" id="__rbp_go" data-a="go"></div>' +
      '<div class="__rbp_note" id="__rbp_note"></div>';
    const ms = panel.querySelector('#__rbp_ms'), stap = panel.querySelector('#__rbp_stap');
    ms.value = st.ms; stap.value = st.stap;
    const mv = panel.querySelector('#__rbp_msv');
    mv.onchange = () => { st.ms = Math.min(10000, Math.max(MIN_MS, Math.round(+mv.value) || 400)); ms.value = st.ms; save(); mv.blur(); render(); };
    mv.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') mv.blur(); });
    ms.oninput = () => { st.ms = +ms.value; save(); render(); };
    stap.oninput = () => { st.stap = +stap.value; save(); render(); };
    const bn = panel.querySelector('#__rbp_banner'); bn.value = st.banner;
    bn.oninput = () => { const v = Math.max(1, +bn.value || 1); st.banner = v; bannerTL = null; save(); if (st.stijl === 'volg' && timer) loadBanner(v); render(); };
    bn.addEventListener('keydown', e => e.stopPropagation());
    panel.addEventListener('click', e => {
      const s = e.target.closest('[data-s]'), a = e.target.closest('[data-a]');
      if (s) { st.stijl = s.dataset.s; save(); render(); return; }
      if (!a) return;
      if (a.dataset.a === 'plus') {
        const p = kiezerProp(p => typeof p.onSave === 'function' && typeof p.onChange === 'function');
        if (p && /^#[0-9a-f]{6}$/i.test(p.color) && st.lijst.length < 30) { st.lijst.push(p.color.toLowerCase()); save(); render(); }
        return;
      }
      if (a.dataset.a === 'min') { st.lijst.splice(+a.dataset.n, 1); pos = 0; save(); render(); return; }
      if (a.dataset.a === 'go') timer ? stop() : start();
      // gelijk-tikken: schuif de banner-fase; grote tik (±500) = ongeveer 1 kleur, kleine (±75) = fijn
      if (a.dataset.a === 'shift' && bannerTL) { bannerT0 -= (+a.dataset.d || 0); lastColor = null; }
    });
    render();
  }
  function render() {
    if (!panel) return;
    const mv = panel.querySelector('#__rbp_msv'); if (document.activeElement !== mv) mv.value = st.ms;
    panel.querySelector('#__rbp_stapv').textContent = st.stap + '\u00b0';
    panel.querySelectorAll('[data-s]').forEach(x => x.classList.toggle('on', x.dataset.s === st.stijl));
    const vg = panel.querySelector('#__rbp_volgrow'); if (vg) vg.style.display = st.stijl === 'volg' ? '' : 'none';
    const sr = panel.querySelector('#__rbp_shiftrow'); if (sr) sr.style.display = st.stijl === 'volg' && timer ? '' : 'none';
    const pv = panel.querySelector('#__rbp_prev'); if (pv) pv.style.backgroundImage = 'url("https://images.leet.city/c_images//customize/banners/' + st.banner + '.gif")';
    panel.querySelector('#__rbp_lijstrow').style.display = st.stijl === 'lijst' ? '' : 'none';
    panel.querySelector('#__rbp_lijst').innerHTML = st.lijst.map((c, i) => '<span data-a="min" data-n="' + i + '" title="' + c + ' (klik = weghalen)" style="cursor:pointer;width:20px;height:20px;border-radius:4px;border:1px solid #666;background:' + c + '"></span>').join('');
    const go = panel.querySelector('#__rbp_go');
    go.textContent = timer ? 'Stop' : 'Start regenboog'; go.className = '__rbp_btn ' + (timer ? 'stop' : 'go');
    const rond = Math.round(360 / st.stap * Math.max(MIN_MS, st.ms) / 1000);
    const uitleg = st.stijl === 'volg' ? (bannerLoading ? 'Banner ' + st.banner + ' laden...' : bannerTL ? 'Volgt banner ' + st.banner + ' (' + bannerTL.length + ' kleuren, ' + Math.round(bannerTotal / 100) / 10 + ' s). Zet hetzelfde bannernummer dat je draagt.' : 'Zet je bannernummer en klik Start.') : st.stijl === 'lijst' ? (st.lijst.length ? 'Stap 60 = springen, lager = vloeiend overlopen.' : 'Kies boven een kleur en klik op +. Herhaal voor meer kleuren.') : st.stijl === 'disco' ? 'Disco: willekeurige kleuren.' : 'Eén rondje duurt ' + rond + ' s.';
    panel.querySelector('#__rbp_note').innerHTML = uitleg + ' Iedereen ziet de kleur wisselen.<br>Eigen kleur: ' +
      (st.eigen ? '<span class="__rbp_sw" style="background:' + st.eigen + '"></span> ' + st.eigen + ' (komt terug bij Stop)' : 'nog niet bekend, kies hem 1x zelf');
  }

  // Geen setInterval: timers die tijdens het laden van het hotel gezet zijn, kunnen verdwijnen (gemeten 2026-12-24).
  function elke(ms, f) {
    let l = 0;
    const g = t => { requestAnimationFrame(g); if (t - l < ms) return; l = t; try { f(); } catch (e) { console.warn('[Gheloo]', e); } };
    requestAnimationFrame(g);
  }
  function hook() {
    if (!window.PacketStore || !window.PacketStore.subscribe || !document.body) return setTimeout(hook, 500);
    window.PacketStore.subscribe(onIn);
    build();
    elke(250, inKiezer);
  }
  window.__ghk_regenboog = { st, start, stop, get aan() { return !!timer; } };
  hook();
})();

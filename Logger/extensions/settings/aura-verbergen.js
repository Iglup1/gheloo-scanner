// Aura verbergen (Settings > Vensters en kamer): hides frames, banners, trails and auras of other
// players, or of everybody including yourself. Only in this client; nothing is sent.
//  - frames and banners are parts of windows and name tags: CSS. The window of the player himself is
//    marked with data-ghk-ik (by the name in it), and the customize window is always left alone.
//  - auras and trails are drawn in the room from the avatar model keys "figure_aura" and
//    "figure_trail": those are kept at 0. The real value is remembered, so it can come back.
//  - the same four are tick boxes in the corner of the hotel's customize window (from silho's Hide Cosmetics).
(function () {
  if (window.__ghk_uit && window.__ghk_uit('trails')) return; // hidden in the menu = off
  if (window.__ghk_verberg) return;
  const KEY = '__ghk_aura_verbergen';
  const KINDS = [['frames', 'Frames', 'Randen om profielen en naambordjes'], ['banners', 'Banners', 'Achtergrond en kleur van profielen'],
    ['trails', 'Trails', 'Sporen achter lopende poppetjes'], ['auras', "Aura's", 'Gloed om poppetjes']];
  // Nothing is hidden when the hotel starts (owner, 2026-12-28); only "bij wie" is kept.
  const cfg = { frames: false, banners: false, trails: false, auras: false, wie: 'iedereen' };
  function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } }
  const saved = read(KEY);
  if (saved && (saved.wie === 'anderen' || saved.wie === 'iedereen')) cfg.wie = saved.wie;

  // ── Windows and name tags ─────────────────────────────────────────────────────────
  // [selector, declarations]. Hiding a banner also gives the info card its normal colours back.
  const CSS = {
    frames: [
      [".infostand-profile-border",
        "display:none !important;"],
      [".user-profile .profile-frame-overlay",
        "display:none !important;"],
      [".nitro-context-menu.name-only.with-custom-border",
        "border-image:none !important; border:none !important; background:none !important; image-rendering:auto !important; align-items:center !important; justify-content:center !important;"],
      [".nitro-context-menu.name-only.with-custom-border .context-menu-extra-border",
        "display:none !important;"],
      [".nitro-context-menu.name-only.with-custom-border .text-shadow",
        "background:rgba(0,0,0,.5) !important; border:2px solid hsla(0,0%,100%,.5) !important; border-radius:.25rem !important; padding:1px 8px !important; font-size:18px !important; line-height:normal !important; white-space:nowrap !important;"],
    ],
    banners: [
      [".body-image[style*=\"customize/banners/\"]",
        "background-image:none !important; background-color:#656565 !important;"],
      [".nitro-infostand[style*=\"background-color\"]",
        "background-color:#3d3d3d !important;"],
      [".nitro-infostand-container .nitro-infostand .motto-container",
        "background-color:hsla(0,0%,100%,.206) !important; border:1px solid #181818 !important;"],
      [".nitro-infostand-container .nitro-infostand.light-color .content-area, .nitro-infostand-container .nitro-infostand.light-color .content-area .text-white, .nitro-infostand-container .nitro-infostand.light-color .content-area .motto-input",
        "color:#fff !important;"],
    ],
    auras: [
      ["[style*=\"user-customize-aura\"]",
        "filter:none !important;"],
    ],
  };
  const sheet = document.createElement('style');
  function applyCss() {
    const not = ':not(.user-customize *)' + (cfg.wie === 'anderen' ? ':not([data-ghk-ik], [data-ghk-ik] *)' : '');
    sheet.textContent = Object.keys(CSS).filter(function (k) { return cfg[k]; }).map(function (k) {
      return CSS[k].map(function (r) { return r[0].split(',').map(function (s) { return s.trim() + not; }).join(',') + '{' + r[1] + '}'; }).join('\n');
    }).join('\n');
    if (!sheet.parentNode) document.head.appendChild(sheet);
  }
  function firstText(el) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const t = walk.currentNode.nodeValue.trim(); if (t) return t; }
    return '';
  }
  // The same element can show another player a moment later, so look again all the time
  function markOwn() {
    if (cfg.wie !== 'anderen' || !(cfg.frames || cfg.banners || cfg.auras)) return;
    document.querySelectorAll('.nitro-infostand, .user-profile, .nitro-context-menu.name-only').forEach(function (el) {
      const body = el.classList.contains('user-profile') ? el.querySelector('.content-area') || el : el;
      const own = !!window._selfName && firstText(body) === window._selfName;
      if (own !== el.hasAttribute('data-ghk-ik')) el.toggleAttribute('data-ghk-ik', own);
    });
  }

  // ── In the room ───────────────────────────────────────────────────────────────────
  const VAR = { figure_aura: 'auras', figure_trail: 'trails' }, CAT_USERS = 100;
  const real = new WeakMap(); // model -> { figure_aura, figure_trail } as the game wants them
  let write = null, readVar = null;
  function hidden(model, key) { return cfg[VAR[key]] && (cfg.wie !== 'anderen' || !readVar.call(model, 'own_user')); }
  function models() {
    const E = window.RoomEngine, rid = window.Room && window.Room.id;
    if (!E || !rid) return [];
    try { return (E.getRoomObjects(rid, CAT_USERS) || []).map(function (o) { return o && (o.model || o._model); }).filter(Boolean); } catch (_) { return []; }
  }
  function applyModel(m) {
    let r = real.get(m);
    if (!r) real.set(m, r = {});
    for (const key in VAR) {
      const cur = readVar.call(m, key);
      if (!(key in r)) r[key] = cur;
      const want = hidden(m, key) ? 0 : r[key];
      if (want !== undefined && (want || 0) !== (cur || 0)) write.call(m, key, want);
    }
  }
  function patch() {
    const m = models()[0], proto = m && Object.getPrototypeOf(m);
    if (!proto || typeof proto.setValue !== 'function') return;
    write = proto.setValue; readVar = proto.getValue;
    proto.setValue = function (key, value) {
      if (VAR[key]) {
        let r = real.get(this);
        if (!r) real.set(this, r = {});
        r[key] = value;
        if (hidden(this, key)) {
          // Every write makes the avatar draw again, and the game writes this each frame: only once
          if (!readVar.call(this, key)) return;
          value = 0;
        }
      }
      const out = write.call(this, key, value);
      if (key === 'own_user') applyModel(this); // only now known that this is the player himself
      return out;
    };
    models().forEach(applyModel);
  }

  function apply() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) {}
    markOwn(); applyCss();
    if (write) models().forEach(applyModel);
    if (window.Gheloo) window.Gheloo.setActive('trails', KINDS.some(function (k) { return cfg[k[0]]; }));
    draw(); corner();
  }

  // ── Tick boxes in the customize window ─────────────────────────────────────────────
  // The hotel makes that window again now and then, so it is looked at with the timer of init()
  function corner() {
    const head = document.querySelector('.user-customize .user-customize-header');
    if (!head) return;
    let box = head.querySelector('.__av_hoek');
    if (!box) {
      box = el('div', '__av_hoek');
      box.title = 'Verbergen op jouw scherm. Bij wie: Settings > Aura verbergen';
      box.appendChild(el('b', '', 'Verbergen'));
      KINDS.forEach(function (k) {
        const label = el('label'), tick = el('input', 'form-check-input');
        tick.type = 'checkbox'; tick.dataset.k = k[0];
        tick.addEventListener('change', function () { cfg[k[0]] = tick.checked; apply(); });
        label.appendChild(tick); label.appendChild(document.createTextNode(k[1]));
        box.appendChild(label);
      });
      head.appendChild(box);
    }
    box.querySelectorAll('input').forEach(function (t) { if (t.checked !== cfg[t.dataset.k]) t.checked = cfg[t.dataset.k]; });
  }

  // ── Panel ─────────────────────────────────────────────────────────────────────────
  let panel = null, list = null;
  function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function draw() {
    if (!list) return;
    list.textContent = '';
    KINDS.forEach(function (k) {
      const on = cfg[k[0]], row = el('button', '__av_row' + (on ? ' aan' : '')), text = el('span', '__av_naam', k[1]);
      row.type = 'button'; row.dataset.k = k[0];
      row.setAttribute('role', 'switch'); row.setAttribute('aria-checked', String(on));
      text.appendChild(el('small', '', k[2]));
      row.appendChild(text); row.appendChild(el('span', '__av_knop'));
      row.addEventListener('click', function () { cfg[k[0]] = !cfg[k[0]]; apply(); });
      list.appendChild(row);
    });
    list.appendChild(el('div', '__av_groep', 'Verbergen bij'));
    const seg = el('div', '__av_seg');
    [['anderen', 'Alleen anderen'], ['iedereen', 'Iedereen, ook ik']].forEach(function (w) {
      const b = el('button', cfg.wie === w[0] ? 'aan' : '', w[1]);
      b.type = 'button'; b.dataset.wie = w[0];
      b.addEventListener('click', function () { cfg.wie = w[0]; apply(); });
      seg.appendChild(b);
    });
    list.appendChild(seg);
    list.appendChild(el('div', '__av_uitleg', 'Alleen op jouw scherm. Anderen zien alles gewoon.'));
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '.user-customize-header{position:relative}.__av_hoek{position:absolute;top:5px;right:6px;z-index:5;display:grid;grid-template-columns:auto auto;gap:3px 10px;padding:5px 7px;border-radius:6px;background:var(--ghk-venster,#12131a);color:var(--ghk-tekst,#eceefb);box-shadow:inset 0 0 0 1px var(--ghk-rand,#23252f);font-size:11px;line-height:14px}' +
      '.__av_hoek b{grid-column:1/-1;font-weight:600}.__av_hoek label{display:flex;align-items:center;gap:4px;margin:0;color:inherit;white-space:nowrap;cursor:pointer}.__av_hoek input{flex:none;margin:0;cursor:pointer}.__av_hoek input:checked{background-color:var(--ghk-accent,#6c7cff);border-color:var(--ghk-accent,#6c7cff)}' +
      '#__av_panel{position:fixed;top:16px;right:16px;width:290px;z-index:1000;user-select:none;font:400 12px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__av_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__av_hdr span:first-child{flex:1}' +
      '.__av_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__av_close:hover{color:#eceefb}' +
      '.__av_list{padding:8px 10px 12px}.__av_groep{padding:10px 6px 6px;color:#82849a;font-size:11px}.__av_uitleg{padding:10px 6px 0;color:#82849a;font-size:11px}' +
      '.__av_row{display:flex;align-items:center;gap:10px;width:100%;padding:7px 6px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}' +
      '.__av_row:hover{background:#1c1e2a}.__av_naam{flex:1}.__av_naam small{display:block;color:#82849a;font-size:11px;margin-top:1px}' +
      '.__av_row:focus-visible,.__av_seg button:focus-visible{outline:2px solid #6C7CFF}' +
      '.__av_knop{position:relative;width:34px;height:18px;flex-shrink:0;border-radius:9px;background:#2a2c38;transition:background .15s}' +
      '.__av_knop:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .15s}' +
      '.__av_row.aan .__av_knop{background:#6C7CFF}.__av_row.aan .__av_knop:after{transform:translateX(16px)}' +
      '.__av_seg{display:flex;gap:4px;padding:3px;margin:0 4px;border-radius:9px;background:#0A0B10}' +
      '.__av_seg button{flex:1;border:0;border-radius:7px;padding:7px 4px;background:none;color:#82849a;font:inherit;cursor:pointer}.__av_seg button:hover{color:#eceefb}.__av_seg button.aan{background:#23252f;color:#eceefb}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = '__av_panel';
    panel.style.display = 'none';
    const hdr = el('div', '__av_hdr'), close = el('span', '__av_close', '×');
    hdr.appendChild(el('span', '', 'Aura verbergen')); hdr.appendChild(close);
    list = el('div', '__av_list');
    panel.appendChild(hdr); panel.appendChild(list);
    document.body.appendChild(panel);
    close.addEventListener('click', function () { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_av_pos', function (e) { return e.target === close; });
    apply();
    setInterval(function () { if (!write) patch(); markOwn(); corner(); }, 150);
  }
  window.__ghk_verberg = { cfg: cfg, apply: apply };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

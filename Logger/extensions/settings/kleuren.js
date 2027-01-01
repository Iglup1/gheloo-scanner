(function() {
  if (window.__ghk_thema) return;

  // Own colours for the shop and the other hotel windows. You pick one main colour (and, in dark
  // mode, a background); every shade of the original follows: what was a darker purple becomes a
  // darker shade of your colour, light stays light. Red, green and orange keep their meaning.
  // A stylesheet takes part by calling __ghk_thema(styleElement) after its text is set.
  // Gheloo's own windows have their own choice (or follow the hotel's): their stylesheets are found
  // by the colours they all share, see "Gheloo windows".
  const KEY = '__ghk_kleuren', NAME = '__kl_panel';
  const MAIN = [['Standaard', ''], ['Blauw', '#3f74d6'], ['Turkoois', '#2496a3'], ['Groen', '#3d9455'], ['Goud', '#a87f1f'], ['Oranje', '#c5632a'], ['Rood', '#bf4048'], ['Roze', '#c24c8d'], ['Grijs', '#6d7180']];
  const BACK = [['Standaard', ''], ['Nacht', '#20283d'], ['Paars', '#30263f'], ['Zee', '#1c3338'], ['Bos', '#22332a'], ['Bruin', '#382c24'], ['Wijn', '#3c232c'], ['Roze', '#6e3557'], ['Donkergrijs', '#1b1b1f'], ['Volledig zwart', '#000000']];
  let _set = {};
  try { _set = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) {}
  const HEX = /^#[0-9a-f]{6}$/i;
  ['main', 'back', 'gmain', 'gback'].forEach(function(k) { if (!HEX.test(_set[k])) _set[k] = ''; });

  // ── Colours ──
  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (!d) return [0, 0, l];
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
  }
  function rgb(h, s, l) {
    const a = s * Math.min(l, 1 - l), f = function(n) { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4)];
  }
  function parts(hex) { return [1, 3, 5].map(function(i) { return parseInt(hex.substr(i, 2), 16); }); }
  const clamp = function(v, a, b) { return Math.max(a, Math.min(b, v)); };
  // White text goes on the main colour: a very light choice is made a bit darker
  function readable(hex) {
    const c = hsl.apply(null, parts(hex));
    for (; c[2] > 0.12; c[2] -= 0.01) {
      const v = rgb(c[0], c[1], c[2]).map(function(x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); });
      if (1.05 / (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] + 0.05) >= 3.6) break;
    }
    return c;
  }
  const PURPLE = [236, 0.38, 0.53]; // #5a60b5
  let _main = null, _back = null;
  function shade(c, light) {
    const h = c.hsl[0], s = c.hsl[1], l = c.hsl[2];
    let n = null;
    if (s > 0.18 && h >= 166 && h <= 282 && c.d > 0.05) {
      // Chosen rows are only a bit lighter than the background: a lighter background lifts them too
      const lift = _back && !light && l < 0.48 ? Math.max(0, _back[2] - 0.2) : 0, m = _main || (lift ? PURPLE : null);
      if (!m) return c.text;
      // How far your colour is lighter or darker than the original one; ends of the scale stay put
      const base = h < 212 ? [0.66, 0.35] : [0.38, 0.53];
      n = [_main || h < 212 ? m[0] : h, clamp(s * m[1] / base[0], 0, 0.95), clamp(l + (m[2] - base[1]) * (1 - Math.abs(2 * l - 1)) + lift, 0.04, 0.97)];
    } else if (_back && !light && s <= 0.18 && l > (_back[2] ? 0.07 : 0.01) && l < 0.42) {
      // Fully black: the window itself is black, everything that lies on it or in it stands out
      const d = l - 0.204, black = Math.abs(d) < 0.012 ? 0 : d < 0 ? 0.07 : 0.07 + d * 0.9;
      n = [_back[0], Math.max(s * 0.5, _back[1]), _back[2] ? clamp(l + _back[2] - 0.2, 0.05, 0.45) : black];
    }
    if (!n) return c.text;
    return text(n, c);
  }
  function text(n, c) {
    const v = rgb(n[0], n[1], n[2]);
    return c.a < 1 ? 'rgba(' + v.join(',') + ',' + c.a + ')' : '#' + v.map(function(x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function split(text) {
    const out = [], re = /(?<!["'\w])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![^{}]*\{)|rgba?\([\d.,\s]+\)/g;
    let at = 0, m;
    while ((m = re.exec(text))) {
      let v, a = 1;
      if (m[0][0] === '#') {
        const x = m[0].length === 4 ? m[0].replace(/[^#]/g, '$&$&') : m[0];
        v = parts(x);
        if (x.length === 9) a = +(parseInt(x.slice(7), 16) / 255).toFixed(3);
      } else { v = m[0].match(/[\d.]+/g).map(Number); if (v.length > 3) a = v[3]; }
      out.push(text.slice(at, m.index), { text: m[0], a: a, hsl: hsl(v[0], v[1], v[2]), d: (Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2])) / 255 });
      at = m.index + m[0].length;
    }
    out.push(text.slice(at));
    return out;
  }

  // ── Stylesheets ──
  const _styles = [];
  // ── Gheloo windows ──
  const G_MAIN = 0.712, G_BACK = 0.086; // lightness of #6c7cff and #12131a
  const G_SHEET = /#(?:12131a|0a0b10|1c1e2a|6c7cff)\b/i;
  const G_INLINE = [[18, 19, 26], [10, 11, 16], [28, 30, 42], [35, 37, 47], [108, 124, 255], [166, 176, 255], [130, 132, 154], [92, 94, 107]].map(function(c) { return 'rgb(' + c.join(', ') + ')'; });
  // An attribute keeps the way it was written: rgb with or without spaces, or hex
  const G_FIND = G_INLINE.map(function(c) {
    const hex = '#' + c.match(/\d+/g).map(function(x) { return ('0' + (+x).toString(16)).slice(-2); }).join('');
    return '[style*="' + c + '"],[style*="' + c.replace(/ /g, '') + '"],[style*="' + hex + '" i]';
  }).join();
  let _gMain = null, _gBack = null, _inline = [];
  const _sheets = new Map();
  function gShade(c, wide) { // wide: also the light blue of the loading screen
    const h = c.hsl[0], s = c.hsl[1], l = c.hsl[2];
    let n = null;
    if (s > 0.35 && h >= (wide ? 200 : 222) && h <= 255 && l > 0.25) {
      if (_gMain) n = [_gMain[0], s * _gMain[1], clamp(l + (_gMain[2] - G_MAIN) * (1 - Math.abs(2 * l - 1)) * 0.8, 0.05, 0.96)];
    } else if (_gBack && s <= 0.4 && l > 0.02 && (h >= 205 && h <= 265 || c.d < 0.02) && l < 0.7) {
      const up = _gBack[2] - G_BACK;
      // Window colours move along with the background; grey text gets lighter with it to stay readable
      if (l >= 0.36) n = [_gBack[0], s, clamp(l + Math.max(0, up) * 1.1, 0, 0.8)];
      else n = [_gBack[0], _gBack[1], _gBack[2] ? clamp(l + up, 0.03, 0.45) : Math.abs(l - G_BACK) < 0.01 ? 0 : l < G_BACK ? 0.045 : l];
    }
    return n ? text(n, c) : c.text;
  }
  // Styles and windows of extensions that do not use the colours above or an id of ours
  const _extra = new Set(), _extraRoots = new Set();
  window.__ghk_inThema = function(el) {
    if (el.nodeName === 'STYLE') { _extra.add(el); if (_gMain || _gBack) gSheet(el); return; }
    _extraRoots.add(el);
    el.querySelectorAll('style').forEach(function(s) { _extra.add(s); });
    if (_gMain || _gBack) { el.querySelectorAll('style').forEach(gSheet); gInline(); }
  };
  // The same colours by name, for new extensions: var(--ghk-venster) and so on
  const VARS = { venster: '#12131a', kop: '#0a0b10', vak: '#1c1e2a', rand: '#23252f', accent: '#6c7cff', 'accent-licht': '#a6b0ff', tekst: '#eceefb', grijs: '#82849a' };
  function gVars() {
    for (const k in VARS) document.documentElement.style.setProperty('--ghk-' + k, gShade(split(VARS[k])[1]));
  }
  function gSheet(el) {
    if (el.id === '__ghk_licht_style' || _styles.some(function(s) { return s.el === el; })) return;
    let s = _sheets.get(el);
    if (!s || el.textContent !== s.now) {
      if (!_extra.has(el) && !G_SHEET.test(el.textContent)) return;
      s = { split: split(el.textContent), now: el.textContent };
      _sheets.set(el, s);
    }
    const now = s.split.map(function(p) { return typeof p === 'string' ? p : gShade(p, el.id === 'gh-loading-style'); }).join('');
    if (now !== s.now) { el.textContent = now; s.now = el.textContent; }
  }
  // For the picture on the loading screen: its colours are attributes
  window.__ghk_gkleur = function(text) {
    if (!_gMain && !_gBack) return text;
    return text.replace(/#[0-9a-f]{6}/gi, function(c) { return gShade(split(c)[1], true); });
  };
  // Colours written on an element itself: only in Gheloo's windows, those hang directly under <body>
  function gInline() {
    if (!_gMain && !_gBack || !document.body) return;
    const roots = Array.from(document.body.children).filter(function(e) { return /^(__|ghk|ghl|gheloo)/.test(e.id) && e.id !== NAME; });
    if (window.__ghk_menuRoot) {
      roots.push(window.__ghk_menuRoot);
      // Inside a shadow root: gWatch does not see styles that are added there
      window.__ghk_menuRoot.querySelectorAll('style').forEach(function(s) { if (!_sheets.has(s)) gSheet(s); });
    }
    _extraRoots.forEach(function(e) { if (!e.isConnected) return; if (roots.indexOf(e) === -1) roots.push(e); });
    roots.forEach(function(root) {
      const found = Array.from(root.querySelectorAll(G_FIND));
      if (root.matches && root.matches(G_FIND)) found.push(root);
      found.forEach(function(e) {
        Array.from(e.style).forEach(function(prop) {
          const was = e.style.getPropertyValue(prop);
          if (G_INLINE.indexOf(was) === -1) return;
          e.style.setProperty(prop, gShade(split(was)[1]), e.style.getPropertyPriority(prop));
          _inline.push([e, prop, was, e.style.getPropertyValue(prop)]);
        });
      });
    });
  }
  function gApply() {
    const m = _set.gsame ? _set.main : _set.gmain, b = _set.gsame ? _set.back : _set.gback, had = _gMain || _gBack;
    _gMain = m ? readable(m) : null;
    _gBack = b ? hsl.apply(null, parts(b)) : null;
    if (_gBack) { _gBack[1] = Math.min(_gBack[1], 0.4); _gBack[2] = _gBack[2] < 0.03 ? 0 : clamp(_gBack[2], 0.08, 0.22); }
    gVars();
    if (!had && !_gMain && !_gBack) return;
    _inline.forEach(function(i) { if (i[0].style.getPropertyValue(i[1]) === i[3]) i[0].style.setProperty(i[1], i[2], i[0].style.getPropertyPriority(i[1])); });
    _inline = [];
    _sheets.forEach(function(s, el) { if (!el.isConnected) _sheets.delete(el); });
    document.querySelectorAll('style').forEach(gSheet);
    if (window.__ghk_menuRoot) window.__ghk_menuRoot.querySelectorAll('style').forEach(gSheet);
    gInline();
  }
  // Windows that are made later
  function gWatch() {
    const seen = new MutationObserver(function(list) {
      if (!_gMain && !_gBack) return;
      list.forEach(function(m) { m.addedNodes.forEach(function(n) { if (n.nodeName === 'STYLE') gSheet(n); }); });
    });
    [document.documentElement, document.head, document.body].forEach(function(n) { if (n) seen.observe(n, { childList: true }); });
    window.__ghk_onDom(gInline);
  }

  function paint(s) {
    if (!_main && !_back && !s.changed) return;
    if (!s.split) s.split = split(s.text);
    s.changed = !!(_main || _back);
    s.el.textContent = s.split.map(function(p) { return typeof p === 'string' ? p : shade(p, s.light); }).join('');
  }
  window.__ghk_thema = function(el, light) {
    const s = { el: el, text: el.textContent, light: !!light };
    _styles.push(s);
    paint(s);
  };
  let _light = null;
  function apply() {
    _main = _set.main ? readable(_set.main) : null;
    _back = _set.back ? hsl.apply(null, parts(_set.back)) : null;
    if (_back) { _back[1] = Math.min(_back[1], 0.45); _back[2] = _back[2] < 0.03 ? 0 : clamp(_back[2], 0.1, 0.33); }
    document.documentElement.classList.toggle('ghk-kleur', !!_main);
    document.documentElement.classList.toggle('ghk-zwart', !!_back && !_back[2]);
    // Without dark mode: the hotel's own blue, written out by tools/donker/maak.py
    if (_main && !_light && window.__ghk_lichtCss) {
      _light = document.createElement('style');
      _light.id = '__ghk_licht_style';
      _light.textContent = window.__ghk_lichtCss + '\n:where(html.ghk-kleur:not(.ghk-dark)) .nitro-catalog font[color="#0E668C"]{color:#0e668c!important}' +
        // The hotel's scrollbar parts are grey pictures: a thin bar in your colour instead
        `html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar{width:10px;height:10px;background:transparent}
        html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-track{background:transparent!important;border:0!important}
        html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-thumb{background:#5a60b5 content-box!important;border:2px solid transparent!important;border-radius:6px;min-height:32px}
        html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-thumb:hover,html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-thumb:active{background:#474c96 content-box!important}
        html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-button:vertical:start:decrement,html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-button:vertical:end:increment,html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-button:horizontal:start:decrement,html.ghk-kleur:not(.ghk-dark) :is(.nitro-card, .popover) ::-webkit-scrollbar-button:horizontal:end:increment{display:none!important;width:0!important;height:0!important}`;
      window.__ghk_lichtCss = null;
      // After every stylesheet of the hotel, like the dark one (at page start there is no <head> yet)
      const place = function() { document.documentElement.appendChild(_light); };
      if (document.body) place(); else document.addEventListener('DOMContentLoaded', place);
      window.__ghk_thema(_light, true);
    }
    _styles.forEach(paint);
    window.__ghk_hoofdkleur = _main; // donker.js: texts that carry their own colour
    if (window.__ghk_teksten) window.__ghk_teksten();
    gApply();
    active();
  }
  function active() { if (window.Gheloo) window.Gheloo.setActive('kleuren', !!(_main || _back || _gMain || _gBack)); }
  let _busy = 0;
  let _tab = ''; // '' = hotel windows, 'g' = Gheloo's own
  function choose(what, hex) {
    if (_tab) {
      if (_set.gsame && what !== 'same') { _set.gmain = _set.main; _set.gback = _set.back; } // go on from what you see
      _set.gsame = what === 'same' && !_set.gsame;
    }
    if (what !== 'same') _set[_tab + what] = hex;
    localStorage.setItem(KEY, JSON.stringify(_set));
    render();
    if (!_busy) _busy = requestAnimationFrame(function() { _busy = 0; apply(); }); // dragging through the colour picker
  }

  // ── Panel ──
  let panel = null;
  const STD = { main: '#5a60b5', back: '#303138', gmain: '#6c7cff', gback: '#12131a' };
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function row(what, list) {
    const box = el('div', '__kl_rij');
    list.forEach(function(k) {
      const b = el('span', '__kl_stip');
      b.style.background = k[1];
      b.title = k[0];
      b.dataset.kleur = k[1];
      b.addEventListener('click', function() { choose(what, k[1]); });
      box.appendChild(b);
    });
    const own = el('label', '__kl_eigen', 'Eigen'), input = el('input');
    input.type = 'color';
    input.addEventListener('input', function() { choose(what, input.value); });
    own.appendChild(input);
    box.appendChild(own);
    box.dataset.wat = what;
    return box;
  }
  function render() {
    if (!panel) return;
    panel.querySelectorAll('.__kl_rij').forEach(function(box) {
      const what = box.dataset.wat, now = _set[(_tab && !_set.gsame ? 'g' : '') + what], own = box.querySelector('.__kl_eigen');
      let found = false;
      box.querySelectorAll('.__kl_stip').forEach(function(b) { const on = b.dataset.kleur === now; found = found || on; b.classList.toggle('aan', on); if (!b.dataset.kleur) b.style.background = STD[_tab + what]; });
      own.classList.toggle('aan', !found);
      own.style.background = found ? '' : now;
      const input = own.querySelector('input'), value = now || STD[_tab + what];
      if (input.value !== value) input.value = value;
    });
    panel.querySelectorAll('.__kl_tab').forEach(function(t) { t.classList.toggle('aan', t.dataset.tab === _tab); });
    const same = panel.querySelector('.__kl_zelfde');
    same.style.display = _tab ? '' : 'none';
    same.classList.toggle('aan', !!_set.gsame);
    panel.querySelector('.__kl_voet').textContent = _tab ? 'Voor het Gheloo-menu en alle vensters van Gheloo.' : 'Voor shop, inventaris, navigator en andere vensters van het hotel.';
    panel.querySelector('.__kl_back').style.display = _tab || document.documentElement.classList.contains('ghk-dark') ? '' : 'none';
  }
  function init() {
    const style = document.createElement('style');
    style.textContent =
      '#__kl_panel{position:fixed;top:16px;right:16px;width:292px;z-index:1000;user-select:none;font:400 11.5px system-ui;background:#12131A;color:#eceefb;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}' +
      '.__kl_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}.__kl_hdr span:first-child{flex:1}.__kl_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__kl_close:hover{color:#eceefb}' +
      '.__kl_tabs{display:flex;gap:4px;margin:12px 14px 0;padding:3px;border-radius:9px;background:#0A0B10}.__kl_tab{flex:1;text-align:center;padding:5px 0;border-radius:7px;color:#82849a;cursor:pointer}.__kl_tab:hover{color:#eceefb}.__kl_tab.aan{background:#1c1e2a;color:#eceefb}' +
      '.__kl_zelfde{display:flex;align-items:center;gap:8px;margin:12px 14px 0;cursor:pointer}.__kl_zelfde i{width:28px;height:16px;border-radius:8px;background:#23252f;position:relative;flex-shrink:0}.__kl_zelfde i::after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:#82849a;transition:transform .12s}.__kl_zelfde.aan i{background:#6c7cff}.__kl_zelfde.aan i::after{transform:translateX(12px);background:#fff}' +
      '.__kl_kop{padding:12px 14px 7px;font-weight:600}.__kl_rij{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:0 14px 4px}' +
      '.__kl_stip{width:24px;height:24px;border-radius:8px;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);transition:transform .1s}.__kl_stip:hover{transform:scale(1.1)}.__kl_stip.aan,.__kl_eigen.aan{outline:2px solid #fff;outline-offset:1px}' +
      '.__kl_eigen{position:relative;height:24px;line-height:24px;padding:0 9px;border-radius:8px;background:#1c1e2a;color:#fff;cursor:pointer;overflow:hidden}.__kl_eigen:hover{filter:brightness(1.3)}.__kl_eigen input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}' +
      '.__kl_voet{padding:10px 14px 13px;color:#82849a;line-height:1.4}';
    document.head.appendChild(style);
    panel = el('div');
    panel.id = NAME;
    panel.style.display = 'none';
    const hdr = el('div', '__kl_hdr'), close = el('span', '__kl_close', '×'), back = el('div', '__kl_back');
    hdr.appendChild(el('span', '', 'Kleuren'));
    hdr.appendChild(close);
    panel.appendChild(hdr);
    const tabs = el('div', '__kl_tabs');
    [['', 'Hotel'], ['g', 'Gheloo']].forEach(function(k) {
      const t = el('div', '__kl_tab', k[1]);
      t.dataset.tab = k[0];
      t.addEventListener('click', function() { _tab = k[0]; render(); });
      tabs.appendChild(t);
    });
    panel.appendChild(tabs);
    const same = el('div', '__kl_zelfde');
    same.appendChild(el('i'));
    same.appendChild(el('span', '', 'Zelfde als het hotel'));
    same.addEventListener('click', function() { choose('same'); });
    panel.appendChild(same);
    panel.appendChild(el('div', '__kl_kop', 'Hoofdkleur'));
    panel.appendChild(row('main', MAIN));
    back.appendChild(el('div', '__kl_kop', 'Achtergrond'));
    back.appendChild(row('back', BACK));
    panel.appendChild(back);
    panel.appendChild(el('div', '__kl_voet'));
    document.body.appendChild(panel);
    close.addEventListener('click', function() { panel.style.display = 'none'; });
    window.__ghk_makeDraggable(panel, hdr, '__ghk_kl_pos', function(e) { return e.target === close; });
    render();
    gApply(); // the windows that exist by now
    gWatch();
    active();
  }
  window.__kl_render = render;
  apply();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

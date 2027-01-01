// Omkleedvenster+ (always on): additions to the hotel's own "Verander je Look" window.
//  - undo, redo, random outfit and "back to the start" instead of the hotel's single ↺ button, which
//    rebuilds every category (all pictures again) and jumps to the first tab. Undo here changes the
//    look in place. Nothing is saved until the player presses Opslaan.
//  - colour squares grow with the window
//  - speed: only the visible faces are drawn at once (the hotel draws all of them on opening and on
//    every skin colour), and the first rows of the other tabs are fetched ahead in quiet moments
// Also window.__ghk_wearLook(figure, gender): puts on a look for every tool that does so.
//
// How changing looks works on the server (measured 2026-12-26 with OUT 2730 / IN 3920):
//  - you see every look at once; it is never refused
//  - the room sees it at once when your previous change is 3 s or longer ago, otherwise 1.5 s later
//  - after about 12 changes within 6 s the rest is dropped until those 6 s are over
(function() {
  if (window.__ghk_uit && window.__ghk_uit('looks', 'userdatabase', 'outfitrandomizer')) return; // hidden in the menu = off
  if (window.__ghk_wearLook) return;

  // ── Putting on a look ─────────────────────────────────────────────────────────────
  const GAP = 600;        // ms between two changes, stays under the 12 per 6 s
  const QUIET = 3000;     // previous change at least this long ago: the room sees it at once
  const LATE = 1500;      // otherwise the room sees it this much later
  let _last = -1e9, _next = null, _timer = 0;
  window._outgoingManipulators = window._outgoingManipulators || [];
  window._outgoingManipulators.push(function(raw, id) { if (id === 2730) _last = performance.now(); });

  function _send() {
    const n = _next;
    _timer = 0; _next = null;
    if (n) window.sendPacket('OUT', 2730, '{s:"' + n.gender + '"}{s:"' + n.figure.replace(/["\\]/g, '') + '"}');
  }
  // Clicking fast keeps only the newest look. Returns after how many ms the room sees it.
  window.__ghk_wearLook = function(figure, gender) {
    const now = performance.now(), ago = now - _last, wait = Math.max(0, GAP - ago);
    _next = { figure: String(figure), gender: /^f/i.test(gender || '') ? 'F' : 'M' };
    if (wait) { if (!_timer) _timer = setTimeout(_send, wait); }
    else { clearTimeout(_timer); _send(); }
    return ago >= QUIET ? 0 : wait + LATE;
  };

  // ── The editor's own objects, through React ───────────────────────────────────────
  let _type = null;
  function _editor() {
    const el = document.getElementById('root') || document.body.firstElementChild;
    const key = el && Object.keys(el).find(function(k) { return k.indexOf('__reactContainer') === 0; });
    if (!key) return null;
    const first = el[key], stack = [first.stateNode && first.stateNode.current || first];
    let fiber = null;
    while (stack.length) {
      const f = stack.pop();
      if (_type ? f.type === _type : typeof f.type === 'function' && String(f.type).indexOf('eventUrlPrefix:"avatar-editor/"') >= 0) { fiber = f; _type = f.type; break; }
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
    if (!fiber) return null;
    const ed = { paid: null, owned: null };
    for (let h = fiber.memoizedState; h; h = h.next) {
      const v = h.memoizedState;
      if (!v) continue;
      if (v instanceof Map) {
        const one = v.values().next().value;
        if (one && '_categories' in one) ed.models = v;
        else if (one && 'costCredits' in one) ed.paid = v;
      } else if (typeof v.getFigureString === 'function') ed.figure = v;
      else if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'function' && /getFigureString\(\)&&\w+\.loadAvatarData\(/.test(String(v[0]))) ed.load = v[0];
      else if (Array.isArray(v) && v.length && /^[a-z]{2}-\d+$/.test(v[0])) ed.owned = v;
    }
    return ed.models && ed.figure && ed.load ? ed : null;
  }

  // ── Faces: the visible ones first, the rest in quiet moments ──────────────────────
  const _idle = window.requestIdleCallback ? function(fn) { requestIdleCallback(fn, { timeout: 1500 }); } : function(fn) { setTimeout(fn, 60); };
  function _lightFaces(ed) {
    let model = null;
    ed.models.forEach(function(m) { if (m.canSetGender) model = m; });
    const proto = model && Object.getPrototypeOf(model);
    if (!proto || proto.__ghkLight || !Object.prototype.hasOwnProperty.call(proto, 'updateSelectionsFromFigure')) return;
    proto.__ghkLight = true;
    const draw = proto.updateSelectionsFromFigure;
    proto.updateSelectionsFromFigure = function(name) {
      const cat = this._categories && this._categories.get(name), self = this;
      if (!cat || !cat._parts || cat._parts.length < 30) return draw.call(this, name);
      const turn = cat.__ghkTurn = (cat.__ghkTurn || 0) + 1;
      const shown = cat._parts.filter(function(p) { return p.notify; });
      const now = shown.length ? shown : cat._parts.slice(0, 40);
      const later = cat._parts.filter(function(p) { return now.indexOf(p) < 0; });
      // the original walks cat.parts: let it see only a few of them
      const some = function(list) {
        Object.defineProperty(cat, 'parts', { configurable: true, get: function() { return list; } });
        try { draw.call(self, name); } finally { delete cat.parts; }
      };
      some(now);
      const more = function() {
        if (cat.__ghkTurn !== turn || !cat._parts || !later.length || !_open) return;
        const seen = later.filter(function(p) { return p.notify; }).slice(0, 8);
        const list = seen.length ? seen : later.slice(0, 4);
        list.forEach(function(p) { later.splice(later.indexOf(p), 1); });
        some(list);
        _idle(more);
      };
      _idle(more);
    };
  }

  // ── Fetching ahead ────────────────────────────────────────────────────────────────
  let _ahead = 0;
  function _fetchAhead(models) {
    const run = ++_ahead, todo = [];
    let list = Array.from(models.values()).filter(function(m) { return !m.canSetGender; });
    const step = function() {
      if (run !== _ahead || !_open) return;
      const model = list.shift();
      if (model) {
        try { if (!model.categories) model.init(); } catch (_) {}
        const cats = model.categories ? Array.from(model.categories.values()) : [];
        // the first category of a tab is what you see on opening it: that one first
        cats.forEach(function(c, i) { (c._parts || []).slice(0, i ? 28 : 45).forEach(function(p, n) { todo.push({ p: p, at: i * 1000 + n }); }); });
        if (!list.length) todo.sort(function(a, b) { return a.at - b.at; });
      } else {
        for (let n = 0; n < 5 && todo.length; n++) { const p = todo.shift().p; try { if (!p.disposed) p.init(); } catch (_) {} }
        if (!todo.length) return;
      }
      setTimeout(function() { _idle(step); }, 30);
    };
    setTimeout(function() { _idle(step); }, 500);
  }

  // ── Undo / redo ───────────────────────────────────────────────────────────────────
  let _open = false, _hist = [], _pos = -1, _models = null;
  function _note(ed) {
    const figure = ed.figure.getFigureString(), gender = ed.figure.gender, cur = _hist[_pos];
    if (!figure || cur && cur.figure === figure && cur.gender === gender) return;
    _hist = _hist.slice(0, _pos + 1);
    _hist.push({ figure: figure, gender: gender });
    if (_hist.length > 200) _hist.splice(1, 1); // the first stays: "back to the start"
    _pos = _hist.length - 1;
    _paint();
  }
  function _apply(look, ed) {
    ed = ed || _editor();
    if (!ed || !look) return;
    const fig = ed.figure;
    if (fig.gender !== look.gender) { ed.load(look.figure, look.gender); return; }
    const face = function() { return fig.getPartSetId('hd') + ':' + fig.getColorIds('hd').join(); };
    const was = face();
    fig.loadAvatarData(look.figure, look.gender);
    ed.models.forEach(function(m) {
      if (!m.categories || m.canSetGender && was === face()) return;
      Array.from(m.categories.keys()).forEach(function(name) { m.updateSelectionsFromFigure(name); });
    });
    // one or two colour lists: the hotel decides that when a category is clicked
    const tab = document.querySelector('.nitro-avatar-editor .category-item .selected');
    if (tab && !_hasGenders()) tab.parentElement.click();
  }
  function _hasGenders() { return !!document.querySelector('.nitro-avatar-editor .category-item .male-icon'); }
  function _go(to) {
    const ed = _editor();
    if (!ed) return;
    _note(ed); // a change of the last moment
    if (to < 0 || to >= _hist.length || to === _pos) return;
    _pos = to;
    _apply(_hist[_pos], ed);
    _paint();
  }

  // ── Random outfit ─────────────────────────────────────────────────────────────────
  // Head and skin stay. Three colours for the whole outfit, so it looks chosen and not thrown together.
  const CHANCE = { hr: 1, ch: 1, lg: 1, sh: 1, ha: 0.45, he: 0.15, ea: 0.2, fa: 0.12, cc: 0.4, ca: 0.2, cp: 0.12, wa: 0.25 };
  const _pick = function(l) { return l[Math.floor(Math.random() * l.length)]; };
  function _colour(h, s, l) {
    const f = function(n) { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    return [f(0), f(8), f(4)];
  }
  function _random() {
    const ed = _editor();
    if (!ed) return;
    _note(ed);
    const h = Math.random();
    const scheme = [
      _colour(h, 0.55 + Math.random() * 0.4, 0.35 + Math.random() * 0.25),
      _pick([[25, 25, 28], [235, 235, 235], [90, 92, 100], [92, 62, 40], [30, 38, 66]]),
      _colour((h + _pick([0.08, 0.5, 0.42, 0.92])) % 1, 0.6, 0.5),
    ];
    const nearest = function(palette, rgb) {
      const list = (palette || []).filter(function(c) { return !c.isDisabled && c.partColor && c.partColor._isSelectable !== false; }).map(function(c) {
        const v = c.partColor.rgb, r = (v >> 16 & 255) - rgb[0], g = (v >> 8 & 255) - rgb[1], b = (v & 255) - rgb[2];
        return { id: c.partColor.id, d: r * r * 2 + g * g * 4 + b * b * 3 };
      }).sort(function(a, b) { return a.d - b.d; });
      return list.length ? _pick(list.slice(0, 3)).id : null;
    };
    const owned = new Set(ed.owned || []), out = [];
    ed.figure.getFigureString().split('.').forEach(function(p) { if (p.indexOf('hd-') === 0) out.push(p); });
    ed.models.forEach(function(m) {
      if (m.canSetGender) return;
      if (!m.categories) m.init();
      m.categories.forEach(function(cat, name) {
        const must = !cat._parts.some(function(p) { return p.isClear; });
        if (!must && Math.random() > (CHANCE[name] === undefined ? 0.2 : CHANCE[name])) return;
        const list = cat._parts.filter(function(p) {
          const s = p.partSet, key = s && s.type + '-' + s.id;
          return s && !p.isDisabled && s._isSelectable !== false && (!ed.paid || !ed.paid.has(key) || owned.has(key));
        });
        if (!list.length) return;
        const part = _pick(list), ids = [part.id], order = _pick([[0, 1], [1, 0], [0, 2], [1, 2]]);
        for (let i = 0; i < Math.min(2, Math.max(1, part.maxColorIndex)); i++) {
          const id = nearest(cat._palettes[i], name === 'hr' ? _pick([[30, 24, 20], [92, 58, 32], [214, 170, 90], scheme[0]]) : scheme[order[i]]);
          if (id !== null) ids.push(id);
        }
        out.push(name + '-' + ids.join('-'));
      });
    });
    _apply({ figure: out.join('.'), gender: ed.figure.gender }, ed);
    _note(_editor() || ed);
  }

  // ── Buttons and colour squares ────────────────────────────────────────────────────
  const _svg = function(d) { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; };
  const BUTTONS = [
    ['undo', 'Ongedaan maken (Ctrl+Z)', '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>', function() { _go(_pos - 1); }],
    ['redo', 'Opnieuw (Ctrl+Y)', '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 000 12h3"/>', function() { _go(_pos + 1); }],
    ['dice', 'Willekeurige outfit (gezicht blijft)', '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01" stroke-width="3"/>', _random],
    ['start', 'Terug naar de look van bij het openen', '<path d="M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.7L3 8"/><path d="M3 3v5h5"/>', function() { _go(0); }],
  ];
  let _bar = null;
  function _paint() {
    if (!_bar) return;
    const off = { undo: _pos <= 0, redo: _pos >= _hist.length - 1, start: _pos <= 0 };
    _bar.childNodes.forEach(function(b) { b.disabled = !!off[b.dataset.act]; });
  }
  function _makeBar() {
    _bar = document.createElement('div');
    _bar.className = 'ghk-omk-bar';
    BUTTONS.forEach(function(d) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-secondary btn-sm'; b.title = d[1]; b.dataset.act = d[0];
      b.innerHTML = _svg(d[2]);
      b.addEventListener('click', d[3]);
      _bar.appendChild(b);
    });
  }
  function _size(win) {
    const w = win.offsetWidth / 620, h = win.offsetHeight / 440;
    const s = Math.max(1, Math.min(2, 1 + ((w + h) / 2 - 1) * 0.8));
    win.style.setProperty('--ghk-omk-w', Math.round(30 * s) + 'px');
    win.style.setProperty('--ghk-omk-h', Math.round(25 * s) + 'px');
    win.style.setProperty('--ghk-omk-max', Math.round(145 * s) + 'px');
  }
  const _sizer = new ResizeObserver(function(l) { l.forEach(function(e) { _size(e.target); }); });

  let _win = null;
  function _tick() {
    const win = document.querySelector('.nitro-avatar-editor');
    if (!win) {
      if (_open) { _open = false; _ahead++; _win = null; _hist = []; _pos = -1; _models = null; _sizer.disconnect(); }
      return;
    }
    if (win !== _win) { _sizer.disconnect(); _win = win; _hist = []; _pos = -1; _sizer.observe(win); _size(win); }
    _open = true;
    const box = win.querySelector('.avatar-editor-actions');
    if (box) {
      if (!_bar) _makeBar();
      if (_bar.parentNode !== box) { box.insertBefore(_bar, box.firstChild); _paint(); }
    }
    const ed = _editor();
    if (!ed) return;
    _lightFaces(ed);
    if (ed.models !== _models) { _models = ed.models; _fetchAhead(ed.models); }
    _note(ed);
  }

  document.addEventListener('keydown', function(e) {
    if (!_win || !(e.ctrlKey || e.metaKey) || e.altKey || !_win.matches(':hover')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.value) return;
    const k = e.key.toLowerCase(), to = k === 'z' && !e.shiftKey ? _pos - 1 : k === 'y' || k === 'z' ? _pos + 1 : null;
    if (to === null) return;
    e.preventDefault(); e.stopPropagation();
    _go(to);
  }, true);

  function init() {
    const css = document.createElement('style');
    css.textContent =
      '.nitro-avatar-editor .avatar-editor-undo-group{display:none!important}' +
      '.ghk-omk-bar{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;width:100%}' +
      '.ghk-omk-bar .btn{display:flex;align-items:center;justify-content:center;padding:2px 0!important}' +
      '.ghk-omk-bar .btn:disabled{opacity:.4}' +
      '.nitro-avatar-editor .avatar-editor-model-grid{grid-template-rows:minmax(0,1fr) clamp(90px,36px + 15%,var(--ghk-omk-max,145px))!important}' +
      '.nitro-avatar-editor .avatar-editor-palette-grid .avatar-editor-palette-colors{grid-template-columns:repeat(auto-fill,minmax(var(--ghk-omk-w,30px),1fr))!important}' +
      '.nitro-avatar-editor .avatar-editor-palette-grid .layout-grid-item{width:var(--ghk-omk-w,30px)!important;min-width:var(--ghk-omk-w,30px)!important;max-width:var(--ghk-omk-w,30px)!important;height:var(--ghk-omk-h,25px)!important;min-height:var(--ghk-omk-h,25px)!important;max-height:var(--ghk-omk-h,25px)!important}';
    document.head.appendChild(css);
    setInterval(_tick, 200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

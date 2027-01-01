(function () {
  if (window.__ghk_uit && window.__ghk_uit('datalog')) return; // hidden in the menu = off
  // Clothing Logger — background, no panel. After the hotel loads, reads every clothing set
  // (hr/ha/ch/lg/…) from the figuredata Gheloo's headless Nitro engine already loaded, renders
  // the ones furnis.databin.uk doesn't have a picture of yet, and uploads them there
  // (architect API POST /clothing → /var/www/furnis/assets/clothing/<type>/<id>.png + index.json).
  // The "Kleding" tab on furnis.databin.uk shows the result.
  //
  // Nothing goes to the game server: this only reads local figuredata and renders locally.
  // Runs once per page load, top frame only, one tab at a time (localStorage lock).
  if (window.top !== window) return;

  var API = 'https://furnis.databin.uk/api/architect';
  var TYPES = ['hd', 'hr', 'ha', 'he', 'ea', 'fa', 'ch', 'cc', 'ca', 'cp', 'wa', 'lg', 'sh'];
  // Render version: bump to re-render everything already on the site (the index keeps the
  // rv each picture was made with). 2 = part on its own (wardrobe-icon style), transparent
  // border trimmed, blank renders reported as "no picture" instead of a bald mannequin.
  // 3 = rendered without gender (no default head/body added), + asset-only parts via fake
  // sets and avatar effects.
  var RV = 3;
  var FX_RV = 5;   // 5 = avatar + effect sprites composited like in a room
  var DI_RV = 1;   // drinks / hand items (t 'di'), avatar holding the item
  var TEXTS_URL = 'https://images.leet.city/leet-asset-bundles/gamedata/leet_texts.json';
  var BASE = { M: 'hd-180-1', F: 'hd-600-1' };   // fallback body when the part alone draws nothing
  var PAD = 2;
  var BATCH = 20;
  var START_DELAY_MS = 20000;                     // let the game settle first
  var RETRY_FAILED_MS = 24 * 3600 * 1000;
  var LOCK_KEY = '__gh_clothingLock', FAIL_KEY = '__gh_clothingFailed';

  function log() { var a = [].slice.call(arguments); a.unshift('[ClothingLogger]'); console.log.apply(console, a); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  // Nitro collections differ per build: Map, AdvancedMap (getValues), {_array}, array or object.
  function list(c) {
    if (!c) return [];
    if (c instanceof Map) return Array.from(c.values());
    if (typeof c.getValues === 'function') return Array.from(c.getValues());
    if (Array.isArray(c._array)) return c._array;
    if (Array.isArray(c)) return c;
    return Object.values(c);
  }
  function val(o, k) { return typeof o[k] === 'function' ? o[k]() : o[k]; }

  function takeLock() {
    var l = lsGet(LOCK_KEY, null);
    if (l && Date.now() - l.t < 120000 && l.id !== _tabId) return false;
    lsSet(LOCK_KEY, { id: _tabId, t: Date.now() });
    return true;
  }
  var _tabId = Math.random().toString(36).slice(2);

  async function engine() {
    await new Promise(function (ok, err) { window.__rv_ensureLoaded(ok, err); });
    var nitro = await window.__rv_getEngine();
    for (var t = 0; !(nitro.avatar && nitro.avatar.isReady) && t < 200; t++) await sleep(150);
    if (!nitro.avatar || !nitro.avatar.isReady) throw new Error('avatar renderer never became ready');
    return nitro;
  }

  // The raw figuredata JSON — the same file the game client loads (renderer-config.json →
  // avatar.figuredata.url). Has every set type (not just the 13 known ones), palettes with
  // hex codes / club / selectable, and per-part colour layers.
  var CONFIG_URL = 'https://images.leet.city/leet-asset-bundles/config/renderer-config.json';
  function resolveConf(conf, s, depth) {
    return String(s).replace(/\$\{([^}]+)\}/g, function (m, k) {
      return depth < 5 && conf[k] != null ? resolveConf(conf, conf[k], depth + 1) : m;
    });
  }
  async function loadRaw() {
    var conf = await fetch(CONFIG_URL, { cache: 'no-cache' }).then(function (r) { return r.json(); });
    var url = resolveConf(conf, conf['avatar.figuredata.url'] || '', 0);
    if (!/^https?:\/\//.test(url)) throw new Error('figuredata url onbekend: ' + url);
    var raw = await fetch(url, { cache: 'no-cache' }).then(function (r) { return r.json(); });
    if (!raw || !Array.isArray(raw.setTypes)) throw new Error('figuredata zonder setTypes');
    return { url: url, raw: raw, conf: conf };
  }
  async function loadConfJson(conf, key) {
    var url = resolveConf(conf, conf[key] || '', 0);
    if (!/^https?:\/\//.test(url)) throw new Error(key + ' onbekend');
    var json = await fetch(url, { cache: 'no-cache' }).then(function (r) { return r.json(); });
    return { url: url, json: json };
  }
  function hashStr(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return s.length + ':' + h; }

  // Everything the client can draw: figuremap parts no figuredata set references ("asset
  // only" — graphics exist, no wearable set) + every avatar effect from the effectmap.
  // Raw copies of all three maps go to assets/clothing/*.json on the VM.
  async function logMaps(r0, sets) {
    var fm = null, em = null;
    try { fm = await loadConfJson(r0.conf, 'avatar.figuremap.url'); _fm = fm.json; } catch (e) { log('figuremap niet gelezen:', e.message); }
    try { em = await loadConfJson(r0.conf, 'avatar.effectmap.url'); } catch (e) { log('effectmap niet gelezen:', e.message); }
    var files = { figuredata: r0.raw, figuremap: fm && fm.json, effectmap: em && em.json };
    for (var name in files) {
      if (!files[name]) continue;
      var txt = JSON.stringify(files[name]), h = hashStr(txt);
      if (lsGet('__gh_clothingFile_' + name, '') === h) continue;
      var res = await fetch(API + '/clothing-file?name=' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: txt });
      if (res.ok) { lsSet('__gh_clothingFile_' + name, h); log(name + ' gekopieerd naar de VM (' + Math.round(txt.length / 1024) + ' KB)'); }
    }

    var rows = [];
    var setKeys = {}, used = {};
    sets.forEach(function (s) { setKeys[s.t + '-' + s.id] = 1; });
    r0.raw.setTypes.forEach(function (st) {
      (st.sets || []).forEach(function (s) { (s.parts || []).forEach(function (p) { used[p.type + '-' + p.id] = 1; }); });
    });
    var setTypes = {};
    r0.raw.setTypes.forEach(function (st) { setTypes[st.type] = 1; });
    var orphans = 0, clashes = 0, libs = {};
    ((fm && fm.json && fm.json.libraries) || []).forEach(function (lib) {
      (lib.parts || []).forEach(function (p) {
        var k = p.type + '-' + p.id;
        if (used[k] || !setTypes[p.type]) return;          // referenced, or a sub-part type (ls/rs/bd/…)
        if (setKeys[k]) { clashes++; return; }             // id taken by an unrelated set of the same type
        if (libs[k]) return;
        libs[k] = lib.id;
        rows.push({ t: p.type, id: parseInt(p.id, 10), ao: true, lib: String(lib.id).slice(0, 100) });
        orphans++;
      });
    });
    var fx = ((em && em.json && em.json.effects) || []).map(function (e) {
      return { t: 'fx', id: parseInt(e.id, 10), lib: String(e.lib || '').slice(0, 100), g: 'U' };
    }).filter(function (r) { return r.id >= 0; });
    log('figuremap: ' + ((fm && fm.json && fm.json.libraries) || []).length + ' bibliotheken, ' + orphans + ' parts zonder set'
      + (clashes ? ' (+' + clashes + ' met bezet id)' : '') + ' · effectmap: ' + fx.length + ' effecten');
    rows = rows.concat(fx);
    var h2 = hashStr(JSON.stringify(rows));
    if (lsGet('__gh_clothingMapRows', '') === h2) return;
    for (var i = 0; i < rows.length; i += 200) { await upload(rows.slice(i, i + 200)); await sleep(200); }
    lsSet('__gh_clothingMapRows', h2);
    log('asset/effect-rijen geüpload: ' + rows.length);
  }
  function collectRaw(raw) {
    var pals = {};
    (raw.palettes || []).forEach(function (p) { pals[p.id] = p.colors || []; });
    var out = [], types = {}, palettes = {};
    raw.setTypes.forEach(function (st) {
      var t = String(st.type || '');
      if (!/^[a-z]{2}$/.test(t)) return;
      types[t] = st.paletteId;
      var cols = pals[st.paletteId] || [];
      palettes[st.paletteId] = cols.map(function (c) {
        return { id: c.id, hex: String(c.hexCode || '').replace('#', ''), club: c.club | 0, sel: c.selectable !== false };
      });
      var first = cols.filter(function (c) { return c.selectable !== false; })[0] || cols[0];
      (st.sets || []).forEach(function (s) {
        var nc = 0;
        (s.parts || []).forEach(function (p) { if (p.colorable && (p.colorindex | 0) > nc) nc = p.colorindex | 0; });
        out.push({
          t: t, id: s.id, g: String(s.gender || 'U').toUpperCase(), color: first ? first.id : 0,
          club: s.club | 0, sel: s.selectable !== false, sell: !!s.sellable, col: !!s.colorable,
          nc: nc, pal: st.paletteId | 0,
        });
      });
    });
    return { sets: out, palettes: palettes, types: types };
  }

  function collect(fd) {
    var out = [];
    TYPES.forEach(function (t) {
      var st = fd.getSetType(t);
      if (!st) return;
      var color = 0;
      try {
        var pal = fd.getPalette(val(st, 'paletteID'));
        var cols = list(pal && val(pal, 'colors')).filter(function (c) { return val(c, 'isSelectable') !== false; });
        if (cols[0]) color = val(cols[0], 'id');
      } catch (e) {}
      list(val(st, 'partSets')).forEach(function (s) {
        var g = String(val(s, 'gender') || 'U').toUpperCase();
        out.push({
          t: t, id: val(s, 'id'), g: g, color: color,
          club: val(s, 'clubLevel') | 0,
          sel: val(s, 'isSelectable') !== false,
          sell: !!val(s, 'isSellable'),
          col: !!val(s, 'isColorable'),
        });
      });
    });
    return out;
  }

  // Crops the transparent border off a rendered data URL. Returns null when nothing visible
  // was drawn. `ref` (optional) = the bare-body render: a result pixel-identical to it means
  // the part itself didn't draw anything.
  function loadImg(src) {
    return new Promise(function (ok, err) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = err; i.src = src; });
  }
  async function trim(src, refSrc) {
    var img = await loadImg(src);
    var c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    var g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    var d = g.getImageData(0, 0, c.width, c.height).data;
    if (refSrc) {
      var ref = await loadImg(refSrc);
      if (ref.width === img.width && ref.height === img.height) {
        var rc = document.createElement('canvas'); rc.width = ref.width; rc.height = ref.height;
        var rg = rc.getContext('2d'); rg.drawImage(ref, 0, 0);
        var rd = rg.getImageData(0, 0, rc.width, rc.height).data, same = true;
        for (var j = 0; j < d.length; j++) if (d[j] !== rd[j]) { same = false; break; }
        if (same) return null;
      }
    }
    var x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (var y = 0; y < c.height; y++) for (var x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return null;
    var w = x1 - x0 + 1 + PAD * 2, h = y1 - y0 + 1 + PAD * 2;
    var o = document.createElement('canvas'); o.width = w; o.height = h;
    o.getContext('2d').drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, PAD, PAD, x1 - x0 + 1, y1 - y0 + 1);
    return o.toDataURL('image/png');
  }
  // Own render path on the headless engine (not avatar-img.js): gender null skips Nitro's
  // validateAvatarFigure, which otherwise silently adds a default head/body to "part alone"
  // renders; `effect` renders the avatar with that avatar effect (AvatarAction.EFFECT 'fx').
  // Rejects on a render error/time-out (→ retried later, old picture kept).
  var _nitro = null;
  // Effect sprites (lights, icons, …) are separate room sprites in the game, not part of the
  // avatar image — same maths as AvatarVisualization, drawn straight from the spritesheet.
  function spritesToDataUrl(img, dir) {
    var scale = 64, items = [];
    (img.getSprites() || []).forEach(function (sd) {
      if (!sd || sd.id === 'avatar') return;
      var ld = img.getLayerData(sd);
      var frame = 0, ox = sd.getDirectionOffsetX(dir), oy = sd.getDirectionOffsetY(dir), dd = sd.hasDirections ? dir : 0;
      if (ld) { frame = ld.animationFrame; ox += ld.dx; oy += ld.dy; dd += ld.dd; }
      dd = ((dd % 8) + 8) % 8;
      var a = img.getAsset(img.getScale() + '_' + sd.member + '_' + dd + '_' + frame);
      if (!a || !a.texture) return;
      var tex = a.texture, src = tex.baseTexture && tex.baseTexture.resource && tex.baseTexture.resource.source;
      if (!src || !tex.frame) return;
      items.push({ src: src, f: tex.frame, x: a.offsetX - scale / 2 + ox, y: a.offsetY + oy, flip: !!a.flipH });
    });
    if (!items.length) return null;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    items.forEach(function (it) { x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y); x1 = Math.max(x1, it.x + it.f.width); y1 = Math.max(y1, it.y + it.f.height); });
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(x1 - x0)); c.height = Math.max(1, Math.ceil(y1 - y0));
    var g = c.getContext('2d');
    items.forEach(function (it) {
      var dx = it.x - x0, dy = it.y - y0;
      g.save();
      if (it.flip) { g.translate(dx + it.f.width, dy); g.scale(-1, 1); dx = 0; dy = 0; }
      try { g.drawImage(it.src, it.f.x, it.f.y, it.f.width, it.f.height, dx, dy, it.f.width, it.f.height); } catch (e) {}
      g.restore();
    });
    return c.toDataURL('image/png');
  }

  function renderRaw(figure, gender, effect, spritesOut, carry) {
    var nitro = _nitro;
    return new Promise(function (resolve, reject) {
      var settled = false;
      function crop() {
        var img = nitro.avatar.createAvatarImage(figure, 'h', gender);
        if (!img) throw new Error('avatar renderer unavailable');
        try {
          if (effect != null || carry != null) {
            img.initActionAppends();
            img.appendAction('posture', 'std');
            if (effect != null) img.appendAction('fx', String(effect));
            if (carry != null) img.appendAction('cri', String(carry));
            img.endActionAppends();
          }
          img.setDirection('full', 2);
          var out = img.getCroppedImage('full');
          if (spritesOut && effect != null) { try { spritesOut.src = spritesToDataUrl(img, 2); } catch (e) { spritesOut.err = e && e.message; } }
          if (out && out.src) return out.src;
          throw new Error('renderer returned an empty image');
        } finally { try { img.dispose(); } catch (_) {} }
      }
      function done() {
        if (settled) return;
        settled = true;
        try { resolve(crop()); } catch (e) { reject(e); }
      }
      var listener = { disposed: false, dispose: function () { this.disposed = true; }, resetFigure: function () { done(); } };
      var probe = nitro.avatar.createAvatarImage(figure, 'h', gender, listener);
      var ready = probe && !probe.isPlaceholder();
      if (probe) { try { probe.dispose(); } catch (_) {} }
      if (ready) { done(); return; }
      setTimeout(function () { if (!settled) { settled = true; reject(new Error('avatar parts download timed out')); } }, 15000);
    });
  }
  function render(fig, gender) { return renderRaw(fig, gender, null); }

  // Effect libraries download separately from figure parts.
  function ensureEffect(id) {
    var em = _nitro.avatar._effectAssetDownloadManager;
    if (!em || em.isAvatarEffectReady(id)) return Promise.resolve();
    return new Promise(function (resolve) {
      var t = setTimeout(resolve, 15000);
      em.downloadAvatarEffect(id, { disposed: false, resetEffect: function () { clearTimeout(t); resolve(); } });
    });
  }
  var FX_BASE = 'hd-180-1.hr-100-40.ch-210-66.lg-270-82.sh-290-80';
  var _fxBare = null;
  // Avatar + effect sprites in one picture, placed like AvatarVisualization does in a room
  // (avatar lifted by its layer dy, sprites sorted by z, ADD-ink lights black -> transparent).
  // Returns null when the effect changes nothing visible.
  var _fxBareUrl = null;
  async function effectComposite(id, dir) {
    dir = dir == null ? 2 : dir;
    await ensureEffect(id);
    var n = _nitro, ex = n._application.renderer.extract, scale = 64;
    function mk() {
      var i = n.avatar.createAvatarImage(FX_BASE, 'h', 'M');
      i.initActionAppends(); i.appendAction('posture', 'std'); i.appendAction('fx', String(id)); i.endActionAppends();
      i.setDirection('full', dir); return i;
    }
    var w = mk(); w.getImage('full', false); w.dispose(); await sleep(400);
    var i = mk();
    try {
      var av = ex.canvas(i.getImage('full', false)), co = i.getCanvasOffsets() || [];
      var items = [{ c: av, sx: 0, sy: 0, w: av.width, h: av.height, x: (-scale / 2 + (co[0] || 0)) - (av.width - scale) / 2, y: -av.height + scale / 4 + (co[1] || 0), z: 0 }];
      (i.getSprites() || []).forEach(function (sd) {
        if (!sd) return;
        var ld = i.getLayerData(sd);
        if (sd.id === 'avatar') { if (ld) { items[0].x += ld.dx; items[0].y += ld.dy; } return; }
        var fr = 0, ox = sd.getDirectionOffsetX(dir), oy = sd.getDirectionOffsetY(dir), dd = sd.hasDirections ? dir : 0;
        var dz = sd.getDirectionOffsetZ ? sd.getDirectionOffsetZ(dir) : 0;
        if (ld) { fr = ld.animationFrame; ox += ld.dx; oy += ld.dy; dd += ld.dd; }
        dd = ((dd % 8) + 8) % 8;
        var a = i.getAsset(i.getScale() + '_' + sd.member + '_' + dd + '_' + fr);
        if (!a || !a.texture) return;
        var tx = a.texture, src = tx.baseTexture && tx.baseTexture.resource && tx.baseTexture.resource.source;
        if (!src || !tx.frame) return;
        var cs = src, sx = tx.frame.x, sy = tx.frame.y, fw = tx.frame.width, fh = tx.frame.height;
        if (sd.ink === 33) {   // ADD: brightness becomes alpha, so lights don't draw black boxes
          var q = document.createElement('canvas'); q.width = fw; q.height = fh;
          var qg = q.getContext('2d'); qg.drawImage(src, sx, sy, fw, fh, 0, 0, fw, fh);
          var d = qg.getImageData(0, 0, fw, fh), b = d.data;
          for (var m = 0; m < b.length; m += 4) {
            var l = Math.max(b[m], b[m + 1], b[m + 2]);
            if (l) { b[m] = b[m] * 255 / l; b[m + 1] = b[m + 1] * 255 / l; b[m + 2] = b[m + 2] * 255 / l; }
            b[m + 3] = b[m + 3] * l / 255;
          }
          qg.putImageData(d, 0, 0); cs = q; sx = 0; sy = 0;
        }
        items.push({ c: cs, sx: sx, sy: sy, w: fw, h: fh, x: a.offsetX - scale / 2 + ox, y: a.offsetY + oy, z: dz, flip: !!a.flipH });
      });
      if (items.length === 1) {
        if (!_fxBareUrl) { var bi = n.avatar.createAvatarImage(FX_BASE, 'h', 'M'); bi.setDirection('full', dir); _fxBareUrl = ex.canvas(bi.getImage('full', false)).toDataURL(); bi.dispose(); }
        if (av.toDataURL() === _fxBareUrl) return null;
      }
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      items.forEach(function (t) { x0 = Math.min(x0, t.x); y0 = Math.min(y0, t.y); x1 = Math.max(x1, t.x + t.w); y1 = Math.max(y1, t.y + t.h); });
      var P = 4, c = document.createElement('canvas');
      c.width = Math.ceil(x1 - x0) + 2 * P; c.height = Math.ceil(y1 - y0) + 2 * P;
      var g = c.getContext('2d');
      items.sort(function (p, q2) { return q2.z - p.z; });   // higher z = further back
      items.forEach(function (t) {
        var dx = t.x - x0 + P, dy = t.y - y0 + P;
        g.save();
        if (t.flip) { g.translate(dx + t.w, dy); g.scale(-1, 1); dx = 0; dy = 0; }
        try { g.drawImage(t.c, t.sx, t.sy, t.w, t.h, dx, dy, t.w, t.h); } catch (e) {}
        g.restore();
      });
      return c.toDataURL('image/png');
    } finally { try { i.dispose(); } catch (_) {} }
  }

  async function effectPicture(id) {
    try { return await effectComposite(id); } catch (e) { log('effect ' + id + ' composiet mislukt, oude weg:', e && e.message); }
    await ensureEffect(id);
    if (!_fxBare) { _fxBare = renderRaw(FX_BASE, 'M', null); _fxBare.catch(function () { _fxBare = null; }); }
    var bare = await _fxBare;
    var sp = {};
    var withFx = await renderRaw(FX_BASE, 'M', id, sp);
    // Effect sprites first (what the effect itself looks like); otherwise the avatar change
    // (effects that swap body parts, e.g. ghost). Both empty → nothing visible → null.
    var spr = sp.src ? await trim(sp.src).catch(function () { return null; }) : null;
    return spr || trim(withFx, bare);
  }

  var _bareCache = {};
  // Part alone first; when that's blank, the part on a bare body (minus the bare body itself).
  async function picture(s) {
    var gender = s.g === 'F' ? 'F' : 'M';
    var part = s.t + '-' + s.id + '-' + s.color + (s.nc > 1 ? '-' + s.color : '');
    var out = await trim(await render(part, null));
    if (out || s.t === 'hd') return out;
    if (!_bareCache[gender]) {
      _bareCache[gender] = render(BASE[gender], gender);
      _bareCache[gender].catch(function () { delete _bareCache[gender]; });
    }
    var bare = await _bareCache[gender];
    return trim(await render(BASE[gender] + '.' + part, gender), bare);
  }

  // Retries (API restart → short 502 window): 3 s, 10 s, 30 s.
  async function upload(rows) {
    if (!rows.length) return { ok: true, saved: 0 };
    var waits = [3000, 10000, 30000], lastErr = null;
    for (var a = 0; a <= waits.length; a++) {
      try {
        var res = await fetch(API + '/clothing', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rows),
        });
        if (res.ok) return res.json();
        lastErr = new Error('upload HTTP ' + res.status);
      } catch (e) { lastErr = e; }
      if (a < waits.length) { log('upload mislukt (' + lastErr.message + '), opnieuw over ' + waits[a] / 1000 + ' s'); await sleep(waits[a]); }
    }
    throw lastErr;
  }

  // ── Extras: parts with graphics but no figuredata set, and avatar effects ──────────
  var _fm = null, _rawC = null;
  async function renderExtras(failed) {
    if (!_fm || !_rawC) { log('extras overgeslagen (geen figuremap/figuredata)'); return; }
    var meta = await fetch(API + '/clothing-meta', { cache: 'no-cache' }).then(function (r) { return r.json(); });
    var now = Date.now();
    var recent = function (k) { return failed[k] && now - failed[k] < RETRY_FAILED_MS; };
    // figuremap: part "type-id" → all parts of the same id in that library (hat + its sub-layers)
    var libParts = {};
    (_fm.libraries || []).forEach(function (lib) {
      (lib.parts || []).forEach(function (p) {
        var k = p.type + '-' + p.id;
        if (libParts[k]) return;
        libParts[k] = (lib.parts || []).filter(function (q) { return String(q.id) === String(p.id); });
      });
    });
    var firstColor = {};
    Object.keys(_rawC.types).forEach(function (t) {
      var cols = _rawC.palettes[_rawC.types[t]] || [];
      var f = cols.filter(function (c) { return c.sel; })[0] || cols[0];
      firstColor[t] = f ? f.id : 0;
    });

    var targets = meta.filter(function (m) {
      var k = m.t + '-' + m.id;
      return m.t !== 'fx' && (m.ao || m.nf) && libParts[k] && (m.rv || 0) < RV && !recent(k);
    });
    if (targets.length) {
      // Fake, non-selectable sets — only in Gheloo's headless renderer, never sent anywhere.
      var byType = {};
      targets.forEach(function (m) {
        (byType[m.t] = byType[m.t] || []).push({
          id: m.id, gender: 'U', club: 0, colorable: true, selectable: false, preselectable: false, sellable: false,
          parts: libParts[m.t + '-' + m.id].map(function (p, i) { return { id: p.id, type: p.type, colorable: true, index: i, colorindex: 1 }; }),
          hiddenLayers: [],
        });
      });
      var fd = _nitro.avatar.structure.figureData;
      fd.appendJSON({ palettes: [], setTypes: Object.keys(byType).map(function (t) { return { type: t, paletteId: _rawC.types[t] || 1, sets: byType[t] }; }) });
      log('extras: ' + targets.length + ' parts zonder set renderen');
      var batch = [];
      for (var i = 0; i < targets.length; i++) {
        var m = targets[i], k = m.t + '-' + m.id;
        try {
          var png = await picture({ t: m.t, id: m.id, g: 'U', color: firstColor[m.t] || 0, nc: 1 });
          if (png) delete failed[k]; else failed[k] = Date.now();
          batch.push({ t: m.t, id: m.id, png: png || '', rv: RV });
        } catch (e) { failed[k] = Date.now(); }
        if (batch.length >= BATCH || i === targets.length - 1) { await upload(batch); batch = []; lsSet(FAIL_KEY, failed); }
      }
    }

    if (lsGet('__gh_clothingFxRv', 0) !== FX_RV) {
      Object.keys(failed).forEach(function (k) { if (k.indexOf('fx-') === 0) delete failed[k]; });
      lsSet('__gh_clothingFxRv', FX_RV);
    }
    await logDrinks(meta, failed, recent);
    var fx = meta.filter(function (m) { return m.t === 'fx' && (m.rv || 0) < FX_RV && !recent('fx-' + m.id); });
    if (fx.length) {
      log('extras: ' + fx.length + ' effecten renderen');
      var fb = [], okN = 0;
      for (var j = 0; j < fx.length; j++) {
        var e = fx[j], ek = 'fx-' + e.id;
        try {
          var fpng = await effectPicture(e.id);
          if (fpng) { okN++; delete failed[ek]; } else failed[ek] = Date.now();
          fb.push({ t: 'fx', id: e.id, png: fpng || '', rv: FX_RV });
        } catch (err) { failed[ek] = Date.now(); }
        if (fb.length >= BATCH || j === fx.length - 1) { await upload(fb); fb = []; lsSet(FAIL_KEY, failed); log('effecten: ' + (j + 1) + '/' + fx.length); }
      }
      log('effecten klaar: ' + okN + ' met foto');
    }
  }

  // Drinks / hand items: every ri/li part id in the figuremap (hh_human_item …), name from
  // leet_texts (handitem<id>), picture = default avatar carrying it.
  async function logDrinks(meta, failed, recent) {
    var ids = {};
    (_fm.libraries || []).forEach(function (lib) {
      (lib.parts || []).forEach(function (p) {
        if ((p.type === 'ri' || p.type === 'li') && p.id != null && !isNaN(parseInt(p.id, 10))) ids[parseInt(p.id, 10)] = 1;
      });
    });
    var list = Object.keys(ids).map(Number).sort(function (a, b) { return a - b; });
    if (!list.length) return;
    var texts = {};
    try { texts = await fetch(TEXTS_URL, { cache: 'no-cache' }).then(function (r) { return r.json(); }); } catch (e) {}
    var have = {};
    meta.forEach(function (m) { if (m.t === 'di') have[m.id] = m; });
    var rows = list.filter(function (id) {
      var m = have[id], n = String(texts['handitem' + id] || '').slice(0, 60);
      return !m || (m.n || '') !== n;
    }).map(function (id) { return { t: 'di', id: id, g: 'U', n: String(texts['handitem' + id] || '').slice(0, 60) }; });
    for (var i = 0; i < rows.length; i += 200) await upload(rows.slice(i, i + 200));
    var todo = list.filter(function (id) { return !(have[id] && (have[id].rv || 0) >= DI_RV) && !recent('di-' + id); });
    if (!todo.length) return;
    log('drinks: ' + list.length + ' bekend, ' + todo.length + ' renderen');
    var batch = [];
    for (var j = 0; j < todo.length; j++) {
      var id = todo[j], k = 'di-' + id;
      try {
        await renderRaw(FX_BASE, 'M', null, null, null);
        var png = await trim(await renderRaw(FX_BASE, 'M', null, null, id));
        if (png) delete failed[k]; else failed[k] = Date.now();
        batch.push({ t: 'di', id: id, png: png || '', rv: DI_RV });
      } catch (e) { failed[k] = Date.now(); }
      if (batch.length >= BATCH || j === todo.length - 1) { await upload(batch); batch = []; lsSet(FAIL_KEY, failed); }
    }
    log('drinks klaar');
  }

  async function run() {
    if (!takeLock()) { log('andere tab is al bezig — overgeslagen'); return; }
    var lockTimer = setInterval(function () { lsSet(LOCK_KEY, { id: _tabId, t: Date.now() }); }, 30000);
    try {
      var nitro = await engine();
      _nitro = nitro;
      var fdSets = collect(nitro.avatar.structure.figureData);
      var sets = fdSets;
      try {
        var r0 = await loadRaw();
        var c = collectRaw(r0.raw);
        _rawC = c;
        log('figuredata ' + r0.url + ': ' + c.sets.length + ' sets in ' + Object.keys(c.types).length + ' types (' + Object.keys(c.types).join(',') + '), renderer kent er ' + fdSets.length);
        sets = c.sets;
        // Palettes for the site's colour picker — only when they changed since the last upload.
        var palJson = JSON.stringify({ palettes: c.palettes, types: c.types });
        var palHash = palJson.length + ':' + palJson.split('').reduce(function (h, ch) { return (h * 31 + ch.charCodeAt(0)) | 0; }, 0);
        if (lsGet('__gh_clothingPalHash', '') !== palHash) {
          var pr = await fetch(API + '/clothing-palettes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: palJson });
          if (pr.ok) { lsSet('__gh_clothingPalHash', palHash); log('paletten geüpload: ' + Object.keys(c.palettes).length); }
        }
        // Meta sync (no pictures): new fields / changed flags for sets already on the site.
        // API copy of index.json — the static file has no CORS header for leet.city.
        var stored = await fetch(API + '/clothing-meta', { cache: 'no-cache' })
          .then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
        var byKey = {};
        stored.forEach(function (m) { byKey[m.t + '-' + m.id] = m; });
        var metaRows = sets.filter(function (s) {
          var m = byKey[s.t + '-' + s.id];
          return !m || m.g !== s.g || m.club !== s.club || m.sel !== s.sel || m.sell !== s.sell || m.col !== s.col
            || m.nc !== s.nc || m.pal !== s.pal || m.nf || m.ao;
        }).map(function (s) {
          return { t: s.t, id: s.id, g: s.g, club: s.club, sel: s.sel, sell: s.sell, col: s.col, nc: s.nc, pal: s.pal, nf: false, ao: false };
        });
        for (var mi = 0; mi < metaRows.length; mi += 200) { await upload(metaRows.slice(mi, mi + 200)); await sleep(200); }
        if (metaRows.length) log('meta bijgewerkt: ' + metaRows.length + ' sets');
        try { await logMaps(r0, sets); } catch (e) { log('figuremap/effectmap mislukt:', e && e.message); }
      } catch (e) {
        log('ruwe figuredata niet gelezen (' + (e && e.message) + ') — alleen renderer-data');
      }
      var idx = await fetch(API + '/clothing-index', { cache: 'no-cache' }).then(function (r) { return r.json(); });
      var rvs = idx.rv || {};
      var failed = lsGet(FAIL_KEY, {});
      if (lsGet('__gh_clothingFailedRv', 0) !== RV) { failed = {}; lsSet('__gh_clothingFailedRv', RV); }
      var now = Date.now();
      var todo = sets.filter(function (s) {
        var k = s.t + '-' + s.id;
        return (rvs[k] || 0) < RV && !(failed[k] && now - failed[k] < RETRY_FAILED_MS);
      });
      log(sets.length + ' sets in figuredata, ' + todo.length + ' te doen (render v' + RV + ')');
      if (!todo.length) { await renderExtras(failed); return; }

      var done = 0, batch = [];
      for (var i = 0; i < todo.length; i += 3) {
        // 3 at a time = avatar-img.js's own CONCURRENCY
        var chunk = todo.slice(i, i + 3);
        var results = await Promise.all(chunk.map(function (s) {
          return picture(s).then(function (png) { return { s: s, png: png }; }, function () { return { s: s, err: true }; });
        }));
        results.forEach(function (r) {
          var k = r.s.t + '-' + r.s.id;
          if (r.err) { failed[k] = Date.now(); return; }   // render error: keep old picture, retry later
          var ok = r.png && r.png.indexOf('data:image/png') === 0;
          if (!ok) failed[k] = Date.now(); else delete failed[k];
          // rv on a blank result tells the API to drop an older (bald-mannequin) picture.
          batch.push({ t: r.s.t, id: r.s.id, g: r.s.g, club: r.s.club, sel: r.s.sel, sell: r.s.sell, col: r.s.col,
            png: ok ? r.png : '', rv: RV });
        });
        if (batch.length >= BATCH || i + 3 >= todo.length) {
          await upload(batch);
          done += batch.length;
          batch = [];
          lsSet(FAIL_KEY, failed);
          if (done % 200 < BATCH) log(done + '/' + todo.length + ' geüpload');
          await sleep(250);
        }
      }
      log('klaar: ' + done + ' sets geüpload, ' + Object.keys(failed).length + ' zonder foto');
      await renderExtras(failed);
    } catch (e) {
      log('gestopt:', e && e.message);
    } finally {
      clearInterval(lockTimer);
      lsSet(LOCK_KEY, null);
    }
  }

  window.__gh_clothingLoggerRun = run;   // console: __gh_clothingLoggerRun()
  setTimeout(run, START_DELAY_MS);
})();

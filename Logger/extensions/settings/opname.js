// Opnemen: once turned on it keeps the last minutes of the game, like ShadowPlay. One key (F9) turns them into a video.
//  - It films the game itself, not the screen: the room as the hotel draws it, the chat balloons, and the windows of
//    the hotel painted from a copy without Gheloo (opname-scherm.js). Gheloo's windows are in none of these. What Gheloo draws inside the room (previews,
//    glow around furni, own aura's) is left out of the filmed picture and put back before you see it
//  - H.264 from the video card (WebCodecs), one group of pictures per second, each kept as a Blob so the
//    browser may put it on disk. Saving = putting the groups in an mp4, nothing is encoded again
//  - The video opens on a page of its own (blob:), made here and only in this browser: nothing is uploaded.
//    Cutting and downloading happens there
//  - A pause (other tab, hotel view) takes no time in the video
//  - F10 starts a normal recording and F10 again ends it: the same pictures, but nothing since the start is thrown away.
//    It also works while 'always recording' is off
(function() {
  if (window.__ghk_uit && window.__ghk_uit('opname')) return; // hidden in the menu = off
  if (window.__ghk_opname) return;
  const KEY = '__ghk_opname', SEC = 1e6, GAP = 0.7 * SEC;
  const LENGTHS = [30, 60, 120, 300, 600, 1200], HEIGHTS = [0, 1080, 720, 480], QUALITY = { laag: 0.05, normaal: 0.09, hoog: 0.16, max: 0.28 };
  const _set = { on: false, zelf: false, len: 1200, height: 720, fps: 30, q: 'normaal', chat: true, hud: true, sound: true, open: true, key: 'F9', recKey: 'F10' };
  try { Object.assign(_set, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  // Always recording costs frames, so it is off until you turn it on yourself (owner, 2026-12-29). Before 3.0.9 it was on
  // for everybody: an 'on' without 'zelf' is that old default and does not count.
  if (!_set.zelf) _set.on = false;
  if (_set.recKey === _set.key) _set.recKey = _set.key === 'F9' ? 'F10' : 'F9';
  let _rec = null;    // the normal recording: { at, bytes, later, ending }
  const live = function() { return _set.on && !window.__ghk_opnamePauze || !!_rec; }; // the pause: haperingen.js measures the fps without it, what was kept stays
  const keep = function() { try { localStorage.setItem(KEY, JSON.stringify(_set)); } catch (_) {} };
  const nowUs = function() { return Math.round(performance.now() * 1000); };

  // ── mp4 ── also runs on the cutting page, so it may use nothing from outside
  // o: { w, h, desc, adesc, chunks: [{ v: [[size, time, key]], vb, a: [[size, time]], ab }] }, times in µs from 0
  function mux(o) {
    const enc = new TextEncoder();
    const u = function(n, bytes) { const b = new Uint8Array(bytes); for (let i = bytes - 1; i >= 0; i--) { b[i] = n % 256; n = Math.floor(n / 256); } return b; };
    const u8 = function(n) { return u(n, 1); }, u16 = function(n) { return u(n, 2); }, u32 = function(n) { return u(n, 4); }, zero = function(n) { return new Uint8Array(n); };
    const join = function(list) { let n = 0; list.forEach(function(b) { n += b.length; }); const out = new Uint8Array(n); n = 0; list.forEach(function(b) { out.set(b, n); n += b.length; }); return out; };
    const box = function(name) { const body = join([].slice.call(arguments, 1)); return join([u32(body.length + 8), enc.encode(name), body]); };
    const table = function(rows) { const w = rows.length ? rows[0].length : 0, d = new DataView(new ArrayBuffer(4 + rows.length * w * 4)); d.setUint32(0, rows.length); rows.forEach(function(r, i) { r.forEach(function(x, k) { d.setUint32(4 + (i * w + k) * 4, x); }); }); return new Uint8Array(d.buffer); };
    const MATRIX = join([65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824].map(u32));
    const V = [], A = [], index = { v: [], a: [] };
    let bytes = 0;
    o.chunks.forEach(function(c) {
      c.vAt = bytes; c.v.forEach(function(s) { V.push(s); index.v.push([s[0], s[1], s[2] ? 1 : 0, bytes]); bytes += s[0]; });
      c.aAt = bytes; c.a.forEach(function(s) { A.push(s); index.a.push([s[0], s[1], bytes]); bytes += s[0]; });
    });
    const runs = function(deltas) { const out = []; deltas.forEach(function(d) { const l = out[out.length - 1]; if (l && l[1] === d) l[0]++; else out.push([1, d]); }); return out; };
    const at = function(us) { return Math.round(us * 0.09); }; // 90 000 per second
    const vd = V.map(function(s, i) { return i + 1 < V.length ? Math.max(1, at(V[i + 1][1]) - at(s[1])) : 0; });
    if (vd.length) vd[vd.length - 1] = vd.length > 1 ? Math.min(9000, vd[vd.length - 2]) : 3000;
    const vEnd = vd.reduce(function(x, y) { return x + y; }, 0), ms = Math.round(vEnd / 90);
    // Sound: packets of 1024 samples in a row, only stretched where there really is a hole
    const ad = [], a0 = A.length ? Math.max(0, A[0][1]) : 0;
    let pos = 0;
    A.forEach(function(s, i) {
      let d = 1024;
      if (i + 1 < A.length) { const want = Math.round((A[i + 1][1] - a0) * 0.048); if (want - pos - 1024 > 2400) d = want - pos; }
      ad.push(d); pos += d;
    });
    const stsc = function(k) { const out = []; let n = 0, last = -1; o.chunks.forEach(function(c) { const m = c[k].length; if (!m) return; n++; if (m !== last) out.push([n, m, 1]); last = m; }); return out; };
    const moov = function(base) {
      const stbl = function(entry, deltas, sizes, k, extra) {
        const offs = o.chunks.filter(function(c) { return c[k].length; }).map(function(c) { return [base + c[k + 'At']]; }), sz = table(sizes.map(function(s) { return [s[0]]; }));
        return box('stbl', box('stsd', zero(4), u32(1), entry), box('stts', zero(4), table(runs(deltas))), box('stsc', zero(4), table(stsc(k))), box('stsz', zero(8), sz), box('stco', zero(4), table(offs)), extra || zero(0));
      };
      const trak = function(id, w, h, scale, dur, type, head, st, edit) {
        return box('trak', box('tkhd', u32(3), zero(8), u32(id), zero(4), u32(ms), zero(8), zero(4), u16(type === 'soun' ? 256 : 0), zero(2), MATRIX, u32(w * 65536), u32(h * 65536)), edit || zero(0),
          box('mdia', box('mdhd', zero(12), u32(scale), u32(dur), u16(0x55c4), zero(2)), box('hdlr', zero(8), enc.encode(type), zero(12), enc.encode('Gheloo\0')),
            box('minf', head, box('dinf', box('dref', zero(4), u32(1), box('url ', u32(1)))), st)));
      };
      const keys = []; V.forEach(function(s, i) { if (s[2]) keys.push([i + 1]); });
      const avc1 = box('avc1', zero(6), u16(1), zero(16), u16(o.w), u16(o.h), u32(0x480000), u32(0x480000), zero(4), u16(1), zero(32), u16(24), u16(65535), box('avcC', o.desc),
        box('colr', enc.encode('nclx'), u16(1), u16(1), u16(1), u8(0)));
      const parts = [box('mvhd', zero(12), u32(1000), u32(ms), u32(65536), u16(256), zero(10), MATRIX, zero(24), u32(3)),
        trak(1, o.w, o.h, 90000, vEnd, 'vide', box('vmhd', u32(1), zero(8)), stbl(avc1, vd, V, 'v', box('stss', zero(4), table(keys))))];
      if (A.length && o.adesc) {
        const d = function(tag, body) { return join([u8(tag), u8(body.length), body]); };
        const esds = d(3, join([u16(2), u8(0), d(4, join([u8(0x40), u8(0x15), zero(3), u32(128000), u32(128000), d(5, o.adesc)])), d(6, u8(2))]));
        const mp4a = box('mp4a', zero(6), u16(1), zero(8), u16(2), u16(16), zero(4), u32(48000 * 65536), box('esds', zero(4), esds));
        const len = Math.round(pos / 48), wait = Math.round(a0 / 1000);
        const edit = wait > 5 ? box('edts', box('elst', zero(4), u32(2), u32(wait), u32(4294967295), u32(65536), u32(len), u32(0), u32(65536))) : null;
        parts.push(trak(2, 0, 0, 48000, pos, 'soun', box('smhd', zero(8)), stbl(mp4a, ad, A, 'a'), edit));
      }
      return box.apply(null, ['moov'].concat(parts));
    };
    const ftyp = box('ftyp', enc.encode('isom'), u32(512), enc.encode('isomiso2avc1mp41')), size = moov(0).length, base = ftyp.length + size + 8;
    const all = [ftyp, moov(base), u32(bytes + 8), enc.encode('mdat')];
    o.chunks.forEach(function(c) { if (c.v.length) all.push(c.vb); if (c.a.length) all.push(c.ab); });
    index.v.forEach(function(s) { s[3] += base; }); index.a.forEach(function(s) { s[2] += base; });
    return { blob: new Blob(all, { type: 'video/mp4' }), index: index, dur: vEnd / 90000 };
  }

  // ── The last minutes ──
  let _segs = [];     // { w, h, desc, gops: [{ v, a, vp, ap, vb, ab }] }; a new one when the picture gets another size
  let _adesc = null;
  const time = function(g) { return g.v.length ? g.v[g.v.length - 1][1] - g.v[0][1] : 0; };
  const held = function() { let n = 0; _segs.forEach(function(s) { s.gops.forEach(function(g) { n += time(g); }); }); return n / SEC; };
  function close(g) { if (g.vb) return; g.vb = new Blob(g.vp); g.ab = new Blob(g.ap); g.vp = g.ap = null; }
  // What was filmed since this moment, in the form of _segs
  const since = function(at) { return _segs.map(function(s) { return Object.assign({}, s, { gops: s.gops.filter(function(g) { return g.v.length && g.v[0][1] >= at; }) }); }); };
  const recorded = function() { let n = 0; since(_rec.at).forEach(function(s) { s.gops.forEach(function(g) { n += time(g); }); }); return n / SEC; };
  function lastMinutes() { // a recording may have kept more than 'the last minutes'
    const all = [].concat.apply([], _segs.map(function(x) { return x.gops; })).filter(function(g) { return g.v.length; });
    let left = _set.len * SEC, at = 0;
    for (let i = all.length - 1; i >= 0 && left >= time(all[i]); i--) { left -= time(all[i]); at = all[i].v[0][1]; }
    return at;
  }
  function trim() {
    let over = held() - _set.len;
    while (over > 0 && _segs.length) {
      const s = _segs[0], g = s.gops[0], d = g ? time(g) / SEC : 0;
      if (g && (d > over || _rec && g.v.length && g.v[g.v.length - 1][1] >= _rec.at)) break;
      if (g) { s.gops.shift(); over -= d; }
      if (!s.gops.length) { if (_segs.length === 1) break; _segs.shift(); }
    }
  }
  const bytesOf = function(chunk) { const b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); return b; };

  // ── Picture ──
  let _enc = null, _seg = null, _next = 0, _lastKey = 0, _lastAt = 0, _wantKey = true, _retry = 0, _size = '', _changed = 0, _why = '', _starting = false;
  const _pic = document.createElement('canvas');
  let _ctx = null;
  const _stat = { frames: 0, skipped: 0, clean: 0, ms: 0 };
  function sizeFor(w, h) {
    const k = _set.height && h > _set.height ? _set.height / h : 1;
    return [Math.max(64, Math.floor(w * k / 2) * 2), Math.max(64, Math.floor(h * k / 2) * 2)];
  }
  const rateFor = function(w, h) { return Math.round(Math.max(600000, w * h * _set.fps * QUALITY[_set.q])); };
  async function start(cw, ch) {
    if (_starting) return;
    _starting = true;
    stop();
    const s = sizeFor(cw, ch), tries = [];
    ['prefer-hardware', 'no-preference'].forEach(function(hw) { ['avc1.640033', 'avc1.4d0033', 'avc1.420033'].forEach(function(c) { tries.push([c, hw]); }); });
    try {
      if (!window.VideoEncoder) throw Error('deze browser kan dit niet');
      let conf = null;
      for (const t of tries) {
        const c = { codec: t[0], hardwareAcceleration: t[1], width: s[0], height: s[1], bitrate: rateFor(s[0], s[1]), framerate: _set.fps, latencyMode: 'realtime', avc: { format: 'avc' } };
        try { if ((await VideoEncoder.isConfigSupported(c)).supported) { conf = c; break; } } catch (_) {}
      }
      if (!conf) throw Error('geen H.264 op deze computer');
      if (!live()) return;
      const seg = { w: s[0], h: s[1], desc: null, gops: [], conf: conf };
      const enc = new VideoEncoder({
        output: function(chunk, meta) {
          if (meta && meta.decoderConfig && meta.decoderConfig.description && !seg.desc) { const d = meta.decoderConfig.description; seg.desc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); }
          if (chunk.type === 'key') {
            const last = seg.gops[seg.gops.length - 1];
            if (last) close(last);
            seg.gops.push({ v: [], a: [], vp: [], ap: [], vb: null, ab: null });
            if (_segs.indexOf(seg) < 0) _segs.push(seg);
            trim();
          }
          const g = seg.gops[seg.gops.length - 1];
          if (!g || !g.vp) return;
          g.v.push([chunk.byteLength, chunk.timestamp, chunk.type === 'key']); g.vp.push(bytesOf(chunk));
          if (_rec) _rec.bytes += chunk.byteLength;
        },
        error: function(e) { console.warn('[Opnemen]', e); _why = 'Opnemen haperde, ik probeer opnieuw'; if (_enc === enc) { _enc = null; _retry = performance.now() + 3000; } }
      });
      enc.configure(conf);
      _pic.width = s[0]; _pic.height = s[1];
      _ctx = _pic.getContext('2d', { alpha: false });
      _enc = enc; _seg = seg; _size = cw + 'x' + ch; _wantKey = true; _why = '';
    } catch (e) { _why = 'Opnemen lukt niet: ' + (e.message || e); _retry = performance.now() + 10000; }
    finally { _starting = false; }
  }
  function stop() {
    const e = _enc;
    _enc = null; _seg = null;
    if (e && e.state !== 'closed') e.flush().catch(function() {}).then(function() { try { e.close(); } catch (_) {} });
  }

  // Called with the picture as it must be in the video
  function film(src) {
    const t0 = performance.now(), at = nowUs();
    const size = src.width + 'x' + src.height;
    if (!_enc) { if (t0 > _retry) start(src.width, src.height); return; }
    if (size !== _size && !_rec) { // (a recording stays one video: the new size is fitted into it) a window being dragged gives a new size every frame: wait until it stands still
      if (_changed !== size) { _changed = size; _retry = t0 + 700; } else if (t0 > _retry) { start(src.width, src.height); return; }
    }
    if (_enc.encodeQueueSize > 4) { _stat.skipped++; return; }
    const W = _pic.width, H = _pic.height, fit = Math.min(W / src.width, H / src.height), k = Math.abs(fit - 1) < 0.004 ? 1 : fit; // an odd window loses one line, never sharpness
    const w = src.width * k, h = src.height * k, x = Math.max(0, Math.round((W - w) / 2)), y = Math.max(0, Math.round((H - h) / 2));
    if (x || y) { _ctx.fillStyle = '#000'; _ctx.fillRect(0, 0, W, H); }
    _ctx.imageSmoothingEnabled = k !== 1;
    _ctx.drawImage(src, x, y, w, h);
    if (_set.chat) try { balloons(src, x, y, k); } catch (e) { if (!_stat.chat) console.warn('[Opnemen] chat', _stat.chat = e); }
    if (_set.hud) { const per = src.width / src.getBoundingClientRect().width * k, sch = window.__ghk_opnameScherm; window.__ghk_opnameCanvas = src; sch.draw(_ctx, x, y, per); sch.mouse(_ctx, x, y, per); }
    const key = _wantKey || at - _lastKey >= SEC || at - _lastAt > GAP;
    const f = new VideoFrame(_pic, { timestamp: at, duration: Math.round(SEC / _set.fps) });
    try { _enc.encode(f, { keyFrame: key }); if (key) { _lastKey = at; _wantKey = false; } _lastAt = at; _stat.frames++; }
    catch (e) { console.warn('[Opnemen]', e); _enc = null; _retry = t0 + 3000; }
    f.close();
    _stat.last = [t0, performance.now() - t0]; // haperingen.js
    _stat.ms += (performance.now() - t0 - _stat.ms) * 0.02;
  }

  // ── What Gheloo draws inside the room ──
  // Found by itself, also for new features and for the player's own extensions: nothing has to be registered.
  // Layers in the room picture, see-through or hidden furni, filters, furni that are not in the room: every change goes
  // through a function of the hotel, and there we look which file asked for it. From an extension file = not in the video
  // (the hotel has nameless layers of its own next to _display, one is the background colour of the room)
  const ALPHA = 'furniture_alpha_multiplier';
  const _alphas = new Map();        // model -> { own: what the hotel wants, obj, tries }
  const _filters = new WeakSet();   // filters that Gheloo put on a sprite
  const _layers = new WeakSet();    // layers that Gheloo put in the room picture
  function byGheloo() { // who called the function that calls this? The hotel's own code may run through core/eval-hook.js
    const had = Error.stackTraceLimit;
    Error.stackTraceLimit = 3;
    const line = (new Error().stack || '').split('\n')[3] || '';
    Error.stackTraceLimit = had;
    return /-extension:\/\//.test(line) && line.indexOf('eval-hook.js') < 0;
  }
  function holder(o, name) { while (o && !Object.prototype.hasOwnProperty.call(o, name)) o = Object.getPrototypeOf(o); return o; }
  function watchLayers(engine) {
    const cv = !watchLayers.done && engine.getRoomInstanceRenderingCanvas(engine.activeRoomId, 1);
    if (!cv || !cv._master) return;
    watchLayers.done = true;
    ['addChild', 'addChildAt'].forEach(function(name) {
      const P = holder(cv._master, name), add = P[name];
      P[name] = function(c) {
        const now = this.filterArea && engine.getRoomInstanceRenderingCanvas(engine.activeRoomId, 1);
        if (now && now._master === this && byGheloo()) [].forEach.call(arguments, function(x) { if (x && typeof x === 'object') _layers.add(x); });
        return add.apply(this, arguments);
      };
    });
  }
  function watchModels(engine) {
    if (watchModels.done) return;
    const o = [10, 20, 100].reduce(function(f, c) { return f || (engine.getRoomObjects(engine.activeRoomId, c) || []).find(function(x) { return x && x.model && x.visualization && (x.visualization.sprites || []).length; }); }, null);
    if (!o) return;
    watchModels.done = true;
    const M = holder(o.model, 'setValue'), set = M.setValue;
    M.setValue = function(key, value) {
      if (key === ALPHA) {
        const now = this.getValue(ALPHA), e = _alphas.get(this);
        if (e || now !== value) {
          if (!byGheloo()) _alphas.delete(this);
          else if (!e) { const own = typeof now === 'number' && !isNaN(now) ? now : 1; if (own !== value) _alphas.set(this, { own: own, obj: null, tries: 0 }); }
          else if (e.own === value) _alphas.delete(this);
        }
      }
      return set.apply(this, arguments);
    };
    const S = holder(o.visualization.sprites[0], 'filters'), d = S && Object.getOwnPropertyDescriptor(S, 'filters');
    if (d && d.set) Object.defineProperty(S, 'filters', { configurable: true, enumerable: d.enumerable, get: d.get, set: function(v) {
      if (v && v.length && v !== d.get.call(this) && byGheloo()) v.forEach(function(f) { if (f) _filters.add(f); });
      d.set.call(this, v);
    } });
  }
  // instanceId -> { own, obj } of the furni that Gheloo made see-through
  function changed(engine) {
    const out = new Map();
    if (!_alphas.size) return out;
    let look = false;
    _alphas.forEach(function(a) { if (!a.obj) look = true; });
    if (look) {
      [10, 20, 100].forEach(function(c) { (engine.getRoomObjects(engine.activeRoomId, c) || []).forEach(function(o) { const a = o && _alphas.get(o.model); if (a) a.obj = o; }); });
      _alphas.forEach(function(a, m) { if (!a.obj && ++a.tries > 20) _alphas.delete(m); });
    }
    const held = engine.getSelectedRoomObjectData && engine.getSelectedRoomObjectData(engine.activeRoomId);
    _alphas.forEach(function(a, m) {
      if (!a.obj) return;
      if (a.obj.model !== m) { _alphas.delete(m); return; } // gone from the room
      if (held && held.id === a.obj.id && m.getValue(ALPHA) > 0) return; // on your mouse: see-through in the hotel too
      out.set(String(a.obj.instanceId), a);
    });
    return out;
  }
  // How visible the hotel would draw this sprite
  function normal(cv, i, c, a) {
    const v = a.obj.visualization, done = v && v._alphaMultiplier;
    if (done > 0) return Math.min(1, c.alpha * a.own / done);
    const at = cv._sortableSprites[i], n = at && v ? v.sprites.indexOf(at.sprite) : -1; // hidden: nothing left to count with, so from the furni's own data
    let own = 255;
    if (n >= 0 && n === v._shadowLayerIndex) own = 48;
    else if (n >= 0 && v._data && v._data.getLayerAlpha) own = v._data.getLayerAlpha(v._scale, v._direction, n);
    return Math.min(1, own / 255 * a.own);
  }
  const _ghosts = new Map(); // category:id -> [category, id, since, found by the file that asked for it]
  // The numbers Gheloo gives its previews: assen, plaats-fix, photo-overlay, area-mover, room-clone, pixel-art
  const isGhost = function(id) { return id < -899999999 && id > -1000000000 || id >= 990000000 && id < 1000000000 || id >= 1900000000 && id < 2147000000; };
  function watch(engine) {
    [['addFurnitureFloor', 10], ['addFurnitureWall', 20]].forEach(function(p) {
      const real = engine[p[0]];
      if (typeof real !== 'function' || real.__ghk_op) return;
      engine[p[0]] = function(room, id) { const own = !isGhost(id); if (!own || byGheloo()) _ghosts.set(p[1] + ':' + id, [p[1], id, performance.now(), own]); return real.apply(this, arguments); };
      engine[p[0]].__ghk_op = true;
    });
    [10, 20].forEach(function(c) { (engine.getRoomObjects(engine.activeRoomId, c) || []).forEach(function(o) { if (o && isGhost(o.id)) _ghosts.set(c + ':' + o.id, [c, o.id, 0]); }); });
  }
  // Found by its file: only a preview when the room itself does not have it
  const real = function(g) { const r = window.Room, l = r && (g[0] === 20 ? r.wallItems : r.floorItems); return !!(g[3] && l && l[g[1]]); };
  // The changes that make the room clean: [thing, field, value]
  function traces(engine) {
    watchOnce(engine);
    const cv = engine.getRoomInstanceRenderingCanvas(engine.activeRoomId, 1), out = [];
    if (!cv || !cv._display) return out;
    cv._master.children.forEach(function(c) { if ((c.__ghk || _layers.has(c)) && c.renderable) out.push([c, 'renderable', false]); });
    const names = new Set(), faded = changed(engine), t = performance.now(), held = engine.getSelectedRoomObjectData && engine.getSelectedRoomObjectData(engine.activeRoomId);
    _ghosts.forEach(function(g, k) {
      const o = engine.getRoomObject(engine.activeRoomId, g[1], g[0]);
      if (o && (real(g) || g[3] && held && held.id === g[1])) return;
      if (o) names.add(String(o.instanceId)); else if (t - g[2] > 10000) _ghosts.delete(k);
    });
    if (window.__ghk_vakje && window.__ghk_vakje.naam()) names.add(window.__ghk_vakje.naam());
    const glow = window.__gh_FurniSelect && window.__gh_FurniSelect._selectionShader, list = cv._display.children, n = Math.min(list.length, cv._activeSpriteCount);
    for (let i = 0; i < n; i++) {
      const c = list[i], f = c.filters;
      if (names.size && names.has(String(c.name))) { out.push([c, 'renderable', false]); continue; }
      if (faded.size && faded.has(String(c.name))) out.push([c, 'alpha', normal(cv, i, c, faded.get(String(c.name)))]);
      if (f && f.length) {
        const rest = f.filter(function(x) { return x !== glow && !_filters.has(x) && !(x && x.uniforms && x.uniforms.gpx && x.uniforms.gmax); }); // gpx: aura-effecten
        if (rest.length !== f.length) out.push([c, 'filters', rest.length ? rest : null]);
      }
    }
    return out;
  }

  // ── In the drawing of the hotel ──
  // The recording that always runs must not cost you the game (players had lag from it, 2026-12-28): while the room
  // is drawn slowly it takes 5 pictures a second. For at least a minute, or it would go up and down all the time.
  // A recording that you start yourself stays as good as you chose.
  const SLOW_STEP = 200, SLOW_FOR = 60000;
  let _gap = 16, _drewAt = 0, _slow = false, _slowTill = 0;
  function pace(t) {
    const d = t - _drewAt, limit = Math.max(40, window.__ghk_fpsCap ? 1350 / window.__ghk_fpsCap : 0); // under 25 fps, or well under your own limit
    _drewAt = t;
    if (d > 500) return; // was away, or a room that loads
    _gap += (d - _gap) * 0.04;
    if (_gap > limit) { _slow = true; _slowTill = t + SLOW_FOR; } else if (_slow && t > _slowTill && _gap < limit * 0.85) _slow = false;
    _stat.slow = _slow; _stat.gap = _gap;
  }
  function due() {
    const t = performance.now();
    pace(t);
    const step = _slow && !_rec ? SLOW_STEP : 1000 / _set.fps;
    if (t < _next - 3) return false;
    _next = t - _next > step * 3 ? t + step : _next + step;
    return true;
  }
  function hook(renderer) {
    if (renderer.__ghk_op) return;
    renderer.__ghk_op = true;
    const real = renderer.render;
    renderer.render = function(stage, opt) {
      const e = window.RoomEngine;
      if (!live() || opt || !e || !(e.activeRoomId > 0) || stage !== _stage || !due()) return real.apply(this, arguments);
      let list = [];
      try { list = traces(e); } catch (err) { if (!_stat.err) console.warn('[Opnemen]', _stat.err = err); }
      if (list.length) { // once clean for the video, then as you should see it
        _stat.clean++;
        const old = list.map(function(c) { return c[0][c[1]]; });
        list.forEach(function(c) { c[0][c[1]] = c[2]; });
        try { real.apply(this, arguments); film(this.view); } finally { for (let i = list.length - 1; i >= 0; i--) list[i][0][list[i][1]] = old[i]; }
        return real.apply(this, arguments);
      }
      const out = real.apply(this, arguments);
      try { film(this.view); } catch (err) { if (!_stat.err) console.warn('[Opnemen]', _stat.err = err); }
      return out;
    };
  }
  let _stage = null;
  function find() { // the renderer passes itself to the stage when it draws
    const e = window.RoomEngine;
    if (!e || !(e.activeRoomId > 0)) return;
    watchOnce(e); // also while off: what is changed now must be known when it goes on
    if (!live()) return;
    const cv = e.getRoomInstanceRenderingCanvas(e.activeRoomId, 1);
    let s = cv && cv._master;
    if (!s) return;
    while (s.parent) s = s.parent;
    if (s === _stage) return;
    _stage = s;
    const had = Object.prototype.hasOwnProperty.call(s, 'render'), real = s.render;
    s.render = function(r) { if (had) s.render = real; else delete s.render; hook(r); return real.apply(this, arguments); };
  }
  let _watched = 0;
  function watchOnce(e) { if (_watched !== e.activeRoomId) { _watched = e.activeRoomId; _ghosts.clear(); _alphas.forEach(function(a) { a.obj = null; a.tries = 0; }); watch(e); } watchLayers(e); watchModels(e); }

  // ── Chat balloons ── painted once each (opname-scherm.js), from what the hotel put on the page
  const _drawn = new WeakMap(), _own = []; // _own: lines Gheloo itself put in your chat
  const MARGIN = 44;
  function mine(el) { // from Gheloo and only on your screen
    const t = performance.now();
    while (_own.length && t - _own[0][1] > 60000) _own.shift();
    const m = _own.length && el.querySelector('.message'), text = m && m.textContent.trim();
    return !!text && _own.some(function(o) { return o[0].indexOf(text) >= 0; });
  }
  function balloons(src, x, y, k) {
    const box = document.querySelector('.nitro-chat-widget');
    if (!box || !box.firstElementChild) return;
    const c = src.getBoundingClientRect(), per = src.width / c.width * k, t = performance.now();
    for (const el of box.children) {
      if (!el.classList.contains('visible')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < -MARGIN || r.top > c.bottom) continue;
      let d = _drawn.get(el);
      if (!d) _drawn.set(el, d = { sig: '', at: 0, cv: null, ok: false, hide: mine(el) });
      if (d.hide) continue;
      if (t > d.at) { // look again now and then: the head comes later than the text
        const sig = Math.round(r.width) + ':' + Math.round(r.height) + ':' + per + ':' + el.innerHTML.length;
        d.at = t + (d.ok ? 400 : 60);
        if (sig !== d.sig || !d.ok) {
          const cv = document.createElement('canvas'), g = cv.getContext('2d');
          cv.width = Math.ceil((r.width + 2 * MARGIN) * per); cv.height = Math.ceil((r.height + 2 * MARGIN) * per);
          g.scale(per, per); g.translate(MARGIN, MARGIN);
          d.ok = window.__ghk_opnameScherm.paint(g, el, r.left, r.top); d.cv = cv; d.sig = sig;
        }
      }
      _ctx.imageSmoothingEnabled = false;
      _ctx.globalAlpha = 1;
      _ctx.drawImage(d.cv, Math.round(x + (r.left - c.left - MARGIN) * per), Math.round(y + (r.top - c.top - MARGIN) * per));
    }
  }

  // ── Sound of the hotel ── every sound it plays is played a second time into the recording only
  let _audio = null, _bufs = new Map();
  const _play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function() {
    try { if (live() && _set.sound && this instanceof HTMLAudioElement && !this.muted) echo(this); } catch (_) {}
    return _play.apply(this, arguments);
  };
  async function echo(el) {
    const a = _audio, url = el.currentSrc || el.src, from = performance.now();
    if (!a || !url || a.ctx.state !== 'running') return;
    if (!_bufs.has(url)) { if (_bufs.size > 60) _bufs.clear(); _bufs.set(url, fetch(url).then(function(r) { return r.arrayBuffer(); }).then(function(b) { return a.ctx.decodeAudioData(b); }).catch(function() { return null; })); }
    const buf = await _bufs.get(url);
    if (!buf || el.paused && !el.ended && performance.now() - from > 400) return;
    const s = a.ctx.createBufferSource(), g = a.ctx.createGain();
    s.buffer = buf; s.loop = el.loop; g.gain.value = el.volume;
    s.connect(g); g.connect(a.out);
    const skip = el.currentTime || 0;
    if (skip < buf.duration) s.start(0, skip);
    const vol = function() { g.gain.value = el.muted ? 0 : el.volume; }, end = function() { if (el.ended) return; try { s.stop(); } catch (_) {} };
    el.addEventListener('volumechange', vol); el.addEventListener('pause', end);
    s.onended = function() { el.removeEventListener('volumechange', vol); el.removeEventListener('pause', end); g.disconnect(); };
  }
  async function listen() {
    if (_audio || !live() || !_set.sound || !window.AudioEncoder || !window.MediaStreamTrackProcessor) return;
    const a = _audio = { stop: false };
    try {
      const conf = { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };
      if (!(await AudioEncoder.isConfigSupported(conf)).supported) return; // stays in _audio: do not ask again
      a.ctx = new AudioContext({ sampleRate: 48000 }); a.out = a.ctx.createMediaStreamDestination();
      a.out.channelCount = 2;
      const quiet = a.ctx.createConstantSource(); quiet.offset.value = 0; quiet.connect(a.out); quiet.start();
      let shift = null;
      a.enc = new AudioEncoder({
        output: function(chunk, meta) {
          if (meta && meta.decoderConfig && meta.decoderConfig.description) { const d = meta.decoderConfig.description; _adesc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); }
          const g = _seg && _seg.gops[_seg.gops.length - 1];
          if (!g || !g.vp || nowUs() - _lastAt > GAP) return;
          g.a.push([chunk.byteLength, chunk.timestamp + shift]); g.ap.push(bytesOf(chunk));
        },
        error: function(e) { console.warn('[Opnemen] geluid', e); }
      });
      a.enc.configure(conf);
      a.track = a.out.stream.getAudioTracks()[0];
      const reader = new MediaStreamTrackProcessor({ track: a.track }).readable.getReader();
      while (!a.stop) {
        const r = await reader.read();
        if (r.done) break;
        const d = r.value, at = nowUs() - d.duration - d.timestamp;
        if (shift === null || at < shift - 5000 || at - shift > 150000) shift = at; // the least delay is the right one
        if (a.enc.state === 'configured' && d.numberOfChannels === 2) a.enc.encode(d);
        else if (a.enc.state === 'configured') { // one channel while nothing plays
          const n = d.numberOfFrames, one = new Float32Array(n), two = new Float32Array(n * 2);
          d.copyTo(one, { planeIndex: 0, format: 'f32-planar' }); two.set(one); two.set(one, n);
          const st = new AudioData({ format: 'f32-planar', sampleRate: d.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: d.timestamp, data: two });
          a.enc.encode(st); st.close();
        }
        d.close();
      }
    } catch (e) { console.warn('[Opnemen] geluid', e); }
  }
  function deaf() { const a = _audio; _audio = null; if (!a) return; a.stop = true; _bufs.clear(); try { a.track.stop(); a.enc.close(); a.ctx.close(); } catch (_) {} }
  ['pointerdown', 'keydown'].forEach(function(t) { window.addEventListener(t, function() { if (_audio && _audio.ctx && _audio.ctx.state === 'suspended') _audio.ctx.resume(); }, true); });

  // ── Saving ──
  // Kept in this browser (IndexedDB) for a week, then deleted. meta: the list, data: the videos themselves
  const DAYS = 7, WEEK = DAYS * 86400000;
  let _clips = [], _dbp = null; // { id, name, at, dur, size }, newest first
  const _pages = []; // [page, videos...]: addresses of opened pages
  function db() {
    if (!_dbp) _dbp = new Promise(function(ok, no) {
      const r = indexedDB.open('__ghk_opname', 1);
      r.onupgradeneeded = function() { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data', { keyPath: 'id' }); };
      r.onsuccess = function() { ok(r.result); }; r.onerror = function() { _dbp = null; no(r.error); };
    });
    return _dbp;
  }
  // fn gets the two stores; what it returns is a request or nothing
  async function stores(mode, fn) {
    const d = await db();
    return new Promise(function(ok, no) { const t = d.transaction(['meta', 'data'], mode), r = fn(t.objectStore('meta'), t.objectStore('data')); t.oncomplete = function() { ok(r && r.result); }; t.onerror = t.onabort = function() { no(t.error || Error('opslag vol')); }; });
  }
  async function list() { // and throws away what is older than a week
    try {
      const all = await stores('readonly', function(m) { return m.getAll(); }), old = all.filter(function(c) { return Date.now() - c.at >= WEEK; });
      if (old.length) await stores('readwrite', function(m, d) { old.forEach(function(c) { m.delete(c.id); d.delete(c.id); }); });
      _clips = all.filter(function(c) { return old.indexOf(c) < 0; }).sort(function(a, b) { return b.at - a.at; });
    } catch (e) { console.warn('[Opnemen] bewaren', e); }
    draw();
  }
  async function forget(id) { try { await stores('readwrite', function(m, d) { m.delete(id); d.delete(id); }); } catch (e) { console.warn('[Opnemen] bewaren', e); } return list(); }
  function save(from) { // from: only what was filmed since then (µs)
    const parts = [], rec = from >= 0;
    since(rec ? from : _rec ? lastMinutes() : 0).forEach(function(s) {
      if (!s.desc || !s.gops.length) return;
      let cut = 0, last = null;
      const zero = s.gops[0].v[0][1], chunks = [];
      s.gops.forEach(function(g, n) {
        if (!g.v.length) return;
        if (last !== null && g.v[0][1] - last > GAP) cut += g.v[0][1] - last - Math.round(SEC / _set.fps);
        last = g.v[g.v.length - 1][1];
        const t = function(x) { return x - zero - cut; };
        // Before a pause the sound goes on a little longer than the picture: that bit would push all later sound back
        const after = s.gops[n + 1], stop = after && after.v.length && after.v[0][1] - last > GAP ? last : Infinity;
        let have = g.a.findIndex(function(x) { return x[1] > stop; }), ab = g.ab || new Blob(g.ap);
        if (have < 0) have = g.a.length; else ab = ab.slice(0, g.a.slice(0, have).reduce(function(b, x) { return b + x[0]; }, 0));
        chunks.push({ v: g.v.map(function(x) { return [x[0], t(x[1]), x[2]]; }), a: g.a.slice(0, have).map(function(x) { return [x[0], t(x[1])]; }), vb: g.vb || new Blob(g.vp), ab: ab });
      });
      while (chunks[0].a.length && chunks[0].a[0][1] < 0) { const c = chunks[0], n = c.a.shift(); c.ab = c.ab.slice(n[0]); }
      const m = mux({ w: s.w, h: s.h, desc: s.desc, adesc: _adesc, chunks: chunks });
      if (m.dur < 1.5) return;
      parts.push({ blob: m.blob, index: m.index, dur: m.dur, size: m.blob.size, w: s.w, h: s.h, desc: Array.from(s.desc), adesc: _adesc && Array.from(_adesc), codec: s.conf.codec, fps: _set.fps });
    });
    if (!parts.length && rec) { toast('Opname te kort', 'Een opname moet minstens 2 tellen duren, in een kamer.'); return null; }
    if (!parts.length) { toast('Nog niets opgenomen', _set.on ? 'Wacht een paar tellen in een kamer.' : 'Zet Opnemen eerst aan.'); return null; }
    parts.reverse(); // newest first
    const d = new Date(), two = function(n) { return String(n).padStart(2, '0'); }, room = window.Room && window.Room.name || 'Leet';
    const name = (room.replace(/[^\w\- ]+/g, '').trim() || 'Leet').slice(0, 40) + ' ' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + '.' + two(d.getMinutes()) + '.' + two(d.getSeconds());
    const clip = { id: d.getTime() + '-' + Math.random().toString(36).slice(2, 7), name: name, at: d.getTime(), dur: parts[0].dur, size: parts.reduce(function(n, p) { return n + p.size; }, 0) };
    const opened = _set.open && openPage(clip, parts);
    stores('readwrite', function(m, s) { m.put(clip); s.put({ id: clip.id, parts: parts }); }).then(function() {
      if (!opened) toast('Opgeslagen: ' + mmss(clip.dur), 'Klik hier om te knippen en te downloaden.', function() { show(clip); });
      return list();
    }).catch(function(e) {
      console.warn('[Opnemen] bewaren', e);
      toast('Bewaren lukt niet, je schijf is misschien vol', opened ? 'Download de video in het andere tabblad.' : 'Klik hier en download hem nu.', opened ? null : function() { openPage(clip, parts); });
    });
    return clip;
  }
  // ── Normal recording ──
  const MOST = 3.5e9; // an mp4 of 4 GB no longer fits in its own numbers
  let _pill = null, _pillT = 0;
  function record() {
    if (_rec) { endRecord(); return; }
    _rec = { at: nowUs(), bytes: 0, later: false, ending: false };
    _wantKey = true; // it begins with a whole picture
    if (!_set.on) { _retry = 0; listen(); find(); }
    if (!_pill) {
      _pill = document.createElement('button'); _pill.type = 'button'; _pill.id = '__op_bezig';
      _pill.innerHTML = '<i></i><b></b><span></span>'; _pill.title = 'Opname stoppen';
      _pill.onclick = function() { _pill.blur(); endRecord(); };
      document.body.appendChild(_pill);
    }
    _pill.style.display = '';
    const tick = function() {
      if (!_rec) return;
      const running = nowUs() - _lastAt < SEC;
      _pill.className = running ? 'op' : '';
      _pill.children[1].textContent = mmss(recorded());
      _pill.children[2].textContent = _why || (running || nowUs() - _rec.at < SEC ? _set.recKey + ' stopt' : 'wacht op een kamer');
      if (_rec.bytes > MOST) endRecord();
    };
    clearInterval(_pillT); _pillT = setInterval(tick, 500); tick();
    if (_toast) _toast.style.display = 'none';
    draw();
  }
  async function endRecord() {
    const r = _rec;
    if (!r || r.ending) return;
    r.ending = true;
    clearInterval(_pillT); _pill.style.display = 'none';
    // the last pictures are still in the encoder
    if (_enc && _enc.state === 'configured') await Promise.race([_enc.flush().catch(function() {}), new Promise(function(ok) { setTimeout(ok, 1000); })]);
    try { save(r.at); } finally {
      _rec = null; _wantKey = true;
      if (!_set.on) set(false); else { if (r.later) { stop(); _retry = 0; } trim(); }
      draw();
    }
  }
  function openPage(clip, parts) {
    const look = getComputedStyle(document.documentElement), css = [['venster', '#12131A'], ['kop', '#0A0B10'], ['vak', '#1c1e2a'], ['rand', '#23252f'], ['accent', '#6C7CFF'], ['accent-licht', '#A6B0FF'], ['tekst', '#eceefb'], ['grijs', '#82849a']]
      .map(function(c) { return '--' + c[0] + ':' + (look.getPropertyValue('--ghk-' + c[0]).trim() || c[1]); }).join(';');
    const urls = parts.map(function(p) { return URL.createObjectURL(p.blob); });
    const data = JSON.stringify({ id: clip.id, name: clip.name, until: clip.at + WEEK, parts: parts.map(function(p, i) { const o = Object.assign({}, p, { url: urls[i] }); delete o.blob; return o; }) }).replace(/</g, '\\u003c');
    const html = '<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Knippen</title><style>:root{' + css + '}</style></head><body><script>const mux=' + mux.toString() + ';(' + page.toString() + ')(' + data + ')<\/script></body></html>';
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    _pages.push([url].concat(urls));
    while (_pages.length > 5) _pages.shift().forEach(function(u) { URL.revokeObjectURL(u); });
    return !!window.open(url, '_blank');
  }
  async function show(clip) {
    let d = null;
    try { d = await stores('readonly', function(m, s) { return s.get(clip.id); }); } catch (_) {}
    if (!d) { toast('Deze video is er niet meer', 'Video\'s blijven ' + DAYS + ' dagen bewaard.'); list(); return; }
    if (!openPage(clip, d.parts)) toast('Je browser hield het tabblad tegen', 'Klik hier om te openen.', function() { openPage(clip, d.parts); });
  }
  const mmss = function(s) { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  let _toast = null, _toastT = 0;
  function toast(a, b, click) {
    if (!_toast) { _toast = document.createElement('div'); _toast.id = '__op_toast'; document.body.appendChild(_toast); }
    _toast.innerHTML = '<b></b><span></span>'; _toast.firstChild.textContent = a; _toast.lastChild.textContent = b;
    _toast.style.cursor = click ? 'pointer' : 'default';
    _toast.onclick = function() { _toast.style.display = 'none'; if (click) click(); };
    _toast.style.display = '';
    clearTimeout(_toastT); _toastT = setTimeout(function() { _toast.style.display = 'none'; }, click ? 12000 : 4000);
  }

  // ── The cutting page ── runs in its own tab, so it may use nothing from outside except mux
  function page(data) {
    const css = '*{box-sizing:border-box}html,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:var(--venster);color:var(--tekst);font:14px system-ui,"Segoe UI",sans-serif;user-select:none;overflow:hidden}' +
      'header,footer{display:flex;align-items:center;gap:10px;padding:10px 16px;background:var(--kop);flex-wrap:wrap}header b{font-size:15px}header span,.stil{color:var(--grijs)}.rek{flex:1}' +
      'main{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#000}video{width:100%;height:100%;object-fit:contain}' +
      'button,select,input{font:600 13px system-ui,"Segoe UI",sans-serif;color:var(--tekst);background:var(--vak);border:1px solid var(--rand);border-radius:8px;padding:8px 12px}button{cursor:pointer}button:hover:not(:disabled){border-color:var(--accent-licht)}button:disabled{opacity:.45;cursor:default}' +
      'button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--accent-licht);outline-offset:1px}#klaar{background:var(--accent-licht);color:#0A0B10;border-color:transparent;min-width:150px}#naam{flex:1;min-width:160px;max-width:420px;font-weight:400}' +
      '#balk{padding:12px 28px 14px;background:var(--venster)}#knoppen{display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap}#tijd{font-variant-numeric:tabular-nums;min-width:120px}' +
      '#lijn{position:relative;height:64px;border-radius:8px;background:var(--vak);cursor:pointer;touch-action:none}#strip{position:absolute;inset:0;width:100%;height:100%;border-radius:8px}' +
      '.stuk{position:absolute;top:0;bottom:0;border:2px solid transparent;border-radius:6px}.stuk.kies{border-color:var(--accent-licht)}.stuk.weg{background:repeating-linear-gradient(135deg,rgba(0,0,0,.82) 0 8px,rgba(30,30,36,.82) 8px 16px)}.stuk+.stuk{border-left-color:#fff}' +
      '.buiten{position:absolute;top:0;bottom:0;background:rgba(0,0,0,.78);pointer-events:none}.greep{position:absolute;top:-4px;bottom:-4px;width:14px;background:var(--accent-licht);cursor:ew-resize;touch-action:none}.greep::after{content:"";position:absolute;left:6px;top:24px;bottom:24px;width:2px;background:#0A0B10}#van{border-radius:7px 0 0 7px;margin-left:-14px}#tot{border-radius:0 7px 7px 0}' +
      '#nu{position:absolute;top:-6px;bottom:-6px;width:2px;background:#fff;box-shadow:0 0 3px #000;pointer-events:none}';
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    document.title = data.name;
    document.body.insertAdjacentHTML('beforeend', '<header><b></b><span id="info"></span><span class="rek"></span><select id="deel" title="Je venster kreeg een andere grootte: elk stuk is een eigen video"></select></header><main><video playsinline></video></main>' +
      '<div id="balk"><div id="knoppen"><button id="speel" title="Spatie">Afspelen</button><span id="tijd"></span><button id="knip" title="S">Knip hier</button><button id="weg" title="Delete">Stuk weg</button><button id="terug" title="Ctrl+Z">Ongedaan</button><span class="rek"></span><span class="stil" id="blijft"></span></div>' +
      '<div id="lijn"><canvas id="strip"></canvas><div id="stukken"></div><div class="buiten" id="b1"></div><div class="buiten" id="b2"></div><div class="greep" id="van" title="Begin"></div><div class="greep" id="tot" title="Einde"></div><div id="nu"></div></div></div>' +
      '<footer><input id="naam" aria-label="Naam van het bestand"><select id="maat" aria-label="Grootte"><option value="0">Volle kwaliteit</option><option value="10">Onder 10 MB (Discord)</option></select><button id="klaar">Downloaden</button><span class="stil" id="zeg">Even bewaren...</span></footer>');
    const $ = function(id) { return document.getElementById(id); }, vid = document.querySelector('video');
    const clock = function(s) { s = Math.max(0, s); return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60).toFixed(1); };
    document.querySelector('header b').textContent = data.name; $('naam').value = data.name;
    let P = null, S = null, undo = [], sel = -1, busy = false, blobs = [], run = 0;
    data.parts.forEach(function(p, i) { const o = document.createElement('option'); o.value = i; o.textContent = 'Video ' + (i + 1) + ' (' + p.w + '×' + p.h + ', ' + clock(p.dur) + ')'; $('deel').appendChild(o); });
    $('deel').style.display = data.parts.length > 1 ? '' : 'none';
    // Our own copies, so the hotel may be closed
    Promise.all(data.parts.map(function(p) { return fetch(p.url).then(function(r) { return r.blob(); }); })).then(function(b) { blobs = b.map(function(x) { return new Blob([x], { type: 'video/mp4' }); }); load(0); })
      .catch(function() { $('zeg').textContent = 'Deze video is er niet meer: het hotel is gesloten of herladen.'; $('klaar').disabled = true; });
    function load(i) {
      P = data.parts[i]; P.blob = blobs[i]; undo = []; sel = -1;
      S = { van: 0, tot: P.dur, k: [0, P.dur], uit: [false] };
      vid.src = URL.createObjectURL(P.blob);
      $('info').textContent = P.w + '×' + P.h + ', ' + (P.size / 1048576).toFixed(1) + ' MB';
      draw(); strip();
    }
    function kept() {
      const out = [];
      S.uit.forEach(function(u, i) { const a = Math.max(S.van, S.k[i]), b = Math.min(S.tot, S.k[i + 1]); if (u || b - a < 0.02) return; const l = out[out.length - 1]; if (l && Math.abs(l[1] - a) < 1e-6) l[1] = b; else out.push([a, b]); });
      return out;
    }
    const total = function() { return kept().reduce(function(n, p) { return n + p[1] - p[0]; }, 0); };
    function change(fn) { undo.push(JSON.stringify(S)); if (undo.length > 100) undo.shift(); fn(); draw(); }
    function draw() {
      const pc = function(t) { return t / P.dur * 100 + '%'; }, box = $('stukken');
      box.textContent = '';
      S.uit.forEach(function(u, i) { const d = document.createElement('div'); d.className = 'stuk' + (u ? ' weg' : '') + (i === sel ? ' kies' : ''); d.style.left = pc(S.k[i]); d.style.width = pc(S.k[i + 1] - S.k[i]); box.appendChild(d); });
      $('b1').style.left = 0; $('b1').style.width = pc(S.van); $('b2').style.left = pc(S.tot); $('b2').style.right = 0;
      $('van').style.left = pc(S.van); $('tot').style.left = pc(S.tot);
      $('weg').disabled = busy || S.uit.length < 2 || sel < 0; $('weg').textContent = sel >= 0 && S.uit[sel] ? 'Stuk terug' : 'Stuk weg';
      $('terug').disabled = busy || !undo.length; $('knip').disabled = busy; $('klaar').disabled = busy || total() < 0.1;
      $('blijft').textContent = 'Wordt ' + clock(total());
    }
    async function strip() {
      const me = ++run, c = $('strip'), g = c.getContext('2d'), v = document.createElement('video');
      c.width = c.clientWidth * devicePixelRatio; c.height = c.clientHeight * devicePixelRatio;
      v.muted = true; v.src = vid.src;
      await new Promise(function(r) { v.onloadeddata = r; v.onerror = r; });
      const w = c.height * P.w / P.h, n = Math.ceil(c.width / w);
      for (let i = 0; i < n && me === run; i++) {
        await new Promise(function(r) { v.onseeked = r; setTimeout(r, 1500); v.currentTime = Math.min(P.dur - 0.05, (i + 0.5) * w / c.width * P.dur); });
        g.drawImage(v, i * w, 0, w, c.height);
      }
      v.removeAttribute('src'); v.load();
    }
    // Playing skips what is cut away
    (function tick() {
      requestAnimationFrame(tick);
      if (!P) return;
      let t = vid.currentTime;
      if (!vid.paused && !vid.seeking) {
        const k = kept(), here = k.find(function(p) { return t >= p[0] - 0.03 && t < p[1]; });
        if (!here) { const next = k.find(function(p) { return p[0] > t; }); if (next) vid.currentTime = t = next[0]; else vid.pause(); }
      }
      $('nu').style.left = t / P.dur * 100 + '%';
      const a = clock(t) + ' / ' + clock(P.dur); if ($('tijd').textContent !== a) $('tijd').textContent = a;
      const b = vid.paused ? 'Afspelen' : 'Pauze'; if ($('speel').textContent !== b) $('speel').textContent = b;
    })();
    function play() { if (!vid.paused) { vid.pause(); return; } const k = kept(); if (k.length && vid.currentTime >= k[k.length - 1][1] - 0.05) vid.currentTime = k[0][0]; vid.play(); }
    function split() { const t = vid.currentTime, i = S.uit.findIndex(function(u, n) { return t > S.k[n] + 0.05 && t < S.k[n + 1] - 0.05; }); if (i < 0) return; change(function() { S.k.splice(i + 1, 0, t); S.uit.splice(i + 1, 0, S.uit[i]); sel = i + 1; }); }
    function drop() { if (sel >= 0 && S.uit.length > 1) change(function() { S.uit[sel] = !S.uit[sel]; }); }
    function back() { if (undo.length) { S = JSON.parse(undo.pop()); if (sel >= S.uit.length) sel = -1; draw(); } }
    $('speel').onclick = play; $('knip').onclick = split; $('weg').onclick = drop; $('terug').onclick = back; vid.onclick = play;
    $('deel').onchange = function() { load(+this.value); };
    const at = function(e) { const r = $('lijn').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * P.dur; };
    $('lijn').onpointerdown = function(e) {
      if (!P || busy || e.button) return;
      const grip = e.target.id === 'van' || e.target.id === 'tot' ? e.target.id : null, before = JSON.stringify(S), el = this;
      el.setPointerCapture(e.pointerId);
      const move = function(ev) {
        let t = at(ev);
        if (grip === 'van') { S.van = t = Math.min(t, S.tot - 0.1); draw(); } else if (grip === 'tot') { S.tot = t = Math.max(t, S.van + 0.1); draw(); }
        vid.currentTime = Math.min(t, P.dur - 0.02);
      };
      if (!grip) { const t = at(e); sel = S.uit.findIndex(function(u, i) { return t >= S.k[i] && t <= S.k[i + 1]; }); draw(); move(e); }
      el.onpointermove = move;
      el.onpointerup = el.onpointercancel = function() { el.onpointermove = el.onpointerup = el.onpointercancel = null; if (grip && JSON.stringify(S) !== before) { undo.push(before); draw(); } };
    };
    addEventListener('keydown', function(e) {
      if (/INPUT|SELECT/.test(e.target.tagName) || !P || busy) return;
      const k = e.key.toLowerCase();
      if (k === ' ') play(); else if (k === 's' && !e.ctrlKey) split(); else if (k === 'delete' || k === 'backspace') drop(); else if (k === 'z' && (e.ctrlKey || e.metaKey)) back();
      else if (k === 'arrowleft' || k === 'arrowright') { vid.pause(); vid.currentTime = Math.max(0, Math.min(P.dur, vid.currentTime + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / P.fps))); } else return;
      e.preventDefault();
    });
    addEventListener('resize', function() { clearTimeout(strip.t); strip.t = setTimeout(function() { if (P) strip(); }, 300); });
    let saved = false;
    // The hotel tab is storing it: say so when it is really there
    (function look(n) {
      const no = function() { if (n < 60) setTimeout(look, 500, n + 1); else if (!saved) $('zeg').textContent = 'Staat alleen in dit tabblad. Download voor je het sluit.'; };
      const r = indexedDB.open('__ghk_opname', 1);
      r.onerror = no;
      r.onupgradeneeded = function() { r.transaction.abort(); };
      r.onsuccess = function() {
        try { const q = r.result.transaction('meta').objectStore('meta').get(data.id); q.onerror = no; q.onsuccess = function() { r.result.close(); if (!q.result) return no(); if (!saved) $('zeg').textContent = 'Bewaard bij Opnemen tot ' + new Date(data.until).toLocaleDateString('nl', { weekday: 'long', day: 'numeric', month: 'long' }) + '.'; saved = true; }; }
        catch (_) { r.result.close(); no(); }
      };
    })(0);
    addEventListener('beforeunload', function(e) { if (!saved && P) e.preventDefault(); });

    // Every kept part is decoded and encoded again, so a cut is exact to the picture. The sound is copied.
    async function make(rate, k, say) {
      const list = kept(), V = P.index.v, w = Math.round(P.w * k / 2) * 2, h = Math.round(P.h * k / 2) * 2, chunks = [], out = [];
      let desc = null, bad = null, done = 0, base = 0, lastKey = -1e9, part = null;
      const cv = k < 1 ? new OffscreenCanvas(w, h) : null, cx = cv && cv.getContext('2d', { alpha: false });
      if (cx) cx.imageSmoothingQuality = 'high';
      const enc = new VideoEncoder({ error: function(e) { bad = e; }, output: function(c, m) {
        if (m && m.decoderConfig && m.decoderConfig.description && !desc) { const d = m.decoderConfig.description; desc = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); }
        const b = new Uint8Array(c.byteLength); c.copyTo(b); out.push([b, c.timestamp, c.type === 'key']);
      } });
      const conf = { codec: P.codec, width: w, height: h, bitrate: Math.round(rate), framerate: P.fps, latencyMode: 'realtime', avc: { format: 'avc' }, hardwareAcceleration: 'prefer-hardware' };
      if (!(await VideoEncoder.isConfigSupported(conf)).supported) conf.hardwareAcceleration = 'no-preference';
      enc.configure(conf);
      const all = total() * 1e6;
      const dec = new VideoDecoder({ error: function(e) { bad = e; }, output: function(f) {
        const t = f.timestamp;
        if (bad || t < part[0] - 100 || t >= part[1]) { f.close(); return; }
        const to = Math.max(0, Math.round(base + t - part[0])), key = to - lastKey >= 1e6;
        if (key) lastKey = to;
        let n;
        if (cv) { cx.drawImage(f, 0, 0, w, h); n = new VideoFrame(cv, { timestamp: to }); } else n = new VideoFrame(f, { timestamp: to });
        f.close(); enc.encode(n, { keyFrame: key }); n.close(); done = to;
      } });
      const A = [];
      for (const p of list) {
        part = [p[0] * 1e6, p[1] * 1e6];
        let i = 0; V.forEach(function(s, n) { if (s[2] && s[1] <= part[0] + 100) i = n; });
        dec.configure({ codec: P.codec, codedWidth: P.w, codedHeight: P.h, description: new Uint8Array(P.desc) });
        while (i < V.length && V[i][1] < part[1]) {
          let j = i + 1; while (j < V.length && !V[j][2]) j++; // one group from the file at a time
          const from = V[i][3], buf = await P.blob.slice(from, V[j - 1][3] + V[j - 1][0]).arrayBuffer();
          for (; i < j && V[i][1] < part[1]; i++) {
            while (!bad && (dec.decodeQueueSize > 12 || enc.encodeQueueSize > 12)) await new Promise(function(r) { setTimeout(r, 2); });
            if (bad) throw bad;
            dec.decode(new EncodedVideoChunk({ type: V[i][2] ? 'key' : 'delta', timestamp: V[i][1], data: new Uint8Array(buf, V[i][3] - from, V[i][0]) }));
          }
          say(Math.min(99, Math.round(done / all * 100)));
        }
        await dec.flush();
        P.index.a.forEach(function(s) { if (s[1] >= part[0] && s[1] + 21000 <= part[1]) A.push([s[0], Math.round(base + s[1] - part[0]), P.blob.slice(s[2], s[2] + s[0])]); });
        base += part[1] - part[0];
      }
      await enc.flush();
      if (bad) throw bad;
      enc.close(); dec.close();
      out.forEach(function(s) { if (s[2] || !chunks.length) chunks.push({ v: [], a: [], vb: [], ab: [], t: s[1] }); const c = chunks[chunks.length - 1]; c.v.push([s[0].length, s[1], s[2]]); c.vb.push(s[0]); });
      let n = 0;
      A.forEach(function(s) { while (n + 1 < chunks.length && chunks[n + 1].t <= s[1]) n++; chunks[n].a.push([s[0], s[1]]); chunks[n].ab.push(s[2]); });
      chunks.forEach(function(c) { c.vb = new Blob(c.vb); c.ab = new Blob(c.ab); });
      return mux({ w: w, h: h, desc: desc, adesc: P.adesc && new Uint8Array(P.adesc), chunks: chunks }).blob;
    }
    async function result(max, say) {
      const len = total(), whole = len > P.dur - 0.03, own = P.size * 8 / P.dur;
      if (whole && (!max || P.size < max * 1e6)) return P.blob;
      if (!max) return make(Math.max(own * 1.15, 1e6), 1, say);
      let rate = Math.min(own * 1.15, (max * 0.93e6 * 8) / len - (P.adesc ? 130000 : 0)), best = null;
      if (rate < 60000) throw Error('Te lang voor ' + max + ' MB. Knip er een stuk af.');
      for (let i = 0; i < 4; i++) { // the video card does not keep to the size exactly
        const k = Math.min(1, Math.max(0.25, Math.sqrt(rate / (P.w * P.h * P.fps * 0.035))));
        best = await make(rate, k > 0.92 ? 1 : k, say);
        if (best.size < max * 1e6) return best;
        rate *= max * 0.93e6 / best.size;
      }
      throw Error('Het lukt niet onder ' + max + ' MB. Knip er een stuk af.');
    }
    $('klaar').onclick = async function() {
      busy = true; vid.pause(); draw();
      const b = this, t0 = performance.now();
      try {
        const blob = await result(+$('maat').value, function(p) { b.textContent = 'Bezig ' + p + '%'; });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = ($('naam').value.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'video') + '.mp4'; a.click();
        setTimeout(function() { URL.revokeObjectURL(a.href); }, 60000);
        saved = true; $('zeg').textContent = 'Gedownload: ' + (blob.size / 1048576).toFixed(1) + ' MB';
        window.__laatste = { blob: blob, ms: performance.now() - t0 };
      } catch (e) { console.error(e); $('zeg').textContent = 'Mislukt: ' + (e.message || e); }
      busy = false; b.textContent = 'Downloaden'; draw();
    };
  }

  // ── Panel ──
  let _panel = null, _catch = ''; // _catch: the key that is being chosen
  const mb = function() { const w = _seg ? _seg.w : innerWidth, h = _seg ? _seg.h : innerHeight; const s = _seg ? [w, h] : sizeFor(w, h); return (rateFor(s[0], s[1]) + 128000) / 8 / 1048576; };
  function draw() {
    if (!_panel || _panel.style.display === 'none') return;
    const q = function(s) { return _panel.querySelector(s); }, h = Math.min(_set.len, held());
    q('#__op_aan').checked = _set.on;
    q('#__op_stand').textContent = !_set.on ? 'Uit' : _why || (h < 1 ? 'Wacht op een kamer' : mmss(h) + ' klaar om op te slaan' + (_slow && !_rec ? ', minder beelden omdat je spel traag is' : ''));
    q('#__op_stip').className = _set.on && !_why && performance.now() * 1000 - _lastAt < SEC ? 'op' : '';
    q('#__op_save').disabled = h < 1.5; q('#__op_save').textContent = 'Opslaan (' + _set.key + ')';
    q('#__op_rec').textContent = _rec ? 'Opname stoppen (' + _set.recKey + ')' : 'Opname starten (' + _set.recKey + ')'; q('#__op_rec').classList.toggle('bezig', !!_rec);
    ['key', 'recKey'].forEach(function(k) { q('[data-toets=' + k + ']').textContent = _catch === k ? 'Druk een toets' : _set[k]; });
    q('#__op_mb').textContent = 'Ongeveer ' + Math.round(mb() * 60) + ' MB per minuut, hoogstens ' + Math.round(mb() * _set.len) + ' MB.';
    ['len', 'height', 'fps', 'q'].forEach(function(k) { const e = q('[data-k=' + k + ']'); if (document.activeElement !== e) e.value = String(_set[k]); });
    ['chat', 'hud', 'sound', 'open'].forEach(function(k) { q('[data-t=' + k + ']').checked = _set[k]; });
    const box = q('#__op_lijst'), left = function(c) { const n = Math.ceil((c.at + WEEK - Date.now()) / 86400000); return n > 1 ? 'nog ' + n + ' dagen' : 'nog 1 dag'; }, sig = _clips.map(function(c) { return c.id + left(c); }).join();
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig; box.textContent = '';
      _clips.forEach(function(c) {
        const row = document.createElement('div'); row.className = '__op_clip';
        row.innerHTML = '<button type="button" class="open"><span></span><i></i></button><button type="button" class="weg" title="Verwijderen" aria-label="Verwijderen">&times;</button>';
        row.querySelector('span').textContent = c.name; row.querySelector('i').textContent = mmss(c.dur) + ', ' + Math.max(1, Math.round(c.size / 1048576)) + ' MB, ' + left(c);
        row.firstChild.onclick = function() { show(c); };
        const x = row.lastChild;
        x.onclick = function() { if (x.dataset.zeker) { forget(c.id); return; } x.dataset.zeker = 1; x.textContent = 'Zeker?'; setTimeout(function() { delete x.dataset.zeker; x.innerHTML = '&times;'; }, 3000); };
        box.appendChild(row);
      });
    }
  }
  function set(on) {
    _set.on = !!on; _set.zelf = true; keep(); _why = '';
    if (_rec) { if (_set.on) listen(); } // goes on until F10
    else if (!_set.on) { stop(); deaf(); _segs = []; window.__ghk_opnameScherm.stop(); } else { _retry = 0; listen(); find(); }
    if (window.Gheloo) window.Gheloo.setActive('opname_aan', _set.on);
    draw();
  }
  function build() {
    if (document.getElementById('__op_panel')) return;
    const style = document.createElement('style');
    style.textContent = '#__op_panel{position:fixed;top:16px;right:16px;width:310px;z-index:1000;user-select:none;font:12px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}#__op_panel *{box-sizing:border-box}' +
      '#__op_panel .kaart{background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}#__op_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move;font:600 13px system-ui}#__op_hdr span:first-child{flex:1}#__op_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}#__op_close:hover{color:#eceefb}' +
      '#__op_body{padding:12px 14px;display:flex;flex-direction:column;gap:9px;max-height:calc(100vh - 90px);overflow:auto}#__op_panel .rij{display:flex;align-items:center;gap:8px;min-height:24px}#__op_panel .rij>span:first-child{flex:1}#__op_panel .stil{color:#82849a;line-height:1.4}' +
      '#__op_stip{width:9px;height:9px;border-radius:50%;background:#82849a;flex:none}#__op_stip.op{background:#e74c3c}#__op_stand{font-weight:600}' +
      '#__op_panel select,.__op_key{width:138px;font:inherit;color:#eceefb;background:#1c1e2a;border:1px solid #23252f;border-radius:8px;padding:5px 8px;text-align:left}.__op_key{cursor:pointer}' +
      '#__op_rec{font:600 12px system-ui;padding:9px 10px;border-radius:8px;border:none;cursor:pointer;color:#eceefb;background:#23252f}#__op_rec:hover{filter:brightness(1.15)}#__op_rec.bezig{background:#c0392b;color:#fff}' +
      '#__op_bezig{position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:100000;display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:14px;background:#12131A;border:1px solid #23252f;color:#eceefb;font:12px system-ui;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.5)}#__op_bezig i{width:9px;height:9px;border-radius:50%;background:#82849a}#__op_bezig.op i{background:#e74c3c}#__op_bezig b{font-variant-numeric:tabular-nums}#__op_bezig span{color:#82849a}' +
      '#__op_save{font:600 12px system-ui;padding:9px 10px;border-radius:8px;border:none;cursor:pointer;color:#0A0B10;background:#A6B0FF}#__op_save:hover{filter:brightness(1.08)}#__op_save:disabled{opacity:.45;cursor:default;filter:none}' +
      '#__op_panel input[type=checkbox]{appearance:none;width:34px;height:18px;margin:0;border-radius:9px;background:#23252f;position:relative;cursor:pointer;transition:background .2s;flex:none}#__op_panel input[type=checkbox]::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#eceefb;transition:transform .2s}#__op_panel input[type=checkbox]:checked{background:#6C7CFF}#__op_panel input[type=checkbox]:checked::after{transform:translateX(16px)}' +
      '#__op_panel :is(button,select,input):focus-visible{outline:2px solid #6C7CFF;outline-offset:2px}#__op_lijst{display:flex;flex-direction:column;gap:5px;max-height:190px;overflow:auto;flex:none}.__op_clip{display:flex;flex:none;background:#1c1e2a;border:1px solid #23252f;border-radius:8px;overflow:hidden}.__op_clip:hover{border-color:#6C7CFF}.__op_clip button{font:inherit;color:#eceefb;background:none;border:none;cursor:pointer;padding:7px 9px}.__op_clip .open{flex:1;min-width:0;text-align:left;display:flex;flex-direction:column;gap:2px}.__op_clip span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__op_clip i{font-style:normal;color:#82849a}.__op_clip .weg{color:#82849a}.__op_clip .weg:hover{color:#e74c3c}#__op_panel .__op_clip button:focus-visible{outline-offset:-2px}' +
      '#__op_toast{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:100000;display:flex;flex-direction:column;gap:2px;padding:10px 16px;border-radius:10px;background:#12131A;border:1px solid #23252f;color:#eceefb;font:12px system-ui;box-shadow:0 8px 24px rgba(0,0,0,.5)}#__op_toast span{color:#82849a}';
    document.head.appendChild(style);
    const pick = function(k, list) { return '<select data-k="' + k + '">' + list.map(function(o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select>'; };
    const row = function(label, control) { return '<label class="rij"><span>' + label + '</span>' + control + '</label>'; };
    const p = _panel = document.createElement('div');
    p.id = '__op_panel'; p.style.display = 'none';
    p.innerHTML = '<div class="kaart"><div id="__op_hdr"><span>Opnemen</span><span id="__op_close">&times;</span></div><div id="__op_body">' +
      '<label class="rij"><i id="__op_stip"></i><span id="__op_stand" style="flex:1"></span><input type="checkbox" id="__op_aan" aria-label="Altijd opnemen"></label><button type="button" id="__op_save"></button><button type="button" id="__op_rec"></button>' +
      row('Bewaar de laatste', pick('len', LENGTHS.map(function(n) { return [n, n < 60 ? n + ' seconden' : n / 60 + (n === 60 ? ' minuut' : ' minuten')]; }))) +
      row('Formaat', pick('height', HEIGHTS.map(function(n) { return [n, n ? n + 'p' : 'Zoals je scherm']; }))) +
      row('Beelden per seconde', pick('fps', [[30, '30'], [60, '60']])) + row('Kwaliteit', pick('q', [['laag', 'Laag'], ['normaal', 'Normaal'], ['hoog', 'Hoog'], ['max', 'Hoogste']])) +
      '<div class="stil" id="__op_mb"></div>' + row('Vensters, balken en muis', '<input type="checkbox" data-t="hud">') + row('Chatballonnen', '<input type="checkbox" data-t="chat">') + row('Geluid van het hotel', '<input type="checkbox" data-t="sound">') + row('Knippagina meteen openen', '<input type="checkbox" data-t="open">') +
      '<div class="rij"><span>Toets: laatste minuten</span><button type="button" class="__op_key" data-toets="key"></button></div><div class="rij"><span>Toets: opname</span><button type="button" class="__op_key" data-toets="recKey"></button></div><div id="__op_lijst"></div><div class="stil">In je video staat niets van Gheloo: de vensters zien eruit zoals het hotel ze maakt. Opgeslagen video\'s blijven 7 dagen in deze browser en gaan dan vanzelf weg.</div></div></div>';
    document.body.appendChild(p);
    window.__ghk_makeDraggable(p, p.querySelector('#__op_hdr'), '__ghk_op_pos', function(e) { return e.target.id === '__op_close'; });
    p.querySelector('#__op_close').onclick = function() { p.style.display = 'none'; };
    p.querySelector('#__op_aan').onchange = function() { set(this.checked); };
    p.querySelector('#__op_save').onclick = function() { this.blur(); save(); };
    p.querySelector('#__op_rec').onclick = function() { this.blur(); record(); };
    p.querySelectorAll('.__op_key').forEach(function(b) { b.onclick = function() { _catch = _catch === b.dataset.toets ? '' : b.dataset.toets; draw(); }; });
    p.querySelectorAll('[data-k]').forEach(function(s) { s.onchange = function() {
      const k = s.dataset.k; _set[k] = k === 'q' ? s.value : +s.value; keep(); s.blur();
      if (k === 'len') trim(); else if (_rec) _rec.later = true; else { stop(); _retry = 0; } // the rest starts a new video
      draw();
    }; });
    p.querySelectorAll('[data-t]').forEach(function(s) { s.onchange = function() { _set[s.dataset.t] = s.checked; keep(); if (s.dataset.t === 'sound') { if (s.checked) listen(); else deaf(); } if (s.dataset.t === 'hud' && !s.checked) window.__ghk_opnameScherm.stop(); draw(); }; });
    setInterval(draw, 500);
    if (window.Gheloo) window.Gheloo.setActive('opname_aan', _set.on);
  }
  window.addEventListener('keydown', function(e) {
    const mod = /^(Control|Alt|Shift|Meta|AltGraph)$/.test(e.key), name = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + (e.key.length === 1 ? e.key.toUpperCase() : e.key);
    if (_catch) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (mod) return;
      const which = _catch, other = which === 'key' ? 'recKey' : 'key';
      _catch = '';
      if (name === _set[other]) { toast('Die toets is al bezet', 'Kies een andere.'); draw(); return; }
      if (/^(F\d{1,2}|Pause|ScrollLock|Insert)$/.test(e.key) && !/^(F5|F11|F12)$/.test(e.key) || (e.ctrlKey || e.altKey) && e.key !== 'Escape') { _set[which] = name; keep(); }
      else if (e.key !== 'Escape') toast('Die toets kan niet', 'Kies een F-toets, of iets met Ctrl of Alt.');
      draw(); return;
    }
    const rec = name === _set.recKey;
    if (!mod && !rec && name === _set.key && !_set.on && !_rec && !e.repeat) { toast('Terugkijken staat uit', 'Zet Opnemen aan in het Gheloo-menu, of druk op ' + _set.recKey + ' voor een gewone opname.'); return; }
    if (mod || !rec && (!live() || name !== _set.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) { if (rec) record(); else save(); }
  }, true);

  // Chat that Gheloo shows only to you
  function chatWatch() {
    const real = window.sendPacket;
    if (typeof real !== 'function' || real.__ghk_op) return;
    window.sendPacket = function(dir, id, text) {
      if (dir === 'IN' && window.PKT && /^(Chat|Shout|Whisper)$/.test(window.shortName(window.PKT.IN[id] || '', 'IN'))) { const m = /\{s:"((?:[^"\\]|\\.)*)"\}/.exec(text); if (m) _own.push([m[1].replace(/\\(.)/g, '$1'), performance.now()]); }
      if (dir === 'IN' && window.PKT && /^(ObjectAdd|ItemAdd)$/.test(window.shortName(window.PKT.IN[id] || '', 'IN'))) { // a furni that the server did not send
        const m = /^\{[is]:"?(-?\d+)/.exec(text), c = /ItemAdd/.test(window.PKT.IN[id]) ? 20 : 10;
        if (m) _ghosts.set(c + ':' + m[1], [c, +m[1], performance.now(), false]);
      }
      return real.apply(this, arguments);
    };
    window.sendPacket.__ghk_op = true;
  }
  window.__ghk_opname = { on: function() { return _set.on; }, set: set, save: function() { return save(); }, record: record, busy: function() { return _rec ? recorded() : -1; }, clips: function() { return _clips; }, list: list, show: show, forget: forget, settings: _set, stat: function() { return Object.assign({ held: held(), why: _why, seg: _segs.map(function(s) { return [s.w, s.h, s.gops.length]; }), queue: _enc && _enc.encodeQueueSize, hw: _seg && _seg.conf.hardwareAcceleration, audio: _audio && _audio.ctx && _audio.ctx.state }, _stat); }, pic: _pic, draw: draw };
  const init = function() { chatWatch(); build(); if (_set.on) listen(); setInterval(find, 500); const early = setInterval(function() { find(); if (watchModels.done && watchLayers.done) clearInterval(early); }, 50); list(); setInterval(list, 600000); };
  if (window.__ghk_ready) window.__ghk_ready(init); else window.addEventListener('DOMContentLoaded', init);
})();

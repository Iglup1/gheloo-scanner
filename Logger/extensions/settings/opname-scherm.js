// The hotel's own windows and bars for settings/opname.js, as they are without Gheloo.
//  - A hidden frame holds a copy of the page with only the stylesheets of the hotel. React keeps on every element
//    which class, style and text the hotel gave it; the copy is made from that. What React does not know was
//    added by Gheloo and is left out, what Gheloo hid or moved is back in its place
//  - The copy is painted on canvases, a few milliseconds per frame: one per window, one for everything else.
//    A window that is dragged is not painted again, and neither is one in which nothing changed. The copying is
//    spread over frames too, and the canvases are used again: new ones every time made the game stutter (2026-12-27)
(function() {
  if (window.__ghk_uit && window.__ghk_uit('opname')) return; // hidden in the menu = off
  if (window.__ghk_opnameScherm) return;
  const now = function() { return performance.now(); };

  // ── Painting html on a canvas ── also used for the chat balloons
  const _images = new Map();
  function image(url) {
    let i = _images.get(url);
    if (!i) {
      if (_images.size > 1500) _images.clear();
      i = new Image(); if (!/^(data|blob):/.test(url)) i.crossOrigin = 'anonymous';
      i.src = url; _images.set(url, i);
    }
    return i;
  }
  const num = function(v) { return parseFloat(v) || 0; };
  const clear = function(c) { return !c || c === 'transparent' || /^rgba\(.*, 0\)$/.test(c); };
  const urlOf = function(css) { const m = /^url\("?(.*?)"?\)$/.exec(css); return m ? m[1] : null; };
  function parts(text) { // at the commas outside brackets
    const out = []; let deep = 0, from = 0;
    for (let i = 0; i < text.length; i++) { const c = text[i]; if (c === '(') deep++; else if (c === ')') deep--; else if (c === ',' && !deep) { out.push(text.slice(from, i).trim()); from = i + 1; } }
    out.push(text.slice(from).trim());
    return out;
  }
  function four(text) { const p = text.replace('fill', '').trim().split(/\s+/); return [p[0], p[1] || p[0], p[2] || p[0], p[3] || p[1] || p[0]]; }
  function shape(g, x, y, w, h, r) { if (w <= 0 || h <= 0) return; if (r.some(Boolean)) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function corners(s, w, h, less) {
    return [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(function(v) { const r = /%/.test(v) ? num(v) / 100 * Math.min(w, h) : num(v); return Math.max(0, Math.min(r, w / 2, h / 2) - (less || 0)); });
  }
  function frame(g, i, x, y, w, h, s) { // border-image
    const iw = i.naturalWidth, ih = i.naturalHeight, bw = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(parseFloat);
    const px = function(v, k, auto) { return /px$/.test(v) ? parseFloat(v) : v === 'auto' ? auto : /%$/.test(v) ? parseFloat(v) / 100 * (k % 2 ? w : h) : parseFloat(v) * bw[k]; };
    const cut = four(s.borderImageSlice).map(function(v, k) { return /%$/.test(v) ? parseFloat(v) / 100 * (k % 2 ? iw : ih) : parseFloat(v); });
    const out = four(s.borderImageOutset).map(function(v, k) { return px(v, k, 0); }), wide = four(s.borderImageWidth).map(function(v, k) { return px(v, k, cut[k]); });
    x -= out[3]; y -= out[0]; w += out[1] + out[3]; h += out[0] + out[2];
    const rep = s.borderImageRepeat.split(' '), tx = rep[0] !== 'stretch', ty = (rep[1] || rep[0]) !== 'stretch';
    const sx = [0, cut[3], iw - cut[1], iw], sy = [0, cut[0], ih - cut[2], ih], dx = [x, x + wide[3], x + w - wide[1], x + w], dy = [y, y + wide[0], y + h - wide[2], y + h];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      if (r === 1 && c === 1 && !/fill/.test(s.borderImageSlice)) continue;
      const a = sx[c], b = sy[r], sw = sx[c + 1] - a, sh = sy[r + 1] - b, X = dx[c], Y = dy[r], dw = dx[c + 1] - X, dh = dy[r + 1] - Y;
      if (!(sw > 0 && sh > 0 && dw > 0 && dh > 0)) continue;
      const kx = (r === 2 ? wide[2] / cut[2] : wide[0] / cut[0]) || 1, ky = (c === 2 ? wide[1] / cut[1] : wide[3] / cut[3]) || 1;
      const ww = c === 1 && tx ? sw * kx : dw, hh = r === 1 && ty ? sh * ky : dh;
      if (ww === dw && hh === dh) { g.drawImage(i, a, b, sw, sh, X, Y, dw, dh); continue; }
      g.save(); g.beginPath(); g.rect(X, Y, dw, dh); g.clip();
      const x0 = ww === dw ? X : X + dw / 2 - ww / 2 - Math.ceil((dw - ww) / 2 / ww) * ww, y0 = hh === dh ? Y : Y + dh / 2 - hh / 2 - Math.ceil((dh - hh) / 2 / hh) * hh;
      for (let v = y0; v < Y + dh; v += hh) for (let q = x0; q < X + dw; q += ww) g.drawImage(i, a, b, sw, sh, q, v, ww, hh);
      g.restore();
    }
  }
  function gradient(g, css, x, y, w, h) {
    const m = /^(repeating-)?linear-gradient\((.*)\)$/.exec(css);
    if (!m) return null;
    const p = parts(m[2]);
    let deg = 180;
    if (/deg$/.test(p[0])) deg = num(p.shift()); else if (/^to /.test(p[0])) { const t = p.shift(); deg = { 'to top': 0, 'to right': 90, 'to bottom': 180, 'to left': 270, 'to top right': 45, 'to right top': 45, 'to bottom right': 135, 'to right bottom': 135, 'to bottom left': 225, 'to left bottom': 225, 'to top left': 315, 'to left top': 315 }[t]; }
    const a = deg * Math.PI / 180, len = Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)), dx = Math.sin(a) * len / 2, dy = -Math.cos(a) * len / 2, cx = x + w / 2, cy = y + h / 2;
    const stops = [];
    p.forEach(function(t) { const q = /^(.*?\)|\S+)\s*(.*)$/.exec(t), at = q[2] ? q[2].split(/\s+/) : [null]; at.forEach(function(v) { stops.push([v === null ? null : /%$/.test(v) ? num(v) / 100 : num(v) / len, q[1]]); }); });
    if (!stops.length) return null;
    if (stops[0][0] === null) stops[0][0] = 0;
    if (stops[stops.length - 1][0] === null) stops[stops.length - 1][0] = 1;
    stops.forEach(function(s, i) { if (s[0] !== null) return; let j = i; while (stops[j][0] === null) j++; s[0] = stops[i - 1][0] + (stops[j][0] - stops[i - 1][0]) / (j - i + 1); });
    const f = g.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy), end = stops[stops.length - 1][0];
    const add = function(at, c) { if (at >= 0 && at <= 1) f.addColorStop(at, c); };
    if (m[1] && end > 0 && end < 1) { for (let n = 0; n * end < 1 && n < 200; n++) stops.forEach(function(s) { add(n * end + s[0], s[1]); }); }
    else stops.forEach(function(s) { f.addColorStop(Math.max(0, Math.min(1, s[0])), s[1]); });
    return f;
  }
  function backs(g, s, x, y, w, h, r, job) { // background colour and pictures
    const fill = function(c) { g.fillStyle = c; g.beginPath(); shape(g, x, y, w, h, r); g.fill(); };
    if (!clear(s.backgroundColor)) fill(s.backgroundColor);
    if (s.backgroundImage === 'none') return;
    const list = parts(s.backgroundImage), sizes = parts(s.backgroundSize), places = parts(s.backgroundPosition), reps = parts(s.backgroundRepeat);
    for (let n = list.length - 1; n >= 0; n--) {
      const z = sizes[n % sizes.length].split(' '), p = places[n % places.length].split(/ (?![^(]*\))/), rep = reps[n % reps.length], url = urlOf(list[n]);
      let i = null, bw = w, bh = h;
      if (url) { i = image(url); if (!i.complete) { job.wait = true; continue; } if (!i.naturalWidth) { job.lost++; continue; } bw = i.naturalWidth; bh = i.naturalHeight; }
      if (z[0] === 'contain' || z[0] === 'cover') { const k = Math[z[0] === 'cover' ? 'max' : 'min'](w / bw, h / bh); bw *= k; bh *= k; }
      else if (z[0] !== 'auto' || z[1] && z[1] !== 'auto') { const len = function(v, all) { return v === 'auto' ? 0 : /%$/.test(v) ? num(v) / 100 * all : num(v); }, a = len(z[0], w), b = len(z[1] || 'auto', h), q = bw / bh; bw = a || b * q; bh = b || a / q; }
      if (!(bw > 0 && bh > 0)) continue;
      if (p.length === 4) { const from = function(side, v, free) { return side === 'right' || side === 'bottom' ? free - (/%$/.test(v) ? num(v) / 100 * free : num(v)) : /%$/.test(v) ? num(v) / 100 * free : num(v); }; const l = from(p[0], p[1], w - bw), t = from(p[2], p[3], h - bh); p.length = 0; p.push(l + 'px', t + 'px'); }
      const place = function(v, free) { const c = /^calc\((-?[\d.]+)% ([+-]) ([\d.]+)px\)$/.exec(v); return c ? c[1] / 100 * free + (c[2] === '-' ? -c[3] : +c[3]) : /%$/.test(v) ? num(v) / 100 * free : num(v); };
      const px = place(p[0], w - bw), py = place(p[1] || '50%', h - bh), rx = /^repeat(-x)?( |$)/.test(rep), ry = /^repeat$|repeat-y|^\S+ repeat$/.test(rep);
      g.save(); g.beginPath(); shape(g, x, y, w, h, r); g.clip();
      g.imageSmoothingEnabled = s.imageRendering !== 'pixelated';
      for (let v = ry ? py - Math.ceil(py / bh) * bh : py, m = 0; v < h && m < 400; v += bh, m++) {
        for (let q = rx ? px - Math.ceil(px / bw) * bw : px, c = 0; q < w && c < 400; q += bw, c++) {
          if (i) g.drawImage(i, x + q, y + v, bw, bh); else { const f = gradient(g, list[n], x + q, y + v, bw, bh); if (f) { g.fillStyle = f; g.fillRect(x + q, y + v, bw, bh); } }
          if (!rx) break;
        }
        if (!ry) break;
      }
      g.restore();
    }
  }
  function shadows(g, text, x, y, w, h, r, inside) {
    if (!text || text === 'none') return;
    parts(text).reverse().forEach(function(t) {
      const m = /^(.*?\)|\S+)\s+(-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px ?(-?[\d.]+)?p?x?( inset)?/.exec(t);
      if (!m || !!m[6] !== inside || clear(m[1])) return;
      const dx = +m[2], dy = +m[3], blur = +m[4], more = +(m[5] || 0);
      g.save(); g.beginPath();
      if (inside) {
        shape(g, x, y, w, h, r); g.clip();
        g.beginPath(); g.rect(x - 50, y - 50, w + 100, h + 100); shape(g, x + dx + more, y + dy + more, w - 2 * more, h - 2 * more, r.map(function(v) { return Math.max(0, v - more); }));
        g.fillStyle = m[1]; if (blur) g.filter = 'blur(' + blur / 2 + 'px)'; g.fill('evenodd');
      } else {
        g.rect(x - 200, y - 200, w + 400, h + 400); shape(g, x, y, w, h, r); g.clip('evenodd');
        const k = g.getTransform().a;
        g.shadowColor = m[1]; g.shadowBlur = blur * k; g.shadowOffsetX = (dx + 10000) * k; g.shadowOffsetY = dy * k;
        g.fillStyle = '#000'; g.beginPath(); shape(g, x - more - 10000, y - more, w + 2 * more, h + 2 * more, r); g.fill();
      }
      g.restore();
    });
  }
  function borders(g, s, x, y, w, h, r) {
    const side = ['Top', 'Right', 'Bottom', 'Left'].map(function(n) { const st = s['border' + n + 'Style']; return [st === 'none' || st === 'hidden' ? 0 : num(s['border' + n + 'Width']), s['border' + n + 'Color'], st]; });
    if (!side.some(function(b) { return b[0] && !clear(b[1]); })) return;
    const a = side[0];
    if (side.every(function(b) { return b[0] === a[0] && b[1] === a[1]; })) {
      g.beginPath(); shape(g, x, y, w, h, r);
      if (/dash|dot/.test(a[2])) { g.beginPath(); g.setLineDash(a[2] === 'dotted' ? [a[0], a[0]] : [a[0] * 3, a[0] * 2]); shape(g, x + a[0] / 2, y + a[0] / 2, w - a[0], h - a[0], r); g.strokeStyle = a[1]; g.lineWidth = a[0]; g.stroke(); g.setLineDash([]); return; }
      shape(g, x + a[0], y + a[0], w - 2 * a[0], h - 2 * a[0], r.map(function(v) { return Math.max(0, v - a[0]); }));
      g.fillStyle = a[1]; g.fill('evenodd');
      return;
    }
    const X = x + w, Y = y + h, t = side[0][0], ri = side[1][0], b = side[2][0], l = side[3][0];
    const shapes = [[x, y, X, y, X - ri, y + t, x + l, y + t], [X, y, X, Y, X - ri, Y - b, X - ri, y + t], [X, Y, x, Y, x + l, Y - b, X - ri, Y - b], [x, Y, x, y, x + l, y + t, x + l, Y - b]];
    g.save(); g.beginPath(); shape(g, x, y, w, h, r); g.clip();
    side.forEach(function(c, i) { if (!c[0] || clear(c[1])) return; const q = shapes[i]; g.fillStyle = c[1]; g.beginPath(); g.moveTo(q[0], q[1]); g.lineTo(q[2], q[3]); g.lineTo(q[4], q[5]); g.lineTo(q[6], q[7]); g.fill(); });
    g.restore();
  }
  function pen(g, s) {
    g.font = s.fontStyle + ' ' + s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
    g.fillStyle = s.color; g.textBaseline = 'alphabetic'; g.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing;
    const m = g.measureText('Hg');
    return [m.fontBoundingBoxAscent, m.fontBoundingBoxAscent + m.fontBoundingBoxDescent];
  }
  function write(g, s, text, x, y, line) {
    if (s.textShadow !== 'none') parts(s.textShadow).reverse().forEach(function(t) {
      const m = /^(.*?\)|\S+) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/.exec(t);
      if (!m) return;
      g.save(); g.fillStyle = m[1]; if (+m[4]) g.filter = 'blur(' + m[4] / 2 + 'px)'; g.fillText(text, x + +m[2], y + +m[3]); g.restore();
    });
    g.fillText(text, x, y);
    if (line) g.fillRect(x, Math.round(y + 1.5), g.measureText(text).width, Math.max(1, Math.round(num(s.fontSize) / 14)));
  }
  function words(g, node, s, ox, oy, line, edge) {
    const f = pen(g, s), up = f[0], tall = f[1], range = node.ownerDocument.createRange(), keep = /pre/.test(s.whiteSpace);
    const form = function(t) { return s.textTransform === 'uppercase' ? t.toUpperCase() : s.textTransform === 'lowercase' ? t.toLowerCase() : s.textTransform === 'capitalize' ? t.replace(/(^|\s)\S/g, function(c) { return c.toUpperCase(); }) : t; };
    const put = function(t, x, y, h) {
      t = form(t);
      if (!t.trim()) return;
      if (edge !== null && x + g.measureText(t).width > edge + 0.6) { // text-overflow: ellipsis
        while (t && x + g.measureText(t + '…').width > edge) t = t.slice(0, -1);
        t += '…';
      }
      write(g, s, t, x - ox, y - oy + (h - tall) / 2 + up, line);
    };
    range.selectNodeContents(node);
    const all = range.getClientRects();
    if (!all.length) return;
    if (all.length === 1) { const t = keep ? node.data : node.data.replace(/\s+/g, ' '); put(node.previousSibling ? t : t.trimStart(), all[0].left, all[0].top, all[0].height); return; }
    let text = '', lx = 0, ly = null, lh = 0, i = 0;
    for (const ch of node.data) {
      range.setStart(node, i); range.setEnd(node, i += ch.length);
      const r = range.getClientRects()[0];
      if (!r || !r.width) { if (text && !/\s/.test(ch)) text += ch; continue; }
      if (ly === null || Math.abs(r.top - ly) > 3) { if (ly !== null) put(text, lx, ly, lh); text = ''; lx = r.left; ly = r.top; lh = r.height; }
      text += /\s/.test(ch) ? ' ' : ch;
    }
    if (ly !== null) put(text, lx, ly, lh);
  }
  function field(g, el, s, x, y, w, h) { // what stands in an input
    const type = el.type, view = el.ownerDocument.defaultView;
    if (type === 'checkbox' || type === 'radio') {
      if (s.appearance === 'none') return;
      const r = type === 'radio' ? w / 2 : 2;
      g.beginPath(); g.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, r); g.fillStyle = el.checked ? '#0075ff' : '#fff'; g.fill(); g.strokeStyle = el.checked ? '#0075ff' : '#767676'; g.lineWidth = 1; g.stroke();
      if (el.checked) { g.beginPath(); if (type === 'radio') { g.fillStyle = '#fff'; g.arc(x + w / 2, y + h / 2, w / 5, 0, 7); g.fill(); } else { g.strokeStyle = '#fff'; g.lineWidth = w / 7; g.moveTo(x + w * 0.22, y + h * 0.52); g.lineTo(x + w * 0.42, y + h * 0.72); g.lineTo(x + w * 0.78, y + h * 0.28); g.stroke(); } }
      return;
    }
    if (type === 'range') {
      const k = (el.value - (el.min || 0)) / ((el.max || 100) - (el.min || 0)) || 0, m = y + h / 2;
      g.fillStyle = '#c8ccd2'; g.beginPath(); g.roundRect(x, m - 2.5, w, 5, 2.5); g.fill(); g.fillStyle = '#0d6efd'; g.beginPath(); g.arc(x + 8 + (w - 16) * k, m, 8, 0, 7); g.fill();
      return;
    }
    const empty = !el.value && el.placeholder, st = empty ? view.getComputedStyle(el, '::placeholder') : s, text = el.tagName === 'SELECT' ? (el.selectedOptions[0] || { text: '' }).text : type === 'password' ? '•'.repeat(el.value.length) : el.value || el.placeholder || '';
    if (!text) return;
    const l = num(s.borderLeftWidth) + num(s.paddingLeft), t = num(s.borderTopWidth) + num(s.paddingTop), W = w - l - num(s.borderRightWidth) - num(s.paddingRight), H = h - t - num(s.borderBottomWidth) - num(s.paddingBottom);
    g.save(); g.beginPath(); g.rect(x + l, y, W, h); g.clip();
    const f = pen(g, s); if (empty) { g.fillStyle = st.color; g.globalAlpha *= num(st.opacity); }
    if (el.tagName === 'TEXTAREA') {
      const high = num(s.lineHeight) || f[1]; let row = 0;
      text.split('\n').forEach(function(p) { let line = ''; p.split(/(?<= )/).forEach(function(q) { if (line && g.measureText(line + q.trimEnd()).width > W) { g.fillText(line, x + l, y + t - el.scrollTop + row++ * high + (high - f[1]) / 2 + f[0]); line = ''; } line += q; }); g.fillText(line, x + l, y + t - el.scrollTop + row++ * high + (high - f[1]) / 2 + f[0]); });
    } else { const wide = g.measureText(text).width; g.fillText(text, x + l + (s.textAlign === 'center' ? Math.max(0, (W - wide) / 2) : /right|end/.test(s.textAlign) ? W - wide : -el.scrollLeft), y + t + (H - f[1]) / 2 + f[0]); }
    g.restore();
  }
  function extra(g, el, which, x, y, w, h, s0, job) { // ::before and ::after that have a place of their own
    const s = el.ownerDocument.defaultView.getComputedStyle(el, which);
    if (s.content === 'none' || s.content === 'normal' || s.display === 'none' || s.visibility === 'hidden') return;
    const W = num(s.width), H = num(s.height), bl = num(s.borderLeftWidth), bt = num(s.borderTopWidth), box = s.boxSizing === 'border-box';
    const fw = box ? W : W + bl + num(s.borderRightWidth) + num(s.paddingLeft) + num(s.paddingRight), fh = box ? H : H + bt + num(s.borderBottomWidth) + num(s.paddingTop) + num(s.paddingBottom);
    if (!fw && !fh) return;
    let X = x + num(s0.borderLeftWidth), Y = y + num(s0.borderTopWidth);
    if (s.position === 'absolute' || s.position === 'fixed') { X += num(s.left) + num(s.marginLeft); Y += num(s.top) + num(s.marginTop); }
    else { X += num(s0.paddingLeft) + num(s.marginLeft); if (which === '::after') X = x + w - num(s0.borderRightWidth) - num(s0.paddingRight) - fw; Y = y + (h - fh) / 2 + (s.position === 'relative' ? num(s.top) : 0); }
    g.save(); g.globalAlpha *= num(s.opacity);
    if (s.transform !== 'none') { const m = new DOMMatrix(s.transform), o = s.transformOrigin.split(' ').map(num); g.translate(X + o[0], Y + o[1]); g.transform(m.a, m.b, m.c, m.d, m.e, m.f); g.translate(-X - o[0], -Y - o[1]); }
    const r = corners(s, fw, fh);
    shadows(g, s.boxShadow, X, Y, fw, fh, r, false); backs(g, s, X, Y, fw, fh, r, job); shadows(g, s.boxShadow, X, Y, fw, fh, r, true); borders(g, s, X, Y, fw, fh, r);
    const t = /^"(.+)"$/.exec(s.content);
    if (t) { const f = pen(g, s); g.fillText(t[1], X + bl + num(s.paddingLeft), Y + (fh - f[1]) / 2 + f[0]); }
    g.restore();
  }
  // The pictures of the hotel's scrollbar: a script cannot ask for the style of its buttons, so from the stylesheet
  let _bars = null;
  function readBars() {
    if (_bars) return;
    _bars = {};
    document.querySelectorAll('link[rel=stylesheet]').forEach(function(l) {
      fetch(l.href).then(function(r) { return r.text(); }).then(function(css) {
        [['track', '::-webkit-scrollbar-track'], ['thumb', '::-webkit-scrollbar-thumb'], ['up', '::-webkit-scrollbar-button:vertical:start:decrement'], ['down', '::-webkit-scrollbar-button:vertical:end:increment']].forEach(function(b) {
          const at = css.indexOf('}' + b[1] + '{'); if (at < 0) return;
          _bars[b[0]] = (css.slice(at, css.indexOf('}', at + 1)).match(/url\([^)]*\)/g) || []).map(function(u) { return image(u.slice(4, -1).replace(/^["']|["']$/g, '')); });
        });
      }).catch(function() {});
    });
  }
  function bar(g, el, s, x, y, w, h) {
    const wide = el.offsetWidth - el.clientWidth - num(s.borderLeftWidth) - num(s.borderRightWidth);
    if (wide < 2 || !/auto|scroll/.test(s.overflowY)) return;
    readBars();
    const X = x + w - num(s.borderRightWidth) - wide, Y = y + num(s.borderTopWidth), H = el.clientHeight, more = el.scrollHeight > H, b = _bars, ok = function(l) { return l && l.length && l.every(function(i) { return i.complete && i.naturalWidth; }); };
    if (wide >= 15 && ok(b.track) && ok(b.thumb) && ok(b.up) && ok(b.down)) {
      const run = H - 32, long = Math.max(17, run * H / el.scrollHeight), at = Y + 16 + (more ? (run - long) * el.scrollTop / (el.scrollHeight - H) : 0);
      const tile = function(i, top, bottom) { g.save(); g.beginPath(); g.rect(X, top, wide, bottom - top); g.clip(); for (let v = top; v < bottom; v += i.naturalHeight) g.drawImage(i, X, v); g.restore(); };
      g.imageSmoothingEnabled = false;
      tile(b.track[0], Y + 16, Y + H - 16);
      g.drawImage(b.up[0], X, Y); { const d = b.down[0]; g.drawImage(d, 0, d.naturalHeight - 16, d.naturalWidth, 16, X, Y + H - 16, d.naturalWidth, 16); } // the last 16 lines of its picture
      if (more && b.thumb.length > 2) { const t = Math.round(at), e = Math.round(at + long); tile(b.thumb[2], t + 7 % b.thumb[2].naturalHeight, e); g.drawImage(b.thumb[1], X, e - b.thumb[1].naturalHeight); g.drawImage(b.thumb[0], X, t); }
      return;
    }
    if (!more) return;
    const get = function(p) { return el.ownerDocument.defaultView.getComputedStyle(el, p); }, track = get('::-webkit-scrollbar-track'), thumb = get('::-webkit-scrollbar-thumb');
    const long = Math.max(20, H * H / el.scrollHeight), at = (H - long) * el.scrollTop / (el.scrollHeight - H);
    if (!clear(track.backgroundColor)) { g.fillStyle = track.backgroundColor; g.beginPath(); shape(g, X, Y, wide, H, corners(track, wide, H)); g.fill(); }
    g.fillStyle = clear(thumb.backgroundColor) ? 'rgba(128,128,128,.6)' : thumb.backgroundColor; g.beginPath(); shape(g, X, Y + at, wide, long, corners(thumb, wide, long)); g.fill();
  }
  function grip(g, x, y) { // the corner of a window that can be made bigger
    g.lineWidth = 1;
    [['#fff', 1], ['#808080', 0]].forEach(function(c) { g.strokeStyle = c[0]; [10, 5].forEach(function(n) { g.beginPath(); g.moveTo(x - n - 1 + c[1], y - 2); g.lineTo(x - 2, y - n - 1 + c[1]); g.stroke(); }); });
  }
  // Paints el with everything in it; stops now and then, so it can be spread over frames.
  // job: { wait: a picture is still loading, lost: pictures that cannot be had, skip(el) }
  function* paint(g, el, ox, oy, job, line, edge, clip) {
    const s = el.ownerDocument.defaultView.getComputedStyle(el);
    if (s.display === 'none' || num(s.opacity) === 0 && s.opacity !== '') return;
    if (job.skip && job.skip(el)) return;
    if (++job.n % 12 === 0) yield;
    const q = el.getBoundingClientRect(), zoom = el.offsetWidth ? q.width / el.offsetWidth : 1, x = q.left - ox, y = q.top - oy, w = q.width, h = q.height;
    const cuts = s.overflowX !== 'visible' || s.overflowY !== 'visible', kids = el.childNodes;
    if (clip && w && h && (cuts || !el.firstElementChild) && (q.right < clip[0] || q.bottom < clip[1] || q.left > clip[2] || q.top > clip[3])) return;
    g.save();
    if (s.opacity !== '1') g.globalAlpha *= num(s.opacity);
    let drop = null;
    if (s.filter !== 'none') { const d = /drop-shadow\((.*?\)) (.*?)\)/.exec(s.filter); if (d) drop = d[1] + ' ' + d[2] + ' 0px'; const rest = s.filter.replace(/drop-shadow\(.*?\).*?\)/g, '').trim(); if (rest) g.filter = rest; }
    const shown = s.visibility !== 'hidden' && w > 0 && h > 0, W = w / zoom, H = h / zoom;
    if (shown && s.display !== 'contents') {
      g.save();
      if (Math.abs(zoom - 1) > 0.001) { g.translate(x, y); g.scale(zoom, zoom); g.translate(-x, -y); }
      const r = corners(s, W, H);
      if (drop) shadows(g, drop, x, y, W, H, r, false);
      shadows(g, s.boxShadow, x, y, W, H, r, false);
      if (!(s.display === 'inline' && !el.children.length && s.backgroundImage === 'none' && clear(s.backgroundColor))) backs(g, s, x, y, W, H, r, job);
      shadows(g, s.boxShadow, x, y, W, H, r, true);
      const ring = urlOf(s.borderImageSource);
      if (ring) { const i = image(ring); if (!i.complete) job.wait = true; else if (i.naturalWidth) { g.imageSmoothingEnabled = false; frame(g, i, x, y, W, H, s); } else job.lost++; } else borders(g, s, x, y, W, H, r);
      const tag = el.tagName;
      if (tag === 'IMG' && el.src) { const i = image(el.src); if (!i.complete) job.wait = true; else if (i.naturalWidth) {
        const l = num(s.borderLeftWidth) + num(s.paddingLeft), t = num(s.borderTopWidth) + num(s.paddingTop); let iw = W - l - num(s.borderRightWidth) - num(s.paddingRight), ih = H - t - num(s.borderBottomWidth) - num(s.paddingBottom), ix = x + l, iy = y + t;
        if (/contain|none|scale-down/.test(s.objectFit)) { const k = s.objectFit === 'none' ? 1 : Math.min(iw / i.naturalWidth, ih / i.naturalHeight), a = i.naturalWidth * k, b = i.naturalHeight * k; ix += (iw - a) / 2; iy += (ih - b) / 2; iw = a; ih = b; }
        g.imageSmoothingEnabled = s.imageRendering !== 'pixelated'; g.drawImage(i, ix, iy, iw, ih); } else job.lost++; }
      else if (tag === 'CANVAS' || el.__cv) { const c = job.canvas && job.canvas(el) || el; if (c.width && c.height) try { g.imageSmoothingEnabled = s.imageRendering !== 'pixelated'; g.drawImage(c, x, y, W, H); job.live = true; } catch (e) { _stat.canvas = String(e); } }
      else if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') field(g, el, s, x, y, W, H);
      else if (String(tag).toLowerCase() === 'svg') {
        const c = el.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', W); c.setAttribute('height', H); c.removeAttribute('class'); c.setAttribute('style', 'color:' + s.color + (el.getAttribute('fill') ? '' : ';fill:' + s.fill));
        const i = image('data:image/svg+xml,' + encodeURIComponent(c.outerHTML)); if (!i.complete) job.wait = true; else if (i.naturalWidth) g.drawImage(i, x, y, W, H);
      }
      if (cuts) bar(g, el, s, x, y, W, H);
      if (cuts && s.resize !== 'none') job.grips.push([x + W, y + H]);
      g.restore();
    }
    // Only what hangs in el is cut off. An absolute child of a box without a place of its own hangs in one further out: the heads in the chat balloons
    const loose = cuts && s.position === 'static' && s.transform === 'none', wide = clip, free = [];
    if (!/^(svg|INPUT|SELECT|TEXTAREA|IMG|CANVAS|IFRAME|VIDEO)$/i.test(el.tagName)) {
      if (cuts) {
        const bl = num(s.borderLeftWidth), bt = num(s.borderTopWidth), cw = el.clientWidth || w, chh = el.clientHeight || h;
        g.beginPath(); g.rect(0, 0, 0, 0); shape(g, x + bl * zoom, y + bt * zoom, cw * zoom, chh * zoom, corners(s, w, h, bl)); g.clip();
        const c = [q.left, q.top, q.right, q.bottom]; clip = clip ? [Math.max(clip[0], c[0]), Math.max(clip[1], c[1]), Math.min(clip[2], c[2]), Math.min(clip[3], c[3])] : c;
      }
      if (s.textOverflow === 'ellipsis' && cuts && el.scrollWidth > el.clientWidth) edge = q.right - num(s.paddingRight) - num(s.borderRightWidth); else if (s.display !== 'inline') edge = null;
      line = line && !/^inline-/.test(s.display) || /underline/.test(s.textDecorationLine);
      if (shown) extra(g, el, '::before', x, y, w, h, s, job);
      const early = [], late = [];
      for (const n of kids) {
        if (n.nodeType === 3) { if (s.visibility !== 'hidden' && n.data.trim()) { words(g, n, s, ox, oy, line, edge); } continue; }
        if (n.nodeType !== 1) continue;
        const cs = n.ownerDocument.defaultView.getComputedStyle(n), z = parseInt(cs.zIndex, 10) || 0;
        if (loose && cs.position === 'absolute') free.push(n);
        else if (cs.position === 'static' && !z) yield* paint(g, n, ox, oy, job, line, edge, clip);
        else if (z < 0) early.push([z, n]); else late.push([z, n]);
      }
      late.sort(function(a, b) { return a[0] - b[0]; });
      for (const l of early.concat(late)) yield* paint(g, l[1], ox, oy, job, line, edge, cs(l[1]) === 'fixed' ? null : clip);
      if (shown) extra(g, el, '::after', x, y, w, h, s, job);
    }
    g.restore();
    for (const n of free) yield* paint(g, n, ox, oy, job, false, null, wide);
  }
  const cs = function(el) { return el.ownerDocument.defaultView.getComputedStyle(el).position; };

  // ── The copy without Gheloo ──
  let _box = null, _doc = null, _ready = false;
  const _copy = new WeakMap(), _from = new WeakMap(), _done = new WeakMap(); // hotel element <-> copy; copy -> what it was made from
  let _pk = null, _fk = null;
  function keyOf(el, what) { for (const k of Object.keys(el)) if (k.lastIndexOf(what, 0) === 0) return k; return null; }
  const known = function(n) { if (_fk && _fk in n) return true; const k = Object.keys(n).find(function(k) { return k.lastIndexOf('__reactFiber$', 0) === 0; }); if (k) { _fk = k; return true; } return false; };
  const props = function(n) { if (!_pk || !(_pk in n)) _pk = keyOf(n, '__reactProps$') || _pk; return _pk ? n[_pk] : null; };
  const BARE = /^(opacity|zIndex|flex|flexGrow|flexShrink|fontWeight|lineHeight|order|zoom|scale|grid.*|aspectRatio|WebkitLineClamp|columnCount|animationIterationCount)$/;
  // Set by the hotel outside React: dragging, previews, balloons
  const LOOSE = ['transform', 'left', 'top', 'width', 'height', 'background-image'];
  function make(el) { let c = _copy.get(el); if (!c) { c = el.tagName === 'CANVAS' ? _doc.createElement('div') : _doc.importNode(el, false); // a frame without scripts gives a canvas no size
    if (el.tagName === 'CANVAS') c.__cv = true; _copy.set(el, c); _from.set(c, el); } return c; }
  // What Gheloo slipped in through the hotel itself, so React knows it: the shop tab and the clothes of settings/verborgen.js
  const secret = function(n) { return /(^| )ghk-verborgen/.test(n.className) || n.textContent === 'Verborgen' && n.classList.contains('btn') && !!n.closest('.nitro-catalog'); };
  const inSecret = function(win) { const m = win.querySelector('.nitro-catalog .menu > .active'); return !!m && secret(m); };
  function kidsOf(el, out, inReact) {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { if (known(n)) out.push(n); continue; }
      if (n.nodeType !== 1 || n.tagName === 'NOSCRIPT' || secret(n)) continue;
      if (known(n)) out.push(n);
      else if (n.tagName === 'CANVAS' && !n.__ghk && n !== _game && !/__|ghk/.test(n.className + n.id) && inReact && /preview/.test(el.className)) out.push(n);
      else if (n.firstElementChild && hasKnown(n)) kidsOf(n, out, false); // Gheloo put something of the hotel in a box of its own
    }
    return out;
  }
  function hasKnown(n) { for (const c of n.children) if (known(c) || c.firstElementChild && hasKnown(c)) return true; return false; }
  let _game = null;
  const LEAVE = /(^| )(nitro-chat-widget)( |$)/;
  let _part = null, _count = 0;   // the window that is being copied (null = everything else)
  const _new = new Set();         // the parts in which something changed since they were painted
  const put = function(c, k, v) { if (c[k] !== v) { c[k] = v; _new.add(_part); } };
  function* sync(el) {
    if (++_count % 8 === 0) yield;
    const outer = _part, c = make(el);
    if (isWin(c) || isWin(el)) _part = c;
    try { yield* same(el, c); } finally { _part = outer; }
    return c;
  }
  function* same(el, c) {
    const p = known(el) ? props(el) : null, was = _done.get(c), inline = el.getAttribute('style') || '';
    if (!was || was[0] !== p || was[1] !== inline) {
      _new.add(_part);
      if (p && !(el instanceof SVGElement)) {
        const cls = typeof p.className === 'string' ? p.className : ''; if (c.className !== cls) c.className = cls;
        c.removeAttribute('style');
        const st = isWin(el) ? {} : p.style || {};
        if (isWin(el)) c.setAttribute('style', inline); // place, order and visibility of a window: the hotel sets them itself
        for (const k in st) { const v = st[k]; if (v === null || v === undefined || v === false) continue; if (k.lastIndexOf('--', 0) === 0) c.style.setProperty(k, v); else c.style[k] = typeof v === 'number' && v && !BARE.test(k) ? v + 'px' : v; }
        LOOSE.forEach(function(k) { const camel = k.replace(/-(.)/g, function(_, x) { return x.toUpperCase(); }); if (camel in st || el.style.getPropertyPriority(k)) return; const v = el.style.getPropertyValue(k); if (v) c.style.setProperty(k, v); });
        ['src', 'type', 'placeholder', 'disabled'].forEach(function(a) { if (a in p) { if (p[a] === false || p[a] === undefined || p[a] === null) c.removeAttribute(a); else if (c.getAttribute(a) !== String(p[a])) c.setAttribute(a, p[a] === true ? '' : p[a]); } });
      }
      if (c.__cv) { c.style.display = 'inline-block'; if (!c.style.width) c.style.width = el.width + 'px'; if (!c.style.height) c.style.height = el.height + 'px'; }
      _done.set(c, [p, inline]);
    }
    if ('value' in el && el.tagName !== 'LI' && el.tagName !== 'BUTTON' && el.tagName !== 'SELECT') put(c, 'value', el.value);
    if (el.checked !== undefined) put(c, 'checked', el.checked);
    if (LEAVE.test(el.className)) return;
    const html = p && p.dangerouslySetInnerHTML && p.dangerouslySetInnerHTML.__html, only = p && (typeof p.children === 'string' || typeof p.children === 'number') ? String(p.children) : null;
    if (html !== undefined && html !== null && p) { if (c.__html !== html) { c.innerHTML = html; c.__html = html; _new.add(_part); } }
    else if (only !== null) { if (c.textContent !== only || c.firstElementChild) { c.textContent = only; _new.add(_part); } }
    else {
      const want = kidsOf(el, [], true);
      let at = c.firstChild;
      for (const n of want) {
        const k = n.nodeType === 3 ? make(n) : yield* sync(n);
        if (n.nodeType === 3) put(k, 'data', n.data);
        if (k === at) at = at.nextSibling; else { c.insertBefore(k, at); _new.add(_part); }
      }
      while (at) { const next = at.nextSibling; at.remove(); at = next; _new.add(_part); }
      if (el.tagName === 'SELECT') put(c, 'selectedIndex', el.selectedIndex);
    }
    if ((el.scrollTop || el.scrollLeft || c.scrollTop || c.scrollLeft) && (c.scrollTop !== el.scrollTop || c.scrollLeft !== el.scrollLeft)) { c.scrollTop = el.scrollTop; c.scrollLeft = el.scrollLeft; _new.add(_part); }
  }
  // The game itself, plus what the hotel hangs under <body> (menus, tooltips)
  function roots() { return Array.from(document.body.children).filter(function(e) { return e.id === 'asteroid' || !/^(SCRIPT|STYLE|IFRAME)$/.test(e.tagName) && !/^__/.test(e.id) && (known(e) || e.firstElementChild && hasKnown(e)); }); }
  function* copyAll() {
    _game = window.__ghk_opnameCanvas || document.querySelector('#asteroid canvas');
    const list = [];
    _part = null;
    for (const r of roots()) { const c = yield* sync(r); if (c.parentNode !== _doc.body) { _doc.body.appendChild(c); _new.add(null); } list.push(c); }
    Array.from(_doc.body.children).forEach(function(c) { if (list.indexOf(c) < 0) { c.remove(); _new.add(null); } });
  }
  function open() {
    if (_box) return;
    _box = document.createElement('iframe');
    _box.id = '__op_kopie'; _box.setAttribute('sandbox', 'allow-same-origin'); _box.setAttribute('aria-hidden', 'true'); _box.tabIndex = -1;
    _box.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;border:0;visibility:hidden;pointer-events:none;z-index:-1';
    _box.srcdoc = '<!DOCTYPE html><html><head>' + Array.from(document.querySelectorAll('link[rel=stylesheet]')).map(function(l) { return '<link rel="stylesheet" href="' + l.href + '"' + (l.crossOrigin !== null ? ' crossorigin' : '') + '>'; }).join('') +
      '<style>*,*::before,*::after{animation:none!important;transition:none!important}body{background:transparent!important}noscript{display:none!important}</style></head><body></body></html>';
    _box.onload = function() { _doc = _box.contentDocument; _ready = true; _dirty = true; if (_doc.fonts) _doc.fonts.ready.then(function() { _shape = ''; _dirty = true; }); };
    document.body.appendChild(_box);
  }

  // ── Layers ──
  // rest: everything but the windows. A window: { el, cv, x, y (where it was), z }
  let _rest = null, _wins = new Map(), _dirty = true, _work = null, _last = 0, _seen = null, _again = 0;
  const _stat = { paints: 0, ms: 0, worst: 0, lost: 0, copy: 0 };
  const PAD = 24;
  const isWin = function(c) { return c.classList && c.classList.contains('draggable-window'); };
  // Canvases that are not in the picture any more, for the next round
  const _spare = [];
  const free = function(cv) { if (cv && _spare.length < 8) _spare.push(cv); };
  const _moving = new Set(); // parts that must be painted again anyway: a picture was loading, or something moves in it
  let _shape = '', _step = '';
  function* round(per) {
    _step = 'copy';
    yield* copyAll();
    yield;
    _step = 'layout';
    const view = _doc.defaultView, job = { n: 0, wait: false, lost: 0, grips: [], live: false, skip: null, canvas: function(c) { return _from.get(c); } };
    const wins = Array.from(_doc.querySelectorAll('.draggable-window')), W = view.innerWidth, H = view.innerHeight, next = new Map();
    job.skip = function(el) { return el !== job.top && isWin(el) || LEAVE.test(el.className) || el.__cv && _from.get(el) === _game; };
    const fresh = function(w, h) { 
      const a = Math.max(1, Math.ceil(w * per)), b = Math.max(1, Math.ceil(h * per)), at = _spare.findIndex(function(o) { return o.width === a && o.height === b; });
      const cv = at >= 0 ? _spare.splice(at, 1)[0] : _spare.length > 4 ? _spare.shift() : document.createElement('canvas'), g = cv.getContext('2d');
      cv.width = a; cv.height = b; // also wipes it
      g.scale(per, per);
      return [cv, g];
    };
    // Does this part need painting? And afterwards: will it need it again by itself?
    const shape = W + 'x' + H + 'x' + per, all = shape !== _shape;
    const todo = function(part) { const yes = all || _new.has(part) || _moving.has(part); _new.delete(part); _moving.delete(part); return yes; };
    let wait = false, live = false;
    const after = function(part) { if (job.wait || job.live) _moving.add(part); wait = wait || job.wait; live = live || job.live; job.wait = job.live = false; };
    let base = null;
    yield;
    if (todo(null) || !_rest) {
      _step = 'base';
      base = fresh(W, H);
      for (const c of Array.from(_doc.body.children)) { job.top = c; yield* paint(base[1], c, 0, 0, job, false, null, null); }
      after(null);
    }
    for (const c of wins) {
      const el = _from.get(c), r = c.getBoundingClientRect(), o = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (inSecret(el)) { const old = _wins.get(el); if (old) next.set(el, old); continue; } // the page before it stays in the video
      const before = _wins.get(el);
      if (!todo(c) && before && before.w === r.width && before.h === r.height) { next.set(el, Object.assign({}, before, { x: r.left - PAD, y: r.top - PAD, ox: o.left, oy: o.top, z: parseInt(view.getComputedStyle(c).zIndex, 10) || 0 })); continue; }
      const p = fresh(Math.min(r.width, W * 2) + 2 * PAD, Math.min(r.height, H * 2) + 2 * PAD);
      job.top = c;
      _step = 'window';
      yield* paint(p[1], c, r.left - PAD, r.top - PAD, job, false, null, null);
      job.grips.splice(0).forEach(function(q) { grip(p[1], q[0], q[1]); });
      after(c);
      next.set(el, { cv: p[0], w: r.width, h: r.height, x: r.left - PAD, y: r.top - PAD, ox: o.left, oy: o.top, z: parseInt(view.getComputedStyle(c).zIndex, 10) || 0 });
    }
    const keep = new Set(Array.from(next.values()).map(function(l) { return l.cv; }));
    _wins.forEach(function(l) { if (!keep.has(l.cv)) free(l.cv); });
    if (base) { free(_rest); _rest = base[0]; }
    _wins = next; _per = per; _shape = shape; _stat.paints++; _stat.lost = job.lost;
    if (wait) _again = now() + 120; else if (live) _again = now() + 200; // a little room in a window moves by itself
  }
  let _per = 1;
  function watch() {
    const root = document.getElementById('asteroid');
    if (!root || _seen === root) return;
    _seen = root;
    new MutationObserver(function(list) {
      for (const m of list) {
        const t = m.target;
        if (t.nodeType === 1 && (t.closest('.nitro-chat-widget') || m.type === 'attributes' && isWin(t))) continue; // balloons, dragging
        _dirty = true; return;
      }
    }).observe(root, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ['class', 'style', 'src', 'value', 'disabled'] });
    ['scroll', 'input', 'change', 'pointerup'].forEach(function(t) { window.addEventListener(t, function() { _dirty = true; }, true); });
  }
  let _mx = -100, _my = -100, _in = false;
  window.addEventListener('mousemove', function(e) { _mx = e.clientX; _my = e.clientY; _in = true; }, true);
  document.addEventListener('mouseleave', function() { _in = false; });
  // A few milliseconds of work, then what is ready goes on the picture
  function draw(ctx, x, y, per) {
    open();
    if (!_ready) return;
    watch();
    const t = now();
    if (!_work && (_dirty && t - _last > 90 || t - _last > 2500 || _again && t > _again)) { _dirty = false; _again = 0; _last = t; _work = round(per); }
    if (_work) {
      try { while (now() - t < 3) if (_work.next().done) { _work = null; break; } } catch (e) { _work = null; _shape = ''; if (!_stat.err) console.warn('[Opnemen] scherm', _stat.err = e); }
      const d = now() - t; _stat.ms += (d - _stat.ms) * 0.05; if (d > _stat.worst) { _stat.worst = d; _stat.where = _step; }
    }
    ctx.globalAlpha = 1;
    if (_rest) { ctx.imageSmoothingEnabled = _per !== per; ctx.drawImage(_rest, x, y, _rest.width * per / _per, _rest.height * per / _per); }
    Array.from(_wins.entries()).sort(function(a, b) { return a[1].z - b[1].z; }).forEach(function(e) {
      if (!e[0].isConnected) return;
      const l = e[1], r = e[0].getBoundingClientRect();
      ctx.drawImage(l.cv, Math.round(x + (l.x + r.left - l.ox) * per), Math.round(y + (l.y + r.top - l.oy) * per), l.cv.width * per / _per, l.cv.height * per / _per);
    });
  }
  const ARROW = new Path2D('M0 0V16.500L3.900 12.900L6.300 18.500L8.900 17.400L6.500 11.900H11.700Z');
  function mouse(ctx, x, y, per) {
    if (!_in) return;
    ctx.save(); ctx.translate(x + _mx * per, y + _my * per); ctx.scale(per, per);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.fill(ARROW); ctx.stroke(ARROW); ctx.restore();
  }
  function stop() { if (_box) _box.remove(); _box = _doc = _rest = _work = null; _ready = false; _wins = new Map(); _dirty = true; _shape = ''; _spare.length = 0; _new.clear(); _moving.clear(); }
  // At once, for the balloons. false: a picture is still loading
  function now1(g, el, ox, oy) { const job = { n: 0, wait: false, lost: 0, grips: [] }; for (const _ of paint(g, el, ox, oy, job, false, null, null)); return !job.wait; }
  window.__ghk_opnameScherm = { draw: draw, mouse: mouse, paint: now1, stop: stop, stat: _stat, frame: function() { return _box; } };
})();

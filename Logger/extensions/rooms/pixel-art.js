(function() {
  if (window.__ghk_uit && window.__ghk_uit('pixelart')) return; // hidden in the menu = off
  if (document.getElementById('__px_panel')) return;

  // PixelArt — port of the G-Earth Python tool "PixelArt-LeetCity-GPython-v103"
  // (leet_pixelart.py + light_art/, Documenten/.Scripts) onto this repo's packet plumbing:
  //  - Pixel art in three materials: bc_standinghalfcylinder, bc_leet_muur_prisma (neon,
  //    3 blocks per pixel) and bc_block_small (mini, 2 pixels per tile via :bd 2/4).
  //  - Mega Foto: the image split into 10×10/20×20 camera panels, laid out over as many
  //    new 64×64 rooms as needed, numbered with numeric blocks, resumable.
  //  - Light Art: hfdiy_NewLight lamps, fitted against the real sprites' additive light (see below).
  //  - Room preview: every mode spawned client-side as one whole, also when the build is chunked.
  // Building no longer uses the Python ":bh/:bs/:bd chat + wait for every ack" loop: it is
  // room-clone.js's engine — KamerConstructieTool for height/state, PlaceObject pipelined
  // every 350 ms (build cooldown), then retry rounds and a pickup + re-place fix-up pass.
  // Untested live: ported from source without a hotel session.

  function _outId(name) {
    if (!window.PKT || !window.PKT.OUT) return null;
    for (const id in window.PKT.OUT) if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return parseInt(id);
    return null;
  }
  function _inId(name) {
    if (!window.PKT || !window.PKT.IN) return null;
    for (const id in window.PKT.IN) if (window.shortName(window.PKT.IN[id], 'IN') === name) return parseInt(id);
    return null;
  }
  function sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
  // Build cooldown (core/ws.js): PlaceObject/PurchaseFromCatalog < ~300 ms apart are dropped.
  const BUILD_GAP_MS = window.__GH_BUILD_GAP_MS || 350;
  function heightStr(v) {
    const f = Number(String(v).replace(',', '.'));
    if (!isFinite(f)) return '0';
    if (Math.abs(f - Math.round(f)) < 0.00001) return String(Math.round(f));
    return f.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  }
  function hexRgb(h) { return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }

  // ── Materials ──
  // Half cylinders: pageId 2026; [n, offerId, typeId, hex] from catalog_cache.json +
  // cylinder_colors.json (hotel-rendered colours, not the catalogue swatch).
  const CYL_ROWS = [
    [1,6567,886731025,'ADA584'],[2,6578,886731036,'B39827'],[3,6589,886731047,'B36B00'],[4,6600,886731058,'B36B84'],
    [5,6611,886731069,'6C8500'],[6,6622,886731080,'481D0D'],[7,6633,886731091,'005019'],[8,6634,886731092,'66932B'],
    [9,6635,886731093,'793F7C'],[10,6568,886731026,'5C3F7C'],[11,6569,886731027,'4277AE'],[12,6570,886731028,'789293'],
    [13,6571,886731029,'3A3A3A'],[14,6572,886731030,'B3B3B2'],[15,6573,886731031,'6BB38F'],[16,6574,886731032,'484800'],
    [17,6575,886731033,'4E2B08'],[18,6576,886731034,'535A5D'],[19,6577,886731035,'84878A'],[20,6579,886731037,'71A3B2'],
    [21,6580,886731038,'1F86B3'],[22,6581,886731039,'0051B3'],[23,6582,886731040,'0000B3'],[24,6583,886731041,'00008C'],
    [25,6584,886731042,'005DB3'],[26,6585,886731043,'485DB3'],[27,6586,886731044,'8480B3'],[28,6587,886731045,'9B80B2'],
    [29,6588,886731046,'6D51B3'],[30,6590,886731048,'492CB3'],[31,6591,886731049,'2C138C'],[32,6592,886731050,'690064'],
    [33,6593,886731051,'9C0097'],[34,6594,886731052,'B250B3'],[35,6595,886731053,'B280B2'],[36,6596,886731054,'AC869E'],
    [37,6597,886731055,'B33B6D'],[38,6598,886731056,'A20043'],[39,6599,886731057,'7A0019'],[40,6601,886731059,'B32600'],
    [41,6602,886731060,'B3543A'],[42,6603,886731061,'AC937E'],[43,6604,886731062,'B29E7C'],[44,6605,886731063,'B2712B'],
    [45,6606,886731064,'A24300'],[46,6607,886731065,'630F00'],[47,6608,886731066,'392200'],[48,6609,886731067,'795B00'],
    [49,6610,886731068,'B29858'],[50,6612,886731070,'6C8500'],[51,6613,886731071,'9AAF4E'],[52,6614,886731072,'83AF00'],
    [53,6615,886731073,'008300'],[54,6616,886731074,'005500'],[55,6617,886731075,'204520'],[56,6618,886731076,'007700'],
    [57,6619,886731077,'3A9938'],[58,6620,886731078,'80AF4F'],[59,6621,886731079,'617A00'],[60,6623,886731081,'092708'],
    [61,6624,886731082,'003E00'],[62,6625,886731083,'00772F'],[63,6626,886731084,'37AF6B'],[64,6627,886731085,'7AA898'],
    [65,6628,886731086,'00AEB2'],[66,6629,886731087,'00A4A1'],[67,6630,886731088,'005F69'],[68,6631,886731089,'002D3E'],
    [69,6632,886731090,'244848'],[70,26678,886800950,'000001'],
  ];
  // Neon prisma (add_builtin_neon_prisma_catalog): page 4848, *1-*69 consecutive, *70 apart.
  const NEON_HEX = {
    1: 'F7EBBC', 2: 'FFD837', 3: 'FF9900', 4: 'FF99BC', 5: 'E14218', 6: '672913', 7: '007223', 8: '92D13D', 9: 'AC5AB1', 10: '835AB1',
    11: '5EAAF8', 12: 'ABD0D2', 13: '525252', 14: 'FFFFFE', 15: '99FFCC', 16: '666600', 17: '6F3D0C', 18: '778084', 19: 'BCC0C4', 20: 'A1E8FD',
    21: '2CBFFF', 22: '0074FF', 23: '0000FF', 24: '0000C8', 25: '0085FF', 26: '6685FF', 27: 'BCB7FF', 28: 'DDB6FE', 29: '9C73FF', 30: '683EFF',
    31: '3F1BC7', 32: '96008E', 33: 'DE00D7', 34: 'FE72FF', 35: 'FEB6FE', 36: 'F5BFE1', 37: 'FF549C', 38: 'E7005F', 39: 'E7005F', 40: 'FF3600',
    41: 'FF7852', 42: 'F5D1B3', 43: 'FDE1B1', 44: 'FEA13D', 45: 'E76000', 46: '8D1600', 47: '513100', 48: 'AD8100', 49: 'FDD97E', 50: '9ABD00',
    51: 'DBF96F', 52: 'BAFA00', 53: '00BA00', 54: '007900', 55: '2E632E', 56: '00AA00', 57: '52DA50', 58: 'B6FA70', 59: '8AAE00', 60: '0D380C',
    61: '005900', 62: '00A943', 63: '00A943', 64: '4EFA99', 65: '00F8FD', 66: '00E9E5', 67: '008895', 68: '004059', 69: '336666', 70: '000001',
  };
  const MATERIALS = {
    cylinder: { label: 'Half cylinder', prefix: 'bc_standinghalfcylinder', black: 13, neutral: [13, 18, 19, 14],
      items: CYL_ROWS.map(function(r) { return { n: r[0], pageId: 2026, offerId: r[1], typeId: r[2], rgb: hexRgb(r[3]) }; }) },
    neon: { label: 'Neon prisma', prefix: 'bc_leet_muur_prisma', black: 70, neutral: [13, 18, 19, 14, 70],
      items: CYL_ROWS.map(function(r) {
        const n = r[0];
        return { n: n, pageId: 4848, offerId: n === 70 ? 26717 : 26526 + n - 1, typeId: n === 70 ? 0x34DB825D : 0x34DB8176 + n - 1, rgb: hexRgb(NEON_HEX[n]) };
      }) },
    // Mini blocks (add_builtin_small_block_catalog): page 4501, *1-*69 in reverse catalogue
    // order, *70 apart; colours = the half cylinder of the same number.
    mini: { label: 'Mini blocks', prefix: 'bc_block_small', black: 70, neutral: [13, 18, 19, 14, 70],
      items: CYL_ROWS.map(function(r) {
        const n = r[0];
        return { n: n, pageId: 4501, offerId: n === 70 ? 0x683D : 0x5FC2 + 69 - n, typeId: n === 70 ? 0x34DB823D : 0x34DB7994 + 69 - n, rgb: hexRgb(r[3]) };
      }) },
  };
  Object.keys(MATERIALS).forEach(function(k) { const m = MATERIALS[k]; m.byN = {}; m.items.forEach(function(c) { m.byN[c.n] = c; }); m.cache = new Map(); });
  const NUMERIC = { typeId: 886656643, pageId: 668, offerId: 240903, label: 'numeric block' };

  // nearest_cylinder(): per-material palette, black under brightness 45, near-greys only
  // matched against the neutral set, slightly red/blue-weighted distance.
  function nearestColor(mat, r, g, b) {
    const m = MATERIALS[mat];
    const key = (r << 16) | (g << 8) | b;
    if (m.cache.has(key)) return m.cache.get(key);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), diff = mx - mn, brightness = (r + g + b) / 3;
    let best;
    if (brightness < 45) best = m.black;
    else {
      let candidates = m.items;
      if (diff <= 55 || (brightness < 95 && diff <= 85)) candidates = m.items.filter(function(c) { return m.neutral.indexOf(c.n) >= 0; });
      let bestDist = Infinity;
      candidates.forEach(function(c) {
        const d = (r - c.rgb[0]) * (r - c.rgb[0]) * 1.05 + (g - c.rgb[1]) * (g - c.rgb[1]) + (b - c.rgb[2]) * (b - c.rgb[2]) * 1.05;
        if (d < bestDist) { bestDist = d; best = c.n; }
      });
    }
    m.cache.set(key, best);
    return best;
  }

  // ── Image pipeline (resized_image) ──
  function cropVisible(img) {
    const { width: w, height: h, data } = img;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] >= 128) {
      if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
    }
    // A fully opaque image with a white border: alpha bbox is the whole image, so fall back
    // to "not near-white" exactly when that's the case (getbbox() only fails on all-transparent;
    // the Python fallback only runs then too, so mirror that).
    if (maxX < 0) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] < 128 || (data[i] >= 250 && data[i + 1] >= 250 && data[i + 2] >= 250)) continue;
        if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) return img;
    const cw = maxX - minX + 1, ch = maxY - minY + 1;
    const out = new Uint8ClampedArray(cw * ch * 4);
    for (let y = 0; y < ch; y++) out.set(data.subarray(((y + minY) * w + minX) * 4, ((y + minY) * w + minX + cw) * 4), y * cw * 4);
    return { width: cw, height: ch, data: out };
  }
  function thumbnailNearest(img, maxW, maxH) {
    const k = Math.min(1, maxW / img.width, maxH / img.height);
    const nw = Math.max(1, Math.round(img.width * k)), nh = Math.max(1, Math.round(img.height * k));
    if (nw === img.width && nh === img.height) return img;
    const out = new Uint8ClampedArray(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      const sy = Math.min(img.height - 1, Math.floor((y + 0.5) * img.height / nh));
      for (let x = 0; x < nw; x++) {
        const sx = Math.min(img.width - 1, Math.floor((x + 0.5) * img.width / nw));
        const si = (sy * img.width + sx) * 4, di = (y * nw + x) * 4;
        out[di] = img.data[si]; out[di + 1] = img.data[si + 1]; out[di + 2] = img.data[si + 2]; out[di + 3] = img.data[si + 3];
      }
    }
    return { width: nw, height: nh, data: out };
  }
  function hardAlpha(img) {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] >= 250) d[i + 3] = 255; else { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; } }
    return img;
  }
  function detailFilter(img, level) {
    if (level >= 10) return img;
    const p = level >= 8 ? [1, 6, 1] : level >= 6 ? [1, 5, 1] : level >= 4 ? [1, 4, 2] : [2, 8, 2];
    const radius = p[0], threshold = p[1], passes = p[2], w = img.width, h = img.height;
    for (let pass = 0; pass < passes; pass++) {
      const src = img.data.slice(), dst = img.data;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (src[i + 3] < 250) continue;
        const counts = new Map();
        for (let yy = Math.max(0, y - radius); yy < Math.min(h, y + radius + 1); yy++)
          for (let xx = Math.max(0, x - radius); xx < Math.min(w, x + radius + 1); xx++) {
            if (xx === x && yy === y) continue;
            const j = (yy * w + xx) * 4;
            if (src[j + 3] < 250) continue;
            const k = (src[j] << 16) | (src[j + 1] << 8) | src[j + 2];
            counts.set(k, (counts.get(k) || 0) + 1);
          }
        let bestK = -1, bestC = 0;
        counts.forEach(function(c, k) { if (c > bestC) { bestC = c; bestK = k; } });
        const own = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2];
        if (bestC >= threshold && bestK !== own) { dst[i] = bestK >> 16; dst[i + 1] = (bestK >> 8) & 255; dst[i + 2] = bestK & 255; dst[i + 3] = 255; }
      }
    }
    return img;
  }
  function fillSmallHoles(img, level) {
    if (level >= 10) return img;
    const maxHole = level >= 8 ? 2 : level >= 6 ? 4 : level >= 4 ? 7 : 12;
    const w = img.width, h = img.height, sp = img.data.slice(), op = img.data;
    const seen = new Uint8Array(w * h);
    const alpha = function(x, y) { return sp[(y * w + x) * 4 + 3]; };
    for (let sy = 0; sy < h; sy++) for (let sx = 0; sx < w; sx++) {
      if (seen[sy * w + sx]) continue;
      seen[sy * w + sx] = 1;
      if (alpha(sx, sy) >= 250) continue;
      const stack = [[sx, sy]], comp = [];
      let edge = false, big = false;
      while (stack.length) {
        const c = stack.pop(), x = c[0], y = c[1];
        comp.push(c);
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
        if (comp.length > maxHole) big = true;
        [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]].forEach(function(n) {
          const nx = n[0], ny = n[1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[ny * w + nx]) return;
          seen[ny * w + nx] = 1;
          if (alpha(nx, ny) < 250) stack.push(n);
        });
      }
      if (edge || big || !comp.length) continue;
      const counts = new Map();
      comp.forEach(function(c) {
        for (let yy = Math.max(0, c[1] - 2); yy < Math.min(h, c[1] + 3); yy++)
          for (let xx = Math.max(0, c[0] - 2); xx < Math.min(w, c[0] + 3); xx++) {
            const j = (yy * w + xx) * 4;
            if (sp[j + 3] >= 250) { const k = (sp[j] << 16) | (sp[j + 1] << 8) | sp[j + 2]; counts.set(k, (counts.get(k) || 0) + 1); }
          }
      });
      let bestK = -1, bestC = 0;
      counts.forEach(function(c, k) { if (c > bestC) { bestC = c; bestK = k; } });
      if (bestC < 3) continue;
      comp.forEach(function(c) { const i = (c[1] * w + c[0]) * 4; op[i] = bestK >> 16; op[i + 1] = (bestK >> 8) & 255; op[i + 2] = bestK & 255; op[i + 3] = 255; });
    }
    return img;
  }
  // resized_image(): crop → NEAREST thumbnail → hard alpha → detail filter → hole fill.
  function prepareImage(source, maxW, maxH, detail) {
    let img = cropVisible(source);
    img = thumbnailNearest(img, maxW, maxH);
    img = { width: img.width, height: img.height, data: img.data.slice() };
    hardAlpha(img);
    detailFilter(img, detail);
    fillSmallHoles(img, detail);
    return img;
  }
  // plan_from_rgba(): visible pixels → nearest colour; transparent ones optionally filled
  // with the background number (Mega "fill transparent").
  function planFromImage(img, mat, fillN, ox, oy) {
    const plan = [];
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      let n;
      if (img.data[i + 3] < 250) { if (fillN == null) continue; n = fillN; }
      else n = nearestColor(mat, img.data[i], img.data[i + 1], img.data[i + 2]);
      plan.push({ px: x + (ox || 0), py: y + (oy || 0), n: n });
    }
    return plan;
  }
  function countBy(items) {
    const m = new Map();
    items.forEach(function(it) { m.set(it.typeId, (m.get(it.typeId) || 0) + 1); });
    return m;
  }

  // ── Layouts (make_build_items_from_plan / layout_items_from_plan_no_ids) ──
  // Every layout anchors the RIGHT-most pixel column on start X/Y. Items come out as
  // { typeId, x, y, rotation, z, state, label }.
  function layoutPlan(plan, mat, startX, startY, rotation, baseH, rowStep, fixedMaxPx, fixedMaxPy) {
    let maxPx = 0, maxPy = 0;
    plan.forEach(function(p) { if (p.px > maxPx) maxPx = p.px; if (p.py > maxPy) maxPy = p.py; });
    if (fixedMaxPx != null) maxPx = fixedMaxPx;
    if (fixedMaxPy != null) maxPy = fixedMaxPy;
    const M = MATERIALS[mat], out = [];
    plan.forEach(function(p) {
      const c = M.byN[p.n], label = M.prefix + '*' + p.n;
      if (mat === 'neon') {
        // neon_prisma_room_pos: columns step x-1/y+1 leftwards; each pixel = 3 blocks.
        const col = maxPx - p.px, top = baseH + (maxPy - p.py) * 2 + 1;
        [top + 1, top, top - 1].forEach(function(z) { out.push({ typeId: c.typeId, x: startX - col, y: startY + col, rotation: rotation, z: z, state: 0, label: label }); });
      } else if (mat === 'mini') {
        // mini_block_room_pos: 2 pixels per tile (bd 4 right half, bd 2 left half),
        // +1 height per image row, extra same-colour cap only on the top row.
        const col = maxPx - p.px, tile = Math.floor(col / 2), z = baseH + (maxPy - p.py);
        const dir = col % 2 === 0 ? 4 : 2;
        (p.py === 0 ? [z, z + 1] : [z]).forEach(function(zz) { out.push({ typeId: c.typeId, x: startX - tile, y: startY + tile, rotation: dir, z: zz, state: 0, label: label }); });
      } else {
        // Half cylinders: column → diagonal tile line, odd columns one tile up and 0.5 lower.
        const bx = startX - Math.floor(maxPx / 2), by = startY + Math.floor(maxPx / 2) + (maxPx % 2 === 1 ? 1 : 0);
        let x = bx + Math.floor(p.px / 2), y = by - Math.floor(p.px / 2), off = 0;
        if (p.px % 2 === 1) { y -= 1; off = -0.5; }
        out.push({ typeId: c.typeId, x: x, y: y, rotation: rotation, z: baseH + (maxPy - p.py) * rowStep + off, state: 0, label: label });
      }
    });
    return out;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Mega Foto Grid (make_mega_chunks + make_mega_build_plan)
  // ════════════════════════════════════════════════════════════════════════════
  function megaSizes(mat, camera) {
    camera = camera === 20 ? 20 : 10;
    const source = mat === 'neon' ? camera / 2 : camera;
    const physical = mat === 'neon' ? camera : mat === 'mini' ? Math.max(1, source / 2) : source;
    return { camera: camera, source: source, physical: physical };
  }
  // Pads the prepared image (centred) to a multiple of the chunk size, then cuts chunks
  // numbered from the bottom-left: #1 bottom row left, then rightwards, then the row above.
  function megaChunks(img, chunk, pad, fillRgb) {
    const cols = Math.max(1, Math.ceil(img.width / chunk)), rows = Math.max(1, Math.ceil(img.height / chunk));
    let canvas = img;
    if (pad) {
      const cw = cols * chunk, ch = rows * chunk, ox = Math.floor((cw - img.width) / 2), oy = Math.floor((ch - img.height) / 2);
      const d = new Uint8ClampedArray(cw * ch * 4);
      if (fillRgb) for (let i = 0; i < cw * ch; i++) { d[i * 4] = fillRgb[0]; d[i * 4 + 1] = fillRgb[1]; d[i * 4 + 2] = fillRgb[2]; d[i * 4 + 3] = 255; }
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        const si = (y * img.width + x) * 4;
        if (img.data[si + 3] < 128) continue;
        d.set(img.data.subarray(si, si + 4), ((y + oy) * cw + x + ox) * 4);
      }
      canvas = { width: cw, height: ch, data: d };
    }
    const chunks = [];
    let nr = 1;
    for (let gy = 0; gy < rows; gy++) {
      const top = (rows - 1 - gy) * chunk;
      for (let gx = 0; gx < cols; gx++) {
        const left = gx * chunk, d = new Uint8ClampedArray(chunk * chunk * 4);
        if (fillRgb && pad) for (let i = 0; i < chunk * chunk; i++) { d[i * 4] = fillRgb[0]; d[i * 4 + 1] = fillRgb[1]; d[i * 4 + 2] = fillRgb[2]; d[i * 4 + 3] = 255; }
        for (let y = 0; y < chunk && top + y < canvas.height; y++) for (let x = 0; x < chunk && left + x < canvas.width; x++) {
          const si = ((top + y) * canvas.width + left + x) * 4;
          d.set(canvas.data.subarray(si, si + 4), (y * chunk + x) * 4);
        }
        chunks.push({ number: nr++, cx: gx, cy: gy, img: { width: chunk, height: chunk, data: d } });
      }
    }
    return { canvas: canvas, chunks: chunks, cols: cols, rows: rows };
  }
  // Panels that would build exactly the same blocks are built once, labelled with every number.
  function megaMerge(chunks, mat, fillN) {
    const seen = new Map(), out = [];
    chunks.forEach(function(ch) {
      const sig = planFromImage(ch.img, mat, fillN).map(function(p) { return p.px + ',' + p.py + ',' + p.n; }).join(';');
      const rep = seen.get(sig);
      if (rep) rep.numbers.push(ch.number);
      else { const c = Object.assign({}, ch, { numbers: [ch.number] }); seen.set(sig, c); out.push(c); }
    });
    return out;
  }
  // Fixed room layout: 10×10 = compact parallel grid with a number gutter in front of each
  // panel; 20×20 half cylinders = the hand-tested invier.txt floorplan (9 per room).
  function megaAnchors(mat, sz, numbers, front) {
    const chunk = sz.source, maxPx = chunk - 1;
    const fx = mat === 'neon' ? chunk : Math.floor(maxPx / 2) + 1;
    const fy = mat === 'neon' ? chunk : Math.floor(maxPx / 2) + 1 + (maxPx % 2 === 1 ? 1 : 0);
    const gutter = numbers ? (sz.physical === 10 ? 2 : 4) : 0;
    const minAx = fx - 1, maxAx = 63, minAy = 0, maxAy = 63 - fy - gutter;
    if (sz.physical === 20 && mat === 'cylinder') {
      const A = [[9, 53], [30, 53], [51, 53], [62, 42], [9, 29], [29, 28], [40, 17], [51, 6], [9, 2]];
      const L = [[[5, 60, 4], [6, 59, 4]], [[26, 60, 0], [27, 59, 0]], [[47, 60, 0], [48, 59, 0]], [[58, 49, 0], [59, 48, 0]], [[4, 37, 0], [5, 36, 0]],
        [[25, 35, 0], [26, 34, 0]], [[36, 24, 0], [37, 23, 0]], [[47, 13, 0], [48, 12, 0]], [[5, 9, 0], [6, 8, 0]]];
      return { fx: fx, fy: fy, anchors: A.map(function(a, i) {
        return { row: i, col: 0, x: a[0], y: a[1], bh: front, slots: L[i].map(function(s) { return { x: s[0], y: s[1], rot: s[2] }; }) };
      }) };
    }
    const stepX = Math.max(1, fx + 2), stepY = Math.max(1, fy + gutter + 2), anchors = [];
    let row = 0;
    for (let ay = maxAy; ay >= minAy; ay -= stepY, row++) {
      let col = 0;
      if (mat === 'neon') for (let ax = maxAx; ax >= minAx; ax -= stepX) anchors.push({ row: row, col: col++, x: ax, y: ay, bh: front });
      else for (let ax = minAx; ax <= maxAx; ax += stepX) anchors.push({ row: row, col: col++, x: ax, y: ay, bh: front });
    }
    return { fx: fx, fy: fy, anchors: anchors };
  }
  // One room's items for `chunks` (already the right slice), panel numbers as numeric blocks.
  function megaRoomItems(chunks, mat, sz, lay, opts) {
    const items = [];
    chunks.forEach(function(ch, idx) {
      const a = lay.anchors[idx % lay.anchors.length];
      const panelItems = layoutPlan(planFromImage(ch.img, mat, opts.fillN), mat, a.x, a.y, opts.rotation, a.bh, 1, sz.source - 1, sz.source - 1);
      panelItems.forEach(function(it) { it.panel = ch.number; it.kind = 'pixel'; items.push(it); });
      if (!opts.numbers) return;
      const labels = ch.numbers || [ch.number];
      const maxDigits = Math.max.apply(null, labels.map(function(n) { return String(n).length; }));
      let slots, labelZ;
      if (sz.source === 20 && a.slots && labels.length <= 1) { slots = a.slots.slice(); labelZ = 0; }
      else {
        const bx = a.x - lay.fx + 1, by = a.y + lay.fy + (mat === 'neon' ? 1 : 0);
        labelZ = Math.max(-24.5, a.bh - 1);
        slots = [];
        for (let di = 0; di < maxDigits; di++) slots.push({ x: bx + di, y: by + di, rot: 3 });
      }
      labels.forEach(function(nr, li) {
        const digits = String(nr).split('').map(Number);
        const g = (li % 4) * (maxDigits + 1) + Math.floor(li / 4);
        while (slots.length < digits.length) { const l = slots[slots.length - 1]; slots.push({ x: l.x + 1, y: l.y - 1, rot: l.rot }); }
        digits.forEach(function(dg, di) {
          const s = slots[Math.min(di, slots.length - 1)];
          items.push({ typeId: NUMERIC.typeId, x: Math.max(0, Math.min(63, s.x + g)), y: Math.max(0, Math.min(63, s.y + g)), rotation: s.rot,
            z: labelZ, state: dg, label: NUMERIC.label, panel: nr, kind: 'number' });
        });
      });
    });
    return items;
  }
  // Whole multi-room plan. `only` = explicit panel numbers to rebuild compactly in one room.
  function megaPlan(source, opts) {
    const sz = megaSizes(opts.mat, opts.camera);
    const img = prepareImage(source, opts.maxW, opts.maxH, opts.detail);
    const fillRgb = opts.fill ? MATERIALS[opts.mat].byN[opts.bgN].rgb : null;
    const cut = megaChunks(img, sz.source, opts.pad, fillRgb);
    const fillN = opts.fill ? opts.bgN : null;
    const optsR = { fillN: fillN, numbers: opts.numbers, rotation: opts.rotation };
    let chunks = cut.chunks.map(function(c) { return Object.assign({}, c, { numbers: [c.number] }); });
    if (opts.only && opts.only.length) chunks = opts.only.map(function(n) { return chunks[n - 1]; }).filter(Boolean);
    else if (opts.merge) chunks = megaMerge(cut.chunks, opts.mat, fillN);
    const lay = megaAnchors(opts.mat, sz, opts.numbers, opts.front);
    const cap = lay.anchors.length;
    const rooms = [];
    for (let i = 0; i < chunks.length; i += cap) {
      const slice = chunks.slice(i, i + cap);
      const items = megaRoomItems(slice, opts.mat, sz, lay, optsR);
      items.forEach(function(it) { it.room = rooms.length + 1; });
      rooms.push({ index: rooms.length + 1, panels: slice.map(function(c) { return c.number; }), items: items });
      if (opts.only && opts.only.length) break;
    }
    return { sz: sz, img: img, cut: cut, chunks: chunks, capacity: cap, rooms: rooms, fillN: fillN };
  }

  // ── Inventory / purchase ──
  function inventoryByType() {
    const out = new Map();
    const items = (window.Inventory && window.Inventory.items) || {};
    Object.keys(items).forEach(function(k) {
      const it = items[k];
      if (!it || it.type !== 'S') return;
      if (!out.has(it.typeId)) out.set(it.typeId, []);
      out.get(it.typeId).push(it);
    });
    return out;
  }
  let _invWaiters = [];
  window.onPacket('FurniList', function(p) {
    if (!p.parsed || p.parsed.pageIndex < p.parsed.totalPages - 1) return;
    const w = _invWaiters; _invWaiters = [];
    w.forEach(function(f) { f(true); });
  });
  function requestInventory(timeoutMs) {
    const id = _outId('RequestFurniInventory');
    if (id === null) return Promise.resolve(false);
    return new Promise(function(resolve) {
      let done = false;
      const fin = function(v) { if (!done) { done = true; resolve(v); } };
      _invWaiters.push(fin);
      setTimeout(function() { fin(false); }, timeoutMs || 8000);
      window.sendPacket('OUT', id, '');
    });
  }
  let _purchaseOk = 0;
  window.onPacket('PurchaseOK', function() { _purchaseOk++; });
  window.onPacket('PurchaseError', function() { _purchaseOk++; });

  // need: Map typeId → { label, count, pageId, offerId }. Buys what the inventory lacks
  // in batches of 100 (room-clone.js encoding), PurchaseOK or 3 s per batch.
  async function buyNeeds(need, ctx) {
    const pid = _outId('PurchaseFromCatalog');
    if (pid === null) throw new Error('PurchaseFromCatalog not found in PKT.');
    ctx.status('Inventory scan…');
    await requestInventory(8000);
    const inv = inventoryByType(), jobs = [], noOffer = [];
    let have = 0, total = 0;
    need.forEach(function(v, typeId) {
      const owned = (inv.get(typeId) || []).length;
      total += v.count; have += Math.min(owned, v.count);
      let missing = Math.max(0, v.count - owned);
      if (missing > 0 && !v.offerId) { noOffer.push(v.label + ' (' + missing + ')'); return; }
      while (missing > 0) { const n = Math.min(100, missing); jobs.push({ v: v, amount: n }); missing -= n; }
    });
    if (noOffer.length) throw new Error('No catalogue offer known for ' + noOffer.join(', ') + ' — open that catalogue page in-game once, then try again.');
    if (!jobs.length) { ctx.status('Inventory already covers this plan: ' + have + '/' + total + '.'); return true; }
    ctx.start();
    for (let i = 0; i < jobs.length; i++) {
      if (ctx.stopped()) return false;
      const j = jobs[i], before = _purchaseOk;
      // {i:0} = the empty extraData string's 2-byte length + the amount int's high half, {u:n} its low half.
      window.sendPacket('OUT', pid, '{i:' + j.v.pageId + '}{i:' + j.v.offerId + '}{i:0}{u:' + j.amount + '}');
      const until = performance.now() + 3000;
      while (_purchaseOk === before && performance.now() < until && !ctx.stopped()) await sleep(50);
      ctx.progress(i + 1, jobs.length, 'Buying ' + j.amount + '× ' + j.v.label);
      await sleep(BUILD_GAP_MS);
    }
    ctx.status('Bought. Refreshing inventory…');
    await requestInventory(8000);
    await sleep(500);
    return true;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Placement engine — room-clone.js's _applyBlueprintNow / _confirmPendingPlacements /
  // _verifyAndFixPositions, generalised. Differences: ObjectAdd matching also uses z,
  // facing and state (pixel art stacks many same-type items on one tile, room-clone only
  // matches type + tile), and a FurniListRemove without an ObjectAdd is double-checked
  // against the live room before anything gets re-placed (no duplicate placements).
  // ════════════════════════════════════════════════════════════════════════════
  const ENG = { pending: null, recs: null, byTile: null, pickups: null };
  function _terrainAt(x, y) {
    const rows = String((window.Room && window.Room.floorPlan) || '').split(/\r\n|\r|\n/);
    const row = rows[y];
    const ch = row ? row[x] : null;
    if (!ch || ch === 'x' || ch === 'X') return 0;
    const v = parseInt(ch, 36);
    return isNaN(v) ? 0 : v;
  }
  function _stateOf(f) {
    const s = f.stuff && f.stuff.state;
    return s !== undefined && s !== null && s !== '' ? parseInt(s, 10) : 0;
  }
  function _recMatches(rec, x, y, z, facing, state) {
    return rec.item.x === x && rec.item.y === y && rec.item.rotation === facing &&
      Math.abs(z - rec.expectZ) <= 0.02 && (!rec.kct || rec.item.state === state);
  }
  window.onPacket('ObjectAdd', function(p) {
    if (!ENG.recs || !p.parsed) return;
    const f = p.parsed, st = _stateOf(f);
    const list = ENG.byTile.get(f.typeId + '|' + f.x + '|' + f.y) || [];
    let best = null, bestScore = Infinity;
    list.forEach(function(rec) {
      if (rec.confirmed) return;
      const s = Math.abs(f.z - rec.expectZ) + (rec.item.rotation !== f.facing ? 5 : 0) + (rec.kct && rec.item.state !== st ? 2 : 0);
      if (s < bestScore) { bestScore = s; best = rec; }
    });
    // Landed somewhere else than asked (blocked tile): oldest unconfirmed of that type.
    if (!best) best = ENG.recs.find(function(r) { return !r.confirmed && !r.left && r.item.typeId === f.typeId; }) || null;
    if (!best) return;
    best.confirmed = true;
    best.landed = { x: f.x, y: f.y, z: f.z, facing: f.facing, state: st };
    best.roomId = f.id;
    if (ENG.pending) ENG.pending.delete(best.invId);
  });
  window.onPacket('FurniListRemove', function(p) {
    if (!ENG.recs || !p.parsed) return;
    const rec = ENG.pending && ENG.pending.get(p.parsed.itemId);
    if (rec) { rec.rec.left = true; ENG.pending.delete(p.parsed.itemId); }
  });
  window.onPacket('ObjectRemove', function(p) { if (ENG.pickups && p.parsed) ENG.pickups.delete(Number(p.parsed.id)); });
  window.onPacket('UnseenItems', function(p) {
    if (!ENG.pickups || !p.raw) return;
    try {
      const r = window.makeReader(p.raw), cats = r.int();
      for (let c = 0; c < cats; c++) { r.int(); const n = r.int(); for (let i = 0; i < n; i++) ENG.pickups.delete(r.int()); }
    } catch (e) {}
  });

  // KamerConstructieTool — byte layout confirmed in room-clone.js from 14 captures:
  // height-active flag + height×100 int, state-active flag + state byte. Height is relative
  // to the tile's own terrain. null/null switches the tool off.
  function _sendTool(kct, height, state) {
    window.sendPacket('OUT', kct,
      '{b:' + (height !== null ? 1 : 0) + '}{i:' + (height !== null ? Math.round(height * 100) : 0) + '}' +
      '{i:0}{b:0}' +
      '{b:' + (state !== null ? 1 : 0) + '}{b:0}{b:0}{b:0}{b:' + (state !== null ? state : 0) + '}' +
      '{i:0}{i:0}{i:0}{i:0}{i:0}{i:0}{i:0}{b:0}{b:0}' +
      '{b:false}{b:false}');
  }
  function _chat(text) {
    const id = _outId('Chat');
    if (id !== null) window.sendPacket('OUT', id, '{s:"' + text.replace(/"/g, '\\"') + '"}{i:0}');
  }

  // items: [{ typeId, x, y, rotation, z, state, label }]. ctx: status/progress/start/stopped,
  // onPlaced(item) for resume bookkeeping. Returns { placed, failed, missing }.
  async function runEngine(items, ctx) {
    const pid = _outId('PlaceObject');
    if (pid === null) throw new Error('PlaceObject not found in PKT.');
    const kct = _outId('KamerConstructieTool');
    const chatDelay = ctx.chatDelay || 1000;
    let toolSig = null;
    async function setTool(z, state) {
      const sig = z + '|' + state;
      if (sig === toolSig) return;
      toolSig = sig;
      if (kct !== null) { _sendTool(kct, z, state); await sleep(210); }
      else { _chat(':bh ' + heightStr(z)); await sleep(chatDelay); _chat(':bs ' + state); await sleep(chatDelay); }
    }

    ctx.status('Inventory scan…');
    await requestInventory(8000);
    const pools = inventoryByType();
    const ordered = items.map(function(it, i) { return { it: it, i: i }; })
      .sort(function(a, b) { return (a.it.z - b.it.z) || (a.it.state - b.it.state) || (a.i - b.i); }).map(function(o) { return o.it; });
    const missing = new Map();
    ordered.forEach(function(it) {
      const have = (pools.get(it.typeId) || []).length - (missing.get('used' + it.typeId) || 0);
      missing.set('used' + it.typeId, (missing.get('used' + it.typeId) || 0) + 1);
      if (have <= 0) missing.set(it.label, (missing.get(it.label) || 0) + 1);
    });
    const missList = Array.from(missing.entries()).filter(function(e) { return e[0].indexOf('used') !== 0; });
    if (missList.length) throw new Error('Not enough in inventory: ' + missList.slice(0, 5).map(function(e) { return e[0] + ' ×' + e[1]; }).join(', ') + '. Buy first.');

    ENG.pending = new Map(); ENG.recs = []; ENG.byTile = new Map();
    const total = ordered.length;
    ctx.start();
    await sleep(1000); // cold-start settle, same as room-clone
    let sent = 0;
    try {
      for (const it of ordered) {
        if (ctx.stopped()) break;
        await setTool(it.z, it.state);
        const inv = pools.get(it.typeId).shift();
        const rec = { item: it, invId: inv.id, placementId: inv.placementId, expectZ: it.z + _terrainAt(it.x, it.y), kct: kct !== null,
          confirmed: false, left: false, landed: null, roomId: null };
        rec.send = function() { window.sendPacket('OUT', pid, '{s:"' + rec.placementId + ' ' + it.x + ' ' + it.y + ' ' + it.rotation + '"}'); };
        ENG.recs.push(rec);
        const key = it.typeId + '|' + it.x + '|' + it.y;
        if (!ENG.byTile.has(key)) ENG.byTile.set(key, []);
        ENG.byTile.get(key).push(rec);
        ENG.pending.set(rec.invId, { rec: rec });
        rec.send();
        sent++;
        if (sent % 5 === 0 || sent === total) ctx.progress(sent, total, 'Placing (' + ENG.recs.filter(function(r) { return r.confirmed; }).length + ' confirmed)');
        await sleep(BUILD_GAP_MS);
      }
      if (!ctx.stopped()) await confirmPending(ctx, setTool);
      for (let round = 1, last = -1; round <= 5 && !ctx.stopped(); round++) {
        const wrong = await fixUp(ctx, setTool, pid, pools);
        if (!wrong || wrong === last) break;
        last = wrong;
      }
    } finally {
      if (kct !== null) { _sendTool(kct, null, null); await sleep(210); _sendTool(kct, null, null); await sleep(210); }
      else { _chat(':bh'); await sleep(250); _chat(':bs'); await sleep(250); }
    }
    let placed = 0;
    ENG.recs.forEach(function(r) { if (isRight(r)) { placed++; if (ctx.onPlaced) ctx.onPlaced(r.item); } });
    const failed = ENG.recs.length - placed;
    ENG.pending = null; ENG.recs = null; ENG.byTile = null;
    return { placed: placed, failed: failed, total: total };
  }
  function isRight(rec) {
    if (!rec.confirmed || !rec.landed) return false;
    const l = rec.landed;
    return _recMatches(rec, l.x, l.y, l.z, l.facing, l.state);
  }
  // A FurniListRemove without a matching ObjectAdd: look for it in the live room before
  // calling it lost, so the fix-up never places a duplicate.
  function _adoptFromRoom(rec, taken) {
    const fl = (window.Room && window.Room.floorItems) || {};
    for (const k in fl) {
      const f = fl[k];
      if (taken.has(f.id) || f.typeId !== rec.item.typeId) continue;
      if (!_recMatches(rec, f.x, f.y, Number(f.z), f.facing, _stateOf(f))) continue;
      taken.add(f.id);
      rec.confirmed = true; rec.roomId = f.id;
      rec.landed = { x: f.x, y: f.y, z: Number(f.z), facing: f.facing, state: _stateOf(f) };
      return true;
    }
    return false;
  }
  // _confirmPendingPlacements: 2.5 s grace, then resend what's unconfirmed per z/state
  // group every 1.5 s until empty or 3 rounds in a row without progress.
  async function confirmPending(ctx, setTool) {
    ctx.status('Waiting for placement confirmations…');
    await sleep(2500);
    let stagnant = 0, round = 0;
    while (ENG.pending.size && !ctx.stopped()) {
      round++;
      const before = ENG.pending.size;
      const groups = new Map();
      ENG.pending.forEach(function(e) { const k = e.rec.item.z + '|' + e.rec.item.state; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e.rec); });
      ctx.status('Retrying ' + before + ' unconfirmed placement(s), round ' + round + '…');
      for (const list of groups.values()) {
        await setTool(list[0].item.z, list[0].item.state);
        for (const r of list) { r.send(); await sleep(BUILD_GAP_MS); } // paced: build cooldown
      }
      await sleep(1500);
      if (ENG.pending.size === before) { if (++stagnant >= 3) break; } else stagnant = 0;
    }
  }
  // _verifyAndFixPositions: pick up what landed wrong (PickupObject, paced 150 ms,
  // confirmed by ObjectRemove/UnseenItems), then re-place everything still wrong from fresh pools.
  async function fixUp(ctx, setTool, pid, pools) {
    const taken = new Set(ENG.recs.filter(function(r) { return r.roomId !== null; }).map(function(r) { return r.roomId; }));
    ENG.recs.forEach(function(r) { if (!r.confirmed && r.left) _adoptFromRoom(r, taken); });
    const wrong = ENG.recs.filter(function(r) { return !isRight(r); });
    if (!wrong.length) return 0;
    const pickupList = wrong.filter(function(r) { return r.confirmed && r.roomId !== null; });
    ctx.status('Fixing ' + wrong.length + ' item(s) (' + pickupList.length + ' on the wrong spot)…');
    const stuck = new Set();
    if (pickupList.length) {
      const pick = _outId('PickupObject');
      if (pick === null) pickupList.forEach(function(r) { stuck.add(r); });
      else {
        ENG.pickups = new Map();
        pickupList.forEach(function(r) { ENG.pickups.set(r.roomId, r); });
        for (let pass = 0, last = -1, stag = 0; ENG.pickups.size && !ctx.stopped(); pass++) {
          for (const id of Array.from(ENG.pickups.keys())) {
            if (!ENG.pickups.has(id) || ctx.stopped()) continue;
            window.sendPacket('OUT', pick, '{i:10}{i:' + id + '}');
            await sleep(150);
          }
          await sleep(400);
          if (ENG.pickups.size === last) { if (++stag >= 3) break; } else { stag = 0; last = ENG.pickups.size; }
        }
        ENG.pickups.forEach(function(r) { stuck.add(r); });
        ENG.pickups = null;
      }
    }
    // Re-read the inventory: picked-up items come back (possibly under new ids) and items
    // that never left it are free again; what is in the room is simply not listed.
    await sleep(300);
    await requestInventory(6000);
    pools.clear();
    inventoryByType().forEach(function(v, k) { pools.set(k, v); });
    ENG.pending = new Map();
    const redo = wrong.filter(function(r) { return !stuck.has(r); })
      .sort(function(a, b) { return (a.item.z - b.item.z) || (a.item.state - b.item.state); });
    for (const r of redo) {
      if (ctx.stopped()) break;
      const pool = pools.get(r.item.typeId);
      const inv = pool && pool.length ? pool.shift() : null;
      if (!inv) continue;
      r.invId = inv.id; r.placementId = inv.placementId;
      r.confirmed = false; r.left = false; r.landed = null; r.roomId = null;
      await setTool(r.item.z, r.item.state);
      ENG.pending.set(r.invId, { rec: r });
      r.send();
      await sleep(BUILD_GAP_MS);
    }
    await confirmPending(ctx, setTool);
    return wrong.length;
  }

  // ── Rooms (afk-room-builder.js flow: CreateFlat → enter → floor → re-enter) ──
  function _waitPacket(name, match, ms) {
    return new Promise(function(resolve) {
      let done = false;
      const t = setTimeout(function() { if (!done) { done = true; resolve(null); } }, ms || 8000);
      window.onPacket(name, function(p) {
        if (done) return;
        let v; try { v = match ? match(p) : true; } catch (e) { v = undefined; }
        if (v === undefined || v === false || v === null) return;
        done = true; clearTimeout(t); resolve(v);
      });
    });
  }
  async function enterRoom(roomId) {
    const id = _outId('OpenFlatConnection');
    if (id === null) return false;
    const ready = _waitPacket('RoomReady', function(p) { return p.parsed && Number(p.parsed.roomId) === Number(roomId); }, 10000);
    window.sendPacket('OUT', id, '{i:' + roomId + '}{b:false}{b:false}');
    return !!(await ready);
  }
  const FLOOR_64 = Array(64).fill('0'.repeat(64)).join('\\r') + '\\r';
  async function setFloor64(roomId) {
    const id = _outId('UpdateFloorProperties');
    if (id === null) throw new Error('UpdateFloorProperties not found in PKT.');
    window.sendPacket('OUT', id, '{s:"' + FLOOR_64 + '"}{i:0}{i:0}{i:2}{i:0}{i:0}{i:-1}');
    await sleep(1500); // the server reloads the room after a floor change
    if (roomId == null) return true;
    for (let i = 0; i < 3; i++) { if (i) await sleep(2000); if (await enterRoom(roomId)) return true; }
    return false;
  }
  async function createRoom(name) {
    const id = _outId('CreateFlat');
    if (id === null) throw new Error('CreateFlat not found in PKT.');
    const created = _waitPacket('FlatCreated', function(p) { const r = window.makeReader(p.raw); return { roomId: r.int(), name: r.str() }; }, 8000);
    window.sendPacket('OUT', id, '{s:"' + String(name).replace(/"/g, '\\"') + '"}{s:""}{s:"model_c"}{i:32}{i:10}{i:0}');
    const room = await created;
    if (!room) throw new Error('No FlatCreated for "' + name + '".');
    if (!await enterRoom(room.roomId)) throw new Error('Could not enter new room ' + room.roomId + '.');
    await sleep(800);
    if (!await setFloor64(room.roomId)) throw new Error('Could not re-enter room ' + room.roomId + ' after the floor change.');
    await sleep(800);
    return room.roomId;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Light Art. A light is one hfdiy_NewLight_<size>_xueze floor furni. Everything in this
  // model is measured from the real .nitro bundles (furnis.databin.uk mirror, 2026-11-04):
  //  - layer b of states 0-7 is a soft ball of one pure colour, alpha 0.5 in the centre
  //    falling to 0 at the rim (same curve for every size), state 8 = no ball.
  //  - that layer has ink ADD + alpha 200: lamps ADD light, per channel, clipped at 255.
  //    One lamp's centre is colour × 0.5 × 200/255 ≈ 39%, two stacked ≈ 78%. Adding is
  //    commutative, so placement order and depth don't matter, and any colour is reachable
  //    by overlapping balls. Matches the Python tool's screenshot values (0x63, 0xC8).
  //  - the ball's centre is NOT on the furni's anchor: it sits `rise` px above it.
  //  - nothing can darken: the art needs a black room behind it.
  // ════════════════════════════════════════════════════════════════════════════
  const LIGHT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
  const LAMP_PAGE = 368;
  const LAMPS = {
    S: { typeId: 886600854, offerId: 36845, radius: 31, rise: 16 },
    M: { typeId: 886600853, offerId: 36843, radius: 63, rise: 48 },
    L: { typeId: 886600852, offerId: 36844, radius: 95, rise: 80 },
    XL: { typeId: 886600851, offerId: 36842, radius: 159, rise: 144 },
    XXL: { typeId: 886600850, offerId: 36841, radius: 223, rise: 208 },
  };
  const LIGHT_COLORS = [[0, 'wit', 255, 255, 255], [1, 'rood', 255, 0, 0], [2, 'oranje', 255, 153, 0], [3, 'geel', 255, 255, 0],
    [4, 'groen', 0, 255, 0], [5, 'cyan', 0, 255, 255], [6, 'blauw', 0, 51, 255], [7, 'paars', 204, 0, 255]]
    .map(function(c) { return { code: c[0], name: c[1], rgb: [c[2], c[3], c[4]] }; });
  const LAMP_LAYER_ALPHA = 200 / 255;
  // Sprite alpha by distance from the centre, in 1/32 of the radius (mean over all sizes;
  // no size differs more than 0.009 from it).
  const LAMP_ALPHA = [0.4998, 0.4918, 0.4822, 0.4714, 0.4593, 0.446, 0.432, 0.417, 0.4011, 0.3846, 0.3673, 0.3493, 0.331, 0.3123, 0.2933, 0.2743, 0.2556,
    0.2366, 0.2172, 0.1978, 0.179, 0.1606, 0.1426, 0.1251, 0.1082, 0.0919, 0.0763, 0.0616, 0.0479, 0.0354, 0.0239, 0.0136, 0.0063];

  const _lampKernels = new Map();
  function lampKernel(radius, scale) {
    const key = radius + '|' + scale;
    let k = _lampKernels.get(key);
    if (k) return k;
    const R = Math.floor(radius / scale), size = R * 2 + 1, data = new Float32Array(size * size);
    let energy = 0;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const t = Math.sqrt(x * x + y * y) * scale / radius * 32;
      if (t >= 32) continue;
      const i = Math.floor(t), v = (LAMP_ALPHA[i] + (LAMP_ALPHA[i + 1] - LAMP_ALPHA[i]) * (t - i)) * LAMP_LAYER_ALPHA;
      data[(y + R) * size + x + R] = v;
      energy += v * v;
    }
    k = { R: R, size: size, data: data, energy: energy };
    _lampKernels.set(key, k);
    return k;
  }

  // ── Hotel geometry ──
  // screen x = (x − y)·32, screen y = (x + y)·16 − z·32. Lamps can only move sideways in
  // whole steps of (x − y), so there are 32 px wide columns; height is free through :bh.
  // Every lamp sits on the x+y = 63/64 diagonal (+0.5 :bh compensates the 64 row).
  const LIGHT_COL = 32, LIGHT_ROW = 8, LIGHT_BH_MIN = -24.5, LIGHT_BH_MAX = 63;
  const LIGHT_MAX_RISE = LAMPS.XXL.rise;
  const LIGHT_MAX_H = (LIGHT_BH_MAX - LIGHT_BH_MIN) * 32 - LIGHT_MAX_RISE;
  // :bh of canvas y = 0: the art is centred on height 0 when that fits, else as low as allowed.
  function lightTopBh(H) {
    const span = (H + LIGHT_MAX_RISE) / 32;
    return Math.round(Math.max(span / 2, LIGHT_BH_MIN + span) * 4) / 4;
  }
  function hotelPos(col, cols, anchorY, topBh) {
    const d = col - Math.floor(cols / 2), C = (63 + d) % 2 === 0 ? 63 : 64;
    return { x: (C + d) / 2, y: (C - d) / 2, bh: Math.round((topBh - anchorY / 32 + (C - 63) * 0.5) * 100) / 100 };
  }

  // ── Fit ──
  // Matching pursuit on the residual (target − light so far): repeatedly add the lamp
  // (size, column, height, colour) that lowers the error most. Light can't be taken back,
  // so too bright costs LIGHT_OVER times as much as too dark (except where the target is
  // already at full brightness: the screen clips there anyway). That error is convex and
  // adding light only lowers the residual, so a candidate's gain can only shrink and a lazy
  // heap finds the true best. Refine rounds then take each lamp out and put back the best
  // nearby alternative (or nothing), which removes what later lamps made redundant; freed
  // budget is spent again. Works at half resolution on a target blurred to what the
  // smallest ball can draw; big kernels are sampled with a stride when scoring, always
  // applied in full.
  const LIGHT_WORK = 2, LIGHT_SPILL_WEIGHT = 0.5, LIGHT_OVER = 2.5, LIGHT_BLUR = 4, LIGHT_REFINE_ROUNDS = 2;
  const LIGHT_LEVELS = [51, 153, 204, 255];
  const LIGHT_REFINE_ROWS = [0, -1, 1, -2, 2, -4, 4];
  function boxBlur3(buf, w, h, radius) {
    const tmp = new Float32Array(buf.length), win = radius * 2 + 1;
    for (let c = 0; c < 3; c++) {
      for (let y = 0; y < h; y++) {
        let s = 0;
        for (let x = -radius; x <= radius; x++) s += buf[(y * w + Math.max(0, Math.min(w - 1, x))) * 3 + c];
        for (let x = 0; x < w; x++) {
          tmp[(y * w + x) * 3 + c] = s / win;
          s += buf[(y * w + Math.min(w - 1, x + radius + 1)) * 3 + c] - buf[(y * w + Math.max(0, x - radius)) * 3 + c];
        }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = -radius; y <= radius; y++) s += tmp[(Math.max(0, Math.min(h - 1, y)) * w + x) * 3 + c];
        for (let y = 0; y < h; y++) {
          buf[(y * w + x) * 3 + c] = s / win;
          s += tmp[(Math.min(h - 1, y + radius + 1) * w + x) * 3 + c] - tmp[(Math.max(0, y - radius) * w + x) * 3 + c];
        }
      }
    }
  }
  async function fitLights(target, opts, shouldStop, onProgress) {
    const W = target.width, H = target.height, cols = Math.floor(W / LIGHT_COL), rows = Math.max(1, Math.ceil(H / LIGHT_ROW));
    const w = Math.floor(W / LIGHT_WORK), h = Math.max(1, Math.floor(H / LIGHT_WORK));
    const R = new Float32Array(w * h * 3), over = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let dy = 0; dy < LIGHT_WORK; dy++) for (let dx = 0; dx < LIGHT_WORK; dx++)
        s += target.data[(Math.min(H - 1, y * LIGHT_WORK + dy) * W + x * LIGHT_WORK + dx) * 3 + c];
      R[(y * w + x) * 3 + c] = s / (LIGHT_WORK * LIGHT_WORK);
    }
    boxBlur3(R, w, h, LIGHT_BLUR);
    for (let i = 0; i < R.length; i++) over[i] = R[i] >= 250 ? 0 : LIGHT_OVER;
    const sizes = LIGHT_SIZES.map(function(name) {
      const k = lampKernel(LAMPS[name].radius, LIGHT_WORK);
      return { name: name, k: k, stride: Math.max(1, Math.ceil(k.size / 40)) };
    });
    const colors = LIGHT_COLORS.map(function(c) {
      return { code: c.code, name: c.name, rgb: c.rgb, lv: c.rgb.map(function(v) { return LIGHT_LEVELS.indexOf(v); }),
        n2: c.rgb[0] * c.rgb[0] + c.rgb[1] * c.rgb[1] + c.rgb[2] * c.rgb[2] };
    });
    const n = sizes.length * cols * rows;
    const cxOf = function(col) { return Math.round((col * LIGHT_COL + LIGHT_COL / 2) / LIGHT_WORK); };
    const cyOf = function(row) { return Math.round(row * LIGHT_ROW / LIGHT_WORK); };

    // Best colour for a lamp here: per channel and per brightness level the error drop over
    // the kernel, then each colour is just the sum of its three channels. → _gain, _color.
    const lvl = new Float64Array(12);
    let _gain = 0, _color = 0;
    function score(si, col, row) {
      const sz = sizes[si], k = sz.k, Rk = k.R, D = k.size, d = k.data, st = sz.stride, cx = cxOf(col), cy = cyOf(row);
      lvl.fill(0);
      let e = 0;
      const y0 = Math.max(-Rk, -cy), y1 = Math.min(Rk, h - 1 - cy), x0 = Math.max(-Rk, -cx), x1 = Math.min(Rk, w - 1 - cx);
      for (let yy = y0; yy <= y1; yy += st) {
        const krow = (yy + Rk) * D + Rk, base = (cy + yy) * w + cx;
        for (let xx = x0; xx <= x1; xx += st) {
          const v = d[krow + xx];
          if (v === 0) continue;
          e += v * v;
          const i = (base + xx) * 3;
          for (let ch = 0; ch < 3; ch++) {
            const r = R[i + ch], o = over[i + ch], fr = r >= 0 ? r * r : o * r * r;
            for (let l = 0; l < 4; l++) {
              const q = r - LIGHT_LEVELS[l] * v;
              lvl[ch * 4 + l] += fr - (q >= 0 ? q * q : o * q * q);
            }
          }
        }
      }
      const m = st * st, spill = LIGHT_SPILL_WEIGHT * Math.max(0, k.energy - e * m);
      _gain = -Infinity;
      for (let ci = 0; ci < colors.length; ci++) {
        const c = colors[ci];
        let g = -c.n2 * spill / m;
        for (let ch = 0; ch < 3; ch++) if (c.lv[ch] >= 0) g += lvl[ch * 4 + c.lv[ch]];
        if (g > _gain) { _gain = g; _color = ci; }
      }
      _gain *= m;
    }
    function apply(lamp, sign) {
      const k = sizes[lamp.size].k, c = colors[lamp.color].rgb, Rk = k.R, D = k.size, d = k.data, cx = cxOf(lamp.col), cy = cyOf(lamp.row);
      const y0 = Math.max(-Rk, -cy), y1 = Math.min(Rk, h - 1 - cy), x0 = Math.max(-Rk, -cx), x1 = Math.min(Rk, w - 1 - cx);
      for (let yy = y0; yy <= y1; yy++) {
        const krow = (yy + Rk) * D + Rk, base = (cy + yy) * w + cx;
        for (let xx = x0; xx <= x1; xx++) {
          const v = d[krow + xx];
          if (v === 0) continue;
          const i = (base + xx) * 3;
          R[i] -= sign * c[0] * v; R[i + 1] -= sign * c[1] * v; R[i + 2] -= sign * c[2] * v;
        }
      }
    }

    // A lamp must at least be worth this fraction of a perfectly fitting small red ball.
    const minGain = 0.015 * 65025 * sizes[0].k.energy;

    const lamps = [];
    const gains = new Float64Array(n);
    let heap = [];
    const heapPush = function(id) {
      heap.push(id);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (gains[heap[p]] >= gains[id]) break;
        heap[i] = heap[p]; i = p;
      }
      heap[i] = id;
    };
    const heapPop = function() {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        let i = 0;
        const len = heap.length, g = gains[last];
        for (;;) {
          let c = 2 * i + 1;
          if (c >= len) break;
          if (c + 1 < len && gains[heap[c + 1]] > gains[heap[c]]) c++;
          if (gains[heap[c]] <= g) break;
          heap[i] = heap[c]; i = c;
        }
        heap[i] = last;
      }
      return top;
    };
    let lastTick = Date.now();
    async function tick(label, a, b) {
      if (Date.now() - lastTick < 60) return;
      await sleep(0);
      lastTick = Date.now();
      if (shouldStop()) throw new Error('Stopped.');
      onProgress(label, a, b);
    }
    async function greedy(label) {
      heap = [];
      for (let id = 0; id < n; id++) {
        score(Math.floor(id / (cols * rows)), Math.floor(id / rows) % cols, id % rows);
        if (_gain > minGain) { gains[id] = _gain; heapPush(id); }
        await tick('scoring', id, n);
      }
      while (lamps.length < opts.maxLamps && heap.length) {
        const id = heapPop(), si = Math.floor(id / (cols * rows)), col = Math.floor(id / rows) % cols, row = id % rows;
        score(si, col, row);
        const g = _gain, color = _color;
        await tick(label, lamps.length, opts.maxLamps);
        if (g <= minGain) continue;
        gains[id] = g;
        if (heap.length && g < gains[heap[0]]) { heapPush(id); continue; }
        const lamp = { size: si, col: col, row: row, color: color };
        apply(lamp, 1);
        lamps.push(lamp);
        heapPush(id);
      }
    }
    async function refine(round) {
      for (let i = 0; i < lamps.length; i++) {
        const l = lamps[i];
        apply(l, -1);
        let best = null, bestGain = minGain;
        for (let si = Math.max(0, l.size - 1); si <= Math.min(sizes.length - 1, l.size + 1); si++)
          for (let col = Math.max(0, l.col - 1); col <= Math.min(cols - 1, l.col + 1); col++)
            for (let dr = 0; dr < LIGHT_REFINE_ROWS.length; dr++) {
              const row = l.row + LIGHT_REFINE_ROWS[dr];
              if (row < 0 || row >= rows) continue;
              score(si, col, row);
              if (_gain > bestGain) { bestGain = _gain; best = { size: si, col: col, row: row, color: _color }; }
            }
        if (best) { apply(best, 1); lamps[i] = best; }
        else lamps.splice(i--, 1);
        await tick('refining ' + (round + 1), Math.max(0, i), lamps.length);
      }
    }
    await greedy('placing');
    for (let round = 0; round < LIGHT_REFINE_ROUNDS; round++) {
      await refine(round);
      await greedy('filling');
    }

    const topBh = lightTopBh(H);
    const lights = lamps.map(function(l) {
      const name = sizes[l.size].name, c = colors[l.color];
      const cx = l.col * LIGHT_COL + LIGHT_COL / 2, cy = l.row * LIGHT_ROW;
      const pos = hotelPos(l.col, cols, cy + LAMPS[name].rise, topBh);
      return { cx: cx, cy: cy, size: name, colorCode: c.code, colorName: c.name, x: pos.x, y: pos.y, bh: pos.bh };
    });
    lights.sort(function(a, b) { return (a.bh - b.bh) || (a.colorCode - b.colorCode) || (a.x - b.x); });
    const preview = renderLights(lights, W, H);
    let err = 0;
    for (let i = 0; i < preview.data.length; i++) err += Math.abs(preview.data[i] - target.data[i]);
    return { lights: lights, preview: preview, target: target, columns: cols, match: 1 - err / preview.data.length / 255 };
  }
  // What the room shows at zoom 1 on a black background.
  function renderLights(lights, W, H) {
    const buf = new Float32Array(W * H * 3);
    lights.forEach(function(l) {
      const k = lampKernel(LAMPS[l.size].radius, 1), c = LIGHT_COLORS[l.colorCode].rgb, Rk = k.R;
      for (let yy = Math.max(-Rk, -l.cy); yy <= Math.min(Rk, H - 1 - l.cy); yy++) {
        const row = (yy + Rk) * k.size + Rk, base = (l.cy + yy) * W + l.cx;
        for (let xx = Math.max(-Rk, -l.cx); xx <= Math.min(Rk, W - 1 - l.cx); xx++) {
          const v = k.data[row + xx], i = (base + xx) * 3;
          buf[i] += c[0] * v; buf[i + 1] += c[1] * v; buf[i + 2] += c[2] * v;
        }
      }
    });
    const out = new Uint8ClampedArray(W * H * 3);
    for (let i = 0; i < out.length; i++) out[i] = buf[i];
    return { width: W, height: H, data: out };
  }

  // ── Image → target ──
  function lum3(r, g, b) { return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; }
  // RGB working images: { width, height, data: Uint8ClampedArray, 3 bytes per pixel }.
  // Transparent pixels count as black: there is no light there.
  function toRGB(src) {
    const n = src.width * src.height, d = new Uint8ClampedArray(n * 3);
    for (let i = 0; i < n; i++) {
      const a = src.data[i * 4 + 3] / 255;
      d[i * 3] = src.data[i * 4] * a; d[i * 3 + 1] = src.data[i * 4 + 1] * a; d[i * 3 + 2] = src.data[i * 4 + 2] * a;
    }
    return { width: src.width, height: src.height, data: d };
  }
  function rgbCanvas(img) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'), id = x.createImageData(img.width, img.height);
    for (let i = 0, n = img.width * img.height; i < n; i++) { id.data[i * 4] = img.data[i * 3]; id.data[i * 4 + 1] = img.data[i * 3 + 1]; id.data[i * 4 + 2] = img.data[i * 3 + 2]; id.data[i * 4 + 3] = 255; }
    x.putImageData(id, 0, 0);
    return c;
  }
  function canvasRGB(c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); return toRGB({ width: c.width, height: c.height, data: d.data }); }
  function resizeRGB(img, w, h) {
    w = Math.max(1, w); h = Math.max(1, h);
    let c = rgbCanvas(img);
    while (c.width / 2 > w && c.height / 2 > h) {
      const half = document.createElement('canvas');
      half.width = Math.max(w, Math.round(c.width / 2)); half.height = Math.max(h, Math.round(c.height / 2));
      const hx = half.getContext('2d'); hx.imageSmoothingQuality = 'high'; hx.drawImage(c, 0, 0, half.width, half.height);
      c = half;
    }
    const o = document.createElement('canvas');
    o.width = w; o.height = h;
    const ox = o.getContext('2d'); ox.imageSmoothingQuality = 'high'; ox.drawImage(c, 0, 0, w, h);
    return canvasRGB(o);
  }
  // Near-white connected to the image edge → black; internal whites (eyes, teeth) stay.
  function removeEdgeBright(img, thr) {
    const w = img.width, h = img.height, d = img.data, seen = new Uint8Array(w * h), stack = [];
    const isBg = function(i) { return d[i * 3] >= thr && d[i * 3 + 1] >= thr && d[i * 3 + 2] >= thr; };
    for (let x = 0; x < w; x++) { stack.push(x, (h - 1) * w + x); }
    for (let y = 0; y < h; y++) { stack.push(y * w, y * w + w - 1); }
    while (stack.length) {
      const i = stack.pop();
      if (seen[i] || !isBg(i)) continue;
      seen[i] = 1;
      d[i * 3] = d[i * 3 + 1] = d[i * 3 + 2] = 0;
      const x = i % w, y = (i - x) / w;
      if (x + 1 < w) stack.push(i + 1);
      if (x > 0) stack.push(i - 1);
      if (y + 1 < h) stack.push(i + w);
      if (y > 0) stack.push(i - w);
    }
    return img;
  }
  // Light can't be dimmed below one soft ball, so dim images read better stretched to full
  // range; a little extra saturation survives the blur of the overlapping balls.
  function enhanceTarget(img, saturation) {
    const d = img.data, hist = new Uint32Array(256);
    let lit = 0;
    for (let i = 0; i < d.length; i += 3) { const m = Math.max(d[i], d[i + 1], d[i + 2]); if (m > 8) { hist[m]++; lit++; } }
    let top = 255;
    for (let v = 255, seen = 0; v > 0; v--) { seen += hist[v]; if (seen >= lit * 0.005) { top = v; break; } }
    const gain = Math.min(2.5, 255 / Math.max(1, top));
    for (let i = 0; i < d.length; i += 3) {
      const l = lum3(d[i], d[i + 1], d[i + 2]) * 255;
      for (let c = 0; c < 3; c++) d[i + c] = (l + (d[i + c] - l) * saturation) * gain;
    }
    return img;
  }
  function prepareLightTarget(src, columns) {
    const img = removeEdgeBright(toRGB(src), 238);
    let W = columns * LIGHT_COL, H = Math.max(LIGHT_COL, Math.round(src.height * W / Math.max(1, src.width)));
    if (H > LIGHT_MAX_H) { W = Math.max(LIGHT_COL, Math.floor(W * LIGHT_MAX_H / H / LIGHT_COL) * LIGHT_COL); H = LIGHT_MAX_H; }
    return enhanceTarget(resizeRGB(img, W, H), 1.2);
  }
  async function optimizeLightArt(src, opts, shouldStop, onProgress) {
    return fitLights(prepareLightTarget(src, opts.columns), opts, shouldStop, onProgress);
  }
  // Catalogue offer of a lamp: the live cache room-clone.js keeps (every opened CatalogPage)
  // wins, the offers captured in the Python tool's catalog_cache.json are the fallback.
  function resolveLamp(size) {
    const lamp = LAMPS[size];
    let catalog = [];
    try { catalog = window.__ghl_rcCatalog ? window.__ghl_rcCatalog() : JSON.parse(localStorage.getItem('__ghk_rc_catalog') || '[]'); } catch (e) {}
    const offer = catalog.find(function(o) { return Array.isArray(o.ints) && o.ints.indexOf(lamp.typeId) >= 0; });
    return { size: size, typeId: lamp.typeId, pageId: offer ? offer.pageId : LAMP_PAGE, offerId: offer ? offer.offerId : lamp.offerId };
  }

  // typeId → offer, for everything with a fixed catalogue offer.
  const OFFER_BY_TYPE = new Map();
  Object.keys(MATERIALS).forEach(function(k) {
    MATERIALS[k].items.forEach(function(c) { OFFER_BY_TYPE.set(c.typeId, { label: MATERIALS[k].prefix + '*' + c.n, pageId: c.pageId, offerId: c.offerId }); });
  });
  OFFER_BY_TYPE.set(NUMERIC.typeId, NUMERIC);
  const RESUME_KEY = '__ghk_px_mega_resume';
  function itemKey(it) { return [it.room || 1, it.panel || 0, it.kind || '', it.typeId, it.x, it.y, heightStr(it.z), it.state, it.rotation].join('|'); }

  function init() {
    const style = document.createElement('style');
    style.textContent = [
      '#__px_panel{position:fixed;top:70px;right:20px;width:460px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__px_panel *{box-sizing:border-box}',
      '.__px_wrap{display:flex;flex-direction:column;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}',
      '.__px_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__px_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__px_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__px_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__px_close:hover{color:#eceefb}',
      '#__px_body{padding:12px;display:flex;flex-direction:column;gap:10px;max-height:80vh;overflow-y:auto}',
      '.__px_card{background:#1c1e2a;border:1px solid #23252f;border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:8px}',
      '.__px_card h4{margin:0;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#82849a}',
      '.__px_desc{font-size:9px;color:#5c5e6b;line-height:1.5}',
      '.__px_btn{font-size:11px;font-weight:600;padding:7px 10px;border-radius:8px;border:none;cursor:pointer;color:#0A0B10;background:#A6B0FF}',
      '.__px_btn:hover{filter:brightness(1.08)}',
      '.__px_btn.secondary{background:#23252f;color:#eceefb}',
      '.__px_btn.on{background:rgba(108,124,255,0.16);color:#A6B0FF;outline:1px solid #6C7CFF}',
      '.__px_btn.danger{background:#5a2330;color:#ffd5dc}',
      '.__px_btn:disabled{opacity:.45;cursor:not-allowed;filter:none}',
      '.__px_row{display:flex;gap:6px;align-items:center}',
      '.__px_grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}',
      '.__px_grid label{display:flex;flex-direction:column;gap:3px;font-size:10px;color:#82849a}',
      '.__px_checks{display:flex;flex-wrap:wrap;gap:4px 12px}',
      '.__px_checks label{display:flex;gap:5px;align-items:center;font-size:10px;color:#c9cbe0;cursor:pointer}',
      '#__px_panel input[type=text],#__px_panel select{font-size:11px;padding:5px 7px;border:1px solid #23252f;border-radius:6px;background:#0A0B10;color:#eceefb;outline:none;width:100%}',
      '#__px_panel input[type=text]:focus{border-color:#6C7CFF}',
      '#__px_panel input[type=range]{width:100%;accent-color:#6C7CFF}',
      '.__px_prev{display:flex;gap:8px}',
      '.__px_prev canvas{flex:1;width:0;height:170px;background:repeating-conic-gradient(#1a1b24 0 25%,#22232e 0 50%) 0 0/14px 14px;border-radius:6px;image-rendering:pixelated;object-fit:contain}',
      '#__px_panel[data-mode=light] .__px_prev canvas{image-rendering:auto}',
      '.__px_info{font-size:10px;color:#c9cbe0;line-height:1.5}',
      '.__px_used{display:flex;flex-wrap:wrap;gap:3px;max-height:70px;overflow-y:auto}',
      '.__px_used span{display:inline-flex;align-items:center;gap:3px;font-size:9px;color:#c9cbe0;background:#0A0B10;border-radius:4px;padding:2px 4px}',
      '.__px_used i{width:9px;height:9px;border-radius:2px;display:inline-block}',
      '.__px_bar{height:6px;background:#0A0B10;border-radius:3px;overflow:hidden}',
      '.__px_bar div{height:100%;width:0;background:#6C7CFF;transition:width .15s}',
      '.__px_status{font-size:10px;color:#c9cbe0;line-height:1.5;word-break:break-word}',
      '#__px_panel .__px_sec{display:none!important}',
      '#__px_panel[data-mode=pixel] .__px_on_pixel,#__px_panel[data-mode=mega] .__px_on_mega,#__px_panel[data-mode=light] .__px_on_light{display:flex!important}',
    ].join('');
    document.head.appendChild(style);

    const matOptions = Object.keys(MATERIALS).map(function(k) { return '<option value="' + k + '">' + MATERIALS[k].label + '</option>'; }).join('');
    const p = document.createElement('div');
    p.id = '__px_panel';
    p.setAttribute('data-mode', 'pixel');
    p.innerHTML =
      '<div class="__px_wrap">' +
        '<div class="__px_hdr" id="__px_hdr"><span class="__px_eyebrow">Gheloo</span><span class="__px_title">PixelArt</span><span class="__px_close" id="__px_close">&times;</span></div>' +
        '<div id="__px_body">' +
          '<div class="__px_card">' +
            '<div class="__px_row">' +
              '<button class="__px_btn secondary on" data-mode="pixel" style="flex:1">Pixel art</button>' +
              '<button class="__px_btn secondary" data-mode="mega" style="flex:1">Mega Foto</button>' +
              '<button class="__px_btn secondary" data-mode="light" style="flex:1">Light Art</button>' +
            '</div>' +
            '<div class="__px_row __px_sec __px_on_pixel __px_on_mega"><span style="font-size:10px;color:#82849a;width:60px">Material</span><select id="__px_mat">' + matOptions + '</select></div>' +
            '<div class="__px_row"><button class="__px_btn secondary" id="__px_pick" style="flex:1">Choose image</button><button class="__px_btn secondary" id="__px_preview" style="flex:1">Refresh preview</button></div>' +
            '<div class="__px_prev"><canvas id="__px_orig"></canvas><canvas id="__px_out"></canvas></div>' +
            '<div class="__px_info" id="__px_info">Choose an image to see the preview.</div>' +
            '<div class="__px_used" id="__px_used"></div>' +
          '</div>' +
          '<div class="__px_card __px_sec __px_on_pixel __px_on_mega">' +
            '<h4>Size &amp; detail</h4>' +
            '<div class="__px_grid">' +
              '<label>Max width<input type="text" id="__px_maxw" value="126"></label>' +
              '<label>Max height<input type="text" id="__px_maxh" value="87"></label>' +
              '<label>Detail <span id="__px_detv">8/10</span><input type="range" id="__px_detail" min="1" max="10" value="8"></label>' +
            '</div>' +
            '<div class="__px_desc">Lower detail cleans up stray single-colour pixels and fills tiny holes; 10 keeps every pixel. Neon = 3 blocks per pixel; mini blocks = 2 pixels per tile (:bd 4/2).</div>' +
          '</div>' +
          '<div class="__px_card __px_sec __px_on_pixel __px_on_mega">' +
            '<h4>Placement</h4>' +
            '<div class="__px_grid">' +
              '<label>Start X<input type="text" id="__px_sx" value="63"></label>' +
              '<label>Start Y<input type="text" id="__px_sy" value="0"></label>' +
              '<label class="__px_sec __px_on_pixel">Rotation<input type="text" id="__px_rot" value="0"></label>' +
              '<label class="__px_sec __px_on_pixel">Build height<input type="text" id="__px_bh" value="0"></label>' +
              '<label class="__px_sec __px_on_pixel">Height step<input type="text" id="__px_step" value="1"></label>' +
            '</div>' +
            '<button class="__px_btn secondary" id="__px_tile">Pick start tile (click a tile in-game)</button>' +
            '<div class="__px_desc">Start X/Y is the right-most pixel block. Image rows are stacked by height, columns run along one diagonal tile line. Mega Foto only uses these for the room preview; its real build picks its own spots per room.</div>' +
          '</div>' +
          '<div class="__px_card __px_sec __px_on_mega">' +
            '<h4>Mega Foto</h4>' +
            '<div class="__px_grid">' +
              '<label>Camera panel<select id="__px_cam"><option value="10">10×10</option><option value="20">20×20</option></select></label>' +
              '<label>Base height<input type="text" id="__px_front" value="0"></label>' +
              '<label>Rotation<input type="text" id="__px_mrot" value="0"></label>' +
              '<label>Background *n<input type="text" id="__px_bg" value="14"></label>' +
              '<label>Room name<input type="text" id="__px_rname" value="Mega Foto"></label>' +
              '<label>Only panels<input type="text" id="__px_only" placeholder="e.g. 4, 8"></label>' +
            '</div>' +
            '<div class="__px_checks">' +
              '<label><input type="checkbox" id="__px_nums" checked> Panel numbers</label>' +
              '<label><input type="checkbox" id="__px_pad" checked> Pad edges</label>' +
              '<label><input type="checkbox" id="__px_fill"> Fill transparent</label>' +
              '<label><input type="checkbox" id="__px_merge"> Merge identical panels</label>' +
              '<label><input type="checkbox" id="__px_newrooms" checked> Create new rooms</label>' +
            '</div>' +
            '<div class="__px_row"><button class="__px_btn secondary" id="__px_resume_reset" style="flex:1">Reset resume state</button></div>' +
            '<div class="__px_desc">Panel #1 is the bottom-left of the image. With "Create new rooms" every room (64×64 flat floor) is made and entered automatically; otherwise room 1 is built where you stand. A stopped build resumes where it stopped (same image + settings). "Only panels" rebuilds those panels compactly in one new room.</div>' +
          '</div>' +
          '<div class="__px_card __px_sec __px_on_light">' +
            '<h4>Light Art</h4>' +
            '<div class="__px_grid">' +
              '<label>Width (columns)<input type="text" id="__px_lcols" value="32" title="32 hotel pixels per column, max 127"></label>' +
              '<label>Max lamps<input type="text" id="__px_lmax" value="800"></label>' +
              '<label>Rotation<input type="text" id="__px_lrot" value="0"></label>' +
            '</div>' +
            '<div class="__px_row"><button class="__px_btn secondary" id="__px_lplan" style="flex:1">Generate</button><button class="__px_btn secondary" id="__px_bigfloor" style="flex:1" title="Flat 64×64 floor in this room (owner)">64×64 floor</button></div>' +
            '<div class="__px_desc">Balls of light add up, so 8 lamp colours mix into any colour. Generate fits sizes, colours and heights to the image using the real lamp sprites; the preview is what a black room shows at zoom 1. Lamps can only shift sideways per 32 px, so more columns = more detail. Light can\'t darken: build in a room with a black background, on the 64×64 floor.</div>' +
          '</div>' +
          '<div class="__px_card">' +
            '<h4>Room preview</h4>' +
            '<div class="__px_row">' +
              '<button class="__px_btn secondary" id="__px_ghost" style="flex:1">Preview in room</button>' +
              '<button class="__px_btn secondary" id="__px_ghostclear" style="flex:1">Clear preview</button>' +
            '</div>' +
            '<div class="__px_desc">Spawns the whole artwork as one piece in the room you are in, also a Mega Foto that gets built in chunks. Only you see it: nothing is bought or placed, and it is gone when you leave the room. Picking a new start tile moves it.</div>' +
          '</div>' +
          '<div class="__px_card">' +
            '<h4>Build</h4>' +
            '<div class="__px_row">' +
              '<button class="__px_btn secondary" id="__px_buy" style="flex:1">Buy missing</button>' +
              '<button class="__px_btn secondary" id="__px_build" style="flex:1">Start build</button>' +
            '</div>' +
            '<div class="__px_row">' +
              '<button class="__px_btn" id="__px_buybuild" style="flex:1">Buy + build</button>' +
              '<button class="__px_btn danger" id="__px_stop" style="flex:1" disabled>Stop</button>' +
            '</div>' +
            '<div class="__px_bar"><div id="__px_barfill"></div></div>' +
            '<div class="__px_status" id="__px_status">Idle.</div>' +
            '<div class="__px_desc">Builds like Room Clone: height/state through KamerConstructieTool (no :bh chat), a placement every 350 ms (server build cooldown), then retry rounds and a pick-up + re-place pass for anything that landed wrong.</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(p);
    p.style.display = 'none';
    window.__ghk_makeDraggable(p, p.querySelector('#__px_hdr'), '__ghk_px_pos', function(e) { return e.target.id === '__px_close'; });
    p.querySelector('#__px_close').addEventListener('click', function() { p.style.display = 'none'; });
    const $ = function(s) { return p.querySelector(s); };

    let _source = null, _sourceName = '', _mode = 'pixel';
    let _running = false, _stop = false, _pickTile = false, _progStart = 0;
    let _lightPlan = null, _lightPlanKey = '';

    function status(t) { $('#__px_status').textContent = t; }
    function num(id, def) { const v = Number(String($(id).value).replace(',', '.')); return isFinite(v) ? v : def; }
    function int(id, def) { const v = parseInt($(id).value, 10); return isFinite(v) ? v : def; }
    function mat() { return $('#__px_mat').value; }
    function detail() { return Math.max(1, Math.min(10, int('#__px_detail', 8))); }
    function setRunning(on) {
      _running = on;
      p.querySelectorAll('#__px_buy,#__px_build,#__px_buybuild,#__px_pick,#__px_preview,#__px_lplan,#__px_ghost,#__px_ghostclear,button[data-mode]').forEach(function(b) { b.disabled = on; });
      $('#__px_stop').disabled = !on;
    }
    function progress(step, total, label) {
      $('#__px_barfill').style.width = (total > 0 ? Math.min(100, step / total * 100) : 0) + '%';
      const el = (performance.now() - _progStart) / 1000, eta = step > 0 ? el / step * (total - step) : 0;
      const fmt = function(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + 'm' + String(s % 60).padStart(2, '0') + 's'; };
      status(label + ' ' + step + '/' + total + ' (' + (total ? Math.round(step / total * 100) : 0) + '%) — ' + fmt(el) + (step > 0 && step < total ? ', ~' + fmt(eta) + ' left' : ''));
    }
    const ctx = {
      status: status, progress: progress, stopped: function() { return _stop; }, start: function() { _progStart = performance.now(); },
    };
    function guard(fn) {
      return async function() {
        if (_running) return;
        _stop = false;
        setRunning(true);
        try { await fn(); } catch (e) { status('Error: ' + e.message); console.error('[PixelArt]', e); }
        finally { setRunning(false); }
      };
    }

    function drawRGBA(cv, img) {
      cv.width = img.width; cv.height = img.height;
      const c = cv.getContext('2d'), id = c.createImageData(img.width, img.height);
      id.data.set(img.data);
      c.putImageData(id, 0, 0);
    }
    function previewCanvas(canvas) {
      const cv = $('#__px_out');
      cv.width = canvas.width; cv.height = canvas.height;
      cv.getContext('2d').drawImage(canvas, 0, 0);
    }
    function usedChips(counts) {
      $('#__px_used').innerHTML = Array.from(counts.entries()).sort(function(a, b) { return b[1] - a[1]; }).map(function(e) {
        const o = OFFER_BY_TYPE.get(e[0]);
        let color = '#888';
        Object.keys(MATERIALS).forEach(function(k) { MATERIALS[k].items.forEach(function(c) { if (c.typeId === e[0]) color = 'rgb(' + c.rgb.join(',') + ')'; }); });
        return '<span title="' + (o ? o.label : e[0]) + '"><i style="background:' + color + '"></i>' + (o ? o.label.replace(/^.*\*/, '*') : e[0]) + ' × ' + e[1] + '</span>';
      }).join('');
    }
    function paletteImage(img, plan, m) {
      const out = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.width * img.height * 4) };
      plan.forEach(function(q) { const i = (q.py * out.width + q.px) * 4, c = MATERIALS[m].byN[q.n].rgb; out.data[i] = c[0]; out.data[i + 1] = c[1]; out.data[i + 2] = c[2]; out.data[i + 3] = 255; });
      return out;
    }

    // ── Preview per mode ──
    function pixelPlan() {
      const img = prepareImage(_source, Math.max(1, int('#__px_maxw', 126)), Math.max(1, int('#__px_maxh', 87)), detail());
      return { img: img, plan: planFromImage(img, mat(), null) };
    }
    function pixelItems() {
      const r = pixelPlan();
      return layoutPlan(r.plan, mat(), int('#__px_sx', 63), int('#__px_sy', 0), int('#__px_rot', 0), num('#__px_bh', 0), num('#__px_step', 1));
    }
    function megaOpts() {
      const only = String($('#__px_only').value || '').split(/[\s,;]+/).map(function(s) { return parseInt(s, 10); }).filter(function(n) { return n > 0; });
      return { mat: mat(), camera: int('#__px_cam', 10), maxW: Math.max(1, int('#__px_maxw', 126)), maxH: Math.max(1, int('#__px_maxh', 126)), detail: detail(),
        pad: $('#__px_pad').checked, fill: $('#__px_fill').checked, bgN: Math.max(1, Math.min(70, int('#__px_bg', 14))), merge: $('#__px_merge').checked,
        numbers: $('#__px_nums').checked, front: num('#__px_front', 0), rotation: int('#__px_mrot', 0), only: only };
    }
    function refreshPreview() {
      if (!_source) return;
      drawRGBA($('#__px_orig'), _source);
      $('#__px_detv').textContent = detail() + '/10';
      if (_mode === 'pixel') {
        const r = pixelPlan(), items = layoutPlan(r.plan, mat(), 0, 0, 0, 0, 1);
        drawRGBA($('#__px_out'), paletteImage(r.img, r.plan, mat()));
        $('#__px_info').textContent = _sourceName + ': ' + _source.width + '×' + _source.height + ' → ' + r.img.width + '×' + r.img.height + ' px, ' +
          r.plan.length + ' pixels = ' + items.length + ' ' + MATERIALS[mat()].label.toLowerCase() + '.';
        usedChips(countBy(items));
      } else if (_mode === 'mega') {
        const o = megaOpts(), plan = megaPlan(_source, o), cut = plan.cut, S = 4;
        const full = paletteImage(cut.canvas, planFromImage(cut.canvas, o.mat, plan.fillN), o.mat);
        const cv = document.createElement('canvas');
        cv.width = full.width * S; cv.height = full.height * S;
        const c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        const tmp = document.createElement('canvas');
        drawRGBA(tmp, full);
        c.drawImage(tmp, 0, 0, cv.width, cv.height);
        c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1; c.fillStyle = '#fff'; c.font = 'bold ' + Math.max(10, plan.sz.source * S / 3) + 'px system-ui';
        cut.chunks.forEach(function(ch) {
          const x = ch.cx * plan.sz.source * S, y = (cut.rows - 1 - ch.cy) * plan.sz.source * S, w = plan.sz.source * S;
          c.strokeRect(x + 0.5, y + 0.5, w - 1, w - 1);
          c.fillText(String(ch.number), x + 4, y + w - 6);
        });
        previewCanvas(cv);
        const total = plan.rooms.reduce(function(s, r) { return s + r.items.length; }, 0);
        $('#__px_info').textContent = cut.chunks.length + ' panels (' + cut.cols + '×' + cut.rows + ')' + (o.merge ? ', ' + plan.chunks.length + ' unique' : '') +
          ', ' + plan.capacity + ' per room → ' + plan.rooms.length + ' room(s), ' + total + ' furni. Camera ' + plan.sz.camera + '×' + plan.sz.camera +
          (o.mat === 'neon' ? ' (source ' + plan.sz.source + '×' + plan.sz.source + ')' : '') + '.';
        usedChips(countBy([].concat.apply([], plan.rooms.map(function(r) { return r.items; }))));
      } else {
        $('#__px_info').textContent = _sourceName + ': ' + _source.width + '×' + _source.height + '. Press Generate.';
      }
    }
    function setMode(m) {
      _mode = m;
      p.setAttribute('data-mode', m);
      p.querySelectorAll('[data-mode]').forEach(function(b) { if (b.tagName === 'BUTTON') b.classList.toggle('on', b.getAttribute('data-mode') === m); });
      if (m === 'mega' && $('#__px_maxh').value === '87') $('#__px_maxh').value = '126';
      if (m === 'pixel' && $('#__px_maxh').value === '126') $('#__px_maxh').value = '87';
      $('#__px_used').innerHTML = '';
      try { refreshPreview(); } catch (e) { status('Preview error: ' + e.message); }
    }
    p.querySelectorAll('button[data-mode]').forEach(function(b) { b.addEventListener('click', function() { setMode(b.getAttribute('data-mode')); }); });
    ['#__px_maxw', '#__px_maxh', '#__px_mat', '#__px_cam', '#__px_bg', '#__px_only'].forEach(function(id) { $(id).addEventListener('change', function() { try { refreshPreview(); } catch (e) { status(e.message); } }); });
    ['#__px_pad', '#__px_fill', '#__px_merge', '#__px_nums'].forEach(function(id) { $(id).addEventListener('change', function() { try { refreshPreview(); } catch (e) { status(e.message); } }); });
    $('#__px_detail').addEventListener('change', function() { try { refreshPreview(); } catch (e) { status(e.message); } });
    $('#__px_detail').addEventListener('input', function() { $('#__px_detv').textContent = detail() + '/10'; });
    $('#__px_preview').addEventListener('click', function() { try { refreshPreview(); } catch (e) { status('Preview error: ' + e.message); } });
    $('#__px_pick').addEventListener('click', function() {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = 'image/*';
      inp.onchange = function() {
        const f = inp.files && inp.files[0];
        if (!f) return;
        const url = URL.createObjectURL(f), im = new Image();
        im.onload = function() {
          const c = document.createElement('canvas');
          c.width = im.naturalWidth; c.height = im.naturalHeight;
          const x = c.getContext('2d');
          x.drawImage(im, 0, 0);
          _source = { width: c.width, height: c.height, data: x.getImageData(0, 0, c.width, c.height).data };
          _sourceName = f.name;
          _lightPlan = null;
          URL.revokeObjectURL(url);
          try { refreshPreview(); } catch (e) { status('Image error: ' + e.message); }
        };
        im.onerror = function() { status('Could not read that image.'); URL.revokeObjectURL(url); };
        im.src = url;
      };
      inp.click();
    });

    // Start tile: the next in-game floor click (MoveAvatar) is blocked and used as Start X/Y.
    function _takeTile(x, y) {
      _pickTile = false;
      $('#__px_sx').value = x; $('#__px_sy').value = y; $('#__px_tile').classList.remove('on');
      status('Start set to ' + x + ', ' + y + '.');
      if (_ghosts.length && _mode !== 'light') guard(showGhosts)();
    }
    window._outgoingManipulators.push(function(raw, logicalId) {
      if (!_pickTile || logicalId !== _outId('MoveAvatar')) return;
      try {
        const r = window.makeReader(raw.slice(6)), x = r.int(), y = r.int();
        setTimeout(function() { _takeTile(x, y); }, 0);
        _pickTile = false;
        return { block: true };
      } catch (e) { return; }
    });
    // Worker-mode sockets bypass _outgoingManipulators: still take the tile (the avatar walks too).
    window.onPacket('MoveAvatar', function(pkt) {
      if (!_pickTile || pkt.direction !== 'OUT' || !pkt.raw) return;
      try { const r = window.makeReader(pkt.raw); _takeTile(r.int(), r.int()); } catch (e) {}
    });
    $('#__px_tile').addEventListener('click', function() {
      _pickTile = !_pickTile;
      $('#__px_tile').classList.toggle('on', _pickTile);
      status(_pickTile ? 'Click a floor tile in the room…' : 'Idle.');
    });
    $('#__px_stop').addEventListener('click', function() { _stop = true; status('Stopping…'); });

    // ── Light Art UI ──
    async function lightPlan() {
      if (!_source) throw new Error('Choose an image first.');
      const columns = Math.max(4, Math.min(127, int('#__px_lcols', 32))), maxLamps = Math.max(1, int('#__px_lmax', 800));
      const key = _sourceName + '|' + _source.width + 'x' + _source.height + '|' + columns + '|' + maxLamps;
      if (_lightPlan && _lightPlanKey === key) return _lightPlan;
      status('Fitting lamps (' + columns + ' columns)…');
      _progStart = performance.now();
      const res = await optimizeLightArt(_source, { columns: columns, maxLamps: maxLamps }, function() { return _stop; },
        function(phase, n, max) { status('Fitting lamps: ' + phase + ' ' + n + '/' + max + '…'); });
      _lightPlan = res; _lightPlanKey = key;
      previewCanvas(rgbCanvas(res.preview));
      const bySize = {}, byColor = {};
      res.lights.forEach(function(l) { bySize[l.size] = (bySize[l.size] || 0) + 1; byColor[l.colorName] = (byColor[l.colorName] || 0) + 1; });
      $('#__px_info').textContent = res.lights.length + ' lamps over ' + res.columns + ' columns (' + res.preview.width + '×' + res.preview.height +
        ' hotel px), ' + Math.round(res.match * 1000) / 10 + '% match — ' + LIGHT_SIZES.filter(function(s) { return bySize[s]; }).map(function(s) { return s + ' ×' + bySize[s]; }).join(', ') +
        '. Fitted in ' + Math.round((performance.now() - _progStart) / 100) / 10 + ' s.';
      $('#__px_used').innerHTML = LIGHT_COLORS.filter(function(c) { return byColor[c.name]; }).map(function(c) {
        return '<span title="state ' + c.code + '"><i style="background:rgb(' + c.rgb.join(',') + ')"></i>' + c.name + ' × ' + byColor[c.name] + '</span>';
      }).join('');
      status('Plan ready: ' + res.lights.length + ' lamps.');
      return res;
    }
    async function lightItems() {
      const plan = await lightPlan(), rot = int('#__px_lrot', 0);
      return plan.lights.map(function(l) {
        const lamp = resolveLamp(l.size);
        OFFER_BY_TYPE.set(lamp.typeId, { label: 'lamp ' + l.size, pageId: lamp.pageId, offerId: lamp.offerId });
        return { typeId: lamp.typeId, x: l.x, y: l.y, rotation: rot, z: l.bh, state: l.colorCode, label: 'lamp ' + l.size };
      });
    }
    $('#__px_lplan').addEventListener('click', guard(lightPlan));
    $('#__px_bigfloor').addEventListener('click', guard(async function() {
      if (!confirm('Replace this room\'s floor with a flat 64×64 floor?')) return;
      await setFloor64(window.Room && window.Room.id);
      status('64×64 floor set.');
    }));

    // ── Room preview ──
    // Client-side ObjectAdd/ObjectRemove (same as room-clone.js's build preview). The room
    // doesn't check these against its floor, so the whole artwork can be shown in one piece,
    // whatever chunks or rooms the real build would split it over.
    const _ghosts = [];
    let _ghostSeq = 2120000000; // distinct from room-clone.js / area-mover.js / ai-architect.js
    window.onPacket('RoomReady', function() { _ghosts.length = 0; });
    function megaWholeItems() {
      const o = megaOpts(), sz = megaSizes(o.mat, o.camera), img = prepareImage(_source, o.maxW, o.maxH, o.detail);
      const cut = megaChunks(img, sz.source, o.pad, o.fill ? MATERIALS[o.mat].byN[o.bgN].rgb : null);
      const plan = planFromImage(cut.canvas, o.mat, o.fill ? o.bgN : null);
      return layoutPlan(plan, o.mat, int('#__px_sx', 63), int('#__px_sy', 0), o.rotation, o.front, 1);
    }
    async function clearGhosts() {
      const removeId = _inId('ObjectRemove') || 2703;
      const ids = _ghosts.splice(0);
      for (let i = 0; i < ids.length; i++) {
        window.sendPacket('IN', removeId, '{s:"' + ids[i] + '"}{i:-1}{b:200}{i:0}');
        if (i % 300 === 299) { await sleep(0); status('Clearing preview ' + (i + 1) + '/' + ids.length + '…'); }
      }
    }
    async function showGhosts() {
      if (!_source) throw new Error('Choose an image first.');
      if (!window.Room || !window.Room.id) throw new Error('Enter a room first.');
      const addId = _inId('ObjectAdd');
      if (addId === null) throw new Error('ObjectAdd not found in PKT.');
      const items = _mode === 'mega' ? megaWholeItems() : await currentItems();
      if (items.length > 15000 && !confirm('Preview ' + items.length + ' furni in this room? Your client may lag until you clear it.')) return;
      await clearGhosts();
      ctx.start();
      for (let i = 0; i < items.length && !_stop; i++) {
        const it = items[i], id = ++_ghostSeq;
        const sent = window.sendPacket('IN', addId, '{i:' + id + '}{i:' + it.typeId + '}{i:' + it.x + '}{i:' + it.y + '}{i:' + it.rotation + '}' +
          '{s:"' + (it.z + _terrainAt(it.x, it.y)) + '"}{s:"1.0"}{i:0}{i:0}{s:"' + it.state + '"}{i:-1}{i:1}{i:-1}{s:""}');
        if (!sent) throw new Error('Could not inject into the client.');
        _ghosts.push(id);
        if (i % 200 === 199) { progress(i + 1, items.length, 'Spawning preview'); await sleep(0); }
      }
      $('#__px_barfill').style.width = '100%';
      status((_stop ? 'Stopped: ' : 'Preview: ') + _ghosts.length + ' / ' + items.length + ' furni in this room, only visible to you.');
    }
    $('#__px_ghost').addEventListener('click', guard(showGhosts));
    $('#__px_ghostclear').addEventListener('click', guard(async function() { const n = _ghosts.length; await clearGhosts(); status('Preview cleared (' + n + ' furni).'); }));

    // ── Needs / buy / build ──
    function needsOf(items) {
      const need = new Map();
      items.forEach(function(it) {
        const o = OFFER_BY_TYPE.get(it.typeId) || { label: it.label };
        const e = need.get(it.typeId) || { label: o.label || it.label, count: 0, pageId: o.pageId, offerId: o.offerId };
        e.count++;
        need.set(it.typeId, e);
      });
      return need;
    }
    async function currentItems() {
      if (!_source) throw new Error('Choose an image first.');
      if (_mode === 'pixel') return pixelItems();
      if (_mode === 'light') return lightItems();
      const plan = megaPlan(_source, megaOpts());
      return [].concat.apply([], plan.rooms.map(function(r) { return r.items; }));
    }
    async function buyMissing() {
      const items = await currentItems();
      return buyNeeds(needsOf(items.filter(notPlaced())), ctx);
    }
    // Mega resume: keys of items already confirmed, for the same image + settings.
    function resumeSig() { return JSON.stringify([_sourceName, _source && _source.width, _source && _source.height, megaOpts()]); }
    function loadResume() { try { const s = JSON.parse(localStorage.getItem(RESUME_KEY) || 'null'); return s && s.sig === resumeSig() ? s : null; } catch (e) { return null; } }
    function saveResume(s) { try { localStorage.setItem(RESUME_KEY, JSON.stringify(s)); } catch (e) {} }
    function notPlaced() {
      if (_mode !== 'mega') return function() { return true; };
      const s = loadResume();
      return function(it) { return !s || !s.placed[itemKey(it)]; };
    }
    $('#__px_resume_reset').addEventListener('click', function() { localStorage.removeItem(RESUME_KEY); status('Mega resume state cleared.'); });

    async function build() {
      await clearGhosts(); // the engine's ObjectAdd/room matching must only see real furni
      if (_mode !== 'mega') {
        const items = await currentItems();
        const r = await runEngine(items, ctx);
        status((_stop ? 'Stopped' : 'Done') + ': ' + r.placed + ' / ' + r.total + ' placed exactly' + (r.failed ? ', ' + r.failed + ' not confirmed' : '') + '.');
        return;
      }
      const o = megaOpts(), plan = megaPlan(_source, o);
      const state = loadResume() || { sig: resumeSig(), placed: {}, room: 0 };
      saveResume(state);
      if (plan.rooms.length > 1 && !$('#__px_newrooms').checked)
        status('This needs ' + plan.rooms.length + ' rooms; building room 1 here. Turn on "Create new rooms" for the rest.');
      let done = 0;
      for (const room of plan.rooms) {
        if (_stop) break;
        const remaining = room.items.filter(function(it) { return !state.placed[itemKey(it)]; });
        if (!remaining.length) continue;
        if ($('#__px_newrooms').checked) {
          // A resumed half-built room continues where you stand (go back into it first).
          if (!(state.room === room.index && state.roomId && window.Room && Number(window.Room.id) === Number(state.roomId))) {
            status('Room ' + room.index + '/' + plan.rooms.length + ': creating "' + o.mat + '"…');
            state.roomId = await createRoom(($('#__px_rname').value || 'Mega Foto') + ' ' + room.index);
          }
        } else if (room.index > 1) break;
        state.room = room.index;
        saveResume(state);
        status('Room ' + room.index + '/' + plan.rooms.length + ': panels ' + room.panels[0] + '–' + room.panels[room.panels.length - 1] + ', ' + remaining.length + ' furni…');
        const r = await runEngine(remaining, Object.assign({}, ctx, {
          onPlaced: function(it) { state.placed[itemKey(it)] = 1; },
          progress: function(s, t, l) { progress(s, t, 'Room ' + room.index + '/' + plan.rooms.length + ' — ' + l); },
        }));
        saveResume(state);
        done += r.placed;
        if (r.failed && !_stop) status('Room ' + room.index + ': ' + r.failed + ' furni not confirmed — continuing.');
      }
      const left = plan.rooms.reduce(function(s, rm) { return s + rm.items.filter(function(it) { return !state.placed[itemKey(it)]; }).length; }, 0);
      if (!left) { state.finished = true; saveResume(state); }
      status((_stop ? 'Stopped' : 'Mega done') + ': ' + done + ' placed this run, ' + left + ' left' + (left ? ' (Start build resumes)' : '') + '.');
    }
    $('#__px_buy').addEventListener('click', guard(buyMissing));
    $('#__px_build').addEventListener('click', guard(build));
    $('#__px_buybuild').addEventListener('click', guard(async function() { if (await buyMissing() && !_stop) await build(); }));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  } else {
    window.__ghk_ready(init);
  }
})();

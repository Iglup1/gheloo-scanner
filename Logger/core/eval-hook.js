(function() {
  // leetgame.js's outer obfuscator.io wrapper decodes the entire ~3.2MB Nitro client bundle
  // into one string and runs it via a single eval() call (confirmed: the unpacked bundle's
  // own webpack module system is plain function-wrapping, not eval-per-module — this is the
  // ONLY eval() in the whole load chain). Overriding window.eval BEFORE that runs lets us
  // regex-patch the bundle's source text on the way past, exposing an internal class we'd
  // otherwise have no handle on — same technique the Bananablet extension uses.
  //
  // Must be the first script this extension injects (see manifest.json) — content scripts at
  // document_start run before the page's own <script> tags, but only in the order listed here.
  //
  // Target 1: IH._selectionShader = new class extends E {...} — IH is Nitro-react's internal
  // furni-selection-highlight class (confirmed against this game's own leetgame.js: same
  // class, same shader GLSL, same lineColor/color uniforms, same show()/hide()/
  // applySelectionShader()/clearSelectionShader() API — found while decoding leetgame.js
  // earlier). "_selectionShader" is a plain dot-notation property name, not a string literal,
  // so obfuscator.io's string-array encryption doesn't touch it — it survives as literal,
  // regex-matchable text in the eval'd source no matter how the rest of the bundle is mangled.
  // ([$\w]+) capture is whatever that class got minified to in the current build — the exact
  // name isn't stable across rebuilds, only the structural pattern is.
  var nativeEval = window.eval;

  // Target 2: this._roomManager.addUpdateCategory(ve.FLOOR), inside RoomEngine's own
  // constructor — `this` at that exact point in the source IS the RoomEngine instance, no
  // capture group needed. Matched WITH its trailing comma and left untouched; the addition
  // is spliced in as another parenthesized comma-expression operand right after it — this
  // call sits inside a larger comma-sequence (terser's compaction of a run of five back-to-
  // back addUpdateCategory calls), not a semicolon-terminated statement, so a plain
  // `window.RoomEngine=this;` inserted here would be a syntax error mid-expression. Exact
  // same pattern the Bananablet/hibisco extension uses — confirmed structurally identical
  // in this game's own decoded bundle (webcrack-bundle/602-split/shared-DU-4718.js).
  // What the hook actually saw/patched, for extensions' diagnostics (jason.js's Diagnose):
  // when a feature that needs window.RoomEngine breaks, this tells "bundle no longer goes
  // through eval" apart from "eval runs but the anchor text changed".
  var stats = window.__gh_evalStats = { calls: 0, biggest: 0, hits: {} };
  function hit(name) { stats.hits[name] = (stats.hits[name] || 0) + 1; }
  // Guarded RoomEngine grab for the fallback anchors below: other Nitro classes have a
  // _roomManager / getRoomInstance too, only the RoomEngine also has this method.
  var GRAB = '(this.getRoomObjectBoundingRectangle&&(window.RoomEngine=this),this)';

  function patch(source) {
    if (typeof source !== 'string') return source;
    stats.calls++;
    if (source.length > stats.biggest) stats.biggest = source.length;
    if (source.indexOf('_selectionShader=') !== -1) {
      source = source.replace(
        /([$\w]+)\._selectionShader=/,
        function(m, c) { hit('selectionShader'); return 'window.__gh_FurniSelect=' + c + ';' + m; }
      );
    }
    var gotEngine = false;
    if (source.indexOf('_roomManager.addUpdateCategory(') !== -1) {
      source = source.replace(
        /this\._roomManager\.addUpdateCategory\([$\w]+\.FLOOR\),/,
        function(m) { gotEngine = true; hit('roomEngine'); return m + '(window.RoomEngine=this),'; }
      );
    }
    // Fallback when that exact constructor text has changed in a newer build (confirmed
    // 2026-10-18: window.RoomEngine stayed undefined live): every `this._roomManager` read
    // becomes `(guard, this)._roomManager` — a plain expression swap that's valid wherever
    // `this.x` is (reads, calls, assignment targets) — so the engine is captured the first
    // time any of its own methods touches its room manager, which happens every frame.
    if (!gotEngine && source.indexOf('this._roomManager') !== -1) {
      source = source.replace(/\bthis\._roomManager\b/g, function() { hit('roomEngineFallback'); return GRAB + '._roomManager'; });
    }
    // Second fallback, independent of private field names: the method DEFINITIONS of
    // getRoomInstance / getRoomObject (public API names, never mangled, called many times
    // per frame) get the same guarded grab as their first statement. Matches both class
    // methods `getRoomInstance(e){` and `X.prototype.getRoomInstance=function(e){`; the
    // lookbehind skips call sites (`.getRoomInstance(`), which can't be followed by `{` anyway.
    if (!gotEngine && /getRoomInstance|getRoomObject/.test(source)) {
      source = source.replace(
        /(?<![.\w$])(getRoomInstance|getRoomObject)(\([$\w,\s]*\)\s*\{)/g,
        function(m) { hit('roomEngineMethod'); return m + GRAB + ';'; }
      ).replace(
        /\.(getRoomInstance|getRoomObject)\s*=\s*function\s*[$\w]*\s*\([$\w,\s]*\)\s*\{/g,
        function(m) { hit('roomEngineMethod'); return m + GRAB + ';'; }
      );
    }
    // Target 3: this._originalTileMap=void 0; inside FloorplanEditor's constructor —
    // the class backing Nitro's native floorplan editor UI. This is the exact anchor a
    // competitor extension ("hibisco") uses for the same exposure — confirmed by reading
    // their decoded bundle (see docs/superpowers/specs/2026-08-03-floor-editor-design.md).
    // Nowhere else to get a handle on this class: it's a nitro-react UI component, not
    // part of the published @nitrots/nitro-renderer package.
    if (source.indexOf('_originalTileMap=void 0') !== -1) {
      source = source.replace(
        /this\._originalTileMap=void 0;/,
        '$&window.FloorplanEditor=this;'
      );
    }
    // Target 4: the inventory puts every furni in a stack by walking past all stacks, and adds it by
    // walking past the whole stack: with 16,000 furni in 7,600 stacks that is 100+ million steps. The
    // same loops, but only past the stacks of that type, and not past a stack that lacks the furni.
    if (source.indexOf('getTradeItems(') !== -1) {
      source = source.replace(
        /for\(var ([$\w]+) of ([$\w]+)\)(?=if\(\1\.type===([$\w]+)\.type&&\1\.isWallItem===\3\.isWallItem&&\1\.isGroupable\))/,
        function(m, n, list, item) { hit('stackFind'); return 'for(var ' + n + ' of window.__gh_sameType(' + list + ',' + item + '.type))'; }
      ).replace(
        /for\(([$\w]+) of ([$\w]+)\)(?=\1\.type===([$\w]+)\.type&&[$\w]+\.push\(\1\);)/,
        function(m, n, list, item) { hit('stackFindSingle'); return 'for(' + n + ' of window.__gh_sameType(' + list + ',' + item + '.type))'; }
      ).replace(
        /(push\(([$\w]+)\)\{var ([$\w]+)=\[\.\.\.this\._items\];let ([$\w]+)=)0(;for\(;\4<\3\.length;\)\{let ([$\w]+)=\3\[\4\];if\(\6\.id===\2\.id\)return\(\6=\6\.clone\(\)\)\.locked=!1,\3\.splice\(\4,1\),\3\.push\(\6\),void\(this\._items=\3\);\4\+\+\}\3\.push\(\2\),this\._items=\3,)/,
        function(m, a, item, list, i, b) { hit('stackPush'); return a + '(window.__gh_isNew(this,' + item + ')?' + list + '.length:0)' + b + 'this.__ghItems=' + list + ','; }
      );
    }
    // Target 6: a room's furni are made in turns of 40 ms, with a whole frame skipped after each turn.
    // Turns of 120 ms make a big room (14,500 furni) appear about a quarter sooner.
    if (source.indexOf('processPendingFurniture(){') !== -1) {
      source = source.replace(/40(<=\(new Date\)\.valueOf\(\)-[$\w]+\)\{this\._skipFurnitureCreationForNextFrame=!0)/g,
        function(m, b) { hit('furniTurns'); return '120' + b; });
    }
    // Target 5: the "Meubi Info" button of a marketplace offer is always disabled in the client. Switch
    // it on and hand the offer to extensions/fun/marktplaats.js (stays disabled without that file).
    if (source.indexOf('"catalog.marketplace.view_more"') !== -1) {
      source = source.replace(
        /(onClick:\(\)=>[$\w]+\(([$\w]+)\),children:[$\w]+\("buy"\)\}\),(?:Object\([^()]*\)|[$\w.]+)\([$\w]+,\{variant:"secondary",)disabled:!0(,children:[$\w]+\("catalog\.marketplace\.view_more"\)\})/,
        function(m, a, offer, b) { hit('offerInfo'); return a + 'disabled:!window.__ghk_offerInfo,onClick:()=>window.__ghk_offerInfo(' + offer + ')' + b; }
      );
      // The list of offers itself: a bar with filters above it, the filtered offers in it and the discount
      // in every row (extensions/fun/marktplaats-filter.js; without that file the list stays as it was).
      source = source.replace(
        /(Object\(([$\w]+)\.jsx\)\([$\w]+,\{className:"nitro-catalog-layout-marketplace-grid",overflow:"auto",children:)(Array\.from\(([$\w]+)\.values\(\)\))(?=\.map\()/,
        function(m, a, jsx, list, map, at, all) {
          var re = /\[([$\w]+),([$\w]+)\]=Object\([$\w]+\.useState\)\(new Map\)/g, before = all.slice(Math.max(0, at - 6000), at), s, set = null;
          while ((s = re.exec(before))) if (s[1] === map) set = s[2];
          if (!set) return m;
          hit('offerList');
          return 'window.__ghk_mpBar?Object(' + jsx + '.jsx)("div",{className:"__mpf",ref:window.__ghk_mpBar}):null,' +
            a + '(window.__ghk_mpList?window.__ghk_mpList(' + list + ',' + set + '):' + list + ')';
        }
      ).replace(
        /(Object\(([$\w]+)\.jsx\)\([$\w]+,\{style:\{fontSize:12\},children:[$\w]+\("catalog\.marketplace\.offer_count",\["count"\],\[([$\w]+)\.offerCount\.toString\(\)\]\)\}\))(?!,window\.__ghk_mpBadge)/, // the client can come past here twice
        function(m, a, jsx, offer) { hit('offerBadge'); return a + ',window.__ghk_mpBadge?Object(' + jsx + '.jsx)("span",window.__ghk_mpBadge(' + offer + ')):null'; }
      );
    }
    return source;
  }

  // The stacks of one type, in the order of the list. The index per list is by position and is only
  // trusted while the list has the same length and ends; a stack added at the end is added to it.
  var _index = new WeakMap();
  function indexOf(list) {
    var x = _index.get(list), n = list.length;
    if (x && n && x.n && x.n <= n && n - x.n <= 1 && list[0] === x.first && list[x.n - 1] === x.last) {
      if (n > x.n) add(x, list, x.n);
    } else {
      x = { n: 0, types: new Map() };
      for (var i = 0; i < n; i++) add(x, list, i);
      _index.set(list, x);
    }
    x.n = n; x.first = list[0]; x.last = list[n - 1];
    return x;
  }
  function add(x, list, i) {
    var t = list[i].type, at = x.types.get(t);
    if (at) at.push(i); else x.types.set(t, [i]);
  }
  window.__gh_sameType = function(list, type) {
    if (!Array.isArray(list)) return list;
    for (var round = 0; round < 2; round++) {
      var at = indexOf(list).types.get(type), out = [], ok = true;
      for (var i = 0; at && i < at.length; i++) {
        if (list[at[i]].type !== type) { ok = false; break; }
        out.push(list[at[i]]);
      }
      if (ok) return out;
      _index.delete(list); // something was replaced in the middle
    }
    return list;
  };
  // Is this furni not in the stack yet?
  window.__gh_isNew = function(stack, item) {
    if (!stack.__ghIds || stack.__ghItems !== stack._items) stack.__ghIds = new Set(stack._items.map(function(i) { return i.id; }));
    if (stack.__ghIds.has(item.id)) { stack.__ghIds = null; return false; }
    stack.__ghIds.add(item.id);
    return true;
  };

  window.eval = function(source) {
    try {
      return nativeEval(patch(source));
    } catch (e) {
      // If the patch somehow produced invalid JS, fail open — run the original, unpatched
      // source rather than breaking the entire game client over a highlight feature.
      console.error('[Gheloo] eval-hook patch failed, running original source', e);
      return nativeEval(source);
    }
  };

  // ── Webpack-JSONP hook (non-eval builds) ──────────────────────────────────────────
  // As of a 2025 client change, leet.city stopped the obfuscator.io eval-packing and now
  // ships Nitro 1.5.0 as plain external scripts (vendors.min.js / main.min.js), so the
  // window.eval override above never sees the bundle. That build is webpack 4, exposing a
  // JSONP chunk array at window['webpackJsonpnitro-react']; each chunk pushes
  // [chunkIds, {moduleId: factory}, entries]. We trap that array's push and, for any module
  // factory whose source carries one of the SAME anchor tokens patch() targets, recompile
  // the factory through patch(). A webpack 4 module factory is a pure (module, exports,
  // __webpack_require__) function with no outer-closure references — everything it needs
  // arrives via its args — so rebuilding it from its own source text and swapping it back in
  // is safe, exactly like the whole-bundle eval patch was. This reuses every patch() regex
  // unchanged; only the delivery differs (per-factory here vs one blob in the eval path).
  var JSONP_KEY = 'webpackJsonpnitro-react';
  var ANCHORS = ['_selectionShader=', '_roomManager.addUpdateCategory(', '_originalTileMap=void 0', 'getTradeItems('];
  function _patchFactories(modules) {
    if (!modules) return;
    for (var id in modules) {
      if (!Object.prototype.hasOwnProperty.call(modules, id)) continue;
      var f = modules[id];
      if (typeof f !== 'function' || f.__ghPatched) continue;
      var src;
      try { src = Function.prototype.toString.call(f); } catch (e) { continue; }
      var hit = false;
      for (var a = 0; a < ANCHORS.length; a++) { if (src.indexOf(ANCHORS[a]) !== -1) { hit = true; break; } }
      if (!hit) continue;
      var patched = patch(src);
      if (patched === src) {
        // Token present but no regex matched — minified shape changed. Stash the context so
        // the new form can be read off window.__gh_reSrc and the regex re-anchored.
        try {
          var k = src.indexOf('_roomManager.addUpdateCategory(');
          if (k !== -1) {
            (window.__gh_reSrc = window.__gh_reSrc || []).push(src.slice(Math.max(0, k - 50), k + 140));
          }
        } catch (e) {}
        continue; // leave factory intact
      }
      try {
        var nf = nativeEval('(' + patched + ')');
        if (typeof nf === 'function') {
          // Run the patched factory, but if it throws at execution the module must still
          // load — fall back to the ORIGINAL factory on a fresh exports object so a bad
          // recompile can only cost the exposure, never hang the whole client.
          (function(orig, rebuilt) {
            var safe = function(module, exports, req) {
              try { return rebuilt.call(this, module, exports, req); }
              catch (err) {
                console.error('[Gheloo] patched module threw — running original', id, err);
                module.exports = {};
                return orig.call(module.exports, module, module.exports, req);
              }
            };
            safe.__ghPatched = true;
            modules[id] = safe;
          })(f, nf);
        }
      } catch (e) {
        console.error('[Gheloo] webpack factory patch failed for module', id, e);
      }
    }
  }
  function _hookJsonpArray(arr) {
    if (!arr || arr.__ghHooked) return arr;
    // Any chunks already queued before we got here still need patching.
    try { for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i][1]) _patchFactories(arr[i][1]); } } catch (e) {}
    // webpack 4's JSONP runtime does: a = l.push.bind(l)  (captures the ORIGINAL push, used
    // internally as the "append" fn `c`), THEN l.push = r. If our getter handed back the
    // wrapper for that first read, webpack's `c` would be our wrapper and its internal
    // `c&&c(chunk)` would recurse into chunk-processing instead of a plain array append —
    // which corrupts the runtime and hangs the client at ~2%. So: before webpack installs
    // its own r, the getter returns the NATIVE push (webpack's `c` stays correct); only
    // after r is installed do chunk-script `.push(...)` calls get the wrapper.
    var nativePush = Array.prototype.push;
    // If webpack already installed its own push (`r`) before we got here, capture it so we
    // delegate to it — never drop it, or queued chunks would stop processing and hang.
    var webpackR = (typeof arr.push === 'function' && arr.push !== nativePush) ? arr.push : null;
    var wrapper = function(chunk) {
      try { if (chunk && chunk[1]) _patchFactories(chunk[1]); } catch (e) {}
      return webpackR.apply(this, arguments);
    };
    try {
      Object.defineProperty(arr, 'push', {
        configurable: true,
        get: function() { return webpackR ? wrapper : nativePush; },
        set: function(v) { webpackR = v; }
      });
    } catch (e) { /* non-configurable — leave webpack alone rather than risk a hang */ }
    arr.__ghHooked = true;
    return arr;
  }
  try {
    if (window[JSONP_KEY]) {
      _hookJsonpArray(window[JSONP_KEY]);
    } else {
      // Trap the array the moment webpack creates it (`window[key] = window[key] || []`).
      var _held;
      Object.defineProperty(window, JSONP_KEY, {
        configurable: true,
        get: function() { return _held; },
        set: function(v) { _held = _hookJsonpArray(v); }
      });
    }
  } catch (e) {
    console.error('[Gheloo] webpack-jsonp hook install failed', e);
  }
})();

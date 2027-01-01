(function() {

  // This script runs in the MAIN world and can't call chrome.runtime.getManifest()
  // directly — core/bridge.js (ISOLATED world) posts the installed version once at
  // load via '__ghk_update_status'. Cached here so the Proxy tab can show it even if
  // it's built before that message arrives.
  let _installedVersion = null;
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_update_status') return;
    _installedVersion = e.data.installedVersion;
    const el = document.getElementById('ghl-proxy-version');
    if (el && _installedVersion) el.textContent = 'v' + _installedVersion;
  });

  // ── Machine ID (Proxy tab) ──────────────────────────────────────────────────
  // leet.city sends its device fingerprint in OUT 2490 (UniqueIDMessageComposer)
  // string[1] plus an unregistered OUT 1488 string[0], shape "TEST4-IID-<u32>-<u32>".
  // A machine / super ban keys on that value; the native client stores one id per
  // BROWSER, so every alt in a browser shares it. With "Per-account ID" on we instead
  // send an id derived deterministically from the logged-in account, so each account
  // has its own fixed machine id. 2490 string[0] is blank on the real client and is
  // left blank on rewrite.
  //
  // The account is identified from the leet.city access token (a JWT whose "sub" claim
  // is the numeric account id, e.g. 4525109) — found by scanning localStorage / cookies,
  // same origin as /hotel. The token rotates but "sub" is stable, and the last resolved
  // id is cached so a login before the token is readable still works.
  const _MID_FRAMES = { 2490: [1], 1488: [0] };
  // On by default — absent key means never explicitly toggled, not "off". A user who
  // wants their real machine id back has to turn this off themselves.
  let _midOn = true, _midReal = '';
  try { const _midSaved = localStorage.getItem('ghl.midAccount'); if (_midSaved !== null) _midOn = _midSaved === '1'; } catch (e) {}
  try { _midReal = localStorage.getItem('ghl.midReal') || ''; } catch (e) {}
  const _midTD = new TextDecoder(), _midTE = new TextEncoder();

  // FNV-1a 32-bit -> unsigned decimal string
  function _midFnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return h >>> 0;
  }
  function _midDecodeJwtSub(tok) {
    const parts = String(tok).split('.');
    if (parts.length !== 3) return null;
    try {
      const b = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
      const sub = json && (json.sub != null ? json.sub : json.id);
      return sub != null ? String(sub) : null;
    } catch (e) { return null; }
  }
  // Best-effort: locate the numeric leet.city account id available before/at login.
  function _midResolveAccountId() {
    const seen = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const v = localStorage.getItem(localStorage.key(i));
        if (v) seen.push(v);
      }
    } catch (e) {}
    try { (document.cookie || '').split(';').forEach(function(c) { seen.push(c.split('=').slice(1).join('=')); }); } catch (e) {}
    for (let i = 0; i < seen.length; i++) {
      const s = (seen[i] || '').trim().replace(/^"|"$/g, '');
      // bare JWT
      if (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(s)) {
        const sub = _midDecodeJwtSub(s);
        if (sub) return sub;
      }
      // JSON blob holding accessToken / id / username
      if (s.charAt(0) === '{' && s.indexOf('eyJ') !== -1) {
        try {
          const o = JSON.parse(s);
          const t = o.accessToken || o.token || (o.playerData && o.playerData.token);
          const sub = t ? _midDecodeJwtSub(t) : null;
          if (sub) return sub;
          if (o.id != null && (o.username || (o.playerData && o.playerData.username))) return String(o.id);
        } catch (e) {}
      }
    }
    return null;
  }
  let _midAcct = '';
  try { _midAcct = localStorage.getItem('ghl.midAcct') || ''; } catch (e) {}
  function _midTryResolve(where) {
    const a = _midResolveAccountId();
    if (a && a !== _midAcct) {
      _midAcct = a;
      try { localStorage.setItem('ghl.midAcct', a); } catch (e) {}
      console.log('[mid] account id detected (' + where + '): ' + a + '  -> ' + _midAccountId(a));
      if (window.__ghl_midRender) window.__ghl_midRender();
      return true;
    }
    if (!a && !_midAcct) console.warn('[mid] no leet.city account token found in localStorage/cookies yet');
    return !!_midAcct;
  }

  function _midAccountId(acct) {
    if (!acct) return '';
    return 'TEST4-IID-' + _midFnv('leet-mid:' + acct) + '-' + _midFnv(acct + ':leet-mid');
  }
  function _midSetOn(on) {
    _midOn = !!on;
    try { localStorage.setItem('ghl.midAccount', _midOn ? '1' : '0'); } catch (e) {}
    if (window.__ghl_midRender) window.__ghl_midRender();
  }
  function _midResolve() {
    if (!_midOn) return null;
    if (!_midAcct) _midTryResolve('frame'); // token may have landed after page load
    return _midAcct ? _midAccountId(_midAcct) : null;
  }
  _midTryResolve('load');
  // token/cookie may be written slightly after document_start — retry a few times
  let _midTries = 0;
  const _midPoll = setInterval(function() {
    if (_midAcct || ++_midTries > 20) { clearInterval(_midPoll); return; }
    _midTryResolve('poll');
  }, 500);
  function _midOnFrame(raw) {
    if (!raw || raw.byteLength < 6) return undefined;
    const dv = new DataView(raw), header = dv.getUint16(4), idxs = _MID_FRAMES[header];
    if (!idxs) return undefined;

    const u8 = new Uint8Array(raw), fields = [];
    let p = 6;
    while (p + 2 <= raw.byteLength) {
      const l = dv.getUint16(p);
      if (p + 2 + l > raw.byteLength) return undefined;
      fields.push(u8.subarray(p + 2, p + 2 + l));
      p += 2 + l;
    }
    if (p !== raw.byteLength || !fields.length) return undefined;

    const spoof = _midResolve();

    if (spoof == null) {
      // toggle off (or account not resolved) — record the genuine id, send untouched
      for (let j = 0; j < idxs.length; j++) {
        const fj = fields[idxs[j]];
        if (fj && fj.length) {
          const cur = _midTD.decode(fj);
          if (cur && cur !== _midReal) {
            _midReal = cur;
            try { localStorage.setItem('ghl.midReal', _midReal); } catch (e) {}
            if (window.__ghl_midRender) window.__ghl_midRender();
          }
          break;
        }
      }
      return undefined;
    }

    let changed = false;
    const sp = _midTE.encode(spoof);
    const out = fields.map(function(f, i) {
      if (idxs.indexOf(i) === -1) return f;
      if (f.length === 0) return f; // leave blank slots blank (2490 string[0])
      if (_midTD.decode(f) !== spoof) changed = true;
      return sp;
    });
    if (!changed) return undefined;

    const bodyLen = out.reduce(function(n, f) { return n + 2 + f.length; }, 0);
    const nb = new ArrayBuffer(6 + bodyLen), ndv = new DataView(nb), nu8 = new Uint8Array(nb);
    let q = 6;
    ndv.setUint32(0, 2 + bodyLen); // length = header(2) + body
    ndv.setUint16(4, header);
    for (let k = 0; k < out.length; k++) { ndv.setUint16(q, out[k].length); nu8.set(out[k], q + 2); q += 2 + out[k].length; }
    if (window.__ghl_midRender) window.__ghl_midRender();
    return { buffer: nb };
  }
  if (Array.isArray(window._outgoingManipulators)) {
    window._outgoingManipulators.push(function(raw) { try { return _midOnFrame(raw); } catch (e) { return undefined; } });
  }

  // Hidden in the menu = off (core/uit.js): was it already hidden when this page loaded?
  const _uit = function(id) { return !!window.__ghk_uit && window.__ghk_uit(id); };

  function buildGhelooPanel() {
    const ICONS = {
      scripting: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 17l6-6-6-6M12 19h8"/></svg>',
      games: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="10" rx="5"/><path d="M7 10v4M5 12h4"/><circle cx="15" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="18" cy="13" r="1" fill="currentColor" stroke="none"/></svg>',
      settings: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009.17 19a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
      pktlogger: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v16H4z"/><path d="M4 9h16M9 4v16"/></svg>',
      macros: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
      roominspector: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
      walksync: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><path d="M8 14v6M16 14v6M6 8l2-4 2 4M14 8l2-4 2 4"/></svg>',
      pktsender: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
      pktmanipulator: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h9M9 4l3 3-3 3"/><path d="M20 17h-9M15 14l-3 3 3 3"/></svg>',
      colorparty: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2C8 6 5 10 5 13a7 7 0 0014 0c0-3-3-7-7-11z"/></svg>',
      guitarhero: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="9" width="18" height="4" rx="1"/><circle cx="6" cy="17" r="2"/><circle cx="12" cy="17" r="2"/><circle cx="18" cy="17" r="2"/></svg>',
      bingo: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>',
      firerush: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 3c.6 3 3.5 4 3.5 7.5A4.5 4.5 0 018 11c0-1.6.8-2.8 1.8-3.6.1 1.2.7 1.9 1.4 2.3C11.6 7.6 12 5.2 13 3z"/><path d="M4 20h16"/></svg>',
      ltdsniper: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/></svg>',
      dicebundles: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r=".8" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r=".8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r=".8" fill="currentColor" stroke="none"/></svg>',
      jason: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2c4.4 0 7 3.4 7 8 0 6-3.5 12-7 12S5 16 5 10c0-4.6 2.6-8 7-8z"/><path d="M8 10l2.5 1M16 10l-2.5 1"/><circle cx="9" cy="15" r=".6" fill="currentColor" stroke="none"/><circle cx="12" cy="16" r=".6" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r=".6" fill="currentColor" stroke="none"/><circle cx="12" cy="6" r=".6" fill="currentColor" stroke="none"/></svg>',
      livelog: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/></svg>',
      lmsbot: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="8" r="3"/><path d="M14 14l6 6M20 14l-6 6"/><path d="M4 20c0-3 2-5 4-5s4 2 4 5"/></svg>',
      munten: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M9 9h5M9 15h6"/></svg>',
      banzai: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
      pionnen: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="7" r="4"/><path d="M9 11l-2 9h10l-2-9"/></svg>',
      overleefhuis: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-8 9 8"/><path d="M5 10v11h14V10"/><path d="M12 18s-3-1.8-3-3.8a1.5 1.5 0 0 1 3-.5 1.5 1.5 0 0 1 3 .5c0 2-3 3.8-3 3.8z"/></svg>',
      biljard: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="4"/></svg>',
      glowball: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/></svg>',
      meteoriet: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="16" r="5"/><path d="M12 12l8-8M9 8l5-5M16 15l5-5"/></svg>',
      stoelendans: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h12v9H4z"/><path d="M6 15v3M14 15v3M16 6l4-2v11"/><circle cx="10" cy="3" r="1.3" fill="currentColor" stroke="none"/></svg>',
      grijper: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/></svg>',
      nervousgame: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 20c2-6 4-9 7-9s5 3 7 9"/><path d="M12 11V4"/><path d="M12 4c-2 0-3 1-3 3"/><path d="M12 4c2 0 3 1 3 3"/></svg>',
      rooms: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10l9-7 9 7"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/></svg>',
      furnihider: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 11V8a2 2 0 012-2h12a2 2 0 012 2v3"/><path d="M3 11h18v4a1 1 0 01-1 1H4a1 1 0 01-1-1v-4z"/><path d="M4 16v3M20 16v3"/></svg>',
      roomclone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="13" height="13" rx="2"/><path d="M8 16v3a2 2 0 002 2h9a2 2 0 002-2v-9a2 2 0 00-2-2h-3"/></svg>',
      areamover: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M19 9l3 3-3 3M9 19l3 3 3-3"/><path d="M2 12h20M12 2v20"/></svg>',
      wallaligner: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21V5l9-3 9 3v16"/><circle cx="8" cy="9" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="9" r="1.5" fill="currentColor" stroke="none"/><circle cx="16" cy="9" r="1.5" fill="currentColor" stroke="none"/><path d="M6 15h12"/></svg>',
      pixelart: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="6" height="6"/><rect x="9" y="9" width="6" height="6" fill="currentColor"/><rect x="15" y="3" width="6" height="6"/><rect x="3" y="15" width="6" height="6" fill="currentColor"/><rect x="15" y="15" width="6" height="6"/></svg>',
      postermover: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5" fill="currentColor" stroke="none"/><path d="M21 15l-5-5L5 21"/></svg>',
      afkbuilder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V10l7-5 7 5v11"/><path d="M10 21v-5h4v5"/></svg>',
      roomdeleter: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4a1 1 0 011-1h6a1 1 0 011 1v2"/><path d="M19 6l-1 14a1 1 0 01-1 1H7a1 1 0 01-1-1L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
      opname: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.500" fill="currentColor" stroke="none"/></svg>',
      photolibrary: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14.5 4h-5L7 7H4a2 2 0 00-2 2v9a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="4"/></svg>',
      userdatabase: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>',
      outfitrandomizer: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="1.2" fill="currentColor" stroke="none"/></svg>',
      fun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8 13.5c1 1.5 2.3 2.2 4 2.2s3-.7 4-2.2"/><circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="9.5" r="1" fill="currentColor" stroke="none"/></svg>',
      friendadder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>',
      mimic: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="9" r="3"/><circle cx="16" cy="15" r="3"/><path d="M10.5 10.5l3 3"/></svg>',
      userext: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 2v4M15 2v4"/><path d="M6 6h12v4a6 6 0 01-12 0V6z"/><path d="M12 16v6"/></svg>',
      createext: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 9l-4 3 4 3M16 9l4 3-4 3M13 6l-2 12"/></svg>',
      fps: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h7l-1 8 11-14h-7l1-6z"/></svg>',
      design: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a10 10 0 000 20 2.5 2.5 0 000-5h1a3 3 0 003-3c0-6-4-12-4-12z"/><circle cx="7" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="7" r="1" fill="currentColor" stroke="none"/><circle cx="7.5" cy="15" r="1" fill="currentColor" stroke="none"/></svg>',
      darkmode: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/></svg>',
      antispin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 0115-6.7M21 12a9 9 0 01-15 6.7"/><path d="M17 3v5h-5M7 21v-5h5"/><path d="M3 3l18 18"/></svg>',
      rightclick: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2a7 7 0 00-7 7v6a7 7 0 0014 0V9a7 7 0 00-7-7z"/><path d="M12 2v9h6"/></svg>',
      verborgen: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
      hidetyping: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"/><path d="M3 3l18 18"/></svg>',
      autoeject: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 4H5v16h8"/><path d="M10 12h11M17 8l4 4-4 4"/></svg>',
      mutechat: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v11h-9l-5 4V5z"/><path d="M2 2l20 20"/></svg>',
      rejoin: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2v6h-6"/><path d="M3 11a9 9 0 0115-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 13a9 9 0 01-15 6.7L3 16"/></svg>',
      cursor: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 3l6.5 16 2-6.5L20 10.5z"/></svg>',
      steal: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
      me: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/></svg>',
      proxy: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 17H7a5 5 0 010-10h2M15 7h2a5 5 0 010 10h-2M8 12h8"/></svg>',
      exploits: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h7l-1 8 11-14h-7l1-6z"/></svg>',
      ltd: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="2.5"/></svg>',
      roomhistory: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/><path d="M3 12a9 9 0 011.5-5" opacity="0.35"/></svg>',
      marktplaats: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 10v10h16V10"/><path d="M3 10l2-6h14l2 6a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M10 20v-5h4v5"/></svg>',
      folder: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>',
      marktplaatsnotes: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 3v4a1 1 0 001 1h4"/><path d="M17 21H7a2 2 0 01-2-2V5a2 2 0 012-2h7l5 5v11a2 2 0 01-2 2z"/><path d="M9 13h6M9 17h4"/></svg>',
      avatarcompass: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
      ping: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12h4l2-7 4 14 2-7h8"/></svg>',
    };

    ICONS.edit = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13 7l4 4"/></svg>';

    const style = document.createElement('style');
    style.textContent = `
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; }
      .ghl-panel { position:fixed; left:20px; top:50%; width:380px; background:#12131A; border-radius:14px; box-shadow:0 12px 34px rgba(0,0,0,.55); display:none; overflow:hidden; z-index:1000; font-size:13px; color:#eceefb; }
      .ghl-panel.open { display:flex; transform:translateY(-50%); animation:ghl-open .18s cubic-bezier(.2,.8,.3,1); }
      @keyframes ghl-open { from { opacity:0; scale:.93; } }
      .ghl-hub-close { position:absolute; top:10px; right:10px; width:24px; height:24px; border-radius:8px; display:flex; align-items:center; justify-content:center; color:#5c5e6b; cursor:pointer; font-size:18px; line-height:1; z-index:10; }
      .ghl-hub-close:hover { background:rgba(255,255,255,0.06); color:#eceefb; }
      .ghl-rail { width:58px; flex-shrink:0; background:#0A0B10; display:flex; flex-direction:column; align-items:center; padding:12px 0; gap:6px; cursor:move; }
      .ghl-rail-icon { width:38px; height:38px; border-radius:10px; display:flex; align-items:center; justify-content:center; color:#6b6d7a; cursor:pointer; border-left:2px solid transparent; }
      .ghl-rail-icon:hover { color:#A6B0FF; }
      .ghl-rail-icon.active { background:rgba(108,124,255,0.16); border-left-color:#6C7CFF; color:#A6B0FF; }
      .ghl-rail-spacer { flex:1; }
      .ghl-content { flex:1; padding:16px; min-width:0; display:none; }
      .ghl-content.active { display:block; }
      .ghl-eyebrow { font:700 9px/1 monospace; letter-spacing:1.5px; color:#6C7CFF; text-transform:uppercase; margin-bottom:2px; }
      .ghl-heading { font:600 16px system-ui; color:#eceefb; margin-bottom:14px; }
      .ghl-section-label { font:700 9px/1 monospace; letter-spacing:1px; color:#5c5e6b; text-transform:uppercase; margin:14px 0 6px; }
      .ghl-section-label.first { margin-top:0; }
      .ghl-row { display:flex; align-items:center; gap:10px; padding:8px; border-radius:10px; margin-bottom:6px; cursor:pointer; border-left:2px solid transparent; }
      .ghl-row:hover { background:rgba(255,255,255,0.04); }
      .ghl-row.active { background:rgba(108,124,255,0.12); border-left-color:#6C7CFF; }
      .ghl-row-icon { width:30px; height:30px; border-radius:8px; background:#1c1e2a; display:flex; align-items:center; justify-content:center; flex-shrink:0; color:#82849a; }
      .ghl-row.active .ghl-row-icon { color:#A6B0FF; }
      .ghl-row-text { min-width:0; flex:1; }
      .ghl-row-title { font:600 12.5px system-ui; color:#eceefb; }
      .ghl-row-subtitle { font:400 10.5px system-ui; color:#82849a; }
      .ghl-badge { font:700 10px monospace; color:#0A0B10; background:#A6B0FF; padding:2px 8px; border-radius:999px; flex-shrink:0; display:none; }
      .ghl-badge.show { display:inline-block; }
      .ghl-folder-chev { color:#5c5e6b; flex-shrink:0; transition:transform .15s; display:flex; }
      .ghl-row.open .ghl-folder-chev { transform:rotate(90deg); }
      .ghl-folder-kids { display:none; margin:-2px 0 6px 14px; padding-left:8px; border-left:1px solid #23252f; }
      .ghl-folder-kids.open { display:block; }
      .__ghk_venster { scrollbar-color:#2a2c38 transparent; } .__ghk_venster * { scrollbar-width:thin; }
      .ghl-content.active { max-height:calc(100vh - 40px); overflow-y:auto; scrollbar-width:thin; scrollbar-color:#2a2c38 transparent; }
      .ghl-row-subtitle { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
      .ghl-section-label.empty { display:none; }
      .ghl-panel.editing .ghl-section-label.empty { display:block; }
      .ghl-ctls { display:none; gap:4px; flex-shrink:0; }
      .ghl-panel.editing .ghl-ctls { display:flex; }
      .ghl-ctl { min-width:22px; height:22px; padding:0 5px; border-radius:6px; background:#1c1e2a; color:#82849a; display:flex; align-items:center; justify-content:center; font:600 11px system-ui; cursor:pointer; }
      .ghl-ctl:hover { color:#eceefb; background:#2a2c38; }
      .ghl-panel.editing .ghl-row, .ghl-panel.editing .ghl-rail-icon[data-cat] { cursor:grab; touch-action:none; user-select:none; }
      .ghl-panel.editing .ghl-row { box-shadow:inset 0 0 0 1px #23252f; }
      .ghl-panel.editing .ghl-badge, .ghl-panel.editing .ghl-switch-wrap { display:none; }
      .ghl-panel.editing .ghl-list { min-height:26px; border-radius:10px; }
      .ghl-panel.editing .ghl-list:empty { border:1px dashed #2a2c38; margin-bottom:6px; }
      .ghl-panel.editing .ghl-content.active { height:min(720px, calc(100vh - 40px)); box-sizing:border-box; }
      .ghl-item.drop-into > .ghl-row { background:rgba(108,124,255,0.22); box-shadow:inset 0 0 0 1px #6C7CFF; }
      .ghl-item.dragging { opacity:.45; pointer-events:none; }
      .ghl-item.dragging > .ghl-row { background:rgba(108,124,255,0.2); }
      .ghl-rail-icon.dragging { opacity:.45; }
      .ghl-editbar { display:flex; gap:6px; margin-bottom:10px; }
      .ghl-editbar .ghl-proxy-btn { margin-top:0; flex:1; padding:6px 4px; }
      .ghl-panel:not(.editing) .ghl-item.leeg { display:none; }
      .ghl-lay-line { display:flex; gap:6px; align-items:center; margin-bottom:6px; }
      .ghl-lay-line > span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font:600 12px system-ui; color:#eceefb; }
      .ghl-lay-line .ghl-title-input { flex:1; min-width:0; height:28px; box-sizing:border-box; border-color:#23252f; font-weight:400; }
      .ghl-lay-line .ghl-title-input:focus { border-color:#6C7CFF; }
      .ghl-lay-line .ghl-proxy-btn { margin-top:0; padding:6px 10px; }
      .ghl-lay-line .ghl-proxy-btn:only-child { flex:1; }
      .ghl-lay-online { font:400 11px system-ui; color:#82849a; margin-bottom:8px; }
      .ghl-pending { display:flex; gap:8px; align-items:center; margin-bottom:10px; padding:8px 10px; border-radius:8px; background:#1c1e2a; color:#eceefb; font:400 11px system-ui; }
      .ghl-pending span { flex:1; }
      .ghl-pending .ghl-proxy-btn { margin-top:0; flex-shrink:0; }
      .ghl-edit-hint { font:400 10.5px system-ui; color:#82849a; margin-bottom:8px; }
      .ghl-title-input { width:100%; background:#0A0B10; color:#eceefb; border:1px solid #6C7CFF; border-radius:6px; padding:2px 6px; font:600 12.5px system-ui; outline:none; }
      .ghl-switch { width:30px; height:17px; border-radius:999px; background:#2a2c38; position:relative; flex-shrink:0; cursor:pointer; transition:background .15s; }
      .ghl-switch::after { content:''; position:absolute; top:2px; left:2px; width:13px; height:13px; border-radius:50%; background:#82849a; transition:left .15s, background .15s; }
      .ghl-switch.active { background:#6C7CFF; }
      .ghl-switch.active::after { left:15px; background:#fff; }
      .ghl-switch-wrap { display:flex; flex-direction:column; align-items:center; gap:2px; flex-shrink:0; }
      .ghl-switch-label { font:600 8.5px system-ui; color:#82849a; text-transform:uppercase; letter-spacing:.5px; }
      .ghl-me-card { display:flex; flex-direction:column; align-items:center; background:#1c1e2a; border-radius:12px; padding:18px 14px 14px; }
      .ghl-me-identity { display:flex; flex-direction:column; align-items:center; width:100%; cursor:pointer; border-radius:10px; padding:4px; }
      .ghl-me-identity:hover { background:rgba(255,255,255,0.04); }
      .ghl-me-avatar { position:relative; display:flex; justify-content:center; align-items:flex-end; width:100%; height:150px; }
      .ghl-me-avatar img#ghl-me-img { max-width:130px; max-height:150px; object-fit:contain; image-rendering:pixelated; }
      .ghl-me-avatar img#ghl-me-vip { position:absolute; top:0; left:0; width:32px; height:32px; object-fit:contain; image-rendering:pixelated; display:none; }
      .ghl-me-name { font:600 16px system-ui; color:#eceefb; margin-top:8px; text-align:center; }
      .ghl-me-stats { display:flex; width:100%; gap:8px; margin-top:14px; }
      .ghl-me-stat { flex:1; min-width:0; background:#12131A; border-radius:10px; padding:10px 8px; display:flex; flex-direction:column; align-items:center; }
      .ghl-me-stat-val { font:700 16px system-ui; color:#A6B0FF; word-break:break-all; text-align:center; }
      .ghl-me-stat-lbl { font:700 9px/1 monospace; letter-spacing:1px; text-transform:uppercase; color:#5c5e6b; margin-top:4px; }
      .ghl-proxy-card { align-items:flex-start; gap:10px; }
      .ghl-proxy-status { display:flex; align-items:center; gap:8px; font:600 14px system-ui; color:#eceefb; }
      .ghl-proxy-dot { width:9px; height:9px; border-radius:50%; flex-shrink:0; background:#e74c3c; box-shadow:0 0 6px #e74c3c; }
      .ghl-proxy-dot.green { background:#2ecc71; box-shadow:0 0 6px #2ecc71; }
      .ghl-proxy-dot.amber { background:#f1c40f; box-shadow:0 0 6px #f1c40f; }
      .ghl-proxy-url-lbl { font:700 9px/1 monospace; letter-spacing:1px; text-transform:uppercase; color:#5c5e6b; }
      .ghl-proxy-url { font:400 11px monospace; color:#82849a; word-break:break-all; margin-top:4px; }
      .ghl-proxy-btn { align-self:stretch; margin-top:10px; background:rgba(108,124,255,0.12); color:#A6B0FF; border:1px solid rgba(166,176,255,0.24); border-radius:8px; padding:7px 10px; font:600 11px system-ui; cursor:pointer; text-align:center; }
      .ghl-proxy-btn:hover { background:rgba(108,124,255,0.2); }
      .ghl-proxy-btn-danger { background:rgba(231,76,60,0.14); color:#FF8A80; border-color:rgba(255,138,128,0.3); }
      .ghl-proxy-btn-danger:hover { background:rgba(231,76,60,0.24); }
      .ghl-proxy-btn-success { background:rgba(46,204,113,0.14); color:#7CF0B0; border-color:rgba(124,240,176,0.3); }
      .ghl-proxy-btn-success:hover { background:rgba(46,204,113,0.24); }
      .ghl-proxy-btn-row { display:flex; gap:6px; margin-top:10px; }
      .ghl-proxy-btn-row .ghl-proxy-btn { margin-top:0; flex:1; }
      .ghl-mid-hdr { display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .ghl-cb { position:relative; width:16px; height:16px; border-radius:4px; background:#0A0B10; border:1px solid #3a3c48; cursor:pointer; flex-shrink:0; transition:background .12s, border-color .12s; }
      .ghl-cb:hover { border-color:#6C7CFF; }
      .ghl-cb.on { background:#6C7CFF; border-color:#6C7CFF; }
      .ghl-cb.on::after { content:''; position:absolute; left:50%; top:47%; width:3px; height:7px; border:solid #fff; border-width:0 2px 2px 0; transform:translate(-50%,-50%) rotate(45deg); }
      .ghl-overlay-row { position:fixed; top:12px; left:12px; z-index:2147483647; display:flex; gap:6px; }
      .ghl-fps-overlay { background:#0A0B10; color:#A6B0FF; font:700 11px monospace; padding:4px 10px; border-radius:8px; border:1px solid #23252f; display:none; cursor:pointer; }
      .ghl-fps-overlay.show { display:block; }
      .ghl-fps-dropdown { display:none; flex-direction:column; gap:2px; background:#1c1e2a; border-radius:10px; padding:6px; margin:-2px 0 6px; }
      .ghl-fps-dropdown.open { display:flex; }
      .ghl-fps-opt { padding:6px 10px; border-radius:8px; font-size:11.5px; color:#82849a; cursor:pointer; }
      .ghl-fps-opt:hover { background:rgba(255,255,255,0.04); color:#eceefb; }
      .ghl-fps-opt.active { background:rgba(108,124,255,0.12); color:#A6B0FF; font-weight:600; }
    `;

    const host = document.createElement('div');
    host.id = '__gheloo_host';
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    root.appendChild(style);
    window.__ghk_menuRoot = root; // kleuren.js colours it too
    if (window.__ghk_inThema) window.__ghk_inThema(root); // this menu can be made after kleuren.js went over all windows

    const overlayRow = document.createElement('div');
    overlayRow.className = 'ghl-overlay-row';
    root.appendChild(overlayRow);

    const fpsOverlay = document.createElement('div');
    fpsOverlay.className = 'ghl-fps-overlay';
    fpsOverlay.textContent = '— FPS';
    fpsOverlay.addEventListener('click', function() {
      window.Gheloo.showRow('fps');
      window.Gheloo.open();
    });

    const pingOverlay = document.createElement('div');
    pingOverlay.className = 'ghl-fps-overlay';
    pingOverlay.textContent = '— ms';
    pingOverlay.addEventListener('click', function() {
      window.Gheloo.showRow('ping');
      window.Gheloo.open();
    });
    overlayRow.appendChild(fpsOverlay);
    overlayRow.appendChild(pingOverlay);

    const panelEl = document.createElement('div');
    panelEl.className = 'ghl-panel';
    root.appendChild(panelEl);

    const rail = document.createElement('div');
    rail.className = 'ghl-rail';
    panelEl.appendChild(rail);

    function showPanelById(id) {
      return function() {
        const el = document.getElementById(id);
        if (!el) return;
        const r = panelEl.getBoundingClientRect();
        if (r.width) { // opened by a shortcut with the menu closed: stay where it was
          el.style.right = 'auto';
          el.style.left = r.left + 'px'; el.style.top = r.top + 'px';
        }
        el.style.display = '';
        if (getComputedStyle(el).display === 'none') el.style.display = 'block'; // hidden by its own stylesheet (Fairyhunt)
        if (window.__ghk_panelShown) window.__ghk_panelShown(el);
        if (window.__ghk_bringToFront) window.__ghk_bringToFront(el);
      };
    }

    // Games are not in the manifest: nothing of them runs until you click one here. The click
    // has background.js (GAME_FILES) inject the file into this frame; it then stays loaded
    // until the page is reloaded, and is never started again by itself.
    const _games = {}; // id -> 'loading' | 'ready'
    // The row of a game is blue as long as its window is open, however that window is closed
    function lit(id, panelId) {
      const p = document.getElementById(panelId);
      if (!p) return;
      const show = function() { window.Gheloo.setActive(id, p.isConnected && getComputedStyle(p).display !== 'none'); };
      new MutationObserver(show).observe(p, { attributes: true, attributeFilter: ['style', 'class'] });
      show();
    }
    function openGame(id, panelId) {
      const show = function() {
        showPanelById(panelId)();
        if (window[panelId + '_render']) window[panelId + '_render']();
      };
      return function() {
        if (_games[id] === 'ready') { show(); return; }
        if (_games[id]) return;
        _games[id] = 'loading';
        // A game opened inside a room missed the packets of entering it: replay the last ones,
        // but only to the listeners the game itself just added.
        const REPLAY = ['UserObject', 'Objects', 'Users'];
        const before = {};
        REPLAY.forEach(function(n) { before[n] = (window.PacketListeners[n] || []).slice(); });
        let tries = 0;
        const done = function(ok, error, stale) {
          if (!ok && !stale && error !== 'unknown game' && !tries++) { setTimeout(ask, 700); return; } // the background was still waking up
          window.removeEventListener('message', onMsg);
          clearTimeout(timer);
          if (!ok) {
            delete _games[id];
            window.Gheloo.setBadge(id, stale ? 'ververs hotel' : 'mislukt');
            window.Gheloo.setTitle(id, stale ? 'Gheloo is herladen terwijl het hotel open stond. Ververs de pagina (F5).' : 'Reden: ' + (error || 'onbekend'));
            console.warn('[Gheloo] game ' + id + ' not loaded:', error);
            return;
          }
          _games[id] = 'ready';
          window.Gheloo.setBadge(id, '');
          window.Gheloo.setTitle(id, '');
          lit(id, panelId);
          REPLAY.forEach(function(n) {
            const p = window.PacketStore.latestByName[n];
            if (!p) return;
            (window.PacketListeners[n] || []).slice().forEach(function(cb) {
              if (before[n].indexOf(cb) !== -1) return;
              try { cb(p); } catch (err) { console.error('[Gheloo] replay ' + n, err); }
            });
          });
          show();
        };
        const onMsg = function(e) {
          if (e.source !== window || !e.data || e.data.type !== '__ghk_game_loaded' || e.data.id !== id) return;
          done(e.data.ok, e.data.error, e.data.stale);
        };
        const timer = setTimeout(function() { tries = 1; done(false, 'geen antwoord'); }, 10000);
        const ask = function() { window.postMessage({ type: '__ghk_load_game', id: id }, '*'); };
        window.addEventListener('message', onMsg);
        ask();
      };
    }

    const FPS_CAP_OPTIONS = [0, 60, 30, 24]; // 0 = unlimited
    const FPS_STORAGE_KEY = '__ghk_fps_settings';
    let _fpsOverlayOn = false;
    let _fpsCap = 0;
    try {
      const _savedFps = JSON.parse(localStorage.getItem(FPS_STORAGE_KEY) || '{}');
      if (_savedFps.on && !_uit('fps')) _fpsOverlayOn = true;
      if (typeof _savedFps.cap === 'number') _fpsCap = _savedFps.cap;
    } catch(_) {}
    let _fpsCapLabel = _fpsCap ? _fpsCap + ' FPS' : 'Unlimited';

    function _saveFpsSettings() {
      try { localStorage.setItem(FPS_STORAGE_KEY, JSON.stringify({ on: _fpsOverlayOn, cap: _fpsCap })); } catch(_) {}
    }

    function _updateFpsSubtitle() {
      rowEls['fps'].row.querySelector('.ghl-row-subtitle').textContent = (_fpsOverlayOn ? 'On' : 'Off') + ' - ' + _fpsCapLabel;
    }

    function toggleFpsOverlay() {
      _fpsOverlayOn = !_fpsOverlayOn;
      fpsOverlay.classList.toggle('show', _fpsOverlayOn);
      window.Gheloo.setActive('fps', _fpsOverlayOn);
      _updateFpsSubtitle();
      _saveFpsSettings();
      window.__ghk_fpsOverlayOn = _fpsOverlayOn;
      if (window.__ghk_updatePillsWrapPos) window.__ghk_updatePillsWrapPos();
    }

    // Owns window.__ghk_pingEnabled / window.__ghk_pingIntervalMs — multitab.js reads these
    // (opt-in probe loop) but never writes them, per its own doc comment at the top of that file.
    const PING_INTERVAL_OPTIONS = [500, 1000, 2000, 5000, 10000];
    const PING_STORAGE_KEY = '__ghk_ping_settings';
    let _pingOn = false;
    let _pingIntervalMs = 2000;
    try {
      const _savedPing = JSON.parse(localStorage.getItem(PING_STORAGE_KEY) || '{}');
      if (_savedPing.on && !_uit('ping')) _pingOn = true;
      if (typeof _savedPing.interval === 'number') _pingIntervalMs = _savedPing.interval;
    } catch(_) {}
    let _pingIntervalLabel = _pingIntervalMs + 'ms';

    function _savePingSettings() {
      try { localStorage.setItem(PING_STORAGE_KEY, JSON.stringify({ on: _pingOn, interval: _pingIntervalMs })); } catch(_) {}
    }

    function _updatePingSubtitle() {
      rowEls['ping'].row.querySelector('.ghl-row-subtitle').textContent = (_pingOn ? 'On' : 'Off') + ' - ' + _pingIntervalLabel;
    }

    function togglePing() {
      _pingOn = !_pingOn;
      pingOverlay.classList.toggle('show', _pingOn);
      window.Gheloo.setActive('ping', _pingOn);
      window.__ghk_pingEnabled = _pingOn;
      window.__ghk_pingOverlayOn = _pingOn;
      if (!_pingOn && window.__ghk_resetPing) window.__ghk_resetPing(false);
      _updatePingSubtitle();
      _savePingSettings();
      if (window.__ghk_updatePillsWrapPos) window.__ghk_updatePillsWrapPos();
      window.dispatchEvent(new CustomEvent('__ghk_ping_toggle', { detail: _pingOn }));
    }
    // Lets other panels (e.g. marktplaats.js) flip Settings > Performance > Ping without
    // duplicating its on/off state — they read window.__ghk_pingEnabled and listen for the
    // '__ghk_ping_toggle' event to stay in sync when the toggle changes from either side.
    window.__ghk_togglePing = togglePing;

    const CATEGORIES = [
      {
        id: 'scripting', label: 'Scripting', icon: ICONS.scripting,
        sections: [
          { label: 'Traffic', rows: [
            { id: 'pktsender', title: 'Packet Sender', subtitle: 'Send packets, scheduler', icon: ICONS.pktsender, close: false, onClick: showPanelById('__snd') },
            { id: 'pktlogger', title: 'Packet Logger', subtitle: 'Incoming and outgoing packets', icon: ICONS.pktlogger, close: false, onClick: showPanelById('__hbl') },
            { id: 'pktmanipulator', title: 'Packet Manipulator', subtitle: 'Block or rewrite packets on the fly', icon: ICONS.pktmanipulator, close: false, onClick: showPanelById('__gman_panel') },
            { id: 'pktdatabase', title: 'Packet Database', subtitle: 'Alle 809 packets opzoeken + uitleg', icon: ICONS.pktlogger, close: false, onClick: showPanelById('__pdb') },
            { id: 'verborgendata', title: 'Verborgen Gamedata', subtitle: 'Effecten, chatstijlen, filters, kleuren die de UI verbergt', icon: ICONS.verborgen, close: false, onClick: showPanelById('__vgd') },
            { id: 'macros', title: 'Macro\'s', subtitle: 'Een bericht of pakket met één toets', icon: ICONS.macros, close: false, onClick: showPanelById('__mac') },
            { id: 'roominspector', title: 'Room Inspector', subtitle: 'Owner spoof, placer relay, room snapshots', icon: ICONS.roominspector, close: false, onClick: showPanelById('__ins_panel') },
          ]},
        ],
      },
      {
        id: 'games', label: 'Games', icon: ICONS.games,
        sections: [
          { label: '', rows: [
            { id: 'colorparty', title: 'Color Party', subtitle: 'Auto-play Color Party', icon: ICONS.colorparty, close: false, onClick: openGame('colorparty', '__rc') },
            { id: 'overleefhuis', title: 'Overleefhuis', subtitle: 'Hulp in beeld per spel, klik = venster open of dicht', icon: ICONS.overleefhuis, close: false, onClick: function() {
              const p = document.getElementById('__ovl');
              if (p && getComputedStyle(p).display !== 'none') p.style.display = 'none'; else openGame('overleefhuis', '__ovl')();
            } },
            { id: 'basicgames', folder: true, title: 'Basic Games', icon: ICONS.folder, rows: [
              { id: 'meteoriet', title: 'Meteoriet-bot', subtitle: 'Meteorietenregen: ontwijken of gevaar tonen (proefrondes)', icon: ICONS.meteoriet, close: false, onClick: openGame('meteoriet', '__met') },
              { id: 'glowball', title: 'Glowball-bot', subtitle: 'Kaatsende ballen ontwijken, solo of duo (highscore)', icon: ICONS.glowball, close: false, onClick: openGame('glowball', '__gbb') },
              { id: 'bingo', title: 'Bingo', subtitle: 'Auto-roll to match the host dice', icon: ICONS.bingo, close: false, onClick: openGame('bingo', '__bg') },
              { id: 'stoelendans', title: 'Stoelendans', subtitle: 'Auto-walk hokje', icon: ICONS.stoelendans, close: false, onClick: openGame('stoelendans', '__sd') },
              { id: 'lmsbot', title: 'LMS-bot', subtitle: 'Last man standing: speelt zelf', icon: ICONS.lmsbot, close: false, onClick: openGame('lmsbot', '__lms') },
            ] },
            { id: 'othergames', folder: true, title: 'Other Games', icon: ICONS.folder, rows: [
              { id: 'munten', title: 'Munten-bot', subtitle: 'Krat: munten vangen, bommen ontwijken', icon: ICONS.munten, close: false, onClick: openGame('munten', '__munt') },
              { id: 'pionnen', title: 'Fairyhunt', subtitle: 'Pakt pionnen voor de anderen', icon: ICONS.pionnen, close: false, onClick: openGame('pionnen', '__pion') },
              { id: 'banzai', title: 'Banzai-bot', subtitle: 'Springt via teleporttegels naar de beste kleuren', icon: ICONS.banzai, close: false, onClick: openGame('banzai', '__bzb') },
              { id: 'biljard', title: 'Biljart', subtitle: 'Toont waar ballen heen gaan, speelt beste stoot', icon: ICONS.biljard, close: false, onClick: openGame('biljard', '__bilj') },
              { id: 'guitarhero', title: 'Guitar Hero', subtitle: 'Auto-play Guitar Hero', icon: ICONS.guitarhero, close: false, onClick: openGame('guitarhero', '__gh') },
              { id: 'nervousgame', title: 'Nervous Game', subtitle: 'Loopt naar het middelste kussen bij een wortel', icon: ICONS.nervousgame, close: false, onClick: openGame('nervousgame', '__ng') },
              { id: 'firerush', title: 'Fire Rush', subtitle: 'Track the fire, auto-dodge it', icon: ICONS.firerush, close: false, onClick: openGame('firerush', '__fr') },
              { id: 'jason', title: 'Jason', subtitle: 'Teleporter map, people per room', icon: ICONS.jason, close: false, onClick: openGame('jason', '__js') },
              { id: 'diceundo', title: 'Dobbel Undo', subtitle: 'One undo per dice you throw, on the result', icon: ICONS.dicebundles, close: false, onClick: openGame('diceundo', '__du') },
            ] },
            { id: 'livelog', title: 'Live Log', subtitle: 'Chat + wired live naar Claude', icon: ICONS.livelog, close: false, onClick: function() {
              showPanelById('__ll')();
              if (window.__ll_render) window.__ll_render();
            } },
          ]},
        ],
      },
      {
        id: 'rooms', label: 'Rooms', icon: ICONS.rooms,
        sections: [
          { label: '', rows: [
            { id: 'furnihider', title: 'Furni Hider', subtitle: 'Hide furni clientside', icon: ICONS.furnihider, close: false, onClick: function() {
              showPanelById('__fh_panel')();
              if (window.__fh_render) window.__fh_render();
            } },
            { id: 'buildmode', title: 'Build Mode', subtitle: 'Undo-pijltjes, wired-hulp en geschiedenis: kies wat je wil', icon: ICONS.afkbuilder, close: false, onClick: function() { showPanelById('__bm_panel')(); window.__ghk_build.draw(); } },
            { id: 'autoeject', title: 'Auto Eject', subtitle: 'Zelf weg zodra bepaalde spelers binnenkomen, pakket als ze weggaan', icon: ICONS.autoeject, close: false, onClick: function() { showPanelById('__ej_panel')(); window.__ghk_eject.draw(); },
              toggle: { id: 'autoeject_aan', label: 'Aan', title: 'Auto Eject aan of uit', shortcut: true, onClick: function() { window.__ghk_eject.toggle(); } } },
            { id: 'areamover', title: 'Area Mover', subtitle: 'Shift a rectangular area of furni, stack by stack', icon: ICONS.areamover, close: false, onClick: showPanelById('__am_panel') },
            { id: 'roomtools', folder: true, title: 'Room Tools', icon: ICONS.folder, rows: [
              { id: 'roomclone', title: 'Room Clone', subtitle: 'Capture and rebuild a room layout', icon: ICONS.roomclone, close: false, onClick: function() {
                showPanelById('__rclone')();
                if (window.__ghl_rcShowQuick) window.__ghl_rcShowQuick();
              } },
              { id: 'wallaligner', title: 'WallAligner', subtitle: 'Align wall items, text/shapes, grids + Poster Mover', icon: ICONS.wallaligner, close: false, onClick: function() {
                const pm = document.getElementById('__pm_panel');
                if (pm && pm.style.display !== 'none') { if (window.__ghk_bringToFront) window.__ghk_bringToFront(pm); return; }
                showPanelById('__wa_panel')();
              } },
              { id: 'pixelart', title: 'PixelArt', subtitle: 'Build an image out of half cylinders', icon: ICONS.pixelart, close: false, onClick: showPanelById('__px_panel') },
              { id: 'roomdeleter', title: 'Room Deleter', subtitle: 'Permanently delete every room you own', icon: ICONS.roomdeleter, close: false, onClick: showPanelById('__rd_panel') },
              { id: 'afkbuilder', title: 'AFK Room Builder', subtitle: 'Build a 3-tile AFK room with wired in one click', icon: ICONS.afkbuilder, close: false, onClick: showPanelById('__arb_panel') },
              // extensions/rooms/photo-overlay.js (replaced Grid Spawner): reference photo + camera grid pinned to the room.
              { id: 'photooverlay', title: 'Photo Overlay', subtitle: 'Foto over de kamer (transparant) + 320×320 camera grid', icon: ICONS.photolibrary, close: true, onClick: function() {
                if (window.__po_open) window.__po_open();
              } },
            ] },
          ]},
        ],
      },
      {
        id: 'fun', label: 'Fun', icon: ICONS.fun,
        sections: [
          { label: '', rows: [
            { id: 'opname', title: 'Opnemen', subtitle: 'Staat dit aan, dan bewaart F9 je laatste minuten. F10 start en stopt een opname. Zonder Gheloo in beeld', icon: ICONS.opname, close: false, onClick: function() { showPanelById('__op_panel')(); window.__ghk_opname.draw(); },
              toggle: { id: 'opname_aan', label: 'Aan', title: 'Altijd opnemen aan of uit', shortcut: true, onClick: function() { window.__ghk_opname.set(!window.__ghk_opname.on()); } } },
            { id: 'ruillog', title: 'Ruillog', subtitle: 'Je ruilen en wat je koopt en verkoopt op de marktplaats, alleen in deze browser', icon: ICONS.marktplaatsnotes, close: false, onClick: function() { showPanelById('__rl_panel')(); window.__rl_render(); } },
            { id: 'userdatabase', title: 'User Database', subtitle: 'Search users, copy their outfits, namechanges', icon: ICONS.userdatabase, close: false, onClick: function() {
              showPanelById('__userdb')();
              if (window.__udb_ensureLoaded) window.__udb_ensureLoaded();
            } },
            { id: 'kamerscanner', title: 'Kamerscanner', subtitle: 'Alle open kamers afgaan en LTD\'s, SS, rares, Pokémon en Bel-Credits op de site zetten', icon: ICONS.userdatabase, close: false, onClick: function() { showPanelById('__ks_panel')(); window.__ghk_kamerscan.open(); } },
            { id: 'outfitrandomizer', title: 'Outfit Randomizer', subtitle: 'Wear a random look — logged or truly random', icon: ICONS.outfitrandomizer, close: false, onClick: showPanelById('__or_panel') },
            { id: 'iedereenlook', title: 'Iedereen Look', subtitle: 'Effect 660, Claude\'s look of fel groen op iedereen (alleen lokaal)', icon: ICONS.outfitrandomizer, close: false, onClick: showPanelById('__ied') },
            { id: 'auraeffecten', title: 'Aura Effecten', subtitle: 'Shows met je aura\'s (iedereen ziet het) + eigen effecten', icon: ICONS.outfitrandomizer, close: false, onClick: showPanelById('__aur') },
            { id: 'reeksen', title: 'Eigen reeksen', subtitle: 'Alles wat wisselt in 1 keer starten of stoppen', icon: ICONS.outfitrandomizer, close: false, onClick: function() { window.__ghk_reeks.schakel(); } },
            { id: 'mimic', title: 'Mimic', subtitle: 'Copy a user\'s actions', icon: ICONS.mimic, close: false, onClick: showPanelById('__mimic') },
            { id: 'duwtrek', title: 'Duw & Trek', subtitle: 'Iedereen rond je duwen of trekken, op de snelste veilige snelheid', icon: ICONS.walksync, close: false, onClick: openGame('duwtrek', '__dt') },
            { id: 'friendadder', title: 'Friend Adder', subtitle: 'Auto-add users in your room', icon: ICONS.friendadder, close: false, onClick: showPanelById('__fb') },
            { id: 'walksync', title: 'Walk Sync', subtitle: 'Follow another tab, offset by a fixed tile', icon: ICONS.walksync, close: false, onClick: showPanelById('__ws_panel') },
          ]},
        ],
      },
      {
        id: 'exploits', label: 'Exploits', icon: ICONS.exploits,
        sections: [
          { label: '', rows: [
            { id: 'pktracetest', title: 'Ecotron', subtitle: '8 (BC Shop)/(Rare)/(CC)/Token items naar de recycler', icon: ICONS.pktsender, close: false, onClick: showPanelById('__ptt') },
            { id: 'photolibrary', title: 'Photo Library', subtitle: 'Save and organize camera photos', icon: ICONS.photolibrary, close: false, onClick: showPanelById('__photolib') },
            { id: 'masstools', hidden: true, title: 'Mass Tools', subtitle: 'Create room (random name) + bulk buy furni 20.000×', icon: ICONS.pktsender, close: false, onClick: showPanelById('__mt') },
            { id: 'ltdsniper', title: 'LTD Sniper', subtitle: 'Koopt nieuwe LTD’s zodra ze verschijnen', icon: ICONS.ltdsniper, close: false, onClick: function() {
              showPanelById('__lt')();
              if (window.__lt_render) window.__lt_render();
            } },
          ]},
        ],
      },
      {
        id: 'userext', label: 'Extensions', icon: ICONS.userext,
        sections: [
          { label: '', rows: [
            { id: 'uhub', title: 'Create Extension', subtitle: 'Create & manage your own scripts', icon: ICONS.createext, close: false, onClick: showPanelById('__ext') },
          ]},
        ],
      },
      {
        id: 'interaction', label: 'Interaction', icon: ICONS.cursor,
        sections: [
          { label: 'Mouse', rows: [
            { id: 'antispin', title: 'Anti-Spin', subtitle: 'Prevent your avatar form rotating when you click someone', icon: ICONS.antispin, close: false, onClick: function() { toggleAntiSpin(); } },
            { id: 'xmouse', title: 'X-Mouse', subtitle: 'Elke klik in de kamer telt dubbel, al bij het indrukken. Toets: Scroll Lock (Arrêt défil)', icon: ICONS.rightclick, close: false, onClick: function() { window.__ghk_xmouse.set(!window.__ghk_xmouse.on()); } },
            { id: 'klikeffect', title: 'Klikeffect', subtitle: 'Effect waar je klikt, en de kleur van het vakje onder je muis', icon: ICONS.rightclick, close: false, onClick: showPanelById('__ke_panel'),
              toggle: { id: 'klikeffect_aan', label: 'Aan', title: 'Klikeffect aan of uit', shortcut: true, onClick: function() { window.__ghk_klik.set(!window.__ghk_klik.on()); } } },
            { id: 'klikvlak', title: 'Klikvlakken', subtitle: 'Eigen kliktegel op poortjes en hendels, met duidelijke rand', icon: ICONS.rightclick, close: false, onClick: showPanelById('__kv_panel'),
              toggle: { id: 'klikvlak_aan', label: 'Aan', title: 'Klikvlakken aan of uit', shortcut: true, onClick: function() { window.__ghk_klikvlak.set(!window.__ghk_klikvlak.on()); } } },
            { id: 'rollertijd', title: 'Rollertijd', subtitle: 'Telt boven je hoofd af (in ms) tot de roller je verder rolt', icon: ICONS.roomhistory, close: false, onClick: function() { window.__ghk_rollertijd.set(!window.__ghk_rollertijd.on()); },
              toggle: { id: 'rollertijd_anderen', label: 'Anderen', title: 'Ook de tijd van andere spelers tonen', shortcut: true, onClick: function() { window.__ghk_rollertijd.anderen(!window.__ghk_rollertijd.anderen()); } } },
            { id: 'verborgenvloer', title: 'Verborgen vloer', subtitle: 'Lopen op vloer die met een kamergebied-verstopper verborgen is', icon: ICONS.cursor, close: false, onClick: function() { window.__ghk_vloer.set(!window.__ghk_vloer.on()); },
              toggle: { id: 'verborgenvloer_tegels', label: 'Tegels', title: 'Dunne rand om de verborgen tegels', shortcut: true, onClick: function() { window.__ghk_vloer.tegels(!window.__ghk_vloer.tegels()); } } },
            { id: 'avatarcompass', title: 'Avatar Rotate Menu', subtitle: 'Turn yourself without walking', icon: ICONS.avatarcompass, close: false, onClick: function() { toggleCompass(); } },
          ]},
          { label: 'Chat', rows: [
            { id: 'hidetyping', title: 'Hide Typing Bubble', subtitle: 'Hide the balloon that appears when you are typing', icon: ICONS.hidetyping, close: false, onClick: function() { toggleHideTyping(); } },
            { id: 'mutechat', title: 'Chat Dempen', subtitle: 'Spelers, bots en wired apart, met uitzonderingen', icon: ICONS.mutechat, close: false, onClick: showPanelById('__cd_panel'),
              toggle: { id: 'mutechat_aan', label: 'Aan', title: 'Chat Dempen aan of uit', shortcut: true, onClick: function() { window.__ghk_dempen.toggle(); } } },
          ]},
          { label: 'Commands', rows: [
            { id: 'rejoin', title: 'Rejoin Command', subtitle: 'Type :rejoin in chat to re-enter this room', icon: ICONS.rejoin, close: false, onClick: function() { toggleRejoinCommand(); } },
            { id: 'steal', title: 'Steal Command', subtitle: "Type :steal [username] to copy someone's outfit even if they are offline", icon: ICONS.steal, close: false, onClick: function() { toggleStealCommand(); } },
          ]},
        ],
      },
      {
        id: 'settings', label: 'Settings', icon: ICONS.settings,
        sections: [
          { label: 'Instellen', rows: [
            { id: 'kleuren', title: 'Kleuren', subtitle: 'Kleur van shop en andere vensters', icon: ICONS.design, close: false, onClick: function() { showPanelById('__kl_panel')(); window.__kl_render(); },
              toggle: { id: 'darkmode', label: 'Donker', title: 'Dark Mode', shortcut: true, onClick: function() { toggleDarkMode(); if (window.__kl_render) window.__kl_render(); } } },
            { id: 'haperingen', title: 'Haperingen', subtitle: 'Lagspike? Zie wat er toen bezig was', icon: ICONS.roomhistory, close: false, onClick: showPanelById('__hp_panel') },
            { id: 'voorkeuren', title: 'Accountvoorkeuren', subtitle: 'Wie mag ruilen, volgen, fluisteren, je online zien', icon: ICONS.userdatabase, close: false, onClick: function() { showPanelById('__vk_panel')(); window.__vk_render(); } },
            { id: 'marktplaatsscannersettings', title: 'Marktplaats', subtitle: 'Scanner, prijsmeldingen, aanbod- en meubelnotities', icon: ICONS.marktplaats, close: false, onClick: showPanelById('__mpa_panel') },
            { id: 'sneltoetsen', title: 'Sneltoetsen', subtitle: 'Open Gheloo of een tool met je toetsenbord', icon: ICONS.pktsender, close: false, onClick: function() { showPanelById('__st_panel')(); window.__st_render(); },
              toggle: { id: 'sneltoetsen_aan', label: 'Aan', title: 'Sneltoetsen aan of uit', onClick: function() { window.__st_toggle(); } } },
          ]},
          // These work by themselves and have no window: the row is there to hide them, which turns them off
          { label: 'Werkt vanzelf (verbergen = uit)', rows: [
            { id: 'shopplus', title: 'Shop en inventaris', subtitle: 'Mappen, favorieten en aantallen in shop en inventaris', icon: ICONS.marktplaats, close: false },
            { id: 'looks', title: 'Looks van de site', subtitle: 'Outfits van furnis.databin.uk aandoen, snel wisselen', icon: ICONS.outfitrandomizer, close: false },
            { id: 'datalog', title: 'Kleding- en cataloguslogger', subtitle: 'Stuurt nieuwe kleding en shoppagina\'s naar de site, meldt de geheime shop', icon: ICONS.userdatabase, close: false },
          ]},
          { label: 'Aan en uit', rows: [
            { id: 'set_hotel', folder: true, title: 'Vensters en kamer', icon: ICONS.folder, rows: [
              { id: 'roomhistoryicon', title: 'Kamergeschiedenis', subtitle: 'Knop met de kamers waar je was', icon: ICONS.roomhistory, close: false, onClick: function() { toggleRoomHistoryIcon(); } },
              { id: 'trails', title: 'Aura verbergen', subtitle: 'Frames, banners, trails en aura\'s: kies wat en bij wie. Snel: vakjes in het personaliseer-venster', icon: ICONS.verborgen, close: false, onClick: showPanelById('__av_panel') },
              { id: 'spotify', title: 'Spotify', subtitle: 'Wat je Spotify-app speelt, onder je Bel-Credits. Alleen hiervoor praat Gheloo met een programma op je pc', icon: ICONS.mutechat, close: false, onClick: function() { window.__ghk_spotify.set(!window.__ghk_spotify.on()); } },
              { id: 'inlog_welkom', title: 'Welkomstbericht verbergen', subtitle: 'Het bericht "Welkom op Leet Hotel!" bij het inloggen', icon: ICONS.mutechat, close: false, onClick: function() { window.__ghk_inloggen.set('welkom', !window.__ghk_inloggen.on('welkom')); } },
              { id: 'inlog_overzicht', title: 'Starten in hotel-overzicht', subtitle: 'Na het inloggen niet naar je thuiskamer of de Welkomstlounge', icon: ICONS.roomhistory, close: false, onClick: function() { window.__ghk_inloggen.set('overzicht', !window.__ghk_inloggen.on('overzicht')); } },
              { id: 'aarde', title: 'Gheloo-aarde', subtitle: 'Hotel-overzicht als draaiende aarde in je eigen kleuren', icon: ICONS.kleuren || ICONS.design, close: false, onClick: function() { window.__ghk_aarde.set(!window.__ghk_aarde.on()); } },
              { id: 'defaultdesign', title: 'Standaard Leet-layout', subtitle: 'Knoppen terug op hun gewone plek', icon: ICONS.design, close: false, onClick: function() { toggleDefaultDesign(); } },
            ]},
            { id: 'set_meters', folder: true, title: 'FPS en ping', icon: ICONS.folder, rows: [
              { id: 'fps', title: 'FPS', subtitle: 'Off - Unlimited', icon: ICONS.fps, close: false, onClick: function() { toggleFpsOverlay(); } },
              { id: 'ping', title: 'Ping', subtitle: 'Off - 2000ms', icon: ICONS.ping, close: false, onClick: function() { togglePing(); } },
            ]},
            { id: 'set_extra', folder: true, title: 'Geavanceerd', icon: ICONS.folder, rows: [
              { id: 'verborgen', title: 'Verborgen items', subtitle: 'Toon verborgen frames, kleding en kleuren (rood)', icon: ICONS.verborgen, close: false, onClick: function() { toggleVerborgen(); } },
              { id: 'lokaal', title: 'Lokaal tonen', subtitle: 'Server weigert? Toon het toch bij jezelf', icon: ICONS.verborgen, close: false, onClick: function() { toggleLokaal(); } },
              { id: 'rightclick', title: 'Rechtermuisknop blokkeren', subtitle: 'Geen browsermenu bij rechtsklikken', icon: ICONS.rightclick, close: false, onClick: function() { toggleRightClick(); } },
            ]},
          ]},
        ],
      },
    ];

    const railIconEls = {};
    const contentEls = {};
    const rowEls = {};
    let activeCategory = CATEGORIES[0].id;

    // Folders (row.folder + row.rows) open/close in place; which ones are open is remembered.
    const _openFolders = {}; // not saved: every folder starts closed

    // Every row sits in its own .ghl-item (row + folder contents / dropdown), every place that
    // holds rows is a .ghl-list. Moving a tool = moving its item; see "Edit mode" below.
    const _items = {}, _lists = {}, _hiddenByDefault = [];
    function _makeList(key, parent) {
      const el = document.createElement('div');
      el.className = 'ghl-list';
      el.dataset.list = key;
      _lists[key] = el;
      if (parent) parent.appendChild(el);
      return el;
    }

    function _buildRow(row, list) {
      const parent = document.createElement('div');
      parent.className = 'ghl-item' + (row.folder ? ' folder' : '');
      parent.dataset.id = row.id;
      _items[row.id] = parent;
      list.appendChild(parent);
      if (row.hidden) _hiddenByDefault.push(row.id);

      const rowEl = document.createElement('div');
      rowEl.className = 'ghl-row';
      rowEl.dataset.rowId = row.id;

      const rowIcon = document.createElement('div');
      rowIcon.className = 'ghl-row-icon';
      rowIcon.innerHTML = row.icon;
      rowEl.appendChild(rowIcon);

      const rowText = document.createElement('div');
      rowText.className = 'ghl-row-text';
      rowText.innerHTML = '<div class="ghl-row-title">' + _escExt(row.title) + '</div><div class="ghl-row-subtitle">' + _escExt(row.subtitle) + '</div>';
      rowEl.appendChild(rowText);

      const badge = document.createElement('div');
      badge.className = 'ghl-badge';
      rowEl.appendChild(badge);
      rowEls[row.id] = { row: rowEl, badge: badge };

      // Inline on/off switch for a setting that belongs to this row (e.g. Marktplaats > Notes).
      // Registered under its own id so Gheloo.setActive(toggle.id, on) drives the switch.
      if (row.toggle) {
        const wrap = document.createElement('div');
        wrap.className = 'ghl-switch-wrap';
        wrap.title = row.toggle.title || row.toggle.label;
        const sw = document.createElement('div');
        sw.className = 'ghl-switch';
        const lbl = document.createElement('div');
        lbl.className = 'ghl-switch-label';
        lbl.textContent = row.toggle.label;
        wrap.appendChild(sw); wrap.appendChild(lbl);
        wrap.addEventListener('click', function(e) { e.stopPropagation(); if (_uit(row.id)) _needRefresh(); else row.toggle.onClick(); });
        rowEl.appendChild(wrap);
        rowEls[row.toggle.id] = { row: sw, badge: document.createElement('div') };
        if (row.toggle.shortcut) (window.__ghk_tools = window.__ghk_tools || []).push({ id: row.toggle.id, title: row.toggle.title, run: row.toggle.onClick });
      }

      const ctls = document.createElement('div');
      ctls.className = 'ghl-ctls';
      ctls.innerHTML = row.folder
        ? '<div class="ghl-ctl" data-act="rename" title="Naam wijzigen">Naam</div><div class="ghl-ctl" data-act="unfolder" title="Map weghalen, inhoud blijft staan">&times;</div>'
        : '<div class="ghl-ctl" data-act="hide"></div>';
      rowEl.appendChild(ctls);
      parent.appendChild(rowEl);

      if (row.folder) {
        const chev = document.createElement('div');
        chev.className = 'ghl-folder-chev';
        chev.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 6l6 6-6 6"/></svg>';
        rowEl.appendChild(chev);
        const kids = _makeList(row.id, parent);
        kids.classList.add('ghl-folder-kids');
        (row.rows || []).forEach(function(child) { _buildRow(child, kids); });
        const setFolder = function(open) {
          // One folder open at a time keeps the menu short; while editing they stay open to drag between
          if (open && !_editing) Object.keys(_items).forEach(function(id) {
            if (id !== row.id && _items[id].__setFolder && _openFolders[id]) _items[id].__setFolder(false);
          });
          _openFolders[row.id] = open;
          rowEl.classList.toggle('open', open);
          kids.classList.toggle('open', open);
        };
        parent.__setFolder = setFolder;
        setFolder(!!_openFolders[row.id]);
        rowEl.addEventListener('click', function() {
          const open = !kids.classList.contains('open');
          setFolder(open);
        });
        return;
      }

      if (row.onClick) (window.__ghk_tools = window.__ghk_tools || []).push({ id: row.id, title: row.title, run: row.onClick }); // for sneltoetsen.js
      rowEl.addEventListener('click', function() {
        if (_uit(row.id)) { _needRefresh(); return; } // back in the menu, but it was not started on this page
        if (row.onClick) row.onClick();
        if (row.close) setOpen(false);
      });
    }

    CATEGORIES.forEach(function(cat) {
      const railIcon = document.createElement('div');
      railIcon.className = 'ghl-rail-icon';
      railIcon.title = cat.label;
      railIcon.dataset.cat = cat.id;
      railIcon.innerHTML = cat.icon;
      railIcon.addEventListener('click', function() { setCategory(cat.id); });
      rail.appendChild(railIcon);
      railIconEls[cat.id] = railIcon;

      const content = document.createElement('div');
      content.className = 'ghl-content';

      const eyebrow = document.createElement('div');
      eyebrow.className = 'ghl-eyebrow';
      eyebrow.textContent = 'Gheloo';
      content.appendChild(eyebrow);

      const heading = document.createElement('div');
      heading.className = 'ghl-heading';
      heading.textContent = cat.label;
      content.appendChild(heading);

      cat.sections.forEach(function(section, si) {
        const sectionLabel = document.createElement('div');
        sectionLabel.className = 'ghl-section-label' + (si === 0 ? ' first' : '');
        sectionLabel.textContent = section.label;
        content.appendChild(sectionLabel);

        const list = _makeList(cat.id + ':' + si, content);
        list.__label = sectionLabel;
        section.rows.forEach(function(row) { _buildRow(row, list); });
      });

      panelEl.appendChild(content);
      contentEls[cat.id] = content;
    });

    // ── Dynamic per-extension rows under Extensions, sourced from localStorage ────────
    function _escExt(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
    function _syncExtensionRows() {
      const content = contentEls['userext'];
      if (!content) return;
      let list = [];
      try { list = JSON.parse(localStorage.getItem('__ghk_extensions') || '[]'); } catch(_) {}

      let dyn = content.querySelector('#__ghl_ext_dyn');
      if (!dyn) {
        dyn = document.createElement('div');
        dyn.id = '__ghl_ext_dyn';
        content.appendChild(dyn);
      }
      dyn.innerHTML = '';
      if (!list.length) return;

      const label = document.createElement('div');
      label.className = 'ghl-section-label';
      label.textContent = 'Your Extensions';
      dyn.appendChild(label);

      list.forEach(function(ext) {
        const rowEl = document.createElement('div');
        rowEl.className = 'ghl-row';

        const rowIcon = document.createElement('div');
        rowIcon.className = 'ghl-row-icon';
        rowIcon.innerHTML = ICONS.userext;
        rowEl.appendChild(rowIcon);

        const rowText = document.createElement('div');
        rowText.className = 'ghl-row-text';
        rowText.innerHTML = '<div class="ghl-row-title">' + _escExt(ext.name) + '</div><div class="ghl-row-subtitle">' + (ext.enabled !== false ? 'Enabled' : 'Disabled') + '</div>';
        rowEl.appendChild(rowText);

        rowEl.addEventListener('click', function() {
          showPanelById('__ext')();
          if (window.__ext_editExtension) window.__ext_editExtension(ext.id);
        });

        dyn.appendChild(rowEl);
      });
    }
    window.__ghl_syncExtRows = _syncExtensionRows;
    _syncExtensionRows();

    const meIcon = document.createElement('div');
    meIcon.className = 'ghl-rail-icon';
    meIcon.title = 'My User';
    meIcon.innerHTML = ICONS.me;
    meIcon.addEventListener('click', function() { setCategory('me'); });
    rail.appendChild(meIcon);
    railIconEls['me'] = meIcon;

    const meContent = document.createElement('div');
    meContent.className = 'ghl-content';
    meContent.innerHTML =
      '<div class="ghl-eyebrow">Gheloo</div>' +
      '<div class="ghl-heading">My User</div>' +
      '<div class="ghl-me-card">' +
        '<div class="ghl-me-identity" id="ghl-me-identity">' +
          '<div class="ghl-me-avatar"><img id="ghl-me-img" alt=""><img id="ghl-me-vip" alt="VIP" src="https://i.imgur.com/ismp7QV.png"></div>' +
          '<div class="ghl-me-name" id="ghl-me-name">—</div>' +
        '</div>' +
        '<div class="ghl-me-stats">' +
          '<div class="ghl-me-stat"><span class="ghl-me-stat-val" id="ghl-me-id">—</span><span class="ghl-me-stat-lbl">User ID</span></div>' +
          '<div class="ghl-me-stat"><span class="ghl-me-stat-val" id="ghl-me-score">—</span><span class="ghl-me-stat-lbl">Achievement</span></div>' +
        '</div>' +
      '</div>';
    panelEl.appendChild(meContent);
    contentEls['me'] = meContent;

    let meSelfId = null;

    function renderMe(u) {
      if (!u) return;
      meSelfId = u.id;
      // Rendered locally via core/avatar-img.js — the leet-imaging service is unreliable.
      if (u.figure && window.__gh_bindAvatarImg) {
        window.__gh_bindAvatarImg(meContent.querySelector('#ghl-me-img'), u.figure, { gender: u.gender, direction: 3 });
      }
      meContent.querySelector('#ghl-me-name').textContent = u.name || '—';
      meContent.querySelector('#ghl-me-id').textContent = u.id != null ? u.id : '—';
    }

    let _selfRoomIndex = null;
    function renderMeScore(entities) {
      if (!meSelfId || !entities) return;
      const self = entities.find(function(e) { return e.isUser && e.id === meSelfId; });
      if (self) {
        meContent.querySelector('#ghl-me-score').textContent = self.achievementScore;
        _selfRoomIndex = self.index;
      }
    }

    function _getPktId(shortNameWanted, dir) {
      dir = dir || 'OUT';
      if (!window.PKT || !window.PKT[dir]) return null;
      for (const [id, name] of Object.entries(window.PKT[dir])) {
        if (window.shortName(name, dir) === shortNameWanted) return parseInt(id);
      }
      return null;
    }

    meContent.querySelector('#ghl-me-identity').addEventListener('click', function() {
      if (!meSelfId || !window.sendPacket) return;
      const id = _getPktId('GetExtendedProfile');
      if (id === null) return;
      window.sendPacket('OUT', id, '{i:' + meSelfId + '}{b:true}');
    });

    const _cachedMe = window.PacketStore && window.PacketStore.latestByName && window.PacketStore.latestByName.UserObject;
    if (_cachedMe && _cachedMe.parsed) renderMe(_cachedMe.parsed);
    const _cachedUsers = window.PacketStore && window.PacketStore.latestByName && window.PacketStore.latestByName.Users;
    if (_cachedUsers && _cachedUsers.parsed) renderMeScore(_cachedUsers.parsed.users);
    if (window.onPacket) {
      window.onPacket('UserObject', function(p) { if (p && p.parsed) renderMe(p.parsed); });
      window.onPacket('Users', function(p) { if (p && p.parsed) renderMeScore(p.parsed.users); });
    }

    // VIP status is tracked globally in ws.js (window.__ghk_isVip) so it's available
    // regardless of load order — just reflect it here.
    function renderVipBadge() {
      const badge = meContent.querySelector('#ghl-me-vip');
      if (!badge) return;
      badge.style.display = window.__ghk_isVip ? 'block' : 'none';
    }
    renderVipBadge();
    if (window.onPacket) window.onPacket('UserRights', function() { renderVipBadge(); });

    const proxyIcon = document.createElement('div');
    proxyIcon.className = 'ghl-rail-icon';
    proxyIcon.title = 'Proxy';
    proxyIcon.innerHTML = ICONS.proxy;
    proxyIcon.addEventListener('click', function() { setCategory('proxy'); });
    rail.appendChild(proxyIcon);
    railIconEls['proxy'] = proxyIcon;

    const proxyContent = document.createElement('div');
    proxyContent.className = 'ghl-content';
    proxyContent.innerHTML =
      '<div class="ghl-eyebrow">Gheloo</div>' +
      '<div class="ghl-heading" style="display:flex;align-items:center;gap:6px">Proxy<span id="ghl-proxy-version" style="font-size:11px;font-weight:600;color:#6b6d7a">' + (_installedVersion ? 'v' + _installedVersion : '') + '</span></div>' +
      '<div class="ghl-me-card ghl-proxy-card">' +
        '<div class="ghl-proxy-status"><span class="ghl-proxy-dot" id="ghl-proxy-dot"></span><span id="ghl-proxy-state">Disconnected</span></div>' +
        '<div>' +
          '<div class="ghl-proxy-url-lbl">WS URL</div>' +
          '<div class="ghl-proxy-url" id="ghl-proxy-url">—</div>' +
        '</div>' +
        '<div style="margin-top:8px">' +
          '<div class="ghl-proxy-url-lbl">IP</div>' +
          '<div class="ghl-proxy-url" id="ghl-proxy-ip" style="cursor:pointer" title="Klik om te tonen/verbergen">—</div>' +
        '</div>' +
        '<div style="margin-top:8px">' +
          '<div class="ghl-proxy-url-lbl">Land</div>' +
          '<div class="ghl-proxy-url" id="ghl-proxy-country">—</div>' +
        '</div>' +
      '</div>' +
      '<div class="ghl-me-card ghl-proxy-card" style="margin-top:10px">' +
        '<div class="ghl-mid-hdr">' +
          '<span class="ghl-proxy-url-lbl">Machine ID Spoofer</span>' +
          '<span class="ghl-cb" id="ghl-mid-toggle" role="checkbox" title="Send a fixed machine id derived from this account"></span>' +
        '</div>' +
        '<div class="ghl-proxy-url" id="ghl-mid-value">—</div>' +
      '</div>' +
      '<div class="ghl-me-card ghl-proxy-card" style="margin-top:10px">' +
        '<div class="ghl-proxy-url-lbl">Catalogus Scan</div>' +
        '<div class="ghl-proxy-url" id="ghl-proxy-catalog">—</div>' +
        '<div class="ghl-mid-hdr" style="margin-top:8px">' +
          '<span class="ghl-proxy-url-lbl">Automatisch scannen (1x per dag)</span>' +
          '<span class="ghl-cb" id="ghl-autoscan-toggle" role="checkbox" title="Zoekt zelf naar nieuwe meubels: 1x per uur kort en 1x per dag alles, door één Gheloo-gebruiker voor iedereen samen. Wacht als je in de shop bent of bouwt."></span>' +
        '</div>' +
        '<div id="ghl-proxy-scan-area" style="align-self:stretch"></div>' +
        '<div class="ghl-proxy-btn" id="ghl-proxy-export-btn" style="margin-top:6px">Export JSON</div>' +
      '</div>' +
      '<div class="ghl-me-card ghl-proxy-card" style="margin-top:10px">' +
        '<div class="ghl-proxy-url-lbl">Gheloo Hub</div>' +
        '<div class="ghl-proxy-btn" id="ghl-proxy-hub-btn" style="margin-top:10px">Open Hub</div>' +
      '</div>';
    panelEl.appendChild(proxyContent);
    contentEls['proxy'] = proxyContent;

    function renderProxyStatus(color, url) {
      const dot = proxyContent.querySelector('#ghl-proxy-dot');
      const state = proxyContent.querySelector('#ghl-proxy-state');
      dot.className = 'ghl-proxy-dot' + (color === 'green' || color === 'amber' ? ' ' + color : '');
      state.textContent = color === 'green' ? 'Connected' : color === 'amber' ? 'Connecting…' : 'Disconnected';
      if (url) proxyContent.querySelector('#ghl-proxy-url').textContent = url.replace(/^wss?:\/\//, '');
    }

    proxyContent.querySelector('#ghl-proxy-hub-btn').addEventListener('click', function() {
      window.open('https://hub.databin.uk/', '_blank');
    });


    function _renderMid() {
      const v = proxyContent.querySelector('#ghl-mid-value');
      const t = proxyContent.querySelector('#ghl-mid-toggle');
      if (!v) return;
      v.textContent = _midOn
        ? (_midAcct ? _midAccountId(_midAcct) : 'account not detected — passthrough')
        : (_midReal || '—');
      t.classList.toggle('on', _midOn);
      t.setAttribute('aria-checked', _midOn ? 'true' : 'false');
    }
    window.__ghl_midRender = _renderMid;
    proxyContent.querySelector('#ghl-mid-toggle').addEventListener('click', function() {
      _midSetOn(!_midOn);
      _renderMid();
    });
    _renderMid();

    // IP is a spoiler: masked to the first 3 characters by default, click to reveal, click
    // again to re-mask. Country code shows plainly next to it — only the IP itself is sensitive.
    let _proxyIp = null, _proxyIpRevealed = false;
    function _renderProxyIp() {
      const el = proxyContent.querySelector('#ghl-proxy-ip');
      if (!el) return;
      if (!_proxyIp) { el.textContent = '—'; return; }
      el.textContent = _proxyIpRevealed ? _proxyIp : (_proxyIp.slice(0, 3) + '•'.repeat(Math.max(0, _proxyIp.length - 3)));
    }
    proxyContent.querySelector('#ghl-proxy-ip').addEventListener('click', function() {
      if (!_proxyIp) return;
      _proxyIpRevealed = !_proxyIpRevealed;
      _renderProxyIp();
    });
    window.__ghk_later(function() { fetch('https://ipapi.co/json/').then(function(r) { return r.json(); }).then(function(data) {
      _proxyIp = data && data.ip ? data.ip : null;
      _renderProxyIp();
      const countryEl = proxyContent.querySelector('#ghl-proxy-country');
      if (countryEl) countryEl.textContent = (data && (data.country_code || data.country)) || 'Onbekend';
    }).catch(function() {
      const el = proxyContent.querySelector('#ghl-proxy-ip');
      if (el) el.textContent = 'Onbekend';
      const countryEl = proxyContent.querySelector('#ghl-proxy-country');
      if (countryEl) countryEl.textContent = 'Onbekend';
    }); });

    // Room Clone (extensions/room-clone.js) exposes catalog coverage + live scan
    // progress on window.__ghl_rc* so this tab can show it without importing the module.
    let _catalogMsgUntil = 0; // suppresses the 1s auto-refresh below while a one-off status
    // (export result, etc.) is being shown, so it doesn't get overwritten within a second.
    function renderCatalogCoverage() {
      if (Date.now() < _catalogMsgUntil) return;
      const el = proxyContent.querySelector('#ghl-proxy-catalog');
      if (!el) return;
      const scan = window.__ghl_rcScanStatus && window.__ghl_rcScanStatus();
      if (scan && scan.scanning) {
        el.textContent = (scan.paused ? 'Paused... ' : 'Scanning' + (scan.phase ? ' (' + scan.phase + ')' : '') + '... ') + scan.found + ' offer(s) found, ' + (scan.confirmed || 0) + ' page(s) confirmed, ' + scan.remaining + ' left';
        return;
      }
      const result = window.__ghl_rcCoverage && window.__ghl_rcCoverage();
      el.textContent = result ? (result.have + '/' + result.total + ' (' + result.pct.toFixed(1) + '%)') : 'no data yet';
    }

    // Scan Again -> red Pause (while running) -> splits into green Restart / red Stop
    // (once paused). Re-rendered on the same 1s tick as the coverage line so it also
    // flips back to "Scan Again" on its own once a scan finishes naturally.
    const scanArea = proxyContent.querySelector('#ghl-proxy-scan-area');
    let _lastScanAreaState = null;
    function renderScanArea() {
      const scan = window.__ghl_rcScanStatus && window.__ghl_rcScanStatus();
      const state = !scan || !scan.scanning ? 'idle' : (scan.paused ? 'paused' : 'scanning');
      if (state === _lastScanAreaState) return;
      _lastScanAreaState = state;
      if (state === 'idle') {
        // Quick = only the pages in the catalog index (~1 min, finds new furni + price changes);
        // Full = the 5500→0 walk that also finds pages hidden from the index.
        scanArea.innerHTML =
          '<div class="ghl-proxy-btn-row" style="margin-top:10px">' +
            '<div class="ghl-proxy-btn ghl-proxy-btn-success" data-scan-action="quick" title="Alle catalogus-pagina&#39;s uit de index opnieuw scannen: nieuwe meubels en prijswijzigingen (~1 min)">Quick Update</div>' +
            '<div class="ghl-proxy-btn" data-scan-action="start" title="Alle pagina-id&#39;s 5500→0 aflopen (ook verborgen pagina&#39;s)">Full Scan</div>' +
          '</div>';
      } else if (state === 'scanning') {
        scanArea.innerHTML = '<div class="ghl-proxy-btn ghl-proxy-btn-danger" data-scan-action="pause" style="margin-top:10px">Pause</div>';
      } else {
        scanArea.innerHTML =
          '<div class="ghl-proxy-btn-row">' +
            '<div class="ghl-proxy-btn ghl-proxy-btn-success" data-scan-action="restart">Restart</div>' +
            '<div class="ghl-proxy-btn ghl-proxy-btn-danger" data-scan-action="stop">Stop</div>' +
          '</div>';
      }
    }
    scanArea.addEventListener('click', function(e) {
      const btn = e.target.closest('[data-scan-action]');
      if (!btn) return;
      const action = btn.dataset.scanAction;
      if (action === 'quick' && window.__ghl_rcQuickScan) window.__ghl_rcQuickScan();
      else if (action === 'start' && window.__ghl_rcStartScan) window.__ghl_rcStartScan();
      else if (action === 'pause' && window.__ghl_rcPauseScan) window.__ghl_rcPauseScan();
      else if (action === 'restart' && window.__ghl_rcRestartScan) window.__ghl_rcRestartScan();
      else if (action === 'stop' && window.__ghl_rcStopScan) window.__ghl_rcStopScan();
      _lastScanAreaState = null; // force immediate re-render instead of waiting for the next 1s tick
      renderScanArea();
    });

    const autoScanToggle = proxyContent.querySelector('#ghl-autoscan-toggle');
    function renderAutoScan() {
      const on = !!(window.__ghl_rcAutoScanOn && window.__ghl_rcAutoScanOn());
      autoScanToggle.classList.toggle('on', on);
      autoScanToggle.setAttribute('aria-checked', on ? 'true' : 'false');
    }
    autoScanToggle.addEventListener('click', function() {
      if (window.__ghl_rcSetAutoScan) window.__ghl_rcSetAutoScan(!window.__ghl_rcAutoScanOn());
      renderAutoScan();
    });

    renderCatalogCoverage();
    renderScanArea();
    renderAutoScan();
    // Counting 30,000 furni takes ~20 ms: only while somebody looks at it
    setInterval(function() { if (!proxyContent.offsetParent) return; renderCatalogCoverage(); renderScanArea(); renderAutoScan(); }, 1000);
    proxyContent.querySelector('#ghl-proxy-export-btn').addEventListener('click', function() {
      const catalogEl = proxyContent.querySelector('#ghl-proxy-catalog');
      if (!window.__ghl_rcExportCatalog) { catalogEl.textContent = 'Export niet beschikbaar (Room Clone niet geladen).'; _catalogMsgUntil = Date.now() + 3000; return; }
      const result = window.__ghl_rcExportCatalog();
      catalogEl.textContent = result && result.ok
        ? 'Geopend in nieuw tabblad: ' + result.count + ' offer(s) — Ctrl+S om op te slaan.'
        : (result && result.blocked ? 'Popup geblokkeerd — sta pop-ups toe voor deze site.' : 'Niets te exporteren — scan de catalogus eerst.');
      _catalogMsgUntil = Date.now() + 3000;
    });

    const spacer = document.createElement('div');
    spacer.className = 'ghl-rail-spacer';
    rail.appendChild(spacer);

    function setCategory(id) {
      activeCategory = id;
      Object.keys(railIconEls).forEach(function(k) {
        railIconEls[k].classList.toggle('active', k === id);
        contentEls[k].classList.toggle('active', k === id);
      });
      _placeEditUi();
      if (pendingBar.isConnected) _showPending(true);
    }

    // ── Edit mode: drag tools anywhere (other place, folder or category), own folders, hide ──
    // Saved per browser: { lists: {listKey: [rowId]}, folders: {folderId: title}, rail: [catId] }.
    // Tools that are not in a saved layout (added by a later version) stay in their default list.
    const LAYOUT_KEY = '__ghk_menu_layout';
    const HIDDEN = '__hidden';
    let _editing = false;

    const hiddenBox = document.createElement('div');
    const hiddenLabel = document.createElement('div');
    hiddenLabel.className = 'ghl-section-label';
    hiddenLabel.textContent = 'Verborgen = uit';
    hiddenBox.appendChild(hiddenLabel);
    _makeList(HIDDEN, hiddenBox);
    _hiddenByDefault.forEach(function(id) { _lists[HIDDEN].appendChild(_items[id]); });

    const editBar = document.createElement('div');
    editBar.innerHTML =
      '<div class="ghl-editbar">' +
        '<div class="ghl-proxy-btn" data-bar="folder">+ Map</div>' +
        '<div class="ghl-proxy-btn" data-bar="layouts">Layouts</div>' +
        '<div class="ghl-proxy-btn ghl-proxy-btn-danger" data-bar="reset">Standaard</div>' +
        '<div class="ghl-proxy-btn ghl-proxy-btn-success" data-bar="done">Klaar</div>' +
      '</div>' +
      '<div class="ghl-edit-hint">Sleep een rij naar zijn plek. Andere categorie: hou hem even boven het icoon links. Verborgen = helemaal uit.</div>' +
      '<div class="ghl-layouts" hidden>' +
        '<div class="ghl-lay-list"></div>' +
        '<div class="ghl-section-label">Online, op elke pc</div><div class="ghl-lay-online"></div>' +
        '<div class="ghl-lay-line"><input class="ghl-title-input" data-lay="name" maxlength="30" placeholder="Naam voor deze indeling"><div class="ghl-proxy-btn ghl-proxy-btn-success" data-bar="keep">Bewaren</div></div>' +
        '<div class="ghl-lay-line"><input class="ghl-title-input" data-lay="code" placeholder="Link van een andere pc plakken"><div class="ghl-proxy-btn" data-bar="take">Toevoegen</div></div>' +
        '<div class="ghl-lay-line"><div class="ghl-proxy-btn ghl-proxy-btn-danger" data-bar="none" title="Daarna zet je met Toon terug wat je nodig hebt">Alles verbergen</div></div>' +
        '<div class="ghl-edit-hint ghl-lay-note"></div>' +
      '</div>';

    // What was hidden or put back since the page loaded only counts after a refresh
    const pendingBar = document.createElement('div');
    pendingBar.className = 'ghl-pending';
    pendingBar.innerHTML = '<span>Wat je verborg of terugzette geldt na verversen</span><div class="ghl-proxy-btn ghl-proxy-btn-success">Ververs hotel</div>';
    pendingBar.lastChild.addEventListener('click', function() { location.reload(); });
    function _showPending(force) {
      const changed = Object.keys(_items).some(function(id) {
        return !_isFolder(_items[id]) && window.__ghk_layouts.nodig.indexOf(id) < 0 && (_items[id].parentNode === _lists[HIDDEN]) !== _uit(id);
      });
      if (!changed && !force) { pendingBar.remove(); return; }
      const heading = contentEls[activeCategory].querySelector('.ghl-heading');
      if (heading) heading.insertAdjacentElement('afterend', pendingBar);
    }
    function _needRefresh() { _showPending(true); contentEls[activeCategory].scrollTop = 0; }

    // Layouts: arrangements with a name, also from and for another computer (core/uit.js)
    const L = window.__ghk_layouts, layBox = editBar.querySelector('.ghl-layouts');
    function _layNote(t) { layBox.querySelector('.ghl-lay-note').textContent = t || 'Link = zelfde indeling op een andere pc: open hem daar in de adresbalk, dan start het hotel meteen zo.'; }
    function _drawLayouts() {
      const list = layBox.querySelector('.ghl-lay-list');
      list.textContent = '';
      L.all().forEach(function(x) {
        const line = document.createElement('div');
        line.className = 'ghl-lay-line';
        line.dataset.name = x.name;
        line.innerHTML = '<span></span><div class="ghl-ctl" data-bar="use" title="Deze indeling gebruiken en het hotel verversen">Laden</div><div class="ghl-ctl" data-bar="link" title="Link kopiëren voor een andere pc">Link</div><div class="ghl-ctl" data-bar="put" title="In de online lijst zetten: op elke pc te laden, iedereen met Gheloo ziet hem">Online</div><div class="ghl-ctl" data-bar="drop" title="Weggooien">&times;</div>';
        line.firstChild.textContent = x.name;
        list.appendChild(line);
      });
      _layNote();
    }
    let _online = [];
    function _drawOnline() {
      const list = layBox.querySelector('.ghl-lay-online');
      list.textContent = 'Lijst laden…';
      return L.online.list().then(function(a) {
        _online = a;
        list.textContent = a.length ? '' : 'Nog niets. Zet er een met Online.';
        a.forEach(function(x) {
          const line = document.createElement('div');
          line.className = 'ghl-lay-line';
          line.dataset.online = x.name;
          line.innerHTML = '<span></span><div class="ghl-ctl" data-bar="use" title="Deze indeling gebruiken en het hotel verversen">Laden</div><div class="ghl-ctl" data-bar="off" title="Uit de online lijst halen (kan alleen de browser die hem erin zette)">&times;</div>';
          line.firstChild.textContent = x.name;
          list.appendChild(line);
        });
      }).catch(function(e) { _online = []; list.textContent = 'Online lijst laadt niet (' + e.message + ').'; });
    }
    // The hotel's own hotkeys must not see what is typed here
    layBox.querySelectorAll('input').forEach(function(i) { ['keydown', 'keyup', 'keypress'].forEach(function(t) { i.addEventListener(t, function(e) {
      e.stopPropagation();
      if (t === 'keydown' && e.key === 'Enter') i.nextElementSibling.click();
    }); }); });
    function _layoutClick(what, btn) {
      const line = btn.closest('[data-name],[data-online]'), far = !!line && 'online' in line.dataset, name = line && (far ? line.dataset.online : line.dataset.name);
      const one = name && (far ? _online : L.all()).find(function(x) { return x.name === name; });
      if (what === 'layouts') { layBox.hidden = !layBox.hidden; _drawLayouts(); if (!layBox.hidden) _drawOnline(); }
      if (what === 'keep') {
        const input = layBox.querySelector('[data-lay="name"]'), n = input.value.trim();
        if (!n) { _layNote('Geef eerst een naam.'); input.focus(); return; }
        const there = L.all().some(function(x) { return x.name === n; });
        try { L.keep(n, _readLayout()); } catch (_) { _layNote('Bewaren lukt niet: de opslag van de browser is vol.'); return; }
        input.value = '';
        _drawLayouts();
        _layNote('"' + n + '" ' + (there ? 'vervangen.' : 'bewaard.'));
      }
      if (what === 'take') {
        const input = layBox.querySelector('[data-lay="code"]'), got = L.unpack(input.value);
        if (!got) { _layNote('Dit is geen link van een layout.'); return; }
        let n = got.name;
        for (let i = 2; L.all().some(function(x) { return x.name === n; }); i++) n = got.name.slice(0, 26) + ' ' + i;
        try { L.keep(n, got.layout); } catch (_) { _layNote('Bewaren lukt niet: de opslag van de browser is vol.'); return; }
        input.value = '';
        _drawLayouts();
        _layNote('"' + n + '" toegevoegd. Klik op Laden om hem te gebruiken.');
      }
      if (what === 'none') {
        Object.keys(_items).forEach(function(id) { if (!_isFolder(_items[id]) && id !== 'inlog_overzicht') _lists[HIDDEN].appendChild(_items[id]); }); // that one saves data: no room at the start
        _saveLayout();
        _layNote('Alles staat onder Verborgen. Zet met Toon terug wat je nodig hebt, bewaar het en ververs.');
      }
      if (what === 'use' && one) {
        try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(one.layout)); } catch (_) { _layNote('Laden lukt niet: de opslag van de browser is vol.'); return; }
        location.reload();
      }
      if (what === 'put' && one) {
        _layNote('Bezig…');
        L.online.put(one.name, one.layout).then(function(r) {
          if (r !== 'ok') { _layNote(r === 'vol' ? 'De online lijst is vol.' : 'Online staat al een "' + one.name + '" van een andere browser. Bewaar hem onder een andere naam.'); return; }
          _drawOnline();
          _layNote('"' + one.name + '" staat online. Op een andere pc: Layouts openen en Laden.');
        }).catch(function(e) { _layNote('Online zetten lukt niet (' + e.message + ').'); });
      }
      if (what === 'off' && one) {
        if (btn.textContent !== 'Zeker?') { btn.textContent = 'Zeker?'; setTimeout(function() { btn.textContent = '×'; }, 3000); return; }
        L.online.drop(one.name).then(function(ok) { if (ok) _drawOnline(); _layNote(ok ? '"' + one.name + '" is niet meer online.' : 'Dat kan alleen in de browser die hem online zette.'); })
          .catch(function(e) { _layNote('Weghalen lukt niet (' + e.message + ').'); });
      }
      if (what === 'link' && one) {
        const link = L.link(one.name, one.layout), box = layBox.querySelector('[data-lay="code"]');
        const byHand = function() { box.value = link; box.select(); _layNote('Kopiëren mocht niet van de browser: druk op Ctrl+C.'); };
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(function() { _layNote('Link van "' + one.name + '" gekopieerd. Plak hem op de andere pc in de adresbalk of hieronder.'); }, byHand); else byHand();
      }
      if (what === 'drop' && one) {
        if (btn.textContent !== 'Zeker?') { btn.textContent = 'Zeker?'; setTimeout(function() { btn.textContent = '×'; }, 3000); return; }
        L.drop(one.name);
        _drawLayouts();
      }
    }

    const editIcon = document.createElement('div');
    editIcon.className = 'ghl-rail-icon';
    editIcon.title = 'Menu indelen';
    editIcon.innerHTML = ICONS.edit;
    editIcon.addEventListener('click', function() { _setEditing(!_editing); });
    rail.appendChild(editIcon);

    function _titleEl(id) { return _items[id].querySelector('.ghl-row-title'); }
    function _isFolder(item) { return item.classList.contains('folder'); }
    function _ids(list) { return Array.from(list.children).map(function(el) { return el.dataset.id; }); }
    function _catIcons() { return Array.from(rail.querySelectorAll('.ghl-rail-icon[data-cat]')); }

    // Labels, folder descriptions and buttons follow from where everything is now.
    function _refreshMenu() {
      Object.keys(_lists).forEach(function(key) {
        const list = _lists[key];
        if (list.__label) list.__label.classList.toggle('empty', !list.children.length);
        if (_items[key]) _items[key].classList.toggle('leeg', !list.children.length);
        if (_items[key]) _items[key].querySelector('.ghl-row-subtitle').textContent =
          _ids(list).map(function(id) { return _titleEl(id).textContent; }).join(', ') || 'Lege map';
      });
      Object.keys(_items).forEach(function(id) {
        const b = _items[id].querySelector(':scope > .ghl-row [data-act="hide"]');
        if (!b) return;
        const hidden = _items[id].parentNode === _lists[HIDDEN];
        b.textContent = hidden ? 'Toon' : 'Verberg';
        b.title = hidden ? 'Weer aanzetten, terug op zijn gewone plek' : 'Uit het menu halen en uitzetten';
      });
    }

    function _readLayout() {
      const out = { v: 4, lists: {}, folders: {}, rail: _catIcons().map(function(i) { return i.dataset.cat; }) };
      Object.keys(_lists).forEach(function(key) {
        out.lists[key] = _ids(_lists[key]);
        if (_items[key]) out.folders[key] = _titleEl(key).textContent;
      });
      return out;
    }
    function _saveLayout() {
      _refreshMenu();
      try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(_readLayout())); } catch (_) {}
      _showPending();
    }

    function _addFolder(id, title, list) {
      _buildRow({ id: id, folder: true, title: title, subtitle: '', icon: ICONS.folder, rows: [] }, list);
      return _items[id];
    }

    function _applyLayout(layout) {
      const lists = layout.lists || {}, folders = layout.folders || {};
      Object.keys(folders).forEach(function(id) {
        if (!_items[id] && /^map_/.test(id)) _addFolder(id, String(folders[id]), _lists[HIDDEN]);
        if (_items[id] && _isFolder(_items[id])) _titleEl(id).textContent = String(folders[id]);
      });
      const placed = {};
      Object.keys(lists).forEach(function(key) {
        const list = _lists[key];
        if (!list || !Array.isArray(lists[key])) return;
        lists[key].forEach(function(id) {
          const item = _items[id];
          if (!item || placed[id] || (_isFolder(item) && _items[key])) return; // no folder in a folder
          placed[id] = true;
          list.appendChild(item);
        });
      });
      // Not in the saved layout: keep the list it is in, below the arranged ones
      Object.keys(_items).forEach(function(id) { if (!placed[id]) _items[id].parentNode.appendChild(_items[id]); });
      // Own folders that this layout doesn't have
      Object.keys(_items).forEach(function(id) { if (/^map_/.test(id) && !(id in folders)) _dropFolder(id); });
      (layout.rail || []).forEach(function(c) { if (contentEls[c] && railIconEls[c].dataset.cat) rail.insertBefore(railIconEls[c], meIcon); });
      _refreshMenu();
    }

    // Takes a folder away; what is in it stays, in the folder's place. A built-in folder goes to
    // the hidden list (so "Toon"-ing or dragging it back is possible), an own one is gone.
    function _dropFolder(id) {
      const item = _items[id], list = _lists[id];
      while (list.firstChild) item.parentNode.insertBefore(list.firstChild, item);
      if (/^map_/.test(id)) {
        item.remove();
        delete _items[id]; delete _lists[id]; delete rowEls[id];
      } else _lists[HIDDEN].appendChild(item);
    }

    function _categoryOf(id) {
      const item = _items[id];
      return Object.keys(contentEls).find(function(c) { return item && contentEls[c].contains(item); }) || null;
    }
    // Opens the category (and folder) a row is in now, wherever it was moved to
    function _showRow(id) {
      const cat = _categoryOf(id);
      if (!cat) return;
      const folder = _items[id].parentNode.closest('.ghl-item');
      if (folder) folder.__setFolder(true);
      setCategory(cat);
    }

    // Where a hidden tool goes back to: its usual place, or else the open category
    function _homeOf(id) {
      const key = Object.keys(_defaultLayout.lists).find(function(k) { return k !== HIDDEN && _defaultLayout.lists[k].indexOf(id) >= 0; });
      return _lists[key] || _firstList(activeCategory);
    }
    function _firstList(cat) { return _lists[cat + ':0'] || _lists[CATEGORIES[0].id + ':0']; }

    // The bar and the hidden tools show up in whichever category is open
    function _placeEditUi() {
      const content = contentEls[activeCategory];
      if (_editing && _lists[activeCategory + ':0']) {
        content.querySelector('.ghl-heading').insertAdjacentElement('afterend', editBar);
        content.appendChild(hiddenBox);
      } else { editBar.remove(); hiddenBox.remove(); }
    }
    function _setEditing(on) {
      if (_editing === on) return;
      _editing = on;
      panelEl.classList.toggle('editing', on);
      editIcon.classList.toggle('active', on);
      if (on && !_lists[activeCategory + ':0']) setCategory(CATEGORIES[0].id); else _placeEditUi();
      // The panel gets taller: keep it on the screen when it was dragged down
      const r = panelEl.getBoundingClientRect();
      if (on && r.bottom > window.innerHeight && !/translate/.test(getComputedStyle(panelEl).transform) && panelEl.style.top)
        panelEl.style.top = Math.max(20, r.top - (r.bottom - window.innerHeight) - 20) + 'px';
    }

    function _rename(id) {
      const el = _titleEl(id), old = el.textContent;
      const input = document.createElement('input');
      input.className = 'ghl-title-input';
      input.maxLength = 30;
      input.value = old;
      el.textContent = '';
      el.appendChild(input);
      let done = false;
      const finish = function(keep) {
        if (done) return;
        done = true;
        el.textContent = (keep && input.value.trim()) || old;
        _saveLayout();
      };
      // The hotel's own hotkeys must not see what is typed here
      ['keydown', 'keyup', 'keypress'].forEach(function(t) { input.addEventListener(t, function(e) {
        e.stopPropagation();
        if (t === 'keydown' && e.key === 'Enter') finish(true);
        if (t === 'keydown' && e.key === 'Escape') finish(false);
      }); });
      input.addEventListener('blur', function() { finish(true); });
      input.focus();
      input.select();
    }

    let _resetArmed = 0;
    editBar.addEventListener('click', function(e) {
      const btn = e.target.closest('[data-bar]');
      if (!btn) return;
      _layoutClick(btn.dataset.bar, btn);
      if (btn.dataset.bar === 'done') _setEditing(false);
      if (btn.dataset.bar === 'folder') {
        const id = 'map_' + Date.now().toString(36);
        const list = _firstList(activeCategory);
        list.insertBefore(_addFolder(id, 'Nieuwe map', list), list.firstChild);
        _items[id].__setFolder(true);
        _saveLayout();
        _rename(id);
      }
      if (btn.dataset.bar === 'reset') { // second click within 3 s confirms
        if (Date.now() - _resetArmed > 3000) {
          _resetArmed = Date.now();
          btn.textContent = 'Zeker?';
          setTimeout(function() { btn.textContent = 'Standaard'; }, 3000);
          return;
        }
        _resetArmed = 0;
        btn.textContent = 'Standaard';
        _applyLayout(_defaultLayout);
        try { localStorage.removeItem(LAYOUT_KEY); } catch (_) {}
        _showPending();
      }
    });

    // While editing a click never starts a tool: only the small buttons and folders react.
    let _dragged = false;
    panelEl.addEventListener('click', function(e) {
      if (!_editing) return;
      if (_dragged) { _dragged = false; e.stopPropagation(); return; }
      const item = e.target.closest('.ghl-item');
      if (!item) return;
      if (e.target.closest('input')) { e.stopPropagation(); return; }
      const ctl = e.target.closest('.ghl-ctl');
      if (!ctl) { if (!_isFolder(item)) e.stopPropagation(); return; }
      e.stopPropagation();
      const id = item.dataset.id;
      if (ctl.dataset.act === 'rename') { _rename(id); return; }
      if (ctl.dataset.act === 'unfolder') _dropFolder(id);
      if (ctl.dataset.act === 'hide') (item.parentNode === _lists[HIDDEN] ? _homeOf(id) : _lists[HIDDEN]).appendChild(item);
      _saveLayout();
    }, true);

    // A closed folder opens after holding a row on it for a moment, so rows can be dragged past it
    let _into = null, _intoTimer = 0;
    function _aimAtFolder(folder, item) {
      if (folder === _into) return;
      clearTimeout(_intoTimer);
      if (_into) _into.classList.remove('drop-into');
      _into = folder;
      if (!folder) return;
      folder.classList.add('drop-into');
      _intoTimer = setTimeout(function() { _dropIntoFolder(item); }, 450);
    }
    function _dropIntoFolder(item) {
      const folder = _into;
      _aimAtFolder(null);
      if (!folder) return;
      folder.__setFolder(true);
      _lists[folder.dataset.id].appendChild(item);
    }

    function _dragItemTo(item, x, y) {
      const over = root.elementFromPoint(x, y);
      const target = over && over.closest('.ghl-item');
      if (!target || target !== _into) _aimAtFolder(null);
      if (!over) return;
      if (target && target !== item && !item.contains(target)) {
        const r = target.querySelector('.ghl-row').getBoundingClientRect(), part = (y - r.top) / r.height;
        if (_isFolder(target) && !_isFolder(item)) {
          // Middle of a folder row = into the folder; its edges = next to it
          const kids = _lists[target.dataset.id];
          if (part > 0.25 && part < 0.75) {
            if (!_openFolders[target.dataset.id]) _aimAtFolder(target, item);
            else if (kids.firstChild !== item) kids.insertBefore(item, kids.firstChild);
            return;
          }
          _aimAtFolder(null);
          if (part > 1) return; // over the open folder's own edge
        }
        // A folder can't go in a folder: aim at the folder that holds the row instead
        const outer = _isFolder(item) && target.parentNode.closest('.ghl-item');
        const ref = outer || target;
        const box = outer ? outer.getBoundingClientRect() : r;
        const before = y < box.top + box.height / 2;
        const next = before ? ref : ref.nextSibling;
        if (next !== item && !(before && ref.previousSibling === item)) ref.parentNode.insertBefore(item, next);
        return;
      }
      const list = over.closest('.ghl-list');
      if (list && !list.contains(item) && !item.contains(list) && !(_isFolder(item) && _items[list.dataset.list])) list.appendChild(item);
    }

    panelEl.addEventListener('pointerdown', function(e) {
      _dragged = false;
      if (!_editing || e.button !== 0 || e.target.closest('.ghl-ctl,input')) return;
      const icon = e.target.closest('.ghl-rail-icon[data-cat]');
      const item = icon ? null : e.target.closest('.ghl-item');
      if (!icon && !item) return;
      const el = icon || item, x0 = e.clientX, y0 = e.clientY;
      let on = false, hoverCat = null, hoverTimer = 0, scroll = 0, px = x0, py = y0;
      const scroller = setInterval(function() {
        if (on && item && scroll) { contentEls[activeCategory].scrollTop += scroll; _dragItemTo(item, px, py); }
      }, 30);
      const move = function(ev) {
        px = ev.clientX; py = ev.clientY;
        if (!on) {
          if (Math.hypot(px - x0, py - y0) < 5) return;
          on = _dragged = true;
          el.classList.add('dragging');
        }
        ev.preventDefault();
        const over = root.elementFromPoint(px, py), overIcon = over && over.closest('.ghl-rail-icon[data-cat]');
        if (icon) {
          if (!overIcon || overIcon === icon) return;
          const r = overIcon.getBoundingClientRect();
          rail.insertBefore(icon, py < r.top + r.height / 2 ? overIcon : overIcon.nextSibling);
          return;
        }
        const cat = overIcon ? overIcon.dataset.cat : null;
        if (cat !== hoverCat) {
          clearTimeout(hoverTimer);
          hoverCat = cat;
          if (cat && cat !== activeCategory) hoverTimer = setTimeout(function() { setCategory(cat); }, 300);
        }
        const c = contentEls[activeCategory].getBoundingClientRect();
        scroll = cat ? 0 : py < c.top + 30 ? -10 : py > c.bottom - 30 ? 10 : 0;
        if (cat) _aimAtFolder(null); else _dragItemTo(item, px, py);
      };
      const up = function(ev) {
        clearInterval(scroller);
        clearTimeout(hoverTimer);
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', up, true);
        window.removeEventListener('pointercancel', up, true);
        el.classList.remove('dragging');
        if (!on) return;
        if (ev.type === 'pointerup') _dropIntoFolder(item); else _aimAtFolder(null);
        // Dropped on a category icon: last in that category
        if (item && hoverCat && ev.type === 'pointerup' && !contentEls[hoverCat].contains(item)) {
          _firstList(hoverCat).appendChild(item);
          setCategory(hoverCat);
        }
        _saveLayout();
        setTimeout(function() { _dragged = false; }, 0); // no click follows a drop on another element
      };
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', up, true);
      window.addEventListener('pointercancel', up, true);
    });

    // The arrangement everybody starts with: the owner's own menu (2026-12-27). Tools that are not in it stay where CATEGORIES has them.
    const START_LAYOUT = {
      lists: {
        'scripting:0': ['pktsender', 'pktlogger', 'pktmanipulator', 'pktdatabase', 'verborgendata', 'macros', 'roominspector'],
        'games:0': ['klikvlak', 'rollertijd', 'overleefhuis', 'basicgames', 'othergames', 'biljard', 'livelog'],
        'basicgames': ['colorparty', 'bingo', 'stoelendans', 'meteoriet', 'nervousgame', 'glowball', 'lmsbot'],
        'othergames': ['munten', 'guitarhero', 'firerush', 'jason', 'pionnen', 'banzai'],
        'rooms:0': ['furnihider', 'buildmode', 'roomclone', 'roomtools'],
        'roomtools': ['wallaligner', 'pixelart', 'photooverlay'],
        'fun:0': ['userdatabase', 'auraeffecten', 'iedereenlook', 'mimic', 'outfitrandomizer', 'duwtrek', 'walksync', 'ruillog'],
        'exploits:0': ['pktracetest', 'photolibrary', 'ltdsniper'],
        'userext:0': ['uhub'],
        'interaction:0': ['antispin', 'avatarcompass', 'xmouse', 'klikeffect'],
        'interaction:1': ['map_chat'],
        'interaction:2': ['map_commands'],
        'settings:0': ['opname', 'voorkeuren'],
        'settings:1': ['shopplus', 'looks', 'datalog'],
        'settings:2': ['set_meters', 'set_hotel', 'set_extra'],
        'set_hotel': ['kleuren', 'marktplaatsscannersettings', 'roomhistoryicon', 'trails', 'spotify', 'inlog_welkom', 'inlog_overzicht', 'aarde'],
        'set_meters': ['fps', 'ping'],
        'set_extra': ['sneltoetsen', 'verborgen', 'rightclick'],
        '__hidden': window.__ghk_layouts.start,
        'map_commands': ['steal', 'rejoin'],
        'map_chat': ['mutechat', 'hidetyping']
      },
      folders: {'basicgames': 'Basic Games', 'othergames': 'Other Games', 'roomtools': 'Room Tools', 'set_hotel': 'Vensters en kamer', 'set_meters': 'FPS en ping', 'set_extra': 'Geavanceerd', 'map_commands': 'Commands', 'map_chat': 'Chat'},
      rail: ['scripting', 'games', 'rooms', 'fun', 'exploits', 'userext', 'interaction', 'settings']
    };
    _applyLayout(START_LAYOUT);
    const _defaultLayout = _readLayout();
    function _loadLayout() {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null'); } catch (_) {}
      // Before v2 the Settings page had other sections: its own tools take their new place there,
      // tools that were moved somewhere else (or into Settings) stay where they were put.
      if (saved && typeof saved === 'object' && saved.lists && !saved.v) {
        const own = {};
        Object.keys(_defaultLayout.lists).forEach(function(k) {
          if (k.indexOf('settings:') === 0 || k.indexOf('set_') === 0) _defaultLayout.lists[k].forEach(function(id) { own[id] = true; });
        });
        Object.keys(saved.lists).forEach(function(k) {
          if (k.indexOf('settings:') === 0 && Array.isArray(saved.lists[k])) saved.lists[k] = saved.lists[k].filter(function(id) { return !own[id]; });
        });
      }
      // Before v3 Klikeffect was in Settings; now it is in Interaction
      if (saved && typeof saved === 'object' && saved.lists && !(saved.v > 2)) Object.keys(saved.lists).forEach(function(k) {
        if (/^set(tings:|_)/.test(k) && Array.isArray(saved.lists[k])) saved.lists[k] = saved.lists[k].filter(function(id) { return id !== 'klikeffect'; });
      });
      // Before v4 'Aan en uit' was the second part of Settings; the tools that work by themselves came in between
      if (saved && typeof saved === 'object' && saved.lists && !(saved.v > 3) && Array.isArray(saved.lists['settings:1'])) {
        saved.lists['settings:2'] = saved.lists['settings:1'];
        delete saved.lists['settings:1'];
      }
      _applyLayout(saved && typeof saved === 'object' ? saved : _defaultLayout);
    }
    _loadLayout();
    // No shortcuts to what is off
    window.__ghk_tools = (window.__ghk_tools || []).filter(function(t) {
      const item = rowEls[t.id] && rowEls[t.id].row.closest('.ghl-item');
      return !_uit(item ? item.dataset.id : t.id);
    });
    // Rearranged in another hotel tab of this browser
    window.addEventListener('storage', function(e) { if (e.key === LAYOUT_KEY && !_editing) { _loadLayout(); _showPending(); } });

    setCategory(activeCategory);

    function setOpen(open) {
      if (!open) _setEditing(false);
      panelEl.classList.toggle('open', open);
      if (open && window.__ghk_bringToFront) window.__ghk_bringToFront(panelEl);
    }

    panelEl.addEventListener('mousedown', function() {
      if (window.__ghk_bringToFront) window.__ghk_bringToFront(panelEl);
    });

    let dragging = false, dragOx = 0, dragOy = 0;
    rail.addEventListener('mousedown', function(e) {
      if (e.target.closest('.ghl-rail-icon')) return;
      const r = panelEl.getBoundingClientRect();
      panelEl.style.left = r.left + 'px';
      panelEl.style.top = r.top + 'px';
      panelEl.style.transform = 'none';
      dragging = true;
      dragOx = e.clientX - r.left;
      dragOy = e.clientY - r.top;
    });
    document.addEventListener('mousemove', function(e) {
      if (!dragging) return;
      panelEl.style.left = (e.clientX - dragOx) + 'px';
      panelEl.style.top = (e.clientY - dragOy) + 'px';
    });
    document.addEventListener('mouseup', function() { dragging = false; });

    const hubClose = document.createElement('div');
    hubClose.className = 'ghl-hub-close';
    hubClose.innerHTML = '&times;';
    hubClose.title = 'Close';
    hubClose.addEventListener('click', function(e) { e.stopPropagation(); setOpen(false); });
    panelEl.appendChild(hubClose);

    window.Gheloo = {
      open: function() { setOpen(true); },
      close: function() { setOpen(false); },
      toggle: function() { setOpen(!panelEl.classList.contains('open')); },
      showCategory: function(id) { if (railIconEls[id]) setCategory(id); },
      showRow: _showRow,
      setBadge: function(rowId, value) {
        const r = rowEls[rowId];
        if (!r) return;
        if (value) { r.badge.textContent = value; r.badge.classList.add('show'); }
        else { r.badge.classList.remove('show'); }
      },
      setTitle: function(rowId, text) { const r = rowEls[rowId]; if (r) r.row.title = text; },
      setActive: function(rowId, active) {
        const r = rowEls[rowId];
        if (!r) return;
        r.row.classList.toggle('active', !!active);
      },
      setStatus: function(color, url) {
        renderProxyStatus(color, url);
      },
    };

    if (window._ws && window._ws.readyState === 1) window.Gheloo.setStatus('green', window._ws.url);
    else if (window._ws_worker_url) window.Gheloo.setStatus('green', window._ws_worker_url);

    const fpsDropdown = document.createElement('div');
    fpsDropdown.className = 'ghl-fps-dropdown';
    fpsDropdown.innerHTML = FPS_CAP_OPTIONS.map(function(fps) {
      const label = fps ? fps + ' FPS' : 'Unlimited';
      return '<div class="ghl-fps-opt' + (fps === _fpsCap ? ' active' : '') + '" data-fps="' + fps + '">' + label + '</div>';
    }).join('');
    rowEls['fps'].row.insertAdjacentElement('afterend', fpsDropdown);

    if (window.__ghk_setFpsCap) window.__ghk_setFpsCap(_fpsCap);
    if (_fpsOverlayOn) {
      fpsOverlay.classList.add('show');
      window.Gheloo.setActive('fps', true);
    }
    window.__ghk_fpsOverlayOn = _fpsOverlayOn;
    if (window.__ghk_updatePillsWrapPos) window.__ghk_updatePillsWrapPos();
    _updateFpsSubtitle();

    fpsDropdown.querySelectorAll('.ghl-fps-opt').forEach(function(opt) {
      opt.addEventListener('click', function(e) {
        e.stopPropagation();
        const fps = parseInt(opt.dataset.fps, 10);
        if (window.__ghk_setFpsCap) window.__ghk_setFpsCap(fps);
        fpsDropdown.querySelectorAll('.ghl-fps-opt').forEach(function(o) { o.classList.toggle('active', o === opt); });
        fpsDropdown.classList.remove('open');
        _fpsCap = fps;
        _fpsCapLabel = fps ? fps + ' FPS' : 'Unlimited';
        _updateFpsSubtitle();
        _saveFpsSettings();
      });
    });

    rowEls['fps'].badge.style.cursor = 'pointer';
    rowEls['fps'].badge.addEventListener('click', function(e) {
      e.stopPropagation();
      fpsDropdown.classList.toggle('open');
    });

    document.addEventListener('click', function(e) {
      if (!fpsDropdown.classList.contains('open')) return;
      if (e.composedPath().includes(rowEls['fps'].badge) || e.composedPath().includes(fpsDropdown)) return;
      fpsDropdown.classList.remove('open');
    });

    const pingDropdown = document.createElement('div');
    pingDropdown.className = 'ghl-fps-dropdown';
    pingDropdown.innerHTML = PING_INTERVAL_OPTIONS.map(function(ms) {
      return '<div class="ghl-fps-opt' + (ms === _pingIntervalMs ? ' active' : '') + '" data-interval="' + ms + '">' + ms + 'ms</div>';
    }).join('');
    rowEls['ping'].row.insertAdjacentElement('afterend', pingDropdown);

    window.__ghk_pingEnabled = _pingOn;
    window.__ghk_pingIntervalMs = _pingIntervalMs;
    window.__ghk_pingOverlayOn = _pingOn;
    if (_pingOn) {
      pingOverlay.classList.add('show');
      window.Gheloo.setActive('ping', true);
    }
    if (window.__ghk_updatePillsWrapPos) window.__ghk_updatePillsWrapPos();
    _updatePingSubtitle();

    function _applyPingInterval(ms, save) {
      window.__ghk_pingIntervalMs = ms;
      pingDropdown.querySelectorAll('.ghl-fps-opt').forEach(function(o) { o.classList.toggle('active', parseInt(o.dataset.interval, 10) === ms); });
      _pingIntervalMs = ms;
      _pingIntervalLabel = ms + 'ms';
      _updatePingSubtitle();
      if (save) _savePingSettings();
    }
    pingDropdown.querySelectorAll('.ghl-fps-opt').forEach(function(opt) {
      opt.addEventListener('click', function(e) {
        e.stopPropagation();
        pingDropdown.classList.remove('open');
        _applyPingInterval(parseInt(opt.dataset.interval, 10), true);
      });
    });
    // Every account tab shares this localStorage key, so an interval picked in one tab lands
    // here in all the others ('storage' only fires in the tabs that did NOT write it). Same
    // interval everywhere is what lets multitab.js fire every tab's probe on the same slot.
    // Only the interval follows along — on/off stays per tab.
    window.addEventListener('storage', function(e) {
      if (e.key !== PING_STORAGE_KEY || !e.newValue) return;
      try {
        const v = JSON.parse(e.newValue);
        if (typeof v.interval === 'number' && v.interval !== _pingIntervalMs) _applyPingInterval(v.interval, false);
      } catch(_) {}
    });

    rowEls['ping'].badge.style.cursor = 'pointer';
    rowEls['ping'].badge.addEventListener('click', function(e) {
      e.stopPropagation();
      pingDropdown.classList.toggle('open');
    });

    document.addEventListener('click', function(e) {
      if (!pingDropdown.classList.contains('open')) return;
      if (e.composedPath().includes(rowEls['ping'].badge) || e.composedPath().includes(pingDropdown)) return;
      pingDropdown.classList.remove('open');
    });

    // Live ms readout on the row's badge and the top-left overlay chip — window.onLatency
    // is multitab.js's push-update hook, fires null when Ping toggles off.
    if (window.onLatency) {
      window.onLatency(function(ms) {
        // ms carries 0.01ms precision now (see multitab.js) — round for display only, the
        // decimals stay live on window.__ghk_rtt for anything that needs them (marktplaats.js).
        const rounded = ms != null ? Math.round(ms) : null;
        window.Gheloo.setBadge('ping', rounded != null ? rounded + 'ms' : '');
        if (!window.__ghk_pingFrozen) pingOverlay.textContent = (rounded != null ? rounded : '—') + ' ms';
      });
    }
    // 3 unanswered probes in a row (multitab.js) — the last reading is too old to call
    // "live" anymore, so say so instead of quietly showing a stale number.
    window.addEventListener('__ghk_ping_frozen', function(e) {
      pingOverlay.textContent = e.detail ? 'bevroren' : pingOverlay.textContent;
      pingOverlay.style.color = e.detail ? '#ff6b6b' : '';
    });

    let _fpsFrames = 0, _fpsLast = performance.now();
    function _fpsTick(now) {
      _fpsFrames++;
      if (now - _fpsLast >= 1000) {
        window.Gheloo.setBadge('fps', String(_fpsFrames));
        fpsOverlay.textContent = _fpsFrames + ' FPS';
        _fpsFrames = 0;
        _fpsLast = now;
      }
      requestAnimationFrame(_fpsTick);
    }
    requestAnimationFrame(_fpsTick);

    // Toggleable: our modifications to the native page chrome, vs. the hotel's default look.
    const _chatAllowedByPlatform = !!window._chatInToolbarEnabled;
    const DESIGN_STORAGE_KEY = '__ghk_design_settings';
    let _defaultDesignOn = false;
    try {
      const _savedDesign = JSON.parse(localStorage.getItem(DESIGN_STORAGE_KEY) || '{}');
      if (_savedDesign.on) _defaultDesignOn = true;
    } catch(_) {}

    function _saveDesignSettings() {
      try { localStorage.setItem(DESIGN_STORAGE_KEY, JSON.stringify({ on: _defaultDesignOn })); } catch(_) {}
    }

    // Always-on, not tied to Default Leet Design: remove room-enter ad banners, and the
    // GPT/DFP ad-slot popup (div[id^="ad-"] or div[id*="gpt-ad"], shown inside a Bootstrap
    // modal with its own close button). Used to also require a nested google_ads_iframe
    // before removing — but an ad slot that's empty/blocked/still loading never gets one,
    // so the empty modal sat there forever. The div id itself (Google Publisher Tag's own
    // reserved naming convention) combined with sitting inside a .modal is signal enough on
    // its own. Removing just .modal-content (as an earlier version of this did) leaves
    // Bootstrap's own .modal-backdrop overlay and body.modal-open behind — since we deleted
    // the modal out from under Bootstrap instead of calling its hide(), it never gets a
    // chance to clean those up itself. That backdrop is a full-screen fixed-position layer,
    // which is exactly what a grey, unclickable page looks like. So this takes the whole
    // .modal wrapper (not just modal-content), then strips any now-orphaned backdrop/body
    // state — but only once no other genuine modal is still open, so a real modal stacked
    // underneath doesn't lose its backdrop too.
    function _removeRoomAd() {
      document.querySelectorAll('.roomenterad-habblet-container').forEach(function(el) { el.remove(); });
      document.querySelectorAll('div[id^="ad-"], div[id*="gpt-ad"]').forEach(function(el) {
        (el.closest('.modal') || el.closest('.modal-content') || el).remove();
      });
      // Known AdSense slots (ca-pub-1001833795878171) that don't use the GPT id/class
      // naming above — plain <ins class="adsbygoogle"> tagged by their own ad-slot id
      // instead, wrapped in a plain d-flex container with no ad-specific id/class of its own.
      document.querySelectorAll('ins.adsbygoogle[data-ad-slot="1094026134"], ins.adsbygoogle[data-ad-slot="8780944465"]').forEach(function(el) {
        (el.closest('.w-100.h-100') || el).remove();
      });
      // Top/bottom fixed ad banners (position-fixed, top-0 or bottom-0, 90px tall bar with
      // its own "Close advertisement" button) — anchor on the aria-label since it's the one
      // stable marker shared by both the top and bottom variant, rather than guessing at
      // z-index/height values that could change.
      document.querySelectorAll('button[aria-label="Close advertisement"]').forEach(function(btn) {
        (btn.closest('.position-fixed') || btn.parentElement || btn).remove();
      });
      if (!document.querySelector('.modal.show')) {
        document.querySelectorAll('.modal-backdrop').forEach(function(bd) { bd.remove(); });
        document.body.classList.remove('modal-open');
        document.body.style.removeProperty('overflow');
        document.body.style.removeProperty('padding-right');
      }
    }
    window.__ghk_onDom(_removeRoomAd);
    _removeRoomAd();

    function _applyHotelBtnHide() {
      document.querySelectorAll('.hotel-button').forEach(el => {
        const header = el.closest('header') || el;
        if (_defaultDesignOn) header.style.removeProperty('display');
        else header.style.setProperty('display', 'none', 'important');
      });
    }
    window.__ghk_onDom(_applyHotelBtnHide);
    _applyHotelBtnHide();

    function _applyFriendBtnHide() {
      const fb = document.querySelector('.toolbar-friend-bar-button');
      if (!fb) return;
      if (_defaultDesignOn) fb.style.removeProperty('display');
      else fb.style.setProperty('display', 'none', 'important');
    }
    window.__ghk_onDom(_applyFriendBtnHide);
    _applyFriendBtnHide();

    function _applyFriendSearchHide() {
      document.querySelectorAll('.icon-friendsearch').forEach(el => {
        if (_defaultDesignOn) el.style.removeProperty('display');
        else el.style.setProperty('display', 'none', 'important');
      });
    }
    let _friendSearchOrigParent = null, _friendSearchOrigNext = null;
    function _repositionFriendSearch() {
      const icon = document.querySelector('.icon-friendsearch');
      const container = document.getElementById('toolbar-friend-bar-container');
      if (!icon) return;
      if (_defaultDesignOn) {
        if (_friendSearchOrigParent && icon.parentNode !== _friendSearchOrigParent) {
          _friendSearchOrigParent.insertBefore(icon, _friendSearchOrigNext);
        }
        return;
      }
      if (!container) return;
      const outer = container.parentNode;
      if (outer && icon.parentNode !== outer) {
        if (!_friendSearchOrigParent) {
          _friendSearchOrigParent = icon.parentNode;
          _friendSearchOrigNext = icon.nextSibling;
        }
        outer.insertBefore(icon, container);
      }
    }
    window.__ghk_onDom(_repositionFriendSearch);
    _repositionFriendSearch();
    window.__ghk_onDom(_applyFriendSearchHide);
    _applyFriendSearchHide();

    function _applyFeatureStyles() {
      if (!window._fStyle) return;
      const enable = !_defaultDesignOn;
      ['hideArrows', 'customFriendList'].forEach(function(key) {
        const el = window._fStyle[key];
        if (!el) return;
        if (enable && !el.parentNode) document.head.appendChild(el);
        else if (!enable && el.parentNode) el.parentNode.removeChild(el);
      });
      const wantChat = enable && _chatAllowedByPlatform;
      window._chatInToolbarEnabled = wantChat;
      const chatEl = window._fStyle.chatInToolbar;
      if (chatEl) {
        if (wantChat && !chatEl.parentNode) document.head.appendChild(chatEl);
        else if (!wantChat && chatEl.parentNode) chatEl.parentNode.removeChild(chatEl);
      }
      const chatInput = document.querySelector('.nitro-room-chatinput-component');
      if (chatInput) {
        if (wantChat) {
          if (window._applyChatFix) window._applyChatFix(chatInput);
        } else {
          ['position', 'bottom', 'left', 'width', 'pointer-events', 'z-index'].forEach(function(prop) {
            chatInput.style.removeProperty(prop);
          });
        }
      }
    }

    function toggleDefaultDesign() {
      _defaultDesignOn = !_defaultDesignOn;
      window.Gheloo.setActive('defaultdesign', _defaultDesignOn);
      _saveDesignSettings();
      _applyHotelBtnHide();
      _applyFriendBtnHide();
      _repositionFriendSearch();
      _applyFriendSearchHide();
      _applyFeatureStyles();
    }
    window.Gheloo.setActive('defaultdesign', _defaultDesignOn);
    _applyFeatureStyles();

    const DARKMODE_STORAGE_KEY = '__ghk_darkmode_settings';
    let _darkModeOn = true;
    try {
      const _savedDark = JSON.parse(localStorage.getItem(DARKMODE_STORAGE_KEY) || '{}');
      if (_savedDark.on === false) _darkModeOn = false;
    } catch(_) {}

    function _saveDarkModeSettings() {
      try { localStorage.setItem(DARKMODE_STORAGE_KEY, JSON.stringify({ on: _darkModeOn })); } catch(_) {}
    }

    function _applyDarkMode() {
      if (window.__ghk_donkerOn) window.__ghk_donkerOn(_darkModeOn); // extensions/settings/donker.js
      if (!window._fStyle) return;
      const el = window._fStyle.darkLayout;
      if (!el) return;
      if (_darkModeOn && !el.parentNode) document.head.appendChild(el);
      else if (!_darkModeOn && el.parentNode) el.parentNode.removeChild(el);
    }

    function toggleDarkMode() {
      _darkModeOn = !_darkModeOn;
      window.Gheloo.setActive('darkmode', _darkModeOn);
      _saveDarkModeSettings();
      _applyDarkMode();
    }
    window.Gheloo.setActive('darkmode', _darkModeOn);
    _applyDarkMode();

    const ANTISPIN_STORAGE_KEY = '__ghk_antispin_settings';
    let _antiSpinOn = false;
    try {
      const _savedAntiSpin = JSON.parse(localStorage.getItem(ANTISPIN_STORAGE_KEY) || '{}');
      if (_savedAntiSpin.on && !_uit('antispin')) _antiSpinOn = true;
    } catch(_) {}

    function _saveAntiSpinSettings() {
      try { localStorage.setItem(ANTISPIN_STORAGE_KEY, JSON.stringify({ on: _antiSpinOn })); } catch(_) {}
    }

    function _applyAntiSpin() {
      if (!window._blockOutgoingFilters) return;
      const id = _getPktId('LookTo');
      if (id === null) return;
      if (_antiSpinOn) window._blockOutgoingFilters[id] = true;
      else delete window._blockOutgoingFilters[id];
    }

    function toggleAntiSpin() {
      _antiSpinOn = !_antiSpinOn;
      window.Gheloo.setActive('antispin', _antiSpinOn);
      _saveAntiSpinSettings();
      _applyAntiSpin();
    }
    window.Gheloo.setActive('antispin', _antiSpinOn);
    _applyAntiSpin();

    // Block Right Click — confirmed working (user tested by pasting it directly into
    // console): a capture-phase contextmenu listener that prevents/stops it outright.
    // Blocks the native menu itself, so Inspect/Save image as/Copy image go with it.
    const RIGHTCLICK_STORAGE_KEY = '__ghk_rightclick_settings';
    let _rightClickBlockOn = false;
    try {
      const _savedRightClick = JSON.parse(localStorage.getItem(RIGHTCLICK_STORAGE_KEY) || '{}');
      if (_savedRightClick.on && !_uit('rightclick')) _rightClickBlockOn = true;
    } catch(_) {}

    function _rightClickBlocker(e) {
      e.preventDefault();
      e.stopPropagation();
      return false;
    }
    function _applyRightClickBlock() {
      document.removeEventListener('contextmenu', _rightClickBlocker, true);
      if (_rightClickBlockOn) document.addEventListener('contextmenu', _rightClickBlocker, true);
    }
    function toggleRightClick() {
      _rightClickBlockOn = !_rightClickBlockOn;
      window.Gheloo.setActive('rightclick', _rightClickBlockOn);
      try { localStorage.setItem(RIGHTCLICK_STORAGE_KEY, JSON.stringify({ on: _rightClickBlockOn })); } catch(_) {}
      _applyRightClickBlock();
    }
    window.Gheloo.setActive('rightclick', _rightClickBlockOn);
    _applyRightClickBlock();

    if (window.__ghk_klik) window.Gheloo.setActive('klikeffect_aan', window.__ghk_klik.on());
    window.Gheloo.setActive('spotify', !window.__ghk_spotify || window.__ghk_spotify.on());
    if (window.__ghk_xmouse) window.Gheloo.setActive('xmouse', window.__ghk_xmouse.on());
    if (window.__ghk_rollertijd) window.__ghk_rollertijd.lamps();
    if (window.__ghk_inloggen) ['welkom', 'overzicht'].forEach(function(k) { window.Gheloo.setActive('inlog_' + k, window.__ghk_inloggen.on(k)); });

    // Hidden Items: logic lives in extensions/settings/verborgen.js (loads after this file),
    // which reads the same key at start; this row only flips it.
    const VERBORGEN_STORAGE_KEY = '__ghk_verborgen_settings';
    let _verborgenOn = true;
    try {
      const _savedVerborgen = JSON.parse(localStorage.getItem(VERBORGEN_STORAGE_KEY) || '{}');
      if (_savedVerborgen.on === false) _verborgenOn = false;
    } catch(_) {}
    function toggleVerborgen() {
      _verborgenOn = !_verborgenOn;
      window.Gheloo.setActive('verborgen', _verborgenOn);
      if (window.__ghk_verborgen) window.__ghk_verborgen.set(_verborgenOn);
      else { try { localStorage.setItem(VERBORGEN_STORAGE_KEY, JSON.stringify({ on: _verborgenOn })); } catch(_) {} }
    }
    window.Gheloo.setActive('verborgen', _verborgenOn);

    // Local Apply: logic in extensions/settings/lokaal.js (same key, default on).
    let _lokaalOn = false; // always off when the hotel starts
    function toggleLokaal() {
      _lokaalOn = !_lokaalOn;
      window.Gheloo.setActive('lokaal', _lokaalOn);
      if (window.__ghk_lokaal) window.__ghk_lokaal.set(_lokaalOn);
    }
    window.Gheloo.setActive('lokaal', _lokaalOn);

    const HIDETYPING_STORAGE_KEY = '__ghk_hidetyping_settings';
    let _hideTypingOn = false;
    try {
      const _savedHideTyping = JSON.parse(localStorage.getItem(HIDETYPING_STORAGE_KEY) || '{}');
      if (_savedHideTyping.on && !_uit('hidetyping')) _hideTypingOn = true;
    } catch(_) {}

    function _saveHideTypingSettings() {
      try { localStorage.setItem(HIDETYPING_STORAGE_KEY, JSON.stringify({ on: _hideTypingOn })); } catch(_) {}
    }

    function _applyHideTyping() {
      // Blocking the incoming UserTyping broadcast about yourself only ever hid the
      // bubble from your OWN client (and stopped working once the client started
      // rendering it optimistically the instant you type, before any server round
      // trip). Blocking the outgoing StartTyping packet instead stops the server from
      // ever learning you're typing, so nobody in the room sees the bubble at all.
      if (!window._blockOutgoingFilters) return;
      const id = _getPktId('StartTyping');
      if (id === null) return;
      if (_hideTypingOn) window._blockOutgoingFilters[id] = true;
      else delete window._blockOutgoingFilters[id];
    }

    function toggleHideTyping() {
      _hideTypingOn = !_hideTypingOn;
      window.Gheloo.setActive('hidetyping', _hideTypingOn);
      _saveHideTypingSettings();
      _applyHideTyping();
    }
    window.Gheloo.setActive('hidetyping', _hideTypingOn);
    _applyHideTyping();

    const REJOIN_STORAGE_KEY = '__ghk_rejoin_settings';
    let _rejoinOn = false;
    try {
      const _savedRejoin = JSON.parse(localStorage.getItem(REJOIN_STORAGE_KEY) || '{}');
      if (_savedRejoin.on && !_uit('rejoin')) _rejoinOn = true;
    } catch(_) {}

    function _saveRejoinSettings() {
      try { localStorage.setItem(REJOIN_STORAGE_KEY, JSON.stringify({ on: _rejoinOn })); } catch(_) {}
    }

    function _applyRejoinCommand() {
      window._rejoinCommandEnabled = _rejoinOn;
    }

    function toggleRejoinCommand() {
      _rejoinOn = !_rejoinOn;
      window.Gheloo.setActive('rejoin', _rejoinOn);
      _saveRejoinSettings();
      _applyRejoinCommand();
    }
    window.Gheloo.setActive('rejoin', _rejoinOn);
    _applyRejoinCommand();

    const STEAL_STORAGE_KEY = '__ghk_steal_settings';
    let _stealOn = false;
    try {
      const _savedSteal = JSON.parse(localStorage.getItem(STEAL_STORAGE_KEY) || '{}');
      if (_savedSteal.on && !_uit('steal')) _stealOn = true;
    } catch(_) {}

    function _saveStealSettings() {
      try { localStorage.setItem(STEAL_STORAGE_KEY, JSON.stringify({ on: _stealOn })); } catch(_) {}
    }

    function _applyStealCommand() {
      window._stealCommandEnabled = _stealOn;
    }

    const ROOMHISTORYICON_STORAGE_KEY = '__ghk_roomhistory_icon_settings';
    let _roomHistoryIconOn = true;
    try {
      const _savedRoomHistoryIcon = JSON.parse(localStorage.getItem(ROOMHISTORYICON_STORAGE_KEY) || '{}');
      if (_savedRoomHistoryIcon.on === false) _roomHistoryIconOn = false;
    } catch(_) {}

    function _updateRoomHistoryIconSubtitle(on) {
      const row = rowEls['roomhistoryicon'];
      if (row) row.row.querySelector('.ghl-row-subtitle').textContent = on ? 'Aan: knop met de kamers waar je was' : 'Uit: knop met de kamers waar je was';
    }
    function toggleRoomHistoryIcon() {
      _roomHistoryIconOn = !_roomHistoryIconOn;
      window.Gheloo.setActive('roomhistoryicon', _roomHistoryIconOn);
      _updateRoomHistoryIconSubtitle(_roomHistoryIconOn);
      try { localStorage.setItem(ROOMHISTORYICON_STORAGE_KEY, JSON.stringify({ on: _roomHistoryIconOn })); } catch(_) {}
      if (window.__rh_setIconEnabled) window.__rh_setIconEnabled(_roomHistoryIconOn);
    }
    window.Gheloo.setActive('roomhistoryicon', _roomHistoryIconOn);
    _updateRoomHistoryIconSubtitle(_roomHistoryIconOn);

    // Same on/off pattern as Room History above — extensions/settings/marktplaats-notes.js
    // owns the actual enabled state (localStorage key '__ghk_mbn_enabled'), this row just
    // calls into it, so there's one source of truth instead of two copies drifting apart.
    const MARKTPLAATSNOTES_STORAGE_KEY = '__ghk_mbn_enabled';
    let _marktplaatsNotesOn = true;
    try {
      const _savedMbn = localStorage.getItem(MARKTPLAATSNOTES_STORAGE_KEY);
      if (_savedMbn !== null) _marktplaatsNotesOn = _savedMbn === 'true';
    } catch(_) {}

    function _updateMarktplaatsNotesSubtitle(on) {
      const row = rowEls['marktplaatsnotes'];
      const sub = row && row.row.querySelector('.ghl-row-subtitle'); // now an inline switch: no subtitle
      if (sub) sub.textContent = on ? 'Turn off notes on your own listings' : 'Turn on notes on your own listings';
    }
    function toggleMarktplaatsNotes() {
      _marktplaatsNotesOn = !_marktplaatsNotesOn;
      window.Gheloo.setActive('marktplaatsnotes', _marktplaatsNotesOn);
      _updateMarktplaatsNotesSubtitle(_marktplaatsNotesOn);
      if (window.__mbn_setEnabled) window.__mbn_setEnabled(_marktplaatsNotesOn);
      else { try { localStorage.setItem(MARKTPLAATSNOTES_STORAGE_KEY, String(_marktplaatsNotesOn)); } catch(_) {} }
    }
    window.Gheloo.setActive('marktplaatsnotes', _marktplaatsNotesOn);
    _updateMarktplaatsNotesSubtitle(_marktplaatsNotesOn);

    function toggleStealCommand() {
      _stealOn = !_stealOn;
      window.Gheloo.setActive('steal', _stealOn);
      _saveStealSettings();
      _applyStealCommand();
    }
    window.Gheloo.setActive('steal', _stealOn);
    _applyStealCommand();

    // Avatar Compass — floating 8-direction dial. Clicking a direction sends
    // LookTo to a tile just past your own position in that direction, which
    // turns your avatar to face it without walking anywhere.
    const COMPASS_STORAGE_KEY = '__ghk_avatarcompass_settings';
    const COMPASS_POS_KEY = '__ghk_avatarcompass_pos';
    let _compassOn = false;
    try {
      const _savedCompass = JSON.parse(localStorage.getItem(COMPASS_STORAGE_KEY) || '{}');
      if (_savedCompass.on && !_uit('avatarcompass')) _compassOn = true;
    } catch(_) {}

    const COMPASS_DIRS = [
      { dx: 0,  dy: -1, label: '↑', title: 'North',     area: 'n'  },
      { dx: 1,  dy: -1, label: '↗', title: 'Northeast', area: 'ne' },
      { dx: 1,  dy: 0,  label: '→', title: 'East',      area: 'e'  },
      { dx: 1,  dy: 1,  label: '↘', title: 'Southeast', area: 'se' },
      { dx: 0,  dy: 1,  label: '↓', title: 'South',     area: 's'  },
      { dx: -1, dy: 1,  label: '↙', title: 'Southwest', area: 'sw' },
      { dx: -1, dy: 0,  label: '←', title: 'West',      area: 'w'  },
      { dx: -1, dy: -1, label: '↖', title: 'Northwest', area: 'nw' },
    ];

    const compassEl = document.createElement('div');
    compassEl.id = '__ghk_compass';
    compassEl.style.cssText = 'position:fixed !important; right:16px; bottom:120px; z-index:2147483000; display:none; width:108px !important; height:108px !important; box-sizing:border-box !important; padding:6px !important; margin:0 !important; grid-template-columns:repeat(3,1fr) !important; grid-template-rows:repeat(3,1fr) !important; gap:3px !important; background:#0A0B10; border:1px solid #23252f; border-radius:12px; box-shadow:0 8px 22px rgba(0,0,0,.5); grid-template-areas:"nw n ne" "w h e" "sw s se" !important;';

    const compassHandle = document.createElement('div');
    compassHandle.style.cssText = 'grid-area:h; width:100%; height:100%; box-sizing:border-box; display:flex; align-items:center; justify-content:center; color:#5c5e6b; cursor:move; font-size:14px; user-select:none;';
    compassHandle.textContent = '✥';
    compassHandle.title = 'Drag';
    compassEl.appendChild(compassHandle);

    COMPASS_DIRS.forEach(function(d) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = 'Turn ' + d.title;
      btn.textContent = d.label;
      btn.style.cssText = 'grid-area:' + d.area + '; appearance:none; -webkit-appearance:none; width:100% !important; height:100% !important; min-width:0 !important; min-height:0 !important; box-sizing:border-box !important; margin:0 !important; padding:0 !important; border:none !important; border-radius:8px; background:#1c1e2a; color:#82849a; font-size:14px; line-height:1; cursor:pointer;';
      btn.addEventListener('mouseenter', function() { btn.style.background = 'rgba(108,124,255,0.16)'; btn.style.color = '#A6B0FF'; });
      btn.addEventListener('mouseleave', function() { btn.style.background = '#1c1e2a'; btn.style.color = '#82849a'; });
      btn.addEventListener('mousedown', function(e) { e.stopPropagation(); });
      btn.addEventListener('click', function(e) {
        e.preventDefault(); e.stopPropagation();
        if (_selfRoomIndex === null) return;
        const u = window.Room && window.Room.users && window.Room.users[_selfRoomIndex];
        if (!u || typeof u.x !== 'number' || typeof u.y !== 'number') return;
        const id = _getPktId('LookTo');
        if (id === null) return;
        window.sendPacket('OUT', id, '{i:' + (u.x + d.dx) + '}{i:' + (u.y + d.dy) + '}');
      });
      compassEl.appendChild(btn);
    });
    document.body.appendChild(compassEl);
    window.__ghk_makeDraggable(compassEl, compassHandle, COMPASS_POS_KEY, function() { return false; });

    function _saveCompassSettings() {
      try { localStorage.setItem(COMPASS_STORAGE_KEY, JSON.stringify({ on: _compassOn })); } catch(_) {}
    }

    // Only shown while your own infostand is open. Clicking any avatar sends
    // an OUT GetSelectedBadges with that avatar's user id — {out:GetSelectedBadges}{i:userId} —
    // if it matches your own id (meSelfId, tracked by the Me card above), that's your own
    // avatar being clicked.
    let _compassOwnProfileOpen = false;

    function _applyCompass() {
      compassEl.style.display = (_compassOn && _compassOwnProfileOpen) ? 'grid' : 'none';
    }

    window.onPacket('GetSelectedBadges', function(p) {
      if (!p.raw || !window.makeReader) return;
      const r = window.makeReader(p.raw);
      if (!r) return;
      const targetId = r.int();
      _compassOwnProfileOpen = meSelfId !== null && targetId === meSelfId;
      _applyCompass();
    });

    // The GetSelectedBadges packet only tells us an infostand OPENED, not when it
    // closes (click away, X button, click a different avatar). So watch the DOM:
    // whenever anything changes, check if the infostand container is still there —
    // if it's gone, the compass shouldn't be either. Debounced to one check per frame.
    function _infostandStillOpen() {
      const t = document.querySelector('.d-flex.flex-column.gap-2.align-items-end.nitro-infostand-container')
        || document.querySelector('.nitro-infostand-container');
      if (!t) return false;
      if (t.querySelector('.furni-image') || t.querySelector('.btn-buy')) return false;
      return true;
    }
    window.__ghk_onDom(function() {
      if (!_compassOwnProfileOpen) return;
      requestAnimationFrame(function() {
        if (_compassOwnProfileOpen && !_infostandStillOpen()) {
          _compassOwnProfileOpen = false;
          _applyCompass();
        }
      });
    });

    function toggleCompass() {
      _compassOn = !_compassOn;
      window.Gheloo.setActive('avatarcompass', _compassOn);
      _saveCompassSettings();
      _applyCompass();
    }
    window.Gheloo.setActive('avatarcompass', _compassOn);
    _applyCompass();
  }

  function buildToolbarIcon() {
    let injected = false;

    function tryInject() {
      if (injected || document.getElementById('tm-uext-icon')) { injected = true; return; }
      const toolbar = document.querySelector('.toolbar-navigation');
      if (!toolbar) return;
      const row = toolbar.querySelector('.d-flex.gap-2.align-items-center');
      if (!row) return;

      // Gheloo logo — takes over the tm-uext-icon toolbar slot, opens the Gheloo panel.
      const icon2 = document.createElement('div');
      icon2.id = 'tm-uext-icon';
      Object.assign(icon2.style, {
        width:              '40px',
        height:             '40px',
        cursor:             'pointer',
        marginLeft:         '4px',
        transition:         'transform 0.15s, filter 0.15s',
        flexShrink:         '0',
        filter:             'none',
        display:            'flex',
        alignItems:         'center',
        justifyContent:     'center',
      });
      icon2.title = 'Gheloo';
      icon2.innerHTML = '<svg width="38" height="38" viewBox="0 0 240 240"><circle cx="120" cy="120" r="118" class="vlak"/><circle cx="120" cy="120" r="90" class="ring" stroke-width="12"/><text x="120" y="152" text-anchor="middle" font-size="96" font-weight="700" font-family="inherit">G</text></svg>';
      // In a stylesheet, so kleuren.js can colour it
      const iconCss = document.createElement('style');
      iconCss.textContent = '#tm-uext-icon .vlak{fill:#0A0B10}#tm-uext-icon .ring{fill:none;stroke:#6C7CFF}#tm-uext-icon text{fill:#6C7CFF}';
      document.head.appendChild(iconCss);
      icon2.addEventListener('mouseenter', () => {
        icon2.style.transform = 'translate(-1px, -1px)';
        icon2.style.filter    = 'drop-shadow(1px 1px 2px rgba(0,0,0,0.6))';
      });
      icon2.addEventListener('mouseleave', () => {
        icon2.style.transform = 'translate(0, 0)';
        icon2.style.filter    = 'none';
      });
      icon2.addEventListener('click', () => {
        icon2.style.transform = 'translate(0, 0)';
        icon2.style.filter    = 'none';
        setTimeout(() => {
          icon2.style.transform = 'translate(-4px, -4px)';
          icon2.style.filter    = 'drop-shadow(4px 4px 4px rgba(0,0,0,0.8))';
        }, 120);
        if (window.Gheloo) window.Gheloo.toggle();
      });
      row.appendChild(icon2);

      injected = true;
    }

    const iv = setInterval(() => { tryInject(); if (injected) clearInterval(iv); }, 500);
  }

  // Bring-to-front on click: clicking any panel raises it above the others.
  (function() {
    var _IDS = ['__kl_panel','__st_panel','__rl_panel','__hbl','__pdb','__snd','__mac','__rc','__fb','__mb','__mpa_panel','__mimic','__tst','__ext','__fh_panel','__rclone','__photolib','__ins_panel','__am_panel','__userdb','__ks_panel','__udb_nc','__udb_ac','__udb_range','__udb_bc','__udb_bh','__rv_panel','__wc_panel','__bg','__pm_panel','__wa_panel','__wa_grid','__px_panel','__ws_panel','__rd_panel','__arb_panel','__or_panel','__ng'];
    var _gameStack = []; // back = bottom, front = top

    // Find the stacking host for a game panel.
    // Strategy 1: walk up from card (inclusive) for first element with position!=static AND z-index!=auto.
    // Strategy 2 (fallback): walk up for first element with position!=static (game may set z-index inline later).
    function _gamePanelRoot(card) {
      var cur = card;
      while (cur && cur !== document.body) {
        var cs = window.getComputedStyle(cur);
        if (cs.position !== 'static' && cs.zIndex !== 'auto') return cur;
        cur = cur.parentElement;
      }
      cur = card;
      while (cur && cur !== document.body) {
        if (window.getComputedStyle(cur).position !== 'static') return cur;
        cur = cur.parentElement;
      }
      return card;
    }

    function _bringGameToFront(root) {
      var idx = _gameStack.indexOf(root);
      if (idx !== -1) _gameStack.splice(idx, 1);
      _gameStack.push(root);
      // 1000+ keeps game panels above toolbars (z≈70-80) but below "always on top" panels (999999)
      for (var j = 0; j < _gameStack.length; j++) _gameStack[j].style.zIndex = 1000 + j;
    }
    // Exposed so Gheloo's own panel (inside Shadow DOM, unreachable by the ID lookup
    // below) can join the same shared stack instead of being permanently pinned above it.
    window.__ghk_bringToFront = _bringGameToFront;

    document.addEventListener('mousedown', function(e) {
      // Extension panels — matched by known ID on outermost wrapper
      for (var i = 0; i < _IDS.length; i++) {
        var p = document.getElementById(_IDS[i]);
        if (p && p.contains(e.target)) {
          // Only bring-to-front when "always on top" is off (z < 999000).
          var curZ = parseInt(p.style.zIndex) || 0;
          if (curZ < 999000) _bringGameToFront(p);
          return;
        }
      }

      // Game panels — find closest .nitro-card then resolve its stacking host
      if (!e.target.closest) return;
      var card = e.target.closest('.nitro-card');
      if (!card) return;
      var root = _gamePanelRoot(card);
      for (var k = 0; k < _IDS.length; k++) {
        if (root.id === _IDS[k]) return;
      }
      _bringGameToFront(root);
    }, true);
  })();


  // Auto-confirm store purchase — rAF loop after first Koop click, no body reference needed
  document.addEventListener('click', function(e) {
    var btn = e.target.closest && e.target.closest('.btn-success.flex-fill');
    if (!btn || btn.textContent.trim() !== 'Koop') return;
    if (btn.closest('.nitro-catalog-confirm')) return;
    var ticks = 0;
    function check() {
      if (++ticks > 60) return;
      var wins = document.querySelectorAll('.draggable-window');
      for (var i = 0; i < wins.length; i++) {
        var w = wins[i];
        if (w.style.visibility !== 'visible') continue;
        var koop = w.querySelector('.nitro-catalog-confirm .btn-success.flex-fill');
        if (koop && koop.textContent.trim() === 'Koop') {
          w.style.setProperty('visibility', 'hidden', 'important');
          koop.click();
          return;
        }
      }
      requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }, true);

  // Furni info panel — click X / Y / Z / rotation / state / id to copy its value.
  // Each row is `<div class="d-flex gap-1" title="Label : value">` with a furni-details-*-icon inside.
  (function() {
    function _furniDetailRow(target) {
      var row = target.closest && target.closest('.d-flex.gap-1[title]');
      if (!row || !row.querySelector('.icon[class*="furni-details-"]')) return null;
      return row;
    }
    function _copyText(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text).catch(_fallback);
      }
      _fallback();
      function _fallback() {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (_) {}
        ta.remove();
      }
    }
    document.addEventListener('mouseover', function(e) {
      var row = _furniDetailRow(e.target);
      if (row) row.style.cursor = 'pointer';
    }, true);
    document.addEventListener('click', function(e) {
      var row = _furniDetailRow(e.target);
      if (!row) return;
      var title = row.getAttribute('title') || '';
      var idx = title.lastIndexOf(':');
      var value = (idx >= 0 ? title.slice(idx + 1) : title).trim();
      if (!value) return;
      e.stopPropagation();
      _copyText(value);
      var txt = row.querySelector('.small') || row;
      txt.style.color = '#4ade80';
      setTimeout(function() { txt.style.removeProperty('color'); }, 600);
    }, true);
  })();

  function init() { window.__ghk_ready(function() { buildGhelooPanel(); buildToolbarIcon(); }); }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

// Big lists that only one window needs are on data.databin.uk/gheloo/ instead of in the extension.
//   window.__ghk_data('packets').then(function(data) { ... })   loaded once, the browser keeps the file
//   window.__ghk_data.panel(el, 'packets', build)               loads as soon as that window is shown
// This page may not fetch from there itself, so background.js does (through bridge.js). It checks the sum
// below: another file than the one meant for this version is refused.
// FILES is written by tools/gheloo-data/zet.js.
(function() {
  if (window.__ghk_data) return;
  const FILES = {
    'hoogtes': 'c7ec2785cf92f414aab9754e739aced6be67473271e904f26d3f4269d299d1d2',
    'prijzen': '7552e04e41463874e83c5cdcb5f0ea768f9523c83ba0a39eca939304806b065c',
    'lms': 'fd3f2d9099e8a5b6100564a652718637899dd17f6544757fc8c30e5c00fc3bf6',
    'verborgen': '290f1e7145b1404c6f0e4bdf6501adbb7e029e70264130c95cda451bd45cfcd3',
    'packets': '8026bffd7db8392a47cd79fc741119ae2634fa2e9922134b1fd45a7c83a38b96',
  };
  const _got = {}, _wait = {};
  let _nr = 0;
  window.addEventListener('message', function(e) {
    if (e.source !== window || !e.data || e.data.type !== '__ghk_data_r') return;
    const w = _wait[e.data.id];
    delete _wait[e.data.id];
    if (!w) return;
    try { if (e.data.ok) w.ok(JSON.parse(e.data.text)); else w.no(new Error(e.data.error || 'niet gelukt')); } catch (err) { w.no(err); }
  });
  window.__ghk_data = function(name) {
    if (_got[name]) return _got[name];
    const p = _got[name] = new Promise(function(ok, no) {
      if (!FILES[name]) { no(new Error('onbekend: ' + name)); return; }
      const id = 'd' + (++_nr) + '_' + Date.now();
      _wait[id] = { ok: ok, no: no };
      setTimeout(function() { if (_wait[id]) { delete _wait[id]; no(new Error('geen antwoord')); } }, 30000);
      window.postMessage({ type: '__ghk_data_q', id: id, name: name, sum: FILES[name] }, '*');
    });
    p.catch(function() { delete _got[name]; }); // the next time it tries again
    return p;
  };
  // Shows "laden" or what went wrong in that window until its list is there
  window.__ghk_data.panel = function(el, name, done) {
    let busy = false, ready = false;
    const note = document.createElement('div'), text = document.createElement('span'), again = document.createElement('button');
    note.style.cssText = 'padding:14px;color:#82849a;font:12px system-ui;text-align:center;background:#12131a';
    again.type = 'button';
    again.textContent = 'Opnieuw';
    again.style.cssText = 'margin-left:8px;padding:4px 10px;border:0;border-radius:7px;background:#23252f;color:#eceefb;font:inherit;cursor:pointer';
    note.append(text, again);
    function load() {
      if (busy || ready) return;
      busy = true;
      text.textContent = 'Lijst laden…';
      again.style.display = 'none';
      (el.firstElementChild || el).appendChild(note);
      window.__ghk_data(name).then(function(data) { ready = true; seen.disconnect(); note.remove(); done(data); }).catch(function(e) {
        busy = false;
        if (ready) { console.warn('[Gheloo] lijst ' + name + ':', e); return; }
        text.textContent = 'De lijst kon niet geladen worden (' + e.message + ').';
        again.style.display = '';
      });
    }
    again.addEventListener('click', load);
    const seen = new ResizeObserver(function() { if (el.getClientRects().length && !note.isConnected) load(); });
    seen.observe(el);
  };
})();

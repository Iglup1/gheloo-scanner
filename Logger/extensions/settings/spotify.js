(function() {
  if (window.__ghk_uit && window.__ghk_uit('spotify')) return; // hidden in the menu = off
  // Settings > Vensters en kamer > Spotify: the song of your Spotify app, as a box under Bel-Credits.
  // Windows knows the song; tools/spotify-host passes it on (core/bridge.js -> background -> host). Without that
  // host nothing shows. The permission "nativeMessaging" is there for this box alone (owner, 2026-12-29). Notifications are in the block after #__purse_wrap, so they move down by themselves.
  if (window.__ghk_spotify) return;
  const KEY = '__ghk_spotify';
  let _on = true, _asked = false, _song = null, _cover = '', _at = 0, _box = null, _part = {}, _missing = false, _explain = 0, _vol = -1, _before = 50, _drag = false, _sent = 0, _later = 0, _seeking = false, _like = -1, _likeAsk = 0;
  try { _on = JSON.parse(localStorage.getItem(KEY) || '{}').on !== false; } catch (_) {}

  // Where notifications belong: the hotel's own block under the purse. Used by every Gheloo notification.
  window.__ghk_meldingVak = function() {
    const wrap = document.getElementById('__purse_wrap'), next = wrap && wrap.nextElementSibling;
    return next && next.getClientRects().length ? next : null;
  };

  const SVG = {
    prev: '<svg viewBox="0 0 16 16"><path d="M3 2h2v5l8-5v12L5 9v5H3z"/></svg>',
    next: '<svg viewBox="0 0 16 16"><path d="M13 2h-2v5L3 2v12l8-5v5h2z"/></svg>',
    play: '<svg viewBox="0 0 16 16"><path d="M4 2l10 6-10 6z"/></svg>',
    hart: '<svg viewBox="0 0 16 16"><path d="M8 14.200C2.500 10.300.900 7.700.900 5.300.900 3.200 2.500 1.700 4.400 1.700c1.500 0 2.800.800 3.600 2.200.800-1.400 2.100-2.200 3.600-2.200 1.900 0 3.500 1.500 3.500 3.600 0 2.400-1.600 5-7.100 8.900z"/></svg>',
    vol: '<svg viewBox="0 0 16 16"><path d="M1 5.500h3L8 2v12l-4-3.500H1zM10 5.200q2 2.800 0 5.600l1 .900q3-3.700 0-7.400z"/></svg>',
    mute: '<svg viewBox="0 0 16 16"><path d="M1 5.500h3L8 2v12l-4-3.500H1zM10 6l1-1 1.500 1.500L14 5l1 1-1.500 1.500L15 9l-1 1-1.500-1.500L11 10l-1-1 1.500-1.500z"/></svg>',
    pause: '<svg viewBox="0 0 16 16"><path d="M3 2h4v12H3zM9 2h4v12H9z"/></svg>'
  };
  const CSS =
    '#__sp_vak{position:relative;display:flex;flex-wrap:wrap;align-items:center;gap:2px 7px;width:198px;margin-top:4px;padding:5px 6px 4px;box-sizing:border-box;overflow:hidden;pointer-events:all;user-select:none;' +
      'background:rgba(46,46,44,.66);border:1px solid rgba(0,0,0,.29);border-radius:6px;box-shadow:inset 0 0 0 2px hsla(0,0%,100%,.2);color:#fff;font:700 11px/13px "Ubuntu Custom",Ubuntu,sans-serif}' +
    '#__sp_vak[hidden]{display:none}' +
    '#__sp_vak .sp_hoes{flex:none;width:26px;height:26px;border-radius:4px;background:#1b1b1a center/cover}' +
    '#__sp_vak .sp_tekst{flex:1;min-width:0;width:0}' +
    '#__sp_vak .sp_titel,#__sp_vak .sp_artiest{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}' +
    '#__sp_vak .sp_artiest{color:#1ed760;font-size:10px}' +
    '#__sp_vak .sp_titel.lang{text-overflow:clip}#__sp_vak .sp_titel.lang span{display:inline-block;animation:__sp_schuif var(--sp-tijd) linear infinite}#__sp_vak .sp_titel.lang span::after{content:attr(data-titel);padding-left:28px}' +
    '@keyframes __sp_schuif{to{transform:translateX(var(--sp-weg))}}' +
    '#__sp_vak .sp_knoppen{flex:0 0 100%;display:flex;align-items:center;gap:2px}' +
    '#__sp_vak button{display:flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;border:0;border-radius:5px;background:none;color:#fff;cursor:pointer}' +
    '#__sp_vak button:hover{background:hsla(0,0%,100%,.18)}#__sp_vak button:focus-visible{outline:2px solid #1ed760;outline-offset:-2px}' +
    '#__sp_vak button svg{width:11px;height:11px;fill:currentColor}' +
    '#__sp_vak .sp_geluid{margin-left:auto}' +
    '#__sp_vak input{--sp-vol:0%;flex:none;width:76px;min-width:0;height:14px;margin:0;padding:0;appearance:none;-webkit-appearance:none;background:none;cursor:pointer}' +
    '#__sp_vak input::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(90deg,#1ed760 var(--sp-vol),hsla(0,0%,100%,.22) 0)}' +
    '#__sp_vak input::-webkit-slider-thumb{-webkit-appearance:none;width:10px;height:10px;margin-top:-3px;border-radius:50%;background:#fff}' +
    '#__sp_vak input:focus-visible{outline:2px solid #1ed760;border-radius:4px}#__sp_vak.stil .sp_geluid,#__sp_vak.stil .sp_vol{visibility:hidden}' +
    '#__sp_vak .sp_balk{flex:0 0 100%;display:flex;align-items:center;gap:5px;font-size:9px;line-height:12px;color:hsla(0,0%,100%,.75);font-variant-numeric:tabular-nums}' +
    '#__sp_vak .sp_balk input{flex:1;width:0}' +
    '#__sp_vak .sp_hart{flex:none}#__sp_vak .sp_hart svg{width:13px;height:13px;fill:none;stroke:#fff;stroke-width:1.5}#__sp_vak .sp_hart.ja svg{fill:#1ed760;stroke:#1ed760}#__sp_vak .sp_hart.bezig{opacity:.5}#__sp_vak .sp_hart[hidden]{display:none}' +
    '#__sp_vak.pauze .sp_hoes,#__sp_vak.pauze .sp_tekst{opacity:.6}' +
    '#__sp_vak.uitleg .sp_hart,#__sp_vak.uitleg .sp_hoes,#__sp_vak.uitleg .sp_knoppen,#__sp_vak.uitleg .sp_balk{display:none}' +
    '@media (prefers-reduced-motion:reduce){#__sp_vak .sp_titel.lang{text-overflow:ellipsis}#__sp_vak .sp_titel.lang span{display:inline;animation:none}#__sp_vak .sp_titel.lang span::after{content:none}}';

  function post(op, cmd, vol) { window.postMessage({ type: '__ghk_spotify_q', op: op, cmd: cmd, vol: vol }, '*'); }
  // While you drag at most every 60 ms, and always the last one
  function setVol(v) {
    _vol = v; drawVol();
    clearTimeout(_later);
    const wait = _sent + 60 - Date.now();
    if (wait > 0) { _later = setTimeout(function() { setVol(_vol); }, wait); return; }
    _sent = Date.now();
    post('cmd', 'vol', v);
  }
  function drawVol() {
    if (!_box) return;
    _box.classList.toggle('stil', _vol < 0); // Spotify made no sound yet: nothing to set
    _part.vol.value = Math.max(0, _vol);
    _part.vol.style.setProperty('--sp-vol', Math.max(0, _vol) + '%');
    _part.vol.title = 'Volume ' + Math.max(0, _vol) + '%';
    const quiet = _vol === 0;
    if (_part.mute.dataset.stil !== String(quiet)) {
      _part.mute.dataset.stil = quiet;
      _part.mute.innerHTML = quiet ? SVG.mute : SVG.vol;
      _part.mute.title = quiet ? 'Geluid aan' : 'Dempen';
      _part.mute.setAttribute('aria-label', _part.mute.title);
    }
  }
  function div(cls, parent) { const e = document.createElement('div'); e.className = cls; parent.appendChild(e); return e; }
  function time(ms) {
    const s = Math.floor(Math.max(0, ms) / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
  }
  function drawLike() {
    if (!_box) return;
    const b = _part.like, busy = Date.now() < _likeAsk;
    b.hidden = _like < 0; // nobody tells yet: the host can not read likes, that needs a Spotify login
    b.classList.toggle('ja', _like === 1);
    b.classList.toggle('bezig', busy);
    b.setAttribute('aria-pressed', String(_like === 1));
    b.title = _like === 1 ? 'Uit je likes halen' : 'Aan je likes toevoegen';
    b.setAttribute('aria-label', b.title);
  }
  // A slider; the arrow keys go back to walking as soon as you let go
  function slider(label, held, moved, done) {
    const e = document.createElement('input');
    let down = false;
    e.type = 'range'; e.min = 0; e.max = 100; e.value = 0;
    e.setAttribute('aria-label', label);
    e.addEventListener('pointerdown', function() { down = true; held(true); });
    ['pointerup', 'pointercancel'].forEach(function(n) { window.addEventListener(n, function() { if (down) { down = false; held(false); e.blur(); } }); });
    e.addEventListener('input', function() { moved(+e.value); });
    if (done) e.addEventListener('change', function() { done(+e.value); });
    return e;
  }
  function make() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    _box = document.createElement('div');
    _box.id = '__sp_vak';
    _box.hidden = true;
    _part.cover = div('sp_hoes', _box);
    const text = div('sp_tekst', _box);
    _part.title = div('sp_titel', text);
    _part.name = document.createElement('span');
    _part.title.appendChild(_part.name);
    _part.artist = div('sp_artiest', text);
    const like = _part.like = document.createElement('button');
    like.type = 'button';
    like.className = 'sp_hart';
    like.innerHTML = SVG.hart;
    like.addEventListener('click', function(ev) {
      if (ev.detail) like.blur();
      if (Date.now() < _likeAsk) return;
      _likeAsk = Date.now() + 5000; // until Spotify itself shows it; then or after 5 s free again
      post('cmd', 'like', _like === 1 ? 0 : 1);
      drawLike(); setTimeout(drawLike, 5050);
    });
    _box.appendChild(like);
    drawLike();
    const row = div('sp_knoppen', _box);
    [['prev', 'Vorige', 'prev'], ['toggle', 'Pauze', 'pause'], ['next', 'Volgende', 'next'], ['mute', 'Dempen', 'vol']].forEach(function(b) {
      const e = document.createElement('button');
      e.type = 'button';
      e.className = b[0] === 'mute' ? 'sp_geluid' : '';
      e.innerHTML = SVG[b[2]];
      e.title = b[1];
      e.setAttribute('aria-label', b[1]);
      e.addEventListener('click', function(ev) {
        if (b[0] !== 'mute') post('cmd', b[0]);
        else if (_vol > 0) { _before = _vol; setVol(0); } else setVol(_before);
        if (ev.detail) e.blur(); }); // a mouse click must not keep the keyboard
      row.appendChild(e);
      _part[b[0]] = e;
    });
    _part.vol = slider('Volume van Spotify', function(d) { _drag = d; }, setVol);
    _part.vol.className = 'sp_vol';
    row.appendChild(_part.vol);
    drawVol();
    const bar = div('sp_balk', _box);
    _part.now = document.createElement('span');
    _part.end = document.createElement('span');
    _part.bar = slider('Plaats in het nummer', function(d) { _seeking = d; }, function(v) { showPos(v); }, function(v) {
      if (!_song) return;
      _song.pos = v; _at = Date.now(); // there at once; Windows confirms it a moment later
      post('cmd', 'seek', v);
    });
    bar.append(_part.now, _part.bar, _part.end);
  }

  // Called after every change of the page: cheap when all is in place
  function place() {
    if (!_on) return;
    const wrap = document.getElementById('__purse_wrap');
    if (!wrap) return;
    if (!_box) make();
    if (_box.parentNode !== wrap) { wrap.appendChild(_box); draw(); }
    if (!_asked) { _asked = true; post('start'); }
  }
  function showPos(pos) {
    _part.now.textContent = time(pos);
    _part.bar.style.setProperty('--sp-vol', (_song && _song.duur > 0 ? pos / _song.duur * 100 : 0).toFixed(2) + '%');
  }
  function tick() {
    if (_seeking || !_song || !_box || _box.hidden || document.hidden) return;
    const pos = Math.max(0, Math.min(_song.duur, _song.pos + (_song.speelt ? Date.now() - _at : 0)));
    _part.bar.max = _song.duur || 1;
    _part.bar.step = 1000;
    _part.bar.value = pos;
    _part.end.textContent = time(_song.duur);
    showPos(pos);
  }
  function draw() {
    if (!_box) return;
    const explain = _missing && Date.now() < _explain;
    _box.hidden = !_on || !(_song || explain);
    _box.classList.toggle('uitleg', explain);
    if (_box.hidden) return;
    const title = explain ? 'Spotify-koppeling ontbreekt' : _song.titel, artist = explain ? 'Installeer tools/spotify-host' : _song.artiest;
    _part.artist.textContent = artist;
    _box.title = title + (artist ? '\n' + artist : '') + (explain ? '\nDit programmaatje is alleen voor Spotify. Zonder werkt de rest van Gheloo gewoon.' : '');
    if (_part.name.dataset.titel !== title) { // only for a new title: measuring starts the movement again
      _part.title.classList.remove('lang');
      _part.name.textContent = title;
      const room = _part.title.clientWidth, wide = _part.name.offsetWidth;
      if (room) _part.name.dataset.titel = title; // not on screen yet: measure again next time
      if (room && wide > room) { // always to the left: a second copy follows 28px behind, so the end runs into the start
        _part.title.style.setProperty('--sp-weg', -(wide + 28) + 'px');
        _part.title.style.setProperty('--sp-tijd', ((wide + 28) / 28).toFixed(1) + 's');
        _part.title.classList.add('lang');
      }
    }
    if (explain) return;
    _box.classList.toggle('pauze', !_song.speelt);
    _part.cover.style.backgroundImage = _cover ? 'url("' + _cover + '")' : '';
    const label = _song.speelt ? 'Pauze' : 'Afspelen';
    if (_part.toggle.title !== label) {
      _part.toggle.innerHTML = _song.speelt ? SVG.pause : SVG.play;
      _part.toggle.title = label;
      _part.toggle.setAttribute('aria-label', label);
    }
    tick();
  }

  window.addEventListener('message', function(e) {
    const m = e.source === window && e.data && e.data.type === '__ghk_spotify_r' && e.data.data;
    if (!m) return;
    if (m.type === 'vol') { if (!_drag && Date.now() - _sent > 400) { _vol = m.vol; drawVol(); } return; }
    if (m.type === 'like') { _like = m.like; _likeAsk = 0; drawLike(); return; }
    if (m.type === 'nu') {
      if (!_song || _song.titel !== m.titel || _song.artiest !== m.artiest) { _cover = ''; _like = -1; _likeAsk = 0; drawLike(); } // these follow for the new song
      _song = m; _at = m.at || Date.now(); _missing = false;
    } else if (m.type === 'hoes') _cover = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(m.hoes) ? m.hoes : '';
    else { _song = null; _cover = ''; _missing = m.type === 'geen'; }
    draw();
  });

  window.__ghk_spotify = {
    on: function() { return _on; },
    set: function(v) {
      _on = !!v;
      try { localStorage.setItem(KEY, JSON.stringify({ on: _on })); } catch (_) {}
      if (window.Gheloo && window.Gheloo.setActive) window.Gheloo.setActive('spotify', _on);
      _asked = false; _song = null; _cover = '';
      if (_on) { _explain = Date.now() + 8000; setTimeout(draw, 8100); place(); } // switched on by hand: say it when the host is missing
      else { post('stop'); draw(); }
    }
  };
  window.__ghk_ready(function() {
    window.__ghk_onDom(place);
    place();
    setInterval(tick, 1000);
  });
})();

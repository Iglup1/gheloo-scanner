(function() {
  if (document.getElementById('__fr')) return;

  // Fire Rush (Leet Hotel, WIRED DUO) — small/big flame furni appear/teleport around the
  // bridge. Detection is dead simple on purpose (an earlier version tried to self-learn a
  // per-plate state machine from ObjectDataUpdate — that didn't work in practice, this
  // hotel apparently doesn't drive these via a state toggle): whenever a furni matching the
  // configured small or big typeId shows up or moves (ObjectAdd/ObjectUpdate/
  // SlideObjectBundle), that's "a fire of that severity is now at this x,y". If that's also
  // the player's own tile, Auto-Play steps one tile away from it immediately.
  //
  // The 6 plates' own tile coordinates are hardcoded from a real capture (tegel1/tegel2
  // corners given directly, 3-6 extrapolated from the same -2y-per-plate step, x constant)
  // rather than self-calibrated — this is specific to this one bridge, but avoids relying
  // on detection that already turned out not to work for this room.

  const CFG_KEY = '__ghk_fr_cfg';
  const WALK_COOLDOWN_MS = 350;  // non-critical re-issue throttle; critical flees bypass this entirely
  const RECENTER_STEP_MS = 500;  // recenter walks 1 tile every real per-tile travel duration, not gated on mid-walk confirmation — nothing dangerous is driving it, so a fire appearing mid-transit gets a chance to redirect at the next tile instead of being locked in
  const TYPICAL_WARN_MS  = 1000; // confirmed: a plate stays warning ~1s before it actually goes deadly
  const TYPICAL_FULL_MS  = 3000; // confirmed: a plate stays deadly ~3s before its real "raised back up" signal arrives
  const EARLY_ENTER_MS   = 300;  // when boxed in, start trying to actually enter a few ticks before that — backup alongside reacting to the real event, in case it's ever a beat late

  // window.Game.walkTo encodes its payload with a raw int writer instead of the GPacket
  // expression format the rest of this repo's movement tools use (area-mover, walk-sync,
  // room-clone) — it sent without erroring but never actually moved the avatar in testing.
  // Use the proven window.sendPacket + GPacket path instead.
  function _outId(name) {
    if (!window.PKT || !window.PKT.OUT) return null;
    for (const id in window.PKT.OUT) {
      if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return parseInt(id);
    }
    return null;
  }
  let _moveAvatarId = null;
  function _walkTo(x, y) {
    if (_moveAvatarId === null) _moveAvatarId = _outId('MoveAvatar');
    if (_moveAvatarId === null || !window.sendPacket) return false;
    return window.sendPacket('OUT', _moveAvatarId, '{i:' + x + '}{i:' + y + '}');
  }

  // Straight corridor, not diagonal — the earlier reading (x drifting -1/plate) was a
  // visual misread caused by this floor's height (z:-3 on the Kasteelvloer furni), which
  // shifts the isometric screen position without changing the actual room x,y. Real
  // corners: tegel1 (23,29), tegel2 (23,27) — x constant at 23-24, y steps -2 per plate.
  const PLATE_TILES = {
    1: [[23, 29], [24, 29], [23, 30], [24, 30]],
    2: [[23, 27], [24, 27], [23, 28], [24, 28]],
    3: [[23, 25], [24, 25], [23, 26], [24, 26]],
    4: [[23, 23], [24, 23], [23, 24], [24, 24]],
    5: [[23, 21], [24, 21], [23, 22], [24, 22]],
    6: [[23, 19], [24, 19], [23, 20], [24, 20]],
  };
  function _plateOfXY(x, y) {
    for (let p = 1; p <= 6; p++) {
      const tiles = PLATE_TILES[p];
      for (let i = 0; i < tiles.length; i++) if (tiles[i][0] === x && tiles[i][1] === y) return p;
    }
    return null;
  }

  // smallTypeId = the warning-flame furni — the ~1s cue to move NOW, before it's deadly.
  // Reaction to it is still immediate either way (Auto-Play doesn't wait around), but the
  // window is long enough that chaining 2 single-plate moves back-to-back (each re-evaluated
  // every 100ms poll tick, cooldown bypassed while genuinely burning) can fit inside it.
  // bigTypeId   = the actual deadly flame furni (confirmed via a real capture: 779309) —
  // blocks that plate while present, and the plate is safe again the instant this furni
  // moves off it or is removed. Both are tracked the same way, live, off the same packets —
  // no fixed-duration guessing needed for either phase.
  let _cfg = { smallTypeId: '886737985', bigTypeId: '779309', laneX: 23, auto: false };
  try { const s = localStorage.getItem(CFG_KEY); if (s) _cfg = Object.assign(_cfg, JSON.parse(s)); } catch(_) {}
  function _saveCfg() { try { localStorage.setItem(CFG_KEY, JSON.stringify(_cfg)); } catch(_) {} }

  // ── state ──────────────────────────────────────────────────────────────────
  const _fires = new Map();     // furni id (string) -> { x, y, typeId, severity: 'warn'|'full' }
  const _seenTypeIds = new Set(); // debug: every typeId ever seen sitting on a known plate tile

  // Per-plate "since when has this been true" bookkeeping, stamped off the real observed
  // severity (not a guessed duration) — _plateDangerSince/_plateWarnSince/_plateFullSince
  // are for the UI's elapsed-time display and for _older() to guess which of two active
  // dangers has been running longer (and so is more likely to clear first).
  const _plateDangerSince = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const _plateWarnSince   = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const _plateFullSince   = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const _prevSeverity     = { 1: 'off', 2: 'off', 3: 'off', 4: 'off', 5: 'off', 6: 'off' };
  // When a plate goes off, it isn't necessarily done for good — one observed death was a
  // plate clearing and then re-igniting straight to deadly only ~20ms later, no usable
  // warning at all. _plateClearedAt lets Auto-Play treat a just-cleared plate as still
  // slightly suspect for a short buffer rather than settling on it immediately. Kept tight:
  // every confirmed flicker landed in the ~20-150ms range, and a wider window was measured
  // forcing long detours away from the middle for plates that had been fine for half a
  // second — the detour costs more than the flicker it was guarding against.
  const _plateClearedAt  = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const RECENT_CLEAR_MS  = 400;
  function _updateDangerClocks() {
    const now = Date.now();
    for (let p = 1; p <= 6; p++) {
      const sev = _plateStatus(p).severity;
      const prev = _prevSeverity[p];
      if (sev !== 'off' && prev === 'off') _plateDangerSince[p] = now;
      if (sev === 'warn' && prev !== 'warn') _plateWarnSince[p] = now;
      if (sev === 'full' && prev !== 'full') _plateFullSince[p] = now;
      if (sev === 'off') {
        if (prev !== 'off') _plateClearedAt[p] = now;
        _plateDangerSince[p] = 0; _plateWarnSince[p] = 0; _plateFullSince[p] = 0;
      }
      _prevSeverity[p] = sev;
    }
  }
  function _recentlyCleared(p) { return p >= 1 && p <= 6 && (Date.now() - _plateClearedAt[p]) < RECENT_CLEAR_MS; }

  // How long a plate actually stays deadly is NOT fixed: the game speeds up as a round goes
  // on (the room shouts "Tijd om te versnellen!"). Measured ~3000ms early, then ~1450ms a
  // few minutes in — every timer that assumed 3000 (boxed-in early entry, the race window,
  // the countdowns) was silently wrong for the entire late round. Track what's actually
  // observed (full -> raised) and use the median of the recent ones instead.
  const _fullDurations = [];
  function _recordFullDuration(ms) {
    if (ms < 200 || ms > 10000) return; // TTL expiries / bootstrap noise, not a real cycle
    _fullDurations.push(ms);
    if (_fullDurations.length > 6) _fullDurations.shift();
  }
  function _typicalFullMs() {
    if (_fullDurations.length < 2) return TYPICAL_FULL_MS;
    const s = _fullDurations.slice().sort(function(a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }
  // When a plate will most likely clear: it has to finish warn (if still warning) and then
  // full. Comparing this instead of "dangerous since" matters when two plates started in
  // the same tick but one is already full and the other still warning — the full one
  // clears a whole warn-duration earlier. A confirmed death staged toward the wrong one.
  function _expectedClearAt(p) {
    const sev = _plateStatus(p).severity;
    if (sev === 'full') return (_plateFullSince[p] || Date.now()) + _typicalFullMs();
    if (sev === 'warn') return (_plateWarnSince[p] || Date.now()) + TYPICAL_WARN_MS + _typicalFullMs();
    return 0;
  }

  let _selfIdx = null;
  let _selfX   = null;
  let _selfY   = null;

  let _lastWalkAt = 0;
  let _lastLabel  = null; // identity of the last command actually sent — see _walkFacing's cooldown check
  let _lastSentX  = null, _lastSentY = null; // tile of the last command actually sent — see _walkFacing's mid-walk check
  let _autoMoves  = 0;
  let _fleeTarget = null; // plate we're already committed to fleeing toward, see _autoStep
  let _deaths     = []; // { t, x, y, plate }
  const _log      = []; // unbounded on purpose — the whole round is worth keeping
  let _open       = false;

  const _t0 = Date.now();
  function _stamp() { return ((Date.now() - _t0) / 1000).toFixed(2).padStart(8) + 's'; }
  // The vast majority of log volume is the same SKIP/AUTO line repeating every ~100ms
  // while nothing has actually changed (waiting on cooldown, mid-walk, or a boxed-in
  // countdown) — real signal (STATE changes, fire transitions, actual moves, deaths) is a
  // small fraction of that. Collapse an immediately-repeated line (ignoring any "Nms"
  // countdown baked into it, which never matches verbatim tick to tick) into one updated
  // line with a running count instead of one line per tick, so far more real rounds fit in
  // the same copy-paste budget without losing anything actually informative.
  let _lastPush = null; // { key, idx, count }
  function _push(line) {
    const key = line.replace(/\d+ms/g, 'Nms');
    if (_lastPush && _lastPush.key === key) {
      _lastPush.count++;
      _log[_lastPush.idx] = _stamp() + '  ' + line + '  (x' + _lastPush.count + ')';
      return;
    }
    _log.push(_stamp() + '  ' + line);
    _lastPush = { key: key, idx: _log.length - 1, count: 1 };
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function _reset(reason) {
    _fires.clear();
    _seenTypeIds.clear();
    _deaths = [];
    for (let p = 1; p <= 6; p++) {
      _plateDangerSince[p] = 0; _plateWarnSince[p] = 0; _plateFullSince[p] = 0; _plateClearedAt[p] = 0; _prevSeverity[p] = 'off';
    }
    _push('-- reset (' + reason + ') --');
  }

  function _classify(typeId) {
    if (_cfg.bigTypeId && String(typeId) === String(_cfg.bigTypeId)) return 'full';
    if (_cfg.smallTypeId && String(typeId) === String(_cfg.smallTypeId)) return 'warn';
    return null;
  }

  // ── fire tracking ──────────────────────────────────────────────────────────
  function _debugSeenTypeId(x, y, typeId) {
    if (_plateOfXY(x, y) === null) return;
    const key = String(typeId);
    if (_seenTypeIds.has(key)) return;
    _seenTypeIds.add(key);
    _push('typeId ' + key + ' seen on the bridge @ ' + x + ',' + y + ' (add to Settings as the warning/deadly typeId if this is one of them)');
  }

  // The deadly furni are 6 fixed per-plate props that never move — confirmed from a real
  // capture: they sit hidden at z~63 when safe and drop to z~0 when active, x/y unchanged
  // the whole time. Same typeId, same position, only height changes, so it has to be
  // checked explicitly or the "raise back up = safe again" event looks like no change at all.
  const HIDDEN_Z_THRESHOLD = 10;
  function _onFireSeen(id, x, y, z, typeId) {
    if (typeof x !== 'number' || typeof y !== 'number') return;
    _debugSeenTypeId(x, y, typeId);
    const sev = _classify(typeId);
    const key = String(id);
    const prev = _fires.get(key);
    if (!sev) { if (prev) _fires.delete(key); return; }

    if (sev === 'full' && typeof z === 'number' && z > HIDDEN_Z_THRESHOLD) {
      if (prev) {
        const plate = _plateOfXY(x, y);
        if (plate !== null && _plateFullSince[plate]) _recordFullDuration(Date.now() - _plateFullSince[plate]);
        _fires.delete(key);
        _push('fire #' + key + ' raised back up (z=' + z + ') -> safe' + (plate !== null && _plateFullSince[plate] ? ' (full ' + (Date.now() - _plateFullSince[plate]) + 'ms, typical now ' + _typicalFullMs() + 'ms)' : ''));
        _updateDangerClocks();
        _autoStep('fire raised');
      }
      return;
    }

    const noRealChange = prev && prev.x === x && prev.y === y && prev.severity === sev;
    _fires.set(key, { x: x, y: y, typeId: typeId, severity: sev, seenAt: Date.now() });
    if (noRealChange) return; // still refreshed seenAt above, just nothing to log/react to
    const plate = _plateOfXY(x, y);
    _push('fire #' + key + ' ' + (prev ? prev.severity : 'new') + ' -> ' + sev + ' @ ' + x + ',' + y + (plate ? (' (plate ' + plate + ')') : '') + (typeof z === 'number' ? (' z=' + z) : ''));
    _updateDangerClocks();
    _autoStep('fire update');
  }
  function _onFireGone(id) {
    const key = String(id);
    const prev = _fires.get(key);
    if (!prev) return;
    _fires.delete(key);
    _push('fire #' + key + ' gone');
    _updateDangerClocks();
    _autoStep('fire gone');
  }

  // Safety net: several "deadly" sightings turned out to be one-shot furni ids that never
  // get a matching ObjectRemove or any further update at all — without this they'd mark
  // their plate dangerous forever. If a tracked fire hasn't been refreshed in a while,
  // treat it as gone. Comfortably above the ~1.5-2.5s the real roaming warning marker takes
  // between teleports, so this never prematurely drops something still genuinely active.
  const FIRE_TTL_MS = 3000;
  function _sweepStaleFires() {
    const now = Date.now();
    let changed = false;
    _fires.forEach(function(f, key) {
      if (now - f.seenAt > FIRE_TTL_MS) {
        _fires.delete(key);
        _push('fire #' + key + ' expired (no update for ' + FIRE_TTL_MS + 'ms)');
        changed = true;
      }
    });
    if (changed) { _updateDangerClocks(); _autoStep('fire expired'); }
  }
  setInterval(_sweepStaleFires, 250);

  window.onPacket('Objects', function(p) {
    if (!p.parsed) return;
    p.parsed.items.forEach(function(f) { _onFireSeen(f.id, f.x, f.y, f.z, f.typeId); });
  });
  window.onPacket('ObjectAdd', function(p) {
    if (!p.parsed) return;
    _onFireSeen(p.parsed.id, p.parsed.x, p.parsed.y, p.parsed.z, p.parsed.typeId);
  });
  window.onPacket('ObjectUpdate', function(p) {
    if (!p.parsed) return;
    _onFireSeen(p.parsed.id, p.parsed.x, p.parsed.y, p.parsed.z, p.parsed.typeId);
  });
  window.onPacket('SlideObjectBundle', function(p) {
    if (!p.parsed) return;
    p.parsed.items.forEach(function(it) {
      const f = window.Room && window.Room.floorItems && window.Room.floorItems[it.id];
      if (f) _onFireSeen(it.id, it.x, it.y, it.z, f.typeId);
    });
  });
  window.onPacket('ObjectRemove', function(p) {
    if (!p.parsed) return;
    _onFireGone(p.parsed.id);
  });


  // ── own position ───────────────────────────────────────────────────────────
  function _findSelf() {
    if (!window._selfName || !window.Room || !window.Room.users) return;
    const u = Object.values(window.Room.users).find(function(u) { return u.name === window._selfName; });
    if (u) { _selfIdx = u.index; _selfX = u.x; _selfY = u.y; }
  }
  window.onPacket('Users',   function() { setTimeout(_findSelf, 50); });
  window.onPacket('Objects', function() { setTimeout(_findSelf, 100); });

  // The shared parser only reads the first entity out of a UserUpdate, and self is often
  // not first — read every entity ourselves so our own position is never a frame behind
  // (auto-play reacting a frame late is the difference between evading and dying).
  //
  // The trailing string field ("action") carries the server's own idea of the current walk,
  // e.g. "/mv 23,25,0.0/flatctrl 0//" while an /mv is present the avatar is still resolving
  // a walk, and the coordinates are the NEXT tile it's stepping to. A raw capture of manual
  // play settled how mid-walk sends actually behave: a new MoveAvatar in the SAME direction
  // as the step in flight just extends the walk seamlessly (no restart, no startup pause —
  // the server chains it), while one in the OPPOSITE direction queues and fires late, after
  // the current step lands, walking the avatar back (the 23,29<->23,28 bounce death). So
  // _walkFacing keeps _mvX/_mvY to tell the two apart instead of blocking all mid-walk sends.
  let _walking = false;
  let _walkingSince = 0;        // last self position update — a step that never lands must not lock sends forever
  let _mvX = null, _mvY = null; // the in-flight step's target while _walking
  window.onPacket('UserUpdate', function(p) {
    if (!p.raw || _selfIdx === null) return;
    try {
      const r = window.makeReader(p.raw);
      if (!r) return;
      const count = r.int();
      for (let i = 0; i < count; i++) {
        const index = r.int();
        const x = r.int();
        const y = r.int();
        r.str(); r.int(); r.int(); // z, headDir, bodyDir
        const action = r.str();
        if (index === _selfIdx) {
          const mv = /\/mv (\d+),(\d+)/.exec(action || '');
          const nowWalking = !!mv;
          if (x !== _selfX || y !== _selfY) _push('you  ' + _selfX + ',' + _selfY + ' -> ' + x + ',' + y + (action ? '  action=' + action : ''));
          else if (nowWalking !== _walking) _push('you  @ ' + x + ',' + y + '  action=' + action);
          _walking = nowWalking;
          _walkingSince = Date.now();
          _mvX = mv ? parseInt(mv[1], 10) : null;
          _mvY = mv ? parseInt(mv[2], 10) : null;
          _selfX = x; _selfY = y;
          _autoStep('self move');
          break;
        }
      }
    } catch(_) {}
  });

  // ── death ──────────────────────────────────────────────────────────────────
  function _onChat(p) {
    if (!p.parsed || !p.parsed.text) return;
    if (!/verbrand/i.test(p.parsed.text)) return;
    const u = window.Room && window.Room.users && window.Room.users[p.parsed.userIndex];
    const who = u ? u.name : ('#' + p.parsed.userIndex);
    const mine = (window._selfName && p.parsed.text.indexOf(window._selfName) !== -1) || who === window._selfName;
    _push('DEATH msg from ' + who + ': "' + p.parsed.text + '"');
    if (mine) {
      _deaths.unshift({ t: Date.now(), x: _selfX, y: _selfY, plate: _plateOfXY(_selfX, _selfY) });
      if (_deaths.length > 20) _deaths.length = 20;
      _push('YOU DIED  @ ' + _selfX + ',' + _selfY);
    }
  }
  window.onPacket('Chat', _onChat);
  window.onPacket('Shout', _onChat);
  window.onPacket('Whisper', _onChat);

  window.onPacket('RoomReady', function() { _reset('room change'); _selfIdx = null; _selfX = null; _selfY = null; });

  // ── auto-play ──────────────────────────────────────────────────────────────
  // Combined severity of everything currently sitting on one plate's 4 tiles — both the
  // warning and deadly furni are tracked live off the same packets, so this reflects
  // reality the instant a packet says so, no guessed duration involved.
  function _plateStatus(p) {
    let severity = 'off';
    _fires.forEach(function(f) {
      if (_plateOfXY(f.x, f.y) !== p) return;
      if (f.severity === 'full') severity = 'full';
      else if (f.severity === 'warn' && severity !== 'full') severity = 'warn';
    });
    return { severity: severity };
  }
  function _plateBlocked(p) { return p < 1 || p > 6 || _plateStatus(p).severity === 'full'; }

  function _dangerous(p) { return p >= 1 && p <= 6 && _plateStatus(p).severity !== 'off'; }

  // The tile within `plate` closest to `neighbor` along the travel axis (y — confirmed
  // constant x, y steps -2 per increasing plate number), keeping the player's current lane
  // (x) so Auto-Play never drifts them into their duo partner's side. neighbor === null
  // means "entering this plate via a forced flee" — see below for how that column is picked.
  function LANE_X() { return Number(_cfg.laneX) || 23; } // stick to this lane only, configurable in Settings
  const EDGE_NEIGHBOR = { 1: 2, 6: 5 }; // the only real neighbour of each dead-end plate
  function _isEdge(p) { return p === 1 || p === 6; }
  function _borderTile(plate, neighbor) {
    const tiles = PLATE_TILES[plate];
    if (neighbor == null) {
      const laneTiles = tiles.filter(function(t) { return t[0] === LANE_X(); });
      const pool = laneTiles.length ? laneTiles : tiles;
      const ys = pool.map(function(t) { return t[1]; });
      let targetY;
      if (EDGE_NEIGHBOR[plate]) {
        // Plate 1/6 are dead ends — never land on the true outer corner, no matter what.
        // Losing the only way back onto the board is worse than any travel-distance saving.
        const realNeighbor = EDGE_NEIGHBOR[plate];
        targetY = realNeighbor < plate ? Math.max.apply(null, ys) : Math.min.apply(null, ys);
      } else {
        // Used to land on whichever column is FARTHEST from where we're coming from, to
        // stay ahead of the roaming warning marker if it kept chasing in the same direction.
        // Reverted: a confirmed death show a flee committed to the far column (1 extra tile
        // = ~0.5s more mid-walk lock), and a fresh danger reignited on the destination plate
        // during exactly that extra window — arriving on the near column instead would have
        // finished the flee before it reignited, free to redirect right when it mattered.
        // The far column's "avoid a second hop later" upside showed up far less often than
        // this "locked an extra 0.5s during a volatile flip-flop" downside cost.
        const minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
        targetY = Math.abs(_selfY - minY) < Math.abs(_selfY - maxY) ? minY : maxY;
      }
      const col = pool.filter(function(t) { return t[1] === targetY; });
      return col.find(function(t) { return t[0] === LANE_X(); }) || col[0] || pool[0];
    }
    const ys = tiles.map(function(t) { return t[1]; });
    // lower plate number = larger y (tegel1 y29-30 ... tegel6 y19-20)
    const targetY = neighbor < plate ? Math.max.apply(null, ys) : Math.min.apply(null, ys);
    const pool = tiles.filter(function(t) { return t[1] === targetY; });
    return pool.find(function(t) { return t[0] === LANE_X(); }) || pool[0];
  }

  function _walkFacing(plate, neighbor, reason, skipCooldown, oneTileOnly, timeStepMs) {
    const now = Date.now();
    let t = _borderTile(plate, neighbor);
    // Tried splitting EVERY move into 1-tile-at-a-time commands for tighter look-ahead —
    // measured slower in practice (a plain 1-tile step took 1.3s instead of the usual
    // ~0.5s), likely hitting the game's own post-arrival "just walked, not yet" rejection
    // window more often by issuing more separate commands. Reverted to one command straight
    // to the full target for everything EXCEPT recenter (oneTileOnly) — see its call site:
    // that one move fully commits across a plate boundary purely for convenience with no
    // adjacent danger forcing it, so trading its speed for a fresh decision point after
    // every hop (instead of being mid-walk-locked for the whole multi-tile journey) is worth
    // it there specifically, unlike for an actual escape where every ms of speed matters.
    // Also tried a fixed 400ms stepping clock for 2+ tile flees specifically — measured
    // slower and choppy (visible pauses), reverted; the full-target reactive send below is
    // what actually moves smoothly for an actual escape.
    if (oneTileOnly || timeStepMs) {
      if (t[0] !== _selfX) t = [_selfX + (t[0] > _selfX ? 1 : -1), _selfY];
      else if (t[1] !== _selfY) t = [t[0], _selfY + (t[1] > _selfY ? 1 : -1)];
    }
    if (t[0] === _selfX && t[1] === _selfY) return; // already there — nothing to send
    const label = 'plate ' + plate + (neighbor != null ? (' facing ' + neighbor) : '') + ' @ ' + t[0] + ',' + t[1] + ' (' + reason + ')';
    // timeStepMs: recenter specifically — nothing dangerous is driving this move, so unlike
    // an actual flee there's no stale-target bounce risk (each call recomputes a fresh
    // 1-tile step from wherever we currently know we are, so a redundant resend just
    // repeats the same next tile instead of diverging toward a stale one). Sending on a
    // fixed ~500ms clock — real per-tile travel time — instead of waiting for the reactive
    // mid-walk-clear confirmation means if a fire appears mid-transit, the very next tick
    // still gets a chance to redirect instead of being locked into a longer, unconfirmed
    // command for however long that happens to take.
    if (timeStepMs) {
      if (now - _lastWalkAt < timeStepMs) {
        _push('SKIP (step wait ' + (timeStepMs - (now - _lastWalkAt)) + 'ms left) ' + label);
        return;
      }
      _walkTo(t[0], t[1]);
      _lastWalkAt = now;
      _lastLabel = label;
      _lastSentX = t[0]; _lastSentY = t[1];
      _autoMoves++;
      _push('STEP ' + label);
      return;
    }
    // Mid-walk: a send in the OPPOSITE direction of the step in flight queues and fires late,
    // walking the avatar back toward a stale target (the 23,29<->23,28 bounce death) — block
    // those until the step lands. But a raw capture of manual play showed a send in the SAME
    // direction just extends the walk seamlessly (server chains it, no startup pause), so a
    // genuinely new same-direction target goes through right away instead of waiting a full
    // tile and then paying the ~0.4s fresh-command startup on top. Re-sending the exact tile
    // already in flight is pointless either way, so that's skipped too.
    let verb = 'AUTO';
    if (_walking) {
      // Exception: a tile that was still deadly when first sent gets silently dropped by
      // the server (confirmed: EXTEND onto a full plate 260ms before it cleared, arrival
      // showed idle instead of chaining), so the send that reacts to it clearing must go
      // out again even though it's the same tile.
      const sameTile = (t[0] === _lastSentX && t[1] === _lastSentY) && !/fire raised/.test(reason);
      const stepDir = _mvY !== null ? Math.sign(_mvY - _selfY) : 0;
      const wantDir = Math.sign(t[1] - _selfY);
      const reversal = stepDir !== 0 && wantDir !== 0 && stepDir !== wantDir;
      if (sameTile || reversal || t[0] !== _selfX) {
        _push('SKIP (mid-walk' + (reversal ? ', reversal' : '') + ') ' + label);
        return;
      }
      verb = 'EXTEND';
    }
    // The cooldown only exists to stop the SAME decision being re-issued needlessly fast —
    // it must never delay a genuinely different one that happens to follow close behind. A
    // confirmed case: the decision flipped from "relocating" to "border toward X" within
    // 0.1s (new real information, not a repeat), yet the new, different target still had to
    // sit out the full 350ms left on the OLD decision's cooldown before it could even send.
    if (!skipCooldown && label === _lastLabel && now - _lastWalkAt < WALK_COOLDOWN_MS) {
      _push('SKIP (cooldown ' + (WALK_COOLDOWN_MS - (now - _lastWalkAt)) + 'ms left) ' + label);
      return;
    }
    _walkTo(t[0], t[1]);
    _lastWalkAt = now;
    _lastLabel = label;
    _lastSentX = t[0]; _lastSentY = t[1];
    _autoMoves++;
    _push(verb + ' ' + label);
  }

  // Whichever of two dangerous neighbours will clear first — phase-aware (a plate already
  // full beats one still warning even if they started the same tick) and using the
  // measured full-duration, not a fixed one. Name kept: it's still "the older fire".
  function _older(a, b) {
    const da = _dangerous(a), db = _dangerous(b);
    if (da && db) return (_expectedClearAt(a) <= _expectedClearAt(b)) ? a : b;
    if (da) return a;
    if (db) return b;
    return null;
  }

  // Full snapshot of what _autoStep saw and decided, logged only when it actually changes
  // (every field, every tick, would be unreadable) — enough to replay any decision exactly.
  let _lastStateSnapshot = '';
  function _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, verdict) {
    const snap = myPlate + '|' + leftDanger + '|' + rightDanger + '|' + farLeftDanger + '|' + farRightDanger + '|' + iAmBurning + '|' + verdict;
    if (snap === _lastStateSnapshot) return;
    _lastStateSnapshot = snap;
    _push('STATE you@' + _selfX + ',' + _selfY + ' plate=' + myPlate + ' burning=' + iAmBurning +
      ' left(' + (myPlate - 1) + ')=' + leftDanger + ' right(' + (myPlate + 1) + ')=' + rightDanger +
      ' far-left(' + (myPlate - 2) + ')=' + farLeftDanger + ' far-right(' + (myPlate + 2) + ')=' + farRightDanger +
      ' -> ' + verdict);
  }

  function _autoStep(reason) {
    if (!_cfg.auto) return;
    if (_selfX === null || _selfY === null) return;
    const myPlate = _plateOfXY(_selfX, _selfY);
    if (myPlate === null) return; // not on the bridge — don't interfere

    const left = myPlate - 1, right = myPlate + 1;
    const leftDanger  = _dangerous(left);
    const rightDanger = _dangerous(right);
    const farLeftDanger  = _dangerous(myPlate - 2);
    const farRightDanger = _dangerous(myPlate + 2);
    const mySeverity  = _plateStatus(myPlate).severity;
    const iAmBurning  = mySeverity !== 'off';

    // Mid-step INTO another plate that's burning: everything below judges by the plate
    // under our feet, but that step can't be cancelled and lands in ~0.5s — so decide as if
    // already there. If the plate beyond it is enterable, extend straight through now
    // (same direction, server chains it) instead of arriving on the fire, only then
    // deciding to flee, and paying a fresh command's startup on top. A confirmed death:
    // recenter step 1->2 sent, plate 2 warned 20ms later, decision stayed "edge-stage
    // toward 2" for the whole 0.5s walk, flee only began on arrival — 0.5s gone.
    if (_walking && _mvX !== null) {
      const mvPlate = _plateOfXY(_mvX, _mvY);
      if (mvPlate !== null && mvPlate !== myPlate && _plateStatus(mvPlate).severity !== 'off') {
        const beyond = mvPlate + (mvPlate - myPlate);
        if (beyond >= 1 && beyond <= 6 && !_plateBlocked(beyond)) {
          _fleeTarget = beyond;
          _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'walking into burning ' + mvPlate + ', extending through to ' + beyond);
          _walkFacing(beyond, _fleeEntryNeighbor(beyond), 'extend through burning ' + mvPlate, true);
          return;
        }
      }
    }

    if (!iAmBurning) _fleeTarget = null; // no longer fleeing — drop any stale commitment

    // Real deaths cluster on the dead-end plates (1/6) specifically because the only
    // available escape gets taken unconditionally, even when the other (currently full,
    // blocking) neighbour is genuinely about to clear and heads back toward the middle
    // instead of deeper into a corner. Only worth gambling on that while still merely
    // 'warn' myself (the confirmed ~1000ms buffer before it can turn full) and only with
    // concrete evidence the blocked side is about to open (the same confirmed ~3s
    // full-duration used for "boxed in, entering") — never a blind guess, and dropped
    // instantly once my own plate goes full, at which point the edge is taken unconditionally.
    // Only worth moving toward the blocked side once it's genuinely close to clearing —
    // starting the race the instant it merely went full (fullFor~0) burns almost the whole
    // ~1000ms warn budget waiting in the wrong direction with nothing to show for it
    // (confirmed: a real death raced toward a target barely 484ms into its ~3000ms full
    // cycle, never got there in time, and had almost no runway left to flee to the edge once
    // it became clear it wasn't clearing after all). Only attempt it once there's concrete
    // evidence it's imminent — the last 900ms of the confirmed ~3000ms full-duration.
    // No fixed "race window" anymore: the feasibility model below decides from actual
    // timing (a fixed last-third window blocked a winnable race for 150ms, then flipped
    // mid-walk — the reversal bounce killed it).
    function _preferNonEdge(openSide, blockedSide) {
      // Once committed to the blocked side, stay committed even after my own plate goes
      // full: a confirmed death had plate 2 go full 2ms before plate 3 (the committed
      // target, one tile away) cleared, and the 'warn'-only gate here flipped the
      // commitment to dead-end 1 (two tiles the other way) — walked back, died on the
      // tile it had already reached. Never walk back from a commitment.
      if (mySeverity !== 'warn' && _fleeTarget !== blockedSide) return false;
      if (!_isEdge(openSide) || _isEdge(blockedSide)) return false;
      if (!_plateFullSince[blockedSide]) return false;
      const typ = _typicalFullMs();
      const now = Date.now();
      const fullFor = now - _plateFullSince[blockedSide];
      if (_fleeTarget !== blockedSide) {
        // Already walking toward the dead-end: flipping now is a reversal — queued by the
        // server and fired late, straight back into the plate we just left (confirmed
        // death: fled to 1, switched to racing 3 150ms later, bounced back onto 2 as it
        // went full). Decide once, on the first tick, via the model below.
        if (_fleeTarget === openSide && _walking) return false;
        // Feasibility, from two near-identical logged races that ended differently:
        //   death   — warn 111.61, far border, 3 cleared 112.57, fresh step off the plate
        //             would have started ~113.14; killed 113.10 (full + 540ms).
        //   survive — warn 206.74, far border, 4 cleared 207.78, step off the plate
        //             started 208.16; kill tick ~208.26 never hit (already stepping).
        // So the kill lands ~500ms after full, and you live if the server has already
        // STARTED your step off the plate by then. Model each step: ~450ms startup for a
        // fresh command, ~500ms per tile, and a second command only chains without startup
        // if its tile was walkable when the first step was still in flight (a send onto a
        // still-full plate is dropped). Refuse the race unless the last step off my plate
        // starts a clear margin before the kill — both cases above were within 100ms of
        // it, which is a coin flip, and a coin flip loses to a guaranteed dead-end.
        const SERVER_START_MS = 450, TILE_MS = 500, KILL_AFTER_FULL_MS = 500, MARGIN_MS = 150;
        const entryY = _borderTile(blockedSide, myPlate)[1]; // first tile of blockedSide on my side
        const tilesToBorder = Math.max(0, Math.abs(entryY - _selfY) - 1); // tiles left on MY plate
        const borderAt = now + (_walking ? 0 : SERVER_START_MS) + tilesToBorder * TILE_MS;
        const clearAt = _expectedClearAt(blockedSide);
        const chains = clearAt <= borderAt - 100; // walkable while the previous step is still in flight
        const lastStepStart = chains ? Math.max(borderAt, now + (_walking ? 0 : SERVER_START_MS))
                                     : Math.max(borderAt, clearAt) + SERVER_START_MS;
        const killAt = (_plateWarnSince[myPlate] || now) + TYPICAL_WARN_MS + KILL_AFTER_FULL_MS;
        const slack = killAt - MARGIN_MS - lastStepStart;
        if (slack < 0) {
          _push('no race to ' + blockedSide + ': last step would start ' + (-slack) + 'ms too late (' + tilesToBorder + ' tiles to border, clears in ' + (clearAt - now) + 'ms, ' + (chains ? 'chained' : 'fresh start') + ')');
          return false;
        }
        _push('race to ' + blockedSide + ' feasible: ' + slack + 'ms slack (' + tilesToBorder + ' tiles to border, clears in ' + (clearAt - now) + 'ms, ' + (chains ? 'chained' : 'fresh start') + ')');
      }
      const nearlyClear = fullFor >= (typ - EARLY_ENTER_MS);
      const verdict = (nearlyClear ? 'entering ' : 'racing ') + blockedSide + ' instead of dead-end ' + openSide + ' (full for ' + fullFor + 'ms)';
      _fleeTarget = blockedSide; // this IS the commitment now, not the dead-end we started from
      _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, verdict);
      // Once actually entering, land on the column we'll actually want to be standing on
      // (same look-ahead as a normal flee) rather than always the one nearest myPlate.
      _walkFacing(nearlyClear ? blockedSide : myPlate, nearlyClear ? _fleeEntryNeighbor(blockedSide) : blockedSide, verdict, true);
      return true;
    }

    // Always land on target's column AWAY from myPlate: myPlate is on fire RIGHT NOW (that's
    // the whole reason we're fleeing), so its confirmed ~1-3s burn means the column touching
    // it is the one we'd have to walk away from again the moment anything else goes wrong.
    // The extra tile this costs is spent entirely on the already-safe target plate — we're
    // off the burning one after the first tile either way — so it buys better positioning
    // for the next escape at no extra exposure to the fire we're actually running from.
    // Only exception: the far side has its own known danger (or just cleared, same
    // reignition risk), in which case facing back toward myPlate really is the safer bet.
    function _fleeEntryNeighbor(target) {
      if (_isEdge(target)) return null; // dead end: only one real neighbour, let the existing corner-safe logic in _borderTile handle it
      const otherSide = target > myPlate ? target + 1 : target - 1;
      if (_recentlyCleared(otherSide)) return myPlate; // likely to re-ignite fresh — the plate we're leaving will clear before it
      // Both sides of target burning: face whichever clears first (same rule as pinched) —
      // that's the side the NEXT escape will most likely go, so land already facing it
      // instead of blindly hugging the plate we just left.
      if (_dangerous(otherSide)) return _older(myPlate, otherSide) === otherSide ? otherSide : myPlate;
      return otherSide;
    }

    if (iAmBurning) {
      // Must leave now — bypass the normal cooldown, standing still here is fatal.
      const leftEnterable  = left  >= 1 && !_plateBlocked(left);
      const rightEnterable = right <= 6 && !_plateBlocked(right);
      if (leftEnterable && rightEnterable) {
        let target;
        // A flee already committed (and, since flees send instantly, already in flight
        // server-side) is never abandoned for the other side as long as it's still
        // enterable — not on a re-flagged 'warn', and not because our own plate went full
        // and the other side now measures a tile closer. A confirmed death did exactly
        // the latter: flee to 3 sent, 0.46s later own plate went full, "closest wins"
        // reversed toward the dead-end while the server was already walking the other
        // way. Distance already being travelled counts; a reversal throws it away.
        if (_fleeTarget === left && leftEnterable) target = left;
        else if (_fleeTarget === right && rightEnterable) target = right;
        else if (mySeverity === 'full') {
          // No commitment yet and already igniting under me RIGHT NOW — no buffer left to
          // be picky about dead-ends. Every prior "didn't make it in time" death came down
          // to not enough tiles covered before the ~0.3-0.5s post-ignition window closed.
          // Closest real escape wins, dead-end or not.
          const leftTile = _borderTile(left, myPlate), rightTile = _borderTile(right, myPlate);
          const leftDist = Math.abs(_selfY - leftTile[1]), rightDist = Math.abs(_selfY - rightTile[1]);
          target = leftDist <= rightDist ? left : right;
        }
        // A "dangerous" side here can only be 'warn', never 'full' (full would be blocked,
        // not enterable) — meaning it hasn't actually ignited yet. The middle is the
        // generally safest place on this bridge (shortest distance to either escape route
        // whenever the NEXT thing ignites), so a merely-warn side that's more central is
        // still the better long-term bet than a totally-clear side that's farther out —
        // same reasoning as _preferNonEdge, but for an even safer case: nothing here is
        // actually on fire yet, so no need to wait for a RACE_WINDOW at all.
        else if (!leftDanger && rightDanger) target = (Math.abs(right - 3.5) < Math.abs(left - 3.5)) ? right : left;
        else if (!rightDanger && leftDanger) target = (Math.abs(left - 3.5) < Math.abs(right - 3.5)) ? left : right;
        else if (!leftDanger && !rightDanger) {
          if (_isEdge(left) !== _isEdge(right)) {
            // One is a dead end, the other isn't — center-ward wins regardless of which
            // one happened to clear more recently. A confirmed death picked the dead end
            // here purely because the center-ward option had JUST cleared: reignition risk
            // on a recently-cleared plate is a far smaller problem than getting stuck in a
            // dead end later, so that distinction must never override this one.
            target = _isEdge(left) ? right : left;
          } else {
            // Both the same "edge-ness" — a JUST-cleared one is still a worse bet than one
            // that's been calm for a while (same reignition risk _recentlyCleared already
            // guards elsewhere). Only fall back to center-distance when that doesn't
            // distinguish them either.
            const leftFresh = _recentlyCleared(left), rightFresh = _recentlyCleared(right);
            if (leftFresh !== rightFresh) target = leftFresh ? right : left;
            else target = Math.abs(left - 3.5) < Math.abs(right - 3.5) ? left : right;
          }
        }
        else target = _older(left, right); // both merely warning — flee toward whichever clears first
        _fleeTarget = target;
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'flee to ' + target + ' (both sides enterable)');
        _walkFacing(target, _fleeEntryNeighbor(target), 'flee ' + reason, true);
        return;
      }
      if (leftEnterable)  {
        if (_preferNonEdge(left, right)) return;
        _fleeTarget = left;
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'flee to ' + left + ' (only side enterable)');
        _walkFacing(left, _fleeEntryNeighbor(left), 'flee ' + reason, true); return;
      }
      if (rightEnterable) {
        if (_preferNonEdge(right, left)) return;
        _fleeTarget = right;
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'flee to ' + right + ' (only side enterable)');
        _walkFacing(right, _fleeEntryNeighbor(right), 'flee ' + reason, true); return;
      }

      // Boxed in on both sides (both neighbours are actively deadly, or an edge with its
      // only neighbour blocked): aim for whichever will clear first. Reacting to the real
      // "raised back up" event is the primary path, and target the real entry tile on the
      // OTHER plate from the very start rather than parking at our own border first — a
      // confirmed death showed the cost of that intermediate stop: my own plate is ALSO
      // full while boxed in, so waiting at my own border is exactly as dangerous as heading
      // straight for the real target, but it adds a fresh command boundary (and the ~0.3-
      // 0.5s server startup delay every fresh command pays) right before the crossing that
      // actually matters, right when there's the least time to spare.
      const target = _older(left, right);
      if (target !== null) {
        const fullFor = _plateFullSince[target] ? (Date.now() - _plateFullSince[target]) : 0;
        const verdict = 'boxed in, entering ' + target + ' (full for ' + fullFor + 'ms)';
        _fleeTarget = target;
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, verdict);
        // Stage on MY border facing the target right away (so the crossing is one tile),
        // then start spamming the real entry in the last EARLY_ENTER_MS of the expected
        // full-duration — a fresh command pays ~0.4s server startup, so sending 300ms early
        // lands on the target ~0.6s after it clears, never before. Until then, sending the
        // entry achieves nothing (target isn't clearing sooner for being asked more), and
        // the real "raised back up" event gets an instant reaction from the branches above.
        if (fullFor >= _typicalFullMs() - EARLY_ENTER_MS) _walkFacing(target, _fleeEntryNeighbor(target), verdict, true);
        else _walkFacing(myPlate, target, 'boxed in, staging toward ' + target);
      } else {
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'boxed in, nothing enterable');
      }
      return;
    }

    // Not currently burning, but MY OWN plate only just went safe again (< RECENT_CLEAR_MS
    // ago) — a plate that just cleared has been observed re-igniting straight to deadly
    // within ~20ms, no usable warning at all. Don't settle here; move to a calmer neighbour
    // (one that's neither dangerous nor itself a recent flip-flopper) if one's available.
    if (_recentlyCleared(myPlate)) {
      const calmSides = [left, right].filter(function(p) {
        return p >= 1 && p <= 6 && !_dangerous(p) && !_recentlyCleared(p);
      });
      if (calmSides.length) {
        const target = calmSides.length === 1 ? calmSides[0]
          : (Math.abs(calmSides[0] - 3.5) < Math.abs(calmSides[1] - 3.5) ? calmSides[0] : calmSides[1]);
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'own plate just cleared, moving to calmer ' + target);
        _walkFacing(target, null, 'plate ' + myPlate + ' just cleared, relocating', true);
        return;
      }
      // No calmer neighbour available (they're dangerous or also recent flip-floppers) —
      // nothing better to do than fall through to the normal checks below.
    }

    if (leftDanger && rightDanger) {
      // Not burning yet, but pinched between two dangers: sit at the border facing
      // whichever will clear first, ready to step straight in.
      const target = _older(left, right);
      _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'pinched, stage toward ' + target);
      _walkFacing(myPlate, target, 'pinched, staging toward ' + target);
      return;
    }
    if (leftDanger || rightDanger) {
      const dangerSide = leftDanger ? left : right;
      const safeSide = leftDanger ? right : left;
      const safeSideValid = safeSide >= 1 && safeSide <= 6;
      const farSafeDanger = leftDanger ? farRightDanger : farLeftDanger;
      if (safeSideValid && !_isEdge(safeSide) && Math.abs(safeSide - 3.5) < Math.abs(myPlate - 3.5)
          && !farSafeDanger && !_recentlyCleared(safeSide)) {
        // The danger is BEHIND me and the plate ahead is calm, non-edge, closer to the
        // middle, with nothing burning beyond it either: don't just face away — actually
        // walk in, one paced tile at a time (same as recenter, so a fire appearing mid-
        // transit can still redirect). Confirmed: sat on 2's border with 3 for seconds while
        // 3 and 4 were both clear because plate 1 was burning behind it, then got caught
        // there when 3 warned. Middle is the safest place to be; a fire behind is no reason
        // to stay out of it.
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'recenter toward ' + safeSide + ' (danger behind on ' + dangerSide + ')');
        _walkFacing(safeSide, myPlate, 'recenter', false, false, RECENTER_STEP_MS);
      } else if (safeSideValid) {
        // Only one side is dangerous and I'm not on fire: no reason to actually leave this
        // plate, just stand at the border facing away from the trouble. Crossing all the way
        // over is wasted movement when standing pat here is already fine.
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'border toward ' + safeSide);
        _walkFacing(myPlate, safeSide, 'border toward ' + safeSide + ' (danger on ' + dangerSide + ')');
      } else {
        // Edge plate (1 or 6) whose ONLY real neighbour is the dangerous one — there is no
        // safe side to face. Do NOT invent one (that resolves to the true dead-end corner,
        // which must never be targeted); stage toward the real neighbour instead, ready to
        // dash in the instant it clears.
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'edge-stage toward ' + dangerSide);
        _walkFacing(myPlate, dangerSide, 'edge-staging toward ' + dangerSide + ' (only neighbour, no dead-end)');
      }
      return;
    }

    // Nothing adjacent, but the fire is 2 plates out on exactly one side: lean toward that
    // border of my OWN plate — still not worth crossing over, just worth already facing the
    // right way before it becomes an immediate neighbour. Never lean toward a dead end (1/6)
    // for this, though — a confirmed death leaned all the way toward the edge to pre-face a
    // merely-2-plates-out, non-critical danger, landing on the wrong (dead-end) side right
    // before a real emergency hit elsewhere, one tile short of making it. A distant, not-yet-
    // adjacent danger is never worth trading position quality for.
    // Also never lean toward a plate that JUST cleared — a confirmed back-and-forth: leaned
    // toward a plate 0.46s after it cleared, it re-ignited, and the very next tick walked
    // straight back. Lean is a low-value pre-position; not worth a round trip on a coin flip.
    if (farLeftDanger !== farRightDanger) {
      const awaySide = farLeftDanger ? right : left;
      if (awaySide >= 1 && awaySide <= 6 && !_isEdge(awaySide) && !_recentlyCleared(awaySide)) {
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'lean toward ' + awaySide);
        _walkFacing(myPlate, awaySide, 'lean toward ' + awaySide + ' (distance-2 danger)');
        return;
      }
    }

    // Nothing dangerous nearby at all: drift back toward the middle (3/4) so both escape
    // directions stay open for whatever comes next — only ever into a fully 'off' plate
    // (leftDanger/rightDanger already false here, so towardMiddle is guaranteed off). But
    // "off" here only means no fire tracked THIS instant — a plate that just cleared has
    // been observed re-igniting within ~20-1000ms (the same flip-flop _recentlyCleared
    // already guards against for the plate under our own feet). Still fine to head that way,
    // just don't fully commit onto it yet: stage at our OWN border facing it instead of
    // walking all the way in, so a re-ignition mid-walk leaves us still standing on the
    // (actually calm) plate we started from rather than arriving right as it goes full.
    if (myPlate !== 3 && myPlate !== 4) {
      const towardMiddle = myPlate < 3.5 ? right : left;
      if (_recentlyCleared(towardMiddle)) {
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'recenter toward ' + towardMiddle + ' (staging, just cleared)');
        _walkFacing(myPlate, towardMiddle, 'recenter staging toward ' + towardMiddle + ' (just cleared)');
      } else {
        _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'recenter toward ' + towardMiddle);
        _walkFacing(towardMiddle, myPlate, 'recenter', false, false, RECENTER_STEP_MS);
      }
      return;
    }

    _logState(myPlate, leftDanger, rightDanger, farLeftDanger, farRightDanger, iAmBurning, 'idle, nothing to do');
  }

  // A single tile has been observed to take up to 2.33s on a bad server tick (and still
  // land); 3s without any position update while supposedly mid-walk means the step was
  // dropped, not slow. Unlock, or every send (including the spam that gets us through a
  // clearing fire) stays blocked. Not lower: unlocking a step that's merely slow lets a
  // reversal through mid-walk, which is the bounce this gate exists to prevent.
  const STALE_WALK_MS = 3000;
  setInterval(function() {
    if (!_cfg.auto) return;
    if (_walking && Date.now() - _walkingSince > STALE_WALK_MS) {
      _walking = false; _mvX = null; _mvY = null;
      _push('mid-walk stale (no position update for ' + STALE_WALK_MS + 'ms) — unlocking');
    }
    _autoStep('poll');
  }, 100);

  // ── panel ──────────────────────────────────────────────────────────────────
  function init() {
    const style = document.createElement('style');
    style.textContent = [
      '#__fr{position:fixed;top:16px;right:16px;width:300px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__fr *{box-sizing:border-box}',
      '.__fr_card_outer{background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb;display:flex;flex-direction:column}',
      '.__fr_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__fr_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__fr_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__fr_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__fr_close:hover{color:#eceefb}',
      '.__fr_body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:8px}',

      '#__fr_status{border-radius:9px;padding:9px 12px;font:800 12px system-ui;text-align:center;letter-spacing:.3px;background:#1c1e2a;color:#82849a;border:1px solid #23252f}',
      '#__fr_status.safe{background:rgba(46,204,113,0.12);color:#2ecc71;border-color:rgba(46,204,113,0.28)}',
      '#__fr_status.auto{background:rgba(108,124,255,0.14);color:#A6B0FF;border-color:rgba(108,124,255,0.32)}',
      '#__fr_status.danger{background:rgba(231,76,60,0.18);color:#e74c3c;border-color:rgba(231,76,60,0.4)}',

      '#__fr_line{display:flex;gap:5px;justify-content:space-between}',
      '.__fr_slot{flex:1;display:flex;flex-direction:column;align-items:center;gap:4px}',
      '.__fr_dot{width:100%;aspect-ratio:1;border-radius:7px;background:#1c1e2a;border:2px solid #3a3c4a;display:flex;align-items:center;justify-content:center;font:800 11px monospace;color:#82849a;transition:background .1s,border-color .1s}',
      '.__fr_dot.warn{background:rgba(230,126,34,.28);border-color:#e67e22;color:#e67e22}',
      '.__fr_dot.full{background:#e74c3c;border-color:#e74c3c;color:#0A0B10;box-shadow:0 0 10px rgba(231,76,60,.6)}',
      '.__fr_dot.me{box-shadow:0 0 0 2px #6C7CFF inset}',
      '.__fr_ylabel{font:700 9px/1 monospace;color:#5c5e6b}',
      '.__fr_ylabel.warn{color:#e67e22}',
      '.__fr_ylabel.full{color:#e74c3c}',

      '.__fr_card{background:#1c1e2a;border-radius:8px;padding:8px 12px;border:1px solid #23252f;display:flex;flex-direction:column;gap:5px}',
      '.__fr_row{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.__fr_label{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#5c5e6b}',
      '.__fr_val{font:600 11px monospace;color:#eceefb}',

      '.__fr_btn{border:none;border-radius:8px;font-size:12px;font-weight:800;padding:9px;cursor:pointer;width:100%}',
      '.__fr_btn_on{background:rgba(231,76,60,0.15);color:#e74c3c}',
      '.__fr_btn_on:hover{background:rgba(231,76,60,0.28)}',
      '.__fr_btn_off{background:#A6B0FF;color:#0A0B10}',
      '.__fr_btn_off:hover{filter:brightness(1.08)}',

      '.__fr_in{width:100px;font-size:10px;font-family:monospace;padding:3px 6px;border:1px solid #23252f;border-radius:6px;background:#0A0B10;color:#eceefb;outline:none;text-align:right}',
      '.__fr_in:focus{border-color:#6C7CFF}',

      'details.__fr_more{background:#1c1e2a;border-radius:8px;border:1px solid #23252f;overflow:hidden}',
      'details.__fr_more summary{padding:7px 12px;cursor:pointer;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#5c5e6b;list-style:none}',
      'details.__fr_more summary::-webkit-details-marker{display:none}',
      'details.__fr_more[open] summary{border-bottom:1px solid #23252f}',
      '.__fr_more_body{padding:8px 12px;display:flex;flex-direction:column;gap:6px}',

      '#__fr_deaths{max-height:60px;overflow-y:auto;display:flex;flex-direction:column;gap:3px}',
      '.__fr_mini{font:600 10px monospace;color:#82849a;background:#0A0B10;border-radius:5px;padding:3px 6px}',
      '#__fr_logbox{height:140px;overflow:auto;background:#0A0B10;border:1px solid #23252f;border-radius:8px;padding:6px 8px}',
      '#__fr_log{margin:0;font:400 9.5px/1.45 monospace;color:#82849a;white-space:pre;user-select:text}',
      '.__fr_minibtn{border:none;border-radius:6px;font-size:10px;font-weight:600;padding:3px 8px;cursor:pointer;background:#23252f;color:#eceefb}',
      '.__fr_minibtn:hover{filter:brightness(1.15)}',
    ].join('');
    document.head.appendChild(style);

    const fr = document.createElement('div');
    fr.id = '__fr';
    fr.style.display = 'none';
    fr.innerHTML =
      '<div class="__fr_card_outer">' +
        '<div class="__fr_hdr" id="__fr_hdr">' +
          '<span class="__fr_eyebrow">Gheloo</span>' +
          '<span class="__fr_title">Fire Rush</span>' +
          '<span class="__fr_close" id="__fr_close">&times;</span>' +
        '</div>' +
        '<div class="__fr_body">' +
          '<div id="__fr_status" class="safe">safe</div>' +
          '<div id="__fr_line"></div>' +
          '<button id="__fr_auto" class="__fr_btn __fr_btn_off">Start Auto-Play</button>' +
          '<div class="__fr_card">' +
            '<div class="__fr_row"><span class="__fr_label">You</span><span class="__fr_val" id="__fr_you">—</span></div>' +
            '<div class="__fr_row"><span class="__fr_label">Auto-moves</span><span class="__fr_val" id="__fr_moves">0</span></div>' +
          '</div>' +
          '<div class="__fr_card">' +
            '<div class="__fr_row"><span class="__fr_label">Deaths</span><span class="__fr_val" id="__fr_deathcount">0</span></div>' +
            '<div id="__fr_deaths"></div>' +
          '</div>' +
          '<details class="__fr_more">' +
            '<summary>Settings</summary>' +
            '<div class="__fr_more_body">' +
              '<div class="__fr_row"><div style="display:flex;flex-direction:column;gap:2px"><span class="__fr_label">Warning typeId</span><span style="font-size:9px;color:#82849a">move NOW when this appears</span></div>' +
                '<input id="__fr_smalltypeid" class="__fr_in" type="text" placeholder="886737985"></div>' +
              '<div class="__fr_row"><div style="display:flex;flex-direction:column;gap:2px"><span class="__fr_label">Deadly typeId</span><span style="font-size:9px;color:#82849a">plate blocked while present, safe again once it moves off</span></div>' +
                '<input id="__fr_bigtypeid" class="__fr_in" type="text" placeholder="779309"></div>' +
              '<div class="__fr_row"><div style="display:flex;flex-direction:column;gap:2px"><span class="__fr_label">Lane x</span><span style="font-size:9px;color:#82849a">the x column Auto-Play walks on (23 or 24)</span></div>' +
                '<input id="__fr_lanex" class="__fr_in" type="text" placeholder="23"></div>' +
              '<button class="__fr_btn __fr_btn_off" id="__fr_recal" style="padding:6px">Reset detection</button>' +
            '</div>' +
          '</details>' +
          '<details class="__fr_more">' +
            '<summary>Log</summary>' +
            '<div class="__fr_more_body">' +
              '<div class="__fr_row"><span></span><div style="display:flex;gap:5px"><button class="__fr_minibtn" id="__fr_copy">copy</button><button class="__fr_minibtn" id="__fr_clear">clear</button></div></div>' +
              '<div id="__fr_logbox"><pre id="__fr_log"></pre></div>' +
            '</div>' +
          '</details>' +
        '</div>' +
      '</div>';
    document.body.appendChild(fr);

    window.__ghk_makeDraggable(fr, fr.querySelector('#__fr_hdr'), '__ghk_fr_pos', function(e) { return e.target.id === '__fr_close'; });
    fr.querySelector('#__fr_close').addEventListener('click', function() { fr.style.display = 'none'; _open = false; });

    const smallIn = fr.querySelector('#__fr_smalltypeid');
    smallIn.value = _cfg.smallTypeId;
    smallIn.addEventListener('change', function() { _cfg.smallTypeId = this.value.trim(); _saveCfg(); _reset('small typeId changed'); });
    const bigIn = fr.querySelector('#__fr_bigtypeid');
    bigIn.value = _cfg.bigTypeId;
    bigIn.addEventListener('change', function() { _cfg.bigTypeId = this.value.trim(); _saveCfg(); _reset('big typeId changed'); });
    const laneIn = fr.querySelector('#__fr_lanex');
    laneIn.value = _cfg.laneX;
    laneIn.addEventListener('change', function() {
      const v = parseInt(this.value.trim(), 10);
      _cfg.laneX = (v === 23 || v === 24) ? v : 23;
      this.value = _cfg.laneX;
      _saveCfg();
      _push('lane x set to ' + _cfg.laneX);
    });
    fr.querySelector('#__fr_recal').addEventListener('click', function() { _reset('manual'); });

    const autoBtn = fr.querySelector('#__fr_auto');
    function _syncAutoBtn() {
      autoBtn.textContent = _cfg.auto ? 'Stop Auto-Play' : 'Start Auto-Play';
      autoBtn.className = _cfg.auto ? '__fr_btn __fr_btn_on' : '__fr_btn __fr_btn_off';
    }
    _syncAutoBtn();
    autoBtn.addEventListener('click', function() {
      _cfg.auto = !_cfg.auto;
      _saveCfg();
      _syncAutoBtn();
      _push(_cfg.auto ? '-- Auto-Play ON --' : '-- Auto-Play OFF --');
    });

    fr.querySelector('#__fr_copy').addEventListener('click', function() {
      const btn = this;
      // Copies only the tail — long rounds blow way past what fits in a pasted message, and
      // the interesting part (right before a death) is always at the end, not the start.
      const MAX_COPY_CHARS = 45000;
      const full = _log.join('\n');
      const text = full.length > MAX_COPY_CHARS ? '...(trimmed to last ' + MAX_COPY_CHARS + ' chars)...\n' + full.slice(-MAX_COPY_CHARS) : full;
      navigator.clipboard.writeText(text).catch(function() {});
      btn.textContent = '✓';
      setTimeout(function() { btn.textContent = 'copy'; }, 1200);
    });
    fr.querySelector('#__fr_clear').addEventListener('click', function() { _log.length = 0; render(); });

    const statusEl = fr.querySelector('#__fr_status');
    const lineEl   = fr.querySelector('#__fr_line');
    const logEl    = fr.querySelector('#__fr_log');
    const logBox   = fr.querySelector('#__fr_logbox');

    function render() {
      if (!_open) return;
      const myPlate = _selfX !== null ? _plateOfXY(_selfX, _selfY) : null;
      const now = Date.now();

      let html = '';
      for (let p = 1; p <= 6; p++) {
        const st = _plateStatus(p).severity; // 'off' (grey) | 'warn' (orange) | 'full' (red)
        const cls = ['__fr_dot'];
        const labelCls = ['__fr_ylabel'];
        let sub = String(p);
        if (st === 'warn') {
          cls.push('warn'); labelCls.push('warn');
          sub = Math.max(0, (TYPICAL_WARN_MS - (now - _plateWarnSince[p])) / 1000).toFixed(1) + 's';
        } else if (st === 'full') {
          cls.push('full'); labelCls.push('full');
          sub = Math.max(0, (_typicalFullMs() - (now - _plateFullSince[p])) / 1000).toFixed(1) + 's';
        }
        if (p === myPlate) cls.push('me');
        html += '<div class="__fr_slot"><div class="' + cls.join(' ') + '">' + p + '</div><span class="' + labelCls.join(' ') + '">' + sub + '</span></div>';
      }
      lineEl.innerHTML = html;

      const danger = myPlate !== null && _plateStatus(myPlate).severity !== 'off';
      statusEl.className = '';
      if (danger) { statusEl.classList.add('danger'); statusEl.textContent = _cfg.auto ? 'FIRE ON YOUR PLATE — evading' : 'FIRE ON YOUR PLATE — MOVE'; }
      else if (_cfg.auto) { statusEl.classList.add('auto'); statusEl.textContent = 'AUTO-PLAY ACTIVE'; }
      else { statusEl.classList.add('safe'); statusEl.textContent = 'safe'; }

      fr.querySelector('#__fr_you').textContent = (_selfX === null ? '—' : _selfX + ',' + _selfY) + (myPlate !== null ? '  (plate ' + myPlate + ')' : '  (off bridge)');
      fr.querySelector('#__fr_moves').textContent = _autoMoves;

      fr.querySelector('#__fr_deathcount').textContent = _deaths.length;
      fr.querySelector('#__fr_deaths').innerHTML = _deaths.length
        ? _deaths.map(function(d) { return '<div class="__fr_mini">plate ' + esc(d.plate) + '  @ ' + esc(d.x) + ',' + esc(d.y) + '</div>'; }).join('')
        : '<div class="__fr_mini" style="color:#5c5e6b">none yet</div>';

      const atBottom = logBox.scrollTop + logBox.clientHeight >= logBox.scrollHeight - 20;
      logEl.textContent = _log.join('\n');
      if (atBottom) logBox.scrollTop = logBox.scrollHeight;
    }

    window.__fr_render = function() { _open = true; render(); };

    setInterval(function() { if (_open) render(); }, 200);

    _findSelf();
    _push('Fire Rush ready — warning=' + (_cfg.smallTypeId || '(none)') + ' deadly=' + (_cfg.bigTypeId || '(none)'));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(init); });
  else window.__ghk_ready(init);
})();

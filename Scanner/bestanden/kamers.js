// Farm accounts that move from room to room: 2-3 together in the busiest open rooms.
//
// The hotel page stays in its reception view and never learns that the account is in a room: we send
// the room request ourselves and keep the answers. Measured 2026-12-28: after OpenFlatConnection the
// avatar stands in the room, while furniture and people are only sent after GetHeightMap, which we
// never ask. Entering then costs ~3 KB, and a room with 22 people ~1.6 MB per hour.

// Runs in the page (after the hotel has loaded).
export function pageRust() {
  if (window.__ghk_rust) return true;
  const ids = (dir) => { const m = {}; for (const k in window.PKT[dir]) m[window.shortName(window.PKT[dir][k], dir)] = +k; return m; };
  const IN = ids('IN'), OUT = ids('OUT');
  if (!IN.RoomReady || !OUT.OpenFlatConnection || !OUT.NewNavigatorSearch) return false;
  // Kept from the client and from the other Gheloo tools
  const ROOM = new Set(['YouAreOwner', 'Users', 'LoadWiredToolPreferences', 'RoomRating', 'RoomEntryInfo', 'OpenConnection', 'OpenConnectionConfirmation', 'YouAreController',
    'YouAreNotController', 'YoutubeDisplayPlaylists', 'FloorHeightMap', 'Items', 'ObjectsDataUpdate', 'UserUpdate', 'Objects', 'RoomEvent', 'PetFigureUpdate', 'RoomReady',
    'HabboGroupBadges', 'RoomProperty', 'UserRemove', 'HeightMap', 'HeightMapUpdate', 'RoomVisualizationSettings', 'AvatarEffect', 'Chat', 'Shout', 'Whisper', 'UserTyping',
    'Dance', 'Expression', 'CarryObject', 'Sleep', 'UserChange', 'UserNameChanged', 'ObjectAdd', 'ObjectUpdate', 'ObjectRemove', 'ObjectDataUpdate', 'ItemAdd', 'ItemUpdate', 'ItemRemove',
    'ItemDataUpdate', 'SlideObjectBundle', 'WiredMovements', 'DiceValue', 'RoomEntryTile', 'FurnitureAliases', 'CloseConnection', 'CantConnect', 'Doorbell',
    'FlatAccessDenied', 'RoomForward', 'NavigatorSearchResultBlocks', 'GenericError'].map((n) => IN[n]).filter((x) => x !== undefined));
  // The only things the hotel page itself still gets. The LTD Sniper reads along before this.
  const CLIENT = new Set(Object.keys(IN).filter((n) => /^(Ping|Latency|CreditBalance|ActivityPoints|HabboActivityPointNotification|UserObject|UserRights|DisconnectReason)/.test(n)).map((n) => IN[n]));
  const S = { room: 0, me: null, asleep: false, out: '', outAt: 0, error: 0 };
  let wait = null, nav = null;
  const answer = (v) => { if (wait) { const w = wait; wait = null; w(v); } };
  const leave = (why) => { if (S.room) { S.out = why; S.outAt = Date.now(); } S.room = 0; S.me = null; S.asleep = false; };
  window.__ghk_stil = (raw, h) => {
    if (!ROOM.has(h)) return false;
    try {
      const d = new DataView(raw);
      if (h === IN.RoomReady) { const p = window.PacketParsers.IN.RoomReady(raw); if (p) { S.room = p.roomId; S.me = null; S.asleep = false; S.error = 0; answer({ ok: true, room: p.roomId }); } }
      else if (h === IN.Users) { if (S.me === null) { const p = window.PacketParsers.IN.Users(raw), u = p && p.users.find((x) => x.name === window._selfName); if (u) S.me = u.index; } }
      else if (h === IN.Sleep) { if (S.me !== null && d.getInt32(6) === S.me) S.asleep = d.getUint8(10) !== 0; }
      else if (h === IN.GenericError) S.error = d.getInt32(6);
      else if (h === IN.CloseConnection) { if (!wait) leave(S.error === 4008 ? 'gekickt' : 'uit de kamer gezet'); }
      else if (h === IN.CantConnect) { const c = d.getInt32(6); answer({ ok: false, why: c === 1 ? 'vol' : c === 4 ? 'verbannen' : 'geweigerd (' + c + ')' }); }
      else if (h === IN.Doorbell || h === IN.FlatAccessDenied) answer({ ok: false, why: 'op slot' });
      else if (h === IN.NavigatorSearchResultBlocks && nav) { const n = nav; nav = null; n(window.PacketParsers.IN.NavigatorSearchResultBlocks(raw)); }
    } catch (e) { /* one odd message is no reason to stop */ }
    return true;
  };
  window._incomingManipulators.push((raw, h) => (CLIENT.has(h) ? undefined : { block: true }));
  // Nothing moves on screen any more: one picture per second is plenty
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 1000);
  window.cancelAnimationFrame = (t) => clearTimeout(t);
  const send = (n, e) => window.sendPacket('OUT', OUT[n], e || '');
  window.__ghk_rust = {
    state: () => ({ room: S.room, asleep: S.asleep, out: S.out, outAt: S.outAt }),
    async enter(id) {
      if (wait) return { ok: false, why: 'bezig' };
      const p = new Promise((r) => { wait = r; });
      S.error = 0;
      send('OpenFlatConnection', '{i:' + id + '}{s:""}');
      const t = setTimeout(() => answer({ ok: false, why: 'geen antwoord' }), 8000);
      const r = await p; clearTimeout(t);
      if (!r.ok) { leave(''); send('Quit'); }
      return r;
    },
    // Counts as being active, nobody sees more than a turned head
    wake() { if (S.room) send('LookTo', '{i:' + Math.floor(Math.random() * 20) + '}{i:' + Math.floor(Math.random() * 20) + '}'); },
    async rooms() {
      const p = new Promise((r) => { nav = r; });
      send('NewNavigatorSearch', '{s:"hotel_view"}{s:""}');
      const t = setTimeout(() => { if (nav) { const n = nav; nav = null; n(null); } }, 6000);
      const res = await p; clearTimeout(t);
      const m = new Map();
      if (res) for (const b of res.blocks) for (const r of b.rooms) m.set(r.flatId, { id: r.flatId, name: r.roomName, users: r.userCount, max: r.maxUserCount, door: r.doorMode });
      return [...m.values()];
    },
  };
  return true;
}

// Groups of `per` people; a leftover of one joins others so that nobody stands alone if it can be helped.
export function groups(n, per) {
  const g = []; let left = n;
  while (left > 0) { const k = left === per + 1 && per > 2 ? per - 1 : Math.min(per, left); g.push(k); left -= k; }
  if (per === 2 && g.length > 1 && g[g.length - 1] === 1) { g.pop(); g[g.length - 1] = 3; }
  return g;
}

export class Rotor {
  // clients() -> farm clients that are ready; opts() -> { on, minutes, per, skip: [ids] }
  constructor({ clients, opts, log, key, now = Date.now, random = Math.random }) {
    Object.assign(this, { clients, opts, log, key, now, random });
    this.at = new Map();     // account -> { room, name, moveAt, busy, wakeAt, seen: [ids] }
    this.avoid = new Map();  // room id -> not before this time
    this.rooms = []; this.roomsAt = 0; this.nextAt = 0; this.busy = false;
  }
  slot(c) { const k = this.key(c); if (!this.at.has(k)) this.at.set(k, { room: 0, name: '', moveAt: 0, wakeAt: 0, seen: [], c }); const s = this.at.get(k); s.c = c; return s; }
  count(id, not) { let n = 0; for (const s of this.at.values()) if (s !== not && s.room === id) n++; return n; }
  // Open rooms with space, busiest first; our own accounts do not make a room busy
  list(o) {
    const t = this.now();
    return this.rooms.filter((r) => r.door === 0 && !o.skip.includes(r.id) && !((this.avoid.get(r.id) || 0) > t))
      .map((r) => ({ ...r, others: Math.max(0, r.users - this.count(r.id)) }))
      .filter((r) => r.others > 0 && r.users + o.per <= r.max)
      .sort((a, b) => b.others - a.others);
  }
  // A new room for everybody
  plan(live, o) {
    const mix = live.map((c) => [this.random(), this.slot(c)]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const free = this.list(o), t = this.now(); let i = 0;
    const ours = new Set([...this.at.values()].map((s) => s.room)); // the group in there leaves a bit later
    for (const n of groups(mix.length, o.per)) {
      const g = mix.slice(i, i + n); i += n;
      // the busiest room nobody of this group was in lately; otherwise the one visited longest ago
      const age = (r) => Math.max(...g.map((s) => s.seen.indexOf(r.id) + 1));
      const best = (l) => l.reduce((a, b) => (!a || age(b) < age(a) ? b : a), null);
      const r = best(free.filter((x) => !ours.has(x.id))) || best(free);
      if (!r) { for (const s of g) if (!s.room) s.moveAt = 0; continue; } // fewer rooms than groups: stay where you are
      free.splice(free.indexOf(r), 1);
      for (const s of g) if (s.room !== r.id) this.send(s, r, t + (s.room ? this.random() * Math.min(60000, o.minutes * 15000) : this.random() * 8000));
    }
  }
  send(s, r, when) { s.room = r.id; s.name = r.name; s.moveAt = when; s.seen = [...s.seen.filter((x) => x !== r.id), r.id].slice(-6); }
  // One account needs a place: complete a group first, else the busiest room without us
  place(s, o, after) {
    const old = s.room; s.room = 0;
    const all = this.list(o).filter((r) => r.id !== old);
    const r = all.find((x) => { const n = this.count(x.id, s); return n > 0 && n < o.per && !s.seen.includes(x.id); })
      || all.find((x) => !this.count(x.id, s) && !s.seen.includes(x.id)) || all.find((x) => this.count(x.id, s) < o.per);
    if (r) this.send(s, r, this.now() + after); else s.moveAt = 0;
    return !!r;
  }
  async refresh(live) {
    if (this.now() - this.roomsAt < 60000) return;
    const c = live.find((x) => !x.acc.proxy) || live[Math.floor(this.random() * live.length)];
    const l = await c.rustRooms();
    if (l && l.length) { this.rooms = l; this.roomsAt = this.now(); } else this.roomsAt = this.now() - 45000; // again in 15 s
  }
  async tick() {
    const o = this.opts();
    if (!o.on || this.busy) return;
    this.busy = true;
    try {
      const live = this.clients(), t = this.now(), keys = new Set(live.map((c) => this.key(c)));
      for (const k of this.at.keys()) if (!keys.has(k)) this.at.delete(k); // off, or being restarted
      if (!live.length) { this.nextAt = 0; return; }
      if (t >= this.nextAt) {
        await this.refresh(live);
        if (this.rooms.length) { this.plan(live, o); this.nextAt = t + o.minutes * 60000 * (0.85 + this.random() * 0.3); }
      }
      await Promise.all(live.map((c) => this.one(c, o, live).catch((e) => this.log('warn', c.acc.username + ': ' + e.message.split('\n')[0]))));
    } finally { this.busy = false; }
  }
  async one(c, o, live) {
    const s = this.slot(c), t = this.now();
    if (!s.room) { await this.refresh(live); if (!this.place(s, o, this.random() * 5000)) return; }
    const st = await c.rustState();
    if (!st) return; // the farm's own check repairs a page that is gone
    const kicked = !!s.cur && st.room !== s.cur && !!st.out && t - st.outAt < 120000;
    if (kicked) { // whoever does not want us there is left alone
      this.avoid.set(s.cur, t + 6 * 3600000);
      this.log('info', c.acc.username + ': ' + st.out + ' in kamer ' + s.cur + ' — wij blijven daar 6 uur weg');
      if (s.moveAt && s.room === s.cur) s.moveAt = 0;
      s.cur = 0;
    }
    if (s.moveAt) {
      if (t < s.moveAt) return;
      s.moveAt = 0;
      if ((this.avoid.get(s.room) || 0) > t) { this.place(s, o, 1000); return; } // changed since it was picked
      const id = s.room, r = await c.rustEnter(id);
      if (!r) { s.moveAt = t + 15000; return; } // page is busy reloading
      s.cur = r.ok ? id : 0;
      if (r.ok) { s.wakeAt = t + 150000 + this.random() * 60000; c.set('afk', 'in ' + (s.name || 'kamer') + ' (' + id + ')'); return; }
      this.log('info', c.acc.username + ': kamer ' + id + ' ' + r.why + ' — andere kamer');
      if (r.why !== 'bezig') this.avoid.set(id, t + (/verbannen|geweigerd|slot/.test(r.why) ? 6 * 3600000 : 5 * 60000));
      this.place(s, o, 2000 + this.random() * 4000);
      return;
    }
    if (st.room !== s.room) {
      if (!kicked) this.log('info', c.acc.username + ': niet meer in een kamer — naar een andere');
      s.cur = 0;
      this.place(s, o, 5000 + this.random() * 15000);
      return;
    }
    if (t >= s.wakeAt || st.asleep) { s.wakeAt = t + 150000 + this.random() * 60000; await c.rustWake(); }
  }
}

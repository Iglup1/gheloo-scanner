(function() {
  if (window.__ghk_uit && window.__ghk_uit('marktplaatsscannersettings')) return; // hidden in the menu = off
  if (window.__fn_setEnabled) return;

  // A note per copy of a furni, also for copies that sit in one stack in the inventory.
  //
  // What a note hangs on (measured live 2026-12-26):
  //  - The furni ids the server sends are temporary: a counter that starts elsewhere at every
  //    login. Within one login a copy keeps its id, also in a room and when picked up again.
  //  - The ORDER of the copies of one type never changes: still the same after login, placing and
  //    picking up. A bought copy comes in FRONT of all others at the next login (measured). So a normal copy = "number 3 of this type", kept up to date here while copies
  //    come and go (slots below).
  //  - An LTD has a serial number: type + serial, always certain.
  //  - A copy keeps its state (a candle that is lit, a block's colour), in a room and picked up.
  //    Most furni have none, so state is only extra proof.
  //  - A copy in a room is known by its place: room + position. Picked up it keeps the id it had in
  //    the room, also when the inventory loads later; such copies then come FIRST in the order.
  //  - In a trade a copy keeps its id too, so within one login a copy that comes back is certain.
  // When copies came or went, order and state together usually still tell which is which
  // (matchByOrder). When they can't, the notes stay, with a warning to check them.
  //
  // Storage, this browser only: { ltd: {'S12#5': text}, acc: { name: { 'S12': { slots: [{t, w, s}],
  // check } } } }. t = note, w = where: 0 inventory, 1 placed in a room, 2 gone, s = state,
  // n = came in this login, not from the shop: its number is only known at the next login,
  // p = { id, name } of the player it was traded to, m = id of its own marketplace offer,
  // a = place in a room (placeOf).
  // `offers`: { account: { offer id: 'S12#5' } }, the same link for LTDs.
  const KEY = '__ghk_meubelnotities', ON_KEY = '__ghk_meubelnotities_on', OPEN_KEY = '__ghk_meubelnotities_open';
  const MAX_ROWS = 200;
  let _on = localStorage.getItem(ON_KEY) !== 'false';
  let _open = localStorage.getItem(OPEN_KEY) === 'true';
  let _db = null;
  let _live = {};          // type -> [id per slot], this login
  let _liveAccount = null;
  let _notes = new Map();   // furni id -> note, this login
  let _selling = [];        // furni just put up for sale, whose offer id isn't known yet
  let _offers = null;       // offer ids in the last list of own offers
  let _back = [];           // cancelled offers whose furni has yet to arrive: { offer, key }
  let _room = {};           // furni id in a room -> { key, a }: the slot of that type with this place
  let _picked = new Set();  // furni ids that left a room, this login
  let _before = null;       // inventory ids from before a possible new login without a page load
  let _bought = {};         // type -> copies bought in the shop that have yet to come in
  let _moving = null;       // { key, slot }: note being put back on a copy by hand
  let _got = {};            // furni id -> id of the player who traded it to me, this login

  function db() {
    if (!_db) {
      try { _db = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { _db = {}; }
      _db.ltd = _db.ltd || {};
      _db.acc = _db.acc || {};
      _db.offers = _db.offers || {};
    }
    return _db;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(_db)); }
    catch (e) { console.warn('[Meubelnotities] opslaan mislukt:', e); }
  }
  window.addEventListener('storage', function(e) { if (e.key === KEY) _db = null; });

  function typeKey(item) { return item.type + item.typeId; }
  function isLtd(item) { return !!item.stuff && item.stuff.uniqueSerial != null; }
  function ltdKey(item) { return typeKey(item) + '#' + item.stuff.uniqueSerial; }
  function records() {
    const all = db().acc, me = window._selfName;
    return all[me] = all[me] || {};
  }
  // Ids of the copies per type, in order: one walk through the inventory for all types asked
  function copiesOf(keys) {
    const out = {};
    keys.forEach(function(k) { out[k] = []; });
    Object.values(window.Inventory.items).forEach(function(i) {
      const list = out[typeKey(i)];
      if (list && !isLtd(i)) list.push(i.id);
    });
    keys.forEach(function(k) { out[k].sort(function(a, b) { return a - b; }); });
    return out;
  }
  function copies(key) { return copiesOf([key])[key]; }
  // A copy's state as short text. Room items have the fields directly, inventory items under
  // `data`. Never used ('') turns into '0' by placing it, so those two count as the same.
  function stateOf(stuff) {
    if (!stuff) return '0';
    let d = stuff.data;
    if (d === undefined) { d = Object.assign({}, stuff); delete d.category; delete d.uniqueSerial; delete d.uniqueSerialSize; }
    const text = d && d.state !== undefined && Object.keys(d).length === 1 ? String(d.state) || '0' : JSON.stringify(d) || '0';
    if (text.length <= 24) return text;
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return '~' + h;
  }
  function invState(id) { return stateOf(window.Inventory.items[id].stuff); }
  function newSlot(id) { return { t: '', w: 0, s: invState(id) }; }

  // ── Copies in a room ──
  function roomItem(id) { const r = window.Room; return r && ((r.floorItems && r.floorItems[id]) || (r.wallItems && r.wallItems[id])); }
  function placeOf(f) { return window.Room.id + '|' + (f.location !== undefined ? f.location : [f.x, f.y, f.z, f.facing].join('|')); }
  function slotAt(rec, a) { return rec.slots.findIndex(function(s) { return s.a === a && s.w !== 2; }); }
  // The slot at `a` is furni f, in the room now: keep its place and state up to date
  function track(key, s, f) {
    s.w = 1; s.a = placeOf(f); s.s = stateOf(f.stuff || { state: f.state });
    _room[f.id] = { key: key, a: s.a };
  }
  // Recognises placed copies by their place, also before the inventory is loaded
  function lookAround() {
    const r = window.Room;
    if (!r || !r.id || !window._selfName) return;
    const recs = records(), here = {}, start = r.id + '|';
    Object.keys(recs).forEach(function(key) {
      recs[key].slots.forEach(function(s) { if (s.w === 1 && s.a && s.a.indexOf(start) === 0) (here[key] = here[key] || []).push(s); });
    });
    if (!Object.keys(here).length) return;
    const known = {}, at = {};
    Object.keys(_room).forEach(function(id) { const f = roomItem(id), k = _room[id]; if (f) known[k.key + k.a] = f; });
    [['S', r.floorItems], ['I', r.wallItems]].forEach(function(p) {
      Object.values(p[1] || {}).forEach(function(f) {
        const key = p[0] + f.typeId;
        if (!here[key] || _room[f.id] || (f.ownerName && f.ownerName !== window._selfName)) return;
        const k = key + placeOf(f);
        at[k] = at[k] === undefined ? f : null; // two at exactly the same place: no proof
      });
    });
    Object.keys(here).forEach(function(key) {
      // All old places first: one copy may have moved to where another one was
      here[key].map(function(s) { return [s, known[key + s.a] || at[key + s.a]]; }).forEach(function(x) { if (x[1]) track(key, x[0], x[1]); });
    });
  }
  function seenAt(key, a) { return Object.keys(_room).some(function(id) { return _room[id].key === key && _room[id].a === a; }); }
  // Slots whose copy was recognised in a room get its id
  function fromRoom(key, rec, live) {
    Object.keys(_room).forEach(function(id) {
      if (_room[id].key !== key || live.indexOf(+id) !== -1) return;
      const i = slotAt(rec, _room[id].a);
      if (i !== -1 && live[i] == null) live[i] = +id;
    });
  }

  // First look at a type in this login: lay the copies next to the slots. The order is fixed, so
  // this is an alignment: every slot is one of the copies or missing, every other copy is new.
  // The cheapest alignment wins; a note is certain when all cheapest ones agree on its place.
  // Copies that came from a room or a trade in this login are out of order: they are left to
  // follow(). A copy that was given away or lost is never assumed to be back.
  const MISSING = [3, 1, 2], NEW = 3, OTHER_STATE = 5, NEVER = 1e5; // MISSING by slot.w
  function matchByOrder(key, rec, all) {
    // A copy got from another player can be anywhere in the order. That matters for the notes on
    // copies with the same state.
    const strange = rec.slots.some(function(s) { return s.n && !(s.w === 1 && seenAt(key, s.a)) && rec.slots.some(function(o) { return o !== s && o.t && o.s === s.s; }); });
    rec.slots = rec.slots.filter(function(s) { return s.t || (s.w < 2 && (!s.n || (s.w === 1 && s.a))); });
    const live = rec.slots.map(function() { return null; });
    fromRoom(key, rec, live);
    const loose = new Set(all.filter(function(id) { return live.indexOf(id) !== -1 || _picked.has(id) || _got[id]; }));
    const ids = all.filter(function(id) { return !loose.has(id); });
    const at = []; // slots that take part
    rec.slots.forEach(function(s, i) { if (live[i] == null) at.push(i); });
    const S = at.map(function(i) { return rec.slots[i]; }), n = S.length, m = ids.length, W = m + 1, states = ids.map(invState);
    let certain = !strange;
    if (strange) rec.q = 1; // stays in doubt until all copies were seen in one list
    const put = function(i, j) { S[i].w = 0; S[i].s = states[j]; delete S[i].n; live[at[i]] = ids[j]; };
    let extra = []; // [index in rec.slots to come before, id]
    if (certain && !(rec.q && loose.size) && n === m && S.every(function(s, i) { return s.w === 0 && s.s === states[i]; })) S.forEach(function(_, i) { put(i, i); }); // nothing changed
    else if (n * m <= 1e6) {
      const cost = function(i, j) { return S[i].w === 2 && !S[i].m ? NEVER : S[i].s === undefined || S[i].s === states[j] ? 0 : OTHER_STATE; };
      const rest = new Int32Array((n + 1) * W), done = new Int32Array((n + 1) * W); // cheapest from / up to here
      for (let i = n; i >= 0; i--) for (let j = m; j >= 0; j--) {
        if (i === n && j === m) continue;
        let c = 1e9;
        if (i < n && j < m) c = rest[(i + 1) * W + j + 1] + cost(i, j);
        if (i < n) c = Math.min(c, rest[(i + 1) * W + j] + MISSING[S[i].w]);
        if (j < m) c = Math.min(c, rest[i * W + j + 1] + NEW);
        rest[i * W + j] = c;
      }
      for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
        if (!i && !j) continue;
        let c = 1e9;
        if (i && j) c = done[(i - 1) * W + j - 1] + cost(i - 1, j - 1);
        if (i) c = Math.min(c, done[(i - 1) * W + j] + MISSING[S[i - 1].w]);
        if (j) c = Math.min(c, done[i * W + j - 1] + NEW);
        done[i * W + j] = c;
      }
      const best = rest[0];
      let unsure = false; // several alignments are as good
      S.forEach(function(s, i) {
        if (!s.t) return;
        const places = new Set();
        for (let j = 0; j <= m; j++) {
          if (j < m && done[i * W + j] + cost(i, j) + rest[(i + 1) * W + j + 1] === best) places.add(cost(i, j) ? 'other' : j);
          if (done[i * W + j] + MISSING[s.w] + rest[(i + 1) * W + j] === best) places.add('missing');
        }
        // A placed copy that is back without having been seen could also be a new one
        const back = s.w !== 0 && s.s === '0' && !(places.size === 1 && places.has('missing'));
        if (places.has('other') || back || (places.has('missing') && s.w === 0)) certain = false;
        else if (places.size > 1) unsure = true;
      });
      for (let i = 0, j = 0; i < n || j < m;) {
        const c = rest[i * W + j];
        if (!i && j < m && rest[j + 1] + NEW === c) extra.push([0, ids[j++]]); // new ones come first
        else if (i < n && j < m && rest[(i + 1) * W + j + 1] + cost(i, j) === c) put(i++, j++);
        else if (i < n && rest[(i + 1) * W + j] + MISSING[S[i].w] === c) { S[i].w = S[i].w || 2; i++; }
        else extra.push([i < n ? at[i] : rec.slots.length, ids[j++]]);
      }
      // Only as many new ones in front as were bought: that settles it
      if (unsure && !(extra.length === (_bought[key] || 0) && extra.every(function(x) { return x[0] === 0; }))) certain = false;
      if (extra.length) _bought[key] = Math.max(0, (_bought[key] || 0) - extra.length);
      if (rec.q) certain = false;
      rec.check = !certain;
    } else {
      // Thousands of copies in one stack: by number only
      const use = [];
      S.forEach(function(s, i) { if (s.w === 0) use.push(i); });
      const more = Math.max(0, m - use.length);
      use.forEach(function(i, j) { if (j + more < m) put(i, j + more); else S[i].w = 2; });
      extra = ids.slice(0, more).map(function(id) { return [0, id]; });
      if (use.length !== m || !certain) rec.check = true;
    }
    for (let k = extra.length - 1; k >= 0; k--) {
      rec.slots.splice(extra[k][0], 0, newSlot(extra[k][1]));
      live.splice(extra[k][0], 0, extra[k][1]);
    }
    if (!loose.size && rec.slots.every(function(s) { return s.w === 0; })) delete rec.q;
    if (loose.size) follow(key, rec, live, all);
    return live;
  }

  // Later in the same login: ids are certain
  function follow(key, rec, live, ids) {
    fromRoom(key, rec, live);
    const here = new Set(ids), before = new Set(live);
    rec.slots.forEach(function(s, i) {
      const id = live[i];
      if (id == null) return;
      if (here.has(id)) { s.w = 0; s.s = invState(id); }
      else if (roomItem(id)) track(key, s, roomItem(id));
      else s.w = s.w || 2;
    });
    ids.forEach(function(id) {
      if (before.has(id)) return;
      // Unknown copy: one that was placed in an earlier login, or really new
      const state = invState(id);
      const b = _back.findIndex(function(x) { return x.key === key; });
      const sold = b === -1 ? -1 : rec.slots.findIndex(function(s) { return s.m === _back[b].offer; });
      if (b !== -1) _back.splice(b, 1);
      if (sold !== -1) { rec.slots[sold].w = 0; live[sold] = id; return; }
      if (b === -1 && _bought[key] > 0 && !_got[id] && !_picked.has(id)) {
        _bought[key]--;
        rec.slots.unshift(newSlot(id)); live.unshift(id);
        _moving = null; // counts slots
        return;
      }
      // From a trade it can only be a copy that this player got from me, else only a placed one
      const from = _got[id];
      const away = rec.slots.map(function(_, i) { return i; }).filter(function(i) {
        const s = rec.slots[i];
        return from ? s.w === 2 && s.p && s.p.id === from : s.w === 1 && live[i] == null;
      });
      const same = away.filter(function(i) { return rec.slots[i].s === state; });
      if (same.length) {
        const back = same[0];
        if (live[back] != null) rec.check = true; // had another id: the other player logged in again, or another copy
        rec.slots[back].w = 0; live[back] = id;
        // '0' is what every furni starts with, so it proves nothing
        if (same.length > 1 || state === '0') { rec.check = true; rec.slots[back].n = 1; }
      } else { rec.slots.unshift(Object.assign(newSlot(id), { n: 1 })); live.unshift(id); _moving = null; }
    });
  }

  function sync() {
    if (!window._selfName || !window.Inventory) return;
    if (_liveAccount !== window._selfName) { _live = {}; _got = {}; _selling = []; _offers = null; _back = []; _room = {}; _bought = {}; _picked.clear(); _liveAccount = window._selfName; }
    if (_before) return; // maybe logged in again: the inventory here is still the old one
    const recs = records(), before = JSON.stringify(recs);
    lookAround();
    if (!window.Inventory.loaded) { if (JSON.stringify(recs) !== before) save(); return; }
    const all = copiesOf(Object.keys(recs));
    _notes = new Map();
    Object.keys(recs).forEach(function(key) {
      const rec = recs[key], ids = all[key], live = _live[key];
      if (live) follow(key, rec, live, ids); else _live[key] = matchByOrder(key, rec, ids);
      if (!rec.slots.some(function(s) { return s.t; })) { delete recs[key]; delete _live[key]; return; }
      rec.slots.forEach(function(s, i) {
        if (s.w !== 0) return;
        delete s.p;
        delete s.m;
        delete s.a;
        if (s.t) _notes.set(_live[key][i], s.t);
      });
    });
    if (Object.keys(db().ltd).length) Object.values(window.Inventory.items).forEach(function(i) {
      const t = isLtd(i) && db().ltd[ltdKey(i)];
      if (t) _notes.set(i.id, t);
    });
    if (JSON.stringify(recs) !== before) save();
  }

  function traded() {
    const t = window.Trade;
    if (!t || !window._selfName) return;
    sync(); // the slots as they were, before the furni leave
    const recs = records();
    t.other.items.forEach(function(i) { _got[i.id] = t.other.id; });
    t.me.items.forEach(function(i) {
      const key = typeKey(i), at = _live[key] ? _live[key].indexOf(i.id) : -1;
      delete _got[i.id];
      if (at === -1) return;
      recs[key].slots[at].w = 2;
      recs[key].slots[at].p = { id: t.other.id, name: t.other.name };
    });
    save();
    later();
  }

  // ── Marketplace: the note goes along to the offer, and comes back when it is cancelled ──
  function links() {
    const all = db().offers, me = window._selfName;
    return all[me] = all[me] || {};
  }
  function slotOf(offer) {
    const recs = records();
    for (const key in recs) {
      const s = recs[key].slots.find(function(x) { return x.m === offer; });
      if (s) return s;
    }
    return null;
  }
  // MakeOffer (out): price, 1 = floor / 2 = wall, furni id
  function selling(p) {
    const r = window.makeReader(p.raw), price = r.int();
    r.int();
    const id = r.int(), item = window.Inventory.items[id];
    if (!item) return;
    sync();
    const text = getNote(item);
    if (text) _selling.push({ id: id, item: item, key: typeKey(item), price: price, text: text, wait: true });
  }
  function ownOffers(p) {
    if (!p.parsed) return;
    const offers = p.parsed.offers, ids = new Set(offers.map(function(o) { return o.offerId; }));
    if (_selling.length) sync();
    _selling = _selling.filter(function(x) {
      if (window.Inventory.items[x.id]) return x.wait; // still here: refused, unless the answer has yet to come
      const same = offers.filter(function(o) {
        if (o.classId !== x.item.typeId || (_offers && _offers.has(o.offerId)) || o.taken) return false;
        return isLtd(x.item) ? o.uniqueSerial === x.item.stuff.uniqueSerial : o.uniqueSerial === undefined && (o.category === 2) === (x.item.type === 'I') && o.price === x.price;
      }).sort(function(a, b) { return b.offerId - a.offerId; });
      if (!same.length) return true;
      const offer = same[0].offerId;
      same[0].taken = true;
      if (isLtd(x.item)) links()[offer] = ltdKey(x.item);
      else {
        const at = _live[x.key] ? _live[x.key].indexOf(x.id) : -1;
        if (at === -1) return false;
        records()[x.key].slots[at].w = 2;
        records()[x.key].slots[at].m = offer;
      }
      if (window.__mbn_set) window.__mbn_set(offer, x.text);
      return false;
    });
    _offers = ids;
    // Sold or expired
    const busy = function(id) { return ids.has(id) || _back.some(function(b) { return b.offer === id; }); };
    Object.values(records()).forEach(function(rec) { rec.slots.forEach(function(s) { if (s.m && !busy(s.m)) delete s.m; }); });
    Object.keys(links()).forEach(function(id) { if (!busy(+id)) delete links()[id]; });
    _offerList = offers;
    save();
  }
  let _offerList = [];
  function cancelling(p) {
    const offer = window.makeReader(p.raw).int(), o = _offerList.find(function(x) { return x.offerId === offer; });
    if (!o || o.category > 2) return; // an LTD's note hangs on its serial number
    const key = (o.category === 2 ? 'I' : 'S') + o.classId, recs = records();
    const text = window.__mbn_get ? window.__mbn_get(offer) : '';
    sync();
    if (!slotOf(offer)) {
      if (!text) return;
      // Written at the marketplace only: give it a slot here, so it comes back with the furni
      if (!recs[key]) { const ids = copies(key); recs[key] = { slots: ids.map(newSlot) }; _live[key] = ids; }
      recs[key].slots.push({ t: text, w: 2, m: offer, n: 1 });
      _live[key].push(null);
    }
    _back.push({ offer: offer, key: key });
    save();
  }
  window.__mbn_edited = function(offer, text) {
    const s = slotOf(offer), ltd = links()[offer];
    if (s) s.t = text;
    else if (ltd) { if (text) db().ltd[ltd] = text; else delete db().ltd[ltd]; }
    if (s || ltd) save();
  };

  function getNote(item) { return _notes.get(item.id) || ''; }
  function setNote(item, text) {
    text = text.trim();
    if (isLtd(item)) {
      if (text) db().ltd[ltdKey(item)] = text; else delete db().ltd[ltdKey(item)];
    } else {
      const key = typeKey(item), recs = records();
      if (!recs[key]) {
        if (!text) return;
        const ids = copies(key);
        recs[key] = { slots: ids.map(newSlot) };
        _live[key] = ids;
      }
      const i = _live[key].indexOf(item.id);
      if (i === -1) return;
      recs[key].slots[i].t = text;
    }
    save();
    sync();
  }

  // ── The inventory window: which stack is open, and what is in it ──
  function groupsOf(tile) {
    const k = Object.keys(tile).find(function(k) { return k.indexOf('__reactFiber') === 0; });
    let f = k && tile[k];
    for (let i = 0; f && i < 8; i++, f = f.return) {
      const p = f.memoizedProps;
      if (!p || !p.groupItem || !p.groupItem._items) continue;
      const alt = f.alternate && f.alternate.memoizedProps && f.alternate.memoizedProps.groupItem;
      return { group: p.groupItem, alt: alt && alt !== p.groupItem ? alt : null, trading: !!p.isTrading };
    }
    return null;
  }
  function itemsOf(g) {
    return g.group._items.map(function(i) { return window.Inventory.items[i._id]; }).filter(Boolean);
  }
  // The hotel places the last copy of a stack, and offers the first one in a trade
  function choose(g, id) {
    [g.group, g.alt].forEach(function(group) {
      if (!group || !group._items) return;
      const one = group._items.filter(function(i) { return i._id === id; });
      const rest = group._items.filter(function(i) { return i._id !== id; });
      if (one.length) group._items = g.trading ? one.concat(rest) : rest.concat(one);
    });
  }

  // ── Panel next to the window ──
  // It hangs inside the hotel's window wrapper, so dragging the inventory moves both as one picture.
  let panel = null, button = null, shown = '', current = null, _held = false;
  window.addEventListener('mousedown', function() { _held = true; }, true);
  window.addEventListener('mouseup', function() { _held = false; }, true);
  function toggle() { _open = !_open; localStorage.setItem(OPEN_KEY, String(_open)); shown = ''; tick(); }
  function build() {
    const style = document.createElement('style');
    style.textContent =
      '#__fn{position:absolute;top:0;left:calc(100% + 6px);width:250px;background:#12131A;color:#eceefb;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.5);font:400 11.5px system-ui;overflow:hidden}' +
      '#__fn.links{left:auto;right:calc(100% + 6px)}' +
      '#__fn_knop{position:relative;flex-shrink:0;width:20px;height:20px;display:flex;align-items:center;justify-content:center;border-radius:5px;background:#3f4263;color:#c9ceff;cursor:pointer}#__fn_knop:hover{filter:brightness(1.2)}#__fn_knop.aan{outline:1px solid #a6b0ff}' +
      '#__fn_knop svg{width:12px;height:12px;display:block}#__fn_knop.los{position:absolute;left:calc(100% + 4px);top:42px;width:26px;height:26px}#__fn_knop.los.aan{display:none}' +
      '#__fn_knop[data-stip]{background:#6C7CFF;color:#fff}#__fn_knop[data-stip="let op"]{background:#c9772f;color:#fff}.nitro-inventory .delete-button{flex-shrink:0}' +
      '.__fn_head{display:flex;align-items:center;gap:8px;padding:8px 10px;background:#0A0B10;font-weight:600;cursor:pointer;user-select:none}' +
      '.__fn_head span:first-child{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__fn_head span:last-child{color:#82849a}' +
      '.__fn_body{padding:8px 10px;max-height:320px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}' +
      '.__fn_row{display:flex;align-items:center;gap:6px;margin-bottom:5px}' +
      '.__fn_nr{width:52px;flex-shrink:0;color:#82849a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.__fn_row.beurt .__fn_nr{color:#A6B0FF;font-weight:600}' +
      '.__fn_row input{flex:1;min-width:0;background:#0A0B10;color:#eceefb;border:1px solid #23252f;border-radius:6px;padding:4px 6px;font:inherit;outline:none}' +
      '.__fn_row input:focus{border-color:#6C7CFF}' +
      '.__fn_btn{padding:4px 7px;border-radius:6px;background:#1c1e2a;color:#A6B0FF;cursor:pointer;user-select:none}.__fn_btn:hover{background:#2a2c38}' +
      '.__fn_row.beurt .__fn_btn{background:#6C7CFF;color:#0A0B10}' +
      '.__fn_warn{background:rgba(242,153,74,.14);color:#f2b27a;border-radius:6px;padding:6px 8px;margin-bottom:8px;line-height:1.4}' +
      '.__fn_warn .__fn_btn{display:inline-block;margin-top:4px}' +
      '.__fn_sub{color:#82849a;margin:6px 0 4px;line-height:1.4}.__fn_weg{flex:1;color:#82849a;overflow-wrap:anywhere}' +
      '#__fn_knop~.btn-success{white-space:nowrap;min-width:0;padding-left:4px;padding-right:4px;font-size:12px}' +
      '.nitro-inventory .layout-grid-item[data-ghk-notitie]::after{content:"";position:absolute;left:2px;bottom:2px;width:8px;height:8px;border-radius:50%;background:#6C7CFF;border:1px solid #fff}';
    document.head.appendChild(style);
    if (window.__ghk_thema) window.__ghk_thema(style);
    panel = document.createElement('div');
    panel.id = '__fn';
    button = document.createElement('span');
    button.id = '__fn_knop';
    button.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2h10v8l-4 4H3zM13 10H9v4M5.5 5.5h5M5.5 8.5h2.5"/></svg>';
    button.addEventListener('click', toggle);
    ['keydown', 'keyup', 'keypress'].forEach(function(t) { // the hotel's hotkeys must not see typing
      panel.addEventListener(t, function(e) { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') e.target.blur(); });
    });
    panel.addEventListener('change', function(e) {
      const item = window.Inventory.items[e.target.dataset.id];
      if (item) setNote(item, e.target.value);
      shown = '';
    });
    panel.addEventListener('click', function(e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act, rec = current && records()[current.key];
      if (act === 'open') { toggle(); return; }
      if (act === 'kies' && current) choose(current.g, +btn.dataset.id);
      if (act === 'terug' && current) _moving = _moving && _moving.slot === +btn.dataset.slot ? null : { key: current.key, slot: +btn.dataset.slot };
      if (act === 'hier' && rec && _moving) {
        const from = rec.slots[_moving.slot], to = rec.slots[_live[current.key].indexOf(+btn.dataset.id)];
        if (from && to && from !== to) { to.t = (to.t ? to.t + ' / ' : '') + from.t; from.t = ''; save(); sync(); }
        _moving = null;
      }
      if (act === 'klopt' && rec) { rec.check = false; save(); }
      if (act === 'wis' && rec) {
        const s = rec.slots[+btn.dataset.slot];
        s.t = '';
        if (s.m && window.__mbn_set) window.__mbn_set(s.m, '');
        save();
        sync();
      }
      shown = '';
      tick();
    });
  }

  function el(tag, cls, text, data) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    Object.assign(e.dataset, data || {});
    return e;
  }
  function render(g, items) {
    const key = typeKey(items[0]), rec = records()[key], all = copies(key);
    current = { g: g, key: key };
    if (_moving && _moving.key !== key) _moving = null;
    const next = g.group._items[g.trading ? 0 : g.group._items.length - 1];
    items = items.slice().sort(function(a, b) { return isLtd(a) && isLtd(b) ? a.stuff.uniqueSerial - b.stuff.uniqueSerial : a.id - b.id; });
    const sig = JSON.stringify([_moving, next._id, g.trading, items.length, items[0].id, rec, items.slice(0, MAX_ROWS).map(getNote)]);
    if (sig === shown) return;
    if (panel.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // typing
    shown = sig;
    const scroll = panel.lastChild && panel.lastChild.scrollTop;
    panel.textContent = '';
    const head = el('div', '__fn_head', null, { act: 'open' });
    head.appendChild(el('span', '', items[0].furniName || items[0].classname || 'Notities'));
    head.appendChild(el('span', '', '×'));
    panel.appendChild(head);
    const body = el('div', '__fn_body');
    panel.appendChild(body);
    if (rec && rec.check) {
      const warn = el('div', '__fn_warn', 'Het aantal of de volgorde is veranderd. Kijk na of de notities nog bij het juiste exemplaar staan. ');
      warn.appendChild(el('span', '__fn_btn', 'Klopt', { act: 'klopt' }));
      body.appendChild(warn);
    }
    items.slice(0, MAX_ROWS).forEach(function(item) {
      const row = el('div', '__fn_row' + (item.id === next._id ? ' beurt' : ''));
      const nr = isLtd(item) ? '#' + item.stuff.uniqueSerial : 'Nr ' + (all.indexOf(item.id) + 1);
      row.appendChild(el('span', '__fn_nr', nr));
      const input = el('input', '', null, { id: item.id });
      input.placeholder = 'Notitie';
      input.maxLength = 200;
      input.value = input.title = getNote(item);
      row.appendChild(input);
      if (_moving && !isLtd(item)) row.appendChild(el('span', '__fn_btn', 'Hier', { act: 'hier', id: item.id }));
      else if (items.length > 1) {
        const b = el('span', '__fn_btn', 'Kies', { act: 'kies', id: item.id });
        b.title = g.trading ? 'Dit exemplaar gaat als eerste in de ruil' : 'Dit exemplaar wordt als eerste geplaatst';
        row.appendChild(b);
      }
      body.appendChild(row);
    });
    if (items.length > MAX_ROWS) body.appendChild(el('div', '__fn_sub', 'Eerste ' + MAX_ROWS + ' van ' + items.length));
    const away = rec ? rec.slots.map(function(s, i) { return { s: s, i: i }; }).filter(function(x) { return x.s.w && x.s.t; }) : [];
    if (away.length) body.appendChild(el('div', '__fn_sub', 'Niet in je inventaris:'));
    away.forEach(function(x) {
      const row = el('div', '__fn_row');
      row.appendChild(el('span', '__fn_nr', x.s.w === 1 ? 'In kamer' : x.s.m ? 'Te koop' : x.s.p ? 'Geruild' : 'Weg'));
      row.appendChild(el('span', '__fn_weg', x.s.t + (x.s.w === 2 && x.s.p ? ' (bij ' + x.s.p.name + ')' : '')));
      const back = el('span', '__fn_btn', _moving && _moving.slot === x.i ? 'Stop' : 'Zet op', { act: 'terug', slot: x.i });
      back.title = 'Zet deze notitie op een exemplaar in je inventaris';
      row.appendChild(back);
      row.appendChild(el('span', '__fn_btn', 'Wis', { act: 'wis', slot: x.i }));
      body.appendChild(row);
    });
    if (scroll) body.scrollTop = scroll;
  }

  function hide() { if (panel) { panel.remove(); button.remove(); } current = null; }
  function tick() {
    const card = _on && document.querySelector('.nitro-inventory');
    if (!card || !window.Inventory.loaded || !window._selfName) { hide(); return; }
    let g = null;
    card.querySelectorAll('.layout-grid-item').forEach(function(tile) {
      const t = groupsOf(tile);
      // Own attribute: React leaves it alone, but reuses the tile for another furni on the next page
      if (t && t.group._items.some(function(i) { return _notes.has(i._id); })) tile.setAttribute('data-ghk-notitie', ''); else tile.removeAttribute('data-ghk-notitie');
      if (t && tile.classList.contains('active')) { const items = itemsOf(t); if (items.length) g = { t: t, items: items }; }
    });
    if (!g) { hide(); return; }
    if (!panel) build();
    const frame = card.closest('.draggable-window') || card.parentElement, bin = card.querySelector('.delete-button');
    // Next to the bin; in a trade there is no bin, then it sits against the window
    if (bin ? bin.nextSibling !== button : button.parentElement !== frame) { if (bin) bin.after(button); else frame.appendChild(button); }
    const rec = records()[typeKey(g.items[0])], n = g.items.filter(function(i) { return getNote(i); }).length;
    button.className = (bin ? '' : 'los') + (_open ? ' aan' : '');
    button.title = 'Notities' + (n ? ' (' + n + ')' : '');
    if (rec && rec.check) button.dataset.stip = 'let op'; else if (n) button.dataset.stip = 'ja'; else delete button.dataset.stip;
    if (!_open) { panel.remove(); current = null; return; }
    render(g.t, g.items);
    const fresh = panel.parentElement !== frame;
    if (fresh) frame.appendChild(panel);
    if (_held && !fresh) return; // being dragged: stay where it is
    const r = frame.getBoundingClientRect(); // not the card: that one grows while it opens
    panel.classList.toggle('links', r.right + 6 + panel.offsetWidth > innerWidth && r.left > panel.offsetWidth);
    panel.style.top = Math.min(0, innerHeight - panel.offsetHeight - r.top) + 'px';
  }

  let timer = 0;
  setInterval(sync, 2000); // a placed copy can change state without any inventory packet
  function later() { clearTimeout(timer); timer = setTimeout(sync, 500); }
  ['FurniList', 'FurniListAddOrUpdate', 'FurniListRemove'].forEach(function(n) { window.onPacket(n, later); });
  window.onPacket('TradingCompleted', traded);
  // Placed or moved: note the place at once, you may leave the room right after
  function moved(p) {
    const f = p.parsed;
    if (!f || !window._selfName || _before) return;
    let rec, i = -1, key;
    if (_room[f.id]) { key = _room[f.id].key; rec = records()[key]; i = rec ? slotAt(rec, _room[f.id].a) : -1; }
    else {
      key = (f.location !== undefined ? 'I' : 'S') + f.typeId;
      rec = records()[key];
      if (rec && _live[key]) i = _live[key].indexOf(f.id);
    }
    if (i === -1) return;
    const a = rec.slots[i].a;
    track(key, rec.slots[i], f);
    if (rec.slots[i].a !== a) saveSoon();
  }
  let saveTimer = 0;
  function saveSoon() { if (!saveTimer) saveTimer = setTimeout(function() { saveTimer = 0; save(); }, 300); }
  window.addEventListener('pagehide', function() { if (saveTimer) save(); });
  ['ObjectAdd', 'ObjectUpdate', 'ItemAdd', 'ItemUpdate'].forEach(function(n) { window.onPacket(n, moved); });
  ['Objects', 'Items'].forEach(function(n) { window.onPacket(n, sync); });
  ['ObjectRemove', 'ItemRemove'].forEach(function(n) { window.onPacket(n, function(p) { if (p.parsed) _picked.add(p.parsed.id); }); });
  window.onPacket('ObjectRemoveMultiple', function(p) { if (p.parsed && p.parsed.pickerId !== -1) p.parsed.ids.forEach(function(id) { _picked.add(id); }); });
  // Logged in again without a page load: all ids are new as soon as the new inventory comes in
  window.onPacket('UserObject', function() {
    const ids = Object.keys(window.Inventory.items);
    if (ids.length) _before = new Set(ids);
  });
  window.onPacket('FurniList', function(p) {
    if (!_before || !p.parsed || !window.Inventory.loaded) return;
    if (!Object.keys(window.Inventory.items).some(function(id) { return _before.has(id); })) _live = {};
    _before = null;
  });
  window.addEventListener('ghk-gekocht', function(e) { // from extensions/fun/shop-plus.js
    e.detail.products.forEach(function(p) { _bought[p.key] = (_bought[p.key] || 0) + p.amount; });
    later();
  });
  window.onPacket('MakeOffer', selling);
  window.onPacket('MarketplaceMakeOfferResult', function() {
    const x = _selling.find(function(s) { return s.wait; });
    if (!x) return;
    x.wait = false;
    setTimeout(function() { if (window.__mbn_refresh) window.__mbn_refresh(); }, 2100); // it asks at most once per 2 s
  });
  window.onPacket('MarketPlaceOwnOffers', ownOffers);
  window.onPacket('CancelMarketplaceOffer', cancelling);
  window.onPacket('MarketplaceCancelOfferResult', function(p) {
    const r = window.makeReader(p.raw), offer = r.int();
    if (!r.bool()) _back = _back.filter(function(b) { return b.offer !== offer; });
  });
  setInterval(function() { try { tick(); } catch (e) { console.warn('[Meubelnotities]', e); hide(); } }, 150);

  // For the trade log: the note of a furni in the inventory, and of an own marketplace offer
  window.__fn_note = function(id) { return _notes.get(id) || ''; };
  window.__fn_offerNote = function(offer) { const s = slotOf(offer), ltd = links()[offer]; return s ? s.t : ltd ? db().ltd[ltd] || '' : ''; };
  window.__fn_isEnabled = function() { return _on; };
  window.__fn_setEnabled = function(on) {
    _on = !!on;
    localStorage.setItem(ON_KEY, String(_on));
    if (!_on) document.querySelectorAll('[data-ghk-notitie]').forEach(function(t) { t.removeAttribute('data-ghk-notitie'); });
    tick();
  };
})();

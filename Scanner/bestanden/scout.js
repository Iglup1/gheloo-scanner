// LTD scout (user, 2026-12-28): one farm account looks for LTDs at full speed and passes on what
// it sees; the others ("wachters") ask the hotel nothing and buy straight from the scout's page.
// Best scout = an account without its own (paid) proxy, first in the list. Silent for 15 s =
// another account takes over; meanwhile the wachters look for themselves (ltd-sniper.js).
// Scouts outside this PC (your own browser with a scout code, farms on other PCs) come in through
// scanner.databin.uk. All scouts work at the same time: whoever sees it first, wins.
// One scout per LTD page (user, 2026-12-30): the hotel answers ~3 page requests a second per account, so a scout
// with two pages sees each half as often. Every further page with LTDs gets a wachter of its own (part()).
const SILENT_MS = 15000, NEW_MS = 45000, BENCH_MS = 5 * 60000;
// 'Alleen verkennen' (buys nothing itself) goes first, then an account without a paid proxy
const rank = (c) => (c.acc.ltd && c.acc.ltd.kijkt ? 0 : 2) + (c.acc.proxy ? 1 : 0);
const best = (list) => list.reduce((a, c) => (!a || rank(c) < rank(a) ? c : a), null);
export class Scout {
  // clients() -> farm clients whose LTD Sniper takes part; key(c) -> account key; apply() -> push roles to all
  constructor({ clients, key, apply, log, uplink, me }) { Object.assign(this, { clients, key, apply, log, uplink, me }); this.src = new Map(); this.cur = null; this.at = 0; this.since = 0; this.pages = new Map(); this.bench = new Map(); this.told = new Map(); this.parts = new Map(); }
  // Pages per scout that was heard lately: { src -> { at, paginas } }
  fresh(now = Date.now()) { return [...this.src].filter((e) => now - e[1].at < SILENT_MS); }
  outside(now = Date.now()) { return this.fresh(now).some((e) => e[0] !== 'hier'); }
  // Is there one outside that goes before a paid scout here? Your own browser and free accounts do.
  // Two paid ones on two PCs: the lowest id stays, otherwise both would stop for each other.
  before(now = Date.now()) { const me = this.me ? this.me() : ''; return this.fresh(now).some((e) => e[0] !== 'hier' && (!e[1].paid || e[0] < me)); }
  role(c) { return !this.cur ? (this.away ? 'wachter' : '') : this.cur === this.key(c) ? 'verkenner' : 'wachter'; }

  // Setting `deel` of ltd-sniper.js for this account
  part(c) {
    if (!this.cur) return '';
    const k = this.key(c), ids = [...this.parts].filter((e) => k === this.cur || e[1].key === k).map((e) => e[0]).sort((a, b) => a - b);
    return ids.length ? (k === this.cur ? '!' : '') + ids.join() : '';
  }
  // Gives every page but the first an account of its own. true = something changed
  divide(all, now) {
    const before = [...this.parts].map((e) => e[0] + e[1].key).join(), src = this.src.get('hier');
    const pages = this.cur && src ? src.paginas.filter((p) => p[3] > 0).map((p) => p[0]).sort((a, b) => a - b).slice(1) : [];
    for (const [id, h] of this.parts) {
      const c = all.find((x) => this.key(x) === h.key);
      if (c && now - Math.max(h.at, h.since + NEW_MS - SILENT_MS) > SILENT_MS) { this.bench.set(h.key, now + BENCH_MS); this.log('warn', c.acc.username + ': hulpverkenner stuurt niets meer — pagina ' + id + ' gaat naar een ander'); }
      if (!c || !pages.includes(id) || h.key === this.cur || (this.bench.get(h.key) || 0) > now) this.parts.delete(id);
    }
    for (const id of pages) {
      if (this.parts.has(id)) continue;
      const busy = new Set([this.cur, ...[...this.parts.values()].map((h) => h.key)]);
      const can = all.filter((c) => !busy.has(this.key(c)) && (this.bench.get(this.key(c)) || 0) < now), c = best(can);
      if (!c) break; // too few accounts: the scout keeps this page
      this.parts.set(id, { key: this.key(c), at: 0, since: now });
      this.log('info', c.acc.username + ' verkent nu alleen "' + ((src.paginas.find((p) => p[0] === id) || [])[1] || id) + '"');
    }
    return before !== [...this.parts].map((e) => e[0] + e[1].key).join();
  }

  // Regularly, and after an account started or stopped
  tick(now = Date.now()) {
    const was = this.cur;
    this.choose(now);
    if (this.cur !== was) this.parts.clear(); // choose() told everybody; the new scout first says which pages there are
    else if (this.divide(this.clients(), now)) this.apply();
  }
  choose(now) {
    const all = this.clients();
    let cur = all.find((c) => this.key(c) === this.cur) || null;
    const silent = cur && now - Math.max(this.at, this.since + NEW_MS - SILENT_MS) > SILENT_MS;
    if (silent && all.length > 1) { this.bench.set(this.cur, now + BENCH_MS); this.log('warn', cur.acc.username + ': verkenner stuurt niets meer — een ander account neemt over'); cur = null; }
    const fit = all.filter((c) => (this.bench.get(this.key(c)) || 0) < now);
    // A scout outside this PC works too: then nobody here has to search through a paid proxy
    const away = this.outside(now), was = this.away;
    if (away !== !!was) this.log('info', away ? 'verkenner van buiten deze pc verbonden' : 'verkenner van buiten deze pc is weg');
    this.away = away;
    const yields = this.before(now);
    // Stay with the current one, unless a better one is there
    const top = best(yields ? fit.filter((c) => !c.acc.proxy) : fit);
    const pick = cur && !(yields && cur.acc.proxy) && (!top || rank(cur) <= rank(top)) ? cur : top || (yields ? null : cur || all[0]) || null;
    const k = pick ? this.key(pick) : null;
    if (k === this.cur) { if (!k && away !== !!was) this.apply(); return; }
    this.cur = k; this.parts.clear(); this.at = 0; this.since = now; this.src.delete('hier');
    if (pick) this.log('info', pick.acc.username + ' is nu de LTD-verkenner' + (pick.acc.proxy ? ' (via zijn proxy)' : ''));
    this.apply();
  }

  // A message out of a client's sniper
  receive(c, json) {
    const mine = [...this.parts.values()].filter((h) => h.key === this.key(c));
    if (this.key(c) !== this.cur && !mine.length) return null;
    let m; try { m = JSON.parse(json); } catch (e) { return null; }
    if (mine.length) {
      for (const h of mine) h.at = Date.now();
      if (m.t !== 'pagina') return null; // only "still here"
      if (this.uplink) this.uplink(Object.assign({}, m, { paid: !!c.acc.proxy }));
      return this.spread(null, m, c);
    }
    if (m.t === 'deel') return null;
    this.at = Date.now();
    if (this.uplink) this.uplink(Object.assign({}, m, { paid: !!c.acc.proxy }));
    return this.spread('hier', m, c);
  }
  // From another PC or your own browser. Only what a scout really sends gets through.
  receiveOutside(src, m) {
    if (!m || (m.t === 'leeft' ? !Array.isArray(m.paginas) || !m.paginas.every((p) => Array.isArray(p) && Number.isInteger(p[0])) : m.t !== 'pagina' || !Number.isInteger(m.id) || typeof m.raw !== 'string')) return null;
    const first = !this.src.has(src);
    const r = this.spread(String(src), m, null);
    if (first) this.tick();
    return r;
  }
  spread(src, m, c) {
    const t0 = Date.now(), s = this.src.get(src) || { paginas: [] };
    if (src !== null) { s.at = t0; s.paid = !!m.paid; this.src.set(src, s); } // null = a helper here
    if (m.t === 'pagina') this.pages.set(m.id, m);
    else {
      // One scout may see pages the other doesn't (VIP): the list is all of them together
      s.paginas = m.paginas;
      const all = new Map(); for (const e of this.fresh(t0)) for (const p of e[1].paginas) all.set(p[0], p);
      m = { t: 'leeft', paginas: [...all.values()] };
      for (const id of this.pages.keys()) if (!all.has(id)) this.pages.delete(id);
    }
    const to = this.clients().filter((x) => x !== c);
    return Promise.all(to.map(async (x) => {
      const missing = await x.sein(m);
      if (Array.isArray(missing)) for (const id of missing) if (this.pages.has(id)) await x.sein(this.pages.get(id));
      return missing !== null;
    })).then((r) => {
      if (m.t === 'pagina' && m.open && t0 - (this.told.get(m.id) || 0) > 60000) {
        this.told.set(m.id, t0);
        this.log('info', 'LTD open op ' + m.path + ' — ' + r.filter(Boolean).length + ' van ' + to.length + ' accounts ingeseind in ' + (Date.now() - t0) + ' ms');
      }
      return r;
    });
  }
}

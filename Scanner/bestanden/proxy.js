// One local relay per farm account with its own proxy (user, 2026-12-28).
//
// Brave can't log in to a proxy by itself and would send everything through it. So Brave talks to
// this relay on 127.0.0.1, and the relay decides per host:
//   PAID   leet.city + the Cloudflare captcha  -> the account's own proxy (this is what costs GB)
//   LIGHT  images.leet.city -> your normal internet from the first second (user, 2026-12-29: faster and cheaper).
//          Nearly all game files are here and the login cookie is never sent to it (it belongs to www only).
//          Only after a start where the hotel did not load: paid for one try (light(false))
//   SITE   www.leet.city: paid, except while farm.js warmSite() loads it in a profile WITHOUT a login (site(true))
//   DIRECT the few other files the hotel/Gheloo needs -> your normal internet
//   rest   (ads, Brave updates, Gheloo uploads, radio) -> refused
// Login and game connection NEVER fall back to your own IP: no proxy = no connection.
import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';

const PAID = ['leet.city', 'challenges.cloudflare.com'];
const LIGHT = ['images.leet.city'];
const SITE = ['www.leet.city']; // never proxy.leet.city: that is the game connection
const DIRECT = ['cdn.jsdelivr.net', 'data.databin.uk'];
const under = (h, list) => list.some((d) => h === d || h.endsWith('.' + d));
export function routeOf(host, light, site) {
  const h = String(host).toLowerCase().replace(/\.$/, '');
  if (/^(radio|stream|audio)\d*\./.test(h)) return 'off';
  if (light && under(h, LIGHT)) return 'direct';
  if (site && SITE.includes(h)) return 'direct';
  return under(h, PAID) ? 'paid' : under(h, DIRECT) ? 'direct' : 'off';
}

// The blank proxy windows (tabs.js): every site through the proxy. Only Leet's game pictures (as above) and Brave's
// own updates and block lists go over your own internet: those are big and no site sees them.
const BRAVE = ['componentupdater.brave.com', 'go-updater.brave.com', 'redirector.brave.com', 's3.brave.com', 'bravesoftware.com', 'safebrowsing.brave.com', 'variations.brave.com'];
const BRAVE_OFF = ['ads.brave.com', 'bsg.brave.com', 'usage-ping.brave.com', 'p3a.brave.com']; // ads and counters: refused

// host:port, host:port:user:pass, user:pass@host:port, with or without http://
export function parseProxy(text) {
  let s = String(text || '').trim();
  if (!s) return null;
  const scheme = /^([a-z0-9]+):\/\//i.exec(s);
  if (scheme && scheme[1].toLowerCase() !== 'http') throw new Error('proxy: alleen HTTP-proxy, geen ' + scheme[1] + ' (vraag de HTTP-poort bij je aanbieder)');
  if (scheme) s = s.slice(scheme[0].length);
  s = s.replace(/\/$/, '');
  let host, port, user = '', pass = '';
  // host:port:user:pass first: a password may hold an @
  const at = /^[^:@\s]+:\d{1,5}:[^:]+:/.test(s) && !/@[^:@\s]+:\d{1,5}$/.test(s) ? -1 : s.lastIndexOf('@');
  if (at >= 0) {
    const cred = s.slice(0, at), c = cred.indexOf(':');
    user = c < 0 ? cred : cred.slice(0, c); pass = c < 0 ? '' : cred.slice(c + 1);
    [host, port] = s.slice(at + 1).split(':');
  } else { const p = s.split(':'); [host, port, user = ''] = p; pass = p.slice(3).join(':'); }
  port = Number(port);
  if (!host || /\s/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('proxy niet herkend — gebruik host:poort:naam:wachtwoord');
  return { host, port, user, pass };
}
// For the GUI and the site: never the login
export function maskProxy(text) {
  if (!text) return '';
  try { const p = parseProxy(text); return p.host + ':' + p.port + (p.user ? ':••••' : ''); } catch (e) { return '••••'; }
}

export const used = { bytes: 0 }; // paid traffic of all relays since the last look (verbruik.js)
export class Relay {
  // all: a blank proxy window, every host goes through. control(req, res): its extension talks to us
  constructor(proxy, { all = false, control = null } = {}) { this.all = all; this.control = control; this.off = false; this.up = parseProxy(proxy); this.server = null; this.port = 0; this.sockets = new Set(); this.hosts = {}; this.isLight = true; this.isSite = false; this.paid = 0; this.lastError = ''; }

  // Pictures over your own internet (true) or the proxy (false) from now on. Open picture connections are closed (Brave opens new ones),
  // everything else, so also the game connection, stays exactly as it is.
  light(on) {
    if (this.isLight === !!on) return;
    this.isLight = !!on;
    for (const s of this.sockets) if (s.leetHost && under(s.leetHost, LIGHT)) s.destroy();
  }

  // The site itself over your own internet: ONLY while nobody is logged in (user, 2026-12-29).
  // Switching closes every open site connection, so nothing of the old way out is used again.
  site(on) {
    this.isSite = !!on;
    for (const s of this.sockets) if (s.leetHost && SITE.includes(s.leetHost)) s.destroy();
  }

  route(host) {
    if (!this.all) return routeOf(host, this.isLight, this.isSite);
    const h = String(host).toLowerCase().replace(/\.$/, '');
    if (under(h, BRAVE_OFF)) return 'off';
    return this.off || under(h, LIGHT) || under(h, BRAVE) ? 'direct' : 'paid';
  }
  // Another way out from now on. Everything open is cut, so nothing stays on the old IP.
  swap({ line, off }) {
    if (line !== undefined) this.up = parseProxy(line);
    if (off !== undefined) this.off = !!off;
    for (const s of this.sockets) s.destroy();
  }
  direct(host, port) {
    return new Promise((ok, no) => {
      const d = net.connect(port, host.replace(/^\[|\]$/g, ''), () => ok(d));
      this.sockets.add(d); d.on('close', () => { this.sockets.delete(d); no(new Error('verbinding gesloten')); }); d.on('error', no);
    });
  }
  // http:// pages: only the blank windows need them
  async plain(q, r) {
    const refuse = (code) => { if (r.headersSent) r.destroy(); else { r.statusCode = code; r.end(); } };
    let u; try { u = new URL(q.url); } catch (e) { return refuse(400); }
    if (u.protocol !== 'http:') return refuse(400);
    const route = this.route(u.hostname), port = Number(u.port) || 80;
    if (route === 'off') return refuse(403);
    let s;
    try { s = route === 'paid' ? await this.tunnel(u.hostname, port) : await this.direct(u.hostname, port); } catch (e) { return refuse(502); }
    if (q.destroyed && !q.complete) { s.destroy(); return; }
    const headers = { ...q.headers, connection: 'close' };
    for (const k of Object.keys(headers)) if (k.startsWith('proxy-')) delete headers[k];
    const out = http.request({ method: q.method, path: u.pathname + u.search, headers, setHost: false, createConnection: () => s });
    s.on('close', () => this.count(u.hostname, route, s.bytesRead + s.bytesWritten));
    out.on('response', (a) => { r.writeHead(a.statusCode, a.statusMessage, a.headers); a.on('error', () => r.destroy()); a.on('aborted', () => r.destroy()); a.pipe(r); });
    out.on('error', () => refuse(502));
    r.on('close', () => s.destroy()); q.on('error', () => s.destroy());
    q.pipe(out); s.resume();
  }

  count(host, route, n) {
    const h = this.hosts[host] || (this.hosts[host] = { route, bytes: 0, paid: 0 });
    h.bytes += n;
    if (route === 'paid') { h.paid += n; this.paid += n; used.bytes += n; }
  }

  // Resolves with a raw socket to host:port through the account's proxy
  tunnel(host, port) {
    return new Promise((ok, no) => {
      const s = net.connect(this.up.port, this.up.host);
      this.sockets.add(s); s.on('close', () => { this.sockets.delete(s); clearTimeout(timer); no(new Error('verbinding gesloten')); });
      const fail = (m) => { this.lastError = m; s.destroy(); no(new Error(m)); };
      const timer = setTimeout(() => fail('proxy antwoordt niet'), 20000);
      const onErr = (e) => { clearTimeout(timer); fail('proxy niet bereikbaar (' + (e.code || e.message) + ')'); };
      const onEnd = () => { clearTimeout(timer); fail('proxy verbrak de verbinding'); };
      let buf = Buffer.alloc(0);
      const onData = (d) => {
        buf = Buffer.concat([buf, d]);
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) { if (buf.length > 16384) { clearTimeout(timer); fail('proxy gaf een vreemd antwoord'); } return; }
        clearTimeout(timer);
        s.off('data', onData); s.off('error', onErr); s.off('end', onEnd);
        s.on('error', () => s.destroy());
        const code = Number((/^HTTP\/1\.\d (\d{3})/.exec(buf.toString('latin1')) || [])[1]);
        if (code !== 200) return fail(code === 407 ? 'proxy weigert naam/wachtwoord (407)' : 'proxy weigert (' + (code || '?') + ')');
        s.pause();
        if (buf.length > end + 4) s.unshift(buf.subarray(end + 4));
        this.lastError = '';
        ok(s);
      };
      s.on('data', onData); s.on('error', onErr); s.on('end', onEnd);
      s.on('connect', () => {
        const auth = this.up.user ? 'Proxy-Authorization: Basic ' + Buffer.from(this.up.user + ':' + this.up.pass).toString('base64') + '\r\n' : '';
        s.write('CONNECT ' + host + ':' + port + ' HTTP/1.1\r\nHost: ' + host + ':' + port + '\r\n' + auth + '\r\n');
      });
    });
  }

  async start(port) {
    if (this.server) return;
    // Plain http is only used by ads and trackers in a farm account: refused
    const srv = http.createServer((q, r) => {
      if (this.control && q.url.startsWith('/')) return this.control(q, r);
      if (this.all) return this.plain(q, r).catch(() => r.destroy());
      r.statusCode = 403; r.end();
    });
    srv.on('connect', async (q, c, head) => {
      this.sockets.add(c); c.on('close', () => this.sockets.delete(c)); c.on('error', () => c.destroy());
      const i = q.url.lastIndexOf(':'), host = q.url.slice(0, i), p = Number(q.url.slice(i + 1)) || 443, route = this.route(host);
      c.leetHost = host.toLowerCase();
      if (route === 'off') { c.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      let s;
      try {
        s = route === 'paid' ? await this.tunnel(host, p) : await this.direct(host, p);
      } catch (e) { c.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
      if (c.destroyed) { s.destroy(); return; }
      s.on('error', () => c.destroy()); s.on('close', () => c.destroy()); c.on('close', () => s.destroy());
      c.write('HTTP/1.1 200 OK\r\n\r\n');
      if (head && head.length) { this.count(host, route, head.length); s.write(head); }
      c.on('data', (d) => this.count(host, route, d.length)); s.on('data', (d) => this.count(host, route, d.length));
      c.pipe(s); s.pipe(c);
    });
    await new Promise((ok, no) => { srv.once('error', no); srv.listen(port, '127.0.0.1', ok); });
    srv.on('error', () => {});
    this.server = srv; this.port = srv.address().port;
  }

  // Country + IP that Leet sees, asked through the proxy itself (before Brave even starts)
  async info() {
    const raw = await this.tunnel('www.cloudflare.com', 443);
    return new Promise((ok, no) => {
      const t = tls.connect({ socket: raw, servername: 'www.cloudflare.com' }), timer = setTimeout(() => { t.destroy(); no(new Error('proxy te traag')); }, 15000);
      let txt = '';
      const done = () => {
        clearTimeout(timer); this.count('www.cloudflare.com', 'paid', raw.bytesRead + raw.bytesWritten);
        const ip = (/^ip=(\S+)/m.exec(txt) || [])[1], cc = (/^loc=([A-Z]{2})/m.exec(txt) || [])[1];
        raw.destroy();
        ip ? ok({ ip, cc: cc || null }) : no(new Error('proxy gaf geen IP terug'));
      };
      t.on('secureConnect', () => t.write('GET /cdn-cgi/trace HTTP/1.1\r\nHost: www.cloudflare.com\r\nConnection: close\r\n\r\n'));
      t.on('data', (d) => { txt += d; }); t.on('end', done);
      t.on('error', (e) => { clearTimeout(timer); raw.destroy(); no(new Error('proxy: ' + (e.code || e.message))); });
    });
  }

  top(n = 3) { return Object.entries(this.hosts).filter((e) => e[1].paid).sort((a, b) => b[1].paid - a[1].paid).slice(0, n).map(([h, v]) => h + ' ' + (v.paid / 1e6).toFixed(1) + ' MB').join(', '); }

  async stop() {
    const s = this.server; this.server = null;
    for (const x of this.sockets) x.destroy();
    if (s) await new Promise((r) => s.close(() => r()));
  }
}

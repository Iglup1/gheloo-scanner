// "Sterren farm": keeps several leet accounts online and AFK in their own AFK room.
//
// One account = one separate Brave profile (./farm-profiles/<name>) with its own remote
// debugging port (9250 + slot). Separate profiles are the only way to have several accounts
// logged in at once: within one profile every tab shares the same login token. Brave is
// started as a normal process (not by Playwright), so Cloudflare treats it like a real browser,
// and the unpacked Gheloo extension is loaded into it with --load-extension (verified working
// on Brave/Chromium 156, 2026-11-02) — that's what provides the AFK Room Builder hook
// (window.__arb, extensions/rooms/afk-room-builder.js) and the hotel state globals
// (window._ws / _selfName / Room).
//
// Accounts are started strictly one after another (user's requirement).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import * as L from './lib.js';
import { Relay } from './proxy.js';
import { pageRust } from './kamers.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const PROFILES_DIR = path.join(HERE, 'farm-profiles');
export const BASE_PORT = 9250;
export const RELAY_PORT = 9350; // + slot: local relay of an account with its own proxy (proxy.js)
const PROXY_INFO_MS = 10 * 60 * 1000;
// Pictures the hotel shows on its reception screen, camera photos and music: an AFK account needs none
const SKIP_URLS = ['*images.leet.city/c_images/reception/*', '*images.leet.city/leet-camera/*', '*.mp3*', '*.ogg*'];
const HOTEL_URL = L.LEET + '/hotel';
// A client whose Gheloo ping stays "bevroren" this long is treated as dropped: it gets logged
// in again and sent back to its room (user's rule: 3 minutes).
export const FROZEN_LIMIT_MS = 3 * 60 * 1000;

const sleep = L.sleep;
const log = (level, ...a) => L.log('farm', level, ...a);

// ── Extension location ──────────────────────────────────────────────────────────────────────
// Layout: gheloo-main/Scanner/ (this file) next to gheloo-main/Logger/ (the extension); in the
// packaged zip one level deeper (Scanner/bestanden/). Otherwise the GUI setting is used.
function isGhelooExtension(dir) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    return /gheloo/i.test(m.name || '');
  } catch (e) { return false; }
}
// Menu layout for the farm accounts (Logger/core/uit.js): what is hidden in it does not start.
// These always start, the scanner works with them: LTD Sniper (+ scout), AFK Room Builder, ping.
const NEEDED = ['ltdsniper', 'afkbuilder', 'ping'];
// Takes the link of the menu (pencil > Layouts > Link) or only the text in it. null = not a layout
export function readLayout(link) {
  const t = String(link || '').trim(), m = /[#&]ghk-layout=([\w-]+)/.exec(t), text = m ? m[1] : t;
  if (!/^[\w-]+$/.test(text)) return null;
  try {
    const d = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!Array.isArray(d.l.lists.__hidden)) return null;
    return { text, name: String(d.n || '').trim().slice(0, 30) || 'Layout', hidden: d.l.lists.__hidden.filter((x) => !NEEDED.includes(x)).length };
  } catch (e) { return null; }
}
export function findExtensionPath(configured) {
  const home = process.env.USERPROFILE || '';
  const candidates = [configured, path.resolve(HERE, '..', 'Logger'), path.resolve(HERE, '..', '..', 'Logger'),
    path.join(home, 'OneDrive', 'Bureaublad', 'gheloo-main', 'Logger'), path.join(home, 'Desktop', 'gheloo-main', 'Logger'),
    // old layout (extension in the repo root)
    path.resolve(HERE, '..'), path.resolve(HERE, '..', '..'),
    path.join(home, 'OneDrive', 'Bureaublad', 'gheloo-main'), path.join(home, 'Desktop', 'gheloo-main')].filter(Boolean);
  return candidates.find(isGhelooExtension) || null;
}

// ── Surfshark VPN ───────────────────────────────────────────────────────────────────────────
// The Surfshark extension (MV3, proxy-based, has a "key" so its id is stable when loaded
// unpacked) is loaded from your own Brave profile into every farm profile, and its LOGIN is
// copied along: Surfshark keeps everything (auth-token, renew token, account cache) in
// chrome.storage.local = "<profile>/Local Extension Settings/<id>". Copying that folder into a
// fresh farm profile makes it logged in — no e-mail code (verified 2026-11-02).
// Connecting: the extension may open its own popup page (Brave blocks opening it from outside —
// ERR_BLOCKED_BY_CLIENT — but chrome.tabs.create from its own service worker works), and one
// click on a location ("Recently used" chip, or via the location search) connects within
// seconds. Each account gets its own country (by slot) so the accounts have different IPs.
export const SURFSHARK_ID = 'ailoabdmgclmfmhdagmlohpjlbpffblp';

// Your own internet IP (Node's request, so never through a browser VPN). A farm client whose
// IP equals this one is NOT on the VPN — even if the country matches (e.g. you're in Belgium
// and BE is an allowed exit). Cached for 5 minutes.
let _home = { ip: null, at: 0 };
export async function homeIp() {
  if (_home.ip && Date.now() - _home.at < 5 * 60000) return _home.ip;
  for (const u of ['https://1.1.1.1/cdn-cgi/trace', 'https://www.cloudflare.com/cdn-cgi/trace']) {
    try {
      const t = await (await fetch(u, { signal: AbortSignal.timeout(5000) })).text();
      const m = /ip=([^\s]+)/.exec(t);
      if (m) { _home = { ip: m[1], at: Date.now() }; return m[1]; }
    } catch (e) { /* try the next one */ }
  }
  return _home.ip;
}
export function findSurfsharkPath(configured) {
  const ok = (d) => { try { return fs.existsSync(path.join(d, 'manifest.json')) && /ailoabdmg|surfshark/i.test(d + fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')); } catch (e) { return false; } };
  if (configured && ok(configured)) return configured;
  const userData = path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware', 'Brave-Browser', 'User Data');
  let profiles = [];
  try { profiles = fs.readdirSync(userData).filter((p) => p === 'Default' || /^Profile \d+$/.test(p)); } catch (e) { return null; }
  for (const prof of profiles) {
    const base = path.join(userData, prof, 'Extensions', SURFSHARK_ID);
    let versions = [];
    try { versions = fs.readdirSync(base).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); } catch (e) { continue; }
    for (const v of versions.reverse()) { const d = path.join(base, v); if (ok(d)) return d; }
  }
  return null;
}

// Surfshark's storage folder next to the extension folder that findSurfsharkPath found:
//   .../User Data/<profile>/Extensions/<id>/<version>  ->  .../User Data/<profile>/Local Extension Settings/<id>
function surfsharkStorageSource(extDir) {
  if (!extDir) return null;
  const prof = path.resolve(extDir, '..', '..', '..');
  const d = path.join(prof, 'Local Extension Settings', SURFSHARK_ID);
  return fs.existsSync(d) ? d : null;
}
// Copies your Surfshark login into this farm profile (only when it has none yet, so a profile
// keeps its own refreshed tokens). force=true re-copies (used when Surfshark turned out logged out).
export function copySurfsharkLogin(username, extDir, force) {
  const src = surfsharkStorageSource(extDir);
  if (!src) return false;
  const dst = path.join(profileDir(username), 'Default', 'Local Extension Settings', SURFSHARK_ID);
  if (!force && fs.existsSync(path.join(dst, 'CURRENT'))) return false;
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    if (f === 'LOCK') continue; // held by your running Brave; not needed
    try { fs.copyFileSync(path.join(src, f), path.join(dst, f)); } catch (e) { /* a file in use: skip */ }
  }
  return true;
}
// Which "Recently used"/search label belongs to a country code.
// Country code (as Cloudflare reports it) -> name in Surfshark's location list.
const COUNTRY_NAMES = {
  NL: 'Netherlands', BE: 'Belgium', DE: 'Germany', FR: 'France', LU: 'Luxembourg', GB: 'United Kingdom',
  CH: 'Switzerland', AT: 'Austria', DK: 'Denmark', IE: 'Ireland', IT: 'Italy', ES: 'Spain', CZ: 'Czech Republic',
  PL: 'Poland', SE: 'Sweden', NO: 'Norway', FI: 'Finland', PT: 'Portugal', HU: 'Hungary', SK: 'Slovakia',
  SI: 'Slovenia', HR: 'Croatia', RO: 'Romania', BG: 'Bulgaria', GR: 'Greece', EE: 'Estonia', LV: 'Latvia', LT: 'Lithuania',
  IS: 'Iceland', RS: 'Serbia', US: 'United States', CA: 'Canada',
};
// Default preference: EU / close to Belgium first, then further.
export const DEFAULT_VPN_ORDER = 'NL,BE,DE,FR,LU,GB,CH,AT,DK,IE,IT,ES,CZ,PL,SE,NO,FI,PT,HU,SK,SI,HR';

// ── Brave process per account ───────────────────────────────────────────────────────────────
// An account with its own proxy gets a clean profile next to the normal one: Surfshark leaves its
// proxy setting behind in a profile, and that wins from --proxy-server even when Surfshark itself is
// not loaded (seen live 2026-12-28: 407, ERR_INVALID_AUTH_CREDENTIALS).
export function profileDir(username, proxied) {
  return path.join(PROFILES_DIR, String(username).toLowerCase().replace(/[^a-z0-9_.-]/g, '_') + (proxied ? '.proxy' : ''));
}
async function portOpen(port) {
  try { const r = await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(1500) }); return r.ok; }
  catch (e) { return false; }
}
// Nobody listens on this port (a port can be taken by any program, not only a Brave)
export function portFree(port) {
  return new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.listen(port, '127.0.0.1', () => s.close(() => res(true))); });
}
const _given = new Set(); // handed out below: two accounts starting side by side must not get the same one
async function otherPort([from, to]) {
  for (let p = to; p >= from; p--) {
    if (_given.has(p)) continue;
    _given.add(p);
    if (await portFree(p)) return p;
    _given.delete(p);
  }
  throw new Error('geen vrije debug-poort tussen ' + from + ' en ' + to);
}
// Same proxy login, other session name = another home connection with its own IP. null = this line has no session.
export function freshSession(line, tag) {
  const t = String(line).replace(/-session-[A-Za-z0-9]+/, (m) => m + tag);
  return t === String(line) ? null : t;
}
// Faults of the proxy itself, found before Leet is contacted. NOT in here, on purpose: a wrong login (407), and
// anything Leet or its robot check answers. Those are not something to dodge with a new IP.
export const proxyFault = (m) => /^proxy(: | antwoordt| niet bereikbaar| verbrak| weigert \(| gaf| te traag| zit in|-IP .* al in gebruik)/.test(m);
// Login errors a person in the window can solve (robot check, captcha); not a wrong password or PIN
export const byHand = (m) => /HTTP 403|robotcontrole|captcha|Timeout|leek te lukken/i.test(m) && !/pincode|PIN /i.test(m);
const PROXY_TRIES = 4; // the line itself twice (a home line can miss one), then two new sessions
function launchBrave(username, port, extPaths, relayPort) {
  const exe = L.findBraveExecutable();
  if (!exe) throw new Error('Brave niet gevonden');
  const dir = profileDir(username, !!relayPort);
  fs.mkdirSync(dir, { recursive: true });
  const args = [
    '--user-data-dir=' + dir,
    '--remote-debugging-port=' + port,
    '--no-first-run', '--no-default-browser-check',
    '--mute-audio',
    // keep an AFK client fully alive when its window is in the background / minimised
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--window-size=900,700',
  ];
  const exts = (Array.isArray(extPaths) ? extPaths : [extPaths]).filter(Boolean);
  if (exts.length) args.push('--load-extension=' + exts.join(','), '--disable-features=DisableLoadExtensionCommandLineSwitch');
  // Everything through the local relay; WebRTC may not go around it
  if (relayPort) args.push('--proxy-server=http://127.0.0.1:' + relayPort, '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp');
  args.push(relayPort ? 'about:blank' : L.LEET + '/'); // with a proxy warmSite() decides how the site is opened
  spawn(exe, args, { detached: true, stdio: 'ignore' }).unref();
}
// Debug ports of the Braves that run on this account's own profile
async function ownPorts(username) {
  if (process.platform !== 'win32') return [];
  const ps = "Get-CimInstance Win32_Process -Filter \"name='brave.exe'\" | Where-Object { $_.CommandLine -match '" + profileNeedle(username) + "' } | ForEach-Object { $_.CommandLine }";
  const out = await new Promise((res) => execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000 }, (e, o) => res(String(o || ''))));
  return [...out.matchAll(/--remote-debugging-port=(\d+)/g)].map((m) => Number(m[1]));
}
// Closes only the Brave processes of this account's profile (never your own Brave).
// First asks Brave to quit by itself: it writes cookies to disk only now and then, so a hard kill
// throws away a robot check that was just ticked (or a fresh login). What is left after 6 s is killed.
export async function closeBrave(username) {
  if (process.platform !== 'win32') return;
  const match = "Get-CimInstance Win32_Process -Filter \"name='brave.exe'\" | Where-Object { $_.CommandLine -match '" + profileNeedle(username) + "' }";
  const run = (ps) => new Promise((res) => execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000 }, (e, out) => res(String(out || ''))));
  // The port comes from the process itself: after reordering accounts a slot's port can belong to another one
  const out = await run(match + ' | ForEach-Object { $_.CommandLine }');
  if (!out.trim()) return;
  const ports = [...new Set([...out.matchAll(/--remote-debugging-port=(\d+)/g)].map((m) => m[1]))];
  const asked = (await Promise.all(ports.map(askQuit))).some(Boolean);
  if (asked) await run('for ($i = 0; $i -lt 12; $i++) { if (-not (' + match + ')) { break }; Start-Sleep -Milliseconds 500 }');
  await killBrave(username);
}
// Browser.close over a plain socket: works too while we are let go of the browser (humanCheck)
async function askQuit(port) {
  try {
    const v = await (await fetch('http://127.0.0.1:' + port + '/json/version', { signal: AbortSignal.timeout(1500) })).json();
    return await new Promise((res) => {
      const ws = new WebSocket(v.webSocketDebuggerUrl), t = setTimeout(() => { ws.close(); res(false); }, 3000);
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
      ws.onmessage = () => { clearTimeout(t); res(true); };
      ws.onerror = () => { clearTimeout(t); res(false); };
    });
  } catch (e) { return false; }
}
// Both profiles of this account, but not those of a name that starts the same (kadet / kadetj)
function profileNeedle(username) {
  return (profileDir(username).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\.proxy)?(["\\s\\\\]|$)').replace(/'/g, "''");
}
export function killBrave(username) {
  if (process.platform !== 'win32') return Promise.resolve();
  const needle = profileNeedle(username);
  const ps = "Get-CimInstance Win32_Process -Filter \"name='brave.exe'\" | Where-Object { $_.CommandLine -match '" + needle + "' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }";
  return new Promise((res) => execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000 }, () => res()));
}

// ── One farm client ─────────────────────────────────────────────────────────────────────────
// acc: { username, password, pin, roomId }  — slot: 0-based position (port = BASE_PORT + slot)
export class FarmClient {
  constructor(acc, slot) {
    this.acc = acc;
    this.rotates = false;   // moves from room to room (kamers.js)
    this.slot = slot;
    this.port = BASE_PORT + slot;
    this.spare = [9300, 9349]; // debug ports to go to when that one is taken
    this.browser = null;
    this.page = null;
    this.status = 'uit';
    this.frozenSince = null;
    this.detail = '';
    this.since = null;
    this.stars = null;      // last read from the purse
    this.starsStart = null; // first reading after the farm (re)started this account
    this.failCount = 0;     // consecutive failed starts — drives the retry back-off
    this.lastFail = 0;
    this.stops = 0;         // how often stop() was called
    this.relay = null;      // proxy.js, only for an account with its own proxy
    this.relayFor = '';     // the proxy text that relay (and the running Brave) was started with
    this.proxyCc = null; this.proxyIp = null; this.proxyAt = 0;
    this.paidFiles = false; // game files through the proxy too (only after a failed load)
  }
  // Stopped (or replaced, VPN/proxy switch) while a start was busy: that start must not go on.
  // A start remembers this.stops at its beginning and passes it here.
  notStopped(at) { if (this.retired || this.stops !== at) throw new Error('gestopt'); }
  // page.evaluate that gives up: on Leet's robot page it can hang for ever and block the whole farm
  look(fn, arg, ms = 15000) {
    let t;
    return Promise.race([this.page.evaluate(fn, arg), new Promise((r) => { t = setTimeout(() => r(null), ms); })]).catch(() => null).finally(() => clearTimeout(t));
  }
  set(status, detail) { this.status = status; this.detail = detail || ''; if (this.onChange) this.onChange(); }

  // Starts the relay and checks the proxy BEFORE Brave opens: right country, not your own IP and
  // not the IP of another farm account. opts: { countries: [..], usedIps: [..] }
  // A fault of the proxy itself: again, then with a new session of the same login. That one stays until stop().
  async ensureProxy(opts) {
    const text = String(this.acc.proxy || '').trim(), at = this.stops;
    for (let n = 1; ; n++) {
      try { return await this.tryProxy(opts, text); } catch (e) {
        const line = n < 2 ? '' : freshSession(text, 'x' + Date.now().toString(36));
        if (n >= PROXY_TRIES || line === null || !proxyFault(e.message)) throw e;
        this.notStopped(at);
        log('warn', this.acc.username + ': ' + e.message + (line ? ' — neemt een nieuw IP' : ' — nog eens proberen'));
        this.set('proxy…', line ? 'nieuw IP nemen' : 'nog eens proberen');
        if (line) { this.relayFor = null; this.nextLine = line; } // tryProxy closes the old way out first
        await sleep(1500);
        this.notStopped(at);
      }
    }
  }
  async tryProxy(opts, text) {
    if (this.relayFor !== text) { // new, changed or removed: a running Brave still has the old way out
      if (this.browser) await this.browser.close().catch(() => {});
      this.browser = null; this.page = null;
      await this.closeRelay();
      await closeBrave(this.acc.username);
    }
    if (!text) return;
    if (!this.relay) {
      const r = new Relay(this.nextLine || text);
      this.nextLine = '';
      await closeBrave(this.acc.username); // a leftover Brave may have been started without the relay
      await r.start(RELAY_PORT + this.slot).catch((e) => {
        if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
        return r.start(0); // taken: Windows picks a free one
      });
      this.relay = r; this.relayFor = text; this.proxyAt = 0;
    }
    await this.checkProxy(opts, true);
  }
  // Throws when this proxy may not be used (any more)
  async checkProxy(opts, now) {
    if (!this.relay || (!now && Date.now() - this.proxyAt < PROXY_INFO_MS)) return;
    if (now) this.set('proxy…', 'land en IP controleren');
    let i, home;
    try { [i, home] = await Promise.all([this.relay.info(), homeIp()]); }
    catch (e) {
      if (now) throw e;
      // A hiccup while the account is in the hotel: the relay never falls back to your own IP, so
      // leave it in peace (a restart can bring a new robot check) and look again in a minute
      log('warn', this.acc.username + ': ' + e.message + ' — account blijft aan, over een minuut opnieuw kijken');
      this.proxyAt = Date.now() - PROXY_INFO_MS + 60000;
      return;
    }
    if (!home && !now) return;
    if (!home) throw new Error('eigen IP niet te bepalen — proxy niet te controleren');
    if (i.ip === home) throw new Error('proxy geeft je eigen IP');
    if (opts.countries.length && !opts.countries.includes(i.cc)) throw new Error('proxy zit in ' + (i.cc || '?') + ', niet in ' + opts.countries.join('/'));
    if (opts.usedIps.includes(i.ip)) throw new Error('proxy-IP ' + i.ip + ' is al in gebruik door een ander account');
    if (this.proxyIp && this.proxyIp !== i.ip) log('warn', this.acc.username + ': proxy-IP gewisseld ' + this.proxyIp + ' → ' + i.ip);
    else if (now) log('info', this.acc.username + ': proxy goed (' + i.cc + ' ' + i.ip + ')');
    this.proxyIp = i.ip; this.proxyCc = i.cc; this.proxyAt = Date.now();
  }
  async closeRelay() {
    const r = this.relay;
    this.relay = null; this.relayFor = ''; this.proxyIp = null; this.proxyCc = null;
    if (!r) return;
    log('info', this.acc.username + ': proxy-verbruik ' + (r.paid / 1e6).toFixed(1) + ' MB' + (r.paid ? ' (' + r.top() + ')' : ''));
    await r.stop();
  }

  // Never attach to somebody else's browser: a taken port that is not ours is swapped for a free one
  async ensurePort() {
    if ((this.browser && this.browser.isConnected()) || await portFree(this.port)) return;
    if ((await ownPorts(this.acc.username)).includes(this.port)) return;
    await this.newPort('is bezet');
  }
  async newPort(why) {
    const old = this.port, p = await otherPort(this.spare);
    _given.delete(old); this.port = p;
    log('info', this.acc.username + ': debug-poort ' + old + ' ' + why + ' — neemt ' + p);
  }

  async connect(extPath, vpn) {
    const at = this.stops;
    this.notStopped(at);
    this.connArgs = [extPath, vpn];
    if (this.page && !this.page.isClosed() && this.browser && this.browser.isConnected()) return this.page;
    await this.ensurePort();
    if (!(await portOpen(this.port))) {
      this.set('starten…', 'Brave-profiel openen');
      // A leftover Brave of this profile without the debug port (e.g. from an earlier session)
      // would swallow the new launch — Chromium hands it to the running process — and the port
      // would never open ("Brave kwam niet op"). Close those first.
      await closeBrave(this.acc.username);
      await sleep(1000);
      this.notStopped(at);
      if (vpn && vpn.enabled && copySurfsharkLogin(this.acc.username, vpn.path)) log('info', this.acc.username + ': Surfshark-login gekopieerd uit je Brave');
      let up = false;
      for (let n = 0; n < 2 && !up; n++) {
        if (n) { await closeBrave(this.acc.username); this.notStopped(at); await this.newPort('ging niet open'); }
        launchBrave(this.acc.username, this.port, [extPath, vpn && vpn.enabled ? vpn.path : null], this.relay ? this.relay.port : 0);
        for (let i = 0; i < 30 && !(up = await portOpen(this.port)); i++) { this.notStopped(at); await sleep(1000); }
      }
      if (!up) throw new Error('Brave kwam niet op (poort ' + this.port + ')');
    }
    this.browser = await chromium.connectOverCDP('http://127.0.0.1:' + this.port, { timeout: 20000 });
    this.browser.on('disconnected', () => { this.browser = null; this.page = null; });
    const ctx = this.browser.contexts()[0];
    // Marktplaats scanner + alerts off in farm accounts (user, 2026-11-02): an AFK account has no
    // use for them, and their polling/bubbles only cost CPU. This is the farm profile's own
    // localStorage — your normal Brave keeps whatever you had set there.
    // The shop scans too (2026-12-30): they fetch the 163 KB index and use up the page requests of the LTD scout.
    await ctx.addInitScript(() => {
      if (!/leet\.city$/.test(location.hostname)) return;
      try { localStorage.setItem('__gh_rcAutoScanOn', '0'); } catch (e) { /* ignore */ }
      for (const k of ['__ghk_mplivescan_settings', '__ghk_mpsrv_settings', '__ghk_verborgen_settings']) {
        try { const v = JSON.parse(localStorage.getItem(k) || '{}') || {}; v.on = false; localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ }
      }
    }).catch(() => {});
    // Surfshark opens a welcome/onboarding page on its first start in a profile — it ends up
    // in front of the hotel tab, so close it.
    for (const p of ctx.pages()) if (/surfshark\.com\/.*onboarding/i.test(p.url())) await p.close().catch(() => {});
    const pages = ctx.pages().filter((p) => !p.url().startsWith('chrome-extension://') && !p.url().startsWith('devtools://'));
    this.page = pages.find((p) => /leet\.city/.test(p.url())) || pages[0] || await ctx.newPage();
    // What this account's LTD Sniper sees as scout (scout.js)
    await this.page.exposeBinding('__ghk_sein', (_, json) => { if (this.onSein) this.onSein(json); }).catch((e) => log('warn', this.acc.username + ': verkenner-lijn mislukt: ' + e.message.split('\n')[0]));
    if (this.relay) {
      // Blocking through CDP keeps the browser cache working (Playwright's own route() turns it off)
      try { const cdp = await ctx.newCDPSession(this.page); await cdp.send('Network.enable'); await cdp.send('Network.setBlockedURLs', { urls: SKIP_URLS }); }
      catch (e) { log('warn', this.acc.username + ': plaatjes overslaan lukt niet: ' + e.message.split('\n')[0]); }
    }
    return this.page;
  }

  // Is there a login in this profile? Looks at the cookies and at localStorage.browser_token, on an empty
  // page that we answer ourselves: nothing goes to Leet. In doubt: yes.
  async hasLogin() {
    const ctx = this.page.context();
    if ((await ctx.cookies()).some((c) => /(^|\.)leet\.city$/.test(c.domain) && !/^(__)?cf_|^__cf|^_cf/.test(c.name))) return true;
    const cdp = await ctx.newCDPSession(this.page);
    try {
      cdp.on('Fetch.requestPaused', (e) => cdp.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/html' }, { name: 'Cache-Control', value: 'no-store' }], body: '' }).catch(() => {}));
      await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
      await this.page.goto(L.LEET + '/leeg', { waitUntil: 'commit', timeout: 10000 });
      const r = await this.look(() => ({ here: location.hostname, token: !!localStorage.getItem('browser_token') }));
      return !(r && /(^|\.)leet\.city$/.test(r.here) && r.token === false);
    } finally {
      await this.page.goto('about:blank').catch(() => {});
      await cdp.send('Fetch.disable').catch(() => {}); await cdp.detach().catch(() => {});
    }
  }
  // Loads the site once over your own internet so its files are in the browser cache before the proxy is
  // used. Only without a login: Leet may see your own IP then, never while logged in (user, 2026-12-29).
  async warmSite() {
    if (!this.relay || !this.page || !/^(about:blank|chrome:\/\/newtab)/.test(this.page.url())) return false;
    if (await this.hasLogin().catch(() => true)) return false;
    const ctx = this.page.context();
    this.set('site laden…', 'zonder proxy, nog niet ingelogd');
    try {
      this.relay.site(true);
      await this.page.goto(L.LEET + '/', { waitUntil: 'load', timeout: 20000 });
      await this.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    } catch (e) { log('info', this.acc.username + ': site vooraf laden lukte niet — gewoon verder via de proxy'); }
    finally {
      await this.page.goto('about:blank').catch(() => {});
      if (this.relay) this.relay.site(false);
    }
    // Cookies given to your own IP must not come along to the proxy; no login was here, so nothing is lost
    await ctx.clearCookies({ domain: /(^|\.)leet\.city$/ });
    return true;
  }

  // Exit country + IP as Cloudflare sees them (leet.city/cdn-cgi/trace — same origin, no CORS).
  async vpnInfo() {
    const page = this.page;
    if (!page || page.isClosed()) return null;
    if (!/leet\.city/.test(page.url())) await page.goto(L.LEET + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
    return this.look(async () => {
      try {
        const t = await (await fetch('/cdn-cgi/trace', { cache: 'no-store' })).text();
        return { cc: (/loc=([A-Z]{2})/.exec(t) || [])[1] || null, ip: (/ip=([^\s]+)/.exec(t) || [])[1] || null };
      } catch (e) { return null; }
    });
  }
  async vpnCountry() { const i = await this.vpnInfo(); return i ? i.cc : null; }
  // On the VPN = allowed exit country AND not your own home IP.
  async vpnOk(vpn) {
    const [info, home] = await Promise.all([this.vpnInfo(), homeIp()]);
    // Any country is fine (user's choice) as long as it's really the VPN (not your home IP) and
    // no other farm account already uses that country (vpn.taken).
    const ok = !!(info && info.cc && info.ip && info.ip !== home && !(vpn.taken || []).includes(info.cc));
    if (info && info.ip && info.ip !== home) this.vpnIp = info.ip;
    return { ok, cc: info && info.cc, sameAsHome: !!(info && home && info.ip === home) };
  }
  // Puts this account on the VPN in a country of its own. vpn.countries is a PREFERENCE order
  // (EU / close to Belgium first); account N starts at the N-th country and skips countries
  // other farm accounts already use (vpn.taken), so every profile ends up in a different country.
  async ensureVpn(vpn) {
    if (!vpn || !vpn.enabled) return null;
    let st = await this.vpnOk(vpn);
    if (st.ok) return st.cc;
    const taken = vpn.taken || [];
    const why = st.sameAsHome ? 'nog op je eigen IP (' + (st.cc || '?') + ')' : st.cc ? 'land ' + st.cc + ' al in gebruik door een ander account' : 'nog geen verbinding';
    this.set('vpn…', why + ' — Surfshark verbinden');
    log('info', this.acc.username + ': VPN nodig — ' + why + (taken.length ? ' (bezet: ' + taken.join(', ') + ')' : ''));
    const n = vpn.countries.length;
    const order = vpn.countries.map((_, k) => vpn.countries[(this.slot + k) % n]).filter((cc) => !taken.includes(cc));
    const tab = await this.openSurfsharkPage();
    try {
      for (const want of order) {
        // another account (starting at the same time) may have picked this one meanwhile
        if ((vpn.taken || []).includes(want)) continue;
        this.vpnTrying = want;
        for (let attempt = 1; attempt <= 2 && !st.ok; attempt++) {
          const clicked = await this.clickVpnLocation(tab, want);
          log('info', this.acc.username + ': Surfshark → ' + (clicked || want + ' (geen echte server gevonden, volgende land)') + (attempt > 1 ? ' (poging ' + attempt + ')' : ''));
          if (!clicked) break;
          for (let i = 0; i < 8; i++) {
            await sleep(2000);
            st = await this.vpnOk(vpn);
            if (st.ok || (st.cc && !st.sameAsHome && i >= 3)) break; // on the VPN but a taken country: retry
          }
        }
        if (st.ok) break;
      }
    } finally { this.vpnTrying = null; await tab.close().catch(() => {}); }
    if (st.ok) { log('info', this.acc.username + ': VPN verbonden (' + st.cc + ')'); return st.cc; }
    if (st.cc && !st.sameAsHome) {
      // On the VPN, but only in a country another account already has — better online than not.
      log('warn', this.acc.username + ': VPN actief in ' + st.cc + ', maar dat land gebruikt al een ander account — toch verder');
      return st.cc;
    }
    throw new Error('VPN niet verbonden (' + (st.sameAsHome ? 'nog je eigen IP' : 'land: ' + (st.cc || '?')) + ') — klik "VPN" bij dit account om Surfshark te bekijken');
  }
  // Surfshark's own popup page in a tab, opened BY the extension (Brave refuses it from outside).
  async openSurfsharkPage() {
    const ctx = this.browser.contexts()[0];
    let sw = null;
    for (let i = 0; i < 30 && !sw; i++) { sw = ctx.serviceWorkers().find((w) => w.url().includes(SURFSHARK_ID)) || null; if (!sw) await sleep(500); }
    if (!sw) throw new Error('Surfshark-extensie draait niet in dit profiel');
    const loggedIn = await sw.evaluate(async () => !!(await chrome.storage.local.get('auth-token'))['auth-token']).catch(() => true);
    if (!loggedIn) throw new Error('Surfshark is uitgelogd in dit profiel — log in je eigen Brave in bij Surfshark; de login wordt opnieuw gekopieerd bij de volgende start');
    const waitPage = ctx.waitForEvent('page', { predicate: (p) => p.url().includes(SURFSHARK_ID), timeout: 15000 });
    await sw.evaluate(() => chrome.tabs.create({ url: chrome.runtime.getURL('index.html'), active: false }));
    const tab = await waitPage;
    await tab.setViewportSize({ width: 400, height: 640 }).catch(() => {});
    await sleep(3500);
    return tab;
  }
  // Picks a country through Surfshark's location picker (verified UI, 2026-11-02): click the
  // current-location card (the role=button just before the Pause/Connect button) → a
  // "Search" input + a list of role=button rows "<Country> <city|Fastest>" appears → type the
  // country → click its first row that is NOT a "Virtual location" (those servers sit in
  // another country; that's what made "Luxembourg" show up as PT). Returns the label or null.
  async clickVpnLocation(tab, cc) {
    const name = COUNTRY_NAMES[cc] || cc;
    try {
      let search = tab.locator('input[placeholder="Search"]');
      if (!(await search.isVisible().catch(() => false))) {
        const marked = await tab.evaluate(() => {
          const btn = [...document.querySelectorAll('button')].find((b) => /^(pause|connect|resume|verbinden|pauzeren)$/i.test((b.innerText || '').trim()));
          if (!btn) return false;
          const cards = [...document.querySelectorAll('div[role="button"]')].filter((d) => d.offsetParent && (d.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING));
          const card = cards[cards.length - 1];
          if (!card) return false;
          card.setAttribute('data-gh-card', '1');
          return true;
        });
        if (!marked) return null;
        await tab.locator('[data-gh-card="1"]').click({ timeout: 4000 });
        search = tab.locator('input[placeholder="Search"]');
        await search.waitFor({ timeout: 5000 });
      }
      await search.fill('');
      await search.fill(name);
      // the result list renders a moment after typing — wait for a matching row (up to 6s)
      for (let w = 0; w < 12; w++) {
        await sleep(500);
        const n = await tab.locator('div[role="button"]').filter({ hasText: new RegExp('^\\s*' + name, 'i') }).count().catch(() => 0);
        if (n) break;
      }
      const rows = tab.locator('div[role="button"]').filter({ hasText: new RegExp('^\\s*' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') })
        .filter({ hasNotText: /virtual location/i });
      if (!(await rows.count())) return null;
      await rows.first().click({ timeout: 4000 });
      return name;
    } catch (e) { return null; }
  }
  // "VPN" button: shows this account's Surfshark window (status / manual change).
  async openVpnSetup(extPath, vpn) {
    if (this.acc.proxy) throw new Error('dit account gebruikt een eigen proxy, geen Surfshark');
    await this.connect(extPath, vpn);
    const tab = await this.openSurfsharkPage();
    await tab.bringToFront().catch(() => {});
  }

  // LTD Sniper of this account (window.__ltd, extensions/exploits/ltd-sniper.js). Its settings
  // live in this profile's own localStorage, so every account keeps its own. null = not loaded.
  async ltdGet() {
    if (!this.page || this.page.isClosed()) return null;
    return this.look(() => (window.__ltd ? window.__ltd.get() : null));
  }
  async ltdSet(patch) {
    if (!this.page || this.page.isClosed()) return null;
    return this.look((p) => (window.__ltd ? window.__ltd.set(p) : null), patch);
  }

  async ltdAanbod() { return this.page && !this.page.isClosed() ? this.look(() => (window.__ltd && window.__ltd.aanbod ? window.__ltd.aanbod() : null)) : null; }
  async ltdDoe(what, on) {
    if (!this.page || this.page.isClosed()) return 'venster is niet open';
    const r = await this.look(([w, o]) => (window.__ltd && window.__ltd.doe ? window.__ltd.doe(w, o) : 'oude Gheloo in dit venster: Stop en Start dit account'), [what, on]);
    return r === null ? 'venster antwoordt niet' : r;
  }

  // false = the window is really gone. A lost line to a window that is still there is picked up again.
  async alive() {
    if (this.browser && this.browser.isConnected() && this.page && !this.page.isClosed()) return true;
    if (!(await portOpen(this.port)) || !(await ownPorts(this.acc.username)).includes(this.port)) return false;
    try { await this.connect(...this.connArgs); return true; } catch (e) { return false; }
  }
  // Puts this account's window in front, also when it was minimised or behind others
  async show() {
    if (!(await this.alive())) throw new Error('het venster van ' + this.acc.username + ' is niet open');
    const cdp = await this.page.context().newCDPSession(this.page);
    try {
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: 60, top: 60, width: 900, height: 700 } });
    } finally { await cdp.detach().catch(() => {}); }
    await this.page.bringToFront().catch(() => {});
  }

  // A message of the scout for this account's sniper. null = not listening
  async sein(m) {
    if (!this.page || this.page.isClosed()) return null;
    return this.page.evaluate((x) => (window.__ltd && window.__ltd.sein ? window.__ltd.sein(x) : null), m).catch(() => null);
  }

  // Leet's "Ben jij een robot?" page. That is for a person to tick, so we only show the window and
  // wait. Returns true when there was a check and it is gone; throws when nobody did it in 3 min (the window
  // stays open, so the next try goes on when it is ticked by then).
  // The page hangs while a program is attached to it, so we let go of the browser meanwhile.
  async humanCheck(lookMs = 0) {
    const isCheck = async () => {
      try {
        const l = await (await fetch('http://127.0.0.1:' + this.port + '/json/list', { signal: AbortSignal.timeout(3000) })).json();
        const t = l.find((x) => x.type === 'page' && (/leet\.city/.test(x.url) || /^(even geduld|just a moment)/i.test(x.title))); // while it hangs the check has no url
        return t ? /^(even geduld|just a moment)/i.test(t.title) : null;
      } catch (e) { return null; }
    };
    for (const end = Date.now() + lookMs; !(await isCheck()); await sleep(1000)) if (Date.now() >= end) return false;
    if (this.browser) await this.browser.close().catch(() => {}); // only disconnects
    this.browser = null; this.page = null;
    const back = async () => { await sleep(1500); await this.connect(...this.connArgs); return true; };
    await sleep(6000); // it often lets a normal browser through by itself
    if ((await isCheck()) === false) return back();
    log('warn', this.acc.username + ': Leet vraagt "Ben jij een robot?" — vink het zelf aan in het Brave-venster van dit account');
    this.set('vink aan!', 'Leet vraagt "Ben jij een robot?" — vink het aan in het Brave-venster van dit account');
    for (const end = Date.now() + 3 * 60000; Date.now() < end; await sleep(1500)) {
      const c = await isCheck();
      if (c === null && !(await portOpen(this.port))) throw new Error('venster gesloten tijdens de robotcontrole');
      if (c === false) { log('info', this.acc.username + ': robotcontrole gedaan — verder'); return back(); }
    }
    throw new Error('wacht op jou: vink "Ik ben geen robot" aan in het Brave-venster');
  }

  // Who is logged in on the open page, or null. Behind the robot check the saved token says enough:
  // waitInHotel still compares the name.
  async loggedIn() {
    if (!this.page || !/^https:\/\/www\.leet\.city\//.test(this.page.url())) return null;
    const st = await Promise.race([L.loginState(this.page), sleep(8000).then(() => ({}))]);
    if (st.name) return st.name;
    return st.check && await this.look(() => !!localStorage.getItem('browser_token'), null, 4000) ? this.acc.username : null;
  }

  // The automatic login was refused: a person logs in, in this account's own window (own IP and profile).
  // Name and password are filled in already. We let go of the browser meanwhile and see it at the address:
  // Leet leaves the login page after a login.
  async personLogin(at, ms = 6 * 60000) {
    if (await this.look(() => !!document.querySelector('input#password'), null, 4000)) {
      await this.page.fill('input#username', this.acc.username, { timeout: 4000 }).catch(() => {});
      await this.page.fill('input#password', this.acc.password || '', { timeout: 4000 }).catch(() => {});
    }
    await this.page.bringToFront().catch(() => {});
    log('warn', this.acc.username + ': log zelf in, in het Brave-venster van dit account — daarna gaat hij vanzelf verder');
    this.set('vink aan!', 'Log zelf in, in het Brave-venster van dit account (naam en wachtwoord staan er al) — daarna gaat hij vanzelf verder');
    const letGo = async () => { if (this.browser) await this.browser.close().catch(() => {}); this.browser = null; this.page = null; };
    await letGo();
    for (const end = Date.now() + ms; Date.now() < end; await sleep(1500)) {
      this.notStopped(at);
      let urls = null;
      try { urls = (await (await fetch('http://127.0.0.1:' + this.port + '/json/list', { signal: AbortSignal.timeout(3000) })).json()).filter((x) => x.type === 'page').map((x) => x.url); } catch (e) { /* busy or closed */ }
      if (!urls) { if (!(await portOpen(this.port))) throw new Error('venster gesloten tijdens het inloggen'); continue; }
      if (!urls.some((u) => /^https:\/\/www\.leet\.city\/(?!$|[?#]|login|register|registreer|leeg)/.test(u))) continue;
      await sleep(1000); // let the page store the login
      await this.connect(...this.connArgs);
      const name = await this.loggedIn();
      if (name) { log('info', this.acc.username + ': ingelogd door jou — verder'); return name; }
      await letGo();
      await sleep(8000);
    }
    throw new Error('wacht op jou: log in, in het Brave-venster van dit account');
  }

  // In-hotel state, read from the Gheloo extension's globals (MAIN world).
  async hotelState() {
    if (!this.page || this.page.isClosed()) return null;
    return this.look(() => ({
      url: location.pathname,
      ws: !!(window._ws && window._ws.readyState === 1),
      self: window._selfName || null,
      room: (window.Room && window.Room.id) || null,
      rust: !!window.__ghk_rust,
      arb: !!window.__arb,
      pingOn: !!window.__ghk_pingEnabled,
      frozen: !!window.__ghk_pingFrozen,
      // Stars live only in the client's purse (user, 2026-11-02): a .nitro-purse-seasonal-currency
      // row named "Sterren" (wallet icon 102 = activity-point type 102), amount in .currency-amount.
      stars: (() => {
        const rows = [...document.querySelectorAll('.nitro-purse-seasonal-currency')];
        const row = rows.find((r) => /sterren/i.test((r.querySelector('.currency-name') || {}).textContent || ''))
          || rows.find((r) => /wallet\/102\.png/.test(r.innerHTML));
        if (!row) return null;
        const amount = row.querySelector('.currency-amount');
        if (!amount) return null;
        // With 0 stars the client shows an "Info" link (store/belcredits) instead of a number.
        if (amount.querySelector('a') && !/\d/.test(amount.textContent)) return 0;
        const n = parseInt((amount.textContent || '').replace(/\D/g, ''), 10);
        return isNaN(n) ? null : n;
      })(),
    }));
  }

  // Label in the window + farm list while the hotel loads: the proxy is on, and stays on the whole
  // session (user, 2026-12-29); only the game files go around it (proxy.js LIGHT).
  async showLoading() {
    const pct = await this.look((free) => {
      const own = document.querySelector('#gh-own-percent'), bar = document.querySelector('.nitro-loading-bar-inner');
      const n = Math.round(own ? parseFloat(own.textContent) : bar ? parseFloat(bar.style.width) : NaN);
      if (!Number.isFinite(n)) return null;
      let b = document.getElementById('gh-proxy-label');
      if (!b) { b = document.createElement('div'); b.id = 'gh-proxy-label'; document.body.appendChild(b); setTimeout(() => b.remove(), 40000); }
      b.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;padding:8px 16px;border-radius:8px;font:700 15px sans-serif;color:#fff;background:#1f8a4c';
      b.textContent = 'Proxy AAN · ' + n + ' %' + (free ? ' · spelbestanden zonder proxy' : '');
      return n;
    }, this.relay.isLight, 3000);
    if (pct !== null) this.set('hotel laden…', pct + ' % · proxy AAN');
  }

  async waitInHotel(ms) {
    const at = this.stops;
    let away = 0;
    for (const end = Date.now() + ms; Date.now() < end; await sleep(this.relay ? 500 : 1000)) {
      this.notStopped(at);
      if (this.relay) await this.showLoading();
      const s = await this.hotelState();
      if (s && s.ws && s.self && s.arb) {
        if (s.self.toLowerCase() !== String(this.acc.username).toLowerCase()) throw new Error('dit profiel is ingelogd als ' + s.self + ', niet als ' + this.acc.username);
        return s;
      }
      // Sent away from the hotel = the login is gone; waiting any longer is useless
      if (s && s.url !== '/hotel' && !s.ws) { if (++away * (this.relay ? 500 : 1000) >= 8000) throw new Error('niet ingelogd — Leet stuurt het hotel terug naar ' + s.url); } else away = 0;
    }
    const s = await this.hotelState();
    if (s && !s.arb) throw new Error('Gheloo-extensie niet actief in dit profiel (AFK Room Builder ontbreekt) — klopt de extensie-map?');
    throw new Error('hotel laadde niet binnen ' + Math.round(ms / 1000) + 's');
  }

  // Full start: browser → login → hotel → AFK room. Calls onRoom(roomId) when a new room was built.
  async start({ extPath, rightsId, onRoom, vpn, proxy, rotate, layout }) {
    // No line left in the list and no VPN: never go online on your own IP
    if (this.acc.noProxy && !(vpn && vpn.enabled)) throw new Error('proxylijst is op — zet er meer in of zet Surfshark aan');
    const at = this.stops;
    await this.ensureProxy(proxy);
    // Game files over your own internet, login + game connection over the proxy (proxy.js)
    if (this.relay) this.relay.light(!this.paidFiles);
    this.notStopped(at);
    this.connArgs = [extPath, vpn];
    // Still open from the last try and on the robot page: wait for the person before attaching to it
    await this.ensurePort();
    if (!this.page && await portOpen(this.port)) await this.humanCheck();
    let page = await this.connect(extPath, vpn);
    // What Leet really sees from this Brave must be the proxy, before any login
    if (this.relay) {
      await this.warmSite();
      this.notStopped(at);
      if (!/leet\.city/.test(page.url())) await page.goto(L.LEET + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
      await this.humanCheck(); page = this.page;
      const seen = await this.vpnInfo();
      if (!seen || !seen.ip) throw new Error('Brave krijgt geen verbinding via de proxy' + (this.relay.lastError ? ' (' + this.relay.lastError + ')' : ''));
      if (seen.ip !== this.proxyIp) {
        await this.checkProxy(proxy, true); // the proxy may just have changed its IP
        if (seen.ip !== this.proxyIp) throw new Error('Brave gaat niet via de proxy naar buiten — niet ingelogd');
      }
    }
    // VPN first: the login itself must already go out through NL/BE/LU.
    const cc = await this.ensureVpn(vpn).catch(async (e) => {
      // Seen live 2026-12-28 on the first start in weeks; a fresh Brave had Surfshark running again
      if (!/draait niet in dit profiel/.test(e.message)) throw e;
      this.notStopped(at);
      log('info', this.acc.username + ': Surfshark startte niet mee — Brave opnieuw openen');
      this.browser = null; this.page = null;
      await closeBrave(this.acc.username);
      page = await this.connect(extPath, vpn);
      return this.ensureVpn(vpn);
    });
    this.vpnCc = cc;
    this.notStopped(at);
    this.set('inloggen…', '');
    await this.humanCheck(); page = this.page;
    const login = async () => {
      // Still logged in on the page that is open: no extra load of the site (each one can hang or
      // bring a new robot check, seen live 2026-12-28)
      if (/^https:\/\/www\.leet\.city\//.test(page.url())) {
        const st = await Promise.race([L.loginState(page), sleep(8000).then(() => ({ why: 'pagina antwoordt niet' }))]);
        if (st.name) { log('info', this.acc.username + ': nog ingelogd — niet opnieuw inloggen'); return st.name; }
        log('info', this.acc.username + ': login op open pagina: ' + (st.check ? 'robotcontrole' : st.why));
      }
      return L.ensureLoggedIn(page, { username: this.acc.username, password: this.acc.password, pin: this.acc.pin });
    };
    const who = await login().catch(async (e) => {
      // Refused by the check in front of the site: stay on the login page (never the hotel without a login, user
      // 2027-01-01), let a person do the check or the whole login there, and go on from that
      if (!byHand(e.message)) throw e;
      this.notStopped(at);
      log('info', this.acc.username + ': automatisch inloggen lukt niet (' + e.message.split('\n')[0] + ')');
      await this.page.goto(L.LEET + '/', { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      page = this.page;
      const now = await this.loggedIn(); // it did work after all
      if (now) return now;
      if (await this.humanCheck(5000)) {
        page = this.page;
        try { return await login(); } catch (e2) { if (!byHand(e2.message)) throw e2; }
      }
      const name = await this.personLogin(at);
      page = this.page;
      return name;
    });
    page = this.page;
    if (!who) throw new Error('niet ingelogd — hotel niet geopend');
    if (who && who.toLowerCase() !== String(this.acc.username).toLowerCase()) {
      throw new Error('dit profiel is ingelogd als ' + who + ', niet als ' + this.acc.username);
    }
    this.notStopped(at);
    this.set('hotel laden…', '');
    // The Gheloo ping probe (needed for the "bevroren" check) only runs when its Settings
    // toggle is on; content.js reads this stored setting when the hotel loads.
    await page.evaluate(() => { try { localStorage.setItem('__ghk_ping_settings', JSON.stringify({ on: true, interval: 2000 })); } catch (e) {} }).catch(() => {});
    // Same for the menu layout: core/uit.js reads it before any tool starts
    await page.evaluate((f) => { localStorage.setItem('__ghk_farm', JSON.stringify(f)); }, { layout: layout || '', nodig: NEEDED })
      .catch((e) => log('warn', this.acc.username + ': layout doorgeven mislukt: ' + e.message.split('\n')[0]));
    this.layout = layout || '';
    await page.goto(HOTEL_URL, { waitUntil: 'domcontentloaded' });
    await this.humanCheck(4000); page = this.page;
    try { await this.waitInHotel(120000); this.paidFiles = false; } catch (e) {
      // Perhaps the game files do not load over your own internet: the next try takes them through the proxy, the one after not
      if (this.relay && /hotel laadde niet/.test(e.message)) this.paidFiles = !this.paidFiles;
      throw e;
    }
    await page.evaluate(() => { if (!window.__ghk_pingEnabled && window.__ghk_togglePing) window.__ghk_togglePing(); }).catch(() => {});
    await this.tidyTabs();
    await page.bringToFront().catch(() => {});
    this.frozenSince = null;
    await sleep(2000); // let the client settle (home room etc.) before navigating
    this.notStopped(at);
    await this.goToRoom({ rightsId, onRoom, rotate });
    this.notStopped(at);
    this.since = Date.now();
    this.set('afk', (this.rotates ? 'zoekt een kamer' : 'in kamer ' + this.acc.roomId) + (this.proxyIp ? ' · proxy ' + this.proxyCc + ' ' + this.proxyIp : '') + (this.vpnCc ? ' · VPN ' + this.vpnCc + (this.vpnIp ? ' ' + this.vpnIp : '') : ''));
  }

  // Moving from room to room (kamers.js). null = the page cannot answer right now
  async rust(fn, arg) {
    if (!this.page || this.page.isClosed()) return null;
    return this.page.evaluate(([f, a]) => (window.__ghk_rust ? window.__ghk_rust[f](a) : null), [fn, arg]).catch(() => null);
  }
  rustEnter(id) { return this.rust('enter', id); }
  rustRooms() { return this.rust('rooms'); }
  rustState() { return this.rust('state'); }
  rustWake() { return this.rust('wake'); }

  async goToRoom({ rightsId, onRoom, rotate }) {
    const page = this.page;
    this.rotates = !!rotate;
    if (rotate) {
      if (!(await page.evaluate(pageRust))) throw new Error('kamers wisselen lukt niet: pakketten niet gevonden');
      return;
    }
    if (this.acc.roomId) {
      this.set('naar kamer…', 'kamer ' + this.acc.roomId);
      const ok = await page.evaluate((id) => window.__arb.enter(id), this.acc.roomId).catch(() => false);
      if (ok) return;
      log('warn', this.acc.username + ': kamer ' + this.acc.roomId + ' niet binnengekomen — nieuwe AFK kamer bouwen');
    }
    this.set('kamer bouwen…', 'AFK Room Builder');
    const roomId = await page.evaluate((r) => window.__arb.build(r), rightsId || 0);
    if (!roomId) throw new Error('AFK kamer bouwen mislukt');
    this.acc.roomId = roomId;
    log('info', this.acc.username + ': nieuwe AFK kamer ' + roomId);
    if (onRoom) onRoom(roomId);
  }

  // The "bevroren" check needs the Gheloo ping probe running: if it was switched off in this
  // client (Settings > Performance > Ping), switch it back on — live and in the stored setting.
  async ensurePingOn(s) {
    if (!s || !s.ws || s.pingOn || !this.page || this.page.isClosed()) return false;
    const done = await this.page.evaluate(() => {
      try { localStorage.setItem('__ghk_ping_settings', JSON.stringify({ on: true, interval: 2000 })); } catch (e) {}
      if (!window.__ghk_pingEnabled && window.__ghk_togglePing) { window.__ghk_togglePing(); return true; }
      return false;
    }).catch(() => false);
    if (done) log('info', this.acc.username + ': ping stond uit — weer aangezet');
    return done;
  }

  // A farm window must only have its leet.city/hotel tab open (user's rule): close every other
  // page (Surfshark pages, leftover leet.city/new tabs). Extension background workers are not
  // pages and keep running.
  async tidyTabs() {
    if (!this.browser || !this.page || this.page.isClosed()) return;
    if (!/leet\.city\/hotel/.test(this.page.url())) return; // only once the hotel tab exists
    for (const p of this.browser.contexts()[0].pages()) if (p !== this.page) await p.close().catch(() => {});
  }

  // Updates the star count from a hotelState() reading; returns the change (0 if none/unknown).
  noteStars(s) {
    if (!s || typeof s.stars !== 'number') return 0;
    if (this.starsStart === null) this.starsStart = s.stars;
    const diff = this.stars === null ? 0 : s.stars - this.stars;
    this.stars = s.stars;
    return diff;
  }

  // Keeps track of how long the ping has been frozen; returns that duration in ms (0 = fine).
  noteFrozen(s) {
    if (s && s.frozen) { if (!this.frozenSince) this.frozenSince = Date.now(); return Date.now() - this.frozenSince; }
    this.frozenSince = null;
    return 0;
  }

  // Health check: fixes what it can (reload hotel, re-enter room). Returns a short verdict.
  async check({ extPath, rightsId, onRoom, vpn, proxy, rotate, layout }) {
    if (!this.browser || !this.browser.isConnected() || !this.page || this.page.isClosed()) {
      log('warn', this.acc.username + ': browser weg — opnieuw starten');
      await this.start({ extPath, rightsId, onRoom, vpn, proxy, rotate, layout });
      return 'herstart';
    }
    const s = await this.hotelState();
    if (!s || !s.ws || !s.self) {
      log('warn', this.acc.username + ': niet (meer) verbonden met het hotel — herladen');
      await this.start({ extPath, rightsId, onRoom, vpn, proxy, rotate, layout });
      return 'herladen';
    }
    const frozenMs = this.noteFrozen(s);
    if (frozenMs >= FROZEN_LIMIT_MS) {
      log('warn', this.acc.username + ': ping al ' + Math.round(frozenMs / 60000) + ' min bevroren — opnieuw inloggen en naar de kamer');
      await this.start({ extPath, rightsId, onRoom, vpn, proxy, rotate, layout });
      return 'herstart (bevroren)';
    }
    if (vpn && vpn.enabled) {
      const st = await this.vpnOk(vpn);
      // Hotel connection is fine here (not frozen), so a dropped VPN (back on your own IP / no
      // answer) is only reconnected — no re-login (user, 2026-11-02). A server that merely
      // geolocates outside the list is accepted (see ensureVpn).
      if (!st.ok && (st.sameAsHome || !st.cc)) {
        log('warn', this.acc.username + ': VPN weg (' + (st.sameAsHome ? 'eigen IP' : 'land ' + (st.cc || '?')) + '), verbinding nog goed — alleen VPN opnieuw verbinden');
        // A failed reconnect isn't an error for the account itself (still AFK) — next check retries.
        try { await this.ensureVpn(vpn); }
        catch (e) { log('warn', this.acc.username + ': ' + e.message.split('\n')[0] + ' — volgende controle opnieuw'); }
      }
    }
    // Rotation switched on/off, or the page reloaded itself, or another layout (only read when the hotel loads)
    if (this.rotates !== !!rotate || (rotate && !s.rust) || (layout && layout !== this.layout)) {
      await this.start({ extPath, rightsId, onRoom, vpn, proxy, rotate, layout });
      return 'herstart';
    }
    if (rotate) return 'ok';
    // No room id = build one, also when the id was emptied while it runs
    if (!this.acc.roomId || String(s.room) !== String(this.acc.roomId)) {
      log('info', this.acc.username + ': niet in de AFK kamer (in ' + (s.room || 'geen kamer') + ') — ' + (this.acc.roomId ? 'terug naar ' + this.acc.roomId : 'nieuwe AFK kamer bouwen'));
      await this.goToRoom({ rightsId, onRoom });
      this.set('afk', 'in kamer ' + this.acc.roomId);
      return 'terug in kamer';
    }
    if (this.status !== 'afk') this.set('afk', 'in kamer ' + this.acc.roomId);
    return 'ok';
  }

  async stop() {
    this.stops++;
    try { if (this.browser) await this.browser.close().catch(() => {}); } finally {
      this.browser = null; this.page = null;
      await closeBrave(this.acc.username);
      await this.closeRelay();
      this.since = null;
      this.set('uit', '');
    }
  }
}

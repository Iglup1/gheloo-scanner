// Blank Brave windows that go through a proxy (user, 2026-12-30), next to the farm accounts.
//
// Every window has a number with its own Brave profile (logins stay until "Wissen"), its own relay
// (proxy.js, all: true) and a small extension (proxy-extensie/) with the buttons: proxy on/off, other
// IP, country. The extension only talks to the relay of its own window, with a secret per start, so a
// web page can't press the buttons. While the proxy is on nothing falls back to your own IP: a dead
// proxy means no internet. The proxy login never leaves this process.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as L from './lib.js';
import { Relay } from './proxy.js';
import { keyOf } from './pool.js';
import { homeIp, proxyFault } from './farm.js';

const EXT = fileURLToPath(new URL('./proxy-extensie', import.meta.url));
const MAX = 20, TRIES = 3;
const SESSION = /-session-[A-Za-z0-9]+/, COUNTRY = /-country-([a-z]{2})(?=-|:|$)/i;
export const COUNTRIES = ['nl', 'be', 'de', 'fr', 'lu', 'gb'];
const log = (level, ...a) => L.log('proxy', level, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const first = (e) => String((e && e.message) || e).split('\n')[0];

// The id Chrome gives an extension with this key in its manifest
export function extensionId() {
  const key = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).key;
  return crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
}
// Same provider login, own session name = own home connection, so never the IP of a farm account
export function lineWith(base, tag, cc) {
  const l = base.replace(SESSION, '-session-' + tag);
  return cc ? l.replace(COUNTRY, '-country-' + cc) : l;
}

export class ProxyTabs {
  // lines() -> { pool, taken }: all proxy lines, and the ones farm accounts use
  constructor({ dir, file, lines, ghelooPath, onChange }) {
    Object.assign(this, { dir, file, lines, ghelooPath, onChange });
    this.wins = new Map(); // nr -> open window
    this.saved = {};       // nr -> { tag, cc }: the same window gets the same IP again
    try { this.saved = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { /* none yet */ }
  }

  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.saved)); }
  pub(w) {
    return { nr: w.nr, open: true, busy: w.busy, on: !w.relay.off, ip: w.ip, land: w.land, cc: w.cc, canCc: w.canCc, mb: Math.round(w.relay.paid / 1e5) / 10, error: w.error, account: w.account,
      leet: Object.keys(w.relay.hosts).some((h) => /(^|\.)leet\.city$/.test(h)) };
  }
  list() {
    const nrs = new Set([...Object.keys(this.saved).map(Number), ...this.wins.keys()]);
    return [...nrs].sort((a, b) => a - b).map((nr) => (this.wins.has(nr) ? this.pub(this.wins.get(nr)) : { nr, open: false, cc: this.saved[nr].cc || '' }));
  }
  changed() { this.onChange(this.list()); }
  get(nr) { const w = this.wins.get(Number(nr)); if (!w) throw new Error('dit venster is niet open'); return w; }
  async once(w, what, fn) {
    if (w.busy) throw new Error('nog bezig: ' + w.busy);
    w.busy = what; w.error = ''; this.changed();
    try { return await fn(); } catch (e) { w.error = first(e); throw e; } finally { w.busy = ''; this.changed(); }
  }

  // A line for this window. fresh: another IP than before.
  pick(w, fresh) {
    const { pool, taken } = this.lines();
    if (!pool.length) throw new Error('geen proxylijst — zet er eerst een bij Sterren farm, Proxylijst');
    const base = pool.find((l) => SESSION.test(l));
    if (base) {
      if (fresh || !w.tag) w.tag = 'tab' + crypto.randomBytes(5).toString('hex');
      w.canCc = COUNTRY.test(base);
      w.cc = w.canCc ? w.cc || COUNTRY.exec(base)[1].toLowerCase() : '';
      return lineWith(base, w.tag, w.cc);
    }
    // A list of fixed proxies: one that nobody uses
    const busy = new Set(taken.concat([...this.wins.values()].map((x) => x.line).filter(Boolean)).map(keyOf));
    const free = pool.filter((l) => !busy.has(keyOf(l)));
    if (!free.length) throw new Error('geen vrije proxy meer in de lijst');
    return free[crypto.randomInt(free.length)];
  }
  // Finds a line that works and is not your own IP; a home line that is offline gives way to another
  async connect(w, fresh) {
    const old = w.ip;
    let err;
    for (let n = 0; n < TRIES; n++) {
      w.line = this.pick(w, fresh || n > 0);
      w.relay.swap({ line: w.line });
      w.ip = w.land = '';
      try {
        const [i, home] = await Promise.all([w.relay.info(), homeIp()]);
        if (home && i.ip === home) throw new Error('proxy geeft je eigen IP');
        if (fresh && i.ip === old && n < TRIES - 1) continue;
        w.ip = i.ip; w.land = i.cc || '';
        this.saved[w.nr] = { tag: w.tag, cc: w.cc }; this.save();
        return;
      } catch (e) { err = e; if (w.gone || !proxyFault(first(e))) throw e; }
    }
    throw err;
  }

  async open({ nr, cc, gheloo } = {}) {
    const exe = L.findBraveExecutable();
    if (!exe) throw new Error('Brave niet gevonden');
    const ext = gheloo ? this.ghelooPath() : null;
    if (gheloo && !ext) throw new Error('Gheloo-map niet gevonden');
    if (nr === undefined) for (nr = 1; this.wins.has(nr); nr++);
    nr = Number(nr);
    if (!Number.isInteger(nr) || nr < 1 || nr > MAX) throw new Error('hoogstens ' + MAX + ' vensters');
    if (this.wins.has(nr)) throw new Error('venster ' + nr + ' is al open');
    const had = this.saved[nr] || {};
    const want = COUNTRIES.includes(cc) ? cc : had.cc || '';
    const w = { nr, tag: want === (had.cc || want) ? had.tag || '' : '', cc: want, ip: '', land: '', error: '', busy: '', account: '', canCc: false, key: crypto.randomBytes(24).toString('hex') };
    w.relay = new Relay('127.0.0.1:1', { all: true, control: (q, r) => this.control(w, q, r) });
    this.wins.set(nr, w);
    try {
      await this.once(w, 'proxy zoeken', async () => {
        await w.relay.start(0);
        await this.connect(w, false);
        await this.leftover(nr);
        if (w.gone) throw new Error('gestopt');
        this.launch(w, exe, ext);
      });
    } catch (e) { await this.forget(w); throw e; }
    log('info', 'venster ' + nr + ' open — ' + w.land + ' ' + w.ip);
    return this.pub(w);
  }

  launch(w, exe, gheloo) {
    const dir = path.join(this.dir, String(w.nr)), ext = path.join(this.dir, 'extensie-' + w.nr), id = extensionId();
    fs.mkdirSync(path.join(dir, 'Default'), { recursive: true });
    fs.cpSync(EXT, ext, { recursive: true });
    fs.writeFileSync(path.join(ext, 'instelling.json'), JSON.stringify({ nr: w.nr, url: 'http://127.0.0.1:' + w.relay.port, key: w.key, landen: COUNTRIES }));
    // A new profile starts with our button next to the address bar
    const prefs = path.join(dir, 'Default', 'Preferences');
    if (!fs.existsSync(prefs)) fs.writeFileSync(prefs, JSON.stringify({ extensions: { pinned_extensions: [id] } }));
    const shift = ((w.nr - 1) % 8) * 30;
    const p = spawn(exe, [
      '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-background-mode',
      '--load-extension=' + [ext, gheloo].filter(Boolean).join(','), '--disable-features=DisableLoadExtensionCommandLineSwitch',
      '--proxy-server=http://127.0.0.1:' + w.relay.port,
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--window-size=1200,800', '--window-position=' + (60 + shift) + ',' + (40 + shift),
      'chrome-extension://' + id + '/paneel.html',
    ], { detached: true, stdio: 'ignore' });
    p.unref();
    w.proc = p;
    const gone = () => { if (!w.gone) log('info', 'venster ' + w.nr + ' dicht — ' + (w.relay.paid / 1e6).toFixed(1) + ' MB'); this.forget(w); };
    p.on('error', gone); p.on('exit', gone);
    let last = -1;
    w.timer = setInterval(() => { if (w.relay.paid !== last) { last = w.relay.paid; this.changed(); } }, 5000);
  }
  async forget(w) {
    if (w.gone) return;
    w.gone = true; clearInterval(w.timer);
    if (this.wins.get(w.nr) === w) this.wins.delete(w.nr);
    await w.relay.stop();
    this.changed();
  }

  // The main Brave process on this window's profile, left behind when the scanner was killed. It would
  // swallow the new window and has no relay any more.
  async leftover(nr) {
    const dir = path.join(this.dir, String(nr));
    if (!fs.existsSync(path.join(dir, 'lockfile'))) return;
    const re = 'user-data-dir=' + dir.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&') + '(["\\s]|$)';
    const out = await new Promise((res) => execFile('powershell', ['-NoProfile', '-Command',
      "Get-CimInstance Win32_Process -Filter \"name='brave.exe'\" | Where-Object { $_.CommandLine -match $env:GH_RE -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.ProcessId }"],
    { windowsHide: true, timeout: 20000, env: { ...process.env, GH_RE: re } }, (e, o) => res(String(o || ''))));
    for (const pid of out.split(/\s+/).map(Number).filter(Boolean)) await this.quit(pid, () => fs.existsSync(path.join(dir, 'lockfile')));
  }
  // Asks the window to close, so cookies are saved; what is still there after 6 s is stopped
  async quit(pid, alive) {
    const kill = (...a) => new Promise((r) => execFile('taskkill', ['/PID', String(pid), ...a], { windowsHide: true }, () => r()));
    await kill();
    for (let i = 0; i < 24 && alive(); i++) await sleep(250);
    if (alive()) { await kill('/T', '/F'); for (let i = 0; i < 12 && alive(); i++) await sleep(250); }
  }
  async close(nr) {
    const w = this.get(nr);
    if (w.proc) await this.quit(w.proc.pid, () => w.proc.exitCode === null && w.proc.signalCode === null);
    await this.forget(w);
  }
  async stopAll() { await Promise.all([...this.wins.keys()].map((nr) => this.close(nr).catch(() => {}))); }

  async newIp(nr, cc) {
    const w = this.get(nr);
    if (w.relay.off) throw new Error('zet eerst de proxy aan');
    if (cc && !COUNTRIES.includes(cc)) throw new Error('dit land kan niet');
    await this.once(w, 'ander IP', async () => { if (cc) w.cc = cc; await this.connect(w, true); });
    log('info', 'venster ' + w.nr + ': ander IP — ' + w.land + ' ' + w.ip);
    return this.pub(w);
  }
  async toggle(nr, on) {
    const w = this.get(nr);
    if (on === !w.relay.off) return this.pub(w);
    await this.once(w, on ? 'aanzetten' : 'uitzetten', async () => {
      w.relay.swap({ off: !on });
      if (on) return this.connect(w, false);
      w.ip = (await homeIp()) || ''; w.land = '';
    });
    log(on ? 'info' : 'warn', 'venster ' + w.nr + ': proxy ' + (on ? 'aan' : 'UIT — sites zien je eigen IP'));
    return this.pub(w);
  }
  // Throws the profile away: logins, cookies, history. Next time this number gets another IP.
  async clear(nr) {
    nr = Number(nr);
    if (!Number.isInteger(nr) || nr < 1 || nr > MAX) throw new Error('onbekend venster');
    if (this.wins.has(nr)) throw new Error('sluit het venster eerst');
    await this.leftover(nr);
    for (const d of [String(nr), 'extensie-' + nr]) fs.rmSync(path.join(this.dir, d), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    delete this.saved[nr]; this.save(); this.changed();
  }

  // What the extension of this window asks
  async control(w, q, r) {
    const answer = (code, o) => { r.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); r.end(JSON.stringify(o)); };
    const got = Buffer.from(String(q.headers['x-sleutel'] || '')), key = Buffer.from(w.key);
    if (got.length !== key.length || !crypto.timingSafeEqual(got, key)) return answer(403, {});
    const u = new URL(q.url, 'http://x');
    try {
      if (q.method === 'POST') {
        if (u.pathname === '/aan') await this.toggle(w.nr, true);
        else if (u.pathname === '/uit') await this.toggle(w.nr, false);
        else if (u.pathname === '/ip') await this.newIp(w.nr, u.searchParams.get('land') || '');
        else if (u.pathname === '/naam') { // who is logged in to Leet in this window
          const name = String(u.searchParams.get('n') || '').trim().slice(0, 40);
          if (name !== w.account) { w.account = name; log('info', 'venster ' + w.nr + ': ' + (name ? 'ingelogd als ' + name : 'niet meer ingelogd')); this.changed(); }
        } else return answer(404, {});
      }
      answer(200, this.pub(w));
    } catch (e) { answer(200, { ...this.pub(w), error: first(e) }); }
  }
}

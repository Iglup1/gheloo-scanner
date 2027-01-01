// GUI version of the local scanner: a small local web server (127.0.0.1 only) that runs the
// news watcher (+ automatic Catch the Pokémon submission) and the ruilwaarde scan, with a
// two-tab control page opened as an app window. Start with `npm run gui` or start-gui.vbs
// (no console window). The CLI (scan.js) keeps working independently.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright';
import * as L from './lib.js';
import * as A from './assets.js';
import * as F from './farm.js';
import { parseProxy, maskProxy } from './proxy.js';
import * as P from './pool.js';
import * as V from './verbruik.js';
import { Scout } from './scout.js';
import { Rotor } from './kamers.js';
import * as R from './remote.js';
import { ProxyTabs } from './tabs.js';

// --port=NNNN runs a second instance next to a running one (testing); --no-autoconnect skips
// connecting to the browser at startup.
const PORT = Number((process.argv.find((a) => a.startsWith('--port=')) || '').split('=')[1]) || 7790;
const GUI_URL = 'http://127.0.0.1:' + PORT + '/';
// ── Profiles (user, 2026-11-02): every profile is a name with its own settings file,
// profiles/<name>/config.json; profiles/active.txt remembers the last one used. Without a
// profile nothing is saved and nothing can start — the GUI first asks to create one.
// They live outside the scanner folder (L.STATE_DIR): they hold passwords, and a copied folder
// or zip must not carry those along. Profiles from the old place in the folder move once.
const PROFILES_DIR = path.join(L.STATE_DIR, 'profiles');
L.moveOnce(fileURLToPath(new URL('./profiles', import.meta.url)), PROFILES_DIR);
const ACTIVE_FILE = path.join(PROFILES_DIR, 'active.txt');
const LEGACY_CONFIG = fileURLToPath(new URL('./config.json', import.meta.url)); // before profiles
const PROFILE_NAME_RE = /^[A-Za-z0-9 _-]{1,32}$/;
function listProfiles() {
  try { return fs.readdirSync(PROFILES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort((a, b) => a.localeCompare(b)); }
  catch (e) { return []; }
}
function readActiveProfile() {
  try { const n = fs.readFileSync(ACTIVE_FILE, 'utf8').trim(); return listProfiles().includes(n) ? n : null; } catch (e) { return null; }
}
let activeProfile = readActiveProfile();
const configFile = () => (activeProfile ? path.join(PROFILES_DIR, activeProfile, 'config.json') : null);
const GUI_FILE = fileURLToPath(new URL('./gui.html', import.meta.url));

// ── Config (gitignored config.json — holds the leet login, stays on this machine) ───────────
const DEFAULTS = {
  browserMode: 'attach',      // 'attach' = your own Brave on :9222, 'own' = separate profile in ./browser-profile
  username: '', password: '', pin: '',
  autoSubmit: true,           // submit the identified name automatically
  submitDelaySec: 180,        // seconds after the article was published before submitting
  newsIntervalSec: 30,
  discordNews: false,         // off on a fresh download; turned on in the GUI and remembered
  discordPokemon: false,
  scanIntervalMin: 30,
  newsRunning: false,         // remembered so a restart (crash, reboot, closing the GUI) resumes it
  scanRunning: false,
  pkscanAuto: true,           // weekly Pokémon scan (separate from the regular ruilwaarde scan)
  assetsRunning: false,       // daily furni + badge image scan (assets.js)
  assetsIntervalMin: 15,      // how often leet_furni.json + badge texts are checked for new ones
  assetsLastRun: 0,           // so a restart doesn't re-run a scan that finished an hour ago
  sshPath: A.SSH_DEFAULTS.sshPath,
  sshKey: A.SSH_DEFAULTS.sshKey,
  sshHost: A.SSH_DEFAULTS.sshHost,
  // Sterren farm (farm.js): AFK accounts, each in its own Brave profile
  farmAccounts: [],           // [{ username, password, pin, roomId, enabled }] — roomId remembered after the first build
  farmRightsId: '',           // user id that gets rights in every new AFK room (empty = none)
  farmExtensionPath: '',      // folder of the unpacked Gheloo extension (auto-detected when empty)
  farmRunning: false,
  farmLtdOn: false,           // LTD Sniper master switch for every farm account (settings per account: farmAccounts[].ltd)
  farmCheckSec: 60,
  farmRotate: false,          // accounts move between the busiest open rooms (kamers.js) instead of their own AFK room
  farmRotateMin: 10,          // about this many minutes per room
  farmPerRoom: 3,             // at most this many of our accounts together
  farmRotateSkip: '',         // room ids to stay out of
  farmParallel: 0,            // farm accounts started at the same time; 0 = automatic (CPU cores, CPU load, free RAM)
  farmVpn: true,              // Surfshark in every farm profile, exit country verified before login
  farmVpnCountries: F.DEFAULT_VPN_ORDER, // preference order (EU / close first); each account gets its own country
  farmWay: 'proxy',           // 'proxy' = accounts with their own proxy use it, the rest Surfshark; 'vpn' = all Surfshark, proxies stay saved
  farmProxyPool: [],          // one list for all accounts without their own proxy (pool.js), the same on every PC
  farmDecodoKey: '',          // Decodo API key: reads the traffic used by all PCs together
  farmGbBought: 1,            // GB bought, and since when to count (yyyy-mm-dd)
  farmGbFrom: '2026-12-28',
  farmPoolSide: '',           // 'boven' / 'onder': where this PC starts taking; '' = onder for a profile called mini
  farmProxyCountries: 'NL,BE', // accounts with their own proxy (farmAccounts[].proxy): allowed countries, empty = any
  farmLayout: '',             // menu layout (text of the link) every farm account opens the hotel with; '' = leave theirs
  farmSurfsharkPath: '',      // unpacked Surfshark folder (auto-detected from your Brave profile when empty)
  // Op afstand bedienen (remote.js): this profile is a sub profile of remoteMain; on
  // scanner.databin.uk you log in with remoteMain + remotePassword and control all its subs
  remoteEnabled: false,
  remoteMain: '',
  remotePassword: '',
};
function loadConfig() {
  let c;
  const read = (f) => Object.assign({}, DEFAULTS, JSON.parse(fs.readFileSync(f, 'utf8')));
  try { c = read(configFile()); }
  catch (e) {
    // Damaged (PC went down while saving): the copy of the save before, else start empty
    try { c = read(configFile() + '.vorige'); console.error('config.json was stuk of weg — vorige versie gebruikt'); }
    catch (e2) { c = Object.assign({}, DEFAULTS); }
  }
  // Old defaults (news every 120 s, submit 30 s after the article) -> new defaults (30 s / 180 s).
  // Only exact old-default values move; anything set by hand stays.
  if (c.newsIntervalSec === 120) c.newsIntervalSec = 30;
  if (c.submitDelaySec === 30) c.submitDelaySec = 180;
  if (['LU,NL,BE', 'NL,BE,LU'].includes(c.farmVpnCountries)) c.farmVpnCountries = F.DEFAULT_VPN_ORDER; // old 3-country defaults
  // A list put ready in a file (one proxy per line) is taken over while this profile has none
  if (!c.farmProxyPool.length) {
    try { c.farmProxyPool = P.parsePool(fs.readFileSync(path.join(L.STATE_DIR, 'proxylijst.txt'), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') console.error('proxylijst.txt: ' + e.message); }
  }
  return c;
}
let config = loadConfig();
function saveConfig(patch) {
  if (!activeProfile) throw new Error('Maak eerst een profiel aan');
  const clean = {};
  for (const k of Object.keys(DEFAULTS)) if (k in patch) {
    const d = DEFAULTS[k];
    clean[k] = Array.isArray(d) ? (Array.isArray(patch[k]) ? patch[k] : config[k])
      : typeof d === 'number' ? Math.max(0, Number(patch[k]) || 0) : typeof d === 'boolean' ? !!patch[k] : String(patch[k] ?? '');
  }
  config = Object.assign({}, config, clean);
  if (config.newsIntervalSec < 30) config.newsIntervalSec = 30;
  if (config.scanIntervalMin < 5) config.scanIntervalMin = 5;
  if (config.assetsIntervalMin < 5) config.assetsIntervalMin = 5;
  if (config.farmCheckSec < 20) config.farmCheckSec = 20;
  // First a whole new file, then swap: never half a file with all accounts in it
  const f = configFile(), txt = JSON.stringify(config, null, 2);
  try {
    fs.writeFileSync(f + '.nieuw', txt);
    if (fs.existsSync(f)) fs.copyFileSync(f, f + '.vorige');
    fs.renameSync(f + '.nieuw', f);
  } catch (e) { fs.writeFileSync(f, txt); }
  remote.sync();
  pushState();
}
// The GUI shows saved secrets as dots; sending those dots back means "unchanged". Also accepts
// U+FFFD, which is what the dots become if a client mangles the encoding.
const isMasked = (v) => typeof v === 'string' && v.length > 0 && /^[•�]+$/.test(v);
const creds = () => ({ username: config.username, password: config.password, pin: config.pin });

// ── State shown in the GUI ──────────────────────────────────────────────────────────────────
const state = {
  browser: { connected: false, mode: null, error: null },
  news: { running: false, lastCheck: null, nextCheck: null, lastSeenId: L.loadLastSeenNewsId(), articles: [] },
  pokemon: [],   // newest first: { articleId, title, url, silhouette, match, status, detail, submitAt }
  scan: { running: false, busy: false, lastRun: null, nextRun: null, progress: null, results: null },
  pkscan: { busy: false, lastRun: L.loadCategoryTimes()['Pokémon'] || null, progress: null, results: null },
  assets: { running: false, busy: false, lastRun: null, nextRun: null, progress: null, results: null, counts: A.stateCounts() },
  account: { username: null },
  net: { online: true, since: null }, // based on whether leet.city answered the last news check
  farm: { running: false, busy: false, clients: [], extPath: null, nextCheck: null, totalStars: null, usage: { here: V.flush().bytes, hereSince: V.flush().since, all: null, at: null, error: null } },
  remote: { connected: false, error: null, url: R.RELAY_URL },
  tabs: [], // blank proxy windows (tabs.js)
};
// Real one is created below the actions (remote.js); a no-op until then so early logs/pushes work.
let remote = { sync() {}, stateChanged() {}, logLine() {}, vpnTakenElsewhere: () => [], sein() {} };
const LOG_MAX = 400;
const logBuf = [];

// ── SSE ─────────────────────────────────────────────────────────────────────────────────────
const clients = new Set();
function send(res, event, data) { res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'); }
function publicState() {
  const c = Object.assign({}, config, { password: config.password ? '••••••' : '', pin: config.pin ? '••••' : '', remotePassword: config.remotePassword ? '••••••' : '' });
  c.farmAccounts = (config.farmAccounts || []).map((a) => ({ username: a.username, password: a.password ? '••••••' : '', pin: a.pin ? '••••' : '', roomId: a.roomId || '', proxy: maskProxy(a.proxy), poolNr: a.proxy ? 0 : (config.farmProxyPool || []).indexOf(a.poolProxy) + 1, poolMbit: a.proxy ? null : poolMbit(a.poolProxy), enabled: a.enabled !== false, ltd: ltdSettings(a) }));
  c.farmProxyPool = (config.farmProxyPool || []).length; // only how many: this goes to the site as well
  c.farmPoolSide = poolSide();
  { const l = F.readLayout(config.farmLayout); c.farmLayout = l ? { name: l.name, hidden: l.hidden } : null; }
  c.farmDecodoKey = config.farmDecodoKey ? '••••••' : '';
  return { ...state, profile: activeProfile, profiles: listProfiles(), legacyConfig: !activeProfile && fs.existsSync(LEGACY_CONFIG),
    config: c, hasPassword: !!config.password, hasPin: !!config.pin, discord: L.discordConfigured(), now: Date.now() };
}
let _pushTimer = null;
function pushState() {
  if (_pushTimer) return;
  _pushTimer = setTimeout(() => { _pushTimer = null; const s = publicState(); clients.forEach((r) => send(r, 'state', s)); remote.stateChanged(); }, 150);
}
// scanner.log next to app.js — always written (the console/gui.log only exists when started via
// start-gui.vbs). Rotates at 2 MB to scanner.old.log.
const LOG_FILE = fileURLToPath(new URL('./scanner.log', import.meta.url));
function writeLogFile(line) {
  try {
    const st = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE) : null;
    if (st && st.size > 2 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE.replace(/scanner\.log$/, 'scanner.old.log'));
    const d = new Date(line.t);
    fs.appendFileSync(LOG_FILE, d.toLocaleDateString('nl-BE') + ' ' + d.toLocaleTimeString('nl-BE') + ' [' + line.tag + '] ' + (line.level !== 'info' ? line.level.toUpperCase() + ' ' : '') + line.text + '\n');
  } catch (e) { /* never let logging break the scanner */ }
}
L.onLog((line) => {
  logBuf.push(line); if (logBuf.length > LOG_MAX) logBuf.shift();
  clients.forEach((r) => send(r, 'log', line));
  remote.logLine(line);
  writeLogFile(line);
});

// ── Browser ─────────────────────────────────────────────────────────────────────────────────
let browser = null, context = null, page = null, _connecting = null;
const ourPages = new Set();

async function connectBrowser() {
  if (page && !page.isClosed()) return page;
  if (_connecting) return _connecting;
  _connecting = (async () => {
    try {
      if (config.browserMode === 'attach') {
        browser = await chromium.connectOverCDP(L.CDP_URL);
        context = browser.contexts()[0] || await browser.newContext();
        browser.on('disconnected', onBrowserGone);
      } else {
        const bravePath = L.findBraveExecutable();
        context = await chromium.launchPersistentContext(L.PROFILE_DIR, {
          headless: true, viewport: { width: 1280, height: 900 }, ...(bravePath ? { executablePath: bravePath } : {}),
        });
        context.on('close', onBrowserGone);
      }
      // Our own tab — never navigates away from anything you're doing in other tabs.
      // Track every tab this scanner opens (its own tab, matcher tabs, submit tabs) so
      // shutdown can close exactly those and nothing of yours.
      if (!context.__ghlTracked) {
        const orig = context.newPage.bind(context);
        context.newPage = async (...a) => { const p = await orig(...a); ourPages.add(p); p.on('close', () => ourPages.delete(p)); await L.muteRadio(p); return p; };
        context.__ghlTracked = true;
      }
      page = await context.newPage();
      await page.goto(L.HOME_URL, { waitUntil: 'domcontentloaded' });
      // Only the tabs that are needed (user): empty "New tab" pages (e.g. the one Brave opens
      // when the scanner starts it) are closed; real pages are never touched.
      for (const p of context.pages()) {
        if (p !== page && /^(chrome:\/\/(newtab|new-tab-page)\/?|about:blank|brave:\/\/newtab\/?)$/.test(p.url())) await p.close().catch(() => {});
      }
      state.browser = { connected: true, mode: config.browserMode, error: null };
      L.log('browser', 'info', 'verbonden (' + (config.browserMode === 'attach' ? 'jouw Brave' : 'eigen profiel') + ')');
      state.account.username = await L.whoAmI(page);
      pushState();
      return page;
    } catch (e) {
      const raw = e.message.split('\n')[0];
      const friendly = /ECONNREFUSED/.test(raw) && config.browserMode === 'attach'
        ? 'Brave draait niet met debug-poort 9222'
        : raw;
      state.browser = { connected: false, mode: config.browserMode, error: friendly };
      e.message = friendly;
      L.log('browser', 'warn', 'kan niet verbinden:', state.browser.error);
      browser = context = page = null;
      pushState();
      throw e;
    } finally {
      _connecting = null;
    }
  })();
  return _connecting;
}
function onBrowserGone() {
  browser = context = page = null;
  state.browser = { connected: false, mode: config.browserMode, error: 'browser gesloten' };
  L.log('browser', 'warn', 'verbinding met de browser verbroken');
  pushState();
}
async function disconnectBrowser() {
  try {
    if (page) await page.close().catch(() => {});
    if (config.browserMode === 'own' && context) await context.close().catch(() => {});
    // attach mode: never close `browser` — that's your real browser
  } finally {
    browser = context = page = null;
    state.browser = { connected: false, mode: config.browserMode, error: null };
    pushState();
  }
}
// ── Debug helpers ───────────────────────────────────────────────────────────────────────────
const HERE = fileURLToPath(new URL('.', import.meta.url));
function run(cmd, args) {
  return new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout: 10000 }, (err, stdout) => res(err ? '' : String(stdout))));
}
// The main processes of your own Brave. Farm windows and blank proxy windows are Braves too, but have a profile
// folder of their own: they never count, and must never be closed here (they were, 2027-01-01).
async function ownBravePids() {
  const out = await run('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"name='brave.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine -notmatch '--type=' -and ($_.CommandLine -notmatch '--user-data-dir=' -or $_.CommandLine -match 'Brave-Browser\\\\User Data') } | ForEach-Object { $_.ProcessId }"]);
  return out.split(/\s+/).map(Number).filter(Boolean);
}
async function braveRunning() {
  if (process.platform !== 'win32') return null;
  return (await ownBravePids()).length > 0;
}
async function debugPortOpen() {
  try { const r = await fetch(L.CDP_URL + '/json/version', { signal: AbortSignal.timeout(2000) }); return r.ok ? (await r.json()).Browser || 'open' : null; }
  catch (e) { return null; }
}
async function siteUp(url) {
  try { const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) }); return r.status; } catch (e) { return 0; }
}
async function diagnostics() {
  const [port, brave, poke] = await Promise.all([debugPortOpen(), braveRunning(), siteUp(L.POKEMON_SITE)]);
  let user = state.account.username;
  if (page && !page.isClosed()) user = await L.whoAmI(page).catch(() => user);
  state.account.username = user;
  return {
    node: process.version,
    brave, port,
    connected: state.browser.connected,
    user,
    discord: L.discordConfigured(),
    pokemonSite: poke,
    lastSeenId: state.news.lastSeenId,
    submitted: Object.keys(submitted).length,
    folder: HERE,
  };
}
// Opens a URL in Brave (new tab in the running browser), or a file/folder with Windows.
function openUrl(url) {
  const exe = L.findBraveExecutable();
  if (exe) spawn(exe, [url], { detached: true, stdio: 'ignore' }).unref();
  else spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
}
function openPath(p, withNotepad) {
  if (withNotepad && !fs.existsSync(p)) fs.writeFileSync(p, '');
  spawn(withNotepad ? 'notepad' : 'explorer', [p], { detached: true, stdio: 'ignore' }).unref();
}
async function restartBraveWithDebug() {
  if (process.platform === 'win32') for (const pid of await ownBravePids()) await run('taskkill', ['/PID', String(pid), '/T', '/F']);
  await L.sleep(2000);
  startBraveWithDebug();
}

// Makes sure everything a run needs is there, fixing it itself and logging each step — so a
// test is a real end-to-end simulation: Brave closed -> started with the link; Brave open
// without the link -> restarted with it (the GUI lives in Edge, so it survives that); leet.city
// tab -> opened by connectBrowser; logged out -> logged in with the account from the GUI.
let _readyChain = Promise.resolve();
function ensureReady(opts = {}) {
  // Serialized: two callers (watcher + a test button) must never both restart Brave.
  const run = _readyChain.then(() => _ensureReady(opts));
  _readyChain = run.catch(() => {});
  return run;
}
async function _ensureReady({ needLogin = false, tag = 'browser' } = {}) {
  if (config.browserMode === 'attach' && !(page && !page.isClosed() && state.browser.connected)) {
    if (!(await debugPortOpen())) {
      if (await braveRunning()) {
        L.log(tag, 'info', 'Brave draait zonder koppeling — Brave herstarten met koppeling');
        _holdShutdownUntil = Date.now() + 40000;
        await restartBraveWithDebug();
      } else {
        L.log(tag, 'info', 'Brave is dicht — Brave starten met koppeling');
        startBraveWithDebug();
      }
      let up = false;
      for (let i = 0; i < 25 && !(up = !!(await debugPortOpen())); i++) await L.sleep(1000);
      if (!up) throw new Error('Brave kwam niet op met de koppeling (poort 9222)');
      L.log(tag, 'info', 'Brave is gekoppeld');
    }
  }
  const p = await connectBrowser();
  if (needLogin) {
    let who = await L.whoAmI(p);
    if (!who) {
      L.log(tag, 'info', 'niet ingelogd op leet.city — inloggen met je account');
      const tab = await context.newPage();
      try { who = await L.ensureLoggedIn(tab, creds()); } finally { await tab.close().catch(() => {}); }
      await p.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); // pick up the new login token
    }
    state.account.username = who;
    pushState();
  }
  return p;
}

function startBraveWithDebug() {
  const exe = L.findBraveExecutable();
  if (!exe) throw new Error('Brave niet gevonden — zet BRAVE_PATH in .env');
  spawn(exe, ['--remote-debugging-port=9222'], { detached: true, stdio: 'ignore' }).unref();
}

// ── Interruptible sleeps (so Stop / settings changes act immediately) ───────────────────────
function makeWaker() {
  let wake = null;
  return {
    sleep(ms) { return new Promise((r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; }); },
    wake() { if (wake) wake(); },
  };
}
const newsWaker = makeWaker();
const scanWaker = makeWaker();
const assetsWaker = makeWaker();

// ── News + Pokémon ──────────────────────────────────────────────────────────────────────────
const submitted = L.loadSubmitted();
const pendingTimers = new Map(); // articleId -> timeout

// Catch articles that were found but not (yet) dealt with — persisted so an internet drop,
// crash or restart in the middle of identifying/submitting never loses the submission.
// Retried on every successful news check, up to MAX_CATCH_TRIES times.
const MAX_CATCH_TRIES = 10;
let pendingCatches = {};
try { pendingCatches = JSON.parse(fs.readFileSync(L.PENDING_FILE, 'utf8')); } catch (e) { pendingCatches = {}; }
function savePending() { try { fs.writeFileSync(L.PENDING_FILE, JSON.stringify(pendingCatches, null, 2)); } catch (e) { L.log('news', 'warn', 'kon pending-pokemon.json niet opslaan:', e.message); } }
function addPending(a) { if (!pendingCatches[a.id]) { pendingCatches[a.id] = { id: a.id, slug: a.slug, title: a.title, tries: 0, since: Date.now() }; savePending(); } }
function donePending(id) { if (pendingCatches[id]) { delete pendingCatches[id]; savePending(); } }
const FINAL = /ingestuurd|wacht op jou|geannuleerd|geweigerd/;
async function retryPendingCatches() {
  for (const pc of Object.values(pendingCatches)) {
    if (submitted[pc.id]) { donePending(pc.id); continue; }
    const e = state.pokemon.find((p) => p.articleId === pc.id);
    if (e && /wachten|voorbereiden|herkennen|insturen|testen/.test(e.status)) continue; // already in progress
    if (e && FINAL.test(e.status)) { donePending(pc.id); continue; }
    if (pc.tries >= MAX_CATCH_TRIES) { L.log('pokemon', 'error', pc.title, '— na', MAX_CATCH_TRIES, 'pogingen opgegeven'); donePending(pc.id); continue; }
    pc.tries++; savePending();
    L.log('pokemon', 'info', pc.title, '— opnieuw proberen (poging ' + pc.tries + '/' + MAX_CATCH_TRIES + ')');
    await handleCatch(pc);
  }
}

function addArticle(a) {
  if (state.news.articles.some((x) => x.id === a.id)) return;
  state.news.articles.unshift({ id: a.id, title: a.title, url: L.articleUrl(a), image: a.topStory || null, seen: Date.now(), catch: L.isPokemonCatchArticle(a.title) });
  state.news.articles = state.news.articles.slice(0, 50);
}
function pokeEntry(article) {
  let e = state.pokemon.find((p) => p.articleId === article.id);
  if (!e) {
    e = { articleId: article.id, slug: article.slug, title: article.title, url: L.articleUrl(article), silhouette: null, match: null, status: 'herkennen…', detail: '', submitAt: null };
    state.pokemon.unshift(e);
    state.pokemon = state.pokemon.slice(0, 20);
  }
  return e;
}

// opts.test: identify + fill the form without sending and without Discord (the "Test" button).
async function handleCatch(article, opts = {}) {
  const e = pokeEntry(article);
  e.status = 'voorbereiden…'; e.detail = 'Brave, leet.city en login controleren'; pushState();
  try {
    // The full article (with the silhouette) is only served to a logged-in session.
    const p = await ensureReady({ needLogin: true, tag: 'pokemon' });
    e.status = 'herkennen…'; e.detail = ''; pushState();
    const full = await L.fetchArticle(p, article);
    // Publish time is the anchor for the delay. The API field isn't confirmed yet, so fall
    // back to when this scanner first saw the article (at most one check interval late).
    const published = L.articlePublishedAt(full);
    if (!published && !_loggedArticleKeys) { _loggedArticleKeys = true; L.log('pokemon', 'info', 'artikel heeft geen herkenbare datum — velden:', Object.keys(full || {}).join(', '), '— vertraging telt vanaf "gezien"'); }
    e.publishedAt = published || article.detectedAt || article.since || Date.now();
    e.publishedKnown = !!published;
    e.silhouette = L.extractSilhouetteUrl(full && full.fullStory);
    if (!e.silhouette) { e.status = 'mislukt'; e.detail = 'geen afbeelding in het artikel'; return; }
    const match = await L.identifyPokemon(context, e.silhouette);
    if (!match) { e.status = 'mislukt'; e.detail = 'niet herkend'; return; }
    e.match = Object.assign({}, match, { answer: L.answerName(match), artwork: L.artworkUrl(match), pct: Math.round(match.confidence * 100) });
    L.log('pokemon', 'info', article.title, '->', e.match.answer, e.match.pct + '%');
    // No confidence floor: the best match is always the answer (user's choice).
    // One Discord message per article: a retry (after an outage, a refusal, a restart) must
    // never post the same Pokémon again. Remembered in pending-pokemon.json / submitted list.
    const alreadyPosted = (pendingCatches[article.id] && pendingCatches[article.id].discordDone) || (submitted[article.id] && submitted[article.id].discordDone);
    if (!opts.test && config.discordPokemon && !alreadyPosted) {
      await L.postPokemonCatchToDiscord(e.silhouette, match, { everyone: !article.pinged });
      if (pendingCatches[article.id]) { pendingCatches[article.id].discordDone = true; savePending(); }
      e.discordDone = true;
    }

    if (opts.test) { await doSubmit(article, e, { dryRun: true }); return; }
    if (submitted[article.id]) { e.status = 'al ingestuurd'; e.submittedAt = submitted[article.id].at; e.detail = submitted[article.id].message || ''; return; }
    if (!config.autoSubmit) { e.status = 'wacht op jou'; e.detail = 'automatisch insturen staat uit — klik "Stuur nu in"'; return; }
    // Submit at publish time + delay; if the Pokémon was found later than that, right away.
    scheduleSubmit(article, e, e.publishedAt + config.submitDelaySec * 1000);
  } catch (err) {
    e.status = 'mislukt'; e.detail = err.message;
    L.log('pokemon', 'warn', 'handling failed for', article.title, ':', err.message);
  } finally {
    if (!opts.test && FINAL.test(e.status)) donePending(article.id);
    pushState();
  }
}

let _loggedArticleKeys = false;
function scheduleSubmit(article, e, at) {
  clearTimeout(pendingTimers.get(article.id));
  const delayMs = Math.max(0, at - Date.now());
  e.status = 'wachten'; e.submitAt = Date.now() + delayMs;
  const t = (ms) => new Date(ms).toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  e.detail = (e.publishedKnown ? 'verschenen ' : 'gezien ') + t(e.publishedAt) + ' + ' + config.submitDelaySec + 's → insturen om ' + t(e.submitAt);
  L.log('submit', 'info', e.match.answer, delayMs ? 'wordt ingestuurd om ' + t(e.submitAt) + ' (over ' + Math.round(delayMs / 1000) + 's)' : 'wordt meteen ingestuurd (wachttijd al voorbij)');
  pendingTimers.set(article.id, setTimeout(() => { pendingTimers.delete(article.id); doSubmit(article, e, { dryRun: false }); }, delayMs));
  pushState();
}
function cancelSubmit(articleId) {
  clearTimeout(pendingTimers.get(articleId)); pendingTimers.delete(articleId);
  const e = state.pokemon.find((p) => p.articleId === articleId);
  if (e && e.status === 'wachten') { e.status = 'geannuleerd'; e.submitAt = null; e.detail = 'insturen geannuleerd'; }
  donePending(articleId);
  pushState();
}

let _submitChain = Promise.resolve(); // one submission at a time
function doSubmit(article, e, opts) {
  _submitChain = _submitChain.then(async () => {
    e.status = opts.dryRun ? 'testen…' : 'insturen…'; e.submitAt = null; e.detail = ''; pushState();
    try {
      await ensureReady({ needLogin: true, tag: 'submit' });
      const r = await L.submitPokemonAnswer(context, article, e.match.answer, creds(), { dryRun: opts.dryRun });
      // The server answers JSON like {"message":"We hebben je inzending met succes ontvangen!","type":"success"}
      // or, when this account already answered, {"message":"Je hebt al een antwoord ingestuurd..."}.
      let msg = r.detail;
      try { const j = JSON.parse(r.detail); if (j && j.message) msg = j.message; } catch (_) { /* plain text */ }
      const already = /al een antwoord|al ingestuurd|already/i.test(msg || '');
      e.detail = msg;
      if (r.status === 'test') {
        e.status = 'test ok';
      } else if (r.ok || already) {
        // Success, or the server says this account already answered — either way: done.
        e.status = r.ok ? 'ingestuurd' : 'al ingestuurd';
        e.submittedAt = r.ok ? Date.now() : (submitted[article.id] && submitted[article.id].at) || null;
        submitted[article.id] = { name: e.match.answer, at: e.submittedAt || Date.now(), message: msg, discordDone: !!e.discordDone || !!(pendingCatches[article.id] && pendingCatches[article.id].discordDone) };
        L.saveSubmitted(submitted); donePending(article.id);
      } else if (r.status === 'unknown') {
        e.status = 'onzeker'; // sent, but no server answer was seen
      } else {
        // A real refusal (wrong answer format, competition closed, ...): don't keep retrying.
        e.status = 'geweigerd';
        e.submittedAt = null;
        donePending(article.id);
        L.log('submit', 'warn', 'leet.city weigerde de inzending:', msg);
      }
      state.account.username = await L.whoAmI(page).catch(() => state.account.username);
    } catch (err) {
      e.status = 'mislukt'; e.detail = err.message;
      L.log('submit', 'error', 'insturen mislukt:', err.message);
    }
    pushState();
  });
  return _submitChain;
}

async function checkNews() {
  await farmPause();
  const p = await ensureReady({ tag: 'news' });
  const articles = await L.fetchNewsArticles(p);
  state.news.lastCheck = Date.now();
  articles.slice(0, 10).reverse().forEach(addArticle); // fill the list on first check
  if (!state.news.lastSeenId) {
    state.news.lastSeenId = articles.reduce((m, a) => Math.max(m, a.id), 0);
    L.saveLastSeenNewsId(state.news.lastSeenId);
    L.log('news', 'info', 'startpunt gezet: laatste artikel is #' + state.news.lastSeenId + ' — alleen nieuwere worden gemeld');
    return;
  }
  const fresh = articles.filter((a) => a.id > state.news.lastSeenId).sort((a, b) => a.id - b.id);
  for (const a of fresh) {
    L.log('news', 'info', 'NIEUW:', a.title, '->', L.articleUrl(a));
    addArticle(a);
    const isCatch = L.isPokemonCatchArticle(a.title);
    // Catch articles: the @everyone ping goes on the article message (also when ordinary
    // news posts are off), so the Pokémon message below can be just the name.
    const pingHere = isCatch && config.discordPokemon;
    if (config.discordNews || pingHere) await L.postNewsToDiscord(a, { everyone: pingHere });
    if (pingHere) a.pinged = true;
    a.detectedAt = Date.now();
    if (L.isPokemonCatchArticle(a.title)) { addPending(a); await handleCatch(a); }
    // Advance per article, so a failure halfway a batch doesn't skip the rest next time.
    state.news.lastSeenId = a.id; L.saveLastSeenNewsId(a.id);
  }
}

function startNews() { if (!state.news.running) { state.news.running = true; newsLoop(); } }
function startScan() { if (!state.scan.running) { state.scan.running = true; scanLoop(); } }

let _lastLoginCheck = 0, _newsGen = 0;
async function newsLoop() {
  const gen = ++_newsGen;
  _lastLoginCheck = 0; // log in right when the watcher starts
  while (state.news.running && gen === _newsGen) {
    if (Date.now() - _lastLoginCheck > 30 * 60000) {
      _lastLoginCheck = Date.now();
      try { await ensureReady({ needLogin: true, tag: 'login' }); }
      catch (e) { L.log('login', 'warn', 'inloggen lukt niet:', e.message.split('\n')[0], '— een Catch-inzending zou nu falen'); }
    }
    let ok = false;
    try { await checkNews(); ok = true; } catch (e) { L.log('news', 'warn', 'check mislukt:', e.message.split('\n')[0]); }
    if (ok && !state.net.online) L.log('news', 'info', 'weer online (offline sinds ' + new Date(state.net.since).toLocaleTimeString('nl-BE') + ')');
    const reason = state.browser.connected ? 'offline' : 'browser';
    if (!ok && state.net.online) L.log('news', 'warn', reason === 'browser' ? 'geen verbinding met Brave — elke 30s opnieuw proberen' : 'offline? leet.city antwoordt niet — elke 30s opnieuw proberen');
    state.net = ok ? { online: true, since: null } : { online: false, since: state.net.since || Date.now(), reason };
    if (ok) { try { await retryPendingCatches(); } catch (e) { L.log('pokemon', 'warn', 'opnieuw proberen mislukt:', e.message); } }
    pushState();
    if (gen !== _newsGen) return;
    if (!state.news.running) break;
    const wait = ok ? config.newsIntervalSec * 1000 : Math.min(30000, config.newsIntervalSec * 1000);
    state.news.nextCheck = Date.now() + wait; pushState();
    await newsWaker.sleep(wait);
  }
  state.news.nextCheck = null; pushState();
}

async function latestCatchArticle() {
  const p = await ensureReady({ tag: 'pokemon' });
  const list = await L.fetchNewsArticles(p);
  const a = list.find((x) => L.isPokemonCatchArticle(x.title));
  if (!a) throw new Error('geen Catch the Pokémon-artikel in de laatste 100');
  addArticle(a);
  return a;
}

// ── Ruilwaarde scan ─────────────────────────────────────────────────────────────────────────
// The regular scan and the weekly Pokémon scan share one browser tab, so they never run at the
// same time: each takes this lock and the other waits its turn.
let _scanLock = Promise.resolve();
function withScanLock(fn) {
  const run = _scanLock.then(fn);
  _scanLock = run.catch(() => {});
  return run;
}

let _scanStop = false;
function runScanOnce() { return state.scan.busy ? Promise.resolve() : withScanLock(_runScanOnce); }
async function _runScanOnce() {
  if (state.scan.busy) return;
  await farmPause();
  state.scan.busy = true; _scanStop = false; state.scan.progress = null; pushState();
  try {
    const p = await ensureReady({ tag: 'scan' });
    L.log('scan', 'info', 'scan gestart');
    state.scan.results = await L.runFullScan(p, (pr) => { state.scan.progress = pr; pushState(); }, () => _scanStop);
    state.scan.lastRun = Date.now();
    L.log('scan', 'info', 'scan klaar', state.scan.results);
  } catch (e) {
    L.log('scan', 'error', 'scan mislukt:', e.message.split('\n')[0]);
  } finally {
    state.scan.busy = false; state.scan.progress = null; pushState();
  }
}
let _scanGen = 0;
async function scanLoop() {
  const gen = ++_scanGen;
  while (state.scan.running) {
    await runScanOnce();
    if (gen !== _scanGen) return;
    if (!state.scan.running) break;
    state.scan.nextRun = Date.now() + config.scanIntervalMin * 60000; pushState();
    await scanWaker.sleep(config.scanIntervalMin * 60000);
  }
  state.scan.nextRun = null; pushState();
}

// ── Pokémon scan (weekly, separate) ─────────────────────────────────────────────────────────
// ±4,100 items over 172 pages that rarely trade: once a week is plenty. Checked every 30 min
// whether a week has passed since the last finished run (category-scan-times.json, so a
// restart doesn't reset it); "Nu scannen" in the GUI forces one right away.
const PKSCAN_WEEK_MS = 7 * 24 * 3600000;
let _pkscanStop = false;
const pkscanDueAt = () => (state.pkscan.lastRun || 0) + PKSCAN_WEEK_MS;
function runPokemonScan(force) {
  if (state.pkscan.busy) return Promise.resolve();
  return withScanLock(async () => {
    if (state.pkscan.busy || (!force && Date.now() < pkscanDueAt())) return;
    if (!force && !mainWanted() && [...farmClients.values()].some((c) => c.status !== 'uit')) return; // you only farm now: wait
    if (!force && !state.browser.connected) { L.log('scan', 'info', 'Pokémon-scan staat klaar, maar Brave is niet gekoppeld — wacht tot Brave gekoppeld is'); return; }
    state.pkscan.busy = true; _pkscanStop = false; state.pkscan.progress = null; pushState();
    try {
      const p = await ensureReady({ tag: 'scan' });
      L.log('scan', 'info', 'Pokémon-scan gestart');
      state.pkscan.results = await L.runFullScan(p, (pr) => { state.pkscan.progress = pr; pushState(); }, () => _pkscanStop, { only: 'Pokémon', force: true });
      if (!_pkscanStop) state.pkscan.lastRun = L.loadCategoryTimes()['Pokémon'] || Date.now();
      L.log('scan', 'info', 'Pokémon-scan klaar', state.pkscan.results);
    } catch (e) {
      L.log('scan', 'error', 'Pokémon-scan mislukt:', e.message.split('\n')[0]);
    } finally {
      state.pkscan.busy = false; state.pkscan.progress = null; pushState();
    }
  });
}
setInterval(() => { if (config.pkscanAuto) runPokemonScan(false); }, 30 * 60000);

// ── Furni + badge images (assets.js) ───────────────────────────────────────────────────────
let _assetsStop = false;
const sshCfg = () => ({ sshPath: config.sshPath, sshKey: config.sshKey, sshHost: config.sshHost });
async function runAssetsOnce() {
  if (state.assets.busy) return;
  await farmPause();
  state.assets.busy = true; _assetsStop = false; state.assets.progress = null; pushState();
  try {
    const p = await ensureReady({ tag: 'assets' });
    L.log('assets', 'info', 'furni/badge-scan gestart');
    state.assets.results = await A.runAssets(p, sshCfg(), (pr) => { state.assets.progress = pr; pushState(); }, () => _assetsStop);
    state.assets.lastRun = Date.now();
    saveConfig({ assetsLastRun: state.assets.lastRun });
    L.log('assets', 'info', 'klaar', state.assets.results);
  } catch (e) {
    L.log('assets', 'error', 'mislukt:', e.message.split('\n')[0]);
  } finally {
    state.assets.busy = false; state.assets.progress = null; state.assets.counts = A.stateCounts(); pushState();
  }
}
function startAssets() { if (!state.assets.running) { state.assets.running = true; assetsLoop(); } }
let _assetsGen = 0;
async function assetsLoop() {
  const gen = ++_assetsGen;
  // Resumed after a restart: wait out what's left of the interval since the last finished run.
  const left = (config.assetsLastRun || 0) + config.assetsIntervalMin * 60000 - Date.now();
  if (left > 0) { state.assets.nextRun = Date.now() + left; pushState(); await assetsWaker.sleep(left); }
  while (state.assets.running) {
    if (gen !== _assetsGen) return;
    await runAssetsOnce();
    if (gen !== _assetsGen) return;
    if (!state.assets.running) break;
    state.assets.nextRun = Date.now() + config.assetsIntervalMin * 60000; pushState();
    await assetsWaker.sleep(config.assetsIntervalMin * 60000);
  }
  state.assets.nextRun = null; pushState();
}

// ── HTTP ────────────────────────────────────────────────────────────────────────────────────
function readBody(req) {
  return new Promise((res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { res({}); } }); });
}
function json(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); }

// Switching only while nothing runs: every loop reads `config`, so swapping it under a running
// scanner would mix two profiles' settings.
function scannerBusy() {
  return state.news.running || state.scan.running || state.scan.busy || state.pkscan.busy || state.assets.running || state.assets.busy || state.farm.running || state.farm.busy;
}
function switchProfile(name) {
  fs.mkdirSync(PROFILES_DIR, { recursive: true });
  fs.writeFileSync(ACTIVE_FILE, name);
  activeProfile = name;
  config = loadConfig();
  for (const c of farmClients.values()) c.stop().catch(() => {});
  farmClients.clear();
  forgetRunning();
  farmSync();
  remote.sync();
  L.log('gui', 'info', 'profiel: ' + name);
  pushState();
}
const actions = {
  'profile/create': async (b) => {
    const name = String(b.name || '').trim();
    if (!PROFILE_NAME_RE.test(name)) throw new Error('Naam: 1-32 tekens, alleen letters, cijfers, spatie, - en _');
    const existing = listProfiles();
    if (existing.some((p) => p.toLowerCase() === name.toLowerCase())) throw new Error('Profiel "' + name + '" bestaat al');
    if (scannerBusy()) throw new Error('Stop eerst alle scanners voor je van profiel wisselt');
    fs.mkdirSync(path.join(PROFILES_DIR, name), { recursive: true });
    // First profile: the settings from before profiles existed move into it.
    if (!existing.length && fs.existsSync(LEGACY_CONFIG)) {
      L.moveOnce(LEGACY_CONFIG, path.join(PROFILES_DIR, name, 'config.json'));
      L.log('gui', 'info', 'bestaande instellingen (config.json) overgezet naar profiel ' + name);
    }
    switchProfile(name);
  },
  // Rename the active profile (= sub profile name on scanner.databin.uk).
  'profile/rename': async (b) => {
    const name = String(b.name || '').trim();
    if (!activeProfile) throw new Error('Geen profiel');
    if (!PROFILE_NAME_RE.test(name)) throw new Error('Naam: 1-32 tekens, alleen letters, cijfers, spatie, - en _');
    if (name === activeProfile) return;
    if (listProfiles().some((p) => p.toLowerCase() === name.toLowerCase() && p !== activeProfile)) throw new Error('Profiel "' + name + '" bestaat al');
    if (scannerBusy()) throw new Error('Stop eerst alle scanners voor je de naam wijzigt');
    fs.renameSync(path.join(PROFILES_DIR, activeProfile), path.join(PROFILES_DIR, name));
    fs.writeFileSync(ACTIVE_FILE, name);
    L.log('gui', 'info', 'profiel hernoemd: ' + activeProfile + ' -> ' + name);
    activeProfile = name;
    remote.sync();
    pushState();
  },
  'profile/select': async (b) => {
    const name = String(b.name || '');
    if (!listProfiles().includes(name)) throw new Error('Onbekend profiel');
    if (name === activeProfile) return;
    if (scannerBusy()) throw new Error('Stop eerst alle scanners voor je van profiel wisselt');
    switchProfile(name);
  },
  'config': async (b) => {
    // Masked placeholders coming back from the form mean "unchanged".
    if (isMasked(b.password)) delete b.password;
    if (isMasked(b.pin)) delete b.pin;
    delete b.farmDecodoKey; // only via farm/usage-save
    delete b.farmProxyPool; // only via farm/pool-save
    delete b.farmLayout; // only via farm/layout
    delete b.remoteMain; delete b.remotePassword; // only via remote/login, remote/register, remote/logout
    const modeChanged = b.browserMode && b.browserMode !== config.browserMode;
    saveConfig(b);
    if (modeChanged) await disconnectBrowser();
    newsWaker.wake(); scanWaker.wake(); assetsWaker.wake(); // apply new intervals right away
  },
  'browser/connect': async () => { await connectBrowser(); },
  'browser/disconnect': async () => { await disconnectBrowser(); },
  'browser/start-brave': async () => { startBraveWithDebug(); await L.sleep(4000); await connectBrowser(); },
  'news/start': async () => { saveConfig({ newsRunning: true }); startNews(); },
  'news/stop': async () => { saveConfig({ newsRunning: false }); state.news.running = false; newsWaker.wake(); },
  'news/check': async () => { await checkNews(); pushState(); },
  'pokemon/test-latest': async () => { await handleCatch(await latestCatchArticle(), { test: true }); },
  'pokemon/run-latest': async () => { await handleCatch(await latestCatchArticle()); },
  'pokemon/submit-now': async (b) => {
    const e = state.pokemon.find((p) => p.articleId === b.articleId);
    if (!e || !e.match) throw new Error('niets om in te sturen');
    clearTimeout(pendingTimers.get(e.articleId)); pendingTimers.delete(e.articleId);
    await doSubmit({ id: e.articleId, slug: e.slug }, e, { dryRun: false });
  },
  'pokemon/cancel': async (b) => { cancelSubmit(b.articleId); },
  'login/test': async () => { await ensureReady({ needLogin: true, tag: 'login' }); },
  'debug/status': async () => diagnostics(),
  // One button for "make the link with Brave work", whatever the current situation is.
  'debug/fix-brave': async () => {
    if (await debugPortOpen()) { await connectBrowser(); return 'verbonden'; }
    if (await braveRunning()) return 'restart-needed';
    startBraveWithDebug();
    for (let i = 0; i < 15 && !(await debugPortOpen()); i++) await L.sleep(1000);
    await connectBrowser();
    return 'gestart';
  },
  'debug/restart-brave': async () => {
    // Safety net: even if the GUI window does go down with Brave, don't shut the scanner
    // down — and bring the window back afterwards.
    _holdShutdownUntil = Date.now() + 40000;
    await disconnectBrowser();
    await restartBraveWithDebug();
    for (let i = 0; i < 15 && !(await debugPortOpen()); i++) await L.sleep(1000);
    await connectBrowser().catch(() => {});
    setTimeout(() => { if (clients.size === 0) openGuiWindow(); }, 3000);
  },
  'debug/open': async (b) => {
    const t = b.target;
    const urls = {
      leet: L.LEET + '/', ruilwaarde: L.RUILWAARDE_URL, news: L.LEET + '/news',
      pokemon: L.POKEMON_SITE, marktplaats: 'https://marktplaats.databin.uk/', hub: 'https://hub.databin.uk/',
      devtools: L.CDP_URL + '/json/list',
    };
    if (urls[t]) return openUrl(urls[t]);
    if (t === 'catch') { const a = await latestCatchArticle(); return openUrl(L.articleUrl(a)); }
    if (t === 'folder') return openPath(HERE);
    if (t === 'env') return openPath(HERE + '.env', true);
    if (t === 'config') { if (!fs.existsSync(configFile() || '')) saveConfig({}); return openPath(configFile(), true); }
    if (t === 'guilog') return openPath(HERE + 'gui.log', true);
    throw new Error('onbekend doel: ' + t);
  },
  'debug/reload-tab': async () => {
    const p = await connectBrowser();
    await p.goto(L.HOME_URL, { waitUntil: 'domcontentloaded' });
    L.log('browser', 'info', 'scanner-tab herladen');
  },
  'debug/test-discord': async () => {
    if (!L.discordConfigured()) throw new Error('Discord niet ingesteld in .env');
    await L.postNewsToDiscord({ id: 0, slug: 'test', title: 'Gheloo Scanner — testbericht', shortStory: 'Als je dit ziet, werkt de Discord-koppeling.', tags: 'test' });
    L.log('gui', 'info', 'Discord-testbericht verstuurd');
  },
  'debug/forget-old': async () => {
    const p = await ensureReady({ tag: 'news' });
    const list = await L.fetchNewsArticles(p);
    const latestCatch = list.find((a) => L.isPokemonCatchArticle(a.title));
    const newest = list.reduce((m, a) => Math.max(m, a.id), 0);
    for (const k of Object.keys(submitted)) delete submitted[k];
    L.saveSubmitted(submitted);
    pendingCatches = {}; savePending();
    for (const t of pendingTimers.values()) clearTimeout(t);
    pendingTimers.clear();
    state.pokemon = [];
    // Start just before the newest Catch article, so it (and anything newer) counts as new —
    // never all 100 old articles at once.
    state.news.lastSeenId = (latestCatch ? latestCatch.id : newest) - 1;
    L.saveLastSeenNewsId(state.news.lastSeenId);
    L.log('news', 'info', 'oude artikels vergeten — vanaf #' + (state.news.lastSeenId + 1) + (latestCatch ? ' (' + latestCatch.title + ')' : '') + ' wordt bij de volgende check opnieuw behandeld');
    pushState();
    // No immediate check (user's choice): the next regular check — or "Nu checken" — picks it up.
  },
  'debug/reset-seen': async () => {
    state.news.lastSeenId = 0; L.saveLastSeenNewsId(0);
    L.log('news', 'info', 'gezien-nieuws gereset — volgende check zet een nieuw startpunt');
    pushState();
  },
  'debug/clear-submitted': async () => {
    for (const k of Object.keys(submitted)) delete submitted[k];
    L.saveSubmitted(submitted);
    L.log('submit', 'info', 'lijst met ingestuurde artikels gewist');
  },
  'scan/start': async () => { saveConfig({ scanRunning: true }); startScan(); },
  'scan/stop': async () => { saveConfig({ scanRunning: false }); state.scan.running = false; _scanStop = true; scanWaker.wake(); },
  'scan/now': async () => { if (state.scan.running && !state.scan.busy) scanWaker.wake(); else runScanOnce(); },
  'scan/abort': async () => { _scanStop = true; },
  'pkscan/now': async () => { runPokemonScan(true); },
  'pkscan/abort': async () => { _pkscanStop = true; },
  'farm/save': async (b) => {
    // The GUI only gets host:port:•••• back; that text means "unchanged"
    const proxyFrom = (a, prev) => {
      if (a.proxy === undefined) return prev.proxy || '';
      const t = String(a.proxy || '').trim();
      if (t.includes('\u2022')) { if (t === maskProxy(prev.proxy)) return prev.proxy || ''; throw new Error(a.username + ': vul de hele proxy opnieuw in'); }
      try { parseProxy(t); } catch (e) { throw new Error(a.username + ': ' + e.message); }
      return t;
    };
    const old = new Map((config.farmAccounts || []).map((a) => [String(a.username).toLowerCase(), a]));
    const seen = new Set();
    const accs = (Array.isArray(b.accounts) ? b.accounts : []).map((a) => {
      const username = String(a.username || '').trim();
      if (!username || seen.has(username.toLowerCase())) return null;
      seen.add(username.toLowerCase());
      const prev = old.get(username.toLowerCase()) || {};
      return {
        username,
        password: isMasked(a.password) ? (prev.password || '') : String(a.password || ''),
        pin: isMasked(a.pin) ? (prev.pin || '') : String(a.pin || ''),
        roomId: a.roomId !== undefined ? String(a.roomId || '').trim() : (prev.roomId || ''),
        enabled: a.enabled !== undefined ? !!a.enabled : prev.enabled !== false,
        stars: typeof prev.stars === 'number' ? prev.stars : undefined,
        proxy: proxyFrom(a, prev),
        poolProxy: prev.poolProxy || '',
        ltd: prev.ltd, // LTD Sniper settings are saved separately (farm/ltd-save)
      };
    }).filter(Boolean);
    const seenProxy = new Map();
    for (const a of accs) if (a.proxy) {
      const p = parseProxy(a.proxy), k = [p.host, p.port, p.user, p.pass].join('|');
      if (seenProxy.has(k)) throw new Error(a.username + ' en ' + seenProxy.get(k) + ' hebben dezelfde proxy — elk account heeft een eigen nodig');
      seenProxy.set(k, a.username);
    }
    saveConfig({
      farmProxyCountries: String(b.proxyCountries ?? config.farmProxyCountries).trim(),
      farmAccounts: accs,
      farmRightsId: String(b.rightsId ?? config.farmRightsId).trim(),
      farmExtensionPath: String(b.extensionPath ?? config.farmExtensionPath).trim(),
      farmSurfsharkPath: String(b.surfsharkPath ?? config.farmSurfsharkPath).trim(),
      farmVpnCountries: String(b.vpnCountries ?? config.farmVpnCountries).trim() || F.DEFAULT_VPN_ORDER,
    });
    farmSync();
  },
  'farm/start': async () => { saveConfig({ farmRunning: true }); startFarm(); },
  'farm/stop': async () => { saveConfig({ farmRunning: false }); await stopFarmAll(); },
  // Traffic used: key (dots = unchanged, empty = remove), GB bought, counting since
  'farm/usage-save': async (b) => {
    const patch = {}, gb = Number(String(b.gb ?? '').replace(',', '.'));
    if (b.key !== undefined && !isMasked(b.key)) patch.farmDecodoKey = String(b.key).trim();
    if (b.gb !== undefined) { if (!(gb > 0)) throw new Error('vul in hoeveel GB je gekocht hebt'); patch.farmGbBought = gb; }
    if (b.from !== undefined) { if (!/^\d{4}-\d\d-\d\d$/.test(b.from)) throw new Error('kies vanaf welke dag er geteld wordt'); patch.farmGbFrom = b.from; }
    saveConfig(patch);
    await usageRefresh(true);
    if (state.farm.usage.error) throw new Error(state.farm.usage.error);
  },
  // The proxy list. text replaces the list (empty = no list); side = where this PC starts taking.
  'farm/pool-save': async (b) => {
    const patch = {};
    if (b.text !== undefined) patch.farmProxyPool = P.parsePool(b.text);
    if (b.side !== undefined) patch.farmPoolSide = b.side === 'onder' ? 'onder' : 'boven';
    if (patch.farmPoolSide && patch.farmPoolSide !== poolSide()) // the other end: choose again
      patch.farmAccounts = (config.farmAccounts || []).map((a) => Object.assign({}, a, { poolProxy: '' }));
    saveConfig(patch); _poolBad.clear(); farmSync();
    if (patch.farmProxyPool) L.log('farm', 'info', 'proxylijst: ' + patch.farmProxyPool.length + ' proxy\'s');
  },
  // Makes a list of 50 out of the proxies the accounts already have; they keep their own line
  'farm/pool-make': async () => {
    const accs = config.farmAccounts || [];
    const pool = P.growPool((config.farmProxyPool || []).concat(accs.map((a) => a.proxy).filter(Boolean)));
    const line = new Map(pool.map((l) => [P.keyOf(l), l]));
    saveConfig({ farmProxyPool: pool, farmAccounts: accs.map((a) => (a.proxy ? Object.assign({}, a, { proxy: '', poolProxy: line.get(P.keyOf(a.proxy)) }) : a)) });
    farmSync();
    L.log('farm', 'info', 'proxylijst gemaakt: ' + pool.length + ' proxy\'s');
  },
  'farm/pool-reveal': async () => ({ text: (config.farmProxyPool || []).join('\n') }), // to copy to another PC; local only
  // One click: the whole farm over Surfshark or over the own proxies. The proxies stay saved.
  'farm/way': async (b) => {
    const way = b.way === 'vpn' ? 'vpn' : 'proxy';
    if (_wayBusy) throw new Error('nog bezig met wisselen');
    if (way === config.farmWay && (way !== 'vpn' || config.farmVpn)) return;
    if (way === 'vpn' && !F.findSurfsharkPath(config.farmSurfsharkPath)) throw new Error('Surfshark-extensie niet gevonden — vul de map in bij Instellingen');
    if (way === 'proxy' && !(config.farmProxyPool || []).length && !(config.farmAccounts || []).some((a) => a.proxy)) throw new Error('geen proxylijst en geen enkel account met een eigen proxy');
    _wayBusy = true;
    try {
      // Off the list first, so a start that is still busy with the old way stops itself (farmLive)
      const old = [...farmClients.values()];
      for (const c of old) c.retired = true;
      farmClients.clear();
      // VPN on as well: without it "vpn" would mean your own IP
      saveConfig(way === 'vpn' ? { farmWay: way, farmVpn: true } : { farmWay: way });
      L.log('farm', 'info', 'farm gaat via ' + (way === 'vpn' ? 'Surfshark VPN' : 'eigen proxy') + (state.farm.running ? ' — accounts opnieuw starten' : ''));
      await Promise.all(old.map((c) => c.stop().catch(() => {})));
      farmSync();
    } finally { _wayBusy = false; }
    if (state.farm.running) farmStartAll().catch((e) => L.log('farm', 'error', 'opstarten onderbroken:', e.message.split('\n')[0]));
  },
  'farm/start-one': async (b) => {
    farmSync();
    const c = farmClients.get(String(b.username || '').toLowerCase());
    if (!c) throw new Error('onbekend account');
    const tab = farmTab(c.acc.username);
    if (tab) throw new Error('je bent met ' + c.acc.username + ' ingelogd in venster ' + tab + ' — sluit dat eerst');
    c._manual = true; c.paused = false;
    await withFarmGate(c.acc.username + ' opstarten', () => farmStartOne(c));
  },
  // Switch one account on/off without touching its data. While the farm runs: off closes
  // that client, on starts it (one at a time, other scanners paused meanwhile).
  'farm/toggle': async (b) => {
    const key = String(b.username || '').toLowerCase();
    const accs = (config.farmAccounts || []).map((a) => (String(a.username).toLowerCase() === key ? Object.assign({}, a, { enabled: !!b.enabled }) : a));
    saveConfig({ farmAccounts: accs });
    if (!b.enabled) { const c = farmClients.get(key); if (c) await c.stop(); }
    farmSync();
    if (b.enabled && state.farm.running) farmStartAll();
  },
  'farm/vpn-setup': async (b) => {
    farmSync();
    const c = farmClients.get(String(b.username || '').toLowerCase());
    if (!c) throw new Error('onbekend of uitgeschakeld account');
    if (!F.findSurfsharkPath(config.farmSurfsharkPath)) throw new Error('Surfshark-extensie niet gevonden');
    await c.openVpnSetup(F.findExtensionPath(config.farmExtensionPath), Object.assign(farmVpn(c), { enabled: true }));
  },
  // Shows a saved password / pin in the GUI (the GUI normally only gets dots). Local only.
  'farm/reveal': async (b) => {
    const a = (config.farmAccounts || []).find((x) => String(x.username).toLowerCase() === String(b.username || '').toLowerCase());
    return a ? { password: a.password || '', pin: a.pin || '', proxy: a.proxy || '' } : null;
  },
  // Menu layout for all farm accounts: the link out of Gheloo's own menu. Empty = no longer set one.
  'farm/layout': async (b) => {
    const t = String(b.link || '').trim(), l = F.readLayout(t);
    if (t && !l) throw new Error('Dat is geen layout-link. Maak er een in het Gheloo-menu: potlood, Layouts, Link');
    saveConfig({ farmLayout: l ? l.text : '' });
    L.log('farm', 'info', l ? 'layout "' + l.name + '" voor alle farm-accounts' : 'geen vaste layout meer voor de farm-accounts');
    pushState();
  },
  // LTD Sniper over all farm accounts: one master switch + settings per account.
  'farm/ltd-all': async (b) => {
    saveConfig({ farmLtdOn: !!b.on });
    L.log('farm', 'info', 'LTD Sniper ' + (b.on ? 'AAN' : 'uit') + ' voor alle farm-accounts');
    await farmLtdApplyAll();
  },
  'farm/ltd-save': async (b) => {
    const key = String(b.username || '').toLowerCase();
    const accs = (config.farmAccounts || []).map((a) => (String(a.username).toLowerCase() === key ? Object.assign({}, a, { ltd: ltdSettings({ ltd: Object.assign({}, ltdSettings(a), b.ltd) }) }) : a));
    if (!accs.some((a) => String(a.username).toLowerCase() === key)) throw new Error('Account niet gevonden');
    saveConfig({ farmAccounts: accs }); farmSync();
    const c = farmClients.get(key); if (c) await farmLtdSync(c);
  },
  // Same settings for every farm account on this PC (scanner.databin.uk bulk); each keeps its
  // own "meedoen" unless b.ltd.enabled is given.
  'farm/ltd-bulk': async (b) => {
    const keep = !b.ltd || !('enabled' in b.ltd);
    saveConfig({ farmAccounts: (config.farmAccounts || []).map((a) => {
      const s = ltdSettings({ ltd: Object.assign({}, ltdSettings(a), b.ltd) });
      return Object.assign({}, a, { ltd: Object.assign(s, { enabled: keep ? ltdSettings(a).enabled : s.enabled }) });
    }) });
    const s = ltdSettings({ ltd: b.ltd });
    L.log('farm', 'info', 'LTD-instellingen voor alle farm-accounts aangepast');
    farmSync(); await farmLtdApplyAll();
  },
  // Copies one account's sniper settings to every account (each keeps its own on/off and 'alleen verkennen').
  'farm/ltd-copy': async (b) => {
    const key = String(b.username || '').toLowerCase();
    const src = (config.farmAccounts || []).find((a) => String(a.username).toLowerCase() === key);
    if (!src) throw new Error('Account niet gevonden');
    const s = ltdSettings(src);
    saveConfig({ farmAccounts: (config.farmAccounts || []).map((a) => Object.assign({}, a, { ltd: Object.assign({}, s, { enabled: ltdSettings(a).enabled, kijkt: ltdSettings(a).kijkt }) })) });
    farmSync(); await farmLtdApplyAll();
  },
  // All LTDs the accounts here see now (one account may see a VIP page that another doesn't)
  'farm/ltd-aanbod': async () => {
    const all = new Map();
    for (const l of await Promise.all([...farmClients.values()].map((c) => c.ltdAanbod().catch(() => null)))) for (const o of l || []) all.set(o.k, o);
    return [...all.values()];
  },
  // The buttons of the sniper's own panel, for one account or (no username) for all that take part
  'farm/ltd-doe': async (b) => {
    if (!['voorkoop', 'check', 'simuleer'].includes(b.wat)) throw new Error('onbekende knop');
    const key = String(b.username || '').toLowerCase();
    const list = key ? [farmClients.get(key)].filter(Boolean) : [...farmClients.values()].filter((c) => c.status === 'afk' && c.ltd && c.ltd.on && !(b.wat === 'voorkoop' && b.aan && ltdSettings(c.acc).kijkt));
    if (!list.length) throw new Error(key ? 'dit account draait niet' : 'geen account met de sniper aan');
    const r = await Promise.all(list.map(async (c) => { const w = await c.ltdDoe(b.wat, !!b.aan); await farmLtdSync(c).catch(() => {}); return w ? c.acc.username + ': ' + w : ''; }));
    farmPublish();
    setTimeout(() => farmLtdApplyAll().catch(() => {}), 2500).unref(); // what it wrote in its log meanwhile
    const bad = r.filter(Boolean);
    if (bad.length === list.length) throw new Error(bad.join(' · '));
    return { n: list.length - bad.length, fout: bad };
  },
  'farm/show': async (b) => {
    const c = farmClients.get(String(b.username || '').toLowerCase());
    if (!c) throw new Error('onbekend account');
    await c.show();
  },
  // Code for the LTD Sniper in your own browser, so that one scouts for the farm
  'farm/scout-code': async () => ({ code: await remote.scoutCode() }),
  'farm/stop-one': async (b) => {
    const c = farmClients.get(String(b.username || '').toLowerCase());
    if (c) { c.paused = true; await c.stop(); } // stays off until its own Start, or Stop + Start of the farm
  },
  'assets/start': async () => { saveConfig({ assetsRunning: true }); startAssets(); },
  'assets/stop': async () => { saveConfig({ assetsRunning: false }); state.assets.running = false; _assetsStop = true; assetsWaker.wake(); },
  'assets/now': async () => { if (state.assets.running && !state.assets.busy) assetsWaker.wake(); else runAssetsOnce(); },
  'assets/abort': async () => { _assetsStop = true; },
  'assets/test-upload': async () => { await A.testUpload(sshCfg()); L.log('assets', 'info', 'upload-test gelukt → https://furnis.databin.uk/assets/upload-test.txt'); },
  // Account (main profile) on scanner.databin.uk: this profile becomes a sub profile of it.
  'remote/register': async (b) => { const m = await R.account('register', b.main, b.password); saveConfig({ remoteMain: m, remotePassword: b.password, remoteEnabled: true }); },
  'remote/login': async (b) => { const m = await R.account('check', b.main, b.password); saveConfig({ remoteMain: m, remotePassword: b.password, remoteEnabled: true }); },
  'remote/logout': async () => { saveConfig({ remoteMain: '', remotePassword: '', remoteEnabled: false }); },
  // Moving a farm account to another sub profile (scanner.databin.uk "Verplaats"): the relay
  // exports it here, removes it here (stops its browser first: never logged in twice) and imports
  // it on the other PC. Only the relay may call these (remote.js RELAY_ONLY).
  'remote/farm-export': async (b) => {
    const a = (config.farmAccounts || []).find((x) => String(x.username).toLowerCase() === String(b.username || '').toLowerCase());
    if (!a) throw new Error('Farm-account ' + b.username + ' niet gevonden');
    return Object.assign({}, a);
  },
  'remote/farm-remove': async (b) => {
    const key = String(b.username || '').toLowerCase();
    const c = farmClients.get(key);
    if (c) await c.stop().catch(() => {});
    saveConfig({ farmAccounts: (config.farmAccounts || []).filter((x) => String(x.username).toLowerCase() !== key) });
    farmSync();
    L.log('farm', 'info', b.username + ' verplaatst naar een ander subprofiel');
  },
  'remote/farm-import': async (b) => {
    const a = b.account || {};
    const username = String(a.username || '').trim();
    if (!username) throw new Error('Geen account');
    if ((config.farmAccounts || []).some((x) => String(x.username).toLowerCase() === username.toLowerCase())) throw new Error(username + ' staat hier al');
    const acc = { username, password: String(a.password || ''), pin: String(a.pin || ''), roomId: String(a.roomId || ''), enabled: a.enabled !== false };
    if (typeof a.stars === 'number') acc.stars = a.stars;
    if (a.ltd) acc.ltd = ltdSettings(a);
    if (a.proxy) acc.proxy = String(a.proxy);
    saveConfig({ farmAccounts: (config.farmAccounts || []).concat([acc]) });
    farmSync();
    L.log('farm', 'info', username + ' hierheen verplaatst' + (config.farmRunning ? ' — start bij de volgende controle' : ''));
  },
  // Blank Brave windows over a proxy (tabs.js). Only from this PC: they open on its screen.
  'tabs/open': (b) => proxyTabs.open(b),
  'tabs/close': (b) => proxyTabs.close(b.nr),
  'tabs/new-ip': (b) => proxyTabs.newIp(b.nr, b.cc),
  'tabs/toggle': (b) => proxyTabs.toggle(b.nr, !!b.on),
  'tabs/clear': (b) => proxyTabs.clear(b.nr),
  'app/quit': async () => { setTimeout(() => shutdown('afsluitknop'), 100); },
};

const proxyTabs = new ProxyTabs({
  dir: path.join(L.STATE_DIR, 'proxy-browsers'), file: path.join(L.STATE_DIR, 'proxy-browsers.json'),
  lines: () => {
    const accs = config.farmAccounts || [], own = accs.map((a) => a.proxy).filter(Boolean);
    return { pool: (config.farmProxyPool || []).concat(own), taken: own.concat(accs.map((a) => a.poolProxy).filter(Boolean)) };
  },
  ghelooPath: () => F.findExtensionPath(config.farmExtensionPath),
  onChange: (list) => {
    const who = (l) => (l || []).filter((t) => t.account).map((t) => t.nr + t.account).join();
    const moved = who(state.tabs) !== who(list);
    state.tabs = list; pushState();
    if (moved) farmTabsChanged();
  },
});
state.tabs = proxyTabs.list();

remote = R.createRemote({
  port: PORT, guiFile: GUI_FILE,
  onSein: (src, m) => { farmScout.receiveOutside(src, m); },
  getConfig: () => ({ enabled: config.remoteEnabled, main: config.remoteMain, password: config.remotePassword, sub: activeProfile }),
  getState: () => ({ ...publicState(), tabs: [] }),
  getLogs: () => logBuf.slice(),
  getVault: () => (config.farmAccounts || []).map((a) => ({ username: a.username, password: a.password || '', pin: a.pin || '', roomId: a.roomId || '',
    enabled: a.enabled !== false, stars: typeof a.stars === 'number' ? a.stars : undefined, ltd: a.ltd, proxy: a.proxy || undefined })),
  runAction: (name, body) => { const fn = actions[name]; if (!fn) throw new Error('onbekende actie'); return fn(body); },
  log: (level, ...a) => L.log('remote', level, ...a),
  onStatus: (s) => {
    if (s.connected && !state.remote.connected) L.log('remote', 'info', 'verbonden met', R.RELAY_URL, '—', config.remoteMain, '/', activeProfile);
    else if (!s.connected && state.remote.connected && s.error) L.log('remote', 'warn', 'verbinding met de site weg:', s.error);
    Object.assign(state.remote, s); pushState();
  },
});
const silhouetteCache = new Map(); // articleId -> { url, type, buf }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, GUI_URL);
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(GUI_FILE));
  }
  if (req.method === 'GET' && url.pathname.startsWith('/silhouette/')) {
    const id = Number(url.pathname.split('/')[2]);
    const e = state.pokemon.find((p) => p.articleId === id);
    if (!e || !e.silhouette) { res.writeHead(404); return res.end(); }
    try {
      let hit = silhouetteCache.get(id);
      if (!hit || hit.url !== e.silhouette) {
        const r = await fetch(e.silhouette, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        hit = { url: e.silhouette, type: r.headers.get('content-type') || 'image/png', buf: Buffer.from(await r.arrayBuffer()) };
        silhouetteCache.set(id, hit);
      }
      res.writeHead(200, { 'Content-Type': hit.type, 'Cache-Control': 'max-age=3600' });
      return res.end(hit.buf);
    } catch (err) { res.writeHead(502); return res.end(); }
  }
  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    clients.add(res);
    hadClient = true;
    clearTimeout(_closeTimer);
    send(res, 'state', publicState());
    send(res, 'logs', logBuf);
    req.on('close', () => {
      clients.delete(res);
      // Window closed (not just reloaded): no client back within a few seconds -> shut down.
      if (hadClient && clients.size === 0) {
        clearTimeout(_closeTimer);
        _closeTimer = setTimeout(function check() {
          if (clients.size > 0) return;
          if (Date.now() < _holdShutdownUntil) { _closeTimer = setTimeout(check, 2000); return; }
          shutdown('GUI-venster gesloten');
        }, 4000);
      }
    });
    return;
  }
  if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
    const fn = actions[url.pathname.slice(5)];
    if (!fn) return json(res, 404, { error: 'onbekende actie' });
    try { const data = await fn(await readBody(req)); json(res, 200, { ok: true, data: data ?? null }); }
    catch (e) { L.log('gui', 'warn', url.pathname.slice(5), 'mislukt:', e.message.split('\n')[0]); json(res, 500, { error: e.message.split('\n')[0] }); }
    return;
  }
  res.writeHead(404); res.end();
});

// The GUI window must NOT live inside Brave: "Koppel Brave" may have to restart Brave, which
// would take the GUI window down with it (and closing the window shuts the scanner down).
// So it opens as an Edge app window with its own small profile folder — Edge is on every
// Windows machine — and only falls back to Brave / the default browser if Edge is missing.
function findEdgeExecutable() {
  const c = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA + '\\Microsoft\\Edge\\Application\\msedge.exe' : null,
  ].filter(Boolean);
  return c.find((p) => fs.existsSync(p)) || null;
}
const WINDOW_PROFILE = fileURLToPath(new URL('./gui-window-profile', import.meta.url));
function openGuiWindow() {
  const args = ['--app=' + GUI_URL, '--window-size=980,580'];
  const edge = findEdgeExecutable();
  if (edge) return spawn(edge, [...args, '--user-data-dir=' + WINDOW_PROFILE, '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' }).unref();
  const brave = L.findBraveExecutable();
  if (brave) return spawn(brave, args, { detached: true, stdio: 'ignore' }).unref();
  spawn('cmd', ['/c', 'start', '', GUI_URL], { detached: true, stdio: 'ignore' }).unref();
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log('GUI draait al — venster openen'); openGuiWindow(); setTimeout(() => process.exit(0), 500); }
  else { console.error(e); process.exit(1); }
});
// ── Sterren farm (farm.js) ──────────────────────────────────────────────────────────────────
// While farm accounts are being (re)started, the other scanners pause (user's choice) — they
// wait at farmPause() before their next check. Afterwards the main account (the one the news /
// Pokémon scanner uses, in your own Brave) is verified and re-logged in if needed. Farm
// accounts live in separate Brave profiles, so they never touch that main login anyway.
let _farmGate = null;
// Everybody still busy is waiting for a person to tick the robot check: that must not hold up the news
function farmWaitsForYou() { const s = [...farmClients.values()].map((c) => c.status); return s.includes('vink aan!') && !s.some((x) => x.endsWith('…')); }
async function farmPause() { while (_farmGate && !farmWaitsForYou()) await Promise.race([_farmGate.catch(() => {}), L.sleep(2000)]); }
// Is a scanner on that works in the main Brave? What was on last time (config) does not count: starting farm
// accounts used to link the main Brave for that, and then the weekly Pokémon scan began as well (user, 2027-01-01).
function mainWanted() { return ['news', 'scan', 'assets', 'pkscan'].some((k) => state[k].running || state[k].busy); }
// A new session: only what is started from now on may come back after a crash
function forgetRunning() {
  const was = ['newsRunning', 'scanRunning', 'assetsRunning', 'farmRunning'].filter((k) => config[k]);
  if (activeProfile && was.length) saveConfig(Object.fromEntries(was.map((k) => [k, false])));
}
async function withFarmGate(label, fn) {
  while (_farmGate) await _farmGate.catch(() => {});
  let release;
  _farmGate = new Promise((r) => { release = r; });
  L.log('farm', 'info', label + ' — andere scanners even gepauzeerd');
  try { return await fn(); }
  finally {
    const needMain = mainWanted();
    _farmGate = null; release();
    if (needMain) {
      try { await ensureReady({ needLogin: true, tag: 'login' }); L.log('farm', 'info', 'hoofdaccount gecontroleerd — andere scanners gaan verder'); }
      catch (e) { L.log('farm', 'warn', 'hoofdaccount controleren mislukt:', e.message.split('\n')[0]); }
    }
  }
}

const farmClients = new Map(); // lower(username) -> FarmClient
let _wayBusy = false;
const _poolBad = new Map(); // key of a line that did not work -> until when it is skipped
function poolSide() { return config.farmPoolSide || (/mini/i.test(activeProfile || '') ? 'onder' : 'boven'); }
// The proxy itself failed three times in a row: take another line. Never for Leet's robot check,
// that is not something to dodge with a new IP.
function poolSwap(c, msg) {
  if (c.failCount < 3 || !/^proxy(:| (antwoordt|niet bereikbaar|verbrak|weigert|gaf|te traag|zit in)|-IP)/.test(msg)) return;
  const a = (config.farmAccounts || []).find((x) => String(x.username).toLowerCase() === String(c.acc.username).toLowerCase());
  if (!a || a.proxy || !a.poolProxy || config.farmWay === 'vpn') return;
  const k = P.keyOf(a.poolProxy);
  _poolBad.set(k, Date.now() + 60 * 60000);
  const held = new Set((config.farmAccounts || []).map((x) => x.poolProxy));
  if (!config.farmProxyPool.some((l) => !held.has(l) && !_poolBad.has(P.keyOf(l)))) { _poolBad.delete(k); return; } // nothing better
  L.log('farm', 'warn', c.acc.username + ': proxy uit de lijst werkt niet — neemt een andere');
  farmSync();
}
// Measured speed per line, by hash so that no login ends up in the file. Good for a day: by then the
// provider has given the line another home connection.
const SPEED_FILE = path.join(L.STATE_DIR, 'proxy-snelheid.json'), SPEED_MS = 24 * 3600000;
let _speed = {};
try { _speed = JSON.parse(fs.readFileSync(SPEED_FILE, 'utf8')); } catch (e) { /* nothing measured yet */ }
const speedId = (line) => crypto.createHash('sha256').update(P.keyOf(line)).digest('hex').slice(0, 16);
function poolMbit(line) {
  if (!line) return null;
  try { const m = _speed[speedId(line)]; return m && Date.now() - m.at < SPEED_MS ? m.mbit : null; } catch (e) { return null; }
}
function poolSlow() { return new Set((config.farmProxyPool || []).filter((l) => { const m = poolMbit(l); return m !== null && m < P.MIN_MBIT; }).map(P.keyOf)); }
// Just before an account starts: is its line from the list fast enough? If not it takes the next one
// of this PC's half; when all are slow it goes with the fastest. Lines filled in by hand stay.
async function poolFast(c) {
  const stops = c.stops, name = String(c.acc.username).toLowerCase();
  const mine = () => (config.farmAccounts || []).find((a) => String(a.username).toLowerCase() === name);
  const give = (line) => { saveConfig({ farmAccounts: config.farmAccounts.map((a) => (String(a.username).toLowerCase() === name ? Object.assign({}, a, { poolProxy: line }) : a)) }); farmSync(); };
  const free = () => {
    const pool = config.farmProxyPool, keys = pool.map(P.keyOf), low = poolSide() === 'onder', held = new Set(config.farmAccounts.flatMap((a) => [a.proxy, a.poolProxy]).filter(Boolean).map(P.keyOf));
    return P.order(keys, low, poolSlow()).slice(0, P.ownHalf(pool.length, low)).filter((i) => !held.has(keys[i]) && !_poolBad.has(keys[i])).map((i) => pool[i]);
  };
  for (let i = 0; i < 6; i++) {
    const a = mine();
    if (!a || a.proxy || !a.poolProxy || config.farmWay === 'vpn') return;
    let mbit = poolMbit(a.poolProxy);
    if (mbit === null) {
      c.set('proxy meten…', 'is hij snel genoeg?');
      try { mbit = await P.measure(a.poolProxy); }
      catch (e) { mbit = await P.measure(a.poolProxy).catch(() => 0); } // a home line can miss one
      mbit = Math.round(mbit * 10) / 10;
      const now = Date.now();
      for (const k in _speed) if (now - _speed[k].at > SPEED_MS) delete _speed[k];
      // no answer at all: may be back in an hour
      _speed[speedId(a.poolProxy)] = { mbit, at: mbit ? now : now - SPEED_MS + 3600000 };
      try { fs.writeFileSync(SPEED_FILE, JSON.stringify(_speed)); } catch (e) { /* measured again next time */ }
      if (!farmLive(c) || c.stops !== stops) throw new Error('gestopt');
      if (mine()?.poolProxy !== a.poolProxy) continue; // changed meanwhile
    }
    if (mbit >= P.MIN_MBIT) return;
    const list = free(), next = list.find((l) => { const m = poolMbit(l); return m === null || m >= P.MIN_MBIT; });
    const nr = config.farmProxyPool.indexOf(a.poolProxy) + 1;
    if (next && i < 5) { L.log('farm', 'info', c.acc.username + ': proxy ' + nr + ' is traag (' + mbit + ' Mbit/s), neemt een andere'); give(next); continue; }
    const best = list.reduce((x, l) => ((poolMbit(l) || 0) > (poolMbit(x) || 0) ? l : x), a.poolProxy);
    L.log('farm', 'warn', c.acc.username + ': geen snelle proxy vrij, gaat verder met de snelste (' + (poolMbit(best) || 0) + ' Mbit/s)');
    if (best !== a.poolProxy) give(best);
    return;
  }
}
function farmSync() {
  if (_wayBusy) return; // the old browsers are still closing; 'farm/way' syncs when they are gone
  // Everything below a client looks at acc.proxy: on "vpn" it simply has none
  const pool = config.farmProxyPool || [], vpnOnly = config.farmWay === 'vpn';
  if (activeProfile && !vpnOnly && (pool.length || (config.farmAccounts || []).some((a) => a.poolProxy))) {
    const now = Date.now();
    for (const [k, t] of _poolBad) if (t < now) _poolBad.delete(k);
    const next = P.assign(config.farmAccounts || [], pool, poolSide() === 'onder', new Set(_poolBad.keys()), poolSlow());
    if (next.some((a, i) => a !== config.farmAccounts[i])) saveConfig({ farmAccounts: next });
  }
  const accs = (config.farmAccounts || []).map((a) => {
    const proxy = vpnOnly ? '' : a.proxy || a.poolProxy || '';
    return Object.assign({}, a, { proxy, noProxy: !vpnOnly && !proxy && pool.length > 0 });
  });
  const keep = new Set();
  accs.forEach((a, i) => {
    if (a.enabled === false) return; // switched off in the GUI: keep the data, no client
    const key = String(a.username).toLowerCase();
    keep.add(key);
    let c = farmClients.get(key);
    if (!c || c.slot !== i) {
      if (c) c.stop().catch(() => {});
      c = new F.FarmClient(a, i);
      c.onChange = farmPublish;
      c.onSein = (json) => { farmScout.receive(c, json); };
      farmClients.set(key, c);
    }
    c.acc = a;
  });
  for (const [k, c] of farmClients) if (!keep.has(k)) { c.stop().catch(() => {}); farmClients.delete(k); }
  farmPublish();
}
function farmPublish() {
  state.farm.extPath = F.findExtensionPath(config.farmExtensionPath);
  state.farm.vpnPath = F.findSurfsharkPath(config.farmSurfsharkPath);
  state.farm.clients = (config.farmAccounts || []).map((a) => {
    const c = farmClients.get(String(a.username).toLowerCase());
    const stars = c && typeof c.stars === 'number' ? c.stars : (typeof a.stars === 'number' ? a.stars : null);
    const vpnLive = c && c.vpnCc && c.status !== 'uit' && c.status !== 'fout';
    const tab = farmTab(a.username);
    return { username: a.username, enabled: a.enabled !== false, roomId: a.roomId || '', status: tab ? 'venster ' + tab : c ? c.status : 'uit', detail: tab ? 'jij bent hier ingelogd, de farm wacht' : c ? c.detail : '', since: c ? c.since : null, port: c ? c.port : null,
      proxyCc: c ? c.proxyCc : null, proxyMb: c && c.relay ? c.relay.paid / 1e6 : null,
      vpnCc: vpnLive ? c.vpnCc : null, vpnIp: vpnLive ? c.vpnIp || null : null,
      stars, starsGained: c && typeof c.stars === 'number' && typeof c.starsStart === 'number' ? c.stars - c.starsStart : null, starsLive: !!(c && typeof c.stars === 'number'),
      ltd: c && c.ltd ? c.ltd : null };
  });
  const known = state.farm.clients.filter((x) => typeof x.stars === 'number'); // also accounts that are off: last known count
  state.farm.totalStars = known.length ? known.reduce((t, x) => t + x.stars, 0) : null;
  pushState();
}
// forClient: the client this is for — "taken" then lists the countries the OTHER running farm
// accounts already use, so every profile ends up in a different country.
function farmVpn(forClient) {
  const taken = [];
  // A getter, so accounts starting at the same time see each other's choice (vpnTrying) live.
  const takenNow = () => {
    const taken = [];
    for (const c of farmClients.values()) {
      if (c === forClient || c.acc.proxy || c.status === 'uit' || c.status === 'fout') continue;
      for (const cc of [c.vpnCc, c.vpnTrying]) if (cc && !taken.includes(cc)) taken.push(cc);
    }
    // Other PCs (sub profiles of the same main profile, via scanner.databin.uk): their farm
    // accounts' countries are taken too, so no two accounts anywhere share a VPN IP.
    for (const cc of remote.vpnTakenElsewhere()) if (!taken.includes(cc)) taken.push(cc);
    return taken;
  };
  return {
    enabled: !!config.farmVpn && !(forClient && forClient.acc.proxy), // own proxy = no Surfshark
    path: F.findSurfsharkPath(config.farmSurfsharkPath),
    countries: String(config.farmVpnCountries || F.DEFAULT_VPN_ORDER).toUpperCase().split(/[^A-Z]+/).filter(Boolean),
    get taken() { return takenNow(); },
  };
}
// ── LTD Sniper per farm account ─────────────────────────────────────────────────────────────
// Every setting of extensions/exploits/ltd-sniper.js's own panel (its DEFAULTS, minus "on"),
// per farm account; "enabled" = takes part when the master switch is on. No test mode (user,
// 2026-11-02): the sniper always buys for real. Minimums match the sniper's panel inputs.
// Timings / limits / only-LTD / sound / watched category are fixed in the sniper itself (user, 2026-11-02).
const LTD_DEFAULTS = { enabled: true, priorities: [], buyRest: true, setFirst: false };
// Also settings of the sniper, but only sent once they are set here: until then what was chosen
// in the account's own window stays
const LTD_EXTRA = {
  first: (v) => (['VIP', 'Zeldzaams'].includes(v) ? v : ''), only: (v) => !!v, kijkt: (v) => !!v,
  pickMode: (v) => !!v, picks: (v) => (Array.isArray(v) ? v : []).filter((p) => p && p.k).slice(0, 200).map((p) => ({ k: String(p.k), title: String(p.title || p.k) })),
  preAt: (v) => (/^([01]?\d|2[0-3]):[0-5]\d$/.test(v) ? v : ''), preMin: (v) => Math.min(120, Math.max(1, Math.round(Number(v)) || 10)),
};
function ltdSettings(a) {
  const l = Object.assign({}, LTD_DEFAULTS, (a && a.ltd) || {});
  const out = { priorities: (Array.isArray(l.priorities) ? l.priorities : []).filter((p) => p && String(p.kw || '').trim())
    .map((p) => ({ level: Math.max(1, parseInt(p.level, 10) || 1), kw: String(p.kw).trim() })) };
  for (const [k, d] of Object.entries(LTD_DEFAULTS)) {
    if (k === 'priorities') continue;
    out[k] = typeof d === 'boolean' ? !!l[k] : (String(l[k] ?? '').trim() || d);
  }
  for (const k in LTD_EXTRA) if (l[k] !== undefined && l[k] !== null) out[k] = LTD_EXTRA[k](l[k]);
  return out;
}
function ltdWant(a) {
  const l = ltdSettings(a);
  // On a paid proxy the sniper doesn't fetch the whole 175 KB shop index every second
  const w = Object.assign({}, l, { on: !!config.farmLtdOn && l.enabled, testMode: false, zuinig: !!a.proxy, rol: farmScout.role({ acc: a }), deel: farmScout.part({ acc: a }) });
  delete w.enabled;
  return w;
}
// Pushes the wanted settings into the account's sniper when they differ (also after a reload,
// the sniper keeps them in its own localStorage) and keeps a short status for the GUI.
const farmScout = new Scout({
  key: (c) => String(c.acc.username).toLowerCase(),
  clients: () => (config.farmLtdOn ? [...farmClients.values()].sort((a, b) => a.slot - b.slot).filter((c) => c.status === 'afk' && c.page && !c.page.isClosed() && ltdSettings(c.acc).enabled) : []),
  apply: () => { farmLtdApplyAll().catch(() => {}); },
  log: (level, t) => L.log('farm', level, t),
  uplink: (m) => remote.sein(m),
  me: () => (remote.id ? remote.id() : ''),
});
// ── Proxy traffic used ──
let _usageAt = 0;
async function usageRefresh(now) {
  const u = state.farm.usage, h = V.flush();
  if (u.here !== h.bytes) { u.here = h.bytes; pushState(); }
  if (!config.farmDecodoKey) { u.all = u.at = u.error = null; pushState(); return; }
  if (!now && Date.now() - _usageAt < 5 * 60000) return;
  _usageAt = Date.now();
  const key = config.farmDecodoKey;
  try { const n = await V.decodoUsed(key, config.farmGbFrom); if (key !== config.farmDecodoKey) return; Object.assign(u, { all: n, at: Date.now(), error: null }); }
  catch (e) { u.error = e.message; }
  pushState();
}
if (!process.argv.includes('--no-autoconnect')) setInterval(() => usageRefresh().catch(() => {}), 20000).unref();
setInterval(() => farmScout.tick(), 5000).unref();
const farmRotor = new Rotor({
  key: (c) => String(c.acc.username).toLowerCase(),
  clients: () => [...farmClients.values()].filter((c) => c.status === 'afk' && c.rotates && c.page && !c.page.isClosed()),
  opts: () => ({ on: !!config.farmRotate, minutes: Math.min(60, Math.max(3, Number(config.farmRotateMin) || 10)), per: Math.min(10, Math.max(1, Math.floor(Number(config.farmPerRoom)) || 3)),
    skip: (String(config.farmRotateSkip || '').match(/\d+/g) || []).map(Number) }),
  log: (level, t) => L.log('farm', level, t),
});
setInterval(() => farmRotor.tick().catch(() => {}), 5000).unref();
async function farmLtdSync(c) {
  if (!c.page || c.page.isClosed() || c.status === 'uit' || c.status === 'fout') { c.ltd = null; return; }
  const want = ltdWant(c.acc);
  let st = await c.ltdGet();
  if (!st) { c.ltd = { missing: true }; return; }
  for (const k of ['deel', ...Object.keys(LTD_EXTRA)]) if (!(k in st.cfg)) delete want[k]; // older extension
  // priorities are compared on level + first keyword: the sniper expands known kinds itself
  const norm = (p) => (p || []).map((x) => x.level + ':' + String(x.kw).split(',')[0].trim().toLowerCase()).join('|');
  const ids = (p) => (p || []).map((x) => x.k).join('|');
  const differs = Object.keys(want).some((k) => (k === 'picks' ? ids(want[k]) !== ids(st.cfg[k]) : k === 'priorities' ? norm(want[k]) !== norm(st.cfg[k]) : want[k] !== st.cfg[k]));
  if (differs) {
    st = (await c.ltdSet(want)) || st;
    if (want.on !== c._ltdOnLogged) {
      c._ltdOnLogged = want.on;
      L.log('farm', 'info', c.acc.username + ': LTD Sniper ' + (want.on ? 'aan' : 'uit'));
    }
  }
  c.ltd = { on: !!st.cfg.on, rol: st.cfg.rol || '', deel: st.cfg.deel || '', wacht: !!st.wacht, running: !!st.running, baseline: !!st.baseline, pages: (st.pages || []).length,
    extra: Object.fromEntries(Object.keys(LTD_EXTRA).map((k) => [k, st.cfg[k]])), lastIndexMs: st.lastIndexMs, voorkoop: st.voorkoop || 0, log: (st.log || []).slice(0, 8) };
  // A buy / sold-out line in the sniper log is worth a line in the farm log too (once each).
  for (const l of (st.log || []).slice().reverse()) {
    if (!/buy|ok|err|test/.test(l.cls || '') || /^(Aan|Uit)/.test(l.msg)) continue;
    const id = l.t + l.msg;
    if ((c._ltdSeen || (c._ltdSeen = new Set())).has(id)) continue;
    c._ltdSeen.add(id);
    if (c._ltdSeenInit) L.log('farm', 'info', c.acc.username + ' LTD: ' + l.msg);
  }
  c._ltdSeenInit = true;
}
async function farmLtdApplyAll() {
  for (const c of farmClients.values()) await farmLtdSync(c).catch(() => {});
  farmPublish();
}
// Stars: read from each client's purse on every check; a change is logged with the new total,
// and the last value is saved per account so the total survives a restart.
function farmTrackStars(c, s) {
  const before = c.stars;
  const diff = c.noteStars(s);
  if (typeof c.stars !== 'number') return;
  const acc = (config.farmAccounts || []).find((a) => String(a.username).toLowerCase() === String(c.acc.username).toLowerCase());
  if (before === null || diff !== 0) {
    farmPublish();
    const tot = state.farm.totalStars;
    if (diff) L.log('farm', 'info', c.acc.username + ': ' + c.stars + ' sterren (' + (diff > 0 ? '+' : '') + diff + ')' + (tot !== null ? ' — totaal ' + tot : ''));
    else L.log('farm', 'info', c.acc.username + ': ' + c.stars + ' sterren');
  }
  if (acc && acc.stars !== c.stars) {
    const accs = config.farmAccounts.map((a) => (a === acc ? Object.assign({}, a, { stars: c.stars }) : a));
    saveConfig({ farmAccounts: accs });
  }
}

// Errors are retried automatically: after 1, 2, 4, 8 min, then every 10 min.
function farmRetryDelay(c) { return Math.min(10, Math.pow(2, Math.max(0, (c.failCount || 1) - 1))) * 60000; }

function farmProxy(forClient) {
  return {
    countries: String(config.farmProxyCountries || '').toUpperCase().split(/[^A-Z]+/).filter(Boolean),
    // A getter: accounts that start at the same time see each other's IP
    get usedIps() { return [...farmClients.values()].filter((c) => c !== forClient && c.status !== 'uit' && c.status !== 'fout').map((c) => c.proxyIp || c.vpnIp).filter(Boolean); },
  };
}
function farmOpts(c) {
  return {
    vpn: farmVpn(c),
    proxy: farmProxy(c),
    extPath: F.findExtensionPath(config.farmExtensionPath),
    rightsId: config.farmRightsId,
    rotate: !!config.farmRotate,
    layout: config.farmLayout,
    onRoom: (roomId) => {
      const accs = (config.farmAccounts || []).map((a) => (String(a.username).toLowerCase() === String(c.acc.username).toLowerCase() ? Object.assign({}, a, { roomId }) : a));
      saveConfig({ farmAccounts: accs }); farmSync();
    },
  };
}
// Accounts can be switched on/off while the farm runs (user, 2026-11-02). A client switched off
// is removed from farmClients, but a start/check run that already holds it in its list must
// then leave it alone — otherwise it would start (or "repair") a Brave for a disabled account.
// The same goes for an account you play yourself in a blank proxy window.
function farmLive(c) { return farmClients.get(String(c.acc.username).toLowerCase()) === c && !farmTab(c.acc.username); }
// ── An account that is logged in in a blank proxy window (tabs.js) ──
// Two windows with one player throw each other out, so the farm lets go of it until you are done there.
function farmTab(name) { const k = String(name).toLowerCase(); const t = (state.tabs || []).find((x) => x.open && x.account && x.account.toLowerCase() === k); return t ? t.nr : 0; }
const _inTab = new Map(); // name -> start it again afterwards?
function farmTabsChanged() {
  for (const [key, c] of farmClients) {
    const nr = farmTab(key);
    if (nr && !_inTab.has(key)) {
      _inTab.set(key, !!c._manual && !c.paused && c.status !== 'uit');
      L.log('farm', 'info', c.acc.username + ': jij bent ingelogd in venster ' + nr + ' — de farm laat dit account los');
      c.stop().catch(() => {}).then(farmPublish);
    } else if (!nr && _inTab.has(key)) {
      const again = _inTab.get(key) && !c.paused;
      _inTab.delete(key);
      L.log('farm', 'info', c.acc.username + ': venster is vrij' + (again || (state.farm.running && !c.paused) ? ' — de farm neemt het weer over' : ''));
      if (state.farm.running) { if (!c.paused) farmStartAll().catch(() => {}); }
      else if (again) withFarmGate(c.acc.username + ' opstarten', () => farmStartOne(c)).catch(() => {});
    }
  }
  farmPublish();
}
// A start that hangs must not keep the rest waiting for ever
async function farmTimed(c, fn) {
  let late = false;
  const t = setTimeout(() => { late = true; c.stop().catch(() => {}); }, 12 * 60000);
  try { return await fn(); }
  catch (e) { if (late) { const x = new Error('opstarten duurde langer dan 12 minuten'); x.late = true; throw x; } throw e; }
  finally { clearTimeout(t); }
}
// The error of a start that somebody stopped (Stop button): not a fault, no retry
function farmWasStopped(c, stops, e) {
  if (e.late || c.stops === stops) return false;
  c.set('uit', '');
  return true;
}
async function farmStartOne(c) {
  if (!farmLive(c)) return;
  const stops = c.stops;
  // Setup checks live INSIDE the try: thrown before it, they used to end the whole start run
  // silently (seen on the mini PC: only "opstarten" in the log, then nothing).
  try {
    if (!F.findExtensionPath(config.farmExtensionPath)) throw new Error('Gheloo-extensie niet gevonden op deze pc — vul onder Instellingen de map in (de map met manifest.json)');
    if (config.farmVpn && !c.acc.proxy && !F.findSurfsharkPath(config.farmSurfsharkPath)) throw new Error('Surfshark-extensie niet gevonden in Brave op deze pc — installeer/log in in Brave, of zet VPN uit');
    await poolFast(c);
    await farmTimed(c, () => c.start(farmOpts(c)));
    if (!farmLive(c)) { await c.stop(); L.log('farm', 'info', c.acc.username + ': uitgezet tijdens het opstarten — gestopt'); return; }
    c.failCount = 0; L.log('farm', 'info', c.acc.username + ': AFK ' + (c.rotates ? '— wisselt van kamer' : 'in kamer ' + c.acc.roomId)); farmTrackStars(c, await c.hotelState());
    await farmLtdSync(c).catch(() => {}); farmPublish(); }
  catch (e) {
    if (!farmLive(c)) { await c.stop().catch(() => {}); L.log('farm', 'info', c.acc.username + ': uitgezet tijdens het opstarten — gestopt'); return; }
    if (farmWasStopped(c, stops, e)) { L.log('farm', 'info', c.acc.username + ': gestopt tijdens het opstarten'); return; }
    c.failCount = (c.failCount || 0) + 1; c.lastFail = Date.now();
    const wait = farmRetryDelay(c);
    c.set('fout', e.message.split('\n')[0] + ' — opnieuw over ' + Math.round(wait / 60000) + ' min');
    poolSwap(c, e.message);
    L.log('farm', 'error', c.acc.username + ':', e.message.split('\n')[0], '— opnieuw proberen over', Math.round(wait / 60000), 'min');
  }
}
async function farmStartAll() {
  // Busy (another start/repair run): remember it, that run starts us again when it's done —
  // so an account switched on mid-startup isn't left waiting for the next check.
  if (state.farm.busy) { _farmStartPending = true; return; }
  _farmStartPending = false;
  farmSync();
  const todo = [...farmClients.values()].filter((c) => c.status !== 'afk' && !c.paused && farmLive(c)).sort((a, b) => a.slot - b.slot);
  if (!todo.length) return;
  state.farm.busy = true; pushState();
  try {
    await withFarmGate('farm-accounts opstarten (' + todo.length + ', ' + farmParallelLabel() + ')', async () => {
      await farmPool(todo.filter((c) => farmLive(c)), (c) => (c.paused ? null : farmStartOne(c)), (c) => !state.farm.running && !c._manual);
    });
  } finally { state.farm.busy = false; pushState(); farmRunPending(); }
}
let _farmStartPending = false;

// ── Starting several farm accounts at once (user, 2026-11-02) ──────────────────────────────
// Every account has its own Brave profile, so they can log in side by side. How many at once:
// farmParallel (fixed), or automatic: up to cores/4 (max 6), and a next one only starts while
// the CPU is below 80 % and at least 1.5 GB RAM is free (a farm Brave needs ~0.5 GB). GPU load
// isn't measured — Windows has no cheap way to read it from Node.
const FARM_AUTO_MAX = Math.max(1, Math.min(6, Math.floor(os.cpus().length / 4)));
function farmParallelMax() { return Number(config.farmParallel) > 0 ? Math.min(10, Math.floor(config.farmParallel)) : FARM_AUTO_MAX; }
function farmParallelLabel() { const n = farmParallelMax(); return n === 1 ? 'één per één' : 'tot ' + n + ' tegelijk' + (Number(config.farmParallel) > 0 ? '' : ' (automatisch)'); }
function cpuTimes() { return os.cpus().reduce((t, c) => { const v = c.times; t.idle += v.idle; t.all += v.user + v.nice + v.sys + v.idle + v.irq; return t; }, { idle: 0, all: 0 }); }
async function cpuBusy(ms = 1000) {
  const a = cpuTimes(); await L.sleep(ms); const b = cpuTimes();
  return b.all > a.all ? 1 - (b.idle - a.idle) / (b.all - a.all) : 0;
}
async function farmHasRoom(running) {
  if (running >= farmParallelMax()) return false;
  if (running === 0) return true;               // always at least one
  if (Number(config.farmParallel) > 0) return true; // fixed number: no resource check
  const cpu = await cpuBusy(), free = os.freemem() / 2 ** 30;
  if (cpu < 0.8 && free > 1.5) return true;
  state.farm.poolNote = 'wacht op ruimte (CPU ' + Math.round(cpu * 100) + '%, ' + free.toFixed(1) + ' GB vrij)'; pushState();
  return false;
}
// Runs fn(c) for every client, several at once; stop(c) = true ends the run before c.
async function farmPool(list, fn, stop) {
  const running = new Set();
  for (const c of list) {
    if (stop && stop(c)) break;
    while (!(await farmHasRoom(running.size))) {
      if (running.size) await Promise.race(running); else break;
      if (!running.size) break;
      await L.sleep(2000);
    }
    state.farm.poolNote = null;
    const p = Promise.resolve().then(() => fn(c)).catch(() => {}).finally(() => { running.delete(p); pushState(); });
    running.add(p);
    if (running.size > 1) L.log('farm', 'info', c.acc.username + ': tegelijk met ' + (running.size - 1) + ' andere');
    await L.sleep(4000); // stagger: Brave + Surfshark start smoother a few seconds apart
  }
  await Promise.all(running);
  state.farm.poolNote = null;
}
function farmRunPending() {
  if (_farmStartPending && state.farm.running) setTimeout(() => farmStartAll().catch((e) => L.log('farm', 'error', 'opstarten onderbroken:', e.message.split('\n')[0])), 0);
}
const farmWaker = makeWaker();
let _farmGen = 0; // Stop + Start while a run is still busy: the old loop must end, not go on next to the new one
async function farmLoop() {
  const gen = ++_farmGen;
  try { await farmStartAll(); } catch (e) { L.log('farm', 'error', 'opstarten onderbroken:', e.message.split('\n')[0]); }
  while (state.farm.running && gen === _farmGen) {
    state.farm.nextCheck = Date.now() + config.farmCheckSec * 1000; pushState();
    await farmWaker.sleep(config.farmCheckSec * 1000);
    if (!state.farm.running || gen !== _farmGen) break;
    state.farm.nextCheck = null;
    // Quick look first; only pause the other scanners when something actually needs fixing.
    const sick = [];
    for (const c of [...farmClients.values()].sort((a, b) => a.slot - b.slot)) {
      if (!farmLive(c) || c.paused) continue;
      if (c.status === 'fout') {
        if (Date.now() - (c.lastFail || 0) >= farmRetryDelay(c)) { L.log('farm', 'info', c.acc.username + ': opnieuw proberen (poging ' + ((c.failCount || 0) + 1) + ')'); sick.push(c); }
        continue;
      }
      const s = await c.hotelState();
      if (!farmLive(c) || c.paused) continue;   // switched off while we looked
      if (s && s.ws) await c.tidyTabs();
      farmTrackStars(c, s);
      if (s && s.ws) await farmLtdSync(c).catch(() => {});
      await c.ensurePingOn(s);
      const frozenMs = c.noteFrozen(s);
      if (c.rotates) { /* the detail shows the room it is in */ }
      else if (frozenMs && c.status === 'afk') c.set('afk', 'in kamer ' + c.acc.roomId + ' · ping bevroren sinds ' + Math.round(frozenMs / 1000) + 's');
      else if (!frozenMs && c.status === 'afk' && /bevroren/.test(c.detail)) c.set('afk', 'in kamer ' + c.acc.roomId);
      const ok = s && s.ws && s.self && c.rotates === !!config.farmRotate
        && (c.rotates ? s.rust : (c.acc.roomId && String(s.room) === String(c.acc.roomId))) && c.browser && c.browser.isConnected()
        && frozenMs < F.FROZEN_LIMIT_MS;
      // VPN dropped but the hotel connection is fine (ping not frozen): only reconnect Surfshark —
      // no re-login, no pausing the other scanners (user, 2026-11-02). Should the reconnect break
      // the connection after all, the next check sees that (frozen / no ws) and restarts then.
      if (ok && (c.acc.proxy || c.relayFor)) {
        // Another proxy filled in, or this one moved to a wrong country: stop now, never play on
        try {
          if (c.relayFor !== String(c.acc.proxy || '').trim()) throw new Error('proxy gewijzigd — opnieuw starten');
          await c.checkProxy(farmProxy(c));
        } catch (e) {
          L.log('farm', 'warn', c.acc.username + ': ' + e.message.split('\n')[0]);
          await c.stop().catch(() => {});
          sick.push(c); continue;
        }
      }
      if (ok && config.farmVpn && !c.acc.proxy) {
        const vpn = farmVpn(c);
        const v = await c.vpnOk(vpn);
        if (!v.ok && (v.sameAsHome || !v.cc)) {
          L.log('farm', 'warn', c.acc.username + ': VPN weggevallen (eigen IP), verbinding nog goed — alleen VPN opnieuw verbinden');
          try { await c.ensureVpn(vpn); c.set('afk', 'in kamer ' + c.acc.roomId); }
          catch (e) { L.log('farm', 'warn', c.acc.username + ': VPN herverbinden mislukt:', e.message.split('\n')[0], '— volgende controle opnieuw'); }
        }
      }
      if (!ok) sick.push(c);
    }
    if (sick.length) {
      state.farm.busy = true; pushState();
      try {
        await withFarmGate('farm-account(s) herstellen: ' + sick.map((c) => c.acc.username).join(', '), async () => {
          await farmPool(sick, async (c) => {
            if (!farmLive(c) || c.paused) return;
            if (c.status === 'fout') { await farmStartOne(c); return; }
            const stops = c.stops;
            try { await farmTimed(c, () => c.check(farmOpts(c))); c.failCount = 0; if (!farmLive(c)) await c.stop(); }
            catch (e) {
              if (!farmLive(c)) { await c.stop().catch(() => {}); return; }
              if (farmWasStopped(c, stops, e)) return;
              c.failCount = (c.failCount || 0) + 1; c.lastFail = Date.now();
              c.set('fout', e.message.split('\n')[0] + ' — opnieuw over ' + Math.round(farmRetryDelay(c) / 60000) + ' min');
              L.log('farm', 'error', c.acc.username + ':', e.message.split('\n')[0]);
            }
          }, () => !state.farm.running);
        });
      } finally { state.farm.busy = false; pushState(); farmRunPending(); }
    }
  }
  if (gen === _farmGen) { state.farm.nextCheck = null; pushState(); }
}
// Accounts started with their own Start button while the farm itself is off: nobody looked after them, so a closed
// window stayed "afk" for ever (user, 2027-01-01). Only mends what was started; a window you closed stays closed.
let _watching = false;
async function farmWatchManual() {
  if (_watching || state.farm.running || state.farm.busy || _shuttingDown) return;
  _watching = true;
  try {
    for (const c of farmClients.values()) {
      const mine = () => farmLive(c) && c._manual && !c.paused && c.status === 'afk' && !state.farm.running;
      if (!mine()) continue;
      const stops = c.stops;
      if (!(await c.alive())) {
        if (!mine() || c.stops !== stops) continue;
        await c.stop().catch(() => {});
        c.set('fout', 'het venster is gesloten — klik Start om het opnieuw te openen');
        L.log('farm', 'warn', c.acc.username + ': venster is gesloten — niet meer online');
        continue;
      }
      const s = await c.hotelState();
      if (!mine() || c.stops !== stops) continue;
      farmTrackStars(c, s);
      const ok = s && s.ws && s.self && c.rotates === !!config.farmRotate && (c.rotates ? s.rust : c.acc.roomId && String(s.room) === String(c.acc.roomId));
      c._off = ok ? 0 : (c._off || 0) + 1;
      if (ok) { await farmLtdSync(c).catch(() => {}); continue; }
      if (c._off < 2) continue; // one odd moment is no reason to start over
      c._off = 0;
      try { await farmTimed(c, () => c.check(farmOpts(c))); await farmLtdSync(c).catch(() => {}); }
      catch (e) {
        if (farmWasStopped(c, stops, e) || !farmLive(c)) continue;
        c.set('fout', e.message.split('\n')[0] + ' — klik Start');
        L.log('farm', 'error', c.acc.username + ':', e.message.split('\n')[0]);
      }
    }
    farmPublish();
  } finally { _watching = false; }
}
if (!process.argv.includes('--no-autoconnect')) setInterval(() => farmWatchManual().catch(() => {}), 20000).unref();
function startFarm() { if (!state.farm.running) { for (const c of farmClients.values()) c.paused = false; state.farm.running = true; pushState(); farmLoop(); } }
async function stopFarmAll() {
  state.farm.running = false; farmWaker.wake();
  await Promise.all([...farmClients.values()].map((c) => c.stop().catch(() => {})));
  farmPublish();
}

// ── Shutdown: closing the GUI stops everything this scanner started ─────────────────────────
// Stops the loops and pending submissions, closes every tab the scanner opened (your own Brave
// and your own tabs stay open), closes the separate profile browser in 'own' mode, then exits.
let hadClient = false, _closeTimer = null, _shuttingDown = false, _holdShutdownUntil = 0;
async function shutdown(reason) {
  if (_shuttingDown) return;
  _shuttingDown = true;
  server.close(); // free the port at once: the scanner may be opened again while farm Braves still close
  L.log('gui', 'info', 'afsluiten (' + reason + ')');
  state.news.running = false; state.scan.running = false; _scanStop = true;
  newsWaker.wake(); scanWaker.wake();
  for (const t of pendingTimers.values()) clearTimeout(t);
  pendingTimers.clear();
  const force = setTimeout(() => process.exit(0), 25000); // farm Braves get time to save; never hang on a stuck browser call
  try {
    state.farm.running = false; farmWaker.wake();
    await Promise.all([...ourPages].map((p) => p.close().catch(() => {})).concat([...farmClients.values()].map((c) => c.stop().catch(() => {})), [proxyTabs.stopAll()]));
    if (config.browserMode === 'own' && context) await context.close().catch(() => {});
  } finally {
    clearTimeout(force);
    V.flush();
    process.exit(0);
  }
}
process.on('SIGINT', () => shutdown('Ctrl+C'));
// Never die on a stray error (a closed tab mid-call, a network hiccup in a callback, ...) —
// log it and keep running. A real hard crash is caught by run-gui.cmd, which restarts us.
process.on('uncaughtException', (e) => L.log('gui', 'error', 'onverwachte fout (scanner draait door):', ((e && e.stack) || String(e)).split('\n').slice(0, 2).join(' | ')));
process.on('unhandledRejection', (e) => L.log('gui', 'error', 'onverwachte fout (scanner draait door):', (e && e.message) || String(e)));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, '127.0.0.1', () => {
  L.log('gui', 'info', 'GUI op', GUI_URL, '| Discord:', L.discordConfigured() ? 'ingesteld' : 'NIET ingesteld (.env)');
  if (!process.argv.includes('--no-window') && !process.argv.includes('--restarted')) openGuiWindow();
  if (process.argv.includes('--no-autoconnect')) return; // test instance: no browser, no resume
  // Opening the scanner never starts Brave by itself (user's choice): only a button does.
  // Not even attaching happens here (attaching opens the scanner's own tab in your Brave) — the
  // first action that needs Brave connects it. What was running last time is resumed
  // automatically only after a crash restart (run-gui.cmd passes --restarted).
  farmSync();
  remote.sync();
  const wasOn = [config.newsRunning && 'nieuws-watcher', config.scanRunning && 'ruilwaarde-scan', config.assetsRunning && 'furni/badge-scan', config.farmRunning && 'sterren farm'].filter(Boolean);
  if (process.argv.includes('--restarted')) {
    if (wasOn.length) L.log('gui', 'info', 'na herstart hervatten:', wasOn.join(' + '));
    if (config.newsRunning) startNews();
    if (config.scanRunning) startScan();
    if (config.assetsRunning) startAssets();
    if (config.farmRunning) setTimeout(startFarm, 5000);
  } else if (wasOn.length) {
    L.log('gui', 'info', 'vorige keer stonden aan: ' + wasOn.join(' + ') + ' — klik Start om te hervatten');
    forgetRunning();
  }
  if (config.pkscanAuto && activeProfile) setTimeout(() => runPokemonScan(false), 60000); // due one? only runs if Brave is already linked
  // After an automatic restart (run-gui.cmd passes --restarted) the old window reconnects by
  // itself; only open a new one if nothing has connected after a while.
  if (process.argv.includes('--restarted')) setTimeout(() => { if (!hadClient) openGuiWindow(); }, 15000);
});

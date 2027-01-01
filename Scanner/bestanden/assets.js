// Furni + badge image scanner: finds furni/badges leet.city added since the last run, downloads
// only those, and uploads them to furnis.databin.uk/assets/ on the VM.
//
// Furni: every furni lives in a .nitro bundle at
//   images.leet.city/leet-asset-bundles/libraries/furniture_new2/<libname>.nitro
// (libname = classname without its "*N" colour suffix). A .nitro is a tiny archive —
// uint16 file count, then per file: uint16 name length + utf8 name + uint32 size + zlib data —
// holding <libname>.png (spritesheet) and <libname>.json (frames, offsets, layers). Same
// format Hab-Track's search.js/nitro2png read. Cloudflare answers 403 to anything but a real
// browser there, so the download, unpack and render all happen inside the scanner's own tab;
// only the finished PNG comes back to Node.
//
// Badges: names come from the client's ExternalTexts (badge_name_<CODE>), images from
// images.leet.city/c_images/album1584/<CODE>.gif — that host serves GIFs to plain Node fetch.
//
// Upload: tar | ssh into /var/www/furnis/assets (plain file_server on furnis.databin.uk).
// Uses Git's ssh — Windows' own OpenSSH refuses the key file's (OneDrive) permissions.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as L from './lib.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const STATE_FILE = path.join(HERE, 'assets-state.json');
const PENDING_DIR = path.join(HERE, 'assets-pending');
// Downloaded-but-not-yet-uploaded items, rewritten after every item. An interrupted run (error,
// crash, scanner closed) leaves PENDING_DIR + this manifest behind, and the next run uploads
// them first instead of starting over (user, 2026-11-02: "moet telkens weer van 0 beginnen").
const MANIFEST = path.join(PENDING_DIR, 'manifest.json');
function saveManifest(batch) {
  try { fs.mkdirSync(PENDING_DIR, { recursive: true }); fs.writeFileSync(MANIFEST, JSON.stringify(batch)); } catch (e) { /* best effort */ }
}
function loadManifest() {
  try { const b = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); return Array.isArray(b) ? b : []; } catch (e) { return []; }
}
const GAMEDATA = 'https://images.leet.city/leet-asset-bundles/gamedata';
const FURNIDATA_URL = GAMEDATA + '/leet_furni.json';
// leet_texts.json confirmed live (2026-11-01); the others are the usual Nitro names, as fallback.
const TEXTS_CANDIDATES = [GAMEDATA + '/leet_texts.json', GAMEDATA + '/ExternalTexts.json', GAMEDATA + '/external_texts.json'];
const NITRO_BASE = 'https://images.leet.city/leet-asset-bundles/libraries/furniture_new2/';
const BADGE_BASE = 'https://images.leet.city/c_images/album1584/';
const REMOTE_DIR = '/var/www/furnis/assets';
const PUBLIC_ASSETS = 'https://furnis.databin.uk/assets/'; // REMOTE_DIR as served by the site
const UPLOAD_BATCH = 50;           // files per tar|ssh upload (small, so an interrupted run loses little)
const FURNI_PARALLEL = 3;          // .nitro downloads in flight at once (in the browser tab)
const FURNI_DELAY_MS = 150;        // pause between rounds, so Cloudflare doesn't start blocking
const BADGE_DELAY_MS = 50;
const RETRY_MISSING_MS = 7 * 86400000; // a 404 gets one more try after a week

export const SSH_DEFAULTS = {
  sshPath: 'C:\\Program Files\\Git\\usr\\bin\\ssh.exe',
  sshKey: path.join(process.env.USERPROFILE || '', 'OneDrive', 'Documenten', 'databin.key'),
  sshHost: 'ubuntu@141.148.230.254',
};

// state: { furni: { lib: { s: 'ok'|'missing'|'skip', t, id, name } }, badges: { code: { s, t, name, desc } }, baselined }
// Only NEW furni/badges are downloaded, always (user, 2026-11-02): the first run only takes a
// snapshot — everything that exists then is marked 'skip' (never downloaded), baselined = time.
export function loadState() {
  try { const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); return { furni: s.furni || {}, badges: s.badges || {}, baselined: s.baselined || 0 }; }
  catch (e) { return { furni: {}, badges: {}, baselined: 0 }; }
}
function saveState(st) { fs.writeFileSync(STATE_FILE, JSON.stringify(st)); }
export function stateCounts(st = loadState()) {
  const count = (o) => Object.values(o).reduce((m, v) => { m[v.s] = (m[v.s] || 0) + 1; return m; }, {});
  return { furni: count(st.furni), badges: count(st.badges) };
}

const safeName = (s) => /^[A-Za-z0-9_.\-]+$/.test(s);

// ── Lists ───────────────────────────────────────────────────────────────────────────────────
// The unique ?v= is needed: 'no-store' only skips the browser cache, while Cloudflare kept serving a
// week-old leet_furni.json on the bare URL (2026-12-25), so new furni were never seen.
async function fetchJsonViaPage(page, url) {
  return page.evaluate(async (u) => {
    const r = await fetch(u, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }, url + '?v=' + Date.now());
}

export async function listFurni(page) {
  const data = await fetchJsonViaPage(page, FURNIDATA_URL);
  const all = [...((data.roomitemtypes || {}).furnitype || []), ...((data.wallitemtypes || {}).furnitype || [])];
  const libs = new Map(); // libname -> { id, name } (lowest type id = the base variant)
  for (const f of all) {
    if (!f.classname || /^avatar_effect/i.test(f.classname)) continue; // effect carriers, not furni
    const lib = String(f.classname).split('*')[0];
    const prev = libs.get(lib);
    if (!prev || f.id < prev.id) libs.set(lib, { id: f.id, name: f.name || lib });
  }
  return libs;
}

export async function listBadges(page) {
  let texts = null, used = null;
  for (const u of TEXTS_CANDIDATES) {
    try { texts = await fetchJsonViaPage(page, u); used = u; break; } catch (e) { /* next candidate */ }
  }
  if (!texts) throw new Error('ExternalTexts niet gevonden (geprobeerd: ' + TEXTS_CANDIDATES.map((u) => u.split('/').pop()).join(', ') + ')');
  const badges = new Map();
  for (const [k, v] of Object.entries(texts)) {
    const m = /^badge_name_(.+)$/.exec(k);
    if (m) badges.set(m[1], { name: v, desc: texts['badge_desc_' + m[1]] || '' });
  }
  L.log('assets', 'info', 'badges uit', used.split('/').pop() + ':', badges.size);
  return badges;
}

// ── Furni: download + unpack + render, all inside the leet.city tab ──────────────────────────
// Renders the 64px view facing direction 2 (the catalogue angle), base colour, no shadow:
// each layer a, b, c… is the asset <name>_64_<letter>_<dir>_0, positioned at -x/-y (mirrored
// assets at x-width), stacked by the visualization's z, with ink ADD -> 'lighter'. If no
// layer resolves, the raw spritesheet comes back instead so there is always an image.
export async function renderFurniBatch(page, libs) {
  return page.evaluate(async ({ libs, base }) => {
    const inflate = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    const toB64 = async (blob) => { const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };

    async function one(lib) {
      let res;
      try { res = await fetch(base + lib + '.nitro', { cache: 'no-store' }); } catch (e) { return { lib, s: 'err', error: e.message }; }
      if (res.status === 404) return { lib, s: 'missing' };
      if (!res.ok) return { lib, s: 'err', error: 'HTTP ' + res.status };
      const buf = await res.arrayBuffer();
      rawNitro.set(lib, buf);
      const v = new DataView(buf);
      const files = {};
      try {
        let o = 0;
        const n = v.getUint16(o); o += 2;
        for (let i = 0; i < n; i++) {
          const nl = v.getUint16(o); o += 2;
          const name = new TextDecoder().decode(new Uint8Array(buf, o, nl)); o += nl;
          const size = v.getUint32(o); o += 4;
          files[name] = await inflate(new Uint8Array(buf, o, size)); o += size;
        }
      } catch (e) { return { lib, s: 'err', error: 'geen geldige .nitro (' + e.message + ')' }; }
      const pngKey = Object.keys(files).find((k) => k.endsWith('.png'));
      const jsonKey = Object.keys(files).find((k) => k.endsWith('.json'));
      if (!pngKey) return { lib, s: 'err', error: 'geen png in .nitro' };
      const sheetBlob = new Blob([files[pngKey]], { type: 'image/png' });
      if (!jsonKey) return { lib, s: 'ok', sheetOnly: true, png: await toB64(sheetBlob) };

      try {
        const data = JSON.parse(new TextDecoder().decode(files[jsonKey]));
        const sheet = await createImageBitmap(sheetBlob);
        const frames = (data.spritesheet && data.spritesheet.frames) || {};
        const assets = data.assets || {};
        const name = data.name || lib;
        const vizs = data.visualizations || [];
        const viz = vizs.find((z) => z.size === 64) || vizs[0];
        const size = viz ? viz.size : 64;
        // Directions this furni has: from the visualization, else from the asset names (any layer).
        const dirs = new Set(viz && viz.directions ? Object.keys(viz.directions).map(Number) : []);
        if (!dirs.size) {
          const re = new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '_' + size + '_[a-z]_(\\d)_0$');
          Object.keys(assets).forEach((k) => { const m = re.exec(k); if (m) dirs.add(+m[1]); });
        }
        const dir = [2, 4, 0, 6, 1, 3, 5, 7].find((d) => dirs.has(d)) ?? 0;
        // Leet's FurniExtractor names frames "<name>_<asset>[.png]"; plain "<asset>" is the Nitro default.
        const frameOf = (src) => { const f = frames[name + '_' + src + '.png'] || frames[name + '_' + src] || frames[src + '.png'] || frames[src]; return f && f.frame; };
        // Base colour: palette 0 if the furni has one (the "*0"/default variant), else the lowest.
        const colorSets = (viz && viz.colors) || {};
        const colorKey = '0' in colorSets ? '0' : Object.keys(colorSets).sort((p, q) => p - q)[0];
        const colorLayers = (colorKey != null && colorSets[colorKey].layers) || {};
        const layerCount = (viz && viz.layerCount) || 1;
        const parts = [];
        for (let i = 0; i < layerCount; i++) {
          const assetName = name + '_' + size + '_' + String.fromCharCode(97 + i) + '_' + dir + '_0';
          const a = assets[assetName];
          if (!a) continue;
          const fr = frameOf(a.source || assetName);
          if (!fr) continue;
          const lay = Object.assign({}, viz && viz.layers && viz.layers[i], viz && viz.directions && viz.directions[dir] && viz.directions[dir].layers && viz.directions[dir].layers[i]);
          const x = a.flipH ? (a.x || 0) - fr.w : -(a.x || 0);
          const color = colorLayers[i] && colorLayers[i].color;
          parts.push({ fr, x, y: -(a.y || 0), flip: !!a.flipH, z: lay.z || 0, i, add: lay.ink === 'ADD', alpha: lay.alpha != null ? lay.alpha / 255 : 1, color });
        }
        if (!parts.length) return { lib, s: 'ok', sheetOnly: true, png: await toB64(sheetBlob) };
        parts.sort((p, q) => (p.z - q.z) || (p.i - q.i));
        const minX = Math.min(...parts.map((p) => p.x)), minY = Math.min(...parts.map((p) => p.y));
        const maxX = Math.max(...parts.map((p) => p.x + p.fr.w)), maxY = Math.max(...parts.map((p) => p.y + p.fr.h));
        const cv = new OffscreenCanvas(Math.max(1, maxX - minX), Math.max(1, maxY - minY));
        const ctx = cv.getContext('2d');
        for (const p of parts) {
          // Each layer on its own small canvas first: mirrored if needed, then tinted by its
          // palette colour (multiply, with the layer's own alpha kept).
          const lc = new OffscreenCanvas(p.fr.w, p.fr.h);
          const lx = lc.getContext('2d');
          if (p.flip) { lx.translate(p.fr.w, 0); lx.scale(-1, 1); }
          lx.drawImage(sheet, p.fr.x, p.fr.y, p.fr.w, p.fr.h, 0, 0, p.fr.w, p.fr.h);
          if (p.color != null) {
            lx.setTransform(1, 0, 0, 1, 0, 0);
            lx.globalCompositeOperation = 'multiply';
            lx.fillStyle = '#' + (p.color >>> 0).toString(16).padStart(6, '0').slice(-6);
            lx.fillRect(0, 0, p.fr.w, p.fr.h);
            lx.globalCompositeOperation = 'destination-in';
            if (p.flip) { lx.translate(p.fr.w, 0); lx.scale(-1, 1); }
            lx.drawImage(sheet, p.fr.x, p.fr.y, p.fr.w, p.fr.h, 0, 0, p.fr.w, p.fr.h);
          }
          // ADD layers (glows/flames) sit on black, which only vanishes when added onto a room:
          // brightness becomes alpha instead, so no black box on the transparent PNG.
          if (p.add) {
            const img = lx.getImageData(0, 0, p.fr.w, p.fr.h), d = img.data;
            for (let k = 0; k < d.length; k += 4) {
              const m = Math.max(d[k], d[k + 1], d[k + 2]);
              if (!m) { d[k + 3] = 0; continue; }
              d[k] = d[k] * 255 / m; d[k + 1] = d[k + 1] * 255 / m; d[k + 2] = d[k + 2] * 255 / m;
              d[k + 3] = d[k + 3] * m / 255;
            }
            lx.putImageData(img, 0, 0);
          }
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.drawImage(lc, p.x - minX, p.y - minY);
          ctx.restore();
        }
        return { lib, s: 'ok', png: await toB64(await cv.convertToBlob({ type: 'image/png' })) };
      } catch (e) {
        return { lib, s: 'ok', sheetOnly: true, png: await toB64(sheetBlob), note: 'render mislukt: ' + e.message };
      }
    }
    // The .nitro itself goes along too, so the site can show every direction/state/animation.
    const rawNitro = new Map();
    return Promise.all(libs.map(async (lib) => {
      const r = await one(lib);
      if (r.s === 'ok' && rawNitro.has(lib)) r.nitro = await toB64(new Blob([rawNitro.get(lib)]));
      return r;
    }));
  }, { libs, base: NITRO_BASE });
}

// ── Upload ──────────────────────────────────────────────────────────────────────────────────
// Which ssh.exe to use: the configured one if it exists, else Git's usual install folders, else
// Windows' built-in OpenSSH (a PC without Git — the mini PC — has only that one).
const SSH_CANDIDATES = [
  'C:\\Program Files\\Git\\usr\\bin\\ssh.exe',
  'C:\\Program Files (x86)\\Git\\usr\\bin\\ssh.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'usr', 'bin', 'ssh.exe'),
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe'),
];
function resolveSsh(cfg) {
  const exe = [cfg.sshPath, ...SSH_CANDIDATES].find((p) => p && fs.existsSync(p));
  if (!exe) throw new Error('geen ssh.exe gevonden op deze pc (Git niet geïnstalleerd en Windows OpenSSH ontbreekt) — installeer "OpenSSH Client" via Windows-instellingen > Optionele onderdelen');
  if (!cfg.sshKey || !fs.existsSync(cfg.sshKey)) throw new Error('SSH-sleutel niet gevonden op deze pc: ' + cfg.sshKey + ' — zet databin.key daar neer of vul de juiste map in onder "Upload naar de VM"');
  let key = cfg.sshKey;
  // Windows' own OpenSSH refuses a key whose file permissions are too open (OneDrive files are):
  // use a private copy readable only by this Windows user.
  if (/\\System32\\OpenSSH\\/i.test(exe)) key = privateKeyCopy(cfg.sshKey);
  return { exe, key };
}
function privateKeyCopy(src) {
  const dir = path.join(process.env.LOCALAPPDATA || HERE, 'gheloo-scanner');
  const dst = path.join(dir, 'ssh-key');
  const fresh = !fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs;
  if (fresh) {
    fs.mkdirSync(dir, { recursive: true });
    try { fs.chmodSync(dst, 0o600); } catch (e) { /* not there yet */ }
    fs.copyFileSync(src, dst);
    const user = process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' + process.env.USERNAME : process.env.USERNAME;
    try { execFileSync('icacls', [dst, '/inheritance:r', '/grant:r', user + ':R'], { windowsHide: true, stdio: 'ignore' }); } catch (e) { /* ssh will say so */ }
  }
  return dst;
}

function runPipe(cfg) {
  return new Promise((resolve, reject) => {
    let ssh0;
    try { ssh0 = resolveSsh(cfg); } catch (e) { return reject(e); }
    const tar = spawn('tar', ['-cf', '-', '-C', PENDING_DIR, '.'], { windowsHide: true });
    const ssh = spawn(ssh0.exe, ['-i', ssh0.key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=20',
      cfg.sshHost, 'mkdir -p ' + REMOTE_DIR + ' && tar -xf - -C ' + REMOTE_DIR], { windowsHide: true });
    let err = '';
    ssh.stderr.on('data', (d) => { const t = String(d); if (!/post-quantum|store now|pq\.html/.test(t)) err += t; });
    tar.stderr.on('data', (d) => { err += String(d); });
    tar.stdout.pipe(ssh.stdin);
    tar.on('error', reject); ssh.on('error', reject);
    ssh.on('close', (code) => code === 0 ? resolve() : reject(new Error('upload mislukt (ssh ' + code + '): ' + err.trim().slice(0, 300))));
  });
}

function writeIndexes(st) {
  const furni = {};
  for (const [lib, v] of Object.entries(st.furni)) if (v.s === 'ok') furni[lib] = { id: v.id, name: v.name, t: v.t };
  const badges = Object.entries(st.badges).filter(([, v]) => v.s === 'ok').map(([code, v]) => ({ code, name: v.name, desc: v.desc, t: v.t }));
  fs.mkdirSync(path.join(PENDING_DIR, 'furni'), { recursive: true });
  fs.mkdirSync(path.join(PENDING_DIR, 'badges'), { recursive: true });
  fs.writeFileSync(path.join(PENDING_DIR, 'furni', 'index.json'), JSON.stringify(furni));
  fs.writeFileSync(path.join(PENDING_DIR, 'badges', 'index.json'), JSON.stringify(badges));
  // Full state (also 'skip'/'missing') on the VM too: a fresh download of the scanner, or
  // another pc, continues from it instead of taking a new snapshot (see restoreState).
  fs.writeFileSync(path.join(PENDING_DIR, 'state.json'), JSON.stringify(st));
}

async function fetchPublicJson(name) {
  const r = await fetch(PUBLIC_ASSETS + name + '?v=' + Date.now(), { cache: 'no-store' });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(name + ': HTTP ' + r.status);
  return r.json();
}
// No snapshot locally (new download / other pc / first run): take over the state stored on the
// VM. Older VMs only have the index files of what was downloaded — those count as known too.
// Returns true when a snapshot exists afterwards. A network error throws (no new snapshot then:
// a wrong one would silently skip everything added in between).
async function restoreState(st) {
  const remote = await fetchPublicJson('state.json');
  let taken = 0;
  if (remote && remote.baselined) {
    for (const kind of ['furni', 'badges']) {
      for (const [k, v] of Object.entries(remote[kind] || {})) if (!st[kind][k]) { st[kind][k] = v; taken++; }
    }
    st.baselined = remote.baselined;
    saveState(st);
    L.log('assets', 'info', 'stand van de VM overgenomen (' + taken + ' items) — gaat verder waar hij was');
    return true;
  }
  const furni = await fetchPublicJson('furni/index.json');
  const badges = await fetchPublicJson('badges/index.json');
  for (const [lib, v] of Object.entries(furni || {})) if (!st.furni[lib]) { st.furni[lib] = { s: 'ok', t: v.t, id: v.id, name: v.name, n: 1 }; taken++; }
  for (const b of badges || []) if (b && b.code && !st.badges[b.code]) { st.badges[b.code] = { s: 'ok', t: b.t, name: b.name, desc: b.desc }; taken++; }
  if (taken) L.log('assets', 'info', taken + ' items die al op de VM staan als bekend overgenomen');
  return false;
}

// Uploads everything in PENDING_DIR plus fresh index files, then marks the batch as done.
// State is only written after a successful upload, so a failed one is retried next run.
async function flush(st, batch, cfg) {
  if (!batch.length) return;
  for (const b of batch) st[b.kind][b.key] = b.entry;
  writeIndexes(st);
  try {
    await runPipe(cfg);
  } catch (e) {
    // Upload failed: keep the files + manifest for the next run (nothing re-downloaded).
    for (const b of batch) delete st[b.kind][b.key];
    saveManifest(batch);
    throw e;
  }
  fs.rmSync(PENDING_DIR, { recursive: true, force: true });
  saveState(st);
  batch.length = 0;
}

export async function testUpload(cfg) {
  fs.rmSync(PENDING_DIR, { recursive: true, force: true });
  fs.mkdirSync(PENDING_DIR, { recursive: true });
  fs.writeFileSync(path.join(PENDING_DIR, 'upload-test.txt'), 'gheloo scanner upload test ' + new Date().toISOString() + '\n');
  try { await runPipe(cfg); } finally { fs.rmSync(PENDING_DIR, { recursive: true, force: true }); }
}

// ── Runs ────────────────────────────────────────────────────────────────────────────────────
// onProgress({ phase, done, total, ok, missing, errors }) for the GUI; shouldStop() aborts
// between batches (whatever finished so far is uploaded first). opts.limit caps how many
// furni and badges one run handles (test run).
export async function runAssets(page, cfg, onProgress, shouldStop, opts = {}) {
  const st = loadState();
  const now = Date.now();
  const result = { furniNew: 0, furniMissing: 0, furniErrors: 0, badgesNew: 0, badgesMissing: 0, badgesErrors: 0 };
  // n:1 = the .nitro was uploaded too; older 'ok' rows without it get redone once.
  const needs = (e) => !e || (e.s === 'missing' && now - (e.t || 0) > RETRY_MISSING_MS);
  const needsFurni = (e) => needs(e) || (e.s === 'ok' && !e.n);

  // Leftovers of an interrupted run: upload those first (their files are still in PENDING_DIR).
  const batch = loadManifest().filter((b) => b && b.kind && b.key && b.entry
    && fs.existsSync(path.join(PENDING_DIR, b.kind, b.key + (b.kind === 'furni' ? '.png' : '.gif'))));
  if (batch.length) {
    L.log('assets', 'info', 'vorige run was niet af: ' + batch.length + ' klaarliggende item(s) eerst uploaden');
    await flush(st, batch, cfg);
  } else {
    fs.rmSync(PENDING_DIR, { recursive: true, force: true });
  }

  // Furni
  const libs = await listFurni(page);
  if (!st.baselined && !(await restoreState(st))) {
    const r = await markSeen(page, st, libs);
    L.log('assets', 'info', 'nulmeting: ' + r.furni + ' furni en ' + r.badges + ' badges bestaan al en worden overgeslagen — vanaf nu alleen nieuwe');
    // snapshot to the VM right away, so a new download never takes a second one
    writeIndexes(st);
    try { await runPipe(cfg); } catch (e) { L.log('assets', 'warn', 'nulmeting niet naar de VM geüpload (volgende upload neemt hem mee):', e.message.split('\n')[0]); }
    fs.rmSync(PENDING_DIR, { recursive: true, force: true });
    return result;
  }
  const todoFurni = [...libs.keys()].filter((lib) => safeName(lib) && needsFurni(st.furni[lib])).slice(0, opts.limit || Infinity);
  L.log('assets', 'info', 'furni:', libs.size, 'bekend,', todoFurni.length, 'nieuw te downloaden');
  let errStreak = 0;
  let chunkNo = 0;
  try {
  for (let i = 0; i < todoFurni.length; i += FURNI_PARALLEL) {
    if (shouldStop && shouldStop()) break;
    const chunk = todoFurni.slice(i, i + FURNI_PARALLEL);
    const results = await renderFurniBatch(page, chunk);
    for (const r of results) {
      const meta = libs.get(r.lib);
      if (r.s === 'ok') {
        fs.mkdirSync(path.join(PENDING_DIR, 'furni'), { recursive: true });
        fs.writeFileSync(path.join(PENDING_DIR, 'furni', r.lib + '.png'), Buffer.from(r.png, 'base64'));
        if (r.nitro) fs.writeFileSync(path.join(PENDING_DIR, 'furni', r.lib + '.nitro'), Buffer.from(r.nitro, 'base64'));
        const prev = st.furni[r.lib];
        batch.push({ kind: 'furni', key: r.lib, entry: { s: 'ok', t: prev && prev.s === 'ok' ? prev.t : now, id: meta.id, name: meta.name, sheet: r.sheetOnly ? 1 : undefined, n: r.nitro ? 1 : undefined } });
        result.furniNew++; errStreak = 0;
        if (r.note) L.log('assets', 'warn', r.lib + ':', r.note);
      } else if (r.s === 'missing') {
        st.furni[r.lib] = { s: 'missing', t: now, id: meta.id, name: meta.name };
        result.furniMissing++;
      } else {
        result.furniErrors++; errStreak++;
        L.log('assets', 'warn', r.lib + ':', r.error);
      }
    }
    saveManifest(batch);                          // what's downloaded so far survives a crash
    if (++chunkNo % 10 === 0) saveState(st);      // "missing" marks too
    // A run of failures (Cloudflare blocking, connection gone): reload the tab once, then stop.
    if (errStreak >= 15) {
      L.log('assets', 'warn', 'veel fouten achter elkaar — tab herladen en even wachten');
      await page.goto(L.HOME_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
      await L.sleep(15000);
      if (errStreak >= 30) { L.log('assets', 'error', 'blijft mislukken — furni-deel gestopt, volgende run gaat verder'); break; }
    }
    if (batch.length >= UPLOAD_BATCH) { await flush(st, batch, cfg); L.log('assets', 'info', 'geüpload t/m', Math.min(i + FURNI_PARALLEL, todoFurni.length), '/', todoFurni.length); }
    if (onProgress) onProgress({ phase: 'furni', done: Math.min(i + FURNI_PARALLEL, todoFurni.length), total: todoFurni.length, ...result });
    await L.sleep(FURNI_DELAY_MS);
  }
  } finally {
    // Also on an error mid-run: upload what finished, so the next run continues from here.
    saveState(st);
    try { await flush(st, batch, cfg); } catch (e) { L.log('assets', 'warn', 'tussentijdse upload mislukt — klaarliggende bestanden worden bij de volgende run geüpload:', e.message.split('\n')[0]); }
  }
  saveState(st);

  // Badges
  if (!(shouldStop && shouldStop())) {
    let badges = null;
    try { badges = await listBadges(page); } catch (e) { L.log('assets', 'warn', 'badges overgeslagen:', e.message); }
    if (badges) {
      const todo = [...badges.keys()].filter((c) => safeName(c) && needs(st.badges[c])).slice(0, opts.limit || Infinity);
      L.log('assets', 'info', 'badges:', badges.size, 'bekend,', todo.length, 'nieuw te downloaden');
      for (let i = 0; i < todo.length; i++) {
        if (shouldStop && shouldStop()) break;
        const code = todo[i], meta = badges.get(code);
        try {
          let r = await fetch(BADGE_BASE + encodeURIComponent(code) + '.gif');
          // Achievement base codes (ACH_TradeCount) have no GIF of their own — only their levels
          // (ACH_TradeCount1, …) do; level 1 stands in for the base.
          if (r.status === 404 && /^ACH_.*\D$/.test(code)) r = await fetch(BADGE_BASE + encodeURIComponent(code) + '1.gif');
          if (r.status === 404) { st.badges[code] = { s: 'missing', t: now, name: meta.name, desc: meta.desc }; result.badgesMissing++; }
          else if (!r.ok || !/image/.test(r.headers.get('content-type') || '')) throw new Error('HTTP ' + r.status);
          else {
            fs.mkdirSync(path.join(PENDING_DIR, 'badges'), { recursive: true });
            fs.writeFileSync(path.join(PENDING_DIR, 'badges', code + '.gif'), Buffer.from(await r.arrayBuffer()));
            batch.push({ kind: 'badges', key: code, entry: { s: 'ok', t: now, name: meta.name, desc: meta.desc } });
            saveManifest(batch);
            result.badgesNew++;
          }
        } catch (e) { result.badgesErrors++; L.log('assets', 'warn', 'badge', code + ':', e.message); }
        if (batch.length >= UPLOAD_BATCH) await flush(st, batch, cfg);
        if (onProgress && (i % 20 === 0 || i === todo.length - 1)) onProgress({ phase: 'badges', done: i + 1, total: todo.length, ...result });
        await L.sleep(BADGE_DELAY_MS);
      }
      await flush(st, batch, cfg);
      saveState(st);
    }
  }
  return result;
}

// Snapshot: marks everything that exists right now as seen without downloading it, so later
// runs only fetch what leet.city adds after this moment.
async function markSeen(page, st, libs) {
  const now = Date.now();
  let f = 0, b = 0;
  for (const [lib, meta] of libs) if (!st.furni[lib]) { st.furni[lib] = { s: 'skip', t: now, id: meta.id, name: meta.name }; f++; }
  try {
    const badges = await listBadges(page);
    for (const [code, meta] of badges) if (!st.badges[code]) { st.badges[code] = { s: 'skip', t: now, name: meta.name, desc: meta.desc }; b++; }
  } catch (e) { L.log('assets', 'warn', 'badges niet gemarkeerd:', e.message); }
  st.baselined = now;
  saveState(st);
  return { furni: f, badges: b };
}

// Shared logic for the local ruilwaarde scanner: used by both the CLI (scan.js) and the GUI
// (app.js). Everything that talks to leet.city goes through a real browser tab (Playwright
// page) so it carries that browser's Cloudflare clearance + login cookies — see scan.js's
// header for why there's no proxy / plain Node fetch to leet.city anymore.
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// ── .env ────────────────────────────────────────────────────────────────────────────────────
// Tiny hand-rolled .env reader (no dotenv dependency) — DISCORD_BOT_TOKEN is a real secret,
// so it lives in .env (gitignored), never in this tracked file. See .env.example.
export function loadEnvFile() {
  const path = fileURLToPath(new URL('./.env', import.meta.url));
  try {
    fs.readFileSync(path, 'utf8').split('\n').forEach((line) => {
      const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    });
  } catch (e) { /* no .env — Discord stays unconfigured, everything else still works */ }
}
loadEnvFile();

export const DISCORD_BOT_TOKEN = process.env.DISCORD_BOT_TOKEN || '';
export const DISCORD_CHANNEL_ID = process.env.DISCORD_CHANNEL_ID || '';
export const discordConfigured = () => !!(DISCORD_BOT_TOKEN && DISCORD_CHANNEL_ID);

// ── Logging ─────────────────────────────────────────────────────────────────────────────────
// Every module logs through this so the GUI can stream the same lines the CLI prints.
const _logListeners = new Set();
export function onLog(fn) { _logListeners.add(fn); return () => _logListeners.delete(fn); }
export function log(tag, level, ...args) {
  const text = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
  const line = { t: Date.now(), tag, level, text };
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)('[' + tag + ']', text);
  _logListeners.forEach((fn) => { try { fn(line); } catch (e) { /* listener problems never break logging */ } });
}

// ── Constants ───────────────────────────────────────────────────────────────────────────────
const DB_URL = 'https://marktplaats.databin.uk/rest/v1';
const DB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6ImdoZWxvby1zZWxmaG9zdCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.9uAMhqRJOL-m_xtTO5duAUOAw-4pKk4LEENcT47crXU';
const DB_HEADERS = { apikey: DB_KEY, Authorization: 'Bearer ' + DB_KEY, 'Content-Type': 'application/json' };

// fileURLToPath (not .pathname) — .pathname leaves spaces percent-encoded, which broke mkdir on
// a machine whose profile folder has a space in it.
export const PROFILE_DIR = fileURLToPath(new URL('./browser-profile', import.meta.url));
const ERROR_SHOT = fileURLToPath(new URL('./submit-fout.png', import.meta.url));
// Logins and what this PC has seen and sent in live outside the scanner folder, per Windows user.
// A copied folder or zip must never carry them along: a friend's scanner has to use its own
// account, log every new article and send in its own answer.
export const STATE_DIR = join(process.env.LOCALAPPDATA || os.homedir(), 'gheloo-scanner');
fs.mkdirSync(STATE_DIR, { recursive: true });
export const SEEN_NEWS_FILE = join(STATE_DIR, 'seen-news.json');
export const SUBMITTED_FILE = join(STATE_DIR, 'submitted-pokemon.json');
export const PENDING_FILE = join(STATE_DIR, 'pending-pokemon.json');
// Moves a file or folder that still sits in the old place. Does nothing if the new place is
// already taken, so settings there are never overwritten. Returns true if it moved.
export function moveOnce(from, to) {
  if (!fs.existsSync(from) || fs.existsSync(to)) return false;
  try {
    try { fs.renameSync(from, to); } // fails across drives or when OneDrive holds a lock
    catch (e) { fs.cpSync(from, to, { recursive: true }); fs.rmSync(from, { recursive: true, force: true }); }
    return true;
  } catch (e) {
    console.warn('[gui] verplaatsen mislukt:', from, '->', to, ':', e.message);
    return fs.existsSync(to);
  }
}
export const LEET = 'https://www.leet.city';
export const RUILWAARDE_URL = LEET + '/ruilwaarde';
// The scanner's own tab parks on the homepage; every leet.city API (news, login, ruilwaarde
// values) is fetched from there. Any leet.city page would do — they share the same origin.
export const HOME_URL = LEET + '/me';
// Keeps the leet radio from playing in tabs the scanner opens (the homepage autoplays it when
// it was on in your browser). Only applied per scanner tab, never to your own tabs.
export async function muteRadio(page) {
  await page.route(/stream.leet.city/, (route) => route.abort()).catch(() => {});
}
const PAGE_DELAY_MS = 800;

// Which catalog categories to scan — matched case-insensitively (substring) against the live
// GET /api/value/categories names, so no hardcoded numeric ids.
// everyMin: scan that category at most this often (its items change rarely), whatever the
// GUI's scan interval is; the rest goes every run. separate: never part of the regular run —
// it has its own weekly schedule and button in the GUI (runFullScan with opts.only).
export const WANTED_CATEGORIES = [
  { match: 'club cadeau', label: 'Club Cadeau' },
  { match: 'limited edition', label: 'Limited Edition (LTD)' },
  { match: 'rares', label: 'Rares' },
  { match: 'zeldzaam', label: 'Super Zeldzaam (SS)' },
  { match: 'ecotron', label: 'Ecotron', everyMin: 60 },
  // ±4,100 items over 172 pages and rarely traded: once a week, on its own.
  { match: 'pok', label: 'Pokémon', everyMin: 7 * 24 * 60, separate: true }, // live name "Pokémon" — "pok" survives é/e
];
const CATEGORY_TIMES_FILE = fileURLToPath(new URL('./category-scan-times.json', import.meta.url));
export function loadCategoryTimes() { try { return JSON.parse(fs.readFileSync(CATEGORY_TIMES_FILE, 'utf8')); } catch (e) { return {}; } }
function saveCategoryTimes(t) { try { fs.writeFileSync(CATEGORY_TIMES_FILE, JSON.stringify(t, null, 2)); } catch (e) { /* not fatal */ } }

// pokemonetje.databin.uk runs the exact client-side matcher (match.js's PokeMatch) a human
// would use by uploading the silhouette by hand — reused live in a throwaway tab.
export const POKEMON_SITE = 'https://pokemonetje.databin.uk/';

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function normalizeCurrency(c) { return c ? String(c).toLowerCase() : null; }

// DST-safe Brussels wall-clock -> UTC. The ruilwaarde API returns "dd-mm-yyyy hh:mm" in
// Brussels local time with no zone marker; reading it with new Date(y,m,d,...) would only be
// right if this machine happens to be set to Europe/Brussels.
function brusselsWallClockToUtcMs(y, m, d, h, min) {
  const naiveUtc = Date.UTC(y, m, d, h, min);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Brussels', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(naiveUtc));
  const get = (t) => parseInt(parts.find((p) => p.type === t).value, 10);
  const asReadInBrussels = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
  return naiveUtc - (asReadInBrussels - naiveUtc);
}
function parseDutchDate(text) {
  const m = /(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2})/.exec(text || '');
  if (!m) return null;
  const d = new Date(brusselsWallClockToUtcMs(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]));
  return isNaN(d.getTime()) ? null : d.toISOString();
}
function iconUrlFor(itemName) {
  return 'https://images.leet.city/library/hof_furni/icons/' + encodeURIComponent(String(itemName).replace(/\*/g, '_')) + '_icon.png';
}

// ── leet.city access through the real tab ───────────────────────────────────────────────────
// Fetched from inside the page so it carries the browser's cf_clearance/session cookies.
// cache: 'no-store' so a new news article is never hidden behind a cached response.
// Logged-in calls (e.g. /api/auth/data) need the site's own JWT: it lives in
// localStorage.browser_token and is sent as "Authorization: Bearer …" — cookies alone give 403.
export async function fetchJsonInPage(page, path) {
  return page.evaluate(async (p) => {
    const headers = { Accept: 'application/json' };
    try { const tok = localStorage.getItem('browser_token'); if (tok) headers.Authorization = 'Bearer ' + tok; } catch (e) { /* no storage access */ }
    const res = await fetch(p, { headers, credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }, path);
}

// Cloudflare clearance expires after a while and the tab never refreshes itself, so every
// call would keep failing until restart. On a failure: reload the tab (the real browser
// passes Cloudflare again by itself) and retry once.
export async function fetchJsonWithRecovery(page, path, tag) {
  try {
    return await fetchJsonInPage(page, path);
  } catch (e) {
    log(tag, 'warn', path, 'failed (' + e.message + ') — tab herladen en opnieuw proberen');
    await page.goto(HOME_URL, { waitUntil: 'domcontentloaded' }).catch(() => {});
    for (let i = 0; i < 30 && /moment|geduld|robot/i.test(await page.title().catch(() => '')); i++) await sleep(1000);
    return fetchJsonInPage(page, path);
  }
}

// ── Ruilwaarde scan ─────────────────────────────────────────────────────────────────────────
async function upsertItem(rv, label) {
  const res = await fetch(DB_URL + '/mp_items?on_conflict=name', {
    method: 'POST',
    headers: Object.assign({}, DB_HEADERS, { Prefer: 'resolution=merge-duplicates' }),
    body: JSON.stringify({
      name: rv.furniture.publicName,
      category: label,
      icon_url: iconUrlFor(rv.furniture.itemName),
      value: rv.price,
      value_currency: normalizeCurrency(rv.currency),
      custom_value: rv.customPrice > 0 ? rv.customPrice : null,
      custom_value_currency: rv.customPrice > 0 ? normalizeCurrency(rv.customCurrency) : null,
      last_scanned_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) log('scan', 'warn', 'mp_items upsert failed:', res.status, await res.text());
}

async function upsertSales(name, offers) {
  if (!offers || !offers.length) return;
  const rows = offers.map((o) => ({
    offer_id: o.id, item_name: name, price: o.price, currency: 'belcredits', sold_at: parseDutchDate(o.date),
  })).filter((r) => r.sold_at != null);
  if (!rows.length) return;
  const res = await fetch(DB_URL + '/mp_sales?on_conflict=offer_id', {
    method: 'POST',
    headers: Object.assign({}, DB_HEADERS, { Prefer: 'resolution=merge-duplicates' }),
    body: JSON.stringify(rows),
  });
  if (!res.ok) log('scan', 'warn', 'mp_sales upsert failed:', res.status, await res.text());
}

async function resolveCategories(page) {
  const live = await fetchJsonWithRecovery(page, '/api/value/categories', 'scan');
  const resolved = [];
  for (const want of WANTED_CATEGORIES) {
    const hit = live.find((c) => (c.name || '').toLowerCase().includes(want.match));
    if (hit) resolved.push({ id: hit.id, label: want.label, realName: hit.name, everyMin: want.everyMin || 0, separate: !!want.separate });
    else log('scan', 'warn', 'no live category matched "' + want.match + '" — skipping. Live:', live.map((c) => c.name).join(', '));
  }
  return resolved;
}

// onProgress({ label, page, totalPages, items }) — optional, for the GUI progress display.
// shouldStop() — optional, lets the GUI abort between pages.
async function scanCategory(page, categoryId, label, onProgress, shouldStop) {
  let pageIdx = 0, totalPages = 1, itemsScanned = 0;
  while (pageIdx < totalPages) {
    if (shouldStop && shouldStop()) break;
    const path = '/api/value/category/' + categoryId + '/page/' + pageIdx + '/order/0';
    let data;
    try {
      data = await fetchJsonWithRecovery(page, path, 'scan');
    } catch (e) {
      log('scan', 'warn', label, 'page', pageIdx + 1, 'failed:', e.message, '— retrying once');
      await sleep(3000);
      try {
        data = await fetchJsonInPage(page, path);
      } catch (e2) {
        log('scan', 'error', label, 'page', pageIdx + 1, 'failed again, skipping rest of category:', e2.message);
        break;
      }
    }
    const items = data.rareValues || [];
    totalPages = data.totalPages || 1;
    for (const rv of items) {
      await upsertItem(rv, label);
      await upsertSales(rv.furniture.publicName, rv.marketplaceOffers);
    }
    itemsScanned += items.length;
    pageIdx++;
    if (onProgress) onProgress({ label, page: pageIdx, totalPages, items: itemsScanned });
    if (pageIdx < totalPages) await sleep(PAGE_DELAY_MS);
  }
  log('scan', 'info', label, '-', itemsScanned, 'items across', totalPages, 'pages');
  return itemsScanned;
}

// opts.only = scan just that label (a separate category's own run); opts.force = ignore everyMin.
export async function runFullScan(page, onProgress, shouldStop, opts = {}) {
  const categories = (await resolveCategories(page)).filter((c) => (opts.only ? c.label === opts.only : !c.separate));
  const results = {};
  const times = loadCategoryTimes();
  for (const cat of categories) {
    if (shouldStop && shouldStop()) break;
    const last = times[cat.label] || 0;
    if (!opts.force && cat.everyMin && Date.now() - last < cat.everyMin * 60000) {
      const leftMin = Math.ceil((last + cat.everyMin * 60000 - Date.now()) / 60000);
      results[cat.label] = 'overgeslagen (nog ' + (leftMin >= 120 ? Math.round(leftMin / 60) + ' uur' : leftMin + ' min') + ')';
      continue;
    }
    try {
      results[cat.label] = await scanCategory(page, cat.id, cat.label, onProgress, shouldStop);
      if (!(shouldStop && shouldStop())) { times[cat.label] = Date.now(); saveCategoryTimes(times); }
    } catch (e) {
      log('scan', 'warn', cat.label, 'category failed:', e.message);
      results[cat.label] = 'error: ' + e.message;
    }
  }
  return results;
}

// ── News ────────────────────────────────────────────────────────────────────────────────────
// GET /api/news/latest -> 100 most recent articles, newest first. Ids only ever increase, so
// "new" is simply "id > last seen id".
export function loadLastSeenNewsId() {
  try { return JSON.parse(fs.readFileSync(SEEN_NEWS_FILE, 'utf8')).lastSeenId || 0; } catch (e) { return 0; }
}
export function saveLastSeenNewsId(id) {
  try { fs.writeFileSync(SEEN_NEWS_FILE, JSON.stringify({ lastSeenId: id })); } catch (e) { log('news', 'warn', 'could not save seen-news.json:', e.message); }
}
export async function fetchNewsArticles(page) {
  return fetchJsonWithRecovery(page, '/api/news/latest', 'news');
}
export function articleUrl(article) {
  return LEET + '/news/' + article.id + '-' + article.slug;
}

// Posts as the user's own bot into one channel (DISCORD_CHANNEL_ID = the channel's id).
let _warnedMissingDiscordConfig = false;
async function discordPost(body, tag) {
  if (!discordConfigured()) {
    if (!_warnedMissingDiscordConfig) {
      _warnedMissingDiscordConfig = true;
      log(tag, 'warn', 'DISCORD_BOT_TOKEN/DISCORD_CHANNEL_ID not set in .env — logging only, not posting to Discord');
    }
    return;
  }
  try {
    const res = await fetch('https://discord.com/api/v10/channels/' + DISCORD_CHANNEL_ID + '/messages', {
      method: 'POST',
      headers: { Authorization: 'Bot ' + DISCORD_BOT_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) log(tag, 'warn', 'discord post failed:', res.status, await res.text());
  } catch (e) {
    log(tag, 'warn', 'discord post failed:', e.message);
  }
}

// opts.everyone: put "@everyone" above the article embed (used for Catch the Pokémon, so the
// follow-up message can be just the name — easy to copy/paste).
export async function postNewsToDiscord(article, opts = {}) {
  const tags = (article.tags || '').split('~').filter(Boolean);
  await discordPost({
    ...(opts.everyone ? { content: '@everyone', allowed_mentions: { parse: ['everyone'] } } : {}),
    embeds: [{
      title: article.title,
      url: articleUrl(article),
      description: article.shortStory || undefined,
      image: article.topStory ? { url: encodeURI(article.topStory) } : undefined,
      footer: tags.length ? { text: tags.join(' · ') } : undefined,
      color: 0x5865F2,
    }],
  }, 'news');
}

// ── Catch the Pokémon ───────────────────────────────────────────────────────────────────────
export function isPokemonCatchArticle(title) {
  return /catch/i.test(title || '');
}

// Article 717 has two i.imgur.com images: the first is a promo header, the LAST one is the
// silhouette. Falls back to the last image overall if there's no imgur one at all.
export function extractSilhouetteUrl(html) {
  const srcs = [...(html || '').matchAll(/<img[^>]+src="([^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&'));
  const imgurSrcs = srcs.filter((s) => /i\.imgur\.com/i.test(s));
  return imgurSrcs[imgurSrcs.length - 1] || srcs[srcs.length - 1] || null;
}

// Downloads the silhouette as a data: URL in Node first so the canvas read never hits a
// cross-origin taint, then runs the site's own matcher in a throwaway tab.
// Identification goes through the pokemonetje.databin.uk API (POST /api/identify, same masks
// and algorithm as the site) — no browser tab needed. The image is downloaded HERE and
// uploaded as bytes, because imgur rate-limits (429) downloads from the VM's cloud IP.
// If the API is unreachable, falls back to running the site's matcher in a throwaway tab.
export async function identifyPokemon(context, imageUrl) {
  let buf, ctype;
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    buf = Buffer.from(await res.arrayBuffer());
    ctype = res.headers.get('content-type') || 'image/png';
  } catch (e) {
    log('pokemon', 'warn', 'could not download article image:', e.message);
    return null;
  }
  try {
    const r = await fetch(POKEMON_SITE + 'api/identify', {
      method: 'POST', headers: { 'Content-Type': ctype.startsWith('image/') ? ctype : 'image/png' }, body: buf,
      signal: AbortSignal.timeout(30000),
    });
    const j = await r.json();
    if (j.ok && j.results && j.results.length) {
      const t = j.results[0];
      return { name: t.name, dex: t.dex, confidence: t.score, id: t.id, src: t.src };
    }
    if (r.status === 422) return null; // API says: no silhouette in this image
    throw new Error(j.error || 'HTTP ' + r.status);
  } catch (e) {
    log('pokemon', 'warn', 'herkennings-API faalde (' + e.message + ') — terugvallen op de site in een tab');
  }
  return identifyViaSiteTab(context, 'data:' + ctype + ';base64,' + buf.toString('base64'));
}

async function identifyViaSiteTab(context, dataUrl) {
  if (!context) return null;
  const pokePage = await context.newPage();
  try {
    await pokePage.goto(POKEMON_SITE, { waitUntil: 'domcontentloaded' });
    // DB/DATA are page-script `let` bindings — visible to evaluate() by name.
    await pokePage.waitForFunction(() => typeof DATA !== 'undefined' && DATA && typeof DB !== 'undefined' && DB, { timeout: 20000 });
    return await pokePage.evaluate(async (durl) => {
      const res = await fetch(durl);
      const bmp = await createImageBitmap(await res.blob());
      const s = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0, w, h);
      const mask = PokeMatch.extract(ctx.getImageData(0, 0, w, h).data, w, h);
      if (!mask) return null;
      const sc = PokeMatch.score(mask, DB);
      const best = new Map();
      sc.forEach((v, i) => { const [id, src] = DATA.entries[i]; if (!best.has(id) || best.get(id).v < v) best.set(id, { id, src, v }); });
      const top = [...best.values()].sort((a, b) => b.v - a.v)[0];
      if (!top) return null;
      const m = DATA.mons[top.id];
      return { name: m.n, dex: m.d, confidence: top.v, id: top.id, src: top.src };
    }, dataUrl);
  } catch (e) {
    log('pokemon', 'warn', 'matcher page failed:', e.message);
    return null;
  } finally {
    await pokePage.close().catch(() => {});
  }
}

export function artworkUrl(match) {
  return POKEMON_SITE + 'img/' + match.src + '/' + match.id + '.png';
}

// What gets typed into the article form: the base species only. Form variants like
// "Goodra (Hisui)" become "Goodra" — the competition asks for the Pokémon's name.
export function answerName(match) {
  return String(match.name).replace(/\s*\(.*\)\s*$/, '').trim();
}

// Plain name (no "!") after @everyone, above two embeds: the article's silhouette and the
// identified artwork. @everyone only pings when allowed_mentions permits it for a bot.
// Just the name as text (copy/paste friendly) above the silhouette + artwork embeds. The
// @everyone ping normally sits on the article message above it; opts.everyone adds it here
// instead when there was no article message (e.g. "Laatste Catch insturen" from Debug).
export async function postPokemonCatchToDiscord(silhouetteUrl, match, opts = {}) {
  await discordPost({
    content: (opts.everyone ? '@everyone ' : '') + answerName(match),
    allowed_mentions: { parse: opts.everyone ? ['everyone'] : [] },
    embeds: [
      { url: POKEMON_SITE, image: { url: encodeURI(silhouetteUrl) }, color: 0x30a7d7 },
      { url: POKEMON_SITE, image: { url: artworkUrl(match) }, footer: { text: '#' + String(match.dex).padStart(4, '0') + ' · ' + Math.round(match.confidence * 100) + '% match' }, color: 0xffcb05 },
    ],
  }, 'pokemon');
}

export async function fetchSilhouetteUrl(page, article) {
  const full = await fetchJsonWithRecovery(page, '/api/news/id/' + article.id, 'pokemon');
  return extractSilhouetteUrl(full.fullStory);
}

export async function fetchArticle(page, article) {
  return fetchJsonWithRecovery(page, '/api/news/id/' + article.id, 'pokemon');
}

// When the article was published, as ms since epoch — or null if the API doesn't say.
// The exact field name isn't confirmed yet, so this looks at any date-ish key and accepts
// unix seconds/ms, ISO strings and Brussels "dd-mm-yyyy hh:mm".
export function articlePublishedAt(full) {
  if (!full || typeof full !== 'object') return null;
  const keys = Object.keys(full).filter((k) => /date|time|created|publish|posted/i.test(k));
  for (const k of keys) {
    const v = full[k];
    if (typeof v === 'number' && v > 1e9) return v < 1e12 ? v * 1000 : v;
    if (typeof v === 'string') {
      const dutch = parseDutchDate(v);
      if (dutch) return Date.parse(dutch);
      const iso = Date.parse(v);
      if (!isNaN(iso) && iso > 1e12) return iso;
    }
  }
  return null;
}

// ── Login + submit ──────────────────────────────────────────────────────────────────────────
export function loadSubmitted() {
  try { return JSON.parse(fs.readFileSync(SUBMITTED_FILE, 'utf8')); } catch (e) { return {}; }
}
export function saveSubmitted(map) {
  try { fs.writeFileSync(SUBMITTED_FILE, JSON.stringify(map, null, 2)); } catch (e) { log('submit', 'warn', 'could not save submitted-pokemon.json:', e.message); }
}

// Why whoAmI() has no name: { name } when logged in, { check: true } when Cloudflare's robot check
// answered instead of Leet (says nothing about the login), else { why }.
export async function loginState(page) {
  try {
    return await page.evaluate(async () => {
      let tok = null;
      try { tok = localStorage.getItem('browser_token'); } catch (e) { /* no storage access */ }
      const headers = { Accept: 'application/json' };
      if (tok) headers.Authorization = 'Bearer ' + tok;
      const res = await fetch('/api/auth/data', { headers, credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) { const d = await res.json(); return d && d.username ? { name: d.username } : { why: 'geen speler in het antwoord' }; }
      if (res.headers.get('cf-mitigated') === 'challenge' || (res.status === 403 && /text\/html/i.test(res.headers.get('content-type') || ''))) return { check: true };
      if (res.status === 429 || res.status >= 500) return { down: 'Leet antwoordt niet goed (HTTP ' + res.status + ')' };
      return { why: tok ? 'bewaarde login geweigerd (HTTP ' + res.status + ')' : 'geen bewaarde login' };
    });
  } catch (e) { return { why: e.message.split('\n')[0] }; }
}

// /api/auth/data answers 200 with the player (incl. username) when logged in.
export async function whoAmI(page) {
  try {
    const d = await fetchJsonInPage(page, '/api/auth/data');
    return d && d.username ? d.username : null;
  } catch (e) {
    return null;
  }
}

// Current state of the captcha widget: its hidden response field, the token in it, and the
// visible box around it. leet.city uses Turnstile, whose iframe sits in a CLOSED shadow root
// (seen live 2026-11-04) — DOM queries can't reach it, so the box comes from the nearest
// ancestor of the hidden field that has a real size.
async function readCaptcha(page) {
  const SEL = 'input[name="cf-turnstile-response"], textarea[name="h-captcha-response"], textarea[name="g-recaptcha-response"], input[name$="captcha-response"]';
  return page.evaluate((sel) => {
    const els = [...document.querySelectorAll(sel)];
    const withToken = els.find((e) => (e.value || '').length > 10);
    let box = null;
    for (let n = els[0] && els[0].parentElement; n && n !== document.body; n = n.parentElement) {
      const r = n.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 40) { box = { x: r.x, y: r.y, width: r.width, height: r.height }; break; }
    }
    let expired = false;
    try { expired = !!(window.turnstile && window.turnstile.isExpired && window.turnstile.isExpired()); } catch (e) {}
    return { any: els.length > 0, token: withToken ? withToken.value : '', box, expired };
  }, SEL).catch(() => ({ any: false, token: '', box: null, expired: false }));
}

// Waits until the widget holds a token that can actually be used, clicking the checkbox for as
// long as it stays empty: the widget sometimes solves itself and sometimes waits for a click.
// `used` = the token sent with the previous "Log in"; tokens are single-use and the old one can
// linger for a moment, so it doesn't count. Throws when the captcha stays unsolved, so nobody
// presses "Log in" with an empty widget. No field within noFieldMs = no captcha here (false).
async function waitForCaptchaSolved(page, { used = '', noFieldMs = 15000 } = {}) {
  const start = Date.now();
  let sawField = false;
  let nextClick = 2500;
  let resets = 0;
  let candidate = '';
  let candidateAt = 0;
  const reset = async () => {
    resets++;
    log('login', 'info', 'captcha opnieuw laden');
    await page.evaluate(() => { try { window.turnstile && window.turnstile.reset(); } catch (e) {} }).catch(() => {});
  };
  for (;;) {
    const elapsed = Date.now() - start;
    if (elapsed >= 90000) throw new Error('captcha na 90s nog niet opgelost');
    const st = await readCaptcha(page);
    // The widget can fall back from ticked to unticked right after loading, so the token has to
    // stay in place for a moment before it counts.
    const good = st.token && st.token !== used && !st.expired;
    if (good && st.token === candidate && Date.now() - candidateAt >= 1500) { log('login', 'info', 'captcha opgelost'); return true; }
    if (good && st.token !== candidate) { candidate = st.token; candidateAt = Date.now(); }
    if (!good) candidate = '';
    if (st.any) sawField = true;
    if (!sawField && elapsed >= noFieldMs) { log('login', 'info', 'geen captcha-veld gevonden'); return false; }
    if (st.token) {
      // Used or expired token still in the field: the widget has to hand out a new one.
      if (!good && elapsed >= 10000 && resets === 0) await reset();
    } else if (sawField && elapsed >= nextClick) {
      nextClick = elapsed + 5000;
      if (await clickCaptchaBox(page)) log('login', 'info', 'captcha nog niet aangevinkt — aangeklikt');
      if (elapsed >= 45000 && resets < 2) await reset();
    }
    await sleep(500);
  }
}

// Clicks away the consent layers leet.city can put over the login form in a fresh profile
// (seen 2026-11-02 over the VPN): Google's consent dialog ("Toestemming", .fc-cta-consent) and
// leet's own cookie bar ("Accepteer cookies"). Both intercept the "Log in" click otherwise.
export async function dismissConsent(page) {
  const targets = [
    page.locator('button.fc-cta-consent, .fc-consent-root button.fc-primary-button').first(),
    page.getByRole('button', { name: /^(toestemming|consent|alles accepteren|accept all)$/i }).first(),
    page.getByRole('button', { name: /accepteer cookies/i }).first(),
    page.locator('button, a').filter({ hasText: /^\s*accepteer cookies\s*$/i }).first(),
  ];
  let clicked = 0;
  for (let round = 0; round < 3; round++) {
    let any = false;
    for (const t of targets) {
      if (await t.isVisible().catch(() => false)) { await t.click({ timeout: 3000 }).catch(() => {}); any = true; clicked++; await sleep(500); }
    }
    if (!any) break;
  }
  if (clicked) log('login', 'info', 'toestemming/cookies weggeklikt');
  return clicked;
}

// Where the widget's checkbox is, in viewport coordinates (left edge, vertically centred), or
// null. Prefers the real iframe: page.frames() also lists frames inside a closed shadow root,
// and frameElement() can still measure them. Fallback: the widget is a 300px box centred in the
// container from readCaptcha (the container itself is much wider, seen live: 696px).
export async function captchaClickPoint(page) {
  for (const f of page.frames()) {
    if (!/challenges\.cloudflare\.com|hcaptcha\.com/.test(f.url())) continue;
    const el = await f.frameElement().catch(() => null);
    const b = el && await el.boundingBox().catch(() => null);
    if (b && b.width >= 100 && b.height >= 40) return { x: b.x + 24, y: b.y + b.height / 2 };
  }
  const { box } = await readCaptcha(page);
  if (!box) return null;
  return { x: box.x + Math.max(0, (box.width - 300) / 2) + 24, y: box.y + box.height / 2 };
}

// Clicks the widget's checkbox, scrolling it into view first because the coordinates only work
// inside the viewport. Returns true if something was clicked.
async function clickCaptchaBox(page) {
  try {
    await dismissConsent(page);
    let p = await captchaClickPoint(page);
    if (!p) return false;
    const vh = await page.evaluate(() => window.innerHeight);
    if (p.y < 40 || p.y > vh - 40) {
      await page.evaluate((dy) => window.scrollBy(0, dy), p.y - vh / 2);
      await sleep(200);
      p = await captchaClickPoint(page);
      if (!p) return false;
    }
    await page.mouse.click(p.x, p.y);
    return true;
  } catch (e) { return false; }
}

async function waitForCloudflare(page) {
  for (let i = 0; i < 30 && /moment|geduld|robot/i.test(await page.title().catch(() => '')); i++) await sleep(1000);
}

// Logs in through the site's own form. The login request body is encrypted client-side
// ({"requestBody": "..."}), so it can't be replayed from Node — the page has to do it.
// Form markup confirmed live: input#username, input#password, <button type="submit">Log in</button>.
// No waitForLoadState('networkidle') anywhere: leet.city keeps a radio stream open, so the
// network never goes idle — waits target concrete elements instead.
export async function ensureLoggedIn(page, creds) {
  await page.goto(LEET + '/', { waitUntil: 'domcontentloaded' });
  await waitForCloudflare(page);
  const st = await loginState(page);
  // The saved login may still be fine: logging in again here only leads to more checks
  if (st.check) throw new Error('HTTP 403 robotcontrole van Leet — de bewaarde login blijft staan');
  if (st.down) throw new Error(st.down); // a new login doesn't help against that
  const already = st.name;
  if (already) { log('login', 'info', 'al ingelogd als', already); return already; }
  if (!creds || !creds.username || !creds.password) throw new Error('niet ingelogd en geen naam/wachtwoord ingevuld in de GUI');

  log('login', 'info', 'niet ingelogd (' + st.why + ') — inloggen als', creds.username);
  // Every /api/auth/login answer is queued; the loop below reacts to each one in turn.
  // Observed live (2026-10-31): 409 CAPTCHA (the page solves it itself and re-posts within a
  // second in the user's Brave) -> 409 PIN (input[name="pincode"] appears, same "Log in"
  // button) -> 200 + accessToken and a redirect to /me. Accounts without a PIN go straight
  // from the password (or captcha) to 200.
  const answers = [];
  const onResp = async (r) => {
    if (!r.url().includes('/api/auth/login')) return;
    // Logged in: the page moves on at once and its text can no longer be read (that waited 90 s for nothing)
    if (r.status() === 200) { answers.push({ status: 200, body: '' }); return; }
    let body = ''; try { body = await r.text(); } catch (e) {}
    answers.push({ status: r.status(), body });
  };
  const nextAnswer = async (ms) => {
    for (let waited = 0; waited < ms; waited += 250) { if (answers.length) return answers.shift(); await sleep(250); }
    return null;
  };
  let usedToken = '';
  const clickLogin = async (fallbackInput) => {
    usedToken = (await readCaptcha(page)).token;
    const btn = page.locator('form button[type="submit"]', { hasText: /log in/i }).first();
    if (!(await btn.count())) return fallbackInput.press('Enter');
    // A consent layer can pop up at any moment and swallow the click — clear it, then click;
    // if the click still can't land, clear again and fall back to Enter in the field.
    await dismissConsent(page);
    try { await btn.click({ timeout: 8000 }); }
    catch (e) { await dismissConsent(page); await btn.click({ timeout: 8000 }).catch(() => fallbackInput.press('Enter')); }
  };
  page.on('response', onResp);
  try {
    await dismissConsent(page);
    const user = page.locator('input#username');
    const pass = page.locator('input#password');
    await pass.waitFor({ timeout: 15000 });
    await user.fill(creds.username);
    await pass.fill(creds.password);
    await clickLogin(pass);

    let pinSent = false;
    let captchaRounds = 0;
    for (;;) {
      const a = await nextAnswer(90000); // captcha solving can take a while
      if (!a) throw new Error('geen (nieuw) antwoord op het inlogverzoek binnen 90s — captcha niet opgelost?');
      if (a.status === 200) break;
      let msg = a.body.slice(0, 80);
      try { msg = JSON.parse(a.body).message || msg; } catch (e) { /* not JSON — keep raw text */ }
      if (a.status === 409 && /CAPTCHA/i.test(msg)) {
        // The captcha only appears after the first "Log in" click; once the browser has
        // solved it, "Log in" has to be clicked AGAIN (confirmed by the user) — the page
        // doesn't re-post by itself.
        if (++captchaRounds > 5) throw new Error('captcha blijft terugkomen na 5 pogingen');
        log('login', 'info', 'captcha gevraagd — wachten tot hij opgelost is, dan opnieuw "Log in"');
        await waitForCaptchaSolved(page, { used: usedToken });
        await clickLogin(pinSent ? page.locator('input[name="pincode"]') : pass);
        continue;
      }
      if (a.status === 409 && /PIN/i.test(msg)) {
        if (pinSent) throw new Error('pincode geweigerd — klopt de PIN in de GUI?');
        if (!creds.pin) throw new Error('dit account vraagt een pincode, maar er is geen PIN ingevuld in de GUI');
        log('login', 'info', 'pincode gevraagd — invullen');
        const pin = page.locator('input[name="pincode"]');
        await pin.waitFor({ timeout: 10000 });
        await pin.fill(String(creds.pin));
        // The widget can reset after the previous answer: give it a moment, then don't send the
        // PIN with an empty widget.
        await sleep(1500);
        await waitForCaptchaSolved(page, { noFieldMs: 2000 });
        await clickLogin(pin);
        pinSent = true;
        continue;
      }
      throw new Error('inloggen mislukt: HTTP ' + a.status + ' ' + msg);
    }
  } finally {
    page.off('response', onResp);
  }
  await sleep(1500);
  const who = await whoAmI(page);
  if (!who) throw new Error('inloggen leek te lukken, maar /api/auth/data zegt nog steeds niet ingelogd');
  log('login', 'info', 'ingelogd als', who);
  return who;
}

// Opens the article, clicks "Inzendformulier", types the name into input[name="qid-0"] and
// sends it. dryRun: fill everything in but don't press send — for testing safely.
// Returns { ok, status, detail }.
export async function submitPokemonAnswer(context, article, name, creds, opts = {}) {
  const page = await context.newPage();
  const posts = [];
  page.on('response', async (r) => {
    if (r.request().method() === 'GET' || !/leet\.city\/api\//.test(r.url()) || /auth\/login/.test(r.url())) return;
    let body = ''; try { body = (await r.text()).slice(0, 300); } catch (e) {}
    posts.push({ status: r.status(), url: r.url(), body });
  });
  const openArticle = async () => {
    await page.goto(articleUrl(article), { waitUntil: 'domcontentloaded' });
    await waitForCloudflare(page);
  };
  // The "Inzendformulier" button, waiting up to ms; null if it never shows.
  const findFormButton = async (ms) => {
    const btn = page.getByRole('button', { name: /inzendformulier/i }).first();
    try { await btn.waitFor({ state: 'visible', timeout: ms }); return btn; } catch (e) { return null; }
  };
  try {
    // Straight to the article (no detour via the homepage — right after a fresh login that
    // detour once left the article without its form button). Log in only if needed.
    await openArticle();
    if (!(await whoAmI(page))) {
      await ensureLoggedIn(page, creds);
      await openArticle();
    }
    let formBtn = await findFormButton(15000);
    if (!formBtn) {
      log('submit', 'warn', 'knop "Inzendformulier" niet gevonden — pagina herladen en opnieuw proberen');
      await openArticle();
      formBtn = await findFormButton(20000);
    }
    if (!formBtn) {
      await page.screenshot({ path: ERROR_SHOT, fullPage: true }).catch(() => {});
      throw new Error('knop "Inzendformulier" niet gevonden op het artikel (screenshot: submit-fout.png in de scanner-map)');
    }
    await formBtn.click();
    const input = page.locator('input[name="qid-0"]');
    await input.waitFor({ timeout: 10000 });
    await input.fill(name);
    log('submit', 'info', 'naam ingevuld:', name);

    if (opts.dryRun) {
      log('submit', 'info', 'TESTMODUS — formulier ingevuld maar niet verstuurd');
      await sleep(3000);
      return { ok: true, status: 'test', detail: 'ingevuld, niet verstuurd (testmodus)' };
    }

    // Send button: confirmed live as <button type="submit">Verstuur</button> inside the dialog
    // that holds the input. Fallbacks: any submit button there, a "versturen"-like button, Enter.
    const dialog = page.locator('[role="dialog"]').filter({ has: input }).first();
    const scope = (await dialog.count()) ? dialog : page;
    let send = scope.locator('button[type="submit"]', { hasText: /verstuur/i }).first();
    if (!(await send.count())) send = scope.locator('button[type="submit"]').first();
    if (!(await send.count())) send = scope.getByRole('button', { name: /verstu|verzend|inzend|stuur|submit|indienen|bevestig/i }).first();
    const before = posts.length;
    if (await send.count()) await send.click(); else await input.press('Enter');

    for (let i = 0; i < 20 && posts.length === before; i++) await sleep(500);
    const resp = posts[posts.length - 1];
    if (!resp || posts.length === before) {
      return { ok: false, status: 'unknown', detail: 'verstuurd, maar geen antwoord van de server gezien — controleer het artikel zelf' };
    }
    const ok = resp.status >= 200 && resp.status < 300;
    log('submit', ok ? 'info' : 'warn', 'server antwoordde', resp.status, resp.url, resp.body);
    return { ok, status: resp.status, detail: resp.body };
  } finally {
    await page.close().catch(() => {});
  }
}

// ── Browser ─────────────────────────────────────────────────────────────────────────────────
export function findBraveExecutable() {
  if (process.env.BRAVE_PATH && fs.existsSync(process.env.BRAVE_PATH)) return process.env.BRAVE_PATH;
  const candidates = [
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe' : null,
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/brave-browser',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

export const CDP_URL = 'http://127.0.0.1:9222';

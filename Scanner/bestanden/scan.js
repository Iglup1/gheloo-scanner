// Standalone local ruilwaarde scanner (command-line version) — runs on a real browser via
// Playwright instead of through the VM's paid residential proxy (ruilwaarde-proxy-scan), which
// started getting HTTP 407 from the proxy provider itself. A genuine browser tab passes
// Cloudflare the same way the real ruilwaarde page does — no proxy needed.
//
// For the GUI version (two tabs: news + Catch the Pokémon auto-submit, and the ruilwaarde scan)
// use `npm run gui` / start-gui.vbs instead (app.js). Both share lib.js.
//
// Two ways to get that "real browser tab":
//
// A) --attach (recommended) — connects to a Brave/Chrome window YOU already have open. Start
//    Brave yourself with remote debugging on (once per boot):
//      "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --remote-debugging-port=9222
//    then:  node scan.js --attach --loop
//
// B) --login (standalone) — Playwright owns a separate browser profile in ./browser-profile/:
//      node scan.js --login   (headed window: let leet.city finish loading, press Enter)
//    Reused headless on every later `node scan.js` run.
//
// Run once:              node scan.js [--attach]
// Run forever (30 min):  node scan.js --loop [--attach]
import { chromium } from 'playwright';
import readline from 'node:readline';
import * as L from './lib.js';

const SCAN_INTERVAL_MS = 30 * 60 * 1000;      // matches the VM's own schedule
const NEWS_CHECK_INTERVAL_MS = 2 * 60 * 1000; // news check, 24/7, independent of the scan cycle
const MIN_POKEMON_CONFIDENCE = 0.5;           // below this the matcher grabbed the wrong image

L.log('config', 'info', 'Discord:', L.discordConfigured() ? 'token + channel id loaded' : 'NOT configured (.env missing or incomplete) — news only logged');
L.log('config', 'info', 'build: shared-lib v4 (GUI + CLI)'); // bump whenever this changes, to confirm a deployed copy is current

// CLI keeps its original behaviour: identify + Discord only, no auto-submit (that's GUI-only).
async function maybeAnnouncePokemonCatch(context, page, article) {
  if (!L.isPokemonCatchArticle(article.title)) return;
  try {
    const imgUrl = await L.fetchSilhouetteUrl(page, article);
    if (!imgUrl) { L.log('pokemon', 'warn', article.title, '- no image found in article body'); return; }
    const match = await L.identifyPokemon(context, imgUrl);
    if (!match) { L.log('pokemon', 'warn', article.title, '- could not identify'); return; }
    L.log('pokemon', 'info', article.title, '->', match.name, Math.round(match.confidence * 100) + '%');
    if (match.confidence < MIN_POKEMON_CONFIDENCE) {
      L.log('pokemon', 'warn', article.title, '- confidence too low, not posting — see', imgUrl);
      return;
    }
    await L.postPokemonCatchToDiscord(imgUrl, match);
  } catch (e) {
    L.log('pokemon', 'warn', 'handling failed for', article.title, ':', e.message);
  }
}

// First ever run: prime the last-seen baseline silently, but send the latest 3 once as a
// preview so the Discord formatting can be checked.
async function primeSeenNews(context, page) {
  let lastSeenId = L.loadLastSeenNewsId();
  if (lastSeenId > 0) return lastSeenId;
  const articles = await L.fetchNewsArticles(page);
  lastSeenId = articles.reduce((max, a) => Math.max(max, a.id), 0);
  L.saveLastSeenNewsId(lastSeenId);
  L.log('news', 'info', 'baseline: latest id is', lastSeenId, '— sending the latest 3 as a preview');
  for (const a of articles.slice(0, 3)) { await L.postNewsToDiscord(a); await maybeAnnouncePokemonCatch(context, page, a); }
  return lastSeenId;
}

async function checkNews(context, page, lastSeenIdRef) {
  let articles;
  try { articles = await L.fetchNewsArticles(page); } catch (e) { L.log('news', 'warn', 'check failed:', e.message); return; }
  const fresh = articles.filter((a) => a.id > lastSeenIdRef.value).sort((a, b) => a.id - b.id);
  for (const a of fresh) {
    L.log('news', 'info', 'NIEUW:', a.title, '->', L.articleUrl(a));
    await L.postNewsToDiscord(a, { everyone: L.isPokemonCatchArticle(a.title) });
    await maybeAnnouncePokemonCatch(context, page, a);
  }
  if (fresh.length) { lastSeenIdRef.value = fresh[fresh.length - 1].id; L.saveLastSeenNewsId(lastSeenIdRef.value); }
}

function startNewsWatcher(context, page, lastSeenIdRef) {
  (async () => {
    while (true) {
      await L.sleep(NEWS_CHECK_INTERVAL_MS);
      try { await checkNews(context, page, lastSeenIdRef); } catch (e) { L.log('news', 'warn', 'watcher tick crashed:', e.message); }
    }
  })();
}

function waitForEnter(prompt) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(prompt, () => { rl.close(); resolve(); }));
}

async function main() {
  const args = process.argv.slice(2);
  const doLogin = args.includes('--login');
  const attach = args.includes('--attach');
  const loop = args.includes('--loop');

  let context, page, ownsPage;
  if (attach) {
    L.log('browser', 'info', 'connecting to your own already-running Brave/Chrome at', L.CDP_URL);
    let browser;
    try {
      browser = await chromium.connectOverCDP(L.CDP_URL);
    } catch (e) {
      console.error('[browser] could not connect:', e.message);
      console.error('Start Brave yourself first with remote debugging enabled, e.g.:');
      console.error('  "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe" --remote-debugging-port=9222');
      process.exit(1);
    }
    context = browser.contexts()[0] || await browser.newContext();
    page = await context.newPage(); // our own tab — your other tabs stay untouched
    ownsPage = true;
  } else {
    const bravePath = L.findBraveExecutable();
    L.log('browser', 'info', 'using', bravePath ? 'Brave at ' + bravePath : "Playwright's bundled Chromium (set BRAVE_PATH in .env)");
    context = await chromium.launchPersistentContext(L.PROFILE_DIR, {
      headless: !doLogin, viewport: { width: 1280, height: 900 }, ...(bravePath ? { executablePath: bravePath } : {}),
    });
    page = context.pages()[0] || await context.newPage();
    ownsPage = false;
    if (doLogin) {
      await page.goto(L.LEET + '/');
      await waitForEnter('Press Enter once the page has fully loaded... ');
      L.log('browser', 'info', 'Session saved to', L.PROFILE_DIR, '— run again without --login from now on.');
      await context.close();
      return;
    }
  }

  async function cleanup() {
    if (ownsPage) await page.close().catch(() => {});
    else await context.close().catch(() => {});
  }

  await L.muteRadio(page);
  await page.goto(L.HOME_URL, { waitUntil: 'domcontentloaded' });
  const lastSeenIdRef = { value: await primeSeenNews(context, page) };

  async function tick() {
    L.log('scan', 'info', 'run started', new Date().toISOString());
    const results = await L.runFullScan(page);
    L.log('scan', 'info', 'run finished', new Date().toISOString(), results);
  }

  if (!loop) { await tick(); await cleanup(); return; }

  L.log('news', 'info', 'watching for new articles every', NEWS_CHECK_INTERVAL_MS / 60000, 'min, 24/7');
  startNewsWatcher(context, page, lastSeenIdRef);
  while (true) {
    try { await tick(); } catch (e) { L.log('scan', 'error', 'run crashed:', e.message); }
    L.log('scan', 'info', 'sleeping', SCAN_INTERVAL_MS / 60000, 'min until next run');
    await L.sleep(SCAN_INTERVAL_MS);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });

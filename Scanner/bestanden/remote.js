// Remote control via scanner.databin.uk (user, 2026-11-02). Opt-in per profile: the scanner
// connects OUT to the relay on the VM (no open port on this PC), pushes its GUI state + log
// lines and long-polls for button clicks. This scanner profile is a SUB profile ("main pc",
// "mini pc") of a MAIN profile ("kenjy") + password; on the site you log in with the main
// profile and control every sub profile from one place. Plain HTTPS (fetch), no deps.
import os from 'node:os';
import crypto from 'node:crypto';
import fs from 'node:fs';

export const RELAY_URL = process.env.SCANNER_RELAY_URL || 'https://scanner.databin.uk';
// Create (kind 'register') or check ('check') a main profile on the relay; returns its name.
export async function account(kind, main, password) {
  main = String(main || '').trim();
  if (!/^[A-Za-z0-9 _-]{2,32}$/.test(main)) throw new Error('Accountnaam: 2-32 tekens, letters, cijfers, spatie, - en _');
  if (String(password || '').length < 6) throw new Error('Wachtwoord: minstens 6 tekens');
  let r;
  try { r = await fetch(RELAY_URL + '/agent/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ main, password }), signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new Error('scanner.databin.uk niet bereikbaar'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j.main || main;
}

// Never from the site: showing stored passwords, quitting (can't be restarted remotely),
// opening things on this PC's screen, switching/creating profiles (that drops the connection).
const BLOCKED = new Set(['farm/reveal', 'farm/pool-reveal', 'app/quit', 'debug/open', 'profile/select', 'profile/create', 'profile/rename', 'remote/register', 'remote/login', 'remote/logout', 'farm/scout-code']);
// The relay refuses these from the browser (/pc/<id>/api/remote/*), it only sends them itself
// for "Verplaats" (moving a farm account to another sub profile).
const RELAY_ONLY = new Set(['remote/farm-export', 'remote/farm-remove', 'remote/farm-import']);
const PUSH_MS = 1000, HEARTBEAT_MS = 5000; // heartbeat also refreshes othersVpn

// ── Vault: farm-account logins, end-to-end encrypted (user, 2026-11-02) ──
// So a farm account can be moved to another sub profile while its current PC is OFF, every
// scanner pushes its farm accounts as AES-256-GCM blobs. The key comes from the account
// (main profile) password, which only the scanners know — the relay stores blobs it can't read.
const _keys = new Map();
function vaultKey(main, password) {
  const id = String(main).toLowerCase() + '|' + password;
  if (!_keys.has(id)) _keys.set(id, crypto.scryptSync(String(password), 'gheloo-vault|' + String(main).toLowerCase(), 32));
  return _keys.get(id);
}
export function vaultSeal(main, password, obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', vaultKey(main, password), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
export function vaultOpen(main, password, blob) {
  const b = Buffer.from(String(blob), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', vaultKey(main, password), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
}

// getConfig(): { enabled, main, password, sub }; getState(); getLogs() (current buffer); guiFile;
// getVault() -> [farm account objects incl. password]; runAction(name, body) -> data;
// log(level, ...); onStatus({ connected, error }).
export function createRemote({ getConfig, getState, getLogs, getVault, guiFile, runAction, log, onStatus, onSein, port }) {
  let running = false, gen = 0;
  let pendingLogs = [], lastStateJson = '', lastPush = 0, needFull = true, dirty = false, lastVault = '';
  let status = { connected: false, error: null };
  let othersVpn = []; // [{ cc, ip, sub, username }] of the OTHER online sub profiles (from the relay)
  const setStatus = (s) => { if (s.connected !== status.connected || s.error !== status.error) { status = s; onStatus(s); } };
  const agentId = () => crypto.createHash('sha256').update(os.hostname() + '|' + port + '|' + String(getConfig().sub).toLowerCase()).digest('hex').slice(0, 16);
  const ident = () => { const c = getConfig(); return { agent: agentId(), main: c.main, sub: c.sub, password: c.password, host: os.hostname() }; };

  async function post(path, body, ms = 20000) {
    const r = await fetch(RELAY_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  }

  async function pushLoop(myGen) {
    while (running && myGen === gen) {
      const now = Date.now();
      if (dirty || needFull || pendingLogs.length || now - lastPush >= HEARTBEAT_MS) {
        const body = ident();
        const full = needFull;
        const st = getState();
        const sj = JSON.stringify(Object.assign({}, st, { now: 0 })); // "now" alone is no change
        if (full || sj !== lastStateJson) body.state = st;
        if (full) { body.logs = getLogs(); body.full = true; try { body.gui = fs.readFileSync(guiFile, 'utf8'); } catch (e) {} }
        else if (pendingLogs.length) body.logs = pendingLogs;
        // vault only when the accounts changed (compared in plain text; blobs differ every seal)
        const vaccs = getVault ? getVault() : [];
        const vj = JSON.stringify(vaccs);
        if (full || vj !== lastVault) {
          const c = getConfig();
          body.vault = vaccs.map((a) => ({ username: a.username, blob: vaultSeal(c.main, c.password, a) }));
        }
        const sentLogs = pendingLogs; pendingLogs = []; dirty = false;
        try {
          const j = await post('/agent/push', body);
          lastStateJson = sj; lastPush = Date.now(); needFull = !!j.needFull;
          if (body.vault) lastVault = vj;
          othersVpn = Array.isArray(j.othersVpn) ? j.othersVpn : [];
          setStatus({ connected: true, error: null });
        } catch (e) {
          if (!full) pendingLogs = sentLogs.concat(pendingLogs).slice(-400);
          needFull = needFull || full;
          othersVpn = [];
          setStatus({ connected: false, error: e.message });
          await sleep(5000);
        }
      }
      await sleep(PUSH_MS);
    }
  }

  async function pollLoop(myGen) {
    while (running && myGen === gen) {
      try {
        const j = await post('/agent/poll', ident(), 40000);
        for (const cmd of j.commands || []) handle(cmd);
      } catch (e) { await sleep(5000); }
    }
  }

  // LTD scout: messages of the user's own browser and of the other PCs, as they come in
  let seinUp = false;
  async function seinLoop(myGen) {
    while (running && myGen === gen) {
      const stop = new AbortController();
      let quiet = null, wait = 2000;
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => stop.abort(), 40000); }; // the relay pings every 15 s
      try {
        alive();
        const r = await fetch(RELAY_URL + '/sein/stream', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ident()), signal: stop.signal });
        if (r.status === 403 || r.status === 429) wait = 120000; // the server counts wrong tries: don't hammer
        if (!r.ok) throw new Error('HTTP ' + r.status);
        seinUp = true;
        const dec = new TextDecoder(); let buf = '';
        for await (const part of r.body) {
          if (!running || myGen !== gen) break;
          alive(); buf += dec.decode(part, { stream: true });
          for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
            const ev = buf.slice(0, i); buf = buf.slice(i + 2);
            if (ev.startsWith('data: ')) { try { const d = JSON.parse(ev.slice(6)); onSein(d.src, d.m); } catch (e) { /* skip a broken line */ } }
          }
        }
      } catch (e) { /* again below */ }
      seinUp = false; clearTimeout(quiet); stop.abort();
      if (running && myGen === gen) await sleep(wait);
    }
  }

  async function handle(cmd) {
    let res;
    try {
      if (BLOCKED.has(cmd.action) || cmd.action.startsWith('tabs/') || (cmd.action.startsWith('remote/') && !RELAY_ONLY.has(cmd.action))) throw new Error('Kan niet vanaf de site');
      const body = cmd.body && typeof cmd.body === 'object' ? cmd.body : {};
      // The site may not switch remote control off / change the main profile: that cuts itself off.
      if (cmd.action === 'config') { delete body.remoteEnabled; delete body.remoteMain; delete body.remotePassword; }
      // a farm account that comes out of the vault (its own PC was offline): decrypt it here
      if (cmd.action === 'remote/farm-import' && body.blob) {
        const c = getConfig();
        try { body.account = vaultOpen(c.main, c.password, body.blob); } catch (e) { throw new Error('kan de login niet ontsleutelen (ander wachtwoord?)'); }
        delete body.blob;
      }
      log('info', 'vanaf de site:', cmd.action + (cmd.body && cmd.body.username ? ' ' + cmd.body.username : ''));
      res = { ok: true, data: (await runAction(cmd.action, body)) ?? null };
    } catch (e) { res = { ok: false, error: String((e && e.message) || e).split('\n')[0] }; }
    try { await post('/agent/result', Object.assign(ident(), { id: cmd.id }, res)); } catch (e) { /* site times out by itself */ }
  }

  return {
    // Call after every config change: (re)starts or stops to match remoteEnabled/main/password/sub.
    sync() {
      const c = getConfig();
      const want = !!(c.enabled && c.main && c.password && c.sub);
      const key = want ? [c.main, c.password, c.sub].join('|') : '';
      if (want && running && key === this._key) return;
      gen++; running = false; this._key = key;
      if (!want) { othersVpn = []; setStatus({ connected: false, error: null }); return; }
      running = true; needFull = true; pendingLogs = [];
      pushLoop(gen); pollLoop(gen); if (onSein) seinLoop(gen);
    },
    stateChanged() { dirty = true; },
    logLine(line) { if (running && !needFull) { pendingLogs.push(line); if (pendingLogs.length > 400) pendingLogs.shift(); } },
    status: () => status,
    id: agentId,
    // What a farm account here sees goes to the other PCs too
    sein(m) { if (running && seinUp) post('/sein', Object.assign(ident(), { m }), 5000).catch(() => {}); },
    async scoutCode() { const c = getConfig(); if (!c.main || !c.password) throw new Error('Log eerst in bij Debug > Op afstand bedienen'); return (await post('/sein/code', { main: c.main, password: c.password })).code; },
    vpnTakenElsewhere: () => (running && status.connected ? othersVpn.map((v) => v.cc).filter(Boolean) : []),
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

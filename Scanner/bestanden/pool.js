// One big proxy list for all accounts, the same list on every PC (user, 2026-12-28).
//
// Every account without a proxy of its own gets a line and keeps it (same line = same IP as long as
// the provider allows). PCs don't have to talk to each other: one takes from the top half, the other
// from the bottom half, so they never meet while each has at most half a list of accounts.
import tls from 'node:tls';
import { parseProxy, Relay, used } from './proxy.js';

// Residential proxies hang on somebody's home line: measured 0.4 to 32 Mbit/s (2026-12-28).
export const MIN_MBIT = 3;
const HOST = 'speed.cloudflare.com', BYTES = 500000, MAX_MS = 6000;
// Mbit/s of a line; costs at most 0.5 MB. Throws when the proxy does not answer.
export async function measure(line) {
  const r = new Relay(line), raw = await r.tunnel(HOST, 443);
  return new Promise((ok, no) => {
    const t = tls.connect({ socket: raw, servername: HOST });
    let n = 0, first = 0;
    const start = Date.now();
    const done = () => {
      clearTimeout(timer); used.bytes += raw.bytesRead + raw.bytesWritten; t.destroy(); raw.destroy();
      n > 10000 ? ok(n * 8 / 1000 / Math.max(1, Date.now() - first)) : no(new Error('proxy te traag'));
    };
    const timer = setTimeout(done, MAX_MS);
    t.on('secureConnect', () => t.write('GET /__down?bytes=' + BYTES + ' HTTP/1.1\r\nHost: ' + HOST + '\r\nConnection: close\r\n\r\n'));
    t.on('data', (d) => { if (!first) first = Date.now(); n += d.length; });
    t.on('end', done);
    t.on('error', (e) => { clearTimeout(timer); raw.destroy(); no(new Error('proxy: ' + (e.code || e.message))); });
  });
}
// Positions in the order this PC takes them: its own half first (known slow ones last), then the rest
export function order(keys, fromBottom, slow = new Set()) {
  const all = keys.map((k, i) => i); if (fromBottom) all.reverse();
  const h = fromBottom ? Math.floor(all.length / 2) : Math.ceil(all.length / 2), own = all.slice(0, h);
  return [...own.filter((i) => !slow.has(keys[i])), ...own.filter((i) => slow.has(keys[i])), ...all.slice(h)];
}
export const ownHalf = (n, fromBottom) => (fromBottom ? Math.floor(n / 2) : Math.ceil(n / 2));

export const keyOf = (line) => { const p = parseProxy(line); return [p.host, p.port, p.user, p.pass].join('|'); };

// Pasted text -> clean list. One line with {n} becomes `count` lines; {land} alternates nl/be.
export function parsePool(text, count = 50) {
  let lines = String(text || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (lines.length === 1 && lines[0].includes('{n}')) lines = fill(lines[0], count);
  const seen = new Set(), out = [];
  lines.forEach((l, i) => {
    let k; try { k = keyOf(l); } catch (e) { throw new Error('regel ' + (i + 1) + ': ' + e.message); }
    if (!seen.has(k)) { seen.add(k); out.push(l); }
  });
  return out;
}
const fill = (t, n) => Array.from({ length: n }, (_, i) => t.replaceAll('{n}', i + 1).replaceAll('{land}', i % 2 ? 'be' : 'nl'));

// Proxies already in use, filled up to `count` with new sessions of the same provider login
export function growPool(have, count = 50) {
  const out = parsePool(have.join('\n'));
  const base = out.find((l) => /-session-[^-:]+/.test(l));
  if (!base) throw new Error('geen proxy met "session" gevonden om de lijst uit te maken — plak de lijst zelf');
  const t = base.replace(/-session-[^-:]+/, '-session-gheloolijst{n}').replace(/-country-[a-z]{2}(?=-)/, '-country-{land}');
  const keys = new Set(out.map(keyOf));
  for (const l of fill(t, count)) if (out.length < count && !keys.has(keyOf(l))) out.push(l);
  return out;
}

// Gives every switched-on account without its own proxy a line. Returns new accounts (same object
// when nothing changed). bad: keys to skip for now.
export function assign(accs, pool, fromBottom, bad = new Set(), slow = new Set()) {
  const keys = pool.map(keyOf), known = new Set(keys), used = new Set(), res = accs.slice();
  for (const a of accs) if (a.proxy) { try { used.add(keyOf(a.proxy)); } catch (e) { /* refused later */ } }
  const wants = (a) => a.enabled !== false && !a.proxy;
  const held = (a) => { try { return a.poolProxy ? keyOf(a.poolProxy) : ''; } catch (e) { return ''; } };
  const drop = (i) => { res[i] = Object.assign({}, res[i], { poolProxy: '' }); };
  // Keep what they have: accounts that are on first, then the ones that are off
  for (const on of [true, false]) accs.forEach((a, i) => {
    if (!a.poolProxy || wants(a) !== on) return;
    const k = held(a);
    if (a.proxy || !known.has(k) || used.has(k) || (on && bad.has(k))) drop(i); else used.add(k);
  });
  const take = order(keys, fromBottom, slow);
  res.forEach((a, i) => {
    if (!wants(a) || a.poolProxy) return;
    let n = take.find((x) => !used.has(keys[x]) && !bad.has(keys[x]));
    if (n === undefined) { // full: take the line of an account that is off
      const j = res.findIndex((x) => x.enabled === false && x.poolProxy && !bad.has(held(x)));
      if (j < 0) return;
      n = keys.indexOf(held(res[j])); drop(j);
    }
    used.add(keys[n]); res[i] = Object.assign({}, res[i], { poolProxy: pool[n] });
  });
  return res;
}

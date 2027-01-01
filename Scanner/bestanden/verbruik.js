// How much proxy traffic was used (user, 2026-12-28).
//   all PCs together: asked from Decodo itself with an API key (free, read once every few minutes)
//   this PC: what the relays here counted, kept in a file
import fs from 'node:fs';
import path from 'node:path';
import * as L from './lib.js';
import { used } from './proxy.js';

const FILE = path.join(L.STATE_DIR, 'proxy-verbruik.json');
let here = { bytes: 0, since: Date.now() };
try { here = Object.assign(here, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch (e) { /* first time */ }
// Adds what the relays counted since the last call; returns the total of this PC
export function flush() {
  if (used.bytes) {
    here.bytes += used.bytes; used.bytes = 0;
    try { fs.writeFileSync(FILE, JSON.stringify(here)); } catch (e) { /* next time */ }
  }
  return here;
}

const stamp = (d) => d.toISOString().slice(0, 10) + ' 00:00:00';
// Bytes used by the whole Decodo account since `from` (yyyy-mm-dd)
export async function decodoUsed(key, from) {
  let r;
  try {
    r = await fetch(process.env.DECODO_URL || 'https://api.decodo.com/api/v2/statistics/traffic', {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: key, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ proxyType: 'residential_proxies', startDate: from + ' 00:00:00', endDate: stamp(new Date(Date.now() + 86400000)), groupBy: 'day', limit: 500, page: 1, sortBy: 'grouping_key', sortOrder: 'asc' }),
    });
  } catch (e) { throw new Error('Decodo niet bereikbaar'); }
  if (r.status === 401 || r.status === 403) throw new Error('Decodo weigert de API-sleutel');
  if (r.status === 429) throw new Error('Decodo: even te vaak gevraagd');
  if (!r.ok) throw new Error('Decodo antwoordt met HTTP ' + r.status);
  const j = await r.json().catch(() => null), n = Number(j && j.metadata && j.metadata.totals && j.metadata.totals.total_rx_tx);
  if (!Number.isFinite(n)) throw new Error('Decodo gaf geen verbruik terug');
  return n;
}

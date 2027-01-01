// Tells the scanner which player is logged in in this window, so a farm account with that name waits.
let was = null;
async function wie() {
  let tok = null;
  try { tok = localStorage.getItem('browser_token'); } catch (e) { return; }
  const now = location.pathname + '|' + tok;
  if (now === was) return;
  const r = await fetch('/api/auth/data', { headers: Object.assign({ Accept: 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}), credentials: 'same-origin', cache: 'no-store' });
  let naam = '';
  if (r.ok) naam = String((await r.json()).username || '');
  else if (r.status !== 401) { was = now; return; } // robot check or site trouble: says nothing about the login
  await chrome.runtime.sendMessage({ naam });
  was = now;
}
wie().catch(() => {});
setInterval(() => wie().catch(() => {}), 5000);

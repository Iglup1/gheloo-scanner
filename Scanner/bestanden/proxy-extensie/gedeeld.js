// Shared by the panel and the background: talks to the scanner's relay of this window
let _set = null;
async function vraag(pad, post) {
  if (!_set) _set = await (await fetch(chrome.runtime.getURL('instelling.json'))).json();
  const r = await fetch(_set.url + pad, { method: post ? 'POST' : 'GET', headers: { 'X-Sleutel': _set.key }, cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
// The button itself shows the state: country = on, red UIT = sites see your own IP, ! = no connection
function merk(s) {
  const [t, k] = !s ? ['!', '#E5484D'] : !s.on ? ['UIT', '#E5484D'] : s.ip ? [s.land || 'AAN', '#2E9E5B'] : ['!', '#D9822B'];
  chrome.action.setBadgeText({ text: t });
  chrome.action.setBadgeBackgroundColor({ color: k });
  chrome.action.setBadgeTextColor({ color: '#fff' });
  chrome.action.setTitle({ title: !s ? 'Scanner is dicht: geen internet in dit venster' : s.on ? 'Proxy aan' + (s.ip ? ': ' + s.ip : '') : 'Proxy UIT: sites zien je eigen IP' });
}

importScripts('gedeeld.js');
const kijk = async () => {
  await vraag('/').then(merk, () => merk(null));
  // No Leet page open any more: nobody plays in this window
  const open = await chrome.tabs.query({ url: 'https://www.leet.city/*' });
  if (!open.length) await vraag('/naam?n=', true).catch(() => {});
};
chrome.runtime.onMessage.addListener((m, van, klaar) => {
  if (!m || typeof m.naam !== 'string' || van.id !== chrome.runtime.id) return;
  vraag('/naam?n=' + encodeURIComponent(m.naam), true).then(() => klaar(true), () => klaar(false));
  return true;
});
chrome.alarms.create('kijk', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(kijk);
chrome.runtime.onStartup.addListener(kijk);
chrome.runtime.onInstalled.addListener(kijk);
kijk();

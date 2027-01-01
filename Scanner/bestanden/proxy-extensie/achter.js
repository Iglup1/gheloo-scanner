importScripts('gedeeld.js');
const kijk = () => vraag('/').then(merk, () => merk(null));
chrome.alarms.create('kijk', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(kijk);
chrome.runtime.onStartup.addListener(kijk);
chrome.runtime.onInstalled.addListener(kijk);
kijk();

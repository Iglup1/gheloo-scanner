// Eigen reeksen: in Leets personaliseer-venster (frames, banners, trails, aura's) zelf een volgorde
// samenstellen die achter elkaar gedragen wordt; iedereen ziet het. Staat paars bovenaan elk rooster.
// LET OP: "dragen" is bij Leet hetzelfde pakket als "kopen". Er gaan dus alleen id's uit die de
// server in zijn eigen lijst als gekocht meldt (of 0 = uit).
(function () {
  if (window.__ghk_uit && window.__ghk_uit('reeksen', 'auraeffecten')) return; // hidden in the menu = off
  'use strict';
  if (window.__ghk_reeks) return;
  const MIN_MS = 70;

  // ---------- gedeelde rem ----------
  // Alle wisselaars (aura, frame, banner, trail, achtergrondkleur) sturen hierdoor: samen nooit vaker
  // dan 1 pakket per MIN_MS. Per soort telt alleen de nieuwste stand, dus er ontstaat geen wachtrij.
  const wacht = new Map(); let vorige = 0, remT = 0;
  function rem() {
    remT = 0;
    if (!wacht.size) return;
    const nog = vorige + MIN_MS - performance.now();
    if (nog > 0) { remT = setTimeout(rem, nog); return; }
    const [k, f] = wacht.entries().next().value;
    wacht.delete(k); vorige = performance.now();
    try { f(); } catch (_) {}
    if (wacht.size) remT = setTimeout(rem, MIN_MS);
  }
  window.__ghk_rem = (soort, f) => { wacht.set(soort, f); if (!remT) rem(); };

  // ---------- gegevens ----------
  const T = {
    frames: { vraag: 437, in: 430, draag: 438, wat: 'frames' },
    banners: { vraag: 439, in: 431, draag: 440, wat: 'banners' },
    trails: { vraag: 441, in: 432, draag: 442, wat: 'trails' },
    auras: { vraag: 443, in: 433, draag: 444, wat: 'aura\u2019s' },
  };
  const VELD = { frames: 'frame', banners: 'banner', trails: 'trail', auras: 'aura' };
  const KEY = '__ghk_reeksen';
  const st = { frames: [], banners: [], trails: [], auras: [], samen: { frames: '', banners: '', trails: '', auras: '', kleur: false, ms: 400, open: false } };
  const SOORTEN = Object.keys(T);
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  st.samen = Object.assign({ frames: '', banners: '', trails: '', auras: '', kleur: false, ms: 400, open: false }, st.samen);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) {} };
  for (const k in T) Object.assign(T[k], { lijst: [], bezit: null, speelt: null, timer: 0, i: -1, terug: 0, plaatje: {} });
  const nu = {};   // wat je nu draagt, volgens de server

  function lijstUit(raw) {
    const dv = new DataView(raw), out = []; let o = 10;
    for (let n = dv.getInt32(6); n > 0; n--) {
      const id = dv.getInt32(o), len = dv.getUint16(o + 4), naam = new TextDecoder().decode(new Uint8Array(raw, o + 6, len));
      o += 6 + len + 8;
      out.push({ id, naam, heb: dv.getUint8(o) === 1 }); o++;
    }
    return out;
  }
  function onIn(p) {
    if (p.direction !== 'IN' || !p.raw) return;
    for (const k in T) if (T[k].in === p.header) {
      try { T[k].lijst = lijstUit(p.raw); T[k].bezit = new Set(T[k].lijst.filter(x => x.heb).map(x => x.id)); toon(); } catch (e) { console.warn('[Reeks] lijst', e); }
      return;
    }
    if (p.header !== 3920) return;
    try {   // UserChange van jezelf: index, figuur, geslacht, motto, score, banner, frame, trail, aura
      const dv = new DataView(p.raw); if (dv.getInt32(6) !== -1) return;
      let o = 10; for (let i = 0; i < 3; i++) o += 2 + dv.getUint16(o);
      o += 4; nu.banners = dv.getInt32(o); nu.frames = dv.getInt32(o + 4); nu.trails = dv.getInt32(o + 8); nu.auras = dv.getInt32(o + 12);
    } catch (_) {}
  }
  function draagtNu(k) {
    if (nu[k] !== undefined) return nu[k];
    return eigenUser()[VELD[k]] || 0;
  }
  function eigenUser() { try { return Object.values(window.Room.users).find(x => (x.name || x.username) === window._selfName) || {}; } catch (_) { return {}; } }

  // ---------- spelen ----------
  function stuur(k, id) {
    const t = T[k];
    if (id !== 0 && !(t.bezit && t.bezit.has(id))) return;   // nooit per ongeluk kopen
    window.__ghk_rem(k, () => window.sendPacket('OUT', t.draag, '{i:' + id + '}'));
  }
  const vind = (k, id) => st[k].find(r => r.id === id);
  const speelbaar = (k, r) => !!T[k].bezit && r.rij.length > 0 && r.rij.every(id => !id || T[k].bezit.has(id));
  // Zet soort k op stap n van zijn reeks (zonder n: gewoon de volgende).
  function zet(k, n) {
    const t = T[k], r = vind(k, t.speelt);
    if (!r || !r.rij.length) { stop(k); return false; }
    const l = r.rij.length === 1 ? [r.rij[0], 0] : r.rij;   // 1 ding: om en om met uit, anders gebeurt er niets
    if (r.mix && l.length > 2) { let x; do x = Math.floor(Math.random() * l.length); while (x === t.i); t.i = x; }
    else t.i = (n === undefined ? t.i + 1 : n) % l.length;
    const id = l[t.i];
    if (id !== t.laatst) { t.laatst = id; stuur(k, id); }
    return true;
  }
  function tik(k) {
    if (zet(k)) T[k].timer = setTimeout(tik, Math.max(MIN_MS, vind(k, T[k].speelt).ms), k);
  }
  function klaarzetten(k, id, samen) {   // onthoudt wat je droeg en maakt de soort vrij
    const t = T[k], A = window.__ghk_aura;
    let terug = null;
    if (k === 'auras' && A && A.wisselt) { terug = A.st.terug || 0; A.stop(true); }
    // net gestopt: het oude is nog niet terug, dus niet de tussenstand onthouden
    if (t.speelt === null && performance.now() - (t.gestopt || -1e9) > 1500) t.terug = terug === null ? draagtNu(k) : terug;
    clearTimeout(t.timer); t.speelt = id; t.i = -1; t.laatst = null; t.samen = samen;
  }
  function start(k, id) {
    const r = vind(k, id);
    if (!r || !speelbaar(k, r)) return;
    klaarzetten(k, id, false); tik(k); toon();
  }
  function stop(k, stil) {
    const t = T[k]; if (t.speelt === null) return;
    clearTimeout(t.timer); t.speelt = null; t.samen = false; t.gestopt = performance.now();
    if (!stil) setTimeout(() => { if (t.speelt === null) stuur(k, t.terug); }, 350);
    toon();
  }

  // ---------- samen ----------
  // Een klok voor alle soorten: elke tel gaan frame, banner, trail en aura samen een stap verder.
  // De rem stuurt ze 70 ms na elkaar, dus een tel duurt minstens 70 ms x het aantal soorten.
  // Gheloo-aurashows ("show:id") en de achtergrondkleur houden hun eigen ritme en lopen ernaast.
  let samenT = 0, samenN = 0;
  const inMaat = () => SOORTEN.filter(k => T[k].samen && T[k].speelt !== null);
  // Alles wat nu wisselt telt, ook wat los gestart is: 'Stop alles' stopt het dan ook echt allemaal.
  const samenAan = () => SOORTEN.some(k => T[k].speelt !== null) || !!(window.__ghk_aura && window.__ghk_aura.wisselt) || !!(window.__ghk_regenboog && window.__ghk_regenboog.aan);
  function samenTik() {
    const l = inMaat(); samenT = 0;
    if (!l.length) return;
    l.forEach(k => zet(k, samenN)); samenN++;
    samenT = setTimeout(samenTik, Math.max(st.samen.ms, MIN_MS * l.length));
  }
  function samenStart() {
    const niet = [], A = window.__ghk_aura, K = window.__ghk_regenboog; let n = 0;
    for (const k of SOORTEN) {
      const w = String(st.samen[k] || ''); if (!w) continue;
      if (w.startsWith('show:')) {
        if (A) { stop(k, true); A.start(w.slice(5)); if (A.wisselt) { n++; continue; } }
        niet.push(T[k].wat); continue;
      }
      const r = vind(k, +w);
      if (!r || !speelbaar(k, r)) { niet.push(T[k].wat); continue; }
      klaarzetten(k, r.id, true); n++;
    }
    if (st.samen.kleur && K) {
      if (!K.st.eigen) { const c = eigenUser().profileColor || ''; K.st.eigen = /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#3d3d3d'; }
      K.start(); if (K.aan) n++; else niet.push('achtergrond');
    }
    clearTimeout(samenT); samenN = 0; samenTik();
    if (niet.length) meld('Lukt niet: ' + niet.join(', ') + ' (leeg of niet gekocht).');
    else if (!n) meld('Kies eerst wat samen moet lopen.');
    toon();
  }
  function samenStop() {
    clearTimeout(samenT); samenT = 0;
    SOORTEN.forEach(k => stop(k));
    if (window.__ghk_aura && window.__ghk_aura.wisselt) window.__ghk_aura.stop();
    if (window.__ghk_regenboog && window.__ghk_regenboog.aan) window.__ghk_regenboog.stop();
    toon(); balk();
  }

  // ---------- stopknop die altijd in beeld is ----------
  // Zolang er iets wisselt staat onderaan een klein balkje, ook als het personaliseer-venster dicht is.
  let stopBalk = null, stond = '';
  function balk() {
    const aan = samenAan();
    if (aan && !stopBalk) {
      stopBalk = document.createElement('div'); stopBalk.id = '__ghk_reeksbalk';
      stopBalk.style.cssText = 'position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:1000;display:flex;align-items:center;gap:10px;padding:6px 6px 6px 14px;border-radius:10px;background:var(--ghk-venster,#12131a);color:var(--ghk-tekst,#eceefb);box-shadow:0 6px 20px rgba(0,0,0,.45);font:12px system-ui;user-select:none';
      stopBalk.innerHTML = '<span></span><button type="button" style="border:0;border-radius:7px;padding:6px 12px;background:' + ROOD + ';color:#fff;font:600 12px system-ui;cursor:pointer">Stop alles</button>';
      stopBalk.lastChild.addEventListener('click', samenStop);
      document.body.appendChild(stopBalk);
    }
    bewaarTerug();
    if (!stopBalk) return;
    stopBalk.style.display = aan ? 'flex' : 'none';
    const l = SOORTEN.filter(k => T[k].speelt !== null).map(k => T[k].wat);
    if (window.__ghk_aura && window.__ghk_aura.wisselt) l.push('aurashow');
    if (window.__ghk_regenboog && window.__ghk_regenboog.aan) l.push('achtergrond');
    const t = 'Wisselt: ' + l.join(', ');
    if (aan && stopBalk.firstChild.textContent !== t) stopBalk.firstChild.textContent = t;
    if (window.Gheloo && window.Gheloo.setActive) window.Gheloo.setActive('reeksen', aan);
  }
  // Wat je droeg voor het wisselen, per speler bewaard: na herladen midden in een reeks komt dat terug.
  function bewaarTerug() {
    const ik = window._selfName; if (!ik) return;
    if (!hersteld) return herstel(ik);
    const l = {};
    SOORTEN.forEach(k => { if (T[k].speelt !== null) l[k] = T[k].terug || 0; });
    if (window.__ghk_aura && window.__ghk_aura.wisselt) l.auras = window.__ghk_aura.st.terug || 0;
    const s = JSON.stringify(l); if (s === stond) return;
    stond = s; st.loopt = st.loopt || {};
    if (s === '{}') delete st.loopt[ik]; else st.loopt[ik] = l;
    save();
  }
  let hersteld = false, lijstGevraagd = false;
  function herstel(ik) {
    const l = st.loopt && st.loopt[ik], soorten = l ? Object.keys(l).filter(k => T[k]) : [];
    if (!soorten.length || samenAan()) { hersteld = true; return; }
    if (!window.Room || !window.Room.id) return;   // pas als het hotel klaar is
    if (soorten.every(k => T[k].bezit)) { soorten.forEach(k => stuur(k, l[k])); hersteld = true; return; }
    if (lijstGevraagd) return;
    lijstGevraagd = true;
    soorten.forEach(k => window.__ghk_rem('lijst_' + k, () => window.sendPacket('OUT', T[k].vraag, '')));
  }
  // Menuknop: loopt er iets, dan alles uit; anders starten wat bij Samen gekozen is.
  function schakel() {
    if (samenAan()) return samenStop();
    const mist = SOORTEN.filter(k => !T[k].bezit);
    mist.forEach(k => window.__ghk_rem('lijst_' + k, () => window.sendPacket('OUT', T[k].vraag, '')));
    setTimeout(() => {
      samenStart();
      if (!samenAan() && window.__ghk_bubble) window.__ghk_bubble('Eigen reeksen', 'Kies eerst bij Personaliseren > Samen wat moet lopen.');
    }, mist.length ? 1200 : 0);
  }

  // ---------- in het venster ----------
  let gevraagd = false, rooster = null, soort = null, open = null, doos = null, anim = 0;   // open = id van de reeks die je bewerkt
  const PAARS = 'var(--ghk-accent,#6c7cff)', GRIJS = '#3a3c4a', GROEN = '#2c9c68', ROOD = '#b23a48';   // kleuren van Gheloo, volgen het gekozen thema
  const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
  const naamVan = (k, id) => id ? (T[k].lijst.find(x => x.id === id) || {}).naam || '#' + id : 'Uit';
  function achtergrond(k, id) {
    if (!id) return 'repeating-linear-gradient(45deg,#fff 0 4px,#aaa 4px 7px)';
    if (k === 'auras') return window.__ghk_aura && window.__ghk_aura.kleur ? window.__ghk_aura.kleur(id) : '#888';
    return (T[k].plaatje[id] || '#888') + ' 50% 0/auto no-repeat #cfd3da';
  }
  function welkeTab(c) {
    if (c.querySelector(':scope > svg.position-absolute')) return 'auras';
    if (c.querySelector('.trail-preview')) return 'trails';
    const h = [...c.querySelectorAll('.item-grid-container .layout-grid-item:not([data-gr])')].map(x => x.style.backgroundImage).join(' ');
    return /\/customize\/banners\//.test(h) ? 'banners' : /\/customize\/frames\//.test(h) ? 'frames' : null;
  }
  const echte = g => [...g.children].filter(x => x.classList.contains('layout-grid-item') && !x.dataset.gr && !x.dataset.gh);
  function kijk() {
    const c = document.querySelector('.user-customize-content');
    const X = c && c.querySelector('.item-grid-container .layout-grid-item:not([data-gr])');
    const k = X && welkeTab(c), g = X && X.parentElement;
    if (!k) { if (!c) gevraagd = false; rooster = soort = open = doos = null; return; }
    if (!gevraagd) {   // samen spelen heeft de lijsten van alle vier de tabs nodig
      gevraagd = true;
      for (const x of SOORTEN) if (!T[x].bezit) window.__ghk_rem('lijst_' + x, () => window.sendPacket('OUT', T[x].vraag, ''));
    }
    // Leet heeft voor twee tabs geen naam ingevuld
    c.closest('.user-customize').querySelectorAll('.menu .btn').forEach(b => {
      const m = /^user\.customize\.(\w)(\w+)$/.exec(b.textContent.trim()); if (!m) return;
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT); if (w.nextNode()) w.currentNode.nodeValue = m[1].toUpperCase() + m[2];
    });
    if (g !== rooster || k !== soort) {
      rooster = g; soort = k; open = null; doos = null;
      if (!g.__ghReeks) { g.__ghReeks = true; g.addEventListener('click', klik, true); }
    }
    // tegel n (na de X) hoort bij item n van de serverlijst: zo komen we aan de plaatjes
    echte(g).slice(1).forEach((t, n) => { const x = T[k].lijst[n]; if (x && t.style.backgroundImage) T[k].plaatje[x.id] = t.style.backgroundImage; });
    if (!doos || !doos.isConnected) {
      doos = document.createElement('div'); doos.dataset.gr = 'doos';
      doos.style.cssText = 'grid-column:1/-1;order:-1;width:100%;background:var(--ghk-vak,#1c1e2a);border:1px solid var(--ghk-rand,#23252f);border-radius:10px;padding:8px;color:var(--ghk-tekst,#eceefb);font-size:11px;box-sizing:border-box';
      for (const s of ['keydown', 'keyup', 'keypress']) doos.addEventListener(s, e => e.stopPropagation());
      doos.addEventListener('change', wijzig);
      g.appendChild(doos); toon();
    }
  }
  function klik(e) {
    if (!rooster) return;
    const r = vind(soort, open);
    if (doos && doos.contains(e.target)) {
      const d = e.target.closest('[data-do]'); if (!d) return;
      e.stopPropagation();
      const w = d.dataset.do;
      if (w === 'samen') { if (samenAan()) samenStop(); else samenStart(); return; }
      if (w === 'samenopen') { st.samen.open = !st.samen.open; save(); toon(); return; }
      if (w === 'nieuw') {
        let n = 1; while (st[soort].some(x => x.id === n)) n++;
        st[soort].push({ id: n, naam: 'Eigen ' + n, rij: [], ms: 300, mix: false }); open = n;
      } else if (w === 'reeks') {
        const id = +d.dataset.id;
        if (T[soort].speelt === id) stop(soort); else start(soort, id);
        open = id;
      } else if (!r) return;
      else if (w === 'uit') { if (r.rij.length < 60) r.rij.push(0); }
      else if (w === 'min') { r.rij.splice(+d.dataset.n, 1); if (!r.rij.length) stop(soort); }
      else if (w === 'mix') r.mix = !r.mix;
      else if (w === 'speel') { if (T[soort].speelt === r.id) stop(soort); else start(soort, r.id); }
      else if (w === 'weg') { if (T[soort].speelt === r.id) stop(soort); st[soort] = st[soort].filter(x => x !== r); open = null; }
      else if (w === 'klaar') open = null;
      save(); toon(); return;
    }
    const t = e.target.closest('.layout-grid-item');
    if (!t || t.dataset.gh) return;
    if (!r) { if (T[soort].speelt !== null) stop(soort, true); return; }   // gewoon iets anders kiezen
    // bewerken: echte tegel aanklikken = toevoegen, niet dragen of kopen
    e.stopPropagation(); e.preventDefault();
    const n = echte(rooster).indexOf(t) - 1, x = T[soort].lijst[n];
    if (n === -1) { if (r.rij.length < 60) r.rij.push(0); }
    else if (!x || !x.heb) return meld((x ? x.naam : 'Dit') + ' heb je niet gekocht.');
    else if (r.rij.length < 60) r.rij.push(x.id);
    save(); toon();
  }
  function wijzig(e) {
    const s = e.target.dataset.s;
    if (s) {
      if (s === 'ms') st.samen.ms = Math.min(60000, Math.max(MIN_MS, Math.round(+e.target.value) || 400));
      else st.samen[s] = s === 'kleur' ? e.target.checked : e.target.value;
      const liep = samenAan(); e.target.blur(); save();
      if (liep && s !== 'ms') { samenStop(); samenStart(); }
      toon(); return;
    }
    const r = vind(soort, open); if (!r) return;
    if (e.target.dataset.v === 'naam') r.naam = e.target.value.trim().slice(0, 20) || 'Eigen';
    if (e.target.dataset.v === 'ms') r.ms = Math.min(60000, Math.max(MIN_MS, Math.round(+e.target.value) || 300));
    e.target.blur(); save(); toon();
  }
  let meldT = 0, melding = '';   // korte foutregel in het vak
  function meld(t) { melding = t; toon(); clearTimeout(meldT); meldT = setTimeout(() => { melding = ''; toon(); }, 2500); }
  function toon() {
    if (!doos || !doos.isConnected || !soort) return;
    if (doos.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return;   // niet wegtrekken tijdens typen
    const t = T[soort], r = vind(soort, open), kn = 'cursor:pointer;border-radius:4px;padding:2px 6px;color:#fff;background:';
    const vak = 'width:36px;height:36px;border-radius:5px;cursor:pointer;box-sizing:border-box;';
    let h = '<b>Eigen ' + t.wat + '</b><div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px">' +
      st[soort].map(x => '<div data-do="reeks" data-id="' + x.id + '" title="' + esc(x.naam) + ' (klik = start/stop)" style="' + vak + 'border:2px solid ' + (t.speelt === x.id ? GROEN : open === x.id ? 'var(--ghk-tekst,#eceefb)' : 'var(--ghk-rand,#23252f)') + ';opacity:' + (speelbaar(soort, x) ? 1 : .5) + '"></div>').join('') +
      '<div data-do="nieuw" title="Begin een aparte, nieuwe reeks" style="height:36px;box-sizing:border-box;border-radius:5px;cursor:pointer;padding:0 8px;border:2px dashed ' + PAARS + ';color:' + PAARS + ';font:bold 11px/32px sans-serif">+ nieuwe reeks</div></div>';
    if (r) h += '<div style="display:flex;gap:4px;margin-top:6px"><input data-v="naam" maxlength="20" value="' + esc(r.naam) + '" style="flex:1;min-width:0;font-size:11px;color:var(--ghk-tekst,#eceefb);background:var(--ghk-kop,#0a0b10);border:1px solid var(--ghk-rand,#23252f);border-radius:4px"><input data-v="ms" type="number" min="' + MIN_MS + '" value="' + r.ms + '" title="Delay per stap" style="width:54px;font-size:11px;color:var(--ghk-tekst,#eceefb);background:var(--ghk-kop,#0a0b10);border:1px solid var(--ghk-rand,#23252f);border-radius:4px">ms</div>' +
      '<div style="margin:5px 0 3px">' + (melding ? '<b style="color:#ef8a86">' + esc(melding) + '</b>' : (r.rij.length === 1 ? '<b style="color:#f2b27a">Nog maar 1 stap: klik hieronder meer ' + t.wat + ' aan om te wisselen.</b>' : r.rij.length ? r.rij.length + ' stappen. Klik hieronder ' + t.wat + ' aan om toe te voegen:' : 'Klik hieronder ' + t.wat + ' aan, in de volgorde die je wilt:')) + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:3px;max-height:84px;overflow:auto">' + (r.rij.map((id, n) => '<span data-do="min" data-n="' + n + '" title="' + esc(naamVan(soort, id)) + ' (klik = weghalen)" style="cursor:pointer;width:24px;height:24px;border:1px solid var(--ghk-rand,#23252f);border-radius:4px;background:' + esc(achtergrond(soort, id)) + '"></span>').join('') || '<i>nog leeg</i>') + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px"><span data-do="speel" style="' + kn + (t.speelt === r.id ? ROOD + '">Stop' : speelbaar(soort, r) ? GROEN + '">Start' : GRIJS + '">Start') + '</span><span data-do="uit" title="Een stap zonder iets" style="' + kn + GRIJS + '">+ uit</span><span data-do="mix" style="' + kn + (r.mix ? PAARS : GRIJS) + '">Willekeurig</span><span data-do="weg" style="' + kn + ROOD + '">Verwijder</span><span data-do="klaar" style="' + kn + GRIJS + '">Klaar</span></div>';
    doos.innerHTML = h + samenHtml(kn); beeld();
  }
  function samenHtml(kn) {
    const s = st.samen, aan = samenAan(), A = window.__ghk_aura;
    let h = '<div style="margin-top:8px;border-top:1px solid var(--ghk-rand,#23252f);padding-top:7px"><div style="display:flex;align-items:center;gap:6px"><b data-do="samenopen" style="flex:1;cursor:pointer">' + (s.open ? '\u25be' : '\u25b8') + ' Samen</b><span data-do="samen" style="' + kn + (aan ? ROOD + '">Stop alles' : PAARS + '">Start alles') + '</span></div>';
    if (!vind(soort, open) && melding) h += '<b style="color:#ef8a86">' + esc(melding) + '</b>';
    if (s.open) {
      const lab = 'display:flex;align-items:center;gap:6px;margin:4px 0 0;width:100%', veld = 'flex:1;min-width:0;font-size:11px;color:var(--ghk-tekst,#eceefb);background:var(--ghk-kop,#0a0b10);border:1px solid var(--ghk-rand,#23252f);border-radius:4px';
      const opt = (v, n) => '<option value="' + v + '"' + (String(s.X) === String(v) ? ' selected' : '') + '>' + esc(n) + '</option>';
      for (const k of SOORTEN) {
        s.X = s[k];
        h += '<label style="' + lab + '"><span style="width:46px">' + { frames: 'Frame', banners: 'Banner', trails: 'Trail', auras: 'Aura' }[k] + '</span><select data-s="' + k + '" style="' + veld + '">' + opt('', 'niet') +
          st[k].map(r => opt(r.id, r.naam + (speelbaar(k, r) ? '' : ' (kan niet)'))).join('') +
          (k === 'auras' && A ? '<optgroup label="Gheloo-shows">' + A.SHOWS.map(x => opt('show:' + x[0], x[1])).join('') + '</optgroup>' : '') + '</select></label>';
      }
      delete s.X;
      const n = SOORTEN.filter(k => s[k] && !String(s[k]).startsWith('show:')).length;
      h += '<label style="' + lab + '"><input type="checkbox" data-s="kleur"' + (s.kleur ? ' checked' : '') + '>Achtergrondkleur mee (regenboog)</label>' +
        '<label style="' + lab + '"><span style="width:46px">Delay</span><input data-s="ms" type="number" min="' + MIN_MS + '" value="' + s.ms + '" style="' + veld + '">ms</label>' +
        (n * MIN_MS > s.ms ? '<div style="color:#f2b27a">Met ' + n + ' tegelijk is ' + n * MIN_MS + ' ms het snelst.</div>' : '');
    }
    return h + '</div>';
  }
  function beeld() {   // tegels laten hun eigen reeks zien
    if (!doos || !doos.isConnected || !soort) return;
    doos.querySelectorAll('[data-do="reeks"]').forEach(d => {
      const r = vind(soort, +d.dataset.id); if (!r) return;
      const n = Math.floor(performance.now() / Math.max(150, r.ms)) % (r.rij.length || 1);
      const b = achtergrond(soort, r.rij[n] || 0); if (d.__b !== b) { d.__b = b; d.style.background = b; }
    });
  }

  // Geen setInterval: timers die tijdens het laden van het hotel gezet zijn, kunnen verdwijnen (gemeten 2026-12-24).
  function elke(ms, f) {
    let l = 0;
    const g = t => { requestAnimationFrame(g); if (t - l < ms) return; l = t; try { f(); } catch (e) { console.warn('[Gheloo]', e); } };
    requestAnimationFrame(g);
  }
  function hook() {
    if (!window.PacketStore || !window.PacketStore.subscribe || !document.body) return setTimeout(hook, 500);
    window.PacketStore.subscribe(onIn);
    elke(300, kijk);
    elke(500, balk);
    elke(100, beeld);
  }
  window.__ghk_reeks = { st, T, start, stop, samenStart, samenStop, schakel, get samen() { return samenAan(); }, _in: onIn };
  hook();
})();

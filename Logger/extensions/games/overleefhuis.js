/* GEMAAKT door tools/live-kit/maak_gheloo.js: niet hier wijzigen, maar in tools/live-kit/ext/*.js of gheloo_kop.js en dan opnieuw maken.
   Overleefhuis-hulp: one window (menu Games) with a main switch, a switch per game and the settings of the game you stand in. */
(function() {
  if (window.__overleef) return;
  const SPELLEN = {"overleefhuis":"Spelers","gevaar":"Gremlins","attack":"Attack","breek":"Tegels","cadeau":"Pakjes","freeze":"Freeze","loop":"Deathrun"}, CODE = {}, draait = {};
  const KEY = '__ghk_overleef';
  let cfg = {}; try { cfg = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) {}
  if (!('aan' in cfg)) cfg.aan = 1; if (!cfg.uit) cfg.uit = {};
  const bewaar = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) {} };
  try { localStorage.setItem('__lk_auto', '0'); } catch (_) {} /* autoplay never starts by itself after a reload */
  window.__lkVrienden = window.__lkVrienden || (() => { try { return localStorage.getItem('__lk_vrienden') || ''; } catch (_) { return ''; } });
  window.__lkVriend = window.__lkVriend || (n => !!n && window.__lkVrienden().toLowerCase().split(/[,;\s]+/).includes(String(n).toLowerCase()));
  const fout = (naam, e) => console.warn('[Gheloo] Overleefhuis ' + naam + ':', e);
  const decode = p => { try { const a = window.parsePacket ? parsePacket(p) : null; if (a && !a.rest) return a.tokens; } catch (_) {} try { return __hbl_decode(p.raw) || []; } catch (_) { return []; } };

  const el = document.createElement('div'); el.id = '__ovl';
  el.style.cssText = 'display:none;position:fixed;top:80px;right:16px;width:270px;z-index:1000;border-radius:14px;overflow:hidden;font:12px system-ui;background:var(--ghk-venster,#12131A);color:var(--ghk-tekst,#eceefb);box-shadow:0 12px 34px rgba(0,0,0,.55)';
  el.innerHTML = '<style>#__ovl .deel{width:auto!important;margin-top:10px;border-radius:10px;background:var(--ghk-kop,#0A0B10);overflow:hidden}#__ovl .deel [data-kop]{display:flex;padding:9px 11px;font-weight:600}#__ovl .deel [data-kop] span:first-child{flex:1}#__ovl .deel [data-in]{padding:0 11px 11px}#__ovl .rij{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}#__ovl .rij button,#__ovl .hoofd{border:0;border-radius:8px;padding:7px 9px;cursor:pointer;font:600 12px system-ui}#__ovl .hoofd{width:100%;padding:10px}#__ovl .in{max-height:min(70vh,620px);overflow:auto;padding:12px;scrollbar-width:thin;scrollbar-color:var(--ghk-rand,#2c2f40) transparent}</style>' +
    '<div class="kop" style="display:flex;padding:12px 14px;cursor:move;font-weight:600;background:var(--ghk-kop,#0A0B10)"><span style="flex:1">Overleefhuis</span><span class="x" title="Venster dicht, hulp blijft zoals hij staat" style="cursor:pointer;color:var(--ghk-grijs,#82849a)">&times;</span></div>' +
    '<div class="in"><button class="hoofd"></button><div class="rij"></div><div class="delen"></div></div>';
  const q = s => el.querySelector(s), kleur = (b, aan) => { b.style.background = aan ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };

  function stop(naam) {
    const o = draait[naam]; if (!o) return; o.leeft = false; delete draait[naam];
    o.weg.reverse().forEach(f => { try { f(); } catch (e) { fout(naam, e); } });
  }
  function start(naam) {
    if (draait[naam] || (window.__lk && __lk.ext[naam])) return; /* already hot-loaded by live-kit */
    const o = draait[naam] = { leeft: true, weg: [] };
    const veilig = f => function() { if (o.leeft) try { return f.apply(this, arguments); } catch (e) { if (!o.gemeld) { o.gemeld = 1; fout(naam, e); } } };
    const api = {
      on(n, f) { const g = veilig(f); onPacket(n, g); o.weg.push(() => { const a = PacketListeners[n] || [], i = a.indexOf(g); if (i >= 0) a.splice(i, 1); }); },
      send(n, expr) { const id = Object.keys(PKT.OUT).find(k => shortName(PKT.OUT[k], 'OUT') === n); if (!id) throw new Error('onbekend pakket ' + n); return sendPacket('OUT', +id, expr || ''); },
      every(ms, f) { const t = setInterval(veilig(f), ms); o.weg.push(() => clearInterval(t)); return t; },
      after(ms, f) { const t = setTimeout(veilig(f), ms); o.weg.push(() => clearTimeout(t)); return t; },
      dom(e, ouder) { (ouder || document.body).appendChild(e); o.weg.push(() => e.remove()); return e; },
      listen(d, type, f, opt) { const g = veilig(f); d.addEventListener(type, g, opt); o.weg.push(() => d.removeEventListener(type, g, opt)); },
      onStop(f) { o.weg.push(f); },
      self() { return Object.values(Room.users || {}).find(u => u.name === _selfName) || null; },
      decode, log() {},
      panel(titel, html) {
        const d = document.createElement('div'); d.className = 'deel'; d.style.order = Object.keys(SPELLEN).indexOf(naam);
        d.innerHTML = '<div data-kop><span></span><span data-x style="cursor:pointer;padding:0 4px;color:var(--ghk-grijs,#82849a)">&ndash;</span></div><div data-in></div>';
        const inh = d.querySelector('[data-in]'); d.querySelector('span').textContent = titel; inh.innerHTML = html || '';
        d.querySelector('[data-x]').onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
        api.dom(d, q('.delen')); return inh;
      },
    };
    try { CODE[naam](api, window.Room); } catch (e) { stop(naam); fout(naam, e); }
  }
  function teken() {
    const h = q('.hoofd'); h.textContent = 'Hulp in beeld: ' + (cfg.aan ? 'AAN' : 'UIT'); kleur(h, cfg.aan);
    q('.rij').style.display = q('.delen').style.display = cfg.aan ? 'flex' : 'none'; q('.delen').style.flexDirection = 'column';
    el.querySelectorAll('.rij button').forEach(b => kleur(b, !cfg.uit[b.dataset.n]));
  }
  function zet() { for (const n in SPELLEN) cfg.aan && !cfg.uit[n] ? start(n) : stop(n); teken(); }
  for (const n in SPELLEN) { const b = document.createElement('button'); b.dataset.n = n; b.textContent = SPELLEN[n]; b.onclick = () => { cfg.uit[n] = cfg.uit[n] ? 0 : 1; bewaar(); zet(); b.blur(); }; q('.rij').append(b); }
  q('.hoofd').onclick = e => { cfg.aan = cfg.aan ? 0 : 1; bewaar(); zet(); e.currentTarget.blur(); };
  q('.x').onclick = () => { el.style.display = 'none'; };
  document.body.appendChild(el);
  if (window.__ghk_makeDraggable) __ghk_makeDraggable(el, q('.kop'), '__ghk_overleef_pos', e => e.target.classList.contains('x'));
  window.__overleef = { draait: () => Object.keys(draait), cfg: () => cfg, zet };
  CODE.overleefhuis = function(api, Room) {
/* Leet Overleefhuis: kijken, plus een schakelaar Autoplay voor */
const HOSTS = window.__lkHosts || ['i', 'lynndiaan'], SPELBEL = 34;
const s = window.__ovh = window.__ovh || { kamer: 0, max: 0, er: {}, weg: [], vorige: 0, msgs: [] };
const vak = api.panel('Overleefhuis',
  '<div style="display:flex;align-items:baseline;gap:8px"><b data-n style="font-size:26px">0</b><span data-sub style="color:var(--ghk-grijs,#82849a)"></span></div>' +
  '<div data-kop1 style="margin-top:8px;font-weight:600">Weg uit deze kamer</div><div data-weg style="max-height:84px;overflow:auto;color:var(--ghk-grijs,#82849a)"></div>' +
  '<div style="margin-top:8px;font-weight:600">Hosts + spel</div><div data-msg style="max-height:210px;overflow:auto;user-select:text"></div>');
{ const l = document.createElement('label'), i = document.createElement('input'); l.style.cssText = 'display:block;margin-top:8px;font-weight:600'; l.textContent = 'Mijn accounts (nooit blokkeren of raken)'; i.style.cssText = 'display:block;box-sizing:border-box;width:100%;margin-top:4px;padding:6px;border-radius:6px;border:1px solid var(--ghk-rand,#2c2f40);background:var(--ghk-vak,#1c1e2a);color:inherit;font:12px system-ui'; i.value = window.__lkVrienden ? window.__lkVrienden() : ''; i.addEventListener('keydown', e => e.stopPropagation()); i.addEventListener('input', () => { try { localStorage.setItem('__lk_vrienden', i.value); } catch (_) {} }); l.append(i); vak.append(l); }
const q = n => vak.querySelector('[data-' + n + ']');
const tijd = () => new Date().toLocaleTimeString('nl-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function msgs() {
  const box = q('msg'); box.textContent = '';
  s.msgs.slice(-40).reverse().forEach(m => {
    const d = document.createElement('div'), b = document.createElement('b');
    d.style.cssText = 'padding:4px 6px;margin-top:4px;border-radius:6px;background:var(--ghk-vak,#1c1e2a)';
    b.textContent = m.wie + ' '; b.style.color = 'var(--ghk-accent-licht,#A6B0FF)';
    d.append(b, m.t); d.title = m.om; box.append(d);
  });
}
function tel() {
  if (!Room.id) return;
  const nu = {};
  Object.values(Room.users || {}).forEach(u => { if (u.type === 1 && !HOSTS.includes(String(u.name).toLowerCase())) nu[u.name] = 1; });
  const n = Object.keys(nu).length;
  if (Room.id !== s.kamer) {
    if (!n) return;
    s.vorige = s.kamer ? Object.keys(s.er).length : 0;
    s.kamer = Room.id; s.max = 0; s.er = {}; s.weg = [];
  }
  Object.keys(s.er).forEach(x => { if (!nu[x]) s.weg.unshift({ x, om: tijd() }); });
  s.weg = s.weg.filter(w => !nu[w.x]);
  s.er = nu; s.max = Math.max(s.max, n);
  q('n').textContent = n;
  q('sub').textContent = 'spelers (meeste ' + s.max + (s.vorige ? ', vorige kamer ' + s.vorige : '') + ')';
  q('kop1').textContent = 'Weg uit deze kamer: ' + s.weg.length;
  q('weg').textContent = s.weg.slice(0, 40).map(w => w.x + ' ' + w.om).join(', ') || 'niemand';
}
function bericht(p) {
  if (p.direction !== 'IN' || !p.parsed) return;
  const t = String(p.parsed.text || ''), u = Object.values(Room.users || {}).find(x => x.index === p.parsed.userIndex), naam = u ? u.name : '';
  const host = HOSTS.includes(naam.toLowerCase());
  const spel = naam === _selfName && api.decode(p).filter(k => k.t === 'i').some(k => k.v === SPELBEL);
  if (!t || (!host && !spel)) return;
  s.msgs.push({ wie: host ? naam : 'SPEL', t, om: tijd() }); s.msgs = s.msgs.slice(-80); msgs();
}
['Chat', 'Shout', 'Whisper'].forEach(n => api.on(n, bericht));
api.every(700, tel);
tel(); msgs();
/* AUTOPLAY for practice rooms: does what the overlay of this room advises. Never in the real event rooms (prizes, other players). */
{
  const EVENT = [1, 1, 1, 1, 1, 1], echt = () => !Room.name /* room not known yet */ || /overleefhuis/i.test(Room.name) || /^a$/i.test(Room.ownerName || '') || EVENT.includes(+Room.id);
  let aan = false; try { aan = localStorage.getItem('__lk_auto') === '1'; } catch (_) {}
  const l = document.createElement('label'), i = document.createElement('input'), t = document.createElement('div');
  l.style.cssText = 'display:block;margin-bottom:8px;padding:8px;border-radius:8px;background:var(--ghk-vak,#1c1e2a);font-weight:600;cursor:pointer'; i.type = 'checkbox'; i.checked = aan; i.style.marginRight = '6px'; l.append(i, 'Autoplay (oefenkamers)'); t.style.cssText = 'color:var(--ghk-grijs,#82849a)'; vak.prepend(l, t);
  let doel = '', T = 0, gooiT = 0;
  i.addEventListener('change', () => { aan = i.checked; doel = ''; try { localStorage.setItem('__lk_auto', aan ? '1' : '0'); } catch (_) {} i.blur(); });
  api.every(50, () => {
    const zeg = s => { if (t.textContent !== s) t.textContent = s; };
    if (!aan) return zeg(''); if (!Room.id) return zeg('geen kamer'); if (echt()) return zeg('uit: echte eventkamer');
    const me = api.self(); if (!me) return; let a = null, wie = '';
    for (const n of ['freeze', 'gevaar', 'attack', 'breek', 'cadeau', 'loop']) { const f = (window.__lkAdv || {})[n]; try { a = f && f(); } catch (_) { a = null; } if (a) { wie = n; break; } }
    if (!a) { doel = ''; return zeg('wacht op spel of veilig moment'); }
    zeg('speelt: ' + wie); const nu = performance.now(), x = me.nextX ?? me.x, y = me.nextY ?? me.y;
    if (a.gooi) { if (nu - gooiT < 700) return; const f = Object.values(Room.floorItems || {}).find(q => q.classname === 'es_tile' && q.x === a.gooi[0] && q.y === a.gooi[1]); if (f) { gooiT = nu; api.send('UseFurniture', '{i:' + f.id + '}{i:0}'); } return; }
    const k = a.stap.join(); if (k === x + ',' + y) { doel = ''; return; }
    if (nu - T < (k === doel ? 600 : 180)) return; /* same tile again only when the first click did nothing */
    doel = k; T = nu; api.send('MoveAvatar', '{i:' + a.stap[0] + '}{i:' + a.stap[1] + '}');
  });
}
/* a position saved on a bigger window can lie outside this one: bring the panel back */
api.every(1000, () => { const e = vak.parentNode, q = e.getBoundingClientRect(); if (!q.width || (q.left >= 0 && q.left <= innerWidth - 60 && q.top >= 0 && q.top <= innerHeight - 40)) return; e.style.left = 'auto'; e.style.bottom = 'auto'; e.style.right = '16px'; e.style.top = '80px'; e.style.transform = 'none'; });
  };
  CODE.gevaar = function(api, Room) {
/* Tekent bewegende meubels: rood = daar staat hij, oranje = tegel waar hij naartoe gaat. Werkt in elke kamer. Alleen kijken, stuurt niets. */
const ALTIJD = /munchling/;
const cv = document.createElement('canvas');
cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999';
api.dom(cv);
const st = document.createElement('div');
st.style.cssText = 'position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:1000;pointer-events:none;padding:6px 14px;border-radius:10px;font:600 14px system-ui;background:var(--ghk-venster,#12131A);color:var(--ghk-tekst,#eceefb);box-shadow:0 6px 20px rgba(0,0,0,.5)';
api.dom(st);
/* panel with switches; the cross folds it, so it never disappears by accident */
const OPT = { alles: ['Alles aan', 1], tik: ['Tikkers (rood)', 1], stap: ['Kan hier stappen (oranje)', 1], rond: ['Rond tikker (geel)', 0], route: ['Route naar overkant (wit)', 1], safe: ['Safe zones (groen)', 1], mens: ['Bezet door speler (blauw)', 1], poort: ['Balk bovenaan (scherm + poorten)', 1] };
let aan = {}; try { aan = JSON.parse(localStorage.getItem('__lk_gevaar')) || {}; } catch (_) {}
for (const k in OPT) if (!(k in aan)) aan[k] = OPT[k][1];
const inh = api.panel('Tikkers', ''), kruis = inh.parentNode.querySelector('[data-x]');
inh.parentNode.style.width = '210px';
kruis.textContent = '\u2013'; kruis.title = 'In- of uitklappen';
kruis.onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
for (const k in OPT) {
  const b = document.createElement('button');
  const kleur = () => { b.textContent = OPT[k][0] + ': ' + (aan[k] ? 'AAN' : 'UIT'); b.style.background = aan[k] ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan[k] ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };
  b.style.cssText = 'display:block;width:100%;margin-bottom:6px;padding:8px;border:0;border-radius:8px;cursor:pointer;font:600 12px system-ui';
  b.onclick = () => { aan[k] = aan[k] ? 0 : 1; localStorage.setItem('__lk_gevaar', JSON.stringify(aan)); kleur(); b.blur(); };
  kleur(); inh.append(b);
}
/* safe strips per room: [x0, y0, x1, y1] */
/* practice room holds several games: only help for the game you stand in */
const inZone = () => { if (Room.id !== 1) return true; const m = api.self(); if (!m) return true; const x = m.nextX ?? m.x, y = m.nextY ?? m.y; return x >= 21 && x <= 37 && y >= 9 && y <= 36; };
/* Nothing about the room is fixed: any room with gremlins counts, the field lies between the two gate rows (day 1: rows 33 and 12, x 22-37). GB = {x0, x1, o: gate row on your side, b: gate row at the far side} */
let GB = null, SAFE = [], gbKamer = 0, gbT = -1e9;
function meetVeld() {
  const nu = performance.now(); if (gbKamer === Room.id && nu - gbT < 1500) return; gbT = nu; const F = Object.values(Room.floorItems || {}); let n = null;
  if (F.some(f => ALTIJD.test(f.classname || ''))) {
    const R = {}; F.forEach(f => { if (/porteverr/.test(f.classname || '')) (R[f.y] = R[f.y] || new Set()).add(f.x); }); const Y = Object.keys(R).map(Number).filter(y => R[y].size >= 5).sort((a, b) => a - b);
    if (Y.length >= 2) { const b = Y[0], o = Y[Y.length - 1], X = [...R[o]]; n = { x0: Math.min(...X), x1: Math.max(...X), o, b }; } else if (Room.id === 1 || Room.id === 1) n = { x0: 22, x1: 37, o: 33, b: 12 };
    else if (gbKamer === Room.id) n = GB; /* gates taken away for a moment */
  }
  if (gbKamer !== Room.id || JSON.stringify(n) !== JSON.stringify(GB)) { GV = null; gWeg(); } gbKamer = Room.id; GB = n; SAFE = n ? [[n.x0, n.o + 1, n.x1, n.o + 3], [n.x0, n.b - 3, n.x1, n.b - 1]] : [];
}
/* length of a round: read from the second counter in the room, remembered for the next round; 120 s on day 1 */
let rondeDuur = 120, telV = 0; try { rondeDuur = +localStorage.getItem('__lk_grduur') || 120; } catch (_) {}
api.every(250, () => { meetVeld(); if (!GB) return; const f = Object.values(Room.floorItems || {}).find(q => /upcounter/.test(q.classname || '')), v = f ? +((f.stuff && f.stuff.state) ?? f.extra) || 0 : 0; if (v < telV && telV >= 30) { rondeDuur = telV; try { localStorage.setItem('__lk_grduur', telV); } catch (_) {} } telV = v; });
let scherm = { aan: null, t: 0 };
let kamer = 0, M = {}, fit = null, refs = [], raf = 0, poort = '', gelijk = 0;
api.onStop(() => cancelAnimationFrame(raf));
const num = v => +v || 0;

api.every(40, () => {
  if (Room.id !== kamer) { kamer = Room.id; M = {}; refs = []; fit = null; poort = ''; }
  const nu = performance.now();
  for (const f of Object.values(Room.floorItems || {})) {
    const o = M[f.id];
    if (!o) { M[f.id] = { x: f.x, y: f.y, dx: 0, dy: 0, t: 0, vast: ALTIJD.test(f.classname || '') }; continue; }
    if (o.x === f.x && o.y === f.y) continue;
    o.dx = Math.sign(f.x - o.x); o.dy = Math.sign(f.y - o.y);
    o.ver = Math.max(Math.abs(f.x - o.x), Math.abs(f.y - o.y)) > 3;
    o.x = f.x; o.y = f.y; o.t = nu;
  }
  for (const id in M) if (!Room.floorItems[id]) delete M[id];
});

/* gates: tells when their state differs from how they were on entry */
api.every(120, () => {
  const g = Object.values(Room.floorItems || {}).filter(f => /porteverr/.test(f.classname || ''));
  const pr = Object.values(Room.floorItems || {}).filter(f => f.classname === 'cine_projector');
  if (!(g.length || pr.length) || !aan.alles || !aan.poort || !GB || !inZone()) { st.style.display = 'none'; return; }
  st.style.display = '';
  const rij = {};
  g.forEach(f => { const s = String((f.stuff && f.stuff.state) ?? f.extra); (rij[f.y] = rij[f.y] || []).push(s); });
  st.textContent = Object.keys(rij).map(Number).sort((a, b) => b - a).map(y => (GB && y > (GB.o + GB.b) / 2 ? 'Onder' : 'Boven') + ': ' + (rij[y].every(s => s === '0') ? 'DICHT' : rij[y].some(s => s === '0') ? 'DEELS OPEN' : 'OPEN')).join('   |   ');
  /* The Gremlins: screen on (projector state 1) = gremlins move. Real movement in the last 1.2 s always wins. */
  if (pr.length) {
    /* measured day 1: off = never a step (25/25), lasts 1-7 s; on = first step after 0.45-0.65 s */
    const nu = performance.now(), aanS = pr.some(f => String((f.stuff && f.stuff.state) ?? f.extra) !== '0');
    if (scherm.aan !== aanS) scherm = { aan: aanS, t: nu };
    const sec = (nu - scherm.t) / 1000, bang = !aanS && sec > 1;
    st.textContent = (aanS ? 'STOP: SCHERM AAN' : bang ? 'STIL, KAN ELK MOMENT STARTEN' : 'NU LOPEN: STIL') + (st.textContent ? '   |   ' + st.textContent : '');
    st.style.background = aanS ? '#c0392b' : bang ? '#b9770e' : '#1e8449'; st.style.color = '#fff';
  } else { st.style.background = 'var(--ghk-venster,#12131A)'; st.style.color = 'var(--ghk-tekst,#eceefb)'; }
  if (st.textContent !== poort) { if (poort) api.log(st.textContent); poort = st.textContent; }
});

function los(P) {
  const n = P.length; if (n < 2) return null;
  const a = [0, 0, 0, 0]; P.forEach(p => p.forEach((v, i) => { a[i] += v / n; }));
  let u = 0, d = 0; P.forEach(p => { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; });
  if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] };
}
function meet() {
  const E = window.RoomEngine; let c = null, best = 0;
  document.querySelectorAll('canvas').forEach(k => { if (k === cv) return; const r = k.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; c = r; } });
  if (!E || !c) return null;
  const dpr = window.devicePixelRatio || 1, rid = E.activeRoomId > 0 ? E.activeRoomId : Room.id;
  if (!refs.length) refs = Object.values(Room.floorItems).filter(f => M[f.id] && !M[f.id].t && !M[f.id].vast).slice(0, 40);
  const P = [];
  refs.forEach(f => { try { const q = E.getRoomObjectScreenLocation(rid, f.id, 10, 1); if (q && isFinite(q.x)) P.push([(f.x - f.y) * 32, (f.x + f.y) * 16 - num(f.z) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (_) {} });
  const f = los(P); return f && (los(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f);
}
function vak(g, x, y, kleur) {
  g.beginPath();
  [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const X = fit.s * (x + a - y - b) * 32 + fit.tx, Y = fit.s * (x + a + y + b) * 16 + fit.ty; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
  g.closePath(); g.fillStyle = kleur; g.fill();
}
function strook(g, [x0, y0, x1, y1]) {
  g.beginPath();
  [[x0 - .5, y0 - .5], [x1 + .5, y0 - .5], [x1 + .5, y1 + .5], [x0 - .5, y1 + .5]].forEach(([x, y], i) => { const X = fit.s * (x - y) * 32 + fit.tx, Y = fit.s * (x + y) * 16 + fit.ty; i ? g.lineTo(X, Y) : g.moveTo(X, Y); });
  g.closePath(); g.fillStyle = 'rgba(74,222,128,.22)'; g.fill(); g.strokeStyle = '#4ade80'; g.lineWidth = 2; g.stroke();
}
/* Pure planner, pasted into ext/gevaar.js by hand: from (x,y) to row `doel`, only forward or sideways, never back.
   vast(x,y) = blocked, duur(x,y) = extra cost. Returns [[x,y],...] without the start, or null. */
function plan(x, y, doel, x0, x1, vast, duur) {
  const d = Math.sign(doel - y); if (!d) return [];
  const K = (a, b) => a + b * 100, D = { [K(x, y)]: 0 }, V = {}, klaar = {}, open = [[0, x, y]];
  while (open.length) {
    let m = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[m][0]) m = i;
    const [c, a, b] = open.splice(m, 1)[0], k = K(a, b);
    if (klaar[k]) continue; klaar[k] = 1;
    if (b === doel) { const p = []; for (let q = k; q !== K(x, y); q = V[q]) p.unshift([q % 100, Math.floor(q / 100)]); return p; }
    for (const [e, f] of [[0, d], [-1, d], [1, d], [-1, 0], [1, 0]]) {
      const n = a + e, o = b + f, kk = K(n, o);
      if (n < x0 || n > x1 || klaar[kk] || vast(n, o)) continue;
      const w = c + 1 + (e ? .05 : 0) + duur(n, o);
      if (!(kk in D) || w < D[kk]) { D[kk] = w; V[kk] = k; open.push([w, n, o]); }
    }
  }
  return null;
}

/* Route: the goal strip is chosen in the start strip and kept until reached. The path is kept too; new one only if a tile on it is blocked or you left it. */
api.every(500, () => { inh.parentNode.style.display = GB && inZone() ? '' : 'none'; });


/* ==== jager.js core (plak.js) ==== */
function veldMaak(V, J, D, links, S) {
  const w = 64, n = w * w, F = { w, V: new Uint8Array(n), J: new Uint8Array(n), D: new Float32Array(n).fill(99), S: new Uint8Array(n), B: [], JB: [], L: {} }, I = k => { const [x, y] = k.split(',').map(Number); return y * w + x; };
  for (const k in V) F.V[I(k)] = 1; for (const k in J) F.J[I(k)] = 1; for (const k in S || {}) F.S[I(k)] = 1; for (const k in D) F.D[I(k)] = D[k]; for (const k in links || {}) F.L[I(k)] = I(links[k]);
  for (const k in { ...V, ...J }) { const i = I(k), x = i % w, y = i / w | 0, b = [], j = []; for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) { const X = x + a, Y = y + c; if (X < 0 || Y < 0 || X >= w || Y >= w) continue; const q = Y * w + X; if (F.V[q] && (!a || !c || F.V[y * w + X] || F.V[Y * w + x])) b.push(q); /* never slanting between two closed tiles */ if (F.J[q] && Math.abs(a) + Math.abs(c) === 1) j.push(q); } F.B[i] = b; F.JB[i] = j; }
  return F;
}
/* every tile you can reach with one click within R steps: {tile: [steps...]}; vol = Set of taken tiles */
function paden(F, van, R, vol) { /* like the server walks (measured 12-29): fewest steps, no needless diagonals, diagonal steps FIRST and the straight ones last */
  const w = F.w, P = { [van]: [] }, dg = { [van]: 0 }; let rij = [van];
  for (let r = 0; r < R && rij.length; r++) { const ou = {}, dn = {}, rc = {}, nw = [];
    for (const k of rij) { if (k !== van && (F.S[k] || F.L[k] !== undefined)) continue;
      for (const q of F.B[k]) { if (P[q] || vol.has(q)) continue; const recht = q % w === k % w || (q / w | 0) === (k / w | 0) ? 1 : 0, d = dg[k] + 1 - recht;
        if (ou[q] === undefined) nw.push(q); else if (d > dn[q] || (d === dn[q] && recht <= rc[q])) continue; ou[q] = k; dn[q] = d; rc[q] = recht; } }
    for (const q of nw) { P[q] = P[ou[q]].concat(q); dg[q] = dn[q]; } rij = nw; }
  return P; }
function jagerStap(F, c) {
  const w = F.w, D = F.D, N = c.N || 32, H = c.H || 12, jaag = c.jaag ?? .8, vy = c.veilig || 0, R = c.ver || 1, wacht = c.wacht || 0, I = q => q[1] * w + q[0], me = I(c.me), kl0 = c.klik ? I(c.klik) : me, G0 = c.G.map(I), n = G0.length, bez = new Set([...c.bez].map(k => I(k.split(',').map(Number)))), AN = c.anderen.map(I).filter(q => F.H ? F.H[q] : (q / w | 0) >= (c.veilig || 0));
  const LAG = c.lag || 0, G = new Int32Array(n), Go = new Int32Array(n), P1 = [40, 7, 2.2, .5], man = (a, b) => Math.abs(a % w - b % w) + Math.abs((a / w | 0) - (b / w | 0)), cheb = (a, b) => Math.max(Math.abs(a % w - b % w), Math.abs((a / w | 0) - (b / w | 0)));
  let s = 1; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const bij = (p, X) => { X = X || G; let v = 0; for (let i = 0; i < n; i++) { const m = man(X[i], p); if (m < 4) v += P1[m]; } return v; }, op = p => { for (let i = 0; i < n; i++) if (G[i] === p) return true; return false; };
  const over = p => F.L[p] ?? p;
  const beleid = p => { let b = p, bs = 1e9; for (const q of F.B[p]) { const z = q === p ? p : over(q), v = D[z] + (LAG ? bij(z, Go) : bij(z)); if (v < bs) { bs = v; b = q; } } return b; }; /* lag: later clicks react to where the hunters were one step ago, like a hand does */
  const vol = new Set([...bez, ...G0]); vol.delete(me); const PD = paden(F, me, R + 1, vol), PK = kl0 !== me ? paden(F, me, 14, vol)[kl0] || [] : [];
  const druk = AN.length ? G0.map(g => { let b = -1, m = 1e9; for (const a of AN) { const k = man(a, g); if (k < m) { m = k; b = a; } } return b; }) : null; /* nearest other player per hunter (others stand still in the play-out) */
  const trek = (aan, net) => { const L = aan ? c.ritme.AAN : c.ritme.UIT; for (let i = 0; i < 12; i++) { const v = L[rnd() * L.length | 0]; if (v > net) return Math.round(v - net); } return 1; }; /* steps left of this phase */
  const speel = (o, van, tot) => { let som = 0;
    for (let r = van; r < tot; r++) {
      s = r * 7919 + 13; for (let i = 0; i < n; i++) G[i] = G0[i]; const wt = c.laat ? (r % 8 < c.laat * 8 ? 1 : 0) : wacht; let mag = !c.ritme || c.ritme.aan, rest = c.ritme ? trek(mag, c.ritme.net) : 1e9; let p = me, uit = -1, fase = wt ? 0 : 1, stil = 0, i0 = 0, weg = PD[o];
      const ik = t => { if (t >= wt && fase === 0) { fase = 1; if (p !== me) { const k = weg.indexOf(p); if (k >= 0) i0 = k + 1; else { fase = 3; } } else i0 = 0; } let q = -1; if (fase === 0) { q = PK[t] ?? -1; if (q < 0) return; } else if (fase === 3) { /* the click lands one step further on: straight to it from there */ let bs = cheb(p, o); for (const k of F.B[p]) { if (k === p || (F.S[k] && k !== o)) continue; const v = cheb(k, o) + .01 * man(k, o); if (v < bs) { bs = v; q = k; } } if (q < 0) fase = 2; } else if (fase === 1) { q = weg[i0++] ?? -1; if (q < 0) { fase = 2; if (o === me && p === me && t <= wt) return; if (c.pauze && o !== me) stil = t + c.pauze; } } if (t < stil) return; if (fase === 2) q = beleid(p); if (q === p || op(q)) return; p = over(q); if (D[p] === 0) uit = t + 1; };
      const zij = t => { if (rest-- <= 0) { mag = !mag; rest = trek(mag, 0) - 1; } if (!mag) return; if (c.stil && t < c.stil) return; /* hunters surely stand still for this many steps */ const los = F.H ? !F.H[p] : (p / w | 0) < vy; /* on the safe start rows nobody is hunted: hunters wander */
        for (let i = 0; i < n; i++) { const g = G[i], L = F.JB[g]; if (!L || !L.length) continue; let doel = los ? -1 : p, m = los ? 1e9 : man(g, p); if (druk && druk[i] >= 0) { const k = man(g, druk[i]); if (k < m) { m = k; doel = druk[i]; } } let z = -1;
        if (doel >= 0 && rnd() < jaag) { const lx = Math.abs(g % w - doel % w) > Math.abs((g / w | 0) - (doel / w | 0)); let k = 0; for (const q of L) if (man(q, doel) < m) { const wg = ((q / w | 0) === (g / w | 0)) === lx ? 2 : 1; k += wg; if (rnd() * k < wg) z = q; } } if (z < 0) z = L[rnd() * L.length | 0];
        if (z === p) { uit = t + 1 + c.af; return; } if (!op(z)) G[i] = z; } };
      for (let t = 0; t < H && uit < 0; t++) { if (!t) Go.set(G); const oud = LAG ? G.slice() : null; if (c.eerst ? c.eerst === 'ik' : rnd() < .5) { ik(t); if (uit < 0) zij(t); } else { zij(t); if (uit < 0) ik(t); } if (LAG) Go.set(oud); }
      som += uit >= 0 ? uit : H + D[p] * (c.dw || 1.3) + bij(p) * .8;
    } return som; };
  const K = [me], x0 = c.me[0], y0 = c.me[1]; for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const x = x0 + a, y = y0 + b; if ((!a && !b) || x < 0 || y < 0 || x >= w || y >= w) continue; const k = y * w + x; if (F.V[k] && PD[k] && !(c.strook && c.me[1] > c.strook + (c.rand ? 1 : 0) && y > c.strook) && !(c.rand && y === c.rand)) K.push(k); } /* on the start strip: only stay or go; never aim for the gate row (a hunter in front of it touches you there) */
  if (c.ga && K.length > 1) K.shift();
  /* rough round first, then only the best ones in detail */
  const n1 = Math.min(8, N), v0 = c.vorig ? I(c.vorig) : -1; let T = K.map(k => ({ k, v: speel(k, 0, n1) / n1 })); if (N > n1) { T.sort((a, b) => a.v - b.v); T = T.filter((t, i) => i < 9 || t.k === v0); for (const t of T) t.v = (t.v * n1 + speel(t.k, n1, N)) / N; }
  let b = null, bs = 1e9; for (const t of T) { const v = t.v + (c.rand && y0 === c.rand && t.k === me ? 25 : 0) + (c.talm && t.k === me && F.H && F.H[me] ? c.talm * (1 + Math.min(c.stond || 0, 8) / 2) : 0) /* standing still in the field looks safer than it is: they close in (live 12-29: 2 of 3 deaths after 10-15 s of waiting) */ - (t.k === v0 && v0 !== me ? (c.trouw ?? .5) : 0); if (v < bs) { bs = v; b = t.k; } }
  if (c.zeker && b !== me && c.me[1] > c.strook) { /* leaving the start strip: the best of many noisy options looks better than it is, so test it once more with fresh throws */ const n2 = c.zeker, g = speel(b, 1000, 1000 + n2) / n2, st = speel(me, 1000, 1000 + n2) / n2; if (g + (c.blijf || 0) > st) b = me; }
  return [b % w, b / w | 0];
}
/* chance (0..1) to cross from tile `van` without being caught when you leave now: plays the whole crossing N times with a simple walker that reacts one step late */
function kans(F, c, van) {
  const w = F.w, D = F.D, I = q => q[1] * w + q[0], G0 = c.G.map(I), n = G0.length, G = new Int32Array(n), Go = new Int32Array(n), N = c.KN || 32, vy = c.veilig || 0, P1 = [40, 7, 2.2, .5], man = (a, b) => Math.abs(a % w - b % w) + Math.abs((a / w | 0) - (b / w | 0));
  let s = 1, ok = 0; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  for (let r = 0; r < N; r++) { s = r * 7919 + 13; for (let i = 0; i < n; i++) G[i] = G0[i]; let p = I(van), dood = 0;
    for (let t = 0; t < 45 && !dood && D[p] > 0; t++) { Go.set(G);
      { let b = p, bs = 1e9; for (const q of F.B[p]) { const z = q === p ? p : F.L[q] ?? q; let v = D[z]; for (let i = 0; i < n; i++) { const m = man(Go[i], z); if (m < 4) v += P1[m]; } if (v < bs) { bs = v; b = q; } } if (!G.includes(b)) p = b === p ? p : F.L[b] ?? b; }
      const los = (p / w | 0) < vy; for (let i = 0; i < n && !dood; i++) { const g = G[i], L = F.JB[g]; if (!L || !L.length) continue; let z = -1; const m = man(g, p); if (!los && rnd() < .8) { const lx = Math.abs(g % w - p % w) > Math.abs((g / w | 0) - (p / w | 0)); let k = 0; for (const q of L) if (man(q, p) < m) { const wg = ((q / w | 0) === (g / w | 0)) === lx ? 2 : 1; k += wg; if (rnd() * k < wg) z = q; } } if (z < 0) z = L[rnd() * L.length | 0]; if (z === p) dood = 1; else if (!G.includes(z)) G[i] = z; } }
    if (!dood && D[p] <= 0) ok++; }
  return ok / N;
}
/* Avoid instead of escape: only leave the start strip where nobody is near the way in. c = {G, x, t: seconds since the start, ga: already going}. -> {ga, x: best column} */
function ingang(c) {
  const x0 = c.x0 ?? 22, x1 = c.x1 ?? 37, r = c.r ?? 32 /* last hunted row */, ruim = x => { let d = 12, n = 0; for (const [a, b] of c.G) { d = Math.min(d, Math.abs(a - x) + Math.max(0, r - b)); if (Math.abs(a - x) <= 3 && b >= r - 10) n++; } return d - .7 * n; };
  const nodig = (c.nodig ?? 7) - Math.max(0, c.t - (c.geduld ?? 40)) / 10, hier = ruim(c.x); let bx = c.x, b = hier; for (let x = x0; x <= x1; x++) { const v = ruim(x) - .4 * Math.abs(x - c.x) - 1.5; if (v > b) { b = v; bx = x; } }
  return { ga: hier >= Math.max(3, nodig) - (c.ga ? 2 : 0), x: bx };
}
/* steps to the goal; a seat costs one step more (extra click) */
function afstanden(V, doel, links, S) { if (S) { const D = {}, C = doel.map(k => [0, k]), terug = {}; for (const k in links || {}) (terug[links[k]] = terug[links[k]] || []).push(k); while (C.length) { let m = 0; for (let i = 1; i < C.length; i++) if (C[i][0] < C[m][0]) m = i; const [d, k] = C.splice(m, 1)[0]; if (k in D) continue; D[k] = d; const kost = 1 + (S[k] ? .8 : 0), buren = z => { const [x, y] = z.split(',').map(Number); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const q = (x + a) + ',' + (y + b); if (V[q] && !(q in D)) C.push([d + kost, q]); } }; if (!(links && links[k])) buren(k); for (const van of terug[k] || []) { if (!(van in D)) D[van] = d; buren(van); } } return D; } const D = {}, Q = doel.slice(), terug = {}; for (const k in links || {}) (terug[links[k]] = terug[links[k]] || []).push(k); doel.forEach(k => { D[k] = 0; }); for (const k of Q) { const [x, y] = k.split(',').map(Number), zet = q => { if (V[q] && !(q in D)) { D[q] = D[k] + 1; Q.push(q); } }; if (!(links && links[k])) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) zet((x + a) + ',' + (y + b)); for (const van of terug[k] || []) { const [p, r] = van.split(',').map(Number); if (!(van in D)) D[van] = D[k]; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) zet((p + a) + ',' + (r + b)); } } return D; }
/* ==== end core ==== */
/* The white tile = where to click. On the start strip: veiligeStap (wait for a clear column). In the field: jagerStap, one click up to 11 tiles far, planned for a hand that is 0.4 s late and for the screen going on and off at random.
   sim/gremlins2.js (real timing, human hand 0.4-0.5 s, real walking paths): 86 % per try against 63 % for the old one; live 15 of 20 before the last tuning. */
const DUUR_AAN = [5.4,3,2,2.1,1,2,2.1,2.1,1,2,1,5,1,4.1,2,3,1,1.2,3.8,3.8,1.2,2.4,3.7,1.2,2.5].map(v => Math.max(2, Math.round(v * 2))), DUUR_UIT = [.9,2,1,2,3.1,1,2,1,2,1.1,7.1,1,4,3,4,7.1,1,3,5,2,2.1,2,1,1].map(v => Math.max(2, Math.round(v * 2))); /* measured day 1, in half seconds */
let GV = null; const grVeld = () => { if (GV) return GV; const V = {}, J = {}, D = []; for (let x = GB.x0; x <= GB.x1; x++) { for (let y = GB.b - 1; y <= GB.o + 3; y++) { V[x + ',' + y] = 1; if (y > GB.b && y < GB.o) J[x + ',' + y] = 1; } D.push(x + ',' + (GB.b - 1)); } GV = veldMaak(V, J, afstanden(V, D)); GV.H = new Uint8Array(4096); for (const k in J) { const [x, y] = k.split(',').map(Number); GV.H[y * 64 + x] = 1; } return GV; };
let gGa = false, gH = [], gR = [], gKlik = null, gKlikT = -1e9, gAdv = null, gMe = '', gMeT = 0, gG = '', gGT = 0, gS = null, gST = 0, gSpoor = '', gVolg = null;
const gTempo = () => gR.length < 4 ? 400 : gR.slice().sort((a, b) => a - b)[gR.length >> 1];
api.on('MoveAvatar', p => { if (p.direction !== 'OUT' || !GB) return; try { const q = window.makeReader(p.raw); gKlik = [q.int(), q.int()]; gKlikT = performance.now(); const h = gH.find(e => e[1] === gKlik.join()); if (h) { gR.push(gKlikT - h[0]); if (gR.length > 15) gR.shift(); } } catch (_) {} });
const gWeg = () => { gGa = false; gH = []; gKlik = null; gAdv = null; gSpoor = ''; };
function grAdvies(x, y, G, scherm, bez, t) {
  const nu = performance.now(), k = x + ',' + y, gs = G.map(g => g.join()).sort().join(';');
  if (gMe !== k) { const o = gMe.split(',').map(Number); if (gMe && Math.max(Math.abs(o[0] - x), Math.abs(o[1] - y)) > 2) gWeg(); gMe = k; gMeT = nu; }
  if (gG !== gs) { gG = gs; gGT = nu; } if (gS !== scherm) { gS = scherm; gST = nu; }
  const tt = Math.max(0, Room.id === 5067507 ? t - 45 /* practice clock starts at 60 */ : t < 15 ? t : Math.max(t, t * 120 / rondeDuur)); /* shorter round = more hurry */
  /* avoid instead of escape: stay behind the line, or walk along it, until nobody is near the way in */
  let naarIn = false; if (y > GB.o) { const q = ingang({ G, x, x0: GB.x0, x1: GB.x1, r: GB.o - 1, t: tt, ga: gGa, nodig: 5, geduld: 30 }); if (tt < 15) q.ga = false; /* day 1: leaving in the first 20 s 15 of 43 made it, later 22 of 31 */ gGa = q.ga; if (!q.ga) { gAdv = null; const o = [0, -1, 1].map(d => q.x + d).find(a => a >= GB.x0 && a <= GB.x1 && !bez.has(a + ',' + (GB.o + 1))); return o === undefined || o === x ? [x, y] : [o, GB.o + 1]; } naarIn = true; } else gGa = true;
  const sp = Math.floor((nu - gMeT) / 1000) + '|' + k + '|' + gs + '|' + scherm + '|' + gKlik; if (sp === gSpoor && gAdv) return gAdv; gSpoor = sp;
  const naarIk = 500 - (nu - gMeT) % 500, naarG = 500 - (nu - gGT) % 500, rt = gTempo(); let pk = gKlik; for (let i = gH.length - 1; i >= 0; i--) if (Math.max(gH[i][0] + rt, gKlikT + 330) <= nu + naarIk - 50) pk = gH[i][1].split(',').map(Number);
  if (pk && (pk[0] < GB.x0 || pk[0] > GB.x1 || pk[1] < GB.b - 1 || pk[1] > GB.o + 3)) pk = null;
  gAdv = jagerStap(grVeld(), { me: [x, y], klik: pk, laat: .5, lag: 1, pauze: 1, eerst: naarIk <= naarG ? 'ik' : 'zij', vorig: gAdv, trouw: 8, G, bez, anderen: [...bez].map(q => q.split(',').map(Number)).filter(q => q[0] >= GB.x0 && q[0] <= GB.x1 && q[1] >= GB.b - 1 && q[1] <= GB.o + 3), af: 100, N: 64, H: 14, ver: 11, jaag: .85, talm: 4, stond: Math.floor((nu - gMeT) / 500), strook: GB.o - 1, rand: GB.o, ga: naarIn, dw: y >= GB.o ? .3 + Math.max(0, tt - 60) * .05 : 1.3 + .03 * tt /* on the start strip: picky while there is time (crossing takes 12 s of the 120); in the field: go on */, ritme: { aan: scherm, net: Math.floor((nu - gST) / 500), AAN: DUUR_AAN, UIT: DUUR_UIT } });
  const d = gAdv.join(); if (!gH.length || gH[0][1] !== d) gH.unshift([nu, d]); gH = gH.filter(q => nu - q[0] < 1500 || q === gH[0]); return gAdv;
}
let volg = null, openT = 0, opStrook = false;
api.every(40, () => {
  volg = null;
  if (!GB || !aan.alles || !aan.route || !inZone()) { openT = 0; return; }
  const me = api.self(), F = Object.values(Room.floorItems), nu = performance.now();
  const open = !F.some(f => /porteverr/.test(f.classname)) /* practice room: no gates, always open */ || F.some(f => f.y === GB.o && /porteverr/.test(f.classname) && String((f.stuff && f.stuff.state) ?? f.extra) !== '0');
  if (!open) openT = 0; else if (!openT) openT = nu;
  if (!me) return;
  const x = me.nextX ?? me.x, y = me.nextY ?? me.y, strook0 = x >= GB.x0 && x <= GB.x1 && y > GB.o && y <= GB.o + 3;
  if (Room.id === 5067507 && strook0 && !opStrook) openT = nu - 60000; /* practice room is endless: the clock starts again at every try, waiting at most 25 s */
  opStrook = strook0 || (opStrook && x >= GB.x0 && x <= GB.x1 && y === GB.o); /* stepping between gate row and strip is not a new try */
  if (x < GB.x0 || x > GB.x1 || y < GB.b || y > GB.o + 3) return;
  if (!open) { volg = { wacht: 'poort dicht' }; return; }
  const bez = new Set(); Object.values(Room.users).forEach(u => { if (u.name !== _selfName) bez.add((u.nextX ?? u.x) + ',' + (u.nextY ?? u.y)); });
  const pr = F.filter(f => f.classname === 'cine_projector'), G = F.filter(f => /munchling/.test(f.classname) && f.x >= GB.x0 && f.x <= GB.x1 && f.y > GB.b && f.y < GB.o).map(f => [f.x, f.y]);
  const n = grAdvies(x, y, G, !pr.length || pr.some(f => String((f.stuff && f.stuff.state) ?? f.extra) !== '0'), bez, (nu - openT) / 1000);
  volg = n && (n[0] !== x || n[1] !== y) ? { stap: n } : { wacht: 'WACHT HIER' };
});
let R = { kamer: 0, doel: null, pad: null };
api.every(80, () => {
  const z = SAFE, me = api.self();
  if (!GB || !me || !aan.alles || !aan.route) { R.pad = null; return; }
  const x = me.nextX ?? me.x, y = me.nextY ?? me.y, [x0, onder, x1] = z[0], boven = z[1][3];
  if (R.kamer !== Room.id) R = { kamer: Room.id, doel: null, pad: null };
  if (x < x0 || x > x1) { R.pad = null; return; }
  if (y >= onder && R.doel !== boven) { R.doel = boven; R.pad = null; }
  else if (y <= boven && R.doel !== onder) { R.doel = onder; R.pad = null; }
  if (R.doel == null) R.doel = boven;
  const nu = performance.now(), T = {}, DR = {}, P = {};
  Object.values(M).forEach(o => {
    if (!o.vast) return;
    T[o.x + ',' + o.y] = 1;
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const n = Math.abs(a) + Math.abs(b), k = (o.x + a) + ',' + (o.y + b); if (n && n < 4) DR[k] = (DR[k] || 0) + [0, 14, 7, 2][n]; }
    if (Math.max(Math.abs(o.x - x), Math.abs(o.y - y)) > 1) kansen(o).forEach(([a, b, w]) => { if (w) T[a + ',' + b] = 1; });
  });
  Object.values(Room.users || {}).forEach(u => { if (u.name !== _selfName) P[(u.nextX ?? u.x) + ',' + (u.nextY ?? u.y)] = 1; });
  const dicht = (a, b) => Math.max(Math.abs(a - x), Math.abs(b - y)) <= 4;
  const vast = (a, b) => !!T[a + ',' + b] || (dicht(a, b) && !!P[a + ',' + b]);
  if (R.pad) {
    const i = R.pad.findIndex(q => q[0] === x && q[1] === y);
    if (i >= 0) R.pad = R.pad.slice(i + 1);
    const n = R.pad[0], los = !n || Math.max(Math.abs(n[0] - x), Math.abs(n[1] - y)) > 1;
    if (!los && !R.pad.some((q, i) => (i < 5 && vast(q[0], q[1])) || (i < 3 && (DR[q[0] + ',' + q[1]] || 0) >= 14))) return;
  }
  R.pad = plan(x, y, R.doel, x0, x1, vast, (a, b) => DR[a + ',' + b] || 0) || (R.pad && R.pad.length ? R.pad : null);
});
/* Chase rule (measured, 397 steps): 1 straight step per 0.5 s, mostly towards the nearest player in the field; field rows 13-32. */
const RECHT = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const inVeld = (x, y) => !GB || (y > GB.b && y < GB.o && x >= GB.x0 && x <= GB.x1);
function kansen(o) {
  let b = null, bd = 1e9;
  Object.values(Room.users || {}).forEach(u => { const x = u.nextX ?? u.x, y = u.nextY ?? u.y; if (!inVeld(x, y)) return; const d = Math.hypot(x - o.x, y - o.y); if (d < bd) { bd = d; b = [x, y]; } });
  return RECHT.filter(([a, c]) => inVeld(o.x + a, o.y + c)).map(([a, c]) => [o.x + a, o.y + c, !!b && Math.hypot(b[0] - o.x - a, b[1] - o.y - c) < bd]);
}
let tik = 0;
(function teken() {
  raf = requestAnimationFrame(teken);
  try {
    if (tik++ % 3 === 0) fit = meet() || fit;
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
    if (!fit || !aan.alles || !GB || !inZone()) return; /* only where gremlins are */
    if (aan.safe) SAFE.forEach(z => strook(g, z));
    const nu = performance.now(), L = Object.values(M).filter(o => o.vast || (o.t && nu - o.t < 2500));
    /* no walkthrough: a tile counts as taken where a player stands or is stepping to; only in the field, the strips are full anyway */
    if (aan.mens) { const z = SAFE, D = {}; Object.values(Room.users || {}).forEach(u => { if (u.name === _selfName) return; const x = u.nextX ?? u.x, y = u.nextY ?? u.y; if (!z.some(q => x >= q[0] && x <= q[2] && y >= q[1] && y <= q[3])) D[x + ',' + y] = [x, y]; }); Object.values(D).forEach(([x, y]) => vak(g, x, y, 'rgba(56,189,248,.4)')); }
    if (aan.route && R.pad && R.pad.length) {
      const me = api.self(), pt = (x, y) => [fit.s * (x - y) * 32 + fit.tx, fit.s * (x + y) * 16 + fit.ty];
      g.beginPath(); g.moveTo(...pt(me.nextX ?? me.x, me.nextY ?? me.y)); R.pad.forEach(q => g.lineTo(...pt(q[0], q[1])));
      g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,.9)'; g.stroke();
    }
    if (volg && volg.stap) vak(g, volg.stap[0], volg.stap[1], 'rgba(255,255,255,.9)');
    if (volg && volg.wacht) { const me = api.self(); if (me) { const X = fit.s * (me.x - me.y) * 32 + fit.tx, Y = fit.s * (me.x + me.y) * 16 + fit.ty - 100 * fit.s; g.font = '700 16px system-ui'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(volg.wacht, X, Y); g.fillStyle = '#fff'; g.fillText(volg.wacht, X, Y); } }
    if (aan.rond) L.forEach(o => { for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (a || b) vak(g, o.x + a, o.y + b, 'rgba(250,204,21,.25)'); });
    if (aan.stap) L.forEach(o => { if (o.vast) kansen(o).forEach(([x, y, w]) => vak(g, x, y, w ? 'rgba(251,146,60,.6)' : 'rgba(251,146,60,.2)')); else if (nu - o.t < 2500 && !o.ver) vak(g, o.x + o.dx, o.y + o.dy, 'rgba(251,146,60,.45)'); });
    if (aan.tik) L.forEach(o => vak(g, o.x, o.y, 'rgba(239,68,68,.55)'));
  } catch (e) { if (!teken.fout) { teken.fout = 1; api.log('tekenen: ' + e.message); } }
})();
/* current advice for the autoplay switch in overleefhuis.js */
(window.__lkAdv = window.__lkAdv || {}).gevaar = () => aan.alles && volg && volg.stap ? { stap: volg.stap } : null;
api.onStop(() => { delete window.__lkAdv.gevaar; });
  };
  CODE.attack = function(api, Room) {
/* Attack (real room 1 "Narnia", practice room 5066001): wolves red, white = where to click now. Looks only, sends nothing.
   Rules measured 12-28: a wolf takes 1 straight step per 0.5 s, about 75-85 % towards the nearest player in the field (rows 19+) at any distance, random while nobody is in the field; snow piles stop the wolf but are not safe, and you only step on one by clicking exactly on it; touched = back to the start row; goal = arrow plates 45/46,45.
   The advice plays every click up to 5 tiles away out in ~30 possible futures (jager.js, simulation sim/attack.js). */
const OPT = { alles: ['Alles aan', 1], tik: ['Wolven (rood)', 1], stap: ['Naast wolf (oranje)', 1], klik: ['Klik hier (wit)', 1], lijn: ['Weg naar doel (groen)', 1], mens: ['Bezet door speler (blauw)', 1] };
let aan = {}; try { aan = JSON.parse(localStorage.getItem('__lk_attack')) || {}; } catch (_) {}
for (const k in OPT) if (!(k in aan)) aan[k] = OPT[k][1];
const inh = api.panel('Attack', ''), doos = inh.parentNode, kruis = doos.querySelector('[data-x]');
doos.style.width = '210px'; kruis.textContent = '\u2013'; kruis.onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
for (const k in OPT) {
  const b = document.createElement('button');
  const kleur = () => { b.textContent = OPT[k][0] + ': ' + (aan[k] ? 'AAN' : 'UIT'); b.style.background = aan[k] ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan[k] ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };
  b.style.cssText = 'display:block;width:100%;margin-bottom:6px;padding:8px;border:0;border-radius:8px;cursor:pointer;font:600 12px system-ui';
  b.onclick = () => { aan[k] = aan[k] ? 0 : 1; localStorage.setItem('__lk_attack', JSON.stringify(aan)); kleur(); b.blur(); }; kleur(); inh.append(b);
}
const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; api.dom(cv);
let raf = 0, tik = 0, fit = null; api.onStop(() => cancelAnimationFrame(raf));
/* ---- jager.js ---- */
function veldMaak(V, J, D, links, S) {
  const w = 64, n = w * w, F = { w, V: new Uint8Array(n), J: new Uint8Array(n), D: new Float32Array(n).fill(99), S: new Uint8Array(n), B: [], JB: [], L: {} }, I = k => { const [x, y] = k.split(',').map(Number); return y * w + x; };
  for (const k in V) F.V[I(k)] = 1; for (const k in J) F.J[I(k)] = 1; for (const k in S || {}) F.S[I(k)] = 1; for (const k in D) F.D[I(k)] = D[k]; for (const k in links || {}) F.L[I(k)] = I(links[k]);
  for (const k in { ...V, ...J }) { const i = I(k), x = i % w, y = i / w | 0, b = [], j = []; for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) { const X = x + a, Y = y + c; if (X < 0 || Y < 0 || X >= w || Y >= w) continue; const q = Y * w + X; if (F.V[q] && (!a || !c || F.V[y * w + X] || F.V[Y * w + x])) b.push(q); /* never slanting between two closed tiles */ if (F.J[q] && Math.abs(a) + Math.abs(c) === 1) j.push(q); } F.B[i] = b; F.JB[i] = j; }
  return F;
}
/* every tile you can reach with one click within R steps: {tile: [steps...]}; vol = Set of taken tiles */
function paden(F, van, R, vol) { /* like the server walks (measured 12-29): fewest steps, no needless diagonals, diagonal steps FIRST and the straight ones last */
  const w = F.w, P = { [van]: [] }, dg = { [van]: 0 }; let rij = [van];
  for (let r = 0; r < R && rij.length; r++) { const ou = {}, dn = {}, rc = {}, nw = [];
    for (const k of rij) { if (k !== van && (F.S[k] || F.L[k] !== undefined)) continue;
      for (const q of F.B[k]) { if (P[q] || vol.has(q)) continue; const recht = q % w === k % w || (q / w | 0) === (k / w | 0) ? 1 : 0, d = dg[k] + 1 - recht;
        if (ou[q] === undefined) nw.push(q); else if (d > dn[q] || (d === dn[q] && recht <= rc[q])) continue; ou[q] = k; dn[q] = d; rc[q] = recht; } }
    for (const q of nw) { P[q] = P[ou[q]].concat(q); dg[q] = dn[q]; } rij = nw; }
  return P; }
function jagerStap(F, c) {
  const w = F.w, D = F.D, N = c.N || 32, H = c.H || 12, jaag = c.jaag ?? .8, vy = c.veilig || 0, R = c.ver || 1, wacht = c.wacht || 0, I = q => q[1] * w + q[0], me = I(c.me), kl0 = c.klik ? I(c.klik) : me, G0 = c.G.map(I), n = G0.length, bez = new Set([...c.bez].map(k => I(k.split(',').map(Number)))), AN = c.anderen.map(I).filter(q => F.H ? F.H[q] : (q / w | 0) >= (c.veilig || 0));
  const LAG = c.lag || 0, G = new Int32Array(n), Go = new Int32Array(n), P1 = [40, 7, 2.2, .5], man = (a, b) => Math.abs(a % w - b % w) + Math.abs((a / w | 0) - (b / w | 0)), cheb = (a, b) => Math.max(Math.abs(a % w - b % w), Math.abs((a / w | 0) - (b / w | 0)));
  let s = 1; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const bij = (p, X) => { X = X || G; let v = 0; for (let i = 0; i < n; i++) { const m = man(X[i], p); if (m < 4) v += P1[m]; } return v; }, op = p => { for (let i = 0; i < n; i++) if (G[i] === p) return true; return false; };
  const over = p => F.L[p] ?? p;
  const beleid = p => { let b = p, bs = 1e9; for (const q of F.B[p]) { const z = q === p ? p : over(q), v = D[z] + (LAG ? bij(z, Go) : bij(z)); if (v < bs) { bs = v; b = q; } } return b; }; /* lag: later clicks react to where the hunters were one step ago, like a hand does */
  const vol = new Set([...bez, ...G0]); vol.delete(me); const PD = paden(F, me, R + 1, vol), PK = kl0 !== me ? paden(F, me, 14, vol)[kl0] || [] : [];
  const druk = AN.length ? G0.map(g => { let b = -1, m = 1e9; for (const a of AN) { const k = man(a, g); if (k < m) { m = k; b = a; } } return b; }) : null; /* nearest other player per hunter (others stand still in the play-out) */
  const trek = (aan, net) => { const L = aan ? c.ritme.AAN : c.ritme.UIT; for (let i = 0; i < 12; i++) { const v = L[rnd() * L.length | 0]; if (v > net) return Math.round(v - net); } return 1; }; /* steps left of this phase */
  const speel = (o, van, tot) => { let som = 0;
    for (let r = van; r < tot; r++) {
      s = r * 7919 + 13; for (let i = 0; i < n; i++) G[i] = G0[i]; const wt = c.laat ? (r % 8 < c.laat * 8 ? 1 : 0) : wacht; let mag = !c.ritme || c.ritme.aan, rest = c.ritme ? trek(mag, c.ritme.net) : 1e9; let p = me, uit = -1, fase = wt ? 0 : 1, stil = 0, i0 = 0, weg = PD[o];
      const ik = t => { if (t >= wt && fase === 0) { fase = 1; if (p !== me) { const k = weg.indexOf(p); if (k >= 0) i0 = k + 1; else { fase = 3; } } else i0 = 0; } let q = -1; if (fase === 0) { q = PK[t] ?? -1; if (q < 0) return; } else if (fase === 3) { /* the click lands one step further on: straight to it from there */ let bs = cheb(p, o); for (const k of F.B[p]) { if (k === p || (F.S[k] && k !== o)) continue; const v = cheb(k, o) + .01 * man(k, o); if (v < bs) { bs = v; q = k; } } if (q < 0) fase = 2; } else if (fase === 1) { q = weg[i0++] ?? -1; if (q < 0) { fase = 2; if (o === me && p === me && t <= wt) return; if (c.pauze && o !== me) stil = t + c.pauze; } } if (t < stil) return; if (fase === 2) q = beleid(p); if (q === p || op(q)) return; p = over(q); if (D[p] === 0) uit = t + 1; };
      const zij = t => { if (rest-- <= 0) { mag = !mag; rest = trek(mag, 0) - 1; } if (!mag) return; if (c.stil && t < c.stil) return; /* hunters surely stand still for this many steps */ const los = F.H ? !F.H[p] : (p / w | 0) < vy; /* on the safe start rows nobody is hunted: hunters wander */
        for (let i = 0; i < n; i++) { const g = G[i], L = F.JB[g]; if (!L || !L.length) continue; let doel = los ? -1 : p, m = los ? 1e9 : man(g, p); if (druk && druk[i] >= 0) { const k = man(g, druk[i]); if (k < m) { m = k; doel = druk[i]; } } let z = -1;
        if (doel >= 0 && rnd() < jaag) { const lx = Math.abs(g % w - doel % w) > Math.abs((g / w | 0) - (doel / w | 0)); let k = 0; for (const q of L) if (man(q, doel) < m) { const wg = ((q / w | 0) === (g / w | 0)) === lx ? 2 : 1; k += wg; if (rnd() * k < wg) z = q; } } if (z < 0) z = L[rnd() * L.length | 0];
        if (z === p) { uit = t + 1 + c.af; return; } if (!op(z)) G[i] = z; } };
      for (let t = 0; t < H && uit < 0; t++) { if (!t) Go.set(G); const oud = LAG ? G.slice() : null; if (c.eerst ? c.eerst === 'ik' : rnd() < .5) { ik(t); if (uit < 0) zij(t); } else { zij(t); if (uit < 0) ik(t); } if (LAG) Go.set(oud); }
      som += uit >= 0 ? uit : H + D[p] * (c.dw || 1.3) + bij(p) * .8;
    } return som; };
  const K = [me], x0 = c.me[0], y0 = c.me[1]; for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const x = x0 + a, y = y0 + b; if ((!a && !b) || x < 0 || y < 0 || x >= w || y >= w) continue; const k = y * w + x; if (F.V[k] && PD[k] && !(c.strook && c.me[1] > c.strook + (c.rand ? 1 : 0) && y > c.strook) && !(c.rand && y === c.rand)) K.push(k); } /* on the start strip: only stay or go; never aim for the gate row (a hunter in front of it touches you there) */
  if (c.ga && K.length > 1) K.shift();
  /* rough round first, then only the best ones in detail */
  const n1 = Math.min(8, N), v0 = c.vorig ? I(c.vorig) : -1; let T = K.map(k => ({ k, v: speel(k, 0, n1) / n1 })); if (N > n1) { T.sort((a, b) => a.v - b.v); T = T.filter((t, i) => i < 9 || t.k === v0); for (const t of T) t.v = (t.v * n1 + speel(t.k, n1, N)) / N; }
  let b = null, bs = 1e9; for (const t of T) { const v = t.v + (c.rand && y0 === c.rand && t.k === me ? 25 : 0) + (c.talm && t.k === me && F.H && F.H[me] ? c.talm * (1 + Math.min(c.stond || 0, 8) / 2) : 0) /* standing still in the field looks safer than it is: they close in (live 12-29: 2 of 3 deaths after 10-15 s of waiting) */ - (t.k === v0 && v0 !== me ? (c.trouw ?? .5) : 0); if (v < bs) { bs = v; b = t.k; } }
  if (c.zeker && b !== me && c.me[1] > c.strook) { /* leaving the start strip: the best of many noisy options looks better than it is, so test it once more with fresh throws */ const n2 = c.zeker, g = speel(b, 1000, 1000 + n2) / n2, st = speel(me, 1000, 1000 + n2) / n2; if (g + (c.blijf || 0) > st) b = me; }
  return [b % w, b / w | 0];
}
/* chance (0..1) to cross from tile `van` without being caught when you leave now: plays the whole crossing N times with a simple walker that reacts one step late */
function kans(F, c, van) {
  const w = F.w, D = F.D, I = q => q[1] * w + q[0], G0 = c.G.map(I), n = G0.length, G = new Int32Array(n), Go = new Int32Array(n), N = c.KN || 32, vy = c.veilig || 0, P1 = [40, 7, 2.2, .5], man = (a, b) => Math.abs(a % w - b % w) + Math.abs((a / w | 0) - (b / w | 0));
  let s = 1, ok = 0; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  for (let r = 0; r < N; r++) { s = r * 7919 + 13; for (let i = 0; i < n; i++) G[i] = G0[i]; let p = I(van), dood = 0;
    for (let t = 0; t < 45 && !dood && D[p] > 0; t++) { Go.set(G);
      { let b = p, bs = 1e9; for (const q of F.B[p]) { const z = q === p ? p : F.L[q] ?? q; let v = D[z]; for (let i = 0; i < n; i++) { const m = man(Go[i], z); if (m < 4) v += P1[m]; } if (v < bs) { bs = v; b = q; } } if (!G.includes(b)) p = b === p ? p : F.L[b] ?? b; }
      const los = (p / w | 0) < vy; for (let i = 0; i < n && !dood; i++) { const g = G[i], L = F.JB[g]; if (!L || !L.length) continue; let z = -1; const m = man(g, p); if (!los && rnd() < .8) { const lx = Math.abs(g % w - p % w) > Math.abs((g / w | 0) - (p / w | 0)); let k = 0; for (const q of L) if (man(q, p) < m) { const wg = ((q / w | 0) === (g / w | 0)) === lx ? 2 : 1; k += wg; if (rnd() * k < wg) z = q; } } if (z < 0) z = L[rnd() * L.length | 0]; if (z === p) dood = 1; else if (!G.includes(z)) G[i] = z; } }
    if (!dood && D[p] <= 0) ok++; }
  return ok / N;
}
/* Avoid instead of escape: only leave the start strip where nobody is near the way in. c = {G, x, t: seconds since the start, ga: already going}. -> {ga, x: best column} */
function ingang(c) {
  const x0 = c.x0 ?? 22, x1 = c.x1 ?? 37, r = c.r ?? 32 /* last hunted row */, ruim = x => { let d = 12, n = 0; for (const [a, b] of c.G) { d = Math.min(d, Math.abs(a - x) + Math.max(0, r - b)); if (Math.abs(a - x) <= 3 && b >= r - 10) n++; } return d - .7 * n; };
  const nodig = (c.nodig ?? 7) - Math.max(0, c.t - (c.geduld ?? 40)) / 10, hier = ruim(c.x); let bx = c.x, b = hier; for (let x = x0; x <= x1; x++) { const v = ruim(x) - .4 * Math.abs(x - c.x) - 1.5; if (v > b) { b = v; bx = x; } }
  return { ga: hier >= Math.max(3, nodig) - (c.ga ? 2 : 0), x: bx };
}
/* steps to the goal; a seat costs one step more (extra click) */
function afstanden(V, doel, links, S) { if (S) { const D = {}, C = doel.map(k => [0, k]), terug = {}; for (const k in links || {}) (terug[links[k]] = terug[links[k]] || []).push(k); while (C.length) { let m = 0; for (let i = 1; i < C.length; i++) if (C[i][0] < C[m][0]) m = i; const [d, k] = C.splice(m, 1)[0]; if (k in D) continue; D[k] = d; const kost = 1 + (S[k] ? .8 : 0), buren = z => { const [x, y] = z.split(',').map(Number); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const q = (x + a) + ',' + (y + b); if (V[q] && !(q in D)) C.push([d + kost, q]); } }; if (!(links && links[k])) buren(k); for (const van of terug[k] || []) { if (!(van in D)) D[van] = d; buren(van); } } return D; } const D = {}, Q = doel.slice(), terug = {}; for (const k in links || {}) (terug[links[k]] = terug[links[k]] || []).push(k); doel.forEach(k => { D[k] = 0; }); for (const k of Q) { const [x, y] = k.split(',').map(Number), zet = q => { if (V[q] && !(q in D)) { D[q] = D[k] + 1; Q.push(q); } }; if (!(links && links[k])) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) zet((x + a) + ',' + (y + b)); for (const van of terug[k] || []) { const [p, r] = van.split(',').map(Number); if (!(van in D)) D[van] = D[k]; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) zet((p + a) + ',' + (r + b)); } } return D; }

/* ---- field ---- */
/* Nothing about the room is fixed: any room with wolves counts. The place of the field is read from the snow piles (day 1: x 40-51, y 18-38), jump tiles from the furniture, the safe start rows are given up the moment a wolf walks there. */
let LINK = {}, X0 = 38, X1 = 53, Y0 = 15, Y1 = 45, JY0 = 19, JY1 = 44, plaatsT = -1e9, plaatsK = '', plaatsKamer = 0, wolfKamer = false, strookNu = 19;
function plaats() {
  const nu = performance.now(), nieuw = plaatsKamer !== Room.id; plaatsKamer = Room.id; if (!nieuw && nu - plaatsT < 1000) return; plaatsT = nu; const A = Object.values(Room.floorItems || {}); wolfKamer = A.some(f => /c19_wolf/.test(f.classname || '')); if (!wolfKamer) return;
  const S = A.filter(f => f.classname === 'xmas08_snowpl'); let dx = 0, dy = 0; if (S.length >= 10 && Room.id !== 5066001) { dx = Math.min(...S.map(f => f.x)) - 40; dy = Math.min(...S.map(f => f.y)) - 18; } if (nieuw) strookNu = 19;
  const T = A.filter(f => f.classname === 'bb_rnd_tele' && f.y === 30 + dy && (f.x === 38 + dx || f.x === 53 + dx)), k = [Room.id, dx, dy, S.length, T.length, strookNu].join(); if (k === plaatsK) return; plaatsK = k; F = null;
  X0 = 38 + dx; X1 = 53 + dx; Y0 = 15 + dy; Y1 = 45 + dy; JY0 = strookNu + dy; JY1 = 44 + dy; const a = X1 + ',' + (30 + dy), b = X0 + ',' + (30 + dy); LINK = T.length === 2 || Room.id === 5066001 ? { [a]: b, [b]: a } : {};
}
let F = null, plan0 = '', kamer = 0, doel = null, W = [], pad = [], DD = {}, laatst = 0, mijnKlik = null, klikT = -1e9, stapMe = '', stapMeT = 0, stapW = '', stapWT = 0;
/* your own reaction: how long the clicked tile had been the advice; from 350 ms on the plan starts one step later (sim/attack.js: 17 -> 39 % per try at 400 ms, but worse when you are quicker) */
let HIST = [], REACT = []; const tempo = () => REACT.length < 4 ? 350 : REACT.slice().sort((a, b) => a - b)[REACT.length >> 1];
const stand = document.createElement('div'); stand.style.cssText = 'font:700 13px system-ui;margin-bottom:8px;text-align:center'; inh.prepend ? inh.prepend(stand) : inh.append(stand);
api.on('MoveAvatar', p => { if (p.direction !== 'OUT') return; try { const r = window.makeReader(p.raw); mijnKlik = [r.int(), r.int()]; klikT = performance.now(); const h = HIST.find(q => q[1] === mijnKlik.join()); if (h) { REACT.push(performance.now() - h[0]); if (REACT.length > 15) REACT.shift(); } } catch (_) {} });
const op = u => [u.nextX ?? u.x, u.nextY ?? u.y], inVeld = (x, y) => x >= X0 && x <= X1 && y >= Y0 && y <= Y1;
function veld() {
  if (F && kamer === Room.id && plan0 === Room.floorPlan) return F; kamer = Room.id; plan0 = Room.floorPlan; const v = String(plan0 || '').split(/\r/), V = {}, J = {}, H = new Set(Object.values(Room.floorItems).filter(f => f.classname === 'xmas08_snowpl').map(f => f.x + ',' + f.y));
  for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { if (((v[y] || '')[x] || 'x') === 'x' || (x === X0 && y !== Y0 + 15)) continue; V[x + ',' + y] = 1; if (y >= JY0 && y <= JY1 && x > X0 && !LINK[x + ',' + y] && !H.has(x + ',' + y)) J[x + ',' + y] = 1; }
  const S = {}; H.forEach(k => { S[k] = 1; }); DD = afstanden(V, [X0 + 7, X0 + 8].map(x => x + ',' + Y1).filter(k => V[k]), LINK, S); return F = veldMaak(V, J, DD, LINK, S);
}
let spoor = '', spoorT = 0; /* new advice the moment something moves: every 0.1 s earlier counts (300 ms 92 %, 400 ms 41 % per try in the simulation) */
api.every(25, () => {
  const me = api.self(), m = me && op(me), hier = (plaats(), wolfKamer) && !(m && Room.id === 5066001 && (m[0] < 38 || m[1] > 46)); doos.style.display = hier ? '' : 'none';
  if (!hier || !m) { doel = null; W = []; pad = []; spoor = ''; return; }
  W = [];
  for (const f of Object.values(Room.floorItems || {})) if (/c19_wolf/.test(f.classname || '') && inVeld(f.x, f.y)) { W.push([f.x, f.y]); if (f.y < JY0 && f.y >= Y0) { strookNu = f.y - Y0 + 15; plaatsT = -1e9; } }
  if (!inVeld(...m) || m[1] >= Y1) { doel = null; mijnKlik = null; pad = []; spoor = ''; return; }
  const nuS = performance.now(); if (stapMe !== m.join()) { const o = stapMe.split(",").map(Number); if (stapMe && Math.max(Math.abs(o[0] - m[0]), Math.abs(o[1] - m[1])) > 2) { mijnKlik = null; doel = null; HIST = []; } /* touched or jumped: old clicks are void */ stapMe = m.join(); stapMeT = nuS; } { const k = W.join(';'); if (stapW !== k) { stapW = k; stapWT = nuS; } }
  const sp = m + '|' + W.join(';') + '|' + mijnKlik; if (sp === spoor && nuS - spoorT < 250) return; spoor = sp; spoorT = nuS; pad = [];
  veld(); const bez = new Set(), anderen = []; for (const u of Object.values(Room.users || {})) if (u.name !== _selfName) { const q = op(u); bez.add(q.join()); if (inVeld(...q)) anderen.push(q); }
  /* hunters that share a tile (start of the game) count once each; the click you made last is where you are going now */
  /* you and the wolves both step every 500 ms: who moves first, which click counts for your next step (the newest advice you had time to act on), and keep to the plan while you are under way.
     Without this the advice jumped back and forth and walked you into a wolf (live 12-29). sim/attack2.js, reaction 0.4 s: 63 -> 79 % per try, 0.28 s: 81 -> 89 %. */
  const naarIk = 500 - (nuS - stapMeT) % 500, naarW = 500 - (nuS - stapWT) % 500, rt = tempo(); let pk = mijnKlik; for (let i = HIST.length - 1; i >= 0; i--) if (Math.max(HIST[i][0] + rt, klikT + 330) <= nuS + naarIk - 50) pk = HIST[i][1].split(',').map(Number);
  doel = jagerStap(F, { me: m, klik: pk && inVeld(...pk) ? pk : null, laat: .5, eerst: naarIk <= naarW ? 'ik' : 'zij', vorig: doel, trouw: 4, veilig: JY0, G: W, bez, anderen, af: 60, N: 96, H: 12, ver: 11 });
  const nu = performance.now(), dk = doel.join(); if (!HIST.length || HIST[0][1] !== dk) HIST.unshift([nu, dk]); HIST = HIST.filter(q => nu - q[0] < 1200 || q === HIST[0]); stand.textContent = m[1] < JY0 ? 'Veilige strook: wolven dwalen' : 'Jouw reactie \u00b1' + (tempo() / 1000).toFixed(1) + ' s';
  let k = doel.join(); for (let i = 0; i < 40 && DD[LINK[k] || k] > 0; i++) { pad.push(k.split(',').map(Number)); const [x, y] = (LINK[k] || k).split(',').map(Number); let b = null; for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) { const q = (x + a) + ',' + (y + c); if (q in DD && (!b || DD[q] < DD[b])) b = q; } if (!b) break; k = b; }
});
function los(P) { const n = P.length; if (n < 2) return null; const a = [0, 0, 0, 0]; P.forEach(p => p.forEach((v, i) => { a[i] += v / n; })); let u = 0, d = 0; P.forEach(p => { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; }); if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] }; }
function meet() {
  const E = window.RoomEngine; let c = null, best = 0; document.querySelectorAll('canvas').forEach(k => { if (k === cv) return; const r = k.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; c = r; } });
  if (!E || !c) return null; const dpr = window.devicePixelRatio || 1, rid = E.activeRoomId > 0 ? E.activeRoomId : Room.id;
  const A = Object.values(Room.floorItems).filter(f => f.classname === 'xmas08_snowpl'), n = Math.max(1, Math.floor(A.length / 24)), refs = A.filter((_, i) => i % n === 0);
  const P = []; refs.forEach(f => { try { const q = E.getRoomObjectScreenLocation(rid, f.id, 10, 1); if (q && isFinite(q.x)) P.push([(f.x - f.y) * 32, (f.x + f.y) * 16 - (+f.z || 0) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (_) {} });
  const f = los(P); return f && (los(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f);
}
const pt = (x, y) => [fit.s * (x - y) * 32 + fit.tx, fit.s * (x + y) * 16 + fit.ty];
function vak(g, x, y, kleur) { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const p = pt(x + a, y + b); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); g.fillStyle = kleur; g.fill(); }
function tekst(g, t, x, y) { g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, x, y); g.fillStyle = '#fff'; g.fillText(t, x, y); }
(function teken() {
  raf = requestAnimationFrame(teken);
  try {
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (!wolfKamer || !aan.alles || doos.style.display === 'none') return;
    if (tik++ % 3 === 0) fit = meet() || fit; if (!fit) return;
    if (aan.stap) { const Z = {}; W.forEach(w => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(d => { Z[(w[0] + d[0]) + ',' + (w[1] + d[1])] = 1; })); for (const k in Z) if (k in DD) { const [x, y] = k.split(',').map(Number); vak(g, x, y, 'rgba(251,146,60,.5)'); } }
    if (aan.tik) W.forEach(w => vak(g, w[0], w[1], 'rgba(239,68,68,.6)'));
    const me = api.self(); if (!me) return; const m = op(me);
    if (aan.mens && doel) for (const u of Object.values(Room.users || {})) { const q = op(u); if (u.name !== _selfName && inVeld(...q)) vak(g, q[0], q[1], 'rgba(56,189,248,.4)'); }
    if (!doel) return;
    if (aan.lijn && pad.length > 1) { g.strokeStyle = 'rgba(34,197,94,.75)'; g.lineWidth = 3; g.beginPath(); pad.forEach((q, i) => { const p = pt(q[0], q[1]), v = pad[i - 1]; i && Math.max(Math.abs(q[0] - v[0]), Math.abs(q[1] - v[1])) < 2 ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.stroke(); }
    if (aan.klik) { const stil = doel[0] === m[0] && doel[1] === m[1]; vak(g, doel[0], doel[1], 'rgba(255,255,255,.92)'); if (stil) { const p = pt(m[0], m[1]); g.font = '700 16px system-ui'; tekst(g, 'BLIJF STAAN', p[0], p[1] - 100 * fit.s); } else { const a = pt(m[0], m[1]), b = pt(doel[0], doel[1]); g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); if (LINK[doel.join()]) { g.font = '700 14px system-ui'; tekst(g, 'SPRONG', b[0], b[1] + 5); } } }
  } catch (e) { if (!teken.fout) { teken.fout = 1; api.log('tekenen: ' + e.message); } }
})();
/* current advice for the autoplay switch in overleefhuis.js */
(window.__lkAdv = window.__lkAdv || {}).attack = () => aan.alles && doel ? { stap: doel } : null;
api.onStop(() => { delete window.__lkAdv.attack; });
  };
  CODE.breek = function(api, Room) {
/* The Polar Express (1), "Drowning Tiles": tile goes yellow > orange > red > gone. Marks shaky tiles by how far they are and shows the best open spot. Looks only, sends nothing. */
const KAMERS = { 5066001: [3, 18, 30, 61] } /* only the practice room has other things near the field; any other room with enough of these tiles counts by itself */, GROOT = /BigDalle/, KLEIN = /dalleblanche/;
const OPT = { alles: ['Alles aan', 1], wankel: ['Wankele tegels', 1], plek: ['Beste plek (wit)', 1], knel: ['Knelpunten (paars)', 1], weg: ['Uitwegen-teller', 1], blokkeer: ['Blokkeerplek (roze)', 1], mens: ['Bezet door speler (blauw)', 1] };
let aan = {}; try { aan = JSON.parse(localStorage.getItem('__lk_breek')) || {}; } catch (_) {}
for (const k in OPT) if (!(k in aan)) aan[k] = OPT[k][1];
const inh = api.panel('Tegels', ''), doos = inh.parentNode, kruis = doos.querySelector('[data-x]');
doos.style.width = '210px'; kruis.textContent = '\u2013'; kruis.onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
for (const k in OPT) {
  const b = document.createElement('button');
  const kleur = () => { b.textContent = OPT[k][0] + ': ' + (aan[k] ? 'AAN' : 'UIT'); b.style.background = aan[k] ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan[k] ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };
  b.style.cssText = 'display:block;width:100%;margin-bottom:6px;padding:8px;border:0;border-radius:8px;cursor:pointer;font:600 12px system-ui';
  b.onclick = () => { aan[k] = aan[k] ? 0 : 1; localStorage.setItem('__lk_breek', JSON.stringify(aan)); kleur(); b.blur(); }; kleur(); inh.append(b);
}
const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; api.dom(cv);
/* ==== breek core (plak.js) ==== */
function breekPad(x, y, a, b, P) { /* the way the server walks over open floor: slanting first, then straight; null when somebody stands in the way (the detour is not known) */ const r = []; while (x !== a || y !== b) { x += Math.sign(a - x); y += Math.sign(b - y); if (P.has(x + ',' + y)) return null; r.push(x + ',' + y); } return r; }
/* How long do you last on each piece? Every tile is as likely to go next; when your piece is cut in two you have 4.5 s to walk to the bigger part. Plays that out N times. T = {tile id: [cells]} -> {tile id: number of tiles that go before you are out} plus .ver = {tile id: mean steps too far to reach the rest of the piece in time} */
function breekDelen(T, N) {
  const I = Object.keys(T), n = I.length, van = {}, B = I.map(() => new Set()); I.forEach((t, i) => T[t].forEach(k => { van[k] = i; }));
  I.forEach((t, i) => T[t].forEach(k => { const [x, y] = k.split(',').map(Number); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const q = van[(x + a) + ',' + (y + b)]; if (q !== undefined && q !== i) B[i].add(q); } })); const A = B.map(b => [...b]);
  const deel = (i, L, z, m) => { const r = [i]; z[i] = m; for (const u of r) for (const v of A[u]) if (L[v] && z[v] !== m) { z[v] = m; r.push(v); } return r; };
  const uit = {}, ver = {}, z0 = new Int32Array(n), alles = new Uint8Array(n).fill(1); let m = 0;
  for (let i = 0; i < n; i++) { if (z0[i]) continue; const D = deel(i, alles, z0, ++m); let som = 0;
    for (let q = 0; q < N; q++) { const L = new Uint8Array(n), z = new Int32Array(n); for (const d of D) L[d] = 1; let c = D.length, t = 0, mm = 0; const o = Array.from({ length: n }, (_, k) => k); for (let k = n - 1; k >= 0; k--) { const j = Math.floor(Math.random() * (k + 1)); const w = o[k]; o[k] = o[j]; o[j] = w; t++; const g = o[k]; if (!L[g]) continue; L[g] = 0; if (!--c) break; let best = null; for (const v of A[g]) if (L[v] && z[v] <= 0 | z[v] !== mm) { if (best && best.includes(v)) continue; const p = deel(v, L, z, ++mm); if (!best || p.length > best.length) best = p; if (p.length === c) break; } if (best && best.length < c) { L.fill(0); for (const v of best) L[v] = 1; c = best.length; } } som += t; }
    for (const d of D) uit[I[d]] = som / N;
    for (const d of D) { const S = { [d]: 0 }, R = [d]; let v = 0; for (const u of R) for (const w of A[u]) if (!(w in S)) { S[w] = S[u] + 1; R.push(w); v += Math.max(0, S[w] - 3); } ver[I[d]] = v / D.length; } }
  return { uit, ver };
}
function breekPlan(s) {
  const { cel, over, P } = s, hand = s.hand ?? 450, W = { ver: 7, drempel: 5, uitw: 1.3, stap: .6, druk: 1.2, klik: .5, deel: 40, mid: 1.5, spreid: 2.5, ...(s.W || {}) }, kl = s.klik && s.klik.join() !== s.me.join() ? breekPad(...s.me, ...s.klik, P) || [] : [], tijd = k => k in cel ? over[k] ?? Infinity : -1;
  const start = hd => { const n = kl.length && hd > s.rest ? Math.min(kl.length, Math.ceil((hd - s.rest) / 500)) : 0; return { via: kl.slice(0, n), van: n ? kl[n - 1].split(',').map(Number) : s.me, t0: kl.length ? s.rest : s.rest + Math.ceil(Math.max(0, hd - s.rest) / 500) * 500 }; };
  /* you count on the old tile until the step is done */
  const loop = (van, p, t0) => { if (tijd(van) < t0 + (p.length ? 600 : 0)) return -1; let t = t0; for (let i = 0; i < p.length; i++) { t += 500; if (tijd(p[i]) < t + (i + 1 < p.length ? 600 : 100)) return -1; } return t; };
  /* fast grid: G 1 = good and free tile, Z = which 2x2 tile it belongs to, S = own worth, V = worth of the best spot you can still reach from it over good tiles, also with several clicks */
  const G = new Uint8Array(4096), Z = new Int32Array(4096), S = new Float64Array(4096), V = new Float64Array(4096).fill(-1e9), L = [], ix = k => { const c = k.indexOf(','); return +k.slice(0, c) + 64 * +k.slice(c + 1); };
  for (const k in cel) { const i = ix(k); Z[i] = s.tegel ? s.tegel[k] : i + 1; if (cel[k] === 0) { L.push(k); if (!P.has(k)) G[i] = 1; } }
  if (!breekPlan.R) { breekPlan.R = []; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (a || b) { let x = 0, y = 0; const r = []; while (x !== a || y !== b) { x += Math.sign(a - x); y += Math.sign(b - y); r.push(x + 64 * y); } breekPlan.R.push(r); } }
  const T = {}; for (const k of L) (T[Z[ix(k)]] ||= []).push(k); const sl = Object.keys(T).map(t => t + ':' + T[t].length).join(); if (breekPlan.sl !== sl) { breekPlan.sl = sl; const n = Object.keys(T).length; breekPlan.D = breekDelen(T, n > 90 ? 6 : n > 50 ? 20 : 60); } const DL = breekPlan.D, max = Math.max(1, ...Object.values(DL.uit));
  const druk = new Uint8Array(4096); for (const q of P) { const i = ix(q); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) druk[i + a + 64 * b]++; }
  /* own accounts stay about 6 tiles apart */
  const EI = (s.eigen || []).map(k => k.split(',').map(Number)), bij = k => { if (!EI.length) return 0; const [x, y] = k.split(',').map(Number); let n = 0; for (const [a, b] of EI) n += Math.max(0, 6 - Math.max(Math.abs(a - x), Math.abs(b - y))); return n * W.spreid; };
  const waarde = k => { const i = ix(k), T = new Set(); for (const r of breekPlan.R) { let ok = 1; for (const d of r) if (!G[i + d]) { ok = 0; break; } if (ok) { const z = Z[i + r[r.length - 1]]; if (z !== Z[i]) T.add(z); } } return W.deel * (DL.uit[Z[i]] || 0) / max - W.mid * (DL.ver[Z[i]] || 0) + Math.min(6, T.size) * W.uitw - druk[i] * W.druk - bij(k); };
  for (const k of L) { const i = ix(k); S[i] = waarde(k); if (G[i]) V[i] = S[i]; }
  for (let ver = 1, n = 0; ver && n < 60; n++) { ver = 0; for (const k of L) { const i = ix(k); if (!G[i]) continue; let m = V[i]; for (let a = -1; a < 2; a++) for (let b = -64; b < 65; b += 64) { const w = V[i + a + b] - W.stap - (V[i + a + b] === S[i + a + b] ? W.klik : 0); if (w > m + .01) m = w; } if (m > V[i]) { V[i] = m; ver = 1; } } }
  const score = k => k in cel ? cel[k] === 0 ? S[ix(k)] : waarde(k) : -1e9;
  const mk = s.me.join(), nood = (cel[mk] || 0) > 0, st = start(hand), [x0, y0] = st.van; let b = null, bw = -1e9;
  const weeg = (st, a, c) => { const k = a + ',' + c, p0 = breekPad(...st.van, a, c, P); if (!p0 || cel[k] !== 0 || P.has(k)) return null; const p = st.via.concat(p0); if (!p.length || loop(mk, p, st.t0) < 0) return null; let w = V[ix(k)] - W.stap * p.length; if (loop(mk, p, st.t0 + 500) < 0) w -= 6; if (loop(mk, p, st.t0 + 1000) < 0) w -= 4; return w; };
  for (let i = -W.ver; i <= W.ver; i++) for (let j = -W.ver; j <= W.ver; j++) { const w = weeg(st, x0 + i, y0 + j); if (w !== null && w > bw) { bw = w; b = [x0 + i, y0 + j]; } }
  if (s.doel && s.doel.join() !== mk) { const w = weeg(start(Math.max(0, hand - (s.oud || 0))), ...s.doel); if (w !== null && (b === null || w + (nood ? 30 : 4) > bw)) { b = s.doel; bw = w; return { x: b[0], y: b[1], nood }; } }
  if (nood) { if (b) return { x: b[0], y: b[1], nood }; /* no clean click: the neighbour that lasts longest */ let m = tijd(mk), z = null; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const k = (s.me[0] + i) + ',' + (s.me[1] + j); if ((i || j) && !P.has(k) && tijd(k) > m + 200) { m = tijd(k); z = [s.me[0] + i, s.me[1] + j]; } } return z && { x: z[0], y: z[1], nood }; }
  return b && bw > score(mk) + W.drempel ? { x: b[0], y: b[1], nood } : null;
}
/* ==== end core ==== */
/* cells: {"x,y": n}. Finds tiles that one player can close off (articulation points) and, per tile, how big the area is that a single blocker cannot split (largest biconnected block). */
function knelpunten(cells) {
  const K = Object.keys(cells), I = {}; K.forEach((k, i) => { I[k] = i; });
  const N = K.map(k => { const [x, y] = k.split(',').map(Number), r = []; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const q = I[(x + a) + ',' + (y + b)]; if ((a || b) && q !== undefined) r.push(q); } return r; });
  const d = new Array(K.length).fill(0), low = d.slice(), groot = d.slice(), blok = {}; let t = 0;
  for (let s = 0; s < K.length; s++) {
    if (d[s]) continue;
    d[s] = low[s] = ++t; const st = [[s, -1, 0]], E = [s]; let kind = 0; if (!N[s].length) groot[s] = 1;
    while (st.length) {
      const top = st[st.length - 1], [u, p] = top;
      if (top[2] < N[u].length) { const v = N[u][top[2]++]; if (v === p) continue; if (d[v]) low[u] = Math.min(low[u], d[v]); else { d[v] = low[v] = ++t; E.push(v); st.push([v, u, 0]); } continue; }
      st.pop(); if (p < 0) continue;
      low[p] = Math.min(low[p], low[u]);
      if (low[u] >= d[p]) { if (p === s) kind++; else blok[K[p]] = 1; const c = [p]; let w; do { w = E.pop(); c.push(w); } while (w !== u); c.forEach(q => { groot[q] = Math.max(groot[q], c.length); }); }
    }
    if (kind > 1) blok[K[s]] = 1;
  }
  const g = {}; K.forEach((k, i) => { g[k] = groot[i]; }); return { blok, groot: g };
}
/* best choke tile to stand on: cuts most players off from the largest part. cells as in knel.js, spelers = ["x,y"], ik = {tile: steps}. Returns {k, n} or null */
function blokkeerplek(cells, blok, spelers, ik, eigen = []) { /* eigen = tiles of own accounts: never cut those off */
  let best = null;
  for (const b in blok) {
    if (!(b in ik) || ik[b] > 8) continue;
    const zien = { [b]: 1 }, D = [];
    for (const k in cells) { if (zien[k]) continue; const deel = [k]; zien[k] = 1; for (let i = 0; i < deel.length; i++) { const [x, y] = deel[i].split(',').map(Number); for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) { const q = (x + a) + ',' + (y + c); if (q in cells && !zien[q]) { zien[q] = 1; deel.push(q); } } } D.push(deel); }
    D.sort((p, q) => q.length - p.length);
    const vast = new Set(D.slice(1).flat()), n = eigen.some(s => vast.has(s)) ? 0 : spelers.filter(s => vast.has(s)).length;
    if (n && (!best || n * 10 - ik[b] > best.w)) best = { k: b, n, w: n * 10 - ik[b] };
  }
  return best;
}
let BP = null, bpT = 0;
/* How many players are needed to lock you in at (x,y): number of ways out (sharing no tile) to more than R tiles away, at most max.
   cells = {"x,y":..} walkable, bezet = Set of tiles where someone already stands. */
function uitwegen(cells, bezet, x, y, R, max) {
  const S = x + ',' + y, ok = k => k in cells && !bezet.has(k), door = {}, terug = {}; /* door[k] = next tile of the path through k */
  const buren = k => { const [a, b] = k.split(',').map(Number), r = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (i || j) r.push((a + i) + ',' + (b + j)); return r; };
  const ver = k => { const [a, b] = k.split(',').map(Number); return Math.max(Math.abs(a - x), Math.abs(b - y)) > R; };
  let n = 0; const eerste = new Set();
  while (n < max) {
    /* states: "k|i" arrived at a tile, "k|o" may leave it; a tile in use can only be entered to push its path back */
    const van = { [S + '|o']: null }, q = [S + '|o']; let eind = null;
    for (let h = 0; h < q.length && !eind; h++) {
      const st = q[h], k = st.slice(0, -2), uit = st.slice(-1) === 'o', zet = s => { if (!(s in van)) { van[s] = st; q.push(s); } };
      if (uit) { if (k !== S && ver(k) && door[k] === undefined) { eind = st; break; } for (const b of buren(k)) if (b !== S && ok(b) && door[k] !== b && !(k === S && eerste.has(b))) zet(b + '|i'); if (door[k] !== undefined) zet(k + '|i'); }
      else if (door[k] === undefined) zet(k + '|o');
      else if (terug[k] !== S) zet(terug[k] + '|o');
    }
    if (!eind) break;
    const pad = []; for (let s = eind; s; s = van[s]) pad.unshift(s);
    const weg = [], bij = [];
    for (let i = 1; i < pad.length; i++) { const a = pad[i - 1], b = pad[i], ka = a.slice(0, -2), kb = b.slice(0, -2); if (ka === kb) continue; if (a.endsWith('o') && b.endsWith('i')) bij.push([ka, kb]); else weg.push([kb, ka]); }
    weg.forEach(([a, b]) => { if (door[a] === b) delete door[a]; if (terug[b] === a) delete terug[b]; });
    bij.forEach(([a, b]) => { if (a === S) eerste.add(b); else door[a] = b; terug[b] = a; });
    door[eind.slice(0, -2)] = 'EIND'; n++;
  }
  return n;
}
let UW = null, uwT = 0;
let KN = { blok: {}, groot: {} }, knT = 0, opgesloten = false;
/* tile clock: when did each tile last change colour; the length of one colour is learned (1.5 s in the event, faster in the practice room) */
let klok = {}, duur = [], fase = 1500, klik = null, klikT = 0, doelT = 0, nood = false, stapT = 0, stapK = '';
api.on('MoveAvatar', p => { if (p.direction !== 'OUT') return; const d = makeReader(p.raw), a = d.int(), b = d.int(); klik = [a, b]; klikT = Date.now(); });
let cel = {}, doel = null, fit = null, raf = 0, refs = [], tik = 0;
api.onStop(() => cancelAnimationFrame(raf));
/* practice room holds several games: only help for the game you stand in */
const inZone = () => { if (Room.id !== 5066001) return true; const m = api.self(); if (!m) return true; const x = m.nextX ?? m.x, y = m.nextY ?? m.y; return x < 37 && y > 21; };
const stand = f => String((f.stuff && f.stuff.state) ?? f.extra);

/* a room counts from 60 tiles on; it stays on while the tiles break away */
let tkId = 0, tk = false, tkT = 0; const tegelKamer = () => { const nu = Date.now(); if (tkId !== Room.id) { tkId = Room.id; tk = false; tkT = 0; klok = {}; duur = []; fase = 1500; } if (!tk && nu - tkT > 400) { tkT = nu; let n = 0; for (const f of Object.values(Room.floorItems || {})) if (GROOT.test(f.classname || '')) n += 4; else if (KLEIN.test(f.classname || '')) n++; tk = n >= 60; } return tk; };
api.every(80, () => {
  const hier = tegelKamer() && inZone(); doos.style.display = hier ? '' : 'none';
  if (!hier) { cel = {}; doel = null; refs = []; fit = null; return; }
  const c = {}, tegel = {}, over = {}, nu = Date.now();
  for (const f of Object.values(Room.floorItems || {})) {
    const n = f.classname || '', g = GROOT.test(n) ? 2 : KLEIN.test(n) ? 1 : 0;
    const B = KAMERS[Room.id]; if (!g || (B && (f.x < B[0] || f.x > B[1] || f.y < B[2] || f.y > B[3])) || (Room.id === 1 && g === 1 && f.x >= 48)) continue;
    const n3 = Math.min(3, Math.max(0, +stand(f) || 0)); /* measured: 0 fine, 1 yellow, 2 orange, 3 red, 1.5 s each, then gone */
    const o = klok[f.id]; if (!o || o.n !== n3) { if (o && n3 === o.n + 1 && o.n > 0 && nu - o.t > 200 && nu - o.t < 2500) { duur.push(nu - o.t); if (duur.length > 9) duur.shift(); if (duur.length > 2) fase = [...duur].sort((p, q) => p - q)[duur.length >> 1]; } klok[f.id] = { n: n3, t: nu }; }
    const rest = n3 ? Math.max(0, (4 - n3) * fase - (nu - klok[f.id].t)) : Infinity;
    for (let a = 0; a < g; a++) for (let b = 0; b < g; b++) { const k = (f.x + a) + ',' + (f.y + b); if (k in c && c[k] >= n3) continue; c[k] = n3; tegel[k] = f.id; over[k] = rest; }
  }
  cel = c;
  if (Date.now() - knT > 240) { knT = Date.now(); const heel = {}; for (const k in c) if (c[k] < 2) heel[k] = 0; KN = knelpunten(heel); }
  const me = api.self(); opgesloten = false; if (!me) { doel = null; return; }
  const x = me.nextX ?? me.x, y = me.nextY ?? me.y, P = new Set(), EI = [];
  Object.values(Room.users || {}).forEach(u => { if (u.name === _selfName) return; const k = (u.nextX ?? u.x) + ',' + (u.nextY ?? u.y); P.add(k); if ((window.__lkVriend || (() => false))(u.name)) EI.push(k); });
  if (!((x + ',' + y) in c)) { doel = BP = UW = null; return; }
  let max = 1; for (const k in KN.groot) max = Math.max(max, KN.groot[k]);
  opgesloten = (KN.groot[x + ',' + y] || 0) < Math.min(24, max * .5);
  /* steps over tiles, for the block spot */
  const D = { [x + ',' + y]: 0 }, rij = [[x, y]]; for (const [a, b] of rij) for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const q = (a + i) + ',' + (b + j); if (!(q in c) || q in D || P.has(q) || c[q] >= 3) continue; D[q] = D[a + ',' + b] + 1; rij.push([a + i, b + j]); }
  const loopt = me.nextX !== null && me.nextX !== undefined && (me.nextX !== me.x || me.nextY !== me.y), sk = x + ',' + y; if (sk !== stapK) { stapK = sk; stapT = nu; }
  if (klik && (klik.join() === sk || (!loopt && nu - klikT > 900))) klik = null;
  const adv = breekPlan({ cel: c, over, tegel, me: [x, y], rest: loopt ? Math.max(0, 500 - (nu - stapT)) : 0, P, klik, doel, oud: nu - doelT, groot: KN.groot, eigen: EI });
  nood = !!(adv && adv.nood); if (!adv) doel = null; else if (!doel || doel[0] !== adv.x || doel[1] !== adv.y) { doel = [adv.x, adv.y]; doelT = nu; }
  /* several blockers: ways out here, against how many players are close enough (6 tiles) to close them; good spots get points for ways out */
  if (Date.now() - uwT > 300) {
    uwT = Date.now(); const heel = {}; for (const k in c) if (c[k] < 2) heel[k] = 0;
    const dicht = (a, b) => [...P].filter(k => { const [p, q] = k.split(',').map(Number); return k in heel && Math.max(Math.abs(p - a), Math.abs(q - b)) <= 6; }).length;
    UW = { n: uitwegen(heel, P, x, y, 5, 5), bij: dicht(x, y) };
  }
  if (Date.now() - bpT > 240) { bpT = Date.now(); const heel = {}; for (const k in c) if (c[k] < 2) heel[k] = 0; BP = blokkeerplek(heel, KN.blok, [...P], D, EI); }
});

function los(P) { const n = P.length; if (n < 2) return null; const a = [0, 0, 0, 0]; P.forEach(p => p.forEach((v, i) => { a[i] += v / n; })); let u = 0, d = 0; P.forEach(p => { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; }); if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] }; }
function meet() {
  const E = window.RoomEngine; let c = null, best = 0;
  document.querySelectorAll('canvas').forEach(k => { if (k === cv) return; const r = k.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; c = r; } });
  if (!E || !c) return null;
  const dpr = window.devicePixelRatio || 1, rid = E.activeRoomId > 0 ? E.activeRoomId : Room.id;
  refs = refs.filter(f => Room.floorItems[f.id]); /* tiles vanish during the game */
  if (refs.length < 3) { const A = Object.values(Room.floorItems), V = A.filter(f => /streetlight|xmasdecor/.test(f.classname || '')); refs = V.length >= 3 ? V.slice(0, 40) : A.filter(f => /cstm_wired_hide|^wf_|xmas08|bc_alpha/.test(f.classname || '') && (+f.z || 0) < 2).slice(0, 40); } /* no lamps (practice room): fixed small furni */
  const P = []; refs.forEach(f => { try { const q = E.getRoomObjectScreenLocation(rid, f.id, 10, 1); if (q && isFinite(q.x)) P.push([(f.x - f.y) * 32, (f.x + f.y) * 16 - (+f.z || 0) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (_) {} });
  const f = los(P); return f && (los(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f);
}
function vak(g, x, y, kleur) { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const X = fit.s * (x + a - y - b) * 32 + fit.tx, Y = fit.s * (x + a + y + b) * 16 + fit.ty; i ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.fillStyle = kleur; g.fill(); }
const KL = [null, 'rgba(250,204,21,.45)', 'rgba(249,115,22,.55)', 'rgba(220,38,38,.7)'];
(function teken() {
  raf = requestAnimationFrame(teken);
  try {
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
    if (!tk || !aan.alles) return;
    if (tik++ % 3 === 0) fit = meet() || fit;
    if (!fit) return;
    if (aan.wankel) for (const k in cel) if (cel[k]) { const [x, y] = k.split(',').map(Number); vak(g, x, y, KL[Math.min(3, cel[k])]); }
    if (aan.mens) Object.values(Room.users || {}).forEach(u => { const x = u.nextX ?? u.x, y = u.nextY ?? u.y; if (u.name !== _selfName && (x + ',' + y) in cel) vak(g, x, y, 'rgba(56,189,248,.35)'); });
    if (aan.knel) for (const k in KN.blok) { const [x, y] = k.split(',').map(Number); vak(g, x, y, 'rgba(168,85,247,.55)'); }
    if (aan.knel && opgesloten) { const me = api.self(); if (me) { const X = fit.s * (me.x - me.y) * 32 + fit.tx, Y = fit.s * (me.x + me.y) * 16 + fit.ty - 100 * fit.s; g.font = '700 16px system-ui'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText('KLEIN STUK: WEG HIER', X, Y); g.fillStyle = '#fff'; g.fillText('KLEIN STUK: WEG HIER', X, Y); } }
    if (aan.weg && UW && !(aan.knel && opgesloten)) { const me = api.self(); if (me) {
      const t = UW.n === 0 ? 'INGESLOTEN' : UW.bij >= UW.n ? 'PAS OP: ' + UW.n + ' man sluit je in, ' + UW.bij + ' dichtbij' : UW.n >= 5 ? '' : UW.n + ' uitwegen';
      const X = fit.s * (me.x - me.y) * 32 + fit.tx, Y = fit.s * (me.x + me.y) * 16 + fit.ty - 100 * fit.s; g.font = '700 15px system-ui'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, X, Y); g.fillStyle = UW.bij >= UW.n ? '#ff7b6b' : '#fff'; g.fillText(t, X, Y); } }
    if (aan.blokkeer && BP) { const [x, y] = BP.k.split(',').map(Number); vak(g, x, y, 'rgba(236,72,153,.9)'); g.font = '700 15px system-ui'; g.textAlign = 'center'; const X = fit.s * (x - y) * 32 + fit.tx, Y = fit.s * (x + y) * 16 + fit.ty + 5; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText('sluit ' + BP.n + ' af', X, Y); g.fillStyle = '#fff'; g.fillText('sluit ' + BP.n + ' af', X, Y); }
    if (aan.plek && doel) { vak(g, doel[0], doel[1], 'rgba(255,255,255,.9)'); if (nood) { const X = fit.s * (doel[0] - doel[1]) * 32 + fit.tx, Y = fit.s * (doel[0] + doel[1]) * 16 + fit.ty + 5; g.font = '700 15px system-ui'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText('HIER', X, Y); g.fillStyle = '#fff'; g.fillText('HIER', X, Y); } }
  } catch (e) { if (!teken.fout) { teken.fout = 1; api.log('tekenen: ' + e.message); } }
})();
/* current advice for the autoplay switch in overleefhuis.js */
(window.__lkAdv = window.__lkAdv || {}).breek = () => aan.alles && doel ? { stap: doel } : null;
api.onStop(() => { delete window.__lkAdv.breek; });
  };
  CODE.cadeau = function(api, Room) {
/* Pakketjeshunt (Overleefhuis finale, room 1), same rules as Fairyhunt: standing next to a present (also diagonal) takes it. Shows all presents and the planned route
   (planner = tools/loterij/kern.js, pasted below: change it there and paste again). Between waves it shows where to wait. Presents wait in a pile (tile with 5 or more). Looks only, sends nothing. */
const SOORT = /present|cadeau/i;
const OPT = { alles: ['Alles aan', 1], alle: ['Alle cadeaus (geel)', 1], route: ['Route (groen)', 1], tegel: ['Loop hierheen (wit)', 1], voor: ['Reactietijd meerekenen', 1] };
let aan = {}; try { aan = JSON.parse(localStorage.getItem('__lk_cadeau')) || {}; } catch (_) {}
for (const k in OPT) if (!(k in aan)) aan[k] = OPT[k][1];
const inh = api.panel('Cadeaus', ''), doos = inh.parentNode, kruis = doos.querySelector('[data-x]');
doos.style.width = '210px'; kruis.textContent = '\u2013'; kruis.onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
for (const k in OPT) {
  const b = document.createElement('button');
  const kleur = () => { b.textContent = OPT[k][0] + ': ' + (aan[k] ? 'AAN' : 'UIT'); b.style.background = aan[k] ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan[k] ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };
  b.style.cssText = 'display:block;width:100%;margin-bottom:6px;padding:8px;border:0;border-radius:8px;cursor:pointer;font:600 12px system-ui';
  b.onclick = () => { aan[k] = aan[k] ? 0 : 1; localStorage.setItem('__lk_cadeau', JSON.stringify(aan)); kleur(); b.blur(); }; kleur(); inh.append(b);
}
const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; api.dom(cv);
let L = [], doel = null, fit = null, raf = 0, tik = 0;
api.onStop(() => cancelAnimationFrame(raf));
/* Pawn-hunt planner v2, shared by the extension, the simulation and the replay (built into pionnen-bot.js by maak.js).
   Measured 12-26: a pawn is taken as soon as an avatar's (target) tile is within 1 tile of it (reach 1); reach 0 = stand on it. The game checks every ~500 ms; a step takes ~500 ms, 8 directions.
   v2: every rival's target is guessed from his last steps, his next moves are played out N times, and that gives a real chance per pawn per moment: a 50/50 pawn first and the safe ones after it comes out by itself. */
const CORE = (function () {
  const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1], INF = 999;
  const W = { aim: 1.5, turn: 0.5, noise: 0.8, react: 0.6, runs: 16, disc: 0.95, edge: 0.012, hope: 0.4 /* below this no present is worth chasing: take the best spot for the next wave (sim 12-29: 65 -> 78 % in round 1) */, mid: 1, blur: 0.4, deep: 6, wide: 60, keep: 0.2 };
  const cheb = (a, b, c, d) => Math.max(Math.abs(a - c), Math.abs(b - d));
  let sd = 1; const rnd = () => { sd = (Math.imul(sd, 1103515245) + 12345) & 0x7fffffff; return sd / 0x7fffffff; };
  function bfs(F, x, y) { /* F: {x0,y0,w,h,free:Uint8Array} */
    const D = new Int16Array(F.w * F.h).fill(INF); if (x < F.x0 || y < F.y0 || x >= F.x0 + F.w || y >= F.y0 + F.h) return D;
    const Q = [(y - F.y0) * F.w + x - F.x0]; D[Q[0]] = 0;
    for (let q = 0; q < Q.length; q++) { const i = Q[q], a = i % F.w, b = (i / F.w) | 0; for (let k = 0; k < 8; k++) { const c = a + DX[k], d = b + DY[k]; if (c < 0 || d < 0 || c >= F.w || d >= F.h) continue; const j = d * F.w + c; if (D[j] === INF && F.free[j]) { D[j] = D[i] + 1; Q.push(j); } } }
    return D;
  }
  const at = (F, D, x, y) => (x < F.x0 || y < F.y0 || x >= F.x0 + F.w || y >= F.y0 + F.h) ? INF : D[(y - F.y0) * F.w + x - F.x0];
  /* How much does this rival walk towards p? 1 = every one of his last steps brought him closer, -1 = away. path = [[x,y],...] oldest first, last = where he is (going) now. */
  function aim(o, p) { const h = o.path; if (!h || h.length < 2) return 0; let s = 0, w = 0, g = 1; for (let k = h.length - 1; k > 0 && k > h.length - 5; k--) { s += g * (cheb(h[k - 1][0], h[k - 1][1], p.x, p.y) - cheb(h[k][0], h[k][1], p.x, p.y)); w += g; g *= 0.7; } return s / w; }
  const cost = (o, p, reach) => Math.max(0, cheb(o.x, o.y, p.x, p.y) - reach) - W.aim * aim(o, p);
  /* gone[run][pawn] = step at which a rival takes it */
  function rivals(S, reach) {
    const n = S.pawns.length, out = [], O = S.others, base = O.map(o => S.pawns.map(p => cost(o, p, reach)));
    for (let run = 0; run < W.runs; run++) {
      const gone = new Float32Array(n).fill(INF), R = O.map((o, k) => ({ x: o.x, y: o.y, t: (o.still || 0) > 3 ? 2 + rnd() * 6 : (o.still || 0) > 1 ? rnd() * 2 : 0, g: -1, k, first: true }));
      const pickGoal = r => { let b = INF, g = -1; for (let i = 0; i < n; i++) { if (gone[i] <= r.t) continue; const p = S.pawns[i], c = (r.first ? base[r.k][i] : Math.max(0, cheb(r.x, r.y, p.x, p.y) - reach)) + W.noise * -Math.log(1e-6 + rnd()); if (c < b) { b = c; g = i; } } r.g = g; r.a = g < 0 ? INF : r.t + Math.max(0, cheb(r.x, r.y, S.pawns[g].x, S.pawns[g].y) - reach); };
      for (const r of R) pickGoal(r);
      for (let it = 0; it < n * 4; it++) { let m = null; for (const r of R) if (r.a < INF && (!m || r.a < m.a)) m = r; if (!m || m.a > 24) break; const g = m.g, p = S.pawns[g];
        if (gone[g] < INF) { /* someone was first: he turns around on the way */ const e = Math.max(0, gone[g] - m.t), d = cheb(m.x, m.y, p.x, p.y), f = d ? Math.min(1, e / d) : 0; m.x = Math.round(m.x + (p.x - m.x) * f); m.y = Math.round(m.y + (p.y - m.y) * f); m.t = Math.max(m.t, gone[g]) + W.turn; }
        else { gone[g] = m.a; const d = cheb(m.x, m.y, p.x, p.y); if (d > reach) { m.x = p.x - reach * Math.sign(p.x - m.x); m.y = p.y - reach * Math.sign(p.y - m.y); } m.t = m.a + rnd() * 2 * W.react; }
        m.first = false; pickGoal(m); }
      out.push(gone);
    }
    return out;
  }
  /* best place to wait for the next wave: most tiles that are nearer to me than to anybody else */
  function mid(S, base, reach) {
    const F = S.F, N = F.w * F.h, rd = new Uint8Array(N).fill(60); let b = null; for (const o of S.others) for (let j = 0; j < N; j++) { const d = cheb(F.x0 + j % F.w, F.y0 + (j / F.w | 0), o.x, o.y); if (d < rd[j]) rd[j] = d; }
    for (let j = 0; j < N; j++) { if (!F.free[j] || base[j] > (W.mid ? 5 : 40)) continue; const a = F.x0 + j % F.w, c = F.y0 + (j / F.w | 0); let s = 0; if (!W.mid) { s = -cheb(a, c, F.x0 + (F.w - 1) / 2, F.y0 + (F.h - 1) / 2) - base[j] * 0.01; for (const o of S.others) { const d = cheb(a, c, o.x, o.y); if (d < 5) s -= (5 - d) * 0.5; } if (!b || s > b.s) b = { s, x: a, y: c }; continue; } for (let q = (j & 1); q < N; q += 2) { if (F.base && !F.base[q]) continue; const d = cheb(F.x0 + q % F.w, F.y0 + (q / F.w | 0), a, c); s += (d < rd[q] ? 1 : d === rd[q] ? 0.5 : 0) / (3 + d); } s -= base[j] * 0.05; if (!b || s > b.s) b = { s, x: a, y: c }; }
    return b ? { x: b.x, y: b.y, route: [[b.x, b.y]], ids: [], odds: [], value: 0, wait: true } : null;
  }
  /* S: {F, me:{x,y}, pawns:[{id,x,y}], others:[{x,y,path,still}], need, keep:[x,y], reach} -> {x,y,route,ids,odds,value}; still = steps he has not moved */
  function plan(S) {
    const F = S.F, reach = S.reach === 0 ? 0 : 1, cx = F.x0 + (F.w - 1) / 2, cy = F.y0 + (F.h - 1) / 2, base = bfs(F, S.me.x, S.me.y); sd = 77;
    if (!S.pawns.length) return mid(S, base, reach);
    const G = S.gone || rivals(S, reach), DD = new Map([[S.me.x + ',' + S.me.y, base]]), dist = (x, y) => { const k = x + ',' + y; let d = DD.get(k); if (!d) DD.set(k, d = bfs(F, x, y)); return d; };
    const memo = new Map(), chance = (i, t) => { const k = i * 64 + Math.min(63, t); let c = memo.get(k); if (c === undefined) { c = 0; const u = 0.5 + W.blur * Math.min(6, t); for (const g of G) { const d = g[i] - t; c += d > u ? 1 : d < -u ? 0 : 0.5 + d / u * 0.5 * (W.blur > 0); } c = (c + 0.3) / (G.length + 0.6); memo.set(k, c); } return c; }; /* same check = 50/50 */
    const need = S.need > 0 ? S.need : 99; let beam = [{ x: S.me.x, y: S.me.y, t: 0, v: 0, got: 0, m: 0, r: [], ids: [], odds: [] }], best = null;
    for (let depth = 0; depth < Math.min(W.deep, S.pawns.length); depth++) {
      const nx = [];
      for (const n of beam) { if (n.got >= need) continue; const D = dist(n.x, n.y);
        const c = S.pawns.map((p, i) => [i, cheb(n.x, n.y, p.x, p.y)]).filter(q => !(n.m >> q[0] & 1)).sort((a, b) => a[1] - b[1]).slice(0, 8);
        for (const [i] of c) { const p = S.pawns[i], T = []; for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) { const d = at(F, D, p.x + a, p.y + b); if (d < INF) T.push([p.x + a, p.y + b, d]); } if (!T.length) continue;
          const lo = Math.min(...T.map(q => q[2])); for (const [x, y, d] of T) { if (d > lo + 1) continue; const t = n.t + d, q = chance(i, t), v = n.v + q * Math.pow(W.disc, t); nx.push({ x, y, t, v, got: n.got + q, m: n.m | 1 << i, i, q, p: n }); } } }
      if (!nx.length) break; for (const n of nx) { const f = n.p.f || n; n.f = f; n.s = n.v - W.edge * cheb(n.x, n.y, cx, cy) + (S.keep && f.x === S.keep[0] && f.y === S.keep[1] ? W.keep : 0); } nx.sort((a, b) => b.s - a.s); const seen = new Set(); beam = [];
      for (const n of nx) { const k = n.m + ':' + n.x + ',' + n.y; if (seen.has(k)) continue; seen.add(k); beam.push(n); if (beam.length >= W.wide) break; }
      if (!best || beam[0].s > best.s) best = beam[0];
    }
    if (!best || best.v < W.hope) return mid(S, base, reach); /* nothing left to win: get ready for the next wave */ const R = []; for (let n = best; n.p; n = n.p) R.unshift(n); let k = 0; while (k < R.length - 1 && R[k].x === S.me.x && R[k].y === S.me.y) k++; /* already standing there: go on to the next stop */
    return { x: R[k].x, y: R[k].y, route: R.map(n => [n.x, n.y]), ids: R.map(n => S.pawns[n.i].id), odds: R.map(n => n.q), value: best.v };
  }
  return { plan, bfs, at, cheb, rivals, aim, cost, W, INF };
})();
const stand = document.createElement('div'); stand.style.cssText = 'font:700 14px system-ui;margin-bottom:8px;text-align:center'; inh.prepend ? inh.prepend(stand) : inh.append(stand);
/* your own reaction: time from new advice to your click on (or next to) it; the quick third counts */
const REACT = []; let toon = 0; const tempo = () => REACT.slice().sort((a, b) => a - b)[Math.floor(REACT.length / 3)] || 0;
api.on('MoveAvatar', p => { if (p.direction !== 'OUT' || !toon || !bewaar) return; const m = String(p.body || '').match(/-?\d+/g), q = p.parsed && p.parsed.x !== undefined ? [p.parsed.x, p.parsed.y] : klik(p) || (m && m.map(Number)); if (!q || CORE.cheb(q[0], q[1], bewaar[0], bewaar[1]) > 1) return; const d = performance.now() - toon; toon = 0; if (d < 1500) { REACT.push(d); if (REACT.length > 12) REACT.shift(); } });
function klik(p) { try { const r = window.makeReader(p.raw); return [r.int(), r.int()]; } catch (_) { return null; } }
let ik = 0, plek0 = null, oudL = new Map(), oudMe = null; /* pink counter bc_alpha99_num*4 = presents needed, green *8 = places left; my own count is an estimate: a present that vanishes next to me and to nobody else */
/* practice room holds several games: only help for the game you stand in */
const inZone = () => { if (Room.id !== 5067507) return true; const m = api.self(); if (!m) return true; const x = m.nextX ?? m.x, y = m.nextY ?? m.y; return y >= 37 && !(x < 30 && y >= 48) /* lobby */; };
const KAM = { 1: 36, 5067507: 37 }; /* real room + practice copy (1 row lower) */
let VY = 36; const pad = {}; let F = null, plan0 = '', stil = {}, bewaar = null, laatst = 0, kamer = 0; /* playing field = floor from row 36 down, on the big island (x 33 and more) */
/* any other room: 3 or more loose presents on one floor island = the playing field */
let vrij = false, vrijT = -1e9, vrijId = 0;
function eiland() {
  const v = String(Room.floorPlan || '').split(/\r/), C = {}; for (const f of Object.values(Room.floorItems || {})) if (SOORT.test(f.classname || '')) C[f.x + ',' + f.y] = (C[f.x + ',' + f.y] || 0) + 1;
  const los = Object.keys(C).filter(k => C[k] < 5), vl = (x, y) => /[0-9a-w]/.test((v[y] || '')[x] || 'x'), gez = new Set(); let best = null, bn = 2;
  for (const k of los) { if (gez.has(k)) continue; const Q = [k], S = new Set([k]); for (const q of Q) { const [x, y] = q.split(',').map(Number); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const n = (x + a) + ',' + (y + b); if (!S.has(n) && vl(x + a, y + b)) { S.add(n); Q.push(n); } } } const n = los.filter(q => S.has(q)).length; S.forEach(q => gez.add(q)); if (n > bn && S.size >= 100) { bn = n; best = S; } }
  if (!best) return null; const P = [...best].map(k => k.split(',').map(Number)), x0 = Math.min(...P.map(p => p[0])), y0 = Math.min(...P.map(p => p[1])), w = Math.max(...P.map(p => p[0])) - x0 + 1, h = Math.max(...P.map(p => p[1])) - y0 + 1, base = new Uint8Array(w * h); P.forEach(([x, y]) => { base[(y - y0) * w + x - x0] = 1; }); return { x0, y0, w, h, base, free: base };
}
function veld() {
  if (!KAM[Room.id]) return F;
  const v = String(Room.floorPlan || '').split(/\r/); if (F && plan0 === Room.floorPlan) return F; plan0 = Room.floorPlan;
  let x0 = 99, x1 = -1, y1 = -1; v.forEach((r, y) => { if (y >= VY) for (let x = 33; x < r.length; x++) if (r[x] !== 'x') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } });
  if (x1 < 0) return F = null; const w = x1 - x0 + 1, h = y1 - VY + 1, base = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) base[y * w + x] = /[0-9a-w]/.test((v[VY + y] || '')[x0 + x] || 'x') ? 1 : 0;
  return F = { x0, y0: VY, w, h, base, free: base };
}
const binnen = (x, y) => F && x >= F.x0 && y >= F.y0 && x < F.x0 + F.w && y < F.y0 + F.h && F.base[(y - F.y0) * F.w + x - F.x0];
api.every(100, () => {
  if (!KAM[Room.id]) { const t = performance.now(); if (vrijId !== Room.id) { vrijId = Room.id; vrij = false; vrijT = -1e9; F = null; plan0 = ''; } if (!vrij && t - vrijT > 700) { vrijT = t; F = eiland(); vrij = !!F; } } else if (vrijId) { vrijId = 0; F = null; plan0 = ''; }
  const er = KAM[Room.id] ? inZone() : vrij; if (er && KAM[Room.id] && VY !== KAM[Room.id]) { VY = KAM[Room.id]; F = null; } doos.style.display = er ? '' : 'none'; L = []; if (!er) { doel = null; return; } if (!veld()) return;
  const G = {}, nu = performance.now(); for (const f of Object.values(Room.floorItems || {})) if (SOORT.test(f.classname || '')) (G[f.x + ',' + f.y] = G[f.x + ',' + f.y] || []).push(f);
  for (const k in G) if (G[k].length < 5) { const [x, y] = k.split(',').map(Number); if (binnen(x, y)) L.push({ id: G[k][0].id, x, y }); }
  let me = null; const others = [];
  for (const u of Object.values(Room.users || {})) { const x = u.nextX ?? u.x, y = u.nextY ?? u.y; if (!binnen(x, y)) { delete pad[u.name]; continue; }
    const p = pad[u.name] = pad[u.name] || []; const z = p[p.length - 1]; if (!z || z[0] !== x || z[1] !== y) { p.push([x, y]); if (p.length > 6) p.shift(); stil[u.name] = nu; }
    if (u.name === _selfName) me = { x, y }; else others.push({ x, y, path: p, still: Math.floor((nu - (stil[u.name] || nu)) / 500) }); }
  const cijfer = c => { const f = Object.values(Room.floorItems).find(q => q.classname === c); return f ? +((f.stuff && f.stuff.state) ?? f.extra) || 0 : 0; }, nodig = cijfer('bc_alpha99_num*4'), plek = cijfer('bc_alpha99_num*8');
  if (plek0 !== null && plek > plek0) ik = 0; plek0 = plek; const nuL = new Map(L.map(c => [c.id, c]));
  if (oudMe) for (const [id, c] of oudL) if (!nuL.has(id) && (CORE.cheb(c.x, c.y, oudMe.x, oudMe.y) <= 1 || (me && CORE.cheb(c.x, c.y, me.x, me.y) <= 1)) && !others.some(o => CORE.cheb(c.x, c.y, o.x, o.y) <= 1)) ik++;
  oudL = nuL; oudMe = me; stand.textContent = 'Nodig ' + nodig + ' \u00b7 plekken ' + plek + (me ? ' \u00b7 jij \u00b1' + ik : '');
  if (!me) { doel = null; return; } /* spectator: only the presents */
  if (nu - laatst < 200) return; laatst = nu;
  /* only when your own clicks come half a second after the advice: plan from the tile you are on by then. Sim (sim/cadeau.js, 100 ms parts): 500 ms +7 to +10 points, but -35 when you are quicker than assumed, so it uses your measured pace. */
  let van = me, LL = L.map(c => ({ id: c.id, x: c.x, y: c.y }));
  if (aan.voor && bewaar && (bewaar[0] !== me.x || bewaar[1] !== me.y) && REACT.length >= 4 && tempo() >= 450 && nu - (stil[_selfName] || 0) < 600 && nu - (stil[_selfName] || 0) + tempo() >= 500) {
    let b = null, bd = 1e9; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const x = me.x + i, y = me.y + j; if ((!i && !j) || !binnen(x, y)) continue; const d = CORE.cheb(x, y, bewaar[0], bewaar[1]) + .01 * Math.hypot(x - bewaar[0], y - bewaar[1]); if (d < bd) { bd = d; b = { x, y }; } }
    if (b) { const over = LL.filter(c => CORE.cheb(c.x, c.y, b.x, b.y) > 1); if (over.length) { van = b; LL = over; } }
  }
  const r = CORE.plan({ F, me: van, pawns: LL, others, need: nodig ? Math.max(1, nodig - ik) : 0, keep: bewaar, reach: 1 }); doel = r; const bw = r && [r.x, r.y]; if (bw && String(bw) !== String(bewaar)) toon = performance.now(); bewaar = bw;
});
function los(P) { const n = P.length; if (n < 2) return null; const a = [0, 0, 0, 0]; P.forEach(p => p.forEach((v, i) => { a[i] += v / n; })); let u = 0, d = 0; P.forEach(p => { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; }); if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] }; }
function meet() {
  const E = window.RoomEngine; let c = null, best = 0; document.querySelectorAll('canvas').forEach(k => { if (k === cv) return; const r = k.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; c = r; } });
  if (!E || !c) return null; const dpr = window.devicePixelRatio || 1, rid = E.activeRoomId > 0 ? E.activeRoomId : Room.id;
  const A = Object.values(Room.floorItems).filter(f => f.classname === 'custom_pink_wired_tile'), n = Math.max(1, Math.floor(A.length / 24)), refs = A.filter((_, i) => i % n === 0);
  const P = []; refs.forEach(f => { try { const q = E.getRoomObjectScreenLocation(rid, f.id, 10, 1); if (q && isFinite(q.x)) P.push([(f.x - f.y) * 32, (f.x + f.y) * 16 - (+f.z || 0) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (_) {} });
  const f = los(P); return f && (los(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f);
}
const pt = (x, y) => [fit.s * (x - y) * 32 + fit.tx, fit.s * (x + y) * 16 + fit.ty];
function vak(g, x, y, kleur) { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const p = pt(x + a, y + b); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); g.fillStyle = kleur; g.fill(); }
function tekst(g, t, x, y) { g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, x, y); g.fillStyle = '#fff'; g.fillText(t, x, y); }
(function teken() {
  raf = requestAnimationFrame(teken);
  try {
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if ((!L.length && !doel) || !aan.alles) return;
    if (tik++ % 3 === 0) fit = meet() || fit; if (!fit) return;
    if (aan.alle) for (const c of L) vak(g, c.x, c.y, 'rgba(250,204,21,.65)');
    if (!doel) return; const me = api.self(); if (!me) return;
    if (aan.route && !doel.wait) { g.strokeStyle = '#22c55e'; g.lineWidth = 4; g.beginPath(); const s0 = pt(me.x, me.y); g.moveTo(s0[0], s0[1]); doel.route.slice(0, 3).forEach(q => { const p = pt(q[0], q[1]); g.lineTo(p[0], p[1]); }); g.stroke(); const c = L.find(q => q.id === doel.ids[0]); if (c) vak(g, c.x, c.y, 'rgba(34,197,94,.85)'); const q = doel.route[1]; if (q && (q[0] !== doel.x || q[1] !== doel.y)) { const p = pt(q[0], q[1]); vak(g, q[0], q[1], 'rgba(20,184,166,.5)'); g.font = '700 14px system-ui'; tekst(g, '2', p[0], p[1] + 5); } }
    if (aan.tegel) { vak(g, doel.x, doel.y, 'rgba(255,255,255,.9)'); if (doel.wait) { const p = pt(doel.x, doel.y); g.font = '700 14px system-ui'; tekst(g, 'WACHT HIER', p[0], p[1] + 5); } }
  } catch (e) { if (!teken.fout) { teken.fout = 1; api.log('tekenen: ' + e.message); } }
})();
/* current advice for the autoplay switch in overleefhuis.js */
(window.__lkAdv = window.__lkAdv || {}).cadeau = () => aan.alles && doel ? { stap: [doel.x, doel.y] } : null;
api.onStop(() => { delete window.__lkAdv.cadeau; });
  };
  CODE.freeze = function(api, Room) {
/* Freeze (any room with es_tile): shows lying snowballs with a countdown and everything they will hit (chains included), and one clear order: where to walk, when to throw, where to run after it. Looks only, sends nothing.
   Rules measured 28-12 in room 1 (frz_*.js, bommen2.js): see vries.js. Tested in sim/vries.js (human hand 0.4 s, three normal players): hit 0.25 a minute against 1.1 for a normal player, hits others 1.0 against 0.6. */
/* ==== vries.js core (plak.js) ==== */
const VW = 64, R4V = [[1, 0], [-1, 0], [0, 1], [0, -1]], R8V = R4V.concat([[1, 1], [1, -1], [-1, 1], [-1, -1]]), vi = (x, y) => y * VW + x;
function vriesMaak(T, dicht) { const F = { T: new Uint8Array(VW * VW), V: new Uint8Array(VW * VW), B: [], D: dicht, L: [] }; for (const k in T) { const [x, y] = k.split(',').map(Number), i = vi(x, y); F.T[i] = 1; F.L.push(i); if (!dicht.has(k)) F.V[i] = 1; }
  for (const i of F.L) { const b = []; if (F.V[i]) for (const [a, c] of R8V) { const q = i + c * VW + a; if (F.V[q] && (!a || !c || F.V[i + a] || F.V[i + c * VW])) b.push(q); /* never slanting between two closed tiles (0 of 1217 steps, frz_schuin.js) */ } F.B[i] = b; } return F; }
function vriesKruis(F, x, y, s) { const uit = [vi(x, y)], groot = s >= 6000, ver = groot ? 40 : Math.max(2, Math.floor(s / 1000)); for (const [a, c] of groot ? R8V : R4V) for (let i = 1; i <= ver; i++) { const X = x + a * i, Y = y + c * i; if (X < 0 || Y < 0 || X >= VW || Y >= VW) break; if (F.T[vi(X, Y)]) uit.push(vi(X, Y)); } return uit; }
/* ballen: [{x,y,s,rest}] -> {tile: [ms until each blast]}, chains included */
function vriesGevaar(F, ballen) { const B = ballen.map(b => ({ i: vi(b.x, b.y), rest: b.rest, K: vriesKruis(F, b.x, b.y, b.s) })); for (let n = 0; n < B.length; n++) { let anders = 0; for (const a of B) for (const b of B) if (a !== b && a.rest < b.rest && a.K.includes(b.i)) { b.rest = a.rest; anders = 1; } if (!anders) break; }
  const G = {}; for (const b of B) for (const k of b.K) (G[k] = G[k] || []).push(b.rest); return G; }
/* the way the server walks: fewest steps, slanting steps first */
function vriesPaden(F, van, R) { const P = { [van]: [] }, dg = { [van]: 0 }; let rij = [van]; for (let r = 0; r < R && rij.length; r++) { const ou = {}, dn = {}, rc = {}, nw = []; for (const k of rij) for (const q of F.B[k] || []) { if (P[q]) continue; const recht = q % VW === k % VW || (q / VW | 0) === (k / VW | 0) ? 1 : 0, d = dg[k] + 1 - recht; if (ou[q] === undefined) nw.push(q); else if (d > dn[q] || (d === dn[q] && recht <= rc[q])) continue; ou[q] = k; dn[q] = d; rc[q] = recht; } for (const q of nw) { P[q] = P[ou[q]].concat(q); dg[q] = dn[q]; } rij = nw; } return P; }
const vrijT = (G, k, a, b) => { const g = G[k]; if (g) for (const e of g) if (e > a - 120 && e < b + 150) return false; return true; };
/* walk path p from tile `van`, first step starts at t0: safe? A tile counts from the start of the step to it until the step away from it is done. Returns arrival time or -1 */
function vriesLoop(G, van, p, t0) { let k = van, t = t0; if (!vrijT(G, van, 0, p.length ? t0 + 500 : t0)) return -1; for (let i = 0; i < p.length; i++) { const q = p[i], tot = i + 1 < p.length ? t + 1000 : t + 500; if (!vrijT(G, q, t, tot)) return -1; k = q; t += 500; } return t; }
function vriesPlan(F, s) {
  const fel = (s.vast || 0) > ((s.W || {}).felT ?? 3000); if (fel) { /* nobody can hit me now: blasts before that moment do not count, and hunt */ const G1 = {}; for (const k in s.G) { const g = s.G[k].filter(e => e > s.vast - ((s.W || {}).felM ?? 300)); if (g.length) G1[k] = g; } s = { ...s, G: G1, W: { ...(s.W || {}), trek: 3, raak: 200, dicht: 0, wissel: 5, ...((s.W || {}).fel || {}) } }; }
  const W = { min: 1, raak: 45, blok: 3.2, plek: .8, wissel: 10, uitw: 1, dicht: 1.5, marge: 12, vast: 40, door: 20, trek: 0, spreid: 2, ...(s.W || {}) }, me = vi(...s.me), G = s.G, hand = s.hand ?? 450, WP = { 6000: 34, 7000: 15, 3000: 18, 5000: 15, 4000: 5, 2000: 5 }, bez = new Set(s.P.map(p => vi(p.x, p.y)));
  const los = k => !(G[k] && G[k].length), xy = k => [k % VW, k / VW | 0], uit = (k, o) => ({ x: k % VW, y: k / VW | 0, ...o }), kl = s.klik ? vi(...s.klik) : me, PK = kl === me ? [] : vriesPaden(F, me, 12)[kl] || [];
  /* a new click lands hd ms from now: until then I keep walking to my last click. via = those steps, van = where I then am */
  const start = hd => { const n = hd <= s.rest ? 0 : Math.min(PK.length, Math.ceil((hd - s.rest) / 500)); return { via: PK.slice(0, n), van: n ? PK[n - 1] : me, t0: PK.length > n - 1 && n ? s.rest : Math.max(s.rest, PK.length ? s.rest : s.rest + Math.ceil(Math.max(0, hd - s.rest) / 500) * 500) }; };
  const nw = start(hand), P = vriesPaden(F, nw.van, 9);
  const vijand = s.P.filter(p => !p.mijn && !(p.vast > 1500)).map(p => { const i = vi(p.x, p.y), Q = vriesPaden(F, i, 3), L = Object.keys(Q).map(Number); return { i, L, S: new Set(L) }; }), vriend = s.P.filter(p => p.mijn).map(p => vi(p.x, p.y)), kr = {}, mijnS = s.mega ? 6000 : 2000;
  /* what a ball on tile k is worth: people it probably hits (they may still walk away), blocks it opens */
  const gooiW = k => { if (kr[k]) return kr[k]; const K = vriesKruis(F, k % VW, k / VW | 0, mijnS), KS = new Set(K); let raak = 0, blok = 0; for (const v of vijand) { let n = 0; for (const q of K) if (v.S.has(q)) n++; raak += .5 * ((KS.has(v.i) ? .4 : 0) + .6 * n / Math.max(1, v.L.length)); } for (const q of K) if (F.T[q] && !F.V[q]) blok++; const vr = vriend.filter(q => KS.has(q)).length, na = vriend.reduce((n, q) => { if (KS.has(q)) return n; const B = F.B[q] || []; let m = 0; for (const v of B) if (KS.has(v)) m++; return n + (B.length ? m / B.length : 0); }, 0); /* never onto a team mate, and rather not next to one */
    return kr[k] = { w: raak * W.raak + Math.min(blok, 4) * W.blok - vr * 90 - na * 25, raak, blok, KS }; };
  /* throwing on k with the ball lying at time t (then the first step away at t + d0): nearest one-click way out of the cross, or -1 */
  const weg = (k, t, d0) => { const { KS } = gooiW(k), Q = vriesPaden(F, k, 5), G2 = {}, T = [t + 2000].filter(e => e > (s.vast || 0) - 300); if (G[k]) { const e = Math.min(...G[k].filter(v => v > t)); if (isFinite(e)) T.push(e); } if (!T.length) return Number(Object.keys(Q).find(q => Q[q].length === 1) ?? k); /* chain */ for (const q in G) G2[q] = G[q]; for (const q of KS) G2[q] = (G2[q] || []).concat(T);
    let b = -1, bw = 1e9, n = 0; for (const q in Q) { const l = Q[q].length; if (!l || l > 4 || KS.has(+q) || !los(q) || bez.has(+q)) continue; const e = vriesLoop(G2, k, Q[q], t + d0); if (e < 0 || e > Math.min(...T) - 100) continue; n++; let m = 0; for (const v of F.B[q]) if (!KS.has(v) && los(v)) m++; const w = l * 2 - m * .5; if (w < bw) { bw = w; b = +q; } } return n >= W.uitw ? b : -1; };
  const thuis = !los(me), staat = !PK.length;
  if (!thuis && staat && s.ballen > 0 && F.V[me] && !(s.rest > 100 && s.vorige && G[vi(...s.vorige)])) { const g = gooiW(me); if (g.w >= W.min) { const v = weg(me, 0, 1000); if (v >= 0) return uit(me, { soort: 'gooi', raak: g.raak, blok: g.blok, vlucht: xy(v) }); } }
  const waarde = (st, k, p) => { const heel = st.via.concat(p), d = heel.length; let e; if (!d) { if (thuis) return null; e = 0; } else { e = vriesLoop(G, me, heel, st.t0); if (e < 0 || !vrijT(G, k, e, e + 1100)) return null; } let w = -.3 * d, kp = 0; if (d) { /* spare time: still safe when the click comes a step (or two) late? */ if (vriesLoop(G, me, heel, st.t0 + 500) >= 0) w += W.marge; if (vriesLoop(G, me, heel, st.t0 + 1000) >= 0) w += W.marge * .6; } else w += W.marge * 1.6; const dc = Math.pow(.86, d); for (const z of heel) { if (!thuis && !los(z)) w -= W.door; const q = s.kracht[z]; if (q) kp += (WP[q] || 3); } w += kp * dc; if (!los(k)) w -= 14; let m = 0; for (const q of F.B[k] || []) if (los(q)) m++; w += Math.min(5, m) * .5;
    let g = null; if (s.ballen > 0 || d > 2) { g = gooiW(k); if (g.w >= W.min) w += g.w * W.plek * dc; else g = null; } for (const v of vijand) { const a = Math.max(Math.abs(v.i % VW - k % VW), Math.abs((v.i / VW | 0) - (k / VW | 0))); if (a < 2) w -= W.dicht; } for (const p of s.P) if (p.eigen || p.mijn) w -= (p.eigen ? W.spreid : W.spreid / 2) * Math.max(0, 6 - Math.max(Math.abs(p.x - k % VW), Math.abs(p.y - (k / VW | 0)))); /* own accounts and team mates spread over the field */ if (W.trek && vijand.length) { let m = 99; for (const v of vijand) m = Math.min(m, Math.max(Math.abs(v.i % VW - k % VW), Math.abs((v.i / VW | 0) - (k / VW | 0)))); w -= W.trek * Math.max(0, m - 2); } /* hunt: get within throwing range of the nearest player who can be hit */ return { w, g, kp, e }; };
  let b = null, bw = -1e9, bv = null; for (const q in P) { const k = +q; if (bez.has(k)) continue; const v = waarde(nw, k, P[q]); if (v && v.w > bw) { bw = v.w; b = k; bv = v; } }
  /* keep the last advice until you arrive, unless it became unsafe or something much better turned up */
  if (s.doel && vi(...s.doel) !== me) { const k = vi(...s.doel), st = start(Math.max(0, hand - (s.oud || 0))), p = bez.has(k) ? null : vriesPaden(F, st.van, 12)[k]; if (p) { const v = waarde(st, k, p); if (v && (b === null || !los(b) || los(k)) && (b === null || v.w + (thuis || (s.oud || 0) < 600 || (s.vorige && G[vi(...s.vorige)]) ? W.vast : W.wissel) > bw)) { b = k; bv = v; } } }
  if (b === null) { /* no whole click is safe: best single step, the one that blows up last */ let m = -1; b = nw.van; for (const q of (F.B[nw.van] || []).concat(nw.van)) { if (bez.has(q) && q !== me) continue; const e = G[q] ? Math.min(...G[q]) : 1e9; if (e > m) { m = e; b = q; } } return uit(b, { soort: b === me ? 'wacht' : 'weg' }); }
  if (b === me) return uit(me, { soort: 'wacht' });
  let dan = null; if (bv.g && s.ballen > 0 && los(b)) { const v = weg(b, bv.e + 200, 1000); if (v >= 0) dan = xy(v); }
  return uit(b, { soort: thuis ? 'weg' : 'loop', kracht: bv.kp > 0, dan });
}
/* ==== end core ==== */
const LONT = 2000, RECHT = [[1, 0], [-1, 0], [0, 1], [0, -1]], SCHUIN = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const OPT = { alles: ['Alles aan', 1], kruis: ['Ontploffing (rood)', 1], tel: ['Aftellen', 1], veilig: ['Loop- en vluchttegel', 1], gooi: ['Aanvallen (GOOI)', 1], kracht: ['Power-ups tonen', 1] };
let aan = {}; try { aan = JSON.parse(localStorage.getItem('__lk_freeze')) || {}; } catch (_) {}
for (const k in OPT) if (!(k in aan)) aan[k] = OPT[k][1];
const inh = api.panel('Freeze', ''), doos = inh.parentNode, kruis = doos.querySelector('[data-x]');
doos.style.width = '210px'; kruis.textContent = '\u2013'; kruis.onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
for (const k in OPT) {
  const b = document.createElement('button');
  const kleur = () => { b.textContent = OPT[k][0] + ': ' + (aan[k] ? 'AAN' : 'UIT'); b.style.background = aan[k] ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan[k] ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };
  b.style.cssText = 'display:block;width:100%;margin-bottom:6px;padding:8px;border:0;border-radius:8px;cursor:pointer;font:600 12px system-ui';
  b.onclick = () => { aan[k] = aan[k] ? 0 : 1; localStorage.setItem('__lk_freeze', JSON.stringify(aan)); kleur(); b.blur(); }; kleur(); inh.append(b);
}
const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; api.dom(cv);
let bal = {}, gevaar = {}, adv = null, kracht = {}, veld = 0, fit = null, refs = [], raf = 0, tik = 0, kamer = 0, F = null, Fk = '';
let plek = '', plekT = -1e9, vorige = null, klik = null, doel = null, doelT = 0, worp = [], cap = 1, mega = 0, fase = null; const EF = {}; /* room index -> {e: effect, vries: frozen until, veilig: cannot be hit until, team} */
api.onStop(() => cancelAnimationFrame(raf));
const st = f => +((f.stuff && f.stuff.state) ?? f.extra) || 0, isBal = s => s >= 1000 && s < 11000, NAAM = { 2000: 'BEREIK', 3000: '+BAL', 4000: 'KRUIS', 5000: 'MEGA', 6000: '+LEVEN', 7000: 'SCHILD' };
const wie = p => { try { return window.makeReader(p.raw); } catch (_) { return null; } };
api.on('AvatarEffect', p => { if (p.direction !== 'IN') return; const q = wie(p); if (!q) return; try { const i = q.int(), e = q.int(), nu = performance.now(), o = EF[i] = EF[i] || { vries: 0, veilig: 0, team: 0 }; if (e >= 40 && e <= 43) o.team = e; if (e >= 49 && e <= 52) { o.team = e - 9; o.veilig = Math.max(o.veilig, nu + (nu - (o.v0 ?? -1e9) < 7000 ? 4800 : 10000)) /* after thawing 5 s, shield from a block 10 s (measured) */; } else if (e === 12) { o.v0 = nu; o.vries = nu + 4800; o.veilig = nu + 10000; const m = api.self(); if (m && m.index === i) { klik = doel = null; mega = 0; cap = Math.max(1, cap - 2); } } else if (e >= 40 && e <= 43 && o.e >= 49) o.veilig = 0; o.e = e; } catch (_) {} });
api.on('MoveAvatar', p => { if (p.direction !== 'OUT') return; const q = wie(p); try { klik = [q.int(), q.int()]; } catch (_) {} });
api.on('UseFurniture', p => { if (p.direction !== 'OUT' || !veld) return; const q = wie(p); try { const f = Room.floorItems[q.int()], me = api.self(); if (!f || f.classname !== 'es_tile' || !me || Math.max(Math.abs(f.x - me.x), Math.abs(f.y - me.y)) > 1) return; worp.push({ x: f.x, y: f.y, t: performance.now(), s: mega ? 6000 : 2000 }); mega = 0; if (adv && adv.vlucht) { doel = adv.vlucht; doelT = performance.now(); } } catch (_) {} });
/* practice room holds several games: only help for the game you stand in */
const inZone = () => { if (Room.id !== 5067507) return true; const m = api.self(); if (!m) return true; const x = m.nextX ?? m.x, y = m.nextY ?? m.y; return x <= 20 && y <= 36; };
api.every(50, () => {
  if (Room.id !== kamer) { kamer = Room.id; bal = {}; refs = []; fit = null; F = null; Fk = ''; for (const k in EF) delete EF[k]; worp = []; cap = 1; mega = 0; klik = doel = null; }
  const T = {}, dicht = new Set(), nu = performance.now(), kr0 = kracht; veld = 0; kracht = {}; if (!inZone()) { doos.style.display = 'none'; gevaar = {}; adv = null; return; }
  for (const f of Object.values(Room.floorItems || {})) {
    if (f.classname === 'es_tile') { veld++; T[f.x + ',' + f.y] = 1; if (isBal(st(f))) { if (!bal[f.id]) { bal[f.id] = { x: f.x, y: f.y, t: nu, s: st(f) }; fase = nu; } } else delete bal[f.id]; }
    else if (f.classname === 'es_box') { const s = st(f); if (s === 0) dicht.add(f.x + ',' + f.y); else if (NAAM[s]) kracht[vi(f.x, f.y)] = s; }
  }
  doos.style.display = veld ? '' : 'none'; gevaar = {}; adv = null; if (!veld) return;
  const sl = veld + '|' + [...dicht].join(';'); if (sl !== Fk) { Fk = sl; F = vriesMaak(T, dicht); }
  worp = worp.filter(w => nu - w.t < 1250 && !Object.values(bal).some(b => b.x === w.x && b.y === w.y && b.t > w.t)); /* thrown, not visible yet: it appears at the next whole second of the game */
  const knal = w => { let r = 1000; if (fase !== null) r = 1000 - (w.t - fase) % 1000; return w.t + r + LONT - nu; };
  const B = Object.values(bal).filter(b => nu - b.t <= LONT + 700) /* left over after the game stopped */.map(b => ({ x: b.x, y: b.y, s: b.s, rest: Math.max(0, LONT - (nu - b.t)) })).concat(worp.map(w => ({ x: w.x, y: w.y, s: w.s, rest: Math.max(0, knal(w)) })));
  const G = vriesGevaar(F, B); for (const k in G) gevaar[(k % VW) + ',' + (k / VW | 0)] = Math.min(...G[k]);
  const me = api.self(); if (!me) return; const x = me.nextX ?? me.x, y = me.nextY ?? me.y, sk = x + ',' + y;
  if (sk !== plek) { const o = plek.split(',').map(Number); vorige = Math.max(Math.abs(o[0] - x), Math.abs(o[1] - y)) <= 1 ? o : null; if (!vorige) { klik = doel = null; } plek = sk; plekT = nu; const s = kr0[vi(x, y)]; if (s === 3000) cap = Math.min(5, cap + 1); if (s === 5000) mega = 1; }
  /* which team: read from the avatars themselves, so it is right too when the overlay starts after the gates */
  for (const u of Object.values(Room.users || {})) { let e = 0; try { const o = window.RoomEngine.getRoomObject(Room.id, u.index, 100); e = +(o && o.model.getValue('figure_effect')) || 0; } catch (_) {} const t = e >= 40 && e <= 43 ? e : e >= 49 && e <= 52 ? e - 9 : 0; if (t) (EF[u.index] = EF[u.index] || { vries: 0, veilig: 0, team: 0 }).team = t; }
  if (!(sk in T) || !aan.alles) return; const ik = EF[me.index] || {}; if (ik.vries > nu) { doel = klik = null; return; } if (klik && klik.join() === sk) klik = null; if (doel && doel.join() === sk) doel = null;
  const mijn = Object.values(bal).filter(b => b.mijn && nu - b.t < LONT + 700).length; for (const b of Object.values(bal)) if (b.mijn === undefined) b.mijn = b.x === me.x && b.y === me.y || (vorige && b.x === vorige[0] && b.y === vorige[1]) ? 1 : 0;
  const L = Object.values(Room.users || {}).filter(u => u.name !== _selfName).map(u => { const e = EF[u.index] || {}; return { x: u.nextX ?? u.x, y: u.nextY ?? u.y, vast: Math.max(e.vries || 0, e.veilig || 0) - nu, mijn: (ik.team && e.team === ik.team) || (window.__lkVriend || (() => false))(u.name) ? 1 : 0, eigen: (window.__lkVriend || (() => false))(u.name) }; }).filter(p => T[p.x + ',' + p.y]);
  adv = vriesPlan(F, { me: [x, y], rest: Math.max(0, 500 - (nu - plekT) % 500), G, P: L, kracht: aan.gooi ? kracht : {}, ballen: aan.gooi ? cap - mijn - worp.length : 0, mega, hand: 450, klik, doel, oud: nu - doelT, vorige: nu - plekT < 500 ? vorige : null, vast: (ik.veilig || 0) - nu });
  if (!aan.gooi && adv.soort === 'loop') adv = { soort: 'wacht', x, y };
  if (adv.soort === 'loop' || adv.soort === 'weg') { if (!doel || doel[0] !== adv.x || doel[1] !== adv.y) { doel = [adv.x, adv.y]; doelT = nu; } } else if (adv.soort === 'wacht') doel = null;
});
function los(P) { const n = P.length; if (n < 2) return null; const a = [0, 0, 0, 0]; P.forEach(p => p.forEach((v, i) => { a[i] += v / n; })); let u = 0, d = 0; P.forEach(p => { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; }); if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] }; }
function meet() {
  const E = window.RoomEngine; let c = null, best = 0; document.querySelectorAll('canvas').forEach(k => { if (k === cv) return; const r = k.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; c = r; } });
  if (!E || !c) return null; const dpr = window.devicePixelRatio || 1, rid = E.activeRoomId > 0 ? E.activeRoomId : Room.id;
  if (!refs.length) { const L = Object.values(Room.floorItems).filter(f => f.classname === 'es_tile'), n = Math.max(1, Math.floor(L.length / 24)); refs = L.filter((_, i) => i % n === 0); }
  const P = []; refs.forEach(f => { try { const q = E.getRoomObjectScreenLocation(rid, f.id, 10, 1); if (q && isFinite(q.x)) P.push([(f.x - f.y) * 32, (f.x + f.y) * 16 - (+f.z || 0) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (_) {} });
  const f = los(P); return f && (los(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f);
}
const pt = (x, y) => [fit.s * (x - y) * 32 + fit.tx, fit.s * (x + y) * 16 + fit.ty];
function vak(g, x, y, kleur) { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const p = pt(x + a, y + b); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); g.fillStyle = kleur; g.fill(); }
function tekst(g, t, x, y) { g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, x, y); g.fillStyle = '#fff'; g.fillText(t, x, y); }
(function teken() {
  raf = requestAnimationFrame(teken);
  try {
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (!veld || !aan.alles) return;
    if (tik++ % 3 === 0) fit = meet() || fit; if (!fit) return;
    if (aan.kruis) for (const k in gevaar) { const [x, y] = k.split(',').map(Number); vak(g, x, y, gevaar[k] < 1000 ? 'rgba(220,38,38,.65)' : 'rgba(249,115,22,.45)'); }
    if (aan.tel) { g.font = '700 15px system-ui'; const nu = performance.now(); for (const id in bal) { const b = bal[id]; if (nu - b.t > LONT + 700) continue; const p = pt(b.x, b.y); tekst(g, (Math.max(0, LONT - (nu - b.t)) / 1000).toFixed(1), p[0], p[1] + 5); } }
    if (aan.kracht) { g.font = '700 11px system-ui'; for (const k in kracht) { const p = pt(k % VW, k / VW | 0); if (kracht[k] >= 5000 || kracht[k] === 3000) vak(g, k % VW, k / VW | 0, kracht[k] === 6000 ? 'rgba(244,114,182,.6)' : 'rgba(250,204,21,.45)'); tekst(g, NAAM[kracht[k]], p[0], p[1] + 4); } }
    if (adv && adv.soort !== 'wacht') { const me = api.self(), p = pt(me.x, me.y), kop = t => { g.font = '700 16px system-ui'; tekst(g, t, p[0], p[1] - 100 * fit.s); };
      if (adv.soort === 'gooi') { vak(g, adv.x, adv.y, 'rgba(34,197,94,.9)'); if (aan.veilig && adv.vlucht) vak(g, adv.vlucht[0], adv.vlucht[1], 'rgba(255,255,255,.9)'); kop('GOOI! dan naar wit'); }
      else if (adv.soort === 'weg') { if (aan.veilig) { vak(g, adv.x, adv.y, 'rgba(255,255,255,.9)'); kop('WEG HIER'); } }
      else if (aan.veilig) { vak(g, adv.x, adv.y, adv.dan ? 'rgba(34,197,94,.75)' : 'rgba(56,189,248,.75)'); g.font = '700 12px system-ui'; const q = pt(adv.x, adv.y); if (adv.dan) tekst(g, 'GOOI', q[0], q[1] + 4); } }
  } catch (e) { if (!teken.fout) { teken.fout = 1; api.log('tekenen: ' + e.message); } }
})();
/* current advice for the autoplay switch in overleefhuis.js */
(window.__lkAdv = window.__lkAdv || {}).freeze = () => !aan.alles || !adv || adv.soort === 'wacht' ? null : adv.soort === 'gooi' ? { gooi: [adv.x, adv.y] } : { stap: [adv.x, adv.y] };
api.onStop(() => { delete window.__lkAdv.freeze; });
  };
  CODE.loop = function(api, Room) {
/* Deathrun / obstacle run help for ANY room: colour tiles that throw you back, gates with a countdown, levers (how long until they are back, where not to stand after a pull), things that move back and forth. Everything is learned while you watch. Looks only, sends nothing. */
const OPT = { alles: ['Alles aan', 1], tegel: ['Kleurtegels (rood/groen)', 1], hek: ['Vuur en hekken (tijd)', 1], hendel: ['Hendels (tijd)', 1], zone: ['Banden: plaat = veilig', 1], beweeg: ['Bewegende dingen', 1], route: ['Veilige route (wit = stap nu)', 1], rol: ['Roller: 1 stap weg voor de duw', 1], blok: ['Blokkeer hier (roze)', 1] };
let aan = {}; try { aan = JSON.parse(localStorage.getItem('__lk_loop')) || {}; } catch (_) {}
for (const k in OPT) if (!(k in aan)) aan[k] = OPT[k][1];
const inh = api.panel('Deathrun', ''), doos = inh.parentNode, kruis = doos.querySelector('[data-x]');
doos.style.width = '210px'; kruis.textContent = '\u2013'; kruis.onclick = () => { inh.style.display = inh.style.display === 'none' ? '' : 'none'; };
const lijst = document.createElement('div'); lijst.style.cssText = 'font:600 12px system-ui;margin-bottom:8px;white-space:pre-line'; inh.append(lijst);
for (const k in OPT) {
  const b = document.createElement('button');
  const kleur = () => { b.textContent = OPT[k][0] + ': ' + (aan[k] ? 'AAN' : 'UIT'); b.style.background = aan[k] ? 'var(--ghk-accent-licht,#A6B0FF)' : 'var(--ghk-vak,#1c1e2a)'; b.style.color = aan[k] ? '#0A0B10' : 'var(--ghk-grijs,#82849a)'; };
  b.style.cssText = 'display:block;width:100%;margin-bottom:6px;padding:8px;border:0;border-radius:8px;cursor:pointer;font:600 12px system-ui';
  b.onclick = () => { aan[k] = aan[k] ? 0 : 1; localStorage.setItem('__lk_loop', JSON.stringify(aan)); kleur(); b.blur(); }; kleur(); inh.append(b);
}
const cv = document.createElement('canvas'); cv.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:999'; api.dom(cv);
let raf = 0, tik = 0, fit = null, refs = []; api.onStop(() => cancelAnimationFrame(raf));
/* ==== loop core (plak.js) ==== */
const LK_KLEUR = /colortile|pijlplaat/, LK_HENDEL = /levier|floor_switch|lever|hendel/i, LK_HEK = /gate|porte|hek/i, LK_NIET = /^wf_(act|trg|cnd|xtra|slc|var)|counter|alpha99_num|rnd_tele|one_way|teleport|_effect/;
function loopMaak() {
  const I = {}, P = {}, WEG = {} /* class: [seconds a lever was gone] */, TREK = [] /* pulls: {t, id, c} */, WORP = {} /* lever class > tile class: {n: thrown, ok: stayed, van, tot} */, HARM = {} /* mover class: {n, ok} */, STAND = {} /* class+state: {n, ok} */, start = {}, TREKN = {}, KWIJT = {} /* lever class: [seconds the plates were away] */, VUUR = {} /* gate id: lever class that shuts it, count */;
  const med = L => L.length ? L.slice().sort((a, b) => a - b)[L.length >> 1] : null, sleutel = (x, y) => x + ',' + y; let grid = {}, tn = 0;
  const tel = (O, k, w) => { const o = O[k] = O[k] || { n: 0, ok: 0 }; o[w]++; return o; };
  /* movers of one kind teach each other: NA = next tile, OPT = ms it stays on this tile (day 1: every belt tile has its own time, 1.5 or 2.0 s) */
  const NA = {}, OPT = {}, weg = (x, y, vx, vy) => x + ',' + y + '|' + vx + ',' + vy, naar = (o, x, y, vx, vy) => o.na[weg(x, y, vx, vy)] || NA[o.c + '|' + weg(x, y, vx, vy)], blijft = (o, x, y, vx, vy) => med(OPT[o.c + '|' + weg(x, y, vx, vy)] || []) ?? med(o.stap);
  /* first guess (day 1) counts as 3 sightings */
  const kwaad = (o, eerst) => { const n = (o ? o.n : 0) + (eerst === 1 ? 3 : 0), ok = (o ? o.ok : 0) + (eerst === 0 ? 3 : 0); return n + ok < 3 ? null : n > ok; };
  function kijk(t, items, users) {
    tn = t; grid = {}; const er = new Set();
    for (const [id, c, x, y, s] of items) {
      if (LK_NIET.test(c)) continue; er.add(String(id)); let o = I[id];
      if (!o) { o = I[id] = { id, c, x, y, s: String(s), tS: null, dur: {}, w: 0, tP: null, m: 0, na: {}, vx: 0, vy: 0, stap: [], thuis: [x, y], weg: null, t0: t, over: [] }; }
      if (o.s !== String(s)) { if (o.tS !== null) { const L = o.dur[o.s] = o.dur[o.s] || []; L.push((t - o.tS) / 1000); if (L.length > 9) L.shift(); } o.tS = t; o.w++; o.vs = o.s; o.s = String(s); if (LK_HENDEL.test(c) && !o.weg && !LK_HENDEL.test(o.trok || '')) o.kan = t; if (LK_HEK.test(c)) for (const p of TREK) if (t - p.t < 900 && t - p.t > -300) { const v = VUUR[id] = VUUR[id] || {}; (v[p.c + '|' + o.s] = (v[p.c + '|' + o.s] || 0) + 1); } }
      if (o.x !== x || o.y !== y) {
        const ver = Math.max(Math.abs(o.x - x), Math.abs(o.y - y));
        if (LK_HENDEL.test(c)) { if (!o.weg && ver >= 3) { o.weg = t; trek(o, t); } else if (o.weg && sleutel(x, y) === sleutel(...o.thuis)) { terug(o, t); } }
        else { if (ver >= 4 && LK_KLEUR.test(c)) { const p = TREK[TREK.length - 1]; if (!o.kwijt) { if (p && t - p.t < 1500) { o.kwijt = t; KWIJT[p.c] = KWIJT[p.c] || []; o.kwijtDoor = p.c; } } else { const L = KWIJT[o.kwijtDoor]; L.push((t - o.kwijt) / 1000); if (L.length > 30) L.shift(); o.kwijt = null; } o.tP = null; } if (ver <= 2) { if (o.tP !== null) { o.stap.push(t - o.tP); if (o.stap.length > 9) o.stap.shift(); const w = o.c + '|' + weg(o.x, o.y, o.vx, o.vy), L = OPT[w] = OPT[w] || []; L.push(t - o.tP); if (L.length > 5) L.shift(); NA[w] = [x, y]; } o.na[weg(o.x, o.y, o.vx, o.vy)] = [x, y]; o.vx = x - o.x; o.vy = y - o.y; o.m++; o.tP = t; o.px = o.x; o.py = o.y; } }
        o.x = x; o.y = y;
      }
      /* a lever that only flips and does not move away: flipped = pulled */
      if (o.kan && t - o.kan > 500) { if (!o.weg && o.s !== '0') { o.weg = o.kan; o.flip = 1; trek(o, o.kan); } o.kan = null; } if (o.weg && o.flip && o.s === '0') terug(o, t);
      (grid[sleutel(x, y)] = grid[sleutel(x, y)] || []).push(o);
    }
    for (const id in I) if (!er.has(id)) delete I[id];
    /* players: a jump of 5 tiles or more to a known start tile = thrown back */
    const nu = {}; for (const [n, x, y] of users) { nu[n] = 1; const p = P[n]; if (!p) { P[n] = { x, y, t, H: [] }; continue; } if (p.x === x && p.y === y) continue; const ver = Math.max(Math.abs(p.x - x), Math.abs(p.y - y)); if (ver >= 5) gegooid(n, p, x, y, t); else { p.H.push([t, x, y, op(x, y)]); if (p.H.length > 8) p.H.shift(); } p.x = x; p.y = y; p.t = t; }
    for (const n in P) if (!nu[n]) delete P[n];
    /* colour tiles: standing on one for 1.6 s without being thrown = fine */
    for (const n in P) { const p = P[n], h = p.H[p.H.length - 1]; if (h && !h[4] && t - h[0] > 1600) { h[4] = 1; for (const [k] of h[3]) tel(STAND, k, 'ok'); } }
    for (const p of TREK) if (!p.klaar && t - p.t > 3500) { p.klaar = 1; for (const n in p.er) if (!p.er[n].weg) for (const c of p.er[n].K) { const w = zoneVan(p.c, c); w.ok++; } }
    while (TREK.length > 30) TREK.shift();
  }
  const op = (x, y) => (grid[sleutel(x, y)] || []).filter(o => LK_KLEUR.test(o.c)).map(o => [soort(o)]);
  const soort = o => o.c + (o.w ? '~' : '=') + o.s; /* ~ = has switched, = = fixed colour */
  const zoneVan = (h, c) => { const z = WORP[h] = WORP[h] || {}; return z[c] = z[c] || { n: 0, ok: 0, van: 9, tot: 0 }; };
  const vloer = (x, y) => [...new Set((grid[sleutel(x, y)] || []).filter(o => !LK_KLEUR.test(o.c) && !LK_HENDEL.test(o.c) && !LK_HEK.test(o.c)).map(o => o.c.replace(/\*\d+$/, '')))];
  function trek(o, t) { TREKN[o.c] = (TREKN[o.c] || 0) + 1; const er = {}; for (const n in P) er[n] = { K: vloer(P[n].x, P[n].y) }; TREK.push({ t, id: o.id, c: o.c, er }); for (const id in I) { const g = I[id]; if (LK_HEK.test(g.c) && g.tS !== null && t - g.tS < 300) { const v = VUUR[id] = VUUR[id] || {}; v[o.c + '|' + g.s] = (v[o.c + '|' + g.s] || 0) + 1; } } }
  function terug(o, t) { const L = WEG[o.id] = WEG[o.id] || []; L.push((t - o.weg) / 1000); if (L.length > 9) L.shift(); o.weg = null; o.flip = 0; }
  function gegooid(n, p, x, y, t) {
    const h = p.H[p.H.length - 1]; p.H = []; if (!h) return; const k = sleutel(x, y), kl = t - h[0] < 1600 ? h[3] : [], zeker = kl.some(([q]) => /colortile/.test(q) && !/~6$/.test(q));
    /* only plain colour tiles teach where the start is; a jump anywhere else from a colour or plate is a step forward, not a throw */
    if (zeker) start[k] = (start[k] || 0) + 1; const naarStart = Object.keys(start).some(q => { const [a, b] = q.split(',').map(Number); return Math.abs(a - x) < 2 && Math.abs(b - y) < 2; });
    if (!naarStart) { if (Object.keys(start).length >= 2) for (const [q] of kl) tel(STAND, q, 'ok'); return; }
    for (const [q] of kl) tel(STAND, q, 'n');
    if (kl.length) return; /* a colour did it */
    const b = Object.values(I).find(o => o.m > 3 && !LK_KLEUR.test(o.c) && Math.abs(o.x - p.x) + Math.abs(o.y - p.y) <= 1); if (b) { tel(HARM, b.c, 'n'); return; }
    const T = TREK.filter(q => t - q.t < 3500 && q.er[n]).pop(); if (!T) return; T.er[n].weg = 1; for (const c of vloer(p.x, p.y)) { const w = zoneVan(T.c, c); w.n++; w.van = Math.min(w.van, (t - T.t) / 1000); w.tot = Math.max(w.tot, (t - T.t) / 1000); }
  }
  /* which tiles a lever makes deadly: learned, else the day 1 rule */
  function gevaarZone(c) { const z = WORP[c] || {}; let b = null; for (const k in z) if (z[k].n >= 3 && z[k].n >= z[k].ok && !/queue|roller/.test(k) && (!b || z[k].n / (z[k].n + z[k].ok) > z[b].n / (z[b].n + z[b].ok))) b = k; if (b) return { klas: b, van: z[b].van, tot: z[b].tot, geleerd: 1 }; return null; }
  const hendels = t => Object.values(I).filter(o => LK_HENDEL.test(o.c)).map(o => { const L = WEG[o.id] || [], d = med(L), w = o.weg !== null ? (t - o.weg) / 1000 : null; return { id: o.id, c: o.c, x: o.thuis[0], y: o.thuis[1], weg: w !== null, sinds: w, duur: d, over: w !== null && d !== null ? Math.max(0, d - w) : null, zone: gevaarZone(o.c), hek: Object.keys(VUUR).filter(g => I[g] && VUUR[g][o.c + '|0'] >= 2 && VUUR[g][o.c + '|0'] >= .7 * (TREKN[o.c] || 1)) }; /* a gate that nearly always shuts right after this lever */ });
  const isDicht = o => o.s === '0';
  function hekken(t) { const H = hendels(t); return Object.values(I).filter(o => LK_HEK.test(o.c)).map(o => { const L = (o.dur[o.s] || []), e = o.tS === null ? null : (t - o.tS) / 1000, lo = Math.min(...L), hi = Math.max(...L), vast = L.length >= 2 && hi - lo <= .7; let over = vast && e !== null ? Math.max(0, med(L) - e) : null, min = !vast && L.length >= 3 && e !== null && lo - e > .3 ? lo - e : null; const h = H.find(q => q.hek.includes(String(o.id))); if (!isDicht(o) && h) { over = null; min = h.weg && h.over !== null ? h.over : null; } return { id: o.id, x: o.x, y: o.y, dicht: isDicht(o), over, min, hendel: h ? h.c : null, w: o.w }; }); }
  /* colour tiles: kwaad = back to the start, wissel = switches, over = seconds until the next toss */
  const tegels = t => Object.values(I).filter(o => LK_KLEUR.test(o.c)).map(o => { const k = soort(o), eerst = o.w ? (o.s === '3' ? 1 : o.s === '6' ? 0 : null) : /pijl/.test(o.c) ? null : o.s === '0' ? 0 : 1, q = kwaad(STAND[k], eerst), al = [].concat(...Object.values(o.dur)); let T = al.length >= 3 ? Math.max(.5, Math.round(Math.min(...al) * 2) / 2) : null, over = null; if (T && o.tS !== null) { const e = (t - o.tS) / 1000; over = T - e % T; } return { c: o.c, x: o.x, y: o.y, kwaad: q !== false, wissel: o.w > 1, T, over, rijdt: o.m > 1, volg: volgende(o, t) }; });
  function volgende(o, t) { if (o.m < 2 || o.tP === null || t - o.tP > 6000) return null; const n = naar(o, o.x, o.y, o.vx, o.vy), T = blijft(o, o.x, o.y, o.vx, o.vy); if (T === null || t - o.tP > T * 2.5) return null; const q = n || [o.x + o.vx, o.y + o.vy]; return { x: q[0], y: q[1], over: Math.max(0, T - (t - o.tP)) / 1000, zeker: !!n }; }
  const bewegers = t => Object.values(I).filter(o => o.m > 2 && !LK_KLEUR.test(o.c) && !LK_HENDEL.test(o.c) && t - o.tP < 6000).map(o => ({ id: o.id, c: o.c, x: o.x, y: o.y, volg: volgende(o, t), kwaad: kwaad(HARM[o.c], /mafia|paint/.test(o.c) ? 1 : /Arvore/.test(o.c) ? 0 : 1) }));
  /* the danger area of the levers now: fase 'dood' = leave at once, 'vrij' = nobody can pull for `over` seconds, 'kan' = can be pulled any moment */
  function zone(t) { return hendels(t).filter(h => h.zone).map(h => { const V = Object.values(I).filter(o => o.c.replace(/\*\d+$/, '') === h.zone.klas).map(o => [o.x, o.y]), tot = h.zone.tot + .3; return { V, c: h.c, fase: !h.weg ? 'kan' : h.sinds < tot ? 'dood' : 'vrij', over: !h.weg ? null : h.sinds < tot ? tot - h.sinds : h.over, van: h.zone.van }; }); }
  /* belts with plates: V = belt tiles, P = plates there now, weg = plates taken away by a lever, over = seconds until they are back, shift = seconds until the next move */
  function banden(t) { const A = Object.values(I), PL = A.filter(o => LK_KLEUR.test(o.c) && o.s === '0' && (o.m > 2 || o.kwijt)); if (PL.length < 2) return null; const V = A.filter(o => /^queue/.test(o.c)).map(o => [o.x, o.y]); if (!V.length) return null;
    const k = PL.filter(o => o.kwijt), d = k.length ? med(KWIJT[k[0].kwijtDoor] || []) ?? 5 : null, P = PL.filter(o => !o.kwijt); return { V, P: P.map(o => { const v = volgende(o, t); return [o.x, o.y, v && v.x, v && v.y, v && v.over]; }), weg: k.length > PL.length / 2, over: k.length ? Math.max(0, d - (t - k[0].kwijt) / 1000) : null }; }
  /* where a mover will be: [[x, y, from s, to s]] for the next `sec` seconds, by the turns it made before */
  function toekomst(o, t, sec) { const T = () => Math.max(100, blijft(o, x, y, vx, vy) || 500) / 1000; let x = o.x, y = o.y, vx = o.vx, vy = o.vy, a = 0, b = Math.max(0, T() - (t - o.tP) / 1000); const U = [[x, y, -1, b]]; while (b < sec) { const q = naar(o, x, y, vx, vy) || [x + vx, y + vy]; vx = q[0] - x; vy = q[1] - y; x = q[0]; y = q[1]; a = b; b += T(); U.push([x, y, a, b]); } return U; }
  /* Route that is safe in time (owner 12-29: with help you must not be able to die here). Steps of 0.5 s; movers, gates, colour tiles and the push time of rollers are looked ahead.
     w = {x, y, sta: s on this tile, eerst: s until your next step can start, duw: s a roller waits, vl(x,y), rol: Set, bezet: Set, doel: Set, deur: {tile: facing}, marge}. Returns {stap: [x,y] or null = stand still, pad, aan: goal reached in the plan} */
  function plan(t, w) {
    const M = w.marge ?? .2, H = 36, C = Math.max(0, Math.ceil(((w.react || 0) + .12) / .5) - 1) /* extra beats before your next click can count */, X = {}, KL = {}, HK = {}, k0 = sleutel(w.x, w.y), R = { 0: [0, -1], 2: [1, 0], 4: [0, 1], 6: [-1, 0] };
    for (const m of bewegers(t)) if (m.kwaad !== false) for (const [x, y, a, b] of toekomst(I[m.id], t, w.eerst + H * .5 + 1)) (X[sleutel(x, y)] = X[sleutel(x, y)] || []).push([a, b]);
    for (const q of tegels(t)) if (!q.rijdt) KL[sleutel(q.x, q.y)] = q; for (const h of hekken(t)) HK[sleutel(h.x, h.y)] = h;
    /* belts: only a plate carries you; it moves on and you with it */
    const PLT = w.kaal ? Object.values(I).filter(o => LK_KLEUR.test(o.c) && o.s === '0' && o.m > 2 && !o.kwijt).map(o => toekomst(o, t, w.eerst + H * .5 + 1)) : [], opPl = (j, s) => { const U = PLT[j]; return U.find(q => s >= q[2] && s < q[3]) || U[U.length - 1]; };
    const plaat = (k, s) => PLT.findIndex(U => U.some(q => q[0] + ',' + q[1] === k && s >= q[2] + .12 && s < q[3] - .12)), band = k => !!w.kaal && w.kaal.has(k);
    const veilig = (k, a, b, binnen) => { if ((X[k] || []).some(q => q[0] - M < b && q[1] + M > a)) return false; const h = HK[k], c = KL[k];
      if (h && (h.dicht ? h.over !== null ? a < h.over + M : 1 : h.over !== null ? b > h.over - M : h.min ? b > h.min - M : false)) return false;
      if (c && binnen && (c.wissel ? c.kwaad ? 1 : c.over !== null && a > c.over - M && !(c.T !== null && c.T <= (w.react || 0) + .5 && w.sta > 2.5) /* tosses faster than you can click: no sure moment exists, so after a short wait just go on green */ : c.kwaad)) return false; return !(a < .8 && w.bezet.has(k)); };
    /* distance to the goal without time, to wait on the right side when the way is shut */
    const vast = k => (KL[k] && KL[k].kwaad && !KL[k].wissel) || (HK[k] && HK[k].dicht && !HK[k].w) /* fire that never goes out = wall */, D = {}, Q = [...w.doel], B8 = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];
    const kan = (x, y, a, b) => { const X2 = x + a, Y2 = y + b, d = w.deur[sleutel(X2, Y2)]; if (!w.vl(X2, Y2) || (a && b && !w.vl(X2, y) && !w.vl(x, Y2))) return false; if (d !== undefined && (!R[d] || R[d][0] !== a || R[d][1] !== b)) return false; const v = w.deur[sleutel(x, y)]; return v === undefined || !R[v] || R[v][0] * a + R[v][1] * b > 0; }; /* out of a one-way door: straight on or diagonal, never back */
    for (const q of Q) D[q] = 0; for (const q of Q) { const [x, y] = q.split(',').map(Number); for (const [a, b] of B8.slice(1)) { const k = sleutel(x - a, y - b); if (k in D || !kan(x - a, y - b, a, b) || (vast(k) && k !== k0)) continue; D[k] = D[q] + 1; Q.push(k); } }
    if (!(k0 in D)) return null;
    const j0 = band(k0) ? PLT.findIndex(U => U[0][0] === w.x && U[0][1] === w.y) : -1; let L = [{ j: j0, x: w.x, y: w.y, k: k0, e: w.rol.has(k0) ? w.sta + w.eerst : 0, c: 0, p: null, z: 0, s: 0 }], best = null;
    for (let i = 0; i < H && L.length && !best; i++) { const a = w.eerst + i * .5, N = [], gezien = new Map();
      for (const q0 of L) { let q = q0; if (q.j >= 0) { const o = opPl(q.j, a - .02); q = Object.create(q0, { x: { value: o[0] }, y: { value: o[1] }, k: { value: sleutel(o[0], o[1]) } }); } for (const [dx, dy] of B8) { const stil = !dx && !dy; if (!stil && q.c) continue; const x = q.x + dx, y = q.y + dy, k = sleutel(x, y); if (stil ? q.j < 0 && (band(k) ? k !== k0 || i > 0 : w.rol.has(k)) && q.e + .5 > w.duw - .15 : !kan(q.x, q.y, dx, dy)) continue; if (!stil && !w.vl(x, y)) continue; if (!stil && q.j >= 0 && band(k)) continue; /* never hop from plate to plate: 26 of the 30 who made it on day 1 got on once, stood still and got off at the gate */ const j = stil ? q.j : band(k) ? plaat(k, a) : -1; if (!stil && band(k) && j < 0) continue; const e = j < 0 && w.rol.has(k) ? stil ? q.e + .5 : .5 : 0, c = stil ? Math.max(0, q.c - 1) : C, g = i + 1 + '|' + k + '|' + Math.round(e * 2) + '|' + c + '|' + j;
        /* same place at the same time: keep the way that was close to the goal soonest */ const sm = q.s + (D[k] ?? 99) + (stil ? 0 : .01), oud = gezien.get(g); if ((oud && oud.s <= sm) || !veilig(k, a, a + .5, !stil)) continue; const n = { j, x, y, k, e, c, p: q0, s: sm, z: q.z + (stil ? 0 : 1) }; if (w.doel.has(k)) { if (!best || n.s < best.s) best = n; continue; } if (oud) Object.assign(oud, n); else { gezien.set(g, n); N.push(n); } } }
      if (!best && (!N.length || i === H - 1)) { const G = N.length ? N : L; best = G.reduce((u, v) => !u || (D[v.k] ?? 99) < (D[u.k] ?? 99) || ((D[v.k] ?? 99) === (D[u.k] ?? 99) && v.s < u.s) ? v : u, null); best.los = 1; } L = N; }
    if (!best) return null; const pad = []; for (let q = best; q.p; q = q.p) pad.unshift([q.x, q.y]); const s = pad[0]; const st = s && (s[0] !== w.x || s[1] !== w.y) ? s : null; /* a click now could still count for the beat before the one meant: wait a moment */ /* on a plate: only step from the tile you are on NOW, not from where it will have brought you */ const van = j0 >= 0 ? opPl(j0, w.eerst + .12) : null, straks = !!st && (w.eerst - (w.react || 0) > .46 || Math.max(Math.abs(st[0] - w.x), Math.abs(st[1] - w.y)) > 1 || (!!van && (van[0] !== w.x || van[1] !== w.y))); return { stap: straks ? null : st, straks, pad, aan: !best.los };
  }
  return { kijk, banden, hendels, hekken, tegels, bewegers, zone, plan, toekomst, _: { KWIJT, I, WEG, WORP, HARM, STAND, start, VUUR, TREK } };
}
/* ==== end core ==== */
let B = null, kamer = 0, hier = false, hierT = -1e9, D = null;
/* practice room holds several games: only help for the game you stand in */
const inZone = () => { if (Room.id !== 5066001) return true; const m = api.self(); if (!m) return true; const x = m.nextX ?? m.x, y = m.nextY ?? m.y; return (x >= 24 && y >= 47) || (x >= 40 && y >= 46) || x >= 56; };
const ding = f => [f.id, f.classname || '', f.x, f.y, (f.stuff && f.stuff.state) ?? f.extra ?? 0];
api.every(50, () => {
  const nu = performance.now(), A = Object.values(Room.floorItems || {});
  if (kamer !== Room.id) { kamer = Room.id; B = loopMaak(); refs = []; fit = null; hier = false; hierT = -1e9; D = null; }
  /* a run = at least 10 colour tiles, or a lever; wolves, gremlins, cracked tiles and presents have their own help */
  if (nu - hierT > 1000) { hierT = nu; let k = 0, h = 0, n = 0; for (const f of A) { const c = f.classname || ''; if (LK_KLEUR.test(c)) k++; else if (LK_HENDEL.test(c)) h++; else if (Room.id !== 5066001 && /c19_wolf|munchling|es_tile/.test(c)) n++; } hier = (k >= 10 || h > 0) && !n; }
  const er = hier && inZone(); doos.style.display = er ? '' : 'none'; if (!hier) { D = null; return; }
  /* wired boxes and other furni the brain never looks at are skipped here already */
  B.kijk(nu, A.map(ding), Object.values(Room.users || {}).map(u => [u.name, u.nextX ?? u.x, u.nextY ?? u.y]));
  D = er ? { H: B.hendels(nu), K: B.hekken(nu), T: B.tegels(nu), M: B.bewegers(nu), Z: B.zone(nu), B: B.banden(nu), t: nu } : null; if (D) { D.W = wiebel(nu); if (nu - planT > 45) { planT = nu; try { R = route(nu); } catch (e) { R = null; if (!route.fout) { route.fout = 1; api.log('route: ' + e.message); } } } D.R = R; D.BH = blokkeer(nu); }
  if (D) lijst.textContent = D.H.map(h => naam(h.c) + ': ' + (h.weg ? h.over !== null ? 'terug over ' + h.over.toFixed(0) + ' s' : 'weg ' + h.sinds.toFixed(0) + ' s' : 'kan nu' + (h.duur !== null ? ' (weg ' + h.duur.toFixed(0) + ' s)' : ''))).join('\n') + '\nRoller duwt na ' + duw().toFixed(1) + ' s' + (duwL.length > 2 ? '' : ' (gok)') + '\nJouw reactie ' + react().toFixed(2) + ' s' + (RT.length < 4 ? ' (gok)' : '');
});
/* the route that is safe in time; REACT = seconds between seeing and your click arriving */
const REACT0 = .38, RT = []; let toonS = '', toonT = 0;
/* your own reaction, learned: from STAP NU on a tile to your click on it; three quarters of your clicks are at least this quick */
const react = () => RT.length < 4 ? REACT0 : Math.max(.1, Math.min(.8, RT.slice().sort((a, b) => a - b)[Math.floor(RT.length * .75)]));
let R = null, planT = 0, klik = null, duwL = [], stond = {};
const rolT = {}, duw = () => duwL.length < 3 ? 1.7 : duwL.slice().sort((a, b) => a - b)[Math.floor(duwL.length / 4)];
api.on('MoveAvatar', p => { if (p.direction !== 'OUT') return; try { const q = window.makeReader(p.raw); klik = q.int() + ',' + q.int(); if (toonS === klik && toonT) { const d = (performance.now() - toonT) / 1000; toonT = 0; if (d > .05 && d < 1.2) { RT.push(d); if (RT.length > 16) RT.shift(); } } } catch (_) {} });
/* how long a roller waits before it pushes: counts per player from the moment they step on it (measured 12-29: 1.72 s, 24 of 25), learned from everybody in the room */
api.on('SlideObjectBundle', p => { if (p.direction !== 'IN' || !p.parsed || p.parsed.rollerId === undefined) return; for (const u of p.parsed.users) { const s = stond[u.index]; rolT[u.index] = performance.now(); /* pushed from roller to roller counts shorter: only learn after a real step */ if (s && s.k === p.parsed.oldX + ',' + p.parsed.oldY && !s.los) { const d = (performance.now() - s.t) / 1000; if (d > .4 && d < 12) { duwL.push(d); if (duwL.length > 15) duwL.shift(); } } } });
/* no arrow at the end of this part: the goal is the free floor farthest from where you came in */
let intree = null, vorigeP = null;
/* banzai: the tile you will land on lights up 0.2-0.3 s before you land; clicking on already then saves half a second per jump (measured for the Banzai-bot) */
const LICHT = {}; let land = null;
function oplicht(nu, k0, tele) {
  for (const f of Object.values(Room.floorItems || {})) if (/bb_rnd_tele/.test(f.classname || '')) { const s = String((f.stuff && f.stuff.state) ?? f.extra ?? 0), o = LICHT[f.id]; if (o && o.s !== s) { o.s = s; o.t = s !== '0' ? nu : -1e9; } else if (!o) LICHT[f.id] = { s, t: -1e9 }; LICHT[f.id].k = f.x + ',' + f.y; }
  if (!tele.has(k0)) { land = null; return null; } const L = Object.values(LICHT).filter(o => o.k !== k0 && nu - o.t < 450).sort((a, b) => a.t - b.t); return L.length ? L[0].k : null;
}
function verste(vl, deur, rol) {
  if (!intree) return new Set(); const R = { 0: [0, -1], 2: [1, 0], 4: [0, 1], 6: [-1, 0] }, D0 = { [intree.join()]: 0 }, Q = [intree], G = {}; for (const f of Object.values(Room.floorItems || {})) if (/colortile|gate|porte|queue/.test(f.classname || '')) G[f.x + ',' + f.y] = 1; let m = 0;
  for (const q of Q) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const X = q[0] + a, Y = q[1] + b, k = X + ',' + Y, d = deur[k], v = deur[q.join()]; if (k in D0 || !vl(X, Y) || (a && b && !vl(X, q[1]) && !vl(q[0], Y)) || (d !== undefined && (!R[d] || R[d][0] !== a || R[d][1] !== b)) || (v !== undefined && R[v] && R[v][0] * a + R[v][1] * b <= 0)) continue; D0[k] = D0[q.join()] + 1; Q.push([X, Y]); if (!G[k] && !rol.has(k) && d === undefined) m = Math.max(m, D0[k]); }
  return new Set(m < 4 ? [] : Object.keys(D0).filter(k => D0[k] === m && !G[k] && !rol.has(k) && deur[k] === undefined));
}
/* BLOKKEER HIER (owner 12-29, allowed in the event): best tile within 2 steps to stand on so that players behind you lose their way or get a detour (2+ steps, or 1 step when they are close: three rollers side by side, day 1 pots). Never cuts off an own account.
   ik = [x,y], opp = [[x,y,own]], doel = Set of tiles, mag(x,y) = can be walked. Returns {x, y, n} or null */
function blokkeerHier(ik, opp, doel, mag) {
  const afst = dicht => { const W = {}, Q = []; for (const k of doel) { const q = k.split(',').map(Number); if (k !== dicht && Math.max(Math.abs(q[0] - ik[0]), Math.abs(q[1] - ik[1])) < 25) { W[k] = 0; Q.push(q); } }
    for (const [x, y] of Q) { const d = W[x + ',' + y]; if (d > 30) break; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const X = x + a, Y = y + b, k = X + ',' + Y; if (k in W || k === dicht || !mag(X, Y) || (a && b && !mag(X, y) && !mag(x, Y))) continue; W[k] = d + 1; Q.push([X, Y]); } } return W; };
  const D0 = afst(''), mij = D0[ik.join()]; if (mij === undefined) return null; const bez = new Set(opp.map(o => o[0] + ',' + o[1]));
  const na = opp.filter(o => { const d = D0[o[0] + ',' + o[1]]; return d !== undefined && d > mij && Math.max(Math.abs(o[0] - ik[0]), Math.abs(o[1] - ik[1])) <= 9; }); if (!na.length) return null; let best = null;
  for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) { const x = ik[0] + a, y = ik[1] + b, k = x + ',' + y, s = Math.max(Math.abs(a), Math.abs(b)); if (!(k in D0) || bez.has(k) || doel.has(k) || D0[k] > mij + 1) continue; const W = afst(k); let n = 0, w = 0, eigen = 0;
    for (const o of na) { const q = o[0] + ',' + o[1], d = W[q]; if (D0[q] <= D0[k]) continue; const om = d === undefined ? 9 : d - D0[q], dicht = Math.max(Math.abs(o[0] - x), Math.abs(o[1] - y)) <= 4; if (om >= 2 || (om === 1 && dicht)) { if (o[2]) { eigen = 1; break; } n++; w += om === 9 ? 2 : om > 1 ? 1 : .6; } }
    if (n && !eigen && (!best || w - s * .3 > best.w)) best = { x, y, n, w: w - s * .3 }; }
  return best;
}
let BH = null, bhT = 0;
function blokkeer(nu) {
  if (nu - bhT < 250) return BH; bhT = nu; const me = api.self(); if (!me || !aan.blok) return BH = null; const goed = new Set(), dood = new Set(); for (const f of Object.values(Room.floorItems || {})) { const c = f.classname || '', k = f.x + ',' + f.y; if (/dallefleche/.test(c)) goed.add(k); else if (/levier|floor_switch/.test(c)) dood.add(k); }
  D.T.forEach(t => { if (t.kwaad && !t.wissel && !t.rijdt) dood.add(t.x + ',' + t.y); }); if (D.B) D.B.V.forEach(q => dood.add(q.join())); const P = String(Room.floorPlan || '').split(/\r/), vriend = window.__lkVriend || (() => false);
  return BH = blokkeerHier([me.nextX ?? me.x, me.nextY ?? me.y], Object.values(Room.users || {}).filter(u => u.name !== _selfName).map(u => [u.nextX ?? u.x, u.nextY ?? u.y, vriend(u.name)]), goed, (a, b) => /[0-9a-w]/.test((P[b] || '')[a] || 'x') && !dood.has(a + ',' + b));
}
function route(nu) {
  for (const u of Object.values(Room.users || {})) { const k = (u.nextX ?? u.x) + ',' + (u.nextY ?? u.y), s = stond[u.index]; if (!s) stond[u.index] = { k, t: nu, los: 1 }; else if (s.k !== k) stond[u.index] = { k, t: nu, los: nu - (rolT[u.index] || -1e9) < 400 }; }
  const me = api.self(); if (!me) return null; const x = me.nextX ?? me.x, y = me.nextY ?? me.y, k0 = x + ',' + y; if (!vorigeP || Math.max(Math.abs(vorigeP[0] - x), Math.abs(vorigeP[1] - y)) > 2) intree = [x, y]; vorigeP = [x, y]; if (k0 !== plek) return null;
  const rol = new Set(), doel = new Set(), tele = new Set(), kaal = new Set(), deur = {}, vol = new Set(); for (const f of Object.values(Room.floorItems || {})) { const c = f.classname || '', k = f.x + ',' + f.y; if (/roller/.test(c)) rol.add(k); else if (/dallefleche/.test(c)) doel.add(k); else if (/bb_rnd_tele/.test(c)) tele.add(k); else if (/^one_way_door/.test(c)) deur[k] = ((+f.facing || 0) + 4) % 8; else if (/levier|floor_switch/.test(c)) vol.add(k); }
  /* an arrow plate that switches is the way on: a toss every second, so step right after it turns good */
  for (const t of D.T) if (/pijl/.test(t.c) && t.wissel && !t.rijdt) doel.add(t.x + ',' + t.y);
  if (D.B) for (const q of D.B.V) kaal.add(q.join()); /* bare belt = back (49 of 50 in the recording), only plates carry you */
  doel.delete(k0); const P = String(Room.floorPlan || '').split(/\r/), vl = (a, b) => /[0-9a-w]/.test((P[b] || '')[a] || 'x') && !vol.has(a + ',' + b);
  const bezet = new Set(Object.values(Room.users || {}).filter(u => u.name !== _selfName).map(u => (u.nextX ?? u.x) + ',' + (u.nextY ?? u.y))), sta = (nu - plekT) / 1000; let eerst = .5 - sta % .5; const re = react(); while (eerst < re + .1) eerst += .5;
  const w = { x, y, sta, eerst, react: re, duw: duw(), kaal, vl, rol, bezet, doel, deur }; let p = doel.size ? B.plan(nu, w) : null;
  /* a random teleporter is only the way on when this island has no arrow, and never the one you just came out of (owner 12-29: it walked back onto it) */
  if (!p && tele.has(k0)) { const l = oplicht(nu, k0, tele); if (l) { const [a, b] = l.split(',').map(Number), n = [...tele].map(k => k.split(',').map(Number)).filter(q => Math.max(Math.abs(q[0] - a), Math.abs(q[1] - b)) === 1 && !bezet.has(q.join())); if (n.length) { const q = n.find(q => q[0] === a || q[1] === b) || n[0]; return { stap: q, straks: false, pad: [[a, b], q], aan: true, vroeg: true }; } } }
  else oplicht(nu, k0, tele);
  if (!p && tele.size > 0) { tele.delete(k0); if (intree) tele.delete(intree.join()); const n = [...tele].filter(k => { const [a, b] = k.split(',').map(Number); return Math.max(Math.abs(a - x), Math.abs(b - y)) < 12; }); if (n.length) p = B.plan(nu, { ...w, doel: new Set(n) }); }
  if (!p) { const V = verste(vl, deur, rol); if (V.size && !V.has(k0)) p = B.plan(nu, { ...w, doel: V }); } if (!p && klik && klik !== k0) p = B.plan(nu, { ...w, doel: new Set([klik]) }); if (p) p.deur = p.stap && deur[p.stap.join()] !== undefined; const s1 = p && p.stap ? p.stap.join() : ''; if (s1 !== toonS) { toonS = s1; toonT = s1 ? nu : 0; } return p;
}
/* On a roller you never wait standing still: after about 1 s it pushes you on, often onto a colour tile (owner 12-29). Step to a safe tile next to you and back until the way is free. A plain floor tile is best: there you can stand. */
let plek = '', plekT = 0, vorig = null;
function wiebel(nu) {
  const me = api.self(); if (!me || !D) return null; const x = me.nextX ?? me.x, y = me.nextY ?? me.y, k = x + ',' + y; if (k !== plek) { vorig = plek; plek = k; plekT = nu; }
  const G = {}; for (const f of Object.values(Room.floorItems || {})) (G[f.x + ',' + f.y] = G[f.x + ',' + f.y] || []).push(f.classname || ''); const rol = q => (G[q] || []).some(c => /roller/.test(c)); const pl = D.B ? D.B.P : [], band = !!D.B && D.B.V.some(q => q.join() === k); if (band && pl.some(q => q[0] + ',' + q[1] === k)) return null; /* riding on a plate */ if (!rol(k) && !band) return null; const plaat = q => pl.some(o => (o[4] == null || o[4] > .45 ? o[0] + ',' + o[1] : o[2] + ',' + o[3]) === q);
  const weg = new Set(), nood = new Set(); D.T.forEach(t => { if (!t.kwaad && t.wissel && (t.over === null || t.over > .9)) nood.add(t.x + ',' + t.y); else if (t.kwaad || t.wissel) weg.add(t.x + ',' + t.y); if (t.kwaad && t.volg) weg.add(t.volg.x + ',' + t.volg.y); }); D.K.forEach(h => weg.add(h.x + ',' + h.y)); D.M.forEach(m => { if (m.kwaad !== false) { weg.add(m.x + ',' + m.y); if (m.volg) weg.add(m.volg.x + ',' + m.volg.y); } });
  Object.values(Room.users || {}).forEach(u => { if (u.name !== _selfName) weg.add((u.nextX ?? u.x) + ',' + (u.nextY ?? u.y)); });
  const P = String(Room.floorPlan || '').split(/\r/), vl = (a, b) => /[0-9a-w]/.test((P[b] || '')[a] || 'x'), open = (a, b) => vl(a, b) && !weg.has(a + ',' + b); let best = null, bs = 1e9;
  for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) { const X = x + a, Y = y + b, q = X + ',' + Y; if ((!a && !b) || !open(X, Y) || (G[q] || []).some(c => /one_way|levier|floor_switch/.test(c)) || (!plaat(q) && D.B && D.B.V.some(o => o.join() === q)) || (a && b && !vl(X, y) && !vl(x, Y))) continue; const v = (plaat(q) ? 0 : rol(q) ? 2 : 0) + (plaat(q) ? 0 : .5) + (q === vorig ? 0 : 1) + (a && b ? .5 : 0) + (nood.has(q) ? 6 : 0); /* a green colour tile only when nothing else is free */ if (v < bs) { bs = v; best = [X, Y]; } }
  return best && { x: best[0], y: best[1], sta: nu - plekT, rust: !rol(best.join()) };
}
const naam = c => /jaune/.test(c) ? 'Gele hendel' : /vert/.test(c) ? 'Groene hendel' : /orang/.test(c) ? 'Oranje hendel' : /rosee/.test(c) ? 'Roze hendel' : /bleu/.test(c) ? 'Blauwe hendel' : /floor_switch/.test(c) ? 'Witte hendel' : 'Hendel';
function los(P) { const n = P.length; if (n < 2) return null; const a = [0, 0, 0, 0]; P.forEach(p => p.forEach((v, i) => { a[i] += v / n; })); let u = 0, d = 0; P.forEach(p => { u += (p[0] - a[0]) * (p[2] - a[2]) + (p[1] - a[1]) * (p[3] - a[3]); d += (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2; }); if (!d) return null; const s = u / d; return { s, tx: a[2] - s * a[0], ty: a[3] - s * a[1] }; }
function meet() {
  const E = window.RoomEngine; let c = null, best = 0; document.querySelectorAll('canvas').forEach(k => { if (k === cv) return; const r = k.getBoundingClientRect(); if (r.width * r.height > best) { best = r.width * r.height; c = r; } });
  if (!E || !c) return null; const dpr = window.devicePixelRatio || 1, rid = E.activeRoomId > 0 ? E.activeRoomId : Room.id;
  refs = refs.filter(f => Room.floorItems[f.id]); if (refs.length < 6) { const L = Object.values(Room.floorItems).filter(f => /wired_tile|sf_roller|firegate|dallefleche|colortile/.test(f.classname || '') && Math.abs(+f.z || 0) < 1), n = Math.max(1, Math.floor(L.length / 24)); refs = L.filter((_, i) => i % n === 0); }
  const P = []; refs.forEach(f => { const g = Room.floorItems[f.id]; try { const q = E.getRoomObjectScreenLocation(rid, g.id, 10, 1); if (q && isFinite(q.x)) P.push([(g.x - g.y) * 32, (g.x + g.y) * 16 - (+g.z || 0) * 32, c.left + q.x / dpr, c.top + q.y / dpr]); } catch (_) {} });
  const f = los(P); return f && (los(P.filter(p => Math.hypot(f.s * p[0] + f.tx - p[2], f.s * p[1] + f.ty - p[3]) < 20)) || f);
}
const pt = (x, y) => [fit.s * (x - y) * 32 + fit.tx, fit.s * (x + y) * 16 + fit.ty];
function vak(g, x, y, kleur, z = 0) { g.beginPath(); [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].forEach(([a, b], i) => { const p = pt(x + a, y + b); p[1] -= z * 32 * fit.s; i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }); g.closePath(); g.fillStyle = kleur; g.fill(); }
function tekst(g, t, x, y, kleur) { g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText(t, x, y); g.fillStyle = kleur || '#fff'; g.fillText(t, x, y); }
(function teken() {
  raf = requestAnimationFrame(teken);
  try {
    if (cv.width !== innerWidth || cv.height !== innerHeight) { cv.width = innerWidth; cv.height = innerHeight; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (!D || !aan.alles) return; if (tik++ % 3 === 0) fit = meet() || fit; if (!fit) return;
    const S = Math.max(11, Math.round(14 * fit.s)), dt = (performance.now() - D.t) / 1000, f1 = v => Math.max(0, v - dt).toFixed(1), me = api.self(), mk = me ? (me.nextX ?? me.x) + ',' + (me.nextY ?? me.y) : ''; let kop = null;
    if (aan.zone) for (const z of D.Z) { const op = z.V.some(q => q.join() === mk), kl = z.fase === 'dood' ? 'rgba(220,38,38,.55)' : z.fase === 'vrij' ? 'rgba(34,197,94,.35)' : 'rgba(249,115,22,.22)'; for (const [x, y] of z.V) vak(g, x, y, kl);
      if (op && z.fase === 'dood') kop = ['WEG HIER: HENDEL!', '#ff7b6b']; else if (op && z.fase === 'kan') kop = ['Hendel kan nu: loop door', '#fdba74']; }
    /* belts round the fire: plate = safe and rides along, bare belt = keep walking */
    if (aan.zone && D.B) { const b = D.B, pl = new Set(b.P.map(q => q[0] + ',' + q[1])); for (const [x, y] of b.V) if (!pl.has(x + ',' + y)) vak(g, x, y, 'rgba(220,38,38,.35)'); for (const [x, y, nx, ny] of b.P) { vak(g, x, y, 'rgba(34,197,94,.7)', .5); if (nx != null) vak(g, nx, ny, 'rgba(34,197,94,.3)', .5); }
      const op = b.V.some(q => q.join() === mk), bij = me && b.V.some(q => Math.max(Math.abs(q[0] - me.x), Math.abs(q[1] - me.y)) <= 3);
      const wh = D.H.find(h => B._.KWIJT[h.c] && B._.KWIJT[h.c].length); if (op || bij) { if (wh && !wh.weg) kop = ['HENDEL KAN NU: platen kunnen weg', '#fdba74']; else if (wh && !b.weg && wh.over !== null) kop = ['VEILIG: hendel nog ' + f1(wh.over) + ' s weg', '#86efac']; }  else if (bij && b.weg) kop = ['PLATEN WEG: terug over ' + f1(b.over) + ' s', '#fdba74']; }
    if (aan.tegel) for (const t of D.T) { if (t.volg && t.rijdt && t.kwaad) vak(g, t.volg.x, t.volg.y, 'rgba(249,115,22,.45)'); if (t.kwaad || t.wissel) vak(g, t.x, t.y, t.kwaad ? 'rgba(220,38,38,.55)' : 'rgba(34,197,94,.65)'); }
    if (aan.beweeg) for (const m of D.M) { if (m.kwaad === false) continue; vak(g, m.x, m.y, 'rgba(220,38,38,.6)'); if (m.volg) vak(g, m.volg.x, m.volg.y, 'rgba(249,115,22,.55)'); }
    if (aan.hek) for (const k of D.K) { const p = pt(k.x, k.y); g.font = '700 ' + S + 'px system-ui'; if (!k.w && !k.hendel) continue; vak(g, k.x, k.y, k.dicht ? 'rgba(220,38,38,.5)' : 'rgba(34,197,94,.45)'); const t = k.dicht ? k.over !== null ? 'open over ' + f1(k.over) : k.min ? 'dicht, min. ' + f1(k.min) : '' : k.over !== null ? 'dicht over ' + f1(k.over) : k.min ? 'nog ' + f1(k.min) + ' s open' : k.hendel ? 'hendel kan nu' : ''; if (t) tekst(g, t, p[0], p[1] - 34 * fit.s); }
    if (aan.hendel) for (const h of D.H) { const p = pt(h.x, h.y); g.font = '700 ' + (S + 1) + 'px system-ui'; vak(g, h.x, h.y, h.weg ? 'rgba(148,163,184,.45)' : 'rgba(250,204,21,.6)'); tekst(g, h.weg ? h.over !== null ? 'terug over ' + f1(h.over) : 'weg ' + (h.sinds + dt).toFixed(0) + ' s' : 'HENDEL', p[0], p[1] - 30 * fit.s, h.weg ? '#fff' : '#fde047'); }
    if (aan.route && D.R) { const q = D.R; q.pad.slice(0, 8).forEach(([x, y], i, L) => { if (x + ',' + y !== mk && !L.slice(0, i).some(o => o[0] === x && o[1] === y)) vak(g, x, y, 'rgba(255,255,255,' + (i ? .22 : .3) + ')'); }); if (q.stap) { vak(g, q.stap[0], q.stap[1], 'rgba(255,255,255,.95)'); if (!kop) kop = [q.deur ? 'POORTJE NU' : 'STAP NU', '#86efac']; } else if (!kop) kop = [q.straks ? 'KLAAR...' : 'BLIJF STAAN', '#fdba74']; }
    /* no safe route known: only step off a roller shortly before it pushes, standing there until then is fine (owner 12-29) */
    else if (aan.rol && D.W && D.W.sta / 1000 > duw() - 1) { vak(g, D.W.x, D.W.y, 'rgba(255,255,255,.85)'); if (!kop) kop = ['1 STAP WEG', '#fff']; }
    if (aan.blok && D.BH) { const q = D.BH, p = pt(q.x, q.y); vak(g, q.x, q.y, 'rgba(236,72,153,.6)'); g.font = '700 ' + S + 'px system-ui'; tekst(g, 'BLOKKEER HIER (' + q.n + ')', p[0], p[1] - 14 * fit.s, '#f9a8d4'); }
    if (kop && me) { const p = pt(me.x, me.y); g.font = '700 16px system-ui'; tekst(g, kop[0], p[0], p[1] - 100 * fit.s, kop[1]); }
  } catch (e) { if (!teken.fout) { teken.fout = 1; api.log('tekenen: ' + e.message); } }
})();
/* current advice for the autoplay switch in overleefhuis.js */
(window.__lkAdv = window.__lkAdv || {}).loop = () => !aan.alles || !D ? null : D.R ? (D.R.stap ? { stap: D.R.stap } : null) : D.W && D.W.sta / 1000 > duw() - 1 ? { stap: [D.W.x, D.W.y] } : null;
api.onStop(() => { delete window.__lkAdv.loop; });
  };
  zet();
})();

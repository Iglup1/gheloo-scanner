// Aura Effecten (Gheloo > Fun > Aura Effecten). Twee onafhankelijke delen:
//  1. Eigen effecten (bliksem, vuur, regenboog, ...): PIXI-shaders op de avatar-sprite. De client
//     tekende aura's als sprite-filter (AvatarVisualization.updateAura -> _bodyFilters), sinds 12-28 (gezien) als
//     lijn om de avatar (_auraOutline). _bodyFilters bestaat nog en daar gaan de eigen effecten in; updateAura
//     wordt hier omwikkeld. De server kent alleen aura-id's, dus dit is alleen op je eigen scherm.
//  2. Aura-shows (hoofdzaak; ook als tegels in Leets eigen aura-tab): trekt echte aura's in een
//     ritme aan en uit met OUT 444 {i:id} (0 = uit), dus iedereen ziet het. LET OP: 444 is ook het KOOP-pakket; er gaan daarom alleen id's uit die
//     de server in IN 433 als "gekocht" meldt (aangevraagd met OUT 443).
(function () {
  if (window.__ghk_uit && window.__ghk_uit('reeksen', 'auraeffecten')) return; // hidden in the menu = off
  'use strict';
  if (window.__ghk_aura) return;
  const OUT_LIST = 443, OUT_WEAR = 444, IN_LIST = 433, CAT_USERS = 100, MIN_MS = 70
  const KEY = '__ghk_aura_settings';
  const st = { aan: false, fx: 'bliksem', wie: 'ik', kleur: '#00e5ff', tempo: 1, wissel: false, wms: 600, lijst: [], show: 'bliksem', stempo: 1, delays: {}, suit: [], terug: null, gezien: null, gezienFx: null };
  try { Object.assign(st, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (_) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (_) {} };

  // ---------- shaders ----------
  // q = positie in avatar-pixels, d = afstand tot het lichaam (1..9, 99 = verder), ang = hoek 0..1,
  // b = lichaam, o = uitvoer (premultiplied alpha), T = tijd in s, gc = gekozen kleur.
  const HEAD = `
varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform vec2 gpx;
uniform vec2 gmax;
uniform float gt;
uniform vec3 gc;
float A(vec2 q){ vec2 u=(q+.5)*gpx; if(u.x<0.||u.y<0.||u.x>gmax.x||u.y>gmax.y) return 0.; return texture2D(uSampler,u).a; }
float h(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x*7.13); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
vec3 hue(float x){ return clamp(abs(mod(x*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); }
float dst(vec2 q){
  for(int i=1;i<=9;i++){ for(int k=0;k<16;k++){ float a=float(k)*.392699; if(A(q+floor(vec2(cos(a),sin(a))*float(i)+.5))>.5) return float(i); } }
  return 99.;
}
vec4 pm(vec3 c,float a){ a=clamp(a,0.,1.); return vec4(c*a,a); }
void main(void){
  vec4 b=texture2D(uSampler,vTextureCoord);
  vec2 q=floor(vTextureCoord/gpx);
  vec2 v=q-floor(gmax/gpx*.5);
  float ang=atan(v.y,v.x)/6.28319+.5;
  float T=gt;
  vec4 o=vec4(0.);
  if(b.a<.99){
`;
  const TAIL = '\n  }\n  gl_FragColor=b+o*(1.-b.a);\n}';
  const D = 'float d=dst(q);';
  const FX = [
    ['bliksem', 'Bliksem', D + `
      float s=floor(T*12.);
      float w1=n(vec2(ang*22.+s*5.3,s*1.7))*8.; float w2=n(vec2(ang*34.-s*3.9,s*2.3+40.))*5.;
      float l1=step(abs(d-1.-w1),.7)*step(.45,n(vec2(ang*6.+s*.9,s*.31)));
      float l2=step(abs(d-1.-w2),.6)*step(.5,n(vec2(ang*8.-s*.7,s*.43+9.)));
      float f=step(.8,h(vec2(floor(T*2.5),7.)));
      float g=d<90.?exp(-d*.45)*(.55+.4*f):0.;
      float l=max(l1,l2); float r=length(v);
      for(int k=0;k<4;k++){
        float kf=float(k); float a=h(vec2(floor(s*.5)+kf*7.,kf+2.))*6.28319; vec2 u=vec2(cos(a),sin(a)*1.4); u/=length(u);
        float side=v.x*u.y-v.y*u.x+(n(vec2(r*.3,s+kf*11.))-.5)*13.;
        if(dot(v,u)>0.&&r<30.+45.*abs(u.y)&&abs(side)<.8) l=1.;
      }
      o=pm(mix(vec3(.25,.55,1.),vec3(.93,.98,1.),l),max(l,g));`],
    ['regenboog', 'Regenboog rond', D + `
      if(d<90.) o=pm(hue(fract(ang+T*.35)),d<=2.?1.:.75*exp(-(d-2.)*.4));`],
    ['golf', 'Regenboog golf', D + `
      if(d<90.) o=pm(hue(fract(q.y*.022-T*.5)),d<=2.?1.:.7*exp(-(d-2.)*.4));`],
    ['vuur', 'Vuur', `
      float e=0.;
      for(int i=0;i<20;i++){ float f=float(i); float wx=(n(vec2(q.x*.16,q.y*.1+T*5.))-.5)*f*.9; e=max(e,A(floor(q+vec2(wx,f)+.5))*(1.-f/20.)); }
      if(A(q+vec2(1,0))+A(q-vec2(1,0))+A(q-vec2(0,1))>.5) e=max(e,.85);
      e-=n(vec2(q.x*.28,q.y*.18+T*7.))*.5;
      vec3 c=e>.55?vec3(1.,.95,.55):e>.35?vec3(1.,.65,.1):e>.18?vec3(.98,.33,.05):vec3(.7,.08,.03);
      o=pm(c,step(.05,e)*(e>.18?1.:.7));`],
    ['blauwvuur', 'Blauw vuur', `
      float e=0.;
      for(int i=0;i<20;i++){ float f=float(i); float wx=(n(vec2(q.x*.16,q.y*.1+T*5.))-.5)*f*.9; e=max(e,A(floor(q+vec2(wx,f)+.5))*(1.-f/20.)); }
      if(A(q+vec2(1,0))+A(q-vec2(1,0))+A(q-vec2(0,1))>.5) e=max(e,.85);
      e-=n(vec2(q.x*.28,q.y*.18+T*7.))*.5;
      vec3 c=e>.55?vec3(.9,1.,1.):e>.35?vec3(.3,.85,1.):e>.18?vec3(.12,.42,1.):vec3(.2,.1,.7);
      o=pm(c,step(.05,e)*(e>.18?1.:.7));`],
    ['ijs', 'IJs', D + `
      float w=1.+floor(h(vec2(floor(ang*46.),3.))*7.);
      float tw=step(.965,h(q+floor(T*4.)));
      if(d<=w) o=pm(mix(vec3(.95,1.,1.),vec3(.4,.75,1.),d/8.),.95);
      if(d<90.&&tw>.5) o=vec4(1.);
      else if(d<90.) o=max(o,pm(vec3(.6,.88,1.),.3*exp(-d*.25)));`],
    ['goud', 'Goud glitter', D + `
      float sh=.5+.5*sin((q.x+q.y)*.18-T*5.);
      if(d<=2.) o=pm(mix(vec3(.85,.55,.08),vec3(1.,.95,.6),sh*sh),1.);
      else if(d<90.) o=pm(vec3(1.,.75,.2),.4*exp(-(d-2.)*.4));
      vec2 cel=floor(q/7.); vec2 m=mod(q,7.)-3.; float r=h(cel+floor(T*1.6+h(cel)*9.)*3.7);
      float ph=sin(fract(T*1.6+h(cel)*9.)*3.14159);
      if(d<90.&&r>.6&&min(abs(m.x),abs(m.y))<.5&&max(abs(m.x),abs(m.y))<ph*3.) o=vec4(1.,1.,.85,1.);`],
    ['neon', 'Neon (kleur)', D + `
      float p=.65+.35*sin(T*3.);
      if(d<90.) o=pm(d<=1.?mix(gc,vec3(1.),.6):gc,d<=2.?1.:p*exp(-(d-2.)*.28));`],
    ['knipper', 'Aan/uit (kleur)', D + `
      if(d<90.) o=pm(gc,step(.5,fract(T*1.2))*(d<=2.?1.:.6*exp(-(d-2.)*.4)));`],
    ['ringen', 'Puls-ringen (kleur)', D + `
      float f=fract(T*.8)*10., f2=fract(T*.8+.5)*10.;
      if(d<=1.) o=pm(gc,1.);
      else if(d<90.) o=pm(gc,max(step(abs(d-f),.9)*(1.-f/11.),step(abs(d-f2),.9)*(1.-f2/11.)));`],
    ['hart', 'Hartslag', D + `
      float t=fract(T*.95); float p=exp(-t*8.)+(t>.22?.8*exp(-(t-.22)*9.):0.);
      if(d<90.) o=pm(vec3(1.,.08,.2),(d<=1.?.55:0.)+p*exp(-d*.22));`],
    ['galaxy', 'Galaxy', D + `
      float m=n(q*.09+vec2(T*.5,-T*.3)); float k=n(q*.2-vec2(T*.4,T*.2)+50.);
      vec3 c=mix(vec3(.2,.1,.75),vec3(.95,.25,.85),m); c=mix(c,vec3(.15,.8,1.),k*k*.7);
      if(d<90.) o=pm(c,d<=2.?1.:(1.2-d*.12)*(.45+k*.6));
      if(d<90.&&h(q)>.955) o=pm(vec3(1.),.5+.5*sin(T*4.+h(q+3.)*40.));`],
    ['schaduw', 'Schaduwrook', `
      float e=0.;
      for(int i=0;i<16;i++){ float f=float(i); float wx=(n(vec2(q.x*.1,q.y*.08+T*1.6))-.5)*f*1.4; e=max(e,A(floor(q+vec2(wx,f*.9)+.5))*(1.-f/16.)); }
      float d=dst(q); if(d<90.) e=max(e,1.-d*.13);
      e*=.45+.9*n(vec2(q.x*.13,q.y*.11+T*1.8));
      o=pm(mix(vec3(.5,.1,.85),vec3(.05,.01,.1),smoothstep(.1,.45,e)),smoothstep(.06,.4,e)*.95);`],
    ['gif', 'Gifslijm', `
      float r=h(vec2(q.x,5.)); float len=2.+13.*r*r*(.5+.5*sin(T*1.3+r*30.)); float e=0.;
      for(int i=1;i<16;i++){ if(float(i)<=len&&A(q-vec2(0.,float(i)))>.5) e=1.; }
      float d=dst(q); if(d<=2.) e=1.;
      vec3 c=mix(vec3(.2,.75,.05),vec3(.75,1.,.2),n(q*.25+vec2(0.,-T*1.5)));
      o=e>.5?pm(c,1.):pm(vec3(.4,1.,.1),d<90.?.45*exp(-d*.25):0.);`],
    ['matrix', 'Matrix', D + `
      float col=floor(q.x/3.); float r=h(vec2(col,1.)); float f=fract(r*7.+T*(.35+r*.5)-q.y/46.);
      float ch=step(.4,h(vec2(q.x,floor(q.y/1.)+floor(T*5.)*13.)))*step(.5,mod(q.x,3.));
      if(d<=1.) o=pm(vec3(.05,.6,.15),1.);
      else if(d<90.) o=pm(f<.1?vec3(.85,1.,.85):vec3(.1,1.,.3),ch*(1.-f)*1.1);`],
    ['glitch', 'Glitch', `
      float s=floor(T*7.); float j=h(vec2(floor(q.y/6.),s)); float w=2.+(j>.75?floor((j-.75)*44.):0.);
      float r=step(.5,A(q+vec2(w,0.))), c=step(.5,A(q-vec2(w,0.)));
      o=vec4(clamp(vec3(1.,.05,.35)*r+vec3(0.,.95,1.)*c,0.,1.),max(r,c));`],
    ['echo', 'Echo', `
      for(int i=6;i>=1;i--){ float f=float(i); float x=floor(sin(T*2.2-f*.28)*f*4.+.5); if(A(q+vec2(x,0.))>.5) o=pm(hue(fract(f*.13+T*.2)),.95-f*.12); }`],
  ];
  // Leets eigen aura (1 pixel rand in 1 kleur), voor de voorbeelden van de shows.
  const LEET = ['__leet', '', 'float e=0.; for(int x=-1;x<=1;x++){ for(int y=-1;y<=1;y++){ e=max(e,A(q+vec2(float(x),float(y)))); } } o=pm(gc,gt*max(0.,e-b.a));'];
  const byId = id => FX.find(f => f[0] === id) || FX[0];
  const frag = f => HEAD + f[2] + TAIL;
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255);
  const now = () => (performance.now() / 1000 * st.tempo) % 1000;

  // ---------- deel 1: haken in de client ----------
  let FilterCls = null, patched = false, origAura = null;
  const filters = new Map();
  function users() {
    const E = window.RoomEngine, rid = window.Room && window.Room.id;
    if (!E || !rid) return [];
    try { return (E.getRoomObjects(rid, CAT_USERS) || []).filter(o => o && o.visualization && typeof o.visualization.updateAura === 'function'); } catch (_) { return []; }
  }
  const val = (o, k) => { try { return (o.model || o._model).getValue(k); } catch (_) { return null; } };
  const me = () => users().find(o => val(o, 'own_user') === 1);
  // Een echte aura laten maken op een nep-object: de lijn (nieuw) of het filter (oud), allebei met _style.
  function echt(orig, id) {
    const nep = { _aura: null, updateSpriteCounter: 0, getSprite: () => null };
    orig.call(nep, id);
    return nep._auraOutline || nep._bodyFilters && nep._bodyFilters[0] || null;
  }
  function makeClass(orig, vis) {
    // Daar komt de filterklasse van de client zelf vandaan.
    let f = echt(orig, 1);
    if (f && typeof f.prepare === 'function') {   // de lijn maakt haar filter pas als ze voor het eerst getekend wordt
      const lijn = f, L = lijn.constructor, s = vis.getSprite(0);
      if (!L._filter && s && s.texture) { lijn.setBody(s.texture); lijn.prepare(1); }
      f = L._filter;
      lijn.dispose();
    }
    if (!f) return null;
    const Base = Object.getPrototypeOf(f.constructor);
    return class extends Base {
      constructor(src) {
        super(undefined, src);
        this.padding = 24;
        this.uniforms.gpx = new Float32Array(2);
        this.uniforms.gmax = new Float32Array([1, 1]);
        this.uniforms.gc = new Float32Array(3);
        this.uniforms.gt = 0;
      }
      apply(mgr, input, output, clear, state) {
        let z = 1;
        try { z = Math.abs(state.target.worldTransform.a) || 1; } catch (_) {}
        z = Math.min(4, Math.max(1, Math.round(z)));
        const u = this.uniforms, fr = input.filterFrame;
        u.gpx[0] = z / input.width; u.gpx[1] = z / input.height;
        u.gmax[0] = fr ? Math.min(1, fr.width / input.width) : 1;
        u.gmax[1] = fr ? Math.min(1, fr.height / input.height) : 1;
        u.gc.set(rgb(st.kleur)); u.gt = now();
        this.padding = 24 * z;   // telt vanaf het volgende beeld
        mgr.applyFilter(this, input, output, clear);
      }
    };
  }
  function filterFor(id) {
    if (!filters.has(id)) filters.set(id, [new FilterCls(frag(byId(id)))]);
    return filters.get(id);
  }
  function patch() {
    if (patched) return true;
    const o = users()[0];
    if (!o) return false;
    let P = Object.getPrototypeOf(o.visualization);
    while (P && !Object.prototype.hasOwnProperty.call(P, 'updateAura')) P = Object.getPrototypeOf(P);
    if (!P) return false;
    const orig = origAura = P.updateAura;
    try { FilterCls = makeClass(orig, o.visualization); } catch (e) { console.warn('[Aura] filterklasse niet gevonden', e); }
    if (!FilterCls) return false;
    P.updateAura = function (e) {
      if (!st.aan || !(st.wie === 'alle' || this._ownUser)) {
        if (String(this._aura).startsWith('gh:')) {   // ons effect eraf: de client raakt deze lijst zelf niet meer aan
          this._bodyFilters = [];
          const s = this.getSprite(0);
          if (s) s.filters = this._bodyFilters;
        }
        return orig.call(this, e);
      }
      const id = 'gh:' + st.fx;
      if (this._aura === id) return;
      this._aura = id;
      this._bodyFilters = filterFor(st.fx);
      const s = this.getSprite(0);
      if (this._auraOutline) { this._auraOutline.dispose(); this._auraOutline = null; if (s) s.outline = null; }
      if (s) s.filters = this._bodyFilters;
      this.updateSpriteCounter++;
    };
    patched = true;
    return true;
  }
  function apply() {
    if (!patched && !patch()) return;
    for (const o of users()) { try { o.visualization.updateAura(val(o, 'figure_aura') || 0); } catch (e) { console.warn('[Aura]', e); } }
  }
  let wt = null;
  function wisselTik() {
    clearTimeout(wt); wt = null;
    if (!st.aan || !st.wissel) return;
    const l = FX.map(f => f[0]).filter(id => !st.lijst.length || st.lijst.includes(id));
    st.fx = l[(l.indexOf(st.fx) + 1) % l.length];
    apply(); render();
    wt = setTimeout(wisselTik, Math.max(MIN_MS, st.wms));
  }
  function setAan(v) { st.aan = !!v; save(); apply(); wisselTik(); render(); }

  // ---------- deel 2: wisselaar via de server ----------
  let bezit = null, alle = [], srv = null, sIdx = -1, ververs = null;
  function onIn(p) {
    // elke echte wissel komt terug als UserChange van jezelf (index -1): zo zie je of de server het bijhoudt
    if (srv && p.direction === 'IN' && p.header === 3920 && p.raw) { try { if (new DataView(p.raw).getInt32(6) === -1) terugmeld++; } catch (_) {} return; }
    // zelf iets gekocht/gedragen in het personaliseer-venster: lijst verversen
    if (p.direction === 'OUT' && p.header === OUT_WEAR && !srv) { clearTimeout(ververs); ververs = setTimeout(vraag, 1200); return; }
    if (p.direction !== 'IN' || p.header !== IN_LIST || !p.raw) return;
    try {
      const dv = new DataView(p.raw); let o = 6;
      const cnt = dv.getInt32(o); o += 4;
      const out = [];
      for (let i = 0; i < cnt; i++) {
        const id = dv.getInt32(o); o += 4;
        const len = dv.getUint16(o); o += 2;
        const naam = new TextDecoder().decode(new Uint8Array(p.raw, o, len)); o += len;
        o += 8;   // prijs, valuta
        out.push({ id, naam, heb: dv.getUint8(o) === 1 }); o += 1;
      }
      alle = out; bezit = new Set(out.filter(a => a.heb).map(a => a.id));
      if (!st.gezien) { st.gezien = out.map(a => a.id); save(); }
      render();
    } catch (e) { console.warn('[Aura] lijst niet leesbaar', e); }
  }
  const nieuwAura = a => !!st.gezien && !st.gezien.includes(a.id);
  const nieuwFx = id => !!st.gezienFx && !st.gezienFx.includes(id);
  function allesGezien() { if (alle.length) st.gezien = alle.map(a => a.id); st.gezienFx = FX.map(f => f[0]); save(); render(); }
  const vraag = () => { try { window.sendPacket('OUT', OUT_LIST, ''); } catch (_) {} };
  function draag(id) {
    if (id !== 0 && !(bezit && bezit.has(id))) return;   // nooit per ongeluk kopen
    const f = () => window.sendPacket('OUT', OUT_WEAR, '{i:' + id + '}');
    try { window.__ghk_rem ? window.__ghk_rem('auras', f) : f(); } catch (_) {}   // gedeelde rem, zie eigen-reeksen.js
  }
  // Een show = lijst stappen [aura, ms] die rondloopt, of een functie die telkens de volgende stap geeft.
  // Aura's: 1 White 2 Gold 3 Ruby 4 Emerald 5 Sapphire 6 Heartbeat 7 Ghost 8 Fire 9 Ocean 10 Rainbow, 0 = uit.
  const mijn = () => alle.filter(a => a.heb && !st.suit.includes(a.id)).map(a => a.id);
  const kies = l => l[Math.floor(Math.random() * l.length)];
  const tussen = (a, b) => a + Math.random() * (b - a);
  const kort = 130, lang = 390;
  const SHOWS = [
    ['bliksem', 'Bliksem', [1], i => i % 6 === 5 ? [0, tussen(700, 2200)] : i % 2 ? [0, tussen(100, 180)] : [1, tussen(100, 220)]],
    ['lamp', 'Kapotte lamp', [1], i => i % 2 ? [0, Math.random() < .25 ? tussen(500, 1100) : 110] : [1, Math.random() < .3 ? tussen(700, 1800) : 120]],
    ['hartslag', 'Hartslag', [1], [[1, 150], [0, 130], [1, 200], [0, 750]]],
    ['sos', 'SOS (morse)', [1], [kort, kort, kort, lang, lang, lang, kort, kort, kort].flatMap((d, i) => [[1, d], [0, i === 8 ? 1300 : i % 3 === 2 ? 390 : 130]])],
    ['opladen', 'Opladen', [1, 10], [600, 500, 400, 320, 250, 200, 160, 130, 110, 100, 100, 100].flatMap(d => [[1, d], [0, d]]).concat([[10, 2600], [0, 500]])],
    ['portaal', 'Wit en regenboog', [1, 10], [[1, 250], [10, 700]]],
    ['regenflits', 'Regenboogflits', [10], [[10, 450], [0, 200], [10, 150], [0, 150], [10, 150], [0, 450]]],
    ['politie', 'Politie', [3, 5], [[3, 200], [5, 200]]],
    ['vuur', 'Vlammen', [2, 3, 8], i => [[8, 2, 3][i % 3], tussen(120, 320)]],
    ['regenboog', 'Regenboog', [2, 3, 4, 5, 9], [[3, 180], [2, 180], [4, 180], [9, 180], [5, 180]]],
    ['kerst', 'Kerst', [1, 3, 4], [[3, 450], [1, 200], [4, 450], [1, 200]]],
    ['stoplicht', 'Stoplicht', [2, 3, 4], [[4, 1800], [2, 700], [3, 1800]]],
    ['ijs', 'IJsstorm', [1, 7, 9], i => [[1, 9, 7][i % 3], tussen(120, 400)]],
    ['rij', 'Al mijn aura\u2019s', [], i => { const l = mijn(); return l.length > 1 ? [l[i % l.length], 300] : [i % 2 ? 0 : l[0] || 0, 300]; }],
    ['random', 'Willekeurig', [], () => { const l = mijn().concat(0); return [kies(l), tussen(120, 500)]; }],
  ];
  const showVan = id => SHOWS.find(x => x[0] === id) || SHOWS[0];
  const stap = (sh, i) => typeof sh[3] === 'function' ? sh[3](i) : sh[3][i % sh[3].length];
  // Zelf getypte delay (per show) geldt voor elke stap; leeg = eigen ritme van de show x snelheid.
  const duur = (sh, ms) => Math.max(MIN_MS, st.delays[sh[0]] || ms / st.stempo);
  function delayVeld() {
    const d = document.createElement('label'); d.className = 'gh-delay';
    d.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;width:100%;margin:0';
    d.innerHTML = '<span style="flex:1"></span><input type="number" min="' + MIN_MS + '" max="10000" step="1" placeholder="auto" style="width:64px;font-size:12px;padding:2px 4px;color:var(--ghk-tekst,#eceefb);background:var(--ghk-kop,#0a0b10);border:1px solid var(--ghk-rand,#23252f);border-radius:4px"><span>ms</span>';
    const i = d.querySelector('input');
    for (const t of ['keydown', 'keyup', 'keypress']) i.addEventListener(t, e => { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') i.blur(); });
    i.onchange = () => {
      const v = Math.round(+i.value);
      if (v > 0) st.delays[st.show] = Math.min(10000, Math.max(MIN_MS, v)); else delete st.delays[st.show];
      save(); toonDelay(true);
      if (srv) { clearTimeout(srv); srvTik(); }   // meteen in het nieuwe tempo verder
    };
    return d;
  }
  function toonDelay(dwing) {
    document.querySelectorAll('.gh-delay').forEach(d => {
      const i = d.querySelector('input');
      d.firstElementChild.textContent = 'Delay ' + showVan(st.show)[1];
      if (dwing || document.activeElement !== i) i.value = st.delays[st.show] || '';
    });
  }
  const mist = sh => !bezit ? [] : sh[2].filter(id => !bezit.has(id));
  const naamVan = id => (alle.find(a => a.id === id) || {}).naam || '#' + id;
  const kan = sh => !!bezit && !mist(sh).length && mijn().length > 0;
  let laatst = -1, gestuurd = 0, terugmeld = 0;
  function srvTik() {
    const [id, ms] = stap(showVan(st.show), ++sIdx);
    if (id !== laatst) { laatst = id; gestuurd++; draag(id); }
    srv = setTimeout(srvTik, duur(showVan(st.show), ms));
  }
  function srvStart(id) {
    if (typeof id === 'string') st.show = showVan(id)[0];
    if (!kan(showVan(st.show))) { srvStop(); save(); return; }
    const R = window.__ghk_reeks, rt = R && R.T.auras.speelt !== null ? R.T.auras.terug : null;   // eigen reeks liep: diens oude aura overnemen
    if (R) R.stop('auras', true);
    if (srv) clearTimeout(srv);
    else { const o = me(); st.terug = rt !== null ? rt : o ? (val(o, 'figure_aura') || 0) : 0; gestuurd = terugmeld = 0; laatst = -1; }
    if (st.aan) setAan(false);   // eigen effect zou de show op je eigen scherm verbergen
    gekozen = st.show;
    save(); sIdx = -1; srvTik(); render();
  }
  function srvStop(stil) {
    gekozen = null;
    if (srv) { clearTimeout(srv); srv = null; const t = st.terug || 0; if (stil !== true) setTimeout(() => { if (!srv) draag(t); }, 350); }
    render();
  }

  // ---------- voorbeelden in het paneel ----------
  // Dezelfde shaders in een eigen WebGL-canvas op je eigen avatar (of een poppetje als die niet laadt).
  const W = 80, H = 136;
  let gl = null, glc = null, progs = {}, tex = null, figuur = null, raf = 0, last = 0, figT = 0, figFout = 0, figTop = 34;
  function pop() {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    x.fillStyle = '#2b2f3d'; x.fillRect(30, 62, 20, 30); x.fillRect(25, 64, 5, 24); x.fillRect(50, 64, 5, 24); x.fillRect(31, 92, 8, 22); x.fillRect(41, 92, 8, 22);
    x.fillStyle = '#e0b088'; x.fillRect(29, 40, 22, 21); x.fillStyle = '#3a2618'; x.fillRect(27, 34, 26, 11);
    return c;
  }
  function setTex(src) {
    if (!tex) tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  function glInit() {
    if (gl) return true;
    glc = document.createElement('canvas'); glc.width = W; glc.height = H;
    gl = glc.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!gl) return false;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    setTex(pop());
    return true;
  }
  function prog(f) {
    if (progs[f[0]] !== undefined) return progs[f[0]];
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.warn('[Aura] shader ' + f[0], gl.getShaderInfoLog(sh)); return sh; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, 'attribute vec2 a; varying vec2 vTextureCoord; void main(){ vTextureCoord=a; gl_Position=vec4(a.x*2.-1.,1.-a.y*2.,0.,1.); }'));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, 'precision highp float;\n' + frag(f)));
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    return progs[f[0]] = gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  }
  function laadFiguur() {
    // getCroppedImage van de avatar in de kamer zelf: levert een img, verandert niets aan het beeld.
    const o = me(), fig = o && val(o, 'figure'), a = o && o.visualization._avatarImage;
    if (!fig || fig === figuur || !a || typeof a.getCroppedImage !== 'function') return;
    figuur = fig;
    Promise.resolve(a.getCroppedImage('full')).then(async im => {
      if (!im) throw new Error('leeg');
      if (im.decode) await im.decode().catch(() => {});
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0);
      const p = x.getImageData(0, 0, c.width, c.height).data;
      let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1;
      for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) if (p[(j * c.width + i) * 4 + 3] > 20) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
      if (x1 < 0) throw new Error('leeg');
      const w = x1 - x0 + 1, hh = y1 - y0 + 1, d = document.createElement('canvas'); d.width = W; d.height = H;
      d.getContext('2d').drawImage(c, x0, y0, w, hh, Math.round((W - w) / 2), Math.max(0, H - 14 - hh), w, hh);
      figTop = Math.max(0, H - 14 - hh);
      setTex(d);
    }).catch(() => { if (++figFout < 5) figuur = null; });
  }
  function teken(t) {
    const open = panel && panel.style.display !== 'none', eigen = venster && venster.isConnected;
    if (!open && !eigen) { raf = 0; return; }
    raf = requestAnimationFrame(teken);
    if (t - last < 40) return;
    last = t;
    if (!figuur && t - figT > 2000) { figT = t; laadFiguur(); }   // avatar was er bij openen nog niet
    const c = rgb(st.kleur);
    gl.viewport(0, 0, W, H);
    tekenShows(t, open);
    if (!open) return;
    for (const f of FX) {
      const cv = tegels[f[0]], p = prog(f);
      if (!p) continue;
      gl.useProgram(p);
      gl.uniform2f(gl.getUniformLocation(p, 'gpx'), 1 / W, 1 / H);
      gl.uniform2f(gl.getUniformLocation(p, 'gmax'), 1, 1);
      gl.uniform1f(gl.getUniformLocation(p, 'gt'), now());
      gl.uniform3f(gl.getUniformLocation(p, 'gc'), c[0], c[1], c[2]);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (open && cv) { const x = cv.getContext('2d'); x.clearRect(0, 0, W, H); x.drawImage(glc, 0, 0); }
    }
  }

  // ---------- in het personaliseer-venster van Leet zelf (tab Aura's) ----------
  // De shows komen als tegels achter de echte aura's in hetzelfde rooster. Klikken start de show,
  // nog eens klikken stopt. Mis je een aura voor een show, dan zie je alleen het voorbeeld.
  let venster = null, groot = null, gekozen = null;
  function inVenster() {
    const root = document.querySelector('.user-customize-content > svg.position-absolute');   // alleen de aura-tab heeft deze svg
    const c = root && root.parentElement;
    const X = c && c.querySelector('.item-grid-container .layout-grid-item');
    const rooster = X && X.parentElement;
    if (!rooster) { venster = groot = gekozen = null; return; }
    if (venster !== c) {
      venster = c; gekozen = srv ? st.show : null;
      c.addEventListener('click', e => {
        const t = e.target.closest('[data-gh]');
        if (t) {
          e.stopPropagation(); e.preventDefault();
          const id = t.dataset.gh;
          if (id === 'kop') return;
          if (gekozen === id) { gekozen = null; srvStop(); }
          else { srvStart(id); gekozen = id; }
          markeer();
        } else if (gekozen && e.target.closest('.item-grid-container .layout-grid-item')) { gekozen = null; srvStop(); }   // echte aura gekozen
      }, true);
    }
    if (!rooster.querySelector('[data-gh]')) {
      const klas = X.className.split(' ').filter(k => k !== 'active').join(' ');
      const tegel = (id, naam, inhoud) => { const d = document.createElement('div'); d.className = klas; d.dataset.gh = id; d.title = naam; d.innerHTML = inhoud; d.style.setProperty('border-color', '#1e88e5', 'important'); d.style.backgroundColor = '#cfe6ff'; rooster.appendChild(d); };
      const kop = document.createElement('div'); kop.dataset.gh = 'kop'; kop.textContent = 'Gheloo-shows';   // eigen kleur: blauw
      kop.style.cssText = 'grid-column:1/-1;width:100%;color:var(--ghk-accent-licht,#a6b0ff);font-size:11px;font-weight:bold;border-top:1px solid var(--ghk-rand,#23252f);padding-top:5px'; rooster.appendChild(kop);
      for (const x of SHOWS) tegel(x[0], x[1], '<canvas data-ghs="' + x[0] + '" width="40" height="40" style="width:40px;height:40px;pointer-events:none"></canvas>');
    }
    const eerste = rooster.querySelector('[data-gh]');
    if (eerste && rooster.lastElementChild && !rooster.lastElementChild.dataset.gh && !rooster.lastElementChild.dataset.gr) rooster.querySelectorAll('[data-gh]').forEach(t => rooster.appendChild(t));   // lijst kwam later binnen
    const vb = c.querySelector('.trail-preview');
    if (vb && !vb.querySelector('.gh-groot')) {
      groot = document.createElement('canvas'); groot.className = 'gh-groot'; groot.width = W; groot.height = H;
      groot.style.cssText = 'position:absolute;pointer-events:none;z-index:5;width:' + W + 'px;height:' + H + 'px';
      vb.appendChild(groot);
    }
    const kol = vb && vb.parentElement;
    if (kol && !kol.querySelector('.gh-snel')) {   // snelheid van de shows, in het venster zelf
      const d = document.createElement('div'); d.className = 'gh-snel';
      d.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;margin-top:12px';
      d.innerHTML = 'Snelheid<input type="range" min="0.3" max="2.5" step="0.05" style="flex:1;min-width:0"><span style="width:36px;text-align:right"></span>';
      const i = d.querySelector('input');
      i.oninput = () => { st.stempo = +i.value; save(); render(); const p = panel.querySelector('[data-k="stempo"]'); if (p) p.value = st.stempo; };
      kol.appendChild(d);
      const dv = delayVeld(); dv.style.marginTop = '6px'; kol.appendChild(dv);
    }
    markeer();
    if (glInit()) { laadFiguur(); if (!raf) raf = requestAnimationFrame(teken); }
  }
  function markeer() {
    if (!venster || !venster.isConnected) return;
    toonDelay();
    venster.querySelectorAll('[data-gh]').forEach(t => { t.style.opacity = t.dataset.gh === 'kop' || kan(showVan(t.dataset.gh)) ? 1 : .5; t.classList.toggle('active', t.dataset.gh === gekozen); });
    const vb = venster.querySelector('.trail-preview'), av = vb && vb.querySelector('.trail-preview-avatar');
    // Draag/koop-knop hoort bij de laatst gekozen ECHTE aura: weg zolang een show gekozen is (anders koop je per ongeluk).
    const kn = vb && vb.nextElementSibling;
    if (kn && !kn.classList.contains('gh-tekst')) { if (gekozen) kn.style.setProperty('display', 'none', 'important'); else kn.style.removeProperty('display'); }
    let tk = vb && vb.parentElement.querySelector('.gh-tekst');
    if (vb && !tk) { tk = document.createElement('div'); tk.className = 'gh-tekst'; tk.style.cssText = 'text-align:center;font-size:12px;margin-top:12px'; vb.parentElement.appendChild(tk); }
    if (tk) { tk.style.display = gekozen ? '' : 'none'; const sh = showVan(gekozen), g = mist(sh), t = !gekozen ? '' : g.length ? sh[1] + ': voorbeeld. Je mist nog ' + g.map(naamVan).join(', ') + '.' : !kan(sh) ? sh[1] + ': koop eerst een aura.' : sh[1] + ' speelt, iedereen ziet het. Klik nog eens om te stoppen. (' + terugmeld + ' van ' + gestuurd + ' bevestigd)'; if (tk.textContent !== t) tk.textContent = t; }
    const sn = venster.querySelector('.gh-snel');
    if (sn) { const i = sn.querySelector('input'); if (document.activeElement !== i) i.value = st.stempo; sn.lastElementChild.textContent = st.stempo.toFixed(2) + 'x'; }
    if (!groot || !av) return;
    groot.style.display = gekozen ? '' : 'none';
    av.style.visibility = gekozen ? 'hidden' : '';
    const a = av.getBoundingClientRect(), b = vb.getBoundingClientRect();
    groot.style.left = Math.round(a.left - b.left + (a.width - W) / 2) + 'px';
    groot.style.top = Math.round(b.height / 2 - H / 2 + 5) + 'px';
  }

  // ---------- paneel ----------
  let panel; const tegels = {};
  const $ = s => panel.querySelector(s);
  function kleurNu(id, t) {   // kleur van een echte aura op tijdstip t (ms), zoals de client hem mengt
    const l = stijl(id), dur = l && l.duration;
    if (!l) return [1, 1, 1];
    const deel = v => [v >> 16 & 255, v >> 8 & 255, v & 255].map(x => x / 255), k = l.stops;
    if (k.length === 1 || !dur) return deel(k[0][1]);
    const a = t % dur / dur * 100, i = Math.max(1, k.findIndex(x => a < x[0])), f = (a - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
    const c = deel(k[i - 1][1]), d = deel(k[i][1]);
    return c.map((x, j) => x + (d[j] - x) * f);
  }
  const _stijl = new Map();
  function stijl(id) {
    if (!origAura) return null;
    if (!_stijl.has(id)) { try { _stijl.set(id, echt(origAura, id)._style); } catch (_) { _stijl.set(id, null); } }
    return _stijl.get(id);
  }
  const loop = {};   // per show: huidige stap van het voorbeeld
  function tekenShows(t, open) {
    const p = prog(LEET); if (!p) return;
    gl.useProgram(p);
    const L = n => gl.getUniformLocation(p, n);
    gl.uniform2f(L('gpx'), 1 / W, 1 / H); gl.uniform2f(L('gmax'), 1, 1);
    for (const sh of SHOWS) {
      const s = loop[sh[0]] || (loop[sh[0]] = { i: -1, tot: 0, id: 0 });
      if (t >= s.tot) { const x = stap(sh, ++s.i); s.id = x[0]; s.tot = t + duur(sh, x[1]); }
      const c = kleurNu(s.id, t);
      gl.uniform1f(L('gt'), s.id ? 1 : 0); gl.uniform3f(L('gc'), c[0], c[1], c[2]);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (open && tegels['s_' + sh[0]]) { const x = tegels['s_' + sh[0]].getContext('2d'); x.clearRect(0, 0, 40, 40); x.drawImage(glc, -20, 8 - figTop); }
      if (venster && venster.isConnected) {
        const k = venster.querySelector('canvas[data-ghs="' + sh[0] + '"]');
        if (k) { const x = k.getContext('2d'); x.clearRect(0, 0, 40, 40); x.drawImage(glc, -20, 8 - figTop); }
        if (groot && sh[0] === gekozen) { const x = groot.getContext('2d'); x.clearRect(0, 0, W, H); x.drawImage(glc, 0, 0); }
      }
    }
  }
  const auraKleur = id => {   // kleur uit de client zelf, dus ook voor aura's die later bijkomen
    try { const k = echt(origAura, id)._style.stops.map(x => '#' + x[1].toString(16).padStart(6, '0')); return k.length > 1 ? 'linear-gradient(90deg,' + k.join(',') + ')' : k[0]; } catch (_) { return AURA_KLEUR[id] || '#888'; }
  };
  const AURA_KLEUR = { 1: '#fff', 2: '#ffc93c', 3: '#f0324b', 4: '#2ed573', 5: '#3d8bff', 6: '#ff4f9a', 7: '#bfeeff', 8: '#ff6b1f', 9: '#1ff', 10: 'linear-gradient(90deg,#f33,#fd3,#3e6,#36f,#b3f)' };
  function build() {
    const css = document.createElement('style');
    css.textContent = `
#__aur{position:fixed;top:70px;left:120px;width:392px;z-index:1000;font:12px -apple-system,"Segoe UI",system-ui,sans-serif;color:#eceefb;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden}
#__aur *{box-sizing:border-box}
#__aur .hd{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move;user-select:none;font-weight:600;font-size:13px}
#__aur .hd span{flex:1}#__aur .hd b{cursor:pointer;color:#82849a;font-size:16px;padding:0 6px}
#__aur .bd{padding:10px 12px;display:flex;flex-direction:column;gap:8px;max-height:calc(100vh - 150px);overflow:auto}
#__aur h4{margin:2px 0 0;font-size:12px;font-weight:600}#__aur h4 small{color:#82849a;font-weight:400;margin-left:6px}
#__aur .gr{display:grid;grid-template-columns:repeat(6,1fr);gap:5px}
#__aur .tg{position:relative;background:#2a2d3a;border:1px solid #2b2e3b;border-radius:8px;cursor:pointer;text-align:center;font-size:9px;line-height:1.15;color:#c4c6d6;padding-bottom:4px;overflow:hidden}
#__aur .tg canvas{display:block;width:100%;image-rendering:pixelated}
#__aur .tg.on{border-color:#A6B0FF;box-shadow:0 0 0 1px #A6B0FF;color:#fff}
#__aur .tg i{position:absolute;top:3px;right:3px;width:13px;height:13px;border-radius:4px;border:1px solid #6a6d82;background:#12131A;font:10px/11px system-ui;color:#12131A}
#__aur .tg i.on{background:#A6B0FF;border-color:#A6B0FF}
#__aur .rw{display:flex;align-items:center;gap:8px}#__aur .rw label{width:62px;color:#a2a4b8;font-size:11px}
#__aur .rw input[type=range]{flex:1}#__aur .rw em{width:52px;text-align:right;font:11px monospace;color:#c4c6d6}
#__aur .sg{display:flex;gap:4px;flex:1;flex-wrap:wrap}
#__aur .bt{flex:1;text-align:center;background:#1c1e2a;color:#b4b6c8;border:1px solid #2b2e3b;border-radius:8px;padding:6px 4px;cursor:pointer;user-select:none;font-size:11px}
#__aur .bt.on{background:rgba(166,176,255,.16);color:#c9cfff;border-color:#A6B0FF}
#__aur .go{background:#2f7d32;color:#fff;border-color:#3c9a40;font-weight:600}#__aur .st{background:#a3262e;color:#fff;border-color:#c4343d;font-weight:600}
#__aur .ch{display:flex;align-items:center;gap:5px;background:#1c1e2a;border:1px solid #2b2e3b;border-radius:8px;padding:4px 7px;font-size:11px;cursor:pointer}
#__aur .ch u{width:10px;height:10px;border-radius:50%}#__aur .ch.on{border-color:#A6B0FF}#__aur .ch.nee{opacity:.35;cursor:default}
#__aur s{text-decoration:none;background:#e5484d;color:#fff;border-radius:4px;font-size:8px;padding:1px 4px}#__aur .tg s{position:absolute;top:3px;left:3px}
#__aur .nt{color:#82849a;font-size:10px;line-height:1.4}#__aur hr{border:0;border-top:1px solid #2b2e3b;margin:4px 0;width:100%}`;
    document.head.appendChild(css);
    panel = document.createElement('div'); panel.id = '__aur'; panel.style.display = 'none';
    panel.innerHTML = `<div class="hd"><span>Aura Effecten</span><b data-a="dicht">&times;</b></div><div class="bd">
<h4>Aura-shows<small>iedereen ziet dit</small></h4>
<div class="gr">${SHOWS.map(x => `<div class="tg" data-show="${x[0]}"><canvas width="40" height="40"></canvas>${x[1]}</div>`).join('')}</div>
<div class="rw"><label>Snelheid</label><input type="range" data-k="stempo" min="0.3" max="2.5" step="0.05"><em data-v="stempo"></em></div>
<div id="__aur_d"></div><div class="bt" data-a="srv"></div><div class="sg" id="__aur_l"></div><div class="nt" id="__aur_n"></div>
<hr><h4>Eigen effecten<small>alleen jij ziet dit</small></h4>
<div class="gr">${FX.map(f => `<div class="tg" data-fx="${f[0]}"><canvas width="${W}" height="${H}"></canvas>${f[1]}<i data-vink="${f[0]}" title="Meedoen met snel wisselen">&#10003;</i>${nieuwFx(f[0]) ? '<s>nieuw</s>' : ''}</div>`).join('')}</div>
<div class="rw"><label>Kleur</label><input type="color" data-k="kleur"><span class="nt" style="flex:1">voor Neon, Aan/uit en Puls-ringen</span></div>
<div class="rw"><label>Tempo</label><input type="range" data-k="tempo" min="0.25" max="2.5" step="0.05"><em data-v="tempo"></em></div>
<div class="rw"><label>Op wie</label><div class="sg"><span class="bt" data-wie="ik">Mezelf</span><span class="bt" data-wie="alle">Iedereen in de kamer</span></div></div>
<div class="rw"><label>Wisselen</label><span class="bt" data-a="wissel" style="flex:0 0 62px"></span><input type="range" data-k="wms" min="${MIN_MS}" max="3000" step="1"><em data-v="wms"></em></div>
<div class="bt" data-a="aan"></div>
</div>`;
    document.body.appendChild(panel);
    panel.querySelector('#__aur_d').appendChild(delayVeld());
    panel.querySelectorAll('[data-fx]').forEach(t => { tegels[t.dataset.fx] = t.querySelector('canvas'); });
    panel.querySelectorAll('[data-show]').forEach(t => { tegels['s_' + t.dataset.show] = t.querySelector('canvas'); });
    panel.querySelectorAll('[data-k]').forEach(i => {
      i.value = st[i.dataset.k];
      i.oninput = () => { st[i.dataset.k] = i.type === 'range' ? +i.value : i.value; save(); render(); };
    });
    panel.addEventListener('click', e => {
      const v = e.target.closest('[data-vink]'), t = e.target.closest('[data-fx],[data-wie],[data-show],[data-au],[data-a]');
      const flip = (l, x) => l.includes(x) ? l.filter(y => y !== x) : l.concat(x);
      if (v) { st.lijst = flip(st.lijst.length ? st.lijst : FX.map(f => f[0]), v.dataset.vink); save(); render(); return; }
      if (!t) return;
      const d = t.dataset;
      if (d.fx) { st.fx = d.fx; st.wissel = false; setAan(true); return; }
      if (d.wie) { st.wie = d.wie; apply(); }
      if (d.show) { if (srv && st.show === d.show) srvStop(); else { st.show = d.show; srvStart(); } save(); render(); return; }
      if (d.au && bezit && bezit.has(+d.au)) st.suit = flip(st.suit, +d.au);
      if (d.a === 'dicht') panel.style.display = 'none';
      if (d.a === 'aan') return setAan(!st.aan);
      if (d.a === 'wissel') { st.wissel = !st.wissel; if (st.wissel) st.aan = true; return setAan(st.aan); }
      if (d.a === 'srv') srv ? srvStop() : srvStart();
      save(); render();
    });
    let drag = null;
    $('.hd').addEventListener('mousedown', e => { if (e.target.closest('[data-a]')) return; const b = panel.getBoundingClientRect(); drag = [e.clientX - b.left, e.clientY - b.top]; e.preventDefault(); });
    document.addEventListener('mousemove', e => { if (drag) { panel.style.left = (e.clientX - drag[0]) + 'px'; panel.style.top = (e.clientY - drag[1]) + 'px'; } });
    document.addEventListener('mouseup', () => { drag = null; });
    // openen gebeurt via style.display (showPanelById): dan pas lijst, avatar en voorbeelden starten
    let open = false;
    new MutationObserver(() => {
      const nu = panel.style.display !== 'none';
      if (nu && !open) { if (!srv) vraag(); if (glInit()) { laadFiguur(); if (!raf) raf = requestAnimationFrame(teken); } }
      if (!nu && open) { panel.querySelectorAll('.tg s').forEach(x => x.remove()); allesGezien(); }
      open = nu;
    }).observe(panel, { attributes: true, attributeFilter: ['style'] });
    render();
  }
  function render() {
    toonDelay();
    markeer();
    if (!panel) return;
    const knop = (a, aan, txtAan, txtUit) => { const b = $('[data-a="' + a + '"]'); b.textContent = aan ? txtAan : txtUit; b.className = 'bt ' + (aan ? 'st' : 'go'); };
    panel.querySelectorAll('[data-fx]').forEach(t => t.classList.toggle('on', st.aan && t.dataset.fx === st.fx));
    panel.querySelectorAll('[data-vink]').forEach(t => t.classList.toggle('on', !st.lijst.length || st.lijst.includes(t.dataset.vink)));
    panel.querySelectorAll('[data-wie]').forEach(t => t.classList.toggle('on', t.dataset.wie === st.wie));
    panel.querySelectorAll('[data-show]').forEach(t => { const sh = showVan(t.dataset.show), g = mist(sh); t.classList.toggle('on', t.dataset.show === st.show); t.style.opacity = kan(sh) ? 1 : .5; t.title = g.length ? 'Je mist: ' + g.map(naamVan).join(', ') : sh[1]; });
    $('[data-v="tempo"]').textContent = st.tempo.toFixed(2) + 'x';
    $('[data-v="wms"]').textContent = st.wms + ' ms'; $('[data-v="stempo"]').textContent = st.stempo.toFixed(2) + 'x';
    const w = $('[data-a="wissel"]'); w.textContent = st.wissel ? 'Aan' : 'Uit'; w.classList.toggle('on', st.wissel);
    knop('aan', st.aan, 'Effect uitzetten', 'Effect aanzetten (' + byId(st.fx)[1] + ')');
    knop('srv', !!srv, 'Stop show (' + showVan(st.show)[1] + ')', 'Start show (' + showVan(st.show)[1] + ')');
    const esc = s => String(s).replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');
    const html = alle.map(a => `<span class="ch ${a.heb ? (st.suit.includes(a.id) ? '' : 'on') : 'nee'}" data-au="${a.id}" title="${a.heb ? 'Klik: wel/niet meedoen' : 'Nog niet gekocht'}"><u style="background:${auraKleur(a.id)}"></u>${esc(a.naam)}${nieuwAura(a) ? '<s>nieuw</s>' : ''}</span>`).join('');
    const l = $('#__aur_l'); if (l.innerHTML !== html) l.innerHTML = html;
    const k = alle.filter(a => a.heb).length;
    $('#__aur_n').textContent = !bezit ? 'Aura-lijst laden...' : !k ? 'Je hebt nog geen aura. Koop er een in het personaliseer-venster; daarna werkt dit.' :
      mist(showVan(st.show)).length ? 'Voor ' + showVan(st.show)[1] + ' mis je: ' + mist(showVan(st.show)).map(naamVan).join(', ') + '.' :
      srv ? 'Gestuurd: ' + gestuurd + ', bevestigd door de server: ' + terugmeld + '. Blijft dat ver achter, zet de snelheid lager.' :
      'Je hebt ' + k + ' van ' + alle.length + ' aura\u2019s. Niet-gekochte worden nooit verstuurd. Bij Stop komt je oude aura terug.';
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
    if (!st.gezienFx) { st.gezienFx = FX.map(f => f[0]); save(); }
    build();
    elke(300, inVenster);
    elke(1000, () => { if (srv) render(); });
    // na laden: haak zetten zodra er een avatar in beeld is, daarna regelt updateAura nieuwe kamers zelf
    let klaar = false;
    elke(1000, () => { if (!klaar && patch()) { klaar = true; setTimeout(vraag, 3000); if (st.aan) { apply(); wisselTik(); } } });
  }
  window.__ghk_aura = { kleur: auraKleur, st, FX, SHOWS, set: setAan, kies(id) { st.fx = byId(id)[0]; st.wissel = false; setAan(true); }, start: srvStart, stop: srvStop, get lijst() { return alle; }, get wisselt() { return !!srv; } };
  hook();
})();

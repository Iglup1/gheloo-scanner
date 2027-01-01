// verborgen_data.js — "Verborgen Gamedata" paneel. Toont content die wel in de
// client-gamedata zit maar niet (of beperkt) in de UI: avatar-effecten, chatbubbel-
// stijlen, camera-filters, huisdier-emotes, verborgen kleuren en kledingstukken.
// Bron: images.leet.city/leet-asset-bundles/gamedata + config/ui-config.json (19-12-2026).
// Puur tonen/opzoeken; verandert niets aan de server. Open via Gheloo Settings.
(function () {
  if (window.__ghk_uit && window.__ghk_uit('verborgendata')) return; // hidden in the menu = off
  'use strict';
  if (document.getElementById('__vgd')) return;
  let VDATA = null, CONFIG = [], FXNAMES = {}; // from the site, when the window opens: core/data.js, list "verborgen"
  function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

  // Verborgen UI-config / feature-flags + limieten (config/ui-config.json, 19-12-2026).
  // Features die de client kent maar de server uit/aan heeft gezet, en verborgen limieten.

  // Effect-namen (leet_texts fx_<id>_name/_desc). Verrijkt de Effecten-tab.

  // Really hidden = refused for a normal player. Measured 2026-11-16 on all 460 effects
  // (tools/wired-lab/leer/EFFECTEN.md): these 26 turn into effect 10, the other 434 just work
  // with :enable <id>, so those are only listed when fxAll is on.
  const FX_BLOCKED = new Set([13,102,108,163,178,187,502,503,555,556,557,558,559,560,700,701,702,703,704,705,706,707,900,901,902,903]);
  let fxAll = false;

  let tab = 'effects', q = '';
  const tabsOf = function() { return [
    { key:'effects',  label:'Effecten',   n:FX_BLOCKED.size },
    { key:'chat',     label:'Chatstijlen',n:VDATA.chatStyles.length },
    { key:'filters',  label:'Filters',    n:VDATA.camFilters.length },
    { key:'pet',      label:'Huisdier',   n:VDATA.petCmd.length },
    { key:'colors',   label:'Kleuren',    n:VDATA.hiddenColors.length },
    { key:'clothing', label:'Kleding',    n:VDATA.hiddenSets.length },
    { key:'furni',    label:'Furni',     n:VDATA.hiddenFurni.length },
    { key:'badges',   label:'Badges',    n:VDATA.badges.length },
    { key:'config',   label:'Config',    n:CONFIG.length },
  ]; };

  function rankTxt(r){return r>=8?'admin':r>=5?'staff':r>=2?'VIP':'iedereen';}

  function rows() {
    const t = q.trim().toLowerCase();
    if (tab === 'effects') return ['<div class="__vgd_row"><span class="__vgd_nm">Ook effecten die iedereen kan gebruiken</span><span class="__vgd_go" data-fxall="1">'+(fxAll?'verberg':'toon')+'</span></div>'].concat(VDATA.effects.filter(function(e){var fn=FXNAMES[e.id];if(!fxAll&&!FX_BLOCKED.has(e.id))return false;return !t||(e.lib+' '+e.id+' '+(fn?((fn.name||'')+' '+(fn.desc||'')):'')).toLowerCase().includes(t);})
      .map(function(e){var fn=FXNAMES[e.id];var title=fn&&fn.name?fn.name:e.lib;var sub=fn&&fn.name?(e.lib+(fn.desc?' \u2014 '+fn.desc:'')):(fn&&fn.desc?fn.desc:'');return '<div class="__vgd_row"><span class="__vgd_id">'+e.id+'</span><span class="__vgd_nm">'+esc(title)+(sub?'<br><span style="font-size:9px;color:#5c5e6b">'+esc(sub)+'</span>':'')+'</span>'+
        (FX_BLOCKED.has(e.id)?'<span class="__vgd_tag r2">geblokkeerd</span>':'<span class="__vgd_tag r0">:enable '+e.id+'</span>')+
        '<span class="__vgd_go" data-fx="'+e.id+'">toon op mij</span></div>';}));
    if (tab === 'chat') return VDATA.chatStyles.filter(s=>!t||(''+s.id).includes(t)).sort((a,b)=>a.id-b.id)
      .map(s=>'<div class="__vgd_row"><span class="__vgd_id">'+s.id+'</span><span class="__vgd_nm">bubbelstijl '+s.id+'</span>'+
        '<span class="__vgd_tag '+(s.rank>=5?'r2':s.hc||s.amb?'r1':'r0')+'">'+(s.amb?'ambassadeur':s.hc?'HC':rankTxt(s.rank))+'</span>'+
        '<span class="__vgd_go" data-chat="'+s.id+'">toon op mij</span></div>');
    if (tab === 'filters') return VDATA.camFilters.filter(f=>!t||f.name.toLowerCase().includes(t))
      .map(f=>'<div class="__vgd_row"><span class="__vgd_id">L'+f.minLevel+'</span><span class="__vgd_nm">'+esc(f.name)+'</span></div>');
    if (tab === 'pet') return VDATA.petCmd.filter(p=>!t||p.name.toLowerCase().includes(t))
      .map(p=>'<div class="__vgd_row"><span class="__vgd_id">'+p.id+'</span><span class="__vgd_nm">'+esc(p.name)+'</span></div>');
    if (tab === 'colors') return VDATA.hiddenColors.filter(c=>!t||(c.hex+' '+c.id).toLowerCase().includes(t))
      .map(c=>'<div class="__vgd_sw" title="klik = op mij tonen (haar/huid/shirt) &middot; hex '+c.hex+' / id '+c.id+(c.club?' / HC':'')+'" data-pal="'+c.pal+'" data-cid="'+c.id+'" data-copy="'+c.hex+'"><span style="background:#'+esc(c.hex)+'"></span><b>'+esc(c.hex)+'</b><i>'+c.id+'</i></div>');
    if (tab === 'clothing') return VDATA.hiddenSets.filter(s=>!t||(s.part+s.id+s.name).toLowerCase().includes(t))
      .map(s=>'<div class="__vgd_row"><span class="__vgd_id">'+esc(s.part)+'</span><span class="__vgd_nm">'+esc(s.part)+'-'+s.id+(s.name?' ('+esc(s.name)+')':'')+'</span>'+(s.club?'<span class="__vgd_tag r1">HC</span>':'')+'</div>');
    if (tab === 'badges') return VDATA.badges.filter(x=>!t||(x.c+' '+x.n).toLowerCase().includes(t)).slice(0,600)
      .map(x=>'<div class="__vgd_badge" data-copy="'+esc(x.c)+'" title="'+esc(x.c)+'"><img loading="lazy" onerror="this.style.visibility=\'hidden\'" src="https://images.leet.city/c_images/album1584/'+encodeURIComponent(x.c)+'.gif"><b>'+esc(x.n||x.c)+'</b><i>'+esc(x.c)+'</i></div>');
    if (tab === 'furni') return VDATA.hiddenFurni.filter(x=>!t||(x.cls+' '+x.name).toLowerCase().includes(t))
      .map(x=>'<div class="__vgd_row"><span class="__vgd_id">'+(x.bt?'BT':'&middot;')+'</span><span class="__vgd_nm">'+esc(x.name||x.cls)+'<br><span style=\"font-size:9px;color:#5c5e6b\">'+esc(x.cls)+'</span></span></div>');
    if (tab === 'config') return CONFIG.filter(c=>!t||(c.k+' '+c.d).toLowerCase().includes(t))
      .map(c=>{var val=c.t==='bool'?(c.v?'AAN':'UIT'):c.v;var cls=c.t==='bool'?(c.v?'r0':'r2'):'r1';return '<div class="__vgd_row"><span class="__vgd_id">'+(c.t==='bool'?'flag':'#')+'</span><span class="__vgd_nm">'+esc(c.d)+'<br><span style="font-size:9px;color:#5c5e6b">'+esc(c.k)+'</span></span><span class="__vgd_tag '+cls+'">'+esc(val)+'</span></div>';});
    return [];
  }

  function render() {
    const list = document.getElementById('__vgd_list'); if (!list || !VDATA) return;
    const r = rows();
    const tot = tab==='badges' ? VDATA.badges.length : (tab==='colors'?VDATA.hiddenColors.length:null);
    document.getElementById('__vgd_count').textContent = (tot && r.length>=600 && !q.trim()) ? ('600 van ' + tot + ' \u2014 zoek om meer te zien') : r.length - (tab === 'effects' ? 1 : 0); // minus the switch row
    list.className = tab === 'colors' ? '__vgd_grid' : tab === 'badges' ? '__vgd_bgrid' : '';
    list.innerHTML = r.length ? r.join('') : '<div class="__vgd_empty">Niets gevonden</div>';
  }

  function build() {
    const css = document.createElement('style');
    css.textContent = [
      '#__vgd{position:fixed;top:60px;left:80px;width:560px;z-index:1000;font-family:-apple-system,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__vgd *{box-sizing:border-box}',
      '.__vgd_card{display:flex;flex-direction:column;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}',
      '.__vgd_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move;user-select:none}',
      '.__vgd_eye{font:700 9px/1 monospace;letter-spacing:1.5px;color:#ff5c66;text-transform:uppercase}',
      '.__vgd_title{font:600 13px system-ui;flex:1}',
      '.__vgd_close{cursor:pointer;color:#5c5e6b;font-size:16px;padding:2px 6px}.__vgd_close:hover{color:#eceefb}',
      '.__vgd_tabs{display:flex;flex-wrap:wrap;gap:4px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.06)}',
      '.__vgd_tab{background:#1c1e2a;color:#82849a;border:1px solid #23252f;border-radius:8px;font-size:10px;padding:4px 9px;cursor:pointer}',
      '.__vgd_tab:hover{color:#eceefb}.__vgd_tab.on{background:rgba(255,92,102,0.16);color:#ff8f96;border-color:#ff5c66}',
      '.__vgd_tab b{color:#5c5e6b;font-weight:400;margin-left:3px}',
      '.__vgd_search{margin:8px 10px;background:#0A0B10;border:1px solid #23252f;border-radius:8px;color:#eceefb;padding:5px 9px;font:11px monospace;outline:none}',
      '.__vgd_search:focus{border-color:#ff5c66}',
      '#__vgd_list{height:400px;overflow:auto;padding:4px}',
      '.__vgd_grid{height:400px;overflow:auto;padding:6px;display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:5px}',
      '.__vgd_row{display:flex;align-items:center;gap:8px;padding:5px 8px;border-bottom:1px solid rgba(255,255,255,0.04)}',
      '.__vgd_row:hover{background:rgba(255,255,255,0.04)}',
      '.__vgd_id{font:10px monospace;color:#5c5e6b;min-width:40px;text-align:right}',
      '.__vgd_nm{flex:1;font-size:12px}',
      '.__vgd_tag{font:700 8px monospace;padding:2px 5px;border-radius:4px}',
      '.__vgd_tag.r0{color:#2ecc71;background:rgba(46,204,113,.12)}',
      '.__vgd_tag.r1{color:#f5b041;background:rgba(245,176,65,.14)}',
      '.__vgd_tag.r2{color:#ff5c66;background:rgba(224,48,58,.16)}',
      '.__vgd_go{font:700 9px monospace;color:#A6B0FF;background:rgba(166,176,255,.12);border:1px solid rgba(166,176,255,.3);border-radius:8px;padding:2px 7px;cursor:pointer}',
      '.__vgd_go:hover{background:rgba(166,176,255,.25)}',
      '.__vgd_sw{display:flex;flex-direction:column;align-items:center;gap:2px;cursor:copy;padding:4px;border-radius:7px;background:rgba(255,255,255,.03)}',
      '.__vgd_sw:hover{background:rgba(255,255,255,.08)}',
      '.__vgd_sw span{width:100%;height:30px;border-radius:5px;border:1px solid rgba(255,255,255,.1)}',
      '.__vgd_sw b{font:10px monospace;color:#c4c6d6}.__vgd_sw i{font:9px monospace;color:#5c5e6b;font-style:normal}',
      '.__vgd_bgrid{height:400px;overflow:auto;padding:6px;display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:5px}',
      '.__vgd_badge{display:flex;flex-direction:column;align-items:center;gap:2px;cursor:copy;padding:6px 4px;border-radius:7px;background:rgba(255,255,255,.03);text-align:center}',
      '.__vgd_badge:hover{background:rgba(255,255,255,.08)}',
      '.__vgd_badge img{width:40px;height:40px;object-fit:contain;image-rendering:pixelated}',
      '.__vgd_badge b{font:9px system-ui;color:#c4c6d6;line-height:1.2}.__vgd_badge i{font:8px monospace;color:#5c5e6b;font-style:normal}',
      '.__vgd_empty{padding:30px;text-align:center;color:#5c5e6b}',
      '.__vgd_note{font-size:10px;color:#5c5e6b;padding:6px 12px;border-top:1px solid rgba(255,255,255,0.06);line-height:1.5}',
    ].join('');
    document.head.appendChild(css);

    const panel = document.createElement('div');
    panel.id = '__vgd';
    panel.style.display = 'none'; // opened from the menu only
    panel.innerHTML =
      '<div class="__vgd_card">' +
      '<div class="__vgd_hdr" id="__vgd_drag"><span class="__vgd_eye">verborgen</span><span class="__vgd_title">Verborgen Gamedata</span>' +
      '<span class="__vgd_count" id="__vgd_count" style="font:10px monospace;color:#5c5e6b"></span><span class="__vgd_close" id="__vgd_x">&times;</span></div>' +
      '<div class="__vgd_tabs" id="__vgd_tabs"></div>' +
      '<input class="__vgd_search" id="__vgd_q" placeholder="Zoeken..." spellcheck="false"/>' +
      '<div id="__vgd_list"></div>' +
      '<div class="__vgd_note">Content uit de client-gamedata die de UI niet (volledig) toont. "toon op mij" laat het effect alleen in jouw scherm zien (via Lokaal toepassen); niemand anders ziet het en de server weet van niets. Klik een kleur = hex kopi&euml;ren.</div>' +
      '</div>';
    document.body.appendChild(panel);

    panel.querySelector('#__vgd_x').onclick = () => { panel.style.display = 'none'; };
    panel.querySelector('#__vgd_tabs').addEventListener('click', e => {
      const t = e.target.closest('[data-tab]'); if (!t) return;
      tab = t.getAttribute('data-tab'); q = ''; panel.querySelector('#__vgd_q').value = '';
      panel.querySelectorAll('.__vgd_tab').forEach(x=>x.classList.toggle('on', x.getAttribute('data-tab')===tab));
      render();
    });
    const qi = panel.querySelector('#__vgd_q');
    qi.addEventListener('input', () => { q = qi.value; render(); });
    qi.addEventListener('keydown', e => e.stopPropagation());
    panel.querySelector('#__vgd_list').addEventListener('click', e => {
      const sw = e.target.closest('.__vgd_sw, .__vgd_badge');
      if (sw) {
        if (sw.classList.contains('__vgd_sw') && sw.hasAttribute('data-pal')) { showColor(+sw.getAttribute('data-pal'), +sw.getAttribute('data-cid'), sw.getAttribute('data-copy')); sw.style.outline='2px solid #3ddc84'; setTimeout(()=>sw.style.outline='',600); return; }
        const h = sw.getAttribute('data-copy'); try { navigator.clipboard.writeText(h); } catch(_){} sw.style.outline='2px solid #3ddc84'; setTimeout(()=>sw.style.outline='',600); return;
      }
      if (e.target.closest('[data-fxall]')) { fxAll = !fxAll; render(); return; }
      const fx = e.target.closest('[data-fx]');
      if (fx) { showEffect(+fx.getAttribute('data-fx')); return; }
      const ch = e.target.closest('[data-chat]');
      if (ch) showChat(+ch.getAttribute('data-chat'));
    });
    // dragging
    let dx=0,dy=0,drag=false;
    panel.querySelector('#__vgd_drag').addEventListener('mousedown', e => { drag=true; const r=panel.getBoundingClientRect(); dx=e.clientX-r.left; dy=e.clientY-r.top; e.preventDefault(); });
    document.addEventListener('mousemove', e => { if(!drag)return; panel.style.left=(e.clientX-dx)+'px'; panel.style.top=(e.clientY-dy)+'px'; panel.style.right='auto'; });
    document.addEventListener('mouseup', () => drag=false);
    window.__ghk_data.panel(panel, 'verborgen', d => {
      VDATA = d.v; CONFIG = d.config; FXNAMES = d.fx;
      panel.querySelector('#__vgd_tabs').innerHTML = tabsOf().map(t=>'<span class="__vgd_tab'+(t.key===tab?' on':'')+'" data-tab="'+t.key+'">'+t.label+'<b>'+t.n+'</b></span>').join('');
      render();
    });
  }

  // laat een effect alleen lokaal op je eigen avatar zien (via lokaal.js's fake IN)
  function showEffect(id) {
    const L = window.__ghk_lokaal;
    if (!L || !L.me || L.me.index == null) { toast('Ga eerst een kamer in (en zet Lokaal toepassen aan).'); return; }
    try { window.sendPacket('IN', 1167, '{i:' + L.me.index + '}{i:' + id + '}{i:0}'); toast('Effect ' + id + ' lokaal getoond.'); }
    catch (e) { toast('Lukt niet: ' + e.message); }
  }
  // toon een chatbubbel in een (verborgen) stijl, alleen lokaal
  function showChat(styleId) {
    const L = window.__ghk_lokaal;
    if (!L || !L.me || L.me.index == null) { toast('Ga eerst een kamer in (en zet Lokaal toepassen aan).'); return; }
    const txt = 'bubbelstijl ' + styleId;
    try { window.sendPacket('IN', 1446, '{i:' + L.me.index + '}{s:"' + txt + '"}{i:0}{i:' + styleId + '}{i:0}{i:' + txt.length + '}'); toast('Stijl ' + styleId + ' lokaal getoond.'); }
    catch (e) { toast('Lukt niet: ' + e.message); }
  }
  // zet een verborgen kleur lokaal op je avatar: pal 1=huid(hd) 2=haar(hr) 3=shirt(ch)
  function showColor(pal, cid, hex) {
    const L = window.__ghk_lokaal;
    if (!L || !L.me || L.me.index == null || !L.me.figure) { toast('Ga eerst een kamer in (Lokaal toepassen aan).'); return; }
    const part = pal === 1 ? 'hd' : pal === 2 ? 'hr' : 'ch';
    const parts = L.me.figure.split('.');
    let done = false;
    for (let i = 0; i < parts.length; i++) {
      const seg = parts[i].split('-');
      if (seg[0] === part && seg.length >= 2) { seg[2] = String(cid); parts[i] = seg.slice(0, 3).join('-'); done = true; break; }
    }
    if (!done) { toast('Je draagt geen ' + part + ' om de kleur op te zetten.'); return; }
    const fig = parts.join('.');
    try {
      window.sendPacket('IN', 3920, '{i:' + L.me.index + '}{s:"' + fig + '"}{s:"' + (L.me.gender || 'M') + '"}{s:"' + (L.me.motto || '') + '"}{i:' + (L.me.score || 0) + '}{i:' + (L.me.frame || 0) + '}');
      window.sendPacket('IN', 2429, '{s:"' + fig + '"}{s:"' + (L.me.gender || 'M') + '"}');
      toast('Kleur #' + hex + ' op je ' + (part === 'hd' ? 'huid' : part === 'hr' ? 'haar' : 'shirt') + ' (lokaal).');
    } catch (e) { toast('Lukt niet: ' + e.message); }
  }
  function toast(msg) {
    const n = document.getElementById('__vgd_count'); if (!n) return;
    const old = n.textContent; n.textContent = msg; n.style.color = '#3ddc84';
    setTimeout(() => { n.textContent = old; n.style.color = '#5c5e6b'; }, 2500);
  }

  window.__ghk_ready(build); // runs at document_start: no body yet
  window.__ghk_vdata = { open() { const p = document.getElementById('__vgd'); if (p) { p.style.display=''; if (window.__ghk_bringToFront) window.__ghk_bringToFront(p); } }, get data() { return VDATA; } };
})();

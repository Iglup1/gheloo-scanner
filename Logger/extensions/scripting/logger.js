(function() {
  function esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

  // Heuristic fallback decoder — used when no structured parser exists.
  // Decodes strings as Latin-1 (matching G-Earth's byte-by-byte display).
  // Type tags match G-Earth notation: {s:""} {i:} {b:} {x:hex}
  function decodePayload(buf) {
    if (!buf || buf.byteLength <= 6) return [];
    const payload = buf.slice(6);
    const bytes = new Uint8Array(payload);
    const view  = new DataView(payload);
    const parts = [];
    let i = 0;
    while (i < bytes.length) {
      const rem = bytes.length - i;
      if (rem >= 2) {
        const slen = view.getUint16(i);
        if (slen > 0 && slen <= rem - 2 && slen <= 4096) {
          // Reject only if first 8 bytes contain null/SOH (control codes < 9)
          let ok = true;
          for (let j = 0; j < Math.min(slen, 8); j++) {
            if (bytes[i + 2 + j] < 9) { ok = false; break; }
          }
          if (ok) {
            // Latin-1 decode to match G-Earth's byte-by-byte string display
            let str = '';
            for (let j = 0; j < slen; j++) str += String.fromCharCode(bytes[i + 2 + j]);
            parts.push({ t:'s', v:str }); i += 2 + slen; continue;
          }
        }
        // When exactly 2 bytes remain and string fails: prefer uint16 over bool+orphaned-hex,
        // unless both bytes are 0/1 (could genuinely be two consecutive bools).
        if (rem === 2 && (bytes[i] > 1 || bytes[i + 1] > 1)) {
          parts.push({ t:'u', v:view.getUint16(i) }); i += 2; continue;
        }
      }
      if (rem >= 4) {
        const n = view.getInt32(i);
        if (n >= -1e6) { parts.push({ t:'i', v:n }); i += 4; continue; }
      }
      if (bytes[i] === 0 || bytes[i] === 1) { parts.push({ t:'b', v:!!bytes[i] }); i++; continue; }
      parts.push({ t:'x', v:bytes[i] }); i++;
    }
    return parts;
  }

  // Exposed so other scripts (e.g. the :steal command in ws.js, for packets with no
  // registered parser and inconsistent/optional per-entry fields like HabboSearchResult)
  // can reuse the exact same heuristic decode the logger displays, instead of guessing.
  window.__hbl_decode = decodePayload;
  if (window.__ghk_uit && window.__ghk_uit('pktlogger')) return; // hidden in the menu = off (others use the decoder above)

  // Best decode first: the client's own layout (core/packet-db.js) if it accounts for every
  // byte, then our hand-written parsers, then the client layout plus guessed leftovers,
  // then pure guessing.
  function getDecodeTokens(p) {
    const auto = window.parsePacket ? window.parsePacket(p) : null;
    if (auto && !auto.rest) return auto.tokens;
    if (p.raw && p.name && window.decodeWithParser) {
      const t = window.decodeWithParser(p.name, p.direction, p.raw);
      if (t) return t;
    }
    if (auto) return auto.tokens.concat(decodePayload(p.raw.slice(auto.read)));
    return decodePayload(p.raw);
  }

  function tokenToHtml(pt) {
    const colors = { s:'#2ecc71', i:'#5b9cf6', u:'#5b9cf6', l:'#5b9cf6', b:'#f1c40f', x:'#82849a' };
    const c = colors[pt.t] || '#82849a';
    if (pt.t === 's') return '<span style="color:' + c + '">{s:"' + esc(pt.v) + '"}</span>';
    if (pt.t === 'i') return '<span style="color:' + c + '">{i:' + pt.v + '}</span>';
    if (pt.t === 'u') return '<span style="color:' + c + '">{u:' + pt.v + '}</span>';
    if (pt.t === 'l') return '<span style="color:' + c + '">{l:' + String(pt.v) + '}</span>';
    if (pt.t === 'b') return '<span style="color:' + c + '">{b:' + pt.v + '}</span>';
    return '<span style="color:#444">{x:' + pt.v.toString(16).padStart(2,'0') + '}</span>';
  }

  function tokenToPlain(pt) {
    if (pt.t === 's') return '{s:"' + pt.v.replace(/\\/g,'\\\\').replace(/"/g,'\\"') + '"}';
    if (pt.t === 'i') return '{i:' + pt.v + '}';
    if (pt.t === 'u') return '{u:' + pt.v + '}';
    if (pt.t === 'l') return '{l:' + String(pt.v) + '}';
    if (pt.t === 'b') return '{b:' + pt.v + '}';
    return '{x:' + pt.v.toString(16).padStart(2,'0') + '}';
  }



  function buildMainUI() {
    const css = document.createElement('style');
    css.textContent = [
      '#__hbl{position:fixed;top:16px;left:16px;width:600px;z-index:1000;user-select:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:12px}',
      '#__hbl *{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}',
      '.__hbl_card{display:flex;flex-direction:column;background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}',
      '.__hbl_hdr{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__hbl_eyebrow{font:700 9px/1 monospace;letter-spacing:1.5px;color:#6C7CFF;text-transform:uppercase}',
      '.__hbl_title{font:600 13px system-ui;color:#eceefb;flex:1}',
      '.__hbl_close{cursor:pointer;color:#5c5e6b;font-size:16px;line-height:1;padding:2px 6px}',
      '.__hbl_close:hover{color:#eceefb}',
      '.__hbl_toolbar{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.06)}',
      '.__hbl_btn{background:#1c1e2a;color:#82849a;border:1px solid #23252f;border-radius:8px;font-size:9px;padding:4px 8px;cursor:pointer;min-width:44px;text-align:center}',
      '.__hbl_btn:hover{color:#eceefb}',
      '#__hbl_spam{outline:none;text-align:left}#__hbl_spam option{background:#12131A;color:#eceefb}',
      '.__hbl_extra{font-size:9px;color:#A6B0FF;flex-shrink:0;font-family:monospace}.__hbl_extra:empty{display:none}',
      '.__hbl_btn.on{background:rgba(108,124,255,0.16);color:#A6B0FF;border-color:#6C7CFF}',
      '#__hbl_zoek{flex:1;min-width:0;background:#0A0B10;color:#eceefb;border:1px solid #23252f;border-radius:8px;padding:4px 8px;font:inherit;font-size:10px;outline:none}#__hbl_zoek:focus{border-color:#6C7CFF}',
      '.__hbl_ouder{padding:6px 8px;text-align:center;font-size:10px;color:#A6B0FF;cursor:pointer}.__hbl_ouder:hover{background:rgba(255,255,255,0.04)}',
      '.__hbl_body{display:flex;height:360px;overflow:hidden}',
      '#__hbl_list{width:200px;flex-shrink:0;overflow:auto;border-right:1px solid rgba(255,255,255,0.06)}',
      '#__hbl_detail{flex:1;overflow:auto;background:#0A0B10}',
      '.__hbl_empty{padding:30px;text-align:center;font-size:11px;color:#5c5e6b}',
      '.__hbl_row{display:flex;align-items:center;gap:5px;padding:5px 8px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,0.04);border-left:2px solid transparent;box-sizing:border-box}',
      '.__hbl_row:hover{background:rgba(255,255,255,0.04)}',
      '.__hbl_row.sel{background:rgba(108,124,255,0.12)!important;border-left-color:#6C7CFF}',
      '.__hbl_dtag_in{color:#2ecc71!important}.__hbl_dtag_out{color:#5b9cf6!important}',
      '.__hbl_dsec{border-bottom:1px solid rgba(255,255,255,0.06);padding:8px 12px}',
      '.__hbl_dlbl{font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#5c5e6b;margin-bottom:6px;font-weight:700;display:flex;align-items:center;gap:6px}',
      '.__hbl_dtbl{border-collapse:collapse;width:100%;font-size:10px}',
      '.__hbl_dk{color:#5c5e6b;padding:2px 8px 2px 0;white-space:nowrap;vertical-align:top;min-width:70px;font-family:monospace}',
      '.__hbl_dv{color:#eceefb;font-family:monospace;word-break:break-all;padding:2px 0}',
      '.__hbl_fi{border-bottom:1px solid rgba(255,255,255,0.04)}',
      '.__hbl_fi_hdr{padding:5px 8px;cursor:pointer;font-size:10px;display:flex;align-items:center;gap:5px;color:#82849a}',
      '.__hbl_fi_hdr:hover{color:#eceefb}',
      '.__hbl_fi_hdr::before{content:"▶";font-size:7px;color:#5c5e6b;transition:transform 0.12s;flex-shrink:0}',
      '.__hbl_fi_hdr.open::before{transform:rotate(90deg)}',
      '.__hbl_fi_body{padding:4px 12px 8px;white-space:pre;font:9px/1.6 monospace;background:rgba(255,255,255,0.02);border-top:1px solid rgba(255,255,255,0.04);color:#82849a}',
      '.__hbl_copybtn{font-size:9px;background:none;border:1px solid #23252f;color:#82849a;border-radius:4px;padding:0 6px;cursor:pointer;margin-left:4px}',
      '.__hbl_copybtn:hover{color:#eceefb}',
      '.__hbl_copyval{cursor:pointer;border-radius:3px;padding:0 2px;margin:0 -2px}',
      '.__hbl_copyval:hover{background:rgba(255,255,255,0.08)}',
      '.__hbl_copyval.__hbl_copied{background:rgba(46,204,113,0.35)!important;color:#fff!important}',
    ].join('');
    document.head.appendChild(css);

    const panel = document.createElement('div');
    panel.id = '__hbl';
    panel.innerHTML =
      '<div class="__hbl_card">' +
        '<div class="__hbl_hdr" id="__hbl_hdr">' +
          '<span class="__hbl_eyebrow">Gheloo</span>' +
          '<span class="__hbl_title">Packet Logger</span>' +
          '<span class="__hbl_close" id="__hbl_hclose">&times;</span>' +
        '</div>' +
        '<div class="__hbl_toolbar">' +
          '<button id="__hbl_tin"  class="__hbl_btn">IN</button>' +
          '<button id="__hbl_tout" class="__hbl_btn">OUT</button>' +
          '<select id="__hbl_spam" class="__hbl_btn" title="Anti-spam: hoe vaak dezelfde soort een eigen regel krijgt\nLow: 10 keer per 5 seconden\nMedium: 3 keer per 5 seconden\nHigh: 1 keer per 10 seconden\nDe rest telt mee als +12 achter de laatste. In Geschiedenis staat alles">' +
            ['off', 'low', 'medium', 'high'].map(k => '<option value="' + k + '">Spam: ' + k + '</option>').join('') + '</select>' +
          '<input id="__hbl_zoek" placeholder="Zoek op naam of nummer">' +
          '<button id="__hbl_his"   class="__hbl_btn" title="Alles van het laatste halfuur, ook van voor Clear">Geschiedenis</button>' +
          '<button id="__hbl_exp"   class="__hbl_btn">Export</button>' +
          '<button id="__hbl_clr"   class="__hbl_btn">Clear</button>' +
        '</div>' +
        '<div class="__hbl_body">' +
          '<div id="__hbl_list"></div>' +
          '<div id="__hbl_detail"><div class="__hbl_empty">Click a packet</div></div>' +
        '</div>' +
      '</div>';

    document.body.appendChild(panel);
    panel.style.display = 'none';
    window.__hbl_mode = null;

    window.__ghk_makeDraggable(panel, panel.querySelector('#__hbl_hdr'), '__ghk_hbl_pos', e =>
      ['BUTTON', 'INPUT'].includes(e.target.tagName) || e.target.id === '__hbl_hclose');

    panel.querySelector('#__hbl_hclose').addEventListener('click', ()=>{ panel.style.display='none'; });

    const listEl   = panel.querySelector('#__hbl_list');
    const detailEl = panel.querySelector('#__hbl_detail');

    const TOGGLE_KEY = '__ghk_hbl_toggles';
    function loadToggles() {
      try { return JSON.parse(localStorage.getItem(TOGGLE_KEY) || '{}'); } catch (_) { return {}; }
    }
    function saveToggles() {
      try { localStorage.setItem(TOGGLE_KEY, JSON.stringify({ in: showIn, out: showOut, spam: spam })); } catch (_) {}
    }
    const _savedToggles = loadToggles();
    let showIn = !!_savedToggles.in, showOut = !!_savedToggles.out, selRow=null;
    let spam = ['low', 'medium', 'high'].includes(_savedToggles.spam) ? _savedToggles.spam : 'off';

    const tinBtn   = panel.querySelector('#__hbl_tin');
    const toutBtn  = panel.querySelector('#__hbl_tout');
    tinBtn.classList.toggle('on', showIn);
    toutBtn.classList.toggle('on', showOut);
    tinBtn.addEventListener('click', () => {
      showIn = !showIn;
      tinBtn.classList.toggle('on', showIn);
      saveToggles();
      redraw();
    });
    toutBtn.addEventListener('click', () => {
      showOut = !showOut;
      toutBtn.classList.toggle('on', showOut);
      saveToggles();
      redraw();
    });

    const spamEl = panel.querySelector('#__hbl_spam');
    spamEl.value = spam;
    spamEl.classList.toggle('on', spam !== 'off');
    spamEl.addEventListener('change', () => {
      spam = spamEl.value;
      spamEl.classList.toggle('on', spam !== 'off');
      spamEl.blur();
      _shown.clear();
      saveToggles();
    });

    const expBtn = panel.querySelector('#__hbl_exp');
    expBtn.addEventListener('click', () => {
      const wanted = past.filter((p, i) => inView(i) && matches(p));
      if (!wanted.length) return;
      const lines = wanted.map(function(p) {
        const t = new Date(p.timestamp);
        const ts = t.toTimeString().slice(0,8) + '.' + String(t.getMilliseconds()).padStart(3,'0');
        const dir = p.direction === 'IN' ? 'in' : 'out';
        const hdrTag = p.name ? '{' + dir + ':' + p.name + '}' : '{' + dir + ':#' + p.header + '}';
        return '[' + ts + '] ' + hdrTag + getDecodeTokens(p).map(tokenToPlain).join('');
      });
      const text = lines.join('\n');
      const filename = 'gheloo-packets-' + Date.now() + '.txt';

      // chrome.downloads isn't reachable from a content script here, and an <a download>
      // click from THIS page's own JS gets silently swallowed (same CSP-shaped problem
      // room-clone.js hit — see its comment). Opening a separate blob tab is the pattern
      // that actually works on this hotel page; wrapping it in a tiny page with a visible
      // Download button beats making the user know to hit Ctrl+S on a raw text view.
      const textBlobUrl = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
      const pageHtml =
        '<!doctype html><html><head><title>' + esc(filename) + '</title><meta charset="utf-8"><style>' +
        'body{background:#12131A;color:#eceefb;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;margin:0;padding:24px;display:flex;flex-direction:column;align-items:center;gap:16px}' +
        'a.dl{background:#A6B0FF;color:#0A0B10;font-weight:700;padding:10px 22px;border-radius:8px;text-decoration:none;font-size:14px}' +
        'a.dl:hover{filter:brightness(1.08)}' +
        'pre{width:90%;max-height:70vh;overflow:auto;background:#0A0B10;border:1px solid #23252f;border-radius:8px;padding:12px;font-size:11px;white-space:pre-wrap;word-break:break-all;margin:0}' +
        '</style></head><body>' +
        '<a class="dl" href="' + textBlobUrl + '" download="' + esc(filename) + '">&#8681; Download ' + esc(filename) + '</a>' +
        '<pre>' + esc(text) + '</pre>' +
        '</body></html>';
      const pageUrl = URL.createObjectURL(new Blob([pageHtml], { type: 'text/html' }));
      const win = window.open(pageUrl, '_blank');
      if (!win) { URL.revokeObjectURL(pageUrl); URL.revokeObjectURL(textBlobUrl); return; }
      setTimeout(() => { URL.revokeObjectURL(pageUrl); URL.revokeObjectURL(textBlobUrl); }, 60000);
    });

    panel.querySelector('#__hbl_clr').addEventListener('click', () => {
      detailEl.innerHTML = '<div class="__hbl_empty">Click a packet</div>';
      liveFrom = dropped + past.length; // the history keeps everything
      selected = null;
      redraw();
    });
    const hisBtn = panel.querySelector('#__hbl_his');
    hisBtn.addEventListener('click', () => {
      history = !history;
      hisBtn.classList.toggle('on', history);
      panel.querySelector('#__hbl_clr').style.display = history ? 'none' : ''; // Clear is for the live list only
      redraw();
    });

    // Click any parsed value (string/number/boolean) to copy it to the clipboard —
    // delegated on detailEl so it keeps working across every re-render.
    detailEl.addEventListener('click', (e) => {
      const el = e.target.closest('.__hbl_copyval');
      if (!el) return;
      const val = el.getAttribute('data-copy');
      navigator.clipboard.writeText(val).catch(() => {});
      el.classList.add('__hbl_copied');
      setTimeout(() => el.classList.remove('__hbl_copied'), 400);
    });


    function fmtVal(v, pad) {
      if (v===null||v===undefined) return '<span style="color:#5c5e6b">null</span>';
      if (typeof v==='boolean') return '<span class="__hbl_copyval" data-copy="'+v+'" style="color:#f1c40f">'+v+'</span>';
      if (typeof v==='number') return '<span class="__hbl_copyval" data-copy="'+v+'" style="color:#5b9cf6">'+v+'</span>';
      if (typeof v==='string') return '<span class="__hbl_copyval" data-copy="'+esc(v)+'" style="color:#2ecc71">"'+esc(v)+'"</span>';
      if (Array.isArray(v)) {
        if (!v.length) return '<span style="color:#5c5e6b">[]</span>';
        const inner=pad+'  ';
        return '['+v.map(function(x){return '\n'+inner+fmtVal(x,inner);}).join(',')+(v.length?'\n'+pad:'')+']';
      }
      if (typeof v==='object') {
        const entries=Object.entries(v);
        if (!entries.length) return '<span style="color:#5c5e6b">{ }</span>';
        const inner=pad+'  ';
        return entries.map(function(kv){
          return '\n'+inner+'<span style="color:#82849a">'+esc(kv[0])+'</span>  '+fmtVal(kv[1],inner);
        }).join('')+'\n'+pad;
      }
      return esc(String(v));
    }

    function renderDetail(p) {
      const t=new Date(p.timestamp);
      const ts=t.toTimeString().slice(0,8)+'.'+String(t.getMilliseconds()).padStart(3,'0');
      let h =
        '<div class="__hbl_dsec"><div class="__hbl_dlbl">Info</div>'+
        '<table class="__hbl_dtbl">'+
        '<tr><td class="__hbl_dk">name</td><td class="__hbl_dv">'+esc(p.name||'—')+'</td></tr>'+
        '<tr><td class="__hbl_dk">header</td><td class="__hbl_dv">'+p.header+'</td></tr>'+
        '<tr><td class="__hbl_dk">direction</td><td class="__hbl_dv">'+p.direction+'</td></tr>'+
        '<tr><td class="__hbl_dk">timestamp</td><td class="__hbl_dv">'+ts+'</td></tr>'+
        '<tr><td class="__hbl_dk">size</td><td class="__hbl_dv">'+(p.raw?p.raw.byteLength:0)+' B</td></tr>'+
        '</table>'+
        '<button class="__hbl_btn" id="__hbl_sndbtn" style="margin-top:4px">&#10148; Sender</button></div>';
      if (p.parsed) {
        h+='<div class="__hbl_dsec"><div class="__hbl_dlbl">Parsed</div>';
        var _expandArr = Array.isArray(p.parsed.items) && p.parsed.items.length ? p.parsed.items
                       : Array.isArray(p.parsed.friends) && p.parsed.friends.length ? p.parsed.friends
                       : null;
        if (_expandArr) {
          var _isFriends = !p.parsed.items;
          // For friends: show fragment/category header before list
          if (_isFriends) {
            h+='<div style="white-space:pre;font:9px/1.6 monospace;padding:2px 0 4px">';
            ['fragmentIndex','totalFragments','friendCount'].forEach(function(k){
              if (p.parsed[k]!==undefined) h+='<span style="color:#82849a">'+k+'</span>  '+fmtVal(p.parsed[k],'')+'\n';
            });
            h+='</div>';
          }
          h+='<div style="overflow-y:auto;max-height:200px">';
          _expandArr.forEach(function(item){
            var label = _isFriends
              ? (item.name||('id #'+item.id)) + (item.online ? ' ●' : ' ○')
              : (item.furniName||item.classname||item.name||('typeId #'+(item.typeId||item.id)));
            h+='<div class="__hbl_fi"><div class="__hbl_fi_hdr">'+esc(label)+'</div>';
            h+='<div class="__hbl_fi_body" style="display:none">';
            Object.entries(item).forEach(function(kv){
              h+='<span style="color:#82849a">'+esc(kv[0])+'</span>  '+fmtVal(kv[1],'')+'\n';
            });
            h+='</div></div>';
          });
          h+='</div>';
        } else {
          h+='<div style="white-space:pre;font:9px/1.6 monospace;overflow-y:auto;max-height:200px;padding:2px 0">';
          Object.entries(p.parsed).forEach(function(kv){
            h+='<span style="color:#82849a">'+esc(kv[0])+'</span>  '+fmtVal(kv[1],'')+'\n';
          });
          h+='</div>';
        }
        h+='</div>';
      }
      const auto = window.parsePacket ? window.parsePacket(p) : null;
      if (auto && Object.keys(auto.fields).length) {
        h+='<div class="__hbl_dsec"><div class="__hbl_dlbl">Velden'+(auto.rest?' (+'+auto.rest+' onbekende bytes)':'')+'</div>'+
          '<div style="white-space:pre-wrap;word-break:break-word;font:10px/1.6 monospace;overflow-y:auto;max-height:260px">';
        Object.entries(auto.fields).forEach(function(kv){
          h+='<span style="color:#82849a">'+esc(kv[0])+'</span>  '+fmtVal(kv[1],'')+'\n';
        });
        h+='</div></div>';
      }
      const pTokens = getDecodeTokens(p);
      if (p.raw && p.raw.byteLength>=6) {
        const dir=p.direction==='IN'?'in':'out';
        const hdrTag=p.name?'{'+dir+':'+p.name+'}':'{'+dir+':#'+p.header+'}';
        h+='<div class="__hbl_dsec"><div class="__hbl_dlbl">Decode <button id="__hbl_copybtn" class="__hbl_copybtn">copy</button></div>'+
          '<div style="word-break:break-all;font-size:10px;line-height:1.7;font-family:monospace"><span style="color:#A6B0FF">'+esc(hdrTag)+'</span>'+pTokens.map(tokenToHtml).join('')+'</div></div>';
      }
      if (p.raw && p.raw.byteLength) {
        const bytes = new Uint8Array(p.raw);
        let hexStr = '';
        for (let bi=0; bi<bytes.length; bi++) hexStr += bytes[bi].toString(16).padStart(2,'0') + ' ';
        h+='<div class="__hbl_dsec"><div class="__hbl_dlbl">Raw hex <button id="__hbl_hexcopybtn" class="__hbl_copybtn">copy</button></div>'+
          '<div style="word-break:break-all;font-size:10px;line-height:1.7;font-family:monospace;color:#c7c9db">'+hexStr.trim()+'</div></div>';
      }
      detailEl.innerHTML = h;
      detailEl.querySelectorAll('.__hbl_fi_hdr').forEach(function(hdr){
        hdr.addEventListener('click', function(){
          var b=this.nextElementSibling;
          var open=b.style.display!=='none';
          b.style.display=open?'none':'block';
          this.classList.toggle('open',!open);
        });
      });
      const sndbtn=detailEl.querySelector('#__hbl_sndbtn');
      if (sndbtn) sndbtn.addEventListener('click', ()=>{
        if (window.__snd_fill) window.__snd_fill(p.direction, p.header, pTokens.map(tokenToPlain).join(''));
      });
      const copybtn=detailEl.querySelector('#__hbl_copybtn');
      if (copybtn) {
        const dir2=p.direction==='IN'?'in':'out';
        const hdrTag2=p.name?'{'+dir2+':'+p.name+'}':'{'+dir2+':#'+p.header+'}';
        const plain=hdrTag2+pTokens.map(tokenToPlain).join('');
        copybtn.addEventListener('click',()=>{
          navigator.clipboard.writeText(plain).catch(()=>{});
          copybtn.textContent='✓';
          setTimeout(()=>{copybtn.textContent='copy';},1200);
        });
      }
      const hexcopybtn=detailEl.querySelector('#__hbl_hexcopybtn');
      if (hexcopybtn && p.raw) {
        hexcopybtn.addEventListener('click',()=>{
          const bytes = new Uint8Array(p.raw);
          let hexStr = '';
          for (let bi=0; bi<bytes.length; bi++) hexStr += bytes[bi].toString(16).padStart(2,'0') + ' ';
          navigator.clipboard.writeText(hexStr.trim()).catch(()=>{});
          hexcopybtn.textContent='✓';
          setTimeout(()=>{hexcopybtn.textContent='copy';},1200);
        });
      }
    }

    // The live list starts when this window is first opened and again at every Clear. Geschiedenis shows
    // everything since the page loaded, also from while the window was closed; Clear never touches it.
    // In the live list IN, OUT and anti-spam decide what is added from now on: what is there already stays
    // (owner, 2026-12-27). In Geschiedenis IN and OUT choose what you see. The search box does that in both. Half an hour is kept, and
    // never more than a fixed number and size; of older big packets the parsed copy goes (inventory, rooms: many times the raw size),
    // the raw bytes stay and still show decoded.
    const MAX_AGE = 30 * 60000, MAX_PAST = 10000, MAX_BYTES = 12e6, KEEP_PARSED = 300, BIG = 4096;
    const past = [];
    let pastBytes = 0, limit = 300, selected = null, history = false;
    let dropped = 0, liveFrom = Infinity; // packets are counted from page load: past[i] is number dropped + i
    function inView(i) { return history || dropped + i >= liveFrom; }
    const zoekEl = panel.querySelector('#__hbl_zoek');
    function size(p) { return p.raw ? p.raw.byteLength : 0; }
    const SPAM = { low: [10, 5000], medium: [3, 5000], high: [1, 10000] }; // rows for one kind of packet, in how many ms
    const _shown = new Map();     // kind -> { at: times of its last rows, last: packet of the last row }
    const _left = new WeakSet();  // packets the live list left out when they came in
    const _extra = new WeakMap(); // packet with a row -> how many of its kind came after it without one
    // Does this new packet get a row in the live list?
    function takes(p) {
      if (p.direction === 'IN' ? !showIn : !showOut) return false;
      const rule = SPAM[spam];
      if (!rule) return true;
      const key = p.direction + p.header, t = performance.now(), k = _shown.get(key) || { at: [], last: null };
      _shown.set(key, k);
      k.at = k.at.filter(x => t - x < rule[1]);
      if (k.at.length >= rule[0]) {
        const n = (_extra.get(k.last) || 0) + 1;
        _extra.set(k.last, n);
        if (k.row && k.row.isConnected) k.row.querySelector('.__hbl_extra').textContent = '+' + n;
        return false;
      }
      k.at.push(t);
      k.last = p;
      k.row = null;
      return true;
    }
    function matches(p) {
      if (history ? (p.direction === 'IN' ? !showIn : !showOut) : _left.has(p)) return false;
      const q = zoekEl.value.trim().toLowerCase();
      return !q || (p.name || '').toLowerCase().indexOf(q) !== -1 || String(p.header) === q;
    }
    function slim(old) {
      const p = Object.assign({}, old, { parsed: null });
      if (_left.has(old)) _left.add(p);
      if (_extra.has(old)) _extra.set(p, _extra.get(old));
      _shown.forEach(k => { if (k.last === old) k.last = p; });
      if (selected === old) selected = p;
      return p;
    }
    function remember(p) {
      past.push(p);
      pastBytes += size(p);
      const i = past.length - 1 - KEEP_PARSED, old = past[i];
      if (old && old.parsed && size(old) > BIG) past[i] = slim(old);
      if (past.length <= MAX_PAST && pastBytes <= MAX_BYTES) return;
      let n = 0;
      while (n < past.length - 1 && (n < 500 || pastBytes > MAX_BYTES * 0.9)) pastBytes -= size(past[n++]);
      dropped += n;
      past.splice(0, n); // some at once: cutting the front for every packet is slow
    }
    setInterval(() => { // nothing older than half an hour
      const from = Date.now() - MAX_AGE;
      let n = 0;
      while (n < past.length && past[n].timestamp < from) pastBytes -= size(past[n++]);
      dropped += n;
      if (n) past.splice(0, n);
    }, 60000);
    function onPacket(p) {
      if (!takes(p)) _left.add(p);
      remember(p);
      if (panel.style.display === 'none' || !matches(p)) return;
      const atEnd = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 40;
      addRow(p);
      if (!atEnd) return; // reading back: leave the list where it is
      while (listEl.querySelectorAll('.__hbl_row').length > limit) {
        const first = listEl.querySelector('.__hbl_row');
        if (first === selRow) selRow = null;
        first.remove();
        if (!listEl.querySelector('.__hbl_ouder')) addOlder();
      }
      listEl.scrollTop = listEl.scrollHeight;
    }
    function addOlder() {
      const more = document.createElement('div');
      more.className = '__hbl_ouder';
      more.textContent = 'Toon oudere';
      more.addEventListener('click', function() {
        const fromEnd = listEl.scrollHeight - listEl.scrollTop;
        limit += 300;
        redraw(true);
        listEl.scrollTop = listEl.scrollHeight - fromEnd;
      });
      listEl.insertBefore(more, listEl.firstChild);
    }
    function redraw(older) {
      if (!older) limit = 300;
      listEl.textContent = '';
      selRow = null;
      if (panel.style.display === 'none') return;
      const rows = [];
      let i = past.length - 1;
      for (; i >= 0 && inView(i) && rows.length <= limit; i--) if (matches(past[i])) rows.push(past[i]);
      const more = rows.length > limit;
      if (more) rows.pop();
      rows.reverse().forEach(addRow);
      if (more) addOlder();
      if (!rows.length) {
        const e = document.createElement('div');
        e.className = '__hbl_empty';
        e.textContent = !showIn && !showOut ? 'Zet IN of OUT aan' : history || zoekEl.value.trim() ? 'Niets gevonden' : 'Nog niets. Eerdere pakketten staan onder Geschiedenis.';
        listEl.appendChild(e);
      }
      if (!older) listEl.scrollTop = listEl.scrollHeight;
    }
    let zoekTimer = 0;
    zoekEl.addEventListener('input', () => { clearTimeout(zoekTimer); zoekTimer = setTimeout(redraw, 150); });
    ['keydown', 'keyup', 'keypress'].forEach(t => zoekEl.addEventListener(t, e => e.stopPropagation())); // hotel hotkeys
    let wasOpen = false;
    new MutationObserver(() => {
      const open = panel.style.display !== 'none';
      if (open && liveFrom === Infinity) liveFrom = dropped + past.length;
      if (open !== wasOpen) { wasOpen = open; redraw(); }
    }).observe(panel, { attributes: true, attributeFilter: ['style'] });

    function addRow(p) {
      const empty = listEl.querySelector('.__hbl_empty');
      if (empty) empty.remove();
      const t=new Date(p.timestamp);
      const ts=t.toTimeString().slice(0,8);
      const row=document.createElement('div');
      row.className='__hbl_row';
      row.dataset.dir=p.direction;
      row.innerHTML=
        '<span class="__hbl_dtag_'+(p.direction==='IN'?'in':'out')+'" style="font-size:9px;width:26px;font-weight:700;font-family:monospace;flex-shrink:0">'+p.direction+'</span>'+
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:monospace;font-size:10px;color:#eceefb">'+esc(p.name||('#'+p.header))+'</span>'+
        '<span class="__hbl_extra" title="Zoveel keer dezelfde soort erna, door anti-spam zonder eigen regel">'+(!history&&_extra.get(p)?'+'+_extra.get(p):'')+'</span>'+
        '<span style="font-size:9px;color:#5c5e6b;flex-shrink:0;font-family:monospace">'+ts+'</span>';
      const kind = _shown.get(p.direction + p.header);
      if (!history && kind && kind.last === p) kind.row = row;
      row.addEventListener('click', ()=>{
        if (selRow) selRow.classList.remove('sel');
        selRow=row;
        selected=p;
        row.classList.add('sel');
        renderDetail(p);
      });
      if (p === selected) { selRow = row; row.classList.add('sel'); }
      listEl.appendChild(row);
    }

    window.PacketStore.packets.forEach(remember); // from before this window existed
    window.PacketStore.subscribe(onPacket);
    window.__hbl_panel = panel;
  }




  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(buildMainUI); });
  else window.__ghk_ready(buildMainUI);
})();

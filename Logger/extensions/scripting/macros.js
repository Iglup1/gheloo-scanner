(function() {
  if (window.__ghk_uit && window.__ghk_uit('macros')) return; // hidden in the menu = off
  const STORAGE_KEY = '__hbl_macros';
  let _macros = [];
  let _editing = null; // null=list, -1=new, number=id

  function _load() { try { _macros = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch(_) { _macros = []; } }
  function _save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(_macros)); }
  function _nextId() { return _macros.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1; }
  function _esc(s) { return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  function buildMacrosUI() {
    _load();

    const style = document.createElement('style');
    style.textContent = [
      '#__mac{position:fixed;top:16px;right:16px;width:330px;z-index:1000;user-select:none;font:400 12px system-ui}',
      '#__mac *{box-sizing:border-box}',
      '.__mac_card{background:#12131A;border-radius:14px;box-shadow:0 12px 34px rgba(0,0,0,.55);overflow:hidden;color:#eceefb}',
      '.__mac_hdr{display:flex;align-items:center;padding:12px 14px;background:#0A0B10;cursor:move}',
      '.__mac_title{font:600 13px system-ui;flex:1}',
      '.__mac_close{cursor:pointer;color:#82849a;font-size:16px;line-height:1;padding:2px 6px}.__mac_close:hover{color:#eceefb}',
      '#__mac_list{display:flex;flex-direction:column;gap:4px;max-height:min(420px,calc(100vh - 190px));overflow-y:auto;padding:10px;scrollbar-width:thin;scrollbar-color:#2a2c38 transparent}',
      '.__mac_empty{padding:24px 12px;text-align:center;color:#82849a;line-height:1.6}',
      '.__mac_row{display:flex;align-items:center;border-radius:8px;background:#1c1e2a}.__mac_row:hover{background:#23252f}',
      '.__mac_edit{display:flex;align-items:center;gap:10px;flex:1;min-width:0;padding:7px 4px 7px 8px;border:0;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}',
      '.__mac_key{min-width:34px;max-width:110px;padding:4px 8px;border-radius:6px;background:#0A0B10;color:#A6B0FF;font-size:11px;font-weight:600;text-align:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex-shrink:0}',
      '.__mac_lbl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.__mac_lbl small{display:block;margin-top:1px;color:#82849a;font-size:11px}',
      '.__mac_del{flex-shrink:0;width:30px;height:30px;margin-right:3px;border:0;border-radius:7px;background:none;color:#82849a;font:14px system-ui;cursor:pointer}.__mac_del:hover{background:#a8343c;color:#fff}',
      '#__mac_form{padding:4px 12px 0}',
      '.__mac_flbl{display:block;margin:10px 0 5px;color:#82849a;font-size:11px}',
      '#__mac_keycap,.__mac_input{width:100%;height:32px;padding:0 10px;border:0;border-radius:8px;outline:0;background:#0A0B10;color:#eceefb;font:inherit;text-align:left}#__mac_keycap{cursor:pointer;font-weight:600;color:#A6B0FF}',
      '.__mac_input::placeholder{color:#5c5e6b}.__mac_input:focus,#__mac_keycap.listening{box-shadow:inset 0 0 0 1.5px #6C7CFF}',
      '.__mac_tabs{display:flex;gap:4px;padding:3px;border-radius:9px;background:#0A0B10}',
      '.__mac_tab{flex:1;padding:6px 4px;border:0;border-radius:7px;background:none;color:#82849a;font:inherit;cursor:pointer}.__mac_tab:hover{color:#eceefb}.__mac_tab.active{background:#23252f;color:#eceefb}',
      '.__mac_note{min-height:15px;margin-top:8px;color:#ff8f96;font-size:11px}',
      '.__mac_voet{display:flex;gap:6px;padding:0 10px 10px}#__mac_form+.__mac_voet{padding:4px 12px 12px}',
      '.__mac_btn{flex:1;height:32px;border:0;border-radius:8px;background:#23252f;color:#eceefb;font:inherit;font-weight:500;cursor:pointer}.__mac_btn:hover{background:#2a2c38}.__mac_btn.hoofd{background:#6C7CFF;color:#fff}.__mac_btn.hoofd:hover{filter:brightness(1.1)}.__mac_btn:disabled{opacity:.6;cursor:default}',
      '#__mac button:focus-visible{outline:2px solid #6C7CFF}',
    ].join('');
    document.head.appendChild(style);

    const panel = document.createElement('div');
    panel.id = '__mac';
    document.body.appendChild(panel);
    panel.style.display = 'none';

    let _drag = false, _ox = 0, _oy = 0, _panelLeft = null, _panelTop = null;
    try {
      const _savedPos = JSON.parse(localStorage.getItem('__ghk_mac_pos') || 'null');
      if (_savedPos && typeof _savedPos.left === 'number') { _panelLeft = _savedPos.left; _panelTop = _savedPos.top; }
    } catch (_) {}

    document.addEventListener('mousemove', e => {
      if (!_drag) return;
      _panelLeft = e.clientX - _ox; _panelTop = e.clientY - _oy;
      panel.style.right = 'auto'; panel.style.left = _panelLeft + 'px'; panel.style.top = _panelTop + 'px';
    });
    document.addEventListener('mouseup', () => {
      if (!_drag) return;
      _drag = false;
      try { localStorage.setItem('__ghk_mac_pos', JSON.stringify({ left: _panelLeft, top: _panelTop })); } catch (_) {}
    });

    function _applyPos() {
      if (_panelLeft !== null) { panel.style.right='auto'; panel.style.left=_panelLeft+'px'; panel.style.top=_panelTop+'px'; }
    }

    // "Open Macro Editor" starts the editor that comes with Gheloo (scripting/macro-editor.js), pinned in the
    // Extensions list. Nothing is fetched: only code that is in Gheloo itself runs.
    async function _openBigMacro() {
      const btn = panel.querySelector('#__mac_openbig');
      if (!btn || btn.disabled) return;
      const original = 'Macro Editor';
      let failed = false;
      btn.disabled = true;
      btn.textContent = 'Laden…';
      try {
        const own = window.__ghk_macroEditor;
        if (!own || !own.code) throw new Error('macro-editor.js niet geladen');
        window.__gheloo_loaded_version = own.version;
        const running = document.getElementById('__me_panel'), icon = document.getElementById('__me_roomtools_icon');
        window.__gheloo_auto_open = !running;
        if (!window.__ext_upsertAndRun) throw new Error('Extensions manager niet geladen');
        window.__ext_upsertAndRun('Gheloo Macro Editor', own.code);
        if (running && running.style.display === 'none') { if (icon) icon.click(); else running.style.display = 'block'; }
        panel.style.display = 'none'; // uit de weg — de editor toont zichzelf
      } catch (err) {
        console.error('[Macros] Open Macro Editor mislukt:', err);
        btn.title = 'Openen mislukt: ' + (err && err.message || err);
        failed = true;
      } finally {
        btn.disabled = false;
        btn.textContent = failed ? 'Mislukt, opnieuw' : original;
      }
    }

    function _render() {
      const existing = (_editing != null && _editing !== -1) ? (_macros.find(x => x.id === _editing) || {}) : {};
      const isPacket = (existing.type||'text') === 'packet';

      panel.innerHTML =
        '<div class="__mac_card">' +
          '<div class="__mac_hdr" id="__mac_hdr">' +
            '<span class="__mac_title">' + (_editing === null ? 'Macro\'s' : _editing === -1 ? 'Nieuwe macro' : 'Macro aanpassen') + '</span>' +
            '<span class="__mac_close" id="__mac_hclose">&times;</span>' +
          '</div>' +
          (_editing !== null ? _renderForm(existing, isPacket) :
            '<div id="__mac_list">' + _renderList() + '</div>' +
            '<div class="__mac_voet">' +
              '<button id="__mac_openbig" class="__mac_btn" title="De grote editor met blokken">Macro Editor</button>' +
              '<button id="__mac_addbtn" class="__mac_btn hoofd">+ Nieuw</button>' +
            '</div>') +
        '</div>';

      _applyPos();

      panel.querySelector('#__mac_hdr').addEventListener('mousedown', e => {
        if (['BUTTON','INPUT','SELECT'].includes(e.target.tagName) || e.target.id === '__mac_hclose') return;
        _drag = true;
        _ox = e.clientX - panel.getBoundingClientRect().left;
        _oy = e.clientY - panel.getBoundingClientRect().top;
      });

      panel.querySelector('#__mac_hclose').addEventListener('click', () => { panel.style.display = 'none'; });
      if (_editing !== null) { _bindForm(existing); return; }
      panel.querySelector('#__mac_addbtn').addEventListener('click', () => { _editing = -1; _render(); });
      panel.querySelector('#__mac_openbig').addEventListener('click', _openBigMacro);

      panel.querySelectorAll('.__mac_edit').forEach(btn => {
        btn.addEventListener('click', () => { _editing = parseInt(btn.dataset.id); _render(); });
      });
      panel.querySelectorAll('.__mac_del').forEach(btn => {
        btn.addEventListener('click', () => {
          const delId = parseInt(btn.dataset.id);
          _macros = _macros.filter(m => m.id !== delId);
          _save();
          _render();
        });
      });
    }

    const KEYS = { ' ': 'Spatie', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Delete: 'Del', PageUp: 'PgUp', PageDown: 'PgDn' };
    function _keyName(key) { return String(key || '?').replace(/[^+]+$|\+$/, k => KEYS[k] || (k.length === 1 ? k.toUpperCase() : k)).replace(/\+(?=.)/g, ' + '); }

    function _renderList() {
      if (!_macros.length) return '<div class="__mac_empty">Nog geen macro\'s.<br>Een macro stuurt een bericht of pakket met één toets.</div>';
      return _macros.map(m => {
        const isP = m.type === 'packet';
        return '<div class="__mac_row">' +
          '<button type="button" class="__mac_edit" data-id="' + m.id + '" title="Aanpassen">' +
            '<span class="__mac_key">' + _esc(_keyName(m.key)) + '</span>' +
            '<span class="__mac_lbl">' + _esc((isP ? m.rawPacket : m.value) || '').slice(0, 200) + '<small>' + (isP ? 'Pakket' : 'Chat') + '</small></span>' +
          '</button>' +
          '<button type="button" class="__mac_del" data-id="' + m.id + '" title="Verwijderen">&times;</button>' +
        '</div>';
      }).join('');
    }

    function _renderForm(m, isPacket) {
      return '<div id="__mac_form">' +
        '<span class="__mac_flbl">Toets</span>' +
        '<button id="__mac_keycap" type="button">' + (m.key ? _esc(_keyName(m.key)) : 'Klik en druk op een toets') + '</button>' +
        '<span class="__mac_flbl">Wat</span>' +
        '<div class="__mac_tabs">' +
          '<button type="button" id="__mac_tab_chat" class="__mac_tab' + (!isPacket?' active':'') + '">Chat</button>' +
          '<button type="button" id="__mac_tab_pkt" class="__mac_tab' + (isPacket?' active':'') + '">Pakket</button>' +
        '</div>' +
        '<div id="__mac_tf"' + (isPacket?' style="display:none"':'') + '>' +
          '<span class="__mac_flbl">Bericht</span>' +
          '<input id="__mac_value" class="__mac_input" value="' + _esc(m.value||'') + '" placeholder="Hallo!">' +
        '</div>' +
        '<div id="__mac_pf"' + (!isPacket?' style="display:none"':'') + '>' +
          '<span class="__mac_flbl">Pakket</span>' +
          '<input id="__mac_rawpkt" class="__mac_input" value="' + _esc(m.rawPacket||'') + '" placeholder="{out:Chat}{s:&quot;hallo&quot;}{i:0}">' +
        '</div>' +
        '<div class="__mac_note" role="status"></div>' +
      '</div>' +
      '<div class="__mac_voet">' +
        '<button id="__mac_cancelbtn" class="__mac_btn">Annuleren</button>' +
        '<button id="__mac_savebtn" class="__mac_btn hoofd">Opslaan</button>' +
      '</div>';
    }

    let _unlisten = null; // waiting for a key
    function _bindForm(existing) {
      let capturedKey = existing.key || null;
      let _activeIsPkt = (existing.type || 'text') === 'packet';

      const keycap  = panel.querySelector('#__mac_keycap');
      const tf      = panel.querySelector('#__mac_tf');
      const pf      = panel.querySelector('#__mac_pf');
      const tabChat = panel.querySelector('#__mac_tab_chat');
      const tabPkt  = panel.querySelector('#__mac_tab_pkt');

      keycap.addEventListener('click', () => {
        keycap.classList.add('listening');
        keycap.textContent = 'Druk op een toets…';
        if (_unlisten) _unlisten();
        const MODS = ['Control', 'Alt', 'Shift'];
        function onKey(e) { // Ctrl, Alt or Shift: wait for the key that goes with it; let go without one = that key alone
          if (!keycap.isConnected) { _unlisten(); return; }
          e.preventDefault(); e.stopImmediatePropagation();
          const mod = MODS.includes(e.key);
          if (mod && (e.type === 'keydown' || e.key === 'Shift') || !mod && e.type === 'keyup') return;
          const parts = [];
          if (e.ctrlKey || mod && e.key === 'Control') parts.push('Ctrl');
          if (e.altKey || mod && e.key === 'Alt') parts.push('Alt');
          if (e.shiftKey && !mod) parts.push('Shift');
          if (!mod) parts.push(e.key);
          capturedKey = parts.join('+');
          keycap.textContent = _keyName(capturedKey); _say('');
          _unlisten();
        }
        _unlisten = function() {
          keycap.classList.remove('listening');
          window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKey, true);
          _unlisten = null;
        };
        window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true);
      });

      function _setTab(isPkt) {
        _activeIsPkt = isPkt;
        tf.style.display = isPkt ? 'none' : '';
        pf.style.display = isPkt ? '' : 'none';
        tabChat.classList.toggle('active', !isPkt);
        tabPkt.classList.toggle('active', isPkt);
      }
      tabChat.addEventListener('click', () => _setTab(false));
      tabPkt.addEventListener('click',  () => _setTab(true));

      panel.querySelector('#__mac_cancelbtn').addEventListener('click', () => { if (_unlisten) _unlisten(); _editing = null; _render(); });
      const _say = t => { panel.querySelector('.__mac_note').textContent = t; };
      panel.querySelectorAll('.__mac_input').forEach(i => i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') panel.querySelector('#__mac_savebtn').click(); }));

      panel.querySelector('#__mac_savebtn').addEventListener('click', () => {
        if (!capturedKey) { _say('Kies eerst een toets.'); return; }
        const isPkt = _activeIsPkt;
        const m = { id: _editing === -1 ? _nextId() : existing.id, key: capturedKey, type: isPkt ? 'packet' : 'text' };

        if (!isPkt) {
          m.value = panel.querySelector('#__mac_value').value;
          if (!m.value.trim()) { _say('Vul een bericht in.'); return; }
        } else {
          m.rawPacket = panel.querySelector('#__mac_rawpkt').value.trim();
          if (!m.rawPacket) { _say('Plak een pakket.'); return; }
          if (!/^\{(?:out|in):/i.test(m.rawPacket)) { _say('Een pakket begint met {out:Naam} of {in:Naam}.'); return; }
        }

        if (_editing === -1) {
          _macros.push(m);
        } else {
          const idx = _macros.findIndex(x => x.id === existing.id);
          if (idx >= 0) _macros[idx] = m; else _macros.push(m);
        }
        _save();
        _editing = null;
        _render();
      });
    }

    // Capture phase — fires before game handlers
    document.addEventListener('keydown', function(e) {
      const tag = document.activeElement && document.activeElement.tagName;
      if (['INPUT','TEXTAREA','SELECT'].includes(tag)) return;
      const parts = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey)  parts.push('Alt');
      if (e.shiftKey && !['Control','Alt','Shift'].includes(e.key)) parts.push('Shift');
      if (!['Control','Alt','Shift'].includes(e.key)) parts.push(e.key);
      const keyStr = parts.join('+');
      const macro = _macros.find(m => m.key === keyStr);
      if (!macro) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      _executeMacro(macro);
      setTimeout(() => {
        const el = document.activeElement;
        if (el && ['INPUT','TEXTAREA'].includes(el.tagName)) { el.value = ''; el.blur(); }
      }, 0);
    }, true);

    function _resolvePktId(dir, name) {
      let id = parseInt(name);
      if (isNaN(id) && window.PKT) {
        const tbl = window.PKT[dir];
        if (tbl) {
          const entry = Object.entries(tbl).find(([, v]) =>
            v === name || (window.shortName && window.shortName(v, dir) === name)
          );
          if (entry) id = parseInt(entry[0]);
        }
      }
      return id;
    }

    let _lastBubbleStyle = 0;
    window.PacketStore.subscribe(function(p) {
      if (p.direction !== 'OUT' || p.name !== 'Chat') return;
      try {
        const r = window.makeReader(p.raw);
        if (!r) return;
        r.str();
        _lastBubbleStyle = r.int();
      } catch(_) {}
    });

    function _executeMacro(m) {
      if (m.type === 'text') {
        const chatEl = document.querySelector('.nitro-room-chatinput-component input, .nitro-room-chatinput-component textarea');
        if (chatEl) {
          const proto = chatEl.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
          setter.call(chatEl, m.value);
          chatEl.dispatchEvent(new Event('input', { bubbles: true }));
          chatEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
          return;
        }
        if (!window.sendPacket) { console.warn('[Macros] sendPacket not ready'); return; }
        const id = _resolvePktId('OUT', 'Chat');
        if (isNaN(id)) { console.warn('[Macros] Chat packet ID not found'); return; }
        const escaped = m.value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        window.sendPacket('OUT', id, '{s:"' + escaped + '"}{i:' + _lastBubbleStyle + '}');
        return;
      } else {
        const parsed = (m.rawPacket||'').match(/^\{(out|in):([^}]+)\}(.*)/si);
        if (!parsed) { console.warn('[Macros] Bad packet string:', m.rawPacket); return; }
        const dir = parsed[1].toUpperCase(), name = parsed[2].trim(), payload = parsed[3].trim();
        const id = _resolvePktId(dir, name);
        if (isNaN(id)) { console.warn('[Macros] Unknown packet:', name); return; }
        window.sendPacket(dir, id, payload);
      }
    }

    window.__mac_setPos = function(l, t) { _panelLeft = l; _panelTop = t; };

    _render();
    window.__mac_panel = panel;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function() { window.__ghk_ready(buildMacrosUI); }); else window.__ghk_ready(buildMacrosUI);
})();

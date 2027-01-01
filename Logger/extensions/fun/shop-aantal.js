(function() {
  if (window.__ghk_uit && window.__ghk_uit('shopplus')) return; // hidden in the menu = off
  // Shop Aantal — buy any amount from the catalog with one Koop click.
  //
  // The client's own "Aantal" spinner stops at 100 (the server refuses more per purchase:
  // "Je kunt niet meer dan 100 meubels tegelijkertijd kopen"), and offers without a spinner
  // (e.g. the Leet Wisselkoers coins) can only be bought one at a time. This puts our own
  // Aantal field in the shop. On Koop the client's purchase packet is held back and replaced
  // by our own series:
  //   - offer with a spinner:    260 → 100 + 100 + 60
  //   - offer without a spinner:  10 → 10 × 1
  // Each purchase waits for its reply (PurchaseOK or an error) and the build cooldown
  // (core/ws.js __GH_BUILD_GAP_MS, purchases < ~300 ms apart are dropped). An error stops the
  // series. Clicking Koop again while it runs stops it too.
  //
  // Measured 2026-12-26: 250 pieces = 3 purchases in 0.75 s. What made it slow or go one by one:
  //   - every purchase makes an open inventory load again, all of it -> only after the last one now
  //   - one late or lost answer switched the rest to x1 -> the same purchase is tried again instead
  //   - the field fell back to 1 when the shop drew itself again -> only for another furni now
  //
  // Purchase packet (captured 2026-11-11): {i:pageId}{i:offerId}{s:extraData}{i:amount}.
  if (!/(^|\.)leet\.city$/i.test(location.hostname)) return;
  if (window.top !== window) return;
  if (window.__ghk_shopAantal) return;
  window.__ghk_shopAantal = true;

  const MAX_PER_PURCHASE = 100;
  const MAX_TOTAL = 100000;
  const REPLY_TIMEOUT_MS = 3000;
  const INVALIDATE = 'FurniListInvalidate';
  const GAP_MS = function() { return window.__GH_BUILD_GAP_MS || 350; };

  let _amount = 1;
  let _job = null;      // { left, chunk, bought, sent, stop, statusText }
  let _own = false;     // true while we send our own purchase, so the hook lets it through
  let _reply = null;    // resolver for the purchase in flight
  let _lastSendAt = 0;

  function _sleep(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }
  function _outId(name) {
    if (!window.PKT || !window.PKT.OUT) return null;
    for (const id in window.PKT.OUT) if (window.shortName(window.PKT.OUT[id], 'OUT') === name) return parseInt(id, 10);
    return null;
  }
  let _purchaseId = null;
  function _purchaseOutId() { if (_purchaseId === null) _purchaseId = _outId('PurchaseFromCatalog'); return _purchaseId; }
  function _esc(s) { return String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"'); }

  // ── replies ──────────────────────────────────────────────────────────────
  let _arrived = false; // the furni of the purchase in flight came in
  function _onReply(kind) { if (_reply) { const r = _reply; _reply = null; r(kind); } }
  function _hookReplies() {
    if (!window.onPacket) return false;
    window.onPacket('UnseenItems', function() { _arrived = true; });
    window.onPacket('PurchaseOK', function() { _onReply('ok'); });
    window.onPacket('NotEnoughBalance', function() { _onReply('niet genoeg saldo'); });
    window.onPacket('PurchaseError', function() { _onReply('aankoop geweigerd'); });
    window.onPacket('PurchaseNotAllowed', function() { _onReply('niet toegestaan'); });
    window.onPacket('LimitedEditionSoldOut', function() { _onReply('uitverkocht'); });
    window.onPacket('HabboBroadcast', function(p) {
      if (!_reply || !p.raw) return;
      try { const t = window.makeReader(p.raw).str(); if (/kopen|meubels|aankoop/i.test(t) && !/meer dan [\d.]+ meubels in je inventaris/i.test(t)) _onReply(t.trim()); /* that one is only a warning after a purchase that worked: buying again would pay twice */ } catch (_) {}
    });
    return true;
  }

  // ── series ───────────────────────────────────────────────────────────────
  async function _run(pageId, offerId, extra, total, chunk) {
    const pid = _purchaseOutId();
    if (pid === null) { _status('PurchaseFromCatalog niet gevonden'); return; }
    const job = _job = { left: total, chunk: chunk, bought: 0, sent: 0, stop: false,
      packets: Math.ceil(total / chunk) };
    _status('Kopen 0 / ' + total + '…');
    let why = null, tries = 0;
    const bulk = !!_ui && _ui.bulk;
    while (job.left > 0 && !job.stop) {
      const n = Math.min(job.chunk, job.left);
      const wait = _lastSendAt + GAP_MS() - Date.now();
      if (wait > 0) await _sleep(wait);
      if (job.stop) break;
      const got = new Promise(function(r) {
        _reply = r;
        setTimeout(function() { if (_reply === r) { _reply = null; r(_arrived ? 'ok' : 'geen antwoord'); } }, REPLY_TIMEOUT_MS);
      });
      _arrived = false;
      job.last = n >= job.left;
      _own = true;
      try { window.sendPacket('OUT', pid, '{i:' + pageId + '}{i:' + offerId + '}{s:"' + _esc(extra) + '"}{i:' + n + '}'); }
      finally { _own = false; }
      _lastSendAt = Date.now();
      job.sent++;
      const res = await got;
      // Lost on the way (nothing came in) or refused: once more the same. Only an offer without a
      // spinner that keeps refusing the first purchase really sells one at a time.
      if (res !== 'ok' && res !== 'niet genoeg saldo' && res !== 'uitverkocht') {
        if (++tries < 3) { _status('Kopen ' + job.bought + ' / ' + total + '… (nog eens proberen)'); continue; }
        if (n > 1 && !bulk && job.bought === 0 && res !== 'geen antwoord') { job.chunk = 1; job.packets = job.left; tries = 0; continue; }
      }
      if (res !== 'ok') { why = res; break; }
      tries = 0;
      job.left -= n; job.bought += n;
      _status('Kopen ' + job.bought + ' / ' + total + '…');
    }
    if (_job === job) _job = null;
    if (job.held && !job.last && window.sendPacket) window.sendPacket('IN', _invalidateId(), ''); // stopped halfway
    const end = why ? 'Gestopt na ' + job.bought + ' / ' + total + ': ' + why
      : job.stop ? 'Gestopt na ' + job.bought + ' / ' + total
      : 'Klaar: ' + total + ' gekocht';
    _status(end);
    setTimeout(function() { if (!_job && _lastStatus === end) _status(''); }, 8000);
  }

  let _invId = null;
  function _invalidateId() {
    if (_invId === null) for (const id in window.PKT.IN) if (window.shortName(window.PKT.IN[id], 'IN') === INVALIDATE) _invId = +id;
    return _invId;
  }
  // "Your inventory changed": held back until the last purchase
  function _onIncoming(raw, logicalId) {
    if (!_job || logicalId !== _invalidateId()) return undefined;
    if (_job.last) { _job.held = false; return undefined; }
    _job.held = true;
    return { block: true };
  }

  // Chunk size: bulk (100) unless the offer is known to sell one at a time. Detecting the
  // native spinner in the DOM proved fragile (client re-renders → everything bought ×1), so
  // only page 14 (Wisselkoers coins) is ×1 up front; any other offer that refuses bulk falls
  // back to ×1 automatically after the first refused purchase (see _run).
  const NO_BULK_PAGE_IDS = [14];
  function _chunkFor(pageId) {
    if (NO_BULK_PAGE_IDS.indexOf(pageId) !== -1) return 1;
    return MAX_PER_PURCHASE;
  }

  // Holds back the client's own purchase when our Aantal is above 1 and starts the series.
  function _onOutgoing(raw, logicalId) {
    if (_own || logicalId !== _purchaseOutId()) return undefined;
    if (_job) { _job.stop = true; _status('Stoppen…'); return { block: true }; }
    const total = _amount;
    if (total <= 1) return undefined;
    // Only purchases made by hand in the open shop: scripts (room builders, bots) buy with
    // their own amount and must not be multiplied by a leftover Aantal value.
    if (!_ui) return undefined;
    let pageId, offerId, extra;
    try {
      const r = window.makeReader(raw);
      pageId = r.int(); offerId = r.int(); extra = r.str();
    } catch (_) { return undefined; }
    _run(pageId, offerId, extra, total, _chunkFor(pageId));
    return { block: true };
  }

  // Worker mode: the client's packet already left (amount 1, our field hides the spinner),
  // so only the rest is sent.
  function _onWorkerOut(raw, logicalId) {
    if (_own || logicalId !== _purchaseOutId()) return;
    if (_job) { _job.stop = true; _status('Stoppen…'); return; }
    if (_amount <= 1 || !_ui) return;
    try {
      const r = window.makeReader(raw);
      const pageId = r.int(), offerId = r.int(), extra = r.str(), sentAmount = r.int();
      const rest = _amount - sentAmount;
      if (rest <= 0) return;
      _lastSendAt = Date.now();
      _run(pageId, offerId, extra, rest, _chunkFor(pageId));
    } catch (_) {}
  }

  // ── UI in the catalog ────────────────────────────────────────────────────
  // _ui = { box, input, status, bulk } for the purchase area currently on screen.
  let _ui = null;

  function _status(text) {
    if (_ui && _ui.status) { _ui.status.textContent = text || ''; _ui.status.style.display = text ? '' : 'none'; }
    _lastStatus = text;
  }
  let _lastStatus = '';

  function _makeInput() {
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = '1';
    inp.max = String(MAX_TOTAL);
    inp.className = 'form-control form-control-sm quantity-input';
    inp.id = '__sa_amount';
    inp.value = String(_amount);
    inp.title = 'Shop Aantal: meer dan 100 wordt in blokken van 100 gekocht, items zonder aantal per stuk';
    inp.style.width = '64px';
    inp.addEventListener('input', function() {
      const v = parseInt(inp.value, 10);
      _amount = Math.max(1, Math.min(MAX_TOTAL, Number.isFinite(v) ? v : 1));
      _updatePrice();
    });
    inp.addEventListener('blur', function() { inp.value = String(_amount); });
    inp.addEventListener('keydown', function(e) { e.stopPropagation(); });
    return inp;
  }
  function _makeStatus() {
    const s = document.createElement('div');
    s.id = '__sa_status';
    s.style.cssText = 'font-size:11px;line-height:1.2;color:#2d6a1f;font-weight:bold;white-space:nowrap;margin-left:8px;align-self:center;flex-shrink:0';
    s.style.display = 'none';
    return s;
  }
  function _setAmount(v) {
    _amount = Math.max(1, Math.min(MAX_TOTAL, v));
    if (_ui && _ui.input) _ui.input.value = String(_amount);
    _updatePrice();
  }

  // Another offer selected → Aantal back to 1, so a big amount never carries over by accident.
  let _offerKey = null;

  function _scan() {
    const cat = document.querySelector('.nitro-catalog');
    if (!cat || cat.offsetParent === null) { _ui = null; return; }
    const koop = Array.prototype.find.call(cat.querySelectorAll('.btn-success'), function(b) { return b.textContent.trim() === 'Koop'; });
    if (!koop) { _ui = null; return; }
    const row = koop.parentElement, box = row && row.parentElement;
    if (!box) { _ui = null; return; }
    const nativeInput = box.querySelector('input.quantity-input:not(#__sa_amount)');
    let input = box.querySelector('#__sa_amount'), fresh = false;
    let status = box.querySelector('#__sa_status');
    if (nativeInput) {
      // Offer with a spinner: our field takes the native one's place, the arrows drive ours.
      if (!input || input.parentElement !== nativeInput.parentElement) {
        if (input) input.remove();
        input = _makeInput();
        nativeInput.parentElement.insertBefore(input, nativeInput.nextSibling);
        fresh = true;
      }
      nativeInput.style.display = 'none';
    } else if (!input) {
      // Offer without a spinner: our own Aantal line in the empty left column next to the
      // price (same spot as the native spinner), else above Koop.
      const line = document.createElement('div');
      line.id = '__sa_row';
      line.className = 'd-flex gap-1 align-items-center';
      const label = document.createElement('div');
      label.className = 'd-inline text-black';
      label.textContent = 'Aantal';
      input = _makeInput();
      line.appendChild(label); line.appendChild(input);
      const leftCol = box.querySelector('.justify-content-between > .flex-column:first-child');
      if (leftCol && !leftCol.querySelector('.item-price')) leftCol.appendChild(line);
      else box.insertBefore(line, row);
    }
    // Status sits on the Aantal line, right after the field (a line of its own got squeezed).
    if (!status) status = _makeStatus();
    const anchor = nativeInput ? input.parentElement : input;
    if (status.previousSibling !== anchor) anchor.parentElement.insertBefore(status, anchor.nextSibling);
    let chosen = null; // nothing while the shop draws itself again
    try { chosen = window.__sp_mappen && window.__sp_mappen.current(); } catch (_) {}
    const name = cat.querySelector('.room-preview-container ~ .fw-bold, .room-preview-container .fw-bold');
    const key = chosen ? chosen.k : name ? name.textContent : '';
    if (key && key !== _offerKey) {
      if (_offerKey !== null && !_job) { _amount = 1; _lastStatus = ''; status.textContent = ''; status.style.display = 'none'; }
      _offerKey = key;
    }
    // Typed before our field was there: that amount counts, and the client's own goes back to 1
    if (fresh && parseInt(nativeInput.value, 10) > 1) {
      _amount = parseInt(nativeInput.value, 10);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(nativeInput, '1');
      nativeInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    // An offer switch can leave our own row behind next to a fresh native spinner.
    if (nativeInput) { const extraRow = box.querySelector('#__sa_row'); if (extraRow) extraRow.remove(); }
    if (document.activeElement !== input && input.value !== String(_amount)) input.value = String(_amount);
    _ui = { box: box, input: input, status: status, bulk: !!nativeInput };
    if (_lastStatus && status.textContent !== _lastStatus) _status(_lastStatus);
    _updatePrice();
  }

  // Price shown = unit price × our Aantal (the client's own amount stays 1, so its price is the
  // unit price; it has no bulk discount either: 6 → 6, 100 → 100). Its price text is hidden and
  // ours is shown next to it, one per currency.
  function _updatePrice() {
    if (!_ui) return;
    _ui.box.querySelectorAll('.item-price .fw-bold:not(.__sa_price)').forEach(function(nat) {
      let mine = nat.nextElementSibling;
      if (!mine || !mine.classList.contains('__sa_price')) {
        mine = document.createElement('div');
        mine.className = nat.className + ' __sa_price';
        nat.parentElement.insertBefore(mine, nat.nextSibling);
      }
      nat.style.setProperty('display', 'none', 'important'); // d-inline is display:inline !important
      const unit = parseInt(nat.textContent.replace(/[^\d]/g, ''), 10);
      const txt = Number.isFinite(unit) ? (unit * _amount).toLocaleString('nl-NL') : nat.textContent;
      if (mine.textContent !== txt) mine.textContent = txt;
    });
  }

  // The native spinner's arrows (the svgs around its input) now change our field.
  document.addEventListener('click', function(e) {
    if (!_ui || !_ui.bulk) return;
    const svg = e.target && e.target.closest && e.target.closest('svg');
    if (!svg || svg.parentElement !== _ui.input.parentElement) return;
    const svgs = _ui.input.parentElement.querySelectorAll(':scope > svg');
    if (!svgs.length) return;
    e.stopPropagation(); e.preventDefault();
    _setAmount(_amount + (svg === svgs[0] ? -1 : 1));
  }, true);

  // ── API for scripts (room builders, Claude-Run kit) ─────────────────────
  // window.__ghk_shopBuy(pageId, offerId, amount, extra?) buys `amount` in chunks of 100
  // (×1 for page 14), each waiting for PurchaseOK and the build gap. Resolves with
  // { bought, total, error }. Scripts should use this instead of their own purchase loops,
  // so the amount is exact and never multiplied by the Aantal field.
  window.__ghk_shopBuy = function(pageId, offerId, amount, extra) {
    amount = Math.max(1, Math.min(MAX_TOTAL, parseInt(amount, 10) || 1));
    return new Promise(function(resolve) {
      const wait = function() {
        if (_job) { setTimeout(wait, 300); return; }
        _run(pageId, offerId, extra || '', amount, _chunkFor(pageId)).then(function() {
          const st = _lastStatus || '';
          const m = st.match(/(\d+)\s*\/\s*(\d+)/);
          resolve({ bought: /^Klaar/.test(st) ? amount : (m ? parseInt(m[1], 10) : 0), total: amount, error: /^Klaar/.test(st) ? null : st });
        });
      };
      wait();
    });
  };

  window.__ghk_shopStop = function() { if (_job) _job.stop = true; };

  // ── install ──────────────────────────────────────────────────────────────
  (function _install() {
    if (!window._outgoingManipulators || !window.onPacket || !window.PKT) { setTimeout(_install, 500); return; }
    window._outgoingManipulators.push(_onOutgoing);
    window._incomingManipulators.push(_onIncoming);
    if (window.__ghk_workerOutHooks) window.__ghk_workerOutHooks.push(_onWorkerOut);
    _hookReplies();
    setInterval(_scan, 300);
    // At once when the shop shows something else, not up to 0.3 s later
    let busy = false, seen = null;
    const watch = new MutationObserver(function() { if (busy) return; busy = true; requestAnimationFrame(function() { busy = false; _scan(); }); });
    setInterval(function() {
      const cat = document.querySelector('.nitro-catalog');
      if (cat === seen) return;
      watch.disconnect();
      seen = cat;
      if (cat) { watch.observe(cat, { childList: true, subtree: true }); _scan(); }
    }, 250);
  })();
})();

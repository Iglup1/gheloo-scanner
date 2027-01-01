// Leet Navigator > Mijn Kamers: a "+ Nieuwe kamer" button under the search field. It
// presses the hotel's own "Maak kamer" button at the bottom, which dark mode leaves out.
(function() {
  if (window.__ghk_uit && window.__ghk_uit('buildmode')) return; // hidden in the menu = off
  if (window.__ghk_nieuwekamer) return;
  window.__ghk_nieuwekamer = true;

  function tick() {
    const nav = document.querySelector('.nitro-navigator');
    if (!nav) return;
    const make = nav.querySelector('.extra .create');
    const tabs = nav.querySelectorAll('.nitro-card-tabs > *, .menu > *');
    const mine = Array.from(tabs).some(function(t) { return /\bactive\b/.test(t.className) && /^\s*Mijn Kamers/i.test(t.textContent); });
    let btn = nav.querySelector('.ghk-nieuwekamer');
    if (!mine || !make) { if (btn) btn.remove(); return; }
    const field = nav.querySelector('.content-area input[type=text], .content-area input:not([type])');
    const row = field && field.closest('.content-area > *');
    if (!row) return;
    if (btn && btn.previousElementSibling === row) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary btn-sm ghk-nieuwekamer';
      btn.textContent = '+ Nieuwe kamer';
      btn.style.cssText = 'flex-shrink:0;width:100%';
      btn.addEventListener('click', function() {
        const b = document.querySelector('.nitro-navigator .extra .create');
        if (b) b.click();
      });
    }
    row.after(btn);
  }
  setInterval(tick, 250);
})();

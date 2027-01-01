const $ = (i) => document.getElementById(i);
chrome.tabs.getCurrent((t) => { if (t) document.body.classList.add('vol'); }); // a tab, not the popup
let S = null, bezig = '', zeker = false;
function toon() {
  const b = bezig || (S && S.busy);
  for (const i of ['ander', 'knop', 'land']) $(i).disabled = !!b || !S;
  if (!S) {
    $('staat').textContent = 'Scanner is dicht'; $('staat').className = 'uit'; $('ip').textContent = '';
    $('fout').textContent = 'Geen internet in dit venster. Open het opnieuw vanuit de scanner.';
    return;
  }
  $('nr').textContent = 'Venster ' + S.nr;
  $('mb').textContent = S.mb.toLocaleString('nl-BE') + ' MB via proxy';
  $('staat').textContent = b ? 'Bezig…' : S.on ? (S.ip ? 'Proxy aan' : 'Geen verbinding') : 'Proxy uit';
  $('staat').className = b ? '' : S.on && S.ip ? 'aan' : 'uit';
  $('ip').textContent = b ? '' : S.on ? [S.land, S.ip].filter(Boolean).join(' ') : 'Sites zien je eigen IP';
  $('fout').textContent = b ? '' : zeker ? 'Leet is open in dit venster en ziet dan je eigen IP. Zeker?' : S.error || '';
  $('ander').disabled = $('ander').disabled || !S.on;
  $('knop').textContent = zeker ? 'Ja, zet uit' : S.on ? 'Proxy uitzetten' : 'Proxy aanzetten';
  $('knop').className = zeker ? 'gevaar' : '';
  const l = $('land');
  l.hidden = !S.canCc; l.disabled = l.disabled || !S.on;
  if (!l.options.length) for (const c of _set.landen) l.add(new Option(c.toUpperCase(), c));
  if (document.activeElement !== l || !b) l.value = S.cc;
}
async function doe(pad) {
  bezig = pad; zeker = false; toon();
  try { S = await vraag(pad, true); } catch (e) { S = null; }
  bezig = ''; merk(S); toon();
}
async function kijk() {
  if (bezig) return;
  let n = null;
  try { n = await vraag('/'); } catch (e) { /* scanner closed */ }
  if (bezig) return;
  S = n; merk(S); toon();
}
$('ander').onclick = () => doe('/ip');
$('land').onchange = () => doe('/ip?land=' + $('land').value);
$('knop').onclick = () => {
  if (S.on && S.leet && !zeker) { zeker = true; toon(); return; }
  doe(S.on ? '/uit' : '/aan');
};
kijk(); setInterval(kijk, 3000);

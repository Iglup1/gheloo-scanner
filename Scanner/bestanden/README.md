# ruilwaarde-local-scan

Local vervanger voor `ruilwaarde-proxy-scan` op de VM — die liep via een betaalde residentiële
proxy (curl-impersonate door `dc-us1.redscrape.com`), die sinds kort `407 Proxy Authentication
Required` teruggeeft (credentials geweigerd door de provider zelf, geen Cloudflare-probleem).

Dit script draait in plaats daarvan een echte, ingelogde Chrome via Playwright op je mini PC.
Een echte browser-sessie komt altijd gewoon door Cloudflare heen — geen proxy nodig.

Scant ook meteen **Ecotron** mee: categorieën worden live opgezocht via
`GET /api/value/categories` en op naam gematcht (zie `WANTED_CATEGORIES` in `lib.js`), dus er
hoefde geen Ecotron category-id uitgezocht te worden.

## GUI (aanbevolen)

Dubbelklik `start-gui.vbs` (geen console-venster) of `npm run gui`. Er opent een app-venster
met twee tabbladen:

- **Nieuws & Pokémon** — checkt elke X seconden het nieuws, post nieuwe artikels op Discord en
  herkent bij een *Catch the Pokémon*-artikel het silhouet via pokemonetje.databin.uk. Post
  `@everyone <naam>` op Discord en stuurt de naam na de ingestelde vertraging automatisch in via
  het *Inzendformulier* van het artikel. Testmodus vult het formulier in zonder te versturen.
  Elk artikel wordt maar één keer ingestuurd (`submitted-pokemon.json`).
- **Ruilwaarde** — dezelfde scan als `scan.js`, met start/stop, interval en voortgang.
- **Furni & badges** (`assets.js`) — zoekt elke X uur (standaard 24) naar furni en badges die
  nog niet opgehaald zijn, en zet ze op furnis.databin.uk onder `/assets/furni/<libname>.png`
  en `/assets/badges/<code>.gif` (+ een `index.json` per map). Furni komen uit de `.nitro`-
  bundels en worden in de leet.city-tab zelf uitgepakt en getekend (Cloudflare laat alleen een
  echte browser door). Wat al gedaan is staat in `assets-state.json`, dus elke run doet alleen
  nieuwe; de eerste run doet alles (kan afgebroken en later hervat worden). "Alleen nieuwe vanaf
  nu" markeert alles wat nu bestaat als gezien zonder te downloaden. Upload gaat via
  `tar | ssh` met Git's `ssh.exe` (Windows' eigen OpenSSH weigert de sleutel in OneDrive).

Leet-naam, wachtwoord en optionele pincode vul je in de GUI in; ze worden alleen gebruikt als
de browser uitgelogd blijkt, en staan per Windows-gebruiker in `%LOCALAPPDATA%\gheloo-scanner\profiles`,
buiten deze map. Ook gezien/ingestuurd (`seen-news.json`, `submitted-pokemon.json`,
`pending-pokemon.json`) staat daar, zodat een doorgegeven map die nooit meeneemt. Een map `profiles`
die nog naast `app.js` staat, wordt bij de start eenmalig daarheen verplaatst. Standaard koppelt de
GUI aan je eigen Brave op poort 9222 (zie `--attach` hieronder); de knop "Start Brave met
debug-poort" doet dat voor je als Brave helemaal dicht is.

Bestanden: `app.js` (server + logica), `gui.html` (venster), `lib.js` (gedeeld met `scan.js`),
`run-gui.cmd` (herstart na een crash), `start-gui.vbs` (start zonder console).

**Afsluiten:** het GUI-venster sluiten (of het × bovenaan) stopt alles: watcher, scan, geplande
inzendingen en de tabbladen die de scanner in Brave opende. Je eigen Brave blijft open.

**Storingen:** valt het internet of de Brave-verbinding weg, dan blijft de scanner draaien en
probeert hij elke 30 s opnieuw. Een gevonden Catch-artikel dat nog niet ingestuurd is staat in
`pending-pokemon.json` en wordt na herstel opnieuw geprobeerd (max. 10 keer). Crasht het proces,
dan start `run-gui.cmd` het na 5 s opnieuw; instellingen én of watcher/scan aan stonden worden
onthouden in `config.json` en automatisch hervat.

Debug-opties: `node app.js --port=7791 --no-autoconnect --no-window` draait een testinstantie
naast een lopende GUI.

## Setup (eenmalig)

```
cd ruilwaarde-local-scan
npm install
npx playwright install chromium
```

Twee manieren om aan die "echte browser-sessie" te komen:

### A) `--attach` (aanrader) — je eigen al-open Brave

Geen apart login-profiel, geen losse browser die steeds opnieuw opstart (en dus geen nieuwe
Cloudflare-check elke keer) — het script stuurt een tab in de Brave die je toch al normaal open
hebt staan.

Start Brave zelf één keer per boot met remote debugging aan (maak hier gerust een snelkoppeling
van met deze regel als Target, zodat je 'm gewoon kan dubbelklikken):

```
"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe" --remote-debugging-port=9222
```

Browse gewoon normaal, log in op leet.city zoals je altijd doet, en draai dan:

```
node scan.js --attach --loop
```

Het script maakt er zelf één nieuwe tab bij (niet een tab die je al open had), scant en checkt
nieuws daarin, en sluit aan het einde alleen die ene tab — niet je browser, niet je andere
tabbladen. Discord posten gebeurt sowieso altijd vanuit Node (dit script), nooit vanuit de
browser-pagina zelf, dus dat werkt hierbij hetzelfde als bij optie B.

### B) `--login` (standalone) — los Playwright-profiel

Playwright start en beheert een eigen, apart browserprofiel in `./browser-profile/`, los van
wat je in je dagelijkse browser doet:

```
node scan.js --login
```

Er opent een echt browservenster — log gewoon in op leet.city zoals normaal (inloggen op het
spelaccount is niet eens nodig voor de API's die dit script gebruikt, gewoon laten laden tot er
geen "Just a moment..."-scherm meer staat), kom dan terug naar de terminal en druk Enter. De
sessie wordt opgeslagen in `./browser-profile/` (niet in git, zie `.gitignore`) en hergebruikt
bij elke volgende `node scan.js` (zonder `--login`), headless, geen nieuwe login nodig tenzij de
sessie zelf verloopt.

## Draaien

- Eén keer scannen: `node scan.js [--attach]`
- Continu, elke 30 min (zelfde ritme als de VM): `node scan.js --loop [--attach]`

Voor onbeheerd draaien op de mini PC: zet het commando in een Windows Task Scheduler-taak die
bij opstarten start, of laat 'm gewoon in een terminalvenster openstaan. Bij `--attach` moet
Brave met `--remote-debugging-port=9222` dan natuurlijk al open staan.

## Als de login ooit verloopt (alleen bij `--login`, niet bij `--attach`)

Gewoon opnieuw `node scan.js --login` draaien — dezelfde `browser-profile/` map wordt
overschreven met de nieuwe sessie.

## Nieuws-check tussen scans door (Discord)

Los van de scan-cyclus, 24/7, checkt het script elke 2 minuten `GET /api/news/latest` — ook
gewoon doorlopend tijdens een scan zelf, niet alleen in de pauze ertussen. Een echte JSON-API
(geen login/cookies nodig, maar nog wel
achter Cloudflare, dus alleen bereikbaar via een echte browser-sessie zoals dit script die al
heeft) die de 100 nieuwste artikelen teruggeeft, nieuwste eerst op numeriek id. "Nieuw" =
een id hoger dan het hoogste dat eerder gezien is. Een nieuw artikel wordt gelogd in de
terminal en, als er een bot-token staat ingesteld, doorgestuurd naar een Discord-kanaal via
je eigen bot (niet een webhook — post als `Bot <token>` rechtstreeks naar één specifiek
kanaal-id).

Zet in `ruilwaarde-local-scan/.env` (kopieer `.env.example`, nooit in git — zie `.gitignore`):

```
DISCORD_BOT_TOKEN=...
DISCORD_CHANNEL_ID=...
```

`DISCORD_CHANNEL_ID` is het **kanaal**-id, niet het server-id — rechtsklik het kanaal zelf
(Developer Mode moet aanstaan in Discord-instellingen), niet de server. Zonder `.env` werkt al
de rest gewoon door, nieuwe artikelen worden dan alleen in de terminal gelogd.

Dit posten naar Discord werkt alleen via dit script (Node) — een losse DevTools-console-versie
die in de leet.city-pagina zelf draait kán niet naar Discord posten: Discord's API stuurt geen
CORS-headers terug voor een fetch() vanuit een willekeurige pagina, dus de browser blokkeert dat
zelf (bevestigd live: CORS-error + net::ERR_FAILED, nog voor het bot-token iets kon doen). Dat
is geen bug om op te lossen, gewoon hoe Discord's REST API werkt.

Het laatst geziene artikel-id staat in `seen-news.json` (niet in git) — bij de allereerste run
wordt het huidige hoogste id stil ingeladen als baseline (geen spam van alles wat al bestaat),
maar worden de laatste 3 artikelen wél als preview naar Discord gestuurd zodat je meteen kan
checken of de melding er goed uitziet. Daarna telt alleen een hoger id nog als nieuws.

## "Catch the Pokémon"-artikelen (extra Discord-bericht)

Een nieuws-titel die matcht op `/catch.*pok[eé]mon/i` krijgt, bovenop de normale nieuws-melding
hierboven, een tweede, losse Discord-bericht: het script haalt het volledige artikel op
(`/api/news/id/{id}`), pakt de eerste `<img>` uit de artikel-tekst (het silhouet), laat
`https://pokemonetje.databin.uk/` 'm identificeren — door een extra, tijdelijk tabblad in
dezelfde browser te openen en daarin exact dezelfde matcher-code (`PokeMatch.extract`/`.score`
uit `match.js`, dezelfde `masks.bin`/`data.json`) te draaien die je zou krijgen door 't plaatje
zelf te uploaden — en post dan een bericht met 2 embeds: het silhouet uit het artikel, en de
geïdentificeerde naam + officiële artwork + match-percentage. Die tab wordt na gebruik meteen
weer gesloten, de rest van je browser blijft onaangeroerd. Geen wijzigingen aan de site zelf
nodig — leest alleen z'n al-geladen `DATA`/`DB` uit.

## Sterren farm

Tabblad **Sterren farm**: accounts (naam, wachtwoord, optionele pin) die AFK online blijven.
Elk account draait in een eigen Brave-venster met een eigen profiel (`farm-profiles/<naam>`,
debug-poort 9250 + positie in de lijst) waarin de Gheloo-extensie geladen wordt
(`--load-extension`). Zo zijn meerdere accounts tegelijk ingelogd zonder elkaars login over te
nemen. Per account: inloggen (captcha wordt zo nodig aangeklikt, pin ingevuld), hotel openen,
naar de onthouden AFK-kamer — of er een bouwen met AFK Room Builder (`window.__arb`) en het
kamer-id onthouden. Accounts starten één per één; nieuws/ruilwaarde/assets pauzeren zolang en
daarna wordt het hoofdaccount gecontroleerd. Elke minuut een controle; een client die weg is of
uit zijn kamer gaat, wordt hersteld. Accounts hebben een aan/uit-schakelaar zodat je gegevens
niet hoeft te wissen. Instelling **Map van de Gheloo-extensie**: automatisch gevonden als de
scanner in de gheloo-main map staat, anders invullen (de map met manifest.json).

**Uitval:** elke controle kijkt ook naar de Gheloo-ping van elk account (wordt in elk
farm-profiel automatisch aangezet). Staat die 3 minuten of langer op bevroren, dan logt het
account opnieuw in en gaat het terug naar zijn kamer (andere scanners pauzeren kort, daarna
hoofdaccount gecontroleerd).

**Surfshark VPN:** de Surfshark-extensie én je Surfshark-login worden uit je eigen Brave
gekopieerd naar elk farm-profiel (geen e-mailcode nodig). Elk account verbindt met een eigen
land (1e NL, 2e BE, 3e LU, …) via één klik in Surfshark's eigen venster. Vóór elke login (en bij elke controle) wordt gecontroleerd dat het
account echt via de VPN gaat: land in de toegestane lijst (standaard LU,NL,BE) én een ander IP
dan je eigen thuis-IP. Zo niet: één keer zelf op verbinden klikken in Surfshark, en anders niet
inloggen en een melding tonen.

## Gheloo-layout voor de farm

Tab Sterren farm, "Gheloo-layout": plak de link uit het Gheloo-menu (potlood, Layouts, Link). Elk farm-account opent het
hotel met die indeling; wat erin verborgen is, start niet. Accounts die al draaien laden het hotel bij de volgende controle opnieuw.

- LTD Sniper (met verkenner), AFK Room Builder en ping starten altijd (`NEEDED` in `farm.js`, `__ghk_farm` in `Logger/core/uit.js`).
- LTD-instellingen per account: ook categorie, voorkoop en "Alleen verkennen" (gaat voor als verkenner, koopt niets).
  Pas als je ze in de scanner wijzigt, neemt de scanner ze over; anders blijft wat in het venster van het account staat.
- Test: `python tools/gheloo-test/voorbeelden/scanner-layout-kaal.py` en `node tools/dataverbruik/verkenner-test.mjs`.

## Lege proxy-browsers

Tab Sterren farm, "Lege proxy-browsers", Nieuw venster: een leeg Brave-venster met een eigen IP (`tabs.js`,
knop-extensie in `proxy-extensie/`). Naast de adresbalk: proxy aan/uit, ander IP, land.

- Eigen `-session-` naam per venster, dus nooit het IP van een farm-account. Zelfde nummer = zelfde IP en logins, tot Wissen.
- Proxy stuk = geen internet, nooit stil terug naar je eigen IP. Alleen "Proxy uitzetten" gebruikt je eigen IP.
- Altijd langs je eigen internet (kost geen GB): images.leet.city en Brave's eigen updates en blokkeerlijsten.
- Alleen op de pc zelf, niet via scanner.databin.uk. Scanner dicht = vensters dicht.
- Test: `node tools/dataverbruik/proxy-vensters-test.mjs` (nep-proxy, kost geen GB).

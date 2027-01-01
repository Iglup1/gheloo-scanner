# Gheloo Scanner

- `Scanner/`: dubbelklik `start-gui.vbs`. Uitleg in `Scanner/bestanden/README.md`.
- `Logger/`: de Gheloo-extensie. De scanner vindt deze map zelf; laat `Scanner` en `Logger` naast elkaar staan.

## Op een nieuwe pc

1. Installeer Node.js (LTS) en Brave.
2. Code > Download ZIP, uitpakken.
3. Dubbelklik `Scanner/start-gui.vbs`. De eerste keer duurt het even: er wordt één pakket opgehaald (internet nodig).
4. Meldingen op Discord? Kopieer `Scanner/bestanden/.env.example` naar `.env` en vul hem in.

## Bijwerken

Scanner sluiten en de nieuwe bestanden over de oude map heen kopiëren. De oude map niet weggooien: in
`Scanner/bestanden/farm-profiles` en `.env` staan je logins en je Discord-sleutel. Die staan niet op GitHub.

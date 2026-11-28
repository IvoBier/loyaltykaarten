# Loyaltykaarten

Een kleine PWA om klantenkaarten op je telefoon te bewaren en aan de kassa als barcode of QR-code te tonen.

- Alleen HTML, CSS en vanilla JavaScript, zonder build-stap.
- Gegevens staan alleen op het toestel (IndexedDB). Geen account, geen sync, geen analytics; de Content-Security-Policy staat alleen verzoeken naar de eigen herkomst toe.
- Werkt offline dankzij de service worker (`sw.js`).
- Bibliotheken staan lokaal in `lib/` (zie `lib/LEESMIJ.txt`).

## Wijzigingen uitrollen
De service worker serveert de app eerst uit de cache. Verhoog na elke wijziging `VERSION` in `sw.js`
(bijv. `v1` → `v2`), anders blijft de telefoon de oude versie tonen. Na het uitrollen de app één keer
openen, sluiten en opnieuw openen.

## Lokaal testen
```
python -m http.server 8000
```
en open http://localhost:8000. De camera werkt alleen via HTTPS (of localhost op dezelfde computer).

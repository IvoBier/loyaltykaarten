# Loyaltykaarten

Een kleine PWA om klantenkaarten op je telefoon te bewaren en aan de kassa als barcode of QR-code te tonen,
met de kaarten van winkels in de buurt bovenaan.

- Alleen HTML, CSS en vanilla JavaScript, zonder build-stap.
- Kaarten staan alleen op het toestel (IndexedDB). Geen account, geen sync, geen analytics.
- Werkt offline dankzij de service worker (`sw.js`).
- Bibliotheken staan lokaal in `lib/` (zie `lib/LEESMIJ.txt`).

## Kaarten in de buurt
Staat standaard uit; aanzetten kan in de lijst of onder ⋯ › Instellingen.

1. **Onthouden plekken.** Toon je een kaart langer dan een paar seconden, dan onthoudt de app die plek bij de kaart.
   Ben je daar weer (binnen ongeveer 150 meter), dan staat de kaart bovenaan onder "In de buurt". Per kaart kun je
   een plek weer laten vergeten. Dit gebeurt volledig op het toestel.
2. **Winkels opzoeken via OpenStreetMap** (aparte schakelaar). De app vraagt de openbare Overpass-dienst
   (`overpass-api.de`) welke winkels binnen 250 meter liggen en koppelt die op naam aan je kaarten. Alleen de
   positie gaat mee, afgerond op drie decimalen (ongeveer 100 meter), in de body van het verzoek. Het antwoord
   blijft 30 dagen op het toestel, zodat een bekende plek geen nieuw verzoek kost en ook zonder internet werkt.
   De dienst is regelmatig overbelast; dan meldt de app dat en blijven de onthouden plekken gewoon werken.

Een kaart hoort bij een winkel als alle woorden van de kaartnaam in de winkelnaam of het merk staan, of andersom
("IKEA Family" bij "IKEA", "Albert Heijn" bij "Albert Heijn to go"). Heet de kaart anders dan de winkel
("Bonuskaart"), vul dan bij de kaart onder **Winkels** de winkelnamen in.

De Content-Security-Policy staat alleen verzoeken toe naar de eigen herkomst en naar `overpass-api.de`.

Winkelgegevens: © OpenStreetMap-bijdragers, beschikbaar onder de Open Database License.

## Opbouw
- `nearby.js`: het rekenwerk (afstand, namen koppelen, plekken onthouden, Overpass-vraag en -antwoord), zonder
  scherm of netwerk.
- `tests/index.html`: tests voor `nearby.js`; open de pagina in de browser, het resultaat staat erop.
- `app.js`: scherm, opslag, positie opvragen en het verzoek aan Overpass.

## Wijzigingen uitrollen
De service worker serveert de app eerst uit de cache. Verhoog na elke wijziging `VERSION` in `sw.js`
(bijv. `v1` → `v2`), anders blijft de telefoon de oude versie tonen. Na het uitrollen de app één keer
openen, sluiten en opnieuw openen.

Het versienummer staat in de app naast "Kaarten" en onderaan Instellingen. De app leest het uit de naam
van de cache, dus het komt rechtstreeks uit `VERSION` in `sw.js` en hoeft nergens anders te worden bijgewerkt.
Zet bij elke nieuwe versie wel een regel bovenaan `CHANGELOG` in `app.js`; die lijst is het versieoverzicht
in de app (Instellingen › Versieoverzicht).

## Lokaal testen
```
python -m http.server 8000
```
en open http://localhost:8000. Camera en locatie werken alleen via HTTPS (of localhost op dezelfde computer).

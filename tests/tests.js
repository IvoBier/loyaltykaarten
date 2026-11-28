/* Tests voor nearby.js. Open tests/index.html in de browser; het resultaat staat op de pagina. */
(function () {
  'use strict';
  const N = window.Nearby;
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
  }
  function eq(actual, expected, msg) {
    const a = JSON.stringify(actual), b = JSON.stringify(expected);
    if (a !== b) throw new Error((msg ? msg + ': ' : '') + 'verwacht ' + b + ', kreeg ' + a);
  }
  function ok(v, msg) { if (!v) throw new Error(msg || 'verwacht waar'); }

  const card = (name, extra) => Object.assign({ id: name, name, number: '1', type: 'CODE128' }, extra || {});
  const shop = (name, extra) => Object.assign({ name, lat: 52.16, lon: 4.49, distance: 50 }, extra || {});
  // Stationsplein Leiden als vast testpunt.
  const HERE = { lat: 52.1660, lon: 4.4820, accuracy: 15 };
  const north = (m) => ({ lat: HERE.lat + m / 111320, lon: HERE.lon });

  // ---- tekst ----
  test('tokens: kleine letters, zonder accenten en leestekens', () => {
    eq(N.tokens('Café Zuid!'), ['cafe', 'zuid']);
    eq(N.tokens('Gall & Gall'), ['gall', 'gall']);
  });
  test('tokens: algemene woorden vallen weg', () => {
    eq(N.tokens('IKEA Family'), ['ikea']);
    eq(N.tokens('Bever Card'), ['bever']);
    eq(N.tokens('Museum kaart'), ['museum']);
    eq(N.tokens('De Klantenkaart'), []);
  });

  // ---- kaart bij winkel ----
  test('match: zelfde naam', () => {
    ok(N.matchCard(card('HEMA'), shop('HEMA')));
    ok(N.matchCard(card('Albert Heijn'), shop('Albert Heijn')));
  });
  test('match: winkelnaam is langer dan de kaartnaam', () => {
    ok(N.matchCard(card('Albert Heijn'), shop('Albert Heijn to go')));
    ok(N.matchCard(card('Museum kaart'), shop('Rijksmuseum van Oudheden', { name: 'Museum De Lakenhal' })));
  });
  test('match: kaartnaam is langer dan de winkelnaam', () => {
    ok(N.matchCard(card('IKEA Family'), shop('IKEA')));
    ok(N.matchCard(card('Etos klantenpas extra'), shop('Etos')));
  });
  test('match: via het merk van de winkel', () => {
    ok(N.matchCard(card('Kruidvat'), shop('Drogisterij Stationsweg', { brand: 'Kruidvat' })));
  });
  test('match: via een zoekwoord op de kaart', () => {
    const c = card('Bonuskaart', { keywords: ['Albert Heijn', 'Gall & Gall'] });
    ok(N.matchCard(c, shop('Albert Heijn')));
    ok(N.matchCard(c, shop('Gall & Gall')));
    ok(!N.matchCard(c, shop('Jumbo')));
  });
  test('geen match: andere winkel', () => {
    ok(!N.matchCard(card('HEMA'), shop('Kruidvat')));
    ok(!N.matchCard(card('Air Miles'), shop('Shell')));
  });
  test('geen match: maar één van twee woorden komt overeen', () => {
    ok(!N.matchCard(card('Bibliotheek Leiden'), shop('Bakkerij Leiden')));
    ok(!N.matchCard(card('Perry Sport'), shop('Sport 2000')));
  });
  test('geen match: kaart met alleen algemene woorden, of winkel zonder naam', () => {
    ok(!N.matchCard(card('Klantenkaart'), shop('De Kaart')));
    ok(!N.matchCard(card('HEMA'), shop('')));
  });
  test('geen match op een deel van een woord', () => {
    ok(!N.matchCard(card('Etos'), shop('Metos Keukens')));
  });

  // ---- afstand ----
  test('distance: ongeveer 100 meter naar het noorden', () => {
    const d = N.distance(HERE, north(100));
    ok(Math.abs(d - 100) < 1, 'kreeg ' + d);
  });
  test('roundCoord: drie decimalen', () => {
    eq(N.roundCoord(52.166049, 3), 52.166);
    eq(N.roundCoord(4.48249, 3), 4.482);
  });

  // ---- plekken onthouden ----
  test('addPlace: eerste plek', () => {
    const p = N.addPlace([], HERE, '2026-11-28T10:00:00.000Z');
    eq(p.length, 1);
    eq(p[0].n, 1);
    eq(p[0].last, '2026-11-28T10:00:00.000Z');
  });
  test('addPlace: zelfde plek telt op in plaats van een nieuwe plek', () => {
    let p = N.addPlace([], HERE, 'a');
    p = N.addPlace(p, north(40), 'b');
    eq(p.length, 1);
    eq(p[0].n, 2);
    eq(p[0].last, 'b');
  });
  test('addPlace: andere plek komt erbij', () => {
    let p = N.addPlace([], HERE, 'a');
    p = N.addPlace(p, north(900), 'b');
    eq(p.length, 2);
  });
  test('addPlace: niet meer dan 20 plekken, de oudste valt af', () => {
    let p = [];
    for (let i = 0; i < 25; i++) p = N.addPlace(p, north(i * 1000), 't' + String(i).padStart(2, '0'));
    eq(p.length, 20);
    ok(!p.some((x) => x.last === 't00'), 'oudste hoort weg te zijn');
  });
  test('addPlace: verandert de oorspronkelijke lijst niet', () => {
    const orig = N.addPlace([], HERE, 'a');
    const copy = JSON.stringify(orig);
    N.addPlace(orig, HERE, 'b');
    eq(JSON.stringify(orig), copy);
  });
  test('removePlacesNear: haalt alleen de plek hier weg', () => {
    let p = N.addPlace([], HERE, 'a');
    p = N.addPlace(p, north(900), 'b');
    const left = N.removePlacesNear(p, north(30));
    eq(left.length, 1);
    eq(left[0].last, 'b');
  });
  test('hasPlaceNear', () => {
    const p = N.addPlace([], HERE, 'a');
    ok(N.hasPlaceNear(p, north(60)));
    ok(!N.hasPlaceNear(p, north(600)));
    ok(!N.hasPlaceNear(undefined, HERE));
  });

  // ---- kaarten in de buurt ----
  test('nearbyCards: onthouden plek in de buurt', () => {
    const c = card('Air Miles', { places: N.addPlace([], north(80), 'a') });
    const out = N.nearbyCards([c, card('HEMA')], HERE, []);
    eq(out.map((x) => x.card.name), ['Air Miles']);
    eq(out[0].reason, 'place');
  });
  test('nearbyCards: onthouden plek te ver weg telt niet', () => {
    const c = card('Air Miles', { places: N.addPlace([], north(700), 'a') });
    eq(N.nearbyCards([c], HERE, []).length, 0);
  });
  test('nearbyCards: winkel in de buurt, met naam en afstand', () => {
    const out = N.nearbyCards([card('HEMA'), card('Kruidvat')], HERE, [shop('HEMA', { distance: 120 })]);
    eq(out.map((x) => x.card.name), ['HEMA']);
    eq(out[0].reason, 'shop');
    eq(out[0].shopName, 'HEMA');
    eq(out[0].distance, 120);
  });
  test('nearbyCards: onthouden plekken eerst, daarna winkels op afstand', () => {
    const cards = [
      card('HEMA'),
      card('Kruidvat'),
      card('Air Miles', { places: N.addPlace([], north(20), 'a') })
    ];
    const shops = [shop('HEMA', { distance: 200 }), shop('Kruidvat', { distance: 60 })];
    eq(N.nearbyCards(cards, HERE, shops).map((x) => x.card.name), ['Air Miles', 'Kruidvat', 'HEMA']);
  });
  test('nearbyCards: vaker gebruikte plek gaat voor', () => {
    let often = N.addPlace([], north(50), 'a');
    often = N.addPlace(often, north(50), 'b');
    const cards = [
      card('Eenmaal', { places: N.addPlace([], north(10), 'a') }),
      card('Vaak', { places: often })
    ];
    eq(N.nearbyCards(cards, HERE, []).map((x) => x.card.name), ['Vaak', 'Eenmaal']);
  });
  test('nearbyCards: een kaart komt maar één keer voor, met de dichtstbijzijnde winkel', () => {
    const c = card('Albert Heijn', { places: N.addPlace([], HERE, 'a') });
    const shops = [shop('Albert Heijn', { distance: 180 }), shop('Albert Heijn to go', { distance: 40 })];
    const out = N.nearbyCards([c], HERE, shops);
    eq(out.length, 1);
    eq(out[0].reason, 'place');
    const out2 = N.nearbyCards([card('Albert Heijn')], HERE, shops);
    eq(out2.length, 1);
    eq(out2[0].shopName, 'Albert Heijn to go');
  });
  test('nearbyCards: zonder positie niets', () => {
    eq(N.nearbyCards([card('HEMA')], null, [shop('HEMA')]), []);
  });

  // ---- OpenStreetMap ----
  test('overpassQuery: afgeronde positie en straal, geen exacte positie', () => {
    const q = N.overpassQuery({ lat: 52.166049, lon: 4.48249 }, 250);
    ok(q.includes('around:250,52.166,4.482'), q);
    ok(!q.includes('52.166049'), 'exacte breedtegraad hoort er niet in');
    ok(q.includes('[out:json]'));
  });
  test('parseOverpass: punten en vlakken, afstand, zonder naamloze', () => {
    const json = { elements: [
      { type: 'node', lat: HERE.lat + 100 / 111320, lon: HERE.lon, tags: { name: 'HEMA', shop: 'department_store' } },
      { type: 'way', center: { lat: HERE.lat, lon: HERE.lon }, tags: { name: 'Winkel', brand: 'Kruidvat', shop: 'chemist' } },
      { type: 'node', lat: HERE.lat, lon: HERE.lon, tags: { shop: 'kiosk' } },
      { type: 'node', tags: { name: 'Zonder plek' } }
    ] };
    const shops = N.parseOverpass(json, HERE);
    eq(shops.length, 2);
    eq(shops[0].name, 'Winkel');
    eq(shops[0].brand, 'Kruidvat');
    eq(shops[0].distance, 0);
    eq(shops[1].name, 'HEMA');
    ok(Math.abs(shops[1].distance - 100) <= 1);
  });
  test('parseOverpass: onverwachte invoer geeft een lege lijst', () => {
    eq(N.parseOverpass(null, HERE), []);
    eq(N.parseOverpass({}, HERE), []);
    eq(N.parseOverpass({ elements: 'x' }, HERE), []);
  });

  // ---- zoekwoorden ----
  test('parseKeywords: komma-gescheiden, opgeschoond, zonder dubbele', () => {
    eq(N.parseKeywords(' Albert Heijn, AH to go ,, albert heijn '), ['Albert Heijn', 'AH to go']);
    eq(N.parseKeywords(''), []);
  });

  // ---- uitvoer ----
  const failed = results.filter((r) => !r.ok);
  window.__testResults = { total: results.length, failed: failed.length, failures: failed };
  const out = document.getElementById('out');
  if (out) {
    out.textContent = (failed.length ? failed.length + ' van ' + results.length + ' tests MISLUKT' : 'Alle ' + results.length + ' tests geslaagd') +
      '\n\n' + results.map((r) => (r.ok ? 'ok    ' : 'FOUT  ') + r.name + (r.ok ? '' : '\n        ' + r.error)).join('\n');
  }
})();

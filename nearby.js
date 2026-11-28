/* Kaarten in de buurt: rekenwerk zonder scherm of netwerk, zodat het los te testen is (tests/index.html). */
(function () {
  'use strict';

  const PLACE_RADIUS = 150;   // meter: binnen deze afstand geldt een onthouden plek als "hier"
  const MERGE_RADIUS = 100;   // meter: dichterbij dan dit is het dezelfde plek
  const FORGET_RADIUS = 200;  // meter: "vergeet deze plek" haalt alles binnen deze afstand weg
  const MAX_PLACES = 20;
  const MAX_ACCURACY_BONUS = 100;

  // Woorden die niets zeggen over welke winkel het is.
  const STOPWORDS = new Set(['kaart', 'klantenkaart', 'card', 'pas', 'pasje', 'club', 'member', 'members',
    'family', 'de', 'het', 'een', 'the', 'en', 'van', 'mijn', 'my']);

  /** Kleine letters, zonder accenten. */
  function fold(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  }

  /** Losse woorden van een naam, zonder leestekens en zonder nietszeggende woorden. */
  function tokens(s) {
    return fold(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOPWORDS.has(w));
  }

  function allIn(words, set) {
    return words.length > 0 && words.every((w) => set.has(w));
  }

  /** Hoort deze kaart bij deze winkel? Vergelijkt hele woorden van naam, zoekwoorden, winkelnaam en merk. */
  function matchCard(card, shop) {
    const shopName = tokens(shop && shop.name);
    const shopBrand = tokens(shop && shop.brand);
    const shopAll = new Set(shopName.concat(shopBrand, tokens(shop && shop.operator)));
    if (shopAll.size === 0) return false;
    const phrases = [card.name].concat(Array.isArray(card.keywords) ? card.keywords : []).map(tokens);
    return phrases.some((p) => {
      if (p.length === 0) return false;
      if (allIn(p, shopAll)) return true;            // "Albert Heijn" in "Albert Heijn to go"
      const mine = new Set(p);
      return allIn(shopName, mine) || allIn(shopBrand, mine); // "IKEA" in "IKEA Family"
    });
  }

  /** Afstand in meters tussen twee punten {lat, lon}. */
  function distance(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function roundCoord(x, decimals) {
    const f = Math.pow(10, decimals);
    return Math.round(x * f) / f;
  }

  function validPlaces(places) {
    return (Array.isArray(places) ? places : []).filter((p) => p && typeof p.lat === 'number' && typeof p.lon === 'number');
  }

  /** Voegt de plek toe of telt hem op bij een bestaande plek vlakbij. Geeft een nieuwe lijst terug. */
  function addPlace(places, pos, nowIso) {
    const list = validPlaces(places).map((p) => Object.assign({}, p));
    const here = { lat: roundCoord(pos.lat, 5), lon: roundCoord(pos.lon, 5) };
    const near = list.filter((p) => distance(p, here) <= MERGE_RADIUS).sort((a, b) => distance(a, here) - distance(b, here))[0];
    if (near) {
      near.n = (near.n || 1) + 1;
      near.last = nowIso;
    } else {
      list.push({ lat: here.lat, lon: here.lon, n: 1, last: nowIso });
    }
    if (list.length > MAX_PLACES) {
      list.sort((a, b) => String(a.last) < String(b.last) ? -1 : 1);
      list.splice(0, list.length - MAX_PLACES);
    }
    return list;
  }

  function removePlacesNear(places, pos) {
    return validPlaces(places).filter((p) => distance(p, pos) > FORGET_RADIUS);
  }

  function placeRadius(pos) {
    return PLACE_RADIUS + Math.min(MAX_ACCURACY_BONUS, Math.max(0, pos.accuracy || 0));
  }

  function hasPlaceNear(places, pos) {
    const r = placeRadius(pos);
    return validPlaces(places).some((p) => distance(p, pos) <= r);
  }

  /**
   * Welke kaarten horen bij deze plek? Eerst kaarten die hier eerder getoond zijn (vaakst gebruikt eerst),
   * daarna kaarten van winkels in de buurt (dichtstbijzijnde eerst). Elke kaart hoogstens één keer.
   */
  function nearbyCards(cards, pos, shops) {
    if (!pos) return [];
    const r = placeRadius(pos);
    const byPlace = [], byShop = [];
    (cards || []).forEach((card) => {
      const near = validPlaces(card.places)
        .map((p) => ({ n: p.n || 1, d: distance(p, pos) }))
        .filter((p) => p.d <= r)
        .sort((a, b) => b.n - a.n || a.d - b.d)[0];
      if (near) {
        byPlace.push({ card, reason: 'place', distance: Math.round(near.d), n: near.n });
        return;
      }
      const shop = (shops || []).filter((s) => matchCard(card, s)).sort((a, b) => a.distance - b.distance)[0];
      if (shop) byShop.push({ card, reason: 'shop', distance: shop.distance, shopName: shop.name || shop.brand });
    });
    byPlace.sort((a, b) => b.n - a.n || a.distance - b.distance);
    byShop.sort((a, b) => a.distance - b.distance);
    return byPlace.concat(byShop);
  }

  /** Vraag voor de Overpass-dienst van OpenStreetMap. De positie wordt afgerond op drie decimalen (ongeveer 100 m). */
  function overpassQuery(pos, radius) {
    const at = 'around:' + radius + ',' + roundCoord(pos.lat, 3) + ',' + roundCoord(pos.lon, 3);
    return '[out:json][timeout:10];(' +
      'nwr(' + at + ')[shop][name];' +
      'nwr(' + at + ')[amenity~"^(fuel|pharmacy|restaurant|cafe|fast_food|library|cinema|theatre|car_wash)$"][name];' +
      'nwr(' + at + ')[leisure~"^(fitness_centre|sports_centre|playground|swimming_pool)$"][name];' +
      'nwr(' + at + ')[tourism~"^(museum|attraction|zoo|theme_park)$"][name];' +
      ');out center tags 150;';
  }

  /** Antwoord van Overpass omzetten naar winkels met afstand tot de eigen positie, dichtstbijzijnde eerst. */
  function parseOverpass(json, pos) {
    const els = json && Array.isArray(json.elements) ? json.elements : [];
    const shops = [];
    els.forEach((el) => {
      if (!el || !el.tags) return;
      const lat = typeof el.lat === 'number' ? el.lat : el.center && el.center.lat;
      const lon = typeof el.lon === 'number' ? el.lon : el.center && el.center.lon;
      const name = el.tags.name || '', brand = el.tags.brand || '';
      if (typeof lat !== 'number' || typeof lon !== 'number' || (!name && !brand)) return;
      shops.push({ name, brand, operator: el.tags.operator || '', lat, lon, distance: Math.round(distance(pos, { lat, lon })) });
    });
    return shops.sort((a, b) => a.distance - b.distance);
  }

  /** "Albert Heijn, AH to go" -> ['Albert Heijn', 'AH to go'] */
  function parseKeywords(text) {
    const seen = new Set(), out = [];
    String(text || '').split(',').forEach((k) => {
      const v = k.trim().slice(0, 60), key = fold(v);
      if (!v || seen.has(key)) return;
      seen.add(key);
      out.push(v);
    });
    return out.slice(0, 10);
  }

  window.Nearby = {
    fold, tokens, matchCard, distance, roundCoord,
    addPlace, removePlacesNear, hasPlaceNear, nearbyCards,
    overpassQuery, parseOverpass, parseKeywords
  };
})();

/* Loyaltykaarten — alles blijft lokaal op dit toestel (IndexedDB). */
(function () {
  'use strict';

  // ---------- Constanten ----------
  const TYPES = {
    EAN13:   { label: 'EAN-13',   numeric: true },
    EAN8:    { label: 'EAN-8',    numeric: true },
    UPC:     { label: 'UPC-A',    numeric: true },
    CODE128: { label: 'Code 128', numeric: false },
    CODE39:  { label: 'Code 39',  numeric: false },
    ITF:     { label: 'ITF',      numeric: true },
    codabar: { label: 'Codabar',  numeric: false },
    QR:      { label: 'QR-code',  numeric: false }
  };
  const COLORS = ['#0f766e', '#1d4ed8', '#0284c7', '#7c3aed', '#be123c', '#e30613',
                  '#ea580c', '#ca8a04', '#15803d', '#0f172a'];
  const DEFAULT_COLOR = COLORS[0];
  // ZXing-formaatnaam -> ons type
  const ZXING_MAP = {
    EAN_13: 'EAN13', EAN_8: 'EAN8', UPC_A: 'UPC', CODE_128: 'CODE128',
    CODE_39: 'CODE39', ITF: 'ITF', CODABAR: 'codabar', QR_CODE: 'QR'
  };

  if (window.qrcode && qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  }

  const $ = (sel) => document.querySelector(sel);

  // ---------- IndexedDB ----------
  const DB_NAME = 'loyaltykaarten';
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function tx(store, mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      const r = fn(s);
      if (r && 'onsuccess' in r) r.onsuccess = () => { result = r.result; };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const db = {
    all: () => tx('cards', 'readonly', (s) => s.getAll()),
    get: (id) => tx('cards', 'readonly', (s) => s.get(id)),
    put: (card) => tx('cards', 'readwrite', (s) => s.put(card)),
    del: (id) => tx('cards', 'readwrite', (s) => s.delete(id)),
    putMany: (cards) => tx('cards', 'readwrite', (s) => { cards.forEach((c) => s.put(c)); }),
    getMeta: async (key) => { const r = await tx('meta', 'readonly', (s) => s.get(key)); return r ? r.value : undefined; },
    setMeta: (key, value) => tx('meta', 'readwrite', (s) => s.put({ key, value }))
  };

  // ---------- Hulpfuncties ----------
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function isHexColor(c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c); }

  function textColorFor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.6 ? '#111827' : '#ffffff';
  }

  function normalizeNumber(number, type) {
    let v = String(number || '').trim();
    if (TYPES[type] && TYPES[type].numeric) v = v.replace(/[\s-]/g, '');
    return v;
  }

  function formatDate(iso) {
    try {
      return new Date(iso).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) { return iso; }
  }

  /** Tekent de code in container. Geeft true terug als het lukte. */
  function renderCode(container, number, type, opts) {
    opts = opts || {};
    container.textContent = '';
    container.classList.remove('is-qr', 'is-bar');
    if (!number) return false;

    if (type === 'QR') {
      try {
        const qr = qrcode(0, 'M');
        qr.addData(number, 'Byte');
        qr.make();
        container.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 16, scalable: true });
        container.classList.add('is-qr');
        return true;
      } catch (e) {
        return false;
      }
    }

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    let ok = true;
    try {
      JsBarcode(svg, number, {
        format: type,
        displayValue: false,
        background: '#ffffff',
        lineColor: '#000000',
        margin: opts.small ? 6 : 14,
        width: opts.small ? 2 : 3,
        height: opts.small ? 70 : 140,
        valid: (v) => { ok = v; }
      });
    } catch (e) {
      ok = false;
    }
    if (!ok) return false;
    container.appendChild(svg);
    container.classList.add('is-bar');
    return true;
  }

  function invalidMessage(type) {
    switch (type) {
      case 'EAN13': return 'Dit is geen geldige EAN-13: 12 of 13 cijfers met een kloppend controlecijfer. Probeer anders Code 128.';
      case 'EAN8': return 'Dit is geen geldige EAN-8: 7 of 8 cijfers. Probeer anders Code 128.';
      case 'UPC': return 'Dit is geen geldige UPC-A: 11 of 12 cijfers. Probeer anders Code 128.';
      case 'ITF': return 'ITF vraagt een even aantal cijfers. Probeer anders Code 128.';
      case 'CODE39': return 'Code 39 kent alleen hoofdletters, cijfers en - . $ / + % en spatie.';
      case 'codabar': return 'Codabar kent alleen cijfers en - $ : / . +, eventueel met A–D als begin- en eindteken.';
      default: return 'Met dit nummer en type kan geen code worden gemaakt.';
    }
  }

  // ---------- Routing ----------
  const views = ['list', 'show', 'form', 'backup', 'share', 'versions'];
  let current = { view: null, id: null };

  function go(hash, replace) {
    if (replace) location.replace(hash); else location.hash = hash;
  }

  function parseHash() {
    const h = (location.hash || '#/').replace(/^#/, '');
    let m;
    if (h === '/nieuw') return { view: 'form', id: null };
    if ((m = h.match(/^\/kaart\/(.+)$/))) return { view: 'show', id: decodeURIComponent(m[1]) };
    if ((m = h.match(/^\/bewerk\/(.+)$/))) return { view: 'form', id: decodeURIComponent(m[1]) };
    if (h === '/backup') return { view: 'backup', id: null };
    if (h === '/delen') return { view: 'share', id: null };
    if (h === '/versies') return { view: 'versions', id: null };
    return { view: 'list', id: null };
  }

  async function route() {
    stopScan();
    releaseWakeLock();
    const r = parseHash();
    current = r;
    views.forEach((v) => { $('#view-' + v).hidden = v !== r.view; });
    window.scrollTo(0, 0);
    try {
      if (r.view === 'list') await showList();
      else if (r.view === 'show') await showCard(r.id);
      else if (r.view === 'form') await showForm(r.id);
      else if (r.view === 'backup') await showBackup();
      else if (r.view === 'share') await showShare();
      else if (r.view === 'versions') showVersions();
    } catch (e) {
      console.error(e);
      alert('Er ging iets mis: ' + (e && e.message ? e.message : e));
    }
  }

  // ---------- Lijst ----------
  let listRun = 0;         // telt elke opbouw van de lijst; een locatie-antwoord voor een oudere opbouw wordt genegeerd
  let nearbyShown = false; // staat de sectie "In de buurt" aan voor deze opbouw?

  function makeTile(c, metaText) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card-tile';
    const color = isHexColor(c.color) ? c.color : DEFAULT_COLOR;
    btn.style.background = color;
    btn.style.color = textColorFor(color);
    btn.dataset.id = c.id;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = c.name;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = metaText;
    btn.append(name, meta);
    btn.addEventListener('click', () => go('#/kaart/' + encodeURIComponent(c.id)));
    li.appendChild(btn);
    return li;
  }

  async function showList() {
    const run = ++listRun;
    const cards = (await db.all()).sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }));
    const ul = $('#card-list');
    ul.textContent = '';
    cards.forEach((c) => {
      const li = makeTile(c, TYPES[c.type] ? TYPES[c.type].label : c.type);
      li.dataset.search = [c.name, c.number].concat(c.keywords || []).map(foldText).join('\n');
      ul.appendChild(li);
    });
    $('#empty').hidden = cards.length > 0;
    // Zoeken heeft pas zin bij meer dan één kaart; elke keer met een lege zoekbalk beginnen.
    $('#search').hidden = cards.length < 2;
    $('#f-search').value = '';
    $('#nearby-list').textContent = '';
    setNearbyStatus('');
    nearbyShown = false;
    applyFilter();
    const lastBackup = await db.getMeta('lastBackup');
    $('#backup-hint').hidden = !(cards.length > 0 && !lastBackup);
    const locEnabled = await db.getMeta('locEnabled');
    if (run !== listRun) return;
    // Zolang er nog niet gekozen is: één keer aanbieden.
    $('#loc-offer').hidden = !(cards.length > 0 && locEnabled === undefined && geoSupported());
    if (locEnabled && cards.length > 0) updateNearby(cards, run);
  }

  // ---------- In de buurt ----------
  const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
  const SHOP_RADIUS = 250;          // meter
  const FIX_MAX_AGE = 60 * 1000;    // een positie is een minuut bruikbaar
  const SHOPS_MAX_AGE = 30 * 24 * 60 * 60 * 1000; // gevonden winkels zijn 30 dagen bruikbaar
  const SHOPS_MAX_TILES = 40;                     // zoveel plekken worden bewaard, de oudste vallen af
  const OVERPASS_TIMEOUT = 7000;                  // milliseconden per poging
  let lastFix = null;   // { pos: { lat, lon, accuracy }, at }
  let shopTiles = null; // { '52.161,4.491': { at, shops } }, bewaard op het toestel

  function geoSupported() {
    return 'geolocation' in navigator && window.isSecureContext;
  }

  /** Geeft { pos } of { pos: null, message }. Vraagt de eerste keer om toestemming. */
  function getPosition() {
    if (lastFix && Date.now() - lastFix.at < FIX_MAX_AGE) return Promise.resolve({ pos: lastFix.pos });
    if (!geoSupported()) {
      return Promise.resolve({ pos: null, message: 'Locatie is in deze browser niet beschikbaar.' });
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition((p) => {
        const pos = { lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy };
        lastFix = { pos, at: Date.now() };
        resolve({ pos });
      }, (err) => {
        const denied = err && err.code === 1;
        resolve({
          pos: null,
          message: denied
            ? 'Geen toestemming voor locatie. Sta locatie toe voor deze app in de instellingen van je telefoon of browser.'
            : 'Locatie niet gevonden. Probeer het opnieuw, liefst buiten of bij een raam.'
        });
      }, { enableHighAccuracy: true, timeout: 10000, maximumAge: FIX_MAX_AGE });
    });
  }

  // Gevonden winkels worden per afgerond punt (ongeveer 100 m) op het toestel bewaard. De openbare
  // kaartdienst is vaak druk; zo hoeft de app hem per plek maar af en toe te vragen en werkt een
  // bekende plek ook zonder internet.
  function shopKey(pos) {
    return Nearby.roundCoord(pos.lat, 3) + ',' + Nearby.roundCoord(pos.lon, 3);
  }

  async function loadShopTiles() {
    if (!shopTiles) shopTiles = (await db.getMeta('shopTiles')) || {};
    return shopTiles;
  }

  /** Bewaarde winkels voor deze plek: { shops, fresh } of null. Afstanden gelden vanaf de huidige positie. */
  async function storedShops(pos) {
    const tile = (await loadShopTiles())[shopKey(pos)];
    if (!tile || !Array.isArray(tile.shops)) return null;
    const shops = tile.shops
      .map((s) => Object.assign({}, s, { distance: Math.round(Nearby.distance(pos, s)) }))
      .sort((a, b) => a.distance - b.distance);
    return { shops, fresh: Date.now() - tile.at < SHOPS_MAX_AGE };
  }

  async function storeShops(pos, shops) {
    const tiles = await loadShopTiles();
    tiles[shopKey(pos)] = {
      at: Date.now(),
      shops: shops.map((s) => ({ name: s.name, brand: s.brand, operator: s.operator, lat: s.lat, lon: s.lon }))
    };
    Object.keys(tiles).sort((a, b) => tiles[b].at - tiles[a].at).slice(SHOPS_MAX_TILES).forEach((k) => { delete tiles[k]; });
    await db.setMeta('shopTiles', tiles);
  }

  async function clearShopTiles() {
    shopTiles = {};
    await db.setMeta('shopTiles', {});
  }

  /**
   * Vraagt OpenStreetMap welke winkels in de buurt liggen. Alleen de afgeronde positie gaat mee, in de body.
   * Eén herkansing, omdat de dienst bij drukte direct "probeer het zo opnieuw" antwoordt.
   */
  async function fetchShops(pos) {
    const body = new URLSearchParams({ data: Nearby.overpassQuery(pos, SHOP_RADIUS) });
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 1500));
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), OVERPASS_TIMEOUT);
      try {
        const res = await fetch(OVERPASS_URL, {
          method: 'POST',
          body,
          signal: ctrl.signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          cache: 'no-store'
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const shops = Nearby.parseOverpass(await res.json(), pos);
        await storeShops(pos, shops);
        return shops;
      } catch (e) {
        lastError = e;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  function formatDistance(m) {
    if (m < 1000) return Math.max(10, Math.round(m / 10) * 10) + ' m';
    return (Math.round(m / 100) / 10).toLocaleString('nl-NL') + ' km';
  }

  function setNearbyStatus(text, canRetry) {
    $('#nearby-status-text').textContent = text;
    $('#nearby-status').hidden = !text;
    $('#btn-nearby-retry').hidden = !canRetry;
  }

  function renderNearby(cards, pos, shops, statusText, canRetry) {
    const found = Nearby.nearbyCards(cards, pos, shops);
    const ul = $('#nearby-list');
    ul.textContent = '';
    found.forEach((f) => {
      const meta = f.reason === 'place' ? 'Eerder hier gebruikt' : f.shopName + ' · ' + formatDistance(f.distance);
      ul.appendChild(makeTile(f.card, meta));
    });
    setNearbyStatus(statusText || (found.length ? '' : 'Geen kaarten voor deze plek.'), canRetry);
  }

  /** Vult "In de buurt": eerst de onthouden plekken, daarna (als dat aan staat) de winkels van OpenStreetMap. */
  async function updateNearby(cards, run) {
    const stale = () => run !== listRun || current.view !== 'list';
    nearbyShown = true;
    setNearbyStatus('Locatie zoeken…');
    applyFilter();
    const fix = await getPosition();
    if (stale()) return;
    if (!fix.pos) { setNearbyStatus(fix.message, true); return; }
    const pos = fix.pos;
    const osm = await db.getMeta('osmEnabled');
    if (stale()) return;
    if (!osm) { renderNearby(cards, pos, [], ''); return; }

    // Eerst wat al bekend is voor deze plek; alleen opnieuw vragen als dat ontbreekt of verouderd is.
    const stored = await storedShops(pos);
    if (stale()) return;
    const known = stored ? stored.shops : [];
    if (stored && stored.fresh) { renderNearby(cards, pos, known, ''); return; }
    renderNearby(cards, pos, known, 'Winkels in de buurt zoeken…');
    let shops;
    try {
      shops = await fetchShops(pos);
    } catch (e) {
      if (!stale()) {
        renderNearby(cards, pos, known, navigator.onLine === false
          ? 'Geen internet: winkels opzoeken lukt nu niet.'
          : 'Winkels opzoeken lukte niet; de kaartdienst is druk.', true);
      }
      return;
    }
    if (!stale()) renderNearby(cards, pos, shops, '');
  }

  // Kleine letters en zonder accenten, zodat "hema" ook "HEMA" en "cafe" ook "Café" vindt.
  const foldText = Nearby.fold;

  /** Toont alleen de kaarten waarvan naam of nummer alle zoekwoorden bevat. Geeft de zichtbare tegels terug. */
  function applyFilter() {
    const words = foldText($('#f-search').value).split(/\s+/).filter(Boolean);
    const items = Array.from($('#card-list').children);
    const visible = [];
    items.forEach((li) => {
      const hit = words.every((w) => li.dataset.search.includes(w));
      li.hidden = !hit;
      if (hit) visible.push(li);
    });
    $('#btn-search-clear').hidden = words.length === 0;
    $('#no-results').hidden = !(items.length > 0 && visible.length === 0);
    // Tijdens het zoeken alleen de zoekresultaten tonen, zonder de sectie "In de buurt".
    const sections = nearbyShown && words.length === 0 && items.length > 0;
    $('#nearby').hidden = !sections;
    $('#all-title').hidden = !sections;
    return visible;
  }

  // ---------- Kaart tonen ----------
  let showRun = 0; // telt elke keer dat een kaart getoond wordt

  async function showCard(id) {
    const run = ++showRun;
    const card = await db.get(id);
    if (!card) { go('#/', true); return; }
    $('#show-name').textContent = card.name;
    $('#show-number').textContent = card.number;
    const ok = renderCode($('#show-code'), card.number, card.type, {});
    $('#show-error').hidden = ok;
    if (!ok) $('#show-error').textContent = invalidMessage(card.type);
    $('#btn-edit').onclick = () => go('#/bewerk/' + encodeURIComponent(card.id));
    setPlaceLine('', null);
    requestWakeLock();
    if (await db.getMeta('locEnabled')) learnPlace(card.id, run);
  }

  // ---------- Plekken onthouden ----------
  const LEARN_DELAY = 3000;              // een kaart die meteen weer dicht gaat telt niet
  const LEARN_MAX_ACCURACY = 150;        // meter: bij een vagere positie niets onthouden
  const LEARN_ONCE_PER = 60 * 60 * 1000; // dezelfde plek telt hoogstens één keer per uur
  const BLOCK_RADIUS = 200;              // meter rond een vergeten plek waar niets meer onthouden wordt

  function setPlaceLine(text, onForget) {
    $('#show-place').hidden = !text;
    $('#show-place-text').textContent = text;
    $('#btn-place-forget').hidden = !onForget;
    $('#btn-place-forget').onclick = onForget || null;
  }

  /** Onthoudt dat deze kaart op deze plek getoond is, zodat hij hier voortaan bovenaan komt. */
  async function learnPlace(id, run) {
    const stale = () => run !== showRun || current.view !== 'show' || current.id !== id;
    const fix = await getPosition();
    if (stale() || !fix.pos || fix.pos.accuracy > LEARN_MAX_ACCURACY) return;
    await new Promise((resolve) => setTimeout(resolve, LEARN_DELAY));
    if (stale()) return;
    const card = await db.get(id);
    if (!card || stale()) return;
    const pos = fix.pos;
    if ((card.noPlaces || []).some((p) => Nearby.distance(p, pos) <= BLOCK_RADIUS)) return;
    const justCounted = (card.places || []).some((p) =>
      Nearby.distance(p, pos) <= 100 && Date.now() - Date.parse(p.last) < LEARN_ONCE_PER);
    if (!justCounted) {
      card.places = Nearby.addPlace(card.places, pos, new Date().toISOString());
      await db.put(card);
      if (stale()) return;
    }
    setPlaceLine('Deze plek is onthouden voor deze kaart.', () => forgetPlace(id, pos));
  }

  /** Haalt deze plek weg bij de kaart en onthoudt hem hier ook niet opnieuw. */
  async function forgetPlace(id, pos) {
    const card = await db.get(id);
    if (!card) return;
    card.places = Nearby.removePlacesNear(card.places, pos);
    card.noPlaces = (card.noPlaces || [])
      .concat({ lat: Nearby.roundCoord(pos.lat, 5), lon: Nearby.roundCoord(pos.lon, 5) })
      .slice(-10);
    await db.put(card);
    if (current.view === 'show' && current.id === id) {
      setPlaceLine('Deze plek wordt voor deze kaart niet meer gebruikt.', null);
    }
  }

  // Scherm aan laten zolang een kaart getoond wordt (waar ondersteund).
  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    } catch (e) { /* niet ondersteund of geweigerd: geen probleem */ }
  }
  function releaseWakeLock() {
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && current.view === 'show') requestWakeLock();
  });

  // ---------- Formulier ----------
  let editing = null; // bestaande kaart of null
  let selectedColor = DEFAULT_COLOR;

  function buildSwatches() {
    const wrap = $('#f-colors');
    wrap.textContent = '';
    COLORS.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', 'Kleur ' + c);
      b.dataset.color = c;
      b.addEventListener('click', () => selectColor(c));
      wrap.appendChild(b);
    });
  }

  function selectColor(c) {
    selectedColor = c;
    document.querySelectorAll('.swatch').forEach((s) => {
      s.setAttribute('aria-checked', s.dataset.color === c ? 'true' : 'false');
    });
  }

  function updateInputMode() {
    const type = $('#f-type').value;
    $('#f-number').setAttribute('inputmode', TYPES[type] && TYPES[type].numeric ? 'numeric' : 'text');
  }

  function updatePreview() {
    const type = $('#f-type').value;
    const number = normalizeNumber($('#f-number').value, type);
    const err = $('#f-error');
    if (!number) { $('#f-preview').textContent = ''; err.hidden = true; return true; }
    const ok = renderCode($('#f-preview'), number, type, { small: true });
    err.hidden = ok;
    if (!ok) err.textContent = invalidMessage(type);
    return ok;
  }

  async function showForm(id) {
    editing = id ? await db.get(id) : null;
    if (id && !editing) { go('#/', true); return; }
    $('#form-title').textContent = editing ? 'Kaart bewerken' : 'Kaart toevoegen';
    $('#f-name').value = editing ? editing.name : '';
    $('#f-number').value = editing ? editing.number : '';
    $('#f-type').value = editing ? editing.type : 'EAN13';
    $('#f-keywords').value = editing && Array.isArray(editing.keywords) ? editing.keywords.join(', ') : '';
    selectColor(editing && isHexColor(editing.color) ? editing.color : DEFAULT_COLOR);
    $('#btn-delete').hidden = !editing;
    $('#f-error').hidden = true;
    updateInputMode();
    updatePreview();
  }

  async function saveForm(e) {
    e.preventDefault();
    const name = $('#f-name').value.trim();
    const type = $('#f-type').value;
    const number = normalizeNumber($('#f-number').value, type);
    const err = $('#f-error');
    if (!name) { err.textContent = 'Vul een naam in.'; err.hidden = false; $('#f-name').focus(); return; }
    if (!number) { err.textContent = 'Vul een nummer in of scan de kaart.'; err.hidden = false; $('#f-number').focus(); return; }
    if (!TYPES[type]) { err.textContent = 'Kies een type code.'; err.hidden = false; return; }
    if (!updatePreview()) { err.hidden = false; return; }

    const now = new Date().toISOString();
    const card = {
      id: editing ? editing.id : newId(),
      name, number, type,
      color: selectedColor,
      createdAt: editing ? editing.createdAt : now,
      updatedAt: now
    };
    const keywords = Nearby.parseKeywords($('#f-keywords').value);
    if (keywords.length) card.keywords = keywords;
    // Onthouden en vergeten plekken horen bij de kaart en blijven bij bewerken staan.
    if (editing && Array.isArray(editing.places)) card.places = editing.places;
    if (editing && Array.isArray(editing.noPlaces)) card.noPlaces = editing.noPlaces;
    await db.put(card);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    go('#/kaart/' + encodeURIComponent(card.id), true);
  }

  async function deleteCard() {
    if (!editing) return;
    if (!confirm('Kaart "' + editing.name + '" verwijderen? Dit kan niet ongedaan worden gemaakt.')) return;
    await db.del(editing.id);
    go('#/', true);
  }

  function cancelForm() {
    if (editing) go('#/kaart/' + encodeURIComponent(editing.id), true);
    else go('#/', true);
  }

  // ---------- Scannen ----------
  let reader = null;
  let zxingLoading = null;

  function loadZxing() {
    if (window.ZXing) return Promise.resolve();
    if (zxingLoading) return zxingLoading;
    zxingLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'lib/zxing.min.js';
      s.onload = () => resolve();
      s.onerror = () => { zxingLoading = null; reject(new Error('Scanner kon niet worden geladen.')); };
      document.head.appendChild(s);
    });
    return zxingLoading;
  }

  function scanError(msg) {
    stopScan();
    const err = $('#f-error');
    err.textContent = msg;
    err.hidden = false;
    $('#f-number').focus();
  }

  // Eigen scanlus: elk frame op een canvas van de actuele videogrootte tekenen en
  // met ZXing decoderen. (De ingebouwde videolus van ZXing onthoudt de eerste
  // framegrootte en mist codes als de camera daarna van resolutie wisselt.)
  async function startScan() {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      scanError('De camera werkt alleen via HTTPS. Typ het nummer in.');
      return;
    }
    $('#scanner').hidden = false;
    $('#scan-msg').textContent = 'Camera starten…';
    const session = {};
    reader = session;
    try {
      await loadZxing();
      const F = ZXing.BarcodeFormat;
      const hints = new Map();
      hints.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [
        F.EAN_13, F.EAN_8, F.UPC_A, F.CODE_128, F.CODE_39, F.ITF, F.CODABAR, F.QR_CODE
      ]);
      hints.set(ZXing.DecodeHintType.TRY_HARDER, true);
      const mfr = new ZXing.MultiFormatReader();
      mfr.setHints(hints);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      if (reader !== session) { stream.getTracks().forEach((t) => t.stop()); return; } // al geannuleerd
      const video = $('#scan-video');
      video.setAttribute('playsinline', '');
      video.muted = true;
      video.srcObject = stream;
      await video.play().catch(() => {});
      $('#scan-msg').textContent = 'Richt de camera op de barcode of QR-code.';

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (reader !== session) return;
        const w = video.videoWidth, h = video.videoHeight;
        if (video.readyState >= 2 && w && h) {
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
          ctx.drawImage(video, 0, 0, w, h);
          try {
            const source = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
            const result = mfr.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(source)));
            onScanResult(result);
            return;
          } catch (e) {
            // geen code in dit frame: gewoon doorgaan
          }
        }
        session.timer = setTimeout(tick, 200);
      };
      tick();
    } catch (e) {
      const name = e && e.name;
      if (name === 'NotAllowedError') scanError('Geen toegang tot de camera. Typ het nummer in, of sta cameratoegang toe in Instellingen.');
      else if (name === 'NotFoundError' || name === 'OverconstrainedError') scanError('Geen camera gevonden. Typ het nummer in.');
      else scanError('Scannen lukt niet (' + (e && e.message ? e.message : e) + '). Typ het nummer in.');
    }
  }

  function onScanResult(result) {
    const fmt = ZXing.BarcodeFormat[result.getBarcodeFormat()];
    $('#f-number').value = result.getText();
    $('#f-type').value = ZXING_MAP[fmt] || 'CODE128';
    if (navigator.vibrate) navigator.vibrate(60);
    stopScan();
    updateInputMode();
    updatePreview();
  }

  function stopScan() {
    if (reader) { clearTimeout(reader.timer); reader = null; }
    const v = $('#scan-video');
    if (v && v.srcObject) {
      v.srcObject.getTracks().forEach((t) => t.stop());
      v.srcObject = null;
    }
    $('#scanner').hidden = true;
  }

  // ---------- Back-up ----------
  function showMsg(text, isError) {
    const m = $('#backup-msg');
    m.textContent = text;
    m.classList.toggle('is-error', !!isError);
    m.hidden = false;
  }

  function showLocMsg(text, isError) {
    const m = $('#loc-msg');
    m.textContent = text;
    m.classList.toggle('is-error', !!isError);
    m.hidden = !text;
  }

  /** Zet de schakelaars en de teller van onthouden plekken naar de opgeslagen stand. */
  async function showLocationSettings() {
    const loc = !!(await db.getMeta('locEnabled'));
    const osm = !!(await db.getMeta('osmEnabled'));
    $('#s-loc').checked = loc;
    $('#s-osm').checked = loc && osm;
    $('#s-osm').disabled = !loc;
    const cards = await db.all();
    const withPlaces = cards.filter((c) => Array.isArray(c.places) && c.places.length);
    const count = withPlaces.reduce((n, c) => n + c.places.length, 0);
    $('#places-info').textContent = count
      ? count + (count === 1 ? ' onthouden plek' : ' onthouden plekken') + ' bij ' +
        withPlaces.length + (withPlaces.length === 1 ? ' kaart.' : ' kaarten.')
      : 'Nog geen plekken onthouden.';
    const blocked = cards.some((c) => Array.isArray(c.noPlaces) && c.noPlaces.length);
    $('#btn-places-clear').hidden = !count && !blocked;
  }

  async function setLocEnabled(on) {
    await db.setMeta('locEnabled', on);
    showLocMsg('', false);
    if (on) {
      // Meteen de positie opvragen, zodat de vraag om toestemming hier komt en niet later in de lijst.
      lastFix = null;
      const fix = await getPosition();
      if (!fix.pos) showLocMsg(fix.message, true);
    }
    await showLocationSettings();
  }

  async function setOsmEnabled(on) {
    await db.setMeta('osmEnabled', on);
    if (!on) await clearShopTiles();
    await showLocationSettings();
  }

  async function clearPlaces() {
    if (!confirm('Alle onthouden en vergeten plekken wissen? De kaarten zelf blijven staan.')) return;
    const cards = await db.all();
    cards.forEach((c) => { delete c.places; delete c.noPlaces; });
    await db.putMany(cards);
    await clearShopTiles();
    await showLocationSettings();
    showLocMsg('Alle plekken zijn gewist.', false);
  }

  async function showBackup() {
    $('#backup-msg').hidden = true;
    showLocMsg('', false);
    await showLocationSettings();
    const cards = await db.all();
    const last = await db.getMeta('lastBackup');
    $('#backup-info').textContent = cards.length + (cards.length === 1 ? ' kaart' : ' kaarten') + ' op dit toestel. ' +
      (last ? 'Laatste back-up: ' + formatDate(last) + '.' : 'Nog geen back-up gemaakt.');
  }

  async function exportCards() {
    const cards = await db.all();
    if (!cards.length) { showMsg('Er zijn nog geen kaarten om te exporteren.', true); return; }
    const data = { format: 'loyaltykaarten', version: 1, exportedAt: new Date().toISOString(), cards };
    const json = JSON.stringify(data, null, 2);
    const filename = 'loyaltykaarten-' + new Date().toISOString().slice(0, 10) + '.json';
    const how = await deliverJson(json, filename, 'Back-up loyaltykaarten');
    if (how === 'cancelled') { showMsg('Export geannuleerd.', true); return; }
    await db.setMeta('lastBackup', data.exportedAt);
    await showBackup();
    showMsg('Back-up gemaakt: ' + cards.length + (cards.length === 1 ? ' kaart.' : ' kaarten.'));
  }

  /**
   * Geeft een JSON-bestand mee: op een telefoon via het deelmenu (WhatsApp, Bestanden, Drive),
   * anders als gewone download. Geeft 'shared', 'downloaded' of 'cancelled' terug.
   */
  async function deliverJson(json, filename, title) {
    const blob = new Blob([json], { type: 'application/json' });
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    let file = null;
    try { file = new File([blob], filename, { type: 'application/json' }); } catch (e) { file = null; }
    if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
      }
    }
    downloadBlob(blob, filename);
    return 'downloaded';
  }

  // ---------- Kaarten delen ----------
  let shareCards = []; // de kaarten zoals ze in het deelscherm staan

  async function showShare() {
    shareCards = (await db.all()).sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }));
    const ul = $('#share-list');
    ul.textContent = '';
    shareCards.forEach((c) => {
      const li = document.createElement('li');
      const label = document.createElement('label');
      label.className = 'share-item';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = c.id;
      const dot = document.createElement('span');
      dot.className = 'share-dot';
      dot.style.background = isHexColor(c.color) ? c.color : DEFAULT_COLOR;
      const name = document.createElement('span');
      name.className = 'share-name';
      name.textContent = c.name;
      label.append(box, dot, name);
      li.appendChild(label);
      ul.appendChild(li);
    });
    $('#share-empty').hidden = shareCards.length > 0;
    $('#share-pick').hidden = shareCards.length === 0;
    $('#share-msg').hidden = true;
    updateShareButton();
  }

  function shareBoxes() {
    return Array.from(document.querySelectorAll('#share-list input[type="checkbox"]'));
  }

  function updateShareButton() {
    const boxes = shareBoxes();
    const n = boxes.filter((b) => b.checked).length;
    const btn = $('#btn-share-send');
    btn.disabled = n === 0;
    btn.textContent = n === 0 ? 'Deel kaarten' : 'Deel ' + n + (n === 1 ? ' kaart' : ' kaarten');
    $('#btn-share-all').textContent = boxes.length > 0 && n === boxes.length ? 'Niets selecteren' : 'Alles selecteren';
  }

  function toggleShareAll() {
    const boxes = shareBoxes();
    const all = boxes.length > 0 && boxes.every((b) => b.checked);
    boxes.forEach((b) => { b.checked = !all; });
    updateShareButton();
  }

  function showShareMsg(text, isError) {
    const m = $('#share-msg');
    m.textContent = text;
    m.classList.toggle('is-error', !!isError);
    m.hidden = false;
  }

  /** Maakt een bestand met alleen de aangevinkte kaarten; de ander leest het in met "Importeer JSON-bestand". */
  async function sendShare() {
    const ids = new Set(shareBoxes().filter((b) => b.checked).map((b) => b.value));
    // Alleen de kaart zelf en de winkelnamen gaan mee; onthouden plekken zeggen waar jij komt en blijven hier.
    const cards = shareCards.filter((c) => ids.has(c.id)).map((c) => {
      const card = {
        id: c.id, name: c.name, number: c.number, type: c.type, color: c.color,
        createdAt: c.createdAt, updatedAt: c.updatedAt
      };
      if (Array.isArray(c.keywords) && c.keywords.length) card.keywords = c.keywords;
      return card;
    });
    if (!cards.length) return;
    const data = { format: 'loyaltykaarten', version: 1, shared: true, exportedAt: new Date().toISOString(), cards };
    const filename = 'kaarten-gedeeld-' + data.exportedAt.slice(0, 10) + '.json';
    const how = await deliverJson(JSON.stringify(data, null, 2), filename, 'Loyaltykaarten');
    if (how === 'cancelled') { showShareMsg('Delen geannuleerd.', true); return; }
    const count = cards.length + (cards.length === 1 ? ' kaart' : ' kaarten');
    showShareMsg(how === 'shared'
      ? count + ' gedeeld. De ander bewaart het bestand en kiest in zijn app ⋯ en dan "Importeer JSON-bestand".'
      : count + ' opgeslagen als ' + filename + '. Stuur dat bestand door; de ander kiest in zijn app ⋯ en dan "Importeer JSON-bestand".');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function validateImported(raw) {
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.cards) ? raw.cards : null);
    if (!list) throw new Error('Dit is geen bestand van Loyaltykaarten.');
    const now = new Date().toISOString();
    const out = [];
    list.forEach((c) => {
      if (!c || typeof c !== 'object') return;
      const type = TYPES[c.type] ? c.type : null;
      const name = typeof c.name === 'string' ? c.name.trim().slice(0, 60) : '';
      const number = type ? normalizeNumber(c.number, type).slice(0, 500) : '';
      if (!type || !name || !number) return;
      const card = {
        id: typeof c.id === 'string' && c.id ? c.id.slice(0, 100) : newId(),
        name, number, type,
        color: isHexColor(c.color) ? c.color : DEFAULT_COLOR,
        createdAt: typeof c.createdAt === 'string' ? c.createdAt : now,
        updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : now
      };
      const keywords = Array.isArray(c.keywords)
        ? Nearby.parseKeywords(c.keywords.filter((k) => typeof k === 'string').join(',')) : [];
      if (keywords.length) card.keywords = keywords;
      const places = cleanPlaces(c.places).map((p) => ({ lat: p.lat, lon: p.lon, n: p.n, last: p.last }));
      if (places.length) card.places = places;
      const noPlaces = cleanPlaces(c.noPlaces).map((p) => ({ lat: p.lat, lon: p.lon }));
      if (noPlaces.length) card.noPlaces = noPlaces;
      out.push(card);
    });
    return { cards: out, skipped: list.length - out.length };
  }

  /** Alleen plekken met geldige coördinaten overnemen uit een geïmporteerd bestand. */
  function cleanPlaces(list) {
    return (Array.isArray(list) ? list : [])
      .filter((p) => p && typeof p.lat === 'number' && typeof p.lon === 'number' &&
        Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
      .slice(0, 20)
      .map((p) => ({
        lat: p.lat, lon: p.lon,
        n: Number.isInteger(p.n) && p.n > 0 ? p.n : 1,
        last: typeof p.last === 'string' ? p.last.slice(0, 40) : new Date().toISOString()
      }));
  }

  async function importCards(ev) {
    const input = ev.target;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Bestand is te groot.');
      const text = await file.text();
      let raw;
      try { raw = JSON.parse(text); } catch (e) { throw new Error('Het bestand is geen geldige JSON.'); }
      const { cards, skipped } = validateImported(raw);
      if (!cards.length) throw new Error('Geen bruikbare kaarten gevonden in het bestand.');
      const existing = new Map((await db.all()).map((c) => [c.id, c]));
      const overwrite = cards.filter((c) => existing.has(c.id)).length;
      // Een gedeelde kaart heeft geen plekken; wat hier al onthouden was voor die kaart blijft dan staan.
      cards.forEach((c) => {
        const old = existing.get(c.id);
        if (!old) return;
        if (!c.places && Array.isArray(old.places)) c.places = old.places;
        if (!c.noPlaces && Array.isArray(old.noPlaces)) c.noPlaces = old.noPlaces;
      });
      let q = cards.length + (cards.length === 1 ? ' kaart' : ' kaarten') + ' importeren?';
      if (overwrite) q += '\n' + overwrite + ' daarvan ' + (overwrite === 1 ? 'bestaat' : 'bestaan') + ' al en ' + (overwrite === 1 ? 'wordt' : 'worden') + ' overschreven.';
      if (!confirm(q)) { showMsg('Import geannuleerd.', true); return; }
      await db.putMany(cards);
      await showBackup();
      let msg = cards.length + (cards.length === 1 ? ' kaart' : ' kaarten') + ' geïmporteerd.';
      if (skipped) msg += ' ' + skipped + ' overgeslagen (onvolledig of onbekend type).';
      showMsg(msg);
    } catch (e) {
      showMsg(e.message || String(e), true);
    }
  }

  // ---------- Init ----------
  function init() {
    buildSwatches();
    document.addEventListener('click', (e) => {
      const t = e.target.closest('[data-go]');
      if (t) { e.preventDefault(); go(t.getAttribute('data-go')); }
    });
    $('#btn-backup').addEventListener('click', () => go('#/backup'));
    $('#btn-nearby-retry').addEventListener('click', () => { lastFix = null; showList(); });
    $('#btn-loc-on').addEventListener('click', async () => { await db.setMeta('locEnabled', true); showList(); });
    $('#btn-loc-no').addEventListener('click', async () => { await db.setMeta('locEnabled', false); $('#loc-offer').hidden = true; });
    $('#s-loc').addEventListener('change', (e) => setLocEnabled(e.target.checked).catch((err) => showLocMsg(err.message || String(err), true)));
    $('#s-osm').addEventListener('change', (e) => setOsmEnabled(e.target.checked).catch((err) => showLocMsg(err.message || String(err), true)));
    $('#btn-places-clear').addEventListener('click', () => clearPlaces().catch((err) => showLocMsg(err.message || String(err), true)));
    $('#f-search').addEventListener('input', applyFilter);
    $('#f-search').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      // Blijft er precies één kaart over, dan opent Enter die kaart meteen.
      const visible = applyFilter();
      if (visible.length === 1) visible[0].querySelector('button').click();
      else e.target.blur();
    });
    $('#btn-search-clear').addEventListener('click', () => {
      $('#f-search').value = '';
      applyFilter();
      $('#f-search').focus();
    });
    $('#card-form').addEventListener('submit', saveForm);
    $('#btn-cancel').addEventListener('click', cancelForm);
    $('#btn-delete').addEventListener('click', deleteCard);
    $('#btn-scan').addEventListener('click', startScan);
    $('#btn-scan-close').addEventListener('click', () => { stopScan(); $('#f-number').focus(); });
    $('#f-number').addEventListener('input', updatePreview);
    $('#f-type').addEventListener('change', () => { updateInputMode(); updatePreview(); });
    $('#btn-export').addEventListener('click', () => exportCards().catch((e) => showMsg(e.message || String(e), true)));
    $('#share-list').addEventListener('change', updateShareButton);
    $('#btn-share-all').addEventListener('click', toggleShareAll);
    $('#btn-share-send').addEventListener('click', () => sendShare().catch((e) => showShareMsg(e.message || String(e), true)));
    $('#f-import').addEventListener('change', importCards);
    window.addEventListener('hashchange', route);
    route();
    showVersion().catch(() => {});

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker niet geregistreerd', e));
    }
  }

  // ---------- Versie ----------
  /** Versienummers van deze app in de cache, oudste eerst. De cachenaam komt uit sw.js ("loyaltykaarten-v6"). */
  async function cachedVersions() {
    return (await caches.keys())
      .map((k) => /^loyaltykaarten-v(\d+)$/.exec(k))
      .filter(Boolean)
      .map((m) => Number(m[1]))
      .sort((a, b) => a - b);
  }

  /**
   * Toont welke versie deze pagina is. De pagina komt uit de cache van de service worker, dus de naam van die
   * cache is de versie. Eén keer lezen, meteen bij het laden: komt er intussen op de achtergrond een nieuwere
   * versie binnen, dan staan er even twee caches en is de oudste de versie die nu in beeld is. Het nummer
   * verandert daarom pas als de nieuwe versie bij de volgende keer openen ook echt getoond wordt.
   */
  async function showVersion() {
    if (!('caches' in window)) return;
    let versions = await cachedVersions();
    if (!versions.length && 'serviceWorker' in navigator) {
      // Allereerste bezoek: de cache wordt nu pas gevuld, met dezelfde bestanden als die net geladen zijn.
      await navigator.serviceWorker.ready;
      versions = await cachedVersions();
    }
    if (!versions.length) return;
    shownVersion = versions[0];
    document.querySelectorAll('[data-version]').forEach((el) => {
      el.textContent = el.dataset.version + 'v' + shownVersion;
      el.hidden = false;
    });
    if (current.view === 'versions') showVersions();
  }

  let shownVersion = null; // nummer van de versie die nu in beeld is, zodra dat bekend is

  // Versieoverzicht, nieuwste eerst. Zet er bij elke nieuwe VERSION in sw.js een regel bovenaan bij.
  const CHANGELOG = [
    { v: 6, date: '29 november 2026', text: 'Versienummer in beeld, en dit overzicht.' },
    { v: 5, date: '29 november 2026', text: 'Kaarten delen: een paar kaarten aanvinken en als bestand naar iemand sturen.' },
    { v: 4, date: '28 november 2026', text: 'Kaarten in de buurt bovenaan: de app onthoudt waar je een kaart toont en kan winkels in de buurt opzoeken. Nieuw veld Winkels per kaart.' },
    { v: 3, date: '28 november 2026', text: 'Zoekbalk om kaarten te filteren op naam of nummer.' },
    { v: 2, date: '28 november 2026', text: 'Teksten kloppen nu ook voor Android.' },
    { v: 1, date: '28 november 2026', text: 'Eerste versie: kaarten toevoegen, scannen, tonen als streepjescode of QR-code, back-up maken en terugzetten.' }
  ];

  function showVersions() {
    const ol = $('#version-list');
    ol.textContent = '';
    CHANGELOG.forEach((entry) => {
      const li = document.createElement('li');
      const head = document.createElement('p');
      head.className = 'version-head';
      const num = document.createElement('strong');
      num.textContent = 'v' + entry.v;
      head.append(num, ' · ' + entry.date);
      if (entry.v === shownVersion) {
        const badge = document.createElement('span');
        badge.className = 'version-badge';
        badge.textContent = 'deze versie';
        head.append(' ', badge);
      }
      const text = document.createElement('p');
      text.className = 'version-text';
      text.textContent = entry.text;
      li.append(head, text);
      ol.appendChild(li);
    });
  }

  init();
})();

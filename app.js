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
  const views = ['list', 'show', 'form', 'backup'];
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
    } catch (e) {
      console.error(e);
      alert('Er ging iets mis: ' + (e && e.message ? e.message : e));
    }
  }

  // ---------- Lijst ----------
  async function showList() {
    const cards = (await db.all()).sort((a, b) => a.name.localeCompare(b.name, 'nl', { sensitivity: 'base' }));
    const ul = $('#card-list');
    ul.textContent = '';
    cards.forEach((c) => {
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
      meta.textContent = TYPES[c.type] ? TYPES[c.type].label : c.type;
      btn.append(name, meta);
      btn.addEventListener('click', () => go('#/kaart/' + encodeURIComponent(c.id)));
      li.dataset.search = foldText(c.name) + '\n' + foldText(c.number);
      li.appendChild(btn);
      ul.appendChild(li);
    });
    $('#empty').hidden = cards.length > 0;
    // Zoeken heeft pas zin bij meer dan één kaart; elke keer met een lege zoekbalk beginnen.
    $('#search').hidden = cards.length < 2;
    $('#f-search').value = '';
    applyFilter();
    const lastBackup = await db.getMeta('lastBackup');
    $('#backup-hint').hidden = !(cards.length > 0 && !lastBackup);
  }

  // Kleine letters en zonder accenten, zodat "hema" ook "HEMA" en "cafe" ook "Café" vindt.
  function foldText(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }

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
    return visible;
  }

  // ---------- Kaart tonen ----------
  async function showCard(id) {
    const card = await db.get(id);
    if (!card) { go('#/', true); return; }
    $('#show-name').textContent = card.name;
    $('#show-number').textContent = card.number;
    const ok = renderCode($('#show-code'), card.number, card.type, {});
    $('#show-error').hidden = ok;
    if (!ok) $('#show-error').textContent = invalidMessage(card.type);
    $('#btn-edit').onclick = () => go('#/bewerk/' + encodeURIComponent(card.id));
    requestWakeLock();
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

  async function showBackup() {
    $('#backup-msg').hidden = true;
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
    const blob = new Blob([json], { type: 'application/json' });

    // Op een telefoon: deelmenu (bewaren in Bestanden of Drive). Anders: gewone download.
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    let file = null;
    try { file = new File([blob], filename, { type: 'application/json' }); } catch (e) { file = null; }
    if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Back-up loyaltykaarten' });
      } catch (e) {
        if (e && e.name === 'AbortError') { showMsg('Export geannuleerd.', true); return; }
        downloadBlob(blob, filename);
      }
    } else {
      downloadBlob(blob, filename);
    }
    await db.setMeta('lastBackup', data.exportedAt);
    await showBackup();
    showMsg('Back-up gemaakt: ' + cards.length + (cards.length === 1 ? ' kaart.' : ' kaarten.'));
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
    if (!list) throw new Error('Dit is geen back-up van Loyaltykaarten.');
    const now = new Date().toISOString();
    const out = [];
    list.forEach((c) => {
      if (!c || typeof c !== 'object') return;
      const type = TYPES[c.type] ? c.type : null;
      const name = typeof c.name === 'string' ? c.name.trim().slice(0, 60) : '';
      const number = type ? normalizeNumber(c.number, type).slice(0, 500) : '';
      if (!type || !name || !number) return;
      out.push({
        id: typeof c.id === 'string' && c.id ? c.id.slice(0, 100) : newId(),
        name, number, type,
        color: isHexColor(c.color) ? c.color : DEFAULT_COLOR,
        createdAt: typeof c.createdAt === 'string' ? c.createdAt : now,
        updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : now
      });
    });
    return { cards: out, skipped: list.length - out.length };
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
      const existing = new Set((await db.all()).map((c) => c.id));
      const overwrite = cards.filter((c) => existing.has(c.id)).length;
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
    $('#f-import').addEventListener('change', importCards);
    window.addEventListener('hashchange', route);
    route();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker niet geregistreerd', e));
    }
  }

  init();
})();

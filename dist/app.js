/* Spieleregal: Entsperren, Entschlüsseln und eine kleine Laufzeit für die Dashboard-Seite (Ersatz für die claude.ai-Umgebung).
   Enthält keine Sammlungsdaten: Seite, Einträge und Cover kommen ausschließlich aus der verschlüsselten data.enc,
   Partien aus der verschlüsselten plays.enc (siehe partien.js). */
(() => {
  'use strict';

  /* Testhilfe ohne Datenbezug: ?theme=dark|light erzwingt ein Farbschema */
  const params = new URLSearchParams(location.search);
  const forced = params.get('theme');
  if (forced === 'dark' || forced === 'light') document.documentElement.dataset.theme = forced;

  const $ = (id) => document.getElementById(id);
  const DATA_URL = 'data.enc';
  const MAGIC = [0x53, 0x50, 0x52, 0x31]; // "SPR1"
  const HEADER = 40, MACLEN = 32;

  /* ---------------- IndexedDB: Schlüssel (nicht exportierbare CryptoKeys, nie das Passwort), Einstellungen, Partien-Zustand ---------------- */
  const DB = {
    open() {
      return new Promise((res, rej) => {
        if (!('indexedDB' in window)) return rej(new Error('kein IndexedDB'));
        const r = indexedDB.open('spieleregal', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('keys');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    },
    async tx(mode, fn) {
      const db = await DB.open();
      try {
        return await new Promise((res, rej) => {
          const t = db.transaction('keys', mode);
          const req = fn(t.objectStore('keys'));
          t.oncomplete = () => res(req && req.result);
          t.onerror = () => rej(t.error);
          t.onabort = () => rej(t.error);
        });
      } finally { db.close(); }
    },
    get: (k = 'main') => DB.tx('readonly', (s) => s.get(k)).catch(() => null),
    put: (v, k = 'main') => DB.tx('readwrite', (s) => s.put(v, k)),
    del: (k = 'main') => DB.tx('readwrite', (s) => s.delete(k)).catch(() => null),
    keys: () => DB.tx('readonly', (s) => s.getAllKeys()).catch(() => [])
  };

  /* ---------------- Krypto (Format SPR1: Magic | Runden | Salz | IV | AES-256-CBC | HMAC-SHA256) ---------------- */
  class WrongKey extends Error {}
  class BadFile extends Error {}
  const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');

  const parse = (buf) => {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (u8.length < HEADER + 16 + MACLEN || MAGIC.some((m, i) => u8[i] !== m)) throw new BadFile('Format');
    const iter = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(4, false);
    if (iter < 100000 || iter > 20000000) throw new BadFile('Runden');
    return {u8, iter, salt: u8.slice(8, 24), iv: u8.slice(24, 40), saltHex: hex(u8.slice(8, 24))};
  };

  const deriveKeys = async (password, salt, iter) => {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter}, base, 512));
    try {
      const enc = await crypto.subtle.importKey('raw', bits.slice(0, 32), {name: 'AES-CBC'}, false, ['encrypt', 'decrypt']);
      const mac = await crypto.subtle.importKey('raw', bits.slice(32, 64), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
      return {enc, mac};
    } finally { bits.fill(0); }
  };

  /* Prüft den HMAC und entschlüsselt; liefert die Klartext-Bytes */
  const openBytes = async (keys, f) => {
    const body = f.u8.subarray(0, f.u8.length - MACLEN);
    const tag = f.u8.subarray(f.u8.length - MACLEN);
    if (!(await crypto.subtle.verify('HMAC', keys.mac, tag, body))) throw new WrongKey('MAC');
    return new Uint8Array(await crypto.subtle.decrypt({name: 'AES-CBC', iv: f.iv}, keys.enc, f.u8.subarray(HEADER, f.u8.length - MACLEN)));
  };
  /* Verschlüsselt mit frischem IV und demselben Salz/Runden wie data.enc */
  const sealBytes = async (keys, salt, iter, plain) => {
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-CBC', iv}, keys.enc, plain));
    const out = new Uint8Array(HEADER + ct.length + MACLEN);
    out.set(MAGIC, 0);
    new DataView(out.buffer).setUint32(4, iter, false);
    out.set(salt, 8); out.set(iv, 24); out.set(ct, HEADER);
    out.set(new Uint8Array(await crypto.subtle.sign('HMAC', keys.mac, out.subarray(0, HEADER + ct.length))), HEADER + ct.length);
    return out;
  };

  const decrypt = async (keys, f) => {
    const payload = JSON.parse(new TextDecoder().decode(await openBytes(keys, f)));
    if (!payload || typeof payload.page !== 'string' || !Array.isArray(payload.rows)) throw new BadFile('Inhalt');
    return payload;
  };

  const fetchData = async () => {
    let res;
    try { res = await fetch(DATA_URL, {cache: 'no-cache'}); } catch (e) { throw Object.assign(new Error('offline: ' + (e && e.message)), {kind: 'offline'}); }
    if (res.status === 404) throw Object.assign(new Error('fehlt'), {kind: 'missing'});
    if (!res.ok) throw Object.assign(new Error('http ' + res.status), {kind: 'offline'});
    return parse(await res.arrayBuffer());
  };

  /* ---------------- Entsperr-Oberfläche ---------------- */
  const ui = {
    form: $('lock-form'), pw: $('pw'), eye: $('pw-eye'), remember: $('remember'), msg: $('lock-msg'), btn: $('lock-btn'),
    opening: $('lock-opening'), openingT: $('lock-opening-t'), lede: $('lock-lede')
  };
  const say = (text, kind) => {
    ui.msg.hidden = !text;
    ui.msg.textContent = text || '';
    ui.msg.className = 'lock-msg ' + (kind === 'info' ? 'is-info' : 'is-error');
    ui.pw.setAttribute('aria-invalid', String(Boolean(text) && kind !== 'info'));
  };
  const busy = (on, label) => {
    ui.btn.disabled = on;
    ui.pw.disabled = on;
    ui.btn.replaceChildren();
    if (on) { const s = document.createElement('span'); s.className = 'spin'; s.setAttribute('aria-hidden', 'true'); ui.btn.append(s); }
    ui.btn.append(document.createTextNode(label || 'Regal öffnen'));
  };
  const showOpening = (on, text) => {
    ui.opening.hidden = !on;
    ui.form.hidden = on;
    ui.lede.hidden = on;
    if (text) ui.openingT.textContent = text;
  };
  /* Ruhiges App-Skelett statt Sprung: beim Start mit gemerktem Schlüssel und kurz vor dem Einsetzen der Seite */
  const showBoot = (on) => {
    $('sr-boot').hidden = !on;
    $('lock').hidden = on;
  };
  const loadError = (e) => e && e.kind === 'missing'
    ? 'Hier liegen noch keine Daten (data.enc fehlt). Erst verschlüsseln und hochladen.'
    : e instanceof BadFile
      ? 'Die Datendatei ist beschädigt oder hat ein unbekanntes Format.'
      : e && e.kind === 'offline'
        ? 'Keine Verbindung, und auf diesem Gerät ist noch nichts offline gespeichert. Bitte einmal mit Internet öffnen. (' + e.message + ')'
        : 'Beim Öffnen ist ein Fehler passiert: ' + ((e && (e.name + ': ' + e.message)) || String(e)).slice(0, 200);

  ui.eye.addEventListener('click', () => {
    const show = ui.pw.type === 'password';
    ui.pw.type = show ? 'text' : 'password';
    ui.eye.setAttribute('aria-pressed', String(show));
    ui.eye.setAttribute('aria-label', show ? 'Passwort verbergen' : 'Passwort anzeigen');
    ui.pw.focus();
  });
  ui.pw.addEventListener('input', () => { if (!ui.msg.hidden && ui.msg.classList.contains('is-error')) say(''); });

  let filePromise = null;
  const getFile = () => (filePromise = filePromise || fetchData().catch((e) => { filePromise = null; throw e; }));

  ui.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pw = ui.pw.value;
    if (!pw) { say('Bitte gib das Passwort ein.'); ui.pw.focus(); return; }
    say('');
    busy(true, 'Wird entschlüsselt …');
    try {
      const file = await getFile();
      const keys = await deriveKeys(pw, file.salt, file.iter);
      const payload = await decrypt(keys, file);
      if (ui.remember.checked) {
        try { await DB.put({salt: file.saltHex, iter: file.iter, enc: keys.enc, mac: keys.mac, at: Date.now()}); } catch (e) { /* ohne Speicher geht es trotzdem */ }
      } else await DB.del();
      ui.pw.value = '';
      unlock(payload, keys, file);
    } catch (e) {
      busy(false);
      if (e instanceof WrongKey) { say('Das Passwort stimmt nicht. Achte auf Groß- und Kleinschreibung.'); ui.pw.select(); }
      else { say(loadError(e)); if (!(e instanceof BadFile)) console.warn(e); }
      ui.pw.focus();
    }
  });

  /* Start: gemerkten Schlüssel probieren, sonst Passwort abfragen */
  const boot = async () => {
    const stored = await DB.get();
    if (!stored) { ui.pw.focus(); getFile().catch((e) => say(loadError(e), e.kind === 'missing' ? 'error' : 'info')); return; }
    showOpening(true, 'Regal wird geöffnet …');
    showBoot(true);
    try {
      const file = await getFile();
      if (file.saltHex !== stored.salt || file.iter !== stored.iter) throw new WrongKey('neues Salz');
      const keys = {enc: stored.enc, mac: stored.mac};
      unlock(await decrypt(keys, file), keys, file);
    } catch (e) {
      showBoot(false);
      showOpening(false);
      if (e instanceof WrongKey) { await DB.del(); say('Die Sammlung wurde mit einem neuen Passwort verschlüsselt. Bitte gib es einmal neu ein.', 'info'); }
      else say(loadError(e));
      ui.pw.focus();
    }
  };

  /* ---------------- Laufzeit für die Dashboard-Seite ---------------- */
  const blobUrls = [];
  let unlocked = false;
  let partien = null;
  let speicher = []; /* Module mit eigener Warteschlange: Partien, Abgänge, Änderungen */
  const nochOffen = () => speicher.reduce((n, m) => n + (m && m.pendingCount ? m.pendingCount() : 0), 0);

  const unlock = (payload, keys, file) => {
    unlocked = true;
    /* Cover: base64 -> Blob -> Objekt-URL, per Titel an die Zeilen hängen */
    const coverOf = new Map();
    for (const c of payload.covers || []) {
      try {
        const bin = atob(c.b64);
        const u8 = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([u8], {type: c.mime || 'image/jpeg'}));
        blobUrls.push(url);
        coverOf.set(c.spiel, url);
      } catch (e) { /* defektes Bild: Seite zeigt das generierte Cover */ }
    }
    const rows = payload.rows.map((r) => (coverOf.has(r.spiel) && !r.cover ? Object.assign({}, r, {cover: coverOf.get(r.spiel)}) : r));
    const stand = payload.erstellt ? new Date(payload.erstellt) : null;
    $('app-stand').textContent = 'Verschlüsselt' + (stand && !isNaN(stand) ? ' · Stand ' + stand.toLocaleDateString('de-DE', {day: 'numeric', month: 'long', year: 'numeric'}) : '');
    /* Erst das Skelett zeigen (ein Bild lang), dann die Seite einsetzen und weich einblenden */
    showBoot(true);
    setTimeout(() => mount(payload, keys, file, rows), 30); /* kein requestAnimationFrame: läuft in Hintergrund-Tabs nicht */
  };

  const mount = async (payload, keys, file, rows) => {
    const allRows = rows.slice(); /* alle Zeilen, auch abgegebene (für Cover alter Partien) */
    /* Partien-Modul (partien.js): bekommt Schlüssel und Salz, um plays.enc zu lesen und zu schreiben */
    partien = typeof window.SpieleregalPartien === 'function'
      ? window.SpieleregalPartien({
        rows, DB,
        seal: (plain) => sealBytes(keys, file.salt, file.iter, plain),
        open: async (bytes) => { const f = parse(bytes); if (f.saltHex !== file.saltHex || f.iter !== file.iter) throw new WrongKey('Salz'); return openBytes(keys, f); },
        WrongKey, BadFile, preise: payload.preise || null, allRows, wertung: payload.wertung || null, ich: payload.ich || '', rueckblick: Boolean(payload.rueckblick)
      })
      : null;
    const oeffne = async (bytes) => { const f = parse(bytes); if (f.saltHex !== file.saltHex || f.iter !== file.iter) throw new WrongKey('Salz'); return openBytes(keys, f); };
    /* Änderungen (aenderungen.js): Status, Notiz und Preis direkt in der App; muss vor den Abgängen auf den Daten liegen */
    const aend = typeof window.SpieleregalAenderungen === 'function' && partien
      ? window.SpieleregalAenderungen({rows, allRows, DB, partien, preise: payload.preise || null, seal: (plain) => sealBytes(keys, file.salt, file.iter, plain), open: oeffne, WrongKey})
      : null;
    if (aend) { try { await aend.prepare(); } catch (e) { console.error('Änderungen vorbereiten', e); } }
    /* Abgänge (abgaenge.js): verkaufte/verschenkte Spiele, eigene verschlüsselte Datei abgaenge.enc; nur der Besitzer sieht sie */
    const abg = typeof window.SpieleregalAbgaenge === 'function' && partien
      ? window.SpieleregalAbgaenge({rows, allRows, DB, partien,
        seal: (plain) => sealBytes(keys, file.salt, file.iter, plain),
        open: async (bytes) => { const f = parse(bytes); if (f.saltHex !== file.saltHex || f.iter !== file.iter) throw new WrongKey('Salz'); return openBytes(keys, f); },
        WrongKey})
      : null;
    if (abg) { try { await abg.prepare(); } catch (e) { console.error('Abgänge vorbereiten', e); } }
    /* Regalwert (regalwert.js): Neupreise und Kaufpreise aus data.enc; ältere data.enc ohne Preise funktionieren weiter */
    const wert = typeof window.SpieleregalWert === 'function' && payload.preise
      ? window.SpieleregalWert({rows, preise: payload.preise, isOwner: () => Boolean(partien && partien.isOwner && partien.isOwner()), goneNames: () => (abg ? abg.goneNames() : [])})
      : null;
    /* Detailansicht + Spickzettel (detail.js): Spickzettel kommen verschlüsselt aus data.enc (payload.spickzettel); als letztes, damit die Schachtel-Optik schon steht */
    const det = typeof window.SpieleregalDetail === 'function'
      ? window.SpieleregalDetail({rows, allRows, sheets: payload.spickzettel || null, preise: payload.preise || null, partien, aend, abg,
        isOwner: () => Boolean(partien && partien.isOwner && partien.isOwner())})
      : null;
    speicher = [partien, abg, aend];
    if (aend) aend.verbinde({abg, openDetail: det && det.open ? (name) => det.open(name) : null, nachher: det && det.neu ? det.neu : null});
    /* „Was spielen wir heute?“ (heute.js): Knopf oben, öffnet passende Spiele in der Detailansicht */
    const heute = typeof window.SpieleregalHeute === 'function'
      ? window.SpieleregalHeute({rows, partien, goneNames: () => (abg ? abg.goneNames() : []), openDetail: det && det.open ? det.open : null})
      : null;
    /* 3D-Regal (regal3d.js): eigene Ansicht im Regal; Ecken und Größen der Schachteln kommen verschlüsselt aus data.enc */
    const r3 = typeof window.SpieleregalRegal3D === 'function'
      ? window.SpieleregalRegal3D({rows, cfg: payload.regal3d || null, openDetail: det && det.open ? det.open : null})
      : null;
    const mods = [partien, wert, abg, aend, kachelMod(), det, heute, r3].filter(Boolean);
    const wraps = {};
    for (const m of mods) for (const [name, w] of Object.entries(m.wrap || {})) { const prev = wraps[name]; wraps[name] = prev ? (fn) => w(prev(fn)) : w; }
    const hooks = {
      inject: (frag) => { for (const m of mods) { try { if (m.inject) m.inject(frag); } catch (e) { console.error('Einbau', e); } } shellInject(frag); },
      wrap: wraps,
      ready: () => { for (const m of mods) { try { if (m.ready) m.ready(); } catch (e) { console.error('Start', e); } } }
    };
    $('app').hidden = false;
    $('app').classList.add('sr-enter');
    mountPage(payload.page, {sammlung: rows}, hooks);
    $('sr-boot').hidden = true;
    shell();
    setTimeout(() => $('app').classList.remove('sr-enter'), 600);
  };

  /* ---------------- Spielkarten im Regal als Schachteldeckel (Seitenwand in der Farbe des Covers) ----------------
     Abschalten: Klasse "kachel-schachtel" am <html> weglassen (KACHEL_SCHACHTEL = false). */
  const KACHEL_SCHACHTEL = true;
  const edgeCache = new Map();
  const edgeOf = (img) => {
    try {
      const cv = document.createElement('canvas'); cv.width = 12; cv.height = 12;
      const g = cv.getContext('2d', {willReadFrequently: true});
      g.drawImage(img, 0, 0, 12, 12);
      const d = g.getImageData(0, 0, 12, 12).data;
      let r = 0, gr = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const y = Math.floor(i / 4 / 12), x = (i / 4) % 12;
        if (x < 8 && y < 8) continue; /* Rand rechts und unten zählt mehr: dort sitzt die Seitenwand */
        r += d[i]; gr += d[i + 1]; b += d[i + 2]; n++;
      }
      if (!n) return null;
      const k = 0.78; /* etwas dunkler, wie Pappe im Schatten */
      return 'rgb(' + Math.round(r / n * k) + ' ' + Math.round(gr / n * k) + ' ' + Math.round(b / n * k) + ')';
    } catch (e) { return null; }
  };
  const kachelMod = () => {
    if (!KACHEL_SCHACHTEL) return null;
    document.documentElement.classList.add('kachel-schachtel');
    const boxUp = (el) => {
      el.querySelectorAll('.bg-gcard > .bg-cover').forEach((c) => {
        const card = c.parentNode;
        const name = card.dataset.spiel || '';
        const box = mk('div', 'sr-box');
        c.before(box);
        box.append(mk('span', 'sr-box-sh'), c);
        /* Ersatzfarbe: der Farbton des generierten Covers */
        const fb = c.style.getPropertyValue('--cv-a');
        if (fb) box.style.setProperty('--edge', 'color-mix(in oklch, ' + fb + ' 70%, black)');
        const img = c.querySelector('img.bg-cover-img');
        if (!img) return;
        const merk = name + '|' + img.src; /* neues Foto: Farbe neu bestimmen */
        if (edgeCache.has(merk)) { box.style.setProperty('--edge', edgeCache.get(merk)); return; }
        const take = () => { const col = edgeOf(img); if (col) { edgeCache.set(merk, col); box.style.setProperty('--edge', col); } };
        if (img.complete && img.naturalWidth) take(); else img.addEventListener('load', take, {once: true});
      });
    };
    return {wrap: {'regal-karten': (orig) => (el) => { orig(el); boxUp(el); }}};
  };

  /* ---------------- App-Rahmen: Kopfleiste, Reiter unten am Handy, aktueller Reiter ---------------- */
  const SVGNS = 'http://www.w3.org/2000/svg';
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const SHORT = {regal: 'Regal', partien: 'Partien', wunsch: 'Wünsche', statistik: 'Statistik', geld: 'Geld', abgaenge: 'Abgänge'};
  const NAMES = {regal: 'Regal', partien: 'Partien', wunsch: 'Wunschliste', statistik: 'Statistik', geld: 'Geld', abgaenge: 'Abgänge'};

  /* Vor dem Start der Seitenskripte: Legende der Regalansicht als kleine gezeichnete Schlüssel */
  const shellInject = (frag) => {
    const leg = frag.querySelector('.bg-shelf-legend');
    if (leg) {
      const touch = matchMedia('(pointer: coarse)').matches;
      const spine = (w, hgt, cls) => { const i = mk('i', 'sr-sp' + (cls ? ' ' + cls : '')); i.style.width = w + 'px'; i.style.height = hgt + 'px'; return i; };
      const item = (spines, label, sub) => {
        const d = mk('span', 'sr-key');
        const s = mk('span', 'sr-key-s'); s.setAttribute('aria-hidden', 'true'); spines.forEach((x) => s.append(x));
        const t = mk('span', 'sr-key-t'); t.append(mk('b', null, label), mk('small', null, sub));
        d.append(s, t); return d;
      };
      const arrow = () => mk('span', 'sr-key-ar', '→');
      leg.classList.add('sr-legend');
      leg.replaceChildren(
        item([spine(6, 22), arrow(), spine(15, 22)], 'Breite', 'leicht → schwer'),
        item([spine(10, 12), arrow(), spine(10, 24)], 'Höhe', 'kurz → lang'),
        item([spine(10, 22), spine(4, 18, 'is-exp')], 'Schmal', 'Erweiterung'),
        item([spine(10, 22, 'is-transit')], 'Gestrichelt', 'unterwegs'),
        mk('span', 'sr-key-hint', (touch ? 'Tippen' : 'Klick') + ' auf einen Rücken springt zur Karte'));
    }
  };

  const shell = () => {
    const app = $('app'), root = $('dash-root');
    const nav = root.querySelector('#reiter');
    const sub = $('sr-top-sub');
    const setBtn = $('sr-settings');
    const appSet = $('app-settings');
    if (appSet) setBtn.addEventListener('click', () => appSet.click()); else setBtn.hidden = true;
    if (!nav) return;
    nav.querySelectorAll('.bg-tab').forEach((t) => {
      if (!t.querySelector('.sr-tab-s')) t.append(mk('span', 'sr-tab-s', SHORT[t.dataset.tab] || (t.textContent || '').trim()));
    });
    /* Reiterleiste: am Handy unten (daumenfreundlich), am Rechner bleibt sie an ihrem Platz */
    const mark = document.createComment('reiter');
    nav.before(mark);
    const dock = mk('div', 'sr-dock'); dock.id = 'sr-dock';
    app.append(dock);
    const mq = matchMedia('(max-width: 720px)');
    const place = () => {
      if (mq.matches) { if (nav.parentNode !== dock) dock.append(nav); dock.hidden = false; document.body.classList.add('sr-phone'); }
      else { if (nav.parentNode === dock) mark.after(nav); dock.hidden = true; document.body.classList.remove('sr-phone'); }
    };
    place();
    if (mq.addEventListener) mq.addEventListener('change', place); else mq.addListener(place);
    /* Aktuellen Reiter merken: Kopfleiste, Hero nur im Regal, beim Wechsel nach oben */
    let cur = null;
    const sync = () => {
      const sel = nav.querySelector('.bg-tab[aria-selected="true"]');
      const id = sel ? sel.dataset.tab : 'regal';
      if (id === cur) return;
      const first = cur === null;
      cur = id;
      document.body.dataset.tab = id;
      sub.textContent = NAMES[id] || '';
      if (!first && mq.matches) window.scrollTo(0, 0);
    };
    new MutationObserver(sync).observe(nav, {attributes: true, attributeFilter: ['aria-selected'], subtree: true});
    sync();
    /* Kopfleiste bekommt erst beim Scrollen eine Kante */
    const top = $('sr-top');
    const onScroll = () => top.classList.toggle('is-scrolled', window.scrollY > 4);
    window.addEventListener('scroll', onScroll, {passive: true});
    onScroll();
  };

  const mountPage = (html, datasets, hooks) => {
    const root = $('dash-root');
    const calcs = {}, cache = new Map(), draws = {};
    const run = (name) => {
      const D = draws[name];
      if (!D) return;
      root.querySelectorAll('[data-draw="' + CSS.escape(name) + '"]').forEach((el) => {
        if (el.closest('[hidden]')) return;
        try {
          if (typeof D.fn === 'function') D.fn(el);
          else { if (!D.made.has(el)) D.made.set(el, D.fn.mount ? D.fn.mount(el) : undefined); D.fn.update(el, D.made.get(el)); }
        } catch (e) { console.error('Zeichnung ' + name, e); }
      });
    };
    const runAll = () => Object.keys(draws).forEach(run);
    window.dash = {
      colors: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => 'var(--cds-chart-' + i + ')'),
      data(id) {
        if (id in datasets) return {status: 'ok', data: datasets[id]};
        if (id in calcs) {
          if (!cache.has(id)) {
            const c = calcs[id];
            try {
              const inputs = (c.inputs || []).map((i) => window.dash.data(i));
              if (inputs.some((d) => d.status !== 'ok')) return {status: 'error', data: null};
              cache.set(id, {status: 'ok', data: c.fn(...inputs.map((d) => d.data))});
            } catch (e) { console.error('Berechnung ' + id, e); cache.set(id, {status: 'error', data: null}); }
          }
          return cache.get(id);
        }
        return {status: 'missing', data: null};
      },
      calc(id, spec) { calcs[id] = spec; cache.delete(id); },
      /* Zeilen wurden geändert (z. B. Abgang): Berechnungen verwerfen und alles neu zeichnen */
      refreshData() { cache.clear(); runAll(); },
      draw(name, fn) {
        if (fn) {
          const wrap = hooks && hooks.wrap && hooks.wrap[name];
          draws[name] = {fn: wrap && typeof fn === 'function' ? wrap(fn) : fn, made: new WeakMap()};
          return;
        }
        run(name);
      },
      onData() {},
      setLink(id) { history.replaceState(null, '', location.pathname + location.search + '#' + encodeURIComponent(id)); }
    };

    /* Seite einsetzen; Skripte einzeln und in eigenem Block ausführen (wie in der Dashboard-Umgebung) */
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const frag = tpl.content;
    frag.querySelectorAll('meta, title, link').forEach((m) => m.remove());
    if (hooks && hooks.inject) { try { hooks.inject(frag); } catch (e) { console.error('Partien einbauen', e); } }
    const pending = Array.from(frag.querySelectorAll('script')).map((old) => {
      const mark = document.createComment('script');
      const code = old.textContent;
      old.replaceWith(mark);
      return {mark, code};
    });
    root.replaceChildren(frag);
    for (const {mark, code} of pending) {
      const s = document.createElement('script');
      s.textContent = '{\n' + code + '\n}';
      mark.replaceWith(s);
    }
    if (hooks && hooks.ready) { try { hooks.ready(); } catch (e) { console.error('Partien starten', e); } }
    /* Ein- und Ausblenden von Bereichen zeichnet neu (versteckte Elemente werden übersprungen) */
    let queued = false;
    const soon = () => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; runAll(); }); };
    new MutationObserver((ms) => { if (ms.some((m) => (m.target.id || m.target.tagName === 'DETAILS') && !m.target.closest('.rv'))) soon(); })
      .observe(root, {attributes: true, attributeFilter: ['hidden', 'open'], subtree: true});
    /* Breitenänderung (Drehen, Fenstergröße): Diagramme neu zeichnen */
    let lastW = root.clientWidth, t = 0;
    new ResizeObserver(() => {
      const w = root.clientWidth;
      if (Math.abs(w - lastW) < 2) return;
      lastW = w;
      clearTimeout(t);
      t = setTimeout(runAll, 160);
    }).observe(root);
    runAll();
    const h1 = root.querySelector('h1');
    if (h1) { h1.tabIndex = -1; h1.focus({preventScroll: true}); }
  };

  /* ---------------- Abmelden ---------------- */
  $('app-logout').addEventListener('click', async () => {
    const offen = nochOffen();
    const frage = (offen ? offen + (offen === 1 ? ' Eintrag ist' : ' Einträge sind') + ' noch nicht hochgeladen und ' + (offen === 1 ? 'geht' : 'gehen') + ' beim Abmelden verloren.\n\n' : '') +
      'Auf diesem Gerät abmelden? Beim nächsten Öffnen wird das Passwort wieder abgefragt; ein gespeicherter GitHub-Token wird gelöscht.';
    if (!confirm(frage)) return;
    const weg = (await DB.keys() || []).filter((k) => k !== 'settings'); /* Schlüssel, Token, Warteschlangen, Fotos */
    await Promise.all(['main', 'token'].concat(weg).map((k) => DB.del(k)));
    blobUrls.forEach((u) => URL.revokeObjectURL(u));
    location.replace(location.pathname + location.search);
  });

  /* ---------------- Service Worker (offline) ---------------- */
  if ('serviceWorker' in navigator && window.isSecureContext) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then((reg) => {
      /* Beim Zurückkehren in die App nach einer neuen Version schauen (Handy-Apps laufen oft tagelang) */
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch((e) => console.warn('Service Worker', e));
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; } /* erste Installation, kein Update */
      if (!unlocked) { location.reload(); return; }
      const b = $('app-update');
      b.hidden = false;
      b.onclick = () => location.reload();
      showUpdateToast();
    });
  }

  /* Hinweis auf eine neue Version: kleiner Streifen über der Reiterleiste. Wer die App verlässt und zurückkommt,
     bekommt die neue Version automatisch, wenn nichts ungespeichert ist (nichts mehr hochzuladen, kein Dialog, kein Bericht). */
  let toastShown = false;
  const safeToReload = () => !nochOffen() && !document.querySelector('dialog[open]') && !document.body.classList.contains('rp-open');
  function showUpdateToast() {
    if (toastShown) return;
    toastShown = true;
    const t = mk('div', 'sr-toast'); t.id = 'sr-toast'; t.setAttribute('role', 'status');
    const go = mk('button', 'sr-toast-go', 'Jetzt laden'); go.type = 'button'; go.addEventListener('click', () => location.reload());
    const x = mk('button', 'sr-toast-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Hinweis schließen'); x.addEventListener('click', () => t.remove());
    t.append(mk('span', 'sr-toast-t', 'Neue Version verfügbar'), go, x);
    $('app').append(t);
    let left = false;
    document.addEventListener('visibilitychange', async () => {
      if (document.visibilityState === 'hidden') { left = true; return; }
      /* nur mit gemerktem Schlüssel, sonst müsste man das Passwort neu eingeben */
      if (left && safeToReload() && await DB.get()) location.reload();
    });
  }

  if (!window.crypto || !crypto.subtle) {
    say('Dieser Browser kann die Daten nicht entschlüsseln (WebCrypto fehlt). Bitte die Seite über https öffnen.');
    busy(true, 'Nicht möglich');
    return;
  }
  boot();
})();

/* Spieleregal: Änderungen des Besitzers an der Sammlung direkt in der App (Status, Notiz, bezahlter Preis).
   Gespeichert verschlüsselt in aenderungen.enc (SPR1, gleicher Schlüssel wie data.enc), geschrieben wie Partien und Abgänge über die GitHub-Contents-API.
   Die Änderungen liegen als Schicht über data.enc: ein Eintrag je Spiel, darin je Feld der neueste Stand {v, am}; {weg: true} = wieder wie in data.enc.
   Fotos: Feld "foto" {id}, das Bild selbst liegt verschlüsselt in fotos/<id>.enc (zufällige id, wird nie überschrieben).
   Selbst angelegte Spiele: Feld "neu" mit den Angaben (Spielerzahl, Dauer ...); steht das Spiel später in data.enc, gelten dessen Angaben.
   Deshalb kann ein Update vom Rechner nichts überschreiben, was am Handy geändert wurde. Nur das Gerät mit GitHub-Token sieht die Knöpfe. */
(() => {
  'use strict';
  const DATEI = 'aenderungen.enc', FORMAT = 'spieleregal-aenderungen/1', GONE = 'Verkauft';
  const TEXT = ['urteil', 'kaufnotiz', 'notiz'];
  const ORTE = [
    {k: 'regal', t: 'Im Regal', status: 'Besitze'}, {k: 'unterwegs', t: 'Unterwegs', status: 'Unterwegs'},
    {k: 'kaufen', t: 'Kaufen', status: 'Will kaufen', urteil: 'kaufen'}, {k: 'antesten', t: 'Erst antesten', status: 'Will kaufen', urteil: 'antesten'},
    {k: 'offen', t: 'Offen', status: 'Will kaufen', urteil: ''}, {k: 'streichen', t: 'Gestrichen', status: 'Will kaufen', urteil: 'streichen'}
  ];
  const ortVon = (r) => r.status === 'Besitze' ? 'regal' : r.status === 'Unterwegs' ? 'unterwegs' : r.status === 'Will spielen' ? 'antesten'
    : r.status === 'Will kaufen' ? (r.urteil || 'offen') : '';
  /* Vergleich von Namen ohne Groß/klein, Akzente und Satzzeichen (gegen doppelte Spiele) */
  const kern = (s) => String(s || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
  /* Datum (Ortszeit) als JJJJ-MM-TT, für "seit wann auf der Wunschliste" */
  const tag = (am) => { const d = am ? new Date(am) : new Date(); return isNaN(d) ? '' : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const daheim = (k) => k === 'regal' || k === 'unterwegs';

  /* Reine Logik, auch für den Test: zwei Stände je Feld zusammenführen, der neuere gewinnt */
  const mische = (map, liste) => {
    for (const a of liste || []) {
      if (!a || !a.id || !a.f) continue;
      const cur = map.get(a.id) || {id: a.id, f: {}}, f = Object.assign({}, cur.f);
      for (const [k, x] of Object.entries(a.f)) if (x && (!f[k] || String(x.am || '') > String(f[k].am || ''))) f[k] = x;
      map.set(a.id, {id: a.id, f});
    }
    return map;
  };

  const modul = (ctx) => {
    const S = {site: new Map(), known: new Map(), pending: new Set(), fotos: new Set(), sha: null, shaKnown: false, syncing: false, error: '', owner: false, pulled: false, version: 0};
    let abg = null, nachher = null;
    const enc = new TextEncoder(), dec = new TextDecoder();
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const knopf = (cls, text, fn) => { const b = h('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    const unb64 = (s) => { const bin = atob(String(s).replace(/\s+/g, '')); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
    const sealJson = (obj) => ctx.seal(enc.encode(JSON.stringify(obj)));
    const openJson = async (u8) => JSON.parse(dec.decode(await ctx.open(u8)));
    const rowOf = (name) => ctx.allRows.find((r) => r.spiel === name) || null;

    /* ---------- Schicht über den Daten ---------- */
    const kauf = () => { const p = ctx.preise; if (!p) return null; if (!p.kauf) p.kauf = {}; if (!p.kauf.einzeln) p.kauf.einzeln = {}; return p.kauf; };
    const orig = new Map(ctx.allRows.map((r) => [r.spiel, {status: r.status, urteil: r.urteil || '', kaufnotiz: r.kaufnotiz || '', notiz: r.notiz || '', seit: r.seit || '', cover: r.cover, kauf: kauf() ? kauf().einzeln[r.spiel] : undefined}]));
    const stand = () => mische(mische(new Map(), Array.from(S.site.values())), Array.from(S.known.values()));
    const feld = (rec, k) => { const x = rec && rec.f[k]; return x && !x.weg ? x : null; };
    /* Fotos: entschlüsselt als Objekt-URL, verschlüsselt auf dem Gerät gemerkt */
    const urls = new Map(), ID = /^[0-9a-f]{16}$/;
    const fotoVon = (rec) => { const x = feld(rec, 'foto'), id = x && x.v && x.v.id; return ID.test(id || '') ? id : ''; };
    const zeige = (id, klar) => urls.set(id, URL.createObjectURL(new Blob([klar], {type: 'image/jpeg'})));
    const holeFoto = async (id, netz) => {
      const da = await ctx.DB.get('foto-' + id);
      if (da) { try { zeige(id, await ctx.open(da)); return; } catch (e) { await ctx.DB.del('foto-' + id); } }
      if (!netz) return;
      let roh = null;
      const res = await fetch('fotos/' + id + '.enc', {cache: 'no-cache'}).catch(() => null);
      if (res && res.ok) roh = new Uint8Array(await res.arrayBuffer());
      else if (remote().token) { /* gerade erst hochgeladen, die Seite kennt es noch nicht */
        const r = await gh(fileUrl('fotos/' + id + '.enc') + '?ref=' + encodeURIComponent(remote().settings.branch)), j = r.ok ? await r.json() : null;
        if (j && j.content) roh = unb64(j.content);
      }
      if (!roh) return;
      zeige(id, await ctx.open(roh));
      await ctx.DB.put(roh, 'foto-' + id).catch(() => null);
    };
    let fotoLauf = Promise.resolve();
    const ladeFotos = (netz) => (fotoLauf = fotoLauf.then(async () => {
      const fehlt = Array.from(new Set(Array.from(stand().values(), fotoVon))).filter((id) => id && !urls.has(id));
      for (let i = 0; i < fehlt.length; i += 4) await Promise.all(fehlt.slice(i, i + 4).map((id) => holeFoto(id, netz).catch((e) => console.warn('Foto', e))));
      return fehlt.some((id) => urls.has(id));
    }));
    const nachladen = () => ladeFotos(true).then((neu) => { if (neu) update(); });
    const imPaket = (name) => { const k = kauf(); return Boolean(k && (k.pakete || []).some((p) => (p.spiele || []).includes(name))); };
    /* Selbst angelegte Spiele als Zeilen führen */
    const eigene = new Set(), LEER = {jahr: null, beste: '', empfohlen: '', quelle: 'App', fit: null, kurz: '', antesten: '', fuenf: '', preis: '', notiz: '', kaufnotiz: '', urteil: ''};
    const zeilen = (m) => {
      for (const [name, rec] of m) {
        const x = feld(rec, 'neu');
        if (!x || !x.v || (orig.has(name) && !eigene.has(name))) continue;
        const r = rowOf(name), v = x.v, d = {art: v.art === 'Erweiterung' ? 'Erweiterung' : 'Spiel', zu: v.zu || '', min: v.min || null, max: v.max || null, dauer: v.dauer || null, gewicht: v.gewicht || null, bgg: v.bgg || null};
        if (r) { Object.assign(r, d); continue; }
        eigene.add(name);
        orig.set(name, {status: 'Will kaufen', urteil: '', kaufnotiz: '', notiz: '', kauf: undefined});
        const z = Object.assign({spiel: name, status: 'Will kaufen'}, LEER, d);
        ctx.allRows.push(z); if (!ctx.rows.includes(z)) ctx.rows.push(z);
      }
      for (const name of Array.from(eigene)) {
        if (feld(m.get(name), 'neu')) continue;
        eigene.delete(name); orig.delete(name);
        for (const l of [ctx.allRows, ctx.rows]) { const i = l.findIndex((r) => r.spiel === name); if (i >= 0) l.splice(i, 1); }
        if (abg) abg.basis(name, null);
        const k = kauf(); if (k) delete k.einzeln[name];
      }
    };
    const anwenden = () => {
      const m = stand(), k = kauf();
      zeilen(m);
      for (const r of ctx.allRows) {
        const o = orig.get(r.spiel), rec = m.get(r.spiel);
        if (!o) continue;
        for (const t of TEXT) { const x = feld(rec, t); r[t] = x ? String(x.v || '') : o[t]; }
        const bild = urls.get(fotoVon(rec)); r.cover = bild || o.cover; r.foto = bild ? fotoVon(rec) : '';
        const s = feld(rec, 'status'), status = s ? s.v : o.status;
        if (abg) abg.basis(r.spiel, status); else r.status = status;
        const n = eigene.has(r.spiel) ? feld(rec, 'neu') : null; /* selbst angelegt: Tag des Anlegens; vom Regal auf die Liste gestellt: Tag des Verschiebens */
        r.seit = n ? n.v.seit || tag(n.am) : s && /^Will/.test(status) && !/^Will/.test(o.status) ? tag(s.am) : o.seit;
        if (k) {
          const p = feld(rec, 'kauf');
          if (p && p.v != null) k.einzeln[r.spiel] = Object.assign({}, o.kauf, {betrag: Number(p.v), waehrung: 'EUR', ca: false, rechnung: ''});
          else if (p || !o.kauf) delete k.einzeln[r.spiel]; else k.einzeln[r.spiel] = o.kauf;
        }
      }
    };
    const update = () => {
      S.version++;
      anwenden();
      if (abg) abg.update(); else if (window.dash && window.dash.refreshData) window.dash.refreshData();
      if (nachher) nachher();
    };

    /* ---------- lokal, Seite, GitHub ---------- */
    const saveState = async () => {
      try { await ctx.DB.put(await sealJson({known: Array.from(S.known.values()), pending: Array.from(S.pending), fotos: Array.from(S.fotos)}), 'aend-state'); }
      catch (e) { console.warn('Änderungen lokal speichern', e); }
    };
    const loadState = async () => {
      const raw = await ctx.DB.get('aend-state');
      if (!raw) return;
      try { const st = await openJson(raw); mische(S.known, st.known); (st.pending || []).forEach((id) => S.pending.add(id)); (st.fotos || []).forEach((id) => S.fotos.add(id)); }
      catch (e) { await ctx.DB.del('aend-state'); }
    };
    const loadSite = async () => {
      try {
        const res = await fetch(DATEI, {cache: 'no-cache'});
        if (res.status === 404) return;
        if (!res.ok) throw new Error('HTTP ' + res.status);
        S.site = mische(new Map(), (await openJson(new Uint8Array(await res.arrayBuffer()))).aenderungen);
      } catch (e) { if (e instanceof ctx.WrongKey) { S.error = 'Die Änderungen-Datei passt nicht zum Passwort.'; console.warn(e); } }
    };
    const prepare = async () => {
      S.owner = Boolean(await ctx.DB.get('token'));
      await loadState();
      const site = loadSite().then(() => true);
      const da = await Promise.race([site, new Promise((res) => setTimeout(res, 4000))]);
      await ladeFotos(false);
      anwenden();
      if (!da) site.then(update).then(nachladen);
    };
    const remote = () => ctx.partien.remote();
    const fileUrl = (datei = DATEI) => {
      const {settings: s} = remote();
      const parts = s.path.split('/').filter(Boolean).slice(0, -1).concat(datei.split('/')).map(encodeURIComponent).join('/');
      return s.api.replace(/\/+$/, '') + '/repos/' + encodeURIComponent(s.owner) + '/' + encodeURIComponent(s.repo) + '/contents/' + parts;
    };
    const gh = (url, opts = {}) => fetch(url, Object.assign({cache: 'no-store'}, opts, {
      headers: Object.assign({Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + remote().token}, opts.body ? {'Content-Type': 'application/json'} : {})
    }));
    const httpError = (res) => Object.assign(new Error(res.status === 401 ? 'GitHub-Token ungültig oder abgelaufen (Einstellungen).'
      : res.status === 403 ? 'Der Token darf in dieses Repository nicht schreiben.' : 'GitHub antwortet mit Fehler ' + res.status + '.'), {status: res.status});
    const pull = async () => {
      const res = await gh(fileUrl() + '?ref=' + encodeURIComponent(remote().settings.branch));
      if (res.status === 404) { S.sha = null; S.shaKnown = true; return; }
      if (!res.ok) throw httpError(res);
      const j = await res.json();
      if (!j.content) throw Object.assign(new Error('aenderungen.enc ist zu groß.'), {status: 413});
      mische(S.known, (await openJson(unb64(j.content))).aenderungen);
      S.sha = j.sha; S.shaKnown = true;
    };
    /* Fotos zuerst, damit nie ein Eintrag auf ein fehlendes Bild zeigt */
    const pushFotos = async () => {
      const da = new Set(Array.from(stand().values(), fotoVon));
      for (const id of Array.from(S.fotos)) {
        const roh = da.has(id) ? await ctx.DB.get('foto-' + id) : null;
        if (!roh) { S.fotos.delete(id); continue; } /* wieder rückgängig gemacht */
        for (let i = 0; ; i++) {
          const res = await gh(fileUrl('fotos/' + id + '.enc'), {method: 'PUT', body: JSON.stringify({message: 'Sammlung aktualisieren', branch: remote().settings.branch, content: b64(roh)})});
          if (res.ok) break;
          if (res.status === 422 && /sha/.test(await res.text())) break; /* liegt schon dort */
          if (res.status === 409 && i < 3) { await new Promise((r) => setTimeout(r, 400 * (i + 1))); continue; }
          throw httpError(res);
        }
        S.fotos.delete(id);
        await saveState();
      }
    };
    const push = async () => {
      const body = {message: 'Sammlung aktualisieren', branch: remote().settings.branch,
        content: b64(await sealJson({format: FORMAT, geaendert: new Date().toISOString(), aenderungen: Array.from(stand().values())}))};
      if (S.sha) body.sha = S.sha;
      return gh(fileUrl(), {method: 'PUT', body: JSON.stringify(body)});
    };
    const sync = async (opts = {}) => {
      if (!remote().token || S.syncing) return;
      if (!navigator.onLine && !opts.force) { zustand(); return; }
      S.syncing = true;
      const vorher = JSON.stringify(Array.from(stand().values()));
      try {
        for (let i = 0; i < 5; i++) {
          if (!S.shaKnown || opts.pull) { await pull(); opts.pull = false; }
          if (!S.pending.size) break;
          const v = S.version;
          await pushFotos();
          const res = await push();
          if (res.ok) { const j = await res.json(); S.sha = j.content && j.content.sha; if (v === S.version) { S.pending.clear(); break; } continue; } /* währenddessen neu geändert: noch einmal */
          if (res.status === 409 || res.status === 422) { S.shaKnown = false; continue; }
          throw httpError(res);
        }
        S.error = S.pending.size ? 'Hochladen nach mehreren Versuchen nicht gelungen.' : '';
      } catch (e) {
        S.error = e && e.status ? e.message : (e instanceof ctx.WrongKey ? 'aenderungen.enc passt nicht zum Passwort.' : 'Keine Verbindung zu GitHub. Wird später hochgeladen.');
      } finally {
        S.syncing = false;
        await saveState();
        if (JSON.stringify(Array.from(stand().values())) !== vorher) update(); else zustand();
        nachladen();
      }
    };

    /* ---------- Ändern ---------- */
    /* neu: {status, urteil, kaufnotiz, notiz, kauf}; undefined = zurück auf den Stand aus data.enc */
    const setze = async (liste) => {
      for (const [name, neu] of liste) {
        let am = new Date().toISOString();
        const alt = stand().get(name), f = {};
        for (const k of Object.keys(neu)) {
          const war = alt && alt.f[k]; if (war && String(war.am) >= am) am = new Date(Date.parse(war.am) + 1).toISOString(); /* Uhr eines anderen Geräts geht vor */
          f[k] = neu[k] === undefined ? {weg: true, am} : {v: neu[k], am};
        }
        mische(S.known, [{id: name, f}]);
        S.pending.add(name);
        if (neu.foto) S.fotos.add(neu.foto.id); /* auch nach Rückgängig; liegt es schon auf GitHub, merkt pushFotos das */
        S.version++; /* sofort: ein gerade laufendes Hochladen darf diese Änderung nicht als erledigt abhaken */
      }
      await saveState();
      update();
      sync();
    };
    const wert = (name, k) => { const x = feld(stand().get(name), k); return x ? x.v : undefined; };
    const speichere = async (liste, text) => {
      const zurueck = liste.map(([name, neu]) => { const z = {}; for (const k of Object.keys(neu)) z[k] = wert(name, k); return [name, z]; });
      await setze(liste);
      melde(text, () => setze(zurueck).then(() => melde('Rückgängig gemacht')));
    };
    const FELDER = ['neu', 'status', 'urteil', 'kaufnotiz', 'notiz', 'kauf', 'foto'];
    const alles = () => { const z = {}; for (const k of FELDER) z[k] = undefined; return z; }; /* alle Felder zurücksetzen */
    const schliesseDetails = (name) => { const e = document.querySelector('.sr-det'); if (e && e.getAttribute('aria-label') === name) history.back(); };
    const verschiebe = (name, ort) => {
      const o = ORTE.find((x) => x.k === ort), basis = orig.get(name), neu = {status: o.status};
      if (o.urteil != null) neu.urteil = o.urteil;
      if (ort === 'antesten' && basis && basis.status === 'Will spielen') { neu.status = 'Will spielen'; neu.urteil = ''; }
      return neu;
    };

    /* ---------- Meldung unten mit "Rückgängig" ---------- */
    let toast = null, uhr = 0;
    const melde = (text, undo) => {
      if (toast) toast.remove();
      clearTimeout(uhr);
      const t = toast = h('div', 'sr-toast ae-toast'); t.setAttribute('role', 'status');
      const zu = () => { t.remove(); if (toast === t) toast = null; };
      t.append(h('span', 'sr-toast-t', text));
      if (undo) t.append(knopf('sr-toast-go ae-undo', 'Rückgängig', () => { zu(); undo(); }));
      const x = knopf('sr-toast-x', '×', zu); x.setAttribute('aria-label', 'Hinweis schließen'); t.append(x);
      document.body.append(t);
      uhr = setTimeout(zu, undo ? 9000 : 3500);
    };

    /* ---------- Dialog "Bearbeiten" ---------- */
    const feldEl = (label, control) => { const w = h('label', 'pt-field'); w.append(h('span', 'pt-label', label), control); return w; };
    const partienVon = (name) => (ctx.partien.playsList ? ctx.partien.playsList() : []).filter((p) => p.spiel === name || (p.erweiterungen || []).includes(name)).length;
    const zahl = (el, von, bis, komma) => { /* leer = null, falsch = NaN */
      const s = el.value.trim().replace(',', '.'); if (!s) return null;
      const n = Number(s); return (komma ? /^\d+(\.\d+)?$/ : /^\d+$/).test(s) && n >= von && n <= bis ? n : NaN;
    };
    /* name leer = neues Spiel anlegen */
    const bearbeiten = (name, vorwahl) => {
      const neuesSpiel = !name, r = neuesSpiel ? Object.assign({spiel: '', status: ''}, LEER) : rowOf(name);
      if (!S.owner || !r || r.status === GONE) return;
      const eigen = neuesSpiel || eigene.has(name), gespielt = neuesSpiel ? 0 : partienVon(name);
      const start = ortVon(r); let ort = vorwahl || start;
      const d = h('dialog', 'pt-dlg ae-dlg'); d.setAttribute('aria-labelledby', 'ae-t');
      const f = h('form', 'pt-form'); f.noValidate = true;
      const top = h('div', 'pt-dlg-head'), t = h('h2', 'pt-dlg-t', neuesSpiel ? 'Neues Spiel' : 'Spiel bearbeiten'); t.id = 'ae-t';
      const x = knopf('pt-iconbtn', '✕', () => d.close()); x.setAttribute('aria-label', 'Schließen'); top.append(t, x);
      const game = h('div', 'ab-dlg-game'), gt = h('span', 'ab-dlg-gt'); gt.append(h('b', null, name || ''));
      /* Angaben: nur bei selbst angelegten Spielen, der Rest kommt vom Rechner */
      const eing = (id, wertAlt, ph, modus) => { const i = h('input', 'pt-input'); i.type = 'text'; i.id = id; i.autocomplete = 'off'; i.placeholder = ph; if (modus) i.inputMode = modus; i.value = wertAlt == null ? '' : String(wertAlt).replace('.', ','); return i; };
      const nameEl = eing('ae-name', r.spiel, 'z. B. Azul'); nameEl.maxLength = 90; nameEl.disabled = gespielt > 0;
      const minEl = eing('ae-min', r.min, '2', 'numeric'), maxEl = eing('ae-max', r.max, '4', 'numeric'), dauerEl = eing('ae-dauer', r.dauer, '60', 'numeric');
      const gewEl = eing('ae-gewicht', r.gewicht, '2,5', 'decimal'), bggEl = eing('ae-bgg', r.bgg, '7,8', 'decimal');
      const zuEl = h('select', 'pt-input'); zuEl.id = 'ae-zu';
      const option = (v, text) => { const o = h('option', null, text); o.value = v; zuEl.append(o); };
      option('', 'Nein, eigenes Spiel');
      ctx.allRows.filter((x) => x.art !== 'Erweiterung' && x.status !== GONE && x.spiel !== name).map((x) => x.spiel).sort((a, b) => a.localeCompare(b, 'de')).forEach((s) => option(s, s));
      zuEl.value = r.zu || '';
      const angaben = h('details', 'ae-angaben'), reihe = (...els) => { const w = h('div', 'ae-reihe'); w.append(...els); return w; };
      angaben.append(h('summary', null, 'Mehr Angaben (freiwillig)'),
        reihe(feldEl('Spieler von', minEl), feldEl('bis', maxEl), feldEl('Dauer (Min.)', dauerEl)),
        reihe(feldEl('Gewicht (1–5)', gewEl), feldEl('BGG-Wertung', bggEl)), feldEl('Erweiterung zu', zuEl));
      angaben.open = !neuesSpiel;
      /* Foto: aufnehmen oder auswählen, Ecken antippen (foto.js); bild: undefined = unverändert, null = entfernen */
      let bild; const platz = h('span', 'fo-platz');
      const zeigBild = (url) => {
        if (url) { const i = h('img', 'fo-neu'); i.src = url; i.alt = 'Neues Foto'; platz.replaceChildren(i); }
        else platz.replaceChildren(!neuesSpiel && window.BGU && window.BGU.cover ? window.BGU.cover(bild === null ? Object.assign({}, r, {cover: orig.get(name).cover}) : r, 'sm') : h('span', 'fo-leer'));
      };
      const datei = h('input'); datei.type = 'file'; datei.accept = 'image/*'; datei.id = 'fo-datei'; datei.hidden = true;
      const fotoB = knopf('pt-btn is-ghost is-sm', '', () => datei.click()); fotoB.id = 'fo-start';
      const fotoWeg = knopf('pt-linkbtn', 'Foto entfernen', () => { bild = r.foto ? null : undefined; malFoto(); }); fotoWeg.id = 'fo-weg';
      const malFoto = () => { const hat = bild ? true : bild === undefined && Boolean(r.foto); zeigBild(bild && bild.url); fotoWeg.hidden = !hat; fotoB.textContent = hat || (r.cover && !neuesSpiel && bild === undefined) ? 'Neues Foto' : 'Foto hinzufügen'; };
      datei.addEventListener('change', async () => {
        const wahl = datei.files[0]; datei.value = ''; if (!wahl) return;
        msg.hidden = true;
        try { const e2 = await window.SpieleregalFoto.ecken(wahl); if (e2) { bild = e2; malFoto(); } }
        catch (err) { console.warn(err); fehler('Dieses Bild kann der Browser nicht öffnen. Bitte als JPG oder PNG versuchen.', fotoB); }
      });
      const fk = h('span', 'fo-knoepfe'); if (window.SpieleregalFoto) fk.append(fotoB, fotoWeg, datei); gt.append(fk);
      game.append(platz, gt); malFoto();
      const entwurf = {merk: r.kaufnotiz || r.kurz || '', heim: r.notiz || ''}, anfang = Object.assign({}, entwurf);
      const notiz = h('textarea', 'pt-input'); notiz.id = 'ae-notiz'; notiz.rows = 2; notiz.placeholder = 'z. B. viel Interaktion, langsamer Start';
      const art = () => (daheim(ort) ? 'heim' : 'merk');
      notiz.value = entwurf[art()];
      notiz.addEventListener('input', () => { entwurf[art()] = notiz.value; });
      const preis = h('input', 'pt-input'); preis.type = 'text'; preis.inputMode = 'decimal'; preis.id = 'ae-preis'; preis.autocomplete = 'off'; preis.placeholder = 'z. B. 35';
      const k = kauf(), e = k && k.einzeln[name], paket = imPaket(name), fremd = Boolean(e && String(e.waehrung || 'EUR').toUpperCase() !== 'EUR');
      const preisAlt = e && !fremd && e.betrag != null ? String(e.betrag).replace('.', ',') : ''; preis.value = preisAlt;
      const preisFeld = feldEl('Bezahlt € (optional, sieht nur dein Gerät)', preis);
      const hinweis = h('p', 'pt-box-s', paket ? 'Der Preis steckt in einem Paket, den ändere ich nicht einzeln.' : fremd ? 'Bezahlt in ' + e.waehrung + ': ' + String(e.betrag).replace('.', ',') : '');
      const chips = h('div', 'ab-chips ae-orte'); chips.setAttribute('role', 'radiogroup'); chips.setAttribute('aria-label', 'Wo steht es?');
      const male = () => {
        chips.querySelectorAll('.pt-chip').forEach((b) => { const an = b.dataset.val === ort; b.setAttribute('aria-checked', String(an)); b.setAttribute('aria-pressed', String(an)); });
        notiz.value = entwurf[art()];
        preisFeld.hidden = !daheim(ort) || !k || paket || fremd; hinweis.hidden = !daheim(ort) || !hinweis.textContent;
      };
      for (const o of ORTE) { const b = knopf('pt-chip', o.t, () => { ort = o.k; male(); }); b.dataset.val = o.k; b.setAttribute('role', 'radio'); chips.append(b); }
      const ow = h('div', 'pt-field'); ow.append(h('span', 'pt-label', 'Wo steht es?'), chips);
      const msg = h('p', 'pt-msg'); msg.hidden = true; msg.setAttribute('role', 'alert');
      const foot = h('div', 'pt-dlg-foot'), save = h('button', 'pt-btn', neuesSpiel ? 'Anlegen' : 'Speichern'); save.type = 'submit'; save.id = 'ae-save';
      const fehler = (text, el) => { msg.hidden = false; msg.textContent = text; if (angaben.contains(el)) angaben.open = true; el.focus(); };
      if (eigen && !neuesSpiel && !gespielt) {
        const l = knopf('pt-btn is-ghost', 'Löschen', () => {
          if (!l.dataset.sicher) { l.dataset.sicher = '1'; l.textContent = 'Wirklich löschen?'; return; }
          d.close(); schliesseDetails(name);
          speichere([[name, alles()]], 'Gelöscht: ' + name);
        });
        l.id = 'ae-weg'; foot.append(l);
      }
      foot.append(h('span', 'pt-spacer'), save);
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (save.disabled) return;
        let ziel = name;
        const neu = {}, roh = preis.value.trim().replace(/\s|€/g, '').replace(',', '.');
        if (eigen) {
          ziel = nameEl.value.replace(/\s+/g, ' ').trim();
          if (!kern(ziel)) return fehler('Bitte einen Namen eintragen.', nameEl);
          const doppelt = kern(ziel) !== kern(name) && ctx.allRows.find((q) => kern(q.spiel) === kern(ziel));
          if (doppelt) return fehler('Gibt es schon: ' + doppelt.spiel + (doppelt.status === GONE ? ' (bei den Abgängen)' : ''), nameEl);
          let mi = zahl(minEl, 1, 99), ma = zahl(maxEl, 1, 99);
          if (Number.isNaN(mi)) return fehler('Spielerzahl bitte als ganze Zahl.', minEl);
          if (Number.isNaN(ma)) return fehler('Spielerzahl bitte als ganze Zahl.', maxEl);
          if (mi == null) mi = ma; if (ma == null) ma = mi;
          if (mi != null && mi > ma) return fehler('„von“ ist größer als „bis“.', minEl);
          const v = {art: zuEl.value ? 'Erweiterung' : 'Spiel', zu: zuEl.value, min: mi, max: ma, dauer: zahl(dauerEl, 1, 6000), gewicht: zahl(gewEl, 1, 5, true), bgg: zahl(bggEl, 1, 10, true)};
          if (Number.isNaN(v.dauer)) return fehler('Dauer bitte in Minuten, z. B. 90.', dauerEl);
          if (Number.isNaN(v.gewicht)) return fehler('Gewicht bitte von 1 bis 5, z. B. 2,5.', gewEl);
          if (Number.isNaN(v.bgg)) return fehler('BGG-Wertung bitte von 1 bis 10, z. B. 7,8.', bggEl);
          const alt = wert(name, 'neu'), seit = neuesSpiel ? tag() : alt && alt.seit; if (seit) v.seit = seit;
          if (neuesSpiel || JSON.stringify(v) !== JSON.stringify(alt)) neu.neu = v;
        }
        if (!preisFeld.hidden && preis.value.trim() !== preisAlt) {
          if (roh && !/^\d+(\.\d{1,2})?$/.test(roh)) return fehler('Preis bitte als Zahl, z. B. 35 oder 12,50.', preis);
          neu.kauf = roh ? Number(roh) : null;
        }
        if (ort !== start || neuesSpiel) Object.assign(neu, verschiebe(name, ort));
        if (entwurf[art()].trim() !== anfang[art()].trim()) neu[daheim(ort) ? 'notiz' : 'kaufnotiz'] = entwurf[art()].trim();
        if (bild) {
          save.disabled = true;
          const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
          try { await ctx.DB.put(await ctx.seal(bild.bytes), 'foto-' + id); }
          catch (err) { console.warn(err); save.disabled = false; return fehler('Das Foto passt nicht mehr in den Speicher dieses Geräts.', fotoB); }
          urls.set(id, bild.url); neu.foto = {id};
        } else if (bild === null) neu.foto = undefined;
        d.close();
        if (neuesSpiel) { speichere([[ziel, Object.assign(alles(), neu)]], 'Angelegt: ' + ziel); return; }
        if (ziel !== name) { /* umbenennen: neuer Eintrag mit allem, alter weg */
          const alt = {}; for (const q of FELDER) alt[q] = wert(name, q);
          schliesseDetails(name);
          const u = [[ziel, Object.assign(alles(), alt, neu)], [name, alles()]];
          for (const q of ctx.allRows.filter((y) => y.zu === name && eigene.has(y.spiel))) u.push([q.spiel, {neu: Object.assign({}, wert(q.spiel, 'neu'), {zu: ziel})}]);
          speichere(u, 'Umbenannt: ' + ziel); return;
        }
        if (!Object.keys(neu).length) return;
        speichere([[name, neu]], ort !== start ? 'Verschoben: ' + ORTE.find((o) => o.k === ort).t : 'Gespeichert');
      });
      f.append(top);
      f.append(game);
      if (eigen) f.append(feldEl(gespielt ? 'Name (fest, es gibt schon Partien)' : 'Name', nameEl));
      f.append(ow, feldEl('Notiz', notiz), preisFeld, hinweis);
      if (eigen) f.append(angaben);
      f.append(msg, foot);
      male();
      d.append(f);
      d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
      document.body.append(d);
      d.showModal();
      if (neuesSpiel) nameEl.focus();
    };
    /* Knopf "Neues Spiel" im Regal und auf der Merkliste (per CSS nur für den Besitzer sichtbar) */
    const inject = (frag) => {
      const bau = (ort, kurz) => { const b = knopf('pt-btn is-ghost is-sm ae-neu', '', () => bearbeiten('', ort)); b.setAttribute('aria-label', 'Neues Spiel anlegen'); b.title = 'Neues Spiel anlegen'; b.append(h('span', null, '+'), h('span', kurz ? 'ae-neu-t' : null, ' Neues Spiel')); return b; };
      const vt = frag.querySelector('.bg-viewtg'); if (vt) vt.before(bau('regal', true));
      const g = frag.querySelector('#wunsch [data-toggle="streichen"]'); if (g) g.before(bau('kaufen'));
    };

    /* Knöpfe in der Detailansicht (nur Besitzer) */
    const knoepfe = (name) => {
      const r = rowOf(name);
      if (!S.owner || !r || r.status === GONE) return null;
      const w = h('div', 'ae-knoepfe'), ort = ortVon(r);
      if (ort === 'unterwegs') w.append(knopf('sr-det-btn ae-da', 'Ist angekommen', () => speichere([[name, {status: 'Besitze'}]], 'Steht jetzt im Regal')));
      else if (!daheim(ort)) w.append(knopf('sr-det-btn ae-gekauft', 'Gekauft', () => bearbeiten(name, 'regal')));
      w.append(knopf('sr-det-btn ae-edit', 'Bearbeiten', () => bearbeiten(name)));
      return w;
    };

    /* ---------- Merkliste: Karten öffnen die Details, Stift zum Bearbeiten ---------- */
    const merkliste = (el) => {
      el.querySelectorAll('.bg-witem').forEach((c) => {
        const name = c.dataset.spiel; if (!name) return;
        c.classList.add('ae-klick'); c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', 'Details: ' + name);
        const auf = () => { if (ctx.openDetail) ctx.openDetail(name); };
        c.addEventListener('click', (ev) => { if (!ev.target.closest('button, a')) auf(); });
        c.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === c) { ev.preventDefault(); auf(); } });
        if (!S.owner) return;
        const b = knopf('ae-stift', '', () => bearbeiten(name)); b.setAttribute('aria-label', 'Bearbeiten: ' + name); b.title = 'Bearbeiten';
        b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/></svg>';
        c.append(b);
      });
    };
    /* Erweiterungen auf der Karte des Grundspiels: antippen öffnet ihre eigenen Details */
    const erweiterungen = (el) => {
      el.querySelectorAll('.bg-exps li > span[title]').forEach((s) => {
        const b = knopf('ae-erw', s.textContent, () => { if (ctx.openDetail) ctx.openDetail(s.title); }); b.title = s.title; b.setAttribute('aria-label', 'Details: ' + s.title);
        s.replaceWith(b);
      });
    };
    /* Hinweis über der Merkliste, wenn etwas noch nicht hochgeladen ist */
    const zustand = () => {
      const p = document.getElementById('wunsch-uebersicht'); if (!p) return;
      let z = document.getElementById('ae-zustand');
      if (!S.owner || S.syncing || !(S.pending.size || S.error)) { if (z) z.remove(); return; }
      if (!z) { z = h('div', 'pt-sync is-warn'); z.id = 'ae-zustand'; p.before(z); }
      z.replaceChildren(document.createTextNode((S.pending.size ? S.pending.size + (S.pending.size === 1 ? ' Änderung' : ' Änderungen') + ' noch nicht hochgeladen. ' : '') + S.error + ' '),
        knopf('pt-linkbtn', 'Jetzt hochladen', () => sync({force: true})));
    };

    const ready = () => {
      nachladen();
      if (window.dash) window.dash.draw('wunsch-lane');
      zustand();
      window.addEventListener('sr-refresh', () => {
        const owner = Boolean(ctx.partien.isOwner());
        if (owner !== S.owner) { S.owner = owner; window.dash.draw('wunsch-lane'); if (nachher) nachher(); zustand(); }
        if (owner && !S.pulled) { S.pulled = true; sync({pull: true}); }
      });
      window.addEventListener('online', () => { if (S.pending.size) sync(); });
      /* Nur für automatische Tests: Zustand ablesen (keine Daten) */
      window.srAendState = () => ({pending: S.pending.size + S.fotos.size, syncing: S.syncing, error: S.error, owner: S.owner, n: stand().size});
    };
    return {prepare, inject, ready, pendingCount: () => S.pending.size, knoepfe, bearbeiten, wrap: {'wunsch-lane': (fn) => (el) => { fn(el); merkliste(el); }, 'regal-karten': (fn) => (el) => { fn(el); erweiterungen(el); }},
      verbinde: (o) => { if (o.abg) abg = o.abg; if (o.openDetail) ctx.openDetail = o.openDetail; if (o.nachher) nachher = o.nachher; }};
  };
  modul.mische = mische;
  window.SpieleregalAenderungen = modul;
})();

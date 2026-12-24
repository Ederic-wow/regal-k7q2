/* Spieleregal: Änderungen des Besitzers an der Sammlung direkt in der App (Status, Notiz, bezahlter Preis).
   Gespeichert verschlüsselt in aenderungen.enc (SPR1, gleicher Schlüssel wie data.enc), geschrieben wie Partien und Abgänge über die GitHub-Contents-API.
   Die Änderungen liegen als Schicht über data.enc: ein Eintrag je Spiel, darin je Feld der neueste Stand {v, am}; {weg: true} = wieder wie in data.enc.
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
    const S = {site: new Map(), known: new Map(), pending: new Set(), sha: null, shaKnown: false, syncing: false, error: '', owner: false, pulled: false, version: 0};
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
    const orig = new Map(ctx.allRows.map((r) => [r.spiel, {status: r.status, urteil: r.urteil || '', kaufnotiz: r.kaufnotiz || '', notiz: r.notiz || '', kauf: kauf() ? kauf().einzeln[r.spiel] : undefined}]));
    const stand = () => mische(mische(new Map(), Array.from(S.site.values())), Array.from(S.known.values()));
    const feld = (rec, k) => { const x = rec && rec.f[k]; return x && !x.weg ? x : null; };
    const imPaket = (name) => { const k = kauf(); return Boolean(k && (k.pakete || []).some((p) => (p.spiele || []).includes(name))); };
    const anwenden = () => {
      const m = stand(), k = kauf();
      for (const r of ctx.allRows) {
        const o = orig.get(r.spiel), rec = m.get(r.spiel);
        if (!o) continue;
        for (const t of TEXT) { const x = feld(rec, t); r[t] = x ? String(x.v || '') : o[t]; }
        const s = feld(rec, 'status'), status = s ? s.v : o.status;
        if (abg) abg.basis(r.spiel, status); else r.status = status;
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
      try { await ctx.DB.put(await sealJson({known: Array.from(S.known.values()), pending: Array.from(S.pending)}), 'aend-state'); }
      catch (e) { console.warn('Änderungen lokal speichern', e); }
    };
    const loadState = async () => {
      const raw = await ctx.DB.get('aend-state');
      if (!raw) return;
      try { const st = await openJson(raw); mische(S.known, st.known); (st.pending || []).forEach((id) => S.pending.add(id)); }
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
      anwenden();
      if (!da) site.then(update);
    };
    const remote = () => ctx.partien.remote();
    const fileUrl = () => {
      const {settings: s} = remote();
      const parts = s.path.split('/').filter(Boolean).slice(0, -1).concat(DATEI).map(encodeURIComponent).join('/');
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
          if (i > 0 || !S.shaKnown || opts.pull) { await pull(); opts.pull = false; }
          if (!S.pending.size) break;
          const v = S.version, res = await push();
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
      }
    };

    /* ---------- Ändern ---------- */
    /* neu: {status, urteil, kaufnotiz, notiz, kauf}; undefined = zurück auf den Stand aus data.enc */
    const setze = async (name, neu) => {
      let am = new Date().toISOString();
      const alt = stand().get(name), f = {};
      for (const k of Object.keys(neu)) {
        const war = alt && alt.f[k]; if (war && String(war.am) >= am) am = new Date(Date.parse(war.am) + 1).toISOString(); /* Uhr eines anderen Geräts geht vor */
        f[k] = neu[k] === undefined ? {weg: true, am} : {v: neu[k], am};
      }
      mische(S.known, [{id: name, f}]);
      S.pending.add(name);
      await saveState();
      update();
      sync();
    };
    const wert = (name, k) => { const x = feld(stand().get(name), k); return x ? x.v : undefined; };
    const speichere = async (name, neu, text) => {
      const zurueck = {}; for (const k of Object.keys(neu)) zurueck[k] = wert(name, k);
      await setze(name, neu);
      melde(text, () => setze(name, zurueck).then(() => melde('Rückgängig gemacht')));
    };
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
    const bearbeiten = (name, vorwahl) => {
      const r = rowOf(name);
      if (!S.owner || !r || r.status === GONE) return;
      const start = ortVon(r); let ort = vorwahl || start;
      const d = h('dialog', 'pt-dlg ae-dlg'); d.setAttribute('aria-labelledby', 'ae-t');
      const f = h('form', 'pt-form'); f.noValidate = true;
      const top = h('div', 'pt-dlg-head'), t = h('h2', 'pt-dlg-t', 'Spiel bearbeiten'); t.id = 'ae-t';
      const x = knopf('pt-iconbtn', '✕', () => d.close()); x.setAttribute('aria-label', 'Schließen'); top.append(t, x);
      const game = h('div', 'ab-dlg-game'), gt = h('span', 'ab-dlg-gt'); gt.append(h('b', null, name));
      game.append(window.BGU && window.BGU.cover ? window.BGU.cover(r, 'sm') : h('span'), gt);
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
      const foot = h('div', 'pt-dlg-foot'), save = h('button', 'pt-btn', 'Speichern'); save.type = 'submit'; save.id = 'ae-save';
      foot.append(h('span', 'pt-spacer'), save);
      f.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const neu = {}, roh = preis.value.trim().replace(/\s|€/g, '').replace(',', '.');
        if (!preisFeld.hidden && preis.value.trim() !== preisAlt) {
          if (roh && !/^\d+(\.\d{1,2})?$/.test(roh)) { msg.hidden = false; msg.textContent = 'Preis bitte als Zahl, z. B. 35 oder 12,50.'; preis.focus(); return; }
          neu.kauf = roh ? Number(roh) : null;
        }
        if (ort !== start) Object.assign(neu, verschiebe(name, ort));
        if (entwurf[art()].trim() !== anfang[art()].trim()) neu[daheim(ort) ? 'notiz' : 'kaufnotiz'] = entwurf[art()].trim();
        d.close();
        if (!Object.keys(neu).length) return;
        speichere(name, neu, ort !== start ? 'Verschoben: ' + ORTE.find((o) => o.k === ort).t : 'Gespeichert');
      });
      f.append(top, game, ow, feldEl('Notiz', notiz), preisFeld, hinweis, msg, foot);
      male();
      d.append(f);
      d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
      document.body.append(d);
      d.showModal();
    };

    /* Knöpfe in der Detailansicht (nur Besitzer) */
    const knoepfe = (name) => {
      const r = rowOf(name);
      if (!S.owner || !r || r.status === GONE) return null;
      const w = h('div', 'ae-knoepfe'), ort = ortVon(r);
      if (ort === 'unterwegs') w.append(knopf('sr-det-btn ae-da', 'Ist angekommen', () => speichere(name, {status: 'Besitze'}, 'Steht jetzt im Regal')));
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
      if (window.dash) window.dash.draw('wunsch-lane');
      zustand();
      window.addEventListener('sr-refresh', () => {
        const owner = Boolean(ctx.partien.isOwner());
        if (owner !== S.owner) { S.owner = owner; window.dash.draw('wunsch-lane'); if (nachher) nachher(); zustand(); }
        if (owner && !S.pulled) { S.pulled = true; sync({pull: true}); }
      });
      window.addEventListener('online', () => { if (S.pending.size) sync(); });
      /* Nur für automatische Tests: Zustand ablesen (keine Daten) */
      window.srAendState = () => ({pending: S.pending.size, syncing: S.syncing, error: S.error, owner: S.owner, n: stand().size});
    };
    return {prepare, ready, knoepfe, bearbeiten, wrap: {'wunsch-lane': (fn) => (el) => { fn(el); merkliste(el); }},
      verbinde: (o) => { if (o.abg) abg = o.abg; if (o.openDetail) ctx.openDetail = o.openDetail; if (o.nachher) nachher = o.nachher; }};
  };
  modul.mische = mische;
  window.SpieleregalAenderungen = modul;
})();

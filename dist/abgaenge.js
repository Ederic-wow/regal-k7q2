/* Spieleregal: Abgänge (Spiele, die die Sammlung verlassen haben: verkauft, verschenkt, getauscht, aussortiert).
   Gespeichert verschlüsselt in abgaenge.enc (SPR1, gleicher Schlüssel wie data.enc/plays.enc, frischer IV je Schreibvorgang),
   geschrieben wie die Partien über die GitHub-Contents-API (sha, Konflikt -> neu laden, zusammenführen, erneut schreiben; Offline-Warteschlange).
   Ein abgegebenes Spiel bekommt in der App den Status "Verkauft": es verschwindet aus Regal, Zahlen, Spielabend und Regalwert.
   Nur das Gerät mit GitHub-Token (Besitzer) sieht Reiter, Liste und Knöpfe; auf anderen Geräten fehlen abgegebene Spiele einfach.
   Hinweis: Wer das Passwort kennt, kann abgaenge.enc technisch entschlüsseln. Das Verstecken ist nur eine Frage der Oberfläche. */
(() => {
  'use strict';

  const GRUENDE = ['Verkauft', 'Verschenkt', 'Getauscht', 'Aussortiert', 'Sonstiges'];
  const GONE = 'Verkauft';
  const SITE_URL = 'abgaenge.enc';
  const FORMAT = 'spieleregal-abgaenge/1';
  const IN_REGAL = new Set(['Besitze', 'Unterwegs']);

  window.SpieleregalAbgaenge = (ctx) => {
    const S = {site: new Map(), known: new Map(), pending: new Set(), sha: null, shaKnown: false, syncing: false,
      error: '', siteError: '', owner: false, filter: '', loaded: false, pulled: false};
    const enc = new TextEncoder(), dec = new TextDecoder();

    /* ---------- Helfer ---------- */
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const svg = (d, cls) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', cls || 'pt-i'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
    const I = {
      box: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
      back: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
      edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
      close: 'M6 6l12 12M18 6L6 18',
      cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z'
    };
    const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
    const nowIso = () => new Date().toISOString();
    const fmtDate = (iso) => { if (!iso) return ''; const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('de-DE', {day: 'numeric', month: 'short', year: 'numeric'}); };
    const eur = (v) => { const r = Math.round(Number(v) * 100) / 100; return r.toLocaleString('de-DE', {minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2}) + ' €'; };
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    const unb64 = (s) => { const bin = atob(String(s).replace(/\s+/g, '')); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
    const U = () => window.BGU;
    const rowOf = (name) => ctx.allRows.find((r) => r.spiel === name) || {spiel: name, status: '', art: 'Spiel'};
    const cover = (name) => (U() && U().cover ? U().cover(rowOf(name), 'sm') : h('span', 'bg-cover is-sm'));
    const sealJson = async (obj) => ctx.seal(enc.encode(JSON.stringify(obj)));
    const openJson = async (u8) => JSON.parse(dec.decode(await ctx.open(u8)));

    /* ---------- Datenmodell: ein Eintrag je Spiel (id = Spielname), neuester Stand gewinnt ---------- */
    const orig = new Map(ctx.allRows.map((r) => [r.spiel, r.status]));
    const merge = (map, list) => {
      for (const a of list || []) {
        if (!a || !a.id) continue;
        const cur = map.get(a.id);
        if (!cur || String(a.geaendert || '') > String(cur.geaendert || '')) map.set(a.id, a);
      }
      return map;
    };
    const recMap = () => { const m = new Map(S.site); merge(m, Array.from(S.known.values())); return m; };
    /* Zeilen, die schon in den Daten "Verkauft" sind, erscheinen automatisch; ein gespeicherter Eintrag überschreibt sie */
    const effective = () => {
      const m = new Map();
      for (const r of ctx.allRows) {
        if (orig.get(r.spiel) === GONE) m.set(r.spiel, {id: r.spiel, spiel: r.spiel, grund: 'Verkauft', datum: '', notiz: r.notiz || '', erloes: '', vorher: 'Besitze', aktiv: true, auto: true});
      }
      for (const a of recMap().values()) if (a.spiel && orig.has(a.spiel)) m.set(a.spiel, a);
      return m;
    };
    const list = () => Array.from(effective().values()).filter((a) => a.aktiv)
      .sort((a, b) => String(b.datum || '').localeCompare(String(a.datum || '')) || a.spiel.localeCompare(b.spiel, 'de'));
    const goneNames = () => list().map((a) => a.spiel);
    const isOwner = () => S.owner;

    /* Status der Zeilen anpassen; Freunde (ohne Token) bekommen abgegebene Spiele gar nicht erst zu sehen */
    const apply = () => {
      const eff = effective();
      for (const r of ctx.allRows) {
        const o = orig.get(r.spiel), e = eff.get(r.spiel);
        r.status = !e ? o : e.aktiv ? GONE : (o === GONE ? (e.vorher && e.vorher !== GONE ? e.vorher : 'Besitze') : o);
      }
      const keep = S.owner ? ctx.allRows : ctx.allRows.filter((r) => r.status !== GONE);
      ctx.rows.length = 0;
      ctx.rows.push(...keep);
      document.body.classList.toggle('sr-owner', S.owner);
    };

    /* ---------- lokal und von der Seite laden ---------- */
    const saveState = async () => {
      try { await ctx.DB.put(await sealJson({known: Array.from(S.known.values()), pending: Array.from(S.pending), sha: S.sha}), 'abg-state'); }
      catch (e) { console.warn('Abgänge lokal speichern', e); }
    };
    const loadState = async () => {
      const raw = await ctx.DB.get('abg-state');
      if (!raw) return;
      try { const st = await openJson(raw); merge(S.known, st.known); (st.pending || []).forEach((id) => S.pending.add(id)); }
      catch (e) { await ctx.DB.del('abg-state'); }
    };
    const loadSite = async () => {
      try {
        const res = await fetch(SITE_URL, {cache: 'no-cache'});
        if (res.status === 404) { S.site = new Map(); S.siteError = ''; return; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await openJson(new Uint8Array(await res.arrayBuffer()));
        S.site = merge(new Map(), data.abgaenge);
        S.siteError = '';
      } catch (e) {
        S.siteError = e instanceof ctx.WrongKey ? 'Die Abgänge-Datei passt nicht zum Passwort.' : '';
        if (S.siteError) console.warn(e);
      }
    };
    const withTimeout = (p, ms) => Promise.race([p, new Promise((res) => setTimeout(res, ms))]);

    /* Vor dem Einsetzen der Seite: damit abgegebene Spiele nicht kurz aufblitzen */
    const prepare = async () => {
      S.owner = Boolean(await ctx.DB.get('token'));
      await loadState();
      const site = loadSite().then(() => true);
      const inTime = await withTimeout(site, 4000);
      S.loaded = true;
      apply();
      if (!inTime) site.then(() => update()); /* langsames Netz: nachziehen, sobald die Datei da ist */
    };

    /* ---------- GitHub (gleicher Token und gleiche Einstellungen wie die Partien) ---------- */
    const remote = () => ctx.partien.remote();
    const fileUrl = () => {
      const {settings: s} = remote();
      const dir = s.path.split('/').filter(Boolean).slice(0, -1);
      const parts = dir.concat('abgaenge.enc').map(encodeURIComponent).join('/');
      return s.api.replace(/\/+$/, '') + '/repos/' + encodeURIComponent(s.owner) + '/' + encodeURIComponent(s.repo) + '/contents/' + parts;
    };
    const gh = (url, opts = {}) => fetch(url, Object.assign({cache: 'no-store'}, opts, {
      headers: Object.assign({Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + remote().token}, opts.body ? {'Content-Type': 'application/json'} : {})
    }));
    const httpError = (res) => {
      const m = res.status === 401 ? 'GitHub-Token ungültig oder abgelaufen (Einstellungen).'
        : res.status === 403 ? 'Der Token darf in dieses Repository nicht schreiben.'
          : res.status === 404 ? 'Repository oder Pfad nicht gefunden (Einstellungen prüfen).'
            : 'GitHub antwortet mit Fehler ' + res.status + '.';
      return Object.assign(new Error(m), {status: res.status});
    };
    const pullRemote = async () => {
      const res = await gh(fileUrl() + '?ref=' + encodeURIComponent(remote().settings.branch));
      if (res.status === 404) return {sha: null, list: []};
      if (!res.ok) throw httpError(res);
      const j = await res.json();
      if (!j.content) throw new Error('abgaenge.enc ist zu groß für die Contents-API.');
      const data = await openJson(unb64(j.content));
      return {sha: j.sha, list: data.abgaenge || []};
    };
    const pushRemote = async () => {
      const body = {message: 'Abgänge aktualisieren', branch: remote().settings.branch,
        content: b64(await sealJson({format: FORMAT, geaendert: nowIso(), abgaenge: Array.from(recMap().values())}))};
      if (S.sha) body.sha = S.sha;
      return gh(fileUrl(), {method: 'PUT', body: JSON.stringify(body)});
    };
    const sync = async (opts = {}) => {
      if (!remote().token || S.syncing) return;
      if (!navigator.onLine && !opts.force) { render(); return; }
      S.syncing = true; render();
      try {
        for (let attempt = 0; attempt < 5; attempt++) {
          if (!S.shaKnown || opts.pull) {
            const r = await pullRemote();
            merge(S.known, r.list);
            S.sha = r.sha; S.shaKnown = true;
            opts.pull = false;
          }
          if (!S.pending.size) break;
          const stand = Array.from(S.pending, (id) => [id, (S.known.get(id) || {}).geaendert]);
          const res = await pushRemote();
          if (res.ok) {
            const j = await res.json(); S.sha = j.content && j.content.sha;
            /* Nur abhaken, was wirklich in dieser Datei stand; während des Hochladens Gespeichertes geht in die nächste Runde */
            for (const [id, am] of stand) if ((S.known.get(id) || {}).geaendert === am) S.pending.delete(id);
            if (S.pending.size) continue;
            break;
          }
          if (res.status === 409 || res.status === 422) { S.shaKnown = false; continue; }
          throw httpError(res);
        }
        S.error = S.pending.size ? 'Hochladen nach mehreren Versuchen nicht gelungen.' : '';
      } catch (e) {
        S.error = e && e.status ? e.message : (e instanceof ctx.WrongKey ? 'abgaenge.enc im Repository passt nicht zum Passwort.' : 'Keine Verbindung zu GitHub. Wird später hochgeladen.');
        if (!e.status) console.warn('Abgänge Sync', e);
      } finally {
        S.syncing = false;
        await saveState();
        update();
      }
    };
    /* Zeitstempel immer nach dem bisherigen Stand, auch wenn die Uhr eines anderen Geräts vorgeht (der neueste gewinnt) */
    const nachher = (alt) => { const jetzt = nowIso(), war = String((alt && alt.geaendert) || ''); return war >= jetzt && Date.parse(war) ? new Date(Date.parse(war) + 1).toISOString() : jetzt; };
    const upsert = async (a) => {
      a.geaendert = nachher(recMap().get(a.id));
      S.known.set(a.id, a);
      S.pending.add(a.id);
      await saveState();
      update();
      sync();
    };

    /* Nach jeder Änderung: Zeilen anpassen und alles neu zeichnen (Regal, Zahlen, Spielabend, Regalwert, Partien) */
    const update = () => {
      apply();
      if (window.dash && window.dash.refreshData) window.dash.refreshData();
      decorate();
      syncTab();
    };
    const render = () => { if (window.dash) window.dash.draw('abgaenge'); };

    /* ---------- Dialog: aus der Sammlung nehmen / Abgang bearbeiten ---------- */
    const field = (label, control) => { const w = h('label', 'pt-field'); w.append(h('span', 'pt-label', label), control); return w; };
    const openDialog = (spiel) => {
      if (!isOwner()) return;
      const cur = effective().get(spiel);
      const editing = Boolean(cur && cur.aktiv);
      const d = h('dialog', 'pt-dlg ab-dlg'); d.setAttribute('aria-labelledby', 'ab-dlg-t');
      const f = h('form', 'pt-form'); f.noValidate = true;
      const top = h('div', 'pt-dlg-head');
      const t = h('h2', 'pt-dlg-t', editing ? 'Abgang bearbeiten' : 'Aus der Sammlung nehmen'); t.id = 'ab-dlg-t';
      const x = h('button', 'pt-iconbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.append(svg(I.close)); x.addEventListener('click', () => d.close());
      top.append(t, x);
      const game = h('div', 'ab-dlg-game');
      const gt = h('span', 'ab-dlg-gt'); gt.append(h('b', null, spiel), h('small', null, editing ? 'nicht mehr im Regal' : 'Partien bleiben in der Chronik. Freunde sehen das Spiel danach nicht mehr.'));
      game.append(cover(spiel), gt);
      /* Grund */
      let grund = editing ? (cur.grund || 'Verkauft') : 'Verkauft';
      const chips = h('div', 'ab-chips'); chips.setAttribute('role', 'radiogroup'); chips.setAttribute('aria-label', 'Grund');
      const paint = () => chips.querySelectorAll('.pt-chip').forEach((b) => { const on = b.dataset.val === grund; b.setAttribute('aria-checked', String(on)); b.setAttribute('aria-pressed', String(on)); });
      for (const g of GRUENDE) {
        const b = h('button', 'pt-chip', g); b.type = 'button'; b.dataset.val = g; b.setAttribute('role', 'radio');
        b.addEventListener('click', () => { grund = g; paint(); });
        chips.append(b);
      }
      paint();
      const gw = h('div', 'pt-field'); gw.append(h('span', 'pt-label', 'Grund'), chips);
      const datum = h('input', 'pt-input'); datum.type = 'date'; datum.id = 'ab-datum'; datum.value = editing ? (cur.datum || '') : today(); datum.max = today();
      const erl = h('input', 'pt-input'); erl.type = 'text'; erl.inputMode = 'decimal'; erl.id = 'ab-erloes'; erl.placeholder = 'z. B. 25'; erl.autocomplete = 'off';
      erl.value = editing && cur.erloes !== '' && cur.erloes != null ? String(cur.erloes).replace('.', ',') : '';
      const row2 = h('div', 'ab-row2'); row2.append(field('Datum', datum), field('Erlös € (optional)', erl));
      const notiz = h('textarea', 'pt-input'); notiz.id = 'ab-notiz'; notiz.rows = 2; notiz.placeholder = 'Warum? An wen? (optional)'; notiz.value = editing ? (cur.notiz || '') : '';
      const msg = h('p', 'pt-msg'); msg.hidden = true; msg.setAttribute('role', 'alert');
      const foot = h('div', 'pt-dlg-foot');
      if (editing) {
        const back = h('button', 'pt-btn is-ghost', 'Zurück ins Regal'); back.type = 'button'; back.id = 'ab-back';
        back.addEventListener('click', async () => { d.close(); await restore(spiel); });
        foot.append(back);
      }
      foot.append(h('span', 'pt-spacer'));
      const save = h('button', 'pt-btn', editing ? 'Speichern' : 'Aus dem Regal nehmen'); save.type = 'submit'; save.id = 'ab-save';
      foot.append(save);
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const raw = erl.value.trim().replace(/\s|€/g, '').replace(',', '.');
        if (raw && !(Number(raw) >= 0 && isFinite(Number(raw)))) { msg.hidden = false; msg.textContent = 'Erlös bitte als Zahl, z. B. 25 oder 12,50.'; erl.focus(); return; }
        const rec = {id: spiel, spiel, grund, datum: datum.value || '', notiz: notiz.value.trim(), erloes: raw ? Math.round(Number(raw) * 100) / 100 : '',
          vorher: editing ? (cur.vorher || 'Besitze') : (IN_REGAL.has(rowOf(spiel).status) ? rowOf(spiel).status : 'Besitze'), aktiv: true,
          erstellt: (cur && cur.erstellt) || nowIso()};
        d.close();
        await upsert(rec);
      });
      f.append(top, game, gw, row2, field('Notiz', notiz), msg, foot);
      d.append(f);
      d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
      document.body.append(d);
      d.showModal();
    };
    const restore = async (spiel) => {
      const cur = effective().get(spiel);
      if (!cur) return;
      await upsert(Object.assign({}, cur, {id: spiel, aktiv: false, auto: undefined, erstellt: cur.erstellt || nowIso()}));
    };

    /* ---------- Spielkarten: Knopf "Aus der Sammlung nehmen" bzw. Abgang-Zeile ---------- */
    const decorate = (root) => {
      const owner = isOwner();
      const eff = owner ? effective() : null;
      (root || document).querySelectorAll('.bg-gcard').forEach((card) => {
        const name = card.dataset.spiel;
        const body = card.querySelector('.bg-gcard-body') || card;
        body.querySelectorAll(':scope .ab-card-out, :scope > .ab-card').forEach((e) => e.remove());
        if (!owner || !name) return;
        const r = rowOf(name);
        const pt = body.querySelector(':scope > .pt-card');
        if (IN_REGAL.has(r.status)) {
          const b = h('button', 'ab-card-out'); b.type = 'button';
          b.setAttribute('aria-label', 'Aus der Sammlung nehmen: ' + name); b.title = 'Aus der Sammlung nehmen';
          b.append(svg(I.box));
          b.addEventListener('click', (ev) => { ev.stopPropagation(); openDialog(name); });
          if (pt) pt.append(b); else { const w = h('div', 'ab-card'); w.append(b); body.append(w); }
        } else if (r.status === GONE) {
          const a = eff.get(name);
          const w = h('div', 'ab-card is-gone');
          const tx = h('span', 'ab-card-t');
          tx.append(h('span', 'ab-chip', a ? a.grund : 'Abgegeben'), document.createTextNode(a && a.datum ? ' ' + fmtDate(a.datum) : ''));
          const ed = h('button', 'pt-linkbtn', 'Bearbeiten'); ed.type = 'button'; ed.addEventListener('click', (ev) => { ev.stopPropagation(); openDialog(name); });
          const back = h('button', 'pt-linkbtn', 'Zurück ins Regal'); back.type = 'button'; back.addEventListener('click', (ev) => { ev.stopPropagation(); restore(name); });
          w.append(tx, ed, back);
          if (pt) body.insertBefore(w, pt); else body.append(w);
        }
      });
    };

    /* ---------- Reiter "Abgänge" (nur Besitzer) ---------- */
    const inject = (frag) => {
      const tabs = frag.querySelector('.bg-tabs');
      if (tabs) {
        const b = h('button', 'bg-tab'); Object.assign(b, {type: 'button', id: 'tab-abgaenge', tabIndex: -1});
        b.dataset.tab = 'abgaenge';
        b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'abgaenge'); b.setAttribute('aria-selected', 'false');
        b.append(svg(I.box, 'bg-i'), h('span', 'bg-tab-t', 'Abgänge'), h('span', 'bg-tabn ab-tabn', '0'));
        b.hidden = !S.owner;
        tabs.append(b);
      }
      const pane = h('section', 'bg-pane'); pane.id = 'abgaenge'; pane.hidden = true;
      pane.setAttribute('role', 'tabpanel'); pane.setAttribute('aria-labelledby', 'tab-abgaenge');
      const body = h('div', 'ab-pane'); body.dataset.draw = 'abgaenge';
      pane.append(body);
      const after = frag.querySelector('#statistik');
      const wrapEl = frag.querySelector('#bg-app') || frag;
      if (after && after.parentNode) after.after(pane); else wrapEl.append(pane);
    };

    const playsOf = (a) => {
      const ps = ctx.partien && ctx.partien.playsList ? ctx.partien.playsList() : [];
      return ps.filter((p) => p.spiel === a.spiel && (!a.datum || String(p.datum) <= a.datum)).length;
    };

    const drawPane = (el) => {
      el.replaceChildren();
      if (!isOwner()) return;
      const all = list();
      const head = h('div', 'bg-pane-head');
      const hl = h('div'); hl.append(h('p', 'bg-eyebrow', 'Nur für dich'), h('h2', 'bg-h2', 'Abgänge'),
        h('p', 'pt-box-s', 'Spiele, die die Sammlung verlassen haben. Sie zählen nicht mehr zu Regal, Spielabend und Regalwert. Freunde sehen diese Liste nicht.'));
      head.append(hl);
      el.append(head);
      /* Hochladen-Zustand */
      const sl = h('div', 'pt-sync');
      if (S.siteError) { sl.classList.add('is-bad'); sl.append(document.createTextNode(S.siteError)); }
      else {
        sl.append(svg(I.cloud));
        const n = S.pending.size;
        if (S.syncing) sl.append(document.createTextNode('Wird hochgeladen …'));
        else if (n) {
          sl.classList.add('is-warn');
          sl.append(document.createTextNode(n + (n === 1 ? ' Änderung' : ' Änderungen') + ' noch nicht hochgeladen. ' + (S.error || '')));
          const b = h('button', 'pt-linkbtn', 'Jetzt hochladen'); b.type = 'button'; b.id = 'ab-sync-now'; b.addEventListener('click', () => sync({force: true}));
          sl.append(b);
        } else if (S.error) { sl.classList.add('is-bad'); sl.append(document.createTextNode(S.error)); }
        else sl.append(document.createTextNode('Alles gespeichert (verschlüsselt).'));
      }
      el.append(sl);
      if (!all.length) {
        const m = h('div', 'pt-empty'); m.append(svg(I.box), h('b', null, 'Noch keine Abgänge'), h('span', null, 'An jeder Spielkarte im Regal gibt es den Knopf mit der Kiste: „Aus der Sammlung nehmen“.'));
        el.append(m);
        return;
      }
      /* Kennzahlen */
      const withErl = all.filter((a) => a.erloes !== '' && a.erloes != null && !isNaN(Number(a.erloes)));
      const sum = withErl.reduce((s, a) => s + Number(a.erloes), 0);
      const playsTotal = all.reduce((s, a) => s + playsOf(a), 0);
      const k = h('div', 'pt-kpis ab-kpis');
      const kpi = (v, l, sub, color) => { const d = h('div', 'pt-kpi'); d.style.setProperty('--k', color); d.append(h('b', null, v), h('span', null, l)); if (sub) d.append(h('small', 'ab-kpi-s', sub)); return d; };
      k.append(kpi(String(all.length), all.length === 1 ? 'Spiel abgegeben' : 'Spiele abgegeben', '', 'var(--bg-c-sold, #8a8a8a)'),
        kpi(withErl.length ? eur(sum) : '–', 'Erlös gesamt', withErl.length ? (withErl.length === all.length ? 'alle mit Betrag' : withErl.length + ' von ' + all.length + ' mit Betrag') : 'noch kein Betrag eingetragen', 'var(--bg-c-try, #11a58a)'),
        kpi(String(playsTotal), playsTotal === 1 ? 'Partie damit' : 'Partien damit', 'solange sie im Regal waren', 'var(--bg-c-own, #2f6fd6)'));
      el.append(k);
      /* Filter nach Grund */
      const counts = new Map(); for (const a of all) counts.set(a.grund || 'Sonstiges', (counts.get(a.grund || 'Sonstiges') || 0) + 1);
      if (S.filter && !counts.has(S.filter)) S.filter = '';
      const fl = h('div', 'ab-chips ab-filter'); fl.setAttribute('role', 'group'); fl.setAttribute('aria-label', 'Nach Grund filtern');
      const fchip = (val, label) => {
        const b = h('button', 'pt-chip', label); b.type = 'button'; b.setAttribute('aria-pressed', String(S.filter === val));
        b.addEventListener('click', () => { S.filter = val; render(); });
        fl.append(b);
      };
      fchip('', 'Alle (' + all.length + ')');
      for (const g of GRUENDE) if (counts.has(g)) fchip(g, g + ' (' + counts.get(g) + ')');
      if (counts.size > 1) el.append(fl);
      /* Liste */
      const ul = h('ul', 'ab-list');
      for (const a of all.filter((x) => !S.filter || (x.grund || 'Sonstiges') === S.filter)) {
        const li = h('li', 'ab-item');
        li.dataset.spiel = a.spiel;
        const main = h('div', 'ab-item-main');
        const top = h('div', 'ab-item-top');
        top.append(h('b', 'ab-item-t', a.spiel));
        if (S.pending.has(a.id)) { const p = h('span', 'pt-entry-pend'); p.title = 'Noch nicht hochgeladen'; p.append(svg(I.cloud)); top.append(p); }
        const meta = h('div', 'ab-item-m');
        meta.append(h('span', 'ab-chip is-' + String(a.grund || 'Sonstiges').toLowerCase(), a.grund || 'Sonstiges'));
        meta.append(h('span', null, a.datum ? fmtDate(a.datum) : 'ohne Datum'));
        if (a.erloes !== '' && a.erloes != null) meta.append(h('span', 'ab-erl', eur(a.erloes)));
        const np = playsOf(a);
        meta.append(h('span', null, np ? np + (np === 1 ? ' Partie' : ' Partien') : 'nie gespielt'));
        main.append(top, meta);
        if (a.notiz) main.append(h('p', 'ab-item-n', a.notiz));
        const act = h('div', 'ab-item-a');
        const ed = h('button', 'ab-act'); ed.type = 'button'; ed.append(svg(I.edit), document.createTextNode('Bearbeiten'));
        ed.setAttribute('aria-label', 'Abgang bearbeiten: ' + a.spiel); ed.addEventListener('click', () => openDialog(a.spiel));
        const back = h('button', 'ab-act'); back.type = 'button'; back.append(svg(I.back), document.createTextNode('Zurück ins Regal'));
        back.setAttribute('aria-label', 'Zurück ins Regal: ' + a.spiel); back.addEventListener('click', () => restore(a.spiel));
        act.append(ed, back);
        li.append(cover(a.spiel), main, act);
        ul.append(li);
      }
      el.append(ul);
    };

    /* Reiter und Kopf-Knopf ein-/ausblenden, Zähler */
    let headBtn = null;
    const syncTab = () => {
      const owner = isOwner();
      const tab = document.getElementById('tab-abgaenge');
      if (tab) {
        tab.hidden = !owner;
        const n = tab.querySelector('.ab-tabn'); if (n) n.textContent = String(list().length);
        if (!owner && tab.getAttribute('aria-selected') === 'true') { const r = document.getElementById('tab-regal'); if (r) r.click(); }
      }
      if (headBtn) { headBtn.hidden = !owner; headBtn.setAttribute('aria-pressed', String(document.body.dataset.tab === 'abgaenge')); }
    };

    const wrap = {
      'regal-karten': (origFn) => (el) => { origFn(el); decorate(el); }
    };

    const ready = () => {
      window.dash.draw('abgaenge', drawPane);
      /* Am Handy passt kein siebter Reiter unten hin: Abgänge über einen Knopf oben rechts */
      const set = document.getElementById('sr-settings');
      if (set && !document.getElementById('sr-abg')) {
        headBtn = h('button', 'sr-top-btn'); headBtn.type = 'button'; headBtn.id = 'sr-abg';
        headBtn.setAttribute('aria-label', 'Abgänge'); headBtn.title = 'Abgänge';
        headBtn.append(svg(I.box, ''));
        headBtn.addEventListener('click', () => { const t = document.getElementById('tab-abgaenge'); if (t) t.click(); });
        set.before(headBtn);
        new MutationObserver(syncTab).observe(document.body, {attributes: true, attributeFilter: ['data-tab']});
      }
      syncTab();
      decorate();
      /* Partien-Modul hat Token/Einstellungen geladen oder geändert */
      window.addEventListener('sr-refresh', () => {
        const owner = Boolean(ctx.partien.isOwner());
        if (owner !== S.owner) { S.owner = owner; update(); } else { decorate(); syncTab(); }
        if (owner && !S.pulled) { S.pulled = true; sync({pull: true}); }
      });
      window.addEventListener('online', () => { if (S.pending.size) sync(); });
      /* Nur für automatische Tests: Zustand ablesen (keine Daten) */
      window.srAbgState = () => ({pending: S.pending.size, syncing: S.syncing, error: S.error, owner: S.owner, n: list().length});
    };

    /* aenderungen.js: Grundstatus aus den Änderungen in der App (danach update() aufrufen) */
    const basis = (name, status) => { if (status == null) orig.delete(name); else orig.set(name, status); }; /* null = Spiel gibt es nicht mehr */
    return {prepare, inject, wrap, ready, goneNames, isOwner, basis, update, abgeben: openDialog, pendingCount: () => S.pending.size};
  };
})();

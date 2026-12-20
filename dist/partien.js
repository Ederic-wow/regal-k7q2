/* Spieleregal: Partien (Plays) erfassen, anzeigen und verschlüsselt in plays.enc speichern.
   Lesen: plays.enc von der Seite (offline aus dem Cache). Schreiben (nur mit GitHub-Token): GitHub-Contents-API, GET sha -> PUT,
   bei Konflikt neu laden, nach Partie-ID zusammenführen und erneut schreiben. Offline-Einträge warten in einer lokalen Warteschlange. */
(() => {
  'use strict';

  const DEFAULTS = {owner: 'Ederic-wow', repo: 'regal-k7q2', branch: 'main', path: 'dist/plays.enc', api: 'https://api.github.com'};
  const SITE_URL = 'plays.enc';

  window.SpieleregalPartien = (ctx) => {
    const S = {
      site: new Map(), known: new Map(), pending: new Set(), sha: null, shaKnown: false,
      token: null, settings: Object.assign({}, DEFAULTS), syncing: false, error: '', siteError: '', loaded: false,
      filter: {spiel: '', spieler: ''}
    };
    const enc = new TextEncoder(), dec = new TextDecoder();

    /* ---------- kleine Helfer ---------- */
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const svg = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'pt-i'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
    const I = {
      plus: 'M12 5v14M5 12h14',
      dice: 'M4 4h16v16H4zM9 9h.01M15 15h.01M15 9h.01M9 15h.01',
      trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7M10 17h4',
      cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z',
      close: 'M6 6l12 12M18 6L6 18',
      gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.5 7.5 0 0 0 0-2l2-1.5-2-3.4-2.3 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.6a7.4 7.4 0 0 0-1.7 1l-2.3-1-2 3.4 2 1.5a7.5 7.5 0 0 0 0 2l-2 1.5 2 3.4 2.3-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.3 1 2-3.4z'
    };
    const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
    const nowIso = () => new Date().toISOString();
    const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
    const fmtDate = (iso, long) => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('de-DE', long ? {weekday: 'short', day: 'numeric', month: 'long', year: 'numeric'} : {day: 'numeric', month: 'short', year: 'numeric'}); };
    const shortDate = (iso) => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'}); };
    const monthName = (ym) => new Date(ym + '-15T12:00:00').toLocaleDateString('de-DE', {month: 'long', year: 'numeric'});
    const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    const unb64 = (s) => { const bin = atob(String(s).replace(/\s+/g, '')); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; };
    const rowOf = (name) => ctx.rows.find((r) => r.spiel === name) || {spiel: name, status: '', art: 'Spiel'};
    const U = () => window.BGU;

    /* ---------- Datenmodell ---------- */
    const merge = (map, list) => {
      for (const p of list || []) {
        if (!p || !p.id) continue;
        const cur = map.get(p.id);
        if (!cur || String(p.geaendert || '') > String(cur.geaendert || '')) map.set(p.id, p);
      }
      return map;
    };
    const allMap = () => { const m = new Map(S.site); merge(m, Array.from(S.known.values())); return m; };
    const plays = () => Array.from(allMap().values()).filter((p) => !p.geloescht)
      .sort((a, b) => String(b.datum).localeCompare(String(a.datum)) || String(b.erstellt || '').localeCompare(String(a.erstellt || '')));
    const isOwner = () => Boolean(S.token);
    const pendingCount = () => S.pending.size;

    const sealJson = async (obj) => ctx.seal(enc.encode(JSON.stringify(obj)));
    const openJson = async (u8) => JSON.parse(dec.decode(await ctx.open(u8)));

    const saveState = async () => {
      try { await ctx.DB.put(await sealJson({known: Array.from(S.known.values()), pending: Array.from(S.pending), sha: S.sha}), 'state'); }
      catch (e) { console.warn('Partien lokal speichern', e); }
    };
    const loadState = async () => {
      const raw = await ctx.DB.get('state');
      if (!raw) return;
      try {
        const st = await openJson(raw);
        merge(S.known, st.known);
        (st.pending || []).forEach((id) => S.pending.add(id));
      } catch (e) { await ctx.DB.del('state'); }
    };
    const loadSettings = async () => {
      const st = await ctx.DB.get('settings');
      if (st && typeof st === 'object') for (const k of Object.keys(DEFAULTS)) if (typeof st[k] === 'string' && st[k].trim()) S.settings[k] = st[k].trim();
      const tok = await ctx.DB.get('token');
      if (tok) { try { S.token = dec.decode(await ctx.open(tok)); } catch (e) { S.token = null; await ctx.DB.del('token'); } }
    };

    const loadSite = async () => {
      try {
        const res = await fetch(SITE_URL, {cache: 'no-cache'});
        if (res.status === 404) { S.site = new Map(); S.siteError = ''; return; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await openJson(new Uint8Array(await res.arrayBuffer()));
        S.site = merge(new Map(), data.plays);
        S.siteError = '';
      } catch (e) {
        S.siteError = e instanceof ctx.WrongKey ? 'Die Partien-Datei passt nicht zum Passwort (wurde das Passwort geändert, ohne plays.enc neu zu verschlüsseln?).' : '';
        if (S.siteError) console.warn(e);
      }
    };

    /* ---------- GitHub-Contents-API ---------- */
    const apiUrl = (sub) => {
      const s = S.settings;
      return s.api.replace(/\/+$/, '') + '/repos/' + encodeURIComponent(s.owner) + '/' + encodeURIComponent(s.repo) + (sub || '');
    };
    const contentsUrl = () => apiUrl('/contents/' + S.settings.path.split('/').filter(Boolean).map(encodeURIComponent).join('/'));
    const gh = (url, opts = {}) => fetch(url, Object.assign({cache: 'no-store'}, opts, {
      headers: Object.assign({Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + S.token}, opts.body ? {'Content-Type': 'application/json'} : {})
    }));
    const httpError = (res) => {
      const m = res.status === 401 ? 'GitHub-Token ungültig oder abgelaufen (Einstellungen).'
        : res.status === 403 ? 'Der Token darf in dieses Repository nicht schreiben (Contents: Read and write?).'
          : res.status === 404 ? 'Repository oder Pfad nicht gefunden (Einstellungen prüfen).'
            : 'GitHub antwortet mit Fehler ' + res.status + '.';
      return Object.assign(new Error(m), {status: res.status});
    };
    const pullRemote = async () => {
      const res = await gh(contentsUrl() + '?ref=' + encodeURIComponent(S.settings.branch));
      if (res.status === 404) return {sha: null, plays: []};
      if (!res.ok) throw httpError(res);
      const j = await res.json();
      if (!j.content) throw new Error('plays.enc ist zu groß für die Contents-API (über 1 MB).');
      const data = await openJson(unb64(j.content));
      return {sha: j.sha, plays: data.plays || []};
    };
    const pushRemote = async () => {
      const body = {message: 'Partien aktualisieren', branch: S.settings.branch,
        content: b64(await sealJson({format: 'spieleregal-partien/1', geaendert: nowIso(), plays: Array.from(allMap().values())}))};
      if (S.sha) body.sha = S.sha;
      return gh(contentsUrl(), {method: 'PUT', body: JSON.stringify(body)});
    };

    /* Hochladen: bei Konflikt (409/422) neu holen, zusammenführen, erneut schreiben */
    const sync = async (opts = {}) => {
      if (!S.token || S.syncing) return;
      if (!navigator.onLine && !opts.force) { render(); return; }
      S.syncing = true; render();
      try {
        for (let attempt = 0; attempt < 5; attempt++) {
          if (attempt > 0 || !S.shaKnown || opts.pull) {
            const r = await pullRemote();
            merge(S.known, r.plays);
            S.sha = r.sha; S.shaKnown = true;
            opts.pull = false;
          }
          if (!S.pending.size) break;
          const res = await pushRemote();
          if (res.ok) { const j = await res.json(); S.sha = j.content && j.content.sha; S.pending.clear(); break; }
          if (res.status === 409 || res.status === 422) { S.shaKnown = false; continue; }
          throw httpError(res);
        }
        S.error = S.pending.size ? 'Hochladen nach mehreren Versuchen nicht gelungen.' : '';
      } catch (e) {
        S.error = e && e.status ? e.message : (e instanceof ctx.WrongKey ? 'plays.enc im Repository passt nicht zum Passwort.' : 'Keine Verbindung zu GitHub. Wird später hochgeladen.');
        if (!e.status) console.warn('Sync', e);
      } finally {
        S.syncing = false;
        await saveState();
        refresh();
      }
    };

    const upsert = async (p) => {
      p.geaendert = nowIso();
      S.known.set(p.id, p);
      S.pending.add(p.id);
      await saveState();
      refresh();
      sync();
    };
    const remove = async (id) => upsert({id, geloescht: true});

    /* ---------- Auswertungen ---------- */
    const stats = () => {
      const ps = plays();
      const perGame = new Map();
      for (const p of ps) {
        const g = perGame.get(p.spiel) || {spiel: p.spiel, n: 0, last: ''};
        g.n++; if (p.datum > g.last) g.last = p.datum;
        perGame.set(p.spiel, g);
      }
      const people = new Map(), names = new Map();
      let koopWin = 0, koopLoss = 0;
      for (const p of ps) {
        for (const s of p.spieler || []) names.set(s.name, (names.get(s.name) || 0) + 1);
        if (p.koop) { if (p.koop === 'gewonnen') koopWin++; else if (p.koop === 'verloren') koopLoss++; continue; }
        for (const s of p.spieler || []) {
          const x = people.get(s.name) || {name: s.name, n: 0, w: 0};
          x.n++; if (s.sieger) x.w++;
          people.set(s.name, x);
        }
      }
      return {ps, perGame, people: Array.from(people.values()).sort((a, b) => b.w - a.w || b.w / b.n - a.w / a.n || a.name.localeCompare(b.name, 'de')),
        names: Array.from(names.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map((x) => x[0]), koopWin, koopLoss};
    };

    /* ---------- Einbau in die Seite (vor dem Start ihrer Skripte) ---------- */
    const inject = (frag) => {
      const tabs = frag.querySelector('.bg-tabs');
      const after = frag.querySelector('#tab-spielabend');
      if (tabs) {
        const b = h('button', 'bg-tab');
        Object.assign(b, {type: 'button', id: 'tab-partien', tabIndex: -1});
        b.dataset.tab = 'partien';
        b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'partien'); b.setAttribute('aria-selected', 'false');
        b.append(svg('M4 5h16v15H4zM4 10h16M9 3v4M15 3v4M8 14h3M8 17h6'), h('span', 'bg-tab-t', 'Partien'), h('span', 'bg-tabn pt-tabn', '0'));
        if (after && after.parentNode === tabs) after.after(b); else tabs.append(b);
      }
      const pane = h('section', 'bg-pane');
      pane.id = 'partien'; pane.hidden = true;
      pane.setAttribute('role', 'tabpanel'); pane.setAttribute('aria-labelledby', 'tab-partien');
      const body = h('div', 'pt-pane'); body.dataset.draw = 'partien';
      pane.append(body);
      const sp = frag.querySelector('#spielabend');
      const wrap = frag.querySelector('#bg-app') || frag;
      if (sp && sp.parentNode) sp.after(pane); else wrap.append(pane);
    };

    /* Spielkarten im Regal: Zähler, zuletzt gespielt, + Partie */
    const decorate = (el) => {
      const st = stats();
      (el || document).querySelectorAll('.bg-gcard').forEach((card) => {
        const name = card.dataset.spiel;
        if (!name) return;
        const body = card.querySelector('.bg-gcard-body') || card;
        let box = body.querySelector(':scope > .pt-card');
        if (!box) { box = h('div', 'pt-card'); body.append(box); }
        box.replaceChildren();
        const g = st.perGame.get(name);
        const info = h('span', 'pt-card-info');
        if (g) { info.append(h('b', null, g.n + '× gespielt'), h('small', null, 'zuletzt ' + shortDate(g.last))); }
        else info.append(h('span', null, S.loaded ? 'nie gespielt' : ''));
        box.append(info);
        if (isOwner()) {
          const add = h('button', 'pt-card-add');
          add.type = 'button';
          add.setAttribute('aria-label', 'Partie eintragen: ' + name);
          add.append(svg(I.plus), document.createTextNode('Partie'));
          add.addEventListener('click', (ev) => { ev.stopPropagation(); openEditor(null, name); });
          box.append(add);
        }
      });
    };

    const wrap = {
      'regal-karten': (orig) => (el) => { orig(el); decorate(el); }
    };

    /* ---------- Bereich "Partien" ---------- */
    const syncLine = () => {
      const p = h('div', 'pt-sync');
      if (S.siteError) { p.classList.add('is-bad'); p.append(document.createTextNode(S.siteError)); return p; }
      if (!isOwner()) { p.append(document.createTextNode('Nur ansehen. Eintragen geht auf dem Gerät mit GitHub-Token (Einstellungen unten).')); return p; }
      p.append(svg(I.cloud));
      const n = S.pending.size;
      if (S.syncing) p.append(document.createTextNode('Wird hochgeladen …'));
      else if (n) {
        p.classList.add('is-warn');
        p.append(document.createTextNode(n + (n === 1 ? ' Partie' : ' Partien') + ' noch nicht hochgeladen. ' + (S.error || '')));
        const b = h('button', 'pt-linkbtn', 'Jetzt hochladen'); b.type = 'button'; b.id = 'pt-sync-now';
        b.addEventListener('click', () => sync({force: true}));
        p.append(b);
      } else if (S.error) { p.classList.add('is-bad'); p.append(document.createTextNode(S.error)); }
      else p.append(document.createTextNode('Alles hochgeladen. Freunde sehen neue Partien nach etwa einer Minute.'));
      return p;
    };

    const panel = (title, note) => { const c = h('div', 'bg-panel bg-ccard'); c.append(h('h3', 'bg-h3', title)); if (note) c.append(h('p', 'bg-note', note)); return c; };

    const drawPane = (el) => {
      const st = stats();
      el.replaceChildren();
      /* Kopf */
      const head = h('div', 'bg-pane-head');
      const hl = h('div'); hl.append(h('p', 'bg-eyebrow', 'Partien'), h('h2', 'bg-h2', 'Was auf den Tisch kam'));
      head.append(hl);
      if (isOwner()) {
        const add = h('button', 'pt-btn'); add.type = 'button'; add.id = 'pt-add-top';
        add.append(svg(I.plus), document.createTextNode('Partie eintragen'));
        add.addEventListener('click', () => openEditor());
        head.append(add);
      }
      const tools = h('div', 'pt-tools');
      const bPdf = h('button', 'pt-btn is-ghost'); bPdf.type = 'button'; bPdf.id = 'pt-report';
      bPdf.append(svg('M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6'), document.createTextNode('Statistik als PDF'));
      bPdf.addEventListener('click', () => openReport(true));
      const bExp = h('button', 'pt-btn is-ghost'); bExp.type = 'button'; bExp.id = 'pt-export';
      bExp.append(svg('M12 4v11M7 10l5 5 5-5M5 20h14'), document.createTextNode('Partien exportieren'));
      bExp.addEventListener('click', openExport);
      tools.append(bPdf, bExp);
      el.append(head, syncLine(), tools);

      if (!st.ps.length) {
        const m = h('div', 'bg-msg');
        m.append(h('b', null, S.loaded ? 'Noch keine Partien' : 'Partien werden geladen …'),
          document.createTextNode(isOwner() ? 'Tippe auf „Partie eintragen“ oder auf „+ Partie“ an einer Spielkarte.' : 'Hier erscheinen die Partien, sobald welche eingetragen sind.'));
        el.append(m);
      }

      /* Kennzahlen */
      if (st.ps.length) {
        const k = h('div', 'bg-kpis');
        const ym = today().slice(0, 7);
        const top = Array.from(st.perGame.values()).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last))[0];
        const kpi = (v, l, text) => { const d = h('div', 'bg-kpi'); d.append(h('p', 'bg-kpi-v' + (text ? ' is-text' : ''), v), h('p', 'bg-kpi-l', l)); return d; };
        k.append(kpi(String(st.ps.length), st.ps.length === 1 ? 'Partie insgesamt' : 'Partien insgesamt'),
          kpi(String(st.perGame.size), 'verschiedene Spiele'),
          kpi(String(st.ps.filter((p) => String(p.datum).startsWith(ym)).length), 'Partien diesen Monat'),
          kpi(top ? top.spiel : '—', top ? 'am meisten gespielt (' + top.n + '×)' : 'am meisten gespielt', true));
        el.append(k);

        const charts = h('div', 'bg-charts');
        /* Partien pro Monat (letzte 12 Monate) */
        const pm = panel('Partien pro Monat', 'Die letzten zwölf Monate.');
        const months = [];
        const d0 = new Date(); d0.setDate(15);
        for (let i = 11; i >= 0; i--) { const d = new Date(d0); d.setMonth(d0.getMonth() - i); months.push(d.toISOString().slice(0, 7)); }
        const cnt = months.map((m) => st.ps.filter((p) => String(p.datum).startsWith(m)).length);
        const max = Math.max(1, ...cnt);
        const bars = h('div', 'pt-months'); bars.setAttribute('role', 'img');
        bars.setAttribute('aria-label', 'Partien pro Monat: ' + months.map((m, i) => monthName(m) + ' ' + cnt[i]).join(', '));
        months.forEach((m, i) => {
          const c = h('div', 'pt-month');
          const bar = h('i'); bar.style.height = (cnt[i] / max * 100) + '%'; if (!cnt[i]) bar.classList.add('is-zero');
          const lab = new Date(m + '-15T12:00:00').toLocaleDateString('de-DE', {month: 'short'}).replace('.', '');
          c.append(h('b', null, cnt[i] ? String(cnt[i]) : ''), h('span', 'pt-month-bar'), h('small', null, lab));
          c.querySelector('.pt-month-bar').append(bar);
          bars.append(c);
        });
        pm.append(bars);
        /* Am meisten gespielt */
        const mp = panel('Am meisten gespielt', 'Anzahl Partien und wann zuletzt.');
        const gl = Array.from(st.perGame.values()).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 10);
        const gmax = Math.max(1, ...gl.map((g) => g.n));
        const list = h('div', 'pt-rank');
        for (const g of gl) {
          const r = h('div', 'pt-rank-r');
          const n = h('span', 'pt-rank-n', g.spiel); n.title = g.spiel;
          const t = h('span', 'pt-rank-t'); const i = h('i'); i.style.width = (g.n / gmax * 100) + '%'; t.append(i);
          r.append(n, t, h('span', 'pt-rank-v', g.n + '×'), h('small', 'pt-rank-d', fmtDate(g.last)));
          list.append(r);
        }
        mp.append(list);
        /* Siege pro Person */
        const sw = panel('Siege pro Person', 'Nur Partien gegeneinander. Koop-Ergebnisse stehen darunter.');
        const pl = h('div', 'pt-rank');
        if (!st.people.length) pl.append(h('p', 'bg-note', 'Noch keine Partie mit Mitspielern gegeneinander.'));
        for (const x of st.people.slice(0, 12)) {
          const r = h('div', 'pt-rank-r');
          const t = h('span', 'pt-rank-t is-win'); const i = h('i'); i.style.width = (x.n ? x.w / x.n * 100 : 0) + '%'; t.append(i);
          r.append(h('span', 'pt-rank-n', x.name), t, h('span', 'pt-rank-v', String(x.w)), h('small', 'pt-rank-d', 'aus ' + x.n));
          pl.append(r);
        }
        sw.append(pl);
        if (st.koopWin || st.koopLoss) sw.append(h('p', 'bg-note', 'Koop: ' + st.koopWin + ' gewonnen, ' + st.koopLoss + ' verloren.'));
        /* Im Regal, aber noch nie gespielt */
        const never = ctx.rows.filter((r) => r.status === 'Besitze' && r.art === 'Spiel' && !st.perGame.has(r.spiel)).sort((a, b) => a.spiel.localeCompare(b.spiel, 'de'));
        const np = panel('Im Regal, aber noch nie gespielt', never.length ? never.length + ' eigene Spiele warten noch auf ihre erste Partie.' : 'Jedes eigene Spiel war schon auf dem Tisch.');
        const ch = h('div', 'pt-never');
        const NMAX = 12;
        never.forEach((r, idx) => {
          const b = h(isOwner() ? 'button' : 'span', 'pt-never-c', r.spiel);
          if (isOwner()) { b.type = 'button'; b.title = 'Partie eintragen'; b.addEventListener('click', () => openEditor(null, r.spiel)); }
          if (idx >= NMAX && !S.neverAll) b.hidden = true;
          ch.append(b);
        });
        if (never.length > NMAX && !S.neverAll) {
          const more = h('button', 'pt-never-c pt-more', 'alle ' + never.length + ' zeigen'); more.type = 'button';
          more.addEventListener('click', () => { S.neverAll = true; window.dash.draw('partien'); });
          ch.append(more);
        }
        np.append(ch);
        charts.append(pm, mp, sw, np);
        el.append(charts);
      } else if (S.loaded) {
        const never = ctx.rows.filter((r) => r.status === 'Besitze' && r.art === 'Spiel').length;
        if (never) el.append(h('p', 'bg-note', never + ' eigene Spiele warten noch auf ihre erste Partie.'));
      }

      /* Chronik mit Filtern */
      if (st.ps.length) {
        const log = h('div', 'pt-logwrap');
        const head2 = h('div', 'pt-loghead');
        head2.append(h('h3', 'bg-h3', 'Chronik'));
        const sel = h('select', 'dash-select pt-filter'); sel.id = 'pt-filter-spiel'; sel.setAttribute('aria-label', 'Nach Spiel filtern');
        sel.append(new Option('Alle Spiele', ''));
        Array.from(st.perGame.keys()).sort((a, b) => a.localeCompare(b, 'de')).forEach((n) => sel.append(new Option(n, n)));
        sel.value = st.perGame.has(S.filter.spiel) ? S.filter.spiel : '';
        sel.addEventListener('change', () => { S.filter.spiel = sel.value; window.dash.draw('partien'); });
        head2.append(sel);
        log.append(head2);
        if (st.names.length) {
          const chips = h('div', 'bg-chips pt-chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Nach Person filtern');
          for (const n of ['', ...st.names]) {
            const b = h('button', 'bg-chip', n || 'alle'); b.type = 'button';
            b.setAttribute('aria-pressed', String(S.filter.spieler === n));
            b.addEventListener('click', () => { S.filter.spieler = n; window.dash.draw('partien'); });
            chips.append(b);
          }
          log.append(chips);
        }
        const shown = st.ps.filter((p) => (!S.filter.spiel || p.spiel === S.filter.spiel) && (!S.filter.spieler || (p.spieler || []).some((s) => s.name === S.filter.spieler)));
        const listEl = h('div', 'bg-alist pt-log');
        let month = '';
        const LMAX = S.logMax || 25;
        for (const p of shown.slice(0, LMAX)) {
          const m = String(p.datum).slice(0, 7);
          if (m !== month) { month = m; listEl.append(h('div', 'bg-group-h', monthName(m))); }
          listEl.append(entry(p));
        }
        if (!shown.length) listEl.append(h('div', 'bg-group-h', 'Keine Partie passt zum Filter'));
        log.append(listEl);
        if (shown.length > LMAX) {
          const more = h('button', 'pt-btn is-ghost', 'Ältere Partien zeigen (' + (shown.length - LMAX) + ')'); more.type = 'button';
          more.addEventListener('click', () => { S.logMax = LMAX + 50; window.dash.draw('partien'); });
          log.append(more);
        }
        el.append(log);
      }
      /* Zähler im Reiter */
      const tn = document.querySelector('.pt-tabn');
      if (tn) tn.textContent = String(st.ps.length);
    };

    const entry = (p) => {
      const owner = isOwner();
      const row = h(owner ? 'button' : 'div', 'pt-entry');
      if (owner) { row.type = 'button'; row.setAttribute('aria-label', 'Partie bearbeiten: ' + p.spiel + ', ' + fmtDate(p.datum)); row.addEventListener('click', () => openEditor(p)); }
      const r = rowOf(p.spiel);
      const cv = U() && U().cover ? U().cover(r, 'sm') : h('span');
      row.append(cv);
      const main = h('span', 'pt-entry-main');
      const t = h('span', 'pt-entry-t', p.spiel);
      main.append(t);
      if (p.erweiterungen && p.erweiterungen.length) main.append(h('span', 'pt-entry-x', '+ ' + p.erweiterungen.map((e) => (U() && U().expName ? U().expName({spiel: e}, r) : e)).join(', ')));
      const meta = h('span', 'pt-entry-m');
      meta.append(h('span', null, fmtDate(p.datum, true)));
      if (Number(p.dauer) > 0) meta.append(h('span', null, (U() ? U().fmtDur(p.dauer) : p.dauer + ' Min')));
      if (p.koop) { const k = h('span', 'pt-koop ' + (p.koop === 'gewonnen' ? 'is-win' : 'is-loss'), p.koop === 'gewonnen' ? 'Koop gewonnen' : 'Koop verloren'); meta.append(k); }
      main.append(meta);
      if (p.spieler && p.spieler.length) {
        const ps = h('span', 'pt-entry-p');
        const sorted = p.spieler.slice().sort((a, b) => (b.sieger ? 1 : 0) - (a.sieger ? 1 : 0) || (Number(b.punkte) || -1e9) - (Number(a.punkte) || -1e9));
        for (const s of sorted) {
          const x = h('span', 'pt-pl' + (s.sieger ? ' is-win' : ''));
          if (s.sieger) x.append(svg(I.trophy));
          x.append(document.createTextNode(s.name));
          if (s.punkte !== '' && s.punkte != null) x.append(h('b', null, String(s.punkte)));
          ps.append(x);
        }
        main.append(ps);
      }
      if (p.notiz) main.append(h('span', 'pt-entry-n', p.notiz));
      row.append(main);
      if (S.pending.has(p.id)) { const w = h('span', 'pt-entry-pend'); w.title = 'Noch nicht hochgeladen'; w.append(svg(I.cloud)); row.append(w); }
      return row;
    };

    /* ---------- Eingabe-Dialog ---------- */
    let dlg = null;
    const field = (label, control, cls) => { const w = h('label', 'pt-field' + (cls ? ' ' + cls : '')); w.append(h('span', 'pt-label', label), control); return w; };

    const openEditor = (play, spielName) => {
      if (!isOwner()) return;
      if (dlg) dlg.remove();
      const st = stats();
      const isNew = !play;
      const p = play ? JSON.parse(JSON.stringify(play)) : {id: newId(), spiel: spielName || '', datum: today(), spieler: [], koop: null, erweiterungen: [], dauer: '', notiz: '', erstellt: nowIso()};
      if (isNew && p.spiel) { const last = st.ps.find((x) => x.spiel === p.spiel); if (last && last.koop) p.koop = 'gewonnen'; }
      dlg = h('dialog', 'pt-dlg');
      dlg.setAttribute('aria-labelledby', 'pt-dlg-t');
      const form = h('form', 'pt-form'); form.method = 'dialog'; form.noValidate = true;
      const top = h('div', 'pt-dlg-head');
      const ttl = h('h2', 'pt-dlg-t', isNew ? 'Partie eintragen' : 'Partie bearbeiten'); ttl.id = 'pt-dlg-t';
      const x = h('button', 'pt-iconbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.append(svg(I.close));
      x.addEventListener('click', () => dlg.close());
      top.append(ttl, x);

      /* Spiel */
      const groups = U() && U().group ? U().group(ctx.rows) : ctx.rows.map((r) => ({row: r, exps: []}));
      const expsOf = new Map(groups.map((g) => [g.row.spiel, g.exps]));
      const sel = h('select', 'pt-input'); sel.id = 'pt-spiel'; sel.required = true;
      sel.append(new Option('Spiel wählen …', ''));
      const order = [['Besitze', 'Im Regal'], ['Unterwegs', 'Unterwegs'], ['Will spielen', 'Antesten'], ['Will kaufen', 'Wunschliste'], ['Verkauft', 'Verkauft']];
      for (const [status, label] of order) {
        const og = document.createElement('optgroup'); og.label = label;
        groups.filter((g) => g.row.status === status).sort((a, b) => a.row.spiel.localeCompare(b.row.spiel, 'de')).forEach((g) => og.append(new Option(g.row.spiel, g.row.spiel)));
        if (og.children.length) sel.append(og);
      }
      if (p.spiel && !Array.from(sel.options).some((o) => o.value === p.spiel)) sel.append(new Option(p.spiel, p.spiel));
      sel.value = p.spiel;
      const expBox = h('div', 'pt-exps');
      const drawExps = () => {
        expBox.replaceChildren();
        const exps = expsOf.get(sel.value) || [];
        p.erweiterungen = (p.erweiterungen || []).filter((e) => exps.some((x2) => x2.spiel === e));
        if (!exps.length) { expBox.hidden = true; return; }
        expBox.hidden = false;
        expBox.append(h('span', 'pt-label', 'Mit Erweiterungen'));
        const chips = h('div', 'pt-chipset');
        for (const e of exps.slice().sort((a, b) => a.spiel.localeCompare(b.spiel, 'de'))) {
          const b = h('button', 'pt-chip', U() && U().expName ? U().expName(e, rowOf(sel.value)) : e.spiel); b.type = 'button'; b.title = e.spiel;
          b.setAttribute('aria-pressed', String(p.erweiterungen.includes(e.spiel)));
          b.addEventListener('click', () => {
            const on = !p.erweiterungen.includes(e.spiel);
            p.erweiterungen = on ? [...p.erweiterungen, e.spiel] : p.erweiterungen.filter((v) => v !== e.spiel);
            b.setAttribute('aria-pressed', String(on));
          });
          chips.append(b);
        }
        expBox.append(chips);
      };
      sel.addEventListener('change', () => {
        p.spiel = sel.value;
        const r = rowOf(sel.value);
        dauer.placeholder = Number(r.dauer) > 0 ? 'z. B. ' + r.dauer : 'Minuten';
        if (isNew) { const last = st.ps.find((y) => y.spiel === sel.value); setMode(last && last.koop ? 'koop' : 'vs'); }
        drawExps();
      });

      /* Datum und Dauer */
      const datum = h('input', 'pt-input'); datum.type = 'date'; datum.id = 'pt-datum'; datum.value = p.datum; datum.max = today(); datum.required = true;
      const dauer = h('input', 'pt-input'); dauer.type = 'number'; dauer.id = 'pt-dauer'; dauer.min = '1'; dauer.max = '2000'; dauer.inputMode = 'numeric';
      dauer.value = p.dauer || ''; dauer.placeholder = Number(rowOf(p.spiel).dauer) > 0 ? 'z. B. ' + rowOf(p.spiel).dauer : 'Minuten';
      const row2 = h('div', 'pt-row2'); row2.append(field('Datum', datum), field('Dauer (Min.)', dauer));

      /* Art: gegeneinander oder kooperativ */
      let mode = p.koop ? 'koop' : 'vs';
      const seg = h('div', 'pt-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Art der Partie');
      const bVs = h('button', null, 'Gegeneinander'), bKo = h('button', null, 'Kooperativ');
      [bVs, bKo].forEach((b) => { b.type = 'button'; seg.append(b); });
      const koopBox = h('div', 'pt-chipset pt-koopset');
      const bWin = h('button', 'pt-chip', 'Gewonnen'), bLoss = h('button', 'pt-chip', 'Verloren');
      [bWin, bLoss].forEach((b) => { b.type = 'button'; koopBox.append(b); });
      const setKoop = (v) => { p.koop = v; bWin.setAttribute('aria-pressed', String(v === 'gewonnen')); bLoss.setAttribute('aria-pressed', String(v === 'verloren')); };
      bWin.addEventListener('click', () => setKoop('gewonnen'));
      bLoss.addEventListener('click', () => setKoop('verloren'));
      const setMode = (m) => {
        mode = m;
        bVs.setAttribute('aria-pressed', String(m === 'vs')); bKo.setAttribute('aria-pressed', String(m === 'koop'));
        koopBox.hidden = m !== 'koop';
        if (m === 'koop' && !p.koop) setKoop('gewonnen');
        if (m === 'koop') setKoop(p.koop); else p.koop = null;
        drawPlayers();
      };
      bVs.addEventListener('click', () => setMode('vs'));
      bKo.addEventListener('click', () => setMode('koop'));

      /* Mitspieler */
      const known = h('div', 'pt-chipset pt-names'); known.setAttribute('aria-label', 'Bekannte Namen');
      const plist = h('div', 'pt-players');
      const nameIn = h('input', 'pt-input'); nameIn.type = 'text'; nameIn.id = 'pt-name'; nameIn.placeholder = 'Name hinzufügen'; nameIn.autocomplete = 'off'; nameIn.enterKeyHint = 'done';
      const nameAdd = h('button', 'pt-btn is-ghost'); nameAdd.type = 'button'; nameAdd.append(svg(I.plus), document.createTextNode('Hinzufügen'));
      const addRow = h('div', 'pt-addname'); addRow.append(nameIn, nameAdd);
      const addName = (n) => {
        n = String(n || '').trim().replace(/\s+/g, ' ').slice(0, 40);
        if (!n || p.spieler.some((s) => s.name.toLowerCase() === n.toLowerCase())) return;
        p.spieler.push({name: n, punkte: '', sieger: false});
        drawPlayers();
      };
      nameAdd.addEventListener('click', () => { addName(nameIn.value); nameIn.value = ''; nameIn.focus(); });
      nameIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addName(nameIn.value); nameIn.value = ''; } });
      const drawPlayers = () => {
        known.replaceChildren();
        for (const n of st.names) {
          const on = p.spieler.some((s) => s.name === n);
          const b = h('button', 'pt-chip', n); b.type = 'button'; b.setAttribute('aria-pressed', String(on));
          b.addEventListener('click', () => { if (on) p.spieler = p.spieler.filter((s) => s.name !== n); else addName(n); drawPlayers(); });
          known.append(b);
        }
        known.hidden = !st.names.length;
        plist.replaceChildren();
        p.spieler.forEach((s, i) => {
          const r = h('div', 'pt-prow');
          r.append(h('span', 'pt-prow-n', s.name));
          const pts = h('input', 'pt-input pt-pts'); pts.type = 'number'; pts.inputMode = 'decimal'; pts.step = 'any'; pts.placeholder = 'Punkte';
          pts.setAttribute('aria-label', 'Punkte ' + s.name); pts.value = s.punkte === '' || s.punkte == null ? '' : String(s.punkte);
          pts.addEventListener('input', () => { s.punkte = pts.value === '' ? '' : Number(pts.value); });
          r.append(pts);
          if (mode === 'vs') {
            const w = h('button', 'pt-win'); w.type = 'button'; w.setAttribute('aria-pressed', String(Boolean(s.sieger)));
            w.setAttribute('aria-label', 'Sieg ' + s.name); w.append(svg(I.trophy), document.createTextNode('Sieg'));
            w.addEventListener('click', () => { s.sieger = !s.sieger; w.setAttribute('aria-pressed', String(s.sieger)); });
            r.append(w);
          }
          const del = h('button', 'pt-iconbtn'); del.type = 'button'; del.setAttribute('aria-label', s.name + ' entfernen'); del.append(svg(I.close));
          del.addEventListener('click', () => { p.spieler.splice(i, 1); drawPlayers(); });
          r.append(del);
          plist.append(r);
        });
        if (p.spieler.length && mode === 'vs') plist.append(h('p', 'pt-hint', 'Sieg bei allen Gewinnern antippen; keiner markiert = unentschieden. Punkte sind freiwillig.'));
      };

      /* Notiz */
      const notiz = h('textarea', 'pt-input'); notiz.id = 'pt-notiz'; notiz.rows = 2; notiz.maxLength = 500; notiz.value = p.notiz || ''; notiz.placeholder = 'optional';

      const msg = h('p', 'pt-msg'); msg.hidden = true; msg.setAttribute('role', 'alert');
      const foot = h('div', 'pt-dlg-foot');
      if (!isNew) {
        const delB = h('button', 'pt-btn is-danger', 'Löschen'); delB.type = 'button'; delB.id = 'pt-delete';
        delB.addEventListener('click', async () => {
          if (!confirm('Diese Partie wirklich löschen?')) return;
          dlg.close(); await remove(p.id);
        });
        foot.append(delB);
      }
      foot.append(h('span', 'pt-spacer'));
      const cancel = h('button', 'pt-btn is-ghost', 'Abbrechen'); cancel.type = 'button'; cancel.addEventListener('click', () => dlg.close());
      const save = h('button', 'pt-btn', 'Speichern'); save.type = 'submit'; save.id = 'pt-save';
      foot.append(cancel, save);

      form.append(top, field('Spiel', sel), expBox, row2,
        (() => { const w = h('div', 'pt-field'); w.append(h('span', 'pt-label', 'Art'), seg, koopBox); return w; })(),
        (() => { const w = h('div', 'pt-field'); w.append(h('span', 'pt-label', 'Mitspieler'), known, addRow, plist); return w; })(),
        field('Notiz', notiz), msg, foot);
      dlg.append(form);
      document.body.append(dlg);
      setMode(mode); drawExps();

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (nameIn.value.trim()) { addName(nameIn.value); nameIn.value = ''; }
        const fail = (t, elx) => { msg.hidden = false; msg.textContent = t; if (elx) elx.focus(); };
        if (!sel.value) return fail('Bitte wähle ein Spiel.', sel);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(datum.value)) return fail('Bitte gib ein Datum an.', datum);
        if (mode === 'koop' && !p.koop) return fail('Gewonnen oder verloren?', bWin);
        const rec = {
          id: p.id, spiel: sel.value, datum: datum.value, erstellt: p.erstellt || nowIso(),
          erweiterungen: p.erweiterungen || [],
          spieler: p.spieler.map((s) => ({name: s.name, punkte: s.punkte === '' || s.punkte == null || isNaN(s.punkte) ? '' : Number(s.punkte), sieger: mode === 'vs' && Boolean(s.sieger)})),
          koop: mode === 'koop' ? p.koop : null,
          dauer: Number(dauer.value) > 0 ? Math.round(Number(dauer.value)) : '',
          notiz: notiz.value.trim()
        };
        dlg.close();
        await upsert(rec);
      });
      const me = dlg;
      me.addEventListener('close', () => setTimeout(() => { me.remove(); if (dlg === me) dlg = null; }, 0));
      me.showModal();
      if (!sel.value) sel.focus();
    };

    /* ---------- Export und Bericht ---------- */
    const download = (name, mime, text) => {
      const url = URL.createObjectURL(new Blob([text], {type: mime}));
      const a = h('a'); a.href = url; a.download = name; a.rel = 'noopener'; a.hidden = true;
      document.body.append(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
    };
    const csvOf = (list) => {
      const q = (v) => { const s = v == null ? '' : String(v); return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      const n = (v) => (v === '' || v == null ? '' : String(v).replace('.', ','));
      const out = [['Datum', 'Spiel', 'Erweiterungen', 'Art', 'Koop-Ergebnis', 'Spieler', 'Punkte', 'Sieger', 'Dauer (Min)', 'Notiz', 'Partie-ID']];
      for (const p of list) {
        const base = [p.datum, p.spiel, (p.erweiterungen || []).join(', '), p.koop ? 'Koop' : 'Gegeneinander', p.koop || ''];
        const tail = [n(p.dauer), p.notiz || '', p.id];
        const sp = p.spieler && p.spieler.length ? p.spieler : [null];
        for (const s of sp) out.push([...base, s ? s.name : '', s ? n(s.punkte) : '', s && s.sieger ? 'ja' : '', ...tail]);
      }
      return '\ufeff' + out.map((r) => r.map(q).join(';')).join('\r\n') + '\r\n';
    };
    const exportList = () => plays().slice().sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
    const stamp = () => today();
    const openExport = () => {
      const d = h('dialog', 'pt-dlg'); d.setAttribute('aria-labelledby', 'pt-exp-t');
      const f = h('div', 'pt-form');
      const top = h('div', 'pt-dlg-head');
      const t = h('h2', 'pt-dlg-t', 'Partien exportieren'); t.id = 'pt-exp-t';
      const x = h('button', 'pt-iconbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.append(svg(I.close)); x.addEventListener('click', () => d.close());
      top.append(t, x);
      const n = plays().length;
      const hint = h('p', 'pt-hint', n + (n === 1 ? ' Partie' : ' Partien') + '. Die Datei ist NICHT verschlüsselt – nur für dich, nicht weitergeben. CSV öffnet direkt in Excel (eine Zeile pro Partie und Person).');
      const row = h('div', 'pt-exp');
      const bj = h('button', 'pt-btn is-ghost', 'JSON (vollständig)'); bj.type = 'button'; bj.id = 'pt-exp-json';
      bj.addEventListener('click', () => download('partien-' + stamp() + '.json', 'application/json', JSON.stringify({format: 'spieleregal-partien/1', exportiert: new Date().toISOString(), plays: exportList()}, null, 2)));
      const bc = h('button', 'pt-btn', 'CSV für Excel'); bc.type = 'button'; bc.id = 'pt-exp-csv';
      bc.addEventListener('click', () => download('partien-' + stamp() + '.csv', 'text/csv;charset=utf-8', csvOf(exportList())));
      row.append(bj, bc);
      f.append(top, hint, row);
      d.append(f);
      d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
      document.body.append(d);
      d.showModal();
    };
    let report = null;
    const openReport = (autoPrint) => {
      if (typeof window.SpieleregalBericht !== 'function') return;
      if (report) report.close();
      fab.hidden = true;
      report = window.SpieleregalBericht({rows: ctx.rows, plays: plays(), autoPrint, onClose: () => { report = null; refresh(); }});
    };

    /* ---------- Einstellungen ---------- */
    const openSettings = () => {
      const d = h('dialog', 'pt-dlg');
      d.setAttribute('aria-labelledby', 'pt-set-t');
      const f = h('form', 'pt-form'); f.noValidate = true;
      const top = h('div', 'pt-dlg-head');
      const t = h('h2', 'pt-dlg-t', 'Einstellungen'); t.id = 'pt-set-t';
      const x = h('button', 'pt-iconbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.append(svg(I.close)); x.addEventListener('click', () => d.close());
      top.append(t, x);
      const intro = h('p', 'pt-hint', 'Partien eintragen kann nur, wer hier einen GitHub-Token hinterlegt. Der Token bleibt verschlüsselt auf diesem Gerät und kommt nie ins Repository. Ohne Token ist die App nur zum Ansehen.');
      const tok = h('input', 'pt-input'); tok.type = 'password'; tok.id = 'pt-token'; tok.autocomplete = 'off'; tok.spellcheck = false;
      tok.placeholder = S.token ? 'gespeichert (…' + S.token.slice(-4) + '), zum Ändern neu eingeben' : 'github_pat_…';
      const inputs = {};
      const adv = h('details', 'pt-adv');
      adv.append(h('summary', null, 'Repository'));
      const grid = h('div', 'pt-advgrid');
      for (const [k, label] of [['owner', 'Besitzer'], ['repo', 'Repository'], ['branch', 'Branch'], ['path', 'Pfad der Datei'], ['api', 'API-Adresse']]) {
        const i = h('input', 'pt-input'); i.type = 'text'; i.value = S.settings[k]; i.id = 'pt-set-' + k; i.autocomplete = 'off'; i.spellcheck = false;
        inputs[k] = i; grid.append(field(label, i));
      }
      adv.append(grid);
      const msg = h('p', 'pt-msg is-info'); msg.hidden = true; msg.setAttribute('role', 'status');
      const say = (text, bad) => { msg.hidden = !text; msg.textContent = text; msg.className = 'pt-msg ' + (bad ? '' : 'is-info'); };
      const foot = h('div', 'pt-dlg-foot');
      if (S.token) {
        const rm = h('button', 'pt-btn is-danger', 'Token entfernen'); rm.type = 'button';
        rm.addEventListener('click', async () => {
          if (S.pending.size && !confirm(S.pending.size + ' Partien sind noch nicht hochgeladen. Trotzdem entfernen?')) return;
          if (!confirm('Token von diesem Gerät entfernen? Danach ist die App nur zum Ansehen.')) return;
          S.token = null; await ctx.DB.del('token'); d.close(); refresh();
        });
        foot.append(rm);
      }
      foot.append(h('span', 'pt-spacer'));
      const test = h('button', 'pt-btn is-ghost', 'Verbindung testen'); test.type = 'button'; test.id = 'pt-set-test';
      const save = h('button', 'pt-btn', 'Speichern'); save.type = 'submit'; save.id = 'pt-set-save';
      foot.append(test, save);
      const collect = () => {
        const s = {};
        for (const k of Object.keys(inputs)) s[k] = inputs[k].value.trim() || DEFAULTS[k];
        return s;
      };
      const check = async (token, s) => {
        const old = {t: S.token, s: S.settings};
        S.token = token; S.settings = s;
        try {
          const r = await gh(apiUrl(''));
          if (r.status === 401) return [false, 'Der Token ist ungültig oder abgelaufen.'];
          if (r.status === 404) return [false, 'Repository nicht gefunden, oder der Token hat keinen Zugriff darauf.'];
          if (!r.ok) return [false, 'GitHub antwortet mit Fehler ' + r.status + '.'];
          const j = await r.json();
          if (j.permissions && j.permissions.push === false) return [false, 'Der Token darf in dieses Repository nicht schreiben (Contents: Read and write).'];
          const c = await gh(contentsUrl() + '?ref=' + encodeURIComponent(s.branch));
          if (c.status === 404) return [true, 'Verbindung ok. plays.enc gibt es noch nicht, sie wird beim ersten Speichern angelegt.'];
          if (!c.ok) return [false, 'Datei nicht lesbar (Fehler ' + c.status + ').'];
          const cj = await c.json();
          try { await openJson(unb64(cj.content || '')); } catch (e) { return [false, 'plays.enc gefunden, passt aber nicht zum Passwort.']; }
          return [true, 'Verbindung ok, plays.enc gefunden und lesbar.'];
        } catch (e) { return [false, 'Keine Verbindung zu GitHub.']; }
        finally { S.token = old.t; S.settings = old.s; }
      };
      test.addEventListener('click', async () => {
        const token = tok.value.trim() || S.token;
        if (!token) return say('Bitte zuerst einen Token eingeben.', true);
        say('Prüfe …'); const [ok, text] = await check(token, collect()); say(text, !ok);
      });
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const s = collect();
        const token = tok.value.trim();
        if (token && !/^(github_pat_|ghp_|gho_|ghu_|ghs_)?[A-Za-z0-9_]{20,}$/.test(token)) return say('Das sieht nicht wie ein GitHub-Token aus.', true);
        const changed = JSON.stringify(s) !== JSON.stringify(S.settings);
        await ctx.DB.put(s, 'settings');
        S.settings = s;
        if (changed) { S.shaKnown = false; S.sha = null; }
        if (token) { S.token = token; await ctx.DB.put(await ctx.seal(enc.encode(token)), 'token'); }
        d.close();
        refresh();
        if (S.token) sync({pull: true});
      });
      f.append(top, intro, field('GitHub-Token (fine-grained, nur dieses Repository)', tok), adv, msg, foot);
      d.append(f);
      d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
      document.body.append(d);
      d.showModal();
    };

    /* ---------- Schwebender Knopf und Fußzeile ---------- */
    const fab = h('button', 'pt-fab'); fab.type = 'button'; fab.id = 'pt-fab'; fab.hidden = true;
    fab.setAttribute('aria-label', 'Partie eintragen');
    fab.append(svg(I.plus), h('span', 'pt-fab-t', 'Partie'), h('span', 'pt-fab-n'));
    fab.addEventListener('click', () => openEditor());

    const refresh = () => {
      const owner = isOwner();
      fab.hidden = !owner;
      const n = S.pending.size, badge = fab.querySelector('.pt-fab-n');
      badge.textContent = n ? String(n) : ''; badge.hidden = !n;
      fab.title = n ? n + ' noch nicht hochgeladen' : '';
      decorate();
      window.dash.draw('partien');
      const tn = document.querySelector('.pt-tabn');
      if (tn) tn.textContent = String(plays().length);
    };
    const render = () => { if (window.dash) window.dash.draw('partien'); };

    const ready = () => {
      window.dash.draw('partien', drawPane);
      const app = document.getElementById('app');
      if (app) app.append(fab);
      const btns = document.querySelector('.app-foot-btns');
      if (btns && !document.getElementById('app-settings')) {
        const b = h('button', 'app-linkbtn'); b.type = 'button'; b.id = 'app-settings';
        b.append(document.createTextNode('Einstellungen'));
        b.addEventListener('click', openSettings);
        btns.prepend(b);
      }
      (async () => {
        await loadSettings();
        await loadState();
        await loadSite();
        S.loaded = true;
        refresh();
        if (new URLSearchParams(location.search).has('bericht')) openReport(false);
        if (S.token) sync({pull: true});
      })();
      window.addEventListener('online', () => { if (S.pending.size) sync(); });
    };

    return {inject, wrap, ready, pendingCount};
  };
})();

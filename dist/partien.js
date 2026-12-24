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
      crown: 'M4 8l4 3.5L12 5l4 6.5L20 8l-1.6 10H5.6zM5.6 20.5h12.8',
      search: 'M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4.5 4.5',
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
    const rowOf = (name) => ctx.rows.find((r) => r.spiel === name) || (ctx.allRows || []).find((r) => r.spiel === name) || {spiel: name, status: '', art: 'Spiel'};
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
    /* Umbenannte Spiele: Feld "frueher" in der Sammlung; alte Partien zählen unter dem neuen Namen */
    const neuerName = new Map(); (ctx.allRows || ctx.rows).forEach((r) => (r.frueher || []).forEach((a) => neuerName.set(a, r.spiel)));
    const neu = (n) => (neuerName.has(n) ? neuerName.get(n) : n);
    const umbenannt = (p) => (neuerName.has(p.spiel) || (p.erweiterungen || []).some((e) => neuerName.has(e)) ? Object.assign({}, p, {spiel: neu(p.spiel), erweiterungen: (p.erweiterungen || []).map(neu)}) : p);
    const plays = () => Array.from(allMap().values()).filter((p) => !p.geloescht).map(umbenannt)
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
          if (!S.shaKnown || opts.pull) {
            const r = await pullRemote();
            merge(S.known, r.plays);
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
        S.error = e && e.status ? e.message : (e instanceof ctx.WrongKey ? 'plays.enc im Repository passt nicht zum Passwort.' : 'Keine Verbindung zu GitHub. Wird später hochgeladen.');
        if (!e.status) console.warn('Sync', e);
      } finally {
        S.syncing = false;
        await saveState();
        refresh();
      }
    };

    /* Zeitstempel immer nach dem bisherigen Stand, auch wenn die Uhr eines anderen Geräts vorgeht (der neueste gewinnt) */
    const nachher = (alt) => { const jetzt = nowIso(), war = String((alt && alt.geaendert) || ''); return war >= jetzt && Date.parse(war) ? new Date(Date.parse(war) + 1).toISOString() : jetzt; };
    const upsert = async (p) => {
      p.geaendert = nachher(allMap().get(p.id));
      S.known.set(p.id, p);
      S.pending.add(p.id);
      await saveState();
      refresh();
      sync();
    };
    const remove = async (id) => upsert({id, geloescht: true});

    /* Sterne 1–10: antippen = Wert, denselben Stern nochmal = leeren */
    const stars = (value, onChange, small) => {
      const g = h('div', 'pt-stars' + (small ? ' is-sm' : '')); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', 'Sterne 1 bis 10');
      const bs = []; const num = h('span', 'pt-stars-v'); let cur = Number(value) || 0;
      const paint = () => { bs.forEach((b, k) => { b.classList.toggle('is-on', k < cur); b.setAttribute('aria-checked', String(k + 1 === cur)); }); num.textContent = cur ? cur + '/10' : ''; };
      for (let k = 1; k <= 10; k++) {
        const b = h('button', 'pt-star', '★'); b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', k + ' von 10');
        b.addEventListener('click', () => { cur = cur === k ? 0 : k; paint(); onChange(cur || ''); });
        bs.push(b); g.append(b);
      }
      g.append(num); paint();
      return g;
    };

    /* ---------- Auswertungen ---------- */
    const rateOf = (s) => { if (!s || s.wertung === '' || s.wertung == null) return null; const v = Number(s.wertung); return isFinite(v) && v >= 0 && v <= 10 ? v : null; };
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
      /* Bewertungen 0–10 (spieler[].wertung): je Person Rangliste ihrer Spiele, je Spiel Durchschnitt */
      const rate = new Map(), gameRate = new Map();
      for (const p of ps) for (const s of p.spieler || []) {
        const v = rateOf(s); if (v === null) continue;
        const m = rate.get(s.name) || new Map(); const g = m.get(p.spiel) || {spiel: p.spiel, sum: 0, n: 0, last: v, lastD: '', seq: []};
        g.sum += v; g.n++; g.seq.push({d: String(p.datum), v}); if (String(p.datum) >= g.lastD) { g.last = v; g.lastD = String(p.datum); }
        m.set(p.spiel, g); rate.set(s.name, m);
        const gg = gameRate.get(p.spiel) || {sum: 0, n: 0, by: new Map()};
        gg.sum += v; gg.n++; const b = gg.by.get(s.name) || {sum: 0, n: 0}; b.sum += v; b.n++; gg.by.set(s.name, b);
        gameRate.set(p.spiel, gg);
      }
      const favs = Array.from(rate.entries()).map(([name, m]) => ({name, games: Array.from(m.values()).map((g) => ({spiel: g.spiel, avg: g.sum / g.n, n: g.n, seq: g.seq.slice().sort((a, b) => a.d.localeCompare(b.d)).map((x) => x.v)}))
        .sort((a, b) => b.avg - a.avg || b.n - a.n || a.spiel.localeCompare(b.spiel, 'de'))}))
        .sort((a, b) => b.games.length - a.games.length || a.name.localeCompare(b.name, 'de'));
      return {ps, perGame, favs, gameRate, people: Array.from(people.values()).sort((a, b) => b.w - a.w || b.w / b.n - a.w / a.n || a.name.localeCompare(b.name, 'de')),
        names: Array.from(names.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).map((x) => x[0]), koopWin, koopLoss};
    };

    /* ---------- Einbau in die Seite (vor dem Start ihrer Skripte) ---------- */
    const inject = (frag) => {
      const tabs = frag.querySelector('.bg-tabs');
      const after = frag.querySelector('#tab-regal');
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
      const sp = frag.querySelector('#regal');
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
      if (!isOwner()) { p.append(document.createTextNode('Nur ansehen. Eintragen geht auf dem Gerät mit GitHub-Token (Einstellungen).')); return p; }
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

    /* Personen: stabile Farbe je Name, runde Initialen */
    const PCOL = ['#2f6fd6', '#e8743b', '#11a58a', '#8e5bd6', '#d0457a', '#b8860b', '#2f8fa6', '#5f8f2a', '#c0563a', '#5a6acf'];
    const nhash = (s) => { let x = 2166136261; for (const ch of String(s).toLowerCase()) { x ^= ch.codePointAt(0); x = Math.imul(x, 16777619); } return x >>> 0; };
    const pcol = (name) => PCOL[nhash(name) % PCOL.length];
    const avatar = (name, cls) => {
      const a = h('span', 'pt-av' + (cls ? ' ' + cls : ''));
      const parts = String(name).trim().split(/\s+/);
      a.textContent = ((parts[0] || '?').charAt(0) + (parts.length > 1 ? parts[parts.length - 1].charAt(0) : '')).toUpperCase();
      a.style.setProperty('--av', pcol(name));
      a.setAttribute('aria-hidden', 'true');
      return a;
    };
    const coverOf = (name, size) => (U() && U().cover ? U().cover(rowOf(name), size || 'sm') : h('span', 'bg-cover is-sm'));
    const durOf = (p) => (Number(p.dauer) > 0 ? Number(p.dauer) : Number(rowOf(p.spiel).dauer) > 0 ? Number(rowOf(p.spiel).dauer) : 0);
    const fmtNum = (v) => (Math.round(v * 10) / 10).toLocaleString('de-DE');
    const card = (title, sub, cls) => {
      const c = h('section', 'pt-box' + (cls ? ' ' + cls : ''));
      const hd = h('div', 'pt-box-h');
      hd.append(h('h3', 'pt-box-t', title));
      if (sub) hd.append(h('p', 'pt-box-s', sub));
      c.append(hd);
      return c;
    };
    const emptyBox = (title, text, icon) => {
      const m = h('div', 'pt-empty');
      if (icon) m.append(svg(icon));
      m.append(h('b', null, title), h('span', null, text));
      return m;
    };

    /* Aktivität: Kalender der letzten Wochen (eine Spalte je Woche, Mo–So) */
    const heatmap = (box, st) => {
      const counts = new Map();
      for (const p of st.ps) counts.set(p.datum, (counts.get(p.datum) || 0) + 1);
      const w = Math.max(240, box.clientWidth - 2);
      const weeks = Math.max(10, Math.min(53, Math.floor((w - 22 + 3) / 17)));
      const end = new Date(today() + 'T12:00:00');
      const dow = (end.getDay() + 6) % 7; /* Mo = 0 */
      const start = new Date(end); start.setDate(end.getDate() - dow - (weeks - 1) * 7);
      const grid = h('div', 'pt-heat');
      grid.style.setProperty('--weeks', String(weeks));
      grid.setAttribute('role', 'img');
      let nights = 0, inRange = 0;
      const months = h('div', 'pt-heat-m'); months.style.setProperty('--weeks', String(weeks));
      let lastM = -1;
      for (let wk = 0; wk < weeks; wk++) {
        const d0 = new Date(start); d0.setDate(start.getDate() + wk * 7);
        const m = d0.getMonth();
        if (m !== lastM) {
          if (lastM !== -1 || d0.getDate() <= 7) { const lab = h('span', null, d0.toLocaleDateString('de-DE', {month: 'short'}).replace('.', '')); lab.style.gridColumn = String(wk + 2); months.append(lab); }
          lastM = m;
        }
      }
      for (const [i, lab] of ['Mo', '', 'Mi', '', 'Fr', '', ''].entries()) { const l = h('span', 'pt-heat-d', lab); l.style.gridRow = String(i + 1); l.style.gridColumn = '1'; grid.append(l); }
      for (let wk = 0; wk < weeks; wk++) {
        for (let d = 0; d < 7; d++) {
          const day = new Date(start); day.setDate(start.getDate() + wk * 7 + d);
          const c = h('i');
          c.style.gridRow = String(d + 1); c.style.gridColumn = String(wk + 2);
          if (day > end) { c.className = 'is-future'; grid.append(c); continue; }
          const iso = new Date(day.getTime() - day.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
          const n = counts.get(iso) || 0;
          if (n) { nights++; inRange += n; c.className = 'l' + Math.min(3, n); c.title = fmtDate(iso, true) + ': ' + n + (n === 1 ? ' Partie' : ' Partien'); }
          grid.append(c);
        }
      }
      grid.setAttribute('aria-label', 'Aktivität der letzten ' + weeks + ' Wochen: ' + nights + ' Spieleabende, ' + inRange + ' Partien');
      const leg = h('div', 'pt-heat-leg');
      leg.append(h('span', null, nights + (nights === 1 ? ' Spieleabend' : ' Spieleabende') + ' in ' + weeks + ' Wochen'), h('span', 'pt-spacer'));
      const sc = h('span', 'pt-heat-sc'); sc.append(h('small', null, 'wenig'));
      for (const l of ['', 'l1', 'l2', 'l3']) sc.append(h('i', l));
      sc.append(h('small', null, 'viel'));
      leg.append(sc);
      const wrap = h('div', 'pt-heat-wrap');
      wrap.append(months, grid);
      box.append(wrap, leg);
    };

    const drawPane = (el) => {
      const st = stats();
      el.replaceChildren();
      const owner = isOwner();
      /* Kopf */
      const head = h('div', 'bg-pane-head pt-head');
      const hl = h('div'); hl.append(h('p', 'bg-eyebrow', 'Partien'), h('h2', 'bg-h2', 'Was auf den Tisch kam'));
      const tools = h('div', 'pt-tools');
      const bPdf = h('button', 'pt-btn is-ghost is-sm'); bPdf.type = 'button'; bPdf.id = 'pt-report';
      bPdf.append(svg('M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6'), document.createTextNode('Statistik als PDF'));
      bPdf.addEventListener('click', () => openReport(true));
      const bExp = h('button', 'pt-btn is-ghost is-sm'); bExp.type = 'button'; bExp.id = 'pt-export';
      bExp.append(svg('M12 4v11M7 10l5 5 5-5M5 20h14'), document.createTextNode('Exportieren'));
      bExp.setAttribute('aria-label', 'Partien exportieren');
      bExp.addEventListener('click', openExport);
      const jahr = jahrVon();
      if (jahr) {
        const bJ = h('button', 'pt-btn is-ghost is-sm'); bJ.type = 'button'; bJ.id = 'pt-jahr';
        bJ.append(svg(I.trophy), document.createTextNode('Rückblick ' + jahr));
        bJ.addEventListener('click', () => openJahr(jahr));
        tools.append(bJ);
      }
      tools.append(bPdf, bExp);
      head.append(hl, tools);
      el.append(head, syncLine());

      if (!st.ps.length) {
        el.append(emptyBox(S.loaded ? 'Noch keine Partien' : 'Partien werden geladen …',
          S.loaded ? (owner ? 'Tippe unten rechts auf „+“ oder an einer Spielkarte auf „Partie“. Hier entsteht dann eure Chronik.' : 'Sobald Partien eingetragen sind, stehen sie hier mit Siegern und Punkten.') : '',
          I.dice));
        if (S.loaded) {
          const n = ctx.rows.filter((r) => r.status === 'Besitze' && r.art === 'Spiel').length;
          if (n) el.append(h('p', 'pt-box-s pt-center', n + ' eigene Spiele warten auf ihre erste Partie.'));
        }
        const tn0 = document.querySelector('.pt-tabn'); if (tn0) tn0.textContent = '0';
        return;
      }

      /* Kennzahlen */
      const nightsSet = new Set(st.ps.map((p) => p.datum));
      const hours = st.ps.reduce((s, p) => s + durOf(p), 0) / 60;
      const k = h('div', 'pt-kpis');
      const kpi = (v, l, color) => { const d = h('div', 'pt-kpi'); d.style.setProperty('--k', color); d.append(h('b', null, v), h('span', null, l)); return d; };
      k.append(kpi(String(st.ps.length), st.ps.length === 1 ? 'Partie' : 'Partien', 'var(--bg-c-own, #2f6fd6)'),
        kpi(String(nightsSet.size), nightsSet.size === 1 ? 'Spieleabend' : 'Spieleabende', 'var(--bg-c-buy, #e8743b)'),
        kpi(String(st.perGame.size), st.perGame.size === 1 ? 'Spiel' : 'verschiedene Spiele', 'var(--bg-c-try, #11a58a)'),
        kpi(hours ? fmtNum(hours) : '–', 'Stunden gespielt', 'var(--cds-chart-7, #6a4ce2)'));
      el.append(k);

      /* Lieblinge: Cover-Leiste */
      const gl = Array.from(st.perGame.values()).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 12);
      const fav = card('Am meisten gespielt', 'Nach Anzahl Partien, bei Gleichstand das zuletzt gespielte zuerst.', 'pt-favbox');
      const strip = h('div', 'pt-strip');
      gl.forEach((g, i) => {
        const t = h(owner ? 'button' : 'div', 'pt-tile');
        if (owner) { t.type = 'button'; t.setAttribute('aria-label', g.spiel + ': ' + g.n + '× gespielt. Partie eintragen'); t.addEventListener('click', () => openEditor(null, g.spiel)); }
        const cv = h('span', 'pt-tile-c'); cv.append(coverOf(g.spiel, 'sm'), h('span', 'pt-tile-n', g.n + '×'));
        if (i < 3) cv.append(h('span', 'pt-tile-r r' + (i + 1), String(i + 1)));
        t.append(cv, h('span', 'pt-tile-t', g.spiel), h('small', 'pt-tile-d', 'zuletzt ' + shortDate(g.last)));
        strip.append(t);
      });
      fav.append(strip);
      el.append(fav);

      const charts = h('div', 'pt-grid');
      /* Aktivität */
      const act = card('Wann gespielt wurde', null, 'pt-actbox');
      charts.append(act);
      /* Siege pro Person */
      const sw = card('Siege pro Person', 'Partien gegeneinander; Koop zählt gemeinsam.');
      if (!st.people.length) sw.append(emptyBox('Noch keine Siege', 'Sobald Partien mit Mitspielern gegeneinander eingetragen sind, steht hier die Rangliste.'));
      const pl = h('div', 'pt-people');
      const wmax = Math.max(1, ...st.people.map((x) => x.w));
      st.people.slice(0, 10).forEach((x, i) => {
        const r = h('div', 'pt-person');
        const bar = h('span', 'pt-person-bar'); const f = h('i'); f.style.width = (x.w / wmax * 100) + '%'; f.style.background = pcol(x.name); bar.append(f);
        const nm = h('span', 'pt-person-n'); nm.append(h('b', null, x.name), bar);
        const v = h('span', 'pt-person-v'); v.append(h('b', null, String(x.w)), h('small', null, 'von ' + x.n + ' · ' + Math.round(x.n ? x.w / x.n * 100 : 0) + ' %'));
        r.append(avatar(x.name), nm, v);
        if (i === 0 && x.w > 0) r.classList.add('is-top');
        pl.append(r);
      });
      sw.append(pl);
      if (st.koopWin || st.koopLoss) {
        const kp = h('div', 'pt-koopsum');
        const tot = st.koopWin + st.koopLoss;
        const ring = h('span', 'pt-ring'); ring.style.setProperty('--p', String(Math.round(st.koopWin / tot * 100)));
        ring.append(h('b', null, Math.round(st.koopWin / tot * 100) + '%'));
        const tx = h('span'); tx.append(h('b', null, 'Koop'), h('small', null, st.koopWin + ' gewonnen · ' + st.koopLoss + ' verloren'));
        kp.append(ring, tx);
        sw.append(kp);
      }
      charts.append(sw);
      el.append(charts);

      /* Lieblingsspiele je Person (aus den Bewertungen 0–10) */
      const fv = card('Lieblingsspiele', 'Sterne (1–10) aus jeder Partie; groß der Durchschnitt, klein der Verlauf der einzelnen Partien.', 'pt-favbox');
      if (!st.favs.length) fv.append(emptyBox('Noch keine Bewertungen', 'Beim Eintragen gibt jeder Sterne für die Partie (am besten mit „Reihum eingeben“), dann entsteht hier je Person eine Rangliste.'));
      else {
        if (!st.favs.some((x) => x.name === S.favPerson)) S.favPerson = (st.favs.find((x) => x.name === (ctx.ich || 'Ich')) || st.favs[0]).name;
        const chips = h('div', 'pt-chipset pt-favwho');
        for (const x of st.favs) {
          const b = h('button', 'pt-chip', x.name); b.type = 'button'; b.setAttribute('aria-pressed', String(x.name === S.favPerson));
          b.addEventListener('click', () => { S.favPerson = x.name; S.favAll = false; window.dash.draw('partien'); });
          chips.append(b);
        }
        fv.append(chips);
        const me = st.favs.find((x) => x.name === S.favPerson);
        const ol = h('ol', 'pt-favs');
        const FMAX = S.favAll ? me.games.length : 10;
        me.games.slice(0, FMAX).forEach((g, i) => {
          const li = h('li', 'pt-fav' + (i === 0 ? ' is-top' : ''));
          const bar = h('span', 'pt-person-bar'); const f = h('i'); f.style.width = (g.avg * 10) + '%'; f.style.background = pcol(me.name); bar.append(f);
          const nm = h('span', 'pt-fav-n'); nm.append(h('b', null, g.spiel), bar);
          const v = h('span', 'pt-person-v'); v.append(h('b', null, fmtNum(g.avg)), h('small', null, g.n === 1 ? '1 Bewertung' : (g.n > 6 ? '… ' : '') + g.seq.slice(-6).join(' · ')));
          li.append(h('span', 'pt-fav-r', String(i + 1)), coverOf(g.spiel, 'sm'), nm, v);
          ol.append(li);
        });
        fv.append(ol);
        if (me.games.length > FMAX) {
          const more = h('button', 'pt-btn is-ghost is-sm pt-more', 'Alle ' + me.games.length + ' zeigen'); more.type = 'button';
          more.addEventListener('click', () => { S.favAll = true; window.dash.draw('partien'); });
          fv.append(more);
        }
      }
      el.append(fv);
      el.append(personBox(st));
      heatmap(act, st);

      /* Im Regal, aber noch nie gespielt: Cover-Raster */
      const never = ctx.rows.filter((r) => r.status === 'Besitze' && r.art === 'Spiel' && !st.perGame.has(r.spiel)).sort((a, b) => a.spiel.localeCompare(b.spiel, 'de'));
      const np = card('Im Regal, aber noch nie gespielt', never.length ? never.length + (never.length === 1 ? ' eigenes Spiel wartet' : ' eigene Spiele warten') + ' noch auf die erste Partie.' : 'Jedes eigene Spiel war schon auf dem Tisch. Stark!');
      if (never.length) {
        const shelf = h('div', 'pt-shelf');
        const NMAX = S.neverAll ? never.length : 12;
        never.slice(0, NMAX).forEach((r) => {
          const t = h(owner ? 'button' : 'div', 'pt-tile is-never');
          if (owner) { t.type = 'button'; t.setAttribute('aria-label', r.spiel + ': Partie eintragen'); t.addEventListener('click', () => openEditor(null, r.spiel)); }
          const cv = h('span', 'pt-tile-c'); cv.append(coverOf(r.spiel, 'sm'));
          t.append(cv, h('span', 'pt-tile-t', r.spiel));
          shelf.append(t);
        });
        np.append(shelf);
        if (never.length > NMAX) {
          const more = h('button', 'pt-btn is-ghost is-sm pt-more', 'Alle ' + never.length + ' zeigen'); more.type = 'button';
          more.addEventListener('click', () => { S.neverAll = true; window.dash.draw('partien'); });
          np.append(more);
        }
      }
      el.append(np);

      /* Chronik: nach Spieleabend (Datum) gruppiert, mit Filtern */
      const log = h('section', 'pt-logwrap');
      const head2 = h('div', 'pt-loghead');
      const ht = h('div'); ht.append(h('h3', 'pt-box-t', 'Chronik'), h('p', 'pt-box-s', 'Nach Spieleabenden, neueste zuerst.'));
      head2.append(ht);
      const sel = h('select', 'dash-select pt-filter'); sel.id = 'pt-filter-spiel'; sel.setAttribute('aria-label', 'Nach Spiel filtern');
      sel.append(new Option('Alle Spiele', ''));
      Array.from(st.perGame.keys()).sort((a, b) => a.localeCompare(b, 'de')).forEach((n) => sel.append(new Option(n, n)));
      sel.value = st.perGame.has(S.filter.spiel) ? S.filter.spiel : '';
      sel.addEventListener('change', () => { S.filter.spiel = sel.value; window.dash.draw('partien'); });
      head2.append(sel);
      log.append(head2);
      if (st.names.length > 1) {
        const chips = h('div', 'pt-pchips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Nach Person filtern');
        for (const n of ['', ...st.names]) {
          const b = h('button', 'pt-pchip'); b.type = 'button';
          if (n) b.append(avatar(n, 'is-xs'));
          b.append(document.createTextNode(n || 'Alle'));
          b.setAttribute('aria-pressed', String(S.filter.spieler === n));
          b.addEventListener('click', () => { S.filter.spieler = n; window.dash.draw('partien'); });
          chips.append(b);
        }
        log.append(chips);
      }
      const shown = st.ps.filter((p) => (!S.filter.spiel || p.spiel === S.filter.spiel) && (!S.filter.spieler || (p.spieler || []).some((s) => s.name === S.filter.spieler)));
      const LMAX = S.logMax || 25;
      const nights = [];
      for (const p of shown.slice(0, LMAX)) {
        const last = nights[nights.length - 1];
        if (last && last.datum === p.datum) last.ps.push(p); else nights.push({datum: p.datum, ps: [p]});
      }
      const listEl = h('div', 'pt-nights');
      for (const n of nights) listEl.append(night(n));
      if (!shown.length) listEl.append(emptyBox('Keine Partie passt zum Filter', 'Filter oben zurücksetzen.'));
      log.append(listEl);
      if (shown.length > LMAX) {
        const more = h('button', 'pt-btn is-ghost pt-more', 'Ältere Partien zeigen (' + (shown.length - LMAX) + ')'); more.type = 'button';
        more.addEventListener('click', () => { S.logMax = LMAX + 50; window.dash.draw('partien'); });
        log.append(more);
      }
      el.append(log);
      /* Zähler im Reiter */
      const tn = document.querySelector('.pt-tabn');
      if (tn) tn.textContent = String(st.ps.length);
    };

    /* Statistik je Person: Quote, ungeschlagen bei, stärkste Spiele, meistgespielt, lange nicht gespielt */
    const personStats = (ps, name) => {
      const g = new Map();
      const o = {name, n: 0, vsN: 0, vsW: 0, koopN: 0, koopW: 0};
      for (const p of ps) {
        const s = (p.spieler || []).find((x) => x.name === name);
        if (!s) continue;
        o.n++;
        const x = g.get(p.spiel) || {spiel: p.spiel, n: 0, vsN: 0, vsW: 0, last: ''};
        x.n++; if (String(p.datum) > x.last) x.last = String(p.datum);
        if (p.koop) { o.koopN++; if (p.koop === 'gewonnen') o.koopW++; }
        else if ((p.spieler || []).length > 1) { o.vsN++; x.vsN++; if (s.sieger) { o.vsW++; x.vsW++; } }
        g.set(p.spiel, x);
      }
      const games = Array.from(g.values());
      const rate = (x) => x.vsW / x.vsN;
      o.ungeschlagen = games.filter((x) => x.vsN >= 2 && x.vsW === x.vsN).sort((a, b) => b.vsN - a.vsN || a.spiel.localeCompare(b.spiel, 'de'));
      o.stark = games.filter((x) => x.vsN >= 2 && x.vsW < x.vsN && x.vsW > 0).sort((a, b) => rate(b) - rate(a) || b.vsN - a.vsN || a.spiel.localeCompare(b.spiel, 'de')).slice(0, 3);
      o.meist = games.slice().sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 3);
      o.lange = games.length >= 4 ? games.slice().sort((a, b) => a.last.localeCompare(b.last) || a.spiel.localeCompare(b.spiel, 'de')).slice(0, 3) : [];
      return o;
    };
    const personBox = (st) => {
      const box = card('Statistik nach Personen', 'Gegeneinander-Partien mit mindestens zwei Personen zählen für die Quote, Koop extra. „Ungeschlagen“ ab 2 Partien.', 'ps-box');
      if (!st.names.length) { box.append(emptyBox('Noch keine Mitspieler', 'Sobald Partien mit Namen eingetragen sind, gibt es hier je Person eine Übersicht.')); return box; }
      if (!st.names.includes(S.statPerson)) S.statPerson = st.names.includes(ctx.ich || 'Ich') ? (ctx.ich || 'Ich') : st.names[0];
      const chips = h('div', 'pt-pchips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Person wählen');
      for (const n of st.names) {
        const b = h('button', 'pt-pchip'); b.type = 'button';
        b.append(avatar(n, 'is-xs'), document.createTextNode(n));
        b.setAttribute('aria-pressed', String(S.statPerson === n));
        b.addEventListener('click', () => { S.statPerson = n; window.dash.draw('partien'); });
        chips.append(b);
      }
      box.append(chips);
      const o = personStats(st.ps, S.statPerson);
      const k = h('div', 'ps-kpis');
      const kpi = (v, l) => { const d = h('div', 'ps-kpi'); d.append(h('b', null, v), h('span', null, l)); return d; };
      k.append(kpi(String(o.n), o.n === 1 ? 'Partie' : 'Partien'),
        kpi(o.vsN ? String(o.vsW) : '–', o.vsN ? 'Siege von ' + o.vsN : 'keine Gegeneinander-Partie'),
        kpi(o.vsN ? Math.round(o.vsW / o.vsN * 100) + ' %' : '–', 'Siegquote'),
        kpi(o.koopN ? o.koopW + '/' + o.koopN : '–', 'Koop gewonnen'));
      k.style.setProperty('--k', pcol(o.name));
      box.append(k);
      const sec = (title, list, val, leer) => {
        const s = h('div', 'ps-sec');
        s.append(h('span', 'pt-label', title));
        if (!list.length) { s.append(h('p', 'pt-box-s', leer)); return s; }
        const ul = h('ul', 'ps-list');
        for (const x of list) {
          const li = h('li', 'ps-i');
          li.append(coverOf(x.spiel, 'sm'), h('b', null, x.spiel), h('small', null, val(x)));
          ul.append(li);
        }
        s.append(ul);
        return s;
      };
      const grid = h('div', 'ps-grid');
      grid.append(
        sec('Ungeschlagen bei', o.ungeschlagen, (x) => x.vsW + ' von ' + x.vsN + ' gewonnen', 'Noch kein Spiel mit mindestens 2 Partien, die alle gewonnen wurden.'),
        sec('Stärkste Spiele', o.stark, (x) => Math.round(x.vsW / x.vsN * 100) + ' % · ' + x.vsW + ' von ' + x.vsN, 'Braucht Spiele mit mindestens 2 Gegeneinander-Partien und mindestens einem Sieg.'),
        sec('Am meisten gespielt', o.meist, (x) => x.n + '× · zuletzt ' + shortDate(x.last), 'Noch keine Partie.'),
        sec('Lange nicht gespielt', o.lange, (x) => 'zuletzt ' + shortDate(x.last), 'Kommt ab 4 verschiedenen gespielten Spielen.'));
      box.append(grid);
      return box;
    };

    /* Ein Spieleabend: Datum, Mitspieler, Partien */
    const night = (n) => {
      const box = h('article', 'pt-night');
      const hd = h('header', 'pt-night-h');
      const d = new Date(n.datum + 'T12:00:00');
      const cal = h('span', 'pt-cal');
      cal.append(h('b', null, isNaN(d) ? '?' : String(d.getDate())), h('small', null, isNaN(d) ? '' : d.toLocaleDateString('de-DE', {month: 'short'}).replace('.', '')));
      const tx = h('span', 'pt-night-t');
      const mins = n.ps.reduce((s, p) => s + (Number(p.dauer) > 0 ? Number(p.dauer) : 0), 0);
      tx.append(h('b', null, isNaN(d) ? n.datum : d.toLocaleDateString('de-DE', {weekday: 'long', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric'})),
        h('small', null, n.ps.length + (n.ps.length === 1 ? ' Partie' : ' Partien') + (mins ? ' · ' + (U() ? U().fmtDur(mins) : mins + ' Min') : '')));
      const who = h('span', 'pt-stack');
      const names = [];
      for (const p of n.ps) for (const s of p.spieler || []) if (!names.includes(s.name)) names.push(s.name);
      names.slice(0, 5).forEach((nm) => { const a = avatar(nm, 'is-sm'); a.title = nm; who.append(a); });
      if (names.length > 5) who.append(h('span', 'pt-av is-sm is-more', '+' + (names.length - 5)));
      hd.append(cal, tx, who);
      box.append(hd);
      for (const p of n.ps) box.append(entry(p));
      return box;
    };

    const entry = (p) => {
      const owner = isOwner();
      const row = h(owner ? 'button' : 'div', 'pt-entry');
      if (owner) { row.type = 'button'; row.setAttribute('aria-label', 'Partie bearbeiten: ' + p.spiel + ', ' + fmtDate(p.datum)); row.addEventListener('click', () => openEditor(p)); }
      const r = rowOf(p.spiel);
      row.append(coverOf(p.spiel, 'sm'));
      const main = h('span', 'pt-entry-main');
      main.append(h('span', 'pt-entry-t', p.spiel));
      if (owner && r.status === 'Verkauft') main.append(h('span', 'pt-entry-gone', 'nicht mehr im Regal'));
      if (p.erweiterungen && p.erweiterungen.length) main.append(h('span', 'pt-entry-x', '+ ' + p.erweiterungen.map((e) => (U() && U().expName ? U().expName({spiel: e}, r) : e)).join(', ')));
      const meta = h('span', 'pt-entry-m');
      if (Number(p.dauer) > 0) { const m = h('span'); m.append(svg('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2'), document.createTextNode(U() ? U().fmtDur(p.dauer) : p.dauer + ' Min')); meta.append(m); }
      if (p.koop) { const k = h('span', 'pt-koop ' + (p.koop === 'gewonnen' ? 'is-win' : 'is-loss')); k.append(svg(p.koop === 'gewonnen' ? I.trophy : I.close), document.createTextNode(p.koop === 'gewonnen' ? 'Koop gewonnen' : 'Koop verloren')); meta.append(k); }
      if (meta.childNodes.length) main.append(meta);
      if (p.spieler && p.spieler.length) {
        const res = h('span', 'pt-res' + (p.koop ? ' is-koop' : ''));
        const sorted = p.spieler.slice().sort((a, b) => (b.sieger ? 1 : 0) - (a.sieger ? 1 : 0) || (Number(b.punkte) || -1e9) - (Number(a.punkte) || -1e9));
        const hasPts = sorted.some((s) => s.punkte !== '' && s.punkte != null);
        for (const s of sorted) {
          const x = h('span', 'pt-res-r' + (s.sieger ? ' is-win' : ''));
          const ic = h('span', 'pt-res-i');
          if (s.sieger) ic.append(svg(I.crown));
          const nm = h('span', 'pt-res-n', s.name);
          if (rateOf(s) !== null) { const w = h('small', 'pt-res-w', String(s.wertung).replace('.', ',')); w.title = s.name + ' bewertet mit ' + String(s.wertung).replace('.', ',') + ' von 10'; nm.append(w); }
          x.append(ic, avatar(s.name, 'is-xs'), nm);
          if (hasPts) x.append(h('b', 'pt-res-p', s.punkte !== '' && s.punkte != null ? String(s.punkte).replace('.', ',') : '–'));
          res.append(x);
        }
        main.append(res);
      }
      if (p.notiz) main.append(h('span', 'pt-entry-n', p.notiz));
      row.append(main);
      if (S.pending.has(p.id)) { const w = h('span', 'pt-entry-pend'); w.title = 'Noch nicht hochgeladen'; w.append(svg(I.cloud)); row.append(w); }
      else if (owner) { const g = h('span', 'pt-entry-go'); g.append(svg('M9 6l6 6-6 6')); row.append(g); }
      return row;
    };

    /* ---------- Eingabe-Dialog ---------- */
    let dlg = null;
    const field = (label, control, cls) => { const w = h('label', 'pt-field' + (cls ? ' ' + cls : '')); w.append(h('span', 'pt-label', label), control); return w; };

    let entwurfKette = Promise.resolve();
    const openEditor = (play, spielName, entwurf) => {
      if (!isOwner()) return;
      if (dlg) dlg.remove();
      const st = stats();
      const isNew = !play || Boolean(entwurf);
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
      sel.classList.add('pt-sel-hidden'); sel.tabIndex = -1; sel.setAttribute('aria-hidden', 'true');

      /* Spiel-Auswahl: gewähltes Spiel groß, sonst Suche + Cover-Raster (zuletzt gespielte zuerst) */
      const pick = h('div', 'pt-pick');
      const chosen = h('div', 'pt-pick-sel');
      const browse = h('div', 'pt-pick-b');
      const qWrap = h('label', 'pt-pick-q'); qWrap.append(svg(I.search));
      const q = h('input', 'pt-input'); q.type = 'search'; q.id = 'pt-pick-q'; q.placeholder = 'Spiel suchen'; q.autocomplete = 'off'; q.enterKeyHint = 'search';
      q.setAttribute('aria-label', 'Spiel suchen');
      qWrap.append(q);
      const gridBox = h('div', 'pt-pick-list');
      browse.append(qWrap, gridBox);
      pick.append(chosen, browse);
      const recent = [];
      for (const x of st.ps) if (!recent.includes(x.spiel) && groups.some((g) => g.row.spiel === x.spiel)) { recent.push(x.spiel); if (recent.length >= 8) break; }
      const RANK = {'Besitze': 0, 'Unterwegs': 1, 'Will spielen': 2, 'Will kaufen': 3, 'Verkauft': 4};
      const tile = (name) => {
        const b = h('button', 'pt-pick-i'); b.type = 'button';
        b.setAttribute('aria-pressed', String(sel.value === name));
        const cv = h('span', 'pt-tile-c'); cv.append(coverOf(name, 'sm'));
        b.append(cv, h('span', 'pt-tile-t', name));
        b.addEventListener('click', () => { sel.value = name; sel.dispatchEvent(new Event('change')); });
        return b;
      };
      const section = (title, names) => {
        if (!names.length) return;
        gridBox.append(h('p', 'pt-pick-h', title));
        const g = h('div', 'pt-pick-g'); names.forEach((n) => g.append(tile(n))); gridBox.append(g);
      };
      const drawBrowse = () => {
        gridBox.replaceChildren();
        const term = q.value.trim().toLowerCase();
        if (term) {
          const hits = groups.filter((g) => g.row.spiel.toLowerCase().includes(term) || (g.exps || []).some((e) => e.spiel.toLowerCase().includes(term)))
            .sort((a, b) => (RANK[a.row.status] ?? 9) - (RANK[b.row.status] ?? 9) || a.row.spiel.localeCompare(b.row.spiel, 'de')).slice(0, 48).map((g) => g.row.spiel);
          if (hits.length) section(hits.length + (hits.length === 1 ? ' Treffer' : ' Treffer'), hits);
          else gridBox.append(h('p', 'pt-hint pt-pick-none', 'Kein Spiel gefunden.'));
          return;
        }
        section('Zuletzt gespielt', recent);
        const shelf = groups.filter((g) => (g.row.status === 'Besitze' || g.row.status === 'Unterwegs') && !recent.includes(g.row.spiel))
          .sort((a, b) => a.row.spiel.localeCompare(b.row.spiel, 'de')).map((g) => g.row.spiel);
        section(recent.length ? 'Weitere im Regal' : 'Im Regal', shelf);
        gridBox.append(h('p', 'pt-hint pt-pick-none', 'Andere Spiele (Antesten, Wunschliste) über die Suche finden.'));
      };
      let browsing = !p.spiel;
      const drawChosen = () => {
        chosen.replaceChildren();
        if (!sel.value || browsing) { chosen.hidden = true; browse.hidden = false; return; }
        chosen.hidden = false; browse.hidden = true;
        const r = rowOf(sel.value);
        const t = h('span', 'pt-pick-st');
        t.append(h('b', null, sel.value), h('small', null, [r.status === 'Besitze' ? 'im Regal' : r.status, U() ? U().players(r) + ' Pers.' : '', Number(r.dauer) > 0 && U() ? U().fmtDur(r.dauer) : ''].filter(Boolean).join(' · ')));
        const ch = h('button', 'pt-btn is-ghost is-sm', 'Ändern'); ch.type = 'button'; ch.id = 'pt-pick-change';
        ch.addEventListener('click', () => { browsing = true; drawChosen(); drawBrowse(); q.focus(); });
        chosen.append(coverOf(sel.value, 'sm'), t, ch);
      };
      q.addEventListener('input', drawBrowse);
      const expBox = h('div', 'pt-exps');
      const altSpiel = p.spiel, altErw = (p.erweiterungen || []).slice();
      const drawExps = () => {
        expBox.replaceChildren();
        const exps = (expsOf.get(sel.value) || []).slice();
        /* schon eingetragene Erweiterungen behalten, auch wenn sie nicht mehr bei diesem Spiel stehen */
        if (sel.value === altSpiel) altErw.forEach((e) => { if (!exps.some((x2) => x2.spiel === e)) exps.push(rowOf(e)); });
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
            drawPlayers();
          });
          chips.append(b);
        }
        expBox.append(chips);
      };
      sel.addEventListener('change', () => {
        if (p.spiel !== sel.value) p.spieler.forEach((s) => { delete s.block; });
        p.spiel = sel.value;
        const r = rowOf(sel.value);
        dauer.placeholder = Number(r.dauer) > 0 ? 'z. B. ' + r.dauer : 'Minuten';
        if (isNew) { const last = st.ps.find((y) => y.spiel === sel.value); setMode(last && last.koop ? 'koop' : 'vs'); }
        browsing = false; q.value = '';
        drawChosen();
        drawExps();
        drawPlayers();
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
        p.spieler.push({name: n, punkte: '', sieger: false, wertung: ''});
        drawPlayers();
      };
      nameAdd.addEventListener('click', () => { addName(nameIn.value); nameIn.value = ''; nameIn.focus(); });
      nameIn.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addName(nameIn.value); nameIn.value = ''; } });
      const passBtn = h('button', 'pt-btn pt-passbtn'); passBtn.type = 'button'; passBtn.id = 'pt-pass';
      passBtn.append(svg('M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM11 18h2'), document.createTextNode('Reihum eingeben – Handy weitergeben'));
      passBtn.addEventListener('click', () => startPass());
      const passNote = h('p', 'pt-hint pt-passnote'); passNote.hidden = true;
      /* Wertungsblock (wertung.js): rechnet die Punkte je Kategorie zusammen; angefangene Blöcke bleiben verschlüsselt auf dem Gerät */
      const W = window.SpieleregalWertung;
      const blockVorlage = () => (W && mode === 'vs' && p.spieler.length > 1 ? W.vorlage(ctx.wertung, sel.value, p.erweiterungen) : null);
      const wbBtn = h('button', 'pt-btn pt-wbbtn'); wbBtn.type = 'button'; wbBtn.id = 'pt-block'; wbBtn.hidden = true;
      const wbText = document.createTextNode('Wertungsblock öffnen'); wbBtn.append(svg('M5 4h14v16H5zM5 9h14M10 9v11'), wbText);
      const merkeEntwurf = () => {
        if (!isNew) return;
        const e = Object.assign({}, p, {spiel: sel.value, datum: datum.value, dauer: dauer.value, notiz: notiz.value, stand: nowIso()});
        entwurfKette = entwurfKette.then(async () => ctx.DB.put(await sealJson(e), 'entwurf')).catch((x2) => console.warn('Entwurf merken', x2));
      };
      wbBtn.addEventListener('click', () => {
        const v = blockVorlage(); if (!v) return;
        const wer = p.spieler.slice();
        const ov = W.oeffne({vorlage: v, spiel: sel.value, spieler: wer, avatar: (n) => avatar(n, 'is-xs'), zu: () => { ov.remove(); wbBtn.focus(); },
          merken: (B) => { wer.forEach((s, i) => { s.block = B[i]; }); merkeEntwurf(); },
          fertig: (sum, B) => {
            const max = Math.max(...sum), vorn = sum.filter((x2) => x2 === max).length;
            wer.forEach((s, i) => { s.block = B[i]; s.punkte = sum[i]; s.sieger = sum[i] === max; });
            merkeEntwurf(); ov.remove(); drawPlayers();
            passNote.textContent = (vorn > 1 ? 'Gleichstand! ' + (v.gleich || '') + ' Wenn nötig, unten beim Sieg umstellen.' : 'Punkte übernommen, Sieg nach höchster Punktzahl gesetzt.') + ' Jetzt noch die Sterne, dann Speichern.'; passNote.hidden = false;
          }});
        dlg.append(ov); const f = ov.querySelector('.is-sel, .wb-step button'); if (f) f.focus();
      });
      const drawPlayers = () => {
        passBtn.hidden = !p.spieler.length;
        const wv = blockVorlage(); wbBtn.hidden = !wv; wbText.textContent = wv && wv.art === 'stiche' ? 'Rundenblock öffnen' : 'Wertungsblock öffnen';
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
          pts.addEventListener('input', () => { delete s.block; s.punkte = pts.value === '' ? '' : Number(pts.value); });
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
          const rw = h('div', 'pt-rate');
          rw.append(h('span', 'pt-rate-l', 'Wie fand ' + s.name + ' es?'), stars(rateOf(s) || 0, (v) => { s.wertung = v; }, true));
          r.append(rw);
          plist.append(r);
        });
        if (p.spieler.length && mode === 'vs') plist.append(h('p', 'pt-hint', 'Sieg bei allen Gewinnern antippen; keiner markiert = unentschieden. Wer Punkte hat, braucht auch Sterne.'));
      };

      /* Reihum: Handy geht von Person zu Person; jeder gibt verdeckt Punkte + Pflicht-Sterne ein */
      const startPass = () => {
        if (!p.spieler.length) return;
        const order = p.spieler.slice(); const got = new Map(); let i = 0;
        const ov = h('div', 'pt-pass'); ov.setAttribute('role', 'group'); ov.setAttribute('aria-label', 'Reihum eingeben');
        const spielN = () => (sel.value ? sel.value : 'das Spiel');
        const bar = (who) => {
          const top = h('div', 'pt-pass-top');
          const l = h('span', 'pt-pass-who'); if (who) l.append(avatar(who, 'is-xs'), h('b', null, who));
          const x = h('button', 'pt-iconbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Reihum abbrechen'); x.append(svg(I.close));
          x.addEventListener('click', () => { if (!got.size || confirm('Reihum abbrechen? Die Eingaben dieser Runde gehen verloren.')) ov.remove(); });
          top.append(l, h('span', 'pt-pass-step', (i + 1) + ' von ' + order.length), x);
          return top;
        };
        const handoff = () => {
          const s = order[i];
          const mid = h('div', 'pt-pass-mid');
          mid.append(avatar(s.name), h('p', 'pt-pass-k', i ? 'Weitergeben an' : 'Gib das Handy an'), h('h3', 'pt-pass-name', s.name),
            h('p', 'pt-hint', 'Deine Eingabe sieht keiner, bis alle fertig sind.'));
          const go = h('button', 'pt-btn pt-pass-go', 'Ich bin ' + s.name); go.type = 'button'; go.addEventListener('click', entry);
          ov.replaceChildren(bar(''), mid, go);
          go.focus();
        };
        const entry = () => {
          const s = order[i]; let val = 0;
          const body = h('div', 'pt-pass-body');
          let pts = null;
          if (mode === 'vs' && !s.block) {
            pts = h('input', 'pt-input pt-pass-pts'); pts.type = 'number'; pts.inputMode = 'decimal'; pts.step = 'any'; pts.placeholder = 'Punkte';
            pts.setAttribute('aria-label', 'Punkte ' + s.name);
            body.append(field('Deine Punktzahl', pts));
          }
          const need = h('p', 'pt-hint pt-pass-need', 'Pflicht: ohne Sterne geht es nicht weiter.');
          const last = i === order.length - 1;
          const ok = h('button', 'pt-btn pt-pass-go', last ? 'Fertig – Handy zurückgeben' : 'Fertig – weitergeben'); ok.type = 'button'; ok.disabled = true;
          const sf = h('div', 'pt-field');
          sf.append(h('span', 'pt-label', 'Wie hat dir ' + spielN() + ' heute gefallen?'), stars(0, (v) => { val = v || 0; ok.disabled = !val; need.hidden = Boolean(val); }), need);
          body.append(sf);
          ok.addEventListener('click', () => {
            if (!val) return;
            got.set(s.name, {punkte: s.block ? s.punkte : pts && pts.value !== '' && !isNaN(Number(pts.value)) ? Number(pts.value) : '', wertung: val});
            i++; if (i < order.length) handoff(); else finish();
          });
          ov.replaceChildren(bar(s.name), body, ok);
          if (pts) pts.focus();
        };
        const finish = () => {
          for (const s of p.spieler) { const g = got.get(s.name); if (g) { s.punkte = g.punkte; s.wertung = g.wertung; } }
          let note = 'Alle haben eingegeben.';
          if (mode === 'vs' && p.spieler.some((s) => !s.block)) {
            const nums = p.spieler.filter((s) => s.punkte !== '' && s.punkte != null && !isNaN(s.punkte));
            if (nums.length) {
              const mx = Math.max(...nums.map((s) => Number(s.punkte)));
              p.spieler.forEach((s) => { s.sieger = nums.includes(s) && Number(s.punkte) === mx; });
              note += ' Sieg nach höchster Punktzahl gesetzt – gewinnt bei diesem Spiel jemand anders, unten umstellen.';
            }
          }
          ov.remove(); drawPlayers();
          passNote.textContent = note + ' Dann Speichern.'; passNote.hidden = false;
        };
        dlg.append(ov); handoff();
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

      const spielField = h('div', 'pt-field'); spielField.append(h('span', 'pt-label', 'Spiel'), pick, sel);
      /* Angefangener Wertungsblock vom letzten Mal */
      const entwurfBox = h('div', 'pt-entwurf'); entwurfBox.hidden = true;
      if (isNew && !entwurf) (async () => {
        await entwurfKette;
        const raw = await ctx.DB.get('entwurf'); if (!raw) return;
        let e; try { e = await openJson(raw); } catch (x2) { await ctx.DB.del('entwurf'); return; }
        const j = h('button', 'pt-btn is-sm', 'Fortsetzen'), n = h('button', 'pt-btn is-ghost is-sm', 'Verwerfen'); j.type = n.type = 'button'; j.id = 'pt-entwurf-weiter';
        entwurfBox.append(h('span', null, 'Angefangener Wertungsblock: ' + e.spiel + ', ' + shortDate(e.datum)), j, n); entwurfBox.hidden = false;
        j.addEventListener('click', () => openEditor(e, null, true));
        n.addEventListener('click', async () => { await ctx.DB.del('entwurf'); entwurfBox.hidden = true; });
      })();
      form.append(top, entwurfBox, spielField, expBox, row2,
        (() => { const w = h('div', 'pt-field'); w.append(h('span', 'pt-label', 'Art'), seg, koopBox); return w; })(),
        (() => { const w = h('div', 'pt-field'); w.append(h('span', 'pt-label', 'Mitspieler'), known, addRow, plist, wbBtn, passBtn, passNote); return w; })(),
        field('Notiz', notiz), msg, foot);
      dlg.append(form);
      document.body.append(dlg);
      setMode(mode); drawExps(); drawChosen(); if (browsing) drawBrowse();

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (nameIn.value.trim()) { addName(nameIn.value); nameIn.value = ''; }
        const fail = (t, elx) => { msg.hidden = false; msg.textContent = t; if (elx) elx.focus(); };
        if (!sel.value) { browsing = true; drawChosen(); drawBrowse(); return fail('Bitte wähle ein Spiel.', q); }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(datum.value)) return fail('Bitte gib ein Datum an.', datum);
        if (mode === 'koop' && !p.koop) return fail('Gewonnen oder verloren?', bWin);
        const noStars = p.spieler.find((s) => s.punkte !== '' && s.punkte != null && !isNaN(s.punkte) && rateOf(s) === null);
        if (noStars) return fail(noStars.name + ' hat Punkte, aber noch keine Sterne. Ohne Bewertung werden die Punkte nicht angenommen.');
        const rec = {
          id: p.id, spiel: sel.value, datum: datum.value, erstellt: p.erstellt || nowIso(),
          erweiterungen: p.erweiterungen || [],
          spieler: p.spieler.map((s) => Object.assign({name: s.name, punkte: s.punkte === '' || s.punkte == null || isNaN(s.punkte) ? '' : Number(s.punkte), sieger: mode === 'vs' && Boolean(s.sieger), wertung: rateOf(s) === null ? '' : Math.round(Number(s.wertung))}, s.block && Object.keys(s.block).length ? {block: s.block} : {})),
          koop: mode === 'koop' ? p.koop : null,
          dauer: Number(dauer.value) > 0 ? Math.round(Number(dauer.value)) : '',
          notiz: notiz.value.trim()
        };
        /* nur den eigenen Entwurf wegräumen, nicht den angefangenen Block einer anderen Partie */
        if (isNew) entwurfKette = entwurfKette.then(async () => { const raw = await ctx.DB.get('entwurf'); if (raw && (await openJson(raw)).id === p.id) await ctx.DB.del('entwurf'); }).catch(() => {});
        dlg.close();
        await upsert(rec);
      });
      const me = dlg;
      me.addEventListener('close', () => setTimeout(() => { me.remove(); if (dlg === me) dlg = null; }, 0));
      me.showModal();
      if (!sel.value && !matchMedia('(pointer: coarse)').matches) q.focus();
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
      const out = [['Datum', 'Spiel', 'Erweiterungen', 'Art', 'Koop-Ergebnis', 'Spieler', 'Punkte', 'Sieger', 'Bewertung (0–10)', 'Dauer (Min)', 'Notiz', 'Partie-ID']];
      for (const p of list) {
        const base = [p.datum, p.spiel, (p.erweiterungen || []).join(', '), p.koop ? 'Koop' : 'Gegeneinander', p.koop || ''];
        const tail = [n(p.dauer), p.notiz || '', p.id];
        const sp = p.spieler && p.spieler.length ? p.spieler : [null];
        for (const s of sp) out.push([...base, s ? s.name : '', s ? n(s.punkte) : '', s && s.sieger ? 'ja' : '', s ? n(s.wertung) : '', ...tail]);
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
    /* ---------- Jahresrückblick (jahr.js): neuestes Jahr mit mindestens 5 Partien ---------- */
    const jahrVon = () => {
      let an = ctx.rueckblick; try { an = an || localStorage.getItem('spieleregal-rueckblick') === '1'; } catch (e) { /* egal */ }
      if (!an || typeof window.SpieleregalJahr !== 'function') return null; /* freischalten: "rueckblick": true in daten\partien-nachtrag.json */
      const n = new Map(); for (const p of plays()) { const j = String(p.datum).slice(0, 4); n.set(j, (n.get(j) || 0) + 1); }
      return Array.from(n).filter((x) => x[1] >= 5).map((x) => Number(x[0])).sort((a, b) => b - a)[0] || null;
    };
    const openJahr = (jahr) => {
      const bild = {}; (ctx.allRows || ctx.rows).forEach((r) => { if (r.cover) bild[r.spiel] = r.cover; });
      const partien = plays().filter((p) => String(p.datum).startsWith(String(jahr))).reverse().map((p) => ({spiel: p.spiel, datum: p.datum, dauer: Number(p.dauer) || 0,
        wer: (p.spieler || []).map((s) => ({n: s.name, s: Boolean(s.sieger), p: s.punkte === '' || s.punkte == null || isNaN(s.punkte) ? '' : Number(s.punkte)}))}));
      const d = h('dialog', 'pt-jahr'), wirt = h('div'); d.setAttribute('aria-label', 'Jahresrückblick ' + jahr);
      d.append(wirt); document.body.append(d);
      const weg = window.SpieleregalJahr(wirt, {jahr, stand: today(), ich: ctx.ich, partien, bild, zu: () => d.close(),
        regal: ctx.rows.filter((r) => r.status === 'Besitze' && r.art === 'Spiel').map((r) => r.spiel)});
      d.addEventListener('close', () => { weg(); d.remove(); });
      d.showModal();
    };

    const openReport = (autoPrint) => {
      if (typeof window.SpieleregalBericht !== 'function') return;
      if (report) report.close();
      fab.hidden = true;
      report = window.SpieleregalBericht({rows: ctx.rows, plays: plays(), preise: (isOwner() || window.srBerichtGeld) ? (ctx.preise || null) : null, autoPrint, onClose: () => { report = null; refresh(); }});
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
      window.dispatchEvent(new Event('sr-refresh'));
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

    return {inject, wrap, ready, pendingCount, eintragen: (name) => openEditor(null, name), isOwner, remote: () => ({token: S.token, settings: S.settings}), playsList: () => plays(), ratingsOf: (spiel) => { const g = stats().gameRate.get(spiel); return g ? {avg: g.sum / g.n, n: g.n, by: Array.from(g.by.entries()).map(([name, b]) => ({name, avg: b.sum / b.n, n: b.n})).sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name, 'de'))} : null; }, refresh: () => refresh()};
  };
})();

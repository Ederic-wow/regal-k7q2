/* Spieleregal: Regalwert (Neupreise heute vs. bezahlt). Daten kommen ausschließlich aus der verschlüsselten data.enc
   (payload.preise = {neu: [...], kauf: {...}}). Pakete werden nie auf Spiele aufgeteilt, USD wird nie umgerechnet. */
(() => {
  'use strict';

  const NL = /^AKTUELL NICHT LIEFERBAR/i;
  const OWN = new Set(['Besitze']), WAY = new Set(['Unterwegs']);

  /* Reine Berechnung, auch für den PDF-Bericht */
  const calc = (rows, preise, opts) => {
    const o = Object.assign({inclNL: false}, opts || {});
    const neuList = (preise && Array.isArray(preise.neu)) ? preise.neu : [];
    const kauf = (preise && preise.kauf && typeof preise.kauf === 'object') ? preise.kauf : {};
    const einzeln = kauf.einzeln && typeof kauf.einzeln === 'object' ? kauf.einzeln : {};
    const pakete = Array.isArray(kauf.pakete) ? kauf.pakete : [];
    const rowOf = new Map(rows.map((r) => [r.spiel, r]));
    const neuOf = new Map(neuList.filter((n) => n && n.spiel).map((n) => [n.spiel, n]));
    const paketOf = new Map();
    for (const p of pakete) for (const s of p.spiele || []) if (!paketOf.has(s)) paketOf.set(s, p);
    const isNL = (n) => Boolean(n && n.preis_eur != null && NL.test(String(n.hinweis || '')));
    const priceOf = (name) => { const n = neuOf.get(name); if (!n || n.preis_eur == null || !(Number(n.preis_eur) > 0)) return null; if (isNL(n) && !o.inclNL) return null; return Number(n.preis_eur); };
    const status = (name) => (rowOf.get(name) || {}).status || '';
    const relevant = rows.filter((r) => OWN.has(r.status) || WAY.has(r.status));

    /* Kaufeinheiten: jedes Paket als Ganzes, jede Einzelangabe, die nicht schon in einem Paket steckt */
    const units = [];
    for (const p of pakete) {
      const members = (p.spiele || []).slice();
      const way = members.length > 0 && members.every((s) => WAY.has(status(s)));
      /* Alle Spiele des Pakets abgegeben (verkauft, verschenkt …): zählt nicht mehr zum Regalwert */
      const gone = members.length > 0 && members.every((s) => !OWN.has(status(s)) && !WAY.has(status(s)));
      units.push({kind: 'paket', id: p.id, name: p.name, members, betrag: Number(p.betrag) || 0, cur: String(p.waehrung || 'EUR').toUpperCase(), ca: Boolean(p.ca), hinweis: p.hinweis || '', group: gone ? 'ab' : way ? 'weg' : 'regal'});
    }
    for (const [name, e] of Object.entries(einzeln)) {
      if (!e || paketOf.has(name)) continue;
      units.push({kind: 'einzeln', name, members: [name], betrag: Number(e.betrag) || 0, cur: String(e.waehrung || 'EUR').toUpperCase(), ca: Boolean(e.ca), hinweis: e.hinweis || '', group: WAY.has(status(name)) ? 'weg' : OWN.has(status(name)) ? 'regal' : 'ab'});
    }
    const sumPaid = (g) => {
      const s = {EUR: 0, USD: 0, other: {}, ca: false};
      for (const u of units.filter((x) => x.group === g)) {
        if (u.ca) s.ca = true;
        if (u.cur === 'EUR') s.EUR += u.betrag; else if (u.cur === 'USD') s.USD += u.betrag; else s.other[u.cur] = (s.other[u.cur] || 0) + u.betrag;
      }
      return s;
    };
    for (const u of units) {
      const ps = u.members.map(priceOf);
      u.neu = ps.reduce((a, b) => a + (b || 0), 0);
      u.priced = ps.filter((x) => x != null).length;
      u.partial = u.priced > 0 && u.priced < u.members.length;
      u.diff = u.cur === 'EUR' && u.priced ? u.neu - u.betrag : null;
    }

    const own = relevant.filter((r) => OWN.has(r.status));
    const way = relevant.filter((r) => WAY.has(r.status));
    const neuSum = (list) => list.reduce((a, r) => a + (priceOf(r.spiel) || 0), 0);
    const nlRows = own.filter((r) => isNL(neuOf.get(r.spiel)));
    const cmp = units.filter((u) => u.group === 'regal' && u.cur === 'EUR' && u.priced);
    const noNeu = own.filter((r) => priceOf(r.spiel) == null).map((r) => {
      const n = neuOf.get(r.spiel);
      const why = !n ? 'noch nicht recherchiert' : isNL(n) ? 'aktuell nicht lieferbar' : (n.status || 'kein Preis');
      return {row: r, n, why};
    });
    const kaufOf = (name) => {
      const p = paketOf.get(name);
      const e = einzeln[name];
      return {paket: p ? units.find((u) => u.kind === 'paket' && u.id === p.id) : null,
        einzeln: e ? {betrag: Number(e.betrag) || 0, cur: String(e.waehrung || 'EUR').toUpperCase(), hinweis: e.hinweis || '', rechnung: e.rechnung || '', ca: Boolean(e.ca)} : null};
    };
    const missing = relevant.filter((r) => { const k = kaufOf(r.spiel); return !k.paket && !k.einzeln; });
    const top = own.filter((r) => priceOf(r.spiel) != null).sort((a, b) => priceOf(b.spiel) - priceOf(a.spiel)).slice(0, 5)
      .map((r) => ({row: r, n: neuOf.get(r.spiel), preis: priceOf(r.spiel)}));
    const deals = units.filter((u) => u.diff != null && u.diff > 0 && u.group === 'regal').sort((a, b) => b.diff - a.diff).slice(0, 5);
    const stand = neuList.map((n) => n.gesehen_am).filter(Boolean).sort().pop() || '';
    return {
      have: neuList.length > 0 || units.length > 0,
      inclNL: o.inclNL,
      own, way, units, kaufOf, neuOf, priceOf, isNL, paketOf,
      regal: {neu: neuSum(own), nPriced: own.filter((r) => priceOf(r.spiel) != null).length, n: own.length, paid: sumPaid('regal'),
        nl: {n: nlRows.length, sum: nlRows.reduce((a, r) => a + Number(neuOf.get(r.spiel).preis_eur || 0), 0)},
        cmp: {neu: cmp.reduce((a, u) => a + u.neu, 0), paid: cmp.reduce((a, u) => a + u.betrag, 0), n: cmp.length}},
      weg: {n: way.length, neu: neuSum(way), paid: sumPaid('weg')},
      ab: {n: rows.filter((r) => r.status === 'Verkauft').length, paid: sumPaid('ab')},
      noNeu, missing, top, deals, stand, kaufStand: kauf.stand || '',
      ausgenommen: Array.isArray(kauf.nicht_im_regalwert) ? kauf.nicht_im_regalwert : []
    };
  };

  const eur = (v, ca) => {
    const r = Math.round(Number(v) * 100) / 100;
    return (ca ? 'ca. ' : '') + r.toLocaleString('de-DE', {minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2}) + ' €';
  };
  const money = (v, cur, ca) => (cur === 'EUR' ? eur(v, ca) : (ca ? 'ca. ' : '') + Number(v).toLocaleString('de-DE', {maximumFractionDigits: 2}) + ' ' + cur);
  const dShort = (iso) => { const d = new Date(String(iso) + 'T12:00:00'); return isNaN(d) ? String(iso || '') : d.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'}); };
  window.SpieleregalWertCalc = calc;
  window.SpieleregalWertFmt = {eur, money, dShort};

  window.SpieleregalWert = (ctx) => {
    const S = {inclNL: false, showNo: false, showMiss: false};
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const U = () => window.BGU;
    const rowOf = (name) => ctx.rows.find((r) => r.spiel === name) || {spiel: name, status: ''};
    const cover = (name) => (U() && U().cover ? U().cover(rowOf(name), 'sm') : h('span', 'bg-cover is-sm'));
    const owner = () => Boolean(ctx.isOwner && ctx.isOwner());
    const C = () => calc(ctx.rows, ctx.preise, {inclNL: S.inclNL});

    /* Quelle zu einem Preis (antippen) */
    const openSource = (n, name) => {
      const d = h('dialog', 'pt-dlg rv-src'); d.setAttribute('aria-labelledby', 'rv-src-t');
      const f = h('div', 'pt-form');
      const top = h('div', 'pt-dlg-head');
      const t = h('h2', 'pt-dlg-t', name); t.id = 'rv-src-t';
      const x = h('button', 'pt-iconbtn rv-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.addEventListener('click', () => d.close());
      top.append(t, x);
      const dl = h('dl', 'rv-dl');
      const add = (k, v) => { if (v == null || v === '') return; dl.append(h('dt', null, k), h('dd', null, v)); };
      add('Neupreis', n.preis_eur != null ? eur(Number(n.preis_eur)) : '–');
      add('Status', n.status || '');
      add('Shop', n.shop || '');
      add('Gesehen am', n.gesehen_am ? dShort(n.gesehen_am) : '');
      add('Hinweis', n.hinweis || '');
      f.append(top, dl);
      if (n.quelle_url && /^https:\/\//i.test(n.quelle_url)) {
        const a = h('a', 'pt-btn is-ghost rv-link', 'Zur Quelle ↗'); a.href = n.quelle_url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        f.append(a);
      }
      d.append(f);
      d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
      d.addEventListener('click', (ev) => { if (ev.target === d) d.close(); });
      document.body.append(d);
      d.showModal();
    };
    const priceBtn = (c, name, text, cls) => {
      const n = c.neuOf.get(name);
      if (!n) return h('span', cls, text);
      const b = h('button', 'rv-price ' + (cls || ''), text); b.type = 'button';
      b.title = 'Quelle anzeigen'; b.setAttribute('aria-label', name + ': ' + text + ', Quelle anzeigen');
      b.addEventListener('click', (ev) => { ev.stopPropagation(); openSource(n, name); });
      return b;
    };

    /* ---------- Eigener Reiter "Geld" neben der Statistik (nur Besitzer, d. h. Gerät mit Token) ---------- */
    const syncTab = () => {
      const on = owner();
      document.body.classList.toggle('sr-geld', on);
      const tab = document.getElementById('tab-geld');
      if (!tab) return;
      tab.hidden = !on;
      if (!on && tab.getAttribute('aria-selected') === 'true') { const r = document.getElementById('tab-regal'); if (r) r.click(); }
    };
    const inject = (frag) => {
      const stat = frag.querySelector('#statistik');
      if (!stat) return;
      const statTab = frag.querySelector('#tab-statistik');
      if (statTab) {
        const b = h('button', 'bg-tab'); Object.assign(b, {type: 'button', id: 'tab-geld', tabIndex: -1});
        b.dataset.tab = 'geld';
        b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'geld'); b.setAttribute('aria-selected', 'false');
        const NS = 'http://www.w3.org/2000/svg';
        const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'bg-i'); s.setAttribute('aria-hidden', 'true');
        const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M12 3v18M16.5 7.5C16 6 14.300 5.300 12 5.300c-2.600 0-4.500 1.200-4.500 3.200 0 4.500 9.300 2.300 9.300 7 0 2-2 3.200-4.800 3.200-2.600 0-4.400-.9-5-2.700');
        s.append(p);
        b.append(s, h('span', 'bg-tab-t', 'Geld'));
        b.hidden = true;
        statTab.after(b);
      }
      const pane = h('section', 'bg-pane'); pane.id = 'geld'; pane.hidden = true;
      pane.setAttribute('role', 'tabpanel'); pane.setAttribute('aria-labelledby', 'tab-geld');
      stat.after(pane);
      const box = h('section', 'rv'); box.id = 'regalwert';
      box.setAttribute('aria-labelledby', 'rv-title');
      const inner = h('div', 'rv-in'); inner.dataset.draw = 'regalwert';
      box.append(inner);
      pane.append(box);
    };

    const det = (title, open, onToggle, items, id) => {
      const d = h('details', 'rv-det'); d.open = open; if (id) d.id = id;
      d.append(h('summary', null, title));
      d.addEventListener('toggle', () => onToggle(d.open));
      const ul = h('ul', 'rv-why');
      items.forEach((x) => ul.append(x));
      d.append(ul);
      return d;
    };

    const draw = (el) => {
      el.replaceChildren();
      if (!owner()) return; /* ohne Token gar nicht erst aufbauen */
      const c = C();
      const box = el.closest('.rv');
      if (!c.have) { if (box) box.hidden = true; return; }
      if (box) box.hidden = false;
      const head = h('div', 'rv-head');
      const hl = h('div', 'pt-box-h');
      const tt = h('h3', 'pt-box-t', 'Regalwert'); tt.id = 'rv-title';
      hl.append(tt, h('p', 'pt-box-s', 'Was die eigenen Spiele heute neu kosten würden, und was sie gekostet haben.'));
      head.append(hl);
      if (c.regal.nl.n) {
        const tg = h('label', 'rv-toggle');
        const cb = h('input'); cb.type = 'checkbox'; cb.id = 'rv-incl'; cb.checked = S.inclNL;
        cb.addEventListener('change', () => { S.inclNL = cb.checked; window.dash.draw('regalwert'); });
        tg.append(cb, h('span', null, 'inkl. aktuell nicht lieferbare (' + c.regal.nl.n + ')'));
        head.append(tg);
      }
      el.append(head);

      /* Kennzahlen */
      const k = h('div', 'rv-kpis');
      const kpi = (v, l, sub, color) => { const d = h('div', 'pt-kpi rv-kpi'); d.style.setProperty('--k', color); d.append(h('b', null, v), h('span', null, l)); if (sub) d.append(h('small', null, sub)); return d; };
      const paid = c.regal.paid;
      const extra = [paid.USD ? '+ ' + money(paid.USD, 'USD') + ' (nicht umgerechnet)' : '', ...Object.entries(paid.other).map(([cur, v]) => '+ ' + money(v, cur))].filter(Boolean).join(' · ');
      const saved = c.regal.cmp.neu - c.regal.cmp.paid;
      k.append(
        kpi(eur(c.regal.neu), 'Neupreis heute', c.regal.nPriced + ' von ' + c.regal.n + ' Titeln mit Preis', 'var(--bg-c-own, #2f6fd6)'),
        kpi(eur(paid.EUR), paid.ca ? 'bezahlt (teils ca.)' : 'bezahlt', extra || 'alles in Euro', 'var(--bg-c-buy, #e8743b)'),
        kpi(c.regal.cmp.n ? (saved >= 0 ? eur(saved) : '−' + eur(-saved)) : '–', saved >= 0 ? 'gespart' : 'mehr bezahlt',
          c.regal.cmp.n ? 'Käufe mit beiden Preisen: neu ' + eur(c.regal.cmp.neu) + ', bezahlt ' + eur(c.regal.cmp.paid) : 'noch kein Vergleich möglich', 'var(--bg-c-try, #11a58a)'));
      el.append(k);
      if (!S.inclNL && c.regal.nl.n) el.append(h('p', 'pt-box-s rv-note', c.regal.nl.n + ' Titel listet der Shop mit Preis (zusammen ' + eur(c.regal.nl.sum) + '), sie sind aber gerade nicht lieferbar und deshalb nicht mitgezählt.'));

      const grid = h('div', 'rv-grid');
      /* Wertvollste */
      const tv = h('div', 'rv-col');
      tv.append(h('h4', 'rv-h', 'Die wertvollsten'));
      const tl = h('ol', 'rv-list');
      for (const t of c.top) {
        const li = h('li', 'rv-item');
        const tx = h('span', 'rv-item-t');
        tx.append(h('b', null, t.row.spiel), h('small', null, [t.n.shop, t.n.gesehen_am ? dShort(t.n.gesehen_am) : ''].filter(Boolean).join(' · ')));
        li.append(cover(t.row.spiel), tx, priceBtn(c, t.row.spiel, eur(t.preis), 'is-big'));
        tl.append(li);
      }
      if (!c.top.length) tl.append(h('li', 'pt-box-s', 'Noch keine Neupreise.'));
      tv.append(tl);
      /* Schnäppchen */
      const dv = h('div', 'rv-col');
      dv.append(h('h4', 'rv-h', 'Beste Schnäppchen'));
      const dlst = h('ol', 'rv-list');
      for (const u of c.deals) {
        const li = h('li', 'rv-item');
        const cv = h('span', 'rv-stack');
        u.members.slice(0, 3).forEach((m) => cv.append(cover(m)));
        const tx = h('span', 'rv-item-t');
        tx.append(h('b', null, u.name), h('small', null, 'bezahlt ' + money(u.betrag, u.cur, u.ca) + ' · neu ' + eur(u.neu) + (u.partial ? ' (' + u.priced + ' von ' + u.members.length + ' mit Neupreis)' : '')));
        li.append(cv, tx, h('span', 'rv-save', '−' + eur(u.diff)));
        dlst.append(li);
      }
      if (!c.deals.length) dlst.append(h('li', 'pt-box-s', 'Noch keine Käufe mit Kauf- und Neupreis.'));
      dv.append(dlst);
      grid.append(tv, dv);
      el.append(grid);

      /* Unterwegs / Pledges */
      if (c.weg.n) {
        const w = h('div', 'rv-way');
        const p = c.weg.paid;
        const tx = h('span');
        tx.append(h('b', null, 'Noch unterwegs / Pledges: ' + c.weg.n + ' Titel'),
          h('small', null, 'bezahlt ' + eur(p.EUR, p.ca) + (p.USD ? ' + ' + money(p.USD, 'USD') : '') + (c.weg.neu ? ' · Neupreis bekannt: ' + eur(c.weg.neu) : '') + ' · zählt erst zum Regalwert, wenn es da ist'));
        w.append(tx);
        el.append(w);
      }

      /* Ohne Neupreis */
      if (c.noNeu.length) {
        el.append(det('Ohne Neupreis: ' + c.noNeu.length + ' Titel', S.showNo, (v) => { S.showNo = v; }, c.noNeu.map((x) => {
          const li = h('li');
          li.append(h('b', null, x.row.spiel), h('span', null, x.why));
          if (x.n) { const b = h('button', 'rv-price is-small', 'Details'); b.type = 'button'; b.addEventListener('click', () => openSource(x.n, x.row.spiel)); li.append(b); }
          return li;
        }), 'rv-ohne'));
      }
      /* Kaufpreis fehlt (nur Besitzer) */
      if (owner() && c.missing.length) {
        el.append(det('Kaufpreis fehlt: ' + c.missing.length + ' Titel', S.showMiss, (v) => { S.showMiss = v; }, c.missing.map((r) => {
          const li = h('li');
          li.append(h('span', 'rv-miss', '€?'), h('b', null, r.spiel), h('span', null, r.status === 'Unterwegs' ? 'unterwegs' : (r.art === 'Erweiterung' ? 'Erweiterung' : 'im Regal')));
          return li;
        }), 'rv-fehlt'));
      }
      /* Abgegebene Spiele: nur der Besitzer sieht den Hinweis; Freunde sehen keine Namen abgegebener Spiele */
      const goneNames = (ctx.goneNames && ctx.goneNames()) || [];
      if (owner() && goneNames.length) el.append(h('p', 'pt-box-s rv-note rv-gone', goneNames.length + (goneNames.length === 1 ? ' abgegebenes Spiel zählt' : ' abgegebene Spiele zählen') + ' nicht mit (weder Neupreis noch bezahlt). Liste unter Abgänge.'));
      if (!owner()) c.ausgenommen = c.ausgenommen.filter((x) => !goneNames.some((n) => String(x).startsWith(n)));
      const foot = h('p', 'rv-foot');
      foot.textContent ='Neupreise: Shops laut Recherche, Stand ' + (c.stand ? dShort(c.stand) : '–') + '; günstigstes Angebot ohne Versand, Preis antippen zeigt die Quelle.' +
        (c.kaufStand ? ' Kaufpreise: eigene Angaben, Stand ' + dShort(c.kaufStand) + '; Pakete zählen als ein Kauf, USD wird nicht umgerechnet.' : '') +
        (c.ausgenommen.length ? ' Nicht mitgezählt: ' + c.ausgenommen.join(', ') + '.' : '');
      el.append(foot);
    };

    /* ---------- Spielkarten: bezahlter Preis / Paket, Marker "€?" (nur Besitzer) ---------- */
    const decorate = (root) => {
      const isOwner = owner();
      const c = isOwner ? C() : null;
      (root || document).querySelectorAll('.bg-gcard').forEach((card) => {
        const body = card.querySelector('.bg-gcard-body') || card;
        let line = body.querySelector(':scope > .rv-card');
        const name = card.dataset.spiel;
        const r = rowOf(name);
        if (!isOwner || !name || !(OWN.has(r.status) || WAY.has(r.status))) { if (line) line.remove(); return; }
        if (!line) line = h('div', 'rv-card');
        const pt = body.querySelector(':scope > .pt-card');
        if (pt) body.insertBefore(line, pt); else body.append(line);
        line.replaceChildren();
        const a = h('span', 'rv-card-a'); line.append(a);
        const k = c.kaufOf(name);
        if (k.paket) {
          const u = k.paket;
          a.append(h('span', 'rv-card-k', 'im Paket: '), h('span', 'rv-card-v', u.name + ', ' + money(u.betrag, u.cur, u.ca)));
          if (k.einzeln) a.append(h('span', 'rv-card-k', '(Anteil ' + money(k.einzeln.betrag, k.einzeln.cur, k.einzeln.ca) + ')'));
        } else if (k.einzeln) {
          a.append(h('span', 'rv-card-k', 'bezahlt '), h('span', 'rv-card-v', money(k.einzeln.betrag, k.einzeln.cur, k.einzeln.ca)));
          if (k.einzeln.rechnung) a.append(h('span', 'rv-card-k', ' (' + k.einzeln.rechnung + ')'));
        } else {
          const m = h('span', 'rv-miss', '€?'); m.title = 'Kaufpreis fehlt noch';
          a.append(m, h('span', 'rv-card-k', 'Kaufpreis fehlt'));
        }
        const np = c.priceOf(name);
        const nn = c.neuOf.get(name);
        if (np != null) line.append(priceBtn(c, name, 'neu ' + eur(np), 'is-small'));
        else if (nn && c.isNL(nn)) line.append(priceBtn(c, name, 'neu ' + eur(Number(nn.preis_eur)) + ', nicht lieferbar', 'is-small is-muted'));
      });
    };

    const wrap = {'regal-karten': (orig) => (el) => { orig(el); decorate(el); }};
    const ready = () => {
      window.dash.draw('regalwert', draw);
      syncTab();
      window.addEventListener('sr-refresh', () => { syncTab(); decorate(); window.dash.draw('regalwert'); });
      decorate();
    };
    return {inject, wrap, ready};
  };
})();

/* Spieleregal: Detailansicht beim Antippen einer Spielkarte und Spickzettel in der App (offline, aus data.enc).
   Kacheln heben sich vom Hintergrund ab: Spiele mit Spickzettel bekommen den Farbverlauf ihres Zettels
   (aus dessen --decor-light/--decor-dark), alle anderen eine neutrale, leicht abgesetzte Fläche.
   "+ Partie" und "Aussortieren" nutzen die vorhandenen Knöpfe der Module partien.js und abgaenge.js. */
(() => {
  'use strict';
  /* Direktlink schon beim Laden merken: das Dashboard setzt beim Start eigene Anker in die Adresse */
  let startLink = /^#spiel=/.test(location.hash) ? location.hash : '';

  window.SpieleregalDetail = (ctx) => {
    const NS = 'http://www.w3.org/2000/svg';
    const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const icon = (paths) => {
      const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true');
      for (const d of paths) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
      return s;
    };
    const ZETTEL = ['M4 1.5h5.5L12.5 4.5V14.5H4z', 'M6 7h4.5M6 9.5h4.5M6 12h3'];
    const LUPE = ['M7 2.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0-9', 'M10.4 10.4L14 14'];
    const rows = ctx.rows || [];
    const rowOf = (name) => rows.find((r) => r.spiel === name) || (ctx.allRows || []).find((r) => r.spiel === name) || null;
    const isOwner = () => Boolean(ctx.isOwner && ctx.isOwner());
    /* Direktlink: …/#spiel=<kurzname>, Kurzname aus dem Spielnamen (klein, ohne Umlaute/Sonderzeichen) */
    const slug = (s) => String(s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const linkOf = (name) => location.origin + location.pathname + '#spiel=' + slug(name);

    /* ---------- Spickzettel aus data.enc ---------- */
    const sz = ctx.sheets && Array.isArray(ctx.sheets.zettel) ? ctx.sheets : null;
    const sheetOf = new Map();
    if (sz) {
      for (const z of sz.zettel) {
        const v = (re) => { const m = String(z.html || '').match(re); return m ? m[1].trim() : ''; };
        const info = {datei: z.datei, html: String(z.html || ''), joker: Array.isArray(z.joker) && z.joker.length ? z.joker : null,
          dDark: v(/--decor-dark:([^;]*);/) || v(/--page-dark:([^;]*);/), dLight: v(/--decor-light:([^;]*);/) || v(/--page-light:([^;]*);/)};
        for (const s of z.spiele || []) sheetOf.set(s, info);
      }
    }
    const isDark = () => {
      const t = document.documentElement.dataset.theme;
      return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    };
    const tileBg = (el, info) => {
      if (info && info.dDark) el.style.setProperty('--sr-sz-d', info.dDark); else el.style.removeProperty('--sr-sz-d');
      if (info && info.dLight) el.style.setProperty('--sr-sz-l', info.dLight); else el.style.removeProperty('--sr-sz-l');
    };

    /* ---------- Kacheln ---------- */
    const decorate = (root) => {
      (root || document).querySelectorAll('#regal .bg-gcard').forEach((card) => {
        const name = card.dataset.spiel;
        if (!name) return;
        const info = sheetOf.get(name) || null;
        card.classList.add('sr-lift');
        card.classList.toggle('sr-has-sz', Boolean(info));
        tileBg(card, info);
        const title = card.querySelector('.bg-gcard-title');
        if (title && info && !title.querySelector('.sr-sz-badge')) {
          const b = h('span', 'sr-sz-badge'); b.title = 'Guide vorhanden'; b.append(icon(ZETTEL));
          title.append(' ', b);
        }
        if (!card.dataset.srDet) {
          card.dataset.srDet = '1';
          card.tabIndex = 0;
          card.setAttribute('role', 'button');
          card.setAttribute('aria-label', 'Details: ' + name);
          card.addEventListener('click', (ev) => { if (ev.target.closest('button, a, input, select, textarea, label')) return; open(card.dataset.spiel, card); });
          card.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === card) { ev.preventDefault(); open(card.dataset.spiel, card); } });
        }
      });
    };

    /* ---------- Ebenen (Detail, Spickzettel) mit Zurück-Taste ---------- */
    const layers = [];
    const pushLayer = (el, onClose) => {
      document.body.append(el);
      document.documentElement.classList.add('sr-det-open');
      layers.push({el, onClose});
      history.pushState({srLayer: layers.length}, '');
      requestAnimationFrame(() => el.classList.add('is-in'));
    };
    const popLayer = () => {
      const l = layers.pop();
      if (!l) return;
      l.el.remove();
      if (l.onClose) l.onClose();
      if (!layers.length) document.documentElement.classList.remove('sr-det-open');
    };
    window.addEventListener('popstate', () => { if (layers.length) popLayer(); });
    const back = () => { if (layers.length) history.back(); };
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && layers.length && !document.querySelector('dialog[open]')) back(); });

    /* ---------- Hilfen ---------- */
    const num = (x, d) => (x == null || x === '' || isNaN(Number(x)) ? '' : Number(x).toLocaleString('de-DE', {minimumFractionDigits: d, maximumFractionDigits: d}));
    const money = (b, cur) => (b == null || b === '' ? '' : Number(b).toLocaleString('de-DE', {style: 'currency', currency: String(cur || 'EUR').toUpperCase()}));
    const fmtDate = (s) => { const d = new Date(String(s) + 'T00:00:00'); return isNaN(d) ? String(s || '') : d.toLocaleDateString('de-DE', {day: 'numeric', month: 'short', year: 'numeric'}); };
    /* BGG-Votum zur Spielerzahl; empfohlen enthält auch die besten, die stehen schon vorn */
    const votum = (r) => {
      const l = (v) => String(v || '').split(/[^0-9]+/).filter(Boolean), b = l(r.beste), g = l(r.empfohlen).filter((n) => !b.includes(n));
      return [b.length ? 'am besten zu ' + b.join(', ') : '', g.length ? (b.length ? 'auch gut zu ' : 'gut zu ') + g.join(', ') : ''].filter(Boolean).join(' · ');
    };
    const fact = (label, value, small) => { const d = h('div'); d.append(h('b', null, label), h('span', null, value)); if (small) d.append(h('small', null, small)); return d; };
    const row = (k, v) => { const d = h('div', 'sr-det-row'); d.append(h('span', null, k), h('b', null, v)); return d; };
    const neuOf = (name) => ((ctx.preise && Array.isArray(ctx.preise.neu)) ? ctx.preise.neu.find((n) => n.spiel === name) : null) || null;
    const kaufOf = (name) => {
      const k = (ctx.preise && ctx.preise.kauf) || {};
      const e = k.einzeln && k.einzeln[name];
      if (e) return money(e.betrag, e.waehrung) + (e.hinweis ? ' · ' + e.hinweis : '');
      const p = (k.pakete || []).find((x) => Array.isArray(x.spiele) && x.spiele.includes(name));
      if (p) { const andere = p.spiele.filter((s) => s !== name); return 'im Paket' + (andere.length ? ' mit ' + andere.join(', ') : '') + (p.betrag != null ? ' · ' + money(p.betrag, p.waehrung) : ''); }
      return '';
    };

    /* ---------- Detailansicht ---------- */
    let current = null; /* {name, card, el} */
    const render = () => {
      if (!current) return;
      const {name, el} = current;
      const card = document.querySelector('#regal .bg-gcard[data-spiel="' + CSS.escape(name) + '"]') || current.card;
      current.card = card;
      const r = rowOf(name) || {spiel: name};
      const info = sheetOf.get(name) || null;
      tileBg(el, info);
      el.classList.toggle('sr-has-sz', Boolean(info));
      const scroll = el.querySelector('.sr-det-scroll');
      const keep = scroll ? scroll.scrollTop : 0;
      const sc = h('div', 'sr-det-scroll');

      const bar = h('div', 'sr-det-bar');
      const bk = h('button', 'sr-det-back', '‹ Zurück'); bk.type = 'button'; bk.addEventListener('click', back);
      bar.append(bk);
      sc.append(bar);

      /* Schachtel wie auf der Kachel (echtes Cover), nur größer */
      const hero = h('div', 'sr-det-hero');
      const src = card && (card.querySelector(':scope > .sr-box') || card.querySelector('.bg-cover'));
      if (src) { const c = src.cloneNode(true); c.removeAttribute('id'); hero.append(c); }
      else if (window.BGU && window.BGU.cover) hero.append(window.BGU.cover(r)); /* ohne eigene Kachel, z. B. Erweiterungen */
      /* Kopie der Kachel: deren Bild ist evtl. noch nicht geladen (Karten unsichtbar hinter dem 3D-Regal), sonst blieben die Anfangsbuchstaben stehen */
      const bild = hero.querySelector('img.bg-cover-img');
      if (bild) {
        const fertig = () => bild.parentNode.classList.add('is-loaded');
        bild.loading = 'eager';
        if (bild.complete && bild.naturalWidth) fertig(); else bild.addEventListener('load', fertig, {once: true});
      }
      sc.append(hero);

      const main = h('div', 'sr-det-main');
      if (r.art) main.append(h('div', 'sr-det-kick', r.art));
      main.append(h('h1', 'sr-det-t', name));
      if (r.jahr) main.append(h('div', 'sr-det-yr', String(r.jahr)));
      if (r.status) main.append(h('span', 'sr-det-status', r.status));

      const facts = h('div', 'sr-det-facts');
      if (r.min || r.max) facts.append(fact('Spieler', r.min === r.max ? String(r.min) : r.min + '–' + r.max, votum(r)));
      if (r.dauer_text || r.dauer) facts.append(fact('Dauer', r.dauer_text || r.dauer + ' Min.'));
      if (r.gewicht) facts.append(fact('Gewicht', num(r.gewicht, 2) + ' / 5', 'BGG'));
      if (r.bgg) facts.append(fact('Wertung', num(r.bgg, 2), 'BGG'));
      if (facts.childElementCount) main.append(facts);
      if (r.kurz) main.append(h('p', 'sr-det-lead', r.kurz));

      if (info) {
        const b = h('button', 'sr-det-szbtn'); b.type = 'button';
        b.append(icon(ZETTEL), document.createTextNode('Guide'));
        b.addEventListener('click', () => openSheet(name, info));
        const kn = h('div', 'sr-det-knoepfe'); kn.append(b);
        if (info.joker && window.SpieleregalJoker) {
          const j = h('button', 'sr-det-szbtn sr-det-joker'); j.type = 'button';
          j.append(icon(LUPE), document.createTextNode('Regel-Joker'));
          j.addEventListener('click', () => openJoker(name, info));
          kn.append(j);
        }
        main.append(kn);
      }

      /* Partien */
      main.append(h('h2', 'sr-det-h', 'Partien'));
      const ps = (ctx.partien && ctx.partien.playsList ? ctx.partien.playsList() : []).filter((p) => p.spiel === name)
        .sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
      if (!ps.length) main.append(h('p', 'sr-det-empty', 'Noch keine Partie eingetragen.'));
      else {
        main.append(h('p', 'sr-det-count', ps.length + (ps.length === 1 ? ' Partie' : ' Partien')));
        const rt = ctx.partien && ctx.partien.ratingsOf ? ctx.partien.ratingsOf(name) : null;
        if (rt) {
          const f1 = (v) => (Math.round(v * 10) / 10).toLocaleString('de-DE');
          const rp = h('p', 'sr-det-rate');
          rp.append(h('b', null, 'Bewertung ' + f1(rt.avg)), document.createTextNode(' von 10 · ' + rt.by.map((x) => x.name + ' ' + f1(x.avg)).join(' · ')));
          main.append(rp);
        }
        const ul = h('ul', 'sr-det-plays');
        for (const p of ps.slice(0, 8)) {
          const li = h('li');
          li.append(h('span', 'sr-det-pd', fmtDate(p.datum)));
          const who = h('span', 'sr-det-pw');
          (p.spieler || []).forEach((s, i) => { if (i) who.append(', '); who.append(s.sieger ? h('b', null, s.name) : document.createTextNode(s.name)); });
          li.append(who);
          ul.append(li);
        }
        main.append(ul);
        if (ps.length > 8) main.append(h('p', 'sr-det-empty', '… und ' + (ps.length - 8) + ' ältere im Reiter Partien.'));
      }
      /* Karte kann fehlen (Filter im Regal, Direktlink): dann entscheidet der Status */
      const daheim = r.status === 'Besitze' || r.status === 'Unterwegs';
      const add = card ? card.querySelector('.pt-card-add') : isOwner() && daheim && r.art !== 'Erweiterung' && ctx.partien;
      if (add) { const b = h('button', 'sr-det-btn', '+ Partie'); b.type = 'button'; b.addEventListener('click', () => ctx.partien.eintragen(name)); main.append(b); }
      /* Direktlink auf dieses Spiel (für QR-Sticker / Weitergeben); öffnet nach dem Entsperren gleich diese Ansicht */
      const lk = h('button', 'sr-det-btn sr-det-link', 'Link zu diesem Spiel kopieren'); lk.type = 'button';
      lk.addEventListener('click', () => {
        const url = linkOf(name);
        const ok = () => { lk.textContent = 'Link kopiert ✓'; setTimeout(() => { lk.textContent = 'Link zu diesem Spiel kopieren'; }, 2200); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, () => { lk.textContent = url; });
        else lk.textContent = url;
      });
      main.append(lk);

      /* Nur für den Besitzer */
      if (isOwner()) {
        const own = h('div', 'sr-det-own');
        own.append(h('div', 'sr-det-ownt', 'Nur für dich'));
        const n = neuOf(name);
        if (n && n.preis_eur != null) own.append(row('Neupreis', money(n.preis_eur, 'EUR') + (n.shop ? ' · ' + n.shop : '')));
        const k = kaufOf(name); if (k) own.append(row('Kaufpreis', k));
        if (r.notiz) own.append(row('Notiz', r.notiz));
        if (r.kaufnotiz) own.append(row('Kaufnotiz', r.kaufnotiz));
        if (own.childElementCount > 1) main.append(own);
        const kn = ctx.aend && ctx.aend.knoepfe(name); if (kn) main.append(kn);
        const out = ctx.abg && (card ? card.querySelector('.ab-card-out') : daheim);
        if (out) { const b = h('button', 'sr-det-out', 'Aussortieren …'); b.type = 'button'; b.addEventListener('click', () => ctx.abg.abgeben(name)); main.append(b); }
      }
      sc.append(main);
      el.replaceChildren(sc);
      sc.scrollTop = keep;
    };
    const open = (name, card, nach) => { /* nach: läuft nach dem Schließen (3D-Regal stellt die Schachtel zurück) */
      if (!name) return;
      const el = h('div', 'sr-det');
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', name);
      current = {name, card, el};
      render();
      pushLayer(el, () => { current = null; if (card && card.isConnected) card.focus({preventScroll: true}); if (nach) nach(); });
      const b = el.querySelector('.sr-det-back'); if (b) b.focus({preventScroll: true});
    };
    /* Partie eingetragen, Token geändert usw.: offene Detailansicht neu zeichnen */
    window.addEventListener('sr-refresh', () => { if (current) setTimeout(render, 0); });

    /* ---------- Spickzettel-Ansicht ---------- */
    const MOBIL = '@media (max-width: 760px) { body { padding: 0 !important; } .sheet { max-width: none !important; padding: 18px 16px 48px !important; }' +
      ' .two, .cards, .cards.trio, .rules3, .tips, .quotes, .act, .score { grid-template-columns: 1fr !important; display: grid !important; }' +
      ' .facts { grid-template-columns: 1fr 1fr !important; } .check, .later ul { columns: 1 !important; } .hero { flex-wrap: wrap; } .hero h1 { font-size: 24pt; }' +
      ' table { font-size: 9pt; } .flow { flex-direction: column; } }' +
      /* Arkham (Akten-Design aus festen A4-Seiten, Klasse .page gibt es nur dort): am Handy umbrechen statt die Druckseite zu zeigen */
      '@media (max-width: 760px) { .page { width: auto !important; height: auto !important; overflow: visible !important; margin: 0 0 10px !important; padding: 30px 18px 40px !important; font-size: 10.6pt; }' +
      ' .page .frame { inset: 7px; } .page .corner { width: 11mm; height: 11mm; } .page .corner.tl, .page .corner.tr { top: 5px; } .page .corner.bl, .page .corner.br { bottom: 5px; } .page .corner.tl, .page .corner.bl { left: 5px; } .page .corner.tr, .page .corner.br { right: 5px; }' +
      ' .page .folio { bottom: 12px; } .page .title-wrap h1 { font-size: 24pt; letter-spacing: .08em; } .page .title-wrap .sub { font-size: 12.5pt; } .page .telegram { margin: 4mm 0 0; transform: none; }' +
      ' .page .sec h2 { white-space: normal; font-size: 13.5pt; } .page .sec .rule { min-width: 8mm; }' +
      ' .page .cover-grid, .page .ch2 .cols, .page .two, .page .cols2, .page .checkgrid, .page .kwgrid, .page .tokens, .page .notes, .page .phases { grid-template-columns: 1fr !important; }' +
      ' .page .box-contents, .page .actions, .page .markers, .page .classes { grid-template-columns: 1fr 1fr !important; } .page .slots { grid-template-columns: repeat(3, 1fr) !important; }' +
      ' .page .act { grid-template-columns: 7mm 1fr !important; } .page .facts { grid-template-columns: 24mm 1fr !important; }' +
      ' .page .phases { gap: 9mm; margin-top: 6mm; } .page .phase::after, .page .loop { display: none !important; }' +
      ' .page .tipswide ul, .page .sources { columns: 1 !important; } .page .nums, .page table.diff td.lv { white-space: normal; } .page table.diff td.lv { width: auto; }' +
      ' .page [style*="grid-column"] { grid-column: 1 / -1 !important; } .page svg, .page img { max-width: 100%; } }';
    const openSheet = (name, info) => {
      const dark = isDark();
      let doc = info.html;
      const css = '<base target="_blank"><style>' + (sz.css || '') + '</style>' + (dark && sz.dark ? '<style>' + sz.dark + '</style>' : '') + '<style>' + MOBIL + '</style>';
      doc = doc.includes('<!--SZ-CSS-->') ? doc.replace('<!--SZ-CSS-->', css) : doc.replace('</head>', '<base target="_blank"><style>' + MOBIL + '</style></head>');
      const el = h('div', 'sr-sz');
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Guide ' + name);
      tileBg(el, info);
      const bar = h('div', 'sr-sz-bar');
      const bk = h('button', 'sr-det-back', '‹'); bk.type = 'button'; bk.setAttribute('aria-label', 'Zurück'); bk.addEventListener('click', back);
      bar.append(bk, h('b', null, name), h('span', 'sr-sz-tag', 'Guide'));
      const fr = h('iframe', 'sr-sz-frame');
      fr.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
      fr.title = 'Guide ' + name;
      fr.srcdoc = doc;
      el.append(bar, fr);
      pushLayer(el, null);
      bk.focus({preventScroll: true});
    };

    /* ---------- Regel-Joker (joker.js) ---------- */
    const openJoker = (name, info) => {
      const el = h('div', 'sr-sz sr-jo');
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Regel-Joker ' + name);
      const bar = h('div', 'sr-sz-bar'), bk = h('button', 'sr-det-back', '‹'); bk.type = 'button'; bk.setAttribute('aria-label', 'Zurück'); bk.addEventListener('click', back);
      bar.append(bk, h('b', null, name), h('span', 'sr-sz-tag', 'Regel-Joker'));
      const j = window.SpieleregalJoker.baue(info.joker, h);
      el.append(bar, j.el);
      pushLayer(el, null);
      j.feld.focus({preventScroll: true});
    };

    /* Direktlink auswerten (nach dem Entsperren und bei Änderung des Links); Link danach aus der Adresszeile nehmen,
       damit „Zurück“ ins Regal führt */
    const fromHash = () => {
      const m = (startLink || location.hash).match(/^#spiel=([^&]+)/); startLink = '';
      if (!m) return;
      let want = ''; try { want = slug(decodeURIComponent(m[1])); } catch (e) { /* kaputter Link */ }
      const r = want && (ctx.allRows || []).concat(rows).find((x) => slug(x.spiel) === want);
      if (/^#spiel=/.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
      if (r) open(r.spiel, null);
    };
    window.addEventListener('hashchange', fromHash);

    return {
      wrap: {'regal-karten': (orig) => (el) => { orig(el); decorate(el); }},
      ready: () => { decorate(document); setTimeout(fromHash, 0); },
      open: (name, nach) => open(name, null, nach),
      neu: () => { if (current) render(); },
      slug, linkOf
    };
  };
})();

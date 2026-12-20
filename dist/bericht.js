/* Spieleregal: Statistik-Bericht (A4 hoch) zum Drucken bzw. "Als PDF speichern".
   Bekommt die entschlüsselten Daten vom Partien-Modul; schreibt nichts, lädt nichts nach. */
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
  const de1 = (v) => v == null ? '–' : v.toLocaleString('de-DE', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const de0 = (v) => Math.round(v).toLocaleString('de-DE');
  const dLong = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('de-DE', {day: 'numeric', month: 'long', year: 'numeric'});
  const dShort = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'});

  window.SpieleregalBericht = ({rows, plays, preise, onClose, autoPrint}) => {
    const U = window.BGU || {};
    const rowOf = (n) => rows.find((r) => r.spiel === n) || {spiel: n, status: '', art: 'Spiel'};
    const today = new Date();
    const todayIso = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const ps = plays.slice().sort((a, b) => String(a.datum).localeCompare(String(b.datum)));

    /* ---------- Zahlen ---------- */
    const perGame = new Map();
    for (const p of ps) { const g = perGame.get(p.spiel) || {spiel: p.spiel, n: 0, last: ''}; g.n++; if (p.datum > g.last) g.last = p.datum; perGame.set(p.spiel, g); }
    const minutes = ps.reduce((a, p) => a + (num(p.dauer) > 0 ? num(p.dauer) : (num(rowOf(p.spiel).dauer) || 0)), 0);
    const tage = new Set(ps.map((p) => p.datum)).size;
    const people = new Map();
    let kW = 0, kL = 0;
    for (const p of ps) {
      if (p.koop) { if (p.koop === 'gewonnen') kW++; else kL++; continue; }
      for (const s of p.spieler || []) { const x = people.get(s.name) || {name: s.name, n: 0, w: 0}; x.n++; if (s.sieger) x.w++; people.set(s.name, x); }
    }
    const peopleList = Array.from(people.values()).sort((a, b) => b.w - a.w || b.w / b.n - a.w / a.n || a.name.localeCompare(b.name, 'de'));
    const own = rows.filter((r) => r.status === 'Besitze');
    const ownBase = own.filter((r) => r.art === 'Spiel');
    const transit = rows.filter((r) => r.status === 'Unterwegs');
    const avg = (list, f) => { const v = list.map((r) => num(r[f])).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const shelfHours = ownBase.filter((r) => num(r.dauer) > 0).reduce((a, r) => a + num(r.dauer), 0) / 60;
    const never = ownBase.filter((r) => !perGame.has(r.spiel)).sort((a, b) => a.spiel.localeCompare(b.spiel, 'de'));
    const wishBuy = rows.filter((r) => r.status === 'Will kaufen' && r.urteil === 'kaufen');
    const wishTry = rows.filter((r) => r.status === 'Will kaufen' && r.urteil === 'antesten');
    const price = (list) => Math.round(list.reduce((s, r) => { const m = String(r.preis || '').match(/\d+(?:[.,]\d+)?/); return s + (m ? Number(m[0].replace(',', '.')) : 0); }, 0));

    /* ---------- Bausteine ---------- */
    const cover = (r, cls) => {
      const c = h('div', 'rp-cover' + (cls ? ' ' + cls : ''));
      if (U.paint) U.paint(c, r);
      c.append(h('span', null, U.initials ? U.initials(r.spiel) : r.spiel.slice(0, 2)));
      if (r.cover) { const i = h('img'); i.alt = ''; i.loading = 'eager'; i.decoding = 'sync'; i.src = r.cover; i.onerror = () => i.remove(); c.append(i); }
      return c;
    };
    const card = (title, sub, cls) => { const c = h('section', 'rp-card' + (cls ? ' ' + cls : '')); c.append(h('h2', 'rp-h2', title)); if (sub) c.append(h('p', 'rp-sub', sub)); return c; };
    const empty = (title, text) => { const e = h('div', 'rp-empty'); e.append(h('b', null, title), h('span', null, text)); return e; };
    const kpi = (v, l, accent) => { const k = h('div', 'rp-kpi'); if (accent) k.style.setProperty('--k', accent); k.append(h('p', 'rp-kpi-v', v), h('p', 'rp-kpi-l', l)); return k; };
    const deco = () => {
      const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 160 100'); s.setAttribute('class', 'rp-deco'); s.setAttribute('aria-hidden', 'true');
      s.innerHTML = '<rect x="14" y="84" width="132" height="5" rx="2" fill="currentColor" opacity=".25"/><rect x="26" y="24" width="22" height="60" rx="3" fill="#2f6fd6"/><rect x="50" y="38" width="16" height="46" rx="3" fill="#e8743b"/><rect x="68" y="16" width="26" height="68" rx="3" fill="#11a58a"/><rect x="96" y="44" width="12" height="40" rx="3" fill="currentColor" opacity=".3"/><path transform="translate(108 44) scale(1.65)" fill="currentColor" d="M12 2.5a3 3 0 0 1 3 3c0 .9-.4 1.6-.9 2.2 2.6.5 6.4 1.8 6.4 3.6 0 1.2-1.6 1.6-3.5 1.4l2.3 6.2c.2.6-.2 1.1-.8 1.1H14l-2-3.6-2 3.6H5.5c-.6 0-1-.5-.8-1.1L7 13.7c-1.9.2-3.5-.2-3.5-1.4 0-1.8 3.8-3.1 6.4-3.6-.5-.6-.9-1.3-.9-2.2a3 3 0 0 1 3-3z"/>';
      return s;
    };

    /* ---------- Seite 1: Kopf, Kennzahlen, Monate, Top-Spiele ---------- */
    const p1 = h('div', 'rp-page');
    const hero = h('header', 'rp-hero');
    const ht = h('div', 'rp-hero-t');
    ht.append(h('p', 'rp-eyebrow', 'Spieleregal · Statistik'));
    const title = h('h1', 'rp-title'); title.append('Brettspiel-', h('em', null, 'Sammlung')); ht.append(title);
    ht.append(h('p', 'rp-lede', 'Stand ' + dLong(todayIso) + (ps.length ? ' · Partien vom ' + dLong(ps[0].datum) + ' bis ' + dLong(ps[ps.length - 1].datum) : ' · noch keine Partien eingetragen')));
    hero.append(ht, deco());
    p1.append(hero);
    const kp = h('div', 'rp-kpis');
    kp.append(kpi(de0(ps.length), ps.length === 1 ? 'Partie gesamt' : 'Partien gesamt', 'var(--bg-c-own)'),
      kpi(minutes ? de1(minutes / 60) : '0', 'Spielstunden', 'var(--bg-c-buy)'),
      kpi(de0(perGame.size), 'verschiedene Spiele', 'var(--bg-c-try)'),
      kpi(de0(tage), tage === 1 ? 'Spieletag' : 'Spieletage', 'var(--cds-chart-7, #6a4ce2)'));
    p1.append(kp);

    const months = [];
    const d0 = new Date(today.getFullYear(), today.getMonth(), 15);
    for (let i = 11; i >= 0; i--) { const d = new Date(d0.getFullYear(), d0.getMonth() - i, 15); months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')); }
    const cnt = months.map((m) => ps.filter((p) => String(p.datum).startsWith(m)).length);
    const mc = card('Partien pro Monat', 'Die letzten zwölf Monate.');
    if (cnt.some(Boolean)) {
      const max = Math.max(...cnt);
      const bars = h('div', 'rp-months');
      months.forEach((m, i) => {
        const c = h('div', 'rp-month');
        const bar = h('span', 'rp-month-bar'); const fill = h('i'); fill.style.height = Math.max(2, cnt[i] / max * 100) + '%'; if (!cnt[i]) fill.className = 'is-zero'; bar.append(fill);
        c.append(h('b', null, cnt[i] ? String(cnt[i]) : ''), bar, h('small', null, new Date(m + '-15T12:00:00').toLocaleDateString('de-DE', {month: 'short'}).replace('.', '')));
        bars.append(c);
      });
      mc.append(bars);
    } else mc.append(empty('Noch kein Monatsverlauf', 'Sobald Partien eingetragen sind, wächst hier jeden Monat ein Balken.'));
    p1.append(mc);

    const tc = card('Am meisten gespielt', 'Anzahl Partien und wann zuletzt.');
    const top = Array.from(perGame.values()).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 8);
    if (top.length) {
      const g = h('div', 'rp-top');
      top.forEach((x, i) => {
        const r = rowOf(x.spiel);
        const it = h('div', 'rp-top-i');
        const cv = cover(r); cv.append(h('em', 'rp-rank', String(i + 1)));
        const b = h('div', 'rp-top-b');
        b.append(h('p', 'rp-top-t', x.spiel), h('p', 'rp-top-m', x.n + (x.n === 1 ? ' Partie' : ' Partien') + ' · zuletzt ' + dShort(x.last)));
        it.append(cv, b);
        g.append(it);
      });
      tc.append(g);
    } else tc.append(empty('Noch keine Lieblinge', 'Die meistgespielten Spiele erscheinen hier mit Schachtelbild.'));
    p1.append(tc);

    /* ---------- Seite 2: Siege, Koop, Regal ---------- */
    const p2 = h('div', 'rp-page');
    const g2 = h('div', 'rp-grid2');
    const wc = card('Siege pro Person', 'Partien gegeneinander.');
    if (peopleList.length) {
      const l = h('div', 'rp-rows');
      for (const x of peopleList.slice(0, 10)) {
        const r = h('div', 'rp-row');
        const t = h('span', 'rp-track'); const i = h('i'); i.style.width = (x.n ? x.w / x.n * 100 : 0) + '%'; t.append(i);
        r.append(h('span', 'rp-row-n', x.name), t, h('span', 'rp-row-v', x.w + ' / ' + x.n), h('small', null, Math.round(x.n ? x.w / x.n * 100 : 0) + ' %'));
        l.append(r);
      }
      wc.append(l);
    } else wc.append(empty('Noch keine Siege', 'Partien gegeneinander mit Mitspielern landen hier.'));
    const kc = card('Koop-Quote', 'Gemeinsam gegen das Spiel.');
    if (kW + kL) {
      const pct = Math.round(kW / (kW + kL) * 100);
      const ring = h('div', 'rp-ring'); ring.style.setProperty('--p', String(pct)); ring.append(h('b', null, pct + ' %'));
      const tx = h('div', 'rp-ring-t'); tx.append(h('p', null, kW + ' gewonnen'), h('p', null, kL + ' verloren'));
      const w = h('div', 'rp-ringwrap'); w.append(ring, tx); kc.append(w);
    } else kc.append(empty('Keine Koop-Partien', 'Gewonnen oder verloren zählt hier, sobald eine Koop-Partie eingetragen ist.'));
    g2.append(wc, kc);
    p2.append(g2);

    const rc = card('Das Regal in Zahlen', 'Eigene Spiele (Status „Besitze“), dazu was unterwegs ist.');
    const rk = h('div', 'rp-kpis is-small');
    rk.append(kpi(de0(ownBase.length), 'Spiele im Regal', 'var(--bg-c-own)'),
      kpi(de0(own.length - ownBase.length), 'Erweiterungen', 'var(--bg-c-own)'),
      kpi(de0(transit.length), 'unterwegs', 'var(--bg-c-own)'),
      kpi(de1(avg(ownBase, 'gewicht')), 'Ø Gewicht (1–5)', 'var(--bg-c-buy)'),
      kpi(de1(avg(ownBase, 'bgg')), 'Ø BGG-Wertung', 'var(--bg-c-try)'),
      kpi(de0(shelfHours), 'Std, um alles einmal zu spielen', 'var(--cds-chart-7, #6a4ce2)'));
    rc.append(rk);
    const eigene = rows.filter((r) => (r.status === 'Besitze' || r.status === 'Unterwegs') && r.art === 'Spiel');
    const sp = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({n, a: eigene.filter((r) => num(r.min) <= n && num(r.max) >= n).length,
      b: eigene.filter((r) => String(r.beste || '').split(',').map(Number).includes(n)).length}));
    const smax = Math.max(1, ...sp.map((x) => x.a));
    const spl = h('div', 'rp-players');
    spl.append(h('p', 'rp-label', 'Für wie viele taugt das Regal?'));
    const bars = h('div', 'rp-pbars');
    for (const x of sp) {
      const c = h('div', 'rp-pbar');
      const t = h('span', 'rp-pbar-t'); const a = h('i', 'a'); a.style.height = (x.a / smax * 100) + '%'; const b = h('i', 'b'); b.style.height = (x.b / smax * 100) + '%'; t.append(a, b);
      c.append(h('b', null, String(x.a)), t, h('small', null, x.n + (x.n === 8 ? '' : '')));
      bars.append(c);
    }
    spl.append(bars);
    const leg = h('p', 'rp-legend'); leg.append(h('i', 'a'), 'geht laut Schachtel', h('i', 'b'), 'am besten laut BGG');
    spl.append(leg);
    rc.append(spl);
    p2.append(rc);

    const lc = card('Zuletzt gespielt', null);
    const last = ps.slice().reverse().slice(0, 8);
    if (last.length) {
      const l = h('div', 'rp-last');
      for (const p of last) {
        const r = h('div', 'rp-last-i');
        const who = (p.spieler || []).map((s) => s.name + (s.sieger ? ' ★' : '')).join(', ');
        r.append(h('span', 'rp-last-d', dShort(p.datum)), h('span', 'rp-last-t', p.spiel), h('span', 'rp-last-w', p.koop ? 'Koop ' + p.koop : who));
        l.append(r);
      }
      lc.append(l);
    } else lc.append(empty('Hier ist es noch ruhig', 'Die letzten Partien stehen hier mit Datum und Siegern.'));
    p2.append(lc);

    /* ---------- Seite 3: Nie gespielt, Wunschliste ---------- */
    const p3 = h('div', 'rp-page');
    const nc = card('Im Regal, aber noch nie gespielt', never.length ? never.length + ' von ' + ownBase.length + ' eigenen Spielen warten noch auf ihre erste Partie.' : 'Jedes eigene Spiel war schon auf dem Tisch.');
    if (never.length) {
      const l = h('ul', 'rp-never');
      for (const r of never) { const li = h('li'); li.append(cover(r, 'is-xs'), h('span', null, r.spiel)); l.append(li); }
      nc.append(l);
    }
    p3.append(nc);
    /* Regalwert (kompakt), nur wenn Preise in data.enc stehen */
    if (preise && typeof window.SpieleregalWertCalc === 'function') {
      const c = window.SpieleregalWertCalc(rows, preise, {inclNL: false});
      const F = window.SpieleregalWertFmt;
      if (c.have) {
        const vc = card('Regalwert', 'Neupreise laut Shop-Recherche (Stand ' + (c.stand ? F.dShort(c.stand) : '–') + ', ohne aktuell nicht lieferbare), Kaufpreise laut eigenen Angaben.', 'rp-wert');
        const k = h('div', 'rp-kpis is-small');
        const sv = c.regal.cmp.neu - c.regal.cmp.paid;
        k.append(kpi(F.eur(c.regal.neu), 'Neupreis heute (' + c.regal.nPriced + ' von ' + c.regal.n + ' mit Preis)', 'var(--bg-c-own)'),
          kpi(F.eur(c.regal.paid.EUR, c.regal.paid.ca) + (c.regal.paid.USD ? ' + ' + F.money(c.regal.paid.USD, 'USD') : ''), 'bezahlt (USD nicht umgerechnet)', 'var(--bg-c-buy)'),
          kpi(c.regal.cmp.n ? (sv >= 0 ? F.eur(sv) : '−' + F.eur(-sv)) : '–', sv >= 0 ? 'gespart (Käufe mit beiden Preisen)' : 'mehr bezahlt', 'var(--bg-c-try)'));
        vc.append(k);
        const g = h('div', 'rp-grid2 is-flat');
        const lst = (title, items) => {
          const box = h('div', 'rp-wish');
          const hh = h('p', 'rp-wish-h'); hh.append(h('span', null, title)); box.append(hh);
          if (!items.length) box.append(h('p', 'rp-sub', 'Noch nichts.'));
          items.forEach((x) => { const it = h('div', 'rp-wish-i'); it.append(cover(rowOf(x.spiel), 'is-xs'), h('span', null, x.label), h('small', null, x.wert)); box.append(it); });
          return box;
        };
        g.append(lst('Die wertvollsten', c.top.slice(0, 4).map((t) => ({spiel: t.row.spiel, label: t.row.spiel, wert: F.eur(t.preis)}))),
          lst('Beste Schnäppchen', c.deals.slice(0, 4).map((u) => ({spiel: u.members[0] || '', label: u.name, wert: '−' + F.eur(u.diff)}))));
        vc.append(g);
        if (c.weg.n) vc.append(h('p', 'rp-sub', 'Noch unterwegs / Pledges: ' + c.weg.n + ' Titel, bezahlt ' + F.eur(c.weg.paid.EUR, c.weg.paid.ca) + (c.weg.paid.USD ? ' + ' + F.money(c.weg.paid.USD, 'USD') : '') + ' (nicht im Regalwert).'));
        p3.append(vc);
      }
    }
    const wl = card('Wunschliste in Kürze', 'Urteil „kaufen“ und „erst antesten“, Preise grob geschätzt.');
    const wg = h('div', 'rp-grid2 is-flat');
    const wlist = (title, list, cls) => {
      const box = h('div', 'rp-wish ' + cls);
      const hh = h('p', 'rp-wish-h'); hh.append(h('span', null, title), h('b', null, String(list.length)));
      box.append(hh);
      if (!list.length) box.append(h('p', 'rp-sub', 'Nichts auf diesem Stapel.'));
      for (const r of list.slice().sort((a, b) => a.spiel.localeCompare(b.spiel, 'de'))) {
        const it = h('div', 'rp-wish-i'); it.append(cover(r, 'is-xs'), h('span', null, r.spiel), h('small', null, r.preis ? String(r.preis) : ''));
        box.append(it);
      }
      if (list.length && price(list)) box.append(h('p', 'rp-wish-sum', 'zusammen ca. ' + de0(price(list)) + ' €'));
      return box;
    };
    wg.append(wlist('Kaufen', wishBuy, 'is-buy'), wlist('Erst antesten', wishTry, 'is-try'));
    wl.append(wg);
    p3.append(wl);
    p3.append(h('p', 'rp-foot', 'Erstellt am ' + dLong(todayIso) + ' mit Spieleregal · privat, bitte nicht weitergeben.'));

    /* ---------- Ansicht ---------- */
    const root = h('div', 'rp'); root.id = 'bericht';
    const bar = h('div', 'rp-bar');
    const back = h('button', 'rp-btn is-ghost', '← Zurück'); back.type = 'button';
    const pr = h('button', 'rp-btn', 'Als PDF speichern / drucken'); pr.type = 'button'; pr.id = 'rp-print';
    bar.append(back, h('span', 'rp-bar-hint', 'Im Druckdialog „Als PDF speichern“ wählen.'), pr);
    const doc = h('div', 'rp-doc');
    doc.append(p1, p2, p3);
    root.append(bar, doc);
    const fit = () => { const w = Math.min(window.innerWidth, document.documentElement.clientWidth || 9999, (window.screen && screen.width) || 9999); doc.style.zoom = String(Math.min(1, (w - 16) / 794)); };
    const close = () => { window.removeEventListener('resize', fit); root.remove(); document.body.classList.remove('rp-open'); if (onClose) onClose(); };
    back.addEventListener('click', close);
    pr.addEventListener('click', () => window.print());
    document.body.append(root);
    document.body.classList.add('rp-open');
    fit(); window.addEventListener('resize', fit);
    window.scrollTo(0, 0);
    /* Erst drucken, wenn alle Bilder da sind */
    const imgs = Array.from(root.querySelectorAll('img'));
    Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((res) => { i.onload = res; i.addEventListener('error', res); })))).then(() => {
      document.body.dataset.berichtBereit = '1';
      if (autoPrint) setTimeout(() => window.print(), 250);
    });
    return {close};
  };
})();

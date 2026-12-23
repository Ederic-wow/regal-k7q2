/* Spieleregal: Regel-Joker. Suche über geprüfte Regelfragen zu einem Spiel (offline, aus data.enc; Quelle: spickzettel\joker\<Guide>.json).
   Eintrag: {id, thema, frage, suche[], antwort, quelle, modus: 'beide'|'coop'|'semi', offen}. Geöffnet wird er aus detail.js. */
(() => {
  'use strict';
  const FUELL = new Set(('der die das den dem des ein eine einen einem einer ich du er sie es wir ihr man mein meine und oder aber wenn dann als wie was wer wo ist sind bin hat habe haben wird werden ' +
    'kann koennen darf duerfen muss muessen soll zu zum zur im in am an auf aus bei mit von vom fuer nicht auch noch schon mal bitte denn eigentlich jetzt gleich so sich mich mir da nach ueber unter').split(' '));
  /* klein, Umlaute als ae/oe/ue, ohne Sonderzeichen */
  const norm = (s) => String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  /* höchstens ein Tippfehler (falsch, zu viel, zu wenig, vertauscht) */
  const fast = (a, b) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  };
  /* Güte eines Suchworts in einer Wortliste: ganz 1, Anfang .8, enthalten .55, Tippfehler .45 */
  const guete = (q, ws, tipp) => {
    let g = 0;
    for (const w of ws) {
      const x = w === q ? 1 : q.length > 1 && w.startsWith(q) ? .8 : q.length > 3 && w.includes(q) ? .55 : w.length > 3 && w.length >= q.length * .6 && q.startsWith(w) ? .5 : tipp && q.length > 4 && w.length > 3 && (fast(q, w) || fast(q, w.slice(0, q.length))) ? .45 : 0;
      if (x > g) { g = x; if (g === 1) break; }
    }
    return g;
  };
  const index = (liste) => liste.map((e) => ({e, f: norm(e.frage).split(' '), s: norm((e.suche || []).join(' ')).split(' '), t: norm(e.thema).split(' '), a: norm(e.antwort).split(' ')}));
  const suche = (idx, text, tipp) => { /* tipp: auch Wörter mit einem Tippfehler */
    const alle = norm(text).split(' ').filter(Boolean), q = alle.filter((w) => !FUELL.has(w)), ws = q.length ? q : alle;
    if (!ws.length) return null;
    const treffer = [];
    for (const x of idx) {
      let p = 0, n = 0;
      for (const w of ws) { const g = Math.max(4 * guete(w, x.f, tipp), 3.4 * guete(w, x.s, tipp), 2 * guete(w, x.t, tipp), 1.2 * guete(w, x.a, tipp)); if (g) { n++; p += g; } }
      if (n) treffer.push({e: x.e, n, p});
    }
    const voll = Math.max(0, ...treffer.map((t) => t.n)); /* nur, was die meisten Suchwörter trifft */
    return treffer.filter((t) => t.n === voll).sort((a, b) => b.p - a.p || a.e.id - b.e.id).slice(0, 15).map((t) => t.e);
  };

  window.SpieleregalJoker = {
    norm, index, suche,
    /* Inhalt der Ansicht; h = Elementhelfer aus detail.js */
    baue: (liste, h) => {
      const wurzel = h('div', 'jo'), kopf = h('div', 'jo-kopf'), feld = h('input', 'jo-feld'), raus = h('div', 'jo-liste');
      feld.type = 'search'; feld.placeholder = 'Was wollt ihr wissen?'; feld.autocomplete = 'off'; feld.enterKeyHint = 'search'; feld.setAttribute('aria-label', 'Regelfrage suchen');
      raus.setAttribute('aria-live', 'polite');
      kopf.append(feld);
      const MODI = [['coop', 'Kooperativ'], ['semi', 'Semi-kooperativ']], geteilt = liste.some((e) => e.modus && e.modus !== 'beide');
      let modus = 'coop', idx = [], andere = [], geheim = [], verraten = false; /* geheim: Themen mit „(Spoiler)“, erst nach Antippen sichtbar */
      try { const m = localStorage.getItem('spieleregal-joker-modus'); if (m === 'coop' || m === 'semi') modus = m; } catch (_) { /* ohne Speicher */ }
      const spoiler = (e) => /\(Spoiler\)\s*$/.test(e.thema || '');
      const waehle = () => {
        const l = geteilt ? liste.filter((e) => !e.modus || e.modus === 'beide' || e.modus === modus) : liste;
        idx = index(l.filter((e) => verraten || !spoiler(e))); geheim = verraten ? [] : index(l.filter(spoiler));
        andere = geteilt ? index(liste.filter((e) => e.modus && e.modus !== 'beide' && e.modus !== modus).filter((e) => verraten || !spoiler(e))) : [];
      };
      const aufdecken = (text) => { const b = h('button', 'jo-dort jo-geheim', text); b.type = 'button'; b.addEventListener('click', () => { verraten = true; waehle(); zeige(); }); return b; };
      if (geteilt) {
        const seg = h('div', 'jo-modus'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Spielweise');
        for (const [k, n] of MODI) {
          const b = h('button', null, n); b.type = 'button'; b.dataset.modus = k; b.setAttribute('aria-pressed', String(k === modus));
          b.addEventListener('click', () => { modus = k; seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); try { localStorage.setItem('spieleregal-joker-modus', k); } catch (_) { /* ohne Speicher */ } waehle(); zeige(); });
          seg.append(b);
        }
        kopf.append(seg);
      }
      const eintrag = (e, auf) => {
        const d = h('details', 'jo-e'); d.dataset.id = e.id; d.open = Boolean(auf);
        d.append(h('summary', null, e.frage));
        const a = h('div', 'jo-a');
        if (e.offen) a.append(h('span', 'jo-offen', 'Im Regelheft nicht eindeutig'));
        a.append(h('p', null, e.antwort), h('small', null, e.quelle));
        d.append(a); return d;
      };
      const zeige = () => {
        let t = suche(idx, feld.value); const dort = t && suche(andere, feld.value);
        const heikel = t ? suche(geheim, feld.value).length : 0;
        if (t && !t.length && !dort.length && !heikel) t = suche(idx, feld.value, true);
        raus.replaceChildren();
        if (dort && dort.length && !t.length) { /* Antwort gibt es nur in der anderen Spielweise */
          const m = MODI.find((x) => x[0] !== modus), b = h('button', 'jo-dort', 'Dazu gibt es Antworten unter „' + m[1] + '“'); b.type = 'button';
          b.addEventListener('click', () => kopf.querySelector('[data-modus=' + m[0] + ']').click()); raus.append(b); return;
        }
        if (t && t.length) { t.forEach((e, i) => raus.append(eintrag(e, i === 0))); if (heikel) raus.append(aufdecken('Weitere Treffer verraten etwas (Spoiler). Trotzdem zeigen')); return; }
        if (heikel) { raus.append(aufdecken('Die Antwort verrät etwas (Spoiler). Trotzdem zeigen')); return; }
        if (t) raus.append(h('p', 'jo-leer', 'Dazu gibt es noch keine geprüfte Antwort. Versuch ein anderes Wort oder schau in den Guide.'));
        /* ohne Suche (oder ohne Treffer): alles nach Themen */
        const th = new Map(); for (const x of idx) { const k = x.e.thema || 'Sonstiges'; if (!th.has(k)) th.set(k, []); th.get(k).push(x.e); }
        for (const [k, l] of th) { const s = h('section', 'jo-thema'); s.append(h('h2', null, k)); for (const e of l) s.append(eintrag(e, false)); raus.append(s); }
        if (geheim.length) raus.append(aufdecken(geheim[0].e.thema + ': ' + geheim.length + (geheim.length === 1 ? ' Frage' : ' Fragen') + ' zeigen'));
      };
      feld.addEventListener('input', () => { zeige(); wurzel.scrollTop = 0; });
      feld.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') feld.blur(); }); /* Tastatur am Handy zu */
      waehle(); zeige();
      wurzel.append(kopf, raus);
      return {el: wurzel, feld};
    }
  };
})();

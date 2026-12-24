/* Spieleregal: „Was spielen wir heute?“ – Personenzahl + Zeit wählen, passende eigene Spiele, lange nicht gespielte zuerst.
   Knopf oben neben dem Würfel, für alle sichtbar (Partien lesen auch Gäste). Zufall aus crypto.getRandomValues. Letzte Wahl bleibt auf dem Gerät. */
(function () {
  'use strict';
  const KEY = 'spieleregal-heute';
  const ZEITEN = [{v: 45, t: 'bis 45 Min.'}, {v: 90, t: 'bis 90 Min.'}, {v: 150, t: 'bis 2½ Std.'}, {v: 0, t: 'egal'}];
  /* Stimmung = BGG-Gewicht; Spiele ohne Gewicht bleiben drin */
  const STIMMUNG = [{v: '', t: 'egal'}, {v: 'leicht', t: 'leicht', von: 0, bis: 2.15}, {v: 'mittel', t: 'mittel', von: 2.15, bis: 3.05}, {v: 'schwer', t: 'schwer', von: 3.05, bis: 9}];
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pick = (n) => { const lim = Math.floor(0x100000000 / n) * n; const a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= lim); return a[0] % n; };
  const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return {n: Math.min(8, Math.max(1, Number(s.n) || 4)), zeit: ZEITEN.some((z) => z.v === s.zeit) ? s.zeit : 0, beste: Boolean(s.beste), stimmung: STIMMUNG.some((x) => x.v === s.stimmung) ? s.stimmung : ''}; } catch (e) { return {n: 4, zeit: 0, beste: false, stimmung: ''}; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* privat-Modus */ } };
  const nums = (v) => String(v || '').split(/[^0-9]+/).filter(Boolean).map(Number);
  const shortDate = (iso) => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: '2-digit'}); };

  /* Wie gut klappt es mit n Personen? BGG-Votum: 'top' (beste Anzahl), 'gut' (empfohlen), 'nein' (Votum da, aber nicht empfohlen), '' (kein Votum) */
  const ZU = ['', 'allein', 'zu zweit', 'zu dritt', 'zu viert', 'zu fünft', 'zu sechst', 'zu siebt', 'zu acht'];
  const stufe = (r, n) => {
    const e = nums(r.empfohlen);
    if (nums(r.beste).includes(n)) return 'top';
    if (e.includes(n) || (Number(r.min) === n && Number(r.max) === n)) return 'gut'; /* nur für genau diese Anzahl gemacht */
    return e.length ? 'nein' : '';
  };
  const RANG = {top: 0, gut: 0, '': 1, nein: 2};
  /* Reine Auswahl-Logik (auch für den Test): rows = Sammlung, plays = Partienliste, gone = abgegebene Namen */
  const vorschlaege = (rows, plays, gone, st) => {
    const last = new Map(), count = new Map();
    for (const p of plays || []) {
      const d = String(p.datum || '');
      if (d > (last.get(p.spiel) || '')) last.set(p.spiel, d);
      count.set(p.spiel, (count.get(p.spiel) || 0) + 1);
    }
    const weg = new Set(gone || []);
    return rows.filter((r) => r.status === 'Besitze' && r.art === 'Spiel' && !weg.has(r.spiel))
      .filter((r) => { const mi = Number(r.min) || 1, ma = Number(r.max) || mi; return st.n >= mi && st.n <= ma; })
      .filter((r) => !st.zeit || !(Number(r.dauer) > 0) || Number(r.dauer) <= st.zeit)
      .filter((r) => { const m = st.stimmung && STIMMUNG.find((x) => x.v === st.stimmung), g = Number(r.gewicht); return !m || !(g > 0) || (g >= m.von && g < m.bis); })
      .filter((r) => !st.beste || nums(r.beste).includes(st.n))
      .map((r) => ({row: r, last: last.get(r.spiel) || '', n: count.get(r.spiel) || 0, stufe: stufe(r, st.n), dauerUnklar: !(Number(r.dauer) > 0)}))
      .sort((a, b) => RANG[a.stufe] - RANG[b.stufe] || a.last.localeCompare(b.last) || (Number(b.row.bgg) || 0) - (Number(a.row.bgg) || 0) || a.row.spiel.localeCompare(b.row.spiel, 'de'));
  };

  window.SpieleregalHeute = (ctx) => {
    let dlg = null;
    const open = () => {
      if (dlg) dlg.remove();
      const st = load();
      let all = false, zufall = null;
      dlg = h('dialog', 'pt-dlg wh-dlg'); dlg.setAttribute('aria-labelledby', 'wh-t');
      const f = h('div', 'pt-form');
      const top = h('div', 'pt-dlg-head');
      const t = h('h2', 'pt-dlg-t', 'Was spielen wir heute?'); t.id = 'wh-t';
      const x = h('button', 'pt-iconbtn', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.addEventListener('click', () => dlg.close());
      top.append(t, x);

      const pers = h('div', 'pt-chipset wh-n'); pers.setAttribute('role', 'group'); pers.setAttribute('aria-label', 'Personen');
      const zeit = h('div', 'pt-chipset'); zeit.setAttribute('role', 'group'); zeit.setAttribute('aria-label', 'Zeit');
      const stim = h('div', 'pt-chipset wh-stim'); stim.setAttribute('role', 'group'); stim.setAttribute('aria-label', 'Stimmung');
      const best = h('button', 'pt-chip', 'nur „beste Anzahl“ laut BGG'); best.type = 'button';
      const info = h('p', 'pt-box-s wh-info'); info.setAttribute('aria-live', 'polite');
      const hit = h('div', 'wh-hit');
      const list = h('ol', 'wh-list');
      const foot = h('div', 'pt-dlg-foot');
      const rnd = h('button', 'pt-btn', 'Zufall'); rnd.type = 'button';
      const more = h('button', 'pt-btn is-ghost', ''); more.type = 'button';
      foot.append(rnd, more);

      const item = (v, isHit) => {
        const li = h(isHit ? 'div' : 'li', 'wh-i' + (isHit ? ' is-hit' : ''));
        const b = h('button', 'wh-b'); b.type = 'button';
        b.setAttribute('aria-label', v.row.spiel + ' öffnen');
        b.addEventListener('click', () => { dlg.close(); if (ctx.openDetail) ctx.openDetail(v.row.spiel); });
        const cv = window.BGU && window.BGU.cover ? window.BGU.cover(v.row, 'sm') : h('span', 'bg-cover is-sm');
        const tx = h('span', 'wh-tx');
        const meta = [(v.row.min === v.row.max ? v.row.min : v.row.min + '–' + v.row.max) + ' P.', Number(v.row.dauer) > 0 ? v.row.dauer + ' Min.' : 'Dauer ?'];
        tx.append(h('b', null, v.row.spiel), h('small', null, meta.join(' · ')));
        const when = h('span', 'wh-when' + (v.last ? '' : ' is-never'), v.last ? 'zuletzt ' + shortDate(v.last) : 'noch nie gespielt');
        if (v.stufe === 'top' || v.stufe === 'gut') when.append(h('i', 'wh-best' + (v.stufe === 'top' ? ' is-top' : ''), v.stufe + ' ' + ZU[st.n]));
        else tx.append(h('small', 'wh-vot', v.stufe ? 'geht, aber laut BGG ' + ZU[st.n] + ' nicht empfohlen' : 'BGG-Votum ' + ZU[st.n] + ' unbekannt'));
        b.append(cv, tx, when);
        li.append(b);
        return li;
      };
      const draw = () => {
        pers.replaceChildren(...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
          const b = h('button', 'pt-chip', n === 8 ? '8+' : String(n)); b.type = 'button'; b.setAttribute('aria-pressed', String(st.n === n));
          b.setAttribute('aria-label', n + (n === 1 ? ' Person' : ' Personen'));
          b.addEventListener('click', () => { st.n = n; zufall = null; all = false; save(st); draw(); });
          return b;
        }));
        zeit.replaceChildren(...ZEITEN.map((z) => {
          const b = h('button', 'pt-chip', z.t); b.type = 'button'; b.setAttribute('aria-pressed', String(st.zeit === z.v));
          b.addEventListener('click', () => { st.zeit = z.v; zufall = null; all = false; save(st); draw(); });
          return b;
        }));
        stim.replaceChildren(...STIMMUNG.map((z) => {
          const b = h('button', 'pt-chip', z.t); b.type = 'button'; b.setAttribute('aria-pressed', String(st.stimmung === z.v));
          b.addEventListener('click', () => { st.stimmung = z.v; zufall = null; all = false; save(st); draw(); });
          return b;
        }));
        best.setAttribute('aria-pressed', String(st.beste));
        const plays = ctx.partien && ctx.partien.playsList ? ctx.partien.playsList() : [];
        const vs = vorschlaege(ctx.rows, plays, ctx.goneNames ? ctx.goneNames() : [], st);
        info.textContent = vs.length ? vs.length + (vs.length === 1 ? ' Spiel passt' : ' Spiele passen') + '. Zuerst, was laut BGG ' + ZU[st.n] + ' gut klappt, davon das am längsten nicht gespielte.'
          : 'Kein eigenes Spiel passt. Zeit und Stimmung auf „egal“ stellen oder „beste Anzahl“ ausschalten.';
        if (zufall && !vs.some((v) => v.row.spiel === zufall)) zufall = null;
        hit.replaceChildren(); hit.hidden = !zufall;
        if (zufall) { hit.append(h('span', 'pt-label', 'Zufallswahl'), item(vs.find((v) => v.row.spiel === zufall), true)); }
        const MAX = all ? vs.length : 8;
        list.replaceChildren(...vs.slice(0, MAX).map((v) => item(v)));
        rnd.disabled = !vs.length;
        rnd.textContent = zufall ? 'Nochmal' : 'Zufall';
        more.hidden = vs.length <= MAX; more.textContent = 'Alle ' + vs.length + ' zeigen';
        rnd.onclick = () => {
          if (!vs.length) return;
          const gute = vs.filter((v) => v.stufe !== 'nein'), alle = gute.length ? gute : vs; /* nicht Empfohlenes nur, wenn sonst nichts passt */
          const pool = alle.length > 1 && zufall ? alle.filter((v) => v.row.spiel !== zufall) : alle;
          zufall = pool[pick(pool.length)].row.spiel;
          if (navigator.vibrate) navigator.vibrate(20);
          draw();
        };
      };
      best.addEventListener('click', () => { st.beste = !st.beste; zufall = null; all = false; save(st); draw(); });
      more.addEventListener('click', () => { all = true; draw(); });
      const lab = (text) => h('span', 'pt-label', text);
      f.append(top, lab('Wie viele seid ihr?'), pers, lab('Wie viel Zeit?'), zeit, lab('Stimmung'), stim, best, info, hit, list, foot);
      dlg.append(f);
      dlg.addEventListener('close', () => setTimeout(() => { if (dlg && !dlg.open) { dlg.remove(); dlg = null; } }, 0));
      document.body.append(dlg);
      draw(); dlg.showModal();
    };
    const ready = () => {
      const topBar = document.getElementById('sr-top');
      if (!topBar || document.getElementById('sr-heute')) return;
      const b = h('button', 'sr-top-btn'); b.type = 'button'; b.id = 'sr-heute'; b.setAttribute('aria-label', 'Was spielen wir heute?'); b.title = 'Was spielen wir heute?';
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>';
      b.addEventListener('click', open);
      const anchor = document.getElementById('sr-dice') || document.getElementById('sr-settings');
      if (anchor) anchor.before(b); else topBar.append(b);
    };
    return {ready, open};
  };
  window.SpieleregalHeute.vorschlaege = vorschlaege; window.SpieleregalHeute.stufe = stufe;
})();

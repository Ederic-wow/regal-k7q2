/* Spieleregal: Wertungsblock. Zeilen und Regeln je Spiel kommen verschlüsselt aus data.enc (daten\wertung.json).
   Zwei Arten: Tabelle mit Ziffernblock am Spielende, oder Rundenblock (Ansage + Stiche) während der Partie.
   Gespeichert wird je Person s.block: {Zeile: Eingabe} bzw. {runden: [[Ansage, Stiche], …]}; die Punkte rechnet summe() daraus. */
(() => {
  const h = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const knopf = (c, x, fn) => { const b = h('button', c, x); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const zahl = (v) => typeof v === 'number' && isFinite(v);
  const minus = (n) => String(n).replace('-', '−');

  /* Vorlage zum Spiel, mit den Zeilen der gewählten Erweiterungen; null, wenn ein Block nichts zu rechnen hätte */
  const vorlage = (cfg, spiel, erw) => {
    const v = ((cfg && cfg.vorlagen) || []).find((x) => x.spiele.includes(spiel));
    if (!v) return null;
    if (v.art === 'stiche') return v;
    const zeilen = v.zeilen.concat(...(erw || []).map((e) => (v.erw || {})[e] || []));
    return zeilen.length > 1 ? Object.assign({}, v, {zeilen}) : null;
  };

  /* Punkte einer Zelle ohne Bonus */
  const wert = (z, n) => {
    if (!zahl(n)) return 0;
    if (z.dreieck) return n > 0 ? -n * (n + 1) / 2 : 0;
    return (z.je ? Math.floor(n / z.je) : n) * (z.mal || 1);
  };
  /* Vergleich der größten Gebiete: zu zweit 2 / geteilt je 1; ab drei 3 und 1, geteilt je 2, ab drei Gleichen je 1 (dann nichts für Platz 2) */
  const bonus = (werte, i) => {
    if (werte.length < 2 || !(werte[i] > 0)) return 0;
    const max = Math.max(...werte.map((x) => x || 0)), oben = werte.filter((x) => x === max).length;
    if (werte.length === 2) return werte[i] === max ? (oben === 1 ? 2 : 1) : 0;
    if (werte[i] === max) return oben === 1 ? 3 : oben === 2 ? 2 : 1;
    if (oben > 1) return 0;
    const zweit = Math.max(...werte.filter((x) => x !== max).map((x) => x || 0));
    return werte[i] === zweit && werte.filter((x) => x === zweit).length === 1 ? 1 : 0;
  };
  const runde = (v, r) => (r && zahl(r[0]) && zahl(r[1]) ? (r[0] === r[1] ? v.richtig + v.stich * r[1] : -v.daneben * Math.abs(r[0] - r[1])) : null);
  /* Summen aller Personen; null = noch nichts eingetragen */
  const summen = (v, bloecke) => bloecke.map((b, i) => {
    if (!b) return null;
    if (v.art === 'stiche') { const p = (b.runden || []).map((r) => runde(v, r)).filter((x) => x !== null); return p.length ? p.reduce((a, x) => a + x, 0) : null; }
    if (!v.zeilen.some((z) => zahl(b[z.n]))) return null;
    return v.zeilen.reduce((a, z) => a + wert(z, b[z.n]) + (z.bonus ? bonus(bloecke.map((x) => (x || {})[z.n]), i) : 0), 0);
  });

  /* o: {vorlage, spiel, spieler: [{name, block}], avatar, merken(spielerBlöcke), fertig(punkte, bloecke), zu()} ; gibt das Element zurück */
  const oeffne = (o) => {
    const v = o.vorlage, namen = o.spieler.map((s) => s.name);
    const B = o.spieler.map((s) => JSON.parse(JSON.stringify(s.block || {})));
    const ov = h('div', 'pt-pass wb'); ov.setAttribute('role', 'group'); ov.setAttribute('aria-label', 'Wertungsblock');
    const top = h('div', 'pt-pass-top'), t = h('span', 'pt-pass-who'); t.append(h('b', null, o.spiel));
    const x = knopf('pt-iconbtn', '×', () => o.zu()); x.setAttribute('aria-label', 'Wertungsblock schließen');
    top.append(t, h('span', 'pt-pass-step', 'Wertungsblock'), x);
    const mitte = h('div', 'wb-mitte'), unten = h('div', 'wb-unten');
    const los = knopf('pt-btn pt-pass-go', 'Punkte übernehmen', () => {
      const s = summen(v, B), fehlt = namen.filter((_, i) => s[i] === null);
      if (fehlt.length) { hin.textContent = 'Noch nichts eingetragen bei: ' + fehlt.join(', '); hin.classList.add('is-warn'); return; }
      o.fertig(s, B);
    });
    const hin = h('p', 'pt-hint wb-hint'); hin.setAttribute('aria-live', 'polite');
    const geaendert = () => { hin.classList.remove('is-warn'); if (o.merken) o.merken(B); };
    const kopfzelle = (n) => { const th = h('th'); th.scope = 'col'; if (o.avatar) th.append(o.avatar(n)); th.append(h('span', null, n)); return th; };
    const fuss = (s) => {
      const max = Math.max(...s.filter(zahl)), tr = h('tr'); const th = h('th', null, 'Summe'); th.scope = 'row'; tr.append(th);
      s.forEach((n) => { const td = h('td', zahl(n) && n === max ? 'is-top' : '', zahl(n) ? minus(n) : '–'); tr.append(td); });
      const f = h('tfoot'); f.append(tr); return f;
    };
    ov.append(top, mitte, unten);
    ov.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); o.zu(); } });

    if (v.art === 'stiche') {
      const anzahl = v.runden[namen.length];
      if (!anzahl) { mitte.append(h('p', 'pt-hint', o.spiel + ' geht mit ' + Object.keys(v.runden).join(', ') + ' Personen. Eingetragen sind ' + namen.length + '.')); return ov; }
      B.forEach((b) => { b.runden = b.runden || []; });
      const voll = (r) => B.every((b) => runde(v, b.runden[r]) !== null);
      let r = 0; while (r < anzahl - 1 && voll(r)) r++;
      const zeichne = () => {
        const s = summen(v, B), kopf = h('div', 'wb-runde');
        const zur = knopf('pt-btn is-ghost is-sm', 'Zurück', () => { r--; zeichne(); }); zur.disabled = r === 0;
        const vor = knopf('pt-btn is-ghost is-sm', 'Weiter', () => { r++; zeichne(); }); vor.disabled = r === anzahl - 1;
        const tt = h('div'); tt.append(h('b', null, 'Runde ' + (r + 1)), h('small', null, 'von ' + anzahl + ' · ' + (r + 1) + (r ? ' Karten' : ' Karte')));
        kopf.append(zur, tt, vor);
        const liste = h('div', 'wb-stiche');
        namen.forEach((n, i) => {
          const zelle = B[i].runden[r] || [null, null], z = h('div', 'wb-person'), wer = h('div', 'wb-wer');
          const p = runde(v, zelle), pkt = h('small', p !== null && p < 0 ? 'is-minus' : '', p === null ? 'Stand ' + (zahl(s[i]) ? minus(s[i]) : 0) : (p > 0 ? '+' : '') + minus(p) + ' · Stand ' + minus(s[i]));
          wer.append(h('b', null, n), pkt); z.append(wer);
          ['Ansage', 'Stiche'].forEach((was, k) => {
            const st = h('div', 'wb-step'); st.append(h('span', null, was));
            const setze = (d) => { const c = (B[i].runden[r] || [null, null]).slice(); c[k] = c[k] === null ? (d > 0 ? 1 : 0) : Math.min(r + 1, Math.max(0, c[k] + d)); for (let q = 0; q < r; q++) if (!B[i].runden[q]) B[i].runden[q] = [null, null]; B[i].runden[r] = c; geaendert(); zeichne(); const f = liste2()[i * 4 + k * 2 + (d > 0 ? 1 : 0)]; if (f) f.focus(); };
            const a = knopf('', '−', () => setze(-1)), b = knopf('', '+', () => setze(1));
            a.setAttribute('aria-label', was + ' ' + n + ' weniger'); b.setAttribute('aria-label', was + ' ' + n + ' mehr');
            st.append(a, h('b', null, zelle[k] === null ? '–' : String(zelle[k])), b); z.append(st);
          });
          liste.append(z);
        });
        mitte.replaceChildren(kopf, liste);
        const st = B.map((b) => (b.runden[r] || [])[1]), sum = st.every(zahl) ? st.reduce((a, q) => a + q, 0) : null;
        hin.textContent = sum !== null && sum !== r + 1 ? 'Zusammen sind es ' + sum + ' Stiche, in dieser Runde gibt es aber ' + (r + 1) + '.' : 'Bei 0 einmal auf − tippen. Der Stand wird auf diesem Gerät gemerkt.';
        hin.classList.toggle('is-warn', sum !== null && sum !== r + 1);
      };
      const liste2 = () => mitte.querySelectorAll('.wb-step button');
      unten.append(hin, los); zeichne();
      return ov;
    }

    /* Tabelle mit Ziffernblock */
    let sel = [0, 0], buf = '', basis = 0, neu = true, neg = false;
    for (let i = 0; i < v.zeilen.length * namen.length; i++) { const z = [Math.floor(i / namen.length), i % namen.length]; if (!zahl(B[z[1]][v.zeilen[z[0]].n])) { sel = z; break; } }
    const waehle = (z, i) => { sel = [z, i]; buf = ''; basis = 0; neu = true; neg = false; zeichne(); };
    const schreib = () => { const k = v.zeilen[sel[0]].n; if (buf === '' && !basis) delete B[sel[1]][k]; else B[sel[1]][k] = basis + (neg ? -1 : 1) * Number(buf || 0); geaendert(); };
    const taste = (k) => {
      const name = v.zeilen[sel[0]].n, alt = B[sel[1]][name];
      if (k === 'weiter') { const i = sel[0] * namen.length + sel[1] + 1; if (!zahl(alt)) { B[sel[1]][name] = 0; geaendert(); } if (i < v.zeilen.length * namen.length) waehle(Math.floor(i / namen.length), i % namen.length); else { zeichne(); los.focus(); } return; }
      if (/\d/.test(k)) { if (neu) { basis = 0; buf = ''; } buf = (buf + k).replace(/^0+(?=\d)/, '').slice(0, 3); neu = false; }
      else if (k === '+') { basis = zahl(alt) ? alt : 0; buf = ''; neg = false; neu = false; zeichne(); return; }
      else if (k === '±') { if (buf === '' && zahl(alt)) { B[sel[1]][name] = -alt; geaendert(); zeichne(); return; } neg = !neg; neu = false; }
      else if (k === '⌫') { if (neu || buf === '') { basis = 0; buf = ''; neg = false; } else buf = buf.slice(0, -1); neu = false; }
      schreib(); zeichne();
    };
    const pad = h('div', 'wb-pad'), wer = h('div', 'wb-padkopf');
    [['7'], ['8'], ['9'], ['⌫', 'Löschen'], ['4'], ['5'], ['6'], ['+', 'Dazuzählen'], ['1'], ['2'], ['3'], ['±', 'Vorzeichen'], ['0'], ['weiter', '']].forEach(([k, l]) => { const b = knopf(k === 'weiter' ? 'is-weiter' : /\d/.test(k) ? '' : 'is-op', k === 'weiter' ? 'Weiter' : k, () => taste(k)); b.dataset.k = k; if (l) b.setAttribute('aria-label', l); pad.append(b); });
    ov.addEventListener('keydown', (e) => { if (e.target.closest('.pt-pass-go, .pt-iconbtn') && e.key === 'Enter') return; const k = e.key === 'Enter' ? 'weiter' : e.key === 'Backspace' ? '⌫' : e.key === '-' ? '±' : e.key; if (/^(\d|\+|±|⌫|weiter)$/.test(k)) { e.preventDefault(); taste(k); } });
    const zeichne = () => {
      const s = summen(v, B), tab = h('table', 'wb-tab'), hd = h('thead'), hr = h('tr'), tb = h('tbody'); hr.append(h('td')); namen.forEach((n) => hr.append(kopfzelle(n))); hd.append(hr);
      v.zeilen.forEach((z, zi) => {
        const tr = h('tr'), th = h('th', null, z.n); th.scope = 'row'; tr.append(th);
        namen.forEach((n, i) => {
          const e = B[i][z.n], da = zahl(e), w = da ? wert(z, e) : 0, bo = da && z.bonus ? bonus(B.map((q) => q[z.n]), i) : 0, td = h('td');
          const c = knopf('wb-zelle' + (da ? '' : ' is-leer') + (zi === sel[0] && i === sel[1] ? ' is-sel' : ''), null, () => waehle(zi, i));
          c.append(h('b', null, da ? minus(e) : '·'));
          if (da && (bo || w !== e)) c.append(h('small', null, bo ? '+' + bo : '= ' + minus(w)));
          c.setAttribute('aria-label', z.n + ' ' + n + ': ' + (da ? e : 'leer')); td.append(c); tr.append(td);
        });
        tb.append(tr);
      });
      tab.append(hd, tb, fuss(s));
      const y = mitte.scrollTop; mitte.replaceChildren(tab); mitte.scrollTop = y;
      const c = mitte.querySelector('.is-sel'); if (c) c.scrollIntoView({block: 'nearest', inline: 'nearest'});
      const z = v.zeilen[sel[0]]; wer.replaceChildren(h('b', null, namen[sel[1]] + ' · ' + z.n), h('small', null, z.h || (z.mal ? '' : 'Punkte eingeben')));
      if (!hin.classList.contains('is-warn')) hin.textContent = v.hinweis || '';
      hin.hidden = !hin.textContent;
    };
    unten.append(wer, pad, hin, los); zeichne();
    return ov;
  };

  window.SpieleregalWertung = {vorlage, summen, oeffne};
})();

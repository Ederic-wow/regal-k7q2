/* Spieleregal: digitaler Würfel (W6 und W20) für alle, Knopf oben neben den Einstellungen.
   Zufall aus crypto.getRandomValues (ohne Verzerrung), letzte Wahl wird auf dem Gerät gemerkt. */
(function () {
  'use strict';
  const KEY = 'spieleregal-wuerfel';
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const roll = (n) => {
    const lim = Math.floor(0x100000000 / n) * n; const a = new Uint32Array(1);
    do crypto.getRandomValues(a); while (a[0] >= lim);
    return (a[0] % n) + 1;
  };
  const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return {seiten: s.seiten === 20 ? 20 : 6, anzahl: Math.min(6, Math.max(1, Number(s.anzahl) || 1))}; } catch (e) { return {seiten: 6, anzahl: 1}; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* privat-Modus */ } };
  const PIPS = {1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};
  const face = (seiten, v) => {
    const d = h('span', 'wf-die ' + (seiten === 6 ? 'is-w6' : 'is-w20'));
    if (seiten === 6) { for (let i = 1; i <= 9; i++) { const p = h('i'); if (PIPS[v].includes(i)) p.className = 'on'; d.append(p); } d.setAttribute('aria-label', String(v)); }
    else { d.append(h('b', null, String(v))); if (v === 20) d.classList.add('is-max'); if (v === 1) d.classList.add('is-min'); }
    return d;
  };

  let dlg = null;
  const open = () => {
    if (dlg) { dlg.showModal(); return; }
    const st = load();
    dlg = h('dialog', 'pt-dlg wf-dlg'); dlg.setAttribute('aria-labelledby', 'wf-t');
    const f = h('div', 'pt-form');
    const top = h('div', 'pt-dlg-head');
    const t = h('h2', 'pt-dlg-t', 'Würfel'); t.id = 'wf-t';
    const x = h('button', 'pt-iconbtn'); x.type = 'button'; x.setAttribute('aria-label', 'Schließen'); x.textContent = '✕'; x.addEventListener('click', () => dlg.close());
    top.append(t, x);

    const seg = h('div', 'pt-seg wf-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Würfelart');
    const b6 = h('button', null, 'W6 · sechsseitig'), b20 = h('button', null, 'W20 · zwanzigseitig');
    const cnt = h('div', 'wf-cnt');
    const minus = h('button', 'pt-iconbtn', '−'), plus = h('button', 'pt-iconbtn', '+'), cv = h('b', 'wf-cnt-v');
    minus.setAttribute('aria-label', 'Ein Würfel weniger'); plus.setAttribute('aria-label', 'Ein Würfel mehr');
    cnt.append(h('span', 'pt-label', 'Anzahl'), minus, cv, plus);
    const tray = h('button', 'wf-tray'); tray.type = 'button'; tray.setAttribute('aria-label', 'Würfeln');
    const sum = h('p', 'wf-sum'); sum.setAttribute('aria-live', 'polite');
    const go = h('button', 'pt-btn wf-go', 'Würfeln');
    [b6, b20, minus, plus, go].forEach((b) => { b.type = 'button'; });

    const draw = (vals) => {
      b6.setAttribute('aria-pressed', String(st.seiten === 6)); b20.setAttribute('aria-pressed', String(st.seiten === 20));
      cv.textContent = String(st.anzahl); minus.disabled = st.anzahl <= 1; plus.disabled = st.anzahl >= 6;
      tray.replaceChildren(...(vals || Array(st.anzahl).fill(null)).map((v) => (v ? face(st.seiten, v) : h('span', 'wf-die is-empty ' + (st.seiten === 6 ? 'is-w6' : 'is-w20'), '?'))));
    };
    let busy = false;
    const doRoll = () => {
      if (busy) return; busy = true;
      if (navigator.vibrate) navigator.vibrate(25);
      const end = Array.from({length: st.anzahl}, () => roll(st.seiten));
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      let k = 0; const steps = still ? 0 : 7;
      tray.classList.add('is-rolling'); sum.textContent = '';
      const tick = () => {
        if (k < steps) { draw(end.map(() => roll(st.seiten))); k++; setTimeout(tick, 55 + k * 12); return; }
        tray.classList.remove('is-rolling'); draw(end);
        const total = end.reduce((a, b) => a + b, 0);
        sum.textContent = st.anzahl > 1 ? 'Summe ' + total + ' (' + end.join(' + ') + ')' : (st.seiten === 20 && end[0] === 20 ? 'Volltreffer: 20!' : st.seiten === 20 && end[0] === 1 ? 'Autsch: 1' : 'Gewürfelt: ' + total);
        busy = false;
      };
      tick();
    };
    b6.addEventListener('click', () => { st.seiten = 6; save(st); sum.textContent = ''; draw(); });
    b20.addEventListener('click', () => { st.seiten = 20; save(st); sum.textContent = ''; draw(); });
    minus.addEventListener('click', () => { st.anzahl = Math.max(1, st.anzahl - 1); save(st); sum.textContent = ''; draw(); });
    plus.addEventListener('click', () => { st.anzahl = Math.min(6, st.anzahl + 1); save(st); sum.textContent = ''; draw(); });
    go.addEventListener('click', doRoll); tray.addEventListener('click', doRoll);
    seg.append(b6, b20);
    f.append(top, seg, cnt, tray, sum, go);
    dlg.append(f); document.body.append(dlg);
    draw(); dlg.showModal();
  };

  const mount = () => {
    const top = document.getElementById('sr-top'); const set = document.getElementById('sr-settings');
    if (!top || document.getElementById('sr-dice')) return;
    const b = h('button', 'sr-top-btn'); b.type = 'button'; b.id = 'sr-dice'; b.setAttribute('aria-label', 'Würfel');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="9" cy="9" r=".9" fill="currentColor"/><circle cx="15" cy="15" r=".9" fill="currentColor"/><circle cx="15" cy="9" r=".9" fill="currentColor"/><circle cx="9" cy="15" r=".9" fill="currentColor"/></svg>';
    b.addEventListener('click', open);
    if (set) set.before(b); else top.append(b);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  window.SpieleregalWuerfel = {open, roll};
})();

/* Spieleregal: digitaler Würfel (W6 und W20) für alle, Knopf oben neben den Einstellungen.
   Zufall aus crypto.getRandomValues (ohne Verzerrung), letzte Wahl wird auf dem Gerät gemerkt.
   Optik: echte 3D-Körper (Würfel, Ikosaeder) aus CSS-3D-Flächen, Licht je Fläche live berechnet,
   grünes Glas mit Goldzahlen (durchscheinend, Rückseiten sichtbar, Licht im Inneren). Der Wurf rollt den Körper, bis die gewürfelte Fläche nach vorn zeigt.
   Vorher-Stand (flache Würfel): src\wuerfel.vor-optik.js / .css; vor dem D20-Ausbau: src\wuerfel.vor-d20plus.js / .css; Harz-Look vor dem Glas: src\wuerfel.vor-glas.js / .css */
(function () {
  'use strict';
  const KEY = 'spieleregal-wuerfel';
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const roll = (n) => {
    const lim = Math.floor(0x100000000 / n) * n; const a = new Uint32Array(1);
    do crypto.getRandomValues(a); while (a[0] >= lim);
    return (a[0] % n) + 1;
  };
  const rnd = () => roll(1000000) / 1000000;
  const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); return {seiten: s.seiten === 20 ? 20 : 6, anzahl: Math.min(6, Math.max(1, Number(s.anzahl) || 1))}; } catch (e) { return {seiten: 6, anzahl: 1}; } };
  const save = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* privat-Modus */ } };
  const PIPS = {1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};

  /* ---------- Vektor- und Matrixrechnung (3×3, Zeilen) ---------- */
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => mul(a, 1 / Math.hypot(a[0], a[1], a[2]));
  const mm = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const mv = (M, v) => M.map((r) => dot(r, v));
  const cols = (a, b, c) => [[a[0], b[0], c[0]], [a[1], b[1], c[1]], [a[2], b[2], c[2]]];
  const tr = (M) => [[M[0][0], M[1][0], M[2][0]], [M[0][1], M[1][1], M[2][1]], [M[0][2], M[1][2], M[2][2]]];
  const axisRot = (ax, ang) => {
    const [x, y, z] = norm(ax), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
    return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
  };
  const css3 = (M, o) => 'matrix3d(' + [M[0][0], M[1][0], M[2][0], 0, M[0][1], M[1][1], M[2][1], 0, M[0][2], M[1][2], M[2][2], 0, o ? o[0] : 0, o ? o[1] : 0, o ? o[2] : 0, 1].map((x) => +x.toFixed(5)).join(',') + ')';

  /* ---------- Körper: Flächen mit Normalen, „oben“-Richtung und Zahl ---------- */
  const PHI = (1 + Math.sqrt(5)) / 2;
  const icosa = (() => {
    const V = [];
    for (const a of [-1, 1]) for (const b of [-PHI, PHI]) V.push([0, a, b], [a, b, 0], [b, 0, a]);
    const F = [];
    for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
      const e = (p, q) => Math.abs(Math.hypot(...sub(V[p], V[q])) - 2) < 1e-6;
      if (e(i, j) && e(j, k) && e(i, k)) F.push([V[i], V[j], V[k]]);
    }
    /* Zahlen: Gegenüberliegende Flächen ergeben zusammen 21 */
    const cen = F.map((f) => mul(add(add(f[0], f[1]), f[2]), 1 / 3));
    const num = new Array(F.length).fill(0); let k = 1;
    cen.forEach((c, i) => {
      if (num[i]) return;
      const j = cen.findIndex((d) => Math.hypot(...add(c, d)) < 1e-6);
      num[i] = k; num[j] = 21 - k; k++;
    });
    return F.map((f, i) => ({v: f, c: cen[i], num: num[i]}));
  })();

  /* Goldflocken im Harz: feste Lage je Fläche (wie eingegossen), funkeln mit dem Glanzpunkt */
  const flake = (i, k) => { const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const buildD20 = (wrap, s) => {
    /* Kantenlänge 2·s px */
    const W = 2 * s, H = W * Math.sqrt(3) / 2;
    return icosa.map((f, i) => {
      let [A, B, C] = f.v.map((p) => mul(p, s));
      let ex = mul(sub(B, C), 1 / W);
      let o = sub(A, mul(ex, W / 2)), ey = mul(sub(C, o), 1 / H);
      if (dot(cross(ex, ey), f.c) < 0) { [B, C] = [C, B]; ex = mul(sub(B, C), 1 / W); o = sub(A, mul(ex, W / 2)); ey = mul(sub(C, o), 1 / H); }
      const n = norm(f.c);
      const el = h('div', 'wf-f is-tri');
      el.style.width = W + 'px'; el.style.height = H + 'px';
      el.style.transform = css3(cols(ex, ey, n), o);
      for (let k = 0; k < 3; k++) {
        /* Punkt sicher im Dreieck: y 30–88 %, x innerhalb der Breite auf dieser Höhe */
        const y = 30 + flake(i, k) * 58, half = (y / 100) * 50 * 0.8;
        el.style.setProperty('--g' + k, (50 + (flake(i, k + 7) * 2 - 1) * half).toFixed(1) + '% ' + y.toFixed(1) + '%');
      }
      const b = h('b', f.num === 6 || f.num === 9 ? 'is-u' : null, String(f.num));
      el.append(b);
      wrap.append(el);
      return {el, n, up: norm(sub(A, mul(f.c, s))), num: f.num};
    });
  };
  const buildD6 = (wrap) => {
    const s = 30;
    const SIDES = [[[1, 0, 0], 1], [[-1, 0, 0], 6], [[0, -1, 0], 2], [[0, 1, 0], 5], [[0, 0, 1], 3], [[0, 0, -1], 4]];
    return SIDES.map(([n, v]) => {
      const u = Math.abs(n[1]) ? [0, 0, n[1] > 0 ? -1 : 1] : [0, -1, 0];
      const r = cross(n, u);
      const A = mul(add(sub(n, r), u), s), B = mul(add(add(n, r), u), s), C = mul(sub(sub(n, r), u), s);
      const ex = mul(sub(B, A), 1 / (2 * s)), ey = mul(sub(C, A), 1 / (2 * s));
      const el = h('div', 'wf-f is-sq');
      el.style.width = el.style.height = 2 * s + 'px';
      el.style.transform = css3(cols(ex, ey, n), A);
      for (let i = 1; i <= 9; i++) { const p = h('i'); if (PIPS[v].includes(i)) p.className = 'on'; el.append(p); }
      wrap.append(el);
      return {el, n, up: u, num: v};
    });
  };

  /* Licht von oben links vorn, Glanzpunkt über den Halbvektor */
  const L = norm([-0.45, -0.7, 1]), HV = norm(add(L, [0, 0, 1]));
  const shade = (faces, R) => {
    /* Glas: Rückseiten bleiben sichtbar (durchscheinend, dunkler, Zahlen nur schwach gespiegelt) */
    for (const f of faces) {
      const rn = mv(R, f.n);
      const back = rn[2] < 0;
      if (back !== f.back) { f.back = back; f.el.classList.toggle('is-back', back); }
      const d = Math.max(0, dot(back ? mul(rn, -1) : rn, L));
      f.el.style.setProperty('--l', (0.32 + 0.68 * d).toFixed(3));
      f.el.style.setProperty('--s', back ? '0' : Math.pow(Math.max(0, dot(rn, HV)), 24).toFixed(3));
    }
  };
  /* Drehung, die Fläche f nach vorn (leicht geneigt) und ihre Oberkante nach oben bringt */
  const faceFront = (f, tilt) => {
    const t = norm(tilt);
    const upS = norm(sub([0, -1, 0], mul(t, dot([0, -1, 0], t))));
    const S = cols(f.n, f.up, cross(f.n, f.up)), T = cols(t, upS, cross(t, upS));
    return mm(T, tr(S));
  };

  /* ---------- WebGL-Glaswürfel (wuerfel-gl.js + three/), wird beim ersten Öffnen nachgeladen ---------- */
  let GL = null, glTried = false;
  const cssOnly = () => { try { return localStorage.getItem('spieleregal-wuerfel-css') === '1'; } catch (e) { return false; } };
  const loadGL = (cb) => {
    if (glTried || cssOnly()) return; glTried = true;
    import('./wuerfel-gl.js').then((m) => { if (m.ok) { GL = m; cb(); } }).catch(() => { /* kein WebGL/offline ohne Cache: CSS-Würfel bleibt */ });
  };
  const d6Faces = () => [[[1, 0, 0], 1], [[-1, 0, 0], 6], [[0, -1, 0], 2], [[0, 1, 0], 5], [[0, 0, 1], 3], [[0, 0, -1], 4]]
    .map(([n, v]) => ({n, up: Math.abs(n[1]) ? [0, 0, n[1] > 0 ? -1 : 1] : [0, -1, 0], num: v}));
  const d20Faces = () => icosa.map((f) => ({n: norm(f.c), up: norm(sub(f.v[0], f.c)), num: f.num}));
  const TILT = {6: [-0.5, -0.62, 1], 20: [-0.16, -0.24, 1]};
  /* Test: Beschriftung jeder Fläche steht nach dem Wurf aufrecht und ungespiegelt (rechts = rechts, oben = oben) */
  const glCheck = () => {
    if (!GL) return null;
    let bad = 0;
    for (const seiten of [6, 20]) {
      const faces = seiten === 6 ? d6Faces() : d20Faces();
      for (const a of GL.axes(seiten, seiten === 6 ? d6Faces() : icosa)) {
        const R = faceFront(faces.find((f) => f.num === a.num), TILT[seiten]);
        const u = mv(R, a.u), w = mv(R, a.w);
        if (!(u[0] > 0.5 && w[1] < -0.5)) bad++;
      }
    }
    return bad;
  };

  /* Volltreffer: Goldfunken fliegen aus der Mitte */
  const burst = (d) => {
    const b = h('span', 'wf-burst');
    for (let i = 0; i < 16; i++) {
      const sp = h('i');
      sp.style.setProperty('--a', (i * 22.5 + roll(14)) + 'deg');
      sp.style.setProperty('--r', (58 + roll(34)) + 'px');
      sp.style.setProperty('--d', (roll(120) - 1) + 'ms');
      b.append(sp);
    }
    d.append(b);
    setTimeout(() => b.remove(), 1400);
  };

  const makeDie = (seiten, solo) => {
    const d = h('span', 'wf-die ' + (seiten === 6 ? 'is-w6' : 'is-w20') + (solo ? ' is-solo' : ''));
    const body = h('span', 'wf-3d');
    const shadow = h('span', 'wf-shadow');
    const core = h('span', 'wf-core'); /* Licht im Inneren, scheint durch die Glasflächen */
    const s = seiten === 6 ? 30 : solo ? 34 : 25;
    let gl = null, faces;
    if (GL) {
      try {
        const big = seiten === 20 && solo;
        gl = GL.create(d, seiten, seiten === 6 ? d6Faces() : icosa, s, big ? 156 : 110, big ? 166 : 118);
        d.classList.add('is-gl'); d.append(shadow, gl.canvas);
        faces = seiten === 6 ? d6Faces() : d20Faces();
      } catch (e) { gl = null; }
    }
    if (!gl) { d.append(shadow, core, body); faces = seiten === 6 ? buildD6(body) : buildD20(body, s); }
    const tilt = TILT[seiten];
    let R = faceFront(faces.find((f) => f.num === seiten), tilt), anim = 0;
    const apply = (M, hop) => {
      if (gl) gl.draw(M, hop);
      else {
        body.style.transform = (hop ? 'translateY(' + (-hop).toFixed(1) + 'px) ' : '') + css3(M); shade(faces, M);
        core.style.translate = '0 ' + (-(hop || 0)).toFixed(1) + 'px';
      }
      /* Schatten bleibt am Boden: kleiner und blasser, je höher der Würfel springt */
      const k = Math.min(1, (hop || 0) / 40);
      shadow.style.transform = 'translateX(-50%) scale(' + (1 - 0.45 * k).toFixed(3) + ')'; shadow.style.opacity = (1 - 0.6 * k).toFixed(3);
    };
    apply(R);
    d.classList.add('is-idle');
    d.setAttribute('aria-label', 'noch nicht gewürfelt');
    const rollTo = (v, ms, done) => {
      cancelAnimationFrame(anim);
      d.classList.remove('is-idle', 'is-max', 'is-min', 'is-land');
      d.dataset.v = String(v);
      d.setAttribute('aria-label', String(v));
      const R1 = faceFront(faces.find((f) => f.num === v), tilt);
      const fin = () => {
        R = R1; apply(R1);
        if (ms) { void d.offsetWidth; d.classList.add('is-land'); if (gl) gl.zap(seiten === 20 && v === 20); }
        if (seiten === 20 && v === 20) { d.classList.add('is-max'); if (ms) burst(d); }
        if (seiten === 20 && v === 1) d.classList.add('is-min');
        if (done) done();
      };
      if (!ms) { fin(); return; }
      const axis = norm([rnd() - 0.5, rnd() - 0.5, (rnd() - 0.5) * 0.6]);
      const ang = Math.PI * (3 + rnd() * 2);
      const t0 = performance.now();
      const step = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        if (t >= 1) { fin(); return; }
        const e = 1 - Math.pow(1 - t, 3);
        const hop = Math.abs(Math.sin(t * Math.PI * 2.2)) * (seiten === 20 ? 30 : 22) * (1 - t);
        apply(mm(axisRot(axis, ang * (1 - e)), R1), hop);
        anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    };
    return {el: d, rollTo, dispose: () => { cancelAnimationFrame(anim); if (gl) { gl.dispose(); gl = null; } }};
  };

  let dlg = null, redraw = null;
  const open = () => {
    if (dlg) { dlg.showModal(); loadGL(() => { if (redraw) redraw(); }); return; }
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

    let dice = [], busy = false;
    const draw = () => {
      busy = false; tray.classList.remove('is-rolling'); /* Wechsel mitten im Wurf: der Wurf zählt nicht mehr */
      b6.setAttribute('aria-pressed', String(st.seiten === 6)); b20.setAttribute('aria-pressed', String(st.seiten === 20));
      cv.textContent = String(st.anzahl); minus.disabled = st.anzahl <= 1; plus.disabled = st.anzahl >= 6;
      dice.forEach((x) => x.dispose());
      dice = Array.from({length: st.anzahl}, () => makeDie(st.seiten, st.anzahl === 1));
      tray.classList.toggle('is-many', st.anzahl > 3);
      tray.replaceChildren(...dice.map((d) => d.el));
    };
    const doRoll = () => {
      if (busy) return; busy = true;
      if (navigator.vibrate) navigator.vibrate(25);
      const end = dice.map(() => roll(st.seiten));
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      tray.classList.add('is-rolling'); sum.textContent = '';
      let left = dice.length;
      const done = () => {
        if (--left) return;
        tray.classList.remove('is-rolling');
        const total = end.reduce((a, b) => a + b, 0);
        sum.textContent = st.anzahl > 1 ? 'Summe ' + total + ' (' + end.join(' + ') + ')' : (st.seiten === 20 && end[0] === 20 ? 'Volltreffer: 20!' : st.seiten === 20 && end[0] === 1 ? 'Autsch: 1' : 'Gewürfelt: ' + total);
        if (navigator.vibrate) navigator.vibrate(12);
        busy = false;
      };
      dice.forEach((d, i) => d.rollTo(end[i], still ? 0 : 950 + i * 90 + roll(200), done));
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
    redraw = () => { if (!busy) { sum.textContent = ''; draw(); } };
    loadGL(redraw);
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
  window.SpieleregalWuerfel = {open, roll, _icosa: icosa, _glCheck: glCheck, _gl: () => !!GL};
})();

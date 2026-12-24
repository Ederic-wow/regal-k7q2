/* Spieleregal: Foto einer Schachtel aufnehmen oder auswählen, die vier Ecken antippen, Vorderseite gerade ziehen.
   Alles passiert auf dem Gerät; zurück kommt ein kleines JPEG ohne Aufnahmedaten (Ort, Zeit, Gerät), das aenderungen.js verschlüsselt ablegt. */
(() => {
  'use strict';
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const knopf = (cls, text, fn) => { const b = h('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const klemm = (v, a, b) => Math.max(a, Math.min(b, v));
  const mk = (w, hh) => { const c = h('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
  const QUELLE = 1800, ZIEL = 900;

  /* p: vier Punkte in px (oben links, oben rechts, unten rechts, unten links) */
  const konvex = (p) => p.every((a, i) => { const b = p[(i + 1) % 4], c = p[(i + 2) % 4]; return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0; });
  const lang = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  /* Seitenverhältnis Breite/Höhe der echten Schachtel: aus der Perspektive berechnet, sonst Mittel der Kanten */
  const verhaeltnis = (p, w, hh) => {
    const einfach = (lang(p[0], p[1]) + lang(p[3], p[2])) / (lang(p[0], p[3]) + lang(p[1], p[2])), s = Math.max(w, hh);
    const m = [p[0], p[1], p[3], p[2]].map((q) => [(q.x - w / 2) / s, (q.y - hh / 2) / s, 1]);
    const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mal = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const c14 = kreuz(m[0], m[3]), k2 = mal(c14, m[2]) / mal(kreuz(m[1], m[3]), m[2]), k3 = mal(c14, m[1]) / mal(kreuz(m[2], m[3]), m[1]);
    const n2 = m[1].map((v, i) => k2 * v - m[0][i]), n3 = m[2].map((v, i) => k3 * v - m[0][i]);
    /* Brennweite: aus den Fluchtpunkten; nur in eine Richtung gekippt ist sie nicht messbar, dann die einer üblichen Handykamera */
    let f2 = .6;
    if (Math.abs(n2[2]) > .06 && Math.abs(n3[2]) > .06) { const x = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]); if (x > .3 && x < 9) f2 = x; }
    let r = Math.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2));
    if (!(r > einfach * .75 && r < einfach * 1.33)) r = einfach;
    return Math.abs(r - 1) < .035 ? 1 : klemm(r, .3, 3.3);
  };
  const gerade = (quelle, p, ziel) => {
    const sw = quelle.width, sh = quelle.height, r = verhaeltnis(p, sw, sh);
    const S = quelle.getContext('2d').getImageData(0, 0, sw, sh).data;
    const kante = Math.min(ziel, Math.max(lang(p[0], p[1]), lang(p[1], p[2]), lang(p[2], p[3]), lang(p[3], p[0])));
    const W = Math.max(8, Math.round(r >= 1 ? kante : kante * r)), H = Math.max(8, Math.round(r >= 1 ? kante / r : kante));
    const c = mk(W, H), g = c.getContext('2d'), O = g.createImageData(W, H), o = O.data;
    const [{x: x0, y: y0}, {x: x1, y: y1}, {x: x2, y: y2}, {x: x3, y: y3}] = p;
    const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, N = dx1 * dy2 - dx2 * dy1;
    const G = (sx * dy2 - dx2 * sy) / N, K = (dx1 * sy - sx * dy1) / N, a = x1 - x0 + G * x1, b = x3 - x0 + K * x3, d = y1 - y0 + G * y1, f = y3 - y0 + K * y3;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const u = (x + .5) / W, v = (y + .5) / H, q = G * u + K * v + 1;
      const X = klemm((a * u + b * v + x0) / q, 0, sw - 1.01), Y = klemm((d * u + f * v + y0) / q, 0, sh - 1.01), xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi;
      const l = (yi * sw + xi) * 4, k = l + (yi < sh - 1 ? sw * 4 : 0), e = xi < sw - 1 ? 4 : 0;
      for (let j = 0; j < 3; j++) o[i + j] = (S[l + j] * (1 - fx) + S[l + e + j] * fx) * (1 - fy) + (S[k + j] * (1 - fx) + S[k + e + j] * fx) * fy;
      o[i + 3] = 255;
    }
    g.putImageData(O, 0, 0);
    return c;
  };

  const oeffneBild = (datei) => new Promise((ok, nein) => {
    const url = URL.createObjectURL(datei), i = new Image();
    i.onload = () => {
      const k = Math.min(1, QUELLE / Math.max(i.naturalWidth, i.naturalHeight)), c = mk(i.naturalWidth * k, i.naturalHeight * k), g = c.getContext('2d', {willReadFrequently: true});
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c);
    };
    i.onerror = () => { URL.revokeObjectURL(url); nein(new Error('Bild')); };
    i.src = url;
  });

  /* Dialog mit den vier Ecken; liefert {bytes, url} oder null bei Abbruch */
  const ecken = async (datei) => {
    let bild = await oeffneBild(datei), p = [], aktiv = -1, versatz = {x: 0, y: 0}, fertig = null, erg = null, gesetzt = new Set(), sortiert = false;
    const anfang = () => { gesetzt.clear(); sortiert = false; const w = bild.width, hh = bild.height; p = [[.12, .12], [.88, .12], [.88, .88], [.12, .88]].map(([x, y]) => ({x: x * w, y: y * hh})); };
    anfang();
    const d = h('dialog', 'pt-dlg fo-dlg'); d.setAttribute('aria-labelledby', 'fo-t');
    const w = h('div', 'pt-form'), top = h('div', 'pt-dlg-head'), t = h('h2', 'pt-dlg-t', 'Ecken antippen'); t.id = 'fo-t';
    const x = knopf('pt-iconbtn', '✕', () => d.close()); x.setAttribute('aria-label', 'Abbrechen'); top.append(t, x);
    const hin = h('p', 'pt-box-s', 'Tippe auf die vier Ecken der Vorderseite. Die Punkte lassen sich auch ziehen.');
    const flaeche = h('div', 'fo-bild'), cv = h('canvas'); cv.id = 'fo-cv'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'Foto mit vier Eckpunkten'); flaeche.append(cv);
    const vor = h('div', 'fo-vor'), vorC = h('span', 'fo-vor-c'); vor.append(h('span', 'pt-label', 'So wird es'), vorC);
    const dreh = knopf('pt-btn is-ghost is-sm', 'Drehen', () => {
      const n = mk(bild.height, bild.width), g = n.getContext('2d', {willReadFrequently: true}); g.translate(n.width, 0); g.rotate(Math.PI / 2); g.drawImage(bild, 0, 0); bild = n; anfang(); passe(); vorschau();
    }); dreh.id = 'fo-dreh';
    const msg = h('p', 'pt-msg', 'Die Ecken liegen noch durcheinander.'); msg.hidden = true; msg.setAttribute('role', 'alert');
    const foot = h('div', 'pt-dlg-foot'), ja = knopf('pt-btn', 'Übernehmen', async () => {
      if (!konvex(p)) return;
      ja.disabled = true;
      const c = gerade(bild, p, ZIEL), blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', .86));
      if (!blob) { ja.disabled = false; return; }
      erg = {bytes: new Uint8Array(await blob.arrayBuffer()), url: URL.createObjectURL(blob)}; d.close();
    }); ja.id = 'fo-ok';
    foot.append(dreh, h('span', 'pt-spacer'), ja);
    let k = 1, dpr = 1;
    const male = () => {
      const g = cv.getContext('2d'), P = p.map((q) => ({x: q.x * k, y: q.y * k})), B = bild.width * k, H = bild.height * k;
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(bild, 0, 0, B, H);
      const bahn = () => { g.moveTo(P[0].x, P[0].y); P.slice(1).forEach((q) => g.lineTo(q.x, q.y)); g.closePath(); };
      g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.rect(0, 0, B, H); bahn(); g.fill('evenodd');
      g.lineWidth = 2; g.strokeStyle = konvex(p) ? '#fff' : '#ff6b5e'; g.beginPath(); bahn(); g.stroke();
      P.forEach((q, i) => { g.beginPath(); g.arc(q.x, q.y, i === aktiv ? 13 : 10, 0, 7); g.fillStyle = 'rgba(37,125,224,.55)'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); g.beginPath(); g.arc(q.x, q.y, 1.8, 0, 7); g.fillStyle = '#fff'; g.fill(); });
      if (aktiv >= 0) { /* Lupe: der Finger verdeckt die Ecke */
        const R = Math.min(56, B * .22), q = P[aktiv], lx = q.x < B / 2 ? B - R - 8 : R + 8, ly = q.y < H / 2 && H > 4 * R ? H - R - 8 : R + 8, z = 2.6;
        g.save(); g.beginPath(); g.arc(lx, ly, R, 0, 7); g.clip(); g.fillStyle = '#222'; g.fillRect(lx - R, ly - R, 2 * R, 2 * R);
        g.drawImage(bild, lx - q.x * z, ly - q.y * z, B * z, H * z); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(lx - 12, ly); g.lineTo(lx + 12, ly); g.moveTo(lx, ly - 12); g.lineTo(lx, ly + 12); g.stroke(); g.restore();
        g.beginPath(); g.arc(lx, ly, R, 0, 7); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
      }
    };
    const passe = () => {
      const B = flaeche.clientWidth || 300, H = Math.max(200, Math.min(innerHeight * .5, 560));
      k = Math.min(B / bild.width, H / bild.height); dpr = Math.min(3, devicePixelRatio || 1);
      cv.width = Math.round(bild.width * k * dpr); cv.height = Math.round(bild.height * k * dpr); cv.style.width = bild.width * k + 'px'; cv.style.height = bild.height * k + 'px'; male();
    };
    const vorschau = () => { const ok = konvex(p); msg.hidden = ok; msg.textContent = gesetzt.size < 4 ? 'Tippe noch die übrigen Ecken an.' : 'Die Ecken liegen noch durcheinander.'; ja.disabled = !ok; if (ok) { const c = gerade(bild, p, 220); c.className = 'fo-mini'; vorC.replaceChildren(c); } };
    const ort = (ev) => { const r = cv.getBoundingClientRect(); return {x: (ev.clientX - r.left) / k, y: (ev.clientY - r.top) / k}; };
    const setze = (q) => { p[aktiv] = {x: klemm(q.x + versatz.x, 0, bild.width - 1), y: klemm(q.y + versatz.y, 0, bild.height - 1)}; male(); };
    cv.addEventListener('pointerdown', (ev) => {
      if (aktiv >= 0) return;
      ev.preventDefault();
      const q = ort(ev), nah = (l) => l.reduce((a, b) => (lang(p[b], q) < lang(p[a], q) ? b : a)), alle = [0, 1, 2, 3], frei = alle.filter((i) => !gesetzt.has(i));
      let n = nah(alle); if (lang(p[n], q) * k >= 26 && frei.length) n = nah(frei); /* schon gesetzte Ecken bleiben, bis alle vier dran waren */
      aktiv = n; versatz = lang(p[n], q) * k < 26 ? {x: p[n].x - q.x, y: p[n].y - q.y} : {x: 0, y: 0}; /* Punkt getroffen: ziehen ohne Sprung; sonst springt der nächste Punkt hierher */
      try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* künstliche Zeiger im Test */ }
      start = q; gezogen = false; setze(q);
    });
    cv.addEventListener('pointermove', (ev) => { if (aktiv < 0) return; const q = ort(ev); if (lang(q, start) * k > 5) gezogen = true; if (gezogen) setze(q); });
    let start = {x: 0, y: 0}, gezogen = false;
    const los = () => { if (aktiv < 0) return; if (!gezogen) { versatz = {x: 0, y: 0}; setze(start); } /* nur angetippt: genau dorthin */ 
      gesetzt.add(aktiv); aktiv = -1;
      if (gesetzt.size === 4 && !sortiert) ordne();
      male(); vorschau();
    };
    /* Reihenfolge beim Antippen ist egal: im Uhrzeigersinn sortieren, oben links zuerst */
    const ordne = () => {
      sortiert = true;
      const mx = p.reduce((s, q) => s + q.x, 0) / 4, my = p.reduce((s, q) => s + q.y, 0) / 4;
      p.sort((a, b) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(b.y - my, b.x - mx));
      const i = p.reduce((m, q, j) => (q.x + q.y < p[m].x + p[m].y ? j : m), 0); p = p.slice(i).concat(p.slice(0, i));
    };
    cv.addEventListener('pointerup', los); cv.addEventListener('pointercancel', los);
    w.append(top, hin, flaeche, vor, msg, foot); d.append(w);
    const ende = new Promise((r) => { fertig = r; });
    addEventListener('resize', passe);
    d.addEventListener('close', () => { removeEventListener('resize', passe); setTimeout(() => d.remove(), 0); fertig(erg); });
    document.body.append(d); d.showModal(); passe(); vorschau();
    return ende;
  };
  window.SpieleregalFoto = {ecken, verhaeltnis, konvex};
})();

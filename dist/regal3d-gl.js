/* Spieleregal: 3D-Regal (three.js, Ordner three/). Wird von regal3d.js beim ersten Anzeigen nachgeladen.
   Maße in cm, Regalvorderkante bei z = 0, Oberkante bei y = 0. Enthält keine Sammlungsdaten: Ecken der Schrägfotos und
   Schachtelgrößen kommen aus der verschlüsselten data.enc (cfg, Quelle: src\daten\regal3d.json). */
import * as THREE from './three/three.module.min.js';
import {RoomEnvironment} from './three/RoomEnvironment.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const eio = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), eo = (t) => 1 - Math.pow(1 - t, 3);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h)); return [c, c.getContext('2d', {willReadFrequently: false})]; };
const tex = (c, rep) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const hash = (s) => { let h = 7; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
const rgb = (a, k = 1, al) => 'rgb' + (al == null ? '' : 'a') + '(' + a.map((v) => Math.round(clamp(v * k, 0, 255))).join() + (al == null ? '' : ',' + al) + ')';

/* ---------- Cover aufbereiten ---------- */
/* Schrägfoto: Vorderseite gerade ziehen. e = Ecken in % (oben links, oben rechts, unten rechts, unten links) + Seitenverhältnis */
const entzerrt = (img, e) => {
  const sw = img.naturalWidth, sh = img.naturalHeight, [, sg] = mk(sw, sh); sg.drawImage(img, 0, 0);
  const S = sg.getImageData(0, 0, sw, sh).data, W = Math.round(640 * Math.min(1, e[8])), H = Math.round(W / e[8]), [c, g] = mk(W, H), O = g.createImageData(W, H), o = O.data;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = e.slice(0, 8).map((v, i) => v / 100 * ((i % 2 ? sh : sw) - 1));
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, N = dx1 * dy2 - dx2 * dy1;
  const G = (sx * dy2 - dx2 * sy) / N, K = (dx1 * sy - sx * dy1) / N, a = x1 - x0 + G * x1, b = x3 - x0 + K * x3, d = y1 - y0 + G * y1, f = y3 - y0 + K * y3;
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
    const u = .008 + (x + .5) / W * .984, v = .008 + (y + .5) / H * .984, q = G * u + K * v + 1;
    const X = clamp((a * u + b * v + x0) / q, 0, sw - 1.01), Y = clamp((d * u + f * v + y0) / q, 0, sh - 1.01), xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, p = (yi * sw + xi) * 4, r = p + sw * 4;
    for (let j = 0; j < 3; j++) o[i + j] = (S[p + j] * (1 - fx) + S[p + 4 + j] * fx) * (1 - fy) + (S[r + j] * (1 - fx) + S[r + 4 + j] * fx) * fy;
    o[i + 3] = 255;
  }
  g.putImageData(O, 0, 0);
  return {c, foto: false};
};
/* Sonst: weißen Rand vom Bildrand her entfernen; bleibt viel Weiß übrig, ist es ein Produktfoto (liegt dann auf der Farbe des Covers) */
const coverCanvas = (img) => {
  const [c, g] = mk(img.naturalWidth, img.naturalHeight); g.drawImage(img, 0, 0);
  const W = c.width, H = c.height, im = g.getImageData(0, 0, W, H), d = im.data, weiss = (i) => d[i * 4] > 232 && d[i * 4 + 1] > 232 && d[i * 4 + 2] > 232, seen = new Uint8Array(W * H), st = [];
  for (let x = 0; x < W; x++) st.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) st.push(y * W, y * W + W - 1);
  let n = 0;
  while (st.length) { const i = st.pop(); if (seen[i] || !weiss(i)) continue; seen[i] = 1; n++; const x = i % W; if (x > 0) st.push(i - 1); if (x < W - 1) st.push(i + 1); if (i >= W) st.push(i - W); if (i < W * (H - 1)) st.push(i + W); }
  if (n < W * H * .02) return {c, foto: false};
  let x0 = W, x1 = 0, y0 = H, y1 = 0, rest = 0;
  for (let i = 0; i < W * H; i++) { if (seen[i]) { d[i * 4 + 3] = 0; continue; } const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 - x0 < 40 || y1 - y0 < 40) return {c, foto: false};
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (seen[y * W + x]) rest++;
  g.putImageData(im, 0, 0);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, [o, q] = mk(w, h); q.drawImage(c, x0, y0, w, h, 0, 0, w, h);
  return {c: o, foto: rest > w * h * .05};
};
const mittel = (c) => {
  const [, g] = mk(12, 12); g.drawImage(c, 0, 0, 12, 12); const d = g.getImageData(0, 0, 12, 12).data; let r = 0, gr = 0, b = 0, n = .001;
  for (let i = 0; i < d.length; i += 4) { const w = (d[i + 3] / 255) * (.15 + (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])) / 255); r += d[i] * w; gr += d[i + 1] * w; b += d[i + 2] * w; n += w; }
  return [r / n, gr / n, b / n].map((v) => Math.round(v * .72));
};
const lade = (src) => new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });

/* opt: {wrap, stage, canvas, cfg, isDark(), onPick(name), frei()} – frei() liefert den sichtbaren Bereich {oben, unten} in px des Fensters */
export const create = (opt) => {
  const {wrap, stage, canvas, cfg} = opt;
  const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let saat = 4711; const rnd = () => { saat = (saat * 16807) % 2147483647; return saat / 2147483647; };
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true, powerPreference: 'low-power'});
  renderer.setClearColor(0, 0); renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(28, 1, 5, 1200), TAN = Math.tan(14 * Math.PI / 180);
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; sun.shadow.bias = -.0006; sun.shadow.normalBias = .12; sun.shadow.radius = 5; scene.add(sun, sun.target);

  /* ---------- Möbel-Materialien ---------- */
  const holzTex = (() => {
    const [c, g] = mk(1024, 256); g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 420; i++) {
      const y = rnd() * 256, a = .03 + rnd() * .1; g.strokeStyle = rnd() < .7 ? `rgba(60,40,20,${a})` : `rgba(255,255,255,${a * 1.6})`; g.lineWidth = .6 + rnd() * 2.2;
      const f = 1 + Math.floor(rnd() * 3), am = 1 + rnd() * 5, ph = rnd() * 6.28; g.beginPath();
      for (let x = 0; x <= 1024; x += 16) { const yy = y + Math.sin(x / 1024 * 6.283 * f + ph) * am; if (x) g.lineTo(x, yy); else g.moveTo(x, yy); }
      g.stroke();
    }
    return tex(c, true);
  })();
  const holz = new THREE.MeshStandardMaterial({map: holzTex, roughness: .62, envMapIntensity: .5}), rueck = new THREE.MeshStandardMaterial({map: holzTex, roughness: .9, envMapIntensity: .3});
  const led = (() => {
    const [c, g] = mk(4, 128), l = g.createLinearGradient(0, 0, 0, 128); l.addColorStop(0, 'rgba(255,205,135,.95)'); l.addColorStop(.25, 'rgba(255,190,115,.42)'); l.addColorStop(1, 'rgba(255,180,100,0)'); g.fillStyle = l; g.fillRect(0, 0, 4, 128);
    return new THREE.MeshBasicMaterial({map: tex(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false});
  })();

  /* ---------- Titel und Größen ---------- */
  const kurz = cfg.kuerzen ? new RegExp(cfg.kuerzen) : null;
  const groessen = (cfg.groessen || []).map((x) => ({re: new RegExp(x.muster), s: x.s, t: x.t, h: x.h, b: x.b, dreh: x.dreh}));
  const teile = (n) => { const s = n.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim(), m = s.match(/^(.*?)(?::\s| [-–] )(.*)$/); return m ? [m[1], kurz ? m[2].replace(kurz, '') : m[2]] : [s, '']; };
  const serie = {};
  /* Spielreihe: aus cfg.familien (z. B. auch Ableger mit anderem Anfang), sonst gleicher Namensanfang */
  const familien = (cfg.familien || []).map((x) => ({re: new RegExp(x.muster), name: x.name}));
  const ordne = (l) => {
    const pre = (b) => teile(b.r.spiel)[0].replace(/^The /, ''), alle = l.map(pre).sort((a, b) => a.length - b.length);
    for (const b of l) { const p = pre(b), f = familien.find((x) => x.re.test(b.r.spiel)); b.fam = f ? f.name : alle.find((a) => p === a || p.startsWith(a + ' ')); b.unter = f ? p : ''; }
  };
  const titel = (n) => { const [a, s] = teile(n); return s && serie[a] > 2 ? [s, a] : [a, s]; };
  const schreib = (g, t, max, px, font, x, y) => {
    let s = px; g.font = font(s); const w = g.measureText(t).width; if (w > max) s *= max / w;
    if (s < px * .5) { s = px * .5; g.font = font(s); while (t.length > 3 && g.measureText(t + '…').width > max) t = t.slice(0, -1); t = t.trim() + '…'; }
    g.font = font(s); g.fillText(t, x, y);
  };
  const SERIF = (p) => '700 ' + p + 'px Georgia, "Noto Serif", serif', SANS = (p) => '600 ' + p + 'px "Segoe UI", system-ui, sans-serif';
  const DR = 22, DV = 21; /* Texturpunkte je cm: Rücken, Vorderseite */
  /* dreh: Querformat-Schachtel, die im Regal hochkant steht; nach vorn zeigt dann ihre lange Oberseite */
  const sh = (b) => (b.dreh ? b.w : b.h), st = (b) => (b.dreh ? b.h : b.w);
  const ruecken = (b) => {
    const w = b.t * DR, h = sh(b) * DR, [c, g] = mk(w, h), [a, s] = titel(b.r.spiel);
    if (b.u) { /* Versandkarton */
      g.fillStyle = '#b98d5b'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(80,50,20,${rnd() * .09})`; g.fillRect(0, rnd() * h, w, 1 + rnd() * 2); }
      g.fillStyle = 'rgba(226,200,150,.75)'; g.fillRect(w * .36, 0, w * .28, h * .13); g.fillRect(w * .36, h * .87, w * .28, h * .13);
    } else if (b.seite) { /* echte Schachtelseite aus dem Foto, nur eine feine Lichtkante dazu */
      g.imageSmoothingQuality = 'high'; g.drawImage(b.seite, 0, 0, w, h);
      const l = g.createLinearGradient(0, 0, w, 0); l.addColorStop(0, 'rgba(255,255,255,.18)'); l.addColorStop(.05, 'rgba(255,255,255,0)'); l.addColorStop(.94, 'rgba(0,0,0,0)'); l.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = l; g.fillRect(0, 0, w, h);
      return tex(liegend(b, c));
    } else {
      g.fillStyle = rgb(b.f); g.fillRect(0, 0, w, h);
      if (b.cv) { const [k, q] = mk(3, 10), C = b.cv.c; q.fillStyle = rgb(b.f); q.fillRect(0, 0, 3, 10); q.drawImage(C, 0, 0, C.width * .3, C.height, 0, 0, 3, 10); g.imageSmoothingQuality = 'high'; g.drawImage(k, .5, .5, 2, 9, 0, 0, w, h); g.fillStyle = rgb(b.f, .8, .5); g.fillRect(0, 0, w, h); }
      g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(0, 0, w, h);
      const l = g.createLinearGradient(0, 0, w, 0); l.addColorStop(0, 'rgba(255,255,255,.2)'); l.addColorStop(.07, 'rgba(255,255,255,.03)'); l.addColorStop(.93, 'rgba(0,0,0,.02)'); l.addColorStop(1, 'rgba(0,0,0,.3)'); g.fillStyle = l; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    }
    g.translate(w / 2, h / 2); g.rotate(Math.PI / 2); g.textBaseline = 'middle'; g.fillStyle = b.u ? '#3a2510' : '#fff';
    if (!b.u) { g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = 7; }
    const x = -h / 2 + h * (b.u ? .16 : .06), mx = h * (b.u ? .68 : .88), sub = b.u ? 'unterwegs' : s;
    if (sub) { schreib(g, a, mx, w * .4, SERIF, x, -w * .13); schreib(g, sub, mx, w * .22, SANS, x, w * .25); } else schreib(g, a, mx, w * .46, SERIF, x, 0);
    return tex(liegend(b, c));
  };
  const liegend = (b, c) => { if (!b.dreh) return c; const [k, q] = mk(c.height, c.width); q.setTransform(0, 1, -1, 0, c.height, 0); q.drawImage(c, 0, 0); return k; };
  const front = (b) => {
    const w = b.w * DV, h = b.h * DV, [c, g] = mk(w, h), [a, s] = teile(b.r.spiel), l = g.createLinearGradient(0, 0, w, h);
    l.addColorStop(0, rgb(b.f, 1.25)); l.addColorStop(1, rgb(b.f, .6)); g.fillStyle = l; g.fillRect(0, 0, w, h);
    if (b.cv) { const C = b.cv.c, p = b.cv.foto ? .07 : 0, W = w * (1 - 2 * p), H = h * (1 - 2 * p), k = b.cv.foto ? Math.min(W / C.width, H / C.height) : Math.max(W / C.width, H / C.height); g.imageSmoothingQuality = 'high'; g.drawImage(C, (w - C.width * k) / 2, (h - C.height * k) / 2, C.width * k, C.height * k); }
    else { g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; schreib(g, a, w * .84, w * .13, SERIF, w / 2, h * .45); if (s) schreib(g, s, w * .84, w * .065, SANS, w / 2, h * .58); }
    g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    return tex(c);
  };
  /* Maße geschätzt: Seitenverhältnis vom Cover, Dicke nach Gewicht, bekannte Ausnahmen aus cfg */
  const masse = (b) => {
    const r = b.r, gw = Number(r.gewicht) || 2.4, x = groessen.find((y) => y.re.test(r.spiel)), exp = r.art === 'Erweiterung';
    let S = x ? x.s : gw >= 2.8 || Number(r.dauer) >= 100 ? 29.5 : 25.5; if (exp) S = Math.min(S, 26);
    const v = b.cv && !b.cv.foto ? clamp(b.cv.c.width / b.cv.c.height, .66, 1.35) : 1;
    b.w = v >= 1 ? S : S * v; b.h = v >= 1 ? S / v : S; b.t = x && x.t ? x.t : clamp(3.4 + gw * 1.15, 4.6, 8.4) * (exp ? .78 : 1);
    if (x && x.h) { b.h = x.h; b.w = x.b; b.t = x.t; b.dreh = Boolean(x.dreh); return; } /* echte Schachtelmaße */
    if (b.seite && !b.u) b.t = clamp(b.h * b.seite.width / b.seite.height, 2.2, 15); /* echte Seite: Dicke aus dem Foto */
  };

  /* ---------- Schachteln ---------- */
  const geo = new THREE.BoxGeometry(1, 1, 1), kisten = new THREE.Group(); scene.add(kisten);
  let boxes = [];
  const bekannt = new Map();
  const neueKiste = async (r) => {
    const img = await lade(r.cover), e = (cfg.ecken || {})[r.spiel], b = {r, u: r.status === 'Unterwegs', cv: null, dz: 0, zz: 0, tint: 1, zt: 1, hop: 0};
    try { if (img && r.foto) { const [c, g] = mk(img.naturalWidth, img.naturalHeight); g.drawImage(img, 0, 0); b.cv = {c, foto: false}; } /* in der App fotografiert: schon gerade */ else if (img) b.cv = e ? entzerrt(img, e) : coverCanvas(img); } catch (err) { b.cv = null; }
    if (b.cv) b.f = mittel(b.cv.c); else { const o = new THREE.Color().setHSL((hash(teile(r.spiel)[0]) % 360) / 360, .45, .3, THREE.SRGBColorSpace).getRGB({}, THREE.SRGBColorSpace); b.f = [o.r * 255, o.g * 255, o.b * 255]; }
    b.seite = await lade((cfg.seiten || {})[r.spiel]);
    masse(b);
    const o = (m) => new THREE.MeshStandardMaterial({roughness: .62, envMapIntensity: .42, ...m}), sp = o({map: ruecken(b)}), fr = o({map: front(b)}), ka = o({color: b.u ? 0xa97f4f : new THREE.Color(rgb(b.f, .8))});
    b.mats = [sp, fr, ka]; b.kaCol = ka.color.clone(); b.m = new THREE.Mesh(geo, b.dreh ? [ka, ka, sp, ka, fr, ka] : [ka, sp, ka, ka, fr, ka]); b.m.scale.set(b.w, b.h, b.t); b.m.castShadow = b.m.receiveShadow = true; b.m.userData.b = b;
    b.foto = Boolean(b.cv && b.cv.foto); b.bild = Boolean(b.cv); b.echt = Boolean(b.seite); b.cv = b.seite = null; /* Zwischenbild wieder freigeben */
    b.home = new THREE.Vector3(); b.hq = new THREE.Quaternion();
    renderer.initTexture(sp.map); renderer.initTexture(fr.map);
    return b;
  };

  /* ---------- Deko ---------- */
  const meepleGeo = (() => {
    const s = new THREE.Shape(); s.moveTo(-3.2, 0); s.lineTo(-.9, 0); s.lineTo(0, 1.7); s.lineTo(.9, 0); s.lineTo(3.2, 0); s.quadraticCurveTo(2.6, 2.2, 1.7, 3.9); s.quadraticCurveTo(3.8, 3.7, 3.8, 4.6); s.quadraticCurveTo(3.7, 5.6, 1.2, 6); s.absarc(0, 7.1, 1.45, -.75, Math.PI + .75, false); s.quadraticCurveTo(-3.7, 5.6, -3.8, 4.6); s.quadraticCurveTo(-3.8, 3.7, -1.7, 3.9); s.quadraticCurveTo(-2.6, 2.2, -3.2, 0);
    return new THREE.ExtrudeGeometry(s, {depth: 1.6, bevelSize: .22, bevelThickness: .22, bevelSegments: 3, curveSegments: 14});
  })();
  const wGeo = new THREE.IcosahedronGeometry(2.5, 0), wMat = new THREE.MeshPhysicalMaterial({color: 0x137a3a, roughness: .12, clearcoat: 1, flatShading: true});
  const mMat = [0x2f6fd6, 0xe8743b, 0x11a58a, 0xd8b13a].map((color) => new THREE.MeshStandardMaterial({color, roughness: .5}));
  const deko = (i, breit) => {
    let m; if (i % 2 || breit < 8) { m = new THREE.Mesh(wGeo, wMat); m.rotation.set(.3648, .5 * i, 0, 'YXZ'); m.position.y = 2.02; } else { m = new THREE.Mesh(meepleGeo, mMat[(i / 2) % 4]); m.position.y = .22; m.rotation.y = -.25; }
    m.castShadow = m.receiveShadow = true; return m;
  };

  /* ---------- Regal aufbauen ---------- */
  const BR = 1.9, TIEF = 36;
  let moebel = new THREE.Group(), k = .1, dist = 200, W = 0, H = 0; scene.add(moebel);
  const brett = (w, h, d, x, y, z, mat) => {
    const g = new THREE.BoxGeometry(w, h, d), u = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal, o = rnd();
    for (let i = 0; i < u.count; i++) { const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i); let a, b; if (Math.abs(n.getX(i)) > .5) { a = Y; b = Z; } else if (Math.abs(n.getY(i)) > .5) { a = X; b = Z; } else { a = w >= h ? X : Y; b = w >= h ? Y : X; } u.setXY(i, a / 90 + o, b / 24 + o * 3); }
    const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.castShadow = mat === holz; m.receiveShadow = true; moebel.add(m);
  };
  const Y1 = new THREE.Vector3(0, 1, 0), Z1 = new THREE.Vector3(0, 0, 1), q0 = new THREE.Quaternion();
  const vorne = (b, x, boden) => { b.home.set(x, boden + b.h / 2 * Math.cos(.09) + b.t / 2 * Math.sin(.09), -6 - b.t / 2); b.hq.setFromEuler(new THREE.Euler(-.09, 0, 0)); };
  /* Fächer einteilen: alphabetisch nach Spielreihe, jede Reihe bleibt zusammen. Passt eine Reihe in ein Fach, wird sie nie geteilt;
     eine größere bekommt mehrere Fächer nebeneinander (dafür rücken notfalls die nächsten Spiele davor). Ist in einem Fach Luft,
     zeigt eine Schachtel ihr Cover, ohne ihren Platz in der Reihenfolge zu verlassen. */
  const einteilen = (cols, platz) => {
    const breit = (l) => l.reduce((n, b) => n + b.t + .15, 0), mehr = (b) => b.w + 1.45 - b.t, kann = (b) => b.bild && !b.u && !b.foto;
    const zeigbar = (l) => { const luft = platz - breit(l); return l.filter((b) => kann(b) && mehr(b) <= luft); };
    const gruppen = []; for (const b of boxes) { b.vorn = false; const g = gruppen[gruppen.length - 1]; if (g && g[0].fam === b.fam) g.push(b); else gruppen.push([b]); }
    const faecher = []; let cur = [];
    const ab = () => { if (cur.length) faecher.push(cur); cur = []; };
    const klein = (g) => breit(g) <= platz;
    const rein = (g) => {
      const neu = cur.concat(g), nr = faecher.length, zeigen = (Math.floor(nr / cols) + nr % cols) % 2 === 0;
      if (cur.length && (breit(neu) > platz || (zeigen && zeigbar(cur).length && !zeigbar(neu).length))) { ab(); cur = g.slice(); } else cur = neu;
    };
    while (gruppen.length) {
      const g = gruppen[0];
      if (klein(g)) { rein(gruppen.shift()); continue; }
      const teil = (n) => { const l = [], soll = breit(g) / n; let r = [], summe = 0; for (const b of g) { const w = b.t + .15; if (r.length && (breit(r) + w > platz || (l.length < n - 1 && summe + w / 2 > soll * (l.length + 1)))) { l.push(r); r = []; } r.push(b); summe += w; } l.push(r); return l; };
      let n = Math.ceil(breit(g) / platz), l = teil(n); while (l.length > n || l.some((r) => breit(r) > platz)) l = teil(++n);
      /* Reihe würde umbrechen: erst die Zeile mit den nächsten kleinen Spielen auffüllen */
      const spalte = () => (faecher.length + (cur.length ? 1 : 0)) % cols;
      if (n <= cols && spalte() && spalte() + n > cols) { const j = gruppen.findIndex((x, i) => i && klein(x)); if (j > 0) { rein(gruppen.splice(j, 1)[0]); continue; } }
      /* angefangenes Fach davor nicht halb leer stehen lassen */
      if (cur.length && breit(cur) < platz * .6) { const j = gruppen.findIndex((x, i) => i && i < 5 && klein(x) && breit(cur) + breit(x) <= platz); if (j > 0) { cur = cur.concat(gruppen.splice(j, 1)[0]); continue; } }
      gruppen.shift(); ab(); faecher.push(...l);
    }
    ab();
    for (const f of faecher) { const v = zeigbar(f).sort((a, b) => (Number(b.r.bgg) || 0) - (Number(a.r.bgg) || 0))[0]; if (v) v.vorn = true; }
    return faecher;
  };
  const baue = () => {
    const breite = wrap.clientWidth; if (!breite || !boxes.length) return;
    saat = 99;
    moebel.traverse((o) => { if (o.isMesh && o.geometry !== meepleGeo && o.geometry !== wGeo) o.geometry.dispose(); }); scene.remove(moebel); moebel = new THREE.Group(); scene.add(moebel);
    const cols = Math.max(1, Math.round(breite / 9.6 / 42)), cw = 40.5, inner = cols * cw + (cols - 1) * BR, aus = inner + 2 * BR; k = (aus + .4) / breite;
    const plan = einteilen(cols, cw - 1.2); let dn = 0; const fach = plan.length, reihen = Math.ceil(fach / cols);
    /* jede Reihe so hoch wie ihre größte Schachtel; oben[r] = Oberkante des Fachs, oben[reihen] = Unterkante des Möbels */
    const rh = [], oben = [-BR]; for (let r = 0; r < reihen; r++) { rh[r] = Math.max(29, ...plan.slice(r * cols, (r + 1) * cols).flat().map((b) => (b.vorn ? b.h : sh(b)) + 4.5)); oben.push(oben[r] - rh[r] - BR); }
    plan.forEach((inhalt, nr) => {
      const row = Math.floor(nr / cols), col = nr % cols, x0 = -inner / 2 + col * (cw + BR), boden = oben[row] - rh[row];
      let x = x0 + .6, frei = cw - 1.2 - inhalt.reduce((n, b) => n + (b.vorn ? b.w + 1.6 : b.t + .15), 0);
      inhalt.forEach((b, i) => {
        b.fach = nr; b.reihe = row;
        if (b.vorn) { vorne(b, x + .4 + b.w / 2, boden); x += b.w + 1.6; return; }
        let w = 0; const v = inhalt[i - 1];
        if (i === inhalt.length - 1 && v && !v.vorn && frei > 1.6) { const hm = Math.min(sh(v), sh(b)); w = Math.min(.17, Math.atan(Math.min(frei - .4, 4) / hm)); x += hm * Math.tan(w); frei -= hm * Math.tan(w); }
        b.home.set(x + b.t / 2 * Math.cos(w) - sh(b) / 2 * Math.sin(w), boden + b.t / 2 * Math.sin(w) + sh(b) / 2 * Math.cos(w), -1.2 - rnd() * 1.3 - st(b) / 2); b.hq.setFromAxisAngle(Z1, w).multiply(q0.setFromAxisAngle(Y1, Math.PI / 2)); if (b.dreh) b.hq.multiply(q0.setFromAxisAngle(Z1, Math.PI / 2)); x += b.t + .15;
      });
      const platz = x0 + cw - .6 - x; if (platz > 5.4) { const m = deko(dn++, platz); m.position.x = x + Math.min(platz / 2, 6); m.position.y += boden; m.position.z = -7; moebel.add(m); }
    });
    const hoch = -oben[reihen];
    for (let r = 0; r <= reihen; r++) { const y = oben[r] + BR / 2; brett(aus, BR, TIEF, 0, y, -TIEF / 2, holz); if (r < reihen) { const p = new THREE.Mesh(new THREE.PlaneGeometry(inner, rh[r] * .95), led); p.position.set(0, y - BR / 2 - rh[r] * .475, -TIEF + .15); moebel.add(p); } }
    for (let c = 0; c <= cols; c++) { const mitte = c && c < cols; brett(BR, hoch, TIEF - (mitte ? .6 : -.1), c === 0 ? -aus / 2 + BR / 2 : c === cols ? aus / 2 - BR / 2 : -inner / 2 + c * (cw + BR) - BR / 2, -hoch / 2, -TIEF / 2 - (mitte ? .3 : -.05), holz); }
    brett(aus, hoch, .6, 0, -hoch / 2, -TIEF - .3, rueck);
    sun.target.position.set(0, -hoch / 2, -12); sun.position.copy(sun.target.position).addScaledVector(new THREE.Vector3(-.3, .5, 1).normalize(), 260);
    const s = sun.shadow.camera; s.left = -aus / 2 - 26; s.right = aus / 2 + 26; s.top = hoch / 2 + 26; s.bottom = -hoch / 2 - 26; s.near = 5; s.far = 340 + hoch / 2; s.updateProjectionMatrix();
    const lang = hoch > aus * 1.6; sun.shadow.mapSize.set(lang ? 1024 : 2048, lang ? Math.min(4096, renderer.capabilities.maxTextureSize) : 2048); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    wrap.style.height = Math.ceil(hoch / k) + 'px';
    groesse(); neu(true);
  };
  const groesse = () => {
    W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(W, H, false);
    dist = H * k / 2 / TAN; cam.aspect = W / H; cam.updateProjectionMatrix(); neu(false);
  };
  const licht = () => {
    const d = opt.isDark(); holz.color.set(d ? '#6d4529' : '#d9b27c'); rueck.color.set(d ? '#3d2618' : '#c09a68'); sun.intensity = d ? 1.35 : 1.5; sun.color.set(d ? '#ffd9ae' : '#fff3e2'); scene.environmentIntensity = d ? .5 : .55; led.opacity = d ? .75 : .2; neu(true);
  };

  /* ---------- Zustand und Bewegung ---------- */
  let dreck = true, schatten = true, akt = null, mx = 0, cx = 0, lauf = false, aktiv = false, raf = 0, alt = 0, vorher = null;
  const neu = (s) => { dreck = true; if (s) schatten = true; };
  const schleier = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshBasicMaterial({color: 0x0b0907, transparent: true, opacity: 0, depthWrite: false})); schleier.position.z = 14; schleier.visible = false; scene.add(schleier);
  const camY = () => -(stage.offsetTop + H / 2) * k;
  const ziel = (b) => {
    const s = stage.getBoundingClientRect(), f = opt.frei(), o = Math.max(s.top, f.oben), u = Math.min(s.bottom, f.unten), sicht = Math.max(180, u - o), dreh = .36, bw = b.w * Math.cos(dreh) + b.t * Math.sin(dreh);
    const d = clamp(H / 2 / TAN / Math.min(W * .74 / bw, 460 / b.h, sicht * .74 / b.h), 30, Math.max(31, dist - 24)), pc = H / 2 / TAN / d;
    return {p: new THREE.Vector3(0, camY() + (H / 2 - ((o + u) / 2 - s.top)) / pc, dist - d), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(.05, dreh, 0))};
  };
  const auf = (b) => {
    if (akt) return;
    if (ruhig) { opt.onPick(b.r.spiel, () => {}); return; }
    akt = {b, p: 0, dir: 1, z: ziel(b), offen: false}; schleier.visible = true;
  };
  const zu = () => { if (akt) akt.dir = -1; };
  const A = new THREE.Vector3(), Q = new THREE.Quaternion();
  const bild = (t) => {
    raf = aktiv ? requestAnimationFrame(bild) : 0;
    const dt = Math.min(.05, (t - alt) / 1000 || 0), f = 1 - Math.exp(-dt * 9); alt = t;
    if (Math.abs(mx * 5 - cx) > .01) { cx += (mx * 5 - cx) * (1 - Math.exp(-dt * 6)); dreck = true; }
    for (const b of boxes) {
      if (b.hop) { b.hop *= Math.exp(-dt * 7); if (b.hop < .005) b.hop = 0; neu(true); }
      if (b.dz !== b.zz) { b.dz += (b.zz - b.dz) * f; if (Math.abs(b.zz - b.dz) < .01) b.dz = b.zz; neu(true); }
      if (b.tint !== b.zt) { b.tint += (b.zt - b.tint) * f; if (Math.abs(b.zt - b.tint) < .004) b.tint = b.zt; dreck = true; }
      if (!dreck && !akt) continue;
      const T = akt && akt.b === b ? 1 : b.tint; b.mats[0].color.setScalar(T); b.mats[1].color.setScalar(T); b.mats[2].color.copy(b.kaCol).multiplyScalar(T);
      b.m.position.copy(b.home); b.m.position.z += b.dz + b.hop * 7; b.m.quaternion.copy(b.hq);
    }
    if (akt) {
      const a = akt, b = a.b, v = a.p; a.p = clamp(a.p + a.dir * dt / (a.dir > 0 ? .8 : .65)); if (v !== a.p) neu(true);
      const s = eo(clamp(a.p / .45)), m = eio(clamp((a.p - .2) / .8)); A.copy(b.m.position); A.z += s * (st(b) * .8 + 4); b.m.position.copy(A).lerp(a.z.p, m); Q.copy(b.m.quaternion); b.m.quaternion.slerpQuaternions(Q, a.z.q, m); schleier.material.opacity = .62 * m;
      if (a.dir > 0 && a.p === 1 && !a.offen) { a.offen = true; opt.onPick(b.r.spiel, zu); }
      if (a.dir < 0 && a.p === 0) { akt = null; schleier.visible = false; neu(true); }
    }
    if (!dreck) return;
    dreck = false; const y = camY(); cam.position.set(cx, y, dist); cam.lookAt(0, y, -8); schleier.position.y = y;
    if (schatten) { renderer.shadowMap.needsUpdate = true; schatten = false; }
    renderer.render(scene, cam);
  };
  /* Nur zeichnen, wenn das Regal zu sehen ist */
  const los = (an) => { an = an && !document.hidden; if (an === aktiv) return; aktiv = an; if (an) { alt = performance.now(); neu(true); if (!raf) raf = requestAnimationFrame(bild); } };
  let imBild = false;
  new IntersectionObserver((es) => { imBild = es[es.length - 1].isIntersecting; los(imBild); }).observe(wrap);
  document.addEventListener('visibilitychange', () => los(imBild));
  addEventListener('scroll', () => neu(false), {passive: true});
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => neu(true));

  /* ---------- Bedienung ---------- */
  const ray = new THREE.Raycaster(), m2 = new THREE.Vector2();
  const treff = (e) => { const r = canvas.getBoundingClientRect(); m2.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(m2, cam); const h = ray.intersectObjects(kisten.children, false)[0]; return h ? h.object.userData.b : null; };
  canvas.addEventListener('click', (e) => { if (lauf || akt) return; const b = treff(e); if (b) auf(b); });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; if (!ruhig) mx = (e.clientX - canvas.getBoundingClientRect().left) / W * 2 - 1; if (akt || lauf) return; const b = treff(e); canvas.style.cursor = b ? 'pointer' : ''; canvas.title = b ? b.r.spiel : ''; if (b !== vorher) { vorher = b; if (b && !ruhig) b.hop = Math.max(b.hop, .45); } });
  let rt = 0, lw = 0, lh = 0;
  new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { const w = wrap.clientWidth, h = stage.clientHeight; if (!w || (w === lw && h === lh)) return; if (w !== lw) baue(); else groesse(); lw = w; lh = stage.clientHeight; }, 100); }).observe(stage);

  const wuerfle = (n) => { const g = Math.floor(4294967296 / n) * n, a = new Uint32Array(1); do crypto.getRandomValues(a); while (a[0] >= g); return a[0] % n; };
  const api = {
    /* Bestand setzen: neue Schachteln bauen (in Häppchen, damit nichts ruckelt), fehlende entfernen */
    async setRows(rows) {
      const key = (r) => r.spiel + '|' + r.status + '|' + (r.foto || ''), soll = new Set(rows.map(key));
      for (const a in serie) delete serie[a]; for (const r of rows) { const a = teile(r.spiel)[0]; serie[a] = (serie[a] || 0) + 1; }
      for (const [n, b] of bekannt) if (!soll.has(n)) { kisten.remove(b.m); b.mats.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); bekannt.delete(n); }
      let t = performance.now();
      for (const r of rows) { if (bekannt.has(key(r))) continue; const b = await neueKiste(r); bekannt.set(key(r), b); kisten.add(b.m); if (performance.now() - t > 24) { await pause(0); t = performance.now(); } }
      ordne(rows.map((r) => bekannt.get(key(r))));
      const e = (b) => (b.r.art === 'Erweiterung' ? 1 : 0);
      boxes = rows.map((r) => bekannt.get(key(r))).sort((a, b) => a.fam.localeCompare(b.fam, 'de', {numeric: true}) || a.unter.localeCompare(b.unter, 'de') || e(a) - e(b) || a.r.spiel.localeCompare(b.r.spiel, 'de'));
      baue(); lw = wrap.clientWidth; lh = stage.clientHeight;
    },
    /* passt: Menge der Namen, die zum Filter passen; null = kein Filter */
    setFilter(passt) { for (const b of boxes) { const p = !passt || passt.has(b.r.spiel); b.p = p; b.zz = passt ? (p ? 1.6 : -3.5) : 0; b.zt = p ? 1 : .22; if (ruhig) { b.dz = b.zz; b.tint = b.zt; } } neu(true); },
    async zufall() {
      if (akt || lauf) return; const p = boxes.filter((b) => !b.u && b.r.art === 'Spiel' && b.p !== false); if (!p.length) return; lauf = true;
      try {
        const z = p[wuerfle(p.length)]; scrollTo({top: scrollY + wrap.getBoundingClientRect().top - z.home.y / k - innerHeight * .48, behavior: ruhig ? 'auto' : 'smooth'});
        if (!ruhig) { await pause(350); const nah = p.filter((b) => b !== z && Math.abs(b.home.y - z.home.y) < innerHeight * k * .55); let l = null; for (let i = 0; i < 13 && nah.length; i++) { let b; do b = nah[Math.floor(Math.random() * nah.length)]; while (b === l && nah.length > 1); l = b; b.hop = 1; await pause(70 + i * i * 1.9); } z.hop = 1.2; await pause(420); }
        auf(z);
      } finally { lauf = false; }
    },
    licht, baue,
    /* Für Tests: Lage einer Schachtel im Fenster, Anzahl, Zustand */
    _wo(name) { const b = boxes.find((x) => x.r.spiel === name); if (!b) return null; const v = b.home.clone(); v.z += b.w / 2; v.project(cam); const r = canvas.getBoundingClientRect(); return {x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, seite: scrollY + wrap.getBoundingClientRect().top - b.home.y / k}; },
    _info: () => ({n: boxes.length, offen: Boolean(akt), dunkel: boxes.filter((b) => b.zt < 1).length, aktiv, lauf, namen: boxes.map((b) => b.r.spiel), plaetze: boxes.map((b) => ({n: b.r.spiel, fam: b.fam, fach: b.fach, reihe: b.reihe, vorn: b.vorn, echt: b.echt, h: b.h, b: b.w, t: b.t}))})
  };
  licht();
  return api;
};

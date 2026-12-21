/* Spieleregal: Glaswürfel mit WebGL (three.js, MIT-Lizenz, Ordner three/). Wird von wuerfel.js erst beim
   Öffnen des Würfels nachgeladen. Ohne WebGL2 ist ok=false und wuerfel.js bleibt beim CSS-Würfel.
   Koordinaten wie im CSS-Würfel (x rechts, y unten, z zum Betrachter, Einheit px); eine Gruppe mit
   Spiegelung an y übersetzt nach WebGL. So gelten Drehmatrix, Lage und Größe aus wuerfel.js unverändert. */
import * as THREE from './three/three.module.min.js';
import {RoomEnvironment} from './three/RoomEnvironment.js';

export const ok = (() => {
  try { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); if (g) { const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } return !!g; }
  catch (e) { return false; }
})();

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / Math.hypot(a[0], a[1], a[2]));
const PIPS = {1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9]};

/* ---------- Flächen mit Bildkoordinaten: A oben, B unten rechts, C unten links (von außen gesehen) ---------- */
const triFaces = (icosa) => icosa.map((f) => {
  const A = f.v[0]; let B = f.v[1], C = f.v[2];
  if (dot(cross(sub(B, A), sub(C, A)), f.c) < 0) [B, C] = [C, B];
  return {num: f.num, A, B, C, n: norm(f.c), u: norm(sub(B, C)), w: norm(sub(A, mul(add(B, C), 0.5)))};
});
const sqFaces = (d6) => d6.map((f) => {
  const r = cross(f.n, f.up);
  const A = add(sub(f.n, r), f.up), B = add(add(f.n, r), f.up), C = sub(sub(f.n, r), f.up), D = sub(add(f.n, r), f.up);
  return {num: f.num, A, B, C, D, n: f.n, u: r, w: f.up};
});

/* Richtung „rechts“ und „oben“ der Beschriftung je Fläche (für den Test: nichts gespiegelt oder verdreht) */
export const axes = (seiten, faces) => (seiten === 20 ? triFaces(faces) : sqFaces(faces)).map((f) => ({num: f.num, u: f.u, w: f.w}));

/* ---------- Beschriftung als Textur (weiße Zahl auf transparent; Gold kommt vom Metall-Material) ---------- */
const atlasCache = {};
const atlas = (seiten) => {
  if (atlasCache[seiten]) return atlasCache[seiten];
  const cv = document.createElement('canvas');
  const g = cv.getContext('2d');
  let cell;
  if (seiten === 20) {
    const Q = 1.5; /* Auflösung der Zahlen-Textur */
    cv.width = 1280 * Q; cv.height = 1024 * Q; const cw = 256 * Q, ch = 256 * Q, tw = 236 * Q, th = tw * Math.sqrt(3) / 2;
    cell = (k) => { const col = (k - 1) % 5, row = Math.floor((k - 1) / 5), x0 = col * cw + (cw - tw) / 2, y0 = row * ch + (ch - th) / 2;
      return {A: [x0 + tw / 2, y0], B: [x0 + tw, y0 + th], C: [x0, y0 + th]}; };
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let k = 1; k <= 20; k++) {
      const c = cell(k), cx = c.A[0], cy = c.A[1] + th * 2 / 3;
      g.font = '800 ' + Math.round((k > 9 ? 78 : 88) * Q) + 'px "Arial Rounded MT Bold", "Nunito", "Segoe UI", Arial, sans-serif';
      /* dunkle Kontur (wird mit dem Gold multipliziert = klare Kante), darüber die helle Zahl */
      g.lineJoin = 'round'; g.lineWidth = 9 * Q; g.strokeStyle = '#2b1a02'; g.strokeText(String(k), cx, cy + 4 * Q);
      g.fillStyle = '#fff'; g.fillText(String(k), cx, cy + 4 * Q);
      if (k === 6 || k === 9) { g.fillStyle = '#2b1a02'; g.fillRect(cx - 26 * Q, cy + 38 * Q, 52 * Q, 15 * Q); g.fillStyle = '#fff'; g.fillRect(cx - 22 * Q, cy + 42 * Q, 44 * Q, 7 * Q); }
    }
  } else {
    cv.width = 1536; cv.height = 1024; const cs = 512;
    cell = (k) => { const x0 = ((k - 1) % 3) * cs, y0 = Math.floor((k - 1) / 3) * cs; return {A: [x0, y0], B: [x0 + cs, y0], C: [x0, y0 + cs], D: [x0 + cs, y0 + cs]}; };
    g.fillStyle = '#fff';
    for (let k = 1; k <= 6; k++) {
      const c = cell(k);
      for (const p of PIPS[k]) { const col = (p - 1) % 3, row = Math.floor((p - 1) / 3); g.beginPath(); g.arc(c.A[0] + 116 + col * 140, c.A[1] + 116 + row * 140, 46, 0, Math.PI * 2); g.fill(); }
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const uv = (p) => [p[0] / cv.width, 1 - p[1] / cv.height];
  return (atlasCache[seiten] = {tex, cell, uv});
};

/* ---------- Geometrie (in px, wie der CSS-Würfel) ---------- */
const geoCache = {};
const geometry = (seiten, faces, s) => {
  const key = seiten + ':' + s;
  if (geoCache[key]) return geoCache[key];
  const at = atlas(seiten);
  const pos = [], uvs = [], lpos = [], luvs = [];
  const tri = (P, U, lift) => { for (let i = 0; i < 3; i++) { pos.push(...mul(P[i], s)); uvs.push(...U[i]); lpos.push(...add(mul(P[i], s), lift)); luvs.push(...U[i]); } };
  if (seiten === 20) {
    for (const f of triFaces(faces)) { const c = at.cell(f.num), lift = mul(f.n, 0.25); tri([f.A, f.B, f.C], [at.uv(c.A), at.uv(c.B), at.uv(c.C)], lift); }
  } else {
    for (const f of sqFaces(faces)) {
      const c = at.cell(f.num), lift = mul(f.n, 0.25);
      /* A oben links, B oben rechts, C unten links, D unten rechts; Umlauf so, dass die Fläche nach außen zeigt */
      tri([f.A, f.B, f.C], [at.uv(c.A), at.uv(c.B), at.uv(c.C)], lift);
      tri([f.B, f.D, f.C], [at.uv(c.B), at.uv(c.D), at.uv(c.C)], lift);
    }
  }
  const mk = (p, u) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.computeVertexNormals(); return g; };
  return (geoCache[key] = {glass: mk(pos, uvs), marks: mk(lpos, luvs)});
};

/* ---------- Materialien (für alle Würfel gemeinsam) ---------- */
let mats = null;
const materials = (seiten) => {
  if (!mats) {
    mats = {
      glass: new THREE.MeshPhysicalMaterial({color: 0x46e07a, metalness: 0, roughness: 0.04, transmission: 1, thickness: 38, ior: 1.52,
        attenuationColor: new THREE.Color(0x0c7a30), attenuationDistance: 26, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1,
        envMapIntensity: 1.35, flatShading: true}),
      core: new THREE.MeshStandardMaterial({color: 0x0b5e24, emissive: 0x19a845, emissiveIntensity: 0.55, roughness: 0.7}),
      /* Innenleben: Goldflocken, Luftbläschen, Rauchschleier, Leuchtfaden */
      flake: new THREE.MeshStandardMaterial({color: 0xe2b043, metalness: 1, roughness: 0.22, side: THREE.DoubleSide, envMapIntensity: 1.2}),
      bubble: new THREE.MeshStandardMaterial({color: 0xe6fff0, emissive: 0x0b2a14, roughness: 0.06, metalness: 0}),
      smoke: new THREE.MeshStandardMaterial({color: 0x06301a, emissive: 0x0a4a20, emissiveIntensity: 0.4, roughness: 0.9}),
      fila: new THREE.MeshStandardMaterial({color: 0x9dffb8, emissive: 0x3dff7a, emissiveIntensity: 1.1, roughness: 0.4}),
      boltCore: new THREE.MeshBasicMaterial({color: 0xfff1d6, toneMapped: false}),
      boltGlow: new THREE.MeshBasicMaterial({color: 0xff7a1a, toneMapped: false}),
      marks: {}
    };
  }
  if (!mats.marks[seiten]) {
    /* Gold eher matt und dunkler, damit die Zahl nicht überstrahlt */
    mats.marks[seiten] = new THREE.MeshStandardMaterial({color: 0xc8922c, metalness: 0.45, roughness: 0.5, map: atlas(seiten).tex,
      alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide, envMapIntensity: 0.45});
  }
  return mats;
};

/* ---------- Ein Würfel = eigene kleine Leinwand ---------- */
export const create = (el, seiten, faces, s, w, h) => {
  const renderer = new THREE.WebGLRenderer({alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: true});
  const pr = () => Math.min((window.devicePixelRatio || 1) * 1.5, 4); /* überabgetastet: bleibt auch beim Ranzoomen scharf */
  renderer.setPixelRatio(pr());
  renderer.setSize(w, h, false);
  renderer.setClearColor(0x000000, 0);
  /* three.js legt bei transparenter Leinwand für das Glas 50 % Weiß dahinter (wirkt milchig). Stattdessen die
     Farbe der Fläche, auf der der Würfel liegt; die Leinwand selbst bleibt transparent. */
  const back = new THREE.Color((getComputedStyle(document.documentElement).getPropertyValue('--color-panel') || '#24211d').trim() || '#24211d');
  const setClear = renderer.setClearColor.bind(renderer);
  renderer.setClearColor = (c, a) => (c === 16777215 && a === 0.5 ? setClear(back, 1) : setClear(c, a));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const cv = renderer.domElement; cv.className = 'wf-gl';
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
  scene.environment = env;
  /* Kamera wie CSS-perspective: 520 px Abstand, Ursprung bei 50 % / 46 % des Kastens */
  const cam = new THREE.PerspectiveCamera(2 * Math.atan(h / 2 / 520) * 180 / Math.PI, w / h, 40, 2000);
  cam.position.set(0, 0, 520);
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-0.45 * 500, 0.7 * 500, 500); scene.add(key);
  const rim = new THREE.DirectionalLight(0xc8ffd6, 0.8); rim.position.set(300, -200, -200); scene.add(rim);
  const root = new THREE.Group(), flip = new THREE.Group(), pivot = new THREE.Group();
  flip.scale.set(1, -1, 1); pivot.matrixAutoUpdate = false;
  root.add(flip); flip.add(pivot); scene.add(root);
  const m = materials(seiten), geo = geometry(seiten, faces, s);
  pivot.add(new THREE.Mesh(geo.glass, m.glass), new THREE.Mesh(geo.marks, m.marks[seiten]));
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(seiten === 20 ? 0.5 * s : 0.36 * s, 2), m.core); pivot.add(core);
  /* Innenleben, je Würfel zufällig (nur Optik, nicht das Wurfergebnis) */
  const own = [core.geometry];
  const rIn = (seiten === 20 ? 1.51 : 1) * s;
  const inside = (k) => { let p; do { p = [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1]; } while (Math.hypot(p[0], p[1], p[2]) > 1); return p.map((x) => x * rIn * k); };
  const dummy = new THREE.Object3D();
  const swarm = (geo, mat, n, k, size) => {
    const im = new THREE.InstancedMesh(geo, mat, n); own.push(geo);
    for (let i = 0; i < n; i++) {
      dummy.position.set(...inside(k)); dummy.rotation.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3);
      dummy.scale.setScalar(s * size()); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
    }
    pivot.add(im);
  };
  swarm(new THREE.CircleGeometry(1, 5), m.flake, seiten === 20 ? 34 : 22, 0.84, () => 0.035 + Math.random() * 0.05);
  swarm(new THREE.SphereGeometry(1, 10, 8), m.bubble, seiten === 20 ? 26 : 16, 0.88, () => 0.01 + Math.random() * 0.028);
  const loop = (n, k) => new THREE.CatmullRomCurve3(Array.from({length: n}, () => new THREE.Vector3(...inside(k))), true, 'centripetal');
  const tube = (curve, r, mat) => { const g = new THREE.TubeGeometry(curve, 140, r, 7, true); own.push(g); pivot.add(new THREE.Mesh(g, mat)); };
  tube(loop(6, 0.62), s * 0.075, m.smoke);
  /* (Leuchtfaden entfernt: wirkte wie eine EKG-Linie) */
  /* Blitze im Inneren (orange): zackige Entladung zwischen zwei Punkten, mit orangem Lichtblitz, der Rauch und Flocken anleuchtet */
  const flashLight = new THREE.PointLight(0xff8a2a, 0, 0, 1); pivot.add(flashLight);
  let bolt = null;
  const clearBolt = () => { if (bolt) { pivot.remove(bolt.g); bolt.geos.forEach((g) => g.dispose()); bolt = null; } flashLight.intensity = 0; };
  const newBolt = (strength) => {
    clearBolt();
    const a = new THREE.Vector3(...inside(0.82)), b = new THREE.Vector3(...inside(0.82));
    const path = new THREE.CurvePath(), n = 7;
    let prev = a.clone();
    for (let i = 1; i <= n; i++) {
      const p = a.clone().lerp(b, i / n);
      if (i < n) p.add(new THREE.Vector3(...[0, 0, 0].map(() => (Math.random() * 2 - 1) * s * 0.16)));
      path.add(new THREE.LineCurve3(prev, p)); prev = p;
    }
    const g = new THREE.Group(), geos = [new THREE.TubeGeometry(path, n * 3, s * 0.011, 5, false), new THREE.TubeGeometry(path, n * 3, s * 0.03, 5, false)];
    g.add(new THREE.Mesh(geos[0], m.boltCore), new THREE.Mesh(geos[1], m.boltGlow));
    pivot.add(g);
    flashLight.position.copy(a.clone().lerp(b, 0.5)); flashLight.intensity = 90 * strength;
    bolt = {g, geos, life: 1 + Math.floor(Math.random() * 3)};
  };
  const baseY = (0.5 - 0.46) * h;
  const mat4 = new THREE.Matrix4();
  let zapping = 0;
  let lastM = null;
  /* Zoom ändert die Pixeldichte: dann in neuer Auflösung neu zeichnen */
  let mq = matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
  const onZoom = () => {
    mq.removeEventListener('change', onZoom); mq = matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)'); mq.addEventListener('change', onZoom);
    renderer.setPixelRatio(pr()); renderer.setSize(w, h, false); if (lastM) draw(lastM);
  };
  mq.addEventListener('change', onZoom);
  const draw = (M, hop) => {
    lastM = M;
    mat4.set(M[0][0], M[0][1], M[0][2], 0, M[1][0], M[1][1], M[1][2], 0, M[2][0], M[2][1], M[2][2], 0, 0, 0, 0, 1);
    pivot.matrix.copy(mat4); pivot.matrixWorldNeedsUpdate = true;
    root.position.y = baseY + (hop || 0);
    if (hop !== undefined) { if (bolt && --bolt.life <= 0) clearBolt(); else if (!bolt && Math.random() < 0.14) newBolt(0.7); }
    else if (!zapping) clearBolt();
    renderer.render(scene, cam);
  };
  /* Entladung beim Landen; groß = Gewitter (bei der 20) */
  const zap = (big) => {
    cancelAnimationFrame(zapping);
    const t0 = performance.now(), dur = big ? 1100 : 420;
    const step = (now) => {
      if (now - t0 > dur) { zapping = 0; clearBolt(); renderer.render(scene, cam); return; }
      if (!bolt || --bolt.life <= 0) { if (Math.random() < (big ? 0.75 : 0.5)) newBolt(big ? 1.4 : 1); else clearBolt(); }
      renderer.render(scene, cam);
      zapping = requestAnimationFrame(step);
    };
    zapping = requestAnimationFrame(step);
  };
  const dispose = () => { mq.removeEventListener('change', onZoom); cancelAnimationFrame(zapping); clearBolt(); own.forEach((g) => g.dispose()); env.dispose(); renderer.dispose(); renderer.forceContextLoss(); };
  return {canvas: cv, draw, zap, dispose};
};

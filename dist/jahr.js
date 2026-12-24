/* Spieleregal: Jahresrückblick, Seiten zum Durchtippen. Ein Code für App (partien.js öffnet ihn) und lokalen Entwurf (mockups\jahresrueckblick\bauen.ps1).
   D: {jahr, stand, ich, partien: [{spiel, datum, dauer, wer: [{n: Name, s: Sieg, p: Punkte oder ''}]}] (älteste zuerst), regal: [Name], bild: {Name: URL}, zu: Funktion}.
   Zeichnet in ein Shadow DOM, damit sich die Stile nicht mit der App mischen. Rückgabe: Aufräumen. */
(() => {
  const CSS = `:host { --serif: Georgia,"Noto Serif",serif; --sans: "Segoe UI",system-ui,sans-serif; --ink: #f4eee1; --muted: #c3b9a6; --gold: #e2b65c; --line: rgba(244,238,225,.2); }
* { box-sizing: border-box; margin: 0; }
#rahmen { height: 100%; background: #0e0c0a; color: var(--ink); font: 15px/1.45 var(--sans); display: grid; place-items: center; overflow: hidden; }
#buehne { position: relative; width: 100%; height: 100%; overflow: hidden; user-select: none; -webkit-tap-highlight-color: transparent; }
@media (min-width: 500px) { #buehne { width: min(430px, 94vw); height: min(860px, 96vh); border-radius: 14px; box-shadow: 0 30px 90px rgba(0,0,0,.7); } }
#balken { position: absolute; z-index: 5; top: max(12px, env(safe-area-inset-top)); left: 14px; right: 14px; display: flex; gap: 4px; }
#balken i { flex: 1; height: 3px; border-radius: 2px; background: rgba(255,255,255,.24); }
#balken i.an { background: var(--ink); }
section { position: absolute; inset: 0; padding: 50px 26px 74px; display: flex; flex-direction: column; opacity: 0; visibility: hidden; transition: opacity .35s, visibility .35s; background: var(--bg); overflow-y: auto; scrollbar-width: none; }
section.an { opacity: 1; visibility: visible; }
.k { font: 600 11px var(--sans); letter-spacing: .18em; text-transform: uppercase; color: var(--gold); }
h1 { font: 400 46px/1.04 var(--serif); letter-spacing: -.02em; margin-top: 8px; }
h2 { font: 400 32px/1.12 var(--serif); letter-spacing: -.015em; margin-top: 8px; text-wrap: balance; }
.t { color: var(--muted); margin-top: 10px; text-wrap: pretty; }
.klein { color: var(--muted); font-size: 12.5px; margin-top: auto; padding-top: 14px; }
#nav { position: absolute; z-index: 6; left: 0; right: 0; bottom: 0; display: flex; justify-content: space-between; padding: 12px 18px max(14px, env(safe-area-inset-bottom)); pointer-events: none; }
#nav button { pointer-events: auto; font: 600 14px var(--sans); color: var(--ink); background: none; border: 1px solid var(--line); border-radius: 2px; padding: 10px 16px; min-height: 44px; cursor: pointer; }
#nav button:disabled { visibility: hidden; }
button:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
/* Schachtel */
.box { position: relative; display: block; border-radius: 2px; background: #4b3a28 center/cover; box-shadow: inset 0 0 0 1px rgba(255,255,255,.12), 0 12px 26px rgba(0,0,0,.5); aspect-ratio: 1; overflow: hidden; }
.box img { width: 100%; height: 100%; object-fit: cover; display: block; }
.box span { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 6px; font: 400 13px/1.15 var(--serif); }
/* 1 Titel */
.wand { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; transform: rotate(-7deg) scale(1.16); margin: 4px -18px auto; }
#zu { position: absolute; z-index: 6; top: calc(max(12px, env(safe-area-inset-top)) + 8px); right: 10px; width: 44px; height: 44px; border: 0; background: none; color: var(--ink); font: 400 26px/1 var(--sans); cursor: pointer; }
/* Sieger */
.koenig { list-style: none; padding: 0; margin-top: 18px; border-bottom: 1px solid var(--line); }
.koenig li { display: grid; grid-template-columns: 48px 1fr; gap: 14px; align-items: center; padding: 9px 0; border-top: 1px solid var(--line); }
.koenig .box { width: 48px; box-shadow: none; } .koenig .box span { font-size: 9px; padding: 2px; } .koenig b { display: block; font: 400 20px/1.2 var(--serif); } .koenig small { color: var(--muted); font-size: 13px; }
.quote { margin: 20px 0 16px; display: grid; gap: 12px; } .quote div { display: grid; grid-template-columns: 1fr auto; gap: 5px 10px; align-items: baseline; }
.quote b { font: 400 19px/1.1 var(--serif); } .quote span { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; } .quote i { grid-column: 1 / -1; height: 8px; border-radius: 1px; background: linear-gradient(90deg, var(--gold) calc(var(--q) * 1%), rgba(244,238,225,.16) 0); }
.duell { width: 100%; border-collapse: collapse; margin-top: 22px; table-layout: fixed; font-variant-numeric: tabular-nums; } .duell th { font: 600 12.5px var(--sans); color: var(--muted); padding: 6px 2px; overflow: hidden; text-overflow: ellipsis; } .duell tbody th { text-align: left; font: 400 17px var(--serif); color: var(--ink); }
.duell td { height: 46px; text-align: center; border: 1px solid var(--line); font: 400 21px var(--serif); } .duell td.vorn { background: rgba(226,182,92,.26); } .duell td.leer { color: var(--muted); font-size: 15px; } .duell td.selbst { background: rgba(0,0,0,.22); }
/* 2 Zahlen */
.zahl { border-top: 1px solid var(--line); padding: 13px 0 11px; display: flex; align-items: baseline; justify-content: space-between; gap: 14px; }
.zahl b { font: 400 56px/1 var(--serif); font-variant-numeric: tabular-nums lining-nums; }
.zahl span { color: var(--muted); text-align: right; }
.zahlen { margin-top: 26px; border-bottom: 1px solid var(--line); }
/* 3 Monate */
.monate { flex: 1; max-height: 390px; margin-top: 26px; display: grid; grid-template-columns: repeat(12, 1fr); gap: 5px; align-items: end; }
.monate div { height: 100%; display: flex; flex-direction: column; justify-content: end; align-items: center; gap: 6px; font-size: 11.5px; color: var(--muted); }
.monate i { width: 100%; border-radius: 2px 2px 0 0; background: rgba(244,238,225,.32); height: calc(var(--h) * 80%); transform-origin: bottom; }
.monate .top i { background: var(--gold); } .monate .top { color: var(--ink); } .monate b { font-weight: 600; font-size: 13px; min-height: 1.4em; }
.an .monate i, .an .podest .st { animation: hoch .7s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i) * 45ms); }
@keyframes hoch { from { transform: scaleY(0); } }
/* 4 Meistgespielt */
.sieger { width: 62%; margin: 22px auto 18px; } .an .sieger { animation: rein .7s cubic-bezier(.2,.9,.25,1.1) both; }
@keyframes rein { from { transform: translateY(40px) rotate(-5deg); opacity: 0; } }
.liste { list-style: none; padding: 0; margin-top: 16px; }
.liste li { display: grid; grid-template-columns: 40px 1fr auto; gap: 12px; align-items: center; padding: 7px 0; border-top: 1px solid var(--line); }
.liste .box { width: 40px; box-shadow: none; } .liste .box span { font-size: 0; }
.liste b { font: 400 17px/1.2 var(--serif); } .liste em { font: 400 20px var(--serif); font-variant-numeric: tabular-nums; }
/* 5 Podest */
.podest { flex: 1; max-height: 400px; display: flex; align-items: end; justify-content: center; gap: 6px; margin-top: 20px; }
.podest > div { flex: 1; max-width: 96px; height: 100%; display: flex; flex-direction: column; justify-content: end; align-items: center; text-align: center; }
.podest .n { font: 400 18px var(--serif); margin: 6px 0 8px; } .podest svg { width: 38px; }
.podest .st { width: 100%; height: calc(var(--h) * 64%); background: linear-gradient(90deg, #a87843, #c99a60 45%, #9a6b3a); border-top: 6px solid #e0b67c; border-radius: 2px 2px 0 0; transform-origin: bottom; display: grid; align-content: start; justify-items: center; padding-top: 8px; color: #2b1a0a; }
.podest .st b { font: 400 34px/1 var(--serif); } .podest .st small { font-size: 11.5px; }
/* 6 Momente */
.mom { border-top: 1px solid var(--line); padding: 14px 0; display: grid; grid-template-columns: 72px 1fr; gap: 14px; align-items: center; }
.mom .box { width: 72px; } .mom .box span { font-size: 10.5px; } .mom b { display: block; font: 400 20px/1.2 var(--serif); margin: 2px 0; } .mom p { color: var(--muted); font-size: 13.5px; }
.momente { margin-top: 20px; border-bottom: 1px solid var(--line); }
/* 7 Personen */
.wer { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 6px; }
.wer button { font: 600 14px var(--sans); color: var(--ink); background: none; border: 1px solid var(--line); border-radius: 2px; padding: 8px 14px; min-height: 40px; cursor: pointer; }
.wer button[aria-pressed=true] { background: var(--ink); color: #221c14; }
.fakt { border-top: 1px solid var(--line); padding: 12px 0; display: flex; justify-content: space-between; gap: 16px; align-items: baseline; } .fakt span { color: var(--muted); } .fakt b { font: 400 19px/1.25 var(--serif); text-align: right; }
@media (max-height: 820px) { #pers .fakt { padding: 7px 0; } #pers .fakt b { font-size: 17px; } .wer { margin: 12px 0 4px; } }
/* 8 Ungespielt */
.staub { display: grid; grid-template-columns: repeat(5, 1fr); gap: 9px; margin-top: 20px; } .staub .box { box-shadow: 0 4px 10px rgba(0,0,0,.4); } .staub .box span { font-size: 9.5px; padding: 3px; }
/* 9 Karte */
.karte { margin-top: 20px; background: #fbf8f1; color: #22201c; padding: 20px; border-radius: 3px; box-shadow: 0 18px 44px rgba(0,0,0,.45); }
.karte .k { color: #8a5b16; } .karte h3 { font: 400 27px/1.1 var(--serif); margin: 4px 0 14px; padding-bottom: 12px; border-bottom: 1px solid #22201c; }
.karte .fakt { border-color: #e2dccf; padding: 9px 0; } .karte .fakt:first-of-type { border: 0; } .karte .fakt span { color: #6b665e; } .karte .rh { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin-top: 12px; } .karte .box { box-shadow: none; } .karte .box span { color: #f4eee1; font-size: 9.5px; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; z-index: 4; }
@media (max-height: 720px) { h1 { font-size: 38px; } h2 { font-size: 27px; } .zahl b { font-size: 44px; } .sieger { width: 44%; margin: 14px auto 10px; } .mom { padding: 10px 0; } }
@media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }`;
  window.SpieleregalJahr = (wirt, D) => {
    const R = wirt.attachShadow({mode: 'open'});
    R.innerHTML = '<style>' + CSS + '</style><div id="rahmen"><main id="buehne"><div id="balken"></div><canvas id="konfetti"></canvas><button id="zu" type="button" aria-label="Rückblick schließen" hidden>×</button><div id="nav"><button id="zur" type="button">Zurück</button><button id="vor" type="button">Weiter</button></div></main></div>';
    const J = D.jahr, B = R.getElementById('buehne');
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
    const kurz = (s) => { s = s.replace(/ \(.*\)$/, '').replace(' Essential Edition', ''); if (s.length > 26 && s.includes(':')) { const n = s.split(' – ')[1]; s = s.split(':')[0] + (n ? ' ' + n : ''); } return s; };
    const box = (n, c) => `<span class="box ${c || ''}">${D.bild[n] ? `<img src="${D.bild[n]}" alt="">` : `<span>${esc(kurz(n))}</span>`}</span>`;
    const tag = (d) => new Date(d + 'T12:00').toLocaleDateString('de-DE', {day: 'numeric', month: 'long'});
    const M = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
    const und = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' und ' + a[a.length - 1]);
    const zaehl = (a) => { const m = new Map(); a.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0], 'de')); };
    const std = (m) => (m / 60).toLocaleString('de-DE', {maximumFractionDigits: 1});
    /* ---- Auswertung ---- */
    const P = D.partien, runde = P.filter((p) => p.wer.length > 1), mitSieger = runde.filter((p) => p.wer.some((w) => w.s));
    const spiele = zaehl(P.map((p) => p.spiel)), tage = zaehl(P.map((p) => p.datum)), mon = M.map((_, i) => P.filter((p) => +p.datum.slice(5, 7) === i + 1).length);
    const minuten = P.reduce((a, p) => a + p.dauer, 0), mitDauer = P.filter((p) => p.dauer).length;
    const siege = zaehl(runde.flatMap((p) => p.wer.filter((w) => w.s).map((w) => w.n)));
    const personen = zaehl(runde.flatMap((p) => p.wer.map((w) => w.n)));
    const nie = D.regal.filter((n) => !spiele.some((s) => s[0] === n));
    const topM = Math.max(...mon), topMon = M.filter((_, i) => mon[i] === topM);
    const jeTag = new Map(); P.forEach((p) => jeTag.set(p.datum, (jeTag.get(p.datum) || 0) + p.dauer));
    const lang = [...jeTag].sort((a, b) => b[1] - a[1])[0], langP = P.filter((p) => p.datum === lang[0]);
    const punkte = runde.map((p) => ({p, w: p.wer.filter((w) => w.p !== '').sort((a, b) => b.p - a.p)})).filter((x) => x.w.length > 1);
    const eng = punkte.slice().sort((a, b) => (a.w[0].p - a.w[1].p) - (b.w[0].p - b.w[1].p))[0];
    const hoch = punkte.flatMap((x) => x.w.map((w) => ({p: x.p, w}))).sort((a, b) => b.w.p - a.w.p)[0];
    /* Sieger im Detail: Quote, Serie, Könige der Spiele, direkter Vergleich */
    const hat = (p, n) => p.wer.find((w) => w.n === n), pl = (n, a, b) => n + ' ' + (n === 1 ? a : b);
    const bilanz = (n) => {
      const g = mitSieger.filter((p) => hat(p, n)), sg = g.filter((p) => hat(p, n).s); let s = 0, serie = 0;
      g.forEach((p) => { s = hat(p, n).s ? s + 1 : 0; serie = Math.max(serie, s); });
      const opfer = zaehl(sg.flatMap((p) => p.wer.filter((w) => !w.s).map((w) => w.n))), punkt = runde.map((p) => ({p, w: hat(p, n)})).filter((x) => x.w && x.w.p !== '').sort((a, b) => b.w.p - a.w.p)[0];
      return {n, g: g.length, s: sg.length, q: g.length ? Math.round(sg.length / g.length * 100) : 0, serie, arten: new Set(sg.map((p) => p.spiel)).size, opfer, punkt};
    };
    const alle = personen.map((p) => bilanz(p[0])).filter((b) => b.g > 1).sort((a, b) => b.q - a.q || b.g - a.g || a.n.localeCompare(b.n, 'de'));
    const koenige = zaehl(mitSieger.map((p) => p.spiel)).map(([sp, n]) => ({sp, n, l: zaehl(mitSieger.filter((p) => p.spiel === sp).flatMap((p) => p.wer.filter((w) => w.s).map((w) => w.n)))}));
    const deutlich = punkte.filter((x) => x.w[0].s && x.w[0].p > x.w[1].p).sort((a, b) => (b.w[0].p - b.w[1].p) - (a.w[0].p - a.w[1].p))[0];
    const beste = (f) => { const m = Math.max(0, ...alle.map(f)); return {m, l: alle.filter((b) => f(b) === m).map((b) => b.n)}; };
    const siegP = siege.length ? siege.filter((s) => s[1] === siege[0][1]).map((s) => s[0]) : [];
    /* ---- Seiten ---- */
    const S = [];
    const seite = (bg, html, los) => { const s = document.createElement('section'); s.style.setProperty('--bg', bg); s.innerHTML = html; B.insertBefore(s, B.firstChild); S.push({s, los}); return s; };
    const wand = [...spiele.map((s) => s[0]), ...nie].filter((n) => D.bild[n]).slice(0, 16);
    seite('radial-gradient(120% 70% at 50% 100%,#5a3518,transparent 75%),#1d1610', `<div class="wand">${wand.map((n) => box(n)).join('')}</div><p class="k">Spieleregal</p><h1>Unser Spielejahr ${J}</h1><p class="t">Was auf dem Tisch lag, wer gewonnen hat und was noch wartet.</p>`);
    seite('linear-gradient(170deg,#1f4a48,#10201f 80%)', `<p class="k">Das Jahr in Zahlen</p><h2>So viel haben wir gespielt</h2><div class="zahlen">
    <div class="zahl"><b data-z="${P.length}">${P.length}</b><span>Partien</span></div><div class="zahl"><b data-z="${tage.length}">${tage.length}</b><span>Spieltage</span></div>
    <div class="zahl"><b data-z="${spiele.length}">${spiele.length}</b><span>verschiedene Spiele</span></div><div class="zahl"><b data-z="${Math.round(minuten / 60)}">${Math.round(minuten / 60)}</b><span>Stunden,<br>mindestens</span></div></div>
    <p class="klein">Bei ${mitDauer} von ${P.length} Partien ist eine Dauer eingetragen, nur die zählen für die Stunden.</p>`, 'zahlen');
    seite('linear-gradient(170deg,#5c2a1c,#22110c 80%)', `<p class="k">Übers Jahr</p><h2>${topMon.length > 1 ? und(topMon) + ' waren unsere stärksten Monate' : 'Der ' + topMon[0] + ' war unser Spielemonat'}</h2><p class="t">${topM} Partien in einem Monat.${mon.some((m) => !m) ? ' Pause war im ' + und(M.filter((_, i) => !mon[i])) + '.' : ''}</p>
    <div class="monate">${mon.map((m, i) => `<div class="${m === topM ? 'top' : ''}" style="--h:${m / topM};--i:${i}"><b>${m || ''}</b><i></i>${M[i][0]}</div>`).join('')}</div>`);
    seite('linear-gradient(170deg,#24507a,#0f1c2b 80%)', `<p class="k">Meistgespielt</p><h2>${esc(kurz(spiele[0][0]))}: ${spiele[0][1]} Mal</h2>${box(spiele[0][0], 'sieger')}<ul class="liste">${spiele.slice(1, 5).map((s) => `<li>${box(s[0])}<b>${esc(kurz(s[0]))}</b><em>${s[1]}×</em></li>`).join('')}</ul>`);
    const max = siege.length ? siege[0][1] : 0, krone = '<svg viewBox="0 0 40 28" fill="#e2b65c" aria-hidden="true"><path d="M3 25 1 7l10 7L20 1l9 13 10-7-2 18z"/></svg>';
    const reihe = []; siege.slice(0, 5).forEach((s, i) => (i % 2 ? reihe.unshift(s) : reihe.push(s)));
    if (max) seite('linear-gradient(170deg,#4d3a12,#1c150a 80%)', `<p class="k">Siegerehrung</p><h2>${und(siegP)} ${siegP.length > 1 ? 'teilen sich den Jahressieg' : 'holt den Jahressieg'}</h2>
    <div class="podest">${reihe.map(([n, z], i) => `<div style="--h:${.34 + .66 * z / max};--i:${(max - z) * 3 + i}">${z === max ? krone : ''}<span class="n">${esc(n)}</span><div class="st"><b>${z}</b><small>${z === 1 ? 'Sieg' : 'Siege'}</small></div></div>`).join('')}</div>
    <p class="klein" style="margin-top:0">Gezählt sind ${mitSieger.length} von ${runde.length} gemeinsamen Partien, bei den anderen ist kein Sieger eingetragen. Gleichstand zählt für beide.</p>`, 'konfetti');
    if (koenige.length) seite('linear-gradient(170deg,#5b2436,#200e14 80%)', `<p class="k">Könige der Spiele</p><h2>Wer gewinnt was?</h2><ul class="koenig">${koenige.slice(0, 8).map((k) => { const v = k.l.filter((x) => x[1] === k.l[0][1]), rest = k.l.filter((x) => x[1] < k.l[0][1]); return `<li>${box(k.sp)}<div><b>${esc(und(v.map((x) => x[0])))}</b><small>${esc(kurz(k.sp))}: ${v.length > 1 ? 'je ' : ''}${k.l[0][1]} von ${k.n} gewonnen${rest.length ? ', dahinter ' + esc(und(rest.map((x) => x[0]))) : ''}</small></div></li>`; }).join('')}</ul>`);
    if (alle.length > 1) {
      const se = beste((b) => b.serie), ar = beste((b) => b.arten), f = [];
      if (se.m > 1) f.push(['Längste Siegesserie', `${und(se.l)}, ${se.m} in Folge`]);
      if (ar.m > 1) f.push(['Gewinnt am vielseitigsten', `${und(ar.l)}, ${ar.m} Spiele`]);
      if (deutlich) f.push(['Deutlichster Sieg', `${deutlich.w[0].n}, ${pl(deutlich.w[0].p - deutlich.w[1].p, 'Punkt', 'Punkte')} vorn bei ${kurz(deutlich.p.spiel)}`]);
      seite('linear-gradient(170deg,#25506a,#0e1d27 80%)', `<p class="k">Siegquote</p><h2>${esc(und(alle.filter((b) => b.q === alle[0].q).map((b) => b.n)))} ${alle.filter((b) => b.q === alle[0].q).length > 1 ? 'gewinnen' : 'gewinnt'} am zuverlässigsten</h2><div class="quote">${alle.slice(0, 6).map((b) => `<div style="--q:${b.q}"><b>${esc(b.n)}</b><span>${b.q} % · ${b.s} von ${b.g}</span><i></i></div>`).join('')}</div>${f.map((x) => `<div class="fakt"><span>${x[0]}</span><b>${esc(x[1])}</b></div>`).join('')}<p class="klein">Nur Partien mit eingetragenem Sieger, ab zwei Partien.</p>`);
      const d = alle.slice().sort((a, b) => b.g - a.g).slice(0, 5).map((b) => b.n), schlug = (a, b) => mitSieger.filter((p) => hat(p, a) && hat(p, b) && hat(p, a).s && !hat(p, b).s).length, traf = (a, b) => mitSieger.some((p) => hat(p, a) && hat(p, b));
      seite('linear-gradient(170deg,#3d2f63,#161126 80%)', `<p class="k">Direkter Vergleich</p><h2>Wer schlägt wen?</h2><p class="t">So oft hat die Person links gewonnen, während die Person oben verloren hat.</p><table class="duell"><thead><tr><th></th>${d.map((n) => `<th scope="col">${esc(n)}</th>`).join('')}</tr></thead><tbody>${d.map((a) => `<tr><th scope="row">${esc(a)}</th>${d.map((b) => (a === b ? '<td class="selbst"></td>' : !traf(a, b) ? '<td class="leer">–</td>' : `<td class="${schlug(a, b) > schlug(b, a) ? 'vorn' : ''}">${schlug(a, b)}</td>`)).join('')}</tr>`).join('')}</tbody></table><p class="klein">Farbig: führt im direkten Vergleich. Ein Strich heißt, es gab noch keine gewertete gemeinsame Partie.</p>`);
    }
    if (lang[1]) seite('linear-gradient(170deg,#4a2350,#1b0f1e 80%)', `<p class="k">Momente</p><h2>Daran erinnern wir uns</h2><div class="momente">
    <div class="mom">${box(langP[0].spiel)}<div><p>Längster Spieltag, ${tag(lang[0])}</p><b>${std(lang[1])} Stunden ${esc(kurz(langP[0].spiel))}</b><p>${langP.length > 1 ? langP.length + ' Partien' : 'Eine Partie'}. Dabei: ${langP[0].wer.map((w) => esc(w.n)).join(', ')}</p></div></div>
    ${eng ? `<div class="mom">${box(eng.p.spiel)}<div><p>Engste Partie, ${tag(eng.p.datum)}</p><b>${eng.w[0].p === eng.w[1].p ? 'Gleichstand' : pl(eng.w[0].p - eng.w[1].p, 'Punkt', 'Punkte') + ' Abstand'} bei ${esc(kurz(eng.p.spiel))}</b><p>${eng.w.map((w) => esc(w.n) + ' ' + w.p).join(', ')}</p></div></div>` : ''}
    ${hoch ? `<div class="mom">${box(hoch.p.spiel)}<div><p>Meiste Punkte, ${tag(hoch.p.datum)}</p><b>${hoch.w.p} bei ${esc(kurz(hoch.p.spiel))}</b><p>Erreicht von: ${esc(hoch.w.n)}</p></div></div>` : ''}</div>`);
    const pk = D.ich && personen.some((p) => p[0] === D.ich) ? [personen.find((p) => p[0] === D.ich), ...personen.filter((p) => p[0] !== D.ich)] : personen;
    const ps = pk.some((p) => p[1] > 1) && seite('linear-gradient(170deg,#1f4d2c,#0e1d13 80%)', `<p class="k">Persönlich</p><h2>Dein Spielejahr</h2><div class="wer">${pk.filter((p) => p[1] > 1).slice(0, 6).map((p) => `<button data-n="${esc(p[0])}">${esc(p[0])}</button>`).join('')}</div><div id="pers"></div><p class="klein">Zählt nur Partien, bei denen Mitspieler eingetragen sind.</p>`);
    if (ps) {
    const vorn = (l) => { const g = l.filter((x) => x[1] === l[0][1]); return g.length > 3 ? g.length + ' gleichauf (' + l[0][1] + '×)' : und(g.map((x) => kurz(x[0]))) + ' (' + l[0][1] + '×)'; };
    const person = (n) => {
      const m = runde.filter((p) => p.wer.some((w) => w.n === n)), sg = m.filter((p) => p.wer.some((w) => w.n === n && w.s)), ge = m.filter((p) => p.wer.some((w) => w.s));
      const sp = zaehl(m.map((p) => p.spiel)), mit = zaehl(m.flatMap((p) => p.wer.filter((w) => w.n !== n).map((w) => w.n))), bei = zaehl(sg.map((p) => kurz(p.spiel)));
      const z = [['Gemeinsame Partien', m.length], ['Siege', `${sg.length} von ${ge.length} gewerteten`], ['Am häufigsten gespielt', vorn(sp)], ['Am häufigsten dabei', mit[0] ? vorn(mit) : '–']];
      const bi = bilanz(n);
      if (bi.g > 1) z.splice(2, 0, ['Siegquote', bi.q + ' %']);
      if (bei.length) z.push(['Gewonnen bei', und(bei.slice(0, 3).map((b) => b[0]))]);
      if (bi.serie > 1) z.push(['Beste Serie', bi.serie + ' Siege in Folge']);
      if (bi.opfer.length) z.push(['Schlägt am häufigsten', vorn(bi.opfer)]);
      if (bi.punkt) z.push(['Meiste Punkte', bi.punkt.w.p + ' bei ' + kurz(bi.punkt.p.spiel)]);

      R.getElementById('pers').innerHTML = z.map((x) => `<div class="fakt"><span>${x[0]}</span><b>${esc(x[1])}</b></div>`).join('');
      ps.querySelectorAll('.wer button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.n === n));
    };
    ps.querySelector('.wer').addEventListener('click', (e) => { if (e.target.dataset.n) person(e.target.dataset.n); }); person(ps.querySelector('.wer button').dataset.n);
    }
    const zeig = nie.filter((n) => D.bild[n]).slice(0, 20);
    if (nie.length) seite('linear-gradient(170deg,#3c3a36,#171513 80%)', `<p class="k">Noch nicht gespielt</p><h2>${nie.length} Spiele warten auf ${J + 1}</h2><p class="t">Sie stehen im Regal, haben ${J} aber keine eingetragene Partie.</p><div class="staub">${zeig.map((n) => box(n)).join('')}</div>${nie.length > zeig.length ? `<p class="klein">und ${nie.length - zeig.length} weitere</p>` : ''}`);
    seite('radial-gradient(120% 70% at 50% 0%,#5a3518,transparent 75%),#1d1610', `<p class="k">Zum Teilen</p><h2>Danke fürs Mitspielen</h2><div class="karte"><p class="k">Spieleregal</p><h3>Unser Spielejahr ${J}</h3>
    ${[['Partien', P.length], ['Spieltage', tage.length], ['Meistgespielt', kurz(spiele[0][0])], [siegP.length > 1 ? 'Jahressieger' : 'Jahressieg', und(siegP)], ['Stärkster Monat', und(topMon)]].map((x) => `<div class="fakt"><span>${x[0]}</span><b>${esc(x[1])}</b></div>`).join('')}<div class="rh">${spiele.slice(0, 5).map((s) => box(s[0])).join('')}</div></div>
    <p class="klein">Stand: ${tag(D.stand)} ${D.stand.slice(0, 4)}</p>`);
    /* ---- Bedienung ---- */
    const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches, bal = R.getElementById('balken'); bal.innerHTML = S.map(() => '<i></i>').join('');
    const zur = R.getElementById('zur'), vor = R.getElementById('vor'); let i = -1, lauf = 0;
    const zeige = (n) => { if (n < 0 || n >= S.length || n === i) return; i = n; lauf++; S.forEach((x, k) => { x.s.classList.toggle('an', k === n); x.s.inert = k !== n; }); [...bal.children].forEach((b, k) => b.classList.toggle('an', k <= n)); zur.disabled = !n; vor.textContent = n === S.length - 1 ? 'Von vorn' : 'Weiter'; ctx.clearRect(0, 0, cv.width, cv.height); if (!ruhig && S[n].los) ({zahlen, konfetti})[S[n].los](S[n].s, lauf); };
    const weiter = () => zeige(i === S.length - 1 ? 0 : i + 1);
    function zahlen(s, l) { const t0 = performance.now(), b = [...s.querySelectorAll('[data-z]')]; const f = (t) => { const q = l === lauf ? Math.min(1, (t - t0) / 900) : 1; b.forEach((e) => { e.textContent = Math.round(e.dataset.z * (1 - (1 - q) ** 3)); }); if (q < 1 && t - t0 < 1250) requestAnimationFrame(f); setTimeout(() => b.forEach((e) => { e.textContent = e.dataset.z; }), 1300); }; requestAnimationFrame(f); }
    const cv = R.getElementById('konfetti'), ctx = cv.getContext('2d');
    function konfetti(s, l) { cv.width = B.clientWidth; cv.height = B.clientHeight; const f = ['#e2b65c', '#f4eee1', '#c8553d', '#3f8f8a', '#6d9b4e'], t = Array.from({length: 90}, () => ({x: Math.random() * cv.width, y: -20 - Math.random() * cv.height * .6, v: 2 + Math.random() * 2.4, w: Math.random() * 6.3, d: .04 + Math.random() * .1, g: 5 + Math.random() * 5, c: f[Math.random() * 5 | 0]})); const z = () => { if (l !== lauf) return; ctx.clearRect(0, 0, cv.width, cv.height); let da = 0; for (const k of t) { k.y += k.v; k.x += Math.sin(k.w) * .8; k.w += k.d; if (k.y < cv.height + 20) da = 1; ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.w); ctx.scale(1, Math.cos(k.w * 1.7)); ctx.fillStyle = k.c; ctx.fillRect(-k.g / 2, -k.g / 3, k.g, k.g * .66); ctx.restore(); } if (da) requestAnimationFrame(z); }; setTimeout(z, 500); }
    zur.onclick = () => zeige(i - 1); vor.onclick = weiter;
    B.addEventListener('click', (e) => { if (e.target.closest('button')) return; const r = B.getBoundingClientRect(); if (e.clientX - r.left < r.width * .3) zeige(i - 1); else weiter(); });
    const taste = (e) => { if (e.key === 'ArrowRight') weiter(); if (e.key === 'ArrowLeft') zeige(i - 1); };
    addEventListener('keydown', taste);
    if (D.zu) { const z = R.getElementById('zu'); z.hidden = false; z.onclick = D.zu; }
    zeige(0);
    return () => { lauf++; removeEventListener('keydown', taste); };
  };
})();

/* Spieleregal: 3D-Regal als Ansicht neben „Karten“ und „Tabelle“ (Zeichnung in regal3d-gl.js, wird erst bei Bedarf geladen).
   Die vorhandenen Filter gelten auch hier: Passendes rückt vor, der Rest tritt zurück. Antippen zieht die Schachtel heraus und
   öffnet die Detailansicht. Ohne WebGL bleibt alles wie vorher (Regalansicht mit Balken, Karten, Tabelle). Letzte Wahl bleibt auf dem Gerät. */
(() => {
  'use strict';
  const KEY = 'spieleregal-ansicht';
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const webgl = () => { try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return false; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return true; } catch (e) { return false; } };
  const merke = (v) => { try { localStorage.setItem(KEY, v); } catch (e) { /* privat-Modus */ } };
  const gemerkt = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const LISTEN = ['Regal', 'Besitze', 'Unterwegs'];

  window.SpieleregalRegal3D = (ctx) => {
    const kann = webgl();
    let btn = null, view = null, wrap = null, stage = null, canvas = null, note = null, api = null, laedt = null, an = false, stand = '';
    const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
    const ohne = ((ctx.cfg && ctx.cfg.ohneSchachtel) || []).map((x) => new RegExp(x)); /* steckt in der Schachtel eines anderen Spiels */
    const eigene = () => ctx.rows.filter((r) => (r.status === 'Besitze' || r.status === 'Unterwegs') && !ohne.some((x) => x.test(r.spiel)));

    const inject = (frag) => {
      /* Handy: Filter einklappbar, damit das Regal gleich zu sehen ist (gilt auch für Karten und Tabelle) */
      const tb = frag.querySelector('#regal-filter'), vt = frag.querySelector('.bg-viewtg');
      if (tb && vt) {
        const f = h('button', 'pt-btn is-ghost is-sm r3-filter', 'Filter'); f.type = 'button'; f.id = 'r3-filter'; f.setAttribute('aria-expanded', 'false'); f.setAttribute('aria-controls', 'regal-filter');
        f.addEventListener('click', () => f.setAttribute('aria-expanded', String(tb.classList.toggle('is-auf'))));
        vt.before(f);
      }
      if (!kann || !vt) return;
      btn = h('button'); btn.type = 'button'; btn.dataset.view = 'regal3d'; btn.setAttribute('aria-pressed', 'false');
      btn.innerHTML = '<svg class="bg-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3v18M20 3v18M4 21h16M4 12h16M7 12V6h3v6M12 12V7.5h2.5V12M15 21v-6h3v6M7 21v-5h3v5"/></svg>Regal';
      vt.prepend(btn);
      const z = h('button', 'pt-btn is-sm r3-zufall', 'Zufall'); z.type = 'button'; z.id = 'r3-zufall'; z.title = 'Ein passendes Spiel ziehen'; z.addEventListener('click', () => { if (api) api.zufall(); }); vt.before(z);
      view = h('div', 'r3'); view.id = 'regal-3d'; view.hidden = true;
      wrap = h('div', 'r3-wrap'); stage = h('div', 'r3-stage'); canvas = h('canvas', 'r3-c');
      canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Dein Regal in 3D. Antippen öffnet ein Spiel. Als Liste: Ansicht „Karten“ oder „Tabelle“.');
      note = h('p', 'r3-note', 'Regal wird eingeräumt …'); note.setAttribute('role', 'status');
      stage.append(canvas, note); wrap.append(stage); view.append(wrap);
      const k = frag.querySelector('#regal-kartenansicht'); if (k) k.before(view);
    };

    const klick = (v) => { const b = document.querySelector('.bg-viewtg [data-view="' + v + '"]'); if (b) b.click(); };
    const abbruch = (e) => { console.warn('3D-Regal nicht verfügbar', e); api = null; if (btn) btn.hidden = true; if (an) klick('karten'); };
    const lade = () => (laedt = laedt || import('./regal3d-gl.js').then(async (m) => {
      const a = m.create({wrap, stage, canvas, cfg: ctx.cfg || {}, isDark,
        frei: () => { const t = document.getElementById('sr-top'), d = document.getElementById('sr-dock'), sicht = (x) => x && !x.hidden && getComputedStyle(x).display !== 'none'; return {oben: sicht(t) ? t.getBoundingClientRect().bottom : 0, unten: sicht(d) ? d.getBoundingClientRect().top : innerHeight}; },
        onPick: (name, zu) => { if (ctx.openDetail) ctx.openDetail(name, zu); else zu(); }});
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => a.licht());
      api = a; window.SpieleregalRegal3D._api = a;
      await zeichne(); note.hidden = true; wrap.classList.add('is-da');
    }).catch(abbruch));

    /* Bestand und Filter übernehmen; läuft nach jedem Zeichnen der Karten */
    let kette = Promise.resolve();
    const filtern = () => {
      if (api && window.BGU && window.BGU.filterNamen) api.setFilter(window.BGU.filterNamen(ctx.rows));
    };
    const zeichne = () => (kette = kette.then(async () => {
      if (!api) return;
      const rows = eigene(), key = rows.map((r) => r.spiel + '|' + r.status + '|' + (r.foto || '')).join('\n');
      if (key !== stand) { stand = key; await api.setRows(rows); }
      filtern();
    }).catch(abbruch));
    const nachKarten = () => {
      const F = window.BG && window.BG.regal; if (!F) return;
      const f = document.getElementById('r3-filter'); if (f) f.classList.toggle('is-an', Boolean(F.status !== 'Regal' || F.spieler || F.zeit || F.gewicht));
      if (!an) return;
      if (!LISTEN.includes(F.status)) { setTimeout(() => klick('karten'), 0); return; } /* andere Listen stehen nicht im Regal */
      zeichne();
    };

    const ready = () => {
      if (!btn) return;
      document.querySelectorAll('.bg-viewtg [data-view]').forEach((b) => b.addEventListener('click', (ev) => {
        an = b === btn; if (ev.isTrusted) merke(b.dataset.view);
        document.body.classList.toggle('r3-an', an); view.hidden = !an;
        if (!an) return;
        /* Karten bleiben gezeichnet (nur unsichtbar): Detailansicht und „+ Partie“ nutzen sie */
        const k = document.getElementById('regal-kartenansicht'); if (k) k.hidden = false;
        const F = window.BG.regal; if (!LISTEN.includes(F.status)) { const c = document.querySelector('[data-group="regal"][data-key="status"] [data-val="Regal"]'); if (c) c.click(); }
        lade(); if (api) zeichne();
      }));
      const g = gemerkt();
      if (g === 'tabelle') klick('tabelle'); else if (g !== 'karten') btn.click();
    };
    return {inject, ready, wrap: {'regal-karten': (orig) => (el) => { orig(el); nachKarten(); }}};
  };
})();

// Ende-zu-Ende-Prüfung der Simulationsdarstellung in Chrome:
// Oszilloskop (uPlot), Cursor A/B, Trapez-Kennwerte, Zeitlupe & 3D-Strompunkte/Potentialfarben,
// Bode (−3 dB), Simulations-Inspektor (Analyse, Ereignisse, Modelle, extreme, Prüfungen),
// Netze-Liste links sowie alle 6 Pflichtzustände und bühnenbreite Überlappungsfreiheit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeServer, probeChrome, chrome, wurzel } from './probe-cdp.mjs';

const fixture = (name) => JSON.parse(readFileSync(join(wurzel, 'tests', 'fixtures', name), 'utf8'));
const rc = fixture('rc-ladung-tran.json');
const ac = fixture('rc-tiefpass-ac.json');
const zust = fixture('zustaende.json');

let S, C;
before(async () => {
  if (!chrome()) return;
  S = await probeServer({ lager: { rc: rc.aufbau, ac: ac.aufbau } });
  C = await probeChrome(S.basis, S.tmp, { breite: 1500, hoehe: 950 });
});
after(async () => { await C?.ende(); await S?.ende(); });

test('Simulationsleiste, 3D-Bühne, Bode, Inspektor und alle 6 Zustände in Chrome', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  // Fetch-Stub im Seitenkontext NUR für POST /api/app/ohm/simulieren (alles andere geht an Probe-Server)
  await C.sende('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const origFetch = window.fetch.bind(window);
      window.__simAufrufe = [];
      window.__simQueue = [];
      window.__simDefault = null;
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.endsWith('/api/app/ohm/simulieren')) {
          const body = init?.body ? JSON.parse(init.body) : {};
          window.__simAufrufe.push(body);
          const next = window.__simQueue.length ? window.__simQueue.shift() : window.__simDefault;
          const resObj = typeof next === 'function' ? await next(body) : next;
          if (!resObj) return new Response(JSON.stringify({ fehler: 'Fehlt' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
          return new Response(JSON.stringify({ ok: true, ergebnis: resObj }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return origFetch(input, init);
      };
    })()`,
  });

  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  await C.bis('document.readyState === "complete"');
  await C.js(`localStorage.setItem('ohmwerk:aufbau', 'rc')`);
  await C.sende('Page.reload');
  assert.ok(await C.bis(`document.querySelector('#links [data-blatt="simulation"]') && document.querySelectorAll('#links .ow-z').length >= 5`), 'Werkbank geladen');

  // Vorab eine verzögerte Antwort in __simQueue stellen, um „rechnet“ (alte Kurven grau) später zu prüfen, jetzt zuerst RC-Tran sofort liefern
  await C.js(`window.__simDefault = ${JSON.stringify(rc.ergebnis)}`);

  // 1. Auf Reiter „Simulation“ schalten
  await C.js(`document.querySelector('[data-blatt="simulation"]').click()`);
  assert.ok(await C.bis(`document.querySelector('.ow-sim-leiste .uplot canvas')`), 'uPlot-Oszilloskop gerendert');

  // Prüfe genau ein sichtbarer Hauptknopf in der ganzen Ansicht (#ow-plus) und Neu simulieren als Nebenknopf
  const knoepfe = await C.js(`({ haupt: [...document.querySelectorAll('.kn.haupt')].filter(x => x.offsetParent !== null).map(x => x.id), neuHatHaupt: document.querySelector('#ow-neu-simulieren')?.classList.contains('haupt') ?? null })`);
  assert.deepEqual(knoepfe.haupt, ['ow-plus'], 'Einziger sichtbarer Hauptknopf bleibt + Bauteil im Kopf');
  assert.equal(knoepfe.neuHatHaupt, false, 'Neu simulieren ist ein Nebenknopf');

  // Aufruf an /api/app/ohm/simulieren prüfen
  const aufrufe1 = await C.js(`window.__simAufrufe`);
  assert.equal(aufrufe1[0].id, 'rc');
  assert.equal(aufrufe1[0].analyse.art, 'tran');

  // 2. Oszilloskop, Cursor, Trapez-Tabelle, Inspektor & Netze-Liste links
  const ui = await C.js(`(() => {
    const W = document.querySelector('.ow-sim-leiste');
    const R = document.querySelector('#rechts');
    const L = document.querySelector('#links');
    return {
      status: W.querySelector('.ow-sim-statuszeile')?.textContent ?? '',
      delta: W.querySelector('.ow-sim-delta')?.textContent ?? '',
      zeilen: W.querySelectorAll('.ow-sim-tabelle tbody tr').length,
      chips: W.querySelectorAll('.ow-kanal-chip').length,
      regler: !!W.querySelector('.ow-zeit-regler'),
      lupe: !!W.querySelector('.ow-zeitlupe'),
      inspStatus: R.querySelector('.ow-sim-status')?.textContent ?? '',
      ereignisZahl: R.querySelectorAll('.ow-sim-ereignis-zeile').length,
      modelle: [...R.querySelectorAll('.ow-sim-modell-zeile')].map(x => x.textContent),
      grenzen: R.querySelectorAll('.ow-sim-grenze').length,
      netze: [...L.querySelectorAll('.ow-netz-zeile')].map(x => x.dataset.netzId),
      legenden: document.querySelectorAll('.ow-legende-karte').length,
      ebenen: [...document.querySelectorAll('#ow-ebenen b.on')].map(x => x.dataset.ebene),
    };
  })()`);
  assert.match(ui.status, /Gelöst/);
  assert.match(ui.status, /419 Schr\./);
  assert.match(ui.delta, /Δt =/);
  assert.match(ui.delta, /1\/Δt =/);
  assert.ok(ui.zeilen >= 2 && ui.chips >= 2, 'Mehrere Kanäle aktiv');
  assert.equal(ui.regler, true);
  assert.equal(ui.lupe, true);
  assert.match(ui.inspStatus, /Zeitbereich gelöst/);
  assert.ok(ui.ereignisZahl >= 1, 'Taster-Ereignis im Inspektor');
  assert.ok(ui.modelle.some((m) => m.includes('Lehrbuch')) && ui.modelle.some((m) => m.includes('Gleichung')), 'Modelle zeigen Gleichung & Lehrbuch');
  assert.ok(ui.grenzen >= 3, 'Grenzen aus extreme als Balken');
  assert.ok(ui.netze.includes('N2') && ui.netze.includes('N0'), 'Netze-Liste links sichtbar');
  assert.equal(ui.legenden, 2, 'Spannungs- und Strom-Legende sichtbar');
  assert.deepEqual(ui.ebenen, ['strom', 'spannung']);

  // 3. Zeitleiste auf t = 8 ms setzen: N2-Spannung & 3D-Punkte > 0 & Potential-Meshes aktiv
  await C.js(`(async () => (await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe().simZeitSetzen(0.008))()`);
  const bei8ms = await C.js(`(async () => {
    const h = (await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe();
    const sb = h.w3.simBuehne;
    return {
      zeitTxt: document.querySelector('.ow-zeit-wert')?.textContent,
      n2Text: document.querySelector('[data-netz-id="N2"] .ow-netz-wert')?.textContent,
      punkte: sb.punktKern.count,
      streifen: sb.potentialGruppe.visible && sb.potentialGruppe.children.length > 0,
      tabelle: document.querySelector('.ow-sim-tabelle')?.textContent ?? '',
    };
  })()`);
  assert.equal(bei8ms.zeitTxt, '8 ms');
  // U_C(8 ms) = 9*(1 - exp(-6/4.7)) ≈ 6,49 V
  assert.match(bei8ms.n2Text, /6,4\d V|6,5 V/);
  assert.ok(bei8ms.punkte > 0, '3D-Strompunkte gezeichnet');
  assert.equal(bei8ms.streifen, true, '3D-Potentialstreifen sichtbar');

  // prefers-reduced-motion: stehende Pfeile statt bewegter Kugeln
  await C.sende('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.ok(await C.bis(`(await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe().w3.simBuehne.pfeilKern.count > 0`), 'Stehende Pfeile bei prefers-reduced-motion');
  const pfeilCheck = await C.js(`(async () => {
    const h = (await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe();
    h.w3?.simBuehne && document.querySelector('[data-ebene="strom"]').click();
    document.querySelector('[data-ebene="strom"]').click();
    return { pfeile: h.w3.simBuehne.pfeilKern.count, kugeln: h.w3.simBuehne.punktKern.count, legende: document.querySelector('.ow-legende-strom')?.textContent ?? '' };
  })()`);
  assert.ok(pfeilCheck.pfeile > 0 && pfeilCheck.kugeln === 0);
  assert.match(pfeilCheck.legende, /Stehende Pfeile/);
  await C.sende('Emulation.setEmulatedMedia', { features: [] });

  // 4. Leere Kanalliste testen & wiederherstellen
  await C.js(`document.querySelector('[data-sim-akt="kanal-menu"]').click(); document.querySelector('[data-sim-akt="kanaele-leeren"]').click();`);
  assert.ok(await C.bis(`document.querySelector('.ow-sim-leere-kanaele')`), 'Leere Kanalliste angezeigt');
  assert.equal(await C.js(`document.querySelectorAll('.ow-sim-leiste .uplot').length`), 0);
  await C.js(`document.querySelector('[data-sim-akt="standard-kanaele"]').click()`);
  assert.ok(await C.bis(`document.querySelector('.ow-sim-leiste .uplot canvas')`), 'Standardkanäle wiederhergestellt');

  // 5. Selbsttätiges Neurechnen nach Aufbau-Änderung (Entprellung) + Zustand „rechnet“ (alte Kurven grau)
  await C.js(`window.__simAufrufeCount = window.__simAufrufe.length;
    (async () => {
      const W = (await import(location.origin + '/app/bereiche/werkbank.js')).default;
      const g = await import(location.origin + '/app/gemeinsam.js');
      const h = W.pruefhilfe();
      await g.post('/api/app/ohm/aufbau/rc/bauteil/R1', { basis: h.st.aufbau.basis, werte: { R: { wert: '1,2k', quelle: 'einstellung' } } });
      await W.vorZustand();
    })();`);
  assert.ok(await C.bis(`window.__simAufrufe.length > window.__simAufrufeCount`), 'Selbsttätiges Neurechnen nach Aufbau-Änderung (entprellt)');

  await C.js(`window.__simQueue.push(() => new Promise((ok) => { window.__simResolve = () => ok(${JSON.stringify(rc.ergebnis)}); }));
    document.querySelector('#ow-neu-simulieren').click();`);
  assert.ok(await C.bis(`document.querySelector('.ow-sim-leiste.rechnet') && document.querySelector('.ow-sim-badge.rechnet')`), 'Zustand „rechnet“ mit grauen Altkurven sichtbar');
  assert.equal(await C.js(`document.querySelectorAll('.ow-sim-leiste .uplot canvas').length >= 1`), true, 'Altkurven bleiben grau im Hintergrund');
  await C.js(`window.__simResolve?.()`);
  assert.ok(await C.bis(`!document.querySelector('.ow-sim-leiste.rechnet')`), 'Lauf beendet');

  // 6. Zustände „nicht_konvergiert“, „bauteil_nicht_gerechnet“, „keine_quelle“, „ac_ohne_erregung“
  const pruefeZustand = async (payload, checkExpr, desc) => {
    await C.js(`window.__simQueue.push(${JSON.stringify(payload)}); document.querySelector('#ow-neu-simulieren').click();`);
    assert.ok(await C.bis(checkExpr), desc);
  };

  await pruefeZustand(zust.nicht_konvergiert,
    `document.querySelectorAll('.ow-sim-leiste .uplot').length === 0 && /Nicht konvergiert/.test(document.querySelector('.ow-sim-zustand.fehler')?.textContent ?? '') && /4,12 ms/.test(document.querySelector('.ow-sim-zustand.fehler')?.textContent ?? '')`,
    'Nicht konvergiert: Kurven weg, Zeitpunkt und Grund in Rot');

  await pruefeZustand(zust.bauteil_nicht_gerechnet,
    `/Kapazität C fehlt/.test(document.querySelector('.ow-sim-warnband')?.textContent ?? '') && /nicht gerechnet/.test(document.querySelector('[data-modell-teil="C1"]')?.textContent ?? '')`,
    'Bauteil nicht gerechnet in Orange');

  await pruefeZustand(zust.keine_quelle,
    `/Keine Quelle/.test(document.querySelector('.ow-sim-zustand.offen')?.textContent ?? '')`,
    'Keine Quelle angezeigt');

  await pruefeZustand(zust.ac_ohne_erregung,
    `/Wechselstrom ohne Erregung/.test(document.querySelector('.ow-sim-zustand.offen')?.textContent ?? '')`,
    'AC ohne Erregung angezeigt');

  // 7. Wechselstrom / Bode-Diagramm (f_g = 1,59 kHz)
  await C.js(`window.__simDefault = ${JSON.stringify(ac.ergebnis)};
    (async () => (await import(location.origin + '/app/bereiche/werkbank.js')).default.zustandSetzen({ aufbau: 'ac' }))()`);
  assert.ok(await C.bis(`document.querySelector('#links [data-blatt="simulation"]')`), 'AC-Aufbau geladen');
  // Erst Zeitbereich, dann Wechselstrom am selben Aufbau: Bode darf den Kanal nicht aus dem Zeitbereich erben
  // (gefunden am 16.12.2026: Bode zeigte danach den Quellenknoten, flach 0 dB, statt des Filterausgangs)
  await C.js(`window.__simDefault = ${JSON.stringify(rc.ergebnis)};
    document.querySelector('[data-blatt="simulation"]').click();
    (async () => {
      const h = (await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe();
      h.st.simAnalyse = { art: 'tran', t_stop: 0.02, t_schritt: 5e-5 };
      h.simStarten();
    })()`);
  assert.ok(await C.bis(`document.querySelector('.ow-sim-leiste .uplot canvas') && !document.querySelector('.ow-sim-bode-plots')`), 'Zeitbereich vor Wechselstrom gerendert');
  await C.js(`window.__simDefault = ${JSON.stringify(ac.ergebnis)};
    (async () => {
      const h = (await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe();
      h.st.simAnalyse = { art: 'ac', quelle: 'B1', f_start: 10, f_stop: 1000000, punkte_je_dekade: 20 };
      h.simStarten();
    })()`);
  assert.ok(await C.bis(`document.querySelectorAll('.ow-sim-bode-plots .uplot canvas').length === 2`), 'Bode-Diagramm mit Betrag und Phase gerendert');
  const bodeTxt = await C.js(`document.querySelector('.ow-sim-bode-grid')?.textContent ?? ''`);
  assert.match(bodeTxt, /1,59 kHz/);
  assert.match(bodeTxt, /−45°|45°/);

  // 8. Überlappungsfreiheit auf der Bühne bei 1600, 1440, 1280, 1180 px
  const beruehrt = (a, b) => a && b && a.right > b.left - 2 && b.right > a.left - 2 && a.bottom > b.top - 2 && b.bottom > a.top - 2;
  for (const breite of [1600, 1440, 1280, 1180]) {
    await C.sende('Emulation.setDeviceMetricsOverride', { width: breite, height: 900, deviceScaleFactor: 1, mobile: false });
    await C.bis('true');
    const r = await C.js(`(() => {
      const box = (s) => { const e = document.querySelector(s); if (!e) return null; const x = e.getBoundingClientRect(); return { left: x.left, right: x.right, top: x.top, bottom: x.bottom }; };
      return { eb: box('.ow-oben-links'), wk: box('#ow-werkzeuge'), an: box('#ow-ansicht'), bg: box('.ow-buehne') };
    })()`);
    assert.ok(!beruehrt(r.eb, r.wk), `Ebenen und Werkzeuge bei ${breite} px getrennt`);
    assert.ok(!beruehrt(r.eb, r.an), `Ebenen und Ansichten bei ${breite} px getrennt`);
    assert.ok(!beruehrt(r.wk, r.an), `Werkzeuge und Ansichten bei ${breite} px getrennt`);
    assert.ok(r.eb.left >= r.bg.left && r.eb.right <= r.bg.right, `Ebenen in Bühne bei ${breite} px`);
  }

  assert.deepEqual(C.fehler, [], `Keine Browserfehler erwartet: ${C.fehler.join('; ')}`);
});

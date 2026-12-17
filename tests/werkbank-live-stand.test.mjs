// Mensch und Agent am selben Aufbau: Der App-Chat meldete am 16.12.2026 (docs/BUGS.md), dass die offene Werkbank nach aufbau_schritte
// mit 23 Bauteilen und bauteil_aendern den alten Stand zeigte, zustand_lesen die alte basis nannte und zustand_setzen ein neues Teil nicht fand.
// Ursache: zustand_lesen und zustand_setzen antworteten aus dem Speicher der Werkbank, die erst mit dem nächsten Takt (1,8 s) samt Rechnung nachzog.
// Jetzt holt der Bereich vorher den Stand des Servers (vorZustand, public/app-werkzeuge.js). Chrome ohne Fenster, Probe-Server, Temp-Ordner.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { probeServer, probeChrome, chrome } from './probe-cdp.mjs';

const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', name: 'Steckbrett', lage: { x: 0, z: 0, drehung: 0 } };
const R = (id, a, b) => ({ id, typ: 'widerstand-0207', modell: 'widerstand', werte: { R: { wert: 220, quelle: 'katalog' } }, pins: { 1: `S1:${a}`, 2: `S1:${b}` } });
let S, C;
before(async () => {
  if (!chrome()) return;
  S = await probeServer({ lager: { test: { ohmwerk: 1, titel: 'Test', traeger: [S1], bauteile: [R('R1', 'c10', 'c14'), R('R2', 'd20', 'd24')], leitungen: [], messungen: [], masse: [] } } });
  C = await probeChrome(S.basis, S.tmp);
});
after(async () => { await C?.ende(); await S?.ende(); });

test('zustand_lesen und zustand_setzen gleich nach aufbau_schritte sehen den neuen Stand', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  await C.js(`localStorage.setItem('ohmwerk:aufbau','test')`); await C.sende('Page.reload');
  assert.ok(await C.bis(`!!document.querySelector('#links') && document.readyState === 'complete'`));
  await C.js(`(async () => { window.probeW = (await import(location.origin + '/app/bereiche/werkbank.js')).default; return true; })()`);   // bis() prüft synchron
  assert.ok(await C.bis(`(() => { try { return window.probeW.pruefhilfe().st.aufbau?.bauteile?.length === 2; } catch { return false; } })()`), 'Aufbau geladen');
  const basis = (await S.get('/api/app/ohm/aufbau/test')).d.aufbau.basis;
  const schritte = Array.from({ length: 23 }, (_, i) => ({ was: 'bauteil_einsetzen', typ: 'widerstand-0207', anker: `S1:${i < 12 ? 'a' : 'h'}${1 + 5 * (i % 12)}` }));
  const r1 = await S.post('/api/app/ohm/aufbau/test/schritte', { basis, schritte }); assert.equal(r1.code, 200, JSON.stringify(r1.d).slice(0, 300));
  const r2 = await S.post('/api/app/ohm/aufbau/test/schritte', { basis: r1.d.aufbau.basis, schritte: [{ was: 'bauteil_aendern', teil: 'R1', werte: { R: 470 } }] });
  assert.equal(r2.code, 200); const ziel = r2.d.aufbau.basis;
  // sofort, ohne auf den Takt der Werkbank zu warten (so rief der App-Chat)
  const z = (await C.werkzeug('zustand_lesen')).zustand.bereichWerte;
  assert.equal(z.basis, ziel, 'zustand_lesen nennt die neue basis'); assert.equal(z.teile.length, 25, 'alle Teile');
  const neu = z.teile.at(-1);   // eines der neuen Teile
  const s = await C.werkzeug('zustand_setzen', { werte: { auswahl: neu } });
  assert.equal(s.ok, true, JSON.stringify(s).slice(0, 300)); assert.equal(s.zustand.bereichWerte.auswahl?.id, neu, 'neues Teil gewählt');
  assert.deepEqual(C.fehler, [], 'keine Fehler in der Konsole');
});

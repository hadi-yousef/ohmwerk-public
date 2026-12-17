// Modellbelege (werkzeuge/ohm/modellbelege.mjs, public/ohm/modellstatus.js): Für Teile ohne geprüftes 3D-Modell Herkunft und reale
// Maße erfassen und prüfen, Ersatzkörper klar markieren, keine erfundenen Zahlen. Geprüft an einem Probe-Server mit Temp-Ordnern, nie an echten Daten.
//  1. Prüfung: Datenblatt braucht Hersteller, Teilenummer und Seite; Messung braucht Gerät und Datum und kommt nur aus dem Fenster; Grenzen, Abgleich.
//  2. Stand je Typ: geprüftes Modell oder Ersatz, Herkunft der Maße; LED-Gehäuse bleiben beim Biegen erhalten.
//  3. Ein geprüfter Beleg wirkt: Kollisionen mit belegten Maßen, Biegen mit belegter Beinlänge; ein unvollständiger wirkt nicht.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pruefen } from '../werkzeuge/ohm/modellbelege.mjs';
import { modellStatus } from '../public/ohm/modellstatus.js';
import { kollisionen } from '../werkzeuge/kollision.mjs';
import { biegungPruefen } from '../public/ohm/beine.js';
import { probeServer } from './probe-cdp.mjs';
import { fenster } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const modelle = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'));
const E = (typ) => katalog.bauteile.find((e) => e.typ === typ);
// Erfundene Beispielwerte für die Prüfung (kein echtes Datenblatt): Hersteller „Beispiel“, Teilenummer „X-1“
const DB = { art: 'datenblatt', hersteller: 'Beispiel', teilenummer: 'X-1', fundstelle: 'Beispiel X-1 Rev. 1, S. 2' };
const fehlerVon = (p) => p.befunde.filter((b) => b.stufe === 'fehler').map((b) => b.text).join(' ');

test('Prüfung der Herkunft, der Maße und der Kontakte', () => {
  const gut = pruefen({ herkunft: DB, koerper: { form: 'zylinder', durchmesser: '5,0', hoehe: 3 } }, E('kerko'));
  assert.equal(gut.status, 'geprueft', fehlerVon(gut)); assert.deepEqual(gut.koerper, { form: 'zylinder', durchmesser: 5, hoehe: 3 });
  assert.match(fehlerVon(pruefen({ herkunft: { ...DB, fundstelle: 'Datenblatt' }, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } }, E('kerko'))), /Fundstelle mit Seite/);
  assert.match(fehlerVon(pruefen({ herkunft: { art: 'datenblatt' }, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } }, E('kerko'))), /Hersteller fehlt.*Teilenummer fehlt/);
  assert.match(fehlerVon(pruefen({ herkunft: { art: 'gemessen', geraet: 'Messschieber', datum: '2026-12-15' }, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } }, E('kerko'), { wer: 'agent' })), /Ein Agent hat kein Messgerät/);
  assert.equal(pruefen({ herkunft: { art: 'gemessen', geraet: 'Messschieber', datum: '2026-12-15' }, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } }, E('kerko')).status, 'geprueft');
  assert.match(fehlerVon(pruefen({ herkunft: DB, koerper: { form: 'zylinder', durchmesser: -1, hoehe: 3 } }, E('kerko'))), /keine Länge/);
  assert.match(fehlerVon(pruefen({ herkunft: DB }, E('kerko'))), /Nichts zu belegen/);
  // Rastermaß gegen den Fußabdruck: Hinweis, kein Fehler (Beine werden gespreizt)
  const r = pruefen({ herkunft: DB, kontakte: { raster_mm: 5.0 } }, E('kerko'));
  assert.equal(r.status, 'geprueft'); assert.match(r.befunde.find((b) => b.stufe === 'hinweis').text, /5 mm ≠ Fußabdruck im Katalog 5,08 mm|5 mm ≠ Fußabdruck im Katalog 5.08 mm/);
  // Abgleich mit dem Katalog, wo er belegte Maße hat
  const led = pruefen({ herkunft: DB, koerper: { form: 'zylinder', durchmesser: 8, hoehe: 8.6 } }, E('led-5mm-rot'));
  assert.match(led.befunde.find((b) => b.stufe === 'hinweis').text, /weicht mehr als 10 %/);
});

test('Stand je Typ: geprüftes Modell oder Ersatz mit Herkunft der Maße', () => {
  const led = modellStatus({ typ: 'led-5mm-rot', eintrag: E('led-5mm-rot'), modelle });
  assert.equal(led.art, 'modell'); assert.equal(led.masse, 'katalog'); assert.equal(led.beine, 'katalog');
  const gebogen = modellStatus({ typ: 'led-5mm-rot', eintrag: E('led-5mm-rot'), modelle, gebogen: true });
  assert.equal(gebogen.art, 'modell'); assert.match(gebogen.text, /berechneten Beinen/);
  const fehlt = modellStatus({ typ: 'led-5mm-rot', eintrag: E('led-5mm-rot'), modelle, gebogen: true, geladen: false });
  assert.equal(fehlt.art, 'ersatz'); assert.match(fehlt.grund, /Modelldatei/);
  const kerko = modellStatus({ typ: 'kerko', eintrag: E('kerko'), modelle, wert: () => 4.7e-9 });
  assert.equal(kerko.art, 'ersatz'); assert.equal(kerko.masse, 'offen'); assert.match(kerko.masse_text, /keine Kollisionsprüfung/);
  const belegt = modellStatus({ typ: 'kerko', eintrag: E('kerko'), modelle, wert: () => 4.7e-9, beleg: { status: 'geprueft', herkunft: DB, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } } });
  assert.equal(belegt.masse, 'modellbeleg'); assert.match(belegt.masse_text, /S\. 2/);
  const halb = modellStatus({ typ: 'kerko', eintrag: E('kerko'), modelle, beleg: { status: 'unvollstaendig', befunde: [{ stufe: 'fehler', text: 'Hersteller fehlt.' }] } });
  assert.equal(halb.masse, 'offen'); assert.deepEqual(halb.beleg_offen, ['Hersteller fehlt.']);
});

test('Geprüfter Beleg wirkt auf Kollisionen und Biegen, unvollständiger nicht', () => {
  const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } };
  const a = { traeger: [S1], bauteile: [{ id: 'C1', typ: 'kerko', modell: 'kondensator', werte: {}, pins: { 1: 'S1:c5', 2: 'S1:c7' } }, { id: 'D1', typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: 'S1:d5', K: 'S1:d6' } }], leitungen: [] };
  assert.deepEqual(kollisionen(a, katalog).offen.map((o) => o.teil), ['C1']);
  const geprueft = new Map([['kerko', { status: 'geprueft', herkunft: DB, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } }]]);
  const k = kollisionen(a, katalog, geprueft);
  assert.equal(k.offen.length, 0); assert.equal(k.kollisionen.length, 1); assert.match(k.kollisionen[0].grund, /Modellbeleg: Beispiel X-1 Rev\. 1, S\. 2/);
  assert.equal(kollisionen(a, katalog, new Map([['kerko', { ...geprueft.get('kerko'), status: 'unvollstaendig' }]])).offen.length, 1, 'unvollständig zählt nicht');
  // Beinlänge aus dem Beleg erlaubt das Biegen eines Elkos
  const beleg = { status: 'geprueft', herkunft: DB, kontakte: { beine: { laenge_min: 15, biegung_abstand_min: 2 } } };
  assert.equal(biegungPruefen(E('elko-100u-35v'), { versatz_mm: [3, 0], hoehe_mm: 2 }, ['+', '-'], beleg).ok, true);
  assert.equal(biegungPruefen(E('elko-100u-35v'), { versatz_mm: [10, 0], hoehe_mm: 2 }, ['+', '-'], beleg).ok, true, '3 + 2 + 10 = 15 ≤ 15');
  assert.equal(biegungPruefen(E('elko-100u-35v'), { versatz_mm: [11, 0], hoehe_mm: 2 }, ['+', '-'], beleg).ok, false, '3 + 2 + 11 = 16 > 15');
});

let S;
before(async () => { S = await probeServer({}); });
after(async () => { await S?.ende(); });

test('Schnittstelle: eintragen, prüfen, lesen; Agent darf keine Messwerte eintragen', async () => {
  const post = async (p, o, kopf = {}) => { const r = await fetch(S.basis + p, { method: 'POST', headers: { ...fenster(S.basis), 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o) }); return { code: r.status, d: await r.json() }; };
  const vorher = await (await fetch(`${S.basis}/api/app/ohm/modellbelege?typ=kerko`)).json();
  assert.equal(vorher.typen.length, 1); assert.equal(vorher.typen[0].art, 'ersatz'); assert.equal(vorher.typen[0].beleg, null);
  const ag = await post('/api/app/ohm/modellbelege/kerko', { herkunft: { art: 'gemessen', geraet: 'Messschieber', datum: '2026-12-15' }, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } }, { 'x-engine-aktion': 'probe' });
  assert.equal(ag.code, 200); assert.equal(ag.d.ok, false); assert.equal(ag.d.beleg.status, 'unvollstaendig'); assert.equal(ag.d.beleg.wer, 'agent');
  const fe = await post('/api/app/ohm/modellbelege/kerko', { herkunft: { art: 'gemessen', geraet: 'Messschieber', datum: '2026-12-15' }, koerper: { form: 'zylinder', durchmesser: 5, hoehe: 3 } });
  assert.equal(fe.d.ok, true); assert.equal(fe.d.masse, 'modellbeleg'); assert.equal(fe.d.beleg.frueher.length, 1, 'voriger Stand bleibt');
  const zu = await post('/api/app/ohm/modellbelege/kerko', { zurueckziehen: true });
  assert.equal(zu.d.beleg.status, 'zurueckgezogen'); assert.equal(zu.d.masse, 'offen');
  assert.equal((await post('/api/app/ohm/modellbelege/gibt-es-nicht', { herkunft: DB })).code, 404);
});

// Katalogtypen der Gruppe „Strom und Antrieb“: gängige Module und Motoren bekommen einen Typ mit belegter
// Pinbelegung. Alle vier stecken nicht im Steckbrett (Lötaugen, Schraubklemmen, gewinkelte Stifte, Motorkabel): Sie stehen daneben („frei“ wie
// batterie-9v), nur die Leitungen stecken. Geprüft ohne Server (werkzeuge/ohmwerk.mjs) in einem Temp-Ordner, Rechnung mit dem Rechenkern.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fassungFuer, freiFassungFuer } from '../public/ohm/modellmass.js';
import { kollisionen } from '../werkzeuge/kollision.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-strom-antrieb-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
process.env.OHMWERK_BIBLIOTHEK = join(tmp, 'bibliothek');
const O = await import('../werkzeuge/ohmwerk.mjs');
const K = JSON.parse(readFileSync(new URL('../bauteile/katalog.json', import.meta.url), 'utf8'));
const M = JSON.parse(readFileSync(new URL('../bauteile/modelle.json', import.meta.url), 'utf8'));

// Pinnamen je Typ, Beleg in „quellen“ des Eintrags (Produktbild, Foto eines Exemplars, Maßzeichnung, Anleitung)
const TYPEN = {
  'abwaertswandler-hw411-lm2596': ['IN+', 'IN-', 'OUT+', 'OUT-'],
  'wandler-zk-4kx': ['IN+', 'IN-', 'OUT+', 'OUT-'],
  'relaismodul-2k-srd05': ['GND', 'IN1', 'IN2', 'VCC', 'JD-VCC', 'K1-NO', 'K1-COM', 'K1-NC', 'K2-NO', 'K2-COM', 'K2-NC'],
  'schrittmotor-nema17-17he15-1504s': ['A+', 'A-', 'B+', 'B-'],
};
const eintrag = (typ) => K.bauteile.find((b) => b.typ === typ);

// Beleg: (nichts erfinden: jede Pinfolge und jeder Wert mit Fundstelle)
test('Einträge: frei neben dem Brett, Modell verbinder, Pins wie belegt, jeder Wert mit Quelle', () => {
  const typen = K.bauteile.map((b) => b.typ);
  assert.equal(new Set(typen).size, typen.length, 'Typkennungen eindeutig');
  for (const [typ, pins] of Object.entries(TYPEN)) {
    const e = eintrag(typ); assert.ok(e, `${typ} fehlt`);
    assert.equal(e.frei, true, `${typ}: steht neben dem Brett`);
    assert.equal(e.modell, 'verbinder', `${typ}: keine Rechnung`);
    assert.deepEqual(e.pins.map((p) => p.name), pins, `${typ}: Pins`);
    for (const p of e.pins) { assert.equal(p.dx, undefined, `${typ}.${p.name}: kein Fußabdruck`); assert.ok(p.titel, `${typ}.${p.name}: Titel`); }
    assert.ok(e.quellen?.length && e.quellen.every((q) => q.was && q.fundstelle), `${typ}: Quellen`);
    for (const [n, w] of Object.entries(e.werte)) {
      assert.ok(['datenblatt', 'aufdruck', 'gemessen', 'katalog', 'annahme', 'einstellung', 'offen'].includes(w.quelle), `${typ}.${n}: Quelle`);
      if (w.quelle === 'datenblatt') assert.ok(w.fundstelle, `${typ}.${n}: Datenblatt ohne Fundstelle`);
    }
    assert.match(e.hinweis, /neben dem Steckbrett|steckt nicht im Steckbrett/, `${typ}: Hinweis zum Steckbrett`);
    assert.doesNotMatch(e.hinweis, /Inventar: \d/, `${typ}: keine Stückzahl aus einem privaten Bestand (öffentliche Fassung)`);
  }
});

// Beleg: Maßzeichnung 17HE15-1504S (OYOSTEPPER, 6.7.2022), Tabelle „Type of connection“; Anleitung ZK-4KX, Tips 1
test('Belegte Einzelheiten: Farben des Motors, Kontakte des Relais, IN− und OUT− beim ZK-4KX', () => {
  const nema = eintrag('schrittmotor-nema17-17he15-1504s'), titel = (e, n) => e.pins.find((p) => p.name === n).titel;
  for (const [pin, farbe] of [['A+', 'schwarz'], ['A-', 'blau'], ['B+', 'grün'], ['B-', 'rot']]) assert.match(titel(nema, pin), new RegExp(farbe), pin);
  assert.equal(nema.werte.R_phase.wert, 2.3); assert.equal(nema.werte.I_phase.wert, 1.5);
  const rel = eintrag('relaismodul-2k-srd05');
  assert.match(titel(rel, 'K1-NO'), /Schließer/); assert.match(titel(rel, 'K1-NC'), /Öffner/);
  assert.equal(rel.werte.U_spule.wert, 5); assert.match(rel.hinweis, /Netzspannung nie auf dem Steckbrett/);
  assert.match(eintrag('wandler-zk-4kx').hinweis, /IN− und OUT− nie miteinander verbinden/);
  for (const typ of Object.keys(TYPEN)) assert.equal(eintrag(typ).intern, undefined, `${typ}: keine unbelegte innere Verbindung`);
});

// Beleg: public/ohm/modellmass.js lageAusPins braucht Pins im Raster; freie Teile haben keine. Seit 16.12.2026 stehen ihre geprüften Modelle an der
// Lage neben dem Träger (bauteile/modelle.json „frei“, tests/frei-modelle.test.mjs), weiter ohne Einbau im Raster.
test('Modelle: kein Einbau im Raster, das geprüfte Modell steht neben dem Träger mit einem Anker je Pin', () => {
  for (const typ of Object.keys(TYPEN)) {
    assert.equal(fassungFuer(M, typ), null, typ);
    const t = freiFassungFuer(M, typ); assert.ok(t, `${typ}: Modell neben dem Träger`);
    assert.deepEqual(Object.keys(t.fassung.frei.anker).sort(), [...TYPEN[typ]].sort(), `${typ}: Anker je Pin`);
  }
  for (const id of ['tp4056', 'buck-lm2596', 'zk-4kx', 'relais', 'nema17']) {
    const m = M.modelle.find((x) => x.id === id); assert.ok(m, id);
    assert.ok(m.fassungen.every((f) => !f.einbau && !f.passt_zu_typ), `${id}: ohne Einbau`);
  }
  assert.equal(M.modelle.find((x) => x.id === 'tp4056').fassungen[0].frei?.typ, 'lademodul-tp4056-usbc', 'TP4056 als freies Modell neben dem Träger eingebunden');
});

// Beleg: werkzeuge/ohmwerk.mjs bauteilEinsetzen (frei: Lage neben dem Träger), kern/VERTRAG.md (verbinder: keine Rechnung, freie Pins erlaubt)
test('Einsetzen neben dem Brett, Leitungen in Löchern, Rechnung und Kollisionsprüfung laufen', async () => {
  const { id } = O.aufbauNeu({ titel: 'Strom und Antrieb' });
  const loecher = { 'abwaertswandler-hw411-lm2596': ['a3', 'a5', 'a7', 'a9'], 'wandler-zk-4kx': ['a12', 'a14', 'a16', 'a18'],
    'relaismodul-2k-srd05': ['j3', 'j5', 'j7', 'j9', 'j11'], 'schrittmotor-nema17-17he15-1504s': ['j20', 'j22', 'j24', 'j26'] };
  const ids = {};
  for (const [typ, l] of Object.entries(loecher)) {
    assert.throws(() => O.bauteilEinsetzen(id, { typ, anker: 'S1:c10' }), /neben dem Brett/, `${typ}: kein Anker im Raster`);
    const pins = Object.fromEntries(l.map((loch, i) => [TYPEN[typ][i], `S1:${loch}`]));
    const r = O.bauteilEinsetzen(id, { typ, pins }); ids[typ] = r.bauteil.id;
    assert.ok(r.bauteil.lage, `${typ}: Lage neben dem Träger`);
  }
  assert.deepEqual(Object.values(ids).map((x) => x[0]), ['U', 'U', 'K', 'M'], 'Kennungen');
  const a = O.aufbauLesen(id);
  // Körper aus dem Umriss des geprüften Modells (kollision.mjs freiMasse): geprüft, nicht mehr offen, und keiner steht im Brett oder im anderen
  const k = kollisionen(a, { ...O.katalogLesen(), modelle: O.modelleLesen() }), alle = new Set(Object.values(ids));
  for (const t of alle) assert.ok(!k.offen.some((o) => o.teil === t), `${t}: Körper geprüft ${JSON.stringify(k.offen)}`);
  assert.deepEqual(k.kollisionen.filter((x) => x.art === 'koerper' && (alle.has(x.a) || alle.has(x.b))), [], 'frei neben dem Brett');
  const kern = join(new URL('..', import.meta.url).pathname, 'kern', 'target', 'release', 'ohmwerk-kern');
  if (!existsSync(kern)) return;   // ohne gebauten Kern prüft npm run check den Kern selbst
  const e = await O.rechnen(id);
  assert.ok(!e.pruefungen?.some((p) => p.stufe === 'fehler' && Object.values(ids).includes(p.bauteil)), JSON.stringify(e.pruefungen));
});

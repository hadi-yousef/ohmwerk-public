// Doku je Aufbau: entsteht aus dem Aufbau, Mensch und Agent ergänzen Hinweise, Haken, Reihenfolge und Notiz (aufbau.doku).
// Vorbild der Steckfolge ist die Drahtfolge (Schritt 00 ohne Drähte, dann je Verbindung beide Enden mit den Pins dahinter), des Schaltplans Codex Micro
// (Blatt mit Rahmen und Schriftfeld, Module nur mit benutzten Pins). Geprüft wird die Rechnung (public/ohm/doku-modell.js), das Speichern mit Konflikt-
// schutz (werkzeuge/ohmwerk.mjs) und das Blatt (public/ohm/schaltplan-svg.js) an einem nachgebauten Beispielaufbau mit ESP32-S3 und rundem TFT.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dokuAus, dokuAendern, ordnen, bereichText } from '../public/ohm/doku-modell.js';
import { schaltplanAus } from '../public/ohm/schaltplan-modell.js';
import { blattSvg } from '../public/ohm/schaltplan-svg.js';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-doku-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
const O = await import('../werkzeuge/ohmwerk.mjs');
const katalog = JSON.parse(readFileSync(new URL('../bauteile/katalog.json', import.meta.url), 'utf8'));

// ESP32-S3-DevKitC-1: J1 in Reihe i (J1-1 in i20), J3 in Reihe b; TFT in f50 bis f57; zwei Drähte wie L1 und L4 im echten Aufbau
function aufbau() {
  const esp = Object.fromEntries([...Array(22)].flatMap((_, k) => [[`J1-${k + 1}`, `S1:i${20 + k}`], [`J3-${k + 1}`, `S1:b${20 + k}`]]));
  const tft = Object.fromEntries(['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS', 'BLK'].map((p, k) => [p, `S1:f${50 + k}`]));
  return { ohmwerk: 1, titel: 'Doku-Probe', traeger: [O.traegerAusKatalog(katalog.traeger.find((t) => t.typ === 'steckbrett-830'), 'S1')],
    bauteile: [{ id: 'U1', typ: 'esp32-s3-devkitc-1', modell: 'verbinder', pins: esp }, { id: 'U2', typ: 'tft-gc9a01-rund', modell: 'verbinder', pins: tft }],
    leitungen: [{ id: 'L1', farbe: 'schwarz', von: 'S1:j41', nach: 'S1:g50' }, { id: 'L4', farbe: 'blau', von: 'S1:j36', nach: 'S1:j53' }] };
}

// Beleg: (Drahtfolge Schritt 00, dann Verbindung für Verbindung)
test('Steckfolge: 00 ohne Drähte, je Leitung beide Enden mit Loch und den Pins im selben Netz, sprechender Name', () => {
  const d = dokuAus(aufbau(), katalog);
  assert.equal(d.schritte.length, 3); assert.equal(d.leitungen, 2); assert.equal(d.gesteckt, 0);
  const [null0, l1, l4] = d.schritte;
  assert.equal(null0.kennung, '00'); assert.equal(null0.art, 'bauteile');
  assert.equal(null0.teile.find((t) => t.id === 'U2').wo, 'f50–f57');
  assert.equal(null0.teile.find((t) => t.id === 'U1').wo, 'b20–b41 · i20–i41');
  assert.equal(l1.von.loch, 'j41'); assert.equal(l1.nach.loch, 'g50');
  assert.deepEqual(l1.von.pins.map((p) => p.text), ['U1 G (J1-22)'], 'j41 liegt im Streifen von i41 = J1-22');
  assert.deepEqual(l1.nach.pins.map((p) => `${p.teil}.${p.pin}`), ['U2.GND']);
  assert.equal(l1.titel, 'GND', 'Name vom sprechenden Pin des Displays');
  assert.equal(l4.titel, 'SDA'); assert.equal(l4.von.pins[0].signal, 'GPIO11', 'Aufdruck hinter J1-17');
  assert.equal(l4.netz, l4.nach.netz, 'ein Netz je Verbindung');
});

// Beleg:
test('Reihenfolge, Haken und Hinweise ändern nur die Doku und prüfen ihre Eingaben', () => {
  const a = aufbau();
  assert.deepEqual(ordnen(a.leitungen, ['L4', 'X9']).map((l) => l.id), ['L4', 'L1'], 'gespeicherte zuerst, Unbekanntes fällt weg');
  a.doku = dokuAendern(a, { reihenfolge: ['L4', 'L1'], gesteckt: { L4: true }, hinweis: { L4: 'Blau an GPIO11', '00': 'Erst alles stromlos.' }, notiz: 'Probe' });
  const d = dokuAus(a, katalog);
  assert.deepEqual(d.schritte.slice(1).map((s) => s.leitung), ['L4', 'L1']);
  assert.equal(d.schritte[1].gesteckt, true); assert.equal(d.gesteckt, 1);
  assert.equal(d.schritte[1].hinweis, 'Blau an GPIO11'); assert.equal(d.schritte[0].hinweis, 'Erst alles stromlos.'); assert.equal(d.notiz, 'Probe');
  a.doku = dokuAendern(a, { hinweis: { L4: '  ' }, gesteckt: { L4: false } });
  assert.equal(dokuAus(a, katalog).schritte[1].hinweis, '', 'leerer Text löscht den Hinweis');
  assert.throws(() => dokuAendern(a, { gesteckt: { L9: true } }), /L9 gibt es nicht/);
  assert.throws(() => dokuAendern(a, { hinweis: { L1: 'x'.repeat(601) } }), /höchstens 600/);
  assert.throws(() => dokuAendern(a, { reihenfolge: 'L1' }), /reihenfolge/);
  assert.deepEqual(a.leitungen.map((l) => l.id), ['L1', 'L4'], 'Verbindungen bleiben');
  assert.equal(bereichText({}), '');
});

// Beleg: (Konfliktschutz je Teil)
test('Speichern mit Basis: Doku-Änderungen landen im Aufbau, ein veralteter Stand der Doku gibt 409', () => {
  const neu = O.aufbauNeu({ titel: 'Doku-Speichern' }), id = neu.id;
  const geschrieben = O.aufbauSchreiben(id, { ...aufbau(), basis: neu.basis }, { anlass: 'Probe' });
  const basis = (geschrieben.aufbau ?? geschrieben).basis ?? O.aufbauLesen(id).basis;
  const n1 = O.dokuSpeichern(id, { gesteckt: { L1: true } }, basis);
  assert.deepEqual(O.aufbauLesen(id).doku.gesteckt, ['L1']);
  O.dokuSpeichern(id, { hinweis: { L1: 'neu' } }, n1.basis);
  assert.throws(() => O.dokuSpeichern(id, { hinweis: { L1: 'alt' } }, n1.basis), (e) => e.code === 409, 'Doku inzwischen geändert');
  assert.equal(O.aufbauLesen(id).doku.hinweise.L1, 'neu');
});

// Beleg: (Vorbild Codex Micro für den Schaltplan)
test('Blatt nach Codex Micro: Rahmen mit Zonen, Schriftfeld, Module nur mit benutzten Pins, Hinweis ohne Konformitätsversprechen', () => {
  const a = aufbau(), alle = schaltplanAus(a, katalog), benutzt = schaltplanAus(a, katalog, null, { nurBenutzt: true });
  const pins = (m, t) => m.symbole.find((s) => s.teil === t).pins.length;
  assert.equal(pins(alle, 'U1'), 44);
  assert.deepEqual(benutzt.symbole.find((s) => s.teil === 'U1').pins.map((p) => p.name).sort(), ['J1-17', 'J1-22'], 'nur GPIO11 und G, je Netz ein Pin');
  assert.equal(pins(benutzt, 'U2'), 2, 'am Display nur GND und SDA');
  const svg = blattSvg(benutzt, { titel: 'Doku-Probe', sachnummer: 'AB-1', datum: '2026-12-16' }, { druck: true });
  for (const t of ['Doku-Probe', 'AB-1', 'Stromlaufplan', 'Sachnummer', 'Geprüft', 'kein Konformitätsnachweis', '>A<', '>8<']) assert.ok(svg.includes(t), t);
});

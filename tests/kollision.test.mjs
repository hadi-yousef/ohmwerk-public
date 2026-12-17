// Kollisionen und netzgleiches Umstecken (werkzeuge/kollision.mjs). Beispielfall: Kopie des Aufbaus „LED-Feld 9 V“ (tests/beispiele/kollision),
// gelesen aus einer Kopie im Temp-Ordner. Dazu kleine erfundene Fälle. Maße der Körper aus bauteile/katalog.json („koerper“ mit Fundstelle).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { kollisionen, aufloesen, anwenden, netze, netzeGleich, belegung, leitungenAufloesen } from '../werkzeuge/kollision.mjs';

const WURZEL = new URL('..', import.meta.url).pathname;
const katalog = JSON.parse(readFileSync(join(WURZEL, 'bauteile', 'katalog.json'), 'utf8'));
const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', name: 'Steckbrett', lage: { x: 0, z: 0, drehung: 0 } };
const led = (id, a, k, farbe = 'rot') => ({ id, typ: `led-5mm-${farbe}`, modell: 'led', werte: {}, pins: { A: `S1:${a}`, K: `S1:${k}` } });
const wid = (id, p1, p2) => ({ id, typ: 'widerstand-0207', modell: 'widerstand', werte: {}, pins: { 1: `S1:${p1}`, 2: `S1:${p2}` } });
const aufbau = (bauteile, leitungen = []) => ({ ohmwerk: 1, titel: 'Probe', traeger: [S1], bauteile, leitungen, messungen: [], masse: [] });
const koerper = (r) => r.kollisionen.filter((k) => k.art === 'koerper');
const ohneBruecken = (l) => l.filter((k) => k.art !== 'leitung');   // Steckbrücken prüft tests/mechanik.test.mjs eigens

// Prüft alles, was ein Vorschlag einhalten muss, und gibt den Aufbau danach zurück
function vorschlagPruefen(a, v) {
  const nach = anwenden(a, v);
  assert.ok(netzeGleich(a, nach), 'Netze bleiben gleich');
  assert.deepEqual(netze(nach), netze(a));
  assert.equal(kollisionen(nach, katalog).kollisionen.filter((k) => k.art === 'loch').length, 0, 'kein Loch doppelt belegt');
  const frei = belegung(a);
  // Jede Änderung einzeln und in beliebiger Reihenfolge anwendbar: neue Löcher sind im Ausgangsstand frei und nur einmal vergeben
  const neu = v.aenderungen.flatMap((x) => Object.values(x.pins_neu));
  assert.equal(new Set(neu).size, neu.length, 'kein neues Loch zweimal vergeben');
  for (const l of neu) assert.ok(!frei.has(l), `${l} war vorher frei`);
  return nach;
}

test('echter Fall LED-Feld 9 V: Kollisionen vorher, keine nachher, Netze gleich', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ohm-kollision-'));
  try {
    copyFileSync(join(WURZEL, 'tests', 'beispiele', 'kollision', 'led-feld-9v.json'), join(tmp, 'aufbau.json'));
    const a = JSON.parse(readFileSync(join(tmp, 'aufbau.json'), 'utf8'));
    assert.equal(a.bauteile.length, 55); assert.equal(a.leitungen.length, 38);
    const vorher = kollisionen(a, katalog);
    assert.equal(koerper(vorher).length, 18, 'je Kette zwei LEDs mit gemeinsamer Spalte: 18 Durchdringungen');
    assert.ok(koerper(vorher).every((k) => k.ueberlappung_mm > 2 && /^D/.test(k.a) && /^D/.test(k.b)));
    assert.equal(vorher.kollisionen.filter((k) => k.art === 'loch').length, 0);
    // Seit 16.12.2026 hat auch der 9-V-Block neben dem Brett einen Körper (Katalog „koerper“): geprüft und frei (keine Kollision mit S1)
    assert.deepEqual(vorher.offen.map((o) => o.teil), [], 'auch der 9-V-Block neben dem Brett ist geprüft');
    assert.ok(!vorher.kollisionen.some((k) => k.a === 'B1' || k.b === 'B1'), 'der 9-V-Block steht frei');
    // Dazu 18 Brücken mit einem Ende neben einem LED-Kragen (dort kommt kein Draht hoch). Die übrigen Wege weichen den Körpern aus; bis 16.12.2026
    // meldete der gerade Bügel 33 Stellen, auch Durchgänge durch LED-Körper, die ein echter Draht umgeht (public/ohm/wege.js).
    assert.equal(vorher.kollisionen.filter((k) => k.art === 'leitung').length, 18, 'dazu 18 Brücken mit einem Ende unter einem LED-Kragen');
    assert.ok(vorher.kollisionen.filter((k) => k.art === 'leitung').every((k) => /Ende „von“ steckt in [ef]\d+ unter dem Körper von D\d+/.test(k.grund)));
    const v = aufloesen(a, katalog);
    assert.equal(v.vorher, 36); assert.equal(v.netze_gleich, true);
    assert.deepEqual(ohneBruecken(v.rest), [], 'alle Körper frei');
    assert.equal(v.aenderungen.length, 18, 'eine LED je Paar wird umgesteckt');
    assert.ok(v.aenderungen.every((x) => !x.biegung), 'gerade Beine reichen');
    const nach = vorschlagPruefen(a, v);
    assert.deepEqual(ohneBruecken(kollisionen(nach, katalog).kollisionen), []);
    // Die Brücken bleiben gemeldet (nichts versteckt), bis ihr Vorschlag übernommen ist: Jede steckt ihr Ende im selben Streifen in ein Loch
    // außerhalb des Kragens um; danach sucht der Weg wieder selbst um die LEDs herum.
    const L = leitungenAufloesen(nach, katalog);
    assert.equal(v.nachher, 18); assert.equal(L.vorher, 18); assert.equal(L.nachher, 0); assert.deepEqual(L.rest, []);
    assert.ok(L.leitungen.every((x) => (x.von_neu || x.nach_neu) && /selber Streifen, Netz bleibt/.test(x.grund)), JSON.stringify(L.leitungen[0]));
    assert.ok(netzeGleich(a, anwenden(nach, L))); assert.deepEqual(kollisionen(anwenden(nach, L), katalog).kollisionen, []);
    // Gegenprobe: D1.A aus dem Streifen von R1.2 (Spalte 5 a–e) in die andere Hälfte gesteckt, verändert die Netze und wird erkannt
    const falsch = structuredClone(a); falsch.bauteile.find((b) => b.id === 'D1').pins.A = 'S1:f5';
    assert.equal(netzeGleich(a, falsch), false);
    assert.deepEqual(a, JSON.parse(readFileSync(join(tmp, 'aufbau.json'), 'utf8')), 'Eingabe bleibt unverändert');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

test('zwei LEDs nebeneinander mit gemeinsamer Spalte', () => {
  const a = aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7', 'gruen')]);
  const k = koerper(kollisionen(a, katalog));
  assert.equal(k.length, 1);
  // Mitten 2,54 mm waagrecht und 2,54 mm in der Tiefe auseinander: 5,9 − √(2·2,54²) = 2,31 mm
  assert.equal(k[0].ueberlappung_mm, Math.round((5.9 - Math.hypot(2.54, 2.54)) * 100) / 100);
  const v = aufloesen(a, katalog);
  assert.equal(v.nachher, 0); assert.deepEqual(v.rest, []);
  vorschlagPruefen(a, v);
});

test('LED neben einem liegenden Widerstand', () => {
  const a = aufbau([wid('R1', 'c1', 'c5'), led('D1', 'd4', 'd5')]);
  const k = koerper(kollisionen(a, katalog));
  assert.equal(k.length, 1); assert.deepEqual([k[0].a, k[0].b].sort(), ['D1', 'R1']);
  const v = aufloesen(a, katalog);
  assert.equal(v.nachher, 0); vorschlagPruefen(a, v);
  // Ohne Kollision bleibt alles, wie es ist
  const b = aufbau([wid('R1', 'c1', 'c5'), led('D1', 'c7', 'c8')]);
  assert.equal(kollisionen(b, katalog).kollisionen.length, 0);
  assert.deepEqual(aufloesen(b, katalog).aenderungen, []);
});

test('volle Spalten ohne freies Loch: begründeter Restkonflikt, nichts wird verändert', () => {
  const zu = ['a5', 'b5', 'e5', 'a6', 'b6', 'e6', 'a7', 'b7', 'c7', 'e7'];
  const leitungen = zu.map((l, i) => ({ id: `L${i + 1}`, von: `S1:${l}`, nach: `S1:j${20 + i}` }));
  const a = aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')], leitungen);
  const v = aufloesen(a, katalog);
  assert.deepEqual(v.aenderungen, []);
  const rest = ohneBruecken(v.rest);
  assert.equal(rest.length, 1); assert.equal(rest[0].art, 'koerper');
  assert.match(rest[0].grund, /kein freies Loch im selben Streifen/);
  assert.ok(v.rest.some((k) => k.art === 'leitung'), 'die zehn Brücken zu j20–j29 kreuzen sich im Modell und bleiben gemeldet');
});

test('nur Biegen hilft: Biegung mit belegten Beinlängen und 3 mm Abstand', () => {
  // Spalte 6 nur noch c6/d6 frei, Spalte 7 nur e7: D2 kann nur mit gespreizten Beinen weichen, D1 nach a5 mit gebogenem Bein
  const zu = ['a6', 'b6', 'e6', 'a7', 'b7', 'c7'];
  const leitungen = zu.map((l, i) => ({ id: `L${i + 1}`, von: `S1:${l}`, nach: `S1:j${20 + i}` }));
  const a = aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')], leitungen);
  const v = aufloesen(a, katalog);
  assert.deepEqual(ohneBruecken(v.rest), [], JSON.stringify(v.rest));
  const b = v.aenderungen.filter((x) => x.biegung);
  assert.ok(b.length >= 1, 'mindestens eine Biegung');
  for (const x of b) {
    assert.equal(x.biegung.abstand_zur_biegung_mm, 3);
    assert.ok(x.biegung.rest_mm > 0);
    assert.match(x.biegung.fundstelle, /S\. 4/);
  }
  vorschlagPruefen(a, v);
});

test('fehlende Maße: keine Kollision behaupten, sondern offen melden', () => {
  const offenTeil = { id: 'C1', typ: 'kerko-10p', modell: 'kondensator', werte: {}, pins: { 1: 'S1:c5', 2: 'S1:c7' } };
  const a = aufbau([offenTeil, led('D1', 'd5', 'd6')]);
  const r = kollisionen(a, katalog);
  assert.equal(koerper(r).length, 0);
  assert.deepEqual(r.offen.map((o) => o.teil), ['C1']);
  // Mit gemessenen Maßen am Bauteil wird geprüft
  offenTeil.werte = { durchmesser_mm: { wert: 5, quelle: 'gemessen' }, hoehe_mm: { wert: 8, quelle: 'gemessen' } };
  assert.equal(koerper(kollisionen(a, katalog)).length, 1);
});

test('zweireihige Quader (TMC2209 StepStick, ULN2003A, ULN2803A) und Kondensator-Sortiment: Körper geprüft und längs dx ausgerichtet', () => {
  const stepPins = (sp) => Object.fromEntries([
    ...['EN', 'MS1', 'MS2', 'SPREAD', 'PDN_UART1', 'PDN_UART2', 'STEP', 'DIR'].map((n, i) => [n, `S1:g${sp + i}`]),
    ...['VM', 'GND1', 'M2B', 'M2A', 'M1A', 'M1B', 'VIO', 'GND2'].map((n, i) => [n, `S1:d${sp + i}`]),
  ]);
  const u2 = { id: 'U2', typ: 'tmc2209-stepstick', modell: 'verbinder', werte: {}, pins: stepPins(7) };
  const u3 = { id: 'U3', typ: 'tmc2209-stepstick', modell: 'verbinder', werte: {}, pins: stepPins(23) };
  const c1 = { id: 'C1', typ: 'elko-1500u-16v', modell: 'elko', werte: {}, pins: { '+': 'S1:b35', '-': 'S1:b37' } };
  const c2 = { id: 'C2', typ: 'kerko-100n', modell: 'kondensator', werte: {}, pins: { 1: 'S1:i35', 2: 'S1:i37' } };
  const frei = kollisionen(aufbau([u2, u3, c1, c2]), katalog);
  assert.deepEqual(frei.offen, [], 'alle vier Bauteile haben belegte Körpermaße');
  assert.deepEqual(koerper(frei), [], 'Abstand 16 Spalten (40,64 mm) > 20,32 mm Platinenlänge: keine Kollision');
  // Rückt der zweite Treiber auf Spalte 14 (Abstand 7 × 2,54 = 17,78 mm < 20,32 mm), durchdringen sich die Platinen um 2,54 mm
  const eng = kollisionen(aufbau([u2, { ...u3, pins: stepPins(14) }]), katalog);
  assert.equal(koerper(eng).length, 1);
  assert.equal(koerper(eng)[0].ueberlappung_mm, 2.54);
});

test('zwei Stecker in einem Loch werden gemeldet', () => {
  const a = aufbau([led('D1', 'c5', 'c6'), wid('R1', 'c6', 'c10')], [{ id: 'L1', von: 'S1:c5', nach: 'S1:-a3' }]);
  const l = kollisionen(a, katalog).kollisionen.filter((k) => k.art === 'loch');
  assert.deepEqual(l.map((k) => k.loch).sort(), ['S1:c5', 'S1:c6']);
});

test('nur bestimmte Teile dürfen bewegt werden', () => {
  const a = aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')]);
  const v = aufloesen(a, katalog, { teile: ['D2'] });
  assert.ok(v.aenderungen.every((x) => x.teil === 'D2'));
  vorschlagPruefen(a, v);
});

// Wege der Steckbrücken. Nutzer: „Du sollst nicht die Drähte bauen, sondern die Mathematik dahinter, damit es nicht
// mehr passiert. Nicht tricksen.“ Anlass: Im Aufbau „test“ liefen die Brücken als hohe Bögen quer durch das runde TFT, acht Enden steckten in Löchern
// unter dem Display und eines unter dem ESP32, und die Prüfung meldete „0 Kollisionen“, weil Module keine Hülle hatten.
// Geprüft wird die Rechnung, nicht ein einzelner Aufbau:
//  1. Module mit geprüftem Modell bekommen ihre Hülle aus dem gemessenen Umriss; Enden unter einem Körper werden gemeldet, gültige Lagen nicht.
//  2. Zufällige Aufbauten (fester Startwert, reproduzierbar): Was die Prüfung an einer Brücke meldet, liegt an einem Ende unter einem Körper oder
//     daran, dass kein freier Weg existiert. Einen gefundenen Weg meldet die Prüfung nie als Kollision (Wegsuche und Prüfung rechnen gleich).
//  3. Form: senkrecht aus dem Loch, waagrecht auf einer Höhe, Biegungen nicht enger als der Schlauch, Länge wie gezeichnet.
//  4. Reihenfolge: Eine neue Leitung ändert die Wege der älteren nicht; gleiche Eingabe, gleicher Weg.
// Nur erfundene Probe-Aufbauten, keine echten Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kollisionen, leitungswege, wegEingabe } from '../werkzeuge/kollision.mjs';
import { leitungsMasse, hoeheMin, DRAHT } from '../public/ohm/leitung.js';
import { LUFT } from '../public/ohm/wege.js';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
Object.defineProperty(katalog, 'modelle', { value: JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8')), enumerable: false });
const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } };
const aufbau = (bauteile, leitungen) => ({ ohmwerk: 1, titel: 'Probe', traeger: [S1], bauteile, leitungen, messungen: [], masse: [] });
const art = (k) => k.kollisionen.map((x) => `${x.art}:${x.a}|${x.b}`).sort();
const reihe = (r, von, bis) => Object.fromEntries(Array.from({ length: bis - von + 1 }, (_, i) => [i + 1, `S1:${r}${von + i}`]));
// ESP32-S3-DevKitC-1: J1 in Reihe i, J3 in Reihe b (Spalten 20 … 41), wie im Katalog beschrieben
const esp = () => ({ id: 'U1', typ: 'esp32-s3-devkitc-1', modell: 'verbinder', pins: { ...Object.fromEntries(Object.entries(reihe('i', 20, 41)).map(([n, l]) => [`J1-${n}`, l])), ...Object.fromEntries(Object.entries(reihe('b', 20, 41)).map(([n, l]) => [`J3-${n}`, l])) } });
const TFT_PINS = ['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS', 'BLK'];
const tft = (r) => ({ id: 'U2', typ: 'tft-gc9a01-rund', modell: 'verbinder', pins: Object.fromEntries(TFT_PINS.map((n, i) => [n, `S1:${r}${50 + i}`])) });

// Beleg: Fehlerbild vom 16.12.2026 (Aufbau „test“): Brücken durch das TFT, Prüfung „0 Fehler“
test('Module mit Modell haben eine Hülle: Enden unter ESP32 und TFT werden gemeldet, die gültige Lage nicht', () => {
  // Lage aus dem Aufbau „test“ nachgestellt: TFT mit den Stiften in Reihe f, die Platine liegt über g … j; ein Ende in h37 unter dem ESP32
  const L = [['j41', 'g50'], ['j20', 'i51'], ['h37', 'g52'], ['j36', 'j53'], ['j39', 'g54'], ['j34', 'g55'], ['j35', 'j56'], ['h51', 'h57']].map(([v, n], i) => ({ id: `L${i + 1}`, von: `S1:${v}`, nach: `S1:${n}` }));
  const falsch = kollisionen(aufbau([esp(), tft('f')], L), katalog);
  assert.equal(falsch.offen.length, 0, 'beide Module geprüft');
  assert.deepEqual(art(falsch), ['leitung:L1|U2', 'leitung:L2|U2', 'leitung:L3|U1', 'leitung:L3|U2', 'leitung:L4|U2', 'leitung:L5|U2', 'leitung:L6|U2', 'leitung:L7|U2', 'leitung:L8|U2']);
  assert.ok(falsch.kollisionen.every((k) => /unter dem Körper von U[12]/.test(k.grund) && /Umriss des geprüften 3D-Modells/.test(k.grund)), falsch.kollisionen[0].grund);
  assert.match(falsch.kollisionen.find((k) => k.a === 'L3' && k.b === 'U1').grund, /Ende „von“ steckt in h37 unter dem Körper von U1/);
  // Gültig: TFT mit den Stiften in Reihe j, die Platine ragt über die Kante; Enden in f … i und in der freien Reihe j neben dem ESP32
  const gut = L.map((l) => ({ ...l, von: l.von.replace('S1:h37', 'S1:j37'), nach: l.nach.replace(/j(5[36])$/, 'h$1') }));
  const k = kollisionen(aufbau([esp(), tft('j')], gut), katalog);
  assert.deepEqual(art(k), []);
  // Jeder Weg hält Luft zu den Hüllen: über ihnen oder daneben
  const W = leitungswege(aufbau([esp(), tft('j')], gut), katalog), E = wegEingabe(aufbau([esp(), tft('j')], gut), katalog);
  for (const [id, w] of W) {
    assert.ok(!w.kein_weg, `${id}: freier Weg`); assert.deepEqual(w.unter, []);
    for (const p of w.punkte.filter((q) => q.y > DRAHT.blank_mm)) for (const o of E.koerper) {
      const dx = p.x - o.cx, dz = p.z - o.cz, innen = Math.abs(dx * o.ux + dz * o.uz) < o.hl + 0.62 - 1e-6 && Math.abs(-dx * o.uz + dz * o.ux) < o.hb + 0.62 - 1e-6;
      assert.ok(!innen || p.y - 0.62 >= o.y1 - 1e-6, `${id} bei (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) im Körper von ${o.id}`);
    }
  }
});

// Beleg: ESP32-S3-DevKitC-1 N16R8 (2 × USB-C) und Maßbild YD-ESP32-S3 (Stiftreihen 25,40 mm, docs/MODELLE.md)
// Beide Fassungen (PCB-Antenne als Hauptvariante, U.FL) haben je ein eigenes Modell gleicher Größe (docs/MODELLE.md)
for (const typ of ['esp32-s3-devkitc-1-n16r8', 'esp32-s3-devkitc-1-n16r8-ufl']) test(`Board N16R8 (${typ}, Reihen 25,40 mm): Hülle aus seinem Modell, nur die Reihe neben J1 bleibt frei`, () => {
  // J1 in Reihe i, J3 in Reihe a (zehn Raster): Frei ist nur j neben J1; Enden in b … h dazwischen liegen unter der Platine
  const n16 = { id: 'U1', typ, modell: 'verbinder', pins: { ...Object.fromEntries(Object.entries(reihe('i', 20, 41)).map(([n, l]) => [`J1-${n}`, l])), ...Object.fromEntries(Object.entries(reihe('a', 20, 41)).map(([n, l]) => [`J3-${n}`, l])) } };
  const k = kollisionen(aufbau([n16], [{ id: 'L1', von: 'S1:j25', nach: 'S1:j50' }, { id: 'L2', von: 'S1:c30', nach: 'S1:c50' }, { id: 'L3', von: 'S1:g33', nach: 'S1:g55' }]), katalog);
  assert.equal(k.offen.length, 0, 'Hülle aus dem Modell, kein offenes Teil');
  assert.deepEqual(art(k), ['leitung:L2|U1', 'leitung:L3|U1']);
  assert.ok(k.kollisionen.every((x) => /unter dem Körper von U1/.test(x.grund) && /N16R8/.test(x.grund)), k.kollisionen[0]?.grund);
});

// Zufallszahlen mit festem Startwert (lineare Kongruenz, Konstanten nach Numerical Recipes): gleiche Folge bei jedem Lauf
function zufall(start) { let x = start >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 2 ** 32; }; }

// Beleg: (Mathematik statt einzelner Drähte)
test('Zufällige Aufbauten: Gemeldet wird nur, was an einem Ende unter einem Körper liegt oder keinen freien Weg hat', () => {
  const R = zufall(1676), ganz = (n) => Math.floor(R() * n), REIHEN = 'abcdefghij';
  let geprueft = 0, umwege = 0, ueber = 0;
  for (let n = 0; n < 80; n++) {
    const belegt = new Set(), teile = [], leitungen = [];
    const frei = (l) => !belegt.has(l), nimm = (...l) => { if (!l.every(frei)) return false; l.forEach((x) => belegt.add(x)); return true; };
    for (let t = 0; t < 5; t++) {
      const r = REIHEN[ganz(10)], c = 2 + ganz(55);
      if (R() < 0.5) { if (nimm(`${r}${c}`, `${r}${c + 1}`)) teile.push({ id: `D${t}`, typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: `S1:${r}${c}`, K: `S1:${r}${c + 1}` } }); }
      else if (nimm(`${r}${c}`, `${r}${c + 4}`)) teile.push({ id: `R${t}`, typ: 'widerstand-0207', modell: 'widerstand', werte: {}, pins: { 1: `S1:${r}${c}`, 2: `S1:${r}${c + 4}` } });
    }
    for (let i = 0; i < 6; i++) {
      const v = `${REIHEN[ganz(10)]}${1 + ganz(63)}`, w = `${REIHEN[ganz(10)]}${1 + ganz(63)}`;
      if (v !== w && nimm(v, w)) leitungen.push({ id: `L${i + 1}`, von: `S1:${v}`, nach: `S1:${w}` });
    }
    const a = aufbau(teile, leitungen), W = leitungswege(a, katalog), k = kollisionen(a, katalog);
    for (const x of k.kollisionen.filter((y) => y.art === 'leitung')) {
      const w = W.get(x.a);
      assert.ok(x.enden?.length || w?.kein_weg || (W.get(x.b)?.kein_weg), `Lauf ${n}: ${x.grund}`);
    }
    for (const w of W.values()) { geprueft++; if (w.plan.length > 2) umwege++; if (w.hoehe > hoeheMin() + 1e-9) ueber++; }
  }
  // Die Probe muss die Suche auch fordern: Umwege um Körper und Brücken über ihnen kommen vor
  assert.ok(geprueft >= 300 && umwege >= 60 && ueber >= 15, `${geprueft} Brücken, ${umwege} mit Ecken, ${ueber} über der tiefsten Höhe`);
});

test('Form: senkrecht aus dem Loch, waagrecht auf einer Höhe, Biegungen nicht enger als der Schlauch', () => {
  const a = aufbau([{ id: 'D1', typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: 'S1:c30', K: 'S1:c31' } }], [{ id: 'L1', von: 'S1:c25', nach: 'S1:c36' }, { id: 'L2', von: 'S1:a28', nach: 'S1:e33' }]);
  for (const w of leitungswege(a, katalog).values()) {
    const P = w.punkte, r = leitungsMasse({}).aussen_mm / 2;
    assert.ok(w.rho_min - r >= 0, 'Innenradius nicht negativ');
    assert.ok(Math.abs(P[0].x - w.a.x) < 1e-9 && Math.abs(P[0].z - w.a.z) < 1e-9 && P[0].y < 0, 'beginnt im Loch');
    // bis zur Biegung senkrecht über dem Loch
    for (const p of P.filter((q) => q.y <= w.hoehe - DRAHT.rho_mm + 1e-9 && Math.hypot(q.x - w.a.x, q.z - w.a.z) < 2)) assert.ok(Math.hypot(p.x - w.a.x, p.z - w.a.z) < 1e-9 || Math.hypot(p.x - w.b.x, p.z - w.b.z) < 1e-9);
    // nichts höher als die gewählte Höhe, der waagrechte Teil genau auf ihr
    assert.ok(P.every((p) => p.y <= w.hoehe + 1e-9)); assert.ok(P.filter((p) => Math.abs(p.y - w.hoehe) < 1e-9).length >= 2);
    // Länge wie gezeichnet (Sehnen statt Bögen, unter 0,06 mm)
    let l = 0; for (let i = 1; i < P.length; i++) l += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y, P[i].z - P[i - 1].z);
    assert.ok(Math.abs(l - w.laenge_mm) < 0.06, `${l} gegen ${w.laenge_mm}`);
  }
  assert.deepEqual(art(kollisionen(a, katalog)), [], 'beide Brücken weichen der LED aus');
  assert.ok(LUFT > 0);
});

test('Reihenfolge: Eine neue Leitung ändert die Wege der älteren nicht; gleiche Eingabe, gleicher Weg', () => {
  const teile = [{ id: 'R1', typ: 'widerstand-0207', modell: 'widerstand', werte: {}, pins: { 1: 'S1:e10', 2: 'S1:e14' } }];
  const L = [{ id: 'L1', von: 'S1:d9', nach: 'S1:d16' }, { id: 'L2', von: 'S1:c8', nach: 'S1:c18' }];
  const vorher = leitungswege(aufbau(teile, L), katalog), nochmal = leitungswege(structuredClone(aufbau(teile, L)), katalog);
  assert.equal(JSON.stringify([...vorher]), JSON.stringify([...nochmal]));
  const nachher = leitungswege(aufbau(teile, [...L, { id: 'L3', von: 'S1:a5', nach: 'S1:a25' }]), katalog);
  for (const id of ['L1', 'L2']) assert.equal(JSON.stringify(nachher.get(id).plan), JSON.stringify(vorher.get(id).plan), id);
});

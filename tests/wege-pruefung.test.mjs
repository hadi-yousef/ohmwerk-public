// Prüfung der Wegsuche durch Gemini Carbon (16.12.2026). Nutzer: „Carbon auf high soll den Kern der Drahtberechnung prüfen,
// ob er korrekt und effizient genug ist, dass er den kürzesten Weg immer findet und effizient ist.“ Carbon fand zehn Befunde, jeder mit einem Gegenbeispiel.
// Hier stehen die Gegenbeispiele als Prüfungen, nachgestellt mit den Aufbauten aus seinem Bericht (erfundene Probe-Aufbauten, keine echten Daten):
//  B1 Löcher neben dem Raster (zweites Brett, gedrehtes Brett): Der Weg endet genau im Loch, ohne Haken und ohne gefalteten Schlauch.
//  B2 Gemessene Länge: Die Höhe aus der Länge wird geprüft; passt keine, bleibt der kürzeste freie Weg und die Mechanik meldet die Länge.
//  B3 1N4007: Körper aus dem Datenblatt statt aus der Box der ganzen .glb (die geraden Beine des Lieferzustands sind 55,6 mm breit).
//  B4 Vorschläge: Jeder Vorschlag wird mit allen Brücken in ihrer Reihenfolge neu verlegt geprüft; keine neue Kollision, Länge aus diesem Lauf.
//  B5 Steigen und spätere Enden: Was die Suche findet, meldet die Prüfung nie; Steigen unter einem schwebenden Körper gehen nicht durch ihn.
//  B6 Biegeradius: Jedes gerade Stück ist mindestens 2·ρmin lang, der Schlauch faltet sich nie (auch dicker Draht auf dem Brett mit 400 Kontakten).
//  B7 Ganzes Feld: Der flache Weg außerhalb eines Ausschnitts wird gefunden (kein Abbruch nach dem ersten Treffer).
//  B8 Kostenmaß: Länge zuerst; die Brücke läuft flach um die LED statt über ihre Kuppe.
//  B10 Zwischenspeicher: eigene Karte je Aufruf, Modelldaten nach Identität.
//  Aufwand: gezählt (Zustände der Suche), nicht mit der Uhr, damit die Prüfung auf jedem Rechner gleich urteilt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kollisionen, leitungswege, mechanikPruefen, leitungenAufloesen, wegEingabe } from '../werkzeuge/kollision.mjs';
import { wegeRechnen, RASTER_WEG } from '../public/ohm/wege.js';
import { hoeheMin, leitungsMasse } from '../public/ohm/leitung.js';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
Object.defineProperty(katalog, 'modelle', { value: JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8')), enumerable: false });
const brett = (id, typ = 'steckbrett-830', x = 0, z = 0, drehung = 0) => ({ id, typ, art: typ, lage: { x, z, drehung } });
const aufbau = (traeger, bauteile, leitungen) => ({ ohmwerk: 1, titel: 'Probe', traeger, bauteile, leitungen, messungen: [], masse: [] });
const S1 = brett('S1');
const leit = (a) => kollisionen(a, katalog).kollisionen.filter((k) => k.art === 'leitung');
const gemessen = (wert) => ({ wert, quelle: 'gemessen' });
// Gerade Stücke des Wegs in der Draufsicht (Start, Knicke, Ziel)
const stuecke = (plan) => plan.slice(1).map((p, i) => Math.hypot(p.x - plan[i].x, p.z - plan[i].z));
// Kein Haken: aufeinanderfolgende Stücke kehren nie um
const ohneUmkehr = (plan) => plan.slice(2).every((p, i) => { const a = plan[i], b = plan[i + 1]; return (b.x - a.x) * (p.x - b.x) + (b.z - a.z) * (p.z - b.z) >= -1e-9; });

// Beleg: Carbon, Befund B1 (Gegenbeispiel G2a: zwei 830er Bretter, 55,5 mm versetzt; ein gedrehtes Brett)
test('B1: Löcher neben dem Raster: genau ins Loch, ohne Haken, Schlauch nie gefaltet', () => {
  for (const [name, a] of [
    ['zwei Bretter', aufbau([S1, brett('S2', 'steckbrett-830', 0, 55.5)], [], [{ id: 'L1', von: 'S1:j20', nach: 'S2:a20' }])],
    ['Brett um 30° gedreht', aufbau([brett('S1', 'steckbrett-830', 0, 0, 30)], [], [{ id: 'L1', von: 'S1:a10', nach: 'S1:a20' }])],
  ]) {
    const w = leitungswege(a, katalog).get('L1'), m = mechanikPruefen(a, katalog).leitungen[0];
    assert.ok(!w.kein_weg, `${name}: freier Weg`);
    assert.ok(ohneUmkehr(w.plan), `${name}: kein Haken ${JSON.stringify(w.plan)}`);
    assert.ok(Math.hypot(w.plan.at(-1).x - w.b.x, w.plan.at(-1).z - w.b.z) < 1e-9, `${name}: endet im Loch`);
    assert.ok(m.innen_mm >= 0 && m.status !== 'fehler', `${name}: ${m.text}`);
    assert.deepEqual(leit(a), [], name);
  }
});

// Beleg: Carbon, Befund B2 (Gegenbeispiel G1: L2 mit gemessener Länge 41,3 mm unter L1 auf 6 mm)
test('B2: Gemessene Länge hebt den Draht nie blind in eine andere Brücke', () => {
  const a = aufbau([S1], [], [{ id: 'L1', von: 'S1:a15', nach: 'S1:e15', bogen_mm: 6 },
    { id: 'L2', von: 'S1:c10', nach: 'S1:c20', mechanik: { laenge_mm: gemessen(41.3) } }]);
  const W = leitungswege(a, katalog), w = W.get('L2'), m = mechanikPruefen(a, katalog).leitungen.find((x) => x.leitung === 'L2');
  assert.deepEqual(leit(a), [], 'keine Kollision zwischen L1 und L2');
  // Entweder passt die Länge auf einen freien Weg, oder die Mechanik meldet sie (gezeichnet ist dann der kürzeste freie Weg)
  if (w.laenge_zu_kurz || w.laenge_zu_lang) { assert.equal(m.status, 'fehler'); assert.match(m.text, /gemessene Länge 41,3 mm/); }
  else assert.equal(w.laenge_mm, 41.3);
});

// Beleg: Carbon, Befund B3 (Gegenbeispiel G6); Vishay 1N4001–1N4007, Dok. 88503, S. 4 (DO-41: Körper höchstens 5,2 mm lang, Ø 2,7 mm)
test('B3: 1N4007 mit Körper aus dem Datenblatt, keine Hülle über 22 Spalten', () => {
  const a = aufbau([S1], [{ id: 'D1', typ: 'diode-1n4007', modell: 'diode', werte: {}, pins: { A: 'S1:e30', K: 'S1:e34' } }], [{ id: 'L1', von: 'S1:e22', nach: 'S1:a22' }]);
  const h = wegEingabe(a, katalog).koerper.find((o) => o.id === 'D1');
  assert.ok(Math.abs(2 * h.hl - 5.2) < 1e-9 && Math.abs(2 * h.hb - 2.7) < 1e-9, `Hülle ${2 * h.hl} × ${2 * h.hb} mm`);
  assert.deepEqual(leit(a), [], 'Brücke acht Spalten neben der Diode');
});

// Beleg: Carbon, Befund B4 (Gegenbeispiel G7: L1 von b6 unter dem LED-Kragen, L2 mit gemessener Länge)
test('B4: Vorschläge erzeugen nach dem Übernehmen keine neue Kollision, die Länge stimmt', () => {
  const a = aufbau([S1], [{ id: 'D1', typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: 'S1:c5', K: 'S1:c6' } }],
    [{ id: 'L1', von: 'S1:b6', nach: 'S1:a20' }, { id: 'L2', von: 'S1:-a11', nach: 'S1:b13', mechanik: { laenge_mm: gemessen(20.5) } }]);
  const vorher = new Set(leit(a).map((k) => `${k.a}|${k.b}`)), v = leitungenAufloesen(a, katalog);
  assert.ok(v.leitungen.length >= 1, 'ein Vorschlag');
  const b = structuredClone(a);
  for (const z of v.leitungen) { const l = b.leitungen.find((q) => q.id === z.leitung); for (const e of ['von', 'nach']) if (z[`${e}_neu`]) l[e] = z[`${e}_neu`]; if ('bogen_mm_neu' in z) delete l.bogen_mm; }
  const nachher = leit(b);
  assert.ok(nachher.every((k) => vorher.has(`${k.a}|${k.b}`)), `neue Kollision: ${nachher.map((k) => k.grund).join(' · ')}`);
  const W = leitungswege(b, katalog);
  for (const z of v.leitungen) assert.equal(z.laenge_mm_neu, W.get(z.leitung).laenge_mm, `${z.leitung}: Länge aus dem Lauf mit allen Brücken`);
});

// Beleg: Carbon, Befund B5 (Gegenbeispiel G5: großer Mindestradius an L1, L2 steigt neben ihrem Loch)
test('B5: Steigen und spätere Enden: Was die Suche findet, meldet die Prüfung nie', () => {
  const a = aufbau([S1], [], [{ id: 'L1', von: 'S1:j20', nach: 'S1:a31', bogen_mm: 8, mechanik: { biegeradius_innen_min_mm: gemessen(10) } },
    { id: 'L2', von: 'S1:i30', nach: 'S1:j50', bogen_mm: 14 }]);
  const W = leitungswege(a, katalog);
  for (const k of leit(a)) assert.ok(k.enden?.length || W.get(k.a)?.kein_weg || W.get(k.b)?.kein_weg, k.grund);
  // Schwebender Körper über dem Loch (LED auf 5 mm gebogen, Kragen über d10): Die Steige bleibt darunter, der Draht fährt flach heraus
  const led = { id: 'D1', typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: 'S1:c10', K: 'S1:c11' }, biegung: { versatz_mm: [0, 2.54], hoehe_mm: 5 } };
  const s = aufbau([S1], [led], [{ id: 'L1', von: 'S1:d10', nach: 'S1:d20' }]), w = leitungswege(s, katalog).get('L1');
  for (const k of leit(s)) assert.ok(k.enden?.length || w.kein_weg, k.grund);
  if (!w.kein_weg) assert.ok(w.hoehe < 5 - 0.62, `unter der LED: ${w.hoehe} mm`);
});

// Beleg: Carbon, Befund B6 (Gegenbeispiel G3: Brett mit 400 Kontakten, Außen-Ø 1,5 mm gemessen)
test('B6: Gerade Stücke mindestens 2·ρmin, der Schlauch faltet sich nicht (dicker Draht, Brett mit 400 Kontakten)', () => {
  const l = { id: 'L1', von: 'S1:a15', nach: 'S1:-a13', mechanik: { aussen_mm: gemessen(1.5) } };
  const a = aufbau([brett('S1', 'steckbrett-400')], [], [l]), w = leitungswege(a, katalog).get('L1'), m = mechanikPruefen(a, katalog).leitungen[0];
  const rhoMin = leitungsMasse(l).aussen_mm / 2;
  assert.ok(!w.kein_weg);
  assert.ok(stuecke(w.plan).every((x) => x >= 2 * rhoMin - 1e-9), `Stücke ${stuecke(w.plan).map((x) => x.toFixed(2))}`);
  assert.ok(m.innen_mm >= 0, m.text);
});

// Beleg: Carbon, Befund B7 (Gegenbeispiel G8: Widerstand 70 × 6 × 60 mm gemessen zwischen den Enden)
test('B7: Ganzes Feld: der flache Weg um ein großes Hindernis, nicht 62 mm darüber', () => {
  const R1 = { id: 'R1', typ: 'widerstand-0207', modell: 'widerstand', werte: { laenge_mm: gemessen(70), breite_mm: gemessen(6), hoehe_mm: gemessen(60) }, pins: { 1: 'S1:e20', 2: 'S1:e42' } };
  const a = aufbau([S1], [R1], [{ id: 'L1', von: 'S1:c31', nach: 'S1:g31' }]), w = leitungswege(a, katalog).get('L1');
  assert.ok(Math.abs(w.hoehe - hoeheMin()) < 1e-6, `Höhe ${w.hoehe} mm`);
  assert.ok(w.laenge_mm < 100, `Länge ${w.laenge_mm} mm (über den Körper wären es 149,6)`);
  assert.deepEqual(leit(a), []);
});

// Beleg: Carbon, Befund B8 (Gegenbeispiel G9: LED in c15/c16, Brücke c12 → c19)
test('B8: Länge zuerst: flach um die LED (35,1 mm) statt über ihre Kuppe (45,0 mm)', () => {
  const a = aufbau([S1], [{ id: 'D1', typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: 'S1:c15', K: 'S1:c16' } }], [{ id: 'L1', von: 'S1:c12', nach: 'S1:c19' }]);
  const w = leitungswege(a, katalog).get('L1');
  assert.ok(Math.abs(w.hoehe - hoeheMin()) < 1e-6, `Höhe ${w.hoehe} mm`);
  assert.ok(w.laenge_mm < 40, `Länge ${w.laenge_mm} mm`);
  assert.deepEqual(leit(a), []);
});

// Beleg: Carbon, Befund B10 (Zwischenspeicher gab die Karte selbst heraus und kannte die Modelldaten nur über „stand“)
test('B10: Zwischenspeicher: eigene Karte je Aufruf, Modelldaten nach Identität', () => {
  const a = aufbau([S1], [], [{ id: 'L1', von: 'S1:a5', nach: 'S1:a30' }]);
  const W1 = leitungswege(a, katalog); W1.delete('L1');
  assert.ok(leitungswege(a, katalog).has('L1'), 'eine geänderte Karte ändert den Speicher nicht');
  assert.throws(() => { leitungswege(a, katalog).get('L1').hoehe = 99; }, TypeError, 'Einträge sind eingefroren');
  // Gleicher Stand, andere Modelldaten: eigener Eintrag
  const k2 = JSON.parse(JSON.stringify(katalog));
  Object.defineProperty(k2, 'modelle', { value: { ...katalog.modelle, modelle: [] }, enumerable: false });
  const n16 = { id: 'U1', typ: 'esp32-s3-devkitc-1-n16r8', modell: 'verbinder', pins: Object.fromEntries(Array.from({ length: 22 }, (_, i) => [`J1-${i + 1}`, `S1:i${20 + i}`]).concat(Array.from({ length: 22 }, (_, i) => [`J3-${i + 1}`, `S1:a${20 + i}`]))) };
  const b = aufbau([S1], [n16], [{ id: 'L1', von: 'S1:c25', nach: 'S1:c50' }]);
  assert.deepEqual(leitungswege(b, katalog).get('L1').unter, ['U1'], 'mit Modell: Hülle aus dem Umriss');
  assert.deepEqual(leitungswege(b, k2).get('L1').unter, [], 'ohne Modelle: keine Hülle, eigener Eintrag');
});

// Zufallszahlen mit festem Startwert (lineare Kongruenz, Konstanten nach Numerical Recipes): gleiche Folge bei jedem Lauf
function zufall(start) { let x = start >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 2 ** 32; }; }
function zufallsAufbau(seed, nL, nT) {
  const R = zufall(seed), ganz = (n) => Math.floor(R() * n), REIHEN = 'abcdefghij', belegt = new Set(), teile = [], leitungen = [];
  for (let t = 0; t < nT; t++) {
    const r = REIHEN[ganz(10)], c = 2 + ganz(55), a = `S1:${r}${c}`;
    if (R() < 0.5) { const b = `S1:${r}${c + 1}`; if (!belegt.has(a) && !belegt.has(b)) { belegt.add(a); belegt.add(b); teile.push({ id: `D${t}`, typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: a, K: b } }); } }
    else { const b = `S1:${r}${c + 4}`; if (!belegt.has(a) && !belegt.has(b)) { belegt.add(a); belegt.add(b); teile.push({ id: `R${t}`, typ: 'widerstand-0207', modell: 'widerstand', werte: {}, pins: { 1: a, 2: b } }); } }
  }
  for (let n = 0; leitungen.length < nL && n < nL * 20; n++) {
    const a = `S1:${REIHEN[ganz(10)]}${1 + ganz(63)}`, b = `S1:${REIHEN[ganz(10)]}${1 + ganz(63)}`;
    if (a === b || belegt.has(a) || belegt.has(b)) continue; belegt.add(a); belegt.add(b); leitungen.push({ id: `L${leitungen.length + 1}`, von: a, nach: b });
  }
  return aufbau([S1], teile, leitungen);
}

// Beleg: Carbon, Abschnitt Effizienz: Die alte Suche rasterte je Höhe alle älteren Drähte neu (kubisch in der Zahl der Brücken; gemessen am 16.12.2026 auf
// demselben Rechner: 40 Brücken 1,09 s, 100 Brücken 15,55 s, Exponent 2,9). Gezählt werden die Zustände, die A* öffnet; das ist unabhängig vom Rechner.
test('Aufwand: Die Arbeit wächst mit der Zahl der Brücken deutlich langsamer als kubisch; alle Wege bleiben gültig', () => {
  const zaehle = (n) => { const a = zufallsAufbau(100 + n, n, Math.round(n / 3)), z = { kanten: 0, schritte: 0, nachpruefungen: 0 }; const W = wegeRechnen(wegEingabe(a, katalog), { zaehler: z }); return { a, z, W }; };
  const klein = zaehle(40), gross = zaehle(100);
  // Exponent aus zwei Messpunkten: log(Arbeit 100 / Arbeit 40) / log(100 / 40). Kubisch wäre 3, die alte Suche lag bei 2,9.
  const exponent = Math.log(gross.z.schritte / klein.z.schritte) / Math.log(100 / 40);
  assert.ok(exponent < 2.3, `Exponent ${exponent.toFixed(2)} (${klein.z.schritte} → ${gross.z.schritte} Zustände)`);
  // Gültig: Gemeldet wird nur, was an einem Ende unter einem Körper liegt oder keinen freien Weg hat
  const W = leitungswege(klein.a, katalog);
  for (const k of leit(klein.a)) assert.ok(k.enden?.length || W.get(k.a)?.kein_weg || W.get(k.b)?.kein_weg, k.grund);
  // Jedes gerade Stück mindestens 2·ρmin (Standarddraht: 2 · 0,62 = 1,24 mm, ein Rasterschritt 1,27 mm)
  for (const w of W.values()) if (!w.kein_weg) assert.ok(stuecke(w.plan).every((x) => x >= 1.24 - 1e-9), `${w.id ?? ''} ${stuecke(w.plan).map((x) => x.toFixed(2))}`);
  assert.ok(RASTER_WEG >= 1.24, 'ein Rasterschritt reicht für den Standarddraht');
});

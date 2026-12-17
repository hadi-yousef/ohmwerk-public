// Katalogtypen der Gruppe ICs und Transistoren aus dem Inventar: CD4011UB, CD4018B, SN7410, 2N3904, BC546B, S8050, S8550, BC640,
// 2SC1317, 2SC1359, AO3400. Geprüft wird: jeder Wert mit Datenblatt und Fundstelle, Pinfolge im Fußabdruck, Flachseite der TO-92 so, wie das Datenblatt
// des Herstellers sie zeigt (von vorn auf die Flachseite, Beine unten), Modell-Fassungen passen auf die Pins, jeder Typ hat eine Hülle für Kollision
// und Wegsuche, und der Rechenkern rechnet jeden Transistor in einer Schaltstufe und jeden IC mit seinem Ruhestrom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { koerperMasse, modellMasse } from '../werkzeuge/kollision.mjs';
import { fassungFuer } from '../public/ohm/modellmass.js';
import { kernProgramm, kernRechnen } from '../werkzeuge/kern.mjs';
import { katalogLesen, aufbauVollstaendig } from '../werkzeuge/ohmwerk.mjs';

await import('./three-in-node.mjs');
const THREE = await import('three');
const { bauteilKoerper } = await import('../public/ohm/teile3d.js');

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const K = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const D = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'));
const E = (typ) => K.bauteile.find((e) => e.typ === typ);
const ohneKern = !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';

// Von vorn auf die Flachseite (Beine unten), von links nach rechts, laut Datenblatt des Herstellers; Fassung des 3D-Modells oder null
const TO92 = {
  'npn-2n3904': { folge: ['E', 'B', 'C'], fassung: null, quelle: /onsemi 2N3903\/D/ },
  'npn-bc546b': { folge: ['C', 'B', 'E'], fassung: null, quelle: /onsemi BC546\/D/ },
  'npn-s8050': { folge: ['E', 'B', 'C'], fassung: null, quelle: /Blue Rocket S8050/ },
  'pnp-s8550': { folge: ['E', 'B', 'C'], fassung: 's8550', quelle: /Blue Rocket S8550/ },
  'pnp-bc640': { folge: ['E', 'C', 'B'], fassung: 'bc640', quelle: /BC640 Rev\. 1\.4/ },
  'npn-2sc1317': { folge: ['E', 'C', 'B'], fassung: 'c1317', quelle: /Panasonic 2SC1317/ },
  'npn-2sc1359': { folge: ['E', 'C', 'B'], fassung: 'c1359', quelle: /Panasonic 2SC1359/ },
};
// DIP: Pinnamen laut Datenblatt, Versorgung, Fassung
const DIP = {
  cd4011ub: { n: 14, plus: '14', minus: '7', fassung: 'cd4011', titel: { 1: 'A', 3: 'J = NICHT(A·B)', 7: 'VSS', 14: 'VDD' } },
  cd4018b: { n: 16, plus: '16', minus: '8', fassung: 'cd4018', titel: { 1: 'DATA', 8: 'VSS', 14: 'CLOCK', 16: 'VDD' } },
  sn7410: { n: 14, plus: '14', minus: '7', fassung: 'sn7410', titel: { 1: '1A', 7: 'GND', 12: '1Y', 14: 'VCC' } },
};
const ALLE = [...Object.keys(TO92), 'nmos-ao3400', ...Object.keys(DIP)];

test('Jeder Typ: Pflichtfelder, jeder Zahlenwert aus dem Datenblatt mit Fundstelle, Quellen, Hinweis zum Steckbrett', () => {
  for (const typ of ALLE) {
    const e = E(typ); assert.ok(e, `${typ} fehlt im Katalog`);
    for (const k of ['name', 'kategorie', 'modell', 'form', 'pins', 'werte', 'quellen', 'hinweis', 'suchworte', 'teilenummern']) assert.ok(e[k] !== undefined, `${typ}: ${k} fehlt`);
    assert.equal(K.bauteile.filter((x) => x.typ === typ).length, 1, `${typ} doppelt`);
    for (const [n, w] of Object.entries(e.werte)) {
      if (typeof w.wert !== 'number') continue;
      assert.equal(w.quelle, 'datenblatt', `${typ}.${n}: Quelle`); assert.ok(w.fundstelle?.length > 10, `${typ}.${n}: Fundstelle`);
    }
    assert.ok(e.quellen.length && e.quellen.every((q) => q.was && q.fundstelle), `${typ}: Quellen`);
    assert.match(e.hinweis, /830er Steckbrett/, `${typ}: Hinweis zum Steckbrett`);
    const orte = new Set(e.pins.map((p) => `${p.dx}|${p.dz}`));
    assert.equal(orte.size, e.pins.length, `${typ}: zwei Pins im selben Loch`);
    assert.ok(e.pins.every((p) => Number.isInteger(p.dx) && Number.isInteger(p.dz)), `${typ}: Pins im Raster`);
  }
});

test('Pflichtwerte für den Rechenkern (VERTRAG 3.3): Transistoren beta, U_BE, U_CE_sat; MOSFET U_th, R_on; ICs Ruhestrom und Versorgung', () => {
  for (const typ of Object.keys(TO92)) for (const n of ['beta', 'U_BE', 'U_CE_sat', 'I_C_max', 'P_max']) assert.ok(E(typ).werte[n]?.wert > 0, `${typ}.${n}`);
  for (const n of ['U_th', 'R_on', 'I_D_max']) assert.ok(E('nmos-ao3400').werte[n]?.wert > 0, `nmos-ao3400.${n}`);
  for (const [typ, d] of Object.entries(DIP)) {
    const e = E(typ); assert.equal(e.modell, 'ic'); assert.ok(e.werte.I_ruhe.wert > 0);
    assert.deepEqual(e.versorgung, { plus: d.plus, minus: d.minus }, `${typ}: Versorgung`);
    assert.match(e.hinweis, /Logik wird nicht gerechnet/);
  }
});

test('DIP: Pin 1 bis n/2 in einer Reihe, gegenüber Pin n+1−k, Reihenabstand 3 Raster (7,62 mm, über der Mittelrinne), Namen laut Datenblatt', () => {
  for (const [typ, d] of Object.entries(DIP)) {
    const e = E(typ), h = d.n / 2; assert.equal(e.pins.length, d.n, typ); assert.equal(e.form.art, 'dip');
    e.pins.forEach((p, i) => {
      assert.equal(p.name, String(i + 1), `${typ}: Reihenfolge`);
      const k = i + 1, soll = k <= h ? { dx: k - 1, dz: 0 } : { dx: d.n - k, dz: -3 };
      assert.deepEqual({ dx: p.dx, dz: p.dz }, soll, `${typ}: Pin ${k}`);
    });
    for (const [k, t] of Object.entries(d.titel)) assert.equal(e.pins[k - 1].titel, t, `${typ}: Pin ${k}`);
  }
});

test('TO-92: Pinfolge und Flachseite wie im Datenblatt des Herstellers, auch nach dem 3D-Modell', () => {
  const OBEN = 8.5, w = { text: () => null, zahl: () => null, zustand: () => null };
  for (const [typ, t] of Object.entries(TO92)) {
    const e = E(typ);
    assert.ok(e.quellen.some((q) => t.quelle.test(q.fundstelle)), `${typ}: Datenblatt des Herstellers als Quelle`);
    assert.deepEqual(e.form.reihe, e.pins.map((p) => p.name), `${typ}: Reihe des Körpers wie die Pins im Fußabdruck`);
    assert.deepEqual(e.pins.map((p) => [p.dx, p.dz]), [[0, 0], [1, 0], [2, 0]], `${typ}: drei Löcher nebeneinander`);
    for (const [lage, P] of [['längs', (dx) => ({ x: dx * 2.54, y: OBEN, z: 0 })], ['quer', (dx) => ({ x: 0, y: OBEN, z: dx * 2.54 })], ['gedreht', (dx) => ({ x: -dx * 2.54, y: OBEN, z: 0 })]]) {
      const pins = Object.fromEntries(e.pins.map((p) => [p.name, P(p.dx)]));
      const g = bauteilKoerper({ id: 'Q1' }, e, pins, w), f = g.userData.flachseite;
      // Blick entgegen der Flachseite, rechts = Blick × oben (wie tests/koerper3d.test.mjs)
      const rechts = new THREE.Vector3().crossVectors(new THREE.Vector3(-f.x, 0, -f.z), new THREE.Vector3(0, 1, 0)), s = (p) => p.x * rechts.x + p.z * rechts.z;
      const links = Object.keys(pins).sort((a, b) => s(pins[a]) - s(pins[b]));
      assert.deepEqual(links, t.folge, `${typ} ${lage}: von vorn auf die Flachseite`);
    }
    if (!t.fassung) continue;
    // Modell: Flachseite in der .glb bei +z (bbox max z kleiner als |min z|), nach 180° um y bei −z; der prozedurale Körper zeigt für Pins längs +x auch nach −z
    const f = D.modelle.find((m) => m.id === 'transistor-to92').fassungen.find((x) => x.id === t.fassung);
    assert.ok(f.bbox_mm.max[2] < -f.bbox_mm.min[2], `${typ}: Flachseite der .glb bei +z`);
    assert.equal(f.einbau.drehung_y_grad, 180, `${typ}: gedreht wie c945`);
  }
});

test('Modell-Fassungen: Status geprüft, Prüfungen bestanden, Pins der Anker auf dem Fußabdruck', () => {
  const soll = { ...Object.fromEntries(Object.entries(TO92).filter(([, t]) => t.fassung).map(([typ]) => [typ, 0.01])), 'nmos-ao3400': 0.01,
    // DIP: Beine der .glb wie neu aus der Stange gespreizt, an der Auflageebene 0,265 mm außerhalb der Reihe (wie ne555 und lm358, modelle.json offen)
    ...Object.fromEntries(Object.keys(DIP).map((typ) => [typ, 0.3])) };
  for (const [typ, tol] of Object.entries(soll)) {
    const r = fassungFuer(D, typ); assert.ok(r, `${typ}: keine Fassung`);
    assert.equal(r.modell.status, 'geprüft', typ); assert.ok(r.modell.passt_zu_typen.includes(typ), `${typ}: passt_zu_typen`);
    assert.ok(r.fassung.pruefungen.length >= 3 && r.fassung.pruefungen.every((p) => p.ok && p.fundstelle), `${typ}: Prüfungen`);
    const max = Math.max(...r.fassung.einbau.pins_lokal.map((p) => p.abweichung_mm));
    assert.ok(max <= tol + 1e-9, `${typ}: Pin-Abweichung ${max} mm`);
    if (tol === 0.01) assert.equal(r.fassung.einbau.raster_toleranz_mm, 0.01, `${typ}: Toleranz 0,01 mm`);
  }
  for (const typ of ['npn-2n3904', 'npn-bc546b', 'npn-s8050']) assert.equal(fassungFuer(D, typ)?.modell.id, 'transistor-to92-ow');
});

test('Jeder Typ hat eine Hülle für Kollision und Wegsuche (Katalog „koerper“ mit Fundstelle oder geprüftes Modell)', () => {
  for (const typ of ALLE) {
    const e = E(typ), teil = { id: 'X1', typ, modell: e.modell, werte: {} };
    let m = koerperMasse(teil, e); if (m.offen) m = modellMasse(teil, e, D) ?? m;
    assert.ok(!m.offen, `${typ}: ${m.offen}`); assert.ok(m.hoehe > 0 && m.fundstelle, typ);
  }
  // TO-92 ohne Modell: Hülle reicht über den gezeichneten Körper (Höhe über dem Loch 3,6 mm wie teile3d.js to92, plus Gehäusehöhe)
  for (const typ of ['npn-2n3904', 'npn-bc546b', 'npn-s8050']) { const k = E(typ).koerper; assert.equal(k.form, 'quader'); assert.ok(k.hoehe > 3.6 + 4.5 && k.breite >= 4.6 && k.laenge >= 4.6, typ); }
});

// ── Rechenkern ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Schaltstufe auf dem 830er Steckbrett: 5 V, Basis über 10 kΩ, Last 1 kΩ. Transistor in a10, a11, a12; Teile über ideale Leitungen ohne Länge.
const quelle = { id: 'B1', typ: 'labornetzteil', werte: { U: { wert: 5, quelle: 'einstellung' } }, pins: { '+': 'S1:+a1', '-': 'S1:-a1' } };
const R = (id, ohm, a, b) => ({ id, typ: 'widerstand-0207', werte: { R: { wert: ohm, quelle: 'aufdruck' } }, pins: { 1: a, 2: b } });
const L = (id, von, nach) => ({ id, von, nach, laenge_mm: null });
function stufe(typ) {
  const e = E(typ), spalte = Object.fromEntries(e.pins.map((p) => [p.name, 10 + p.dx])), loch = (n, r = 'c') => `S1:${r}${spalte[n]}`;
  const pins = Object.fromEntries(e.pins.map((p) => [p.name, `S1:a${spalte[p.name]}`]));
  const pnp = e.modell === 'pnp', mos = e.modell === 'nmos';
  const bauteile = [quelle, { id: 'Q1', typ, pins }], leitungen = [];
  if (mos) {   // Gate an +5 V, Drain über 1 kΩ an +5 V, Source an 0 V
    bauteile.push(R('R1', 1000, 'S1:c30', loch('D')));
    leitungen.push(L('L1', 'S1:+a2', loch('G', 'd')), L('L2', 'S1:+a3', 'S1:d30'), L('L3', loch('S', 'd'), 'S1:-a4'));
  } else {
    bauteile.push(R('R1', 10000, 'S1:c30', loch('B')), R('R2', 1000, 'S1:c40', loch('C')));
    if (!pnp) leitungen.push(L('L1', 'S1:+a2', 'S1:d30'), L('L2', 'S1:+a3', 'S1:d40'), L('L3', loch('E', 'd'), 'S1:-a4'));
    else leitungen.push(L('L1', 'S1:-a2', 'S1:d30'), L('L2', 'S1:-a3', 'S1:d40'), L('L3', loch('E', 'd'), 'S1:+a4'));
  }
  return { ohmwerk: 1, traeger: [{ id: 'S1', art: 'steckbrett-830' }], bauteile, leitungen: leitungen.map(({ laenge_mm, ...l }) => l) };
}
const groesse = (b, n) => b.groessen.find((g) => g.name === n)?.wert;
// Vergleich mit der Handrechnung: Die Leitungen bekommen beim Vervollständigen ihre gerechnete Länge (wenige mΩ) und jedes Netz 1 pS gegen den Bezug
// (VERTRAG 4.3). Beides verschiebt die Ströme hier um weniger als 1e-4 relativ; ein falscher Wert (anderes U_BE, U_CE_sat, R_on) liegt um Prozent daneben.
const nah = (ist, soll) => Math.abs(Math.abs(ist) - soll) <= 1e-4 * soll;

test('Rechenkern: jeder Transistor sättigt in der Schaltstufe, Basisstrom und U_CE wie von Hand', { skip: ohneKern }, async () => {
  const kat = katalogLesen();
  for (const typ of Object.keys(TO92)) {
    const e = E(typ), w = (n) => e.werte[n].wert;
    const r = await kernRechnen(aufbauVollstaendig(stufe(typ), kat)); assert.equal(r.zustand, 'geloest', `${typ}: ${JSON.stringify(r.pruefungen)}`);
    const q = r.bauteile.find((b) => b.id === 'Q1'); assert.equal(q.zustand, 'gesaettigt', `${typ}: ${q.zustand}`);
    // I_B = (5 V − U_BE) / 10 kΩ; gesättigt, weil β · I_B ≥ 25 · 0,43 mA = 10,8 mA > I_C ≤ 5 mA
    assert.ok(nah(groesse(q, 'I_B'), (5 - w('U_BE')) / 1e4), `${typ}: I_B ${groesse(q, 'I_B')}`);
    assert.ok(nah(groesse(q, 'U_CE'), w('U_CE_sat')), `${typ}: U_CE ${groesse(q, 'U_CE')}`);
    assert.ok(nah(groesse(q, 'I_C'), (5 - w('U_CE_sat')) / 1000), `${typ}: I_C ${groesse(q, 'I_C')}`);
  }
});

test('Rechenkern: AO3400 schaltet bei 5 V am Gate, I_D = 5 V / (1 kΩ + R_on)', { skip: ohneKern }, async () => {
  const r = await kernRechnen(aufbauVollstaendig(stufe('nmos-ao3400'), katalogLesen())); assert.equal(r.zustand, 'geloest');
  const q = r.bauteile.find((b) => b.id === 'Q1'); assert.equal(q.zustand, 'an');
  assert.ok(nah(groesse(q, 'I_D'), 5 / (1000 + E('nmos-ao3400').werte.R_on.wert)), `I_D ${groesse(q, 'I_D')}`);
});

test('Rechenkern: ICs ziehen ihren Ruhestrom von der Versorgung, Logik bleibt ungerechnet', { skip: ohneKern }, async () => {
  for (const [typ, d] of Object.entries(DIP)) {
    const e = E(typ), pins = Object.fromEntries(e.pins.map((p) => [p.name, `S1:${p.dz === 0 ? 'f' : 'e'}${20 + p.dx}`]));   // über der Mittelrinne
    const a = { ohmwerk: 1, traeger: [{ id: 'S1', art: 'steckbrett-830' }], bauteile: [quelle, { id: 'U1', typ, pins }],
      leitungen: [{ id: 'L1', von: 'S1:+a2', nach: pins[d.plus].replace(/:[ef]/, (m) => (m === ':f' ? ':g' : ':d')) }, { id: 'L2', von: pins[d.minus].replace(/:[ef]/, (m) => (m === ':f' ? ':g' : ':d')), nach: 'S1:-a3' }] };
    const r = await kernRechnen(aufbauVollstaendig(a, katalogLesen())); assert.equal(r.zustand, 'geloest', typ);
    const b = r.bauteile.find((x) => x.id === 'B1');
    // Ruhestrom 10 nA bis 3 mA; dazu 1 pS je Netz bei 5 V (VERTRAG 4.3): höchstens 5 pA je Netz, darum 1 % als Grenze
    assert.ok(Math.abs(groesse(b, 'I') - e.werte.I_ruhe.wert) <= 0.01 * e.werte.I_ruhe.wert, `${typ}: I = ${groesse(b, 'I')}`);
  }
});

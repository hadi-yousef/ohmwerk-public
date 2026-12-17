// Maße und Lage der Ersatzkörper in public/ohm/teile3d.js, gemessen an der Geometrie in three.js ohne Fenster (tests/three-in-node.mjs).
//  1. LED: Kragen Ø 5,9 mm (vorher 5,8 ohne Fundstelle), Höhe 8,6 mm (Kingbright WP7113ID V.14A 2026, S. 1, wie bauteile/katalog.json „koerper“).
//  2. TO-92: Breite 4,6, Tiefe 3,6, Höhe 4,5 (Blue Rocket 2SC945 Rev. E 2016, S. 4, laut transistor_to92.py der Modellsammlung). Flachseite so, dass von
//     vorn E-C-B von links nach rechts liegt, in jeder Lage auf dem Brett; gleich wie das geprüfte Modell (bauteile/modelle.json: Flachseite 1,306 mm
//     vor der Beinreihe, Rücken 2,304 mm dahinter).
//  3. Gebogene Beine: Körper versetzt, Beine beginnen in den Löchern.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

await import('./three-in-node.mjs');
const THREE = await import('three');
const { bauteilKoerper } = await import('../public/ohm/teile3d.js');
const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const modelle = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'));
const E = (typ) => katalog.bauteile.find((e) => e.typ === typ);
const w = { text: () => null, zahl: () => null, zustand: () => null };
const r2 = (x) => Math.round(x * 100) / 100;
const box = (o) => { o.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o); };
const masse = (b) => ({ x: r2(b.max.x - b.min.x), y: r2(b.max.y - b.min.y), z: r2(b.max.z - b.min.z) });
const OBEN = 8.5;   // Oberfläche eines Trägers (beliebig, nur für die Höhe)

test('LED: Kragen Ø 5,9 mm und Höhe 8,6 mm wie im Datenblatt', () => {
  const k = E('led-5mm-rot').koerper;
  assert.equal(k.durchmesser, 5.9); assert.equal(k.hoehe, 8.6); assert.match(k.fundstelle, /WP7113ID.*S\. 1/);
  const g = bauteilKoerper({ id: 'D1' }, E('led-5mm-rot'), { A: { x: 0, y: OBEN, z: 0 }, K: { x: 2.54, y: OBEN, z: 0 } }, w);
  const m = masse(box(g.children[0]));
  assert.deepEqual([m.x, m.y, m.z], [k.durchmesser, k.hoehe, k.durchmesser], 'Körper (Kragen bis Kuppe) misst wie das Datenblatt');
  assert.equal(r2(box(g.children[0]).min.y), OBEN + 1.6, 'Kragen 1,6 mm über dem Loch wie das eingesetzte Modell (modelle.json einbau)');
});

test('TO-92: Maße und Flachseite nach Blue Rocket, in jeder Lage wie das geprüfte Modell', () => {
  const fass = modelle.modelle.find((m) => m.id === 'transistor-to92').fassungen.find((f) => f.id === 'c945');
  // Das Modell im Rahmen von Ohmwerk (180° gedreht, B bei dx 0): Flachseite bei z = −1,306, Rücken bei +2,304 (Bounding Box aus modelle.json)
  assert.equal(fass.einbau.drehung_y_grad, 180);
  const flachModell = -fass.bbox_mm.max[2], rueckenModell = -fass.bbox_mm.min[2];
  for (const [lage, pins, flach] of [
    ['längs (B links, E rechts)', { B: { x: 0, y: OBEN, z: 0 }, C: { x: 2.54, y: OBEN, z: 0 }, E: { x: 5.08, y: OBEN, z: 0 } }, { x: 0, z: -1 }],
    ['längs gedreht (B rechts)', { B: { x: 5.08, y: OBEN, z: 0 }, C: { x: 2.54, y: OBEN, z: 0 }, E: { x: 0, y: OBEN, z: 0 } }, { x: 0, z: 1 }],
    ['quer (B vorn, E hinten)', { B: { x: 0, y: OBEN, z: 0 }, C: { x: 0, y: OBEN, z: 2.54 }, E: { x: 0, y: OBEN, z: 5.08 } }, { x: 1, z: 0 }],
  ]) {
    const g = bauteilKoerper({ id: 'Q1' }, E('npn-2sc945'), pins, w), b = box(g.children[0]), m = masse(b);
    assert.deepEqual({ x: r2(g.userData.flachseite.x) + 0, z: r2(g.userData.flachseite.z) + 0 }, flach, `${lage}: Richtung der Flachseite`);
    const quer = flach.x !== 0, tiefe = quer ? m.x : m.z, breite = quer ? m.z : m.x;
    assert.deepEqual([breite, m.y, tiefe], [4.6, 4.5, 3.6], `${lage}: Breite, Höhe, Tiefe`);
    // Abstand der Flachseite von der Beinreihe: 1,3 mm (Modell 1,306), Rücken 2,3 mm (Modell 2,304)
    const reihe = quer ? pins.B.x : pins.B.z, vorn = quer ? (flach.x > 0 ? b.max.x : b.min.x) : (flach.z > 0 ? b.max.z : b.min.z), hinten = quer ? (flach.x > 0 ? b.min.x : b.max.x) : (flach.z > 0 ? b.min.z : b.max.z);
    assert.ok(Math.abs(Math.abs(vorn - reihe) - Math.abs(flachModell)) < 0.01, `${lage}: Flachseite ${r2(Math.abs(vorn - reihe))} mm vor den Beinen (Modell ${Math.abs(flachModell)})`);
    assert.ok(Math.abs(Math.abs(hinten - reihe) - rueckenModell) < 0.01, `${lage}: Rücken ${r2(Math.abs(hinten - reihe))} mm hinter den Beinen (Modell ${rueckenModell})`);
    // Von vorn auf die Flachseite gesehen: rechts liegt B (Blick entgegen der Flachseite, rechts = Blick × oben)
    const blick = new THREE.Vector3(-flach.x, 0, -flach.z), rechts = new THREE.Vector3().crossVectors(blick, new THREE.Vector3(0, 1, 0));
    const s = (p) => p.x * rechts.x + p.z * rechts.z;
    assert.ok(s(pins.B) > s(pins.C) && s(pins.C) > s(pins.E), `${lage}: von vorn E-C-B von links nach rechts`);
  }
});

test('Gebogene Beine: Körper versetzt, Beine beginnen in den Löchern', () => {
  const pins = { A: { x: 0, y: OBEN, z: 0 }, K: { x: 2.54, y: OBEN, z: 0 } };
  const g = bauteilKoerper({ id: 'D1' }, E('led-5mm-rot'), pins, w, { versatz: { x: 4, z: -2 }, hoehe: 5, knick: 3 });
  const b = box(g.children[0]);
  assert.deepEqual([r2((b.min.x + b.max.x) / 2), r2(b.min.y), r2((b.min.z + b.max.z) / 2)], [1.27 + 4, OBEN + 5, -2]);
  assert.equal(g.userData.gebogen, true);
  const beine = g.children.filter((o) => o.isGroup && o !== g.children[0]);
  assert.equal(beine.length, 2, 'zwei Beine');
  for (const [i, p] of [pins.A, pins.K].entries()) {
    const bb = box(beine[i]);
    // Der Vierkant (0,5 mm) liegt mit den Flächen in der Biegeebene: Bei schrägem Versatz (4 | −2) ist er gedreht,
    // seine halbe Breite in x ist 0,25 · (cos + sin) = 0,34 mm
    assert.ok(bb.min.y < OBEN - 2.9 && Math.abs(bb.min.x - p.x) < 0.36, 'Bein steckt im Loch');
    assert.ok(Math.abs(bb.max.x - (p.x + 4)) < 0.36 && bb.max.y > OBEN + 4.9, 'Bein reicht bis zum versetzten Körper');
  }
});

// Räumliches Steckbrett und neue Schalter, gemessen an der Geometrie in three.js ohne Fenster (tests/three-in-node.mjs).
//  1. Jeder Schacht liegt genau unter seinem Loch aus raster.js (alle 830, 400, 170 Kontakte), keiner fehlt, keiner zu viel.
//  2. Außenmaße wie traegerMasse, Oberseite auf hoehe, Fugen und Graben an der Stelle aus raster.js.
//  3. Fangen: Ein Strahl von oben trifft den Träger mit userData.oben und findet dasselbe Loch, auch gedreht und verschoben.
//  4. Leistung: Dreiecke und Bauzeit in Grenzen. 5. Taster: Maße aus dem Katalog (Omron B3F), Schalter: Hebel folgt dem Zustand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

await import('./three-in-node.mjs');
const THREE = await import('three');
const { steckbrettNetze, steckbrettBloecke, steckbrettKoerper, STECKBRETT_MASS } = await import('../public/ohm/steckbrett3d.js');
const { traegerKoerper, bauteilKoerper } = await import('../public/ohm/teile3d.js');
const { alleLoecher, traegerMasse, lochWelt, lochLokal, ausWelt, naechstesLoch, STECKBRETTER } = await import('../public/ohm/raster.js');
const { TIEF } = await import('../public/ohm/leitung.js');
const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const E = (typ) => katalog.bauteile.find((e) => e.typ === typ);
const ARTEN = Object.keys(STECKBRETTER);
const r3 = (x) => Math.round(x * 1000) / 1000;

test('jeder Schacht liegt genau unter seinem Loch aus raster.js', () => {
  for (const art of ARTEN) {
    const t = { id: 'S', art }, p = steckbrettNetze(t).schacht.p, mitten = [];
    for (let i = 0; i < p.length; i += 72) {   // 4 Wände × 2 Dreiecke × 3 Ecken × 3 Zahlen je Schacht
      let x = 0, z = 0; for (let k = i; k < i + 72; k += 3) { x += p[k] / 24; z += p[k + 2] / 24; } mitten.push(`${r3(x)}|${r3(z)}`);
    }
    const soll = alleLoecher(t).map((l) => `${r3(l.x)}|${r3(l.z)}`);
    assert.equal(mitten.length, soll.length, `${art}: ${soll.length} Schächte`);
    assert.deepEqual([...mitten].sort(), [...soll].sort(), `${art}: Schächte genau auf den Löchern`);
    assert.equal(new Set(mitten).size, mitten.length, `${art}: kein Schacht doppelt`);
  }
});

test('Außenmaße, Oberseite, Fugen und Graben', () => {
  for (const art of ARTEN) {
    const t = { id: 'S', art }, m = traegerMasse(t), g = steckbrettKoerper(t); g.updateMatrixWorld(true);
    const box = new THREE.Box3(); for (const k of g.children) if (k.name !== 'Steckbrett_fang' && k.name !== 'Steckbrett_druck') box.expandByObject(k);
    assert.deepEqual([r3(box.max.x - box.min.x), r3(box.max.y - box.min.y), r3(box.max.z - box.min.z)], [m.breite, m.hoehe, m.tiefe], `${art}: Maße wie traegerMasse`);
    assert.equal(r3(box.min.y), 0, `${art}: steht auf y = 0`);
    // Oberseite: alle Dreiecke ganz auf y = hoehe zeigen nach oben
    const N = steckbrettNetze(t).koerper; let oben = 0;
    for (let i = 0; i < N.p.length; i += 9) if ([1, 4, 7].every((k) => Math.abs(N.p[i + k] - m.hoehe) < 1e-6)) { oben++; assert.ok(N.n[i + 1] > 0.999, `${art}: Oberseite zeigt nach oben`); }
    assert.ok(oben > 1000, `${art}: Oberseite aus vielen Zellen (${oben})`);
    const b = steckbrettBloecke(t);
    assert.equal(b.length, STECKBRETTER[art].schiene ? 3 : 1, `${art}: Blöcke`);
    if (b.length === 3) {   // Fuge mitten zwischen Reihe a und innerer Schiene, so breit wie STECKBRETT_MASS.fuge
      const mitte = (Math.abs(lochLokal(t, 'a1').z) + Math.abs(lochLokal(t, '-a1').z)) / 2;
      assert.equal(r3(b[0].z1 + M2), r3(mitte)); assert.equal(r3(b[2].z0 - b[0].z1), STECKBRETT_MASS.fuge);
    }
    // Graben zwischen e und f, ohne ein Loch zu berühren
    const e1 = lochLokal(t, 'e1').z + STECKBRETT_MASS.trichterOben / 2;
    assert.ok(b[0].graben.z0 > e1, `${art}: Graben berührt Reihe e nicht`);
  }
});
const M2 = STECKBRETT_MASS.fuge / 2;

test('Fangen: Strahl von oben findet dasselbe Loch, auch gedreht und verschoben', () => {
  for (const art of ARTEN) for (const lage of [{}, { x: 40, z: -12, drehung: 90 }, { x: -7, y: 3, z: 5, drehung: 33 }]) {
    const t = { id: 'S1', art, lage }, g = traegerKoerper(t); g.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    for (const loch of ['a1', 'e7', 'f7', 'j' + STECKBRETTER[art].spalten, ...(STECKBRETTER[art].schiene ? ['+a1', '-j' + STECKBRETTER[art].schiene] : [])]) {
      const p = lochWelt(t, loch); ray.set(new THREE.Vector3(p.x, p.y + 50, p.z), new THREE.Vector3(0, -1, 0));
      const h = ray.intersectObject(g, true)[0];
      assert.ok(h, `${art} ${JSON.stringify(lage)} ${loch}: Treffer`);
      assert.equal(h.object.userData.traeger, 'S1'); assert.equal(h.object.userData.oben, true);
      const l = ausWelt(t, h.point); assert.equal(naechstesLoch(t, l.x, l.z), loch, `${art} ${loch}: gleiches Loch`);
      assert.ok(Math.abs(h.point.y - p.y) < 1e-6, `${art} ${loch}: Treffer auf der Oberseite`);
    }
  }
});

test('Leistung: wenige Dreiecke und schneller Bau', () => {
  const grenze = { 'steckbrett-830': 45000, 'steckbrett-400': 22000, 'steckbrett-170': 10000 };
  for (const art of ARTEN) {
    steckbrettKoerper({ id: 'S', art });   // aufwärmen
    const t0 = performance.now(), g = steckbrettKoerper({ id: 'S', art }), ms = performance.now() - t0;
    assert.ok(g.userData.steckbrett.dreiecke < grenze[art], `${art}: ${g.userData.steckbrett.dreiecke} Dreiecke`);
    assert.ok(ms < 250, `${art}: ${Math.round(ms)} ms`);
    const sichtbar = g.children.filter((k) => k.name !== 'Steckbrett_fang');
    assert.ok(sichtbar.length <= 7, 'höchstens sieben Netze (je Werkstoff eines)');
    assert.ok(sichtbar.every((k) => { const tr = []; k.raycast(new THREE.Raycaster(), tr); return tr.length === 0; }), 'feine Netze fangen nichts');
  }
});

test('Taster: 6 × 6 mm, Höhe 4,3 mm (Omron B3F im Katalog), Beine in den Löchern', () => {
  const k = E('taster-6x6').koerper; assert.equal(k.laenge, 6); assert.equal(k.hoehe, 4.3);
  const t = { id: 'S1', art: 'steckbrett-830' }, pins = { 1: lochWelt(t, 'f20'), 2: lochWelt(t, 'e20'), 3: lochWelt(t, 'f22'), 4: lochWelt(t, 'e22') };
  const box = (o) => { o.updateWorldMatrix(true, true); return new THREE.Box3().setFromObject(o); };
  for (const [zustand, hoch] of [['los', 4.3], ['gedrueckt', 4.05]]) {
    const g = bauteilKoerper({ id: 'T1' }, E('taster-6x6'), pins, { zustand: () => zustand, text: () => null, zahl: () => null });
    const kb = box(g.getObjectByName('Taster_koerper')), sb = box(g.getObjectByName('Taster_stoessel')), y0 = pins[1].y;
    assert.deepEqual([r3(kb.max.x - kb.min.x), r3(kb.max.z - kb.min.z)], [6, 6], 'Körper 6 × 6');
    assert.equal(r3(sb.max.y - y0), hoch, `${zustand}: Oberkante Stößel`);
    assert.equal(r3(box(g).min.y), r3(y0 - TIEF - 0.15), 'Beine stecken TIEF mm im Loch');
    assert.equal(g.userData.zustand, zustand);
  }
});

test('Schiebeschalter: Hebel folgt dem Zustand, Beine in den Löchern', () => {
  const t = { id: 'S1', art: 'steckbrett-830' }, pins = { A: lochWelt(t, 'h26'), C: lochWelt(t, 'h27'), B: lochWelt(t, 'h28') };
  const lage = {};
  for (const z of ['a', 'b']) {
    const g = bauteilKoerper({ id: 'S2' }, E('schiebeschalter'), pins, { zustand: () => z, text: () => null, zahl: () => null }); g.updateMatrixWorld(true);
    lage[z] = g.getObjectByName('Schalter_hebel').getWorldPosition(new THREE.Vector3()).x;
    const b = new THREE.Box3().setFromObject(g); assert.ok(b.min.y < pins.A.y - TIEF + 0.2, 'Beine im Loch');
  }
  assert.ok(lage.a < pins.C.x && lage.b > pins.C.x, 'a zur Seite von A, b zur Seite von B');
});

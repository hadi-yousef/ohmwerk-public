import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
await import('./three-in-node.mjs');
const THREE = await import('three');
const { bauteilKoerper } = await import('../public/ohm/teile3d.js');
const { bauteile } = JSON.parse(readFileSync(new URL('../bauteile/katalog.json', import.meta.url)));
const eintrag = typ => bauteile.find(e => e.typ === typ);
const punkt = x => ({ x, y: 0, z: 0 });
const mass = (ist, soll) => assert.ok(Math.abs(ist - soll) < 0.0001, `${ist} ≠ ${soll}`);
const box = m => new THREE.Box3().setFromObject(m, true);
const werte = { text: () => null, zahl: () => null, zustand: () => null };

test('DO-35 hat die Höchstmaße von Vishay und der sichtbare Ring sitzt immer an K', () => {
  const e = eintrag('diode-1n4148');
  for (const richtung of [1, -1]) {
    const g = bauteilKoerper({ id: 'D1' }, e, { A: punkt(-5.08 * richtung), K: punkt(5.08 * richtung) }, werte);
    const [glas, band] = g.children.filter(m => m.geometry?.isLatheGeometry || m.geometry?.type === 'LatheGeometry').map(box);
    mass(glas.max.x - glas.min.x, 3.4); mass(glas.max.z - glas.min.z, 1.75);
    mass(e.koerper.laenge, glas.max.x - glas.min.x);
    assert.ok(band.max.z > glas.max.z && band.min.z < glas.min.z);
    assert.ok(band.min.x * richtung > 0 && band.max.x * richtung > 0);
  }
});
test('Stiftleiste 1 × 4, alle vier Pins reichen 3,3 mm unter und 5,5 mm über den Kunststoff', () => {
  const e = eintrag('stiftleiste-1x4');
  const g = bauteilKoerper({ id: 'J1' }, e, Object.fromEntries(e.pins.map((p, i) => [p.name, punkt(2.54 * i)])), werte);
  const pins = g.children.filter(m => m.geometry?.parameters.height > 10);
  assert.equal(pins.length, 4);
  for (const p of pins) {
    const b = box(p);
    mass(b.min.y, -3.3); mass(b.max.y, 8); mass(b.max.z - b.min.z, 0.635);
  }
});

test('DevKitC-1 liegt in allen vier Orientierungen auf den 44 Pins, eine verschobene Reihe täuscht kein passendes Modul vor', () => {
  const e = eintrag('esp32-s3-devkitc-1');
  for (const winkel of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
    const pins = Object.fromEntries(e.pins.map(p => [p.name, new THREE.Vector3(p.dx * 2.54, 0, p.dz * 2.54)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), winkel).add(new THREE.Vector3(3, 8.5, 7))]));
    const g = bauteilKoerper({ id: 'U1' }, e, pins, werte);
    const pcb = g.getObjectByName('DevKitC-1');
    assert.equal(pcb.geometry.parameters.width, 62.74); assert.equal(pcb.geometry.parameters.depth, 25.40);
    g.updateMatrixWorld(true);
    const post = g.children.find(o => o.isInstancedMesh && o.material.color.getHex() === 0xe9b657);
    assert.ok(post);
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    for (const [i, p] of e.pins.entries()) {
      post.getMatrixAt(i, m); v.setFromMatrixPosition(m).applyMatrix4(post.matrixWorld);
      mass(v.x, pins[p.name].x); mass(v.z, pins[p.name].z);
    }
    pins['J3-8'].z += 2.54;
    assert.equal(bauteilKoerper({ id: 'U1' }, e, pins, werte).getObjectByName('DevKitC-1'), undefined);
  }
});

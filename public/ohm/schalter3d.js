// Kurzhubtaster und Schiebeschalter als 3D-Körper, ersetzen die einfachen Quader aus teile3d.js. Wie dort: pins sind
// Weltpunkte der Lochmitten auf der Oberfläche, w der Werte-Leser, Maße in mm, y oben. Beine stecken TIEF mm im Loch (leitung.js).
//
// Taster: Maße aus dem Katalog (bauteile/katalog.json „koerper“, Omron B3F, S. 4: B3F-1000 6 × 6 mm, Höhe 4,3 mm). Alles andere ist Modellmaß
// (Stößel, Deckblech, Füße, Beine): Die Zeichnung des B3F ist für diese Teile nicht gelesen (docs/MODELLE.md, „Katalogteile ohne Modell“).
// Schiebeschalter: Der Katalog nennt weder Hersteller noch Maße. Hülle und Hebel behalten die Modellmaße des alten Körpers (8,6 × 3,6 × 3,8,
// Hebel 1,6 × 1,6, Weg ± 1,6), dazu Blechkappe, Schlitz und flache Beine als Modellmaß.
import * as THREE from 'three';
import { TIEF } from './leitung.js';

const W = {
  schwarz: () => new THREE.MeshStandardMaterial({ color: 0x1d1d20, roughness: 0.55, metalness: 0 }),
  stoessel: () => new THREE.MeshStandardMaterial({ color: 0x26262a, roughness: 0.42, metalness: 0 }),
  blech: () => new THREE.MeshStandardMaterial({ color: 0xd3d6da, roughness: 0.3, metalness: 1 }),
  zinn: () => new THREE.MeshStandardMaterial({ color: 0xd9dbde, roughness: 0.3, metalness: 1 }),
  dunkel: () => new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.8, metalness: 0 }),
};
const V = (p) => new THREE.Vector3(p.x, p.y, p.z);

// Quader mit runden senkrechten Kanten und gefaster Ober- und Unterkante: b (entlang u), h (y), t (entlang n)
function kantig(b, h, t, r, mat, fase = Math.min(0.12, h / 4)) {
  const s = new THREE.Shape(), x = b / 2 - fase, z = t / 2 - fase, q = Math.min(r, x, z);
  s.moveTo(-x + q, -z); s.lineTo(x - q, -z); s.quadraticCurveTo(x, -z, x, -z + q); s.lineTo(x, z - q); s.quadraticCurveTo(x, z, x - q, z); s.lineTo(-x + q, z); s.quadraticCurveTo(-x, z, -x, z - q); s.lineTo(-x, -z + q); s.quadraticCurveTo(-x, -z, -x + q, -z);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * fase, bevelEnabled: true, bevelThickness: fase, bevelSize: fase, bevelSegments: 2, curveSegments: 4 });
  g.rotateX(-Math.PI / 2); g.translate(0, fase, 0);   // Unterseite auf y = 0, Form in der x-z-Ebene
  return new THREE.Mesh(g, mat);
}
// Flaches Blechband von a nach b: breite quer zur Richtung (entlang quer), dicke senkrecht dazu
function band(a, b, breite, dicke, quer, mat) {
  const A = V(a), B = V(b), d = B.clone().sub(A), l = d.length(); if (l < 1e-6) return new THREE.Group();
  const y = d.normalize(), x = quer.clone().addScaledVector(y, -quer.dot(y)).normalize(), z = new THREE.Vector3().crossVectors(x, y);
  const m = new THREE.Mesh(new THREE.BoxGeometry(breite, l + dicke, dicke), mat);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); m.position.copy(A).add(B).multiplyScalar(0.5); return m;
}
function rahmen(g, mitte, u, n) {   // lokales System des Körpers: x entlang u, z entlang n, y oben
  const k = new THREE.Group(); k.position.copy(mitte); k.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, new THREE.Vector3(0, 1, 0), n)); g.add(k); return k;
}
const mittel = (P) => P.reduce((a, p) => a.add(V(p).multiplyScalar(1 / P.length)), new THREE.Vector3());

export const TASTER = { breite: 6, hoehe: 4.3, koerperOben: 3.5, stoesselR: 1.75, fuss: 0.3, hub: 0.25, beinAbstand: 4.5, beinBreite: 0.7, beinDicke: 0.3 };
// Breite und Höhe: Katalog (Omron B3F, S. 4). koerperOben, stoesselR, fuss, hub, beinAbstand, beinBreite, beinDicke: Modellmaß.

export function taster3d(pins, w) {
  const g = new THREE.Group(), P = Object.values(pins).filter(Boolean); if (!P.length) return g;
  const c = mittel(P), y0 = Math.max(...P.map((p) => p.y)), T = TASTER, gedrueckt = w.zustand() === 'gedrueckt';
  // Achsen: lang = Richtung von Pin 1 nach Pin 2 (über den Graben), quer = von Pin 1 nach Pin 3
  let lang = pins['1'] && pins['2'] ? V(pins['2']).sub(V(pins['1'])).setY(0) : new THREE.Vector3(0, 0, 1);
  if (lang.lengthSq() < 1e-6) lang.set(0, 0, 1); lang.normalize();
  const quer = new THREE.Vector3(lang.z, 0, -lang.x), k = rahmen(g, new THREE.Vector3(c.x, y0, c.z), quer, lang);
  const koerper = kantig(T.breite, T.koerperOben - T.fuss, T.breite, 0.35, W.schwarz()); koerper.position.y = T.fuss; koerper.name = 'Taster_koerper'; k.add(koerper);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const f = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, T.fuss, 12), W.schwarz()); f.position.set(sx * 2.2, T.fuss / 2, sz * 2.2); k.add(f); }
  // Deckblech mit Laschen an den Seiten ohne Beine
  const deckel = kantig(T.breite - 0.1, 0.22, T.breite - 0.1, 0.3, W.blech(), 0.05); deckel.position.y = T.koerperOben - 0.2; k.add(deckel);
  for (const sx of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.6, 1.8), W.blech()); l.position.set(sx * (T.breite / 2 + 0.02), T.koerperOben - 0.9, 0); k.add(l); }
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(T.stoesselR + 0.35, T.stoesselR + 0.35, 0.05, 32), W.dunkel()); ring.position.y = T.koerperOben + 0.04; k.add(ring);
  const hoch = T.hoehe - T.koerperOben - (gedrueckt ? T.hub : 0);
  const stoessel = new THREE.Mesh(new THREE.CylinderGeometry(T.stoesselR, T.stoesselR, hoch, 32), W.stoessel()); stoessel.position.y = T.koerperOben + hoch / 2; stoessel.name = 'Taster_stoessel'; k.add(stoessel);
  const kappe = new THREE.Mesh(new THREE.CylinderGeometry(T.stoesselR - 0.12, T.stoesselR, 0.12, 32), W.stoessel()); kappe.position.y = T.koerperOben + hoch - 0.06; k.add(kappe);
  // Beine: flaches Blech aus der Seite des Körpers, Knick nach außen, senkrecht ins Loch
  const zinn = W.zinn(), yAus = y0 + 0.9, wege = {};
  for (const [pin, p] of Object.entries(pins)) {
    if (!p) continue;
    const d = V(p).sub(c), sl = Math.sign(d.dot(lang)) || 1, sq = Math.sign(d.dot(quer)) || 1;
    const aus = new THREE.Vector3(c.x, yAus, c.z).addScaledVector(lang, sl * (T.breite / 2 - 0.2)).addScaledVector(quer, sq * T.beinAbstand / 2);
    const knick = new THREE.Vector3(p.x, yAus, p.z), unten = new THREE.Vector3(p.x, p.y - TIEF, p.z);
    g.add(band(aus, knick, T.beinBreite, T.beinDicke, quer, zinn), band(knick.clone().setY(yAus + T.beinDicke / 2), unten, T.beinBreite, T.beinDicke, quer, zinn));
    wege[pin] = [{ x: p.x, y: p.y, z: p.z }, { x: knick.x, y: knick.y, z: knick.z }, { x: aus.x, y: aus.y, z: aus.z }];
  }
  g.userData.beinWege = wege;
  g.userData.zustand = gedrueckt ? 'gedrueckt' : 'los';
  return g;
}

export const SCHIEBESCHALTER = { laenge: 8.6, hoehe: 3.6, tiefe: 3.8, sockel: 1.0, ueberLoch: 0.5, hebel: 1.6, hebelHoch: 2.0, weg: 1.6, schlitz: 5.0, beinBreite: 0.5, beinDicke: 0.3 };   // alles Modellmaß

export function schiebeschalter3d(pins, w) {
  const g = new THREE.Group(), P = Object.values(pins).filter(Boolean); if (!P.length) return g;
  const S = SCHIEBESCHALTER, c = mittel(P), y0 = Math.max(...P.map((p) => p.y)) + S.ueberLoch;
  const a = pins.A ?? P[0], b = pins.B ?? P[P.length - 1];
  let u = V(b).sub(V(a)).setY(0); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize();
  const n = new THREE.Vector3(u.z, 0, -u.x), k = rahmen(g, new THREE.Vector3(c.x, y0, c.z), u, n);
  const sockel = kantig(S.laenge - 0.3, S.sockel, S.tiefe - 0.3, 0.2, W.schwarz()); k.add(sockel);
  const kappe = kantig(S.laenge, S.hoehe - S.sockel, S.tiefe, 0.15, W.blech(), 0.08); kappe.position.y = S.sockel; kappe.name = 'Schalter_kappe'; k.add(kappe);
  for (const sx of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.12, S.sockel + 0.4, 1.4), W.blech()); l.position.set(sx * (S.laenge / 2 + 0.03), (S.sockel + 0.4) / 2, 0); k.add(l); }   // Laschen um den Sockel
  const schlitz = new THREE.Mesh(new THREE.BoxGeometry(S.schlitz, 0.04, S.hebel + 0.3), W.dunkel()); schlitz.position.y = S.hoehe + 0.01; k.add(schlitz);
  const an = w.zustand() === 'b' || w.zustand() === 'an', hebel = kantig(S.hebel, S.hebelHoch, S.hebel, 0.12, W.schwarz(), 0.1);
  hebel.position.set((an ? 1 : -1) * S.weg, S.hoehe, 0); hebel.name = 'Schalter_hebel'; k.add(hebel);
  for (let i = -1; i <= 1; i++) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, S.hebel - 0.2), W.dunkel()); r.position.set((an ? 1 : -1) * S.weg + i * 0.45, S.hoehe + S.hebelHoch + 0.01, 0); k.add(r); }   // Griffrillen
  const zinn = W.zinn(), wege = {};
  for (const [pin, p] of Object.entries(pins)) {
    if (!p) continue;
    g.add(band({ x: p.x, y: y0 + 0.2, z: p.z }, { x: p.x, y: p.y - TIEF, z: p.z }, S.beinBreite, S.beinDicke, u, zinn));
    wege[pin] = [{ x: p.x, y: p.y, z: p.z }, { x: p.x, y: y0 + 0.2, z: p.z }];
  }
  g.userData.beinWege = wege;
  g.userData.zustand = an ? 'b' : 'a';
  return g;
}

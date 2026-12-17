// Rechnung für die 3D-Modelle aus bauteile/modelle.json, ohne three.js: läuft im Browser (modelle3d.js) und in Node (Tests).
// Rahmen von Ohmwerk wie die prozeduralen Körper (teile3d.js) und der Fußabdruck (raster.js): Ursprung im Loch von Pin 1 auf der Trägeroberfläche,
// +x in Richtung dx, +z in Richtung dz, y oben, Millimeter. Ein Modell kommt mit einbau: erst um y drehen (0 oder 180°), dann versetzen.
export const RASTER = 2.54;

// Punkt der .glb (mm) → Rahmen von Ohmwerk
export function inRahmen(p, einbau) {
  const g = ((einbau?.drehung_y_grad ?? 0) * Math.PI) / 180, c = Math.cos(g), s = Math.sin(g), v = einbau?.versatz_mm ?? [0, 0, 0];
  // gleiche Drehung wie three.js rotation.y: x' = x·cos + z·sin, z' = −x·sin + z·cos
  return [p[0] * c + p[2] * s + v[0], p[1] + v[1], -p[0] * s + p[2] * c + v[2]];
}

// Hier sind beide Anschlüsse, Flansch und gerade Beine getrennt in der Datei vorhanden.
export const hatSeparateBeine = (modell) => modell?.id === 'led-5mm';

// Passende Fassung für einen Katalogtyp, mit Bedingung auf Werte (Farbringe, Aufdruck). wert(name) → Zahl oder null.
export function fassungFuer(daten, typ, wert = () => null) {
  for (const m of daten?.modelle ?? []) {
    if (m.status === 'ausgeschlossen') continue;
    for (const f of m.fassungen ?? []) {
      if (f.passt_zu_typ !== typ || !f.einbau) continue;
      const b = f.bedingung;
      if (b && Object.entries(b).some(([k, soll]) => typeof soll === 'number' && !gleich(wert(k), soll))) continue;
      return { modell: m, fassung: f };
    }
  }
  return null;
}
const gleich = (ist, soll) => typeof ist === 'number' && Number.isFinite(ist) && Math.abs(ist - soll) <= Math.abs(soll) * 1e-9 + 1e-12;

// Drehung des Rahmens in der Welt aus den Weltpunkten der Pins (wie teile3d.js die Körper aus den Pins baut). pins: { Name: {x, y, z} | null },
// katalogPins: [{ name, dx, dz }]. Ergebnis { ort, winkel } (winkel für rotation.y) oder null, wenn Pin 1 oder ein zweiter Pin fehlt.
export function lageAusPins(katalogPins, pins) {
  const p1 = katalogPins?.[0], a = p1 && pins?.[p1.name]; if (!a) return null;
  const winkelVon = (x, z) => Math.atan2(-z, x);   // Winkel so, dass rotation.y = θ ihn um θ dreht
  for (const kp of katalogPins.slice(1)) {
    const b = pins[kp.name], vx = ((kp.dx ?? 0) - (p1.dx ?? 0)) * RASTER, vz = ((kp.dz ?? 0) - (p1.dz ?? 0)) * RASTER;
    if (!b || (vx === 0 && vz === 0)) continue;
    return { ort: { x: a.x, y: a.y, z: a.z }, winkel: winkelVon(b.x - a.x, b.z - a.z) - winkelVon(vx, vz) };
  }
  return null;
}

// ── Teile neben dem Träger (Katalog „frei“) ─────────────────────────────────────────────────────────────────────
// Sie stecken nicht im Raster, nur ihre Zuleitungen. Eine Fassung mit „frei“ statt „einbau“ stellt das Modell auf den Tisch: Unterkante des
// gemessenen Umrisses (bbox_mm) auf y = Lage.y, Mitte des Umrisses auf Lage x, z, dann um Lage.drehung gedreht. Zuleitungen beginnen an den Ankern
// der .glb (frei.anker: Pin → Knotenname, frei.anker_mm: gemessene Lage). Nur Fassungen mit bestandener Prüfung gegen eine Fundstelle zählen.
export function freiFassungFuer(daten, typ) {
  for (const m of daten?.modelle ?? []) {
    if (m.status !== 'geprüft') continue;
    for (const f of m.fassungen ?? []) if (f.frei?.typ === typ && f.pruefungen?.length && f.pruefungen.every((p) => p.ok) && f.bbox_mm?.min && f.bbox_mm?.max) return { modell: m, fassung: f };
  }
  return null;
}
// Drehung der Fassung (frei.drehung_y_grad, Vielfache von 90°) wie three.js rotation.y: x' = x·cos + z·sin, z' = −x·sin + z·cos
const drehY = (p, grad) => { const g = (grad * Math.PI) / 180, c = Math.round(Math.cos(g)), s = Math.round(Math.sin(g)); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; };
// Umriss im Rahmen der Lage (Ursprung Mitte unten auf dem Tisch): { laenge (x), breite (z), hoehe, versatz } oder null.
// versatz: nach der Drehung der Fassung addieren, damit die Mitte des Umrisses auf x = z = 0 und seine Unterkante auf y = 0 liegt.
export function freiUmriss(fassung) {
  const bb = fassung?.bbox_mm, d = Number(fassung?.frei?.drehung_y_grad ?? 0);
  if (!bb?.min || !bb?.max || !Number.isFinite(d) || d % 90) return null;
  const xs = [], zs = [];
  for (const x of [bb.min[0], bb.max[0]]) for (const z of [bb.min[2], bb.max[2]]) { const q = drehY([x, 0, z], d); xs.push(q[0]); zs.push(q[2]); }
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), h = bb.max[1] - bb.min[1];
  if (!(x1 > x0) || !(z1 > z0) || !(h > 0)) return null;
  return { laenge: x1 - x0, breite: z1 - z0, hoehe: h, versatz: [-(x0 + x1) / 2, -bb.min[1], -(z0 + z1) / 2] };
}
// Anker im Rahmen der Lage (Mitte des Umrisses auf x = z = 0, Tisch y = 0, vor der Drehung der Lage): { Pin: [x, y, z] }. Pins am selben Anker
// (Stecker) liegen nach frei.reihe nebeneinander, im Abstand frei.spreizung_mm längs x der Fassung (Zeichenhilfe, kein Rastermaß).
export function freiAnkerLokal(fassung) {
  const fr = fassung?.frei, u = freiUmriss(fassung); if (!fr?.anker_mm || !u) return null;
  const reihe = Array.isArray(fr.reihe) ? fr.reihe : [], sp = Number(fr.spreizung_mm) || 0, aus = {};
  for (const [pin, p] of Object.entries(fr.anker_mm)) {
    const i = reihe.indexOf(pin), dx = i >= 0 ? (i - (reihe.length - 1) / 2) * sp : 0, q = drehY([p[0] + dx, p[1], p[2]], Number(fr.drehung_y_grad ?? 0));
    aus[pin] = [q[0] + u.versatz[0], q[1] + u.versatz[1], q[2] + u.versatz[2]];
  }
  return aus;
}
// Punkt im Rahmen der Lage → Welt (Lage x, y, z, drehung in Grad wie three.js rotation.y)
export function lageWelt(lage, q) {
  const l = lage ?? {}, w = ((Number(l.drehung) || 0) * Math.PI) / 180, c = Math.cos(w), s = Math.sin(w);
  return { x: (Number(l.x) || 0) + q[0] * c + q[2] * s, y: (Number(l.y) || 0) + q[1], z: (Number(l.z) || 0) - q[0] * s + q[2] * c };
}
// Anfang der Zuleitungen in der Welt für eine Lage { x, y, z, drehung }: { Pin: { x, y, z } }
export function freiAnkerWelt(fassung, lage) {
  const A = freiAnkerLokal(fassung); if (!A) return null;
  return Object.fromEntries(Object.entries(A).map(([pin, q]) => [pin, lageWelt(lage, q)]));
}
// Richtung, in der eine Zuleitung den Körper verlässt, im Rahmen der Lage: frei.richtung[Pin] ('x-', 'x+', 'z-', 'z+', 'oben'; Stiftleisten zeigen
// nach oben), sonst die nächste Seite des Umrisses. → { r: [x, y, z], laenge }: waagrecht bis 2 mm vor den Umriss (mindestens 3 mm), nach oben 6 mm.
// Längen sind Zeichnung, keine Messung.
const RICHTUNGEN = { 'x-': [-1, 0, 0], 'x+': [1, 0, 0], 'z-': [0, 0, -1], 'z+': [0, 0, 1], oben: [0, 1, 0] };
export function freiRichtung(fassung, pin) {
  const u = freiUmriss(fassung), q = freiAnkerLokal(fassung)?.[pin]; if (!u || !q) return null;
  const rest = { 'x-': u.laenge / 2 + q[0], 'x+': u.laenge / 2 - q[0], 'z-': u.breite / 2 + q[2], 'z+': u.breite / 2 - q[2] };
  let art = fassung.frei?.richtung?.[pin];
  if (!RICHTUNGEN[art]) art = Object.entries(rest).reduce((b, x) => (x[1] < b[1] - 1e-9 ? x : b))[0];
  return { art, r: RICHTUNGEN[art], laenge: art === 'oben' ? 6 : Math.max(3, rest[art] + 2) };
}

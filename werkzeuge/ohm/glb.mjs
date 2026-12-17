// Maße einer .glb ohne Laden der Geometrie: JSON-Teil lesen, Bounding Box aus Accessor-min/max der POSITION mit den Knotenmatrizen
// in die Szene rechnen (8 Ecken je Primitive), dazu die Knoten ohne Mesh (Anker) mit ihrer Lage. glTF rechnet in Metern (glTF 2.0, 3.4), das Ergebnis
// kommt in Millimetern. Prüft bauteile/modelle.json gegen die Dateien in den Assets (tests/modelle-daten.test.mjs).
import { closeSync, openSync, readSync } from 'node:fs';

export function glbJson(pfad) {
  const fd = openSync(pfad, 'r');
  try {
    const kopf = Buffer.alloc(20); readSync(fd, kopf, 0, 20, 0);
    if (kopf.readUInt32LE(0) !== 0x46546c67) throw new Error('keine .glb (Kennung glTF fehlt)');
    if (kopf.readUInt32LE(16) !== 0x4e4f534a) throw new Error('erster Block ist kein JSON');
    const n = kopf.readUInt32LE(12), j = Buffer.alloc(n); readSync(fd, j, 0, n, 20);
    return JSON.parse(j.toString('utf8'));
  } finally { closeSync(fd); }
}

const EINS = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mal(a, b) { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; }
function lokal(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
const punkt = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const mm = (v) => Math.round(v * 1e6) / 1e3;   // Meter → mm, auf 0,001 mm

// { min, max, groesse } in mm, anker: { Name: [x, y, z] in mm }, teile: { Name eines Knotens mit Mesh: { min, max, groesse } } (nur sein eigenes Mesh)
export function glbMasse(pfad) {
  const j = glbJson(pfad), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], anker = {}, teile = {};
  const geh = (i, M) => {
    const n = j.nodes[i], W = mal(M, lokal(n));
    if (n.mesh !== undefined) {
      const tmin = [Infinity, Infinity, Infinity], tmax = [-Infinity, -Infinity, -Infinity];
      for (const p of j.meshes[n.mesh].primitives) {
        const a = j.accessors[p.attributes?.POSITION]; if (!a?.min || !a?.max) continue;
        for (let c = 0; c < 8; c++) { const q = punkt(W, [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]]); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], q[k]); max[k] = Math.max(max[k], q[k]); tmin[k] = Math.min(tmin[k], q[k]); tmax[k] = Math.max(tmax[k], q[k]); } }
      }
      if (n.name && tmin[0] <= tmax[0]) teile[n.name] = { min: tmin.map(mm), max: tmax.map(mm), groesse: tmax.map((v, k) => mm(v - tmin[k])) };
    } else if (n.name) anker[n.name] = punkt(W, [0, 0, 0]).map(mm);
    for (const c of n.children ?? []) geh(c, W);
  };
  for (const r of j.scenes?.[j.scene ?? 0]?.nodes ?? []) geh(r, EINS);
  return { min: min.map(mm), max: max.map(mm), groesse: max.map((v, k) => mm(v - min[k])), anker, teile };
}

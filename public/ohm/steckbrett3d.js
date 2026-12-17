// Steckbrett als räumlicher Körper: Trichter, Schächte und Kontaktfedern in jedem Loch, Mittelgraben, getrennte Schienenleisten
// mit Fuge, gefaste Kanten, Klebefolie, Aufdruck. Alle Lochlagen kommen aus raster.js (lochLokal, alleLoecher), nichts wird hier neu gerechnet:
// Darum liegt jeder Trichter genau über dem Loch, das Fangen, Marken und Bauteile benutzen. Für 830, 400 und 170 Kontakte.
//
// Maße in mm, y oben, Ursprung Mitte der Unterseite (wie traegerMasse). Querschnitte nach dem Skript der Modellsammlung
// (steckbrett.py), dort gekennzeichnet: [Foto] = von Fotos am Raster abgelesen; „Modellmaß“ = dort geschätzt
// oder hier gesetzt, nirgends belegt. Das alte Modell der Modellsammlung hat einen anderen Lochplan (docs/MODELLE.md): Es wird nicht geladen.
//
// Leistung: Jede Fläche entsteht als eigenes Netz je Werkstoff, ohne Boolean. Die Oberseite ist ein Gitter, dessen Linien auf den Lochkanten
// liegen (gleiches Verfahren wie steckbrett.py). Fangen geht über einen einfachen unsichtbaren Quader, die feinen Netze fangen nichts.
import * as THREE from 'three';
import { RASTER, REIHEN, STECKBRETTER, alleLoecher, lochLokal, traegerMasse } from './raster.js';

export const STECKBRETT_MASS = {
  trichterOben: 1.78,   // [Foto] Trichter um rund 70 % des Rasters (steckbrett.py TRICHTER_OBEN)
  lochKante: 1.0,       // [Foto] 0,9–1,0 mm (steckbrett.py LOCH_KANTE)
  randWeich: 0.13,      // [Foto] gerundeter Rand des Trichters (RAND_WEICH)
  trichterTiefe: 0.75,  // Modellmaß (TRICHTER_TIEFE, dort geschätzt)
  grabenBreite: 2.3,    // [Foto] Mittelgraben (GRABEN_BREITE)
  grabenTiefe: 3.5,     // Modellmaß (GRABEN_TIEFE, dort geschätzt)
  grabenRand: 1.0,      // Modellmaß: Der Graben endet so weit vor der Stirnseite; offenes Ende nicht geprüft
  fuge: 0.3,            // [Foto] Spalt zwischen Schienenleiste und Feld (FUGE); Lage mitten zwischen Reihe a/j und innerer Schiene wie FUGE_Y
  fugeTiefe: 2.2,       // Modellmaß: sichtbare Tiefe der Fuge
  kante: 0.28,          // Modellmaß: Fase der oberen Kante und Radius der senkrechten Ecken (KANTE_R, dort geschätzt)
  folie: 0.3,           // Modellmaß: Trägerpapier auf Schaumklebeband (FOLIE_DICKE, dort geschätzt)
  folieRand: 0.05,      // [Foto] Folie schaut unten als schmaler Rand heraus (FOLIE_RAND)
  kontaktTiefe: 4.2,    // Modellmaß: Klemmstelle unter der Oberseite, 8,5 − (0,3 + 0,35 + 3,65) aus steckbrett.py (KONTAKT_Z, dort geschätzt)
  federBreite: 0.8,     // Modellmaß: sichtbare Breite einer Blechzunge im Schacht
  druck: { zahl: 1.4, buchstabe: 1.75, streifen: 0.42, zeichen: 2.4, streifenAbstand: 1.6 },   // [Foto] außer streifenAbstand (Modellmaß, passt zu raster.js)
};

// Erscheinungen. Gewählt ist „weiss“ (docs/entwuerfe/1676-steckbrett/LIESMICH.md); die anderen bleiben für den Vergleich.
// Farben von steckbrett.py (dort nach Fotos), Rauheit gleich.
export const STECKBRETT_STILE = {
  elfenbein: { koerper: 0xf1e7cd, rau: 0.36, schacht: 0x26231f, folie: 0xe7dcb4, druck: '#2a2826', rot: '#b0141b', blau: '#0b5cb0' },
  weiss: { koerper: 0xf4f3ef, rau: 0.5, schacht: 0x1e1f22, folie: 0xdedbd2, druck: '#3c3c40', rot: '#d0262c', blau: '#1f63d0' },
  klar: { koerper: 0xc9d6dc, rau: 0.12, schacht: 0x6f7c82, folie: 0xe7dcb4, druck: '#1c2226', rot: '#b0141b', blau: '#0b5cb0', klar: true },
};
let STIL = 'weiss';
export function steckbrettStil(name) { if (STECKBRETT_STILE[name]) STIL = name; return STIL; }   // nur für Entwürfe und Tests

const R4 = (v) => Math.round(v * 1e4) / 1e4;

// ── Netz: Dreiecke mit flacher Normale. Die Reihenfolge der Ecken richtet sich nach einer Richtung, damit jede Fläche nach außen zeigt. ──
class Netz {
  constructor() { this.p = []; this.n = []; }
  tri(a, b, c, h) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n); if (l < 1e-10) return;
    if (n[0] * h[0] + n[1] * h[1] + n[2] * h[2] < 0) { [b, c] = [c, b]; n = n.map((x) => -x); }
    n = n.map((x) => x / l);
    this.p.push(...a, ...b, ...c); this.n.push(...n, ...n, ...n);
  }
  quad(a, b, c, d, h) { this.tri(a, b, c, h); this.tri(a, c, d, h); }
  kasten(x0, x1, y0, y1, z0, z1) {   // Quader mit sechs Flächen
    const P = (x, y, z) => [x, y, z];
    this.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), [0, 1, 0]); this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), [0, -1, 0]);
    this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), [0, 0, -1]); this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), [0, 0, 1]);
    this.quad(P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1), P(x0, y0, z1), [-1, 0, 0]); this.quad(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), [1, 0, 0]);
  }
  get dreiecke() { return this.p.length / 9; }
  geometrie() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  }
}

// Blöcke eines Bretts: Feld (mit Mittelgraben) und, wenn es Schienen gibt, zwei Schienenleisten hinter der Fuge
export function steckbrettBloecke(t) {
  const s = STECKBRETTER[t.art], m = traegerMasse(t), M = STECKBRETT_MASS; if (!s) return [];
  const B = m.breite / 2, T = m.tiefe / 2, loecher = alleLoecher(t), graben = { z0: -M.grabenBreite / 2, z1: M.grabenBreite / 2 };
  if (!s.schiene) return [{ name: 'feld', x0: -B, x1: B, z0: -T, z1: T, loecher, graben }];
  const reiheA = Math.abs(lochLokal(t, 'a1').z), schieneInnen = Math.abs(lochLokal(t, '-a1').z), fuge = (reiheA + schieneInnen) / 2;
  const imFeld = (l) => /^[a-j]/.test(l.name);
  return [
    { name: 'feld', x0: -B, x1: B, z0: -fuge + M.fuge / 2, z1: fuge - M.fuge / 2, loecher: loecher.filter(imFeld), graben },
    { name: 'schiene-a', x0: -B, x1: B, z0: -T, z1: -fuge - M.fuge / 2, loecher: loecher.filter((l) => !imFeld(l) && l.z < 0), graben: null },
    { name: 'schiene-j', x0: -B, x1: B, z0: fuge + M.fuge / 2, z1: T, loecher: loecher.filter((l) => !imFeld(l) && l.z > 0), graben: null },
  ];
}

// Ein Block: Oberseite als Gitter mit Trichtern, Schächte, Federn, Graben, Fase, Wände, Boden. N: { koerper, schacht, boden, feder }
function block(N, b, H) {
  const M = STECKBRETT_MASS, k = M.kante, h = M.trichterOben / 2, F = M.folie;
  const gx0 = b.x0 + k + M.grabenRand, gx1 = b.x1 - k - M.grabenRand;
  const xs = new Set([R4(b.x0 + k), R4(b.x1 - k)]), zs = new Set([R4(b.z0 + k), R4(b.z1 - k)]), loch = new Map();
  for (const l of b.loecher) { xs.add(R4(l.x - h)); xs.add(R4(l.x + h)); zs.add(R4(l.z - h)); zs.add(R4(l.z + h)); loch.set(`${R4(l.x - h)}|${R4(l.z - h)}`, l); }
  if (b.graben) { xs.add(R4(gx0)); xs.add(R4(gx1)); zs.add(R4(b.graben.z0)); zs.add(R4(b.graben.z1)); }
  const X = [...xs].sort((p, q) => p - q), Z = [...zs].sort((p, q) => p - q), nx = X.length - 1, nz = Z.length - 1;
  const art = (i, j) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return 'aussen';
    if (loch.has(`${X[i]}|${Z[j]}`)) return 'loch';
    const cx = (X[i] + X[i + 1]) / 2, cz = (Z[j] + Z[j + 1]) / 2;
    if (b.graben && cz > b.graben.z0 && cz < b.graben.z1 && cx > gx0 && cx < gx1) return 'graben';
    return 'oben';
  };
  const yG = H - M.grabenTiefe, yS = H - M.kontaktTiefe;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = art(i, j), x0 = X[i], x1 = X[i + 1], z0 = Z[j], z1 = Z[j + 1];
    if (a === 'oben') N.koerper.quad([x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1], [0, 1, 0]);
    else if (a === 'graben') {
      N.koerper.quad([x0, yG, z0], [x1, yG, z0], [x1, yG, z1], [x0, yG, z1], [0, 1, 0]);
      if (art(i - 1, j) !== 'graben') N.koerper.quad([x0, yG, z0], [x0, H, z0], [x0, H, z1], [x0, yG, z1], [1, 0, 0]);
      if (art(i + 1, j) !== 'graben') N.koerper.quad([x1, yG, z0], [x1, H, z0], [x1, H, z1], [x1, yG, z1], [-1, 0, 0]);
      if (art(i, j - 1) !== 'graben') N.koerper.quad([x0, yG, z0], [x1, yG, z0], [x1, H, z0], [x0, H, z0], [0, 0, 1]);
      if (art(i, j + 1) !== 'graben') N.koerper.quad([x0, yG, z1], [x1, yG, z1], [x1, H, z1], [x0, H, z1], [0, 0, -1]);
    } else if (a === 'loch') trichter(N, loch.get(`${X[i]}|${Z[j]}`), H, yS);
  }
  // Rand: Fase von der Oberseite (y = H) zur Außenkante (y = H − k), dann senkrechte Wand bis zur Folie. Ecken mit Radius k um die innere Ecke,
  // die Punkte der Fase liegen auf den Gitterlinien der Oberseite, darum bleiben keine Ritzen.
  const ring = [], ecke = (cx, cz, w0, w1) => { for (let s = 0; s <= 4; s++) { const w = w0 + ((w1 - w0) * s) / 4; ring.push({ x: cx, z: cz, nx: Math.cos(w), nz: Math.sin(w) }); } };
  const xa = X[0], xb = X[nx], za = Z[0], zb = Z[nz], P = Math.PI;
  ecke(xa, za, P, 1.5 * P); for (const x of X) ring.push({ x, z: za, nx: 0, nz: -1 });
  ecke(xb, za, 1.5 * P, 2 * P); for (const z of Z) ring.push({ x: xb, z, nx: 1, nz: 0 });
  ecke(xb, zb, 0, 0.5 * P); for (const x of [...X].reverse()) ring.push({ x, z: zb, nx: 0, nz: 1 });
  ecke(xa, zb, 0.5 * P, P); for (const z of [...Z].reverse()) ring.push({ x: xa, z, nx: -1, nz: 0 });
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], hn = [(p.nx + q.nx) / 2, 0, (p.nz + q.nz) / 2];
    const ap = [p.x + p.nx * k, H - k, p.z + p.nz * k], aq = [q.x + q.nx * k, H - k, q.z + q.nz * k];
    N.koerper.quad([p.x, H, p.z], [q.x, H, q.z], aq, ap, [hn[0], 1, hn[2]]);
    N.koerper.quad(ap, aq, [aq[0], F, aq[2]], [ap[0], F, ap[2]], hn);
  }
  N.koerper.quad([b.x0, F, b.z0], [b.x1, F, b.z0], [b.x1, F, b.z1], [b.x0, F, b.z1], [0, -1, 0]);
}

// Trichter mit weichem Rand, Schacht, dunkler Boden, zwei Blechzungen der Klemme. Feld: Klemme läuft entlang z (a–e), Zungen links und rechts (±x);
// Schiene: Klemme läuft entlang x, Zungen vorn und hinten (±z). Wie die Gabeln in steckbrett.py (_klemme_netz).
function trichter(N, l, H, yS) {
  const M = STECKBRETT_MASS, h = M.trichterOben / 2, e = M.lochKante / 2, c = [l.x, 0, l.z];
  const ringe = [[h, H], [h - M.randWeich, H - M.randWeich * 0.42], [e, H - M.trichterTiefe]];
  const ecken = (d, y) => [[c[0] - d, y, c[2] - d], [c[0] + d, y, c[2] - d], [c[0] + d, y, c[2] + d], [c[0] - d, y, c[2] + d]];
  const innen = (a, b) => { const mx = (a[0] + b[0]) / 2 - c[0], mz = (a[2] + b[2]) / 2 - c[2]; return [-mx, 0, -mz]; };
  for (let r = 0; r + 1 < ringe.length; r++) {
    const A = ecken(...ringe[r]), B = ecken(...ringe[r + 1]);
    for (let q = 0; q < 4; q++) { const h2 = innen(A[q], A[(q + 1) % 4]); N.koerper.quad(A[q], A[(q + 1) % 4], B[(q + 1) % 4], B[q], [h2[0], 1, h2[2]]); }
  }
  const S0 = ecken(e, H - M.trichterTiefe), S1 = ecken(e, yS);
  for (let q = 0; q < 4; q++) N.schacht.quad(S0[q], S0[(q + 1) % 4], S1[(q + 1) % 4], S1[q], innen(S0[q], S0[(q + 1) % 4]));
  N.boden.quad(...S1, [0, 1, 0]);
  const feld = /^[a-j]/.test(l.name), w = M.federBreite / 2, oben = H - M.trichterTiefe - 0.15, unten = yS + 0.3;
  for (const s of [-1, 1]) {
    const a0 = s * (e - 0.04), a1 = s * 0.1, P = (quer, laengs, y) => (feld ? [c[0] + quer, y, c[2] + laengs] : [c[0] + laengs, y, c[2] + quer]);
    N.feder.quad(P(a0, -w, oben), P(a0, w, oben), P(a1, w, unten), P(a1, -w, unten), feld ? [-s, 0.6, 0] : [0, 0.6, -s]);
  }
}

// Klemmen als ganze Blechstreifen, nur in der klaren Erscheinung sichtbar (im weißen Körper verdeckt)
function klemmen(N, t, H) {
  const s = STECKBRETTER[t.art], F = STECKBRETT_MASS.folie, y0 = F + 0.35, y1 = H - STECKBRETT_MASS.kontaktTiefe + 0.2;
  for (let c = 1; c <= s.spalten; c++) for (const [r0, r1] of [['a', 'e'], ['f', 'j']]) {
    const p = lochLokal(t, r0 + c), q = lochLokal(t, r1 + c); N.kasten(p.x - 0.88, p.x + 0.88, y0, y1, Math.min(p.z, q.z) - 1.1, Math.max(p.z, q.z) + 1.1);
  }
  for (const pol of ['+a', '-a', '-j', '+j']) {
    const p = lochLokal(t, pol + 1), q = lochLokal(t, pol + s.schiene); if (!p || !q) continue;
    const teile = t.schienen_geteilt ? [[1, Math.floor(s.schiene / 2)], [Math.floor(s.schiene / 2) + 1, s.schiene]] : [[1, s.schiene]];
    for (const [n0, n1] of teile) { const a = lochLokal(t, pol + n0), b = lochLokal(t, pol + n1); N.kasten(a.x - 1.1, b.x + 1.1, y0, y1, p.z - 0.88, p.z + 0.88); }
  }
}

// ── Aufdruck: Zahlen 1, 5, 10 … an beiden Seiten des Felds, Buchstaben a–j an beiden Enden, Schienen mit Streifen und Zeichen ───────────────
const DRUCK = new Map();
export function steckbrettDruck(t, stil = STECKBRETT_STILE[STIL]) {
  const s = STECKBRETTER[t.art], m = traegerMasse(t), M = STECKBRETT_MASS, D = M.druck, PX = 16, schluessel = `${t.art}|${!!t.schienen_geteilt}|${stil.druck}|${stil.rot}`;
  if (DRUCK.has(schluessel)) return DRUCK.get(schluessel);
  const W = Math.round(m.breite * PX), Hh = Math.round(m.tiefe * PX), h = M.trichterOben / 2, k = M.kante;
  const c = document.createElement('canvas'); c.width = W; c.height = Hh; const g = c.getContext('2d');
  const X = (x) => (x + m.breite / 2) * PX, Z = (z) => (z + m.tiefe / 2) * PX;
  const schrift = (mm, fett = 600) => { g.font = `${fett} ${mm * PX * 1.36}px -apple-system, "SF Pro Text", "Helvetica Neue", sans-serif`; };   // Versalhöhe ≈ 0,73 × Schriftgröße
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // Zahlen zwischen Reihe a/j und Fuge bzw. Rand
  const reiheA = Math.abs(lochLokal(t, 'a1').z), grenze = s.schiene ? (reiheA + Math.abs(lochLokal(t, '-a1').z)) / 2 - M.fuge / 2 : m.tiefe / 2 - k;
  const zZahl = (reiheA + h + grenze) / 2, hZahl = Math.min(D.zahl, (grenze - reiheA - h) * 0.85);
  g.fillStyle = stil.druck; schrift(hZahl);
  for (let sp = 1; sp <= s.spalten; sp++) if (sp === 1 || sp % 5 === 0) { const x = lochLokal(t, 'a' + sp).x; g.fillText(String(sp), X(x), Z(-zZahl)); g.fillText(String(sp), X(x), Z(zZahl)); }
  // Buchstaben an beiden Enden der Reihen
  const xEnde = lochLokal(t, 'a' + s.spalten).x + h, rand = m.breite / 2 - k, xB = (xEnde + rand) / 2, hB = Math.min(D.buchstabe, (rand - xEnde) * 0.95);
  schrift(hB, 500);
  for (const r of REIHEN) { const z = lochLokal(t, r + '1').z; g.fillText(r, X(-xB), Z(z)); g.fillText(r, X(xB), Z(z)); }
  if (s.schiene) {
    const xa = lochLokal(t, '+a1').x - 2.0, xe = lochLokal(t, '+a' + s.schiene).x + 2.0, xZ = Math.min(xe + 3.0, (xe - 2.0 + h + rand) / 2), hZ = Math.min(D.zeichen, (rand - (xe - 2.0 + h)) * 0.9);
    const mitte = t.schienen_geteilt ? (lochLokal(t, '+a' + Math.floor(s.schiene / 2)).x + lochLokal(t, '+a' + (Math.floor(s.schiene / 2) + 1)).x) / 2 : null;
    for (const pol of ['+a', '-a', '-j', '+j']) {
      const z = lochLokal(t, pol + 1).z, plus = pol[0] === '+', aussen = Math.sign(z) * (plus ? 1 : -1);   // rot außen neben Plus, blau innen neben Minus
      g.fillStyle = plus ? stil.rot : stil.blau;
      const zs = z + aussen * D.streifenAbstand, sb = D.streifen * PX;
      if (mitte === null) g.fillRect(X(xa), Z(zs) - sb / 2, (xe - xa) * PX, sb);
      else { g.fillRect(X(xa), Z(zs) - sb / 2, (mitte - 1.2 - xa) * PX, sb); g.fillRect(X(mitte + 1.2), Z(zs) - sb / 2, (xe - mitte - 1.2) * PX, sb); }
      for (const sg of [-1, 1]) {   // Plus und Minus als Balken, wie gedruckt
        const x = X(sg * xZ), y = Z(z), b = D.streifen * 1.15 * PX, l = hZ * PX;
        g.fillRect(x - l / 2, y - b / 2, l, b); if (plus) g.fillRect(x - b / 2, y - l / 2, b, l);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  DRUCK.set(schluessel, tex); return tex;
}

// Reine Geometrie (für Tests und Messung): Netze je Werkstoff
export function steckbrettNetze(t) {
  const m = traegerMasse(t), H = m.hoehe, M = STECKBRETT_MASS, N = { koerper: new Netz(), schacht: new Netz(), boden: new Netz(), feder: new Netz(), folie: new Netz(), klemme: new Netz() };
  for (const b of steckbrettBloecke(t)) {
    block(N, b, H);
    const r = M.folieRand; N.folie.kasten(b.x0 + r, b.x1 - r, 0, M.folie, b.z0 + r, b.z1 - r);
  }
  if (STECKBRETT_STILE[STIL].klar) klemmen(N.klemme, t, H);
  return N;
}

// Der Körper für die Szene. Gleiche userData wie vorher (traeger, oben), damit Fangen und Auswahl unverändert bleiben.
export function steckbrettKoerper(t) {
  const m = traegerMasse(t), stil = STECKBRETT_STILE[STIL], N = steckbrettNetze(t), g = new THREE.Group(); g.userData.traeger = t.id;
  const kunststoff = stil.klar ? new THREE.MeshPhysicalMaterial({ color: stil.koerper, roughness: stil.rau, transmission: 0.82, thickness: 4, ior: 1.49, transparent: true, opacity: 0.9 })
    : new THREE.MeshStandardMaterial({ color: stil.koerper, roughness: stil.rau, metalness: 0 });
  const werkstoff = {
    koerper: kunststoff,
    schacht: new THREE.MeshStandardMaterial({ color: stil.schacht, roughness: 0.65 }),
    boden: new THREE.MeshStandardMaterial({ color: stil.klar ? 0x8a9499 : 0x050505, roughness: 0.95 }),
    feder: new THREE.MeshStandardMaterial({ color: 0xe4e2dc, roughness: 0.29, metalness: 1 }),   // Farbe und Rauheit wie steckbrett.py „Steckbrett Klemme“
    folie: new THREE.MeshStandardMaterial({ color: stil.folie, roughness: 0.72 }),
    klemme: new THREE.MeshStandardMaterial({ color: 0x9d9b94, roughness: 0.5, metalness: 1 }),
  };
  for (const [name, netz] of Object.entries(N)) {
    if (!netz.dreiecke) continue;
    const k = new THREE.Mesh(netz.geometrie(), werkstoff[name]); k.name = 'Steckbrett_' + name;
    k.userData.traeger = t.id; k.raycast = () => {};   // Fangen nur über den Quader unten
    g.add(k);
  }
  // Aufdruck als Folie knapp über der Oberseite
  const druck = new THREE.Mesh(new THREE.PlaneGeometry(m.breite, m.tiefe), new THREE.MeshStandardMaterial({ map: steckbrettDruck(t, stil), transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  druck.rotation.x = -Math.PI / 2; druck.position.y = m.hoehe + 0.005; druck.name = 'Steckbrett_druck'; druck.userData.traeger = t.id; druck.raycast = () => {}; druck.renderOrder = 1; g.add(druck);
  // Fangkörper: derselbe Quader wie vorher, unsichtbar
  const fang = new THREE.Mesh(new THREE.BoxGeometry(m.breite, m.hoehe, m.tiefe), new THREE.MeshBasicMaterial({ visible: false }));
  fang.position.y = m.hoehe / 2; fang.name = 'Steckbrett_fang'; fang.userData.traeger = t.id; fang.userData.oben = true; g.add(fang);
  g.userData.steckbrett = { stil: STIL, dreiecke: Object.values(N).reduce((a, n) => a + n.dreiecke, 0) };
  return g;
}

export { RASTER };

// Wege der Steckbrücken. Nutzer: „Du sollst nicht die Drähte bauen, sondern die Mathematik dahinter, damit es nicht
// mehr passiert. Nicht tricksen.“ Bis 16.12.2026 lief jede Brücke als Bogen gerade von Loch zu Loch und kannte die Körper dazwischen nicht.
// Prüfung durch Gemini Carbon (16.12.2026, zehn Befunde mit Gegenbeispielen, tests/wege-pruefung.test.mjs) und Neufassung danach.
//
// Rechnung: Der Draht ist ein Schlauch mit Radius r um eine Mittellinie (leitung.js linieAusPlan): senkrecht aus dem Loch, auf einer Höhe h waagrecht
// einen rechtwinkligen Weg in der Draufsicht entlang, senkrecht ins Ziel. Gesucht werden Weg und Höhe so, dass der Schlauch jeden Körper, jedes Bein und
// jeden Pin um LUFT und jeden anderen Draht um LUFT_DRAHT verfehlt. Nur die Steigen in den Löchern selbst stehen fest: Sie dürfen nichts berühren.
// Ziel in dieser Rangfolge: 1. kürzeste Länge (Weg in der Draufsicht plus beide Steigen, 2 mm je mm Höhe), 2. weniger Knicke, 3. weniger Weg über
// oder unter anderen Drähten. Die Gewichte für 2 und 3 (KOSTEN) sind so klein, dass sie die Länge nicht überstimmen.
// Raster: Knoten im Abstand 1,27 mm (halbes Lochraster) mit dem Ursprung im Startloch. Liegt das Ziel neben diesem Raster (zweites Brett, gedrehtes
// Brett, Platine), kommen seine beiden Achsen als eigene Linien dazu: Der Weg endet genau im Loch.
// Biegungen: Jedes gerade Stück ist mindestens 2·ρmin lang (ρmin = Schlauchradius + belegter Mindestradius innen), sonst faltet sich der Schlauch.
// Suche: Je Höhe (die tiefste und je eine knapp über jedem Hindernis) sucht A* den kürzesten Weg im ganzen Feld. Jede Kante wird dabei genau als Strecke
// gegen Hüllen, Beine, Pins und Drähte geprüft. Die Rundungen in Ecken und Biegungen prüft danach die Nachprüfung an der gezeichneten Linie; trifft eine,
// wird genau diese Ecke (oder diese Richtung am Loch) auf dieser Höhe gesperrt und neu gesucht. Höhen, deren Untergrenze (Länge der Geraden plus Steigen)
// nicht mehr unter dem besten Weg liegt, werden nicht mehr gesucht.
// Reihenfolge: Die Leitungen werden in ihrer Reihenfolge im Aufbau verlegt. Eine neue Leitung ändert die Wege der älteren nicht; die Enden später
// verlegter Leitungen stehen für die früheren schon fest. Das macht das Ergebnis von der Reihenfolge abhängig (docs/BUGS.md, Befund B9).
// Was physisch nicht geht, wird nicht schöngerechnet: Steckt ein Ende unter einem Körper, steigt der Draht durch ihn hindurch (unter: Kennungen), die
// Prüfung meldet es. Findet sich kein freier Weg, läuft die Brücke über allem (kein_weg) und die Prüfung meldet, was sie trifft.
// Reines Modul ohne three.js und ohne Systemaufrufe: läuft im Browser und in Node. Höhen relativ zur Oberfläche des Trägers (y = 0 am Lochmund).
import { linieAusPlan, DRAHT, TIEF } from './leitung.js';

export const RASTER_WEG = 1.27;
// Modellmaße von Ohmwerk für das Verlegen (keine Messung): Abstand des Schlauchs zu Körpern, Beinen und Pins und zu anderen Drähten
export const LUFT = 0.5, LUFT_DRAHT = 0.1;
// Kosten in mm: Länge zählt voll, je mm Höhe 2 mm (beide Steigen). Knick und Kreuzen ordnen nur gleich lange Wege: 0,01 mm je Knick und 0,001 mm je mm
// über oder unter einem anderen Draht bleiben auch bei 20 Knicken und 200 mm zusammen unter einem Rasterschritt (1,27 mm).
export const KOSTEN = { knick: 0.01, hoehe: 2, kreuzen: 0.001 };
const RAND = 15, H_MAX = 120, S = RASTER_WEG, TOL = 1e-9, NACHSUCHE = 12, ZELLE = 3, STUECK = 2;
// GENAU: Sicherheit über dem Maß der Prüfung (kollision.mjs zählt ab 0,01 mm) für die festen Steigen in den Löchern
const GENAU = 0.02;
const DX = [1, -1, 0, 0], DZ = [0, 0, 1, -1];

// ── Geometrie ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Kleinster Abstand zweier Strecken in 3D (wie kollision.mjs streckenAbstand). p, q: { a, b }
function streckenAbstand(p, q) {
  const d1 = [p.b.x - p.a.x, p.b.y - p.a.y, p.b.z - p.a.z], d2 = [q.b.x - q.a.x, q.b.y - q.a.y, q.b.z - q.a.z], r = [p.a.x - q.a.x, p.a.y - q.a.y, p.a.z - q.a.z];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t; const c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
  t = e > 1e-12 ? (b * s + f) / e : 0;
  if (t < 0) { t = 0; s = a > 1e-12 ? Math.min(1, Math.max(0, -c / a)) : 0; } else if (t > 1) { t = 1; s = a > 1e-12 ? Math.min(1, Math.max(0, (b - c) / a)) : 0; }
  const x = [r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t];
  return Math.sqrt(dot(x, x));
}
// Abstand eines Punkts zu einer Strecke in der Draufsicht
function abstandDraufsicht(px, pz, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz;
  const t = l > 1e-12 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / l)) : 0;
  return Math.hypot(px - a.x - dx * t, pz - a.z - dz * t);
}
// Trifft die Strecke p → q (Mittellinie) die Hülle o, aufgeblasen um m in der Draufsicht und in der Höhe? (Rechteck mit eckigen Ecken: sichere Seite,
// wie kollision.mjs dick)
function streckeInHuelle(p, q, o, m) {
  let t0 = 0, t1 = 1; const dy = q.y - p.y, lo = o.y0 - m, hi = o.y1 + m;
  if (Math.abs(dy) < 1e-12) { if (!(p.y > lo && p.y < hi)) return false; }
  else { let ta = (lo - p.y) / dy, tb = (hi - p.y) / dy; if (ta > tb) [ta, tb] = [tb, ta]; t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t1 - t0 <= 1e-12) return false; }
  const ax = p.x + (q.x - p.x) * t0, az = p.z + (q.z - p.z) * t0, bx = p.x + (q.x - p.x) * t1, bz = p.z + (q.z - p.z) * t1;
  if (o.art === 'kreis') return abstandDraufsicht(o.cx, o.cz, { x: ax, z: az }, { x: bx, z: bz }) < o.r + m - TOL;
  // Rechteck im eigenen Rahmen (u längs, v quer), Strecke darin nach Liang–Barsky gegen |u| < HL, |v| < HB
  const ua = (ax - o.cx) * o.ux + (az - o.cz) * o.uz, va = -(ax - o.cx) * o.uz + (az - o.cz) * o.ux;
  const ub = (bx - o.cx) * o.ux + (bz - o.cz) * o.uz, vb = -(bx - o.cx) * o.uz + (bz - o.cz) * o.ux;
  const HL = o.hl + m - TOL, HB = o.hb + m - TOL, du = ub - ua, dv = vb - va;
  let s0 = 0, s1 = 1;
  for (const [pp, qq] of [[-du, ua + HL], [du, HL - ua], [-dv, va + HB], [dv, HB - va]]) {
    if (Math.abs(pp) < 1e-12) { if (qq <= 0) return false; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r >= s1) return false; if (r > s0) s0 = r; } else { if (r <= s0) return false; if (r < s1) s1 = r; }
  }
  return s1 > s0;
}
function huellRand(h) { const e = h.art === 'kreis' ? h.r : Math.hypot(h.hl, h.hb); return { x0: h.cx - e, x1: h.cx + e, z0: h.cz - e, z1: h.cz + e }; }
// Liegt (x, z) in der Hülle h, aufgeblasen um m? (Rechteck: Ecken eckig)
function drin(h, x, z, m) {
  const dx = x - h.cx, dz = z - h.cz;
  if (h.art === 'kreis') return Math.hypot(dx, dz) < h.r + m;
  return Math.abs(dx * h.ux + dz * h.uz) < h.hl + m && Math.abs(-dx * h.uz + dz * h.ux) < h.hb + m;
}

// ── Fach: Hindernisse nach Zellen von 3 mm ─────────────────────────────────────────────────────────────────────────────────────────
// Jedes Hindernis steht in allen Zellen, die seine Box berührt; eine Abfrage sieht alle Zellen ihrer Box. So fehlt kein Nachbar, gleich wie lang ein
// Stück oder wie dick ein Draht ist (Befund B10: das alte Fach sah nur die Nachbarzellen der Mitte).
class Fach {
  constructor() { this.m = new Map(); this.stempel = 0; this.rmax = 0; }
  static k(i, j) { return (i + 32768) * 65536 + (j + 32768); }
  dazu(x0, x1, z0, z1, e) {
    e.st = 0; if (e.r > this.rmax) this.rmax = e.r;
    for (let i = Math.floor(x0 / ZELLE); i <= Math.floor(x1 / ZELLE); i++) for (let j = Math.floor(z0 / ZELLE); j <= Math.floor(z1 / ZELLE); j++) {
      const k = Fach.k(i, j), l = this.m.get(k); if (l) l.push(e); else this.m.set(k, [e]);
    }
  }
  // f(e) für jedes Hindernis in der Box, einmal; true aus f beendet die Abfrage
  nah(x0, x1, z0, z1, f) {
    const st = ++this.stempel;
    for (let i = Math.floor(x0 / ZELLE); i <= Math.floor(x1 / ZELLE); i++) for (let j = Math.floor(z0 / ZELLE); j <= Math.floor(z1 / ZELLE); j++) {
      const l = this.m.get(Fach.k(i, j)); if (!l) continue;
      for (const e of l) { if (e.st === st) continue; e.st = st; if (f(e)) return true; }
    }
    return false;
  }
}
const KOERPER = 0, PFOSTEN = 1, STANGE = 2, DRAHT_STUECK = 3, SPAETER = 4, HOCH = 1e4;
// Strecken einer Punktfolge über der Oberfläche, in Stücke von höchstens STUECK mm geteilt
function stuecke(punkte) {
  const aus = [];
  for (let i = 1; i < punkte.length; i++) {
    const q = punkte[i - 1], p = punkte[i]; if (p.y < 0 && q.y < 0) continue;
    const a0 = q.y < 0 ? { ...q, y: 0 } : q, b0 = p.y < 0 ? { ...p, y: 0 } : p, n = Math.max(1, Math.ceil(Math.hypot(b0.x - a0.x, b0.y - a0.y, b0.z - a0.z) / STUECK));
    for (let k = 0; k < n; k++) {
      const s = k / n, t = (k + 1) / n;
      aus.push({ a: { x: a0.x + (b0.x - a0.x) * s, y: a0.y + (b0.y - a0.y) * s, z: a0.z + (b0.z - a0.z) * s }, b: { x: a0.x + (b0.x - a0.x) * t, y: a0.y + (b0.y - a0.y) * t, z: a0.z + (b0.z - a0.z) * t } });
    }
  }
  return aus;
}
function streckeDazu(fach, e) {
  const r = e.r; e.x0 = Math.min(e.a.x, e.b.x) - r; e.x1 = Math.max(e.a.x, e.b.x) + r; e.z0 = Math.min(e.a.z, e.b.z) - r; e.z1 = Math.max(e.a.z, e.b.z) + r;
  e.y0 = Math.min(e.a.y, e.b.y) - r; e.y1 = Math.max(e.a.y, e.b.y) + r; e.steige = Math.abs(e.a.x - e.b.x) < 1e-9 && Math.abs(e.a.z - e.b.z) < 1e-9;
  fach.dazu(e.x0, e.x1, e.z0, e.z1, e);
}
// Fach aus Körpern, Pins und Beinen (fest) und den Enden aller Leitungen (später verlegte stehen für frühere fest)
function fachAus({ koerper, pfosten, stangen, leitungen }) {
  const fach = new Fach();
  for (const o of koerper) { const r = huellRand(o); fach.dazu(r.x0, r.x1, r.z0, r.z1, { art: KOERPER, o, id: o.id, r: 0, ...r }); }
  const teil = (id) => String(id).slice(0, String(id).indexOf('.'));
  for (const p of pfosten) streckeDazu(fach, { art: PFOSTEN, id: p.id, teil: teil(p.id), r: p.r, a: { x: p.x, y: 0, z: p.z }, b: { x: p.x, y: Number.isFinite(p.y1) ? p.y1 : HOCH, z: p.z } });
  for (const s of stangen) for (const x of stuecke([s.a, s.b])) streckeDazu(fach, { art: STANGE, id: s.id, teil: teil(s.id), r: s.r, ...x });
  leitungen.forEach((v, n) => { for (const e of [v.a, v.b]) streckeDazu(fach, { art: SPAETER, id: v.id, n, r: v.r, a: { x: e.x, y: 0, z: e.z }, b: { x: e.x, y: HOCH, z: e.z } }); });
  return fach;
}
const boxVon = (P) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of P) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.z < z0) z0 = p.z; if (p.z > z1) z1 = p.z; } return { x0, x1, z0, z1 }; };
function drahtDazu(fach, id, n, r, punkte) { for (const x of stuecke(punkte)) streckeDazu(fach, { art: DRAHT_STUECK, id, n, r, ...x }); }

// ── Prüfung einer Strecke ────────────────────────────────────────────────────────────────────────────────────────────────────────
// K: { fach, w, n (Stelle der Leitung, später verlegte sind Pfosten), unter, ohne, ohnePins }; fest: Steige oder Biegung am Loch (nur Berühren zählt).
// → 0 frei, 1 frei, aber über oder unter einem Draht, 2 getroffen (K.treffer: was). Vor jeder genauen Rechnung prüft eine Box (auch in der Höhe), ob das
// Hindernis überhaupt in Reichweite ist.
function pruefe(p, q, K, fest = false) {
  const w = K.w, fach = K.fach, luft = fest ? GENAU : LUFT, luftD = fest ? GENAU : LUFT_DRAHT, rand = w.r + Math.max(LUFT, LUFT_DRAHT) + fach.rmax;
  const px0 = Math.min(p.x, q.x), px1 = Math.max(p.x, q.x), pz0 = Math.min(p.z, q.z), pz1 = Math.max(p.z, q.z), py0 = Math.min(p.y, q.y), py1 = Math.max(p.y, q.y);
  const st = ++fach.stempel, seg = { a: p, b: q };
  let kreuz = 0;
  for (let i = Math.floor((px0 - rand) / ZELLE), i1 = Math.floor((px1 + rand) / ZELLE); i <= i1; i++) for (let j = Math.floor((pz0 - rand) / ZELLE), j1 = Math.floor((pz1 + rand) / ZELLE); j <= j1; j++) {
    const l = fach.m.get(Fach.k(i, j)); if (!l) continue;
    for (let n = 0; n < l.length; n++) {
      const e = l[n]; if (e.st === st) continue; e.st = st;
      if (e.art === KOERPER) {
        if (K.unter.has(e.id) || (K.ohne && K.ohne.has(e.id))) continue;
        const m = w.r + luft;
        if (e.x0 - m >= px1 || e.x1 + m <= px0 || e.z0 - m >= pz1 || e.z1 + m <= pz0 || e.o.y0 - m >= py1 || e.o.y1 + m <= py0) continue;
        if (streckeInHuelle(p, q, e.o, m)) { K.treffer = e; return 2; }
        continue;
      }
      // Strecken: Pins, Beine, Drähte, Enden später verlegter Leitungen (Box e.x0 … e.y1 schon um e.r aufgeblasen)
      let g;
      if (e.art === PFOSTEN || e.art === STANGE) {
        // Pins des eigenen Endes und Beine eines Teils, unter dem ein Ende steckt (der Draht steigt ohnehin durch dieses Teil; die Prüfung meldet es)
        if ((K.ohnePins && K.ohnePins.has(e.id)) || K.unter.has(e.teil)) continue;
        g = w.r + luft;
      } else if (e.art === DRAHT_STUECK) {
        if (e.id === w.id) continue;
        // ein anderer Draht im selben Loch: dessen Steige zählt hier nicht (die Prüfung meldet das Loch)
        if (e.steige && ((Math.abs(e.a.x - w.a.x) < 1e-6 && Math.abs(e.a.z - w.a.z) < 1e-6) || (Math.abs(e.a.x - w.b.x) < 1e-6 && Math.abs(e.a.z - w.b.z) < 1e-6))) continue;
        g = w.r + luftD;
        if (!fest && !kreuz && !(e.x0 - g >= px1 || e.x1 + g <= px0 || e.z0 - g >= pz1 || e.z1 + g <= pz0) && abstandDraufsicht((p.x + q.x) / 2, (p.z + q.z) / 2, e.a, e.b) < e.r + g) kreuz = 1;
      } else {   // SPAETER
        if (!(e.n > K.n) || e.id === w.id) continue;
        if ((Math.abs(e.a.x - w.a.x) < 1e-6 && Math.abs(e.a.z - w.a.z) < 1e-6) || (Math.abs(e.a.x - w.b.x) < 1e-6 && Math.abs(e.a.z - w.b.z) < 1e-6)) continue;
        g = w.r + luftD;
      }
      if (e.x0 - g >= px1 || e.x1 + g <= px0 || e.z0 - g >= pz1 || e.z1 + g <= pz0 || e.y0 - g >= py1 || e.y1 + g <= py0) continue;
      if (streckenAbstand(seg, e) < e.r + g - TOL) { K.treffer = e; return 2; }
    }
  }
  return kreuz;
}

// ── Raster je Leitung ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Feld: Rand um alle Enden und Hüllen
function feldAus(leitungen, koerper) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const dazu = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
  for (const w of leitungen) { dazu(w.a.x, w.a.z); dazu(w.b.x, w.b.z); }
  for (const h of koerper) { const r = huellRand(h); dazu(r.x0, r.z0); dazu(r.x1, r.z1); }
  return { x0: x0 - RAND, x1: x1 + RAND, z0: z0 - RAND, z1: z1 + RAND };
}
// Achse: a + k·S im Feld, dazu b, wenn b neben diesem Raster liegt (sonst rastet b auf den Knoten)
function achse(a, b, lo, hi) {
  const xs = []; for (let k = Math.floor((lo - a) / S); k <= Math.ceil((hi - a) / S); k++) xs.push(a + k * S);
  const f = (b - a) / S;
  if (Math.abs(f - Math.round(f)) > 1e-4) { xs.push(b); xs.sort((u, v) => u - v); }
  return xs;
}
const stelle = (xs, v) => { let best = 0; for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - v) < Math.abs(xs[best] - v)) best = i; return best; };
function gitter(w, F) {
  const X = achse(w.a.x, w.b.x, Math.min(F.x0, w.a.x, w.b.x), Math.max(F.x1, w.a.x, w.b.x)), Z = achse(w.a.z, w.b.z, Math.min(F.z0, w.a.z, w.b.z), Math.max(F.z1, w.a.z, w.b.z));
  const nx = X.length, nz = Z.length, iA = stelle(X, w.a.x), jA = stelle(Z, w.a.z), iB = stelle(X, w.b.x), jB = stelle(Z, w.b.z);
  return { X, Z, nx, nz, n: nx * nz, cA: iA + jA * nx, cB: iB + jB * nx, iB, jB, leer: new Uint8Array(nx * nz * 2) };
}

// ── A* auf einer Höhe ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Zustand: Knoten, Richtung, ganze Rasterschritte seit dem letzten Knick (gedeckelt bei Kmin). Ein Knick und das Ziel verlangen Kmin Schritte: Jedes gerade
// Stück ist dann mindestens Kmin·S ≥ 2·ρmin lang. Schritte neben dem Raster (an den Achsen des Ziels) zählen nicht mit: sichere Seite.
// Puffer für A*: je Lauf eine neue Nummer (nr); ein Eintrag gilt nur mit dieser Nummer, sonst ist er unbekannt (∞). Spart das Füllen je Lauf.
let PUFFER = null;
function puffer(n) {
  if (!PUFFER || PUFFER.g.length < n) PUFFER = { g: new Float64Array(n), von: new Int32Array(n), nr: new Uint32Array(n), lauf: 0 };
  if (++PUFFER.lauf >= 0xffffffff) { PUFFER.nr.fill(0); PUFFER.lauf = 1; }
  return PUFFER;
}
class Heap {
  constructor() { this.k = []; this.v = []; }
  get leer() { return !this.k.length; }
  push(f, s) { const k = this.k, v = this.v; let i = k.length; k.push(f); v.push(s); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= f) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = f; v[i] = s; }
  pop() {
    const k = this.k, v = this.v, top = v[0], topK = k[0], f = k.pop(), s = v.pop(), n = k.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= f) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = f; v[i] = s; }
    this.f = topK; return top;
  }
}
const viertel = (d, e) => ((DX[e] - DX[d] > 0) ? 1 : 0) + ((DZ[e] - DZ[d] > 0) ? 2 : 0);
// → { zellen: Knoten des Wegs, kosten, knicke } oder null. kante: Gedächtnis je Kante auf dieser Höhe (0 offen, 1 frei, 2 frei mit Kreuzen, 3 zu).
// grenze: nur Wege mit Kosten unter dieser Schranke (sonst null); spart die Suche im ganzen Feld, wenn es auf dieser Höhe nichts Besseres gibt.
// Bei gleichen Kosten geht der längere Weg zuerst (Schlüssel f − 10⁻⁶·g): weniger offene Zustände; der gefundene Weg ist höchstens 10⁻⁶·g mm teurer.
function aStern(G, h, K, Kmin, kante, verbote, zaehler, grenze = Infinity) {
  const { X, Z, nx, nz, cA, cB, iB, jB, leer } = G, xB = X[iB], zB = Z[jB], NK = Kmin + 1, P = puffer(G.n * 4 * NK), { g, von, nr } = P, lauf = P.lauf, offen = new Heap();
  const KN = KOSTEN.knick, KR = KOSTEN.kreuzen, EPS_G = 1e-6, ecken = verbote.ecke.size > 0, rand = K.w.r + Math.max(LUFT, LUFT_DRAHT) + K.fach.rmax;
  // Kante c → cc frei? 1 frei, 2 frei über oder unter einem Draht, 3 zu. Kanten ohne jedes Hindernis in Reichweite sind auf jeder Höhe frei (leer).
  // Der erste Schritt aus dem Startloch und der letzte ins Ziel liegen in der Biegung am Loch: Dort zählt nur Berühren (wie die Steige). Diese Kanten
  // nutzt nur der erste oder letzte Schritt (kein Weg läuft durch Start oder Ziel), das Gedächtnis bleibt eindeutig.
  const frei = (c, cc, achse) => {
    const k = (c < cc ? c : cc) * 2 + achse; let v = kante[k]; if (v) return v;
    const i = c % nx, j = (c - i) / nx, ii = cc % nx, jj = (cc - ii) / nx;
    if (!leer[k]) leer[k] = K.fach.nah(Math.min(X[i], X[ii]) - rand, Math.max(X[i], X[ii]) + rand, Math.min(Z[j], Z[jj]) - rand, Math.max(Z[j], Z[jj]) + rand, () => true) ? 2 : 1;
    if (leer[k] === 1) return (kante[k] = 1);
    if (zaehler) zaehler.kanten++;
    const t = pruefe({ x: X[i], y: h, z: Z[j] }, { x: X[ii], y: h, z: Z[jj] }, K, c === cA || cc === cB || c === cB || cc === cA);
    return (kante[k] = t === 2 ? 3 : t + 1);
  };
  const hh = (c, d) => {
    const i = c % nx, j = (c - i) / nx, ax = Math.abs(X[i] - xB), az = Math.abs(Z[j] - zB), di = ax > 1e-9, dj = az > 1e-9;
    return ax + az + (di && dj ? KN : (d >= 0 && ((di && DX[d] === 0) || (dj && DZ[d] === 0)) ? KN : 0));
  };
  const setze = (t, kosten, f, p) => { g[t] = kosten; von[t] = p; nr[t] = lauf; offen.push(f - EPS_G * kosten, t); };
  let ende = -1;
  // Erste Schritte aus dem Startloch
  const i0 = cA % nx, j0 = (cA - i0) / nx;
  for (let d = 0; d < 4; d++) {
    if (verbote.start.has(d)) continue;
    const ii = i0 + DX[d], jj = j0 + DZ[d]; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
    const cc = ii + jj * nx, v = frei(cA, cc, DX[d] ? 0 : 1); if (v === 3) continue;
    const len = Math.abs(X[ii] - X[i0]) + Math.abs(Z[jj] - Z[j0]), voll = len >= S - 1e-6 ? 1 : 0, k = voll < Kmin ? voll : Kmin;
    const t = (cc * 4 + d) * NK + k, kosten = len + (v === 2 ? KR * len : 0);
    if (nr[t] === lauf && kosten >= g[t]) continue;
    if (cc === cB) { if (k >= Kmin && !verbote.ziel.has(d) && kosten < grenze) setze(t, kosten, kosten, -2 - cA); continue; }
    const f = kosten + hh(cc, d); if (f < grenze) setze(t, kosten, f, -2 - cA);
  }
  while (!offen.leer) {
    const s = offen.pop(), schluessel = offen.f, k = s % NK, cd = (s - k) / NK, d = cd & 3, c = cd >> 2, gs = g[s];
    if (schluessel >= grenze) break;   // nichts mehr unter der Schranke
    const f = gs + (c === cB ? 0 : hh(c, d));
    if (schluessel > f - EPS_G * gs + 1e-9) continue;   // veralteter Eintrag
    if (f >= grenze) continue;
    if (c === cB) { ende = s; break; }
    if (zaehler) zaehler.schritte++;
    const i = c % nx, j = (c - i) / nx;
    for (let e = 0; e < 4; e++) {
      if ((e ^ 1) === d) continue;   // nicht umkehren
      const knick = e !== d;
      if (knick && (k < Kmin || (ecken && verbote.ecke.has(c * 4 + viertel(d, e))))) continue;
      const ii = i + DX[e], jj = j + DZ[e]; if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
      const cc = ii + jj * nx; if (cc === cA) continue;
      const v = frei(c, cc, DX[e] ? 0 : 1); if (v === 3) continue;
      const len = Math.abs(X[ii] - X[i]) + Math.abs(Z[jj] - Z[j]), voll = len >= S - 1e-6 ? 1 : 0;
      const kk = knick ? (voll < Kmin ? voll : Kmin) : (k + voll < Kmin ? k + voll : Kmin);
      if (cc === cB && (kk < Kmin || verbote.ziel.has(e))) continue;
      const t = (cc * 4 + e) * NK + kk, kosten = gs + len + (v === 2 ? KR * len : 0) + (knick ? KN : 0);
      if (nr[t] === lauf && kosten >= g[t] - 1e-12) continue;
      const f2 = kosten + (cc === cB ? 0 : hh(cc, e)); if (f2 >= grenze) continue;
      setze(t, kosten, f2, s);
    }
  }
  if (ende < 0) return null;
  const zellen = []; let s = ende, knicke = 0;
  while (s >= 0) {
    const k = s % NK, cd = (s - k) / NK; zellen.push(cd >> 2);
    const p = von[s]; if (p >= 0) { const pk = p % NK, pd = ((p - pk) / NK) & 3; if (pd !== (cd & 3)) knicke++; }
    if (p <= -2) { zellen.push(-2 - p); break; }
    s = p;
  }
  zellen.reverse();
  return { zellen, kosten: g[ende], knicke };
}
// Weg in der Draufsicht: Startloch, Knicke, Zielloch (genau die Lochmitten, auch neben dem Raster)
function planAus(w, G, weg) {
  const P = weg.zellen.map((c) => { const i = c % G.nx; return { x: G.X[i], z: G.Z[(c - i) / G.nx] }; });
  const plan = [{ x: w.a.x, z: w.a.z }];
  for (let k = 1; k + 1 < P.length; k++) {
    const a = P[k - 1], b = P[k], c = P[k + 1], gerade = Math.abs((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)) < 1e-9;
    if (!gerade) plan.push(b);
  }
  plan.push({ x: w.b.x, z: w.b.z });
  return plan;
}

// ── Höhen und Nachprüfung ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Höhen, an denen ein Hindernis endet: die tiefste und je eine knapp über jedem Körper, Pin, Bein und Draht (auch mit der Biegung ρ am Loch).
// Je Höhe der kleinste Umweg in der Draufsicht, mit dem ein Weg überhaupt in die Nähe ihres Hindernisses kommt (umweg: 2 × Abstand der aufgeblasenen
// Box vom Rechteck zwischen Start und Ziel). Ist schon ein Weg bekannt, der billiger ist als Gerade + umweg + 2·h, ändert diese Höhe nichts, was einen
// billigeren Weg betrifft: Sie wird übersprungen. → [{ h, umweg }] aufsteigend
function hoehen(w, E, verlegt, hmin) {
  const m = w.r + LUFT, aus = new Map([[hmin, 0]]);
  const x0 = Math.min(w.a.x, w.b.x), x1 = Math.max(w.a.x, w.b.x), z0 = Math.min(w.a.z, w.b.z), z1 = Math.max(w.a.z, w.b.z);
  const umweg = (b, g) => 2 * (Math.max(0, b.x0 - g - x1, x0 - (b.x1 + g)) + Math.max(0, b.z0 - g - z1, z0 - (b.z1 + g)));
  const dazu = (h, u) => { const x = Math.ceil(h * 1000 - 1e-6) / 1000; if (x > hmin && x <= H_MAX && !(aus.get(x) <= u)) aus.set(x, u); };
  const zwei = (h, u) => { dazu(h, u); dazu(h + w.rho, u); };
  for (const o of E.koerper) zwei(o.y1 + m, umweg(huellRand(o), m));
  for (const p of E.pfosten) if (Number.isFinite(p.y1)) zwei(p.y1 + p.r + m, umweg({ x0: p.x, x1: p.x, z0: p.z, z1: p.z }, p.r + m));
  for (const s of E.stangen) zwei(Math.max(s.a.y, s.b.y) + s.r + m + 1e-3, umweg({ x0: Math.min(s.a.x, s.b.x), x1: Math.max(s.a.x, s.b.x), z0: Math.min(s.a.z, s.b.z), z1: Math.max(s.a.z, s.b.z) }, s.r + m));
  for (const v of verlegt) { const g = w.r + v.r + LUFT_DRAHT; zwei(v.hoehe + g + 1e-3, umweg(v.box, g)); }
  return [...aus].map(([h, u]) => ({ h, umweg: u })).sort((a, b) => a.h - b.h);
}
// Steige im Loch: von der Oberfläche bis h (sichere Seite für jede Biegung darüber). Feste Lage: nur Berühren zählt (GENAU).
const steigeFrei = (e, h, K) => pruefe({ x: e.x, y: 0, z: e.z }, { x: e.x, y: h, z: e.z }, K, true) !== 2;
// Gezeichnete Linie genau prüfen. → { linie, treffer: null (frei) oder { wo: 'start' | 'ziel' | 'ecke', index } für die Sperre }
// Steige und Biegung an einem Loch (unter der Höhe h, höchstens ρ vom Loch) liegen mit dem Loch fest: Dort zählt nur Berühren (GENAU), sonst LUFT.
function nachpruefen(w, plan, h, K, o) {
  const linie = linieAusPlan(w.a, w.b, plan, h, o), P = linie.punkte, y = linie.y;
  const nahe = (x, z) => { let best = 0, bd = Infinity; plan.forEach((p, i) => { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = i; } }); return best; };
  const amLoch = (p, q) => (p.y < y - 1e-9 || q.y < y - 1e-9) && [w.a, w.b].some((e) => Math.hypot(p.x - e.x, p.z - e.z) <= w.rho + 1e-6 && Math.hypot(q.x - e.x, q.z - e.z) <= w.rho + 1e-6);
  for (let i = 1; i < P.length; i++) {
    let p = P[i - 1], q = P[i]; if (p.y < 0 && q.y < 0) continue;
    if (p.y < 0) p = { ...p, y: 0 }; if (q.y < 0) q = { ...q, y: 0 };
    if (pruefe(p, q, K, amLoch(p, q)) !== 2) continue;
    const k = nahe((p.x + q.x) / 2, (p.z + q.z) / 2);
    return { linie, treffer: k === 0 ? { wo: 'start' } : k === plan.length - 1 ? { wo: 'ziel' } : { wo: 'ecke', index: k } };
  }
  return { linie, treffer: null };
}
const richtung = (a, b) => (Math.abs(b.x - a.x) > Math.abs(b.z - a.z) ? (b.x > a.x ? 0 : 1) : (b.z > a.z ? 2 : 3));

// Einen Draht auf einer Höhe verlegen: A* und Nachprüfung, bei Treffern Sperre genau dort und neu. → { plan, kosten, knicke, linie } oder null
// → { plan, kosten, knicke, linie } oder null; { steige: true }, wenn schon eine Steige im Loch nicht frei ist; { leer: true }, wenn es ohne Schranke
// und ohne Sperren aus der Nachprüfung keinen Weg gibt (nur dann gilt der Schluss von oben nach unten)
function aufHoehe(w, h, G, K, Kmin, o, zaehler, grenze = Infinity) {
  if (!steigeFrei(w.a, h, K) || !steigeFrei(w.b, h, K)) return { steige: true };
  const kante = new Uint8Array(G.n * 2), verbote = { start: new Set(), ziel: new Set(), ecke: new Set() };
  for (let n = 0; n <= NACHSUCHE; n++) {
    if (zaehler) zaehler.suchen = (zaehler.suchen ?? 0) + 1;
    const weg = aStern(G, h, K, Kmin, kante, verbote, zaehler, grenze); if (!weg) return n === 0 && grenze === Infinity ? { leer: true } : null;
    const plan = planAus(w, G, weg), { linie, treffer } = nachpruefen(w, plan, h, K, o);
    if (zaehler) zaehler.nachpruefungen++;
    if (!treffer) return { plan, kosten: weg.kosten, knicke: weg.knicke, linie };
    if (treffer.wo === 'start') verbote.start.add(richtung(plan[0], plan[1]));
    else if (treffer.wo === 'ziel') verbote.ziel.add(richtung(plan[plan.length - 2], plan[plan.length - 1]));
    else {
      const k = treffer.index, c = stelle(G.X, plan[k].x) + stelle(G.Z, plan[k].z) * G.nx;
      verbote.ecke.add(c * 4 + viertel(richtung(plan[k - 1], plan[k]), richtung(plan[k], plan[k + 1])));
    }
  }
  return null;
}
// Liegt ein fester Weg auf Höhe h frei? (für die feste Länge)
function planFrei(w, plan, h, K, o) {
  if (!steigeFrei(w.a, h, K) || !steigeFrei(w.b, h, K)) return null;
  for (let i = 1; i < plan.length; i++) if (pruefe({ ...plan[i - 1], y: h }, { ...plan[i], y: h }, K) === 2) return null;
  const x = nachpruefen(w, plan, h, K, o); return x.treffer ? null : x.linie;
}

// ── Einen Draht verlegen ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// w: { id, a, b, r, rho, rhoMin?, tief, hoeheFest, laengeFest, ohne?, ohnePins? }; E: { koerper, pfosten, stangen }; verlegt: [{ id, r, hoehe }];
// fach: Hindernisse samt verlegter Drähte; n: Stelle in der Reihenfolge (spätere Enden sind fest)
function verlegen(w, E, verlegt, fach, F, n, zaehler) {
  const hmin0 = DRAHT.blank_mm + w.rho, m = w.r + LUFT, o = { tief: w.tief ?? TIEF, rho: w.rho };
  // Körper über einem Ende: Der Draht muss aus ihm heraus, also über ihn. Unter heißt: Das Loch liegt in der um den Schlauchradius aufgeblasenen Hülle
  // (wie kollision.mjs rohrTeil), und der Körper beginnt so tief, dass der Draht nicht darunter herausfahren kann.
  const unter = new Set(); let hmin = hmin0;
  for (const o2 of E.koerper) for (const e of [w.a, w.b]) if (!w.ohne?.has(o2.id) && drin(o2, e.x, e.z, w.r + GENAU) && o2.y0 < hmin0 + m) { unter.add(o2.id); hmin = Math.max(hmin, o2.y1 + m); }
  const K = { fach, w, n, unter, ohne: w.ohne, ohnePins: w.ohnePins };
  // Kleinster Radius jeder Biegung: Schlauchradius plus belegter Mindestradius innen; jedes gerade Stück mindestens doppelt so lang
  const rhoMin = Math.max(w.rhoMin ?? w.r, w.r), Kmin = Math.max(1, Math.ceil((2 * rhoMin) / S - 1e-9));
  const G = gitter(w, F), stufen = w.hoeheFest ? [{ h: Math.max(w.hoeheFest, 0), umweg: 0 }] : hoehen(w, E, verlegt, hmin);
  const gerade = Math.abs(w.a.x - w.b.x) + Math.abs(w.a.z - w.b.z);
  const kandidaten = [];
  let best = null;
  const nimm = (h, x) => { const gesamt = x.kosten + KOSTEN.hoehe * h, k = { ...x, h, gesamt }; kandidaten.push(k); if (!best || gesamt < best.gesamt - 1e-9) best = k; };
  // Zuerst die oberste Höhe: Dort liegt alles Endliche darunter, nur die Steigen und die Enden später verlegter Leitungen (bis ganz oben) bleiben.
  // Gibt es dort keinen Weg, obwohl beide Steigen frei sind, gibt es auf keiner Höhe einen: Jede Kante, die oben gesperrt ist, ist es auch weiter unten.
  // Sonst ist dieser Weg die Schranke für alle tieferen Höhen: Dort sucht A* nur Wege, die billiger sind.
  const oben = stufen[stufen.length - 1].h, ohneSchranke = !!w.laengeFest && !w.hoeheFest;
  let ende = false;
  if (stufen.length > 1 && !ohneSchranke) {
    const x = aufHoehe(w, oben, G, K, Kmin, o, zaehler);
    if (x?.leer) ende = true; else if (x && !x.steige) nimm(oben, x);
  }
  for (const { h, umweg } of stufen) {
    if (ende || (h === oben && stufen.length > 1 && !ohneSchranke)) continue;
    // Untergrenze: Gerade in der Draufsicht plus beide Steigen. Mit fester Länge zählt jede Höhe (die Länge bestimmt die Höhe).
    if (best && !ohneSchranke && gerade + KOSTEN.hoehe * h >= best.gesamt - 1e-9) break;
    if (best && !ohneSchranke && gerade + umweg + KOSTEN.hoehe * h >= best.gesamt - 1e-9) continue;   // Hindernis dieser Höhe liegt zu weit weg
    const x = aufHoehe(w, h, G, K, Kmin, o, zaehler, best && !ohneSchranke ? best.gesamt - KOSTEN.hoehe * h - 1e-9 : Infinity);
    if (x && !x.steige && !x.leer) nimm(h, x);
  }
  kandidaten.sort((a, b) => a.h - b.h);
  const aus = { id: w.id, unter: [...unter] };
  let linie = null;
  if (best && w.laengeFest && !w.hoeheFest) {
    // Feste Länge: Die Länge wächst mit der Höhe um 2 mm je mm (beide Steigen). Je Höhe der kürzeste Weg, angehoben bis die Länge passt; genommen wird der
    // erste (tiefste), der auf seiner neuen Höhe frei liegt. Sonst bleibt der kürzeste freie Weg, und die Prüfung meldet, dass die Länge nicht passt.
    for (const k of kandidaten) {
      const hNeu = k.h + (w.laengeFest - k.linie.laenge) / 2; if (hNeu < k.h - 1e-6 || hNeu > H_MAX) continue;
      const l = Math.abs(hNeu - k.h) < 1e-6 ? k.linie : planFrei(w, k.plan, hNeu, K, o);
      if (l) { aus.plan = k.plan; aus.hoehe = hNeu; linie = l; break; }
    }
    if (!linie) { aus.plan = best.plan; aus.hoehe = best.h; aus[w.laengeFest < best.linie.laenge ? 'laenge_zu_kurz' : 'laenge_zu_lang'] = true; }
  } else if (best) { aus.plan = best.plan; aus.hoehe = best.h; linie = best.linie; }
  else {
    // Kein freier Weg: über allem, was im Feld steht, rechtwinklig, und die Prüfung meldet, was im Weg ist
    let top = hmin;
    for (const o2 of E.koerper) top = Math.max(top, o2.y1 + m);
    for (const p of E.pfosten) if (Number.isFinite(p.y1)) top = Math.max(top, p.y1 + p.r + m);
    for (const s of E.stangen) top = Math.max(top, s.a.y + s.r + m, s.b.y + s.r + m);
    for (const v of verlegt) top = Math.max(top, v.hoehe + w.r + v.r + LUFT_DRAHT);
    aus.plan = [{ x: w.a.x, z: w.a.z }, { x: w.b.x, z: w.a.z }, { x: w.b.x, z: w.b.z }]; aus.hoehe = w.hoeheFest ?? Math.min(top, H_MAX); aus.kein_weg = true;
    if (w.laengeFest && !w.hoeheFest) { const L = linieAusPlan(w.a, w.b, aus.plan, aus.hoehe, o).laenge; if (w.laengeFest < L - 1e-6) aus.laenge_zu_kurz = true; }
  }
  aus.hoehe = Math.round(aus.hoehe * 1000) / 1000;
  if (!linie || Math.abs(linie.y - aus.hoehe) > 1e-9) linie = linieAusPlan(w.a, w.b, aus.plan, aus.hoehe, o);
  return { ...aus, punkte: linie.punkte, laenge_mm: Math.round(linie.laenge * 10) / 10, rho_min: linie.rho_min };
}

// Alle Wege eines Aufbaus. eingabe: { leitungen: [{ id, a, b, r, rho, rhoMin?, tief?, hoeheFest?, laengeFest?, ohne?, ohnePins? }] in ihrer Reihenfolge,
// koerper: [Hüllen { id, art, cx, cz, r | ux, uz, hl, hb, y0, y1 }], pfosten: [{ id, x, z, r, y1 }], stangen: [Beine { id, a, b, r }] }.
// zaehler (wahlweise): { kanten, schritte, nachpruefungen } zählt die Arbeit (Prüfung der Rechenzeit ohne Uhr).
// → Map Kennung → { plan, hoehe, punkte, laenge_mm, rho_min, unter, kein_weg?, laenge_zu_kurz?, laenge_zu_lang? }
export function wegeRechnen({ leitungen = [], koerper = [], pfosten = [], stangen = [] } = {}, { zaehler = null } = {}) {
  const aus = new Map(); if (!leitungen.length) return aus;
  const E = { koerper, pfosten, stangen }, F = feldAus(leitungen, koerper), fach = fachAus({ ...E, leitungen }), verlegt = [];
  leitungen.forEach((w, n) => {
    const t0 = zaehler?.je ? performance.now() : 0, s0 = zaehler?.schritte ?? 0, a0 = zaehler?.suchen ?? 0;
    const x = verlegen(w, nurFuer(w, E), verlegt, fach, F, n, zaehler);
    if (zaehler?.je) zaehler.je.push({ id: w.id, ms: performance.now() - t0, schritte: zaehler.schritte - s0, suchen: zaehler.suchen - a0, kein_weg: !!x.kein_weg, hoehe: x.hoehe });
    aus.set(w.id, x);
    // Eine Brücke ohne freien Weg ist kein Hindernis für spätere: Ihr Ersatzweg über allem ist ein Platzhalter, die Prüfung meldet sie samt dem, was sie trifft
    if (!x.kein_weg) { verlegt.push({ id: w.id, r: w.r, hoehe: x.hoehe, box: boxVon(x.punkte) }); drahtDazu(fach, w.id, n, w.r, x.punkte); }
  });
  return aus;
}
// Einen Draht neu verlegen, die anderen bleiben, wie sie sind (für Vorschläge). andere: Map aus wegeRechnen (ohne diesen Draht oder mit ihm).
export function wegEinzeln(w, { koerper = [], pfosten = [], stangen = [], andere = new Map(), radien = new Map() } = {}, { zaehler = null } = {}) {
  const E = nurFuer(w, { koerper, pfosten, stangen }), fach = fachAus({ ...E, leitungen: [] }), verlegt = [];
  const ext = [w];
  for (const [id, x] of andere) {
    if (id === w.id) continue;
    const r = radien.get(id) ?? w.r; verlegt.push({ id, r, hoehe: x.hoehe, box: boxVon(x.punkte) }); drahtDazu(fach, id, -1, r, x.punkte);
    if (x.a && x.b) ext.push({ a: x.a, b: x.b });
  }
  return verlegen(w, E, verlegt, fach, feldAus(ext, koerper), 0, zaehler);
}
// Eine Brücke am Pin eines Teils (Ende „D1.A“ statt eines Lochs) läuft dort aus dem Teil heraus: dessen Körper und das Bein dieses Pins zählen für
// sie nicht, die anderen Beine schon (wie die Prüfung in kollision.mjs rohrTeil)
function nurFuer(w, E) {
  if (!w.ohne?.size && !w.ohnePins?.size) return E;
  const pin = (p) => !w.ohnePins?.has(p.id);
  return { koerper: w.ohne?.size ? E.koerper.filter((o) => !w.ohne.has(o.id)) : E.koerper, pfosten: E.pfosten.filter(pin), stangen: E.stangen.filter(pin) };
}

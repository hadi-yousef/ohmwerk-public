// Kollisionen im Aufbau (Ohmwerk): Körper, die sich durchdringen, und Löcher mit zwei Steckern. Dazu ein Vorschlag, der Teile in andere freie
// Löcher desselben Streifens setzt, damit sich nichts mehr durchdringt und die Netze gleich bleiben. Reines Modul ohne Systemaufrufe.
//
// Körper sind vereinfachte Hüllen in der Draufsicht (Kreis für stehende Zylinder, Rechteck für liegende und kastenförmige Teile) mit Höhe.
// Maße nur mit Beleg: Katalog-Eintrag „koerper“ mit Fundstelle (bauteile/katalog.json) oder Werte am Bauteil (durchmesser_mm, hoehe_mm,
// laenge_mm, breite_mm) mit Quelle gemessen, aufdruck oder datenblatt mit Fundstelle. Fehlt ein Maß, wird keine Kollision behauptet, das Teil
// steht unter „offen“. Der Abstand der Körper über dem Träger ist nicht belegt: Gerade LEDs nutzen die Flanschhöhe der Werkbank, andere Körper ohne Biegung stehen auf dem Träger (von 0 bis
// zu ihrer Höhe; sichere Seite: eher eine Kollision zu viel als eine übersehene). Ein Teil mit gebogenen Beinen (Feld „biegung“, public/ohm/beine.js)
// steht dort, wo der Nutzer es hingesetzt hat: Körper um den Versatz verschoben, von hoehe_mm bis hoehe_mm + Körperhöhe. Seine Beine sind Knickzüge;
// ein Bein, das durch einen fremden Körper läuft, ist eine Kollision (Art „bein“). Zwischen gebogenen Beinen zählt bei belegtem Vierkant
// der größte Umkreis des Drahts, auch zwischen den beiden Pins desselben Teils. Sonst prüfen wir die Mittellinien.
//
// Steckbrücken: Weg und Höhe jeder Brücke sucht public/ohm/wege.js aus dem ganzen Aufbau (Körper, Pins, ältere Brücken), die Form
// rechnet public/ohm/leitung.js, genau wie im 3D-Körper. Geprüft wird der Schlauch mit dem Außendurchmesser der Leitung (gemessen oder Modellmaß
// 1,24 mm): Brücke durch Körper (auch ein Ende unter einem Körper), Brücke an Beinen (gebogene und gerade LED-Beine, Beine liegender Teile wie in
// teile3d.js axial), Brücke an Brücke. Art „leitung“. Eine isolierte Brücke an einem blanken Bein ist kein Kurzschluss, solange die Isolierung heil
// ist, aber mechanisch im Weg. Lösungsvorschläge: leitungenAufloesen (ein Ende im selben Streifen umstecken, gewählte Höhe freigeben); sie verstecken
// nichts, die Kollision bleibt bis zur Übernahme gemeldet. Mechanik (Halt, Biegeradius, abgewickelte Länge): mechanikPruefen.
// Module mit geprüftem 3D-Modell (bauteile/modelle.json, Fassung mit einbau und gemessenem Umriss) bekommen ihre Hülle aus dem Umriss der .glb, wenn
// der Katalog keine Körpermaße hat. Bis 16.12.2026 hatten ESP32 und TFT keine Hülle: Die Prüfung meldete „0 Kollisionen“, obwohl Brücken durch
// ihre Platinen liefen und Enden in Löchern unter dem Display steckten.
import { hatUnterseite, lochWelt, streifen, streifenLoecher, traegerMasse } from '../public/ohm/raster.js';
import { beinWege, biegeHoehe, LED_GERADE, biegungLesen, biegungPruefen as beineReichen, biegungWelt, beineVon, versatzWelt, axialBeinWege, drahtDicke, laengeUeber, mittenRadius, beinLaengen, innenRadius } from '../public/ohm/beine.js';
import { leitungsMasse, linieAusPlan, hoeheMin, TIEF } from '../public/ohm/leitung.js';
import { wegeRechnen, wegEinzeln, LUFT } from '../public/ohm/wege.js';
import { fassungFuer, freiFassungFuer, freiUmriss, freiAnkerWelt, inRahmen, lageAusPins } from '../public/ohm/modellmass.js';
import { traegerMechanik, steckerPruefen, kraftLesen } from '../public/ohm/mechanik.js';

const EPS = 0.01;   // mm: kleiner gilt als Berührung, nicht als Durchdringung
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

// ── Hüllen ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const belegterWert = (w) => w && Number.isFinite(w.wert) && w.wert > 0 && (['gemessen', 'aufdruck'].includes(w.quelle) || (w.quelle === 'datenblatt' && w.fundstelle) || (w.quelle === 'katalog' && w.fundstelle));

// Körpermaße eines Bauteils: { form, durchmesser?, laenge?, breite?, hoehe?, fundstelle } oder { offen: Grund }
export function koerperMasse(teil, eintrag, beleg = null) {
  const w = teil.werte ?? {};
  if (belegterWert(w.durchmesser_mm) && belegterWert(w.hoehe_mm)) return { form: 'zylinder', durchmesser: w.durchmesser_mm.wert, hoehe: w.hoehe_mm.wert, fundstelle: `Werte am Bauteil (${w.durchmesser_mm.quelle})` };
  if (belegterWert(w.laenge_mm) && belegterWert(w.breite_mm) && belegterWert(w.hoehe_mm)) return { form: 'quader', laenge: w.laenge_mm.wert, breite: w.breite_mm.wert, hoehe: w.hoehe_mm.wert, fundstelle: `Werte am Bauteil (${w.laenge_mm.quelle})` };
  const k = eintrag?.koerper;
  if (k && k.fundstelle) {
    if (k.form === 'zylinder' && k.durchmesser > 0 && k.hoehe > 0) return { ...k };
    if (k.form === 'axial' && k.laenge > 0 && k.durchmesser > 0) return { ...k, hoehe: k.durchmesser };
    if (k.form === 'quader' && k.laenge > 0 && k.breite > 0 && k.hoehe > 0) return { ...k };
  }
  // geprüfter Modellbeleg (werkzeuge/ohm/modellbelege.mjs): Maße mit Herkunft, erfasst im normalen Ablauf
  const m = beleg?.status === 'geprueft' ? beleg.koerper : null;
  if (m) {
    const f = `Modellbeleg: ${beleg.herkunft?.art === 'gemessen' ? `gemessen (${beleg.herkunft.geraet}, ${beleg.herkunft.datum})` : beleg.herkunft?.fundstelle}`;
    if (m.form === 'zylinder' && m.durchmesser > 0 && m.hoehe > 0) return { form: 'zylinder', durchmesser: m.durchmesser, hoehe: m.hoehe, fundstelle: f };
    if (m.form === 'axial' && m.laenge > 0 && m.durchmesser > 0) return { form: 'axial', laenge: m.laenge, durchmesser: m.durchmesser, hoehe: m.durchmesser, fundstelle: f };
    if (m.form === 'quader' && m.laenge > 0 && m.breite > 0 && m.hoehe > 0) return { form: 'quader', laenge: m.laenge, breite: m.breite, hoehe: m.hoehe, fundstelle: f };
  }
  if (!eintrag) return { offen: `Bauteil-Typ „${teil.typ}“ nicht im Katalog` };
  return { offen: 'Körpermaße ohne Fundstelle (Katalog „koerper“, Werte durchmesser_mm/hoehe_mm am Bauteil mit Quelle oder Modellbeleg eintragen)' };
}

// Hülle aus einem geprüften 3D-Modell (bauteile/modelle.json, katalog.modelle): Umriss der .glb (gemessen) im Rahmen von Ohmwerk (einbau: Ursprung im
// Loch von Pin 1, Trägeroberfläche y = 0), für Teile ohne Körpermaße im Katalog. Rechteck in der Draufsicht über den ganzen Umriss, von der
// Oberfläche bis zur Oberkante (sichere Seite: Stiftleisten und Platine füllen den Raum darunter bei Modulen ohnehin weitgehend).
// → { form: 'modell', rahmen: { x0, x1, z0, z1, y1 }, laenge, breite, hoehe, pins, fundstelle } oder null
export function modellMasse(teil, eintrag, modelle) {
  const f = modelle && eintrag ? fassungFuer(modelle, teil.typ) : null; if (!f) return null;
  const m = f.modell, fs = f.fassung, bb = fs.bbox_mm ?? m.bbox_mm;
  if (m.status !== 'geprüft' || !bb?.min || !bb?.max || !fs.einbau) return null;
  const ecken = [];
  for (const x of [bb.min[0], bb.max[0]]) for (const y of [bb.min[1], bb.max[1]]) for (const z of [bb.min[2], bb.max[2]]) ecken.push(inRahmen([x, y, z], fs.einbau));
  const xs = ecken.map((q) => q[0]), ys = ecken.map((q) => q[1]), zs = ecken.map((q) => q[2]);
  const r = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y1: Math.max(...ys) };
  if (!(r.y1 > 0) || !(r.x1 > r.x0) || !(r.z1 > r.z0)) return null;
  return { form: 'modell', rahmen: r, laenge: r.x1 - r.x0, breite: r.z1 - r.z0, hoehe: r.y1, pins: eintrag.pins,
    fundstelle: `Umriss des geprüften 3D-Modells „${m.name ?? m.id}“ (${fs.glb ?? m.glb}, gemessen; bauteile/modelle.json)` };
}

// Weltpunkte der Pins, die in einem Loch stecken: { Pin: { x, z, loch } }
function pinPunkte(aufbau, pins) {
  const aus = {};
  for (const [name, ref] of Object.entries(pins ?? {})) {
    if (typeof ref !== 'string' || !ref.includes(':')) continue;
    const i = ref.indexOf(':'), t = (aufbau.traeger ?? []).find((q) => q.id === ref.slice(0, i)), p = t && lochWelt(t, ref.slice(i + 1));
    if (p) aus[name] = { x: p.x, z: p.z, loch: ref };
  }
  return aus;
}

// Hülle in der Draufsicht: { art: 'kreis', cx, cz, r, hoehe } oder { art: 'rechteck', cx, cz, ux, uz, hl, hb, hoehe } (u = Längsrichtung, hl/hb halbe Maße)
// y0, y1: Unterkante und Oberkante über dem Träger. Ohne Biegung ab LED-Flanschhöhe, sonst ab 0, mit Biegung hoehe_mm bis hoehe_mm + Körperhöhe.
// biegung: Vorgabe teil.biegung; zum Probieren eine andere ({ versatz_mm, hoehe_mm }) oder null für gerade.
export function huelle(aufbau, teil, masse, pins = teil.pins, biegung = teil.biegung, katalogPins = masse.pins ?? null) {
  const PP = pinPunkte(aufbau, pins), P = Object.values(PP); if (!P.length) return null;
  if (masse.form === 'modell') {   // Rahmen des Modells über die Pins in die Welt (wie modelle3d.js aufPins)
    const W = {}; for (const [n, q] of Object.entries(PP)) W[n] = { x: q.x, y: 0, z: q.z };
    const lage = lageAusPins(masse.pins, W); if (!lage) return null;
    const c = Math.cos(lage.winkel), s = Math.sin(lage.winkel), R = masse.rahmen, mx = (R.x0 + R.x1) / 2, mz = (R.z0 + R.z1) / 2;
    return { art: 'rechteck', cx: lage.ort.x + mx * c + mz * s, cz: lage.ort.z - mx * s + mz * c, ux: c, uz: -s, hl: (R.x1 - R.x0) / 2, hb: (R.z1 - R.z0) / 2, hoehe: R.y1, y0: 0, y1: R.y1 };
  }
  const bw = biegung ? biegungWelt(aufbau, { ...teil, pins, biegung }) : null, v = bw?.versatz ?? { x: 0, z: 0 }, y0 = bw?.hoehe ?? (teil.modell === 'led' ? LED_GERADE.hoehe : 0);
  const cx = P.reduce((s, p) => s + p.x, 0) / P.length + v.x, cz = P.reduce((s, p) => s + p.z, 0) / P.length + v.z;
  if (masse.form === 'zylinder') return { art: 'kreis', cx, cz, r: masse.durchmesser / 2, hoehe: masse.hoehe, y0, y1: y0 + masse.hoehe };
  let ux = 1, uz = 0;
  if (katalogPins?.length >= 2) {
    const W = {}; for (const [n, q] of Object.entries(PP)) W[n] = { x: q.x, y: 0, z: q.z };
    const lage = lageAusPins(katalogPins, W);
    if (lage) { ux = Math.cos(lage.winkel); uz = -Math.sin(lage.winkel); }
  } else if (P.length >= 2) { const a = P[0], b = P[P.length - 1], l = Math.hypot(b.x - a.x, b.z - a.z); if (l > EPS) { ux = (b.x - a.x) / l; uz = (b.z - a.z) / l; } }
  if (masse.form === 'axial') return { art: 'rechteck', cx, cz, ux, uz, hl: masse.laenge / 2, hb: masse.durchmesser / 2, hoehe: masse.hoehe, y0, y1: y0 + masse.hoehe };
  return { art: 'rechteck', cx, cz, ux, uz, hl: masse.laenge / 2, hb: masse.breite / 2, hoehe: masse.hoehe, y0, y1: y0 + masse.hoehe };
}
// Überlappung zweier Hüllen in der Höhe (> 0 = sie teilen eine Höhe)
const hoehenUeberlapp = (a, b) => Math.min(a.y1 ?? a.hoehe, b.y1 ?? b.hoehe) - Math.max(a.y0 ?? 0, b.y0 ?? 0);
// Durchdringung in 3D: Draufsicht und Höhe müssen sich beide überlappen
export function durchdringen(a, b) { return hoehenUeberlapp(a, b) > EPS ? eindringen(a, b) : -Infinity; }

// ── Beine gebogener Teile ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Punkt in einer Hülle (Draufsicht) und in ihrer Höhe? Liefert die Eindringtiefe (> 0 drinnen).
function punktIn(h, p) {
  if (p.y <= (h.y0 ?? 0) + EPS || p.y >= (h.y1 ?? h.hoehe) - EPS) return -Infinity;
  if (h.art === 'kreis') return h.r - Math.hypot(p.x - h.cx, p.z - h.cz);
  const dx = p.x - h.cx, dz = p.z - h.cz, lu = Math.abs(dx * h.ux + dz * h.uz), lv = Math.abs(-dx * h.uz + dz * h.ux);
  return Math.min(h.hl - lu, h.hb - lv);
}
// Strecken der Beine einer LED oder eines gebogenen Teils über dem Träger (Teil im Loch zählt nicht): [{ pin, a, b, radius }] in der Welt
export function beinStrecken(aufbau, teil, biegung = teil.biegung, eintrag = null, beleg = null) {
  if (!biegung && teil.modell !== 'led') return [];
  const P = {}; for (const [n, q] of Object.entries(pinPunkte(aufbau, teil.pins))) P[n] = { x: q.x, y: 0, z: q.z };
  const bw = biegung ? biegungWelt(aufbau, { ...teil, biegung }, eintrag, beleg) : LED_GERADE, w = bw && beinWege(P, bw); if (!w) return [];
  const kante = beineVon(eintrag, beleg)?.draht_quadrat_max_mm;
  const radius = Number.isFinite(kante) && kante > 0 ? kante * Math.SQRT1_2 : 0;
  const aus = [];
  for (const [pin, pts] of Object.entries(w.wege)) for (let i = 0; i + 1 < pts.length; i++) {
    const a = { ...pts[i], y: Math.max(0, pts[i].y) }, b = pts[i + 1];
    if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > EPS) aus.push({ pin, a, b, radius });
  }
  return aus;
}
// Wie tief läuft eine Strecke durch eine Hülle? Proben alle 0,1 mm (Raster der Rechnung, keine Messung)
function streckeIn(h, s) {
  const l = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z), n = Math.max(1, Math.ceil(l / 0.1)); let max = -Infinity;
  for (let i = 0; i <= n; i++) { const t = i / n, o = punktIn(h, { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t, z: s.a.z + (s.b.z - s.a.z) * t }); if (o > max) max = o; }
  return max;
}
// Kleinster Abstand zweier Strecken in 3D (Beine als Linien)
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

// Eindringtiefe zweier Hüllen in mm (> 0 = Durchdringung)
function ecken(h) { const vx = -h.uz, vz = h.ux; return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([s, t]) => ({ x: h.cx + s * h.hl * h.ux + t * h.hb * vx, z: h.cz + s * h.hl * h.uz + t * h.hb * vz })); }
function kreisRechteck(k, h) {
  const dx = k.cx - h.cx, dz = k.cz - h.cz, lu = dx * h.ux + dz * h.uz, lv = -dx * h.uz + dz * h.ux;
  const ax = Math.abs(lu) - h.hl, av = Math.abs(lv) - h.hb;
  if (ax <= 0 && av <= 0) return k.r - Math.max(ax, av);   // Mitte im Rechteck
  return k.r - Math.hypot(Math.max(ax, 0), Math.max(av, 0));
}
function rechteckRechteck(a, b) {
  let min = Infinity;
  for (const [nx, nz] of [[a.ux, a.uz], [-a.uz, a.ux], [b.ux, b.uz], [-b.uz, b.ux]]) {
    const pa = ecken(a).map((p) => p.x * nx + p.z * nz), pb = ecken(b).map((p) => p.x * nx + p.z * nz);
    const o = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (o < min) min = o;
  }
  return min;
}
export function eindringen(a, b) {
  if (a.art === 'kreis' && b.art === 'kreis') return a.r + b.r - Math.hypot(a.cx - b.cx, a.cz - b.cz);
  if (a.art === 'kreis') return kreisRechteck(a, b);
  if (b.art === 'kreis') return kreisRechteck(b, a);
  return rechteckRechteck(a, b);
}

// ── Belegung und Netze ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// Loch → Liste der Stecker auf der Oberseite darin (Pins „D1.A“ und Leitungsenden „L4.von“; Leitungen auf der Lötseite werden an Lötaugen gelötet)
export function belegung(aufbau) {
  const m = new Map(), dazu = (loch, wer) => { if (!m.has(loch)) m.set(loch, []); m.get(loch).push(wer); };
  for (const b of aufbau.bauteile ?? []) for (const [p, r] of Object.entries(b.pins ?? {})) if (typeof r === 'string' && r.includes(':')) dazu(r, `${b.id}.${p}`);
  for (const l of aufbau.leitungen ?? []) {
    if (l.seite === 'unten') continue;
    for (const e of ['von', 'nach']) if (typeof l[e] === 'string' && l[e].includes(':')) dazu(l[e], `${l.id}.${e}`);
  }
  return m;
}

// Netze: Gruppen der Anschlüsse (Pins und Leitungsenden), verbunden über Streifen des Trägers und Leitungen. Liefert eine sortierte Liste von Gruppen.
export function netze(aufbau) {
  const vater = new Map(), finde = (x) => { if (!vater.has(x)) vater.set(x, x); let r = x; while (vater.get(r) !== r) r = vater.get(r); vater.set(x, r); return r; };
  const vereine = (a, b) => { const x = finde(a), y = finde(b); if (x !== y) vater.set(x, y); };
  const T = new Map((aufbau.traeger ?? []).map((t) => [t.id, t]));
  const knoten = (loch) => { const i = loch.indexOf(':'), t = T.get(loch.slice(0, i)), k = t && streifen(t, loch.slice(i + 1)); return k ? `S:${k}` : `L:${loch}`; };
  const ziel = (ref) => {
    if (typeof ref !== 'string') return null;
    if (ref.includes(':')) return knoten(ref);
    const j = ref.indexOf('.'), b = (aufbau.bauteile ?? []).find((q) => q.id === ref.slice(0, j)), r = b?.pins?.[ref.slice(j + 1)];
    return typeof r === 'string' && r.includes(':') ? knoten(r) : `P:${ref}`;
  };
  const anschluesse = [];
  for (const b of aufbau.bauteile ?? []) for (const [p, r] of Object.entries(b.pins ?? {})) { const a = `${b.id}.${p}`; anschluesse.push(a); vereine(`A:${a}`, ziel(typeof r === 'string' && r.includes(':') ? r : a)); }
  for (const l of aufbau.leitungen ?? []) {
    const v = ziel(l.von), n = ziel(l.nach);
    if (v) { anschluesse.push(`${l.id}.von`); vereine(`A:${l.id}.von`, v); }
    if (n) { anschluesse.push(`${l.id}.nach`); vereine(`A:${l.id}.nach`, n); }
    if (v && n) vereine(v, n);
  }
  const g = new Map(); for (const a of anschluesse) { const r = finde(`A:${a}`); if (!g.has(r)) g.set(r, []); g.get(r).push(a); }
  return [...g.values()].map((x) => x.sort()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
export const netzeGleich = (a, b) => JSON.stringify(netze(a)) === JSON.stringify(netze(b));

// ── Kollisionen ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function katalogKarte(katalog) { return new Map((katalog?.bauteile ?? []).map((e) => [e.typ, e])); }

// ── Teile neben dem Träger (Batterie, Halter, Netzteil; Katalog „frei“) ──────────────────────────────────────────────────────────
// Sie stehen mit ihrer Lage (x, z, drehung, y = Unterkante über dem Tisch) neben den Trägern, nur ihre Zuleitungen stecken. Bis 16.12.2026 hatten sie
// keine Hülle, und das Einsetzen stellte sie fest 40 mm links neben den ersten Träger, ohne ihre Größe: Das Labornetzteil (150 mm) stand mitten im
// Steckbrett (Nutzer: „Das Labornetzteil ist im Brett“). Jetzt: Körper aus dem Katalog (koerper), Prüfung gegen Träger und Körper,
// freierPlatz sucht beim Einsetzen und beim Auflösen eine Lage daneben.
// Höhen relativ zur Oberfläche wie die übrigen Hüllen: y = 0 an der höchsten Trägeroberfläche, der Tisch liegt darunter
export function oberflaeche(aufbau) {
  let y = -Infinity; for (const t of aufbau.traeger ?? []) if (t.art !== 'gehaeuse') y = Math.max(y, (t.lage?.y ?? 0) + traegerMasse(t).hoehe);
  return Number.isFinite(y) ? y : 0;
}
// Träger als Hüllen (Gehäuse nicht: in ihm darf etwas stehen)
export function traegerHuellen(aufbau) {
  const ob = oberflaeche(aufbau);
  return (aufbau.traeger ?? []).filter((t) => t.art !== 'gehaeuse').map((t) => {
    const m = traegerMasse(t), l = t.lage ?? {}, w = ((l.drehung ?? 0) * Math.PI) / 180, y = l.y ?? 0;
    return { id: t.id, art: 'rechteck', cx: l.x ?? 0, cz: l.z ?? 0, ux: Math.cos(w), uz: -Math.sin(w), hl: m.breite / 2, hb: m.tiefe / 2, hoehe: m.hoehe, y0: y - ob, y1: y + m.hoehe - ob };
  });
}
// Körper eines freien Teils: quader laenge (x) × breite (z) × hoehe, mit Fundstelle. Zuerst der Katalog („koerper“), sonst der gemessene Umriss des
// geprüften 3D-Modells, das die Werkbank an dieser Lage zeichnet (bauteile/modelle.json „frei“, modellmass.js freiUmriss). Sonst null.
export function freiMasse(e, modelle = null) {
  const k = e?.koerper; if (k && k.form === 'quader' && k.laenge > 0 && k.breite > 0 && k.hoehe > 0 && k.fundstelle) return { ...k };
  const t = e?.frei && modelle ? freiFassungFuer(modelle, e.typ) : null, u = t && freiUmriss(t.fassung);
  return u ? { form: 'quader', laenge: r3(u.laenge), breite: r3(u.breite), hoehe: r3(u.hoehe), modell: `${t.modell.id}/${t.fassung.id}`,
    fundstelle: `Umriss des geprüften 3D-Modells „${t.modell.name ?? t.modell.id}“ (${t.fassung.glb}, gemessen; bauteile/modelle.json)` } : null;
}
export function freiHuelle(teil, masse, ob = 0) {
  const l = teil.lage ?? {}, w = ((l.drehung ?? 0) * Math.PI) / 180, y0 = (l.y ?? 0) - ob;
  return { art: 'rechteck', cx: l.x ?? 0, cz: l.z ?? 0, ux: Math.cos(w), uz: -Math.sin(w), hl: masse.laenge / 2, hb: masse.breite / 2, hoehe: masse.hoehe, y0, y1: y0 + masse.hoehe };
}
// Freie Lage für ein Teil neben dem Träger: links, vorn, rechts, hinten neben allem, was steht (Träger und Körper), mit ABSTAND_FREI dazwischen,
// gedreht wie gewünscht oder um 90°. → { x, y: 0, z, drehung } oder null
const ABSTAND_FREI = 10;   // mm zwischen einem freien Teil und dem Nächsten beim Aufstellen (Modellmaß, keine Messung)
// Mit Modell und Ankern (bauteile/modelle.json „frei“) und schon gesteckten Leitungen zählt die Länge: Von allen Seiten und Drehungen in 90°-Schritten
// gewinnt die erste freie Lage je Seite und Drehung mit der kürzesten Summe der Abstände Anker → Loch in der Draufsicht (die Anschlüsse zeigen zum Brett).
export function freierPlatz(aufbau, katalog, teil, { belege = null, drehungen = [90, 0] } = {}) {
  const e = katalogKarte(katalog).get(teil.typ), m = freiMasse(e, katalog?.modelle); if (!m) return null;
  const t = e?.frei && katalog?.modelle ? freiFassungFuer(katalog.modelle, teil.typ) : null, loecher = pinPunkte(aufbau, teil.pins);
  const nachLaenge = !!(t?.fassung.frei?.anker_mm && Object.keys(loecher).some((pin) => t.fassung.frei.anker_mm[pin]));
  if (nachLaenge) drehungen = [0, 90, 180, 270];
  const laenge = (lage) => { const A = freiAnkerWelt(t.fassung, lage) ?? {}; let s = 0; for (const [pin, q] of Object.entries(loecher)) if (A[pin]) s += Math.hypot(A[pin].x - q.x, A[pin].z - q.z); return s; };
  let beste = null;
  const ob = oberflaeche(aufbau), andere = { ...aufbau, bauteile: (aufbau.bauteile ?? []).filter((b) => b.id !== teil.id) };
  const H = [...traegerHuellen(aufbau), ...huellen(andere, katalog, belege).da.map((d) => d.h)].filter(Boolean);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const h of H) { const e = h.art === 'kreis' ? h.r : Math.abs(h.hl * h.ux) + Math.abs(h.hb * h.uz), f = h.art === 'kreis' ? h.r : Math.abs(h.hl * h.uz) + Math.abs(h.hb * h.ux);
    x0 = Math.min(x0, h.cx - e); x1 = Math.max(x1, h.cx + e); z0 = Math.min(z0, h.cz - f); z1 = Math.max(z1, h.cz + f); }
  if (!Number.isFinite(x0)) { x0 = x1 = 0; z0 = z1 = 0; }
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, r1 = (v) => Math.round(v * 10) / 10;
  for (const drehung of drehungen) {
    const quer = drehung % 180 !== 0, ex = (quer ? m.breite : m.laenge) / 2, ez = (quer ? m.laenge : m.breite) / 2;
    const seiten = [
      (k) => ({ x: x0 - ABSTAND_FREI - ex, z: mz + k }), (k) => ({ x: mx + k, z: z1 + ABSTAND_FREI + ez }),
      (k) => ({ x: x1 + ABSTAND_FREI + ex, z: mz + k }), (k) => ({ x: mx + k, z: z0 - ABSTAND_FREI - ez }),
    ];
    for (const seite of seiten) for (let n = 0; n <= 40; n++) {
      const k = (n % 2 ? -1 : 1) * Math.ceil(n / 2) * ABSTAND_FREI, p = seite(k), lage = { x: r1(p.x), y: 0, z: r1(p.z), drehung };
      const h = freiHuelle({ lage }, m, ob);
      if (!H.every((o) => !(durchdringen(h, o) > -ABSTAND_FREI / 2))) continue;
      if (!nachLaenge) return lage;
      const s = laenge(lage); if (!beste || s < beste.s - EPS) beste = { lage, s };
      break;   // je Seite und Drehung die erste freie Lage
    }
  }
  return beste?.lage ?? null;
}

function huellen(aufbau, katalog, belege = null) {
  const K = katalogKarte(katalog), da = [], offen = [];
  const ob = oberflaeche(aufbau);
  for (const b of aufbau.bauteile ?? []) {
    if (K.get(b.typ)?.frei) {
      const m = freiMasse(K.get(b.typ), katalog?.modelle);
      if (!m || !b.lage) offen.push({ teil: b.id, grund: `steht neben dem Träger, ${m ? 'ohne Lage' : 'ohne Körpermaße im Katalog'}: Körper nicht geprüft` });
      else da.push({ teil: b, masse: m, h: freiHuelle(b, m, ob), beine: [], frei: true });
      continue;
    }
    const pins = pinPunkte(aufbau, b.pins);
    if (!Object.keys(pins).length) { offen.push({ teil: b.id, grund: 'steckt in keinem Loch (steht neben dem Träger), Körper nicht geprüft' }); continue; }
    let m = koerperMasse(b, K.get(b.typ), belege?.get?.(b.typ) ?? null);
    if (m.offen) m = modellMasse(b, K.get(b.typ), katalog?.modelle) ?? m;
    if (m.offen) { offen.push({ teil: b.id, grund: m.offen }); continue; }
    da.push({ teil: b, masse: m, h: huelle(aufbau, b, m, b.pins, b.biegung, K.get(b.typ)?.pins ?? null), beine: beinStrecken(aufbau, b, b.biegung, K.get(b.typ), belege?.get?.(b.typ) ?? null) });
  }
  return { da, offen };
}

// Je Pinpaar nur die engste Stelle melden. Der Umkreis deckt alle Drehungen des Vierkants ab.
// Ein unterschrittener Abstand ist ein Hinweis auf möglichen Kontakt, kein Nachweis eines Kurzschlusses.
function beinKonflikte(d, e = d) {
  if (!d.beine.length || !e.beine.length) return [];
  const treffer = new Map();
  for (const p of d.beine) for (const q of e.beine) {
    if (d === e && p.pin >= q.pin) continue;
    const abstand = streckenAbstand(p, q), grenze = p.radius + q.radius;
    if (abstand >= EPS && abstand > grenze) continue;
    const paar = p.pin + '|' + q.pin;
    if (abstand < (treffer.get(paar)?.abstand ?? Infinity)) treffer.set(paar, { p, q, abstand, grenze });
  }
  return Array.from(treffer.values(), ({ p, q, abstand, grenze }) => {
    const a = d.teil.id + '.' + p.pin, b = e.teil.id + '.' + q.pin;
    const grund = abstand < EPS
      ? `Beine ${a} und ${b} berühren sich im Modell (möglicher Kurzschluss)`
      : `Beine ${a} und ${b} zu nah (möglicher Kurzschluss). Achsabstand ${String(r3(abstand)).replace('.', ',')} mm, Hüllmaß ${String(r3(grenze)).replace('.', ',')} mm`;
    return { a, b, art: 'bein', abstand_mm: r3(abstand), huellmass_mm: r3(grenze), ueberlappung_mm: null, grund };
  });
}

// Konflikte eines Teils d mit einem anderen e (Körper in Körper, Bein von d in Körper von e und umgekehrt, Bein an Bein)
function paarKonflikte(d, e) {
  const aus = [], o = durchdringen(d.h, e.h);
  if (o > EPS) aus.push({ a: d.teil.id, b: e.teil.id, art: 'koerper', ueberlappung_mm: r2(o),
    grund: `Körper durchdringen sich um ${String(r2(o)).replace('.', ',')} mm in der Draufsicht${d.teil.biegung || e.teil.biegung ? ' auf gleicher Höhe' : ''} (${d.masse.fundstelle}; ${e.masse.fundstelle})` });
  if (!d.teil.biegung && !e.teil.biegung) return aus;
  for (const [x, y] of [[d, e], [e, d]]) {
    const pins = new Map();
    for (const s of x.beine) { const t = streckeIn(y.h, s); if (t > EPS && t > (pins.get(s.pin) ?? 0)) pins.set(s.pin, t); }
    for (const [pin, t] of pins) aus.push({ a: `${x.teil.id}.${pin}`, b: y.teil.id, art: 'bein', ueberlappung_mm: r2(t), grund: `Bein ${x.teil.id}.${pin} läuft durch den Körper von ${y.teil.id} (${String(r2(t)).replace('.', ',')} mm tief)` });
  }
  aus.push(...beinKonflikte(d, e));
  return aus;
}
const druckSumme = (l) => l.reduce((s, k) => s + (k.ueberlappung_mm ?? 1), 0);
// Belegte Löcher mit Weltpunkt (aus jedem ragt etwas nach oben: ein Bein oder eine Leitung)
function belegtePunkte(aufbau) {
  const aus = [];
  for (const [loch, wer] of belegung(aufbau)) { const p = lochPunkt(aufbau, loch); if (p) aus.push({ loch, wer, x: p.x, z: p.z }); }
  return aus;
}
// Gebogenes Bein über einem fremden belegten Loch (Draufsicht, Beine als Linien): dort steht ein Draht, das Bein träfe ihn
function lochKonflikte(d, punkte) {
  const aus = [], gesehen = new Set();
  for (const s of d.beine) for (const q of punkte) {
    if (q.wer.some((w) => w.startsWith(`${d.teil.id}.`)) || gesehen.has(`${s.pin}|${q.loch}`)) continue;
    const ux = s.b.x - s.a.x, uz = s.b.z - s.a.z, l2 = ux * ux + uz * uz, t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((q.x - s.a.x) * ux + (q.z - s.a.z) * uz) / l2)) : 0;
    if (Math.hypot(s.a.x + ux * t - q.x, s.a.z + uz * t - q.z) < EPS) { gesehen.add(`${s.pin}|${q.loch}`);
      aus.push({ a: `${d.teil.id}.${s.pin}`, b: q.wer[0], art: 'bein', ueberlappung_mm: null, loch: q.loch, grund: `gebogenes Bein ${d.teil.id}.${s.pin} läuft über Loch ${q.loch}, in dem ${q.wer.join(', ')} steckt` }); }
  }
  return aus;
}

// kollisionen(aufbau, katalog, belege?) → { kollisionen: [{ a, b, art: 'koerper'|'bein'|'loch', ueberlappung_mm, grund, loch? }], offen: [{ teil, grund }], geprueft: Anzahl Körper }
// belege: Map Katalogtyp → Modellbeleg (werkzeuge/ohm/modellbelege.mjs); nur geprüfte zählen
// leitungen: false lässt die Brücken weg (schnell, für die Suche nach neuen Lagen der Teile)
export function kollisionen(aufbau, katalog, belege = null, { leitungen = true } = {}) {
  const aus = [], { da, offen } = huellen(aufbau, katalog, belege);
  for (const [loch, wer] of belegung(aufbau)) for (let i = 1; i < wer.length; i++)
    aus.push({ a: wer[0], b: wer[i], art: 'loch', ueberlappung_mm: null, loch, grund: `zwei Stecker in Loch ${loch}` });
  for (let i = 0; i < da.length; i++) for (let j = i + 1; j < da.length; j++) aus.push(...paarKonflikte(da[i], da[j]));
  const T = traegerHuellen(aufbau);
  for (const d of da) if (d.frei) for (const t of T) {
    const o = durchdringen(d.h, t);
    if (o > EPS) aus.push({ a: d.teil.id, b: t.id, art: 'koerper', ueberlappung_mm: r2(o),
      grund: `${d.teil.id} steht im Träger ${t.id} (${String(r2(o)).replace('.', ',')} mm in der Draufsicht; Körper: ${d.masse.fundstelle}). Es gehört neben den Träger: Auflösen schlägt einen freien Platz vor` });
  }
  const punkte = da.some((d) => d.teil.biegung) ? belegtePunkte(aufbau) : [];
  for (const d of da) if (d.teil.biegung) aus.push(...beinKonflikte(d), ...lochKonflikte(d, punkte));
  if (!leitungen) return { kollisionen: aus, offen, geprueft: da.length, leitungen_geprueft: 0 };
  const R = rohre(aufbau, katalog, belege);
  aus.push(...rohrKonflikte(R.da, da, aufbau));
  return { kollisionen: aus, offen: [...offen, ...R.offen], geprueft: da.length, leitungen_geprueft: R.da.length };
}

// ── Auflösen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const lochPunkt = (aufbau, ref, seite = 'oben') => { const i = ref.indexOf(':'), t = (aufbau.traeger ?? []).find((q) => q.id === ref.slice(0, i)); return t && lochWelt(t, ref.slice(i + 1), seite); };
function streifenFrei(aufbau, ref, besetzt) {
  const i = ref.indexOf(':'), t = (aufbau.traeger ?? []).find((q) => q.id === ref.slice(0, i)); if (!t) return [];
  if (!streifen(t, ref.slice(i + 1))) return [ref];   // Loch steht allein: kein anderes netzgleiches Loch
  return streifenLoecher(t, ref.slice(i + 1)).map((l) => `${t.id}:${l}`).filter((l) => l === ref || !besetzt.has(l));
}

// Biegung der Beine prüfen (nur mit belegten Beinlängen und Mindestabstand zur Biegung). Liefert null (nicht erlaubt) oder die Angaben.
function biegungPruefen(beine, abstandLoecher) {
  const versatz = Math.abs(abstandLoecher - beine.abstand) / 2;
  if (versatz < EPS) return { noetig: false };
  if (!(beine.biegung_abstand_min > 0) || !(beine.laenge_min > 0)) return null;
  const kuerzestes = beine.laenge_min - (beine.kathode_kuerzer ?? 0) - (beine.kathode_toleranz ?? 0);
  const rest = kuerzestes - beine.biegung_abstand_min - versatz;   // L-Form: gerade bis zur Biegung, dann der Versatz; der Rest bleibt fürs Stecken
  if (rest <= 0) return null;
  return { noetig: true, versatz_mm: r2(versatz), abstand_zur_biegung_mm: beine.biegung_abstand_min, kuerzestes_bein_mm: r2(kuerzestes), rest_mm: r2(rest) };
}

// Mögliche neue Lagen eines Teils: Verschiebung aller Pins im eigenen Streifen (gleiche Form) und, bei belegten Beinen, zwei Pins mit Biegung
function kandidaten(aufbau, b, eintrag, besetzt) {
  const pins = Object.entries(b.pins ?? {}).filter(([, r]) => typeof r === 'string' && r.includes(':'));
  if (!pins.length) return [];
  const frei = pins.map(([, r]) => streifenFrei(aufbau, r, besetzt)), alt = pins.map(([, r]) => lochPunkt(aufbau, r)), aus = [];
  // 1. Verschiebung: jeder Pin um denselben Weg, jedes Ziel frei und im eigenen Streifen
  for (const z0 of frei[0]) {
    const p0 = lochPunkt(aufbau, z0), dx = p0.x - alt[0].x, dz = p0.z - alt[0].z, neu = [z0];
    for (let k = 1; k < pins.length; k++) {
      const z = frei[k].find((l) => { const p = lochPunkt(aufbau, l); return Math.abs(p.x - alt[k].x - dx) < EPS && Math.abs(p.z - alt[k].z - dz) < EPS; });
      if (!z) { neu.length = 0; break; } neu.push(z);
    }
    if (neu.length === pins.length) aus.push({ pins: Object.fromEntries(pins.map(([n], k) => [n, neu[k]])), weg: Math.hypot(dx, dz), biegung: null });
  }
  // 2. Biegen: nur für Teile mit zwei Pins und belegten Beinen (Länge, Mindestabstand der Biegung zum Körper)
  if (pins.length === 2 && eintrag?.beine?.fundstelle) {
    for (const z0 of frei[0]) for (const z1 of frei[1]) {
      if (z0 === z1) continue;
      const p0 = lochPunkt(aufbau, z0), p1 = lochPunkt(aufbau, z1), d = Math.hypot(p1.x - p0.x, p1.z - p0.z), bg = biegungPruefen(eintrag.beine, d);
      if (!bg || !bg.noetig) continue;   // gerade Fälle stehen schon unter 1.
      aus.push({ pins: { [pins[0][0]]: z0, [pins[1][0]]: z1 }, weg: Math.hypot(p0.x - alt[0].x, p0.z - alt[0].z) + Math.hypot(p1.x - alt[1].x, p1.z - alt[1].z),
        biegung: { ...bg, fundstelle: eintrag.beine.fundstelle } });
    }
  }
  return aus;
}

// aufloesen(aufbau, katalog, { teile? }) → { aenderungen: [{ teil, pins_alt, pins_neu, biegung? }], rest: [Konflikt mit grund], vorher, nachher, netze_gleich }
// teile: Kennungen, die bewegt werden dürfen (Vorgabe: alle mit belegten Körpermaßen). Neue Löcher sind im Ausgangsstand frei und werden von
// keiner anderen Änderung belegt: Die Änderungen lassen sich so in jeder Reihenfolge einzeln anwenden (etwa mit bauteilAendern … pins).
// weg: 'umstecken' (Vorgabe, Pins in andere freie Löcher desselben Streifens) oder 'biegen' (Löcher bleiben, Körper wandert auf gebogenen Beinen,
// begrenzt durch die belegten Beinlängen; biegenAufloesen unten).
export function aufloesen(aufbau, katalog, { teile = null, runden = 6, weg = 'umstecken', belege = null } = {}) {
  if (weg === 'biegen') return biegenAufloesen(aufbau, katalog, { teile, runden, belege });
  if (weg !== 'umstecken') throw Object.assign(new Error('weg: „umstecken“ oder „biegen“.'), { code: 400 });
  const K = katalogKarte(katalog), vorher = kollisionen(aufbau, katalog, belege);
  const x = structuredClone(aufbau), erlaubt = teile ? new Set(teile) : null;
  const besetztAnfang = new Set(belegung(aufbau).keys()), reserviert = new Set();
  const { da } = huellen(x, katalog, belege), H = new Map(da.map((d) => [d.teil.id, d]));
  const druck = (id, h) => { let s = 0; for (const [j, d] of H) if (j !== id) { const o = durchdringen(h, d.h); if (o > EPS) s += o; } return s; };
  for (let r = 0; r < runden; r++) {
    let geaendert = false;
    const betroffen = [...new Set(kollisionen(x, katalog, belege, { leitungen: false }).kollisionen.filter((k) => k.art === 'koerper').flatMap((k) => [k.a, k.b]))]
      .filter((id) => H.has(id) && (!erlaubt || erlaubt.has(id))).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    if (!betroffen.length) break;
    for (const id of betroffen) {
      const d = H.get(id), b = d.teil;
      if (d.frei) {   // neben den Träger stellen, wo nichts steht
        const l = freierPlatz(x, katalog, b, { belege, drehungen: [...new Set([b.lage?.drehung ?? 90, 90, 0])] });
        if (l) { b.lage = l; d.h = freiHuelle(b, d.masse, oberflaeche(x)); geaendert = true; }
        continue;
      }
      const jetzt = druck(id, d.h); if (jetzt <= EPS) continue;
      const eigene = new Set(Object.values(b.pins ?? {}));
      const besetzt = new Set([...besetztAnfang, ...reserviert].filter((l) => !eigene.has(l)));
      const original = (aufbau.bauteile ?? []).find((q) => q.id === id), origPins = new Set(Object.values(original.pins ?? {}));
      let best = null;
      for (const k of kandidaten(x, b, K.get(b.typ), besetzt)) {
        // Ziel muss im Ausgangsstand frei sein (oder ein eigenes Loch des Teils) und darf nicht von einer anderen Änderung belegt sein
        if (Object.values(k.pins).some((l) => (besetztAnfang.has(l) && !origPins.has(l)) || (reserviert.has(l) && !eigene.has(l)))) continue;
        const h = huelle(x, b, d.masse, k.pins, b.biegung, K.get(b.typ)?.pins ?? null), s = druck(id, h), wert = s * 1000 + (k.biegung ? 10 : 0) + k.weg / 100;
        if (!best || wert < best.wert) best = { k, h, s, wert };
      }
      if (best && best.s < jetzt - EPS) {
        for (const l of Object.values(b.pins)) reserviert.delete(l);
        b.pins = { ...b.pins, ...best.k.pins }; d.h = best.h;
        for (const l of Object.values(b.pins)) if (!origPins.has(l)) reserviert.add(l);
        if (best.k.biegung) b._biegung = best.k.biegung; else delete b._biegung;
        geaendert = true;
      }
    }
    if (!geaendert) break;
  }
  const aenderungen = [];
  for (const b of x.bauteile ?? []) {
    const o = (aufbau.bauteile ?? []).find((q) => q.id === b.id), bg = b._biegung; delete b._biegung;
    if (JSON.stringify(o.lage ?? null) !== JSON.stringify(b.lage ?? null)) { aenderungen.push({ teil: b.id, lage_alt: o.lage ?? null, lage_neu: b.lage }); continue; }
    if (JSON.stringify(o.pins) === JSON.stringify(b.pins)) continue;
    const neu = Object.fromEntries(Object.entries(b.pins).filter(([n, l]) => o.pins[n] !== l));
    aenderungen.push({ teil: b.id, pins_alt: Object.fromEntries(Object.keys(neu).map((n) => [n, o.pins[n]])), pins_neu: neu, ...(bg ? { biegung: bg } : {}) });
  }
  const gleich = netzeGleich(aufbau, x);
  if (!gleich) return { aenderungen: [], rest: vorher.kollisionen.map((k) => ({ ...k, grund: `${k.grund}; Vorschlag hätte Netze verändert, verworfen` })), vorher: vorher.kollisionen.length, nachher: vorher.kollisionen.length, netze_gleich: true, verworfen: true, offen: vorher.offen };
  const nach = kollisionen(x, katalog, belege);
  const rest = nach.kollisionen.map((k) => ({ ...k, grund: k.art === 'loch' ? `${k.grund} (war schon vorher so, wird nicht verschoben)`
    : `${k.grund}; kein freies Loch im selben Streifen, das die Durchdringung aufhebt${erlaubt && (!erlaubt.has(k.a) || !erlaubt.has(k.b)) ? ' (nur ein Teil durfte bewegt werden)' : ''}` }));
  return { weg: 'umstecken', aenderungen, rest, vorher: vorher.kollisionen.length, nachher: nach.kollisionen.length, netze_gleich: gleich, offen: nach.offen };
}

// ── Biegen statt Umstecken ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// Jedes Teil bleibt in seinen Löchern. Für stehende Teile mit belegten Beinen sucht die Rechnung einen Versatz des Körpers (16 Richtungen im Rahmen
// des Trägers, Schritte von 0,5 mm) und eine Höhe (Abstand zur Biegung plus Platz für den Draht oder knapp über einem Nachbarn), mit der die Kollisionen weniger
// werden; jeder Kandidat muss biegungPruefen bestehen (Länge reicht). Bevorzugt wird der kleinste Weg. Raster und Richtungen sind Schritte der Suche,
// keine Messwerte. Was so nicht geht, steht unter rest mit Grund.
const RICHTUNGEN = 16, SCHRITT = 0.5, REICHWEITE = 15;   // Suche: Richtungen, Schritt in mm, größter Versatz in mm (danach reicht die Beinlänge ohnehin selten)
const pinsImLoch = (b) => Object.entries(b.pins ?? {}).filter(([, r]) => typeof r === 'string' && r.includes(':')).map(([n]) => n);
function biegenAufloesen(aufbau, katalog, { teile, runden, belege }) {
  const K = katalogKarte(katalog), vorher = kollisionen(aufbau, katalog, belege), erlaubt = teile ? new Set(teile) : null;
  const x = structuredClone(aufbau), { da } = huellen(x, katalog, belege), H = new Map(da.map((d) => [d.teil.id, d]));
  const beleg = (typ) => belege?.get?.(typ) ?? null;
  const nah = (d, e) => Math.hypot(d.h.cx - e.h.cx, d.h.cz - e.h.cz) < REICHWEITE * 2 + 30;
  const punkte = belegtePunkte(x), R = rohre(x, katalog, belege).da;
  const konflikte = (d) => { const l = lochKonflikte(d, punkte); for (const [j, e] of H) if (j !== d.teil.id && nah(d, e)) l.push(...paarKonflikte(d, e)); l.push(...rohrKonflikte(R, [d], x, { untereinander: false })); return l; };
  const gruende = new Map();
  for (let r = 0; r < runden; r++) {
    let geaendert = false;
    const alle = kollisionen(x, katalog, belege).kollisionen.filter((k) => k.art !== 'loch');
    const betroffen = [...new Set(alle.flatMap((k) => [k.a, k.b].map((s) => String(s).split('.')[0])))]
      .filter((id) => H.has(id) && (!erlaubt || erlaubt.has(id))).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    if (!betroffen.length) break;
    for (const id of betroffen) {
      const d = H.get(id), b = d.teil, e = K.get(b.typ), pins = pinsImLoch(b), jetzt = druckSumme([...beinKonflikte(d), ...konflikte(d)]); if (jetzt <= EPS) continue;
      const beine = beineVon(e, beleg(b.typ));
      if (!beine) { gruende.set(id, beineReichen(e, { versatz_mm: [1, 0], hoehe_mm: 3 }, pins, beleg(b.typ)).fehler[0] ?? 'Beine nicht belegt'); continue; }
      let ersterFehler = null;
      const minimum = biegeHoehe(beine), hoehen = new Set([minimum]);
      for (const [j, o] of H) if (j !== id && nah(d, o)) { const y = Math.ceil(((o.h.y1 ?? o.h.hoehe) + 0.1) * 10) / 10; if (y > minimum) hoehen.add(y); }
      let best = null;
      for (const hh of hoehen) for (let k = 0; k <= REICHWEITE / SCHRITT; k++) for (let w = 0; w < (k ? RICHTUNGEN : 1); w++) {
        const rad = k * SCHRITT, phi = (2 * Math.PI * w) / RICHTUNGEN, v = [r2(rad * Math.cos(phi)), r2(rad * Math.sin(phi))];
        const kosten = rad + (hh - minimum);
        if (best?.s === 0 && kosten >= best.kosten) continue;
        const kand = biegungLesen({ versatz_mm: v, hoehe_mm: hh }, beine); if (!kand) continue;
        const p = beineReichen(e, kand, pins, beleg(b.typ)); if (!p.ok) { ersterFehler ??= p.fehler[0]; continue; }
        const neu = { ...b, biegung: kand }, dn = { teil: neu, masse: d.masse, h: huelle(x, neu, d.masse, neu.pins, kand, e?.pins ?? null), beine: beinStrecken(x, neu, kand, e, beleg(b.typ)) };
        // Eine kleinere Körperüberschneidung darf nie durch einen neuen Drahtkontakt erkauft werden.
        if (beinKonflikte(dn).length) continue;
        const rest = konflikte(dn);
        if (rest.some((k) => k.abstand_mm != null)) continue;
        const s = druckSumme(rest);
        if (!best || s < best.s - EPS || (Math.abs(s - best.s) <= EPS && kosten < best.kosten)) best = { s, kosten, kand, dn };
      }
      if (best && best.s < jetzt - EPS) { b.biegung = best.kand; H.set(id, { ...best.dn, teil: b }); geaendert = true; gruende.delete(id); }
      else if (!gruende.has(id)) gruende.set(id, best ? 'kein Versatz in Reichweite der belegten Beinlänge hebt die Kollision auf' : (ersterFehler ?? 'kein möglicher Versatz'));
    }
    if (!geaendert) break;
  }
  const aenderungen = [];
  for (const b of x.bauteile ?? []) {
    const o = (aufbau.bauteile ?? []).find((q) => q.id === b.id);
    if (JSON.stringify(o.biegung ?? null) === JSON.stringify(b.biegung ?? null)) continue;
    const p = beineReichen(K.get(b.typ), b.biegung ?? null, pinsImLoch(b), beleg(b.typ));
    aenderungen.push({ teil: b.id, biegung_alt: o.biegung ?? null, biegung_neu: b.biegung ?? null, beine: p.beine, hinweise: p.hinweise, fundstelle: p.fundstelle });
  }
  const nach = kollisionen(x, katalog, belege);
  const rest = nach.kollisionen.map((k) => {
    if (k.art === 'loch') return { ...k, grund: `${k.grund} (Biegen ändert keine Löcher)` };
    const ids = [k.a, k.b].map((s) => String(s).split('.')[0]), g = ids.map((i) => gruende.get(i) && `${i}: ${gruende.get(i)}`).filter(Boolean);
    return { ...k, grund: `${k.grund}; durch Biegen nicht lösbar${g.length ? ` (${g.join('; ')})` : ''}${erlaubt && ids.some((i) => !erlaubt.has(i)) ? ' (nur bestimmte Teile durften bewegt werden)' : ''}` };
  });
  return { weg: 'biegen', aenderungen, rest, vorher: vorher.kollisionen.length, nachher: nach.kollisionen.length, netze_gleich: netzeGleich(aufbau, x), offen: nach.offen };
}

// Vorschlag auf eine Kopie anwenden (für Vorschau und Tests); der Aufbau selbst bleibt unverändert
export function anwenden(aufbau, vorschlag) {
  const x = structuredClone(aufbau);
  for (const a of vorschlag.aenderungen ?? []) {
    const b = x.bauteile.find((q) => q.id === a.teil); if (!b) continue;
    if (a.pins_neu) b.pins = { ...b.pins, ...a.pins_neu };
    if (a.lage_neu) b.lage = { ...a.lage_neu };
    if ('biegung_neu' in a) { if (a.biegung_neu) b.biegung = a.biegung_neu; else delete b.biegung; }
  }
  for (const a of vorschlag.leitungen ?? []) {
    const l = (x.leitungen ?? []).find((q) => q.id === a.leitung); if (!l) continue;
    if (a.von_neu) l.von = a.von_neu;
    if (a.nach_neu) l.nach = a.nach_neu;
    if ('bogen_mm_neu' in a) { if (a.bogen_mm_neu) l.bogen_mm = a.bogen_mm_neu; else delete l.bogen_mm; }
    if (a.laenge_mm_neu) l.laenge_mm = a.laenge_mm_neu;
  }
  return x;
}
export { versatzWelt };

// ── Steckbrücken ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Weltpunkt eines Leitungsendes relativ zur Oberfläche (y = 0 wie die Hüllen): Loch oder Pin eines Teils, der in einem Loch steckt. Sonst null.
function endeLoch(aufbau, ref) {
  if (typeof ref !== 'string') return null;
  if (ref.includes(':')) return ref;
  const j = ref.indexOf('.'), b = (aufbau.bauteile ?? []).find((q) => q.id === ref.slice(0, j)), r = b?.pins?.[ref.slice(j + 1)];
  return typeof r === 'string' && r.includes(':') ? r : null;
}
const PIN_R = 0.45;   // halbe Diagonale eines Vierkantstifts 0,64 mm (Stiftleiste im Raster 2,54, Norm): Pfosten in der Wegsuche
const huelleDrin = (h, x, z) => (h.art === 'kreis' ? Math.hypot(x - h.cx, z - h.cz) < h.r : Math.abs((x - h.cx) * h.ux + (z - h.cz) * h.uz) < h.hl && Math.abs(-(x - h.cx) * h.uz + (z - h.cz) * h.ux) < h.hb);
// Eingabe der Wegsuche (public/ohm/wege.js): Leitungen in ihrer Reihenfolge, Hüllen der Körper, Pins außerhalb der Hüllen als Pfosten bis zur
// Oberkante ihres Teils (ohne belegte Hülle: unbekannt hoch, der Draht geht drumherum). Leitungen auf der Unterseite (Lötseite, seite: 'unten')
// laufen unter der Platine in eigenem Raum (unten: ohne Bauteilkörper oben, aber um durchgesteckte Beine fremder Löcher herum).
export function wegEingabe(aufbau, katalog = null, belege = null) {
  const K = katalogKarte(katalog), { da } = huellen(aufbau, katalog, belege), H = new Map(da.filter((d) => d.h).map((d) => [d.teil.id, d.h]));
  const T = new Map((aufbau.traeger ?? []).map((t) => [t.id, t]));
  const koerper = [...H].map(([id, h]) => ({ id, ...h, y0: h.y0 ?? 0, y1: h.y1 ?? h.hoehe }));
  // Beine mit bekanntem Verlauf (gerade und gebogene LED-Beine, gebogene Teile, liegende Teile) als Strecken, sonst Pfosten an den Pins
  const pfosten = [], stangen = [], mitBeinen = new Set(), pfostenUnten = [], lochZuPins = new Map();
  for (const d of da) for (const s of teilBeine(aufbau, d)) { mitBeinen.add(d.teil.id); stangen.push({ id: `${d.teil.id}.${s.pin}`, a: s.a, b: s.b, r: Math.max(s.radius || 0, PIN_R) }); }
  for (const b of aufbau.bauteile ?? []) {
    for (const [pin, ref] of Object.entries(b.pins ?? {})) {
      if (typeof ref !== 'string' || !ref.includes(':')) continue;
      const i = ref.indexOf(':'), t = T.get(ref.slice(0, i));
      if (!hatUnterseite(t)) continue;
      const pid = `${b.id}.${pin}`;
      if (!lochZuPins.has(ref)) lochZuPins.set(ref, new Set());
      lochZuPins.get(ref).add(pid);
      const ueberstand = Math.max(0, TIEF - traegerMasse(t).hoehe), q = lochWelt(t, ref.slice(i + 1), 'unten');
      if (q && ueberstand > EPS) pfostenUnten.push({ id: pid, x: q.x, z: q.z, r: PIN_R, y1: ueberstand });
    }
    if (K.get(b.typ)?.frei) {   // Zuleitung eines Teils neben dem Träger: biegsam, Verlauf nicht gerechnet, darüber geht kein Draht
      for (const [pin, q] of Object.entries(pinPunkte(aufbau, b.pins))) pfosten.push({ id: `${b.id}.${pin}`, x: q.x, z: q.z, r: PIN_R, y1: Infinity });
      continue;
    }
    if (mitBeinen.has(b.id)) continue;
    const h = H.get(b.id);
    for (const [pin, q] of Object.entries(pinPunkte(aufbau, b.pins))) if (!h || !huelleDrin(h, q.x, q.z)) pfosten.push({ id: `${b.id}.${pin}`, x: q.x, z: q.z, r: PIN_R, y1: h ? (h.y1 ?? h.hoehe) : Infinity });
  }
  const leitungen = [], leitungenUnten = [];
  for (const l of aufbau.leitungen ?? []) {
    const seite = l.seite === 'unten' ? 'unten' : 'oben';
    const von = endeLoch(aufbau, l.von), nach = endeLoch(aufbau, l.nach); if (!von || !nach || von === nach) continue;
    const pa = lochPunkt(aufbau, von, seite), pb = lochPunkt(aufbau, nach, seite); if (!pa || !pb) continue;
    // Ende am Pin eines Teils („D1.A“): Körper dieses Teils und das Bein dieses Pins zählen für die Brücke nicht (wie rohrTeil), die anderen Beine schon
    const m = leitungsMasse(l), anPins = [l.von, l.nach].filter((e) => typeof e === 'string' && !e.includes(':')), ohne = new Set(anPins.map((e) => e.slice(0, e.indexOf('.'))));
    const ohnePins = new Set(anPins);
    if (seite === 'unten') for (const loch of [von, nach]) for (const pid of lochZuPins.get(loch) ?? []) ohnePins.add(pid);
    const eintrag = { id: l.id, seite, von, nach, a: { x: pa.x, y: 0, z: pa.z }, b: { x: pb.x, y: 0, z: pb.z }, r: m.aussen_mm / 2, rho: m.rho_mm, tief: m.tief_mm,
      rhoMin: m.aussen_mm / 2 + (m.biegeradius_innen_min_mm ?? 0),
      hoeheFest: m.bogen_mm ?? null, laengeFest: m.laenge_mm ?? null,
      ...(ohne.size ? { ohne } : {}), ...(ohnePins.size ? { ohnePins } : {}) };
    if (seite === 'unten') leitungenUnten.push(eintrag); else leitungen.push(eintrag);
  }
  return { leitungen, koerper, pfosten, stangen, unten: { leitungen: leitungenUnten, koerper: [], pfosten: pfostenUnten, stangen: [] } };
}
// Wege aller Brücken eines Aufbaus (Zwischenspeicher je Stand). → Map Kennung → { plan, hoehe, punkte, laenge_mm, rho_min, unter, seite?, kein_weg?,
// laenge_zu_kurz?, von, nach, a, b, r }
// Der Schlüssel nennt die Modelldaten über ihre Identität (je geladenem Objekt eine Nummer), nicht über „stand“: zwei verschiedene Modelldaten mit
// gleichem oder ohne Stand teilen sich keinen Eintrag (Befund B10). Jeder Aufruf bekommt eine eigene Karte; die Einträge sind eingefroren.
const WEGE = new Map(), WEGE_MAX = 32, MODELL_NR = new WeakMap(); let modellZaehler = 0;
const modellNr = (m) => { if (!m || typeof m !== 'object') return null; if (!MODELL_NR.has(m)) MODELL_NR.set(m, ++modellZaehler); return MODELL_NR.get(m); };
const einfrieren = (x) => { for (const k of ['plan', 'punkte', 'unter']) if (Array.isArray(x[k])) { x[k].forEach((p) => typeof p === 'object' && Object.freeze(p)); Object.freeze(x[k]); } return Object.freeze(x); };
const spiegleY = (punkte) => punkte.map((p) => ({ x: p.x, y: -p.y, z: p.z }));
export function leitungswege(aufbau, katalog = null, belege = null) {
  const typen = [...new Set((aufbau.bauteile ?? []).map((b) => b.typ))].sort();
  const schluessel = JSON.stringify([aufbau.traeger ?? [], aufbau.bauteile ?? [], (aufbau.leitungen ?? []).map((l) => [l.id, l.von, l.nach, l.seite ?? 'oben', l.bogen_mm ?? null, l.mechanik ?? null, l.querschnitt_mm2 ?? null]),
    typen.map((t) => [t, belege?.get?.(t) ?? null]), katalog ? typen.map((t) => katalogKarte(katalog).get(t) ?? null) : null, modellNr(katalog?.modelle)]);
  const alt = WEGE.get(schluessel); if (alt) return new Map(alt);
  const E = wegEingabe(aufbau, katalog, belege), W = wegeRechnen(E), WU = wegeRechnen(E.unten), aus = new Map();
  for (const w of E.leitungen) { const x = W.get(w.id); if (x) aus.set(w.id, einfrieren({ ...x, seite: 'oben', von: w.von, nach: w.nach, a: w.a, b: w.b, r: w.r })); }
  for (const w of E.unten.leitungen) { const x = WU.get(w.id); if (x) aus.set(w.id, einfrieren({ ...x, punkte: spiegleY(x.punkte), seite: 'unten', von: w.von, nach: w.nach, a: w.a, b: w.b, r: w.r })); }
  WEGE.set(schluessel, aus); if (WEGE.size > WEGE_MAX) WEGE.delete(WEGE.keys().next().value);
  return new Map(aus);
}
// Schlauch einer Leitung aus ihrem Weg: { l, seite, von, nach, a, b, weg, radius, aussen, linie, strecken, box } in Koordinaten relativ zur Trägerfläche
function rohrAus(l, w) {
  const m = leitungsMasse(l), seite = w.seite === 'unten' || l.seite === 'unten' ? 'unten' : 'oben', linie = w.punkte, strecken = [];
  for (let i = 0; i + 1 < linie.length; i++) {
    const p = linie[i], q = linie[i + 1];
    if (seite === 'unten') {
      if (q.y > 0 && p.y > 0) continue;   // im Loch der Platine: dort sitzt das Lötauge
      strecken.push({ a: p.y > 0 ? { ...p, y: 0 } : p, b: q.y > 0 ? { ...q, y: 0 } : q });
    } else {
      if (q.y < 0 && p.y < 0) continue;   // im Loch: dort ist nur das Loch selbst (Art „loch“)
      strecken.push({ a: p.y < 0 ? { ...p, y: 0 } : p, b: q.y < 0 ? { ...q, y: 0 } : q });
    }
  }
  const xs = linie.map((p) => p.x), ys = linie.map((p) => p.y), zs = linie.map((p) => p.z), r = m.aussen_mm / 2;
  return { l, seite, von: w.von, nach: w.nach, a: w.a, b: w.b, weg: w, radius: r, aussen: m, linie, strecken, box: { x0: Math.min(...xs) - r, x1: Math.max(...xs) + r, y0: Math.min(...ys) - r, y1: Math.max(...ys) + r, z0: Math.min(...zs) - r, z1: Math.max(...zs) + r } };
}
// Schlauch einer Leitung. aenderung: zum Probieren andere Enden { von?, nach? } oder eine andere Höhe { hoehe } (null: die Suche wählt); dann wird nur
// diese Leitung neu verlegt, die anderen bleiben. kontext: { katalog, belege } wie bei kollisionen.
export function leitungRohr(aufbau, l, aenderung = null, { katalog = null, belege = null } = {}) {
  const W = leitungswege(aufbau, katalog, belege);
  if (!aenderung) { const w = W.get(l.id); return w ? rohrAus(l, w) : null; }
  const x = { ...l, ...(aenderung.von ? { von: aenderung.von } : {}), ...(aenderung.nach ? { nach: aenderung.nach } : {}) };
  if ('hoehe' in aenderung) { if (aenderung.hoehe) x.bogen_mm = aenderung.hoehe; else delete x.bogen_mm; }
  const seite = x.seite === 'unten' ? 'unten' : 'oben';
  const E = wegEingabe({ ...aufbau, leitungen: [x] }, katalog, belege), seiteE = seite === 'unten' ? E.unten : E, w = seiteE.leitungen[0]; if (!w) return null;
  const andere = new Map(), radien = new Map();
  for (const [id, q] of W) {
    if ((q.seite ?? 'oben') !== seite) continue;
    andere.set(id, seite === 'unten' ? { ...q, punkte: spiegleY(q.punkte) } : q);
    radien.set(id, q.r);
  }
  const weg = wegEinzeln(w, { koerper: seiteE.koerper, pfosten: seiteE.pfosten, stangen: seiteE.stangen, andere, radien });
  const punkte = seite === 'unten' ? spiegleY(weg.punkte) : weg.punkte;
  return rohrAus(x, { ...weg, punkte, seite, von: w.von, nach: w.nach, a: w.a, b: w.b, r: w.r });
}
function rohre(aufbau, katalog = null, belege = null) {
  const W = leitungswege(aufbau, katalog, belege), da = [], offen = [];
  for (const l of aufbau.leitungen ?? []) {
    const w = W.get(l.id);
    if (w) da.push(rohrAus(l, w)); else offen.push({ teil: l.id, grund: 'Steckbrücke zu einem Teil neben dem Träger oder ohne Loch: Verlauf nicht geprüft' });
  }
  return { da, offen };
}
// Hülle um r aufgeblasen (Ecken der Rechtecke eckig statt rund: sichere Seite, höchstens r·(√2 − 1) zu viel)
const dick = (h, r) => (h.art === 'kreis' ? { ...h, r: h.r + r, y0: (h.y0 ?? 0) - r, y1: (h.y1 ?? h.hoehe) + r } : { ...h, hl: h.hl + r, hb: h.hb + r, y0: (h.y0 ?? 0) - r, y1: (h.y1 ?? h.hoehe) + r });
const boxFern = (A, B) => A.x0 > B.x1 || B.x0 > A.x1 || A.z0 > B.z1 || B.z0 > A.z1;
const huellBox = (h) => { const e = h.art === 'kreis' ? h.r : Math.hypot(h.hl, h.hb); return { x0: h.cx - e, x1: h.cx + e, z0: h.cz - e, z1: h.cz + e }; };
const streckenBox = (S, r) => { const xs = S.flatMap((s) => [s.a.x, s.b.x]), zs = S.flatMap((s) => [s.a.z, s.b.z]); return { x0: Math.min(...xs) - r, x1: Math.max(...xs) + r, z0: Math.min(...zs) - r, z1: Math.max(...zs) + r }; };
// Beine eines Teils für die Prüfung gegen Brücken: gebogene und LED-Beine (beinStrecken), Beine liegender Teile (axialBeinWege)
function teilBeine(aufbau, d) {
  if (d.beine.length) return d.beine;
  if (d.masse.form !== 'axial') return [];
  const P = Object.entries(pinPunkte(aufbau, d.teil.pins)); if (P.length !== 2) return [];
  const w = axialBeinWege({ x: P[0][1].x, y: 0, z: P[0][1].z }, { x: P[1][1].x, y: 0, z: P[1][1].z }, d.masse); if (!w) return [];
  const aus = [];
  for (const [pin, pts] of [[P[0][0], w.a], [P[1][0], w.b]]) for (let i = 0; i + 1 < pts.length; i++) aus.push({ pin, a: { ...pts[i], y: Math.max(0, pts[i].y) }, b: pts[i + 1], radius: 0 });
  return aus;
}
// Durchgesteckte Beinenden eines Bauteils unter einer Platine (Lötseite): Strecken von y = 0 bis y = −(TIEF − Plattendicke)
function teilBeineUnten(aufbau, teil) {
  const T = new Map((aufbau.traeger ?? []).map((t) => [t.id, t])), aus = [];
  for (const [pin, ref] of Object.entries(teil.pins ?? {})) {
    if (typeof ref !== 'string' || !ref.includes(':')) continue;
    const i = ref.indexOf(':'), t = T.get(ref.slice(0, i)); if (!hatUnterseite(t)) continue;
    const ueberstand = Math.max(0, TIEF - traegerMasse(t).hoehe), q = lochWelt(t, ref.slice(i + 1), 'unten');
    if (q && ueberstand > EPS) aus.push({ pin, a: { x: q.x, y: 0, z: q.z }, b: { x: q.x, y: -ueberstand, z: q.z }, radius: PIN_R });
  }
  return aus;
}
const mm = (x) => String(r2(x)).replace('.', ',');
// Konflikte der Brücken mit Teilen (da: Hüllen aus huellen) und untereinander. nur: Kennung einer Brücke, deren Paare mit den anderen allein zählen.
function rohrTeil(r, d, B) {
  const aus = [], h = d.h, durch = `Außen-Ø ${mm(r.aussen.aussen_mm)} mm, ${r.aussen.herkunft.aussen_mm}; Körper: ${d.masse.fundstelle}`;
  const anPin = [r.l.von, r.l.nach].some((e) => typeof e === 'string' && e.startsWith(d.teil.id + '.'));   // Brücke am Pin des Teils: Verlauf am Teil nicht modelliert
  // Auf der Lötseite (seite: 'unten') liegen die Bauteilkörper auf der anderen Seite der Platine; dort zählen nur fremde durchgesteckte Beine
  if (r.seite !== 'unten' && h && !anPin) {
    const H = dick(h, r.radius);
    if (!boxFern(r.box, huellBox(H)) && r.box.y1 > (H.y0 ?? 0)) {
      let t = -Infinity; for (const s of r.strecken) { const v = streckeIn(H, s); if (v > t) t = v; }
      if (t > EPS) {
        // Ein Ende unter dem Körper: Dort lässt sich gar kein Draht stecken. Das ist der Grund, nicht der Verlauf. Schwebt der Körper so hoch, dass der
        // Draht darunter herausfahren kann (Unterkante ab hoeheMin + Schlauchradius + LUFT, wie public/ohm/wege.js), liegt es am Verlauf (Befund B5).
        const tief = (h.y0 ?? 0) < hoeheMin(r.aussen) + r.radius + LUFT;
        const unter = tief ? [['von', r.a, r.von], ['nach', r.b, r.nach]].filter(([, p]) => punktIn(H, { x: p.x, y: ((H.y0 ?? 0) + (H.y1 ?? H.hoehe)) / 2, z: p.z }) > EPS) : [];
        const grund = unter.length
          ? `Steckbrücke ${r.l.id}: ${unter.map(([e, , loch]) => `Ende „${e}“ steckt in ${loch.slice(loch.indexOf(':') + 1)}`).join(' und ')} unter dem Körper von ${d.teil.id}. Dort lässt sich kein Draht stecken, ohne durch ${d.teil.id} zu gehen (${durch})`
          : `Steckbrücke ${r.l.id} läuft durch den Körper von ${d.teil.id} (${mm(t)} mm tief${r.weg?.kein_weg ? '; kein freier Weg gefunden, die Brücke läuft über allem' : ''}; ${durch})`;
        aus.push({ a: r.l.id, b: d.teil.id, art: 'leitung', ueberlappung_mm: r2(t), ...(unter.length ? { enden: unter.map(([e]) => e) } : {}), grund });
      }
    }
  }
  const beine = r.seite === 'unten' ? B.unten : B.oben;
  if (!beine.liste.length || boxFern(r.box, beine.box)) return aus;
  // Die Steige an einem Ende steht, wo das Loch ist: Trifft sie ein Bein, liegt es am Ende (enden), nicht am Weg
  const steige = (s) => [['von', r.a, r.von], ['nach', r.b, r.nach]].find(([, p]) => Math.hypot(s.a.x - p.x, s.a.z - p.z) < 1e-6 && Math.hypot(s.b.x - p.x, s.b.z - p.z) < 1e-6);
  const eng = new Map();
  for (const s of r.strecken) for (const q of beine.liste) {
    if ([r.von, r.nach].includes(d.teil.pins?.[q.pin])) continue;
    const ab = streckenAbstand(s, q), g = r.radius + q.radius;
    if (ab < g - EPS && ab < (eng.get(q.pin)?.ab ?? Infinity)) eng.set(q.pin, { ab, g, ende: steige(s) });
  }
  for (const [pin, { ab, g, ende }] of eng) aus.push({ a: r.l.id, b: `${d.teil.id}.${pin}`, art: 'leitung', ueberlappung_mm: r2(g - ab), abstand_mm: r3(ab), huellmass_mm: r3(g), ...(ende ? { enden: [ende[0]] } : {}),
    grund: ende
      ? `Steckbrücke ${r.l.id}: Ende „${ende[0]}“ in ${ende[2].slice(ende[2].indexOf(':') + 1)} steht am Bein ${d.teil.id}.${pin}: Achsabstand ${mm(ab)} mm, nötig ${mm(g)} mm (Außen-Ø ${mm(r.aussen.aussen_mm)} mm, ${r.aussen.herkunft.aussen_mm}). Dort lässt sich kein Draht stecken, ohne das Bein zu berühren; isoliert kein Kurzschluss, solange die Isolierung heil ist`
      : `Steckbrücke ${r.l.id} drückt gegen das Bein ${d.teil.id}.${pin}: Achsabstand ${mm(ab)} mm, nötig ${mm(g)} mm (Außen-Ø ${mm(r.aussen.aussen_mm)} mm, ${r.aussen.herkunft.aussen_mm}). Isoliert: kein Kurzschluss, solange die Isolierung heil ist` });
  return aus;
}
function rohrPaar(p, q) {
  if (p.seite !== q.seite) return null;   // Ober- und Unterseite sind durch die Platine getrennt
  if (boxFern(p.box, q.box)) return null;
  if ([p.von, p.nach].some((l) => [q.von, q.nach].includes(l))) return null;   // gemeinsames Loch: Art „loch“ (bzw. gemeinsames Lötauge unten)
  let min = Infinity; const g = p.radius + q.radius;
  for (const s of p.strecken) for (const t of q.strecken) { const ab = streckenAbstand(s, t); if (ab < min) min = ab; }
  if (!(min < g - EPS)) return null;
  return { a: p.l.id, b: q.l.id, art: 'leitung', ueberlappung_mm: r2(g - min), abstand_mm: r3(min), huellmass_mm: r3(g),
    grund: `Steckbrücken ${p.l.id} und ${q.l.id} liegen im Modell ineinander: Achsabstand ${mm(min)} mm, nötig ${mm(g)} mm. Beide isoliert; eine liegt auf der anderen oder wird verdrängt` };
}
function rohrKonflikte(R, da, aufbau, { untereinander = true, nur = null } = {}) {
  const aus = [];
  for (const d of da) {
    const obenListe = teilBeine(aufbau, d), untenListe = teilBeineUnten(aufbau, d);
    const B = { oben: { liste: obenListe, box: obenListe.length ? streckenBox(obenListe, 1) : null }, unten: { liste: untenListe, box: untenListe.length ? streckenBox(untenListe, 1) : null } };
    for (const r of R) if (!nur || r.l.id === nur) aus.push(...rohrTeil(r, d, B));
  }
  if (!untereinander) return aus;
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
    if (nur && R[i].l.id !== nur && R[j].l.id !== nur) continue;
    const k = rohrPaar(R[i], R[j]); if (k) aus.push(k);
  }
  return aus;
}

// Vorschläge für Steckbrücken: Den Weg sucht wege.js schon um alle Körper herum. Was dann noch kollidiert, liegt an einem Ende (unter einem Körper,
// zu nah an einem Bein), an einer gewählten Höhe oder an einer gemessenen Länge. Vorschläge: eine gewählte Höhe freigeben (die Suche wählt sie) oder ein
// Ende im selben Streifen umstecken (netzgleich, freies Loch). Jeder Vorschlag muss alle Kollisionen dieser Brücke aufheben und darf keine neue erzeugen.
// → { leitungen: [{ leitung, bogen_mm_alt?, bogen_mm_neu?, von_neu?, nach_neu?, laenge_mm_alt, laenge_mm_neu, grund }], rest: [Konflikt mit grund], vorher, nachher }
const PROBEN_GANZ = 4;   // höchstens so viele Kandidaten je Brücke mit allen Brücken neu verlegt prüfen (die ersten nach kürzestem Umstecken)
export function leitungenAufloesen(aufbau, katalog, { belege = null, leitungen = null } = {}) {
  const vorher = kollisionen(aufbau, katalog, belege), erlaubt = leitungen ? new Set(leitungen) : null;
  const x = structuredClone(aufbau), aend = [], gruende = new Map(), kontext = { katalog, belege };
  const besetzt = new Set(belegung(aufbau).keys());
  let stand = new Set(vorher.kollisionen.filter((k) => k.art === 'leitung').map((k) => `${k.a}|${k.b}`));
  const betroffen = [...new Set(vorher.kollisionen.filter((k) => k.art === 'leitung').flatMap((k) => [k.a, k.b]).filter((s) => /^L/.test(s) && (x.leitungen ?? []).some((l) => l.id === s)))]
    .filter((id) => !erlaubt || erlaubt.has(id)).sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
  for (const id of betroffen) {
    const l = x.leitungen.find((q) => q.id === id), { da } = huellen(x, katalog, belege), alle = rohre(x, katalog, belege).da, andere = alle.filter((r) => r.l.id !== id);
    const zaehle = (r) => rohrKonflikte([r, ...andere], da, x, { nur: id }).length;
    const jetzt = alle.find((r) => r.l.id === id); if (!jetzt || !zaehle(jetzt)) continue;
    const m = leitungsMasse(l), kandidaten = [];
    if (m.bogen_mm) kandidaten.push({ hoehe: null });
    for (const ende of ['von', 'nach']) {
      if (!l[ende].includes(':')) continue;   // Pin eines Teils: umstecken hieße das Teil bewegen
      for (const z of streifenFrei(x, l[ende], besetzt)) if (z !== jetzt.von && z !== jetzt.nach) kandidaten.push({ [ende]: z, ende });
    }
    const gut = [];
    for (const k of kandidaten) {
      const r = leitungRohr(x, l, k, kontext); if (!r || zaehle(r) || r.weg.laenge_zu_kurz || r.weg.laenge_zu_lang) continue;
      gut.push({ ...k, r, weg: k.ende ? Math.hypot(r.a.x - jetzt.a.x, r.a.z - jetzt.a.z) + Math.hypot(r.b.x - jetzt.b.x, r.b.z - jetzt.b.z) : 0 });
    }
    gut.sort((a, b) => a.weg - b.weg);
    // Einzeln gelten die anderen Brücken als fest verlegt. Übernommen wird aber in der Reihenfolge des Aufbaus: Darum wird jeder Kandidat mit allen
    // Brücken neu verlegt geprüft. Er gilt nur, wenn die Brücke danach frei ist und keine neue Kollision entsteht; die Länge kommt aus diesem Lauf
    // (Befund B4 von Gemini Carbon: Ein Vorschlag erzeugte nach dem Übernehmen eine neue Kollision und nannte eine falsche Länge).
    let best = null;
    for (const k of gut.slice(0, PROBEN_GANZ)) {
      const x2 = structuredClone(x), l2 = x2.leitungen.find((q) => q.id === id);
      if (k.ende) l2[k.ende] = k[k.ende]; else delete l2.bogen_mm;
      const nachK = kollisionen(x2, katalog, belege).kollisionen.filter((q) => q.art === 'leitung');
      if (nachK.some((q) => q.a === id || q.b === id) || nachK.some((q) => !stand.has(`${q.a}|${q.b}`))) continue;
      best = { ...k, laenge: leitungswege(x2, katalog, belege).get(id)?.laenge_mm ?? k.r.weg.laenge_mm, nachK };
      break;
    }
    if (!best) {
      const unter = vorher.kollisionen.some((k) => k.a === id && k.enden?.length);
      gruende.set(id, unter ? 'kein freies Loch im selben Streifen liegt außerhalb des Körpers; das Teil anders setzen (Platine zur Kante oder auf die andere Seite)'
        : m.laenge_mm !== undefined ? 'Länge gemessen, und kein freies Loch im selben Streifen hebt die Kollision auf' : 'kein freies Loch im selben Streifen hebt die Kollision auf');
      continue;
    }
    stand = new Set(best.nachK.map((q) => `${q.a}|${q.b}`));
    const alt = jetzt.weg.laenge_mm, neu = best.laenge, z = { leitung: id, laenge_mm_alt: alt, laenge_mm_neu: neu };
    if ('hoehe' in best && !best.ende) { z.bogen_mm_alt = m.bogen_mm; z.bogen_mm_neu = null; z.grund = `gewählte Höhe ${mm(m.bogen_mm)} mm freigeben: Die Suche legt die Brücke auf ${mm(best.r.weg.hoehe)} mm; abgewickelt ${mm(neu)} statt ${mm(alt)} mm`; delete l.bogen_mm; }
    else { const e = best.ende; z[`${e}_neu`] = best[e]; z[`${e}_alt`] = l[e]; z.grund = `Ende „${e}“ von ${l[e]} nach ${best[e]} (selber Streifen, Netz bleibt); abgewickelt ${mm(neu)} statt ${mm(alt)} mm`; besetzt.delete(l[e]); besetzt.add(best[e]); l[e] = best[e]; }
    l.laenge_mm = neu; aend.push(z);
  }
  const nach = kollisionen(x, katalog, belege);
  const rest = nach.kollisionen.filter((k) => k.art === 'leitung').map((k) => {
    const g = [k.a, k.b].map((s) => gruende.get(s) && `${s}: ${gruende.get(s)}`).filter(Boolean);
    const teil = String(k.b).split('.')[0], t = (x.bauteile ?? []).find((q) => q.id === teil);
    const biegen = t && beineVon(katalogKarte(katalog).get(t.typ), belege?.get?.(t.typ) ?? null) ? `; ${teil} kann ausweichen: Beine biegen (aufloesen mit weg „biegen“)` : '';
    return { ...k, grund: `${k.grund}; ${g.length ? `mit der Brücke allein nicht lösbar (${g.join('; ')})` : 'bleibt'}${biegen}${erlaubt && ![k.a, k.b].some((s) => erlaubt.has(s)) ? ' (Leitung durfte nicht geändert werden)' : ''}` };
  });
  const gleich = netzeGleich(aufbau, x);
  if (!gleich) return { leitungen: [], rest: vorher.kollisionen.filter((k) => k.art === 'leitung').map((k) => ({ ...k, grund: `${k.grund}; Vorschlag hätte Netze verändert, verworfen` })), vorher: rest.length, nachher: rest.length, netze_gleich: true, verworfen: true };
  return { leitungen: aend, rest, vorher: vorher.kollisionen.filter((k) => k.art === 'leitung').length, nachher: rest.length, netze_gleich: gleich };
}

// ── Mechanik: Halt, Biegeradius, abgewickelte Länge ──────────────────────────────────────────────────────────────────────────────
// mechanikPruefen(aufbau, katalog, { belege?, traeger?: { S1: { draht_max_mm: { wert, quelle, … }, … } } })
// → { halt: [steckerPruefen …], leitungen: [{ leitung, laenge_mm, bogen_mm, radius_mm, innen_mm, status, text, herkunft }],
//     beine: [{ teil, pin, laenge_mm, ueber_mm, einstecktiefe_moeglich_mm, radius_innen_mm, herkunft }], offen: [{ teil, grund }] }
export function mechanikPruefen(aufbau, katalog, { belege = null, traeger = null } = {}) {
  const K = katalogKarte(katalog), halt = [], leit = [], beine = [], offen = [];
  const T = new Map((aufbau.traeger ?? []).map((t) => [t.id, t]));
  const mech = (loch) => { const t = T.get(loch.slice(0, loch.indexOf(':'))); return { m: traegerMechanik(t, traeger?.[t?.id]), dicke: t ? traegerMasse(t).hoehe : null }; };
  // Beine der Bauteile mit belegten Beindaten
  for (const b of aufbau.bauteile ?? []) {
    const e = K.get(b.typ), bel = belege?.get?.(b.typ) ?? null, bd = beineVon(e, bel);
    const pins = Object.entries(b.pins ?? {}).filter(([, r]) => typeof r === 'string' && r.includes(':'));
    if (!pins.length) continue;
    if (!bd) { offen.push({ teil: b.id, grund: 'Beinlänge und Drahtstärke nicht belegt: Halt nicht geprüft' }); continue; }
    const bg = b.biegung ?? null, d = bg ? Math.hypot(...bg.versatz_mm) : 0, R = mittenRadius(bd, bg), h = bg ? bg.hoehe_mm : (b.modell === 'led' ? LED_GERADE.hoehe : 0);
    const ueber = bg ? laengeUeber(h, d, R) : h, L = beinLaengen(bd, pins.map(([n]) => n)), ri = innenRadius(bd, bg);
    const dr = { wert: bd.draht_quadrat_mm ?? bd.draht_mm ?? drahtDicke(bd), groesst: drahtDicke(bd), art: bd.draht_quadrat_mm ? 'vierkant' : 'rund', herkunft: bd.fundstelle };
    if (!(dr.wert > 0)) dr.wert = null;
    for (const [pin, loch] of pins) {
      const moeglich = r2(L[pin].mm - ueber), { m, dicke } = mech(loch);
      beine.push({ teil: b.id, pin, laenge_mm: L[pin].mm, ueber_mm: r2(ueber), einstecktiefe_moeglich_mm: moeglich, ...(bg ? { radius_innen_mm: ri.wert, radius_mitte_mm: r2(R), radius_herkunft: ri.herkunft } : {}),
        herkunft: `${L[pin].rechnung} (${bd.fundstelle}); über dem Brett ${mm(ueber)} mm${bg ? '' : b.modell === 'led' ? ' (Flansch 1,6 mm, Modellmaß)' : ''}` });
      halt.push(steckerPruefen({ stecker: `${b.id}.${pin}`, loch, draht: dr, tiefe: { wert: moeglich, herkunft: `Beinlänge ${mm(L[pin].mm)} − ${mm(ueber)} über dem Brett` }, haltekraft_n: kraftLesen(b.werte?.haltekraft_n) }, m, dicke));
    }
  }
  // Steckbrücken: Weg, Höhe, Radien und Länge aus der Wegsuche (dieselben wie im 3D-Bild und in den Kollisionen)
  const W = leitungswege(aufbau, katalog, belege);
  for (const l of aufbau.leitungen ?? []) {
    const w = W.get(l.id);
    if (!w) { offen.push({ teil: l.id, grund: 'Steckbrücke ohne zwei Löcher: Mechanik nicht geprüft' }); continue; }
    const m = leitungsMasse(l), innen = w.rho_min - m.aussen_mm / 2;
    let status = 'offen', text = `kleinster Radius der Biegungen ${mm(w.rho_min)} mm (Mitte), innen ${mm(innen)} mm; Höhe ${mm(w.hoehe)} mm ${w.seite === 'unten' ? 'unter der Platine' : 'über dem Brett'}`;
    if (innen < -1e-9) { status = 'fehler'; text += ': Der Schlauch faltet sich in sich selbst (Innenradius unter 0), so lässt sich die Brücke nicht biegen.'; }
    else if (m.biegeradius_innen_min_mm !== undefined) { status = innen >= m.biegeradius_innen_min_mm - 1e-9 ? 'ok' : 'fehler'; text += `; Mindestradius ${mm(m.biegeradius_innen_min_mm)} mm (${m.herkunft.biegeradius_innen_min_mm})`; }
    else text += '; Mindestbiegeradius der Brücke nicht belegt (Messwert oder Datenblatt eintragen)';
    if (w.laenge_zu_kurz) { status = 'fehler'; text += `; gemessene Länge ${mm(m.laenge_mm)} mm reicht für keinen freien Weg (kürzester ${mm(w.laenge_mm)} mm)`; }
    if (w.laenge_zu_lang) { status = 'fehler'; text += `; gemessene Länge ${mm(m.laenge_mm)} mm passt auf keiner Höhe zu einem freien Weg (gezeichnet ist der kürzeste mit ${mm(w.laenge_mm)} mm)`; }
    if (w.kein_weg) text += '; kein freier Weg gefunden, die Brücke läuft über allem';
    leit.push({ leitung: l.id, laenge_mm: w.laenge_mm, hoehe_mm: r2(w.hoehe), bogen_mm: r2(w.hoehe), radius_mm: r3(w.rho_min), innen_mm: r3(innen), knicke: Math.max(0, w.plan.length - 2), status, text, herkunft: { ...m.herkunft, weg: 'Wegsuche von Ohmwerk (public/ohm/wege.js) um Körper, Pins und ältere Brücken' } });
    for (const [ende, loch] of [['von', w.von], ['nach', w.nach]]) {
      const { m: tm, dicke } = mech(loch);
      halt.push(steckerPruefen({ stecker: `${l.id}.${ende}`, loch, draht: { wert: m.leiter_mm, art: 'rund', herkunft: m.herkunft.leiter_mm }, tiefe: { wert: m.einstecktiefe_mm, herkunft: m.herkunft.einstecktiefe_mm }, haltekraft_n: kraftLesen(l.mechanik?.haltekraft_n) }, tm, dicke));
    }
  }
  return { halt, leitungen: leit, beine, offen };
}

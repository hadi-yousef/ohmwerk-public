// Eigene Bauteil-Modelle von Ohmwerk als Asset für die Modellsammlung der Content Engine. Entscheidung vom 17.12.2026: Die fertigen
// eigenen Modelle kommen als Asset in die Modellsammlung und damit in deren Store. Dieses Werkzeug schreibt nur in den eigenen Ausgabeordner
// (ausgabe/modellsammlung/<id>/); die Modellsammlung wird nur gelesen. Das Einspielen (Kopieren in die Modellsammlung) ist ein eigener Schritt.
// Je Asset, gegliedert wie in der Modellsammlung (docs/ASSETS.md, Abschnitt 3):
//   bauteile/<stamm>.py         Modell, eigenständig: Skript aus modelle/blender/ mit eingebettetem Baukasten (eigener Namensraum, weil die Modelle Namen
//                               wie Z_OBEN oder Druck selbst belegen) und der Schnittstelle baue(fassung, ort, drehung, massstab, auf_tisch) → Gruppe
//   bauteile/<stamm>_bauen.py   .blend mit allen Fassungen als Asset, je Fassung eine .glb (Anker mit ow_anker, Teile mit ow_teil), Probebilder, Katalogbild
//   bauteile/pruefe_<stamm>.py  Prüfung wie tests/modelle-eigene.test.mjs (Werte aus bauteile/modelle.json eingebettet), Gegenproben, pruefung_merken
//   bauteile/<id>.asset.js      Eintrag nach _vorlage.asset.js der Modellsammlung, nur Daten
//   assets/<id>/                Ergebnis der Läufe von Bau- und Prüfskript (mit der Modellsammlung als Bibliotheksort, Ausgabe hierher)
// stamm = id mit „_“ statt „-“ (Regel des Stores: Python-Quellen nur mit dem Stamm der id).
// Ort der Modellsammlung: Umgebungsvariable MODELLSAMMLUNG, sonst Einstellung modellsammlung.ordner (einstellungen.beispiel.json). Blender: BLENDER oder
// der übliche Ort (blender() in werkzeuge/plattform.mjs).
//   node werkzeuge/modellsammlung.mjs [ids…] [--nur-skripte | --nur-pruefen] [--ziel <ordner>] [--parallel <n>] [--json]
// Blender läuft einmal zur Zeit, jeder Start erst bei mindestens 8,4 GB freiem Speicher (SPEICHER_NOETIG); --nur-pruefen prüft fertige Dateien neu.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, laufen } from './plattform.mjs';
import { blenderSkript, speicherFrei } from './ohm/plattform.mjs';
import { einstellungen, pfad } from './ohm/einstellungen.mjs';
import { glbMasse } from './ohm/glb.mjs';

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKRIPTE = join(WURZEL, 'modelle', 'blender'), VORLAGEN = join(WURZEL, 'werkzeuge', 'modellsammlung');
const RASTER = 2.54;          // [Norm] Stiftraster der Werkbank
const TOL_ANKER = 0.05;       // Vorgabe des Auftrags (wie tests/modelle-eigene.test.mjs): Anker höchstens 0,05 mm neben dem Rasterpunkt
const TEXT_MAX = 2000;        // eintragSicher() im Store der Modellsammlung kürzt Texte auf 2000 Zeichen
export const stammVon = (id) => id.replace(/-/g, '_');

// ── Was exportiert wird. quellen: Modell und Fassung aus bauteile/modelle.json, wahl = Argumente für fuer_ohmwerk() im Skript;
//    alle: jede Fassung des Modells, Wahl über dieses Argument. farbe: Grundfarbe des Körpers aus _materialien() des Skripts (Kachel im Regal).
export const EXPORTE = [
  { id: 'esp32-s3-devkitc1', skript: 'esp32_s3_devkitc1', name: 'ESP32-S3-DevKitC-1 v1.1', unter: 'Entwicklungsboard von Espressif, 44 Pins, 2 × Micro-USB', farbe: '#16161a',
    quellen: [{ modell: 'esp32-s3-devkitc-1', fassung: 'v1-1', id: 'v1-1', wahl: {} }],
    marken: [{ anker: 'ANKER_USB', text: 'USB' }, { anker: 'ANKER_BOOT', text: 'BOOT', seite: 'oben' }, { anker: 'J1-1', text: 'J1-1' }],
    stichwoerter: ['ESP32', 'ESP32-S3', 'Board', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Nachbau des ESP32-S3-DevKitC-1 v1.1 von Espressif: Umriss, Stiftraster und Lage der Teile nach der Maßzeichnung (DXF) von Espressif, das Modul nach dem Datenblatt ESP32-S3-WROOM-1, zwei Micro-USB-Buchsen wie bei v1.1. Maßhaltig in Umriss, Raster und Lage der Teile, nicht in den Höhen der Kleinteile (geschätzt). Jeder Stift ist ein Anker auf der Auflage (J1-1 … J3-22).' },
  { id: 'esp32-s3-n16r8', skript: 'esp32_s3_n16r8', name: 'ESP32-S3 N16R8 mit 2 × USB-C', unter: 'Board nach YD-ESP32-S3, 44 Pins, PCB-Antenne oder U.FL', farbe: '#16161a',
    quellen: [{ modell: 'esp32-s3-devkitc-1-n16r8', fassung: '2x-usb-c', id: 'pcb', wahl: { antenne: 'pcb' } },
      { modell: 'esp32-s3-devkitc-1-n16r8-ufl', fassung: '2x-usb-c-ufl', id: 'ufl', wahl: { antenne: 'ufl' } }],
    marken: [{ anker: 'ANKER_USB', text: 'USB' }, { anker: 'ANKER_USB_COM', text: 'COM' }, { anker: 'ANKER_ANTENNE', text: 'Antenne', seite: 'oben' }],
    stichwoerter: ['ESP32', 'ESP32-S3', 'N16R8', 'USB-C', 'Board', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Nachbau eines ESP32-S3-Boards N16R8 mit zwei USB-C-Buchsen (YD-ESP32-S3 von VCC-GND Studio) nach dessen Maßbild, Buchsen nach dem Datenblatt XUNPU TYPEC-304-BCP16, Modul nach dem Datenblatt ESP32-S3-WROOM-1. Maßhaltig in Umriss, Raster und Buchsen; Höhen der Kleinteile geschätzt, Reihenabstand nicht am Exemplar gemessen. Zwei Fassungen: PCB-Antenne (Schirm ohne Aufdruck, weil keiner belegt ist) und U.FL (Buchse und Aufdruck nach dem Produktbild des Händlers).' },
  { id: 'tft-gc9a01-rund', skript: 'tft_gc9a01', name: 'Rundes TFT 1,28″ GC9A01 (Ohmwerk)', unter: 'Modul AYWHP, 8 Stifte, Bildschirm aus', farbe: '#1a1a1c',
    quellen: [{ modell: 'tft-gc9a01-rund', fassung: 'aywhp', id: 'aywhp', wahl: {} }],
    marken: [{ anker: 'ANKER_ANZEIGE', text: 'Anzeige', seite: 'oben' }, { anker: 'GND', text: 'GND' }, { anker: 'BLK', text: 'BLK' }],
    stichwoerter: ['TFT', 'GC9A01', 'Display', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Rundes 1,28″-TFT mit GC9A01 auf der quadratischen Platine (AYWHP, 8 Stifte) in der Fassung von Ohmwerk: Bildschirm aus, kleine Texturen, Anker mit den Pinnamen auf der Auflage. Platinenmaße und Lage der Teile sind aus Fotos eines Exemplars abgelesen und nicht gegen ein Datenblatt geprüft, das Glas folgt der Zeichnung DM-TFTR128-446. Die Modellsammlung hat dasselbe Modul mit Bildschirm schon als tft-gc9a01.' },
  { id: 'tmc2209-stepstick', skript: 'tmc2209_stepstick', name: 'TMC2209 StepStick V2.0 (Ohmwerk)', unter: 'Schrittmotortreiber, 16 Stifte', farbe: '#111215',
    quellen: [{ modell: 'tmc2209-stepstick', fassung: 'v2-0', id: 'v2-0', wahl: {} }],
    marken: [{ anker: 'VM', text: 'VM' }, { anker: 'EN', text: 'EN' }, { anker: 'DIR', text: 'DIR' }],
    stichwoerter: ['TMC2209', 'StepStick', 'Schrittmotor', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Schrittmotortreiber TMC2209 auf StepStick V2.0: Umriss und Stiftraster nach der Pololu-Zeichnung, IC nach dem Datenblatt TMC2209, Bestückung aus Fotos eines Exemplars (Lagen auf etwa ±0,3 mm). Am Exemplar nicht mit dem Messschieber nachgemessen; Platinendicke und Trimmerhöhe sind Modellmaße. Die Modellsammlung hat schon tmc2209-v20; dieses Modell ist das von Ohmwerk mit Ankern auf der Auflage.' },
  { id: 'uln2003a-uln2803a', skript: 'uln2803_dip18', name: 'ULN2003A und ULN2803A (DIP)', unter: 'Darlington-Treiber, DIP-16 und DIP-18', farbe: '#17181b',
    quellen: [{ modell: 'uln2003a-dip16', fassung: 'dip16', id: 'uln2003a', wahl: { typ: 'uln2003a' } }, { modell: 'uln2803a-dip18', fassung: 'dip18', id: 'uln2803a', wahl: { typ: 'uln2803a' } }],
    marken: [{ anker: '1', text: 'Pin 1' }, { anker: '8', text: 'Pin 8' }],
    stichwoerter: ['ULN2003A', 'ULN2803A', 'DIP', 'IC', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Darlington-Treiber ULN2003A (DIP-16) und ULN2803A (DIP-18) nach den Gehäusezeichnungen von TI (N0016A) und ST (DIP-18): Länge und Breite in der Mitte der Toleranz, Körperhöhe 3,30, Raster 2,54, Reihen 7,62, Beine nach den Zeichnungen. Maßhaltig im Rahmen dieser Zeichnungen; der Abstand 0,85 mm über der Auflage ist eine Wahl innerhalb A1 ≥ 0,38.' },
  { id: 'endschalter-rollenhebel', skript: 'endschalter_rollenhebel', name: 'Endschalter mit Rollenhebel', unter: 'Mikroschalter SPDT, Bauform Omron SS', farbe: '#141417',
    quellen: [{ modell: 'endschalter-rollenhebel', fassung: 'rollenhebel', id: 'rollenhebel', wahl: {} }],
    marken: [{ anker: 'ANKER_COM', text: 'COM' }, { anker: 'ANKER_NO', text: 'NO' }, { anker: 'ANKER_NC', text: 'NC' }],
    stichwoerter: ['Endschalter', 'Mikroschalter', 'Rollenhebel', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Subminiatur-Mikroschalter mit Scharnier-Rollenhebel in der Bauform Omron SS (Datenblatt, SS-5GL2): Gehäuse 19,8 × 6,4 × 10,2, Löcher, Lötfahnen, Rolle und Betätigungsstellung nach dem Datenblatt. Hebel in Ruhestellung bei FP max.; Gelenk, Gabel und Hebelbreite aus der Zeichnung abgegriffen. Das Exemplar ist nicht mit dem Messschieber gemessen. Anker COM, NO und NC in den Löchern der Lötfahnen.' },
  { id: 'elko-jccon', skript: 'elko_jccon', name: 'Elkos JCCON (36 Werte)', unter: 'Radiale Elektrolytkondensatoren, 105 °C', farbe: '#124a2f',
    quellen: [{ modell: 'elko-jccon', alle: 'kuerzel' }],
    marken: [{ anker: '+', text: 'Plus' }, { anker: '-', text: 'Minus' }, { anker: 'ANKER_KOPF', text: 'Deckel', seite: 'oben' }],
    stichwoerter: ['Elko', 'Kondensator', 'JCCON', 'radial', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Radiale Elektrolytkondensatoren der Serie JCCON in den 36 Werten eines Sortiments: Durchmesser und Länge nach den Angaben des Sortiments, Beinabstand und Draht nach Nichicon VR (CAT.8100Z) und IEC 60384-4, Beine weich ins Raster 2,54 gebogen, Aufdruck aus der Schrift Inter. Der Abstand 0,8 mm zwischen Becher und Auflage ist Modellmaß von Ohmwerk.' },
  { id: 'kerko-scheibe', skript: 'kerko_scheibe', name: 'Keramik-Scheibenkondensatoren', unter: 'NIC NCD, 100 pF bis 100 nF', farbe: '#d47e28',
    quellen: [{ modell: 'kerko-scheibe', alle: 'wert' }],
    marken: [{ anker: '1', text: 'Bein 1' }, { anker: '2', text: 'Bein 2' }],
    stichwoerter: ['Kerko', 'Keramikkondensator', 'Kondensator', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Keramik-Scheibenkondensatoren nach NIC Components NCD (Class II/III): Höchstdurchmesser für 50/100 V, mittlere Dicke 3,0, Beinabstand 5,0 und Draht 0,6 nach dem Datenblatt, Beine ins Raster 5,08 gebogen, dreistelliger Aufdruck. Die Höhe des Scheibenrands über der Auflage ist Modellmaß von Ohmwerk; die Nennspannung der Sortimentsteile ist offen.' },
  { id: 'diode-axial', skript: 'diode_axial', name: 'Axiale Dioden (DO-41, DO-15, DO-201AD)', unter: 'FR107, 1N5399, FR207, 1N5408, 1N5822', farbe: '#191a1d',
    quellen: [{ modell: 'diode-axial', alle: 'kuerzel' }],
    marken: [{ anker: 'A', text: 'Anode' }, { anker: 'K', text: 'Kathode' }],
    stichwoerter: ['Diode', 'DO-41', 'DO-15', 'DO-201AD', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Axiale Gleichrichter- und Schottky-Dioden in DO-41, DO-15 und DO-201AD: Körper und Draht in der Mitte der Datenblattfenster (MCC, Vishay), Kathodenring und Aufdruck, Beine im Raster 2,54 gebogen. Maßhaltig innerhalb der Toleranz der Datenblätter; der Abstand 0,8 mm über der Auflage ist Modellmaß von Ohmwerk.' },
  { id: 'transistor-to92-ow', skript: 'transistor_to92', name: 'Transistoren TO-92 (14 Typen)', unter: 'NPN und PNP mit Pinfolge nach Datenblatt', farbe: '#1b1c1f',
    quellen: [{ modell: 'transistor-to92-ow', alle: 'kuerzel' }],
    marken: [{ anker: 'C', text: 'C' }, { anker: 'B', text: 'B' }, { anker: 'E', text: 'E' }],
    stichwoerter: ['Transistor', 'TO-92', 'NPN', 'PNP', 'Elektronik', 'Bauteil', 'Ohmwerk'],
    text: 'Bipolartransistoren im TO-92 in 14 Typen mit der Pinfolge des jeweiligen Datenblatts und zweizeiligem Aufdruck auf der Flachseite; Körper 4,60 × 3,60 × 4,50 innerhalb JEDEC TO-92. Die Gehäuseunterkante 3,60 mm über der Auflage ist Modellmaß von Ohmwerk (Spreizung der Beine von 1,27 auf 2,54).' },
];
// Namen, die die Schnittstelle (werkzeuge/modellsammlung/schnittstelle.py) und die Einbettung selbst anlegen; ein Modell darf sie nicht schon belegen
const EIGENE_NAMEN = ['SAMMLUNG_ID', 'FASSUNGEN_SAMMLUNG', 'FASSUNG_STANDARD', 'STEHHOEHE_MM', 'OwGruppe', 'gruppe_von', '_ow_kennzeichnen', '_SCHNITTSTELLE', '_OW_BAUKASTEN', '_ow_modul', 'baue_ohmwerk'];

// ── Ort der Modellsammlung ──
export function sammlungsOrt({ env = process.env, einst = einstellungen } = {}) {
  const roh = pfad(env.MODELLSAMMLUNG || '') || einst().modellsammlung?.ordner || '';
  if (!roh) throw new Error('Ort der Modellsammlung fehlt: Umgebungsvariable MODELLSAMMLUNG oder Einstellung modellsammlung.ordner setzen (Vorlage einstellungen.beispiel.json)');
  const ort = resolve(roh);
  for (const f of [join('3d', 'blender', 'bauteile', 'katalog.py'), join('3d', 'blender', 'bauteile', 'werkbank.py'), join('3d', 'blender', 'bausteine.py')])
    if (!existsSync(join(ort, f))) throw new Error(`Das ist kein Ordner einer Modellsammlung: ${f} fehlt in ${ort}`);
  return ort;
}

// Kennungen, die es in der Modellsammlung schon gibt: Dateinamen der Einträge, ihr Feld id (ohne sie auszuführen) und die Ordner der fertigen Dateien
export function vorhandeneIds(ort) {
  const ids = new Set(), b = join(ort, '3d', 'blender', 'bauteile');
  for (const f of readdirSync(b).filter((x) => x.endsWith('.asset.js') && !x.startsWith('_'))) {
    ids.add(f.slice(0, -9));
    const m = /\bid:\s*['"]([\w-]+)['"]/.exec(readFileSync(join(b, f), 'utf8')); if (m) ids.add(m[1]);
  }
  try { for (const d of readdirSync(join(ort, 'ausgabe', '3d', 'assets'))) ids.add(d); } catch { /* noch nichts gebaut */ }
  return ids;
}

// ── Herkunft: letzter Commit der Skripte, dazu ob sie seitdem geändert sind ──
export async function herkunft(dateien) {
  const g = git(); const rel = dateien.map((d) => join('modelle', 'blender', d));
  const log = g ? await laufen(g, ['log', '-1', '--format=%h %cs', '--', ...rel], { cwd: WURZEL }) : null;
  const stand = g ? await laufen(g, ['status', '--porcelain', '--', ...rel], { cwd: WURZEL }) : null;
  const [commit = 'ohne Git', datum = ''] = (log ?? '').trim().split(' ');
  return { commit: commit || 'ohne Git', datum, geaendert: !!(stand ?? '').trim() };
}

// ── Daten eines Assets aus bauteile/modelle.json und bauteile/katalog.json ──
const rund = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
const zahl = (v) => String(rund(v, 2)).replace('.', ',');
function blenderBox(bbox, steh, x = 0) {   // .glb (y oben) → Blender (z oben), mm, Teil steht auf z = 0
  return { lo: [bbox.min[0] + x, -bbox.max[2], bbox.min[1] + steh], hi: [bbox.max[0] + x, -bbox.min[2], bbox.max[1] + steh] };
}
// Kamera, die eine Box ganz zeigt: jede Ecke der Box im Bildwinkel (Sensor 36 mm breit wie die Vorgabe von Blender, Bild 4:3, also 27 mm hoch),
// Blick auf die Mitte der Box, 12 % Rand
function kamera(box, richtung, lens = 70) {
  const c = box.lo.map((v, i) => (v + box.hi[i]) / 2), n = Math.hypot(...richtung), d = richtung.map((v) => v / n);
  const kreuz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const rechts = norm(kreuz([0, 0, 1], d).some((v) => Math.abs(v) > 1e-9) ? kreuz([0, 0, 1], d) : [1, 0, 0]), hoch = kreuz(d, rechts);
  const tanB = 18 / lens, tanH = 13.5 / lens; let abstand = 0;
  for (let e = 0; e < 8; e++) {
    const p = [e & 1 ? box.hi[0] : box.lo[0], e & 2 ? box.hi[1] : box.lo[1], e & 4 ? box.hi[2] : box.lo[2]].map((v, i) => v - c[i]);
    const dot = (a) => a[0] * p[0] + a[1] * p[1] + a[2] * p[2], w = dot(d);
    abstand = Math.max(abstand, (Math.abs(dot(rechts)) * 1.12) / tanB + w, (Math.abs(dot(hoch)) * 1.12) / tanH + w);
  }
  return { pos: c.map((v, i) => rund(v + d[i] * abstand)), ziel: c.map((v) => rund(v)), lens };
}

export function vorbereiten(cfg, { modelle, katalog, glbOrdner = join(WURZEL, 'bauteile', 'modelle') }) {
  const K = new Map(katalog.bauteile.map((e) => [e.typ, e])), stamm = stammVon(cfg.id);
  const modell = (id) => { const m = modelle.modelle.find((x) => x.id === id && x.wurzel === 'ohmwerk'); if (!m) throw new Error(`${cfg.id}: Modell ${id} fehlt in bauteile/modelle.json`); return m; };
  const fassungen = cfg.quellen.flatMap((q) => {
    const m = modell(q.modell), liste = q.alle ? m.fassungen : [m.fassungen.find((f) => f.id === q.fassung)];
    if (liste.some((f) => !f)) throw new Error(`${cfg.id}: Fassung ${q.fassung} fehlt bei ${q.modell}`);
    return liste.map((f) => ({ m, f, id: q.alle ? f.id : q.id, wahl: q.alle ? { [q.alle]: f.id } : q.wahl }));
  }).map(({ m, f, id, wahl }) => {
    const e = f.einbau ?? {};
    if (e.drehung_y_grad || (e.versatz_mm ?? []).some((v) => v)) throw new Error(`${cfg.id}/${id}: Einbau mit Drehung oder Versatz wird nicht unterstützt`);
    const typ = f.frei?.typ ?? f.passt_zu_typ, k = K.get(typ);
    if (!k) throw new Error(`${cfg.id}/${id}: Katalogtyp ${typ} fehlt`);
    const anker = f.frei
      ? k.pins.map((p) => [f.frei.anker[p.name], f.frei.anker_mm[p.name], TOL_ANKER, `${p.name}: Lage in der .glb von Ohmwerk (bauteile/modelle.json, frei)`])
      : k.pins.map((p) => [p.name, [rund((p.dx ?? 0) * RASTER), 0, rund((p.dz ?? 0) * RASTER)], TOL_ANKER, `Katalog ${typ}: Raster 2,54 mm (dx ${p.dx ?? 0}, dz ${p.dz ?? 0})`]);
    const pruefungen = f.pruefungen.map(({ art, knoten, achse, anker: a, grenze, von, nach, soll, tol, ist, fundstelle }) =>
      Object.fromEntries(Object.entries({ art, knoten, achse, anker: a, grenze, von, nach, soll, tol, ist, fundstelle }).filter(([, v]) => v !== undefined)));
    // Gegenprobe schon hier: die .glb von Ohmwerk besteht dieselben Werte (sonst stimmen die eingebetteten Daten nicht)
    const g = glbMasse(join(glbOrdner, f.glb));
    for (const [n, p, tol] of anker) { const a = g.anker[n]; if (!a || a.some((v, i) => Math.abs(v - p[i]) > tol)) throw new Error(`${cfg.id}/${id}: Anker ${n} der .glb von Ohmwerk ${a} statt ${p}`); }
    for (const mk of cfg.marken) if (!g.anker[mk.anker]) throw new Error(`${cfg.id}/${id}: Marke an Anker ${mk.anker}, den es in ${f.glb} nicht gibt`);
    return { id, name: k.name, glb: `${stamm}_${id}.glb`, farbe: cfg.farbe, wahl, stehhoehe_mm: rund(-f.bbox_mm.min[1]), bbox: { min: f.bbox_mm.min, max: f.bbox_mm.max },
      anker, pruefungen, ohmwerk: { modell: m.id, fassung: f.id, glb: f.glb } };
  });
  const ids = fassungen.map((f) => f.id); if (new Set(ids).size !== ids.length) throw new Error(`${cfg.id}: Fassungen doppelt`);
  const f0 = fassungen[0], b0 = blenderBox(f0.bbox, f0.stehhoehe_mm);
  const bild = (teile, box, richtung) => ({ breite: 1600, hoehe: 1200, teile, ...kamera(box, richtung) });
  const ansichten = {
    schraeg: bild([[f0.id, [0, 0, f0.stehhoehe_mm]]], b0, [0.62, -1, 0.78]),
    oben: bild([[f0.id, [0, 0, f0.stehhoehe_mm]]], b0, [0, -0.02, 1]),
    vorn: bild([[f0.id, [0, 0, f0.stehhoehe_mm]]], b0, [0.12, -1, 0.3]),
  };
  if (fassungen.length > 1) {   // bis zu acht Fassungen nebeneinander, gleichmäßig aus der Liste gewählt, 3 mm Luft
    const n = Math.min(8, fassungen.length), wahl = [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (fassungen.length - 1)) / Math.max(1, n - 1))))].map((i) => fassungen[i]);
    let x = 0; const teile = [], boxen = [];
    for (const f of wahl) { const b = blenderBox(f.bbox, f.stehhoehe_mm); const ox = x - b.lo[0]; teile.push([f.id, [rund(ox), 0, f.stehhoehe_mm]]); boxen.push(blenderBox(f.bbox, f.stehhoehe_mm, ox)); x += b.hi[0] - b.lo[0] + 3; }
    const mitte = (x - 3) / 2; for (const t of teile) t[1][0] = rund(t[1][0] - mitte);
    const box = { lo: [-mitte, Math.min(...boxen.map((b) => b.lo[1])), 0], hi: [mitte, Math.max(...boxen.map((b) => b.hi[1])), Math.max(...boxen.map((b) => b.hi[2]))] };
    ansichten.fassungen = bild(teile, box, [0.35, -1, 0.6]);
  }
  const s = ansichten.schraeg;
  const buehne = { stehhoehe: rund(f0.stehhoehe_mm / 1000, 6), drehung: 0, ort: s.pos.map((v) => rund(v / 1000, 5)), ziel: s.ziel.map((v) => rund(v / 1000, 5)), brennweite: s.lens };
  return { id: cfg.id, stamm, cfg, fassungen, ansichten, buehne, modelle: [...new Set(fassungen.map((f) => f.ohmwerk.modell))].map(modell) };
}

// ── Modellskript: Ohmwerk-Skript ohne Pfade und Export, Baukasten eingebettet, Schnittstelle der Modellsammlung angehängt ──
const blockEnde = (z, i) => { let j = i + 1; while (j < z.length && (z[j].trim() === '' || /^\s/.test(z[j]))) j++; while (j > i + 1 && z[j - 1].trim() === '') j--; return j; };
function defHolen(text, name) {
  const z = text.split('\n'), i = z.findIndex((l) => new RegExp(`^def ${name}\\(`).test(l));
  if (i < 0) throw new Error(`def ${name} nicht gefunden`);
  return z.slice(i, blockEnde(z, i));
}
export function modellQuelle(text, { baukasten, lesen = (n) => readFileSync(join(SKRIPTE, `${n}.py`), 'utf8') }) {
  for (const n of EIGENE_NAMEN) if (new RegExp(`^(def |class )?${n}\\b\\s*[=(:]`, 'm').test(text)) throw new Error(`Das Skript belegt ${n} schon selbst`);
  if (baukasten.includes("'''")) throw new Error('Der Baukasten enthält dreifache Hochkommas und lässt sich so nicht einbetten');
  const z = text.split('\n'), aus = []; let eingebettet = false;
  const einbetten = () => {
    if (eingebettet) return; eingebettet = true;
    aus.push('# ============================== Eingebetteter Baukasten (modelle/blender/baukasten.py von Ohmwerk) ==============================',
      '# Als eigenes Modul, nicht in diesen Namensraum gemischt: Modelle belegen Namen des Baukastens (etwa Z_OBEN oder Druck) mit eigenen Werten.',
      'import types as _types', 'def _ow_modul(name, quelle):', '    m = _types.ModuleType(name); exec(compile(quelle, name, \'exec\'), m.__dict__); return m',
      `_OW_BAUKASTEN = _ow_modul('ow_baukasten', r'''${baukasten.replace(/\s+$/, '')}\n''')`, '# ============================== Ende des Baukastens ==============================');
  };
  for (let i = 0; i < z.length;) {
    const l = z[i]; let m;
    if (/^(HIER|PROJEKT|ZIEL)\s*=/.test(l)) { i++; continue; }
    if (/^if HIER not in sys\.path\s*:/.test(l)) { i = /:\s*$/.test(l.replace(/#.*$/, '').trimEnd()) ? blockEnde(z, i) : i + 1; continue; }
    if (/^def (export_alle|exportiere)\b/.test(l) || /^if __name__ == ['"]__main__['"]\s*:/.test(l)) { i = blockEnde(z, i); continue; }
    if ((m = /^import baukasten as (\w+)\s*(#.*)?$/.exec(l))) { einbetten(); aus.push(`${m[1]} = _OW_BAUKASTEN${m[2] ? `   ${m[2]}` : ''}`); i++; continue; }
    if ((m = /^from baukasten import (.+?)\s*(#.*)?$/.exec(l))) {
      einbetten(); const paare = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/));
      aus.push(`${paare.map((p) => p[1] ?? p[0]).join(', ')} = ${paare.map((p) => `_OW_BAUKASTEN.${p[0]}`).join(', ')}`); i++; continue;
    }
    if ((m = /^from (\w+) import (.+?)\s*(#.*)?$/.exec(l)) && existsSync(join(SKRIPTE, `${m[1]}.py`))) {   // Teile eines anderen Ohmwerk-Skripts übernehmen
      const quelle = lesen(m[1]);
      aus.push(`# Aus modelle/blender/${m[1]}.py von Ohmwerk übernommen${m[3] ? ` ${m[3].replace(/^#\s*/, '(')})` : ''}:`);
      for (const n of m[2].split(',').map((s) => s.trim())) aus.push(...defHolen(quelle, n).map((x) => x.replace(/(?<![\w.])baue\(/g, 'baue_ohmwerk(')));
      i++; continue;
    }
    aus.push(l.replace(/(?<![\w.])baue\(/g, 'baue_ohmwerk(')); i++;
  }
  const t = aus.join('\n');
  if (!eingebettet) throw new Error('Das Skript importiert den Baukasten nicht (import baukasten as …)');
  if (/^\s*(import baukasten|from baukasten)/m.test(t)) throw new Error('import baukasten ist geblieben');
  return t;
}

const kopf = (a, h, was) => [
  `# ${a.cfg.name}: ${was} (Asset ${a.id} der Modellsammlung), erzeugt von Ohmwerk mit werkzeuge/modellsammlung.mjs.`,
  `# Quelle: modelle/blender/${a.cfg.skript}.py und modelle/blender/baukasten.py von Ohmwerk, Commit ${h.commit}${h.datum ? ` vom ${h.datum}` : ''}${h.geaendert ? ' mit nicht eingecheckten Änderungen' : ''}.`,
  `# Nicht von Hand ändern, sondern in Ohmwerk neu erzeugen: node werkzeuge/modellsammlung.mjs ${a.id}`].join('\n');

function textPy(json) { const t = JSON.stringify(json); if (t.includes("'''")) throw new Error('Daten mit dreifachen Hochkommas'); return t; }

export function dateienFuer(a, h, { lesen = (n) => readFileSync(join(SKRIPTE, `${n}.py`), 'utf8') } = {}) {
  const v = (n) => readFileSync(join(VORLAGEN, n), 'utf8'), f0 = a.fassungen[0];
  const quellen = [...new Map(a.modelle.flatMap((m) => m.quellen ?? []).map((q) => [`${q.was}|${q.fundstelle}`, q])).values()];
  const offen = [...new Set(a.modelle.flatMap((m) => m.offen ?? []))];
  const modellKopf = [kopf(a, h, 'Modell'),
    '# Eigenständig: der Baukasten von Ohmwerk ist eingebettet, die Schrift Inter kommt aus Blender, keine Pfade in andere Ordner.',
    `#   from bauteile import ${a.stamm} as T`,
    `#   g = T.baue('${f0.id}', auf_tisch=True)        # Fassungen: ${a.fassungen.slice(0, 6).map((f) => f.id).join(', ')}${a.fassungen.length > 6 ? ` … (${a.fassungen.length}, T.FASSUNGEN_SAMMLUNG)` : ''}`,
    `#   g.ort('${a.cfg.marken[0].anker}'), g.anker, g.teile, T.gruppe_von(wurzel)   # ort, drehung, massstab wie bei den anderen Teilen`,
    '# Rahmen wie in Ohmwerk: Anker auf der Auflage (z = 0 der Wurzel), Beine und Stifte darunter (T.STEHHOEHE_MM). In der .glb ist y oben.',
    '# Fundstellen (bauteile/modelle.json von Ohmwerk):', ...quellen.map((q) => `#   – ${q.was}: ${q.fundstelle}`),
    ...(offen.length ? ['# Offen:', ...offen.map((o) => `#   – ${o}`)] : ['# Offen: nichts eingetragen.']),
    '# Die Kennungen der Maße in eckigen Klammern erklärt der Kopf des Ohmwerk-Skripts darunter.',
    `# ${'-'.repeat(150)}`].join('\n');
  a.baukasten = lesen('baukasten');
  const modell = `${modellKopf}\n${modellQuelle(lesen(a.cfg.skript), { baukasten: a.baukasten, lesen })}\n`
    + v('schnittstelle.py').replace('@@SCHNITTSTELLE@@', textPy({ id: a.id, fassungen: a.fassungen.map(({ id, wahl, stehhoehe_mm }) => ({ id, wahl, stehhoehe_mm })) }));
  const daten = { id: a.id, blend: `${a.stamm}.blend`, katalogbild: 'vorschau/katalog.png', stichwoerter: a.cfg.stichwoerter, marken: a.cfg.marken, buehne: a.buehne, ansichten: a.ansichten,
    asset_text: `Aus Ohmwerk (${a.cfg.skript}.py), echte Größe, y-Achse der .glb oben, Anker auf der Auflage. Griffe: gruppe_von(wurzel) aus ${a.stamm}.py.`,
    fassungen: a.fassungen.map(({ ohmwerk, ...f }) => ({ ...f, ohmwerk })) };
  const ersetze = (t, was) => t.replace('@@KOPF@@', kopf(a, h, was)).replaceAll('@@STAMM@@', a.stamm).replace('@@DATEN@@', textPy(daten));
  return {
    [`${a.stamm}.py`]: modell,
    [`${a.stamm}_bauen.py`]: ersetze(v('bauen.py'), 'Bauskript'),
    [`pruefe_${a.stamm}.py`]: ersetze(v('pruefe.py'), 'Prüfung'),
    [`${a.id}.asset.js`]: eintrag(a, h, modell),
  };
}

// ── Eintrag nach _vorlage.asset.js: nur Daten ──
function eintrag(a, h, modell) {
  const f0 = a.fassungen[0], g = f0.bbox, n = a.fassungen.length;
  const zaehle = (t, re) => (t.match(re) ?? []).length, bk = a.baukasten ?? '';
  const geschaetzt = zaehle(modell, /\[GESCHÄTZT\]/g) - zaehle(bk, /\[GESCHÄTZT\]/g), imBaukasten = zaehle(bk, /\[GESCHÄTZT\]/g), modellmass = zaehle(modell, /\[Modell(maß)?\]/g);
  const raster = !a.modelle.some((m) => m.fassungen.some((f) => f.frei));
  const offen = [...new Set(a.modelle.flatMap((m) => m.offen ?? []))];
  let text = `${a.cfg.text} Aus Ohmwerk übernommen (Skript ${a.cfg.skript}.py, Commit ${h.commit}); jede .glb hat dort dieselben Maße und Anker wie hier, geprüft mit pruefe_${a.stamm}.py. `
    + `Im Modellskript sind ${geschaetzt} Werte als [GESCHÄTZT] gekennzeichnet${modellmass ? ` und ${modellmass} als Modellmaß` : ''}${imBaukasten ? ` (dazu ${imBaukasten} im eingebetteten Baukasten: Platinendicke und Verzinnung der Lötflächen)` : ''}.`;
  if (offen.length) {
    const kopfText = ' Offen: ', schluss = ` Alle offenen Punkte im Kopf von ${a.stamm}.py.`; let teil = '', drin = 0;
    for (const roh of offen) { const o = /[.!?]$/.test(roh) ? roh : `${roh}.`; if ((text + kopfText + teil + o + schluss).length > TEXT_MAX) break; teil += (teil ? ' ' : '') + o; drin++; }
    text += (teil ? kopfText + teil : '') + (drin < offen.length ? schluss : '');
  }
  if (text.length > TEXT_MAX) throw new Error(`${a.id}: Beschreibung mit ${text.length} Zeichen länger als ${TEXT_MAX}`);
  const e = {
    id: a.id, name: a.cfg.name, unter: a.cfg.unter, kurz: `${n} Fassung${n > 1 ? 'en' : ''} · ${f0.anker.length} Anschlüsse`, art: 'Elektronik', beschreibung: text,
    skript: `${a.stamm}.py`, blend: `${a.stamm}.blend`, katalogbild: 'vorschau/katalog.png', clip: null, verwendet: [],
    masse: [['Größe', `${zahl(g.max[0] - g.min[0])} × ${zahl(g.max[2] - g.min[2])} × ${zahl(g.max[1] - g.min[1])} mm (Länge × Breite × Höhe mit Beinen, Fassung ${f0.id})`],
      ...(raster ? [['Raster', '2,54 mm, Anker auf der Auflage']] : [['Anker', 'in den Löchern der Lötfahnen']]),
      ['Beine unter der Auflage', `${zahl(f0.stehhoehe_mm)} mm`], ...(n > 1 ? [['Fassungen', String(n)]] : [])],
    code: `from bauteile import ${a.stamm} as T\ng = T.baue('${f0.id}', auf_tisch=True)   # Fassungen: T.FASSUNGEN_SAMMLUNG\ng.ort('${a.cfg.marken[0].anker}')   # Weltort eines Ankers`,
    fassungen: a.fassungen.map((f) => ({ id: f.id, name: f.name, glb: f.glb, farbe: f.farbe })),
    buehne: a.buehne, marken: a.cfg.marken, bedienung: [],
  };
  const z = (k) => `  ${k}: ${JSON.stringify(e[k])},`;
  return [`// Eintrag von ${a.cfg.name} in der Assets-Bibliothek, erzeugt von Ohmwerk (werkzeuge/modellsammlung.mjs) aus ${a.cfg.skript}.py, Commit ${h.commit}.`,
    '// Nur Daten: Maße und Bühne aus der Box der .glb (bauteile/modelle.json von Ohmwerk), Anker der Marken auf der Auflage. Nicht von Hand ändern.',
    'export default {', ...Object.keys(e).map(z), '};', ''].join('\n');
}

// ── Erzeugen (ohne Blender) ──
export async function erzeugen(ids, { ziel = join(WURZEL, 'ausgabe', 'modellsammlung'), sammlung = null, modelle, katalog } = {}) {
  modelle ??= JSON.parse(readFileSync(join(WURZEL, 'bauteile', 'modelle.json'), 'utf8'));
  katalog ??= JSON.parse(readFileSync(join(WURZEL, 'bauteile', 'katalog.json'), 'utf8'));
  const liste = ids?.length ? ids.map((id) => EXPORTE.find((e) => e.id === id) ?? (() => { throw new Error(`Unbekannt: ${id} (${EXPORTE.map((e) => e.id).join(', ')})`); })()) : EXPORTE;
  const da = sammlung ? vorhandeneIds(sammlung) : new Set();
  const doppelt = liste.filter((c) => da.has(c.id)).map((c) => c.id);
  if (doppelt.length) throw new Error(`In der Modellsammlung gibt es schon: ${doppelt.join(', ')}`);
  const aus = [];
  for (const cfg of liste) {
    const a = vorbereiten(cfg, { modelle, katalog });
    const h = await herkunft([...new Set([`${cfg.skript}.py`, 'baukasten.py', ...[...readFileSync(join(SKRIPTE, `${cfg.skript}.py`), 'utf8').matchAll(/^from (\w+) import/gm)].map((m) => `${m[1]}.py`).filter((d) => d !== 'baukasten.py' && existsSync(join(SKRIPTE, d)))])]);
    const ordner = join(ziel, cfg.id), b = join(ordner, 'bauteile');
    rmSync(b, { recursive: true, force: true }); mkdirSync(b, { recursive: true });   // erzeugt, darum ohne Papierkorb
    const dateien = dateienFuer(a, h);
    for (const [n, t] of Object.entries(dateien)) writeFileSync(join(b, n), t);
    aus.push({ id: cfg.id, stamm: a.stamm, ordner, bauteile: b, assets: join(ordner, 'assets', cfg.id), fassungen: a.fassungen.map((f) => f.id), herkunft: h, dateien: Object.keys(dateien) });
  }
  return aus;
}

// ── Bauen und prüfen mit Blender ──
const groesse = (d) => { let s = 0; try { for (const e of readdirSync(d, { withFileTypes: true })) s += e.isDirectory() ? groesse(join(d, e.name)) : statSync(join(d, e.name)).size; } catch { /* fehlt */ } return s; };
async function bauenEins(e, sammlung, melde, { nurPruefen = false } = {}) {
  if (!nurPruefen) { rmSync(e.assets, { recursive: true, force: true }); mkdirSync(e.assets, { recursive: true }); }   // erzeugt, darum ohne Papierkorb
  const env = { ZIEL: e.assets, MODELLSAMMLUNG: sammlung }, log = [];
  const zeile = (x) => { log.push(x); if (/^(GLB|BILD|KATALOGBILD|BLEND|MASSE|GEGENPROBEN|ALLES GRÜN|FEHLER|Traceback|Error)/.test(x.trim())) melde(`${e.id}: ${x.trim()}`); };
  const t0 = Date.now();
  const bau = nurPruefen ? { code: 0, speicher: null } : await blenderSkript(join(e.bauteile, `${e.stamm}_bauen.py`), ['alles'], { env, zeile });
  if (!nurPruefen) await platzFuerBlender(melde, e.id);   // auch vor dem Prüflauf: jeder Blender-Start braucht den freien Speicher
  const pr = bau.code === 0 ? await blenderSkript(join(e.bauteile, `pruefe_${e.stamm}.py`), [], { env, zeile }) : { code: null, aus: 'nicht geprüft, Bauen scheiterte', speicher: null };
  writeFileSync(join(e.ordner, nurPruefen ? 'pruefen.log' : 'lauf.log'), log.join('\n') + '\n');
  let pruefung = null; try { pruefung = JSON.parse(readFileSync(join(e.assets, 'pruefung.json'), 'utf8')); } catch { /* fehlt */ }
  return { ...e, bauen: bau.code, pruefen: pr.code, gruen: pr.code === 0 && pruefung?.gruen === true, fehler: pruefung?.fehler ?? [], sekunden: Math.round((Date.now() - t0) / 1000),
    speicher: { bauen: bau.speicher, pruefen: pr.speicher }, bytes: groesse(e.assets), katalogbild: join(e.assets, 'vorschau', 'katalog.png'), log: join(e.ordner, nurPruefen ? 'pruefen.log' : 'lauf.log') };
}
// Speicher: Ein Blender-Lauf belegte bis 8,4 GB (gemessen am 17.12.2026 um 00:55; drei Läufe zugleich, 8,4 + 7,2 + 7,1 GB, ließen den Mac hängen).
// Vorgabe der Exekutive vom 17.12.2026: vor JEDEM Blender-Start frei und inaktiv zusammen mindestens so viel (speicherFrei(), vm_stat), sonst warten
// und erneut prüfen, nie trotzdem starten. Vorgabe ist ein Lauf zur Zeit; mehr nur mit --parallel n und derselben Prüfung vor jedem einzelnen Start.
export const SPEICHER_NOETIG = 8.4e9;
let platzFrei = speicherFrei;
async function platzFuerBlender(melde, id) {
  let gemeldet = false;
  for (;;) {
    const frei = platzFrei(); if (frei >= SPEICHER_NOETIG) return frei;
    if (!gemeldet) { melde(`${id}: wartet auf Speicher (${(frei / 1e9).toFixed(1)} GB frei und inaktiv, nötig ${SPEICHER_NOETIG / 1e9} GB)`); gemeldet = true; }
    await new Promise((ok) => setTimeout(ok, 10000));   // Takt 10 s: ein Blender-Lauf dauerte 20 bis 80 s (Läufe vom 17.12.2026)
  }
}
export async function bauen(liste, { sammlung, parallel = 1, melde = () => {}, nurPruefen = false, frei = speicherFrei } = {}) {
  platzFrei = frei; const aus = [], warte = [...liste];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(parallel, warte.length)) }, async () => {
    while (warte.length) { const e = warte.shift(); if (!e) break; await platzFuerBlender(melde, e.id); aus.push(await bauenEins(e, sammlung, melde, { nurPruefen })); }
  }));
  return liste.map((e) => aus.find((x) => x.id === e.id));
}

// ── Befehlszeile ──
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), wert = (k) => { const i = a.indexOf(k); return i >= 0 ? a.splice(i, 2)[1] : null; };
  const ziel = wert('--ziel'), par = wert('--parallel'), json = a.includes('--json'), nurSkripte = a.includes('--nur-skripte'), nurPruefen = a.includes('--nur-pruefen');
  const ids = a.filter((x) => !x.startsWith('--'));
  try {
    const sammlung = sammlungsOrt();
    const liste = await erzeugen(ids, { sammlung, ...(ziel ? { ziel: resolve(ziel) } : {}) });
    const ergebnis = nurSkripte ? liste : await bauen(liste, { sammlung, nurPruefen, ...(par ? { parallel: Number(par) } : {}), melde: (t) => { if (!json) console.log(t); } });
    if (json) console.log(JSON.stringify(ergebnis, null, 2));
    else for (const e of ergebnis) console.log(nurSkripte ? `${e.id}: ${e.dateien.join(', ')} in ${e.bauteile}`
      : `${e.gruen ? 'GRÜN' : 'ROT '} ${e.id}: ${e.fassungen.length} Fassungen, ${(e.bytes / 1e6).toFixed(1)} MB, ${e.sekunden} s, Speicher ${[e.speicher.bauen, e.speicher.pruefen].map((v) => (v ? `${(v / 1e9).toFixed(2)} GB` : '–')).join(' / ')} (bauen / prüfen), Katalogbild ${existsSync(e.katalogbild) ? e.katalogbild : 'fehlt'}${e.gruen ? '' : `, siehe ${e.log}`}`);
    process.exitCode = nurSkripte || ergebnis.every((e) => e.gruen) ? 0 : 1;
  } catch (e) { console.error(e.message); process.exitCode = 2; }
}

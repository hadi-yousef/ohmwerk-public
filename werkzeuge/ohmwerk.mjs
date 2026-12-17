// Ohmwerk: Aufbauten lesen, ändern, rechnen, sichern. Dieselben Wege nutzen Oberfläche, Werkzeuge der Agenten und Befehlszeile.
// Ein Aufbau ist ein Ordner im Lager (engine.json → ordner.lager, Vorgabe lager/) mit aufbau.json (Format: docs/AUFBAU.md), eintrag.json (Lager), fassungen/<nnn>.json,
// export/ (Stückliste, Bilder) und bild.png (Vorschau im Lager). Werte kommen beim Einsetzen aus dem Katalog (bauteile/katalog.json) mit Quelle in den
// Aufbau: Die Datei ist danach vollständig und ändert sich nicht, wenn der Katalog sich ändert. Nichts wird geraten: Fehlt ein Wert, bleibt er „offen“.
//   node werkzeuge/ohmwerk.mjs liste | zeigen <id> | neu "<Titel>" [--traeger steckbrett-830] | rechnen <id> | einsetzen <id> <typ> <loch> [--drehung 90] [--wert R=330]
//        | leitung <id> <von> <nach> [--farbe rot] [--seite unten] | messung <id> U|I|R (--an R1 | --zwischen S1:a1,S1:-a1) <wert> [--geraet Multimeter] | fassung <id> "<Titel>"
//        | fassungen <id> | zurueckholen <id> <nr> | export <id> | bauteile [--json] | inventar
// Ausgabe für Agenten mit --json. Umlenken für Prüfungen: ENGINE_LAGER_ORDNER (Aufbauten), OHMWERK_EINSTELLUNGEN.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { basename, isAbsolute, join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATEN, WURZEL } from './stand.mjs';
import { darunter, papierkorb } from './plattform.mjs';
import { eigeneDaten } from './agent-heikel.mjs';   // Datenordner des Systems (Mac: ~/Library/Application Support/Ohmwerk)
import { mitEingabe, python3 } from './ohm/plattform.mjs';
import { einstellungen } from './ohm/einstellungen.mjs';
import { kernRechnen, kernSimulieren } from './kern.mjs';
import { WEGE_JSON_GRENZE } from './wege-ergebnis.mjs';
import { alleLoecher, fussabdruck, lochLokal, lochWelt, traegerMasse, STECKBRETTER } from '../public/ohm/raster.js';
import { leitungLaengeMm, leitungsMasse } from '../public/ohm/leitung.js';
import { leitungswege, freierPlatz } from './kollision.mjs';   // Wege der Steckbrücken um Körper und Pins, freier Platz neben dem Träger
import { dokuAendern } from '../public/ohm/doku-modell.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as VL from './ohm/verlauf.mjs';
import { LEITUNGSFARBEN } from '../public/ohm/farben.js';
import { beineVon, biegungLesen, biegungPruefen } from '../public/ohm/beine.js';   // gebogene Beine, versetzte Körper
import * as MB from './ohm/modellbelege.mjs';   // Herkunft und Maße für Teile ohne geprüftes 3D-Modell

const engine = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };
export function aufbauOrdner() {
  if (process.env.ENGINE_LAGER_ORDNER) return process.env.ENGINE_LAGER_ORDNER;
  const e = einstellungen().aufbauten; if (e) return e;
  const o = engine().ordner?.lager ?? 'lager'; return isAbsolute(o) ? o : join(DATEN, o);
}
const beispielOrdner = () => join(process.env.ENGINE_BEISPIELE_ORDNER || join(WURZEL, 'beispiele'), 'lager');
const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const gueltig = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(id);
const kennung = (t) => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'aufbau';
const jetzt = () => new Date().toISOString();
const tief = (x) => JSON.parse(JSON.stringify(x));
// Bytes (Buffer, Uint8Array) unverändert, Text als Text, sonst JSON. Vorher wurde jedes Bild als JSON abgelegt ({"type":"Buffer","data":[…]}):
// bild.png und export/bild-….png waren Text, keine Bilder (Befund „Lagerbilder als Text gespeichert“ vom 16.12.2026).
function schreibe(p, daten) { mkdirSync(dirname(p), { recursive: true }); const t = `${p}.neu-${process.pid}`; writeFileSync(t, typeof daten === 'string' || daten instanceof Uint8Array ? daten : JSON.stringify(daten, null, 1) + '\n'); renameSync(t, p); }
// Bilder, die der alte Schreiber als JSON abgelegt hat, verlustfrei zurück in Bytes (gleicher Inhalt, nur die Hülle fällt weg). Läuft beim Lesen der Liste,
// je Datei einmal; nur Dateien, die mit {"type":"Buffer" beginnen und sich vollständig lesen lassen. Gibt die reparierten Pfade zurück.
export function textBilderReparieren(ordner) {
  const aus = [], kandidaten = [];
  try { kandidaten.push(join(ordner, 'bild.png')); for (const n of readdirSync(join(ordner, 'export'))) if (/\.png$/i.test(n)) kandidaten.push(join(ordner, 'export', n)); } catch { /* ohne export/ */ }
  for (const p of kandidaten) {
    let roh; try { roh = readFileSync(p); } catch { continue; }
    if (roh.length < 20 || roh[0] !== 0x7b || !roh.subarray(0, 40).toString('utf8').replace(/\s/g, '').startsWith('{"type":"Buffer"')) continue;
    let j; try { j = JSON.parse(roh.toString('utf8')); } catch { continue; }
    if (j?.type !== 'Buffer' || !Array.isArray(j.data) || !j.data.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) continue;
    const bytes = Buffer.from(j.data); if (bytes.length < 8 || bytes.readUInt32BE(0) !== 0x89504e47) continue;   // nur echte PNG-Bytes zurückschreiben
    schreibe(p, bytes); aus.push(p);
  }
  return aus;
}
const lies = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

// ── Katalog ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Eigene Bauteiltypen: Mensch (Bibliothek › Neuer Typ) und Agent (Werkzeug bauteiltyp_anlegen) legen neue Typen in einer eigenen
// Bibliothek im Datenordner an, nie im Programm (bauteile/katalog.json, App-Paket). Vorher änderte der App-Chat dafür den Katalog des Projekts und
// kopierte ihn in die installierte App; danach scheiterte jedes Update (16.12.2026 02:31). Datei: <Daten>/bibliothek/typen.json { ohmwerk_typen: 1, typen }.
// Ort: OHMWERK_BIBLIOTHEK, sonst ENGINE_DATEN (Mac-App), sonst der Datenordner des Systems, wenn es ihn gibt (wie das Lager), sonst
// das Projekt. In Prüfungen (node --test) nur mit OHMWERK_BIBLIOTHEK, damit eigene Typen des Rechners keine Prüfung verändern.
export function bibliothekOrdner() {
  if (process.env.OHMWERK_BIBLIOTHEK) return resolve(process.env.OHMWERK_BIBLIOTHEK);
  if (process.env.NODE_TEST_CONTEXT) return null;
  if (process.env.ENGINE_DATEN) return join(resolve(process.env.ENGINE_DATEN), 'bibliothek');
  const sys = eigeneDaten(WURZEL); return sys && existsSync(sys) ? join(sys, 'bibliothek') : join(WURZEL, 'bibliothek');
}
const TYP_KENNUNG = /^[a-z0-9][a-z0-9-]{1,59}$/, PIN_NAME = /^[\p{L}\p{N}+\-_./#]{1,24}$/u;
// Prüft einen eigenen Typ; gibt den bereinigten Typ zurück oder wirft mit einer Meldung, die sagt, was fehlt
export function typPruefen(x, eingebaut = new Set()) {
  const f = (t) => Object.assign(new Error(t), { code: 400 });
  if (!x || typeof x !== 'object') throw f('Typ als Objekt { typ, name, pins, quelle }');
  const typ = String(x.typ ?? '').trim();
  if (!TYP_KENNUNG.test(typ)) throw f('typ: Kennung aus Kleinbuchstaben, Ziffern und Bindestrich, etwa „tft-st7789-1-3“');
  if (eingebaut.has(typ)) throw f(`typ: „${typ}“ ist ein eingebauter Typ. Bitte eine eigene Kennung wählen.`);
  const name = String(x.name ?? '').trim(); if (!name || name.length > 80) throw f('name: 1 bis 80 Zeichen');
  if (!Array.isArray(x.pins) || !x.pins.length || x.pins.length > 200) throw f('pins: 1 bis 200 Stifte, je { name, dx, dz } im Raster 2,54 mm');
  const gesehen = new Set(), pins = x.pins.map((p, i) => {
    const n = String(p?.name ?? '').trim(); if (!PIN_NAME.test(n)) throw f(`pins[${i}].name: kurzer Name wie GND, VCC, 1 oder J1-3`);
    if (gesehen.has(n)) throw f(`pins: „${n}“ doppelt`); gesehen.add(n);
    if (!Number.isInteger(p.dx) || !Number.isInteger(p.dz) || Math.abs(p.dx) > 200 || Math.abs(p.dz) > 200) throw f(`pins[${i}]: dx und dz als ganze Rasterschritte`);
    return { name: n, dx: p.dx, dz: p.dz, ...(typeof p.titel === 'string' && p.titel.trim() ? { titel: p.titel.trim().slice(0, 120) } : {}) };
  });
  if (pins[0].dx !== 0 || pins[0].dz !== 0) throw f('pins: der erste Stift liegt bei dx 0, dz 0 (Bezugspunkt)');
  const q = x.quelle ?? x.quellen?.[0];
  if (!q || typeof q.fundstelle !== 'string' || !q.fundstelle.trim()) throw f('quelle: { was, fundstelle } – woher Stiftfolge und Maße stammen (Datenblatt mit Seite, Aufdruck, eigene Messung). Nichts erfinden.');
  return { typ, name, kategorie: String(x.kategorie ?? 'Eigene').trim().slice(0, 40) || 'Eigene', modell: x.ersatz ? (typeof x.modell === 'string' && x.modell.trim() ? x.modell.trim() : 'ic') : 'verbinder', kennung: /^[A-Z]{1,3}$/.test(x.kennung ?? '') ? x.kennung : 'U',
    form: { art: 'stiftleiste' }, pins, werte: x.werte && typeof x.werte === 'object' && !Array.isArray(x.werte) ? tief(x.werte) : {}, ...(x.versorgung && typeof x.versorgung === 'object' ? { versorgung: tief(x.versorgung) } : {}), ...(x.ersatz && typeof x.ersatz === 'object' && !Array.isArray(x.ersatz) ? { ersatz: tief(x.ersatz) } : {}), quellen: [{ was: String(q.was ?? 'Stifte und Maße').slice(0, 120), fundstelle: q.fundstelle.trim().slice(0, 400) }],
    hinweis: String(x.hinweis ?? 'Eigener Typ: keine elektrische Rechnung (Modell verbinder).').slice(0, 600), suchworte: Array.isArray(x.suchworte) ? x.suchworte.map(String).slice(0, 12) : [], angelegt: jetzt() };
}
export function eigeneTypenLesen() {
  const o = bibliothekOrdner(); if (!o) return [];
  const d = lies(join(o, 'typen.json')); return Array.isArray(d?.typen) ? d.typen : [];
}
export function typAnlegen(x, { ersetzen = false } = {}) {
  const o = bibliothekOrdner(); if (!o) throw fehler('Keine eigene Bibliothek in Prüfungen (OHMWERK_BIBLIOTHEK setzen).', 503);
  const k = JSON.parse(readFileSync(join(WURZEL, 'bauteile', 'katalog.json'), 'utf8')), t = typPruefen(x, new Set(k.bauteile.map((b) => b.typ)));
  const alle = eigeneTypenLesen(), da = alle.findIndex((y) => y.typ === t.typ);
  if (da >= 0 && !ersetzen) throw fehler(`Eigener Typ „${t.typ}“ gibt es schon. Mit ersetzen: true überschreiben.`, 409);
  if (da >= 0) alle[da] = t; else alle.push(t);
  schreibe(join(o, 'typen.json'), { ohmwerk_typen: 1, hinweis: 'Eigene Bauteiltypen von Ohmwerk (Bibliothek › Neuer Typ, Werkzeug bauteiltyp_anlegen). Nicht im Programm, darum update-fest.', typen: alle });
  KAT = null; return { typ: t, ersetzt: da >= 0, datei: join(o, 'typen.json') };
}
let KAT = null, KAT_ZEIT = '';
export function katalogLesen() {
  const p = join(WURZEL, 'bauteile', 'katalog.json'), o = bibliothekOrdner(); let te = 0;
  if (o) try { te = statSync(join(o, 'typen.json')).mtimeMs; } catch { /* keine eigenen Typen */ }
  const t = `${statSync(p).mtimeMs}|${te}`;
  if (!KAT || t !== KAT_ZEIT) {
    const k = JSON.parse(readFileSync(p, 'utf8')), eingebaut = new Set(k.bauteile.map((b) => b.typ)), eigene = [];
    for (const x of eigeneTypenLesen()) { try { eigene.push({ ...typPruefen(x, eingebaut), angelegt: x.angelegt, eigen: true }); } catch { /* kaputte Einträge zählen nicht */ } }
    KAT = { ...k, bauteile: [...k.bauteile, ...eigene] }; KAT_ZEIT = t;
    // Geprüfte Modelle (Umriss für die Hüllen in kollision.mjs): nicht aufzählbar, damit Antworten mit dem Katalog gleich bleiben
    Object.defineProperty(KAT, 'modelle', { get: () => modelleLesen(), enumerable: false });
  }
  return KAT;
}
// Geprüfte 3D-Modelle (bauteile/modelle.json): welche .glb aus den eigenen Assets zu welchem Katalogtyp passt
let MOD = null, MOD_ZEIT = 0;
export function modelleLesen() {
  const p = join(WURZEL, 'bauteile', 'modelle.json'); let t; try { t = statSync(p).mtimeMs; } catch { return null; }
  if (!MOD || t !== MOD_ZEIT) { MOD = JSON.parse(readFileSync(p, 'utf8')); MOD_ZEIT = t; }
  return MOD;
}
const katalogEintrag = (typ) => katalogLesen().bauteile.find((e) => e.typ === typ) ?? null;
const traegerEintrag = (typ) => katalogLesen().traeger.find((e) => e.typ === typ || e.art === typ) ?? null;

// Vollständiger Aufbau für den Rechenkern: fehlende Werte aus dem Katalog (mit ihrer Quelle), Versorgung der ICs, Länge der Leitungen
export function aufbauVollstaendig(a, kat = katalogLesen()) {
  const x = tief(a), K = new Map(kat.bauteile.map((e) => [e.typ, e]));
  for (const b of x.bauteile ?? []) {
    const e = K.get(b.typ); if (!e) continue;
    b.modell ??= e.modell; b.werte = { ...tief(e.werte ?? {}), ...(b.werte ?? {}) };
    if (e.versorgung && !b.versorgung) b.versorgung = e.versorgung;
    if (e.ersatz && !b.ersatz) b.ersatz = tief(e.ersatz);
    if (b.ersatz && e.modell && b.modell === 'verbinder' && e.modell !== 'verbinder') b.modell = e.modell;
    if (e.intern && !b.intern) b.intern = tief(e.intern);   // innere Verbindungen eines Moduls (alle G-Pins), Modell verbinder
    if (e.zustand && !b.zustand) b.zustand = e.zustand;
  }
  laengenAuffrischen(x, kat);
  return x;
}
// Weltpunkt eines Lochs oder eines Pins (Pin im Loch: das Loch; freier Pin eines Teils neben dem Brett: seine Lage)
// seite: 'oben' (Bestückungsseite, Vorgabe) oder 'unten' (Lötseite bei Lochraster, Streifenraster, Platine)
export function punktWelt(a, ref, seite = 'oben') {
  if (typeof ref !== 'string') return null;
  const i = ref.indexOf(':');
  if (i > 0) { const t = (a.traeger ?? []).find((q) => q.id === ref.slice(0, i)); return t ? lochWelt(t, ref.slice(i + 1), seite) : null; }
  const j = ref.indexOf('.'); if (j <= 0) return null;
  const b = (a.bauteile ?? []).find((q) => q.id === ref.slice(0, j)); if (!b) return null;
  const p = b.pins?.[ref.slice(j + 1)]; if (p && p.includes(':')) return punktWelt(a, p, seite);
  if (seite === 'unten') return null;
  return b.lage ? { x: b.lage.x ?? 0, y: (b.lage.y ?? 0) + 5, z: b.lage.z ?? 0 } : null;
}
export function leitungsLaenge(a, von, nach, l = null) {
  const s = l?.seite === 'unten' ? 'unten' : 'oben', p = punktWelt(a, von, s), q = punktWelt(a, nach, s);
  return p && q ? leitungLaengeMm(p, q, l) : null;
}
// Länge jeder Leitung aus ihrem Weg (public/ohm/wege.js über kollision.mjs leitungswege): dieselbe wie im 3D-Bild, in den Kollisionen und im Rechenkern.
// Eine gemessene Länge bleibt. Leitungen ohne zwei Löcher behalten ihren Wert (sonst die gerade Strecke wie bisher).
export function laengenAuffrischen(a, kat = katalogLesen()) {
  if (!(a.leitungen ?? []).length) return a;
  let W = null; try { W = leitungswege(a, kat, MB.karte()); } catch (e) { console.error('Wege nicht gerechnet:', e.message); }
  for (const l of a.leitungen) {
    const w = W?.get(l.id), m = leitungsMasse(l);
    if (m.laenge_mm !== undefined) l.laenge_mm = m.laenge_mm;
    else if (w) l.laenge_mm = w.laenge_mm;
    else if (!Number.isFinite(l.laenge_mm)) { const n = leitungsLaenge(a, l.von, l.nach, l); if (n !== null) l.laenge_mm = n; }
  }
  return a;
}
// Wege für die Oberfläche: je Leitung Weg in der Draufsicht und Höhe (die Form rechnet public/ohm/leitung.js linieAusPlan im Browser nach)
export function wegeFuerAnsicht(a, kat = katalogLesen()) {
  let W; try { W = leitungswege(a, kat, MB.karte()); } catch { return {}; }
  return Object.fromEntries([...W].map(([id, w]) => [id, { plan: w.plan.map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.z * 1000) / 1000]), hoehe: w.hoehe,
    ...(w.seite === 'unten' ? { seite: 'unten' } : {}),
    ...(w.kein_weg ? { kein_weg: true } : {}), ...(w.unter?.length ? { unter: w.unter } : {}), ...(w.laenge_zu_kurz ? { laenge_zu_kurz: true } : {}) }]));
}

// ── Aufbauten ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function ortVon(id) {
  if (!gueltig(id)) return null;
  for (const [o, beispiel] of [[aufbauOrdner(), false], [beispielOrdner(), true]]) { const d = join(o, id); if (existsSync(join(d, 'aufbau.json'))) return { ordner: d, beispiel }; }
  return null;
}
// Die Basis umfasst alle gespeicherten Felder, auch Änderungen außerhalb des Fensters.
const mitBasis = (a, id) => ({ ...a, id, basis: createHash('sha256').update(JSON.stringify(a)).digest('hex') });
// Wer gerade schreibt (Fenster, Agent, Befehl) und was zuletzt im Verlauf landete: je Anfrage (werkzeuge/ohm/web.mjs → mitWer)
const WER = new AsyncLocalStorage();
export const mitWer = (wer, fn) => WER.run({ wer, eintraege: [] }, fn);
export const letzteEintraege = () => WER.getStore()?.eintraege ?? [];
// Konfliktschutz: Stimmt die mitgesandte basis nicht mehr, ist die Änderung trotzdem sicher, wenn die Schritte seitdem nichts von dem
// berührt haben, was sie selbst berührt (betrifft: Liste wie ['bauteile:R5']; 'neu' heißt: fügt nur hinzu, Löcher prüft das Einsetzen selbst).
// Ohne betrifft (ganzer Aufbau) oder ohne lückenlosen Verlauf bleibt es beim strengen Vergleich.
export function basisPruefen(id, basis, aktuell = null, { betrifft = null } = {}) {
  const a = aktuell ?? aufbauLesen(id);
  if (basis === undefined || basis === null || basis === a.basis) return;
  if (betrifft) {
    const o = ortVon(id), kette = o && VL.seit(VL.lesen(o.ordner), basis, a.basis);
    if (kette) {
      const zwischen = new Set(kette.flatMap((e) => [...VL.beruehrt(e.diff)]));
      const treffer = betrifft.filter((b) => b !== 'neu' && zwischen.has(b));
      if (!treffer.length) return;
      const wer = kette.filter((e) => [...VL.beruehrt(e.diff)].some((b) => treffer.includes(b))).map((e) => e.wer);
      throw fehler(`${treffer.map((t) => t.split(':')[1]).join(', ')} wurde inzwischen geändert (${[...new Set(wer)].join(', ')}). Bitte neu lesen und die Änderung erneut prüfen.`, 409);
    }
  }
  throw fehler('Der Aufbau wurde inzwischen geändert. Bitte den neuen Stand laden und die Änderung erneut prüfen.', 409);
}
export function aufbauLesen(id) {
  const o = ortVon(id); if (!o) throw fehler(`Kein Aufbau „${id}“.`, 404);
  const a = lies(join(o.ordner, 'aufbau.json')); if (!a || typeof a !== 'object') throw fehler(`aufbau.json von „${id}“ ist kein gültiges JSON. Bitte die Datei ansehen.`, 500);
  laengenAuffrischen(a);   // Längen aus den Wegen von heute, auch für alte Dateien und Beispiele
  return { ...mitBasis(a, id), beispiel: o.beispiel || undefined };
}
const REPARIERT = new Set();   // Aufbauten, deren Bilder in diesem Prozess schon geprüft sind
export function aufbautenListe() {
  const aus = [], ids = new Set();
  for (const [o, beispiel] of [[aufbauOrdner(), false], [beispielOrdner(), true]]) {
    let n = []; try { n = readdirSync(o, { withFileTypes: true }); } catch { continue; }
    for (const d of n) {
      if (!d.isDirectory() || !gueltig(d.name) || ids.has(d.name)) continue;
      const a = lies(join(o, d.name, 'aufbau.json')); if (!a) continue; ids.add(d.name);
      if (!beispiel && !REPARIERT.has(d.name)) { REPARIERT.add(d.name); try { textBilderReparieren(join(o, d.name)); } catch { /* beim nächsten Start wieder */ } }
      const f = fassungenListe(d.name);
      aus.push({ id: d.name, titel: a.titel ?? d.name, beschreibung: a.beschreibung ?? '', geaendert: a.geaendert ?? null, bauteile: a.bauteile?.length ?? 0, leitungen: a.leitungen?.length ?? 0,
        messungen: a.messungen?.length ?? 0, fassungen: f.length, beispiel: beispiel || undefined, bild: existsSync(join(o, d.name, 'bild.png')) ? `/datei/lager/${d.name}/bild.png` : null });
    }
  }
  return aus.sort((x, y) => String(y.geaendert ?? '').localeCompare(String(x.geaendert ?? '')));
}
function eigenerOrt(id) {
  const o = ortVon(id); if (!o) throw fehler(`Kein Aufbau „${id}“.`, 404);
  if (o.beispiel) throw fehler(`„${id}“ ist ein Beispiel und bleibt unverändert. Erst kopieren: node werkzeuge/ohmwerk.mjs neu "<Titel>" --von ${id}`, 409);
  return o.ordner;
}

// Lager-Eintrag (eintrag.json) mit dem Stand des Aufbaus: Aufgebaut, Gerechnet, Gemessen, Exportiert
function eintragSchreiben(ordner, a, { gerechnet = null, exportiert = null } = {}) {
  const alt = lies(join(ordner, 'eintrag.json')) ?? {}, s = Object.fromEntries((alt.schritte ?? []).map((x) => [x.name, x]));
  const schritt = (name, ok, wert) => ({ name, ok, wert });
  const e = { titel: a.titel ?? basename(ordner), art: 'Aufbau', gruppe: alt.gruppe ?? 'arbeit', beschreibung: a.beschreibung ?? '', zahl: a.bauteile?.length ?? 0, einheit: 'Bauteile',
    bild: existsSync(join(ordner, 'bild.png')) ? 'bild.png' : undefined, datei: 'aufbau.json',
    schritte: [schritt('Aufgebaut', (a.bauteile?.length ?? 0) > 0, `${a.bauteile?.length ?? 0} Bauteile, ${a.leitungen?.length ?? 0} Leitungen`),
      gerechnet ? schritt('Gerechnet', gerechnet.ok, gerechnet.wert) : s.Gerechnet ?? schritt('Gerechnet', false, ''),
      schritt('Gemessen', (a.messungen?.length ?? 0) > 0, a.messungen?.length ? `${a.messungen.length} Messungen` : ''),
      exportiert ? schritt('Exportiert', true, exportiert) : s.Exportiert ?? schritt('Exportiert', false, '')],
    geaendert: jetzt() };
  schreibe(join(ordner, 'eintrag.json'), e);
}
function speichern(id, a, { anlass = '', art = 'schritt', ziel = null } = {}) {
  const ordner = eigenerOrt(id), x = { ...a }; delete x.id; delete x.beispiel; delete x.basis;
  const alt = aufbauLesen(id); basisPruefen(id, a.basis, alt);
  x.ohmwerk = 1; x.geaendert = jetzt(); if (anlass) x.zuletzt = anlass;
  laengenAuffrischen(x);
  schreibe(join(ordner, 'aufbau.json'), x); eintragSchreiben(ordner, x);
  const neu = mitBasis(x, id), s = WER.getStore();
  // Verlauf (werkzeuge/ohm/verlauf.mjs): umkehrbarer Unterschied, wer, Prüfsummen davor und danach
  try {
    const e = VL.eintragen(ordner, { wer: s?.wer ?? 'befehl', anlass, vor: alt.basis, nach: neu.basis, diff: VL.unterschied(alt, x), art, ziel });
    if (e && s) s.eintraege.push(e);
  } catch (err) { console.error('Verlauf nicht geschrieben:', err.message); }
  return neu;
}

export function aufbauNeu({ titel, traeger = 'steckbrett-830', beschreibung = '', von = null } = {}) {
  const t = String(titel ?? '').trim().slice(0, 160); if (!t) throw fehler('Der Aufbau braucht einen Titel.');
  const w = aufbauOrdner(); mkdirSync(w, { recursive: true });
  const basis = kennung(t); let id = basis; for (let i = 2; existsSync(join(w, id)) || ortVon(id); i++) id = `${basis}-${i}`;
  let a;
  if (von) { const q = aufbauLesen(von); a = { ...tief(q), titel: t, beschreibung: beschreibung || q.beschreibung || '' }; delete a.id; delete a.beispiel; delete a.basis; if (a.feldbuch) { delete a.feldbuch.nr; delete a.feldbuch.import; } }
  else {
    const te = traeger ? traegerEintrag(traeger) : null; if (traeger && !te) throw fehler(`Unbekannter Träger „${traeger}“. Bekannt: ${katalogLesen().traeger.map((x) => x.typ).join(', ')}`);
    a = { ohmwerk: 1, titel: t, beschreibung, erstellt: jetzt(), traeger: te ? [traegerAusKatalog(te, 'S1')] : [], bauteile: [], leitungen: [], messungen: [], masse: [] };
  }
  mkdirSync(join(w, id)); a.erstellt ??= jetzt(); schreibe(join(w, id, 'aufbau.json'), a);
  return speichern(id, a, { anlass: von ? `kopiert aus ${von}` : 'angelegt' });
}
export function traegerAusKatalog(te, id, lage = { x: 0, z: 0, drehung: 0 }) {
  const t = { id, typ: te.typ, art: te.art, name: te.name, lage };
  for (const k of ['spalten', 'reihen', 'breite', 'tiefe', 'hoehe', 'wand']) if (te[k] !== undefined) t[k] = te[k];
  if (te.art === 'platine') { t.pads = []; t.leiterbahnen = []; }
  if (te.art === 'gehaeuse') t.deckel = 'ab';
  return t;
}
const naechsteId = (liste, prefix) => { let n = 1; const da = new Set((liste ?? []).map((x) => x.id)); while (da.has(`${prefix}${n}`)) n++; return `${prefix}${n}`; };
const PREFIX = { widerstand: 'R', potentiometer: 'P', kondensator: 'C', elko: 'C', diode: 'D', led: 'D', zenerdiode: 'D', npn: 'Q', pnp: 'Q', nmos: 'Q', pmos: 'Q', schalter: 'T', taster: 'T', umschalter: 'T',
  spannungsquelle: 'B', stromquelle: 'B', lampe: 'H', sicherung: 'F', ic: 'U', verbinder: 'J', spule: 'K' };
const belegt = (a, ohne = null) => { const m = new Map(); for (const b of a.bauteile ?? []) if (b.id !== ohne) for (const [p, r] of Object.entries(b.pins ?? {})) if (r?.includes(':')) m.set(r, `${b.id}.${p}`); return m; };

// Wert aus Text: „330“, „4,7k“, „100n“, „2.2M“, „0,25“ → Zahl in SI (Einheitenzeichen am Ende dürfen stehen: „330 Ω“, „100 nF“)
export function zahlAusText(t) {
  if (typeof t === 'number') return Number.isFinite(t) ? t : null;
  const m = /^\s*([+-−]?\d+(?:[.,]\d+)?)\s*([pnuµmkKMG]?)\s*(?:Ω|ohm|V|A|W|F|H|%)?\s*$/i.exec(String(t ?? '').replace('−', '-'));
  if (!m) return null; const f = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 }[m[2]] ?? 1;
  return parseFloat(m[1].replace(',', '.')) * f;
}
function werteSetzen(ziel, werte, quelleVorgabe = 'einstellung') {
  for (const [k, v] of Object.entries(werte ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(k)) throw fehler(`Ungültiger Wertname „${k}“.`);
    if (v === null) { ziel[k] = { wert: null, quelle: 'offen' }; continue; }
    if (typeof v === 'object' && !Array.isArray(v)) { const w = typeof v.wert === 'string' && zahlAusText(v.wert) !== null && !['farbe', 'aufdruck'].includes(k) ? zahlAusText(v.wert) : v.wert; ziel[k] = { ...v, wert: w ?? null, quelle: v.quelle ?? quelleVorgabe }; continue; }
    const z = typeof v === 'string' && !['farbe', 'aufdruck'].includes(k) ? zahlAusText(v) : v;
    ziel[k] = { wert: z ?? v, quelle: quelleVorgabe };
  }
}

export function bauteilEinsetzen(id, { typ, anker = null, pins = null, drehung = 0, werte = {}, zustand = null, lage = null, name = null } = {}) {
  const a = aufbauLesen(id), e = katalogEintrag(typ); if (!e) throw fehler(`Unbekanntes Bauteil „${typ}“ (Liste: node werkzeuge/ohmwerk.mjs bauteile).`);
  let p = pins ? { ...pins } : null;
  if (e.frei && anker && !pins) throw fehler(`${e.name} steht neben dem Brett: Pins einzeln angeben, etwa pins {"+": "S1:+a1", "-": "S1:-j1"}.`);
  if (!p && anker) {
    const i = String(anker).indexOf(':'), t = (a.traeger ?? []).find((q) => q.id === String(anker).slice(0, i));
    if (!t) throw fehler(`Anker „${anker}“: Träger unbekannt (Form Träger:Loch, etwa S1:b10).`);
    const f = fussabdruck(t, String(anker).slice(i + 1), e.pins.map((q) => ({ name: q.name, dx: q.dx ?? 0, dz: q.dz ?? 0 })), Number(drehung) || 0);
    if (!f) throw fehler(`${e.name} passt bei ${anker} nicht auf ${t.name ?? t.id}: Ein Pin läge neben dem Raster. Anderes Loch oder andere Drehung wählen.`);
    p = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, `${t.id}:${v}`]));
  }
  p ??= {};
  for (const [k, r] of Object.entries(p)) { if (!e.pins.some((q) => q.name === k)) throw fehler(`${e.name} hat keinen Pin „${k}“ (Pins: ${e.pins.map((q) => q.name).join(', ')}).`); if (r && !punktWelt(a, r) && r.includes(':')) throw fehler(`Loch „${r}“ gibt es nicht.`); }
  const b = belegt(a), selbst = new Set(); for (const r of Object.values(p)) { if (r && (b.has(r) || selbst.has(r))) throw fehler(`Loch ${r} ist schon belegt (${b.get(r) ?? 'zweiter Pin desselben Teils'}).`, 409); if (r) selbst.add(r); }
  const neu = { id: naechsteId(a.bauteile, e.kennung ?? PREFIX[e.modell] ?? 'X'), typ, modell: e.modell, ...(name ? { name: String(name).slice(0, 80) } : {}), werte: tief(e.werte ?? {}), pins: p };
  werteSetzen(neu.werte, werte); if (zustand ?? e.zustand) neu.zustand = zustand ?? e.zustand; if (e.versorgung) neu.versorgung = e.versorgung;
  // Teil neben dem Träger: ohne gewählte Lage auf einen freien Platz neben allem, was steht (Größe aus dem Katalog oder dem Umriss des geprüften Modells,
  // Drehung so, dass die Anschlüsse zu ihren Löchern zeigen; kollision.mjs freierPlatz).
  // Bis 16.12.2026 stand es fest 40 mm links neben dem ersten Träger, ohne seine Größe: Das Labornetzteil stand mitten im Steckbrett.
  if (e.frei || lage) { const m = (a.traeger?.[0] && traegerMasse(a.traeger[0])) ?? { breite: 100, tiefe: 50 }; neu.lage = lage ?? (e.frei ? freierPlatz(a, katalogLesen(), { id: '', typ, pins: p }, { belege: MB.karte() }) : null) ?? { x: -(m.breite / 2) - 40, z: 0, drehung: 90 }; }
  if (Number(drehung)) neu.drehung = Number(drehung);
  a.bauteile = [...(a.bauteile ?? []), neu];
  return { aufbau: speichern(id, a, { anlass: `${neu.id} eingesetzt` }), bauteil: neu };
}
// Biegung prüfen, ohne zu speichern: { ok, biegung, fehler, hinweise, beine } (public/ohm/beine.js)
export function biegungPruefenFuer(a, b, roh) {
  const e = katalogEintrag(b.typ), bel = MB.karte().get(b.typ) ?? null;
  let n; try { n = biegungLesen(roh, beineVon(e, bel)); } catch (x) { return { ok: false, biegung: null, fehler: [x.message], hinweise: [], beine: [] }; }
  const pins = Object.entries(b.pins ?? {}).filter(([, r]) => typeof r === 'string' && r.includes(':')).map(([k]) => k);
  return biegungPruefen(e, n, pins, bel);
}
const biegungText = (n) => (n ? `Beine gebogen (Versatz ${String(n.versatz_mm[0]).replace('.', ',')} | ${String(n.versatz_mm[1]).replace('.', ',')} mm, Höhe ${String(n.hoehe_mm).replace('.', ',')} mm)` : 'Beine gerade');
// Schaltzeitpunkte und Quellensignale für die Simulation (kern/RECHENWERK.md Abschnitt 4). Dieselben Regeln wie im Kern
// (kern/src/aufbau.rs lese_ereignisse, kern/src/sim/quellen.rs), damit ein Fehler schon beim Speichern auffällt und nicht erst beim Rechnen.
const SCHALTZUSTAENDE = { schalter: ['an', 'aus'], taster: ['gedrueckt', 'los'], umschalter: ['a', 'b'] };
export function ereignissePruefen(modell, liste) {
  if (liste === null || (Array.isArray(liste) && !liste.length)) return null;
  const erlaubt = SCHALTZUSTAENDE[modell];
  if (!erlaubt) throw fehler(`Schaltzeitpunkte gibt es nur bei Schalter, Taster und Umschalter, nicht bei „${modell}“.`);
  if (!Array.isArray(liste) || liste.length > 1000) throw fehler('ereignisse muss eine Liste mit höchstens 1000 Einträgen sein.');
  return liste.map((x) => {
    const t = Number(x?.t), z = String(x?.zustand ?? '');
    if (!Number.isFinite(t) || t < 0) throw fehler('ereignisse[].t muss eine Zahl ≥ 0 sein (Sekunden).');
    if (!erlaubt.includes(z)) throw fehler(`Ungültiger Schaltzustand „${z}“ (erlaubt: ${erlaubt.join(', ')}).`);
    return { t, zustand: z };
  }).sort((p, q) => p.t - q.t);
}
export function signalPruefen(modell, s) {
  if (s === null) return null;
  if (!['spannungsquelle', 'stromquelle'].includes(modell)) throw fehler(`Ein Signal gibt es nur bei Quellen, nicht bei „${modell}“.`);
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw fehler('signal muss ein Objekt sein.');
  const zahl = (k, { muss = false, min = -Infinity, groesser = false } = {}) => {
    if (s[k] === undefined || s[k] === null) { if (muss) throw fehler(`signal.${k} fehlt.`); return undefined; }
    const v = Number(s[k]);
    if (!Number.isFinite(v) || v < min || (groesser && v <= min)) throw fehler(`signal.${k} muss eine Zahl${groesser ? ` > ${min}` : min > -Infinity ? ` ≥ ${min}` : ''} sein.`);
    return v;
  };
  const art = String(s.art ?? 'gleich'), mit = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  if (art === 'gleich') return null;
  if (art === 'puls') {
    const o = mit({ art, u1: zahl('u1', { muss: true }), u2: zahl('u2', { muss: true }), td: zahl('td', { min: 0 }), tr: zahl('tr', { min: 0 }), tf: zahl('tf', { min: 0 }), pw: zahl('pw', { muss: true, min: 0 }), per: zahl('per', { min: 0, groesser: true }) });
    if (o.per !== undefined && (o.tr ?? 0) + o.pw + (o.tf ?? 0) > o.per * (1 + 1e-12)) throw fehler('signal.per muss mindestens tr + pw + tf sein.');
    return o;
  }
  if (art === 'sinus') return mit({ art, u0: zahl('u0'), ua: zahl('ua', { muss: true }), f: zahl('f', { muss: true, min: 0 }), td: zahl('td', { min: 0 }), theta: zahl('theta'), phase_grad: zahl('phase_grad') });
  if (art === 'stueckweise') {
    if (!Array.isArray(s.punkte) || !s.punkte.length || s.punkte.length > 10000) throw fehler('signal.punkte muss eine Liste [[t, wert], …] mit 1 bis 10 000 Punkten sein.');
    let vorher = -Infinity;
    const punkte = s.punkte.map((p) => {
      const t = Number(p?.[0]), w = Number(p?.[1]);
      if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(t) || !Number.isFinite(w)) throw fehler('Jeder Punkt in signal.punkte muss [t, wert] mit Zahlen sein.');
      if (t < vorher) throw fehler('Zeiten in signal.punkte müssen aufsteigend sein.');
      vorher = t; return [t, w];
    });
    return { art, punkte };
  }
  if (art === 'ac') return mit({ art, betrag: zahl('betrag'), phase_grad: zahl('phase_grad') });
  throw fehler(`Unbekannte Signalart „${art}“ (gleich, puls, sinus, stueckweise, ac).`);
}
export function bauteilAendern(id, teil, { werte = null, zustand = null, name = null, pins = null, anker = null, drehung = null, lage = null, biegung = undefined, signal = undefined, ereignisse = undefined } = {}) {
  const a = aufbauLesen(id), b = (a.bauteile ?? []).find((x) => x.id === teil); if (!b) throw fehler(`Kein Bauteil „${teil}“ in ${id}.`, 404);
  const e = katalogEintrag(b.typ);
  let anlass = `${b.id} geändert`, pruefung = null;
  if (ereignisse !== undefined) { const z = ereignissePruefen(b.modell ?? e?.modell, ereignisse); if (z) b.ereignisse = z; else delete b.ereignisse; anlass = `${b.id}: Schaltzeitpunkte`; }
  if (signal !== undefined) { const s = signalPruefen(b.modell ?? e?.modell, signal); if (s) b.signal = s; else delete b.signal; anlass = `${b.id}: Signal`; }
  // Beine biegen: Löcher bleiben, der Körper wandert; nur wenn die belegte Beinlänge reicht, sonst Fehler mit Rechnung
  if (biegung !== undefined) {
    pruefung = biegungPruefenFuer(a, b, biegung);
    if (!pruefung.ok) throw fehler(`${b.id} lässt sich so nicht biegen: ${pruefung.fehler.join(' ')}`, 422);
    if (pruefung.biegung) b.biegung = pruefung.biegung; else delete b.biegung;
    anlass = `${b.id}: ${biegungText(pruefung.biegung)}`;
  }
  if (werte) { b.werte ??= {}; werteSetzen(b.werte, werte); }
  if (zustand !== null) b.zustand = String(zustand).slice(0, 20);
  if (name !== null) b.name = String(name).slice(0, 80);
  if (lage) b.lage = { x: Number(lage.x) || 0, y: Number(lage.y) || 0, z: Number(lage.z) || 0, drehung: Number(lage.drehung) || 0 };
  if (anker && e) {
    const i = String(anker).indexOf(':'), t = (a.traeger ?? []).find((q) => q.id === String(anker).slice(0, i)), d = drehung ?? b.drehung ?? 0;
    const f = t && fussabdruck(t, String(anker).slice(i + 1), e.pins.map((q) => ({ name: q.name, dx: q.dx ?? 0, dz: q.dz ?? 0 })), Number(d) || 0);
    if (!f) throw fehler(`${b.id} passt bei ${anker} nicht.`);
    pins = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, `${t.id}:${v}`])); b.drehung = Number(d) || 0;
  }
  if (pins) { const bel = belegt(a, b.id); for (const r of Object.values(pins)) if (r && bel.has(r)) throw fehler(`Loch ${r} ist schon belegt (${bel.get(r)}).`, 409); b.pins = { ...b.pins, ...pins }; for (const [k, v] of Object.entries(b.pins)) if (v === null) delete b.pins[k]; }
  for (const l of a.leitungen ?? []) { if (String(l.von).startsWith(`${b.id}.`) || String(l.nach).startsWith(`${b.id}.`)) delete l.laenge_mm; }
  return { aufbau: speichern(id, a, { anlass }), bauteil: b, ...(pruefung ? { biegung: { beine: pruefung.beine, hinweise: pruefung.hinweise, fundstelle: pruefung.fundstelle } } : {}) };
}
export function bauteilEntfernen(id, teil) {
  const a = aufbauLesen(id), n = (a.bauteile ?? []).length; a.bauteile = (a.bauteile ?? []).filter((x) => x.id !== teil); if (a.bauteile.length === n) throw fehler(`Kein Bauteil „${teil}“.`, 404);
  if (a.feldbuch?.bestand) delete a.feldbuch.bestand[teil];
  a.leitungen = (a.leitungen ?? []).filter((l) => !String(l.von).startsWith(`${teil}.`) && !String(l.nach).startsWith(`${teil}.`));
  return { aufbau: speichern(id, a, { anlass: `${teil} entfernt` }) };
}
export const FARBEN = Object.keys(LEITUNGSFARBEN);   // eine Quelle mit 3D und Oberfläche (public/ohm/farben.js)
const SEITEN = ['oben', 'unten'];
function seitePruefen(seite) {
  if (seite === undefined || seite === null || seite === '') return 'oben';
  if (!SEITEN.includes(seite)) throw fehler(`Seite „${seite}“ unbekannt (erlaubt: oben, unten).`);
  return seite;
}
// Welche Löcher es gibt, je Träger in seinem eigenen Format (Steckbrett a10, Lochraster x3y5, Platine Pad-Namen): Ein Agent, der ein
// falsches Format rät, sieht so gleich das richtige (beobachtet in der Demo am 17.12.2026: Claude Code suchte eine Minute nach dem Format)
export function lochHinweis(a, ref) {
  const traeger = a.traeger ?? [];
  const id = typeof ref === 'string' && ref.includes(':') ? ref.slice(0, ref.indexOf(':')) : null;
  const t = traeger.find((q) => q.id === id);
  if (!t) return `Loch wie ${traeger[0]?.id ?? 'S1'}:a10 oder Pin wie R1.1; Träger im Aufbau: ${traeger.map((q) => `${q.id} (${q.art})`).join(', ') || 'keiner'}`;
  const namen = alleLoecher(t).map((l) => l.name);
  if (!namen.length) return `${t.id} (${t.art}) hat keine Löcher; Pins wie R1.1`;
  const feld = namen.filter((n) => !/^[+-]/.test(n)), schiene = namen.find((n) => /^[+-]/.test(n));
  return `Löcher auf ${t.id} (${t.art}) von ${t.id}:${feld[0]} bis ${t.id}:${feld[feld.length - 1]}${schiene ? `, Schienen wie ${t.id}:${schiene}` : ''}, Pins wie R1.1`;
}
function endenPruefen(a, von, nach, seite = 'oben') {
  const s = seitePruefen(seite);
  for (const r of [von, nach]) {
    if (!punktWelt(a, r, s)) {
      if (s === 'unten' && punktWelt(a, r, 'oben')) throw fehler(`Punkt „${r}“ hat keine Lötseite (Unterseite gibt es nur auf Lochraster, Streifenraster und Platine).`);
      throw fehler(`Punkt „${r}“ gibt es nicht (${lochHinweis(a, r)}).`);
    }
  }
  if (von === nach) throw fehler('Anfang und Ende sind derselbe Punkt.');
}
export function leitungUmsetzen(id, lid, { ende, ziel, seite, basis }) {
  const a = aufbauLesen(id);
  if (!basis) throw fehler('Zuerst den Aufbau mit seiner Basis lesen.', 409);
  basisPruefen(id, basis, a);
  const l = a.leitungen?.find(x => x.id === lid);
  if (!l) throw fehler('Diese Leitung fehlt im Aufbau.', 404);
  if (!['von','nach'].includes(ende) || typeof ziel !== 'string') throw fehler('Ende „von“ oder „nach“ und Ziel angeben.');
  const neueSeite = seite !== undefined ? seitePruefen(seite) : (l.seite === 'unten' ? 'unten' : 'oben');
  const altSeite = l.seite === 'unten' ? 'unten' : 'oben';
  if (l[ende] === ziel && neueSeite === altSeite) return { aufbau: a, leitung: l };
  l[ende] = ziel;
  if (neueSeite === 'unten') l.seite = 'unten'; else delete l.seite;
  endenPruefen(a, l.von, l.nach, neueSeite);
  l.laenge_mm = l.mechanik?.laenge_mm?.wert ?? leitungsLaenge(a, l.von, l.nach, l);
  delete l.loecher; // Nur die Originaldatei behält den alten Verlauf.
  fassungSpeichern(id, 'vor dem Versetzen von ' + lid, { automatisch: true });
  return { aufbau: speichern(id, a, { anlass: lid + ' versetzt' }), leitung: l };
}
export function leitungZiehen(id, { von, nach, farbe = 'rot', querschnitt_mm2 = null, seite = 'oben' } = {}) {
  const a = aufbauLesen(id), s = seitePruefen(seite);
  endenPruefen(a, von, nach, s);
  if (!FARBEN.includes(farbe)) throw fehler(`Farbe „${farbe}“ unbekannt (${FARBEN.join(', ')}).`);
  const l = { id: naechsteId(a.leitungen, 'L'), von, nach, farbe, ...(s === 'unten' ? { seite: 'unten' } : {}) };
  l.laenge_mm = leitungsLaenge(a, von, nach, l);
  if (querschnitt_mm2 !== null) { const q = Number(querschnitt_mm2); if (!(q > 0 && q < 100)) throw fehler('Querschnitt in mm² größer als 0.'); l.querschnitt_mm2 = q; }
  a.leitungen = [...(a.leitungen ?? []), l];
  return { aufbau: speichern(id, a, { anlass: `${l.id} gezogen` }), leitung: l };
}
export function leitungEntfernen(id, lid) {
  const a = aufbauLesen(id), n = (a.leitungen ?? []).length; a.leitungen = (a.leitungen ?? []).filter((x) => x.id !== lid); if (a.leitungen.length === n) throw fehler(`Keine Leitung „${lid}“.`, 404);
  return { aufbau: speichern(id, a, { anlass: `${lid} entfernt` }) };
}
export function messungEintragen(id, { groesse, an = null, zwischen = null, wert, einheit = null, geraet = null, genauigkeit = null, grenze_prozent = null, datum = null, notiz = '' } = {}) {
  const a = aufbauLesen(id);
  if (!['U', 'I', 'R'].includes(groesse)) throw fehler('Größe U, I oder R.');
  const w = zahlAusText(wert); if (w === null) throw fehler(`Messwert „${wert}“ ist keine Zahl.`);
  if (!an && !zwischen) throw fehler('Ziel fehlt: an (Bauteil oder Leitung) oder zwischen (zwei Punkte).');
  if (zwischen && (!Array.isArray(zwischen) || zwischen.length !== 2 || zwischen.some((r) => !punktWelt(a, r)))) throw fehler('zwischen: zwei Punkte wie ["S1:a14", "S1:-j1"].');
  if (an?.bauteil && !(a.bauteile ?? []).some((b) => b.id === an.bauteil)) throw fehler(`Kein Bauteil „${an.bauteil}“.`);
  if (an?.leitung && !(a.leitungen ?? []).some((l) => l.id === an.leitung)) throw fehler(`Keine Leitung „${an.leitung}“.`);
  const m = { id: naechsteId(a.messungen, 'M'), groesse, ...(an ? { an } : { zwischen }), wert: w, einheit: einheit ?? { U: 'V', I: 'A', R: 'Ω' }[groesse], ...(geraet ? { geraet: String(geraet).slice(0, 80) } : {}),
    ...(genauigkeit ? { genauigkeit } : {}), ...(grenze_prozent !== null ? { grenze_prozent: Number(grenze_prozent) } : {}), datum: datum ?? jetzt().slice(0, 10), ...(notiz ? { notiz: String(notiz).slice(0, 300) } : {}) };
  a.messungen = [...(a.messungen ?? []), m];
  return { aufbau: speichern(id, a, { anlass: `${m.id} eingetragen` }), messung: m };
}
export function messungEntfernen(id, mid) {
  const a = aufbauLesen(id), n = (a.messungen ?? []).length; a.messungen = (a.messungen ?? []).filter((x) => x.id !== mid); if (a.messungen.length === n) throw fehler(`Keine Messung „${mid}“.`, 404);
  return { aufbau: speichern(id, a, { anlass: `${mid} entfernt` }) };
}
export function massEintragen(id, { von, nach, notiz = '' } = {}) {
  const a = aufbauLesen(id), P = (p) => (Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) ? p : typeof p === 'string' ? (() => { const w = punktWelt(a, p); return w && [w.x, w.y, w.z]; })() : null);
  const v = P(von), n = P(nach); if (!v || !n) throw fehler('von und nach: Punkte als [x, y, z] in mm oder als Loch (S1:a10).');
  const m = { id: naechsteId(a.masse, 'A'), von: v.map((x) => Math.round(x * 100) / 100), nach: n.map((x) => Math.round(x * 100) / 100), laenge_mm: Math.round(Math.hypot(n[0] - v[0], n[1] - v[1], n[2] - v[2]) * 100) / 100, ...(notiz ? { notiz: String(notiz).slice(0, 200) } : {}) };
  a.masse = [...(a.masse ?? []), m];
  return { aufbau: speichern(id, a, { anlass: `${m.id} gemessen` }), mass: m };
}
export function traegerEinsetzen(id, { typ = 'steckbrett-830', lage = null, spalten, reihen, breite, tiefe, hoehe } = {}) {
  const a = aufbauLesen(id), te = traegerEintrag(typ); if (!te) throw fehler(`Unbekannter Träger „${typ}“.`);
  const n = naechsteId(a.traeger, te.art === 'gehaeuse' ? 'G' : te.art.startsWith('steckbrett') ? 'S' : 'P');
  const x = (a.traeger ?? []).reduce((s, t) => Math.max(s, (t.lage?.x ?? 0) + traegerMasse(t).breite / 2), -Infinity);
  const t = traegerAusKatalog(te, n, lage ?? { x: Number.isFinite(x) ? x + 20 + traegerMasse(te).breite / 2 : 0, z: 0, drehung: 0 });
  for (const [k, v] of Object.entries({ spalten, reihen, breite, tiefe, hoehe })) if (v !== undefined) { const z = Number(v); if (!(z > 0)) throw fehler(`${k} größer als 0.`); t[k] = z; }
  a.traeger = [...(a.traeger ?? []), t];
  return { aufbau: speichern(id, a, { anlass: `${t.id} eingesetzt` }), traeger: t };
}
export function traegerAendern(id, tid, aenderung = {}) {
  const a = aufbauLesen(id), t = (a.traeger ?? []).find((x) => x.id === tid); if (!t) throw fehler(`Kein Träger „${tid}“.`, 404);
  for (const k of ['schienen_geteilt', 'schnitte', 'bruecken', 'pads', 'leiterbahnen', 'deckel', 'name', 'lage']) if (aenderung[k] !== undefined) t[k] = aenderung[k];
  return { aufbau: speichern(id, a, { anlass: `${tid} geändert` }), traeger: t };
}
// Ganzer Aufbau aus der Oberfläche (nach Ziehen und Drehen). Vorher wird der alte Stand als Fassung gesichert, wenn es seit der letzten mehr als 10 Minuten her ist.
export function aufbauSchreiben(id, neu) {
  if (!neu || typeof neu !== 'object' || !Array.isArray(neu.bauteile)) throw fehler('Aufbau mit bauteile als Liste.');
  const alt = aufbauLesen(id);
  if (!neu.basis) throw fehler('Ganzer Aufbau nur mit basis aus aufbau_lesen: Sonst überschriebe er Änderungen, die inzwischen ein anderer gemacht hat.', 409);
  basisPruefen(id, neu.basis, alt);
  const f = fassungenListe(id), zuletzt = f.length ? Date.parse(f[f.length - 1].wann) : 0;
  if (Date.now() - zuletzt > 10 * 60 * 1000 && (alt.bauteile?.length || alt.leitungen?.length)) fassungSpeichern(id, 'vor einer Änderung in der Werkbank', { automatisch: true });
  const x = { ...neu, erstellt: alt.erstellt ?? jetzt(), basis: alt.basis };
  if (alt.feldbuch) x.feldbuch = alt.feldbuch; else delete x.feldbuch;
  for (const l of x.leitungen ?? []) if (!Number.isFinite(l.laenge_mm)) { const n = leitungsLaenge(x, l.von, l.nach, l); if (n !== null) l.laenge_mm = n; }
  return { aufbau: speichern(id, x, { anlass: 'in der Werkbank geändert' }) };
}

// Änderungen aus dem Feldbuch landen in derselben Datei wie Leitungen und Messungen.
export function feldbuchSpeichern(id, daten, basis) {
  const a = aufbauLesen(id);
  basisPruefen(id, basis, a, { betrifft: ['feld:feldbuch'] });
  fassungSpeichern(id, 'vor der Änderung im Feldbuch', { automatisch: true });
  a.feldbuch = daten;
  return speichern(id, a, { anlass: 'Projektstand aktualisiert' });
}

// Doku je Aufbau: Hinweise, Haken der Steckliste, Reihenfolge und Notiz. Ändert keine Verbindung, darum ohne Fassung; Konflikt nur,
// wenn seit der Basis jemand die Doku selbst geändert hat. Ein Beispiel bleibt unverändert (eigenerOrt in speichern).
// Bilder eines Aufbaus für die Doku: export/*.png|jpg und bilder/* (eigene Fotos), neueste zuerst, höchstens 60
export function bilderListe(id) {
  const o = ortVon(id); if (!o) throw fehler(`Kein Aufbau „${id}“.`, 404);
  const aus = [];
  for (const unter of ['bilder', 'export']) { let n = []; try { n = readdirSync(join(o.ordner, unter), { withFileTypes: true }); } catch { continue; }
    for (const d of n) if (d.isFile() && /\.(png|jpe?g|webp)$/i.test(d.name)) aus.push({ r: `${unter}/${d.name}`, t: statSync(join(o.ordner, unter, d.name)).mtimeMs }); }
  return aus.sort((a, b) => b.t - a.t).slice(0, 60).map((x) => x.r);
}
export function dokuSpeichern(id, x, basis) {
  const a = aufbauLesen(id);
  basisPruefen(id, basis, a, { betrifft: ['feld:doku'] });
  a.doku = dokuAendern(a, x);
  return speichern(id, a, { anlass: x.gesteckt ? 'Steckliste abgehakt' : 'Doku ergänzt' });
}

// Lage im Schaltplan (Symbole, Leitungswege; docs/SCHALTPLAN.md) ändert keine Verbindung: keine Fassung je Zug, nur mit Basis. Konflikt nur, wenn seit
// dieser Basis jemand den Schaltplan selbst geändert hat (Verlauf, betrifft); der Aufrufer setzt die Lage auf den aktuellen Stand (werkzeuge/schaltplan.mjs).
export function schaltplanSpeichern(id, schaltplan, basis) {
  const a = aufbauLesen(id);
  if (!basis) throw fehler('Zuerst den Aufbau mit seiner Basis lesen.', 409);
  basisPruefen(id, basis, a, { betrifft: ['feld:schaltplan'] });
  if (!schaltplan || typeof schaltplan !== 'object' || Array.isArray(schaltplan)) throw fehler('Schaltplan als Objekt.');
  a.schaltplan = schaltplan;
  return speichern(id, a, { anlass: 'Schaltplan geändert' });
}

export function protobookAnlegen(aufbau) {
  const id = kennung(aufbau.titel);
  const w = aufbauOrdner();
  let ziel = id;
  for (let i = 2; existsSync(join(w, ziel)) || ortVon(ziel); i++) ziel = id + '-' + i;
  mkdirSync(w, { recursive: true }); mkdirSync(join(w, ziel));
  const a = { ...aufbau, erstellt: jetzt(), geaendert: jetzt(), zuletzt: 'aus Feldbuch übernommen' };
  schreibe(join(w, ziel, 'aufbau.json'), a);
  eintragSchreiben(join(w, ziel), a);
  return mitBasis(a, ziel);
}

// ── Rückgängig, Wiederholen, mehrere Schritte ──────────────────────────────────────────────────────────────────
// Rückgängig nimmt den neuesten eigenen Schritt zurück (wer: 'fenster' für Cmd-Z, 'agent' für das Werkzeug; alle: true ohne Unterschied).
// Haben andere danach dieselben Teile geändert, bleibt alles, wie es ist, und die Antwort nennt sie (409).
export function rueckgaengig(id, { wer = null, alle = false, richtung = 'zurueck' } = {}) {
  const ordner = eigenerOrt(id), v = VL.lesen(ordner), e = VL.kandidat(v, { wer: alle ? null : wer, richtung });
  if (!e) throw fehler(richtung === 'zurueck' ? 'Nichts zum Rückgängigmachen.' : 'Nichts zum Wiederholen.', 404);
  const a = aufbauLesen(id), r = VL.anwenden(a, e.diff, richtung === 'zurueck' ? 'zurueck' : 'vor');
  if (r.konflikte.length) throw fehler(`„${e.anlass}“ lässt sich nicht ${richtung === 'zurueck' ? 'zurücknehmen' : 'wiederholen'}: ${r.konflikte.map((k) => k.split(':')[1]).join(', ')} wurde danach geändert.`, 409);
  const x = { ...r.aufbau, basis: a.basis };
  const aufbau = speichern(id, x, { anlass: `${richtung === 'zurueck' ? 'Rückgängig' : 'Wiederholt'}: ${e.anlass}`, art: richtung === 'zurueck' ? 'zurueck' : 'wieder', ziel: e.nr });
  const neuNr = VL.lesen(ordner).nr;
  VL.markieren(ordner, e.nr, richtung === 'zurueck' ? { zurueck: neuNr } : { zurueck: undefined, verworfen: undefined });
  return { aufbau, schritt: { nr: e.nr, anlass: e.anlass, wer: e.wer } };
}
export const wiederholen = (id, o = {}) => rueckgaengig(id, { ...o, richtung: 'vor' });
export function verlaufLesen(id, { anzahl = 30 } = {}) {
  const o = ortVon(id); if (!o) throw fehler(`Kein Aufbau „${id}“.`, 404);
  const v = VL.lesen(o.ordner);
  return { nr: v.nr, eintraege: v.eintraege.slice(-Math.max(1, Math.min(200, anzahl))).map((e) => ({ nr: e.nr, zeit: e.zeit, wer: e.wer, anlass: e.anlass, art: e.art ?? 'schritt', ziel: e.ziel ?? undefined, zurueckgenommen: !!e.zurueck, aenderung: VL.kurzform(e.diff, 40) })),
    rueckgaengig: { fenster: VL.kandidat(v, { wer: 'fenster' })?.anlass ?? null, agent: VL.kandidat(v, { wer: 'agent' })?.anlass ?? null },
    wiederholen: { fenster: VL.kandidat(v, { wer: 'fenster', richtung: 'vor' })?.anlass ?? null, agent: VL.kandidat(v, { wer: 'agent', richtung: 'vor' })?.anlass ?? null } };
}
// Änderungen seit einer bekannten Prüfsumme als Unterschiede (null: Kette reicht nicht, dann den ganzen Aufbau lesen)
export function aenderungenSeit(id, basis) {
  const o = ortVon(id), a = aufbauLesen(id); if (!o) return null;
  const k = VL.seit(VL.lesen(o.ordner), basis, a.basis);
  return k && { basis: a.basis, schritte: k.map((e) => ({ nr: e.nr, wer: e.wer, anlass: e.anlass, diff: e.diff })) };
}
// Mehrere Schritte als einer: alle oder keiner, eine Datei, ein Eintrag im Verlauf, eine Rechnung. Jeder Schritt ist ein Aufruf der Werkzeuge der Werkbank
// ({ was: 'bauteil_einsetzen', typ, anker, … }, bauteil_aendern mit teil, bauteil_entfernen, leitung_ziehen, leitung_umsetzen, leitung_entfernen,
// messung_eintragen, messung_entfernen, traeger_einsetzen). Läuft auf einer Kopie im Temp-Ordner; erst am Ende wird der echte Aufbau einmal gespeichert.
export function schritteAnwenden(id, { schritte, basis, anlass = '' } = {}) {
  if (!Array.isArray(schritte) || !schritte.length) throw fehler('schritte: Liste der Änderungen, etwa [{ was: "bauteil_einsetzen", typ, anker }].');
  if (schritte.length > 500) throw fehler('Höchstens 500 Schritte auf einmal.');
  for (const [i, s] of schritte.entries()) {
    if (!s || typeof s !== 'object' || Array.isArray(s) || typeof s.was !== 'string')
      throw fehler(`Schritt ${i + 1} braucht ein Objekt mit „was“, etwa {"was":"leitung_ziehen","von":"S1:a1","nach":"S1:b2"}. Nichts wurde gespeichert.`);
  }
  const ordner = eigenerOrt(id), start = aufbauLesen(id);
  const betrifft = schritte.flatMap((s) => (s.teil ? [`bauteile:${s.teil}`] : s.leitung ? [`leitungen:${s.leitung}`] : s.messung ? [`messungen:${s.messung}`] : ['neu']));
  basisPruefen(id, basis, start, { betrifft });
  const probe = join(DATEN, 'ausgabe', 'schritte', `${process.pid}-${Date.now()}`), zuvor = process.env.ENGINE_LAGER_ORDNER;
  mkdirSync(join(probe, id), { recursive: true });
  const roh = { ...start }; delete roh.id; delete roh.basis; delete roh.beispiel;
  writeFileSync(join(probe, id, 'aufbau.json'), JSON.stringify(roh));
  const T = { bauteil_einsetzen: (s) => bauteilEinsetzen(id, s), bauteil_aendern: (s) => bauteilAendern(id, s.teil, s), bauteil_entfernen: (s) => bauteilEntfernen(id, s.teil),
    leitung_ziehen: (s) => leitungZiehen(id, s), leitung_entfernen: (s) => leitungEntfernen(id, s.leitung), messung_eintragen: (s) => messungEintragen(id, s), messung_entfernen: (s) => messungEntfernen(id, s.messung),
    traeger_einsetzen: (s) => traegerEinsetzen(id, s), leitung_umsetzen: (s) => leitungUmsetzen(id, s.leitung, { ...s, basis: aufbauLesen(id).basis }) };
  const ergebnisse = [];
  let ende;
  try {
    process.env.ENGINE_LAGER_ORDNER = probe;
    WER.run({ wer: 'probe', eintraege: [], ohneFassung: true }, () => {
      schritte.forEach((s, i) => {
        const f = Object.hasOwn(T, s.was) && T[s.was]; if (!f) throw fehler(`Schritt ${i + 1}: unbekannt „${s?.was}“ (${Object.keys(T).join(', ')}).`);
        try { const r = f(s); ergebnisse.push({ was: s.was, id: (r.bauteil ?? r.leitung ?? r.messung ?? r.traeger)?.id ?? s.teil ?? s.leitung ?? s.messung ?? null }); }
        catch (e) { throw Object.assign(new Error(`Schritt ${i + 1} (${s.was}): ${e.message} Nichts wurde gespeichert.`), { code: e.code ?? 400 }); }
      });
      ende = aufbauLesen(id);
    });
  } finally {
    if (zuvor === undefined) delete process.env.ENGINE_LAGER_ORDNER; else process.env.ENGINE_LAGER_ORDNER = zuvor;
    try { papierkorbLos(probe); } catch { /* Temp-Ordner */ }
  }
  const x = { ...ende, basis: start.basis }; delete x.id;
  return { aufbau: speichern(id, x, { anlass: anlass || `${schritte.length} Schritte` }), schritte: ergebnisse };
}
const papierkorbLos = (p) => { if (p.includes(join('ausgabe', 'schritte'))) rmSync(p, { recursive: true, force: true }); };

// ── Fassungen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export function fassungenListe(id) {
  const o = ortVon(id); if (!o) return [];
  let n = []; try { n = readdirSync(join(o.ordner, 'fassungen')).filter((d) => /^\d{3,}\.json$/.test(d)).sort(); } catch { return []; }
  return n.map((d) => { const f = lies(join(o.ordner, 'fassungen', d)); return { nr: parseInt(d, 10), titel: f?.fassung?.titel ?? '', wann: f?.fassung?.wann ?? null, automatisch: !!f?.fassung?.automatisch, bauteile: f?.bauteile?.length ?? 0 }; });
}
export function fassungSpeichern(id, titel = '', { automatisch = false } = {}) {
  const ordner = eigenerOrt(id), a = aufbauLesen(id), f = fassungenListe(id), nr = (f.at(-1)?.nr ?? 0) + 1;
  const x = { ...a, fassung: { nr, titel: String(titel || `Fassung ${nr}`).slice(0, 120), wann: jetzt(), automatisch } }; delete x.id; delete x.beispiel; delete x.basis;
  schreibe(join(ordner, 'fassungen', `${String(nr).padStart(3, '0')}.json`), x);
  return { nr, titel: x.fassung.titel, wann: x.fassung.wann };
}
export function fassungLesen(id, nr) {
  const o = ortVon(id); if (!o) throw fehler(`Kein Aufbau „${id}“.`, 404);
  const a = lies(join(o.ordner, 'fassungen', `${String(Number(nr)).padStart(3, '0')}.json`)); if (!a) throw fehler(`Keine Fassung ${nr}.`, 404);
  return a;
}
export function fassungZurueckholen(id, nr) {
  const f = fassungLesen(id, nr); fassungSpeichern(id, `vor dem Zurückholen von Fassung ${nr}`, { automatisch: true });
  const x = { ...f }; delete x.fassung;
  return { aufbau: speichern(id, x, { anlass: `Fassung ${nr} zurückgeholt` }) };
}

// ── Rechnen, Stückliste, Bild ─────────────────────────────────────────────────────────────────────────────────────────────────────
export async function rechnen(id, { aufbau = null } = {}) {
  const a = aufbau ?? aufbauLesen(id), plan = aufbauVollstaendig(a);
  // Ein unbekanntes Modul hat Pins, aber kein gesichertes Innenleben. Nur die Verdrahtung ableiten.
  const offen = (plan.bauteile ?? []).filter(b => b.modell === 'unbekannt');
  for (const t of offen) t.modell = 'verbinder';
  const e = await kernRechnen(plan, offen.length ? 'netze' : 'rechnen');
  if (offen.length) {
    e.zustand = 'nur_netze';
    e.rechenweg = []; e.messungen = [];
    for (const b of e.bauteile ?? []) { b.groessen = []; b.zustand = 'nicht_gerechnet'; }
    for (const t of offen) {
      const b = e.bauteile.find(b => b.id === t.id);
      if (b) b.modell = 'unbekannt';
      e.pruefungen.push({ stufe: 'warnung', bauteil: t.id, text: t.id + ' · ' + t.typ + ' hat kein Rechenmodell. Nur Verbindungen geprüft.' });
    }
  }
  if (!aufbau && id) { const o = ortVon(id); if (o && !o.beispiel && aufbauLesen(id).basis === a.basis) eintragSchreiben(o.ordner, a, { gerechnet: { ok: e.zustand === 'geloest' && !e.pruefungen?.some((p) => p.stufe === 'fehler'), wert: e.zustand === 'geloest' ? `${e.pruefungen?.filter((p) => p.stufe === 'fehler').length ?? 0} Fehler` : e.zustand } }); }
  return e;
}
// Simulation (op, dc, tran, ac) mit Werten aus Katalog und Aufbau wie bei rechnen (kern/RECHENWERK.md).
export async function simulieren(id, { aufbau = null, analyse = { art: 'op' }, optionen = undefined } = {}) {
  const a = aufbau ?? aufbauLesen(id), plan = aufbauVollstaendig(a);
  return kernSimulieren(plan, analyse, optionen);
}
// Kurze Reihen für Agenten: Der Zeitbereich des NE555-Blinkers (6 s, 1201 Punkte, 22 Netze, 15 Ströme) ergab 1 471 476 Zeichen;
// der Agenten-Dienst nimmt höchstens WEGE_JSON_GRENZE (1 MiB), schaltung_simulieren meldete im Agent-Chat „Werkzeugantwort zu groß“.
// Ein Agent bekommt darum höchstens `punkte` Punkte je Reihe, gleichmäßig über die Achse verteilt, erster und letzter immer dabei. Jeder Wert ist
// ein Wert des Kerns an genau diesem Punkt (nichts gemittelt oder gerundet); extreme (aus allen inneren Schritten), ereignisse und pruefungen
// bleiben vollständig. Passt es dann nicht ins Budget, halbiert sich die Zahl der Punkte. Budget: die halbe Grenze, Platz für Umschlag und
// Kontext des Agenten (Wahl, nicht gemessen). Das Fenster rechnet selbst und bekommt alle Punkte (public/ohm/simulation.js).
const REIHEN_ACHSEN = ['zeit', 'frequenz', 'werte'], REIHEN_FELDER = ['netze', 'stroeme', 'leistung', 'elemente', 'groessen'];
export const REIHEN_AGENT = 100;   // Wahl: 100 Punkte zeigen die Form einer Kurve, Zeitpunkte genau stehen in ereignisse und extreme
export function reihenKuerzen(e, punkte = REIHEN_AGENT, budget = WEGE_JSON_GRENZE / 2) {
  const achse = REIHEN_ACHSEN.find((k) => Array.isArray(e?.[k]));
  if (!achse) return e;
  const n = e[achse].length;
  let p = Math.min(n, Math.max(2, Math.floor(Number(punkte)) || REIHEN_AGENT));
  if (p >= n && JSON.stringify(e).length <= budget) return e;
  for (;;) {
    const idx = [...new Set(Array.from({ length: p }, (_, k) => Math.round((k * (n - 1)) / (p - 1))))];
    const duenn = (v) => (Array.isArray(v) ? (v.length === n ? idx.map((i) => v[i]) : v)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, duenn(w)])) : v);
    const r = { ...e, [achse]: idx.map((i) => e[achse][i]) };
    for (const f of REIHEN_FELDER) if (e[f] && typeof e[f] === 'object') r[f] = duenn(e[f]);
    r.gekuerzt = { achse, punkte_voll: n, punkte: idx.length, hinweis: 'Für Agenten gekürzt: gleichmäßig verteilte Punkte der vollen Rechnung; extreme, ereignisse und pruefungen vollständig. Alle Punkte mit antwort: "voll" (bis 1 MiB) oder im Fenster unter Simulation.' };
    if (p <= 2 || JSON.stringify(r).length <= budget) return r;
    p = Math.max(2, Math.floor(p / 2));
  }
}
const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
export function si(x, einheit) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–'; if (x === 0) return `0 ${einheit}`;
  const [f, p] = SI.find(([g]) => Math.abs(x) >= g * 0.9995) ?? SI[SI.length - 1];
  return `${String(Number((x / f).toPrecision(3))).replace('.', ',').replace('-', '−')} ${p}${einheit}`;
}
export function wertText(b) {
  const w = (k) => { const v = b.werte?.[k]; return v && typeof v === 'object' ? v.wert : v; };
  switch (b.modell) {
    case 'widerstand': return [w('R') !== undefined && si(w('R'), 'Ω'), w('toleranz') && `±${String(w('toleranz') * 100).replace('.', ',')} %`, w('P_max') && si(w('P_max'), 'W')].filter(Boolean).join(', ');
    case 'potentiometer': return [si(w('R'), 'Ω'), w('P_max') && si(w('P_max'), 'W')].filter(Boolean).join(', ');
    case 'kondensator': case 'elko': return [si(w('C'), 'F'), w('U_max') && si(w('U_max'), 'V')].filter(Boolean).join(', ');
    case 'led': return [{ gruen: 'grün', weiss: 'weiß' }[w('farbe')] ?? w('farbe'), w('U_F') && `U_F ${si(w('U_F'), 'V')}`].filter(Boolean).join(', ');
    case 'spannungsquelle': return si(w('U'), 'V');
    default: return w('aufdruck') ?? '';
  }
}
export function stueckliste(a, inventar = null) {
  const kat = new Map(katalogLesen().bauteile.map((e) => [e.typ, e])), gruppen = new Map();
  for (const b of aufbauVollstaendig(a).bauteile ?? []) {
    const e = kat.get(b.typ), schluessel = `${b.typ}|${wertText(b)}`;
    if (!gruppen.has(schluessel)) gruppen.set(schluessel, { anzahl: 0, bauteil: e?.name ?? b.typ, werte: wertText(b), ids: [], typ: b.typ });
    const g = gruppen.get(schluessel); g.anzahl++; g.ids.push(b.id);
  }
  for (const t of a.traeger ?? []) { const s = `träger|${t.typ ?? t.art}`; if (!gruppen.has(s)) gruppen.set(s, { anzahl: 0, bauteil: t.name ?? t.art, werte: '', ids: [], typ: t.typ ?? t.art }); const g = gruppen.get(s); g.anzahl++; g.ids.push(t.id); }
  const leit = new Map(); for (const l of a.leitungen ?? []) { const k = l.farbe ?? 'rot'; leit.set(k, (leit.get(k) ?? 0) + 1); }
  for (const [farbe, n] of leit) gruppen.set(`leitung|${farbe}`, { anzahl: n, bauteil: 'Steckbrücke', werte: farbe, ids: (a.leitungen ?? []).filter((l) => (l.farbe ?? 'rot') === farbe).map((l) => l.id), typ: 'leitung' });
  const zeilen = [...gruppen.values()];
  if (inventar) for (const z of zeilen) { const t = inventar.zuordnung?.[z.typ]; z.inventar = t?.length ? t.map((x) => `${x.name} (${x.menge_text})`).join('; ') : ''; }
  return zeilen;
}
const csvZelle = (x) => /[";\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x);
export async function exportieren(id, { bild = null } = {}) {
  const ordner = eigenerOrt(id), a = aufbauLesen(id); let inv = null; try { inv = await inventarLesen(); } catch { /* ohne Inventar */ }
  const z = stueckliste(a, inv), tag = jetzt().slice(0, 10), aus = join(ordner, 'export'); mkdirSync(aus, { recursive: true });
  const kopf = ['Anzahl', 'Bauteil', 'Werte', 'Kennungen', ...(inv ? ['Im Inventar'] : [])];
  schreibe(join(aus, 'stueckliste.csv'), '﻿' + [kopf, ...z.map((r) => [r.anzahl, r.bauteil, r.werte, r.ids.join(' '), ...(inv ? [r.inventar] : [])])].map((r) => r.map(csvZelle).join(';')).join('\n') + '\n');
  schreibe(join(aus, 'stueckliste.md'), `# Stückliste: ${a.titel ?? id}\n\nStand ${tag}, aus Ohmwerk.\n\n| ${kopf.join(' | ')} |\n|${kopf.map(() => '---').join('|')}|\n${z.map((r) => `| ${[r.anzahl, r.bauteil, r.werte, r.ids.join(' '), ...(inv ? [r.inventar] : [])].map((x) => String(x).replace(/\|/g, '/')).join(' | ')} |`).join('\n')}\n`);
  const dateien = ['export/stueckliste.csv', 'export/stueckliste.md'];
  if (bild) { const b = bildSpeichern(id, bild); dateien.push(b.datei); }
  eintragSchreiben(ordner, a, { exportiert: tag });
  return { dateien: dateien.map((d) => join(ordner, d)), zeilen: z.length };
}
// Vorschaubild im Lager: Die Werkbank malt es selbst nach einer Änderung (bild.png, höchstens 2 MB). Anders als bildSpeichern
// ohne Kopie in export/ und ohne neue Änderungszeit: Sonst sprang ein Aufbau in „zuletzt bearbeitet“ nach oben, nur weil er angesehen wurde.
export function vorschauSpeichern(id, daten) {
  const ordner = eigenerOrt(id), m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(daten ?? '')); if (!m) throw fehler('Vorschau als PNG oder JPEG (data:image/…;base64,…).');
  const buf = Buffer.from(m[2], 'base64'); if (buf.length > 2e6) throw fehler('Vorschau größer als 2 MB.');
  schreibe(join(ordner, 'bild.png'), buf);
  const e = lies(join(ordner, 'eintrag.json')); if (e && e.bild !== 'bild.png') schreibe(join(ordner, 'eintrag.json'), { ...e, bild: 'bild.png' });
  return { ok: true, bytes: buf.length };
}
// Gruppe im Lager: In Arbeit, Ruhend oder Fertig, ohne neue Änderungszeit
export const GRUPPEN = ['arbeit', 'ruhend', 'fertig'];
export function gruppeSetzen(id, gruppe) {
  if (!GRUPPEN.includes(gruppe)) throw fehler(`gruppe: ${GRUPPEN.join(', ')}`);
  const ordner = eigenerOrt(id), e = lies(join(ordner, 'eintrag.json')); if (!e) throw fehler(`Kein Lager-Eintrag für „${id}“.`, 404);
  schreibe(join(ordner, 'eintrag.json'), { ...e, gruppe });
  return { ok: true, id, gruppe };
}
export function bildSpeichern(id, daten) {
  const ordner = eigenerOrt(id), m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(daten ?? '')); if (!m) throw fehler('Bild als PNG (data:image/png;base64,…).');
  const buf = Buffer.from(m[1], 'base64'); if (buf.length > 25e6) throw fehler('Bild größer als 25 MB.');
  const name = `export/bild-${jetzt().slice(0, 19).replace(/[:T]/g, '-')}.png`; schreibe(join(ordner, name), buf); schreibe(join(ordner, 'bild.png'), buf);
  eintragSchreiben(ordner, aufbauLesen(id));
  return { datei: name };
}
export function aufbauLoeschen(id) {
  const ordner = eigenerOrt(id), ziel = papierkorb(`ohmwerk-${id}`);
  mkdirSync(ziel, { recursive: true }); renameSync(ordner, join(ziel, id));
  return { papierkorb: join(ziel, id) };
}

// ── Inventar und Datenblätter (Anbindungen in den Einstellungen) ──────────────────────────────────────────────────────────────────
// Eigenes Inventar (optionales eigenes Inventar, keine Pflichtverbindung zur Projektverwaltung): Datei <Bibliothek>/inventar.json
// { ohmwerk_inventar: 1, teile } neben den eigenen Typen im Datenordner, also update-fest und nie im Programm. Gepflegt in der Bibliothek (Mein Inventar)
// oder mit inventar_eintragen (fragt). Leer oder ohne Datei: kein Inventar, Aufbauten sind nicht auf einen Bestand beschränkt. Eine externe
// Projektverwaltung bleibt eine Wahl (Einstellung inventar.art, nur lesen).
export const inventarArt = () => einstellungen().inventar.art;   // Vorgabe 'eigen', sonst extern oder 'aus'
export function eigenesInventarLesen() {
  const o = bibliothekOrdner(); if (!o) return [];
  const d = lies(join(o, 'inventar.json')); return Array.isArray(d?.teile) ? d.teile.filter((t) => t && typeof t.id === 'string' && typeof t.name === 'string') : [];
}
function inventarTeilPruefen(x, alt = null) {
  const f = (t) => Object.assign(new Error(t), { code: 400 });
  if (!x || typeof x !== 'object') throw f('Teil als Objekt { name, menge, einheit, ort, typ }');
  const name = String(x.name ?? alt?.name ?? '').trim(); if (!name || name.length > 120) throw f('name: 1 bis 120 Zeichen, etwa „Widerstand 220 Ω, 0,25 W“');
  const roh = 'menge' in x ? x.menge : alt?.menge ?? null, menge = roh === null || roh === '' ? null : Number(String(roh).replace(',', '.'));
  if (menge !== null && (!Number.isFinite(menge) || menge < 0 || menge > 1e7)) throw f('menge: Zahl ab 0, leer heißt „nicht gezählt“');
  const typ = String(x.typ ?? alt?.typ ?? '').trim();
  if (typ && !katalogLesen().bauteile.some((e) => e.typ === typ)) throw f(`typ: „${typ}“ gibt es nicht im Katalog (bauteile_lesen nennt die Typen)`);
  const text = (k, n) => String(x[k] ?? alt?.[k] ?? '').trim().slice(0, n);
  return { id: alt?.id ?? `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, menge, einheit: text('einheit', 12) || 'Stück', ort: text('ort', 80), typ,
    teilenummer: text('teilenummer', 60), notiz: text('notiz', 300), geaendert: jetzt() };
}
function inventarOrt() {
  const o = bibliothekOrdner(); if (!o) throw fehler('Kein eigenes Inventar in Prüfungen (OHMWERK_BIBLIOTHEK setzen).', 503);
  if (einstellungen().inventar.art !== 'eigen') throw fehler('Das eigene Inventar ist nicht eingeschaltet (Einstellung inventar.art ist nicht „eigen“).', 409);
  return join(o, 'inventar.json');
}
const inventarSchreiben = (p, teile) => { schreibe(p, { ohmwerk_inventar: 1, hinweis: 'Eigenes Inventar von Ohmwerk (Bibliothek › Mein Inventar). Im Datenordner, nicht im Programm.', teile }); INV = null; };
// Neues Teil oder Änderung (mit id): gibt { teil, neu, teile } zurück
export function inventarTeilSetzen(x) {
  const p = inventarOrt(), alle = eigenesInventarLesen(), i = x?.id ? alle.findIndex((t) => t.id === x.id) : -1;
  if (x?.id && i < 0) throw fehler(`Kein Teil „${x.id}“ im Inventar.`, 404);
  const t = inventarTeilPruefen(x, i >= 0 ? alle[i] : null);
  if (i >= 0) alle[i] = t; else alle.push(t);
  inventarSchreiben(p, alle); return { teil: t, neu: i < 0, teile: alle.length };
}
export function inventarTeilEntfernen(id) {
  const p = inventarOrt(), alle = eigenesInventarLesen(), t = alle.find((x) => x.id === id); if (!t) throw fehler(`Kein Teil „${id}“ im Inventar.`, 404);
  inventarSchreiben(p, alle.filter((x) => x.id !== id)); return { entfernt: t, teile: alle.length - 1 };
}
let INV = null, INV_ZEIT = 0;
export async function inventarLesen({ frisch = false } = {}) {
  const e = einstellungen();
  if (e.inventar.art === 'eigen') {
    const teile = eigenesInventarLesen().map((t) => ({ ...t, beschreibung: [t.teilenummer, t.notiz].filter(Boolean).join(' '), zaehlung: t.menge === null ? 'offen' : '' }));
    return teile.length ? { art: 'eigen', teile, bibliothek: {}, zuordnung: zuordnen(teile), gelesen: jetzt() } : null;
  }
  if (e.inventar.art !== 'extern') return null;
  if (INV && !frisch && Date.now() - INV_ZEIT < 5 * 60 * 1000) return INV;
  const py = python3(e.inventar.python), client = e.inventar.client, skript = e.inventar.skript;   // kein fester Pfad im Code (Regel „Nutzer-agnostisch“): ohne Einstellung kein Inventar
  if (!py) throw fehler('python3 nicht gefunden (Einstellung inventar.python).', 503);
  if (!skript || !existsSync(skript)) throw fehler('Brückenskript für externes Inventar fehlt (Einstellung inventar.skript).', 503);
  if (!client) throw fehler('Inventar ist eingeschaltet, aber inventar.client fehlt in den Einstellungen.', 503);
  if (!existsSync(client)) throw fehler(`Client der Projektverwaltung fehlt: ${client} (Einstellung inventar.client).`, 503);
  const r = await mitEingabe(py, ['-I', skript, client], '', { ms: 20000, env: process.env });
  let j = null; try { j = JSON.parse(r.aus); } catch { /* unten */ }
  if (!j?.ok) throw fehler(`Inventar nicht lesbar: ${j?.fehler ?? r.fehler.slice(0, 300)}`, 502);
  INV = { art: 'extern', teile: j.teile, bibliothek: j.bibliothek ?? {}, zuordnung: zuordnen(j.teile, j.bibliothek ?? {}), gelesen: jetzt() }; INV_ZEIT = Date.now();
  return INV;
}
const menge = (t) => (t.zaehlung === 'offen' ? (t.menge ? `mindestens ${t.menge} ${t.einheit}` : 'nicht gezählt') : `${t.zaehlung === 'ca' ? 'ca. ' : ''}${String(t.menge ?? "–").replace('.', ',')} ${t.einheit}`);
// Welche Teile des Inventars zu einem Katalogeintrag passen: ein Teil mit Typ (eigenes Inventar) genau zu diesem Typ; sonst zuerst die Teilenummer,
// dann Kategorie und Suchworte. Fassungen mit gleicher Teilenummer trennt „inventar“ am Katalogeintrag: mit (eines der Wörter muss im Namen stehen)
// und ohne (keines darf darin stehen).
export function zuordnen(teile, bib = {}) {
  const KAT = { Widerstände: ['Widerstände'], Potentiometer: ['Displays und Bedienung', 'Widerstände'], Kondensatoren: ['Kondensatoren'], Dioden: ['Dioden'], LEDs: ['Displays und Bedienung'],
    Transistoren: ['Transistoren'], 'Schalter und Taster': ['Displays und Bedienung'], Quellen: ['Akkus und Stromversorgung', 'Spannungswandler'], ICs: ['ICs', 'Relais und Treiber'],
    Verbinder: ['Steckverbinder und Kabel', 'Displays und Bedienung', 'Prototyping'], Module: ['Module', 'Mikrocontroller', 'Displays und Bedienung', 'Relais und Treiber', 'Spannungswandler', 'Sensoren', 'Akkus und Stromversorgung'],
    Motoren: ['Motoren'], Sensoren: ['Sensoren'], Signalgeber: ['Displays und Bedienung'], Anzeigen: ['Displays und Bedienung'] };
  const aus = {}, klein = (x) => String(x ?? '').toLowerCase();
  for (const e of katalogLesen().bauteile) {
    const nummern = (e.teilenummern ?? []).map(klein), worte = (e.suchworte ?? []).map(klein), kats = KAT[e.kategorie] ?? [];
    const mit = (e.inventar?.mit ?? []).map(klein), ohne = (e.inventar?.ohne ?? []).map(klein);
    const fassung = (t) => { const text = klein(`${t.name} ${t.beschreibung ?? ""}`); return (!mit.length || mit.some((w) => text.includes(w))) && !ohne.some((w) => text.includes(w)); };
    const treffer = teile.filter((t) => (t.typ ? t.typ === e.typ : fassung(t))).filter((t) => { if (t.typ) return true; const text = klein(`${t.name} ${t.beschreibung ?? ""}`); if (nummern.some((n) => n.length >= 3 && text.includes(n))) return true;
      const farbe = e.modell === 'led' ? { rot: ['rot'], gruen: ['grün', 'gruen'], gelb: ['gelb'], blau: ['blau'], weiss: ['weiß', 'weiss', 'klar'] }[e.werte?.farbe?.wert] ?? [] : [];
      return (!t.kategorie || kats.includes(t.kategorie)) && worte.length && worte.filter((w) => text.includes(w)).length >= Math.min(2, worte.length) && (e.modell !== 'led' || (text.includes('led') && !text.includes('rgb') && farbe.some((f) => text.includes(f)))); });
    aus[e.typ] = treffer.map((t) => ({ id: t.id, name: t.name, menge: t.menge, menge_text: menge(t), ort: t.ort, zaehlung: t.zaehlung ?? '', datenblaetter: (bib[t.id] ?? []).filter((d) => d.art !== 'foto').map((d) => ({ sha: d.sha, titel: d.titel })) }));
  }
  return aus;
}
// Pfad eines Datenblatts in der Bibliothek (Einstellung bibliothek.ordner): nur Dokumente des Regals, nur Dateien in originals/<regal>/
export function datenblattPfad(sha) {
  const e = einstellungen().bibliothek; if (!e.ordner || !/^[a-f0-9]{16,64}$/.test(String(sha))) return null;
  const b = lies(join(e.ordner, 'bibliothek.json')), d = b?.dokumente?.[sha]; if (!d || d.regal !== e.regal || !Array.isArray(d.quellen) || !d.quellen[0]) return null;
  const p = resolve(e.ordner, 'originals', e.regal, d.quellen[0]); return darunter(join(e.ordner, 'originals', e.regal), p) && existsSync(p) ? { pfad: p, titel: d.titel } : null;
}

// ── Befehlszeile ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function befehl(args) {
  const json = args.includes('--json'), rest = args.filter((x) => x !== '--json'), [was, ...p] = rest, opt = (n) => { const i = p.indexOf(n); return i >= 0 ? p[i + 1] : undefined; };
  const werte = Object.fromEntries(p.filter((_, i) => p[i - 1] === '--wert').map((w) => w.split('=')));
  const zeig = (x, satz) => console.log(json ? JSON.stringify(x) : satz);
  switch (was) {
    case 'liste': { const l = aufbautenListe(); return zeig(l, l.map((a) => `${a.id}: ${a.titel} · ${a.bauteile} Bauteile, ${a.leitungen} Leitungen${a.beispiel ? ' · Beispiel' : ''}`).join('\n') || 'Noch keine Aufbauten.'); }
    case 'zeigen': return zeig(aufbauLesen(p[0]), JSON.stringify(aufbauLesen(p[0]), null, 1));
    case 'neu': { const a = aufbauNeu({ titel: p[0], traeger: opt('--traeger') ?? 'steckbrett-830', von: opt('--von') ?? null }); return zeig(a, `Aufbau ${a.id} angelegt.`); }
    case 'rechnen': { const e = await rechnen(p[0]); return zeig(e, `${e.zustand}: ${e.bauteile.map((b) => `${b.id} ${b.groessen.map((g) => `${g.name} ${g.text}`).join(', ')}`).join(' · ')}\n${e.pruefungen.map((x) => `${x.stufe}: ${x.text}`).join('\n')}`); }
    case 'simulieren': {
      const analyse = opt('--analyse') ? JSON.parse(opt('--analyse')) : { art: opt('--art') ?? 'op' };
      const optionen = opt('--optionen') ? JSON.parse(opt('--optionen')) : undefined;
      const e = await simulieren(p[0], { analyse, optionen });
      return zeig(e, `${e.zustand} (${e.analyse?.art ?? '?'}, Kern ${e.kern})`);
    }
    case 'einsetzen': { const r = bauteilEinsetzen(p[0], { typ: p[1], anker: p[2], drehung: Number(opt('--drehung') ?? 0), werte }); return zeig(r.bauteil, `${r.bauteil.id} eingesetzt: ${JSON.stringify(r.bauteil.pins)}`); }
    case 'leitung': { const r = leitungZiehen(p[0], { von: p[1], nach: p[2], farbe: opt('--farbe') ?? 'rot', seite: opt('--seite') ?? 'oben' }); return zeig(r.leitung, `${r.leitung.id}: ${r.leitung.von} → ${r.leitung.nach}${r.leitung.seite === 'unten' ? ' (unten)' : ''}, ${r.leitung.laenge_mm} mm`); }
    case 'messung': { const z = opt('--zwischen'); const r = messungEintragen(p[0], { groesse: p[1], an: opt('--an') ? { bauteil: opt('--an') } : null, zwischen: z ? z.split(',') : null, wert: p.find((x, i) => i > 1 && !String(p[i - 1]).startsWith('--') && !x.startsWith('--')), geraet: opt('--geraet') ?? null }); return zeig(r.messung, `${r.messung.id} eingetragen.`); }
    case 'fassung': { const f = fassungSpeichern(p[0], p[1] ?? ''); return zeig(f, `Fassung ${f.nr} gesichert.`); }
    case 'fassungen': { const f = fassungenListe(p[0]); return zeig(f, f.map((x) => `${x.nr}: ${x.titel} (${x.wann})`).join('\n') || 'Keine Fassungen.'); }
    case 'zurueckholen': { const r = fassungZurueckholen(p[0], Number(p[1])); return zeig(r.aufbau, `Fassung ${p[1]} ist wieder der aktuelle Stand.`); }
    case 'export': { const r = await exportieren(p[0]); return zeig(r, r.dateien.join('\n')); }
    case 'bauteile': { const k = katalogLesen(); return zeig(k, [...k.traeger.map((t) => `Träger ${t.typ}: ${t.name}`), ...k.bauteile.map((b) => `${b.typ}: ${b.name} (${b.modell}; Pins ${b.pins.map((q) => q.name).join(', ')})`)].join('\n')); }
    case 'inventar': { const i = await inventarLesen({ frisch: true }); return zeig(i, i ? Object.entries(i.zuordnung).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v.map((x) => `${x.name} (${x.menge_text})`).join('; ')}`).join('\n') : 'Inventar ist aus (Einstellung inventar.art).'); }
    default: console.error('Befehle: liste | zeigen <id> | neu "<Titel>" | rechnen <id> | einsetzen <id> <typ> <loch> | leitung <id> <von> <nach> | messung <id> U|I|R --an R1 <wert> | fassung <id> "<Titel>" | fassungen <id> | zurueckholen <id> <nr> | export <id> | bauteile | inventar   (--json für Agenten)'); process.exitCode = 2;
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { await befehl(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = e.code === 404 ? 3 : 1; }
}

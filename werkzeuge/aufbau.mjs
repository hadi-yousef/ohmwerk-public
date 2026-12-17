// Aufbauten. Übernommen aus tools/aufbau.mjs
// schnell die ergebnisse sehen und nutzen kann“). Ein Aufbau = Ergebnis eines Auftrags: Bilder, Verbindungen, Teile, Hinweise, Text zum Kopieren.
// Anders als dort: Die Schaltunterlagen zeichnet hier kein Werkzeug. Wer sie hat, gibt sie als
// Bilder mit (Feld schaltunterlagen), sie stehen dann im Reiter „Schaltunterlagen“. Dazu erfundene Beispiele in beispiele/aufbauten/<id>/aufbau.json.
//   node werkzeuge/aufbau.mjs eintragen <quelle.json>   Bilder holen, prüfen, eintragen (gleiche id ersetzt den alten Stand)
//   node werkzeuge/aufbau.mjs                           Liste
// Felder der Quelle: id, titel, art (Steckplan, Lötplan …), datum (JJJJ-MM-TT), wunsch (Nummer), kurz (eine Zeile für die Karte),
//   bilder [{ name, datei }] (Pfad ab Engine-Ordner; Karte = Bild namens karte, sonst das letzte), videos [{ name, datei }] (Reiter „Demo in Aktion“),
//   schaltunterlagen [{ name, datei }] (Reiter „Schaltunterlagen“, je Blatt ein Bild), dokumente [{ name, datei }] (zum Beispiel ein PDF, öffnet außerhalb),
// druckteile [{ name, datei, hinweis, fein?, rand? }],
//   tabelle { titel, zeilen [{ farbe, hex, verbindung, loecher }] }, teile (Text), hinweise [Text], belegung (Text zum Kopieren), quelle (woraus es entstand).
// Druckteile: eintragen kopiert die STL mit (stl1-<name>.stl …) und prüft sie: Endung.stl, Datei da, lesbar
//. Nicht übernommen: tools/drucker.mjs (Schneiden mit
// „An Drucker senden“ melden „nicht gefunden“ (Einzelheiten: LIESMICH.md).
// Eingetragen (nicht im Git): ausgabe/aufbauten/<id>/ mit den Dateien und aufbau.json. Die App liest die Liste über /datei/ausgabe/aufbauten/index.json
// (server.mjs fügt eigene und Beispiele zusammen), neue Einträge erscheinen ohne Neustart. Umlenken für Prüfungen: ENGINE_AUFBAU_ORDNER.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, renameSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATEN, WURZEL } from './stand.mjs';
import { darunter } from './plattform.mjs';
import { stlLesen } from '../public/stl.js';

export const zielOrdner = () => process.env.ENGINE_AUFBAU_ORDNER || join(DATEN, 'ausgabe', 'aufbauten');
const beispielOrdner = () => join(process.env.ENGINE_BEISPIELE_ORDNER || join(WURZEL, 'beispiele'), 'aufbauten');
const lies = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

export function pruefen(a, wurzel = WURZEL) {
  const f = [];
  if (!/^[a-z0-9-]+$/.test(a.id ?? '')) f.push('id fehlt oder hat andere Zeichen als a–z, 0–9 und -');
  for (const k of ['titel', 'art', 'kurz']) if (!String(a[k] ?? '').trim()) f.push(`${k} fehlt`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.datum ?? '')) f.push('datum als JJJJ-MM-TT');
  if (!Array.isArray(a.bilder) || !a.bilder.length) f.push('mindestens ein Bild');
  for (const b of [...(a.bilder ?? []), ...(a.videos ?? []), ...(a.dokumente ?? []), ...(a.schaltunterlagen ?? [])]) { if (!b.name) f.push('Bild, Video oder Dokument ohne name'); if (!b.datei || !existsSync(resolve(wurzel, b.datei))) f.push(`Datei fehlt: ${b.datei}`); }
  for (const t of a.druckteile ?? []) {
    if (!t.name) f.push('Druckteil ohne name');
    if (!/\.stl$/i.test(t.datei ?? '')) f.push(`Druckteil ist keine STL: ${t.datei}`);
    else if (!existsSync(resolve(wurzel, t.datei))) f.push(`Datei fehlt: ${t.datei}`);
    else { const b = readFileSync(resolve(wurzel, t.datei)); try { stlLesen(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); } catch (e) { f.push(`STL nicht lesbar: ${t.datei} (${e.message})`); } }
  }
  if (a.druckteile !== undefined && !Array.isArray(a.druckteile)) f.push('druckteile als Liste [{ name, datei, hinweis }]');
  if (a.schaltunterlagen !== undefined && !Array.isArray(a.schaltunterlagen)) f.push('schaltunterlagen als Liste [{ name, datei }]');
  if (a.karte && !a.bilder?.some((b) => b.name === a.karte)) f.push(`karte: kein Bild namens ${a.karte}`);
  for (const z of a.tabelle?.zeilen ?? []) if (!z.verbindung) f.push('Tabellenzeile ohne verbindung');
  return f;
}

// Alle Aufbauten, neuestes zuerst; eigene gewinnen vor Beispielen mit gleicher id. beispiel: true markiert die erfundenen.
export function aufbautenListe() {
  const alle = [], ids = new Set();
  for (const [ordner, beispiel] of [[zielOrdner(), false], [beispielOrdner(), true]]) {
    let n = []; try { n = readdirSync(ordner, { withFileTypes: true }); } catch { continue; }
    for (const d of n) {
      if (!d.isDirectory() || d.name.startsWith('.') || ids.has(d.name)) continue;
      const a = lies(join(ordner, d.name, 'aufbau.json')); if (!a || a.id !== d.name || !Array.isArray(a.bilder)) continue;
      ids.add(a.id); alle.push({ ...a, beispiel });
    }
  }
  return alle.sort((a, b) => String(b.datum).localeCompare(String(a.datum)) || String(b.eingetragen ?? '').localeCompare(String(a.eingetragen ?? '')));
}
// Datei eines Aufbaus (für /datei/ausgabe/aufbauten/<id>/<datei> und Im Finder zeigen); null, wenn es sie nicht gibt oder der Pfad hinausführt
export function aufbauDatei(id, datei) {
  if (!/^[a-z0-9-]+$/.test(String(id)) || !datei || String(datei).includes('/') || String(datei).startsWith('.')) return null;
  for (const o of [zielOrdner(), beispielOrdner()]) { const p = join(o, id, datei); if (darunter(join(o, id), p) && existsSync(p) && statSync(p).isFile()) return p; }
  return null;
}

export function eintragen(datei, wurzel = WURZEL) {
  const a = JSON.parse(readFileSync(resolve(datei), 'utf8')), f = pruefen(a, wurzel);
  if (f.length) throw new Error(`${basename(datei)}: ${f.join(' · ')}`);
  const schalt = (a.schaltunterlagen ?? []).map((b) => ({ ...b, gruppe: 'schaltunterlagen' }));
  const ZIEL = zielOrdner(); mkdirSync(ZIEL, { recursive: true });
  // Erst in einen Nachbarordner bauen, bei Erfolg tauschen: scheitert eine Kopie, bleibt der alte Aufbau
  const ord = join(ZIEL, `.${a.id}.neu`), alt = join(ZIEL, `.${a.id}.alt`), endgueltig = join(ZIEL, a.id);
  rmSync(ord, { recursive: true, force: true }); rmSync(alt, { recursive: true, force: true }); mkdirSync(ord, { recursive: true });   // erzeugt sich aus der Quelle neu
  const holen = (liste, vor) => (liste ?? []).map((b, i) => { const n = `${vor}${i + 1}-${b.name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '-').replace(/^-|-$/g, '')}${extname(b.datei)}`; copyFileSync(resolve(wurzel, b.datei), join(ord, n)); return { ...b, datei: n, herkunft: b.datei }; });
  const bilder = holen([...a.bilder, ...schalt], ''), videos = holen(a.videos, 'vid'), dokumente = holen(a.dokumente, 'dok'), druckteile = holen(a.druckteile, 'stl');
  const { schaltunterlagen: _s, ...rest } = a; void _s;
  const aus = { ...rest, bilder, ...(videos.length ? { videos } : {}), ...(druckteile.length ? { druckteile } : {}), dokumente, eingetragen: new Date().toISOString() };
  writeFileSync(join(ord, 'aufbau.json'), JSON.stringify(aus, null, 1));
  if (existsSync(endgueltig)) renameSync(endgueltig, alt);
  try { renameSync(ord, endgueltig); } catch (e) { if (existsSync(alt)) renameSync(alt, endgueltig); throw e; }   // Tausch gescheitert: alter Stand zurück
  rmSync(alt, { recursive: true, force: true });
  return aus;
}

if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) {
  const { ende, Ende } = await import('./beenden.mjs');
  const [befehl, arg] = process.argv.slice(2);
  try {
    if (befehl === 'eintragen' && arg) { const a = eintragen(arg); console.log(`✓ Aufbau „${a.titel}“ eingetragen (${a.bilder.length} Bilder${a.videos?.length ? `, ${a.videos.length} Videos` : ''}${a.druckteile?.length ? `, ${a.druckteile.length} Druckteile` : ''}) → App: Lager › Lernen › Aufbauten (${aufbautenListe().length} insgesamt)`); ende(0); }
    else if (!befehl) { const alle = aufbautenListe(); if (!alle.length) console.log('Noch kein Aufbau eingetragen.'); for (const a of alle) console.log(`${a.datum}  ${String(a.art).padEnd(10)} ${a.titel}${a.beispiel ? '  (Beispiel)' : ''}${a.wunsch ? `  (Wunsch Nr. ${a.wunsch})` : ''}`); ende(0); }
    else { console.log('node werkzeuge/aufbau.mjs eintragen <quelle.json>   (ohne Befehl: Liste)'); ende(1); }
  } catch (e) { if (e instanceof Ende) throw e; console.error('✗ ' + e.message); ende(1); }   // ende() wirft absichtlich: kein „✗ ende(0)“ mit Code 1 (F-113)
}

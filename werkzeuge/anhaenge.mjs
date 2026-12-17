// Anhänge im Agent-Chat:
// Bild, PDF, Ton und Video zu einer Nachricht. Die Seite lädt jede Datei schon beim Auswählen hoch (POST /api/app/agent/anhang?name=<Dateiname>,
// Inhalt roh als application/octet-stream, nur von der eigenen Seite wie die Anhänge der Notizen), der Dienst legt sie unter
// <Agent-Ordner>/anhaenge/ ab (in der Engine ausgabe/agent/anhaenge/) und gibt eine Kennung zurück; „senden“ nimmt bis zu acht Kennungen mit.
// Der Agent bekommt die Pfade im Text: Claude sieht Bilder und PDFs mit dem Werkzeug Read, Codex bekommt Bilder zusätzlich direkt als
// Der Chat zeigt die Dateien über /datei/ausgabe/ auf der eigenen Seite an.
import { mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer
import { papierkorbZiel } from './plattform.mjs';

export const ANHANG_MB = 20;   // wie die Vorgabe von CopilotKit
export const ANHANG_MAX = ANHANG_MB * 1048576, ANHAENGE_JE_NACHRICHT = 8;
export const ARTEN = { png: 'bild', jpg: 'bild', jpeg: 'bild', webp: 'bild', gif: 'bild', pdf: 'pdf', mp3: 'ton', wav: 'ton', m4a: 'ton', aac: 'ton',
  ogg: 'ton', flac: 'ton', mp4: 'video', mov: 'video', m4v: 'video', webm: 'video' };
const ART_NAME = { bild: 'Bild', pdf: 'PDF', ton: 'Ton', video: 'Video' };
const endung = (n) => String(n).match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '';
export const artVon = (n) => ARTEN[endung(n)] ?? null;
export const ARTEN_SATZ = `Nur Bild, PDF, Ton oder Video (${Object.keys(ARTEN).join(', ')})`;
const ZEIT = /^\d{4}(?:-\d{2}){5}-/;

// Dateiname für Ordner und Chat: Buchstaben (auch Umlaute), Ziffern, Punkt, Minus, Unterstrich; alles andere wird „-“. Keine Leerzeichen und
// Klammern, sonst endet ![Titel](pfad) im Chat zu früh. Höchstens 80 Zeichen vor der Endung; ohne erlaubte Endung null.
export function sauberName(roh) {
  const n = String(roh ?? '').split(/[\\/]/).pop().normalize('NFC'), e = endung(n);
  if (!ARTEN[e]) return null;
  const stamm = n.slice(0, -(e.length + 1)).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return `${stamm || 'Anhang'}.${e}`;
}
const zeit = (d) => { const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`; };

// Ablage <ordner>/anhaenge/<Zeit>-<Name>; gleicher Name in derselben Sekunde bekommt -2, -3 … (wx: nie eine Datei überschreiben)
export function anhangSpeichern(ordner, roh, daten, jetzt = new Date()) {
  const name = sauberName(roh);
  if (!name) return { fehler: ARTEN_SATZ };
  if (!daten?.length) return { fehler: 'leer' };
  if (daten.length > ANHANG_MAX) return { fehler: `zu groß (höchstens ${ANHANG_MB} MB)`, code: 413 };
  const ort = join(ordner, 'anhaenge'), e = endung(name), stamm = name.slice(0, -(e.length + 1)), t = zeit(jetzt);
  mkdirSync(ort, { recursive: true });
  for (let i = 1; i < 1000; i++) {
    const ref = `${t}-${stamm}${i > 1 ? `-${i}` : ''}.${e}`;
    try { writeFileSync(join(ort, ref), daten, { flag: 'wx' }); return { ok: true, ref, name, art: ARTEN[e], groesse: daten.length }; }
    catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  return { fehler: 'kein freier Name' };
}

// Kennung → Anhang: nur Dateien, die es direkt in <ordner>/anhaenge/ gibt (kein Unterordner, kein „..“, nur erlaubte Arten)
export function anhangVon(ordner, ref) {
  ref = String(ref ?? '');
  if (!/^[\p{L}\p{N}_-][\p{L}\p{N}._-]*$/u.test(ref) || !artVon(ref)) return null;
  const pfad = join(ordner, 'anhaenge', ref);
  try { const s = statSync(pfad); return s.isFile() ? { ref, pfad, art: artVon(ref), groesse: s.size, name: ref.replace(ZEIT, '') } : null; } catch { return null; }
}
// Pfad, wie der Agent ihn sieht: unter dem Engine-Ordner relativ (ausgabe/agent/anhaenge/…), sonst ganz
export const anhangOrt = (wurzel, pfad) => (pfad.startsWith(wurzel + sep) ? relative(wurzel, pfad).split(sep).join('/') : pfad);
export const anhangKurz = (wurzel, a) => ({ ref: a.ref, name: a.name, art: a.art, groesse: a.groesse, pfad: anhangOrt(wurzel, a.pfad) });

export function anhangSatz(liste, motor, wurzel) {
  if (!liste.length) return '';
  const wie = motor === 'codex' ? 'Bilder hängen direkt an dieser Nachricht, alles andere öffnest du über den Pfad' : 'Bilder und PDFs siehst du mit dem Werkzeug Read';
  const sonst = liste.some((a) => a.art === 'ton' || a.art === 'video') ? '; Ton und Video zeigt Read nicht, dafür Befehle wie ffprobe oder ffmpeg, falls vorhanden' : '';
  return `\n\n(${liste.length === 1 ? 'Anhang' : 'Anhänge'} ${N.von}, ${wie}${sonst}: ${liste.map((a) => `${anhangOrt(wurzel, a.pfad)} (${ART_NAME[a.art]})`).join(', ')})`;
}

// Gespräch in den Papierkorb: seine Anhänge gehen mit
export function anhaengeWeg(ordner, verlauf, korb) {
  const refs = new Set(verlauf.filter((e) => e.typ === 'ich').flatMap((e) => (Array.isArray(e.anhaenge) ? e.anhaenge : [])).map((a) => a?.ref));
  const weg = [];   // F-067: papierkorbZiel() ersetzt nichts, was dort schon liegt
  for (const ref of refs) { const a = anhangVon(ordner, ref); if (!a) continue; const ziel = papierkorbZiel(join(korb(), a.ref)); renameSync(a.pfad, ziel); weg.push(ziel); }
  return weg;
}

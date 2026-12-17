// „Drei Spalten wie Apple Notizen“). Server-Teil, Befehl für Agenten und Übernahme eines Kurses. Oberfläche: public/notizbuecher.js (Liste)
// und public/notiz.js (Schreibfläche daneben, speichert beim Tippen).
//
// Ordner (Vorgabe lernen/notizbuecher/, im Git; Umlenken für Prüfungen: ENGINE_NOTIZBUECHER_ORDNER, sonst <ENGINE_LERNEN_ORDNER>/notizbuecher):
//   <buch>/notizbuch.json    { "titel": "…", "reihenfolge": ["<notiz>", …] }   eigene Reihenfolge; Notizen, die dort fehlen, kommen danach
//   <buch>/<notiz>.md        Markdown wie public/ke/notiz-format.js, oben ein kurzer Kopf (Git ändert die Dateizeiten, darum stehen die Zeiten in der Datei):
//                              ---
//                              angelegt: 2026-11-11T14:32:05.120Z
//                              geaendert: 2026-11-11T14:40:12.004Z
//                              ---
//                              ## Titel in der ersten Zeile …
//   <buch>/anhaenge/<datei>  Bilder und PDFs, im Text als ![Titel](anhaenge/<datei>)
// Kennungen (Ordner- und Dateinamen): Kleinbuchstaben, Ziffern, Bindestriche. Wege nur unterhalb des Ordners der Notizbücher.
// Gleichzeitig schreiben: Jede Fassung hat einen Stand (SHA-256 der Datei, 16 Zeichen). Die Oberfläche
// schickt den Stand mit, auf dem sie aufbaut; ist er veraltet, kommt 409 mit der neuen Fassung, und sie führt beide zusammen (notiz-text.js).
// Eine Sperrdatei (.<notiz>.md.sperre) hält Server und Befehl beim Schreiben auseinander. Wer die .md von Hand ändert, zieht „geaendert“ mit.
//
// Routen (eingehängt in server.mjs, POST nur von der eigenen Seite):
//   GET  /api/app/notizbuecher                     { heute, buecher: [{ id, titel, reihenfolge, notizen: [{ id, titel, vorschau, angelegt, geaendert, stand }] }] }
//   GET  /api/app/notizbuecher/notiz?buch&notiz    { id, buch, text, angelegt, geaendert, stand }
//   GET  /api/app/notizbuecher/stand?buch&notiz    { stand, geaendert }   (die offene Notiz fragt alle 1,5 s nach)
//   POST /api/app/notizbuecher/notiz               { buch, notiz?, text, basis }   ohne notiz: neue Notiz; veralteter Stand: 409 { fehler, aktuell }
//   POST /api/app/notizbuecher/weg                 { buch, notiz, basis }   leere Notiz entfernen (Text leer und Stand gleich, sonst 409)
//   POST /api/app/notizbuecher/neu                 { titel }   neues Notizbuch          POST …/umbenennen { buch, titel }
//   POST /api/app/notizbuecher/papierkorb          { buch, notiz? }   Notiz oder ganzes Notizbuch in den Papierkorb (nie endgültig löschen)
//   POST /api/app/notizbuecher/finder              { buch, notiz? }   im Finder zeigen
//   GET  /api/app/notizbuecher/suche?q[&buch]      { q, treffer: [{ buch, buchTitel, notiz, titel, geaendert, ausschnitt, marken }] }
//   GET  /api/app/notizbuecher/anhang?buch&pfad    Datei        POST /api/app/notizbuecher/anhang?buch&name (Körper = Datei) → { pfad, titel }
//   GET  /api/app/notizbuecher/pdfseite?buch&pfad&seite&breite   Seite eines PDF-Anhangs als PNG (braucht pdftoppm)
// Befehl für Agenten (eine offene Notiz fragt alle 1,5 s nach und übernimmt die Änderung; gemessen 0,4 bis 1,4 s nach dem Befehl, 5 Läufe, 11.11.2026):
//   node werkzeuge/notizbuecher.mjs liste                                  Notizbücher und Notizen mit Kennung
//   node werkzeuge/notizbuecher.mjs zeigen <buch> <notiz>                  Text der Notiz
//   node werkzeuge/notizbuecher.mjs anhaengen <buch> <notiz> "Text" | -    Text unten anhängen (- liest stdin); fehlt die Notiz, wird sie angelegt
//   node werkzeuge/notizbuecher.mjs schreiben <buch> <notiz> "Text" | -    ganzen Text ersetzen
//   node werkzeuge/notizbuecher.mjs neu <buch> "Titel" ["Text" | -]        neue Notiz, Kennung aus dem Titel
//   node werkzeuge/notizbuecher.mjs notizbuch "Titel"                      neues Notizbuch
//   node werkzeuge/notizbuecher.mjs suchen "Wort …"                        in Titeln und Texten aller Notizbücher
//   node werkzeuge/notizbuecher.mjs anhang <buch> <datei>                  Bild oder PDF nach anhaenge/, gibt die Zeile für den Text aus
//   node werkzeuge/notizbuecher.mjs aus-kurs <kurs>                        Kurs aus lernen/kurse als Notizbuch übernehmen (prüft SHA-256)
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { darunter, papierkorb, zeigen } from './plattform.mjs';
import { eigenOrdner as lernenOrdner, seiteBild, heute } from './lernen.mjs';
import { anzeigeOrt } from './bestand.mjs';
import { kaputt, liesStreng } from './json-streng.mjs';
import { normal, titelVon, vorschauVon, koerperVon, falten, suchWorte, ausschnitt } from '../public/notiz-text.js';

export const ORDNER = () => process.env.ENGINE_NOTIZBUECHER_ORDNER || join(lernenOrdner(), 'notizbuecher');
const KENNUNG = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const kennung = (x) => (KENNUNG.test(String(x ?? '')) ? String(x) : null);
const GROESSTE_NOTIZ = 2e5, GROESSTER_ANHANG = 80 * 1024 * 1024;
const lies = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
export const standVon = (inhalt) => createHash('sha256').update(inhalt).digest('hex').slice(0, 16);
export const sha256 = (t) => createHash('sha256').update(String(t), 'utf8').digest('hex');
export function slug(t, ersatz = 'notiz') {
  const s = String(t ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return kennung(s) ?? ersatz;
}

// ── Datei: Kopf und Text ──
export function zerlegen(roh) {
  let t = String(roh ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const kopf = {};
  if (t.startsWith('---\n')) {
    const ende = t.indexOf('\n---\n', 3), zeilen = ende > 3 ? t.slice(4, ende).split('\n') : [];
    if (ende >= 3 && zeilen.every((z) => /^[A-Za-z][\w-]*:/.test(z))) {
      for (const z of zeilen) { const i = z.indexOf(':'); kopf[z.slice(0, i).trim()] = z.slice(i + 1).trim(); }
      t = t.slice(ende + 5);
    }
  }
  return { kopf, text: t.replace(/\n$/, '') };
}
const inhaltVon = (kopf, text) => `---\n${Object.entries(kopf).filter(([, w]) => w != null && w !== '').map(([k, w]) => `${k}: ${String(w).replace(/\n/g, ' ')}`).join('\n')}\n---\n${text}\n`;

// Erst ganz schreiben, dann tauschen (nie eine halbe Datei)
function atomar(datei, inhalt) { mkdirSync(dirname(datei), { recursive: true }); const tmp = join(dirname(datei), `.${basename(datei)}.neu`); writeFileSync(tmp, inhalt); renameSync(tmp, datei); }
// Sperre für Server und Befehl (verschiedene Prozesse): .<datei>.sperre exklusiv anlegen; älter als 10 s gilt sie als liegen geblieben
const SCHLAF = new Int32Array(new SharedArrayBuffer(4));
export function mitSperre(datei, tun) {
  const sperre = join(dirname(datei), `.${basename(datei)}.sperre`);
  mkdirSync(dirname(sperre), { recursive: true });
  for (let i = 0; ; i++) {
    try { closeSync(openSync(sperre, 'wx')); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - statSync(sperre).mtimeMs > 10000) { unlinkSync(sperre); continue; } } catch { continue; }
      if (i > 300) throw Object.assign(new Error('Die Notiz wird gerade geschrieben. Gleich noch einmal versuchen.'), { code: 423 });
      Atomics.wait(SCHLAF, 0, 0, 10);
    }
  }
  try { return tun(); } finally { try { unlinkSync(sperre); } catch { /* schon weg */ } }
}

// ── Lesen ──
export function buchOrt(buch) {
  const id = kennung(buch); if (!id) return null;
  const pfad = join(ORDNER(), id);
  try { return darunter(realpathSync(ORDNER()), realpathSync(pfad)) && statSync(pfad).isDirectory() ? { id, pfad } : null; } catch { return null; }
}
function ausDatei(buch, notiz, roh, datei) {
  const { kopf, text } = zerlegen(roh);
  let geaendert = kopf.geaendert || null;
  if (!geaendert) try { geaendert = statSync(datei).mtime.toISOString(); } catch { /* */ }
  return { id: notiz, buch, text, angelegt: kopf.angelegt || null, geaendert, stand: standVon(roh) };
}
export function notizLesen(buch, notiz) {
  const B = buchOrt(buch), id = kennung(notiz); if (!B || !id) return null;
  const datei = join(B.pfad, `${id}.md`);
  try { return ausDatei(B.id, id, readFileSync(datei, 'utf8'), datei); } catch { return null; }
}
function notizenIn(B) {
  let dateien = []; try { dateien = readdirSync(B.pfad).filter((f) => f.endsWith('.md') && kennung(f.slice(0, -3))); } catch { /* */ }
  return dateien.map((f) => notizLesen(B.id, f.slice(0, -3))).filter(Boolean);
}
function buchLesen(B, { mitText = false } = {}) {
  const meta = lies(join(B.pfad, 'notizbuch.json')) ?? {}, N = notizenIn(B), ids = new Set(N.map((n) => n.id));
  const eigen = (Array.isArray(meta.reihenfolge) ? meta.reihenfolge : []).filter((x, i, a) => ids.has(x) && a.indexOf(x) === i);
  const rest = N.filter((n) => !eigen.includes(n.id)).sort((a, b) => titelVon(a.text).localeCompare(titelVon(b.text), 'de')).map((n) => n.id);
  return { id: B.id, titel: String(meta.titel || B.id), reihenfolge: [...eigen, ...rest],
    ...(kaputt(join(B.pfad, 'notizbuch.json')) ? { hinweis: `${B.id}/notizbuch.json ist beschädigt (kein gültiges JSON): Titel und Reihenfolge fehlen hier, bitte die Datei ansehen.` } : {}),
    notizen: N.map((n) => ({ id: n.id, titel: titelVon(n.text), vorschau: vorschauVon(n.text), angelegt: n.angelegt, geaendert: n.geaendert, stand: n.stand, ...(mitText ? { text: n.text } : {}) })) };
}
export function buecherLesen(opt) {
  let namen = []; try { namen = readdirSync(ORDNER(), { withFileTypes: true }).filter((d) => d.isDirectory() && kennung(d.name)).map((d) => d.name); } catch { /* noch keins */ }
  return namen.map((id) => buchOrt(id)).filter(Boolean).map((B) => buchLesen(B, opt)).sort((a, b) => a.titel.localeCompare(b.titel, 'de') || a.id.localeCompare(b.id));
}

// ── Schreiben ──
// F-066/F-071: Fehlt notizbuch.json, gilt die Vorgabe; ist sie da und kaputt, wird nichts geschrieben (Rückgabe { fehler, code }, sonst null)
const metaName = (B) => `${B.id}/notizbuch.json`;
function metaFehler(B) { try { liesStreng(join(B.pfad, 'notizbuch.json'), {}, { name: metaName(B) }); return null; } catch (e) { return { fehler: e.message, code: e.code }; } }
function reihenfolgeAendern(B, tun) {
  const datei = join(B.pfad, 'notizbuch.json');
  try { mitSperre(datei, () => { const m = liesStreng(datei, { titel: B.id }, { name: metaName(B) }); const r = tun(Array.isArray(m.reihenfolge) ? m.reihenfolge : []); atomar(datei, JSON.stringify({ ...m, reihenfolge: r }, null, 1) + '\n'); }); return null; }
  catch (e) { if (e.code === 409) return { fehler: e.message, code: 409 }; throw e; }
}
const ortsZeit = () => { const d = new Date(), z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`; };
function freieKennung(B, wunsch) { let id = wunsch; for (let i = 2; existsSync(join(B.pfad, `${id}.md`)); i++) id = `${wunsch}-${i}`; return id; }

// Eine Notiz schreiben. basis: Stand, auf dem der Text aufbaut (undefined = ohne Prüfung, null = neue Notiz). Ohne notiz: neue Notiz mit freier Kennung.
export function notizSchreiben(buch, notiz, text, { basis, kennungWunsch, zeiten } = {}) {
  const B = buchOrt(buch); if (!B) return { fehler: 'Dieses Notizbuch gibt es nicht.', code: 404 };
  text = normal(text);
  if (text.length > GROESSTE_NOTIZ) return { fehler: 'Die Notiz ist zu lang (höchstens 200.000 Zeichen).', code: 413 };
  if (notiz != null && !kennung(notiz)) return { fehler: 'Kennung der Notiz: Kleinbuchstaben, Ziffern, Bindestriche', code: 400 };
  const neu = notiz == null, id = neu ? freieKennung(B, kennung(kennungWunsch) ?? `notiz-${ortsZeit()}`) : notiz, datei = join(B.pfad, `${id}.md`);
  const r = mitSperre(datei, () => {
    let alt = null; try { alt = readFileSync(datei, 'utf8'); } catch { /* neu */ }
    if (alt === null && typeof basis === 'string') return { fehler: 'Diese Notiz liegt nicht mehr im Notizbuch.', code: 410 };
    if (alt !== null && neu) return { fehler: 'Kennung schon vergeben', code: 409 };
    if (alt !== null && basis !== undefined && basis !== standVon(alt)) return { fehler: 'Die Notiz wurde inzwischen geändert.', code: 409, aktuell: ausDatei(B.id, id, alt, datei) };
    if (alt === null) { const f = metaFehler(B); if (f) return f; }   // neue Notiz kommt in die Reihenfolge: ist notizbuch.json kaputt, nichts schreiben
    const vorher = alt !== null ? zerlegen(alt) : { kopf: {}, text: null };
    if (vorher.text === text) return { ok: true, notiz: ausDatei(B.id, id, alt, datei) };   // nichts geändert: Datei und Zeit bleiben
    const jetzt = new Date().toISOString(), kopf = { ...vorher.kopf, angelegt: zeiten?.angelegt ?? vorher.kopf.angelegt ?? jetzt, geaendert: zeiten?.geaendert ?? jetzt };
    const inhalt = inhaltVon(kopf, text); atomar(datei, inhalt);
    return { ok: true, neu: alt === null, notiz: { id, buch: B.id, text, angelegt: kopf.angelegt, geaendert: kopf.geaendert, stand: standVon(inhalt) } };
  });
  if (r.ok && r.neu) { const h = reihenfolgeAendern(B, (l) => [...l.filter((x) => x !== id), id]); if (h) r.hinweis = h.fehler; }
  return r;
}
// Text unten anhängen (Befehl der Agenten): liest und schreibt unter derselben Sperre, nichts geht verloren
export function notizAnhaengen(buch, notiz, zusatz) {
  const B = buchOrt(buch); if (!B) return { fehler: 'Dieses Notizbuch gibt es nicht.', code: 404 };
  const id = kennung(notiz); if (!id) return { fehler: 'Kennung der Notiz: Kleinbuchstaben, Ziffern, Bindestriche', code: 400 };
  zusatz = normal(zusatz); if (!zusatz.trim()) return { fehler: 'Kein Text bekommen', code: 400 };
  const datei = join(B.pfad, `${id}.md`);
  const r = mitSperre(datei, () => {
    let alt = null; try { alt = readFileSync(datei, 'utf8'); } catch { /* neu */ }
    if (alt === null) { const f = metaFehler(B); if (f) return f; }
    const vorher = alt !== null ? zerlegen(alt) : { kopf: {}, text: '' }, bisher = normal(vorher.text), text = bisher.trim() ? `${bisher}\n\n${zusatz}` : zusatz;
    if (text.length > GROESSTE_NOTIZ) return { fehler: 'Die Notiz würde zu lang (höchstens 200.000 Zeichen).', code: 413 };
    const jetzt = new Date().toISOString(), kopf = { ...vorher.kopf, angelegt: vorher.kopf.angelegt ?? jetzt, geaendert: jetzt }, inhalt = inhaltVon(kopf, text);
    atomar(datei, inhalt);
    return { ok: true, neu: alt === null, notiz: { id, buch: B.id, text, angelegt: kopf.angelegt, geaendert: kopf.geaendert, stand: standVon(inhalt) } };
  });
  if (r.ok && r.neu) { const h = reihenfolgeAendern(B, (l) => [...l.filter((x) => x !== id), id]); if (h) r.hinweis = h.fehler; }
  return r;
}
// Leere Notiz entfernen. Nur leer und nur auf dem bekannten Stand: es geht nichts verloren.
export function leereEntfernen(buch, notiz, basis) {
  const B = buchOrt(buch), id = kennung(notiz); if (!B || !id) return { fehler: 'Diese Notiz gibt es nicht.', code: 404 };
  const datei = join(B.pfad, `${id}.md`);
  const r = mitSperre(datei, () => {
    let alt; try { alt = readFileSync(datei, 'utf8'); } catch { return { ok: true, schonWeg: true }; }
    if (zerlegen(alt).text.trim() || (basis !== undefined && basis !== standVon(alt))) return { fehler: 'Die Notiz ist nicht leer.', code: 409 };
    unlinkSync(datei); return { ok: true };
  });
  if (r.ok && !r.schonWeg) { const h = reihenfolgeAendern(B, (l) => l.filter((x) => x !== id)); if (h) r.hinweis = h.fehler; }   // eine Kennung zu viel in der Reihenfolge schadet nicht (buchLesen lässt sie weg)
  return r;
}
export function buchNeu(titel) {
  titel = String(titel ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!titel) return { fehler: 'Gib dem Notizbuch einen Namen.', code: 400 };
  if (buecherLesen().some((b) => b.titel.toLowerCase() === titel.toLowerCase())) return { fehler: `Ein Notizbuch „${titel}“ gibt es schon.`, code: 409 };
  const w = slug(titel, 'notizbuch'); let id = w; for (let i = 2; existsSync(join(ORDNER(), id)); i++) id = `${w}-${i}`;
  atomar(join(ORDNER(), id, 'notizbuch.json'), JSON.stringify({ titel, reihenfolge: [] }, null, 1) + '\n');
  return { ok: true, buch: { id, titel, reihenfolge: [], notizen: [] } };
}
export function buchUmbenennen(buch, titel) {
  const B = buchOrt(buch); if (!B) return { fehler: 'Dieses Notizbuch gibt es nicht.', code: 404 };
  titel = String(titel ?? '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!titel) return { fehler: 'Gib dem Notizbuch einen Namen.', code: 400 };
  const datei = join(B.pfad, 'notizbuch.json');
  const r = mitSperre(datei, () => {
    let m; try { m = liesStreng(datei, { reihenfolge: [] }, { name: metaName(B) }); } catch (e) { return { fehler: e.message, code: e.code }; }
    atomar(datei, JSON.stringify({ ...m, titel }, null, 1) + '\n'); return { ok: true };
  });
  return r.ok ? { ok: true, buch: { id: B.id, titel } } : r;
}
// In den Papierkorb: eine Notiz oder das ganze Notizbuch mit Anhängen
function verschieben(von, nach) {
  if (existsSync(nach)) throw new Error(`Im Papierkorb liegt schon ${basename(nach)}: nichts ersetzt, nichts verschoben`);   // F-067
  mkdirSync(dirname(nach), { recursive: true });
  try { renameSync(von, nach); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    const kopie = (a, b) => { if (statSync(a).isDirectory()) { mkdirSync(b, { recursive: true }); for (const n of readdirSync(a)) kopie(join(a, n), join(b, n)); } else copyFileSync(a, b); };
    kopie(von, nach); rmSync(von, { recursive: true, force: true });
  }
}
export function inPapierkorb(buch, notiz) {
  const B = buchOrt(buch); if (!B) return { fehler: 'Dieses Notizbuch gibt es nicht.', code: 404 };
  // F-067: dasselbe Notizbuch am selben Tag nochmal: neuer Ordner im Papierkorb, die erste Fassung bleibt
  if (notiz == null) { const korb = papierkorb(`notizbuch-${B.id}`, { belegt: [B.id] }), ziel = join(korb, B.id); verschieben(B.pfad, ziel); return { ok: true, papierkorb: korb }; }
  const id = kennung(notiz), datei = id && join(B.pfad, `${id}.md`); if (!datei || !existsSync(datei)) return { fehler: 'Diese Notiz gibt es nicht.', code: 404 };
  const korb = papierkorb(`notiz-${B.id}`);
  let ziel = join(korb, `${id}.md`); for (let i = 2; existsSync(ziel); i++) ziel = join(korb, `${id}-${i}.md`);
  mitSperre(datei, () => verschieben(datei, ziel));
  const h = reihenfolgeAendern(B, (l) => l.filter((x) => x !== id));
  return { ok: true, papierkorb: korb, ...(h ? { hinweis: h.fehler } : {}) };
}

// ── Suchen: Titel und Text aller Notizen, Groß/klein und Akzente egal, alle Worte müssen vorkommen ──
export function suchen(q, { buch } = {}) {
  const worte = suchWorte(q); if (!worte.length) return [];
  const aus = [];
  for (const B of buecherLesen({ mitText: true })) {
    if (buch && B.id !== buch) continue;
    for (const n of B.notizen) {
      const f = `${falten(n.titel)}\n${falten(n.text)}`;
      if (worte.every((w) => f.includes(w))) aus.push({ buch: B.id, buchTitel: B.titel, notiz: n.id, titel: n.titel, geaendert: n.geaendert, ...ausschnitt(koerperVon(n.text), worte) });
    }
  }
  return aus.sort((a, b) => String(b.geaendert ?? '').localeCompare(String(a.geaendert ?? '')));
}

// ── Anhänge: <buch>/anhaenge/<datei>, im Text „anhaenge/<datei>“ ──
const ART = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic' };
export function anhangPfad(buch, pfad) {
  const B = buchOrt(buch); if (!B) return null;
  let p = String(pfad ?? ''); try { p = decodeURIComponent(p); } catch { /* schon roh */ }
  const m = /^anhaenge\/([^/\\]+)$/.exec(p); if (!m || m[1].startsWith('.')) return null;
  const basis = join(B.pfad, 'anhaenge'), datei = join(basis, m[1]);
  if (!darunter(basis, datei) || !ART[extname(datei).toLowerCase()]) return null;
  try { return darunter(realpathSync(B.pfad), realpathSync(datei)) && statSync(datei).isFile() ? datei : null; } catch { return null; }
}
export function anhangSpeichern(buch, name, daten) {
  const B = buchOrt(buch); if (!B) return { fehler: 'Dieses Notizbuch gibt es nicht.', code: 404 };
  name = basename(String(name ?? '')).normalize('NFC'); const ext = extname(name).toLowerCase();
  if (!ART[ext]) return { fehler: 'Nur PDF und Bilder (PNG, JPG, HEIC, GIF, WebP)', code: 400 };
  if (!daten?.length) return { fehler: 'Die Datei ist leer', code: 400 };
  if (ext === '.pdf' && daten.subarray(0, 5).toString() !== '%PDF-') return { fehler: 'Das ist kein PDF', code: 400 };
  const stamm = name.slice(0, name.length - ext.length).replace(/[^\p{L}\p{N}.-]+/gu, '_').replace(/^[_.]+|_+$/g, '').slice(0, 80) || 'Anhang';
  const ordner = join(B.pfad, 'anhaenge'); mkdirSync(ordner, { recursive: true });
  const gleich = (f) => { try { return readFileSync(join(ordner, f)).equals(daten); } catch { return false; } };
  let datei = stamm + ext;
  for (let i = 2; existsSync(join(ordner, datei)) && !gleich(datei); i++) datei = `${stamm}-${i}${ext}`;   // dieselbe Datei noch einmal: keine Kopie
  if (!existsSync(join(ordner, datei))) atomar(join(ordner, datei), daten);
  return { ok: true, pfad: `anhaenge/${datei}`, titel: stamm.replace(/_/g, ' ') };
}

// ── Übernahme eines Kurses: Kurs → Notizbuch, Notiz „<datum>|<fach>“ → <fach>.md (Text Zeichen für Zeichen), Themen des Lernpfads
// unten als Aufgabenliste „### Themen“ (fertig = abgehakt, sonst offen), Reihenfolge = Fächer des Kurses, Zeiten aus dem alten Eintrag
// (geaendert; angelegt = Kurstag, die Uhrzeit hat das alte Format nicht). Die alten Dateien bleiben liegen; entfernen erst nach der Prüfung.
export function ausKurs(kursId) {
  const L = lernenOrdner(), id = kennung(kursId); if (!id) throw new Error('Kennung des Kurses: Kleinbuchstaben, Ziffern, Bindestriche');
  const k = lies(join(L, 'kurse', `${id}.json`)); if (!k?.faecher) throw new Error(`Kurs ${id} nicht gefunden (${join(L, 'kurse')})`);
  if (existsSync(join(ORDNER(), id))) throw new Error(`Das Notizbuch ${id} gibt es schon`);
  const alle = liesStreng(join(L, 'notizen', `${id}.json`), {}, { name: `notizen/${id}.json` });   // F-066: kaputt = abbrechen, statt Notizen wegzulassen
  const N = Object.entries(alle).filter(([, n]) => n?.text).map(([s, n]) => { const [datum, fach = ''] = s.split('|'); return { s, datum, fach, text: n.text, geaendert: n.geaendert }; })
    .sort((a, b) => a.datum.localeCompare(b.datum));
  const faecher = [...k.faecher, ...[...new Set(N.map((n) => n.fach))].filter((f) => !k.faecher.some((x) => x.id === f)).map((f) => ({ id: f, titel: f }))];
  const fertig = (s) => ['fertig', 'veroeffentlicht'].includes(s.status);
  const plan = [];
  for (const f of faecher) {
    const T = lies(join(L, 'lernpfade', `${f.lernpfad}.json`))?.schritte ?? [], eigene = N.filter((n) => n.fach === f.id);
    const themen = T.length ? `### Themen\n${T.map((t) => `- [${fertig(t) ? 'x' : ' '}] ${t.titel}${t.quellen?.length ? ` · ${t.quellen.length === 1 ? 'Quelle' : 'Quellen'}: ${t.quellen.join('; ')}` : ''}`).join('\n')}` : '';
    if (!eigene.length && themen) plan.push({ id: slug(f.id), alt: '', text: `## ${f.titel}\n\n${themen}`, themen: T.length, geaendert: null, angelegt: null });
    eigene.forEach((n, i) => {
      const nid = slug(eigene.length > 1 ? `${f.id}-${n.datum}` : f.id), letzte = i === eigene.length - 1;
      plan.push({ id: nid, schluessel: n.s, alt: n.text, text: letzte && themen ? `${n.text}\n\n${themen}` : n.text, themen: letzte ? T.length : 0, geaendert: n.geaendert, angelegt: n.datum });
    });
  }
  const r = buchNeu(k.titel || id); if (!r.ok) throw new Error(r.fehler);
  if (r.buch.id !== id) { renameSync(join(ORDNER(), r.buch.id), join(ORDNER(), id)); }
  const bericht = [];
  for (const p of plan) {
    const w = notizSchreiben(id, null, p.text, { kennungWunsch: p.id, zeiten: { angelegt: p.angelegt ?? undefined, geaendert: p.geaendert ?? undefined } });
    if (!w.ok) throw new Error(`${p.id}: ${w.fehler}`);
    const zurueck = notizLesen(id, w.notiz.id), teil = zurueck.text.slice(0, p.alt.length);
    bericht.push({ schluessel: p.schluessel ?? null, notiz: w.notiz.id, datei: join(ORDNER(), id, `${w.notiz.id}.md`), shaVorher: p.alt ? sha256(p.alt) : null, shaNachher: p.alt ? sha256(teil) : null,
      gleich: p.alt ? teil === p.alt && sha256(teil) === sha256(p.alt) : null, rest: zurueck.text.slice(p.alt.length) === (p.text.slice(p.alt.length)), themen: p.themen, geaendert: zurueck.geaendert });
  }
  reihenfolgeAendern(buchOrt(id), () => bericht.map((b) => b.notiz));
  return { buch: id, titel: k.titel, notizen: bericht, themen: bericht.reduce((a, b) => a + b.themen, 0), alles: bericht.every((b) => b.gleich !== false && b.rest) };
}

// ── Routen ──
const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
async function roh(req, max) {
  const teile = []; let n = 0;
  for await (const d of req) { n += d.length; if (n > max) throw Object.assign(new Error(`Die Datei ist zu groß (höchstens ${Math.round(max / 1048576)} MB).`), { code: 413 }); teile.push(d); }
  return Buffer.concat(teile);
}
const jsonVon = async (req, max = 1e6) => { const t = (await roh(req, max)).toString('utf8'); try { return JSON.parse(t || '{}'); } catch { throw Object.assign(new Error('kein JSON'), { code: 400 }); } };
const antwort = (res, r) => (r.ok ? json(res, r) : json(res, { fehler: r.fehler, ...(r.aktuell ? { aktuell: r.aktuell } : {}) }, r.code ?? 400));

// eigeneSeite: POST mit JSON von der eigenen Seite; vonHier: dasselbe ohne JSON-Pflicht (Anhänge kommen als Datei)
export async function notizbuecherApi(req, res, url, { eigeneSeite, vonHier }) {
  const was = url.pathname.split('/')[4] ?? '', post = req.method === 'POST', q = url.searchParams;
  if (post && !(was === 'anhang' ? vonHier(req) : eigeneSeite(req))) return json(res, { fehler: 'nur aus der Engine' }, 403);
  try {
    if (!was && !post) return json(res, { heute: heute(), ordner: anzeigeOrt(ORDNER()), buecher: buecherLesen() });
    if (was === 'notiz' && !post) { const n = notizLesen(q.get('buch'), q.get('notiz')); return n ? json(res, n) : json(res, { fehler: 'Diese Notiz gibt es nicht.' }, 404); }
    if (was === 'stand' && !post) { const n = notizLesen(q.get('buch'), q.get('notiz')); return n ? json(res, { stand: n.stand, geaendert: n.geaendert }) : json(res, { fehler: 'Diese Notiz gibt es nicht.' }, 404); }
    if (was === 'suche' && !post) return json(res, { q: q.get('q') ?? '', treffer: suchen(q.get('q') ?? '', { buch: q.get('buch') || undefined }) });
    if (was === 'anhang' && !post) {
      const p = anhangPfad(q.get('buch'), q.get('pfad')); if (!p) return json(res, { fehler: 'Datei unbekannt' }, 404);
      const s = statSync(p); res.writeHead(200, { 'Content-Type': ART[extname(p).toLowerCase()], 'Content-Length': s.size, 'Cache-Control': 'no-cache' }); return pipeline(createReadStream(p), res, () => {});
    }
    if (was === 'pdfseite' && !post) { const p = anhangPfad(q.get('buch'), q.get('pfad')); return p && /\.pdf$/i.test(p) ? await seiteBild(req, res, p, q.get('seite'), q.get('breite')) : json(res, { fehler: 'Datei unbekannt' }, 404); }
    if (!post) return json(res, { fehler: 'unbekannt' }, 404);
    if (was === 'anhang') return antwort(res, anhangSpeichern(q.get('buch'), q.get('name'), await roh(req, GROESSTER_ANHANG)));
    const o = await jsonVon(req);
    if (was === 'notiz') return antwort(res, notizSchreiben(o.buch, o.notiz ?? null, o.text, { basis: o.basis ?? null }));
    if (was === 'weg') return antwort(res, leereEntfernen(o.buch, o.notiz, o.basis ?? undefined));
    if (was === 'neu') return antwort(res, buchNeu(o.titel));
    if (was === 'umbenennen') return antwort(res, buchUmbenennen(o.buch, o.titel));
    if (was === 'papierkorb') return antwort(res, inPapierkorb(o.buch, o.notiz ?? null));
    if (was === 'finder') {
      const B = buchOrt(o.buch), p = B && (o.notiz == null ? B.pfad : kennung(o.notiz) && join(B.pfad, `${o.notiz}.md`));
      if (!p || !existsSync(p)) return json(res, { fehler: 'nicht gefunden' }, 404);
      zeigen(p); return json(res, { ok: true });
    }
    return json(res, { fehler: 'unbekannt' }, 404);
  } catch (e) { if (!res.headersSent) json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
}

// ── Befehl für Agenten ──
if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) {
  const { ende } = await import('./beenden.mjs');
  const [befehl, ...a] = process.argv.slice(2);
  const stdin = async (t) => { if (t !== '-') return t; let s = ''; process.stdin.setEncoding('utf8'); for await (const d of process.stdin) s += d; return s; };   // F-132
  const fehler = (t) => { console.error(`✗ ${t}`); ende(1); };
  const zeit = (iso) => (iso ? new Date(iso).toLocaleString('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
  if (befehl === 'liste') {
    const L = buecherLesen();
    if (!L.length) console.log(`(noch kein Notizbuch in ${ORDNER()})`);
    for (const b of L) { console.log(`${b.titel}  [${b.id}]  ${b.notizen.length} ${b.notizen.length === 1 ? 'Notiz' : 'Notizen'}`); for (const id of b.reihenfolge) { const n = b.notizen.find((x) => x.id === id); console.log(`  ${n.id.padEnd(28)} ${zeit(n.geaendert)}  ${n.titel || '(leer)'}`); } }
    ende(0);
  } else if (befehl === 'zeigen' && a[1]) {
    const n = notizLesen(a[0], a[1]); if (!n) fehler(`Notiz ${a[0]}/${a[1]} gibt es nicht (node werkzeuge/notizbuecher.mjs liste)`); else { console.log(n.text || '(leer)'); ende(0); }
  } else if ((befehl === 'anhaengen' || befehl === 'schreiben') && a[2] !== undefined) {
    const t = await stdin(a[2]);
    const r = befehl === 'anhaengen' ? notizAnhaengen(a[0], a[1], t) : normal(t) ? notizSchreiben(a[0], a[1], t) : { fehler: 'Kein Text bekommen' };
    if (!r.ok) fehler(r.fehler); else { console.log(`✓ Notiz ${r.notiz.buch}/${r.notiz.id} ${r.neu ? 'angelegt' : befehl === 'anhaengen' ? 'ergänzt' : 'ersetzt'} (${r.notiz.text.length} Zeichen). Eine offene Notiz in der Engine zeigt es gleich.`); ende(0); }
  } else if (befehl === 'neu' && a[1]) {
    const zusatz = a[2] !== undefined ? normal(await stdin(a[2])) : '', B = buchOrt(a[0]);
    const r = B ? notizSchreiben(a[0], null, `## ${a[1].trim()}${zusatz ? `\n${zusatz}` : ''}`, { kennungWunsch: slug(a[1]) }) : { fehler: `Notizbuch ${a[0]} gibt es nicht` };
    if (!r.ok) fehler(r.fehler); else { console.log(`✓ Notiz ${r.notiz.buch}/${r.notiz.id} angelegt`); ende(0); }
  } else if (befehl === 'notizbuch' && a[0]) {
    const r = buchNeu(a[0]); if (!r.ok) fehler(r.fehler); else { console.log(`✓ Notizbuch „${r.buch.titel}“ angelegt: ${r.buch.id}`); ende(0); }
  } else if (befehl === 'suchen' && a[0]) {
    const T = suchen(a.join(' ')); if (!T.length) console.log('(nichts gefunden)');
    for (const t of T) console.log(`${t.buch}/${t.notiz}  ${t.titel}\n  ${t.ausschnitt}`);
    ende(0);
  } else if (befehl === 'anhang' && a[1]) {
    let d; try { d = readFileSync(a[1]); } catch { fehler(`Datei ${a[1]} nicht lesbar`); }
    if (d) { const r = anhangSpeichern(a[0], basename(a[1]), d); if (!r.ok) fehler(r.fehler); else { console.log(`![${r.titel}](${r.pfad})`); ende(0); } }
  } else if (befehl === 'aus-kurs' && a[0]) {
    let r; try { r = ausKurs(a[0]); } catch (e) { fehler(e.message); }
    console.log(`Notizbuch „${r.titel}“ [${r.buch}], ${r.notizen.length} Notizen, ${r.themen} Themen als Aufgaben`);
    for (const n of r.notizen) console.log(`  ${n.gleich === null ? '·' : n.gleich ? '✓' : '✗'} ${(n.schluessel ?? '(nur Themen)').padEnd(34)} → ${n.notiz}.md  SHA-256 vorher ${n.shaVorher ?? '–'}  nachher ${n.shaNachher ?? '–'}  Themen ${n.themen}`);
    console.log(r.alles ? '✓ Texte Zeichen für Zeichen gleich. Die alten Dateien liegen noch unter lernen/ (kurse, lernpfade, notizen).' : '✗ Abweichung – alte Dateien nicht entfernen');
    ende(r.alles ? 0 : 1);
  } else { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((z) => z.startsWith('//')).join('\n')); ende(0); }
}

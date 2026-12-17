// Lernen.
// notizSchreiben und der Befehl für den Agenten aus tools/notiz.mjs, Anhänge, PDF-Seiten und Skripte aus tools/notiz-anhang.mjs.
// Anders als dort: die Ordner (engine.json → ordner.lernen statt education/), die erfundenen Beispiele (beispiele/lernen, nur zum Ansehen) und
// die Skripte des Fachs, die nur aus den Anhängen des Kurses kommen.
//
// Datum „heute“ ist das Ortsdatum, nicht UTC (toISOString() liefert zwischen 0 und 1–2 Uhr den Vortag, Vorbild heute() in tools/plattform.mjs der
// eintragen mit werkzeuge/kurs-schritt.mjs.
//
// Ordner (Vorgabe lernen/, nicht im Git; Umlenken für Prüfungen: ENGINE_LERNEN_ORDNER, ENGINE_BEISPIELE_ORDNER):
//   kurse/<kurs>.json        { id, titel, ort, faecher: [{ id, titel, lernpfad }], termine: [{ datum, von, bis, gegenstand, fach, teil }] }
//   lernpfade/<pfad>.json    { id, titel, kurs, fach, schritte: [{ nr, titel, status, film?, kurstag?, quellen? }] }  (status fertig = Haken)
//   notizen/<kurs>.json      { "<datum>|<fach>": { text, geaendert } }   notizen/anhaenge/<kurs>/  PDF und Bilder der Notizen
// Ein Beispielkurs bleibt unverändert: Notizen dazu landen in deinem Ordner (leerer Text verdeckt eine Notiz des Beispiels), ein Lernplan
// dazu kopiert den Kurs vorher in deinen Ordner. In den Papierkorb geht nur, was dir gehört.
//
// Routen (eingehängt in server.mjs, POST nur von der eigenen Seite):
//   GET  /api/app/education                       { heute, kurse }
//   GET  /api/app/education/notiz?kurs&datum&fach  { text, geaendert }          POST { kurs, datum, fach, text } (leer = löschen)
//   POST /api/app/education/import                { name, inhalt (Base64), speichern?, titel?, kurs? }   ohne speichern nur die Vorschau
//   POST /api/app/education/entfernen             { kurs }   Kurs, Lernpfade, Notizen und Anhänge in den Papierkorb
//   GET  /api/app/education/anhang?pfad=anhaenge/<kurs>/<datei>   POST ?kurs&name (Körper = Datei) → { pfad, titel }
//   GET  /api/app/education/pdfseite?pfad&seite&breite   GET /api/app/education/pdfinfo?pfad   GET|POST /api/app/education/skript
// Befehl für den Agenten (wie tools/notiz.mjs): node werkzeuge/lernen.mjs notiz zeigen|anhaengen|ersetzen <kurs> <datum> <fach> ["Text" | -]
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { DATEN, WURZEL } from './stand.mjs';
import { darunter, laufen, papierkorb, pdfinfo, pdftoppm } from './plattform.mjs';
import { kaputt, liesStreng } from './json-streng.mjs';
import { erkennen as kursErkennen, vorschau as kursVorschau, kursSpeichern, lernplanSpeichern, ZUORDNUNG } from './kurs-import.mjs';

const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };
const ort = (p) => (isAbsolute(p) ? p : join(DATEN, p));
export const eigenOrdner = () => process.env.ENGINE_LERNEN_ORDNER || ort(engineJson().ordner?.lernen ?? 'lernen');
const beispielOrdner = () => join(process.env.ENGINE_BEISPIELE_ORDNER || join(WURZEL, 'beispiele'), 'lernen');
const wurzeln = () => [{ pfad: eigenOrdner(), beispiel: false }, { pfad: beispielOrdner(), beispiel: true }];
export const heute = (d = new Date()) => { const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const kursId = (k) => String(k ?? '').replace(/[^\w-]/g, '');
const lies = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const schreiben = (datei, o) => { mkdirSync(dirname(datei), { recursive: true }); const tmp = `${datei}.neu`; writeFileSync(tmp, JSON.stringify(o, null, 1) + '\n'); renameSync(tmp, datei); };   // erst ganz schreiben, dann tauschen
const jsonDateien = (d) => { try { return readdirSync(d).filter((f) => f.endsWith('.json') && !f.startsWith('.')); } catch { return []; } };

// Wo liegt ein Kurs? Der eigene gewinnt vor dem Beispiel mit gleicher Kennung.
function kursOrt(id) {
  id = kursId(id); if (!id) return null;
  for (const w of wurzeln()) { const d = join(w.pfad, 'kurse', `${id}.json`), k = existsSync(d) && lies(d); if (k) return { ...w, datei: d, kurs: k }; }
  return null;
}
const pfadVon = (w, lernpfad) => (/^[\w-]+$/.test(String(lernpfad ?? '')) ? lies(join(w.pfad, 'lernpfade', `${lernpfad}.json`)) : null);

// ── Notizen ──
const notizDatei = (w, kurs) => join(w.pfad, 'notizen', `${kursId(kurs)}.json`);
export function notizenVon(kurs) {
  const [eigen, bsp] = wurzeln(), b = lies(notizDatei(bsp, kurs)) ?? {}, e = lies(notizDatei(eigen, kurs)) ?? {};
  return Object.fromEntries(Object.entries({ ...b, ...e }).filter(([, n]) => n?.text));   // leerer eigener Text verdeckt die Notiz des Beispiels
}
// Gemeinsam für App und Befehl: prüft Kurs und Kurstag, schreibt ganz oder gar nicht. Leerer Text löscht die Notiz.
export function notizSchreiben(kurs, datum, fach, text) {
  const o = kursOrt(kurs); if (!o) return { fehler: 'Kurs unbekannt', code: 404 };
  const k = o.kurs; datum = String(datum ?? ''); fach = String(fach ?? ''); text = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!k.termine?.some((t) => t.datum === datum && (t.fach ?? '') === fach)) return { fehler: 'Diesen Kurstag gibt es nicht', code: 404 };
  if (text.length > 2e4) return { fehler: 'Die Notiz ist zu lang (höchstens 20.000 Zeichen).', code: 400 };
  const [eigen, bsp] = wurzeln(), datei = notizDatei(eigen, k.id), schluessel = `${datum}|${fach}`;
  let alle; try { alle = liesStreng(datei, {}, { name: `notizen/${k.id}.json` }); } catch (e) { return { fehler: e.message, code: e.code }; }   // F-066: kaputte Datei nie überschreiben
  if (text) alle[schluessel] = { text, geaendert: new Date().toISOString() };
  else if (lies(notizDatei(bsp, k.id))?.[schluessel]?.text) alle[schluessel] = { text: '', geaendert: new Date().toISOString() };
  else delete alle[schluessel];
  schreiben(datei, Object.fromEntries(Object.entries(alle).sort(([a], [b]) => a.localeCompare(b))));
  return { ok: true, schluessel, notiz: text ? alle[schluessel] : null };
}

// ── Kurse für die Oberfläche ──
export function education() {
  const kurse = [], ids = new Set(), fertig = (s) => ['fertig', 'veroeffentlicht'].includes(s.status);
  for (const w of wurzeln()) for (const f of jsonDateien(join(w.pfad, 'kurse'))) {
    const k = lies(join(w.pfad, 'kurse', f));
    if (!k?.id || ids.has(k.id) || !Array.isArray(k.faecher) || !Array.isArray(k.termine)) { if (!k) console.error(`  ✖ ${f} nicht lesbar, übersprungen`); continue; }
    ids.add(k.id);
    kurse.push({ id: k.id, titel: k.titel, ort: k.ort, bereich: k.bereich ?? k.id, bereichTitel: k.bereichTitel ?? k.titel, beispiel: w.beispiel,
      art: k.art ?? null, jetzt: k.jetzt ?? null, naechster: k.naechster ?? null,   // Bau-Kurs (E-015): Bautagebuch, „Jetzt“ und nächster Schritt
      faecher: k.faecher.map((fa) => { const P = pfadVon(w, fa.lernpfad) ?? { schritte: [] }, T = k.termine.filter((t) => t.fach === fa.id);
        return { ...fa, termine: T, themen: (P.schritte ?? []).map((s) => ({ nr: s.nr, titel: s.titel, status: s.status, film: s.film ?? null, kurstag: s.kurstag ?? null, quellen: s.quellen?.length ?? 0, erledigt: fertig(s) })) }; }),
      termine: k.termine.map(({ datum, von, bis, gegenstand, fach, teil }) => ({ datum, von, bis, gegenstand, fach, teil })), notizen: notizenVon(k.id),
      ...(!w.beispiel && kaputt(notizDatei(w, k.id)) ? { notizenFehler: `notizen/${k.id}.json ist beschädigt (kein gültiges JSON): die Notizen erscheinen leer, gespeichert wird erst nach der Reparatur der Datei.` } : {}) });
  }
  return { heute: heute(), kurse };
}

// Ein Beispielkurs wird vor dem ersten Ändern in den eigenen Ordner kopiert (mit seinen Lernpfaden), das Beispiel bleibt
function alsEigenen(id) {
  const o = kursOrt(id); if (!o?.beispiel) return;
  const [eigen] = wurzeln();
  schreiben(join(eigen.pfad, 'kurse', `${o.kurs.id}.json`), o.kurs);
  for (const f of o.kurs.faecher) { const p = pfadVon(o, f.lernpfad); if (p && !existsSync(join(eigen.pfad, 'lernpfade', `${f.lernpfad}.json`))) schreiben(join(eigen.pfad, 'lernpfade', `${f.lernpfad}.json`), p); }
}

// ── Routen ──
const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
async function roh(req, max) {
  const teile = []; let n = 0;
  for await (const d of req) { n += d.length; if (n > max) throw Object.assign(new Error(`Die Datei ist zu groß (höchstens ${Math.round(max / 1048576)} MB).`), { code: 413 }); teile.push(d); }
  return Buffer.concat(teile);
}
const jsonVon = async (req, max) => { const t = (await roh(req, max)).toString('utf8'); try { return JSON.parse(t || '{}'); } catch { throw Object.assign(new Error('kein JSON'), { code: 400 }); } };

async function kursImportieren(req, res) {
  const o = await jsonVon(req, 5e6);
  let r; try { r = kursErkennen(Buffer.from(String(o.inhalt ?? ''), 'base64'), String(o.name ?? '')); } catch (e) { return json(res, { fehler: e.message }, 422); }
  if (!o.speichern) return json(res, { ok: true, vorschau: kursVorschau(r) });
  const titel = String(o.titel ?? '').trim().slice(0, 120); if (titel) (r.kurs ?? r.lernplan).titel = titel;
  const ziel = o.kurs ? kursId(o.kurs) : null; if (r.art === 'lernplan' && ziel) alsEigenen(ziel);
  const erg = r.art === 'kurs' ? kursSpeichern(eigenOrdner(), r, { heute: heute() }) : lernplanSpeichern(eigenOrdner(), r, { kurs: ziel, heute: heute() });   // Ortsdatum statt UTC
  json(res, { ok: true, art: r.art, kurs: erg.kurs.id, titel: erg.kurs.titel });
}
// Kurs entfernen: Kursdatei, seine Lernpfade, Notizen, Skript-Wahl und Anhänge in den Papierkorb
function verschieben(von, nach) { if (existsSync(nach)) throw new Error(`Im Papierkorb liegt schon ${basename(nach)}: nichts ersetzt, nichts verschoben`); mkdirSync(dirname(nach), { recursive: true }); try { renameSync(von, nach); } catch (e) { if (e.code !== 'EXDEV') throw e; if (statSync(von).isDirectory()) { copyDir(von, nach); } else copyFileSync(von, nach); rmSync(von, { recursive: true, force: true }); } }
function copyDir(von, nach) { mkdirSync(nach, { recursive: true }); for (const n of readdirSync(von, { withFileTypes: true })) (n.isDirectory() ? copyDir : copyFileSync)(join(von, n.name), join(nach, n.name)); }
async function kursEntfernen(req, res) {
  const o = await jsonVon(req, 2e3), id = kursId(o.kurs), k = kursOrt(id);
  if (!k) return json(res, { fehler: 'Kurs unbekannt' }, 404);
  if (k.beispiel) return json(res, { fehler: 'Das ist ein erfundenes Beispiel der Referenz-Engine. Es liegt im Ordner beispiele/, eine neue Engine verschiebt ihn nach tests/beispiele/.' }, 409);
  const E = eigenOrdner();
  const weg = [k.datei, ...k.kurs.faecher.map((f) => join(E, 'lernpfade', `${f.lernpfad}.json`)), join(E, 'notizen', `${id}.json`), join(E, 'notizen', `${id}.skripte.json`), join(E, 'notizen', 'anhaenge', id)].filter((p) => existsSync(p));
  const korb = papierkorb(`kurs-${id}`, { belegt: weg.map((p) => relative(E, p)) });   // F-067: liegt dort schon eine Fassung, kommt dieser Kurs in einen neuen Ordner
  for (const p of weg) verschieben(p, join(korb, relative(E, p)));
  json(res, { ok: true, papierkorb: korb, dateien: weg.length });
}

// ── Anhänge, PDF-Seiten, Skripte. Pfade „anhaenge/<kurs>/<datei>“, eigene zuerst, dann die der Beispiele.
const ART = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.svg': 'image/svg+xml' };
const GROESSTE = 80 * 1024 * 1024;
const titelVon = (p) => basename(p, extname(p)).replace(/[_]+/g, ' ').replace(/\s*\+\s*Deckblatt$/i, '').trim();
export function aufloesen(pfad) {
  const [w, ...rest] = String(pfad ?? '').split('/');
  if (w !== 'anhaenge' || rest.length < 2 || rest.some((t) => t === '..' || t === '' || t.startsWith('.'))) return null;
  for (const x of wurzeln()) {
    const basis = join(x.pfad, 'notizen', 'anhaenge'), p = join(basis, ...rest);
    if (!darunter(basis, p) || !ART[extname(p).toLowerCase()]) return null;
    try { if (statSync(p).isFile()) return p; } catch { /* nächste Wurzel */ }
  }
  return null;
}
async function seitenZahl(p) { const t = await laufen(pdfinfo(), [p], { ms: 15000 }); return Number(t?.match(/^Pages:\s+(\d+)/m)?.[1] ?? 0); }
const CACHE = () => join(DATEN, 'ausgabe', 'app-cache', 'pdf'), LAEUFT = new Map();
export async function seiteBild(req, res, p, seite, breite) {
  const st = statSync(p), n = Math.max(1, Math.min(99999, Math.floor(+seite || 1))), b = Math.max(80, Math.min(2400, Math.floor(+breite || 1200)));
  const h = createHash('sha1').update(`${p}|${st.size}|${st.mtimeMs}|${n}|${b}`).digest('hex').slice(0, 24), ziel = join(CACHE(), `${h}.png`);
  if (!existsSync(ziel)) {
    if (!pdftoppm()) return json(res, { fehler: 'PDF-Seiten brauchen pdftoppm (Poppler), es fehlt auf diesem Rechner' }, 503);
    if (!LAEUFT.has(h)) { mkdirSync(CACHE(), { recursive: true }); LAEUFT.set(h, laufen(pdftoppm(), ['-png', '-f', n, '-l', n, '-scale-to-x', b, '-scale-to-y', -1, '-singlefile', p, join(CACHE(), h)]).finally(() => LAEUFT.delete(h))); }
    await LAEUFT.get(h);
    if (!existsSync(ziel)) return json(res, { fehler: `Seite ${n} gibt es in diesem PDF nicht` }, 404);
  }
  const etag = `"${h}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache', ETag: etag }); pipeline(createReadStream(ziel), res, () => {});
}
// Versatz gedruckte Seite → PDF-Seite: die Zahl allein in der ersten oder letzten Zeile
async function versatzFinden(p, seiten) {
  const pdftotext = pdfinfo()?.replace(/pdfinfo(\.exe)?$/, 'pdftotext$1'), zaehler = new Map();
  if (!pdftotext) return 0;
  for (const n of [12, 30, 55, 90, 140].filter((x) => x + 8 <= seiten)) {
    for (const d of [0, 1, 2, -1, 3, 4, -2, 5, 6]) {
      const t = await laufen(pdftotext, ['-f', n + d, '-l', n + d, '-layout', p, '-'], { ms: 15000 }); if (!t) continue;
      const z = t.split('\n').map((x) => x.trim()).filter(Boolean), rand = [...z.slice(0, 2), ...z.slice(-2)];
      if (rand.some((x) => new RegExp(`(^|\\s)${n}$|^${n}(\\s|$)`).test(x))) { zaehler.set(d, (zaehler.get(d) ?? 0) + 1); break; }
    }
  }
  let best = 0, max = 0; for (const [d, c] of zaehler) if (c > max) { best = d; max = c; }
  return best;
}
const skripteDatei = (kurs) => join(eigenOrdner(), 'notizen', `${kursId(kurs)}.skripte.json`);
const skripteVon = (kurs) => lies(skripteDatei(kurs)) ?? {};   // zum Anzeigen: eine kaputte Datei erscheint leer
const skripteZumSchreiben = (kurs) => liesStreng(skripteDatei(kurs), {}, { name: `notizen/${kursId(kurs)}.skripte.json` });   // F-066: kaputt = Fehler 409, nichts schreiben
function auswahl(kurs) {
  const liste = [], gesehen = new Set();
  for (const w of wurzeln()) {
    const d = join(w.pfad, 'notizen', 'anhaenge', kursId(kurs)); let n = []; try { n = readdirSync(d); } catch { continue; }
    for (const f of n.filter((x) => /\.pdf$/i.test(x) && !gesehen.has(x)).sort((a, b) => a.localeCompare(b, 'de'))) { gesehen.add(f); liste.push({ pfad: `anhaenge/${kursId(kurs)}/${f}`, titel: titelVon(f) }); }
  }
  return liste;
}
async function anhangSpeichern(req, res, url) {
  const kurs = kursId(url.searchParams.get('kurs')), name = basename(String(url.searchParams.get('name') ?? '')).normalize('NFC'), ext = extname(name).toLowerCase();
  if (!kurs || !kursOrt(kurs)) return json(res, { fehler: 'Kurs unbekannt' }, 404);
  if (!ART[ext] || ext === '.svg') return json(res, { fehler: 'Nur PDF und Bilder (PNG, JPG, HEIC, GIF, WebP)' }, 400);
  const daten = await roh(req, GROESSTE);
  if (!daten.length) return json(res, { fehler: 'Die Datei ist leer' }, 400);
  if (ext === '.pdf' && daten.subarray(0, 5).toString() !== '%PDF-') return json(res, { fehler: 'Das ist kein PDF' }, 400);
  const stamm = name.slice(0, name.length - ext.length).replace(/[^\p{L}\p{N}.-]+/gu, '_').replace(/^[_.]+|_+$/g, '').slice(0, 80) || 'Anhang';
  const ordner = join(eigenOrdner(), 'notizen', 'anhaenge', kurs); mkdirSync(ordner, { recursive: true });
  const gleich = (f) => { try { return readFileSync(join(ordner, f)).equals(daten); } catch { return false; } };
  let datei = stamm + ext;
  for (let i = 2; existsSync(join(ordner, datei)) && !gleich(datei); i++) datei = `${stamm}-${i}${ext}`;   // dieselbe Datei nochmal: kein Duplikat
  if (!existsSync(join(ordner, datei))) { const tmp = join(ordner, `.${datei}.neu`); writeFileSync(tmp, daten); renameSync(tmp, join(ordner, datei)); }
  json(res, { ok: true, pfad: `anhaenge/${kurs}/${datei}`, titel: stamm.replace(/_/g, ' ') });
}
async function skriptMerken(req, res) {
  const o = await jsonVon(req, 4000), kurs = kursId(o.kurs), fach = String(o.fach ?? '').replace(/[^\w-]/g, ''), p = aufloesen(o.pfad);
  if (!kurs || !fach || !kursOrt(kurs)) return json(res, { fehler: 'Kurs oder Fach unbekannt' }, 404);
  if (!p || !/\.pdf$/i.test(p)) return json(res, { fehler: 'Dieses PDF gibt es nicht' }, 404);
  const alle = skripteZumSchreiben(kurs), seiten = await seitenZahl(p), versatz = await versatzFinden(p, seiten);
  alle[fach] = { pfad: o.pfad, versatz }; schreiben(skripteDatei(kurs), alle);
  json(res, { ok: true, skript: { pfad: o.pfad, titel: titelVon(p), versatz, seiten } });
}

// vonHier: Anfrage von der eigenen Seite (Server prüft Herkunft); Anhänge kommen als Datei, nicht als JSON
export async function lernenApi(req, res, url, vonHier) {
  const was = url.pathname.split('/')[4] ?? '', post = req.method === 'POST';
  if (post && !vonHier(req)) return json(res, { fehler: 'nur aus der Engine' }, 403);
  try {
    if (!was) return json(res, education());
    if (was === 'notiz' && post) { const o = await jsonVon(req, 6e4), r = notizSchreiben(o.kurs, o.datum, o.fach, o.text); return r.ok ? json(res, r) : json(res, { fehler: r.fehler }, r.code ?? 400); }
    if (was === 'notiz') { const q = url.searchParams, n = notizenVon(q.get('kurs') ?? '')[`${q.get('datum')}|${q.get('fach')}`]; return json(res, { text: n?.text ?? '', geaendert: n?.geaendert ?? null }); }   // das offene Blatt fragt nach Änderungen des Agenten
    if (was === 'import' && post) return await kursImportieren(req, res);
    if (was === 'entfernen' && post) return await kursEntfernen(req, res);
    if (was === 'anhang' && post) return await anhangSpeichern(req, res, url);
    if (was === 'skript' && post) return await skriptMerken(req, res);
    if (was === 'skript') {
      const kurs = url.searchParams.get('kurs'), fach = String(url.searchParams.get('fach') ?? ''), s = skripteVon(kurs)[fach], p = s && aufloesen(s.pfad);
      return json(res, { skript: p ? { pfad: s.pfad, titel: titelVon(p), versatz: s.versatz ?? 0, seiten: await seitenZahl(p) } : null, auswahl: auswahl(kurs) });
    }
    if (!['anhang', 'pdfseite', 'pdfinfo'].includes(was)) return json(res, { fehler: 'unbekannt' }, 404);
    const p = aufloesen(url.searchParams.get('pfad')); if (!p) return json(res, { fehler: 'Datei unbekannt' }, 404);
    if (was === 'anhang') { const s = statSync(p); res.writeHead(200, { 'Content-Type': ART[extname(p).toLowerCase()], 'Content-Length': s.size, 'Cache-Control': 'no-cache' }); return pipeline(createReadStream(p), res, () => {}); }
    if (!/\.pdf$/i.test(p)) return json(res, { fehler: 'kein PDF' }, 400);
    if (was === 'pdfseite') return await seiteBild(req, res, p, url.searchParams.get('seite'), url.searchParams.get('breite'));
    return json(res, { seiten: await seitenZahl(p), titel: titelVon(p) });
  } catch (e) { if (!res.headersSent) json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
}
export { ZUORDNUNG };

// ── Befehl für den Agenten: Notiz eines Kurstags zeigen, ergänzen oder ersetzen (das offene Blatt übernimmt die Änderung nach spätestens 2 s) ──
if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) {
  const { ende } = await import('./beenden.mjs');
  const [art, befehl, kurs, datum, fach, quelle] = process.argv.slice(2);
  const alt = notizenVon(kurs)[`${datum}|${fach}`]?.text ?? '';
  if (art === 'notiz' && befehl === 'zeigen' && kurs && datum && fach) { console.log(alt || '(noch keine Notiz)'); ende(0); }
  else if (art === 'notiz' && (befehl === 'anhaengen' || befehl === 'ersetzen') && kurs && datum && fach && quelle) {
    let neu = quelle === '-' ? '' : quelle;
    if (quelle === '-') { process.stdin.setEncoding('utf8'); for await (const d of process.stdin) neu += d; }   // F-132: Umlaute an Blockgrenzen
    neu = neu.replace(/\r\n?/g, '\n').trim();
    if (!neu) { console.error('✗ Kein Text bekommen'); ende(1); }
    else {
      const r = notizSchreiben(kurs, datum, fach, befehl === 'anhaengen' && alt.trim() ? `${alt.trimEnd()}\n\n${neu}` : neu);
      if (!r.ok) { console.error(`✗ ${r.fehler}`); ende(1); } else { console.log(`✓ Notiz ${r.schluessel} ${befehl === 'anhaengen' ? 'ergänzt' : 'ersetzt'} (${r.notiz?.text.length ?? 0} Zeichen). Im offenen Blatt erscheint sie gleich.`); ende(0); }
    }
  } else { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((z) => z.startsWith('//')).join('\n')); ende(0); }
}

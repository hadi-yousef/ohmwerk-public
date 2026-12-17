// importieren können“). Gemeinsam für die App (POST /api/app/education/import) und `npm run lernpfad -- kurs-import`.
// Erkennt von selbst:
//   wifi      WIFI-Export (Datum;StartZeit;EndZeit;VA-Nr;Kurstitel;Gegenstand;Trainer*in;Raum;…), Windows-1252
//   tabelle   jede Tabelle (CSV mit ; , oder Tab) mit Spalten wie Datum, Von/Beginn, Bis/Ende (oder Zeit 16:00–18:00), Fach/Gegenstand/Thema, Trainer, Raum
//   kalender  iCalendar (.ics) aus Outlook, Google, Schulportalen; wöchentliche Wiederholungen (RRULE) und Ausnahmen (EXDATE)
//   lernplan  Tabelle mit Fach und Thema ohne Datum, oder Text: Fach als Überschrift („# Fach“ oder „Fach:“), darunter Themen („- Thema“, „1. Thema“)
//   engine    Kursdatei einer anderen Engine (JSON, wie education/kurse/<id>.json)
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { liesStreng } from './json-streng.mjs';   // F-134 (nur in der Vorlage, der Abgleich nimmt die Zeile heraus)

// Teilgebiete zu einem Fach zusammenfassen (landet in der Kursdatei und ist dort änderbar); null = organisatorisch, kein Fach
export const ZUORDNUNG = [
  // ['^Messtechnik (Praxis|Theorie)$', 'messtechnik', 'Messtechnik'] (Teilgebiete zu einem Fach) oder ['^Einführung$', null, null] (kein Fach).
];
export const slug = (t) => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export function fachVon(gegenstand, zuordnung = ZUORDNUNG) {
  for (const [re, id, titel] of zuordnung) {
    const m = gegenstand.match(new RegExp(re, 'i'));
    if (m) return id ? { fach: id, titel, teil: (m[1] || 'Grundlagen').replace('praktitsche', 'praktische').replace(/^(praxis|theorie)$/i, (w) => w[0].toUpperCase() + w.slice(1)) } : null;
  }
  return { fach: slug(gegenstand), titel: gegenstand, teil: null };
}

// UTF-8, sonst Windows-1252 (alte Excel- und WIFI-Exporte)
export function textVon(buf) {
  if (typeof buf === 'string') return buf.replace(/^﻿/, '');
  const u = buf.toString('utf8');
  return (u.includes('�') ? buf.toString('latin1') : u).replace(/^﻿/, '');
}

// ── Tabellen ──
function csvZeilen(text) {
  const kopf = text.split(/\r?\n/).find((z) => z.trim()) ?? '';
  const trenner = [';', '\t', ','].map((t) => [t, kopf.split(t).length]).sort((a, b) => b[1] - a[1])[0][0];
  const zeilen = []; let z = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; continue; }
    if (c === '"') q = true; else if (c === trenner) { z.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; z.push(f); f = ''; if (z.some((x) => x.trim())) zeilen.push(z); z = []; } else f += c;
  }
  z.push(f); if (z.some((x) => x.trim())) zeilen.push(z);
  return zeilen.map((r) => r.map((x) => x.trim()));
}
const SPALTEN = {
  datum: /^(datum|date|tag|kurstag|termin)$/, von: /^(von|beginn|start|startzeit|anfang|ab|uhrzeit von|start time)$/, bis: /^(bis|ende|endzeit|end|end time|uhrzeit bis)$/,
  zeit: /^(zeit|uhrzeit|time|zeitraum)$/, gegenstand: /^(gegenstand|fach|thema|titel|lehrveranstaltung|modul|unterrichtsfach|subject|summary|lehrinhalt|inhalt)$/,
  trainer: /^(trainer\*?in(nen)?|trainer|lehrer\*?in|lehrer|dozent\*?in|dozent|vortragende[rn]?|referent\*?in|referent|lehrende)$/, raum: /^(raum|room|saal|klasse)$/,
  ort: /^(ort|standort|location)$/, kurstitel: /^(kurstitel|kurs|lehrgang|kursname|course)$/, thema: /^(thema|themen|lernziel|topic)$/, fach: /^(fach|gegenstand|modul|subject)$/,
};
const norm = (s) => s.toLowerCase().replace(/[„“"]/g, '').replace(/\s+/g, ' ').trim();
function spaltenVon(kopf) { const o = {}; kopf.forEach((h, i) => { for (const [k, re] of Object.entries(SPALTEN)) if (o[k] === undefined && re.test(norm(h))) o[k] = i; }); return o; }
export function datumVon(s) {
  s = String(s ?? '').trim().replace(/^[A-Za-zÄÖÜäöü]{2,10}\.?,?\s+/, '');   // „Fr., 18.09.2026“ → „18.09.2026“
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})/); if (m) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}
const zeitVon = (s) => { const m = String(s ?? '').match(/(\d{1,2})[:.](\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const nichts = (s) => (!s || s === '-' ? null : s.replace(/\s+/g, ' ').trim());

function termineAusTabelle(zeilen, sp, zuordnung) {
  const fehler = [];
  const termine = zeilen.slice(1).map((z, i) => {
    const datum = datumVon(z[sp.datum]), g = (z[sp.gegenstand] ?? '').replace(/\s+/g, ' ').trim();
    if (!datum || !g) { fehler.push(i + 2); return null; }
    let von = zeitVon(z[sp.von]), bis = zeitVon(z[sp.bis]);
    if (sp.zeit !== undefined && (!von || !bis)) { const t = String(z[sp.zeit] ?? '').match(/(\d{1,2}[:.]\d{2})\s*(?:-|–|bis)\s*(\d{1,2}[:.]\d{2})/); if (t) { von = zeitVon(t[1]); bis = zeitVon(t[2]); } }
    const f = fachVon(g, zuordnung);
    return { datum, von, bis, gegenstand: g, fach: f?.fach ?? null, teil: f?.teil ?? null, trainer: nichts(z[sp.trainer]), raum: nichts(z[sp.raum]) ?? '' };
  }).filter(Boolean);
  return { termine, fehler };
}

// ── Kalender (iCalendar) ──
function icsZeit(wert, params = '') {
  const m = wert.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/); if (!m) return null;
  if (!m[4] || /VALUE=DATE(?!-)/.test(params)) return { datum: `${m[1]}-${m[2]}-${m[3]}`, zeit: '' };
  if (m[7]) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])); const p = (n) => String(n).padStart(2, '0'); return { datum: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, zeit: `${p(d.getHours())}:${p(d.getMinutes())}` }; }
  return { datum: `${m[1]}-${m[2]}-${m[3]}`, zeit: `${m[4]}:${m[5]}` };   // Ortszeit (TZID) bleibt, wie sie da steht
}
const TAGE = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const plusTage = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function wiederholen(start, rrule, ausnahmen) {
  const r = Object.fromEntries(rrule.split(';').map((x) => x.split('=')));
  const freq = r.FREQ, intervall = +(r.INTERVAL ?? 1), anzahl = r.COUNT ? +r.COUNT : 400, bis = r.UNTIL ? icsZeit(r.UNTIL).datum : '9999';
  if (!['DAILY', 'WEEKLY'].includes(freq)) return [start];
  const tage = freq === 'WEEKLY' && r.BYDAY ? r.BYDAY.split(',').map((t) => TAGE.indexOf(t.slice(-2))) : null;
  const out = []; const wochentag = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
  const montag = plusTage(start, -((wochentag(start) + 6) % 7));
  for (let schritt = 0; out.length < anzahl && schritt < 800; schritt++) {
    const kandidaten = freq === 'DAILY' ? [plusTage(start, schritt * intervall)]
      : (tage ?? [wochentag(start)]).map((t) => plusTage(montag, schritt * 7 * intervall + ((t + 6) % 7))).sort();
    for (const d of kandidaten) { if (d < start || out.length >= anzahl) continue; if (d > bis) return out.filter((x) => !ausnahmen.has(x)); out.push(d); }
  }
  return out.filter((x) => !ausnahmen.has(x));
}
function kalenderLesen(text, zuordnung) {
  const zeilen = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const ev = []; let e = null, name = '';
  for (const z of zeilen) {
    if (z === 'BEGIN:VEVENT') { e = { ex: new Set() }; continue; }
    if (z === 'END:VEVENT') { if (e) ev.push(e); e = null; continue; }
    const i = z.indexOf(':'); if (i < 0) continue;
    const [schl, ...params] = z.slice(0, i).split(';'), wert = z.slice(i + 1).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
    if (!e) { if (schl === 'X-WR-CALNAME') name = wert; continue; }
    if (schl === 'DTSTART') e.start = icsZeit(wert, params.join(';'));
    else if (schl === 'DTEND') e.ende = icsZeit(wert, params.join(';'));
    else if (schl === 'SUMMARY') e.titel = wert.trim();
    else if (schl === 'LOCATION') e.ort = wert.trim();
    else if (schl === 'RRULE') e.rrule = wert;
    else if (schl === 'EXDATE') for (const w of wert.split(',')) { const d = icsZeit(w, params.join(';')); if (d) e.ex.add(d.datum); }
    else if (schl === 'STATUS' && /CANCELLED/i.test(wert)) e.abgesagt = true;
  }
  const termine = [];
  for (const x of ev) {
    if (!x.start || !x.titel || x.abgesagt) continue;
    const f = fachVon(x.titel, zuordnung);
    for (const datum of x.rrule ? wiederholen(x.start.datum, x.rrule, x.ex) : [x.start.datum])
      termine.push({ datum, von: x.start.zeit, bis: x.ende?.zeit ?? '', gegenstand: x.titel, fach: f?.fach ?? null, teil: f?.teil ?? null, trainer: null, raum: x.ort ?? '' });
  }
  return { name, termine };
}

// ── Lernplan: Fächer mit Themen ──
function lernplanAusText(text) {
  const faecher = []; let f = null;
  for (const roh of text.split(/\r?\n/)) {
    const z = roh.trim(); if (!z) continue;
    const kopf = z.match(/^#{1,4}\s+(.+)$/) ?? z.match(/^([^-*•\d].{0,80}):$/);
    const punkt = z.match(/^(?:[-*•]|\d{1,3}[.)])\s+(.+)$/);
    if (kopf) { f = { titel: kopf[1].trim(), themen: [] }; faecher.push(f); }
    else if (punkt) { if (!f) { f = { titel: 'Allgemein', themen: [] }; faecher.push(f); } f.themen.push(punkt[1].trim()); }
  }
  return faecher.filter((x) => x.themen.length);
}

const sortiert = (t) => t.sort((a, b) => (a.datum + a.von).localeCompare(b.datum + b.von));
function faecherVon(termine, zuordnung, kurz) {
  const faecher = [];
  for (const t of termine) if (t.fach && !faecher.some((f) => f.id === t.fach)) faecher.push({ id: t.fach, titel: fachVon(t.gegenstand, zuordnung).titel, lernpfad: `${kurz}-${t.fach}` });
  return faecher;
}

// Datei lesen und erkennen. dateiname nur für Art und Vorschlag des Titels. Wirft mit einem Satz für die Oberfläche, wenn nichts passt.
export function erkennen(buf, dateiname = '', { kurz = null } = {}) {
  const text = textVon(buf), name = String(dateiname).replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!text.trim()) throw new Error('Die Datei ist leer.');
  if (text.length > 3e6) throw new Error('Die Datei ist zu groß (höchstens 3 MB).');
  const z = ZUORDNUNG;
  if (/^\s*\{/.test(text)) {
    let k; try { k = JSON.parse(text); } catch { throw new Error('Die JSON-Datei ist nicht lesbar.'); }
    if (!Array.isArray(k.termine) || !Array.isArray(k.faecher)) throw new Error('Diese JSON-Datei ist keine Kursdatei der Engine.');
    return { art: 'kurs', format: 'engine', kurs: { titel: k.titel ?? name, ort: k.ort ?? '', zuordnung: k.zuordnung ?? z, faecher: k.faecher.map(({ id, titel }) => ({ id, titel })), termine: sortiert(k.termine.map(({ datum, von, bis, gegenstand, fach, teil, raum }) => ({ datum, von, bis, gegenstand, fach, teil, trainer: null, raum: raum ?? '' }))) }, hinweise: [] };
  }
  if (/BEGIN:VCALENDAR/.test(text)) {
    const { name: kal, termine } = kalenderLesen(text, z);
    if (!termine.length) throw new Error('Im Kalender stehen keine Termine.');
    return { art: 'kurs', format: 'kalender', kurs: { titel: kal || name || 'Kurs', ort: '', zuordnung: z, termine: sortiert(termine) }, hinweise: [] };
  }
  const zeilen = csvZeilen(text);
  const kopf = zeilen[0] ?? [], sp = spaltenVon(kopf);
  if (zeilen.length > 1 && kopf.includes('StartZeit') && kopf.includes('Kurstitel') && kopf.includes('Gegenstand')) {   // WIFI
    const s = (r, n) => (r[kopf.indexOf(n)] ?? '').trim();
    const termine = zeilen.slice(1).map((r) => { const g = s(r, 'Gegenstand'), f = fachVon(g, z); const [d, mo, j] = s(r, 'Datum').split('.');
      return { datum: `${j}-${mo}-${d}`, von: s(r, 'StartZeit').slice(0, 5), bis: s(r, 'EndZeit').slice(0, 5), gegenstand: g, fach: f?.fach ?? null, teil: f?.teil ?? null, trainer: s(r, 'Trainer*in') === '-' ? null : s(r, 'Trainer*in'), raum: s(r, 'Raum') }; });
    const r0 = zeilen[1];
    return { art: 'kurs', format: 'wifi', kurs: { titel: s(r0, 'Kurstitel').replace(/\s+/g, ' '), ort: s(r0, 'Ort'), va: s(r0, 'VA-Nr'), zuordnung: z, termine: sortiert(termine) }, hinweise: [] };
  }
  if (zeilen.length > 1 && sp.datum !== undefined && sp.gegenstand !== undefined) {
    const { termine, fehler } = termineAusTabelle(zeilen, sp, z);
    if (!termine.length) throw new Error('In der Tabelle steht kein Termin mit Datum und Fach.');
    const titel = sp.kurstitel !== undefined ? zeilen[1][sp.kurstitel] : name, ort = sp.ort !== undefined ? zeilen[1][sp.ort] : '';
    return { art: 'kurs', format: 'tabelle', kurs: { titel: (titel || 'Kurs').replace(/\s+/g, ' '), ort: ort ?? '', zuordnung: z, termine: sortiert(termine) },
      hinweise: fehler.length ? [`${fehler.length === 1 ? 'Eine Zeile' : fehler.length + ' Zeilen'} ohne Datum oder Fach übersprungen (Zeile ${fehler.slice(0, 5).join(', ')}${fehler.length > 5 ? ' …' : ''}).`] : [] };
  }
  if (zeilen.length > 1 && sp.fach !== undefined && sp.thema !== undefined && sp.fach !== sp.thema) {
    const faecher = [];
    for (const r of zeilen.slice(1)) { const f = (r[sp.fach] ?? '').trim(), t = (r[sp.thema] ?? '').trim(); if (!f || !t) continue; let x = faecher.find((y) => y.titel === f); if (!x) faecher.push(x = { titel: f, themen: [] }); x.themen.push(t); }
    if (faecher.length) return { art: 'lernplan', format: 'tabelle', lernplan: { titel: name || 'Lernplan', faecher }, hinweise: [] };
  }
  const faecher = lernplanAusText(text);
  if (faecher.length) return { art: 'lernplan', format: 'liste', lernplan: { titel: name || 'Lernplan', faecher }, hinweise: [] };
  throw new Error('Das Format kenne ich nicht. Erkannt werden: Stundenplan als Tabelle (Datum, Von, Bis, Fach), Kalender (.ics), WIFI-Export und Lernpläne (Fach mit Themen).');
}

// Kurze Zusammenfassung für die Vorschau in der App
export function vorschau(r) {
  if (r.art === 'kurs') {
    const k = r.kurs, T = k.termine, F = new Set(T.map((t) => t.fach).filter(Boolean));
    return { art: 'kurs', format: r.format, titel: k.titel, ort: k.ort ?? '', termine: T.length, von: T[0]?.datum ?? null, bis: T.at(-1)?.datum ?? null, faecher: [...F].map((id) => ({ id, titel: fachVon(T.find((t) => t.fach === id).gegenstand, k.zuordnung).titel, termine: T.filter((t) => t.fach === id).length })), beispiele: T.slice(0, 4), hinweise: r.hinweise };
  }
  const L = r.lernplan;
  return { art: 'lernplan', format: r.format, titel: L.titel, faecher: L.faecher.map((f) => ({ titel: f.titel, themen: f.themen.length, beispiele: f.themen.slice(0, 3) })), themen: L.faecher.reduce((a, f) => a + f.themen.length, 0), hinweise: r.hinweise };
}

// ── Speichern ──
const schreiben = (datei, o) => { const tmp = datei + '.neu'; writeFileSync(tmp, JSON.stringify(o, null, 1) + '\n'); renameSync(tmp, datei); };
const freieId = (ordner, wunsch) => { let id = slug(wunsch) || 'kurs', n = 2; const basis = id; while (existsSync(join(ordner, `${id}.json`))) id = `${basis}-${n++}`; return id; };

// Kurs anlegen (id fest = ersetzen, so wie `npm run lernpfad -- kurs-import --id`; sonst eine freie id aus dem Titel). Je Fach ein leerer Lernpfad.
export function kursSpeichern(edu, r, { id = null, kurz = null, quelle = null, heute = new Date().toISOString().slice(0, 10), bibliothek = '' } = {}) {
  const KURSE = join(edu, 'kurse'), PFADE = join(edu, 'lernpfade');
  mkdirSync(KURSE, { recursive: true }); mkdirSync(PFADE, { recursive: true });
  id ??= freieId(KURSE, r.kurs.titel); kurz ??= id;
  const k = r.kurs, faecher = faecherVon(k.termine, k.zuordnung, kurz);
  const kurs = { id, titel: k.titel, ort: k.ort ?? '', ...(k.va ? { va: k.va } : {}), quelle: quelle ?? `Import (${r.format})`, importiert: heute, zuordnung: k.zuordnung, faecher, termine: k.termine };
  // Erneuter Import mit fester id: Felder, die von Hand dazugekommen sind (etwa bereich, bereichTitel), bleiben erhalten
  for (const [f, w] of Object.entries(liesStreng(join(KURSE, `${id}.json`), {}, { name: `kurse/${id}.json` }))) if (!(f in kurs)) kurs[f] = w;   // F-134: fehlt = neu, kaputt = Fehler 409, nichts überschrieben
  schreiben(join(KURSE, `${id}.json`), kurs);
  let neu = 0;
  for (const f of faecher) if (!existsSync(join(PFADE, `${f.lernpfad}.json`))) { schreiben(join(PFADE, `${f.lernpfad}.json`), { id: f.lernpfad, titel: f.titel, kurs: id, fach: f.id, bibliothek, format: {}, verboteneWoerter: [], schritte: [] }); neu++; }
  return { kurs, neu };
}

// Lernplan anlegen: an einen Kurs hängen (Fach nach Name) oder als eigener Kurs ohne Kurstage. Themen kommen als Schritte (Status „idee“) dazu;
// was es im Fach schon gibt (gleicher Titel), bleibt einmal.
export function lernplanSpeichern(edu, r, { kurs: kursId = null, heute = new Date().toISOString().slice(0, 10) } = {}) {
  const KURSE = join(edu, 'kurse'), PFADE = join(edu, 'lernpfade');
  mkdirSync(KURSE, { recursive: true }); mkdirSync(PFADE, { recursive: true });
  const L = r.lernplan;
  let kurs = kursId ? liesStreng(join(KURSE, `${kursId}.json`), null, { name: `kurse/${kursId}.json` }) : null;
  if (kurs && (!Array.isArray(kurs.faecher) || !kurs.faecher.every(f => f && typeof f.titel === 'string' && typeof f.lernpfad === 'string'))) {
    throw Object.assign(new Error(`kurse/${kursId}.json ist beschädigt (Fächer ungültig). Nichts geschrieben.`), { code: 409 });
  }
  if (!kurs) { const id = freieId(KURSE, L.titel); kurs = { id, titel: L.titel, ort: '', quelle: `Import (${r.format})`, importiert: heute, zuordnung: [], faecher: [], termine: [] }; }
  const pfade = new Map();
  let themen = 0;
  for (const lf of L.faecher) {
    let f = kurs.faecher.find((x) => x.id === slug(lf.titel) || slug(x.titel) === slug(lf.titel));
    if (!f) { f = { id: slug(lf.titel) || `fach-${kurs.faecher.length + 1}`, titel: lf.titel, lernpfad: `${kurs.id}-${slug(lf.titel) || kurs.faecher.length + 1}` }; kurs.faecher.push(f); }
    const datei = join(PFADE, `${f.lernpfad}.json`);
    const p = pfade.get(datei) ?? liesStreng(datei, null, { name: `lernpfade/${f.lernpfad}.json` }) ?? { id: f.lernpfad, titel: f.titel, kurs: kurs.id, fach: f.id, bibliothek: '', format: {}, verboteneWoerter: [], schritte: [] };
    if (!Array.isArray(p.schritte) || !p.schritte.every(s => s && typeof s.titel === 'string')) {
      throw Object.assign(new Error(`lernpfade/${f.lernpfad}.json ist beschädigt (Schritte ungültig). Nichts geschrieben.`), { code: 409 });
    }
    const kuerzel = (slug(f.titel).split('-').map((w) => w[0]).join('').toUpperCase() || 'T').slice(0, 3);
    for (const t of lf.themen) {
      if (p.schritte.some((s) => s.titel.toLowerCase() === t.toLowerCase())) continue;
      p.schritte.push({ nr: `${kuerzel}-${String(p.schritte.length + 1).padStart(2, '0')}`, titel: t, ziel: null, nach: [], status: 'idee', quellen: [] }); themen++;
    }
    pfade.set(datei, p);
  }
  for (const [datei, pfad] of pfade) schreiben(datei, pfad);
  schreiben(join(KURSE, `${kurs.id}.json`), kurs);
  return { kurs, themen };
}

// Alle Kurse eines education-Ordners (für Tests und Werkzeuge)
export const kurseIn = (edu) => { const d = join(edu, 'kurse'); return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(d, f), 'utf8'))) : []; };

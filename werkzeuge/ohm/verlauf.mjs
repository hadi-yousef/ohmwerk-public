// Verlauf eines Aufbaus: jede gespeicherte Änderung als umkehrbarer Unterschied.
// Wozu: (1) kurze, versionierte Antworten für Agenten statt des ganzen Aufbaus (vorher etwa 117 000 Zeichen je Werkzeug, gemessen am „LED-Feld 9 V“),
// (2) gemeinsames Rückgängig und Wiederholen für Mensch und Agent am selben Aufbau, (3) Konfliktprüfung je Teil statt je Datei.
// Regel aus der Recherche (docs/BEDIENUNG.md): Rückgängig nimmt nur die eigenen Schritte zurück (Mensch: Cmd-Z im Fenster, Agent: eigenes Werkzeug).
// Ein Schritt lässt sich nur zurücknehmen, wenn alles, was er berührt hat, seitdem unverändert ist; sonst meldet der Server den Konflikt und ändert nichts.
//
// Datei: <Ordner des Aufbaus>/verlauf.json  { nr, eintraege: [{ nr, zeit, wer, anlass, vor, nach, diff, zurueck?, art? }] }
//   vor/nach: Prüfsummen (basis) davor und danach. diff: { felder: { name: [alt, neu] }, listen: { bauteile: [{ id, i, vor, nach }] } }
//   art 'zurueck' / 'wieder': Rücknahme oder Wiederholung von Schritt ziel. Höchstens MAX Einträge, die ältesten fallen weg.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const LISTEN = ['traeger', 'bauteile', 'leitungen', 'messungen', 'masse'];
const OHNE = new Set(['geaendert', 'zuletzt', 'ohmwerk', 'id', 'basis', 'beispiel', 'erstellt']);
const MAX = 300;
const tief = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
export const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Unterschied zweier Stände (ohne Zeitstempel). Listen werden über die Kennung id verglichen.
export function unterschied(alt = {}, neu = {}) {
  const felder = {}, listen = {};
  for (const k of new Set([...Object.keys(alt ?? {}), ...Object.keys(neu ?? {})])) {
    if (OHNE.has(k) || LISTEN.includes(k)) continue;
    if (!gleich(alt?.[k], neu?.[k])) felder[k] = [tief(alt?.[k]) ?? null, tief(neu?.[k]) ?? null];
  }
  for (const L of LISTEN) {
    const A = alt?.[L] ?? [], N = neu?.[L] ?? [], am = new Map(A.map((x, i) => [x?.id, [x, i]])), nm = new Map(N.map((x, i) => [x?.id, [x, i]])), z = [];
    for (const [id, [x, i]] of am) { const n = nm.get(id); if (!n) z.push({ id, i, vor: tief(x), nach: null }); else if (!gleich(x, n[0])) z.push({ id, i: n[1], vor: tief(x), nach: tief(n[0]) }); }
    for (const [id, [x, i]] of nm) if (!am.has(id)) z.push({ id, i, vor: null, nach: tief(x) });
    if (z.length) listen[L] = z;
  }
  return { felder, listen };
}
export const leer = (d) => !Object.keys(d?.felder ?? {}).length && !Object.keys(d?.listen ?? {}).length;

// Was ein Unterschied berührt: „bauteile:R5“, „feld:titel“
export function beruehrt(d) {
  const s = new Set();
  for (const k of Object.keys(d?.felder ?? {})) s.add(`feld:${k}`);
  for (const [L, z] of Object.entries(d?.listen ?? {})) for (const x of z) s.add(`${L}:${x.id}`);
  return s;
}
// Kurzform für Antworten: je Liste die Kennungen, die dazukamen, sich änderten oder wegfielen; Felder nur mit Namen
export function kurzform(d, max = 120) {
  const o = {};
  for (const [L, z] of Object.entries(d?.listen ?? {})) {
    const t = { dazu: z.filter((x) => !x.vor).map((x) => x.id), geaendert: z.filter((x) => x.vor && x.nach).map((x) => x.id), weg: z.filter((x) => !x.nach).map((x) => x.id) };
    for (const k of Object.keys(t)) { if (!t[k].length) delete t[k]; else if (t[k].length > max) t[k] = [...t[k].slice(0, max), `… und ${t[k].length - max} weitere`]; }
    o[L] = t;
  }
  const f = Object.keys(d?.felder ?? {}); if (f.length) o.felder = f;
  return o;
}

// Unterschied auf einen Stand anwenden: richtung 'vor' (wieder) oder 'zurueck'. Prüft vorher, ob jeder berührte Teil im erwarteten Zustand ist.
// Gibt { aufbau, konflikte: [„bauteile:R5“ …] } zurück; mit Konflikten bleibt der Stand unverändert.
export function anwenden(a, d, richtung = 'zurueck') {
  const von = richtung === 'zurueck' ? 'nach' : 'vor', zu = richtung === 'zurueck' ? 'vor' : 'nach', konflikte = [], x = tief(a);
  for (const [k, w] of Object.entries(d?.felder ?? {})) { const [alt, neu] = w, ist = richtung === 'zurueck' ? neu : alt; if (!gleich(x[k], ist)) konflikte.push(`feld:${k}`); }
  for (const [L, z] of Object.entries(d?.listen ?? {})) {
    const liste = x[L] ?? [];
    for (const e of z) { const jetzt = liste.find((y) => y?.id === e.id) ?? null; if (!gleich(jetzt, e[von])) konflikte.push(`${L}:${e.id}`); }
  }
  if (konflikte.length) return { aufbau: a, konflikte };
  for (const [k, [alt, neu]] of Object.entries(d?.felder ?? {})) { const w = richtung === 'zurueck' ? alt : neu; if (w === null || w === undefined) delete x[k]; else x[k] = tief(w); }
  for (const [L, z] of Object.entries(d?.listen ?? {})) {
    let liste = [...(x[L] ?? [])];
    for (const e of z) { if (e[von]) liste = liste.filter((y) => y?.id !== e.id); }
    for (const e of [...z].filter((e) => e[zu]).sort((p, q) => p.i - q.i)) liste.splice(Math.min(e.i, liste.length), 0, tief(e[zu]));
    x[L] = liste;
  }
  return { aufbau: x, konflikte: [] };
}

// ── Datei ──
const pfad = (ordner) => join(ordner, 'verlauf.json');
export function lesen(ordner) {
  try { const v = JSON.parse(readFileSync(pfad(ordner), 'utf8')); if (v && Array.isArray(v.eintraege)) return v; } catch { /* neu */ }
  return { nr: 0, eintraege: [] };
}
function schreiben(ordner, v) {
  if (v.eintraege.length > MAX) v.eintraege = v.eintraege.slice(-MAX);
  const t = `${pfad(ordner)}.neu-${process.pid}`; writeFileSync(t, JSON.stringify(v) + '\n'); renameSync(t, pfad(ordner));
}
// Einen gespeicherten Schritt eintragen. Ein neuer eigener Schritt macht die eigenen zurückgenommenen Schritte unwiederholbar (wie im Editor).
export function eintragen(ordner, { wer = 'befehl', anlass = '', vor, nach, diff, art = 'schritt', ziel = null }) {
  if (leer(diff) && art === 'schritt') return null;
  const v = lesen(ordner), nr = (v.nr ?? 0) + 1;
  if (art === 'schritt') for (const e of v.eintraege) if (e.wer === wer && e.zurueck && !e.verworfen) e.verworfen = true;
  const e = { nr, zeit: new Date().toISOString(), wer, anlass: String(anlass).slice(0, 200), vor, nach, diff, ...(art !== 'schritt' ? { art, ziel } : {}) };
  v.nr = nr; v.eintraege.push(e); schreiben(ordner, v);
  return e;
}
export function markieren(ordner, nr, felder) { const v = lesen(ordner), e = v.eintraege.find((x) => x.nr === nr); if (e) { Object.assign(e, felder); schreiben(ordner, v); } }
export const vorhanden = (ordner) => existsSync(pfad(ordner));

// Welcher Schritt wäre rückgängig zu machen (neuester eigener, nicht zurückgenommen) bzw. zu wiederholen (zuletzt zurückgenommener, nicht verworfen)
export function kandidat(v, { wer = null, richtung = 'zurueck' } = {}) {
  const eigen = (e) => (!e.art || e.art === 'schritt') && (wer === null || e.wer === wer);
  if (richtung === 'zurueck') return [...v.eintraege].reverse().find((e) => eigen(e) && !e.zurueck) ?? null;
  return [...v.eintraege].filter((e) => eigen(e) && e.zurueck && !e.verworfen).sort((p, q) => q.zurueck - p.zurueck)[0] ?? null;
}
// Schritte seit einer Prüfsumme (für Lesen mit seit und für Konfliktprüfung je Teil). null, wenn die Kette dort nicht hinreicht.
export function seit(v, basis, bis) {
  if (basis === bis) return [];
  const i = v.eintraege.findIndex((e) => e.vor === basis); if (i < 0) return null;
  const kette = []; let b = basis;
  for (const e of v.eintraege.slice(i)) { if (e.vor !== b) continue; kette.push(e); b = e.nach; if (b === bis) return kette; }
  return null;
}

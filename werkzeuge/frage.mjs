// unbedingt als baustein machen“). Übernommen in die Vorlage am 16.11.2026; geändert nur Namen und Orte der Vorlage.
// Ohne Ablaufzeit. Eine Datei je Frage: ausgabe/fragen/<id>.json, Bilder kopiert nach ausgabe/fragen/<id>/ (gehen nicht verloren, auch wenn das Original verschwindet).
//   node werkzeuge/frage.mjs neu "<Titel>" --frage "<Text>" [--wahl A="Eigene Seite" --wahl B="Blatt" | --janein] [--empfehlung A]
//        [--bild <pfad>[::<Wahl>[::<Beschriftung>]] …] [--wunsch 752] [--chat <Gespräch der Engine>|auto] [--von "<anderer Chat>"]
//   node werkzeuge/frage.mjs liste [--alle]          offene Fragen (mit --alle auch beantwortete und zurückgezogene)
//   node werkzeuge/frage.mjs stand <id>              eine Frage ganz, mit Antwort und Weitergabe
//   node werkzeuge/frage.mjs zurueckziehen <id> [--grund "…"]   Frage erledigt oder überholt: verschwindet von den Karten
// Die Antwort in der App geht als Nachricht an den Chat der Engine (--chat) und als Notiz an den Wunsch (--wunsch): werkzeuge/fragen-haken.mjs.
// ENGINE_FRAGEN_ORDNER verlegt die Ablage (Prüfungen, Probe-Server). --chat auto nimmt ENGINE_GESPRAECH (der Agent-Chat gibt jedem Motor seine
// Gesprächskennung mit, werkzeuge/agent.mjs), sonst den einen Chat der Engine, der gerade arbeitet (ENGINE_AGENT_ORDNER, sonst ausgabe/agent).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer
import { alsBefehl } from './als-befehl.mjs';
import { heimatPruefen } from './heimat.mjs';
const BASE = join(fileURLToPath(new URL('.', import.meta.url)), '..');
if (alsBefehl(import.meta.url)) heimatPruefen(BASE);   // F-182: Datenordner und Ordner einer anderen Engine (aus deren Chat geerbt) gelten hier nicht
const DATEN = process.env.ENGINE_DATEN ? resolve(process.env.ENGINE_DATEN) : BASE;   // Datenordner (ENGINE_DATEN, werkzeuge/stand.mjs)
// ENGINE_FRAGEN_ORDNER: Prüfungen und Probe-Server (nie die echten Fragen anfassen)
export const ordner = () => process.env.ENGINE_FRAGEN_ORDNER || join(DATEN, 'ausgabe', 'fragen');
export const idGueltig = (id) => /^[a-z0-9][a-z0-9-]{0,90}$/.test(id ?? '');
const BILDART = /\.(png|jpe?g|webp|gif)$/i;
const kurz = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const slug = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'frage';
// Eigener Chat in der Engine: --chat auto (oder ENGINE_GESPRAECH): der eine Chat der Engine, der gerade arbeitet (letzter Status denkt oder wartet, Eintrag der letzten 15 Minuten).
// Sind es mehrere oder keiner, sagt das Werkzeug es und verlangt die Kennung (Dateiname in ausgabe/agent/).
function eigenerChat() {
  if (process.env.ENGINE_GESPRAECH) return process.env.ENGINE_GESPRAECH;
  const ord = process.env.ENGINE_AGENT_ORDNER || join(DATEN, 'ausgabe', 'agent'), arbeiten = [];
  let n = []; try { n = readdirSync(ord).filter((x) => /^[0-9a-f-]{36}\.json$/.test(x)); } catch { /* kein Ordner */ }
  for (const x of n) { try { const g = JSON.parse(readFileSync(join(ord, x), 'utf8')), st = (g.verlauf ?? []).findLast((e) => e.typ === 'status')?.status; if ((st === 'denkt' || st === 'wartet') && Date.now() - (g.zeit ?? 0) < 15 * 60000) arbeiten.push(g.id); } catch { /* kaputte Datei */ } }
  if (arbeiten.length !== 1) throw new Error(`--chat auto: ${arbeiten.length ? `${arbeiten.length} Chats der Engine arbeiten gerade` : 'kein Chat der Engine arbeitet gerade'}. Nenne die Kennung deines Chats (ausgabe/agent/<Kennung>.json) mit --chat, oder lass --chat weg, wenn du nicht in der Engine arbeitest.`);
  return arbeiten[0];
}
const pfadDatei = (id) => join(ordner(), `${id}.json`);
function schreiben(f) {   // erst in eine Nebendatei, dann umbenennen: nie eine halbe Datei
  const p = pfadDatei(f.id); mkdirSync(ordner(), { recursive: true });
  writeFileSync(`${p}.neu`, JSON.stringify(f, null, 1)); renameSync(`${p}.neu`, p); return f;
}
export function lesen(id) {
  if (!idGueltig(id)) return null;
  try { return JSON.parse(readFileSync(pfadDatei(id), 'utf8')); } catch { return null; }
}
export function alle() {
  let n = []; try { n = readdirSync(ordner()).filter((x) => x.endsWith('.json')); } catch { return []; }
  const aus = [];
  for (const x of n) { const f = lesen(x.slice(0, -5)); if (f?.id) aus.push(f); }
  return aus.sort((a, b) => a.erstellt - b.erstellt || a.id.localeCompare(b.id));
}
const wahlListe = (w) => (Array.isArray(w) ? w : []).map((x) => (typeof x === 'string' ? { k: x, text: '' } : { k: String(x.k ?? '').trim(), text: String(x.text ?? '').trim() })).filter((x) => x.k);
export function anlegen({ titel, frage, wahl = [], janein = false, empfehlung = '', bilder = [], wunsch = null, chat = null, von = '' } = {}) {
  titel = kurz(titel, 120); frage = String(frage ?? '').trim() || titel;
  if (!titel) throw new Error('Ein Titel fehlt.');
  let w = wahlListe(wahl);
  if (janein && !w.length) w = [{ k: 'Ja', text: '' }, { k: 'Nein', text: '' }];
  const keys = new Set(w.map((x) => x.k)); if (keys.size !== w.length) throw new Error('Wahlmöglichkeiten doppelt.');
  empfehlung = String(empfehlung ?? '').trim(); if (empfehlung && !keys.has(empfehlung)) throw new Error(`Empfehlung „${empfehlung}“ steht nicht bei den Wahlmöglichkeiten.`);
  wunsch = wunsch == null || wunsch === '' ? null : Number(wunsch); if (wunsch != null && !(Number.isInteger(wunsch) && wunsch > 0)) throw new Error('Wunsch-Nummer ungültig.');
  chat = chat ? String(chat).trim() : null; if (chat === 'auto') chat = eigenerChat(); if (chat && !/^[0-9a-f-]{36}$/i.test(chat)) throw new Error('--chat ist die Kennung eines Gesprächs der Engine (36 Zeichen).');
  const tag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  let id = `${tag}-${slug(titel)}`, n = 1; while (existsSync(pfadDatei(id))) id = `${tag}-${slug(titel)}-${++n}`;
  const d = join(ordner(), id), bs = [];
  for (const [i, b] of bilder.entries()) {
    const [pfad, k = '', beschriftung = ''] = typeof b === 'string' ? b.split('::') : [b.pfad, b.wahl, b.titel];
    const quelle = resolve(String(pfad ?? '').replace(/^~(?=\/)/, process.env.HOME ?? '~')), ext = extname(quelle);
    if (!BILDART.test(ext)) throw new Error(`Kein Bild (png, jpg, webp, gif): ${pfad}`);
    if (!existsSync(quelle) || !statSync(quelle).isFile()) throw new Error(`Bild fehlt: ${pfad}`);
    if (k && !keys.has(k)) throw new Error(`Bild „${basename(quelle)}“ gehört zu „${k}“, das es nicht gibt.`);
    mkdirSync(d, { recursive: true }); const name = `bild-${i + 1}${ext.toLowerCase()}`;
    copyFileSync(quelle, join(d, name));
    bs.push({ datei: name, wahl: k, titel: kurz(beschriftung || basename(quelle, ext), 80) });
  }
  return schreiben({ id, titel, frage, wahl: w, empfehlung, bilder: bs, wunsch, herkunft: { chat, von: kurz(von, 120) }, erstellt: Date.now(), status: 'offen', antwort: null, weitergabe: null, zurueckgezogen: null });
}
export function beantworten(id, { text = '', wahl = '', quelle = 'app' } = {}) {
  const f = lesen(id); if (!f) throw new Error(`Frage „${id}“ gibt es nicht.`);
  if (f.status !== 'offen') throw new Error(`Die Frage ist schon ${f.status === 'beantwortet' ? 'beantwortet' : 'zurückgezogen'}.`);
  text = String(text ?? '').trim().slice(0, 4000); wahl = String(wahl ?? '').trim();
  if (wahl && !f.wahl.some((x) => x.k === wahl)) throw new Error(`„${wahl}“ steht nicht zur Wahl.`);
  if (!text && !wahl) throw new Error('Eine Antwort fehlt (Wahl oder Text).');
  f.status = 'beantwortet'; f.antwort = { text, wahl, zeit: Date.now(), quelle }; return schreiben(f);
}
export function weitergabeSetzen(id, w) { const f = lesen(id); if (!f) throw new Error(`Frage „${id}“ gibt es nicht.`); f.weitergabe = w; return schreiben(f); }
export function zurueckziehen(id, grund = '') {
  const f = lesen(id); if (!f) throw new Error(`Frage „${id}“ gibt es nicht.`);
  if (f.status !== 'offen') throw new Error(`Die Frage ist schon ${f.status === 'beantwortet' ? 'beantwortet' : 'zurückgezogen'}.`);
  f.status = 'zurueckgezogen'; f.zurueckgezogen = { zeit: Date.now(), grund: kurz(grund, 300) }; return schreiben(f);
}
export const bildPfad = (f, datei) => (f?.bilder?.some((b) => b.datei === datei) ? join(ordner(), f.id, datei) : null);
const wahlText = (f) => f.wahl.map((x) => (x.text ? `${x.k} = ${x.text}` : x.k)).join(' · ');

if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) {
  const { ende } = await import('./beenden.mjs'), a = process.argv.slice(2), befehl = a[0];
  const fehler = (m) => { console.error('✗ ' + m); ende(1); };
  const MIT_WERT = ['--frage', '--wahl', '--empfehlung', '--bild', '--wunsch', '--chat', '--von', '--grund'], FLAGGEN = ['--janein', '--alle'];
  const rest = []; const opt = {};
  for (let i = 1; i < a.length; i++) {
    const x = a[i];
    if (MIT_WERT.includes(x)) { if (a[i + 1] === undefined || a[i + 1].startsWith('--')) fehler(`Die Option ${x} braucht einen Wert.`); (opt[x] ??= []).push(a[++i]); }
    else if (FLAGGEN.includes(x)) opt[x] = [true];
    else if (x.startsWith('--')) fehler(`Unbekannte Option „${x}“.`);
    else rest.push(x);
  }
  const ein = (n) => opt[n]?.[0];
  const zeile = (f) => `${f.id}  [${f.status}]  ${f.titel}${f.wunsch ? `  (Wunsch Nr. ${f.wunsch})` : ''}${f.wahl.length ? `  — ${wahlText(f)}` : ''}`;
  try {
    if (befehl === 'neu') {
      if (!rest[0]) fehler('Aufruf: node werkzeuge/frage.mjs neu "<Titel>" --frage "<Text>" [--wahl A="Text" … | --janein] [--empfehlung A] [--bild pfad::A::Beschriftung …] [--wunsch Nr] [--chat <Gespräch>] [--von "<Chat>"]');
      const wahl = (opt['--wahl'] ?? []).flatMap((x) => (/^[^=]+=/.test(x) ? [{ k: x.split('=')[0].trim(), text: x.slice(x.indexOf('=') + 1) }] : x.split(',').map((k) => ({ k: k.trim(), text: '' }))));
      const f = anlegen({ titel: rest[0], frage: ein('--frage'), wahl, janein: !!opt['--janein'], empfehlung: ein('--empfehlung'), bilder: opt['--bild'] ?? [], wunsch: ein('--wunsch'), chat: ein('--chat'), von: ein('--von') });
      console.log(`✓ Frage ${f.id} steht auf den Wahlkarten (${f.bilder.length} Bilder${f.wunsch ? `, Wunsch Nr. ${f.wunsch}` : ''}${f.herkunft.chat ? ', Antwort geht in deinen Chat' : ''}). Sie bleibt offen, bis ${N.wer} antwortet oder du sie zurückziehst.`);
    } else if (befehl === 'liste') {
      const L = alle().filter((f) => opt['--alle'] || f.status === 'offen');
      console.log(L.length ? L.map(zeile).join('\n') : 'Keine offenen Fragen.');
    } else if (befehl === 'stand') {
      const f = lesen(rest[0]); if (!f) fehler(`Frage „${rest[0] ?? ''}“ gibt es nicht.`);
      console.log(JSON.stringify(f, null, 1));
    } else if (befehl === 'antwort') {
      if (!rest[0] || (!rest[1] && !ein('--wahl'))) fehler('Aufruf: node werkzeuge/frage.mjs antwort <id> "<Text>" [--wahl A]');
      const f = beantworten(rest[0], { text: rest[1], wahl: ein('--wahl'), quelle: 'agent' });
      console.log(`✓ Antwort festgehalten (${zeile(f)}). Nichts ging an Chat oder Wunsch: Das erledigst du selbst.`);
    } else if (befehl === 'zurueckziehen') {
      if (!rest[0]) fehler('Aufruf: node werkzeuge/frage.mjs zurueckziehen <id> [--grund "…"]');
      zurueckziehen(rest[0], ein('--grund')); console.log(`✓ Frage ${rest[0]} zurückgezogen.`);
    } else fehler('Aufruf: node werkzeuge/frage.mjs neu|liste|stand|antwort|zurueckziehen … (Kopf der Datei erklärt alles)');
  } catch (e) { fehler(e.message); }
  ende(0);
}

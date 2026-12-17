// Agenten-Wand: Die Engine liest selbst mit, was jede Claude-Code-Sitzung in IHREM Projektordner tut. Kein Agent muss etwas melden.
// Claude Code schreibt je Sitzung <Claude-Ordner>/projects/<Projektpfad, jedes Zeichen außer A-Z a-z 0-9 wird „-“>/<sitzung>.jsonl.
// Agent macht oder ansieht, ein Kästchen je T3-Chat und Antworten an T3-Chats. Codex-Gespräche des Engine-Chats schreiben kein
// Protokoll von Claude Code: Sie kommen aus dem Verlauf der Engine (codex, werkzeuge/agent.mjs). Vertrag: referenz/06-agenten-wand.md.
//   GET /api/app/agenten                     { da, agenten: [{ id, titel, herkunft, motor?, faden, sitzungen?, gespraech, zeit, status, frage, jetzt, letzter, bild, bilder, schritte, auswahl }] }
//   GET /api/app/agenten?zahl=1              { da, braucht, arbeitet, fehler }   (Abzeichen am Reiter)
//                                            nächster Zug, nichts wird unterbrochen). Nur von der eigenen Seite und nur als JSON.
//   GET /api/app/agenten/<id>/medien/<schl>  ein Bild oder Video dieser Sitzung (nur Pfade, die im Protokoll stehen). Die Adresse trägt einen
//                                            Schlüssel aus dem Pfad und die Änderungszeit, darum darf der Browser sie zwischenspeichern.
// Zustand: braucht = offene Rückfrage (Karte im Engine-Chat, AskUserQuestion, ExitPlanMode) oder die letzte Antwort endet mit einer Frage;
// arbeitet = Zug läuft oder ein Helfer im Hintergrund arbeitet noch (F-181); fertig = Zug zu Ende ohne Frage oder mit /clear beendet; fehler = Claude brach ab; unterbrochen = Zug offen und 30 min still; ruht = 3 h nichts.
// Codex-Gespräche auch zum Mitlesen (Kennung codex-<Gespräch>), keine Prüfbilder der Content Engine.
// Helfer im Hintergrund (F-181): Startet ein Chat einen Unter-Agenten oder Ablauf im Hintergrund (Agent mit run_in_background, Workflow), endet sein
// Zug sofort mit end_turn. So legt Claude Code das ab: Die Ergebniszeile des Aufrufs trägt toolUseResult.status = "async_launched" und agentId (bei
// Workflow taskId und runId); das Ende kommt später als <task-notification> mit <task-id> und <status> (queue-operation „enqueue“ oder user-Zeile).
// Das Protokoll des Helfers liegt in <sitzung>/subagents/agent-<agentId>.jsonl, ein Workflow in <sitzung>/subagents/workflows/<runId>/.
// Solange ein gestarteter Helfer nicht gemeldet ist und sein Protokoll sich in den letzten 30 min geändert hat, steht der Chat auf „arbeitet“
// („2 Helfer arbeiten im Hintergrund“), und die 30-Minuten-Regel richtet sich nach der letzten Änderung von Chat und Helfern. Stirbt ein Helfer ohne
// Meldung, zählt er nach 30 min Stille nicht mehr. Hintergrund-Befehle der Shell (Bash mit run_in_background, Monitor) zählen nicht: Oft ist das
// ein Server oder Wächter, der dauerhaft läuft, und keine Arbeit, auf die der Nutzer wartet.
// Wem eine Sitzung gehört: Die Wand zeigt nur Sitzungen, deren
// Arbeitsordner (das erste cwd im Protokoll) im Ordner DIESER Engine liegt und nicht im Ordner einer anderen Engine darin (Kennzeichen: ihre engine.json).
// Der Name des Protokoll-Ordners ist nur die Vorauswahl: Aus „/“, „.“, „-“ und Leerzeichen wird überall „-“, darum sieht der Nachbar „Engine-Neu“
// genauso aus wie der Unterordner „Engine/Neu“. Ohne Arbeitsordner im Protokoll zählt nur der genau passende Ordner.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { mitVorgabe, t3Cli } from './plattform.mjs';
import { liesStreng } from './json-streng.mjs';
import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer

const RUHT = 3 * 3600e3, STILL = 30 * 60e3, ALT = 36 * 3600e3, ENDE = 4 << 20, KOPF = 256 << 10;
const MEDIEN = /\.(png|jpe?g|webp|gif|mp4|mov|m4v|webm)$/i, VIDEO = /\.(mp4|mov|m4v|webm)$/i;
const NIE = /\/node_modules\//;   // Bibliotheken sind keine Arbeit
const PRUEFLAUF = /npm (?:run )?(?:check|test)\b|node --test\b/;   // Bilder, die Prüfläufe nennen, sind keine Arbeit
const PFAD_IM_TEXT = /(?:~|\.{0,2}\/|\b)[\w./~+@-]*?[\w-]\.(?:png|jpe?g|webp|gif|mp4|mov|m4v|webm)\b/gi;
const TYPEN = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
// am Ende und gehört nicht in seine Blase. Die Sicht kann selbst Klammern enthalten, darum alles ab dem ersten Anhang.
// Die Anrede kommt aus engine.json → nutzer (werkzeuge/nutzer.mjs), wie in agent.mjs.
const HELFER_ID = /^[\w-]{1,80}$/;   // Kennung eines Helfers: wird Teil eines Dateinamens, darum nur Buchstaben, Ziffern, _ und -
const MELDUNG = /<task-notification>([\s\S]*?)<\/task-notification>/g;
export const helferSatz = (n) => (n === 1 ? '1 Helfer arbeitet im Hintergrund' : `${n} Helfer arbeiten im Hintergrund`);
const roh = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ANHANG = new RegExp(`\\s*\\n\\((?:${roh(N.Wer)} sieht gerade|Bildschirm gerade|Tafelbild(?:er)? ${roh(N.von)})\\b[\\s\\S]*$`);
export const ohneAnhang = (t) => String(t ?? '').replace(ANHANG, '').replace(/\n*\(Gerade offen in der App:[^)]*\)\s*$/, '').trim();

export function schrittSatz(name, ein = {}, wurzel = '') {
  const pfad = (p) => { let s = String(p ?? ''); if (wurzel) s = s.replace(wurzel + '/', ''); return s.replace(homedir(), '~'); };
  switch (name) {
    case 'Read': return `liest ${pfad(ein.file_path)}`;
    case 'Write': return `schreibt ${pfad(ein.file_path)}`;
    case 'Edit': case 'MultiEdit': return `ändert ${pfad(ein.file_path)}`;
    case 'NotebookEdit': return `ändert ${pfad(ein.notebook_path)}`;
    case 'Grep': return `sucht „${ein.pattern ?? ''}“`;
    case 'Glob': return `sucht Dateien ${ein.pattern ?? ''}`;
    case 'Bash': return ein.description ? String(ein.description) : `führt aus: ${String(ein.command ?? '').slice(0, 160)}`;
    case 'WebSearch': return `sucht im Netz: ${ein.query ?? ''}`;
    case 'WebFetch': return `liest ${ein.url ?? 'eine Seite'}`;
    case 'TodoWrite': return 'plant die Schritte';
    case 'Agent': case 'Task': return `gibt ab: ${ein.description ?? 'Unteraufgabe'}`;
    case 'Skill': return `nutzt den Ablauf ${ein.skill ?? ''}`;
    case 'AskUserQuestion': return 'fragt dich';
    case 'ExitPlanMode': return 'legt dir den Plan vor';
    case 'ToolSearch': return 'lädt Werkzeuge';
    default: return name.startsWith('mcp__') ? name.split('__').slice(2).join(' ').replace(/_/g, ' ') : name;
  }
}
export function klartext(t, max = 300) {
  let s = String(t ?? '').replace(/```[\s\S]*?(?:```|$)/g, ' ');
  s = s.split('\n').filter((l) => !/^\s*\|/.test(l)).join('\n');
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/^\s{0,3}(?:#{1,6}|>|[-*•]|\d+[.)])\s+/gm, '').replace(/\*\*|__|`/g, '').replace(/(^|\s)\*(?=\S)|(?<=\S)\*(?=\s|$)/g, '$1');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1).replace(/\s+\S*$/, '')} …` : s;
}
// Letzte Frage aus einer Antwort: der letzte Satz mit „?“ in den letzten drei Absätzen
// Tabellenzeilen werden zu „Thema: Frage“, Trennzeilen fallen weg: sonst stand „| Bautagebuch | Umbenennen in …?“ auf der Kachel
const tabellenZeile = (z) => { if (!/^\s*\|/.test(z)) return z; const t = z.split('|').map((x) => x.trim()).filter(Boolean); return t.every((x) => /^:?-{2,}:?$/.test(x)) ? '' : t.length > 1 ? `${t[0]}: ${t.slice(1).join(' ')}` : t[0] ?? ''; };
export function frageAus(text) {
  const ende = String(text).trim().split(/\n\s*\n/).slice(-3).join('\n').split('\n').map(tabellenZeile).join('\n');
  const f = ende.replace(/[*_`#>]/g, '').split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter(Boolean).reverse().find((s) => s.endsWith('?') && s.length > 8);
  return f ? f.replace(/^[-•\d.)\s]+/, '').slice(0, 220) : '';
}
function fehlerSatz(t) {
  const s = String(t ?? '');
  if (/ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EPROTO|EPIPE|connect|network|socket|fetch failed/i.test(s)) return 'Die Verbindung zu Claude ist abgerissen. Schreib „weiter“, dann macht er weiter.';
  if (/overloaded|529/i.test(s)) return 'Claude war überlastet. Schreib „weiter“, dann macht er weiter.';
  if (/rate.?limit|usage limit|limit reached|429/i.test(s)) return 'Die Nutzungsgrenze von Claude ist erreicht.';
  if (/prompt is too long|context/i.test(s)) return 'Der Verlauf ist zu lang. Ein neuer Chat hilft.';
  return `Claude hat mit einem Fehler aufgehört: ${s.replace(/^API Error:\s*/, '').slice(0, 160)}`;
}
// T3s Claude-Adapter speichert die Claude-Sitzungskennung als starke nativeThreadRef.
// Die Projektion enthält die feste App-Thread-ID. Die CLI-Projektliste begrenzt das Ziel
// auf gerade sichtbare Threads. Älteres Schema, fehlende oder mehrdeutige Zuordnung: kein Versand.
function t3Datenbank() {
  if (process.env.NODE_TEST_CONTEXT || process.env.ENGINE_PROBE) return null;
  return join(process.env.T3CODE_HOME || join(homedir(), '.t3'), 'userdata', 'statev2.sqlite');
}
export async function t3Faden(liste, sitzung, datenbank) {
  if (!datenbank || !liste.length || !sitzung) return null;
  let db;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    db = new DatabaseSync(datenbank, { readOnly: true });
    const inhaber = db.prepare(`
      SELECT DISTINCT provider.thread_id
      FROM orchestration_v2_projection_provider_threads AS provider
      JOIN orchestration_v2_projection_threads AS thread ON thread.thread_id = provider.thread_id
      WHERE provider.driver = 'claudeAgent' AND thread.deleted_at IS NULL
        AND json_extract(provider.payload_json, '$.nativeThreadRef.driver') = 'claudeAgent'
        AND json_extract(provider.payload_json, '$.nativeThreadRef.strength') = 'strong'
        AND json_extract(provider.payload_json, '$.nativeThreadRef.nativeId') = ?
      LIMIT 2`).all(sitzung);
    if (inhaber.length !== 1) return null;
    return liste.find(t => t.threadId === inhaber[0].thread_id) ?? null;
  } catch { return null; } finally { db?.close(); }
}

// ── Wem eine Sitzung gehört ──
const echterPfad = (p) => { try { return realpathSync(p); } catch { return p; } };
const gleich = (p) => (sep === '\\' ? String(p).toLowerCase() : String(p));   // Windows unterscheidet Groß und Klein bei Pfaden nicht
const darin = (p, w) => gleich(p) === gleich(w) || gleich(p).startsWith(gleich(w) + sep);
const ordnerName = (pfad) => pfad.replace(/[^A-Za-z0-9]/g, '-');   // so benennt Claude Code den Protokoll-Ordner eines Projekts
// Der Ordner dieser Engine (hier liegt ihre engine.json). Er zählt nie als andere Engine, auch wenn die Wand einen Ordner darüber zeigt (wurzel).
const SELBST = [...new Set([join(dirname(fileURLToPath(import.meta.url)), '..')].flatMap((p) => [p, echterPfad(p)]).map(gleich))];

// laufend: Sitzung → Gespräch des Engine-Chats (Zustand im Speicher), codex: Codex-Gespräche des Engine-Chats (beides aus werkzeuge/agent.mjs)
export function agentenWand({ wurzel, laufend = () => new Map(), codex = () => [], haken: hakenPfad = null, t3Db = t3Datenbank() }) {
  // ── Abhaken ──
  // Tut sich danach im Chat wieder etwas, ist der Haken verfallen und er steht wieder oben. „seit“ ist die Zeit der ersten Nutzung:
  // Was davor schon fertig war, gilt als abgehakt, sonst stünde am ersten Tag alles aus 36 Stunden oben.
  const hakenDatei = () => hakenPfad || process.env.ENGINE_AGENTEN_HAKEN || (process.env.ENGINE_AGENTEN_WURZELN ? join(process.env.ENGINE_AGENTEN_WURZELN.split(delimiter)[0], 'abgehakt.json') : join(process.env.ENGINE_DATEN || join(dirname(fileURLToPath(import.meta.url)), '..'), 'ausgabe', 'agent', 'abgehakt.json'));   // ENGINE_DATEN: werkzeuge/stand.mjs
  // F-066: Fehlt die Datei, legt die Wand sie mit der Vorgabe an. Ist sie da, aber kaputt (halbe Datei, Konflikt-Marken), wird sie nie überschrieben:
  // die Wand rechnet mit leeren Haken (nur im Speicher), Haken setzen meldet den Fehler (409). Gelesen wird erst wieder, wenn sich die Datei ändert.
  let HAKEN = null, KAPUTT = null;   // KAPUTT: { kennung (Größe und Zeit der Datei), notfall (leere Haken im Speicher), fehler }
  const hakenKennung = () => { try { const s = statSync(hakenDatei()); return `${s.mtimeMs}:${s.size}`; } catch { return 'keine Datei'; } };
  function hakenSichern(neu) {
    const d = hakenDatei(), e = Object.entries(neu.sitzungen);
    if (e.length > 600) neu.sitzungen = Object.fromEntries(e.slice(-300));
    const temp = `${d}.${randomUUID()}.neu`;
    mkdirSync(dirname(d), { recursive: true });
    try {
      writeFileSync(temp, JSON.stringify(neu));
      renameSync(temp, d);
    } finally { rmSync(temp, { force: true }); }
    HAKEN = neu;
  }
  function haken() {
    if (HAKEN) return HAKEN;
    if (KAPUTT && KAPUTT.kennung === hakenKennung()) return KAPUTT.notfall;
    const d = hakenDatei();
    try {
      const o = liesStreng(d, null, { name: 'abgehakt.json' });
      if (o === null) {
        HAKEN = { seit: Date.now(), sitzungen: {} };
        // Auch ohne beschreibbare Platte lässt sich die Wand lesen. Abhaken versucht die Speicherung erneut.
        try { hakenSichern(HAKEN); } catch (e) { console.error(`Startstand der Haken konnte nicht gespeichert werden: ${e.message}`); }
      }
      else HAKEN = { seit: Number.isFinite(o.seit) ? o.seit : Date.now(), sitzungen: o.sitzungen && typeof o.sitzungen === 'object' ? o.sitzungen : {} };
      KAPUTT = null; return HAKEN;
    } catch (e) {
      KAPUTT = { kennung: hakenKennung(), notfall: { seit: KAPUTT?.notfall.seit ?? Date.now(), sitzungen: {} }, fehler: e.message };
      console.error(`  ✖ ${e.message}`); return KAPUTT.notfall;
    }
  }
  function istAbgehakt(k) {
    if (k.status === 'arbeitet') return false;
    const h = haken(), eigen = h.sitzungen[k.id];
    return eigen !== undefined ? k.zeit <= eigen : (k.status === 'fertig' || k.status === 'unterbrochen' || k.status === 'ruht') && k.zeit <= h.seit;
  }
  function abhaken(id, zurueck = false) {
    const h = haken(); if (KAPUTT && h === KAPUTT.notfall) throw Object.assign(new Error(KAPUTT.fehler), { code: 409 });   // kaputte Datei: nichts setzen, nichts schreiben
    hakenSichern({ ...h, sitzungen: { ...h.sitzungen, [id]: zurueck ? 0 : Date.now() } });
  }
  const H = homedir(), WURZELN = [...new Set([wurzel, echterPfad(wurzel)])], NAMEN = WURZELN.map(ordnerName);
  // ort: Arbeitsordner aus dem Protokoll, ordner: Name des Protokoll-Ordners
  function eigene(ort, ordner) {
    if (!ort) return NAMEN.includes(ordner);
    const w = WURZELN.find((x) => darin(ort, x)); if (!w) return false;   // Nachbar mit ähnlichem Namen
    for (let p = ort; gleich(p) !== gleich(w) && p.length > w.length; p = dirname(p)) if (!SELBST.includes(gleich(p)) && existsSync(join(p, 'engine.json'))) return false;   // andere Engine in einem Unterordner
    return true;
  }
  // Bilder und Videos nur aus dem Benutzerordner und den Temp-Ordnern (Scratchpads der Agenten, $TMPDIR)
  const ERLAUBT = [...new Set([H + sep, '/private/tmp/', '/tmp/', tmpdir() + sep, `/private${tmpdir()}${sep}`])];
  // Alle Claude-Ordner: CLAUDE_CONFIG_DIR, ~/.claude-team (T3), ~/.claude (Terminal). ENGINE_AGENTEN_WURZELN ersetzt die Liste (Prüfungen).
  function protokollOrdner() {
    const eigene = process.env.ENGINE_AGENTEN_WURZELN?.split(delimiter).filter(Boolean);
    const wurzeln = eigene ?? [...new Set([process.env.CLAUDE_CONFIG_DIR, join(H, '.claude-team'), join(H, '.claude')].filter(Boolean))];
    const aus = [];
    for (const w of wurzeln) { const p = join(w, 'projects'); if (!existsSync(p)) continue; for (const n of readdirSync(p)) if (NAMEN.some((o) => n === o || n.startsWith(`${o}-`))) aus.push(join(p, n)); }   // Vorauswahl, es entscheidet eigene()
    return aus;
  }

  // ── Ein Protokoll lesen (zwischengespeichert nach Größe und Zeit): Kopf (Titel, erste Nachricht) und die letzten 4 MB (Verlauf, Zustand, Bilder) ──
  const lesenBereich = (d, von, bis) => { const fd = openSync(d, 'r'); try { const b = Buffer.alloc(bis - von); readSync(fd, b, 0, b.length, von); return b.toString('utf8'); } finally { closeSync(fd); } };
  const zeilen = (t, erstesWeg) => { const z = t.split('\n'); if (erstesWeg) z.shift(); const aus = []; for (const l of z) { if (!l) continue; try { aus.push(JSON.parse(l)); } catch { /* halbe Zeile */ } } return aus; };
  function nutzerText(e) {
    const c = e.message?.content; let t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => x.type === 'text').map((x) => x.text).join('\n') : '';
    t = t.trim(); if (!t || e.isMeta || t.startsWith('<') || t.startsWith('[Request interrupted') || /^Caveat:/.test(t)) return '';
    if (t.startsWith('[Image') && !t.includes('\n')) return '';
    return ohneAnhang(t.replace(/^\[Image[^\]]*\]\s*/g, ''));
  }
  function medienPfad(roh, cwd) {
    let p = String(roh).trim().replace(/^["'`(]+|["'`),.:;]+$/g, '');
    if (p.startsWith('~')) p = join(H, p.slice(1)); else if (!isAbsolute(p)) p = resolve(cwd || wurzel, p);
    const erlaubt = ort => ERLAUBT.some(w => ort.startsWith(w))
      && !ort.split(sep).some(teil => teil.startsWith('.') && teil !== '.claude');
    if (!erlaubt(resolve(p))) return null;
    try { p = realpathSync.native(p); } catch { return null; }
    if (!erlaubt(p)) return null;
    try { const s = statSync(p); return s.isFile() && s.size > 0 ? { pfad: p, groesse: s.size, mzeit: s.mtimeMs } : null; } catch { return null; }
  }
  function auswerten(datei, s) {
    const kopf = s.size > KOPF ? lesenBereich(datei, 0, KOPF) : null;
    const von = Math.max(0, s.size - ENDE), E = zeilen(lesenBereich(datei, von, s.size), von > 0);
    // faden: der Name des Chats in T3 (custom-title). T3 schreibt ihn in jede Sitzung desselben Chats, auch nach /clear und Übergaben.
    let titel = '', faden = '', erste = '', herkunft = '', cwd = wurzel, ort = '', ortKopf = '';   // ort: Arbeitsordner beim Start der Sitzung (für eigene())
    const fadenName = (e) => (e.type === 'custom-title' && e.customTitle && !/^\(|^Gerade offen/.test(e.customTitle) ? e.customTitle.trim() : '');
    for (const e of E) { if (e.type === 'ai-title' && e.aiTitle) titel = e.aiTitle; if (fadenName(e)) faden = fadenName(e); if (e.entrypoint && !herkunft) herkunft = e.entrypoint; if (e.cwd) { cwd = e.cwd; if (!ort) ort = e.cwd; } }
    if (kopf || !von) for (const e of zeilen(kopf ?? '', false)) { if (!erste && e.type === 'user') erste = nutzerText(e); if (!titel && e.type === 'ai-title') titel = e.aiTitle; if (!faden && fadenName(e)) faden = fadenName(e); if (!herkunft && e.entrypoint) herkunft = e.entrypoint; if (!ortKopf && e.cwd) ortKopf = e.cwd; }
    ort = ortKopf || ort;
    const echt = (t) => (/^Context handoff/i.test(t) ? (t.split(/\nUser message:\s*\n/).at(-1) !== t ? t.split(/\nUser message:\s*\n/).at(-1).trim() : '') : t);
    erste = echt(erste); if (!erste) for (const e of E) if (e.type === 'user' && (erste = echt(nutzerText(e)))) break;
    const verlauf = [], offen = new Map(), bilder = [];
    const helfer = new Map(), gemeldet = new Set(), sitzungOrdner = datei.replace(/\.jsonl$/, '');   // F-181: gestartete und gemeldete Helfer
    let ende = null, geleert = 0, zuletzt = 0;
    const bildDazu = (roh, zeit, was, frisch) => {
      const m = medienPfad(roh, cwd); if (!m || NIE.test(m.pfad) || (frisch && m.mzeit < zeit - 180e3)) return;
      const alt = bilder.findIndex((b) => b.pfad === m.pfad); if (alt >= 0) bilder.splice(alt, 1);
      bilder.push({ ...m, zeit, was, art: VIDEO.test(m.pfad) ? 'video' : 'bild' });
    };
    for (const e of E) {
      // /clear: T3 und der Engine-Chat schreiben den Befehl in die alte Sitzung, dann geht es in einer neuen weiter → die alte braucht niemanden mehr
      if (e.type === 'queue-operation' && e.operation === 'enqueue' && /^\/clear\b/.test(String(e.content ?? '').trim())) { geleert = Date.parse(e.timestamp) || 0; continue; }
      // F-181: Meldung „Helfer zu Ende“ (jeder <status>: completed, failed, killed, stopped). Meldungen ohne <status> (Ereignisse eines Monitors) beenden nichts.
      const meldung = e.type === 'queue-operation' ? (e.operation === 'enqueue' ? e.content : null) : e.type === 'user' && !e.isSidechain ? e.message?.content : null;
      if (typeof meldung === 'string' && meldung.trimStart().startsWith('<task-notification>')) {
        for (const m of meldung.matchAll(MELDUNG)) { const id = /<task-id>\s*([^<\s]+)\s*<\/task-id>/.exec(m[1])?.[1]; if (id && /<status>/.test(m[1])) gemeldet.add(id); }
      }
      if (e.isSidechain || (e.type !== 'user' && e.type !== 'assistant')) continue;   // Unteragenten zählen nicht als eigene Sitzung
      const zeit = Date.parse(e.timestamp) || 0, c = e.message?.content; if (zeit > zuletzt) zuletzt = zeit;
      if (e.type === 'user') {
        const r = e.toolUseResult;   // F-181: Helfer im Hintergrund gestartet
        if (r && typeof r === 'object' && r.status === 'async_launched') {
          const id = String(r.agentId ?? r.taskId ?? ''), lauf = String(r.runId ?? '');
          if (HELFER_ID.test(id)) helfer.set(id, { zeit, pfad: r.agentId ? join(sitzungOrdner, 'subagents', `agent-${id}.jsonl`) : HELFER_ID.test(lauf) ? join(sitzungOrdner, 'subagents', 'workflows', lauf) : null });
        }
        const k = echt(nutzerText(e)); if (k) { verlauf.push({ typ: 'nutzer', zeit, text: k.slice(0, 4000) }); ende = null; }
        if (Array.isArray(c)) for (const x of c) if (x.type === 'tool_result') {
          const w = offen.get(x.tool_use_id); offen.delete(x.tool_use_id); if (w) w.ok = !x.is_error;
          const t = typeof x.content === 'string' ? x.content : Array.isArray(x.content) ? x.content.filter((y) => y.type === 'text').map((y) => y.text).join('\n') : '';
          // Pfade in der Ausgabe nur, wenn die Datei gerade erst entstand (sonst nennt jedes ls alte Bilder), nie aus Prüfläufen
          if (w && !x.is_error && t.length < 200000 && !PRUEFLAUF.test(w.befehl ?? '')) for (const m of t.matchAll(PFAD_IM_TEXT)) bildDazu(m[0], zeit, 'erzeugt', true);
        }
        if (typeof c === 'string' && c.startsWith('[Request interrupted')) ende = { zeit, text: '', gestoppt: true };
        continue;
      }
      if (!Array.isArray(c)) continue;
      for (const x of c) {
        if (x.type === 'text' && x.text?.trim()) verlauf.push({ typ: 'text', zeit, text: x.text.trim().slice(0, 8000) });
        if (x.type === 'tool_use') {
          const ein = x.input ?? {}, w = { typ: 'schritt', zeit, id: x.id, name: x.name, satz: schrittSatz(x.name, ein, wurzel).slice(0, 220), ok: null };
          if (x.name === 'Bash') Object.defineProperty(w, 'befehl', { value: String(ein.command ?? ''), enumerable: false });
          if (x.name === 'AskUserQuestion') w.frage = (ein.questions ?? []).map((q) => q.question).join(' ');
          verlauf.push(w); offen.set(x.id, w);
          if (ein.file_path && MEDIEN.test(ein.file_path)) bildDazu(ein.file_path, zeit, x.name === 'Read' ? 'ansehen' : 'erzeugt');
          if (x.name === 'Bash' && ein.command && !PRUEFLAUF.test(ein.command)) for (const m of String(ein.command).matchAll(PFAD_IM_TEXT)) bildDazu(m[0], zeit, 'erzeugt');
        }
      }
      const t = c.filter((x) => x.type === 'text').map((x) => x.text).join('\n');
      // Abbruch durch einen Fehler von Claude (Verbindung, Überlastung, Grenze): endet mit stop_sequence, nicht end_turn
      if (e.isApiErrorMessage) { if (verlauf.at(-1)?.typ === 'text' && verlauf.at(-1).zeit === zeit) verlauf.pop(); ende = { zeit, text: '', fehler: fehlerSatz(t) }; verlauf.push({ typ: 'fehler', zeit, text: ende.fehler }); }
      else if (e.message?.stop_reason === 'end_turn') ende = { zeit, text: t, fehler: '' };
      else if (c.some((x) => x.type === 'tool_use')) ende = null;
    }
    return { titel: faden || titel || erste.split('\n')[0].slice(0, 80) || 'Ohne Titel', faden, erste, herkunft, ort, verlauf: verlauf.slice(-220), offen: [...offen.values()], bilder: bilder.slice(-24), ende, geleert: geleert > 0 && geleert >= zuletzt,
      helfer: [...helfer].filter(([id]) => !gemeldet.has(id)).map(([, h]) => h) };
  }
  const CACHE = new Map();   // datei → { groesse, zeit, a }
  function lies(d) {
    let s; try { s = statSync(d); } catch { return null; }
    const c = CACHE.get(d); if (c && c.groesse === s.size && c.zeit === s.mtimeMs) return c.a;
    const a = { ...auswerten(d, s), mzeit: s.mtimeMs }; CACHE.set(d, { groesse: s.size, zeit: s.mtimeMs, a }); return a;
  }
  const letzteSchritte = (v, n) => { const aus = []; for (let i = v.length - 1; i >= 0 && aus.length < n; i--) if (v[i].typ === 'schritt') aus.unshift(v[i].satz); return aus; };
  const schluessel = (pfad) => createHash('sha1').update(pfad).digest('hex').slice(0, 16);
  const medienUrl = (id, b) => `/api/app/agenten/${id}/medien/${schluessel(b.pfad)}?v=${Math.round(b.mzeit)}`;
  const medium = (id, b) => ({ url: medienUrl(id, b), art: b.art, zeit: b.zeit, was: b.was, name: basename(b.pfad) });

  // F-181: Helfer, die noch arbeiten (nicht gemeldet, Protokoll in den letzten 30 min geändert), und die letzte Änderung ihrer Protokolle.
  // Nicht zwischengespeichert: Die Protokolle der Helfer wachsen, während die Datei des Chats still bleibt.
  function helferStand(a) {
    let zahl = 0, zuletzt = 0;
    for (const h of a.helfer ?? []) {
      let t = h.zeit;
      if (h.pfad) try {
        const s = statSync(h.pfad);
        if (!s.isDirectory()) t = Math.max(t, s.mtimeMs);
        else for (const n of readdirSync(h.pfad)) try { t = Math.max(t, statSync(join(h.pfad, n)).mtimeMs); } catch { /* gerade weg */ }
      } catch { /* noch kein Protokoll: es zählt der Start */ }
      if (Date.now() - t <= STILL) { zahl++; if (t > zuletzt) zuletzt = t; }
    }
    return { zahl, zuletzt };
  }

  // ── Zustand einer Sitzung ──
  function kopf(id, a, app) {
    const hs = helferStand(a), zuletzt = Math.max(a.mzeit, hs.zuletzt), still = Date.now() - zuletzt; let status, frage = '';
    const offen = a.offen.at(-1), fragtDich = a.offen.find((w) => w.name === 'AskUserQuestion' || w.name === 'ExitPlanMode');   // Auswahl-Fenster in T3
    if (app?.status === 'wartet') { status = 'braucht'; frage = 'Darf ich das ändern? Die Karte wartet im Chat.'; }
    else if (app?.status === 'denkt') status = 'arbeitet';
    else if (a.geleert) status = 'fertig';
    else if (fragtDich) { status = 'braucht'; frage = fragtDich.frage || fragtDich.satz; }
    else if (a.ende) { frage = a.ende.fehler || a.ende.gestoppt ? '' : frageAus(a.ende.text); status = a.ende.fehler ? 'fehler' : frage ? 'braucht' : hs.zahl ? 'arbeitet' : 'fertig'; }   // F-181
    // Zug offen: arbeitet, bis er 30 min still ist. Ein Chat der Engine weiß es selbst: Meldet er „frei“ oder „gestoppt“, arbeitet er nicht (z. B. mit der
    // App beendet), auch wenn das Protokoll jung ist
    else status = still > STILL || (app && !/denkt|wartet/.test(app.status ?? '')) ? 'unterbrochen' : 'arbeitet';
    if (status !== 'arbeitet' && !/denkt|wartet/.test(app?.status ?? '') && still > RUHT) status = 'ruht';   // eine Frage, die seit 3 Stunden liegt, ist meist erledigt
    const v = [...a.verlauf].reverse(), schritt = v.find((x) => x.typ === 'schritt'), text = v.find((x) => x.typ === 'text');
    // T3 gibt jedem Chat einen Namen (faden). Über T3 oder das Agent SDK ohne Namen: ein Helfer, den ein Agent oder Programm gestartet hat.
    // Den Engine-Chat erkennt man an seinem Gespräch, nicht am entrypoint: Der Server erbt ihn, wenn T3 ihn startet.
    const herkunft = app ? 'engine' : /t3|sdk/i.test(a.herkunft) ? (a.faden ? 't3' : 'helfer') : a.herkunft === 'cli' ? 'terminal' : 'claude';
    const bild = a.bilder.at(-1);
    return {
      id, titel: app?.titel && app.titel !== 'Neues Gespräch' ? app.titel : a.titel, herkunft, gespraech: app?.id ?? null, zeit: zuletzt, status, frage,
      jetzt: status !== 'arbeitet' ? '' : a.ende && hs.zahl ? helferSatz(hs.zahl) : (offen?.satz ?? schritt?.satz ?? 'denkt nach'),
      helfer: hs.zahl,   // F-181: Helfer, die noch im Hintergrund arbeiten
      letzter: status === 'fehler' ? a.ende.fehler : klartext(a.ende?.text || text?.text || ''),
      // Die gemeinsame Wand verwendet faden als Schlüssel für Auswahl und Entwürfe.
      faden: herkunft === 't3' && a.faden ? id : null,
      bild: bild ? medium(id, bild) : null, bilder: a.bilder.length,
      schritte: letzteSchritte(a.verlauf, 5),   // für Kacheln ohne Bild
      auswahl: !!fragtDich && !app,   // die Frage hat Auswahlknöpfe in T3: eine Nachricht von hier käme erst danach an
    };
  }
  // Codex-Gespräch des Engine-Chats als Kachel, Zustand wie bei Claude: wartet → braucht dich, denkt → arbeitet, sonst fertig oder Fehler
  function codexVerlauf(g) {
    return (g.verlauf ?? []).map((e) => (e.typ === 'werkzeug' ? { typ: 'schritt', satz: e.satz, zeit: e.zeit, id: e.id } : e.typ === 'werkzeug-ende' ? { typ: 'ende', id: e.id, ok: e.ok }
      : e.typ === 'text' ? { typ: 'text', text: e.text, zeit: e.zeit } : e.typ === 'ich' ? { typ: 'nutzer', text: e.text, zeit: e.zeit } : e.typ === 'fehler' ? { typ: 'fehler', text: e.text, zeit: e.zeit } : null))
      .filter(Boolean).reduce((l, e) => { if (e.typ === 'ende') { const s = l.findLast((x) => x.typ === 'schritt' && x.id === e.id); if (s) s.ok = e.ok; } else l.push(e); return l; }, []);
  }
  function codexKopf(g) {
    const v = g.verlauf ?? [], zeit = v.at(-1)?.zeit ?? 0, verlauf = codexVerlauf(g);
    const iLetzt = v.map((e) => e.typ).lastIndexOf('ich'), seither = iLetzt >= 0 ? v.slice(iLetzt) : v;
    const text = [...verlauf].reverse().find((e) => e.typ === 'text')?.text ?? '', fehler = seither.find((e) => e.typ === 'fehler')?.text ?? '';
    let status, frage = '';
    if (g.status === 'wartet') { status = 'braucht'; frage = 'Darf ich das ändern? Die Karte wartet im Chat.'; }
    else if (g.status === 'denkt') status = 'arbeitet';
    else { frage = fehler ? '' : frageAus(text); status = fehler ? 'fehler' : frage ? 'braucht' : 'fertig'; }
    if (status !== 'arbeitet' && status !== 'braucht' && Date.now() - zeit > RUHT) status = 'ruht';
    const schritt = [...verlauf].reverse().find((e) => e.typ === 'schritt');
    return {
      id: `codex-${g.id}`, titel: g.titel && g.titel !== 'Neues Gespräch' ? g.titel : 'Codex', herkunft: 'engine', motor: 'codex', gespraech: g.id, zeit, status, frage,
      jetzt: status === 'arbeitet' ? (schritt?.satz ?? 'denkt nach') : '', letzter: status === 'fehler' ? fehler : klartext(text || g.laufend || ''),
      faden: null, bild: null, bilder: 0, schritte: letzteSchritte(verlauf, 5), auswahl: false, helfer: 0,
    };
  }

  // Dieselbe Sitzung kann in zwei Claude-Ordnern liegen (beim Wechsel des Kontos kopiert, damit --resume weitergeht): je Kennung zählt nur die
  // zuletzt geänderte Datei, in liste() und finde()
  function neuesteDateien() {
    const da = new Map();
    for (const o of protokollOrdner()) for (const f of readdirSync(o)) {
      if (!f.endsWith('.jsonl')) continue;
      const d = join(o, f); let s; try { s = statSync(d); } catch { continue; }
      const id = f.slice(0, -6), alt = da.get(id); if (!alt || s.mtimeMs > alt.zeit) da.set(id, { d, o, zeit: s.mtimeMs });
    }
    return da;
  }
  function liste() {
    const app = laufend(), aus = [], jetzt = Date.now();
    for (const g of codex()) { const k = codexKopf(g); if (jetzt - k.zeit <= ALT) aus.push(k); }
    for (const [id, { d, o, zeit }] of neuesteDateien()) {
      if (jetzt - zeit > ALT) continue;   // „Alle anzeigen“ reicht 36 Stunden zurück
      if (aus.some((x) => x.id === id)) continue;
      const a = lies(d); if (!a || (!a.verlauf.length && !a.erste)) continue;
      if (!eigene(a.ort, basename(o))) continue;   // Sitzung einer anderen Engine oder eines Nachbarordners
      const k = kopf(id, a, app.get(id)); if (k.herkunft === 'helfer' && k.status !== 'arbeitet' && k.status !== 'braucht') continue;   // Helfer nur, solange sie arbeiten oder fragen
      aus.push(k);
    }
    for (const a of aus) a.abgehakt = istAbgehakt(a);
    const rang = { braucht: 0, arbeitet: 1, fehler: 2, fertig: 3, unterbrochen: 4, ruht: 5 };
    return aus.sort((x, y) => rang[x.status] - rang[y.status] || y.zeit - x.zeit);
  }
  function finde(id) {
    if (!/^[\w-]{8,80}$/.test(id)) return null;
    const n = neuesteDateien().get(id);   // liegt die Sitzung in zwei Ordnern, gilt die neuere Datei (wie in liste())
    return n && eigene(lies(n.d)?.ort, basename(n.o)) ? n.d : null;   // fremde Sitzungen auch nicht über ihre Kennung
  }
  function detail(id) {
    if (id.startsWith('codex-')) { const g = codex().find((x) => `codex-${x.id}` === id); return g ? { ...codexKopf(g), verlauf: codexVerlauf(g), medien: [] } : null; }
    const d = finde(id), a = d && lies(d); if (!a) return null;
    return { ...kopf(id, a, laufend().get(id)), verlauf: a.verlauf, medien: a.bilder.map((b) => medium(id, b)) };
  }

  // ── T3: Chats zuordnen und beantworten. Die Liste wird 15 s gemerkt (ein Aufruf dauert dort rund 0,4 s). ──
  function t3Rufen(args, eingabe) {
    return new Promise((fertig) => {
      const c = t3Cli(); if (!c) { fertig({ ok: false, fehler: 'T3 Code ist auf diesem Rechner nicht zu finden.' }); return; }
      let aus = '', err = '', k;
      try { k = spawn(c.befehl, [...c.vorne, ...args], mitVorgabe({ cwd: wurzel, stdio: ['pipe', 'pipe', 'pipe'] })); } catch (e) { fertig({ ok: false, fehler: e.message }); return; }
      const uhr = setTimeout(() => k.kill(), 20000);
      k.stdout.setEncoding('utf8').on('data', (d) => { aus += d; }); k.stderr.setEncoding('utf8').on('data', (d) => { err += d; });   // F-132
      k.on('error', (e) => { clearTimeout(uhr); fertig({ ok: false, fehler: e.message }); });
      k.on('close', (code) => { clearTimeout(uhr); fertig({ ok: code === 0, code, aus, fehler: err.trim().split('\n').at(-1) ?? '' }); });
      k.stdin.on('error', () => { /* Werkzeug schon zu */ }); k.stdin.end(eingabe ?? '');
    });
  }
  let T3 = { zeit: 0, liste: [], laeuft: null };
  function t3Faeden(frisch = false) {
    if (!frisch && Date.now() - T3.zeit < 15000) return Promise.resolve(T3.liste);
    if (T3.laeuft) return T3.laeuft;
    T3.laeuft = t3Rufen(['thread', 'list', '--project', wurzel, '--json']).then((r) => {
      let l = []; try { l = r.ok ? JSON.parse(r.aus) : []; } catch { /* keine Liste */ }
      T3 = { zeit: Date.now(), liste: Array.isArray(l) ? l : [], laeuft: null }; return T3.liste;
    });
    return T3.laeuft;
  }
  async function koerper(req, max = 64 << 10) { let s = ''; req.setEncoding?.('utf8'); for await (const c of req) { s += c; if (s.length > max) throw new Error('zu groß'); } return s ? JSON.parse(s) : {}; }
  // Bild oder Video ausliefern: Videos mit Teilstücken zum Spulen, ein Bereich hinter dem
  // Dateiende ist 416, bytes=-500 sind die letzten 500 Byte, pipeline statt pipe (schließt die Datei, wenn der Browser abbricht)
  function dateiSenden(req, res, pfad, typ, bereich) {
    let size; try { const st = statSync(pfad); if (!st.isFile()) throw new Error('kein File'); size = st.size; } catch { res.writeHead(404); res.end(); return; }
    const kopfzeilen = { 'Content-Type': typ, 'Cache-Control': 'private, max-age=86400', 'Accept-Ranges': 'bytes' };   // die Adresse ändert sich mit der Datei
    const r = bereich ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '') : null;
    if (r && (r[1] || r[2])) {
      const von = r[1] ? +r[1] : Math.max(0, size - +r[2]), bis = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
      if (von > bis || von >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
      res.writeHead(206, { ...kopfzeilen, 'Content-Range': `bytes ${von}-${bis}/${size}`, 'Content-Length': bis - von + 1 });
      if (req.method === 'HEAD') { res.end(); return; }
      pipeline(createReadStream(pfad, { start: von, end: bis }), res, () => {}); return;
    }
    res.writeHead(200, { ...kopfzeilen, 'Content-Length': size });
    if (req.method === 'HEAD') { res.end(); return; }
    pipeline(createReadStream(pfad), res, () => {});
  }

  const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  // eigeneSeite: die Prüfung des Servers (nur diese Seite, nur JSON); ohne sie nimmt die Wand keine Nachricht an
  async function api(req, res, url, teile, eigeneSeite = () => false) {
    const [id, was, schl] = teile;
    if (req.method === 'POST') {
      const sfs = req.headers['sec-fetch-site'];
      if (!eigeneSeite(req) || (sfs && sfs !== 'same-origin' && sfs !== 'none')) return json(res, { ok: false, fehler: 'nur aus der Engine' }, 403);
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, { ok: false, fehler: 'JSON erwartet' }, 415);
      if (id && was === 'abhaken') {   //
        let zurueck = false; try { zurueck = (await koerper(req)).zurueck === true; } catch { return json(res, { ok: false, fehler: 'Nachricht nicht lesbar' }, 400); }
        if (!liste().some((a) => a.id === id) && !detail(id)) return json(res, { ok: false, fehler: 'unbekannt' }, 404);
        try { abhaken(id, zurueck); } catch (e) { return json(res, { ok: false, fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
        return json(res, { ok: true, abgehakt: !zurueck });
      }
      if (!id || was !== 'senden') return json(res, { ok: false, fehler: 'unbekannt' }, 404);
      let text; try { text = String((await koerper(req)).text ?? '').trim(); } catch { return json(res, { ok: false, fehler: 'Nachricht nicht lesbar' }, 400); }
      if (!text) return json(res, { ok: false, fehler: 'Die Nachricht ist leer.' }, 400);
      const d = detail(id);
      if (!d || d.herkunft !== 't3' || !d.faden) return json(res, { ok: false, fehler: 'Von hier lassen sich nur Chats aus T3 beantworten.' }, 400);
      const t = await t3Faden(await t3Faeden(true), id, t3Db);
      if (!t) return json(res, { ok: false, fehler: 'T3 liefert für diese Sitzung keine eindeutige Thread-Zuordnung.' }, 404);
      const r = await t3Rufen(['thread', 'send', t.threadId, '-'], text);
      return r.ok ? json(res, { ok: true, faden: t.threadId, beschaeftigt: t.status === 'running' }) : json(res, { ok: false, fehler: r.fehler || 'T3 hat die Nachricht nicht angenommen.' }, 502);
    }
    if (!id) {
      const l = liste(), da = protokollOrdner().length > 0 || l.length > 0, zahl = (st) => l.filter((a) => a.status === st && !a.abgehakt).length;   // Abgehaktes zählt nicht mehr
      return json(res, url?.searchParams?.get('zahl') ? { da, braucht: zahl('braucht'), arbeitet: zahl('arbeitet'), fehler: zahl('fehler') } : { da, agenten: l });
    }
    if (!/^[\w-]{8,80}$/.test(id)) return json(res, { fehler: 'unbekannt' }, 404);
    if (!was) {
      const d = detail(id); if (!d) return json(res, { fehler: 'unbekannt' }, 404);
      if (d.herkunft === 't3' && d.faden && t3Cli()) { const t = await t3Faden(await t3Faeden(), id, t3Db); if (t) d.t3 = { id: t.threadId, status: t.status, link: t.link }; }
      return json(res, d);
    }
    if (was !== 'medien') return json(res, { fehler: 'unbekannt' }, 404);
    const p = finde(id), b = p && lies(p)?.bilder.find((x) => schluessel(x.pfad) === schl);
    if (!b || medienPfad(b.pfad, wurzel)?.pfad !== b.pfad) return json(res, { fehler: 'nicht mehr da' }, 404);
    dateiSenden(req, res, b.pfad, TYPEN[b.pfad.split('.').pop().toLowerCase()] ?? 'application/octet-stream', VIDEO.test(b.pfad));
  }
  return { api, liste, detail, eigene, abhaken };
}

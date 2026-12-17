// Engine mit erfundenen Beispieldaten starten: für Bildschirmfotos und zum Ausprobieren, ohne echte Protokolle oder Arbeiten zu zeigen
//. Alles liegt in einem Temp-Ordner und verschwindet mit Strg+C.
// Der Agent-Chat spricht hier mit dem Ersatz-Claude und dem Ersatz-Codex aus tests/ (kostet nichts, fragt vor einem Write nach), nicht mit den echten.
//   node werkzeuge/demo.mjs [--port 3150]
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WURZEL } from './stand.mjs';
import { serverBeenden } from '../tests/server-ende.mjs';

const a = process.argv.slice(2), port = a.includes('--port') ? a[a.indexOf('--port') + 1] : '3150';
const tmp = mkdtempSync(join(tmpdir(), 'engine-demo-')), jetzt = Date.now(), iso = (vorMin) => new Date(jetzt - vorMin * 60e3).toISOString();

// Lager und Assets: die erfundenen Beispiele aus beispiele/ (Referenz-Engine) oder, in einer neuen Engine, aus tests/beispiele/ (ENGINE_BEISPIELE_ORDNER). Das eigene Lager und die eigenen Assets
// zeigen hier auf leere Temp-Ordner, damit nichts Echtes auf Bilder kommt. 3D-Render zeigt das erfundene Beispiel „Würfel“ (beispiele/aufnahmen, Skizze und
// Entwurf), als Kopie im Temp-Ordner: „Vorschau berechnen“ rechnet dort wirklich mit Blender, ohne die Beispiele zu ändern. Werkstatt und Berichte sind leer.

// Agenten: fünf erfundene Sitzungen im Format der Claude-Code-Protokolle; eine macht ein Bild (die Taster-Platine aus den Beispielen, als Kopie im
const beispiele = existsSync(join(WURZEL, 'beispiele')) ? join(WURZEL, 'beispiele') : join(WURZEL, 'tests', 'beispiele');
const ordner = join(tmp, 'claude', 'projects', WURZEL.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(ordner, { recursive: true });
const sitzung = (id, zeilen) => writeFileSync(join(ordner, `${id}.jsonl`), zeilen.map(([min, o]) => JSON.stringify({ timestamp: iso(min), entrypoint: 'cli', ...o })).join('\n') + '\n');
const nutzer = (t) => ({ type: 'user', message: { role: 'user', content: t } });
const werkzeug = (id, name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
const ergebnis = (id) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const antwort = (t) => ({ type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: t }] } });
sitzung('11111111-demo-arbeitet', [[12, nutzer('Miss Variante B gegen die Basis')], [11, werkzeug('a1', 'Read', { file_path: `${WURZEL}/engine.json` })], [10, ergebnis('a1')], [6, werkzeug('a2', 'Bash', { command: 'node messen.mjs --basis', description: 'Basis gemessen, 3 Läufe' })], [5, ergebnis('a2')], [1, werkzeug('a3', 'Bash', { command: 'node messen.mjs --variante b', description: 'misst Variante B, Lauf 2 von 3' })]]);
sitzung('22222222-demo-braucht', [[30, nutzer('Räum die alten Testergebnisse auf')], [28, werkzeug('b1', 'Glob', { pattern: 'ausgabe/tests/**' })], [27, ergebnis('b1')], [26, antwort('Ich habe 14 alte Ergebnisse gefunden, alle sind auf dem NAS gesichert.\n\nSoll ich sie vom Mac löschen?')]]);
sitzung('33333333-demo-fertig', [[90, nutzer('Schreib den Wochenbericht')], [80, werkzeug('c1', 'Write', { file_path: `${WURZEL}/ausgabe/bericht.md` })], [79, ergebnis('c1')], [70, antwort('Der Wochenbericht ist fertig und liegt im Lager.')]]);
sitzung('44444444-demo-fehler', [[40, nutzer('Lies die alten Daten ein')], [38, { type: 'assistant', isApiErrorMessage: true, message: { content: [{ type: 'text', text: 'API Error: Connection error ECONNRESET' }] } }]]);
const platine = join(beispiele, 'assets', '3D', 'Taster-Platine.vorschau.png'), platineOben = join(tmp, 'platine-oben.png');
if (existsSync(platine)) {
  cpSync(platine, platineOben);
  sitzung('55555555-demo-bild', [[4, nutzer('Zeig mir die Taster-Platine von oben')], [3, werkzeug('e1', 'Write', { file_path: platineOben })], [2, ergebnis('e1')], [1, werkzeug('e2', 'Bash', { command: 'node pruefen.mjs --abstand', description: 'prüft die Abstände der Taster' })]]);
}

// Konten des Agent-Chats: zwei erfundene wie in T3 („Privat“ = ~/.claude, „Team“ = ~/.claude-team) in einem Benutzerordner im
// Temp-Ordner, nicht die echten aus T3; die Vorgabe für neue Gespräche (Assets › Einstellungen) liegt ebenfalls dort
const heim = join(tmp, 'heim'); mkdirSync(join(heim, '.claude'), { recursive: true }); mkdirSync(join(heim, '.claude-team'), { recursive: true });
writeFileSync(join(tmp, 't3.json'), JSON.stringify({ providerInstances: { claudeAgent: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudePrivat' }, team: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudeTeam', config: { homePath: '~/.claude-team' } } } }));

if (existsSync(join(beispiele, 'aufnahmen'))) cpSync(join(beispiele, 'aufnahmen'), join(tmp, 'aufnahmen'), { recursive: true }); else mkdirSync(join(tmp, 'aufnahmen'));
// Ausschließlich erfundene Notizbücher, unabhängig von den echten Notizen dieser Engine.
process.env.ENGINE_LERNEN_ORDNER = join(tmp, 'lernen');
process.env.ENGINE_NOTIZBUECHER_ORDNER = join(tmp, 'lernen', 'notizbuecher');
process.env.ENGINE_AUFBAU_ORDNER = join(tmp, 'aufbauten');
// Wahlkarten und alles Übrige, was der Server schreibt oder liest (ENGINE_DATEN), im Temp-Ordner: vorher zeigte die Demo echte Fragen aus
// ausgabe/fragen als Wahlkarten auf Bildern, die nur erfundene Daten zeigen dürfen
process.env.ENGINE_FRAGEN_ORDNER = join(tmp, 'fragen');
process.env.ENGINE_DATEN = join(tmp, 'daten');
process.env.ENGINE_PAPIERKORB = join(tmp, 'korb');
const N = await import('./notizbuecher.mjs');
N.buchNeu('Ideen'); N.buchNeu('Werkstatt'); N.buchNeu('Noch leer');
N.notizSchreiben('ideen', null, '## Eine ruhigere Werkstatt\n\nErfundene Beispielnotiz für die Referenz-Engine.\n\n- [x] Fragen sammeln\n- [ ] Nächsten Versuch beschreiben', { basis: null, kennungWunsch: 'werkstatt' });
N.notizSchreiben('ideen', null, '## Material für den nächsten Aufbau\n\nHier passen Bilder, Tabellen und Gedanken hinein.', { basis: null, kennungWunsch: 'material' });
N.notizSchreiben('werkstatt', null, '## Prüfprotokoll\n\n| Schritt | Stand |\n| --- | --- |\n| Aufbau ansehen | offen |\n| Ergebnis festhalten | offen |', { basis: null, kennungWunsch: 'pruefung' });
const s = spawn(process.execPath, [join(WURZEL, 'server.mjs')], { cwd: WURZEL, stdio: 'inherit', env: { ...process.env, PORT: port, ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise'), ENGINE_STAND_ORDNER: join(tmp, 'werkstatt'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_AGENTEN_WURZELN: join(tmp, 'claude'), ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_BEISPIELE_ORDNER: beispiele, AUFNAHMEN_ORDNER: join(tmp, 'aufnahmen'), ENGINE_KONTEN_HEIM: heim, ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), CLAUDE_BIN: join(WURZEL, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(WURZEL, 'tests', 'ersatz-codex.mjs') } });
let endet = false;
const weg = async () => { if (endet) return; endet = true; await serverBeenden(s); rmSync(tmp, { recursive: true, force: true }); };
process.on('SIGINT', weg); process.on('SIGTERM', weg); s.on('exit', weg);

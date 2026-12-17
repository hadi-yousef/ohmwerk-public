// Ersatz für das Programm der Notiz am Wunsch (engine.json → fragen.notiz) in tests/fragen.test.mjs und agent-fenster.test.mjs: schreibt nie echte Notizen.
// Aufruf: node notiz-ersatz.mjs <nr> <text>. Jeder Aufruf kommt als JSON-Zeile in NOTIZ_ERSATZ_LOG. Gibt es die Datei NOTIZ_ERSATZ_FEHLER, antwortet er
// wie ein Dienst ohne Verbindung (Ende 1).
import { appendFileSync, existsSync } from 'node:fs';
const [nr, text] = process.argv.slice(2);
if (process.env.NOTIZ_ERSATZ_LOG) appendFileSync(process.env.NOTIZ_ERSATZ_LOG, JSON.stringify({ nr, text }) + '\n');
if (process.env.NOTIZ_ERSATZ_FEHLER && existsSync(process.env.NOTIZ_ERSATZ_FEHLER)) { console.error('Notiz-Dienst nicht erreichbar (Prüfung)'); process.exit(1); }
console.log('ok');

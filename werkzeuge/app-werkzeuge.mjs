// mit rückfrage in einem klick was copilot besser konnte in unserem werkzeug bringen“.
// Seit Vorlage 0.6.0 kommt die Liste aus dem Verzeichnis aller Aktionen (werkzeuge/aktionen.mjs): dieselben Werkzeuge wie für Agenten von
// außen (MCP-Server „engine“), hier mit den Rechten des Gesprächs. Der MCP-Server „app“ (app-mcp.mjs) holt die Liste beim Agenten-Dienst und gibt jeden
// Aufruf an ihn weiter (werkzeuge/agent.mjs, Wege „werkzeuge“ und „aktion“). Arten (ort):
//   chat   frage_stellen: Rückfrage als Karte im Chat; der Nutzer antwortet mit einem Klick
//   seite  die offene App führt es aus (public/app-werkzeuge.js; eigene der Engine in public/app-werkzeuge-eigen.js)
//   weg    ein Weg des Web-Servers (Lager anlegen, Notiz schreiben …), ausgeführt über den Agenten-Dienst (werkzeuge/aktionen-dienst.mjs)
// Was etwas ändert (aendert), braucht im Chat eine Karte, außer bei „Arbeitet selbst“, „Alles erlauben“ oder „Immer“; in „Nur lesen“ nie. stufe „fragt“
// (löschen, veröffentlichen, senden, hochladen, Geld) hat auf jeder Stufe eine Karte und nie „Immer“. Eigene Werkzeuge: engine.json → aktionen.eigene
// (Fassung 1: agent.werkzeuge, gilt weiter, jetzt auch mit aendert).
import { aktionen } from './aktionen.mjs';

export const SERVER = 'app';   // Claude Code nennt die Werkzeuge mcp__app__<name>, Codex meldet den Server „app“
export const VORSILBE = `mcp__${SERVER}__`;

export function appWerkzeuge(wurzel) {
  const V = aktionen(wurzel);
  if (V.fehler.length) console.error(`App-Werkzeuge: in engine.json übersprungen: ${V.fehler.join('; ')}`);
  return { fehler: V.fehler, finde: V.finde, liste: V.liste, satz: V.satz, stufeVon: V.stufeVon };
}

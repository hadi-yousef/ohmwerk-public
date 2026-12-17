// Modus „Arbeitet selbst“ im Agent-Chat.
// ganze Ordner löschen, Git-Stand verwerfen, etwas nach außen schicken, Systemrechte, Platten, Zugangsdaten. Dazu jedes Werkzeug,
// das die Engine nicht kennt (etwa aus einem MCP-Server). Die Liste ist bewusst kurz: Sie fängt das Teure ab und deutet nicht jeden Befehl.
// Diese Datei hat keine Abhängigkeiten und liegt byte-gleich in der Referenz-Engine.
//   heikel(name, input, { geheim })            → Grund als Text, oder '' (dann geht es ohne Karte)
//   selbstErlaubt(g, name, input, { geheim })  → true, wenn das Gespräch im Modus „selbst“ ist und der Schritt nicht heikel
//   geheim (Einstellung der Engine, kann fehlen): weitere Geheim-Orte, etwa ein Ordner mit Schlüsseln außerhalb des Projekts, als Pfad-Stück wie
//   „.config/app/“ (ein „~/“ davor zählt nicht mit) oder als RegExp. Sie gelten wie die festen Orte (GEHEIM), für Pfade und für Befehle;
//   verkürzen kann eine Engine die festen Orte damit nicht.
const SELBST = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'Agent', 'Task', 'Skill', 'BashOutput', 'KillShell', 'KillBash', 'TaskOutput', 'TaskStop']);
const GEHEIM = /(^|\/)\.(ssh|aws|gnupg)\/|\.(key|pem|p12)$|(^|\/)\.env(\.|$)|(^|\/)(id_rsa|id_ed25519)\b/;
const istGeheim = (s, geheim) => GEHEIM.test(s) || [].concat(geheim ?? []).some((g) => (g instanceof RegExp ? ((g.lastIndex = 0), g.test(s)) : s.includes(String(g).replace(/^~\//, ''))));
const HEIKLE_BEFEHLE = [
  [/(^|[;&|(\s])sudo\s/, 'Systemrechte (sudo)'],
  [/\brm\s+(-[A-Za-z]*[rR][A-Za-z]*|--recursive)(\s|$)/, 'löscht einen ganzen Ordner'],
  [/\bfind\b[^|;&]*\s-delete\b/, 'löscht mit find'],
  [/\bgit\s+(-C\s+\S+\s+)?(push|clean)\b|\bgit\s+(-C\s+\S+\s+)?reset\s+--hard\b|\bgit\s+(-C\s+\S+\s+)?branch\s+-D\b/, 'Git: hochladen oder Stand verwerfen'],
  // ungesicherte Änderungen verwerfen: checkout mit „--“ oder „.“, restore am Arbeitsstand (nicht nur --staged), abgelegte Stände löschen
  [/\bgit\s+(-C\s+\S+\s+)?(checkout\s+([^|;&]*\s)?(--|\.)(\s|$)|restore\b(?![^|;&]*--staged)|restore\b[^|;&]*--worktree|stash\s+(drop|clear)\b)/, 'Git: verwirft ungesicherte Änderungen'],
  [/(^|[;&|(\s])gh\s|\bnetlify\b|\bnpm\s+publish\b|veroeffentlichen\.mjs|\bkollegen\s+--\s+hochladen\b|\bstore\s+--\s+hochladen\b/, 'geht nach außen'],
  [/(^|[;&|(\s])(scp|sftp|rsync|ssh)\s/, 'anderer Rechner'],
  [/\b(diskutil|mkfs|fdisk)\b|\bdd\s+if=/, 'Platten'],
];
const NACH_AUSSEN = /\bcurl\b[^|;&]*(\s-X\s*(POST|PUT|PATCH|DELETE)\b|\s(-d|-F|-T|--data\S*|--form|--upload-file)\s)/i, HIER = /\b(localhost|127\.0\.0\.1|\[::1\])\b/;
export function heikel(name, input = {}, o = {}) {
  if (!SELBST.has(name)) return 'unbekanntes Werkzeug';
  const geheim = o?.geheim;
  if (name === 'Bash') {
    const c = String(input?.command ?? '');
    for (const [muster, grund] of HEIKLE_BEFEHLE) if (muster.test(c)) return grund;
    if (NACH_AUSSEN.test(c) && !HIER.test(c)) return 'schickt Daten nach außen';
    return istGeheim(c, geheim) && /\b(cat|cp|mv|less|head|tail|base64|open)\b/.test(c) ? 'Zugangsdaten' : '';
  }
  const pfad = String(input?.file_path ?? input?.notebook_path ?? '');
  return pfad && istGeheim(pfad, geheim) ? 'Zugangsdaten' : '';
}
export const selbstErlaubt = (g, name, input = {}, o = {}) => g?.modus === 'selbst' && !heikel(name, input, o);

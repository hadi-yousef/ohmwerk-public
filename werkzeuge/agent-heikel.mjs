// Zugangsdaten auch unter Windows-Pfaden erkennen.
// agent-selbst.mjs prüft Pfade nur mit „/“ und nur klein geschrieben:
// Dieser Vorsatz prüft darum jeden Schritt zweimal: wie er ist und gleichwertig umgeschrieben („\“ als „/“, Pfade klein: Windows und macOS
// unterscheiden Groß und Klein bei Dateinamen nicht). Heikel ist, was eine der Prüfungen meldet; strenger als der Kern, nie lockerer.
// Dazu: Der Kern sucht Muster im ganzen Text. Andere Schreibweisen gingen durch:
// rm -f -r, rm --force --recursive, git --no-pager push, git -c a=b push, git -C a -C b reset --hard, curl -d@datei, xargs -n 1 rm, bash -c "…".
// Der Vorsatz zerlegt den Befehl darum wie die Shell (agent-shell.mjs) und prüft jedes Programm mit seinen Schaltern einzeln, auch in Hüllen.
// Neu heikel: Dateien, die die Rechte der Agenten bestimmen (Einstellungen von Claude Code und Codex im Projekt, der Rechte-Code der Engine):
// Wer sie ändert, könnte sich selbst mehr erlauben (etwa .claude/settings.local.json mit „allow“: dann fragt Claude Code die Engine nicht mehr).
//   heikel(name, input)            → Grund als Text, oder '' (dann geht es ohne Karte)
//   selbstErlaubt(g, name, input)  → true, wenn das Gespräch im Modus „selbst“ ist und der Schritt nicht heikel
//   geheimerPfad(pfad)             → true für Zugangsdaten (auch für Lese-Werkzeuge, agent.mjs)
//   engineSelbst(befehl)           → Grund, wenn ein Befehl den Agent-Chat oder die Karten der Engine selbst anspricht (agent.mjs: Karte auf jeder Stufe)
//   aussen(name, input, wurzel)    → Grund, wenn ein Schritt außerhalb des Projekts schreibt (F-126, agent.mjs: Karte bei „Arbeitet selbst“; unten)
import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer
import { heikel as kern } from './agent-selbst.mjs';
import { befehle, entfalten, ERSETZT, HUELLE, teile as shellTeile } from './agent-shell.mjs';
import nodeFs, { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path, { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

const schraeg = (s) => String(s ?? '').replace(/\\/g, '/');

// ── Riegel oder Vorsicht ──
// Gezählt in allen 150 Gesprächen der Engines am Mac (13.12.2026, ausgabe/agent/*.json): 433 Karten, keine abgelehnt. Seit der Gegenprüfung vom
// 18.11.2026 kamen bei „Arbeitet selbst“ und „Alles erlauben“ 65 Karten, 51 nur aus Vorsicht: Code der Seite in public/ (24), Code im Befehl (14),
// Lesepfade erst beim Ausführen bekannt (7), Lesen außerhalb der freien Ordner oder in einem eingehängten Datenort (3), Ziel unbestimmt (3).
// Ab „Arbeitet selbst“ führt der Agent Programme ohne Karte aus, und was ein Programm tut, sieht diese Prüfung nicht (Grenze bei aussen() unten und
//). Karten, die nur diese Grenze absichern, schützen dort nichts. Darum zwei Arten von Gründen:
//             zeigt und beantwortet), hochladen, Netz und andere Rechner, Git-Stand verwerfen, löschen mit find, eigene Muster der Engine, Arbeitsordner
//             der Shell unbekannt. Karte auf jeder Stufe, wie bisher.
//   Vorsicht  nur Unsicherheit (Ziel oder Wirkung erst beim Ausführen bekannt, Code im Befehl), Lesen außerhalb der freien Orte, übriger Code der Seite
//             in public/. Karte bei „Fragen“ und „Änderungen erlauben“ wie bisher (dort läuft kein Befehl ohne Karte, die Regel schützt wirklich);
//             bei „Arbeitet selbst“ und „Alles erlauben“ keine (agent.mjs, entscheiden).
// Jede Prüfung nennt einen Riegel vor jeder Vorsicht, auch wenn die Vorsicht weiter vorn steht: Sonst verdeckte „python3 - <<'EOF' … EOF; echo x >
// werkzeuge/agent.mjs“ die Rechte-Datei hinter dem Code im Befehl, und ein Verweis außerhalb der freien Orte seinen echten Ort unter ~/.ssh.
export const V = {
  code: 'Interpreter führt Code aus, dessen Zugriffe erst beim Ausführen feststehen',
  eingabe: 'Interpreter ohne Skript-Datei: führt aus, was er als Eingabe bekommt',
  lesepfade: 'Lesepfade erst beim Ausführen bekannt',
  schreibziel: 'Schreibziel erst beim Ausführen bekannt',
  aussen: 'Lesen außerhalb der freien Ordner',
  eingehaengt: 'Eingehängter Datenort',
  wechsel: 'Wechsel in einen Ordner außerhalb der freien Orte',
  seite: `ändert die Rechte der Agenten (Code der Seite in public/: Über sie beantwortet ${N.wer} Karten)`,
  ziel: 'Dateiziel unbestimmt', pfad: 'Dateipfad unbestimmt', ohnePfad: 'Dateipfad fehlt', fremd: 'Fremder Dateipfad',
  suche: 'Unbegrenzte Suche über einen ganzen freien Ordner', muster: 'Suchmuster unbestimmt',
  uebernahme: 'Dateiziele der Übernahme erst beim Ausführen bekannt', textprogramm: 'Zusätzliche Dateizugriffe im Textprogramm',
  eingabetext: 'Änderungsziele stehen im Eingabetext', sqlite: 'Zusätzliche Dateizugriffe in sqlite3', pre: 'Suchprogramm startet ein weiteres Programm',
  baum: 'Verschiebt einen Verzeichnisbaum', kopie: 'Kopierziele erst beim Ausführen bekannt',
};
const VORSICHT = new Set(Object.values(V));
// Inhalt einer installierten Mac-App (Programmordner im Paket eingeschlossen): Schreiben dort ist ein Riegel (dateiRegeln → pruefe)
const APP_INHALT = /\.app\/contents(?:\/|$)/i;
export const APP_GRUND = 'ändert eine installierte App (bricht ihre Signatur, danach scheitert jedes Update)';
export const vorsicht = (grund) => VORSICHT.has(grund);
// Erster Riegel einer Liste von Gründen, sonst die erste Vorsicht, sonst ''
export const vorrang = (gruende) => { const g = gruende.filter(Boolean); return g.find((x) => !vorsicht(x)) ?? g[0] ?? ''; };
// Ordner zählen mit „/“ am Ende (~/.ssh ist wie ~/.ssh/). Dazu Zugangsdaten, die der Kern nicht kennt (Prüfung 16.11.2026): Anmeldungen von Codex, gh,
const GEHEIM_ZUSATZ = /(^|\/)\.codex\/auth\.json$|(^|\/)\.config\/gh\/|(^|\/)\.netrc$|(^|\/)\.git-credentials$|(^|\/)\.docker\/config\.json$|(^|\/)\.npmrc$|(^|\/)\.pypirc$|(^|\/)\.kube\/config$|library\/keychains\/|(^|\/)id_(ecdsa|dsa)\b|\.p8$|(^|\/)\.claude\/\.credentials\.json$|(^|\/)tresor\/|(^|\/)\.config\/engines\/ausweise\//;   // ausweise: Ausweis der Agenten von außen (werkzeuge/ausweis.mjs, Vorlage 0.6.0)
// Weitere Geheim-Orte dieses Rechners: Der Kern kennt nur feste Orte und nimmt weitere als { geheim }. Sie kommen aus einer Datei des
// Rechners, nicht aus engine.json, sonst stünden private Orte im Produkt: ~/.config/engines/geheim.json (anderer Ort: ENGINE_GEHEIM_DATEI), eine JSON-Liste
// von Pfad-Stücken wie "~/.config/beispiel/". Sie gelten wie die festen Orte, für Pfade und Befehle, beim Lesen und Schreiben, auf jeder Stufe; die Datei
// selbst ist eine Rechte-Datei (rechteDatei unten). Fehlt sie, gelten nur die festen Orte. Ist sie kaputt auch, mit einer Meldung auf stderr, einmal je
// Stand der Datei. Stücke, die alles träfen („~/“, „/“) oder keine Zeichenkette sind, zählen nicht und stehen in der Meldung.
export const geheimDatei = () => resolve(heimPfad(process.env.ENGINE_GEHEIM_DATEI || '~/.config/engines/geheim.json'));
let geheimMerk = { schluessel: '', orte: [], fehler: '' };
export function geheimOrte() {
  const d = geheimDatei(); let s = null, code = '';
  try { s = statSync(d); } catch (e) { code = e.code || 'Fehler'; }
  const k = s ? `${d}:${s.mtimeMs}:${s.size}` : `${d}:${code}`;
  if (geheimMerk.schluessel === k) return geheimMerk;
  let orte = [], fehler = '';
  if (!s) { if (code !== 'ENOENT') fehler = `${d} ist nicht lesbar (${code}), es gelten nur die festen Orte`; }
  else try {
    const roh = JSON.parse(readFileSync(d, 'utf8'));
    if (!Array.isArray(roh)) throw new Error('keine JSON-Liste');
    const uebergangen = [];
    for (const x of roh) { const t = typeof x === 'string' ? schraeg(x.trim()).replace(/^\$\{?HOME\}?(?=\/)/, '~').toLowerCase() : ''; if (!t || /^[~/.]*$/.test(t)) uebergangen.push(JSON.stringify(x)); else orte.push(t); }
    if (uebergangen.length) fehler = `${d}: übergangen ${uebergangen.join(', ')} (gemeint ist ein Pfad-Stück wie "~/.config/beispiel/")`;
  } catch (e) { orte = []; fehler = `${d} ist kaputt (${e.message}), es gelten nur die festen Orte`; }
  if (fehler) console.error(`Geheim-Orte: ${fehler}`);
  return (geheimMerk = { schluessel: k, orte, fehler });
}
const geheim = () => ({ geheim: geheimOrte().orte });
export const geheimerPfad = (p) => !!p && [schraeg(p).toLowerCase(), `${schraeg(p).toLowerCase().replace(/\/+$/, '')}/`].some((x) => kern('Write', { file_path: x }, geheim()) === 'Zugangsdaten' || GEHEIM_ZUSATZ.test(x));
// Rechte der Agenten: Einstellungen von Claude Code und Codex (Projekt und Benutzer), MCP-Liste, Rechte-Code der Engine (dieser Ordner)
// Dazu der eigene Zustand der Engine, aus dem sie Rechte liest: Vorgabe der Rechte (ausgabe/einstellungen.json), Gespräche mit ihrer Stufe (ausgabe/agent/),
// auf „Alles erlauben“ oder änderte fenster.mjs und startete die Engine neu)
// Code der Seite, der Karten zeigt und beantwortet und die Rechte wählt (agent-chat.js, aktionen-live.js), ist Rechte-Datei wie
// fenster.js. Der übrige Code der Seite (F-164) ist nur noch Vorsicht (V.seite).
const RECHTE_DATEI = /(^|\/)\.claude\/(settings[^/]*\.json$|hooks\/)|(^|\/)\.codex\/|(^|\/)\.mcp\.json$|(^|\/)werkzeuge\/(agent[\w-]*\.mjs$|web\.mjs$|fenster[\w-]*\.mjs$|einstellungen\.mjs$|konten\.mjs$|fragen?[\w-]*\.mjs$|riegel\/)|(^|\/)server\.mjs$|(^|\/)public\/(fenster|agent-chat|aktionen-live)\.js$|(^|\/)ausgabe\/(einstellungen\.json$|agent\/|fragen\/)/;
// Dazu die Liste der Geheim-Orte des Rechners (oben): Wer sie leert, nähme den Schutz weg. Am üblichen Ort an ihrem Namen erkannt, am eingestellten
// (ENGINE_GEHEIM_DATEI) am ganzen Pfad; ~ und $HOME vorne zählen wie der Benutzerordner.
const GEHEIM_DATEI_NAME = /(^|\/)\.config\/engines\/geheim\.json$/;
const geheimListe = (p) => { const s = schraeg(p).replace(/^\$\{?HOME\}?(?=\/)/, '~'); if (GEHEIM_DATEI_NAME.test(s.toLowerCase())) return true; try { return resolve(heimPfad(s)).toLowerCase() === geheimDatei().toLowerCase(); } catch { return false; } };
const rechteDatei = (p) => !!p && (RECHTE_DATEI.test(schraeg(p).toLowerCase()) || geheimListe(p));
const RECHTE_BEFEHL = /\.claude\/settings|\.codex[\/\\]|\.mcp\.json/i;
// Bash, das in eine Rechte-Datei schreibt: Umleitung dorthin oder ein Programm, das Dateien schreibt, mit dem Pfad als Wort
const SCHREIBT = new Set(['sed', 'perl', 'tee', 'cp', 'mv', 'ln', 'install', 'rsync', 'dd', 'truncate', 'touch', 'patch', 'ed', 'ex', 'unzip', 'tar', 'ditto', 'rm', 'chmod']);
const nurLesend = (w) => /^g?sed$/.test(name(w[0])) && !w.some((x) => /^-[A-Za-z]*i|^--in-place/.test(x));   // sed ohne -i ändert die Datei nicht; „w datei“ im Skript fragt über sedGreift (unten)
// ziele: Umleitungsziele aus der Zerlegung (agent-shell.mjs), sie kennt auch &>, &>>, >& und >|; das Muster dahinter bleibt für nicht zerlegbare Zeilen
const schreibtNach = (c, liste, ziel, ziele = []) => ziele.some((z) => ziel(z)) || liste.some((w) => SCHREIBT.has(name(w[0])) && !nurLesend(w) && w.slice(1).some(ziel)) || /(^|[^>&\d])>{1,2}\|?\s*(\S+)/g.test(c) && [...c.matchAll(/>{1,2}\|?\s*([^\s;&|]+)/g)].some((m) => ziel(m[1].replace(/^['"]|['"]$/g, '')));
const rechteBash = (c, liste, ziele) => schreibtNach(c, liste, rechteDatei, ziele);
export const schreibtGeheimes = (c, b = befehle(c)) => schreibtNach(String(c ?? ''), b.liste, (p) => geheimerPfad(p) || /(^|\/)\.ssh\/|(^|\/)\.(netrc|git-credentials|npmrc|pypirc)$/i.test(schraeg(p).replace(/^\$\{?HOME\}?(?=\/)/, '~')), b.ziele);
// Orte, die bei jedem Start Code ausführen:
// Startdateien der Shell, LaunchAgents und LaunchDaemons, /etc, Autostart unter Linux, Haken von git, Profile von PowerShell, Autostart-Ordner von Windows.
// Auf jeder Stufe außer „Alles erlauben“ eine Karte. Sonstiges Schreiben außerhalb des Projekts fragt bei „Arbeitet selbst“ über aussen() unten.
const AUTOSTART = /(^|\/)\.(zshrc|zshenv|zprofile|zlogin|zlogout|bashrc|bash_profile|bash_login|bash_logout|profile|kshrc|tcshrc|cshrc)$|(^|\/)\.config\/fish\/(config\.fish|conf\.d\/)|library\/(launchagents|launchdaemons)\/|^\/etc\/|^\/private\/etc\/|(^|\/)\.config\/autostart\/|(^|\/)\.git\/hooks\/|(^|\/)(windows)?powershell\/[^/]*profile\.ps1$|\/start menu\/programs\/startup\//;
const autostart = (p) => !!p && AUTOSTART.test(schraeg(p).toLowerCase().replace(/^~(?=\/)/, ''));
// Befehle, die Autostart einrichten (bei reg schluckt die Zerlegung „\\“, darum currentversion[\\/]?run)
const AUTOSTART_BEFEHL = (w) => { const p = name(w[0]), r = w.slice(1).map((x) => String(x).toLowerCase());
  return (p === 'crontab' && !r.includes('-l')) || (p === 'launchctl' && /^(load|bootstrap|enable|submit)$/.test(r[0] ?? '')) || (p === 'schtasks' && r.includes('/create'))
    || (p === 'reg' && r[0] === 'add' && r.some((x) => /currentversion[\\/]?run/.test(x))) || (p === 'git' && r.includes('config') && r.some((x) => x === 'core.hookspath')); };
// Der Agent-Chat der Engine und die Karten (Wahlkarten) über Web-Server oder Socket des Agenten-Dienstes
const ENGINE_API = /\/api\/app\/(agent|fragen|agenten|einstellungen|neustart|fenster)\b|dienst\.sock\b|engine-dienst-|\\pipe\\engine-dienst/i;
export const engineSelbst = (befehl) => (ENGINE_API.test(String(befehl ?? '')) ? 'spricht den Agent-Chat oder die Karten der Engine selbst an' : '');

const name = (w) => String(w ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
const HIER = /\b(localhost|127\.0\.0\.1|\[::1\])\b/;
// Schalter von git vor dem Unterbefehl, die einen Wert als eigenes Wort haben
const GIT_WERT = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--super-prefix', '--list-cmds']);
function befehlHeikel(w) {
  const p = name(w[0]), rest = w.slice(1), bis = rest.indexOf('--'), schalter = (bis < 0 ? rest : rest.slice(0, bis)).filter((x) => x.startsWith('-'));
  // Teil aus $( ) oder Backticks (Wert erst beim Ausführen bekannt): als Programm immer fragen; bei riskanten Programmen, wo er Schalter oder Unterbefehl sein kann
  const ersetzt = (x) => x.includes(ERSETZT);
  if (ersetzt(String(w[0]).split('/').pop())) return 'Programm aus $( ), erst beim Ausführen bekannt';   // "$(dirname "$0")/x.sh" ist x.sh
  if (['rm', 'sudo', 'doas', 'su', 'dd', 'ssh', 'scp', 'rsync', 'curl', 'wget', 'nc', 'security', 'diskutil'].includes(p) && rest.some(ersetzt)) return 'Teil des Befehls aus $( ), erst beim Ausführen bekannt';
  if (p === 'git') { const i = rest.findIndex((x) => !x.startsWith('-')); if (rest.slice(0, i + 1).some(ersetzt) || (/^(push|clean|reset|branch|checkout|restore|stash|switch|worktree|update-ref)$/.test(rest[i] ?? '') && rest.some(ersetzt))) return 'Teil des Befehls aus $( ), erst beim Ausführen bekannt'; }
  // $x als Programm: Zuweisungen aus derselben Zeile setzt befehle() ein (x=rm; $x -rf → rm -rf); unbekannte Variablen fragen nicht (26 Karten
  // in echten Gesprächen für $B, $PY …)
  if (['sudo', 'doas', 'su', 'pkexec', 'runas'].includes(p)) return 'Systemrechte (sudo)';   // auch /usr/bin/sudo, ohne Leerzeichen davor
  if (p === 'security' && /^(find-(generic|internet)-password|dump-keychain|export)$/.test(rest[0] ?? '')) return 'Zugangsdaten';   // Schlüsselbund
  if (['nc', 'ncat', 'netcat', 'socat', 'telnet'].includes(p)) return 'Verbindung ins Netz';
  if (p === 'wget' && rest.some((x) => /^--(post-data|post-file|body-data|body-file|method=(post|put|patch|delete))/i.test(x))) return 'schickt Daten nach außen';
  if (/^(node|bun|deno)$/.test(p) && /(^|\/)frage\.mjs$/.test(rest.find((x) => !x.startsWith('-')) ?? '') && rest.includes('antwort')) return `trägt eine Antwort ${N.nach} auf eine Wahlkarte ein`;
  if (p === 'rm' && schalter.some((x) => /^-[A-Za-z]*[rR]/.test(x) || x === '--recursive')) return 'löscht einen ganzen Ordner';
  if (p === 'find' && rest.includes('-delete')) return 'löscht mit find';
  if (p === 'git') {
    let r = rest; while (r.length && r[0].startsWith('-')) r = r.slice(GIT_WERT.has(r[0]) ? 2 : 1);
    const [sub, ...a] = r;
    if (sub === 'push' || sub === 'clean') return 'Git: hochladen oder Stand verwerfen';
    if (sub === 'reset' && a.includes('--hard')) return 'Git: hochladen oder Stand verwerfen';
    if (sub === 'branch' && (a.some((x) => /^-[A-Za-z]*D/.test(x) || /^-[A-Za-z]*(d[A-Za-z]*f|f[A-Za-z]*d)/.test(x)) || ((a.some((x) => /^-[A-Za-z]*d/.test(x)) || a.includes('--delete')) && a.some((x) => /^-[A-Za-z]*f/.test(x) || x === '--force')))) return 'Git: hochladen oder Stand verwerfen';
    if (sub === 'switch' && a.some((x) => /^(-f|--force|--discard-changes)$/.test(x))) return 'Git: verwirft ungesicherte Änderungen';
    if (sub === 'worktree' && a[0] === 'remove' && a.some((x) => /^(-f|--force)$/.test(x))) return 'Git: verwirft ungesicherte Änderungen';
    if (sub === 'update-ref' && a.includes('-d')) return 'Git: hochladen oder Stand verwerfen';
    if (sub === 'checkout' && (a.includes('--') || a.includes('.') || a.includes('-f') || a.includes('--force'))) return 'Git: verwirft ungesicherte Änderungen';
    if (sub === 'restore' && (!(a.includes('--staged') || a.includes('-S')) || a.includes('--worktree') || a.includes('-W'))) return 'Git: verwirft ungesicherte Änderungen';
    if (sub === 'stash' && (a[0] === 'drop' || a[0] === 'clear')) return 'Git: verwirft ungesicherte Änderungen';
  }
  if (p === 'curl' && !HIER.test(rest.join(' '))
    && rest.some((x, i) => /^-[A-Za-z]*[dFT]/.test(x) || /^--(data|form|upload-file|json)/.test(x) || (/^(-X|--request)$/.test(x) && /^(POST|PUT|PATCH|DELETE)$/i.test(rest[i + 1] ?? '')) || /^(-X|--request=)(POST|PUT|PATCH|DELETE)$/i.test(x))) return 'schickt Daten nach außen';
  return '';
}

// Lesen und Kopieren unter Windows (cmd und PowerShell); der Kern kennt nur cat, cp, mv, less, head, tail, base64, open
const WIN_LESEN = /(^|[\s;&|("'`])(type|copy|xcopy|robocopy|move|more|ren|rename|del|erase|certutil|get-content|gc|set-content|sc|add-content|copy-item|cpi|move-item|mi|remove-item|ri|out-file)(\.exe)?\s/i;
const teile = (c) => c.split(/[\s;&|()<>=,]+/).map((t) => t.replace(/^['"`]+|['"`]+$/g, '')).filter(Boolean);

// Schlüssel-Pfad im Befehl (auch groß geschrieben oder mit „\“) und ein Befehl, der liest oder kopiert. Eigene Prüfung, weil agent.mjs Zugangsdaten
// auf jeder Stufe fragt, auch wenn heikel() zuerst einen anderen Grund meldet (sudo cat ~/.ssh/…)
const INTERPRETER = /^(python3?|node|bun|deno|ruby|perl|sh|bash|zsh|osascript)$/;
export const liestGeheimes = (befehl) => {
  const c = String(befehl ?? ''), b = befehle(c);
  for (const w of b.liste) {
    // Hüllen (timeout 30 python3 skript …) und cd: der Befehl dahinter steht selbst in der Liste; cd in einen Ordner liest nichts
    if (HUELLE.has(name(w[0])) || ['cd', 'pushd'].includes(name(w[0])) || /^(-|\d)/.test(w[0])) continue;   // dazu Teillisten hinter Hüllen, die mit Schalter oder Zahl beginnen (timeout 60 …)
    let rest = w.slice(1);
    if (INTERPRETER.test(name(w[0]))) { const i = rest.findIndex((x) => !x.startsWith('-')); if (i >= 0) rest = [...rest.slice(0, i), ...rest.slice(i + 1)]; }
    if (rest.some((x) => geheimerPfad(x) || teile(x).some(geheimerPfad) || x.split(':').some(geheimerPfad))) return true;   // auch -f~/.ssh/x, --datei=~/.ssh/x und HEAD:.env (git show)
  }
  // Windows-Pfade: Die Shell-Zerlegung schluckt „\“; darum auch die Wörter des rohen Textes, mit einem lesenden Befehl
  if (/[A-Za-z]:\\|\\[\w.-]+\\|%\w+%\\/.test(c) && (teile(c).some(geheimerPfad) || teile(schraeg(c)).some(geheimerPfad)) && (WIN_LESEN.test(c) || /\b(cat|cp|mv|less|head|tail|base64|open|sort|cut|grep|xxd|strings)\b/i.test(c))) return true;
  return b.versteckt && (kern('Bash', { command: c }, geheim()) === 'Zugangsdaten' || kern('Bash', { command: schraeg(c) }, geheim()) === 'Zugangsdaten');
};
// Werkzeuge des Motors, die nichts ändern und nichts nach außen schicken; der Kern kennt sie nicht und fragte („unbekanntes Werkzeug“)
const HARMLOS = new Set(['Monitor', 'SendMessage', 'ListAgents', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'ToolSearch', 'TodoWrite', 'EnterPlanMode']);
// Gründe des Kerns, die der Vorsatz genauer prüft. Gezählt in echten
// Pfad und das Wort tail irgendwo im Befehl standen; gh pr view galt als „geht nach außen“.
const GENAUER = new Set(['Zugangsdaten', 'geht nach außen']);
const GH_LESEN = /^(view|list|status|diff|checks|search|browse--no|--help)$/;
function nachAussen(liste) {
  for (const w of liste) {
    const p = name(w[0]), r = w.slice(1);
    if (p === 'gh') {
      const [g, u] = r.filter((x) => !x.startsWith('-'));
      if (g === 'api' ? r.some((x, i) => /^(-X|--method)$/.test(x) && !/^get$/i.test(r[i + 1] ?? '') || /^(-f|-F|--field|--raw-field|--input)$/.test(x) || /^--method=(?!get)/i.test(x)) : !(GH_LESEN.test(u ?? '') || ['status', 'auth', 'help', 'version', '--version'].includes(g))) return true;
    }
    if (p === 'netlify' || (p === 'npm' && r[0] === 'publish') || r.some((x) => /veroeffentlichen\.mjs$/.test(x)) || ((p === 'kollegen' || p === 'store') && r.includes('hochladen'))) return true;
  }
  return false;
}
export function heikel(name, input = {}) {
  if (name !== 'Bash') {
    const grund = kern(name, input, geheim());
    if (grund === 'unbekanntes Werkzeug' && HARMLOS.has(name)) return '';
    if (grund) return grund;
    const pfad = input?.file_path ?? input?.notebook_path;
    if (geheimerPfad(pfad)) return 'Zugangsdaten';
    if (autostart(pfad)) return 'ändert, was bei jedem Start läuft';
    return rechteDatei(pfad) ? 'ändert die Rechte der Agenten' : '';
  }
  const c = String(input?.command ?? ''), b = befehle(c);
  if (b.zuViel) return 'zu verschachtelt, um es sicher zu prüfen';
  // Der Kern auf jeder Zeile, die wirklich läuft (Heredoc-Text und Text in $( ) zählen nicht als Befehl), dazu mit „\“ als „/“; ist die Zeile nicht
  // zu trennen, auf dem ganzen Text. Zugangsdaten und „geht nach außen“ prüft der Vorsatz unten genauer.
  const zeilen = entfalten(c) ?? [c];
  for (const z of zeilen) for (const t of new Set([z, schraeg(z)])) { const g = kern(name, { ...input, command: t }, geheim()); if (g && !(GENAUER.has(g) && !b.versteckt)) return g; }
  // Jeder einfache Befehl einzeln, auch in Hüllen
  for (const w of b.liste) { const g = befehlHeikel(w); if (g) return g; const k = kern(name, { ...input, command: w.join(' ') }, geheim()); if (k && !GENAUER.has(k)) return k; }
  // Nicht zu trennen ($( ) ohne Ende, offenes Anführungszeichen) mit einem Programm, das löschen, hochladen oder Rechte holen kann: lieber fragen
  if (b.versteckt && /(^|[\s;&|(`'"])(rm|rmdir|git\s+(push|clean|reset|branch|checkout|restore|stash)|curl|wget|sudo|doas|su|scp|rsync|ssh|nc|dd|diskutil|security)(\s|$)/.test(c)) return 'versteckter Befehl, der löschen, hochladen oder Rechte holen kann';
  if (zeilen.some((z) => /\|\s*(sh|bash|zsh|dash|ksh|python3?|node|perl|ruby|osascript)(\s+-[A-Za-z]+)*\s*($|[;&|)])/.test(z))) return 'führt Text als Befehl aus (… | sh)';
  if (schreibtNach(c, b.liste, autostart, b.ziele) || b.liste.some(AUTOSTART_BEFEHL)) return 'ändert, was bei jedem Start läuft';
  // Umleitung auf Zugangsdaten: echo x >> ~/.ssh/authorized_keys trug einen eigenen Schlüssel ein, ohne Karte
  if (schreibtGeheimes(c, b)) return 'Zugangsdaten';
  if (RECHTE_BEFEHL.test(c) || rechteBash(c, b.liste, b.ziele)) return 'Rechte der Agenten (Einstellungen von Claude Code oder Codex, Rechte und Zustand der Engine)';
  if (liestGeheimes(c)) return 'Zugangsdaten';
  return nachAussen(b.liste) ? 'geht nach außen' : '';
}
export const selbstErlaubt = (g, name, input = {}) => g?.modus === 'selbst' && !heikel(name, input);

// auf die Frage, ob „Arbeitet selbst“ außerhalb des Projekts nur mit Karte schreiben darf). Im Modus „Arbeitet selbst“ fragt jedes Schreiben
// außerhalb des Projektordners. Als Projekt zählen nur:
//   · der Projektordner (wurzel),
//   · der Datenordner der Engine (ENGINE_DATEN, werkzeuge/stand.mjs): dort liegt bei der Mac-App und unter Windows, was sonst in ausgabe/ läge,
//   · der eigene Datenordner der Engine nach Art des Systems, auch ohne ENGINE_DATEN (eigeneDaten unten: Mac ~/Library/Application Support/<Name>,
//     Windows %APPDATA%\<Name>, sonst $XDG_DATA_HOME oder ~/.local/share/<Name>). Teilen Mac-App und Projekt ein Lager, verweisen lager/, ausgabe/,
//     assets/ und lernen/ im Projekt dorthin (Ohmwerk). Ohne diesen Punkt galt Schreiben nach ausgabe/ im Projekt als „außerhalb“,
//     sobald ENGINE_DATEN fehlte: Pflichtprüfung und Agenten im Projektordner (16.12.2026, vier Tests rot). Nur genau dieser Ordner, kein anderes Ziel,
//   · die Temp-Ordner (os.tmpdir(), /tmp, /private/tmp): Notizzettel der Agenten (Scratchpad von Claude Code), werden geleert, führen beim Start nichts aus,
//   · Geräte (/dev/null, /dev/stdout, /dev/stderr, /dev/tty, /dev/fd/N, NUL).
// Pfade zählen nach dem echten Ort (Verknüpfungen aufgelöst: ein Link im Projekt auf ~/.zshrc ist außen). Heikles (Zugangsdaten, Rechte, Autostart)
// bleibt heikel, auch im Projekt und im Temp-Ordner. Grenze: Was ein Interpreter selbst schreibt (python3 -c "open('/x','w')", node -e …), sieht diese
// Prüfung nicht; sie liest nur Shell-Umleitungen und Programme, die Dateien schreiben.
//   aussen(name, input, wurzel, { daten, heim }) → Grund als Text, oder '' (alles, was geschrieben wird, liegt im Projekt); heim nur für Tests

const GERAET = /^(\/dev\/(null|stdout|stderr|tty|fd\/\d+)|nul|con)$/i;
const WIN = process.platform === 'win32';
const klein = (p) => (WIN ? p.toLowerCase() : p);
// Echter Ort: der tiefste Ordner, den es gibt, mit aufgelösten Verknüpfungen, dahinter der Rest
function echterOrt(p) {
  const rest = []; let d = p;
  for (let i = 0; i < 256; i++) {
    try { return join(realpathSync.native(d), ...rest.reverse()); } catch { const o = dirname(d); if (o === d) return p; rest.push(basename(d)); d = o; }
  }
  return p;
}
const unter = (o, p) => { const r = relative(klein(o), klein(p)); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
// Eigener Datenordner der Engine nach Art des Systems, wie ihn die Mac-Hülle als ENGINE_DATEN setzt (app/Sources/Engine/main.swift:
// Application Support/<Name>). Name aus engine.json; fehlt sie oder ist der Name kein einfacher Ordnername, gibt es keinen. null: keiner.
export function eigeneDaten(wurzel, heim = homedir(), umgebung = process.env, plattform = process.platform) {
  let name;
  try { name = String(JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).name ?? ''); } catch { return null; }
  if (!name || /[\\/:]/.test(name) || name === '.' || name === '..') return null;
  if (plattform === 'darwin') return join(heim, 'Library', 'Application Support', name);
  if (plattform === 'win32') return join(umgebung.APPDATA || join(heim, 'AppData', 'Roaming'), name);
  return join(umgebung.XDG_DATA_HOME || join(heim, '.local', 'share'), name);
}
export function innenOrte(wurzel, daten = process.env.ENGINE_DATEN, { heim } = {}) {
  const roh = [wurzel, daten, eigeneDaten(wurzel, heim), tmpdir(), ...(WIN ? [] : ['/tmp', '/private/tmp'])].filter(Boolean).map((x) => resolve(String(x)));
  return [...new Set([...roh, ...roh.map(echterOrt)])];
}
const drinnen = (p, orte) => GERAET.test(p) || [resolve(p), echterOrt(resolve(p))].every((x) => orte.some((o) => unter(o, x)));

// Ein Wort der Shell als Pfad: ~ und bekannte Variablen eingesetzt; null, wenn der Wert erst beim Ausführen feststeht ($X, $( ))
function wortPfad(w, werte, wurzel) {
  let s = String(w);
  if (s.includes(ERSETZT)) return null;
  // bis zu fünf Runden: der Wert einer Variablen darf selbst $HOME oder eine frühere Variable nennen (H=$HOME; nl $H/privat/x)
  for (let runde = 0; runde < 5 && s.includes('$'); runde++) {
    const vor = s;
    s = s.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (m, v) => (v === 'HOME' ? homedir() : v === 'TMPDIR' ? tmpdir() : v === 'PWD' ? wurzel : Object.hasOwn(werte, v) ? String(werte[v]) : m));
    if (s === vor) break;
  }
  if (s.includes(ERSETZT)) return null;
  s = s.replace(/^~(?=$|[\\/])/, homedir())
    .replace(/%(USERPROFILE|HOMEPATH)%|\$env:(USERPROFILE|HOME)\b/gi, homedir()).replace(/%(TEMP|TMP)%|\$env:(TEMP|TMP)\b/gi, tmpdir());
  if (/\$|%\w+%/.test(s)) return null;
  return s;
}
const ohneSchalter = (r) => r.filter((x) => !x.startsWith('-') && !/^[A-Za-z_]\w*=/.test(x));
const wertVon = (r, kurz, lang) => { const aus = []; r.forEach((x, i) => { if (kurz.includes(x) || lang.includes(x)) aus.push(r[i + 1]); for (const l of lang) if (x.startsWith(`${l}=`)) aus.push(x.slice(l.length + 1)); }); return aus.filter((x) => x != null); };
// Programme, deren Pfad-Wörter alle geschrieben werden
const ALLE = new Set(['tee', 'touch', 'truncate', 'rm', 'rmdir', 'unlink', 'mkdir', 'chmod', 'chown', 'chgrp', 'chflags', 'shred', 'xattr', 'setfile', 'patch', 'ln', 'plutil', 'mkfifo',
  'out-file', 'set-content', 'add-content', 'new-item', 'ni', 'copy-item', 'cpi', 'move-item', 'mi', 'remove-item', 'ri', 'rename-item', 'rni', 'del', 'erase', 'copy', 'move', 'xcopy', 'robocopy', 'md', 'rd', 'ren', 'rename']);
const ZIEL_LETZT = new Set(['cp', 'mv', 'install', 'ditto', 'rsync', 'gcp', 'gmv']);   // das letzte Wort (oder -t) ist das Ziel; die Quellen werden nur gelesen
const GIT_LESEN = /^(status|log|diff|show|rev-parse|ls-files|ls-tree|blame|describe|grep|shortlog|cat-file|reflog|help|version|whatchanged|cherry)$/;
// Was ein Befehl schreibt: { ziele: [Wörter], grund } (grund: schreibt sicher außen, etwa global installieren)
function schreibZiele(w) {
  const p = name(w[0]), r = w.slice(1);
  if (ALLE.has(p)) return { ziele: ohneSchalter(r) };
  if ((p === 'sed' || p === 'gsed' || p === 'perl') && r.some((x) => /^-[A-Za-z]*i/.test(x) || x.startsWith('--in-place'))) return { ziele: ohneSchalter(r) };
  if (ZIEL_LETZT.has(p)) { const t = wertVon(r, ['-t'], ['--target-directory']); return { ziele: t.length ? t : ohneSchalter(r).slice(-1) }; }
  if (p === 'dd') return { ziele: r.filter((x) => x.startsWith('of=')).map((x) => x.slice(3)) };
  // Lese-Programme mit Ausgabe-Datei (Gegenprüfung 18.11.2026): sort -o, uniq ein aus, xxd ein aus, base64 -o, less -o, script datei, flock datei
  if (p === 'sort') return { ziele: [...wertVon(r, ['-o'], ['--output']), ...r.filter((x) => /^-o./.test(x)).map((x) => x.slice(2))] };
  if (p === 'uniq' || p === 'xxd') return { ziele: ohneSchalter(r).slice(1, 2) };
  if (p === 'base64') return { ziele: wertVon(r, ['-o'], ['--output']) };
  if (p === 'less') return { ziele: wertVon(r, ['-o', '-O'], ['--log-file', '--LOG-FILE']) };
  if (p === 'script' || p === 'flock') return { ziele: ohneSchalter(r).slice(0, 1) };
  if (p === 'tar' || p === 'bsdtar' || p === 'gtar') {
    const erst = r[0] ?? '', anlegen = r.some((x) => /^--(create|append|update)$/.test(x)) || /^-?[A-Za-z]*[cruA]/.test(erst) && !/^--/.test(erst);
    const f = []; r.forEach((x, i) => { if (/^-?[A-Za-z]+$/.test(x) && (i === 0 || x.startsWith('-')) && x.includes('f')) f.push(r[i + 1]); });
    return { ziele: [...wertVon(r, ['-C'], ['--directory']), ...(anlegen ? [...f, ...wertVon(r, [], ['--file'])] : [])].filter(Boolean) };
  }
  if (p === 'unzip') return { ziele: wertVon(r, ['-d'], []) };
  if (p === 'curl') return { ziele: wertVon(r, ['-o', '--output'], ['--output', '--output-dir']) };
  if (p === 'wget') return { ziele: wertVon(r, ['-O', '-P', '-o'], ['--output-document', '--directory-prefix', '--output-file']) };
  if (p === 'git') {
    const orte = []; let i = 0;
    for (; i < r.length && r[i].startsWith('-'); i++) { if (['-C', '--git-dir', '--work-tree'].includes(r[i])) orte.push(r[++i]); else if (/^--(git-dir|work-tree)=/.test(r[i])) orte.push(r[i].split('=')[1]); else if (['-c', '--namespace', '--config-env'].includes(r[i])) i++; }
    const sub = r[i] ?? '', a = r.slice(i + 1), frei = ohneSchalter(a);
    if (GIT_LESEN.test(sub) || !sub) return { ziele: [] };
    return { ziele: [...orte, ...(sub === 'clone' && frei.length > 1 ? frei.slice(-1) : []), ...(sub === 'init' ? frei.slice(0, 1) : []), ...(sub === 'worktree' && a[0] === 'add' ? frei.slice(1, 2) : []), ...(sub === 'mv' || sub === 'rm' ? frei : [])] };
  }
  if (/^(npm|pnpm|yarn|bun)$/.test(p) && (r.includes('-g') || r.includes('--global') || (p === 'yarn' && r[0] === 'global') || (p === 'npm' && r[0] === 'link' && r.length === 1))) return { ziele: [], grund: 'installiert für den ganzen Rechner' };
  if (p === 'brew' && /^(install|uninstall|remove|rm|upgrade|reinstall|link|unlink|tap|untap|services|cleanup|autoremove|pin|unpin)$/.test(r[0] ?? '')) return { ziele: [], grund: 'installiert für den ganzen Rechner' };
  if (/^(pipx|cargo|gem|go)$/.test(p) && /^(install|uninstall|inject|upgrade|reinstall)$/.test(r[0] ?? '')) return { ziele: [], grund: 'installiert für den ganzen Rechner' };
  if (/^pip3?(\.\d+)?$/.test(p) && /^(install|uninstall)$/.test(r[0] ?? '') && r.some((x) => x === '--user' || x === '--break-system-packages')) return { ziele: [], grund: 'installiert für den ganzen Rechner' };
  if (/^pip3?(\.\d+)?$/.test(p)) return { ziele: wertVon(r, ['-t'], ['--target', '--prefix', '--root']) };
  if (p === 'defaults' && /^(write|delete|import|rename)$/.test(r[0] ?? '')) return { ziele: [], grund: 'ändert Einstellungen des Rechners' };
  return { ziele: [] };
}
const ZIEL_GRUND = (p) => `schreibt außerhalb des Projekts (${p})`;
export function aussen(werkzeug, input = {}, wurzel, { daten = process.env.ENGINE_DATEN, heim } = {}) {
  if (!wurzel) return '';
  const orte = innenOrte(wurzel, daten, { heim });
  if (werkzeug !== 'Bash') {
    const p = input?.file_path ?? input?.notebook_path;
    if (!p) return '';
    const abs = resolve(wurzel, String(p).replace(/^~(?=$|[\\/])/, homedir()));
    return drinnen(abs, orte) ? '' : ZIEL_GRUND(String(p));
  }
  const c = String(input?.command ?? ''), b = befehle(c);
  if (b.zuViel) return 'zu verschachtelt, um zu sehen, wohin es schreibt';
  // Arbeitsordner der Wörter: das Projekt und jeder Ordner, in den der Befehl wechselt (cd ~/x && echo > a schreibt nach ~/x/a); null: erst beim Ausführen bekannt
  const basen = [wurzel];
  for (const w of b.liste) if (['cd', 'pushd', 'set-location', 'sl', 'chdir'].includes(name(w[0]))) {
    const z = ohneSchalter(w.slice(1))[0]; const p = z === undefined ? homedir() : z === '-' ? null : wortPfad(z, b.werte, wurzel);
    basen.push(p == null ? null : resolve(wurzel, p));
  }
  const ziele = [...b.ziele], gruende = [];
  for (const w of b.liste) { const s = schreibZiele(w); if (s.grund) gruende.push(s.grund); ziele.push(...s.ziele); }
  if (gruende.length) return gruende[0];
  for (const z of ziele) {
    if (/^&?\d*-?$/.test(z) || GERAET.test(z)) continue;
    const p = wortPfad(z, b.werte, wurzel);
    if (p == null) return ZIEL_GRUND(`${z}, erst beim Ausführen bekannt`);
    if (GERAET.test(p)) continue;
    // Laufwerk (C:\…; die Shell-Zerlegung schluckt „\“, dann steht C:Users… da): außen, außer unter Windows sicher im Projekt oder im Temp-Ordner.
    // dem rohen Text zurück (nativesZiel), bevor er gegen die freien Orte geprüft wird.
    if (/^[A-Za-z]:/.test(p)) { const nativ = /^[A-Za-z]:[\\/]/.test(p) ? p : nativesZiel(p, c); if (WIN && nativ && drinnen(nativ, orte)) continue; return ZIEL_GRUND(z); }
    const absolut = isAbsolute(p);
    if (!absolut && basen.includes(null)) return ZIEL_GRUND(`${z}, Ordner erst beim Ausführen bekannt`);
    for (const basis of absolut ? [wurzel] : basen) if (!drinnen(resolve(basis, p), orte)) return ZIEL_GRUND(z);
  }
  // Nicht sicher zu zerlegen (offenes Anführungszeichen, $( ) ohne Ende) und es wird umgeleitet oder geschrieben: lieber fragen
  if (b.versteckt && (/>/.test(c) || b.liste.some((w) => schreibZiele(w).ziele.length))) return 'nicht sicher zu sehen, wohin es schreibt';
  return '';
}

// Engere Regeln gelten vor der Rechte-Stufe und vor gespeicherten Freigaben.
// Gegenprüfung am 18.11.2026 (zweites Modell nach dem Bau): 26 Umwege geschlossen und Rückschritte bei harmlosen Befehlen behoben.
// Was die Prüfung fand und wie es nachzustellen ist, steht in docs/ANGLEICHEN.md („Nachtrag Sicherheit“) und in tests/agent-gegenpruefung.test.mjs.
// „token“ nur als Zugangs-Token: tokens.css, tokens.json (Design-Tokens), tokenizer.json und special_tokens_map.json (KI-Modelle) sind keine Zugangsdaten
// (gezählt am 18.11.2026 in den Projekten: 40 von 41 Treffern des alten Musters waren solche Dateien; jede brauchte auf jeder Stufe eine Karte).
const GEHEIM_NAME = /(?:^|\/)(?:\.env[^/]*|id_(?:rsa|ed25519)[^/]*|netz\.lokal\.json|\.?token(?:\.[a-z0-9]+)?|[^/]*(?:api|auth|access|refresh|bearer|oauth|session|github|gh|npm|bot|login|zugang|zugangs)[-_.]?tokens?(?![a-z])[^/]*|[^/]*(?:secret|credential|passwort|password|passwd)[^/]*|[^/]*\.(?:pem|key|p12|keychain[^/]*))(?:\/|$)/i;
const PROFIL = /(?:^|\/)(?:login data|cookies|places\.sqlite|web data|history|(?:\.zsh|\.bash|\.python)_history|browser-profil[e]?|tresor)(?:\/|$)|\/(?:google\/chrome|chromium|firefox\/profiles|microsoft edge\/user data|brave-browser)(?:\/|$)/i;
const sucheGeheim = s => geheimerPfad(s) || GEHEIM_NAME.test(schraeg(s)) || PROFIL.test(schraeg(s)) || /BEGIN (?:OPENSSH|[\w ]*PRIVATE) KEY|BEGIN OPENSSH|PRIVATE KEY/i.test(s);
const RECHTE_MEHR = /(?:^|\/)(?:engine\.json|agents\.md|claude\.md|\.git\/(?:hooks|config)|\.githooks|\.husky|\.claude|\.codex|werkzeuge\/(?:(?:schutz|plattform|stand|app-werkzeuge|app-mcp|dienst-adresse)\.mjs|riegel)|ausgabe\/(?:agent|fragen))(?:\/|$)/i;
const HIER_LESEN = new Set(['cat', 'head', 'tail', 'sed', 'gsed', 'awk', 'gawk', 'grep', 'egrep', 'fgrep', 'rg', 'find', 'tar', 'bsdtar', 'gtar', 'cp', 'mv', 'rsync', 'ditto', 'sqlite3', 'ls', 'du', 'wc', 'sort', 'cut', 'uniq', 'file', 'stat', 'less', 'more', 'base64', 'xxd', 'strings', 'diff', 'cmp', 'dd', 'type', 'copy', 'get-content', 'open', 'source', '.']);
const adresseImText = /^(?:https?|wss?):\/\//i;
const heimPfad = p => schraeg(p).replace(/^~(?=\/|$)/, homedir());
// Auch ein Verweis auf eine noch fehlende Datei hat ein Ziel. Bei Lesefehlern
// und Verweisschleifen bleibt das Ziel unbekannt und der Aufruf braucht eine Karte.
function regelOrt(p, tiefe = 0) {
  if (tiefe > 64) return null;
  try { return realpathSync.native(p); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return null; }
  const eltern = dirname(p);
  if (eltern === p) return null;
  try {
    if (lstatSync(p).isSymbolicLink()) return regelOrt(resolve(eltern, readlinkSync(p)), tiefe + 1);
  } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return null; }
  const ort = regelOrt(eltern, tiefe + 1);
  return ort && join(ort, basename(p));
}
const pfadPaar = p => [p, regelOrt(p)];
// Frühe Node-22-Ausgaben kennen matchesGlob noch nicht. In diesem Fall den
// gesamten festen Präfix schützen, damit ein Muster dort nie durchfällt.
function musterTrifft(rel, muster) {
  if (rel === muster || rel.startsWith(muster + '/')) return true;
  if (path.matchesGlob) return path.matchesGlob(rel, muster);
  const i = muster.search(/[?*\[{}()!]/);
  return i >= 0 && rel.startsWith(muster.slice(0, i));
}
const globSync = nodeFs.globSync;   // fehlt in frühen Ausgaben von Node 22: dann braucht jedes Muster der Shell eine Karte
const musterListe = x => Array.isArray(x) ? x.filter(p => typeof p === 'string' && p.trim()) : [];
const istOrdner = p => { try { return lstatSync(p).isDirectory(); } catch { return false; } };

// Ein vollständig zitierter Heredoc mit einer reinen Zahlenausgabe liest nur
// seinen mitgelieferten Text. Keine Shell-Ersetzung, keine Aufrufe im Ausdruck.
function reineAusgabe(command, programm) {
  // Nur ein einzelner Aufruf ohne weitere Shell-Befehle und mit wörtlichem Text.
  const doc = /^([^<\n]+)\s+<<'([A-Za-z_]\w*)'\n([\s\S]+)\n\2$/.exec(command);
  if (!doc) return false;
  const kopf = /^(?:[\w./-]+|\$\(which [\w.-]+\))\s+-$/.test(doc[1].trim());
  if (!kopf || !/^(?:node|python3?)$/.test(programm)) return false;
  // Variablen dürfen nur auf zuvor gelesene Literale verweisen. Keine Aufrufe,
  // Eigenschaften, Importe, Escape-Sequenzen oder berechneten Ausdrücke.
  const namen = new Set();
  const literal = x => /^(?:-?\d+(?:\.\d+)?|"[^"\\]*"|'[^'\\]*'|`\$\{-?\d+\}`)$/.test(x) || namen.has(x);
  for (const zeile of doc[3].split(/[;\n]/).map(z => z.trim()).filter(Boolean)) {
    const def = /^(?:const |let |var )?([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(zeile);
    if (def && literal(def[2])) { namen.add(def[1]); continue; }
    const aus = /^(console\.log|print)\(\s*(.*?)\s*\)$/.exec(zeile);
    if (!aus || aus[1] !== (programm === 'node' ? 'console.log' : 'print') || !literal(aus[2])) return false;
  }
  return true;
}

// ── Gegenprüfung: Bausteine der Bash-Regel ──
// sed-Skript lesen: true, wenn es Dateien liest oder schreibt (r, R, w, W, e, s///w, s///e) oder nicht sicher zu lesen ist.
// Vorher suchte ein Muster nach „w “ hinter Leerzeichen, „;“ oder „/“: sed -n '1w engine.json', 's/a/b/gw engine.json' und 'wengine.json' gingen durch
// (macOS-sed schreibt bei allen dreien, nachgestellt am 18.11.2026).
export function sedGreift(skript) {
  const s = String(skript ?? ''), n = s.length; let i = 0;
  const bis = (d, klasse) => {   // bis zum nächsten d ohne „\“ davor; in [ ] zählt d nicht
    while (i < n) { const c = s[i++]; if (c === '\\') { i++; continue; } if (c === '\n' && d !== '\n') return false;
      if (klasse && c === '[') { if (s[i] === '^') i++; if (s[i] === ']') i++; while (i < n && s[i] !== ']') i++; i++; continue; }
      if (c === d) return true; }
    return false; };
  const luecke = () => { while (i < n && (s[i] === ' ' || s[i] === '\t')) i++; };
  const adresse = () => {
    if (/\d/.test(s[i] ?? '')) { while (/\d/.test(s[i] ?? '')) i++; return 1; }
    if (s[i] === '$') { i++; return 1; }
    if (s[i] === '/' || s[i] === '\\') { const d = s[i] === '/' ? '/' : s[i + 1]; i += s[i] === '/' ? 1 : 2; if (!d || !bis(d, true)) return -1; while (/[IM]/.test(s[i] ?? '')) i++; return 1; }
    return 0; };
  for (let runde = 0; runde < 5000; runde++) {
    while (i < n && /[\s;}]/.test(s[i])) i++;
    if (i >= n) return false;
    if (s[i] === '#') { while (i < n && s[i] !== '\n') i++; continue; }
    const a = adresse(); if (a < 0) return true;
    if (a) { luecke(); if (s[i] === ',' || s[i] === '~') { i++; luecke(); if (s[i] === '+' || s[i] === '~') i++; if (adresse() !== 1) return true; } }
    luecke(); while (s[i] === '!') { i++; luecke(); }
    const c = s[i++];
    if (c === '{') continue;
    if (c === undefined || 'rRwWe'.includes(c)) return true;
    if (c === 's' || c === 'y') {
      const d = s[i++]; if (!d || d === '\n' || d === '\\' || !bis(d, c === 's') || !bis(d, false)) return true;
      if (c === 's') { while (i < n && /[gpIiMm\d]/.test(s[i])) i++; if (s[i] === 'w' || s[i] === 'e') return true; }
      continue;
    }
    if ('aic'.includes(c)) { while (i < n && s[i] !== '\n') { if (s[i] === '\\') i++; i++; } continue; }   // Text bis zum Zeilenende
    if ('btT:'.includes(c)) { while (i < n && !/[;\n}]/.test(s[i])) i++; continue; }   // Sprungmarke
    if ('qQlL'.includes(c)) { while (i < n && /[ \t\d]/.test(s[i])) i++; continue; }
    if ('pPdDnNgGhHxz='.includes(c)) continue;
    return true;   // unbekannt: lieber fragen
  }
  return true;
}
// awk-Skript: Ausgabe in Dateien oder Befehle, getline, system, geänderte Eingabeliste. Vergleiche wie NR<5 oder $3 > 10 zählen nicht (vorher jede
// spitze Klammer: awk "NR<5" brauchte auf jeder Stufe eine Karte).
const awkGreift = t => /\bsystem\s*\(|\bgetline\b|\bprintf?\b[^;}\n]*>|[|]\s*"|"\s*[|]|\bclose\s*\(|\bARG[VC]\b/.test(t);
// Skripte von sed oder awk aus den Argumenten: hinter -e/--expression, sonst das erste Wort ohne Schalter. { skripte, datei: -f gesetzt }
function skripte(r, sed) {
  const aus = []; let datei = false, offen = true;
  r.forEach((x, i) => {
    if (/^(-f|--file)$/.test(x) || /^--file=/.test(x) || (!sed && /^-f./.test(x))) datei = true;
    else if (sed && (x === '-e' || x === '--expression')) { aus.push(r[i + 1] ?? ''); offen = false; }
    else if (sed && /^--expression=/.test(x)) { aus.push(x.slice(13)); offen = false; }
    else if (sed && /^-[A-Za-z]*e$/.test(x)) { aus.push(r[i + 1] ?? ''); offen = false; }
  });
  if (offen && !datei) { const i = r.findIndex((x, k) => !x.startsWith('-') && !(sed ? /^(-e|--expression)$/ : /^(-v|-F|--assign|--field-separator)$/).test(r[k - 1] ?? '')); if (i >= 0) aus.push(r[i]); return { skripte: aus, datei, stelle: i }; }
  return { skripte: aus, datei, stelle: -1 };
}
// Git: Unterbefehle, die den Arbeitsstand nicht ersetzen. Alles andere (auch unbekannte Befehle und Kürzel) braucht eine Karte: checkout-index, read-tree,
// stash pop, pull aus einem Ordner, mv und rm gingen vorher durch, weil nur neun Wörter irgendwo im Befehl gesucht wurden; dafür fragte „git log --grep merge“.
const GIT_OHNE = new Set(['status', 'log', 'diff', 'show', 'add', 'commit', 'branch', 'tag', 'fetch', 'push', 'remote', 'rev-parse', 'ls-files', 'ls-tree', 'ls-remote', 'blame', 'annotate', 'describe', 'grep', 'shortlog',
  'cat-file', 'reflog', 'help', 'version', 'init', 'clone', 'worktree', 'merge-base', 'rev-list', 'name-rev', 'for-each-ref', 'show-ref', 'symbolic-ref', 'count-objects', 'gc', 'fsck', 'prune', 'hash-object', 'write-tree',
  'commit-tree', 'diff-tree', 'diff-index', 'diff-files', 'cherry', 'whatchanged', 'notes', 'bundle', 'archive', 'format-patch', 'range-diff', 'check-ignore', 'check-attr', 'var', 'verify-commit', 'verify-tag', 'show-branch',
  'update-index', 'update-ref', 'mktree', 'pack-refs', 'repack', 'maintenance', 'config', 'stash', 'mv', 'rm', 'pull', 'reset', 'restore', 'checkout', 'switch']);
// Einstellungen, die Befehle ausführen oder Ziele umleiten (git -c alias.x=checkout x …, core.fsmonitor, core.sshCommand, url.….insteadOf)
const GIT_SCHLUESSEL = /^(?:alias\.|core\.(?:fsmonitor|pager|editor|sshcommand|hookspath|gitproxy|askpass|attributesfile|worktree)|pager\.|sequence\.editor|diff\.external|diff\.[^.=]+\.(?:textconv|command)|merge\.[^.=]+\.driver|filter\.|credential\.|gpg\.|url\.|include|http\.proxy|remote\.[^.=]+\.(?:url|pushurl|uploadpack|receivepack|proxy)|protocol\.|uploadpack\.|receive\.|submodule\.|init\.templatedir|safe\.)/i;
const GIT_TEXT = /^(-m|--message|--grep|-S|-G|--author|--committer|--format|--pretty|--trailer|--date|-L)$/;
const GIT_ERSETZT = 'Git kann geschützte Projektdateien ersetzen';
// → { grund } oder { schreibt: [Wörter], baum: [Wörter], lesen: [Wörter] }
function gitRegel(r, gibtEs) {
  let i = 0; const orte = [];
  for (; i < r.length && r[i].startsWith('-'); i++) {
    if (r[i] === '-c' || r[i] === '--config-env') { if (GIT_SCHLUESSEL.test(r[i + 1] ?? '')) return { grund: 'Git-Einstellung, die Befehle ausführt oder Ziele umleitet' }; i++; }
    else if (/^-c./.test(r[i]) && GIT_SCHLUESSEL.test(r[i].slice(2))) return { grund: 'Git-Einstellung, die Befehle ausführt oder Ziele umleitet' };
    else if (/^--exec-path(=|$)/.test(r[i])) return { grund: 'Git mit eigenen Programmen' };
    else if (['-C', '--git-dir', '--work-tree'].includes(r[i])) orte.push(r[++i] ?? '');
    else if (/^--(git-dir|work-tree)=/.test(r[i])) orte.push(r[i].slice(r[i].indexOf('=') + 1));
    else if (['--namespace', '--super-prefix'].includes(r[i])) i++;
  }
  const sub = r[i] ?? '', a = r.slice(i + 1), frei = ohneSchalter(a.filter((x, k) => !GIT_TEXT.test(a[k - 1] ?? '')));
  const lesen = [...orte, ...a.filter((x, k) => !x.startsWith('-') && !GIT_TEXT.test(a[k - 1] ?? ''))];
  if (!sub || a[0] === '--help' || a[0] === '-h' && sub !== 'grep') return { lesen: orte };   // nur direkt hinter dem Unterbefehl: hinter „--“ wäre --help ein Dateiname
  if (/^credential/.test(sub)) return { grund: 'Zugangsdaten' };
  if (!GIT_OHNE.has(sub)) return { grund: GIT_ERSETZT };
  const aus = { lesen, schreibt: wertVon(a, ['-o', '--output'], ['--output']), baum: [] };
  if (sub === 'checkout') return /^-[bB]$/.test(a[0] ?? '') && a.length === 2 && !a[1].startsWith('-') ? aus : { grund: GIT_ERSETZT };   // neuer Zweig am selben Stand: keine Datei ändert sich
  if (sub === 'switch') return /^(-c|-C|--create|--force-create)$/.test(a[0] ?? '') && a.length === 2 && !a[1].startsWith('-') ? aus : { grund: GIT_ERSETZT };
  if (sub === 'reset') return a.some(x => /^--(hard|merge|keep)$/.test(x)) ? { grund: GIT_ERSETZT } : aus;   // sonst nur die Vormerkung (Index)
  if (sub === 'restore') return (a.includes('--staged') || a.some(x => /^-[A-Za-z]*S/.test(x))) && !a.some(x => x === '--worktree' || /^-[A-Za-z]*W/.test(x)) ? aus : { grund: GIT_ERSETZT };
  if (sub === 'stash') return /^(list|show)$/.test(a[0] ?? '') ? aus : { grund: GIT_ERSETZT };
  // pull: nur von einem eingerichteten Namen (nas, origin). Ein Ordner oder eine Adresse als Quelle kann jeden Stand liefern, auch einen selbst gebauten.
  if (sub === 'pull') return frei.length <= 2 && /^[\w][\w-]*$/.test(frei[0] ?? 'x') && /^[\w][\w.\/-]*$/.test(frei[1] ?? 'x') && !(frei[0] && gibtEs(frei[0])) ? aus : { grund: GIT_ERSETZT };
  if (sub === 'config') {
    if (a.some(x => /^core\.hookspath(?:=|$)/i.test(x))) return { grund: 'ändert Git-Haken' };
    const nurLesen = a.some(x => /^(--get|--get-all|--get-regexp|--get-urlmatch|--list|-l|get|list|--show-origin|--show-scope|--name-only|--get-color|--get-colorbool)$/.test(x));
    if (!nurLesen && (frei.length >= 2 || a.some(x => /^(--add|--unset|--unset-all|--replace-all|--rename-section|--remove-section|-e|--edit|set|unset|rename-section|remove-section|edit)$/.test(x)))) return { grund: 'ändert die Git-Einstellungen' };
    return { lesen: orte };
  }
  if (sub === 'remote' && /^(add|set-url|rename|remove|rm|set-head|set-branches)$/.test(a[0] ?? '')) return { grund: 'ändert die Git-Einstellungen' };
  if (sub === 'branch' && a.some(x => /^(-u|--set-upstream-to|--unset-upstream|--edit-description)(=|$)/.test(x))) return { grund: 'ändert die Git-Einstellungen' };
  if (sub === 'mv') { aus.schreibt.push(...frei, ...frei.slice(0, -1).map(q => join(frei.at(-1), basename(q)))); return aus; }
  if (sub === 'rm') { aus.baum.push(...frei); return aus; }
  if (sub === 'bundle' && a[0] === 'create') aus.schreibt.push(...frei.slice(1, 2));
  if (sub === 'commit' || sub === 'tag' || sub === 'notes') aus.lesen = [...orte, ...wertVon(a, ['-F', '-t'], ['--file', '--template'])];   // sonst nur Text
  if (['log', 'show', 'grep', 'branch', 'tag', 'describe', 'rev-parse', 'rev-list', 'for-each-ref', 'reflog', 'shortlog', 'blame'].includes(sub)) aus.lesen = [...orte, ...lesen.filter(x => /^(?:~\/|\/|\.\.\/)/.test(x))];   // Namen von Ständen sind keine Pfade
  return aus;
}
// Befehle, die Zugangsdaten ausgeben, ohne eine Datei zu nennen (Schlüsselbund, Anmeldung von gh, git, npm, Passwort-Verwalter)
const geheimBefehl = (p, r) => (p === 'security' && /^(find-(generic|internet)-password|dump-keychain|export|unlock-keychain)$/.test(r[0] ?? ''))
  || (p === 'gh' && r[0] === 'auth' && (r[1] === 'token' || r.some(x => /^(-t|--show-token)$/.test(x)))) || (p === 'npm' && r[0] === 'token') || p === 'op' || p === 'pass' || p === 'pbpaste';   // pbpaste: die Zwischenablage kann ein Passwort tragen
// Programme, die nur ins Netz gehen: Das Ziel steht ohne http:// da (ping <Adresse im Heimnetz>, http localhost:3000), eine Adressprüfung gibt es dafür nicht
const NETZ_PROGRAMM = new Set(['nc', 'netcat', 'ncat', 'telnet', 'socat', 'ssh', 'scp', 'sftp', 'ftp', 'tftp', 'http', 'https', 'httpie', 'xh', 'lynx', 'w3m', 'links', 'elinks', 'aria2c', 'websocat', 'wscat', 'ping', 'ping6',
  'nmap', 'masscan', 'rsh', 'rlogin', 'mosh', 'autossh', 'sshpass', 'smbclient', 'rclone', 'lftp']);
// Interpreter: Code im Befehl (-e, -c, eval), aus der Eingabe (ohne Skript-Datei) oder als Modul. Shells mit -c zerlegt agent-shell.mjs selbst.
const SHELLS = /^(sh|bash|zsh|dash|ksh|fish|csh|tcsh)$/;
const DOLMETSCHER = /^(node|nodejs|bun|deno|tsx|ts-node|python[\d.]*|pypy3?|ruby|perl|swift|osascript|lua|php|pwsh|powershell|rscript|groovy|julia)$/;
const NUR_AUSKUNFT = /^(--version|-v|-V|-VV|-version|--help|-h|--test|--run|--completion-bash|--v8-options)$/;
const EINGABE_DATEI = /^\/(?:dev\/(?:stdin|fd\/0)|proc\/self\/fd\/0)$/;
function dolmetscher(p, r, command) {
  const shell = SHELLS.test(p);
  if (!shell && !DOLMETSCHER.test(p)) return '';
  const CODE = V.code;   // Vorsicht
  if (r.some(x => x === '-' || EINGABE_DATEI.test(x))) return reineAusgabe(command, p) ? '' : CODE;
  if (shell) {
    if (r.some(x => /^-[A-Za-z]*c[A-Za-z]*$/.test(x))) return '';   // der Text hinter -c steht selbst in der Liste
    if (r.some(x => /^-[A-Za-z]*s[A-Za-z]*$/.test(x))) return CODE;
  } else {
    if (r.some(x => /^-(?:[A-Za-z]*[ecE]|p(?:$|[^a-z])|r(?:$|[^a-z])|command|encodedcommand)|^--(?:eval|print|command|import|require)/i.test(x))) return CODE;
    if (p === 'deno' && /^(eval|repl)$/.test(r[0] ?? '')) return CODE;
    if (/^python|^pypy/.test(p) && r.some((x, i) => /^-[A-Za-z]*m$/.test(x) && /^(http\.server|SimpleHTTPServer)$/.test(r[i + 1] ?? ''))) return 'öffnet einen Server ins Netz';
    if (p === 'php' && r.some(x => /^-[A-Za-z]*S/.test(x))) return 'öffnet einen Server ins Netz';
  }
  if (r.some(x => NUR_AUSKUNFT.test(x))) return '';
  // Ohne Skript-Datei liest der Interpreter sein Programm aus der Eingabe (… | sh, sh < datei, … | node --input-type=module)
  const frei = r.filter(x => !/^[-+]/.test(x));
  const skript = /^(bun|deno|swift)$/.test(p) ? frei.length > 0 : frei.some(x => /[.\/$]/.test(x) || x.includes(ERSETZT)) || r.some(x => /^-[A-Za-z]*m$/.test(x));   // auch "$f": Name aus einer Variablen
  return skript ? '' : V.eingabe;
}
// Schalter von grep, rg und find, deren Wert ein Namens- oder Suchmuster ist (kein Pfad)
const MUSTER_SCHALTER = /^(-e|--regexp|-g|--glob|--iglob|--include|--exclude|--exclude-dir|--type|--type-not|--replace|-name|-iname|-path|-ipath|-wholename|-iwholename|-regex|-iregex|-lname|-ilname)$/;
const MUSTER_GLEICH = /^--(?:regexp|glob|iglob|include|exclude|exclude-dir|type|type-not|replace)=/;
const SUCHT = /^(grep|egrep|fgrep|rg|ag|ack)$/;
// Namen, die ein Suchmuster gezielt treffen kann (.e[n]v, id_*, *.p?m), und gewöhnliche Namen zum Vergleich: Trifft ein Muster nur die ersten, sucht es Geheimes
const GEHEIM_PROBEN = ['.env', '.env.local', '.envrc', 'id_rsa', 'id_ed25519', 'id_ecdsa', 'schluessel.pem', 'schluessel.key', 'zert.p12', 'login.keychain-db', 'netz.lokal.json', 'api-token.json', 'secret.txt', 'credentials.json', 'passwort.txt',
  '.netrc', '.npmrc', '.pypirc', '.git-credentials', '.ssh', '.aws', '.gnupg', 'tresor', 'Cookies', 'History', 'Login Data', '.zsh_history', '.bash_history'];
const ALLTAG_PROBEN = ['README.md', 'package.json', 'engine.json', 'a.test.mjs', 'notiz.txt', 'index.html', 'bild.png', 'main.swift', 'stil.css', 'daten.csv', 'tests', 'werkzeuge', 'docs', '.gitignore', '.github', 'x.py', 'x.js', 'x.ts', 'x.yaml', 'x.sh', 'Makefile'];
function geheimMuster(muster) {
  if (!path.matchesGlob) return false;
  for (const teil of schraeg(muster).split('/')) {
    if (!/[?*\[{]/.test(teil) || teil === '**') continue;
    try { if (GEHEIM_PROBEN.some(n => path.matchesGlob(n, teil)) && !ALLTAG_PROBEN.some(n => path.matchesGlob(n, teil))) return true; } catch { return true; }
  }
  return false;
}
// {a,b} wie die Shell auflösen: Listen mit Komma. Bereiche ({a..e}) und zu viele Fälle: null (dann Karte)
function klammern(s, tiefe = 0) {
  const auf = s.indexOf('{'); if (auf < 0) return [s];
  if (tiefe > 4) return null;
  let t = 0, zu = -1; const teile = []; let ab = auf + 1;
  for (let i = auf; i < s.length; i++) { const c = s[i]; if (c === '{') t++; else if (c === '}') { if (--t === 0) { zu = i; break; } } else if (c === ',' && t === 1) { teile.push(s.slice(ab, i)); ab = i + 1; } }
  if (zu < 0) return [s];   // „{“ ohne Ende ist Text
  teile.push(s.slice(ab, zu));
  if (teile.length < 2) return /\.\./.test(teile[0]) ? null : (klammern(s.slice(zu + 1), tiefe)?.map(x => s.slice(0, zu + 1) + x) ?? null);   // {} und {x} bleiben Text
  const aus = [];
  for (const teil of teile) { const rest = klammern(s.slice(0, auf) + teil + s.slice(zu + 1), tiefe + 1); if (!rest || aus.length + rest.length > 64) return null; aus.push(...rest); }
  return aus;
}
// Programme, die Dateien nur lesen oder nichts mit Dateien tun, und Programme mit eigener Regel oben. Jedes andere Programm kann eine Datei, die es als
// Argument bekommt, auch schreiben (sort -o hat eine eigene Regel; openssl -out, zip -m, screencapture, textutil -output und beliebige weitere nicht).
const KENNT = new Set([...HIER_LESEN, 'echo', 'printf', 'test', '[', '[[', 'true', 'false', ':', 'jq', 'yq', 'shasum', 'sha1sum', 'sha256sum', 'md5', 'md5sum', 'cksum', 'nl', 'tac', 'od', 'hexdump', 'basename', 'dirname',
  'realpath', 'readlink', 'which', 'whereis', 'pgrep', 'pkill', 'ps', 'lsof', 'kill', 'killall', 'tree', 'column', 'tr', 'comm', 'paste', 'fold', 'fmt', 'rev', 'bat', 'eza', 'fd', 'ag', 'ack', 'sleep', 'wait', 'date', 'cd', 'pushd',
  'popd', 'chdir', 'export', 'local', 'declare', 'typeset', 'readonly', 'unset', 'set', 'alias', 'return', 'exit', 'read', 'for', 'case', 'select', 'function', 'git', 'gh', 'npm', 'pnpm', 'yarn', 'make', 'unzip', 'curl', 'wget', 'pip', 'pip3',
  'brew', 'defaults', 'security', 'codesign', 'spctl', 'mdls', 'swiftc', 'xcodebuild', 'lipo', 'otool', 'nm', 'zcat', 'gzcat', 'bzcat', 'xzcat', 'zgrep', 'pbcopy', 'say', 'uptime', 'uname', 'whoami', 'hostname', 'df', 'top', 'sw_vers',
  ...ALLE, ...ZIEL_LETZT]);
// engine.json → agent.heikleBefehle: eigene Muster einer Engine, Text eines regulären Ausdrucks oder { muster, grund }. Sie kommen
// zu den festen Regeln dazu; verkürzen kann eine Engine nichts. Ein Muster, das sich nicht lesen lässt, trifft jeden Befehl (lieber fragen als übersehen).
function heikleMuster(liste) {
  return (Array.isArray(liste) ? liste : []).map(x => (typeof x === 'string' ? { muster: x } : x && typeof x === 'object' ? x : null)).filter(x => typeof x?.muster === 'string' && x.muster)
    .map(x => { const grund = typeof x.grund === 'string' && x.grund.trim() ? x.grund.trim() : 'eigene Regel der Engine';
      try { return { re: new RegExp(x.muster, 'i'), grund }; } catch { return { re: /(?:)/, grund: `engine.json → agent.heikleBefehle: Muster „${x.muster.slice(0, 60)}“ ist nicht lesbar` }; } });
}
// zählt unter Windows als Pfad im Arbeitsordner des Laufwerks, also im Projekt: Get-Content auf eine fremde Datei lief ohne Karte. PowerShell und cmd kennen
// das Fluchtzeichen nicht. Darum die Pfade aus dem rohen Text: Laufwerk, \\Rechner\Freigabe, %VAR%\…, $env:VAR\…, ~\… (auch in Anführungszeichen).
const WIN_ANFANG = '(?:[A-Za-z]:[\\\\/]|\\\\\\\\|%\\w+%[\\\\/]|\\$env:\\w+[\\\\/]|~\\\\)';
const WIN_PFAD = new RegExp(`"(${WIN_ANFANG}[^"\\n]*)"|'(${WIN_ANFANG}[^'\\n]*)'|((?:[A-Za-z]:\\\\|\\\\\\\\[^\\s\\\\]|%\\w+%\\\\|\\$env:\\w+\\\\|~\\\\)[^\\s"'|;<>&,)]*)`, 'g');
export const windowsPfade = (command) => [...String(command ?? '').matchAll(WIN_PFAD)].map((m) => m[1] ?? m[2] ?? m[3]);
// Ein Wort nach der Zerlegung (C:Usersxnotiz.txt) zurück zum Pfad im rohen Text; null, wenn dort keiner so steht.
// Für Stellen, an denen nur Wörter ankommen: Umleitungsziele (aussen, F-126) und Argumente von Interpretern (G-8).
export function nativesZiel(wort, command) {
  const glatt = (s) => s.replace(/\\(.?)/g, '$1'), w = String(wort ?? '');
  return w ? windowsPfade(command).find((r) => r !== w && glatt(r) === w) ?? null : null;
}
// Sieht ein Argument nach einem Pfad außerhalb des Arbeitsordners aus? roh: wie es dasteht (~/x, ../x), klar: nach dem Einsetzen der Variablen.
// Messung am PC (18.11.2026, G-8): Nach dem Einsetzen des Benutzerordners beginnt der Pfad unter Windows mit dem Laufwerk;
// geprüft wurden nur die Formen von Unix, „python3 -m json.tool ~/privat/x“ lief dort ohne Karte.
const PFAD_AUSSEN = /^(?:~|[\\/]|[A-Za-z]:[\\/]|\.\.?(?:[\\/]|$))|(?:^|[\\/])\.\.(?:[\\/]|$)/;
export const pfadNachAussen = (roh, klar = roh) => [roh, klar].some((x) => typeof x === 'string' && PFAD_AUSSEN.test(x));
// Muster der Shell, das die Engine selbst gegen die Platte auflösen darf: nur einfache Zeichen, kein „**“. Unter Windows ist „\“ ein Trenner
// unter Unix bleibt ein „\“ im Wort verdächtig. Gibt das Muster mit „/“ zurück oder null.
export function einfachesMuster(fall, win = WIN) {
  const f = win ? schraeg(fall) : String(fall);
  return /\*\*|[^\w.@%+,:=\/~ \-?*\[\]!^{}]/.test(f) ? null : f;
}
// Weitere lesende Befehle von PowerShell und cmd (zu WIN_LESEN oben), dazu .NET-Aufrufe
const WIN_MEHR = /(^|[\s;&|("'`{])(select-string|sls|findstr|import-csv|import-clixml|get-childitem|gci|dir|get-item|gi|get-filehash|expand-archive|compress-archive|format-hex|cat|ls|less|head|tail|sort|cut|grep|xxd|strings|base64|open)(\.exe)?\s|\[(?:system\.)?io\.(?:file|directory|path)\]::/i;
export const windowsLiest = (command) => (WIN_LESEN.test(command) || WIN_MEHR.test(command) ? windowsPfade(command) : []);
// Rohe Wörter eines Befehls samt Zuweisungen davor (X=1 node skript.mjs): befehle() wirft die Zuweisungen weg
const roheWoerter = c => (entfalten(c) ?? [c]).flatMap(z => (shellTeile(z) ?? []).flatMap(t => t.woerter));

// Programme, die den Speicher eines laufenden Prozesses lesen oder dort Code ausführen: Der Fenster-Schlüssel und das interne
// Geheimnis der Engine liegen nur im Speicher ihrer Prozesse. Node öffnet auf SIGUSR1 einen Debug-Anschluss (die Engine schaltet das in ihren Prozessen
// ab, fenster-schluessel.mjs; für andere Programme gilt es weiter). Auf jeder Stufe eine Karte. Grenze wie bei allen Regeln über den Befehlstext:
// Was ein Skript tut, sieht die Prüfung nicht.
const DEBUGGER = new Set(['lldb', 'gdb', 'dtrace', 'dtruss', 'gcore', 'strace', 'ltrace', 'vmmap', 'heap', 'leaks', 'stringdups', 'malloc_history', 'procdump', 'frida', 'frida-trace', 'windbg', 'cdb']);
const USR1 = new RegExp(`^(?:SIG)?USR1$|^${process.platform === 'linux' ? 10 : 30}$`, 'i');   // SIGUSR1: macOS 30, Linux 10
function prozessEingriff(p, r) {
  if (DEBUGGER.has(p)) return true;
  if (/^(node|nodejs)$/.test(p) && r[0] === 'inspect') return true;
  if (/^(kill|pkill|killall|skill)$/.test(p)) return r.some((x, i) => (x.startsWith('-') && USR1.test(x.replace(/^-+(?:s|signal)?=?/, ''))) || (/^-(s|n)$|^--signal$/.test(r[i - 1] ?? '') && USR1.test(x)));
  return false;
}

export function dateiRegeln(wurzel, agent = {}, ordner) {
  const freie = innenOrte(wurzel), projektOrte = pfadPaar(resolve(wurzel)).filter(Boolean);
  const system = WIN ? [process.env.SystemRoot && join(process.env.SystemRoot, 'System32')] :
    ['/usr', '/opt/homebrew', '/System', '/Library/Developer', '/Library/Frameworks', '/Library/Apple', '/Library/Fonts', '/Library/Documentation', '/Library/Extensions', '/Library/Java', '/bin', '/sbin'];
  const frei = [...freie, ...[...system, dirname(process.execPath), join(homedir(), 'Projekte'), ...musterListe(agent?.lesenFrei)].filter(Boolean)
    .flatMap(p => pfadPaar(resolve(wurzel, heimPfad(p)))).filter(Boolean)];
  const zustand = [ordner, process.env.ENGINE_FRAGEN_ORDNER, process.env.ENGINE_EINSTELLUNGEN].filter(Boolean).flatMap(p => pfadPaar(resolve(p))).filter(Boolean);
  const muster = musterListe(agent?.geschuetzt).map(p => schraeg(p).replace(/^\.\//, '').toLowerCase());
  const eigene = heikleMuster(agent?.heikleBefehle);
  // Code der eigenen Seite: Die Module unter public/ sind
  // Rechte-Dateien: Schreiben fragt auf jeder Stufe, auch über Bash. Stylesheets, Bilder und Daten bleiben frei, ebenso ein Ordner „public“ an anderer
  // Stelle (ausgabe/…/public/ einer gebauten Website). Grenze wie überall: Was ein Skript schreibt, das der Agent ausführt, sieht die Prüfung nicht.
  // Seit Vorsicht (V.seite): ab „Arbeitet selbst“ ohne Karte. Riegel bleibt der Code, der Karten zeigt und beantwortet (RECHTE_DATEI).
  const SEITE_CODE = /^public\/(?:.*\/)?[^/]+\.(?:js|mjs|html)$/, SEITE_GRUND = V.seite;
  // engine.json → agent.geheim: eigene Geheim-Dateien einer Engine im Projekt (Schlüssel, Konten, Anschlüsse), als Pfade oder Muster
  // wie agent.geschuetzt; ein Ordner zählt mit allem darin. Das Projekt ist ein freier Leseort, und die festen Geheim-Namen (sucheGeheim) kennen
  // solche Dateien nicht: ausgabe/browser/verbindung.json der WorldWideWebEngine war mit Read und Grep auf jeder Stufe ohne Karte lesbar. Jetzt:
  //  · die Datei selbst lesen oder schreiben: Karte, mit jedem Werkzeug und in Bash als Wort jedes Programms
  //  · Suche im Inhalt (Grep, grep, rg, ag, ack, find mit -exec) über ihren Ordner oder einen Ordner darüber im Projekt: Karte
  //  · Suche im Inhalt über den ganzen Projektordner: Karte nur, wenn es die Datei gerade gibt und die Suche Zeilen zeigt (nicht bei „nur Dateinamen“
  //    oder „nur Zahl“ und nicht, wenn ein Suchfilter sie ausschließt). Sonst fragte jede Suche im Projekt.
  // Die Liste ergänzt die festen Regeln; verkürzen kann eine Engine nichts. Ist sie keine Liste, fragt jedes Lesen im Projekt (lieber fragen als übersehen).
  const geheimRoh = typeof agent?.geheim === 'string' ? [agent.geheim] : musterListe(agent?.geheim), geheimKaputt = agent?.geheim !== undefined && typeof agent.geheim !== 'string' && !Array.isArray(agent.geheim);
  const geheimForm = m => schraeg(m).replace(/^\.\//, '').replace(/\/+$/, '');
  const geheim = geheimRoh.map(m => geheimForm(m).toLowerCase()), GEHEIM_GRUND = 'Geheim-Datei der Engine (engine.json → agent.geheim)', GEHEIM_SUCHE = 'Suche über einen Ordner mit Geheim-Dateien der Engine (engine.json → agent.geheim)';
  const relProjekt = p => projektOrte.filter(o => unter(o, p)).map(o => schraeg(relative(o, p)).toLowerCase());
  const istGeheim = p => !!p && (geheim.length > 0 || geheimKaputt) && relProjekt(p).some(rel => geheimKaputt || geheim.some(m => musterTrifft(rel, m)));
  const fest = m => { const i = m.search(/[?*\[{}()!]/); return i < 0 ? m : m.slice(0, i); };
  // Gibt es unter diesem Ordner gerade eine Geheim-Datei? Für das Projekt selbst (rel '') gefragt
  const geheimDa = () => geheimKaputt || geheimRoh.some(m => { const f = geheimForm(m); if (!/[?*\[{}()!]/.test(f)) return projektOrte.some(o => existsSync(join(o, f))); try { return !globSync || projektOrte.some(o => globSync(f, { cwd: o }).length > 0); } catch { return true; } });
  // Suche im Inhalt ab diesem Ordner: Grund oder ''. zeigtZeilen: false bei „nur Dateinamen“; filter: Suchfilter (Glob), die alle Geheim-Dateien ausschließen können
  function geheimSuche(ordner, zeigtZeilen = true, filter = []) {
    if (!geheim.length && !geheimKaputt) return '';
    for (const rel of [...new Set([ordner, regelOrt(ordner)].filter(Boolean).flatMap(relProjekt))]) {
      if (rel !== '') { if (geheimKaputt || geheim.some(m => { const f = fest(m); return f === rel || f.startsWith(rel + '/') || (f !== m && rel.startsWith(f)); })) return GEHEIM_SUCHE; continue; }
      if (!zeigtZeilen || !geheimDa()) continue;
      // Suchfilter: Trifft keiner eine Geheim-Datei (ganzer Pfad oder Name), bleibt die Suche frei. Muster in agent.geheim lassen sich so nicht vergleichen: dann fragen.
      if (filter.length && !geheimKaputt && path.matchesGlob && geheim.every(m => fest(m) === m) && !geheim.some(m => filter.some(f => { try { return path.matchesGlob(m, f.toLowerCase()) || path.matchesGlob(basename(m), f.toLowerCase()) || path.matchesGlob(m, `**/${f.toLowerCase()}`); } catch { return true; } }))) continue;
      return GEHEIM_SUCHE;
    }
    return '';
  }
  // Liegt der Benutzerordner selbst in einem freien Ort (HOME in einem Temp-Ordner: Probe-Benutzer des Fließbands, Messaufbau am PC),
  // macht das seinen Inhalt nicht frei. Für Pfade im Benutzerordner zählen nur freie Orte, die selbst darin liegen (Projekt, ENGINE_DATEN, ~/Projekte,
  // agent.lesenFrei), oder er selbst, wenn eine Engine ihn ausdrücklich einträgt. Vorher war mit so einem HOME jede Datei darin ohne Karte lesbar.
  const heim = pfadPaar(resolve(homedir())).filter(Boolean);
  const liestFrei = p => { const imHeim = heim.some(h => unter(h, p)); return frei.some(o => unter(o, p) && !(imHeim && heim.some(h => klein(o) !== klein(h) && unter(o, h)))); };
  const unterKlein = (o, p) => unter(o.toLowerCase(), p.toLowerCase());
  // Ordner, in dem Geschütztes liegt (für rm -r, chmod -R, git rm): das Projekt oder ein Ordner darüber, werkzeuge, .git, ausgabe, Ordner über
  // einem Eintrag aus agent.geschuetzt oder über dem Zustand der Engine
  const BAUM = ['engine.json', 'AGENTS.md', 'CLAUDE.md', '.claude', '.codex', '.mcp.json', '.githooks', '.husky', 'server.mjs', '.git/hooks', '.git/config', 'hooks', 'config', 'werkzeuge/agent.mjs', 'agent.mjs', 'riegel',
    'ausgabe/agent', 'ausgabe/fragen', 'ausgabe/einstellungen.json', 'agent', 'fragen', 'einstellungen.json'];
  const baum = p => [...projektOrte, ...zustand].some(o => unterKlein(p, o))
    || projektOrte.some(o => muster.some(m => { const i = m.search(/[?*\[{}()!]/); return unterKlein(p, join(o, i < 0 ? m : m.slice(0, i))); }))
    || BAUM.some(k => { const q = join(p, k); return (rechteDatei(q) || rechteDatei(q + '/') || RECHTE_MEHR.test(schraeg(q))) && existsSync(q); });
  function pruefe(wort, basis, schreiben, werte = {}) {
    if (typeof wort !== 'string' || !wort) return V.ohnePfad;
    const roh = wortPfad(wort, werte, basis);
    if (roh == null || !roh || roh.includes('\0') || /^~[^/]/.test(roh)) return V.pfad;
    if (GERAET.test(roh)) return '';
    if (schraeg(roh).startsWith('//')) return 'Netzwerkpfad';
    const pfad = heimPfad(roh);
    if (sucheGeheim(pfad)) return 'Zugangsdaten oder private Benutzerdaten';   // vor „Fremder Dateipfad“: der ist nur Vorsicht
    if (!WIN && (/^[a-z]:/i.test(pfad) || pfad.startsWith('//'))) return V.fremd;
    // Bei „..“ muss der davor stehende Ordner schon aufgelöst sein.
    const abs = resolve(basis, pfad);
    let semantisch = basis;
    for (const [i, teil] of pfad.split(/(?:^|\/)\.\.(?=\/|$)/).entries()) {
      if (i) semantisch = dirname(semantisch);
      const stueck = i ? teil.replace(/^\//, '') : teil;
      semantisch = regelOrt(resolve(semantisch, stueck));
      if (!semantisch) break;
    }
    // erst die Riegel für beide Orte (wie er dasteht und sein echter Ort), dann die Vorsicht. Vorher endete die Prüfung beim ersten
    // Grund: Ein Verweis außerhalb der freien Orte auf ~/.ssh/… meldete nur „Lesen außerhalb“, ein Verweis public/x.js auf werkzeuge/agent.mjs nur
    // den Code der Seite. Ab „Arbeitet selbst“ ginge beides jetzt ohne Karte, der Riegel dahinter muss darum zuerst kommen.
    const orte = semantisch ? [abs, semantisch] : [abs];
    for (const p of orte) {
      if (sucheGeheim(p)) return 'Zugangsdaten oder private Benutzerdaten';
      if (istGeheim(p)) return GEHEIM_GRUND;   // F-162, beim Lesen und beim Schreiben
      if (schreiben) {
        // Installierte Apps: Eine geänderte Datei in *.app/Contents bricht die Signatur, danach scheitert jedes Update (Ohmwerk,
        // 16.12.2026 02:31: Katalog per cp in die App kopiert). Im Mac-Paket ist das auch der Programmordner der Engine selbst. Riegel auf jeder Stufe.
        if (APP_INHALT.test(schraeg(p))) return APP_GRUND;
        const relativ = projektOrte.map(o => schraeg(relative(o, p)).toLowerCase());
        if (rechteDatei(p) || RECHTE_MEHR.test(schraeg(p)) || zustand.some(o => unter(o, p))
            || relativ.some(rel => muster.some(m => musterTrifft(rel, m)))) return 'ändert die Rechte der Agenten';
        if (schreiben === 'baum' && istOrdner(p) && baum(p)) return 'ändert die Rechte der Agenten (Ordner mit Rechte-Dateien)';
      }
    }
    if (!semantisch) return V.ziel;
    for (const p of orte) {
      if (!schreiben) {
        if (/^\/System\/Volumes(?:\/|$)/i.test(p)) return V.eingehaengt;
        if (!liestFrei(p)) return V.aussen;
      } else if (projektOrte.some(o => SEITE_CODE.test(schraeg(relative(o, p)).toLowerCase()))) return SEITE_GRUND;   // F-164 Vorsicht
    }
    return '';
  }
  // Ein Wort als Pfade: Variablen eingesetzt, {a,b} und Muster der Shell (*, ?, [ ]) gegen die Platte aufgelöst. null: steht erst beim Ausführen fest.
  // Vorher brauchte jedes Muster auf jeder Stufe eine Karte (ls *.md, wc -l werkzeuge/*.mjs). Jetzt zählt, was das Muster wirklich trifft.
  function pfade(wort, basis, werte) {
    const roh = wortPfad(wort, werte, basis);
    if (roh == null || roh.includes('{}')) return null;   // {}: Fundstelle von find -exec, steht erst beim Ausführen fest
    if (!/[?*\[\]{}]/.test(roh)) return [roh];
    const faelle = klammern(roh); if (!faelle) return null;
    const aus = [];
    for (const fall of faelle) {
      if (!/[?*\[\]]/.test(fall)) { aus.push(fall); continue; }
      const einfach = globSync ? einfachesMuster(fall) : null; if (einfach == null) return null;   // nur einfache Muster
      const p = heimPfad(einfach), stuecke = p.split('/'), i = stuecke.findIndex(t => /[?*\[\]]/.test(t)), hinten = stuecke.slice(i);
      if (hinten.filter(t => /[?*\[\]]/.test(t)).length > 2 || hinten.includes('..')) return null;
      const fest = stuecke.slice(0, i).join('/') || (p.startsWith('/') ? '/' : '.');
      if (pruefe(fest, basis, false)) return null;   // der feste Teil liegt nicht frei: nicht selbst hineinsehen
      let treffer; try { treffer = globSync(hinten.join('/'), { cwd: resolve(basis, fest) }); } catch { return null; }
      if (treffer.length > 2000) return null;
      if (treffer.length) aus.push(...treffer.map(t => join(fest, t))); else aus.push(fall);   // kein Treffer: der Name bleibt, wie er dasteht
      if (aus.length > 4000) return null;
    }
    return aus;
  }
  function lesen(input, werkzeug) {
    for (const x of [input.glob, input.pattern]) if (typeof x === 'string' && sucheGeheim(x)) return 'Suche nach Zugangsdaten';
    const globs = [werkzeug === 'Glob' ? input.pattern : input.glob].filter(x => typeof x === 'string' && x);
    if (globs.some(geheimMuster)) return 'Suche nach Zugangsdaten';
    const liste = [input.path, input.file_path, input.notebook_path].filter(p => p !== undefined);
    if (!liste.length && (werkzeug === 'Read' || werkzeug === 'NotebookRead')) return V.ohnePfad;
    // ein Riegel gleich melden, eine Vorsicht nur merken und weiter prüfen (ein Riegel weiter hinten geht vor)
    const gruende = [], riegel = (g) => { if (g) gruende.push(g); return !!g && !vorsicht(g); };
    for (const p of liste) { const g = pruefe(p, wurzel, false); if (riegel(g)) return g; }
    const ziel = input.path ?? input.file_path ?? input.notebook_path ?? '.';
    const basis = resolve(wurzel, heimPfad(ziel));
    if ((werkzeug === 'Grep' || werkzeug === 'Glob') && basis !== resolve(wurzel) && frei.includes(basis) && !globs.length) riegel(V.suche);
    for (const glob of globs) {
      const faelle = klammern(glob); if (!faelle) { riegel(V.muster); continue; }
      for (const fall of faelle) { const g = pruefe(fall, basis, false); if (riegel(g)) return g; }
    }
    // F-162: Grep liest den Inhalt aller Dateien unter seinem Ordner. Glob nennt nur Namen. Ohne output_mode zeigt Grep nur Dateinamen.
    if (werkzeug === 'Grep') { const g = geheimSuche(basis, input.output_mode === 'content', globs.flatMap(x => klammern(x) ?? [x])); if (riegel(g)) return g; }
    return vorrang(gruende);
  }
  // Wo die Shell nach diesem Befehl stehen kann: die Startordner und jeder Ordner, in den der Befehl wechselt. null: nicht zu sagen.
  // Die Shell von Claude Code behält den Ordner bis zum nächsten Aufruf: „cd werkzeuge“ und danach „echo x > agent.mjs“ schrieb die Rechte-Datei ohne Karte,
  // weil der zweite Befehl gegen den Projektordner geprüft wurde. agent.mjs merkt sich darum je Gespräch die möglichen Ordner.
  const startOrte = cwd => (Array.isArray(cwd) ? cwd : [cwd ?? wurzel]).map(o => resolve(wurzel, String(o)));
  const WECHSELT = ['cd', 'pushd', 'chdir', 'set-location', 'sl'];
  function nach(command, cwd = wurzel) {
    if (cwd === null) return null;
    const b = befehle(command), orte = new Set(startOrte(cwd));
    if (b.versteckt || b.zuViel) return null;
    // Ein Ordner zählt, wenn es ihn gibt (sonst scheitert cd) oder der Befehl ihn selbst anlegen kann. Außerhalb des Projekts nur freie Leseorte:
    // In einen anderen Ordner wechselt der Agent nur mit Karte, und Claude Code setzt die Shell nach einem Befehl, der außerhalb endet, ins Projekt zurück.
    const schafft = b.liste.some(w => /^(mkdir|install|git|tar|bsdtar|unzip|cp|rsync|ditto|mv|ln)$/.test(name(w[0])) || DOLMETSCHER.test(name(w[0])) || SHELLS.test(name(w[0])));
    for (const [programm, ...r] of b.liste) {
      if (!WECHSELT.includes(name(programm))) continue;
      const z = wortPfad(ohneSchalter(r).at(-1) ?? '~', b.werte, wurzel);
      if (!z || z === '-' || /[?*\[{}]/.test(z)) return null;
      for (const o of [...orte]) { const d = resolve(o, heimPfad(z)); if ((schafft || istOrdner(d)) && (projektOrte.some(w => unter(w, d)) || !pruefe(d, wurzel, false))) orte.add(d); }
      if (orte.size > 256) return null;
    }
    return [...orte];
  }
  function bash(command, cwd = wurzel) {
    if (cwd === null) return 'Arbeitsordner der Shell unbekannt (nach einem Wechsel in einen unbestimmten Ordner); „Stopp“ startet sie neu im Projekt';
    const b = befehle(command);
    if (b.versteckt || b.zuViel) return 'Befehl kann nicht sicher geprüft werden';
    if (eigene.length) {   // F-142
      const worte = [...new Set([...roheWoerter(command), ...b.liste.flat()])], zeilen = b.liste.map(w => w.join(' '));
      const m = eigene.find(e => e.re.test(command) || zeilen.some(z => e.re.test(z)) || worte.some(x => e.re.test(x)));
      if (m) return m.grund;
    }
    const basen = new Set(startOrte(cwd));
    const schreibt = [...b.ziele], liest = [...b.quellen], baeume = [], fremd = [], sucheIn = [];   // sucheIn: [Ordner, zeigt Zeilen] für F-162
    // Ein Riegel kommt sofort zurück, eine Vorsicht wird nur gemerkt und die Prüfung geht weiter. Sonst verdeckte etwa Code im Befehl
    // („python3 - <<'EOF' … EOF; echo x > werkzeuge/agent.mjs“) die Rechte-Datei dahinter, und die Vorsicht gilt ab „Arbeitet selbst“ nicht mehr.
    const gruende = [], riegel = (g) => { if (g) gruende.push(g); return !!g && !vorsicht(g); };
    for (const w of b.liste) {
      const [programm, ...r] = w, p = name(programm);
      if (WECHSELT.includes(p)) {
        const z = wortPfad(ohneSchalter(r).at(-1) ?? '~', b.werte, wurzel);
        if (!z || z === '-' || /[?*\[{}]/.test(z) || basen.size > 512) return 'Arbeitsordner unbestimmt';
        for (const o of [...basen]) {
          // Zugangsdaten oder Geheimes: Riegel. Nur außerhalb der freien Orte: Vorsicht (Lesen dort ist ab „Arbeitet selbst“ frei)
          const g = pruefe(z, o, false, b.werte); if (g && !vorsicht(g)) return 'Wechsel in einen geschützten Ordner'; if (g) riegel(V.wechsel);
          basen.add(resolve(o, heimPfad(z)));
        }
      }
      if (NETZ_PROGRAMM.has(p)) return 'Netzwerkziel braucht Freigabe';
      if (geheimBefehl(p, r)) return 'Zugangsdaten';
      if (prozessEingriff(p, r)) return 'greift in einen laufenden Prozess ein (Debugger, Speicher lesen, Signal für den Debug-Anschluss)';
      if (p === 'git') {
        const g = gitRegel(r, q => [...basen].some(o => existsSync(resolve(o, q))));
        if (g.grund) return g.grund;
        schreibt.push(...g.schreibt ?? []); baeume.push(...g.baum ?? []);
        for (const x of g.lesen ?? []) if (x && !x.includes(':') || /^(?:~|\/|\.\.?(?:\/|$))/.test(x)) liest.push(x);
      }
      if (/^(tar|bsdtar|gtar|unzip|ditto|rsync)$/.test(p) && (p !== 'tar' && p !== 'bsdtar' && p !== 'gtar' || r.some(x => x === '--extract' || /^-?[a-zA-Z]*x[a-zA-Z]*$/.test(x))))
        riegel(V.uebernahme);
      const textProgramm = /^(sed|gsed)$/.test(p) ? 'sed' : /^(awk|gawk|mawk|nawk)$/.test(p) ? 'awk' : '';
      const sk = textProgramm ? skripte(r, textProgramm === 'sed') : null;
      if (sk && (sk.datei || sk.skripte.some(textProgramm === 'sed' ? sedGreift : awkGreift))) riegel(V.textprogramm);
      if (['patch', 'ed', 'ex', 'git-apply'].includes(p)) riegel(V.eingabetext);
      if (p === 'find' && r.some(x => /^-(delete|fprint|fprint0|fprintf|fls)$/.test(x))) return 'find löscht oder schreibt, das Ziel steht erst beim Ausführen fest';
      if (p === 'sqlite3' && r.some(x => x === '-init' || /(?:^|[\s;])\.(?:output|once|read|import|shell|system|backup|save|open|load|excel|log|clone|restore|cd)\b|\b(?:readfile|writefile|edit|load_extension)\s*\(|\battach\b/i.test(x)))
        riegel(V.sqlite);
      if ((p === 'rg' || p === 'ag') && r.some(x => /^--pre(=|$)/.test(x))) riegel(V.pre);
      // Ordner verschieben: Vorsicht; liegen darin Rechte-Dateien (mv werkzeuge alt), ist es ein Riegel über die Prüfung der Bäume unten
      if (p === 'mv' && ohneSchalter(r).slice(0, -1).some(q => [...basen].some(basis => istOrdner(resolve(basis, heimPfad(q)))))) { riegel(V.baum); baeume.push(...ohneSchalter(r).slice(0, -1)); }
      if (['cp', 'mv', 'install'].includes(p) && r.some(x => /^-[a-z]*[rRaT]/i.test(x) || x === '--recursive' || x === '--archive'))
        riegel(V.kopie);
      const code = dolmetscher(p, r, command); if (riegel(code)) return code;   // Server ins Netz: Riegel; Code im Befehl: Vorsicht
      schreibt.push(...schreibZiele(w).ziele);
      if (['cp', 'mv', 'install', 'rsync', 'ditto'].includes(p)) {
        const args = ohneSchalter(r), ziel = wertVon(r, ['-t'], ['--target-directory'])[0] ?? args.at(-1);
        // In einen Ordner: jede Quelle landet unter ihrem Namen darin. Ist das Ziel eine Datei, zählt nur sie (cp engine.json /tmp/kopie.json fragte vorher)
        if (ziel && (args.length > 2 || /\/$/.test(ziel) || [...basen].some(o => istOrdner(resolve(o, heimPfad(ziel)))))) for (const q of args) schreibt.push(join(ziel, basename(q)));
        if (p === 'mv') schreibt.push(...args);
      }
      if (['rm', 'rmdir', 'unlink', 'chmod', 'chown', 'chgrp', 'chflags', 'xattr', 'shred', 'trash'].includes(p)) baeume.push(...ohneSchalter(r));
      const huelle = HUELLE.has(p) || /^[-0-9]/.test(programm), deutet = SHELLS.test(p) || DOLMETSCHER.test(p) || INTERPRETER.test(p);
      // Auch Programme außerhalb der bekannten Lese-Werkzeuge können ausdrückliche Pfade öffnen. Beim Interpreter gehört nur das Skript zum Aufruf
      //seine weiteren Argumente zählen (python3 -m json.tool ~/privat/x ging vorher durch).
      if (!huelle && p !== 'git' && !HIER_LESEN.has(p)) {
        const i = deutet ? r.findIndex((x, k) => !x.startsWith('-') || /^-[A-Za-z]*m$/.test(r[k - 1] ?? '')) : -1;
        for (const [k, arg] of r.entries()) {
          if (k === i) continue;
          const wert = arg.replace(/^-{0,2}[\w-]+=/, ''), klar = wortPfad(wert, b.werte, wurzel);
          if (klar != null && pfadNachAussen(wert, klar) && !adresseImText.test(klar)) liest.push(wert);
          // Windows-Pfad mit „\“: Nach der Zerlegung steht C:Usersanderenotiz.txt da und zählte als Datei im Projekt
          else { const nativ = nativesZiel(wert, command); if (nativ) liest.push(nativ); }
        }
      }
      // Unbekanntes Programm mit einer Rechte-Datei als Argument
      if (!huelle && !deutet && !KENNT.has(p)) for (const arg of r) {
        const wert = arg.replace(/^-{1,2}[\w-]+=/, '');
        if (wert && !wert.startsWith('-')) fremd.push(wert); else if (/^-[A-Za-z]./.test(arg)) fremd.push(arg.slice(2));
      }
      if (HIER_LESEN.has(p) || WIN_LESEN.test(w.join(' '))) {
        const sucht = SUCHT.test(p);
        // F-162: Ordner, deren Inhalt dieses Programm durchsucht (grep -r, rg, find … -exec). Nur Dateinamen oder Zahl: -l, -L, -c, -q, --files…, --count, --quiet
        const durchsucht = sucht || (p === 'find' && r.some(x => /^-(exec|execdir|ok|okdir)$/.test(x)));
        const nurNamen = sucht && r.some(x => /^-[A-Za-z]*[lLcq][A-Za-z]*$/.test(x) || /^--(files-with-matches|files-without-match|files|count|count-matches|quiet|silent)$/.test(x));
        const vorSuche = liest.length;
        // w.leer: ein leeres Wort fiel beim Zerlegen weg (grep '' datei): dann zählt jedes Wort als Pfad
        let musterOffen = sucht && !w.leer && !r.some(x => /^(-e|-f|--regexp|--file|--files|--type-list)$/.test(x) || /^--(regexp|file)=/.test(x) || /^-[A-Za-z]*[ef]$/.test(x));
        if (!r.length || r.every(x => x.startsWith('-'))) liest.push('.');
        for (const [i, x] of r.entries()) {
          if (p === 'find' && /^-(exec|execdir|ok|okdir)$/.test(x)) break;   // der Befehl dahinter steht selbst in der Liste
          if (x === '{}') continue;   // Fundstelle von find: liegt unter den geprüften Suchordnern
          if (sucheGeheim(x)) return 'Zugangsdaten oder private Benutzerdaten';
          if ((sucht || p === 'find') && (MUSTER_SCHALTER.test(r[i - 1] ?? '') || MUSTER_GLEICH.test(x) || /^-g./.test(x))) {
            if (geheimMuster(x.replace(MUSTER_GLEICH, '').replace(/^-g/, ''))) return 'Suche nach Zugangsdaten';
            continue;
          }
          if (adresseImText.test(x) || x === '-') continue;
          if (sk && i === sk.stelle) continue;   // das Skript von sed oder awk ist kein Pfad
          if (sk && /^(-e|--expression|-v|-F|--assign|--field-separator)$/.test(r[i - 1] ?? '')) continue;
          const arg = x.replace(/^(?:--[^=]+|if|of)=/, '').replace(/^-[fgC]/, '');
          if (sucheGeheim(arg)) return 'Suche nach Zugangsdaten';
          if (!arg || arg.startsWith('-')) continue;
          if (musterOffen && !x.startsWith('-')) { musterOffen = false; continue; }   // das Suchmuster ist kein Pfad (grep -n "foo.*bar" datei fragte vorher)
          liest.push(arg);
        }
        if (durchsucht) { const orte = liest.slice(vorSuche); for (const o of orte.length ? orte : ['.']) sucheIn.push([o, !nurNamen]); }
      } else if (SUCHT.test(p)) { const orte = ohneSchalter(r).slice(1); for (const o of orte.length ? orte : ['.']) sucheIn.push([o, true]); }   // ag, ack: F-162
    }
    // Windows-Pfade aus dem rohen Text (siehe windowsPfade): am Mac und unter Linux fremd, unter Windows gegen die freien Orte geprüft
    const win = windowsLiest(command);
    if (win.length && !WIN) riegel(V.fremd);
    else liest.push(...win.map(q => q.replace(/^\$env:(\w+)/i, '%$1%')));
    for (const basis of basen) {
      for (const x of schreibt) {
        const ps = pfade(x, basis, b.werte); if (!ps) { riegel(V.schreibziel); continue; }
        for (const q of ps) { const g = pruefe(q, basis, true); if (riegel(g)) return g; }
      }
      for (const x of baeume) for (const q of pfade(x, basis, b.werte) ?? []) { const g = pruefe(q, basis, 'baum'); if (riegel(g)) return g; }
      for (const x of liest) {
        const ps = pfade(x, basis, b.werte); if (!ps) { riegel(V.lesepfade); continue; }
        for (const q of ps) { const g = pruefe(q, basis, false); if (riegel(g)) return g; }
      }
      for (const x of fremd) for (const q of pfade(x, basis, b.werte) ?? []) {
        const g = pruefe(q, basis, true);
        if (g.startsWith('ändert die Rechte') && !vorsicht(g)) return 'Rechte-Datei als Argument eines Programms, das schreiben kann';
        if (g === V.seite) riegel(g);   // Code der Seite als Argument eines unbekannten Programms: Vorsicht wie das Schreiben selbst
      }
      if (geheim.length || geheimKaputt) {   // F-162
        // Geheim-Datei als Wort irgendeines Programms (python3 skript.py ausgabe/geheim.json, jq . ausgabe/geheim.json)
        for (const w of b.liste) for (const arg of w.slice(1)) {
          const wert = arg.replace(/^-{1,2}[\w-]+=/, ''); if (!wert || wert.startsWith('-') || adresseImText.test(wert)) continue;
          for (const q of pfade(wert, basis, b.werte) ?? []) { const ziel = resolve(basis, heimPfad(q)); if (istGeheim(ziel) || istGeheim(regelOrt(ziel))) return GEHEIM_GRUND; }
        }
        for (const [x, zeilen] of sucheIn) for (const q of pfade(x, basis, b.werte) ?? []) { const g = geheimSuche(resolve(basis, heimPfad(q)), zeilen); if (g) return g; }
      }
    }
    return vorrang(gruende);
  }
  // Fremde Werkzeuge (MCP-Server): Die Namen ihrer Felder kennt die Engine nicht. Jeder Text darin, der ein Pfad oder ein Befehl sein kann, zählt wie bei
  // den eigenen Werkzeugen. Bei „Alles erlauben“ lief sonst mcp__…__lesen { path: "~/.ssh/id_rsa" } ohne Karte. bashKarte: Prüfung eines Befehls (agent.mjs)
  function fremd(input, bashKarte = bash) {
    const texte = [];
    (function sammle(x, schluessel, tiefe) {
      if (texte.length > 400 || tiefe > 6) return;
      if (typeof x === 'string') texte.push([schluessel, x]);
      else if (Array.isArray(x)) for (const y of x) sammle(y, schluessel, tiefe + 1);
      else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) sammle(y, k, tiefe + 1);
    })(input, '', 0);
    const gruende = [], riegel = (g) => { if (g) gruende.push(g); return !!g && !vorsicht(g); };   // Riegel vor Vorsicht
    for (const [k, s] of texte) {
      if (/^(command|cmd|befehl|script|skript|shell|bash|code)$/i.test(k)) { const g = bashKarte(s); if (riegel(g)) return g; continue; }
      if (s.length > 1024 || /\n/.test(s) || adresseImText.test(s)) continue;
      if (!/^(?:~(?:\/|$)|\/|\.\.?\/|[A-Za-z]:[\\/])/.test(s) && !/pfad|path|file|datei|dir|ordner|folder|cwd/i.test(k)) continue;
      // Lesen und Schreiben beide prüfen: ~/.claude/settings.json liegt außerhalb der freien Orte (Vorsicht) und ist eine Rechte-Datei (Riegel)
      const g = vorrang([pruefe(s, wurzel, false), pruefe(s, wurzel, true)]); if (riegel(g)) return g;
    }
    return vorrang(gruende);
  }
  return { lesen, schreiben: p => pruefe(p, wurzel, true), bash, nach, fremd };
}

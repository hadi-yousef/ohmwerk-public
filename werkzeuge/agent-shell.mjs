// Befehle der Shell zerlegen, für die Rechte im Agent-Chat. Eine Datei, die alle Prüfungen teilen: „Immer“ (agent-immer.mjs),
// der Vorsatz „Arbeitet selbst“ (agent-heikel.mjs) und der Riegel (agent-riegel.mjs). Keine Abhängigkeiten.
//   teile(befehl)   → [{ woerter, schreibt, ziele }] je Teil (ziele: Dateien hinter > >> &> >&) (getrennt durch ; && || | & Zeilenumbruch), oder null, wenn etwas versteckt läuft
//   entfalten(befehl) → [äußere Zeile, innere Zeilen …] oder null: $( ), Backticks, <( ), >( ) und Heredocs aufgelöst
//   befehle(befehl) → { versteckt, zuViel, liste: [[programm, …argumente]], ziele: [Umleitungsziele], werte: { x: 'wert' } aus x=wert }: jeder einfache Befehl, auch der in Hüllen (env, xargs, sudo, timeout …),
//                     in sh -c / bash -lc / eval und hinter find -exec. Hüllen haben Schalter, die sich nicht sicher trennen lassen; darum zählt
//                     ab jedem Wort hinter der Hülle ein möglicher Befehl (lieber einmal zu viel prüfen als einen übersehen).
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Zerlegt einen Befehl in Teile (getrennt durch ; && || | & und Zeilenumbruch) und Wörter, Anführungszeichen wie die Shell.
// null: Es läuft etwas Verstecktes ($( ), Backticks, <( ), Heredoc) oder ein Anführungszeichen ist offen.
export function teile(befehl) {
  const s = String(befehl ?? ''), aus = [];
  let woerter = [], wort = '', inWort = false, q = null, ziel = null, schreibt = false, ziele = [], quellen = [];
  const wortEnde = () => {
    if (inWort) { if (ziel === 'aus') { if (wort !== '/dev/null') schreibt = true; ziele.push(wort); } else if (ziel === 'ein') quellen.push(wort); else woerter.push(wort); ziel = null; }
    wort = ''; inWort = false;
  };
  const teilEnde = () => { wortEnde(); if (woerter.length || schreibt || quellen.length) aus.push({ woerter, schreibt, ziele, ...(quellen.length ? { quellen } : {}) }); woerter = []; schreibt = false; ziele = []; quellen = []; ziel = null; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (q === "'") { if (c === "'") q = null; else wort += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === '\\' && '"\\$`'.includes(n ?? '')) { wort += n; i++; }
      else if (c === '`' || (c === '$' && n === '(')) return null;
      else wort += c;
      continue;
    }
    if (c === "'" || c === '"') { q = c; inWort = true; continue; }
    if (c === '\\') { if (n === '\n') { i++; continue; } wort += n ?? ''; i++; inWort = true; continue; }
    if (c === '`' || (c === '$' && n === '(') || ((c === '<' || c === '>') && n === '(')) return null;
    if (c === '<' && n === '<') return null;   // Heredoc: Text, der als Code oder Datei weitergeht
    if (c === ' ' || c === '\t') { wortEnde(); continue; }
    if (c === '\n' || c === ';' || c === '(' || c === ')') { teilEnde(); continue; }   // ( … ): die Befehle darin zählen einzeln
    if (c === '&') {
      if (n === '&') { teilEnde(); i++; continue; }
      if (n === '>') { wortEnde(); i++; if (s[i + 1] === '>') i++; ziel = 'aus'; continue; }   // &> datei
      teilEnde(); continue;   // im Hintergrund
    }
    if (c === '|') { teilEnde(); if (n === '|' || n === '&') i++; continue; }
    if (c === '>') {
      if (inWort && /^\d+$/.test(wort)) { wort = ''; inWort = false; } else wortEnde();   // 2> …: die Zahl ist der Kanal, kein Wort
      if (n === '>' || n === '|') i++;   // >> hängt an, >| überschreibt auch mit noclobber
      // 2>&1, >&-: kein Ziel auf der Platte. >&datei und >>&datei schreiben dagegen in die Datei (zsh und bash)
      if (s[i + 1] === '&') { i++; let j = i + 1; while (/[\d-]/.test(s[j] ?? '')) j++; if (j > i + 1 && /^[\s;&|()<>]?$/.test(s[j] ?? '')) { i = j - 1; continue; } }
      ziel = 'aus'; continue;
    }
    if (c === '<') { wortEnde(); ziel = 'ein'; continue; }
    wort += c; inWort = true;
  }
  if (q) return null;
  teilEnde();
  return aus;
}

const name = (w) => String(w ?? '').split('/').pop();
// Wörter der Shell vor oder nach einem Befehl, Hüllen, die einen anderen Befehl ausführen, Shells mit -c (wie im Riegel, agent-riegel.mjs)
const VORWORT = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', 'done', 'fi', 'esac', ';;', 'time']);
// Gegenprüfung 18.11.2026: dazu Starter von Paketen und weitere Hüllen. „npx tsx -e …“ oder „npm exec -- node -e …“ führten Code aus,
// ohne dass der Befehl dahinter in der Liste stand.
export const HUELLE = new Set(['env', 'nohup', 'command', 'exec', 'caffeinate', 'nice', 'timeout', 'sudo', 'xargs', 'builtin', 'arch', 'stdbuf', 'unbuffer', 'doas', 'chronic', 'watch', 'parallel',
  'npx', 'bunx', 'pnpx', 'uvx', 'setsid', 'taskpolicy', 'gtimeout', 'ionice', 'noglob', 'nocorrect', 'xcrun', 'rlwrap', 'script', 'sandbox-exec', 'entr', 'watchexec', 'flock']);
// Paket-Werkzeuge, die mit diesem Unterbefehl einen anderen Befehl starten (npm exec -- node -e …, uv run python -c …)
const STARTER = { npm: /^(exec|x)$/, pnpm: /^(exec|dlx)$/, yarn: /^(exec|dlx)$/, bun: /^x$/, uv: /^(run|x)$/, poetry: /^run$/, pipx: /^run$/, mise: /^(exec|x)$/, direnv: /^exec$/, pdm: /^run$/, hatch: /^run$/ };
// Wörter, die Variablen setzen: export x=wert zählt wie x=wert
const SETZT = new Set(['export', 'local', 'declare', 'typeset', 'readonly']);
const SHELL = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
export const ZUWEISUNG = /^[A-Za-z_][A-Za-z0-9_]*=/;

// Höchstens so viele einfache Befehle je Zeile; darüber gilt die Zeile als „zu verschachtelt“ (dann Karte). Ohne Grenze und ohne Merken lief
// „env env env … true“ exponentiell: 40 Wörter 2,9 s, 60 Wörter Speicher voll und der Agenten-Dienst brach ab (Prüfung 16.11.2026).
const MAX_BEFEHLE = 400;
function sammeln(woerter, tiefe, aus, leer = false) {
  const roh = (woerter ?? []).map(String);
  let w = roh.filter((x) => x !== '');
  leer ||= roh.length !== w.length;   // ein leeres Wort ('' oder "") fiel weg: Wer die Stellung der Wörter deutet (grep '' datei), muss das wissen
  // Nur Zuweisungen (x=rm): merken, damit „$x -rf ordner“ als rm erkannt wird (Prüfung 16.11.2026); sonst fallen sie vorne weg
  if (w.length && w.every((x) => ZUWEISUNG.test(x))) { for (const x of w) { const i = x.indexOf('='); aus.vars.set(x.slice(0, i), x.slice(i + 1)); } return; }
  while (w.length && (VORWORT.has(w[0]) || ZUWEISUNG.test(w[0]))) w = w.slice(1);
  if (SETZT.has(w[0])) for (const x of w.slice(1)) if (ZUWEISUNG.test(x)) { const i = x.indexOf('='); aus.vars.set(x.slice(0, i), x.slice(i + 1)); }
  const v = /^\$\{?([A-Za-z_]\w*)\}?$/.exec(w[0] ?? ''); if (v && aus.vars.has(v[1]) && !String(aus.vars.get(v[1])).includes(ERSETZT)) w = [...String(aus.vars.get(v[1])).split(/\s+/).filter(Boolean), ...w.slice(1)];
  if (!w.length) return;
  if (tiefe > 6 || aus.liste.length >= MAX_BEFEHLE) { aus.zuViel = true; return; }
  const k = w.join('\0'); if (aus.gesehen.has(k)) return; aus.gesehen.add(k);   // dieselbe Wortfolge nur einmal (Hüllen hintereinander)
  if (leer) w.leer = true;
  aus.liste.push(w);
  const p = name(w[0]), rest = w.slice(1);
  if (HUELLE.has(p) || STARTER[p]?.test(rest.find((x) => !x.startsWith('-')) ?? '')) { if (p === 'command' && /^-[vV]$/.test(rest[0] ?? '')) return;   // command -v node fragt nur, ob es node gibt
    for (let i = 0; i < rest.length; i++) sammeln(rest.slice(i), tiefe + 1, aus, leer); return; }
  if (p === 'find') { rest.forEach((x, i) => { if (/^-(exec|execdir|ok|okdir)$/.test(x)) sammeln(rest.slice(i + 1).filter((y) => y !== ';' && y !== '+'), tiefe + 1, aus, leer); }); return; }
  if (p === 'eval') return zeile(rest.join(' '), tiefe + 1, aus);
  if (SHELL.has(p)) {
    const i = rest.findIndex((x) => /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
    const skript = i < 0 ? undefined : rest.slice(i + 1).find((x) => !x.startsWith('-'));
    if (skript !== undefined) zeile(skript, tiefe + 1, aus);
  }
}
function zeile(befehl, tiefe, aus) {
  const zeilen = entfalten(befehl);
  if (!zeilen) { aus.versteckt = true; return; }
  for (const z of zeilen) { const t = teile(z); if (!t) { aus.versteckt = true; continue; } for (const teil of t) { aus.ziele.push(...teil.ziele); aus.quellen.push(...teil.quellen ?? []); sammeln(teil.woerter, tiefe, aus); } }
}
export function befehle(befehl) {
  const aus = { versteckt: false, zuViel: false, liste: [], ziele: [], quellen: [], gesehen: new Set(), vars: new Map() };
  zeile(String(befehl ?? ''), 0, aus);
  aus.werte = Object.fromEntries(aus.vars); delete aus.gesehen; delete aus.vars;
  return aus;
}

// Verschachtelte Befehle auflösen: Vorher galt jede Zeile mit $( ), Backticks oder Heredoc als „verdeckt“. In echten Gesprächen kam
// so bei 145 von 5004 Befehlen eine Karte, meist für Commits mit Heredoc-Text, in dem „push“ oder „open“ vorkam (gezählt 16.11.2026). Jetzt:
//   · Heredoc-Text ist Daten (cat <<EOF > datei), außer er geht an eine Shell oder einen Interpreter (bash <<EOF, python3 - <<EOF, … | sh): dann Code.
//   · $( … ), ` … `, <( … ), >( … ): der innere Befehl zählt als eigene Zeile, an seiner Stelle steht in der äußeren ERSETZT (⟨$⟩). Was dort am Ende
//     steht, weiß niemand vorher: agent-heikel.mjs fragt, wenn ein riskantes Programm so einen Teil bekommt (rm $(printf -- -rf) ordner).
export const ERSETZT = '\u27e8$\u27e9';
// $(mktemp -d) und $(mktemp -d -t name) ergeben einen neuen, leeren Ordner im Temp-Ordner des Systems, nie einen anderen Ort.
// Vorher stand an ihrer Stelle \u27e8$\u27e9, und \u201eW=$(mktemp -d)/wt \u2026 cd "$W"\u201c galt als unbestimmter Arbeitsordner: Karte auf jeder Stufe, auch bei
// \u201eAlles erlauben\u201c (Ohmwerk, 16.12.2026 02:29, Pr\u00fcfung in einer eigenen Arbeitskopie). Mit Vorlage (mktemp -d /pfad/XXXX) bleibt es unbestimmt.
const MKTEMP_ORDNER = /^\s*mktemp\s+(?:-d|--directory)(?:\s+-q)?(?:\s+-t\s+[\w.-]+)?\s*$/;
export const MKTEMP_ORT = join(tmpdir(), 'mktemp-ordner');
// null, wenn sich das nicht sicher trennen lässt (offene Klammer oder Anführungszeichen, zu tief).
// Heredoc an eine Shell: der Text ist Shell-Code (prüfen). An einen anderen Interpreter (python3, node …): Code in dessen Sprache, nicht als Shell lesbar,
// wie python3 -c (bei „Arbeitet selbst“ ohne Karte, so wie bisher). An osascript: als osascript -e prüfen (Webseiten öffnen). Sonst Daten (cat, tee …).
const SHELL_EMPFAENGER = /(^|[\s;&|(])(sh|bash|zsh|dash|ksh|fish|eval|source|\.)(\s|$)/, OSA_EMPFAENGER = /(^|[\s;&|(])osascript(\s|$)/;
const shellWort = (t) => `'${String(t).replace(/'/g, `'\\''`)}'`;
export function entfalten(befehl, tiefe = 0) {
  if (tiefe > 6) return null;
  const innen = [];
  // 1. Heredocs: Kopfzeile behalten (als Eingabe aus einer Datei „X“), Körper weg oder als Code
  let s = String(befehl ?? '').replace(/<<(-?)[ \t]*(['"]?)([A-Za-z_][\w-]*)\2([^\n]*)\n([\s\S]*?)\n[ \t]*\3[ \t]*(?=\n|$)/g, (m, strich, q, marke, rest, koerper, off, ganz) => {
    const davor = ganz.slice(ganz.lastIndexOf('\n', off) + 1, off);
    if (SHELL_EMPFAENGER.test(` ${davor} `) || /\|\s*(sh|bash|zsh|dash|ksh)\b/.test(rest)) innen.push(koerper);
    else if (OSA_EMPFAENGER.test(` ${davor} `) || /\|\s*osascript\b/.test(rest)) innen.push(`osascript -e ${shellWort(koerper)}`);
    return ` ${rest}`;
  });
  if (/<<(?!<)/.test(s.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, ''))) return null;   // Heredoc ohne Ende
  // 2. Befehlsersetzung und Prozess-Ersetzung, von außen nach innen (in einfachen Anführungszeichen ist alles Text)
  let aus = '', q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], n = s[i + 1];
    if (q === "'") { aus += c; if (c === "'") q = null; continue; }
    if (c === '\\') { aus += c + (n ?? ''); i++; continue; }
    if (c === "'" && q !== '"') { q = "'"; aus += c; continue; }
    if (c === '"') { q = q === '"' ? null : '"'; aus += c; continue; }
    const auf = (c === '$' || ((c === '<' || c === '>') && !q)) && n === '(';
    if (auf || c === '`') {
      let j = i + (c === '`' ? 1 : 2), tiefeK = 1, qq = null;
      for (; j < s.length; j++) {
        const d = s[j];
        if (qq) { if (d === qq) qq = null; else if (d === '\\' && qq === '"') j++; continue; }
        if (d === '\\') { j++; continue; }
        if (d === "'" || d === '"') { qq = d; continue; }
        if (c === '`') { if (d === '`') { tiefeK = 0; break; } continue; }
        if (d === '(') tiefeK++; else if (d === ')' && --tiefeK === 0) break;
      }
      if (tiefeK !== 0) return null;
      const inner = s.slice(i + (c === '`' ? 1 : 2), j), wo = /^\s*(?:which|command\s+-v|type\s+-[pP])\s+([\w.+-]+)\s*$/.exec(inner);
      innen.push(inner); aus += wo ? wo[1] : MKTEMP_ORDNER.test(inner) ? MKTEMP_ORT : ERSETZT; i = j; continue;   // $(which python3) ist python3
    }
    aus += c;
  }
  if (q) return null;
  const tief = [];
  for (const t of innen) { const z = entfalten(t, tiefe + 1); if (!z) return null; tief.push(...z); }
  return [aus, ...tief];
}

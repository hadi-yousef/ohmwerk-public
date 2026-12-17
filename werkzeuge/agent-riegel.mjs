// „Codex-Regeln mit ‚allow‘ im Chat der Vorlage?“: „Nur Risikoreiches fragen (git push, curl, open)“.
// steht, auch nicht mit -c nur für diesen Lauf (gemessen 14.11.2026, codex-cli 0.169.0). Darum zwei Schichten:
//  1. Freigabeweg (agent.mjs, entscheiden): risiko(befehl) findet git push, curl oder open in einem Befehl, für den Claude oder Codex fragt.
//     Dann kommt immer eine Karte, auch bei „Arbeitet selbst“ und „Alles erlauben“, und „Immer“ gibt es dafür nicht.
//  2. PATH-Riegel (werkzeuge/riegel/git, curl, open): liegt vorne im PATH von Codex (Codex startet ohne Login-Shell, sonst setzt /etc/zprofile
//     /usr/bin wieder nach vorn). Führt Codex git push, curl oder open ohne Frage aus, fragt der Riegel über den Socket des Agenten-Dienstes
//     nach (POST /api/app/agent/<id>/riegel): Die Engine stellt die Karte, der Befehl endet sofort ohne zu laufen („steht zur Freigabe“).
//     (freigeben, freigabeNehmen). Warten lassen ging nicht: Codex gibt einem Befehl nur kurz Zeit und arbeitet dann weiter (echter Lauf
//     14.11.2026, Antwort nach 20 s: Codex startete denselben curl ein zweites Mal, beim nächsten Lauf antwortete er, bevor der Befehl fertig
//     war, und las das Ergebnis nicht mehr). In der Sandbox von Codex (CODEX_SANDBOX) gibt es keinen Weg zur Engine: Dort lehnt der Riegel ab
//     und sagt Codex, er soll mit Freigabe anfragen. Dann kommt die Karte über Schicht 1 (Codex wartet selbst auf die Antwort), und einmal
//     erlaubt, läuft der Befehl danach außerhalb der Sandbox ohne zweite Karte.
// Grenzen: Ein Aufruf mit vollem Pfad (/usr/bin/curl) geht am PATH vorbei, ebenso Programme, die selbst ins Netz gehen (node, python3).
// Unter Windows ist der PATH-Riegel aus (nicht geprüft); Schicht 1 gilt dort auch.
//   risiko(befehl)          → Grund als Text oder ''
//   risikoWorte(worte)      → { grund, worte } für einen einzelnen Befehl als Wörter (worte: ab dem riskanten Programm)
//   risikoListe(befehl)     → alle riskanten Befehle einer Zeile als Wörter
//   riegelUmgebung(env, …)  → Umgebung für Codex mit dem Riegel vorne im PATH
//   node werkzeuge/agent-riegel.mjs frage <programm> [argumente …]   (ruft der Riegel auf; Ende 0 = erlaubt, 1 = nicht ausführen)
import { realpathSync } from 'node:fs';
import { request } from 'node:http';
import { delimiter, join } from 'node:path';
import { teile } from './agent-immer.mjs';
import { adressGrund, adressZiele } from './fenster.mjs';
import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer
import { befehle, entfalten, ERSETZT } from './agent-shell.mjs';

export const RIEGEL_ORDNER = join(import.meta.dirname, 'riegel');
export const RIEGEL_NAME = 'Riegel der Engine';
// Für die Anleitung von Codex im Chat
export const RIEGEL_SATZ = ` git push, Hochladen mit curl, Webseiten öffnen (open, osascript) fragt ${N.wer} jedes Mal über eine Karte. Meldet der Riegel der Engine, dass ein Befehl zur Freigabe steht, starte ihn nicht noch einmal: Sobald ${N.wer} entschieden hat, bekommst du eine Nachricht, und erst dann führst du ihn aus.`;
export const riegelNachricht = (befehl, erlaubt) => (erlaubt ? `${N.Wer} hat auf der Karte erlaubt:\n${befehl}\nFühre genau diesen Befehl jetzt noch einmal aus und mach dann weiter.`
  : `${N.Wer} hat auf der Karte abgelehnt:\n${befehl}\nFühre ihn nicht aus.`);

const name = (w) => String(w ?? '').split('/').pop();
// Wörter der Shell vor oder nach einem Befehl, Hüllen, die einen anderen Befehl ausführen, Shells mit -c
const VORWORT = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}', 'done', 'fi', 'esac', ';;', 'time']);
const HUELLE = new Set(['env', 'nohup', 'command', 'exec', 'caffeinate', 'nice', 'timeout', 'sudo', 'xargs', 'builtin', 'arch', 'stdbuf', 'unbuffer']);
const SHELL = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish']);
const GIT_WERT = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env']);   // Schalter vor dem Unterbefehl mit Wert
const RISIKO = { curl: 'curl: lädt hoch', open: 'open: öffnet eine Webseite', push: 'git push: lädt hoch', osascript: 'osascript: öffnet eine Adresse oder einen Browser', win: `öffnet etwas auf ${N.gen('Bildschirm', 'dem')} (Windows)` };
// oder einem Browser fragen; Finder, Systemereignisse und anderes gehen weiter ohne Karte. Muster aus werkzeuge/riegel/osascript der WorldWideWebEngine.
export const OSASCRIPT_MUSTER = /open\s+location|https?:\/\/|file:\/\/|mailto:|safari|google chrome|chromium|firefox|brave|microsoft edge|opera|vivaldi|\barc\b|orion/i;
const WIN_OEFFNEN = new Set(['start', 'explorer', 'msedge', 'chrome', 'firefox', 'iexplore', 'brave', 'opera']);
const curlMethode = (x, n) => (/^(-X|--request)$/.test(x) ? n ?? '' : /^-X./.test(x) ? x.slice(2) : /^--request=/.test(x) ? x.slice(10) : null);
const curlHochladen = (r) => r.some((x, i) => { const m = curlMethode(x, r[i + 1]); if (m !== null) return !/^(GET|HEAD)$/i.test(m); return x.includes(ERSETZT) || /^-[A-Za-z]*[dFT]/.test(x) || /^--(data|form|upload-file|json|post)/.test(x); });
const openWebseite = (r) => r.some((x, i) => x.includes(ERSETZT) || /^[a-z][\w+.-]*:/i.test(x) && !/^file:/i.test(x) || /\.(html?|webloc|url|xhtml|svg)$/i.test(x) || /^(https?|file):/i.test(x)
  || (/^-[a-zA-Z]*[ab]$/.test(x) && /safari|chrome|chromium|firefox|brave|edge|opera|vivaldi|arc|orion|browser/i.test(r[i + 1] ?? '')));
const winName = (w) => name(w).replace(/^.*\\/, '').toLowerCase().replace(/\.exe$/, '');

// Sucht riskante Befehle in einem Befehl als Wörter (ohne ; && |) und sammelt sie in aus: [{ grund, worte }]. worte: der riskante Befehl
// selbst, Programm ohne Pfad (für die Freigabe nach einer Karte)
function suchen(woerter, tiefe, aus) {
  let w = (woerter ?? []).map(String).filter((x) => x !== '');
  while (w.length && (VORWORT.has(w[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) w = w.slice(1);
  if (!w.length || tiefe > 4) return;
  const p = name(w[0]), rest = w.slice(1), pw = winName(w[0]);
  // Ordner gehen ohne Karte (in echten Gesprächen 150 Karten für curl ohne Hochladen bei 5004 Befehlen). Ein Teil aus $( ) kann alles sein: fragen.
  if (p === 'curl') { if (curlHochladen(rest)) aus.push({ grund: RISIKO.curl, worte: [p, ...rest] }); return; }
  if (p === 'open') { if (openWebseite(rest)) aus.push({ grund: RISIKO.open, worte: [p, ...rest] }); return; }
  if (p === 'osascript') { if (OSASCRIPT_MUSTER.test(rest.join(' '))) aus.push({ grund: RISIKO.osascript, worte: [p, ...rest] }); return; }
  if (WIN_OEFFNEN.has(pw) || (pw === 'rundll32' && /url\.dll|shell32\.dll/i.test(rest.join(' ')))) { aus.push({ grund: RISIKO.win, worte: [pw, ...rest] }); return; }
  if (pw === 'cmd' && rest.some((x) => /^\/[ck]$/i.test(x))) return zeileSuchen(rest.slice(rest.findIndex((x) => /^\/[ck]$/i.test(x)) + 1).join(' '), tiefe + 1, aus);
  if ((pw === 'powershell' || pw === 'pwsh') && (/\bstart-process\b|\bstart\s|invoke-item|\bii\s/i.test(rest.join(' ')))) { aus.push({ grund: RISIKO.win, worte: [pw, ...rest] }); return; }
  if (p === 'git') {
    let r = rest; while (r.length && r[0].startsWith('-')) r = r.slice(GIT_WERT.has(r[0]) ? 2 : 1);
    if (r[0] === 'push') aus.push({ grund: RISIKO.push, worte: ['git', ...rest] });
    return;
  }
  if (p === 'command' && /^-[vV]$/.test(rest[0] ?? '')) return;   // command -v curl: fragt nur, ob es curl gibt
  // Hülle (sudo -u x curl …, xargs -n1 open, timeout 10 git push …): ihre Schalter sind nicht sicher zu trennen, darum ab jedem Wort prüfen
  if (HUELLE.has(p)) {
    // xargs hängt Wörter aus der Eingabe an, die erst beim Ausführen bekannt sind (xargs open < liste mit Adressen): wie ein Teil aus $( )
    const dazu = p === 'xargs' ? [ERSETZT] : [];
    for (let i = 0; i < rest.length; i++) { const vor = aus.length; suchen([...rest.slice(i), ...dazu], tiefe + 1, aus); if (aus.length > vor) return; }
    return;
  }
  // find … -exec curl {} \;
  if (p === 'find') { rest.forEach((x, i) => { if (/^-(exec|execdir|ok|okdir)$/.test(x)) suchen(rest.slice(i + 1), tiefe + 1, aus); }); return; }
  // sh -c 'skript', zsh -lc "…", eval "…": der Text dahinter ist wieder ein Befehl
  if (p === 'eval') return zeileSuchen(rest.join(' '), tiefe + 1, aus);
  if (SHELL.has(p)) {
    const i = rest.findIndex((x) => /^-[A-Za-z]*c[A-Za-z]*$/.test(x));
    const skript = i < 0 ? undefined : rest.slice(i + 1).find((x) => !x.startsWith('-'));
    if (skript !== undefined) zeileSuchen(skript, tiefe + 1, aus);
  }
}
function zeileSuchen(befehl, tiefe, aus) {
  const s = String(befehl ?? ''), z = entfalten(s);
  // Verschachtelt ($( ), Backticks, Heredoc): jede Zeile, die wirklich läuft, einzeln (vorher galt jede solche Zeile als verdeckt, 145 Karten)
  if (z && z.length > 1) { for (const x of z) zeileSuchen(x, tiefe + 1, aus); return; }
  const t = teile(z ? z[0] : s);   // z[0]: ohne Heredoc-Text
  // Verdeckt ($( ), Backticks, Heredoc, offenes Anführungszeichen): lieber einmal zu viel fragen
  if (!t) { if (/(^|[^\w.\/-])(curl|open)([\s"'`);|&]|$)|\bgit\b[^;&|\n]*\spush\b/.test(s)) aus.push({ grund: 'verdeckter Befehl mit git push, curl oder open' }); return; }   // nicht zu trennen: lieber fragen
  for (const teil of t) suchen(teil.woerter, tiefe, aus);
}
const gefunden = (f) => { const aus = []; f(aus); return aus; };
export const risikoWorte = (woerter) => gefunden((aus) => suchen(woerter, 0, aus))[0] ?? { grund: '' };
export const risiko = (befehl) => gefunden((aus) => zeileSuchen(befehl, 0, aus))[0]?.grund ?? '';
export const risikoListe = (befehl) => gefunden((aus) => zeileSuchen(befehl, 0, aus)).filter((r) => r.worte).map((r) => r.worte);

// Ein Befehl als Zeile für die Karte (Wörter mit Leerzeichen oder Zeichen der Shell in einfachen Anführungszeichen)
export const zeile = (worte) => worte.map((w) => (/^[\w@%+=:,./~-]+$/.test(w) ? w : `'${String(w).replace(/'/g, `'\\''`)}'`)).join(' ');

export async function risikoAufruf(worte) {
  const r = risikoWorte(worte);
  if (r.grund) return r;
  for (const ziel of adressZiele('Bash', { command: zeile(worte) })) {
    const grund = await adressGrund(ziel);
    if (grund) return { grund, worte };
  }
  return r;
}

// noch einmal am Riegel vorbei. Der soll dann nicht ein zweites Mal fragen. Jede Freigabe gilt einmal und FREIGABE_MS lang (Wahl, nicht gemessen:
// Zeit zwischen „Erlauben“ und dem Start des Befehls).
const FREIGABE_MS = 120e3;
export function freigeben(g, befehl, jetzt = Date.now()) {
  const zugriffe = new Map(risikoListe(befehl).map(w => [JSON.stringify(w), w]));
  for (const [exe, ...args] of befehle(befehl).liste) {
    const w = [name(exe), ...args];
    if (adressZiele('Bash', { command: zeile(w) }).length) zugriffe.set(JSON.stringify(w), w);
  }
  const neu = [...zugriffe.values()].map((worte) => ({ schluessel: JSON.stringify(worte), bis: jetzt + FREIGABE_MS }));
  g.riegelFrei = [...(g.riegelFrei ?? []).filter((f) => f.bis > jetzt), ...neu];
}
export function freigabeNehmen(g, worte, jetzt = Date.now()) {
  const s = JSON.stringify(worte), i = (g.riegelFrei ?? []).findIndex((f) => f.schluessel === s && f.bis > jetzt);
  if (i < 0) return false;
  g.riegelFrei.splice(i, 1); return true;
}

// Umgebung für Codex: der Riegel vorne im PATH, dazu wohin er fragt (Socket des Agenten-Dienstes) und für welches Gespräch
export function riegelUmgebung(env, { adresse, gespraech, node = process.execPath }) {
  if (process.platform === 'win32') return env;
  const pfad = String(env.PATH ?? '').split(delimiter).filter((d) => d && d !== RIEGEL_ORDNER);
  return { ...env, PATH: [RIEGEL_ORDNER, ...pfad].join(delimiter), ENGINE_RIEGEL: RIEGEL_ORDNER, ENGINE_RIEGEL_ADRESSE: adresse, ENGINE_RIEGEL_GESPRAECH: gespraech, ENGINE_RIEGEL_NODE: node };
}

// Nachfragen bei der Engine (Socket oder http://…): { erlaubt } oder { erlaubt: false, offen: true } (Karte steht) oder { erlaubt: false, grund }
function fragen(adresse, gespraech, worte) {
  return new Promise((ok, nein) => {
    const http = /^https?:\/\//.test(adresse), u = http ? new URL(adresse) : null;
    const r = request({ ...(http ? { host: u.hostname, port: u.port } : { socketPath: adresse }), path: `/api/app/agent/${encodeURIComponent(gespraech)}/riegel`, method: 'POST', agent: false,
      headers: { Host: http ? u.host : 'localhost', 'Content-Type': 'application/json' } }, (a) => {
      let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; });
      a.on('end', () => { try { const o = JSON.parse(t); a.statusCode === 200 ? ok(o) : nein(new Error(o.fehler ?? `Antwort ${a.statusCode}`)); } catch { nein(new Error(`Antwort ${a.statusCode}`)); } });
    });
    r.on('error', nein);
    r.end(JSON.stringify({ worte, ort: process.cwd() }));
  });
}

async function frageLauf([programm, ...args]) {
  const worte = [name(programm), ...args], r = await risikoAufruf(worte);
  if (!r.grund) return 0;
  const befehl = zeile(worte), adresse = process.env.ENGINE_RIEGEL_ADRESSE, gespraech = process.env.ENGINE_RIEGEL_GESPRAECH;
  const sag = (t) => process.stderr.write(`${RIEGEL_NAME}: ${t}\n`);
  if (process.env.CODEX_SANDBOX) {
    sag(`„${befehl}“ (${r.grund}) braucht ${N.gen('Freigabe', 'die')} und läuft nicht in der Sandbox. Führe den Befehl noch einmal mit Freigabe aus (sandbox_permissions: "require_escalated", mit Begründung), dann entscheidet ${N.wer} auf einer Karte.`);
    return 1;
  }
  if (!adresse || !gespraech) { sag(`„${befehl}“ (${r.grund}) braucht ${N.gen('Freigabe', 'die')}, aber es ist kein Gespräch der Engine bekannt. Nicht ausgeführt.`); return 1; }
  try {
    const a = await fragen(adresse, gespraech, worte);
    if (a.erlaubt) return 0;
    if (a.offen) sag(`„${befehl}“ (${r.grund}) steht zur Freigabe: ${N.Wer} entscheidet auf einer Karte im Chat. Nicht ausgeführt. Starte den Befehl nicht noch einmal und warte nicht darauf: Sobald ${N.wer} entschieden hat, bekommst du eine Nachricht. Mach bis dahin mit anderem weiter oder beende deinen Zug mit einem kurzen Satz.`);
    else sag(`${N.Wer} hat „${befehl}“ nicht erlaubt${a.grund ? ` (${a.grund})` : ''}. Nicht ausgeführt.`);
  } catch (e) {
    sag(`„${befehl}“ (${r.grund}) braucht ${N.gen('Freigabe', 'die')}, aber der Agenten-Dienst antwortet nicht (${e.code ?? e.message}). Nicht ausgeführt.`);
  }
  return 1;
}

const hauptskript = () => { try { return realpathSync(process.argv[1]) === import.meta.filename; } catch { return false; } };
if (process.argv[2] === 'frage' && hauptskript()) process.exitCode = await frageLauf(process.argv.slice(3));

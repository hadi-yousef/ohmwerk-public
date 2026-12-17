// Was „Immer in diesem Gespräch“ im Agent-Chat freigibt. Vorher galt
// „Immer“ für ein ganzes Werkzeug: Ein „Immer“ beim ersten `python3 … wunsch` ließ dort danach jeden Bash-Befehl ohne Frage durch, auch
// `printf '' > public/ws.css`, `git commit` und `sh app/bauen.sh --einbauen`. Jetzt gilt „Immer“ bei Bash nur für den Befehlsanfang: das Programm, bei Programmen mit Unterbefehl oder
// Skript dazu das nächste Wort („git status“, „node werkzeuge/stand.mjs“, „npm run check“). Ein Befehl mit mehreren Teilen (&&, ;, |) geht nur
// ohne Frage, wenn jeder Teil freigegeben ist. Nie über „Immer“ (dann kommt jedes Mal die Karte): Löschen,
// Überschreiben mit >, versteckte Befehle ($( ), Backticks, Heredoc), Code aus der Zeile (node -e, python3 -c, sh -c) und alles Heikle aus
// agent-selbst.mjs (hochladen, sudo, Zugangsdaten …). Keine Abhängigkeiten außer agent-selbst.mjs.
//   bashSchluessel(befehl) → { schluessel: ['git status', …] } oder { grund: 'löscht' }
import { heikel } from './agent-heikel.mjs';   // Vorsatz vor agent-selbst.mjs: Zugangsdaten auch unter Windows-Pfaden
import { teile } from './agent-shell.mjs';   // Zerlegen wie die Shell (eigene Datei, damit agent-heikel.mjs es auch nutzt)
export { teile };

const LOESCHEN = new Set(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash', 'truncate']);
// Programme, deren Bedeutung das nächste Wort bestimmt (Unterbefehl oder Skript)
const UNTERBEFEHL = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'npx', 'pip', 'pip3', 'uv', 'cargo', 'go', 'swift', 'docker', 'brew', 'make', 'kubectl', 'deno', 'launchctl', 'defaults', 'gh']);
const SKRIPT = new Set(['node', 'python', 'python3', 'sh', 'bash', 'zsh', 'ruby', 'perl', 'php', 'osascript', 'Rscript', 'tsx', 'ts-node']);
// Code aus der Zeile: das Programm führt aus, was dahinter steht
const ZEILENCODE = { node: ['-e', '--eval', '-p', '--print'], python: ['-c'], python3: ['-c'], sh: ['-c'], bash: ['-c'], zsh: ['-c'], ruby: ['-e'], perl: ['-e', '-E'], php: ['-r'], osascript: ['-e'], deno: ['eval'], bun: ['-e', '--eval'] };
const HUELLE = new Set(['env', 'time', 'nohup', 'command', 'exec', 'caffeinate', 'nice', 'timeout']);
// Wörter der Shell: vor einem Befehl (do, then, if …) fallen weg; Kopf einer Schleife (for x in …) ist kein Befehl; Abschluss (done, fi …) auch nicht
const VORWORT = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{']), KOPFWORT = new Set(['for', 'select', 'case', 'function']), ENDWORT = new Set(['done', 'fi', 'esac', '}', ';;']);

const name = (p) => String(p).split('/').pop();
// Schalter von git vor dem Unterbefehl, die nichts ausführen und nichts umleiten; -C <ordner> zählt auch dazu. Jeder andere (-c <einstellung>,
// --exec-path, --git-dir, --config-env …) kann ein fremdes Programm starten oder ein anderes Repo meinen: dann kein „Immer“
const GIT_HARMLOS = new Set(['--no-pager', '-P', '--no-optional-locks', '--literal-pathspecs', '--no-replace-objects', '--no-advice']);
// Schalter von xargs mit eigenem Wert (xargs -n 1 rm: die 1 ist kein Programm, F-063)
const XARGS_WERT = new Set(['-n', '-P', '-I', '-L', '-s', '-E', '-d', '-a', '--max-args', '--max-procs', '--replace', '--max-lines', '--max-chars', '--eof', '--delimiter', '--arg-file']);
// Schlüssel eines Teils: Programm, bei Unterbefehl oder Skript dazu das nächste Wort; { grund } wenn „Immer“ hier nicht gelten darf.
// Zuweisungen vorne (FOO=1 npm test) gehören zum Schlüssel: PATH=/tmp/x:$PATH git status ist nicht „git status“ (F-065), sondern ein eigener Befehl.
function schluessel(woerter, tiefe = 0) {
  let w = woerter.filter((x) => x !== ''), vorne = [];
  if (tiefe > 4) return { grund: 'zu tief verschachtelt' };
  if (KOPFWORT.has(w[0])) return { leer: true };   // for x in a b: die Wörter danach sind Daten
  for (;;) {
    while (w.length && (VORWORT.has(w[0]) || ENDWORT.has(w[0]))) w = w.slice(1);
    while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) { vorne.push(w[0]); w = w.slice(1); }   // FOO=1 vorne: gehört zum Schlüssel
    if (!w.length) return vorne.length ? { schluessel: vorne.join(' ') } : { leer: true };
    if (!HUELLE.has(name(w[0]))) break;
    const h = name(w[0]); w = w.slice(1);
    // Hüllen mit Schaltern: deren Werte lassen sich nicht sicher vom Programm trennen (timeout -s KILL 10 rm, caffeinate -t 10 rm, exec -a foo rm
    // gaben den Schlüssel „10“ bzw. „foo“, Prüfung 16.11.2026). Bekannt sind nur nice -n <zahl> und time -p; sonst kein „Immer“.
    while (w.length && w[0].startsWith('-')) {
      if (h === 'nice' && w[0] === '-n' && /^-?\d+$/.test(w[1] ?? '')) { w = w.slice(2); continue; }
      if (h === 'time' && w[0] === '-p') { w = w.slice(1); continue; }
      return { grund: `${h} mit Schaltern (${w[0]})` };
    }
    if (h === 'timeout' && w.length) w = w.slice(1);   // die Dauer
  }
  const mit = (k) => ({ schluessel: [...vorne, k].join(' ') });
  const prog = w[0], n = name(prog), rest = w.slice(1);
  if (LOESCHEN.has(n)) return { grund: 'löscht' };
  if (n === 'find' && rest.includes('-delete')) return { grund: 'löscht' };
  // Auch angehängt (-c'…', -e'…', --eval=…) und zusammengesetzt (python3 -Bc …): Prüfung 16.11.2026
  if (ZEILENCODE[n]?.some((f) => rest.some((x) => x === f || (f.startsWith('--') ? x.startsWith(`${f}=`) : f.length === 2 && new RegExp(`^-[A-Za-z]*${f[1]}`).test(x) && !x.startsWith('--'))))) return { grund: 'führt Code aus der Zeile aus' };
  // find … -exec <befehl> ;: der gestartete Befehl zählt wie ein eigener (find -exec sh -c "…" ist Code aus der Zeile, F-078)
  if (n === 'find' && rest.some((x) => /^-(exec|execdir|ok|okdir)$/.test(x))) {
    const innen = [];
    for (let i = 0; i < rest.length; i++) {
      if (!/^-(exec|execdir|ok|okdir)$/.test(rest[i])) continue;
      let j = i + 1; while (j < rest.length && rest[j] !== ';' && rest[j] !== '+') j++;
      const k = schluessel(rest.slice(i + 1, j), tiefe + 1);
      if (k.grund) return k; if (k.schluessel) innen.push(k.schluessel);
      i = j;
    }
    return mit(`find -exec ${innen.join(' -exec ')}`);
  }
  if (n === 'xargs') {
    let r = rest; while (r.length && r[0].startsWith('-')) r = r.slice(XARGS_WERT.has(r[0]) ? 2 : 1);
    if (!r.length) return mit('xargs');
    const k = schluessel(r, tiefe + 1);
    return k.grund ? k : mit(`xargs ${k.schluessel ?? ''}`.trim());
  }
  if (UNTERBEFEHL.has(n)) {
    let r = rest;
    if (n === 'git') {
      while (r.length && r[0].startsWith('-')) {
        if (r[0] === '-C') { r = r.slice(2); continue; }   // git -C <ordner> status
        if (GIT_HARMLOS.has(r[0])) { r = r.slice(1); continue; }
        return { grund: `git mit ${r[0]} vor dem Unterbefehl` };
      }
    }
    const sub = r[0];
    if (!sub || sub.startsWith('-')) return mit(prog);
    if (n === 'git' && /^(rm|clean)$/.test(sub)) return { grund: 'löscht' };
    if (/^(npm|pnpm|yarn|bun|uv)$/.test(n) && /^(run|exec|x)$/.test(sub) && r[1] && !r[1].startsWith('-')) return mit(`${prog} ${sub} ${r[1]}`);
    return mit(`${prog} ${sub}`);
  }
  if (SKRIPT.has(n)) {
    const i = rest.findIndex((x) => !x.startsWith('-'));
    if (i < 0) return mit(prog);
    if (rest[i - 1] === '-m') return mit(`${prog} ${rest.slice(0, i + 1).join(' ')}`);   // python3 -m modul
    // Schalter vor dem Skript gehören zum Schlüssel: node -r /tmp/x.js skript.mjs lädt fremden Code (wie NODE_OPTIONS, F-065)
    return mit([prog, ...rest.slice(0, i + 1)].join(' '));
  }
  return mit(prog);
}

export function bashSchluessel(befehl) {
  const t = teile(befehl);
  if (!t) return { grund: 'führt versteckte Befehle aus' };
  const h = heikel('Bash', { command: String(befehl ?? '') });
  if (h) return { grund: h };
  const aus = [];
  for (const teil of t) {
    if (teil.schreibt) return { grund: 'schreibt mit > in eine Datei' };
    const s = schluessel(teil.woerter);
    if (s.grund) return { grund: s.grund };
    if (s.schluessel) aus.push(s.schluessel);
  }
  return aus.length ? { schluessel: [...new Set(aus)] } : { grund: 'leerer Befehl' };
}

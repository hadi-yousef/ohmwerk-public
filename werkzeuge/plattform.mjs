// Alles, was je System anders ist, an einem Ort.
import { spawn, spawnSync } from 'node:child_process';
import { connect, createServer } from 'node:net';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, extname, join, relative, isAbsolute, dirname, sep } from 'node:path';

export const istWin = process.platform === 'win32';
export const istMac = process.platform === 'darwin';
// Startet ein Agent (Claude Code, T3) den Server, erbt der Server dessen Sitzung: das Konto (CLAUDE_CONFIG_DIR, etwa ~/.claude-team), die
// Sitzungskennung und den Nachrichten-Anschluss. Der Agent-Chat der Engine liefe dann über das Konto dieses Agenten statt über die Anmeldung
// des Rechners. Darum fallen diese Werte für alle Kinder weg. Ein bewusst
// gesetztes CLAUDE_CONFIG_DIR (ohne Agenten-Sitzung) bleibt. Ein anderes Konto gezielt: ENGINE_CLAUDE_KONTO=<Ordner>.
const SITZUNG = ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_SSE_PORT', 'CLAUDE_PID', 'CLAUDE_EFFORT',
  'CLAUDE_AGENT_SDK_VERSION', 'T3CODE_THREAD_ID',
  'ENGINE_AGENT_KONTO', 'ENGINE_GESPRAECH'];   // Konto-Marke und Gespräch eines Chats der Engine (konten.mjs › kontoUmgebung, F-042; agent.mjs): gelten nur für das, was der Agent im Chat startet
const ausAgent = (quelle) => SITZUNG.some((k) => k in quelle);
export function eigeneUmgebung(quelle = process.env) {
  const env = { ...quelle };
  for (const k of SITZUNG) delete env[k];
  if (ausAgent(quelle)) delete env.CLAUDE_CONFIG_DIR;
  if (quelle.ENGINE_CLAUDE_KONTO) env.CLAUDE_CONFIG_DIR = quelle.ENGINE_CLAUDE_KONTO;
  return env;
}
// Umgebung für Programme außerhalb der Engine: eigeneUmgebung() ohne jeden Laufzeit-Wert der Engine, also ohne alle ENGINE_*
// (auch das Kennzeichen ENGINE_HEIMAT), AUFNAHMEN_ORDNER und PORT. Öffnete die Engine die App einer anderen Engine mit open, gab macOS ihr die ganze
// Umgebung mit, und deren Wächter nahm Agenten-Ordner und Dienst dieser Engine. Das Konto, das ENGINE_CLAUDE_KONTO für den Chat dieser Engine wählt, gilt
// draußen auch nicht: CLAUDE_CONFIG_DIR bleibt dann, wie es ohne die Wahl wäre. Agenten im Chat bekommen weiter eigeneUmgebung() (sie brauchen die Werte
// für Werkzeuge der eigenen Engine); geschützt wird beim Empfänger (werkzeuge/heimat.mjs). Für eigene Startwege einer Engine, die fremde Programme
// oder andere Engines starten: spawn(…, { env: fremdeUmgebung() }).
// Dazu eigene Laufzeit-Namen der Engine aus engine.json → heimat.namen.
// Hier selbst gelesen, nicht aus heimat.mjs (Vorlage 0.6.1): Tests legen plattform.mjs allein in eine Kopie, mit einem Import wurden sie rot.
// Dieselbe Regel wie eigeneLaufzeitNamen() in heimat.mjs; tests/heimat.test.mjs prüft, dass beide gleich zählen.
let laufzeitNamen = null;
export function eigeneNamen(wurzel = join(import.meta.dirname, '..')) {
  if (laufzeitNamen && laufzeitNamen.wurzel === wurzel) return laufzeitNamen.namen;
  let l = []; try { l = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).heimat?.namen ?? []; } catch { /* ohne engine.json */ }
  const namen = (Array.isArray(l) ? l : []).filter((n) => typeof n === 'string' && /^[A-Z][A-Z0-9_]*$/.test(n) && !/^(PATH|HOME|USER|SHELL|TMPDIR|TEMP|TMP|LANG|PWD|NODE_|NPM_|DYLD_|LD_|LC_)/.test(n) && n !== 'ENGINE_' && !n.startsWith('ENGINE_HEIMAT'));
  laufzeitNamen = { wurzel, namen }; return namen;
}
const LAUFZEIT = (k) => /^ENGINE_/i.test(k) || /^(AUFNAHMEN_ORDNER|PORT)$/i.test(k) || eigeneNamen().some((n) => (n.endsWith('_') ? k.startsWith(n) : k === n));
export function fremdeUmgebung(quelle = process.env) {
  const env = eigeneUmgebung(quelle);
  for (const k of Object.keys(env)) if (LAUFZEIT(k)) delete env[k];
  if (quelle.ENGINE_CLAUDE_KONTO) { if (quelle.CLAUDE_CONFIG_DIR && !ausAgent(quelle)) env.CLAUDE_CONFIG_DIR = quelle.CLAUDE_CONFIG_DIR; else delete env.CLAUDE_CONFIG_DIR; }
  return env;
}
// Vorgabe für spawn: unter Windows kein aufblitzendes Konsolenfenster, Umgebung ohne geerbte Agenten-Sitzung (eine eigene env bleibt, wie sie ist)
export const mitVorgabe = (opts = {}) => ({ windowsHide: true, ...opts, env: opts.env ?? eigeneUmgebung() });

// Datei oder Ordner mit dem Standardprogramm öffnen bzw. im Finder (Windows: Explorer) zeigen. Für Knöpfe wie „Öffnen“ und „Im Finder zeigen“.
// ENGINE_NICHT_OEFFNEN=1 (Prüfungen, Tests): nichts starten, nur melden, was geöffnet würde.
export const dateiManager = istWin ? 'Explorer' : 'Finder';
// Fremde Programme (open, explorer, xdg-open, Blender) bekommen keine Laufzeit-Werte der Engine (F-182, fremdeUmgebung). Blender braucht keine:
// blenderArgs() gibt ihm alles über die Befehlszeile.
const losgeloest = (befehl, args) => { const k = spawn(befehl, args, mitVorgabe({ detached: true, stdio: 'ignore', env: fremdeUmgebung() })); k.on('error', () => {}); k.unref(); };
export function oeffnen(pfad) {
  if (!existsSync(pfad)) throw new Error('Datei nicht gefunden');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { pfad, art: statSync(pfad).isDirectory() ? 'ordner' : 'datei', probe: true };
  if (istMac) losgeloest('open', [pfad]); else if (istWin) losgeloest('explorer.exe', [pfad]); else losgeloest('xdg-open', [pfad]);
  return { pfad, art: statSync(pfad).isDirectory() ? 'ordner' : 'datei' };
}
export function zeigen(pfad) {
  if (!existsSync(pfad)) throw new Error('Datei nicht gefunden');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { pfad, probe: true };
  if (istMac) losgeloest('open', ['-R', pfad]); else if (istWin) losgeloest('explorer.exe', [`/select,${pfad}`]); else losgeloest('xdg-open', [dirname(pfad)]);
  return { pfad };
}

const ausfuehrbar = (p) => { try { if (!statSync(p).isFile()) return false; if (!istWin) accessSync(p, constants.X_OK); return true; } catch { return false; } };
function imPfad(name) {
  const endungen = istWin ? ['.exe', ''] : [''];
  for (const d of String(process.env.PATH ?? '').split(delimiter).filter(Boolean)) for (const e of endungen) { const p = join(d.replace(/^"(.*)"$/, '$1'), name + e); if (ausfuehrbar(p)) return p; }
  return null;
}
// Ordner der WinGet-Verknüpfungen (dort legt winget Befehle ab)
const wingetLinks = () => (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links') : null);
// Neueste nvm-Fassungen zuerst: <~/.nvm/versions/node/<fassung>/bin/<name>
function nvm(name) { try { const d = join(homedir(), '.nvm', 'versions', 'node'); return readdirSync(d).sort().reverse().map((x) => join(d, x, 'bin', name)); } catch { return []; } }
// Umgebung zuerst (CLAUDE_BIN, CODEX_BIN): ein .mjs/.js startet mit Node (Ersatz in den Prüfungen), sonst muss es ausführbar sein
function ausUmgebung(variable) {
  const v = process.env[variable]; if (!v) return undefined;
  return /\.m?js$/.test(v) && existsSync(v) ? { befehl: process.execPath, vorne: [v], pfad: v, quelle: variable } : ausfuehrbar(v) ? { befehl: v, vorne: [], pfad: v, quelle: variable } : null;
}

// (~/.local/bin), die alte lokale Installation (~/.claude/local), Homebrew bzw. WinGet, npm (auch unter nvm), zuletzt PATH. Unter Windows legt
// npm nur eine .cmd an, die ohne Shell nicht startet: dort das cli.js des Pakets mit Node. Gesucht wird bei jeder Anfrage neu (frisch
// installiert erscheint der Knopf ohne Neustart). Ergebnis { befehl, vorne, pfad, quelle } oder null; starten mit spawn(c.befehl, [...c.vorne, ...args]).
export function claudeCode() {
  const u = ausUmgebung('CLAUDE_BIN'); if (u !== undefined) return u;
  const h = homedir(), exe = istWin ? 'claude.exe' : 'claude', als = (pfad, quelle) => ({ befehl: pfad, vorne: [], pfad, quelle });
  const orte = [[join(h, '.local', 'bin', exe), 'Benutzerordner'], ...(istWin
    ? [[wingetLinks() && join(wingetLinks(), exe), 'WinGet']]
    : [[join(h, '.claude', 'local', 'claude'), 'alte lokale Installation'], ['/opt/homebrew/bin/claude', 'Homebrew'], ['/usr/local/bin/claude', '/usr/local/bin'],
      [join(h, '.npm-global', 'bin', 'claude'), 'npm'], ...nvm('claude').map((p) => [p, 'npm (nvm)'])])];
  for (const [p, q] of orte) if (p && ausfuehrbar(p)) return als(p, q);
  const cli = istWin && process.env.APPDATA && join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'cli.js');
  if (cli && existsSync(cli)) return { befehl: process.execPath, vorne: [cli], pfad: cli, quelle: 'npm' };
  const p = imPfad('claude'); return p ? als(p, 'PATH') : null;
}

// 13.11.2026), die neueste zuerst. `lokal` nur für Tests.
export function codexApp(lokal = process.env.LOCALAPPDATA) {
  const d = lokal && join(lokal, 'OpenAI', 'Codex', 'bin');
  try { return readdirSync(d).map((x) => join(d, x, 'codex.exe')).filter(ausfuehrbar).sort((x, y) => statSync(y).mtimeMs - statSync(x).mtimeMs); } catch { return []; }
}
// OpenAI Codex (zweiter Motor im Agent-Chat), gebaut wie claudeCode(): CODEX_BIN, Homebrew, ~/.local/bin, npm (auch nvm), WinGet, Codex-App, unter Windows
// das codex.js aus dem npm-Paket @openai/codex (eine .cmd bräuchte eine Shell), PATH. Ergebnis { befehl, vorne, pfad, quelle } oder null.
export function codexCli() {
  const u = ausUmgebung('CODEX_BIN'); if (u !== undefined) return u;
  const h = homedir(), exe = istWin ? 'codex.exe' : 'codex', als = (pfad, quelle) => ({ befehl: pfad, vorne: [], pfad, quelle });
  const orte = istWin ? [[join(h, '.local', 'bin', exe), 'Benutzerordner'], [wingetLinks() && join(wingetLinks(), exe), 'WinGet'], ...codexApp().map((p) => [p, 'Codex-App'])]
    : [['/opt/homebrew/bin/codex', 'Homebrew'], ['/usr/local/bin/codex', '/usr/local/bin'], [join(h, '.local', 'bin', 'codex'), 'Benutzerordner'], [join(h, '.npm-global', 'bin', 'codex'), 'npm'], ...nvm('codex').map((p) => [p, 'npm (nvm)'])];
  for (const [p, q] of orte) if (p && ausfuehrbar(p)) return als(p, q);
  const js = istWin && process.env.APPDATA && join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  if (js && existsSync(js)) return { befehl: process.execPath, vorne: [js], pfad: js, quelle: 'npm' };
  const p = imPfad('codex'); return p ? als(p, 'PATH') : null;
}

// T3 Code: das Befehlszeilen-Werkzeug der Desktop-App, damit die
// Engine T3-Chats auflisten und beantworten kann. T3 legt es als ~/.t3/bin/t3 an und nennt den Pfad in T3CODE_CLI_PATH. Unter Windows nur eine echte
// .exe (eine .cmd bräuchte eine Shell). Ergebnis { befehl, vorne } oder null; starten mit spawn(befehl, [...vorne, ...args]).
export function t3Cli() {
  const als = (p) => ({ befehl: p, vorne: [] });
  const v = process.env.T3CODE_CLI_PATH; if (v && ausfuehrbar(v) && (!istWin || /\.exe$/i.test(v))) return als(v);
  const p = join(homedir(), '.t3', 'bin', istWin ? 't3.exe' : 't3'); if (ausfuehrbar(p)) return als(p);
  const q = imPfad('t3'); return q ? als(q) : null;
}

// Papierkorb.
// Mac ~/Papierkorb/<JJJJ-MM-TT>-<thema>, Windows C:\Papierkorb\<JJJJ-MM-TT>-<thema>. ENGINE_PAPIERKORB lenkt um (Prüfungen).
// Ein Ziel im Papierkorb wird nie ersetzt: Wer Dateien oder Ordner unter festen Namen hineinschiebt, nennt sie in
// belegt (Pfade unterhalb des Ordners). Liegt dort schon eine davon, bekommt er einen neuen Ordner mit Uhrzeit (<JJJJ-MM-TT>-<thema>-<HHMMSS>), sonst den
// Ordner des Tages. Einzelne Dateien, die in denselben Ordner kommen, sichert papierkorbZiel().
const uhr = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
export function papierkorbZiel(ziel) {
  if (!existsSync(ziel)) return ziel;
  let ende = ''; try { if (statSync(ziel).isFile()) ende = extname(ziel); } catch { /* Ordner */ }   // bei Dateien die Endung behalten (x-153012.json)
  const stamm = ende ? ziel.slice(0, -ende.length) : ziel, u = uhr();
  let p = `${stamm}-${u}${ende}`; for (let i = 2; existsSync(p); i++) p = `${stamm}-${u}-${i}${ende}`;
  return p;
}
export function papierkorb(thema, { belegt = [] } = {}) {
  if (!/^[\w-]+$/.test(thema)) throw new Error(`Papierkorb: ungültiges Thema „${thema}“`);
  const d = new Date(), tag = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let p = join(process.env.ENGINE_PAPIERKORB || (process.env.ENGINE_DATEN ? join(process.env.ENGINE_DATEN, 'papierkorb') : istWin ? 'C:\\Papierkorb' : join(homedir(), 'Papierkorb')), `${tag}-${thema}`);   // ENGINE_DATEN: werkzeuge/stand.mjs
  if (belegt.some((r) => existsSync(join(p, r)))) p = papierkorbZiel(p);   // der Ordner des Tages existiert dann: ein neuer mit Uhrzeit
  mkdirSync(p, { recursive: true }); return p;
}

// Liegt pfad unterhalb von ordner? Sicherheitsprüfung für jeden Dateiserver (über relative statt startsWith, auch unter Windows richtig)
export function darunter(ordner, pfad) { const r = relative(ordner, pfad); return !!r && !r.startsWith('..') && !isAbsolute(r); }

// Kinder, die mit dem Server (oder einem Werkzeug wie 3d/werkzeuge/teile.mjs) enden sollen: mitnehmen() merkt sie bis zu ihrem Ende,
// kinderBeenden() beendet die noch lebenden samt Enkeln
const KINDER = new Set();
export function mitnehmen(kind) { if (kind?.pid) { KINDER.add(kind); kind.once('exit', () => KINDER.delete(kind)); } return kind; }
export const kinderZahl = () => KINDER.size;
export function kinderBeenden(signal) {
  for (const k of KINDER) if (k.exitCode === null && k.signalCode === null) try { baumBeenden(k, signal); } catch { /* schon weg */ }
  KINDER.clear();
}

// zuerst die Umgebungsvariable, dann die üblichen Orte, zuletzt PATH. Ergebnis: Pfad oder null.
function ersterDa(variable, orte, name) {
  const v = process.env[variable]; if (v) return ausfuehrbar(v) ? v : null;
  for (const p of orte) if (p && ausfuehrbar(p)) return p;
  return imPfad(name);
}
const PF = () => process.env.ProgramFiles || 'C:\\Program Files';
export function blender() {
  const orte = istMac ? ['/Applications/Blender.app/Contents/MacOS/Blender', join(homedir(), 'Applications', 'Blender.app', 'Contents', 'MacOS', 'Blender')] : [];
  if (istWin) { const bf = join(PF(), 'Blender Foundation'); try { for (const d of readdirSync(bf).filter((x) => /^Blender\b/i.test(x)).sort().reverse()) orte.push(join(bf, d, 'blender.exe')); } catch { /* nicht da */ } }
  return ersterDa('BLENDER', orte, 'blender');
}
export const git = () => ersterDa('GIT', istMac ? ['/usr/bin/git', '/opt/homebrew/bin/git'] : [], 'git');
export const pdftoppm = () => ersterDa('PDFTOPPM', istMac ? ['/opt/homebrew/bin/pdftoppm', '/usr/local/bin/pdftoppm'] : [], 'pdftoppm');
export const pdfinfo = () => ersterDa('PDFINFO', istMac ? ['/opt/homebrew/bin/pdfinfo', '/usr/local/bin/pdfinfo'] : [], 'pdfinfo');
// Chrome (sonst Chromium oder Edge) für Prüfungen der Oberfläche ohne Fenster (tests/agent-leer.test.mjs, agent-auswahl.test.mjs; aus der
export const chrome = () => ersterDa('CHROME', istMac ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(homedir(), 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'), '/Applications/Chromium.app/Contents/MacOS/Chromium']
  : istWin ? [join(PF(), 'Google', 'Chrome', 'Application', 'chrome.exe'), join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'), join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe')] : [],
istWin ? 'chrome' : 'google-chrome');

// Temporäre Komponentendaten mit dem Wegwerfprofil des PDF-Baus aufräumen (F-158).
// Ohne die Laufzeit-Werte der Engine: Chrome ist ein fremdes Programm
export function chromeTemp(profil, windows = istWin) {
  if (!windows) return {};
  const temp = join(profil, 'temp');
  mkdirSync(temp, { recursive: true });
  return { env: { ...fremdeUmgebung(), TEMP: temp, TMP: temp } };
}


// Ein Werkzeug laufen lassen und seine Ausgabe als Text holen; scheitert es oder fehlt es: null. Nie mit Shell.
// Fremde Programme (gh, ffmpeg, pdftoppm, git, t3 …) bekommen keine Laufzeit-Werte der Engine: fremdeUmgebung(). Vorher erbten sie
// ENGINE_DATEN, ENGINE_AGENT_ORDNER, ENGINE_HEIMAT und PORT, und ein Werkzeug, das selbst eine andere Engine startet, gab ihr die Werte dieser Engine.
// { eigene: true }: für den seltenen Aufruf, der die Werte braucht (ein eigenes Skript der Engine).
export function laufen(prog, args, { ms = 30000, cwd, eigene = false } = {}) {
  return new Promise((ok) => {
    if (!prog) return ok(null);
    const k = spawn(prog, args.map(String), mitVorgabe({ cwd, stdio: ['ignore', 'pipe', 'ignore'], env: eigene ? eigeneUmgebung() : fremdeUmgebung() })); let aus = '';
    const uhr = setTimeout(() => { try { k.kill(); } catch { /* */ } }, ms); uhr.unref?.();
    k.stdout.setEncoding('utf8').on('data', (d) => { if (aus.length < 2e7) aus += d; });   // F-132: Text erst nach ganzen Zeichen, sonst zerbricht ein Umlaut an der Grenze zweier Blöcke
    k.on('error', () => { clearTimeout(uhr); ok(null); });
    k.on('close', (code) => { clearTimeout(uhr); ok(code === 0 ? aus : null); });
  });
}

// In Blender öffnen: eine.blend direkt, ein Modell (.glb,.gltf,
// .stl, .obj, .fbx, .usdz) in einer leeren Szene importiert. ENGINE_NICHT_OEFFNEN=1: nichts starten, nur melden, was gestartet würde.
const IMPORT = { glb: 'bpy.ops.import_scene.gltf(filepath=P)', gltf: 'bpy.ops.import_scene.gltf(filepath=P)', stl: 'bpy.ops.wm.stl_import(filepath=P)', obj: 'bpy.ops.wm.obj_import(filepath=P)',
  fbx: 'bpy.ops.import_scene.fbx(filepath=P)', usdz: 'bpy.ops.wm.usd_import(filepath=P)' };
export function blenderArgs(datei) {
  const e = String(datei).split('.').pop().toLowerCase();
  if (e === 'blend') return [datei];
  if (!IMPORT[e]) return null;
  // Leere Szene, Modell hinein, Ansicht darauf. Der Pfad geht als JSON-Text hinein (gültiger Python-Text, keine Shell dazwischen).
  return ['--factory-startup', '--python-expr', `import bpy\nP = ${JSON.stringify(datei)}\nbpy.ops.wm.read_homefile(use_empty=True)\n${IMPORT[e]}`];
}
export function blenderOeffnen(datei) {
  if (!existsSync(datei)) throw new Error('Datei nicht gefunden');
  const args = blenderArgs(datei); if (!args) throw new Error('Dieses Format öffnet Blender nicht');
  const b = blender(); if (!b) throw new Error('Blender nicht gefunden (Umgebungsvariable BLENDER auf das Programm setzen)');
  if (process.env.ENGINE_NICHT_OEFFNEN) return { probe: true, blender: b, args };
  losgeloest(b, args); return { blender: b, args };
}

// ── Für den Bereich 3D-Render: was 3d/werkzeuge/stufe.mjs, teile.mjs, stufen-pruefen.mjs und werkzeuge/app-stufen.mjs aus

// Liegt der Pfad unterhalb des Ordners? Wie darunter(), aber der Ordner selbst zählt mit { selbst: true }.
export function innerhalb(pfad, ordner, { selbst = false } = {}) {
  const r = relative(ordner, pfad);
  if (r === '') return selbst;
  return r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r);
}
// Pfad mit / als Trenner (für URLs, Marken und Vergleiche); am Mac ändert sich nichts
export const mitSchraegstrich = (p) => (sep === '/' ? p : p.split(sep).join('/'));
// Blender und ffmpeg für die Stufen: wie blender() bzw. die Suche nach ffmpeg, aber ohne Fund ein Fehler mit Hinweis
const noetig = (p, was, variable) => { if (p) return p; throw new Error(`${was} nicht gefunden: Umgebungsvariable ${variable} auf das Programm setzen`); };
export const blenderNoetig = () => noetig(blender(), 'Blender', 'BLENDER');
export const ffmpeg = () => noetig(ersterDa('FFMPEG', istMac ? ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'] : istWin && wingetLinks() ? [join(wingetLinks(), 'ffmpeg.exe')] : [], 'ffmpeg'), 'ffmpeg', 'FFMPEG');
export const ffprobe = () => noetig(ersterDa('FFPROBE', istMac ? ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe'] : istWin && wingetLinks() ? [join(wingetLinks(), 'ffprobe.exe')] : [], 'ffprobe'), 'ffprobe', 'FFPROBE');

// Kindprozess samt allen Enkeln beenden: Windows taskkill /T /F (kill() träfe nur den einen Prozess), sonst kind.kill(signal)
export function baumBeenden(kind, signal) {
  const pid = typeof kind === 'number' ? kind : kind?.pid;
  if (!pid) return false;
  // Schon beendet: nichts tun. Windows vergibt PIDs schnell neu, taskkill /T träfe sonst womöglich einen fremden Baum
  if (typeof kind === 'object' && (kind.exitCode !== null || kind.signalCode !== null)) return false;
  if (istWin) return spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).status === 0;
  if (typeof kind === 'number') { try { process.kill(pid, signal); return true; } catch { return false; } }
  return kind.kill(signal);
}
// Einen Befehl samt seinen Kindern beenden (Befehle als Werkzeuge, Vorlage 0.6.1): gestartet in eigener Prozessgruppe (spawn mit detached: !istWin).
// Erst SIGTERM an die Gruppe, nach 3 s SIGKILL (Wahl, wie die Wartezeit des Dienstes beim Ende auf seine Prozesse); Windows: Baum mit taskkill.
export function gruppeBeenden(kind) {
  if (!kind?.pid || kind.exitCode !== null || kind.signalCode !== null) return false;
  if (istWin) return baumBeenden(kind);
  try { process.kill(-kind.pid, 'SIGTERM'); } catch { try { kind.kill('SIGTERM'); } catch { return false; } }
  setTimeout(() => { try { process.kill(-kind.pid, 'SIGKILL'); } catch { /* schon weg */ } }, 3000).unref();
  return true;
}
// Befehlszeile eines laufenden Prozesses oder null (Windows über CIM, sonst ps); dient dazu, eine gemerkte PID vor dem Beenden zu prüfen
export function befehlszeile(pid) {
  if (!(pid > 0)) return null;
  const r = istWin
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
    : spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}
// Speicher eines laufenden Prozesses in GB oder null: Mac/Linux `ps -o rss=` (resident), Windows der Höchstwert des Arbeitssatzes
export function speicherGB(pid) {
  if (!(pid > 1)) return null;
  const r = istWin
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).PeakWorkingSet64`], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
    : spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
  const z = r.status === 0 ? Number(String(r.stdout).trim()) : NaN;
  return Number.isFinite(z) && z > 0 ? (istWin ? z / 1024 ** 3 : z / 1024 ** 2) : null;   // ps: KB; Windows: Bytes
}
// Geladene Modelle in LM Studio entladen (`lms unload --all`), bevor Blender rechnet; nur, wenn LM Studio schon läuft (lms startet es sonst selbst)
export function lmStudioLaeuft() {
  if (istWin) { const r = spawnSync('tasklist', ['/FI', 'IMAGENAME eq LM Studio.exe', '/NH'], mitVorgabe({ encoding: 'utf8', timeout: 5000 })); return /LM Studio\.exe/i.test(r.stdout ?? ''); }
  const r = spawnSync('pgrep', ['-f', 'LM Studio.app/Contents/MacOS/LM Studio'], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0 && !!(r.stdout ?? '').trim();
}
export function lmStudioEntladen({ laeuft = lmStudioLaeuft, lms = null } = {}) {
  if (!laeuft()) return false;   // nie wecken
  const bin = lms ?? [join(homedir(), '.lmstudio', 'bin', istWin ? 'lms.exe' : 'lms')].find(ausfuehrbar) ?? imPfad('lms');
  if (!bin) return false;
  return spawnSync(bin, ['unload', '--all'], { stdio: 'ignore', timeout: 20000 }).status === 0;
}
// Datei umbenennen bzw. ersetzen und Datei oder Ordner löschen; unter Windows mit Wiederholungen, solange die Datei belegt ist
const BELEGT = new Set(['EPERM', 'EBUSY', 'EACCES']), NOCHMAL = (e) => BELEGT.has(e.code) || e.code === 'ENOTEMPTY';
const warten = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export function ersetzen(von, nach) {
  if (!istWin) return renameSync(von, nach);
  for (let i = 1; ; i++) { try { return renameSync(von, nach); } catch (e) { if (i >= 8 || !BELEGT.has(e.code)) throw e; warten(Math.min(100 * i, 500)); } }
}
export function weg(pfad) {
  if (!istWin) return rmSync(pfad, { recursive: true, force: true });
  for (let i = 1; ; i++) { try { return rmSync(pfad, { recursive: true, force: true }); } catch (e) { if (i >= 10 || !NOCHMAL(e)) throw e; warten(300); } }
}

// ── Höfliches Ende ──
// Windows kennt kein SIGTERM: process.kill() und kind.kill() beenden dort hart, kein Handler läuft, nichts wird aufgeräumt (am PC gemessen am
// 13.11.2026: Der Agenten-Dienst klang allein aus, Probe-Ordner blieben gesperrt, rmSync scheiterte mit EPERM). Darum horcht ein Prozess, der
// höflich enden können soll, unter Windows zusätzlich auf einer Pipe mit seiner Prozessnummer. Wer sich dort verbindet, löst dasselbe aus wie
// SIGTERM am Mac. Die Pipe liest nichts und kann nur das. Am Mac und unter Linux bleibt es bei SIGTERM und SIGINT.
const endePipe = (pid) => `\\\\.\\pipe\\engine-ende-${pid}`;
export function endeHorchen(fn) {
  process.on('SIGTERM', () => fn('SIGTERM')); process.on('SIGINT', () => fn('SIGINT'));
  if (!istWin) return;
  const s = createServer((c) => { c.on('error', () => {}); c.destroy(); fn('SIGTERM'); });
  s.on('error', () => {}); s.listen(endePipe(process.pid)); s.unref();
}
// Einen Prozess höflich beenden: sonst SIGTERM, unter Windows über seine Ende-Pipe. Horcht er dort nicht, endet er hart wie bisher.
// Ergebnis (Promise): true = höflich zugestellt, false = hart beendet oder schon weg. Mit { hart: false } nie hart: für Prozessnummern aus einer
// Datei, die Windows inzwischen neu vergeben haben kann (die Pipe gibt es nur bei einer Engine, ein fremder Prozess bleibt unberührt).
export function hoeflichBeenden(pid, signal = 'SIGTERM', { hart: auchHart = true } = {}) {
  const hart = () => { if (istWin && !auchHart) return false; try { process.kill(pid, signal); return true; } catch { return false; } };
  if (!istWin) return Promise.resolve(hart());
  return new Promise((ok) => {
    const c = connect(endePipe(pid));
    c.on('connect', () => { c.destroy(); ok(true); });
    c.on('error', () => { hart(); ok(false); });
  });
}

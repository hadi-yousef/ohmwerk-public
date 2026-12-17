// Speicherwächter für schwere Werkzeuge (Nutzer, 2026-10-23: Mac stürzte ab – „memory overload … make a system to regulate memory usage,
// make it dynamic so it doesn't crash again“). Sechs Bild-Agenten, die Engine-Prüfung und die Sprachaufnahme liefen gleichzeitig; jeder
// startete Render-/Prüfläufe, ohne zu wissen, was die anderen belegen.
//
// 1. Einlass (dieses Modul): ein schweres Werkzeug meldet vor dem Start seinen Bedarf an – `await platz('render-frames', { bedarfGB: 0.6 })`.
//    Es startet erst, wenn verfügbarer Speicher − Reserve − (Bedarf der gerade erst gestarteten Jobs) für ihn reicht und das System nicht
//    unter Druck steht; sonst wartet es (Meldung einmal, dann still). Jeder laufende Job hat eine Marke in <ORDNER>/<pid>.json (Namen unten).
//    Kindprozesse eines angemeldeten Werkzeugs (check.mjs → check-film …) erben ENGINE_SPEICHER und melden sich nicht noch einmal an.
// 2. Wächter (tools/speicherwaechter.mjs, startet sich beim ersten Einlass selbst im Hintergrund): wird der Speicher trotzdem knapp, hält er
//    die jüngsten Jobs mit der niedrigsten Priorität an (SIGSTOP samt Kindprozessen) und setzt sie fort, sobald wieder Platz ist; bleibt es
//    kritisch, beendet er neu startbare Jobs. Andere Programme (Sprechknoten – der hat einen eigenen Wächter –, Studio, Claude) fasst er nie an.
//
// Abschalten: ENGINE_SPEICHER=aus. Stand ansehen: node tools/speicherwaechter.mjs --stand
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync, openSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { tmpdir, totalmem, freemem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Namen: Umgebungsvariable ENGINE_SPEICHER, Ordner <tmp>/engine-speicher. Übergang (speicher-uebergang.json daneben, fehlt im Produkt): Engines mit
// älterer Fassung nutzen andere Namen. Steht die Datei da, gilt ihr Ordner, und ihre Variable wird mitgelesen und mitgesetzt, damit alte und neue
// Fassungen denselben Speicher abstimmen (Marken, Wächter, Einlass der Kindprozesse).
const UEBERGANG = (() => {
  let u; try { u = JSON.parse(readFileSync(new URL('./speicher-uebergang.json', import.meta.url), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw new Error(`speicher-uebergang.json: ${e.message}`); }
  if ((u.variable != null && !/^[A-Z][A-Z0-9_]*$/.test(u.variable)) || (u.ordner != null && !/^(?!\.\.?$)[\w.-]+$/.test(u.ordner))) throw new Error('speicher-uebergang.json: „variable“ oder „ordner“ ungültig');
  return u;
})();
export const VARIABLEN = ['ENGINE_SPEICHER', ...(UEBERGANG.variable ? [UEBERGANG.variable] : [])];
export const ORDNER = join(tmpdir(), UEBERGANG.ordner || 'engine-speicher');
// Schalter aus der Umgebung: „aus“ (in irgendeiner der Variablen) schaltet ab, „waechter“ ist der Wächter selbst, sonst die pid des angemeldeten Elternprozesses
export function schalter(env = process.env) {
  const w = VARIABLEN.map((n) => env[n]).filter((x) => x != null && x !== '');
  return w.includes('aus') ? 'aus' : w.includes('waechter') ? 'waechter' : w[0] ?? '';
}
const schalterSetzen = (env, wert) => { for (const n of VARIABLEN) env[n] = wert; return env; };
const GB = 1024 ** 3;
export const GESAMT_GB = totalmem() / GB;
// Reserve, die immer frei bleiben soll: 15 % des Arbeitsspeichers, mindestens 3 GB (24-GB-Mac: 3,6 GB)
export const RESERVE_GB = Math.max(3, GESAMT_GB * 0.15);
const ANLAUF_S = 25;   // so lange zählt der Bedarf eines frisch gestarteten Jobs noch als „kommt noch“ (er hat noch nicht alles belegt)

const sysctl = (k) => { try { return execFileSync('sysctl', ['-n', k], { encoding: 'utf8' }).trim(); } catch { return null; } };

// Speicherlage jetzt: verfügbar (inkl. sofort freigebbarem Cache) und Druckstufe des Systems
export function stand() {
  let verfuegbar = freemem() / GB, druck = 'normal', swapGB = 0;
  if (process.platform === 'darwin') {
    const lvl = Number(sysctl('kern.memorystatus_level'));             // % verfügbar (wie der Sprechknoten misst)
    if (lvl > 0) verfuegbar = GESAMT_GB * lvl / 100;
    druck = { 1: 'normal', 2: 'warnung', 4: 'kritisch' }[sysctl('kern.memorystatus_vm_pressure_level')] ?? 'normal';
    const m = (sysctl('vm.swapusage') ?? '').match(/used = ([\d.]+)M/); if (m) swapGB = +m[1] / 1024;
  } else if (process.platform === 'linux') {
    try { const m = readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/); if (m) verfuegbar = +m[1] / 1024 ** 2; } catch { /* freemem */ }
  }
  // Probelauf: <ORDNER>/probe-verfuegbar (Zahl in GB, höchstens 10 min alt) täuscht eine Speicherlage vor
  try { const p = join(ORDNER, 'probe-verfuegbar'); if (Date.now() - statSync(p).mtimeMs < 600_000) { verfuegbar = +readFileSync(p, 'utf8'); druck = 'normal'; } } catch { /* kein Probelauf */ }
  if (druck === 'normal' && verfuegbar < RESERVE_GB * 0.5) druck = 'kritisch';
  else if (druck === 'normal' && verfuegbar < RESERVE_GB) druck = 'warnung';
  return { gesamtGB: GESAMT_GB, verfuegbarGB: verfuegbar, reserveGB: RESERVE_GB, druck, swapGB };
}

// nur echte Einzelprozesse (pid ≤ 1 hieße „alle“ bzw. launchd – nie anfassen)
export const lebt = (pid) => { if (!Number.isInteger(pid) || pid <= 1) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Alle Marken laufender Jobs (Marken toter Prozesse werden dabei weggeräumt)
export function jobs() {
  if (!existsSync(ORDNER)) return [];
  const out = [];
  for (const f of readdirSync(ORDNER)) {
    if (!f.endsWith('.json')) continue;
    const p = join(ORDNER, f);
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'));
      // pid null = angemeldet, Prozess startet gleich (Export: erst Platz, dann Chrome) – zählt 60 s lang mit
      if (j.pid == null ? Date.now() - j.start < 60_000 : lebt(j.pid)) out.push(j); else unlinkSync(p);
    } catch { /* halb geschrieben */ }
  }
  return out;
}

// Kurzes Schloss, damit nicht sechs Agenten gleichzeitig „genug frei“ sehen und alle starten
function schloss(fn) {
  const d = join(ORDNER, '.schloss');
  for (let i = 0; ; i++) {
    try { mkdirSync(d); break; } catch {
      try { if (Date.now() - statSync(d).mtimeMs > 10_000) rmdirSync(d); } catch { /* weg */ }
      if (i > 400) break;   // nach ~20 s ohne Schloss weiter (verwaistes Schloss)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { return fn(); } finally { try { rmdirSync(d); } catch { /* weg */ } }
}

function waechterStarten() {
  if (process.platform === 'win32') return;   // SIGSTOP gibt es unter Windows nicht – dort nur der Einlass
  const pidDatei = join(ORDNER, 'waechter.pid');
  schloss(() => {   // im Schloss: starten mehrere Werkzeuge gleichzeitig, startet trotzdem nur ein Wächter
    try { if (lebt(+readFileSync(pidDatei, 'utf8'))) return; } catch { /* läuft nicht */ }
    const log = openSync(join(ORDNER, 'waechter.log'), 'a');
    const w = spawn(process.execPath, [fileURLToPath(new URL('./speicherwaechter.mjs', import.meta.url))], { detached: true, stdio: ['ignore', log, log], env: schalterSetzen({ ...process.env }, 'waechter') });
    writeFileSync(pidDatei, String(w.pid));
    w.unref();
  });
}

const nichts = { pid() {}, frei() {} };
let NR = 0;

// Einlass: wartet, bis Platz ist; gibt { pid(neu), frei() } zurück. o.bedarfGB (geschätzter Höchstbedarf), o.prio (höher = wichtiger:
// 0 Bilder/Prüfungen, 1 Montage/Wortzeiten, 2 Export), o.neustartbar (darf bei Dauer-Notlage beendet werden), o.spaeter (der Prozess
// startet erst nach dem Einlass, z. B. Chrome eines Exports – danach handle.pid(child.pid))
const EIGENE = [];   // Abmelde-Funktionen der eigenen Einlässe dieses Prozesses
export async function platz(name, o = {}) {
  const s = schalter();
  if (s === 'aus' || s === 'waechter') return nichts;
  // Platte: wird der Plattenplatz knapp, legt tools/platte.mjs Ruhendes aufs NAS; unter der Haltegrenze wartet der Lauf.
  // Engines ohne platte.mjs sind nicht betroffen.
  if (!o.ohnePlatte && (!s || s === String(process.pid))) { let P = null; try { P = await import('./platte.mjs'); } catch (e) { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; } if (P) await P.platteEinlass(name); }
  const eigen = !o.spaeter;
  // Kindprozess eines angemeldeten Werkzeugs: ENGINE_SPEICHER trägt die pid des Elternprozesses. Trägt es die eigene pid, hat dieser Prozess die Variable
  // selbst gesetzt (erster Einlass) – dann meldet sich ein zweiter Einlass (z. B. die zweite Pflichtprüfung in fertig) wieder ganz normal an
  if (eigen && s && s !== String(process.pid)) return nichts;
  mkdirSync(ORDNER, { recursive: true });
  waechterStarten();
  // Zweiter Einlass desselben Prozesses: Seine frühere Arbeit ist vorbei (ein Werkzeug rechnet nacheinander). Ohne das Abmelden zählte sie
  // 25 s lang als „gerade gestartet“ mit, und der Prozess wartete auf sich selbst (gemessen: 24 s im Test der Teile).
  // o.mehrfach: Der Prozess hält mehrere Einlässe gleichzeitig (Server: zwei Abschriften) – dann nichts von selbst abmelden, der Aufrufer ruft frei().
  if (eigen && !o.mehrfach) for (const f of EIGENE.splice(0)) f();
  const bedarf = o.bedarfGB ?? 0.6, beginn = Date.now();
  let gemeldet = false, marke = null;
  for (;;) {
    marke = schloss(() => {
      const s = stand(), j = jobs(), jetzt = Date.now();
      const kommt = j.filter((x) => jetzt - x.start < ANLAUF_S * 1000).reduce((a, x) => a + x.bedarfGB, 0);
      // macOS meldet „Warnung“ oft lange, obwohl noch genug frei ist – dann nur mit doppelter Reserve starten; bei „kritisch“ nie
      const reicht = s.druck !== 'kritisch' && s.verfuegbarGB - kommt - bedarf >= s.reserveGB * (s.druck === 'warnung' ? 1.5 : 1);
      // läuft gar nichts Angemeldetes, darf ein Job auch bei knapper Lage starten (sonst wartet er ewig auf fremde Programme) – aber nie bei „kritisch“
      const allein = !j.length && s.druck !== 'kritisch' && s.verfuegbarGB - bedarf >= s.reserveGB * 0.5;
      if (!reicht && !allein) return { s, kommt };
      const m = { datei: `${process.pid}-${++NR}.json`, pid: eigen ? process.pid : null, name, bedarfGB: bedarf, prio: o.prio ?? 0, neustartbar: !!o.neustartbar, start: jetzt };
      writeFileSync(join(ORDNER, m.datei), JSON.stringify(m));
      return { m };
    });
    if (marke.m) break;
    if (!gemeldet) {
      console.error(`⏳ Speicherwächter: „${name}“ wartet auf freien Speicher (${marke.s.verfuegbarGB.toFixed(1)} GB verfügbar, ${marke.s.druck}; braucht ${bedarf} GB + ${marke.s.reserveGB.toFixed(1)} GB Reserve${marke.kommt ? ` + ${marke.kommt.toFixed(1)} GB für gerade gestartete Jobs` : ''})`);
      gemeldet = true;
    }
    if (Date.now() - beginn > 45 * 60_000) { console.error(`⚠ Speicherwächter: „${name}“ wartet seit 45 min – startet trotzdem`); break; }
    await new Promise((r) => setTimeout(r, 2000 + Math.random() * 1000));
  }
  if (gemeldet) console.error(`✓ Speicherwächter: „${name}“ startet (${((Date.now() - beginn) / 1000).toFixed(0)} s gewartet)`);
  const m = marke.m ?? { datei: `${process.pid}-${++NR}.json`, pid: eigen ? process.pid : null, name, bedarfGB: bedarf, prio: o.prio ?? 0, neustartbar: !!o.neustartbar, start: Date.now() };
  const datei = join(ORDNER, m.datei);
  if (!marke.m) writeFileSync(datei, JSON.stringify(m));
  const frei = () => { try { unlinkSync(datei); } catch { /* weg */ } };
  if (eigen) { schalterSetzen(process.env, String(process.pid)); process.on('exit', frei); if (!o.mehrfach) EIGENE.push(frei); } else process.on('exit', frei);
  return {
    pid(neu) { if (Number.isInteger(neu) && neu > 1) writeFileSync(datei, JSON.stringify({ ...m, pid: neu })); },   // gestarteten Prozess eintragen
    frei,
  };
}

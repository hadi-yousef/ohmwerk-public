// Systemaufrufe von Ohmwerk: Rust (cargo), Rechenkern, Python für die Brücke zum Inventar, Chrome und Server für Bilder.
// Nur hier und in werkzeuge/plattform.mjs stehen spawn-Aufrufe (Regel 3 der Pflichtprüfung). Programme werden gesucht, nie fest erwartet:
// Umgebungsvariable (CARGO, PYTHON3, CHROME), dann übliche Orte, dann der Suchpfad.
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants, copyFileSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { blender, fremdeUmgebung } from '../plattform.mjs';

const ausfuehrbar = (p) => { try { accessSync(p, constants.X_OK); return true; } catch { return false; } };
function suchen(variable, orte, name) {
  const v = process.env[variable]; if (v) return ausfuehrbar(v) ? v : null;
  for (const p of orte) if (p && ausfuehrbar(p)) return p;
  for (const d of String(process.env.PATH ?? '').split(delimiter)) if (d && ausfuehrbar(join(d, name))) return join(d, name);
  return null;
}
export const cargo = (vorgabe = '') => (vorgabe && ausfuehrbar(vorgabe) ? vorgabe : suchen('CARGO', [join(homedir(), '.cargo', 'bin', 'cargo')], 'cargo'));
export const python3 = (vorgabe = '') => (vorgabe && ausfuehrbar(vorgabe) ? vorgabe : suchen('PYTHON3', ['/usr/bin/python3', '/opt/homebrew/bin/python3', '/usr/local/bin/python3'], 'python3'));

// Programm mit Text auf stdin; liefert { code, aus, fehler }. Keine Shell, feste Argumente, Frist in ms.
export function mitEingabe(prog, args, eingabe = '', { ms = 30000, cwd, env } = {}) {
  return new Promise((ok) => {
    let k; try { k = spawn(prog, args.map(String), { cwd, env: env ?? fremdeUmgebung(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { ok({ code: -1, aus: '', fehler: e.message }); return; }
    let aus = '', fehler = '';
    const uhr = setTimeout(() => { try { k.kill('SIGKILL'); } catch { /* schon weg */ } }, ms); uhr.unref?.();
    k.stdout.setEncoding('utf8').on('data', (d) => { if (aus.length < 5e7) aus += d; });
    k.stderr.setEncoding('utf8').on('data', (d) => { if (fehler.length < 2e5) fehler += d; });
    k.on('error', (e) => { clearTimeout(uhr); ok({ code: -1, aus, fehler: fehler + e.message }); });
    k.on('close', (code) => { clearTimeout(uhr); ok({ code, aus, fehler }); });
    k.stdin.on('error', () => { /* Programm las nicht alles */ }); k.stdin.end(eingabe);
  });
}

// Blender ohne Fenster mit einem Skript (werkzeuge/modellsammlung.mjs): Programm aus blender() der Vorlage (BLENDER, übliche Orte,
// Suchpfad), Umgebung ohne Laufzeit-Werte der Engine, dazu nur die Werte in env (ZIEL, MODELLSAMMLUNG). zeile() bekommt jede Zeile von stdout und
// stderr. Am Mac misst /usr/bin/time -l den größten belegten Speicher des Laufs (maximum resident set size, in Byte).
// Ergebnis { code, aus, speicher } mit der ganzen Ausgabe; code null: Blender fehlt oder startete nicht; speicher null: nicht gemessen.
const ZEIT = '/usr/bin/time';
export function blenderSkript(skript, args = [], { env = {}, ms = 3600000, zeile } = {}) {
  return new Promise((ok) => {
    const b = blender(); if (!b) { ok({ code: null, aus: 'Blender nicht gefunden (Umgebungsvariable BLENDER auf das Programm setzen)', speicher: null }); return; }
    const roh = [b, '-b', '--factory-startup', '-P', skript, '--', ...args.map(String)], messen = process.platform === 'darwin' && ausfuehrbar(ZEIT);
    const [prog, ...argv] = messen ? [ZEIT, '-l', ...roh] : roh;
    let k; try { k = spawn(prog, argv, { env: { ...fremdeUmgebung(), ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); } catch (e) { ok({ code: null, aus: e.message, speicher: null }); return; }
    let aus = '', rest = '';
    const uhr = setTimeout(() => { try { k.kill('SIGKILL'); } catch { /* schon weg */ } }, ms); uhr.unref?.();
    const nimm = (d) => { if (aus.length < 2e7) aus += d; rest += d; const z = rest.split('\n'); rest = z.pop(); if (zeile) for (const x of z) zeile(x); };
    k.stdout.setEncoding('utf8').on('data', nimm); k.stderr.setEncoding('utf8').on('data', nimm);
    const speicher = () => { const m = /^\s*(\d+)\s+maximum resident set size/m.exec(aus); return m ? Number(m[1]) : null; };
    k.on('error', (e) => { clearTimeout(uhr); ok({ code: null, aus: `${aus}\n${e.message}`, speicher: null }); });
    k.on('close', (code) => { clearTimeout(uhr); if (rest && zeile) zeile(rest); ok({ code, aus, speicher: speicher() }); });
  });
}

// Freier Arbeitsspeicher für einen neuen Blender-Lauf in Byte: am Mac „Pages free“ plus „Pages inactive“ aus vm_stat (inaktive Seiten gibt macOS
// ohne Auslagern frei), sonst os.freemem(). Vorgabe der Exekutive vom 17.12.2026.
export function speicherFrei() {
  if (process.platform === 'darwin') {
    const r = spawnSync('/usr/bin/vm_stat', [], { encoding: 'utf8', windowsHide: true });
    const seite = Number(/page size of (\d+) bytes/.exec(r.stdout ?? '')?.[1]), wert = (n) => Number(new RegExp(`Pages ${n}:\\s+(\\d+)`).exec(r.stdout ?? '')?.[1]);
    if (r.status === 0 && seite && Number.isFinite(wert('free')) && Number.isFinite(wert('inactive'))) return (wert('free') + wert('inactive')) * seite;
  }
  return freemem();
}

// Hintergrundprozess (Chrome ohne Fenster, Probe-Server für Bilder); der Aufrufer beendet ihn selbst.
export const starten = (prog, args, { cwd, env, still = true } = {}) => spawn(prog, args.map(String), { cwd, env, stdio: still ? 'ignore' : 'inherit', windowsHide: true });

// Eine Datei als eigene Kopie (werkzeuge/modelle.mjs). Auf dem Mac mit cp -c: clonefile(2) legt auf APFS einen Klon an, der erst Platz
// belegt, wenn sich eine der beiden Dateien ändert, und cp fällt auf anderen Dateisystemen selbst auf eine gewöhnliche Kopie zurück (man cp). Node kann
// das nicht: copyFileSync mit COPYFILE_FICLONE kopierte am 13.12.2026 auf APFS voll (Datei mit 27 568 572 Bytes: 29 004 KB weniger frei, mit cp -c 8 KB).
// Sonst und wenn cp scheitert: copyFileSync.
export function dateiKopieren(von, nach) {
  if (process.platform === 'darwin' && spawnSync('/bin/cp', ['-c', von, nach], { stdio: 'ignore' }).status === 0) return;
  copyFileSync(von, nach);
}

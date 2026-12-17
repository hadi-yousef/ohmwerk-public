// Rechenkern von Ohmwerk aus der Engine aufrufen und bauen. Vertrag: kern/VERTRAG.md.
//   node werkzeuge/kern.mjs bauen [--holen]  Rechenkern mit cargo bauen, offline mit vorhandenem Cargo-Zwischenspeicher; --holen lädt fehlende Pakete
//                                            aus Cargo.lock einmal mit cargo fetch --locked (frischer Rechner, npm run einrichten)
//   node werkzeuge/kern.mjs pruefen          Prüffälle des Kerns (cargo test)
//   node werkzeuge/kern.mjs version          gebaute Fassung
//   node werkzeuge/kern.mjs rechnen <aufbau.json> [--netze]   Aufbau direkt durch den Kern (ohne Katalogwerte; dafür node werkzeuge/ohmwerk.mjs rechnen)
//   node werkzeuge/kern.mjs simulieren <eingabe.json>         Simulation (op/dc/tran/ac) direkt durch den Kern (Vertrag: kern/RECHENWERK.md)
// Programm: OHMWERK_KERN, sonst Einstellung kern.programm, sonst kern/target/release/ohmwerk-kern. cargo: Einstellung kern.cargo, CARGO, ~/.cargo/bin, Suchpfad.
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargo, mitEingabe } from './ohm/plattform.mjs';
import { einstellungen } from './ohm/einstellungen.mjs';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENDUNG = process.platform === 'win32' ? '.exe' : '';
export const kernProgramm = () => process.env.OHMWERK_KERN || einstellungen().kern.programm || join(WURZEL, 'kern', 'target', 'release', `ohmwerk-kern${ENDUNG}`);
export const cargoProgramm = () => cargo(einstellungen().kern.cargo);

// Aufbau durch den Kern: befehl „rechnen“ oder „netze“. Wirft mit klarem Text, wenn der Kern fehlt oder die Eingabe kaputt ist.
export async function kernRechnen(aufbau, befehl = 'rechnen') {
  const p = kernProgramm();
  if (!existsSync(p)) throw Object.assign(new Error('Der Rechenkern ist nicht gebaut: node werkzeuge/kern.mjs bauen'), { code: 503 });
  const r = await mitEingabe(p, [befehl], JSON.stringify(aufbau), { ms: 20000 });
  let j = null; try { j = JSON.parse(r.aus); } catch { /* unten */ }
  if (r.code === 2 && j) throw Object.assign(new Error(j.fehler ?? 'Eingabe ungültig'), { code: 400 });
  if (r.code !== 0 || !j) throw Object.assign(new Error(`Rechenkern: ${(r.fehler || r.aus || `Rückgabewert ${r.code}`).slice(0, 500)}`), { code: 500 });
  return j;
}

// Simulation (op, dc, tran, ac) über das SPICE-Rechenwerk (kern/RECHENWERK.md).
export async function kernSimulieren(aufbau, analyse, optionen = undefined, { ms = 60000 } = {}) {
  const p = kernProgramm();
  if (!existsSync(p)) throw Object.assign(new Error('Der Rechenkern ist nicht gebaut: node werkzeuge/kern.mjs bauen'), { code: 503 });
  const eingabe = { aufbau, analyse, ...(optionen !== undefined && optionen !== null ? { optionen } : {}) };
  const r = await mitEingabe(p, ['simulieren'], JSON.stringify(eingabe), { ms });
  let j = null; try { j = JSON.parse(r.aus); } catch { /* unten */ }
  if (r.code === 2 && j) throw Object.assign(new Error(j.fehler ?? 'Eingabe ungültig'), { code: 400 });
  if (r.code !== 0 || !j) throw Object.assign(new Error(`Rechenkern (simulieren): ${(r.fehler || r.aus || `Rückgabewert ${r.code}`).slice(0, 500)}`), { code: 500 });
  return j;
}

// holen: fehlen Pakete im Cargo-Zwischenspeicher (frischer Rechner), lädt cargo fetch --locked genau die Fassungen aus Cargo.lock, dann wird offline gebaut.
// Ohne holen bleibt alles offline; scheitert der Bau daran, nennt die Meldung den Befehl. Bis 16.12.2026 scheiterte jeder frische Rechner (docs/BUGS.md).
const FEHLT_OFFLINE = /offline|no matching package|failed to (?:download|load source)|attempting to make an HTTP request/i;
export async function kernBauen({ holen = false } = {}) {
  const c = cargoProgramm(); if (!c) return { code: -1, ausgabe: 'cargo nicht gefunden: Rust installieren (https://rustup.rs) oder CARGO=<Programm> setzen' };
  let r = await beideKerne(c, ['build', '--release']);
  if (r.code !== 0 && FEHLT_OFFLINE.test(r.ausgabe)) {
    if (!holen) return { ...r, ausgabe: `${r.ausgabe}\nPakete fehlen im Cargo-Zwischenspeicher: einmal node werkzeuge/kern.mjs bauen --holen (lädt die Pakete aus Cargo.lock).` };
    for (const ordner of ['kern', 'feldbuch']) {
      const f = await mitEingabe(c, ['fetch', '--locked', '--manifest-path', join(WURZEL, ordner, 'Cargo.toml')], '', { ms: 600000, env: process.env });
      if (f.code !== 0) return { code: f.code, ausgabe: f.fehler + f.aus };
    }
    r = await beideKerne(c, ['build', '--release']);
  }
  return r;
}
export async function cargoTest() {
  const c = cargoProgramm(); if (!c) return { code: -1, ausgabe: 'cargo nicht gefunden' };
  return beideKerne(c, ['test']);
}
async function beideKerne(c, args) {
  let ausgabe = '';
  for (const ordner of ['kern', 'feldbuch']) {
    const r = await mitEingabe(c, [...args, '--locked', '--offline', '--manifest-path', join(WURZEL, ordner, 'Cargo.toml')], '', { ms: 600000, env: process.env });
    ausgabe += r.fehler + r.aus;
    if (r.code !== 0) return { code: r.code, ausgabe };
  }
  return { code: 0, ausgabe };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [was, datei] = process.argv.slice(2);
  if (was === 'bauen') { const r = await kernBauen({ holen: process.argv.includes('--holen') }); console.log(r.code === 0 ? `Rechenkern gebaut: ${kernProgramm()}` : r.ausgabe); process.exitCode = r.code === 0 ? 0 : 1; }
  else if (was === 'pruefen') { const r = await cargoTest(); console.log(r.ausgabe.split('\n').filter((z) => /test result|FAILED|panicked/.test(z)).join('\n') || r.ausgabe.slice(-2000)); process.exitCode = r.code === 0 ? 0 : 1; }
  else if (was === 'version') { try { const r = await mitEingabe(kernProgramm(), ['version'], ''); console.log(r.aus.trim() || 'nicht gebaut'); } catch { console.log('nicht gebaut'); } }
  else if (was === 'rechnen' && datei) { console.log(JSON.stringify(await kernRechnen(JSON.parse(readFileSync(datei, 'utf8')), process.argv.includes('--netze') ? 'netze' : 'rechnen'))); }
  else if (was === 'simulieren' && datei) { const d = JSON.parse(readFileSync(datei, 'utf8')); console.log(JSON.stringify(await kernSimulieren(d.aufbau, d.analyse, d.optionen))); }
  else { console.error('Aufruf: node werkzeuge/kern.mjs bauen | pruefen | version | rechnen <aufbau.json> [--netze] | simulieren <eingabe.json>'); process.exitCode = 2; }
}

// Ohmwerk auf einem Rechner einrichten, mit einem Befehl (Regel „Nutzer-agnostisch bauen“: Einrichten geht mit einem Befehl):
//   npm run einrichten        (gleich: node werkzeuge/einrichten.mjs)
// 1. Node in der Fassung aus package.json (engines.node)  2. cargo für den Rechenkern (Rust, https://rustup.rs)
// 3. Rechenkern und Leser der Doku bauen (werkzeuge/kern.mjs, lädt fehlende Pakete aus Cargo.lock einmal)  4. sagen, wie es weitergeht.
// Daten (Aufbauten, eigene Typen, eigenes Inventar) legt Ohmwerk beim ersten Start selbst im Datenordner an; nichts hier braucht ein Konto.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargoProgramm, kernBauen, kernProgramm } from './kern.mjs';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const soll = Number(/(\d+)/.exec(JSON.parse(readFileSync(join(WURZEL, 'package.json'), 'utf8')).engines?.node ?? '')?.[1] ?? 0), ist = Number(process.versions.node.split('.')[0]);
const schritt = (ok, text) => console.log(`${ok ? '✓' : '✗'} ${text}`);
schritt(ist >= soll, `Node ${process.versions.node}${ist >= soll ? '' : ` – gebraucht wird ${soll} oder neuer (https://nodejs.org)`}`);
if (ist < soll) process.exit(1);
if (!cargoProgramm()) { schritt(false, 'cargo fehlt: Rust installieren (https://rustup.rs), dann npm run einrichten noch einmal'); process.exit(1); }
console.log('… Rechenkern bauen (beim ersten Mal lädt cargo die Pakete aus Cargo.lock)');
const r = await kernBauen({ holen: true });
schritt(r.code === 0, r.code === 0 ? `Rechenkern gebaut: ${kernProgramm()}` : `Rechenkern nicht gebaut:\n${r.ausgabe.slice(-1500)}`);
if (r.code !== 0) process.exit(1);
console.log('\nFertig. Starten: npm start, dann im Browser http://localhost:4500/app/');

// noch gearbeitet wurde („npm run check“ hing). Stattdessen Exit-Code setzen und mit einer stillen Ausnahme anhalten; Node endet von selbst.
//   import { ende } from './beenden.mjs';   ende(1)
export class Ende extends Error {}
// EPIPE: Der Leser der Ausgabe ist weg (… | head). Das zu melden schriebe wieder ins geschlossene Rohr: Endlosschleife bei 100 %.
const still = (e) => e instanceof Ende || e?.code === 'EPIPE';
process.on('uncaughtException', (e) => { if (still(e)) return; console.error(e); process.exitCode ||= 1; });
process.on('unhandledRejection', (e) => { if (still(e)) return; console.error(e); process.exitCode ||= 1; });
export function ende(code = 0) { process.exitCode = code; throw new Ende(`ende(${code})`); }

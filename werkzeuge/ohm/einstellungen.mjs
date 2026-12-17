// Einstellungen von Ohmwerk (Regel „Nutzer-agnostisch bauen“): ~/.config/ohmwerk/einstellungen.json oder die Datei in
// OHMWERK_EINSTELLUNGEN, Vorlage einstellungen.beispiel.json. Jedes Feld ist freiwillig; ohne Datei gilt alles als Vorgabe (eigenes Inventar, keine Bibliothek).
//   aufbauten: Ort der Aufbauten (Vorgabe: engine.json → ordner.lager, also das Lager)
//   kern: { programm: Pfad zum gebauten Rechenkern, cargo: Pfad zu cargo }
//   inventar: { art: "eigen" (Vorgabe) | "extern" | "aus", client: Pfad zum externen Client, skript: optionales Brückenskript, python: Programm }
//              eigen: eigenes Inventar im Datenordner (<Bibliothek>/inventar.json, Bibliothek › Mein Inventar); extern: nur lesen über das Brückenskript
//   bibliothek: { ordner: Ordner der Bibliothek (mit bibliothek.json und originals/), regal: "bauteile" }   nur lesen
//   extern: { art: "aus" | "an", client: Pfad zum externen Client (Vorgabe: der von inventar), skript: optionales Brückenskript, python: Programm,
//             projekt: Projektname (Vorgabe: Name aus engine.json) }   Arbeitsprotokoll ausdrücklich per Befehlszeile übertragen
//   modellsammlung: { ordner: Ordner der Modellsammlung (mit 3d/blender/bauteile) }   nur lesen; Ziel von werkzeuge/modellsammlung.mjs
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HIER = dirname(fileURLToPath(import.meta.url));
export const brueckePrivat = () => {
  try { return JSON.parse(readFileSync(join(HIER, 'bruecke-privat.json'), 'utf8')); } catch { return null; }
};
export const einstellungsDatei = () => process.env.OHMWERK_EINSTELLUNGEN || join(homedir(), '.config', 'ohmwerk', 'einstellungen.json');
export const pfad = (p) => (typeof p === 'string' && p.trim() ? (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p.trim()) : '');
export function einstellungen() {
  let e = {}; try { e = JSON.parse(readFileSync(einstellungsDatei(), 'utf8')) ?? {}; } catch { /* keine Datei: Vorgaben */ }
  const o = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}), b = brueckePrivat(), alias = b?.alias || '';
  const inv = o(e.inventar), invArt = inv.art === 'extern' || (alias && inv.art === alias) ? 'extern' : inv.art === 'aus' ? 'aus' : 'eigen';
  const ext = Object.keys(o(e.extern)).length ? o(e.extern) : (alias ? o(e[alias]) : {});
  return { aufbauten: pfad(e.aufbauten), kern: { programm: pfad(o(e.kern).programm), cargo: pfad(o(e.kern).cargo) },
    inventar: { art: invArt, client: pfad(inv.client), python: pfad(inv.python), skript: pfad(inv.skript) || (b?.inventarSkript ? join(HIER, b.inventarSkript) : '') },
    modellsammlung: { ordner: pfad(o(e.modellsammlung).ordner) },
    bibliothek: { ordner: pfad(o(e.bibliothek).ordner), regal: typeof o(e.bibliothek).regal === 'string' && o(e.bibliothek).regal ? o(e.bibliothek).regal : 'bauteile' },
    extern: { art: ext.art === 'an' ? 'an' : 'aus', client: pfad(ext.client) || pfad(inv.client), python: pfad(ext.python) || pfad(inv.python),
      skript: pfad(ext.skript) || (b?.arbeitSkript ? join(HIER, b.arbeitSkript) : ''), projekt: typeof ext.projekt === 'string' ? ext.projekt.trim() : '' } };
}

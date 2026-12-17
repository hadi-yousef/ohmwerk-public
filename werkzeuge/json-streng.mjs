// JSON-Datei zum Schreiben lesen.
// „Datei fehlt“ und „Datei kaputt“ sind zwei Dinge: Fehlt sie, gilt die Vorgabe. Ist sie da, aber kein gültiges JSON (Konflikt-Marken aus Git, von Hand
// bearbeitet, halbe Datei), wird ein Fehler mit Code 409 geworfen. Wer danach schreibt, bricht ab und überschreibt nichts. Vorbild: liesStreng in
// einstellungen.mjs. Zum bloßen Anzeigen darf eine kaputte Datei weiter als leer erscheinen: dafür gibt es kaputt() für den Hinweis.
import { existsSync, readFileSync } from 'node:fs';

const istObjekt = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// vorgabe: Wert oder Funktion, die ihn liefert. name: wie die Datei in der Fehlermeldung heißen soll (kein Benutzerpfad).
export function liesStreng(pfad, vorgabe = {}, { name = pfad } = {}) {
  if (!existsSync(pfad)) return typeof vorgabe === 'function' ? vorgabe() : vorgabe;
  let o; try { o = JSON.parse(readFileSync(pfad, 'utf8')); } catch { o = undefined; }
  if (!istObjekt(o)) throw Object.assign(new Error(`${name} ist beschädigt (kein gültiges JSON). Nichts geschrieben, bitte die Datei ansehen.`), { code: 409 });
  return o;
}

// Ist die Datei da, aber nicht lesbar? (Für den Hinweis beim Anzeigen; fehlt sie, ist sie nicht kaputt.)
export function kaputt(pfad) { try { liesStreng(pfad); return false; } catch { return true; } }

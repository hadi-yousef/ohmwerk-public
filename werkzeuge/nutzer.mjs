// Anrede des Nutzers für Texte des Servers, der Riegel und der Werkzeuge: Name aus engine.json → "nutzer" der Engine, zu der diese Datei gehört.
// Ohne Eintrag neutral („der Nutzer“). Grammatik und Bedeutung der Felder: public/nutzer.js.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { anrede, nutzerName } from '../public/nutzer.js';

export { anrede };
export function nutzerLesen(wurzel = join(import.meta.dirname, '..')) {
  try { return nutzerName(JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).nutzer); } catch { return ''; }
}
export const N = anrede(nutzerLesen());

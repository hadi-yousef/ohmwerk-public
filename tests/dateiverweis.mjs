import assert from 'node:assert/strict';
import { realpathSync, symlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Relativer Zugriffspfad für Tests mit Dateien hinter einem Verweis.
// Windows erlaubt Verzeichnisverbindungen auch ohne das Recht für Dateisymlinks.
export function dateiverweis(ordner, alias, ziel) {
  let pfad = alias;
  if (process.platform === 'win32') {
    symlinkSync(dirname(ziel), join(ordner, alias), 'junction');
    pfad += '/' + basename(ziel);
  } else {
    symlinkSync(ziel, join(ordner, alias));
  }
  assert.equal(realpathSync.native(join(ordner, pfad)), realpathSync.native(ziel));
  return pfad;
}

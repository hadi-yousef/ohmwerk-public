import { appendFileSync, constants, readFileSync, unlinkSync, writeFileSync } from 'node:fs';

export function anlegen(datei) {
  writeFileSync(datei, '', { flag: 'wx' });
  writeFileSync(datei + '.vollstaendig', '1', { flag: 'wx' });
}

export function eintragen(datei, weg) {
  try {
    appendFileSync(datei, weg + '\n', { flag: constants.O_WRONLY | constants.O_APPEND });
  } catch (x) {
    // Bleibt auch dann sichtbar, wenn ein späterer Zugriff auf die Liste wieder gelingt.
    const marke = datei + '.vollstaendig';
    try { unlinkSync(marke); }
    catch (e) {
      // Bei gesperrtem Verzeichnis kann die bereits angelegte Marke noch beschreibbar sein.
      if (e.code !== 'ENOENT') writeFileSync(marke, '0', { flag: 'r+' });
    }
    throw x;
  }
}

export function auswerten(datei) {
  const wege = readFileSync(datei, 'utf8');
  let marke;
  try { marke = readFileSync(datei + '.vollstaendig', 'utf8'); }
  catch (cause) { throw new Error('Wegeprotokoll unvollständig', { cause }); }
  if (marke !== '1') throw new Error('Wegeprotokoll unvollständig');
  return [...new Set(wege.split('\n').filter(Boolean))];
}

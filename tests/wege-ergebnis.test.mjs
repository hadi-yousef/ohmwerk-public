import test from 'node:test';
import assert from 'node:assert/strict';
import { WEGE_JSON_GRENZE, ergebnisText } from '../werkzeuge/wege-ergebnis.mjs';

test('Ergebnis passt einschließlich Kennung und JSON-Escapes in den Dienstpuffer', () => {
  const nr = 'probe', status = 200;
  const text = (antwort) => ergebnisText(nr, { status, antwort });
  const raum = WEGE_JSON_GRENZE - text('').length;
  const passt = 'ä'.repeat(raum);
  assert.equal(text(passt).length, WEGE_JSON_GRENZE);
  assert.equal(JSON.parse(text(passt)).antwort, passt);
  const zuGross = JSON.parse(text(passt + '"'));
  assert.equal(zuGross.nr, nr);
  assert.equal(zuGross.status, 413);
  assert.match(zuGross.antwort.fehler, /zu groß/);
});

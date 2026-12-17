// Werkstatt-Stand: Format der Datei und Grenzen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'stand-'));
process.env.ENGINE_STAND_ORDNER = tmp;
const { standMelden, staende } = await import('../werkzeuge/stand.mjs');

test('Schritte, Bild, Fertig', () => {
  standMelden('probe-1', 'Anfang', { titel: 'Probe', schritt: 1, von: 3 });
  mkdirSync(join(tmp, 'probe-1'), { recursive: true }); writeFileSync(join(tmp, 'probe-1', 'a.png'), 'x');
  standMelden('probe-1', 'Bild da', { bilder: ['a.png'], schritt: 2, von: 3 });
  const st = standMelden('probe-1', 'Fertig', { fertig: true, schritt: 3, von: 3 });
  assert.equal(st.schritte.length, 3); assert.equal(st.bilder[0].pfad, 'a.png'); assert.equal(st.laeuft, false); assert.equal(st.titel, 'Probe');
  assert.deepEqual(JSON.parse(readFileSync(join(tmp, 'probe-1', 'stand.json'), 'utf8')).schritt, 3);
  assert.equal(staende()[0].id, 'probe-1');
});
test('fehlendes Bild und falsche Kennung werden abgewiesen', () => {
  assert.throws(() => standMelden('probe-2', 'x', { bilder: ['fehlt.png'] }), /Bild fehlt/);
  assert.throws(() => standMelden('../weg', 'x'), /Kennung/);
});
test.after(() => rmSync(tmp, { recursive: true, force: true }));

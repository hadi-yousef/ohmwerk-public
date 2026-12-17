import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('gleichzeitige Wiederholung ruft den Wunsch-Haken einmal', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'fragen-parallel-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  process.env.ENGINE_FRAGEN_ORDNER = tmp;
  const { anlegen } = await import('../werkzeuge/frage.mjs');
  const { fragenSchnittstelle } = await import('../werkzeuge/fragen-schnittstelle.mjs');
  const frage = anlegen({ titel: 'Farbe', frage: 'Blau?', janein: true, wunsch: 42 });
  let aufrufe = 0;
  const api = fragenSchnittstelle({ wunsch: async () => {
    if (++aufrufe === 1) throw Error('Probe');
    await new Promise(resolve => setImmediate(resolve));
  } });
  assert.equal((await api.antwortGeben(frage.id, { wahl: 'Ja' })).haengt, true);
  const ergebnisse = await Promise.all([api.weitergeben(frage.id), api.weitergeben(frage.id)]);
  assert.ok(ergebnisse.every(r => r.weitergabe.wunsch.ok));
  assert.equal(aufrufe, 2);
});

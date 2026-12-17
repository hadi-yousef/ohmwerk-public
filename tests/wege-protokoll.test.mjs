import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anlegen, eintragen, auswerten } from '../werkzeuge/wege-protokoll.mjs';

test('Wegeprüfung meldet fehlende Daten und bleibt nach einem Schreibfehler rot', (t) => {
  const ordner = mkdtempSync(join(tmpdir(), 'wege-probe-'));
  t.after(() => rmSync(ordner, { recursive: true, force: true }));
  const datei = join(ordner, 'wege');
  anlegen(datei);
  assert.deepEqual(auswerten(datei), []);
  eintragen(datei, 'POST /api/probe');
  assert.deepEqual(auswerten(datei), ['POST /api/probe']);
  rmSync(datei);
  assert.throws(() => auswerten(datei));
  mkdirSync(datei);
  assert.throws(() => eintragen(datei, 'POST /api/probe'));
  rmSync(datei, { recursive: true });
  writeFileSync(datei, '');
  assert.throws(() => auswerten(datei), /unvollständig/);
});

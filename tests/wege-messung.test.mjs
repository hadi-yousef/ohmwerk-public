import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aktionenWeb } from '../werkzeuge/aktionen-web.mjs';
import { anlegen, auswerten } from '../werkzeuge/wege-protokoll.mjs';

test('Ein Schreibfehler nach der fertigen HTTP-Antwort macht die spätere Wegeauswertung rot', (t) => {
  const ordner = mkdtempSync(join(tmpdir(), 'weg-messung-')), datei = join(ordner, 'wege');
  t.after(() => rmSync(ordner, { recursive: true, force: true }));
  anlegen(datei);
  const vorher = process.env.ENGINE_WEGE_PROTOKOLL;
  process.env.ENGINE_WEGE_PROTOKOLL = datei;
  let web;
  try { web = aktionenWeb({ wurzel: ordner, engine: {} }); }
  finally {
    if (vorher === undefined) delete process.env.ENGINE_WEGE_PROTOKOLL;
    else process.env.ENGINE_WEGE_PROTOKOLL = vorher;
  }
  const antwort = new EventEmitter();
  antwort.statusCode = 200;
  web.protokoll({ method: 'POST', url: '/api/probe-unkatalogisiert' }, antwort);
  rmSync(datei);
  mkdirSync(datei);
  let fehler;
  try { antwort.emit('finish'); } catch (x) { fehler = x; }
  rmSync(datei, { recursive: true });
  writeFileSync(datei, '');
  assert.throws(() => auswerten(datei), /unvollständig/, 'eine später lesbare, leere Datei darf keinen Erfolg melden');
  assert.ok(fehler);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import { lernenApi } from '../werkzeuge/lernen.mjs';
import { spawnSync } from 'node:child_process';
import { lernplanSpeichern } from '../werkzeuge/kurs-import.mjs';

function arbeitsort(t) {
  const d = mkdtempSync(join(tmpdir(), 'stand-kurs-'));
  t.after(() => rmSync(d, { force: true, recursive: true }));
  return d;
}
test('F-138: Nach kaputtem Stand geht der nächste Schritt weiter, alte Bytes bleiben erhalten', t => {
  const d = arbeitsort(t), ort = join(d, 'probe');
  mkdirSync(ort);
  for (const kaputt of ['{', '[halb']) {
    writeFileSync(join(ort, 'stand.json'), kaputt);
    const r = spawnSync(process.execPath, [join(import.meta.dirname, '../werkzeuge/stand.mjs'), 'probe', 'weiter'], {
      env: { ...process.env, ENGINE_STAND_ORDNER: d }, encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(readFileSync(join(ort, 'stand.json'))).schritte[0].text, 'weiter');
    const kopien = readdirSync(ort).filter(n => n.startsWith('stand.json.kaputt')).map(n => readFileSync(join(ort, n), 'utf8'));
    assert.ok(kopien.includes('{') && kopien.includes(kaputt));
  }
});
for (const kaputt of ['{', '{}']) for (const art of ['kurse', 'lernpfade']) test('F-141: 409 bei beschädigter Datei in ' + art + ', kein Teilimport (' + (kaputt === '{' ? 'Syntax' : 'Aufbau') + ')', async t => {
  const d = arbeitsort(t);
  for (const ort of ['kurse', 'lernpfade']) mkdirSync(join(d, ort));
  const kurs = join(d, 'kurse', 'probe.json'), pfad = join(d, 'lernpfade', 'zwei.json');
  const vorher = art === 'kurse' ? kaputt : JSON.stringify({ id: 'probe', faecher: [{ id: 'zwei', titel: 'Zwei', lernpfad: 'zwei' }] });
  writeFileSync(kurs, vorher);
  writeFileSync(pfad, kaputt);
  const r = { lernplan: { titel: 'Probe', faecher: ['Eins', 'Zwei'].map(titel => ({ titel, themen: ['Start'] })) } };
  assert.throws(() => lernplanSpeichern(d, r, { kurs: 'probe' }), e => e.code === 409 && e.message.includes(art + '/') && e.message.includes('beschädigt'));
  const alt = process.env.ENGINE_LERNEN_ORDNER;
  process.env.ENGINE_LERNEN_ORDNER = d;
  t.after(() => { if (alt === undefined) delete process.env.ENGINE_LERNEN_ORDNER; else process.env.ENGINE_LERNEN_ORDNER = alt; });
  const o = { name: 'Plan.txt', kurs: 'probe', speichern: true, inhalt: Buffer.from('# Eins\n- Start\n# Zwei\n- Start').toString('base64') };
  const req = Readable.from([Buffer.from(JSON.stringify(o))]);
  req.method = 'POST';
  let status, antwort;
  await lernenApi(req, { writeHead(code) { status = code; }, end(text) { antwort = JSON.parse(text); } },
    new URL('http://localhost/api/app/education/import'), () => true);
  assert.equal(status, 409, antwort?.fehler);
  assert.ok(antwort.fehler.includes(art + '/') && antwort.fehler.includes('beschädigt'));
  assert.equal(readFileSync(kurs, 'utf8'), vorher);
  assert.equal(readFileSync(pfad, 'utf8'), kaputt);
  assert.deepEqual(readdirSync(join(d, 'lernpfade')), ['zwei.json']);
});

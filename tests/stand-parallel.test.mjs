import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('gleichzeitige Prozesse behalten alle Werkstattschritte', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'stand-parallel-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const modul = new URL('../werkzeuge/stand.mjs', import.meta.url).href;
  const code = `const { standMelden } = await import(process.argv[1]);
    for (let i = 0; i < 10; i++) standMelden('probe', process.argv[2] + '-' + i);`;
  const jobs = Array.from({ length: 6 }, (_, index) => promisify(execFile)(process.execPath,
    ['--input-type=module', '-e', code, modul, String(index)], { env: { ...process.env, ENGINE_STAND_ORDNER: tmp } }));
  for (const result of await Promise.allSettled(jobs)) assert.equal(result.status, 'fulfilled', result.reason?.message);
  const { schritte } = JSON.parse(readFileSync(join(tmp, 'probe', 'stand.json')));
  assert.equal(new Set(schritte.map(s => s.text)).size, 60);
});

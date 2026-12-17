import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as plattform from '../werkzeuge/plattform.mjs';

test('F-158: Nur der Windows-Kindprozess bekommt TEMP und TMP im Wegwerfprofil', () => {
  const profil = mkdtempSync(join(tmpdir(), 'chrome-temp-'));
  try {
    const temp = join(profil, 'temp');
    assert.deepEqual(plattform.chromeTemp(profil, false), {});
    assert.equal(existsSync(temp), false);
    const { env } = plattform.chromeTemp(profil, true);
    assert.equal(env.TEMP, temp);
    assert.equal(env.TMP, temp);
    // übrige Umgebung: wie für jedes fremde Programm, ohne Laufzeit-Werte der Engine (Vorlage 0.6.0)
    const fremd = plattform.fremdeUmgebung();
    assert.ok(Object.keys(fremd).every(k => ['TEMP', 'TMP'].includes(k) || env[k] === fremd[k]) && !Object.keys(env).some(k => /^ENGINE_/.test(k)), 'übrige Umgebung des Kindes');
    assert.ok(existsSync(temp));
    const optionen = plattform.chromeTemp(profil);
    if (process.platform === 'win32') assert.equal(optionen.env.TEMP, temp);
    else assert.deepEqual(optionen, {});
  } finally { rmSync(profil, { recursive: true, force: true }); }
});

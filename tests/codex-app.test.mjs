// Windows: Codex der Codex-App. Die App legt codex.exe nach
// %LOCALAPPDATA%\OpenAI\Codex\bin\<kennung>\; codexCli() soll sie dort finden, die neueste zuerst. Am Mac prüft der Test die Suche mit einem
// erfundenen Ordner (codexCli() selbst fragt sie nur unter Windows). Unter Windows selbst ist das nicht geprüft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexApp } from '../werkzeuge/plattform.mjs';

test('Codex-App: codex.exe im Ordner der App wird gefunden, die neueste zuerst; ohne Ordner nichts', () => {
  const t = mkdtempSync(join(tmpdir(), 'codex-app-'));
  try {
    const bin = join(t, 'OpenAI', 'Codex', 'bin');
    for (const [kennung, alter] of [['alt1', 300], ['neu2', 10], ['leer3', 5]]) {
      mkdirSync(join(bin, kennung), { recursive: true });
      if (kennung === 'leer3') continue;   // Ordner ohne codex.exe
      const exe = join(bin, kennung, 'codex.exe'); writeFileSync(exe, 'x'); chmodSync(exe, 0o755);
      const zeit = (Date.now() - alter * 1000) / 1000; utimesSync(exe, zeit, zeit);
    }
    assert.deepEqual(codexApp(t), [join(bin, 'neu2', 'codex.exe'), join(bin, 'alt1', 'codex.exe')]);
    assert.deepEqual(codexApp(join(t, 'gibtsnicht')), [], 'kein Ordner der App: leere Liste, kein Fehler');
    assert.deepEqual(codexApp(undefined), [], 'LOCALAPPDATA fehlt (Mac): leere Liste');
  } finally { rmSync(t, { recursive: true, force: true }); }
});

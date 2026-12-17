// Regel 7 der Pflichtprüfung, Symbol: erkennt die Stimmgabel der Referenz-Engine in app/icon.swift und im
// Browser-Tab (public/favicon.png) und kann scheitern. Ohne Server und ohne Chrome, alles in einem Temp-Ordner. Dass die gemerkte Prüfsumme
// zum echten Symbol der Referenz-Engine passt, prüft deren Baukasten (eine neue Engine hat die Stimmgabel nicht mehr).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STIMMGABEL_TAB, stimmgabelImTab, stimmgabelInApp } from '../werkzeuge/symbol.mjs';

test('Symbol: Stimmgabel in App und Browser-Tab wird erkannt, eigenes Symbol und fehlende Datei nicht', () => {
  const t = mkdtempSync(join(tmpdir(), 'symbol-'));
  try {
    mkdirSync(join(t, 'app')); mkdirSync(join(t, 'public'));
    assert.equal(stimmgabelInApp(t), false, 'ohne app/icon.swift: Standard-Symbol');
    assert.equal(stimmgabelImTab(t), false, 'ohne public/favicon.png: Standard-Symbol des Browsers');
    writeFileSync(join(t, 'app', 'icon.swift'), '// Symbol der „Referenz Engine“: Stimmgabel\n');
    assert.equal(stimmgabelInApp(t), true, 'app/icon.swift der Referenz-Engine');
    writeFileSync(join(t, 'app', 'icon.swift'), '// Symbol der „Probe Engine“\n');
    assert.equal(stimmgabelInApp(t), false, 'eigenes app/icon.swift');
    const bild = Buffer.from('erfundenes Bild statt PNG');
    writeFileSync(join(t, 'public', 'favicon.png'), bild);
    assert.equal(stimmgabelImTab(t, createHash('sha256').update(bild).digest('hex')), true, 'gleiche Prüfsumme wie die gemerkte: Stimmgabel');
    assert.equal(stimmgabelImTab(t), false, 'anderes Bild: eigenes Symbol');
    assert.match(STIMMGABEL_TAB, /^[0-9a-f]{64}$/, 'gemerkte Prüfsumme ist eine SHA-256');
  } finally { rmSync(t, { recursive: true, force: true }); }
});

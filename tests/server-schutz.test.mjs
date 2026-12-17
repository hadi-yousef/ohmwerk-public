// nichts auslösen, Dateien bleiben auch über Symlinks im jeweiligen Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dateiverweis } from './dateiverweis.mjs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';

test('Host, Herkunft, Schutz-Header und Dateigrenzen am echten Testserver', async () => {
  const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
  const t = mkdtempSync(join(tmpdir(), 'engine-schutz-')), assets = join(t, 'assets'), port = await freierPort();
  mkdirSync(assets); mkdirSync(join(t, 'extern'));
  const privat = join(t, 'extern', 'privat.pdf');
  writeFileSync(privat, 'nicht ausliefern');
  const verweis = dateiverweis(assets, 'verweis.pdf', privat);
  writeFileSync(join(assets, 'eigen.txt'), 'erlaubt');
  // F-085: fremde HTML- und SVG-Dateien in den Datenordnern (z. B. ein Mail-Anhang, eine heruntergeladene Seite) mit einem Skript, das den Chat steuern will
  const skript = `<script>fetch('/api/app/agent/neu',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({modus:'alles'})})</script>`;
  writeFileSync(join(assets, 'anhang.html'), `<html><body>Rechnung${skript}</body></html>`); writeFileSync(join(assets, 'bild.svg'), `<svg xmlns="http://www.w3.org/2000/svg">${skript}</svg>`);
  writeFileSync(join(assets, 'daten.xml'), '<a>1</a>'); writeFileSync(join(assets, 'foto.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const s = spawn(process.execPath, [join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: {
    ...process.env, PORT: String(port), ENGINE_ASSETS_ORDNER: assets, ENGINE_AGENT_ORDNER: join(t, 'agent'),
    ENGINE_STAND_ORDNER: join(t, 'stand'), ENGINE_AGENTEN_WURZELN: join(t, 'claude'), ENGINE_KONTEN_HEIM: join(t, 'heim'),
    ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'),
    ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'),
    AUFNAHMEN_ORDNER: join(t, 'aufnahmen'), CLAUDE_BIN: join(wurzel, 'tests/ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests/ersatz-codex.mjs')
  } });
  const anfrage = (path, headers = {}, method = 'GET') => new Promise((ok, nein) => {
    const q = request({ hostname: '127.0.0.1', port, path, method, agent: false, headers }, (r) => {
      let text = ''; r.on('data', (d) => { text += d; }); r.on('end', () => ok({ code: r.statusCode, headers: r.headers, text }));
    }); q.on('error', nein); q.end();
  });
  try {
    for (let n = 0; n < 100; n++) { try { await anfrage('/api/engine'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
    for (const path of ['/app/', '/api/engine', '/api/app/agent', '/datei/assets/e/eigen.txt']) {
      assert.equal((await anfrage(path, { Host: 'fremd.example' })).code, 403, path);
    }
    assert.equal((await anfrage('/api/app/agent/neu', { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, 'POST')).code, 403);
    assert.equal((await anfrage('/api/app/agent/neu', { 'Sec-Fetch-Site': 'cross-site', 'Content-Type': 'application/json' }, 'POST')).code, 403);
    const gut = await anfrage('/datei/assets/e/eigen.txt');
    assert.equal(gut.code, 200); assert.equal(gut.text, 'erlaubt');
    assert.equal(gut.headers['x-content-type-options'], 'nosniff'); assert.equal(gut.headers['referrer-policy'], 'no-referrer');
    assert.equal((await anfrage('/datei/assets/e/' + verweis)).code, 404);
    assert.equal((await anfrage('/api/app/medien/pdfinfo?pfad=assets/' + verweis)).code, 404);
    assert.equal((await anfrage('/api/app/medien/pdfseite?pfad=assets/' + verweis)).code, 404);
    assert.equal((await anfrage('/datei/assets/e/%zz')).code, 400);
    assert.equal((await anfrage('/api/engine')).code, 200, 'kaputte URL beendet den Server nicht');
    // HTML, SVG und XML aus Datenordnern in der Sandbox: Skripte laufen nicht, und die Seite hat nicht die Herkunft der Engine (F-085)
    for (const d of ['anhang.html', 'bild.svg', 'daten.xml']) assert.equal((await anfrage(`/datei/assets/e/${d}`)).headers['content-security-policy'], 'sandbox', d);
    assert.equal((await anfrage('/datei/assets/e/foto.png')).headers['content-security-policy'], undefined, 'Bilder brauchen keine Sandbox');
    assert.equal((await anfrage('/app/index.html')).headers['content-security-policy'], undefined, 'die Oberfläche selbst läuft normal');
    assert.equal((await anfrage('/api/app/agent/neu', { Origin: 'null', 'Content-Type': 'application/json' }, 'POST')).code, 403, 'so fragt eine Seite in der Sandbox: abgewiesen');
    const drucker = await anfrage('/api/app/drucker');
    assert.equal(drucker.code, 200); assert.equal(JSON.parse(drucker.text).eingerichtet, false, 'kein fremder Drucker in der Vorlage');
  } finally { await serverBeenden(s); rmSync(t, { recursive: true, force: true }); }
});

// Vorher (Stand 3c01057) gingen Lager und Assets (Finder, Öffnen, Blender, neuer Eintrag) mit curl oder node fetch ohne Origin: 200. Geprüft wird jeder
// schreibende Weg der Vorlage mit drei Anfragen, die nicht aus dem Fenster kommen (ohne Origin, fremder Origin, eigener Origin ohne Sec-Fetch-Site): je 403;
// wie aus dem Fenster: nicht 403 (der Weg selbst darf dann 400 oder 404 sagen). Ausnahme: werkzeuge/neustart.mjs (Agenten starten den Web-Server neu,
// ohne Browser) und die Wege des Agenten-Dienstes, die Werkzeuge über den Socket nutzen (Riegel, App-Werkzeuge mit Schlüssel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'fenster-wege-')), port = await freierPort(), basis = `http://localhost:${port}`;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: { ...process.env, PORT: String(port), ENGINE_NICHT_OEFFNEN: '1',
  ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_EINSTELLUNGEN: join(tmp, 'e.json'),
  ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(tmp, 'nb'), ENGINE_AUFBAU_ORDNER: join(tmp, 'auf'),
  ENGINE_FRAGEN_ORDNER: join(tmp, 'fragen'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_CLAUDE_KONTO: '',
  CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'), AGENT_MODEL: '' } });
test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });

const anfrage = async (pfad, kopf = {}) => (await fetch(basis + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', ...kopf }, body: '{}' })).status;

test('Jeder schreibende Weg nur aus dem Fenster der Engine: ohne Origin (curl), fremd, ohne Sec-Fetch-Site je 403 (F-101)', { timeout: 60000 }, async () => {
  for (let i = 0; i < 100; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const { id } = await (await fetch(`${basis}/api/app/agent/neu`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: '{}' })).json();
  assert.ok(id, 'Gespräch angelegt');
  const WEGE = ['/api/app/lager/neu', '/api/app/lager/probe/oeffnen', '/api/app/lager/probe/finder', '/api/app/assets/oeffnen', '/api/app/assets/finder', '/api/app/assets/blender',
    '/api/app/finder?pfad=ausgabe/aufbauten/a/b.stl', '/api/app/notizbuecher/notiz', '/api/app/education/notiz', '/api/app/education/entfernen', '/api/app/education/import',
    '/api/app/fragen/probe/weitergeben', '/api/app/stufen/probe/starten', '/api/app/einstellungen',
    `/api/app/agent/${id}/stopp`, `/api/app/agent/${id}/konto`, `/api/app/agent/${id}/modell`, `/api/app/agent/${id}/denken`, `/api/app/agent/${id}/immer`,
    `/api/app/agent/${id}/vorwaermen`, `/api/app/agent/${id}/entfernen`, '/api/app/agent/anhang?name=a.png'];
  const offen = [];
  for (const w of WEGE) {
    for (const [art, kopf] of [['ohne Origin', {}], ['fremd', { Origin: 'https://fremd.example', 'Sec-Fetch-Site': 'cross-site' }], ['ohne Sec-Fetch-Site', { Origin: basis }]]) {
      const code = await anfrage(w, kopf); if (code !== 403) offen.push(`${w} ${art}: ${code}`);
    }
  }
  assert.deepEqual(offen, [], `ohne Fenster nicht abgewiesen:\n${offen.join('\n')}`);
  for (const w of WEGE.filter((x) => !x.endsWith('/entfernen'))) assert.notEqual(await anfrage(w, fenster(basis)), 403, `aus dem Fenster: ${w}`);
});

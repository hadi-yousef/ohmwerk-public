// Agent-Chat: ausdrückliches Ende des Agenten-Dienstes (SIGTERM) schreibt kein „Claude Code endete mit 143“ in die Chats. Ein ruhiger Chat endet still (absichtlichBeenden), ein Chat mit offener Karte endet wie bei
// „Stopp“ mit einem klaren Hinweis. Der Ersatz-Claude endet wie das echte Claude Code auf SIGTERM nach 300 ms mit 143. Alles in einem Probe-Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { hoeflichBeenden } from '../werkzeuge/plattform.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-ende-')), ORDNER = join(tmp, 'agent');
const port = await freierPort(), basis = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), AGENT_MODEL: '',
  ENGINE_AGENT_ORDNER: ORDNER, ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
  ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1' };
delete env.ENGINE_CLAUDE_KONTO;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
const datei = (id) => JSON.parse(readFileSync(join(ORDNER, `${id}.json`), 'utf8'));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { try { if (await bed()) return true; } catch { /* noch nicht */ } await warte(30); } return false; }
const zustand = async (id) => (await (await fetch(`${basis}/api/app/agent`)).json()).gespraeche.find((g) => g.id === id)?.status;   // Karten stehen erst beim nächsten Sichern in der Datei
const ablauf = (g) => g.verlauf.filter((e) => e.typ !== 'stueck').map((e) => `${e.typ}${e.status ? ` ${e.status}` : ''}${e.typ === 'fehler' || e.typ === 'hinweis' ? ` „${e.text}“` : ''}`).join(' → ');

test('SIGTERM an den Agenten-Dienst: ruhiger Chat ohne Meldung, Chat mit offener Karte mit Hinweis, nie „endete mit 143“', async () => {
  for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await warte(100); } }
  const ruhig = (await post('/api/app/agent/neu', { modell: 'haiku', modus: 'alles' })).id;   // „Alles erlauben“: der Write des Ersatzes geht ohne Karte
  await post(`/api/app/agent/${ruhig}/senden`, { text: 'Leg eine Datei an' });
  assert.ok(await bis(async () => datei(ruhig).verlauf.some((e) => e.typ === 'fertig') && (await zustand(ruhig)) === 'frei'), 'erster Zug fertig');
  const wartet = (await post('/api/app/agent/neu', { modell: 'haiku', modus: 'fragen' })).id;
  await post(`/api/app/agent/${wartet}/senden`, { text: 'Leg eine Datei an' });
  assert.ok(await bis(async () => (await zustand(wartet)) === 'wartet'), 'Karte offen');
  await warte(200);
  const dienst = (await (await fetch(`${basis}/api/app/neustart`)).json()).dienst.pid;
  await serverBeenden(server); // Der neue Aufbau lässt offene Karten zunächst im Dienst weiterleben.
  await hoeflichBeenden(dienst); // SIGTERM, unter Windows die Ende-Pipe. Hartes Ende des eigenen Testdienstes, etwa beim Abmelden.
  assert.ok(await bis(() => datei(wartet).verlauf.some((e) => e.typ === 'frage-weg')), 'Dienst hat die offene Karte abgeschlossen');
  assert.notEqual(server.exitCode ?? server.signalCode, null, 'Server beendet');
  const a = datei(ruhig), b = datei(wartet);
  assert.deepEqual(a.verlauf.filter((e) => e.typ === 'fehler').map((e) => e.text), [], `ruhiger Chat: ${ablauf(a)}`);
  assert.deepEqual(b.verlauf.filter((e) => e.typ === 'fehler').map((e) => e.text), [], `Chat mit Karte: ${ablauf(b)}`);
  assert.match(b.verlauf.filter((e) => e.typ === 'hinweis').at(-1)?.text ?? '', /beendet, während diese Rückfrage offen war/, `Chat mit Karte: ${ablauf(b)}`);
  assert.ok(b.verlauf.some((e) => e.typ === 'frage-weg'), 'die Karte ist weg');
});

test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// Agent-Chat: „Stopp“ und sofort eine neue Nachricht. Der Ersatz-Claude (tests/ersatz-claude.mjs)
// endet wie das echte Claude Code auf SIGTERM nicht sofort, sondern nach 300 ms mit 143. Früher hing der endende Prozess so lange am Gespräch:
// Die Nachricht ging an ihn und verloren, sein Ende kam als „Claude Code endete mit 143“ in den Chat. Dazu Codex mit demselben Ablauf.
// Was der gestoppte Prozess beim Enden noch ausgibt (Ersatz mit „NACHHALL“), zählt nicht. Ohne echte KI, kostet nichts, alles in einem Probe-Ordner.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-stopp-')), protokoll = join(tmp, 'claude.jsonl'), CODEX_LOG = join(tmp, 'codex.jsonl');
const port = await freierPort(), basis = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: protokoll, CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: CODEX_LOG, AGENT_MODEL: '',
  ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
  ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1' };
delete env.ENGINE_CLAUDE_KONTO;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const zeilen = (d) => { try { return readFileSync(d, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const prozesse = () => zeilen(protokoll).filter((z) => z.args);   // je Start des Ersatz-Claude eine Zeile mit pid und args
// Ob vom gestoppten Prozess noch etwas kommt, prüft der Test erst, wenn nichts mehr kommen KANN: Bis Vorlage
// 0.4.0 stand hier eine feste Wartezeit (erst 600, dann 1500 ms, „länger als der Prozess zum Enden braucht“). Ein Prozess, der unter Last länger
// zum Enden braucht, wäre danach noch gekommen: Der Test hätte einen Fehler übersehen. Jetzt: (1) warten, bis der gestoppte Prozess weg ist; der
// Dienst ist sein Elternprozess und hat ihn dann schon abgeholt; der falsche Fall „endet nie“ ist ein eigener Fehler. (2) Noch ein Zug als Schranke:
// Seine Antwort braucht mehrere Wege durch den Dienst, alles, was der alte Prozess vor seinem Ende ausgegeben hat, lag da schon im Rohr.
const SCHRANKE = 'Schranke WERKZEUG Read {"file_path":"INDEX.md"}';   // wie werkzeug('Read', …) weiter unten
async function nachDemEnde(id, s, pid) {
  assert.ok(await bis(() => !lebt(pid), 15000), `der gestoppte Prozess endet nicht (pid ${pid})`);
  const vorher = s.typ('fertig').length;
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: SCHRANKE })).ok, true);   // Lesen geht ohne Karte
  assert.ok(await bis(() => s.typ('fertig').length > vorher, 15000), `keine Antwort auf die Schranke: ${ablauf(s)}`);
}
async function bereit() { for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); return; } catch { await warte(100); } } throw new Error('Server startet nicht'); }
// Ereignisstrom eines Gesprächs mitschreiben (erstes Ereignis: anfang)
async function mitlesen(id) {
  const ereignisse = [], c = new AbortController();
  (async () => {
    try {
      const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
      for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ereignisse.push(JSON.parse(b.slice(6))); } }
    } catch { /* abgebrochen */ }
  })();
  await bis(() => ereignisse.length > 0);
  return { ereignisse, typ: (t) => ereignisse.filter((e) => e.typ === t), zu: () => c.abort() };
}
// Was nach dem Anfang im Strom kam, kurz: „ich → status denkt → fehler „…“ → status frei“ (steht in der Meldung, wenn ein Test scheitert)
const ablauf = (s) => s.ereignisse.slice(1).filter((e) => e.typ !== 'stueck').map((e) => `${e.typ}${e.status ? ` ${e.status}` : ''}${e.typ === 'fehler' ? ` „${e.text}“` : ''}`).join(' → ');
const werkzeug = (name, input) => `WERKZEUG ${name} ${JSON.stringify(input)}`;

test('Claude: Nachricht gleich nach „Stopp“ geht an einen neuen Prozess und bekommt eine Antwort, kein „Claude Code endete mit 143“', async () => {
  await bereit();
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'fragen' }), s = await mitlesen(id);
  await post(`/api/app/agent/${id}/senden`, { text: werkzeug('Bash', { command: 'ls' }) });   // der Ersatz fragt nach dem Befehl: Karte offen
  assert.ok(await bis(() => s.typ('frage').length === 1), 'keine Karte');
  const karte = s.typ('frage')[0], starts = prozesse, n = starts().length, alt = starts().at(-1).pid;
  assert.equal((await post(`/api/app/agent/${id}/stopp`)).ok, true);
  // sofort danach, während der gestoppte Prozess noch endet (300 ms); Lesen ist ohne Karte erlaubt, kommt die Nachricht an, ist der Zug fertig
  const text = `Gleich nach Stopp ${werkzeug('Read', { file_path: 'INDEX.md' })}`;
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text })).ok, true);
  assert.ok(await bis(() => s.typ('fertig').length === 1, 15000), `keine Antwort auf die Nachricht nach Stopp: ${ablauf(s)}`);
  await nachDemEnde(id, s, alt);
  assert.deepEqual(s.typ('fehler').map((e) => e.text), [], `kein Fehler nach dem gewollten Ende: ${ablauf(s)}`);
  assert.equal(starts().length, n + 1, 'die Nachricht startet einen neuen Prozess (die Schranke geht an denselben)');
  const st = starts().at(-1).args; assert.equal(st[st.indexOf('--resume') + 1], 'ersatz-sitzung', 'das Gespräch geht mit --resume weiter');
  assert.deepEqual(zeilen(protokoll).filter((z) => z.nachricht).slice(-2).map((z) => z.nachricht), [text, SCHRANKE], 'der neue Prozess hat die Nachricht');
  assert.ok(s.typ('frage-weg').some((e) => e.frage === karte.frage), 'die Karte des gestoppten Zugs ist weg');
  assert.equal(s.typ('hinweis').filter((e) => /^Gestoppt/.test(e.text)).length, 1);
  assert.equal(s.typ('status').at(-1).status, 'frei');
  s.zu();
});

test('Claude: Was der gestoppte Prozess beim Enden noch ausgibt, kommt nicht in den Chat und stört den neuen Zug nicht', async () => {
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'fragen' }), s = await mitlesen(id);
  await post(`/api/app/agent/${id}/senden`, { text: `${werkzeug('Bash', { command: 'ls' })} NACHHALL` });   // auf SIGTERM: noch Text und ein Abschluss mit Fehler
  assert.ok(await bis(() => s.typ('frage').length === 1), 'keine Karte');
  const alt = prozesse().at(-1).pid;
  await post(`/api/app/agent/${id}/stopp`);
  await post(`/api/app/agent/${id}/senden`, { text: `Weiter ${werkzeug('Read', { file_path: 'INDEX.md' })}` });
  assert.ok(await bis(() => s.typ('fertig').length >= 1, 15000), `keine Antwort: ${ablauf(s)}`);
  await nachDemEnde(id, s, alt);
  assert.deepEqual(s.typ('fehler').map((e) => e.text), [], `nichts vom gestoppten Prozess: ${ablauf(s)}`);
  assert.equal(s.typ('fertig').length, 2, `nur die Abschlüsse des neuen Zugs und der Schranke: ${ablauf(s)}`);
  assert.ok(!s.typ('text').some((e) => /Nachhall/.test(e.text)), 'kein Text vom gestoppten Prozess');
  assert.equal(s.typ('status').at(-1).status, 'frei');
  s.zu();
});

test('Codex: Nachricht gleich nach „Stopp“ geht an einen neuen Prozess im selben Thread und bekommt eine Antwort', async () => {
  const { id } = await post('/api/app/agent/neu', { modell: 'gpt-6.1-terra' }), s = await mitlesen(id);
  await post(`/api/app/agent/${id}/senden`, { text: 'LANG arbeiten' });   // der Ersatz-Codex bleibt im Zug hängen
  assert.ok(await bis(() => zeilen(CODEX_LOG).some((z) => z.an === 'turn/start') && s.typ('status').at(-1)?.status === 'denkt'), 'Zug läuft nicht');
  assert.equal((await post(`/api/app/agent/${id}/stopp`)).ok, true);
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: 'Sag Hallo' })).ok, true);
  assert.ok(await bis(() => s.typ('fertig').length === 1, 15000), `keine Antwort auf die Nachricht nach Stopp: ${ablauf(s)}`);
  assert.equal(s.typ('text').at(-1)?.text, `Hallo ${N.kurz}`);
  assert.ok(zeilen(CODEX_LOG).some((z) => z.an === 'thread/resume' && z.params.threadId === 'faden-1'), 'weiter im selben Thread');
  await warte(300);
  assert.deepEqual(s.typ('fehler').map((e) => e.text), [], `kein Fehler: ${ablauf(s)}`);
  assert.equal(s.typ('status').at(-1).status, 'frei');
  s.zu();
});

test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });

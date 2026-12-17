// Agent-Chat: Nachricht mitten im Zug. Vorher blieb der Chat nach „fertig“ auf „denkt“ hängen, wenn Claude Code die Nachricht
// in den laufenden Zug aufnahm (nur ein „result“). Nachgestellt mit dem Ersatz-Claude nach den Probeläufen mit Claude Code 2.1.322 (12.11.2026):
//  (1) aufgenommen in den laufenden Zug (ERSATZ_AUFNEHMEN): ein „fertig“, danach frei
//  (2) als eigener nächster Zug: zwei „fertig“, dazwischen „denkt“, danach frei
//  (3) /clear mitten im Zug: eigenes Ende ohne Zug, danach frei
//  (4) Claude Code ohne Rückmeldung (ERSATZ_OHNE_REPLAY) und aufgenommen: das Sicherheitsnetz macht den Chat nach ENGINE_AGENT_STILL_MS frei
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
const offen = [], tmps = [];
test.after(async () => { for (const s of offen) await serverBeenden(s); for (const t of tmps) rmSync(t, { recursive: true, force: true }); });

async function engine(zusatz = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'agent-nach-')); tmps.push(tmp);
  const port = await freierPort(), basis = `http://localhost:${port}`, protokoll = join(tmp, 'claude.jsonl');
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: protokoll, AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(tmp, 'agent'),
    ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
    ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1', ...zusatz };
  delete env.ENGINE_CLAUDE_KONTO; delete env.ERSATZ_AUFNEHMEN; delete env.ERSATZ_OHNE_REPLAY; Object.assign(env, zusatz);
  const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env }); offen.push(server);
  for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await warte(100); } }
  // POST über node:http, nicht fetch: fetch (undici) schickt die zweite Anfrage über dieselbe Verbindung erst nach 455 bis 458 ms (gemessen in der
  const post = (p, o = {}) => new Promise((ok, nein) => { const k = JSON.stringify(o); const r = request(basis + p, { method: 'POST', agent: false, headers: { ...fenster(basis), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(k) } }, (a) => { let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; }); a.on('end', () => { try { ok(JSON.parse(t)); } catch (e) { nein(e); } }); }); r.on('error', nein); r.end(k); });
  const zeilen = () => { try { return readFileSync(protokoll, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
  async function gespraech() {
    const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'alles' }), ereignisse = [], c = new AbortController();
    (async () => {
      try {
        const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
        for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ereignisse.push(JSON.parse(b.slice(6))); } }
      } catch { /* abgebrochen */ }
    })();
    await bis(() => ereignisse.length > 0);
    const typ = (t) => ereignisse.filter((e) => e.typ === t), zustand = () => typ('status').at(-1)?.status;
    return { id, typ, zustand, alle: () => ereignisse, zu: () => c.abort(), senden: (text) => post(`/api/app/agent/${id}/senden`, { text }) };
  }
  return { gespraech, zeilen };
}

test('(1) Claude nimmt die Nachricht in den laufenden Zug auf: ein „fertig“, danach frei statt „denkt“', async () => {
  const e = await engine({ ERSATZ_AUFNEHMEN: '1' }), g = await e.gespraech();
  await g.senden('Arbeite lange DAUER 600');
  assert.ok(await bis(() => g.typ('stueck').length > 0), 'der Zug läuft');
  const r = await g.senden('Noch etwas'); assert.equal(r.nachgeschoben, true);
  assert.ok(await bis(() => g.typ('fertig').length === 1), 'Zug fertig');
  assert.ok(await bis(() => g.zustand() === 'frei', 2000), `frei nach dem Zug, war: ${g.zustand()}`);
  await warte(300); assert.equal(g.typ('fertig').length, 1, 'kein zweiter Zug'); assert.equal(g.zustand(), 'frei');
  assert.ok(e.zeilen().some((z) => z.nachricht === 'Noch etwas' && z.aufgenommen), 'der Ersatz hat sie im Zug aufgenommen');
  assert.ok(g.typ('text').some((x) => /Aufgenommen: Noch etwas/.test(x.text)));
  g.zu();
});

test('(2) Nachricht als eigener nächster Zug: zwei „fertig“, dazwischen „denkt“, danach frei', async () => {
  const e = await engine(), g = await e.gespraech();
  await g.senden('Arbeite lange DAUER 500');
  assert.ok(await bis(() => g.typ('stueck').length > 0));
  await g.senden('Danach bitte noch DAUER 300');
  assert.ok(await bis(() => g.typ('fertig').length === 1));
  const nachErstem = g.typ('status').slice(-1)[0]?.status; assert.equal(nachErstem, 'denkt', 'nach dem ersten Zug wartet die Engine auf den nächsten');
  assert.ok(await bis(() => g.typ('fertig').length === 2), 'der zweite Zug kam');
  assert.ok(await bis(() => g.zustand() === 'frei', 2000), `frei, war: ${g.zustand()}`);
  g.zu();
});

test('(3) /clear mitten im Zug: eigenes Ende ohne Zug, danach frei', async () => {
  const e = await engine(), g = await e.gespraech();
  await g.senden('Arbeite lange DAUER 500');
  assert.ok(await bis(() => g.typ('stueck').length > 0));
  await g.senden('/clear');
  assert.ok(await bis(() => g.typ('fertig').length === 2), 'zwei Enden: der Zug und der Befehl');
  assert.ok(await bis(() => g.zustand() === 'frei', 2000), `frei, war: ${g.zustand()}`);
  assert.ok(e.zeilen().some((z) => z.nachricht === '/clear'));
  g.zu();
});

test('(4) Ohne Rückmeldung von Claude Code: das Sicherheitsnetz macht den Chat frei, sobald nichts mehr kommt', async () => {
  const e = await engine({ ERSATZ_AUFNEHMEN: '1', ERSATZ_OHNE_REPLAY: '1', ENGINE_AGENT_STILL_MS: '400' }), g = await e.gespraech();
  await g.senden('Arbeite lange DAUER 500');
  assert.ok(await bis(() => g.typ('stueck').length > 0));
  await g.senden('Noch etwas');
  assert.ok(await bis(() => g.typ('fertig').length === 1));
  assert.ok(await bis(() => g.zustand() === 'frei', 3000), `nach 400 ms Stille frei, war: ${g.zustand()}`);
  // Reihenfolge im Strom (unabhängig davon, wann er ankommt): erst das Ende des Zugs, dann „denkt“ (die Engine weiß noch nichts), dann „frei“
  const folge = g.alle().filter((x) => x.typ === 'fertig' || x.typ === 'status').map((x) => x.status ?? x.typ), ab = folge.indexOf('fertig');
  assert.deepEqual(folge.slice(ab), ['fertig', 'denkt', 'frei'], JSON.stringify(folge));
  assert.ok(e.zeilen().some((z) => z.nachricht === 'Noch etwas' && z.aufgenommen), 'im Zug aufgenommen');
  g.zu();
});

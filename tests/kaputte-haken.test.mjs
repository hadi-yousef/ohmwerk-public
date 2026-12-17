// Agenten-Wand: kaputte abgehakt.json wird nie überschrieben (Teil agenten-live.mjs).
// Vorher: Eine vorhandene, aber kaputte Datei galt als leer, und die Wand schrieb sie schon beim bloßen Anzeigen mit leeren Haken zurück.
// Alles in Temp-Ordnern (ENGINE_AGENTEN_WURZELN), nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'kaputt-haken-')), wurzeln = join(tmp, 'claude'); mkdirSync(wurzeln, { recursive: true });
Object.assign(process.env, { ENGINE_AGENTEN_WURZELN: wurzeln, ENGINE_NICHT_OEFFNEN: '1' });
const { agentenWand } = await import('../werkzeuge/agenten-live.mjs');
const lesen = (p) => readFileSync(p, 'utf8');

test('Agenten-Wand: kaputte abgehakt.json wird nicht überschrieben; Haken setzen meldet den Fehler', async () => {
  const engine = join(tmp, 'Wand'); mkdirSync(engine); const ord = join(wurzeln, 'projects', engine.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(ord, { recursive: true });
  const jetzt = Date.now(), zeit = (min) => new Date(jetzt - min * 60e3).toISOString();
  const p = join(ord, 'eeeeeeee-0001.jsonl');
  writeFileSync(p, [{ type: 'user', timestamp: zeit(9), entrypoint: 't3-code', message: { role: 'user', content: 'Notiz anlegen' } }, { type: 'assistant', timestamp: zeit(8), message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Fertig.' }] } }, { type: 'custom-title', customTitle: 'Notiz' }].map((z) => JSON.stringify(z)).join('\n') + '\n');
  const t = new Date(jetzt - 8 * 60e3); utimesSync(p, t, t);
  const datei = join(tmp, 'abgehakt.json'), inhalt = '{ "seit": 1, "sitzungen": { "eeeeeeee-0001": 5 }';   // halbe Datei
  writeFileSync(datei, inhalt);
  const wand = agentenWand({ wurzel: engine, haken: datei });
  assert.ok(wand.liste().some((a) => a.id === 'eeeeeeee-0001'), 'die Wand zeigt trotzdem alles');
  assert.equal(lesen(datei), inhalt, 'schon das Anzeigen schreibt nichts');
  const ruf = async (teile, koerper = '{}') => {
    const req = { method: 'POST', headers: { host: 'localhost:3100', 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield Buffer.from(koerper); } };
    let code = 0, aus = ''; const res = { writeHead: (c) => { code = c; return res; }, end: (x) => { aus = String(x ?? ''); } };
    await wand.api(req, res, new URL('http://localhost:3100/api/app/agenten'), teile, (r) => !r.headers.origin); return { code, d: aus ? JSON.parse(aus) : null };
  };
  const r = await ruf(['eeeeeeee-0001', 'abhaken']);
  assert.equal(r.code, 409, JSON.stringify(r.d)); assert.match(r.d.fehler, /abgehakt\.json ist beschädigt/);
  assert.equal(lesen(datei), inhalt, 'Datei unverändert');
  writeFileSync(datei, JSON.stringify({ seit: Date.now(), sitzungen: {} }));
  const r2 = await ruf(['eeeeeeee-0001', 'abhaken']); assert.equal(r2.code, 200, JSON.stringify(r2.d)); assert.ok(JSON.parse(lesen(datei)).sitzungen['eeeeeeee-0001'] > 0);
  // Fehlt die Datei, legt die Wand sie mit der Vorgabe an
  const neu = join(tmp, 'neu-abgehakt.json'); assert.equal(existsSync(neu), false);
  agentenWand({ wurzel: engine, haken: neu }).liste(); assert.ok(JSON.parse(lesen(neu)).seit > 0);
});

test('Aufräumen', () => { rmSync(tmp, { recursive: true, force: true }); });

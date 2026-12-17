// Weiterreichen an den Agenten-Dienst (werkzeuge/dienst-weiter.mjs): wann eine Anfrage noch einmal geht, und dass die
// 502-Antwort den Fehlercode nennt. Dazu ein kleiner Server am Socket, der jede Verbindung sofort schließt (wie ein Dienst, der eine Verbindung
// gerade zumacht): GET geht noch einmal, POST nicht, und der Text nennt den Code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dienstFehler, nochmal, versuch } from '../werkzeuge/dienst-weiter.mjs';
import { adresse } from '../werkzeuge/dienst-adresse.mjs';

test('noch einmal: nie angekommen immer; GET und HEAD bei jedem Fehler der Verbindung; POST nur ECONNRESET auf benutzter Verbindung', () => {
  for (const methode of ['GET', 'HEAD', 'POST', 'DELETE']) for (const code of ['ECONNREFUSED', 'ENOENT']) assert.equal(nochmal({ methode, code }), true, `${methode} ${code}`);
  // F-176: EPIPE auf einer wiederverwendeten Verbindung bei GET (bis Vorlage 0.4.0: 502)
  assert.equal(nochmal({ methode: 'GET', code: 'EPIPE', wiederverwendet: true }), true);
  for (const code of ['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNABORTED']) for (const wiederverwendet of [false, true]) {
    assert.equal(nochmal({ methode: 'GET', code, wiederverwendet }), true, `GET ${code}`);
    assert.equal(nochmal({ methode: 'HEAD', code, wiederverwendet }), true, `HEAD ${code}`);
  }
  // Fehler im Programm oder eine kaputte Antwort kämen beim zweiten Mal genauso
  for (const code of ['ERR_INVALID_CHAR', 'HPE_INVALID_CONSTANT', '', undefined]) assert.equal(nochmal({ methode: 'GET', code }), false, `GET ${code}`);
  // POST: Risiko doppelter Ausführung wie bisher, nur ECONNRESET auf einer schon benutzten Verbindung
  assert.equal(nochmal({ methode: 'POST', code: 'ECONNRESET', wiederverwendet: true }), true);
  assert.equal(nochmal({ methode: 'POST', code: 'ECONNRESET', wiederverwendet: false }), false);
  assert.equal(nochmal({ methode: 'POST', code: 'EPIPE', wiederverwendet: true }), false, 'EPIPE kam schon nach ausgeführter Anfrage');
  assert.equal(nochmal({ methode: 'POST', code: 'ETIMEDOUT', wiederverwendet: true }), false);
  // Live-Strom: wie bisher
  assert.equal(nochmal({ methode: 'GET', code: 'ECONNRESET', live: true }), true);
  assert.equal(nochmal({ methode: 'GET', code: 'EPIPE', live: true }), false);
});

test('Text der 502-Antwort nennt den Fehlercode', () => {
  assert.deepEqual(dienstFehler(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })), { fehler: 'Agenten-Dienst: socket hang up (ECONNRESET)', code: 'ECONNRESET' });
  assert.deepEqual(dienstFehler(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })), { fehler: 'Agenten-Dienst: write EPIPE', code: 'EPIPE' }, 'Code steht schon im Text: nicht doppelt');
  assert.deepEqual(dienstFehler(new Error('kaputt')), { fehler: 'Agenten-Dienst: kaputt' });
});

test('Dienst schließt jede Verbindung sofort: GET geht noch einmal, POST endet mit Fehler, die 502-Antwort nennt den Code', async () => {
  const ordner = mkdtempSync(join(tmpdir(), 'dienst-weiter-')), a = adresse(join(ordner, 'agent')); mkdirSync(join(ordner, 'agent'));
  const server = createServer((s) => s.destroy()); await new Promise((ok) => server.listen(a, ok));
  try {
    const g = await versuch({ adresse: a, methode: 'GET', ziel: '/api/app/agent/x/werkzeuge' });
    assert.equal(g.nochmal, true, `GET: ${g.fehler?.code ?? ''}`); assert.match(g.code, /^E[A-Z]+$/);
    const p = await versuch({ adresse: a, methode: 'POST', ziel: '/api/app/agent/x/senden', kopf: { 'content-type': 'application/json', 'content-length': 2 }, koerper: Buffer.from('{}') });
    assert.ok(p.fehler, 'POST auf frischer Verbindung geht nicht noch einmal'); assert.match(p.fehler.code, /^E[A-Z]+$/);
    const t = dienstFehler(p.fehler);
    assert.equal(t.code, p.fehler.code); assert.ok(t.fehler.includes(p.fehler.code), t.fehler);
    // Socket fehlt ganz: nie angekommen, auch POST geht noch einmal
    const n = await versuch({ adresse: adresse(join(ordner, 'fehlt')), methode: 'POST', ziel: '/x', koerper: Buffer.from('{}') });
    assert.equal(n.nochmal, true);
  } finally { await new Promise((ok) => server.close(ok)); rmSync(ordner, { recursive: true, force: true }); }
});

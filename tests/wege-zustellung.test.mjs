import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adresse } from '../werkzeuge/dienst-adresse.mjs';
import { aktionenWeb } from '../werkzeuge/aktionen-web.mjs';

test('Web-Auftrag liefert auch eine übergroße Antwort zurück und wiederholt nur die fehlgeschlagene Zustellung', async (t) => {
  const ordner = mkdtempSync(join(tmpdir(), 'weg-post-'));
  const dienst = adresse(ordner), nr = 'probe';
  const empfangen = [], verbindungen = new Set();
  let aufrufe = 0, ende;
  const fertig = new Promise((ok) => { ende = ok; });
  const ziel = createServer((req, res) => {
    aufrufe++;
    res.end(JSON.stringify({ text: 'a'.repeat(1 << 20) }));
  });
  const sammler = createServer(async (req, res) => {
    if (req.url === '/dienst/wege') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ typ: 'weg', nr, methode: 'POST', pfad: '/api/probe' }) + '\n\n');
      return;
    }
    let text = '';
    for await (const d of req) text += d;
    empfangen.push(JSON.parse(text));
    if (empfangen.length === 1) { res.writeHead(503); res.end(); }
    else { res.end('{"ok":true}'); ende(); }
  });
  for (const s of [ziel, sammler]) s.on('connection', (sock) => { verbindungen.add(sock); sock.on('close', () => verbindungen.delete(sock)); });
  const web = aktionenWeb({ wurzel: ordner, engine: {}, dienst, kopf: 'x-probe', port: () => ziel.address().port });
  t.after(async () => {
    web.aufhoeren();
    for (const sock of verbindungen) sock.destroy();
    await Promise.all([ziel, sammler].map((s) => new Promise((ok) => s.close(ok))));
    rmSync(ordner, { recursive: true, force: true });
  });
  ziel.listen(0, '127.0.0.1');
  await once(ziel, 'listening');
  sammler.listen(dienst);
  await once(sammler, 'listening');
  web.starten();
  let uhr;
  try { await Promise.race([fertig, new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error('Ergebnis fehlt')), 10000); })]); }
  finally { clearTimeout(uhr); }
  assert.equal(empfangen[0]?.status, 413, 'übergroßes Ergebnis muss als kompakter Fehler ankommen');
  assert.equal(empfangen[0].nr, nr);
  assert.match(empfangen[0].antwort.fehler, /zu groß/);
  assert.deepEqual(empfangen, [empfangen[0], empfangen[0]], 'nach 503 dasselbe Ergebnis erneut zustellen');
  assert.equal(aufrufe, 1);
});

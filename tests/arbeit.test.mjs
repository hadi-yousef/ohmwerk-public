// Arbeitsprotokoll der Agenten, nur lokal (ersetzt den früheren Weg in eine externe Projektverwaltung). Gesehen am 15.12.2026: Der
// Agent im Agent-Chat legte für jeden Schaltungswunsch einen externen Auftrag an (Nr. 1670 bis 1672). Geprüft im Temp-Ordner, nie mit echten Daten:
//  1. neu, stand, fertig, lesen schreiben nur die lokale Datei und die Werkstatt; eine angebundene Projektverwaltung (erfundener Client im Temp-Ordner, der jeden
//     Aufruf in eine Datei schreibt) wird dabei nie aufgerufen, auch nicht mit aktivierter Einstellung.
//  2. Wege des Servers an einem Probe-Server: die vier Werkzeuge, Schreiben nur aus dem Fenster, Protokoll im Probe-Ordner.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { probenServerStarten } from './server-ende.mjs';
import { SCHLUESSEL, fenster } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-arbeit-'));
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const client = join(tmp, 'extern', 'client.py'), spur = join(tmp, 'extern', 'aufrufe.txt'), einst = join(tmp, 'ohmwerk.json');
let A, basis, beenden;

before(async () => {
  // Erfundener Client: jeder Import hinterlässt eine Spur. Er darf nie geladen werden.
  mkdirSync(dirname(client), { recursive: true }); writeFileSync(client, `open(${JSON.stringify(spur)}, "a").write("geladen\\n")\n`);
  writeFileSync(einst, JSON.stringify({ extern: { art: 'an', client, python: 'python3', projekt: 'Ohmwerk' } }));
  Object.assign(process.env, { OHMWERK_EINSTELLUNGEN: einst, ENGINE_STAND_ORDNER: join(tmp, 'werkstatt'), OHMWERK_ARBEIT_ORDNER: join(tmp, 'arbeit') });
  A = await import('../werkzeuge/arbeit.mjs');
  const port = await freierPort(); basis = `http://127.0.0.1:${port}`;
  beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'werkstatt-server'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    ENGINE_NICHT_OEFFNEN: '1', OHMWERK_EINSTELLUNGEN: einst, OHMWERK_ARBEIT_ORDNER: join(tmp, 'arbeit-server'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'keine-beispiele'), CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs') } });
  // Warten auf den Server selbst: Frist 8 s, so lange braucht der Start der Engine im falschen Fall nie (gemessen in ohmwerk-wege.test.mjs mit derselben Schleife)
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${basis}/api/engine`)).ok) break; } catch { await warte(100); } }
});
after(async () => { try { await beenden?.(); } finally { rmSync(tmp, { recursive: true, force: true }); } });

// Beleg:
test('neu, stand, fertig, lesen: nur lokal, eine angebundene Projektverwaltung wird nie aufgerufen', async () => {
  const n = await A.arbeit({ was: 'neu', titel: 'Steckbrett füllen', text: 'Füll das Steckbrett mit LEDs.', prio: 'hoch', naechstes: 'Katalog lesen', aufbau: 'neu' });
  assert.deepEqual([n.ok, n.ort, n.nr], [true, 'lokal', 1]);
  const s = await A.arbeit({ was: 'stand', nr: 1, stand: '18 Ketten geplant', naechstes: 'schreiben' }); assert.equal(s.nr, 1);
  const l = await A.arbeit({ was: 'lesen' });
  assert.deepEqual(l.offen.map((x) => [x.nr, x.stand.naechstes, x.aufbau]), [[1, 'schreiben', 'neu']]);
  const f = await A.arbeit({ was: 'fertig', nr: 1, ergebnis: '55 Bauteile, 38 Leitungen' }); assert.equal(f.ok, true);
  const l2 = await A.arbeit({ was: 'lesen' }); assert.deepEqual([l2.offen.length, l2.zuletzt.map((x) => x.nr)], [0, [1]]);
  const p = JSON.parse(readFileSync(join(tmp, 'arbeit', 'protokoll.json'), 'utf8')); assert.equal(p.eintraege[0].fertig.ergebnis, '55 Bauteile, 38 Leitungen');
  const w = JSON.parse(readFileSync(join(tmp, 'werkstatt', 'arbeit-1', 'stand.json'), 'utf8')); assert.equal(w.laeuft, false, 'Werkstatt: fertig');
  await assert.rejects(A.arbeit({ was: 'stand', nr: 42, stand: 'x' }), /Kein Eintrag Nr\. 42/);
  await assert.rejects(A.arbeit({ was: 'neu' }), /titel fehlt/);
  await assert.rejects(A.arbeit({ was: 'loeschen' }), /was:/);
  assert.equal(existsSync(spur), false, 'der Client der Projektverwaltung wurde nie geladen');
});

// Beleg:
test('Wege des Servers: die vier Werkzeuge, Schreiben nur aus dem Fenster, Protokoll im eigenen Ordner', async () => {
  const post = async (p, o, kopf = fenster(basis)) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, d: await r.json() }; };
  assert.equal((await post('/api/app/ohm/arbeit', { titel: 'x', text: 'y' }, { Origin: basis, 'Sec-Fetch-Site': 'same-origin' })).code, 403, 'ohne Fenster-Schlüssel nichts');
  const n = await post('/api/app/ohm/arbeit', { titel: 'Über den Weg', text: 'Probe', prio: 'niedrig' }); assert.equal(n.code, 200, JSON.stringify(n.d));
  const s = await post(`/api/app/ohm/arbeit/${n.d.nr}/stand`, { stand: 'läuft', naechstes: 'prüfen' }); assert.equal(s.code, 200, JSON.stringify(s.d));
  const g = await (await fetch(`${basis}/api/app/ohm/arbeit?nr=${n.d.nr}`)).json(); assert.equal(g.notizen.at(-1).naechstes, 'prüfen');
  const f = await post(`/api/app/ohm/arbeit/${n.d.nr}/fertig`, { ergebnis: 'geprüft' }); assert.equal(f.code, 200, JSON.stringify(f.d));
  assert.equal((await post('/api/app/ohm/arbeit/12/anders', {})).code, 404);
  assert.ok(existsSync(join(tmp, 'arbeit-server', 'protokoll.json')), 'Protokoll des Probe-Servers im Probe-Ordner');
  assert.equal(existsSync(spur), false, 'keine externe Projektverwaltung');
});

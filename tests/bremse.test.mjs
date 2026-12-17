// Neustart-Bremse (Lösung WorldWideWebEngine a55629f, Test von dort übernommen, ohne die tägliche Prüfung, die es hier nicht gibt). Belegt:
//  · die Bremse selbst (werkzeuge/bremse.mjs): erste Starts frei, dann wachsende Pause bis zur Grenze, gleitendes Fenster
//  · der Wächter (server.mjs): ein Agenten-Dienst, der startet, lauscht und gleich wieder stirbt, wird gebremst (in einer Projektkopie mit absichtlich
//    sterbendem Dienst), und der Web-Server kommt nach einem Absturz wieder, mit wachsender Pause
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bremse } from '../werkzeuge/bremse.mjs';
import { freierPort } from './freier-port.mjs';
import { projektKopie } from './projekt-kopie.mjs';

const wurzel = join(import.meta.dirname, '..'), T = mkdtempSync(join(tmpdir(), 'bremse-')), offen = [];
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
test.after(async () => { for (const s of offen) { if (s.exitCode === null) { s.kill(); await new Promise((ok) => { s.once('exit', ok); setTimeout(ok, 5000); }); } } await warte(500); rmSync(T, { recursive: true, force: true }); });

test('Bremse: die ersten Starts gehen sofort, dann wächst die Pause bis zur Grenze, das Fenster gleitet', () => {
  const b = bremse({ fenster: 600e3, frei: 3, basis: 1000, max: 60e3 });
  assert.deepEqual([0, 1, 2].map((i) => b.start(i)), [0, 0, 0], 'drei freie Starts');
  assert.deepEqual([3, 4, 5, 6, 7, 8, 9, 10].map((i) => b.start(i)), [1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000], 'Pause verdoppelt sich, Grenze 60 s');
  assert.equal(b.zahl(11), 11);
  // 11 s Abstand zwischen den Abstürzen (früher setzte das den Zähler zurück): im Fenster bleibt die Pause hoch
  const c = bremse({ frei: 3, basis: 1000, max: 60e3 }), pausen = [0, 1, 2, 3, 4, 5].map((i) => c.start(i * 11e3));
  assert.deepEqual(pausen, [0, 0, 0, 1000, 2000, 4000]);
  // nach dem Fenster ist wieder alles frei
  assert.equal(c.start(5 * 11e3 + 601e3), 0); assert.equal(c.zahl(5 * 11e3 + 601e3), 1);
  b.zuruecksetzen(); assert.equal(b.zahl(), 0);
});

test('Wächter: ein Agenten-Dienst, der gleich wieder stirbt, wird gebremst (ohne Bremse 25 Starts in 9 s, gemessen in einer anderen Engine)', { timeout: 120000 }, async (tt) => {
  const t = join(T, 'dienst'), p = join(t, 'projekt'), log = join(t, 'starts.log');
  projektKopie(wurzel, p);   // alle Dateien, die Git kennt (F-115, F-119)
  const cfg = JSON.parse(readFileSync(join(p, 'engine.json'), 'utf8')); cfg.bereiche = []; writeFileSync(join(p, 'engine.json'), JSON.stringify(cfg));
  // Der Dienst meldet jeden Start und endet 300 ms nach dem Lauschen
  appendFileSync(join(p, 'werkzeuge', 'agent-dienst.mjs'), `\nimport { appendFileSync as __anh } from 'node:fs';\nif (!process.argv.includes('--probe')) { __anh(process.env.STARTS_LOG, Date.now() + '\\n'); setTimeout(() => process.exit(1), 300); }\n`);
  const port = await freierPort();
  const srv = spawn(process.execPath, [join(p, 'server.mjs')], { cwd: p, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PORT: String(port), STARTS_LOG: log, ENGINE_AGENT_ORDNER: join(t, 'agent'), ENGINE_STAND_ORDNER: join(t, 'w'),
    ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'korb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'),
    ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(t, 'nb'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'),
    ENGINE_NICHT_OEFFNEN: '1', CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs') } });
  offen.push(srv); let meldungen = ''; srv.stderr.on('data', (d) => { meldungen = (meldungen + d).slice(-4000); });
  const zaehle = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).length : 0);
  // Die Bremse meldet sich beim vierten Start, vor der ersten Pause. Auf einem überlasteten Rechner (mehrere Prüfungen gleichzeitig, Rechnerlast über 100)
  // dauert jeder Start Sekunden: Darum wird nicht nach einer festen Zeit geurteilt (zuerst 9 s, einmal rot), sondern auf die Meldung gewartet, höchstens 60 s.
  for (const bis = Date.now() + 60000; !/Neustart-Bremse: \d+ Starts des Agenten-Dienstes/.test(meldungen) && Date.now() < bis;) await warte(100);
  assert.match(meldungen, /Neustart-Bremse: \d+ Starts des Agenten-Dienstes/, 'die Bremse sagt es im Protokoll');
  const vorher = zaehle(); assert.ok(vorher >= 3, `der Dienst startet (${vorher} Starts bis zur Meldung)`);
  // Danach wächst die Pause (1 s, 2 s, 4 s): in 3,5 s höchstens zwei weitere Starts. Ohne Bremse kommt alle ~0,4 s einer (25 Starts in 9 s, gemessen in der
  // WorldWideWebEngine; in dieser Vorlage 26 vor der Bremse).
  await warte(3500);
  const danach = zaehle() - vorher;
  tt.diagnostic(`Starts des Dienstes: ${vorher} bis zur Meldung der Bremse, danach ${danach} in 3,5 s`);
  assert.ok(danach <= 3, `gebremst: höchstens 3 weitere Starts in 3,5 s, gezählt ${danach}`);
  // Der Web-Server läuft weiter und antwortet
  assert.equal((await fetch(`http://localhost:${port}/api/engine`)).status, 200);
});

test('Wächter: der Web-Server kommt nach einem Absturz wieder, die Pausen wachsen nach drei schnellen Neustarts', { timeout: 90000 }, async () => {
  const t = join(T, 'web'), port = await freierPort(), basis = `http://localhost:${port}`;
  const srv = spawn(process.execPath, [join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, PORT: String(port), ENGINE_AGENT_ORDNER: join(t, 'agent'), ENGINE_STAND_ORDNER: join(t, 'w'),
    ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'korb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'),
    ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(t, 'nb'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'),
    ENGINE_NICHT_OEFFNEN: '1', CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs') } });
  offen.push(srv); let meldungen = ''; srv.stderr.on('data', (d) => { meldungen = (meldungen + d).slice(-8000); });
  const pid = async () => { try { return (await (await fetch(`${basis}/api/app/neustart`, { signal: AbortSignal.timeout(1500) })).json()).web?.pid ?? null; } catch { return null; } };
  const bisPid = async (nicht, ms) => { const a = Date.now(); while (Date.now() - a < ms) { const p = await pid(); if (p && p !== nicht) return { p, ms: Date.now() - a }; await warte(50); } return null; };
  const erster = await bisPid(null, 15000); assert.ok(erster, 'Web-Server läuft');
  let aktuell = erster.p; const dauer = [];
  for (let i = 0; i < 5; i++) {
    process.kill(aktuell, 'SIGKILL');
    const n = await bisPid(aktuell, 30000); assert.ok(n, `Neustart ${i + 1}: der Web-Server kommt wieder`);
    dauer.push(n.ms); aktuell = n.p;
  }
  // Neustart 1–3 sind frei (300 ms Grundpause), der vierte wartet 1 s, der fünfte 2 s: Die Gesamtzeit hat mindestens diese Pause. Verglichen wird nur
  // gegen diese Untergrenze, nicht die Neustarts untereinander: Die Startzeit des Web-Servers schwankt unter Last um mehr als die Pausen (gemessen bei
  // Rechnerlast 30: 1.561 bis 2.287 ms für einen freien Neustart, ein Vergleich „frei schneller als der fünfte“ war einmal rot). Die Pause selbst
  // sagt der Wächter im Protokoll, ab 2 s (bei genau 1 s schweigt er).
  assert.ok(dauer[3] >= 1000 && dauer[4] >= 2000, `Pausen wachsen: ${dauer.join(', ')} ms`);
  assert.match(meldungen, /Neustart-Bremse: 5 Starts des Web-Servers in 10 Minuten, der nächste in 2 s/, 'die Bremse sagt es im Protokoll');
});

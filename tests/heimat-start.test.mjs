// Geerbte Umgebung einer anderen Engine am echten Wächter und an den Befehlen, die ein Agent aus dem Chat einer anderen Engine
// hier aufrufen kann. Alles an einer Kopie des Projekts im Temp-Ordner mit eigenem Port; die „fremde Engine“ ist erfunden (Ordner mit engine.json im
// Temp-Ordner, Port vom System). Kein echter Port, keine echten Daten: Datenorte aus probeUmgebung() wie in der Pflichtprüfung.
// Bewusst ohne werkzeuge/heimat.mjs: Dieselbe Datei läuft gegen den Stand vor F-182 und ist dort rot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer, request } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { projektKopie } from './projekt-kopie.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';
import { probeUmgebung } from '../werkzeuge/check-erweiterungen.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 10000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(50); } return false; }
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const T = mkdtempSync(join(tmpdir(), 'heimat-start-'));
const P = join(T, 'engine'), F = join(T, 'fremd'), FD = join(T, 'fremd-daten'), RIEGEL = join(F, 'werkzeuge', 'riegel');
const aufraeumen = [];
test.after(async () => { for (const f of aufraeumen.reverse()) await f(); await ordnerWeg(T); });

// Kopie dieser Engine mit eigenem Port; erfundene fremde Engine mit eigenem Port und Riegel-Ordner
projektKopie(wurzel, P);
const PORT_EIGEN = await freierPort(), PORT_FREMD = await freierPort();
const ej = JSON.parse(readFileSync(join(P, 'engine.json'), 'utf8')); ej.port = PORT_EIGEN; writeFileSync(join(P, 'engine.json'), JSON.stringify(ej, null, 2));
mkdirSync(RIEGEL, { recursive: true }); mkdirSync(FD); writeFileSync(join(F, 'engine.json'), JSON.stringify({ name: 'Fremde Engine', port: PORT_FREMD }));
const vorher = () => readdirSync(F).sort();
const FREMD_INHALT = vorher();

// Umgebung dieses Testlaufs ohne Werte einer Engine (falls er selbst aus einem Engine-Chat läuft), dazu, was ein Agent der fremden Engine mitbringt
const sauber = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ENGINE_|PORT$|AUFNAHMEN_ORDNER$)/.test(k)));
const ausFremdemChat = (mehr = {}) => ({ ...sauber(), ENGINE_HEIMAT: realpathSync(F), ENGINE_HEIMAT_DATEN: FD, ENGINE_HEIMAT_PORT: String(PORT_FREMD),
  ENGINE_AGENT_ORDNER: join(F, 'ausgabe', 'agent'), ENGINE_DIENST_ADRESSE: join(F, 'ausgabe', 'agent', 'dienst.sock'), ENGINE_DIENST_CODE: 'fremd',
  ENGINE_AKTION_SCHLUESSEL: 'fremd', ENGINE_GESPRAECH: 'fremdes-gespraech', ENGINE_RIEGEL: RIEGEL, PORT: String(PORT_FREMD), ...mehr });
function befehl(args, env) {
  return new Promise((ok) => {
    const k = spawn(process.execPath, args, { cwd: P, env, stdio: ['ignore', 'pipe', 'pipe'] }); let aus = '', fehler = '';
    k.stdout.on('data', (d) => { aus += d; }); k.stderr.on('data', (d) => { fehler += d; });
    k.on('close', (code) => ok({ code, aus, fehler }));
  });
}
// Ersatz einer laufenden Engine: beantwortet GET /api/app/neustart (wie werkzeuge/neustart.mjs und stopp.mjs fragen) und zählt die Anfragen
async function ersatzEngine(port, pid) {
  const s = createServer((q, a) => { s.anfragen++; a.setHeader('Content-Type', 'application/json'); a.end(JSON.stringify({ waechter: { pid, aktuell: true }, web: { pid: 1, port }, dienst: {} })); });
  s.anfragen = 0; await new Promise((ok) => s.listen(port, '127.0.0.1', ok));
  return s;
}
const zu = (...server) => Promise.all(server.map((s) => new Promise((ok) => { s.closeAllConnections(); s.close(() => ok()); })));
const opfer = () => { const k = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); aufraeumen.push(() => { if (lebt(k.pid)) k.kill('SIGKILL'); }); return k; };

test('neustart.mjs aus dem Chat einer anderen Engine: fragt die eigene Engine, nicht die auf dem geerbten PORT', async () => {
  const fremd = await ersatzEngine(PORT_FREMD, 1), eigen = await ersatzEngine(PORT_EIGEN, 1);
  try {
    const r = await befehl([join(P, 'werkzeuge', 'neustart.mjs'), '--stand', '--json'], ausFremdemChat());
    assert.equal(fremd.anfragen, 0, 'die fremde Engine bekam keine Anfrage');
    assert.equal(eigen.anfragen, 1, `die eigene Engine wurde gefragt (${r.aus.trim()} ${r.fehler.trim()})`);
  } finally { await zu(fremd, eigen); }
});

test('stopp.mjs aus dem Chat einer anderen Engine: beendet die eigene Engine, nie die fremde', async () => {
  const w1 = opfer(), w2 = opfer();
  const fremd = await ersatzEngine(PORT_FREMD, w1.pid), eigen = await ersatzEngine(PORT_EIGEN, w2.pid);
  try {
    await befehl([join(P, 'werkzeuge', 'stopp.mjs')], ausFremdemChat());
    assert.ok(lebt(w1.pid), 'der Wächter der fremden Engine lebt noch');
    assert.ok(await bis(() => !lebt(w2.pid), 5000), 'der Wächter der eigenen Engine ist beendet');
  } finally { await zu(fremd, eigen); }
});

// Daten der fremden Engine (ENGINE_DATEN und AUFNAHMEN_ORDNER wie aus ihrem Chat geerbt), darin eine erfundene 3D-Arbeit
const stufe = join(FD, 'ausgabe', 'aufnahmen', 'probe', 'film', 'stufen', 'skizze'); mkdirSync(stufe, { recursive: true });
writeFileSync(join(stufe, 'stufe.json'), JSON.stringify({ zustand: 'fertig', start: 0, ende: 1000, bilder: { fertig: 1, gesamt: 1 } }));
const mitDaten = () => ausFremdemChat({ ENGINE_DATEN: FD, AUFNAHMEN_ORDNER: join(FD, 'ausgabe', 'aufnahmen') });

test('stand.mjs aus dem Chat einer anderen Engine: Werkstatt-Stand im eigenen Ordner, nicht in deren Datenordner', async () => {
  const r = await befehl([join(P, 'werkzeuge', 'stand.mjs'), 'heimat-probe', 'Schritt 1'], mitDaten());
  assert.equal(r.code, 0, r.fehler);
  assert.ok(!existsSync(join(FD, 'ausgabe', 'werkstatt')), 'nichts im Datenordner der fremden Engine');
  assert.ok(existsSync(join(P, 'ausgabe', 'werkstatt', 'heimat-probe', 'stand.json')), 'Werkstatt-Stand im eigenen Ordner');
});

test('frage.mjs aus dem Chat einer anderen Engine: Wahlkarte im eigenen Ordner, nicht in deren Datenordner', async () => {
  const r = await befehl([join(P, 'werkzeuge', 'frage.mjs'), 'neu', 'Probe', '--frage', 'Passt das?', '--janein'], mitDaten());
  assert.equal(r.code, 0, r.fehler);
  assert.ok(!existsSync(join(FD, 'ausgabe', 'fragen')), 'nichts im Datenordner der fremden Engine');
  assert.equal(readdirSync(join(P, 'ausgabe', 'fragen')).filter((x) => x.endsWith('.json')).length, 1, 'Wahlkarte im eigenen Ordner');
});

// Ohne die Dateien des 3D-Render (LIESMICH, „Baustein 3D-Render“ → ganz entfernen) gibt es 3d.mjs nicht
test('3d.mjs aus dem Chat einer anderen Engine: liest die eigenen 3D-Arbeiten, nicht den geerbten AUFNAHMEN_ORDNER', { skip: !existsSync(join(wurzel, '3d', 'werkzeuge', '3d.mjs')) && 'ohne Dateien des 3D-Render' }, async () => {
  const r = await befehl([join(P, '3d', 'werkzeuge', '3d.mjs'), 'stufe', 'stand', 'probe'], mitDaten());
  assert.match(r.aus, /noch keine Stufe/, `3D-Render liest den eigenen Ordner: ${r.aus.trim()} ${r.fehler.trim()}`);
});

test('Wächter mit der Umgebung aus dem Chat einer anderen Engine: eigener Agenten-Ordner, eigener Port, im fremden Ordner entsteht nichts', { timeout: 60000 }, async () => {
  const probe = join(T, 'probe'), protokoll = join(T, 'claude.jsonl');
  // Datenorte bewusst gesetzt wie in der Pflichtprüfung (alle im Temp-Ordner); geerbt: Kennzeichen, Agenten-Ordner, Dienst, Port und Riegel der fremden Engine
  const env = { ...ausFremdemChat(), ...probeUmgebung(probe, PORT_FREMD, P), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: protokoll, AGENT_MODEL: '',
    ENGINE_AGENT_ORDNER: join(F, 'ausgabe', 'agent'), ENGINE_WEB_NEU: '1', PATH: `${RIEGEL}${delimiter}${process.env.PATH}` };
  const k = mitHuelle([join(P, 'server.mjs')], { cwd: P, stdio: ['pipe', 'ignore', 'pipe'], env }); let fehler = ''; k.stderr.on('data', (d) => { fehler += d; });
  aufraeumen.push(() => serverBeenden(k));
  const antwortet = (port) => new Promise((ok) => { const r = request(`http://127.0.0.1:${port}/api/engine`, { agent: false, timeout: 2000 }, (a) => { a.resume(); a.on('end', () => ok(a.statusCode === 200)); }); r.on('timeout', () => r.destroy()); r.on('error', () => ok(false)); r.end(); });
  assert.ok(await bis(async () => (await antwortet(PORT_EIGEN)) || (await antwortet(PORT_FREMD)), 20000), `Wächter läuft (${fehler.trim()})`);
  assert.equal(await antwortet(PORT_FREMD), false, 'nicht auf dem Port der fremden Engine');
  assert.ok(await antwortet(PORT_EIGEN), 'auf dem eigenen Port (engine.json)');
  const eigenerOrdner = join(probe, 'daten', 'ausgabe', 'agent');
  assert.ok(await bis(() => existsSync(join(eigenerOrdner, 'dienst.log'))), 'der Agenten-Dienst läuft im eigenen Ordner (unter dem bewusst gesetzten ENGINE_DATEN)');
  // ein Chat: der Agent bekommt das Kennzeichen dieser Engine und keinen fremden Riegel im PATH
  const basis = `http://127.0.0.1:${PORT_EIGEN}`;
  const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'alles' });
  await post(`/api/app/agent/${id}/senden`, { text: 'Hallo DAUER 0' });
  assert.ok(await bis(() => existsSync(protokoll) && readFileSync(protokoll, 'utf8').includes('"args"')), 'Claude gestartet');
  const start = JSON.parse(readFileSync(protokoll, 'utf8').split('\n').find((z) => z.includes('"args"')));
  assert.equal(start.heimat, realpathSync(P), 'Kennzeichen dieser Engine für den Agenten');
  assert.ok(!start.pfad.split(delimiter).includes(RIEGEL), 'kein Riegel der fremden Engine im PATH');
  assert.deepEqual(vorher(), FREMD_INHALT, 'im Ordner der fremden Engine entsteht nichts');
  assert.match(fehler, /ENGINE_AGENT_ORDNER.*verworfen/, 'der Wächter meldet, was er verworfen hat');
  assert.ok(!fehler.includes(F) && !fehler.includes(realpathSync(F)), 'nur Namen, keine Werte');
});

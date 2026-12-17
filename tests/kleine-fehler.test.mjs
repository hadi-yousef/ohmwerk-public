//  - neustart.mjs: 0 neu gestartet, 3 abgelehnt (es arbeitet noch etwas), 1 Fehler, dazu --json
//  - aufbau.mjs: Liste und Eintragen enden mit 0, ohne „✗ ende(0)“ (F-113)
//  - sym() verbirgt Symbole vor Vorleseprogrammen (F-120)
// Die Engine wird dafür nicht gestartet: ein kleiner Ersatz-Server antwortet auf /api/app/neustart wie der echte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freierPort } from './freier-port.mjs';

const wurzel = join(import.meta.dirname, '..');
const lauf = (datei, args, env = {}) => new Promise((ok) => {
  const k = spawn(process.execPath, [join(wurzel, 'werkzeuge', datei), ...args], { cwd: wurzel, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let aus = ''; k.stdout.on('data', (d) => { aus += d; }); k.stderr.on('data', (d) => { aus += d; });
  k.on('close', (code) => ok({ code, aus }));
});

// Ersatz für den Web-Server: antwortet auf POST /api/app/neustart mit dem gegebenen Status und Körper
async function ersatz(status, koerper) {
  const s = createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' }); res.end(JSON.stringify(koerper)); }); });
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  return { port: s.address().port, zu: () => new Promise((ok) => s.close(ok)) };
}

test('neustart.mjs: Rückgabe 0 bei Erfolg, 3 bei „es arbeitet noch etwas“, 1 bei Fehler (F-108)', async () => {
  const faelle = [
    [200, { ok: true, web: { ms: 12, pid: 2, vorher: 1 }, dienst: { stand: 'aktuell' }, waechter: {} }, 0, 'neu'],
    // Erfolgsmeldung mit „arbeitet“ im Text (Dienst wartet auf einen Chat): trotzdem 0, der Web-Server ist neu
    [200, { ok: true, web: { ms: 12, pid: 2, vorher: 1 }, dienst: { stand: 'wartet', wartetAuf: [{ titel: 'x', status: 'arbeitet' }] }, waechter: {} }, 0, 'neu'],
    [409, { fehler: 'Im Web-Server läuft noch: 3D-Render. Neu starten, wenn es fertig ist, oder mit „trotzdem“.', laeuft: ['3D-Render'] }, 3, 'besetzt'],
    [200, { ok: false, web: { fehler: 'kaputt. Der alte Web-Server läuft weiter.' }, dienst: { stand: 'aktuell' }, waechter: {} }, 1, 'fehler'],
  ];
  for (const [status, koerper, code, ergebnis] of faelle) {
    const e = await ersatz(status, koerper);
    try {
      const t = await lauf('neustart.mjs', ['--port', String(e.port)]);
      assert.equal(t.code, code, `Text-Modus, HTTP ${status}: ${t.aus}`);
      const j = await lauf('neustart.mjs', ['--port', String(e.port), '--json']);
      assert.equal(j.code, code, `JSON-Modus, HTTP ${status}: ${j.aus}`);
      assert.equal(JSON.parse(j.aus.trim().split('\n').pop()).ergebnis, ergebnis);
    } finally { await e.zu(); }
  }
  // keine Engine auf dem Port: Fehler (1)
  const leer = await freierPort();
  const t = await lauf('neustart.mjs', ['--port', String(leer), '--json']);
  assert.equal(t.code, 1, t.aus);
  assert.equal(JSON.parse(t.aus.trim()).ergebnis, 'fehler');
});

test('aufbau.mjs: Liste endet mit 0 und ohne „✗ ende(0)“ (F-113)', async () => {
  const t = mkdtempSync(join(tmpdir(), 'aufbau-code-'));
  try {
    const r = await lauf('aufbau.mjs', [], { ENGINE_AUFBAU_ORDNER: t });
    assert.equal(r.code, 0, r.aus);
    assert.doesNotMatch(r.aus, /✗ ende\(/);
  } finally { rmSync(t, { recursive: true, force: true }); }
});

test('Symbole: sym() setzt aria-hidden="true", auch mit Klasse und gefüllt (F-120)', async () => {
  const { sym } = await import('../public/symbole.js');
  for (const s of [sym('box'), sym('box', 'ok'), sym('box', 'voll')]) assert.match(s, /^<svg [^>]*aria-hidden="true"/);
});

test('Projektkopie der Server-Tests: alle Dateien, die Git kennt, nichts Ignoriertes, keine Testdateien (F-115, F-119)', async () => {
  const { projektKopie } = await import('./projekt-kopie.mjs');
  const { mkdirSync, writeFileSync, existsSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const t = mkdtempSync(join(tmpdir(), 'kopie-')), q = join(t, 'q'), z = join(t, 'z');
  try {
    for (const [f, inhalt] of [['server.mjs', '//'], ['web/werkzeuge/stile.mjs', '//'], ['werkzeuge/a.mjs', '//'], ['werkzeuge/.venv/gross.bin', 'x'], ['tests/a.test.mjs', '//'], ['tests/hilfe.mjs', '//'], ['.gitignore', '.venv/\n']]) {
      mkdirSync(join(q, f, '..'), { recursive: true }); writeFileSync(join(q, f), inhalt);
    }
    spawnSync('git', ['init', '-q'], { cwd: q });
    projektKopie(q, z);
    assert.ok(existsSync(join(z, 'web', 'werkzeuge', 'stile.mjs')), 'Datei aus einem weiteren Ordner (F-115)');
    assert.ok(existsSync(join(z, 'werkzeuge', 'a.mjs')) && existsSync(join(z, 'server.mjs')) && existsSync(join(z, 'tests', 'hilfe.mjs')));
    assert.ok(!existsSync(join(z, 'werkzeuge', '.venv')), 'was .gitignore ausschließt, bleibt weg (F-119)');
    assert.ok(!existsSync(join(z, 'tests', 'a.test.mjs')), 'keine Testdateien');
  } finally { rmSync(t, { recursive: true, force: true }); }
});

test('Demo lenkt Wahlkarten, Daten, Lernen, Notizbücher, Agenten und Einstellungen in ihren Temp-Ordner (F-105)', () => {
  const demo = readFileSync(join(wurzel, 'werkzeuge', 'demo.mjs'), 'utf8');
  for (const n of ['ENGINE_FRAGEN_ORDNER', 'ENGINE_DATEN', 'ENGINE_PAPIERKORB', 'ENGINE_LERNEN_ORDNER', 'ENGINE_NOTIZBUECHER_ORDNER', 'ENGINE_AGENT_ORDNER', 'ENGINE_AGENTEN_WURZELN', 'ENGINE_EINSTELLUNGEN', 'ENGINE_LAGER_ORDNER', 'ENGINE_ASSETS_ORDNER', 'ENGINE_STAND_ORDNER'])
    assert.match(demo, new RegExp(`${n}(: | = )join\\(tmp`), `${n} zeigt auf den Temp-Ordner der Demo`);
});

test('Agent-Chat: Gesprächsdatei wird über ersetzen() aus plattform.mjs ersetzt, nicht mit renameSync (Windows: EPERM, F-112)', () => {
  // Unter Windows verweigert renameSync auf eine gerade gelesene Datei zeitweise EPERM; ersetzen() versucht es dort mehrmals (Lösung Bürohengst 714a987).
  // Am Mac nicht nachstellbar, darum am Text: der Ort, an dem speichern() die neue Datei an ihren Platz legt.
  const a = readFileSync(join(wurzel, 'werkzeuge', 'agent.mjs'), 'utf8');
  assert.match(a, /ersetzen\(tmp, datei\(id\)/);
  assert.doesNotMatch(a, /renameSync\(tmp, datei\(id\)/);
});

test('Befehle laufen auch über einen verlinkten Ordner (frage.mjs, stand.mjs: vorher still nichts und Rückgabe 0)', async () => {
  const { symlinkSync, existsSync, readdirSync } = await import('node:fs');
  const t = mkdtempSync(join(tmpdir(), 'link-')), link = join(t, 'engine'), fr = join(t, 'fragen'), st = join(t, 'stand');
  try {
    symlinkSync(wurzel, link, process.platform === 'win32' ? 'junction' : 'dir');   // derselbe Ordner unter anderem Pfad
    const a = await new Promise((ok) => { const k = spawn(process.execPath, [join(link, 'werkzeuge', 'frage.mjs'), 'neu', 'Probe', '--frage', 'Geht es?', '--janein'], { cwd: link, env: { ...process.env, ENGINE_FRAGEN_ORDNER: fr }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; k.stdout.on('data', (d) => { o += d; }); k.stderr.on('data', (d) => { o += d; }); k.on('close', (code) => ok({ code, o })); });
    assert.equal(a.code, 0, a.o); assert.match(a.o, /steht auf den Wahlkarten/); assert.equal(readdirSync(fr).filter((x) => x.endsWith('.json')).length, 1);
    const b = await new Promise((ok) => { const k = spawn(process.execPath, [join(link, 'werkzeuge', 'stand.mjs'), 'probe', 'läuft'], { cwd: link, env: { ...process.env, ENGINE_STAND_ORDNER: st }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; k.stdout.on('data', (d) => { o += d; }); k.stderr.on('data', (d) => { o += d; }); k.on('close', (code) => ok({ code, o })); });
    assert.equal(b.code, 0, b.o); assert.ok(existsSync(join(st, 'probe', 'stand.json')), 'stand.mjs hat geschrieben');
  } finally { rmSync(t, { recursive: true, force: true }); }
});

test('Mac-Hülle: Bildvorschau wartet nach der festen Zeit auf Schriften und sichtbare Bilder (F-125)', () => {
  // Am Gerät nur mit gebauter App nachstellbar (sieben Apps mit --vorschau zugleich); hier am Text von bild(_:) in main.swift
  const m = readFileSync(join(wurzel, 'app', 'Sources', 'Engine', 'main.swift'), 'utf8'), bild = m.slice(m.indexOf('func bild('), m.indexOf('takeSnapshot', m.indexOf('func bild(')));
  assert.match(bild, /document\.fonts\.status/); assert.match(bild, /document\.images/);
});

test('Chrome in Tests mit --use-mock-keychain: mit leerem Benutzerordner hing es am Schlüsselbund (Fließband „Ohne dich“)', () => {
  // Gemessen 18.11.2026: HOME auf einen leeren Ordner, agent-chips ohne den Schalter nach 90 s abgebrochen (vorher hing der Lauf ganz), mit ihm 4,6 s grün
  for (const f of ['agent-auswahl', 'agent-chips', 'agent-leer', 'notizen-oberflaeche']) {
    const t = readFileSync(join(wurzel, 'tests', `${f}.test.mjs`), 'utf8');
    assert.match(t, /'--headless=new', '--use-mock-keychain', '--password-store=basic'/, `${f}: Chrome ohne Schlüsselbund`);
  }
});

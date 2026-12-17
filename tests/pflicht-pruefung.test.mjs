// Pflichtprüfung (werkzeuge/check.mjs) kann scheitern. Frühere Mängel:
//  - Die Probe „Dateiserver bleibt in ausgabe/“ fragte zwei Ebenen über ausgabe/ nach einer Datei, die es dort nicht gibt: 404 käme auch ohne Schutz.
//  - Der Schritt „Tests“ wertete nur den Exit-Code. Erbte check.mjs NODE_TEST_CONTEXT (Aufruf aus einem Test), übersprang Node alle Dateien und endete
//    mit 0 („Tests: ? bestanden“); übersprungene Tests (ohne Chrome, ohne Python) standen nirgends.
// Hier läuft check.mjs in kleinen Kopien der Vorlage (in einem nachgebauten Baukasten, damit sie als Referenz-Engine gelten) mit eigenen Tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projektKopie } from './projekt-kopie.mjs';
import { testAuswerten, testUmgebung } from '../werkzeuge/check-tests.mjs';

const VORLAGE = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'pflicht-'));
test.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

test('Auswertung: bestanden, übersprungen mit Namen, rot ohne bestandenen Test, rot bei Übersprungenen nur mit Schalter', () => {
  const spec = (pass, skipped, zeilen = '') => `${zeilen}ℹ tests ${pass + skipped}\nℹ suites 0\nℹ pass ${pass}\nℹ fail 0\nℹ cancelled 0\nℹ skipped ${skipped}\nℹ todo 0\n`;
  assert.deepEqual({ ...testAuswerten(spec(12, 0)) }, { rot: false, text: 'Tests: 12 bestanden', bestanden: 12, uebersprungen: 0, namen: [], hinweise: [] });
  const mit = testAuswerten(spec(5, 2, '✔ a (1ms)\n﹣ braucht Chrome (0.1ms) # Chrome fehlt\n▶ Gruppe\n  ﹣ braucht Python (0.05ms) # SKIP\n'));
  assert.equal(mit.rot, false); assert.equal(mit.text, 'Tests: 5 bestanden, 2 übersprungen: braucht Chrome; braucht Python');
  const streng = testAuswerten(spec(5, 2, '﹣ x (0.1ms)\n'), { uebersprungenRot: true }); assert.equal(streng.rot, true); assert.match(streng.text, /5 bestanden, 2 übersprungen: x .*pflicht\.uebersprungenRot/);
  assert.equal(testAuswerten(spec(5, 0), { uebersprungenRot: true }).rot, false, 'nichts übersprungen: auch mit Schalter grün');
  assert.equal(testAuswerten(spec(0, 3, '﹣ nur das (0.1ms)\n')).rot, true, 'kein Test bestanden'); assert.match(testAuswerten(spec(0, 3)).text, /kein Test bestanden, 3 übersprungen/);
  const keine = testAuswerten(''); assert.equal(keine.rot, true); assert.match(keine.text, /keine Zahl bestandener Tests/);
  assert.equal(testAuswerten('# tests 3\n# pass 3\n# skipped 0\n').text, 'Tests: 3 bestanden', 'auch die ältere Schreibweise mit #');
  // Hinweise aus Tests (F-167): Zeilen „Hinweis: …“ aus t.diagnostic() oder console.log, auch eingerückt; doppelte einmal, andere ℹ-Zeilen nicht
  const h = testAuswerten(spec(2, 0, '▶ Gruppe\n  ✔ x (1ms)\n  ℹ Hinweis: Regel zu breit\nℹ Hinweis: Regel zu breit\nHinweis: von console.log\nℹ mit 3D-Render: 3 Tests\n'));
  assert.equal(h.rot, false); assert.deepEqual(h.hinweise, ['Regel zu breit', 'von console.log']);
  assert.deepEqual(testAuswerten(spec(1, 0)).hinweise, [], 'ohne Hinweis eine leere Liste');
  const viele = testAuswerten(spec(1, 10, Array.from({ length: 10 }, (_, i) => `﹣ n${i} (0.1ms)\n`).join(''))); assert.match(viele.text, /n7; … \(2 weitere\)$/);
});

test('Umgebung des Kindprozesses hat kein NODE_TEST_CONTEXT, sonst bleibt sie gleich', () => {
  const e = testUmgebung({ NODE_TEST_CONTEXT: 'child-v8', PATH: '/bin', ANDERES: '1' });
  assert.deepEqual(e, { PATH: '/bin', ANDERES: '1' });
});

// ── check.mjs in Kopien ──
function kopie(name, { tests, engine, darunterAus = false, quelle = VORLAGE }) {
  const baukasten = join(tmp, name), d = join(baukasten, 'vorlage');   // SKILL.md und werkzeuge/eingang.mjs daneben: die Prüfung hält die Kopie für die Referenz-Engine
  mkdirSync(join(baukasten, 'werkzeuge'), { recursive: true }); writeFileSync(join(baukasten, 'SKILL.md'), '# Probe\n'); writeFileSync(join(baukasten, 'werkzeuge', 'eingang.mjs'), '');
  projektKopie(quelle, d, { ohne: /^app(\/|$)/ });
  for (const [datei, inhalt] of Object.entries(tests)) {
    const pfad = join(d, 'tests', datei); mkdirSync(dirname(pfad), { recursive: true }); writeFileSync(pfad, inhalt);
  }
  const config = join(d, 'engine.json');
  if (existsSync(config)) {
    const e = JSON.parse(readFileSync(config, 'utf8'));
    // Die Kopie hat eigene Testdateien. Datenorte der Engine braucht ihr Probeserver weiterhin.
    const probeUmgebung = { ...e.pflicht?.probeUmgebung, ...engine?.pflicht?.probeUmgebung };
    const pflicht = { ...engine?.pflicht, probeUmgebung };
    // eigene Namen der Engine ohne ENGINE_ (F-169): ohne sie lehnt der Probelauf der Kopie ihre Datenorte ab
    const probeNamen = [...new Set([...(e.pflicht?.probeNamen ?? []), ...(engine?.pflicht?.probeNamen ?? [])])];
    if (probeNamen.length) pflicht.probeNamen = probeNamen;
    writeFileSync(config, JSON.stringify({ ...e, ...engine, pflicht }, null, 2));
  }
  if (darunterAus) {   // der Schutz des Dateiservers (und jedes anderen Servers) fällt weg: so sähe der Fehler aus
    const p = join(d, 'werkzeuge', 'plattform.mjs'), t = readFileSync(p, 'utf8'), neu = t.replace(/export function darunter\(ordner, pfad\) \{[^\n]*\}\n/, 'export function darunter() { return true; }\n');
    assert.notEqual(neu, t, 'darunter() in plattform.mjs hat sich geändert: Ersetzung in diesem Test anpassen'); writeFileSync(p, neu);
  }
  return d;
}
const laufen = (d) => new Promise((ok) => {
  let aus = ''; const k = spawn(process.execPath, [join(d, 'werkzeuge', 'check.mjs')], { cwd: d, env: { ...process.env, NODE_TEST_CONTEXT: 'child-v8' }, stdio: ['ignore', 'pipe', 'pipe'] });   // wie beim Aufruf aus einem Test
  k.stdout.on('data', (x) => { aus += x; }); k.stderr.on('data', (x) => { aus += x; }); k.on('close', (code) => ok({ code, aus }));
});
const GUT = "import { test } from 'node:test';\ntest('läuft', () => {});\n", WEG = "import { test } from 'node:test';\ntest('braucht Chrome', { skip: 'Chrome fehlt' }, () => {});\n";

test('check.mjs: Tests laufen trotz geerbtem NODE_TEST_CONTEXT, Übersprungene stehen mit Namen da, Schalter macht sie rot, ohne bestandenen Test rot, Probe des Dateiservers schlägt an', async () => {
  const ohneRender = JSON.parse(readFileSync(join(VORLAGE, 'engine.json'), 'utf8')).bereiche.filter(b => b.id !== 'render');
  const [a, b, c, d] = await Promise.all([
    laufen(kopie('a', { engine: { bereiche: ohneRender }, tests: { 'gut.test.mjs': GUT, 'weg.test.mjs': WEG,
      'stufen-probe.test.mjs': "throw new Error('Ohne Render darf kein Stufentest laufen');\n" } })),
    laufen(kopie('b', { tests: { 'gut.test.mjs': GUT, 'weg.test.mjs': WEG }, engine: { pflicht: { uebersprungenRot: true } } })),
    laufen(kopie('c', { tests: { 'weg.test.mjs': WEG } })),
    laufen(kopie('d', { tests: { 'gut.test.mjs': GUT,
      'umgebung.test.mjs': "import { test } from 'node:test'; test('braucht Probe', { skip: 'Umgebung fehlt: probe-umgebung/python' }, () => {});"
    }, engine: { pflicht: { umgebungen: ['probe-umgebung'] } }, darunterAus: true })),
  ]);
  assert.equal(a.code, 0, a.aus.slice(-1500)); assert.match(a.aus, /✓ Tests: 1 bestanden, 1 übersprungen: braucht Chrome\n/); assert.match(a.aus, /✓ Dateiserver bleibt in ausgabe\//); assert.match(a.aus, /Alles grün/);
  assert.equal(b.code, 1, b.aus.slice(-1500)); assert.match(b.aus, /✗ Tests: 1 bestanden, 1 übersprungen: braucht Chrome .*pflicht\.uebersprungenRot/);
  assert.equal(c.code, 1, c.aus.slice(-1500)); assert.match(c.aus, /✗ Tests: kein Test bestanden, 1 übersprungen: braucht Chrome/);
  assert.equal(d.code, 1, d.aus.slice(-1500)); assert.match(d.aus, /✗ Dateiserver bleibt in ausgabe\/ \(HTTP 200\)/, 'ohne Schutz liefert der Server engine.json: die Probe muss das sehen');
  assert.match(d.aus, /Fehlende Umgebung: probe-umgebung\/python/);
  assert.ok(existsSync(join(tmp, 'd', 'vorlage', 'engine.json')));
});

test('F-161/F-163: Testkopie übernimmt Quelldateien und lässt Git-Zeiger und lokale Daten weg', () => {
  const quelle = join(tmp, 'zweig');
  const git = spawnSync('git', ['init', '-q', '--separate-git-dir', join(tmp, 'gitdaten'), quelle], { encoding: 'utf8' });
  assert.equal(git.status, 0, git.stderr);
  writeFileSync(join(quelle, '.gitignore'), 'private-daten/\n');
  for (const name of ['.venv', 'werkzeuge/.venv', 'ausgabe', 'private-daten']) {
    mkdirSync(join(quelle, name), { recursive: true }); writeFileSync(join(quelle, name, 'inhalt'), 'Probe');
  }
  writeFileSync(join(quelle, 'quelle.mjs'), '// Probe');
  const d = kopie('nur-quelle', { tests: {}, quelle });
  assert.deepEqual(readdirSync(d).sort(), ['.gitignore', 'quelle.mjs']);
});

test('F-157: Probeserver erhält eigene Temp-Pfade', async () => {
  const pflicht = { probeUmgebung: { ENGINE_PROBE: 'probe', ENGINE_PRUEF_WURZELN: { fach: 'skripte' } } };
  const d = kopie('erweiterung', { engine: { pflicht }, tests: {
    'gut.test.mjs': GUT
  } });
  const server = join(d, 'server.mjs');
  writeFileSync(server, `import { dirname as basis, join as pfad } from 'node:path';
    const tmpBasis = basis(process.env.ENGINE_DATEN);
    if (process.env.ENGINE_PROBE !== pfad(tmpBasis, 'probe') ||
        JSON.parse(process.env.ENGINE_PRUEF_WURZELN).fach !== pfad(tmpBasis, 'skripte')) throw Error('Probeumgebung falsch');
` + readFileSync(server, 'utf8'));
  const ergebnis = await laufen(d);
  assert.match(ergebnis.aus, /✓ Schnittstelle \/api\/engine/);
  assert.equal(ergebnis.code, 0, ergebnis.aus);
});

test('F-159: Ein fehlschlagender Zusatztest macht die Pflichtprüfung rot', async () => {
  const d = kopie('zusatztest', { engine: { pflicht: { testOrdner: ['tests/eigene'] } }, tests: {
    'gut.test.mjs': GUT, 'eigene/rot.test.mjs': "throw Error('Zusatztest ausgeführt')"
  } });
  const ergebnis = await laufen(d);
  assert.equal(ergebnis.code, 1);
  assert.match(ergebnis.aus, /Zusatztest ausgeführt/);
});

test('F-167: Hinweise aus Tests (auch aus pflicht.testOrdner) stehen im grünen Protokoll, ohne eigene Zeile in check.mjs', async () => {
  const d = kopie('hinweis', { engine: { pflicht: { testOrdner: ['tests/eigene'] } }, tests: {
    'gut.test.mjs': GUT, 'eigene/hinweis.test.mjs': "import { test } from 'node:test';\ntest('Regeln', (t) => { t.diagnostic('Hinweis: Codex-Regel „*“ ist zu breit'); });\n"
  } });
  const ergebnis = await laufen(d);
  assert.equal(ergebnis.code, 0, ergebnis.aus.slice(-1500));
  assert.match(ergebnis.aus, /✓ Tests: 2 bestanden\nℹ Hinweis aus den Tests: Codex-Regel „\*“ ist zu breit\n/);
});

test('Probekopien behalten die Datenorte ihrer Engine, auch bei eigenen Testvorgaben', () => {
  const quelle = join(tmp, 'eigene-engine');
  mkdirSync(quelle);
  const alt = { probeUmgebung: { ENGINE_EIGEN_ORDNER: 'eigen', EIGEN_ORDNER: 'e2' }, probeNamen: ['EIGEN_ORDNER'], testOrdner: ['tests/fach'], uebersprungenRot: true };
  writeFileSync(join(quelle, 'engine.json'), JSON.stringify({ pflicht: alt }));
  const pflicht = { probeUmgebung: { ENGINE_PROBE: 'probe' } };
  const d = kopie('eigene-probe', { quelle, engine: { pflicht }, tests: {} });
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'engine.json'), 'utf8')).pflicht, {
    probeUmgebung: { ENGINE_EIGEN_ORDNER: 'eigen', EIGEN_ORDNER: 'e2', ENGINE_PROBE: 'probe' }, probeNamen: ['EIGEN_ORDNER']
  });
});

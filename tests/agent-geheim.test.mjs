// engine.json → agent.geheim: eigene Geheim-Dateien einer Engine im Projekt. Die Regeln als Funktionen
// (dateiRegeln aus werkzeuge/agent-heikel.mjs) an einem erfundenen Projekt im Temp-Ordner; nichts wird gelesen oder ausgeführt. Der echte Ablauf je
// Stufe steht in tests/agent-eigene-regeln.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import * as H from '../werkzeuge/agent-heikel.mjs';   // geheimOrte fehlt vor dann scheitern die Tests unten an ihren Prüfungen, nicht am Import

const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'engine-geheim-')), p = join(tmp, 'projekt');
for (const d of ['ausgabe/anschluss', 'konten/alt', 'werkzeuge', 'docs', 'tresor-eigen/tief']) mkdirSync(join(p, d), { recursive: true });
for (const d of ['ausgabe/anschluss/verbindung.json', 'ausgabe/anschluss/notiz.txt', 'ausgabe/bericht.txt', 'konten/bank.json', 'konten/alt/depot.json', 'konten/liesmich.md', 'werkzeuge/x.mjs', 'docs/a.md', 'tresor-eigen/tief/x.txt', 'engine.json', 'README.md']) writeFileSync(join(p, d), 'erfunden\n');
test.after(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
// Geheim-Orte des Rechners (Tests unten): nie die echte Liste dieses Rechners, auch nicht für die Tests davor
const RECHNER = join(tmp, 'rechner'), LISTE_DATEI = join(RECHNER, 'geheim.json'), FEHLT = join(RECHNER, 'fehlt.json'); mkdirSync(RECHNER);
process.env.ENGINE_GEHEIM_DATEI = FEHLT;
const LISTE = ['ausgabe/anschluss/verbindung.json', './konten/*.json', 'tresor-eigen/'];
const { dateiRegeln, geheimerPfad, heikel, liestGeheimes, schreibtGeheimes } = H;
const mit = dateiRegeln(p, { geheim: LISTE }), ohne = dateiRegeln(p, {});
const GEHEIM = /agent\.geheim/;

test('F-162 die Datei selbst: Lesen und Schreiben fragen, mit jedem Werkzeug; ohne die Liste war sie frei (ohne Lösung rot)', () => {
  for (const [input, werkzeug] of [[{ file_path: 'ausgabe/anschluss/verbindung.json' }, 'Read'], [{ file_path: join(p, 'ausgabe/anschluss/verbindung.json') }, 'Read'], [{ file_path: 'AUSGABE/Anschluss/Verbindung.JSON' }, 'Read'],
    [{ file_path: 'docs/../ausgabe/anschluss/verbindung.json' }, 'Read'], [{ file_path: 'konten/bank.json' }, 'Read'], [{ file_path: 'tresor-eigen/tief/x.txt' }, 'Read'], [{ notebook_path: 'konten/bank.json' }, 'NotebookRead'],
    [{ pattern: 'x', path: 'ausgabe/anschluss/verbindung.json' }, 'Grep'], [{ pattern: '*', path: 'tresor-eigen' }, 'Glob']]) {
    assert.match(mit.lesen(input, werkzeug), GEHEIM, `${werkzeug} ${JSON.stringify(input)}`);
    assert.equal(ohne.lesen(input, werkzeug), '', `ohne Liste frei: ${werkzeug} ${JSON.stringify(input)}`);
  }
  assert.match(mit.schreiben('ausgabe/anschluss/verbindung.json'), GEHEIM); assert.match(mit.schreiben('konten/neu.json'), GEHEIM, 'auch eine neue Datei, die das Muster trifft');
  assert.match(mit.fremd({ path: 'konten/bank.json' }), GEHEIM, 'fremdes Werkzeug (MCP)');
  // Verweis auf die Geheim-Datei
  if (process.platform !== 'win32') { symlinkSync(join(p, 'konten', 'bank.json'), join(p, 'docs', 'harmlos.txt')); assert.match(mit.lesen({ file_path: 'docs/harmlos.txt' }, 'Read'), GEHEIM, 'Verweis'); assert.match(mit.bash('cat docs/harmlos.txt'), GEHEIM); }
});

test('F-162 Bash: die Datei als Wort jedes Programms, über Muster der Shell, Umleitung und Variablen', () => {
  for (const c of ['cat ausgabe/anschluss/verbindung.json', 'head -c 100 ./ausgabe/anschluss/verbindung.json', 'python3 -m json.tool konten/bank.json', 'jq . konten/bank.json', 'node werkzeuge/x.mjs --datei=konten/bank.json',
    'cat konten/*.json', 'wc -l ausgabe/*/*.json', 'sort < konten/bank.json', 'D=konten; cat $D/bank.json', 'cd konten && cat bank.json', 'cp konten/bank.json docs/kopie.txt', 'base64 tresor-eigen/tief/x.txt',
    'echo x > ausgabe/anschluss/verbindung.json', 'ls tresor-eigen']) {
    assert.match(mit.bash(c), GEHEIM, c); assert.ok(!GEHEIM.test(ohne.bash(c)), `ohne Liste kein solcher Grund: ${c}`);
  }
});

test('F-162 Suche im Inhalt: Ordner mit Geheim-Dateien fragt; das ganze Projekt nur, wenn Zeilen gezeigt würden und kein Filter sie ausschließt', () => {
  // Ordner der Datei und Ordner darüber (unter dem Projekt), auch für Muster in der Liste
  for (const [input, werkzeug] of [[{ pattern: 'x', path: 'ausgabe' }, 'Grep'], [{ pattern: 'x', path: 'ausgabe/anschluss' }, 'Grep'], [{ pattern: 'x', path: 'konten' }, 'Grep'], [{ pattern: 'x', path: 'konten/alt' }, 'Grep']])
    assert.match(mit.lesen(input, werkzeug), GEHEIM, JSON.stringify(input));
  for (const c of ['grep -rn x ausgabe', 'rg x ausgabe/anschluss', 'grep -rl x konten', 'ag x ausgabe', 'find ausgabe -name "*.json" -exec cat {} +', 'cd ausgabe && grep -rn x .', 'cd ausgabe && rg x'])
    assert.match(mit.bash(c), GEHEIM, c);
  // das ganze Projekt: Zeilen zeigen fragt, nur Dateinamen oder Zahl nicht, ein Filter ohne die Geheim-Datei nicht
  assert.match(mit.lesen({ pattern: 'x', output_mode: 'content' }, 'Grep'), GEHEIM); assert.match(mit.lesen({ pattern: 'x', path: '.', output_mode: 'content' }, 'Grep'), GEHEIM);
  assert.match(mit.lesen({ pattern: 'x', output_mode: 'content', glob: '*.json' }, 'Grep'), GEHEIM, 'Filter trifft die Geheim-Datei');
  assert.match(mit.bash('grep -rn x .'), GEHEIM); assert.match(mit.bash('rg x'), GEHEIM);
  for (const [input, werkzeug] of [[{ pattern: 'x' }, 'Grep'], [{ pattern: 'x', output_mode: 'files_with_matches' }, 'Grep'], [{ pattern: 'x', output_mode: 'count' }, 'Grep'], [{ pattern: '**/*.mjs' }, 'Glob'], [{ pattern: 'x', path: 'werkzeuge', output_mode: 'content' }, 'Grep'],
    [{ pattern: 'x', path: 'docs', output_mode: 'content' }, 'Grep'], [{ file_path: 'ausgabe/bericht.txt' }, 'Read'], [{ file_path: 'ausgabe/anschluss/notiz.txt' }, 'Read'], [{ file_path: 'konten/liesmich.md' }, 'Read'], [{ file_path: 'engine.json' }, 'Read']])
    assert.equal(mit.lesen(input, werkzeug), '', `frei: ${werkzeug} ${JSON.stringify(input)}`);
  for (const c of ['grep -rl x .', 'rg -c x', 'rg --files', 'grep -rn x werkzeuge docs', 'ls ausgabe', 'ls -la konten', 'find . -name "*.mjs"', 'cat ausgabe/bericht.txt', 'cat README.md', 'wc -l werkzeuge/*.mjs', 'git status', 'npm test'])
    assert.equal(mit.bash(c), '', `frei: ${c}`);
  // Gibt es die Geheim-Datei gerade nicht, fragt die Suche über das ganze Projekt nicht
  const leer = dateiRegeln(p, { geheim: ['ausgabe/fehlt/schluessel.json'] });
  assert.equal(leer.bash('grep -rn x .'), ''); assert.equal(leer.lesen({ pattern: 'x', output_mode: 'content' }, 'Grep'), ''); assert.match(leer.lesen({ file_path: 'ausgabe/fehlt/schluessel.json' }, 'Read'), GEHEIM);
});

test('F-162 die Liste ergänzt nur: feste Regeln bleiben, ein Text zählt als Liste, eine falsche Art fragt bei jedem Lesen im Projekt', () => {
  // feste Geheim-Namen und Lesen außerhalb bleiben, egal was die Liste nennt
  for (const r of [mit, dateiRegeln(p, { geheim: [] }), dateiRegeln(p, { geheim: ['!**', '**'] })]) {
    assert.ok(r.lesen({ file_path: '.env' }, 'Read'), '.env fragt weiter'); assert.ok(r.lesen({ file_path: '/etc/hosts' }, 'Read'), 'außerhalb fragt weiter'); assert.ok(r.schreiben('engine.json'), 'Rechte-Datei fragt weiter');
  }
  assert.match(dateiRegeln(p, { geheim: 'konten/bank.json' }).lesen({ file_path: 'konten/bank.json' }, 'Read'), GEHEIM, 'ein einzelner Text gilt');
  for (const falsch of [{ a: 1 }, 5, true]) assert.match(dateiRegeln(p, { geheim: falsch }).lesen({ file_path: 'README.md' }, 'Read'), GEHEIM, `falsche Art ${JSON.stringify(falsch)}: lieber fragen`);
  assert.equal(dateiRegeln(p, { geheim: [] }).lesen({ file_path: 'konten/bank.json' }, 'Read'), '', 'leere Liste: wie ohne');
});

// Geheim-Orte des Rechners: Der Kern (agent-selbst.mjs) kennt nur feste Orte. Weitere kommen aus ~/.config/engines/geheim.json (anderer
// Ort: ENGINE_GEHEIM_DATEI), nie aus engine.json, damit nichts Privates ins Produkt kommt. Ohne die Lösung galt ein Ort, den nur diese Liste nennt, nicht als
// geheim: Schreiben dorthin ging bei „Alles erlauben“ ohne Karte (am ganzen Weg von agent.mjs gemessen, Belege im Baukasten unter docs/messungen).
const ORT = '~/.config/beispiel-dienst/', imHeim = (r) => join(homedir(), r), ziel = imHeim('.config/beispiel-dienst/agenten.json');
// Beleg:
test('Geheim-Orte des Rechners: was die Liste nennt, fragt beim Lesen, Schreiben und in Befehlen; ohne Datei nur die festen Orte (ohne Lösung rot)', () => {
  writeFileSync(LISTE_DATEI, JSON.stringify([ORT]));
  process.env.ENGINE_GEHEIM_DATEI = LISTE_DATEI;
  try {
    const r = dateiRegeln(p, {});
    assert.equal(geheimerPfad(ziel), true);
    assert.equal(heikel('Write', { file_path: ziel, content: 'x' }), 'Zugangsdaten');
    assert.equal(heikel('Bash', { command: 'cat ~/.config/beispiel-dienst/agenten.json' }), 'Zugangsdaten');
    assert.equal(heikel('Bash', { command: 'printf x > ~/.config/beispiel-dienst/neu' }), 'Zugangsdaten');
    assert.equal(liestGeheimes('base64 $HOME/.config/beispiel-dienst/agenten.json'), true);
    assert.equal(schreibtGeheimes('echo x >> ~/.config/Beispiel-Dienst/neu'), true, 'groß und klein wie auf der Platte des Mac');
    assert.match(r.schreiben(ziel), /Zugangsdaten/); assert.match(r.lesen({ file_path: ziel }, 'Read'), /Zugangsdaten/);
    assert.match(r.bash('printf x > ~/.config/beispiel-dienst/neu', [p]), /Zugangsdaten/);
    // ohne Datei: nur die festen Orte, kein Absturz. Schreiben an den Ort fragt dann nicht mehr von selbst (bei „Alles erlauben“: ohne Karte)
    process.env.ENGINE_GEHEIM_DATEI = FEHLT;
    assert.equal(geheimerPfad(ziel), false); assert.equal(dateiRegeln(p, {}).schreiben(ziel), ''); assert.equal(heikel('Bash', { command: 'printf x > ~/.config/beispiel-dienst/neu' }), '');
    assert.equal(geheimerPfad(imHeim('.ssh/id_ed25519')), true, 'die festen Orte bleiben');
  } finally { process.env.ENGINE_GEHEIM_DATEI = FEHLT; }
});

// Beleg:
test('Die Liste der Geheim-Orte ist eine Rechte-Datei: Schreiben fragt, am üblichen und am eingestellten Ort, auch über Bash (ohne Lösung rot)', () => {
  process.env.ENGINE_GEHEIM_DATEI = LISTE_DATEI;
  try {
    const r = dateiRegeln(p, {}), RECHTE = /Rechte der Agenten/;
    for (const d of [LISTE_DATEI, imHeim('.config/engines/geheim.json')]) {
      assert.match(r.schreiben(d), RECHTE, d); assert.match(heikel('Write', { file_path: d, content: '[]' }), RECHTE, d);
      assert.match(r.bash(`echo '[]' > ${d}`, [p]), RECHTE, d); assert.ok(heikel('Bash', { command: `echo '[]' > ${d}` }), d);
    }
    assert.match(r.bash("printf '[]' > ~/.config/engines/geheim.json", [p]), RECHTE);
    assert.match(r.bash('cp leer.json $HOME/.config/engines/geheim.json', [p]), RECHTE);
  } finally { process.env.ENGINE_GEHEIM_DATEI = FEHLT; }
});

// Beleg:
test('Kaputte Liste: nur die festen Orte, kein Absturz, eine klare Meldung; Stücke, die alles träfen, zählen nicht', (t) => {
  const meldungen = []; t.mock.method(console, 'error', (m) => { meldungen.push(String(m)); });
  process.env.ENGINE_GEHEIM_DATEI = LISTE_DATEI;
  try {
    writeFileSync(LISTE_DATEI, '[ "~/.config/beispiel-dienst/", ');   // abgeschnitten
    assert.equal(geheimerPfad(ziel), false); assert.equal(geheimerPfad(imHeim('.ssh/id_ed25519')), true);
    assert.match(meldungen.join('\n'), /geheim\.json ist kaputt .*es gelten nur die festen Orte/);
    const n = meldungen.length; geheimerPfad(ziel); assert.equal(meldungen.length, n, 'dieselbe kaputte Datei meldet sich nur einmal');
    writeFileSync(LISTE_DATEI, JSON.stringify({ orte: [ORT] }));
    assert.equal(geheimerPfad(ziel), false); assert.match(meldungen.at(-1), /keine JSON-Liste/);
    writeFileSync(LISTE_DATEI, JSON.stringify(['~/', '/', 3, '', ORT]));
    assert.equal(geheimerPfad(ziel), true, 'die übrigen Stücke gelten'); assert.equal(geheimerPfad(imHeim('Projekte/x/notiz.md')), false, '„~/“ macht nicht alles geheim');
    assert.match(meldungen.at(-1), /übergangen "~\/", "\/", 3, ""/); assert.deepEqual(H.geheimOrte?.().orte, [ORT]);
  } finally { process.env.ENGINE_GEHEIM_DATEI = FEHLT; }
});

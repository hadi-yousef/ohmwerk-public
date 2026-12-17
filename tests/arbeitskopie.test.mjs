// Arbeitskopie (git worktree) prüft nicht still weniger als der Hauptordner (Meldung „Pflichtprüfung überspringt Python-Tests ohne .venv“).
// Vorher: In einer Arbeitskopie fehlt.venv (nicht im Git), Tests mit Python überspringen, die Pflichtprüfung war grün.
// Der Aufbau unten ist nachgebaut, ohne git: .git als Datei mit „gitdir:“, darin commondir, wie git worktree add sie anlegt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fehlendeUmgebungen, hauptOrdner, umgebungsPfad } from '../werkzeuge/arbeitskopie.mjs';
import { testAuswerten } from '../werkzeuge/check-tests.mjs';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'arbeitskopie-')));
test.after(() => rmSync(tmp, { recursive: true, force: true }));
// Hauptordner mit .git als Ordner und einer Umgebung; Arbeitskopie daneben; die Engine liegt je in einem Unterordner „vorlage“ (wie im Baukasten) oder ganz oben
const haupt = join(tmp, 'Engine'), kopie = join(tmp, 'kopien', 'zweig');
for (const d of [join(haupt, '.git', 'worktrees', 'zweig'), join(haupt, '.venv', 'bin'), join(haupt, 'vorlage', 'node_modules'), join(haupt, 'eigen', 'umgebung'), join(kopie, 'vorlage')]) mkdirSync(d, { recursive: true });
writeFileSync(join(haupt, '.venv', 'bin', 'python3'), '');
writeFileSync(join(haupt, '.git', 'worktrees', 'zweig', 'commondir'), '../..\n');
writeFileSync(join(kopie, '.git'), `gitdir: ${join(haupt, '.git', 'worktrees', 'zweig')}\n`);

test('hauptOrdner: Arbeitskopie zeigt auf denselben Ordner im Hauptordner, der Hauptordner und ein Ordner ohne Git auf nichts', () => {
  assert.equal(hauptOrdner(kopie), haupt);
  assert.equal(hauptOrdner(join(kopie, 'vorlage')), join(haupt, 'vorlage'), 'Engine in einem Unterordner des Repos');
  assert.equal(hauptOrdner(haupt), null); assert.equal(hauptOrdner(join(haupt, 'vorlage')), null);
  assert.equal(hauptOrdner(join(tmp, 'kopien')), null, 'ohne Git');
  writeFileSync(join(tmp, 'kopien', '.git'), 'gitdir: ../Engine/.git/modules/x\n');   // Untermodul: kein commondir
  assert.equal(hauptOrdner(join(tmp, 'kopien', 'anderes')), null);
  rmSync(join(tmp, 'kopien', '.git'));
});

test('fehlendeUmgebungen und umgebungsPfad: was im Hauptordner liegt und hier fehlt', () => {
  assert.deepEqual(fehlendeUmgebungen(kopie), [{ name: '.venv', haupt: join(haupt, '.venv') }]);
  assert.deepEqual(fehlendeUmgebungen(join(kopie, 'vorlage')).map((f) => f.name), ['node_modules']);
  assert.deepEqual(fehlendeUmgebungen(kopie, ['eigen/umgebung']).map((f) => f.name), ['.venv', 'eigen/umgebung'], 'eigene Umgebungen aus engine.json → pflicht.umgebungen');
  assert.deepEqual(fehlendeUmgebungen(haupt), [], 'im Hauptordner fehlt nichts');
  assert.equal(umgebungsPfad(kopie, join('.venv', 'bin', 'python3')), join(haupt, '.venv', 'bin', 'python3'), 'die Arbeitskopie nimmt die Umgebung des Hauptordners');
  assert.equal(umgebungsPfad(haupt, join('.venv', 'bin', 'python3')), join(haupt, '.venv', 'bin', 'python3'));
  assert.equal(umgebungsPfad(kopie, join('gibt', 'es', 'nicht')), join(kopie, 'gibt', 'es', 'nicht'), 'nirgends da: der Pfad hier');
  mkdirSync(join(kopie, '.venv', 'bin'), { recursive: true }); writeFileSync(join(kopie, '.venv', 'bin', 'python3'), '');
  assert.equal(umgebungsPfad(kopie, join('.venv', 'bin', 'python3')), join(kopie, '.venv', 'bin', 'python3'), 'eine eigene Umgebung der Arbeitskopie geht vor');
  assert.deepEqual(fehlendeUmgebungen(kopie), []);
  rmSync(join(kopie, '.venv'), { recursive: true });
});

test('F-156: Der Überspringgrund und die konkret fehlende Umgebung entscheiden', () => {
  const auswertung = (grund, streng = false) => testAuswerten(
    `﹣ Export mit Python (0.1ms) # ${grund}\nℹ pass 5\nℹ skipped 1\n`,
    { wurzel: kopie, umgebungen: ['eigen/umgebung'], uebersprungenRot: streng });
  for (const grund of ['Baustein 3D-Render aus', 'LibreOffice fehlt', 'openpyxl nicht gefunden (python3 und .venv ohne openpyxl)', 'keine .venv/bin/python3 (numpy) in diesem Projekt']) {
    assert.equal(auswertung(grund).rot, false, grund);
    assert.equal(auswertung(grund, true).rot, true, grund);
  }
  for (const grund of ['Umgebung fehlt: eigen/umgebung/python', 'keine .venv/bin/python4 (numpy) in diesem Projekt']) {
    assert.equal(auswertung(grund).rot, true, grund);
    assert.match(auswertung(grund).text, /python/);
  }
});

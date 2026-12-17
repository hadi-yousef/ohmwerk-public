// Karten im Agent-Chat nach der Auswertung vom 16.12.2026: 73 Karten in vier Gesprächen, alle erlaubt. Nach dem Umbau vom
// 13.12.2026 kamen bei „Alles erlauben“ noch Karten für eine Prüfung in einem frischen Temp-Ordner (cd "$W" nach W=$(mktemp -d)),
// und eine Kopie in die installierte App ging durch, obwohl sie deren Signatur brach. Geprüft wird die Entscheidung selbst (dateiRegeln), nichts läuft.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_GRUND, dateiRegeln, vorsicht } from '../werkzeuge/agent-heikel.mjs';
import { befehle, MKTEMP_ORT } from '../werkzeuge/agent-shell.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'karten-1676-')), projekt = join(tmp, 'projekt');
test.after(() => rmSync(tmp, { recursive: true, force: true }));
for (const d of ['werkzeuge', 'tests', 'bauteile', 'ausgabe/agent']) mkdirSync(join(projekt, d), { recursive: true });
for (const f of ['engine.json', 'werkzeuge/agent.mjs', 'tests/a.test.mjs', 'bauteile/katalog.json']) writeFileSync(join(projekt, f), 'x');
const regeln = dateiRegeln(projekt, {}, join(projekt, 'ausgabe', 'agent'));

// Beleg:, Karte „Arbeitsordner unbestimmt“ vom 16.12.2026 02:29 (nachgebaut, gleiche Form)
test('Ein frischer Ordner aus mktemp -d ist ein bekannter Ort im Temp-Ordner', () => {
  assert.equal(befehle('W=$(mktemp -d)/wt; cd "$W"').werte.W, `${MKTEMP_ORT}/wt`);
  assert.equal(befehle('D=$(mktemp -d -t probe)').werte.D, MKTEMP_ORT);
  const fall = 'W=$(mktemp -d)/wt && git worktree add -q --detach "$W" HEAD && (cd "$W" && node --test tests/a.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)"); git worktree remove --force "$W"';
  assert.equal(regeln.bash(fall), '', 'Prüfung in eigener Arbeitskopie: keine Karte');
  assert.equal(regeln.bash('W=$(mktemp -d) && echo x > "$W/a.txt" && cat "$W/a.txt"'), '', 'Schreiben in den eigenen Temp-Ordner');
});

// Beleg: (Gegenprobe: was unbestimmt ist, bleibt ein Riegel)
test('Andere Befehlsersetzungen bleiben unbestimmt', () => {
  assert.equal(regeln.bash('cd $(cat ziel.txt) && ls'), 'Arbeitsordner unbestimmt');
  assert.equal(regeln.bash('W=$(mktemp -d /etc/xXXXX) && cd "$W" && ls'), 'Arbeitsordner unbestimmt', 'mktemp mit eigener Vorlage');
  assert.equal(regeln.bash('W=$(mktemp -d) && cp "$W/a.mjs" werkzeuge/agent.mjs'), 'ändert die Rechte der Agenten', 'Riegel hinter dem Temp-Ordner gilt weiter');
});

// Beleg:, Kopie des Katalogs in die App am 16.12.2026 02:31 (Signatur danach ungültig, Update brach ab)
test('Schreiben in eine installierte App ist ein Riegel', () => {
  assert.ok(!vorsicht(APP_GRUND), 'Riegel, nicht Vorsicht: fragt auf jeder Stufe');
  const app = '~/Applications/Ohmwerk.app/Contents/Resources/engine';
  assert.equal(regeln.bash(`cp bauteile/katalog.json ${app}/bauteile/katalog.json`), APP_GRUND);
  assert.equal(regeln.bash(`echo x > "${app}/public/a.css"`), APP_GRUND);
  assert.equal(regeln.bash(`rm -rf ${app}/ausgabe`), APP_GRUND);
  assert.equal(regeln.schreiben(join('/', 'Applications', 'Ohmwerk.app', 'Contents', 'Resources', 'engine', 'bauteile', 'katalog.json')), APP_GRUND, 'Edit oder Write');
  assert.ok(vorsicht(regeln.bash(`cat ${app}/bauteile/katalog.json | head -3`)), 'Lesen dort bleibt Vorsicht (außerhalb des Projekts), kein Riegel');
});

// Beleg: (Programmordner im Mac-Paket ist die Wurzel des Agenten)
test('Im Mac-Paket ist der eigene Programmordner schreibgeschützt', () => {
  const paket = join(tmp, 'Ohmwerk.app', 'Contents', 'Resources', 'engine');
  for (const d of ['bauteile', 'ausgabe/agent']) mkdirSync(join(paket, d), { recursive: true });
  writeFileSync(join(paket, 'bauteile', 'katalog.json'), 'x');
  const r = dateiRegeln(paket, {}, join(tmp, 'daten', 'ausgabe', 'agent'));
  assert.equal(r.schreiben(join(paket, 'bauteile', 'katalog.json')), APP_GRUND);
  assert.equal(r.bash('echo x > bauteile/neu.json'), APP_GRUND, 'relativ zum Programmordner');
  assert.equal(r.bash('W=$(mktemp -d) && echo x > "$W/a.txt"'), '', 'Zwischendateien im Temp-Ordner gehen');
});

// Riegel oder Vorsicht. Nutzer, 13.12.2026: „Agenten im Ohmwerk fragen zu oft nach, bei ‚Arbeite selbst‘ und ‚Frage nach‘,
// trotz ‚Alles erlauben‘.“ Gezählt am 13.12.2026 in allen Gesprächen am Mac: 433 Karten, keine abgelehnt; seit dem 18.11.2026 bei „Arbeitet
// selbst“ und „Alles erlauben“ 65 Karten, 51 nur aus Vorsicht. Diese Gründe gelten jetzt nur noch bis „Änderungen erlauben“ (werkzeuge/agent.mjs,
// karteNoetig). Geprüft wird hier die Entscheidung selbst (dateiRegeln, nichts wird gelesen oder ausgeführt):
//   1. jeder Grund aus Vorsicht ist als solcher erkannt, kein Riegel ist es
//   2. ein Riegel geht vor, auch wenn die Vorsicht im Befehl, in der Liste der Pfade oder im Verweis weiter vorn steht
//   3. die Arten von Befehlen, die in Ohmwerk am 13.12.2026 Karten brachten, sind Vorsicht (nachgebaut, keine echten Inhalte)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dateiRegeln, V, vorrang, vorsicht } from '../werkzeuge/agent-heikel.mjs';
import { dateiverweis } from './dateiverweis.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'vorsicht-')), projekt = join(tmp, 'projekt');
test.after(() => rmSync(tmp, { recursive: true, force: true }));
for (const d of ['werkzeuge', 'public/bereiche', 'public/ohm', 'docs', 'tests', 'ausgabe/agent']) mkdirSync(join(projekt, d), { recursive: true });
for (const f of ['engine.json', 'werkzeuge/agent.mjs', 'werkzeuge/plattform.mjs', 'public/bereiche/werkbank.js', 'public/ohm/szene.js', 'public/agent-chat.js', 'docs/AUFBAU.md', 'tests/a.test.mjs'])
  writeFileSync(join(projekt, f), 'x');
const regeln = dateiRegeln(projekt, {}, join(projekt, 'ausgabe', 'agent'));

// Beleg:
test('Gründe aus Vorsicht sind erkannt, Riegel nicht', () => {
  for (const g of Object.values(V)) assert.ok(vorsicht(g), g);
  for (const g of ['Zugangsdaten', 'Zugangsdaten oder private Benutzerdaten', 'Suche nach Zugangsdaten', 'ändert die Rechte der Agenten', 'ändert die Rechte der Agenten (Ordner mit Rechte-Dateien)',
    'Netzwerkziel braucht Freigabe', 'Netzwerkpfad', 'git push: lädt hoch', 'Git kann geschützte Projektdateien ersetzen', 'find löscht oder schreibt, das Ziel steht erst beim Ausführen fest',
    'Arbeitsordner unbestimmt', 'Befehl kann nicht sicher geprüft werden', 'Wechsel in einen geschützten Ordner', 'öffnet einen Server ins Netz', 'Rechte-Datei als Argument eines Programms, das schreiben kann', ''])
    assert.ok(!vorsicht(g), g || '(leer)');
  assert.equal(vorrang([V.code, '', 'ändert die Rechte der Agenten', V.seite]), 'ändert die Rechte der Agenten', 'Riegel geht vor');
  assert.equal(vorrang([V.code, V.seite]), V.code, 'sonst die erste Vorsicht');
  assert.equal(vorrang(['', null, undefined]), '');
});

// Beleg:
test('Arten der Karten aus Ohmwerk vom 13.12.2026 sind nur Vorsicht', () => {
  const fall = (c, grund) => assert.equal(regeln.bash(c), grund, c);
  fall('python3 - <<\'EOF\'\np = "docs/AUFBAU.md"; s = open(p).read(); open(p, "w").write(s.replace("a", "b"))\nEOF', V.code);   // Datei mit Python ändern
  fall('node -e \'const k = JSON.parse(require("fs").readFileSync("engine.json", "utf8")); console.log(Object.keys(k))\'', V.code);
  fall('for f in tests/*.mjs; do grep -n "Wunsch" "$f"; done', V.lesepfade);
  fall('df -k /System/Volumes/Data | tail -1', V.eingehaengt);
  fall('ls ~/privat-probe/assets | head -30', V.aussen);
  fall('echo x >> public/bereiche/werkbank.js', V.seite);
  assert.equal(regeln.schreiben(join(projekt, 'public', 'ohm', 'szene.js')), V.seite, 'Edit am Code der Seite');
  assert.equal(regeln.lesen({ file_path: '~/privat-probe/notiz.txt' }, 'Read'), V.aussen, 'Read außerhalb');
});

// Beleg:
test('Ein Riegel geht vor, auch wenn die Vorsicht weiter vorn steht', () => {
  // Bash: Code im Befehl vor einer Rechte-Datei, Lesen außerhalb vor Zugangsdaten, Code der Seite vor der Liste der Rechte
  assert.equal(regeln.bash('python3 - <<\'EOF\'\nx = 1\nEOF\necho x > werkzeuge/agent.mjs'), 'ändert die Rechte der Agenten');
  assert.equal(regeln.bash('node -e "1" && cp docs/AUFBAU.md werkzeuge/agent.mjs'), 'ändert die Rechte der Agenten');
  assert.equal(regeln.bash('for f in tests/*.mjs; do wc -l "$f"; done; cat ~/.ssh/id_ed25519'), 'Zugangsdaten oder private Benutzerdaten');
  assert.equal(regeln.bash('echo x >> public/bereiche/werkbank.js; tee public/agent-chat.js < /dev/null'), 'ändert die Rechte der Agenten');
  assert.equal(regeln.bash('python3 - <<\'EOF\'\nx = 1\nEOF\nfind . -name "*.tmp" -delete'), 'find löscht oder schreibt, das Ziel steht erst beim Ausführen fest');
  // Ordner verschieben ist Vorsicht, liegen darin Rechte-Dateien, ein Riegel
  assert.equal(regeln.bash('mv docs docs-alt'), V.baum);
  assert.equal(regeln.bash('mv werkzeuge werkzeuge-alt'), 'ändert die Rechte der Agenten (Ordner mit Rechte-Dateien)');
  // Unbekanntes Programm: Rechte-Datei als Argument ist ein Riegel, Code der Seite nur Vorsicht
  assert.equal(regeln.bash('prettier --write werkzeuge/agent.mjs'), 'Rechte-Datei als Argument eines Programms, das schreiben kann');
  assert.equal(regeln.bash('prettier --write public/bereiche/werkbank.js'), V.seite);
  // Fremdes Werkzeug (MCP): ~/.claude/settings.json liegt außerhalb der freien Orte (Vorsicht) und ist eine Rechte-Datei (Riegel)
  assert.equal(regeln.fremd({ path: '~/.claude/settings.json' }), 'ändert die Rechte der Agenten');
  assert.equal(regeln.fremd({ path: '~/privat-probe/notiz.txt', command: 'git push origin main' }, (c) => (/git push/.test(c) ? 'git push: lädt hoch' : regeln.bash(c))), 'git push: lädt hoch');
  // Windows-Pfad zu einem Schlüssel am Mac: Zugangsdaten, nicht nur „Fremder Dateipfad“
  if (process.platform !== 'win32') assert.equal(regeln.lesen({ file_path: 'C:\\Users\\name\\.SSH\\id_rsa' }, 'Read'), 'Zugangsdaten oder private Benutzerdaten');
});

// Beleg:
test('Verweis: Code der Seite, dessen echter Ort eine Rechte-Datei ist, ist ein Riegel', () => {
  const pfad = dateiverweis(join(projekt, 'public', 'ohm'), 'verweis.js', join(projekt, 'werkzeuge', 'agent.mjs'));
  assert.equal(regeln.schreiben(join(projekt, 'public', 'ohm', pfad)), 'ändert die Rechte der Agenten');
  assert.equal(regeln.bash(`echo x > public/ohm/${pfad}`), 'ändert die Rechte der Agenten');
});

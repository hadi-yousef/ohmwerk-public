// Was „Immer in diesem Gespräch“ freigibt (werkzeuge/agent-immer.mjs): bei Bash nur den Befehlsanfang, nie das Löschen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bashSchluessel, teile } from '../werkzeuge/agent-immer.mjs';

const s = (b) => bashSchluessel(b).schluessel ?? null, g = (b) => bashSchluessel(b).grund ?? null;

test('Befehlsanfang: Programm, bei Unterbefehl oder Skript das nächste Wort dazu', () => {
  assert.deepEqual(s('python3 ~/.config/werkzeug/client.py wunsch-notiz 628 "Stand: A gewählt"'), ['python3 ~/.config/werkzeug/client.py']);
  assert.deepEqual(s('git commit -m "a; b && c"'), ['git commit'], 'Trenner in Anführungszeichen zählen nicht');
  assert.deepEqual(s('git -C /tmp/x status'), ['git status']);
  assert.deepEqual(s('npm run check'), ['npm run check']);
  assert.deepEqual(s('FOO=1 npm test'), ['FOO=1 npm test'], 'Zuweisungen vorne gehören zum Schlüssel (F-065)');
  assert.deepEqual(s('env A=1 B=2 git status'), ['A=1 B=2 git status']);
  assert.deepEqual(s('timeout 10 node x.mjs'), ['node x.mjs']);
  assert.deepEqual(s('python3 -m http.server 8000'), ['python3 -m http.server']);
  assert.deepEqual(s('ls -la 2>/dev/null'), ['ls'], 'nach /dev/null ist kein Schreiben');
  assert.deepEqual(s('echo "a > b"'), ['echo']);
});
test('Mehrere Teile: jeder Teil braucht seinen Schlüssel; Schleifen und Bedingungen zählen ihre Befehle', () => {
  assert.deepEqual(s('git pull -q && git log --oneline -1 && python3 ~/.config/werkzeug/client.py wunsch-notiz 628 "x"'), ['git pull', 'git log', 'python3 ~/.config/werkzeug/client.py']);
  assert.deepEqual(s('cd tests && ls | head -2'), ['cd', 'ls', 'head']);
  assert.deepEqual(s('for f in a b; do echo $f; done'), ['echo']);
  assert.deepEqual(s('if test -f x; then cat x; fi'), ['test', 'cat']);
  assert.deepEqual(s('(node werkzeuge/demo.mjs --port 3450 > /dev/null 2>&1 &)'), ['node werkzeuge/demo.mjs']);
  assert.deepEqual(teile('a "b;c" | d').map((t) => t.woerter), [['a', 'b;c'], ['d']]);
});
test('Nie über „Immer“: Löschen, Überschreiben mit >, Verstecktes, Code aus der Zeile, Heikles', () => {
  for (const b of ['rm ausgabe/x.png', 'rm -rf ausgabe', 'trash a.png', 'git rm a.txt', 'ls | xargs rm', 'find . -name "*.tmp" -delete', 'find . -exec rm {} \\;', 'for f in *.png; do rm $f; done', 'unlink a', 'rmdir leer']) assert.match(g(b) ?? '', /löscht/, b);
  assert.equal(g("printf '' > public/ws.css"), 'schreibt mit > in eine Datei');
  assert.equal(g('node werkzeuge/stand.mjs 641 "x" >> ausgabe/log.txt'), 'schreibt mit > in eine Datei');
  for (const b of ['echo $(whoami)', 'echo `whoami`', 'cat <<EOF > a.txt\nx\nEOF', 'diff <(ls a) <(ls b)', 'echo "offen']) assert.equal(g(b), 'führt versteckte Befehle aus', b);
  for (const b of ['node -e "console.log(1)"', 'python3 -c "print(1)"', 'sh -c "ls"', 'bash -c "rm -r x"']) assert.ok(g(b), b);
  assert.match(g('git push origin main'), /Git/); assert.match(g('sudo ls'), /sudo/); assert.match(g('curl -X POST https://example.com -d a=1'), /außen/);
});
test('Der Fall aus BUGS: „Immer“ für den Befehl eines Werkzeugs gibt die späteren Befehle nicht frei', () => {
  const frei = new Set(s('python3 ~/.config/werkzeug/client.py wunsch "Agent-Chat" --prio hoch'));
  const erlaubt = (b) => { const k = s(b); return !!k && k.every((x) => frei.has(x)); };
  assert.equal(erlaubt('python3 ~/.config/werkzeug/client.py wunsch-notiz 641 "Stand: …"'), true, 'derselbe Befehlsanfang geht');
  for (const b of ["printf '' > public/ws.css", 'git commit -m "x"', 'sh app/bauen.sh --einbauen', 'python3 anderes.py', 'rm -rf public']) assert.equal(erlaubt(b), false, b);
});

// Wege, an „Immer“ vorbei zu löschen, hochzuladen oder fremden Code zu starten. Vorher hatten
// alle einen Schlüssel, der zu einem früheren „Immer“ passte (gemessen 16.11.2026: xargs 1, git, git status, node werkzeuge/stand.mjs, git diff).
// Beleg:
test('Umgehungen von „Immer“: kein Schlüssel, der zu einem harmlosen „Immer“ passt', () => {
  for (const b of ['ls | xargs -n 1 rm', 'ls | xargs -P 4 -n 1 rm', 'git --no-pager clean -fd', 'git --no-pager rm a', 'git --no-pager push', 'git --no-pager reset --hard',
    'git -c core.fsmonitor=/tmp/x.sh status', 'git -c diff.external=/tmp/x.sh diff', 'git --exec-path=/tmp/x status', 'git --config-env=a=b status', 'git status >&public/ws.css',
    'git status >>&public/ws.css', 'find . -name x -exec sh -c "rm -r {}" \\;', 'find . -exec node -e "1" \\;', 'ls | xargs sh -c "echo"', 'env -i git status'])
    assert.ok(g(b), b);
  const frei = new Set([...s('git status'), ...s('node werkzeuge/stand.mjs'), ...s('git diff'), ...s('ls'), ...s('head'), ...s('xargs echo')]);
  const erlaubt = (b) => { const k = s(b); return !!k && k.every((x) => frei.has(x)); };
  for (const b of ['PATH=/tmp/x:$PATH git status', 'NODE_OPTIONS=--require=/tmp/x.js node werkzeuge/stand.mjs', 'node -r /tmp/x.js werkzeuge/stand.mjs', 'node --import /tmp/x.mjs werkzeuge/stand.mjs',
    'git -c core.pager=/tmp/x diff']) assert.equal(erlaubt(b), false, b);
  for (const b of ['git status', 'git --no-pager status', 'git -C /tmp/x status', 'node werkzeuge/stand.mjs 792 "x"', 'ls 2>&1', 'git diff 2>&1 | head', 'ls | xargs echo', 'ls | xargs -n 1 echo']) assert.equal(erlaubt(b), true, b);
});

// Beleg:
test('Prüfung 16.11.: Code aus der Zeile in Kurzform und Hüllen mit Schaltern geben kein „Immer“', () => {
  for (const b of ["python3 -c'import os'", "node -e'1'", 'node --eval=1', 'python3 -Bc 1', 'timeout -s KILL 10 rm datei', 'caffeinate -t 10 rm datei', 'exec -a foo rm datei']) assert.ok(g(b), b);
  assert.deepEqual(s('nice -n 5 make'), ['make']); assert.deepEqual(s('timeout 10 node x.mjs'), ['node x.mjs']); assert.deepEqual(s('node --test tests/a.mjs'), ['node --test tests/a.mjs']);
});

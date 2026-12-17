import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { mkdtempSync, mkdirSync, symlinkSync, rmSync } from 'node:fs';
import { dateiRegeln } from '../werkzeuge/agent-heikel.mjs';
import { adressGrund, adressZiele } from '../werkzeuge/fenster.mjs';
import { risikoAufruf } from '../werkzeuge/agent-riegel.mjs';

test('Rechte-Dateien, Erweiterungen und umgelenkte Daten sind immer geschützt', t => {
  const tmp = mkdtempSync(join(tmpdir(), 'rechte-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const projekt = join(tmp, 'projekt'), zustand = join(tmp, 'gespräche');
  mkdirSync(projekt);
  const regeln = dateiRegeln(projekt, { geschuetzt: ['eigen/*.json', 'eigene-sperren'] }, zustand);
  for (const p of ['engine.json', 'werkzeuge/agent-riegel.mjs', 'werkzeuge/riegel/open', 'werkzeuge/fenster.mjs', 'werkzeuge/schutz.mjs',
    'werkzeuge/frage.mjs', 'werkzeuge/fragen-haken.mjs', 'werkzeuge/web.mjs', 'server.mjs', 'ausgabe/einstellungen.json', 'ausgabe/agent/gespraech.json',
    '.git/hooks/pre-commit', '.claude/regeln.md', '.codex/config.toml', 'AGENTS.md', 'CLAUDE.md', join(zustand, 'probe.json'), 'eigen/eins.json',
    'eigene-sperren/stand', 'werkzeuge/../engine.json']) assert.ok(regeln.schreiben(p), p);
  for (const c of ['echo x > "engine.json"', 'tee eigen/eins.json', 'cp a CLAUDE.md', 'mv AGENTS.md alt', 'sed -i.bak s/a/b/ engine.json',
    'cd werkzeuge && tee fenster.mjs', 'node -e "void 0"', 'tee "$UNBEKANNT"', "sed -n 'w engine.json' notiz.txt", 'echo x > probe.key']) assert.ok(regeln.bash(c), c);
  assert.equal(regeln.schreiben('public/test.css'), '');   // Stylesheets der Seite bleiben frei; ihr Code ist seit F-164 Rechte-Datei
  assert.ok(regeln.schreiben('public/test.js'), 'Code der Seite (F-164)');
  const WIN = process.platform === 'win32';   // dort Verzeichnisverbindungen: Verweise auf Dateien brauchen ein Sonderrecht (EPERM)
  symlinkSync(projekt, join(tmp, 'link'), WIN ? 'junction' : 'dir');
  assert.ok(regeln.schreiben(join(tmp, 'link', 'engine.json')));
  // Verweis auf eine Datei, die es noch nicht gibt: am Mac der Verweis selbst, unter Windows die fehlende Datei hinter einer Verzeichnisverbindung
  if (WIN) symlinkSync(projekt, join(projekt, 'fehlender-verweis'), 'junction'); else symlinkSync(join(projekt, 'engine.json'), join(projekt, 'fehlender-verweis'));
  assert.ok(regeln.schreiben(WIN ? 'fehlender-verweis/engine.json' : 'fehlender-verweis'));
});

test('Freie Leseorte, Namensmuster, Suchoptionen und Eingabeumleitung', () => {
  const r = dateiRegeln(process.cwd(), { lesenFrei: ['~/beispiel-frei'] });
  for (const p of ['~/privat/notiz', '~/Library/Probe', '~/.zsh_history', '/Volumes/Probe', '.envrc', 'x/y.pem', 'x.key', 'id_rsa-alt',
    'id_ed25519.pub', 'probe.p12', 'probe.keychain-db', 'apiToken.json', 'Secret.txt', 'credentials.ini', 'passwort.txt', 'netz.lokal.json',
    'Tresor/datei', '~/.config/probe/x.key', '~/beispiel-frei/secret.txt']) assert.ok(r.lesen({ file_path: p }), p);
  for (const p of ['README.md', '~/Projekte/x/doc.md', '~/beispiel-frei/probe', join(tmpdir(), 'probe'), process.execPath]) assert.equal(r.lesen({ file_path: p }), '', p);
  assert.ok(r.lesen({ pattern: '/Volumes/Probe/*.txt' }, 'Glob'));
  assert.ok(r.lesen({ path: '~/Projekte', pattern: 'Probe' }, 'Grep'));
  assert.ok(r.lesen({ file_path: 'probe', path: '/Volumes/Probe' }, 'Grep'));
  assert.ok(r.lesen({ path: join(homedir(), 'Projekte'), glob: '*.key', pattern: 'Probe' }));
  for (const c of ['cat ~/privat/probe', 'sort < ~/privat/probe', 'rg Probe /Volumes', 'find ~ -name probe', 'cp -R ~/privat /tmp/probe',
    'sqlite3 ~/privat/db .dump', 'tar cf probe.tar ~/privat', 'grep -r "BEGIN OPENSSH" .', 'cat "$UNBEKANNT"', 'head $(pwd)/probe',
    'cd ~/privat && cat probe', 'awk -f ~/privat/probe text']) assert.ok(r.bash(c), c);
});

test('Adressentscheidung mit Ersatz für die Namensauflösung', async () => {
  const v4 = (...w) => w.join('.');
  const nie = () => assert.fail('hier braucht es keine Namensauflösung');
  for (const h of ['nas', 'nas.local', 'nas.lan', 'nas.home', 'nas.internal', 'nas.box', 'nas.ip', 'nas.corp', ['probe', 'ts', 'net'].join('.'),
    '0177.1', '2130706433', '0x7f000001', v4(10,1,2,3), v4(172,31,1,2), v4(192,168,1,1), v4(100,127,1,2),
    v4(169,254,1,2), '[::1]', '[::ffff:7f00:1]', '[::7f00:1]', '[64:ff9b::7f00:1]', '[2002:7f00:1::]', '[fc00::2]', '[febf::1]']) {
    let aufrufe = 0;
    assert.ok(await adressGrund('http://' + h, () => { aufrufe++; return []; }), h);
    assert.equal(aufrufe, 0, h);
  }
  const url = 'https://beispiel.invalid/';
  assert.ok(await adressGrund('kein Ziel', nie));
  for (const antwort of [[], [{ address: 'kaputt' }], [{ address: v4(192,0,2,1) }, { address: '::1' }]]) {
    assert.ok(await adressGrund(url, async () => antwort));
  }
  assert.ok(await adressGrund(url, async () => { throw new Error('Probe'); }));
  assert.equal(await adressGrund(url, async () => [{ address: v4(192,0,2,1) }]), '');
  assert.deepEqual(adressZiele('browser_oeffnen', { adresse: url }), [url]);
  assert.ok((await risikoAufruf(['curl', '-s', 'http://probe.lan/'])).grund);
});

// Heimat der Engine: Regeln R1–R3 aus werkzeuge/heimat.mjs an erfundenen Engines im Temp-Ordner, dazu fremdeUmgebung() aus
// werkzeuge/plattform.mjs (Senderseite). Der echte Wächter und die Befehle stehen in tests/heimat-start.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { HEIMAT, HEIMAT_DATEN, HEIMAT_PORT, INTERN, fremdeWerte, heimatPruefen, heimatSetzen } from '../werkzeuge/heimat.mjs';
import { blenderOeffnen, fremdeUmgebung } from '../werkzeuge/plattform.mjs';

// Bewusst der nicht aufgelöste Temp-Pfad (am Mac /var/folders/…, echt /private/var/…): Vergleiche müssen mit echten Pfaden gehen
const T = mkdtempSync(join(tmpdir(), 'heimat-'));
test.after(() => rmSync(T, { recursive: true, force: true }));
const engine = (name, port) => { const d = join(T, name); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'engine.json'), JSON.stringify({ name, port })); return d; };
const EIGEN = engine('eigen', 4101), FREMD = engine('fremd', 4102), ALT = engine('alt', 4103);
const FREMD_DATEN = join(T, 'fremd-daten'), DRAUSSEN = join(T, 'draussen');   // Datenordner der fremden Engine; ein bewusst gesetzter Probe-Ordner
mkdirSync(FREMD_DATEN); mkdirSync(DRAUSSEN);
const ausFremd = (mehr = {}) => ({ PATH: '/usr/bin', [HEIMAT]: realpathSync(FREMD), [HEIMAT_DATEN]: FREMD_DATEN, ...mehr });
const weg = (env, opt) => fremdeWerte(env, EIGEN, opt).namen.sort();

test('R2: fremdes Kennzeichen, Pfad in der fremden Wurzel → verworfen; bewusst gesetzter Temp-Ordner → bleibt', () => {
  assert.deepEqual(weg(ausFremd({ ENGINE_AGENT_ORDNER: join(FREMD, 'ausgabe', 'agent'), ENGINE_STAND_ORDNER: join(DRAUSSEN, 'werkstatt') })), ['ENGINE_AGENT_ORDNER']);
});

test('R2: Datenordner der fremden Engine (ENGINE_DATEN gleich ENGINE_HEIMAT_DATEN, AUFNAHMEN_ORDNER darin) → verworfen', () => {
  assert.deepEqual(weg(ausFremd({ ENGINE_DATEN: FREMD_DATEN, AUFNAHMEN_ORDNER: join(FREMD_DATEN, 'ausgabe', 'aufnahmen') })), ['AUFNAHMEN_ORDNER', 'ENGINE_DATEN']);
  assert.deepEqual(weg(ausFremd({ ENGINE_DATEN: join(DRAUSSEN, 'daten') })), [], 'ein eigener Datenordner außerhalb bleibt');
});

test('R2: PORT gleich dem Port der fremden Engine (engine.json oder Kennzeichen) → verworfen, anderer PORT bleibt, mit Hülle bleibt er', () => {
  assert.deepEqual(weg(ausFremd({ PORT: '4102' })), ['PORT'], 'Port aus engine.json der fremden Engine');
  assert.deepEqual(weg(ausFremd({ PORT: '4999', [HEIMAT_PORT]: '4999' })), ['PORT'], 'tatsächlicher Port aus dem Kennzeichen (Mac-Paket nahm einen freien)');
  assert.deepEqual(weg(ausFremd({ PORT: '4555' })), [], 'bewusst gesetzter Port einer Probe');
  assert.deepEqual(weg(ausFremd({ PORT: '4102', ENGINE_ELTERN: '123' })), [], 'die Hülle setzt PORT selbst');
});

test('R1: interne Werte verwirft der Wächter immer, auch mit eigenem und ohne Kennzeichen; Befehle lassen sie', () => {
  const intern = Object.fromEntries(INTERN.map((k) => [k, 'x']));
  for (const k of ['ENGINE_DIENST_ADRESSE', 'ENGINE_DIENST_CODE', 'ENGINE_FENSTER', 'ENGINE_WEB_NEU', 'ENGINE_WEB_RUHE_MS', 'ENGINE_AKTION_SCHLUESSEL', 'ENGINE_RIEGEL_ADRESSE']) assert.ok(INTERN.includes(k), k);
  for (const k of ['ENGINE_ELTERN', 'ENGINE_FENSTER_LEITUNG', 'ENGINE_AGENT_ORDNER', 'ENGINE_GESPRAECH', 'ENGINE_AGENT_KONTO']) assert.ok(!INTERN.includes(k), `${k} ist kein interner Wert`);
  assert.deepEqual(weg({ ...intern }, { waechter: true }), [...INTERN].sort(), 'ohne Kennzeichen');
  assert.deepEqual(weg({ ...intern, [HEIMAT]: EIGEN }, { waechter: true }), [...INTERN].sort(), 'mit eigenem Kennzeichen');
  assert.deepEqual(weg({ ...intern, [HEIMAT]: EIGEN }), [], 'als Befehl (neustart, stand …) bleiben sie');
});

test('R3: ohne Kennzeichen, Pfad unter einer fremden engine.json → verworfen, samt deren PORT; eigene und Pfade außerhalb bleiben', () => {
  assert.deepEqual(weg({ ENGINE_AGENT_ORDNER: join(ALT, 'ausgabe', 'agent'), PORT: '4103' }), ['ENGINE_AGENT_ORDNER', 'PORT']);
  assert.deepEqual(weg({ ENGINE_AGENT_ORDNER: join(EIGEN, 'ausgabe', 'agent'), ENGINE_STAND_ORDNER: join(DRAUSSEN, 'w'), PORT: '4103' }), [], 'eigener Ordner, Temp-Ordner, Port ohne erkannte Engine');
});

test('Eigenes Kennzeichen: nichts verworfen (alles stammt aus dieser Engine)', () => {
  assert.deepEqual(weg({ [HEIMAT]: EIGEN, ENGINE_AGENT_ORDNER: join(EIGEN, 'ausgabe', 'agent'), ENGINE_DATEN: join(DRAUSSEN, 'd'), PORT: '4101' }), []);
});
// Tests und Demos, die einen Wächter bewusst mit Zeigern auf andere (auch erfundene) Engines starten (Rezept 0.5.0): Ohne Kennzeichen
// verwürfe R3 diese Werte. Mit ENGINE_HEIMAT gleich der Wurzel des Wächters, aufgebaut auf fremdeUmgebung() (nichts Geerbtes), bleibt alles außer R1.
test('Bewusst gebaute Umgebung: fremdeUmgebung() und ENGINE_HEIMAT der eigenen Wurzel, Zeiger auf andere Engines bleiben, nur R1 fällt weg', () => {
  const geerbt = { PATH: '/usr/bin', ENGINE_AGENT_ORDNER: join(FREMD, 'ausgabe', 'agent'), ENGINE_DIENST_ADRESSE: join(FREMD, 'dienst.sock'), PORT: '4102' };
  const env = { ...fremdeUmgebung(geerbt), [HEIMAT]: EIGEN, ENGINE_VORLAGE: ALT, ENGINE_AGENTEN_WURZELN: [FREMD, ALT].join(delimiter), ENGINE_DATEN: join(FREMD, 'daten'), PORT: '4103',
    ENGINE_RIEGEL: '1' };
  assert.ok(!('ENGINE_DIENST_ADRESSE' in env) && env.ENGINE_AGENT_ORDNER === undefined, 'fremdeUmgebung: nichts Geerbtes');
  assert.deepEqual(weg(env), [], 'Befehl: nichts verworfen');
  assert.deepEqual(weg(env, { waechter: true }), ['ENGINE_RIEGEL'], 'Wächter: nur R1');
  assert.deepEqual(weg({ ...env, [HEIMAT]: undefined }).filter((k) => k !== HEIMAT), ['ENGINE_AGENTEN_WURZELN', 'ENGINE_DATEN', 'ENGINE_VORLAGE', 'PORT'], 'ohne Kennzeichen verwürfe R3 die Zeiger');
});

test('Listen mit Trennzeichen und JSON-Objekte: ein Pfad in der fremden Engine genügt; Adressen sind keine Pfade', () => {
  assert.deepEqual(weg(ausFremd({ ENGINE_AGENTEN_WURZELN: [join(DRAUSSEN, 'a'), join(FREMD, 'b')].join(delimiter) })), ['ENGINE_AGENTEN_WURZELN']);
  assert.deepEqual(weg(ausFremd({ ENGINE_AGENTEN_WURZELN: [join(DRAUSSEN, 'a'), join(DRAUSSEN, 'b')].join(delimiter) })), []);
  assert.deepEqual(weg(ausFremd({ ENGINE_EIGENE_ORDNER: JSON.stringify({ a: join(DRAUSSEN, 'a'), b: join(FREMD, 'b') }) })), ['ENGINE_EIGENE_ORDNER']);
  assert.deepEqual(weg(ausFremd({ ENGINE_API: 'http://127.0.0.1:4102/api' })), []);
});

test('Symlinks und verlinkte Temp-Pfade: verglichen wird der echte Pfad, auch für Ordner, die es noch nicht gibt', { skip: process.platform === 'win32' && 'Symlinks unter Windows nur mit Rechten' }, () => {
  const link = join(T, 'link-auf-fremd'); symlinkSync(FREMD, link);
  assert.deepEqual(weg(ausFremd({ ENGINE_AGENT_ORDNER: join(link, 'ausgabe', 'agent', 'neu') })), ['ENGINE_AGENT_ORDNER'], 'über einen Link in die fremde Wurzel');
  assert.deepEqual(weg({ [HEIMAT]: join(T, 'link-auf-eigen-gibt-es-nicht'), ENGINE_AGENT_ORDNER: join(EIGEN, 'a') }), [], 'Kennzeichen einer Engine, die es nicht (mehr) gibt: eigener Pfad bleibt');
  // Datenordner ohne engine.json: Hier hilft nur der echte Pfad (R3 findet nichts)
  const linkDaten = join(T, 'link-auf-fremd-daten'); symlinkSync(FREMD_DATEN, linkDaten);
  assert.deepEqual(weg(ausFremd({ ENGINE_DATEN: linkDaten })), ['ENGINE_DATEN'], 'fremder Datenordner über einen Link');
  assert.deepEqual(weg(ausFremd({ ENGINE_DATEN: realpathSync(FREMD_DATEN) })), ['ENGINE_DATEN'], 'Kennzeichen /var/…, Wert /private/var/… (am Mac)');
  const linkEigen = join(T, 'link-auf-eigen'); symlinkSync(EIGEN, linkEigen);
  assert.deepEqual(fremdeWerte({ [HEIMAT]: realpathSync(EIGEN), ENGINE_AGENT_ORDNER: join(EIGEN, 'a') }, linkEigen).namen, [], 'eigenes Kennzeichen, eigene Wurzel über einen Link');
});

test('Verschachtelt: eine Engine im Ordner einer anderen ist eine eigene; der tiefste Ordner gewinnt', () => {
  const innen = join(FREMD, 'produkte', 'x'); mkdirSync(innen, { recursive: true }); writeFileSync(join(innen, 'engine.json'), '{"port":4110}');
  assert.deepEqual(fremdeWerte(ausFremd({ ENGINE_DATEN: join(innen, 'daten'), ENGINE_AGENT_ORDNER: join(FREMD, 'ausgabe', 'agent') }), innen).namen, ['ENGINE_AGENT_ORDNER'], 'innen gestartet');
  // umgekehrt: die innere Engine ist die fremde, ihr Agent startet die äußere
  assert.deepEqual(fremdeWerte({ [HEIMAT]: innen, ENGINE_AGENT_ORDNER: join(innen, 'ausgabe', 'agent'), ENGINE_STAND_ORDNER: join(FREMD, 'w') }, FREMD).namen, ['ENGINE_AGENT_ORDNER']);
});

test('PATH (nur Wächter): Einträge in einer fremden Engine fallen weg (Riegel des Agent-Chats), Reihenfolge der übrigen bleibt', () => {
  const env = ausFremd({ PATH: [join(FREMD, 'werkzeuge', 'riegel'), '/usr/local/bin', join(ALT, 'node_modules', '.bin'), '/usr/bin'].join(delimiter) });
  assert.equal(fremdeWerte(env, EIGEN, { waechter: true }).pfad, ['/usr/local/bin', '/usr/bin'].join(delimiter));
  assert.equal(fremdeWerte(env, EIGEN).pfad, null, 'Befehle lassen PATH');
  assert.equal(fremdeWerte({ PATH: [join(EIGEN, 'werkzeuge', 'riegel'), '/usr/bin'].join(delimiter) }, EIGEN, { waechter: true }).pfad, null, 'eigener Riegel bleibt');
});

test('heimatPruefen wendet an und meldet eine Zeile nur mit Namen, nie mit Werten', () => {
  const env = ausFremd({ ENGINE_AGENT_ORDNER: join(FREMD, 'ausgabe', 'agent'), ENGINE_STAND_ORDNER: join(DRAUSSEN, 'w'), PORT: '4102', ENGINE_DIENST_ADRESSE: join(FREMD, 'x.sock'), PATH: `${join(FREMD, 'bin')}${delimiter}/usr/bin` });
  const zeilen = [];
  heimatPruefen(EIGEN, { waechter: true, env, melden: (t) => zeilen.push(t) });
  assert.equal(env.ENGINE_AGENT_ORDNER, undefined); assert.equal(env.PORT, undefined); assert.equal(env.ENGINE_DIENST_ADRESSE, undefined);
  assert.equal(env.ENGINE_STAND_ORDNER, join(DRAUSSEN, 'w')); assert.equal(env.PATH, '/usr/bin');
  assert.equal(zeilen.length, 1); assert.match(zeilen[0], /ENGINE_AGENT_ORDNER/); assert.match(zeilen[0], /PORT/); assert.match(zeilen[0], /PATH/);
  assert.ok(!zeilen[0].includes(T) && !zeilen[0].includes(realpathSync(T)) && !zeilen[0].includes('4102'), `keine Werte in der Meldung: ${zeilen[0]}`);
  const still = []; heimatPruefen(EIGEN, { env: { [HEIMAT]: EIGEN }, melden: (t) => still.push(t) }); assert.deepEqual(still, [], 'nichts verworfen: keine Meldung');
});

test('heimatSetzen: Kennzeichen für die Kinder; eine andere Engine erkennt daran Wurzel, Datenordner und Port', () => {
  const kind = heimatSetzen({ PORT: '4999', ENGINE_DATEN: FREMD_DATEN, ENGINE_AGENT_ORDNER: join(FREMD_DATEN, 'ausgabe', 'agent') }, { wurzel: FREMD, daten: FREMD_DATEN, port: '4999' });
  assert.equal(kind[HEIMAT], realpathSync(FREMD)); assert.equal(kind[HEIMAT_DATEN], FREMD_DATEN); assert.equal(kind[HEIMAT_PORT], '4999');
  assert.deepEqual(weg(kind), ['ENGINE_AGENT_ORDNER', 'ENGINE_DATEN', 'PORT']);
  const ohneDaten = heimatSetzen({ [HEIMAT_DATEN]: 'alt', [HEIMAT_PORT]: '1' }, { wurzel: EIGEN, daten: EIGEN });
  assert.ok(!(HEIMAT_DATEN in ohneDaten) && !(HEIMAT_PORT in ohneDaten), 'Datenordner gleich Wurzel und Port unbekannt: kein Kennzeichen dafür');
});

test('fremdeUmgebung(): ohne ENGINE_*, PORT, AUFNAHMEN_ORDNER und Agenten-Sitzung; das Konto der Engine-Wahl gilt draußen nicht', () => {
  const env = fremdeUmgebung({ PATH: '/usr/bin', HOME: '/Users/name', PORT: '3100', AUFNAHMEN_ORDNER: '/x', ENGINE_AGENT_ORDNER: '/x/agent', [HEIMAT]: '/x',
    ENGINE_DIENST_ADRESSE: '/x/s', ENGINE_GESPRAECH: 'g', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'abc', T3CODE_THREAD_ID: 't', CLAUDE_BIN: '/bin/claude' });
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_BIN', 'HOME', 'PATH']);
  assert.equal(fremdeUmgebung({ PATH: '/b', ENGINE_CLAUDE_KONTO: '/k', CLAUDE_CONFIG_DIR: '/vorher' }).CLAUDE_CONFIG_DIR, '/vorher', 'ohne Agenten-Sitzung: wie ohne die Wahl');
  assert.ok(!('CLAUDE_CONFIG_DIR' in fremdeUmgebung({ PATH: '/b', ENGINE_CLAUDE_KONTO: '/k', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: '/agent' })), 'aus einer Agenten-Sitzung: weg wie bei eigeneUmgebung');
});

test('Fremde Programme (In Blender öffnen, open) starten mit fremdeUmgebung(): keine ENGINE_*, kein PORT', { skip: process.platform === 'win32' && 'Ersatz-Blender als Shell-Skript' }, async () => {
  const d = join(T, 'blender'); mkdirSync(d); const aus = join(d, 'umgebung.txt'), blender = join(d, 'blender'), datei = join(d, 'welt.blend');
  writeFileSync(blender, `#!/bin/sh\nenv > ${JSON.stringify(aus)}.neu && mv ${JSON.stringify(aus)}.neu ${JSON.stringify(aus)}\n`); chmodSync(blender, 0o755); writeFileSync(datei, '');
  const alt = { ...process.env };
  try {
    for (const k of Object.keys(process.env)) if (/^ENGINE_/.test(k)) delete process.env[k];
    Object.assign(process.env, { BLENDER: blender, PORT: '3100', ENGINE_AGENT_ORDNER: join(EIGEN, 'ausgabe', 'agent'), [HEIMAT]: EIGEN, AUFNAHMEN_ORDNER: join(EIGEN, 'a'), ENGINE_DIENST_ADRESSE: join(EIGEN, 's') });
    blenderOeffnen(datei);
  } finally { for (const k of Object.keys(process.env)) if (!(k in alt)) delete process.env[k]; Object.assign(process.env, alt); }
  for (const bis = Date.now() + 5000; !existsSync(aus) && Date.now() < bis;) await new Promise((ok) => setTimeout(ok, 50));
  const namen = readFileSync(aus, 'utf8').split('\n').map((z) => z.split('=')[0]);
  assert.ok(namen.includes('PATH'), 'die übrige Umgebung bleibt');
  assert.deepEqual(namen.filter((n) => /^ENGINE_|^PORT$|^AUFNAHMEN_ORDNER$/.test(n)), []);
});

// ── Vorlage 0.6.0: Lücken der Heimat, je nach „Nachstellen“ des Eintrags ──
const vorlage = join(import.meta.dirname, '..');
const kopie = (name, json) => {   // erfundene Engine mit den Werkzeugen der Vorlage (werkzeuge/ als Kopie), damit Befehle dort laufen
  const d = engine(name, 4110 + name.length); cpSync(join(vorlage, 'werkzeuge'), join(d, 'werkzeuge'), { recursive: true }); cpSync(join(vorlage, 'public'), join(d, 'public'), { recursive: true });
  if (json) writeFileSync(join(d, 'engine.json'), JSON.stringify(json)); return d;
};
test('F-184: stand.mjs eingebunden, Prüfung danach: DATEN und STAND_ORDNER kommen trotzdem nie aus der fremden Engine', () => {
  const E = kopie('f184-e'), F = engine('f184-f', 4121);
  writeFileSync(join(E, 'werkzeuge', 'probe.mjs'), "import { DATEN, STAND_ORDNER, WURZEL } from './stand.mjs';\nimport { heimatPruefen } from './heimat.mjs';\nheimatPruefen(WURZEL);\nconsole.log(JSON.stringify({ DATEN, STAND_ORDNER }));\n");
  const r = spawnSync(process.execPath, [join(E, 'werkzeuge', 'probe.mjs')], { cwd: E, encoding: 'utf8', env: { PATH: process.env.PATH, ENGINE_HEIMAT: F, ENGINE_HEIMAT_DATEN: join(F, 'daten'), ENGINE_DATEN: join(F, 'daten'), ENGINE_STAND_ORDNER: join(F, 'daten', 'w') } });
  const o = JSON.parse(r.stdout.trim().split('\n').at(-1));
  assert.equal(realpathSync(o.DATEN), realpathSync(E), `DATEN aus der fremden Engine: ${o.DATEN}`);
  assert.ok(!o.STAND_ORDNER.startsWith(F) && !realpathSync(join(o.STAND_ORDNER, '..', '..')).startsWith(realpathSync(F)), `STAND_ORDNER aus der fremden Engine: ${o.STAND_ORDNER}`);
});
test('F-185: laufen() gibt fremden Programmen keine ENGINE_*, PORT oder Heimat mit; { eigene: true } für den seltenen Fall', async () => {
  const skript = "console.log(JSON.stringify([process.env.ENGINE_DATEN, process.env.ENGINE_AGENT_ORDNER, process.env.ENGINE_HEIMAT, process.env.PORT]))";
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { laufen } from ${JSON.stringify(join(vorlage, 'werkzeuge', 'plattform.mjs'))}; console.log(await laufen(process.execPath, ['-e', ${JSON.stringify(skript)}])); console.log(await laufen(process.execPath, ['-e', ${JSON.stringify(skript)}], { eigene: true }));`],
    { encoding: 'utf8', env: { PATH: process.env.PATH, ENGINE_DATEN: '/fremd/daten', ENGINE_AGENT_ORDNER: '/fremd/agent', ENGINE_HEIMAT: '/fremd', PORT: '3999' } });
  const [fremd, eigen] = r.stdout.trim().split('\n').filter(Boolean).map((z) => JSON.parse(z));
  assert.deepEqual(fremd, [null, null, null, null], `fremdes Programm erbt Werte der Engine: ${JSON.stringify(fremd)}`);
  assert.deepEqual(eigen, ['/fremd/daten', '/fremd/agent', '/fremd', '3999']);
  const { chromeTemp } = await import('../werkzeuge/plattform.mjs');
  process.env.ENGINE_PROBE_F185 = '1';
  try { const e = chromeTemp(join(T, 'chrome-f185'), true).env; assert.equal(e.ENGINE_PROBE_F185, undefined, 'chromeTemp unter Windows ohne ENGINE_*'); assert.ok(e.TEMP); } finally { delete process.env.ENGINE_PROBE_F185; }
});
test('F-186: eigene Laufzeit-Namen aus engine.json → heimat.namen zählen wie ENGINE_* (Wächter und fremdeUmgebung)', () => {
  const E = kopie('f186-e', { name: 'f186-e', port: 4131, heimat: { namen: ['LOCAL_', 'EIGEN_PORT', 'PATH', 'klein'] } }), F = engine('f186-f', 4132);
  const env = { [HEIMAT]: realpathSync(F), [HEIMAT_DATEN]: join(F, 'daten'), ENGINE_ORDNER_X: join(F, 'daten'), LOCAL_ORDNER: join(F, 'daten'), LOCAL_NODE: join(F, 'node'), EIGEN_PORT: join(F, 'x'), LOCAL_DRAUSSEN: join(DRAUSSEN, 'x') };
  assert.deepEqual(fremdeWerte(env, E).namen.sort(), ['EIGEN_PORT', 'ENGINE_ORDNER_X', 'LOCAL_NODE', 'LOCAL_ORDNER'], 'Pfade in der fremden Engine fallen weg, auch unter eigenen Namen');
  // Senderseite: fremdeUmgebung() der Engine E entfernt ihre eigenen Namen (PATH und klein sind keine gültigen Einträge)
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { fremdeUmgebung } from ${JSON.stringify(join(E, 'werkzeuge', 'plattform.mjs'))}; const e = fremdeUmgebung(); console.log(JSON.stringify([e.LOCAL_ORDNER, e.EIGEN_PORT, e.ANDERS, !!e.PATH]));`],
    { encoding: 'utf8', env: { PATH: process.env.PATH, LOCAL_ORDNER: '/x', EIGEN_PORT: '1', ANDERS: 'bleibt' } });
  assert.deepEqual(JSON.parse(r.stdout.trim()), [null, null, 'bleibt', true]);
});

// Fenster-Schlüssel (werkzeuge/fenster-schluessel.mjs, werkzeuge/fenster.mjs). Die Prüfung „aus dem Fenster“ verließ
// sich auf Köpfe, die jedes Programm setzen kann (WorldWideWebEngine, Befund B-3: Origin und Sec-Fetch-Site gefälscht, Adresse zerstückelt, Rechte ohne
// Karte hochgestellt). Hier nachgestellt am echten Server mit der Ersatz-Hülle (tests/fenster-kopf.mjs): Der Schlüssel geht wie bei der Mac- und der
// Windows-Hülle über die Standardeingabe. Alles in Probe-Ordnern auf freien Ports, mit dem Ersatz-Claude; nichts geht nach außen.
//   Regeln als Funktionen: Schlüssel und Codes im Wächter, Prüfung „aus dem Fenster“, Debug-Anschluss
//   Am Server mit Hülle:   gefälschte Köpfe ohne Schlüssel geben 403 (Web-Port und Socket des Dienstes), mit Schlüssel 200; Code aus der App für den Browser
//   Am Server ohne Hülle:  ohne Terminal gibt es keinen Code, nichts gilt als „aus dem Fenster“
//   Alte Hülle:            Köpfe wie bisher, die Engine sagt „alt“
//   Hüllen und Seite:      Mac-Hülle, Windows-Hülle und index.html geben und nehmen den Schlüssel so, wie der Server ihn erwartet
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';   // Ersatz für die Leitung der Hülle
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { SCHLUESSEL, fenster, mitHuelle, nurKoepfe } from './fenster-kopf.mjs';
import { adresse } from '../werkzeuge/dienst-adresse.mjs';
import { befehlszeile } from '../werkzeuge/plattform.mjs';
import { CODE_FRIST_MS, FALSCH_MAX, SPERRE_MS, codeLesen, fensterLager, gleich, schluesselAus, zeileLesen, zufall } from '../werkzeuge/fenster-schluessel.mjs';
import { ausDemFenster, fensterKoepfe, fensterSchutz } from '../werkzeuge/fenster.mjs';
import { dateiRegeln, engineSelbst, vorsicht } from '../werkzeuge/agent-heikel.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const offen = [], ordner = [];
test.after(async () => {
  for (const k of offen) if (k.exitCode === null && !k.signalCode) { k.kill(); await new Promise((ok) => { k.once('exit', ok); setTimeout(ok, 5000); }); }
  await warte(300);
  for (const o of ordner) try { rmSync(o, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows hält manchmal noch fest */ }
});
const umgebung = (port, t, mehr = {}) => { const e = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(t, 'claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'),
  CODEX_ERSATZ_LOG: join(t, 'codex.jsonl'), AGENT_MODEL: '', ENGINE_DATEN: join(t, 'daten'), ENGINE_AGENT_ORDNER: join(t, 'agent'), ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_AGENTEN_WURZELN: join(t, 'c'),
  ENGINE_PAPIERKORB: join(t, 'korb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_LAGER_ORDNER: join(t, 'lager'),
  ENGINE_ASSETS_ORDNER: join(t, 'assets'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(t, 'notizbuecher'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'),
  ENGINE_AGENTEN_HAKEN: join(t, 'abgehakt.json'), AUFNAHMEN_ORDNER: join(t, 'aufnahmen'), ENGINE_NICHT_OEFFNEN: '1', ...mehr };
  delete e.ENGINE_CLAUDE_KONTO; delete e.ENGINE_ELTERN; delete e.ENGINE_FENSTER_LEITUNG; if (mehr.ENGINE_ELTERN) e.ENGINE_ELTERN = mehr.ENGINE_ELTERN; return e; };
// Server starten: 'huelle' = wie Mac- und Windows-Hülle, 'ohne' = node server.mjs ohne Terminal, 'alt' = alte Hülle (ENGINE_ELTERN, keine Leitung)
async function engine(art) {
  const t = mkdtempSync(join(tmpdir(), 'engine-fenster-')), port = await freierPort(), basis = `http://localhost:${port}`; ordner.push(t);
  const opt = { cwd: wurzel, stdio: ['ignore', 'ignore', 'pipe'], env: umgebung(port, t, art === 'alt' ? { ENGINE_ELTERN: String(process.pid) } : {}) };
  const k = art === 'huelle' ? mitHuelle([join(wurzel, 'server.mjs')], opt) : spawn(process.execPath, [join(wurzel, 'server.mjs')], opt); offen.push(k);
  let fehler = ''; k.stderr.setEncoding('utf8'); k.stderr.on('data', (d) => { fehler = (fehler + d).slice(-3000); });
  for (const bis = Date.now() + 20000; Date.now() < bis;) {
    if (k.exitCode !== null) throw new Error(`Engine endete beim Start: ${fehler}`);
    try { const s = await (await fetch(`${basis}/api/app/neustart`)).json(); if (s.dienst?.pid) return { t, basis, k, stand: s, fehler: () => fehler }; } catch { /* startet noch */ }
    await warte(50);
  }
  throw new Error(`Engine startet nicht: ${fehler}`);
}
const post = async (basis, pfad, kopf, o = {}) => { const r = await fetch(basis + pfad, { method: 'POST', headers: { 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o) }); return { code: r.status, fehlt: r.headers.get('x-engine-fenster'), ...(await r.json().catch(() => ({}))) }; };
// Anfrage direkt an den Socket des Agenten-Dienstes, am Web-Server vorbei (das kann jedes Programm desselben Benutzers)
const amSocket = (t, methode, pfad, kopf = {}, o = null) => new Promise((ok, nein) => {
  const r = request({ socketPath: adresse(join(t, 'agent')), path: pfad, method: methode, agent: false, timeout: 5000, headers: { 'Content-Type': 'application/json', ...kopf } }, (a) => {
    let text = ''; a.setEncoding('utf8'); a.on('data', (d) => { text += d; if (a.headers['content-type']?.includes('event-stream')) { r.destroy(); ok({ code: a.statusCode, kopf: a.headers }); } });
    a.on('end', () => { let j = {}; try { j = JSON.parse(text); } catch { /* kein JSON */ } ok({ code: a.statusCode, kopf: a.headers, ...j }); });
  });
  r.on('timeout', () => r.destroy(new Error('Zeitlimit'))); r.on('error', nein); r.end(o ? JSON.stringify(o) : undefined);
});

const EINST = { agent: { modell: null } };   // gültiger Körper: Vorgabe des Modells zurücksetzen

// ── Regeln als Funktionen ──
test('Schlüssel und Codes im Wächter: Code gilt einmal, falsche Versuche sperren, Code der App läuft ab, im Terminal nur mit Terminal (F-149)', () => {
  let zeit = 1e9; const jetzt = () => zeit;
  let aus = '', ausRohr = ''; const tty = { isTTY: true, write: (x) => { aus += x; } }, rohr = { isTTY: false, write: (x) => { ausRohr += x; } };
  // ohne Hülle mit Terminal: ein Code steht im Terminal
  const l = fensterLager({ terminal: tty, jetzt });
  assert.equal(l.art, 'code'); assert.equal(l.schluessel().length, 0);
  const code = /Code ([A-Z2-9]{4}-[A-Z2-9]{4})/.exec(aus)?.[1]; assert.ok(code, 'Code im Terminal');
  assert.equal(l.koppeln('AAAA-AAAA').code, 403, 'falscher Code');
  const s = l.koppeln(` ${code.toLowerCase().replace('-', ' ')} `).schluessel;   // Kleinbuchstaben und Leerzeichen stören nicht
  assert.ok(s && l.gilt(s), 'richtiger Code gibt einen Schlüssel, der gilt'); assert.notEqual(s, l.intern);
  assert.equal(l.koppeln(code).code, 403, 'derselbe Code gilt kein zweites Mal');
  assert.equal(l.offen(), 1); assert.equal(aus.match(/Code [A-Z2-9]{4}-[A-Z2-9]{4}/g).length, 2, 'für das nächste Fenster steht ein neuer Code im Terminal');
  assert.ok(!l.gilt('falsch') && !l.gilt('') && !l.gilt(l.intern), 'weder Unsinn noch das interne Geheimnis gilt als Fenster-Schlüssel');
  // falsche Versuche: nach FALSCH_MAX ruht das Koppeln, auch der richtige Code geht dann nicht
  const l2 = fensterLager({ huelle: 'h'.repeat(43), jetzt }), c2 = l2.neuerCode();
  for (let i = 0; i < FALSCH_MAX; i++) assert.equal(l2.koppeln('ZZZZ-ZZZZ').code, 403);
  assert.equal(l2.koppeln(c2).code, 429, 'gesperrt'); zeit += SPERRE_MS + 1;
  assert.ok(l2.koppeln(c2).schluessel, 'nach der Sperre geht der richtige Code');
  // Code aus der App läuft ab
  const c3 = l2.neuerCode(); zeit += CODE_FRIST_MS + 1; assert.equal(l2.koppeln(c3).code, 403, 'abgelaufen');
  // Hülle: ihr Schlüssel gilt, im Terminal steht nichts; ohne Terminal (Rohr) nie ein Code; alte Hülle heißt „alt“
  assert.equal(l2.art, 'huelle'); assert.ok(l2.gilt('h'.repeat(43)));
  const l3 = fensterLager({ terminal: rohr, jetzt }); assert.equal(l3.offen(), 0, 'ohne Terminal kein Code'); assert.equal(ausRohr, '', 'und nichts in der Ausgabe');
  assert.match(l3.koppeln('AAAA-AAAA').fehler, /keinen Code/);
  assert.equal(fensterLager({ alt: true }).art, 'alt');
  assert.equal(codeLesen('ab-cd 2345'), 'ABCD2345'); assert.ok(gleich('a', 'a') && !gleich('a', 'b') && !gleich('', '') && !gleich(undefined, undefined));
  assert.notEqual(zufall(), zufall()); assert.ok(zufall().length >= 43);
});

test('Leitung der Hülle: erste Zeile, auch mit Bytemarke davor (Windows); ohne Zeile leer; Frist statt Hängen (F-149)', async () => {
  const s = zufall(), a = new PassThrough(); a.end(`﻿${s}\r\nmehr\n`);
  assert.equal(schluesselAus(await zeileLesen(a, 1000)), s);
  const b = new PassThrough(); b.end(''); assert.equal(schluesselAus(await zeileLesen(b, 1000)), '');
  const c = new PassThrough(), t0 = Date.now(); assert.equal(await zeileLesen(c, 150), ''); assert.ok(Date.now() - t0 < 2000, 'wartet nicht ewig');
  assert.equal(schluesselAus('kurz'), ''); assert.equal(schluesselAus(null), '');
});

test('Prüfung „aus dem Fenster“: Köpfe allein reichen nicht, ohne Angabe gilt nichts, alte Hülle nur Köpfe (F-149)', () => {
  const anfrage = (kopf) => ({ headers: { host: 'localhost:3100', origin: 'http://localhost:3100', 'sec-fetch-site': 'same-origin', ...kopf } });
  assert.ok(fensterKoepfe(anfrage({})));
  try {
    fensterSchutz();   // wie ein Prozess, der nichts gesagt hat
    assert.equal(ausDemFenster(anfrage({ 'x-engine-fenster': 'irgendwas' })), false, 'ohne Angabe: zu');
    fensterSchutz({ streng: true, gilt: (x) => gleich(x, 'richtig-richtig-richtig-richtig-12') });
    assert.equal(ausDemFenster(anfrage({})), false, 'gefälschte Köpfe ohne Schlüssel');
    assert.equal(ausDemFenster(anfrage({ 'x-engine-fenster': 'falsch' })), false);
    assert.equal(ausDemFenster(anfrage({ 'x-engine-fenster': ['richtig-richtig-richtig-richtig-12', 'x'] })), false, 'doppelter Kopf');
    assert.equal(ausDemFenster(anfrage({ 'x-engine-fenster': 'richtig-richtig-richtig-richtig-12' })), true);
    assert.equal(ausDemFenster({ headers: { host: 'localhost:3100', 'x-engine-fenster': 'richtig-richtig-richtig-richtig-12' } }), false, 'Schlüssel ohne die Köpfe der Seite');
    fensterSchutz({ streng: false });
    assert.equal(ausDemFenster(anfrage({})), true, 'alte Hülle: Köpfe wie bisher');
  } finally { fensterSchutz(); }
});

test('Debug-Anschluss: SIGUSR1 öffnet ihn in einem Prozess mit debugZu() nicht, ohne debugZu() schon (F-149)', { skip: process.platform === 'win32' ? 'SIGUSR1 gibt es unter Windows nicht' : false }, async () => {
  const modul = JSON.stringify(join(wurzel, 'werkzeuge', 'fenster-schluessel.mjs'));
  const lauf = (mit) => new Promise((ok) => {
    const code = `import inspector from 'node:inspector'; ${mit ? `const { debugZu } = await import(${modul}); await debugZu();` : ''} console.log('bereit'); process.stdin.on('data', () => { console.log(inspector.url() ? 'offen' : 'zu'); process.exit(0); });`;
    // --inspect-port=0: Ein Anschluss, der doch aufgeht, nimmt einen freien Port (9229 kann am Rechner belegt sein)
    const k = spawn(process.execPath, ['--inspect-port=0', '--input-type=module', '-e', code], { stdio: ['pipe', 'pipe', 'ignore'] }); let aus = '';
    k.stdout.setEncoding('utf8'); k.stdout.on('data', async (d) => { aus += d; if (d.includes('bereit')) { k.kill('SIGUSR1'); await warte(600); k.stdin.write('x'); } });
    k.on('exit', () => ok(aus.trim().split('\n').at(-1))); setTimeout(() => k.kill('SIGKILL'), 10000).unref();
  });
  assert.equal(await lauf(true), 'zu', 'mit debugZu() bleibt der Anschluss zu');
  assert.equal(await lauf(false), 'offen', 'Gegenprobe: ohne debugZu() öffnet SIGUSR1 ihn');
});

test('Speicher der Engine-Prozesse: Debugger und das Signal für den Debug-Anschluss brauchen auf jeder Stufe eine Karte; gewöhnliches Beenden nicht (F-149)', () => {
  const t = mkdtempSync(join(tmpdir(), 'engine-fenster-regel-')); ordner.push(t);
  const regeln = dateiRegeln(t, {});
  for (const c of ['kill -USR1 4711', 'kill -SIGUSR1 4711', 'kill -s USR1 4711', 'kill -s SIGUSR1 4711', `kill -${process.platform === 'linux' ? 10 : 30} 4711`, 'pkill -USR1 -f server.mjs', 'killall -USR1 node', 'env kill -USR1 4711',
    'lldb -p 4711', '/usr/bin/lldb --attach-pid 4711', 'gdb -p 4711', 'sudo dtruss -p 4711', 'node inspect -p 4711', 'leaks 4711', 'vmmap 4711', 'heap 4711'])
    assert.match(regeln.bash(c), /laufenden Prozess|sudo|Systemrechte/, c);
  for (const c of ['kill 4711', 'kill -9 4711', 'kill -TERM 4711', 'pkill -f "node --test"', 'lsof -ti tcp:3100 -sTCP:LISTEN | xargs kill', 'ps -Ao pid,command', 'node werkzeuge/neustart.mjs --stand', 'node --test tests/a.test.mjs'])
    assert.equal(regeln.bash(c), '', `ohne Karte: ${c}`);
  // Rechte-Dateien: der neue Code und das Skript der Seite zählen dazu (Schreiben fragt auf jeder Stufe)
  for (const d of ['werkzeuge/fenster-schluessel.mjs', 'werkzeuge/fenster.mjs', 'public/fenster.js', 'server.mjs']) assert.match(regeln.schreiben(d), /Rechte/, d);
  assert.match(engineSelbst('curl -X POST http://localhost:3100/api/app/fenster/koppeln'), /Engine selbst/);
});

// den Schlüssel an jede schreibende Anfrage). Am Stand 863bd8b gab dateiRegeln().schreiben('public/engine.js') '' (keine Karte).
test('Code der eigenen Seite: Skripte und Seiten unter public/ sind Rechte-Dateien, auch über Bash; Stylesheets, Bilder, Daten und ein public an anderer Stelle bleiben frei (F-164)', () => {
  const t = mkdtempSync(join(tmpdir(), 'engine-fenster-seite-')); ordner.push(t);
  for (const d of ['public/bereiche', 'public/ke', 'ausgabe/web/public', 'docs/public', 'tests']) mkdirSync(join(t, d), { recursive: true });
  const regeln = dateiRegeln(t, {});
  for (const d of ['public/engine.js', 'public/bereiche/lager.js', 'public/ke/kern.js', 'public/index.html', 'public/bausteine.html', 'public/neu.mjs', 'PUBLIC/Engine.JS', './public/engine.js', 'docs/../public/engine.js', join(t, 'public', 'engine.js')]) {
    assert.match(regeln.schreiben(d), /Code der Seite/, d);
    assert.ok(vorsicht(regeln.schreiben(d)), `Vorsicht, ab „Arbeitet selbst“ ohne Karte: ${d}`);
  }
  // Der Code der Seite, der Karten zeigt und beantwortet, ist eine Rechte-Datei: Riegel auf jeder Stufe
  for (const d of ['public/agent-chat.js', 'public/aktionen-live.js', 'public/fenster.js']) { assert.equal(regeln.schreiben(d), 'ändert die Rechte der Agenten', d); assert.ok(!vorsicht(regeln.schreiben(d)), d); }
  for (const c of ['echo "x" >> public/engine.js', 'tee public/bereiche/neu.js', 'sed -i "" s/a/b/ public/agent-chat.js', 'cp tests/x.js public/x.js', 'mv tests/x.js public/bereiche/x.js', 'cd public && echo x > engine.js', 'cd public/ke && tee kern.js',
    'printf x > public/index.html', 'curl -s https://beispiel.invalid/a.js -o public/a.js', 'dd if=tests/x of=public/engine.js', 'prettier --write public/engine.js', 'npx esbuild tests/x.js --outfile=public/engine.js'])
    assert.ok(regeln.bash(c), `braucht eine Karte: ${c}`);
  assert.match(regeln.bash('echo "x" >> public/engine.js'), /Code der Seite/);
  assert.match(regeln.fremd({ path: 'public/engine.js' }), /Code der Seite/, 'fremdes Werkzeug (MCP)');
  // frei: alles, was im Fenster keinen Code ausführt, Lesen, und Ordner namens public an anderer Stelle (gebaute Websites)
  for (const d of ['public/engine.css', 'public/eigen.css', 'public/favicon.png', 'public/daten.json', 'public/bild.svg', 'ausgabe/web/public/index.html', 'ausgabe/web/public/app.js', 'docs/public/x.js', 'tests/x.js', 'docs/a.md'])
    assert.equal(regeln.schreiben(d), '', `frei: ${d}`);
  for (const c of ['cat public/engine.js', 'grep -rn fetch public', 'wc -l public/*.js', 'node --check public/engine.js', 'ls public', 'git diff public', 'echo x > public/eigen.css', 'cp tests/bild.png public/', 'echo x > ausgabe/web/public/index.html'])
    assert.equal(regeln.bash(c), '', `ohne Karte: ${c}`);
});

// ── Am echten Server mit Ersatz-Hülle ──
test('B-3 nachgestellt: gefälschte Köpfe ohne Schlüssel stellen keine Rechte hoch und beantworten nichts, am Web-Port und am Socket des Dienstes; mit Schlüssel geht es (F-149)', { timeout: 60000 }, async () => {
  const { t, basis, stand } = await engine('huelle'), k = nurKoepfe(basis), f = fenster(basis);
  assert.equal(stand.fenster?.art, 'huelle');
  // Gespräch bei „Fragen“ anlegen (das darf jede Seite), dann der Weg aus B-3: Stufe hochstellen mit gesetztem Origin und Sec-Fetch-Site
  const { id } = await post(basis, '/api/app/agent/neu', k, { modus: 'fragen' }); assert.ok(id);
  const hoch = await post(basis, `/api/app/agent/${id}/modus`, k, { modus: 'alles' });
  assert.equal(hoch.code, 403, 'Rechte hochstellen ohne Schlüssel'); assert.equal(hoch.fehlt, 'fehlt', 'die Antwort sagt der Seite, dass nur der Schlüssel fehlt');
  for (const [pfad, o] of [['/api/app/agent/neu', { modus: 'alles' }], ['/api/app/agent/neu', { modus: 'selbst' }], [`/api/app/agent/${id}/antwort`, { frage: 'x', erlaubt: true }], [`/api/app/agent/${id}/plan`, { plan: false }],
    ['/api/app/einstellungen', { agent: { modus: 'alles' } }], ['/api/app/fragen/x/antwort', { wahl: 'a' }], ['/api/app/lager/neu', { titel: 'x' }], ['/api/app/assets/oeffnen', {}]]) {
    assert.equal((await post(basis, pfad, k, o)).code, 403, `${pfad} ohne Schlüssel`);
    assert.equal((await post(basis, pfad, { ...k, 'X-Engine-Fenster': 'geraten-geraten-geraten-geraten-1234' }, o)).code, 403, `${pfad} mit geratenem Schlüssel`);
    assert.equal((await post(basis, pfad, { 'X-Engine-Fenster': SCHLUESSEL }, o)).code, 403, `${pfad} mit Schlüssel, aber ohne die Köpfe der Seite`);
  }
  // Am Web-Server vorbei: der Socket des Dienstes. Dort gilt nicht einmal der Schlüssel des Fensters, nur das interne Geheimnis des Wächters.
  const host = { Host: new URL(basis).host, ...k };
  assert.equal((await amSocket(t, 'POST', `/api/app/agent/${id}/modus`, host, { modus: 'alles' })).code, 403, 'Socket: gefälschte Köpfe');
  assert.equal((await amSocket(t, 'POST', `/api/app/agent/${id}/modus`, { ...host, 'X-Engine-Fenster': SCHLUESSEL }, { modus: 'alles' })).code, 403, 'Socket: Schlüssel des Fensters');
  assert.equal((await amSocket(t, 'POST', '/api/app/agent/neu', host, { modus: 'alles' })).code, 403, 'Socket: Gespräch mit allen Rechten');
  const fremd = await amSocket(t, 'GET', '/dienst/anmelden', host); assert.equal(fremd.code, 403, 'Socket: als Wächter anmelden'); assert.equal(fremd.kopf['x-dienst'], 'fremd');
  assert.equal((await amSocket(t, 'POST', '/dienst/sanft-neu', host)).code, 403, 'Socket: Dienst neu starten');
  assert.equal((await post(basis, `/api/app/agent/${id}/modus`, f, { modus: 'alles' })).code, 200, 'mit Schlüssel: Rechte ändern');
  assert.equal((await post(basis, '/api/app/agent/neu', f, { modus: 'selbst' })).code, 200, 'mit Schlüssel: Gespräch mit mehr Rechten');
  const e = await post(basis, '/api/app/einstellungen', f, EINST); assert.equal(e.code, 200, 'mit Schlüssel: Einstellungen'); assert.equal(e.fehlt, null);
  // Auskunft: schutz und ob der Schlüssel dieser Anfrage stimmt, nie ein Schlüssel
  const ohne = await (await fetch(`${basis}/api/app/fenster`)).json(), mit = await (await fetch(`${basis}/api/app/fenster`, { headers: f })).json();
  assert.deepEqual(ohne, { schutz: 'huelle', frei: false }); assert.deepEqual(mit, { schutz: 'huelle', frei: true });
});

test('Code für den Browser: nur das Fenster der Hülle bekommt einen, er gilt einmal und gibt dem Browser einen eigenen Schlüssel (F-149)', { timeout: 60000 }, async () => {
  const { basis } = await engine('huelle'), k = nurKoepfe(basis);
  assert.equal((await post(basis, '/api/app/fenster/code', k)).code, 403, 'ohne Schlüssel kein Code');
  assert.equal((await post(basis, '/api/app/fenster/koppeln', k, { code: 'AAAA-AAAA' })).code, 403, 'geratener Code');
  // so fragt die Hülle: ohne Browser-Köpfe, nur mit ihrem Schlüssel
  const antwort = await (await fetch(`${basis}/api/app/fenster/code`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Engine-Fenster': SCHLUESSEL }, body: '{}' })).json();
  assert.match(antwort.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await post(basis, '/api/app/fenster/koppeln', {}, { code: antwort.code })).code, 403, 'Koppeln nur von der Seite der Engine (Programm ohne Origin)');
  const paar = await post(basis, '/api/app/fenster/koppeln', k, { code: antwort.code });
  assert.equal(paar.code, 200); assert.ok(paar.schluessel && paar.schluessel !== SCHLUESSEL, 'eigener Schlüssel für den Browser');
  assert.equal((await post(basis, '/api/app/fenster/koppeln', k, { code: antwort.code })).code, 403, 'derselbe Code kein zweites Mal');
  const browser = { ...k, 'X-Engine-Fenster': paar.schluessel };
  assert.equal((await post(basis, '/api/app/einstellungen', browser, EINST)).code, 200, 'der Browser ist freigeschaltet');
  assert.equal((await post(basis, '/api/app/agent/neu', browser, { modus: 'alles' })).code, 200, 'auch beim Agenten-Dienst (der Web-Server bürgt)');
  // nach einem Neustart des Web-Servers gelten beide Schlüssel weiter (sie liegen im Wächter)
  assert.equal((await post(basis, '/api/app/neustart', k, {})).code, 200);
  assert.equal((await post(basis, '/api/app/einstellungen', browser, EINST)).code, 200, 'Browser nach Web-Neustart');
  assert.equal((await post(basis, '/api/app/einstellungen', fenster(basis), EINST)).code, 200, 'Fenster der Hülle nach Web-Neustart');
});

test('Der Schlüssel steht nirgends: nicht in den Befehlszeilen der Prozesse, nicht in den Ordnern der Engine, im Code nie in einer Umgebung (F-149)', { timeout: 60000 }, async () => {
  const { t, basis, stand } = await engine('huelle'), f = fenster(basis);
  const paar = await post(basis, '/api/app/agent/neu', f, { modus: 'alles' }); assert.equal(paar.code, 200);
  await post(basis, `/api/app/agent/${paar.id}/senden`, f, { text: 'Hallo DAUER 0' });   // legt die Gesprächsdatei an und startet einen Agenten-Prozess
  for (const bis = Date.now() + 8000; Date.now() < bis && !existsSync(join(t, 'agent', `${paar.id}.json`));) await warte(50);
  const dateien = (o) => (existsSync(o) ? readdirSync(o, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dateien(join(o, e.name)) : e.isFile() ? [join(o, e.name)] : [])) : []);
  const funde = dateien(t).filter((d) => statSync(d).size < 5e6 && readFileSync(d).includes(SCHLUESSEL));
  assert.deepEqual(funde, [], 'keine Datei der Engine enthält den Schlüssel (Gespräche, Protokolle, Einstellungen, Umgebung des Ersatz-Agenten)');
  // Befehlszeilen von Wächter, Web-Server und Dienst (über werkzeuge/plattform.mjs, auch unter Windows)
  for (const pid of [stand.waechter.pid, stand.web.pid, stand.dienst.pid]) {
    const zeile = befehlszeile(pid); assert.ok(zeile, `Befehlszeile von ${pid}`);
    assert.ok(!zeile.includes(SCHLUESSEL), 'der Schlüssel steht in keiner Befehlszeile');
  }
  // Umgebung: Kein Prozess der Engine legt ein Geheimnis in die Umgebung eines Kindes. Der Quelltext nennt in env-Angaben nur das Kennzeichen der Leitung.
  // (Die Umgebung der laufenden Prozesse ist einmal von Hand gemessen: docs/messungen/vorlage-987-b.md im Baukasten.)
  for (const d of ['server.mjs', 'werkzeuge/web.mjs', 'werkzeuge/agent-dienst.mjs', 'werkzeuge/fenster-schluessel.mjs', 'werkzeuge/fenster.mjs']) {
    const q = readFileSync(join(wurzel, d), 'utf8');
    assert.ok(!/process\.env\.[A-Z_]+\s*=\s*[^;\n]*(intern|INTERN|HUELLE|schluessel\b)/.test(q), `${d}: kein Geheimnis in process.env`);
    for (const m of q.matchAll(/env:\s*\{[^}]*\}|cluster\.fork\(\{[^}]*\}/g)) assert.ok(!/intern|INTERN|HUELLE|schluessel\(/.test(m[0]), `${d}: kein Geheimnis in der Umgebung eines Kindes (${m[0].slice(0, 60)})`);
  }
});

test('Ohne Hülle und ohne Terminal (Probe-Server, Prüfungen, Agenten): kein Code, nichts gilt als „aus dem Fenster“ (F-149)', { timeout: 60000 }, async () => {
  const { basis, stand } = await engine('ohne'), k = nurKoepfe(basis);
  assert.equal(stand.fenster?.art, 'code');
  assert.equal((await post(basis, '/api/app/agent/neu', k, { modus: 'alles' })).code, 403);
  assert.equal((await post(basis, '/api/app/einstellungen', k, EINST)).code, 403);
  assert.equal((await post(basis, '/api/app/einstellungen', fenster(basis), EINST)).code, 403, 'ein Schlüssel, den dieser Server nie bekam');
  const paar = await post(basis, '/api/app/fenster/koppeln', k, { code: 'AAAA-AAAA' }); assert.equal(paar.code, 403); assert.match(paar.fehler, /keinen Code/);
  assert.equal((await post(basis, '/api/app/agent/neu', k, { modus: 'fragen' })).code, 200, 'ein Gespräch bei „Fragen“ geht weiter ohne Fenster (Prüfungen, Werkzeuge)');
  assert.equal((await post(basis, '/api/app/neustart', {}, {})).code, 200, 'der Neustart für Agenten geht weiter ohne Fenster');
});

test('Alte Hülle (startet mit ENGINE_ELTERN, kennt die Leitung nicht): Köpfe wie bisher, die Engine sagt „alt“ und nennt den Grund (F-149)', { timeout: 60000 }, async () => {
  const { basis, stand, fehler } = await engine('alt'), k = nurKoepfe(basis);
  assert.equal(stand.fenster?.art, 'alt');
  assert.deepEqual(await (await fetch(`${basis}/api/app/fenster`)).json(), { schutz: 'alt', frei: true });
  assert.equal((await post(basis, '/api/app/einstellungen', k, EINST)).code, 200, 'wie vor F-149');
  assert.equal((await post(basis, '/api/app/agent/neu', k, { modus: 'alles' })).code, 200);
  assert.equal((await post(basis, '/api/app/agent/neu', {}, { modus: 'alles' })).code, 403, 'ohne die Köpfe weiter nicht (F-075)');
  assert.equal((await post(basis, '/api/app/fenster/koppeln', k, { code: 'AAAA-AAAA' })).code, 409, 'kein Code nötig');
  assert.match(fehler(), /neu bauen/, 'der Wächter sagt, dass die App neu gebaut werden muss');
});

// ── Hüllen und Seite: Sie müssen den Schlüssel so geben, wie der Server ihn erwartet. Fehlt ein Teil, ginge in der App keine Karte mehr. ──
test('Mac-Hülle, Windows-Hülle und Seite: Schlüssel über die Standardeingabe, ans Fenster nur für die eigene Seite /app/, die Seite hängt ihn an (F-149)', () => {
  const lies = (...p) => (existsSync(join(wurzel, ...p)) ? readFileSync(join(wurzel, ...p), 'utf8') : null);
  const bedingung = /window\.top === window && self\.origin === '[^']+' && location\.pathname\.indexOf\('\/app\/'\) === 0\) window\.__engineFenster = /;
  const swift = lies('app', 'Sources', 'Engine', 'main.swift');
  if (swift !== null) {
    assert.match(swift, /SecRandomCopyBytes/, 'Schlüssel aus dem Zufall des Systems');
    assert.match(swift, /env\["ENGINE_FENSTER_LEITUNG"\] = "1"/); assert.match(swift, /p\.standardInput = leitung/); assert.match(swift, /fileHandleForWriting\.write\(contentsOf:/);
    assert.match(swift, /WKUserScript\(source: quelle, injectionTime: \.atDocumentStart, forMainFrameOnly: true\)/, 'nur der Hauptrahmen, vor der Seite');
    assert.match(swift, bedingung, 'nur eigene Herkunft und /app/');
    assert.ok(!/env\[[^\]]*\] = fensterSchluessel|arguments = \[[^\]]*fensterSchluessel|write\(to:[^\n]*fensterSchluessel/.test(swift), 'nie in Umgebung, Befehlszeile oder Datei');
  }
  const cs = lies('windows', 'huelle.cs');
  if (cs !== null) {
    assert.match(cs, /RNGCryptoServiceProvider/); assert.match(cs, /RedirectStandardInput = true/); assert.match(cs, /EnvironmentVariables\["ENGINE_FENSTER_LEITUNG"\] = "1"/);
    assert.match(cs, /StandardInput\.WriteLine\(s\)/); assert.match(cs, /AddScriptToExecuteOnDocumentCreatedAsync\(fensterSkript\)/); assert.match(cs, bedingung);
    assert.ok(!/EnvironmentVariables\[[^\]]*\] = fensterSchluessel|Log\([^\n]*fensterSchluessel/.test(cs), 'nie in Umgebung oder Protokoll');
  }
  const seite = lies('public', 'index.html'), skript = lies('public', 'fenster.js');
  assert.ok(skript, 'public/fenster.js fehlt');
  assert.ok(seite.indexOf('<script src="fenster.js"></script>') > 0 && seite.indexOf('<script src="fenster.js"></script>') < seite.indexOf('type="module"'), 'fenster.js lädt vor allen Modulen');
  assert.match(skript, /delete window\.__engineFenster/, 'die Seite entfernt den Schlüssel aus dem Fenster-Objekt');
  assert.match(skript, /kopf\.set\(KOPF, schluessel\)/); assert.match(skript, /=== location\.origin/, 'nur an die eigene Engine');
});

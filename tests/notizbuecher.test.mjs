// Notizbücher: Format der Dateien, Stand gegen gleichzeitiges Schreiben, Sperre zwischen Server und Befehl, sichere Wege,
// Suche, Übernahme eines Kurses (Text Zeichen für Zeichen, SHA-256), Befehl für Agenten, Schnittstellen nur von der eigenen Seite.
// Alles in Temp-Ordnern (ENGINE_NOTIZBUECHER_ORDNER, ENGINE_LERNEN_ORDNER), nichts Echtes wird berührt; die Kurs-Beispiele aus tests/beispiele/ nur gelesen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), BEFEHL = join(wurzel, 'werkzeuge', 'notizbuecher.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'notizbuecher-')), ORD = join(tmp, 'nb'), korb = join(tmp, 'korb');
Object.assign(process.env, { ENGINE_NOTIZBUECHER_ORDNER: ORD, ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'), ENGINE_PAPIERKORB: korb, ENGINE_NICHT_OEFFNEN: '1' });
const N = await import('../werkzeuge/notizbuecher.mjs');
const T = await import('../public/notiz-text.js');
const befehl = (args, input) => spawnSync(process.execPath, [BEFEHL, ...args], { encoding: 'utf8', input, env: process.env });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

test('Datei: kurzer Kopf mit angelegt und geaendert, Text Zeichen für Zeichen, Titel und Vorschau', () => {
  const b = N.buchNeu('Prüfbuch Eins'); assert.equal(b.buch.id, 'pruefbuch-eins');
  assert.equal(N.buchNeu('prüfbuch eins').code, 409, 'gleicher Name zweimal');
  const text = '## Alpha Messung\nWiderstand **4,7 kΩ** gemessen\n- [ ] nachmessen\n---\nEnde';
  const r = N.notizSchreiben('pruefbuch-eins', null, `${text}  \r\n\n`, { basis: null });
  assert.ok(r.ok && r.neu); assert.match(r.notiz.id, /^notiz-\d{4}-\d{2}-\d{2}-\d{6}$/);
  const roh = readFileSync(join(ORD, 'pruefbuch-eins', `${r.notiz.id}.md`), 'utf8');
  assert.match(roh, /^---\nangelegt: \d{4}-\d\d-\d\dT[\d:.]+Z\ngeaendert: \d{4}-\d\d-\d\dT[\d:.]+Z\n---\n## Alpha Messung\n/);
  assert.ok(roh.endsWith('Ende\n'), 'Leerraum am Ende weg, eine Zeile Schluss');
  const n = N.notizLesen('pruefbuch-eins', r.notiz.id);
  assert.equal(n.text, text); assert.equal(N.sha256(n.text), N.sha256(text)); assert.equal(n.stand, r.notiz.stand);
  assert.equal(T.titelVon(n.text), 'Alpha Messung'); assert.equal(T.vorschauVon(n.text), 'Widerstand 4,7 kΩ gemessen nachmessen Ende', 'Linie zählt nicht als Text');
  assert.equal(T.vorschauVon('# T\n| a | b |\n| --- | --- |\n| 1 | 2 |'), 'a · b 1 · 2', 'Tabelle ohne Striche');
  assert.deepEqual(JSON.parse(readFileSync(join(ORD, 'pruefbuch-eins', 'notizbuch.json'), 'utf8')), { titel: 'Prüfbuch Eins', reihenfolge: [r.notiz.id] });
  // Kopf lesen: ohne Kopf, Text beginnt selbst mit einer Linie
  assert.deepEqual(N.zerlegen('Nur Text\n'), { kopf: {}, text: 'Nur Text' });
  assert.deepEqual(N.zerlegen('---\nangelegt: a\n---\n---\nunter der Linie\n'), { kopf: { angelegt: 'a' }, text: '---\nunter der Linie' });
  assert.deepEqual(N.zerlegen('---\nkein Kopf\n---\nText'), { kopf: {}, text: '---\nkein Kopf\n---\nText' });
});

test('Stand: veraltete Fassung gibt 409 mit der neuen, Gleiches schreibt nichts, leere Notiz geht nur leer weg', async () => {
  N.buchNeu('Standbuch');
  const a = N.notizSchreiben('standbuch', null, '## Stand\neins', { basis: null }).notiz;
  const agent = N.notizAnhaengen('standbuch', a.id, 'vom Agenten'); assert.ok(agent.ok);
  const alt = N.notizSchreiben('standbuch', a.id, '## Stand\neins und Nutzer', { basis: a.stand });
  assert.equal(alt.code, 409); assert.equal(alt.aktuell.text, '## Stand\neins\n\nvom Agenten'); assert.equal(alt.aktuell.stand, agent.notiz.stand);
  assert.equal(N.notizLesen('standbuch', a.id).text, '## Stand\neins\n\nvom Agenten', 'nichts überschrieben');
  const neu = N.notizSchreiben('standbuch', a.id, '## Stand\neins und Nutzer\n\nvom Agenten', { basis: agent.notiz.stand }); assert.ok(neu.ok);
  await warte(5);
  const gleich = N.notizSchreiben('standbuch', a.id, '## Stand\neins und Nutzer\n\nvom Agenten', { basis: neu.notiz.stand });
  assert.equal(gleich.notiz.geaendert, neu.notiz.geaendert, 'gleicher Text: Zeit bleibt'); assert.equal(gleich.notiz.stand, neu.notiz.stand);
  assert.equal(N.notizSchreiben('standbuch', 'gibts-nicht', 'x', { basis: 'abc' }).code, 410, 'Notiz inzwischen weg');
  assert.equal(N.leereEntfernen('standbuch', a.id, neu.notiz.stand).code, 409, 'nicht leer: bleibt');
  const leer = N.notizSchreiben('standbuch', a.id, '', { basis: neu.notiz.stand }); assert.ok(leer.ok);
  assert.equal(N.leereEntfernen('standbuch', a.id, 'veraltet').code, 409, 'Stand veraltet: bleibt');
  assert.ok(N.leereEntfernen('standbuch', a.id, leer.notiz.stand).ok); assert.equal(N.notizLesen('standbuch', a.id), null);
  assert.deepEqual(JSON.parse(readFileSync(join(ORD, 'standbuch', 'notizbuch.json'), 'utf8')).reihenfolge, []);
});

test('Sperre: Befehl und Server schreiben nacheinander; liegen gebliebene Sperre (älter als 10 s) zählt nicht', async () => {
  N.buchNeu('Sperrbuch');
  const a = N.notizSchreiben('sperrbuch', null, '## Sperre', { basis: null }).notiz, sperre = join(ORD, 'sperrbuch', `.${a.id}.md.sperre`);
  writeFileSync(sperre, '');   // jemand schreibt gerade
  const t0 = Date.now(), k = spawn(process.execPath, [BEFEHL, 'anhaengen', 'sperrbuch', a.id, 'nach der Sperre'], { env: process.env, stdio: 'ignore' });
  const fertig = new Promise((r) => k.on('exit', (code) => r({ code, ms: Date.now() - t0 })));
  await warte(600);
  assert.equal(N.notizLesen('sperrbuch', a.id).text, '## Sperre', 'wartet, solange gesperrt');
  rmSync(sperre);
  const e = await fertig; assert.equal(e.code, 0); assert.ok(e.ms >= 600, `schrieb erst nach der Sperre (${e.ms} ms)`);
  assert.equal(N.notizLesen('sperrbuch', a.id).text, '## Sperre\n\nnach der Sperre');
  writeFileSync(sperre, ''); const alt = (Date.now() - 20000) / 1000; utimesSync(sperre, alt, alt);
  assert.ok(N.notizAnhaengen('sperrbuch', a.id, 'trotz alter Sperre').ok); assert.ok(!existsSync(sperre), 'aufgeräumt');
  assert.ok(!readdirSync(join(ORD, 'sperrbuch')).some((f) => f.endsWith('.neu')), 'keine halben Dateien');
});

test('Wege: nur unterhalb der Notizbücher, Anhänge nur Bilder und PDF', () => {
  N.buchNeu('Wegbuch'); writeFileSync(join(tmp, 'geheim.md'), 'geheim');
  assert.equal(N.buchOrt('../nb'), null); assert.equal(N.buchOrt('Wegbuch'), null, 'nur Kleinbuchstaben'); assert.equal(N.notizLesen('wegbuch', '../../geheim'), null);
  assert.equal(N.notizSchreiben('wegbuch', '../x', 'x').code, 400); assert.equal(N.notizSchreiben('../wegbuch', null, 'x').code, 404);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]), r = N.anhangSpeichern('wegbuch', 'Tafel Bild.png', png);
  assert.deepEqual([r.pfad, r.titel], ['anhaenge/Tafel_Bild.png', 'Tafel Bild']);
  assert.equal(N.anhangSpeichern('wegbuch', 'Tafel Bild.png', png).pfad, 'anhaenge/Tafel_Bild.png', 'gleiche Datei: keine Kopie');
  assert.ok(N.anhangPfad('wegbuch', 'anhaenge/Tafel_Bild.png')); assert.ok(N.anhangPfad('wegbuch', 'anhaenge%2FTafel_Bild.png'));
  for (const p of ['anhaenge/../notizbuch.json', 'anhaenge/..%2F..%2Fgeheim.md', '../geheim.md', 'anhaenge/.x.png', '/etc/hosts', 'anhaenge/a/b.png']) assert.equal(N.anhangPfad('wegbuch', p), null, p);
  assert.equal(N.anhangSpeichern('wegbuch', 'x.pdf', png).code, 400, 'kein PDF'); assert.equal(N.anhangSpeichern('wegbuch', 'x.svg', png).code, 400);
});

test('Suche: Titel und Text, Groß/klein und Akzente egal, alle Worte, Ausschnitt mit Marken', () => {
  N.buchNeu('Suchbuch');
  N.notizSchreiben('suchbuch', null, '## Gewichte verändern\nTask-Vektoren und **Kopier-Köpfe** im Netz', { basis: null });
  N.notizSchreiben('suchbuch', null, '## Kopf\nnur im Titel', { basis: null });
  const t = N.suchen('KOPIER'); assert.deepEqual(t.map((x) => x.titel), ['Gewichte verändern']);
  assert.match(t[0].ausschnitt, /Kopier-Köpfe/); const [a, b] = t[0].marken[0]; assert.equal(t[0].ausschnitt.slice(a, b), 'Kopier');
  assert.deepEqual(N.suchen('verandern').map((x) => x.titel), ['Gewichte verändern'], 'ä findet a');
  assert.deepEqual(N.suchen('kopf titel').map((x) => x.titel), ['Kopf'], 'alle Worte');
  assert.deepEqual(N.suchen('xyz'), []); assert.deepEqual(N.suchen('   '), []);
  assert.equal(N.suchen('kopier', { buch: 'gibts-nicht' }).length, 0);
});

test('Zusammenführen: getrennte Stellen beide, gleiche Stelle ist ein Widerspruch', () => {
  assert.deepEqual(T.zusammenfuehren('a\nb\nc\nd', 'a\nB\nc\nd', 'a\nb\nc\nD'), { text: 'a\nB\nc\nD', sauber: true });
  assert.deepEqual(T.zusammenfuehren('a\nb', 'a\nb\nmein', 'x\na\nb'), { text: 'x\na\nb\nmein', sauber: true });
  assert.deepEqual(T.zusammenfuehren('a\nb\nc', 'a\nX\nc', 'a\nY\nc'), { text: 'a\nY\nc', sauber: false });
  assert.deepEqual(T.zusammenfuehren('a\nb\nc', 'a\nX\nc', 'a\nX\nc'), { text: 'a\nX\nc', sauber: true }, 'gleiche Änderung');
  assert.equal(T.falten('Größe Ärger').length, 'Größe Ärger'.length); assert.equal(T.falten('ÄÖÜé'), 'aoue');
});

test('Übernahme eines Kurses: Notizen Zeichen für Zeichen (SHA-256), Themen als Aufgaben, Reihenfolge der Fächer, Zeiten aus dem alten Eintrag', () => {
  const L = join(tmp, 'lernen'); cpSync(join(wurzel, existsSync(join(wurzel, 'beispiele')) ? 'beispiele' : 'tests/beispiele', 'lernen'), L, { recursive: true });
  const alt = JSON.parse(readFileSync(join(L, 'notizen', 'beispiel-werkstatt.json'), 'utf8')), pfade = (f) => JSON.parse(readFileSync(join(L, 'lernpfade', `beispiel-werkstatt-${f}.json`), 'utf8')).schritte;
  const r = N.ausKurs('beispiel-werkstatt');
  assert.equal(r.alles, true); assert.equal(r.buch, 'beispiel-werkstatt');
  assert.deepEqual(r.notizen.map((n) => n.notiz), ['messen', 'loeten', 'sensoren']);
  for (const n of r.notizen.filter((x) => x.schluessel)) {
    const vorher = alt[n.schluessel].text, nachher = N.notizLesen('beispiel-werkstatt', n.notiz);
    assert.equal(nachher.text.slice(0, vorher.length), vorher); assert.equal(n.shaVorher, N.sha256(vorher)); assert.equal(n.shaNachher, n.shaVorher);
    assert.equal(nachher.geaendert, alt[n.schluessel].geaendert); assert.equal(nachher.angelegt, n.schluessel.split('|')[0]);
  }
  const messen = N.notizLesen('beispiel-werkstatt', 'messen').text, M = pfade('messen');
  assert.ok(messen.includes('\n\n### Themen\n'), 'Themen unten');
  assert.equal((messen.match(/^- \[[ x]\] /gm) ?? []).length - (alt['2026-11-03|messen'].text.match(/^- \[[ x]\] /gm) ?? []).length, M.length);
  const themen = messen.slice(messen.indexOf('\n### Themen\n'));
  assert.equal((themen.match(/^- \[x\] /gm) ?? []).length, M.filter((s) => ['fertig', 'veroeffentlicht'].includes(s.status)).length, 'fertig = abgehakt');
  assert.equal((themen.match(/^- \[ \] /gm) ?? []).length, M.filter((s) => !['fertig', 'veroeffentlicht'].includes(s.status)).length, 'sonst offen');
  assert.match(N.notizLesen('beispiel-werkstatt', 'sensoren').text, /^## Sensoren\n\n### Themen\n/, 'Fach ohne Notiz: eigene Notiz mit den Themen');
  assert.deepEqual(JSON.parse(readFileSync(join(ORD, 'beispiel-werkstatt', 'notizbuch.json'), 'utf8')), { titel: 'Beispiel: Elektronik-Werkstatt', reihenfolge: ['messen', 'loeten', 'sensoren'] });
  assert.ok(existsSync(join(L, 'notizen', 'beispiel-werkstatt.json')), 'alte Dateien bleiben liegen');
  assert.throws(() => N.ausKurs('beispiel-werkstatt'), /gibt es schon/);
});

test('Befehl für Agenten: liste, zeigen, anhaengen, schreiben, neu, notizbuch, suchen, anhang', () => {
  assert.equal(befehl(['notizbuch', 'Befehlsbuch']).status, 0);
  let r = befehl(['neu', 'befehlsbuch', 'Erste Probe', 'Zeile zwei']); assert.equal(r.status, 0); assert.match(r.stdout, /befehlsbuch\/erste-probe angelegt/);
  r = befehl(['anhaengen', 'befehlsbuch', 'erste-probe', '-'], 'von stdin'); assert.equal(r.status, 0);
  assert.equal(befehl(['zeigen', 'befehlsbuch', 'erste-probe']).stdout, '## Erste Probe\nZeile zwei\n\nvon stdin\n');
  assert.equal(befehl(['schreiben', 'befehlsbuch', 'zweite', '## Zweite\nganz neu']).status, 0);
  assert.match(befehl(['liste']).stdout, /Befehlsbuch {2}\[befehlsbuch\] {2}2 Notizen\n {2}erste-probe .* Erste Probe\n {2}zweite .* Zweite/);
  assert.match(befehl(['suchen', 'ganz', 'neu']).stdout, /befehlsbuch\/zweite {2}Zweite/);
  writeFileSync(join(tmp, 'skizze.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 9]));
  assert.equal(befehl(['anhang', 'befehlsbuch', join(tmp, 'skizze.png')]).stdout, '![skizze](anhaenge/skizze.png)\n');
  assert.equal(befehl(['zeigen', 'befehlsbuch', 'gibts-nicht']).status, 1);
  assert.equal(befehl(['anhaengen', 'gibts-nicht', 'x', 'y']).status, 1);
  assert.equal(befehl(['schreiben', 'befehlsbuch', 'Falsch!', 'x']).status, 1);
});

test('Server: Liste, Notiz, Stand, Speichern mit Stand, Suche, Anhänge, Papierkorb – und nichts von fremden Seiten', async () => {
  N.buchNeu('Serverbuch'); const a = N.notizSchreiben('serverbuch', null, '## Server\nerste Fassung', { basis: null }).notiz;
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: { ...process.env, PORT: String(port), ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs'), CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs') } });
  const post = (p, o, kopf = {}) => fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o) });
  const fremd = { Origin: 'https://fremd.example' };
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await warte(100); } }
    const liste = await (await fetch(`${basis}/api/app/notizbuecher`)).json();
    assert.ok(liste.buecher.some((b) => b.id === 'serverbuch' && b.notizen[0].titel === 'Server' && !('text' in b.notizen[0])), 'Liste ohne ganzen Text');
    const q = `buch=serverbuch&notiz=${a.id}`;
    assert.equal((await (await fetch(`${basis}/api/app/notizbuecher/notiz?${q}`)).json()).text, '## Server\nerste Fassung');
    assert.equal((await (await fetch(`${basis}/api/app/notizbuecher/stand?${q}`)).json()).stand, a.stand);
    assert.equal((await post('/api/app/notizbuecher/notiz', { buch: 'serverbuch', notiz: a.id, text: 'x', basis: a.stand }, fremd)).status, 403, 'fremde Seite');
    assert.equal((await fetch(`${basis}/api/app/notizbuecher/notiz`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{}' })).status, 403, 'kein JSON');
    const s1 = await (await post('/api/app/notizbuecher/notiz', { buch: 'serverbuch', notiz: a.id, text: '## Server\nzweite Fassung', basis: a.stand })).json();
    assert.equal(s1.notiz.text, '## Server\nzweite Fassung');
    const s2 = await post('/api/app/notizbuecher/notiz', { buch: 'serverbuch', notiz: a.id, text: 'veraltet', basis: a.stand });
    assert.equal(s2.status, 409); assert.equal((await s2.json()).aktuell.text, '## Server\nzweite Fassung');
    const neu = await (await post('/api/app/notizbuecher/notiz', { buch: 'serverbuch', text: '## Neu von der Seite', basis: null })).json(); assert.ok(neu.notiz.id);
    assert.deepEqual((await (await fetch(`${basis}/api/app/notizbuecher/suche?q=zweite%20fassung`)).json()).treffer.map((t) => t.notiz), [a.id]);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1]);
    const an = await (await fetch(`${basis}/api/app/notizbuecher/anhang?buch=serverbuch&name=Foto.png`, { method: 'POST', headers: fenster(basis), body: png })).json();
    assert.equal(an.pfad, 'anhaenge/Foto.png'); assert.equal((await fetch(`${basis}/api/app/notizbuecher/anhang?buch=serverbuch&pfad=${encodeURIComponent(an.pfad)}`)).status, 200);
    assert.equal((await fetch(`${basis}/api/app/notizbuecher/anhang?buch=serverbuch&name=x.png`, { method: 'POST', body: png, headers: fremd })).status, 403);
    assert.equal((await fetch(`${basis}/api/app/notizbuecher/anhang?buch=serverbuch&pfad=anhaenge%2F..%2Fnotizbuch.json`)).status, 404);
    assert.equal((await fetch(`${basis}/api/app/notizbuecher/pdfseite?buch=serverbuch&pfad=anhaenge%2FFoto.png`)).status, 404, 'nur PDF');
    assert.equal((await post('/api/app/notizbuecher/neu', { titel: 'Von fremd' }, fremd)).status, 403);
    assert.equal((await post('/api/app/notizbuecher/finder', { buch: 'serverbuch', notiz: a.id })).status, 200);
    assert.equal((await post('/api/app/notizbuecher/papierkorb', { buch: 'serverbuch', notiz: neu.notiz.id }, fremd)).status, 403);
    assert.equal((await post('/api/app/notizbuecher/papierkorb', { buch: 'serverbuch', notiz: neu.notiz.id })).status, 200);
    assert.ok(readdirSync(korb).some((d) => d.endsWith('notiz-serverbuch')), 'im Papierkorb'); assert.equal(N.notizLesen('serverbuch', neu.notiz.id), null);
  } finally { await serverBeenden(server); }
});

test.after(() => rmSync(tmp, { recursive: true, force: true }));

// Agenten-Wand (werkzeuge/agenten-live.mjs) aus erfundenen Protokollen: kein echtes Protokoll wird gelesen (ENGINE_AGENTEN_WURZELN), kein echter
//: Zustände, ein Kästchen je T3-Chat, Helfer, /clear, T3-Übergabe, Bilder und Videos (nur, was es gibt, nur erlaubte Ordner,
// Zuordnung: Jede Engine zeigt nur ihre Sitzungen, nicht die einer anderen Engine in einem Unterordner und nicht die eines Nachbarordners.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dateiverweis } from './dateiverweis.mjs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';

const tmp = mkdtempSync(join(tmpdir(), 'wand-')), wurzel = join(tmp, 'MeineEngine'); mkdirSync(wurzel);   // ein echter Ordner: dort startet das T3-Werkzeug
const ordner = join(tmp, 'projects', wurzel.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(ordner, { recursive: true });
process.env.ENGINE_AGENTEN_WURZELN = tmp;
process.env.T3CODE_HOME = tmp;
const { DatabaseSync } = await import('node:sqlite').catch(() => ({}));
mkdirSync(join(tmp, 'userdata'));
const t3Db = join(tmp, 'userdata', 'statev2.sqlite');
const db = DatabaseSync ? new DatabaseSync(t3Db) : null;
db?.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, deleted_at TEXT);
  CREATE TABLE orchestration_v2_projection_provider_threads (thread_id TEXT, driver TEXT, payload_json TEXT)`);
function binde(thread, sitzung) {
  db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?, NULL)').run(thread);
  db.prepare('INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?)').run(thread, 'claudeAgent',
    JSON.stringify({ nativeThreadRef: { driver: 'claudeAgent', strength: 'strong', nativeId: sitzung } }));
}
if (db) {
  binde('faden-farbe', 'aaaaaaaa-0002');
  binde('faden-alt', 'aaaaaaaa-0000');
  test.after(() => db.close());
}
// falsches T3: „thread list“ nennt zwei Chats gleichen Namens, „thread send“ schreibt Kennung und Text in eine Datei (nur Mac und Linux: ein Shell-Skript)
const FALSCH = join(tmp, 't3'), GESENDET = join(tmp, 'gesendet.txt'), MIT_T3 = process.platform !== 'win32';
if (MIT_T3) {
  writeFileSync(join(tmp, 'liste.json'), JSON.stringify([{ threadId: 'faden-farbe', title: 'Farbe wählen', status: 'running', updatedAt: '2026-11-07T10:00:00Z' }, { threadId: 'faden-alt', title: 'Farbe wählen', status: 'completed', updatedAt: '2026-11-01T10:00:00Z' }]));
  writeFileSync(FALSCH, `#!/bin/sh\ncase "$1 $2" in\n  "thread list") cat "${join(tmp, 'liste.json')}";;\n  "thread send") { echo "FADEN $3"; cat; } >> "${GESENDET}";;\n  *) exit 1;;\nesac\n`);
  chmodSync(FALSCH, 0o755); process.env.T3CODE_CLI_PATH = FALSCH;
}
const { agentenWand, klartext, frageAus, schrittSatz, t3Faden, ohneAnhang } = await import('../werkzeuge/agenten-live.mjs');

const jetzt = Date.now(), zeit = (min) => new Date(jetzt - min * 60e3).toISOString();
const nutzer = (text, min, entrypoint = 't3-code') => ({ type: 'user', timestamp: zeit(min), entrypoint, message: { role: 'user', content: text } });
const antwort = (text, min, stop = 'end_turn') => ({ type: 'assistant', timestamp: zeit(min), message: { role: 'assistant', stop_reason: stop, content: [{ type: 'text', text }] } });
const werkzeug = (id, name, input, min) => ({ type: 'assistant', timestamp: zeit(min), message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const ergebnis = (id, text, min) => ({ type: 'user', timestamp: zeit(min), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const titel = (t) => ({ type: 'custom-title', customTitle: t });
const leeren = (min, content = '/clear') => ({ type: 'queue-operation', operation: 'enqueue', timestamp: zeit(min), content });
function sitzung(id, zeilen, alterMin = 0) {
  const p = join(ordner, `${id}.jsonl`); writeFileSync(p, zeilen.map((z) => JSON.stringify(z)).join('\n') + '\n');
  const t = new Date(jetzt - alterMin * 60e3); utimesSync(p, t, t);
}
const bild = join(tmp, 'probe.png'); writeFileSync(bild, Buffer.from('89504e470d0a1a0a', 'hex'));
const video = join(tmp, 'probe.mp4'); writeFileSync(video, Buffer.alloc(1000, 7));
mkdirSync(join(tmp, '.versteckt')); const versteckt = join(tmp, '.versteckt', 'geheim.png'); writeFileSync(versteckt, Buffer.from('89504e47', 'hex'));

sitzung('aaaaaaaa-0001', [nutzer('Mach den Prüfstand fertig', 3), werkzeug('w1', 'Bash', { command: 'node werkzeuge/demo.mjs', description: 'Prüfstand bauen' }, 2), titel('Prüfstand fertig machen')]);
sitzung('aaaaaaaa-0002', [nutzer('Welche Farbe?', 6), antwort('Ich habe zwei Fassungen gebaut.\n\n**Welche nehmen wir, A oder B?**', 5), titel('Farbe wählen')], 5);
sitzung('aaaaaaaa-0003', [nutzer('Notiz anlegen', 9), antwort('Die Notiz ist angelegt.\n\n| Was | Stand |\n|---|---|\n| Notiz | da |', 8), titel('Notiz anlegen')], 8);
sitzung('aaaaaaaa-0004', [nutzer('Mach Aufgabe 1', 4), { type: 'assistant', timestamp: zeit(3), isApiErrorMessage: true, message: { role: 'assistant', stop_reason: 'stop_sequence', content: [{ type: 'text', text: 'API Error: Connection refused (ECONNREFUSED)' }] } }, titel('Aufgabe 1')], 3);
sitzung('aaaaaaaa-0005', [nutzer('Lange Arbeit', 80), werkzeug('w5', 'Read', { file_path: `${wurzel}/LIESMICH.md` }, 79), titel('Lange Arbeit')], 79);
// ein T3-Chat mit zwei Sitzungen (nach /clear): nur die neuere zählt; sie macht ein Bild, sieht ein Video an und eines im versteckten Ordner
sitzung('aaaaaaaa-0006', [nutzer('Alter Teil', 30), antwort('Soll ich hochladen?', 29), titel('Ein Chat')], 29);
sitzung('aaaaaaaa-0007', [nutzer('Neuer Teil', 2), werkzeug('w7', 'Write', { file_path: bild, content: '' }, 1), ergebnis('w7', 'ok', 1), werkzeug('w7b', 'Read', { file_path: video }, 1), ergebnis('w7b', 'ok', 1),
  werkzeug('w7c', 'Read', { file_path: versteckt }, 1), ergebnis('w7c', 'ok', 1), werkzeug('w7d', 'Read', { file_path: join(tmp, 'gibt-es-nicht.png') }, 1), titel('Ein Chat')], 1);
// Helfer (T3 ohne Namen): fertig → weg, arbeitet → da
sitzung('aaaaaaaa-0008', [nutzer('Antworte nur: ok', 2), antwort('ok', 2)], 2);
sitzung('aaaaaaaa-0009', [nutzer('Du bist Designer', 2), werkzeug('w9', 'Grep', { pattern: 'Diode' }, 1)], 1);
sitzung('aaaaaaaa-0010', [nutzer('Context handoff (full_thread_summary):\nalter Verlauf …\n\nUser message:\nwas los ?', 2), werkzeug('w10', 'AskUserQuestion', { questions: [{ question: 'Nimmst du A oder B?' }] }, 1)], 1);
// /clear: Die alte Sitzung endete mit einer Frage, dann kam /clear → nicht mehr „braucht dich“. Kommt danach noch etwas, zählt das.
sitzung('aaaaaaaa-0011', [nutzer('Plane den Aufbau', 20), antwort('Der Plan steht. Soll er Ton bekommen?', 19), leeren(3, `/clear\n\n(${N.Wer} sieht gerade: Bereich Agenten)`)], 3);
sitzung('aaaaaaaa-0012', [nutzer('Plane den Aufbau', 20), leeren(15), nutzer('Weiter', 4), antwort('Nimmst du Holz oder Metall?', 3)], 3);
sitzung('aaaaaaaa-0013', [nutzer('Welche Schrift?', 20), antwort('Nimmst du Serif oder ohne?', 19), titel('Schrift'), leeren(2)], 2);
const anhang = `\n\n(${N.Wer} sieht gerade: Bereich Agenten; Sitzung „Farbe“ gewählt (Braucht dich, Chat der Engine angedockt))\n\n(Bildschirm gerade: ausgabe/agent/sicht/x.jpg – nur ansehen, wenn die Nachricht sich auf Sichtbares bezieht oder der Text nicht reicht)`;
sitzung('aaaaaaaa-0014', [nutzer(`gleiche die unterschiede aus${anhang}`, 3, 'sdk-ts'), antwort('Fertig.', 2)], 2);

const w = agentenWand({ wurzel, t3Db, laufend: () => new Map([['aaaaaaaa-0014', { status: 'frei', id: 'g14', titel: 'Neues Gespräch' }]]) });
const L = w.liste(), von = (id) => L.find((a) => a.id === id);
const eigeneSeite = (r) => !r.headers.origin || r.headers.origin === `http://${r.headers.host}`;
// Schnittstelle ohne Server: Anfrage mit Kopf und Körper, Antwort fängt Code, Kopf und Inhalt auf (auch gestreamte Dateien)
async function rufe(teile, { methode = 'GET', kopf = {}, koerper, suche = '' } = {}) {
  const req = { method: methode, headers: { host: 'localhost:3100', ...kopf }, async *[Symbol.asyncIterator]() { if (koerper !== undefined) yield Buffer.from(koerper); } };
  const stuecke = [], res = new Writable({ write(c, _e, cb) { stuecke.push(Buffer.from(c)); cb(); } });
  res.writeHead = (code, k = {}) => { res.code = code; res.kopf = k; return res; };
  const fertig = new Promise((ok) => res.on('finish', ok));
  await w.api(req, res, new URL(`http://localhost:3100/api/app/agenten${suche}`), teile, eigeneSeite); await fertig;
  const roh = Buffer.concat(stuecke);
  return { code: res.code, kopf: res.kopf ?? {}, roh, d: /json/.test(res.kopf?.['Content-Type'] ?? '') ? JSON.parse(roh.toString('utf8')) : null };
}

test('Zustände: arbeitet, braucht dich, fertig, abgebrochen, unterbrochen', () => {
  assert.equal(von('aaaaaaaa-0001').status, 'arbeitet'); assert.equal(von('aaaaaaaa-0001').jetzt, 'Prüfstand bauen'); assert.equal(von('aaaaaaaa-0001').titel, 'Prüfstand fertig machen');
  assert.equal(von('aaaaaaaa-0002').status, 'braucht'); assert.equal(von('aaaaaaaa-0002').frage, 'Welche nehmen wir, A oder B?');
  assert.equal(von('aaaaaaaa-0010').status, 'braucht'); assert.equal(von('aaaaaaaa-0010').frage, 'Nimmst du A oder B?'); assert.equal(von('aaaaaaaa-0010').auswahl, true);
  assert.equal(von('aaaaaaaa-0003').status, 'fertig'); assert.equal(von('aaaaaaaa-0003').letzter, 'Die Notiz ist angelegt.');
  assert.equal(von('aaaaaaaa-0004').status, 'fehler'); assert.match(von('aaaaaaaa-0004').letzter, /Verbindung zu Claude ist abgerissen/); assert.equal(w.detail('aaaaaaaa-0004').verlauf.at(-1).typ, 'fehler');
  assert.equal(von('aaaaaaaa-0005').status, 'unterbrochen');
});
test('Gleichnamige Sitzungen bleiben getrennt, Helfer nur solange sie arbeiten, Übergabe zählt nur der Text des Nutzers', () => {
  assert.ok(von('aaaaaaaa-0006')); assert.ok(von('aaaaaaaa-0007')); assert.notEqual(von('aaaaaaaa-0006').faden, von('aaaaaaaa-0007').faden);
  assert.equal(von('aaaaaaaa-0008'), undefined); assert.equal(von('aaaaaaaa-0009').herkunft, 'helfer'); assert.equal(von('aaaaaaaa-0009').status, 'arbeitet');
  const d = w.detail('aaaaaaaa-0010'); assert.equal(d.verlauf[0].typ, 'nutzer'); assert.equal(d.verlauf[0].text, 'was los ?'); assert.equal(d.titel, 'was los ?');
});
test('Nach /clear braucht die alte Sitzung niemanden mehr; was danach kam, zählt; zuerst, was dich braucht', () => {
  assert.equal(von('aaaaaaaa-0011'), undefined); assert.equal(von('aaaaaaaa-0013').status, 'fertig'); assert.equal(von('aaaaaaaa-0012').status, 'braucht');
  const rang = { braucht: 0, arbeitet: 1, fehler: 2, fertig: 3, unterbrochen: 4, ruht: 5 };
  assert.deepEqual(L.map((a) => rang[a.status]), [...L.map((a) => rang[a.status])].sort((x, y) => x - y));
  assert.equal(L[0].status, 'braucht');
});
test('Anhänge des Engine-Chats (was der Nutzer sieht, Bildschirmfoto) stehen nicht in seiner Blase und nicht im Titel', () => {
  const d = w.detail('aaaaaaaa-0014'); assert.equal(d.verlauf[0].text, 'gleiche die unterschiede aus'); assert.equal(d.herkunft, 'engine'); assert.equal(d.titel, 'gleiche die unterschiede aus');
  assert.equal(ohneAnhang(`Nimm A.\n\n(Tafelbild ${N.von}, ansehen mit dem Werkzeug Read: /tmp/a.png)`), 'Nimm A.');
  assert.equal(ohneAnhang(`Was heißt (${N.Wer} sieht gerade) hier?`), `Was heißt (${N.Wer} sieht gerade) hier?`);   // mitten im Satz bleibt es stehen
});
test('Bilder und Videos: nur Dateien, die es gibt, nicht aus versteckten Ordnern; Adresse mit Schlüssel und Änderungszeit; das letzte steht auf der Kachel', async () => {
  const d = w.detail('aaaaaaaa-0007');
  assert.deepEqual(d.medien.map((m) => [m.name, m.art, m.was]), [['probe.png', 'bild', 'erzeugt'], ['probe.mp4', 'video', 'ansehen']]);
  for (const m of d.medien) assert.match(m.url, /^\/api\/app\/agenten\/aaaaaaaa-0007\/medien\/[0-9a-f]{16}\?v=\d+$/);
  assert.deepEqual(von('aaaaaaaa-0007').bild, d.medien.at(-1)); assert.equal(von('aaaaaaaa-0007').bilder, 2); assert.equal(w.detail('aaaaaaaa-0001').medien.length, 0);
  const schl = (m) => new URL(m.url, 'http://x').pathname.split('/').at(-1);
  const b = await rufe(['aaaaaaaa-0007', 'medien', schl(d.medien[0])]);
  assert.equal(b.code, 200); assert.equal(b.kopf['Content-Type'], 'image/png'); assert.match(b.kopf['Cache-Control'], /max-age/); assert.deepEqual(b.roh, readFileSync(bild));
  const v = await rufe(['aaaaaaaa-0007', 'medien', schl(d.medien[1])], { kopf: { range: 'bytes=100-199' } });
  assert.equal(v.code, 206); assert.equal(v.kopf['Content-Range'], 'bytes 100-199/1000'); assert.equal(v.roh.length, 100);
  assert.equal((await rufe(['aaaaaaaa-0007', 'medien', schl(d.medien[1])], { kopf: { range: 'bytes=5000-' } })).code, 416);
  assert.equal((await rufe(['aaaaaaaa-0007', 'medien', '0123456789abcdef'])).code, 404);
  assert.equal((await rufe(['aaaaaaaa-0001', 'medien', schl(d.medien[0])])).code, 404);   // nur Bilder der eigenen Sitzung
});
test('Liste, Zähler und Einzelheiten über die Schnittstelle', async () => {
  const l = await rufe([]); assert.equal(l.code, 200); assert.equal(l.d.da, true); assert.ok(l.d.agenten.some((a) => a.id === 'aaaaaaaa-0007' && a.bild));
  const z = await rufe([], { suche: '?zahl=1' }); assert.equal(z.d.braucht, L.filter((a) => a.status === 'braucht').length); assert.equal(z.d.arbeitet, L.filter((a) => a.status === 'arbeitet').length);
  assert.equal((await rufe(['../../etc'])).code, 404); assert.equal((await rufe(['aaaaaaaa-9999'])).code, 404);
});
test('Gespräch der Engine wartet auf eine Karte → braucht dich', () => {
  const w2 = agentenWand({ wurzel, laufend: () => new Map([['aaaaaaaa-0003', { status: 'wartet', id: 'g1', titel: 'Chat' }]]) });
  const a = w2.liste().find((x) => x.id === 'aaaaaaaa-0003');
  assert.equal(a.status, 'braucht'); assert.equal(a.herkunft, 'engine'); assert.equal(a.gespraech, 'g1');
});
test('Klartext, letzte Frage, Schritt-Sätze, Zuordnung zum T3-Chat', async () => {
  assert.equal(klartext('**Fertig.** Siehe `npm run check` und [Doku](x).\n\n| a | b |\n|---|---|\n- Punkt *eins*'), 'Fertig. Siehe npm run check und Doku. Punkt eins');
  assert.equal(klartext('3 * 4 = 12 und datei_name_x.mjs'), '3 * 4 = 12 und datei_name_x.mjs');
  assert.equal(frageAus('Alles fertig.\n\nSoll ich das hochladen?'), 'Soll ich das hochladen?'); assert.equal(frageAus('Alles fertig.'), '');
  assert.equal(frageAus('Offen:\n\n| Thema | Frage |\n|---|---|\n| Bautagebuch | Umbenennen in Baulog? |'), 'Bautagebuch: Umbenennen in Baulog?');   // Tabellenzeile
  assert.equal(schrittSatz('Read', { file_path: `${wurzel}/LIESMICH.md` }, wurzel), 'liest LIESMICH.md'); assert.equal(schrittSatz('Bash', { description: 'Prüfstand bauen' }), 'Prüfstand bauen');
  assert.equal(await t3Faden([{ threadId: 'a', title: 'X', updatedAt: '2026-11-01T00:00:00Z' }, { threadId: 'b', title: 'X', updatedAt: '2026-11-07T00:00:00Z' }], 'X', t3Db), null);
  assert.equal(await t3Faden([{ threadId: 'a', title: 'X' }], 'Y', t3Db), null);
});
test('Senden nur von der eigenen Seite, nur als JSON, nicht leer, nur an Chats aus T3; abgelehnt geht nichts hinaus', async () => {
  const json = { 'content-type': 'application/json' }, nachricht = JSON.stringify({ text: 'A bitte' });
  assert.equal((await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: { ...json, origin: 'https://boese.example' }, koerper: nachricht })).code, 403);
  assert.equal((await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: { ...json, 'sec-fetch-site': 'cross-site' }, koerper: nachricht })).code, 403);
  assert.equal((await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: { 'content-type': 'text/plain' }, koerper: nachricht })).code, 415);
  assert.equal((await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: json, koerper: JSON.stringify({ text: '   ' }) })).code, 400);
  assert.equal((await rufe(['aaaaaaaa-0009', 'senden'], { methode: 'POST', kopf: json, koerper: nachricht })).code, 400);   // Helfer ohne T3-Namen
  assert.equal((await rufe(['aaaaaaaa-0014', 'senden'], { methode: 'POST', kopf: json, koerper: nachricht })).code, 400);   // Chat der Engine: antworten geht dort
  assert.ok(!existsSync(GESENDET));
});
test('Antwort geht mit „t3 thread send“ an den richtigen T3-Chat, mehrzeilig über die Standardeingabe; unbekannter Chat gibt 404', { skip: !MIT_T3 || !db ? 'benötigt das Ersatzprogramm und node:sqlite' : false }, async () => {
  const json = { 'content-type': 'application/json' };
  const d = await rufe(['aaaaaaaa-0002']); assert.equal(d.d.t3.id, 'faden-farbe'); assert.equal(d.d.t3.status, 'running');
  const r = await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: { ...json, origin: 'http://localhost:3100', 'sec-fetch-site': 'same-origin' }, koerper: JSON.stringify({ text: 'Nimm A.\nUnd lade hoch.' }) });
  assert.equal(r.code, 200); assert.equal(r.d.ok, true); assert.equal(r.d.faden, 'faden-farbe'); assert.equal(r.d.beschaeftigt, true);
  assert.equal(readFileSync(GESENDET, 'utf8'), 'FADEN faden-farbe\nNimm A.\nUnd lade hoch.');
  binde('faden-neu', 'aaaaaaaa-0002');
  assert.equal((await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: json, koerper: JSON.stringify({ text: 'Mehrdeutig' }) })).code, 404);
  db.prepare('UPDATE orchestration_v2_projection_threads SET deleted_at = ? WHERE thread_id = ?').run('2026-01-01', 'faden-neu');
  writeFileSync(join(tmp, 'liste.json'), JSON.stringify([{ threadId: 'faden-fremd', title: 'Farbe wählen' }]));
  assert.equal((await rufe(['aaaaaaaa-0002', 'senden'], { methode: 'POST', kopf: json, koerper: JSON.stringify({ text: 'Keine Zuordnung' }) })).code, 404);
  assert.equal(readFileSync(GESENDET, 'utf8'), 'FADEN faden-farbe\nNimm A.\nUnd lade hoch.');
  assert.equal((await rufe(['aaaaaaaa-0003', 'senden'], { methode: 'POST', kopf: json, koerper: JSON.stringify({ text: 'x' }) })).code, 404);   // „Notiz anlegen“ kennt T3 nicht
});

// ── Abhaken ──
test('Abhaken: Fertiges bleibt oben, bis der Haken kommt; Zähler, Zurückholen, neues Leben im Chat, Schutz der Schnittstelle', async () => {
  // eigene Wand mit eigener Haken-Datei; „seit“ liegt eine Stunde zurück: Was davor fertig war, gilt als abgehakt
  const engine = join(tmp, 'Haken'); mkdirSync(engine); const ord = join(tmp, 'projects', engine.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(ord, { recursive: true });
  const datei = join(tmp, 'haken.json'); writeFileSync(datei, JSON.stringify({ seit: Date.now() - 3600e3, sitzungen: {} }));
  const lege = (id, zeilen, alterMin) => { const p = join(ord, `${id}.jsonl`); writeFileSync(p, zeilen.map((z) => JSON.stringify(z)).join('\n') + '\n'); const t = new Date(jetzt - alterMin * 60e3); utimesSync(p, t, t); return p; };
  const fertig = lege('dddddddd-0001', [nutzer('Notiz anlegen', 9), antwort('Die Notiz ist angelegt.', 8), titel('Notiz')], 8);
  lege('dddddddd-0002', [nutzer('Welche Farbe?', 6), antwort('Nimmst du Rot oder Blau?', 5), titel('Farbe')], 5);
  lege('dddddddd-0003', [nutzer('Bau den Prüfstand', 2), werkzeug('wh3', 'Grep', { pattern: 'x' }, 1), titel('Prüfstand')], 0);
  lege('dddddddd-0004', [nutzer('Alte Arbeit', 95), antwort('Erledigt.', 94), titel('Alt')], 94);
  lege('dddddddd-0005', [nutzer('Alte Frage', 95), antwort('Nimmst du Holz oder Metall?', 94), titel('Alte Frage')], 94);
  const wand = agentenWand({ wurzel: engine, haken: datei }), stand = (id) => wand.liste().find((a) => a.id === id);
  const ruf = async (teile, { kopf = { 'content-type': 'application/json' }, koerper = '{}', methode = 'POST', suche = '' } = {}) => {
    const req = { method: methode, headers: { host: 'localhost:3100', ...kopf }, async *[Symbol.asyncIterator]() { if (methode === 'POST') yield Buffer.from(koerper); } };
    let code = 0, aus = ''; const res = { writeHead: (c) => { code = c; return res; }, end: (t) => { aus = String(t ?? ''); } };
    await wand.api(req, res, new URL(`http://localhost:3100/api/app/agenten${suche}`), teile, eigeneSeite); return { code, d: aus ? JSON.parse(aus) : null };
  };
  assert.equal(stand('dddddddd-0001').status, 'fertig'); assert.equal(stand('dddddddd-0001').abgehakt, false, 'fertig heißt nicht abgehakt');
  assert.equal(stand('dddddddd-0004').abgehakt, true, 'vor der ersten Nutzung fertig: gilt als abgehakt'); assert.equal(stand('dddddddd-0005').status, 'braucht'); assert.equal(stand('dddddddd-0005').abgehakt, false, 'eine offene Frage von davor nicht');
  const braucht = (await ruf([], { methode: 'GET', suche: '?zahl=1' })).d.braucht; assert.equal(braucht, 2);
  // Eine Datei lässt sich nicht über einen Ordner umbenennen – auch mit Schreibrechten.
  const vorher = readFileSync(datei);
  rmSync(datei); mkdirSync(datei);
  const fehlversuch = await ruf(['dddddddd-0001', 'abhaken']);
  assert.equal(fehlversuch.code, 500); assert.equal(fehlversuch.d.ok, false);
  assert.equal(stand('dddddddd-0001').abgehakt, false);
  rmSync(datei, { recursive: true }); writeFileSync(datei, vorher);
  let r = await ruf(['dddddddd-0001', 'abhaken']); assert.equal(r.code, 200); assert.equal(r.d.abgehakt, true); assert.equal(stand('dddddddd-0001').abgehakt, true);
  assert.ok(JSON.parse(readFileSync(datei, 'utf8')).sitzungen['dddddddd-0001'] > 0, 'der Haken steht in der Datei');
  await ruf(['dddddddd-0002', 'abhaken']); assert.equal(stand('dddddddd-0002').status, 'braucht'); assert.equal(stand('dddddddd-0002').abgehakt, true);
  assert.equal((await ruf([], { methode: 'GET', suche: '?zahl=1' })).d.braucht, braucht - 1, 'eine abgehakte Frage zählt nicht mehr');
  r = await ruf(['dddddddd-0001', 'abhaken'], { koerper: JSON.stringify({ zurueck: true }) }); assert.equal(r.d.abgehakt, false); assert.equal(stand('dddddddd-0001').abgehakt, false);
  await ruf(['dddddddd-0004', 'abhaken'], { koerper: JSON.stringify({ zurueck: true }) }); assert.equal(stand('dddddddd-0004').abgehakt, false, 'auch was von Anfang an als abgehakt galt, kommt zurück');
  await ruf(['dddddddd-0003', 'abhaken']); assert.equal(stand('dddddddd-0003').status, 'arbeitet'); assert.equal(stand('dddddddd-0003').abgehakt, false, 'wer arbeitet, bleibt oben');
  await ruf(['dddddddd-0001', 'abhaken']); assert.equal(stand('dddddddd-0001').abgehakt, true);
  writeFileSync(fertig, readFileSync(fertig, 'utf8') + JSON.stringify(nutzer('Noch etwas', 0)) + '\n' + JSON.stringify(antwort('Auch erledigt.', 0)) + '\n'); const spaeter = new Date(Date.now() + 5000); utimesSync(fertig, spaeter, spaeter);
  assert.equal(stand('dddddddd-0001').abgehakt, false, 'tut sich nach dem Haken wieder etwas, steht der Chat wieder oben');
  assert.equal((await ruf(['dddddddd-9999', 'abhaken'])).code, 404); assert.equal((await ruf(['aaaaaaaa-0003', 'abhaken'])).code, 404, 'Sitzung einer anderen Engine');
  assert.equal((await ruf(['dddddddd-0002', 'abhaken'], { kopf: { 'content-type': 'application/json', origin: 'https://boese.example' } })).code, 403);
  assert.equal((await ruf(['dddddddd-0002', 'abhaken'], { kopf: { 'content-type': 'text/plain' } })).code, 415);
});

// ── Wem eine Sitzung gehört ──
const name = (pfad) => pfad.replace(/[^A-Za-z0-9]/g, '-');
// eine arbeitende Sitzung mit T3-Namen im Protokoll-Ordner zu „ort“; mitOrt = false lässt den Arbeitsordner im Protokoll weg
function sitzungIn(ort, id, mitOrt = true) {
  const d = join(tmp, 'projects', name(ort)); mkdirSync(d, { recursive: true });
  const z = [nutzer(`Arbeit ${id}`, 2), werkzeug(`w-${id}`, 'Grep', { pattern: 'x' }, 1), titel(`Chat ${id}`)].map((e) => (mitOrt ? { cwd: ort, ...e } : e));
  writeFileSync(join(d, `${id}.jsonl`), z.map((e) => JSON.stringify(e)).join('\n') + '\n');
}
const kennungen = (wand) => wand.liste().map((a) => a.id).sort();

test('Zuordnung: Nachbarordner mit ähnlichem Namen gehört nicht dazu, ein Unterordner schon', () => {
  const engine = join(tmp, 'Wand'); mkdirSync(engine);
  sitzungIn(`${engine}-Neu`, 'ffffffff-0001');           // Nachbar „Wand-Neu“: sein Protokoll-Ordner heißt wie der eines Unterordners „Wand/Neu“
  sitzungIn(`${engine}-Neu`, 'ffffffff-0002', false);    // dasselbe ohne Arbeitsordner im Protokoll: zählt nicht, der Name allein beweist nichts
  sitzungIn(`${engine}Zwei`, 'ffffffff-0003');           // Nachbar „WandZwei“
  sitzungIn(join(engine, 'lager'), 'ffffffff-0004');     // Unterordner der Engine
  sitzungIn(engine, 'ffffffff-0005'); sitzungIn(engine, 'ffffffff-0006', false);   // die Engine selbst, mit und ohne Arbeitsordner im Protokoll
  const wand = agentenWand({ wurzel: engine });
  assert.deepEqual(kennungen(wand), ['ffffffff-0004', 'ffffffff-0005', 'ffffffff-0006']);
  for (const id of ['ffffffff-0001', 'ffffffff-0002', 'ffffffff-0003']) assert.equal(wand.detail(id), null, `${id} gibt es auch nicht über die Kennung`);
  assert.equal(wand.detail('ffffffff-0004').status, 'arbeitet');
});
test('Zuordnung: Eine andere Engine in einem Unterordner zeigt ihre Sitzungen selbst', () => {
  const aussen = join(tmp, 'Aussen'), innen = join(aussen, 'unter', 'andere'); mkdirSync(join(innen, 'lager'), { recursive: true }); writeFileSync(join(innen, 'engine.json'), '{"name":"Andere"}');
  sitzungIn(aussen, '99999999-0001'); sitzungIn(join(aussen, 'unter'), '99999999-0002'); sitzungIn(innen, '99999999-0003'); sitzungIn(join(innen, 'lager'), '99999999-0004');
  sitzungIn(join(realpathSync(aussen), 'unter', 'andere'), '99999999-0005');   // derselbe Ordner über seinen echten Pfad (macOS: /var → /private/var)
  const a = agentenWand({ wurzel: aussen }), i = agentenWand({ wurzel: innen });
  assert.deepEqual(kennungen(a), ['99999999-0001', '99999999-0002']);
  assert.deepEqual(kennungen(i), ['99999999-0003', '99999999-0004', '99999999-0005']);
  assert.equal(a.detail('99999999-0003'), null); assert.equal(i.detail('99999999-0001'), null);
  assert.equal(a.eigene(innen, name(innen)), false); assert.equal(a.eigene(aussen, name(aussen)), true);
});
test('Zuordnung: Der Ordner der Engine selbst zählt nie als andere Engine, auch wenn die Wand einen Ordner darüber zeigt', () => {
  const engine = join(dirname(fileURLToPath(import.meta.url)), '..'), projekt = dirname(engine);
  sitzungIn(engine, '88888888-0001'); sitzungIn(projekt, '88888888-0002');
  assert.deepEqual(kennungen(agentenWand({ wurzel: projekt })), ['88888888-0001', '88888888-0002']);
});
// Beleg:
test('Sitzung in zwei Claude-Ordnern (Konto gewechselt): nur einmal, die neuere Datei zählt, auch über die Kennung (F-012)', () => {
  const tmp2 = mkdtempSync(join(tmpdir(), 'wand2-')), o2 = join(tmp2, 'projects', wurzel.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(o2, { recursive: true });
  const alt = join(ordner, 'bbbbbbbb-6666.jsonl'), neu = join(o2, 'bbbbbbbb-6666.jsonl'), z = (x) => JSON.stringify(x);
  writeFileSync(alt, [nutzer('weiter', 90), werkzeug('wz', 'Read', { file_path: `${wurzel}/LIESMICH.md` }, 80), titel('Zwei Ordner')].map(z).join('\n') + '\n');
  writeFileSync(neu, [nutzer('weiter', 90), antwort('Erledigt.', 1), titel('Zwei Ordner')].map(z).join('\n') + '\n');
  utimesSync(alt, new Date(jetzt - 60e3), new Date(jetzt - 60e3));   // die Kopie im alten Ordner ist eine Minute älter
  const vorher = process.env.ENGINE_AGENTEN_WURZELN; process.env.ENGINE_AGENTEN_WURZELN = [tmp, tmp2].join(delimiter);
  try {
    const w2 = agentenWand({ wurzel }), l = w2.liste().filter((a) => a.id === 'bbbbbbbb-6666');
    assert.equal(l.length, 1, 'eine Kachel, nicht zwei'); assert.equal(l[0].status, 'fertig', 'die neuere Kopie gilt');
    assert.equal(w2.detail('bbbbbbbb-6666').status, 'fertig', 'finde() nimmt dieselbe Kopie');
  } finally { process.env.ENGINE_AGENTEN_WURZELN = vorher; rmSync(alt); rmSync(tmp2, { recursive: true, force: true }); }
});
// Beleg:
test('Engine-Chat meldet „frei“ oder „gestoppt“ mitten im Zug: unterbrochen statt arbeitet (F-011 Teil 2)', () => {
  // aaaaaaaa-0001 endet mit einem Werkzeug ohne Antwort (Zug offen, 2 min alt): mit „frei“ von der Engine unterbrochen, mit „denkt“ arbeitet er
  const mit = (st) => agentenWand({ wurzel, laufend: () => new Map([['aaaaaaaa-0001', { status: st, id: 'g1', titel: 'Chat' }]]) }).liste().find((x) => x.id === 'aaaaaaaa-0001');
  assert.equal(mit('frei').status, 'unterbrochen'); assert.equal(mit('frei').jetzt, '');
  assert.equal(mit('gestoppt').status, 'unterbrochen');
  assert.equal(mit('denkt').status, 'arbeitet');
  assert.equal(agentenWand({ wurzel }).liste().find((x) => x.id === 'aaaaaaaa-0001').status, 'arbeitet', 'ohne Engine-Chat wie bisher nach dem Alter der Datei');
});
test.after(() => rmSync(tmp, { recursive: true, force: true }));

test('F-136: Verweis auf ein verstecktes Bild bleibt von der Wand fern', () => {
  const link = join(tmp, dateiverweis(tmp, 'wand-verweis.png', versteckt));
  sitzung('aaaaaaaa-0098', [nutzer('Bild prüfen', 1), werkzeug('w98', 'Read', { file_path: link }, 1)]);
  assert.deepEqual(w.detail('aaaaaaaa-0098').medien, []);
  if (process.platform === 'darwin') {
    const umweg = '/private/tmp/../tmp/' + relative('/private/tmp', realpathSync(versteckt));
    sitzung('aaaaaaaa-0097', [nutzer('Bildpfad prüfen', 1), werkzeug('w97', 'Read', { file_path: umweg }, 1)]);
    assert.deepEqual(w.detail('aaaaaaaa-0097').medien, []);
  }
});

// F-181: Ein Chat startet Helfer im Hintergrund (Agent mit run_in_background, Workflow). Sein Zug endet sofort mit end_turn, die Helfer arbeiten weiter.
// Aufbau wie in Claude Code (erfundene Kennungen und Texte): Ergebniszeile mit toolUseResult.status „async_launched“, Ende als <task-notification>,
// Protokoll des Helfers in <sitzung>/subagents/agent-<agentId>.jsonl, eines Workflows in <sitzung>/subagents/workflows/<runId>/.
test('F-181: Helfer im Hintergrund halten den Chat auf „arbeitet“, bis sie gemeldet sind oder 30 min still', () => {
  const w2 = join(tmp, 'HelferEngine'); mkdirSync(w2);
  const o2 = join(tmp, 'projects', w2.replace(/[^A-Za-z0-9]/g, '-')); mkdirSync(o2, { recursive: true });
  const datei = (p, alterMin, text = '{}\n') => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); const t = new Date(jetzt - alterMin * 60e3); utimesSync(p, t, t); };
  const sitz = (id, zeilen, alterMin) => datei(join(o2, `${id}.jsonl`), alterMin, zeilen.map((z) => JSON.stringify(z)).join('\n') + '\n');
  const helferProtokoll = (id, agent, alterMin) => datei(join(o2, id, 'subagents', `agent-${agent}.jsonl`), alterMin);
  const start = (tu, agent, min) => [werkzeug(tu, 'Agent', { description: 'Entwurf bauen', prompt: '…', run_in_background: true }, min),
    { ...ergebnis(tu, 'Async agent launched successfully.', min), toolUseResult: { isAsync: true, status: 'async_launched', agentId: agent, description: 'Entwurf bauen' } }];
  const meldung = (aufgabe, status, min, alsNutzer = false) => {
    const t = `<task-notification>\n<task-id>${aufgabe}</task-id>\n<tool-use-id>x</tool-use-id>\n${status ? `<status>${status}</status>\n` : '<event>Zeile</event>\n'}<summary>…</summary>\n</task-notification>`;
    return alsNutzer ? nutzer(t, min) : { type: 'queue-operation', operation: 'enqueue', timestamp: zeit(min), content: t };
  };
  const anfang = (tt) => [nutzer('Bau drei Entwürfe', 50), titel(tt)];
  // zwei Helfer, beide noch ohne Meldung; der Chat selbst ist seit 40 min still, die Helfer schreiben gerade
  sitz('cccccccc-0001', [...anfang('Zwei Helfer'), ...start('t1', 'a1aaaaaaaaaaaaaaa', 41), ...start('t2', 'a2aaaaaaaaaaaaaaa', 41), antwort('Die Helfer bauen jetzt.', 40)], 40);
  helferProtokoll('cccccccc-0001', 'a1aaaaaaaaaaaaaaa', 1); helferProtokoll('cccccccc-0001', 'a2aaaaaaaaaaaaaaa', 2);
  // einer gemeldet (Warteschlange), einer arbeitet noch
  sitz('cccccccc-0002', [...anfang('Einer fertig'), ...start('t1', 'b1aaaaaaaaaaaaaaa', 20), ...start('t2', 'b2aaaaaaaaaaaaaaa', 20), antwort('Läuft.', 20), meldung('b1aaaaaaaaaaaaaaa', 'completed', 5)], 5);
  helferProtokoll('cccccccc-0002', 'b1aaaaaaaaaaaaaaa', 5); helferProtokoll('cccccccc-0002', 'b2aaaaaaaaaaaaaaa', 1);
  // beide gemeldet (einer als Nachricht im Verlauf, einer mit „killed“), danach die letzte Antwort → fertig
  sitz('cccccccc-0003', [...anfang('Alle gemeldet'), ...start('t1', 'c1aaaaaaaaaaaaaaa', 20), ...start('t2', 'c2aaaaaaaaaaaaaaa', 20), antwort('Läuft.', 20),
    meldung('c1aaaaaaaaaaaaaaa', 'completed', 6, true), meldung('c2aaaaaaaaaaaaaaa', 'killed', 5), antwort('Alle Entwürfe sind da.', 4)], 4);
  helferProtokoll('cccccccc-0003', 'c1aaaaaaaaaaaaaaa', 1); helferProtokoll('cccccccc-0003', 'c2aaaaaaaaaaaaaaa', 1);
  // Helfer ohne Meldung gestorben: sein Protokoll ist seit 45 min still → der Chat steht nicht ewig auf „arbeitet“
  sitz('cccccccc-0004', [...anfang('Helfer tot'), ...start('t1', 'd1aaaaaaaaaaaaaaa', 50), antwort('Läuft.', 50)], 50);
  helferProtokoll('cccccccc-0004', 'd1aaaaaaaaaaaaaaa', 45);
  // ein Ereignis ohne <status> (wie von einem Monitor) beendet keinen Helfer
  sitz('cccccccc-0005', [...anfang('Nur Ereignis'), ...start('t1', 'e1aaaaaaaaaaaaaaa', 10), antwort('Läuft.', 10), meldung('e1aaaaaaaaaaaaaaa', '', 3)], 3);
  helferProtokoll('cccccccc-0005', 'e1aaaaaaaaaaaaaaa', 1);
  // Workflow: Kennung taskId, Protokolle im Ordner des Laufs; danach gemeldet
  const wf = (tu, aufgabe, lauf, min) => [werkzeug(tu, 'Workflow', { script: '…' }, min), { ...ergebnis(tu, 'Workflow launched.', min), toolUseResult: { status: 'async_launched', taskId: aufgabe, runId: lauf } }];
  sitz('cccccccc-0006', [...anfang('Ablauf läuft'), ...wf('t1', 'wfaaaaaaa', 'wf_lauf-1', 40), antwort('Der Ablauf läuft.', 40)], 40);
  datei(join(o2, 'cccccccc-0006', 'subagents', 'workflows', 'wf_lauf-1', 'agent-f1.jsonl'), 2);
  sitz('cccccccc-0007', [...anfang('Ablauf fertig'), ...wf('t1', 'wfbbbbbbb', 'wf_lauf-2', 40), antwort('Der Ablauf läuft.', 40), meldung('wfbbbbbbb', 'completed', 3), antwort('Fertig.', 2)], 2);
  datei(join(o2, 'cccccccc-0007', 'subagents', 'workflows', 'wf_lauf-2', 'agent-f2.jsonl'), 2);
  // Befehl der Shell im Hintergrund (etwa ein Server): zählt nicht als Arbeit
  sitz('cccccccc-0008', [...anfang('Server läuft'), werkzeug('t1', 'Bash', { command: 'node server.mjs', run_in_background: true }, 10),
    { ...ergebnis('t1', 'Command running in background', 10), toolUseResult: { stdout: '', backgroundTaskId: 'bgaaaaaaa' } }, antwort('Server läuft.', 10)], 10);
  // Zug noch offen, der Chat seit 40 min still, sein Helfer schreibt gerade: arbeitet statt unterbrochen
  sitz('cccccccc-0009', [...anfang('Zug offen'), ...start('t1', 'g1aaaaaaaaaaaaaaa', 41), werkzeug('t2', 'Bash', { command: 'sleep 1', description: 'wartet' }, 40)], 40);
  helferProtokoll('cccccccc-0009', 'g1aaaaaaaaaaaaaaa', 1);

  const l = agentenWand({ wurzel: w2 }).liste(), k = (id) => l.find((a) => a.id === id);
  assert.equal(k('cccccccc-0001').status, 'arbeitet'); assert.equal(k('cccccccc-0001').jetzt, '2 Helfer arbeiten im Hintergrund'); assert.equal(k('cccccccc-0001').helfer, 2);
  assert.ok(jetzt - k('cccccccc-0001').zeit < 3 * 60e3, 'Zeit der Kachel: letzte Änderung der Helfer');
  assert.equal(k('cccccccc-0002').status, 'arbeitet'); assert.equal(k('cccccccc-0002').jetzt, '1 Helfer arbeitet im Hintergrund');
  assert.equal(k('cccccccc-0003').status, 'fertig'); assert.equal(k('cccccccc-0003').helfer, 0);
  assert.equal(k('cccccccc-0004').status, 'fertig', 'gestorbener Helfer zählt nach 30 min Stille nicht mehr');
  assert.equal(k('cccccccc-0005').status, 'arbeitet', 'Ereignis ohne Status ist kein Ende');
  assert.equal(k('cccccccc-0006').status, 'arbeitet'); assert.equal(k('cccccccc-0006').jetzt, '1 Helfer arbeitet im Hintergrund');
  assert.equal(k('cccccccc-0007').status, 'fertig');
  assert.equal(k('cccccccc-0008').status, 'fertig', 'Hintergrund-Befehl der Shell zählt nicht');
  assert.equal(k('cccccccc-0009').status, 'arbeitet', '30-Minuten-Regel nach der letzten Änderung der Helfer');
  assert.equal(agentenWand({ wurzel: w2 }).detail('cccccccc-0001').status, 'arbeitet', 'Einzelheiten zählen dasselbe');
});

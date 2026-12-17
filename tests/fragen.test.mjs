// Wahlkarten: offene Fragen an
// Mit Probe-Server: der ganze Weg der Vorlage. Frage anlegen (Ablage und Befehl werkzeuge/frage.mjs), Liste und Bilder über /api/app/fragen,
// Antwort erst gespeichert, dann als Nachricht an den Agent-Chat (Ersatz-Claude über den Agenten-Dienst) und als Notiz an den Wunsch
// (tests/notiz-ersatz.mjs über engine.json → fragen.notiz, hier ENGINE_FRAGEN_NOTIZ); scheitert die Weitergabe, bleibt die Karte stehen und nur der Rest wird wiederholt; --chat auto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..'), T = mkdtempSync(join(tmpdir(), 'fragen-'));
const ZLOG = join(T, 'notiz.log'), ZFEHLER = join(T, 'notiz-fehler'), CLOG = join(T, 'claude.jsonl'), FRAGEN = join(T, 'fragen'), AGENT = join(T, 'agent');
Object.assign(process.env, { ENGINE_FRAGEN_ORDNER: FRAGEN, ENGINE_AGENT_ORDNER: AGENT, ENGINE_FRAGEN_NOTIZ: JSON.stringify([process.execPath, join(hier, 'notiz-ersatz.mjs')]), NOTIZ_ERSATZ_LOG: ZLOG, NOTIZ_ERSATZ_FEHLER: ZFEHLER });
delete process.env.ENGINE_GESPRAECH;
const F = await import('../werkzeuge/frage.mjs'), { fragenSchnittstelle } = await import('../werkzeuge/fragen-schnittstelle.mjs'), { notizBefehl } = await import('../werkzeuge/fragen-haken.mjs');
const { N } = await import('../werkzeuge/nutzer.mjs');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const zeilen = (f) => { try { return readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const PNG = Buffer.from(['iVBORw0KGgoAAAANSUhEUgAA', 'AAEAAAABCAYAAAAfFcSJAAAA', 'DUlEQVR42mP8z8BQDwAEhQGA', 'hKmMIQAAAABJRU5ErkJggg=='].join(''), 'base64');
let server = null;
test.after(async () => { await serverBeenden(server); await ordnerWeg(T); });
// Schnittstelle ohne Server aufrufen
async function rufe(api, teile, method = 'GET', body) {
  const s = Readable.from(body ? [JSON.stringify(body)] : []); s.method = method; s.headers = { host: 'localhost' }; s.url = '/';
  const st = []; let code = 200, kopf = {};
  const res = new Writable({ write(c, _e, ok) { st.push(Buffer.from(c)); ok(); } }); res.writeHead = (c, k) => { code = c; kopf = k ?? {}; return res; };
  const fertig = new Promise((ok) => res.on('finish', ok)); await api(s, res, teile, () => true); await fertig;
  const roh = Buffer.concat(st); return { code, json: String(kopf['Content-Type'] ?? '').startsWith('application/json') ? JSON.parse(roh.toString('utf8')) : null };
}

// Weitergabe an ein Notiz-Programm nur mit Schalter (engine.json → fragen.notiz); ohne Eintrag aus, so im Produkt
test('Notiz am Wunsch: aus ohne Eintrag, aus mit fehlendem Pfad, an mit Eintrag; die Umgebung gilt vor engine.json; in Prüfungen nie aus engine.json', () => {
  const da = join(hier, 'notiz-ersatz.mjs');
  assert.equal(notizBefehl({}, '', false), null, 'ohne Eintrag aus');
  assert.equal(notizBefehl({ fragen: {} }, '', false), null);
  assert.equal(notizBefehl({ fragen: { notiz: 'node x.mjs' } }, '', false), null, 'nur als Liste');
  assert.equal(notizBefehl({ fragen: { notiz: ['node', join(T, 'gibt-es-nicht.mjs'), 'notiz'] } }, '', false), null, 'Pfad fehlt: aus');
  assert.deepEqual(notizBefehl({ fragen: { notiz: ['node', da, 'notiz'] } }, '', false), ['node', da, 'notiz']);
  assert.deepEqual(notizBefehl({}, JSON.stringify(['node', da]), false), ['node', da], 'Umgebung schaltet ein');
  assert.equal(notizBefehl({ fragen: { notiz: ['node', da] } }, 'kein json', false), null, 'kaputte Umgebung: aus, nie halb');
  assert.equal(notizBefehl({ fragen: { notiz: ['node', da] } }, '', true), null, 'in einer Prüfung zählt engine.json nicht');
  assert.deepEqual(notizBefehl({ fragen: { notiz: ['node', 'x'] } }, JSON.stringify(['node', da]), true), ['node', da], 'nur die Umgebung der Prüfung');
  assert.ok(process.env.NODE_TEST_CONTEXT, 'node --test setzt NODE_TEST_CONTEXT (darauf baut der Schutz)');
  assert.equal(notizBefehl({ fragen: { notiz: ['node', da] } }, ''), null, 'Vorgabe in diesem Testlauf: aus');
  // Dass die Vorlage selbst (das Produkt) keinen Eintrag hat, prüft der Baukasten (tests/nutzer-gleich.test.mjs dort)
});

test('Haken der Weitergabe: (Frage, Satz), nur bei Anlass, ohne Haken hängt nichts, ein Fehler hält die Antwort und nur der Rest wird wiederholt', async () => {
  const CHAT = '11111111-2222-4333-8444-555555555555', bild = join(T, 'a.png'); writeFileSync(bild, PNG);
  const aufrufe = []; let wunschKaputt = false;
  const chat = async (f, satz) => { aufrufe.push(['chat', f.id, satz]); };
  const wunsch = (f, satz) => { aufrufe.push(['wunsch', f.id, satz]); if (wunschKaputt) throw new Error('Notiz-Dienst nicht erreichbar (Prüfung)'); };   // ohne async: wirft gleich
  const S = fragenSchnittstelle({ chat, wunsch, wurzel: '/meine/fragen' }), api = (teile, m, b) => rufe(S.fragenApi, teile, m, b);
  const f1 = F.anlegen({ titel: 'Kappe', frage: 'Welche Kappe?', wahl: [{ k: 'A', text: 'Rund' }, { k: 'B', text: 'Eckig' }], chat: CHAT, wunsch: 4711, bilder: [`${bild}::A::Rund`] });
  const r1 = await api([f1.id, 'antwort'], 'POST', { wahl: 'B', text: 'mit Rand' });
  assert.deepEqual(aufrufe, [['chat', f1.id, 'Wahl B (Eckig), dazu: mit Rand'], ['wunsch', f1.id, 'Wahl B (Eckig), dazu: mit Rand']]);
  assert.ok(r1.json.ok && !r1.json.haengt && F.lesen(f1.id).weitergabe.chat.ok && F.lesen(f1.id).weitergabe.wunsch.ok);
  assert.equal((await api([])).json.beantwortet[0].bilder[0].url, `/meine/fragen/${f1.id}/bild/bild-1.png`, 'Bild-Adressen tragen die eigene Wurzel');
  aufrufe.length = 0;
  const f2 = F.anlegen({ titel: 'Nur Chat', frage: '?', janein: true, chat: CHAT }), f3 = F.anlegen({ titel: 'Nur Wunsch', frage: '?', janein: true, wunsch: 4712 }), f4 = F.anlegen({ titel: 'Keins', frage: '?', janein: true });
  for (const f of [f2, f3, f4]) await api([f.id, 'antwort'], 'POST', { wahl: 'Ja' });
  assert.deepEqual(aufrufe.map((a) => [a[0], a[1]]), [['chat', f2.id], ['wunsch', f3.id]], 'Chat-Haken nur aus einem Gespräch, Wunsch-Haken nur mit Nummer');
  assert.ok(F.lesen(f2.id).weitergabe.wunsch === null && F.lesen(f3.id).weitergabe.chat === null && !(await api([f4.id])).json.haengt);
  aufrufe.length = 0; wunschKaputt = true;
  const f5 = F.anlegen({ titel: 'Kaputt', frage: '?', janein: true, chat: CHAT, wunsch: 4713 });
  const r5 = await api([f5.id, 'antwort'], 'POST', { wahl: 'Nein' });
  assert.ok(r5.code === 200 && r5.json.haengt && r5.json.weitergabe.chat.ok && !r5.json.weitergabe.wunsch.ok && /^Wunsch: Notiz-Dienst nicht erreichbar/.test(r5.json.weitergabe.wunsch.fehler) && F.lesen(f5.id).antwort.wahl === 'Nein');
  assert.ok((await api([])).json.haengt.some((f) => f.id === f5.id) && !(await api([])).json.offen.some((f) => f.id === f5.id), 'Karte unter „haengt“');
  aufrufe.length = 0; wunschKaputt = false;
  const w5 = await api([f5.id, 'weitergeben'], 'POST', {});
  assert.ok(w5.json.ok && !w5.json.haengt); assert.deepEqual(aufrufe.map((a) => a[0]), ['wunsch'], 'nur der gescheiterte Haken noch einmal');
  const ohne = fragenSchnittstelle({}), f6 = F.anlegen({ titel: 'Ohne', frage: '?', janein: true, chat: CHAT, wunsch: 4714 });
  const r6 = await rufe(ohne.fragenApi, [f6.id, 'antwort'], 'POST', { wahl: 'Ja' });
  assert.ok(r6.json.ok && !r6.json.haengt && r6.json.weitergabe.chat === null && r6.json.weitergabe.wunsch === null && F.lesen(f6.id).status === 'beantwortet');
  const fremd = await rufe((req, res, teile) => S.fragenApi(req, res, teile, () => false), [F.anlegen({ titel: 'Fremd', frage: '?', janein: true }).id, 'antwort'], 'POST', { wahl: 'Ja' });
  assert.equal(fremd.code, 403, 'Antwort nur von der eigenen Seite');
});

test('Wahlkarten über den Server: Antwort an den Agent-Chat und als Notiz an den Wunsch, Bilder, Scheitern und Noch einmal senden, --chat auto', { timeout: 60000 }, async () => {
  rmSync(FRAGEN, { recursive: true, force: true });
  const port = await freierPort(), basis = `http://localhost:${port}`, o = (n) => join(T, n);
  writeFileSync(o('antworten.json'), JSON.stringify(Array(10).fill('Danke, ist angekommen.')));   // der Ersatz-Claude antwortet ohne Werkzeug (sonst Karte für ein Write)
  server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: CLOG, ERSATZ_ANTWORTEN: o('antworten.json'),
    CODEX_BIN: join(hier, 'ersatz-codex.mjs'), AGENT_MODEL: '', ENGINE_STAND_ORDNER: o('w'), ENGINE_AGENTEN_WURZELN: o('c'), ENGINE_PAPIERKORB: o('korb'), ENGINE_EINSTELLUNGEN: o('e.json'),
    ENGINE_KONTEN_HEIM: o('heim'), ENGINE_T3_EINSTELLUNGEN: o('t3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_LAGER_ORDNER: o('lager'), ENGINE_ASSETS_ORDNER: o('assets'), ENGINE_NICHT_OEFFNEN: '1' } });
  assert.ok(await bis(async () => { try { return (await fetch(`${basis}/api/engine`)).ok; } catch { return false; } }, 10000), 'Server läuft');
  const api = async (pfad, k) => { const r = await fetch(`${basis}/api/app/fragen${pfad}`, k === undefined ? {} : { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(k) }); return { code: r.status, json: await r.json().catch(() => null), r }; };
  const { id: chat } = await (await fetch(`${basis}/api/app/agent/neu`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify({ modell: 'haiku', modus: 'fragen' }) })).json();
  const nachrichten = () => zeilen(CLOG).filter((z) => z.nachricht).map((z) => z.nachricht);

  // anlegen mit Bildern; das Original darf danach verschwinden
  const a = join(T, 'entwurf-a.png'), b = join(T, 'entwurf-b.png'); writeFileSync(a, PNG); writeFileSync(b, PNG);
  const f1 = F.anlegen({ titel: 'Kappen-Werkzeug', frage: 'Wo soll das Werkzeug wohnen?', wahl: [{ k: 'A', text: 'Eigene Seite' }, { k: 'B', text: 'Blatt' }], empfehlung: 'A', bilder: [`${a}::A::Eigene Seite`, `${b}::B::Blatt`], wunsch: 4711, chat });
  rmSync(a); rmSync(b);
  const liste = (await api('')).json;
  assert.deepEqual([liste.offen.length, liste.offen[0].id, liste.offen[0].bilder[0].url], [1, f1.id, `/api/app/fragen/${f1.id}/bild/bild-1.png`]);
  const bild = await fetch(`${basis}/api/app/fragen/${f1.id}/bild/bild-1.png`);
  assert.deepEqual([bild.status, bild.headers.get('content-type'), Buffer.from(await bild.arrayBuffer()).equals(PNG)], [200, 'image/png', true], 'Bild kommt, auch ohne Original');
  assert.equal((await fetch(`${basis}/api/app/fragen/${f1.id}/bild/bild-9.png`)).status, 404);
  const fremd = await fetch(`${basis}/api/app/fragen/${f1.id}/antwort`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://fremd.example' }, body: '{"wahl":"A"}' });
  assert.equal(fremd.status, 403, 'fremde Seite darf nicht antworten');

  // Antwort: gespeichert, an den Chat und als Notiz an den Wunsch
  const r = await api(`/${f1.id}/antwort`, { wahl: 'B', text: 'aber mit Vorschau' });
  assert.ok(r.code === 200 && r.json.ok && !r.json.haengt && r.json.weitergabe.chat.ok && r.json.weitergabe.wunsch.ok, JSON.stringify(r.json));
  assert.ok(await bis(() => nachrichten().some((t) => t.includes('Kappen-Werkzeug') && t.includes('Wahl B (Blatt), dazu: aber mit Vorschau'))), 'Antwort im Chat angekommen');
  assert.deepEqual(zeilen(ZLOG).map((z) => z.nr), ['4711']); assert.ok(zeilen(ZLOG)[0].text.startsWith(`${N.kurz}: Antwort auf „Kappen-Werkzeug“: Wahl B (Blatt), dazu: aber mit Vorschau`), zeilen(ZLOG)[0].text);
  assert.ok((await api('')).json.beantwortet.some((f) => f.id === f1.id) && !(await api('')).json.offen.length);
  assert.equal((await api(`/${f1.id}/antwort`, { wahl: 'A' })).code, 409, 'nicht zweimal');
  assert.ok(await bis(async () => JSON.parse(readFileSync(join(AGENT, `${chat}.json`), 'utf8')).verlauf.filter((e) => e.typ === 'fertig').length === 1), 'Zug zur Antwort fertig');

  // Notiz-Dienst nicht erreichbar: Antwort bleibt, Karte hängt, „Noch einmal senden“ schickt nur die Notiz
  const f2 = F.anlegen({ titel: 'Display', frage: 'Display in Ordnung?', janein: true, wunsch: 4712, chat }); writeFileSync(ZFEHLER, '1');
  const vorher = nachrichten().length, h = await api(`/${f2.id}/antwort`, { wahl: 'Ja' });
  assert.ok(h.json.haengt && h.json.weitergabe.chat.ok && !h.json.weitergabe.wunsch.ok && /^Wunsch: .*nicht erreichbar/.test(h.json.weitergabe.wunsch.fehler), JSON.stringify(h.json.weitergabe));
  assert.ok((await api('')).json.haengt.some((f) => f.id === f2.id));
  assert.ok(await bis(() => nachrichten().length === vorher + 1)); rmSync(ZFEHLER);
  assert.ok(await bis(async () => JSON.parse(readFileSync(join(AGENT, `${chat}.json`), 'utf8')).verlauf.filter((e) => e.typ === 'fertig').length === 2), 'Zug zur zweiten Antwort fertig');
  const w = await api(`/${f2.id}/weitergeben`, {});
  assert.ok(w.json.ok && !w.json.haengt && w.json.weitergabe.wunsch.ok); await warte(300);
  assert.equal(nachrichten().length, vorher + 1, 'nicht noch einmal an den Chat'); assert.equal(zeilen(ZLOG).filter((z) => z.nr === '4712').length, 2);
  // Chat gibt es nicht: Antwort bleibt, Fehler „Chat: …“
  const f3 = F.anlegen({ titel: 'Weg', frage: 'Chat weg?', wahl: ['A', 'B'], chat: '00000000-0000-4000-8000-000000000000' });
  const c = await api(`/${f3.id}/antwort`, { text: 'nur Text' });
  assert.ok(c.json.ok && c.json.haengt && /^Chat: /.test(c.json.weitergabe.chat.fehler) && F.lesen(f3.id).antwort.text === 'nur Text', JSON.stringify(c.json.weitergabe));

  // Befehl der Agenten und --chat auto: ENGINE_GESPRAECH (gibt der Agent-Chat jedem Motor mit), sonst der eine arbeitende Chat
  const cli = (env, ...x) => spawnSync(process.execPath, [join(wurzel, 'werkzeuge', 'frage.mjs'), ...x], { encoding: 'utf8', env: { ...process.env, ...env } });
  const c1 = cli({}, 'neu', 'Gedrehtes Display', '--frage', 'Gedreht in Ordnung?', '--janein', '--wunsch', '737');
  assert.ok(c1.status === 0 && /steht auf den Wahlkarten/.test(c1.stdout), c1.stdout + c1.stderr);
  assert.match(cli({}, 'liste').stdout, /Gedrehtes Display.*Ja · Nein/);
  const c2 = cli({ ENGINE_GESPRAECH: 'aaaaaaaa-0000-4000-8000-000000000009' }, 'neu', 'Mit Kennung', '--frage', '?', '--janein', '--chat', 'auto');
  assert.ok(c2.status === 0 && F.alle().find((f) => f.titel === 'Mit Kennung').herkunft.chat === 'aaaaaaaa-0000-4000-8000-000000000009', c2.stdout + c2.stderr);
  assert.throws(() => F.anlegen({ titel: 'Auto0', frage: '?', janein: true, chat: 'auto' }), /kein Chat der Engine arbeitet/, 'ohne Kennung und ohne arbeitenden Chat: Fehler mit Anleitung');
  const gespraech = (id, st) => writeFileSync(join(AGENT, `${id}.json`), JSON.stringify({ id, zeit: Date.now(), verlauf: [{ typ: 'status', status: st }] }));
  gespraech('aaaaaaaa-0000-4000-8000-000000000001', 'denkt');
  assert.equal(F.anlegen({ titel: 'Auto', frage: '?', janein: true, chat: 'auto' }).herkunft.chat, 'aaaaaaaa-0000-4000-8000-000000000001', 'der eine arbeitende Chat');
  gespraech('aaaaaaaa-0000-4000-8000-000000000002', 'wartet');
  assert.throws(() => F.anlegen({ titel: 'Auto2', frage: '?', janein: true, chat: 'auto' }), /2 Chats der Engine arbeiten/, 'bei zwei arbeitenden Chats keine Vermutung');
  assert.ok(existsSync(join(FRAGEN, `${f1.id}.json`)));
});

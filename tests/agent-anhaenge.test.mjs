// Anhänge und Vorschläge im Agent-Chat, ohne echtes Modell: Hochladen (Arten, Grenzen, fremde Seiten, Namen),
// Weitergabe an Codex (Bilder als localImage, Pfade im Text) und Claude (Pfade, ansehen mit Read), nur Anhänge ohne Text, Nachschieben
// während der Arbeit, fehlende Kennungen, Papierkorb beim Entfernen, Vorschläge aus engine.json und ihre Bereinigung.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { ANHANG_MAX, ANHANG_MB, anhangSpeichern, anhangVon, sauberName } from '../werkzeuge/anhaenge.mjs';
import { vorschlaegeListe } from '../werkzeuge/agent.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-anhaenge-')), LOG = join(tmp, 'codex.jsonl'), PROTOKOLL = join(tmp, 'claude.jsonl'), ANHAENGE = join(tmp, 'agent', 'anhaenge'), KORB = join(tmp, 'papierkorb');
const port = await freierPort(), basis = `http://localhost:${port}`;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore',
  env: { ...process.env, PORT: String(port), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: LOG, CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: PROTOKOLL,
    AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: KORB,
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_CLAUDE_KONTO: '' } });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
const hoch = async (name, daten, kopf = {}) => { const r = await fetch(`${basis}/api/app/agent/anhang?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/octet-stream', ...kopf }, body: daten }); return { code: r.status, ...(await r.json().catch(() => ({}))) }; };
const zeilen = (d) => { try { return readFileSync(d, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const zuege = () => zeilen(LOG).filter((z) => z.an === 'turn/start' || z.an === 'turn/steer');
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
async function bereit() { for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); return; } catch { await warte(100); } } throw new Error('Server startet nicht'); }
async function mitlesen(id) {
  const ereignisse = [], c = new AbortController();
  (async () => {
    try {
      const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
      for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ereignisse.push(JSON.parse(b.slice(6))); } }
    } catch { /* abgebrochen */ }
  })();
  await bis(() => ereignisse.length > 0);
  return { typ: (t) => ereignisse.filter((e) => e.typ === t), zu: () => c.abort() };
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), PDF = Buffer.from('%PDF-1.4\n%probe\n');

test('Namen, Ablage und Kennungen (ohne Server)', () => {
  assert.equal(sauberName('Platine (neu).PNG'), 'Platine-neu.png');
  assert.equal(sauberName('../../böse/Messung 1.pdf'), 'Messung-1.pdf');
  assert.equal(sauberName('C:\\Fotos\\Übersicht.jpeg'), 'Übersicht.jpeg');
  assert.equal(sauberName('.png'), 'Anhang.png');
  for (const n of ['x.svg', 'x.html', 'x', 'x.png.exe', '']) assert.equal(sauberName(n), null, n);
  const ordner = mkdtempSync(join(tmp, 'einzeln-')), jetzt = new Date(2026, 10, 16, 3, 4, 5);
  const a = anhangSpeichern(ordner, 'Ton.mp3', Buffer.from('a'), jetzt), b = anhangSpeichern(ordner, 'Ton.mp3', Buffer.from('b'), jetzt);
  assert.deepEqual([a.ref, b.ref], ['2026-11-16-03-04-05-Ton.mp3', '2026-11-16-03-04-05-Ton-2.mp3'], 'gleicher Name, gleiche Sekunde: nichts überschrieben');
  assert.equal(readFileSync(join(ordner, 'anhaenge', a.ref), 'utf8'), 'a');
  assert.deepEqual(anhangVon(ordner, a.ref), { ref: a.ref, pfad: join(ordner, 'anhaenge', a.ref), art: 'ton', groesse: 1, name: 'Ton.mp3' });
  for (const r of ['../x.png', 'anhaenge/x.png', '.png', 'fehlt.png', a.ref.replace('.mp3', '.txt'), 42, null]) assert.equal(anhangVon(ordner, r), null, String(r));
  assert.equal(anhangSpeichern(ordner, 'x.png', Buffer.alloc(0)).fehler, 'leer');
  assert.equal(anhangSpeichern(ordner, 'x.png', Buffer.alloc(ANHANG_MAX + 1)).code, 413);
});

test('Vorschläge: aus engine.json, bereinigt, höchstens sechs', async () => {
  assert.deepEqual(vorschlaegeListe(['  Was  liegt\nim Lager? ', { text: 'Assets', symbol: 'box' }, { text: 'Böses Symbol', symbol: '<svg>' }, { text: '' }, 7, null, { symbol: 'x' }, 'c', 'd', 'e', 'f']),
    [{ text: 'Was liegt im Lager?' }, { text: 'Assets', symbol: 'box' }, { text: 'Böses Symbol' }, { text: 'c' }, { text: 'd' }, { text: 'e' }]);
  assert.deepEqual(vorschlaegeListe(undefined), []);
  assert.equal(vorschlaegeListe([{ text: 'x'.repeat(500) }])[0].text.length, 200);
  await bereit();
  const d = await (await fetch(`${basis}/api/app/agent`)).json(), engine = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
  assert.deepEqual(d.vorschlaege, vorschlaegeListe(engine.agent?.vorschlaege), 'GET zeigt die Vorschläge der Engine');
  assert.deepEqual(d.anhang, { mb: ANHANG_MB, arten: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'mp4', 'mov', 'm4v', 'webm'], je: 8 });
});

test('Hochladen: Arten, Grenzen, nur von der eigenen Seite', async () => {
  await bereit();
  const a = await hoch('Platine (neu).png', PNG);
  assert.equal(a.code, 200, JSON.stringify(a));
  assert.match(a.ref, /^\d{4}(-\d{2}){5}-Platine-neu\.png$/);
  assert.deepEqual([a.name, a.art, a.groesse], ['Platine-neu.png', 'bild', PNG.length]);
  assert.deepEqual(readFileSync(join(ANHAENGE, a.ref)), PNG);
  const weg = await hoch('../../böse/Messung 1.PDF', PDF);
  assert.equal(weg.code, 200); assert.ok(existsSync(join(ANHAENGE, weg.ref)) && weg.ref.endsWith('-Messung-1.pdf'), weg.ref);
  for (const n of ['x.svg', 'seite.html', 'ohne']) { const r = await hoch(n, PNG); assert.equal(r.code, 400, n); assert.match(r.fehler, /^Nur Bild, PDF, Ton oder Video/); }
  assert.deepEqual(await hoch('leer.png', Buffer.alloc(0)), { code: 400, fehler: 'leer' });
  const voll = await hoch('genau.mp4', Buffer.alloc(ANHANG_MAX, 1));
  assert.equal(voll.code, 200, 'genau 20 MB gehen'); assert.equal(voll.groesse, ANHANG_MAX);
  assert.deepEqual(await hoch('gross.mp4', Buffer.alloc(ANHANG_MAX + 1, 1)), { code: 413, fehler: `zu groß (höchstens ${ANHANG_MB} MB)` });
  assert.equal((await hoch('fremd.png', PNG, { Origin: 'http://fremd.example' })).code, 403, 'fremde Seite');
  assert.equal((await hoch('fremd.png', PNG, { 'Sec-Fetch-Site': 'cross-site' })).code, 403, 'fremde Seite ohne Origin');
  const json = await fetch(`${basis}/api/app/agent/neu`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: '{}' });
  assert.equal(json.status, 403, 'andere Wege verlangen weiter JSON');
  assert.equal(readdirSync(ANHAENGE).length, 3, 'nur die drei gültigen Dateien liegen da');
});

// Zwei größere Anhänge gleichzeitig: Mit „Connection: close“ zum Dienst meldete der Web-Server bei einer von zwei Anfragen
// „write EPIPE“ (502), obwohl der Dienst die Datei gespeichert und mit 200 geantwortet hatte (gefunden im echten Chrome, 16.11.2026)
test('Hochladen: mehrere Anhänge gleichzeitig kommen alle an', async () => {
  await bereit();
  const a = Buffer.alloc(40330, 1), b = Buffer.alloc(21958, 2), codes = {};
  for (let i = 0; i < 60; i++) for (const r of await Promise.all([hoch('a.png', a), hoch('b.pdf', b), hoch('c.mp3', b)])) codes[r.code] = (codes[r.code] ?? 0) + 1;
  assert.deepEqual(codes, { 200: 180 });
});

test('Codex: Bilder als localImage, Pfade im Text, nur Anhänge, Nachschieben, fehlende Kennung', async () => {
  await bereit();
  const bild = await hoch('Platine.jpg', PNG), pdf = await hoch('Messprotokoll.pdf', PDF);
  const { id } = await post('/api/app/agent/neu', { modell: 'gpt-6.1-terra' });
  const s = await mitlesen(id);
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: 'Passt das?', anhaenge: [bild.ref, pdf.ref] })).ok, true);
  assert.ok(await bis(() => s.typ('fertig').length === 1));
  const z = zuege().at(-1).params.input, pb = join(ANHAENGE, bild.ref), pp = join(ANHAENGE, pdf.ref);
  assert.equal(z[0].text, `Passt das?\n\n(Anhänge ${N.von}, Bilder hängen direkt an dieser Nachricht, alles andere öffnest du über den Pfad: ${pb} (Bild), ${pp} (PDF))`);
  assert.deepEqual(z.slice(1), [{ type: 'localImage', path: pb }], 'nur das Bild hängt direkt an');
  const ich = s.typ('ich').at(-1);
  assert.equal(ich.text, 'Passt das?');
  assert.deepEqual(ich.anhaenge, [{ ref: bild.ref, name: 'Platine.jpg', art: 'bild', groesse: PNG.length, pfad: pb }, { ref: pdf.ref, name: 'Messprotokoll.pdf', art: 'pdf', groesse: PDF.length, pfad: pp }]);
  // nur Anhänge, ohne Text: im Verlauf leer, der Agent bekommt einen kurzen Satz
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: '  ', anhaenge: [bild.ref] })).ok, true);
  assert.ok(await bis(() => s.typ('fertig').length === 2));
  assert.ok(zuege().at(-1).params.input[0].text.startsWith(`Hier ist ein Anhang.\n\n(Anhang ${N.von}, `), zuege().at(-1).params.input[0].text);
  assert.equal(s.typ('ich').at(-1).text, '');
  // fehlende oder fremde Kennung, zu viele: nichts geht hinaus
  const vorher = zuege().length;
  assert.match((await post(`/api/app/agent/${id}/senden`, { text: 'x', anhaenge: [bild.ref, '../codex.jsonl'] })).fehler, /^Anhang nicht gefunden: \.\.\/codex\.jsonl/);
  assert.match((await post(`/api/app/agent/${id}/senden`, { text: 'x', anhaenge: Array(9).fill(bild.ref) })).fehler, /^Höchstens 8 Anhänge/);
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: '', anhaenge: [] })).fehler, 'leer');
  assert.equal(zuege().length, vorher);
  // während der Arbeit: das Bild geht mit in den laufenden Zug
  await post(`/api/app/agent/${id}/senden`, { text: 'LANG arbeiten' });
  assert.ok(await bis(() => s.typ('status').at(-1)?.status === 'denkt'));
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: 'Und das hier', anhaenge: [bild.ref] })).nachgeschoben, true);
  assert.ok(await bis(() => zuege().some((x) => x.an === 'turn/steer' && /^Und das hier/.test(x.params.input[0].text) && x.params.input[1]?.type === 'localImage' && x.params.input[1].path === pb)));
  await post(`/api/app/agent/${id}/stopp`);
  // Entfernen: Gespräch und seine Anhänge in den Papierkorb
  const r = await post(`/api/app/agent/${id}/entfernen`);
  assert.equal(r.ok, true);
  assert.deepEqual(r.anhaenge.map((p) => basename(p)).sort(), [bild.ref, pdf.ref].sort());   // basename: unter Windows trennt „\“
  for (const ref of [bild.ref, pdf.ref]) assert.ok(!existsSync(join(ANHAENGE, ref)) && r.anhaenge.some((p) => p.endsWith(ref) && p.startsWith(KORB) && existsSync(p)), ref);
  s.zu();
});

test('Claude: Pfade und Read im Text, Hinweis bei Ton und Video', async () => {
  await bereit();
  const bild = await hoch('Foto.png', PNG), ton = await hoch('Aufnahme.m4a', Buffer.from('ton'));
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'lesen' });
  const s = await mitlesen(id);
  await post(`/api/app/agent/${id}/senden`, { text: 'Was hörst du?', kontext: 'Bereich Lager', anhaenge: [bild.ref, ton.ref] });
  assert.ok(await bis(() => s.typ('fertig').length === 1));
  const erwartet = `Was hörst du?\n\n(${N.Wer} sieht gerade: Bereich Lager)\n\n(Anhänge ${N.von}, Bilder und PDFs siehst du mit dem Werkzeug Read; Ton und Video zeigt Read nicht, dafür Befehle wie ffprobe oder ffmpeg, falls vorhanden: ${join(ANHAENGE, bild.ref)} (Bild), ${join(ANHAENGE, ton.ref)} (Ton))`;
  assert.ok(zeilen(PROTOKOLL).some((z) => z.nachricht === erwartet), JSON.stringify(zeilen(PROTOKOLL).filter((z) => z.nachricht).at(-1)));
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: '/clear', anhaenge: [bild.ref] })).ok, true);
  assert.ok(await bis(() => zeilen(PROTOKOLL).some((z) => typeof z.nachricht === 'string' && z.nachricht.startsWith(`/clear\n\n(Anhang ${N.von}, `))), 'mit Anhang ist /clear kein Befehl');
  s.zu();
});

test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });

// Agent-Chat ohne echtes Claude: Ersatz-Claude (tests/ersatz-claude.mjs) fragt vor einem Write, die Engine zeigt die Karte,
// während die Karte offen ist (stellt sie zurück, kommt sofort an), dazu die Vorgabe für neue Gespräche aus engine.json (agent.modell, agent.denken).
// Codex läuft hier als Ersatz (tests/ersatz-codex.mjs), damit nie ein echtes Codex startet; geprüft wird Codex in agent-codex.test.mjs.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');   // Text als Muster
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { vorgabe } from './engine-teile.mjs';   // Modell und Denkstufe aus engine.json, nie fest „opus, xhigh“
import { fileURLToPath } from 'node:url';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
// Name der Engine aus engine.json statt fest „Referenz Engine“, damit eine umbenannte Engine grün bleibt
const engineName = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).name, maskiert = engineName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tmp = mkdtempSync(join(tmpdir(), 'agent-')), protokoll = join(tmp, 'ersatz.jsonl'), ersatz = join(hier, 'ersatz-claude.mjs');
chmodSync(ersatz, 0o755);
const port = await freierPort(), basis = `http://localhost:${port}`;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore',
  env: { ...process.env, PORT: String(port), CLAUDE_BIN: ersatz, ERSATZ_PROTOKOLL: protokoll, CODEX_BIN: join(hier, 'ersatz-codex.mjs'), AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'papierkorb'),
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_CLAUDE_KONTO: '' } });
const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
async function bereit() { for (let i = 0; i < 60; i++) { try { await fetch(`${basis}/api/engine`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } } throw new Error('Server startet nicht'); }
// Ereignisstrom lesen, bis bedingung(e) zutrifft
async function warteAuf(id, bedingung, ms = 8000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }); const leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
  try {
    for (;;) {
      const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value);
      let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (!b.startsWith('data: ')) continue; const e = JSON.parse(b.slice(6)); const treffer = e.typ === 'anfang' ? [...e.verlauf, ...(e.offen ?? []).map((f) => ({ typ: 'frage', ...f }))].find(bedingung) : bedingung(e) && e; if (treffer) return treffer; }
    }
  } finally { clearTimeout(t); c.abort(); }
  throw new Error('Ereignis kam nicht');
}

test('Rückfrage-Karte: erlauben geht als allow zurück', async () => {
  await bereit();
  const { verfuegbar } = await (await fetch(`${basis}/api/app/agent`)).json(); assert.equal(verfuegbar, true);
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku' });
  assert.deepEqual(await post(`/api/app/agent/${id}/senden`, { text: 'Leg eine Datei an', kontext: 'Bereich Übersicht' }), { ok: true });
  const frage = await warteAuf(id, (e) => e.typ === 'frage');
  assert.equal(frage.name, 'Write'); assert.equal(frage.vorschau.neu, 'hallo');
  await post(`/api/app/agent/${id}/antwort`, { frage: frage.frage, erlauben: true });
  await warteAuf(id, (e) => e.typ === 'fertig');
  const zeilen = readFileSync(protokoll, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const args = zeilen.find((z) => z.args).args;
  for (const s of ['-p', '--input-format', 'stream-json', '--permission-prompt-tool', 'stdio', '--include-partial-messages']) assert.ok(args.includes(s), `Schalter ${s} fehlt`);
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
  assert.ok(zeilen.find((z) => z.nachricht).nachricht.endsWith(`(${N.Wer} sieht gerade: Bereich Übersicht)`));
  assert.equal(zeilen.find((z) => z.antwort).antwort.behavior, 'allow');
  const g = JSON.parse(readFileSync(join(tmp, 'agent', `${id}.json`), 'utf8'));
  assert.equal(g.sitzung, 'ersatz-sitzung'); assert.ok(g.verlauf.some((e) => e.typ === 'text' && e.text === 'Ich lege die Datei an.'));
});
test('Modus „Nur lesen“ lehnt ohne Karte ab', async () => {
  const { id } = await post('/api/app/agent/neu', { modus: 'lesen' });
  await post(`/api/app/agent/${id}/senden`, { text: 'Leg noch eine an' });
  await warteAuf(id, (e) => e.typ === 'fertig');
  const antworten = readFileSync(protokoll, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((z) => z.antwort);
  assert.equal(antworten.at(-1).antwort.behavior, 'deny');
});
// Modus „Arbeitet selbst“; „alles“ ist seit E-001 eine eigene Stufe, darum heißt das Unbekannte hier „irgendwas“
test('Modus „Arbeitet selbst“: keine Karte, der Schritt läuft; unbekannter Modus wird „fragen“', async () => {
  const antworten = () => readFileSync(protokoll, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((z) => z.antwort);
  const vorher = antworten().length;
  const { id } = await post('/api/app/agent/neu', { modus: 'selbst' });
  await post(`/api/app/agent/${id}/senden`, { text: 'Leg eine Datei an, ohne zu fragen' });
  await warteAuf(id, (e) => e.typ === 'fertig');
  assert.equal(antworten().length, vorher + 1); assert.equal(antworten().at(-1).antwort.behavior, 'allow');
  const g = JSON.parse(readFileSync(join(tmp, 'agent', `${id}.json`), 'utf8'));
  assert.equal(g.modus, 'selbst'); assert.ok(!g.verlauf.some((e) => e.typ === 'frage'), 'es gab keine Karte');
  assert.equal((await post(`/api/app/agent/${id}/modus`, { modus: 'irgendwas' })).modus, 'fragen');
});
test('Wechsel auf „Arbeitet selbst“ erlaubt die Karte, die gerade wartet', async () => {
  const { id } = await post('/api/app/agent/neu', {});
  await post(`/api/app/agent/${id}/senden`, { text: 'Leg eine Datei an' });
  await warteAuf(id, (e) => e.typ === 'frage');
  assert.equal((await post(`/api/app/agent/${id}/modus`, { modus: 'selbst' })).modus, 'selbst');
  await warteAuf(id, (e) => e.typ === 'fertig');
  const antworten = readFileSync(protokoll, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((z) => z.antwort);
  assert.equal(antworten.at(-1).antwort.behavior, 'allow');
});
test('Nachricht bei offener Karte stellt sie zurück und kommt sofort an', async () => {
  const { id } = await post('/api/app/agent/neu');
  await post(`/api/app/agent/${id}/senden`, { text: 'Leg eine Datei an' });
  await warteAuf(id, (e) => e.typ === 'frage');
  assert.deepEqual(await post(`/api/app/agent/${id}/senden`, { text: 'was änderst du genau?', kontext: 'Bereich Agenten' }), { ok: true, zurueckgestellt: true });
  await warteAuf(id, (e) => e.typ === 'text' && e.text === 'Zur Frage: was änderst du genau?');   // käme nie, wenn die Nachricht hinter der Karte hinge
  const zeilen = readFileSync(protokoll, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), a = zeilen.filter((z) => z.antwort).at(-1).antwort;
  assert.equal(a.behavior, 'deny'); assert.ok(a.message.includes(`was änderst du genau?\n\n(${N.Wer} sieht gerade: Bereich Agenten)`), a.message);
  assert.equal(zeilen.filter((z) => /was änderst/.test(z.nachricht ?? '')).length, 0, 'nicht zusätzlich hinten angehängt');
});
test('Vorgabe aus engine.json: Modell und Denkstufe (agent.modell, agent.denken)', async () => {
  const d = await (await fetch(`${basis}/api/app/agent`)).json();
  assert.deepEqual([d.vorgabe.modell, d.vorgabe.denken, d.vorgabe.modus], [vorgabe.modell, vorgabe.denken, 'fragen']);   // dazu Konto und Rechte
  const { id } = await post('/api/app/agent/neu', { modus: 'lesen' });
  await post(`/api/app/agent/${id}/senden`, { text: 'Hallo' });
  await warteAuf(id, (e) => e.typ === 'fertig');
  const args = readFileSync(protokoll, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((z) => z.args).at(-1).args;
  assert.equal(args[args.indexOf('--model') + 1], vorgabe.modell); if (vorgabe.denken) assert.equal(args[args.indexOf('--effort') + 1], vorgabe.denken);
  assert.match(args[args.indexOf('--append-system-prompt') + 1], new RegExp(`${maskiert}.*${re(N.Wer)} sieht gerade.*Bildschirmfoto`, 's'));
  // Beleg:
  assert.match(args[args.indexOf('--append-system-prompt') + 1], /!\[Titel\]\(ausgabe\/<pfad>\).*mp4.*wav.*PDFs/s, 'der Agent weiß, wie er Medien zeigt');
});
test('Entfernen legt das Gespräch in den Papierkorb', async () => {
  const { id } = await post('/api/app/agent/neu', { modus: 'lesen' });
  await post(`/api/app/agent/${id}/senden`, { text: 'Hallo' });   // eine Datei hat erst ein Gespräch mit Nachricht
  await warteAuf(id, (e) => e.typ === 'fertig');
  const r = await post(`/api/app/agent/${id}/entfernen`);
  assert.ok(r.papierkorb.startsWith(join(tmp, 'papierkorb')));
  const erste = readFileSync(r.papierkorb, 'utf8'); copyFileSync(r.papierkorb, join(tmp, 'agent', `${id}.json`));
  const r2 = await post(`/api/app/agent/${id}/entfernen`);
  assert.notEqual(r2.papierkorb, r.papierkorb, 'eigener Name'); assert.equal(readFileSync(r.papierkorb, 'utf8'), erste, 'erste Fassung unverändert');
});
test('Claude-Kontolimit mit subtype success und is_error true bleibt als Fehlermeldung sichtbar', async () => {
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'lesen' });
  await post(`/api/app/agent/${id}/senden`, { text: 'PRUEFE_KONTOLIMIT' });
  const e = await warteAuf(id, (e) => e.typ === 'fehler');
  assert.equal(e.text, 'Kontolimit erreicht (Prüfung)');
  await warteAuf(id, (e) => e.typ === 'fertig');
});
// Erst warten, bis der Server weg ist, dann löschen; dazu Wiederholungen beim Löschen
test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

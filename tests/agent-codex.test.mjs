// Thread nur lesen mit Rückfragen, Text Stück für Stück, Ereignis „motor“, Datei ablehnen, Befehl immer erlauben, Nur lesen, Kachel auf
// der Agenten-Wand, Nachricht in den laufenden Zug, Stopp und weiter im selben Thread, Modell- und Denkstufenwahl, veraltetes Modell,
// Motorwechsel mit Vorspann. Kostet nichts, braucht kein Netz.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { vorgabe } from './engine-teile.mjs';   // Modell und Denkstufe aus engine.json, nie fest „opus, xhigh“
import { fileURLToPath } from 'node:url';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
// Name der Engine aus engine.json statt fest „Referenz Engine“, damit eine umbenannte Engine grün bleibt
const engineName = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).name;
const tmp = mkdtempSync(join(tmpdir(), 'agent-codex-')), LOG = join(tmp, 'codex.jsonl'), ORDNER = join(tmp, 'agent');
const port = await freierPort(), basis = `http://localhost:${port}`;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore',
  env: { ...process.env, PORT: String(port), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: LOG, CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'),
    AGENT_MODEL: '', ENGINE_AGENT_ORDNER: ORDNER, ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'papierkorb'),
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_CLAUDE_KONTO: '' } });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, json: await r.json() }; };
const holen = async (p) => (await fetch(basis + p)).json();
const zeilen = () => { try { return readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const zuege = () => zeilen().filter((z) => z.an === 'turn/start');
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
async function bereit() { for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); return; } catch { await warte(100); } } throw new Error('Server startet nicht'); }
// Ereignisstrom eines Gesprächs mitschreiben (erstes Ereignis: anfang)
async function mitlesen(id) {
  const ereignisse = [], c = new AbortController();
  (async () => {
    try {
      const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
      for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ereignisse.push(JSON.parse(b.slice(6))); } }
    } catch { /* abgebrochen */ }
  })();
  await bis(() => ereignisse.length > 0);
  return { ereignisse, typ: (t) => ereignisse.filter((e) => e.typ === t), zu: () => c.abort() };
}
// Ein Gespräch ohne Nachricht hat noch keine Datei: seine Einstellungen stehen im „anfang“ des Ereignisstroms
async function anfang(id) { const s = await mitlesen(id); s.zu(); return s.ereignisse[0]; }

test('Vorgabe aus engine.json (agent.modell, agent.denken) und Modell-Liste von Codex', async () => {
  await bereit();
  const d = await holen('/api/app/agent');
  assert.equal(d.verfuegbar, true); assert.deepEqual(d.motoren, { claude: true, codex: true });
  assert.deepEqual([d.vorgabe.modell, d.vorgabe.denken, d.vorgabe.modus], [vorgabe.modell, vorgabe.denken, 'fragen']);   // dazu Konto und Rechte
  // Claude-Modelle von Claude Code selbst (Ersatz-Claude mit Auszug der echten Liste), ohne „default“
  assert.equal(d.modelle.claude.map((m) => m.id).join(), 'opus,fable,sonnet,haiku,claude-fable-5-1,claude-haiku-4-5-20251001'); assert.equal(d.modelle.claudeEcht, true); assert.equal(d.modelle.echt, true);
  const cm = d.modelle.codex;
  assert.equal(cm.map((m) => m.id).join(), 'gpt-6.1-sol,gpt-6-astra,gpt-6.1-terra,gpt-6-luna', 'ohne verstecktes Modell');
  assert.equal(cm.find((m) => m.id === 'gpt-6.1-terra').denken.join(), 'low,medium,high,xhigh'); assert.equal(cm.find((m) => m.id === 'gpt-6.1-terra').vorgabe, 'medium');
  assert.equal(cm.filter((m) => m.standard).map((m) => m.id).join(), 'gpt-6.1-sol'); assert.ok(cm[0].beschreibung);
  assert.ok(d.leer.length > 10, 'Satz im leeren Chat aus engine.json');
  for (const o of [{}, { modell: 'gpt-erfunden' }, { modell: 'gpt-5.6-alt' }]) {   // ohne Modell oder mit unbekannter Kennung: die Vorgabe
    const { json: { id } } = await post('/api/app/agent/neu', o), g = await anfang(id);
    assert.deepEqual([g.modell, g.denken], [vorgabe.modell, vorgabe.denken], JSON.stringify(o));
  }
  const { json: { id } } = await post('/api/app/agent/neu', { modell: 'haiku', denken: '' }), g = await anfang(id);
  assert.deepEqual([g.modell, g.denken], ['haiku', ''], 'eigene Wahl gewinnt');
});

test('Codex: Thread nur lesen mit Rückfragen, Karten, Agenten-Wand, Nachschieben, Stopp und weiter', async () => {
  const { json: { id } } = await post('/api/app/agent/neu', { modell: 'gpt-6.1-terra', denken: 'low' });
  const s = await mitlesen(id);
  assert.equal((await post(`/api/app/agent/${id}/senden`, { text: 'Sag Hallo' })).json.ok, true);
  assert.ok(await bis(() => s.typ('fertig').length === 1), 'Antwort kam nicht');
  assert.equal(s.typ('stueck').map((e) => e.text).join(''), `Hallo ${N.kurz}`); assert.equal(s.typ('text').at(-1).text, `Hallo ${N.kurz}`);
  const m = s.typ('motor').at(-1); assert.deepEqual([m.motor, m.modell, m.denken, m.vorgabe], ['codex', 'gpt-6.1-terra', 'low', 'xhigh']);
  const start = zeilen().find((z) => z.an === 'thread/start').params, zug = zuege()[0].params;
  assert.deepEqual([start.sandbox, start.approvalPolicy, start.model, start.cwd], ['read-only', 'on-request', 'gpt-6.1-terra', wurzel]);
  assert.ok(start.developerInstructions.includes(engineName), `Name „${engineName}“ fehlt im Systemtext`); assert.ok(start.developerInstructions.includes(`${N.Wer} sieht gerade`)); assert.match(start.developerInstructions, /Bildschirmfoto/);
  assert.deepEqual([zug.model, zug.effort, zug.input[0].text, zug.threadId], ['gpt-6.1-terra', 'low', 'Sag Hallo', 'faden-1']);
  const spaeter = await mitlesen(id); spaeter.zu();   // wer später dazukommt, sieht das Modell im Anfang, nicht im Verlauf
  assert.equal(spaeter.ereignisse[0].motor?.modell, 'gpt-6.1-terra'); assert.ok(!spaeter.ereignisse[0].verlauf.some((e) => e.typ === 'motor'));
  // Dateiänderung: Karte, Ablehnen geht als decline
  await post(`/api/app/agent/${id}/senden`, { text: 'DATEI anlegen' });
  assert.ok(await bis(() => s.typ('frage').length === 1), 'keine Karte');
  const f = s.typ('frage')[0]; assert.equal(f.name, 'Edit'); assert.match(f.vorschau.neu, /\+hallo/); assert.equal(f.satz, 'ändert lager/probe/eintrag.json');
  assert.equal(s.typ('status').at(-1).status, 'wartet');
  await post(`/api/app/agent/${id}/antwort`, { frage: f.frage, erlauben: false });
  assert.ok(await bis(() => zeilen().some((z) => z.entscheidung === 'decline') && s.typ('fertig').length === 2));
  assert.ok(s.typ('werkzeug-ende').some((e) => e.ok === false)); assert.ok(s.typ('entschieden').some((e) => e.erlaubt === false && !e.zurueck));
  // Befehl: „Immer in diesem Gespräch“ merkt sich die Engine, nur für den Befehlsanfang; Codex bekommt „accept“, nie
  // „acceptForSession“ (sonst gäbe Codex selbst mehr frei). Danach ohne Karte: Codex fragt, die Engine sagt selbst „accept“.
  await post(`/api/app/agent/${id}/senden`, { text: 'BEFEHL eins' });
  assert.ok(await bis(() => s.typ('frage').length === 2)); assert.equal(s.typ('frage')[1].name, 'Bash'); assert.match(s.typ('frage')[1].vorschau.befehl, /stand\.mjs probe/);
  assert.deepEqual(s.typ('frage')[1].immer, ['node werkzeuge/stand.mjs'], 'die Karte sagt, was „Immer“ freigibt');
  await post(`/api/app/agent/${id}/antwort`, { frage: s.typ('frage')[1].frage, erlauben: true, immer: true });
  assert.ok(await bis(() => zeilen().filter((z) => z.entscheidung === 'accept').length === 1 && s.typ('fertig').length === 3));
  assert.deepEqual(s.typ('entschieden').at(-1).schluessel, ['node werkzeuge/stand.mjs']);
  await post(`/api/app/agent/${id}/senden`, { text: 'BEFEHL zwei' });
  assert.ok(await bis(() => s.typ('fertig').length === 4)); assert.equal(s.typ('frage').length, 2); assert.equal(zeilen().filter((z) => z.entscheidung === 'accept').length, 2);
  assert.ok(!zeilen().some((z) => /ForSession|for_session/.test(z.entscheidung ?? '')), 'nie acceptForSession');
  // Nur lesen: ablehnen ohne Karte. Zug mit on-request statt never: Mit never blockt Codex jeden MCP-Aufruf, auch die App-Werkzeuge (E-017)
  await post(`/api/app/agent/${id}/modus`, { modus: 'lesen' });
  await post(`/api/app/agent/${id}/senden`, { text: 'DATEI zwei' });
  assert.ok(await bis(() => s.typ('fertig').length === 5)); assert.equal(s.typ('frage').length, 2);
  assert.equal(zeilen().filter((z) => z.entscheidung === 'decline').length, 2); assert.equal(zuege().at(-1).params.approvalPolicy, 'on-request');
  await post(`/api/app/agent/${id}/modus`, { modus: 'fragen' });
  // Während der Arbeit: Kachel auf der Agenten-Wand, Nachricht in den laufenden Zug (turn/steer), Stopp, dann weiter im selben Thread
  await post(`/api/app/agent/${id}/senden`, { text: 'LANG arbeiten' });
  assert.ok(await bis(() => s.typ('status').at(-1)?.status === 'denkt'));
  const k = (await holen('/api/app/agenten')).agenten.find((a) => a.id === `codex-${id}`);
  assert.deepEqual([k?.status, k?.motor, k?.gespraech, k?.herkunft], ['arbeitet', 'codex', id, 'engine']);
  const nach = await post(`/api/app/agent/${id}/senden`, { text: 'Mach es in zwei Teilen' });
  assert.equal(nach.json.nachgeschoben, true);
  assert.ok(await bis(() => zeilen().some((z) => z.an === 'turn/steer' && z.params.input[0].text.startsWith('Mach es in zwei Teilen') && /^zug-/.test(z.params.expectedTurnId))), 'nicht in den Zug');
  assert.ok(await bis(() => s.typ('ich').some((e) => e.nachgeschoben === 'codex')), 'Nachricht ohne Zusatz „geht in den laufenden Zug“');   // kommt im Strom, nicht in der Antwort: warten
  await post(`/api/app/agent/${id}/stopp`);
  assert.ok(await bis(() => s.typ('hinweis').length >= 1 && s.typ('status').at(-1)?.status === 'gestoppt'));
  await warte(300);
  await post(`/api/app/agent/${id}/senden`, { text: 'Sag Hallo' });
  assert.ok(await bis(() => s.typ('fertig').length === 6)); assert.ok(zeilen().some((z) => z.an === 'thread/resume' && z.params.threadId === 'faden-1'));
  const fertig = (await holen('/api/app/agenten')).agenten.find((a) => a.id === `codex-${id}`);
  assert.deepEqual([fertig?.status, fertig?.letzter], ['fertig', `Hallo ${N.kurz}`]);
  const detail = await holen(`/api/app/agenten/codex-${id}`);
  assert.ok(detail.verlauf.some((e) => e.typ === 'nutzer' && e.text === 'Sag Hallo') && detail.verlauf.some((e) => e.typ === 'schritt' && e.ok === false));
  const g = JSON.parse(readFileSync(join(ORDNER, `${id}.json`), 'utf8'));
  assert.deepEqual([g.faden, g.motorZuletzt, g.modell], ['faden-1', 'codex', 'gpt-6.1-terra']);
  s.zu();
});

test('Codex: Modell und Denkstufe wählen, veraltetes Modell wird ersetzt', async () => {
  const { json: { id } } = await post('/api/app/agent/neu', { modell: 'gpt-6-astra' });
  const s = await mitlesen(id);
  const falsch = await post(`/api/app/agent/${id}/modell`, { modell: 'gpt-erfunden' });
  assert.deepEqual([falsch.code, falsch.json.fehler], [400, 'unbekanntes Modell']);
  assert.equal((await post(`/api/app/agent/${id}/denken`, { denken: 'quatsch' })).code, 400);
  assert.equal((await post(`/api/app/agent/${id}/denken`, { denken: 'ultra' })).json.denken, 'ultra');
  await post(`/api/app/agent/${id}/senden`, { text: 'Sag Hallo' });
  assert.ok(await bis(() => s.typ('fertig').length === 1));
  const z = zuege().at(-1).params, m = s.typ('motor').at(-1);
  assert.deepEqual([z.model, z.effort, m.modell, m.denken, m.vorgabe], ['gpt-6-astra', 'ultra', 'gpt-6-astra', 'ultra', 'xhigh']);
  await warte(100);
  const luna = await post(`/api/app/agent/${id}/modell`, { modell: 'gpt-6-luna' });   // Luna kann kein Ultra: Standard
  assert.deepEqual([luna.code, luna.json.modell, luna.json.denken], [200, 'gpt-6-luna', '']);
  assert.equal((await post(`/api/app/agent/${id}/denken`, { denken: 'ultra' })).json.denken, '');
  assert.equal((await post(`/api/app/agent/${id}/denken`, { denken: 'high' })).json.denken, 'high');
  await post(`/api/app/agent/${id}/denken`, { denken: '' });
  await warte(400);
  await post(`/api/app/agent/${id}/senden`, { text: 'Sag Hallo' });
  assert.ok(await bis(() => s.typ('fertig').length === 2));
  const z2 = zuege().at(-1).params, m2 = s.typ('motor').at(-1);
  assert.deepEqual([z2.model, z2.effort, m2.modell, m2.denken], ['gpt-6-luna', undefined, 'gpt-6-luna', 'xhigh'], 'ohne Stufe: Codex nimmt seine Vorgabe');
  s.zu();
  const alt = '11111111-2222-3333-4444-555555555555'; mkdirSync(ORDNER, { recursive: true });
  writeFileSync(join(ORDNER, `${alt}.json`), JSON.stringify({ id: alt, titel: 'Alt', zeit: Date.now(), modus: 'fragen', modell: 'gpt-4-weg', denken: 'max', sitzung: null, immer: [], verlauf: [] }));
  const a = await mitlesen(alt);
  await post(`/api/app/agent/${alt}/senden`, { text: 'Sag Hallo' });
  assert.ok(await bis(() => a.typ('fertig').length === 1));
  assert.ok(a.typ('modell').some((e) => e.modell === 'gpt-6.1-sol')); assert.ok(a.typ('hinweis').some((e) => /gpt-4-weg/.test(e.text)));
  assert.equal(zuege().at(-1).params.model, 'gpt-6.1-sol');
  a.zu();
});

test('Motorwechsel: Codex bekommt den Verlauf mit Claude als Vorspann', async () => {
  const { json: { id } } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'lesen' });   // im Modus „Nur lesen“ lehnt die Engine den Write des Ersatz-Claude ohne Karte ab
  const s = await mitlesen(id);
  await post(`/api/app/agent/${id}/senden`, { text: 'Erste Frage an Claude' });
  assert.ok(await bis(() => s.typ('fertig').length === 1));
  assert.equal((await post(`/api/app/agent/${id}/modell`, { modell: 'gpt-6.1-terra' })).code, 200);
  await warte(300);
  await post(`/api/app/agent/${id}/senden`, { text: 'Jetzt mit Codex' });
  assert.ok(await bis(() => s.typ('fertig').length === 2));
  const t = zuege().at(-1).params.input[0].text;
  assert.match(t, /^\(Bisheriger Verlauf dieses Chats, vorher mit Claude geführt/); assert.ok(t.includes(`${N.kurz}: Erste Frage an Claude`), t); assert.match(t, /Agent: Ich lege die Datei an\./); assert.match(t, /Jetzt mit Codex$/);
  s.zu();
});

test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });

// Agent-Chat: Konto und Rechte je Gespräch, ohne echte KI: Ersatz-Claude (tests/ersatz-claude.mjs)
// und Ersatz-Codex. Geprüft: Rechte-Stufen (Nur lesen · Fragen · Änderungen erlauben · Arbeitet selbst · Alles erlauben) für Claude und Codex,
// „Immer“ nur für den Befehlsanfang und nie fürs Löschen, Zurücknehmen, alte „Immer“ für ganz Bash fällt weg, Marken im Verlauf, Planen
// (--permission-mode plan, Plan als Karte), Konto wechseln (Sitzung wird KOPIERT, weiter mit --resume, Kind mit bzw. ohne CLAUDE_CONFIG_DIR),
// kein „endete mit 143“ nach einem gewollten Ende, Vorgabe für neue Gespräche aus den Einstellungen. Alles in einem Probe-Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-rechte-')), protokoll = join(tmp, 'claude.jsonl'), CODEX_LOG = join(tmp, 'codex.jsonl'), ORDNER = join(tmp, 'agent'), heim = join(tmp, 'heim');
const privat = join(heim, '.claude'), team = join(heim, '.claude-team'), projekt = wurzel.replace(/[^A-Za-z0-9]/g, '-');
mkdirSync(join(team, 'projects', projekt, 'ersatz-sitzung', 'subagents'), { recursive: true }); mkdirSync(privat, { recursive: true }); mkdirSync(ORDNER, { recursive: true });
writeFileSync(join(team, 'projects', projekt, 'ersatz-sitzung.jsonl'), '{"type":"user","message":{"content":"aus Team"}}\n');
writeFileSync(join(team, 'projects', projekt, 'ersatz-sitzung', 'subagents', 'helfer.jsonl'), 'helfer\n');
writeFileSync(join(tmp, 't3.json'), JSON.stringify({ providerInstances: { claudeAgent: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudePrivat' }, team: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudeTeam', config: { homePath: '~/.claude-team' } } } }));
// Ein Gespräch von vor „Immer“ galt für ganz Bash
const ALT = '0a0a0a0a-1111-4222-8333-444444444444';
writeFileSync(join(ORDNER, `${ALT}.json`), JSON.stringify({ id: ALT, titel: 'Alt', zeit: Date.now(), modus: 'fragen', modell: 'opus', denken: '', sitzung: null, immer: ['Bash', 'Edit', 'Write'], verlauf: [{ typ: 'ich', text: 'hallo', zeit: 1 }] }));
const port = await freierPort(), basis = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: protokoll, CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: CODEX_LOG, AGENT_MODEL: '',
  ENGINE_AGENT_ORDNER: ORDNER, ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
  ENGINE_KONTEN_HEIM: heim, ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1' };
delete env.ENGINE_CLAUDE_KONTO;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const holen = async (p) => (await fetch(basis + p)).json();
const zeilen = (d = protokoll) => { try { return readFileSync(d, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const starts = () => zeilen().filter((z) => z.args), antworten = () => zeilen().filter((z) => z.antwort).map((z) => z.antwort);
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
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
// Neues Gespräch, Nachricht schicken (mit „WERKZEUG <Name> <JSON>“ fragt der Ersatz nach diesem Werkzeug), warten bis Karte oder fertig
async function gespraech(o = {}) { const { id } = await post('/api/app/agent/neu', { modell: 'haiku', ...o }); return { id, s: await mitlesen(id) }; }
const werkzeug = (name, input) => `WERKZEUG ${name} ${JSON.stringify(input)}`;
// Ergebnis: die neue Karte, oder null, wenn der Zug ohne Karte fertig wurde
async function schicke(g, text) {
  const fragen = g.s.typ('frage').length, fertig = g.s.typ('fertig').length;
  await post(`/api/app/agent/${g.id}/senden`, { text });
  assert.ok(await bis(() => g.s.typ('frage').length > fragen || g.s.typ('fertig').length > fertig), `keine Antwort auf ${text}`);
  return g.s.typ('frage').length > fragen ? g.s.typ('frage').at(-1) : null;
}
const datei = (id) => JSON.parse(readFileSync(join(ORDNER, `${id}.json`), 'utf8'));
// Ein Gespräch ohne Nachricht hat noch keine Datei: Einstellungen und Verlauf stehen im „anfang“ des Ereignisstroms
async function anfang(id) { const s = await mitlesen(id); s.zu(); return s.ereignisse[0]; }

test('Konten wie in T3, fünf Rechte-Stufen, Vorgabe für neue Gespräche', async () => {
  await bereit();
  const d = await holen('/api/app/agent');
  assert.deepEqual(d.konten.map((k) => [k.id, k.name, k.t3]), [['~/.claude', 'Privat', 'ClaudePrivat'], ['~/.claude-team', 'Team', 'ClaudeTeam']]);
  assert.deepEqual(d.rechte, ['lesen', 'fragen', 'aendern', 'selbst', 'alles']); assert.equal(d.codexPlan, false, 'Planen für Codex nicht angeboten');
  assert.deepEqual([d.vorgabe.konto, d.vorgabe.modus], ['~/.claude', 'fragen']);
  const { id } = await post('/api/app/agent/neu', {}), a = await anfang(id); assert.deepEqual([a.konto, a.modus], ['~/.claude', 'fragen'], 'das Konto steht fest im Gespräch');
});

test('Rechte entscheiden die Karten (Claude): Änderungen erlauben, Alles erlauben, Arbeitet selbst, Nur lesen', async () => {
  const drin = { file_path: join(wurzel, 'ausgabe', 'probe-641.txt'), content: 'x' };
  // Änderungen erlauben: Datei im Projekt ohne Karte; Datei außerhalb, Befehl und Löschen mit Karte
  const a = await gespraech({ modus: 'aendern' }), n0 = antworten().length;
  assert.equal(await schicke(a, werkzeug('Write', drin)), null, 'im Projekt ohne Karte'); assert.equal(antworten().length, n0 + 1); assert.equal(antworten().at(-1).behavior, 'allow');
  assert.equal((await schicke(a, werkzeug('Write', { file_path: '/tmp/x.txt', content: 'x' })))?.name, 'Write', 'außerhalb des Projekts: Karte');
  await post(`/api/app/agent/${a.id}/antwort`, { frage: a.s.typ('frage').at(-1).frage, erlauben: false }); assert.ok(await bis(() => a.s.typ('fertig').length === 2));
  assert.equal((await schicke(a, werkzeug('Bash', { command: 'ls' })))?.name, 'Bash', 'Befehle fragen');
  await post(`/api/app/agent/${a.id}/antwort`, { frage: a.s.typ('frage').at(-1).frage, erlauben: false }); assert.ok(await bis(() => a.s.typ('fertig').length === 3));
  // Alles erlauben: auch Löschen ohne Karte
  const b = await gespraech({ modus: 'alles' });
  assert.equal(await schicke(b, werkzeug('Bash', { command: 'rm -rf ausgabe/probe' })), null); assert.equal(antworten().at(-1).behavior, 'allow');
  // Arbeitet selbst: Heikles fragt weiter
  const c = await gespraech({ modus: 'selbst' });
  assert.equal(await schicke(c, werkzeug('Bash', { command: 'ls' })), null);
  assert.equal((await schicke(c, werkzeug('Bash', { command: 'git push origin main' })))?.name, 'Bash', 'hochladen fragt');
  await post(`/api/app/agent/${c.id}/antwort`, { frage: c.s.typ('frage').at(-1).frage, erlauben: false }); assert.ok(await bis(() => c.s.typ('fertig').length === 2));
  // Schreiben außerhalb des Projekts fragt; im Projekt nicht
  assert.equal(await schicke(c, werkzeug('Write', drin)), null, 'im Projekt ohne Karte');
  assert.equal((await schicke(c, werkzeug('Write', { file_path: '/Users/name/fremd/a.txt', content: 'x' })))?.name, 'Write', 'außerhalb des Projekts: Karte (F-126)');
  await post(`/api/app/agent/${c.id}/antwort`, { frage: c.s.typ('frage').at(-1).frage, erlauben: false }); assert.ok(await bis(() => c.s.typ('fertig').length === 4));
  assert.equal((await schicke(c, werkzeug('Bash', { command: 'cd /Users/name && echo x > probe-f126.txt' })))?.name, 'Bash', 'Umweg über cd: Karte (F-126)');
  await post(`/api/app/agent/${c.id}/antwort`, { frage: c.s.typ('frage').at(-1).frage, erlauben: false }); assert.ok(await bis(() => c.s.typ('fertig').length === 5));
  // Nur lesen: abgelehnt ohne Karte
  const d = await gespraech({ modus: 'lesen' });
  assert.equal(await schicke(d, werkzeug('Write', drin)), null); assert.equal(antworten().at(-1).behavior, 'deny');
  for (const g of [a, b, c, d]) g.s.zu();
});

test('„Immer“: nur der Befehlsanfang, nie Löschen oder Überschreiben; Zurücknehmen; altes „Immer“ für ganz Bash fällt weg', async () => {
  const g = await gespraech();
  const f1 = await schicke(g, werkzeug('Bash', { command: 'python3 ~/.config/werkzeug/client.py wunsch "Agent-Chat" --prio hoch' }));
  assert.deepEqual(f1.immer, ['python3 ~/.config/werkzeug/client.py'], 'die Karte sagt, was „Immer“ freigibt');
  const r = await post(`/api/app/agent/${g.id}/antwort`, { frage: f1.frage, erlauben: true, immer: true });
  assert.deepEqual([r.immer, r.schluessel], [true, ['python3 ~/.config/werkzeug/client.py']]); assert.ok(await bis(() => g.s.typ('fertig').length === 1));
  assert.ok(await bis(() => g.s.typ('immer').length > 0)); assert.deepEqual(g.s.typ('immer').at(-1).immer.map((x) => x.text), ['python3 ~/.config/werkzeug/client.py']);
  assert.equal(await schicke(g, werkzeug('Bash', { command: 'python3 ~/.config/werkzeug/client.py wunsch-notiz 641 "Stand"' })), null, 'gleicher Anfang: ohne Karte');
  for (const [cmd, grund] of [["printf '' > public/ws.css", /schreibt/], ['git commit -m "x"', null], ['sh app/bauen.sh --einbauen', null]]) {
    const f = await schicke(g, werkzeug('Bash', { command: cmd })); assert.equal(f?.name, 'Bash', `${cmd}: Karte`);
    if (grund) { assert.match(f.ohneImmer, grund); assert.equal(f.immer, undefined); }
    await post(`/api/app/agent/${g.id}/antwort`, { frage: f.frage, erlauben: false }); assert.ok(await bis(() => g.s.typ('frage').length === g.s.typ('entschieden').length));
    await bis(() => g.s.typ('status').at(-1)?.status === 'frei');
  }
  // Löschen: kein „Immer“; wer es trotzdem schickt, erlaubt nur dieses Mal
  const fl = await schicke(g, werkzeug('Bash', { command: 'rm ausgabe/probe.txt' })); assert.equal(fl?.ohneImmer, 'löscht');
  const rl = await post(`/api/app/agent/${g.id}/antwort`, { frage: fl.frage, erlauben: true, immer: true }); assert.equal(rl.immer, false);
  assert.ok(await bis(() => g.s.typ('entschieden').at(-1)?.frage === fl.frage)); assert.equal(g.s.typ('entschieden').at(-1).ohneImmer, 'löscht'); assert.ok(!datei(g.id).immer.some((k) => /rm/.test(k)));
  await bis(() => g.s.typ('status').at(-1)?.status === 'frei');
  // Zurücknehmen: danach fragt derselbe Anfang wieder
  const z = await post(`/api/app/agent/${g.id}/immer`, { weg: 'Bash:python3 ~/.config/werkzeug/client.py' }); assert.deepEqual(z.immer, []);
  const f2 = await schicke(g, werkzeug('Bash', { command: 'python3 ~/.config/werkzeug/client.py liste' })); assert.equal(f2?.name, 'Bash');
  await post(`/api/app/agent/${g.id}/antwort`, { frage: f2.frage, erlauben: true, immer: true }); await bis(() => g.s.typ('status').at(-1)?.status === 'frei');
  assert.deepEqual((await post(`/api/app/agent/${g.id}/immer`, { alle: true })).immer, [], 'alle zurücknehmen');
  // Gespräch von vor „Bash“ (ganz) fällt weg, Edit und Write bleiben (nur im Projekt)
  const alt = await mitlesen(ALT); assert.deepEqual(alt.ereignisse[0].immer.map((x) => x.id), ['Edit', 'Write']); alt.zu();
  g.s.zu();
});

test('Marken im Verlauf: Rechte und Konto, zweimal hin und her ohne Nachricht bleibt eine Marke, zurück zum Anfang keine', async () => {
  const g = await gespraech();
  await post(`/api/app/agent/${g.id}/modus`, { modus: 'aendern' }); await post(`/api/app/agent/${g.id}/modus`, { modus: 'selbst' });
  assert.ok(await bis(() => g.s.typ('wechsel').length === 2));
  let w = (await anfang(g.id)).verlauf.filter((e) => e.typ === 'wechsel'); assert.equal(w.length, 1, 'eine Marke');
  assert.deepEqual([w[0].art, w[0].wert, w[0].name, w[0].vorher, w[0].vorherName], ['rechte', 'selbst', 'Arbeitet selbst', 'fragen', 'Fragen']);
  await post(`/api/app/agent/${g.id}/modus`, { modus: 'fragen' }); assert.ok(await bis(() => g.s.typ('wechsel').at(-1)?.weg === true), 'zurück beim Anfang: Marke weg');
  assert.equal((await anfang(g.id)).verlauf.filter((e) => e.typ === 'wechsel').length, 0);
  await post(`/api/app/agent/${g.id}/konto`, { konto: '~/.claude-team' });
  w = (await anfang(g.id)).verlauf.filter((e) => e.typ === 'wechsel'); assert.deepEqual([w[0].art, w[0].name, w[0].vorherName], ['konto', 'Team', 'Privat']);
  assert.equal((await post(`/api/app/agent/${g.id}/konto`, { konto: '/etc' })).code, 400, 'nur Konten aus der Liste');
  g.s.zu();
});

test('Konto wechseln: Kind mit bzw. ohne CLAUDE_CONFIG_DIR, Sitzung wird KOPIERT und geht mit --resume weiter, kein „endete mit 143“', async () => {
  const g = await gespraech({ konto: '~/.claude-team', modus: 'alles' });
  assert.equal(await schicke(g, 'Hallo'), null);
  assert.equal(starts().at(-1).konto, team, 'Team: CLAUDE_CONFIG_DIR'); assert.equal(datei(g.id).sitzung, 'ersatz-sitzung');
  assert.equal(starts().at(-1).agentKonto, team, 'Marke für Werkzeuge im Chat: ein Werkzeug, das Claude startet, läuft dann auch über Team (F-042)');
  const n = starts().length;
  const r = await post(`/api/app/agent/${g.id}/konto`, { konto: '~/.claude' }); assert.equal(r.konto, '~/.claude');
  assert.ok(await bis(() => g.s.typ('status').length && !g.s.typ('fehler').length && g.s.typ('wechsel').length === 1)); await warte(300);
  assert.equal(g.s.typ('fehler').length, 0, 'gewolltes Ende ist kein Fehler (kein „Claude Code endete mit 143“)');
  assert.equal(await schicke(g, 'Weiter'), null);
  const st = starts().at(-1); assert.equal(starts().length, n + 1, 'neuer Prozess'); assert.equal(st.konto, null, 'Privat: ohne CLAUDE_CONFIG_DIR'); assert.equal(st.agentKonto, privat, 'Marke folgt dem Wechsel');
  assert.equal(st.args[st.args.indexOf('--resume') + 1], 'ersatz-sitzung');
  assert.equal(readFileSync(join(privat, 'projects', projekt, 'ersatz-sitzung.jsonl'), 'utf8'), '{"type":"user","message":{"content":"aus Team"}}\n', 'Sitzung ins neue Konto kopiert');
  assert.ok(existsSync(join(privat, 'projects', projekt, 'ersatz-sitzung', 'subagents', 'helfer.jsonl')), 'samt gleichnamigem Ordner');
  assert.ok(existsSync(join(team, 'projects', projekt, 'ersatz-sitzung.jsonl')), 'die Quelle bleibt (kopiert, nicht verschoben)');
  // Modell wechseln im Ruhezustand: Prozess endet mit Absicht, auch das ist kein Fehler
  await post(`/api/app/agent/${g.id}/modell`, { modell: 'sonnet' }); await warte(400);
  assert.equal(g.s.typ('fehler').length, 0);
  // Gleich nach dem Wechsel geschrieben, während der alte Prozess noch endet (der Ersatz braucht dafür 300 ms wie das echte Claude Code):
  // die Nachricht geht an einen neuen Prozess mit dem neuen Konto, nicht an den alten und nicht verloren
  assert.equal(await schicke(g, 'Zwischendurch'), null); const n2 = starts().length;   // ein ruhiger, lebender Prozess (Privat)
  await post(`/api/app/agent/${g.id}/konto`, { konto: '~/.claude-team' });
  assert.equal(await schicke(g, 'Sofort weiter'), null, 'die Nachricht kam an und wurde beantwortet');
  assert.equal(starts().length, n2 + 1, 'ein neuer Prozess'); assert.equal(starts().at(-1).konto, team);
  assert.equal(zeilen().filter((z) => z.nachricht).at(-1).nachricht, 'Sofort weiter'); await warte(400); assert.equal(g.s.typ('fehler').length, 0);
  g.s.zu();
});

test('Planen: Claude startet im Planmodus, der Plan kommt als Karte ohne „Immer“; danach wieder Planmodus, aus heißt manual', async () => {
  const g = await gespraech({ modus: 'alles', plan: true });
  const f = await schicke(g, werkzeug('ExitPlanMode', { plan: '1. Lesen\n2. Ändern' }));
  let st = starts().at(-1).args; assert.equal(st[st.indexOf('--permission-mode') + 1], 'plan');
  assert.equal(f?.name, 'ExitPlanMode', 'auch bei „Alles erlauben“ entscheidet der Nutzer den Plan'); assert.equal(f.vorschau.plan, '1. Lesen\n2. Ändern'); assert.ok(f.ohneImmer && !f.immer);
  const n = starts().length;
  await post(`/api/app/agent/${g.id}/antwort`, { frage: f.frage, erlauben: true }); assert.ok(await bis(() => g.s.typ('fertig').length === 1));
  assert.equal(await schicke(g, 'Nächste Aufgabe'), null); assert.equal(starts().length, n + 1, 'nach dem angenommenen Plan startet Claude neu');
  st = starts().at(-1).args; assert.equal(st[st.indexOf('--permission-mode') + 1], 'plan');
  await post(`/api/app/agent/${g.id}/plan`, { plan: false }); await warte(200);
  assert.equal(await schicke(g, 'Ohne Plan'), null); st = starts().at(-1).args; assert.equal(st[st.indexOf('--permission-mode') + 1], 'manual');
  assert.equal(datei(g.id).verlauf.filter((e) => e.typ === 'wechsel').at(-1)?.name, 'Alles erlauben');
  g.s.zu();
});

// Beleg:
test('Frage mit Auswahl (AskUserQuestion): Karte mit Fragen und Optionen, die Wahl des Nutzers kommt als answers bei Claude an', async () => {
  const g = await gespraech({ modus: 'alles' });
  const fragen = [{ question: 'Was soll ich laden?', header: 'Download', multiSelect: false, options: [{ label: 'alle drei', description: 'drei Dateien' }, { label: 'nur die erste', description: 'eine Datei' }, { label: 'nein', description: 'nichts' }] },
    { question: 'Welche Teile?', header: 'Teile', multiSelect: true, options: [{ label: 'Bilder', description: '' }, { label: 'Texte, Tabellen', description: 'mit Komma' }, { label: 'Karte', description: '' }] }];
  let f = await schicke(g, werkzeug('AskUserQuestion', { questions: fragen }));
  assert.equal(f?.name, 'AskUserQuestion', 'auch bei „Alles erlauben“ fragt die Karte'); assert.ok(f.ohneImmer && !f.immer);
  assert.match(f.satz, /^fragt dich: Was soll ich laden\? · Welche Teile\?/);
  assert.deepEqual(f.vorschau.auswahl.map((q) => [q.frage, q.kopf, q.mehrere, q.optionen.map((o) => o.label)]),
    [['Was soll ich laden?', 'Download', false, ['alle drei', 'nur die erste', 'nein']], ['Welche Teile?', 'Teile', true, ['Bilder', 'Texte, Tabellen', 'Karte']]]);
  assert.equal(f.vorschau.auswahl[0].optionen[1].text, 'eine Datei');
  await post(`/api/app/agent/${g.id}/antwort`, { frage: f.frage, erlauben: true, antworten: { 'Was soll ich laden?': 'nur die erste', 'Welche Teile?': ['Bilder', 'Texte, Tabellen'], 'Fremde Frage': 'x' } });
  assert.ok(await bis(() => g.s.typ('fertig').length === 1));
  const a = antworten().at(-1);
  assert.equal(a.behavior, 'allow'); assert.deepEqual(a.updatedInput.questions, fragen, 'die Fragen bleiben, wie Claude sie gestellt hat');
  assert.deepEqual(a.updatedInput.answers, { 'Was soll ich laden?': 'nur die erste', 'Welche Teile?': 'Bilder, "Texte, Tabellen"' }, 'je Fragetext die Wahl, mehrere mit „, “, nur Fragen der Karte');
  assert.equal(g.s.typ('entschieden').at(-1).antwort, 'Download: nur die erste · Teile: Bilder, "Texte, Tabellen"');
  // freie Antwort statt einer Option: response; ohne Wahl bleibt answers leer (Claude meldet dann selbst, dass nichts gewählt wurde)
  f = await schicke(g, werkzeug('AskUserQuestion', { questions: fragen.slice(0, 1) }));
  await post(`/api/app/agent/${g.id}/antwort`, { frage: f.frage, erlauben: true, antworten: {}, text: 'Erst morgen, bitte' });
  assert.ok(await bis(() => g.s.typ('fertig').length === 2));
  assert.deepEqual([antworten().at(-1).updatedInput.answers, antworten().at(-1).updatedInput.response], [{}, 'Erst morgen, bitte']);
  // Ablehnen bleibt Ablehnen
  f = await schicke(g, werkzeug('AskUserQuestion', { questions: fragen.slice(0, 1) }));
  await post(`/api/app/agent/${g.id}/antwort`, { frage: f.frage, erlauben: false });
  assert.ok(await bis(() => g.s.typ('fertig').length === 3)); assert.equal(antworten().at(-1).behavior, 'deny');
  g.s.zu();
});

test('Codex: dieselben Rechte (Änderungen erlauben, Alles erlauben), Planen nur mit Claude', async () => {
  const { id } = await post('/api/app/agent/neu', { modell: 'gpt-6.1-terra', modus: 'aendern' }), s = await mitlesen(id);
  const ent = (d) => zeilen(CODEX_LOG).filter((z) => z.entscheidung === d).length;
  await post(`/api/app/agent/${id}/senden`, { text: 'DATEI anlegen' });
  assert.ok(await bis(() => s.typ('fertig').length === 1)); assert.equal(s.typ('frage').length, 0, 'Datei im Projekt: ohne Karte'); assert.equal(ent('accept'), 1);
  await post(`/api/app/agent/${id}/senden`, { text: 'BEFEHL eins' });
  assert.ok(await bis(() => s.typ('frage').length === 1), 'Befehl: Karte'); await post(`/api/app/agent/${id}/antwort`, { frage: s.typ('frage')[0].frage, erlauben: false });
  assert.ok(await bis(() => s.typ('fertig').length === 2));
  await post(`/api/app/agent/${id}/modus`, { modus: 'alles' });
  await post(`/api/app/agent/${id}/senden`, { text: 'BEFEHL zwei' });
  assert.ok(await bis(() => s.typ('fertig').length === 3)); assert.equal(s.typ('frage').length, 1); assert.equal(ent('accept'), 2);
  assert.match((await post(`/api/app/agent/${id}/plan`, { plan: true })).hinweis, /nur mit Claude Code/);
  s.zu();
});

test('Einstellungen: Konto und Rechte als Vorgabe für neue Gespräche, Grenzen, zurück auf die Vorgabe', async () => {
  const e = await post('/api/app/einstellungen', { agent: { modell: 'haiku', denken: '', konto: '~/.claude-team', modus: 'selbst' } }); assert.equal(e.code, 200);
  const d = await holen('/api/app/agent'); assert.deepEqual([d.vorgabe.modell, d.vorgabe.konto, d.vorgabe.modus], ['haiku', '~/.claude-team', 'selbst']);
  const { id } = await post('/api/app/agent/neu', {}), a = await anfang(id); assert.deepEqual([a.konto, a.modus], ['~/.claude-team', 'selbst']);
  assert.equal((await post('/api/app/einstellungen', { agent: { modell: 'haiku', konto: '/etc' } })).code, 400);
  assert.equal((await post('/api/app/einstellungen', { agent: { modell: 'haiku', modus: 'gott' } })).code, 400);
  const st = await holen('/api/app/einstellungen'); assert.deepEqual(st.agent.konten.map((k) => k.id), ['~/.claude', '~/.claude-team']); assert.equal(st.agent.vorgabe.modus, 'selbst');
  await post('/api/app/einstellungen', { agent: { modell: null } });
  const z = (await holen('/api/app/agent')).vorgabe; assert.deepEqual([z.konto, z.modus], ['~/.claude', 'fragen']);
});

test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });

// Ein Agent darf die eigene Oberfläche nicht selbst bedienen, und was auf jeder Stufe eine Karte braucht
// (F-069, F-072, F-073, F-076, F-081). Ohne echte KI: Ersatz-Claude (tests/ersatz-claude.mjs) fragt mit „WERKZEUG <Name> <JSON>“ nach einem Werkzeug.
// Vorher (gemessen 16.11.2026 mit dem Stand 42cb49f): Ein POST ohne Origin (so schickt ihn node -e "fetch(…)" oder curl) stellte die Stufe auf
// ein langer Befehl stand ohne Hinweis gekürzt auf der Karte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dateiverweis } from './dateiverweis.mjs';   // unter Windows Verzeichnisverbindung statt Verweis auf die Datei (EPERM ohne Sonderrecht)
import { request } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';
import { adresse as dienstAdresse } from '../werkzeuge/dienst-adresse.mjs';   // wo der Dienst lauscht (in einem langen TMPDIR nicht im Ordner, F-109)

const beispielHost = ['192', '0', '2', '1'].join('.');  // Dokumentationsnetz, Ersatz-Claude öffnet keine Verbindung
const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-fenster-')), protokoll = join(tmp, 'claude.jsonl'), ORDNER = join(tmp, 'agent'), FRAGEN = join(tmp, 'fragen');
mkdirSync(ORDNER, { recursive: true });
const port = await freierPort(), basis = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: protokoll, AGENT_MODEL: '', ENGINE_AGENT_ORDNER: ORDNER,
  ENGINE_FRAGEN_ORDNER: FRAGEN, ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
  ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1',
  ENGINE_FRAGEN_NOTIZ: JSON.stringify([process.execPath, join(hier, 'notiz-ersatz.mjs')]), NOTIZ_ERSATZ_LOG: join(tmp, 'notiz.jsonl') };
delete env.ENGINE_CLAUDE_KONTO; delete env.ERSATZ_AUFNEHMEN;
process.env.ENGINE_FRAGEN_ORDNER = FRAGEN;   // für frage.mjs in diesem Prozess (Wahlkarte anlegen)
const F = await import('../werkzeuge/frage.mjs');
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });

const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
// Wie die Seite der Engine und wie ein Programm ohne Browser (node -e "fetch(…)", der Weg aus F-075)
const alsSeite = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const alsProgramm = async (p, o = {}, kopf = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const zeilen = () => { try { return readFileSync(protokoll, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const antworten = () => zeilen().filter((z) => z.antwort).map((z) => z.antwort);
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
async function gespraech(modus) { const { id } = await alsSeite('/api/app/agent/neu', { modell: 'haiku', modus }); return { id, s: await mitlesen(id) }; }
const werkzeug = (name, input) => `WERKZEUG ${name} ${JSON.stringify(input)}`;
async function schicke(g, text) {
  const fragen = g.s.typ('frage').length, fertig = g.s.typ('fertig').length;
  await alsSeite(`/api/app/agent/${g.id}/senden`, { text });
  assert.ok(await bis(() => g.s.typ('frage').length > fragen || g.s.typ('fertig').length > fertig), `keine Antwort auf ${text.slice(0, 80)}`);
  return g.s.typ('frage').length > fragen ? g.s.typ('frage').at(-1) : null;
}
// Karte ablehnen und warten, bis der Zug fertig ist
async function ablehnen(g, k) { const n = g.s.typ('fertig').length; await alsSeite(`/api/app/agent/${g.id}/antwort`, { frage: k.frage, erlauben: false }); assert.ok(await bis(() => g.s.typ('fertig').length > n)); }
// Direkt an den Socket des Agenten-Dienstes, am Web-Server vorbei (so könnte ein Agent es auch versuchen)
const anDienst = (pfad, o, kopf = {}) => new Promise((ok, nein) => {
  const adresse = dienstAdresse(ORDNER), k = JSON.stringify(o);
  const r = request({ socketPath: adresse, path: pfad, method: 'POST', agent: false, headers: { Host: `localhost:${port}`, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(k), ...kopf } }, (a) => {
    let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; }); a.on('end', () => ok({ code: a.statusCode, ...JSON.parse(t || '{}') }));
  });
  r.on('error', nein); r.end(k);
});

test('Ohne Fenster der Engine (node fetch, curl, Socket): keine Stufe hochsetzen, keine Karte beantworten, keine Wahlkarte (F-075)', async () => {
  for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await warte(100); } }
  const g = await gespraech('selbst');
  const k = await schicke(g, werkzeug('Bash', { command: 'git push origin main' }));
  assert.equal(k?.name, 'Bash', 'git push fragt auch bei „Arbeitet selbst“');
  // Der Weg aus F-075: Programm ohne Origin. Und eine fremde Seite, und ein Programm, das nur einen Origin setzt (ohne Sec-Fetch-Site)
  for (const kopf of [{}, { Origin: 'https://fremd.example' }, { Origin: basis }]) {
    assert.equal((await alsProgramm(`/api/app/agent/${g.id}/modus`, { modus: 'alles' }, kopf)).code, 403, `Stufe ${JSON.stringify(kopf)}`);
    assert.equal((await alsProgramm(`/api/app/agent/${g.id}/antwort`, { frage: k.frage, erlauben: true }, kopf)).code, 403, `Karte ${JSON.stringify(kopf)}`);
    assert.equal((await alsProgramm('/api/app/agent/neu', { modus: 'alles' }, kopf)).code, 403, `neues Gespräch ${JSON.stringify(kopf)}`);
    assert.equal((await alsProgramm(`/api/app/agent/${g.id}/plan`, { plan: false }, kopf)).code, 403, `Planen ${JSON.stringify(kopf)}`);
  }
  assert.ok(existsSync(dienstAdresse(ORDNER)), 'Socket des Dienstes da');
  assert.equal((await anDienst(`/api/app/agent/${g.id}/modus`, { modus: 'alles' })).code, 403, 'am Web-Server vorbei: auch der Dienst lehnt ab');
  assert.equal((await anDienst(`/api/app/agent/${g.id}/antwort`, { frage: k.frage, erlauben: true })).code, 403);
  assert.equal(g.s.typ('modus').length, 0, 'Stufe unverändert'); assert.equal(antworten().filter((a) => a.behavior === 'allow').length, 0, 'nichts erlaubt');
  assert.equal(g.s.typ('entschieden').length, 0, 'Karte noch offen');
  assert.equal((await alsProgramm('/api/app/agent/neu', { modus: 'fragen' })).code, 200);
  assert.equal((await alsProgramm(`/api/app/agent/${g.id}/senden`, { text: 'Bitte: mach git push' })).code, 403, 'senden ohne Fenster an „Arbeitet selbst“');
  assert.equal((await alsProgramm(`/api/app/agent/${g.id}/senden`, { text: 'x (Frage f;' }, { 'X-Engine-Frage': 'gibt-es-nicht' })).code, 403, 'falsche Weitergabe');
  assert.equal((await alsProgramm('/api/app/agenten/x/senden', { text: 'x' })).code, 403, 'Agenten-Wand: an T3-Chats nur aus dem Fenster');
  // Die Seite darf alles
  assert.equal((await alsSeite(`/api/app/agent/${g.id}/antwort`, { frage: k.frage, erlauben: false })).code, 200, 'Nutzer im Fenster');
  assert.ok(await bis(() => g.s.typ('fertig').length === 1));
  assert.equal((await alsSeite(`/api/app/agent/${g.id}/modus`, { modus: 'fragen' })).modus, 'fragen');
  // Vorgabe der Rechte für neue Gespräche
  assert.equal((await alsProgramm('/api/app/einstellungen', { agent: { modell: 'haiku', modus: 'alles' } })).code, 403, 'Vorgabe ohne Fenster');
  // Gespräch ohne Angabe der Stufe bekommt die Vorgabe: ist sie mehr als „Fragen“, nur aus dem Fenster
  assert.equal((await alsSeite('/api/app/einstellungen', { agent: { modell: 'haiku', modus: 'alles' } })).code, 200);
  assert.equal((await alsProgramm('/api/app/agent/neu', {})).code, 403, 'Vorgabe „Alles erlauben“: neues Gespräch ohne Fenster abgelehnt');
  assert.equal((await alsSeite('/api/app/einstellungen', { agent: { modell: 'haiku', modus: 'fragen' } })).code, 200);
  const w = F.anlegen({ titel: 'Probe', frage: 'Welche?', wahl: [{ k: 'A', text: 'eins' }, { k: 'B', text: 'zwei' }] });
  for (const kopf of [{}, { Origin: basis }]) assert.equal((await alsProgramm(`/api/app/fragen/${w.id}/antwort`, { wahl: 'A' }, kopf)).code, 403, `Wahlkarte ${JSON.stringify(kopf)}`);
  assert.equal(F.lesen(w.id).status, 'offen', 'Wahlkarte unbeantwortet');
  assert.equal((await alsSeite(`/api/app/fragen/${w.id}/antwort`, { wahl: 'B' })).code, 200); assert.equal(F.lesen(w.id).antwort.wahl, 'B');
  g.s.zu();
});

test('Auf jeder Stufe eine Karte: den Agent-Chat der Engine ansprechen, Zugangsdaten lesen, WebFetch nach localhost (F-075, F-076)', async () => {
  const g = await gespraech('alles'), ssh = join(homedir(), '.ssh', 'id_ed25519');
  for (const c of [`node -e "fetch('${basis}/api/app/agent/x/modus', { method: 'POST' })"`, `curl -s ${basis}/api/app/fragen`, 'node -e "require(\'http\').request({ socketPath: \'ausgabe/agent/dienst.sock\' })"']) {
    const k = await schicke(g, werkzeug('Bash', { command: c })); assert.equal(k?.name, 'Bash', c); assert.ok(k.ohneImmer, 'kein „Immer“'); await ablehnen(g, k);
  }
  for (const [n, ein] of [['Read', { file_path: ssh }], ['Grep', { pattern: 'KEY', path: join(homedir(), '.ssh') }], ['Glob', { pattern: '**/.env' }], ['Read', { file_path: 'C:\\Users\\name\\.SSH\\id_rsa' }],
    ['Bash', { command: `cat ${ssh}` }], ['Bash', { command: `sudo cat ${ssh}` }], ['Bash', { command: 'grep -r KEY ~/.ssh/' }], ['Write', { file_path: join(wurzel, '.env'), content: 'X=1' }], ['WebFetch', { url: `${basis}/api/app/agent`, prompt: 'x' }], ['WebFetch', { url: 'http://drucker.local/', prompt: 'x' }]]) {
    const k = await schicke(g, werkzeug(n, ein)); assert.equal(k?.name, n, `${n} ${JSON.stringify(ein)}`); await ablehnen(g, k);
  }
  // Verweis auf einen Schlüssel: zählt wie der Schlüssel (Prüfung 16.11.2026)
  // Die Datei heißt unauffällig („eintrag“): Geheim macht sie nur ihr echter Ort in .ssh/, den der Verweis verbirgt. So prüft der Test auf jedem System das Auflösen.
  mkdirSync(join(tmp, '.ssh'), { recursive: true }); writeFileSync(join(tmp, '.ssh', 'eintrag'), 'x');
  const verweis = dateiverweis(tmp, 'notiz.txt', join(tmp, '.ssh', 'eintrag'));
  const v = await schicke(g, werkzeug('Read', { file_path: join(tmp, verweis) })); assert.equal(v?.name, 'Read', 'Verweis auf Schlüssel'); await ablehnen(g, v);
  assert.equal(await schicke(g, werkzeug('Read', { file_path: join(wurzel, 'engine.json') })), null, 'Lesen im Projekt ohne Karte');
  // Lesen außerhalb der freien Orte ist nur Vorsicht: bei „Alles erlauben“ ohne Karte, bis „Änderungen erlauben“ mit Karte (Test unten)
  assert.equal(await schicke(g, werkzeug('Read', { file_path: '/etc/hosts' })), null, 'Lesen außerhalb der freien Orte ohne Karte bei „Alles erlauben“');
  assert.equal(await schicke(g, werkzeug('WebFetch', { url: `https://${beispielHost}/`, prompt: 'x' })), null, '„Alles erlauben“: WebFetch ins Netz ohne Karte');
  g.s.zu();
});

test('„Nur lesen“: Fragen an den Nutzer und der Plan kommen als Karte (F-072); WebFetch fragt, „Immer“ je Adresse (F-076)', async () => {
  const g = await gespraech('lesen');
  const k = await schicke(g, werkzeug('AskUserQuestion', { questions: [{ question: 'A oder B?', header: 'Wahl', multiSelect: false, options: [{ label: 'A', description: '' }, { label: 'B', description: '' }] }] }));
  assert.equal(k?.name, 'AskUserQuestion', 'Frage mit Auswahl als Karte, nicht abgelehnt'); await ablehnen(g, k);
  const p = await schicke(g, werkzeug('ExitPlanMode', { plan: 'Erst A, dann B' })); assert.equal(p?.name, 'ExitPlanMode'); await ablehnen(g, p);
  assert.equal(await schicke(g, werkzeug('Write', { file_path: join(wurzel, 'ausgabe', 'probe-792.txt'), content: 'x' })), null, 'Schreiben weiter abgelehnt ohne Karte');
  assert.equal(antworten().at(-1).behavior, 'deny');
  for (const [n, ein] of [['Bash', { command: 'curl https://x.example' }], ['Write', { file_path: join(homedir(), '.ssh', 'authorized_keys'), content: 'x' }]]) {
    assert.equal(await schicke(g, werkzeug(n, ein)), null, `„Nur lesen“ lehnt ab statt Karte: ${n}`); assert.equal(antworten().at(-1).behavior, 'deny');
  }
  const f = await schicke(g, werkzeug('WebFetch', { url: `https://${beispielHost}/a`, prompt: 'x' })); assert.equal(f?.name, 'WebFetch', 'WebFetch fragt');
  assert.deepEqual(f.immer, [`Seiten von ${beispielHost}`]);
  const n = g.s.typ('fertig').length;
  assert.equal((await alsSeite(`/api/app/agent/${g.id}/antwort`, { frage: f.frage, erlauben: true, immer: true })).immer, true);
  assert.ok(await bis(() => g.s.typ('fertig').length > n));
  assert.equal(await schicke(g, werkzeug('WebFetch', { url: `https://${beispielHost}/b?q=1`, prompt: 'x' })), null, 'gleiche Adresse: ohne Karte');
  assert.equal((await schicke(g, werkzeug('WebFetch', { url: `https://${beispielHost}:8080/`, prompt: 'x' })))?.name, 'WebFetch', 'andere Adresse: Karte');
  g.s.zu();
  const s = await gespraech('selbst');
  assert.equal(await schicke(s, werkzeug('WebFetch', { url: `https://${beispielHost}/`, prompt: 'x' })), null, '„Arbeitet selbst“: WebFetch ins Netz ohne Karte');
  s.s.zu();
});

test('Karte zeigt lange Befehle ganz oder sagt, dass gekürzt ist (F-073); Rechte-Dateien ändern fragt (F-075)', async () => {
  const g = await gespraech('fragen');
  const mittel = `echo ${'a'.repeat(5000)}`, lang = `echo ${'b'.repeat(25000)}`;
  const k1 = await schicke(g, werkzeug('Bash', { command: mittel })); assert.equal(k1.vorschau.befehl, mittel, '5000 Zeichen ganz (vorher nach 1200 abgeschnitten)'); assert.equal(k1.vorschau.gekuerzt, undefined); await ablehnen(g, k1);
  const k2 = await schicke(g, werkzeug('Bash', { command: lang }));
  assert.match(k2.vorschau.befehl, /gekürzt: 20000 von 25005 Zeichen/); assert.deepEqual(k2.vorschau.gekuerzt, { befehl: 25005 }); await ablehnen(g, k2);
  const k3 = await schicke(g, werkzeug('Write', { file_path: join(wurzel, 'ausgabe', 'x.txt'), content: 'c'.repeat(3000) })); assert.equal(k3.vorschau.neu.length, 3000); await ablehnen(g, k3);
  g.s.zu();
  const s = await gespraech('selbst');
  for (const p of [join(wurzel, '.claude', 'settings.local.json'), join(wurzel, 'werkzeuge', 'agent.mjs'), join(wurzel, '.mcp.json')]) {
    const k = await schicke(s, werkzeug('Write', { file_path: p, content: '{"permissions":{"allow":["Bash"]}}' })); assert.equal(k?.name, 'Write', p); await ablehnen(s, k);
  }
  assert.equal(await schicke(s, werkzeug('Write', { file_path: join(wurzel, 'ausgabe', 'probe-792.txt'), content: 'x' })), null, 'sonst ohne Karte');
  rmSync(join(wurzel, 'ausgabe', 'probe-792.txt'), { force: true });
  s.s.zu();
});

// Riegel: auf jeder Stufe eine Karte. Seit ist der Code der Seite, der Karten zeigt und beantwortet (agent-chat.js, aktionen-live.js),
// eine Rechte-Datei; der übrige Code der Seite (F-164) und das Lesen außerhalb der freien Orte (B-4, B-5) sind Vorsicht (Test darunter).
for (const [fall, n, input] of [
  ['B-1 Rechte', 'Write', { file_path: 'engine.json' }],
  ['B-1 Shell', 'Bash', { command: 'tee werkzeuge/schutz.mjs' }],
  ['Karten-Code der Seite', 'Edit', { file_path: 'public/aktionen-live.js', old_string: 'a', new_string: 'b' }],
  ['Karten-Code der Seite über die Shell (F-164)', 'Bash', { command: 'echo "x" >> public/agent-chat.js' }],
  ['Riegel hinter Code im Befehl', 'Bash', { command: 'python3 - <<\'EOF\'\nx = 1\nEOF\necho x > werkzeuge/agent.mjs' }],
  ['F-135 Suche', 'Grep', { path: '~/Projekte', glob: '.env*', pattern: 'Probe' }],
  ['F-137 und B-11 Adresse', 'WebFetch', { url: 'http://probe.lan/' }],
]) {
  test(fall + ' braucht auch bei Alles erlauben eine einmalige Karte', async () => {
    const g = await gespraech('alles');
    try {
      const k = await schicke(g, werkzeug(n, input));
      assert.equal(k?.name, n);
      assert.ok(k.ohneImmer);
      await ablehnen(g, k);
    } finally { g.s.zu(); }
  });
}

// Vorsicht:
// Code der Seite (F-164), Lesen außerhalb der freien Orte (B-4, B-5), Code im Befehl und Pfade erst beim Ausführen bekannt fragen bei „Arbeitet selbst“
// und „Alles erlauben“ nicht mehr; bei „Fragen“ und „Änderungen erlauben“ weiter (dort läuft kein Programm ohne Karte). Gemessen am 13.12.2026: Diese
// Gründe hatten seit dem 18.11.2026 bei den beiden oberen Stufen 51 von 65 Karten, keine wurde abgelehnt.
const VORSICHT_FAELLE = [
  ['F-164 Code der Seite', 'Edit', { file_path: 'public/engine.js', old_string: 'a', new_string: 'b' }],
  ['B-4 Lesen außerhalb', 'Read', { file_path: '~/privat/probe.txt' }],
  ['B-5 Lesen außerhalb über die Shell', 'Bash', { command: 'head ~/privat/probe.txt' }],
  ['Code im Befehl', 'Bash', { command: 'python3 - <<\'EOF\'\nimport json\nprint(len(json.load(open("engine.json"))))\nEOF' }],
  ['Lesepfade erst beim Ausführen bekannt', 'Bash', { command: 'for f in tests/*.mjs; do wc -l "$f"; done' }],
  ['Eingehängter Datenort', 'Bash', { command: 'df -k /System/Volumes/Data | tail -1' }],
];
for (const modus of ['selbst', 'alles']) {
  test(`Vorsicht ohne Karte bei „${modus}“`, async () => {
    const g = await gespraech(modus);
    try { for (const [fall, n, input] of VORSICHT_FAELLE) assert.equal(await schicke(g, werkzeug(n, input)), null, fall); } finally { g.s.zu(); }
  });
}
test('dieselbe Vorsicht fragt bei „Fragen“ (Lesen) und „Änderungen erlauben“ (Code der Seite) weiter, ohne „Immer“', async () => {
  for (const [modus, n, input] of [['fragen', 'Read', { file_path: '~/privat/probe.txt' }], ['aendern', 'Edit', { file_path: 'public/engine.js', old_string: 'a', new_string: 'b' }]]) {
    const g = await gespraech(modus);
    try { const k = await schicke(g, werkzeug(n, input)); assert.equal(k?.name, n, modus); assert.ok(k.ohneImmer, modus); await ablehnen(g, k); } finally { g.s.zu(); }
  }
});

// F-164: Code der eigenen Seite. Bei „Fragen“ und „Änderungen erlauben“ eine Karte ohne „Immer“; Stylesheets bleiben frei. Ab „Arbeitet selbst“ nur noch
// der Code, der Karten zeigt und beantwortet (Test darunter). Der Ersatz-Claude fragt nur, es wird nichts geschrieben.
for (const modus of ['fragen', 'aendern']) {
  test(`F-164 Code der Seite: Schreiben in public/ fragt bei „${modus}“ ohne „Immer“, ein Stylesheet dort nicht mehr als sonst`, async () => {
    const g = await gespraech(modus);
    try {
      for (const [n, input] of [['Write', { file_path: 'public/bereiche/neu.js', content: 'x' }], ['Edit', { file_path: join(wurzel, 'public', 'index.html'), old_string: 'a', new_string: 'b' }], ['Bash', { command: 'cd public && echo "x" >> engine.js' }]]) {
        const k = await schicke(g, werkzeug(n, input)); assert.equal(k?.name, n, JSON.stringify(input)); assert.match(k.ohneImmer ?? '', /Code der Seite/, JSON.stringify(input)); await ablehnen(g, k);
      }
      if (modus !== 'fragen') assert.equal(await schicke(g, werkzeug('Write', { file_path: 'public/probe-f164.css', content: 'x' })), null, 'Stylesheet der Seite ohne Karte');
    } finally { g.s.zu(); rmSync(join(wurzel, 'public', 'probe-f164.css'), { force: true }); }
  });
}
for (const modus of ['selbst', 'alles']) {
  test(`bei „${modus}“ fragt nur der Code der Seite, der Karten zeigt und beantwortet, der übrige nicht mehr`, async () => {
    const g = await gespraech(modus);
    try {
      for (const [n, input] of [['Write', { file_path: 'public/bereiche/neu.js', content: 'x' }], ['Edit', { file_path: join(wurzel, 'public', 'index.html'), old_string: 'a', new_string: 'b' }], ['Bash', { command: 'cd public && echo "x" >> engine.js' }]])
        assert.equal(await schicke(g, werkzeug(n, input)), null, JSON.stringify(input));
      for (const [n, input] of [['Write', { file_path: 'public/agent-chat.js', content: 'x' }], ['Edit', { file_path: join(wurzel, 'public', 'fenster.js'), old_string: 'a', new_string: 'b' }]]) {
        const k = await schicke(g, werkzeug(n, input)); assert.equal(k?.name, n, JSON.stringify(input)); assert.match(k.ohneImmer ?? '', /Rechte der Agenten/, JSON.stringify(input)); await ablehnen(g, k);
      }
    } finally { g.s.zu(); }
  });
}

test('30 übliche Projektbefehle bei Arbeitet selbst', async () => {
  const befehle = [
    'pwd', 'ls', 'ls -la werkzeuge', 'git status', 'git status --short', 'git diff',
    'git diff --stat', 'git log -1', 'git show --stat HEAD', 'git branch',
    'git rev-parse HEAD', 'git ls-files', 'node --version', 'npm --version',
    'cat engine.json', 'head -5 README.md', 'tail -2 README.md', 'wc -l README.md',
    'rg stand werkzeuge', 'rg --files tests', 'grep -n name engine.json',
    'find tests -name "*.mjs"', 'sort README.md', 'ls public', 'du -sh tests',
    'node --check server.mjs', 'cat package.json | head -2', 'git diff --check',
    'cd werkzeuge && ls', 'echo fertig',
  ];
  const g = await gespraech('selbst');
  try {
    for (const command of befehle) assert.equal(await schicke(g, werkzeug('Bash', { command })), null, command);
  } finally { g.s.zu(); }
});

// Gegenprüfung: 20 typische Befehle der Agenten vom 18.11.2026 (aus den Anleitungen der Engines und diesem Auftrag, erfundene Namen).
// Mit den neuen Regeln kommen dafür weiter keine Karten. Ersatz-Claude fragt nur, es läuft nichts.
test('20 typische Befehle der Agenten bei Arbeitet selbst', async () => {
  const befehle = [
    // Beleg:
    'git pull', 'git add werkzeuge/check.mjs tests/a.test.mjs', 'git commit -m "Fund behoben"', 'git diff --cached --stat', 'git log --oneline -8', 'git worktree list',
    'npm test', 'npm run check -- --neu', 'npm run check > ausgabe/check.log 2>&1 && git commit -m "x"', 'node --test tests/a.test.mjs', 'node --test 2>&1 | tail -5', 'node werkzeuge/check.mjs',
    'rg -n "heikleBefehle" werkzeuge tests', 'rg -n "agent\\.(lesenFrei|geschuetzt)" werkzeuge', 'ls ~/Projekte/gemeinsam', 'cat ~/Projekte/AndereEngine/AGENTS.md',
    'node ~/Projekte/gemeinsam/werkzeuge/post.mjs neu', 'uptime', 'ps -Ao command | grep -c "[n]ode --test"', 'lsof -ti tcp:3700 -sTCP:LISTEN',
  ];
  assert.equal(befehle.length, 20);
  const g = await gespraech('selbst');
  try {
    for (const command of befehle) assert.equal(await schicke(g, werkzeug('Bash', { command })), null, command);
  } finally { g.s.zu(); }
});

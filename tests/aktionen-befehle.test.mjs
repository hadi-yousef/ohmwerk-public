// Befehle als Werkzeuge: Aktionen, die es nur als Befehl gibt (npm run drucker, werkzeuge/x.mjs),
// laufen über den Agenten-Dienst mit Rechten, Karte, Ausgabe live, Weiterlaufen mit Stand und Abbruch, Frist (werkzeuge/aktionen.mjs, aktionen-dienst.mjs).
// Dazu zwei Funde beim Verteilen von 0.6.0: eigene Wege, die selbst ausDemFenster prüfen, gehen als Werkzeug (F-101 bleibt), und { fehler: null } in einer
// Antwort ist kein Fehler. Geprüft an einer kleinen Kopie dieser Engine (server.mjs, werkzeuge/, public/) mit eigenen Probe-Aktionen in engine.json und
// zwei Probe-Wegen in web.mjs; alle Orte im Temp-Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const t = mkdtempSync(join(tmpdir(), 'aktionen-befehle-'));
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 10000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const server = [];
test.after(async () => { for (const s of server) await serverBeenden(s); await ordnerWeg(t); });

// Kopie der Engine mit Probe-Aktionen: zaehlen (Befehl, eine Zeile je 100 ms), schnell (Befehl, Frist 1 s), und zwei Probe-Wege
const E = join(t, 'engine'); mkdirSync(E);
for (const f of ['server.mjs', 'package.json']) cpSync(join(wurzel, f), join(E, f));
for (const d of ['werkzeuge', 'public']) cpSync(join(wurzel, d), join(E, d), { recursive: true });
const ej = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
ej.aktionen = { ...(ej.aktionen ?? {}), eigene: [...(ej.aktionen?.eigene ?? []),
  { name: 'zaehlen', befehl: ['node', 'werkzeuge/zaehlen.mjs', '{n}', '{--wort:wort}'], eingabe: { n: ['Zahl der Zeilen', 'number'], '?wort': 'Wort in jeder Zeile' }, warten: 1, satz: 'zählt bis {n}' },
  { name: 'haengt', befehl: ['node', 'werkzeuge/zaehlen.mjs', '1000'], frist: 1, beschreibung: 'Läuft länger als seine Frist.' },
  { name: 'probe_fenster', weg: 'POST /api/app/probe-fenster', beschreibung: 'Eigener Weg, der selbst ausDemFenster prüft (nach F-101).' },
  { name: 'probe_null', weg: 'GET /api/app/probe-null', beschreibung: 'Antwortet mit fehler: null.' }].map((x) => ({ beschreibung: 'Probe', ...x })) };
writeFileSync(join(E, 'engine.json'), JSON.stringify(ej, null, 1));
writeFileSync(join(E, 'werkzeuge', 'zaehlen.mjs'), "const n = Number(process.argv[2]) || 3, w = process.argv[4] ?? 'Zeile';\nlet i = 0; const uhr = setInterval(() => { console.log(`${w} ${++i} von ${n}`); if (i >= n) { clearInterval(uhr); } }, 100);\n");
// Die Probe-Wege kommen vor den ersten Weg der Engine selbst (Vorlage 0.6.2): Anker ist die erste Zeile, die /api/engine beantwortet, nicht ein Kommentar
//. Fehlt auch sie, sagt der Test, was er sucht.
const web = readFileSync(join(E, 'werkzeuge', 'web.mjs'), 'utf8'), anker = web.split('\n').find((z) => /^\s*if \(pfad === '\/api\/engine'\)/.test(z));
if (!anker) throw new Error("tests/aktionen-befehle.test.mjs braucht in werkzeuge/web.mjs die Zeile, die /api/engine beantwortet (if (pfad === '/api/engine') …), um dort zwei Probe-Wege einzusetzen");
const PROBE_WEGE = `    if (pfad === '/api/app/probe-fenster' && req.method === 'POST') return ausDemFenster(req) ? json(res, { ok: true, wer: 'Fenster oder freigegebenes Werkzeug' }) : json(res, { fehler: 'nur aus dem Fenster der Engine' }, 403);
    if (pfad === '/api/app/probe-null') return json(res, { wert: 7, fehler: null });\n`;
writeFileSync(join(E, 'werkzeuge', 'web.mjs'), web.replace(anker, PROBE_WEGE + anker));

async function probeServer(d) {
  const port = await freierPort(), basis = `http://localhost:${port}`, o = (n) => join(d, n);
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: o('claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: o('codex.jsonl'),
    AGENT_MODEL: '', ENGINE_AGENT_ORDNER: o('agent'), ENGINE_STAND_ORDNER: o('w'), ENGINE_AGENTEN_WURZELN: o('c'), ENGINE_PAPIERKORB: o('korb'), ENGINE_EINSTELLUNGEN: o('einstellungen.json'),
    ENGINE_KONTEN_HEIM: o('heim'), ENGINE_T3_EINSTELLUNGEN: o('t3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_LAGER_ORDNER: o('lager'), ENGINE_ASSETS_ORDNER: o('assets'), ENGINE_LERNEN_ORDNER: o('lernen'),
    ENGINE_AUFBAU_ORDNER: o('aufbauten'), ENGINE_AGENTEN_HAKEN: o('haken.json'), AUFNAHMEN_ORDNER: o('aufnahmen'), ENGINE_NOTIZBUECHER_ORDNER: o('nb'), ENGINE_FRAGEN_ORDNER: o('fragen'),
    ENGINE_AUSWEIS_ORDNER: o('ausweise'), ENGINE_NICHT_OEFFNEN: '1' };
  const p = mitHuelle([join(E, 'server.mjs')], { cwd: E, stdio: 'ignore', env }); server.push(p);
  assert.ok(await bis(async () => { try { return (await fetch(`${basis}/api/engine`)).ok; } catch { return false; } }, 15000), 'Server läuft');
  const ev = [], ab = new AbortController();
  fetch(`${basis}/api/app/aktionen/live`, { signal: ab.signal }).then(async (r) => { const dec = new TextDecoder(); let rest = ''; for await (const c of r.body) { rest += dec.decode(c); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 2); if (z.startsWith('data: ')) ev.push(JSON.parse(z.slice(6))); } } }).catch(() => {});
  assert.ok(await bis(() => ev.some((e) => e.typ === 'anfang')), 'Live-Strom verbunden');
  const post = async (pfad, k = {}, kopf = fenster(basis)) => { const r = await fetch(basis + pfad, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify(k) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  assert.ok(await bis(() => existsSync(o('ausweise'))), 'Ausweis angelegt');
  return { basis, post, ev, ab, ordner: o };
}
function mcpStarten(d) {
  const p = spawn(process.execPath, [join(E, 'werkzeuge', 'engine-mcp.mjs')], { cwd: E, env: { PATH: process.env.PATH, HOME: process.env.HOME, ENGINE_AGENT_ORDNER: join(d, 'agent'), ENGINE_AUSWEIS_ORDNER: join(d, 'ausweise') }, stdio: ['pipe', 'pipe', 'ignore'] });
  let rest = '', n = 0; const ant = new Map();
  p.stdout.setEncoding('utf8').on('data', (x) => { rest += x; let i; while ((i = rest.indexOf('\n')) >= 0) { const z = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); ant.get(z.id)?.(z); } });
  const rpc = (method, params = {}) => new Promise((ok) => { const id = ++n; ant.set(id, ok); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const rufe = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); const text = r.result.content[0].text; let o = null; try { o = JSON.parse(text); } catch { /* Text */ } return { fehler: r.result.isError, text, o }; };
  return { p, rpc, rufe };
}

test('Befehle als Werkzeuge: Argumente ohne Shell, Ausgabe live, Weiterlaufen mit Stand und Abbruch, Frist, Abbruch aus dem Fenster', { timeout: 120000 }, async () => {
  const d = join(t, 'befehle'); mkdirSync(d);
  const s = await probeServer(d), m = mcpStarten(d);
  try {
    await m.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } });
    const namen = (await m.rpc('tools/list')).result.tools.map((w) => w.name);
    for (const n of ['werkstatt_melden', 'zaehlen', 'befehl_stand', 'befehl_abbrechen', 'befehle_lesen']) assert.ok(namen.includes(n), `Werkzeug ${n}`);
    // 1 · eingebauter Befehl: werkzeuge/stand.mjs; Text mit Shell-Zeichen kommt wörtlich als ein Argument an, ein Wert mit „-“ vorn wird nie ein Schalter
    const roh = 'Messung; echo kaputt $(date) && rm -rf x';
    const w = await m.rufe('werkstatt_melden', { id: 'probe-1071', text: roh, schritt: 2, von: 5 });
    assert.equal(w.o?.ok, true, w.text);
    const st = JSON.parse(readFileSync(s.ordner('w/probe-1071/stand.json'), 'utf8'));
    assert.equal(st.schritte.at(-1).text, roh, 'wörtlich, keine Shell');
    const nein = await m.rufe('werkstatt_melden', { id: 'probe-1071', text: '--fertig' });
    assert.equal(nein.o?.ok, false); assert.match(nein.o.fehler, /darf nicht mit „-“ beginnen/);
    assert.ok(!JSON.parse(readFileSync(s.ordner('w/probe-1071/stand.json'), 'utf8')).fertig, 'nichts ausgeführt');
    // 2 · langer Befehl: nach „warten“ (1 s) kommt die Kennung des Laufs, er läuft weiter; Zeilen live; Stand; Ende von selbst
    const z = await m.rufe('zaehlen', { n: 30, wort: 'Takt' });   // 30 Zeilen je 100 ms: 3 s, länger als warten (1 s)
    assert.deepEqual([z.o?.ok, z.o?.laeuft], [true, true], `kommt nach „warten“ zurück, nicht erst am Ende: ${z.text}`);
    const lauf = z.o.lauf;
    assert.ok(await bis(() => s.ev.some((e) => e.typ === 'zeile' && e.lauf === lauf && /^Takt \d+ von 30$/.test(e.text))), 'Ausgabe zeilenweise live');
    const stand = await m.rufe('befehl_stand', { lauf });
    assert.equal(stand.o.laeuft, true); assert.ok(stand.o.zeilen.length >= 1 && stand.o.weiterAb >= stand.o.zeilen.at(-1).nr);
    assert.ok(await bis(async () => (await m.rufe('befehl_stand', { lauf })).o.status === 'fertig', 15000), 'endet von selbst');
    assert.ok(await bis(() => s.ev.some((e) => e.typ === 'ende' && e.aktion.lauf === lauf && e.aktion.status === 'fertig')), 'Leiste: fertig');
    // 3 · Abbruch durch den Agenten
    const z2 = await m.rufe('zaehlen', { n: 500 });
    const ab = await m.rufe('befehl_abbrechen', { lauf: z2.o.lauf });
    assert.equal(ab.o.ok, true);
    assert.ok(await bis(() => s.ev.some((e) => e.typ === 'ende' && e.aktion.lauf === z2.o.lauf && e.aktion.status === 'fehler' && /abgebrochen/.test(e.aktion.kurz))), 'abgebrochen in der Leiste');
    // 4 · Abbruch aus dem Fenster: ohne Schlüssel 403, mit Schlüssel geht es
    const z3 = await m.rufe('zaehlen', { n: 500 });
    assert.equal((await s.post('/api/app/aktionen/abbrechen', { lauf: z3.o.lauf }, {})).status, 403);
    assert.equal((await s.post('/api/app/aktionen/abbrechen', { lauf: z3.o.lauf })).status, 200);
    assert.ok(await bis(async () => (await m.rufe('befehl_stand', { lauf: z3.o.lauf })).o.status === 'abgebrochen'));
    // 5 · Frist: hart beendet
    const h = await m.rufe('haengt');
    const hl = h.o.lauf ?? null;
    assert.ok(await bis(() => s.ev.some((e) => e.typ === 'ende' && e.aktion.name === 'haengt' && /Frist von 1 s/.test(e.aktion.kurz)), 15000), `Frist: ${h.text}`);
    assert.ok(!hl || (await m.rufe('befehl_stand', { lauf: hl })).o.status === 'frist');
    // 6 · Liste der Läufe
    const l = await m.rufe('befehle_lesen');
    assert.ok(l.o.laeufe.some((x) => x.lauf === lauf && x.status === 'fertig'));
  } finally { m.p.kill(); s.ab.abort(); }
});

test('Eigener Weg mit ausDemFenster geht als Werkzeug (ohne Eintrag), direkt ohne Fenster weiter 403; { fehler: null } ist kein Fehler', { timeout: 60000 }, async () => {
  const d = join(t, 'wege'); mkdirSync(d);
  const s = await probeServer(d), m = mcpStarten(d);
  try {
    await m.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'codex-mcp-client' } });
    const f = await m.rufe('probe_fenster');
    assert.equal(f.o?.ok, true, `freigegebenes Werkzeug auf einem Weg mit ausDemFenster: ${f.text}`);
    assert.equal((await s.post('/api/app/probe-fenster', {}, {})).status, 403, 'ohne Fenster und ohne Freigabe des Dienstes: 403 (F-101)');
    assert.equal((await s.post('/api/app/probe-fenster', {}, { 'X-Engine-Agent': 'geraten', 'X-Engine-Aktion': 'probe_fenster' })).status, 403, 'geratenes Geheimnis: 403');
    const n = await m.rufe('probe_null');
    assert.deepEqual([n.fehler, n.o?.ok, n.o?.wert], [false, true, 7], `fehler: null heißt kein Fehler: ${n.text}`);
  } finally { m.p.kill(); s.ab.abort(); }
});

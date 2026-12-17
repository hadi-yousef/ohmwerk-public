// bereitstellen, damit ich wirklich sehe, was passiert“). Geprüft: das Verzeichnis der Aktionen (werkzeuge/aktionen.mjs), die Regel der Pflichtprüfung
// „jeder Weg ein Werkzeug oder mit Grund ohne“ (werkzeuge/check-regeln.mjs), der MCP-Server „engine“ für Agenten von außen mit Ausweis (engine-mcp.mjs,
// ausweis.mjs), Rechte und Karten im Fenster (aktionen-dienst.mjs), der Live-Strom und die Datei für die Agenten-Wand, der eigene Agent-Chat mit
// Werkzeugen mit Weg. Ohne Browser; was die Seite zeigt (Leiste, Karte, Markierung), steht in tests/notizen-oberflaeche.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle, nurKoepfe } from './fenster-kopf.mjs';
import { aktionen, passt, wegAnfrage, wegMuster } from '../werkzeuge/aktionen.mjs';
import { befehleAbdeckung, befehleInDoku, wegeAbdeckung, wegeImCode } from '../werkzeuge/check-regeln.mjs';
import { befehlArgumente } from '../werkzeuge/aktionen.mjs';
import { wegErgebnis } from '../werkzeuge/aktionen-dienst.mjs';
import { ausweisDatei, ausweisLesen, ausweisSichern } from '../werkzeuge/ausweis.mjs';
import { geheimerPfad } from '../werkzeuge/agent-heikel.mjs';
import { adresse } from '../werkzeuge/dienst-adresse.mjs';
import { mit3dRender } from './engine-teile.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..'), ENGINE = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
const MIT_LAGER = (ENGINE.bereiche ?? []).some((b) => b.id === 'lager');
const t = mkdtempSync(join(tmpdir(), 'aktionen-'));
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 10000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const server = [];
test.after(async () => { for (const s of server) await serverBeenden(s); await ordnerWeg(t); });

// Probe-Server mit Ersatz-Hülle (Fenster-Schlüssel), Ersatz-Claude und allen Ordnern im Probe-Ordner d, Ausweis im Probe-Ordner
async function probeServer(d, mehr = {}) {
  const port = await freierPort(), basis = `http://localhost:${port}`, o = (n) => join(d, n);
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: o('claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: o('codex.jsonl'),
    AGENT_MODEL: '', ENGINE_AGENT_ORDNER: o('agent'), ENGINE_STAND_ORDNER: o('w'), ENGINE_AGENTEN_WURZELN: o('c'), ENGINE_PAPIERKORB: o('korb'), ENGINE_EINSTELLUNGEN: o('einstellungen.json'),
    ENGINE_KONTEN_HEIM: o('heim'), ENGINE_T3_EINSTELLUNGEN: o('t3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_LAGER_ORDNER: o('lager'), ENGINE_ASSETS_ORDNER: o('assets'), ENGINE_LERNEN_ORDNER: o('lernen'),
    ENGINE_AUFBAU_ORDNER: o('aufbauten'), ENGINE_AGENTEN_HAKEN: o('haken.json'), AUFNAHMEN_ORDNER: o('aufnahmen'), ENGINE_NOTIZBUECHER_ORDNER: o('nb'), ENGINE_FRAGEN_ORDNER: o('fragen'),
    ENGINE_AUSWEIS_ORDNER: o('ausweise'), ENGINE_NICHT_OEFFNEN: '1', ...mehr };
  const p = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env }); server.push(p);
  assert.ok(await bis(async () => { try { return (await fetch(`${basis}/api/engine`)).ok; } catch { return false; } }, 15000), 'Server läuft');
  const ev = [], ab = new AbortController();
  fetch(`${basis}/api/app/aktionen/live`, { signal: ab.signal }).then(async (r) => { const dec = new TextDecoder(); let rest = ''; for await (const c of r.body) { rest += dec.decode(c); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 2); if (z.startsWith('data: ')) ev.push(JSON.parse(z.slice(6))); } } }).catch(() => {});
  assert.ok(await bis(() => ev.some((e) => e.typ === 'anfang')), 'Live-Strom verbunden');
  const post = async (pfad, k = {}, kopf = fenster(basis)) => { const r = await fetch(basis + pfad, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify(k) }); return { status: r.status, ...(await r.json().catch(() => ({}))) }; };
  return { basis, post, ev, ab, ordner: o, env };
}
// MCP-Server „engine“ wie Claude Code ihn startet (Projektordner, Umgebung des Agenten, ohne ENGINE_* der Engine außer den Probe-Orten)
function mcpStarten(env) {
  const p = spawn(process.execPath, [join(wurzel, 'werkzeuge', 'engine-mcp.mjs')], { cwd: wurzel, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  let rest = '', n = 0; const ant = new Map();
  p.stdout.setEncoding('utf8').on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const z = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); ant.get(z.id)?.(z); } });
  const rpc = (method, params = {}) => new Promise((ok) => { const id = ++n; ant.set(id, ok); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const rufe = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); const text = r.result.content[0].text; let o = null; try { o = JSON.parse(text); } catch { /* Text */ } return { fehler: r.result.isError, text, o }; };
  return { p, rpc, rufe };
}

test('Verzeichnis: eigene Aktionen aus engine.json (mit Weg, ändert, Stufe), Wege ohne Werkzeug, Prüfung der Einträge, Anfrage an den Weg', () => {
  const d = join(t, 'verzeichnis'); mkdirSync(d);
  writeFileSync(join(d, 'engine.json'), JSON.stringify({ bereiche: [{ id: 'messung', name: 'Messung' }], aktionen: {
    eigene: [
      { name: 'messung_starten', weg: 'POST /api/app/messung/:id/start', beschreibung: 'Startet eine Messung.', eingabe: { id: 'Kennung', '?laeufe': ['Zahl der Läufe', 'number'] }, satz: 'startet »{id}«', zeigt: { bereich: 'messung', markiere: 'messung.id' } },
      { name: 'messung_loeschen', weg: 'POST /api/app/messung/:id/weg', stufe: 'fragt', beschreibung: 'Löscht eine Messung.', eingabe: { id: 'Kennung' } },
      { name: 'messung_lesen', weg: 'GET /api/app/messung', beschreibung: 'Liest die Messungen.' },
      { name: 'markieren', beschreibung: 'Markiert eine Zeile in der App.', eingabe: { id: 'Kennung' }, aendert: true },
      { name: 'kaputt_weg', weg: 'POST api/ohne-schraegstrich', beschreibung: 'x' }, { name: 'kaputt_stufe', stufe: 'gefaehrlich', beschreibung: 'x' }],
    keinWerkzeug: [{ weg: 'GET /api/app/messung/*', grund: 'Bilder der Ansicht' }, { weg: 'POST /api/app/x' }] } }));
  const fehlerAus = console.error; console.error = () => {};
  let V; try { V = aktionen(d); } finally { console.error = fehlerAus; }
  assert.equal(V.fehler.length, 3, V.fehler.join(' | '));
  assert.ok(V.fehler.some((f) => /^kaputt_weg: weg/.test(f)) && V.fehler.some((f) => /^kaputt_stufe: stufe/.test(f)) && V.fehler.some((f) => /keinWerkzeug\[1\]: grund fehlt/.test(f)));
  const s = V.finde('messung_starten'), l = V.finde('messung_loeschen');
  assert.deepEqual([s.ort, s.aendert, V.stufeVon(s), l.stufe, V.finde('messung_lesen').aendert, V.finde('markieren').ort, V.finde('markieren').aendert], ['weg', true, 'harmlos', 'fragt', false, 'seite', true]);
  assert.equal(V.satz('messung_starten', { id: 'm-7' }), 'startet »m-7«');
  assert.deepEqual(s.inputSchema, { type: 'object', properties: { id: { type: 'string', description: 'Kennung' }, laeufe: { type: 'number', description: 'Zahl der Läufe' } }, required: ['id'] });
  assert.deepEqual(wegAnfrage(s, { id: 'a b', laeufe: 3 }), { methode: 'POST', pfad: '/api/app/messung/a%20b/start', koerper: '{"laeufe":3}' });
  assert.deepEqual(wegAnfrage(V.finde('messung_lesen'), { q: 'x' }), { methode: 'GET', pfad: '/api/app/messung?q=x', koerper: null });
  assert.equal(V.wegVon('POST', '/api/app/messung/m1/start')?.name, 'messung_starten');
  assert.equal(V.wegVon('GET', '/api/app/messung/m1/bild.png')?.grund, 'Bilder der Ansicht');
  assert.equal(V.wegVon('POST', '/api/app/messung/m1/neu'), null, 'Lücke im Verzeichnis');
  assert.ok(passt(wegMuster('* /api/app/agent/*'), 'POST', '/api/app/agent/x/senden') && !passt(wegMuster('GET /api/app/lager'), 'POST', '/api/app/lager'));
  const liste = V.liste();
  assert.ok(liste.some((w) => w.name === 'ansicht_oeffnen') && !liste.some((w) => w.name === 'lager_lesen'), 'Werkzeuge eines Bereichs nur, wenn die Engine ihn hat');
  assert.deepEqual(liste.find((w) => w.name === 'messung_loeschen').annotations, { readOnlyHint: false, destructiveHint: true, openWorldHint: false });
  // Diese Engine: alle Einträge gültig, Namen eindeutig, jede Beschreibung da
  const hierV = aktionen(wurzel);
  assert.deepEqual(hierV.fehler, []);
  assert.equal(new Set(hierV.liste().map((w) => w.name)).size, hierV.liste().length);
  if (mit3dRender) assert.deepEqual(['skizze', 'final'].map((stufe) => hierV.stufeVon(hierV.finde('render_starten'), { stufe })), ['harmlos', 'fragt'], 'Final und Master nur mit Karte');
});

test('Pflichtprüfung: jeder Weg des Servers ist ein Werkzeug oder steht mit Grund ohne; ein neuer Weg ohne Eintrag ist rot', () => {
  assert.deepEqual(wegeAbdeckung(wurzel, aktionen(wurzel), { ordner: ENGINE.pflicht?.wegeOrdner ?? [] }), [], 'diese Engine: alles im Verzeichnis');
  const im = wegeImCode(wurzel).map((w) => w.weg);
  for (const w of ['/api/app/lager/neu', '/api/app/lager/:x/oeffnen', '/api/app/lager/:x/finder', '/api/app/education/*']) assert.ok(im.includes(w), `gefunden: ${w}`);
  // Kopie mit einem neuen Weg, als Text und als regulärer Ausdruck: rot, bis er eingetragen ist
  const k = join(t, 'abdeckung'); mkdirSync(join(k, 'werkzeuge'), { recursive: true });
  writeFileSync(join(k, 'server.mjs'), '// nur Kommentar: /api/app/im-kommentar zählt nicht\n');
  writeFileSync(join(k, 'werkzeuge', 'web.mjs'), "if (pfad === '/api/app/drucken' && req.method === 'POST') {}\nconst m = /^\\/api\\/app\\/steckdose\\/([^/]+)\\/(an|aus)$/.exec(pfad);\n");
  writeFileSync(join(k, 'engine.json'), JSON.stringify({ bereiche: [] }));
  assert.deepEqual(wegeAbdeckung(k, aktionen(k)).map((w) => w.weg), ['/api/app/drucken', '/api/app/steckdose/:x/an', '/api/app/steckdose/:x/aus']);
  writeFileSync(join(k, 'engine.json'), JSON.stringify({ bereiche: [], aktionen: { eigene: [{ name: 'drucken', weg: 'POST /api/app/drucken', beschreibung: 'Druckt.' }, { name: 'steckdose_an', weg: 'POST /api/app/steckdose/:id/an', beschreibung: 'Schaltet an.' }],
    keinWerkzeug: [{ weg: 'POST /api/app/steckdose/:id/aus', grund: 'Aus nur am Gerät' }] } }));
  assert.deepEqual(wegeAbdeckung(k, aktionen(k)), [], 'eingetragen: grün');
});

test('Ausweis: Datei mit Rechten 600 im Ordner 700, bleibt beim nächsten Start gleich; der Agent-Chat fragt vor dem Lesen', { skip: process.platform === 'win32' && 'Rechte 600 gibt es unter Windows nicht' }, () => {
  const alt = process.env.ENGINE_AUSWEIS_ORDNER; process.env.ENGINE_AUSWEIS_ORDNER = join(t, 'ausweis-probe');
  try {
    const a = ausweisSichern(wurzel, { name: 'Probe' }), b = ausweisSichern(wurzel, { name: 'Probe', adresse: '/tmp/x.sock' });
    assert.equal(a.ausweis, b.ausweis, 'derselbe Ausweis, nur die Adresse kommt dazu');
    assert.equal(ausweisLesen(wurzel).adresse, '/tmp/x.sock');
    assert.equal(statSync(ausweisDatei(wurzel)).mode & 0o777, 0o600); assert.equal(statSync(dirname(ausweisDatei(wurzel))).mode & 0o777, 0o700);
    assert.ok(!ausweisDatei(wurzel).startsWith(wurzel), 'nie im Projekt (Git)');
  } finally { if (alt === undefined) delete process.env.ENGINE_AUSWEIS_ORDNER; else process.env.ENGINE_AUSWEIS_ORDNER = alt; }
  assert.ok(geheimerPfad(join(process.env.HOME ?? '/x', '.config', 'engines', 'ausweise', 'engine-0123.json')), 'Ausweise zählen als Zugangsdaten (Karte im Agent-Chat)');
});

test('Engine läuft nicht: Liste sofort aus dem Verzeichnis, Aufruf mit klarer Meldung; im Agent-Chat bietet der Server nichts an', { timeout: 20000 }, async () => {
  const d = join(t, 'aus'); mkdirSync(d);
  const m = mcpStarten({ ENGINE_AGENT_ORDNER: join(d, 'agent'), ENGINE_AUSWEIS_ORDNER: join(d, 'ausweise') });
  try {
    const t0 = performance.now();
    const init = await m.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } });
    const liste = await m.rpc('tools/list');
    const ms = performance.now() - t0;
    assert.equal(init.result.serverInfo.name, 'engine');
    assert.deepEqual(liste.result.tools.map((w) => w.name), aktionen(wurzel).liste().map((w) => w.name));
    // Grenze aus dem Startzeitlimit von Codex in .codex/config.toml (startup_timeout_sec = 10): die Liste kommt weit davor, ohne die Engine zu fragen
    assert.ok(ms < 5000, `Liste nach ${Math.round(ms)} ms`);
    const r = await m.rufe('engine_lesen');
    assert.equal(r.fehler, true); assert.match(r.text, /läuft gerade nicht\. Starte sie im Projektordner mit npm start/);
  } finally { m.p.kill(); }
  const c = mcpStarten({ ENGINE_GESPRAECH: 'g-1', ENGINE_AUSWEIS_ORDNER: join(d, 'ausweise') });
  try { await c.rpc('initialize', {}); assert.deepEqual((await c.rpc('tools/list')).result.tools, [], 'im Agent-Chat: dort heißen sie mcp__app__…'); } finally { c.p.kill(); }
});

test('Agenten von außen: Werkzeuge mit Ausweis, live im Fenster, Karte nur aus dem Fenster, nie am Fenster-Schlüssel vorbei', { timeout: 120000 }, async () => {
  // In jeder Engine (Vorlage 0.6.1, Muster F-179): Lesen (engine_lesen), Ändern ohne Karte (Befehl werkstatt_melden), Karte (engine_neustarten); der Teil
  // mit dem Lager (Anlegen, Zeile markieren, Papierkorb) nur, wenn die Engine den Bereich hat
  const d = join(t, 'aussen'); mkdirSync(d);
  const s = await probeServer(d);
  assert.ok(await bis(() => existsSync(join(d, 'ausweise'))), 'der Dienst legt den Ausweis an');
  // Sitzung von Claude Code mit dem Titel, den T3 als custom-title schreibt: daran erkennt das Fenster, welcher T3-Chat handelt
  mkdirSync(s.ordner('c/projects/probe'), { recursive: true });
  writeFileSync(s.ordner('c/projects/probe/sitzung-probe-1234.jsonl'), JSON.stringify({ type: 'custom-title', customTitle: 'Lager aufräumen', sessionId: 'sitzung-probe-1234' }) + '\n');
  const m = mcpStarten({ ENGINE_AGENT_ORDNER: s.ordner('agent'), ENGINE_AUSWEIS_ORDNER: s.ordner('ausweise'), T3CODE_THREAD_ID: 'faden-probe', CLAUDE_CODE_SESSION_ID: 'sitzung-probe-1234' });
  const enden = () => s.ev.filter((e) => e.typ === 'ende').map((e) => e.aktion);
  try {
    await m.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } });
    // 1 · Lesen und Ändern ohne Karte (harmlos), live im Strom mit wer, was, Ergebnis
    const l = await m.rufe('engine_lesen');
    assert.equal(l.fehler, false); assert.equal(l.o.name, ENGINE.name);
    const w = await m.rufe('werkstatt_melden', { id: 'probe-aussen', text: 'Messung läuft' });
    assert.equal(w.o?.ok, true, w.text);
    assert.ok(existsSync(s.ordner('w/probe-aussen/stand.json')), 'der Schritt liegt in der Werkstatt');
    // Der Strom kommt über eine eigene Verbindung: Unter Last ist das Ergebnis beim Agenten, bevor das Ereignis hier ankommt (Baukasten, 20.11.2026)
    assert.ok(await bis(() => enden().length >= 2), 'beide Aktionen im Strom');
    assert.deepEqual(enden().map((a) => [a.name, a.status, a.wer.art, a.werName]), [['engine_lesen', 'fertig', 'claude', 'Claude · Lager aufräumen'], ['werkstatt_melden', 'fertig', 'claude', 'Claude · Lager aufräumen']], 'wer: Claude mit dem Titel des T3-Chats');
    assert.equal(enden()[1].satz, 'meldet in der Werkstatt: Messung läuft');
    assert.ok(s.ev.some((e) => e.typ === 'aktion' && e.aktion.name === 'werkstatt_melden' && e.aktion.status === 'laeuft'), 'sofort beim Beginn im Strom');
    assert.ok(!JSON.stringify(s.ev).includes('"args"'), 'Eingaben bleiben im Dienst');
    assert.deepEqual(readFileSync(s.ordner('agent/aktionen.jsonl'), 'utf8').trim().split('\n').map((z) => JSON.parse(z).name), ['engine_lesen', 'werkstatt_melden']);
    const letzte = await (await fetch(`${s.basis}/api/app/aktionen/letzte?zahl=1`)).json();
    assert.deepEqual([letzte.engine, letzte.aktionen.map((a) => a.name)], [ENGINE.name, ['werkstatt_melden']]);

    // 2 · App ohne offenes Fenster: klare Meldung (der Strom oben liest nur mit, ohne ?fenster=1, und kein Fenster fragt nach dem Stand)
    const a = await m.rufe('ansicht_oeffnen', { bereich: ENGINE.bereiche[0].id });
    assert.equal(a.o.ok, false); assert.match(a.o.fehler, /Fenster der Engine ist gerade nicht offen/);

    // 3 · Riskantes (stufe „fragt“): Karte im Fenster. Ohne Schlüssel, mit gefälschten Köpfen und mit dem Ausweis als Schlüssel: 403
    const karten = () => s.ev.filter((e) => e.typ === 'karte').map((e) => e.karte);
    const lauf = m.rufe('engine_neustarten');
    assert.ok(await bis(() => karten().length === 1), 'Karte im Fenster');
    const karte = karten()[0];
    assert.equal(karte.aktion.satz, 'startet die Engine neu');
    const ausweis = JSON.parse(readFileSync(join(s.ordner('ausweise'), readdirSync(s.ordner('ausweise')).find((x) => x.endsWith('.json'))), 'utf8')).ausweis;
    for (const kopf of [{}, nurKoepfe(s.basis), { ...nurKoepfe(s.basis), 'X-Engine-Fenster': ausweis, 'X-Engine-Ausweis': ausweis }])
      assert.equal((await s.post('/api/app/aktionen/antwort', { karte: karte.id, erlauben: true }, kopf)).status, 403, `Karte ohne Fenster-Schlüssel: ${JSON.stringify(Object.keys(kopf))}`);
    // Der Ausweis öffnet auch keinen Weg des Servers am Fenster vorbei (F-101): direkt an den Web-Server 403, gefälschtes Geheimnis der Web-Server 403
    assert.equal((await s.post('/api/app/lager/neu', { titel: 'x' }, { 'X-Engine-Ausweis': ausweis })).status, 403);
    assert.equal((await s.post('/api/app/lager/neu', { titel: 'x' }, { 'X-Engine-Agent': ausweis, 'X-Engine-Aktion': 'lager_neu' })).status, 403);
    assert.equal((await s.post('/api/app/aktionen/antwort', { karte: karte.id, erlauben: false })).status, 200, 'aus dem Fenster');
    const r = await lauf;
    assert.deepEqual([r.o.ok, r.o.abgelehnt], [false, true]);
    assert.ok(await bis(() => enden().some((e) => e.name === 'engine_neustarten' && e.status === 'abgelehnt')));
    assert.ok(s.ev.some((e) => e.typ === 'karte-weg' && e.id === karte.id && e.erlaubt === false));

    // 4 · Frage mit einem Klick (frage_stellen) im Fenster
    const f = m.rufe('frage_stellen', { frage: 'Welche Farbe?', antworten: ['Rot', 'Blau'] });
    assert.ok(await bis(() => karten().length === 2));
    const fk = karten()[1];
    assert.deepEqual([fk.art, fk.frage, fk.antworten], ['frage', 'Welche Farbe?', ['Rot', 'Blau']]);
    await s.post('/api/app/aktionen/antwort', { karte: fk.id, antwort: 'Blau' });
    assert.deepEqual((await f).o, { ok: true, antwort: 'Blau' });

    // 5 · Lager (nur mit dem Bereich): Anlegen mit zeigt, Papierkorb erlaubt
    if (MIT_LAGER) {
      const n = await m.rufe('lager_neu', { titel: 'Messplatz 2', art: 'Aufbau' });
      assert.equal(n.fehler, false, n.text); assert.ok(existsSync(join(s.ordner('lager'), n.o.eintrag.id, 'eintrag.json')), 'der Eintrag liegt im Lager');
      assert.ok(await bis(() => enden().some((e) => e.name === 'lager_neu')));
      const ln = enden().find((e) => e.name === 'lager_neu');
      assert.deepEqual([ln.satz, ln.zeigt], ['legt im Lager »Messplatz 2« an', { bereich: 'lager', markiere: n.o.eintrag.id }], 'die Seite öffnet den Bereich und markiert die neue Zeile');
      // Ohmwerk: ohne Notizbücher; Beispiel für „fragt“ im Lager ist aufbau_loeschen (Papierkorb)
      const weg = m.rufe('aufbau_loeschen', { id: n.o.eintrag.id });
      assert.ok(await bis(() => karten().length === 3));
      await s.post('/api/app/aktionen/antwort', { karte: karten()[2].id, erlauben: true });
      assert.notEqual((await weg).o?.abgelehnt, true, 'erlaubt: ausgeführt');
    }

    // 6 · Falscher Ausweis: Nein vom Dienst, nichts geschieht
    const code = await new Promise((ok) => {
      const q = request({ socketPath: adresse(s.ordner('agent')), path: '/aktionen/aufruf', method: 'POST', headers: { 'Content-Type': 'application/json', 'x-engine-ausweis': '0'.repeat(64) } }, (x) => { x.resume(); ok(x.statusCode); });
      q.on('error', () => ok(0)); q.end(JSON.stringify({ name: 'werkstatt_melden', args: { id: 'nein', text: 'nein' } }));
    });
    assert.equal(code, 403); assert.ok(!existsSync(s.ordner('w/nein')));

    // 7 · Erlaubt: engine_neustarten führt den Weg aus (der Web-Server startet neu und antwortet noch selbst); als Letztes, der Strom endet damit
    const neu = m.rufe('engine_neustarten');
    assert.ok(await bis(() => karten().length === (MIT_LAGER ? 4 : 3)));
    await s.post('/api/app/aktionen/antwort', { karte: karten().at(-1).id, erlauben: true });
    const nr = await neu;
    assert.equal(nr.o?.ok, true, `Neustart über das Werkzeug: ${nr.text}`);
  } finally { m.p.kill(); s.ab.abort(); }
});

test('Eigener Agent-Chat: Werkzeuge nach den Rechten des Gesprächs, live im Fenster als „Agent-Chat“; stufe „fragt“ auch bei „Arbeitet selbst“', { timeout: 120000 }, async () => {
  const d = join(t, 'chat'); mkdirSync(d);
  const s = await probeServer(d), lesen = (n) => { try { return readFileSync(s.ordner(n), 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
  const mcp = () => lesen('claude.jsonl').filter((z) => z.mcp), verlauf = (id) => { try { return JSON.parse(readFileSync(join(s.ordner('agent'), `${id}.json`), 'utf8')).verlauf; } catch { return []; } };
  const { id } = await s.post('/api/app/agent/neu', { modell: 'haiku', modus: 'selbst' });
  const sag = (text) => s.post(`/api/app/agent/${id}/senden`, { text });
  // Befehl aus dem Chat (in jeder Engine), mit Lager dazu ein Weg des Servers
  await sag('WERKZEUG mcp__app__werkstatt_melden {"id":"aus-dem-chat","text":"Schritt aus dem Chat"}');
  assert.ok(await bis(() => mcp().length >= 1, 20000), 'Aufruf über den MCP-Server „app“');
  const e = JSON.parse(mcp().at(-1).ergebnis.content[0].text);
  assert.equal(e.ok, true, JSON.stringify(e)); assert.ok(existsSync(s.ordner('w/aus-dem-chat/stand.json')));
  assert.ok(await bis(() => s.ev.some((x) => x.typ === 'ende' && x.aktion.name === 'werkstatt_melden')), 'im Strom');
  const ende = s.ev.find((x) => x.typ === 'ende' && x.aktion.name === 'werkstatt_melden')?.aktion;
  assert.deepEqual([ende?.wer.art, ende?.werName.startsWith('Agent-Chat'), ende?.status], ['chat', true, 'fertig']);
  assert.ok(await bis(() => verlauf(id).filter((x) => x.typ === 'fertig').length >= 1, 20000));
  if (MIT_LAGER) {
    await sag('WERKZEUG mcp__app__lager_neu {"titel":"Aus dem Chat"}');
    assert.ok(await bis(() => mcp().length >= 2, 20000));
    assert.equal(JSON.parse(mcp().at(-1).ergebnis.content[0].text).eintrag?.titel, 'Aus dem Chat');
    assert.ok(await bis(() => verlauf(id).filter((x) => x.typ === 'fertig').length >= 2, 20000));
  }
  // stufe „fragt“: Karte im Chat auch bei „Arbeitet selbst“, ohne „Immer“
  await sag('WERKZEUG mcp__app__engine_neustarten {}');
  assert.ok(await bis(() => s.ev.some((x) => x.typ === 'aktion' && x.aktion.name === 'engine_neustarten' && x.aktion.status === 'wartet' && x.aktion.imChat), 20000), 'Karte im Chat, die Leiste sagt es');
  const live = await new Promise((ok) => { const ab = new AbortController(); fetch(`${s.basis}/api/app/agent/${id}/live`, { signal: ab.signal }).then(async (r) => { const dec = new TextDecoder(); for await (const c of r.body) { const z = dec.decode(c); if (z.includes('"typ":"anfang"')) { ab.abort(); ok(JSON.parse(z.slice(z.indexOf('{'), z.lastIndexOf('}') + 1))); return; } } }).catch(() => {}); });
  const frage = live.offen.find((f) => /mcp__app__engine_neustarten/.test(f.name));
  assert.ok(frage, 'offene Karte im Chat'); assert.ok(!frage.immer && /jedes Mal/.test(frage.ohneImmer), `kein „Immer“: ${JSON.stringify(frage)}`);
  await s.post(`/api/app/agent/${id}/antwort`, { frage: frage.frage, erlauben: false });
  assert.ok(await bis(() => s.ev.some((x) => x.typ === 'ende' && x.aktion.name === 'engine_neustarten' && x.aktion.status === 'abgelehnt'), 20000));
  s.ab.abort();
});

test('Projekt: Claude Code (.mcp.json, .claude/settings.json) und Codex (.codex/config.toml) starten den Server „engine“ aus dem Projektordner', () => {
  const m = JSON.parse(readFileSync(join(wurzel, '.mcp.json'), 'utf8')).mcpServers?.engine;
  assert.deepEqual(m, { command: 'node', args: ['werkzeuge/engine-mcp.mjs'] });
  assert.ok(existsSync(join(wurzel, m.args[0])));
  assert.ok(JSON.parse(readFileSync(join(wurzel, '.claude', 'settings.json'), 'utf8')).enabledMcpjsonServers?.includes('engine'));
  const c = readFileSync(join(wurzel, '.codex', 'config.toml'), 'utf8');
  assert.match(c, /^\[mcp_servers\.engine\]$/m); assert.match(c, /^args = \["werkzeuge\/engine-mcp\.mjs"\]$/m);
  assert.match(c, /^env_vars = \[.*"T3CODE_THREAD_ID".*"ENGINE_GESPRAECH".*\]$/m, 'Codex gibt sonst den T3-Chat und das Gespräch nicht weiter');
  assert.match(c, /^tool_timeout_sec = \d+$/m, 'eine Karte darf länger warten als die Vorgabe von Codex');
  for (const f of ['.mcp.json', '.claude/settings.json', '.codex/config.toml']) assert.doesNotMatch(readFileSync(join(wurzel, f), 'utf8'), /\/Users\/|\\\\Users\\\\|ausweis/i, `${f}: kein Benutzerpfad, kein Ausweis`);
});

test('Verzeichnis 0.6.1: Werkzeuge nur für Bereiche der Engine, eigene ersetzen eingebaute, „ohne“, Wege nur für das Fenster, Befehle werden geprüft', () => {
  const V = (engine) => { const fehlerAus = console.error; console.error = () => {}; try { return aktionen(join(t, 'gibt-es-nicht'), { engine }); } finally { console.error = fehlerAus; } };
  // Punkt 3: ohne Lager keine Kurse, Notizen, Aufbauten; ohne Assets keine Assets
  const ohneLager = V({ bereiche: [{ id: 'agenten', name: 'Agenten' }] }).liste().map((w) => w.name);
  for (const n of ['kurse_lesen', 'kurs_notiz_schreiben', 'notizbuecher_lesen', 'notiz_schreiben', 'aufbau_im_finder', 'aufbau_eintragen', 'lager_neu', 'asset_oeffnen', 'render_stufe']) assert.ok(!ohneLager.includes(n), `${n} ohne seinen Bereich`);
  for (const n of ['engine_lesen', 'werkstatt_melden', 'wahlkarte_neu', 'pflicht_pruefen', 'befehl_stand', 'befehl_abbrechen']) assert.ok(ohneLager.includes(n), `${n} in jeder Engine`);
  // Punkt 11: eigene Aktion gleichen Namens ersetzt die eingebaute, „ohne“ nimmt eine heraus
  const eigen = V({ bereiche: [{ id: 'assets' }], aktionen: { ohne: ['asset_in_blender'], eigene: [{ name: 'asset_oeffnen', weg: 'POST /api/app/meine-assets/:id/auf', beschreibung: 'Öffnet ein eigenes Asset' }] } });
  assert.deepEqual([eigen.fehler, eigen.finde('asset_oeffnen').weg, eigen.finde('asset_oeffnen').eigen, !!eigen.finde('asset_in_blender'), !!eigen.finde('asset_im_finder')], [[], 'POST /api/app/meine-assets/:id/auf', true, false, true]);
  // Punkt 5 ohne F-101 aufzuweichen: Wege, die nur das Fenster darf, sind nie ein Werkzeug
  const vorbehalten = V({ aktionen: { eigene: [{ name: 'senden', weg: 'POST /api/app/agent/:id/senden', beschreibung: 'x' }, { name: 'rechte', weg: 'POST /api/app/einstellungen', beschreibung: 'x' }, { name: 'karte', weg: 'POST /api/app/aktionen/antwort', beschreibung: 'x' }] } });
  assert.deepEqual(vorbehalten.fehler.map((f) => f.split(':')[0]), ['senden', 'rechte', 'karte']);
  // Befehle: feste Liste, keine Shell, kein Platzhalter als Programm oder hinter -e, jeder Platzhalter mit Feld
  const b = V({ aktionen: { eigene: [
    { name: 'gut', befehl: ['node', 'werkzeuge/x.mjs', 'pause', '{?grund}'], eingabe: { '?grund': 'x' }, beschreibung: 'x' },
    { name: 'shell', befehl: ['sh', '-c', 'echo {x}'], beschreibung: 'x' }, { name: 'programm', befehl: ['{prog}', 'x'], eingabe: { prog: 'x' }, beschreibung: 'x' },
    { name: 'code', befehl: ['node', 'w.mjs', '-e', '{c}'], eingabe: { c: 'x' }, beschreibung: 'x' }, { name: 'ohnefeld', befehl: ['node', 'w.mjs', '{y}'], beschreibung: 'x' },
    { name: 'teil', befehl: ['node', 'w.mjs', '--x={y}'], eingabe: { y: 'x' }, beschreibung: 'x' }, { name: 'beides', weg: 'POST /api/app/x', befehl: ['node', 'w.mjs'], beschreibung: 'x' }] } });
  assert.deepEqual(b.fehler.map((f) => f.split(':')[0]), ['shell', 'programm', 'code', 'ohnefeld', 'teil', 'beides']);
  assert.deepEqual([b.finde('gut').ort, b.finde('gut').aendert, b.finde('gut').warten, b.finde('gut').frist, b.finde('gut').skript], ['befehl', true, 50, 1800, 'werkzeuge/x.mjs']);
  assert.deepEqual(befehlArgumente(['node', 'w.mjs', '{a}', '{?b}', '{--c:c}', '{--d:d...}', '{e...}'], { a: 'x y', c: true, d: ['1', 2], e: ['p', 'q'] }), ['node', 'w.mjs', 'x y', '--c', '--d', '1', '--d', '2', 'p', 'q']);
  assert.throws(() => befehlArgumente(['node', 'w.mjs', '{a}'], { a: '-rf' }), /darf nicht mit „-“ beginnen/);
  assert.throws(() => befehlArgumente(['node', 'w.mjs', '{a}'], { a: { x: 1 } }), /nur Text oder Zahl/);
  // Punkt 12: { fehler: null } ist kein Fehler
  assert.deepEqual([wegErgebnis(200, { fehler: null, x: 1 }).ok, wegErgebnis(200, { fehler: 'kaputt' }).ok, wegErgebnis(500, {}).ok, wegErgebnis(200, { ok: false }).ok], [true, false, false, false]);
});

test('Pflichtprüfung 2b/2c: ein Weg deckt seine Unterwege nicht (Punkt 7); jeder Befehl aus der Anleitung ist Werkzeug oder mit Grund ohne', () => {
  const k = join(t, 'regeln'); mkdirSync(join(k, 'werkzeuge'), { recursive: true }); mkdirSync(join(k, 'docs'));
  writeFileSync(join(k, 'server.mjs'), '');
  writeFileSync(join(k, 'werkzeuge', 'web.mjs'), "if (pfad === '/api/app/werkstatt') {}\nif (pfad.startsWith('/api/app/werkstatt/')) {}\nconst w = /^\\/api\\/app\\/(neustart|agent)(\\/|$)/;\n");
  for (const f of ['drucker.mjs', 'kappe.mjs', 'intern.mjs']) writeFileSync(join(k, 'werkzeuge', f), '');
  writeFileSync(join(k, 'package.json'), JSON.stringify({ scripts: { drucker: 'node werkzeuge/drucker.mjs', start: 'node server.mjs' } }));
  writeFileSync(join(k, 'AGENTS.md'), '- Drucken: `npm run drucker -- pause`\n- Kappe: `node werkzeuge/kappe.mjs auf`\n- Fremd: `node ~/Projekte/x/werkzeuge/y.mjs`, `node werkzeuge/gibts-nicht.mjs`\n');
  writeFileSync(join(k, 'docs', 'BEFEHLE.md'), 'python3 werkzeuge/intern.mjs');
  const engine = { bereiche: [], agent: { zusatz: 'Rufe node werkzeuge/kappe.mjs zu.' }, aktionen: { eigene: [{ name: 'werkstatt_stand', weg: 'GET /api/app/werkstatt', beschreibung: 'x' }] } };
  writeFileSync(join(k, 'engine.json'), JSON.stringify(engine));
  assert.deepEqual(wegeAbdeckung(k, aktionen(k)).map((w) => w.weg), ['/api/app/werkstatt/*'], 'Punkt 7: werkstatt_stand deckt /api/app/werkstatt/* nicht; (\\/|$) zählt nicht als Unterweg');
  assert.deepEqual(befehleInDoku(k).map((b) => `${b.skript} ← ${b.datei}`), ['werkzeuge/drucker.mjs ← AGENTS.md', 'werkzeuge/intern.mjs ← docs/BEFEHLE.md', 'werkzeuge/kappe.mjs ← AGENTS.md']);
  assert.deepEqual(befehleAbdeckung(k, aktionen(k)).map((b) => b.skript), ['werkzeuge/drucker.mjs', 'werkzeuge/intern.mjs', 'werkzeuge/kappe.mjs']);
  engine.aktionen.eigene.push({ name: 'drucker_pause', befehl: ['npm', 'run', 'drucker', '--', 'pause'], beschreibung: 'Pause' }, { name: 'kappe_auf', befehl: ['node', 'werkzeuge/kappe.mjs', 'auf'], beschreibung: 'Kappe auf' });
  engine.aktionen.keinWerkzeug = [{ weg: 'GET /api/app/werkstatt/*', grund: 'Bilder' }, { befehl: 'werkzeuge/intern.mjs', grund: 'nur zum Prüfen' }];
  writeFileSync(join(k, 'engine.json'), JSON.stringify(engine));
  const V2 = aktionen(k);
  assert.deepEqual([wegeAbdeckung(k, V2), befehleAbdeckung(k, V2).map((b) => b.skript)], [[], ['werkzeuge/drucker.mjs']], 'npm run drucker: das Skript ist werkzeuge/drucker.mjs, nicht der Name');
  engine.aktionen.eigene[1].befehl = ['node', 'werkzeuge/drucker.mjs', 'pause'];
  writeFileSync(join(k, 'engine.json'), JSON.stringify(engine));
  assert.deepEqual(befehleAbdeckung(k, aktionen(k)), [], 'eingetragen: grün');
  // diese Engine: jeder Befehl ihrer Anleitung ist abgedeckt
  assert.deepEqual(befehleAbdeckung(wurzel, aktionen(wurzel)), []);
});

test('plattform.mjs geht allein in einer Kopie (Punkt 10) und zählt eigene Laufzeit-Namen wie heimat.mjs', async () => {
  const k = join(t, 'nur-plattform'); mkdirSync(join(k, 'werkzeuge'), { recursive: true });
  cpSync(join(wurzel, 'werkzeuge', 'plattform.mjs'), join(k, 'werkzeuge', 'plattform.mjs'));
  writeFileSync(join(k, 'engine.json'), JSON.stringify({ heimat: { namen: ['LOCAL_', 'EIGEN_PORT', 'PATH'] } }));
  const P = await import(join(k, 'werkzeuge', 'plattform.mjs'));
  const env = P.fremdeUmgebung({ PATH: '/usr/bin', LOCAL_ORDNER: '/x', EIGEN_PORT: '1', ANDERS: 'bleibt', ENGINE_DATEN: '/x' });
  assert.deepEqual([env.LOCAL_ORDNER, env.EIGEN_PORT, env.ENGINE_DATEN, env.ANDERS, env.PATH], [undefined, undefined, undefined, 'bleibt', '/usr/bin']);
  const H = await import('../werkzeuge/heimat.mjs');
  assert.deepEqual(P.eigeneNamen(k), H.eigeneLaufzeitNamen(k), 'dieselbe Regel in beiden');
});

test('Demo: alle Orte, an die die Engine schreibt, liegen im Temp-Ordner der Demo, auch der Ausweis (Punkt 6)', () => {
  const namen = new Set();
  for (const f of [...readdirSync(join(wurzel, 'werkzeuge')).filter((x) => x.endsWith('.mjs')).map((x) => join('werkzeuge', x)), 'server.mjs'])
    for (const m of readFileSync(join(wurzel, f), 'utf8').matchAll(/process\.env\.(ENGINE_[A-Z0-9_]*(?:ORDNER|HAKEN|WURZELN|EINSTELLUNGEN|PAPIERKORB|DATEN|HEIM|DATEI))\b/g)) namen.add(m[1]);
  // nur gelesen oder folgt einem anderen Ort: Beispiele, Inhalte mit Skripten, Geheim-Orte des Rechners (nur Pfad-Stücke), Haken (liegt unter ENGINE_AGENTEN_WURZELN)
  for (const n of ['ENGINE_BEISPIELE_ORDNER', 'ENGINE_INHALT_ORDNER', 'ENGINE_GEHEIM_DATEI', 'ENGINE_AGENTEN_HAKEN', 'ENGINE_DATEN']) namen.delete(n);
  // Orte, die eine Engine nur liest, nennt sie in engine.json → pflicht.nurGelesen
  const gelesen = ENGINE.pflicht?.nurGelesen ?? [];
  assert.ok(Array.isArray(gelesen) && gelesen.every((n) => typeof n === 'string' && /^[A-Z][A-Z0-9_]*$/.test(n)), 'pflicht.nurGelesen: Liste von Namen');
  for (const n of gelesen) namen.delete(n);
  const demo = readFileSync(join(wurzel, 'werkzeuge', 'demo.mjs'), 'utf8');
  assert.deepEqual([...namen].filter((n) => !new RegExp(`(^|[^A-Z_])${n}(?::| =)`).test(demo)), []);   // gesetzt als Feld der Umgebung oder als process.env.<NAME> = …
});

test('Leiste: jede eigene Klasse mit Vorsilbe ak- (byte-gleiche Stylesheets wie assets.css setzen .lauf im Bereich Assets absolut, Vorlage 0.6.1)', () => {
  const js = readFileSync(join(wurzel, 'public', 'aktionen-live.js'), 'utf8'), css = readFileSync(join(wurzel, 'public', 'aktionen.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const klassen = new Set([...js.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].replace(/\$\{[^}]*\?\s*'\s*([\w-]+)'\s*:\s*''\s*\}/g, ' $1 ').replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)).filter(Boolean));
  for (const m of js.matchAll(/classList\.(?:toggle|add|remove)\('([\w-]+)'/g)) klassen.add(m[1]);
  for (const m of css.matchAll(/(?<![\w-])\.([a-z][\w-]*)(?=[\s.,:{>\[])/g)) klassen.add(m[1]);
  assert.deepEqual([...klassen].filter((k) => !k.startsWith('ak-') && !['kn', 'haupt', 'i'].includes(k)), []);
});

test('Vorlage 0.6.2: Kurse und Notizbücher hängen am Modul, nicht am Bereich; sh, zsh, bash nur mit festem Skript; Bau-Skript-Probe', () => {
  // Punkt 1: Engine ohne Bereich Lager, aber mit den Modulen hat die Werkzeuge
  const mit = aktionen(wurzel, { engine: { bereiche: [{ id: 'lernen', name: 'Lernen' }] } }).liste().map((w) => w.name);
  for (const n of ['kurse_lesen', 'kurs_notiz_schreiben', 'notiz_schreiben', 'notizbuecher_lesen', 'aufbau_eintragen']) assert.ok(mit.includes(n), `${n} mit dem Modul`);
  const ohneModul = aktionen(join(t, 'ohne-module'), { engine: { bereiche: [{ id: 'lager' }] } }).liste().map((w) => w.name);
  assert.ok(!ohneModul.includes('kurse_lesen') && !ohneModul.includes('notiz_schreiben') && ohneModul.includes('lager_neu'), 'ohne werkzeuge/lernen.mjs und notizbuecher.mjs keine Kurse und Notizen');
  const abgewaehlt = aktionen(wurzel, { engine: { bereiche: [], aktionen: { ohne: ['kurse_lesen'] } } }).liste().map((w) => w.name);
  assert.ok(!abgewaehlt.includes('kurse_lesen') && abgewaehlt.includes('kurs_notiz_lesen'), 'wer sie nicht will: aktionen.ohne');
  // Punkt 3: Shells mit festem Skript an zweiter Stelle, nie mit Schaltern
  const V = aktionen(join(t, 'shells'), { engine: { aktionen: { eigene: [
    { name: 'fabrik_zsh', befehl: ['zsh', 'werkzeuge/schwer.sh', '--', '{ordner}'], eingabe: { ordner: 'Ordner' }, beschreibung: 'x' },
    { name: 'sh_c', befehl: ['sh', '-c', 'echo x'], beschreibung: 'x' }, { name: 'bash_s', befehl: ['bash', '-s', '{x}'], eingabe: { x: 'x' }, beschreibung: 'x' },
    { name: 'pwsh', befehl: ['pwsh', 'x.ps1'], beschreibung: 'x' }] } } });
  assert.deepEqual(V.fehler.map((f) => f.split(':')[0]), ['sh_c', 'bash_s', 'pwsh']);
  assert.deepEqual(befehlArgumente(V.finde('fabrik_zsh').befehl, { ordner: 'a b; rm -rf x' }), ['zsh', 'werkzeuge/schwer.sh', '--', 'a b; rm -rf x']);
});

test('Pflichtprüfung 9b: das Bau-Skript läuft (Syntax und Probelauf ohne Bau); ein kaputtes Skript ist rot', { skip: process.platform !== 'darwin' && 'nur am Mac' }, async () => {
  const { bauSkriptProbe } = await import('../werkzeuge/check-regeln.mjs');
  const hier1 = bauSkriptProbe(wurzel);
  assert.ok(hier1.ok, hier1.text);
  for (const [fall, kaputt] of [['Syntax', 'if [ 1 = 1 ]; then\n'], ['Lauf', 'set -e\nnicht_da_befehl_0612\n']]) {
    const k = join(t, `bau-${fall}`); mkdirSync(join(k, 'app'), { recursive: true });
    cpSync(join(wurzel, 'engine.json'), join(k, 'engine.json'));
    writeFileSync(join(k, 'app', 'bauen.sh'), readFileSync(join(wurzel, 'app', 'bauen.sh'), 'utf8').replace('swift build -c release', `${kaputt}swift build -c release`));
    const r = bauSkriptProbe(k);
    assert.equal(r.ok, false, `${fall}: ${r.text}`);
  }
});

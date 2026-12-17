// Denken anzeigen und Lenken während der Arbeit.
// Ohne echte KI: Ersatz-Claude und Ersatz-Codex verhalten sich wie die echten Motoren (gemessen am 16.11.2026 mit Claude Code 2.1.325 und codex-cli 0.169.0):
//  · Claude Code liefert im Modus -p Denk-Blöcke ohne Text; mit --thinking-display=summarized eine Zusammenfassung. Ältere Fassungen kennen den Schalter nicht.
//  · Eine Nachricht mitten im Zug kommt erst nach dem laufenden Werkzeug an (25-s-Befehl: nach 22,2 s); mit interrupt sofort (0,77 s), der Befehl endet dabei.
// Geprüft: Ereignisse gedanke-start, gedanke-stueck (nur live), gedanke (ganz, mit Dauer, im Verlauf); ohne den Schalter läuft der Chat wie bisher; „angekommen“
// mit Wartezeit, sobald eine Lenkung beim Agenten ist; „sofort“ bricht den laufenden Schritt ab und stellt die Lenkung gleich zu (Claude und Codex).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { probenServerStarten } from './server-ende.mjs';
import { SCHLUESSEL, fenster } from './fenster-kopf.mjs';   // Ersatz-Hülle: Fenster-Schlüssel (F-149)

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function engine(t, zusatz = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'denken-lenken-'));
  const port = await freierPort(), basis = `http://localhost:${port}`, protokoll = join(tmp, 'claude.jsonl'), codexLog = join(tmp, 'codex.jsonl');
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), ERSATZ_PROTOKOLL: protokoll, CODEX_ERSATZ_LOG: codexLog,
    AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1' };
  for (const k of ['ENGINE_CLAUDE_KONTO', 'ERSATZ_AUFNEHMEN', 'ERSATZ_OHNE_DENKANZEIGE', 'ENGINE_OHNE_DENKANZEIGE']) delete env[k];
  Object.assign(env, zusatz);
  const beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, env, schluessel: SCHLUESSEL });
  const leser = new Set();
  t.after(async () => {
    for (const c of leser) c.abort();
    await beenden();
    rmSync(tmp, { recursive: true, force: true });
  });
  for (let i = 0; i < 100; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await warte(100); } }
  // die Probe auf --thinking-display läuft beim Start des Dienstes: warten, bis sie fertig ist (unter Last dauert sie länger)
  for (let i = 0; i < 300; i++) { try { if ((await (await fetch(`${basis}/api/app/agent`)).json()).denkAnzeige !== null) break; } catch { /* startet */ } await warte(100); }
  const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
  const zeilen = (d) => { try { return readFileSync(d, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
  async function gespraech(modell = 'haiku') {
    const { id } = await post('/api/app/agent/neu', { modell, modus: 'selbst' }), ev = [], c = new AbortController(), t0 = Date.now();
    leser.add(c);
    (async () => {
      try {
        const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), l = r.body.getReader(), d = new TextDecoder(); let rest = '';
        for (;;) { const { value, done } = await l.read(); if (done) break; rest += d.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ev.push({ t: Date.now() - t0, ...JSON.parse(b.slice(6)) }); } }
      } catch { /* zu */ }
    })();
    for (let i = 0; i < 100 && !ev.length; i++) await warte(20);
    const typ = (t) => ev.filter((e) => e.typ === t);
    const bis = async (f, ms = 30000) => { const a = Date.now(); while (Date.now() - a < ms) { if (f()) return true; await warte(20); } return false; };
    return { id, ev, typ, bis, zu: () => c.abort(), senden: (text, mehr = {}) => post(`/api/app/agent/${id}/senden`, { text, ...mehr }), datei: () => JSON.parse(readFileSync(join(tmp, 'agent', `${id}.json`), 'utf8')) };
  }
  return { basis, beenden, tmp, gespraech, claude: () => zeilen(protokoll), codex: () => zeilen(codexLog) };
}

// Beleg:
test('Denken anzeigen: Claude mit --thinking-display=summarized, Codex mit summary; im Verlauf steht der ganze Gedanke mit Dauer', { timeout: 60000 }, async (t) => {
  const e = await engine(t), g = await e.gespraech('haiku');
  await g.senden('DENKEN bitte');
  assert.ok(await g.bis(() => g.typ('fertig').length === 1), 'fertig');
  const start = e.claude().find((z) => z.args); assert.ok(start.args.includes('--thinking-display=summarized'), 'Claude Code bekommt den Schalter');
  assert.equal(g.typ('gedanke-start').length, 1); assert.deepEqual(g.typ('gedanke-stueck').map((x) => x.text), ['Ich überlege, ', 'welche Variante passt.']);
  const [ge] = g.typ('gedanke'); assert.equal(ge.text, 'Ich überlege, welche Variante passt.'); assert.ok(Number.isFinite(ge.ms) && ge.ms >= 0, `Dauer ${ge.ms} ms`);   // unter Last kommen Anfang und Ende im selben Paket an (gemessen 0 ms); die Seite zeigt mindestens 1 s
  for (let i = 0; i < 200 && !g.datei().verlauf.some((x) => x.typ === 'gedanke'); i++) await warte(50);   // unter Last schreibt die Engine später
  const v = g.datei().verlauf; assert.ok(v.some((x) => x.typ === 'gedanke' && x.text === ge.text), 'Gedanke im Verlauf'); assert.ok(!v.some((x) => x.typ === 'gedanke-stueck'), 'Stücke nicht im Verlauf');
  g.zu();
  const c = await e.gespraech('gpt-6.1-terra');
  await c.senden('DENKEN bitte');
  assert.ok(await c.bis(() => c.typ('fertig').length === 1), 'Codex fertig');
  assert.equal(e.codex().find((z) => z.an === 'turn/start')?.params?.summary, 'auto', 'Codex bekommt summary');
  assert.equal(c.typ('gedanke')[0]?.text, 'Ich prüfe die Dateien.');
  c.zu();
});

test('Claude Code ohne den Schalter (ältere Fassung): kein --thinking-display, der Chat läuft wie bisher', { timeout: 60000 }, async (t) => {
  const e = await engine(t, { ERSATZ_OHNE_DENKANZEIGE: '1' }), g = await e.gespraech('haiku');
  await g.senden('DENKEN bitte');
  assert.ok(await g.bis(() => g.typ('fertig').length === 1), 'fertig, ohne Absturz');
  assert.ok(!e.claude().find((z) => z.args).args.some((a) => a.startsWith('--thinking-display')));
  assert.equal(g.typ('fehler').length, 0); assert.equal(g.typ('gedanke')[0]?.text ?? '', '', 'leerer Gedanke wie beim echten Claude Code im Modus -p');
  g.zu();
});

// Am PC blieben nach der Probe des Windows-Installers 32 Dateien unter AppData\Local\claude-cli-nodejs\Cache\<App-Ordner>\mcp-logs*,
// obwohl niemand den Chat benutzt hatte. Die Probe auf --thinking-display läuft bei jedem Start des Dienstes; ohne --strict-mcp-config legt Claude Code
// dabei je eingetragenem MCP-Server eine Datei in seinem Zwischenspeicher an (am Mac nachgestellt mit Claude Code 2.1.326: eine je Server, mit dem Schalter keine).
// Beleg:
test('Ohne Zutun startet Claude Code nur ohne MCP-Server: Probe beim Start des Dienstes und Modell-Liste beim Laden der Seite mit --strict-mcp-config (F-175)', { timeout: 60000 }, async (t) => {
  const d = mkdtempSync(join(tmpdir(), 'ohne-zutun-')), aufrufe = join(d, 'aufrufe.jsonl');
  const e = await engine(t, { ERSATZ_AUFRUFE: aufrufe });   // wartet, bis die Probe fertig ist, und fragt dabei /api/app/agent wie die Seite beim Laden
  t.after(() => rmSync(d, { recursive: true, force: true }));
  const a = readFileSync(aufrufe, 'utf8').trim().split('\n').map((z) => JSON.parse(z));
  assert.ok(a.some((x) => x.includes('--thinking-display=summarized') && !x.includes('--input-format')), `Probe gelaufen: ${JSON.stringify(a)}`);
  assert.ok(a.some((x) => x.includes('--no-session-persistence')), `Modell-Liste geholt: ${JSON.stringify(a)}`);
  assert.deepEqual(a.filter((x) => !x.includes('--strict-mcp-config')), [], 'jeder Start ohne Zutun ohne MCP-Server');
  assert.equal((await (await fetch(`${e.basis}/api/app/agent`)).json()).denkAnzeige, true, 'die Probe erkennt den Schalter weiter');
});

// Beleg:
test('Lenken: „angekommen“ mit Wartezeit; „sofort“ bricht den laufenden Schritt ab und stellt gleich zu (Claude und Codex)', { timeout: 90000 }, async (kontext) => {
  const e = await engine(kontext, { ERSATZ_AUFNEHMEN: '1' });
  // Ohne „sofort“: die Lenkung geht in den laufenden Zug und kommt nach dem Schritt an
  const g = await e.gespraech('haiku');
  await g.senden('Arbeite DAUER 1500'); assert.ok(await g.bis(() => g.typ('stueck').length > 0), 'Zug läuft');
  const r1 = await g.senden('Lenkung eins'); assert.equal(r1.nachgeschoben, true);
  assert.ok(await g.bis(() => g.typ('angekommen').length === 1), 'angekommen gemeldet');
  // Frist aus dem falschen Fall: Käme die Lenkung sofort an (ohne auf den Schritt von 1500 ms zu warten), wären es nahezu 0 ms. Untergrenze 500 ms;
  // Last macht die Wartezeit nur länger, nie kürzer.
  assert.ok(g.typ('angekommen')[0].ms >= 500, `nach dem Schritt (${g.typ('angekommen')[0].ms} ms)`);
  assert.ok(await g.bis(() => g.typ('fertig').length === 1)); g.zu();
  // Mit „sofort“: interrupt, die Lenkung ist nach Bruchteilen einer Sekunde da, obwohl der Schritt noch 20 s gedauert hätte
  // Frist aus dem falschen Fall: Ohne interrupt käme die Lenkung erst nach dem laufenden Schritt an, also
  // frühestens SCHRITT minus der Zeit zwischen Start des Schritts und t. Die Grenze liegt bei der Hälfte des Schritts: Das trennt beide Fälle,
  // auch wenn der Rechner langsam ist. Bis Vorlage 0.4.0 galten 3000 ms („meist schnell“), gemessen einmal 3865 ms bei Rechnerlast 16.
  const SCHRITT = 20000, SOFORT = SCHRITT / 2;
  const s = await e.gespraech('haiku');
  await s.senden(`Arbeite DAUER ${SCHRITT}`); assert.ok(await s.bis(() => s.typ('stueck').length > 0), 'langer Zug läuft');
  const t = Date.now(); await s.senden('Lenkung sofort', { sofort: true });
  assert.ok(await s.bis(() => s.typ('angekommen').length === 1, SOFORT), `sofort angekommen (nach ${Date.now() - t} ms)`);
  assert.ok(Date.now() - t < SOFORT, `sofort: ${Date.now() - t} ms`);
  assert.ok(e.claude().some((z) => z.interrupt), 'Claude Code bekam interrupt');
  assert.equal(s.typ('fehler').length, 0, 'der gewollt abgebrochene Zug ist kein Fehler im Chat');
  // Nur Warten (Vorgabe von bis: 30 s), keine Zeitgrenze: Der falsche Fall wäre „nie frei“, die Zeit trennt hier nichts.
  assert.ok(await s.bis(() => s.typ('fertig').length >= 1 && s.typ('status').at(-1)?.status === 'frei'), 'danach frei');
  assert.ok(e.claude().some((z) => z.nachricht === 'Lenkung sofort'), 'Lenkung als eigener Zug bearbeitet'); s.zu();
  // Codex: steer gilt als angekommen; „sofort“ unterbricht den Zug (turn/interrupt) und startet die Lenkung als neuen Zug
  const c = await e.gespraech('gpt-6.1-terra');
  await c.senden('LANG arbeiten'); assert.ok(await c.bis(() => e.codex().some((z) => z.an === 'turn/start')), 'Codex-Zug läuft'); await warte(200);
  await c.senden('Lenkung Codex', { sofort: true });
  assert.ok(await c.bis(() => e.codex().some((z) => z.an === 'turn/interrupt')), 'turn/interrupt');
  assert.ok(await c.bis(() => c.typ('angekommen').length === 1), 'Codex: angekommen');
  assert.ok(await c.bis(() => e.codex().filter((z) => z.an === 'turn/start').length === 2), 'Lenkung als neuer Zug');
  c.zu();
});

if (process.platform === 'win32') {
  test('F-160: Das Ende der Windows-Probe beendet auch einen offenen Zug und gibt den Ordner frei', { timeout: 45000 }, async (t) => {
    const e = await engine(t), g = await e.gespraech();
    await g.senden(`Arbeite DAUER 20000 FREIGABE ${join(e.tmp, 'gesperrt')}`);
    assert.ok(await g.bis(() => g.typ('stueck').length), 'Ersatz-Claude arbeitet');
    const { waechter, web, dienst } = await (await fetch(e.basis + '/api/app/neustart')).json();
    const pids = [waechter.pid, web.pid, dienst.pid, e.claude().find((z) => z.args)?.pid];
    assert.ok(pids.every((pid) => Number.isInteger(pid) && pid > 0));
    g.zu();
    await e.beenden();
    for (const pid of pids) assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  });
}

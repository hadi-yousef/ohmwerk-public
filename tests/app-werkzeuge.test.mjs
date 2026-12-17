// bringen, und das mit rückfrage in einem klick was copilot besser konnte in unserem werkzeug bringen“): die Werkzeugliste aus engine.json, der
// MCP-Server „app“ (Protokoll, Schlüssel, Fehler) und der ganze Weg im Agenten-Dienst ohne Browser: Ersatz-Claude startet den echten MCP-Server
// aus --mcp-config, ein Leser des Ereignisstroms spielt die offene App. Dazu Vorwärmen (Motor startet vor der Nachricht) und Codex.
// Was nur im Browser geht,
// steht in tests/notizen-oberflaeche.test.mjs: ein Chrome für alle Prüfungen der Oberfläche.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { appWerkzeuge } from '../werkzeuge/app-werkzeuge.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';
import { adresse } from '../werkzeuge/dienst-adresse.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..'), ENGINE = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
const BEREICHE = (ENGINE.bereiche ?? []).map((b) => b.id), EIGENE = [...(ENGINE.aktionen?.eigene ?? []), ...(ENGINE.agent?.werkzeuge ?? [])].map((w) => w.name);
const t = mkdtempSync(join(tmpdir(), 'app-wz-'));
// Adresse des Dienstes, die der Server für den Probe-Ordner d wählt: dieselbe Regel wie in server.mjs (werkzeuge/dienst-adresse.mjs). In einem tiefen Temp-Ordner
// ist es nicht ausgabe/agent/dienst.sock, sondern ein kürzerer Pfad.
const dienstAdresse = (d) => adresse(resolve(join(d, 'agent')));
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const lesen = (datei) => { try { return readFileSync(datei, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const inhalt = (e) => JSON.parse(e.ergebnis.content[0].text);
const server = [];
test.after(async () => { for (const s of server) await serverBeenden(s); await ordnerWeg(t); });

// Probe-Server der Engine mit Ersatz-Claude und Ersatz-Codex, alle Ordner im Probe-Ordner d
async function probeServer(d, mehr = {}) {
  const port = await freierPort(), basis = `http://localhost:${port}`, o = (n) => join(d, n);
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: o('claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: o('codex.jsonl'),
    AGENT_MODEL: '', ENGINE_AGENT_ORDNER: o('agent'), ENGINE_STAND_ORDNER: o('w'), ENGINE_AGENTEN_WURZELN: o('c'), ENGINE_PAPIERKORB: o('korb'), ENGINE_EINSTELLUNGEN: o('einstellungen.json'),
    ENGINE_KONTEN_HEIM: o('heim'), ENGINE_T3_EINSTELLUNGEN: o('t3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_LAGER_ORDNER: o('lager'), ENGINE_ASSETS_ORDNER: o('assets'), ENGINE_LERNEN_ORDNER: o('lernen'),
    ENGINE_AUFBAU_ORDNER: o('aufbauten'), ENGINE_AGENTEN_HAKEN: o('haken.json'), AUFNAHMEN_ORDNER: o('aufnahmen'), ENGINE_NICHT_OEFFNEN: '1', ...mehr };
  const p = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env }); server.push(p);
  assert.ok(await bis(async () => { try { return (await fetch(`${basis}/api/engine`)).ok; } catch { return false; } }, 10000), 'Server läuft');
  const post = async (pfad, k = {}) => (await fetch(basis + pfad, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(k) })).json();
  return { basis, post, claude: () => lesen(o('claude.jsonl')), codex: () => lesen(o('codex.jsonl')), verlauf: (id) => { try { return JSON.parse(readFileSync(join(o('agent'), `${id}.json`), 'utf8')).verlauf; } catch { return []; } } };
}

test('Werkzeugliste: allgemein, Bereiche aus engine.json, eigene Werkzeuge und was abgewiesen wird', () => {
  const d = join(t, 'liste'); mkdirSync(d);
  writeFileSync(join(d, 'engine.json'), JSON.stringify({ bereiche: [{ id: 'lager', name: 'Lager' }, { id: 'heute', name: 'Heute' }], agent: { werkzeuge: [
    { name: 'eintrag_waehlen', beschreibung: 'Wählt einen Eintrag.', eingabe: { nr: 'Nummer des Eintrags' }, satz: 'wählt Nr. {nr}' },
    { name: 'Falsch-Name', beschreibung: 'x' }, { name: 'eintrag_waehlen', beschreibung: 'doppelt' },   // seit 0.6.1 ersetzt ein eigener Name einer eingebauten diese; doppelt ist nur zweimal eigen
    { name: 'loeschen', beschreibung: 'Löscht etwas', aendert: true }, { name: 'ohne_text' }] } }));
  const fehlerAus = console.error; console.error = () => {};   // die Warnung des Dienstes gehört hier zum Test
  let a; try { a = appWerkzeuge(d); } finally { console.error = fehlerAus; }
  // Seit Vorlage 0.6.0 kommt die Liste aus dem Verzeichnis aller Aktionen (werkzeuge/aktionen.mjs): App, Wege des Servers, eigene
  const namen = a.liste().map((w) => w.name);
  assert.deepEqual(namen.slice(0, 5), ['frage_stellen', 'ansicht_lesen', 'zustand_lesen', 'zustand_setzen', 'ansicht_oeffnen']);
  assert.deepEqual(namen.slice(-2), ['eintrag_waehlen', 'loeschen'], 'eigene am Ende; seit 0.6.0 auch Werkzeuge, die ändern (mit Karte nach den Rechten)');
  assert.ok(namen.includes('lager_neu') && !namen.includes('assets_lesen'), 'Werkzeuge eines Bereichs nur mit dem Bereich (hier Lager, ohne Assets)');
  assert.equal(a.fehler.length, 3, a.fehler.join(' | '));
  const art = (n) => a.liste().find((w) => w.name === n).annotations;
  assert.deepEqual([art('lager_lesen').readOnlyHint, art('lager_neu').readOnlyHint, art('zustand_setzen').readOnlyHint, art('engine_neustarten').destructiveHint, art('loeschen').readOnlyHint], [true, false, false, true, false]);
  assert.deepEqual([a.satz('zustand_setzen', { bereich: 'lager', links: 'arbeit' }), a.finde('zustand_setzen').pruefen({}), a.finde('zustand_setzen').pruefen({ bereich: 'nirgends' })],
    ['ändert die Ansicht: öffnet Lager, wählt arbeit', 'zustand_setzen braucht bereich, links oder werte.', 'Bereich unbekannt: nirgends. Möglich: lager, heute']);
  assert.deepEqual(a.finde('ansicht_oeffnen').inputSchema.properties.bereich.enum, ['lager', 'heute']);
  assert.deepEqual(a.finde('eintrag_waehlen').inputSchema, { type: 'object', properties: { nr: { type: 'string', description: 'Nummer des Eintrags' } }, required: ['nr'] });
  assert.deepEqual([a.satz('eintrag_waehlen', { nr: '7' }), a.satz('ansicht_oeffnen', { bereich: 'lager' }), a.satz('frage_stellen', { frage: 'Weiter?' }), a.satz('gibts_nicht', {})],
    ['wählt Nr. 7', 'öffnet Lager', 'fragt dich: Weiter?', 'gibts_nicht']);
  assert.match(a.finde('ansicht_oeffnen').pruefen({ bereich: 'nirgends' }), /Bereich unbekannt: nirgends\. Möglich: lager, heute/);
  assert.equal(a.finde('ansicht_oeffnen').pruefen({ bereich: 'heute' }), '');
  const ohne = join(t, 'ohne'); mkdirSync(ohne);
  assert.deepEqual(appWerkzeuge(ohne).liste().map((w) => w.name).slice(0, 5), ['frage_stellen', 'ansicht_lesen', 'zustand_lesen', 'zustand_setzen', 'engine_lesen'], 'ohne engine.json kein ansicht_oeffnen');
  // Diese Engine: ihre Bereiche, ihre eigenen Werkzeuge, alle gültig
  const hierA = appWerkzeuge(wurzel);
  assert.deepEqual(hierA.fehler, [], 'die eigenen Werkzeuge in engine.json dieser Engine sind gültig');
  const hierN = hierA.liste().map((w) => w.name);
  assert.deepEqual(hierN.slice(0, BEREICHE.length ? 5 : 4), ['frage_stellen', 'ansicht_lesen', 'zustand_lesen', 'zustand_setzen', ...(BEREICHE.length ? ['ansicht_oeffnen'] : [])]);
  assert.deepEqual(EIGENE.length ? hierN.slice(-EIGENE.length) : [], EIGENE, 'eigene Werkzeuge der Engine am Ende');
  assert.deepEqual(hierA.finde('ansicht_oeffnen')?.inputSchema.properties.bereich.enum ?? [], BEREICHE, 'ansicht_oeffnen kennt genau die Bereiche aus engine.json');
});

test('MCP-Server „app“: Protokoll, Liste und Aufruf über den Socket des Dienstes, Schlüssel, Fehler', { timeout: 20000 }, async () => {
  const sock = adresse(t), anfragen = [];   // wie der Server: in einem tiefen Temp-Ordner wäre t/d.sock zu lang für einen Socket
  const dienst = createServer(async (req, res) => {
    let k = ''; for await (const d of req) k += d;
    anfragen.push([req.method, req.url, req.headers['x-aktion-schluessel'], req.headers.host]);
    const senden = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers['x-aktion-schluessel'] !== 'geheim') return senden(403, { fehler: 'Schlüssel fehlt' });
    if (req.url.endsWith('/werkzeuge')) return senden(200, { werkzeuge: [{ name: 'ansicht_lesen', description: 'd', inputSchema: { type: 'object', properties: {} } }] });
    const o = JSON.parse(k); return senden(200, o.name === 'kaputt' ? { ok: false, fehler: 'geht nicht' } : { ok: true, echo: o });
  });
  await new Promise((ok) => dienst.listen(sock, ok));
  const starte = (schluessel) => {
    const p = spawn(process.execPath, [join(wurzel, 'werkzeuge', 'app-mcp.mjs')], { env: { ...process.env, ENGINE_DIENST_ADRESSE: sock, ENGINE_GESPRAECH: 'g-1', ENGINE_AKTION_SCHLUESSEL: schluessel }, stdio: ['pipe', 'pipe', 'inherit'] });
    let rest = '', nr = 0; const offen = new Map(), alle = [];
    p.stdout.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const m = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); alle.push(m); offen.get(m.id)?.(m); } });
    const rpc = (method, params = {}) => new Promise((ok) => { const id = ++nr; offen.set(id, ok); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    return { p, rpc, alle, mitteilung: (method) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n') };
  };
  const a = starte('geheim');
  try {
    const i = await a.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.deepEqual([i.result.protocolVersion, i.result.serverInfo.name, !!i.result.capabilities.tools], ['2025-03-26', 'app', true]);
    a.mitteilung('notifications/initialized');
    assert.deepEqual((await a.rpc('tools/list')).result.tools.map((w) => w.name), ['ansicht_lesen']);
    const r = await a.rpc('tools/call', { name: 'ansicht_lesen', arguments: { x: 1 } });
    assert.equal(r.result.isError, false);
    assert.deepEqual(JSON.parse(r.result.content[0].text), { ok: true, echo: { name: 'ansicht_lesen', args: { x: 1 } } });
    const f = await a.rpc('tools/call', { name: 'kaputt', arguments: {} });
    assert.equal(f.result.isError, true); assert.match(f.result.content[0].text, /geht nicht/);
    assert.equal((await a.rpc('gibt/es/nicht')).error.code, -32601);
    assert.equal(a.alle.filter((m) => m.id === undefined).length, 0, 'auf Mitteilungen keine Antwort');
    assert.deepEqual(anfragen.slice(0, 2), [['GET', '/api/app/agent/g-1/werkzeuge', 'geheim', 'localhost'], ['POST', '/api/app/agent/g-1/aktion', 'geheim', 'localhost']]);
  } finally { a.p.kill(); }
  const b = starte('falsch');
  try {
    await b.rpc('initialize', {});
    assert.match((await b.rpc('tools/list')).error.message, /Schlüssel fehlt/);
    const r = await b.rpc('tools/call', { name: 'ansicht_lesen', arguments: {} });
    assert.equal(r.result.isError, true); assert.match(r.result.content[0].text, /Schlüssel fehlt/);
  } finally { b.p.kill(); await new Promise((ok) => dienst.close(ok)); }
});

test('Dienst: Vorwärmen, App-Werkzeuge über den echten MCP-Server, App nicht offen, Karte im Chat, Rückfrage mit Antwort, Ablehnen und Nachricht', { timeout: 90000 }, async () => {
  const d = join(t, 'dienst'); mkdirSync(d);
  const s = await probeServer(d), mcp = () => s.claude().filter((z) => z.mcp), antworten = () => s.claude().filter((z) => z.antwort).map((z) => z.antwort);
  const { id } = await s.post('/api/app/agent/neu', { modell: 'haiku', modus: 'fragen' });   // „Fragen“: App-Werkzeuge brauchen trotzdem keine Karte zum Erlauben
  const sag = (text) => s.post(`/api/app/agent/${id}/senden`, { text });
  const fertige = () => s.verlauf(id).filter((e) => e.typ === 'fertig').length;

  // 1 · Vorwärmen: der Motor startet vor der Nachricht, ein zweites Vorwärmen und die Nachricht nehmen denselben Prozess
  assert.deepEqual(await s.post(`/api/app/agent/${id}/vorwaermen`), { ok: true, laeuft: true, vorgewaermt: true });
  assert.deepEqual(await s.post(`/api/app/agent/${id}/vorwaermen`), { ok: true, laeuft: true }, 'läuft schon: nichts Neues');
  // ohne Uhr (unter Last bootet der Ersatz-Prozess langsam): Er meldet sich, sobald die Engine ihm den Server „app“ anmeldet, noch ohne Nachricht
  assert.ok(await bis(() => s.claude().some((z) => z.args), 15000), 'Motor gestartet, bevor eine Nachricht kam');
  assert.equal(s.claude().filter((z) => z.nachricht).length, 0);
  await sag('Hallo DAUER 0');
  assert.ok(await bis(() => fertige() === 1), 'erste Antwort da');
  const starts = s.claude().filter((z) => z.args);
  assert.equal(starts.length, 1, 'ein Prozess für Vorwärmen und Nachricht');

  // 2 · ohne offene App: ein Werkzeug der Seite sagt das, statt zu warten; Claude Code bekommt den Server mit eigenem Zeitlimit
  await sag('WERKZEUG mcp__app__ansicht_lesen {}');
  assert.ok(await bis(() => mcp().length === 1, 15000), 'Aufruf ohne offene App kommt zurück');
  assert.equal(mcp()[0].ergebnis.isError, true); assert.match(inhalt(mcp()[0]).fehler, /nicht offen/);
  assert.equal(antworten().at(-1).behavior, 'allow', 'ohne Karte zum Erlauben');
  assert.deepEqual(mcp()[0].werkzeuge.map((w) => w.name), appWerkzeuge(wurzel).liste().map((w) => w.name), 'die ganze Liste des Verzeichnisses (Vorlage 0.6.0)');
  // angemeldet mit mcp_set_servers gleich nach dem Start, nicht mit --mcp-config (damit wartet Claude Code in den ersten Sekunden jeden Zug auf alle MCP-Server)
  const args = starts[0].args, gesetzt = s.claude().filter((z) => z.mcpSetzen), conf = gesetzt[0]?.mcpSetzen.app;
  assert.ok(!args.includes('--mcp-config'), 'kein --mcp-config'); assert.equal(gesetzt.length, 1, 'einmal je Prozess angemeldet');
  assert.deepEqual([conf.command, /app-mcp\.mjs$/.test(conf.args[0]), conf.alwaysLoad, conf.timeout, conf.env.ENGINE_GESPRAECH], [process.execPath, true, true, 43200000, id]);
  assert.ok(conf.env.ENGINE_DIENST_ADRESSE === dienstAdresse(d) && conf.env.ENGINE_AKTION_SCHLUESSEL.length >= 32, `Socket des Dienstes (${dienstAdresse(d)}) und Schlüssel; gefunden: ${conf.env.ENGINE_DIENST_ADRESSE}`);
  assert.ok(args[args.indexOf('--append-system-prompt') + 1].includes(`frage_stellen: ${N.Wer} sieht eine Karte und antwortet mit einem Klick`));
  assert.equal((await fetch(`${s.basis}/api/app/agent/${id}/werkzeuge`)).status, 403, 'Liste nur mit dem Schlüssel des Dienstes');

  // 3 · offene App (hier ein Leser des Ereignisstroms): Sie führt aus und antwortet; eine Karte im Ergebnis geht in den Chat, nicht an den Agenten
  const ereignisse = [], strom = await fetch(`${s.basis}/api/app/agent/${id}/live`), leser = strom.body.getReader(), dek = new TextDecoder();
  (async () => { let rest = ''; for (;;) { const { value, done } = await leser.read(); if (done) return; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 2); if (!z.startsWith('data: ')) continue; const e = JSON.parse(z.slice(6)); ereignisse.push(e);
    if (e.typ === 'aktion') s.post(`/api/app/agent/${id}/aktion-ergebnis`, { nr: e.nr, ergebnis: e.name === 'ansicht_lesen' ? { ok: true, sieht: 'Bereich Probe', karte: { art: 'probe', daten: { n: 1 } } } : { ok: false, fehler: 'unbekannt' } }); } } })().catch(() => {});
  try {
    await sag('WERKZEUG mcp__app__ansicht_lesen {}');
    assert.ok(await bis(() => mcp().length === 2, 15000));
    assert.deepEqual([inhalt(mcp()[1]), mcp()[1].ergebnis.isError], [{ ok: true, sieht: 'Bereich Probe' }, false]);
    assert.ok(await bis(() => s.verlauf(id).some((e) => e.typ === 'karte')), 'Karte im Verlauf');
    assert.deepEqual(s.verlauf(id).filter((e) => e.typ === 'karte').map(({ art, daten }) => ({ art, daten })), [{ art: 'probe', daten: { n: 1 } }]);
    assert.ok(!s.verlauf(id).some((e) => e.typ === 'aktion'), 'die Aktion selbst steht nicht im Verlauf (nur live)');
    assert.ok(s.verlauf(id).some((e) => e.typ === 'werkzeug' && e.satz === 'sieht nach, was du siehst'), 'Schrittzeile in einfachen Worten');
    assert.deepEqual(await s.post(`/api/app/agent/${id}/aktion-ergebnis`, { nr: 'gibt-es-nicht', ergebnis: {} }), { ok: false }, 'fremde Nummer: nichts');

    // 4 · frage_stellen: dieselbe Karte wie Claudes Frage mit einer Frage; die Antwort kommt beim Agenten an
    const karte = async (frage) => { assert.ok(await bis(() => ereignisse.some((e) => e.typ === 'frage' && e.vorschau?.auswahl?.[0]?.frage === frage), 10000), `Karte „${frage}“`); return ereignisse.findLast((e) => e.typ === 'frage' && e.vorschau.auswahl[0].frage === frage); };
    await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: 'Weiter so?', antworten: ['Ja', 'Nein'], kopf: 'Probe' })}`);
    const k1 = await karte('Weiter so?');
    assert.deepEqual([k1.name, k1.satz, k1.vorschau.auswahl[0].kopf, k1.vorschau.auswahl[0].mehrere, k1.vorschau.auswahl[0].optionen.map((o) => o.label), k1.immer], ['AskUserQuestion', 'fragt dich: Weiter so?', 'Probe', false, ['Ja', 'Nein'], undefined]);
    await s.post(`/api/app/agent/${id}/antwort`, { frage: k1.frage, erlauben: true, antworten: { 'Weiter so?': 'Ja' } });
    assert.ok(await bis(() => mcp().length === 3, 10000), 'Antwort beim Agenten');
    assert.deepEqual([inhalt(mcp()[2]), mcp()[2].ergebnis.isError], [{ ok: true, antwort: 'Ja' }, false]);
    assert.ok(s.verlauf(id).some((e) => e.typ === 'entschieden' && e.antwort === 'Probe: Ja'), 'Antwort im Verlauf');
    // eigene Antwort statt einer der Antworten
    await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: 'Welche Farbe?', antworten: ['Rot', 'Blau'] })}`);
    await s.post(`/api/app/agent/${id}/antwort`, { frage: (await karte('Welche Farbe?')).frage, erlauben: true, antworten: {}, text: 'Grün' });
    assert.ok(await bis(() => mcp().length === 4, 10000)); assert.deepEqual(inhalt(mcp()[3]), { ok: true, antwort: 'Grün', eigene: true });
    // Ablehnen
    await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: 'Jetzt aufräumen?', antworten: ['Ja', 'Später'] })}`);
    await s.post(`/api/app/agent/${id}/antwort`, { frage: (await karte('Jetzt aufräumen?')).frage, erlauben: false });
    assert.ok(await bis(() => mcp().length === 5, 10000)); assert.equal(mcp()[4].ergebnis.isError, true); assert.equal(inhalt(mcp()[4]).abgelehnt, true);
    await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: 'Heute noch bauen?', antworten: ['Ja', 'Nein'] })}`);
    await karte('Heute noch bauen?');
    await sag('Lieber erst morgen');
    assert.ok(await bis(() => mcp().length === 6, 10000));
    assert.equal(inhalt(mcp()[5]).zurueckgestellt, true); assert.match(inhalt(mcp()[5]).hinweis, /Lieber erst morgen/);
    // falsch gestellt: ohne Karte zurück
    await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: 'Nur eine?', antworten: ['Ja'] })}`);
    assert.ok(await bis(() => mcp().length === 7, 10000)); assert.match(inhalt(mcp()[6]).fehler, /2 bis 6/);
    assert.equal(ereignisse.filter((e) => e.typ === 'frage' && e.vorschau?.auswahl?.[0]?.frage === 'Nur eine?').length, 0, 'keine Karte');
  } finally { try { await leser.cancel(); } catch { /* zu */ } }
});

test('Geteilter Zustand: zustand_setzen nur mit Karte (Erlauben, Ablehnen, Immer), in „Nur lesen“ nie, „Alles erlauben“ ohne Karte; Rechtewechsel lässt Rückfragen offen', { timeout: 90000 }, async () => {
  const d = join(t, 'zustand'); mkdirSync(d);
  const s = await probeServer(d), mcp = () => s.claude().filter((z) => z.mcp), ziel = BEREICHE.find((b) => b !== 'lager') ?? BEREICHE[0];
  const { id } = await s.post('/api/app/agent/neu', { modell: 'haiku', modus: 'fragen' }), sag = (text) => s.post(`/api/app/agent/${id}/senden`, { text });
  const ereignisse = [], strom = await fetch(`${s.basis}/api/app/agent/${id}/live`), leser = strom.body.getReader(), dek = new TextDecoder();
  (async () => { let rest = ''; for (;;) { const { value, done } = await leser.read(); if (done) return; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 2); if (!z.startsWith('data: ')) continue; const e = JSON.parse(z.slice(6)); ereignisse.push(e);
    if (e.typ === 'aktion') s.post(`/api/app/agent/${id}/aktion-ergebnis`, { nr: e.nr, ergebnis: e.name === 'zustand_setzen' ? { ok: true, zustand: { bereich: e.args.bereich } } : { ok: true, zustand: { bereich: 'lager' } } }); } } })().catch(() => {});
  const aktionen = () => ereignisse.filter((e) => e.typ === 'aktion').map((e) => e.name);
  const karte = async (n) => { assert.ok(await bis(() => ereignisse.filter((e) => e.typ === 'frage' && e.name === 'mcp__app__zustand_setzen').length === n, 10000), `Karte ${n}`); return ereignisse.filter((e) => e.typ === 'frage' && e.name === 'mcp__app__zustand_setzen').at(-1); };
  const setzen = () => sag(`WERKZEUG mcp__app__zustand_setzen ${JSON.stringify({ bereich: ziel })}`);
  try {
    // lesen: ohne Karte
    await sag('WERKZEUG mcp__app__zustand_lesen {}');
    assert.ok(await bis(() => mcp().length === 1, 15000)); assert.deepEqual(JSON.parse(mcp()[0].ergebnis.content[0].text), { ok: true, zustand: { bereich: 'lager' } });
    // setzen in „Fragen“: erst die Karte, die App ändert sich erst nach Erlauben
    await setzen(); const k1 = await karte(1);
    assert.match(k1.satz, /^ändert die Ansicht: öffnet /); assert.ok(!aktionen().includes('zustand_setzen'), 'vor dem Erlauben nichts geändert');
    await s.post(`/api/app/agent/${id}/antwort`, { frage: k1.frage, erlauben: true });
    assert.ok(await bis(() => mcp().length === 2, 10000)); assert.deepEqual(JSON.parse(mcp()[1].ergebnis.content[0].text), { ok: true, zustand: { bereich: ziel } });
    // Ablehnen: die App bekommt nichts
    await setzen(); const k2 = await karte(2); const vorher = aktionen().length;
    await s.post(`/api/app/agent/${id}/antwort`, { frage: k2.frage, erlauben: false });
    assert.ok(await bis(() => mcp().length === 3, 10000)); assert.equal(JSON.parse(mcp()[2].ergebnis.content[0].text).abgelehnt, true); assert.equal(aktionen().length, vorher);
    // Immer: danach ohne Karte
    await setzen(); const k3 = await karte(3);
    await s.post(`/api/app/agent/${id}/antwort`, { frage: k3.frage, erlauben: true, immer: true });
    assert.ok(await bis(() => mcp().length === 4, 10000));
    await setzen(); assert.ok(await bis(() => mcp().length === 5, 10000)); assert.equal(ereignisse.filter((e) => e.typ === 'frage' && e.name === 'mcp__app__zustand_setzen').length, 3, 'mit „Immer“ keine neue Karte');
    await s.post(`/api/app/agent/${id}/immer`, { alle: true });
    // „Nur lesen“: nie, ohne Karte; „Alles erlauben“: ohne Karte
    await s.post(`/api/app/agent/${id}/modus`, { modus: 'lesen' }); await setzen();
    assert.ok(await bis(() => mcp().length === 6, 10000)); assert.match(JSON.parse(mcp()[5].ergebnis.content[0].text).fehler, /Nur lesen/);
    await s.post(`/api/app/agent/${id}/modus`, { modus: 'alles' }); await setzen();
    assert.ok(await bis(() => mcp().length === 7, 10000)); assert.equal(JSON.parse(mcp()[6].ergebnis.content[0].text).ok, true);
    assert.equal(ereignisse.filter((e) => e.typ === 'frage' && e.name === 'mcp__app__zustand_setzen').length, 3, 'in „Nur lesen“ und „Alles erlauben“ keine Karte');
    await s.post(`/api/app/agent/${id}/modus`, { modus: 'fragen' });
    await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: 'Weiter?', antworten: ['Ja', 'Nein'] })}`);
    assert.ok(await bis(() => ereignisse.some((e) => e.typ === 'frage' && e.name === 'AskUserQuestion'), 10000));
    const f = ereignisse.find((e) => e.typ === 'frage' && e.name === 'AskUserQuestion');
    await s.post(`/api/app/agent/${id}/modus`, { modus: 'alles' }); await warte(300);
    assert.ok(!ereignisse.some((e) => e.typ === 'entschieden' && e.frage === f.frage), 'Rückfrage bleibt offen');
    await s.post(`/api/app/agent/${id}/antwort`, { frage: f.frage, erlauben: true, antworten: { 'Weiter?': 'Ja' } });
    assert.ok(await bis(() => mcp().length === 8, 10000)); assert.deepEqual(JSON.parse(mcp()[7].ergebnis.content[0].text), { ok: true, antwort: 'Ja' });
  } finally { try { await leser.cancel(); } catch { /* zu */ } }
});

test('Claude Code ohne mcp_set_servers: ab dem nächsten Start kommt der Server „app“ mit --mcp-config', { timeout: 60000 }, async () => {
  const d = join(t, 'rueckfall'); mkdirSync(d);
  const s = await probeServer(d, { ERSATZ_OHNE_SET_SERVERS: '1' }), mcp = () => s.claude().filter((z) => z.mcp);
  const gespraech = async (text) => { const { id } = await s.post('/api/app/agent/neu', { modell: 'haiku', modus: 'fragen' }); await s.post(`/api/app/agent/${id}/senden`, { text }); return id; };
  const a = await gespraech('Hallo DAUER 0');
  assert.ok(await bis(() => s.verlauf(a).some((e) => e.typ === 'fertig')), 'erste Antwort trotz abgelehntem Befehl');
  const b = await gespraech('WERKZEUG mcp__app__ansicht_lesen {}');
  assert.ok(await bis(() => mcp().length === 1, 15000), 'Werkzeug im zweiten Prozess erreichbar');
  const starts = s.claude().filter((z) => z.args);
  assert.equal(starts.length, 2);
  assert.ok(!starts[0].args.includes('--mcp-config') && starts[1].args.includes('--mcp-config'), 'erst mcp_set_servers, nach der Ablehnung --mcp-config');
  const conf = JSON.parse(starts[1].args[starts[1].args.indexOf('--mcp-config') + 1]).mcpServers.app;
  assert.deepEqual([conf.alwaysLoad, conf.timeout, conf.env.ENGINE_GESPRAECH], [true, 43200000, b]);
  assert.equal(s.claude().filter((z) => z.mcpSetzen).length, 1, 'der zweite Prozess versucht es nicht noch einmal');
  assert.match(inhalt(mcp()[0]).fehler, /nicht offen/);
});

test('Codex: Server „app“ mit Zeitlimit beim Start, Rückfrage vor MCP-Werkzeugen nur für „app“ erlaubt, „Nur lesen“ blockt MCP nicht, Vorwärmen', { timeout: 60000 }, async () => {
  const c = join(t, 'codex'); mkdirSync(c);
  const s = await probeServer(c), zeilen = s.codex;
  const fragen = () => zeilen().filter((z) => z.elicitation !== undefined).map((z) => [z.server, z.elicitation]);
  const fertig = (id) => s.verlauf(id).filter((e) => e.typ === 'fertig').length;
  const { id } = await s.post('/api/app/agent/neu', { modell: 'gpt-6.1-terra', denken: 'low', modus: 'lesen' });
  await s.post(`/api/app/agent/${id}/senden`, { text: 'MCP-FRAGE app' });
  assert.ok(await bis(() => fertig(id) === 1, 10000), 'erster Zug fertig');
  assert.deepEqual(fragen(), [['app', 'accept']], 'App-Werkzeuge: Codex darf, auch in „Nur lesen“');
  await s.post(`/api/app/agent/${id}/senden`, { text: 'MCP-FRAGE fremd' });
  assert.ok(await bis(() => fertig(id) === 2, 10000), 'zweiter Zug fertig');
  assert.deepEqual(fragen().at(-1), ['fremd', 'fehler'], 'fremde MCP-Server: wie bisher nicht unterstützt');
  // „Nur lesen“ mit on-request: Mit never blockt Codex jeden MCP-Aufruf
  assert.equal(zeilen().find((z) => z.an === 'thread/start').params.approvalPolicy, 'on-request');
  assert.deepEqual([...new Set(zeilen().filter((z) => z.an === 'turn/start').map((z) => z.params.approvalPolicy))], ['on-request']);
  // Startschalter: Server „app“ mit Umgebung und eigenem Zeitlimit
  const st = zeilen().find((z) => z.start?.some((a) => String(a).startsWith('mcp_servers.app.command=')))?.start ?? [];
  assert.ok(st.includes('app-server') && st.includes('mcp_servers.app.tool_timeout_sec=43200'), st.join(' '));
  assert.ok(st.some((a) => a === `mcp_servers.app.args=[${JSON.stringify(join(wurzel, 'werkzeuge', 'app-mcp.mjs'))}]`), 'MCP-Server der Engine');
  const umgebung = st.find((a) => String(a).startsWith('mcp_servers.app.env=')) ?? '';
  assert.match(umgebung, new RegExp(`ENGINE_GESPRAECH = "${id}"`)); assert.match(umgebung, /ENGINE_AKTION_SCHLUESSEL = "[0-9a-f-]{36}"/); assert.equal(umgebung.includes(`ENGINE_DIENST_ADRESSE = ${JSON.stringify(dienstAdresse(c))}`), true, `ENGINE_DIENST_ADRESSE = ${dienstAdresse(c)} erwartet, gefunden: ${umgebung}`);

  // Vorwärmen: Prozess und Thread stehen, bevor die Nachricht kommt; die Nachricht nimmt denselben Prozess und denselben Thread
  const { id: id2 } = await s.post('/api/app/agent/neu', { modell: 'gpt-6.1-terra', denken: 'low', modus: 'fragen' });
  const startsVor = zeilen().filter((z) => z.start).length, threadsVor = zeilen().filter((z) => z.an === 'thread/start').length, zuegeVor = zeilen().filter((z) => z.an === 'turn/start').length;
  assert.deepEqual(await s.post(`/api/app/agent/${id2}/vorwaermen`), { ok: true, laeuft: true, vorgewaermt: true });
  assert.ok(await bis(() => zeilen().filter((z) => z.an === 'thread/start').length === threadsVor + 1, 10000), 'Thread angelegt, ohne Nachricht');
  await warte(200);
  assert.equal(zeilen().filter((z) => z.an === 'turn/start').length, zuegeVor, 'Vorwärmen schickt nichts an das Modell');
  await s.post(`/api/app/agent/${id2}/senden`, { text: 'Hallo' });
  assert.ok(await bis(() => fertig(id2) === 1, 10000), 'Antwort nach dem Vorwärmen');
  assert.equal(zeilen().filter((z) => z.start).length, startsVor + 1, 'ein Prozess für Vorwärmen und Nachricht');
  assert.equal(zeilen().filter((z) => z.an === 'thread/start').length, threadsVor + 1, 'derselbe Thread');
  assert.equal(zeilen().filter((z) => z.an === 'turn/start').length, zuegeVor + 1);
});

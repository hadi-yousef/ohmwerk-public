// Agent-Chat: leere Gespräche hinterlassen keine Datei. Früher legten „Neuer Chat“ und das
// Öffnen ohne gemerktes Gespräch sofort ausgabe/agent/<id>.json an, auch wenn nie eine Nachricht kam. Jetzt entsteht die Datei mit der ersten
// Ein gemerktes Gespräch, das es nicht mehr gibt, wird zu einem neuen leeren; nach einem Neustart des Servers geht es mit einem neuen leeren
// Gespräch mit denselben Rechten weiter, die erste Nachricht geht nicht verloren. Ersatz-Claude statt echter KI, alles in Probe-Ordnern.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { chromeBeenden, ordnerWeg, serverBeenden } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
import { fenster, mitHuelle, fensterSkript } from './fenster-kopf.mjs';
import { cdpWert } from './cdp-wert.mjs';   // Antwort von Runtime.evaluate mit Ursache (F-170)

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-leer-')), ORDNER = join(tmp, 'agent'), KORB = join(tmp, 'korb');
const umgebung = (port, t) => { const e = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(t, 'claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'),
  CODEX_ERSATZ_LOG: join(t, 'codex.jsonl'), AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(t, 'agent'), ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'korb'),
  ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'),
  ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'), ENGINE_AGENTEN_HAKEN: join(t, 'abgehakt.json'), AUFNAHMEN_ORDNER: join(t, 'aufnahmen'),
  ENGINE_NICHT_OEFFNEN: '1' }; delete e.ENGINE_CLAUDE_KONTO; return e; };
// Gespräche aus der Zeit vor dem Fix: leer, nur Einstellungen gewechselt (wie e17d6ca2… im Fund), eins mit Nachricht
const ALT = { leer: 'a0000000-0000-4000-8000-000000000001', einstellungen: 'a0000000-0000-4000-8000-000000000002', echt: 'a0000000-0000-4000-8000-000000000003' };
mkdirSync(ORDNER, { recursive: true });
const altDatei = (id, verlauf) => writeFileSync(join(ORDNER, `${id}.json`), JSON.stringify({ id, titel: 'Neues Gespräch', zeit: Date.now(), modus: 'fragen', modell: 'opus', denken: 'xhigh', sitzung: null, immer: [], verlauf }));
altDatei(ALT.leer, []);
altDatei(ALT.einstellungen, [{ typ: 'modus', modus: 'selbst', zeit: 1 }, { typ: 'status', status: 'frei', zeit: 2 }]);
altDatei(ALT.echt, [{ typ: 'ich', text: 'Hallo', zeit: 1 }]);
const port = await freierPort(), basis = `http://localhost:${port}`;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: umgebung(port, tmp) });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (b, p, o = {}) => { const r = await fetch(b + p, { method: 'POST', headers: { ...fenster(b), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
const chromes = [];
async function bereit(b) { for (let i = 0; i < 80; i++) { try { await fetch(`${b}/api/engine`); return; } catch { await warte(100); } } throw new Error('Server startet nicht'); }
const liste = async (b) => (await (await fetch(`${b}/api/app/agent`)).json()).gespraeche.map((g) => g.id);
const gespraechsDateien = (o) => (existsSync(o) ? readdirSync(o).filter((f) => /^[0-9a-f-]{36}\.json$/.test(f)) : []);
const datei = (o, id) => JSON.parse(readFileSync(join(o, `${id}.json`), 'utf8'));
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

test('Neues Gespräch ohne Nachricht: keine Datei, nicht in der Liste; die erste Nachricht schreibt die Datei mit den Einstellungen von vorher', async () => {
  await bereit(basis);
  const { id } = await post(basis, '/api/app/agent/neu', { modell: 'haiku' }), s = await mitlesen(id);
  assert.deepEqual([s.ereignisse[0].typ, s.ereignisse[0].verlauf], ['anfang', []], 'der Chat verbindet sich wie bisher');
  assert.ok(!existsSync(join(ORDNER, `${id}.json`)), 'neues Gespräch: keine Datei');
  assert.ok(!(await liste(basis)).includes(id), 'neues Gespräch: nicht in der Liste');
  // Nur Einstellungen gewechselt (wie e17d6ca2… im Fund): weiter leer
  await post(basis, `/api/app/agent/${id}/modus`, { modus: 'lesen' }); await post(basis, `/api/app/agent/${id}/denken`, { denken: 'low' }); await post(basis, `/api/app/agent/${id}/plan`, { plan: true });
  assert.ok(!existsSync(join(ORDNER, `${id}.json`)), 'nur Einstellungen: keine Datei');
  assert.ok(!(await liste(basis)).includes(id), 'nur Einstellungen: nicht in der Liste');
  await post(basis, `/api/app/agent/${id}/senden`, { text: 'Erste Nachricht' });   // Nur lesen: der Ersatz-Claude bekommt den Write ohne Karte abgelehnt
  assert.ok(await bis(() => s.typ('fertig').length === 1), 'keine Antwort');
  const g = datei(ORDNER, id);
  assert.deepEqual([g.modus, g.denken, g.plan, g.konto], ['lesen', 'low', true, '~/.claude'], 'Einstellungen von vor der ersten Nachricht gehen mit');
  assert.deepEqual(g.verlauf.filter((e) => e.typ === 'ich').map((e) => e.text), ['Erste Nachricht']);
  assert.equal(g.verlauf.filter((e) => e.typ === 'wechsel').at(-1)?.name, 'Nur lesen · Planen', 'die Marke aus der Zeit davor steht im Verlauf');
  assert.ok((await liste(basis)).includes(id), 'mit Nachricht in der Liste');
  s.zu();
});

test('Leeres Gespräch entfernen: nichts in den Papierkorb, nichts bleibt liegen, danach unbekannt', async () => {
  const vorher = gespraechsDateien(ORDNER).length, { id } = await post(basis, '/api/app/agent/neu', {});
  const r = await post(basis, `/api/app/agent/${id}/entfernen`);
  assert.deepEqual([r.code, r.ok, r.papierkorb], [200, true, undefined]);
  assert.equal(gespraechsDateien(ORDNER).length, vorher); assert.ok(!existsSync(KORB) || !readdirSync(KORB, { recursive: true }).some((f) => String(f).includes(id)), 'nichts im Papierkorb');
  assert.equal((await fetch(`${basis}/api/app/agent/${id}/live`)).status, 404, 'das Gespräch ist vergessen');
});

test('Alte Dateien ohne Nachricht des Nutzers (leer oder nur Einstellungen) stehen nicht in der Liste', async () => {
  const l = await liste(basis);
  assert.ok(l.includes(ALT.echt), 'mit Nachricht: in der Liste');
  assert.ok(!l.includes(ALT.leer) && !l.includes(ALT.einstellungen), 'leer oder nur Einstellungen: nicht in der Liste');
});

// ── Im Browser: gemerkte Gespräche (localStorage „agent-gespraech“) und Neustart des Servers ──
const programm = chrome();
test('Chrome: gemerktes Gespräch weg → neues leeres ohne Datei; nach einem Neustart des Servers geht es mit denselben Rechten weiter, die erste Nachricht kommt an', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 90000 }, async () => {
  const t = join(tmp, 'chrome-lauf'), O = join(t, 'agent'), p2 = await freierPort(), b = `http://localhost:${p2}`; mkdirSync(O, { recursive: true });
  let srv = null;
  const starten = async () => { srv = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env: umgebung(p2, t) }); await bereit(b); };
  const neuStarten = async () => { const alt = srv; alt.kill(); if (alt.exitCode === null) await new Promise((ok) => { alt.once('exit', ok); setTimeout(() => { alt.kill('SIGKILL'); ok(); }, 3000); }); await starten(); };
  await starten();
  const profil = join(t, 'chrome'); mkdirSync(profil);
  const ch = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  chromes.push(ch);
  let ws;
  try {
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet noch */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((x) => x.type === 'page'); } catch { await warte(100); } }
    assert.ok(ziel, 'Chrome meldet sich');
    ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(), fehler = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), `Seite: ${code.slice(0, 80)}`);   // F-170
    const bisJs = (bed, was, ms = 10000) => js(`(async()=>{ const a = Date.now(); while (Date.now() - a < ${ms}) { if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`).then((ok) => assert.ok(ok, was));
    const angehalten = []; ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Fetch.requestPaused') angehalten.push(m.params.requestId); });   // Schritt 4
    const gid = () => js(`localStorage.getItem('agent-gespraech')`);
    const rechte = (name) => `document.querySelector('.vl-ag-c-rechte')?.textContent.includes(${JSON.stringify(name)})`;
    const rechteWaehlen = async (id, name) => { await js(`document.querySelector('.vl-ag-c-rechte').click()`); await js(`document.querySelector('.vl-ag-menue [data-modus="${id}"]').click()`); await bisJs(rechte(name), `Rechte ${name}`); };
    await sende('Runtime.enable'); await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(b) });   // wie die Hülle (F-149)
    await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    // 1 · Gemerkt ist ein Gespräch, das es nicht mehr gibt (Datei im Papierkorb): der Chat bietet ein neues leeres an, ohne Datei
    const WEG = 'b0000000-0000-4000-8000-00000000dead';
    await sende('Page.navigate', { url: `${b}/app/?bereich=lager` }); await bisJs('window.engineBereit', 'Oberfläche bereit');
    await js(`localStorage.setItem('agent-gespraech', '${WEG}'); localStorage.setItem('agent-offen', '1')`);
    await sende('Page.reload'); await bisJs(`window.engineBereit && document.querySelector('.agk:not([hidden]) .agk-verlauf .agk-leer') && localStorage.getItem('agent-gespraech') !== '${WEG}'`, 'neues leeres Gespräch offen');
    const g1 = await gid();
    assert.match(g1, /^[0-9a-f-]{36}$/); assert.deepEqual(gespraechsDateien(O), [], 'neues leeres Gespräch: keine Datei');
    assert.ok(!(await liste(b)).includes(g1), 'nicht in der Liste');
    await rechteWaehlen('lesen', 'Nur lesen');
    assert.deepEqual(gespraechsDateien(O), [], 'nur Rechte gewechselt: keine Datei');
    // 2 · Neustart des Servers, gleich danach geschrieben: die Nachricht geht an ein neues Gespräch mit denselben Rechten
    await neuStarten();
    const T = 'Erste Nachricht nach dem Neustart';
    await js(`(() => { const t = document.querySelector('.agk textarea'); t.value = ${JSON.stringify(T)}; document.querySelector('.agk-senden').click(); })()`);
    let g2 = null;
    assert.ok(await bis(() => { g2 = gespraechsDateien(O)[0]?.slice(0, -5) ?? null; return !!g2 && datei(O, g2).verlauf.some((e) => e.typ === 'ich' && e.text === T); }, 8000),
      `Nachricht nach dem Neustart nicht angekommen; im Chat: ${await js(`[...document.querySelectorAll('.agk-fehler')].map((x) => x.textContent).join(' | ')`)}`);
    assert.notEqual(g2, g1); assert.equal(await gid(), g2); assert.equal(datei(O, g2).modus, 'lesen', 'dieselben Rechte');
    assert.equal(await js(`document.querySelectorAll('.agk-fehler').length`), 0, 'kein Fehler im Chat');
    await bisJs(`[...document.querySelectorAll('.agk-ich')].some((x) => x.textContent.includes(${JSON.stringify(T)}))`, 'die Nachricht steht im Chat');
    // 3 · Neuer Chat (+), Rechte gewählt, Neustart ohne zu schreiben: der Chat geht von selbst mit einem neuen leeren Gespräch weiter
    await js(`document.querySelector('.agk-neu').click()`); await bisJs(`localStorage.getItem('agent-gespraech') !== '${g2}' && document.querySelector('.agk-verlauf .agk-leer')`, 'neuer Chat offen');
    const g3 = await gid(); await rechteWaehlen('aendern', 'Änderungen erlauben');
    assert.deepEqual(gespraechsDateien(O), [`${g2}.json`], 'neuer Chat ohne Nachricht: keine Datei');
    await neuStarten();
    await bisJs(`localStorage.getItem('agent-gespraech') !== '${g3}' && document.querySelector('.agk-verlauf .agk-leer') && ${rechte('Änderungen erlauben')}`, 'nach dem Neustart: neues leeres Gespräch mit denselben Rechten', 15000);
    const g4 = await gid();
    assert.notEqual(g4, g3); assert.ok(!(await liste(b)).includes(g4)); assert.deepEqual(gespraechsDateien(O), [`${g2}.json`], 'weiter keine Datei für leere Gespräche');
    // 4 · Wettlauf nach dem Neustart (F-055, seltener roter Lauf von Schritt 2): Die erste Nachricht ist noch unterwegs, da ersetzt der Live-Strom das
    //     unbekannte Gespräch schon. Früher ersetzte die Antwort „Gespräch unbekannt“ dann auch das neue noch einmal, ohne Rechte, wenn dessen
    //     „anfang“ noch nicht da war. Nachgestellt: Chrome hält die Nachricht an (CDP Fetch), bis der Live-Strom ersetzt hat.
    await rechteWaehlen('lesen', 'Nur lesen');
    await neuStarten();
    await sende('Fetch.enable', { patterns: [{ urlPattern: '*/senden', requestStage: 'Request' }] });
    const T2 = 'Nachricht im Wettlauf';
    await js(`(() => { const t = document.querySelector('.agk textarea'); t.value = ${JSON.stringify(T2)}; document.querySelector('.agk-senden').click(); })()`);
    assert.ok(await bis(() => angehalten.length > 0, 8000), 'die Nachricht ist angehalten');
    await bisJs(`localStorage.getItem('agent-gespraech') !== '${g4}'`, 'der Live-Strom hat das Gespräch ersetzt', 15000);
    const g5 = await gid();
    await sende('Fetch.continueRequest', { requestId: angehalten[0] }); await sende('Fetch.disable');
    let g6 = null;
    assert.ok(await bis(() => { g6 = gespraechsDateien(O).map((f) => f.slice(0, -5)).find((x) => x !== g2 && datei(O, x).verlauf.some((e) => e.typ === 'ich' && e.text === T2)) ?? null; return !!g6; }, 8000), 'die Nachricht im Wettlauf kam an');
    assert.equal(g6, g5, 'im Gespräch, das der Live-Strom angelegt hat, kein drittes');
    assert.equal(datei(O, g6).modus, 'lesen', 'dieselben Rechte'); assert.equal(await gid(), g6);
    assert.deepEqual(fehler, [], 'keine Fehler im Browser');
  } finally {
    try { ws?.close(); } catch { /* zu */ }
    await chromeBeenden(ch); await serverBeenden(srv);   // erst wenn der Server weg ist, schreibt niemand mehr in den Probe-Ordner
  }
});

test.after(async () => { for (const c of chromes) await chromeBeenden(c); await serverBeenden(server); await ordnerWeg(tmp); });

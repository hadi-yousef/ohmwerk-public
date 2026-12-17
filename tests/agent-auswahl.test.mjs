//). In Chrome ohne Fenster an einem Probe-Server
// mit Ersatz-Claude: Optionen erscheinen untereinander mit Beschreibung, „Antworten“ erst nach einer Wahl, eine Option je Frage bzw. mehrere bei
// „mehrere möglich“, eigene Antwort mit Enter; beim Agenten kommt die Wahl als answers an, im Verlauf steht „du hast geantwortet: …“.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { chromeBeenden, ordnerWeg, serverBeenden } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
import { fenster, mitHuelle, fensterSkript } from './fenster-kopf.mjs';
import { cdpWert } from './cdp-wert.mjs';   // Antwort von Runtime.evaluate mit Ursache (F-170)

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..'), programm = chrome();
const t = mkdtempSync(join(tmpdir(), 'agent-auswahl-')), protokoll = join(t, 'claude.jsonl');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const antworten = () => { try { return readFileSync(protokoll, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)).filter((z) => z.antwort).map((z) => z.antwort); } catch { return []; } };
let server = null;
const chromes = [];
test.after(async () => { for (const c of chromes) await chromeBeenden(c); await serverBeenden(server); await ordnerWeg(t); });

const FRAGEN = [{ question: 'Was soll ich laden?', header: 'Download', multiSelect: false, options: [{ label: 'alle drei', description: 'drei Dateien' }, { label: 'nur die erste', description: 'eine Datei' }, { label: 'nichts laden', description: '' }] },
  { question: 'Welche Teile?', header: 'Teile', multiSelect: true, options: [{ label: 'Bilder', description: '' }, { label: 'Texte, Tabellen', description: 'mit Komma' }] }];

test('Chrome: Karte mit Auswahl wie Entwurf A, Wahl und eigene Antwort kommen beim Agenten an', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 90000 }, async () => {
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: protokoll, AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(t, 'agent'),
    ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'korb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(t, 'heim'),
    ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'),
    ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'), ENGINE_AGENTEN_HAKEN: join(t, 'haken.json'), AUFNAHMEN_ORDNER: join(t, 'aufnahmen'), ENGINE_NICHT_OEFFNEN: '1' };
  delete env.ENGINE_CLAUDE_KONTO;
  server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
  assert.ok(await bis(async () => { try { return (await fetch(`${basis}/api/engine`)).ok; } catch { return false; } }, 10000), 'Server läuft');
  const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
  const { id } = await post('/api/app/agent/neu', { modell: 'haiku', modus: 'alles' });
  // erst eine Nachricht: ein Gespräch ohne Nachricht steht nicht in der Liste, die Oberfläche nähme sonst ein neues
  await post(`/api/app/agent/${id}/senden`, { text: 'Hallo DAUER 0' });
  assert.ok(await bis(() => { try { return JSON.parse(readFileSync(join(t, 'agent', `${id}.json`), 'utf8')).verlauf.some((e) => e.typ === 'fertig'); } catch { return false; } }), 'erste Antwort da');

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
    const bisJs = (bed, was, ms = 10000) => js(`(async()=>{ const a = Date.now(); while (Date.now() - a < ${ms}) { if(${bed}) return true; await new Promise(r=>setTimeout(r,50)); } return false })()`).then((ok) => assert.ok(ok, was));
    const tippe = (label) => js(`[...document.querySelectorAll('.vl-ag-f-opt')].find((b) => b.dataset.label === ${JSON.stringify(label)}).click()`);
    const an = () => js(`[...document.querySelectorAll('.vl-ag-f-opt.on')].map((b) => b.dataset.label)`);
    const knopfAus = () => js(`document.querySelector('.vl-ag-f [data-antwort="ja"]').disabled`);
    await sende('Runtime.enable'); await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });   // wie die Hülle (F-149)
    await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=lager` }); await bisJs('window.engineBereit', 'Oberfläche bereit');
    await js(`localStorage.setItem('agent-gespraech', '${id}'); localStorage.setItem('agent-offen', '1')`);
    await sende('Page.reload'); await bisJs(`window.engineBereit && document.querySelector('.agk:not([hidden])')`, 'Chat offen');

    // 1 · Frage mit zwei Teilfragen: Karte wie Entwurf A
    await post(`/api/app/agent/${id}/senden`, { text: `WERKZEUG AskUserQuestion ${JSON.stringify({ questions: FRAGEN })}` });
    await bisJs(`document.querySelector('.vl-ag-f')`, 'Karte mit Auswahl da');
    assert.equal(await js(`localStorage.getItem('agent-gespraech')`), id, 'das gemerkte Gespräch ist offen');
    assert.deepEqual(await js(`[...document.querySelectorAll('.vl-ag-f-kopf')].map((x) => x.textContent)`), ['Download', 'Teile']);
    assert.deepEqual(await js(`[...document.querySelectorAll('.vl-ag-f-frage')].map((x) => x.textContent)`), ['Was soll ich laden?', 'Welche Teile? (mehrere möglich)']);
    assert.deepEqual(await js(`[...document.querySelectorAll('.vl-ag-f-opt')].map((b) => [b.dataset.label, b.querySelector('small')?.textContent ?? ''])`),
      [['alle drei', 'drei Dateien'], ['nur die erste', 'eine Datei'], ['nichts laden', ''], ['Bilder', ''], ['Texte, Tabellen', 'mit Komma']]);
    assert.equal(await knopfAus(), true, '„Antworten“ erst nach einer Wahl');
    assert.equal(await js(`document.querySelector('.vl-ag-f [data-antwort="immer"]')`), null, 'kein „Immer“');
    await tippe('nur die erste'); assert.equal(await knopfAus(), false);
    await tippe('alle drei'); assert.deepEqual(await an(), ['alle drei'], 'eine Option je Frage');
    await tippe('Bilder'); await tippe('Texte, Tabellen'); await tippe('Bilder'); await tippe('Bilder');
    assert.deepEqual(await an(), ['alle drei', 'Bilder', 'Texte, Tabellen'], 'mehrere möglich: an und aus');
    await js(`document.querySelector('.vl-ag-f [data-antwort="ja"]').click()`);
    assert.ok(await bis(() => antworten().length === 1), 'Antwort beim Agenten');
    assert.deepEqual(antworten()[0].updatedInput.answers, { 'Was soll ich laden?': 'alle drei', 'Welche Teile?': 'Bilder, "Texte, Tabellen"' });
    await bisJs(`!document.querySelector('.vl-ag-f') && [...document.querySelectorAll('.agk-schritt')].some((x) => x.textContent.includes('du hast geantwortet: Download: alle drei · Teile: Bilder, "Texte, Tabellen"'))`, 'Karte weg, Antwort im Verlauf');

    // 2 · nur eine eigene Antwort, mit Enter
    await post(`/api/app/agent/${id}/senden`, { text: `WERKZEUG AskUserQuestion ${JSON.stringify({ questions: FRAGEN.slice(0, 1) })}` });
    await bisJs(`document.querySelector('.vl-ag-f')`, 'zweite Karte da');
    await js(`(() => { const t = document.querySelector('.vl-ag-f-text'); t.value = 'Erst morgen, bitte'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    assert.equal(await knopfAus(), false, 'eigene Antwort reicht');
    await js(`document.querySelector('.vl-ag-f-text').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    assert.ok(await bis(() => antworten().length === 2), 'Enter schickt');
    assert.deepEqual([antworten()[1].updatedInput.answers, antworten()[1].updatedInput.response], [{}, 'Erst morgen, bitte']);
    assert.deepEqual(fehler, [], 'keine Fehler im Browser');
  } finally {
    try { ws?.close(); } catch { /* zu */ }
    await chromeBeenden(ch);
  }
});

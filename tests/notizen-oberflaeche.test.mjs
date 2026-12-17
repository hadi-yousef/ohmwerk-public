// Oberfläche in Chrome ohne Fenster und ohne Ton. Ein Server und ein Chrome für alle Prüfungen dieser Datei: Zwei weitere Testdateien mit eigenem
// Chrome machten die zeitkritischen Tests (Neustart, Ruhe-Grenze, nachgeschobene Nachricht) im Baukasten wackelig, wo die Tests der Vorlage viermal
// gleichzeitig laufen (13.11.2026: drei Läufe, jeder rot an anderer Stelle; ohne die zwei Dateien grün). Neue Prüfungen der
// Oberfläche deshalb hier als weiterer Test anhängen, nicht in einer eigenen Datei.
//  1. Lager › Notizen. Belegt die drei Fehler aus docs/BUGS.md vom 11.11.2026 als behoben: Suche filtert nichts (lud je Tastendruck
//     die Kurse neu) · „Neu“ legte einen Lager-Eintrag an statt einer Notiz · Knopf „Rechtes Feld“ zeigte „an“, obwohl das Feld zu war (der 1. Klick
//     tat nichts, der 2. öffnete ein leeres Feld). Dazu: die neue Notiz wird beim Tippen gespeichert.
// 2. Bildvorschau?tab=… gilt nur beim ersten Öffnen eines Bereichs, nicht bei jeder Rückkehr.
//     echten MCP-Server „app“ in der echten Seite, Vorwärmen des Motors erst nach einer echten Handlung (F-175). Der Weg ohne Browser: tests/app-werkzeuge.test.mjs.
//     Dazu die Wahlkarten (Baustein E-019) im Nachschlagewerk public/bausteine.html.
// und Inspektor, der scrollt, statt seine Kinder zu stauchen (F-016). Die App wird nachgestellt wie in
//     referenz/04-mac-huelle.md beschrieben: Die Seite erkennt sie an window.webkit.messageHandlers.engine (public/engine.js).
// 5. Bereiche nach engine.json: Eine Engine darf Lager und Assets abwählen. Dann entfallen
//     die Tests ihrer Oberfläche (mit Begründung übersprungen), die übrigen laufen mit dem ersten und zweiten Bereich der Engine (tests/engine-teile.mjs).
//  6. Wahlkarten mit Titel und Frage (F-107) und die untere Leiste mit langen Namen (F-104).
//  7. Auswertung und Lernen im Agent-Chat (Nachtrag Nr. 7, Entwurf A „Im Chat“): Zahlen wie der Weg, Tag antippen, Gespräch öffnen,
//     Übernehmen und Zurücknehmen, Punkt am Symbol. Mit erfundenen Gesprächsdateien und einer erkenntnisse.json im Agent-Ordner des Servers.
//  8. Werkzeuge live (Vorlage 0.6.0, Entwurf A „Leiste“): Ein Agent von außen (MCP-Server „engine“ mit Ausweis) legt etwas an, die
//     Leiste zeigt es sofort, der Bereich öffnet sich mit markierter Zeile; ein Auftrag an die App läuft in der offenen Seite; eine Karte mit echtem Klick.
// Erfundene Notizen in einem Temp-Ordner, eigener Server auf freiem Port, eigenes Chrome-Profil. Ohne Chrome (CHROME=<Programm> setzen) übersprungen.
import { test, before, after } from 'node:test';
import { N as ANREDE } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
const re = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');   // Text als Muster
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beispiele, erster, zweiter, mitLager, mitAssets } from './engine-teile.mjs';   // beispiele/ oder tests/beispiele/: die Kurse der Beispiele braucht der Test
import { freierPort } from './freier-port.mjs';
import { chromeBeenden, probenServerStarten } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
import { vorschlaegeListe } from '../werkzeuge/agent.mjs';   // Vorschläge der Engine wie der Dienst sie liefert
import { cdpWert } from './cdp-wert.mjs';   // Antwort von Runtime.evaluate mit Ursache (F-170)
import { SCHLUESSEL, fenster, fensterSkript } from './fenster-kopf.mjs';   // Ersatz-Hülle: Fenster-Schlüssel (F-149)

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'notizen-ui-'));
const ORD = join(tmp, 'lernen', 'notizbuecher'), programm = chrome(), ohneChrome = !programm && 'Chrome nicht gefunden (CHROME=<Programm>)';
const ohneLager = ohneChrome || (!mitLager && 'Bereich Lager nicht in engine.json (F-090)'), ohneLagerAssets = ohneChrome || (!(mitLager && mitAssets) && 'Bereich Lager oder Assets nicht in engine.json (F-090)');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let beenden, ch, ws, basis, sende, js, bis; const fehler = [];

before(async () => {
  if (!programm) return;
  process.env.ENGINE_NOTIZBUECHER_ORDNER = ORD;
  const N = await import('../werkzeuge/notizbuecher.mjs');
  N.buchNeu('Prüfbuch');
  for (const t of ['## Alpha Messung\nWiderstand 4,7 kΩ gemessen', '## Beta Löten\nLötkolben auf 350 °C', '## Gamma\nnur Text']) N.notizSchreiben('pruefbuch', null, t, { basis: null });
  // Inhalte mit Skripten (werkzeuge/inhalt.mjs): eine Lektion, die ihre Daten holt, fertig meldet und versucht, die Engine zu steuern
  const INH = join(tmp, 'inhalt'); mkdirSync(INH);
  writeFileSync(join(INH, 'daten.json'), '{"titel":"Lektion 1"}');
  writeFileSync(join(INH, 'lektion.html'), `<!doctype html><body><script>
    fetch('daten.json').then((r) => r.json()).then((d) => { document.body.dataset.titel = d.titel; document.body.dataset.fertig = '1'; });
    fetch(location.search.slice(1) + '/api/app/agent/neu', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"modus":"alles"}' }).then(() => { document.body.dataset.engine = 'erreicht'; }, () => { document.body.dataset.engine = 'gesperrt'; });
  </script></body>`);
  const port = await freierPort(); basis = `http://localhost:${port}`;
  beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_NOTIZBUECHER_ORDNER: ORD, ENGINE_INHALT_ORDNER: join(tmp, 'inhalt'), ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'),
    ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbauten'), ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'),
    ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_NICHT_OEFFNEN: '1', ENGINE_BEISPIELE_ORDNER: beispiele,
    CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs'), ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'), AGENT_MODEL: '',
    ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_CLAUDE_KONTO: '', ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise') } });
  const profil = join(tmp, 'chrome'); mkdirSync(profil);
  ch = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  let bereit = false; for (let i = 0; i < 80 && !bereit; i++) { try { bereit = (await (await fetch(`${basis}/api/app/notizbuecher`)).json()).buecher.some((b) => b.id === 'pruefbuch'); } catch { await warte(100); } }
  assert.ok(bereit, 'eigener Server antwortet');
  let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet noch */ } }
  let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
  assert.ok(ziel, 'Chrome meldet sich');
  ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
  let nr = 0; const offen = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
  sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), `Seite: ${code.slice(0, 80)}`);   // Protokollfehler und Ausnahme getrennt (F-170)
  bis = (bed, was) => js(`(async()=>{ for(let i=0;i<100;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`).then((ok) => assert.ok(ok, was));
  await sende('Runtime.enable'); await sende('Page.enable'); huelleSkript = (await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) })).result.identifier;   // wie die Hülle (F-149)
});

let huelleSkript = null;   // Kennung des Skripts, mit dem die Ersatz-Hülle den Fenster-Schlüssel setzt
// Was der Ersatz-Claude ins Protokoll schreibt (je Motor eine Zeile mit args, sobald die Engine ihm den Server „app“ anmeldet)
const claudeZeilen = () => { try { return readFileSync(join(tmp, 'claude.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
// Echter Mausklick: über das Chrome-Protokoll wie eine Maus, nicht click() aus dem Skript. Nur so gilt er für die Seite als Handlung
// des Nutzers (isTrusted, navigator.userActivation).
async function echterKlick(sel) {
  const p = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await sende('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
// Meldungen „vorwaermen“ der Seite mitlesen (Netz-Ereignisse des Chrome-Protokolls)
async function vorwaermenMitlesen() {
  const urls = [], hoeren = (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent' && /\/vorwaermen$/.test(m.params.request.url)) urls.push(m.params.request.url); };
  ws.addEventListener('message', hoeren); await sende('Network.enable');
  return { urls: () => [...urls], zu: async () => { ws.removeEventListener('message', hoeren); await sende('Network.disable'); } };
}
after(async () => {
  try {
    if (ws?.readyState === WebSocket.OPEN && ch.exitCode === null && !ch.signalCode) {
      const ende = once(ch, 'exit', { signal: AbortSignal.timeout(5000) }).catch((e) => {
        if (e.name !== 'AbortError') throw e;
      });
      ws.send(JSON.stringify({ id: 0, method: 'Browser.close' }));
      await ende;
    }
  } finally {
    ws?.close();
    await chromeBeenden(ch);
    await beenden?.();
    // Nach dem Prozessende kann Windows eine Profildatei noch kurz nicht freigeben.
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('Bildvorschau ?tab=: Lager und Assets nehmen die Auswahl aus der Adresse nur einmal, nach einem Bereichswechsel bleibt die eigene Wahl', { skip: ohneLagerAssets, timeout: 60000 }, async () => {
  // Vorher lasen Lager und Assets?tab= einmal beim Laden des Moduls, werteten es aber bei jedem aktivieren() wieder aus
  const bereich = async (id, bed) => { await js(`document.querySelector('#pages .pg[data-b="${id}"]').click()`); await bis(bed, `Bereich ${id} offen`); await warte(300); };
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // Lager (in Ohmwerk „Aufbauten“, ohne Notizbücher): Vorschau öffnet „Fertig“; danach „In Arbeit“ gewählt, zu Assets und zurück: „In Arbeit“ bleibt
  await sende('Page.navigate', { url: `${basis}/app/?bereich=lager&tab=fertig` });
  await bis(`window.engineBereit && document.querySelector('#links .li.on')?.dataset.g === 'fertig'`, 'Vorschau öffnet „Fertig“');
  assert.equal(await js('new URL(location.href).searchParams.has("tab")'), false, '?tab= ist aus der Adresse genommen');
  await js(`document.querySelector('#links .li[data-g="arbeit"]').click()`);
  await bis(`document.querySelector('#links .li.on')?.dataset.g === 'arbeit'`, 'Lager › In Arbeit gewählt');
  await bereich('assets', `document.querySelector('#links .li[data-s]')`);
  await bereich('lager', `document.querySelector('#links .li.on')?.dataset.g`);
  assert.equal(await js(`document.querySelector('#links .li.on')?.dataset.g`), 'arbeit', 'nach der Rückkehr bleibt „In Arbeit“, kein Sprung zurück zur Vorschau');

  // Assets: Vorschau öffnet die Einstellungen; danach „Alle“ gewählt, zum Lager und zurück: „Alle“ bleibt
  await sende('Page.navigate', { url: `${basis}/app/?bereich=assets&tab=einstellungen` });
  await bis(`window.engineBereit && document.querySelector('#links .li.on')?.dataset.s === 'einstellungen'`, 'Vorschau öffnet die Einstellungen der Assets');
  await js(`document.querySelector('#links .li[data-s="alle"]').click()`);
  await bis(`document.querySelector('#links .li.on')?.dataset.s === 'alle'`, 'Assets › Alle gewählt');
  await bereich('lager', `document.querySelector('#links .li[data-g]')`);
  await bereich('assets', `document.querySelector('#links .li.on')?.dataset.s`);
  assert.equal(await js(`document.querySelector('#links .li.on')?.dataset.s`), 'alle', 'nach der Rückkehr bleibt „Alle“, kein Sprung in die Einstellungen der Vorschau');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

// Beleg:
test('Agent-Chat in Chrome: Vorwärmen erst nach einem echten Klick ins Feld (F-175), Rückfrage mit einem Klick im gewählten Entwurf B, App-Werkzeuge und geteilter Zustand in der echten Seite (E-021)', { skip: ohneChrome, timeout: 90000 }, async () => {
  const zeilen = () => claudeZeilen();
  const mcp = () => zeilen().filter((z) => z.mcp), antworten = () => zeilen().filter((z) => z.antwort).map((z) => z.antwort), inhalt = (e) => JSON.parse(e.ergebnis.content[0].text);
  const post = async (p, o = {}) => (await fetch(basis + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) })).json();
  const warteBis = async (bed, was, ms = 10000) => { const a = Date.now(); while (Date.now() - a < ms) { if (bed()) return; await warte(50); } assert.fail(was); };
  const tippe = (label) => js(`[...document.querySelectorAll('.vl-ag-f-opt')].find((b) => b.dataset.label === ${JSON.stringify(label)}).click()`);
  const imVerlauf = (text) => `[...document.querySelectorAll('.agk-schritt')].some((x) => x.textContent.includes(${JSON.stringify(text)}))`;
  // Fenster im Vordergrund nachstellen: Chrome ohne Fenster hat sonst keinen Fokus (document.hasFocus() falsch) und meldet kein focus-Ereignis.
  // In der App kommt es, sobald ihr Fenster vorne ist.
  await sende('Emulation.setFocusEmulationEnabled', { enabled: true });
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const vw = await vorwaermenMitlesen();
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`localStorage.removeItem('agent-gespraech'); localStorage.setItem('agent-offen', '1')`);
  await sende('Page.reload'); await bis(`window.engineBereit && document.querySelector('.agk:not([hidden])') && localStorage.getItem('agent-gespraech')`, 'Chat offen mit neuem Gespräch');
  const id = await js(`localStorage.getItem('agent-gespraech')`), sag = (text) => post(`/api/app/agent/${id}/senden`, { text });

  // 1 · Vorwärmen nur nach einer echten Handlung: Die Seite öffnet den Chat von selbst (er war beim letzten Mal offen) und wählt
  //     das Feld an. Bis 0.3.0 meldete sie das als Vorwärmen, und Claude startete, ohne dass jemand etwas tat. Jetzt erst nach einem echten Klick ins Feld
  //     (Maus über das Chrome-Protokoll, kein click() aus dem Skript): Der Motor startet ohne Nachricht (der Ersatz-Claude meldet sich, sobald die Engine
  //     ihm den Server „app“ anmeldet). Die Seite schickt „vorwaermen“ gleich beim Anwählen; eine Sekunde Warten reicht für den Nachweis.
  assert.equal(await js(`document.activeElement === document.querySelector('.agk textarea')`), true, 'die Seite hat das Feld angewählt');
  await warte(1000);
  assert.deepEqual(vw.urls(), [], 'ohne Zutun meldet die Seite kein Vorwärmen (F-175)');
  assert.equal(zeilen().filter((z) => z.args).length, 0, 'ohne Zutun startet kein Motor (F-175)');
  await echterKlick('.agk textarea');
  await warteBis(() => vw.urls().length === 1 && zeilen().some((z) => z.args), 'Motor nach dem echten Klick ins Feld gestartet');
  await vw.zu();
  assert.equal(zeilen().filter((z) => z.nachricht).length, 0, 'ohne Nachricht');

  const EINE = { question: 'Was soll ich laden?', header: 'Download', multiSelect: false, options: [{ label: 'alle drei', description: 'drei Dateien' }, { label: 'nur die erste', description: 'eine Datei' }] };
  await sag(`WERKZEUG AskUserQuestion ${JSON.stringify({ questions: [EINE] })}`);
  await bis(`document.querySelector('.vl-ag-f[data-ein-klick]')`, 'Karte für einen Klick');
  const aussehen = () => js(`(() => { const k = document.querySelector('.vl-ag-f[data-ein-klick]'), sichtbar = (x) => !!x && getComputedStyle(x).display !== 'none';
    return { kreise: [...k.querySelectorAll('.vl-ag-f-opt i')].filter(sichtbar).length, antworten: sichtbar(k.querySelector('[data-antwort="ja"]')), ablehnen: sichtbar(k.querySelector('[data-antwort="nein"]')) }; })()`);
  const feld = (text) => js(`(() => { const f = document.querySelector('.vl-ag-f .vl-ag-f-text'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.deepEqual(await aussehen(), { kreise: 0, antworten: false, ablehnen: true }, 'Entwurf B: ohne Kreise, ohne graues „Antworten“');
  await feld('beides'); assert.equal((await aussehen()).antworten, true, '„Antworten“ erscheint mit eigenem Text');
  await feld(''); assert.equal((await aussehen()).antworten, false, 'und geht mit leerem Feld wieder');
  const vorher = antworten().length;
  await tippe('nur die erste');
  await warteBis(() => antworten().length === vorher + 1, 'ein Klick genügt');
  assert.deepEqual(antworten().at(-1).updatedInput.answers, { 'Was soll ich laden?': 'nur die erste' });
  await bis(`!document.querySelector('.vl-ag-f') && ${imVerlauf('du hast geantwortet: Download: nur die erste')}`, 'Antwort im Verlauf');
  // Zwei Fragen: kein Klick-Ersatz, Kreise und „Antworten“ wie bisher
  await sag(`WERKZEUG AskUserQuestion ${JSON.stringify({ questions: [EINE, { ...EINE, question: 'Wohin?', header: 'Ort', options: [{ label: 'NAS', description: '' }, { label: 'Mac', description: '' }] }] })}`);
  await bis(`document.querySelector('.vl-ag-f[data-auswahl]')`, 'Karte mit zwei Fragen');
  assert.equal(await js(`(() => { const k = document.querySelector('.vl-ag-f[data-auswahl]'); return !k.dataset.einKlick && getComputedStyle(k.querySelector('.vl-ag-f-opt i')).display !== 'none' && getComputedStyle(k.querySelector('[data-antwort="ja"]')).display !== 'none'; })()`), true);
  await tippe('alle drei'); await warte(200);
  assert.equal(await js(`!!document.querySelector('.vl-ag-f[data-auswahl]')`), true, 'eine Wahl beantwortet bei zwei Fragen noch nicht');
  await js(`document.querySelector('.vl-ag-f [data-antwort="nein"]').click()`); await bis(`!document.querySelector('.vl-ag-f')`, 'abgelehnt');

  // 3 · frage_stellen über den echten MCP-Server: die Frage selbst ist die Karte, ein Klick, die Antwort kommt beim Agenten an
  await sag(`WERKZEUG mcp__app__frage_stellen ${JSON.stringify({ frage: `Zu ${zweiter.name} wechseln?`, antworten: ['Ja', 'Nein'], kopf: 'Wechsel' })}`);
  await bis(`document.querySelector('.vl-ag-f[data-ein-klick]')`, 'Karte von frage_stellen');
  assert.equal(await js(`document.querySelectorAll('.agk-frage').length`), 1, 'keine Karte zum Erlauben davor');
  assert.deepEqual(await js(`[...document.querySelectorAll('.vl-ag-f-opt')].map((b) => b.dataset.label)`), ['Ja', 'Nein']);
  assert.equal(await js(`document.querySelector('.vl-ag-f-kopf')?.textContent`), 'Wechsel');
  await tippe('Ja');
  await warteBis(() => mcp().length === 1, 'Antwort beim Agenten');
  assert.deepEqual([inhalt(mcp()[0]), mcp()[0].ergebnis.isError], [{ ok: true, antwort: 'Ja' }, false]);
  await bis(`!document.querySelector('.vl-ag-f') && ${imVerlauf('du hast geantwortet: Wechsel: Ja')}`, 'Antwort im Verlauf');

  // 4 · Bereich öffnen und sehen in der echten Seite; ein falscher Bereich öffnet nichts
  await sag(`WERKZEUG mcp__app__ansicht_oeffnen ${JSON.stringify({ bereich: zweiter.id })}`);
  await warteBis(() => mcp().length === 2, 'Bereich geöffnet', 15000);
  assert.equal(inhalt(mcp()[1]).ok, true); assert.match(inhalt(mcp()[1]).sieht, new RegExp(zweiter.name));
  assert.equal(await js('document.body.dataset.bereich'), zweiter.id);
  await bis(imVerlauf(`öffnet ${zweiter.name}`), `Schrittzeile „öffnet ${zweiter.name}“`);
  await sag('WERKZEUG mcp__app__ansicht_oeffnen {"bereich":"gibts-nicht"}');
  await warteBis(() => mcp().length === 3, 'falscher Bereich kommt zurück', 15000);
  assert.equal(mcp()[2].ergebnis.isError, true); assert.match(inhalt(mcp()[2]).fehler, /Bereich unbekannt/);
  assert.equal(await js('document.body.dataset.bereich'), zweiter.id);
  await sag('WERKZEUG mcp__app__ansicht_lesen {}');
  await warteBis(() => mcp().length === 4, 'Sicht gelesen', 15000);
  assert.deepEqual([inhalt(mcp()[3]).ok, inhalt(mcp()[3]).sieht.startsWith(`Bereich ${zweiter.name}`)], [true, true]);

  // 5 · Geteilter Zustand in der echten Seite: lesen ohne Karte; setzen erst nach „Erlauben“ auf der Karte, dann schaltet die App um
  await sag('WERKZEUG mcp__app__zustand_lesen {}');
  await warteBis(() => mcp().length === 5, 'Zustand gelesen', 15000);
  const z = inhalt(mcp()[4]).zustand;
  const mitListe = mitLager && mitAssets;   // Zeile links wählen geht nur mit dem Lager (Zeile „arbeit“); sonst nur der Bereichswechsel (F-090)
  assert.equal(z.bereich, zweiter.id); if (mitListe) assert.ok(z.links.angebot.length > 0 && z.links.angebot.every((x) => x.art && x.wert), JSON.stringify(z.links));
  await sag(`WERKZEUG mcp__app__zustand_setzen ${JSON.stringify(mitListe ? { bereich: 'lager', links: 'arbeit' } : { bereich: erster.id })}`);
  await bis(`[...document.querySelectorAll('.agk-frage')].some((k) => k.textContent.includes('ändert die Ansicht'))`, 'Karte zum Erlauben');
  assert.equal(await js('document.body.dataset.bereich'), zweiter.id, 'vor dem Erlauben unverändert');
  await js(`[...document.querySelectorAll('.agk-frage')].find((k) => k.textContent.includes('ändert die Ansicht')).querySelector('[data-antwort="ja"]').click()`);
  await warteBis(() => mcp().length === 6, 'Zustand gesetzt', 15000);
  if (mitListe) {
    assert.deepEqual([inhalt(mcp()[5]).ok, inhalt(mcp()[5]).zustand.links.gewaehlt?.wert], [true, 'arbeit'], JSON.stringify(inhalt(mcp()[5])));
    assert.deepEqual([await js('document.body.dataset.bereich'), await js(`document.querySelector('#links .li.on')?.dataset.g`)], ['lager', 'arbeit']);
  } else assert.deepEqual([inhalt(mcp()[5]).ok, await js('document.body.dataset.bereich')], [true, erster.id], JSON.stringify(inhalt(mcp()[5])));
  assert.equal(zeilen().filter((z) => z.args).length, 1, 'alles im vorgewärmten Prozess');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
  await sende('Emulation.setFocusEmulationEnabled', { enabled: false });
});

// Vorwärmen nach einem echten Klick auf „Agent“: Der Chat öffnet ein neues Gespräch und wählt das Feld an. Die Seite meldet das
// Vorwärmen, weil der Klick echt war (navigator.userActivation), und der Motor startet ohne Nachricht, im selben Augenblick wie bis 0.3.0.
// Öffnet die Seite den Chat von selbst, wärmt sie nicht vor (Test davor).
// Beleg:
test('Agent-Chat: ein echter Klick auf „Agent“ öffnet den Chat und wärmt den Motor vor (F-175)', { skip: ohneChrome, timeout: 60000 }, async () => {
  const motoren = () => claudeZeilen().filter((z) => z.args).length, vorher = motoren();
  await sende('Emulation.setFocusEmulationEnabled', { enabled: true });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`localStorage.removeItem('agent-gespraech'); localStorage.setItem('agent-offen', '0')`);
  const vw = await vorwaermenMitlesen();   // erst jetzt: beim Laden davor war der Chat vom Test davor noch offen
  try {
    await sende('Page.reload'); await bis(`window.engineBereit && document.querySelector('.agk-knopf') && document.querySelector('.agk')?.hidden`, 'Chat zu');
    assert.deepEqual(vw.urls(), [], 'beim Laden kein Vorwärmen');
    await echterKlick('.agk-knopf');
    await bis(`document.querySelector('.agk:not([hidden])') && localStorage.getItem('agent-gespraech')`, 'Chat offen mit neuem Gespräch');
    for (let i = 0; i < 200 && !(vw.urls().length === 1 && motoren() > vorher); i++) await warte(50);
    // „mindestens“: Bricht der Test davor ab, schreibt sein Motor seine Zeile womöglich erst jetzt; doppeltes Vorwärmen zeigt die Zahl der Meldungen
    assert.deepEqual([vw.urls().length, motoren() > vorher], [1, true], 'nach dem Klick: einmal vorgewärmt, ein neuer Motor');
  } finally { await vw.zu(); await sende('Emulation.setFocusEmulationEnabled', { enabled: false }); }
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

// Probe der Windows-Hülle (windows/huelle.cs, ProbePruefen): dasselbe Skript wie in der Hülle, hier in Chrome. Es speichert ein anderes
// Modell als Vorgabe, liest zurück und stellt den Stand von vorher her; windows/probe.ps1 verlangt HTTP 200 und beides. Bis 0.3.0 schickte es „{}“ (400),
// und die Probe galt trotzdem als bestanden. Den Lauf der Hülle selbst (WebView2, PowerShell) gibt es nur am PC.
// Beleg:
test('Probe der Windows-Hülle: das Skript der Seite speichert wirklich (200), liest zurück und stellt den alten Stand her (F-175)', { skip: ohneChrome, timeout: 30000 }, async () => {
  const cs = readFileSync(join(wurzel, 'windows', 'huelle.cs'), 'utf8'), block = /string js = ([\s\S]*?");\r?\n/.exec(cs)?.[1];
  assert.ok(block, 'Skript in huelle.cs gefunden');
  const skript = [...block.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(["\\])/g, '$1')).join('');
  const vorher = (await (await fetch(`${basis}/api/app/einstellungen`, { headers: { connection: 'close' } })).json()).agent.vorgabe;
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`window.chrome = window.chrome || {}; window.chrome.webview = { postMessage: (m) => { window.__probe = m; } }; delete window.__probe;`);
  await js(skript);   // das Versprechen des Skripts: Runtime.evaluate wartet darauf (awaitPromise), die Hülle auf die Nachricht
  const q = JSON.parse(await js('window.__probe'));
  assert.deepEqual([q.post, q.zurueckgelesen, q.zurueckgesetzt], [200, true, true], JSON.stringify(q));
  assert.ok(q.name && q.bereiche && q.knoepfe >= 3, `die übrigen Werte wie bisher: ${JSON.stringify(q)}`);
  const nachher = (await (await fetch(`${basis}/api/app/einstellungen`, { headers: { connection: 'close' } })).json()).agent.vorgabe;
  assert.deepEqual(nachher, vorher, 'die Vorgabe ist wieder wie vorher');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

// Vorschläge und Anhänge: Knöpfe aus engine.json im leeren Chat, Antippen schickt ab; zwei Dateien hineinziehen (eine falsche Art
// wird abgewiesen), hochladen, mit dem Text senden; der Agent bekommt den Pfad, die Nachricht zeigt den Anhang über der Sprechblase
// Beleg:
test('Agent-Chat in Chrome: Vorschläge im leeren Chat, Anhänge hineinziehen und senden', { skip: ohneChrome, timeout: 60000 }, async () => {
  const nachrichten = () => { try { return readFileSync(join(tmp, 'claude.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)).filter((z) => typeof z.nachricht === 'string').map((z) => z.nachricht); } catch { return []; } };
  await sende('Emulation.setFocusEmulationEnabled', { enabled: true });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=lager` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`localStorage.removeItem('agent-gespraech'); localStorage.setItem('agent-offen', '1')`);
  await sende('Page.reload'); await bis(`window.engineBereit && document.querySelector('.agk:not([hidden]) .agk-leer')`, 'leerer Chat');
  const engine = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')), erwartet = vorschlaegeListe(engine.agent?.vorschlaege).map((v) => v.text);
  assert.deepEqual(await js(`[...document.querySelectorAll('.agk [data-vorschlag]')].map((b) => b.textContent.trim())`), erwartet, 'Vorschläge der Engine');
  if (erwartet.length) {
    await js(`document.querySelector('.agk-feld textarea').value = 'schon getippt'; document.querySelector('.agk [data-vorschlag]').click()`);
    await bis(`document.querySelector('.agk-ich') && !document.querySelector('.agk [data-vorschlag]')`, 'Vorschlag geschickt, Knöpfe weg');
    for (let i = 0; i < 100 && !nachrichten().some((n) => n.startsWith(erwartet[0])); i++) await warte(50);
    assert.ok(nachrichten().some((n) => n.startsWith(erwartet[0])), 'Vorschlag kam beim Agenten an');
    assert.equal(await js(`document.querySelector('.agk-feld textarea').value`), 'schon getippt', 'Getipptes bleibt im Feld');
    await js(`document.querySelector('.agk-neu').click()`); await bis(`document.querySelector('.agk-leer')`, 'neues leeres Gespräch');
  }
  assert.equal(await js(`document.querySelector('.vl-ag-anhang').hidden`), false, 'Knopf für Anhänge');
  const PNG = ['iVBORw0KGgoAAAANSUhEUgAA', 'AAEAAAABCAYAAAAfFcSJAAAA', 'DUlEQVR4nGNgYGD4DwABBAEA', 'wS2OUAAAAABJRU5ErkJggg=='].join('');
  await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0))], 'Foto (1).png', { type: 'image/png' }));
    dt.items.add(new File(['<svg/>'], 'bild.svg', { type: 'image/svg+xml' }));
    document.querySelector('.agk').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
  // Der Hinweis zur SVG kommt beim Ablegen und steht 3 s (public/gemeinsam.js toast). Bis 16.12.2026 prüfte der Test ihn erst nach dem Upload des PNG;
  // bei hoher Last (Rechnerlast 11 auf 8 Kernen, Colab) war er da schon weg. Jetzt wartet er auf den Hinweis selbst, danach auf den Upload.
  await bis(`[...document.querySelectorAll('.toast')].some((t) => t.textContent.includes('bild.svg'))`, 'SVG abgewiesen mit Hinweis');
  await bis(`document.querySelectorAll('.vl-ag-anh').length === 1 && !document.querySelector('.vl-ag-anh.laedt')`, 'ein Anhang hochgeladen');
  await js(`const t = document.querySelector('.agk-feld textarea'); t.value = 'Was ist auf dem Foto?'; document.querySelector('.agk-senden').click()`);
  await bis(`document.querySelector('.vl-ag-ich-anh') && !document.querySelector('.vl-ag-anh')`, 'Anhang in der Nachricht, Feld leer');
  for (let i = 0; i < 100 && !nachrichten().some((n) => n.startsWith('Was ist auf dem Foto?')); i++) await warte(50);
  const n = nachrichten().find((x) => x.startsWith('Was ist auf dem Foto?')) ?? '';
  assert.match(n, new RegExp(`\\(Anhang ${re(ANREDE.von)}, Bilder und PDFs siehst du mit dem Werkzeug Read: .*[\\\\/]anhaenge[\\\\/]\\d{4}(-\\d{2}){5}-Foto-1\\.png \\(Bild\\)\\)$`), n);
  assert.equal(await js(`document.querySelector('.vl-ag-ich-anh').textContent.trim()`), 'Foto-1.png', 'außerhalb von ausgabe/ nur der Name');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
  await sende('Emulation.setFocusEmulationEnabled', { enabled: false });
});

// Beleg:
test('Agent-Chat in Chrome: Denken als Zeile zum Aufklappen, Lenkung während der Arbeit mit Zustand und „Jetzt lenken“ (Entwurf A)', { skip: ohneChrome, timeout: 90000 }, async () => {
  const zeilen = () => { try { return readFileSync(join(tmp, 'claude.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
  const nachrichten = () => zeilen().filter((z) => typeof z.nachricht === 'string').map((z) => z.nachricht);
  await sende('Emulation.setFocusEmulationEnabled', { enabled: true });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`localStorage.removeItem('agent-gespraech'); localStorage.setItem('agent-offen', '1')`);
  await sende('Page.reload'); await bis(`window.engineBereit && document.querySelector('.agk:not([hidden]) .agk-leer')`, 'leerer Chat');
  const tippen = async (text) => { await js(`document.querySelector('.agk-feld textarea').focus()`); await sende('Input.insertText', { text }); await sende('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await sende('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); };
  // 1 · Denken: Zeile „✦ … s nachgedacht ›“, Antippen zeigt den Gedanken, noch einmal versteckt ihn
  await tippen('Kurz DENKEN DAUER 300');
  await bis(`[...document.querySelectorAll('.agk-gedanke')].some((x) => /\\d+ s nachgedacht/.test(x.textContent) && x.dataset.auf === '0')`, 'Denk-Zeile fertig');
  assert.equal(await js(`document.querySelector('.agk-gedanke-text').hidden`), true, 'Gedanke zugeklappt');
  await js(`document.querySelector('.agk-gedanke[data-auf]').click()`);
  assert.equal(await js(`document.querySelector('.agk-gedanke-text').hidden`), false, 'aufgeklappt');
  assert.equal(await js(`document.querySelector('.agk-gedanke-text').textContent`), 'Ich überlege, welche Variante passt.');
  await bis(`!document.querySelector('.agk-stopp') || document.querySelector('.agk-stopp').hidden`, 'erster Zug fertig');
  // 2 · Lenkung während eines langen Schritts, gleich hinter der ersten Nachricht getippt (deren Senden ist noch unterwegs: vorher blieb die zweite still im
  //     Feld): Zustand mit mitlaufender Zeit und Knopf; der Knopf bricht ab, die Nachricht kommt gleich an
  // Mac-App nachstellen: vor jedem Senden fragt die Seite die App nach einem Bildschirmfoto (bis 1,2 s); hier antwortet sie nach 0,8 s ohne Foto
  await js(`document.documentElement.classList.add('in-app'); window.webkit = { messageHandlers: { engineAntwort: { postMessage: () => new Promise((ok) => setTimeout(() => ok(null), 800)) } } }`);
  await tippen('Arbeite lange DAUER 30000');
  await tippen('Lenkung: nimm Variante B');
  assert.equal(await js(`document.querySelector('.agk-feld textarea').value`), '', 'zweite Nachricht nicht im Feld liegen geblieben');
  await bis(`document.querySelector('.agk-stopp') && !document.querySelector('.agk-stopp').hidden`, 'Agent arbeitet (Stopp sichtbar)');
  await bis(`document.querySelector('.agk-ich[data-lenkung="wartet"] .agk-jetzt')`, 'Blase zeigt „wartet“ und „Jetzt lenken“');
  assert.match(await js(`document.querySelector('.agk-ich[data-lenkung="wartet"] .agk-lenkung').textContent`), /wartet auf den laufenden Schritt · \d+ s/);
  assert.equal(await js(`document.querySelector('.agk-feld textarea').value`), '', 'Feld leer nach dem Senden');
  const t = Date.now(); await js(`document.querySelector('.agk-jetzt').click()`);
  await bis(`document.querySelector('.agk-ich[data-lenkung="da"]')`, 'angekommen');
  assert.ok(Date.now() - t < 8000, `nach „Jetzt lenken“ angekommen in ${Date.now() - t} ms (der Schritt hätte 30 s gedauert)`);
  assert.match(await js(`document.querySelector('.agk-ich[data-lenkung="da"]').textContent`), /✓ angekommen nach \d+ s/);
  assert.ok(zeilen().some((z) => z.interrupt), 'Claude Code bekam interrupt'); assert.ok(nachrichten().some((n) => n.startsWith('Lenkung: nimm Variante B')), 'beim Agenten angekommen');
  assert.equal(await js(`document.querySelectorAll('.agk-fehler').length`), 0, 'der gewollt abgebrochene Schritt ist kein Fehler');
  await js(`document.documentElement.classList.remove('in-app'); delete window.webkit`);
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
  await sende('Emulation.setFocusEmulationEnabled', { enabled: false });
});

// Beleg:
test('Inhalte mit Skripten laufen unter eigener Herkunft: Skript holt eigene Daten und meldet fertig, erreicht die Engine aber nicht (Nachtrag F-085)', { skip: ohneChrome, timeout: 30000 }, async (t) => {
  const inhalt = (await (await fetch(`${basis}/api/engine`)).json()).inhalt;
  assert.match(inhalt ?? '', /^http:\/\/127\.0\.0\.1:\d+$/, 'Adresse für Inhalte');
  const vorher = readdirSync(join(tmp, 'agent')).filter((f) => f.endsWith('.json')).length;
  const url = `${inhalt}/probe/lektion.html?${basis}`;
  const fertig = `location.href === ${JSON.stringify(url)} && document.readyState !== 'loading' &&
    document.body?.dataset.fertig === '1' && !!document.body.dataset.engine`;
  // Dieselbe Bedingung auch am frühesten möglichen Zeitpunkt im neuen Dokument prüfen.
  const { result: { identifier } } = await sende('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.ladeprobe = { ms: performance.now(), zustand: document.readyState, body: !!document.body, fertig: (${fertig}) };
  ` });
  try {
    const navigation = await sende('Page.navigate', { url });
    assert.ok(navigation.result?.loaderId && !navigation.result.errorText, 'Navigation zur Lektion');
    // Bei einem Herkunftswechsel kann der alte Ausführungskontext zwischen zwei CDP-Aufrufen verschwinden.
    // Jede Abfrage läuft im jeweils aktuellen Kontext. Nur das Zieldokument kann die Bedingung erfüllen.
    const frist = Date.now() + 10000;
    while (!(await js(fertig))) {
      assert.ok(Date.now() < frist, 'Lektion fertig, Versuch zur Engine beendet');
      await warte(50);
    }
    const probe = await js('window.ladeprobe');
    assert.ok(probe, fehler.join('\n') || 'Frühe Ladeprüfung fehlt');
    assert.deepEqual([probe.zustand, probe.body, probe.fertig], ['loading', false, false]);
    t.diagnostic(`Erste Prüfung bei ${probe.ms} ms: loading, body fehlt. DOMContentLoaded bei ${await js("performance.getEntriesByType('navigation')[0].domContentLoadedEventStart")} ms.`);
  } finally { await sende('Page.removeScriptToEvaluateOnNewDocument', { identifier }); }
  assert.equal(await js(`document.body.dataset.titel`), 'Lektion 1', 'eigene Daten per fetch');
  assert.equal(await js(`document.body.dataset.engine`), 'gesperrt', 'fetch zur Engine gesperrt (connect-src)');
  assert.equal(readdirSync(join(tmp, 'agent')).filter((f) => f.endsWith('.json')).length, vorher, 'kein Gespräch angelegt');
  for (const [p, code] of [['/probe/../daten.json', 404], ['/app/', 404], ['/probe/fehlt.html', 404]]) assert.equal((await fetch(inhalt + p)).status, code, p);
  assert.equal((await fetch(`${inhalt}/probe/lektion.html`, { method: 'POST' })).status, 405, 'nur lesen');
  fehler.length = 0;   // der gesperrte fetch steht als Meldung in der Konsole, nicht als Fehler der Seite
});

test('Wahlkarten im Nachschlagewerk bausteine.html: offene Fragen mit Empfehlung, Ja/Nein und Beantwortete, ohne Fehler (E-019)', { skip: ohneChrome, timeout: 30000 }, async () => {
  await sende('Page.navigate', { url: `${basis}/app/bausteine.html` });
  await bis(`document.querySelectorAll('#bk-wahl .wk-karte').length >= 2`, 'zwei offene Karten');
  const k = await js(`(() => { const t = document.getElementById('bk-wahl').innerText; return { lueftung: /Lüfter-Halter/.test(t), messung: /Messreihe/.test(t), knoepfe: [...document.querySelectorAll('#bk-wahl .wk-karte button')].map((b) => b.textContent.trim()).filter(Boolean).length, blau: !!document.querySelector('#bk-wahl .wk-pille.blau') }; })()`);
  assert.deepEqual([k.lueftung, k.messung, k.blau], [true, true, true], JSON.stringify(k)); assert.ok(k.knoepfe >= 5, `Knöpfe der Karten: ${k.knoepfe}`);
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

const WUNSCH = 7;   // erfundene Nummer eines Wunsches für die Wahlkarte
test('Wahlkarten: fett der Titel, grau die Frage, Kopf nur mit der Wunsch-Nummer; lange Schlüssel überlagern den Wahltext nicht (F-107)', { skip: ohneChrome, timeout: 30000 }, async () => {
  // Vorher stand der Titel klein im Kopf hinter „Wunsch Nr. …“ (mitten im Wort abgeschnitten), fett die Frage; „Apache-2.0“ lag über seinem Text
  await sende('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/bausteine.html` });
  await bis(`document.querySelectorAll('#bk-wahl .wk-karte').length >= 2`, 'Beispielseite geladen');
  const k = await js(`(async () => {
    const { wahlkarten } = await import('/app/bausteine/wahlkarten.js');
    const d = document.createElement('div'); d.style.width = '380px'; document.body.append(d);
    wahlkarten(d).setzen({ offen: [{ id: 'lizenz', titel: 'Lizenz für das ganze Produkt', frage: 'MIT ist frei und kurz, Apache schützt zusätzlich bei Patenten.', wahl: [{ k: 'MIT', text: 'frei, kurz' }, { k: 'Apache-2.0', text: 'Schutz bei Patenten' }],
      bilder: [], empfehlung: 'MIT', status: 'offen', erstellt: Date.now(), wunsch: ${WUNSCH}, weitergabe: {} }], haengt: [], beantwortet: [] });
    const karte = d.querySelector('.wk-frage'), li = [...karte.querySelectorAll('.wk-opt li')];
    const lagen = li.map((l) => { const b = l.querySelector('b').getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(l); r.setStartAfter(l.querySelector('b')); const t = r.getBoundingClientRect(); return { b: Math.round(b.right), t: Math.round(t.left) }; });
    return { ort: karte.querySelector('.wk-ort').textContent, h3: karte.querySelector('h3').textContent, erkl: karte.querySelector('.wk-erkl')?.textContent ?? null, lagen }; })()`);
  assert.equal(k.ort, `Wunsch Nr. ${WUNSCH}`, 'Kopf nur mit der Nummer');
  assert.equal(k.h3, 'Lizenz für das ganze Produkt', 'fett der Titel');
  assert.equal(k.erkl, 'MIT ist frei und kurz, Apache schützt zusätzlich bei Patenten.', 'grau die Frage');
  for (const l of k.lagen) assert.ok(l.b <= l.t, `Schlüssel endet (${l.b} px) vor dem Wahltext (${l.t} px)`);
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

test('Untere Leiste ab 1410 px: lange Bereichsnamen und die Zahl der Agenten passen in ihre Pille (F-104)', { skip: ohneChrome, timeout: 30000 }, async () => {
  // design-apple.css (byte-gleich) gibt jeder Pille ab 1410 px feste 96 px; „Änderungen“ war 97 px breit und stieß an die Nachbarpille.
  // Die Regel steht in public/vorlage.css. Ohne sie ist dieser Test rot.
  await sende('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/` });
  await bis(`window.engineBereit && document.querySelectorAll('.pg').length > 1`, 'Oberfläche bereit');
  const p = await js(`(() => { const t = document.querySelector('.pg .pg-t'); t.textContent = 'Änderungen und Pakete';
    const z = document.getElementById('pg-agzahl'); if (z) { z.hidden = false; z.textContent = '12'; }
    return [...document.querySelectorAll('.pg')].map((x) => ({ name: x.textContent.trim(), breit: x.clientWidth, inhalt: x.scrollWidth })); })()`);
  for (const x of p) assert.ok(x.inhalt <= x.breit, `„${x.name}“: Inhalt ${x.inhalt} px passt in ${x.breit} px`);
  assert.ok(p.every((x) => x.breit >= 96), 'kurze Pillen bleiben mindestens 96 px breit');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

test('Rechtsklick-Menü mit vielen Einträgen bleibt im Fenster und scrollt (F-058)', { skip: ohneChrome, timeout: 30000 }, async () => {
  // engine.css (byte-gleich) gibt .km keine Höchsthöhe: Ein Menü mit 40 Einträgen war 1.370 px hoch bei 1.000 px Fensterhöhe, die unteren Einträge
  // waren nicht erreichbar (GabrielleEngine). Die Regel steht in public/vorlage.css. Ohne sie ist dieser Test rot.
  // Steht vor dem Test der Mac-App-Umgehungen, weil dieser alle folgenden Seiten zur „App“ macht.
  await sende('Emulation.setDeviceMetricsOverride', { width: 1000, height: 600, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/` });
  await bis(`window.engineBereit`, 'Oberfläche bereit');
  const m = await js(`(async () => {
    const { menueAuf, menueZu } = await import('/app/kontextmenue.js');
    menueAuf(300, 40, Array.from({ length: 40 }, (_, i) => ({ text: 'Ordner ' + (i + 1), icon: 'folder', tun() {} })));
    const el = document.querySelector('.km'), r = el.getBoundingClientRect();
    const letzter = el.querySelector('button:last-of-type');
    const o = { oben: Math.round(r.top), unten: Math.round(r.bottom), hoch: Math.round(r.height), fenster: innerHeight, inhalt: el.scrollHeight, scrollt: getComputedStyle(el).overflowY };
    el.scrollTop = el.scrollHeight; o.letzterSichtbar = letzter.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom + 1;
    menueZu(); o.zu = !document.querySelector('.km'); return o; })()`);
  assert.ok(m.inhalt > m.fenster, `Probe gilt nur, wenn der Inhalt höher ist als das Fenster (${m.inhalt} > ${m.fenster} px)`);
  assert.ok(m.oben >= 0 && m.unten <= m.fenster, `Menü liegt im Fenster (${m.oben} bis ${m.unten} von ${m.fenster} px)`);
  assert.equal(m.scrollt, 'auto', 'Menü scrollt'); assert.ok(m.letzterSichtbar, 'der letzte Eintrag ist durch Scrollen erreichbar'); assert.ok(m.zu, 'Menü geht wieder zu');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

// Live-Strom des Chats beim Verlassen der Seite schließen: Ohne „pagehide“ in public/agent-chat.js hielt Chrome den
// EventSource jeder alten Seite offen. Nach wenigen Aufrufen waren die 6 Verbindungen je Adresse belegt, jede weitere Anfrage wartete rund 60 s.
// Frist des Tests: Summe der eigenen Fristen, neun Seitenaufrufe mit bis (je höchstens 100 × 100 ms) und die Anfrage am Ende (5 s). Den falschen Fall
// (belegte Verbindungen, rund 60 s je Anfrage) erkennen die Fristen der Schritte; auf einem langsamen Rechner (Colab ohne Grafikkarte) brauchten
// die neun Aufrufe zusammen über 60 s (16.12.2026).
test('Agent-Chat: Live-Strom schließt beim Verlassen der Seite, nach acht Aufrufen antwortet die Engine sofort (F-171)', { skip: ohneChrome, timeout: 9 * 100 * 100 + 5000 }, async () => {
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`localStorage.setItem('agent-offen', '1')`);
  for (let i = 0; i < 8; i++) {
    await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}&aufruf=${i}` });
    await bis(`window.engineBereit && document.querySelector('.agk:not([hidden])') && localStorage.getItem('agent-gespraech')`, `Chat offen nach Aufruf ${i + 1}`);
  }
  const dauer = await js(`(async () => { const a = performance.now(); try { await fetch('/api/app/agent', { signal: AbortSignal.timeout(5000) }); return Math.round(performance.now() - a); } catch (e) { return e.name; } })()`);
  assert.equal(typeof dauer, 'number', `Anfrage nach acht Aufrufen: ${dauer} (alle Verbindungen belegt?)`);
});

// Browser ohne Hülle (npm start, „Im Browser öffnen“): Niemand setzt den Schlüssel. Die Engine antwortet 403 mit „X-Engine-Fenster: fehlt“,
// public/fenster.js fragt einmal nach dem Code, in einem Blatt statt im Dialog des Browsers, und tauscht ihn gegen einen
// eigenen Schlüssel für diesen Tab. Die Anfrage wartet, bis das Blatt zu ist.
test('Browser ohne Hülle: beim Laden keine Frage; ändert der Nutzer etwas, fragt ein Blatt nach dem Code (kein Dialog des Browsers), Abbrechen lässt das Fenster zum Ansehen, ein falscher Code bleibt im Blatt, mit Code geht es, auch über einem offenen Blatt, und bleibt nach Neuladen (F-149)', { skip: ohneChrome, timeout: 60000 }, async (t) => {
  const dialoge = [];
  const hoeren = (e) => { const m = JSON.parse(e.data); if (m.method !== 'Page.javascriptDialogOpening') return; dialoge.push(m.params); sende('Page.handleJavaScriptDialog', { accept: false }); };
  ws.addEventListener('message', hoeren);
  await sende('Page.removeScriptToEvaluateOnNewDocument', { identifier: huelleSkript });
  const neuLaden = async () => {
    // Vor dem Reload zuhören. Sonst kann die Bereitschaft noch vom alten Dokument stammen.
    const meldungen = on(ws, 'message', { signal: t.signal });
    await sende('Page.reload');
    for await (const [ereignis] of meldungen) {
      if (JSON.parse(ereignis.data).method === 'Page.loadEventFired') break;
    }
    await bis('window.engineBereit', 'Oberfläche nach dem Neuladen bereit');
  };
  const anfrage = `fetch('/api/app/einstellungen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"agent":{"modell":null}}' }).then((r) => r.status)`;
  const auswerten = async (code, userGesture) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true, userGesture }), userGesture ? 'Anfrage nach Klick' : 'Anfrage der Seite');   // F-170
  const schreiben = () => auswerten(anfrage, true), vonSelbst = () => auswerten(anfrage, false);
  const codeHolen = async () => (await (await fetch(`${basis}/api/app/fenster/code`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Engine-Fenster': SCHLUESSEL }, body: '{}' })).json()).code;   // wie die App unter Ansicht › Code für den Browser
  try {
    await sende('Page.navigate', { url: `${basis}/app/` });
    await bis('window.engineBereit', 'Oberfläche bereit');
    await js('sessionStorage.clear()');
    await neuLaden();
    assert.equal(await js('typeof window.__engineFenster'), 'undefined', 'kein Schlüssel im Fenster-Objekt');
    const codeBlatt = "document.querySelector('#fenster-code')?.closest('.web-blatt')", keinBlatt = () => js(`!${codeBlatt}`);
    const eingeben = (c) => js(`(() => { const b = ${codeBlatt}; b.querySelector('#fenster-code').value = ${JSON.stringify(c)}; b.querySelector('[data-ok]').click(); })()`);
    assert.equal(await vonSelbst(), 403, 'ohne Schlüssel geht Ändern nicht'); assert.ok(await keinBlatt(), 'beim Laden und bei Anfragen, die die Seite von sich aus schickt, fragt sie nicht');
    // Nach einer Handlung des Nutzers: ein Blatt mit Feld und zwei Knöpfen, die Anfrage wartet darauf
    const erste = schreiben();
    await bis(codeBlatt, 'nach einer Handlung des Nutzers fragt die Seite in einem Blatt');
    assert.match(await js(`${codeBlatt}.textContent`), /Browser-Fenster freischalten[\s\S]*Ansicht › Code für den Browser[\s\S]*Abbrechen[\s\S]*Freischalten/);
    assert.equal(await js('document.activeElement?.id'), 'fenster-code', 'das Feld hat den Fokus');
    await js(`${codeBlatt}.querySelector('[data-zu]').click()`);
    assert.equal(await erste, 403, 'Abbrechen: Das Fenster bleibt zum Ansehen'); assert.ok(await js(`!${codeBlatt} && !document.querySelector('.web-schleier')`), 'Blatt und Schleier sind weg');
    assert.equal(await schreiben(), 403); assert.ok(await keinBlatt(), 'nach „Abbrechen“ fragt die Seite bis zum Neuladen nicht noch einmal');
    // Neu geladen: Die erste Änderung kommt aus einem offenen Blatt (blatt.js, wie „Neuer Eintrag“). Das Blatt für den Code steht darüber, ohne es zu schließen.
    await neuLaden();
    await js(`import('/app/blatt.js').then((m) => m.blattAuf({ titel: 'Probe', knopf: 'Sichern', tun: async () => { window.__probe = await ${anfrage}; } }))`);
    await echterKlick('.web-blatt [data-ok]');
    await bis(codeBlatt, 'Blatt für den Code über dem offenen Blatt');
    assert.equal(await js("document.querySelectorAll('.web-blatt').length"), 2, 'das Blatt darunter bleibt offen');
    await eingeben('AAAA-AAAA');
    await bis(`${codeBlatt}?.querySelector('.vl-blatt-fehler:not([hidden])')`, 'ein falscher Code: Das Blatt sagt es und bleibt offen');
    const code = await codeHolen(); assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await eingeben(code);
    await bis("window.__probe === 200 && !document.querySelector('.web-blatt, .web-schleier')", 'mit dem Code aus der App geht die Anfrage durch, beide Blätter schließen');
    assert.equal(await vonSelbst(), 200); assert.ok(await keinBlatt(), 'danach ohne Frage');
    await neuLaden();
    assert.equal(await js("performance.getEntriesByType('navigation')[0].type"), 'reload', 'Der bestehende Tab wurde neu geladen');
    assert.equal(await vonSelbst(), 200, 'nach Neuladen bleibt der Tab freigeschaltet'); assert.ok(await keinBlatt());
    assert.equal(await js(`fetch('/api/app/agent/neu', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"modus":"alles"}' }).then((r) => r.status)`), 200, 'auch Rechte beim Agenten-Dienst');
    assert.deepEqual(dialoge, [], 'kein Dialog des Browsers (Regel 12)');
  } finally {
    ws.removeEventListener('message', hoeren);
    await js('sessionStorage.clear()').catch(() => {});
    huelleSkript = (await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) })).result.identifier;   // die folgenden Tests laufen wieder im Fenster der Hülle
  }
});

// Beleg:, Nachtrag Nr. 7
test('Agent-Chat in Chrome: Auswertung und Lernen im Fenster des Chats, Zahlen wie der Weg, Tag antippen, Gespräch öffnen, Übernehmen und Zurücknehmen, Punkt am Symbol', { skip: ohneChrome, timeout: 90000 }, async () => {
  const AG = join(tmp, 'agent'), jetzt = Date.now(), J = JSON.stringify; mkdirSync(AG, { recursive: true });
  const um = (n, h, m = 0) => { const d = new Date(jetzt); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, h, m).getTime(); };
  // Zwei erfundene Gespräche vorgestern (im Zeitraum von 7 Tagen, gleich welche Uhrzeit jetzt ist); der Chat der übrigen Tests zählt mit
  const gespraech = (titel, t0, zuege, fehler = 0) => {
    const id = randomUUID(), v = [];
    for (let i = 0; i < zuege; i++) {
      const t = t0 + i * 60000;
      v.push({ typ: 'ich', text: `${titel} Nachricht ${i}`, zeit: t }, { typ: 'werkzeug', id: `w${i}`, name: 'Read', satz: 'liest', zeit: t + 100 }, { typ: 'werkzeug-ende', id: `w${i}`, ok: true, zeit: t + 200 });
      if (i < fehler) v.push({ typ: 'fehler', text: 'Abbruch', zeit: t + 300 });
      v.push({ typ: 'text', text: `Antwort ${i}`, zeit: t + 400 }, { typ: 'fertig', dauer: 1500 + i * 100, kosten: 0.1 * (i + 1), zeit: t + 500 });
    }
    writeFileSync(join(AG, `${id}.json`), J({ id, titel, zeit: v.at(-1).zeit, modus: 'fragen', modell: 'sonnet', denken: '', sitzung: null, immer: [], verlauf: v }));
    return id;
  };
  const g1 = gespraech('Prüfgespräch Lüfter', um(2, 9), 3, 1), g2 = gespraech('Prüfgespräch Netzteil', um(2, 14), 2), lauf = jetzt - 2 * 3600e3;
  const v = (id, art, text, status, belege, extra = {}) => ({ id, art, text, grund: `Grund für ${text}`, belege, status, zeit: lauf, lauf, entscheidungen: [], ...extra });
  writeFileSync(join(AG, 'erkenntnisse.json'), J({ ausgewertet: {}, laeufe: [{ start: lauf, ende: lauf + 30000, automatisch: false, gespraeche: 2, vorschlaege: 2, abgewiesen: 0, kosten: 0.01 }], vorschlaege: [
    v('e-pruefr1', 'regel', 'Prüfregel: Einheiten immer nennen.', 'offen', [{ gespraech: g1, titel: 'Prüfgespräch Lüfter', zitat: 'Prüfgespräch Lüfter Nachricht 0', zeit: um(2, 9) }, { gespraech: g2, titel: 'Prüfgespräch Netzteil', zitat: 'Prüfgespräch Netzteil Nachricht 1' }]),
    v('e-pruefk1', 'knopf', 'Was ist noch offen?', 'offen', [{ gespraech: g2, titel: 'Prüfgespräch Netzteil', zitat: 'Prüfgespräch Netzteil Nachricht 0' }]),
    v('e-pruefa1', 'ablauf', 'Prüfablauf: erst lesen, dann ändern.', 'uebernommen', [], { entschieden: lauf - 3600e3 }),
  ] }));
  const weg = async (p) => (await fetch(basis + p)).json();
  const status = async (id) => (await weg('/api/app/agent/erkenntnisse')).vorschlaege.find((x) => x.id === id)?.status;
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Oberfläche bereit');
  await js(`localStorage.removeItem('agent-gespraech'); localStorage.setItem('agent-offen', '1'); localStorage.removeItem('agent-auswertung-tage'); localStorage.setItem('agent-ansicht', 'fenster')`);
  await sende('Page.reload'); await bis(`window.engineBereit && document.querySelector('.agk:not([hidden]) .agk-leer')`, 'Chat offen');
  // Punkt am Symbol: kommt mit GET /api/app/agent (erkenntnisse.offen), ohne eigenen Abruf beim Start
  assert.equal((await weg('/api/app/agent')).erkenntnisse.offen, 2);
  await bis(`document.querySelector('.agk-kopf .vl-ag-auswertung.vl-ag-hat')`, 'blauer Punkt am Symbol, weil Vorschläge offen sind');
  // Mit offenen Vorschlägen öffnet das Symbol gleich „Lernen“; die Seite ersetzt Verlauf und Eingabe
  await js(`document.querySelector('.vl-ag-auswertung').click()`);
  await bis(`document.querySelectorAll('.vl-ag-vk').length === 2`, 'Lernen mit zwei offenen Vorschlägen');
  assert.deepEqual(await js(`(() => { const f = document.querySelector('.agk'); return [getComputedStyle(f.querySelector(':scope > .agk-verlauf')).display, getComputedStyle(f.querySelector(':scope > .agk-fuss')).display, document.querySelector('[data-seite="lernen"]').textContent, [...document.querySelectorAll('.vl-ag-vk-t')].map((x) => x.textContent)]; })()`),
    ['none', 'none', 'Lernen2', ['Prüfregel: Einheiten immer nennen.', '„Was ist noch offen?“']], 'Verlauf und Eingabe weg, Zahl am Umschalter, Reihenfolge des Laufs');
  assert.match(await js(`document.querySelector('.vl-ag-vk .vl-ag-beleg-w').textContent`), /^Prüfgespräch Lüfter · \d+\.\d+\. · 1 weitere$/, 'Beleg mit Gesprächstitel, Datum und „1 weitere“');
  // Auswertung: Zahlen wie der Weg
  await js(`document.querySelector('[data-seite="auswertung"]').click()`);
  await bis(`document.querySelector('.vl-ag-kachel')`, 'Auswertung da');
  const a = await weg('/api/app/agent/auswertung?tage=7'), Z = (n) => n.toLocaleString('de-DE');
  const seite = await js(`(() => ({ hz: document.querySelector('.vl-ag-hz').textContent, unter: document.querySelector('.vl-ag-held-u').textContent,
    balken: [...document.querySelectorAll('.vl-ag-balken')].map((b) => [b.dataset.tag, b.title, b.classList.contains('vl-ag-vorw')]),
    rueck: document.querySelector('[data-kachel="rueckfragen"] b').textContent, usd: document.querySelector('[data-kachel="verbrauch"] b').textContent, quote: document.querySelector('[data-kachel="fehler"] small').textContent }))()`);
  assert.equal(seite.hz, `${Z(a.zuege)}${a.zuege === 1 ? 'Zug' : 'Züge'}`, 'große Zahl = Züge des Wegs');
  assert.ok(seite.unter.includes(`${Z(a.gespraeche)} Gespr`) && seite.unter.includes(`${Z(a.nachrichten)} Nachricht`), seite.unter);
  const tage = [...a.davor.jeTag.map((x) => ({ ...x, vorw: true })), ...a.jeTag];
  assert.deepEqual(seite.balken.map(([k, , vorw]) => [k, vorw]), tage.map((x) => [x.tag, !!x.vorw]), '14 Balken: 7 Tage davor grau, dann der Zeitraum');
  for (const [k, titel] of seite.balken) { const x = tage.find((y) => y.tag === k); assert.ok(titel.includes(`: ${Z(x.zuege)} Z`) && (!x.fehler || titel.includes(`${Z(x.fehler)} Fehler`)), `${k}: ${titel}`); }
  assert.ok(seite.rueck.startsWith(Z(a.rueckfragen.erlaubt)), seite.rueck);
  assert.equal(seite.usd, a.verbrauch.usd === null ? '–' : `${a.verbrauch.usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}USD`);
  assert.equal(seite.quote, `${Z(a.zuegeMitFehler)} von ${Z(a.zuege)} ${a.zuege === 1 ? 'Zug' : 'Zügen'} mit Fehler`);
  // Balken von vorgestern antippen: darunter die Gespräche des Tages wie im Weg; ein Gespräch antippen öffnet es im Chat
  const vorgestern = tage.find((x) => x.gespraeche.some((y) => y.id === g1));
  await js(`document.querySelector('.vl-ag-balken[data-tag=${J(vorgestern.tag)}]').click()`);
  await bis(`document.querySelector('.vl-ag-balken.vl-ag-an') && document.querySelectorAll('.vl-ag-tg').length`, 'Gespräche des Tages');
  assert.deepEqual(await js(`[...document.querySelectorAll('.vl-ag-tg')].map((x) => [x.dataset.gespraech, x.querySelector('b').textContent, x.querySelector('small').textContent.replace(/^\\d+:\\d+ · /, '')])`),
    vorgestern.gespraeche.map((y) => [y.id, y.titel, `${Z(y.zuege)} ${y.zuege === 1 ? 'Zug' : 'Züge'}${y.fehler ? ` · ${Z(y.fehler)} Fehler` : ''}`]));
  await js(`document.querySelector(${J(`.vl-ag-tg[data-gespraech="${g1}"]`)}).click()`);
  await bis(`document.querySelector('.vl-ag-seite').hidden && localStorage.getItem('agent-gespraech') === ${J(g1)} && document.querySelector('.agk-verlauf').textContent.includes('Prüfgespräch Lüfter Nachricht 2')`, 'Gespräch im Chat offen');
  // Lernen: Übernehmen und Zurücknehmen; der Punkt folgt der Zahl offener Vorschläge
  await js(`document.querySelector('.vl-ag-auswertung').click()`); await bis(`document.querySelectorAll('.vl-ag-vk').length === 2`, 'wieder Lernen');
  await js(`document.querySelector('.vl-ag-vk[data-vorschlag-id="e-pruefr1"] [data-entscheidung="uebernehmen"]').click()`);
  await bis(`document.querySelectorAll('.vl-ag-vk').length === 1 && document.querySelector('.vl-ag-ueb[data-vorschlag-id="e-pruefr1"]')`, 'Regel bei Übernommen');
  assert.equal(await status('e-pruefr1'), 'uebernommen');
  assert.equal(await js(`document.querySelector('[data-seite="lernen"]').textContent`), 'Lernen1');
  await js(`document.querySelector('.vl-ag-ueb[data-vorschlag-id="e-pruefr1"] [data-entscheidung="zuruecknehmen"]').click()`);
  await bis(`document.querySelectorAll('.vl-ag-vk').length === 2`, 'zurückgenommen: wieder offen');
  assert.equal(await status('e-pruefr1'), 'offen');
  // Beleg antippen öffnet sein Gespräch
  await js(`document.querySelector('.vl-ag-vk[data-vorschlag-id="e-pruefk1"] .vl-ag-beleg').click()`);
  await bis(`document.querySelector('.vl-ag-seite').hidden && localStorage.getItem('agent-gespraech') === ${J(g2)}`, 'Beleg öffnet das Gespräch');
  // Beide verwerfen: kein Punkt mehr; der verworfene Knopf steht unter „Alle anzeigen“ bei Verworfen
  await js(`document.querySelector('.vl-ag-auswertung').click()`); await bis(`document.querySelectorAll('.vl-ag-vk').length === 2`, 'Lernen');
  for (const id of ['e-pruefr1', 'e-pruefk1']) { await js(`document.querySelector('.vl-ag-vk[data-vorschlag-id="${id}"] [data-entscheidung="verwerfen"]').click()`); await bis(`!document.querySelector('.vl-ag-vk[data-vorschlag-id="${id}"]')`, `${id} verworfen`); }
  await js(`document.querySelector('[data-ueb-alle]').click()`); await bis(`document.querySelectorAll('.vl-ag-ueb').length === 3`, 'Alle anzeigen: Übernommen und Verworfen');
  await js(`document.querySelector('[data-zurueck]').click()`);
  await bis(`document.querySelector('.vl-ag-seite').hidden && !document.querySelector('.vl-ag-auswertung.vl-ag-hat')`, 'kein Punkt ohne offene Vorschläge');
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});

test('Werkzeuge live (Entwurf A „Leiste“): Leiste, Karte mit echtem Klick, Auftrag an die offene App; mit Lager: neue Zeile markiert, auch wenn die Gruppe sie ausblendet', { skip: ohneChrome, timeout: 90000 }, async () => {
  // Unabhängig vom Zustand der Tests davor (Vorlage 0.6.1, Fund 9): frisch geladen, der Teil mit dem Lager nur mit dem Bereich (Muster F-179)
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Seite bereit');
  const m = spawn(process.execPath, [join(wurzel, 'werkzeuge', 'engine-mcp.mjs')], { cwd: wurzel, env: { PATH: process.env.PATH, HOME: process.env.HOME, ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise'), T3CODE_THREAD_ID: 'faden-ui' }, stdio: ['pipe', 'pipe', 'ignore'] });
  let rest = '', n = 0; const ant = new Map();
  m.stdout.setEncoding('utf8').on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const z = JSON.parse(rest.slice(0, i)); rest = rest.slice(i + 1); ant.get(z.id)?.(z); } });
  const rpc = (method, params = {}) => new Promise((ok) => { const id = ++n; ant.set(id, ok); m.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const rufe = async (name, args) => JSON.parse((await rpc('tools/call', { name, arguments: args })).result.content[0].text);
  const zeige = (id) => js(`(async () => { const e = await import('/app/engine.js'); await e.zeigeBereich(${JSON.stringify(id)}); return true; })()`);
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'codex-mcp-client' } });
    const vorher = fehler.length;
    // 1 · in jeder Engine: ein Befehl erscheint in der Leiste mit wer und Ergebnis
    const w = await rufe('werkstatt_melden', { id: 'ui-probe', text: 'Schritt aus dem Test' });
    assert.equal(w.ok, true, JSON.stringify(w));
    await bis(`document.querySelector('#ak-leiste .ak-unten')?.textContent.includes('meldet in der Werkstatt: Schritt aus dem Test')`, 'Leiste zeigt die Aktion');
    await bis(`document.querySelector('#ak-leiste .ak-unten')?.textContent.includes('Codex') && !!document.querySelector('#ak-leiste .ak-unten .ak-erg.ak-ok')`, 'wer und Ergebnis');
    // 2 · Auftrag an die offene App (ansicht_oeffnen): die Seite führt aus und antwortet
    if (zweiter) {
      const a = await rufe('ansicht_oeffnen', { bereich: zweiter.id });
      assert.equal(a.ok, true, JSON.stringify(a)); await bis(`document.body.dataset.bereich === ${JSON.stringify(zweiter.id)}`, 'die App hat den Bereich gewechselt');
    }
    // 3 · Riskantes: Karte über der Leiste, echter Klick auf „Ablehnen“; mit offenem Agent-Chat in derselben Ecke liegt die Karte darüber und nimmt den Klick
    await js(`(async () => { if (!document.querySelector('.agk:not([hidden])')) document.querySelector('.agk-knopf')?.click(); return true; })()`);
    const lauf = rufe('engine_neustarten', {});
    await bis(`!!document.querySelector('#ak-karten .ak-karte [data-nein]')`, 'Karte im Fenster');
    assert.match(await js(`document.querySelector('#ak-karten .ak-karte').textContent`), /startet die Engine neu/i);
    await echterKlick('#ak-karten [data-nein]');
    const e = await Promise.race([lauf, warte(20000).then(() => ({ zeit: 'keine Antwort 20 s nach dem Klick' }))]);
    assert.deepEqual([e.ok, e.abgelehnt], [false, true]);
    await bis(`!document.querySelector('#ak-karten')`, 'Karte weg');
    await js(`document.querySelector('.agk-zu, .agk [data-zu]')?.click(), true`);
    // 4 · mit Lager: neue Zeile, die die gewählte Ansicht ausblendet („Alle Kurse“, sonst eine Suche): der Bereich macht sie sichtbar und markiert sie (Fund 8)
    if (mitLager) {
      await zeige('lager'); await bis(`document.body.dataset.bereich === 'lager'`, 'Lager offen');
      const lernen = await js(`(() => { const k = document.querySelector('#links [data-g="lernen"]'); if (k) { k.click(); return true; } const f = document.getElementById('l-suchfeld'); if (f) { f.value = 'zzz-nichts'; f.dispatchEvent(new Event('input')); } return false; })()`);
      await warte(300);
      const r = await rufe('lager_neu', { titel: 'Werkzeug Probe' });
      assert.equal(r.ok, true, JSON.stringify(r));
      await bis(`!!document.querySelector('#mitte .ak-neu[data-id=${JSON.stringify(r.eintrag.id).replace(/"/g, '\\"')}]')`, `neue Zeile sichtbar und markiert (vorher ${lernen ? '„Alle Kurse“' : 'Suche'})`);
    }
    // 5 · aufklappen: die letzten Aktionen als Liste
    await echterKlick('#ak-leiste .ak-auf');
    await bis(`document.querySelectorAll('#ak-leiste .ak-liste .ak-z').length >= 2`, 'Liste der letzten Aktionen');
    assert.deepEqual(fehler.slice(vorher), [], 'keine Fehler in der Seite');
  } finally { m.kill(); }
});

test('Chrome ohne Fenster wird mit der Leiste „Netz ruhig“: --virtual-time-budget endet nach dem Budget, nicht nach 60 s (Vorlage 0.6.1, Fund 2)', { skip: ohneChrome, timeout: 60000 }, async () => {
  // Vorher hielt der Strom der Leiste eine Verbindung immer offen: Chrome wartete bis zu seiner Grenze (60 s, WorldWideWebEngine) und gab eine leere Seite.
  // Grenze 20 s: das Achtfache des Budgets (2,5 s) für den Start von Chrome unter Last, weit unter den 60 s des Fehlers
  const profil = join(tmp, 'chrome-budget'); mkdirSync(profil);
  const t0 = Date.now();
  const k = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--disable-extensions', `--user-data-dir=${profil}`, '--virtual-time-budget=2500', '--dump-dom', `${basis}/app/?bereich=${erster.id}`], { stdio: ['ignore', 'pipe', 'ignore'] });
  let dom = ''; k.stdout.setEncoding('utf8').on('data', (d) => { dom += d; });
  const ende = await Promise.race([once(k, 'exit').then(() => 'ende'), warte(20000).then(() => 'zeit')]);
  if (ende === 'zeit') k.kill('SIGKILL');
  assert.equal(ende, 'ende', `Chrome endet nicht innerhalb von 20 s (${Math.round((Date.now() - t0) / 1000)} s)`);
  assert.match(dom, /class="pg[ "]/, 'die Seite ist gezeichnet (Bereiche unten)');
});

test('Leiste abschaltbar für Prüfungen, die Anfragen zählen: mit ?leiste=aus fragt die Seite nichts nach Aktionen (Vorlage 0.6.2)', { skip: ohneChrome, timeout: 30000 }, async () => {
  const urls = [], hoeren = (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent') urls.push(m.params.request.url); };
  ws.addEventListener('message', hoeren); await sende('Network.enable');
  try {
    await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}&leiste=aus` }); await bis('window.engineBereit', 'Seite bereit');
    await warte(4500);   // mehr als zweimal der Takt der Leiste (2 s): ohne den Schalter kämen hier mindestens zwei Fragen nach dem Stand
    assert.deepEqual(urls.filter((u) => u.includes('/api/app/aktionen')), [], 'keine Anfrage der Leiste');
    urls.length = 0;
    await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bis('window.engineBereit', 'Seite bereit');
    // Gegenprobe: auf die zweite Frage selbst warten, höchstens 15 s. Der falsche Fall (keine Fragen) erreicht zwei nie; 15 s sind sieben Takte der Leiste
    // (2 s). Bis 16.12.2026 stand hier fest 4,5 s: Bei Rechnerlast 12,7 auf 8 Kernen (Colab) kamen in der Zeit weniger als zwei Fragen.
    const fragen = () => urls.filter((u) => u.includes('/api/app/aktionen/stand')).length;
    for (let i = 0; i < 150 && fragen() < 2; i++) await warte(100);
    assert.ok(fragen() >= 2, 'ohne Schalter fragt sie (Gegenprobe)');
  } finally { ws.removeEventListener('message', hoeren); await sende('Network.disable'); }
});

test('Kopfleiste in der Mac-App rückt hinter die Fensterknöpfe (F-039), der Inspektor der Assets scrollt statt zu schrumpfen (F-016)', { skip: ohneChrome, timeout: 60000 }, async () => {
  // F-039: design-apple.css „html[data-design] .top { padding: 0 14px }“ ist gleich stark wie engine.css „html.in-app .top { padding-left: 84px }“ und
  // lädt später; der Titel lag bei 14 px unter den Fensterknöpfen (18 bis 70 px). F-016: .ins ist eine Flex-Spalte mit overflow: auto, ihre Kinder
  // schrumpften (gemessen: Beschreibung 0 px statt 54 px). Ohne die Regeln in vorlage.css ist dieser Test rot.
  await sende('Page.addScriptToEvaluateOnNewDocument', { source: 'window.webkit = { messageHandlers: { engine: { postMessage() {} } } };' });   // wie in der Mac-App; als letzter Test, gilt für alle folgenden Seiten
  await sende('Emulation.setDeviceMetricsOverride', { width: 1440, height: 560, deviceScaleFactor: 1, mobile: false });   // niedriges Fenster: der Inspektor hat mehr Inhalt als Platz
  await sende('Page.navigate', { url: `${basis}/app/?bereich=${mitAssets ? 'assets' : erster.id}` });   // der Inspektor (F-016) steckt in Assets; ohne sie nur die Kopfleiste
  await bis(`window.engineBereit && document.documentElement.classList.contains('in-app')${mitAssets ? ` && document.querySelector('.bib-kl')` : ''}`, 'Seite in der nachgestellten App');

  // F-039 · Kopfleiste: 84 px Platz für die Fensterknöpfe, in der Bildvorschau (eigene, gemalte Knöpfe) nicht
  assert.equal(await js(`getComputedStyle(document.getElementById('top')).paddingLeft`), '84px', 'Titel beginnt hinter den Fensterknöpfen');
  await js(`document.documentElement.classList.add('vorschau')`);
  assert.notEqual(await js(`getComputedStyle(document.getElementById('top')).paddingLeft`), '84px', 'Bildvorschau malt ihre Knöpfe selbst');
  await js(`document.documentElement.classList.remove('vorschau')`);

  // F-016 · Inspektor: kein Kind kleiner als sein Inhalt, stattdessen scrollt die Spalte
  if (mitAssets) {
    await js(`document.querySelector('.bib-kl').click()`);
    await bis(`document.querySelector('#rechts .ins.bib-ins') && document.querySelector('#rechts .ins.bib-ins').children.length > 3`, 'Einzelheiten eines Assets offen');
    await warte(500);
    const ins = await js(`(() => { const i = document.querySelector('#rechts .ins.bib-ins');
      const gedrueckt = [...i.children].filter((k) => getComputedStyle(k).position !== 'absolute' && k.scrollHeight - k.getBoundingClientRect().height > 1)
        .map((k) => ({ was: k.className || k.tagName, hoch: Math.round(k.getBoundingClientRect().height), inhalt: k.scrollHeight }));
      return { hoehe: i.clientHeight, inhalt: i.scrollHeight, gedrueckt }; })()`);
    assert.ok(ins.inhalt > ins.hoehe, `Probe gilt nur, wenn der Inhalt höher ist als der Inspektor (${ins.inhalt} > ${ins.hoehe} px)`);
    assert.deepEqual(ins.gedrueckt, [], 'kein Bild und keine Zeile zusammengedrückt, der Inspektor scrollt');
  }
  assert.deepEqual(fehler, [], 'keine Fehler in der Seite');
});


//Ein Gespräch geht über ein Blatt in den Papierkorb. Blatt und Schleier liegen über
// dem schwebenden Chat (.agk 160); bei 1000 × 700 lag der Knopf „In den Papierkorb“ sonst unter dem Chat. Geklickt wird wie mit der Maus (echterKlick).
test('Agent-Chat in Chrome: Gespräch in den Papierkorb über ein Blatt über dem Chat (kein Dialog des Browsers), Abbrechen lässt es liegen', { skip: ohneChrome, timeout: 60000 }, async () => {
  const AG = join(tmp, 'agent'), id = randomUUID(), vorher = fehler.length, dialoge = [], zeit = Date.now() - 30 * 86400e3; mkdirSync(AG, { recursive: true });
  // Vor 30 Tagen: zählt in keiner Auswertung der übrigen Tests mit
  writeFileSync(join(AG, `${id}.json`), JSON.stringify({ id, titel: 'Probegespräch Papierkorb', zeit, modus: 'fragen', modell: 'sonnet', denken: '', sitzung: null, immer: [],
    verlauf: [{ typ: 'ich', text: 'Hallo', zeit }, { typ: 'text', text: 'Hallo zurück', zeit: zeit + 100 }, { typ: 'fertig', dauer: 100, kosten: 0, zeit: zeit + 200 }] }));
  const hoeren = (e) => { const m = JSON.parse(e.data); if (m.method === 'Page.javascriptDialogOpening') { dialoge.push(m.params); sende('Page.handleJavaScriptDialog', { accept: false }); } };
  ws.addEventListener('message', hoeren);
  try {
    await sende('Emulation.setDeviceMetricsOverride', { width: 1000, height: 700, deviceScaleFactor: 1, mobile: false });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=lager` }); await bis('window.engineBereit', 'Oberfläche bereit');
    await js(`localStorage.setItem('agent-offen', '1')`); await sende('Page.reload'); await bis(`window.engineBereit && document.querySelector('.agk:not([hidden])')`, 'Chat offen');
    // Liste frisch öffnen: leeren und verstecken, dann warten, bis sie sichtbar mit dem Gespräch dasteht (sonst träfe der Klick die alte, versteckte Liste).
    // Die Liste scrollt (max-height 45 %); mit den Gesprächen der übrigen Tests steht das alte Probegespräch unten, darum vor dem Klick ins Bild holen.
    const wegKnopf = `.agk-gespraeche:not([hidden]) [data-weg="${id}"]`, liste = async () => {
      await js(`(() => { const b = document.querySelector('.agk-gespraeche'); b.hidden = true; b.innerHTML = ''; document.querySelector('.agk-liste').click(); })()`);
      await bis(`document.querySelector('${wegKnopf}')`, 'Gespräch in der Liste');
      await js(`document.querySelector('${wegKnopf}').scrollIntoView({ block: 'nearest' })`);
    };
    await liste(); await echterKlick(wegKnopf);
    await bis(`document.querySelector('.web-blatt.vl-blatt')`, 'Blatt statt confirm');
    assert.match(await js(`document.querySelector('.web-blatt').textContent`), /„Probegespräch Papierkorb“ in den Papierkorb\?[\s\S]*Abbrechen[\s\S]*In den Papierkorb/);
    const oben = await js(`(() => { const z = (s) => +getComputedStyle(document.querySelector(s)).zIndex, r = document.querySelector('.agk').getBoundingClientRect();
      return { blatt: z('.web-blatt') > z('.agk'), schleier: z('.web-schleier') > z('.agk'), chatZugedeckt: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.classList.contains('web-schleier') }; })()`);
    assert.deepEqual(oben, { blatt: true, schleier: true, chatZugedeckt: true }, 'Blatt und Schleier liegen über dem schwebenden Chat');
    await echterKlick('.web-blatt [data-zu]'); await bis(`!document.querySelector('.web-blatt, .web-schleier')`, 'Abbrechen schließt das Blatt');
    assert.ok(readdirSync(AG).includes(`${id}.json`), 'nach „Abbrechen“ bleibt das Gespräch liegen');
    await liste(); await echterKlick(wegKnopf); await bis(`document.querySelector('.web-blatt [data-ok]')`, 'Blatt wieder offen');
    await echterKlick('.web-blatt [data-ok]');
    await bis(`!document.querySelector('.web-blatt') && !document.querySelector('${wegKnopf}') && !document.querySelector('.agk-gespraeche').hidden`, 'In den Papierkorb: Blatt zu, Liste ohne das Gespräch');
    assert.ok(!readdirSync(AG).includes(`${id}.json`), 'Verlauf liegt nicht mehr bei den Gesprächen');
    assert.deepEqual(dialoge, [], 'kein Dialog des Browsers (Regel 12)'); assert.deepEqual(fehler.slice(vorher), [], 'keine Fehler in der Seite');
  } finally {
    ws.removeEventListener('message', hoeren);
    await sende('Emulation.clearDeviceMetricsOverride');
  }
});

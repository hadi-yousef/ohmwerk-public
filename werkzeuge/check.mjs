// Pflichtprüfung vor jedem Commit. Muss grün sein, sonst wird nicht committet. Prüft:
//  1. Syntax aller Skripte (Server, Werkzeuge, Oberfläche)
//  2. engine.json: Name, Bereiche, zu jedem Bereich gibt es public/bereiche/<id>.js und sein Symbol in public/symbole.js
//  2c. Befehle (Vorlage 0.6.1): Jedes Skript in werkzeuge/, das ein Agent laut AGENTS.md, docs/BEFEHLE.md oder agent.zusatz ruft, ist ein Werkzeug (befehl)
//     oder steht mit Grund in aktionen.keinWerkzeug (befehleAbdeckung in werkzeuge/check-regeln.mjs).
//  2b. Werkzeuge (Vorlage 0.6.0): Jeder Weg des Servers ist ein Werkzeug oder steht mit Grund in engine.json → aktionen.keinWerkzeug
//     (Suche im Code: wegeAbdeckung in werkzeuge/check-regeln.mjs; dazu notiert der Web-Server in Probelauf und Tests jeden Weg, der etwas tat und im
//     Verzeichnis fehlt: ENGINE_WEGE_PROTOKOLL). Einträge in aktionen.eigene müssen gültig sein (werkzeuge/aktionen.mjs).
//  3. Regel „Systemaufrufe nur in werkzeuge/plattform.mjs“ (open, ps, pkill, osascript, feste /Applications-Pfade …)
//  4. Probelauf: Server auf freiem Port mit eigenen Testordnern starten, Schnittstellen abfragen (auch Lernen, Aufbauten, three.js, Einstellungen),
//     fremde Herkunft muss abgewiesen werden
//  5. Tests in tests/ (node --test, ohne geerbtes NODE_TEST_CONTEXT). Mindestens ein Test muss bestehen. Übersprungene Tests (ohne Chrome, Python …)
//     stehen mit Zahl und Namen in der Ausgabe („N bestanden, M übersprungen: …“); rot werden sie nur mit engine.json → pflicht.uebersprungenRot: true
//     (Auswertung in werkzeuge/check-tests.mjs)
// 6. Geratene Zahlen: Texte wie „ca. 5 s“ oder „rund 2 GB“ in public/bereiche/*.js und werkzeuge/*.mjs sind ein Fehler;
// jede Zahl zu Zeit, Dauer, Größe oder Kosten braucht eine Messung oder eine Rechnung. Kommentare zählen nicht.
//  7. Die erfundenen Beispiele (beispiele/) und das Symbol (app/icon.swift, Stimmgabel) gibt es oben nur in der Referenz-Engine: Eine neue
//     ein eigenes Symbol gewählt hat (zuerst Entwürfe als Bilder; ohne Datei bekommt die App das Standard-Symbol). Ebenso public/favicon.png
//     F-043; vorher sah die Regel nur app/icon.swift, und neue Engines zeigten im Tab weiter die Stimmgabel)
//  8. Eine neue Engine trägt eigenen Namen, eigenen Zweck und eigenen Port in engine.json ein. Die Referenz-Engine erkennt diese Prüfung an
//nicht am Namen: Vorher hielt sich jede Kopie,
//  9. Die Mac-Hülle übersetzt (swiftc -typecheck über app/Sources/Engine/*.swift; ohne swiftc oder Hülle übersprungen);
//     9b. das Bau-Skript app/bauen.sh läuft (sh -n und Probelauf mit Ersatz-Programmen in einer Temp-Kopie, ohne Bau; Vorlage 0.6.2)
// Bei Rot liegt die ganze Ausgabe (auch der Tests) in ausgabe/check-letzter-fehler.log: Ein roter Lauf lässt sich oft nicht wiederholen, und die
// Fehlerzeile wäre sonst weg.
// Rechnerlast: Zu Beginn und bei Rot steht das 1-Minuten-Mittel aus os.loadavg() mit der Zahl der Kerne und der Testdateien zugleich im Protokoll und in
// ausgabe/check-letzter-fehler.log. Nur die gemessene Zahl, kein Urteil: Ob ein roter Test an der Last lag, zeigt erst ein Vergleich. Windows kennt
// das Mittel nicht (os.loadavg gibt dort 0), dann steht „nicht gemessen“ da.
// Eigene Regeln deiner Engine hängst du als weitere Schritte an. Jede Regel muss scheitern können (Test mit absichtlichem Fehler).
import { anlegen, auswerten } from './wege-protokoll.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ende } from './beenden.mjs';
import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer
import { WURZEL } from './stand.mjs';
import { testAuswerten, testUmgebung } from './check-tests.mjs';
import { stimmgabelImTab, stimmgabelInApp } from './symbol.mjs';
import { agentListen, bauSkriptProbe, befehleAbdeckung, huelleUebersetzt, referenzErkennen, referenzReste, systemVerstoss, wegeAbdeckung } from './check-regeln.mjs';
import { aktionen } from './aktionen.mjs';
import { probeUmgebung, pflichtTestDateien } from './check-erweiterungen.mjs';
import { pruefAufruf, serverBeenden } from '../tests/server-ende.mjs';
import { freierPort } from '../tests/freier-port.mjs';

let fehler = 0; const protokoll = [];
const ok = (t) => { protokoll.push(`✓ ${t}`); console.log(`✓ ${t}`); }, schlecht = (t) => { fehler++; protokoll.push(`✗ ${t}`); console.log(`✗ ${t}`); };
// Testdateien zugleich: ENGINE_TEST_PARALLEL zuerst, sonst die Hälfte der Kerne, aufgerundet. Node nimmt ohne Angabe Kerne − 1, und jede
// Testdatei startet mehrere Prozesse (Wächter, Web-Server, Dienst, Ersatz-Agenten, Chrome). Gemessen am 20.11.2026 an der Vorlage und einer frischen Engine
// (15 Kerne, je 368 Tests, docs/messungen/testparallel-2026-11-20 im Baukasten): 8 zugleich gleich schnell wie Node (69,9 und 72,7 s gegen 67,7 und
// 70,7 s; frische Engine 68,7 gegen 73,1 s), höchstes 1-Minuten-Mittel niedriger (6,45 und 7,36 gegen 10,36 und 10,29; frisch 8,21 gegen 11,16);
// 5 zugleich 31 % langsamer, 3 zugleich doppelt so lang. Andere Zahlen von Kernen sind nicht gemessen.
const KERNE = availableParallelism(), VORGABE_PARALLEL = Math.max(1, Math.ceil(KERNE / 2));
const PARALLEL = Number(process.env.ENGINE_TEST_PARALLEL) > 0 ? Math.floor(Number(process.env.ENGINE_TEST_PARALLEL)) : VORGABE_PARALLEL;
const PARALLEL_QUELLE = Number(process.env.ENGINE_TEST_PARALLEL) > 0 ? 'ENGINE_TEST_PARALLEL' : 'Hälfte der Kerne';
const last = () => `Rechnerlast (1-Minuten-Mittel): ${process.platform === 'win32' ? 'nicht gemessen (Windows)' : loadavg()[0].toFixed(2)}, ${KERNE} Kerne, ${PARALLEL} Testdateien zugleich (${PARALLEL_QUELLE})`;
const info = (t) => { protokoll.push(`ℹ ${t}`); console.log(`ℹ ${t}`); };
info(`${last()} beim Start`);
const dateien = (d, re) => (existsSync(join(WURZEL, d)) ? readdirSync(join(WURZEL, d)).filter((f) => re.test(f)).map((f) => join(d, f)) : []);

// 1. Syntax
const skripte = ['server.mjs', ...dateien('werkzeuge', /\.mjs$/), ...dateien('public', /\.js$/), ...dateien('public/bereiche', /\.js$/), ...dateien('public/bausteine', /\.js$/), ...dateien('public/ke', /\.js$/), ...dateien('3d/werkzeuge', /\.mjs$/), ...dateien('tests', /\.mjs$/)];
const kaputt = skripte.filter((f) => spawnSync(process.execPath, ['--check', join(WURZEL, f)], { encoding: 'utf8' }).status !== 0);
kaputt.length ? schlecht(`Syntax: ${kaputt.join(', ')}`) : ok(`Syntax: ${skripte.length} Skripte`);

// 2. engine.json
let e;
try {
  e = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8'));
  const fehlt = (e.bereiche ?? []).filter((b) => !existsSync(join(WURZEL, 'public', 'bereiche', `${b.id}.js`))).map((b) => b.id);
  const symbole = readFileSync(join(WURZEL, 'public', 'symbole.js'), 'utf8'), ohneSymbol = (e.bereiche ?? []).filter((b) => !symbole.includes(`"${b.symbol}":`)).map((b) => `${b.id} (${b.symbol})`);
  if (!e.name || !e.bereiche?.length) schlecht('engine.json: name und bereiche fehlen');
  else if (fehlt.length) schlecht(`engine.json: Bereich ohne Datei: ${fehlt.join(', ')}`);
  else if (!e.bereiche.some((b) => b.id === 'agenten')) schlecht('engine.json: Bereich „agenten“ ist Pflicht');
  else if (ohneSymbol.length) schlecht(`engine.json: Symbol fehlt in public/symbole.js: ${ohneSymbol.join(', ')}`);
  else if (agentListen(e).length) schlecht(`engine.json: ${agentListen(e).join('; ')}`);
  else ok(`engine.json: ${e.bereiche.length} Bereiche`);
} catch (x) { schlecht(`engine.json: ${x.message}`); }

// 2b. Werkzeuge: jeder Weg ein Werkzeug oder mit Grund ohne (Vorlage 0.6.0)
try {
  const V = aktionen(WURZEL), luecken = wegeAbdeckung(WURZEL, V, { ordner: Array.isArray(e?.pflicht?.wegeOrdner) ? e.pflicht.wegeOrdner : [] });
  if (V.fehler.length) schlecht(`engine.json → aktionen: ${V.fehler.join('; ')}`);
  else if (luecken.length) schlecht(`Wege ohne Werkzeug (engine.json → aktionen.eigene) und ohne Grund (aktionen.keinWerkzeug): ${luecken.map((l) => `${l.weg} (${l.datei})`).join(', ')}`);
  else ok(`Werkzeuge: ${V.angebot.length} für Agenten, jeder Weg im Verzeichnis`);
  // 2c (Vorlage 0.6.1): Befehle, die ein Agent laut Anleitung ruft
  const befehle = befehleAbdeckung(WURZEL, V);
  befehle.length ? schlecht(`Befehle aus der Anleitung ohne Werkzeug (aktionen.eigene mit befehl) und ohne Grund (aktionen.keinWerkzeug mit befehl): ${befehle.map((b) => `${b.skript} (${b.datei})`).join(', ')}`)
    : ok(`Werkzeuge: jeder Befehl aus der Anleitung ist ein Werkzeug oder mit Grund ohne`);
} catch (x) { schlecht(`Werkzeuge: ${x.message}`); }

// 3. Systemaufrufe nur in plattform.mjs
// Muster in werkzeuge/check-regeln.mjs (mit Test; seit F-118 auch execFile)
const verstoss = skripte.filter((f) => systemVerstoss(f, readFileSync(join(WURZEL, f), 'utf8')));
verstoss.length ? schlecht(`Systemaufrufe außerhalb von plattform.mjs: ${verstoss.join(', ')}`) : ok('Systemaufrufe nur in plattform.mjs');

// 4. Probelauf des Servers mit eigenen Testordnern (nichts Echtes wird berührt; jeder Datenort aus werkzeuge/ ist umgelenkt, Test in tests/check-regeln.test.mjs, F-128)
if (!e) abschluss();
const MIT_3D_RENDER = (Array.isArray(e.bereiche) && e.bereiche.some(b => b?.id === 'render'));
const pflicht = e.pflicht ?? {};
const tmp = mkdtempSync(join(tmpdir(), 'engine-check-'));
const wegeOrdner = mkdtempSync(join(tmpdir(), 'engine-check-wege-'));
const WEGE_DATEI = join(wegeOrdner, 'wege.txt');   // Wege, die im Probelauf und in den Tests etwas taten und im Verzeichnis fehlen (2b)
// Port vom System wie in den Tests: Gewürfelt aus 3190–3239 trafen sich gleichzeitige Prüfungen (die drei Kopien in tests/neue-engine.test.mjs des
// Baukastens) mit 1 − 50·49·48/50³ ≈ 5,9 % auf demselben Port
const port = await freierPort();
// eine erfundene 3D-Arbeit mit fertiger Skizze, damit die Prüfung „fremde Seite darf keine Stufe starten“ an einer echten Arbeit scheitern kann
mkdirSync(join(tmp, 'aufnahmen', 'probe', 'film', 'stufen', 'skizze'), { recursive: true }); writeFileSync(join(tmp, 'aufnahmen', 'probe', 'film', 'stufen', 'skizze', 'stufe.json'), JSON.stringify({ zustand: 'fertig', befehl: 'npm run 3d -- stufe --skript welt.py --id probe skizze' }));
let env, testDateien;
try {
  anlegen(WEGE_DATEI);
  testDateien = pflichtTestDateien(WURZEL, MIT_3D_RENDER, pflicht.testOrdner);
  env = probeUmgebung(tmp, port, WURZEL, pflicht.probeUmgebung, pflicht.probeNamen);
} catch (x) {
  rmSync(tmp, { recursive: true, force: true });
  rmSync(wegeOrdner, { recursive: true, force: true });
  schlecht(`Probelauf vorbereiten: ${x.message}`);
  abschluss();
}
const s = spawn(process.execPath, [join(WURZEL, 'server.mjs')], { cwd: WURZEL, env: { ...process.env, ...env, ENGINE_WEGE_PROTOKOLL: WEGE_DATEI }, stdio: ['ignore', 'pipe', 'pipe'] });   // Codex als Ersatz: kein echtes Codex im Probelauf
try {
  const basis = `http://localhost:${port}`;
  for (let i = 0; i < 50; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const pruefe = async (pfad, bed, was, opt) => { try { const r = await fetch(basis + pfad, opt); (await bed(r)) ? ok(was) : schlecht(`${was} (HTTP ${r.status})`); } catch (x) { schlecht(`${was}: ${x.message}`); } };
  await pruefe('/api/engine', async (r) => r.ok && (await r.json()).bereiche?.length > 0, 'Schnittstelle /api/engine');
  await pruefe('/app/', async (r) => r.ok && (await r.text()).includes('engine.js'), 'Oberfläche /app/');
  await pruefe('/api/app/agenten?zahl=1', async (r) => r.ok && 'braucht' in (await r.json()), 'Agenten-Wand');
  await pruefe('/api/app/werkstatt', async (r) => r.ok && Array.isArray((await r.json()).staende), 'Werkstatt');
  await pruefe('/api/app/agent', async (r) => { const d = await r.json(); return r.ok && 'verfuegbar' in d && !!d.vorgabe?.modell && Array.isArray(d.modelle?.claude); }, 'Agent-Chat (mit Vorgabe für neue Gespräche)');
  await pruefe('/api/app/agent/neu', async (r) => r.status === 403, 'fremde Seite darf den Agenten nicht steuern', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
  // Die Gegenprobe braucht eine vorhandene Datei neben dem Ausgabeordner des Probeservers.
  mkdirSync(join(tmp, 'daten', 'ausgabe'), { recursive: true });
  writeFileSync(join(tmp, 'daten', 'engine.json'), '{}');
  await pruefe('/datei/ausgabe/..%2Fengine.json', async (r) => r.status === 404, 'Dateiserver bleibt in ausgabe/');
  await pruefe('/api/app/lager', async (r) => r.ok && Array.isArray((await r.json()).eintraege), 'Lager');
  await pruefe('/api/app/assets', async (r) => r.ok && Array.isArray((await r.json()).assets), 'Assets');
  await pruefe('/api/app/lager/neu', async (r) => r.status === 403, 'fremde Seite darf nichts ins Lager legen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{"titel":"x"}' });
  await pruefe('/api/app/assets/oeffnen', async (r) => r.status === 403, 'fremde Seite darf nichts öffnen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
  await pruefe('/datei/assets/b/..%2F..%2Fengine.json', async (r) => r.status === 404, 'Dateiserver bleibt in den Assets');
  await pruefe('/datei/modelle/..%2F..%2Fengine.json', async (r) => r.status === 404, 'Dateiserver bleibt in bauteile/modelle');
  await pruefe('/api/app/education', async (r) => r.ok && Array.isArray((await r.json()).kurse), 'Lernen (Kurse)');
  await pruefe('/api/app/notizbuecher', async (r) => r.ok && Array.isArray((await r.json()).buecher), 'Notizbücher');
  await pruefe('/api/app/notizbuecher/neu', async (r) => r.status === 403, 'fremde Seite darf kein Notizbuch anlegen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{"titel":"x"}' });
  await pruefe('/datei/ausgabe/aufbauten/index.json', async (r) => r.ok && Array.isArray((await r.json()).aufbauten), 'Aufbauten');
  await pruefe('/three/build/three.module.js', async (r) => r.ok && (await r.text()).includes('Three.js Authors'), 'three.js für die 3D-Bühne');
  const mitTab = existsSync(join(WURZEL, 'public', 'favicon.png'));   // ohne Datei: 204, der Browser-Tab zeigt sein Standard-Symbol (F-043)
  await pruefe('/app/favicon.png', async (r) => (mitTab ? r.status === 200 && r.headers.get('content-type') === 'image/png' : r.status === 204), mitTab ? 'Symbol der Seite (favicon.png, sonst 404 im Browser)' : 'Symbol der Seite: keins gewählt, Standard-Symbol des Browsers (204 statt 404)');
  await pruefe('/app/ke/assets-buehne.js', async (r) => r.ok, 'Bühne der Assets');
  await pruefe('/app/ke/spalten-ziehen.js', async (r) => r.ok && (await r.text()).includes('export function spaltenGriff'), 'Spalten ziehen (engine.js lädt es, ohne die Datei startet die Oberfläche nicht)');
  await pruefe('/api/app/einstellungen', async (r) => { const d = await r.json(); return r.ok && !!d.agent?.vorgabe?.modell && !!d.werkzeuge; }, 'Einstellungen');
  await pruefe('/api/app/education/import', async (r) => r.status === 403, 'fremde Seite darf keinen Kurs importieren', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
  await pruefe('/api/app/einstellungen', async (r) => r.status === 403, 'fremde Seite darf nichts einstellen', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{"agent":{"modell":"haiku"}}' });
  if (!MIT_3D_RENDER) await pruefe('/api/app/stufen', async (r) => r.status === 404, 'Baustein 3D-Render aus: keine Schnittstelle');
  else await pruefe('/api/app/stufen', async (r) => r.ok && (await r.json()).arbeiten?.[0]?.id === 'probe', '3D-Render (Render-Stufen)');
  if (MIT_3D_RENDER) await pruefe('/app/ke/stufen-ansicht.js', async (r) => r.ok, 'Ansicht der Render-Stufen');
  if (MIT_3D_RENDER) await pruefe('/app/stufen.css', async (r) => r.ok, 'Stylesheet der Render-Stufen');
  if (MIT_3D_RENDER) await pruefe('/api/app/stufen/probe/starten', async (r) => r.status === 403, 'fremde Seite darf keine Stufe starten', { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{"stufe":"skizze"}' });
} finally { await serverBeenden(s); rmSync(tmp, { recursive: true, force: true }); }

// 5. Tests
{
  // Tests des Bausteins 3D-Render (stufen*.test.mjs) nur, wenn er an ist: ohne ihn darf der Ordner 3d/ fehlen
  if (!testDateien.length) schlecht('Tests: keine Datei tests/*.test.mjs gefunden, nichts geprüft');
  else {
    // ohne NODE_TEST_CONTEXT (F-068): Sonst erkennt Node den Lauf als verschachtelt, überspringt alle Dateien und endet trotzdem mit 0; Reporter fest, damit die Zahlen lesbar sind
    // Höchstens PARALLEL Testdateien zugleich (oben: ENGINE_TEST_PARALLEL oder die Hälfte der Kerne; Baukasten: mehrere frische Engines nebeneinander)
    const parallel = [`--test-concurrency=${PARALLEL}`];
    const lauf = pruefAufruf(['--test', ...parallel, '--test-reporter=spec', ...testDateien], { ...testUmgebung(), ENGINE_WEGE_PROTOKOLL: WEGE_DATEI });
    const t = spawnSync(lauf.programm, lauf.argumente, { encoding: 'utf8', cwd: WURZEL, env: lauf.env });
    if (t.status !== 0) protokoll.push('── ganze Ausgabe der Tests ──', t.stdout, t.stderr);
    if (t.status !== 0) schlecht(`Tests:\n${(t.stdout + t.stderr).split('\n').filter((l) => /not ok|✖|Error|fail/i.test(l)).slice(0, 12).join('\n')}`);
    else { const a = testAuswerten(t.stdout, { uebersprungenRot: pflicht.uebersprungenRot === true, wurzel: WURZEL, umgebungen: pflicht.umgebungen }); if (a.rot) protokoll.push('── ganze Ausgabe der Tests ──', t.stdout, t.stderr); a.rot ? schlecht(a.text) : ok(a.text);
      // Hinweise aus den Tests auch bei Grün (F-167), höchstens 20
      for (const h of a.hinweise.slice(0, 20)) { protokoll.push(`ℹ Hinweis aus den Tests: ${h}`); console.log(`ℹ Hinweis aus den Tests: ${h}`); }
      if (a.hinweise.length > 20) console.log(`ℹ … ${a.hinweise.length - 20} weitere Hinweise`); }
  }
}

// 2b, zweiter Teil: Wege, die im Probelauf oder in einem Test etwas taten und im Verzeichnis fehlen
try {
  const wege = auswerten(WEGE_DATEI);
  wege.length ? schlecht(`Wege, die in Probelauf oder Tests etwas taten, aber weder Werkzeug noch in aktionen.keinWerkzeug sind: ${wege.slice(0, 12).join(', ')}`) : ok('Werkzeuge: kein Weg in Probelauf und Tests außerhalb des Verzeichnisses');
} catch (x) {
  schlecht(`Wegeprüfung fehlgeschlagen: ${x.message}`);
} finally {
  rmSync(wegeOrdner, { recursive: true, force: true });
}

// 6. Geratene Zahlen: „ca. 5 s“, „etwa 2 GB“, „rund 3 $“ in Texten der Oberfläche und der Werkzeuge.
//    Kommentare zählen nicht. Wer eine Zahl braucht, misst sie oder rechnet sie aus Messwerten; sonst steht dort „nicht gemessen“.
const GERATEN = /(?<![\wäöüß])(?:ca\.|etwa|ungefähr|rund)\s+\d+(?:[.,]\d+)?\s*(?:s|min|Minuten|Sekunden|MB|GB|\$)(?![\wäöüß])/g;
const geratenIn = (text) => text.replace(/\/\*[\s\S]*?\*\//g, (b) => b.replace(/[^\n]/g, ' ')).split('\n').map((z, i) => [i + 1, z.replace(/(^|\s)\/\/.*$/, '$1')]).filter(([, z]) => (z.match(GERATEN) ?? []).length).map(([i, z]) => `${i}: ${(z.match(GERATEN) ?? [])[0]}`);
{
  const funde = [...dateien('public/bereiche', /\.js$/), ...dateien('werkzeuge', /\.mjs$/)].filter((f) => !f.endsWith('check.mjs')).flatMap((f) => geratenIn(readFileSync(join(WURZEL, f), 'utf8')).map((x) => `${f}:${x}`));
  funde.length ? schlecht(`Geratene Zahlen in Texten (${N.gen('Regel', 'die')} „nie raten“: messen oder aus Messungen rechnen): ${funde.slice(0, 8).join(', ')}`) : ok('Keine geratenen Zahlen in Oberfläche und Werkzeugen');
}

// 7. Beispiele nur in der Referenz-Engine (erkannt am Ort im Baukasten, nicht am Namen, siehe 8)
let REF = { referenz: false }; try { REF = referenzErkennen(WURZEL, JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8'))); } catch { /* Fehler meldet Punkt 2 */ }
const IST_REFERENZ = REF.referenz;
if (REF.falsch) schlecht(`engine.json: ${REF.grund}. "vorlageEngine" gehört nur zur Vorlage: in deiner Engine entfernen`);
try {
  !IST_REFERENZ && existsSync(join(WURZEL, 'beispiele')) ? schlecht('beispiele/ gehört nur zur Referenz-Engine: in deiner Engine nach tests/beispiele/ verschieben (Tests und Demo lesen sie dort)') : ok(existsSync(join(WURZEL, 'beispiele')) ? 'Beispiele: nur in der Referenz-Engine' : 'Keine Beispiele der Referenz-Engine');
} catch (x) { schlecht(`Beispiele: ${x.message}`); }
try {
  const stimmgabel = stimmgabelInApp(WURZEL);
  !IST_REFERENZ && stimmgabel ? schlecht(`app/icon.swift ist noch das Symbol der Referenz-Engine: bis ${N.wer} ein eigenes gewählt hat, die Datei entfernen (Standard-Symbol); dann seine Wahl dort ablegen`) : ok(stimmgabel ? 'Symbol: Stimmgabel der Referenz-Engine' : 'Symbol: eigenes oder keins');
  const tab = stimmgabelImTab(WURZEL);
  !IST_REFERENZ && tab ? schlecht(`public/favicon.png (Browser-Tab) ist noch die Stimmgabel der Referenz-Engine: ${existsSync(join(WURZEL, 'app', 'icon.swift')) ? 'sh app/bauen.sh schreibt es aus app/icon.swift' : `bis ${N.wer} ein Symbol gewählt hat, die Datei entfernen (der Tab zeigt dann sein Standard-Symbol); nach seiner Wahl schreibt sh app/bauen.sh es aus app/icon.swift`}`)
    : ok(tab ? 'Browser-Tab: Stimmgabel der Referenz-Engine' : 'Browser-Tab: eigenes Symbol oder keins');
} catch (x) { schlecht(`Symbol: ${x.message}`); }

// 8. Eigener Name, Zweck und Port: nichts von der Referenz-Engine übrig
try {
  const e = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8'));
  const reste = IST_REFERENZ ? [] : referenzReste(e);   // werkzeuge/check-regeln.mjs (beide Namen der Referenz-Engine)
  reste.length ? schlecht(`engine.json hat noch Werte der Referenz-Engine: ${reste.join(', ')}. Eigenen Namen, Zweck und freien Port eintragen (welche Ports belegt sind: engine-post pruefen)`) : ok(IST_REFERENZ ? 'engine.json: Referenz-Engine selbst' : `engine.json: eigener Name „${e.name}“, Port ${e.port}`);
} catch (x) { schlecht(`engine.json (Name, Port): ${x.message}`); }

// 9. Die Mac-Hülle übersetzt (swiftc -typecheck): Swift-Fehler nach dem Angleichen fielen sonst erst beim Bau der App auf
{ const h = huelleUebersetzt(WURZEL); h.ok ? ok(h.text) : schlecht(h.text); }
// 9b. Das Bau-Skript der Mac-App läuft
{ const b = bauSkriptProbe(WURZEL); b.ok ? ok(b.text) : schlecht(b.text); }

function abschluss() {
  if (fehler) info(`${last()} bei Rot`);
  if (fehler) { try { mkdirSync(join(WURZEL, 'ausgabe'), { recursive: true }); writeFileSync(join(WURZEL, 'ausgabe', 'check-letzter-fehler.log'), `${new Date().toISOString()}\n${protokoll.join('\n')}\n`); console.log('Ganze Ausgabe: ausgabe/check-letzter-fehler.log'); } catch { /* nur zur Hilfe */ } }
  console.log(fehler ? `\n${fehler} Fehler – nicht committen.` : '\nAlles grün.');
  ende(fehler ? 1 : 0);
}
abschluss();

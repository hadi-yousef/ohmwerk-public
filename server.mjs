// ihren Stand verlieren“). Klein und selten geändert: Er bleibt das Kind der Mac-App (die startet `node server.mjs` und beendet ihn beim Schließen)
// und startet zwei Teile:
//  · den Web-Server (werkzeuge/web.mjs: Oberfläche und alle Schnittstellen) als Arbeiter von node:cluster. Der Wächter hält den Port. Beim Neustart
//    lauscht der neue Web-Server schon, bevor der alte aufhört; keine Verbindung geht verloren (gemessen, siehe LIESMICH.md).
//  · den Agenten-Dienst (werkzeuge/agent-dienst.mjs: alle Gespräche des Agent-Chats mit ihren Claude- und Codex-Prozessen, Karten, Live-Strömen) als
//    eigenen Prozess in eigener Prozessgruppe (Strg+C im Terminal trifft ihn nicht), erreichbar über einen Unix-Socket im Ordner der Gespräche
//    (Windows: benannte Pipe). Läuft dort schon ein Dienst (App beendet, ein Zug macht noch fertig, App wieder geöffnet), übernimmt der Wächter
//    ihn, statt einen zweiten zu starten. Der Wächter bleibt mit ihm verbunden; stirbt der Dienst, startet er einen neuen.
// Neustart (POST /api/app/neustart, node werkzeuge/neustart.mjs): Der Web-Server startet sofort neu. Hat sich der Code des Dienstes geändert
// (werkzeuge/agent-dienst.mjs mit allem, was er einbindet, dazu engine.json) oder wird es verlangt, startet der Dienst sanft neu: erst wenn kein
// Chat arbeitet oder auf eine Karte wartet. Vorher lädt ein Probelauf den neuen Code; scheitert er, läuft der alte Dienst weiter.
// Ändert sich dieser Wächter selbst, wirkt das erst, wenn die App beendet und wieder geöffnet wird (der Neustart sagt es).
// Ende (SIGTERM von der App, Strg+C): Der Web-Server endet, der Wächter meldet sich beim Dienst ab. Ohne Wächter klingt der Dienst aus: Ein Chat,
// der arbeitet, macht seinen Zug fertig, neue Züge beginnen nicht, dann endet der Dienst von selbst.
// Bewusst ohne Teile aus werkzeuge/: Was der Wächter einmal geladen hat, gilt bis zum Beenden der App.
// Elternprozess: Die Mac-App gibt ihre Prozessnummer mit (ENGINE_ELTERN). Endet sie ohne SIGTERM (Absturz, sofort beendet), wird der
// Wächter ein Kind von launchd und endet wie bei SIGTERM; sonst lief er weiter, und die nächste App nahm ihn, ohne ihn je zu beenden.
// Probe-Server (F-028): mit eigenem PORT (nicht dem aus engine.json) und ohne App gestartet. Kommt ENGINE_PROBE_RUHE_MS lang (Vorgabe 60 min) keine
// Anfrage, endet er wie bei SIGTERM: Ein liegengebliebener Probe-Server aus einem abgebrochenen Chat lief sonst 31 Stunden auf den echten Daten.
// Die Hülle gibt ihren Schlüssel über die Standardeingabe (ENGINE_FENSTER_LEITUNG=1 sagt nur, dass dort einer kommt). Der Wächter hält die Schlüssel der
// Fenster und die Codes zum Eintippen; den Web-Servern gibt er sie als Nachricht, dem Dienst das interne Geheimnis über dessen Standardeingabe.
// Nichts davon steht in einer Datei, in der Umgebung oder in einer Befehlszeile.
//   PORT=3100 node server.mjs      (Vorgabe aus engine.json; belegt → nächster freier)
// Heimat: als erster Import, vor allem, was die Umgebung liest. Werte einer anderen Engine (Agenten-Ordner, Port, Datenordner,
// geerbt über open, npm start aus deren Chat oder ein Terminal daraus) und interne Werte von außen fallen weg; Regeln in werkzeuge/heimat.mjs.
import './werkzeuge/heimat-waechter.mjs';
import cluster from 'node:cluster';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bremse } from './werkzeuge/bremse.mjs';   // Neustart-Bremse (Lösung WorldWideWebEngine a55629f)
import { endeHorchen } from './werkzeuge/plattform.mjs';
import { adresse } from './werkzeuge/dienst-adresse.mjs';
import { KOPF, debugSchalter, debugZu, fensterLager, schluesselAus, zeileLesen } from './werkzeuge/fenster-schluessel.mjs';
import { HEIMAT_PORT, heimatSetzen } from './werkzeuge/heimat.mjs';

const SELBST = fileURLToPath(import.meta.url), WURZEL = dirname(SELBST);
const WEB = join(WURZEL, 'werkzeuge', 'web.mjs'), DIENST = join(WURZEL, 'werkzeuge', 'agent-dienst.mjs'), ENGINE_JSON = join(WURZEL, 'engine.json');
const DATEN = process.env.ENGINE_DATEN ? resolve(process.env.ENGINE_DATEN) : WURZEL;   // Datenordner (ENGINE_DATEN, wie werkzeuge/stand.mjs)
const ORDNER = resolve(process.env.ENGINE_AGENT_ORDNER || join(DATEN, 'ausgabe', 'agent'));
// 3D-Render liest AUFNAHMEN_ORDNER; mit ENGINE_DATEN liegt auch das unter den Daten
if (DATEN !== WURZEL && !process.env.AUFNAHMEN_ORDNER) process.env.AUFNAHMEN_ORDNER = join(DATEN, 'ausgabe', 'aufnahmen');
// Kennzeichen für alle Kinder (F-182): ENGINE_HEIMAT, ENGINE_HEIMAT_DATEN, ENGINE_HEIMAT_PORT. Eine andere Engine, die sie erbt, erkennt daran unsere Werte.
heimatSetzen(process.env, { wurzel: WURZEL, daten: DATEN, port: process.env.PORT });
// Nur für diesen Prozess: Web-Server, Dienst und alles, was ein Agent startet, erben ENGINE_ELTERN nicht (ein Probe-Server aus dem Chat endete sonst sofort)
const ELTERN = Number(process.env.ENGINE_ELTERN) || null; delete process.env.ENGINE_ELTERN;
const VORGABE_PORT = (() => { try { return Number(JSON.parse(readFileSync(ENGINE_JSON, 'utf8')).port) || null; } catch { return null; } })();
const PROBE = !ELTERN && !!process.env.PORT && Number(process.env.PORT) !== VORGABE_PORT;
// Probe-Server sagen es allen Kindern (Web-Server, Dienst, Agenten, eigene Dienste der Engine): ENGINE_PROBE=1.
// Ein eigener Dienst, der auf echten Daten arbeitet (Git-Sicherung, Post abholen, Ablage), startet in einem Probe-Server nicht: if (process.env.ENGINE_PROBE) return;
if (PROBE) process.env.ENGINE_PROBE = '1'; else delete process.env.ENGINE_PROBE;
const RUHE_MS = Number(process.env.ENGINE_RUHE_MS) || (PROBE ? Number(process.env.ENGINE_PROBE_RUHE_MS) || 3600e3 : 0);
delete process.env.ENGINE_RUHE_MS;
let zuletztAnfrage = Date.now();
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
process.stdout.on('error', () => {}); process.stderr.on('error', () => {});   // App weg, Rohr zu: kein Absturz deswegen

// ── Fenster-Schlüssel (F-149) ──
// Zuerst den Debug-Anschluss schließen (SIGUSR1), dann erst das Geheimnis lesen. Die Kennzeichen verlassen die Umgebung: Was ein Agent später startet
// (Probe-Server aus dem Chat), soll nicht auf eine Leitung warten, die es nicht gibt.
await debugZu((t) => console.error(t));
const LEITUNG = process.env.ENGINE_FENSTER_LEITUNG === '1'; delete process.env.ENGINE_FENSTER_LEITUNG; delete process.env.ENGINE_FENSTER;
const HUELLE = LEITUNG && !process.stdin.isTTY ? schluesselAus(await zeileLesen(process.stdin, 5000)) : '';
if (LEITUNG && !HUELLE) console.error('Fenster-Schlüssel: Die Hülle hat keinen Schlüssel geschickt. Karten und Rechte gehen in diesem Fenster nicht (F-149).');
// alt: eine Hülle hat gestartet (ENGINE_ELTERN), kennt die Leitung aber noch nicht. Dann gelten die Köpfe wie bisher, bis die App neu gebaut ist.
const FENSTER = fensterLager({ huelle: HUELLE, alt: !LEITUNG && !!ELTERN, terminal: process.stdout });
if (FENSTER.art === 'alt') console.error('Fenster-Schlüssel: Diese App ist älter als der Schutz für Karten und Rechte (F-149). Bitte neu bauen: sh app/bauen.sh --einbauen');

// Stand des Codes: SHA-256 über die Datei und alles, was sie mit relativem Pfad einbindet (import … from './…'), dazu weitere Dateien
function codeStand(...dateien) {
  const h = createHash('sha256'), gesehen = new Set();
  const gehe = (d) => {
    if (gesehen.has(d)) return; gesehen.add(d);
    let t = ''; try { t = readFileSync(d, 'utf8'); } catch { /* fehlt */ }
    h.update(`${d}\0${t}\0`);
    if (/\.m?js$/.test(d)) for (const m of t.matchAll(/\b(?:from|import)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g)) gehe(resolve(dirname(d), m[1]));
  };
  for (const d of dateien) gehe(d);
  return h.digest('hex').slice(0, 16);
}
const dienstCode = () => codeStand(DIENST, ENGINE_JSON);
const EIGEN = codeStand(SELBST), SEIT = Date.now();

// Adresse des Dienstes (Regel in werkzeuge/dienst-adresse.mjs, die Tests nehmen dieselbe)
const ADRESSE = adresse(ORDNER);
let ende = false;

// ── Agenten-Dienst ──
const dienst = { verbindung: null, pid: null, fehlversuche: 0, sichern: null };
// Bremse für den Dienst (Lösung WorldWideWebEngine a55629f): Startet er, lauscht und stirbt gleich wieder, setzte der Wächter ihn
// früher ohne Pause neu (dort 22 821 Neustarts). Jetzt: die ersten 3 Starts in 10 Minuten sofort, danach 1 s, 2 s, 4 s … höchstens 60 s Pause.
const dienstBremse = bremse({ frei: 3, basis: 1000, max: 60e3 });
function dienstFragen(methode, pfad, ms = 5000) {
  return new Promise((ok, nein) => {
    const r = request({ socketPath: ADRESSE, path: pfad, method: methode, agent: false, timeout: ms, headers: { 'Content-Type': 'application/json', [KOPF]: FENSTER.intern } }, (a) => {
      let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; }); a.on('end', () => { try { ok(JSON.parse(t)); } catch (e) { nein(e); } });
    });
    r.on('timeout', () => r.destroy(new Error('Zeitlimit'))); r.on('error', nein); r.end();
  });
}
// Anmelden und verbunden bleiben. Geht die Verbindung zu (Dienst sanft neu gestartet oder abgestürzt), sorgt der Wächter für einen neuen.
// Ergebnis: true, false oder 'fremd'. Fremd (F-149): Dort läuft ein Dienst aus einer früheren Sitzung der App, er kennt das interne Geheimnis dieses
// Wächters nicht (es steht nirgends auf Platte) und nimmt ihn nicht an. Er macht seinen Zug fertig und endet von selbst; dann startet der Wächter den neuen.
function anmelden() {
  return new Promise((ok) => {
    const r = request({ socketPath: ADRESSE, path: '/dienst/anmelden', agent: false, headers: { [KOPF]: FENSTER.intern } }, (a) => {
      if (a.statusCode !== 200) { a.resume(); return ok(a.headers['x-dienst'] === 'fremd' ? 'fremd' : false); }
      dienst.verbindung = r; a.setEncoding('utf8');
      a.once('data', (d) => { try { dienst.pid = JSON.parse(String(d).replace(/^data: /, '')).pid; } catch { /* egal */ } });
      const weg = () => { if (dienst.verbindung !== r) return; dienst.verbindung = null; dienst.pid = null; if (!ende) dienstSichern(); };
      a.on('end', weg); a.on('close', weg); r.on('close', weg);
      ok(true);
    });
    r.on('error', () => ok(false)); r.end();
  });
}
function dienstStarten() {
  mkdirSync(ORDNER, { recursive: true });
  const log = join(ORDNER, 'dienst.log');
  try { if (statSync(log).size > 1e6) writeFileSync(log, readFileSync(log).subarray(-2e5)); } catch { /* noch keins */ }
  const fd = openSync(log, 'a');
  // Das interne Geheimnis geht über die Standardeingabe des Dienstes (F-149): eine Leitung nur zwischen diesen beiden Prozessen
  const k = spawn(process.execPath, [...debugSchalter(), DIENST], { cwd: WURZEL, detached: true, windowsHide: true, stdio: ['pipe', fd, fd],
    env: { ...process.env, ENGINE_AGENT_ORDNER: ORDNER, ENGINE_DIENST_ADRESSE: ADRESSE, ENGINE_DIENST_CODE: dienstCode(), ENGINE_FENSTER_LEITUNG: '1' } });
  closeSync(fd); k.on('error', (e) => console.error(`Agenten-Dienst startet nicht: ${e.message}`));
  k.stdin?.on('error', () => {}); k.stdin?.end(`${FENSTER.intern}\n`); k.unref();
}
// Läuft ein Dienst, anmelden; sonst einen starten und anmelden, sobald er lauscht. Startet er nicht, wieder versuchen, mit wachsender Pause.
function dienstSichern() {
  dienst.sichern ??= (async () => {
    let fremdGemeldet = false;
    while (!ende) {
      const a = await anmelden();
      if (a === true) { dienst.fehlversuche = 0; break; }
      if (a === 'fremd') {   // kein neuer Start, keine Bremse: warten, bis der alte Dienst von selbst endet
        if (!fremdGemeldet) { fremdGemeldet = true; console.error('Agenten-Dienst aus einer früheren Sitzung macht noch seinen Zug fertig. Karten und Rechte gehen wieder, sobald er endet (F-149).'); }
        await warte(1000); continue;
      }
      const pause = dienstBremse.start();
      if (pause > 0) { console.error(`Neustart-Bremse: ${dienstBremse.zahl()} Starts des Agenten-Dienstes in 10 Minuten, der nächste in ${Math.round(pause / 1000)} s`); await warte(pause); if (ende || (await anmelden()) === true) break; }
      dienstStarten();
      let da = false; for (let i = 0; i < 100 && !ende && !da; i++) { await warte(100); da = (await anmelden()) === true; }
      if (da) { dienst.fehlversuche = 0; break; }
      console.error('Agenten-Dienst lauscht nach 10 s nicht (siehe dienst.log im Ordner der Gespräche), neuer Versuch');
      await warte(Math.min(30000, 1000 * 2 ** dienst.fehlversuche++));
    }
  })().finally(() => { dienst.sichern = null; });
  return dienst.sichern;
}
// Probelauf: lädt der neue Code des Dienstes überhaupt? Erst dann wird der alte sanft beendet.
function probe() {
  return new Promise((ok) => {
    const k = spawn(process.execPath, [DIENST, '--probe'], { cwd: WURZEL, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ENGINE_AGENT_ORDNER: ORDNER } });
    let fehler = ''; k.stderr.on('data', (d) => { fehler = (fehler + d).slice(-2000); });
    const uhr = setTimeout(() => k.kill(), 20000);
    k.on('error', (e) => { clearTimeout(uhr); ok({ ok: false, fehler: e.message }); });
    k.on('close', (code) => { clearTimeout(uhr); ok(code === 0 ? { ok: true } : { ok: false, fehler: fehler.trim().split('\n').filter(Boolean).slice(-4).join(' ') || `Ende mit ${code}` }); });
  });
}
async function dienstNeu(verlangt) {
  let d; try { d = await dienstFragen('GET', '/dienst'); } catch (e) { return { stand: 'nicht erreichbar', fehler: e.message }; }
  if (!verlangt && d.code === dienstCode()) return { stand: 'aktuell', pid: d.pid };
  const p = await probe(); if (!p.ok) return { stand: 'fehler', pid: d.pid, fehler: `Der neue Code des Agenten-Dienstes lädt nicht, der alte läuft weiter: ${p.fehler}` };
  let r; try { r = await dienstFragen('POST', '/dienst/sanft-neu'); } catch (e) { return { stand: 'nicht erreichbar', fehler: e.message }; }
  return { stand: r.wartetAuf?.length ? 'wartet' : 'startet neu', grund: verlangt ? 'verlangt' : 'Code geändert', pid: d.pid, wartetAuf: r.wartetAuf ?? [] };
}

// ── Web-Server ──
let port = process.env.PORT ? Number(process.env.PORT) : null, web = null;
const webBremse = bremse({ frei: 3, basis: 1000, max: 60e3 });   // gleiche Bremse für den Web-Server (F-057): auch ein Absturz alle 11 s oder ein Start, der immer scheitert, bleibt gebremst
cluster.setupPrimary({ exec: WEB, silent: true, execArgv: [...process.execArgv, ...debugSchalter().filter((s) => !process.execArgv.includes(s))] });
function webStarten(neu = false) {
  return new Promise((ok, nein) => {
    const w = cluster.fork({ ENGINE_WEB_RUHE_MS: String(RUHE_MS), ENGINE_DIENST_ADRESSE: ADRESSE, ENGINE_AGENT_ORDNER: ORDNER, ENGINE_FENSTER: FENSTER.art, ...(port ? { PORT: String(port) } : {}), ...(neu ? { ENGINE_WEB_NEU: '1' } : {}) });
    let rest = '';
    w.process.stdout.on('data', (d) => process.stdout.write(d));
    w.process.stderr.on('data', (d) => { process.stderr.write(d); rest = (rest + d).slice(-4000); });
    w.on('message', (m) => nachricht(w, m));
    const uhr = setTimeout(() => { w.kill(); nein(new Error('Der neue Web-Server lauscht nach 20 s noch nicht.')); }, 20000);
    w.once('listening', (a) => { clearTimeout(uhr); port ??= a.port; process.env[HEIMAT_PORT] = String(port); ok(w); });
    w.once('exit', (code) => { clearTimeout(uhr); nein(new Error(`Der neue Web-Server endete beim Start (${code}): ${rest.trim().split('\n').filter(Boolean).slice(-4).join(' ')}`)); });
  });
}
// Endet der laufende Web-Server unerwartet, startet der Wächter einen neuen, mit der Bremse (3 Starts in 10 Minuten sofort, danach 1 s, 2 s, 4 s … 60 s;
//, Lösung WorldWideWebEngine a55629f). Scheitert auch der Start, wird es mit der Bremse wieder versucht (früher fest alle 5 s ohne Ende).
const webNochmal = () => {
  const pause = Math.max(300, webBremse.start());
  if (pause > 1000) console.error(`Neustart-Bremse: ${webBremse.zahl()} Starts des Web-Servers in 10 Minuten, der nächste in ${Math.round(pause / 1000)} s`);
  setTimeout(() => { if (ende || web) return; webStarten(true).then((n) => { web = n; }).catch((e) => { console.error(e.message); webNochmal(); }); }, pause);
};
cluster.on('exit', (w) => {
  if (w !== web || ende) return;
  web = null;
  console.error('Web-Server unerwartet beendet: starte ihn neu');
  webNochmal();
});

// ── Neustart und Stand (Nachrichten vom Web-Server, der die Schnittstelle /api/app/neustart hat) ──
let kette = Promise.resolve();
async function neustart({ dienst: verlangt = false }) {
  const ergebnis = { ok: true, waechter: { pid: process.pid, geaendert: codeStand(SELBST) !== EIGEN } }, alt = web, t0 = performance.now();
  try {
    const neu = await webStarten(true); web = neu;
    ergebnis.web = { ms: Math.round(performance.now() - t0), pid: neu.process.pid, vorher: alt?.process.pid ?? null };
  } catch (e) { ergebnis.ok = false; ergebnis.web = { fehler: `${e.message} Der alte Web-Server läuft weiter.`, pid: alt?.process.pid ?? null }; }
  ergebnis.dienst = await dienstNeu(verlangt);
  if (ergebnis.dienst.stand === 'fehler') ergebnis.ok = false;
  return { ergebnis, alt: ergebnis.web.vorher ? alt : null };
}
async function stand() {
  let d = null; try { d = await dienstFragen('GET', '/dienst', 3000); } catch { /* nicht erreichbar */ }
  return {
    waechter: { pid: process.pid, seit: SEIT, aktuell: codeStand(SELBST) === EIGEN },
    fenster: { art: FENSTER.art },   // huelle | code | alt (F-149), ohne Schlüssel
    web: { pid: web?.process.pid ?? null, port },
    dienst: d ? { pid: d.pid, seit: d.seit, aktuell: d.code === dienstCode(), sanft: d.sanft, ausklingen: d.ausklingen, waechter: d.waechter, wartetAuf: d.beschaeftigt, adresse: ADRESSE }
      : { pid: null, erreichbar: false, adresse: ADRESSE },
  };
}
function nachricht(w, m) {
  if (m?.typ === 'anfrage') { zuletztAnfrage = Date.now(); return; }   // der Web-Server meldet Anfragen (höchstens alle 5 s), für die Ruhe des Probe-Servers
  const antwort = (ergebnis) => { try { w.send({ nr: m.nr, ergebnis }); } catch { /* Web-Server schon weg */ } };
  if (m?.typ === 'stand') stand().then(antwort);
  // Fenster-Schlüssel (F-149): nur über diese Leitung von node:cluster, die außer Wächter und Web-Server niemand hat
  if (m?.typ === 'fenster') antwort({ art: FENSTER.art, intern: FENSTER.intern, schluessel: FENSTER.schluessel() });
  if (m?.typ === 'fenster-code') antwort({ code: FENSTER.neuerCode() });
  if (m?.typ === 'fenster-koppeln') antwort(FENSTER.koppeln(m.code));
  if (m?.typ === 'neustart') {
    kette = kette.then(() => neustart(m)).then(({ ergebnis, alt }) => {
      antwort(ergebnis);
      try { alt?.send({ typ: 'aufhoeren' }); } catch { /* schon weg */ }   // erst nach der Antwort: sie geht noch über den alten Web-Server
    }).catch((e) => antwort({ ok: false, fehler: e.message }));
  }
}

// ── Ende: Web-Server beenden, beim Dienst abmelden (er klingt aus), nach höchstens 4,5 s ist der Wächter weg ──
// Ist der Dienst frei und dieser Wächter der letzte, endet der Dienst sofort: darauf wartet der Wächter (höchstens 4 s, der Dienst wartet selbst
// höchstens 3 s auf seine Prozesse). Danach schreibt nichts mehr in den Ordner der Gespräche; wer auf das Ende des Wächters wartet (Prüfungen,
// die ihren Probe-Ordner löschen), findet alles still. Arbeitet ein Chat, endet der Wächter gleich und der Dienst klingt allein aus.
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function schluss() {
  if (ende) return; ende = true;
  for (const w of Object.values(cluster.workers ?? {})) try { w.send({ typ: 'aufhoeren', ende: true }); } catch { /* schon weg */ }
  setTimeout(() => { for (const w of Object.values(cluster.workers ?? {})) w.process.kill('SIGKILL'); process.exit(); }, 4500).unref();
  const pid = dienst.pid; let frei = false;
  if (dienst.verbindung && pid) try { const d = await dienstFragen('GET', '/dienst', 1000); frei = !d.beschaeftigt?.length && d.waechter <= 1; } catch { /* nicht erreichbar */ }
  dienst.verbindung?.destroy();
  if (frei) for (const bis = Date.now() + 4000; Date.now() < bis && lebt(pid);) await warte(25);
}
endeHorchen(() => schluss());   // SIGTERM und SIGINT, unter Windows zusätzlich die Ende-Pipe (dort gibt es kein SIGTERM)
if (ELTERN) {   // App weg (ohne SIGTERM): wie SIGTERM. process.ppid liest den Elternprozess jedes Mal neu (nach dem Tod der App: 1)
  // Windows (Lösung Bürohengst Engine 9e1d2c0): Dort bekommt ein verwaister Prozess keinen neuen Elternprozess, process.ppid
  // bleibt die alte Nummer. Darum zusätzlich fragen, ob es den Prozess noch gibt (process.kill mit 0 prüft nur; EPERM heißt: lebt, gehört wem anders).
  const da = () => { try { process.kill(ELTERN, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  const pruefe = () => { if (!ende && (process.ppid !== ELTERN || (process.platform === 'win32' && !da()))) { console.error(`Die App (pid ${ELTERN}) ist weg: Engine endet`); schluss(); } };
  setInterval(pruefe, 2000).unref(); pruefe();
}
if (RUHE_MS > 0) setInterval(() => { if (!ende && Date.now() - zuletztAnfrage > RUHE_MS) { console.error(`Probe-Server auf Port ${process.env.PORT}: ${Math.round(RUHE_MS / 60e3)} min ohne Anfrage, endet`); schluss(); } }, Math.min(30000, Math.max(200, RUHE_MS / 4))).unref();

dienstSichern();
try { web = await webStarten(); } catch (e) { console.error(e.message); process.exitCode = 1; schluss(); }

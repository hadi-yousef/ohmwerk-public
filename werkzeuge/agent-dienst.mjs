// Agents ihren Stand verlieren“). Eigener Prozess, gestartet vom Wächter (server.mjs). Er besitzt alles, was der Agent-Chat im Speicher hat:
// Gespräche, Claude- und Codex-Prozesse, offene Karten, Live-Ströme (werkzeuge/agent.mjs). Der Web-Server (werkzeuge/web.mjs) reicht
// /api/app/agent/* an ihn weiter und kann darum jederzeit neu starten, ohne dass ein Chat etwas merkt.
// Erreichbar über einen Unix-Socket im Ordner der Gespräche, die
// Adresse gibt der Wächter mit (ENGINE_DIENST_ADRESSE). Ein zweiter Dienst für denselben Ordner endet sofort.
//   /api/app/agent/*            wie bisher (werkzeuge/agent.mjs)
//   GET  /dienst                { pid, seit, code, ausklingen, sanft, waechter, beschaeftigt: [{ id, titel, status }] }
//   GET  /dienst/anmelden       Wächter melden sich an und bleiben verbunden. Geht die letzte Verbindung zu (App beendet, Wächter weg), klingt
//                               der Dienst aus: Ein Chat, der arbeitet, macht seinen Zug fertig, neue Züge beginnen nicht, dann endet der Dienst.
//                               Meldet sich vorher wieder ein Wächter an (App wieder offen), arbeitet er normal weiter.
//   POST /dienst/sanft-neu      Neuer Code: enden, sobald kein Chat arbeitet oder auf eine Karte wartet (der Wächter startet dann den neuen)
//   GET  /dienst/wand           { laufend, codex } für die Agenten-Wand
//   /api/app/aktionen/*, /aktionen/*, /dienst/wege   Werkzeuge der Engine für alle Agenten, live im Fenster (werkzeuge/aktionen-dienst.mjs, Vorlage 0.6.0)
// aufgeht, dann endet er wie bei „Stopp“ mit einem klaren Hinweis statt „Claude Code endete mit 143“.
// Fenster-Schlüssel: Der Socket ist für jedes Programm desselben Benutzers offen, auch für einen Agenten. Was nur
// (ENGINE_FENSTER_LEITUNG=1) und mit dem der Web-Server nach seiner Prüfung des Fensters bürgt. Auch Anmelden und sanfter Neustart brauchen es. Ein
// Wächter aus einer späteren Sitzung der App kennt es nicht (es steht nirgends auf Platte): Er gilt nicht als Wächter, der Dienst klingt weiter aus
// und endet, sobald sein Zug fertig ist. Ohne Leitung (Wächter von vor F-149) gelten die Köpfe wie bisher.
//   node werkzeuge/agent-dienst.mjs --probe     lädt nur alle Teile und endet (prüft der Wächter vor einem sanften Neustart)
import { WEGE_JSON_GRENZE } from './wege-ergebnis.mjs';
import { createServer, request } from 'node:http';
import { Server as NetServer } from 'node:net';
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import './beenden.mjs';   // eine Ausnahme beendet nicht alle Chats: sie steht in dienst.log, der Dienst läuft weiter
import { agentMotor } from './agent.mjs';
import { vorgabeLebend } from './einstellungen.mjs';
import { endeHorchen, istWin, kinderBeenden, kinderZahl } from './plattform.mjs';
import { DATEN, WURZEL } from './stand.mjs';
import { ausDemFenster, fensterSchutz } from './fenster.mjs';   // Karten und Rechte nur aus dem Fenster der Engine (F-075)
import { KOPF, debugZu, gleich, schluesselAus, zeileLesen } from './fenster-schluessel.mjs';   // F-149
import { aktionenDienst } from './aktionen-dienst.mjs';   // Werkzeuge für alle Agenten, live im Fenster (Vorlage 0.6.0)

const ENGINE = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8'));
const ORDNER = resolve(process.env.ENGINE_AGENT_ORDNER || join(DATEN, 'ausgabe', 'agent'));
const ADRESSE = process.env.ENGINE_DIENST_ADRESSE || join(ORDNER, 'dienst.sock');
const SEIT = Date.now();
const KARTE_FRIST = 120e3, ANMELDEN_FRIST = 20e3;   // Wahl, nicht gemessen: Zeit für „App wieder öffnen“ bzw. bis der startende Wächter sich meldet
let waechter = 0, jeAngemeldet = false, ausklingen = false, ausklingenSeit = 0, sanft = false, zu = false;
const log = (t) => console.log(`${new Date().toISOString()} ${t}`);

// Internes Geheimnis vom Wächter (F-149). Das Kennzeichen verlässt die Umgebung, bevor ein Agent startet: Ein Probe-Server aus dem Chat soll nicht
// auf eine Leitung warten, die es nicht gibt.
const PROBE = process.argv.includes('--probe');
const LEITUNG = process.env.ENGINE_FENSTER_LEITUNG === '1'; delete process.env.ENGINE_FENSTER_LEITUNG; delete process.env.ENGINE_FENSTER;
if (!PROBE) await debugZu(log);
const INTERN = LEITUNG && !PROBE && !process.stdin.isTTY ? schluesselAus(await zeileLesen(process.stdin, 5000)) : '';
if (LEITUNG && !PROBE && !INTERN) log('Fenster-Schlüssel: Der Wächter hat kein Geheimnis geschickt. Karten und Rechte gehen nicht (F-149).');
const intern = (req) => !LEITUNG || gleich(String(req.headers[KOPF] ?? ''), INTERN);
fensterSchutz(LEITUNG ? { streng: true, gilt: (s) => gleich(s, INTERN) } : { streng: false });
let fremd = 0;   // Zeit der letzten Anmeldung eines Wächters ohne das Geheimnis (App wieder geöffnet, während dieser Dienst ausklingt)
const AUS_VORIGER = 'Dieser Chat macht noch seinen Zug aus der vorigen Sitzung der App fertig. Danach startet der Agenten-Dienst von selbst neu, dann geht alles wieder.';
const fenster = (req) => ausDemFenster(req);
fenster.hinweis = () => (ausklingen && fremd ? AUS_VORIGER : '');

// POST nur von der eigenen Seite, wie im Web-Server (der Web-Server reicht Host und Origin der Seite weiter)
const eigeneSeite = (req) => { const o = req.headers.origin, h = String(req.headers.host ?? ''); return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) && (!o || o === `http://${h}`) && /json/.test(req.headers['content-type'] ?? 'application/json'); };
// Dasselbe ohne die JSON-Pflicht, wie vonHier im Web-Server: für Anhänge, die die Seite roh hochlädt
const vonHier = (req) => { const o = req.headers.origin, h = String(req.headers.host ?? ''), sfs = req.headers['sec-fetch-site']; return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) && (!o || o === `http://${h}`) && (!sfs || sfs === 'same-origin' || sfs === 'none'); };
const json = (res, o, code = 200, kopf = {}) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...kopf }); res.end(JSON.stringify(o)); };
// Körper einer POST-Anfrage als JSON (höchstens 1 MB, wie der Web-Server weiterreicht)
const koerper = (req) => new Promise((ok, nein) => { let t = ''; req.setEncoding('utf8'); req.on('data', (d) => { t += d; if (t.length > WEGE_JSON_GRENZE) { nein(new Error('zu groß')); req.destroy(); } }); req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { nein(new Error('kein JSON')); } }); req.on('error', nein); });
// Werkzeuge der Engine (Vorlage 0.6.0): eigener Chat und Agenten von außen, Karten im Fenster, Live-Strom
const AKTIONEN = aktionenDienst({ wurzel: WURZEL, ordner: ORDNER, adresse: ADRESSE, name: ENGINE.name, engine: ENGINE, fenster: (req) => ausDemFenster(req), intern, json, koerper, log });

const agent = agentMotor({ wurzel: WURZEL, aktionen: AKTIONEN, ordner: ORDNER, agent: ENGINE.agent, adresse: ADRESSE, zusatz: ENGINE.agent?.zusatz ?? '', name: ENGINE.name, vorgabe: vorgabeLebend(ENGINE),
  ...(ENGINE.agent?.leer ? { leer: ENGINE.agent.leer } : {}), vorschlaege: ENGINE.agent?.vorschlaege ?? [],
  sperre: () => (zu ? { code: 503, zu: true, fehler: 'Der Agenten-Dienst startet gerade neu.' }
    : ausklingen ? { code: 503, fehler: fremd ? AUS_VORIGER : 'Die Engine wird gerade beendet. Neue Nachrichten gehen erst nach dem nächsten Start.' } : null),
  beiStatus: () => setImmediate(pruefen), anlegen: () => !ausklingen });

const beschaeftigt = () => [...agent.beschaeftigt(), ...AKTIONEN.beschaeftigt()];   // Chats und offene Karten der Werkzeuge
const stand = () => ({ probe: !!process.env.ENGINE_PROBE, pid: process.pid, seit: SEIT, code: process.env.ENGINE_DIENST_CODE ?? null, ausklingen, sanft, waechter, beschaeftigt: beschaeftigt() });
const ANMELDUNGEN = new Set(), LIVE = new Set();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'), pfad = url.pathname;
  try {
    // Während der Dienst endet: nichts Neues mehr (503 mit „X-Dienst: zu“ heißt für den Web-Server: nichts getan, beim neuen Dienst noch einmal)
    if (zu && req.method === 'POST') return json(res, { fehler: 'Der Agenten-Dienst startet gerade neu.' }, 503, { 'X-Dienst': 'zu' });
    if (pfad === '/api/app/aktionen' || pfad.startsWith('/api/app/aktionen/')) return await AKTIONEN.api(req, res, pfad.split('/')[4] ?? '');
    if (await AKTIONEN.dienstWeg(req, res, pfad)) return;
    if (pfad === '/api/app/agent' || pfad.startsWith('/api/app/agent/')) {
      if (req.method === 'GET' && pfad.endsWith('/live')) { LIVE.add(res); res.on('close', () => LIVE.delete(res)); }
      return await agent.api(req, res, pfad.slice('/api/app/agent'.length).split('/').filter(Boolean), eigeneSeite, vonHier, fenster);
    }
    if (pfad === '/dienst') return json(res, stand());
    if (pfad === '/dienst/wand') return json(res, { laufend: [...agent.laufend()], codex: agent.codexGespraeche() });
    if (pfad === '/dienst/anmelden') {
      if (zu) return json(res, { fehler: 'endet gerade' }, 503, { 'X-Dienst': 'zu' });
      if (!intern(req)) { if (!fremd) log('Ein Wächter ohne das Geheimnis dieses Dienstes meldet sich (spätere Sitzung der App): gilt nicht, der Dienst klingt weiter aus'); fremd = Date.now(); return json(res, { fehler: 'Dieser Dienst gehört zu einer früheren Sitzung.' }, 403, { 'X-Dienst': 'fremd' }); }
      waechter++; jeAngemeldet = true;
      if (ausklingen) { ausklingen = false; log('Ein Wächter ist wieder da: arbeitet weiter'); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(`data: ${JSON.stringify(stand())}\n\n`); ANMELDUNGEN.add(res);
      req.on('close', () => {
        ANMELDUNGEN.delete(res); waechter--;
        if (!waechter && !zu) { ausklingen = true; ausklingenSeit = Date.now(); log('Kein Wächter mehr: klingt aus'); setImmediate(pruefen); }
      });
      return;
    }
    if (pfad === '/dienst/sanft-neu' && req.method === 'POST') {
      if (!intern(req)) return json(res, { fehler: 'nur der Wächter dieses Dienstes' }, 403, { 'X-Dienst': 'fremd' });
      sanft = true; const b = beschaeftigt(); log(`Sanfter Neustart verlangt, wartet auf ${b.length} Chat(s)`); setImmediate(pruefen);
      return json(res, { ok: true, wartetAuf: b });
    }
    return json(res, { fehler: 'nicht gefunden' }, 404);
  } catch (e) { console.error(e); if (!res.headersSent) json(res, { fehler: e.message }, 500); else res.end(); }
});

// Kann der Dienst jetzt enden? Sanft: kein Chat arbeitet und keine Karte ist offen. Ausklingen: kein Zug läuft mehr; Karten bekommen KARTE_FRIST.
// Ist der Ordner der Gespräche weg (Probe-Ordner einer Prüfung gelöscht), gibt es nichts mehr zu sichern.
function pruefen() {
  if (zu || (!sanft && !ausklingen)) return;
  const b = beschaeftigt();
  if (sanft && !b.length) return schluss('sanfter Neustart, alle Chats frei');
  if (!ausklingen) return;
  if (!existsSync(ORDNER)) return schluss('Ordner der Gespräche ist weg');
  if (!b.some((x) => x.status === 'denkt') && (!b.length || Date.now() - ausklingenSeit > KARTE_FRIST)) schluss(b.length ? 'ausgeklungen, offene Karten beendet' : 'ausgeklungen');
}
// Ende: nicht mehr lauschen (der Socket verschwindet, ein Wächter startet den neuen Dienst), Prozesse absichtlich beenden (keine Meldung „143“),
// Live-Ströme und Wächter-Verbindungen schließen, laufende Anfragen zu Ende gehen lassen, auf die Prozesse warten (höchstens 3 s), dann aus.
function schluss(grund) {
  if (zu) return; zu = true;
  log(`Ende: ${grund}`);
  // Nur das Lauschen beenden (wie im Web-Server): Eine eben angenommene Anfrage bekommt noch ihre Antwort, eine POST-Anfrage „X-Dienst: zu“
  NetServer.prototype.close.call(server, () => {});
  agent.beenden({ still: !existsSync(ORDNER) }); AKTIONEN.beenden();
  for (const r of [...LIVE, ...ANMELDUNGEN]) r.end();
  setTimeout(() => server.closeIdleConnections(), 500).unref();
  const bis = Date.now() + 3000;
  const raus = setInterval(() => { if (kinderZahl() && Date.now() < bis) return; clearInterval(raus); kinderBeenden(); setTimeout(() => process.exit(0), 50); }, 50);
}

// Lauschen. Liegt am Ort schon ein Socket: Antwortet dort ein Dienst, gilt er (zwei Wächter starteten gleichzeitig) und dieser endet; sonst ist
// es ein Rest eines abgestürzten Dienstes und wird entfernt.
const antwortet = () => new Promise((ok) => { const r = request({ socketPath: ADRESSE, path: '/dienst', agent: false, timeout: 2000 }, (a) => { a.resume(); ok(true); }); r.on('timeout', () => r.destroy()); r.on('error', () => ok(false)); r.end(); });
function lauschen(nochmal = true) {
  return new Promise((ok, nein) => {
    const fehler = async (e) => {
      if (e.code !== 'EADDRINUSE' || !nochmal) return nein(e);
      if (await antwortet()) { log('Für diesen Ordner läuft schon ein Dienst: dieser endet'); process.exit(0); }
      try { unlinkSync(ADRESSE); } catch { /* schon weg */ }
      lauschen(false).then(ok, nein);
    };
    server.once('error', fehler);
    server.listen(ADRESSE, () => { server.off('error', fehler); ok(); });
  });
}

if (PROBE) console.log('Agenten-Dienst: alle Teile geladen');
else {
  mkdirSync(ORDNER, { recursive: true });
  await lauschen();
  if (!istWin) try { chmodSync(ADRESSE, 0o600); } catch { /* bleibt wie angelegt */ }
  log(`Start, pid ${process.pid}, ${ADRESSE}`);
  // Meldet sich kein Wächter (er starb gleich nach dem Start), klingt der Dienst aus; beim Ausklingen und Warten wird jede Sekunde geprüft
  setTimeout(() => { if (!jeAngemeldet && !waechter && !ausklingen) { ausklingen = true; ausklingenSeit = Date.now(); log('Kein Wächter meldete sich: klingt aus'); pruefen(); } }, ANMELDEN_FRIST).unref();
  setInterval(pruefen, 1000).unref();
  // Hart beendet (SIGTERM direkt an den Dienst, etwa beim Abmelden vom Mac): sofort, arbeitende Chats bekommen einen klaren Hinweis
  endeHorchen((signal) => schluss(signal));   // unter Windows über die Ende-Pipe
}

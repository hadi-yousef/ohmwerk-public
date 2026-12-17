// Neustart, ohne dass die Agenten ihren Stand verlieren: server.mjs ist der Wächter, der Web-Server (werkzeuge/web.mjs) startet
// neu, der Agenten-Dienst (werkzeuge/agent-dienst.mjs) mit allen Gesprächen läuft weiter oder startet nur sanft neu. Geprüft mit dem Ersatz-Claude
// (tests/ersatz-claude.mjs, „DAUER <ms>“ = langer Zug ohne Werkzeug), alles in Probe-Ordnern auf freien Ports:
//  (a) Zug läuft, Web-Server startet neu: der Zug läuft weiter, sein Ende kommt im Chat an, kein Fehler, derselbe Claude-Prozess, derselbe Dienst
//  (b) offene Karte übersteht den Neustart des Web-Servers und lässt sich danach beantworten
//  (c) sanfter Neustart des Dienstes wartet, bis alle Chats frei sind; danach geht es mit --resume weiter
//  (d) Wächter beenden (wie die App beenden): der arbeitende Chat macht fertig, neue Züge beginnen nicht, dann endet der Dienst
//  dazu: ruhende Chats bekommen beim Beenden kein „Claude Code endete mit 143“ (docs/archiv/BUGS-ERLEDIGT.md), App wieder geöffnet während des
//  Ausklingens: der alte Dienst macht fertig und endet, der neue übernimmt (seit F-149 ohne Übernahme des alten), kein Fehler bei vielen Anfragen während der Neustarts (gemessene Dauer als Diagnose), und in einer Kopie des
//  Projekts: geänderter Code des Dienstes wird erkannt, kaputter Code von Web-Server oder Dienst lässt den alten laufen, geänderter Wächter wird gemeldet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { projektKopie } from './projekt-kopie.mjs';
import { mit3dRender } from './engine-teile.mjs';
import { hoeflichBeenden } from '../werkzeuge/plattform.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const umgebung = (port, t) => { const e = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(t, 'claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'),
  CODEX_ERSATZ_LOG: join(t, 'codex.jsonl'), AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(t, 'agent'), ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'korb'),
  ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'),
  ENGINE_LERNEN_ORDNER: join(t, 'lernen'), ENGINE_NOTIZBUECHER_ORDNER: join(t, 'notizbuecher'), ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'), ENGINE_AGENTEN_HAKEN: join(t, 'abgehakt.json'),
  AUFNAHMEN_ORDNER: join(t, 'aufnahmen'), ENGINE_NICHT_OEFFNEN: '1' }; delete e.ENGINE_CLAUDE_KONTO; return e; };
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms)), offen = [];
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const post = async (basis, p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const stand = async (basis) => (await fetch(`${basis}/api/app/neustart`)).json();
const gespraech = (t, id) => JSON.parse(readFileSync(join(t, 'agent', `${id}.json`), 'utf8'));
const protokoll = (t) => (existsSync(join(t, 'claude.jsonl')) ? readFileSync(join(t, 'claude.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const fehlerIm = (g) => g.verlauf.filter((e) => e.typ === 'fehler').map((e) => e.text);

// Engine starten (Wächter = server.mjs eines Projektordners), warten bis der Web-Server antwortet und der Agenten-Dienst erreichbar ist. Beide
// starten gleichzeitig; lauscht der Dienst später als der Web-Server (unter Last), meldete (a) sonst „Wächter, Web-Server und Dienst laufen“
// (nachgestellt mit 500 ms Verzögerung im Dienst).
async function engine(t, { ordner = wurzel, port } = {}) {
  port ??= await freierPort();
  const basis = `http://localhost:${port}`, srv = mitHuelle([join(ordner, 'server.mjs')], { cwd: ordner, stdio: ['ignore', 'ignore', 'pipe'], env: umgebung(port, t) });
  offen.push(srv);   // test.after beendet jeden Server, auch wenn ein Test vorher scheitert (sonst hielte er den Testlauf offen)
  // Nach Zeit statt nach Zahl der Versuche warten (20 s), und bei einem Fehlstart sagen, warum (einmal „Engine startet nicht“
  // unter Last nach 23,6 s, Grund nicht sichtbar, weil die Ausgabe des Servers verworfen wurde)
  let fehler = ''; srv.stderr.on('data', (d) => { fehler = (fehler + d).slice(-1500); });
  const bis20 = Date.now() + 20000;
  while (Date.now() < bis20) {
    if (srv.exitCode !== null) throw new Error(`Engine endete beim Start mit ${srv.exitCode}: ${fehler}`);
    try { await fetch(`${basis}/api/engine`); } catch { await warte(50); continue; }
    if (await bis(async () => { try { return !!(await stand(basis)).dienst.pid; } catch { return false; } }, 10000)) return { srv, basis, port };
    throw new Error(`Agenten-Dienst ist nach 10 s nicht erreichbar: ${fehler}`);
  }
  throw new Error(`Engine startet nicht (20 s): ${fehler}`);
}
const WIN = process.platform === 'win32';   // dort gibt es kein SIGTERM: Der Ersatz-Claude kann sein Ende nicht ins Protokoll schreiben
const beenden = async (srv) => { if (srv.exitCode !== null || srv.signalCode) return; if (WIN) await hoeflichBeenden(srv.pid); else srv.kill(); await new Promise((ok) => { srv.once('exit', ok); setTimeout(ok, 5000); }); };

// Live-Strom eines Gesprächs wie EventSource: endet er (Neustart), verbindet er sich nach 100 ms neu. aktuell = Verlauf aus dem letzten „anfang“
// (mit offenen Karten) und alles, was danach kam.
const LESER = new Set();
function mitlesen(basis, id) {
  const o = { aktuell: [], anfaenge: 0, laufend: '', zu: false, ab: null, basis }; LESER.add(o);
  (async () => {
    while (!o.zu) {
      try {
        o.ab = new AbortController();
        const r = await fetch(`${o.basis}/api/app/agent/${id}/live`, { signal: o.ab.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
        for (;;) {
          const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true });
          let i; while ((i = rest.indexOf('\n\n')) >= 0) {
            const b = rest.slice(0, i); rest = rest.slice(i + 2); if (!b.startsWith('data: ')) continue;
            const e = JSON.parse(b.slice(6));
            if (e.typ === 'anfang') { o.anfaenge++; o.offen = e.offen ?? []; o.aktuell = [...e.verlauf, ...o.offen.map((f) => ({ typ: 'frage', ...f }))]; o.laufend = e.laufend ?? ''; } else { o.aktuell.push(e); if (e.typ === 'stueck') o.laufend += e.text; }
          }
        }
      } catch { /* Neustart oder Ende */ }
      if (!o.zu) await warte(100);
    }
  })();
  o.typ = (t) => o.aktuell.filter((e) => e.typ === t);
  o.ende = () => { o.zu = true; o.ab?.abort(); };
  return o;
}
// Direkt an den Dienst (ohne Web-Server), wie es eine Seite täte: Host und JSON wie aus der Engine
const anDienst = (adresse, pfad, o) => new Promise((ok, nein) => {
  const k = JSON.stringify(o), r = request({ socketPath: adresse, path: pfad, method: 'POST', agent: false, headers: { Host: 'localhost:3400', ...fenster('http://localhost:3400'), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(k) } }, (a) => {
    let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; }); a.on('end', () => ok({ code: a.statusCode, ...JSON.parse(t || '{}') }));
  });
  r.on('error', nein); r.end(k);
});

const T = mkdtempSync(join(tmpdir(), 'neustart-'));
const lauf = (name) => { const t = join(T, name); return t; };
test.after(async () => { for (const l of LESER) l.ende(); for (const s of offen) await beenden(s); await warte(300); rmSync(T, { recursive: true, force: true }); });

test('(a) Web-Server startet neu, während ein Zug läuft: der Zug läuft weiter, sein Ende kommt im Chat an, kein Fehler', async () => {
  const t = lauf('a'), { srv, basis } = await engine(t);
  const vorher = await stand(basis);
  assert.ok(vorher.dienst.pid && vorher.web.pid && vorher.dienst.aktuell, 'Wächter, Web-Server und Dienst laufen');
  const { id } = await post(basis, '/api/app/agent/neu', {}), s = mitlesen(basis, id);
  const freigabe = join(t, 'zug-fertig');   // der Zug endet erst auf Freigabe des Tests (F-045): unter Last war er sonst schon fertig, bevor der Strom sich neu verband
  assert.equal((await post(basis, `/api/app/agent/${id}/senden`, { text: `Antworte lang DAUER 0 FREIGABE ${freigabe}` })).ok, true);
  assert.ok(await bis(() => s.laufend.includes('Erster Teil')), 'der Zug hat angefangen');
  // Schlimmster Fall für das Ende des alten Web-Servers: eine Verbindung mit halber Anfrage (Kopf nicht zu Ende). Ruhende Keep-Alive-Verbindungen
  // schließt der Server nach keepAliveTimeout, diese nicht: Er endet erst mit der Notbremse (web.mjs, aufhoeren). So prüft der Test die Frist
  // immer am schlimmsten Fall und nicht am Zufall, ob gerade eine Verbindung offen ist.
  const halb = connect(Number(new URL(basis).port), '127.0.0.1'); halb.on('error', () => { /* die Notbremse schließt sie */ });
  await new Promise((ok) => halb.once('connect', ok)); halb.write('GET /api/engine HTTP/1.1\r\nHost: localhost\r\n');
  const r = await post(basis, '/api/app/neustart', {}), neu = Date.now();
  assert.equal(r.ok, true, JSON.stringify(r)); assert.notEqual(r.web.pid, vorher.web.pid, 'neuer Web-Server'); assert.equal(r.dienst.stand, 'aktuell');
  assert.ok(await bis(() => s.anfaenge >= 2), 'der Live-Strom hat sich nach dem Neustart neu verbunden');
  assert.equal(s.typ('fertig').length, 0, 'der Zug läuft noch');
  writeFileSync(freigabe, 'weiter');
  assert.ok(await bis(() => s.typ('fertig').length === 1), 'das Ende des Zugs kam im Chat an');
  s.ende();
  const g = gespraech(t, id);
  assert.ok(g.verlauf.some((e) => e.typ === 'text' && e.text === 'Erster Teil der langen Antwort. Zweiter Teil der langen Antwort.'), 'die ganze Antwort steht im Verlauf');
  assert.deepEqual(fehlerIm(g), [], 'kein Fehler im Chat');
  assert.equal(protokoll(t).filter((z) => z.args).length, 1, 'derselbe Claude-Prozess, kein neuer Start');
  assert.ok(!protokoll(t).some((z) => z.signal), 'Claude bekam kein SIGTERM');
  const nachher = await stand(basis);
  assert.equal(nachher.dienst.pid, vorher.dienst.pid, 'derselbe Agenten-Dienst'); assert.equal(nachher.web.pid, r.web.pid);
  // Frist aus dem falschen Fall: Der alte Web-Server bliebe für immer. Er bekommt „aufhoeren“ gleich nach der Antwort auf den Neustart (server.mjs,
  // nachricht) und endet spätestens mit der Notbremse nach keepAliveTimeout (Node-Vorgabe 5000 ms) + 1500 ms = 6500 ms. Bis Vorlage 0.4.0 wartete der
  // Test 6000 ms ab dieser Zeile, also unter Umständen vor der Notbremse. Jetzt: ab der Antwort auf den Neustart doppelt so lang wie die Notbremse,
  // die zweite Hälfte für das Senden von „aufhoeren“ und das Ende des Prozesses unter Last.
  const NOTBREMSE = 5000 + 1500;
  assert.ok(!lebt(vorher.web.pid) || await bis(() => !lebt(vorher.web.pid), Math.max(0, neu + 2 * NOTBREMSE - Date.now())), `der alte Web-Server ist weg (${Date.now() - neu} ms nach dem Neustart)`);
  halb.destroy();
});

test('(b) Offene Karte übersteht den Neustart des Web-Servers und lässt sich danach beantworten', async () => {
  const t = lauf('b'), { srv, basis } = await engine(t);
  const { id } = await post(basis, '/api/app/agent/neu', {}), s = mitlesen(basis, id);
  await post(basis, `/api/app/agent/${id}/senden`, { text: 'Leg eine Datei an' });
  assert.ok(await bis(() => s.typ('frage').length === 1), 'Karte da');
  const frage = s.typ('frage')[0].frage, anfaenge = s.anfaenge;
  assert.equal((await post(basis, '/api/app/neustart', {})).ok, true);
  assert.ok(await bis(() => s.anfaenge > anfaenge), 'neu verbunden');
  assert.deepEqual(s.offen.map((f) => f.frage), [frage], 'die Karte ist nach dem Neustart noch offen (im „anfang“ des neuen Stroms)');
  assert.equal((await post(basis, `/api/app/agent/${id}/antwort`, { frage, erlauben: true })).ok, true, 'die Antwort geht an den laufenden Zug');
  assert.ok(await bis(() => s.typ('fertig').length === 1), 'Zug fertig');
  s.ende();
  assert.equal(protokoll(t).filter((z) => z.antwort).at(-1).antwort.behavior, 'allow');
  assert.deepEqual(fehlerIm(gespraech(t, id)), []);
});

test('(c) Sanfter Neustart des Dienstes wartet, bis kein Chat mehr arbeitet und keine Karte offen ist', async () => {
  const t = lauf('c'), { srv, basis } = await engine(t);
  const alt = (await stand(basis)).dienst.pid;
  const a = (await post(basis, '/api/app/agent/neu', {})).id, b = (await post(basis, '/api/app/agent/neu', {})).id, sa = mitlesen(basis, a), sb = mitlesen(basis, b);
  await post(basis, `/api/app/agent/${a}/senden`, { text: 'Leg eine Datei an' });
  assert.ok(await bis(() => sa.typ('frage').length === 1), 'A wartet auf eine Karte');
  const freigabe = join(t, 'b-fertig');   // B endet erst, wenn der Test es erlaubt, nicht nach fester Dauer
  await post(basis, `/api/app/agent/${b}/senden`, { text: `Arbeite lange DAUER 0 FREIGABE ${freigabe}` });
  assert.ok(await bis(() => sb.laufend.includes('Erster Teil')), 'B arbeitet');
  const r = await post(basis, '/api/app/neustart', { dienst: true });
  assert.equal(r.dienst.stand, 'wartet', JSON.stringify(r.dienst));
  assert.deepEqual(r.dienst.wartetAuf.map((x) => [x.id, x.status]).sort(), [[a, 'wartet'], [b, 'denkt']].sort());
  await warte(700);
  let st = await stand(basis);
  assert.equal(st.dienst.pid, alt, 'der Dienst läuft noch'); assert.equal(st.dienst.sanft, true);
  await post(basis, `/api/app/agent/${a}/antwort`, { frage: sa.typ('frage')[0].frage, erlauben: true });
  assert.ok(await bis(() => sa.typ('fertig').length === 1), 'A fertig');
  await warte(300);
  assert.equal(sb.typ('fertig').length, 0, 'B wartet noch auf seine Freigabe');
  assert.equal((await stand(basis)).dienst.pid, alt, 'B arbeitet noch: der Dienst wartet weiter');
  writeFileSync(freigabe, 'weiter');
  assert.ok(await bis(() => sb.typ('fertig').length === 1, 6000), 'B fertig');
  assert.ok(await bis(async () => { st = await stand(basis); return st.dienst.pid && st.dienst.pid !== alt; }, 6000), 'danach startet der Dienst neu');
  assert.ok(await bis(() => !lebt(alt), 5000), 'der alte Dienst ist weg');
  assert.equal(st.dienst.sanft, false);
  // Nach dem Neustart: Chat A geht weiter, Claude Code mit --resume
  const n = protokoll(t).filter((z) => z.args).length;
  await post(basis, `/api/app/agent/${a}/senden`, { text: 'Weiter DAUER 0' });
  assert.ok(await bis(() => sa.typ('fertig').length === 2), 'A antwortet nach dem Neustart');
  const z = protokoll(t).filter((x) => x.args);
  assert.equal(z.length, n + 1); assert.equal(z.at(-1).args[z.at(-1).args.indexOf('--resume') + 1], 'ersatz-sitzung', 'mit --resume');
  sa.ende(); sb.ende();
  for (const id of [a, b]) assert.deepEqual(fehlerIm(gespraech(t, id)), [], `kein Fehler in ${id === a ? 'A' : 'B'}`);
});

test('(d) Wächter beenden (wie die App beenden): der arbeitende Chat macht fertig, neue Züge beginnen nicht, dann endet der Dienst', async () => {
  const t = lauf('d'), { srv, basis } = await engine(t);
  const st = await stand(basis), pid = st.dienst.pid;
  const { id } = await post(basis, '/api/app/agent/neu', {}), s = mitlesen(basis, id);
  await post(basis, `/api/app/agent/${id}/senden`, { text: 'Arbeite lange DAUER 1500' });
  assert.ok(await bis(() => s.laufend.includes('Erster Teil')), 'der Zug läuft');
  s.ende(); await beenden(srv);
  await assert.rejects(fetch(`${basis}/api/engine`), 'der Web-Server ist weg');
  assert.ok(lebt(pid), 'der Dienst lebt noch');
  const r = await anDienst(st.dienst.adresse, `/api/app/agent/${id}/senden`, { text: 'Noch etwas' });
  assert.equal(r.code, 503); assert.match(r.fehler, /beendet/);
  assert.ok(await bis(() => gespraech(t, id).verlauf.some((e) => e.typ === 'fertig'), 5000), 'der Zug ist fertig geworden');
  assert.ok(await bis(() => !lebt(pid), 5000), 'danach endet der Dienst von selbst');
  const g = gespraech(t, id);
  assert.deepEqual(fehlerIm(g), [], 'kein Fehler, auch kein „Claude Code endete mit 143“');
  assert.ok(!g.verlauf.some((e) => e.typ === 'ich' && e.text === 'Noch etwas'), 'die Nachricht nach dem Beenden hat keinen Zug begonnen');
  assert.ok(g.verlauf.some((e) => e.typ === 'text' && /Zweiter Teil/.test(e.text)));
  assert.equal(protokoll(t).filter((z) => z.nachricht).length, 1, 'Claude bekam nur die eine Nachricht');
  if (!WIN) assert.ok(protokoll(t).some((z) => z.signal === 'SIGTERM'), 'Claude wurde nach dem Zug absichtlich beendet');
});

test('Ruhende Chats bekommen beim Beenden kein „Claude Code endete mit 143“ (Fehler Nr. 2 vom 11.11.2026)', async () => {
  const t = lauf('ruhe'), { srv, basis } = await engine(t);
  const pid = (await stand(basis)).dienst.pid, ids = [];
  for (const text of ['Hallo DAUER 0', 'Noch ein Chat DAUER 0']) {
    const { id } = await post(basis, '/api/app/agent/neu', {}); ids.push(id);
    await post(basis, `/api/app/agent/${id}/senden`, { text });
    assert.ok(await bis(() => existsSync(join(t, 'agent', `${id}.json`)) && gespraech(t, id).verlauf.some((e) => e.typ === 'fertig')));
  }
  await warte(100); await beenden(srv);
  assert.ok(await bis(() => !lebt(pid), 5000), 'der Dienst endet');
  for (const id of ids) assert.deepEqual(fehlerIm(gespraech(t, id)), [], 'keine Fehlermeldung im ruhenden Chat');
  if (!WIN) assert.equal(protokoll(t).filter((z) => z.signal === 'SIGTERM').length, 2, 'beide Claude-Prozesse absichtlich beendet');
});

test('Karte offen, Engine beendet, Probe-Ordner gelöscht: der Dienst endet und legt nichts neu an', async () => {
  const t = lauf('ordner-weg'), { srv, basis } = await engine(t);
  const pid = (await stand(basis)).dienst.pid, { id } = await post(basis, '/api/app/agent/neu', {}), s = mitlesen(basis, id);
  await post(basis, `/api/app/agent/${id}/senden`, { text: 'Leg eine Datei an' });
  assert.ok(await bis(() => s.typ('frage').length === 1), 'Karte offen');   // im Live-Strom: gespeichert wird das Gespräch erst später
  s.ende(); await beenden(srv); await warte(300);
  assert.ok(lebt(pid), 'mit offener Karte wartet der Dienst (falls die App wieder aufgeht)');
  rmSync(t, { recursive: true, force: true });
  assert.ok(await bis(() => !lebt(pid), 5000), 'ohne Ordner endet er');
  await warte(500);
  assert.ok(!existsSync(t), 'der Ordner bleibt weg');
});

test('Zug läuft, Engine beendet, Probe-Ordner gleich gelöscht: der Dienst macht fertig und legt den Ordner nicht neu an', async () => {
  const t = lauf('zug-ordner-weg'), { srv, basis } = await engine(t);
  const pid = (await stand(basis)).dienst.pid, { id } = await post(basis, '/api/app/agent/neu', {}), s = mitlesen(basis, id);
  await post(basis, `/api/app/agent/${id}/senden`, { text: 'Arbeite lange DAUER 1200' });
  assert.ok(await bis(() => s.laufend.includes('Erster Teil')), 'der Zug läuft');
  const t0 = Date.now();   // ab hier dauert der Zug noch 1200 ms
  s.ende(); await beenden(srv);
  assert.ok(lebt(pid), 'der Dienst macht den Zug noch fertig');
  // aufräumen kurz bevor der Zug endet, wie eine Prüfung, die gleich nach dem Ende ihres Servers löscht: Das Speichern am Ende des Zugs kommt so
  // meist vor der nächsten Prüfung des Dienstes (jede Sekunde), ob der Ordner noch da ist
  await warte(Math.max(0, t0 + 1100 - Date.now()));
  rmSync(t, { recursive: true, force: true });
  assert.ok(await bis(() => !lebt(pid), 6000), 'danach endet der Dienst');
  await warte(300);
  assert.ok(!existsSync(t), 'der Ordner bleibt weg (vorher legte das Speichern am Ende des Zugs ihn neu an)');
});

// Seit F-149 (Fenster-Schlüssel) übernimmt der neue Wächter den alten Dienst nicht mehr: Das interne Geheimnis steht nirgends auf Platte, die neue Sitzung
// kann es nicht kennen. Vorher ging der Chat ohne Bruch weiter. Jetzt: Der Zug läuft zu Ende und kommt im neuen Fenster an, Karten,
// Rechte und neue Nachrichten gehen erst wieder, wenn der alte Dienst von selbst geendet hat und der neue läuft.
test('App wieder geöffnet, während der Dienst ausklingt: der Zug macht fertig und kommt im neuen Fenster an; der alte Dienst nimmt den neuen Wächter nicht an (F-149), endet danach, der neue Dienst übernimmt', { timeout: 60000 }, async () => {
  const t = lauf('wieder'), e1 = await engine(t);
  const pid = (await stand(e1.basis)).dienst.pid, { id } = await post(e1.basis, '/api/app/agent/neu', {});
  const freigabe = join(t, 'zug-fertig');   // der Zug endet erst auf Freigabe des Tests, nicht nach fester Dauer (Gabrielle 2dbe62c)
  await post(e1.basis, `/api/app/agent/${id}/senden`, { text: `Arbeite lange DAUER 0 FREIGABE ${freigabe}` });
  await bis(() => protokoll(t).some((z) => z.nachricht));
  await beenden(e1.srv);
  const e2 = await engine(t);
  const st = await stand(e2.basis);
  assert.equal(st.dienst.pid, pid, 'der alte Dienst läuft noch'); assert.equal(st.dienst.ausklingen, true, 'er klingt weiter aus: Der neue Wächter gilt bei ihm nicht');
  const s = mitlesen(e2.basis, id);
  assert.equal(s.typ('fertig').length, 0, 'der Zug läuft noch');
  // Im neuen Fenster (mit dem Schlüssel der Hülle): Rechte ändern und neue Nachrichten gehen beim alten Dienst nicht, mit klarem Hinweis
  const modus = await post(e2.basis, `/api/app/agent/${id}/modus`, { modus: 'alles' });
  assert.equal(modus.code, 403, 'Rechte ändern geht beim alten Dienst nicht'); assert.match(modus.fehler, /vorigen Sitzung/);
  const nachricht = await post(e2.basis, `/api/app/agent/${id}/senden`, { text: 'Zu früh DAUER 0' });
  assert.equal(nachricht.code, 503); assert.match(nachricht.fehler, /vorigen Sitzung/);
  writeFileSync(freigabe, 'weiter');
  assert.ok(await bis(() => s.typ('fertig').length === 1, 6000), 'der Zug kommt im neuen Fenster an');
  assert.ok(await bis(() => !lebt(pid), 8000), 'danach endet der alte Dienst von selbst');
  assert.ok(await bis(async () => { try { const d = (await stand(e2.basis)).dienst; return !!d.pid && d.pid !== pid && d.ausklingen === false; } catch { return false; } }, 15000), 'der neue Wächter startet einen neuen Dienst');
  assert.equal((await post(e2.basis, `/api/app/agent/${id}/modus`, { modus: 'fragen' })).code, 200, 'jetzt gehen Rechte wieder');
  await post(e2.basis, `/api/app/agent/${id}/senden`, { text: 'Weiter DAUER 0' });
  assert.ok(await bis(() => gespraech(t, id).verlauf.filter((e) => e.typ === 'fertig').length === 2, 8000), 'und neue Nachrichten');
  s.ende();
  assert.deepEqual(fehlerIm(gespraech(t, id)), []);
  assert.equal(protokoll(t).filter((z) => z.args).length, 2, 'der zweite Zug läuft im neuen Dienst mit einem neuen Claude-Prozess weiter (--resume)');
});

test('Viele Anfragen während fünf Neustarts des Web-Servers: keine schlägt fehl (Dauer als Diagnose)', async (k) => {
  const t = lauf('dauer'), { srv, basis } = await engine(t);
  let gut = 0, schlecht = 0, laeuft = true;
  const feuer = (async () => { while (laeuft) { try { const r = await fetch(`${basis}/api/engine`); await r.arrayBuffer(); r.ok ? gut++ : schlecht++; } catch { schlecht++; } } })();
  const ms = [], gesamt = [];
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); const r = await post(basis, '/api/app/neustart', {}); gesamt.push(Math.round(performance.now() - t0)); assert.equal(r.ok, true); ms.push(r.web.ms); await warte(200); }
  laeuft = false; await feuer;
  k.diagnostic(`Web-Neustart (Wächter: Start bis Lauschen des neuen Web-Servers) in ms: ${ms.join(', ')}; ganze Anfrage /api/app/neustart in ms: ${gesamt.join(', ')}; Anfragen dabei: ${gut} gut, ${schlecht} fehlgeschlagen`);
  assert.equal(schlecht, 0, `${schlecht} von ${gut + schlecht} Anfragen schlugen fehl`);
});

test('Kopie des Projekts: geänderter Code des Dienstes wird erkannt, kaputter Code lässt den alten Teil laufen, geänderter Wächter wird gemeldet', { timeout: 60000 }, async () => {
  const t = lauf('kopie'), p = join(t, 'projekt');
  projektKopie(wurzel, p);   // alle Dateien, die Git kennt (F-115, F-119)
  const cfg = JSON.parse(readFileSync(join(p, 'engine.json'), 'utf8')); cfg.bereiche = []; writeFileSync(join(p, 'engine.json'), JSON.stringify(cfg));
  const { srv, basis } = await engine(t, { ordner: p });
  const pid = (await stand(basis)).dienst.pid;
  // Unverändert: nur der Web-Server
  assert.equal((await post(basis, '/api/app/neustart', {})).dienst.stand, 'aktuell');
  // Kaputter Web-Server: der neue startet nicht, der alte läuft weiter und antwortet
  const web = join(p, 'werkzeuge', 'web.mjs'), webAlt = readFileSync(web, 'utf8');
  writeFileSync(web, `${webAlt}\nkaputt(;\n`);
  let r = await post(basis, '/api/app/neustart', {});
  assert.equal(r.ok, false); assert.match(r.web.fehler, /endete beim Start/); assert.equal((await fetch(`${basis}/api/engine`)).status, 200, 'der alte Web-Server antwortet');
  writeFileSync(web, webAlt);
  // Kaputter Dienst: der Probelauf scheitert, der alte Dienst läuft weiter und nimmt Nachrichten an
  const dienst = join(p, 'werkzeuge', 'agent.mjs'), dienstAlt = readFileSync(dienst, 'utf8');
  writeFileSync(dienst, `${dienstAlt}\nexport const kaputt = ;\n`);
  r = await post(basis, '/api/app/neustart', {});
  assert.equal(r.dienst.stand, 'fehler', JSON.stringify(r.dienst)); assert.equal((await stand(basis)).dienst.pid, pid, 'der alte Dienst läuft weiter');
  const { id } = await post(basis, '/api/app/agent/neu', {});
  await post(basis, `/api/app/agent/${id}/senden`, { text: 'Geht es noch? DAUER 0' });
  assert.ok(await bis(() => existsSync(join(t, 'agent', `${id}.json`)) && gespraech(t, id).verlauf.some((e) => e.typ === 'fertig')), 'der alte Dienst arbeitet');
  // Geänderter Dienst (eine Zeile mehr in agent.mjs): erkannt, startet sanft neu
  writeFileSync(dienst, `${dienstAlt}\n// geändert für die Prüfung\n`);
  assert.equal((await stand(basis)).dienst.aktuell, false, 'Stand: Code geändert');
  r = await post(basis, '/api/app/neustart', {});
  assert.equal(r.dienst.stand, 'startet neu', JSON.stringify(r.dienst)); assert.equal(r.dienst.grund, 'Code geändert');
  assert.ok(await bis(async () => { const s = await stand(basis); return s.dienst.pid && s.dienst.pid !== pid && s.dienst.aktuell; }, 8000), 'neuer Dienst mit aktuellem Code');
  // Geänderter Wächter: wird gemeldet
  appendFileSync(join(p, 'server.mjs'), '\n// geändert für die Prüfung\n');
  r = await post(basis, '/api/app/neustart', {});
  assert.equal(r.ok, true); assert.equal(r.waechter.geaendert, true); assert.equal((await stand(basis)).waechter.aktuell, false);
});

test('Fremde Seite darf nicht neu starten; Befehl werkzeuge/neustart.mjs', async () => {
  const t = lauf('fremd'), { srv, basis, port } = await engine(t);
  const r = await fetch(`${basis}/api/app/neustart`, { method: 'POST', headers: { Origin: 'https://fremd.example', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  const befehl = (...a) => new Promise((ok) => { const k = spawn(process.execPath, [join(wurzel, 'werkzeuge', 'neustart.mjs'), ...(a.includes('--port') ? [] : ['--port', String(port)]), ...a], { stdio: ['ignore', 'pipe', 'pipe'] }); let aus = ''; k.stdout.on('data', (d) => { aus += d; }); k.on('close', (code) => ok({ code, aus })); });
  let b = await befehl();
  assert.equal(b.code, 0, b.aus); assert.match(b.aus, /Web-Server neu gestartet in \d+ ms/); assert.match(b.aus, /Code unverändert/);
  b = await befehl('--stand');
  assert.equal(b.code, 0); assert.match(b.aus, /Agenten-Dienst: pid \d+, Code aktuell/);
  b = await befehl('--dienst');
  assert.equal(b.code, 0, b.aus); assert.match(b.aus, /Neustart verlangt, kein Chat arbeitet: startet jetzt neu/);
  const leer = await freierPort();
  b = await befehl('--port', String(leer));
  assert.equal(b.code, 1); assert.match(b.aus, /läuft keine Engine/);
});

// Nur mit Baustein 3D-Render: ohne ihn gibt es keine Render-Sperre (Lösung der GabrielleEngine)
test('Laufende Render-Stufe sperrt den Web-Neustart; nach ihrem Ende geht er wieder', { skip: !mit3dRender && 'Baustein 3D-Render aus' }, async () => {
  const t = lauf('render-sperre'), { basis } = await engine(t);
  const ordner = join(t, 'aufnahmen', 'probe', 'film', 'stufen', 'skizze');
  mkdirSync(ordner, { recursive: true });
  const datei = join(ordner, 'stufe.json');
  writeFileSync(datei, JSON.stringify({ zustand: 'laeuft', pid: process.pid, start: Date.now() }));
  const vorher = await stand(basis);
  const r = await post(basis, '/api/app/neustart');
  assert.equal(r.code, 409); assert.match(r.fehler, /3D-Render/);
  assert.equal((await stand(basis)).web.pid, vorher.web.pid, 'der alte Web-Server läuft weiter');
  writeFileSync(datei, JSON.stringify({ zustand: 'fertig', ende: Date.now() }));
  const neu = await post(basis, '/api/app/neustart');
  assert.equal(neu.ok, true); assert.notEqual(neu.web.pid, vorher.web.pid);
});


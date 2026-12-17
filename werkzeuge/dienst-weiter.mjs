// Anfragen an den Agenten-Dienst weiterreichen (aus werkzeuge/web.mjs herausgezogen): ein Versuch über den
// Socket des Dienstes, die Entscheidung „noch einmal“ als reine Funktion und der Text der 502-Antwort. web.mjs läuft nur als Arbeiter des Wächters,
// darum stehen diese Teile hier, wo Tests sie ohne Server prüfen (tests/dienst-weiter.test.mjs).
import { request } from 'node:http';

// Socket fehlt oder nimmt nichts an: Der Dienst hat die Anfrage nie gesehen, jede Anfrage darf noch einmal.
const NIE_ANGEKOMMEN = new Set(['ECONNREFUSED', 'ENOENT']);
// Fehler der Verbindung: Codes des Betriebssystems (ECONNRESET, EPIPE, ETIMEDOUT …). Node meldet „socket hang up“ als ECONNRESET.
// Nicht dazu: Fehler im Programm (ERR_…) und eine kaputte Antwort des Dienstes (HPE_…): Die kämen beim zweiten Mal genauso.
const VERBINDUNG = /^E[A-Z0-9]+$/;

// Noch einmal versuchen?
//   methode: Verfahren der Anfrage; code: Fehlercode von Node; wiederverwendet: lief die Anfrage über eine schon benutzte Keep-Alive-Verbindung
//   (request.reusedSocket); live: der Live-Strom des Chats (eigene Verbindung, lange offen).
// - Nie angekommen: immer.
// - GET und HEAD ändern nichts: bei jedem Fehler der Verbindung, auch EPIPE (F-176: Der Dienst schließt eine freie Verbindung, während der
//   Web-Server sie gerade wieder nimmt; dieselbe Sache wie ECONNRESET auf einer wiederverwendeten Verbindung). Die Grenze setzt der Aufrufer
//   (DIENST_WARTEN in web.mjs).
// - Live-Strom: wie bisher nur bei ECONNRESET; sonst antwortet web.mjs mit einem leeren Strom, und der Browser verbindet sich selbst neu.
// - Alles andere (POST …) wie bisher nur bei ECONNRESET auf einer wiederverwendeten Verbindung: Dann hat der Dienst eine freie Verbindung
//   geschlossen, ohne die Anfrage zu lesen. EPIPE gilt bei POST nicht als „nie gelesen“: Gemessen am 16.11.2026 (Kommentar in
//   web.mjs bei ZUM_DIENST) kam „write EPIPE“, obwohl der Dienst alles gelesen, ausgeführt und mit 200 geantwortet hatte. Ein zweiter Versuch
//   führte die Anfrage dann doppelt aus.
export function nochmal({ methode = 'GET', code = '', wiederverwendet = false, live = false } = {}) {
  if (NIE_ANGEKOMMEN.has(code)) return true;
  if (live) return code === 'ECONNRESET';
  if (methode === 'GET' || methode === 'HEAD') return VERBINDUNG.test(String(code));
  return code === 'ECONNRESET' && wiederverwendet === true;
}

// Text der 502-Antwort: mit dem Fehlercode, damit der nächste Fall beweisbar ist (F-176: „502 statt 403“, der Code stand in keiner Ausgabe)
export function dienstFehler(e) {
  const code = String(e?.code ?? ''), text = String(e?.message ?? e ?? 'unbekannter Fehler');
  return { fehler: `Agenten-Dienst: ${text}${code && !text.includes(code) ? ` (${code})` : ''}`, ...(code ? { code } : {}) };
}

// Ein Versuch über den Socket: { antwort, anfrage } | { nochmal: true, code? } | { fehler }
//   adresse: Socket oder Pipe des Dienstes; agent: Keep-Alive-Agent (false: eigene Verbindung); kopf: fertige Kopfzeilen
// Antwortet der Dienst 503 mit „X-Dienst: zu“, startet er gerade neu und hat nichts getan: noch einmal.
export function versuch({ adresse, agent = false, methode = 'GET', ziel, kopf = {}, koerper = null, live = false }) {
  return new Promise((ok) => {
    const r = request({ socketPath: adresse, path: ziel, method: methode, headers: kopf, agent }, (a) => {
      if (a.statusCode === 503 && a.headers['x-dienst'] === 'zu') { a.resume(); return ok({ nochmal: true }); }
      ok({ antwort: a, anfrage: r });
    });
    r.on('error', (e) => ok(nochmal({ methode, code: e.code, wiederverwendet: r.reusedSocket === true, live }) ? { nochmal: true, code: e.code } : { fehler: e }));
    r.end(koerper ?? undefined);
  });
}

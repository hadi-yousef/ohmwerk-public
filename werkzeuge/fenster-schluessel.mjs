// auslösen darf, zusätzlich einen Schlüssel im Kopf X-Engine-Fenster, den nur das Fenster kennt:
//   Hülle (Mac, Windows):  Die Hülle würfelt den Schlüssel beim Start, gibt ihn nur ihrem Fenster (Skript beim Anlegen des Dokuments, nur für die eigene
//                          Seite /app/) und dem Wächter über dessen Standardeingabe (geerbte Leitung, ENGINE_FENSTER_LEITUNG=1). Nie auf Platte, nie
//                          in der Umgebung, nie in der Befehlszeile.
//                          bekommt dafür einen eigenen Schlüssel. Ohne Terminal (Prüfungen, Probe-Server der Agenten) gibt es keinen Code.
//   Alte Hülle (startet den Wächter mit ENGINE_ELTERN, aber ohne Leitung): Köpfe wie bisher, bis die App neu gebaut ist („alt“, steht in /api/app/fenster).
// Der Agenten-Dienst kennt die Schlüssel der Fenster nicht. Der Web-Server prüft das Fenster und bürgt beim Dienst mit einem zweiten, internen Geheimnis,
// das der Wächter würfelt und beiden über geerbte Leitungen gibt (Web-Server: Nachricht von node:cluster, Dienst: Standardeingabe). Wer den Socket des
// Dienstes direkt anspricht, hat es nicht.
// Dieses Modul lädt der Wächter (server.mjs): Änderungen wirken erst nach Beenden und Öffnen der App.
//   zufall()                    → neuer Schlüssel (32 Byte, base64url)
//   zeileLesen(strom, ms)       → erste Zeile eines Stroms, '' bei Ende oder Frist
//   schluesselAus(zeile)        → Schlüssel aus der Zeile der Hülle ('' wenn keiner)
//   gleich(a, b)                → Vergleich ohne Zeitunterschied
//   fensterLager({ huelle, terminal, jetzt }) → Schlüssel und Codes im Wächter
//   debugZu()                   → der Prozess öffnet auf SIGUSR1 keinen Debug-Anschluss mehr
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const KOPF = 'x-engine-fenster';
export const zufall = () => randomBytes(32).toString('base64url');
const hash = (t) => createHash('sha256').update(String(t)).digest();
export const gleich = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length > 0 && b.length > 0 && timingSafeEqual(hash(a), hash(b));

// Die Windows-Hülle schreibt mit .NET; je nach Zeichensatz der Konsole steht davor eine Bytemarke. Darum: die erste Folge erlaubter Zeichen.
export const schluesselAus = (zeile) => /[A-Za-z0-9_-]{32,200}/.exec(String(zeile ?? ''))?.[0] ?? '';

export function zeileLesen(strom, ms = 5000) {
  return new Promise((ok) => {
    let t = '', fertig = false;
    const ende = () => { if (fertig) return; fertig = true; clearTimeout(uhr); strom.off('data', daten); strom.off('end', ende); strom.off('error', ende); try { strom.destroy(); } catch { /* schon zu */ } const i = t.indexOf('\n'); ok(i >= 0 ? t.slice(0, i) : t); };
    const daten = (d) => { t += d; if (t.includes('\n') || t.length > 4096) ende(); };
    const uhr = setTimeout(ende, ms);
    try { strom.setEncoding('utf8'); strom.on('data', daten); strom.on('end', ende); strom.on('error', ende); strom.resume?.(); } catch { ende(); }
  });
}

// Codes zum Eintippen: 8 Zeichen aus 32 (ohne I, O, 0, 1), also 32^8 = 1 099 511 627 776 Möglichkeiten. Nach FALSCH_MAX falschen Versuchen ruht das
// Koppeln SPERRE_MS lang; damit sind höchstens FALSCH_MAX Versuche je SPERRE_MS möglich.
const ZEICHEN = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const FALSCH_MAX = 5, SPERRE_MS = 60e3, CODE_FRIST_MS = 300e3, CODES_MAX = 3, SCHLUESSEL_MAX = 50;
const codeNeu = () => Array.from({ length: 8 }, () => ZEICHEN[randomInt(ZEICHEN.length)]).join('');
export const codeForm = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
export const codeLesen = (t) => String(t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// art: 'huelle' (Schlüssel der Hülle), 'code' (ohne Hülle, Code aus dem Terminal), 'alt' (alte Hülle ohne Leitung: Köpfe wie bisher)
export function fensterLager({ huelle = '', alt = false, terminal = null, jetzt = Date.now } = {}) {
  const intern = zufall(), schluessel = new Set(huelle ? [huelle] : []), codes = new Map();   // code → { bis, terminal }
  const art = huelle ? 'huelle' : alt ? 'alt' : 'code';
  let falsch = 0, gesperrtBis = 0;
  const zeigen = (code) => { if (terminal?.isTTY) terminal.write(`Browser-Fenster freischalten: Code ${codeForm(code)} (gilt einmal; im Browser eingeben, sobald er danach fragt)\n`); };
  function neuerCode({ imTerminal = false } = {}) {
    for (const [c, e] of codes) if (e.bis && e.bis < jetzt()) codes.delete(c);
    while (codes.size >= CODES_MAX) codes.delete(codes.keys().next().value);
    const code = codeNeu(); codes.set(code, { bis: imTerminal ? 0 : jetzt() + CODE_FRIST_MS, terminal: imTerminal });
    if (imTerminal) zeigen(code);
    return codeForm(code);
  }
  function koppeln(eingabe) {
    if (jetzt() < gesperrtBis) return { fehler: `Zu viele falsche Codes. In ${Math.ceil((gesperrtBis - jetzt()) / 1000)} s noch einmal versuchen.`, code: 429 };
    const c = codeLesen(eingabe);
    let treffer = null; for (const [k, e] of codes) if (gleich(k, c) && (!e.bis || e.bis >= jetzt())) treffer = [k, e];
    if (!treffer) {
      if (++falsch >= FALSCH_MAX) { falsch = 0; gesperrtBis = jetzt() + SPERRE_MS; }
      return { fehler: codes.size ? 'Der Code stimmt nicht oder wurde schon benutzt.' : 'Für diese Engine gibt es gerade keinen Code. Karten und Rechte gehen im Fenster der App.', code: 403 };
    }
    codes.delete(treffer[0]); falsch = 0;
    const neu = zufall(); schluessel.add(neu);
    while (schluessel.size > SCHLUESSEL_MAX) { const erster = [...schluessel].find((s) => s !== huelle); if (!erster) break; schluessel.delete(erster); }
    if (treffer[1].terminal && terminal?.isTTY) neuerCode({ imTerminal: true });   // der nächste Code für ein weiteres Fenster
    return { schluessel: neu };
  }
  if (art === 'code' && terminal?.isTTY) neuerCode({ imTerminal: true });
  return { intern, art, schluessel: () => [...schluessel], gilt: (s) => [...schluessel].some((x) => gleich(x, s)), neuerCode, koppeln, offen: () => codes.size };
}

// Node öffnet auf SIGUSR1 einen Debug-Anschluss auf 127.0.0.1:9229 (gemessen am 18.11.2026, Node 26.7.0: „Debugger listening on ws://127.0.0.1:9229/…“).
// Darüber ließe sich im Prozess Code ausführen und jedes Geheimnis lesen. Mit einem eigenen Horcher für SIGUSR1 öffnet Node ihn nicht (gemessen: kein
// lauschender Port). War er schon offen (Signal vor dem Horcher, Start mit --inspect), wird er geschlossen. Unter Windows gibt es SIGUSR1 nicht.
export async function debugZu(log = () => {}) {
  if (process.platform !== 'win32') try { process.on('SIGUSR1', () => {}); } catch { /* Signal unbekannt */ }
  try { const inspector = await import('node:inspector'); if (inspector.url()) { inspector.close(); log('Debug-Anschluss dieses Prozesses geschlossen (F-149)'); } } catch { /* Node ohne Inspector */ }
}
// Schalter für Kindprozesse von Node, damit SIGUSR1 dort von Anfang an nichts öffnet (Node ab 22.14 und 23.7; ältere kennen ihn nicht)
export const debugSchalter = () => (process.allowedNodeEnvironmentFlags.has('--disable-sigusr1') ? ['--disable-sigusr1'] : []);

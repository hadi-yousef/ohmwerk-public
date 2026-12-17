// Heimat der Engine: Laufzeit-Werte einer Engine A wanderten in den Prozessbaum einer Engine B. Öffnet A die App von B (open gibt
// die Umgebung weiter) oder startet ein Agent im Chat von A in B `npm start`, dann nahm der Wächter von B den Agenten-Ordner, den Port und den
// Datenordner von A: Der Dienst von A wies ihn ab, und B hatte keinen eigenen. Dieselbe Klasse kam vorher einzeln (F-008, F-042, F-095, F-128).
// Grundsatz: Ein Wächter nimmt Laufzeit-Werte nur an, wenn sie zu seiner eigenen Engine gehören. Bewusst gesetzte Werte (Probe-Server der Pflichtprüfung
// und der Tests: eigener PORT, Ordner im Temp-Ordner) gelten weiter. Unterschieden wird am Wert, denn ob ein Wert geerbt oder gesetzt ist, sieht niemand.
//  R1 Interne Werte nie von außen (nur mit { waechter: true }): Was der Wächter, der Agenten-Dienst oder der Agent-Chat nur für die eigenen Kinder setzt
//     (INTERN), verwirft der Wächter beim Start immer. Nicht dazu: ENGINE_ELTERN und ENGINE_FENSTER_LEITUNG (setzt die Hülle für ihren Server),
//     ENGINE_AGENT_ORDNER (setzen Prüfungen bewusst), ENGINE_GESPRAECH und ENGINE_AGENT_KONTO (Marken einer Agenten-Sitzung, die eigeneUmgebung() in
//     werkzeuge/plattform.mjs braucht, um das Konto des Agenten nicht zu erben, F-042).
//  R2 Fremdes Kennzeichen: Der Wächter gibt seinen Kindern ENGINE_HEIMAT (eigene Wurzel, echter Pfad), ENGINE_HEIMAT_DATEN (Datenordner, wenn er nicht
//     die Wurzel ist) und ENGINE_HEIMAT_PORT (sein Port, sobald bekannt). Trägt die Umgebung das Kennzeichen einer anderen Engine, fällt jeder Wert weg
//     (ENGINE_*, AUFNAHMEN_ORDNER), der ein Pfad in deren Wurzel oder Datenordner ist, auch in einer Liste mit Trennzeichen, und PORT, wenn er deren
//     Port ist (Kennzeichen oder engine.json). Werte außerhalb (Temp-Ordner, anderer Port) bleiben: Die hat jemand bewusst gesetzt.
//  R3 Ohne Kennzeichen (ältere Engines kennen es nicht): Ein Pfad, dessen nächster Ordner mit engine.json nicht die eigene Wurzel ist, fällt weg, ebenso
//     ein PORT gleich dem Port dieser Engine. Liegen Engines ineinander, gilt der tiefste Ordner (eine Engine im Ordner einer anderen ist eine eigene).
//  PATH (nur Wächter): Einträge in einer fremden Engine fallen weg, die übrigen bleiben in ihrer Reihenfolge. Sonst lag der Riegel des Agent-Chats von A
//     (werkzeuge/riegel, vorne im PATH von Codex) vorne im PATH aller Agenten von B: git push, curl und open fragten dann den Dienst von A oder liefen
//     im Kreis (der Riegel von B reichte an den von A weiter, der wieder bei B fragte).
//  PORT bleibt, wenn eine Hülle startet (ENGINE_ELTERN): Mac- und Windows-Hülle setzen ihn selbst.
// Verglichen wird mit echten Pfaden (/tmp und /private/tmp, /var und /private/var), auch für Ordner, die es noch nicht gibt.
// Gemeldet werden nur Namen, nie Werte (eine Zeile auf stderr).
//   fremdeWerte(env, wurzel, { waechter })   → { namen, pfad }: was wegfällt (pfad: neuer PATH oder null), ändert nichts
//   heimatPruefen(wurzel, { waechter, env }) → wendet es auf env (Vorgabe process.env) an und meldet es
//   heimatSetzen(env, { wurzel, daten, port }) → setzt das eigene Kennzeichen für die Kinder
// Nur node:fs und node:path: Der Wächter bindet es als Erstes ein (werkzeuge/heimat-waechter.mjs), bevor irgendein Modul die Umgebung liest.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const HEIMAT = 'ENGINE_HEIMAT', HEIMAT_DATEN = 'ENGINE_HEIMAT_DATEN', HEIMAT_PORT = 'ENGINE_HEIMAT_PORT';
// R1: setzt nur die eigene Engine für ihre Kinder (server.mjs: Dienst und Web-Server; agent.mjs: App-Werkzeuge und Riegel der Agenten)
export const INTERN = Object.freeze(['ENGINE_DIENST_ADRESSE', 'ENGINE_DIENST_CODE', 'ENGINE_FENSTER', 'ENGINE_WEB_NEU', 'ENGINE_WEB_RUHE_MS',
  'ENGINE_AKTION_SCHLUESSEL', 'ENGINE_RIEGEL', 'ENGINE_RIEGEL_ADRESSE', 'ENGINE_RIEGEL_GESPRAECH', 'ENGINE_RIEGEL_NODE']);
const KENNZEICHEN = new Set([HEIMAT, HEIMAT_DATEN, HEIMAT_PORT]);
// Eigene Laufzeit-Namen einer Engine außerhalb von ENGINE_*: engine.json → heimat.namen, ein Name ("LOCAL_HOST_PORT") oder eine
// Vorsilbe mit _ am Ende ("LOCAL_"). Sie zählen wie ENGINE_*: hier für die eigene und die gekennzeichnete fremde Engine, in fremdeUmgebung() (plattform.mjs)
// für die eigene (dort mit eigener Kopie der Regel, eigeneNamen(), damit plattform.mjs allein kopiert werden kann). Ungültige Einträge (nur A–Z, 0–9, _,
// kein Name des Systems) zählen nicht.
const SYSTEM = /^(PATH|HOME|USER|SHELL|TMPDIR|TEMP|TMP|LANG|PWD|NODE_|NPM_|DYLD_|LD_|LC_)/;
const NAMEN_CACHE = new Map();
export function eigeneLaufzeitNamen(wurzel) {
  if (!wurzel) return [];
  if (!NAMEN_CACHE.has(wurzel)) {
    let l = []; try { l = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).heimat?.namen ?? []; } catch { /* ohne engine.json */ }
    NAMEN_CACHE.set(wurzel, (Array.isArray(l) ? l : []).filter((n) => typeof n === 'string' && /^[A-Z][A-Z0-9_]*$/.test(n) && !SYSTEM.test(n) && n !== 'ENGINE_' && !n.startsWith('ENGINE_HEIMAT')));
  }
  return NAMEN_CACHE.get(wurzel);
}
const giltFuer = (namen) => (k) => !KENNZEICHEN.has(k) && (k.startsWith('ENGINE_') || k === 'AUFNAHMEN_ORDNER' || namen.some((n) => (n.endsWith('_') ? k.startsWith(n) : k === n)));

// Echter Pfad, auch wenn es ihn (noch) nicht gibt: echter Pfad des nächsten vorhandenen Ordners darüber, der Rest angehängt
export function echt(p) {
  const voll = resolve(p), rest = [];
  for (let a = voll; ;) {
    try { return join(realpathSync(a), ...rest); } catch { /* gibt es nicht */ }
    const o = dirname(a); if (o === a) return voll;
    rest.unshift(basename(a)); a = o;
  }
}
// Liegt pfad in ordner (oder ist er es)? Über relative(), unter Windows ohne Unterschied der Groß- und Kleinschreibung
export function drin(pfad, ordner) { const r = relative(ordner, pfad); return r === '' || (r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r)); }
const gleich = (a, b) => relative(a, b) === '';
// Pfade in einem Wert: ganze Pfade, Listen mit Trennzeichen (ENGINE_AGENTEN_WURZELN) und JSON-Objekte mit Pfaden (pflicht.probeUmgebung mit Objekt,
// werkzeuge/check-erweiterungen.mjs); Adressen wie http://… sind keine Pfade
function pfadeIn(wert) {
  const t = String(wert);
  if (t.startsWith('{')) { try { return Object.values(JSON.parse(t)).flatMap((x) => (typeof x === 'string' ? pfadeIn(x) : [])); } catch { /* kein JSON */ } }
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? [] : t.split(delimiter).filter((x) => x && isAbsolute(x));
}
// Port einer Engine aus ihrer engine.json, sonst null
function portVon(wurzel) { try { return Number(JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).port) || null; } catch { return null; } }
// Nächster Ordner mit engine.json über dem (echten) Pfad, ihn selbst eingeschlossen, oder null
function naechsteEngine(e) {
  for (let a = e; ; a = dirname(a)) { if (existsSync(join(a, 'engine.json'))) return a; if (dirname(a) === a) return null; }
}

// Was aus env wegfällt, damit nur Werte der Engine in wurzel bleiben. Ändert env nicht.
export function fremdeWerte(env, wurzel, { waechter = false } = {}) {
  const eigen = echt(wurzel), weg = new Set(), ports = new Set();
  if (waechter) for (const k of INTERN) if (env[k] !== undefined) weg.add(k);
  const marke = env[HEIMAT] && isAbsolute(env[HEIMAT]) ? echt(env[HEIMAT]) : null;
  const gilt = giltFuer([...eigeneLaufzeitNamen(wurzel), ...(marke ? eigeneLaufzeitNamen(marke) : [])]);   // F-186
  if (marke && gleich(marke, eigen)) return { namen: [...weg], pfad: null };   // eigenes Kennzeichen: alles stammt aus dieser Engine
  // Kandidaten für den Besitzer eines Pfads; der tiefste, der ihn enthält, gewinnt
  const fremd = [];
  if (marke) {
    fremd.push({ ordner: marke, wurzel: marke });
    if (env[HEIMAT_DATEN] && isAbsolute(env[HEIMAT_DATEN])) fremd.push({ ordner: echt(env[HEIMAT_DATEN]), wurzel: marke });
    ports.add(portVon(marke)); ports.add(Number(env[HEIMAT_PORT]) || null);
  }
  // Fremde Engine, der der Pfad gehört, oder null (eigener Pfad oder außerhalb jeder Engine)
  const besitzer = (p) => {
    const e = echt(p), naechste = naechsteEngine(e);
    const kandidaten = [{ ordner: eigen, wurzel: null }, ...fremd, ...(naechste ? [{ ordner: naechste, wurzel: gleich(naechste, eigen) ? null : naechste }] : [])];
    let best = null;
    for (const k of kandidaten) if (drin(e, k.ordner) && (!best || k.ordner.length > best.ordner.length || (k.ordner.length === best.ordner.length && !k.wurzel))) best = k;
    return best?.wurzel ?? null;
  };
  for (const [k, v] of Object.entries(env)) {
    if (!gilt(k) || weg.has(k) || typeof v !== 'string') continue;
    const engines = pfadeIn(v).map(besitzer).filter(Boolean);
    if (engines.length) { weg.add(k); for (const w of engines) ports.add(portVon(w)); }
  }
  let pfad = null;
  if (waechter && env.PATH) {
    const teile = String(env.PATH).split(delimiter);
    const bleibt = teile.filter((t) => { const w = t && isAbsolute(t) ? besitzer(t) : null; if (w) ports.add(portVon(w)); return !w; });
    if (bleibt.length !== teile.length) pfad = bleibt.join(delimiter);
  }
  ports.delete(null);
  if (env.PORT && !env.ENGINE_ELTERN && ports.has(Number(env.PORT))) weg.add('PORT');
  return { namen: [...weg], pfad };
}

// Auf env anwenden (Vorgabe process.env) und in einer Zeile melden, nur Namen
export function heimatPruefen(wurzel, { waechter = false, env = process.env, melden = (t) => process.stderr.write(`${t}\n`) } = {}) {
  const r = fremdeWerte(env, wurzel, { waechter });
  for (const k of r.namen) delete env[k];
  if (r.pfad !== null) env.PATH = r.pfad;
  const was = [...r.namen, ...(r.pfad !== null ? ['PATH (Einträge in einer fremden Engine)'] : [])];
  if (was.length && melden) melden(`Umgebung: ${was.join(', ')} verworfen, gehört nicht zu dieser Engine`);
  return r;
}

// Eigenes Kennzeichen für alle Kinder (Dienst, Web-Server, Agenten und was sie starten)
export function heimatSetzen(env, { wurzel, daten = wurzel, port = null }) {
  env[HEIMAT] = echt(wurzel);
  if (daten && !gleich(echt(daten), env[HEIMAT])) env[HEIMAT_DATEN] = resolve(daten); else delete env[HEIMAT_DATEN];
  if (port) env[HEIMAT_PORT] = String(port); else delete env[HEIMAT_PORT];
  return env;
}

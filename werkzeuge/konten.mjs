// 11.11.2026: „wie bei t3 wählen können ob es mit team claude oder privat läuft“). Dieselben Konten wie in T3: aus dessen Einstellungen (~/.t3/userdata/settings.json, providerInstances mit
// driver „claudeAgent“: displayName, config.homePath; ohne homePath ist es die Anmeldung des Rechners ~/.claude). Ohne T3: ~/.claude als
// „Privat“ und, wenn es ihn gibt, ~/.claude-team als „Team“. Ein Konto ist ein Ordner von Claude Code (CLAUDE_CONFIG_DIR).
// Kennung eines Kontos = sein Ordner mit ~ („~/.claude-team“): bleibt gleich, auch wenn T3 es umbenennt. Aus der T3-Datei wird nur gelesen,
// was hier steht (driver, displayName, enabled, homePath), nie Schlüssel oder Kennwörter anderer Anbieter.
//   konten()                         → [{ id, name, t3, ordner, standard }]   standard: ~/.claude, das Kind läuft dann ohne CLAUDE_CONFIG_DIR
//   kontoUmgebung(konto, env)        → Umgebung für Claude Code: CLAUDE_CONFIG_DIR des Kontos, beim Standard ohne (sonst suchte Claude Code die
//                                      Anmeldung in ~/.claude/.claude.json statt in ~/.claude.json); dazu die Konto-Marke ENGINE_AGENT_KONTO
//   chatKonto(env)                   → Konto aus der Marke, also das Konto des Chats, in dem ein Befehl läuft; ohne Chat null
//   sitzungKopieren({ sitzung, wurzel, nach }) → die neueste Fassung einer Sitzung (projects/<Ordnername>/<sitzung>.jsonl samt gleichnamigem
//                                      Ordner) aus allen Konten ins Konto „nach“ KOPIEREN, nie verschieben oder löschen; weiter geht es dort mit
// --resume. Eine abweichende ältere Fassung im Ziel kommt vorher in den Papierkorb.
// Ohne T3 und ohne ~/.claude-team (anderer Rechner, Windows) bleibt genau ein Konto: ~/.claude, die Anmeldung des Rechners (Kind ohne CLAUDE_CONFIG_DIR).
// Ein anderes Konto gezielt für die ganze Engine: ENGINE_CLAUDE_KONTO=<Ordner> (plattform.mjs, eigeneUmgebung), es steht dann auch in der Liste.
// Umlenken für Prüfungen: ENGINE_T3_EINSTELLUNGEN (Datei von T3), ENGINE_KONTEN_HEIM (Benutzerordner für ~ und ~/.claude).
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { papierkorb } from './plattform.mjs';

const heimVon = () => process.env.ENGINE_KONTEN_HEIM || homedir();
const t3Datei = (heim) => process.env.ENGINE_T3_EINSTELLUNGEN || join(heim, '.t3', 'userdata', 'settings.json');
export const projektName = (pfad) => String(pfad).replace(/[^A-Za-z0-9]/g, '-');   // so benennt Claude Code den Ordner eines Projekts
const kurzVon = (p, heim) => { const r = relative(heim, p); return r && !r.startsWith('..') && !isAbsolute(r) ? `~/${r}` : p; };
const ausTilde = (p, heim) => (p === '~' ? heim : p.startsWith('~/') ? join(heim, p.slice(2)) : isAbsolute(p) ? p : resolve(heim, p));
// „ClaudePrivat“ → „Privat“, „Claude Team“ → „Team“; ohne Namen: Privat für ~/.claude, sonst der Ordnername
const kurzName = (t3, standard, ordner) => { const n = String(t3 ?? '').trim().replace(/^Claude(?=[\s_-]*[A-ZÄÖÜ0-9])[\s_-]*/, ''); return n && n !== 'Claude' ? n : standard ? 'Privat' : basename(ordner).replace(/^\.claude-?/, '') || basename(ordner); };

export function konten() {
  const heim = heimVon(), standardOrdner = join(heim, '.claude'), aus = [];
  const dazu = (ordner, t3) => {
    const o = resolve(ordner); if (aus.some((k) => k.ordner === o)) return;
    const standard = o === standardOrdner;
    aus.push({ id: kurzVon(o, heim), name: kurzName(t3, standard, o), t3: t3 || (standard ? 'Claude' : basename(o)), ordner: o, standard });
  };
  let t3 = null; try { t3 = JSON.parse(readFileSync(t3Datei(heim), 'utf8'))?.providerInstances; } catch { /* kein T3 */ }
  for (const p of Object.values(t3 && typeof t3 === 'object' ? t3 : {})) {
    if (p?.driver !== 'claudeAgent' || p.enabled === false) continue;
    const h = typeof p.config?.homePath === 'string' && p.config.homePath.trim() ? ausTilde(p.config.homePath.trim(), heim) : standardOrdner;
    dazu(h, typeof p.displayName === 'string' ? p.displayName : '');
  }
  if (!aus.length) { dazu(standardOrdner, 'ClaudePrivat'); if (existsSync(join(heim, '.claude-team'))) dazu(join(heim, '.claude-team'), 'ClaudeTeam'); }
  // Gezielt gesetztes Konto der Engine (ENGINE_CLAUDE_KONTO), das T3 nicht kennt: als eigenes Konto dazu
  if (process.env.ENGINE_CLAUDE_KONTO) dazu(ausTilde(process.env.ENGINE_CLAUDE_KONTO, heim), '');
  return aus;
}
// Konto aus Kennung (auch als Ordner geschrieben); unbekannt → null
export function kontoVon(id, alle = konten()) {
  if (typeof id !== 'string' || !id) return null;
  const heim = heimVon(), o = ausTilde(id, heim);
  return alle.find((k) => k.id === id || k.ordner === o) ?? null;
}
// Vorgabe, wenn ein Gespräch kein Konto gewählt hat: das gezielt gesetzte (ENGINE_CLAUDE_KONTO), sonst die Anmeldung des Rechners, sonst das erste
export function kontoStandard(alle = konten()) {
  const heim = heimVon(), gezielt = process.env.ENGINE_CLAUDE_KONTO ? ausTilde(process.env.ENGINE_CLAUDE_KONTO, heim) : null;
  return (gezielt && alle.find((k) => k.ordner === resolve(gezielt))) || alle.find((k) => k.standard) || alle[0] || null;
}
// Claude Code aufruft, aber über Privat (dort am Limit). eigeneUmgebung() verwirft CLAUDE_CONFIG_DIR aus Agenten-Sitzungen (F-008), weil es meist
// nimmt chatKonto() ?? Vorgabe des Agent-Chats ?? kontoStandard() und startet mit kontoUmgebung(konto, eigeneUmgebung()). In der Vorlage selbst
// starten nur der Chat und das Lernen aus Gesprächen (werkzeuge/erkenntnisse.mjs, Vorgabe des Chats) Claude Code; die Marke ist für
// Werkzeuge, die eine Engine dazubaut.
export const KONTO_MARKE = 'ENGINE_AGENT_KONTO';
export function kontoUmgebung(konto, env) {
  const e = { ...env };
  if (!konto) return e;
  if (konto.standard) delete e.CLAUDE_CONFIG_DIR; else e.CLAUDE_CONFIG_DIR = konto.ordner;
  e[KONTO_MARKE] = konto.ordner;   // auch für die Anmeldung des Rechners: eine alte Marke weicht
  return e;
}
export const chatKonto = (env = process.env, alle = konten()) => kontoVon(env[KONTO_MARKE], alle);

// ── Sitzung beim Wechsel des Kontos mitnehmen ──
// Kopiert von → ziel. Steht im Ziel schon etwas anderes, das nicht der Anfang der neuen Fassung ist (dort ging es anders weiter), kommt es
// zuerst in den Papierkorb. Ist das Ziel der Anfang (der übliche Fall: die Sitzung ging nur im anderen Konto weiter), geht nichts verloren.
function sicherKopieren(von, ziel, korb, gesichert) {
  mkdirSync(dirname(ziel), { recursive: true });
  if (existsSync(ziel)) {
    const a = readFileSync(von), b = readFileSync(ziel);
    if (a.equals(b)) return false;
    if (!(a.length >= b.length && a.subarray(0, b.length).equals(b))) {
      const k = korb(ziel); mkdirSync(dirname(k), { recursive: true }); copyFileSync(ziel, k); gesichert.push(k);
    }
  }
  copyFileSync(von, ziel); return true;
}
function baumKopieren(von, ziel, korb, gesichert) {
  let n = 0;
  for (const e of readdirSync(von, { withFileTypes: true })) {
    const a = join(von, e.name), b = join(ziel, e.name);
    if (e.isDirectory()) n += baumKopieren(a, b, korb, gesichert);
    else if (e.isFile() && sicherKopieren(a, b, korb, gesichert)) n++;
  }
  return n;
}
const echt = (p) => { try { return realpathSync(p); } catch { return p; } };
export function sitzungKopieren({ sitzung, wurzel, nach, alle = konten() }) {
  if (!/^[\w-]{8,80}$/.test(String(sitzung ?? '')) || !nach) return { kopiert: false };
  const namen = [...new Set([projektName(wurzel), projektName(echt(wurzel))])];
  // Ziel zuerst: Bei gleicher Zeit bleibt die Fassung, die schon dort liegt
  const reihe = [nach, ...alle.filter((k) => k.ordner !== nach.ordner)];
  let beste = null;
  for (const k of reihe) for (const n of namen) {
    const d = join(k.ordner, 'projects', n, `${sitzung}.jsonl`); let s; try { s = statSync(d); } catch { continue; }
    if (!beste || s.mtimeMs > beste.zeit) beste = { konto: k, datei: d, zeit: s.mtimeMs, name: n };
  }
  if (!beste) return { kopiert: false, fehlt: true };
  if (beste.konto.ordner === nach.ordner) return { kopiert: false };
  let ordnerKorb = null;
  const korb = (ziel) => { ordnerKorb ??= papierkorb('agent-konto'); const u = new Date().toTimeString().slice(0, 8).replace(/:/g, ''); return join(ordnerKorb, basename(nach.ordner), `${relative(nach.ordner, ziel)}-${u}`); };
  const gesichert = [], zielOrdner = join(nach.ordner, 'projects', beste.name);
  sicherKopieren(beste.datei, join(zielOrdner, `${sitzung}.jsonl`), korb, gesichert);
  const unter = join(dirname(beste.datei), sitzung);
  let dateien = 1;
  try { if (lstatSync(unter).isDirectory()) dateien += baumKopieren(unter, join(zielOrdner, sitzung), korb, gesichert); } catch { /* ohne Ordner */ }
  return { kopiert: true, von: beste.konto, dateien, gesichert };
}

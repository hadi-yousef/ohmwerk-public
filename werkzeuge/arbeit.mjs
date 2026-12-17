// Arbeitsprotokoll der Agenten, nur lokal im Projekt (ersetzt den Weg in eine externe Projektverwaltung).
// Normale Arbeitsschritte im Programm erzeugen keine externen Aufträge mehr. Gesehen am 15.12.2026:
// Der Agent im Agent-Chat legte für jeden Schaltungsauftrag einen externen Auftrag an („Steckbrett füllen“, „gelbe LEDs tauschen“, „390 Ω“).
// Jetzt schreibt jeder Aufruf nur in die Datei <Daten>/ausgabe/arbeit/protokoll.json und zeigt den Schritt live in der Werkstatt (werkzeuge/stand.mjs).
// Keine Verbindung nach außen, kein Git, kein fester Pfad, kein Konto: Ohmwerk läuft so bei jedem Nutzer ohne Einrichtung.
// Wer seine Arbeit zusätzlich in einer eigenen Aufgabenliste führen will, liest die Datei oder ruft `node werkzeuge/arbeit.mjs lesen --json`.
// Eine optionale externe Brücke bleibt als Befehlszeile für ausdrücklichen Gebrauch (`node werkzeuge/arbeit.mjs extern …`), nie für Agenten.
//
// Werkzeuge für Agenten: arbeit_neu, arbeit_stand, arbeit_fertig, arbeit_lesen (engine.json, Wege /api/app/ohm/arbeit…). Befehlszeile:
//   node werkzeuge/arbeit.mjs neu "Titel" --text "Wortlaut des Auftrags" [--prio hoch|mittel|niedrig] [--naechstes "erster Schritt"] [--aufbau <id>]
//   node werkzeuge/arbeit.mjs stand <nr> "Was erledigt ist, mit Beleg" --naechstes "nächster Schritt" [--wartet "…"]
//   node werkzeuge/arbeit.mjs fertig <nr> --ergebnis "Ergebnis mit Beleg" [--naechstes "…"]
//   node werkzeuge/arbeit.mjs lesen [<nr>] [--json]
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATEN, standMelden } from './stand.mjs';
import { mitEingabe, python3 } from './ohm/plattform.mjs';
import { brueckePrivat, einstellungen } from './ohm/einstellungen.mjs';

const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const WAS = new Set(['neu', 'stand', 'fertig', 'lesen']);
const PRIO = new Set(['hoch', 'mittel', 'niedrig']);
export const protokollDatei = () => join(process.env.OHMWERK_ARBEIT_ORDNER || join(DATEN, 'ausgabe', 'arbeit'), 'protokoll.json');
const t = (x, n) => String(x ?? '').trim().slice(0, n);
function lies() {
  try { const p = JSON.parse(readFileSync(protokollDatei(), 'utf8')); if (p && Array.isArray(p.eintraege)) return p; } catch { /* neu */ }
  return { nr: 0, eintraege: [] };
}
function schreib(p) {
  const d = protokollDatei(); mkdirSync(join(d, '..'), { recursive: true });
  const tmp = `${d}.neu-${process.pid}`; writeFileSync(tmp, JSON.stringify(p, null, 1) + '\n'); renameSync(tmp, d);
}
const kurz = (e) => ({ nr: e.nr, titel: e.titel, prio: e.prio, offen: !e.fertig, zeit: e.zeit, ...(e.aufbau ? { aufbau: e.aufbau } : {}), stand: e.notizen.at(-1) ?? null, ...(e.fertig ? { fertig: e.fertig } : {}) });

// auftrag: { was, nr?, titel?, text?, prio?, stand?, naechstes?, wartet?, ergebnis?, aufbau? } → { ok, nr, … }
export async function arbeit(auftrag = {}) {
  if (!WAS.has(auftrag.was)) throw fehler('was: neu, stand, fertig oder lesen');
  const p = lies(), jetzt = new Date().toISOString();
  if (auftrag.was === 'lesen') {
    if (auftrag.nr !== undefined && auftrag.nr !== null && auftrag.nr !== '') { const e = p.eintraege.find((x) => x.nr === Number(auftrag.nr)); if (!e) throw fehler(`Kein Eintrag Nr. ${auftrag.nr} im Arbeitsprotokoll.`, 404); return { ok: true, ort: 'lokal', ...e }; }
    return { ok: true, ort: 'lokal', offen: p.eintraege.filter((e) => !e.fertig).slice(-20).map(kurz), zuletzt: p.eintraege.filter((e) => e.fertig).slice(-10).map(kurz) };
  }
  let e;
  if (auftrag.was === 'neu') {
    const titel = t(auftrag.titel, 160); if (!titel) throw fehler('titel fehlt');
    e = { nr: (p.nr ?? 0) + 1, titel, text: t(auftrag.text, 4000), prio: PRIO.has(auftrag.prio) ? auftrag.prio : 'mittel', zeit: jetzt, ...(auftrag.aufbau ? { aufbau: t(auftrag.aufbau, 80) } : {}), notizen: [] };
    if (auftrag.naechstes || auftrag.stand) e.notizen.push({ zeit: jetzt, stand: t(auftrag.stand || 'Auftrag aufgenommen', 1000), naechstes: t(auftrag.naechstes, 500), wartet: 'Agent' });
    p.nr = e.nr; p.eintraege.push(e);
  } else {
    e = p.eintraege.find((x) => x.nr === Number(auftrag.nr)); if (!e) throw fehler(`Kein Eintrag Nr. ${auftrag.nr} im Arbeitsprotokoll (arbeit_lesen nennt die Nummern).`, 404);
    if (auftrag.was === 'stand') e.notizen.push({ zeit: jetzt, stand: t(auftrag.stand, 1000), naechstes: t(auftrag.naechstes, 500), wartet: t(auftrag.wartet || 'Agent', 200) });
    else { e.fertig = { zeit: jetzt, ergebnis: t(auftrag.ergebnis, 1000) }; if (auftrag.naechstes) e.notizen.push({ zeit: jetzt, stand: 'Fertig', naechstes: t(auftrag.naechstes, 500), wartet: '– (ruht)' }); }
  }
  if (p.eintraege.length > 500) p.eintraege = p.eintraege.slice(-500);
  schreib(p);
  const j = { ok: true, ort: 'lokal', nr: e.nr, titel: e.titel };
  // Werkstatt live: jeder Schritt auch dort (Regel „Jeden Arbeitsschritt live zeigen“). Ein Fehler hier hält das Eintragen nicht auf.
  const text = auftrag.was === 'neu' ? `Auftrag aufgenommen: ${e.titel}` : auftrag.was === 'fertig' ? `Fertig: ${auftrag.ergebnis ?? ''}` : `${auftrag.stand ?? ''} · Als Nächstes: ${auftrag.naechstes ?? '–'}`;
  try { standMelden(`arbeit-${e.nr}`, text, { titel: `Arbeit ${e.nr}: ${e.titel}`, fertig: auftrag.was === 'fertig' }); j.werkstatt = `arbeit-${e.nr}`; } catch (x) { j.werkstattFehler = x.message; }
  return j;
}

// Nur Befehlszeile, nur ausdrücklich: einen Eintrag zusätzlich in eine angebundene Projektverwaltung übertragen (Einstellung extern.art = "an").
// Frist 90 s: Die Brücke stellt höchstens sieben Anfragen, der Client gibt jeder höchstens 10 s; gemessen am 13.12.2026: 0,6 s.
const FRIST_MS = 90e3;
export async function anExtern(auftrag) {
  const z = einstellungen().extern;
  if (z.art !== 'an') throw fehler('Keine Projektverwaltung angebunden (Einstellung extern.art). Ohmwerk braucht sie nicht; das Protokoll bleibt lokal.', 503);
  const py = python3(z.python); if (!py || !z.client || !existsSync(z.client) || !z.skript || !existsSync(z.skript)) throw fehler('python3, Brückenskript oder Client fehlt (Einstellungen extern.python, extern.skript, extern.client).', 503);
  const r = await mitEingabe(py, ['-I', z.skript, z.client], JSON.stringify({ ...auftrag, projekt: z.projekt || 'Ohmwerk', wer: 'Ohmwerk' }), { ms: FRIST_MS, env: process.env });
  let j = null; try { j = JSON.parse(String(r.aus).trim().split('\n').pop()); } catch { /* unten */ }
  if (!j?.ok) throw fehler(`Projektverwaltung: ${j?.fehler ?? (r.fehler.trim().slice(-300) || `Brücke endete mit ${r.code}`)}`, 502);
  return j;
}

// ── Befehlszeile ──
function werte(args) {
  const o = { frei: [] };
  for (let i = 0; i < args.length; i++) { const m = /^--(\w+)$/.exec(args[i]); if (m) { o[m[1]] = args[i + 1] ?? ''; i++; } else o.frei.push(args[i]); }
  return o;
}
async function befehl(argv) {
  const [was, ...rest] = argv, a = werte(rest), alias = brueckePrivat()?.alias;
  if (was === 'neu') return arbeit({ was, titel: a.frei[0], text: a.text, prio: a.prio, naechstes: a.naechstes, stand: a.stand, aufbau: a.aufbau });
  if (was === 'stand') return arbeit({ was, nr: a.frei[0], stand: a.frei[1] ?? a.stand, naechstes: a.naechstes, wartet: a.wartet });
  if (was === 'fertig') return arbeit({ was, nr: a.frei[0], ergebnis: a.ergebnis ?? a.frei[1], naechstes: a.naechstes });
  if (was === 'lesen') return arbeit({ was, nr: a.frei[0] });
  if (was === 'extern' || (alias && was === alias)) return anExtern({ was: a.frei[0], nr: a.frei[1], titel: a.titel, text: a.text, prio: a.prio, stand: a.stand, naechstes: a.naechstes, ergebnis: a.ergebnis });
  throw fehler('Aufruf: node werkzeuge/arbeit.mjs neu|stand|fertig|lesen … (Anfang der Datei)');
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  befehl(process.argv.slice(2).filter((x) => x !== '--json')).then((j) => console.log(JSON.stringify(j, null, 1)), (x) => { console.error(x.message); process.exitCode = 1; });
}

// Lernen und Auswertung im Agent-Chat (Nachtrag Nr. 7), ohne echtes Modell: Zahlen der Auswertung an erfundenen Gesprächen von Hand
// nachgerechnet (auch leer, auch über den Weg im Dienst), Abschrift und Prüfung der Antwort, Lernlauf mit gültigem und kaputtem JSON (der Ersatz-Claude
// liefert den Text über ERSATZ_ANTWORTEN), doppelter Start (409), kaputte Ablage (409, nichts überschrieben), Übernehmen, Verwerfen, Zurücknehmen, Regel
// und Ablauf im Systemtext neuer Prozesse (Startschalter im Protokoll des Ersatz-Claude, thread/start im Protokoll des Ersatz-Codex), Knöpfe bei den
// Vorschlägen (höchstens 6), Automatik erst ab der Schwelle, nicht während ein Gespräch arbeitet, höchstens einmal je Tag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { freierPort } from './freier-port.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';   // spielt das Fenster der Engine
import { N } from '../werkzeuge/nutzer.mjs';
import { auswerten, tagVon } from '../werkzeuge/auswertung.mjs';
import { ABSCHRIFT, abschrift, bereinigen, steht } from '../werkzeuge/erkenntnisse.mjs';
import { vorschlaegeListe } from '../werkzeuge/agent.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-lernen-')), engine = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
const H = 3600e3, T = 24 * H, ABSCHNITT = `\n\nGelernt aus früheren Gesprächen (freigegeben ${N.von}):`;
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 20000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
const zeilen = (d) => { try { return readFileSync(d, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };

// Eine Engine mit eigenem Agent-Ordner, Ersatz-Claude und Ersatz-Codex (Probe-Server: ohne Angabe ist die Automatik dort aus)
async function engineStarten(name, env = {}) {
  const t = join(tmp, name), port = await freierPort(), basis = `http://localhost:${port}`;
  const e = { t, basis, ordner: join(t, 'agent'), protokoll: join(t, 'claude.jsonl'), codex: join(t, 'codex.jsonl'), antwortDatei: join(t, 'antworten.json') };
  mkdirSync(e.ordner, { recursive: true }); writeFileSync(e.antwortDatei, '[]');
  e.server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore',
    env: { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: e.protokoll, ERSATZ_ANTWORTEN: e.antwortDatei,
      CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: e.codex, AGENT_MODEL: '', ENGINE_AGENT_ORDNER: e.ordner, ENGINE_STAND_ORDNER: join(t, 'w'),
      ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'papierkorb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'),
      ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_CLAUDE_KONTO: '', ...env } });
  for (let i = 0; i < 150; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await warte(100); } }
  e.get = async (p) => (await fetch(basis + p)).json();
  e.post = async (p, o = {}, kopf = fenster(basis)) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json().catch(() => ({}))) }; };
  e.antworten = (liste) => writeFileSync(e.antwortDatei, JSON.stringify(liste));
  e.rest = () => JSON.parse(readFileSync(e.antwortDatei, 'utf8')).length;
  e.stand = () => e.get('/api/app/agent/erkenntnisse');
  e.verlauf = (id) => { try { return JSON.parse(readFileSync(join(e.ordner, `${id}.json`), 'utf8')).verlauf; } catch { return []; } };
  // Neues Gespräch mit einer Nachricht; warten bis zum Zug (fertig) oder nur bis zur Annahme
  e.chat = async (text, { modell, warten = true } = {}) => {
    const { id } = await e.post('/api/app/agent/neu', modell ? { modell } : {});
    assert.equal((await e.post(`/api/app/agent/${id}/senden`, { text })).ok, true);
    if (warten) assert.ok(await bis(() => e.verlauf(id).some((x) => x.typ === 'fertig')), `Zug von „${text}“ fertig`);
    return id;
  };
  // Startschalter des Claude-Prozesses eines neuen Gesprächs bzw. developerInstructions von Codex
  e.systemClaude = async (text) => {
    const vorher = zeilen(e.protokoll).filter((z) => z.args?.includes('--append-system-prompt')).length;
    await e.chat(text);
    assert.ok(await bis(() => zeilen(e.protokoll).filter((z) => z.args?.includes('--append-system-prompt')).length > vorher));
    const a = zeilen(e.protokoll).filter((z) => z.args?.includes('--append-system-prompt')).at(-1).args;
    return a[a.indexOf('--append-system-prompt') + 1];
  };
  e.systemCodex = async (text) => {
    const vorher = zeilen(e.codex).filter((z) => z.an === 'thread/start').length;
    await e.chat(text, { modell: 'gpt-6.1-terra' });
    assert.ok(await bis(() => zeilen(e.codex).filter((z) => z.an === 'thread/start').length > vorher));
    return zeilen(e.codex).filter((z) => z.an === 'thread/start').at(-1).params.developerInstructions;
  };
  return e;
}
const datei = (ordner, { id = randomUUID(), titel = 'Gespräch', verlauf }) => { writeFileSync(join(ordner, `${id}.json`), JSON.stringify({ id, titel, zeit: verlauf.at(-1)?.zeit ?? Date.now(), modus: 'fragen', modell: 'sonnet', denken: '', sitzung: null, immer: [], verlauf })); return id; };

// Erfundene Gespräche, Zeiten vor „jetzt“. Von Hand gerechnet (7 Tage): siehe den ersten Test.
let DATEN_JETZT = 0;   // Zeit, zu der die erfundenen Dateien geschrieben wurden (Datum der Belege)
const IDS = { a: randomUUID(), b: randomUUID(), c: randomUUID(), e: randomUUID(), f: randomUUID(), d: randomUUID() };
function beispiele(jetzt) {
  const z = (ms) => jetzt - ms;
  return [
    { id: IDS.a, titel: 'Datei anlegen', verlauf: [
      { typ: 'ich', text: 'Lies bitte INDEX.md', zeit: z(5 * H) },
      { typ: 'werkzeug', id: 'a1', name: 'Read', satz: 'liest INDEX.md', zeit: z(5 * H - 1000) }, { typ: 'werkzeug-ende', id: 'a1', ok: true, zeit: z(5 * H - 1500) },
      { typ: 'text', text: 'INDEX.md beschreibt den Aufbau.', zeit: z(5 * H - 2000) },
      { typ: 'fertig', dauer: 4000, kosten: 0.1, zeit: z(5 * H - 4000) }, { typ: 'status', status: 'frei', zeit: z(5 * H - 4000) },
      { typ: 'ich', text: 'Bitte vor dem Hochladen immer fragen und dann die Datei x.txt anlegen', zeit: z(4 * H) },
      { typ: 'werkzeug', id: 'a2', name: 'Write', satz: 'schreibt x.txt', zeit: z(4 * H - 1000) },
      { typ: 'frage', frage: 'f1', name: 'Write', satz: 'schreibt x.txt', zeit: z(4 * H - 1100) },
      { typ: 'entschieden', frage: 'f1', erlaubt: true, immer: false, satz: 'schreibt x.txt', zeit: z(4 * H - 2000) },
      { typ: 'werkzeug-ende', id: 'a2', ok: true, zeit: z(4 * H - 2100) },
      { typ: 'werkzeug', id: 'a3', name: 'Bash', satz: 'führt aus: git push', zeit: z(4 * H - 3000) },
      { typ: 'frage', frage: 'f2', name: 'Bash', satz: 'führt aus: git push', zeit: z(4 * H - 3100) },
      { typ: 'entschieden', frage: 'f2', erlaubt: false, immer: false, satz: 'führt aus: git push', zeit: z(4 * H - 4000) },
      { typ: 'werkzeug-ende', id: 'a3', ok: false, zeit: z(4 * H - 4100) },
      { typ: 'text', text: 'A'.repeat(600), zeit: z(4 * H - 5000) },
      { typ: 'fertig', dauer: 10000, kosten: 0.25, zeit: z(4 * H - 10000) },
      { typ: 'ich', text: 'Noch einmal bitte', zeit: z(3 * H) },
      { typ: 'fehler', text: 'Kontolimit erreicht', zeit: z(3 * H - 500) },
      { typ: 'fertig', dauer: 0, kosten: 0, zeit: z(3 * H - 500) },   // Abbruch: Claude Code meldet 0, kein Wert
    ] },
    { id: IDS.b, titel: 'Mit Codex', verlauf: [
      { typ: 'ich', text: 'Hallo Codex', zeit: z(2 * T) },
      { typ: 'werkzeug', id: 'b1', name: 'Bash', satz: 'führt aus: ls', zeit: z(2 * T - 100) }, { typ: 'werkzeug-ende', id: 'b1', ok: false, zeit: z(2 * T - 200) },
      { typ: 'ich', text: 'Und die Notizen', nachgeschoben: 'codex', zeit: z(2 * T - 300) },
      { typ: 'fertig', dauer: 2000, zeit: z(2 * T - 2000) },   // Codex: ohne Kosten
      { typ: 'frage', frage: 'codex-1', name: 'Edit', satz: 'ändert a.md', zeit: z(2 * T - 3000) },
      { typ: 'ich', text: 'Lass das, zeig mir lieber die offenen Aufgaben', rueckfrage: true, zeit: z(2 * T - 4000) },
      { typ: 'entschieden', frage: 'codex-1', erlaubt: false, zurueck: true, satz: 'ändert a.md', zeit: z(2 * T - 4000) },
      { typ: 'fertig', dauer: 3000, zeit: z(2 * T - 7000) },
    ] },
    { id: IDS.c, titel: 'Alt und neu', verlauf: [
      { typ: 'ich', text: 'Alte Frage', zeit: z(10 * T) },
      { typ: 'fertig', dauer: 7000, kosten: 0.5, zeit: z(10 * T - 7000) },   // vor dem Zeitraum: Stand der Summe für den nächsten Zug
      { typ: 'ich', text: 'Neue Frage zum Lager', zeit: z(H) },
      { typ: 'frage', frage: 'f3', name: 'Edit', satz: 'ändert lager/x.json', zeit: z(H - 100) },
      { typ: 'entschieden', frage: 'f3', erlaubt: true, immer: true, satz: 'ändert lager/x.json', zeit: z(H - 200) },
      { typ: 'fertig', dauer: 6000, kosten: 0.8, zeit: z(H - 6000) },
    ] },
    { id: IDS.e, titel: 'Neustart', verlauf: [
      { typ: 'ich', text: 'Erster Zug', zeit: z(6 * H) }, { typ: 'fertig', dauer: 5000, kosten: 0.4, zeit: z(6 * H - 5000) },
      { typ: 'ich', text: '/clear', zeit: z(5.5 * H) }, { typ: 'fertig', dauer: 1, kosten: 0, zeit: z(5.5 * H - 1) },   // /clear: Summe wieder 0
      { typ: 'ich', text: 'Nach dem Leeren', zeit: z(5 * H) }, { typ: 'fertig', dauer: 3000, kosten: 0.1, zeit: z(5 * H - 3000) },
    ] },
    { id: IDS.f, titel: 'Absturz', verlauf: [
      { typ: 'ich', text: 'Absturz', zeit: z(7 * H) }, { typ: 'fehler', text: 'Claude Code endete mit 1', zeit: z(7 * H - 100) },   // kein „fertig“: kein Zug
      { typ: 'ich', text: 'Weiter', zeit: z(6.5 * H) }, { typ: 'fertig', dauer: 2500, kosten: 0.05, zeit: z(6.5 * H - 2500) },   // neuer Zug ohne Fehler
    ] },
    { id: IDS.d, titel: 'Ohne Nachricht', verlauf: [{ typ: 'fertig', dauer: 99999, kosten: 5, zeit: z(H) }] },   // nicht echt: zählt nie
  ];
}
// Tage eines Zeitraums, der älteste zuerst (ab: so viele Tage vor jetzt beginnt er); ohne Eintrag 0 Züge, 0 Fehler, keine Gespräche
const tageVon = (jetzt, tage, ab, eintraege = {}) => Array.from({ length: tage }, (_, i) => { const d = new Date(jetzt); const k = tagVon(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ab + i).getTime()); return { tag: k, zuege: 0, fehler: 0, gespraeche: [], ...(eintraege[k] ?? {}) }; });
const LEER = (jetzt, tage = 7) => { const d = new Date(jetzt), mn = (n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime(); return { zeitraum: { tage, von: mn(tage - 1), bis: jetzt },
  gespraeche: 0, nachrichten: 0, zuege: 0, fehlerZahl: 0, zuegeMitFehler: 0, fehlerquote: null, antwortzeit: { median: null, p90: null, werte: 0 },
  verbrauch: { usd: null, zuege: 0, ohneWert: 0 }, rueckfragen: { gestellt: 0, erlaubt: 0, abgelehnt: 0, zurueckgestellt: 0, immer: 0 }, werkzeuge: [], jeTag: tageVon(jetzt, tage, tage - 1),
  davor: { von: mn(2 * tage - 1), bis: mn(tage - 1) - 1, gespraeche: 0, nachrichten: 0, zuege: 0, fehlerZahl: 0, jeTag: tageVon(jetzt, tage, 2 * tage - 1) } }; };
// Von Hand (7 Tage): Züge A 3, B 2, C 1, E 3, F 1 = 10 (30 Tage: dazu C alt = 11). Fehler 2: A im dritten Zug, F ohne „fertig“ (kein Zug), darum Züge mit
// Fehler 1, Quote 1/10 (30 Tage 1/11). Dauer über 0: 4000, 10000, 2000, 3000, 6000, 5000, 1, 3000, 2500 → sortiert 1, 2000, 2500, 3000, 3000, 4000, 5000,
// 6000, 10000: Median Rang ⌈0,5·9⌉ = 5 → 3000, 90 % Rang ⌈0,9·9⌉ = 9 → 10000 (30 Tage: dazu 7000, n = 10, Ränge 5 und 9 → 3000, 7000). Kosten als
// laufende Summe: A 0,1 + (0,25 − 0,1) = 0,25, dritter Zug 0 mit Fehler: kein Wert; C 0,8 − 0,5 = 0,3 (die 0,5 liegt vor dem Zeitraum); E 0,4 + 0 (/clear)
// + 0,1 = 0,5; F 0,05 → 1,1 USD aus 7 Zügen, ohne Wert 3 (A dritter Zug, B zwei Codex-Züge). Die Summe der Meldungen gäbe 0,1 + 0,25 + 0,8 + 0,4 + 0,1
// + 0,05 = 1,7.
const RUECK = { gestellt: 4, erlaubt: 2, abgelehnt: 1, zurueckgestellt: 1, immer: 1 };
const WERKZEUGE = [{ name: 'Bash', anzahl: 2, fehlgeschlagen: 2 }, { name: 'Read', anzahl: 1, fehlgeschlagen: 0 }, { name: 'Write', anzahl: 1, fehlgeschlagen: 0 }];

const A = await engineStarten('a', { ENGINE_LERNEN_AUTOMATISCH: '0' });

test('Auswertung: Zahlen von Hand nachgerechnet, leer, Zeitraum, je Tag', () => {
  const jetzt = new Date(2026, 10, 20, 15, 0, 0).getTime(), g = beispiele(jetzt), z = (ms) => jetzt - ms;
  // je Tag mit den Gesprächen des Tages, nach der Zeit ihres ersten Ereignisses dort
  const t20 = { zuege: 8, fehler: 2, gespraeche: [{ id: IDS.f, titel: 'Absturz', zuege: 1, fehler: 1, nachrichten: 2, zeit: z(7 * H) }, { id: IDS.e, titel: 'Neustart', zuege: 3, fehler: 0, nachrichten: 3, zeit: z(6 * H) },
    { id: IDS.a, titel: 'Datei anlegen', zuege: 3, fehler: 1, nachrichten: 3, zeit: z(5 * H) }, { id: IDS.c, titel: 'Alt und neu', zuege: 1, fehler: 0, nachrichten: 1, zeit: z(H) }] };
  const t18 = { zuege: 2, fehler: 0, gespraeche: [{ id: IDS.b, titel: 'Mit Codex', zuege: 2, fehler: 0, nachrichten: 3, zeit: z(2 * T) }] };
  const t10 = { zuege: 1, fehler: 0, gespraeche: [{ id: IDS.c, titel: 'Alt und neu', zuege: 1, fehler: 0, nachrichten: 1, zeit: z(10 * T) }] };
  const l7 = LEER(jetzt), l30 = LEER(jetzt, 30);
  assert.deepEqual(auswerten(g, { tage: 7, jetzt }), { ...l7, gespraeche: 5, nachrichten: 12, zuege: 10, fehlerZahl: 2, zuegeMitFehler: 1, fehlerquote: 0.1,
    antwortzeit: { median: 3000, p90: 10000, werte: 9 }, verbrauch: { usd: 1.1, zuege: 7, ohneWert: 3 }, rueckfragen: RUECK, werkzeuge: WERKZEUGE,
    jeTag: tageVon(jetzt, 7, 6, { '2026-11-18': t18, '2026-11-20': t20 }),
    davor: { ...l7.davor, gespraeche: 1, nachrichten: 1, zuege: 1, jeTag: tageVon(jetzt, 7, 13, { '2026-11-10': t10 }) } }, '7 Tage: die Woche davor mit dem alten Zug von C');
  assert.deepEqual(auswerten(g, { tage: 30, jetzt }), { ...l30, gespraeche: 5, nachrichten: 13, zuege: 11, fehlerZahl: 2, zuegeMitFehler: 1, fehlerquote: 0.0909,
    antwortzeit: { median: 3000, p90: 7000, werte: 10 }, verbrauch: { usd: 1.6, zuege: 8, ohneWert: 3 }, rueckfragen: RUECK, werkzeuge: WERKZEUGE,
    jeTag: tageVon(jetzt, 30, 29, { '2026-11-10': t10, '2026-11-18': t18, '2026-11-20': t20 }) }, '30 Tage: 30 Balken, davor leer');
  assert.deepEqual(auswerten([], { jetzt }), LEER(jetzt), 'leer: Zähler 0, alles Fehlende null');
  assert.deepEqual(auswerten(g, { tage: 'quatsch', jetzt }).zeitraum.tage, 7);
  assert.equal(auswerten([g[3]], { jetzt: jetzt + 3 * T }).gespraeche, 1, 'nach drei Tagen noch im Zeitraum');
});

test('Auswertung über den Dienst: leer, dann erfundene Dateien (kaputte und leere zählen nicht)', async () => {
  const leer = await A.get('/api/app/agent/auswertung');
  assert.deepEqual(leer, LEER(leer.zeitraum.bis));
  const jetzt = DATEN_JETZT = Date.now();
  for (const g of beispiele(jetzt)) datei(A.ordner, g);
  writeFileSync(join(A.ordner, `${randomUUID()}.json`), '{kaputt');
  for (const [tage, soll] of [[7, { zuege: 10, nachrichten: 12, usd: 1.1, p90: 10000 }], [30, { zuege: 11, nachrichten: 13, usd: 1.6, p90: 7000 }]]) {
    const r = await A.get(`/api/app/agent/auswertung?tage=${tage}`);
    assert.equal(r.zeitraum.tage, tage);
    assert.deepEqual([r.gespraeche, r.nachrichten, r.zuege, r.fehlerZahl, r.zuegeMitFehler, r.verbrauch.usd, r.antwortzeit.median, r.antwortzeit.p90], [5, soll.nachrichten, soll.zuege, 2, 1, soll.usd, 3000, soll.p90], `${tage} Tage`);
    assert.deepEqual([r.rueckfragen, r.werkzeuge], [RUECK, WERKZEUGE]);
    assert.deepEqual([r.jeTag.length, r.davor.jeTag.length], [tage, tage]); assert.equal(r.jeTag.at(-1).tag, tagVon(Date.now()));
    assert.deepEqual([r.jeTag.reduce((n, x) => n + x.zuege, 0), r.jeTag.reduce((n, x) => n + x.fehler, 0)], [r.zuege, r.fehlerZahl], 'je Tag: alle Züge und Fehler des Zeitraums');
    assert.deepEqual([r.davor.zuege, r.davor.jeTag.reduce((n, x) => n + x.zuege, 0)], tage === 7 ? [1, 1] : [0, 0], 'davor: der alte Zug von C liegt in der Woche davor');
    assert.ok(r.jeTag.flatMap((x) => x.gespraeche).every((x) => x.id !== IDS.d), 'Gespräch ohne Nachricht steht an keinem Tag');
  }
});

test('Abschrift und Prüfung der Antwort (ohne Server)', () => {
  const jetzt = Date.now(), g = beispiele(jetzt).filter((x) => x.id !== IDS.d).map((x) => ({ ...x, neu: x.verlauf })).sort((x, y) => x.neu[0].zeit - y.neu[0].zeit);
  const a = abschrift(g);
  assert.deepEqual([...a.marken.keys()], ['G1', 'G2', 'G3', 'G4', 'G5']);
  assert.deepEqual([...a.marken.values()].map((m) => m.id), [IDS.c, IDS.b, IDS.f, IDS.e, IDS.a], 'ältestes Gespräch zuerst');
  assert.ok(a.text.includes(`${N.kurz}: Bitte vor dem Hochladen immer fragen`) && a.text.includes('Karte Bash („führt aus: git push“): abgelehnt')
    && a.text.includes('Karte Write („schreibt x.txt“): erlaubt') && a.text.includes('Karte Edit („ändert lager/x.json“): erlaubt (immer)')
    && a.text.includes('Fehler: Kontolimit erreicht') && a.text.includes('Fehler: Claude Code endete mit 1') && a.text.includes('zurückgestellt') && a.text.includes(`Agent: ${'A'.repeat(ABSCHRIFT.antwort - 1)}…`) && !a.text.includes('A'.repeat(ABSCHRIFT.antwort)), a.text);
  assert.equal(a.bis.get(IDS.a), g.find((x) => x.id === IDS.a).verlauf.at(-1).zeit, 'ganz drin: ausgewertet bis zum letzten Ereignis');
  // Lange Gespräche: je Gespräch und gesamt begrenzt; was nicht passt, bleibt für den nächsten Lauf
  const lang = Array.from({ length: 12 }, (_, i) => ({ id: `lang-${i}`, titel: `Lang ${i}`, verlauf: [], neu: Array.from({ length: 20 }, (_, k) => ({ typ: 'ich', text: `${i}-${k} ${'x'.repeat(1490)}`, zeit: jetzt - 1e6 + i * 100 + k })) }));
  const b = abschrift(lang);
  for (const m of b.marken.values()) assert.ok(m.text.length <= ABSCHRIFT.gespraech, m.text.length);
  assert.ok(b.text.length <= ABSCHRIFT.gesamt && b.marken.size < 12, `${b.text.length} Zeichen, ${b.marken.size} Gespräche`);
  assert.equal(b.bis.get('lang-0'), jetzt - 1e6 + 2, 'gekürzt: ausgewertet bis zur letzten Zeile, die drin ist (drei Nachrichten)');
  // Antwort prüfen: JSON auch in Codeblock oder als Liste, Zitate wörtlich
  const marken = a.marken;
  assert.deepEqual(bereinigen('```json\n{"vorschlaege":[]}\n```', { marken }), { vorschlaege: [], abgewiesen: 0 });
  assert.deepEqual(bereinigen('Hier: [{"art":"regel","text":"Kurz","belege":[{"gespraech":"G5","zitat":"Lies bitte INDEX.md"}]}]', { marken }).vorschlaege.length, 1);
  assert.deepEqual(bereinigen('kein JSON', { marken }), { fehler: 'Die Antwort war kein gültiges JSON.' });
  assert.deepEqual(bereinigen('{"x":1}', { marken }), { fehler: 'In der Antwort fehlt die Liste „vorschlaege“.' });
  assert.equal(steht('„Hallo  Welt“', 'Nutzer: hallo welt!'), true);
  assert.equal(steht('Bitte vor … immer fragen', 'Bitte vor dem Hochladen immer fragen'), true);
  assert.equal(steht('ja', 'ja'), false, 'zu kurz, um etwas zu belegen');
  assert.equal(steht('steht nicht da', 'etwas anderes'), false);
});

const VORSCHLAEGE = () => JSON.stringify({ vorschlaege: [
  { art: 'regel', text: 'Vor jedem git push kurz sagen, was hochgeht.', grund: `${N.Wer} hat git push abgelehnt.`, belege: [{ gespraech: IDS.a, zitat: 'vor dem Hochladen immer fragen' }, { gespraech: 'G9', zitat: 'erfunden und erfunden' }] },
  { art: 'Knopf', text: 'Zeig mir die offenen Aufgaben', grund: 'so gefragt', belege: [{ gespraech: IDS.b, zitat: '„zeig mir lieber die offenen Aufgaben“' }] },
  { art: 'ablauf', text: 'Erst lesen, dann ändern', belege: [{ gespraech: IDS.a, zitat: 'Dieses Zitat steht nirgends in der Abschrift' }] },   // kein gültiger Beleg
  { art: 'gedicht', text: 'x', belege: [{ gespraech: IDS.a, zitat: 'Lies bitte INDEX.md' }] },   // falsche Art
  { art: 'ablauf', text: '1. Lager lesen 2. Frage beantworten', grund: 'wiederholt sich', belege: [{ gespraech: IDS.c, zitat: 'Neue Frage zum Lager' }] },
  { art: 'regel', text: 'Kurz antworten', belege: [{ gespraech: IDS.e, zitat: 'Nach dem Leeren' }] },   // gültig, aber über der Grenze von drei
] });

test('Lernlauf: gültiges JSON, doppelter Start 409, Abschrift, Startschalter, danach ausgewertet', async () => {
  let s = await A.stand();
  assert.deepEqual([s.stand.neu, s.vorschlaege, s.stand.laeuft, s.automatisch.an, s.automatisch.ab, s.claude], [5, [], false, false, 15, true]);
  A.antworten([VORSCHLAEGE()]);
  const codes = (await Promise.all([A.post('/api/app/agent/erkenntnisse/lernen'), A.post('/api/app/agent/erkenntnisse/lernen')])).map((r) => r.code).sort();
  assert.deepEqual(codes, [202, 409], 'zwei Anfragen zugleich: genau ein Lauf');
  assert.ok(await bis(async () => (await A.stand()).stand.laeuft === false));
  s = await A.stand();
  const l = s.stand.letzterLauf;
  assert.deepEqual([l.automatisch, l.gespraeche, l.vorschlaege, l.abgewiesen, l.kosten, l.fehler], [false, 5, 3, 3, 0, undefined], JSON.stringify(l));
  assert.deepEqual(s.vorschlaege.map((v) => [v.art, v.text, v.status]).sort(), [['ablauf', '1. Lager lesen 2. Frage beantworten', 'offen'], ['knopf', 'Zeig mir die offenen Aufgaben', 'offen'], ['regel', 'Vor jedem git push kurz sagen, was hochgeht.', 'offen']]);
  assert.deepEqual(s.vorschlaege.find((v) => v.art === 'regel').belege, [{ gespraech: IDS.a, titel: 'Datei anlegen', zitat: 'vor dem Hochladen immer fragen', zeit: DATEN_JETZT - 4 * H }],
    'erfundener Beleg fällt weg, Titel aus dem Gespräch, Datum der Nachricht mit dem Zitat');
  assert.equal(s.stand.neu, 0, 'alle Gespräche ausgewertet');
  // Claude Code: Sonnet, ohne Werkzeuge, ohne Sitzung, ohne MCP-Server, eigener Systemtext statt des Chats
  const start = zeilen(A.protokoll).find((z) => z.args?.includes('--system-prompt')), a = start.args;
  assert.equal(a[a.indexOf('--model') + 1], 'sonnet'); assert.equal(a[a.indexOf('--tools') + 1], '');
  for (const x of ['--no-session-persistence', '--strict-mcp-config']) assert.ok(a.includes(x), x);
  for (const x of ['--resume', '--append-system-prompt', '--permission-prompt-tool']) assert.ok(!a.includes(x), x);
  assert.match(a[a.indexOf('--system-prompt') + 1], /Antworte nur mit JSON/);
  const n = zeilen(A.protokoll).find((z) => typeof z.nachricht === 'string' && z.nachricht.includes('### G1')).nachricht;
  assert.ok(n.includes('Karte Bash („führt aus: git push“): abgelehnt') && n.includes('Schon vorgeschlagen') && !n.includes('Ohne Nachricht'), n.slice(0, 3000));
  // Nichts Neues: kein Lauf, kein Claude-Prozess
  const r = await A.post('/api/app/agent/erkenntnisse/lernen');
  assert.deepEqual([r.code, r.laeuft, r.neu], [200, false, 0]);
  assert.equal(zeilen(A.protokoll).filter((z) => z.args?.includes('--system-prompt')).length, 1);
});

test('Lernlauf: kaputtes JSON gibt einen Fehler, die Gespräche bleiben offen; kaputte Ablage wird nie überschrieben', async () => {
  const v = JSON.parse(readFileSync(join(A.ordner, `${IDS.e}.json`), 'utf8'));
  v.verlauf.push({ typ: 'ich', text: 'Neue Nachricht nach dem Lauf', zeit: Date.now() }, { typ: 'fertig', dauer: 900, kosten: 0.2, zeit: Date.now() });
  writeFileSync(join(A.ordner, `${IDS.e}.json`), JSON.stringify(v));
  assert.equal((await A.stand()).stand.neu, 1);
  A.antworten(['Das ist kein JSON, sondern Text.']);
  assert.equal((await A.post('/api/app/agent/erkenntnisse/lernen')).code, 202);
  assert.ok(await bis(async () => (await A.stand()).stand.laeufe.length === 2 && (await A.stand()).stand.laeuft === false));
  const s = await A.stand();
  assert.equal(s.stand.letzterLauf.fehler, 'Die Antwort war kein gültiges JSON.');
  assert.deepEqual([s.vorschlaege.length, s.stand.neu], [3, 1], 'keine Vorschläge, Gespräch nicht als ausgewertet markiert');
  const n = zeilen(A.protokoll).filter((z) => typeof z.nachricht === 'string' && z.nachricht.includes('### G1')).at(-1).nachricht;
  assert.ok(n.includes(`${N.kurz}: Neue Nachricht nach dem Lauf`) && !n.includes('Erster Zug'), 'nur der Teil nach der Marke');
  // Kaputte Ablage: anzeigen geht (leer mit Hinweis), Lernen und Entscheiden geben 409, die Datei bleibt, wie sie war
  const ablage = join(A.ordner, 'erkenntnisse.json'), gut = readFileSync(ablage, 'utf8');
  writeFileSync(ablage, '{kaputt');
  const k = await A.stand();
  assert.deepEqual([k.stand.kaputt, k.vorschlaege], [true, []]); assert.match(k.stand.hinweis, /beschädigt/);
  assert.equal((await A.post('/api/app/agent/erkenntnisse/lernen')).code, 409);
  assert.equal((await A.post(`/api/app/agent/erkenntnisse/${s.vorschlaege[0].id}`, { entscheidung: 'uebernehmen' })).code, 409);
  assert.equal(readFileSync(ablage, 'utf8'), '{kaputt');
  writeFileSync(ablage, gut);
});

test('Übernehmen, Verwerfen, Zurücknehmen: Regel und Ablauf im Systemtext neuer Prozesse, Knopf bei den Vorschlägen', async () => {
  const s = await A.stand(), id = (art) => s.vorschlaege.find((v) => v.art === art).id, text = (art) => s.vorschlaege.find((v) => v.art === art).text;
  const ENT = (vid, entscheidung, kopf) => A.post(`/api/app/agent/erkenntnisse/${vid}`, { entscheidung }, kopf);
  A.antworten(Array(12).fill('ok'));
  const offen = async () => (await A.get('/api/app/agent')).erkenntnisse.offen;   // Punkt am Symbol der Seite
  assert.equal(await offen(), 3);
  const basis = await A.systemClaude('Vorher'), codexBasis = await A.systemCodex('Vorher mit Codex');
  assert.ok(!basis.includes('Gelernt aus') && !codexBasis.includes('Gelernt aus'), 'ohne Übernahme: Systemtext wie vorher');
  // nur aus dem Fenster, nur gültige Entscheidungen
  assert.equal((await ENT(id('regel'), 'uebernehmen', {})).code, 403);
  assert.equal((await ENT(id('regel'), 'loeschen')).code, 400);
  assert.equal((await ENT('e-gibtsnicht', 'uebernehmen')).code, 404);
  const u = await ENT(id('regel'), 'uebernehmen');
  assert.deepEqual([u.code, u.vorschlag.status, typeof u.vorschlag.entschieden], [200, 'uebernommen', 'number']);
  assert.equal(await offen(), 2, 'offene Vorschläge nach dem Übernehmen');
  assert.equal((await ENT(id('regel'), 'uebernehmen')).code, 409, 'schon übernommen');
  assert.equal((await ENT(id('ablauf'), 'verwerfen')).vorschlag.status, 'verworfen');
  assert.equal((await ENT(id('ablauf'), 'uebernehmen')).code, 409, 'verworfen: erst zurücknehmen');
  const regel = `${ABSCHNITT}\nRegeln:\n- ${text('regel')}`;
  assert.equal(await A.systemClaude('Nach der Regel'), basis + regel, 'neuer Prozess: Regel unter der Überschrift am Ende');
  assert.equal(await A.systemCodex('Nach der Regel mit Codex'), codexBasis + regel);
  assert.equal((await ENT(id('ablauf'), 'zuruecknehmen')).vorschlag.status, 'offen');
  assert.equal((await ENT(id('ablauf'), 'uebernehmen')).code, 200);
  assert.equal(await A.systemClaude('Mit Ablauf'), `${basis}${regel}\nAbläufe:\n- ${text('ablauf')}`);
  // Knopf
  const fest = vorschlaegeListe(engine.agent?.vorschlaege);
  assert.equal((await ENT(id('knopf'), 'uebernehmen')).code, 200);
  assert.deepEqual((await A.get('/api/app/agent')).vorschlaege, vorschlaegeListe([...fest, { text: text('knopf') }]), 'Knopf nach denen aus engine.json');
  // zurücknehmen: alles wie vorher
  for (const art of ['regel', 'ablauf', 'knopf']) assert.equal((await ENT(id(art), 'zuruecknehmen')).vorschlag.status, 'offen');
  assert.equal((await ENT(id('regel'), 'zuruecknehmen')).code, 409, 'noch offen');
  assert.equal(await A.systemClaude('Nach dem Zurücknehmen'), basis);
  assert.equal(await offen(), 3, 'alle wieder offen');
  assert.deepEqual((await A.get('/api/app/agent')).vorschlaege, fest);
  const v = (await A.stand()).vorschlaege.find((x) => x.art === 'ablauf');
  assert.deepEqual(v.entscheidungen.map((x) => x.entscheidung), ['verwerfen', 'zuruecknehmen', 'uebernehmen', 'zuruecknehmen']);
  // höchstens 6 Knöpfe zusammen, die aus engine.json zuerst
  const ablage = join(A.ordner, 'erkenntnisse.json'), gut = readFileSync(ablage, 'utf8'), o = JSON.parse(gut);
  o.vorschlaege.push(...Array.from({ length: 7 }, (_, i) => ({ id: `e-k${i}`, art: 'knopf', text: `Knopf ${i}`, status: 'uebernommen', entschieden: i + 1, belege: [] })));
  writeFileSync(ablage, JSON.stringify(o));
  const viele = (await A.get('/api/app/agent')).vorschlaege;
  assert.deepEqual(viele, vorschlaegeListe([...fest, ...Array.from({ length: 7 }, (_, i) => ({ text: `Knopf ${i}` }))]));
  assert.ok(viele.length <= 6);
  writeFileSync(ablage, gut);
});

test('Automatik: erst ab 15 neuen Gesprächen, nicht während eines arbeitet, höchstens einmal je Tag', { timeout: 120000 }, async () => {
  const B = await engineStarten('b', { ENGINE_LERNEN_AUTOMATISCH: '1' });
  try {
    const laeufe = () => zeilen(B.protokoll).filter((z) => z.args?.includes('--system-prompt')).length;   // gestartete Lernläufe (Claude-Prozesse)
    const geprueft = async (seit) => { assert.ok(await bis(async () => ((await B.stand()).automatisch.geprueft ?? 0) > seit), 'Automatik hat geprüft'); return B.stand(); };
    assert.deepEqual((await B.stand()).automatisch, { an: true, ab: 15, geprueft: null, ergebnis: '' });
    for (let i = 0; i < 12; i++) datei(B.ordner, { titel: `Alt ${i}`, verlauf: [{ typ: 'ich', text: `Frage Nummer ${i}`, zeit: Date.now() - 3 * H + i }, { typ: 'fertig', dauer: 10, zeit: Date.now() - 3 * H + i + 1 }] });
    B.antworten(['Antwort 13', { text: 'lang', dauer: 1 }, 'Antwort 15', JSON.stringify({ vorschlaege: [] })]);
    let t = Date.now(); await B.chat('Gespräch 13');
    let s = await geprueft(t);
    assert.deepEqual([s.automatisch.ergebnis, s.stand.laeufe.length, laeufe()], ['13 von 15 neuen Gesprächen', 0, 0]);
    // Gespräch 14 arbeitet, bis die Prüfung es freigibt; Gespräch 15 wird fertig: 15 neue, aber eines arbeitet
    const frei = join(B.t, 'frei');
    await B.chat(`DAUER 1 FREIGABE ${frei}`, { warten: false });
    assert.ok(await bis(() => B.rest() === 2), 'Gespräch 14 hat seine Antwort genommen');
    t = Date.now(); await B.chat('Gespräch 15');
    s = await geprueft(t);
    assert.deepEqual([s.automatisch.ergebnis, s.stand.laeufe.length, laeufe()], ['ein Gespräch arbeitet', 0, 0]);
    // Gespräch 14 wird fertig: jetzt der Lauf
    writeFileSync(frei, '');
    assert.ok(await bis(async () => (await B.stand()).stand.laeufe.length === 1));
    s = await B.stand();
    assert.deepEqual([s.stand.letzterLauf.automatisch, s.stand.letzterLauf.gespraeche, s.stand.letzterLauf.fehler, s.stand.neu, laeufe()], [true, 15, undefined, 0, 1]);
    assert.match(s.automatisch.ergebnis, /^gestartet mit 15 Gesprächen/);
    // wieder genug neue Gespräche, aber der letzte Lauf ist keine 24 Stunden her
    for (let i = 0; i < 15; i++) datei(B.ordner, { titel: `Neu ${i}`, verlauf: [{ typ: 'ich', text: `Neue Frage ${i}`, zeit: Date.now() + i }] });
    B.antworten(['Antwort 16']);
    t = Date.now(); await B.chat('Gespräch 16');
    s = await geprueft(t);
    assert.deepEqual([s.automatisch.ergebnis, s.stand.laeufe.length, laeufe()], ['der letzte Lauf ist weniger als 24 Stunden her', 1, 1]);
    // 25 Stunden später (Zeit des Laufs zurückgesetzt): der nächste Zug startet wieder einen Lauf
    const ablage = join(B.ordner, 'erkenntnisse.json'), o = JSON.parse(readFileSync(ablage, 'utf8'));
    o.laeufe[0].start -= 25 * H; writeFileSync(ablage, JSON.stringify(o));
    B.antworten(['Antwort 17', JSON.stringify({ vorschlaege: [] })]);
    await B.chat('Gespräch 17');
    assert.ok(await bis(async () => (await B.stand()).stand.laeufe.length === 2));
    assert.deepEqual([(await B.stand()).stand.letzterLauf.gespraeche, laeufe()], [17, 2]);
  } finally { await serverBeenden(B.server); }
});

test.after(async () => { await serverBeenden(A.server); await ordnerWeg(tmp); });

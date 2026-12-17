// Engines wirklich unmittelbar bedienen können und ich live sehen kann, was die gerade bauen“). Ein Ort für jeden Werkzeug-Aufruf, vom eigenen Agent-Chat
// (agent.mjs, Weg „aktion“) und von Agenten außen (engine-mcp.mjs mit Ausweis, ausweis.mjs). Er
//  · führt aus: Aktionen mit Weg über den Web-Server (der holt sich die Aufträge über /dienst/wege und ruft sich selbst mit einem Geheimnis nur seines
//    Prozesses, web.mjs), Aktionen der App in der offenen Seite (Ereignis „seite“), frage_stellen als Karte im Fenster;
//  · fragt nach den Rechten: Agenten von außen dürfen, was engine.json → aktionen.vonAussen sagt (selbst: alles Harmlose ohne Karte, Vorgabe; fragen: jede
//    Änderung mit Karte; lesen: nichts ändern). stufe „fragt“ (löschen, veröffentlichen, senden, hochladen, Geld) hat immer eine Karte im Fenster. Die
//    Karte beantwortet nur der Nutzer im Fenster (Fenster-Schlüssel, F-149); kein Ausweis und kein Schlüssel eines Chats reicht dafür;
//  · zeigt live: jeder Aufruf geht sofort an das Fenster (GET /api/app/aktionen/live, public/aktionen-live.js) und an die Datei aktionen.jsonl im Ordner der
// Gespräche, dazu GET /api/app/aktionen/letzte.
// Wege (über den Socket des Dienstes; /api/app/… reicht der Web-Server weiter):
//   GET  /aktionen/liste                     Ausweis   { werkzeuge }
//   POST /aktionen/aufruf { name, args, wer } Ausweis  Ergebnis der Aktion ({ ok, … }); wartet auf eine Karte höchstens KARTE_WARTEN
//   GET  /dienst/wege                        intern    Aufträge für den Web-Server (Ereignisstrom)   POST /dienst/wege/ergebnis { nr, status, antwort }
//   GET  /api/app/aktionen/live              Ereignisse: anfang { letzte, karten, n }, aktion, ende, wer, karte, karte-weg, zeile, seite { nr, name, args }
//                                            (jedes mit n: Zähler aller Ereignisse)
//   GET  /api/app/aktionen/stand[?fenster=1] { n, karten, auftraege, laeufe }: kurze Frage der Seite alle 2 s; nur wenn sich etwas tut, öffnet sie den
//                                            Strom (Vorlage 0.6.1: ein immer offener Strom ließ Chrome ohne Fenster nie „Netz ruhig“ erreichen, Bilder und
//                                            Browser-Tests brachen nach 60 s ab). ?fenster=1 heißt: ein Fenster ist offen (Aufträge der App warten auf es)
//   GET  /api/app/aktionen/letzte?zahl=30    { engine, aktionen, karten, laeufe }
//   POST /api/app/aktionen/antwort { karte, erlauben, antwort? }   nur aus dem Fenster
//   POST /api/app/aktionen/ergebnis { nr, ergebnis }               nur aus dem Fenster (Ergebnis einer Aktion der App)
//   POST /api/app/aktionen/abbrechen { lauf }                      nur aus dem Fenster (Befehl abbrechen)
// Befehle (Vorlage 0.6.1, aktionen.eigene mit befehl): Der Dienst startet sie im Ordner der Engine ohne Shell (feste Liste, befehlArgumente), zeigt jede
// Zeile der Ausgabe live (Ereignis „zeile“, höchstens alle 250 ms), wartet höchstens „warten“ Sekunden auf das Ende und antwortet sonst mit der Kennung des
// Laufs; befehl_stand, befehl_abbrechen, befehle_lesen. „frist“ beendet ihn hart. Laufende Befehle halten einen sanften Neustart des Dienstes auf.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawn } from 'node:child_process';
import { aktionen, befehlArgumente, wegAnfrage } from './aktionen.mjs';
import { AUSWEIS_KOPF, ausweisGilt, ausweisSichern } from './ausweis.mjs';
import { eigeneUmgebung, gruppeBeenden, istWin, laufen, mitnehmen, t3Cli } from './plattform.mjs';
import { N } from './nutzer.mjs';

// Wahl, nicht gemessen: so lange wartet ein Aufruf auf eine Karte (danach „wartet noch“, derselbe Aufruf hängt sich wieder an), auf die offene App, auf
// den Web-Server (Neustart) und auf eine Aktion mit Weg (Kurs einlesen, Neustart)
const KARTE_WARTEN = 10 * 60e3, SEITE_FRIST = 15e3, WEB_WARTEN = 15e3, WEG_FRIST = 5 * 60e3;
// Ein Fenster gilt als offen, wenn es in den letzten 6 s nach dem Stand gefragt hat: dreimal der Takt der Seite (2 s, public/aktionen-live.js)
const FENSTER_TAKT = 2000, FENSTER_OFFEN = 3 * FENSTER_TAKT, ZEILE_TAKT = 250, MAX_LAEUFE = 50;
const MAX_LETZTE = 200, DATEI_MAX = 1e6;
const kurz = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// Gleichwertige JSON-Objekte können ihre Felder in verschiedener Reihenfolge liefern.
const sortierteFelder = (_, wert) => wert && typeof wert === 'object' && !Array.isArray(wert)
  ? Object.fromEntries(Object.keys(wert).sort().map(k => [k, wert[k]])) : wert;
const ART = { claude: 'Claude', codex: 'Codex', chat: 'Agent-Chat', agent: 'Agent' };
// Antwort eines Wegs als Ergebnis für den Agenten: ein Fehler ist ein Status ab 400, ok: false oder ein gesetzter Fehlertext. fehler: null, '' oder false
// heißt „kein Fehler“.
export function wegErgebnis(status, a = {}) {
  const fehlerText = a.fehler == null || a.fehler === false || a.fehler === '' ? '' : typeof a.fehler === 'string' ? a.fehler : JSON.stringify(a.fehler);
  return status >= 200 && status < 400 && !fehlerText && a.ok !== false ? { ...a, ok: true } : { ...a, ok: false, status, fehler: fehlerText || (a.ok === false ? 'Der Weg meldet ok: false' : `Antwort ${status}`) };
}

export function aktionenDienst({ wurzel, ordner, adresse, name = 'Engine', engine = {}, fenster, intern, json, koerper, log = () => {} }) {
  const V = aktionen(wurzel, { engine });
  if (V.fehler.length) log(`Werkzeuge: engine.json: ${V.fehler.join('; ')}`);
  // Kein Ausweis für Probe-Server ohne eigenen Ort: Der Ausweis gehört der Engine, nicht einem Lauf; angelegt wird er nur, wenn er fehlt
  // Die Adresse trägt nur der Dienst der echten Engine ein (ein Probe-Server mit eigenem Ausweis-Ordner auch, Prüfungen)
  if (!process.env.ENGINE_PROBE || process.env.ENGINE_AUSWEIS_ORDNER) try { ausweisSichern(wurzel, { name, adresse }); } catch (e) { log(`Ausweis: ${e.message}`); }
  const DATEI = join(ordner, 'aktionen.jsonl');
  const LIVE = new Set(), FENSTER = new Set(), WEB = [], KARTEN = new Map(), VORGAENGE = new Map(), SEITE = new Map(), WEGE = new Map(), TITEL = new Map(), LAEUFE = new Map();
  let ZAEHLER = 0, fensterZeit = 0;   // Ereignisse bisher; letzte Frage eines Fensters nach dem Stand
  let LETZTE = [];
  try { LETZTE = readFileSync(DATEI, 'utf8').trim().split('\n').slice(-50).map((z) => { try { return JSON.parse(z); } catch { return null; } }).filter(Boolean); } catch { /* noch keine */ }

  const an = (o, wer = LIVE) => { if (wer === LIVE) o.n = ++ZAEHLER; const t = `data: ${JSON.stringify(o)}\n\n`; for (const r of wer) try { r.write(t); } catch { /* weg */ } };
  const fensterOffen = () => FENSTER.size > 0 || Date.now() - fensterZeit < FENSTER_OFFEN;
  const oeffentlich = (e) => { const { args, ...rest } = e; return rest; };   // Eingaben bleiben im Dienst (können lang oder vertraulich sein)
  function sichern(e) {
    try {
      appendFileSync(DATEI, JSON.stringify(oeffentlich(e)) + '\n');
      if (statSync(DATEI).size > DATEI_MAX) writeFileSync(DATEI, readFileSync(DATEI, 'utf8').trim().split('\n').slice(-500).join('\n') + '\n');
    } catch { /* Ordner weg (Prüfung zu Ende) */ }
  }

  // ── Wer handelt: Claude oder Codex, Titel des T3-Chats (T3 schreibt ihn als custom-title in die Sitzung von Claude Code; sonst t3 thread list) ──
  const werSchluessel = (w) => w.faden || w.sitzung || w.gespraech || '';
  const werName = (w) => { const t = TITEL.get(werSchluessel(w)) || w.titel; return t ? `${ART[w.art] ?? 'Agent'} · ${kurz(t, 60)}` : (ART[w.art] ?? 'Agent') + (w.art !== 'chat' && !w.faden ? ' (Terminal)' : ''); };
  function claudeTitel(sitzung) {
    if (!/^[\w-]{8,80}$/.test(sitzung)) return '';
    const H = process.env.ENGINE_KONTEN_HEIM || homedir();
    const wurzeln = process.env.ENGINE_AGENTEN_WURZELN?.split(delimiter).filter(Boolean) ?? [...new Set([process.env.CLAUDE_CONFIG_DIR, join(H, '.claude-team'), join(H, '.claude')].filter(Boolean))];
    for (const w of wurzeln) {
      const p = join(w, 'projects'); if (!existsSync(p)) continue;
      for (const n of readdirSync(p)) {
        const d = join(p, n, `${sitzung}.jsonl`); if (!existsSync(d)) continue;
        let t = ''; try { for (const m of readFileSync(d, 'utf8').matchAll(/"type":"(?:custom-title","customTitle|ai-title","aiTitle)":"((?:[^"\\]|\\.)*)"/g)) t = JSON.parse(`"${m[1]}"`); } catch { /* unlesbar */ }
        return t;
      }
    }
    return '';
  }
  async function t3Titel(faden, ort) {
    if (process.env.ENGINE_PROBE && !process.env.ENGINE_T3_TITEL) return '';   // Probe-Server und Tests fragen das echte T3 nicht
    const c = t3Cli(); if (!c || !/^[\w-]{4,80}$/.test(faden)) return '';
    const t = await laufen(c.befehl, [...c.vorne, 'thread', 'list', '--project', ort || wurzel, '--json'], { ms: 8000 });
    try { const l = JSON.parse(t); return kurz((Array.isArray(l) ? l : l.threads ?? []).find((x) => x.threadId === faden || x.id === faden)?.title, 80); } catch { return ''; }
  }
  function werAufloesen(w) {
    const k = werSchluessel(w); if (!k || TITEL.has(k) || w.art === 'chat') return;
    TITEL.set(k, '');
    (async () => (w.sitzung && claudeTitel(w.sitzung)) || (w.faden && await t3Titel(w.faden, w.ordner)) || '')().then((t) => {
      if (!t) return; TITEL.set(k, t);
      for (const e of LETZTE) if (e.werSchluessel === k) e.werName = werName(w);
      an({ typ: 'wer', schluessel: k, name: werName(w) });
    }).catch(() => {});
  }

  // ── Protokoll: Beginn, Zustand, Ende ──
  function melden(wer, w, args = {}) {
    werAufloesen(wer);
    const e = { id: randomUUID(), zeit: Date.now(), wer: { art: wer.art, ...(wer.faden ? { faden: wer.faden } : {}) }, werSchluessel: werSchluessel(wer), werName: werName(wer),
      name: w.name, satz: kurz(V.satz(w.name, args), 200), aendert: w.aendert, stufe: V.stufeVon(w, args), status: 'laeuft', args };
    LETZTE.push(e); if (LETZTE.length > MAX_LETZTE) LETZTE = LETZTE.slice(-MAX_LETZTE);
    an({ typ: 'aktion', aktion: oeffentlich(e) });
    return e;
  }
  function status(e, s, mehr = {}) { Object.assign(e, { status: s }, mehr); an({ typ: 'aktion', aktion: oeffentlich(e) }); }
  function ende(e, r, w = V.finde(e.name)) {
    const ok = !!r && r.ok !== false;
    e.status = ok ? 'fertig' : r?.abgelehnt ? 'abgelehnt' : r?.wartet ? 'wartet' : 'fehler';
    e.dauer = Date.now() - e.zeit;
    e.kurz = ok ? '' : kurz(r?.fehler ?? r?.hinweis ?? '', 160);
    if (ok && w?.zeigt) { const wert = w.zeigt.markiere ? w.zeigt.markiere.split('.').reduce((o, k) => o?.[k], r) : null; e.zeigt = { bereich: w.zeigt.bereich, ...(wert != null ? { markiere: String(wert).slice(0, 200) } : {}) }; }
    an({ typ: 'ende', aktion: oeffentlich(e) });
    if (e.status !== 'wartet') sichern(e);
  }

  // ── Ausführen ──
  // Weg des Servers: Auftrag an den neuesten Web-Server, der zuhört (beim Neustart kurz keiner: so lange warten wie der Web-Server auf den Dienst)
  async function weg(w, args) {
    const { methode, pfad, koerper: k } = wegAnfrage(w, args);
    for (const bis = Date.now() + WEB_WARTEN; !WEB.length && Date.now() < bis;) await new Promise((ok) => setTimeout(ok, 100));
    const ziel = WEB.at(-1); if (!ziel) return { ok: false, fehler: 'Der Web-Server der Engine antwortet gerade nicht. Gleich noch einmal versuchen.' };
    const nr = randomUUID();
    const r = await new Promise((ok) => {
      const uhr = setTimeout(() => { WEGE.delete(nr); ok({ status: 0, antwort: { fehler: 'Der Web-Server hat nicht rechtzeitig geantwortet.' } }); }, WEG_FRIST);
      WEGE.set(nr, (x) => { clearTimeout(uhr); WEGE.delete(nr); ok(x); });
      an({ typ: 'weg', nr, name: w.name, methode, pfad, koerper: k }, [ziel]);
    });
    const a = r.antwort && typeof r.antwort === 'object' && !Array.isArray(r.antwort) ? r.antwort : { inhalt: r.antwort };
    return wegErgebnis(r.status, a);
  }
  // In der offenen App: alle offenen Fenster bekommen den Auftrag, das erste Ergebnis gilt
  // Fragt das Fenster nur nach dem Stand (Strom zu), bekommt es den Auftrag, sobald es den Strom öffnet (der Stand nennt ihn).
  function seite(w, args) {
    if (!fensterOffen()) return Promise.resolve({ ok: false, fehler: `Das Fenster der Engine ist gerade nicht offen. Sag ${N.wem}, dass er es öffnen soll, oder mach ohne dieses Werkzeug weiter.` });
    const nr = randomUUID(), auftrag = { typ: 'seite', nr, name: w.name, args };
    return new Promise((ok) => {
      const uhr = setTimeout(() => { SEITE.delete(nr); ok({ ok: false, fehler: 'Die App hat nicht rechtzeitig geantwortet.' }); }, SEITE_FRIST);
      const f = (r) => { clearTimeout(uhr); SEITE.delete(nr); ok(r && typeof r === 'object' && !Array.isArray(r) ? r : { ok: false, fehler: 'Die App hat nichts zurückgegeben.' }); };
      f.auftrag = auftrag; SEITE.set(nr, f);
      an(auftrag, FENSTER);
    });
  }

  // ── Befehle (Vorlage 0.6.1) ──
  const laufStand = (L) => ({ lauf: L.id, name: L.name, satz: L.satz, status: L.status, laeuft: !L.ende, code: L.code, sekunden: Math.round(((L.ende ?? Date.now()) - L.start) / 100) / 10, letzte: L.zeilen.at(-1)?.text ?? '' });
  function abbrechen(L) { if (L.ende) return false; L.status = 'abgebrochen'; gruppeBeenden(L.kind); return true; }
  function befehl(w, args, e) {
    const fertig = (r) => { if (e) ende(e, r, w); return r; };
    let argv; try { argv = befehlArgumente(w.befehl, args); } catch (x) { return Promise.resolve(fertig({ ok: false, fehler: x.message })); }
    const [prog, ...rest] = argv, id = `lauf-${randomUUID().slice(0, 8)}`;
    const L = { id, name: w.name, satz: e?.satz ?? w.name, start: Date.now(), ende: null, status: 'laeuft', code: null, zeilen: [], nr: 0 };
    let uhr = null;
    const neu = (t, fehl) => {
      const text = String(t).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').slice(0, 500); if (!text.trim()) return;
      L.zeilen.push({ nr: ++L.nr, text, ...(fehl ? { fehl: true } : {}) }); if (L.zeilen.length > 400) L.zeilen.splice(0, L.zeilen.length - 400);
      if (e && !uhr) uhr = setTimeout(() => { uhr = null; e.fortschritt = L.zeilen.at(-1)?.text ?? ''; an({ typ: 'zeile', id: e.id, lauf: id, text: e.fortschritt, zeilen: L.nr }); }, ZEILE_TAKT);
    };
    function mitlesen(strom, fehl) {
      let rest = '';
      strom.setEncoding('utf8').on('data', (text) => {
        rest += text;
        let i;
        while ((i = rest.indexOf('\n')) >= 0) { neu(rest.slice(0, i), fehl); rest = rest.slice(i + 1); }
        if (rest.length > 4000) { neu(rest, fehl); rest = ''; }
      }).on('end', () => { if (rest) neu(rest, fehl); });
    }
    try {
      L.kind = mitnehmen(spawn(prog === 'node' ? process.execPath : prog, rest, { cwd: wurzel, windowsHide: true, detached: !istWin, stdio: ['ignore', 'pipe', 'pipe'], env: { ...eigeneUmgebung(), ENGINE_AKTION_LAUF: id } }));   // eigene Gruppe: Abbruch trifft auch die Kinder
    } catch (x) { return Promise.resolve(fertig({ ok: false, fehler: `Start ging nicht: ${x.message}` })); }
    LAEUFE.set(id, L); if (e) e.lauf = id;
    for (const alt of [...LAEUFE.values()].filter((x) => x.ende).slice(0, Math.max(0, LAEUFE.size - MAX_LAEUFE))) LAEUFE.delete(alt.id);
    mitlesen(L.kind.stdout, false);
    mitlesen(L.kind.stderr, true);
    const frist = setTimeout(() => { if (!L.ende) { L.status = 'frist'; gruppeBeenden(L.kind); } }, w.frist * 1000); frist.unref?.();
    const ergebnis = () => {
      const s = laufStand(L), aus = L.zeilen.slice(-40).map((z) => z.text).join('\n');
      return s.status === 'fertig' ? { ok: true, lauf: id, code: 0, sekunden: s.sekunden, ausgabe: aus }
        : { ok: false, lauf: id, status: s.status, code: L.code, sekunden: s.sekunden, ausgabe: aus,
          fehler: s.status === 'frist' ? `Frist von ${w.frist} s überschritten, der Befehl wurde beendet` : s.status === 'abgebrochen' ? 'abgebrochen' : `endete mit ${L.code}: ${L.zeilen.filter((z) => z.fehl).at(-1)?.text ?? L.zeilen.at(-1)?.text ?? ''}`.slice(0, 300) };
    };
    const zu = new Promise((ok) => {
      const schluss = (code) => { if (L.ende) return; clearTimeout(frist); L.code = code; L.ende = Date.now(); if (L.status === 'laeuft') L.status = code === 0 ? 'fertig' : 'fehler'; ok(); };
      L.kind.on('error', (x) => { neu(`Start ging nicht: ${x.message}`, true); schluss(-1); });
      L.kind.on('close', (code) => schluss(code ?? -1));
    });
    zu.then(() => { clearTimeout(uhr); if (e) { e.fortschritt = L.zeilen.at(-1)?.text ?? ''; ende(e, ergebnis(), w); } });
    return Promise.race([zu.then(ergebnis), new Promise((ok) => setTimeout(ok, w.warten * 1000).unref?.()).then(() => (L.ende ? ergebnis()
      : { ok: true, laeuft: true, lauf: id, sekunden: laufStand(L).sekunden, ausgabe: L.zeilen.slice(-15).map((z) => z.text).join('\n'),
        hinweis: `Läuft weiter (länger als ${w.warten} s). Stand mit befehl_stand { lauf: "${id}" }, Abbruch mit befehl_abbrechen. ${N.Wer} sieht die Ausgabe live im Fenster.` }))]);
  }
  function lauf(w, a) {
    if (w.name === 'befehle_lesen') return { ok: true, laeufe: [...LAEUFE.values()].slice(-20).map(laufStand) };
    const L = LAEUFE.get(String(a.lauf ?? '')); if (!L) return { ok: false, fehler: 'Lauf unbekannt (befehle_lesen nennt die Kennungen).' };
    if (w.name === 'befehl_abbrechen') { const ja = abbrechen(L); return { ok: true, ...laufStand(L), ...(ja ? {} : { hinweis: 'war schon zu Ende' }) }; }
    const ab = Number(a.ab) || 0;
    return { ok: true, ...laufStand(L), zeilen: L.zeilen.filter((z) => z.nr > ab).slice(-60), weiterAb: L.nr };
  }
  // Ausführen ohne die App: Weg des Servers, Befehl, Stand eines Laufs. Bei Befehlen schließt befehl() den Eintrag selbst ab (auch wenn er weiterläuft).
  async function ausfuehren(w, a, e) {
    if (w.ort === 'weg') return weg(w, a);
    if (w.ort === 'befehl') return befehl(w, a, e);
    if (w.ort === 'lauf') return lauf(w, a);
    return { ok: false, fehler: `Werkzeug ${w.name} läuft in der App` };
  }
  // Eine offene Karte gehört zu einem Vorgang. Jeder Aufrufer wartet auf dessen gemeinsames Ergebnis.
  function gemeinsamesErgebnis(k) {
    k.ergebnis ??= Promise.resolve().then(() => k.auswerten(k.entscheidung)).finally(() => VORGAENGE.delete(k.schluessel));
    return k.ergebnis;
  }
  function warten(k) {
    if (k.entscheidung) return gemeinsamesErgebnis(k);
    return new Promise((ok) => {
      const weiter = (r) => { clearTimeout(uhr); ok(r); };
      const uhr = setTimeout(() => { k.warten.delete(weiter); ok(WARTET(k.eintrag)); }, KARTE_WARTEN);
      k.warten.add(weiter);
    });
  }
  function karte(e, schluessel, auswerten, { art = 'erlauben', frage = '', antworten = [], kopf = '' } = {}) {
    const k = { id: `k-${randomUUID()}`, schluessel, eintrag: e, art, frage: kurz(frage, 1000), antworten, kopf: kurz(kopf, 30), zeit: Date.now(), warten: new Set(), auswerten };
    KARTEN.set(k.id, k); VORGAENGE.set(schluessel, k);
    e.karte = k.id; status(e, 'wartet');
    an({ typ: 'karte', karte: karteOeffentlich(k) });
    return warten(k);
  }
  const karteOeffentlich = (k) => ({ id: k.id, art: k.art, frage: k.frage, antworten: k.antworten, kopf: k.kopf, zeit: k.zeit, aktion: oeffentlich(k.eintrag) });
  function karteSchliessen(k, r) {
    KARTEN.delete(k.id); an({ typ: 'karte-weg', id: k.id, ...('erlaubt' in r ? { erlaubt: r.erlaubt } : {}) });
    k.entscheidung = r;
    // Ohne Wartende bleibt die Entscheidung beim Vorgang. Erst die Wiederholung nimmt sie entgegen.
    for (const weiter of k.warten) weiter(gemeinsamesErgebnis(k));
    k.warten.clear();
  }

  const WARTET = (e) => ({ ok: false, wartet: true, hinweis: `${N.Wer} hat noch nicht entschieden. Die Karte bleibt im Fenster der Engine${FENSTER.size ? '' : ' (das Fenster ist gerade zu)'}. Ruf das Werkzeug später mit denselben Angaben noch einmal auf; dann zählt dieselbe Karte.`, karte: e.karte });
  const ABGELEHNT = { ok: false, abgelehnt: true, hinweis: `${N.Wer} hat es nicht erlaubt. Mach es nicht auf anderem Weg; frag nach, was er möchte.` };

  // Aufruf eines Agenten von außen (MCP-Server „engine“): Rechte, Karte, Ausführen, Protokoll
  async function aufruf({ wer = {}, name: n, args = {} }) {
    const w = V.finde(String(n ?? '')), a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    if (!w) return { ok: false, fehler: `Werkzeug unbekannt: ${kurz(n, 60)}` };
    const falsch = w.pruefen?.(a); if (falsch) return { ok: false, fehler: falsch };
    const werO = { art: /claude/i.test(wer.client ?? '') ? 'claude' : /codex/i.test(wer.client ?? '') ? 'codex' : 'agent', faden: kurz(wer.faden, 80), sitzung: kurz(wer.sitzung, 80), ordner: kurz(wer.ordner, 500) };
    const freigabe = V.stufeVon(w, a) === 'fragt' || (w.aendert && V.vonAussen === 'fragen');
    const schluessel = w.ort === 'chat' || freigabe
      ? JSON.stringify([werO.art, werO.faden, werO.sitzung, werO.faden || werO.sitzung ? '' : kurz(wer.verbindung, 80), werO.ordner, w.name, a], sortierteFelder) : null;
    const vorhanden = VORGAENGE.get(schluessel);
    if (vorhanden) return warten(vorhanden);
    const e = melden(werO, w, a);
    function fertig(r) { ende(e, r, w); return r; }
    if (w.aendert && V.vonAussen === 'lesen') return fertig({ ok: false, fehler: 'Agenten von außen dürfen in dieser Engine nur lesen (engine.json → aktionen.vonAussen).' });
    if (w.ort === 'chat') {
      const antworten = [...new Set((Array.isArray(a.antworten) ? a.antworten : []).map((x) => kurz(x, 200)).filter(Boolean))].slice(0, 6);
      if (!kurz(a.frage, 1) || antworten.length < 2) return fertig({ ok: false, fehler: 'frage_stellen braucht eine Frage und 2 bis 6 verschiedene Antworten.' });
      return karte(e, schluessel, (k) => fertig(k.wartet ? WARTET(e) : k.abgelehnt ? { ok: false, abgelehnt: true, hinweis: `${N.Wer} hat die Frage abgelehnt, ohne zu antworten.` } : { ok: true, antwort: k.antwort, ...(k.eigene ? { eigene: true } : {}) }), { art: 'frage', frage: a.frage, antworten, kopf: a.kopf });
    }
    async function starten() {
      let r;
      try { r = w.ort === 'seite' ? await seite(w, a) : await ausfuehren(w, a, e); } catch (x) { return fertig({ ok: false, fehler: x.message }); }
      return w.ort === 'befehl' ? r : fertig(r);
    }
    if (freigabe) {
      return karte(e, schluessel, (k) => {
        if (k.wartet) return fertig(WARTET(e));
        if (!k.erlaubt) return fertig(ABGELEHNT);
        status(e, 'laeuft');
        return starten();
      });
    }
    return starten();
  }

  // ── Wege ──
  async function api(req, res, was) {
    if (was === 'live' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ typ: 'anfang', engine: name, n: ZAEHLER, letzte: LETZTE.slice(-30).map(oeffentlich), karten: [...KARTEN.values()].map(karteOeffentlich) })}\n\n`);
      //?fenster=1: die offene App (public/aktionen-live.js), sie führt auch Aufträge der App aus; andere Leser nur mitlesen
      const istFenster = new URL(req.url, 'http://x').searchParams.get('fenster') === '1';
      LIVE.add(res); if (istFenster) { FENSTER.add(res); for (const f of SEITE.values()) if (f.auftrag) res.write(`data: ${JSON.stringify(f.auftrag)}\n\n`); }   // Aufträge, die auf ein Fenster warten
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* weg */ } }, 20000);
      req.on('close', () => { clearInterval(ping); LIVE.delete(res); FENSTER.delete(res); });
      return;
    }
    if (was === 'stand' && req.method === 'GET') {
      if (new URL(req.url, 'http://x').searchParams.get('fenster') === '1') fensterZeit = Date.now();
      return json(res, { n: ZAEHLER, karten: KARTEN.size, auftraege: SEITE.size, laeufe: [...LAEUFE.values()].filter((L) => !L.ende).length });
    }
    if (was === 'letzte' && req.method === 'GET') {
      const zahl = Math.max(1, Math.min(MAX_LETZTE, Number(new URL(req.url, 'http://x').searchParams.get('zahl')) || 30));
      return json(res, { engine: name, n: ZAEHLER, aktionen: LETZTE.slice(-zahl).map(oeffentlich), karten: [...KARTEN.values()].map(karteOeffentlich), laeufe: [...LAEUFE.values()].slice(-10).map(laufStand) });
    }
    if (req.method !== 'POST') return json(res, { fehler: 'unbekannt' }, 404);
    // Karten beantworten und Ergebnisse der App: nur das Fenster (Schlüssel, F-149), nie ein Agent mit Ausweis
    if (!fenster(req)) return json(res, { fehler: 'Das geht nur im Fenster der Engine.' }, 403);
    let o; try { o = await koerper(req); } catch (x) { return json(res, { fehler: x.message }, 400); }
    if (was === 'antwort') {
      const k = KARTEN.get(String(o.karte ?? '')); if (!k) return json(res, { fehler: 'Diese Karte ist schon entschieden.' }, 409);
      if (k.art === 'frage') {
        const t = kurz(o.antwort, 4000); if (o.erlauben === false || !t) karteSchliessen(k, { abgelehnt: true }); else karteSchliessen(k, { antwort: t, ...(k.antworten.includes(t) ? {} : { eigene: true }) });
      } else karteSchliessen(k, { erlaubt: o.erlauben === true });
      return json(res, { ok: true });
    }
    if (was === 'ergebnis') { const f = SEITE.get(String(o.nr ?? '')); if (f) f(o.ergebnis); return json(res, { ok: !!f }); }
    if (was === 'abbrechen') { const L = LAEUFE.get(String(o.lauf ?? '')); if (!L) return json(res, { fehler: 'Lauf unbekannt' }, 404); return json(res, { ok: abbrechen(L), lauf: laufStand(L) }); }
    return json(res, { fehler: 'unbekannt' }, 404);
  }
  // Wege nur über den Socket: Web-Server (intern) und Agenten von außen (Ausweis). true: behandelt
  async function dienstWeg(req, res, pfad) {
    if (pfad === '/dienst/wege' && req.method === 'GET') {
      if (!intern(req)) return json(res, { fehler: 'nur der Web-Server dieser Engine' }, 403), true;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); res.write(': da\n\n');
      WEB.push(res); req.on('close', () => { const i = WEB.indexOf(res); if (i >= 0) WEB.splice(i, 1); });
      return true;
    }
    if (pfad === '/dienst/wege/ergebnis' && req.method === 'POST') {
      if (!intern(req)) return json(res, { fehler: 'nur der Web-Server dieser Engine' }, 403), true;
      let o; try { o = await koerper(req); } catch (x) { return json(res, { fehler: x.message }, 400), true; }
      const f = WEGE.get(String(o.nr ?? '')); if (f) f({ status: Number(o.status) || 0, antwort: o.antwort }); return json(res, { ok: !!f }), true;
    }
    if (pfad === '/aktionen/liste' || pfad === '/aktionen/aufruf') {
      if (!ausweisGilt(wurzel, String(req.headers[AUSWEIS_KOPF] ?? ''))) return json(res, { fehler: 'Ausweis fehlt oder stimmt nicht (werkzeuge/ausweis.mjs).' }, 403), true;
      if (pfad === '/aktionen/liste' && req.method === 'GET') return json(res, { werkzeuge: V.liste() }), true;
      if (req.method !== 'POST') return json(res, { fehler: 'Nur POST' }, 405), true;
      let o; try { o = await koerper(req); } catch (x) { return json(res, { fehler: x.message }, 400), true; }
      return json(res, await aufruf({ wer: o.wer && typeof o.wer === 'object' ? o.wer : {}, name: o.name, args: o.args })), true;
    }
    return false;
  }
  return {
    V, api, dienstWeg, melden, status, ende, weg, ausfuehren, aufruf,
    beschaeftigt: () => [...[...KARTEN.values()].map((k) => ({ id: k.id, titel: k.eintrag.werName, status: 'wartet' })),
      ...[...LAEUFE.values()].filter((L) => !L.ende).map((L) => ({ id: L.id, titel: L.satz, status: 'denkt' }))],
    beenden: () => { for (const k of [...KARTEN.values()]) karteSchliessen(k, { wartet: true }); for (const L of LAEUFE.values()) abbrechen(L); for (const r of [...LIVE, ...WEB]) try { r.end(); } catch { /* weg */ } },
  };
}

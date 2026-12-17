// Auswertung des Agent-Chats.
// Nur lesen: zählt aus den gespeicherten Gesprächen (<Agent-Ordner>/<id>.json, Verlauf wie in werkzeuge/agent.mjs), was im Zeitraum geschah. Es zählen nur
// echte Gespräche (mit einer Nachricht des Nutzers, wie echt() in agent.mjs). Keine geschätzten Zahlen: Was fehlt, ist null.
//   GET /api/app/agent/auswertung?tage=7|30   (1 bis 365, sonst 7) →
//     { zeitraum: { tage, von, bis }, gespraeche, nachrichten, zuege, fehlerZahl, zuegeMitFehler, fehlerquote, antwortzeit: { median, p90, werte },
//       verbrauch: { usd, zuege, ohneWert }, rueckfragen: { gestellt, erlaubt, abgelehnt, zurueckgestellt, immer },
//       werkzeuge: [{ name, anzahl, fehlgeschlagen }], jeTag: [{ tag, zuege, fehler, gespraeche: [{ id, titel, zuege, fehler, nachrichten, zeit }] }],
//       davor: { von, bis, gespraeche, nachrichten, zuege, fehlerZahl, jeTag } }
// fehlerZahl, nicht fehler: Ein Feld „fehler“ heißt in den Antworten der Engine „etwas ging schief“ (die Seite las die Zahl so und zeigte nichts).
// Zeitraum: ab Mitternacht (Ortszeit) vor tage − 1 Tagen bis jetzt. jeTag: jeder Tag des Zeitraums in Ortszeit, der älteste zuerst, auch Tage ohne Zug,
// mit den Gesprächen des Tages (Nachricht, Zug oder Fehler an dem Tag; nach der Zeit ihres ersten Ereignisses dort). davor: der gleich lange Zeitraum
// unmittelbar davor, mit denselben Zählern und Tagen (für den Vergleich und die grauen Balken der Oberfläche, Nachtrag Nr. 7).
// Gespräche: mit mindestens einer Nachricht im Zeitraum. Nachrichten: alle „ich“, auch nachgeschobene. Züge: Ereignisse „fertig“. Ein Zug hatte einen
// Fehler, wenn nach seinem Beginn (Nachricht, die nicht nachgeschoben war, oder voriges „fertig“) und vor seinem „fertig“ ein „fehler“ steht;
// Fehlerquote = Züge mit Fehler / Züge (ohne Züge null). fehlerZahl zählt alle „fehler“, auch die ohne „fertig“ (Prozess abgestürzt).
// Antwortzeit: fertig.dauer (Claude Code duration_ms, Codex durationMs; je Zug, in den Gesprächen der Engines steigt und fällt der Wert), nur Werte
// über 0 (Abbrüche meldet Claude Code mit 0). Median und 90 % nach dem Rangverfahren: Wert an Rang ⌈p·n⌉ der sortierten Liste, also immer ein gemessener.
// Verbrauch: fertig.kosten ist bei Claude Code die laufende Summe der Sitzung, nicht der Zug. Claude Code 2.1.326 beschreibt total_cost_usd so:
// „cumulative across turns in streaming-input sessions … read the latest result rather than summing across results“; eine fortgesetzte Sitzung macht
// mit der gespeicherten Summe weiter, /clear setzt sie zurück, Abbrüche können 0 melden; „An estimate, not a billing statement“. Je Zug zählt darum
// die Differenz zur vorigen Summe desselben Gesprächs (auch aus der Zeit vor dem Zeitraum); ist die Summe gesunken (/clear, Neustart ohne gespeicherte
// Summe), der neue Wert selbst; eine 0 in einem Zug mit Fehler ist kein Wert. Nachgesehen am 20.11.2026 in den Gesprächen der Engines an diesem Mac:
// 223 von 237 aufeinanderfolgenden Werten stiegen, und nach 30 von 30 erkennbaren Neustarts seit 11.11.2026 (Pause über 20 Minuten, anderes Modell
// oder andere Denkstufe) lief die Summe weiter. Eine Summe der Werte zählte frühere Züge mehrfach. Grenze: Startet Claude Code ohne gespeicherte
// Summe neu und kostet der erste Zug mehr als die alte Summe, zählt nur der Teil darüber. Codex meldet keine Kosten: seine Züge stehen bei ohneWert.
// Werkzeuge: Ereignisse „werkzeug“ im Zeitraum nach Name; fehlgeschlagen: sein „werkzeug-ende“ (gleiche id) hat ok: false, auch wenn abgelehnt.
// Rückfragen: „frage“ (gestellt) und „entschieden“: erlaubt, abgelehnt, zurückgestellt (der Nutzer schrieb statt zu antworten), dazu „Immer“.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const GESPRAECH_DATEI = /^[0-9a-f-]{36}\.json$/;
export const echt = (g) => Array.isArray(g?.verlauf) && g.verlauf.some((e) => e?.typ === 'ich');
// Alle echten Gespräche eines Ordners, Datei für Datei gelesen (zwischen zwei Dateien kommt der Chat dran). Kaputte Dateien fallen weg.
// auslassen(id, mtimeMs): true heißt, die Datei gar nicht erst lesen (werkzeuge/erkenntnisse.mjs: seit der letzten Auswertung unverändert).
export async function gespraecheLesen(ordner, { auslassen = null } = {}) {
  let namen = []; try { namen = (await readdir(ordner)).filter((f) => GESPRAECH_DATEI.test(f)); } catch { return []; }
  const aus = [];
  for (const f of namen) {
    const id = f.slice(0, -5), pfad = join(ordner, f);
    try {
      if (auslassen && auslassen(id, (await stat(pfad)).mtimeMs)) continue;
      const g = JSON.parse(await readFile(pfad, 'utf8'));
      if (echt(g)) aus.push({ ...g, id: typeof g.id === 'string' ? g.id : id });
    } catch { /* kaputt oder gerade entfernt */ }
  }
  return aus;
}

const zwei = (n) => String(n).padStart(2, '0');
export const tagVon = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`; };
// Mitternacht (Ortszeit) des Tages, der n Tage vor ms liegt; über das Datum gerechnet, nicht in Stunden (Sommerzeit)
const mitternacht = (ms, n = 0) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime(); };
const zahl = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
// Rangverfahren mit ganzen Zahlen (p in Prozent), damit keine Rundung des Rechners den Rang verschiebt
const rang = (sortiert, prozent) => (sortiert.length ? sortiert[Math.ceil((prozent * sortiert.length) / 100) - 1] : null);
export const tageWert = (x) => { const t = Number(x); return Number.isInteger(t) && t >= 1 && t <= 365 ? t : 7; };

export function auswerten(gespraeche, { tage = 7, jetzt = Date.now() } = {}) {
  tage = tageWert(tage);
  const von = mitternacht(jetzt, tage - 1), bis = jetzt, davorVon = mitternacht(jetzt, 2 * tage - 1);
  const s = { gespraeche: 0, nachrichten: 0, zuege: 0, fehler: 0, zuegeMitFehler: 0, usd: 0, mitWert: 0, dauern: [],
    rueckfragen: { gestellt: 0, erlaubt: 0, abgelehnt: 0, zurueckgestellt: 0, immer: 0 }, werkzeuge: new Map() };
  const davor = { gespraeche: 0, nachrichten: 0, zuege: 0, fehlerZahl: 0 };
  // Tage beider Zeiträume: Züge, Fehler und je Gespräch, was an dem Tag geschah
  const TAGE = new Map(), tagVonZeit = (z) => { const k = tagVon(z); let t = TAGE.get(k); if (!t) TAGE.set(k, (t = { zuege: 0, fehler: 0, g: new Map() })); return t; };
  for (const g of gespraeche) {
    if (!echt(g)) continue;
    let stand = null, zugFehler = false, aktiv = false, aktivDavor = false;
    const offen = new Map(), titel = String(g.titel ?? '').slice(0, 120) || 'Gespräch';   // offen: Werkzeug im Zeitraum, id → Name, bis sein Ende kommt
    for (const e of g.verlauf) {
      if (!e || typeof e !== 'object') continue;
      const z = typeof e.zeit === 'number' ? e.zeit : null, drin = z !== null && z >= von && z <= bis, vorher = z !== null && z >= davorVon && z < von;
      if ((drin || vorher) && (e.typ === 'ich' || e.typ === 'fertig' || e.typ === 'fehler')) {
        const t = tagVonZeit(z), x = t.g.get(g.id) ?? { id: g.id, titel, zuege: 0, fehler: 0, nachrichten: 0, zeit: z };
        if (e.typ === 'fertig') { t.zuege++; x.zuege++; } else if (e.typ === 'fehler') { t.fehler++; x.fehler++; } else x.nachrichten++;
        t.g.set(g.id, x);
        if (vorher) { if (e.typ === 'ich') { davor.nachrichten++; aktivDavor = true; } else if (e.typ === 'fertig') davor.zuege++; else davor.fehlerZahl++; }
      }
      switch (e.typ) {
        case 'ich':
          if (!e.nachgeschoben && !e.rueckfrage) zugFehler = false;   // ein neuer Zug beginnt
          if (drin) { s.nachrichten++; aktiv = true; }
          break;
        case 'fehler':
          zugFehler = true;
          if (drin) s.fehler++;
          break;
        case 'fertig': {
          const k = zahl(e.kosten); let wert = null;
          if (k !== null && k >= 0 && !(k === 0 && zugFehler)) { wert = stand !== null && k >= stand ? k - stand : k; stand = k; }
          if (drin) {
            s.zuege++; if (zugFehler) s.zuegeMitFehler++;
            const d = zahl(e.dauer); if (d !== null && d > 0) s.dauern.push(d);
            if (wert !== null) { s.usd += wert; s.mitWert++; }
          }
          zugFehler = false;
          break;
        }
        case 'frage': if (drin) s.rueckfragen.gestellt++; break;
        case 'entschieden':
          if (!drin) break;
          if (e.zurueck) s.rueckfragen.zurueckgestellt++; else if (e.erlaubt === true) s.rueckfragen.erlaubt++; else s.rueckfragen.abgelehnt++;
          if (e.immer === true) s.rueckfragen.immer++;
          break;
        case 'werkzeug': {
          if (!drin) break;
          const n = String(e.name ?? 'Werkzeug').slice(0, 120), w = s.werkzeuge.get(n) ?? { name: n, anzahl: 0, fehlgeschlagen: 0 };
          w.anzahl++; s.werkzeuge.set(n, w); if (e.id !== undefined) offen.set(e.id, n);
          break;
        }
        case 'werkzeug-ende':
          if (offen.has(e.id)) { if (e.ok === false) s.werkzeuge.get(offen.get(e.id)).fehlgeschlagen++; offen.delete(e.id); }
          break;
        default: break;
      }
    }
    if (aktiv) s.gespraeche++;
    if (aktivDavor) davor.gespraeche++;
  }
  const sortiert = [...s.dauern].sort((a, b) => a - b);
  const tagAus = (n) => { const k = tagVon(mitternacht(jetzt, n)), t = TAGE.get(k); return { tag: k, zuege: t?.zuege ?? 0, fehler: t?.fehler ?? 0, gespraeche: t ? [...t.g.values()].sort((a, b) => a.zeit - b.zeit) : [] }; };
  return {
    zeitraum: { tage, von, bis },
    gespraeche: s.gespraeche, nachrichten: s.nachrichten, zuege: s.zuege, fehlerZahl: s.fehler, zuegeMitFehler: s.zuegeMitFehler,
    fehlerquote: s.zuege ? Math.round((s.zuegeMitFehler / s.zuege) * 1e4) / 1e4 : null,
    antwortzeit: { median: rang(sortiert, 50), p90: rang(sortiert, 90), werte: sortiert.length },
    verbrauch: { usd: s.mitWert ? Math.round(s.usd * 1e6) / 1e6 : null, zuege: s.mitWert, ohneWert: s.zuege - s.mitWert },
    rueckfragen: s.rueckfragen,
    werkzeuge: [...s.werkzeuge.values()].sort((a, b) => b.anzahl - a.anzahl || a.name.localeCompare(b.name, 'de')),
    jeTag: Array.from({ length: tage }, (_, i) => tagAus(tage - 1 - i)),
    davor: { von: davorVon, bis: von - 1, ...davor, jeTag: Array.from({ length: tage }, (_, i) => tagAus(2 * tage - 1 - i)) },
  };
}

// Für den Weg GET /api/app/agent/auswertung (werkzeuge/agent.mjs)
export async function auswertung(ordner, { tage, jetzt = Date.now() } = {}) { return auswerten(await gespraecheLesen(ordner), { tage, jetzt }); }

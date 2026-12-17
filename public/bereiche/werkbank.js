// Bereich „Werkbank“ (⌘1): Aufbau in 3D drehen und bearbeiten, Bauteile einsetzen, Leitungen ziehen, messen und eigene Werte eintragen.
// Gewählter Entwurf A „Werkbank“ mit Kacheln aus B und Rechenweg-Karten aus C (docs/entwuerfe/2026-12-12-werkbank): links Gliederung und Bibliothek,
// Mitte die Bühne mit schwebenden Werkzeugen, rechts der Inspektor. Jede Änderung geht über die Wege in werkzeuge/ohm/web.mjs (dieselben Werkzeuge,
// die Agenten haben) und kommt mit dem Ergebnis des Rechenkerns zurück.
import { api, post, esc, dateiManager } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { blattAuf } from '../blatt.js';
import { menueAuf } from '../kontextmenue.js';
import { Werkbank3D } from '../ohm/szene.js';
import { streifen, streifenName, lochWelt } from '../ohm/raster.js';
import { LEITUNGSFARBEN, LED_FARBEN, alsHex } from '../ohm/farben.js';
import { streifenHtml, schublade, andocken } from '../ohm/streifen.js';
import { steuerung } from '../ohm/steuern.js';
import { modelleSetzen } from '../ohm/modelle3d.js';
import { MESSFELDER } from '../ohm/mechanik-eingabe.js';
import { beineVon, biegeHoehe, biegungPruefen, innenRadius, beinLaengen, mittenRadius, reichweite, STEHEND } from '../ohm/beine.js';   // gebogene Beine, versetzte Körper
import { modellStatus } from '../ohm/modellstatus.js';   // geprüftes Modell oder Ersatzkörper, mit Herkunft der Maße   // geprüfte 3D-Modelle   // die offene Werkbank für Agenten
import { STANDARD_OPTIONEN, normalisiereErgebnis, simulieren, standardAnalyse } from '../ohm/simulation.js';
import { ausgabeSchritt, interpoliereWert, potentialFarbe, potentialSkala, stromTempo, STROM_V_MAX, si as simSi } from '../ohm/sim-mathe.js';
import { simLeiste, simLeisteAbbauen, simLeisteZeitAktualisieren, standardBodeKanal, standardKanaele, verfuegbareKanaele } from '../ohm/sim-leiste.js';
import { simInspektor } from '../ohm/sim-inspektor.js';

const MERKEN = 'ohmwerk:aufbau';
const WERKZEUGE = [['waehlen', 'mouse-pointer-2', 'Wählen'], ['stecken', 'move-3d', 'Stecken'], ['leitung', 'spline', 'Leitung'], ['messen', 'gauge', 'Messen'], ['mass', 'ruler-dimension-line', 'Maß']];
const ANSICHTEN = [['schraeg', 'Schräg'], ['oben', 'Oben'], ['unten', 'Unten'], ['vorn', 'Vorn'], ['seite', 'Seite']];
const FARBEN = Object.fromEntries(Object.entries(LEITUNGSFARBEN).map(([n, f]) => [n, alsHex(f)]));   // alle Farben, die der Server erlaubt
// Zustand lesen und setzen, Geändertes zeigen (public/ohm/steuern.js); Stand und Bühne als Getter, weil die Werkbank sie bei jedem Öffnen neu setzt
const agent = steuerung({ get st() { return st; }, get w3() { return w3; }, laden, waehle, werkzeug, buehneZeigen: () => buehneZeigen(), linksZeigen: () => linksZeigen(),
  rechtsZeigen: () => rechtsZeigen(), buehne: () => c?.mitte.querySelector('.ow-buehne'), links: () => c?.links, werkzeuge: WERKZEUGE.map(([id]) => id), ansichten: ANSICHTEN.map(([id]) => id), farben: Object.keys(FARBEN) });
const QUELLE = { datenblatt: 'Datenblatt', aufdruck: 'Aufdruck', gemessen: 'gemessen', katalog: 'Katalog', annahme: 'Annahme', einstellung: 'eingestellt', offen: 'offen', unbekannt: 'ohne Quelle' };
const SYMBOL = { widerstand: 'component', potentiometer: 'sliders-horizontal', kondensator: 'cylinder', elko: 'cylinder', diode: 'zap', led: 'lightbulb', npn: 'cpu', pnp: 'cpu', nmos: 'cpu', pmos: 'cpu',
  taster: 'toggle-right', schalter: 'toggle-right', umschalter: 'toggle-right', spannungsquelle: 'battery', stromquelle: 'battery', ic: 'microchip', verbinder: 'plug', lampe: 'lightbulb', sicherung: 'shield-check' };
// Namen der Werte für Menschen (Formelzeichen bleiben dahinter sichtbar)
const WERTNAME = { R: 'Widerstand', P_max: 'Nennleistung', toleranz: 'Toleranz', U_F: 'Durchlassspannung', I_max: 'Höchststrom', U_R_max: 'Sperrspannung', U: 'Spannung', R_i: 'Innenwiderstand', C: 'Kapazität',
  U_max: 'Nennspannung', beta: 'Stromverstärkung β', U_BE: 'Basis-Emitter-Spannung', U_CE_sat: 'Sättigungsspannung', I_C_max: 'Kollektorstrom max.', stellung: 'Stellung', R_on: 'Kontaktwiderstand', I_ruhe: 'Ruhestrom', farbe: 'Farbe', aufdruck: 'Aufdruck',
  durchmesser_mm: 'Durchmesser', hoehe_mm: 'Höhe', I: 'Strom', U_th: 'Schwellspannung', I_D_max: 'Drainstrom max.' };
const EINHEIT = { R: 'Ω', P_max: 'W', U_F: 'V', I_max: 'A', U_R_max: 'V', U: 'V', R_i: 'Ω', C: 'F', U_max: 'V', U_BE: 'V', U_CE_sat: 'V', I_C_max: 'A', R_on: 'Ω', I_ruhe: 'A', durchmesser_mm: 'mm', hoehe_mm: 'mm', I: 'A', U_th: 'V', I_D_max: 'A' };

// Zahl als Text wie der Rechenkern (3 Stellen, SI-Vorsatz, Komma)
const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
export function si(x, e = '') {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–'; if (x === 0) return `0 ${e}`.trim();
  if (e === 'mm') return `${String(Math.round(x * 10) / 10).replace('.', ',')} mm`;
  const [f, p] = SI.find(([g]) => Math.abs(x) >= g * 0.9995) ?? SI[SI.length - 1];
  return `${String(Number((x / f).toPrecision(3))).replace('.', ',').replace('-', '−')} ${p}${e}`.trim();
}
const wertVon = (v) => (v !== null && typeof v === 'object' ? v.wert : v);
const quelleVon = (v) => (v !== null && typeof v === 'object' ? v.quelle ?? 'unbekannt' : 'unbekannt');
function wertText(k, v) {
  const w = wertVon(v); if (w === null || w === undefined) return 'offen';
  if (k === 'toleranz') return `±${String(Math.round(w * 1000) / 10).replace('.', ',')} %`;
  if (k === 'stellung') return `${Math.round(w * 100)} %`;
  if (typeof w === 'number') return si(w, EINHEIT[k] ?? '');
  return { gruen: 'grün', weiss: 'weiß' }[w] ?? String(w);
}

let c = null, w3 = null, st = null, katalog = null, zuordnung = null, inventarFehler = null, modelleDaten = null, belege = new Map();
let zug = null;          // Leitung, die gerade gezogen wird: { druck: Loch oder Pin beim Drücken, x, y, gezogen }
let tippVorher = null;   // Stand vor dem ersten Klick eines Doppelklicks: Der Doppelklick zoomt und nimmt zurück, was dieser Klick gesetzt hat
let zugAbbrechen = () => {};   // Esc während eines Zugs (gesetzt in buehneEinrichten)
const neuerStand = () => ({ id: null, aufbau: null, ergebnis: null, fassungen: [], auswahl: null, werkzeug: 'waehlen', ansicht: 'schraeg', links: 'aufbau', rechts: 'werte', suche: '',
  setzen: null, drehung: 0, leitungStart: null, leitungSeite: 'oben', farbe: 'rot', spitzen: [], massPunkte: [], zeiger: null, fehler: null, laedt: false,
  sim: null, simAlt: null, simStatus: 'leer', simAnalyse: null, simAuto: true, simReiter: 'zeitverlauf',
  simKanaele: [], simKanaeleInit: false, simZeit: 0, simSpielt: false, simZeitlupe: 1000,
  simCursorA: null, simCursorB: null, simCursorAktiv: 'A', simBodeCursorA: null, simBodeCursorB: null,
  simBodeKanal: null, simEntfaltet: true, simHoehe: 256, simEbenen: { strom: false, spannung: false },
  simQuelleBasis: null });

// ── Daten ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const teil = (id) => st.aufbau?.bauteile?.find((b) => b.id === id);
const kurzName = (b) => b.name ?? String(eintrag(b.typ)?.name ?? b.typ).split(',')[0].replace(/\s*\(.*\)\s*$/, '');
const eintrag = (typ) => katalog?.bauteile.find((e) => e.typ === typ);
const ergebnisVon = (id) => st.ergebnis?.bauteile?.find((b) => b.id === id);
const groesse = (id, n) => ergebnisVon(id)?.groessen?.find((g) => g.name === n);
const traeger = (id) => st.aufbau?.traeger?.find((t) => t.id === id);
// Netz eines Lochs (auch eines leeren Lochs im selben Streifen) oder eines Pins
function netzVon(ref) {
  const N = st.ergebnis?.netze; if (!N || !ref) return null;
  const direkt = N.find((n) => n.punkte.includes(ref)); if (direkt) return direkt;
  const i = ref.indexOf(':'); if (i < 0) return null;
  const t = traeger(ref.slice(0, i)), k = t && streifen(t, ref.slice(i + 1)); if (!k) return null;
  return N.find((n) => n.punkte.some((p) => p.startsWith(`${t.id}:`) && streifen(t, p.slice(t.id.length + 1)) === k)) ?? null;
}
function uebernehmen(d) {
  if (d.aufbau) { st.aufbau = d.aufbau; st.id = d.aufbau.id ?? st.id; }
  if ('kollisionen' in d) st.kollisionen = d.kollisionen;
  if ('ergebnis' in d) st.ergebnis = d.ergebnis; if (d.rechenfehler) st.fehler = d.rechenfehler; else if (d.ergebnis) st.fehler = null;
  if (d.fassungen) st.fassungen = d.fassungen;
  if ('wege' in d) st.wege = d.wege ?? null;   // Wege der Steckbrücken vom Server (wege.js)
  if (st.auswahl?.art === 'teil' && !teil(st.auswahl.id)) st.auswahl = null;
  if (st.auswahl?.art === 'leitung' && !st.aufbau.leitungen?.some((l) => l.id === st.auswahl.id)) st.auswahl = null;
  w3?.setze(st.aufbau, new Map(katalog.bauteile.map((e) => [e.typ, e])), st.wege); w3?.ergebnis(st.ergebnis);
  if (st.auswahl) w3?.waehle(st.auswahl.id); allesZeigen(); kollisionMarken();
  vorschauMerken();
  const neueBasis = st.aufbau?.basis ?? null;
  if (neueBasis !== st.simQuelleBasis) {
    const warInitial = st.simQuelleBasis === null;
    st.simQuelleBasis = neueBasis;
    if (!warInitial && st.simAuto !== false && (st.blatt === 'simulation' || st.rechts === 'simulation' || st.sim)) {
      simEntprelltStarten();
    }
  }
}

// ── Simulation: Abruf, Zeitsteuerung, Kanalwahl und Live-Aktualisierung ──────────────────────────────────────────────────────────
let simUhr = null, simAbort = null, simLaufNr = 0;
function simEntprelltStarten() {
  clearTimeout(simUhr);
  // Entprellung sammelt direkt aufeinanderfolgende Änderungen vor der Neuberechnung
  simUhr = setTimeout(() => { if (c && st?.id) simStarten(); }, 320);
}
function simMomentaneNetze() {
  const s = st?.sim?.zustand === 'nicht_konvergiert' ? st.simAlt : st?.sim;
  if (s?.art === 'tran' && Array.isArray(s.zeit) && s.zeit.length) {
    return (s.netzeMeta ?? []).map((n) => {
      const kurve = s.netzeReihen?.[n.id];
      const u = kurve ? interpoliereWert(s.zeit, kurve, st.simZeit) : n.spannung;
      return { ...n, spannung: u };
    });
  }
  if (s?.art === 'ac' && Array.isArray(s.frequenz) && s.frequenz.length) {
    const f = st.simBodeCursorA ?? s.frequenz[0];
    return (s.netzeMeta ?? []).map((n) => {
      const ac = s.netzeAc?.[n.id];
      const u = ac ? interpoliereWert(s.frequenz, ac.betrag, f) : n.spannung;
      return { ...n, spannung: u };
    });
  }
  if (s?.netzeMeta?.length) return s.netzeMeta;
  return st?.ergebnis?.netze ?? [];
}
function netzeListeAktualisieren() {
  if (!c?.links || st?.blatt !== 'simulation' || st?.links !== 'aufbau') return;
  const zeitKopf = c.links.querySelector('.ow-netze-zeit');
  if (zeitKopf) zeitKopf.textContent = st.sim?.art === 'tran' ? `bei ${simSi(st.simZeit ?? 0, 's', 3)}` : '';
  const netze = simMomentaneNetze(), skala = potentialSkala(netze), map = new Map(netze.map((n) => [n.id, n]));
  for (const row of c.links.querySelectorAll('[data-netz-id]')) {
    const n = map.get(row.dataset.netzId); if (!n) continue;
    const f = potentialFarbe(n.spannung, skala.uMax, n.bestimmt !== false);
    const farbeEl = row.querySelector('.ow-netz-farbe'), wertEl = row.querySelector('.ow-netz-wert');
    if (farbeEl) farbeEl.style.background = f.css;
    if (wertEl) wertEl.textContent = n.bestimmt === false ? 'offen' : simSi(n.spannung, 'V');
  }
}
function simZeitAusBuehne(t) {
  if (!st) return;
  st.simZeit = t;
  if (c?.mitte) simLeisteZeitAktualisieren(c.mitte, st);
  netzeListeAktualisieren();
  marken();
}
function simZeitSetzen(t) {
  st.simZeit = t;
  w3?.simZeitSetzen(t);
  simZeitAusBuehne(t);
}
function simAnwenden(erg, { reiterBehalten = false } = {}) {
  if (!erg) return;
  st.sim = erg;
  if (erg.zustand !== 'nicht_konvergiert') st.simAlt = erg;
  st.simStatus = erg.zustand === 'nicht_konvergiert' ? 'fehler' : 'fertig';
  const verfuegbar = verfuegbareKanaele(erg, st.aufbau);
  const keys = new Set(verfuegbar.map((k) => k.key));
  const passenNoch = st.simKanaele.some((k) => keys.has(k));
  if (!st.simKanaeleInit || (!passenNoch && verfuegbar.length && st.simKanaele.length)) {
    st.simKanaele = standardKanaele(verfuegbar);
    st.simKanaeleInit = true;
  }
  // Bode-Kanal: Was der Nutzer gewählt hat, bleibt; sonst der Knoten mit dem größten Frequenzgang. Nicht aus dem Zeitbereich erben,
  // sonst zeigte Bode nach Zeitbereich → Wechselstrom den Quellenknoten (flach 0 dB) statt des Filterausgangs (gefunden am 16.12.2026).
  if (erg.art === 'ac' && (!st.simBodeKanalGewaehlt || !keys.has(st.simBodeKanal))) {
    st.simBodeKanal = standardBodeKanal(verfuegbar); st.simBodeKanalGewaehlt = false;
  }
  if (erg.art === 'tran' && Array.isArray(erg.zeit) && erg.zeit.length) {
    const t0 = erg.zeit[0], tEnd = erg.zeit.at(-1);
    // Neue Dauer: Cursor wieder auf 10 % und 90 % (sonst blieben sie bei 2 ms und 18 ms, wenn die Dauer von 20 ms auf 10 s wächst)
    if (st.simZeitBereich !== tEnd) { st.simCursorA = null; st.simCursorB = null; st.simZeitBereich = tEnd; }
    if (!Number.isFinite(st.simZeit) || st.simZeit < t0 || st.simZeit > tEnd) st.simZeit = t0;
    if (!Number.isFinite(st.simCursorA) || st.simCursorA < t0 || st.simCursorA > tEnd) st.simCursorA = t0 + (tEnd - t0) * 0.1;
    if (!Number.isFinite(st.simCursorB) || st.simCursorB < t0 || st.simCursorB > tEnd) st.simCursorB = tEnd - (tEnd - t0) * 0.1;
    if (!reiterBehalten && st.simReiter === 'bode') st.simReiter = 'zeitverlauf';
  } else if (erg.art === 'ac' && Array.isArray(erg.frequenz) && erg.frequenz.length) {
    const f0 = erg.frequenz[0], fEnd = erg.frequenz.at(-1);
    if (!Number.isFinite(st.simBodeCursorA) || st.simBodeCursorA < f0 || st.simBodeCursorA > fEnd) st.simBodeCursorA = f0;
    if (!Number.isFinite(st.simBodeCursorB) || st.simBodeCursorB < f0 || st.simBodeCursorB > fEnd) st.simBodeCursorB = fEnd;
    if (!reiterBehalten) st.simReiter = 'bode';
  }
  w3?.simSetzen(st.sim, { zeit: st.simZeit, zeitlupe: st.simZeitlupe, spielt: st.simSpielt, onZeit: simZeitAusBuehne });
  w3?.simEbenenSetzen(st.simEbenen);
  allesZeigen();
}
async function simStarten() {
  if (!st?.id || !st.aufbau) return;
  simAbort?.abort();
  const ctrl = simAbort = new AbortController();
  const nr = ++simLaufNr;
  st.simAnalyse ??= standardAnalyse('tran', st.aufbau);
  if (st.sim && st.sim.zustand !== 'nicht_konvergiert') st.simAlt = st.sim;
  st.simStatus = 'rechnet';
  st.simSpielt = false;
  w3?.simWiedergabeSetzen(false);
  simLeisteRender();
  rechtsZeigen();
  buehneZeigen();
  try {
    const erg = await simulieren({ id: st.id, analyse: st.simAnalyse, optionen: STANDARD_OPTIONEN, signal: ctrl.signal, kontext: st.ergebnis });
    if (ctrl.signal.aborted || nr !== simLaufNr || !c) return;
    simAnwenden(erg);
  } catch (err) {
    if (ctrl.signal.aborted || err.name === 'AbortError' || nr !== simLaufNr || !c) return;
    if (err.nichtVorhanden && st.ergebnis) {
      const altOp = normalisiereErgebnis({
        ...st.ergebnis,
        analyse: { art: 'op' },
        pruefungen: [...(st.ergebnis.pruefungen ?? []), { stufe: 'hinweis', text: 'Rechenwerk-Endpunkt /api/app/ohm/simulieren noch nicht aktiv — Gleichstrom-Arbeitspunkt angezeigt.' }],
      }, st.ergebnis);
      simAnwenden(altOp, { reiterBehalten: true });
      return;
    }
    st.simStatus = 'fehler';
    st.sim = normalisiereErgebnis({ zustand: 'fehler', grund: err.message, analyse: st.simAnalyse, pruefungen: [{ stufe: 'fehler', text: err.message }] }, st.ergebnis);
    allesZeigen();
  }
}
function simLeisteRender() {
  if (!c?.mitte) return;
  if (st.blatt !== 'simulation') { simLeisteAbbauen(c.mitte); c.mitte.querySelector('.ow-sim-leiste')?.remove(); return; }
  simLeiste(c.mitte, st, {
    messenTabelle,
    onSchliessen: () => blattWaehlen('raum'),
    onReiter: (r) => { st.simReiter = r; simLeisteRender(); },
    onWiedergabe: () => {
      st.simSpielt = !st.simSpielt;
      w3?.simWiedergabeSetzen(st.simSpielt, { zeitlupe: st.simZeitlupe });
      simLeisteRender();
    },
    onZeit: (t) => simZeitSetzen(t),
    onZeitlupe: (f) => {
      st.simZeitlupe = f;
      w3?.simWiedergabeSetzen(st.simSpielt, { zeitlupe: f });
    },
    onCursor: (welcher, t) => {
      if (welcher === 'B') st.simCursorB = t; else st.simCursorA = t;
      simLeisteRender();
    },
    onCursorAktiv: (welcher) => { st.simCursorAktiv = welcher; simLeisteRender(); },
    onKanalToggle: (key, an) => {
      const s = new Set(st.simKanaele);
      if (an) s.add(key); else s.delete(key);
      st.simKanaele = [...s]; st.simKanaeleInit = true;
      simLeisteRender();
    },
    onKanalEntfernen: (key) => {
      st.simKanaele = st.simKanaele.filter((k) => k !== key); st.simKanaeleInit = true;
      simLeisteRender();
    },
    onKanaeleSetzen: (liste) => {
      st.simKanaele = liste; st.simKanaeleInit = true;
      simLeisteRender();
    },
    onBodeKanal: (key) => { st.simBodeKanal = key; st.simBodeKanalGewaehlt = true; simLeisteRender(); },
    onBodePhaseToggle: () => { st.simEntfaltet = !st.simEntfaltet; simLeisteRender(); },
    onBodeCursor: (welcher, f) => {
      if (welcher === 'B') st.simBodeCursorB = f; else st.simBodeCursorA = f;
      w3?.simZeitSetzen(f);
      simLeisteRender();
      netzeListeAktualisieren();
    },
    onAnalyseWechsel: (art) => { st.simAnalyse = standardAnalyse(art, st.aufbau); simStarten(); },
    onNeuSimulieren: () => simStarten(),
    onHoehe: (h) => { st.simHoehe = h; },
  });
}
// Vorschaubild für die Aufbauten: Nach einer Änderung malt die Werkbank 2,5 s später, was die Bühne zeigt (480 × 300 PNG), und
// legt es als bild.png in den Ordner des Aufbaus. Einmal je Stand (basis), nur in der 3D-Ansicht und nicht bei Beispielen.
const VORSCHAU_GEMALT = new Map();   // Kennung → basis des zuletzt gemalten Stands
let vorschauUhr = null;
function vorschauMerken() {
  clearTimeout(vorschauUhr);
  const id = st.id, basis = st.aufbau?.basis;
  if (!id || !basis || beispiel() || VORSCHAU_GEMALT.get(id) === basis) return;
  vorschauUhr = setTimeout(async () => {
    if (!c || !w3 || st.id !== id || st.aufbau?.basis !== basis || (st.blatt && st.blatt !== 'raum') || document.hidden || !w3.el.clientWidth) return;
    try {
      const quelle = w3.el, b = 480, h = 300, k = document.createElement('canvas'); k.width = b; k.height = h;
      w3.render(); const s = Math.max(b / quelle.width, h / quelle.height), qw = b / s, qh = h / s;
      k.getContext('2d').drawImage(quelle, (quelle.width - qw) / 2, (quelle.height - qh) / 2, qw, qh, 0, 0, b, h);
      await post(`/api/app/ohm/aufbau/${encodeURIComponent(id)}/vorschau`, { bild: k.toDataURL('image/png') });
      VORSCHAU_GEMALT.set(id, basis);
    } catch { /* nächster Stand versucht es wieder */ }
  }, 2500);
}
let ladeNr = 0, uhr, schreibt = false;
function eingabeAktiv() {
  return w3?.el.matches(':active') || st.leitungStart || document.querySelector('.web-blatt') ||
    (document.activeElement?.matches('input,textarea,select,[contenteditable=true]') && !document.activeElement.closest('.agk'));
}
function kollisionsStand(r) {
  return { anzahl: r.kollisionen.length, paare: r.kollisionen.slice(0, 40), offen: r.offen.length, loesbar: r.vorschlag?.aenderungen?.length ?? 0 };
}
async function laden(id, { auffrischen = false, leise = false } = {}) {
  const alt = st.aufbau, n = ++ladeNr, gleich = auffrischen && id === st.id;
  const pfad = '/api/app/ohm/aufbau/' + encodeURIComponent(id);
  st.laedt = true;
  try {
    const d = await api(pfad + (gleich && alt?.basis ? '?seit=' + alt.basis : ''));
    if (n !== ladeNr || d.unveraendert || (gleich && alt !== st.aufbau)) return;
    let e = null, f = null, k;
    try { e = (await api(pfad + '/rechnen')).ergebnis; } catch (x) { f = x.message; }
    try { k = kollisionsStand(await api(pfad + '/kollisionen')); } catch { k = undefined; }
    if (n !== ladeNr || (gleich && alt !== st.aufbau) || (leise && (schreibt || eingabeAktiv()))) return;
    if (!gleich) {
      if (st.versetzen) st.farbe = st.versetzen.farbe;
      clearTimeout(simUhr); simAbort?.abort(); simLaufNr++;
      st.sim = null; st.simAlt = null; st.simStatus = 'leer'; st.simAnalyse = null; st.simSpielt = false;
      st.simKanaele = []; st.simKanaeleInit = false; st.simZeit = 0; st.simCursorA = null; st.simCursorB = null;
      st.simBodeCursorA = null; st.simBodeCursorB = null; st.simBodeKanal = null; st.simBodeKanalGewaehlt = false; st.simSchrittGewaehlt = false; st.simQuelleBasis = null;
      st.simEbenen = { strom: false, spannung: false };
      w3?.simSetzen(null, { spielt: false }); w3?.simEbenenSetzen(st.simEbenen);
      st.rechts = 'werte'; st.versetzen = null; st.auswahl = null; st.leitungStart = null; st.leitungSeite = 'oben'; st.spitzen = []; st.massPunkte = []; st.setzen = null;
      st.werkzeug = 'waehlen'; st.blatt = 'raum'; st.ansicht = 'schraeg'; st.fehler = null;
      try { localStorage.setItem(MERKEN, id); } catch { /* privates Fenster */ }
    }
    st.fehler = f;
    uebernehmen({ aufbau: d.aufbau, fassungen: d.fassungen, wege: d.wege, ergebnis: e, rechenfehler: f, ...(k !== undefined ? { kollisionen: k } : {}) });
    if (!gleich) w3.ansicht(st.ansicht);
  } finally { if (n === ladeNr) st.laedt = false; }
}
async function nachziehen() {
  if (!st.id || document.hidden || st.laedt || schreibt || eingabeAktiv()) return;
  try { await laden(st.id, { auffrischen: true, leise: true }); } catch { /* Verbindung beim nächsten Durchgang erneut prüfen */ }
}
async function aendern(weg, daten = {}, satz = '') {
  const ziel = c, id = st.id;
  if (schreibt) { c.toast('Die vorige Änderung wird noch gespeichert.'); return null; }
  schreibt = true;
  try {
    const d = await post('/api/app/ohm/aufbau/' + encodeURIComponent(id) + weg, { ...daten, basis: st.aufbau?.basis });
    if (c !== ziel || id !== st.id) return null;
    uebernehmen(d); if (satz) c.toast(satz); return d;
  } catch (e) { ziel.toast(e.message, 5000); return null; }
  finally { schreibt = false; }
}
const beispiel = () => !!st.aufbau?.beispiel;
function nurEigene() { if (!beispiel()) return true; c.toast('Beispiele bleiben unverändert. „Als eigenen Aufbau kopieren“ im Titel oben.', 4500); return false; }

// ── Kopfleiste ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function kopf({ links, rechts }) {
  const a = st?.aufbau, f = st?.fassungen?.length ?? 0, zeit = a?.geaendert ? new Date(a.geaendert).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }) : '';
  links.innerHTML = `<button class="ow-titel" id="ow-titel" title="Aufbau wechseln oder neu anlegen">${esc(a?.titel ?? 'Werkbank')}${sym('chevron-down')}<span>${a ? (a.beispiel ? 'Beispiel' : [f ? `${f} ${f === 1 ? 'Fassung' : 'Fassungen'}` : '', zeit ? `gespeichert ${zeit}` : ''].filter(Boolean).join(' · ')) : ''}</span></button>`;
  rechts.insertAdjacentHTML('beforeend', `<button class="kn" id="ow-fassungen">${sym('history')}Fassungen</button><button class="kn" id="ow-export">${sym('image-down')}Bild und Stückliste</button><button class="kn haupt" id="ow-plus">${sym('plus')}Bauteil</button>`);
  links.querySelector('#ow-titel').onclick = (e) => aufbauMenue(e.currentTarget);
  rechts.querySelector('#ow-fassungen').onclick = fassungenBlatt;
  rechts.querySelector('#ow-export').onclick = exportieren;
  rechts.querySelector('#ow-plus').onclick = () => { st.links = 'bibliothek'; linksZeigen(); c.links.querySelector('.ow-suche input')?.focus(); };
}
async function aufbauMenue(knopf) {
  const r = knopf.getBoundingClientRect(); let liste = []; try { liste = (await api('/api/app/ohm/aufbauten')).aufbauten; } catch { /* */ }
  menueAuf(r.left, r.bottom + 4, [
    ...liste.slice(0, 12).map((a) => ({ text: `${a.titel}${a.beispiel ? ' · Beispiel' : ''}`, icon: a.id === st.id ? 'check' : 'circuit-board', tun: () => laden(a.id) })),
    '-', { text: 'Neuer Aufbau …', icon: 'plus', tun: neuerAufbau },
    ...(st.id ? [{ text: 'Als eigenen Aufbau kopieren …', icon: 'copy-plus', tun: () => neuerAufbau({ von: st.id }) }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => !beispiel() && post(`/api/app/ohm/aufbau/${encodeURIComponent(st.id)}/finder`).catch((e) => c.toast(e.message)) }] : []),
  ]);
}
function neuerAufbau({ von = null } = {}) {
  blattAuf({ titel: von ? 'Als eigenen Aufbau kopieren' : 'Neuer Aufbau', text: von ? `Kopie von „${st.aufbau?.titel ?? von}“ mit allen Bauteilen, Leitungen und Messungen.` : 'Ein Steckbrett mit 830 Kontakten liegt schon bereit; weitere Träger kommen über die Bibliothek.',
    felder: [{ id: 'titel', name: 'Titel', platzhalter: 'etwa LED mit Vorwiderstand', wert: von ? `${st.aufbau?.titel ?? ''} (eigen)`.replace(/^Beispiel: /, '') : '' }],
    knopf: von ? 'Kopieren' : 'Anlegen', tun: async (x) => { const d = await post('/api/app/ohm/aufbau', { titel: x.titel, ...(von ? { von } : {}) }); await laden(d.aufbau.id); } });
}
async function fassungenBlatt() {
  if (!st.id) return;
  const f = (await api(`/api/app/ohm/aufbau/${encodeURIComponent(st.id)}/fassungen`)).fassungen;
  blattAuf({ titel: 'Fassungen', text: f.length ? `Gesichert: ${f.slice(-6).reverse().map((x) => `Nr. ${x.nr} „${x.titel}“ (${new Date(x.wann).toLocaleString('de-AT', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })})`).join(' · ')}. Zum Zurückholen die Nummer eintragen; der jetzige Stand wird vorher gesichert.` : 'Noch keine Fassung gesichert. Gib dem jetzigen Stand einen Titel.',
    felder: [{ id: 'titel', name: 'Neue Fassung', platzhalter: 'Titel, etwa „vor dem Umbau“' }, ...(f.length ? [{ id: 'nr', name: 'Zurückholen', platzhalter: `Nummer 1 bis ${f.at(-1).nr}` }] : [])], knopf: 'Ausführen',
    tun: async (x) => {
      if (!nurEigene()) return;
      if (x.nr?.trim()) { await aendern(`/fassung/${Number(x.nr)}/zurueckholen`, {}, `Fassung ${x.nr} ist wieder der aktuelle Stand.`); return; }
      const d = await post(`/api/app/ohm/aufbau/${encodeURIComponent(st.id)}/fassung`, { titel: x.titel }); c.toast(`Fassung ${d.fassung.nr} gesichert.`);
      st.fassungen = (await api(`/api/app/ohm/aufbau/${encodeURIComponent(st.id)}/fassungen`)).fassungen; c.bereichKopf?.();
    } });
}
async function exportieren() {
  if (!nurEigene()) return;
  const id = st.id, geladen = w3.modelleBereit;
  try {
    await Promise.all([geladen, w3.licht()]);
    if (id !== st.id || geladen !== w3.modelleBereit || !w3.el.isConnected) throw new Error('Der Aufbau hat sich beim Laden geändert. Bitte noch einmal exportieren.');
    w3.schatten(); w3.ergebnis(st.ergebnis);
    const d = await post(`/api/app/ohm/aufbau/${encodeURIComponent(id)}/export`, { bild: w3.bild() });
    c.toast(`Stückliste und Bild liegen im Ordner des Aufbaus (${d.dateien.length} Dateien, export/).`, 5000);
  }
  catch (e) { c.toast(e.message, 5000); }
}

// ── Links: Gliederung und Bibliothek ───────────────────────────────────────────────────────────────────────────────────────────────
function zeile({ art, id, ic = null, farbe = null, name, wert = '', rot = false }) {
  const on = st.auswahl?.art === art && st.auswahl?.id === id;
  return `<button class="ow-z${on ? ' on' : ''}${rot ? ' rot' : ''}" data-art="${art}" data-id="${esc(id)}">${farbe ? `<span class="ow-farbe" style="background:${farbe}"></span>` : sym(ic ?? 'circle')}<span class="nm">${esc(name)}</span><span class="w">${esc(wert)}</span></button>`;
}
function teilWert(b) {
  const e = eintrag(b.typ), g = (n) => groesse(b.id, n);
  if (b.modell === 'led' || b.modell === 'diode') return g('I')?.text ?? '';
  if (b.modell === 'taster' || b.modell === 'schalter' || b.modell === 'umschalter') return { gedrueckt: 'gedrückt', los: 'los', an: 'an', aus: 'aus', a: 'Stellung a', b: 'Stellung b' }[b.zustand ?? e?.zustand] ?? '';
  const k = { widerstand: 'R', potentiometer: 'R', kondensator: 'C', elko: 'C', spannungsquelle: 'U' }[b.modell];
  return k ? wertText(k, b.werte?.[k] ?? e?.werte?.[k]) : wertVon(b.werte?.aufdruck ?? e?.werte?.aufdruck) ?? '';
}
const fehlerBei = (id) => st.ergebnis?.pruefungen?.some((p) => p.stufe === 'fehler' && p.bauteil === id);
const farbeVon = (b) => { const f = b.modell === 'led' ? LED_FARBEN[wertVon(b.werte?.farbe ?? eintrag(b.typ)?.werte?.farbe)] : undefined; return f === undefined ? null : alsHex(f); };
function linksZeigen() {
  const a = st.aufbau, L = c.links;
  const seg = `<div class="ow-segkopf"><div class="seg" id="ow-lseg"><b data-v="aufbau" class="${st.links === 'aufbau' ? 'on' : ''}">Aufbau</b><b data-v="bibliothek" class="${st.links === 'bibliothek' ? 'on' : ''}">Bibliothek</b></div></div>`;
  let h = '';
  if (st.links === 'aufbau') {
    if (!a) h = '<div class="ow-gruppe">Kein Aufbau geladen</div>';
    else {
      const teileUndLeitungen = () =>
        `<div class="ow-gruppe">Träger<span>${a.traeger?.length ?? 0}</span></div>${(a.traeger ?? []).map((t) => zeile({ art: 'traeger', id: t.id, ic: t.art === 'gehaeuse' ? 'box' : 'circuit-board', name: t.name ?? t.id, wert: t.id })).join('')}`
        + `<div class="ow-gruppe">Bauteile<span>${a.bauteile?.length ?? 0}</span></div>${(a.bauteile ?? []).map((b) => zeile({ art: 'teil', id: b.id, ic: SYMBOL[b.modell], farbe: farbeVon(b), name: `${b.id} · ${kurzName(b)}`, wert: teilWert(b), rot: fehlerBei(b.id) })).join('')}`
        + `<div class="ow-gruppe">Leitungen<span>${a.leitungen?.length ?? 0}</span></div>${(a.leitungen ?? []).map((l) => zeile({ art: 'leitung', id: l.id, farbe: FARBEN[l.farbe] ?? '#888', name: `${l.id} · ${kurz(l.von)} → ${kurz(l.nach)}${l.seite === 'unten' ? ' (unten)' : ''}`, wert: l.laenge_mm ? si(l.laenge_mm, 'mm') : '' })).join('')}`
        + (a.messungen?.length ? `<div class="ow-gruppe">Messungen<span>${a.messungen.length}</span></div>${a.messungen.map((m) => zeile({ art: 'messung', id: m.id, ic: 'gauge', name: `${m.groesse} ${m.an?.bauteil ? `an ${m.an.bauteil}` : m.an?.leitung ? `in ${m.an.leitung}` : `${kurz(m.zwischen?.[0])} – ${kurz(m.zwischen?.[1])}`}`, wert: si(m.wert, { U: 'V', I: 'A', R: 'Ω' }[m.groesse]) })).join('')}` : '')
        + (a.masse?.length ? `<div class="ow-gruppe">Maße<span>${a.masse.length}</span></div>${a.masse.map((m) => zeile({ art: 'mass', id: m.id, ic: 'ruler-dimension-line', name: `${m.id}${m.notiz ? ` · ${m.notiz}` : ''}`, wert: si(m.laenge_mm, 'mm') })).join('')}` : '');
      if (st.blatt === 'simulation') {
        const netze = simMomentaneNetze(), skala = potentialSkala(netze);
        const zeitBadge = st.sim?.art === 'tran' ? `bei ${simSi(st.simZeit ?? 0, 's', 3)}` : '';
        h += `<div class="ow-gruppe">Netze <span class="ow-netze-zeit">${esc(zeitBadge)}</span><span>${netze.length}</span></div>`;
        h += netze.length ? netze.map((n) => {
          const f = potentialFarbe(n.spannung, skala.uMax, n.bestimmt !== false);
          const ref = n.punkte?.find((p) => p.includes(':')) ?? n.id;
          const on = st.auswahl?.art === 'netz' && (st.auswahl.id === ref || st.auswahl.id === n.id) ? ' on' : '';
          const pTxt = n.bestimmt === false ? 'offen' : simSi(n.spannung, 'V');
          return `<button class="ow-z ow-netz-zeile${on}" data-art="netz" data-id="${esc(ref)}" data-netz-id="${esc(n.id)}"><span class="ow-farbe ow-netz-farbe" style="background:${f.css};border-color:#2a2140"></span><span class="nm">${esc(n.id)}${n.name && n.name !== n.id ? ` · ${esc(n.name)}` : ''}</span><span class="w ow-netz-wert">${esc(pTxt)}</span></button>`;
        }).join('') : '<div class="w-text" style="padding:4px 16px;color:var(--ink2)">Keine Netze für diesen Stand.</div>';
        h += `<details class="ow-aufklapp"><summary class="ow-gruppe">Bauteile & Leitungen<span>${a.bauteile?.length ?? 0}</span></summary>${teileUndLeitungen()}</details>`;
      } else {
        h += teileUndLeitungen();
      }
    }
  } else {
    const q = st.suche.trim().toLowerCase(), passt = (e) => !q || `${e.name} ${e.kategorie} ${(e.suchworte ?? []).join(' ')} ${(e.teilenummern ?? []).join(' ')}`.toLowerCase().includes(q);
    h += `<div class="ow-suche">${sym('search')}<input placeholder="Bauteil suchen" value="${esc(st.suche)}" spellcheck="false"></div>`;
    const gruppen = new Map(); for (const e of katalog?.bauteile ?? []) if (passt(e)) { if (!gruppen.has(e.kategorie)) gruppen.set(e.kategorie, []); gruppen.get(e.kategorie).push(e); }
    const tr = (katalog?.traeger ?? []).filter((e) => !q || `${e.name} träger`.toLowerCase().includes(q));
    if (tr.length) h += `<div class="ow-gruppe">Träger</div>${tr.map((e) => `<button class="ow-teil" data-traeger="${esc(e.typ)}">${sym(e.art === 'gehaeuse' ? 'box' : 'circuit-board')}<span>${esc(e.name)}</span></button>`).join('')}`;
    for (const [k, l] of gruppen) h += `<div class="ow-gruppe">${esc(k)}<span>${l.length}</span></div>${l.map((e) => {
      const inv = zuordnung?.[e.typ] ?? [], da = inv.length ? `<span class="da">${esc(inv[0].menge_text)}</span>` : '';
      return `<button class="ow-teil${st.setzen?.typ === e.typ ? ' on' : ''}" data-typ="${esc(e.typ)}" title="${esc(e.name)}">${sym(SYMBOL[e.modell] ?? 'circle')}<span>${esc(e.name)}</span><span class="u">${esc(kurzWerte(e))}${da ? ' · ' : ''}${da}</span></button>`; }).join('')}`;
    if (!h.includes('ow-teil')) h += '<div class="ow-gruppe">Nichts gefunden</div>';
  }
  const fuss = st.fehler ? `<span class="ow-punkt rot"></span><span>${esc(st.fehler)}</span>` : st.ergebnis ? (() => { const f = st.ergebnis.pruefungen?.filter((p) => p.stufe === 'fehler').length ?? 0, n = st.ergebnis.netze?.length ?? 0;
    if (!f && st.ergebnis.zustand === 'nur_netze') return `<span class="ow-punkt grau"></span><span>${n} Netze · nur Verbindungen</span>`;
    if (!f && st.ergebnis.zustand === 'keine_quelle') return `<span class="ow-punkt grau"></span><span>${n} Netze · ohne Quelle</span>`;
    return `<span class="ow-punkt${f ? ' rot' : ''}"></span><span>${f ? `${f} Fehler` : 'Gerechnet'} · ${n} Netze · ${String(Math.round((st.ergebnis.dauer_ms ?? 0) * 10) / 10).replace('.', ',')} ms</span>`; })()
    : `<span class="ow-punkt grau"></span><span>${st.links === 'bibliothek' && inventarFehler ? esc(inventarFehler) : 'Noch nicht gerechnet'}</span>`;
  L.innerHTML = `<div class="ow-feld">${streifenHtml(st)}${seg}<div class="ow-liste">${h}</div><div class="ow-fuss">${fuss}</div></div>`;
  L.querySelector('#ow-lseg').onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { st.links = v; linksZeigen(); } };
  const s = L.querySelector('.ow-suche input'); if (s) s.oninput = () => { st.suche = s.value; const pos = s.selectionStart; linksZeigen(); const n = c.links.querySelector('.ow-suche input'); n.focus(); n.setSelectionRange(pos, pos); };
}
const kurz = (ref) => String(ref ?? '').replace(/^S1:/, '');
function kurzWerte(e) {
  const w = e.werte ?? {}, v = (k) => wertVon(w[k]);
  if (e.modell === 'led') return `U_F ${si(v('U_F'), 'V')} · bis ${si(v('I_max'), 'A')}`;
  if (e.modell === 'widerstand') return `${si(v('P_max'), 'W')} · ±${Math.round((v('toleranz') ?? 0) * 100)} %`;
  if (e.modell === 'npn') return `β ≥ ${v('beta')} · ${si(v('I_C_max'), 'A')}`;
  if (e.modell === 'spannungsquelle') return si(v('U'), 'V');
  if (e.modell === 'diode') return `U_F ${si(v('U_F'), 'V')}`;
  if (e.modell === 'potentiometer') return si(v('R'), 'Ω');
  return e.teilenummern?.[0] ?? '';
}
function blattWaehlen(blatt) {
  if (blatt === 'buch') return c.bereich('doku', { aufbau: st.id, teil: 'stand' });   // Doku je Aufbau statt Feldbuch
  if (blatt === 'raum' || blatt === 'plan') {
    st.ansicht = blatt === 'raum' ? 'schraeg' : 'oben';
    w3.ansicht(st.ansicht); buehneZeigen();
  }
  if (blatt === 'simulation') {
    if (!st.simEbenen.strom && !st.simEbenen.spannung) {
      st.simEbenen = { strom: true, spannung: true };
      w3?.simEbenenSetzen(st.simEbenen);
    }
    if (!st.auswahl && st.rechts === 'werte') st.rechts = 'simulation';
    st.blatt = 'simulation';
    allesZeigen();
    if (!st.sim && st.simStatus !== 'rechnet' && st.aufbau) simStarten();
    return;
  }
  if (st.simSpielt) { st.simSpielt = false; w3?.simWiedergabeSetzen(false); }
  if (!st.auswahl && st.rechts === 'simulation') st.rechts = 'werte';
  st.blatt = blatt;
  linksZeigen(); rechtsZeigen(); buehneZeigen(); schublade(c.mitte, st, messenTabelle, blattWaehlen); simLeisteRender();
}
function linksKlicks() {
  c.links.onclick = async (e) => {
    const blatt = e.target.closest('[data-blatt]')?.dataset.blatt;
    if (blatt) return blattWaehlen(blatt);
    const z = e.target.closest('.ow-z');
    if (z) { waehle({ art: z.dataset.art, id: z.dataset.id }); return; }
    const t = e.target.closest('[data-typ]');
    if (t) { if (!st.aufbau) return; if (!nurEigene()) return; const ent = eintrag(t.dataset.typ); if (ent?.frei) { await freiesTeil(ent); return; } st.setzen = { typ: t.dataset.typ }; st.drehung = 0; werkzeug('stecken'); linksZeigen(); return; }
    const tr = e.target.closest('[data-traeger]');
    if (tr && nurEigene()) await aendern('/traeger', { typ: tr.dataset.traeger }, 'Träger eingesetzt.');
  };
  c.links.oncontextmenu = (e) => {
    const z = e.target.closest('.ow-z'); if (!z || beispiel()) return; e.preventDefault();
    const art = z.dataset.art, id = z.dataset.id;
    const weg = { teil: `/bauteil/${id}/entfernen`, leitung: `/leitung/${id}/entfernen`, messung: `/messung/${id}/entfernen` }[art];
    menueAuf(e.clientX, e.clientY, [{ text: 'Wählen', icon: 'mouse-pointer-2', tun: () => waehle({ art, id }) }, ...(weg ? [{ text: 'Entfernen', icon: 'trash-2', rot: true, tun: () => aendern(weg, {}, `${id} entfernt.`) }] : [])]);
  };
}
// Teile neben dem Brett (Batterie, Netzteil): Plus und Minus auf die Schienen des ersten Steckbretts, sonst frei
async function freiesTeil(ent) {
  const s = st.aufbau.traeger?.find((t) => t.art?.startsWith('steckbrett') && t.art !== 'steckbrett-170');
  const besetzt = new Set((st.aufbau.bauteile ?? []).flatMap((b) => Object.values(b.pins ?? {})));
  const frei = (p) => { for (let n = 1; n <= 25; n++) if (!besetzt.has(`${s.id}:${p}${n}`)) return `${s.id}:${p}${n}`; return null; };
  const pins = s ? { '+': frei('+a'), '-': frei('-j') } : {};
  await aendern('/bauteil', { typ: ent.typ, pins }, `${ent.name} eingesetzt${s ? ': Plus an die Schiene oben, Minus an die Schiene unten' : ''}.`);
}

// ── Rechts: Inspektor ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const kachel = (n, v, q = '', rot = false) => `<div class="ow-kachel${rot ? ' rot' : ''}"><div class="n">${esc(n)}</div><div class="v">${esc(v)}</div>${q ? `<div class="q">${esc(q)}</div>` : ''}</div>`;
function reiter(liste) { return `<div class="ph">${liste.map(([id, n]) => `<button class="tab${st.rechts === id ? ' on' : ''}" data-r="${id}">${n}</button>`).join('')}</div>`; }
function rechtsZeigen() {
  const R = c.rechts, a = st.aufbau; if (!a) { R.innerHTML = ''; return; }
  const s = st.auswahl;
  if (s?.art === 'teil' && teil(s.id)) return teilInspektor(teil(s.id));
  if (s?.art === 'leitung') return leitungInspektor(a.leitungen.find((l) => l.id === s.id));
  if (s?.art === 'messung') { const m = a.messungen?.find((x) => x.id === s.id); if (m) return messungInspektor(m); }
  if (s?.art === 'traeger' && traeger(s.id)) return traegerInspektor(traeger(s.id));
  if (s?.art === 'netz') return netzInspektor(s.id);
  // ohne Auswahl: Überblick oder Simulation des Aufbaus
  const tabs = [['werte', 'Überblick'], ['simulation', 'Simulation'], ['rechnung', 'Rechenweg']];
  if (st.rechts === 'simulation') {
    simInspektor(R, st, {
      reiterHtml: reiter(tabs),
      eintragFn: eintrag,
      onAnalyse: (art) => {
        st.simAnalyse = standardAnalyse(art, st.aufbau);
        st.simReiter = art === 'ac' ? 'bode' : 'zeitverlauf';
        simStarten();
      },
      onOption: (key, val) => {
        st.simAnalyse ??= standardAnalyse('tran', st.aufbau);
        if (val === null || val === '') delete st.simAnalyse[key];
        else st.simAnalyse[key] = val;
        // Ausgabeschritt folgt der Dauer, bis der Nutzer ihn selbst setzt (NE555 mit 2 s Periode: 10 s statt 200 000 Punkten)
        if (key === 't_schritt') st.simSchrittGewaehlt = val !== null && val !== '';
        if (key === 't_stop' && !st.simSchrittGewaehlt && Number(val) > 0) st.simAnalyse.t_schritt = ausgabeSchritt(Number(val));
        if (st.simAuto !== false) simEntprelltStarten();
        else rechtsZeigen();
      },
      onNeuSimulieren: () => simStarten(),
      onAutoToggle: (an) => { st.simAuto = an; },
      onEreignisse: async (teilId, neu) => {
        const b = teil(teilId); if (!b) return;
        b.ereignisse = neu;
        if (!beispiel() && st.id) {
          try {
            const d = await post(`/api/app/ohm/aufbau/${encodeURIComponent(st.id)}/bauteil/${encodeURIComponent(teilId)}`, { ereignisse: neu, basis: st.aufbau?.basis });
            if (d?.aufbau) { st.aufbau = d.aufbau; if (teil(teilId) && !teil(teilId).ereignisse) teil(teilId).ereignisse = neu; st.simQuelleBasis = st.aufbau.basis ?? st.simQuelleBasis; }
          } catch { /* lokaler Stand für Simulation erhalten */ }
        }
        rechtsZeigen();
        if (st.simAuto !== false) simEntprelltStarten();
      },
    });
    return;
  }
  const e = st.ergebnis, P = e?.pruefungen ?? [], fehler = P.filter((p) => p.stufe === 'fehler').length, quelle = (a.bauteile ?? []).find((b) => b.modell === 'spannungsquelle');
  R.innerHTML = `${reiter(tabs)}<div class="ow-kopf"><div class="ow-bild">${sym('circuit-board')}</div><div><b>${esc(a.titel)}</b><span>${esc(a.beschreibung || 'Aufbau')}</span></div></div><div class="ins">`
    + (st.fehler ? '<p class="fb-warnung">' + esc(st.fehler) + '</p>' : '')
    + (a.feldbuch?.import?.warnungen?.length ? '<details class="fb-warnung"><summary>Hinweise zur Übernahme</summary>' + a.feldbuch.import.warnungen.map(h => '<p>' + esc(h) + '</p>').join('') + '</details>' : '')
    + (st.rechts === 'rechnung' ? rechenwegKarten(null) : `<div class="ow-kacheln">${kachel('Bauteile', String(a.bauteile?.length ?? 0))}${kachel('Leitungen', String(a.leitungen?.length ?? 0))}${kachel('Netze', String(e?.netze?.length ?? '–'))}${kachel('Fehler', String(e ? fehler : '–'), '', fehler > 0)}
      ${quelle ? kachel(`Strom aus ${quelle.id}`, groesse(quelle.id, 'I')?.text ?? '–', 'gerechnet') + kachel(`Leistung ${quelle.id}`, groesse(quelle.id, 'P')?.text ?? '–', 'abgegeben') : ''}</div>
      <div class="ow-abschnitt">Prüfungen<span>${P.length}</span></div>${P.length ? P.slice(0, 12).map(pruefung).join('') : !e ? 'Kein Rechenergebnis.' : '<div class="w-text" style="color:var(--ink2)">Keine Auffälligkeiten.</div>'}
      ${grundlageHtml(e)}
      <div class="w-text" style="color:var(--ink3)">Ein Bauteil, eine Leitung oder ein Loch auf der Bühne antippen: Werte, Messung und Rechenweg stehen dann hier.</div>`) + '</div>';
}
// Grundlage: Werte, die nicht aus Datenblatt, Aufdruck oder Messung stammen; Leitungen mit Vorgabe-Querschnitt als eine Zeile, Maße und Farben ohne Einfluss weg
function grundlageHtml(e) {
  const G = (e?.grundlage ?? []).filter((g) => !['farbe', 'aufdruck', 'durchmesser_mm', 'hoehe_mm'].includes(g.wert)), L = G.filter((g) => /^L\d+$/.test(g.bauteil ?? '') || /^L\d+:/.test(g.text)), rest = G.filter((g) => !L.includes(g));
  const zeilen = [...rest.map((g) => esc(g.text)), ...(L.length ? [`${L.length} Leitung${L.length > 1 ? 'en' : ''}: ${esc(L[0].text.replace(/^L\d+:\s*/, ''))}`] : [])];
  return zeilen.length ? `<div class="ow-abschnitt">Grundlage<span>${zeilen.length}</span></div><div class="kasten">${zeilen.slice(0, 8).join('<br>')}</div>` : '';
}
function pruefung(p) { return `<div class="ow-pruefung ${p.stufe}">${sym(p.stufe === 'fehler' ? 'circle-x' : p.stufe === 'warnung' ? 'triangle-alert' : 'info')}<span>${esc(p.text)}</span></div>`; }
function teilInspektor(b) {
  const e = eintrag(b.typ), R = c.rechts, erg = ergebnisVon(b.id), werte = { ...(e?.werte ?? {}), ...(b.werte ?? {}) };
  const tabs = [['werte', 'Werte'], ['messen', 'Messen'], ['rechnung', 'Rechnung'], ['datenblatt', 'Datenblatt']];
  const zust = { leitet: 'leitet', sperrt: 'sperrt', offen: 'offen', aktiv: 'aktiv', gesaettigt: 'gesättigt', aus: 'aus', an: 'an', durchbruch: 'Durchbruch', nicht_gerechnet: 'nicht gerechnet' }[erg?.zustand] ?? '';
  let h = `${reiter(tabs)}<div class="ow-kopf"><div class="ow-bild" style="${farbeVon(b) ? `background:color-mix(in srgb, ${farbeVon(b)} 22%, var(--f2))` : ''}">${sym(SYMBOL[b.modell] ?? 'circle')}</div><div><b>${esc(b.id)} · ${esc(b.name ?? e?.name ?? b.typ)}</b><span>${esc([zust, Object.entries(b.pins ?? {}).map(([k, v]) => `${k} ${kurz(v)}`).join(' · ')].filter(Boolean).join(' · '))}</span></div></div><div class="ins">`;
  if (st.rechts === 'werte') {
    if (b.modell === 'unbekannt') h += '<div class="fb-warnung">Platzhalter · keine Berechnung für dieses Teil.</div>';
    const G = (erg?.groessen ?? []).filter((g) => g.wert !== null).slice(0, 4), A = erg?.auslastung ?? [];
    if (G.length) h += `<div class="ow-kacheln">${G.map((g) => kachel(g.name.replace('_', ' '), g.text, 'gerechnet')).join('')}</div>`;
    for (const x of A) h += `<div><div class="ow-wert" style="pointer-events:none"><span class="l">Auslastung ${esc(x.groesse.replace('_', ' '))}</span><span class="w">${esc(x.text)}</span></div><div class="ow-balken"><i class="${x.anteil > 1 ? 'rot' : ''}" style="width:${Math.min(100, Math.round(x.anteil * 100))}%"></i></div></div>`;
    if (['taster', 'schalter'].includes(b.modell)) { const an = (b.zustand ?? e?.zustand) === (b.modell === 'taster' ? 'gedrueckt' : 'an'); h += `<div class="ow-schalter"><span>${b.modell === 'taster' ? 'Gedrückt' : 'Eingeschaltet'}</span><span class="sw${an ? ' on' : ''}" id="ow-zustand" role="switch" aria-checked="${an}"></span></div>`; }
    if (b.modell === 'umschalter') h += `<div class="ow-schalter"><span>Stellung</span><div class="seg" id="ow-stellung"><b data-v="a" class="${(b.zustand ?? 'a') === 'a' ? 'on' : ''}">A</b><b data-v="b" class="${b.zustand === 'b' ? 'on' : ''}">B</b></div></div>`;
    if (b.modell === 'potentiometer') h += `<div><div class="ow-wert" style="pointer-events:none"><span class="l">Stellung</span><span class="w" id="ow-stellwert">${Math.round((wertVon(werte.stellung) ?? 0.5) * 100)} %</span></div><input type="range" class="ow-regler" id="ow-regler" min="0" max="100" value="${Math.round((wertVon(werte.stellung) ?? 0.5) * 100)}"></div>`;
    h += `<div class="ow-abschnitt">Werte<span>antippen zum Ändern</span></div>`;
    for (const [k, v] of Object.entries(werte)) { if (['farbe', 'durchmesser_mm', 'hoehe_mm', 'stellung'].includes(k)) continue; const q = quelleVon(v);
      h += `<button class="ow-wert" data-wert="${esc(k)}" title="${esc(typeof v === 'object' && v ? [v.fundstelle, v.hinweis].filter(Boolean).join(' · ') : '')}"><span class="l">${esc(WERTNAME[k] ?? k)}</span><span class="w">${esc(wertText(k, v))}<span class="ow-q${q === 'offen' || wertVon(v) == null ? ' offen' : ''}">${esc(QUELLE[q] ?? q)}</span></span></button>`; }
    const P = (st.ergebnis?.pruefungen ?? []).filter((p) => p.bauteil === b.id); if (P.length) h += `<div class="ow-abschnitt">Prüfungen</div>${P.map(pruefung).join('')}`;
    const inv = Object.hasOwn(zuordnung ?? {}, b.typ) ? zuordnung[b.typ] : []; if (inv.length) h += `<div class="ow-wert" style="pointer-events:none"><span class="l">Passend im Inventar</span><span class="w">${esc(inv.map((x) => `${x.name} · ${x.menge_text}`).join('; '))}</span></div>`;
    h += beineHtml(b, e) + (beineVon(e, belege.get(b.typ)) ? mechanikHtml() : '') + koerperHtml(b, e);
    h += `<div class="ow-knoepfe"><button class="kn" id="ow-umsetzen">${sym('move-3d')}Umsetzen</button><button class="kn" id="ow-weg">${sym('trash-2')}Entfernen</button></div>`;
  } else if (st.rechts === 'messen') h += messenTabelle((m) => m.an?.bauteil === b.id) + `<button class="kn" id="ow-messung">${sym('plus')}Messwert eintragen</button>`;
  else if (st.rechts === 'rechnung') h += rechenwegKarten(b.id);
  else h += datenblattTeil(b, e);
  R.innerHTML = h + '</div>';
  R.querySelectorAll('[data-wert]').forEach((x) => { x.onclick = () => wertBlatt(b, x.dataset.wert, werte[x.dataset.wert]); });
  R.querySelector('#ow-zustand')?.addEventListener('click', () => { if (!nurEigene()) return; const an = (b.zustand ?? e?.zustand) === (b.modell === 'taster' ? 'gedrueckt' : 'an'); aendern(`/bauteil/${b.id}`, { zustand: b.modell === 'taster' ? (an ? 'los' : 'gedrueckt') : (an ? 'aus' : 'an') }); });
  R.querySelector('#ow-stellung')?.addEventListener('click', (ev) => { const v = ev.target.closest('[data-v]')?.dataset.v; if (v && nurEigene()) aendern(`/bauteil/${b.id}`, { zustand: v }); });
  const regler = R.querySelector('#ow-regler'); if (regler) { regler.oninput = () => { R.querySelector('#ow-stellwert').textContent = `${regler.value} %`; }; regler.onchange = () => { if (nurEigene()) aendern(`/bauteil/${b.id}`, { werte: { stellung: { wert: regler.value / 100, quelle: 'einstellung' } } }); }; }
  if (!e) R.querySelector('#ow-umsetzen')?.remove();
  R.querySelector('#ow-umsetzen')?.addEventListener('click', () => { if (!nurEigene()) return; st.setzen = { typ: b.typ, teil: b.id }; st.drehung = b.drehung ?? 0; werkzeug('stecken'); });
  R.querySelector('#ow-weg')?.addEventListener('click', () => { if (nurEigene()) blattAuf({ titel: `${b.id} entfernen?`, text: 'Der Stand davor bleibt in den Fassungen.', knopf: 'Entfernen', tun: () => aendern(`/bauteil/${b.id}/entfernen`, {}, `${b.id} entfernt.`) }); });
  R.querySelector('#ow-messung')?.addEventListener('click', () => messungBlatt({ an: { bauteil: b.id } }));
  beineKlicks(R, b, e); mechanikKlicks(R, b, 'bauteil');
  R.querySelector('#ow-beleg')?.addEventListener('click', () => belegBlatt(e));
  R.querySelectorAll('[data-sha]').forEach((x) => { x.onclick = () => post(`/api/app/ohm/datenblatt/${x.dataset.sha}/oeffnen`).catch((er) => c.toast(er.message)); });
}
// ── Beine biegen ──────────────────────────────────────────────────────────────────────────────────────────────────
// Löcher bleiben, der Körper wandert auf gebogenen Beinen. Pfeile verschieben um 0,5 mm im Rahmen des Trägers (x längs, z quer), „Biegen …“ setzt
// Versatz und Höhe genau, „Gerade“ nimmt die Biegung zurück. Jede Änderung ist ein Schritt im Verlauf (Cmd-Z). Wie weit es geht, rechnet beine.js
// aus den belegten Beinlängen; reicht die Länge nicht, bleibt alles, wie es ist, und die Meldung nennt die Rechnung.
const SCHUB = 0.5;
const mmText = (x) => `${String(Math.round(x * 100) / 100).replace('.', ',')} mm`;
const pinsImLoch = (b) => Object.entries(b.pins ?? {}).filter(([, r]) => typeof r === 'string' && r.includes(':')).map(([k]) => k);
function beineHtml(b, e) {
  if (!e || !STEHEND.has(e.form?.art)) return '';
  const beine = beineVon(e, belege.get(b.typ)), bg = b.biegung ?? null;
  if (!beine) return `<div class="ow-abschnitt">Beine</div><div class="w-text">Beinlänge nicht belegt: Biegen geht erst mit Länge und Abstand zur ersten Biegung aus dem Datenblatt (Katalog oder Modellbeleg).</div>`;
  const p = biegungPruefen(e, bg, pinsImLoch(b), belege.get(b.typ));
  const kontakt = st.kollisionen?.paare?.find((x) => x.art === 'bein' && x.grund && [x.a, x.b].some((ref) => ref === b.id || ref.startsWith(b.id + '.')));
  const zeile = (l) => `<div class="ow-wert" style="pointer-events:none" title="${esc(l.rechnung)}"><span class="l">Bein ${esc(l.pin)}</span><span class="w">${esc(`${mmText(l.noetig_mm)} von ${mmText(l.da_mm)}`)}<span class="ow-q${l.rest_mm < 0 ? ' offen' : ''}">Rest ${esc(mmText(l.rest_mm))}</span></span></div>`;
  // Die beiden Radien beanspruchen je nach Versatz unterschiedlich viel Draht.
  const reich = !bg && Object.entries(beinLaengen(beine, pinsImLoch(b))).map(([pin, l]) =>
    ({ pin, rechnung: l.rechnung, mm: reichweite(l.mm, biegeHoehe(beine), mittenRadius(beine)) }))
    .sort((a, b) => a.mm - b.mm)[0];
  return `<div class="ow-abschnitt">Beine<span>${bg ? 'gebogen' : 'gerade'}</span></div>
    ${bg ? `<div class="w-text ow-klein">Versatz ${esc(bg.versatz_mm.map(mmText).join(' / '))} · Höhe ${esc(mmText(bg.hoehe_mm))}</div>` : ''}
    ${kontakt ? pruefung({ stufe: 'warnung', text: kontakt.grund }) : ''}
    ${p.beine.map(zeile).join('')}${reich?.mm != null ? `<div class="ow-wert" style="pointer-events:none" title="${esc(reich.rechnung)}"><span class="l">Reichweite</span><span class="w">${esc(`bis ${mmText(reich.mm)} Versatz bei ${mmText(biegeHoehe(beine))} Höhe`)}<span class="ow-q">Bein ${esc(reich.pin)}</span></span></div>` : ''}
    <div class="ow-knoepfe ow-beine" id="ow-beine"><button class="kn" data-schub="-1,0" title="${SCHUB} mm in x −">${sym('arrow-left')}</button><button class="kn" data-schub="1,0" title="${SCHUB} mm in x +">${sym('arrow-right')}</button><button class="kn" data-schub="0,-1" title="${SCHUB} mm in z −">${sym('arrow-up')}</button><button class="kn" data-schub="0,1" title="${SCHUB} mm in z +">${sym('arrow-down')}</button>
    <button class="kn" id="ow-biegen">Biegen …</button>${bg ? '<button class="kn" id="ow-gerade">Gerade</button>' : ''}</div>
    <details class="w-text ow-klein"><summary>Maße und Grenzen</summary>${esc(beine.fundstelle)}. Die Löcher bleiben gleich. Innenradius ${esc(mmText(innenRadius(beine, bg).wert))} · ${esc(innenRadius(beine, bg).herkunft)}.</details>`;
}
function beineKlicks(R, b, e) {
  const beine = e && beineVon(e, belege.get(b.typ)); if (!beine) return;
  const setzen = (biegung, satz) => { if (nurEigene()) aendern(`/bauteil/${b.id}/biegen`, biegung === null ? { gerade: true } : biegung, satz); };
  R.querySelector('#ow-beine')?.addEventListener('click', (ev) => {
    const s = ev.target.closest('[data-schub]')?.dataset.schub; if (!s) return;
    const [dx, dz] = s.split(',').map(Number), v = b.biegung?.versatz_mm ?? [0, 0];
    setzen({ ...b.biegung, versatz_mm: [Math.round((v[0] + dx * SCHUB) * 100) / 100, Math.round((v[1] + dz * SCHUB) * 100) / 100], hoehe_mm: b.biegung?.hoehe_mm ?? biegeHoehe(beine) });
  });
  R.querySelector('#ow-gerade')?.addEventListener('click', () => setzen(null, `${b.id}: Beine gerade.`));
  R.querySelector('#ow-biegen')?.addEventListener('click', () => {
    if (!nurEigene()) return;
    const v = b.biegung?.versatz_mm ?? [0, 0], z = (x) => String(x).replace('.', ',');
    blattAuf({ titel: `${b.id}: Beine biegen`, text: `Die Löcher bleiben. Versatz der Körpermitte im Rahmen des Trägers (x längs, z quer) und Höhe der Unterkante über dem Träger in mm. Mit Versatz mindestens ${z(biegeHoehe(beine))} mm hoch. Der Draht braucht Platz über dem Brett.`,
      felder: [{ id: 'x', name: 'Versatz x in mm', wert: z(v[0]) }, { id: 'z', name: 'Versatz z in mm', wert: z(v[1]) }, { id: 'h', name: 'Höhe in mm', wert: z(b.biegung?.hoehe_mm ?? biegeHoehe(beine)) }, { id: 'ri', name: 'Innenradius in mm (optional)', wert: z(b.biegung?.radius_innen_mm ?? '') }], knopf: 'Biegen',
      tun: async (x) => {
        const n = (t) => Number(String(t).trim().replace(',', '.'));
        const vx = n(x.x), vz = n(x.z), hh = n(x.h); if (![vx, vz, hh].every(Number.isFinite)) throw new Error('Drei Zahlen in mm.');
        const ri = x.ri?.trim() ? n(x.ri) : null;
        if (ri !== null && (!Number.isFinite(ri) || ri < 0)) throw new Error('Innenradius mindestens 0 mm.');
        const biegung = { versatz_mm: [vx, vz], hoehe_mm: hh, ...(ri === null ? {} : { radius_innen_mm: ri }) };
        const p = biegungPruefen(e, biegung, pinsImLoch(b), belege.get(b.typ)); if (!p.ok) throw new Error(p.fehler.join(' '));
        const d = await aendern(`/bauteil/${b.id}/biegen`, biegung, `${b.id}: Beine gebogen.`); if (!d) throw new Error('Nicht übernommen.');
      } });
  });
}
// ── 3D-Körper: geprüftes Modell oder Ersatz, Herkunft der Maße ─────────────────────────────────────────────────────
function koerperHtml(b, e) {
  if (!e) return '';
  const objekt = w3?.teile.get(b.id);
  const s = modellStatus({ geladen: objekt?.teil === b ? objekt.modell : null, typ: b.typ, eintrag: e, modelle: modelleDaten, beleg: belege.get(b.typ) ?? null, wert: (n) => wertVon(b.werte?.[n] ?? e.werte?.[n]), gebogen: !!b.biegung });
  return `<div class="ow-abschnitt">3D-Körper<span class="ow-q${s.art === 'ersatz' ? ' offen' : ''}">${s.art === 'ersatz' ? 'Ersatz' : 'geprüft'}</span></div>
    <div class="w-text">${esc(s.text)}${s.grund ? ` · ${esc(s.grund)}` : ''}</div><div class="w-text ow-klein">${esc(s.masse_text)}</div>
    ${s.beleg_offen?.length ? `<div class="w-text ow-klein">Beleg unvollständig: ${esc(s.beleg_offen.join(' '))}</div>` : ''}
    ${s.art === 'ersatz' ? `<div class="ow-knoepfe"><button class="kn" id="ow-beleg">${sym('ruler-dimension-line')}Maße belegen …</button></div>` : ''}`;
}
async function belegeNachladen(meine) {
  try { const d = await api('/api/app/ohm/modellbelege'); if (meine !== c) return; belege = new Map(d.typen.filter((t) => t.beleg).map((t) => [t.typ, t.beleg])); if (w3) w3.belege = belege; if (st?.auswahl?.art === 'teil') rechtsZeigen(); } catch { /* ohne Belege bleibt der Katalog */ }
}
// Modellbeleg erfassen: Herkunft (Datenblatt mit Seite oder Messung mit Gerät und Datum), Körpermaße, Rastermaß und Beine. Der Server prüft und
// antwortet mit dem Stand; unvollständige Belege zählen nirgends.
function belegBlatt(e) {
  if (!e) return;
  const alt = belege.get(e.typ), h = alt?.herkunft ?? {}, k = alt?.koerper ?? {}, kb = alt?.kontakte?.beine ?? {};
  const z = (x) => (x === undefined || x === null ? '' : String(x).replace('.', ','));
  blattAuf({ titel: `${e.name}: Maße belegen`, text: 'Jede Zahl braucht eine Herkunft: Datenblatt mit Hersteller, Teilenummer und Seite, oder eine eigene Messung mit Gerät und Datum. Leere Felder bleiben offen; nichts wird geraten.',
    felder: [{ id: 'art', name: 'Herkunft', wert: h.art ?? 'gemessen', vorschlaege: ['gemessen', 'datenblatt'] },
      { id: 'geraet', name: 'Messgerät (gemessen)', wert: h.geraet ?? '' }, { id: 'datum', name: 'Datum JJJJ-MM-TT (gemessen)', wert: h.datum ?? new Date().toISOString().slice(0, 10) },
      { id: 'hersteller', name: 'Hersteller (Datenblatt)', wert: h.hersteller ?? '' }, { id: 'teilenummer', name: 'Teilenummer (Datenblatt)', wert: h.teilenummer ?? '' }, { id: 'fundstelle', name: 'Fundstelle mit Seite (Datenblatt)', wert: h.fundstelle ?? '' },
      { id: 'form', name: 'Körperform', wert: k.form ?? (e.koerper?.form ?? 'zylinder'), vorschlaege: ['zylinder', 'quader', 'axial'] },
      { id: 'durchmesser', name: 'Durchmesser in mm', wert: z(k.durchmesser) }, { id: 'laenge', name: 'Länge in mm', wert: z(k.laenge) }, { id: 'breite', name: 'Breite in mm', wert: z(k.breite) }, { id: 'hoehe', name: 'Höhe in mm', wert: z(k.hoehe) },
      { id: 'raster', name: 'Rastermaß der Beine in mm', wert: z(alt?.kontakte?.raster_mm) }, { id: 'bein', name: 'Beinlänge mindestens in mm', wert: z(kb.laenge_min) }, { id: 'knick', name: 'Abstand Körper bis erste Biegung in mm', wert: z(kb.biegung_abstand_min) }],
    knopf: 'Prüfen und speichern',
    tun: async (x) => {
      const leer = (v) => String(v ?? '').trim() === '';
      const herkunft = x.art === 'datenblatt' ? { art: 'datenblatt', hersteller: x.hersteller, teilenummer: x.teilenummer, fundstelle: x.fundstelle } : { art: x.art, geraet: x.geraet, datum: x.datum };
      const koerper = ['durchmesser', 'laenge', 'breite', 'hoehe'].some((n) => !leer(x[n])) ? { form: x.form, durchmesser: x.durchmesser, laenge: x.laenge, breite: x.breite, hoehe: x.hoehe } : undefined;
      const kontakte = !leer(x.raster) || !leer(x.bein) ? { ...(leer(x.raster) ? {} : { raster_mm: x.raster }), ...(leer(x.bein) && leer(x.knick) ? {} : { beine: { laenge_min: x.bein, biegung_abstand_min: x.knick } }) } : undefined;
      const r = await post(`/api/app/ohm/modellbelege/${encodeURIComponent(e.typ)}`, { herkunft, koerper, kontakte });
      belege.set(e.typ, r.beleg); if (w3) w3.belege = belege;
      if (r.beleg.status !== 'geprueft') throw new Error(`Gespeichert, aber unvollständig: ${r.beleg.befunde.filter((b) => b.stufe === 'fehler').map((b) => b.text).join(' ')}`);
      const hinweis = r.beleg.befunde.filter((b) => b.stufe === 'hinweis').map((b) => b.text).join(' ');
      c.toast(`Beleg geprüft (Vollständigkeit und Stimmigkeit, nicht am echten Teil).${hinweis ? ` ${hinweis}` : ''}`, 6000);
      w3?.setze(st.aufbau, new Map(katalog.bauteile.map((q) => [q.typ, q])), st.wege); kollisionenNeu(); rechtsZeigen();
    } });
}
async function kollisionenNeu() {
  if (!st?.id) return;
  const alt = st.aufbau;
  try {
    const r = await api('/api/app/ohm/aufbau/' + encodeURIComponent(st.id) + '/kollisionen');
    if (st?.aufbau !== alt) return;
    st.kollisionen = kollisionsStand(r);
    buehneZeigen(); kollisionMarken();
    if (st.auswahl?.art === 'teil' && !eingabeAktiv()) rechtsZeigen();
  } catch { /* beim nächsten Laden */ }
}
function datenblattTeil(b, e) {
  const inv = Object.hasOwn(zuordnung ?? {}, b.typ) ? zuordnung[b.typ] : [], blaetter = inv.flatMap((x) => x.datenblaetter ?? []);
  const funde = [...new Set(Object.values(e?.werte ?? {}).map((v) => v?.fundstelle).filter(Boolean))];
  return `${blaetter.length ? `<div class="ow-abschnitt">Aus der Bibliothek</div>${blaetter.map((d) => `<button class="ow-wert" data-sha="${esc(d.sha)}"><span>${esc(d.titel)}</span><span class="w">${sym('external-link')}</span></button>`).join('')}`
    : `<div class="kasten">${zuordnung ? 'Für dieses Bauteil ist im Inventar kein Datenblatt verknüpft.' : 'Datenblätter kommen aus dem Inventar und der Bibliothek, sobald sie in den Einstellungen angebunden sind (inventar.art, bibliothek.ordner).'}</div>`}
    ${funde.length ? `<div class="ow-abschnitt">Fundstellen der Werte</div>${funde.map((f) => `<div class="w-text">${esc(f)}</div>`).join('')}` : ''}`;
}
function messenTabelle(filter) {
  const M = (st.aufbau.messungen ?? []).filter(filter), V = new Map((st.ergebnis?.messungen ?? []).map((m) => [m.id, m]));
  if (!M.length) return '<div class="w-text" style="color:var(--ink2)">Noch keine eigene Messung. Mit dem Werkzeug „Messen“ zwei Punkte antippen oder hier einen Wert eintragen.</div>';
  return `<table class="ow-tabelle"><tr><th>Größe</th><th class="r">berechnet</th><th class="r">gemessen</th><th class="r">Abw.</th></tr>${M.map((m) => { const v = V.get(m.id), e = { U: 'V', I: 'A', R: 'Ω' }[m.groesse];
    const bew = v?.bewertung === 'innerhalb' ? `<span class="ow-ok">innerhalb ±${String(Math.round(v.grenze_prozent * 100) / 100).replace('.', ',')} %</span>` : v?.bewertung === 'ausserhalb' ? `<span class="ow-schlecht">außerhalb ±${String(Math.round(v.grenze_prozent * 100) / 100).replace('.', ',')} %</span>` : v?.bewertung === 'nicht_berechenbar' ? esc(v.grund) : 'ohne Grenze';
    return `<tr><td>${m.id} · ${m.groesse}</td><td class="r">${si(v?.berechnet, e)}</td><td class="r">${si(m.wert, e)}</td><td class="r">${v?.abweichung_prozent == null ? '–' : `${String(Math.round(v.abweichung_prozent * 100) / 100).replace('.', ',').replace('-', '−')} %`}</td></tr><tr><td colspan="4" style="border-top:0;padding-top:0;color:var(--ink2)">${bew}${m.geraet ? ` · ${esc(m.geraet)}` : ''}${m.datum ? ` · ${esc(m.datum.split('-').reverse().join('.'))}` : ''}</td></tr>`; }).join('')}</table>`;
}
function rechenwegKarten(id) {
  const W = st.ergebnis?.rechenweg ?? []; if (!W.length) return '<div class="w-text" style="color:var(--ink2)">Noch kein Ergebnis.</div>';
  const netze = id ? new Set(Object.values(ergebnisVon(id)?.pins ?? {})) : null; let h = '';
  for (const a of W) {
    const S = id ? a.schritte.filter((s) => s.bauteil === id || (s.netz && netze.has(s.netz) && /Knoten|Zufluss/.test(s.text ?? '')) || (a.titel === 'Maschenregel' && (s.text ?? '').includes(id))) : a.schritte;
    if (!S.length) continue;
    h += `<div class="ow-abschnitt">${esc(a.titel)}</div>${S.slice(0, id ? 12 : 8).map((s) => s.formel || s.einsetzen || s.ergebnis ? `<div class="ow-karte"><span class="t">${esc(s.text ?? '')}</span>${s.formel ? `<span class="f">${esc(s.formel)}</span>` : ''}${s.einsetzen ? `<span class="e">${esc(s.einsetzen)}</span>` : ''}${s.ergebnis ? `<span class="r">${esc(s.ergebnis)}</span>` : ''}</div>` : `<div class="w-text">${esc(s.text)}</div>`).join('')}`;
  }
  return h || '<div class="w-text" style="color:var(--ink2)">Kein Schritt für dieses Bauteil.</div>';
}
// Details nur auf Wunsch holen. So hält die Werkbank die normalen Antworten auch bei großen Projekten kurz.
function mechanikHtml() {
  return `<details id="ow-mechanik" class="w-text"><summary>Halt und Biegung</summary><div data-befund></div><button class="kn" data-messung>Messwerte …</button></details>`;
}
function mechanikKlicks(R, o, art) {
  const block = R.querySelector('#ow-mechanik'); if (!block) return;
  const id = st.id, basis = st.aufbau.basis;
  block.ontoggle = async () => {
    const feld = block.querySelector('[data-befund]');
    if (!block.open || feld.childElementCount) return;
    feld.textContent = 'Prüfe …';
    try {
      const r = await api(`/api/app/ohm/aufbau/${encodeURIComponent(id)}/mechanik?teil=${encodeURIComponent(o.id)}`);
      if (!block.isConnected || id !== st.id) return;
      if (r.basis !== basis) { feld.textContent = 'Der Aufbau wurde geändert.'; return; }
      const zeilen = r.leitungen.map(l => `<p>${esc(l.text)}</p>`);
      for (const h of r.halt) zeilen.push(`<details><summary>${esc(h.stecker)} · ${esc(h.loch)} · ${esc(h.status)}</summary>${h.punkte.map(p => `<p>${esc(p.text)}</p>`).join('')}</details>`);
      feld.innerHTML = zeilen.join('') || '<p>Keine belegten Kontakte.</p>';
    } catch (e) { feld.textContent = e.message; }
  };
  block.querySelector('[data-messung]').onclick = () => {
    if (!nurEigene()) return;
    const werte = art === 'bauteil' ? o.werte : o.mechanik;
    const felder = Object.entries(MESSFELDER[art]).map(([id, name]) => ({ id, name, wert: String(werte?.[id]?.wert ?? '').replace('.', ',') }));
    blattAuf({ titel: `${o.id} · Messwerte`, text: 'Nur gemessene Werte eintragen. Unbekannte Felder leer lassen.', felder, knopf: 'Übernehmen',
      tun: async (x) => {
        if (st.id !== id || st.aufbau.basis !== basis) throw new Error('Der Aufbau wurde inzwischen geändert. Bitte nochmals öffnen.');
        const neu = {};
        for (const f of felder) {
          const roh = String(x[f.id] ?? '').trim();
          if (roh === f.wert) continue;
          const wert = Number(roh.replace(',', '.'));
          if (roh && (!Number.isFinite(wert) || wert <= 0)) throw new Error(`${f.name} muss größer als null sein.`);
          neu[f.id] = roh ? { wert, quelle: 'gemessen' } : null;
        }
        if (Object.keys(neu).length && !(await aendern('/mechanik', { teil: o.id, werte: neu }, 'Messwerte übernommen.'))) throw new Error('Nicht übernommen.');
      } });
  };
}

function leitungInspektor(l) {
  if (!l) { c.rechts.innerHTML = ''; return; }
  const e = st.ergebnis?.leitungen?.find((x) => x.id === l.id), a = netzVon(l.von), b = netzVon(l.nach);
  c.rechts.innerHTML = `<div class="ph"><button class="tab on">Leitung</button></div><div class="ow-kopf"><div class="ow-bild" style="background:color-mix(in srgb, ${FARBEN[l.farbe] ?? '#888'} 25%, var(--f2))">${sym('spline')}</div><div><b>${esc(l.id)} · Steckbrücke ${esc(l.farbe ?? '')}</b><span>${esc(kurz(l.von))} → ${esc(kurz(l.nach))}</span></div></div><div class="ins">
    <div class="ow-kacheln">${kachel('Länge', si(l.laenge_mm, 'mm'), 'aus dem Verlauf')}${kachel('Widerstand', si(e?.widerstand, 'Ω'), 'Kupfer, γ = 56')}${kachel('Strom', si(e?.strom, 'A'), 'gerechnet')}${kachel('Spannungsfall', si(e?.spannung, 'V'), 'gerechnet')}</div>
    <div class="ow-wert" style="pointer-events:none"><span class="l">Seite</span><span class="w">${l.seite === 'unten' ? 'Unterseite (Lötseite)' : 'Oberseite'}</span></div>
    <div class="ow-wert" style="pointer-events:none"><span class="l">Querschnitt</span><span class="w">${l.querschnitt_mm2 ? `${String(l.querschnitt_mm2).replace('.', ',')} mm²` : '0,205 mm² (AWG 24, Vorgabe)'}</span></div>
    <div class="ow-wert" style="pointer-events:none"><span class="l">Netz am Anfang</span><span class="w">${esc(a?.name ?? '–')} · ${esc(a?.text ?? '')}</span></div>
    <div class="ow-wert" style="pointer-events:none"><span class="l">Netz am Ende</span><span class="w">${esc(b?.name ?? '–')} · ${esc(b?.text ?? '')}</span></div>
    ${mechanikHtml()}
    <div class="ow-knoepfe"><button class="kn" data-ende="von">Anfang versetzen</button><button class="kn" data-ende="nach">Ende versetzen</button></div>
    <div class="ow-knoepfe"><button class="kn" id="ow-weg">${sym('trash-2')}Entfernen</button></div></div>`;
  mechanikKlicks(c.rechts, l, 'leitung');
  for (const knopf of c.rechts.querySelectorAll('[data-ende]')) knopf.onclick = () => {
    if (!nurEigene()) return;
    const ende = knopf.dataset.ende, seite = l.seite === 'unten' ? 'unten' : 'oben';
    const fest = ende === 'von' ? l.nach : l.von;
    if (!w3.punkt(fest, seite)) { c.toast('Der feste Anschluss ist auf der Bühne nicht verortet.'); return; }
    st.versetzen = { id: l.id, ende, seite, farbe: st.versetzen?.farbe ?? st.farbe };
    st.leitungStart = fest; st.leitungSeite = seite; st.farbe = l.farbe; werkzeug('leitung');
  };
  c.rechts.querySelector('#ow-weg').onclick = () => { if (nurEigene()) aendern(`/leitung/${l.id}/entfernen`, {}, `${l.id} entfernt.`); };
}
function messungInspektor(m) {
  c.rechts.innerHTML = `<div class="ph"><button class="tab on">Messung</button></div><div class="ow-kopf"><div class="ow-bild">${sym('gauge')}</div><div><b>${esc(m.id)} · ${esc(m.groesse)} ${m.an?.bauteil ? `an ${esc(m.an.bauteil)}` : ''}</b><span>${esc(m.geraet ?? 'ohne Gerät')}</span></div></div><div class="ins">${messenTabelle((x) => x.id === m.id)}<div class="ow-knoepfe"><button class="kn" id="ow-weg">${sym('trash-2')}Entfernen</button></div></div>`;
  c.rechts.querySelector('#ow-weg').onclick = () => { if (nurEigene()) aendern(`/messung/${m.id}/entfernen`, {}, `${m.id} entfernt.`); };
}
function traegerInspektor(t) {
  const steck = t.art?.startsWith('steckbrett');
  c.rechts.innerHTML = `<div class="ph"><button class="tab on">Träger</button></div><div class="ow-kopf"><div class="ow-bild">${sym(t.art === 'gehaeuse' ? 'box' : 'circuit-board')}</div><div><b>${esc(t.id)} · ${esc(t.name ?? t.art)}</b><span>${esc(t.art)}</span></div></div><div class="ins">
    ${steck ? mechanikHtml() : ''}
    ${steck && t.art !== 'steckbrett-170' ? `<div class="ow-schalter"><span>Schienen in der Mitte geteilt</span><span class="sw${t.schienen_geteilt ? ' on' : ''}" id="ow-geteilt" role="switch"></span></div><div class="kasten">Manche Steckbretter trennen die Schienen in der Mitte. Ist es bei deinem so, hier einschalten: Ohmwerk rechnet dann mit zwei Hälften.</div>` : ''}
    ${t.art === 'gehaeuse' ? `<div class="ow-schalter"><span>Deckel</span><div class="seg" id="ow-deckel">${['ab', 'offen', 'zu'].map((d) => `<b data-v="${d}" class="${(t.deckel ?? 'ab') === d ? 'on' : ''}">${d}</b>`).join('')}</div></div>` : ''}
    <div class="w-text" style="color:var(--ink2)">Löcher antippen zeigt den Streifen und die Spannung darauf.</div></div>`;
  if (steck) mechanikKlicks(c.rechts, t, 'traeger');
  c.rechts.querySelector('#ow-geteilt')?.addEventListener('click', () => { if (nurEigene()) aendern(`/traeger/${t.id}`, { schienen_geteilt: !t.schienen_geteilt }); });
  c.rechts.querySelector('#ow-deckel')?.addEventListener('click', (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v && nurEigene()) aendern(`/traeger/${t.id}`, { deckel: v }); });
}
function netzInspektor(ref) {
  const direkt = simMomentaneNetze().find((x) => x.id === ref);
  const lochRef = direkt?.punkte?.find((p) => p.includes(':')) ?? ref;
  const n = direkt ?? netzVon(lochRef), i = lochRef.indexOf(':'), t = i > 0 ? traeger(lochRef.slice(0, i)) : null;
  c.rechts.innerHTML = `<div class="ph"><button class="tab on">Netz</button></div><div class="ow-kopf"><div class="ow-bild">${sym('crosshair')}</div><div><b>${esc(kurz(lochRef))}</b><span>${esc(t ? streifenName(t, lochRef.slice(i + 1)) : (n?.name ?? lochRef))}</span></div></div><div class="ins">
    <div class="ow-kacheln">${kachel('Potential', n ? (n.bestimmt === false ? 'offen' : simSi(n.spannung, 'V')) : '–', n ? `gegen ${st.ergebnis?.bezug?.grund ?? st.sim?.bezug?.grund ?? 'Bezug'}` : 'nichts angeschlossen')}${kachel('Netz', n?.id ?? '–', n ? `${n.punkte?.length ?? 0} Punkte` : '')}</div>
    ${n?.punkte?.length ? `<div class="ow-abschnitt">Angeschlossen</div><div class="w-text">${esc(n.punkte.map(kurz).join(' · '))}</div>` : ''}
    ${i > 0 ? `<div class="ow-knoepfe"><button class="kn" id="ow-rot">Rote Spitze hierhin</button><button class="kn" id="ow-schwarz">Schwarze Spitze hierhin</button></div>` : ''}</div>`;
  c.rechts.querySelector('#ow-rot')?.addEventListener('click', () => { st.spitzen[0] = lochRef; werkzeug('messen'); });
  c.rechts.querySelector('#ow-schwarz')?.addEventListener('click', () => { st.spitzen[1] = lochRef; werkzeug('messen'); });
}
function wertBlatt(b, k, v) {
  if (!nurEigene()) return;
  const QUELLEN = ['datenblatt', 'aufdruck', 'gemessen', 'annahme', 'einstellung'];
  blattAuf({ titel: `${b.id}: ${WERTNAME[k] ?? k}`, text: `Zahl mit Vorsatz wie 330, 4,7k, 100n oder 21m. Leer lassen heißt: offen (wird nicht geraten). Jetzt: ${wertText(k, v)}${v?.fundstelle ? ` (${v.fundstelle})` : ''}.`,
    felder: [{ id: 'wert', name: `Wert${EINHEIT[k] ? ` in ${EINHEIT[k]}` : ''}`, wert: wertVon(v) == null ? '' : typeof wertVon(v) === 'number' ? String(wertVon(v)).replace('.', ',') : String(wertVon(v)) },
      { id: 'quelle', name: 'Quelle', wert: quelleVon(v) === 'katalog' || quelleVon(v) === 'unbekannt' ? 'gemessen' : quelleVon(v), vorschlaege: QUELLEN }], knopf: 'Übernehmen',
    tun: async (x) => {
      const roh = x.wert.trim(); if (x.quelle && !QUELLEN.includes(x.quelle)) throw new Error(`Quelle: ${QUELLEN.join(', ')}`);
      const d = await aendern(`/bauteil/${b.id}`, { werte: { [k]: roh === '' ? null : { wert: roh, quelle: x.quelle || 'einstellung' } } }); if (!d) throw new Error('Nicht übernommen.');
    } });
}
function messungBlatt({ an = null, zwischen = null, groesse: g = 'U' } = {}) {
  if (!nurEigene()) return;
  const ziel = an?.bauteil ? `an ${an.bauteil}` : an?.leitung ? `in ${an.leitung}` : `zwischen ${kurz(zwischen?.[0])} und ${kurz(zwischen?.[1])}`;
  blattAuf({ titel: `Messwert ${ziel}`, text: 'Was dein Messgerät zeigt, kommt neben die Rechnung. Mit der Genauigkeit aus der Anleitung des Geräts (etwa 0,5 % + 2 Digits) bewertet Ohmwerk die Abweichung.',
    felder: [{ id: 'groesse', name: 'Größe', wert: g, vorschlaege: ['U', 'I', 'R'] }, { id: 'wert', name: 'Gemessen', platzhalter: 'etwa 7,04 oder 21,1m' }, { id: 'geraet', name: 'Gerät', wert: 'Multimeter' },
      { id: 'genau', name: 'Genauigkeit', platzhalter: '0,5 % + 2 Digits bei 0,01 (leer: ohne)' }], knopf: 'Eintragen',
    tun: async (x) => {
      const gm = /^\s*([\d,.]+)\s*%\s*(?:\+\s*(\d+)\s*Digits?\s*bei\s*([\d,.]+))?\s*$/i.exec(x.genau ?? '');
      const genauigkeit = gm ? { prozent: +gm[1].replace(',', '.'), digits: gm[2] ? +gm[2] : 0, aufloesung: gm[3] ? +gm[3].replace(',', '.') : 0 } : null;
      if (x.genau?.trim() && !gm) throw new Error('Genauigkeit etwa „0,5 % + 2 Digits bei 0,01“.');
      const d = await aendern('/messung', { groesse: x.groesse.trim().toUpperCase(), wert: x.wert, geraet: x.geraet, ...(an ? { an } : { zwischen }), ...(genauigkeit ? { genauigkeit } : {}) }, 'Messwert eingetragen.');
      if (!d) throw new Error('Nicht eingetragen.');
    } });
}

// ── Bühne: Werkzeuge, Zeigen, Antippen ────────────────────────────────────────────────────────────────────────────────────────────
function werkzeug(id) {
  if (id !== 'leitung' && st.versetzen) { st.farbe = st.versetzen.farbe; st.versetzen = null; }
  st.werkzeug = id; if (id !== 'stecken') st.setzen = id === 'stecken' ? st.setzen : null; if (id !== 'leitung') { st.leitungStart = null; st.leitungSeite = 'oben'; if (zug && w3) w3.orbit.enabled = true; zug = null; zugEnde(); } if (id !== 'mass') st.massPunkte = [];
  if (id === 'stecken' && !st.setzen) { st.links = 'bibliothek'; linksZeigen(); }
  w3?.markiere([], 0x30d158, 'setzen'); w3?.markiere(st.leitungStart ? [st.leitungStart] : [], 0x0a84ff, 'leitung', st.leitungSeite); buehneZeigen();
}
function hinweisText() {
  if (st.versetzen) return esc(st.versetzen.id) + ' versetzen · Neues Loch oder Pin antippen · Esc bricht ab';
  if (st.werkzeug === 'stecken') return st.setzen ? `<b>${esc(eintrag(st.setzen.typ)?.name ?? '')}</b>: Loch für Pin 1 antippen · R dreht um 90° (jetzt ${st.drehung}°) · Esc bricht ab` : 'Links in der Bibliothek ein Bauteil wählen';
  if (st.werkzeug === 'leitung') {
    if (zug?.gezogen) return `Leitung${zug.seite === 'unten' ? ' (Unterseite)' : ''} von <b>${esc(kurz(zug.druck))}</b>: auf ein Loch oder einen Pin ziehen und loslassen · Esc bricht ab`;
    return st.leitungStart ? `Leitung${st.leitungSeite === 'unten' ? ' (Unterseite)' : ''} von <b>${esc(kurz(st.leitungStart))}</b>: zweites Loch oder einen Pin antippen · Esc oder daneben antippen bricht ab` : 'Von einem Loch oder Pin zum anderen ziehen, oder beide nacheinander antippen · Farbe oben wählen';
  }
  if (st.werkzeug === 'messen') return 'Erst die rote, dann die schwarze Spitze auf ein Loch setzen · ein Bauteil antippen zeigt seinen Strom';
  if (st.werkzeug === 'mass') return st.massPunkte.length === 1 ? 'Zweiten Punkt antippen' : 'Zwei Punkte auf Körpern antippen: Abstand im Raum in mm';
  return 'Ziehen dreht · Rechtsklick oder zwei Finger verschieben · Scrollen zoomt · Doppelklick fährt hin, auf der Matte zurück · Antippen wählt';
}
function simLegendenHtml() {
  const eb = st.simEbenen ?? {};
  if (!eb.strom && !eb.spannung) return '';
  const reduziert = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
  let teile = '';
  if (eb.spannung) {
    const sk = potentialSkala(simMomentaneNetze());
    teile += `<div class="ow-legende-karte ow-legende-spannung">
      <div class="ow-legende-titel">${sym('zap')}<span>Spannung (BuRd)</span></div>
      <div class="ow-burd-balken" style="background:${sk.gradientCss}" role="img" aria-label="Farbskala von ${esc(sk.minText)} bis ${esc(sk.maxText)}"></div>
      <div class="ow-burd-skala"><span>${esc(sk.minText)}</span><span>${esc(sk.midText)}</span><span>${esc(sk.maxText)}</span></div>
      ${sk.hatUnbestimmt ? `<div class="ow-burd-unbestimmt"><i style="background:#FFEE99;border-color:#2a2140"></i><span>offen / schwebend</span></div>` : ''}
    </div>`;
  }
  if (eb.strom) {
    const ticks = [0.0001, 0.001, 0.01, 0.1].map((v) => ({ i: simSi(v, 'A'), v: Math.round(stromTempo(v)) }));
    teile += `<div class="ow-legende-karte ow-legende-strom">
      <div class="ow-legende-titel">${sym(reduziert ? 'arrow-right' : 'activity')}<span>Strom · techn. Richtung (+ → −)</span></div>
      ${reduziert
        ? `<div class="ow-tempo-hinweis">Stehende Pfeile (reduzierte Bewegung) · Totzone &lt; 1 µA</div>`
        : `<div class="ow-tempo-skala">${ticks.map((t) => `<span title="${esc(t.v)} mm/s"><i></i>${esc(t.i)}</span>`).join('')}</div><div class="ow-tempo-hinweis">Log. Tempo · Deckel ${STROM_V_MAX} mm/s · Totzone &lt; 1 µA</div>`}
    </div>`;
  }
  return `<div class="ow-sim-legenden${st.werkzeug === 'messen' ? ' mit-geraet' : ''}">${teile}</div>`;
}
function buehneZeigen() {
  const B = c.mitte.querySelector('.ow-buehne'); if (!B) return;
  B.querySelectorAll('.ow-schwebe, .ow-hinweis, .ow-geraet, .ow-leer, .ow-sim-legenden').forEach((x) => x.remove());
  const eb = st.simEbenen ?? {};
  B.insertAdjacentHTML('beforeend', `<div class="ow-schwebe ow-oben-links"><div class="seg" id="ow-ebenen"><b data-ebene="strom" class="${eb.strom ? 'on' : ''}" title="Stromfluss in 3D zeigen">${sym('arrow-right')}Strom</b><b data-ebene="spannung" class="${eb.spannung ? 'on' : ''}" title="Potentialfarben auf Streifen und Leitungen zeigen">${sym('zap')}Spannung</b></div></div>
    <div class="ow-schwebe ow-oben-mitte"><div class="seg" id="ow-werkzeuge">${WERKZEUGE.map(([id, ic, n]) => `<b data-w="${id}" class="${st.werkzeug === id ? 'on' : ''}" title="${n}">${sym(ic)}${n}</b>`).join('')}</div>
      ${st.werkzeug === 'leitung' ? `<div class="ow-farben" id="ow-farben">${Object.entries(FARBEN).map(([n, f]) => `<button data-f="${n}" title="${n}" class="${st.farbe === n ? 'on' : ''}" style="background:${f}"></button>`).join('')}</div>` : ''}</div>
    <div class="ow-schwebe ow-oben-rechts"><div class="seg" id="ow-ansicht">${ANSICHTEN.map(([id, n]) => `<b data-v="${id}" class="${st.ansicht === id ? 'on' : ''}">${n}</b>`).join('')}</div></div>
    ${simLegendenHtml()}
    <span class="ow-hinweis">${hinweisText()}</span>`);
  if (st.werkzeug === 'messen') B.insertAdjacentHTML('beforeend', geraetHtml());
  // Kollisionen: sich durchdringende Körper, orange als offener Punkt; Antippen löst netzgleich auf (ein Schritt, Cmd-Z nimmt ihn zurück)
  const ko = st.kollisionen;
  if (ko?.anzahl && !beispiel()) B.insertAdjacentHTML('beforeend', `<div class="ow-schwebe ow-unten-rechts"><button class="kn ow-kollision" id="ow-kollision" title="${esc(ko.paare.slice(0, 6).map((p) => p.art === 'bein' && p.grund ? p.grund : `${p.a} ↔ ${p.b}${p.ueberlappung_mm ? ` (${String(p.ueberlappung_mm).replace('.', ',')} mm)` : ''}`).join(', '))}">${sym('triangle-alert')}${ko.anzahl} ${ko.anzahl === 1 ? 'Kollision' : 'Kollisionen'} · Auflösen</button></div>`);
  if (st.aufbau && !st.aufbau.bauteile?.length && !st.aufbau.leitungen?.length && st.werkzeug === 'waehlen') B.insertAdjacentHTML('beforeend', `<div class="ow-leer"><div>${sym('circuit-board')}<b>Das Steckbrett ist leer</b><span>Links in der Bibliothek ein Bauteil wählen, dann ein Loch antippen.</span><button class="kn haupt" id="ow-leer-los">${sym('plus')}Bauteil wählen</button></div></div>`);
  B.querySelector('#ow-ebenen')?.addEventListener('click', (e) => { const k = e.target.closest('[data-ebene]')?.dataset.ebene; if (k) { st.simEbenen = { ...st.simEbenen, [k]: !st.simEbenen[k] }; w3?.simEbenenSetzen(st.simEbenen); buehneZeigen(); } });
  B.querySelector('#ow-werkzeuge').onclick = (e) => { const x = e.target.closest('[data-w]')?.dataset.w; if (x) { if (x !== 'waehlen' && x !== 'messen' && !nurEigene()) return; werkzeug(x); } };
  B.querySelector('#ow-ansicht').onclick = (e) => { const x = e.target.closest('[data-v]')?.dataset.v; if (x) { st.ansicht = x; w3.ansicht(x); buehneZeigen();
    if (['plan', 'raum'].includes(st.blatt ?? 'raum')) { st.blatt = x === 'oben' ? 'plan' : 'raum'; linksZeigen(); } } };
  B.querySelector('#ow-farben')?.addEventListener('click', (e) => { const f = e.target.closest('[data-f]')?.dataset.f; if (f) { st.farbe = f; buehneZeigen(); } });
  // Auflösen: zuerst Biegen (Löcher bleiben), wahlweise netzgleich Umstecken
  B.querySelector('#ow-kollision')?.addEventListener('click', (ev) => {
    const los = async (weg) => {
      const d = await aendern('/kollisionen/aufloesen', { weg }, ''); if (!d) return;
      if (weg === 'leitungen') {
        c.toast(d.bruecken?.length ? `${d.bruecken.length} Steckbrücke(n) geändert. ${d.rest?.length ?? 0} Konflikte mit Brücken bleiben. ⌘Z nimmt es zurück.` : d.hinweis, 7000);
        return;
      }
      const n = (d.gebogen ?? d.umgesteckt)?.length ?? 0, m = d.umgestellt?.length ?? 0, was = weg === 'biegen' ? 'mit gebogenen Beinen versetzt (Löcher bleiben)' : 'netzgleich umgesteckt';
      const teile = (k) => `${k} ${k === 1 ? 'Teil' : 'Teile'}`, satz = [n ? `${teile(n)} ${was}` : '', m ? `${teile(m)} neben den Träger gestellt` : ''].filter(Boolean).join(', ');
      c.toast(satz ? `${satz}${d.rest?.length ? `, ${d.rest.length} bleiben (${d.rest[0].grund})` : ''}. Cmd-Z nimmt es zurück.` : (d.hinweis ?? 'Nichts geändert.'), 7000);
    };
    const r = ev.currentTarget.getBoundingClientRect();
    menueAuf(r.left, r.bottom + 4, [{ text: 'Beine biegen (Löcher bleiben)', icon: 'spline', tun: () => los('biegen') }, { text: 'Umstecken (gleiche Netze)', icon: 'move-3d', tun: () => los('umstecken') }, { text: 'Steckbrücken ausweichen lassen', icon: 'spline', tun: () => los('leitungen') }]);
  });
  B.querySelector('#ow-leer-los')?.addEventListener('click', () => { st.links = 'bibliothek'; linksZeigen(); });
  B.querySelector('#ow-eintragen')?.addEventListener('click', () => { const [r, s] = st.spitzen; if (r && s) messungBlatt({ zwischen: [r, s], groesse: 'U' }); });
  B.querySelector('#ow-tauschen')?.addEventListener('click', () => { st.spitzen = [st.spitzen[1], st.spitzen[0]]; buehneZeigen(); spitzenMarken(); });
  marken();
}
function geraetHtml() {
  const [r, s] = st.spitzen, a = netzVon(r), b = netzVon(s);
  const u = a && b && a.bestimmt && b.bestimmt && (a.kreis ?? 1) === (b.kreis ?? 1) ? a.spannung - b.spannung : null;
  return `<div class="ow-geraet"><div class="ow-kopfzeile"><b>Multimeter</b><span style="color:var(--ink2)">Gleichspannung</span></div>
    <div class="ow-anzeige">${u === null ? '–,–––' : si(u, 'V').replace(/ .*$/, '')}<span>${u === null ? 'V' : si(u, 'V').split(' ')[1] ?? 'V'}</span></div>
    <div class="ow-spitzen"><span><span class="ow-farbe" style="display:inline-block;background:var(--red);margin-right:6px"></span>rot ${r ? `an ${esc(kurz(r))}` : 'noch nicht gesetzt'}</span><span><span class="ow-farbe" style="display:inline-block;background:#26262a;margin-right:6px"></span>schwarz ${s ? `an ${esc(kurz(s))}` : 'noch nicht gesetzt'}</span></div>
    <div class="ow-knoepfe"><button class="kn klein" id="ow-eintragen"${r && s ? '' : ' disabled'}>${sym('plus')}Als Messung eintragen</button><button class="kn klein" id="ow-tauschen"${r && s ? '' : ' disabled'}>Spitzen tauschen</button></div></div>`;
}
function spitzenMarken() { w3.markiere(st.spitzen[0] ? [st.spitzen[0]] : [], 0xff453a, 'rot', 'beide'); w3.markiere(st.spitzen[1] ? [st.spitzen[1]] : [], 0x8e8e93, 'schwarz', 'beide'); }
// Beschriftungen auf der Bühne: gewähltes Bauteil, Bauteile mit Fehler, LEDs und Quellen
function marken() {
  const B = c?.mitte.querySelector('.ow-buehne'); if (!B || !st.aufbau) return;
  B.querySelectorAll('.ow-marke').forEach((x) => x.remove());
  if (!st.ergebnis) return;
  // Erst auswählen, dann begrenzen. Auch eine LED am Ende der Stückliste bekommt ihren Messwert.
  const teile = st.aufbau.bauteile ?? [], auswahl = teile.find((b) => st.auswahl?.id === b.id);
  const weitere = teile.filter((b) => b !== auswahl && (fehlerBei(b.id) || ['led', 'spannungsquelle'].includes(b.modell)));
  const zeigen = (auswahl ? [auswahl, ...weitere] : weitere).slice(0, 14);
  for (const b of zeigen) {
    const p = w3.mitteVon(b.id); if (!p) continue; const q = w3.aufsBild(p); if (!q.sichtbar || q.x < 0 || q.y < 30 || q.x > B.clientWidth || q.y > B.clientHeight) continue;
    const g = (n) => groesse(b.id, n)?.text;
    let tranI = null;
    if (st.blatt === 'simulation' && st.sim?.art === 'tran' && Array.isArray(st.sim.zeit) && st.sim.stroemeReihen?.[b.id]) {
      const i = interpoliereWert(st.sim.zeit, st.sim.stroemeReihen[b.id], st.simZeit);
      if (i !== null) tranI = simSi(i, 'A');
    }
    const text = tranI ? tranI : (b.modell === 'led' ? (g('I') ?? '') : b.modell === 'spannungsquelle' ? [g('U'), g('I')].filter(Boolean).join(' · ') : [g('U'), g('I')].filter(Boolean).join(' · '));
    if (!text && !fehlerBei(b.id) && st.auswahl?.id !== b.id) continue;
    const m = document.createElement('div'); m.className = `ow-marke${st.auswahl?.id === b.id ? ' on' : fehlerBei(b.id) ? ' rot' : ''}`; m.innerHTML = `<b>${esc(b.id)}</b>${esc(text || (fehlerBei(b.id) ? 'Fehler' : kurzName(b)))}`;
    m.style.left = `${q.x}px`; m.style.top = `${q.y}px`; B.append(m);
  }
  // überdeckte Beschriftungen nach oben schieben (gewählte zuerst an ihrem Platz)
  const M = [...B.querySelectorAll('.ow-marke')].sort((x, y) => (y.classList.contains('on') - x.classList.contains('on')) || (y.classList.contains('rot') - x.classList.contains('rot')) || parseFloat(y.style.top) - parseFloat(x.style.top)), belegt = [];
  for (const m of M) { let r = m.getBoundingClientRect();
    const belegtBei = () => belegt.some((q) => !(r.right < q.left - 4 || r.left > q.right + 4 || r.bottom < q.top - 3 || r.top > q.bottom + 3));
    // Ungewählte Messwerte nicht in der Luft stapeln. Der Wert am gewählten Teil bleibt immer sichtbar.
    const wichtig = m.classList.contains('on') || m.classList.contains('rot');
    if (!wichtig && belegtBei()) { m.remove(); continue; }
    for (let i = 0; i < 8 && belegtBei(); i++) {
      m.style.top = `${parseFloat(m.style.top) - (r.height + 6)}px`;
      r = m.getBoundingClientRect();
    }
    belegt.push(r);
  }
}
// Kollidierende Teile: ihre Pins orange markieren (Gruppe 'kollision'), damit man sieht, wo es eng ist
function kollisionMarken() {
  if (!w3) return;
  const loecher = new Set();
  for (const paar of st.kollisionen?.paare ?? []) {
    if (paar.loch) loecher.add(paar.loch);
    for (const ref of [paar.a, paar.b]) {
      const [id, pin] = ref.split('.'), pins = teil(id)?.pins;
      const bruecke = st.aufbau?.leitungen?.find((l) => l.id === id);
      if (bruecke) for (const ort of [bruecke.von, bruecke.nach]) if (ort?.includes(':')) loecher.add(ort);
      for (const ort of pin ? [pins?.[pin]] : Object.values(pins ?? {})) {
        if (typeof ort === 'string' && ort.includes(':')) loecher.add(ort);
      }
    }
  }
  w3.markiere([...loecher], 0xff9f0a, 'kollision', 'beide');
}
function waehle(s) {
  st.auswahl = s?.id ? s : null; if (!['messen', 'rechnung', 'datenblatt', 'werte'].includes(st.rechts)) st.rechts = 'werte';
  w3.waehle(s?.art === 'teil' || s?.art === 'leitung' ? s.id : null);
  w3.markiere(s?.art === 'netz' ? (netzVon(s.id)?.punkte ?? [s.id]).filter((p) => p.includes(':')) : s?.art === 'teil' ? Object.values(teil(s.id)?.pins ?? {}).filter((p) => p?.includes(':')) : [], 0x0a84ff, 'auswahl', 'beide');
  linksZeigen(); rechtsZeigen(); marken();
}
function zeigerText(h) {
  if (!h) return null;
  if (h.art === 'teil') { const b = teil(h.id), g = (n) => groesse(h.id, n)?.text; return `<b>${esc(h.id)}</b> <span>${esc(b?.name ?? eintrag(b?.typ)?.name ?? '')}</span>${g('U') || g('I') ? ` · ${esc([g('U'), g('I')].filter(Boolean).join(' · '))}` : ''}`; }
  if (h.art === 'leitung') { const l = st.aufbau.leitungen.find((x) => x.id === h.id); return `<b>${esc(h.id)}</b> <span>${esc(kurz(l?.von))} → ${esc(kurz(l?.nach))}${l?.seite === 'unten' ? ' · Unterseite' : ''}</span>`; }
  if (h.art === 'loch') { const n = netzVon(h.ref), t = traeger(h.traeger); return `<b>${esc(h.loch)}</b> <span>${esc(t ? streifenName(t, h.loch) : '')}${h.seite === 'unten' ? ' · Lötseite' : ''}</span>${n?.bestimmt ? ` · ${esc(n.text)}` : ''}`; }
  return null;
}
function vorschauSetzen(h) {
  if (st.werkzeug !== 'stecken' || !st.setzen || h?.art !== 'loch' || h.seite === 'unten') { w3.markiere([], 0x30d158, 'setzen'); return; }
  const e = eintrag(st.setzen.typ), t = traeger(h.traeger); if (!e || !t) return;
  import('../ohm/raster.js').then(({ fussabdruck }) => {
    const f = fussabdruck(t, h.loch, e.pins.map((p) => ({ name: p.name, dx: p.dx ?? 0, dz: p.dz ?? 0 })), st.drehung);
    const besetzt = new Set((st.aufbau.bauteile ?? []).filter((b) => b.id !== st.setzen?.teil).flatMap((b) => Object.values(b.pins ?? {})));
    const refs = f ? Object.values(f).map((l) => `${t.id}:${l}`) : [h.ref], frei = !!f && refs.every((r) => !besetzt.has(r));
    w3.markiere(refs, frei ? 0x30d158 : 0xff453a, 'setzen');
  });
}
// ── Leitung ziehen: von Loch oder Pin zu Loch oder Pin, das Kabel läuft dabei sichtbar mit ─────────────────────────
// Ziel unter dem Zeiger: ein Loch, oder der Pin eines Bauteils, wenn der Zeiger auf dem Bauteil höchstens 1,2 Raster neben dem Loch dieses Pins
// liegt (ein Bein oder der Kopf einer LED trifft ihren Pin, die Mitte eines liegenden Widerstands keinen). Leitungen an Pins kennt der Server (R1.1).
const PIN_NAEHE = 1.2 * 2.54;
function leitungsZiel(h) {
  const seite = h?.seite === 'unten' ? 'unten' : 'oben';
  if (h?.art === 'loch') { const p = w3.punkt(h.ref, seite); return p ? { ref: h.ref, punkt: p, seite } : null; }
  if (h?.art !== 'teil' || !h.punkt) return null;
  const b = teil(h.id); let best = null;
  for (const [name, ort] of Object.entries(b?.pins ?? {})) {
    const p = w3.punkt(ort, seite); if (!p) continue; const d = Math.hypot(p.x - h.punkt.x, p.z - h.punkt.z);
    if (d <= PIN_NAEHE && (!best || d < best.d)) best = { ref: `${b.id}.${name}`, punkt: p, seite, d };
  }
  return best && { ref: best.ref, punkt: best.punkt, seite: best.seite };
}
// Kabel vom Anfang zum Ziel unter dem Zeiger (Ziel grün), ohne Ziel frei über dem Zeiger. Ergebnis: das Ziel oder null.
function zugVorschau(h) {
  const von = zug?.gezogen ? zug.druck : st.leitungStart;
  const seite = zug?.gezogen ? zug.seite : st.leitungSeite;
  if (st.werkzeug !== 'leitung' || !von) { zugEnde(); return null; }
  const z = leitungsZiel(h), a = w3.punkt(von, seite), zielPunkt = z ? w3.punkt(z.ref, seite) : null;
  if (z?.ref === von) zugEnde();   // noch auf dem Anfang: kein Kabel
  else if (z && zielPunkt) { w3.zugZeigen(a, zielPunkt, st.farbe, { seite }); w3.markiere([z.ref], 0x30d158, 'ziel', seite); }
  else { w3.zugZeigen(a, h?.punkt ?? null, st.farbe, { frei: true, seite }); w3.markiere([], 0x30d158, 'ziel'); }
  return z && zielPunkt ? { ...z, punkt: zielPunkt, seite } : null;
}
function zugText(von, z, seite = 'oben') {
  if (!z) return `<b>${esc(kurz(von))}</b> <span>auf ein Loch oder einen Pin</span>`;
  if (z.ref === von) return `<b>${esc(kurz(von))}</b> <span>derselbe Punkt</span>`;
  return `<b>${esc(kurz(von))} → ${esc(kurz(z.ref))}</b> <span>${si(w3.laenge(von, z.ref, seite), 'mm')}${seite === 'unten' ? ' · Unterseite' : ''}</span>`;
}
function zugEnde() { w3?.zugWeg(); w3?.markiere([], 0x30d158, 'ziel'); }
async function leitungLegen(von, nach, seite = 'oben') {
  st.leitungStart = null; st.leitungSeite = 'oben'; tippVorher = null; zugEnde(); w3.markiere([], 0x0a84ff, 'leitung');
  const d = await aendern('/leitung', { von, nach, farbe: st.farbe, ...(seite === 'unten' ? { seite: 'unten' } : {}) });
  if (d?.leitung) c.toast(`${d.leitung.id}: ${kurz(von)} → ${kurz(nach)}${d.leitung.seite === 'unten' ? ' (Unterseite)' : ''}, ${si(d.leitung.laenge_mm, 'mm')}`);
  buehneZeigen(); return d;
}
async function antippen(h, ev) {
  if (st.versetzen) {
    const { id, ende, seite } = st.versetzen, zielSeite = h?.seite === 'unten' ? 'unten' : 'oben';
    let ziel = h?.art === 'loch' ? h.ref : null;
    if (h?.art === 'teil' && h.punkt) {
      // Nur eindeutig getroffene Pins als neues Ende übernehmen. Ein Klick zwischen zwei Pins darf den Draht nicht umhängen.
      const pins = Object.entries(teil(h.id)?.pins ?? {}).map(([pin,ort]) => {
        const p = w3.punkt(ort, zielSeite);
        return { pin, d:p ? Math.hypot(p.x - h.punkt.x, p.z - h.punkt.z) : Infinity };
      }).sort((a,b) => a.d - b.d);
      if (pins[0]?.d <= 2.54 && (!pins[1] || pins[1].d - pins[0].d > 0.1)) ziel = h.id + '.' + pins[0].pin;
      else { c.toast('Den gewünschten Pin genauer antippen.'); return; }
    }
    if (ziel === st.leitungStart) return;
    werkzeug('waehlen');
    if (!ziel) return;
    const d = await aendern('/leitung/' + encodeURIComponent(id) + '/umsetzen', { ende, ziel, ...(seite === 'unten' ? { seite: 'unten' } : {}) }, id + ' versetzt.');
    if (d) waehle({ art: 'leitung', id });
    return d;
  }
  if (st.werkzeug === 'stecken' && st.setzen) {
    if (h?.art !== 'loch' || h.seite === 'unten') return;
    const s = st.setzen, ok = s.teil ? await aendern(`/bauteil/${s.teil}`, { anker: h.ref, drehung: st.drehung }, `${s.teil} umgesetzt.`) : await aendern('/bauteil', { typ: s.typ, anker: h.ref, drehung: st.drehung });
    if (ok) { if (s.teil || !ev.shiftKey) { st.setzen = null; werkzeug('waehlen'); } const neu = ok.bauteil?.id ?? s.teil; if (neu) waehle({ art: 'teil', id: neu }); }
    return;
  }
  if (st.werkzeug === 'leitung') {   // nacheinander antippen; Ziehen geht über buehneEinrichten()
    const z = leitungsZiel(h);
    if (!z) { if (st.leitungStart) { st.leitungStart = null; st.leitungSeite = 'oben'; zugEnde(); w3.markiere([], 0x0a84ff, 'leitung'); buehneZeigen(); } return; }
    if (!st.leitungStart) { st.leitungStart = z.ref; st.leitungSeite = z.seite; w3.markiere([z.ref], 0x0a84ff, 'leitung', z.seite); zugVorschau(h); buehneZeigen(); return; }
    if (z.ref === st.leitungStart) return;   // derselbe Punkt noch einmal: der Anfang bleibt
    return leitungLegen(st.leitungStart, z.ref, st.leitungSeite);
  }
  if (st.werkzeug === 'messen') {
    if (h?.art === 'teil') { waehle({ art: 'teil', id: h.id }); st.rechts = 'messen'; rechtsZeigen(); return; }
    if (h?.art !== 'loch') return;
    if (!st.spitzen[0] || (st.spitzen[0] && st.spitzen[1])) st.spitzen = [h.ref]; else st.spitzen[1] = h.ref;
    spitzenMarken(); buehneZeigen(); return;
  }
  if (st.werkzeug === 'mass') {
    if (!h?.punkt) return; st.massPunkte.push([h.punkt.x, h.punkt.y, h.punkt.z]);
    if (st.massPunkte.length === 2) { const [a, b] = st.massPunkte; st.massPunkte = []; tippVorher = null; const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      blattAuf({ titel: `Abstand ${si(l, 'mm')}`, text: 'Gemessen zwischen den zwei Punkten im Raum (Modellmaße, Raster genau 2,54 mm).', felder: [{ id: 'notiz', name: 'Notiz', platzhalter: 'wofür, etwa „Bohrung zu Bohrung“' }], knopf: 'Als Maß eintragen',
        tun: async (x) => { if (!nurEigene()) return; await aendern('/mass', { von: a, nach: b, notiz: x.notiz }, 'Maß eingetragen.'); } }); }
    buehneZeigen(); return;
  }
  // Wählen: Bauteil, Leitung, Loch (zeigt sein Netz) oder nichts
  if (h?.art === 'teil' || h?.art === 'leitung') waehle({ art: h.art, id: h.id });
  else if (h?.art === 'loch') waehle({ art: 'netz', id: h.ref });
  else waehle(null);
}
function buehneEinrichten() {
  const M = c.mitte; M.innerHTML = '<div class="ow-buehne" id="ow-buehne"></div>';
  const B = M.querySelector('.ow-buehne'); if (!w3) w3 = new Werkbank3D(); B.prepend(w3.el); w3.el.tabIndex = 0;
  w3.beiBlick = () => marken(); w3.groesse();
  w3.beiModell = (id) => {
    if (c && st?.auswahl?.art === 'teil' && st.auswahl.id === id && !eingabeAktiv()) rechtsZeigen();
  };
  let unten = null, zeiger = null, nachZug = false;
  const zeigerWeg = () => { zeiger?.remove(); zeiger = null; };
  const zeigerAn = (e, t) => {
    if (!t) return zeigerWeg();
    const r = B.getBoundingClientRect(); if (!zeiger) { zeiger = document.createElement('div'); zeiger.className = 'ow-zeiger'; B.append(zeiger); }
    zeiger.innerHTML = t; zeiger.style.left = `${e.clientX - r.left}px`; zeiger.style.top = `${e.clientY - r.top}px`;
  };
  const hinweisNeu = () => { const x = B.querySelector('.ow-hinweis'); if (x) x.innerHTML = hinweisText(); };
  // Leitung: Druck auf ein Loch oder einen Pin hält die Kamera an und beginnt einen Zug. In der Einfangphase der Bühne, also vor den
  // OrbitControls auf der Fläche: Die drehen dann gar nicht erst los.
  B.addEventListener('pointerdown', (e) => {
    if (st.versetzen || e.target !== w3.el || e.button !== 0 || st.werkzeug !== 'leitung' || beispiel() || zug) return;
    const z = leitungsZiel(w3.fange(e.clientX, e.clientY)); if (!z) return;
    w3.orbit.enabled = false; w3.el.setPointerCapture(e.pointerId);
    zug = { druck: z.ref, seite: z.seite, x: e.clientX, y: e.clientY, gezogen: false };
  }, true);
  zugAbbrechen = () => { if (!zug) return; const war = zug.gezogen; zug = null; nachZug = true; w3.orbit.enabled = true; if (war) { st.leitungStart = null; st.leitungSeite = 'oben'; zugEnde(); w3.markiere([], 0x0a84ff, 'leitung'); zeigerWeg(); buehneZeigen(); } };
  w3.el.onpointerdown = (e) => { unten = { x: e.clientX, y: e.clientY, knopf: e.button }; nachZug = false; };
  // Rechtsklick: ohne Bewegung bricht er eine laufende Aktion ab (dann kein Menü), mit Bewegung hat er geschwenkt (OrbitControls)
  w3.el.addEventListener('contextmenu', (e) => {
    const u = unten, still = !u || Math.hypot(e.clientX - u.x, e.clientY - u.y) <= 5;
    e.preventDefault();
    if (still && aktionLaeuft()) { abbrechen(); hinweisNeu(); }
  });
  w3.el.onpointerup = (e) => {
    if (!zug) return;
    const z0 = zug; zug = null; w3.orbit.enabled = true;
    if (!z0.gezogen) return;   // nur angetippt: das entscheidet der Klick (onclick)
    nachZug = true; zeigerWeg();
    const ziel = leitungsZiel(w3.fange(e.clientX, e.clientY));
    if (ziel && ziel.ref !== z0.druck) leitungLegen(z0.druck, ziel.ref, z0.seite);
    else { st.leitungStart = null; st.leitungSeite = 'oben'; zugEnde(); w3.markiere([], 0x0a84ff, 'leitung'); buehneZeigen(); }   // daneben oder auf dem Anfang losgelassen
  };
  w3.el.onpointercancel = zugAbbrechen;
  // Antippen über den Klick: Sein detail zählt die Klicks wie das System. Der zweite Klick eines Doppelklicks tut nichts, den Rest macht ondblclick.
  w3.el.onclick = (e) => {
    if (e.detail > 1) return;
    const u = unten; unten = null; tippVorher = null;
    if (!u || nachZug || u.knopf !== 0 || Math.hypot(e.clientX - u.x, e.clientY - u.y) > 5) return;
    tippVorher = { leitungStart: st.leitungStart, leitungSeite: st.leitungSeite, spitzen: [...st.spitzen], massPunkte: st.massPunkte.map((p) => [...p]) };
    antippen(w3.fange(e.clientX, e.clientY), e);
  };
  w3.el.onpointermove = (e) => {
    if (zug) {
      if (!zug.gezogen && Math.hypot(e.clientX - zug.x, e.clientY - zug.y) > 5) { zug.gezogen = true; w3.markiere([zug.druck], 0x0a84ff, 'leitung', zug.seite); w3.markiere([], 0x64d2ff, 'zeigen'); hinweisNeu(); }
      if (zug.gezogen) { const h = w3.fange(e.clientX, e.clientY); w3.markiere(h?.art === 'loch' ? h.streifen : [], 0x64d2ff, 'zeigen', h?.seite); zeigerAn(e, zugText(zug.druck, zugVorschau(h), zug.seite)); }
      return;
    }
    if (e.buttons) return zeigerWeg();
    const h = w3.fange(e.clientX, e.clientY);
    w3.markiere(h?.art === 'loch' && st.werkzeug !== 'stecken' ? h.streifen : [], 0x64d2ff, 'zeigen', h?.seite); vorschauSetzen(h);
    if (st.werkzeug === 'leitung' && st.leitungStart) return zeigerAn(e, zugText(st.leitungStart, zugVorschau(h), st.leitungSeite));   // nach dem ersten Antippen läuft das Kabel mit
    zeigerAn(e, zeigerText(h));
  };
  w3.el.onpointerleave = () => { if (zug) return; zeigerWeg(); w3.markiere([], 0x64d2ff, 'zeigen'); zugEnde(); };
  // Doppelklick: Taster und Schalter schalten; sonst fährt die Kamera an die Stelle, auf der Matte (nichts getroffen) zurück zur ganzen Ansicht
  w3.el.ondblclick = (e) => {
    if (tippVorher) {   // was der erste Klick gesetzt hat (Anfang der Leitung, Spitze, Maßpunkt), nimmt der Doppelklick zurück
      ({ leitungStart: st.leitungStart, leitungSeite: st.leitungSeite, spitzen: st.spitzen, massPunkte: st.massPunkte } = tippVorher); tippVorher = null;
      zugEnde(); w3.markiere(st.leitungStart ? [st.leitungStart] : [], 0x0a84ff, 'leitung', st.leitungSeite); spitzenMarken(); buehneZeigen();
    }
    const h = w3.fange(e.clientX, e.clientY), b = h?.art === 'teil' && teil(h.id);
    if (b && ['taster', 'schalter'].includes(b.modell)) {
      if (nurEigene()) { const an = (b.zustand ?? eintrag(b.typ)?.zustand) === (b.modell === 'taster' ? 'gedrueckt' : 'an'); aendern(`/bauteil/${b.id}`, { zustand: b.modell === 'taster' ? (an ? 'los' : 'gedrueckt') : (an ? 'aus' : 'an') }); }
      return;
    }
    if (h?.punkt && h.art !== 'boden') w3.hinzoomen(h.punkt); else w3.ansicht(st.ansicht, { weich: true });
  };
  w3.licht();
}
// Läuft gerade eine Aktion auf der Bühne (Zug, angefangene Leitung, Versetzen, Bauteil zum Setzen, halbes Maß, erste Messspitze)?
const aktionLaeuft = () => !!(zug || st.leitungStart || st.versetzen || st.setzen || st.massPunkte.length === 1 || (st.werkzeug === 'messen' && st.spitzen.length === 1));
// Abbrechen (Esc und Rechtsklick ohne Bewegung, wie Wokwi und KiCad: docs/BEDIENUNG.md): erst die laufende Aktion, nichts wird gespeichert, kein Eintrag im Verlauf
function abbrechen() {
  if (st.versetzen) { werkzeug('waehlen'); return true; }
  if (zug || st.leitungStart) { if (zug) zugAbbrechen(); else { st.leitungStart = null; st.leitungSeite = 'oben'; zugEnde(); w3.markiere([], 0x0a84ff, 'leitung'); buehneZeigen(); } return true; }
  if (st.setzen) { st.setzen = null; werkzeug('waehlen'); linksZeigen(); return true; }
  if (st.massPunkte.length === 1) { st.massPunkte = []; buehneZeigen(); return true; }
  if (st.werkzeug === 'messen' && st.spitzen.length === 1) { st.spitzen = []; spitzenMarken(); buehneZeigen(); return true; }
  return false;
}
// Rückgängig und Wiederholen des Menschen: Cmd-Z, Shift-Cmd-Z (Apple HIG), still auch Cmd-Y. Nur eigene Schritte des Fensters; die des
// Agenten nimmt er mit seinem Werkzeug zurück. Ein Textfeld mit Fokus behält sein eigenes Rückgängig (tasten kehrt dort vorher zurück).
async function verlaufSchritt(richtung) {
  if (!st.id || !nurEigene() || aktionLaeuft()) return;
  const d = await aendern(richtung === 'zurueck' ? '/rueckgaengig' : '/wiederholen', {}, '');
  if (d?.schritt) c?.toast(`${richtung === 'zurueck' ? 'Rückgängig' : 'Wiederholt'}: ${d.schritt.anlass}`);
}
const textFokus = () => { const a = document.activeElement; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };
function tasten(e) {
  if (document.body.dataset.bereich !== 'werkbank' || textFokus() || document.querySelector('.web-blatt')) return;
  const cmd = e.metaKey || e.ctrlKey, k = e.key?.toLowerCase();
  if (cmd && !e.altKey && k === 'z') { e.preventDefault(); verlaufSchritt(e.shiftKey ? 'vor' : 'zurueck'); return; }
  if (cmd && !e.altKey && !e.shiftKey && k === 'y') { e.preventDefault(); verlaufSchritt('vor'); return; }
  if ((e.key === 'Escape' || (cmd && e.key === '.')) && abbrechen()) { e.preventDefault(); return; }   // erst bricht Esc die Aktion ab, ein zweites Mal verlässt es das Werkzeug
  if (e.key === 'Escape') { if (st.werkzeug !== 'waehlen' || st.setzen) { st.setzen = null; werkzeug('waehlen'); linksZeigen(); } else waehle(null); e.preventDefault(); }
  if ((e.key === 'r' || e.key === 'R') && st.werkzeug === 'stecken' && !e.metaKey && !e.ctrlKey) { st.drehung = (st.drehung + 90) % 360; buehneZeigen(); e.preventDefault(); }
  if ((e.key === 'Backspace' || e.key === 'Delete') && st.auswahl && ['teil', 'leitung', 'messung'].includes(st.auswahl.art) && nurEigene()) {
    const { art, id } = st.auswahl, weg = { teil: `/bauteil/${id}/entfernen`, leitung: `/leitung/${id}/entfernen`, messung: `/messung/${id}/entfernen` }[art];
    blattAuf({ titel: `${id} entfernen?`, text: 'Der Stand davor bleibt in den Fassungen.', knopf: 'Entfernen', tun: () => aendern(weg, {}, `${id} entfernt.`) }); e.preventDefault();
  }
}
async function bestandNachladen(ziel) {
  try {
    const d = await api('/api/app/ohm/bauteile');
    if (ziel !== c) return;
    zuordnung = d.zuordnung; inventarFehler = d.inventarFehler ?? null;
    if (st.links === 'bibliothek' && !c.links.contains(document.activeElement)) linksZeigen();
    if (st.auswahl?.art === 'teil' && !eingabeAktiv()) rechtsZeigen();
  } catch (e) { if (ziel === c) inventarFehler = e.message; }
}
// Kehrt das Fenster zurück (verdeckt, im Hintergrund, anderer Space), zieht die Werkbank sofort nach und zeichnet neu. Geht der WebGL-Kontext verloren
// (WebKit gibt ihn im Hintergrund frei), bleibt die Bühne sonst leer, bis jemand die Kamera bewegt.
function sichtbar() { if (document.hidden || !c) return; w3?.groesse(); nachziehen(); if (zeigenOffen) { const k = zeigenOffen; zeigenOffen = null; agent.zeigen(k).catch(() => {}); } }
let zeigenOffen = null, zuletztBedient = 0;
const BEDIENT = ['pointerdown', 'keydown', 'wheel'], bedient = () => { zuletztBedient = Date.now(); };
// Nach einem Werkzeug eines Agenten (Live-Leiste): Ist das Fenster verdeckt, merkt sich die Werkbank die Kennung und zeigt sie bei der Rückkehr. Arbeitet der
// Mensch gerade (laufende Aktion, Feld mit Fokus, in den letzten 8 s bedient) und betrifft es einen anderen Aufbau, springt die Werkbank nicht weg; die Leiste
// bietet dann „Zeigen“ an. Am offenen Aufbau zieht sie den neuen Stand nach, sobald keine Aktion läuft (Gesehen am 15.12.2026: zwei Chats schrieben
// verschiedene Aufbauten, die Werkbank sprang zwischen ihnen hin und her).
const RUHE_MS = 8000;   // so lange gilt ein Klick, eine Taste oder ein Zug als laufende Arbeit; kürzer als der Takt eines Agenten zwischen zwei Werkzeugen ist nicht nötig
async function zeigenWennRuhig(kennung) {
  if (document.hidden) { zeigenOffen = kennung; return; }
  // ein Feld des Agent-Chats zählt nicht: Dort schreibt der Mensch dem Agenten, während der arbeitet (wie eingabeAktiv)
  const feld = textFokus() && !document.activeElement.closest('.agk');
  const aufbau = String(kennung ?? '').split('/')[0], arbeitet = aktionLaeuft() || feld || Date.now() - zuletztBedient < RUHE_MS;
  if (aufbau && aufbau !== st?.id && arbeitet) return;
  if (aufbau === st?.id && aktionLaeuft()) return;   // nachziehen() holt den Stand, sobald die Aktion vorbei ist
  if (aufbau === st?.id && arbeitet) return laden(aufbau, { auffrischen: true });   // neuer Stand, aber Auswahl und Blick des Menschen bleiben
  return agent.zeigen(kennung);
}
function allesZeigen() { linksZeigen(); rechtsZeigen(); buehneZeigen(); c.bereichKopf?.(); schublade(c.mitte, st, messenTabelle, blattWaehlen); simLeisteRender(); }
// Vor zustand_lesen und zustand_setzen eines Agenten (public/app-werkzeuge.js, vorZustand): erst den Stand des Servers holen. Bis 16.12.2026 antwortete die
// Werkbank aus ihrem Speicher und zog erst mit dem nächsten Takt (1,8 s) samt Rechnung nach; gleich nach aufbau_schritte sah der App-Chat die alte basis
// (Eintrag des App-Chats in docs/BUGS.md). Ein laufendes Nachladen wird abgewartet (höchstens 5 s), dann fragt laden() mit ?seit=basis nach.
async function standHolen() {
  if (!st?.id || !c) return;
  for (let i = 0; st.laedt && i < 100; i++) await new Promise((ok) => setTimeout(ok, 50));
  await laden(st.id, { auffrischen: true });
}

export default {
  id: 'werkbank', titel: 'Werkbank', layout: { links: true, rechts: true },
  kopf: (k) => kopf(k),
  async aktivieren(k) {
    const meine = c = andocken(k); st = st ?? neuerStand();
    c.bereichKopf = () => { const links = c.top, rechts = c.topRechts; rechts.querySelectorAll('#ow-fassungen, #ow-export, #ow-plus').forEach((x) => x.remove()); kopf({ links, rechts }); };
    buehneEinrichten(); linksKlicks();
    for (const t of BEDIENT) c.mitte.addEventListener(t, bedient, { passive: true, capture: true });
    c.rechts.onclick = (e) => { const r = e.target.closest('[data-r]')?.dataset.r; if (r) { st.rechts = r; rechtsZeigen(); } };
    document.addEventListener('keydown', tasten);
    document.addEventListener('visibilitychange', sichtbar); addEventListener('focus', sichtbar);
    try { const d = await api('/api/app/ohm/bauteile?nur=katalog'); if (meine !== c) return; katalog = d.katalog; modelleSetzen(d.modelle); modelleDaten = d.modelle; zuordnung = d.zuordnung; inventarFehler = d.inventarFehler ?? null; } catch (e) { if (meine !== c) return; c.mitte.insertAdjacentHTML('beforeend', `<div class="fehlerbox ow-fehler"><b>Katalog lädt nicht</b>${esc(e.message)}</div>`); return; }
    let id = k.aufbau ?? (() => { try { return localStorage.getItem(MERKEN); } catch { return null; } })();
    const liste = (await api('/api/app/ohm/aufbauten')).aufbauten;
    if (meine !== c) return;
    if (!id || !liste.some((a) => a.id === id)) id = liste.find((a) => !a.beispiel)?.id ?? null;
    if (!id) id = (await post('/api/app/ohm/aufbau', { titel: 'Erster Aufbau', beschreibung: 'Leeres Steckbrett zum Loslegen.' })).aufbau.id;
    if (meine !== c) return;
    await laden(id);
    if (meine !== c) return;
    bestandNachladen(meine); belegeNachladen(meine);
    uhr = setInterval(nachziehen, 1800);
    if (k.neu) neuerAufbau();
    const z = k.setzen && eintrag(k.setzen);   // aus dem Bereich Bauteile: „In die Werkbank“
    if (z && nurEigene()) { if (z.frei) await freiesTeil(z); else { st.setzen = { typ: z.typ }; st.drehung = 0; st.links = 'bibliothek'; werkzeug('stecken'); linksZeigen(); } }
  },
  deaktivieren() { ladeNr++; clearInterval(uhr); clearTimeout(vorschauUhr); clearTimeout(simUhr); simAbort?.abort(); if (st) st.simSpielt = false; w3?.simAus(); simLeisteAbbauen(c.mitte); c.abbauen(); document.removeEventListener('keydown', tasten); document.removeEventListener('visibilitychange', sichtbar); removeEventListener('focus', sichtbar); for (const t of BEDIENT) c.mitte.removeEventListener(t, bedient, { capture: true }); c.links.onclick = null; c.links.oncontextmenu = null; c = null; },
  // Für Prüfungen der Oberfläche (tests/werkbank-oberflaeche.test.mjs) und Bilder: Zustand lesen, wählen, Werkzeug, Antippen an einem Punkt
  pruefhilfe: () => ({ st, w3, waehle, werkzeug, antippen, netzVon, leitungsZiel, blattWaehlen, simStarten, simLaden: (roh, opt) => simAnwenden(normalisiereErgebnis(roh, st.ergebnis), opt), simZeitSetzen }),
  sicht() {
    if (!st?.aufbau) return 'Werkbank ohne geladenen Aufbau';
    const s = st.auswahl, f = st.ergebnis?.pruefungen?.filter((p) => p.stufe === 'fehler').length ?? 0;
    return `Werkbank: Aufbau „${st.aufbau.titel}“ (${st.id}), ${st.aufbau.bauteile?.length ?? 0} Bauteile, ${st.aufbau.leitungen?.length ?? 0} Leitungen, Werkzeug ${st.werkzeug}${s ? `, gewählt ${s.art} ${s.id}` : ''}${st.ergebnis?.zustand === 'nur_netze' ? ', nur Verbindungen geprüft' : st.ergebnis ? `, gerechnet mit ${f} Fehlern` : ''}.`;
  },
  // Für Agenten: Werkzeuge zustand_lesen und zustand_setzen, nach einem Werkzeug der Werkbank das Geänderte zeigen (Live-Leiste)
  aktualisieren: kennung => zeigenWennRuhig(kennung),
  zustand: () => agent.zustand(), zustandSetzen: (w) => agent.setzen(w), zeigen: (kennung) => agent.zeigen(kennung), vorZustand: () => standHolen(),
};

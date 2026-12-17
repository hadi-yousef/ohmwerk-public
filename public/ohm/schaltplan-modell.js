// Schaltplan und Steckplan aus einem Aufbau. Reine Rechnung ohne DOM und ohne Node-Module: läuft im Browser (public/ohm/schaltplan.js,
// Ziehen ohne Umweg über den Server) und in Node (werkzeuge/schaltplan.mjs, Tests). Format und Belege: docs/SCHALTPLAN.md.
//
// Netze: dieselben Verbindungsregeln wie der Rechenkern (Streifen des Trägers aus raster.js, Pin im Loch, interne Paare des Tasters und der Verbinder,
// Lötbrücken, Leiterbahnen), aber als reine Verbindungen: Eine Steckbrücke verbindet ihre Enden immer (der Kern rechnet sie mit Widerstand, also
// als zwei Netze), und Schalter zeichnet der Plan im stromlosen Zustand (der Kern legt einen gedrückten Taster zusammen). tests/schaltplan.test.mjs
// vergleicht beide über den Kern mit idealen Leitungen und offenen Schaltern.
//
// Lage: Der Plan legt die Symbole beim ersten Mal selbst (Strompfade senkrecht zwischen Plus oben und Minus unten, von links nach rechts nebeneinander),
// danach gilt, was in aufbau.schaltplan steht (Nutzer oder Agent). Lage im Plan ändert nie ein Netz: Elektrisches ändern nur bauteil_… und leitung_….
import { streifen, streifenName } from './raster.js';

export const VERSION = 1;
export const RAST = 10;            // Raster des Plans; alle Anschlüsse liegen darauf
const SPALTE = 100;                // Abstand der Strompfade
const STUFE = 80;                  // Abstand der Teile in einem Strompfad

// ── Kennbuchstaben ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Hauptklassen nach IEC 81346-2:2019 Tabelle 1 abgeglichen. Die Fallbeispiele stammen aus dem Lehrbuch.
// Die österreichischen Ergänzungen und die jeweils beabsichtigte Funktion sind gesondert zu prüfen.
// Hängt der Buchstabe vom Zweck ab (Diode als Gleichrichter T, Transistor als Verstärker T oder Schalter Q, Poti als Sollwertgeber S oder Begrenzung R),
// bleibt er offen: Der Plan zeigt dann neutral die Kennung aus Ohmwerk (D1, Q1) ohne Minuszeichen. Ein eigenes Kennzeichen setzt symbolSetzen.
const FK2 = 'IEC 81346-2:2019, Tabelle 1. Beispiele aus Elektrotechnik Fachkunde 2, S. 152, Tabelle 1';
export const KENNBUCHSTABEN = {
  widerstand: { b: 'R', beleg: `${FK2}: Zweck „Begrenzung oder Stabilisierung“, Beispiel Anlasswiderstand` },
  kondensator: { b: 'C', beleg: `${FK2}: Beispiel Kondensator` },
  elko: { b: 'C', beleg: `${FK2}: Beispiel Kondensator` },
  led: { b: 'P', beleg: `${FK2}: Beispiel LED („Darstellung von Informationen“)` },
  spannungsquelle: { b: 'G', beleg: `${FK2}: Beispiele Batterie, Netzgerät` },
  taster: { b: 'S', beleg: `${FK2}: Beispiel Steuertaster` },
  schalter: { b: 'S', beleg: `${FK2}: Beispiel Steuerschalter` },
  umschalter: { b: 'S', beleg: `${FK2}: Beispiel Steuerschalter` },
  verbinder: { b: 'X', beleg: `${FK2}: Beispiele Stecker, Klemmleiste, Buchsen` },
  sicherung: { b: 'F', beleg: `${FK2}: Beispiel Leitungsschutzsicherungen` },
};
// Je Bauteil des Katalogs, wo das Buch das Teil selbst nennt
export const KENNBUCHSTABEN_TYP = {
  lm358: { b: 'T', beleg: `${FK2}: Beispiel Operationsverstärker` },
  // Mikrocontroller-Modul: Zweck „Empfang, Verarbeitung und Bereitstellung von Signalen oder Informationen“, Beispiele Rechner, Computer, Steuergerät
  'esp32-s3-devkitc-1': { b: 'K', beleg: `${FK2}: Beispiele „Analoge und digitale Rechner“, Computer, Steuergerät` },
  'esp32-s3-devkitc-1-n16r8': { b: 'K', beleg: `${FK2}: Beispiele „Analoge und digitale Rechner“, Computer, Steuergerät` },
  'esp32-s3-devkitc-1-n16r8-ufl': { b: 'K', beleg: `${FK2}: Beispiele „Analoge und digitale Rechner“, Computer, Steuergerät` },
};
// Vergleichszeichen aus dem nachprüfbaren IEC-Datenbankstand, keine Freigabe der Zeichnung.
const VERGLEICH_2019 = {
  widerstand: 'S00555',
  kondensator: 'S00567',
  led: 'S01919',
  diode: 'S00641',
  spule: 'S00583',
  elko: 'S00571',
  zenerdiode: 'S00646',
  pnp: 'S00663',
  potentiometer: 'S00561',
  batterie: 'S01342',
  sicherung: 'S00362',
  schalter: 'S00227',
};
export function zeichenBeleg(art, typ) {
  const basis = art === 'quelle' && ['batterie-9v', 'batterie-2aa'].includes(typ) ? 'batterie' : art;
  return Object.hasOwn(VERGLEICH_2019, basis)
    ? { id: VERGLEICH_2019[basis], quelle: 'IEC 60617 DB', stand: '2019-03-05' }
    : null;
}
export const OFFEN = 'offen, ohne Beleg';
// Das Minuszeichen vor dem Kennzeichen (−Q1, −P1): Elektrotechnik Fachkunde 2, S. 138, Abb. 2 (Stromlaufplan in aufgelöster Darstellung)
export const VORZEICHEN_BELEG = 'Elektrotechnik Fachkunde 2, S. 138, Abb. 2: -Q1, -P1';

// ── Aderfarben ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Einfarbige Adern im Bestand. Die Farbwahl sagt nichts über die Funktion einer Leitung aus.
export const KURZ_BELEG = 'IEC 60757:2021, Tabelle 1, S. 6';
export const FARBE_BELEG = 'OVE E 8101:2025, 51.NE.2.1 (PDF-Seite 296): Farbliste, von OVE EN IEC 60757 abgeleitet';
export const FARBEN_IEC60757 = {
  schwarz: { name: 'Schwarz', kurz: 'BK' }, braun: { name: 'Braun', kurz: 'BN' }, rot: { name: 'Rot', kurz: 'RD' }, orange: { name: 'Orange', kurz: 'OG' },
  gelb: { name: 'Gelb', kurz: 'YE' }, gruen: { name: 'Grün', kurz: 'GN' }, blau: { name: 'Blau', kurz: 'BU' }, violett: { name: 'Violett', kurz: 'VT' },
  grau: { name: 'Grau', kurz: 'GY' }, weiss: { name: 'Weiß', kurz: 'WH' },
};
export function farbeAngabe(farbe) {
  const f = Object.hasOwn(FARBEN_IEC60757, farbe) ? FARBEN_IEC60757[farbe] : null;
  if (!f) return { farbe, name: String(farbe ?? 'ohne Farbe'), kurz: null, kurzBeleg: OFFEN, beleg: OFFEN };
  return { farbe, name: f.name, kurz: f.kurz, kurzBeleg: f.kurz ? KURZ_BELEG : OFFEN, beleg: FARBE_BELEG };
}

// ── Werte als Text (wie wertText in werkzeuge/ohmwerk.mjs; tests/schaltplan.test.mjs prüft, dass beide gleich schreiben) ────────────────────
const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
export function si(x, einheit) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–'; if (x === 0) return `0 ${einheit}`;
  const [f, p] = SI.find(([g]) => Math.abs(x) >= g * 0.9995) ?? SI[SI.length - 1];
  return `${String(Number((x / f).toPrecision(3))).replace('.', ',').replace('-', '−')} ${p}${einheit}`;
}
export function wertText(b) {
  const w = (k) => { const v = b.werte?.[k]; return v && typeof v === 'object' ? v.wert : v; };
  switch (b.modell) {
    case 'widerstand': return [w('R') !== undefined && si(w('R'), 'Ω'), w('toleranz') && `±${String(w('toleranz') * 100).replace('.', ',')} %`, w('P_max') && si(w('P_max'), 'W')].filter(Boolean).join(', ');
    case 'potentiometer': return [si(w('R'), 'Ω'), w('P_max') && si(w('P_max'), 'W')].filter(Boolean).join(', ');
    case 'kondensator': case 'elko': return [si(w('C'), 'F'), w('U_max') && si(w('U_max'), 'V')].filter(Boolean).join(', ');
    case 'led': return [{ gruen: 'grün', weiss: 'weiß' }[w('farbe')] ?? w('farbe'), w('U_F') && `U_F ${si(w('U_F'), 'V')}`].filter(Boolean).join(', ');
    case 'spannungsquelle': return si(w('U'), 'V');
    default: return w('aufdruck') ?? '';
  }
}
// Kurz für den Plan: nur der Hauptwert (330 Ω, 100 µF, 9 V, rot)
export function wertKurz(b) { const t = wertText(b); return String(t ?? '').split(', ')[0] || ''; }

// ── Hilfen ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const tief = (x) => JSON.parse(JSON.stringify(x));
const raster = (v) => Math.round(v / RAST) * RAST;
const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const QUELLEN = new Set(['spannungsquelle', 'stromquelle']);
const SCHALTER = new Set(['taster', 'schalter', 'umschalter']);
export const DREHUNGEN = [0, 90, 180, 270];
// Drehung im Uhrzeigersinn auf dem Bildschirm (y nach unten), gleich wie rotate() in SVG
export function drehe(x, y, d) {
  switch (((d % 360) + 360) % 360) { case 90: return [-y, x]; case 180: return [-x, -y]; case 270: return [y, -x]; default: return [x, y]; }
}
function katalogKarte(katalog) { return new Map((katalog?.bauteile ?? []).map((e) => [e.typ, e])); }
// Interne Verbindungen eines Teils: wie der Kern (kern/src/aufbau.rs: Taster 1–2 und 3–4, Verbinder aus „intern“)
function internePaare(b, e) {
  if (b.modell === 'taster') return [['1', '2'], ['3', '4']];
  if (b.modell === 'verbinder' || b.modell === 'unbekannt') return (b.intern ?? e?.intern ?? []).filter((p) => Array.isArray(p) && p.length === 2).map((p) => p.map(String));
  return [];
}
// Pin-Namen eines Teils: Katalog-Reihenfolge, dann weitere aus dem Aufbau und, bei ICs und Verbindern, Pins, an denen Leitungen enden
function pinNamen(b, e, a) {
  const n = (e?.pins ?? []).map((p) => String(p.name));
  for (const k of Object.keys(b.pins ?? {})) if (!n.includes(k)) n.push(k);
  if (!e || ['ic', 'verbinder', 'unbekannt'].includes(b.modell)) {
    for (const l of a.leitungen ?? []) for (const r of [l.von, l.nach]) {
      const s = String(r ?? ''), i = s.indexOf('.'); if (i > 0 && !s.includes(':') && s.slice(0, i) === b.id && !n.includes(s.slice(i + 1))) n.push(s.slice(i + 1));
    }
  }
  return n;
}

// ── Netze ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Liste [{ id, schluessel, punkte, pins, art, name? }]. id (N1, N2 …) folgt der Reihenfolge im Aufbau und ändert sich, wenn sich Verbindungen ändern;
// schluessel (kleinster Pin wie „B1.-“) bleibt, solange das Netz dieselben Pins hat. Gespeicherte Leitungswege hängen am Schlüssel.
export function netzeAus(a, katalog, ergebnisNetze = null) {
  const K = katalogKarte(katalog), eltern = new Map(), reihe = [], gesehen = new Set();
  const wurzel = (x) => { let r = x; while (eltern.get(r) !== r) r = eltern.get(r); let y = x; while (eltern.get(y) !== r) { const n = eltern.get(y); eltern.set(y, r); y = n; } return r; };
  const knoten = (x) => { if (!eltern.has(x)) eltern.set(x, x); };
  const punkt = (x) => { knoten(x); if (!gesehen.has(x)) { gesehen.add(x); reihe.push(x); } };
  const verbinde = (x, y) => { knoten(x); knoten(y); const p = wurzel(x), q = wurzel(y); if (p !== q) eltern.set(q, p); };
  const T = new Map((a.traeger ?? []).map((t) => [t.id, t]));
  const loch = (ref) => {   // Loch: Punkt und, wenn der Träger Streifen hat, mit seinem Streifen verbunden
    punkt(ref); const i = ref.indexOf(':'), t = T.get(ref.slice(0, i)); if (!t) return;
    const k = streifen(t, ref.slice(i + 1)); if (k) verbinde(ref, `streifen|${k}`);
  };
  const ende = (ref) => { const r = String(ref ?? ''); if (!r) return null; if (r.includes(':')) loch(r); else punkt(r); return r; };
  const pinsVon = new Map();
  for (const b of a.bauteile ?? []) {
    const e = K.get(b.typ), namen = pinNamen(b, e, a); pinsVon.set(b.id, namen);
    for (const p of namen) {
      const ref = `${b.id}.${p}`; punkt(ref);
      const r = b.pins?.[p]; if (typeof r === 'string' && r.includes(':')) { loch(r); verbinde(ref, r); }
    }
    for (const [x, y] of internePaare(b, e)) verbinde(`${b.id}.${x}`, `${b.id}.${y}`);
  }
  for (const l of a.leitungen ?? []) { const v = ende(l.von), n = ende(l.nach); if (v && n) verbinde(v, n); }
  for (const t of a.traeger ?? []) {
    for (const br of t.bruecken ?? []) if (Array.isArray(br) && br.length === 2) { const v = ende(`${t.id}:${br[0]}`), n = ende(`${t.id}:${br[1]}`); verbinde(v, n); }
    for (const lb of t.leiterbahnen ?? []) if (lb?.von && lb?.nach) { const v = ende(`${t.id}:${lb.von}`), n = ende(`${t.id}:${lb.nach}`); verbinde(v, n); }
  }
  const gruppen = new Map();
  for (const p of reihe) { const r = wurzel(p); if (!gruppen.has(r)) gruppen.set(r, []); gruppen.get(r).push(p); }
  const quellen = (a.bauteile ?? []).filter((b) => QUELLEN.has(b.modell));
  const kern = Array.isArray(ergebnisNetze) ? ergebnisNetze : null;
  return [...gruppen.values()].map((punkte, i) => {
    const pins = punkte.filter((p) => !p.includes(':')), sortiert = [...(pins.length ? pins : punkte)].sort();
    const art = quellen.some((q) => pins.includes(`${q.id}.+`)) ? 'plus' : quellen.some((q) => pins.includes(`${q.id}.-`)) ? 'minus' : 'signal';
    const n = { id: `N${i + 1}`, schluessel: sortiert[0], punkte, pins, art };
    const kn = kern?.filter((k) => k.punkte?.some((p) => punkte.includes(p))) ?? [];
    if (kn.length) { n.name = kn[0].name; n.kern = kn.map((k) => k.id); if (kn[0].text) n.spannung = kn[0].text; }
    else { const h = punkte.find((p) => p.includes(':')); const t = h && T.get(h.slice(0, h.indexOf(':'))); if (t) n.name = streifenName(t, h.slice(h.indexOf(':') + 1)); }
    return n;
  });
}

// ── Formen der Symbole (Drehung 0: Anschlüsse links und rechts, Maße in Plan-Einheiten) ─────────────────────────────────────────────────────
// art sagt der Wiedergabe (schaltplan-svg.js), welches Zeichen sie zeichnet. anschluesse: [{ name, x, y, auch? }] – auch nennt Pins desselben
// Anschlusses (Taster: 1 und 2 sind innen verbunden und liegen im Plan auf einem Anschluss).
export function form(b, e) {
  const p = (e?.pins ?? []).map((q) => String(q.name)), zwei = (art, l = 20) => ({ art, anschluesse: [{ name: p[0] ?? '1', x: -l, y: 0 }, { name: p[1] ?? '2', x: l, y: 0 }], breite: 2 * l, hoehe: 20 });
  switch (b.modell) {
    case 'widerstand': return zwei('widerstand', 30);
    case 'kondensator': return zwei('kondensator');
    case 'elko': return zwei('elko');
    case 'diode': return zwei('diode');
    case 'zenerdiode': return zwei('zenerdiode');
    case 'led': return zwei('led');
    case 'lampe': return zwei('lampe');
    case 'sicherung': return zwei('sicherung', 30);
    case 'spule': return zwei('spule', 30);
    case 'spannungsquelle': return { ...zwei('quelle'), anschluesse: [{ name: '+', x: -20, y: 0 }, { name: '-', x: 20, y: 0 }] };
    case 'stromquelle': return { ...zwei('stromquelle'), anschluesse: [{ name: p[0] ?? '+', x: -20, y: 0 }, { name: p[1] ?? '-', x: 20, y: 0 }] };
    case 'schalter': return zwei('schalter');
    case 'taster': return { art: 'taster', anschluesse: [{ name: '1', x: -20, y: 0, auch: ['2'] }, { name: '3', x: 20, y: 0, auch: ['4'] }], breite: 40, hoehe: 30 };
    case 'umschalter': return { art: 'umschalter', anschluesse: [{ name: 'C', x: -20, y: 0 }, { name: 'A', x: 20, y: -10 }, { name: 'B', x: 20, y: 10 }], breite: 40, hoehe: 30 };
    case 'potentiometer': return { art: 'potentiometer', anschluesse: [{ name: 'A', x: -30, y: 0 }, { name: 'E', x: 30, y: 0 }, { name: 'S', x: 0, y: -20 }], breite: 60, hoehe: 30 };
    case 'npn': case 'pnp': return { art: b.modell, anschluesse: [{ name: 'B', x: -20, y: 0 }, { name: 'C', x: 10, y: -20 }, { name: 'E', x: 10, y: 20 }], breite: 40, hoehe: 40 };
    case 'verbinder': return null;   // aus den Pins des Teils, unten in symbolForm
    default: return null;
  }
}
export function signalName(t) {
  const s = String(t ?? '').trim(); if (!s) return '';
  const i = s.indexOf(':'); if (i < 0) return s;
  const kopf = s.slice(0, i).trim(); if (!/^\d+$/.test(kopf)) return kopf;
  return s.slice(i + 1).split(',').map((x) => x.trim()).find((x) => x === `GPIO${kopf}`) ?? kopf;
}
// Form mit allen Pins des Teils: Kasten für ICs und unbekannte Module, Leiste für Verbinder
function symbolForm(b, e, namen) {
  const f = form(b, e);
  if (f && f.anschluesse.every((x) => namen.includes(x.name))) return f;
  const titel = new Map((e?.pins ?? []).map((q) => [String(q.name), q.titel ?? '']));
  if (b.modell === 'verbinder' && e?.kategorie !== 'Module' && namen.length) {   // Module (etwa ESP32) sind Baugruppen, keine Leisten: Kasten
    const o = Math.floor((namen.length - 1) / 2) * RAST;
    return { art: 'leiste', anschluesse: namen.map((n, i) => ({ name: n, x: -20, y: i * RAST - o })), breite: 20, hoehe: namen.length * RAST + RAST };
  }
  // Zwei Reihen im Katalog (DIP, Modul mit zwei Leisten): links die Reihe mit Pin 1, rechts die andere, je in Lage entlang der Reihe; sonst wie ein DIP von oben
  const lage = new Map((e?.pins ?? []).map((q) => [String(q.name), q])), reihen = [...new Set(namen.map((n) => lage.get(n)?.dz))];
  let links = namen.slice(0, Math.ceil(namen.length / 2)), rechts = namen.slice(Math.ceil(namen.length / 2)).reverse();
  if (reihen.length === 2 && reihen.every(Number.isFinite)) {
    const reihe = (dz) => namen.filter((n) => lage.get(n).dz === dz).sort((x, y) => lage.get(x).dx - lage.get(y).dx);
    const erste = lage.get(namen[0]).dz; links = reihe(erste); rechts = reihe(reihen.find((d) => d !== erste));
  }
  const zeilen = Math.max(links.length, rechts.length, 1), o = Math.floor((zeilen - 1) / 2) * RAST;
  // Im Kasten steht nur der Signalname (Katalog „3V3: 3,3-V-Versorgung“ → „3V3“, „4: RTC_GPIO4, GPIO4 …“ → „GPIO4“); der Kasten wird so breit, dass er passt
  // Sprechende Pin-Namen (SDA, VCC, GND) stehen schon außen; innen nur der Aufdruck hinter Nummern-Pins wie J1-17 → GPIO11 (Vorbild Codex Micro)
  const kurz = new Map(namen.map((n) => [n, /^(J\d+-\d+|\d+)$/i.test(n) ? signalName(titel.get(n)) : '']));
  const lang = Math.max(0, ...[...kurz.values()].map((t) => t.length)), halb = Math.max(30, Math.ceil((lang * 4.4 + 8) / RAST) * RAST);
  const pin = (n, i, x) => ({ name: n, x, y: i * RAST - o, titel: kurz.get(n) || undefined });
  return { art: 'kasten', anschluesse: [...links.map((n, i) => pin(n, i, -halb - RAST)), ...rechts.map((n, i) => pin(n, i, halb + RAST))], breite: 2 * halb, hoehe: zeilen * RAST + RAST, oben: -o - RAST, unten: (zeilen - 1) * RAST - o + RAST };
}
// Anschlüsse eines gesetzten Symbols in Plan-Koordinaten
export function pinsVon(s) {
  return s.form.anschluesse.map((p) => { const [x, y] = drehe(p.x, p.y, s.drehung); return { name: p.name, auch: p.auch ?? [], x: s.x + x, y: s.y + y }; });
}

// ── Kennzeichen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function kennzeichenVergeben(a, eigene) {
  const aus = new Map(), belegt = new Set(Object.values(eigene).filter(Boolean)), zaehler = {};
  for (const b of a.bauteile ?? []) {
    if (eigene[b.id]) { aus.set(b.id, { kennzeichen: eigene[b.id], beleg: 'eigenes Kennzeichen (aufbau.schaltplan)' }); continue; }
    const k = KENNBUCHSTABEN_TYP[b.typ] ?? KENNBUCHSTABEN[b.modell];
    if (!k) { aus.set(b.id, { kennzeichen: null, beleg: OFFEN }); continue; }
    let n = zaehler[k.b] ?? 1; while (belegt.has(`-${k.b}${n}`)) n++;
    zaehler[k.b] = n + 1; belegt.add(`-${k.b}${n}`);
    aus.set(b.id, { kennzeichen: `-${k.b}${n}`, beleg: k.beleg });
  }
  return aus;
}

// ── Erstlayout ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Stromlaufplan: Quellen links, jeder Strompfad eine senkrechte Spalte vom Plus (oben) zum Minus (unten), Spalten in der Reihenfolge des Aufbaus von
// links nach rechts; Teile mit mehr als zwei Anschlüssen rechts daneben. Senkrecht angeordnete Schaltzeichen und Kennzeichen links daneben folgen den
// Regeln für Schaltpläne in Elektrotechnik Fachkunde 2, S. 152.
function erstlayout(symbole, netzVonPin, netze) {
  const art = new Map(netze.map((n) => [n.id, n.art])), schiene = (n) => art.get(n) === 'plus' || art.get(n) === 'minus';
  const netzeVon = (s) => s.form.anschluesse.map((p) => netzVonPin.get(`${s.teil}.${p.name}`));
  const grad = new Map(); for (const s of symbole) for (const n of netzeVon(s)) grad.set(n, (grad.get(n) ?? 0) + 1);
  const quellen = symbole.filter((s) => QUELLEN.has(s.modell)), zweipol = symbole.filter((s) => !QUELLEN.has(s.modell) && s.form.anschluesse.length === 2);
  const andere = symbole.filter((s) => !QUELLEN.has(s.modell) && s.form.anschluesse.length !== 2);
  const frei = new Set(zweipol), spalten = [];
  const nachbarn = (n) => zweipol.filter((s) => frei.has(s) && netzeVon(s).includes(n));
  const anderes = (s, n) => { const [x, y] = netzeVon(s); return x === n ? y : x; };
  function kette(s, oben) {
    const k = [{ s, oben }]; frei.delete(s); let n = anderes(s, oben);
    while (n !== undefined && !schiene(n) && grad.get(n) === 2) { const w = nachbarn(n); if (w.length !== 1) break; k.push({ s: w[0], oben: n }); frei.delete(w[0]); n = anderes(w[0], n); }
    return k;
  }
  for (const n of netze.filter((x) => x.art === 'plus')) for (const s of nachbarn(n.id)) if (frei.has(s)) spalten.push(kette(s, n.id));
  for (const s of zweipol) if (frei.has(s)) { const ns = netzeVon(s); spalten.push(kette(s, ns.find((n) => grad.get(n) !== 2) ?? ns[0])); }
  const hoehe = Math.max(2, ...spalten.map((k) => k.length + 1)) * STUFE;
  let x = 0;
  for (const q of quellen) { q.x = x; q.y = raster(hoehe / 2); q.drehung = 90; x += SPALTE; }   // Plus oben (Anschluss 1 der Quelle)
  for (const k of spalten) {
    k.forEach(({ s, oben }, i) => { s.x = x; s.y = raster((hoehe * (i + 1)) / (k.length + 1)); s.drehung = netzeVon(s)[0] === oben ? 90 : 270; });
    x += SPALTE;
  }
  for (const s of andere) { const b = s.form.breite + 60; s.x = raster(x - SPALTE / 2 + b / 2 + 20); s.y = raster(hoehe / 2); s.drehung = 0; x = s.x + b / 2 + SPALTE / 2; }
}

// ── Leitungen ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const gleich = (p, q) => p[0] === q[0] && p[1] === q[1];
function aufStrecke(p, a, b) {   // p liegt auf der achsparallelen oder schrägen Strecke a–b
  const k = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  return Math.abs(k) < 0.5 && p[0] >= Math.min(a[0], b[0]) - 0.5 && p[0] <= Math.max(a[0], b[0]) + 0.5 && p[1] >= Math.min(a[1], b[1]) - 0.5 && p[1] <= Math.max(a[1], b[1]) + 0.5;
}
// Körper eines Symbols als Rechteck (etwas kleiner als die Form, damit die Anschlussenden außen liegen)
function koerper(s) {
  const f = s.form, o = f.oben ?? -f.hoehe / 2, u = f.unten ?? f.hoehe / 2, ys = [o + 2, u - 2];
  const xs = f.art === 'kasten' ? [-f.breite / 2, f.breite / 2] : f.art === 'leiste' ? [-8, 28] : [-f.breite / 2 + 2, f.breite / 2 - 2];   // Leiste: Pin-Namen rechts gehören dazu
  const ecken = [[xs[0], ys[0]], [xs[1], ys[1]]].map(([x, y]) => drehe(x, y, s.drehung));
  return { x0: s.x + Math.min(ecken[0][0], ecken[1][0]), x1: s.x + Math.max(ecken[0][0], ecken[1][0]), y0: s.y + Math.min(ecken[0][1], ecken[1][1]), y1: s.y + Math.max(ecken[0][1], ecken[1][1]) };
}
const schneidet = (a, b, k) => Math.max(a[0], b[0]) > k.x0 && Math.min(a[0], b[0]) < k.x1 && Math.max(a[1], b[1]) > k.y0 && Math.min(a[1], b[1]) < k.y1;
// Winkel von a nach b: von zwei Möglichkeiten die, die weniger Symbole kreuzt (bei Gleichstand erst senkrecht vom oberen Punkt)
function winkel(a, b, koerperListe = []) {
  if (a[0] === b[0] || a[1] === b[1]) return [a, b];
  const wege = [[a, [a[0], b[1]], b], [a, [b[0], a[1]], b]];
  const treffer = (w) => koerperListe.filter((k) => schneidet(w[0], w[1], k) || schneidet(w[1], w[2], k)).length;
  return treffer(wege[1]) < treffer(wege[0]) ? wege[1] : wege[0];
}
// Selbst verlegt: Leitungen im Raster RAST mit Hindernissen, damit der Plan keine Verbindung zeigt, die es nicht gibt.
// Regeln: Leitungen fremder Netze laufen nie übereinander und enden nie auf einer fremden Leitung, Kreuzen nur gerade (ohne Punkt, keine
// Verbindung); kein Weg durch einen Symbolkörper oder einen fremden Anschluss; jeder Anschluss wird zuerst einen Rasterschritt nach außen
// verlassen. Plus- und Minus-Netze laufen auf eine Schiene oben und unten, alle anderen als Baum, der an der nächsten Stelle anschließt (dort
// entsteht ein Verbindungspunkt). Findet die Suche keinen Weg, gilt der alte Winkel und die Leitung heißt `quer` (der Fuß sagt es).
// fest: Map Netz-Kennung → gespeicherte Wege, die gelten; sie belegen das Raster vorher und werden nicht neu verlegt.
const RICHTUNGEN = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const KNICK = 3, KREUZ = 4, BESCHRIFTUNG = 6;   // Kosten in Rasterschritten: Knick drei, Kreuzung vier, Schritt durch eine Beschriftung sechs
// Fläche von Kennzeichen und Wert (wie beschriftung() in schaltplan-svg.js, Breite geschätzt mit 6,5 Einheiten je Zeichen bei 10 bis 11 px Schrift)
export function beschriftungsFlaeche(s) {
  const zeilen = [s.kennzeichen ?? s.kennung, s.wert].filter(Boolean), breite = 6.5 * Math.max(1, ...zeilen.map((t) => String(t).length));
  const kasten = s.form.art === 'kasten' || s.form.art === 'leiste', senkrecht = (s.drehung === 90 || s.drehung === 270) && !kasten;
  if (senkrecht) { const r = s.form.art === 'npn' || s.form.art === 'pnp' ? 18 : 14; return { x0: s.x - r - breite, x1: s.x - r, y0: s.y - 12, y1: s.y - 2 + 12 * (zeilen.length - 1) + 2 }; }
  const halb = s.drehung === 90 || s.drehung === 270 ? s.form.breite / 2 : (kasten ? -(s.form.oben ?? -s.form.hoehe / 2) : 14), unten = s.y - halb - 6;
  return { x0: s.x - breite / 2, x1: s.x + breite / 2, y0: unten - 12 * (zeilen.length - 1) - 10, y1: unten + 2 };
}
// Richtung, in der eine Leitung den Anschluss verlässt (vom Symbol weg), nach der Drehung
function auswaerts(s, p) {
  const a = s.form.anschluesse.find((x) => x.name === p.name); if (!a) return [0, 0];
  const seitlich = s.form.art === 'kasten' || s.form.art === 'leiste' || Math.abs(a.x) >= Math.abs(a.y);   // Kasten und Leiste: Pins nur links und rechts
  const r = seitlich ? [Math.sign(a.x) || -1, 0] : [0, Math.sign(a.y)];
  const [x, y] = drehe(r[0], r[1], s.drehung); return [Math.round(x), Math.round(y)];
}
class Haufen {   // kleinster Wert zuerst
  constructor() { this.a = []; }
  get leer() { return !this.a.length; }
  rein(k, w) { const a = this.a; a.push([k, w]); let i = a.length - 1; while (i) { const j = (i - 1) >> 1; if (a[j][0] <= a[i][0]) break; [a[i], a[j]] = [a[j], a[i]]; i = j; } }
  raus() {
    const a = this.a, top = a[0], l = a.pop(); if (a.length) { a[0] = l; let i = 0; for (;;) { const x = 2 * i + 1, y = x + 1; let k = i; if (x < a.length && a[x][0] < a[k][0]) k = x; if (y < a.length && a[y][0] < a[k][0]) k = y; if (k === i) break; [a[i], a[k]] = [a[k], a[i]]; i = k; } }
    return top;
  }
}
export function routen(symbole, netze, fest = new Map()) {
  const R = RAST, key = (x, y) => `${x},${y}`;
  const netzVonPin = new Map(); for (const n of netze) for (const p of n.pins) netzVonPin.set(p, n.id);
  // Belegung: Körper (gesperrt), Knoten (Anschluss, Ende, Knick eines Netzes), Lauf waagrecht und senkrecht je Netz
  const sperre = new Set(), knoten = new Map(), waag = new Map(), senk = new Map(), aus = [];
  const anschluss = new Map();   // Netz → [{ pin, tor }]
  for (const n of netze) anschluss.set(n.id, []);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const rahmen = (x, y) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
  const teuer = new Map();   // Beschriftungen: dort ungern, aber erlaubt
  for (const s of symbole) {
    const k = koerper(s), sperren = (b) => { for (let x = Math.ceil(b.x0 / R) * R; x <= b.x1; x += R) for (let y = Math.ceil(b.y0 / R) * R; y <= b.y1; y += R) sperre.add(key(x, y)); };
    sperren(k);
    // Kern ohne die Anschlussdrähte, quer zur Achse einen halben Rasterschritt breiter: keine Leitung klebt an einer Platte oder Kante,
    // aber der Platz direkt am Anschluss bleibt frei (dort beginnt die Leitung)
    if (s.form.art !== 'kasten' && s.form.art !== 'leiste') {
      const [ax, ay] = drehe(1, 0, s.drehung), waagrecht = Math.abs(ax) > Math.abs(ay), r = R / 2, e = R - 2;
      sperren(waagrecht ? { x0: k.x0 + e, x1: k.x1 - e, y0: k.y0 - r, y1: k.y1 + r } : { x0: k.x0 - r, x1: k.x1 + r, y0: k.y0 + e, y1: k.y1 - e });
    }
    rahmen(k.x0, k.y0); rahmen(k.x1, k.y1);
    const b = beschriftungsFlaeche(s);
    for (let x = Math.ceil(b.x0 / R) * R; x <= b.x1; x += R) for (let y = Math.ceil(b.y0 / R) * R; y <= b.y1; y += R) teuer.set(key(x, y), BESCHRIFTUNG);
  }
  for (const s of symbole) for (const p of pinsVon(s)) {
    const n = netzVonPin.get(`${s.teil}.${p.name}`); if (!n) continue;
    const [dx, dy] = auswaerts(s, p), pin = [p.x, p.y], tor = [p.x + dx * R, p.y + dy * R];
    if (anschluss.get(n).some((q) => gleich(q.pin, pin))) continue;   // zwei Pins auf einem Anschluss (Taster)
    anschluss.get(n).push({ pin, tor: sperre.has(key(...tor)) ? pin : tor });
    knoten.set(key(...pin), n); rahmen(...pin);
  }
  for (const [n, l] of anschluss) for (const a of l) if (!knoten.has(key(...a.tor))) { knoten.set(key(...a.tor), n); rahmen(...a.tor); }
  const oben = Math.floor(Math.min(y0, 0) / R) * R - 2 * R, unten = Math.ceil(Math.max(y1, 0) / R) * R + 2 * R;   // Schienen im Raster
  const schienen = netze.filter((n) => (n.art === 'plus' || n.art === 'minus') && anschluss.get(n.id).length >= 2 && !fest.has(n.id));
  const zahl = { plus: 0, minus: 0 }, schieneY = new Map();
  for (const n of schienen) schieneY.set(n.id, n.art === 'plus' ? oben - 2 * R * zahl.plus++ : unten + 2 * R * zahl.minus++);
  const gx0 = Math.floor(x0 / R) * R - 6 * R, gx1 = Math.ceil(x1 / R) * R + 6 * R;
  const gy0 = Math.min(Math.floor(y0 / R) * R - 6 * R, ...[...schieneY.values()].map((y) => y - 2 * R)), gy1 = Math.max(Math.ceil(y1 / R) * R + 6 * R, ...[...schieneY.values()].map((y) => y + 2 * R));
  // Einen Zug ins Raster eintragen
  function belegen(n, weg) {
    for (let i = 1; i < weg.length; i++) {
      const [a, b] = [weg[i - 1], weg[i]], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]), lauf = dy === 0 ? waag : senk;
      if ((dx && dy) || (b[0] - a[0]) % R || (b[1] - a[1]) % R) continue;   // schräg oder neben dem Raster (nur gespeicherte Wege): belegt nichts
      for (let x = a[0], y = a[1]; ; x += dx * R, y += dy * R) { lauf.set(key(x, y), n); if (x === b[0] && y === b[1]) break; }
    }
    for (let i = 0; i < weg.length; i++) knoten.set(key(...weg[i]), n);
  }
  const fremd = (m, k, n) => { const v = m.get(k); return v !== undefined && v !== n; };
  const frei = (k, n) => !fremd(knoten, k, n) && !fremd(waag, k, n) && !fremd(senk, k, n);   // hier darf ein Zug dieses Netzes enden
  // Kürzester Weg von start (mit Startrichtung) zu einer Zelle, die ziel(k) erfüllt
  function suche(n, start, richtung, ziel, schranke) {
    const bx0 = Math.max(gx0, Math.min(start[0], schranke.x0) - 8 * R), bx1 = Math.min(gx1, Math.max(start[0], schranke.x1) + 8 * R);
    const by0 = Math.max(gy0, Math.min(start[1], schranke.y0) - 8 * R), by1 = Math.min(gy1, Math.max(start[1], schranke.y1) + 8 * R);
    const h = (x, y) => (Math.max(0, schranke.x0 - x, x - schranke.x1) + Math.max(0, schranke.y0 - y, y - schranke.y1)) / R;
    const kosten = new Map(), von = new Map(), q = new Haufen(), s0 = `${key(...start)}|${richtung}`;
    kosten.set(s0, 0); q.rein(h(...start), [start[0], start[1], richtung, 0]);
    while (!q.leer) {
      const [, [x, y, d, g]] = q.raus(), sk = `${key(x, y)}|${d}`; if (g > kosten.get(sk)) continue;
      const k = key(x, y);
      if (sk !== s0 && ziel(k, d)) { const weg = [[x, y]]; let z = sk; while (von.has(z)) { z = von.get(z); const [p] = z.split('|'); weg.push(p.split(',').map(Number)); } return weg.reverse(); }
      const kreuzt = sk !== s0 && (fremd(waag, k, n) || fremd(senk, k, n));
      for (let r = 0; r < 4; r++) {
        if (d >= 0 && r === (d + 2) % 4) continue;          // nicht zurück
        if (kreuzt && r !== d) continue;                     // auf einer Kreuzung nicht abbiegen
        const nx = x + RICHTUNGEN[r][0] * R, ny = y + RICHTUNGEN[r][1] * R, nk = key(nx, ny);
        if (nx < bx0 || nx > bx1 || ny < by0 || ny > by1 || sperre.has(nk) || fremd(knoten, nk, n)) continue;
        if (knoten.get(nk) === n && !ziel(nk, r)) continue;   // eigene Anschlüsse und Knicke nur als Ziel
        const gleichlauf = r % 2 === 0 ? waag : senk, querlauf = r % 2 === 0 ? senk : waag;
        if (fremd(gleichlauf, nk, n)) continue;              // nie über einer fremden Leitung
        const ng = g + 1 + (d >= 0 && r !== d ? KNICK : 0) + (fremd(querlauf, nk, n) ? KREUZ : 0) + (teuer.get(nk) ?? 0), ns = `${nk}|${r}`;
        if (ng < (kosten.get(ns) ?? Infinity)) { kosten.set(ns, ng); von.set(ns, sk); q.rein(ng + h(nx, ny), [nx, ny, r, ng]); }
      }
    }
    return null;
  }
  const richtungVon = (a, b) => RICHTUNGEN.findIndex(([dx, dy]) => Math.sign(b[0] - a[0]) === dx && Math.sign(b[1] - a[1]) === dy);
  const knicke = (w) => w.filter((p, i) => i === 0 || i === w.length - 1 || (w[i - 1][0] !== w[i + 1][0] && w[i - 1][1] !== w[i + 1][1]));
  const ziehe = (n, weg, extra = {}) => { const w = knicke(weg); aus.push({ netz: n.id, schluessel: n.schluessel, weg: w, quelle: 'auto', ...extra }); belegen(n.id, w); };
  // Gespeicherte Wege zuerst
  for (const [nid, wege] of fest) for (const w of wege) belegen(nid, w);
  // Schienen
  for (const n of schienen) {
    const y = schieneY.get(n.id), xs = [];
    for (const a of anschluss.get(n.id)) {
      const r = richtungVon(a.pin, a.tor), w = suche(n.id, a.tor, r < 0 ? -1 : r, (k) => +k.split(',')[1] === y && frei(k, n.id),
        { x0: a.pin[0], x1: a.pin[0], y0: y, y1: y });
      const weg = w ? [a.pin, ...w] : [a.pin, [a.pin[0], y]];
      ziehe(n, weg, w ? {} : { quer: true }); xs.push(weg[weg.length - 1][0]);
    }
    const l = [[Math.min(...xs), y], [Math.max(...xs), y]];
    if (l[0][0] !== l[1][0]) ziehe(n, l, { schiene: n.art });
  }
  // Übrige Netze als Baum
  for (const n of netze) {
    const l = anschluss.get(n.id); if (l.length < 2 || fest.has(n.id) || schienen.includes(n)) continue;
    // baum: Zellen der Leitungen dieses Netzes; grad: Leitungsenden je Zelle (durchlaufend zählt 2) – bei 3 ist dort schon ein Verbindungspunkt
    const baum = new Set(), punkte = [], grad = new Map();
    const eintragen = (w) => {
      for (let i = 1; i < w.length; i++) {
        const [a, b] = [w[i - 1], w[i]], dx = Math.sign(b[0] - a[0]), dy = Math.sign(b[1] - a[1]); if ((dx && dy) || (b[0] - a[0]) % R || (b[1] - a[1]) % R) continue;
        for (let x = a[0], y = a[1]; ; x += dx * R, y += dy * R) {
          const k = key(x, y), ende = (x === a[0] && y === a[1]) || (x === b[0] && y === b[1]);
          if (!baum.has(k)) { baum.add(k); punkte.push([x, y]); } grad.set(k, (grad.get(k) ?? 0) + (ende ? 1 : 2));
          if (x === b[0] && y === b[1]) break;
        }
      }
    };
    const pinZellen = new Set(l.map((a) => key(...a.pin)));
    const erster = l[0]; ziehe(n, [erster.pin, erster.tor]); eintragen([erster.pin, erster.tor]);
    const rest = l.slice(1);
    while (rest.length) {
      let best = 0, bd = Infinity;
      for (const [i, a] of rest.entries()) for (const p of punkte) { const d = Math.abs(p[0] - a.tor[0]) + Math.abs(p[1] - a.tor[1]); if (d < bd) { bd = d; best = i; } }
      const a = rest.splice(best, 1)[0], r = richtungVon(a.pin, a.tor);
      const schr = { x0: Math.min(...punkte.map((p) => p[0])), x1: Math.max(...punkte.map((p) => p[0])), y0: Math.min(...punkte.map((p) => p[1])), y1: Math.max(...punkte.map((p) => p[1])) };
      // Ziel: eine Zelle des Baums, aber kein Anschluss und kein Punkt, an dem schon drei Leitungen zusammenkommen (keine Kreuzung mit Punkt)
      const zielT = (k) => baum.has(k) && !pinZellen.has(k) && (grad.get(k) ?? 0) < 3 && frei(k, n.id);
      if (!gleich(a.pin, a.tor) && zielT(key(...a.tor))) { const weg = [a.pin, a.tor]; ziehe(n, weg); eintragen(weg); continue; }   // Tor liegt schon am Baum (Reihe)
      const w = gleich(a.pin, a.tor) ? null : suche(n.id, a.tor, r < 0 ? -1 : r, zielT, schr);
      if (w) { const weg = [a.pin, ...w]; ziehe(n, weg); eintragen(weg); continue; }
      // Kein Weg: alter Winkel zur nächsten Stelle, als „quer“ gekennzeichnet
      const ziel = punkte.reduce((b, p) => (Math.abs(p[0] - a.pin[0]) + Math.abs(p[1] - a.pin[1]) < Math.abs(b[0] - a.pin[0]) + Math.abs(b[1] - a.pin[1]) ? p : b), punkte[0]);
      const weg = winkel(a.pin, ziel, symbole.map(koerper)); ziehe(n, weg, { quer: true }); eintragen(weg);
    }
  }
  return aus;
}
// Ein gespeicherter Weg passt, wenn jeder Anschluss des Netzes auf ihm liegt
function wegPasst(wege, punkte) { return punkte.every((p) => wege.some((w) => w.some((q, i) => i > 0 && aufStrecke(p, w[i - 1], q)))); }
// Knotenpunkte: wo drei Strecken eines Netzes zusammenkommen oder eine Strecke auf einer anderen endet
export function knotenAus(leitungen) {
  const je = new Map(); for (const l of leitungen) { if (!je.has(l.netz)) je.set(l.netz, []); for (let i = 1; i < l.weg.length; i++) je.get(l.netz).push([l.weg[i - 1], l.weg[i]]); }
  const aus = [];
  for (const strecken of je.values()) {
    const enden = new Map(); for (const [a, b] of strecken) for (const p of [a, b]) { const k = `${p[0]},${p[1]}`; enden.set(k, (enden.get(k) ?? 0) + 1); }
    for (const [k, n] of enden) {
      const p = k.split(',').map(Number), mitten = strecken.filter(([a, b]) => !gleich(a, p) && !gleich(b, p) && aufStrecke(p, a, b)).length;
      if (n + 2 * mitten >= 3 && !aus.some((q) => gleich(q, p))) aus.push(p);
    }
  }
  return aus;
}

// ── Datenmodell ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// { version, symbole: [{ teil, kennzeichen, kennung, beleg, art, modell, typ, wert, x, y, drehung, gespeichert, pins: [{ name, x, y, netz }] }],
//   netze: [{ id, schluessel, punkte, pins, art, name? }], leitungen: [{ netz, schluessel, weg: [[x, y] …], quelle }], knoten: [[x, y] …], grenzen }
// opt.nurBenutzt (Vorbild Codex Micro): Module und ICs zeigen nur Pins, die mit einem anderen Teil verbunden sind; zweipolige Zeichen bleiben
export function schaltplanAus(a, katalog, ergebnisNetze = null, opt = {}) {
  const K = katalogKarte(katalog), netze = netzeAus(a, katalog, ergebnisNetze), sp = a.schaltplan ?? {}, lagen = sp.symbole ?? {};
  const netzVonPin = new Map(); for (const n of netze) for (const p of n.pins) netzVonPin.set(p, n.id);
  const netzNach = new Map(netze.map((n) => [n.id, n]));
  const benutzt = (teil, pin) => { const n = netzNach.get(netzVonPin.get(`${teil}.${pin}`)); return !!n && n.pins.some((p) => !p.startsWith(`${teil}.`)); };
  const eigene = Object.fromEntries(Object.entries(lagen).map(([k, v]) => [k, typeof v?.kennzeichen === 'string' ? v.kennzeichen : null]));
  const kz = kennzeichenVergeben(a, eigene);
  const symbole = (a.bauteile ?? []).map((b) => {
    // je Netz ein Pin: Pins, die das Board innen verbindet (G, 3V3), stehen nur einmal da
    const e = K.get(b.typ), alle = pinNamen(b, e, a), netzGesehen = new Set();
    const auswahl = opt.nurBenutzt && !form(b, e) ? alle.filter((p) => { if (!benutzt(b.id, p)) return false; const n = netzVonPin.get(`${b.id}.${p}`); if (netzGesehen.has(n)) return false; netzGesehen.add(n); return true; }) : alle;
    const f = symbolForm(b, e, auswahl.length ? auswahl : alle);
    const k = kz.get(b.id);
    return { teil: b.id, kennzeichen: k.kennzeichen, kennung: b.id, beleg: k.beleg, vergleich: zeichenBeleg(f.art, b.typ), art: f.art, modell: b.modell, typ: b.typ, name: b.name ?? e?.name ?? b.typ, wert: wertKurz({ ...b, werte: { ...(e?.werte ?? {}), ...(b.werte ?? {}) } }),
      form: f, x: 0, y: 0, drehung: 0, gespeichert: false };
  });
  erstlayout(symbole, netzVonPin, netze);
  for (const s of symbole) {
    const l = lagen[s.teil];
    if (l && Number.isFinite(l.x) && Number.isFinite(l.y)) { s.x = raster(l.x); s.y = raster(l.y); s.drehung = DREHUNGEN.includes(l.drehung) ? l.drehung : 0; s.gespeichert = true; }
  }
  return fertig({ version: VERSION, symbole, netze }, sp.leitungen ?? {});
}
// Pins, Leitungen und Knoten zu gesetzten Symbolen (auch nach dem Ziehen in der Oberfläche, ohne die Netze neu zu bilden)
export function fertig(m, gespeichert = m.gespeichert ?? {}) {
  const netzVonPin = new Map(); for (const n of m.netze) for (const p of n.pins) netzVonPin.set(p, n.id);
  for (const s of m.symbole) s.pins = pinsVon(s).flatMap((p) => [p, ...p.auch.map((x) => ({ ...p, name: x, zweit: true }))]).map((p) => ({ name: p.name, x: p.x, y: p.y, netz: netzVonPin.get(`${s.teil}.${p.name}`) ?? null, ...(p.zweit ? { zweit: true } : {}) }));
  // Gespeicherte Wege, die noch alle Anschlüsse treffen, gelten und belegen das Raster, bevor der Rest selbst verlegt wird
  const fest = new Map();
  for (const n of m.netze) {
    const eigen = gespeichert[n.schluessel], punkte = m.symbole.flatMap((s) => s.pins.filter((p) => p.netz === n.id && !p.zweit).map((p) => [p.x, p.y]));
    if (Array.isArray(eigen) && eigen.length && wegPasst(eigen, punkte)) fest.set(n.id, eigen);
  }
  const auto = routen(m.symbole, m.netze, fest), leitungen = [];
  for (const n of m.netze) {
    const eigen = gespeichert[n.schluessel];
    if (fest.has(n.id)) { for (const w of eigen) leitungen.push({ netz: n.id, schluessel: n.schluessel, weg: w, quelle: 'gespeichert' }); continue; }
    for (const l of auto.filter((x) => x.netz === n.id)) leitungen.push(Array.isArray(eigen) && eigen.length ? { ...l, veraltet: true } : l);
  }
  const xs = [], ys = [];
  for (const s of m.symbole) { const r = Math.max(s.form.breite, s.form.hoehe) / 2 + 10; xs.push(s.x - r - 40, s.x + r); ys.push(s.y - r - 24, s.y + r); }
  for (const l of leitungen) for (const [x, y] of l.weg) { xs.push(x); ys.push(y); }
  const grenzen = xs.length ? { x: Math.min(...xs) - 20, y: Math.min(...ys) - 20, breite: Math.max(...xs) - Math.min(...xs) + 40, hoehe: Math.max(...ys) - Math.min(...ys) + 40 } : { x: 0, y: 0, breite: 200, hoehe: 120 };
  return { ...m, gespeichert, leitungen, knoten: knotenAus(leitungen), grenzen };
}

// ── Bearbeiten (schreibt nur in aufbau.schaltplan, nie in Bauteile, Pins oder Leitungen) ───────────────────────────────────────────────────
function planVon(a) { a.schaltplan = { version: VERSION, symbole: {}, leitungen: {}, ...(a.schaltplan ?? {}) }; a.schaltplan.symbole ??= {}; a.schaltplan.leitungen ??= {}; return a.schaltplan; }
const GRENZE = 100000;
// lage: { x, y, drehung, kennzeichen? } oder null (zurück zur selbst gelegten Lage). Gibt den geänderten Aufbau zurück (dasselbe Objekt).
export function symbolSetzen(a, teil, lage) {
  if (!(a.bauteile ?? []).some((b) => b.id === teil)) throw fehler(`Kein Bauteil „${teil}“ im Aufbau.`, 404);
  const sp = planVon(a);
  if (lage === null) { delete sp.symbole[teil]; return a; }
  const alt = sp.symbole[teil] ?? {}, x = Number(lage?.x ?? alt.x), y = Number(lage?.y ?? alt.y), d = Number(lage?.drehung ?? alt.drehung ?? 0);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > GRENZE || Math.abs(y) > GRENZE) throw fehler('x und y: Zahlen im Plan (Raster 10).');
  if (!DREHUNGEN.includes(d)) throw fehler('drehung: 0, 90, 180 oder 270.');
  const neu = { x: raster(x), y: raster(y), drehung: d };
  const k = lage?.kennzeichen !== undefined ? lage.kennzeichen : alt.kennzeichen;
  if (k !== undefined && k !== null && k !== '') { if (!/^-?[A-Z]{1,3}\d{1,4}$/.test(String(k))) throw fehler('kennzeichen: Buchstaben und Nummer wie -R1 oder S2.'); neu.kennzeichen = String(k); }
  sp.symbole[teil] = neu;
  return a;
}
// weg: [[x, y] …] (ein Zug) oder [[[x, y] …], …] (mehrere Züge) oder null (selbst verlegen). netz: Schlüssel oder, mit katalog, die Kennung N1 ….
export function leitungsWeg(a, netz, weg, katalog = null) {
  let schluessel = String(netz ?? '');
  if (katalog) {
    const n = netzeAus(a, katalog).find((x) => x.id === schluessel || x.schluessel === schluessel);
    if (!n) throw fehler(`Kein Netz „${schluessel}“ im Aufbau.`, 404);
    schluessel = n.schluessel;
  }
  if (!schluessel) throw fehler('netz: Schlüssel oder Kennung des Netzes.');
  const sp = planVon(a);
  if (weg === null) { delete sp.leitungen[schluessel]; return a; }
  const zuege = Array.isArray(weg?.[0]?.[0]) ? weg : [weg];
  const gut = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= GRENZE);
  if (!zuege.length || zuege.length > 100 || zuege.some((z) => !Array.isArray(z) || z.length < 2 || z.length > 500 || !z.every(gut))) throw fehler('weg: Punkte [x, y] (mindestens zwei, im Raster 10).');
  sp.leitungen[schluessel] = zuege.map((z) => z.map(([x, y]) => [raster(x), raster(y)]));
  return a;
}

// ── Steckplan ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Je Bauteil und Pin: Loch, Streifen, Netz und die Steckbrücken an diesem Streifen mit Farbe. Dazu jede Steckbrücke und die Belegung der Löcher,
// mit Prüfungen wie im Steckplan „Codex Micro“: Loch doppelt belegt, Pin steckt nicht, Netz mit nur einem Anschluss.
export function steckplanAus(a, katalog, modell = null) {
  const K = katalogKarte(katalog), T = new Map((a.traeger ?? []).map((t) => [t.id, t])), m = modell ?? schaltplanAus(a, katalog);
  const netzVon = new Map(); for (const n of m.netze) for (const p of n.punkte) netzVon.set(p, n.id);
  const kz = new Map(m.symbole.map((s) => [s.teil, s.kennzeichen ?? s.kennung]));
  const strKey = (ref) => { const s = String(ref ?? ''), i = s.indexOf(':'), t = i > 0 && T.get(s.slice(0, i)); return t ? streifen(t, s.slice(i + 1)) ?? s : s; };
  const strName = (ref) => { const s = String(ref ?? ''), i = s.indexOf(':'), t = i > 0 && T.get(s.slice(0, i)); return t ? streifenName(t, s.slice(i + 1)) : ''; };
  const leit = (a.leitungen ?? []).map((l) => ({ id: l.id, von: l.von, nach: l.nach, seite: l.seite === 'unten' ? 'unten' : 'oben', vonStreifen: strName(l.von), nachStreifen: strName(l.nach), ...farbeAngabe(l.farbe ?? 'rot'),
    laenge_mm: Number.isFinite(l.laenge_mm) ? l.laenge_mm : null, netz: netzVon.get(l.von) ?? null }));
  // Was eine Steckbrücke verbindet (wie die Spalte „Verbindung“ im Steckplan „Codex Micro“): die Pins im Streifen jedes Endes
  const amStreifen = new Map();
  for (const b of a.bauteile ?? []) for (const [p, r] of Object.entries(b.pins ?? {})) if (typeof r === 'string' && r.includes(':')) {
    const k = strKey(r); if (!amStreifen.has(k)) amStreifen.set(k, []); amStreifen.get(k).push(`${b.id}.${p}`);
  }
  const pinsAm = (r) => { const s = String(r ?? ''); return s.includes(':') ? amStreifen.get(strKey(s)) ?? [] : s ? [s] : []; };
  for (const l of leit) { l.vonPins = pinsAm(l.von); l.nachPins = pinsAm(l.nach); }
  const zeilen = [], belegung = new Map(), pruefungen = [];
  for (const b of a.bauteile ?? []) {
    const e = K.get(b.typ), titel = new Map((e?.pins ?? []).map((q) => [String(q.name), q.titel ?? '']));
    for (const p of pinNamen(b, e, a)) {
      const ref = `${b.id}.${p}`, loch = typeof b.pins?.[p] === 'string' && b.pins[p].includes(':') ? b.pins[p] : null, key = loch ? strKey(loch) : null;
      if (loch) { if (!belegung.has(loch)) belegung.set(loch, []); belegung.get(loch).push(ref); }
      const an = leit.filter((l) => [l.von, l.nach].some((r) => r === ref || (key && String(r).includes(':') && strKey(r) === key)));
      zeilen.push({ teil: b.id, kennzeichen: kz.get(b.id) ?? b.id, typ: b.typ, name: b.name ?? e?.name ?? b.typ, pin: p, pinTitel: titel.get(p) || '', loch, streifen: loch ? strName(loch) : '',
        netz: netzVon.get(ref) ?? null, leitungen: an.map((l) => ({ id: l.id, seite: l.seite, farbe: l.farbe, name: l.name, kurz: l.kurz, kurzBeleg: l.kurzBeleg })) });
      if (!loch && !an.length) pruefungen.push({ stufe: 'hinweis', teil: b.id, text: `${ref} steckt in keinem Loch und hat keine Leitung.` });
    }
  }
  for (const [loch, wer] of belegung) if (wer.length > 1) pruefungen.push({ stufe: 'hinweis', loch, text: `${loch} ist doppelt belegt: ${wer.join(', ')} (zwei Pins im selben Loch sind verbunden).` });
  for (const n of m.netze) if (n.pins.length === 1 && zeilen.some((z) => `${z.teil}.${z.pin}` === n.pins[0] && z.loch)) pruefungen.push({ stufe: 'warnung', netz: n.id, text: `${n.pins[0]} hat keine Verbindung zu einem anderen Anschluss.` });
  return { zeilen, leitungen: leit, belegung: [...belegung].map(([loch, wer]) => ({ loch, streifen: strName(loch), wer })), pruefungen,
    belege: { farbe: FARBE_BELEG, kurzzeichen: KURZ_BELEG } };
}
export const _intern = { tief, erstlayout, symbolForm, pinNamen };

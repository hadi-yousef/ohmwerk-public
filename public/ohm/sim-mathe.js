// Reine Mathematik und Physik der Simulationsdarstellung.
// Ohne three.js und ohne DOM, läuft im Browser und in Node (tests/sim-mathe.test.mjs).
import { lochLokal, streifen } from './raster.js';

// ── SI-Formatierung und Eingabe nach kern/VERTRAG.md Abschnitt 5.4 ───────────────────────────────────────────────────────────────
const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
const OHNE_SI = new Set(['dB', '°', '%']);

export function si(x, e = '', stellen = 3) {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  if (OHNE_SI.has(e)) return zahlText(x, stellen, e);
  if (x === 0) return `0 ${e}`.trim();
  if (Math.abs(x) < 1e-15) return `0 ${e}`.trim();
  if (e === 'mm') return `${String(Math.round(x * 10) / 10).replace('.', ',')} mm`;
  const [f, p] = SI.find(([g]) => Math.abs(x) >= g * 0.9995) ?? SI[SI.length - 1];
  const zahl = Number((x / f).toPrecision(stellen));
  return `${String(zahl).replace('.', ',').replace('-', '−')} ${p}${e}`.trim();
}

// Stellen für Achsenmarken: so viele, dass jede Marke ihren Wert genau zeigt (12,5 ms statt „13 ms“ bei 2,5 ms Abstand).
// Letzte geltende Stelle des Markenabstands bis zur ersten Stelle der größten Marke; Abstand aus aufeinanderfolgenden Marken.
export function achsStellen(marken) {
  const w = (marken ?? []).filter(Number.isFinite);
  if (w.length < 2) return 3;
  let schritt = Infinity;
  for (let i = 1; i < w.length; i++) { const d = Math.abs(w[i] - w[i - 1]); if (d > 0 && d < schritt) schritt = d; }
  const max = Math.max(...w.map(Math.abs));
  if (!Number.isFinite(schritt) || !(max > 0)) return 3;
  const ganz = (x) => Math.abs(x - Math.round(x)) <= 1e-6 * Math.max(1, Math.abs(x));
  let k = -Math.floor(Math.log10(schritt));
  while (k < 15 && !ganz(schritt * 10 ** k)) k++;
  while (k > -15 && ganz(schritt * 10 ** (k - 1))) k--;
  return Math.min(6, Math.max(1, Math.floor(Math.log10(max) + 1e-9) + k + 1));
}

// Ausgabeschritt zur Dauer: etwa „punkte“ Ausgabepunkte, abgerundet auf 1, 2 oder 5 · 10^n (20 ms → 50 µs wie die Vorgabe, 10 s → 20 ms).
// Der Kern rechnet innen mit eigener Schrittweite nach dem Fehler; der Ausgabeschritt bestimmt nur, wie viele Punkte zurückkommen.
export function ausgabeSchritt(tStop, punkte = 400) {
  if (!(tStop > 0) || !(punkte > 0)) return null;
  const roh = tStop / punkte, e = 10 ** Math.floor(Math.log10(roh) + 1e-12), m = roh / e;
  return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * e;
}

export function zahlText(x, stellen = 3, e = '') {
  if (x === null || x === undefined || !Number.isFinite(x)) return '–';
  if (Object.is(x, -0) || Math.abs(x) < 1e-12) x = 0;
  const z = Number(x.toPrecision(stellen));
  const txt = String(z).replace('.', ',').replace('-', '−');
  return e ? (e === '°' ? `${txt}°` : `${txt} ${e}`) : txt;
}

const VORSATZ = { G: 1e9, M: 1e6, k: 1e3, m: 1e-3, u: 1e-6, µ: 1e-6, μ: 1e-6, n: 1e-9, p: 1e-12 };
export function siEingabe(roh) {
  if (typeof roh === 'number') return Number.isFinite(roh) ? roh : null;
  const t = String(roh ?? '').trim().replace(/−/g, '-').replace(/,/g, '.');
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([GMkmuµμnp]?)(?:[sAVΩFHHzW]+)?$/i.exec(t);
  if (!m) return null;
  const basis = Number(m[1]);
  if (!Number.isFinite(basis)) return null;
  const p = m[2] === 'K' ? 'k' : m[2];
  return basis * (VORSATZ[p] ?? 1);
}

// ── Paul Tol „BuRd“ (SRON, 9 Stützpunkte + Fehlwert #FFEE99) ─────────────────────────────────────────────────────────────────────
// Quelle: docs/rechenwerk/RECHERCHE-DARSTELLUNG.md Abschnitt 2.2
export const BURD_STOPS = ['#2166AC', '#4393C3', '#92C5DE', '#D1E5F0', '#F7F7F7', '#FDDBC7', '#F4A582', '#D6604D', '#B2182B'];
export const BURD_FEHLWERT = '#FFEE99';
export const BURD_KONTUR = '#2a2140';

const HEX_RGB = BURD_STOPS.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);

export function potentialFarbe(u, uMax, bestimmt = true) {
  if (!bestimmt || u === null || u === undefined || !Number.isFinite(u)) {
    return { r: 255, g: 238, b: 153, hex: 0xffee99, css: BURD_FEHLWERT, t: null, bestimmt: false, gesaettigt: false };
  }
  const skala = Number.isFinite(uMax) && uMax > 1e-12 ? Math.abs(uMax) : 0;
  let t = 0.5, gesaettigt = false;
  if (skala > 0) {
    const norm = u / skala;
    gesaettigt = Math.abs(norm) > 1 + 1e-9;
    t = 0.5 + 0.5 * Math.max(-1, Math.min(1, norm));
  }
  const pos = t * (HEX_RGB.length - 1);
  const k = Math.min(HEX_RGB.length - 2, Math.max(0, Math.floor(pos)));
  const f = pos - k;
  const a = HEX_RGB[k], b = HEX_RGB[k + 1];
  const r = Math.round(a[0] + (b[0] - a[0]) * f);
  const g = Math.round(a[1] + (b[1] - a[1]) * f);
  const bl = Math.round(a[2] + (b[2] - a[2]) * f);
  return { r, g, b: bl, hex: (r << 16) | (g << 8) | bl, css: `rgb(${r},${g},${bl})`, t, bestimmt: true, gesaettigt };
}

export function potentialSkala(netze = []) {
  let min = 0, max = 0, hatBestimmt = false, hatUnbestimmt = false;
  for (const n of netze) {
    if (!n || n.bestimmt === false || n.spannung === null || !Number.isFinite(n.spannung)) { hatUnbestimmt = true; continue; }
    hatBestimmt = true;
    if (n.spannung < min) min = n.spannung;
    if (n.spannung > max) max = n.spannung;
  }
  const uMax = Math.max(Math.abs(min), Math.abs(max));
  const mitNegativ = min < -1e-6;
  const stops = mitNegativ ? BURD_STOPS : BURD_STOPS.slice(4);
  return {
    uMax, min, max, hatBestimmt, hatUnbestimmt, mitNegativ,
    gradientCss: `linear-gradient(90deg, ${stops.join(', ')})`,
    minWert: mitNegativ ? -uMax : 0,
    midWert: mitNegativ ? 0 : uMax / 2,
    maxWert: uMax,
    minText: si(mitNegativ ? -uMax : 0, 'V'),
    midText: si(mitNegativ ? 0 : uMax / 2, 'V'),
    maxText: si(uMax, 'V'),
  };
}

// ── Stromfluss-Tempo: logarithmisch gestaucht mit Nyquist-Deckel gegen Stroboskop-Effekt ──────────────────────────────────────────
// Quelle: docs/rechenwerk/RECHERCHE-DARSTELLUNG.md Abschnitt 1.3
export const STROM_I_MIN = 1e-6;        // 1 µA Totzone (unterdrückt gmin-Kriechströme, bewegt keinen Punkt)
export const STROM_I_0 = 1e-4;          // 0,1 mA Stützpunkt der logarithmischen Stauchung
export const STROM_I_SAT = 0.1;         // 100 mA Sättigungsgrenze
export const STROM_ABSTAND_MM = 6;      // Punktabstand Δs auf Leitern in mm
export const STROM_DT_MAX = 0.05;       // maximale geklammerte Bildzeit Δt_max = 50 ms
export const STROM_V_MAX = 48;          // mm/s (< Δs / (2 · Δt_max) = 60 mm/s gegen Aliasing)

export function stromTempo(i, {
  iMin = STROM_I_MIN,
  i0 = STROM_I_0,
  iSat = STROM_I_SAT,
  vMax = STROM_V_MAX,
} = {}) {
  if (i === null || i === undefined || !Number.isFinite(i)) return 0;
  const abs = Math.abs(i);
  if (abs < iMin) return 0;
  const anteil = Math.min(1, Math.log1p(abs / i0) / Math.log1p(iSat / i0));
  return Math.sign(i) * vMax * anteil;
}

// ── 1D-Kirchhoff-Bilanz (KCL) entlang belegter Steckbrett-Streifen, Schienen und Streifenraster ──────────────────────────────────
// Quelle: docs/rechenwerk/RECHERCHE-DARSTELLUNG.md Abschnitt 1.1 Punkt 3
const ZWEIPOL_PASSIV = new Set(['widerstand', 'led', 'diode', 'zenerdiode', 'kondensator', 'elko', 'spule', 'schalter', 'lampe', 'sicherung']);
const ZWEIPOL_QUELLE = new Set(['spannungsquelle', 'stromquelle']);

export function lochStromZufluss(aufbau, stroeme = {}) {
  const zufluss = new Map();
  const dazu = (ref, i) => {
    if (typeof ref !== 'string' || !ref.includes(':') || !Number.isFinite(i)) return;
    zufluss.set(ref, (zufluss.get(ref) ?? 0) + i);
  };

  for (const l of aufbau?.leitungen ?? []) {
    const i = stroeme[l.id];
    if (!Number.isFinite(i)) continue;
    // I(L1) fließt von → nach: am Start aus dem Streifen hinaus (−I), am Ziel in den Streifen hinein (+I)
    dazu(l.von, -i);
    dazu(l.nach, +i);
  }

  for (const b of aufbau?.bauteile ?? []) {
    const pins = Object.entries(b.pins ?? {}).filter(([, ref]) => typeof ref === 'string' && ref.includes(':'));
    if (!pins.length) continue;

    let perPin = false;
    for (const [pin, ref] of pins) {
      const k = `${b.id}.${pin}`;
      if (Number.isFinite(stroeme[k])) {
        // Konvention VERTRAG.md 5.3 & RECHENWERK.md 7: Pin-Strom ist in den Pin hinein positiv → aus dem Streifen hinaus negativ
        dazu(ref, -stroeme[k]);
        perPin = true;
      }
    }
    if (perPin) continue;

    const i = stroeme[b.id];
    if (!Number.isFinite(i)) continue;

    if (ZWEIPOL_QUELLE.has(b.modell)) {
      // Quellenstrom fließt laut VERTRAG.md 5.1 aus „+“ heraus in den Streifen (+I) und in „−“ zurück (−I)
      dazu(b.pins['+'], +i);
      dazu(b.pins['-'], -i);
    } else if (ZWEIPOL_PASSIV.has(b.modell)) {
      const [pA, pB] = b.modell === 'diode' || b.modell === 'led' || b.modell === 'zenerdiode' ? ['A', 'K']
        : b.modell === 'elko' ? ['+', '-']
          : ['1', '2'];
      dazu(b.pins[pA] ?? pins[0]?.[1], -i);
      dazu(b.pins[pB] ?? pins[1]?.[1], +i);
    } else if (b.modell === 'taster') {
      const traegerMap = new Map((aufbau?.traeger ?? []).map((t) => [t.id, t]));
      const stripVon = (ref) => {
        if (!ref?.includes(':')) return null;
        const [tid, l] = ref.split(':');
        const tr = traegerMap.get(tid);
        return tr ? streifen(tr, l) : ref;
      };
      const a = ['1', '2'].map((p) => b.pins[p]).find(Boolean);
      const c = ['3', '4'].map((p) => b.pins[p]).find((r) => r && stripVon(r) !== stripVon(a));
      if (a && c) { dazu(a, -i); dazu(c, +i); }
    } else if (b.modell === 'umschalter') {
      const aktiv = b.zustand === 'b' ? 'B' : 'A';
      if (b.pins.C && b.pins[aktiv]) { dazu(b.pins.C, -i); dazu(b.pins[aktiv], +i); }
    }
  }
  return zufluss;
}

export function streifenStroeme(aufbau, stroeme = {}) {
  const zufluss = lochStromZufluss(aufbau, stroeme);
  const ergebnis = [];
  for (const t of aufbau?.traeger ?? []) {
    const gruppen = new Map();
    for (const [ref, izu] of zufluss) {
      const idx = ref.indexOf(':');
      if (idx <= 0 || ref.slice(0, idx) !== t.id) continue;
      const loch = ref.slice(idx + 1);
      const sk = streifen(t, loch);
      if (!sk) continue;
      const pos = lochLokal(t, loch);
      if (!pos) continue;
      if (!gruppen.has(sk)) gruppen.set(sk, []);
      gruppen.get(sk).push({ loch, ref, izu, pos });
    }
    const istSchieneOderZeile = (sk) => /\|[+-][aj]\d+$/.test(sk) || /\|r\d+\|/.test(sk);
    for (const [sk, liste] of gruppen) {
      if (liste.length < 2) continue;
      const entlangX = istSchieneOderZeile(sk);
      liste.sort((a, b) => (entlangX ? a.pos.x - b.pos.x : a.pos.z - b.pos.z));
      let lauf = 0;
      for (let k = 0; k + 1 < liste.length; k++) {
        lauf += liste[k].izu;
        ergebnis.push({
          traegerId: t.id,
          streifenKey: sk,
          von: liste[k].ref,
          nach: liste[k + 1].ref,
          vonLoch: liste[k].loch,
          nachLoch: liste[k + 1].loch,
          strom: Math.abs(lauf) < 1e-15 ? 0 : lauf,
        });
      }
    }
  }
  return ergebnis;
}

// Rechnet ein Gleichstrom-/Arbeitspunkt-Ergebnis (VERTRAG.md 5) in dasselbe Strom-Wörterbuch wie tran.stroeme um
export function stroemeAusErgebnis(ergebnis) {
  const out = {};
  if (!ergebnis) return out;
  for (const l of ergebnis.leitungen ?? []) {
    if (l.id && Number.isFinite(l.strom)) out[l.id] = l.strom;
  }
  for (const b of ergebnis.bauteile ?? []) {
    const G = Object.fromEntries((b.groessen ?? []).map((g) => [g.name, g.wert]));
    if (Number.isFinite(G.I)) out[b.id] = G.I;
    for (const [k, v] of Object.entries(G)) {
      if (/^I_/.test(k) && Number.isFinite(v)) out[`${b.id}.${k.slice(2)}`] = v;
    }
    if (b.modell === 'npn' || b.modell === 'pnp') {
      if (Number.isFinite(G.I_B)) out[`${b.id}.B`] = G.I_B;
      if (Number.isFinite(G.I_C)) out[`${b.id}.C`] = G.I_C;
      if (Number.isFinite(G.I_E)) out[`${b.id}.E`] = G.I_E;
    } else if (b.modell === 'nmos' || b.modell === 'pmos') {
      out[`${b.id}.G`] = 0;
      if (Number.isFinite(G.I_D)) { out[`${b.id}.D`] = G.I_D; out[`${b.id}.S`] = -G.I_D; }
    }
  }
  return out;
}

// ── Zeitreihen: Interpolation und zeitgewichtete Trapezregel bei ungleichen Schritten ──────────────────────────────────────────────
export function interpoliereWert(zeit, werte, t) {
  const n = zeit?.length ?? 0;
  if (!n || !werte || werte.length !== n || !Number.isFinite(t)) return null;
  if (t <= zeit[0]) return werte[0] ?? null;
  if (t >= zeit[n - 1]) return werte[n - 1] ?? null;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (zeit[mid] <= t) lo = mid; else hi = mid;
  }
  const y0 = werte[lo], y1 = werte[hi];
  if (y0 === null || y0 === undefined || !Number.isFinite(y0)) return null;
  if (y1 === null || y1 === undefined || !Number.isFinite(y1)) return y0;
  const dt = zeit[hi] - zeit[lo];
  if (dt <= 0) return y0;
  return y0 + (y1 - y0) * ((t - zeit[lo]) / dt);
}

export function zeitreiheKennwerte(zeit, werte, tVon = null, tBis = null) {
  const n = zeit?.length ?? 0;
  if (n < 2 || !werte || werte.length !== n) return null;
  const a = tVon === null || !Number.isFinite(tVon) ? zeit[0] : Math.max(zeit[0], tVon);
  const b = tBis === null || !Number.isFinite(tBis) ? zeit[n - 1] : Math.min(zeit[n - 1], tBis);
  if (b <= a) return null;

  // Stützstellen im Fenster [a, b] inklusive exakt interpolierter Ränder
  const ts = [a], ys = [interpoliereWert(zeit, werte, a)];
  for (let i = 0; i < n; i++) {
    if (zeit[i] > a && zeit[i] < b) { ts.push(zeit[i]); ys.push(werte[i]); }
  }
  ts.push(b); ys.push(interpoliereWert(zeit, werte, b));

  let sumArea = 0, sumSqArea = 0, sumDt = 0;
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < ts.length; i++) {
    const y = ys[i];
    if (y !== null && Number.isFinite(y)) {
      if (y < min) min = y;
      if (y > max) max = y;
    }
    if (i === 0) continue;
    const y0 = ys[i - 1], y1 = ys[i], dt = ts[i] - ts[i - 1];
    if (dt <= 0 || !Number.isFinite(y0) || !Number.isFinite(y1)) continue;
    sumArea += 0.5 * (y0 + y1) * dt;
    sumSqArea += 0.5 * (y0 * y0 + y1 * y1) * dt;
    sumDt += dt;
  }
  if (sumDt <= 0 || !Number.isFinite(min)) return null;

  const mittel = sumArea / sumDt;
  const effektiv = Math.sqrt(Math.max(0, sumSqArea / sumDt));
  const ss = max - min;

  // Frequenz aus steigenden Schwellendurchgängen mit 2 % Hysterese (mindestens 2 volle Perioden)
  let frequenz = null;
  if (ss > 1e-12) {
    const schwelle = 0.5 * (min + max), hyst = 0.02 * ss;
    const kreuze = [];
    let zustand = ys[0] >= schwelle ? 1 : -1;
    for (let i = 1; i < ts.length; i++) {
      const y0 = ys[i - 1], y1 = ys[i];
      if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
      if (zustand < 0 && y1 >= schwelle + hyst) {
        const ziel = schwelle + hyst;
        const frac = y1 !== y0 ? (ziel - y0) / (y1 - y0) : 0;
        kreuze.push(ts[i - 1] + Math.max(0, Math.min(1, frac)) * (ts[i] - ts[i - 1]));
        zustand = 1;
      } else if (zustand > 0 && y1 <= schwelle - hyst) {
        zustand = -1;
      }
    }
    if (kreuze.length >= 3) {
      const gesamtT = kreuze.at(-1) - kreuze[0];
      if (gesamtT > 0) frequenz = (kreuze.length - 1) / gesamtT;
    }
  }
  return { mittel, effektiv, min, max, ss, frequenz, dauer: sumDt };
}

// ── Bode-Berechnungen: dB, Phase entfalten, −3-dB-Grenzfrequenz, 0-dB-Phasenreserve ──────────────────────────────────────────────
export function dbVonBetrag(betraege = []) {
  return betraege.map((b) => (b !== null && Number.isFinite(b) && b > 0 ? 20 * Math.log10(b) : null));
}

export function phaseEntfalten(phasenGrad = []) {
  if (!phasenGrad.length) return [];
  const aus = [phasenGrad[0]];
  let versatz = 0;
  for (let i = 1; i < phasenGrad.length; i++) {
    const prev = phasenGrad[i - 1], curr = phasenGrad[i];
    if (!Number.isFinite(curr) || !Number.isFinite(prev)) { aus.push(curr ?? null); continue; }
    let d = curr - prev;
    while (d > 180) { versatz -= 360; d -= 360; }
    while (d < -180) { versatz += 360; d += 360; }
    aus.push(curr + versatz);
  }
  return aus;
}

export function grenzfrequenzen3dB(frequenz = [], db = [], phasenGrad = null) {
  const gueltig = db.filter((v) => v !== null && Number.isFinite(v));
  if (frequenz.length < 2 || gueltig.length < 2) return null;
  const passbandMaxDb = Math.max(...gueltig);
  const zielDb = passbandMaxDb + 10 * Math.log10(0.5);   // ≈ −3,0103 dB unter Durchlass-Maximum
  const schnitte = [];

  for (let i = 0; i + 1 < frequenz.length; i++) {
    const f0 = frequenz[i], f1 = frequenz[i + 1], y0 = db[i], y1 = db[i + 1];
    if (!(f0 > 0) || !(f1 > 0) || !Number.isFinite(y0) || !Number.isFinite(y1)) continue;
    const d0 = y0 - zielDb, d1 = y1 - zielDb;
    if (d0 === 0 && (!schnitte.length || Math.abs(schnitte.at(-1).f - f0) > 1e-12 * f0)) {
      schnitte.push({ f: f0, db: zielDb, phase: phasenGrad?.[i] ?? null });
    } else if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0) || (d1 === 0 && i + 2 === frequenz.length)) {
      const a = y1 !== y0 ? (zielDb - y0) / (y1 - y0) : 0;
      const lf = Math.log10(f0) + a * (Math.log10(f1) - Math.log10(f0));
      const p0 = phasenGrad?.[i], p1 = phasenGrad?.[i + 1];
      const phase = Number.isFinite(p0) && Number.isFinite(p1) ? p0 + a * (p1 - p0) : null;
      schnitte.push({ f: 10 ** lf, db: zielDb, phase });
    }
  }
  const bandbreite = schnitte.length === 2 ? Math.abs(schnitte[1].f - schnitte[0].f) : null;
  return { passbandMaxDb, zielDb, schnitte, bandbreite };
}

export function phasenreserve(frequenz = [], db = [], phasenGrad = []) {
  for (let i = 0; i + 1 < frequenz.length; i++) {
    const f0 = frequenz[i], f1 = frequenz[i + 1], y0 = db[i], y1 = db[i + 1];
    if (!(f0 > 0) || !(f1 > 0) || !Number.isFinite(y0) || !Number.isFinite(y1)) continue;
    if (y0 >= 0 && y1 < 0) {
      const a = (0 - y0) / (y1 - y0);
      const fT = 10 ** (Math.log10(f0) + a * (Math.log10(f1) - Math.log10(f0)));
      const p0 = phasenGrad[i], p1 = phasenGrad[i + 1];
      const phase = Number.isFinite(p0) && Number.isFinite(p1) ? p0 + a * (p1 - p0) : null;
      return { fT, phase, reserveGrad: phase !== null ? 180 + phase : null };
    }
  }
  return null;
}

// ── Min-Max-Einhüllende für sehr lange Kurven (> Schwellwert) ───────────────────────────────────────────────────────────────────
export function minMaxAusduennen(x, ys, maxSpalten = 4000) {
  const n = x?.length ?? 0;
  if (n <= maxSpalten * 2) return [x, ...ys];
  const schritt = n / maxSpalten;
  const neuX = [], neuYs = ys.map(() => []);
  for (let s = 0; s < maxSpalten; s++) {
    const von = Math.floor(s * schritt), bis = Math.min(n, Math.floor((s + 1) * schritt));
    if (von >= bis) continue;
    // Ersten Index, Min und Max je Spalte je nach erstem Kanal bzw. gemeinsam behalten
    const idx = new Set([von, bis - 1]);
    for (const y of ys) {
      let iMin = von, iMax = von, vMin = Infinity, vMax = -Infinity;
      for (let i = von; i < bis; i++) {
        const v = y[i]; if (!Number.isFinite(v)) continue;
        if (v < vMin) { vMin = v; iMin = i; }
        if (v > vMax) { vMax = v; iMax = i; }
      }
      if (Number.isFinite(vMin)) idx.add(iMin);
      if (Number.isFinite(vMax)) idx.add(iMax);
    }
    for (const i of [...idx].sort((a, b) => a - b)) {
      neuX.push(x[i]);
      ys.forEach((y, k) => neuYs[k].push(y[i]));
    }
  }
  return [neuX, ...neuYs];
}

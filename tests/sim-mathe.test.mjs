// Reine Prüfungen für Mathematik, Physik, Farbskala, Stromfluss-KCL und Bode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  achsStellen,
  ausgabeSchritt,
  BURD_FEHLWERT,
  STROM_ABSTAND_MM,
  STROM_DT_MAX,
  STROM_I_MIN,
  STROM_V_MAX,
  dbVonBetrag,
  grenzfrequenzen3dB,
  interpoliereWert,
  lochStromZufluss,
  minMaxAusduennen,
  phaseEntfalten,
  phasenreserve,
  potentialFarbe,
  potentialSkala,
  si,
  siEingabe,
  streifenStroeme,
  stroemeAusErgebnis,
  stromTempo,
  zahlText,
  zeitreiheKennwerte,
} from '../public/ohm/sim-mathe.js';
import { normalisiereErgebnis, simulieren, standardAnalyse } from '../public/ohm/simulation.js';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = (name) => JSON.parse(readFileSync(join(wurzel, 'tests', 'fixtures', name), 'utf8'));

test('SI-Formatierung und Eingabe nach VERTRAG.md 5.4', () => {
  assert.equal(si(0, 'V'), '0 V');
  assert.equal(si(0.0047, 's'), '4,7 ms');
  assert.equal(si(-2.05, 'V'), '−2,05 V');
  assert.equal(si(1591.549, 'Hz'), '1,59 kHz');
  assert.equal(zahlText(-90, 3, '°'), '−90°');
  assert.equal(zahlText(0, 3, 'dB'), '0 dB');

  assert.ok(Math.abs(siEingabe('4,7m') - 0.0047) < 1e-12);
  assert.ok(Math.abs(siEingabe('1,59 kHz') - 1590) < 1e-9);
  assert.ok(Math.abs(siEingabe('100nF') - 1e-7) < 1e-15);
  assert.ok(Math.abs(siEingabe('−2,5 µs') - -2.5e-6) < 1e-12);
  assert.equal(siEingabe('unsinn'), null);
});

test('Achsenmarken zeigen ihren Wert genau: 12,5 ms statt „13 ms“ (gefunden am 16.12.2026 in der echten Ansicht)', () => {
  const text = (m, e) => { const n = achsStellen(m); return m.map((v) => si(v, e, n)); };
  assert.deepEqual(text([0, 0.0025, 0.005, 0.0075, 0.01, 0.0125, 0.015, 0.0175, 0.02], 's'),
    ['0 s', '2,5 ms', '5 ms', '7,5 ms', '10 ms', '12,5 ms', '15 ms', '17,5 ms', '20 ms']);
  assert.deepEqual(text([10.25, 10.5, 10.75, 11], 'V'), ['10,25 V', '10,5 V', '10,75 V', '11 V']);
  assert.deepEqual(text([0.01, 0.015, 0.02, 0.025], 'A'), ['10 mA', '15 mA', '20 mA', '25 mA']);
  assert.deepEqual(text([0.1 + 0.2, 0.4, 0.5], 'V'), ['300 mV', '400 mV', '500 mV']);
  // Jede Beschriftung liest sich wieder als genau ihr Wert
  for (const m of [[0, 0.0025, 0.0125, 0.0175], [1.25e-3, 1.5e-3, 1.75e-3], [-2, -1, 0, 1, 2]]) {
    const n = achsStellen(m);
    for (const v of m) assert.ok(Math.abs(siEingabe(si(v, '', n)) - v) <= 1e-12 + 1e-9 * Math.abs(v), `${v} → ${si(v, '', n)}`);
  }
});

test('Ausgabeschritt folgt der Dauer: etwa 400 Punkte, abgerundet auf 1-2-5 (20 ms → 50 µs wie die Vorgabe)', () => {
  const nah = (a, b) => Math.abs(a - b) <= 1e-12 * Math.abs(b);
  assert.ok(nah(ausgabeSchritt(0.02), 5e-5));
  assert.ok(nah(ausgabeSchritt(10), 0.02));        // NE555 mit 2,08 s Periode: 500 Punkte statt 200 000
  assert.ok(nah(ausgabeSchritt(1e-3), 2e-6));
  assert.ok(nah(ausgabeSchritt(0.3), 5e-4));
  for (const t of [1e-6, 3.3e-4, 0.02, 1, 7.5, 60]) {
    const n = t / ausgabeSchritt(t);
    assert.ok(n >= 400 - 1e-9 && n <= 1000 + 1e-9, `${t} s → ${n} Punkte`);
  }
  assert.equal(ausgabeSchritt(0), null);
});

test('Paul Tol BuRd Potentialfarben: 0 V neutral #F7F7F7, Enden #2166AC / #B2182B, offen #FFEE99', () => {
  const nullV = potentialFarbe(0, 9, true);
  assert.deepEqual([nullV.r, nullV.g, nullV.b], [247, 247, 247]);
  assert.equal(nullV.hex, 0xf7f7f7);

  const plusMax = potentialFarbe(9, 9, true);
  assert.equal(plusMax.hex, 0xb2182b);

  const minusMax = potentialFarbe(-9, 9, true);
  assert.equal(minusMax.hex, 0x2166ac);

  const gesaettigt = potentialFarbe(15, 9, true);
  assert.equal(gesaettigt.hex, 0xb2182b);
  assert.equal(gesaettigt.gesaettigt, true);

  const offen = potentialFarbe(null, 9, false);
  assert.equal(offen.css, BURD_FEHLWERT);
  assert.equal(offen.hex, 0xffee99);

  // Positive Skala zeigt nur obere Hälfte ab 0 V; gemischte zeigt −uMax .. +uMax
  const skPos = potentialSkala([{ spannung: 0, bestimmt: true }, { spannung: 9, bestimmt: true }]);
  assert.equal(skPos.mitNegativ, false);
  assert.equal(skPos.minWert, 0);
  assert.equal(skPos.maxWert, 9);

  const skGemischt = potentialSkala([{ spannung: -5, bestimmt: true }, { spannung: 3, bestimmt: true }]);
  assert.equal(skGemischt.mitNegativ, true);
  assert.equal(skGemischt.uMax, 5);
  assert.equal(skGemischt.minWert, -5);
});

test('Logarithmisches Stromfluss-Tempo mit Totzone und Nyquist-Deckel gegen Aliasing', () => {
  assert.equal(stromTempo(0), 0);
  assert.equal(stromTempo(STROM_I_MIN * 0.5), 0);
  assert.equal(stromTempo(-STROM_I_MIN * 0.5), 0);

  const v1 = stromTempo(0.001);
  const v2 = stromTempo(0.01);
  const v3 = stromTempo(0.1);
  const v4 = stromTempo(5);
  assert.ok(v1 > 0 && v2 > v1 && v3 > v2, 'streng monoton steigend mit |I|');
  assert.equal(v3, STROM_V_MAX, 'Sättigung bei 100 mA');
  assert.equal(v4, STROM_V_MAX, 'Nyquist-Deckel greift');
  assert.equal(stromTempo(-0.01), -v2, 'Vorzeichen steuert Stromrichtung');

  // Nyquist-Bedingung: max. Schrittweite pro Bild muss unter halbem Punktabstand bleiben
  assert.ok(STROM_V_MAX * STROM_DT_MAX < STROM_ABSTAND_MM / 2, 'Kein Stroboskop-Rückwärtslauf');
});

test('1D-Kirchhoff-Bilanz (KCL) für Streifenströme auf Steckbrettspalten und Schienen', () => {
  const aufbau = {
    traeger: [{ id: 'S1', art: 'steckbrett-830' }],
    bauteile: [
      { id: 'B1', modell: 'spannungsquelle', pins: { '+': 'S1:+a1', '-': 'S1:-j1' } },
      { id: 'R1', modell: 'widerstand', pins: { '1': 'S1:a5', '2': 'S1:a10' } },
      { id: 'D1', modell: 'led', pins: { A: 'S1:d10', K: 'S1:d15' } },
    ],
    leitungen: [
      { id: 'L1', von: 'S1:+a8', nach: 'S1:e5' },
      { id: 'L2', von: 'S1:e15', nach: 'S1:-j15' },
    ],
  };
  const stroeme = { B1: 0.015, R1: 0.015, D1: 0.015, L1: 0.015, L2: 0.015 };
  const zufluss = lochStromZufluss(aufbau, stroeme);

  // Knotenregel an jedem Streifen prüfen: Summe aller Zuflüsse = 0
  const streifenSumme = (loecher) => loecher.reduce((s, r) => s + (zufluss.get(r) ?? 0), 0);
  assert.ok(Math.abs(streifenSumme(['S1:+a1', 'S1:+a8'])) < 1e-12, 'Plus-Schiene KCL = 0');
  assert.ok(Math.abs(streifenSumme(['S1:e5', 'S1:a5'])) < 1e-12, 'Spalte 5 KCL = 0');
  assert.ok(Math.abs(streifenSumme(['S1:a10', 'S1:d10'])) < 1e-12, 'Spalte 10 KCL = 0');
  assert.ok(Math.abs(streifenSumme(['S1:d15', 'S1:e15'])) < 1e-12, 'Spalte 15 KCL = 0');

  const segs = streifenStroeme(aufbau, stroeme);
  const schiene = segs.find((s) => s.streifenKey.includes('+a'));
  assert.ok(schiene, 'Segment auf Plus-Schiene gefunden');
  assert.equal(schiene.vonLoch, '+a1');
  assert.equal(schiene.nachLoch, '+a8');
  assert.ok(Math.abs(schiene.strom - 0.015) < 1e-12, 'Strom entlang +a1 → +a8 ist +15 mA');

  const sp10 = segs.find((s) => s.streifenKey === 'S1|s10a');
  assert.ok(sp10, 'Segment auf Spalte 10a gefunden');
  assert.equal(sp10.vonLoch, 'a10');
  assert.equal(sp10.nachLoch, 'd10');
  // In a10 hinein (+15 mA von R1) und bei d10 hinaus (−15 mA in D1.A): Strom fließt entlang a10 → d10 (+15 mA)
  assert.ok(Math.abs(sp10.strom - 0.015) < 1e-12, 'Strom in Spalte 10 fließt von a10 nach d10 (+15 mA)');

  // OP-Umrechnung für NPN-Transistor pins
  const opMap = stroemeAusErgebnis({
    bauteile: [{ id: 'Q1', modell: 'npn', groessen: [{ name: 'I_B', wert: 1e-4 }, { name: 'I_C', wert: 0.01 }, { name: 'I_E', wert: -0.0101 }] }],
    leitungen: [{ id: 'L9', strom: 0.01 }],
  });
  assert.equal(opMap['Q1.C'], 0.01);
  assert.equal(opMap['Q1.E'], -0.0101);
  assert.equal(opMap.L9, 0.01);
});

test('Zeitgewichtete Trapezregel bei ungleichen Schritten & Cursor-Interpolation', () => {
  // Rechteck/Stufen-Funktion auf ungleichem Raster:
  // [0..1 ms]: U = 0 V, [1..4 ms]: U = 6 V (unstetig mit 10 µs Flanke), [4..5 ms]: U = 0 V
  // Unequal spacing darf das Ergebnis NICHT verzerren!
  const zeit = [0, 0.0001, 0.0002, 0.0003, 0.000999, 0.001, 0.004, 0.004001, 0.005];
  const wert = [0, 0, 0, 0, 0, 6, 6, 0, 0];
  const kw = zeitreiheKennwerte(zeit, wert);
  // Exakt: Mittelwert = 6 * 3ms / 5ms = 3,6 V; Effektivwert = 6 * sqrt(3/5) = 4,64758 V
  assert.ok(Math.abs(kw.mittel - 3.6) < 0.01, `Trapez-Mittelwert ${kw.mittel} statt ~3,6 V`);
  assert.ok(Math.abs(kw.effektiv - 6 * Math.sqrt(3 / 5)) < 0.01, `Trapez-RMS ${kw.effektiv}`);
  assert.equal(kw.min, 0);
  assert.equal(kw.max, 6);
  assert.equal(kw.ss, 6);

  // Teilfenster-Integration [1 ms, 4 ms]: durchgehend 6 V
  const fenster = zeitreiheKennwerte(zeit, wert, 0.001, 0.004);
  assert.ok(Math.abs(fenster.mittel - 6) < 1e-6);
  assert.ok(Math.abs(fenster.effektiv - 6) < 1e-6);

  // Linear interpolieren
  assert.equal(interpoliereWert([0, 0.002], [0, 10], 0.0005), 2.5);

  // Frequenzmessung über mehrere Perioden eines Dreiecks/Sinus
  const fZiel = 1000;
  const ts = [], ys = [];
  for (let i = 0; i <= 400; i++) {
    const t = (i / 400) * 0.005;
    ts.push(t);
    ys.push(5 * Math.sin(2 * Math.PI * fZiel * t));
  }
  const kwSin = zeitreiheKennwerte(ts, ys);
  assert.ok(Math.abs(kwSin.effektiv - 5 / Math.SQRT2) < 0.01, 'Sinus-RMS ≈ Û/√2');
  assert.ok(Math.abs(kwSin.frequenz - fZiel) < 15, `Erkannte Frequenz ${kwSin.frequenz} Hz ≈ 1000 Hz`);
});

test('Prüfdaten rc-ladung-tran.json erfüllen geschlossene RC-Ladeformel und KCL/KVL', () => {
  const tran = fixture('rc-ladung-tran.json');
  assert.equal(tran.pruefdaten, true);
  assert.equal(tran.ergebnis.analyse.art, 'tran');
  const norm = normalisiereErgebnis(tran.ergebnis, tran.ergebnis);
  assert.ok(norm.zeit.length > 300);
  assert.ok(norm.netzeReihen.N2.length === norm.zeit.length);

  // τ = R1 * C1 = 1 kΩ * 4,7 µF = 4,7 ms; Schaltzeitpunkt t_s = 2 ms
  const idxAfter = norm.zeit.findIndex((t) => Math.abs(t - 0.0067) < 0.0002);
  assert.ok(idxAfter > 0);
  const t = norm.zeit[idxAfter];
  const uC = norm.netzeReihen.N2[idxAfter];
  const erwartet = 9 * (1 - Math.exp(-(t - 0.002) / 0.0047));
  assert.ok(Math.abs(uC - erwartet) < 1e-3, `U_C(6,7 ms) = ${uC} vs geschlossene Formel ${erwartet}`);

  // Maschenregel im Ladezweig vor t = 2 ms (Taster offen → I = 0)
  assert.equal(norm.stroemeReihen.R1[0], 0);
  assert.ok(Math.abs(norm.extreme.stroeme.R1.max - 0.009) < 1e-6);
  assert.ok(Math.abs(norm.extreme.leistung.R1.max - 0.081) < 1e-4);
});

test('Bode-Berechnungen und rc-tiefpass-ac.json (f_g = 1,59 kHz, Phase entfalten)', () => {
  const ac = fixture('rc-tiefpass-ac.json');
  assert.equal(ac.pruefdaten, true);
  const norm = normalisiereErgebnis(ac.ergebnis, ac.ergebnis);
  const db = dbVonBetrag(norm.netzeAc.N2.betrag);
  const ent = phaseEntfalten([170, 179, -175, -165]);
  assert.deepEqual(ent, [170, 179, 185, 195]);

  const g3 = grenzfrequenzen3dB(norm.frequenz, db, norm.netzeAc.N2.phase_grad);
  assert.ok(g3 && g3.schnitte.length === 1);
  const fgExakt = 1 / (2 * Math.PI * 1000 * 100e-9);   // 1591,5494 Hz
  assert.ok(Math.abs(g3.schnitte[0].f - fgExakt) < 5, `f_g = ${g3.schnitte[0].f} Hz vs ${fgExakt.toFixed(2)} Hz`);
  assert.ok(Math.abs(g3.schnitte[0].phase - -45) < 1, `Phase bei f_g ist ${g3.schnitte[0].phase}° ≈ −45°`);

  // Phasenreserve bei fallendem 0-dB-Schnitt
  const pr = phasenreserve([100, 1000, 10000], [10, 0, -20], [-20, -135, -180]);
  assert.ok(pr && Math.abs(pr.reserveGrad - 45) < 1e-6);

  // Min-Max-Ausdünnung behält globale Extrema
  const langX = Array.from({ length: 12000 }, (_, i) => i);
  const langY = langX.map((i) => (i === 5555 ? 42 : Math.sin(i * 0.05)));
  const [ausX, ausY] = minMaxAusduennen(langX, [langY], 1000);
  assert.ok(ausX.length < 4000);
  assert.ok(ausY.includes(42), 'Peak-Ausreißer bleibt nach Min-Max-Ausdünnung erhalten');
});

test('Datenweg simulation.js: POST /api/app/ohm/simulieren, beide netze-Varianten und Fehlercodes', async () => {
  const aufrufe = [];
  const fakeFetch = async (url, init) => {
    aufrufe.push({ url, init: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          ergebnis: {
            analyse: { art: 'tran' },
            zustand: 'geloest',
            zeit: [0, 0.01],
            netze: { N1: [9, 9], N2: [0, 9] },
            netze_info: [{ id: 'N1', name: 'Plus', bestimmt: true }, { id: 'N2', name: 'Ausgang', bestimmt: true }],
            stroeme: { R1: [0.009, 0] },
          },
        };
      },
    };
  };
  const analyse = standardAnalyse('tran');
  const res = await simulieren({ id: 'demo-rc', analyse, fetchFn: fakeFetch });
  assert.equal(aufrufe[0].url, '/api/app/ohm/simulieren');
  assert.equal(aufrufe[0].init.id, 'demo-rc');
  assert.equal(aufrufe[0].init.analyse.art, 'tran');
  assert.deepEqual(res.netzeReihen.N2, [0, 9]);
  assert.equal(res.netzeMeta.find((n) => n.id === 'N1')?.name, 'Plus');

  await assert.rejects(
    () => simulieren({
      id: 'x',
      analyse,
      fetchFn: async () => ({ ok: false, status: 404, async json() { return { fehler: 'Nicht da' }; } }),
    }),
    (err) => err.nichtVorhanden === true && err.code === 404
  );
});

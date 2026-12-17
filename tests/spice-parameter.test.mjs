// Prüfung der SPICE-Halbleiterparameter (kern/RECHENWERK.md 5.2) und OPV-/Komparator-Kennwerte (5.4) in bauteile/katalog.json.
// Verlangt für jeden eingetragenen Parameter eine gültige Quelle und nicht leere Fundstelle, prüft Vollständigkeit der Pflichtparameter je Stufe,
// gleicht die LED-Kennlinienwerte gegen docs/rechenwerk/led-kennlinie-anpassen.mjs ab und prüft die physikalischen Vorzeichen- und Definitionsgrenzen
// nach SPICE2 (Nagel, Memorandum No. ERL-M520, UC Berkeley, 1975) und Sah/Noyce/Shockley (Proc. IRE 45, 1228–1243, 1957).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anpassenAlle, spannungAusStrom, stromAusSpannung } from '../docs/rechenwerk/led-kennlinie-anpassen.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));

const DIODE_PARAMS = ['IS', 'N', 'RS', 'CJO', 'VJ', 'M', 'FC', 'TT', 'BV', 'IBV'];
const BJT_PARAMS = [
  'IS', 'BF', 'BR', 'NF', 'NR', 'VAF', 'VAR', 'IKF', 'IKR',
  'ISE', 'NE', 'ISC', 'NC', 'RB', 'RE', 'RC',
  'CJE', 'VJE', 'MJE', 'CJC', 'VJC', 'MJC', 'TF', 'TR',
];
const MOS_PARAMS = ['VTO', 'KP', 'LAMBDA', 'RD', 'RS', 'CGSO', 'CGDO', 'CBD', 'CBS'];
const OPV_PARAMS = ['A_OL', 'GBW', 'R_ein', 'R_aus', 'SR', 'U_aus_min', 'U_aus_max'];
const KOMP_PARAMS = ['A_OL', 'U_CE_sat', 'I_aus_max'];
const IC_SIM_PARAMS = [...new Set([...OPV_PARAMS, ...KOMP_PARAMS])];

// Mathematische und physikalische Definitionsbereiche jedes Parameters in SI-Grundeinheiten mit Quellenbeleg der Grenze:
// - SPICE2: L. W. Nagel, „SPICE2: A Computer Program to Simulate Semiconductor Circuits“, ERL-M520, UC Berkeley, 1975, Anhang A / Kap. 4
// - SNS57: C.-T. Sah, R. N. Noyce, W. Shockley, „Carrier Generation and Recombination in P-N Junctions“, Proc. IRE 45, 1228–1243, 1957 (Dioden-Emissionskoeffizient N >= 1; obere Plausibilitätsgrenze N <= 10 für Einzel-LEDs inkl. Heteroübergang nach E. F. Schubert, Light-Emitting Diodes, 2. Aufl., Cambridge Univ. Press, 2006, Kap. 4.3)
// - RECHENWERK: kern/RECHENWERK.md Abschnitte 5.2 und 5.4 sowie kern/VERTRAG.md 3.1 (SI-Grundeinheiten)
const GRENZEN = {
  // Diode / LED / Zener (5.2) und gemeinsame Namen
  IS: (v) => v > 0 || 'IS > 0 A erforderlich (SPICE2 Sättigungsstrom, ERL-M520)',
  N: (v) => (v >= 1 && v <= 10) || '1 <= N <= 10 erforderlich (SNS57: N >= 1; Schubert 2006 Kap. 4.3: Hetero-LEDs N <= 10)',
  RS: (v) => v >= 0 || 'RS >= 0 Ω erforderlich (SPICE2 Bahnwiderstand, ERL-M520)',
  CJO: (v) => v >= 0 || 'CJO >= 0 F erforderlich (SPICE2 Sperrschichtkapazität bei 0 V, ERL-M520)',
  VJ: (v) => v > 0 || 'VJ > 0 V erforderlich (SPICE2 Diffusionsspannung im Nenner von (1 - U/VJ)^M, ERL-M520)',
  M: (v) => v >= 0 || 'M >= 0 erforderlich (SPICE2 Kapazitätsexponent, ERL-M520)',
  FC: (v) => (v >= 0 && v < 1) || '0 <= FC < 1 erforderlich (SPICE2 Linearisierungsschwelle FC*VJ, Pol bei FC = 1, ERL-M520)',
  TT: (v) => v >= 0 || 'TT >= 0 s erforderlich (SPICE2 Trägerlaufzeit, ERL-M520)',
  BV: (v) => v > 0 || 'BV > 0 V erforderlich (SPICE2 Betrag der Durchbruchspannung für U < -BV, ERL-M520)',
  IBV: (v) => v > 0 || 'IBV > 0 A erforderlich (SPICE2 Durchbruchstrom, ERL-M520)',

  // Bipolartransistor Gummel-Poon (5.2)
  BF: (v) => v > 0 || 'BF > 0 erforderlich (SPICE2 Vorwärts-Stromverstärkung, ERL-M520)',
  BR: (v) => v > 0 || 'BR > 0 erforderlich (SPICE2 Rückwärts-Stromverstärkung, ERL-M520)',
  NF: (v) => (v >= 0.5 && v <= 10) || '0,5 <= NF <= 10 erforderlich (SPICE2 Emissionskoeffizient vorwärts, ERL-M520)',
  NR: (v) => (v >= 0.5 && v <= 10) || '0,5 <= NR <= 10 erforderlich (SPICE2 Emissionskoeffizient rückwärts, ERL-M520)',
  VAF: (v) => v > 0 || 'VAF > 0 V erforderlich (SPICE2 Early-Spannung vorwärts, ERL-M520)',
  VAR: (v) => v > 0 || 'VAR > 0 V erforderlich (SPICE2 Early-Spannung rückwärts, ERL-M520)',
  IKF: (v) => v > 0 || 'IKF > 0 A erforderlich (SPICE2 Knickstrom vorwärts, ERL-M520)',
  IKR: (v) => v > 0 || 'IKR > 0 A erforderlich (SPICE2 Knickstrom rückwärts, ERL-M520)',
  ISE: (v) => v >= 0 || 'ISE >= 0 A erforderlich (SPICE2 B-E-Lecksättigungsstrom, ERL-M520)',
  NE: (v) => (v >= 0.5 && v <= 10) || '0,5 <= NE <= 10 erforderlich (SPICE2 B-E-Leck-Emissionskoeffizient, ERL-M520)',
  ISC: (v) => v >= 0 || 'ISC >= 0 A erforderlich (SPICE2 B-C-Lecksättigungsstrom, ERL-M520)',
  NC: (v) => (v >= 0.5 && v <= 10) || '0,5 <= NC <= 10 erforderlich (SPICE2 B-C-Leck-Emissionskoeffizient, ERL-M520)',
  RB: (v) => v >= 0 || 'RB >= 0 Ω erforderlich (SPICE2 Basiswiderstand, ERL-M520)',
  RE: (v) => v >= 0 || 'RE >= 0 Ω erforderlich (SPICE2 Emitterwiderstand, ERL-M520)',
  RC: (v) => v >= 0 || 'RC >= 0 Ω erforderlich (SPICE2 Kollektorwiderstand, ERL-M520)',
  CJE: (v) => v >= 0 || 'CJE >= 0 F erforderlich (SPICE2 B-E-Sperrschichtkapazität, ERL-M520)',
  VJE: (v) => v > 0 || 'VJE > 0 V erforderlich (SPICE2 B-E-Diffusionsspannung, ERL-M520)',
  MJE: (v) => v > 0 || 'MJE > 0 erforderlich (SPICE2 B-E-Kapazitätsexponent, ERL-M520)',
  CJC: (v) => v >= 0 || 'CJC >= 0 F erforderlich (SPICE2 B-C-Sperrschichtkapazität, ERL-M520)',
  VJC: (v) => v > 0 || 'VJC > 0 V erforderlich (SPICE2 B-C-Diffusionsspannung, ERL-M520)',
  MJC: (v) => v > 0 || 'MJC > 0 erforderlich (SPICE2 B-C-Kapazitätsexponent, ERL-M520)',
  TF: (v) => v >= 0 || 'TF >= 0 s erforderlich (SPICE2 Vorwärts-Transitzeit, ERL-M520)',
  TR: (v) => v >= 0 || 'TR >= 0 s erforderlich (SPICE2 Rückwärts-Transitzeit, ERL-M520)',

  // MOSFET Level 1 Shichman-Hodges (5.2)
  VTO: () => true, // reell und endlich (Anreicherungs- und Verarmungstypen, NMOS/PMOS)
  KP: (v) => v > 0 || 'KP > 0 A/V² erforderlich (Shichman-Hodges Steilheitsfaktor inkl. W/L, ERL-M520)',
  LAMBDA: (v) => v >= 0 || 'LAMBDA >= 0 1/V erforderlich (SPICE2 Kanallängenmodulation, ERL-M520)',
  RD: (v) => v >= 0 || 'RD >= 0 Ω erforderlich (SPICE2 Drainwiderstand, ERL-M520)',
  CGSO: (v) => v >= 0 || 'CGSO >= 0 F erforderlich (SPICE2 Gate-Source-Überlappkapazität, ERL-M520)',
  CGDO: (v) => v >= 0 || 'CGDO >= 0 F erforderlich (SPICE2 Gate-Drain-Überlappkapazität, ERL-M520)',
  CBD: (v) => v >= 0 || 'CBD >= 0 F erforderlich (SPICE2 Bulk-Drain-Kapazität, ERL-M520)',
  CBS: (v) => v >= 0 || 'CBS >= 0 F erforderlich (SPICE2 Bulk-Source-Kapazität, ERL-M520)',

  // Operationsverstärker und Komparator (5.4)
  A_OL: (v) => v > 0 || 'A_OL > 0 V/V erforderlich (RECHENWERK.md 5.4 Leerlaufverstärkung)',
  GBW: (v) => v > 0 || 'GBW > 0 Hz erforderlich (RECHENWERK.md 5.4 Verstärkungs-Bandbreite-Produkt)',
  R_ein: (v) => v > 0 || 'R_ein > 0 Ω erforderlich (RECHENWERK.md 5.4 Differenz-Eingangswiderstand)',
  R_aus: (v) => v >= 0 || 'R_aus >= 0 Ω erforderlich (RECHENWERK.md 5.4 Ausgangswiderstand)',
  SR: (v) => v > 0 || 'SR > 0 V/s erforderlich (RECHENWERK.md 5.4 Anstiegsrate du/dt in SI-Grundeinheit V/s)',
  U_aus_min: (v) => v >= 0 || 'U_aus_min >= 0 V erforderlich (RECHENWERK.md 5.4 Abstand zur negativen Versorgung)',
  U_aus_max: (v) => v >= 0 || 'U_aus_max >= 0 V erforderlich (RECHENWERK.md 5.4 Abstand zur positiven Versorgung)',
  U_CE_sat: (v) => v >= 0 || 'U_CE_sat >= 0 V erforderlich (RECHENWERK.md 5.4 Sättigungsspannung des offenen Kollektors)',
  I_aus_max: (v) => v > 0 || 'I_aus_max > 0 A erforderlich (RECHENWERK.md 5.4 maximaler Ausgangsstrom)',
};

export function pruefeSpiceEintrag(e) {
  const fehler = [];
  let erlaubte = [], pflicht = [];
  if (['diode', 'led', 'zenerdiode'].includes(e.modell)) {
    erlaubte = DIODE_PARAMS; pflicht = ['IS', 'N'];
  } else if (['npn', 'pnp'].includes(e.modell)) {
    erlaubte = BJT_PARAMS; pflicht = ['IS', 'BF'];
  } else if (['nmos', 'pmos'].includes(e.modell)) {
    erlaubte = MOS_PARAMS; pflicht = ['VTO', 'KP'];
  } else if (e.modell === 'ic') {
    erlaubte = IC_SIM_PARAMS;
    const hatOpv = OPV_PARAMS.some((p) => p !== 'A_OL' && e.werte?.[p] !== undefined);
    pflicht = hatOpv ? ['A_OL', 'GBW'] : ['A_OL'];
  } else {
    return { aktiv: false, fehler };
  }

  const vorhanden = erlaubte.filter((p) => e.werte?.[p] !== undefined);
  if (!vorhanden.length) return { aktiv: false, fehler };

  for (const p of pflicht) {
    if (e.werte?.[p] === undefined) fehler.push(`${e.typ}: Pflichtparameter ${p} fehlt`);
  }

  if (!Array.isArray(e.quellen) || e.quellen.length === 0 || !e.quellen.every((q) => typeof q?.was === 'string' && q.was.trim() && typeof q?.fundstelle === 'string' && q.fundstelle.trim())) {
    fehler.push(`${e.typ}: Eintrag in quellen mit was und fundstelle fehlt`);
  }

  for (const p of vorhanden) {
    const w = e.werte[p];
    if (!w || typeof w !== 'object') {
      fehler.push(`${e.typ}.${p}: Wert muss ein Objekt { wert, quelle, fundstelle } sein`);
      continue;
    }
    if (typeof w.wert !== 'number' || !Number.isFinite(w.wert)) {
      fehler.push(`${e.typ}.${p}: wert muss eine endliche Zahl sein (ist ${String(w.wert)})`);
      continue;
    }
    if (w.quelle !== 'datenblatt') {
      fehler.push(`${e.typ}.${p}: quelle muss "datenblatt" sein (ist ${JSON.stringify(w.quelle)})`);
    }
    if (typeof w.fundstelle !== 'string' || w.fundstelle.trim().length < 15) {
      fehler.push(`${e.typ}.${p}: nicht leere fundstelle erforderlich`);
    }
    const pruef = GRENZEN[p]?.(w.wert);
    if (pruef !== true) fehler.push(`${e.typ}.${p} = ${w.wert}: ${pruef}`);
  }

  return { aktiv: true, fehler, vorhanden };
}

test('Alle eingetragenen SPICE- und OPV-/Komparator-Parameter im Katalog haben Quelle, Fundstelle und gültige SI-Werte', () => {
  const aktiveTypen = [];
  for (const e of katalog.bauteile) {
    const r = pruefeSpiceEintrag(e);
    assert.deepEqual(r.fehler, [], r.fehler.join('; '));
    if (r.aktiv) aktiveTypen.push(e.typ);
  }
  // 17 vollständig belegte Typen: 2 Dioden, 5 LEDs, 5 Bipolartransistoren, 4 OPVs, 1 Komparator
  assert.equal(aktiveTypen.length, 17, `Erwartet 17 Typen mit SPICE-/5.4-Parametern, gefunden: ${aktiveTypen.join(', ')}`);
});

test('LED-Parameter im Katalog stimmen exakt mit docs/rechenwerk/led-kennlinie-anpassen.mjs überein und treffen die Kennlinienpunkte', () => {
  const kat = new Map(katalog.bauteile.map((b) => [b.typ, b]));
  for (const led of anpassenAlle()) {
    const e = kat.get(led.typ);
    assert.ok(e, `${led.typ} fehlt im Katalog`);
    assert.ok(led.punkte.length >= 3, `${led.typ}: mindestens 3 Kennlinienpunkte`);
    assert.equal(e.werte.IS.wert, led.anpassung.IS, `${led.typ}.IS`);
    assert.equal(e.werte.N.wert, led.anpassung.N, `${led.typ}.N`);
    assert.equal(e.werte.RS.wert, led.anpassung.RS, `${led.typ}.RS`);
    if (led.cjo) assert.equal(e.werte.CJO.wert, led.cjo.wert, `${led.typ}.CJO`);
    for (const [I, U] of led.punkte) {
      const uMod = spannungAusStrom(I, e.werte.IS.wert, e.werte.N.wert, e.werte.RS.wert);
      assert.ok(Math.abs(uMod - U) < 0.025, `${led.typ} bei I=${I} A: Modell ${uMod} V weicht > 25 mV von ${U} V ab`);
      const iRueck = stromAusSpannung(uMod, e.werte.IS.wert, e.werte.N.wert, e.werte.RS.wert);
      assert.ok(Math.abs(iRueck - I) <= 1e-9 * I + 1e-12, `${led.typ}: Umkehrung I(U) ungenau`);
    }
  }
});

test('Gegenprobe: fehlerhafte SPICE-Einträge (fehlende Fundstelle, unendliche Zahl, falsches Vorzeichen, unvollständige Pflichtwerte) scheitern', () => {
  const basis = {
    typ: 'probe-diode',
    modell: 'diode',
    quellen: [{ was: 'SPICE-Modell', fundstelle: 'Hersteller, Datei, Modell, https://example.com, Stand 2026' }],
    werte: {
      IS: { wert: 1e-12, quelle: 'datenblatt', fundstelle: 'Hersteller, Datei, Modell, https://example.com, Stand 2026' },
      N: { wert: 1.5, quelle: 'datenblatt', fundstelle: 'Hersteller, Datei, Modell, https://example.com, Stand 2026' },
    },
  };
  assert.deepEqual(pruefeSpiceEintrag(basis).fehler, []);

  // Fehlende Fundstelle
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, IS: { wert: 1e-12, quelle: 'datenblatt', fundstelle: '' } },
  }).fehler.some((f) => f.includes('fundstelle')));

  // Falsche Quelle (z. B. Vorgabewert / Annahme statt datenblatt)
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, IS: { wert: 1e-14, quelle: 'annahme', fundstelle: 'SPICE-Vorgabewert ohne echtes Bauteil' } },
  }).fehler.some((f) => f.includes('quelle')));

  // Nicht endliche Zahl
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, N: { wert: Number.NaN, quelle: 'datenblatt', fundstelle: basis.werte.N.fundstelle } },
  }).fehler.some((f) => f.includes('endliche Zahl')));

  // IS <= 0, N < 1, RS < 0, FC >= 1
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, IS: { ...basis.werte.IS, wert: 0 } },
  }).fehler.some((f) => f.includes('IS > 0')));
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, N: { ...basis.werte.N, wert: 0.4 } },
  }).fehler.some((f) => f.includes('1 <= N <= 10')));
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, RS: { ...basis.werte.IS, wert: -0.1 } },
  }).fehler.some((f) => f.includes('RS >= 0')));
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { ...basis.werte, FC: { ...basis.werte.IS, wert: 1 } },
  }).fehler.some((f) => f.includes('0 <= FC < 1')));

  // Unvollständiger Pflichtwert (nur RS eingetragen, IS und N fehlen)
  assert.ok(pruefeSpiceEintrag({
    ...basis,
    werte: { RS: { ...basis.werte.IS, wert: 1 } },
  }).fehler.some((f) => f.includes('Pflichtparameter IS fehlt')));
});

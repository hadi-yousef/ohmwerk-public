// Prüfung der digitalen IC-Reihe (ic-01 bis ic-04) und der Katalog-Ersatzschaltungen
// nach kern/RECHENWERK.md Abschnitt 12.
// Solange `simulieren` noch "kern": "0.2.0" meldet (Auflösung von `ersatz` erst ab 0.3.0),
// überspringen sich die Simulationsläufe mit Begründung; Katalog- und Aufbauprüfungen laufen immer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kernProgramm, kernSimulieren } from '../werkzeuge/kern.mjs';
import { katalogLesen, aufbauVollstaendig } from '../werkzeuge/ohmwerk.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = katalogLesen();
const katalogRoh = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));

const AUFBAUTEN = [
  { ordner: 'ic-01-cd4011ub-zwei-taster-ein-nand', ics: [{ id: 'U1', typ: 'cd4011ub' }] },
  {
    ordner: 'ic-02-cd4018b-takt-durch-2-4-und-8',
    ics: [
      { id: 'U1', typ: 'cd4018b' },
      { id: 'U2', typ: 'cd4018b' },
      { id: 'U3', typ: 'cd4018b' },
    ],
  },
  { ordner: 'ic-03-sn7410-drei-eingaenge', ics: [{ id: 'U1', typ: 'sn7410' }] },
  { ordner: 'ic-04-ne555-rechtecktakt', ics: [{ id: 'U1', typ: 'ne555' }] },
];

function ladeAufbau(ordner) {
  return JSON.parse(readFileSync(join(wurzel, 'tests', 'ic-reihe', ordner, 'aufbau.json'), 'utf8'));
}

// Kernversion einmalig über eine minimale OP-Probe bestimmen
let simSkipGrund = false;
if (!existsSync(kernProgramm())) {
  simSkipGrund = 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';
} else {
  const probe = await kernSimulieren(
    {
      ohmwerk: 1,
      traeger: [],
      bauteile: [
        { id: 'B1', modell: 'spannungsquelle', pins: {}, werte: { U: { wert: 5, quelle: 'annahme' } } },
        { id: 'R1', modell: 'widerstand', pins: { 1: 'B1.+', 2: 'B1.-' }, werte: { R: { wert: 1000, quelle: 'annahme' } } },
      ],
      leitungen: [],
      messungen: [],
    },
    { art: 'op' },
  );
  if (probe.kern === '0.2.0') {
    simSkipGrund = 'Auflösung von ersatz kommt erst ab Kern 0.3.0 (simulieren meldet aktuell kern: 0.2.0)';
  }
}

const netzVonPin = (res, id, pin) => {
  const bt = res.bauteile.find((b) => b.id === id);
  assert.ok(bt, `Bauteil ${id} fehlt in Ausgabe`);
  const nid = bt.pins[pin];
  assert.ok(nid, `Pin ${id}.${pin} fehlt in pins`);
  return nid;
};

const spannungOp = (res, id, pin) => {
  const nid = netzVonPin(res, id, pin);
  const n = res.netze.find((x) => x.id === nid);
  assert.ok(n, `Netz ${nid} fehlt`);
  return n.spannung;
};

const groesseOp = (res, id, name) => {
  const bt = res.bauteile.find((b) => b.id === id);
  assert.ok(bt, `Bauteil ${id} fehlt`);
  const g = bt.groessen.find((x) => x.name === name);
  assert.ok(g && typeof g.wert === 'number', `Größe ${id}.${name} fehlt`);
  return g.wert;
};

const pruefeKirchhoff = (res, id, tol = 1e-9) => {
  const bt = res.bauteile.find((b) => b.id === id);
  assert.ok(bt, `Bauteil ${id} fehlt`);
  const stroeme = bt.groessen.filter((g) => g.name.startsWith('I_') && g.name !== 'I_ruhe');
  assert.ok(stroeme.length >= 4, `${id}: zu wenige Pinströme für Kirchhoff-Prüfung`);
  const summe = stroeme.reduce((a, g) => a + g.wert, 0);
  const skala = Math.max(...stroeme.map((g) => Math.abs(g.wert)), 0);
  assert.ok(
    Math.abs(summe) <= tol + 1e-5 * skala,
    `${id}: Kirchhoff Σ I_pin = ${summe} A > ${tol + 1e-5 * skala} A`,
  );
};

const wertBeiZeit = (zeiten, werte, tZiel) => {
  for (let i = 1; i < zeiten.length; i++) {
    if (zeiten[i] >= tZiel) {
      const a = (tZiel - zeiten[i - 1]) / (zeiten[i] - zeiten[i - 1]);
      return werte[i - 1] + a * (werte[i] - werte[i - 1]);
    }
  }
  return werte[werte.length - 1];
};

const kreuzungen = (zeiten, werte, schwelle, steigend) => {
  const erg = [];
  for (let i = 1; i < zeiten.length; i++) {
    const ok = steigend
      ? werte[i - 1] < schwelle && werte[i] >= schwelle
      : werte[i - 1] > schwelle && werte[i] <= schwelle;
    if (ok) {
      const a = (schwelle - werte[i - 1]) / (werte[i] - werte[i - 1]);
      erg.push(zeiten[i - 1] + a * (zeiten[i] - zeiten[i - 1]));
    }
  }
  return erg;
};

// ── Immer aktiv: Katalog-Ersatzschaltungen & kopierte Lager-Aufbauten prüfen ───────────────

test('Katalog: ersatz und Datenblattwerte für cd4011ub, sn7410, cd4018b, ne555 nach RECHENWERK.md 12.1', () => {
  const erwartet = {
    cd4011ub: { anzahl: 4, modell: 'logik', teilen: ['I_ruhe'] },
    sn7410: { anzahl: 3, modell: 'logik', teilen: ['I_ruhe'] },
    cd4018b: { anzahl: 1, modell: 'zaehler', teilen: null },
    ne555: { anzahl: 4, modelle: ['widerstand', 'widerstand', 'widerstand', 'kippstufe'] },
  };
  for (const [typ, soll] of Object.entries(erwartet)) {
    const e = katalogRoh.bauteile.find((x) => x.typ === typ);
    assert.ok(e, `${typ} fehlt im Katalog`);
    assert.ok(e.ersatz && typeof e.ersatz === 'object', `${typ}: ersatz fehlt`);
    assert.ok(
      typeof e.ersatz.fundstelle === 'string' &&
        e.ersatz.fundstelle.includes('Texas Instruments') &&
        e.ersatz.fundstelle.includes('https://www.ti.com/'),
      `${typ}: ersatz.fundstelle unvollständig`,
    );
    assert.equal(e.ersatz.elemente.length, soll.anzahl, `${typ}: Anzahl Elemente`);

    const pinNamen = new Set(e.pins.map((p) => p.name));
    const internZaehler = new Map();
    const elemIds = new Set();

    e.ersatz.elemente.forEach((el, idx) => {
      assert.ok(el.id && !elemIds.has(el.id), `${typ}: doppelte Element-ID ${el.id}`);
      elemIds.add(el.id);
      const sollModell = soll.modelle ? soll.modelle[idx] : soll.modell;
      assert.equal(el.modell, sollModell, `${typ}.${el.id}: Modell`);
      if (soll.teilen) {
        assert.deepEqual(el.teilen, soll.teilen, `${typ}.${el.id}: teilen`);
      }
      for (const [epin, ziel] of Object.entries(el.pins)) {
        assert.ok(typeof ziel === 'string', `${typ}.${el.id}.${epin}`);
        if (ziel.startsWith('@')) {
          assert.ok(pinNamen.has(ziel.slice(1)), `${typ}.${el.id}.${epin}: unbekannter IC-Pin ${ziel}`);
        } else if (ziel.startsWith('#')) {
          internZaehler.set(ziel, (internZaehler.get(ziel) ?? 0) + 1);
        } else {
          assert.fail(`${typ}.${el.id}.${epin}: Pinziel ${ziel} muss mit @ oder # beginnen`);
        }
      }
      if (el.werte !== 'ic') {
        assert.ok(typeof el.werte === 'object' && el.werte !== null, `${typ}.${el.id}: werte`);
        for (const [k, w] of Object.entries(el.werte)) {
          assert.equal(w.quelle, 'datenblatt', `${typ}.${el.id}.${k}: quelle`);
          assert.ok(w.fundstelle?.includes('https://www.ti.com/'), `${typ}.${el.id}.${k}: fundstelle`);
        }
      }
    });

    for (const [knoten, anz] of internZaehler) {
      assert.ok(anz >= 2, `${typ}: innerer Knoten ${knoten} hat nur ${anz} Anschluss`);
    }

    for (const [k, w] of Object.entries(e.werte)) {
      if (typeof w.wert !== 'number') continue;
      assert.equal(w.quelle, 'datenblatt', `${typ}.werte.${k}: quelle`);
      assert.ok(w.fundstelle?.includes('https://www.ti.com/'), `${typ}.werte.${k}: fundstelle`);
    }
  }
});

test('Kopien aus dem Lager: ic-01 bis ic-04 liegen als gültige aufbau.json unter tests/ic-reihe/', () => {
  for (const a of AUFBAUTEN) {
    const json = ladeAufbau(a.ordner);
    assert.equal(json.ohmwerk, 1, `${a.ordner}: ohmwerk=1`);
    for (const ic of a.ics) {
      const bt = json.bauteile.find((b) => b.id === ic.id);
      assert.ok(bt && bt.typ === ic.typ, `${a.ordner}: ${ic.id} (${ic.typ}) fehlt`);
    }
  }
});

// ── Ab Kern 0.3.0: vollständige Simulation aller 4 digitalen Lager-Aufbauten ───────────────

test('ic-01 CD4011UB: Wahrheitstafel aller 4 Tasterzustände, Pull-down-Ströme und Kirchhoff', { skip: simSkipGrund }, async () => {
  const basis = ladeAufbau('ic-01-cd4011ub-zwei-taster-ein-nand');
  const uBatt = 9.0;
  const rPull = 10000.0;

  for (const [t1, t2, sollHigh] of [
    ['los', 'los', true],
    ['gedrueckt', 'los', true],
    ['los', 'gedrueckt', true],
    ['gedrueckt', 'gedrueckt', false],
  ]) {
    const a = structuredClone(basis);
    a.bauteile.find((b) => b.id === 'T1').zustand = t1;
    a.bauteile.find((b) => b.id === 'T2').zustand = t2;
    const res = await kernSimulieren(aufbauVollstaendig(a, katalog), { art: 'op' });
    assert.equal(res.zustand, 'geloest', `ic-01 (${t1}, ${t2})`);

    const u1 = res.bauteile.find((b) => b.id === 'U1');
    assert.equal(u1.modellstufe, 'ersatzschaltung', 'CD4011UB muss als Ersatzschaltung rechnen');
    pruefeKirchhoff(res, 'U1');

    const uJ = spannungOp(res, 'U1', '3');
    if (sollHigh) {
      assert.ok(Math.abs(uJ - uBatt) < 0.05, `ic-01 (${t1},${t2}): J=HIGH (~9 V), war ${uJ} V`);
    } else {
      assert.ok(Math.abs(uJ) < 0.05, `ic-01 (${t1},${t2}): J=LOW (~0 V), war ${uJ} V`);
    }
    // Unbenutzte Gatter liegen mit Eingängen an GND -> Ausgänge 4, 10, 11 = HIGH (~9 V)
    for (const pin of ['4', '10', '11']) {
      assert.ok(Math.abs(spannungOp(res, 'U1', pin) - uBatt) < 0.05, `ic-01 Pin ${pin} HIGH`);
    }
    // Ströme durch R1/R2 aus geschlossener Rechnung U / R (9 V / 10 kΩ = 0,9 mA wenn gedrückt, sonst ~0)
    const iR1 = Math.abs(groesseOp(res, 'R1', 'I'));
    const iR2 = Math.abs(groesseOp(res, 'R2', 'I'));
    assert.ok(Math.abs(iR1 - (t1 === 'gedrueckt' ? uBatt / rPull : 0)) < 1e-5, `I(R1) = ${iR1}`);
    assert.ok(Math.abs(iR2 - (t2 === 'gedrueckt' ? uBatt / rPull : 0)) < 1e-5, `I(R2) = ${iR2}`);
  }
});

test('ic-02 CD4018B: Kaskade ÷2, ÷4, ÷8 mit Taster-Takt ergibt HHH -> LHH, HLH, LLH, HHL, HHH', { skip: simSkipGrund }, async () => {
  const basis = ladeAufbau('ic-02-cd4018b-takt-durch-2-4-und-8');

  // 1. Arbeitspunkt: alle drei CD4018B mit modellstufe ersatzschaltung, Pin 5 = HIGH (9 V), Kirchhoff
  const op = await kernSimulieren(aufbauVollstaendig(basis, katalog), { art: 'op' });
  assert.equal(op.zustand, 'geloest');
  for (const id of ['U1', 'U2', 'U3']) {
    const bt = op.bauteile.find((b) => b.id === id);
    assert.equal(bt.modellstufe, 'ersatzschaltung', `${id} muss als Ersatzschaltung rechnen`);
    assert.ok(Math.abs(spannungOp(op, id, '5') - 9.0) < 0.05, `${id}.5 = HIGH im OP`);
    pruefeKirchhoff(op, id);
  }

  // 2. Zeitbereich: 8 saubere Tastendrücke auf T1 im Abstand 2 ms
  const tran = structuredClone(basis);
  const t1 = tran.bauteile.find((b) => b.id === 'T1');
  t1.ereignisse = [];
  for (let k = 0; k < 8; k++) {
    const tEin = (k + 1) * 0.002;
    t1.ereignisse.push({ t: tEin, zustand: 'gedrueckt' }, { t: tEin + 0.001, zustand: 'los' });
  }
  const res = await kernSimulieren(aufbauVollstaendig(tran, katalog), {
    art: 'tran',
    t_stop: 0.018,
    t_schritt: 0.0001,
  });
  assert.equal(res.zustand, 'geloest');
  const z = res.zeit;
  const u1 = res.netze[netzVonPin(res, 'U1', '5')];
  const u2 = res.netze[netzVonPin(res, 'U2', '5')];
  const u3 = res.netze[netzVonPin(res, 'U3', '5')];
  const muster = (t) =>
    [u1, u2, u3].map((arr) => (wertBeiZeit(z, arr, t) > 4.5 ? 'H' : 'L')).join('');

  assert.equal(muster(0.001), 'HHH', 'vor Takt 1');
  assert.equal(muster(0.0025), 'LHH', 'nach Takt 1');
  assert.equal(muster(0.0045), 'HLH', 'nach Takt 2');
  assert.equal(muster(0.0065), 'LLH', 'nach Takt 3');
  assert.equal(muster(0.0085), 'HHL', 'nach Takt 4');
  assert.equal(muster(0.0165), 'HHH', 'nach Takt 8');
});

test('ic-03 SN7410: HW-411 ehrlich nicht simuliert; an 5-V-Schiene TTL-Pegel und I_IL/I_IH nach Formel', { skip: simSkipGrund }, async () => {
  const basis = ladeAufbau('ic-03-sn7410-drei-eingaenge');

  // 1. Unveränderter Aufbau: U2 (HW-411 Abwärtswandler, verbinder) steht ehrlich in nicht_simuliert
  const orig = await kernSimulieren(aufbauVollstaendig(basis, katalog), { art: 'op' });
  assert.ok(
    orig.nicht_simuliert?.some((x) => x.bauteil === 'U2'),
    'HW-411 Abwärtswandler muss in nicht_simuliert erscheinen',
  );

  // 2. Mit 5-V-Versorgung auf den Schienen S1:+a1 / S1:-a1 (wie in doku.notiz: „5 V sind der Sollwert“)
  const uOHLeer = 5.0 - (5.0 - 3.4 - 130.0 * 0.0004); // 3,452 V laut Datenblatt + 130 Ω
  for (const [t1, t2, t3, sollHigh] of [
    ['los', 'los', 'los', false],
    ['gedrueckt', 'los', 'los', true],
    ['los', 'gedrueckt', 'los', true],
    ['los', 'los', 'gedrueckt', true],
  ]) {
    const a = structuredClone(basis);
    a.bauteile = a.bauteile.filter((b) => b.id !== 'B1' && b.id !== 'U2');
    a.bauteile.push({
      id: 'V5',
      modell: 'spannungsquelle',
      pins: { '+': 'S1:+a1', '-': 'S1:-a1' },
      werte: { U: { wert: 5.0, quelle: 'annahme' } },
    });
    a.bauteile.find((b) => b.id === 'T1').zustand = t1;
    a.bauteile.find((b) => b.id === 'T2').zustand = t2;
    a.bauteile.find((b) => b.id === 'T3').zustand = t3;
    const res = await kernSimulieren(aufbauVollstaendig(a, katalog), { art: 'op' });
    assert.equal(res.zustand, 'geloest', `ic-03 (${t1},${t2},${t3})`);
    const u1 = res.bauteile.find((b) => b.id === 'U1');
    assert.equal(u1.modellstufe, 'ersatzschaltung');
    pruefeKirchhoff(res, 'U1');

    const uY = spannungOp(res, 'U1', '12');
    if (sollHigh) {
      assert.ok(Math.abs(uY - uOHLeer) < 0.05, `ic-03 (${t1},${t2},${t3}): 1Y ≈ ${uOHLeer} V, war ${uY} V`);
    } else {
      assert.ok(Math.abs(uY) < 0.05, `ic-03 (${t1},${t2},${t3}): 1Y = LOW, war ${uY} V`);
      // Bei offenen Tastern zieht I_IH = 40 µA über 10 kΩ: U_in = 5 V − 10 kΩ · 40 µA = 4,6 V
      const uA = spannungOp(res, 'U1', '1');
      assert.ok(Math.abs(uA - (5.0 - 10000 * 40e-6)) < 0.02, `U_A mit I_IH=40µA: ${uA} V`);
    }
    if (t1 === 'gedrueckt') {
      // TTL-Eingang liefert bei Low I_IL = −1,6 mA aus Pin 1 heraus!
      const iPin1 = groesseOp(res, 'U1', 'I_1');
      assert.ok(Math.abs(iPin1 - -0.0016) < 5e-5, `SN7410 Pin 1 I_IL = -1,6 mA, war ${iPin1} A`);
    }
  }
});

test('ic-04 NE555: OP ehrlich astabil; tran trifft Frequenz und Tastgrad aus geschlossener Rechnung', { skip: simSkipGrund }, async () => {
  const basis = ladeAufbau('ic-04-ne555-rechtecktakt');
  const voll = aufbauVollstaendig(basis, katalog);

  // 1. Arbeitspunkt meldet ehrlich, dass es keinen stabilen Zustand gibt
  const op = await kernSimulieren(voll, { art: 'op' });
  assert.equal(op.zustand, 'nicht_konvergiert');
  assert.ok(
    op.pruefungen.some((p) => p.text.includes('astabil') && p.text.includes('tran')),
    'OP muss astabil + Hinweis auf tran melden',
  );

  // 2. Zeitbereich: geschlossene Rechnung mit den Werten des Aufbaus (9 V, RA=RB=10 kΩ, C1=100 µF)
  // und den Datenblattparametern des Modells (3×5 kΩ -> 3 V / 6 V, R_DISCH = 18,75 Ω, I_TRIG = -0,5 µA, I_THRES = 30 nA)
  const vcc = 9.0;
  const ra = 10000.0;
  const rb = 10000.0;
  const c = 1e-4;
  const rDisch = 0.15 / 0.008;
  const uH = (2 / 3) * vcc;
  const uL = (1 / 3) * vcc;
  const iNet = 5e-7 - 3e-8;
  const gOff = 2e-8 / 15.0;
  const raEff = 1 / (1 / ra + gOff);
  const rLade = raEff + rb;
  const uThH = (vcc * raEff) / ra + iNet * rLade;
  const rThD = (ra * rDisch) / (ra + rDisch);
  const rEnt = rb + rThD;
  const uThL = (vcc * rDisch) / (ra + rDisch) + iNet * rEnt;
  const tHSoll = rLade * c * Math.log((uThH - uL) / (uThH - uH));
  const tLSoll = rEnt * c * Math.log((uH - uThL) / (uL - uThL));
  const fSoll = 1 / (tHSoll + tLSoll);
  const tastgradSoll = tHSoll / (tHSoll + tLSoll);

  const res = await kernSimulieren(voll, { art: 'tran', t_stop: 7.5, t_schritt: 0.005 });
  assert.equal(res.zustand, 'geloest');
  const u1 = res.bauteile.find((b) => b.id === 'U1');
  assert.equal(u1.modellstufe, 'ersatzschaltung');

  const nOut = netzVonPin(res, 'U1', '3');
  const nCont = netzVonPin(res, 'U1', '5');
  const fallend = kreuzungen(res.zeit, res.netze[nOut], 4.0, false);
  const steigend = kreuzungen(res.zeit, res.netze[nOut], 4.0, true);
  assert.ok(fallend.length >= 2 && steigend.length >= 2, 'zu wenig Perioden im Ausgangssignal');

  const tLGem = steigend[0] - fallend[0];
  const tHGem = fallend[1] - steigend[0];
  const fGem = 1 / (tHGem + tLGem);
  const tastgradGem = tHGem / (tHGem + tLGem);
  assert.ok(Math.abs(tHGem - tHSoll) / tHSoll < 0.005, `t_H: ${tHGem} vs ${tHSoll}`);
  assert.ok(Math.abs(tLGem - tLSoll) / tLSoll < 0.005, `t_L: ${tLGem} vs ${tLSoll}`);
  assert.ok(Math.abs(fGem - fSoll) / fSoll < 0.005, `f: ${fGem} vs ${fSoll}`);
  assert.ok(Math.abs(tastgradGem - tastgradSoll) / tastgradSoll < 0.005, `D: ${tastgradGem} vs ${tastgradSoll}`);
  assert.ok(Math.abs(res.extreme.netze[nCont].max - 6.0) < 0.01, 'CONT = 2/3 VCC = 6 V');
  assert.ok(Math.abs(res.extreme.netze[nOut].max - 8.1) < 0.05, 'OUT HIGH = 9 − 0,9 = 8,1 V');
});

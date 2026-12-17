// Gesamtprüfung aller 14 Aufbauten der IC-Reihe (tests/ic-reihe/ic-01 bis ic-14)
// im Arbeitspunkt (`op`) und im Start-Zeitbereich der Oberfläche
// (`{ art: "tran", t_stop: 0.02, t_schritt: 5e-5, verfahren: "trapez", start: "arbeitspunkt" }`)
// nach kern/RECHENWERK.md Abschnitt 12.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kernSimulieren } from '../werkzeuge/kern.mjs';
import { katalogLesen, aufbauVollstaendig } from '../werkzeuge/ohmwerk.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const reiheOrdner = join(wurzel, 'tests', 'ic-reihe');
const katalog = katalogLesen();

const UI_TRAN = {
  art: 'tran',
  t_stop: 0.02,
  t_schritt: 5e-5,
  verfahren: 'trapez',
  start: 'arbeitspunkt',
};

const AUFBAUTEN = [
  { ordner: 'ic-01-cd4011ub-zwei-taster-ein-nand', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-02-cd4018b-takt-durch-2-4-und-8', opZustand: 'geloest', ersatzIcs: ['U1', 'U2', 'U3'], nichtSim: [] },
  { ordner: 'ic-03-sn7410-drei-eingaenge', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: ['U2'] },
  { ordner: 'ic-04-ne555-rechtecktakt', opZustand: 'nicht_konvergiert', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-05-lm358-spannungsfolger', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-06-lm324-doppelte-spannung', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-07-lm386-einen-impuls-verstaerken', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-08-lm393-ueber-oder-unter-der-schwelle', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-09-ne5532-das-vorzeichen-umkehren', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-10-pc817-mit-licht-schalten', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-11-ua741-zwei-signale-addieren', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-12-uln2003a-last-gegen-masse-schalten', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-13-uln2803a-zwei-unabhaengige-kanaele', opZustand: 'geloest', ersatzIcs: ['U1'], nichtSim: [] },
  { ordner: 'ic-14-wl431-pruefpunkte-ohne-pinzuordnung', opZustand: 'geloest', ersatzIcs: [], nichtSim: ['U1'] },
];

function ladeVoll(ordner) {
  const roh = JSON.parse(readFileSync(join(reiheOrdner, ordner, 'aufbau.json'), 'utf8'));
  return aufbauVollstaendig(roh, katalog);
}

test('Alle 14 Aufbauten (ic-01 bis ic-14) sind unter tests/ic-reihe/ vollständig vorhanden', () => {
  const vorhanden = readdirSync(reiheOrdner).filter((n) => n.startsWith('ic-')).sort();
  assert.deepEqual(
    vorhanden,
    AUFBAUTEN.map((a) => a.ordner),
  );
});

test('Alle 14 Aufbauten rechnen OP und Oberflächen-TRAN (20 ms, 50 µs, trapez, start: arbeitspunkt) mit Kirchhoff und Elementreihen', async () => {
  for (const fall of AUFBAUTEN) {
    const voll = ladeVoll(fall.ordner);
    const op = await kernSimulieren(voll, { art: 'op' });
    assert.equal(op.kern, '0.3.0', `${fall.ordner}: OP kern`);
    assert.equal(op.zustand, fall.opZustand, `${fall.ordner}: OP zustand`);

    // Nicht simulierte Teile ehrlich gemeldet
    const nsIds = (op.nicht_simuliert ?? []).map((x) => x.bauteil).sort();
    assert.deepEqual(nsIds, [...fall.nichtSim].sort(), `${fall.ordner}: nicht_simuliert`);

    // Oberflächen-Zeitbereich muss für ALLE 14 Aufbauten (inkl. astabilem ic-04!) lösen
    const tr = await kernSimulieren(voll, UI_TRAN);
    assert.equal(tr.kern, '0.3.0', `${fall.ordner}: TRAN kern`);
    assert.equal(tr.zustand, 'geloest', `${fall.ordner}: TRAN muss geloest sein`);
    assert.equal(tr.zeit.length, 401, `${fall.ordner}: 0..20 ms in 50-µs-Schritten = 401 Punkte`);
    assert.equal(tr.zeit[0], 0);
    assert.ok(Math.abs(tr.zeit.at(-1) - 0.02) < 1e-12);

    // Für jedes IC mit Ersatzschaltung: Pinströme, Elemente, extreme und Kirchhoff in OP und TRAN
    for (const icId of fall.ersatzIcs) {
      const btOp = op.bauteile.find((b) => b.id === icId);
      assert.ok(btOp, `${fall.ordner}: ${icId} fehlt in OP`);
      assert.equal(btOp.modellstufe, 'ersatzschaltung', `${fall.ordner}.${icId}: OP modellstufe`);
      assert.ok(btOp.elemente.length >= 1, `${fall.ordner}.${icId}: elemente[] leer`);

      if (op.zustand === 'geloest') {
        const pinStroeme = btOp.groessen.filter((g) => g.name.startsWith('I_') && typeof g.wert === 'number');
        assert.ok(pinStroeme.length >= 4, `${fall.ordner}.${icId}: OP Pinströme fehlen`);
        const sumOp = pinStroeme.reduce((a, g) => a + g.wert, 0);
        const skalaOp = Math.max(...pinStroeme.map((g) => Math.abs(g.wert)), 1e-3);
        assert.ok(
          Math.abs(sumOp) <= 1e-9 + 1e-5 * skalaOp,
          `${fall.ordner}.${icId}: OP Kirchhoff verletzt (Σ I_pin = ${sumOp} A)`,
        );
      }

      const btTr = tr.bauteile.find((b) => b.id === icId);
      assert.ok(btTr && btTr.modellstufe === 'ersatzschaltung', `${fall.ordner}.${icId}: TRAN modellstufe`);
      const pinNamen = Object.keys(btTr.pins);
      for (const p of pinNamen) {
        const key = `${icId}.${p}`;
        assert.equal(tr.stroeme[key]?.length, tr.zeit.length, `${fall.ordner}: TRAN stroeme[${key}]`);
        assert.ok(
          tr.extreme.stroeme[key] && typeof tr.extreme.stroeme[key].max === 'number',
          `${fall.ordner}: TRAN extreme.stroeme[${key}]`,
        );
      }
      // Jedes Element muss mindestens eine Reihe in tr.elemente und tr.extreme.elemente liefern
      for (const el of btTr.elemente) {
        const praefix = `${el.id}.`;
        const gefunden = Object.keys(tr.elemente).filter((k) => k.startsWith(praefix));
        assert.ok(gefunden.length >= 1, `${fall.ordner}: TRAN elemente für ${el.id} fehlen`);
        for (const ek of gefunden) {
          assert.equal(tr.elemente[ek].length, tr.zeit.length, `${fall.ordner}: elemente[${ek}] Länge`);
          assert.ok(
            tr.extreme.elemente[ek] && typeof tr.extreme.elemente[ek].max === 'number',
            `${fall.ordner}: extreme.elemente[${ek}]`,
          );
        }
      }
      // Kirchhoff in TRAN über Anfang, Mitte und Ende
      for (const idx of [0, 200, tr.zeit.length - 1]) {
        const werte = pinNamen.map((p) => tr.stroeme[`${icId}.${p}`][idx]);
        const sum = werte.reduce((a, b) => a + b, 0);
        const skala = Math.max(...werte.map((v) => Math.abs(v)), 1e-3);
        assert.ok(
          Math.abs(sum) <= 1e-8 + 1e-5 * skala,
          `${fall.ordner}.${icId}: TRAN Kirchhoff bei idx=${idx} verletzt (Σ I_pin = ${sum} A)`,
        );
      }
    }
  }
});

test('ic-04 NE555 astabil: Oberflächen-TRAN mit start: arbeitspunkt startet dokumentiert ab Einschaltzustand und trifft Ladeformel', async () => {
  const voll = ladeVoll('ic-04-ne555-rechtecktakt');

  const op = await kernSimulieren(voll, { art: 'op' });
  assert.equal(op.zustand, 'nicht_konvergiert');
  assert.ok(
    op.pruefungen.some((p) => p.stufe === 'fehler' && p.text.includes('astabil') && p.text.includes('tran')),
    'OP muss astabile Schaltung mit Hinweis auf tran melden',
  );

  const tr = await kernSimulieren(voll, UI_TRAN);
  assert.equal(tr.zustand, 'geloest');
  assert.ok(
    tr.pruefungen.some(
      (p) =>
        p.stufe === 'hinweis' &&
        p.text.includes('astabil') &&
        p.text.includes('Kondensatoren entladen') &&
        p.text.includes('Kippstufen/Zähler') &&
        p.text.includes('C2') &&
        p.text.includes('vorgeladen'),
    ),
    `TRAN muss dokumentierten Einschalt-Hinweis inkl. C2 melden, war: ${JSON.stringify(tr.pruefungen)}`,
  );

  const u1 = tr.bauteile.find((b) => b.id === 'U1');
  const uC = tr.netze[u1.pins['2']];
  const uOut = tr.netze[u1.pins['3']];
  const uCont = tr.netze[u1.pins['5']];

  // Geschlossene Ladeformel für C1 = 100 µF über R1 = R2 = 10 kΩ ab U_C(0) = 0 V bei 9 V
  const vcc = 9.0;
  const ra = 10000.0;
  const rb = 10000.0;
  const c = 1e-4;
  const gOff = 2e-8 / 15.0;
  const iNet = 5e-7 - 3e-8;
  const raEff = 1 / (1 / ra + gOff);
  const rLade = raEff + rb;
  const uThH = (vcc * raEff) / ra + iNet * rLade;
  const uCSoll = uThH * (1 - Math.exp(-0.02 / (rLade * c)));
  // Geschlossener Batteriestrom bei t = 0 (C2 vorgeladen -> I_C2 = 0; C1 entladen -> I_R1 ≈ 0,45 mA):
  // I_ruhe_high (2 mA) + 9V/15kΩ (0,6 mA) + I_RST_high (0,1 mA) + I_TRIG (0,5 µA) + I_R1
  const iR1_0 = vcc / (ra + 1 / (1 / rb + gOff));
  const iB1Soll = 0.002 + vcc / 15000.0 + 0.0001 + 5e-7 + iR1_0;

  assert.ok(Math.abs(uC[0]) < 1e-3, `U_C1(0) ≈ 0 V (entladen), war ${uC[0]} V`);
  assert.ok(
    Math.abs(uC.at(-1) - uCSoll) / uCSoll < 1e-3,
    `U_C1(20 ms) = ${uC.at(-1)} V vs Soll ${uCSoll} V`,
  );
  assert.ok(Math.abs(uCont.at(-1) - 6.0) < 1e-2, `CONT = 6 V, war ${uCont.at(-1)} V`);
  assert.ok(Math.abs(uOut.at(-1) - 8.1) < 0.05, `OUT = 8,1 V (HIGH), war ${uOut.at(-1)} V`);
  assert.ok(
    Math.abs(tr.extreme.elemente['U1/FF.U_Q'].max - 8.1) < 0.05,
    'U1/FF.U_Q extreme muss HIGH-Pegel zeigen',
  );
  // Keine nicht bestimmbare 2,41-kA-Einschaltspitze an B1 bei offenem R_i!
  assert.ok(
    Math.abs(tr.stroeme.B1[0] - iB1Soll) / iB1Soll < 1e-3,
    `I(B1, t=0) = ${tr.stroeme.B1[0]} A vs Soll ${iB1Soll} A`,
  );
  assert.ok(Math.abs(tr.stroeme.C2[0]) < 1e-6, `I(C2, t=0) muss 0 A sein, war ${tr.stroeme.C2[0]} A`);
  assert.ok(
    tr.extreme.stroeme.B1.max <= iB1Soll * 1.005,
    `extreme.stroeme.B1.max darf keine Spitze über Ruhe-/Ladestrom zeigen: ${tr.extreme.stroeme.B1.max} A vs ${iB1Soll} A`,
  );
});

test('ic-04 NE555: mit bekanntem R_i wird Einschaltspitze gerechnet; 10 s / 50 µs meldet max_punkte mit t_schritt-Vorschlag', async () => {
  const voll = ladeVoll('ic-04-ne555-rechtecktakt');

  // 1. Mit bekanntem R_i = 2,0 Ω an B1: C2 startet bei 0 V, Einschaltspitze = U / (R_i + R_Leitung)
  const mitRi = structuredClone(voll);
  mitRi.bauteile.find((b) => b.id === 'B1').werte.R_i = { wert: 2.0, quelle: 'gemessen' };
  const trRi = await kernSimulieren(mitRi, UI_TRAN);
  assert.equal(trRi.zustand, 'geloest');
  assert.ok(
    !trRi.pruefungen.some((p) => p.text.includes('vorgeladen')),
    'Mit bekanntem R_i darf kein Kondensator automatisch vorgeladen werden',
  );
  // Leitungsweg in ic-04 hat R_Leitung ≈ 3,74 mΩ (< 10 mΩ), daher I_spitze = 9 V / (2,0 Ω + R_Leitung) ≈ 4,492 A
  const iSpitze = trRi.stroeme.B1[0];
  assert.ok(
    iSpitze > 9.0 / 2.02 && iSpitze < 9.0 / 2.0,
    `Einschaltspitze mit R_i=2 Ω erwartet knapp unter 4,5 A, war ${iSpitze} A`,
  );
  assert.ok(
    Math.abs(trRi.extreme.stroeme.B1.max - iSpitze) / iSpitze < 1e-3,
    `extreme.B1.max muss Einschaltspitze ${iSpitze} A tragen`,
  );

  // 2. Langer Lauf 10 s mit t_schritt = 50 µs (200 001 Punkte > 20 000): klare Meldung mit t_schritt-Vorschlag
  await assert.rejects(
    () =>
      kernSimulieren(voll, {
        art: 'tran',
        t_stop: 10,
        t_schritt: 5e-5,
        verfahren: 'trapez',
        start: 'arbeitspunkt',
      }),
    (err) => {
      assert.equal(err.code, 400);
      assert.match(err.message, /200001/);
      assert.match(err.message, /max_punkte \(20000\)/);
      assert.match(err.message, /t_schritt >= 1 ms/);
      return true;
    },
  );

  // 3. Mit dem vorgeschlagenen t_schritt = 1 ms über 10 s läuft ic-04 sauber durch (≥ 4 Perioden, keine kA-Spitze)
  const tr10 = await kernSimulieren(voll, {
    art: 'tran',
    t_stop: 10,
    t_schritt: 1e-3,
    verfahren: 'trapez',
    start: 'arbeitspunkt',
  });
  assert.equal(tr10.zustand, 'geloest');
  assert.equal(tr10.zeit.length, 10001);
  assert.ok(
    Math.abs(tr10.extreme.stroeme.C2.max) < 1e-6 && Math.abs(tr10.extreme.stroeme.C2.min) < 1e-6,
    `C2 darf im 10-s-Lauf keine Einschaltspitze tragen: ${JSON.stringify(tr10.extreme.stroeme.C2)}`,
  );
  assert.ok(
    tr10.extreme.stroeme.B1.max < 0.5 && tr10.extreme.stroeme.B1.t_max > 2.0,
    `10-s-Lauf darf keinen Einschaltstoß bei t=0 enthalten (nur Schalt-Querstrom > 2 s): ${JSON.stringify(tr10.extreme.stroeme.B1)}`,
  );
});

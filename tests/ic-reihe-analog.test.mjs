// Jeder Aufbau rechnet op (und tran, wo der Aufbau einen Verlauf hat); Sollwerte der Schaltungsfunktion
// werden aus geschlossenen Formeln mit den Werten des jeweiligen Aufbaus berechnet, Kirchhoff (Σ I_pin = 0)
// wird für jedes simulierte IC geprüft und nicht modellierte Teile (ic-14 Platzhalter, Abwärtswandler-Modul)
// erscheinen mit Grund in nicht_simuliert.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kernProgramm } from '../werkzeuge/kern.mjs';
import * as O from '../werkzeuge/ohmwerk.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const icReiheDir = join(wurzel, 'tests', 'ic-reihe');
const ohneKern = !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';

const U_T = (1.380649e-23 * 300.15) / 1.602176634e-19;
const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-ic-reihe-'));
let altLager;
let laufNr = 0;

before(() => {
  altLager = process.env.ENGINE_LAGER_ORDNER;
  process.env.ENGINE_LAGER_ORDNER = tmp;
});

after(() => {
  if (altLager === undefined) delete process.env.ENGINE_LAGER_ORDNER;
  else process.env.ENGINE_LAGER_ORDNER = altLager;
  rmSync(tmp, { recursive: true, force: true });
});

function ladeAufbau(ordner) {
  return JSON.parse(readFileSync(join(icReiheDir, ordner, 'aufbau.json'), 'utf8'));
}

function teilWert(aufbau, id, schluessel) {
  const bt = aufbau.bauteile.find((b) => b.id === id);
  assert.ok(bt, `Bauteil ${id} fehlt im Aufbau`);
  const w = bt.werte?.[schluessel];
  const val = typeof w === 'object' && w !== null ? w.wert : w;
  assert.equal(typeof val, 'number', `${id}.${schluessel} ist keine Zahl`);
  return val;
}

async function simuliereKopie(ordner, { taster = {}, analyse = { art: 'op' } } = {}) {
  const aufbau = ladeAufbau(ordner);
  for (const bt of aufbau.bauteile) {
    if (taster[bt.id] !== undefined) {
      if (typeof taster[bt.id] === 'string') bt.zustand = taster[bt.id];
      else Object.assign(bt, taster[bt.id]);
    }
  }
  const id = `lauf-${++laufNr}-${ordner.slice(0, 32)}`;
  const dir = join(tmp, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'aufbau.json'), JSON.stringify(aufbau));
  const res = await O.simulieren(id, { analyse });
  return { aufbau, res };
}

function netzSpannung(res, punkt) {
  const n = res.netze.find((x) => x.punkte.includes(punkt));
  assert.ok(n, `Netz mit Punkt ${punkt} nicht gefunden`);
  assert.equal(typeof n.spannung, 'number', `Netz ${n.id} (${punkt}) unbestimmt`);
  return n.spannung;
}

function groesse(bt, name) {
  const g = bt.groessen.find((x) => x.name === name);
  assert.ok(g, `Größe ${bt.id}.${name} fehlt`);
  return g.wert;
}

function pruefeKirchhoffOp(res, icId = 'U1') {
  const ic = res.bauteile.find((b) => b.id === icId);
  assert.ok(ic, `IC ${icId} fehlt im Ergebnis`);
  assert.equal(ic.modellstufe, 'ersatzschaltung', `${icId} muss mit modellstufe "ersatzschaltung" rechnen`);
  const pinI = ic.groessen.filter((g) => g.name.startsWith('I_'));
  assert.ok(pinI.length > 0, `${icId} hat keine Pinströme`);
  const sum = pinI.reduce((s, g) => s + g.wert, 0);
  const skala = Math.max(1e-3, ...pinI.map((g) => Math.abs(g.wert)));
  assert.ok(
    Math.abs(sum) < 1e-5 * skala + 1e-9,
    `${icId}: Kirchhoff verletzt (Σ I_pin = ${sum.toExponential(3)} A bei Skala ${skala.toExponential(3)} A)`
  );
  return ic;
}

function pruefeKirchhoffTran(res, icId, pinNamen) {
  const reihen = pinNamen.map((p) => res.stroeme[`${icId}.${p}`]);
  assert.ok(reihen.every(Array.isArray), `${icId}: Pin-Stromreihen fehlen in tran`);
  const n = reihen[0].length;
  for (let k = 0; k < n; k++) {
    let sum = 0;
    let skala = 1e-3;
    for (const r of reihen) {
      sum += r[k];
      skala = Math.max(skala, Math.abs(r[k]));
    }
    assert.ok(
      Math.abs(sum) < 1e-4 * skala + 1e-8,
      `${icId}: TRAN Kirchhoff bei Schritt ${k} verletzt (Σ I_pin = ${sum.toExponential(3)} A)`
    );
  }
}

function nahe(name, ist, soll, rel = 1e-3, abs = 1e-4) {
  const tol = rel * Math.max(Math.abs(ist), Math.abs(soll)) + abs;
  assert.ok(
    Math.abs(ist - soll) <= tol,
    `${name}: ist=${ist}, soll=${soll} (Diff=${Math.abs(ist - soll).toExponential(3)}, Tol=${tol.toExponential(3)})`
  );
}

function loeseLedStrom(uQ, rVor, is, n, rs) {
  const rGes = rVor + rs;
  let i = Math.max(1e-6, (uQ - 1.1) / rGes);
  for (let k = 0; k < 80; k++) {
    const f = n * U_T * Math.log(i / is + 1) + i * rGes - uQ;
    const df = (n * U_T) / (i + is) + rGes;
    const di = -f / df;
    i = Math.max(1e-15, i + di);
    if (Math.abs(di) <= 1e-14 * Math.max(1, i)) break;
  }
  return i;
}

test('ic-05 LM358 Spannungsfolger: Teiler gepuffert, Ruhestrom und Kirchhoff', { skip: ohneKern }, async () => {
  const { aufbau, res } = await simuliereKopie('ic-05-lm358-spannungsfolger');
  assert.equal(res.zustand, 'geloest');
  assert.equal(res.kern, '0.3.0');
  assert.deepEqual(res.nicht_simuliert, []);
  const u1 = pruefeKirchhoffOp(res, 'U1');

  const uB = teilWert(aufbau, 'B1', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const uTeiler = uB * (r2 / (r1 + r2));
  const aOl = 1e5;
  const uFolgerSoll = uTeiler / (1 + 1 / aOl);

  nahe('U1.3 Teiler', netzSpannung(res, 'U1.3'), uTeiler, 1e-4, 1e-4);
  nahe('U1.1 Spannungsfolger A', netzSpannung(res, 'U1.1'), uFolgerSoll, 1e-4, 1e-4);
  nahe('U1.7 Spannungsfolger B', netzSpannung(res, 'U1.7'), uFolgerSoll, 1e-4, 1e-4);
  nahe('U1.I_8 Ruhestrom', groesse(u1, 'I_8'), 0.0006, 1e-3, 1e-6);
});

test('ic-06 LM324 Doppelte Spannung: alter verbinder-Aufbau rechnet Verstärkung 2 mit Ersatzschaltung', { skip: ohneKern }, async () => {
  const { aufbau, res } = await simuliereKopie('ic-06-lm324-doppelte-spannung');
  assert.equal(res.zustand, 'geloest');
  assert.deepEqual(res.nicht_simuliert, []);
  const u1 = pruefeKirchhoffOp(res, 'U1');

  const uB = teilWert(aufbau, 'B1', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const r3 = teilWert(aufbau, 'R3', 'R');
  const r4 = teilWert(aufbau, 'R4', 'R');
  const r5 = teilWert(aufbau, 'R5', 'R');
  const uEin = uB * (r3 / (r1 + r2 + r3));
  const vIdeal = 1 + r4 / r5;
  const aOl = 1e5;
  const uAusSoll = (uEin * vIdeal) / (1 + vIdeal / aOl);

  nahe('U1.3 Eingang (1/3 U_B)', netzSpannung(res, 'U1.3'), uEin, 1e-4, 1e-4);
  nahe('U1.1 Ausgang (Verstärkung 2)', netzSpannung(res, 'U1.1'), uAusSoll, 1e-4, 1e-4);
  // Versorgungsstrom an Pin 4 = I_ruhe (0,7 mA) + Ausgangsstrom über R4+R5
  const iAusSoll = uAusSoll / (r4 + r5);
  nahe('U1.I_4 (V+) = I_ruhe + I_aus', groesse(u1, 'I_4'), 0.0007 + iAusSoll, 1e-3, 1e-6);
  // Ungenutzte Puffer B, C, D folgen U_ein
  nahe('U1.7 Puffer B', netzSpannung(res, 'U1.7'), uEin, 1e-4, 1e-4);
  nahe('U1.8 Puffer C', netzSpannung(res, 'U1.8'), uEin, 1e-4, 1e-4);
  nahe('U1.14 Puffer D', netzSpannung(res, 'U1.14'), uEin, 1e-4, 1e-4);
});

test('ic-07 LM386 Impulsverstärkung: OP Ruhepunkt V_S/2 und TRAN verstärkter Impuls über Koppel-Elko', { skip: ohneKern }, async () => {
  const { aufbau, res: op } = await simuliereKopie('ic-07-lm386-einen-impuls-verstaerken');
  assert.equal(op.zustand, 'geloest');
  assert.deepEqual(op.nicht_simuliert, []);
  pruefeKirchhoffOp(op, 'U1');

  const uB = teilWert(aufbau, 'B1', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const r3 = teilWert(aufbau, 'R3', 'R');
  const rInLm386 = 50000;
  // Ruhepunkt bei T1 = los: V_OUT = V_S / 2
  nahe('LM386 Ruhepunkt U1.5 = U_B/2', netzSpannung(op, 'U1.5'), uB / 2, 1e-3, 2e-3);
  nahe('LM386 BYPASS U1.7 = U_B/2', netzSpannung(op, 'U1.7'), uB / 2, 1e-3, 2e-3);
  nahe('Last R3 im DC-Ruhezustand = 0 V', groesse(op.bauteile.find((b) => b.id === 'R3'), 'U'), 0, 1e-3, 1e-4);

  // Zeitbereich (tran): Taster T1 drückt bei t = 1 ms und lässt bei t = 10 ms los
  const { res: tr } = await simuliereKopie('ic-07-lm386-einen-impuls-verstaerken', {
    taster: { T1: { zustand: 'los', ereignisse: [{ t: 1e-3, zustand: 'gedrueckt' }, { t: 10e-3, zustand: 'los' }] } },
    analyse: { art: 'tran', t_stop: 15e-3, t_schritt: 2e-4 },
  });
  assert.equal(tr.zustand, 'geloest');
  assert.deepEqual(tr.nicht_simuliert, []);
  pruefeKirchhoffTran(tr, 'U1', ['1', '2', '3', '4', '5', '6', '7', '8']);

  // Eingangsimpuls am Spannungsteiler R1 / (R2 || 50 kΩ), verstärkt um Faktor 20
  const r2Eff = (r2 * rInLm386) / (r2 + rInLm386);
  const uEinImpuls = uB * (r2Eff / (r1 + r2Eff));
  const deltaU5Soll = 20 * uEinImpuls;
  const n5 = tr.netzliste.find((n) => n.punkte.includes('U1.5')).id;
  const nLast = tr.netzliste.find((n) => n.punkte.includes('C2.-')).id;
  const u5Ruhe = tr.netze[n5][0];
  nahe('LM386 TRAN Verstärkung 20 an U1.5', tr.extreme.netze[n5].max - u5Ruhe, deltaU5Soll, 3e-2, 5e-3);
  // Über 100-µF-Elko C2 an R3 = 20 Ω erscheint erst der positive, beim Loslassen der negative Impuls
  nahe('LM386 TRAN positiver Impuls an R3', tr.extreme.netze[nLast].max, deltaU5Soll, 5e-2, 1e-2);
  nahe('LM386 TRAN negativer Impuls an R3', tr.extreme.netze[nLast].min, -deltaU5Soll, 8e-2, 1e-2);
  assert.ok(r3 > 0);
});

test('ic-08 LM393 Komparatorschwelle: beide Kanäle kippen gegensinnig bei T1', { skip: ohneKern }, async () => {
  // Ruhezustand (T1 los): Eingang 0 V < Schwelle 3 V -> Kanal A low_aktiv, Kanal B hochohmig
  const { aufbau, res: opLos } = await simuliereKopie('ic-08-lm393-ueber-oder-unter-der-schwelle');
  assert.equal(opLos.zustand, 'geloest');
  assert.deepEqual(opLos.nicht_simuliert, []);
  const u1Los = pruefeKirchhoffOp(opLos, 'U1');

  const uB = teilWert(aufbau, 'B1', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const r3 = teilWert(aufbau, 'R3', 'R');
  const r4 = teilWert(aufbau, 'R4', 'R');
  const r5 = teilWert(aufbau, 'R5', 'R');
  const uSchwelle = uB * (r3 / (r1 + r2 + r3));
  const uEinGedrueckt = uB * (r5 / (r4 + r5));

  nahe('Schwelle U1.2 (los)', netzSpannung(opLos, 'U1.2'), uSchwelle, 1e-4, 1e-4);
  assert.equal(u1Los.elemente.find((e) => e.id === 'U1/A').zustand, 'low_aktiv');
  assert.equal(u1Los.elemente.find((e) => e.id === 'U1/B').zustand, 'hochohmig');
  assert.ok(netzSpannung(opLos, 'U1.1') < 0.2, 'Kanal A muss bei 0 V < 3 V nach Masse ziehen');
  nahe('Kanal B hochohmig = U_B', netzSpannung(opLos, 'U1.7'), uB, 1e-4, 1e-4);

  // Gedrückt (T1 gedrueckt): Eingang 4,5 V > Schwelle 3 V -> Kanal A hochohmig, Kanal B low_aktiv
  const { res: opAn } = await simuliereKopie('ic-08-lm393-ueber-oder-unter-der-schwelle', { taster: { T1: 'gedrueckt' } });
  assert.equal(opAn.zustand, 'geloest');
  const u1An = pruefeKirchhoffOp(opAn, 'U1');
  nahe('Eingang U1.3 (gedrückt)', netzSpannung(opAn, 'U1.3'), uEinGedrueckt, 1e-4, 1e-4);
  assert.equal(u1An.elemente.find((e) => e.id === 'U1/A').zustand, 'hochohmig');
  assert.equal(u1An.elemente.find((e) => e.id === 'U1/B').zustand, 'low_aktiv');
  nahe('Kanal A hochohmig = U_B', netzSpannung(opAn, 'U1.1'), uB, 1e-4, 1e-4);
  assert.ok(netzSpannung(opAn, 'U1.7') < 0.2, 'Kanal B muss bei 4,5 V > 3 V nach Masse ziehen');
});

test('ic-09 NE5532 Vorzeichenumkehr: +3 V gepuffert und exakt auf −3 V invertiert', { skip: ohneKern }, async () => {
  const { aufbau, res } = await simuliereKopie('ic-09-ne5532-das-vorzeichen-umkehren');
  assert.equal(res.zustand, 'geloest');
  assert.deepEqual(res.nicht_simuliert, []);
  const u1 = pruefeKirchhoffOp(res, 'U1');

  const uB1 = teilWert(aufbau, 'B1', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const r3 = teilWert(aufbau, 'R3', 'R');
  const r4 = teilWert(aufbau, 'R4', 'R');
  const r5 = teilWert(aufbau, 'R5', 'R');
  const uRef = uB1 * (r3 / (r1 + r2 + r3));
  const uInvSoll = -uRef * (r5 / r4);

  nahe('NE5532 A Puffer +3 V', netzSpannung(res, 'U1.1'), uRef, 2e-4, 2e-4);
  nahe('NE5532 B Invertierer −3 V', netzSpannung(res, 'U1.7'), uInvSoll, 2e-4, 2e-4);
  const iLast = uRef / r4;
  nahe('NE5532 I_8 (V+) = I_ruhe + I_last', groesse(u1, 'I_8'), 0.008 + iLast, 1e-3, 1e-5);
  nahe('NE5532 I_4 (V−) = −(I_ruhe + I_last)', groesse(u1, 'I_4'), -(0.008 + iLast), 1e-3, 1e-5);
});

test('ic-10 PC817 Optokoppler: galvanische Trennung, Sperren/Sättigung in OP und TRAN', { skip: ohneKern }, async () => {
  // Ruhezustand (T1 los): LED stromlos, Transistor sperrt -> Ausgang auf U_B2 = 3 V
  const { aufbau, res: opAus } = await simuliereKopie('ic-10-pc817-mit-licht-schalten');
  assert.equal(opAus.zustand, 'geloest');
  assert.deepEqual(opAus.nicht_simuliert, []);
  pruefeKirchhoffOp(opAus, 'U1');

  const uB1 = teilWert(aufbau, 'B1', 'U');
  const uB2 = teilWert(aufbau, 'B2', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const r3 = teilWert(aufbau, 'R3', 'R');
  const r4 = teilWert(aufbau, 'R4', 'R');
  const rVor = 1 / (1 / r1 + 1 / r2 + 1 / r3);
  // Zwei galvanisch getrennte Stromkreise im Ergebnis
  const kreisPrim = opAus.netze.find((n) => n.punkte.includes('U1.1')).kreis;
  const kreisSek = opAus.netze.find((n) => n.punkte.includes('U1.4')).kreis;
  assert.notEqual(kreisPrim, kreisSek, 'PC817 muss Primär- und Sekundärkreis galvanisch trennen');
  nahe('PC817 sperrend U_CE = U_B2', netzSpannung(opAus, 'U1.4'), uB2, 1e-5, 1e-4);

  // Gedrückt (T1 gedrueckt): LED leitet mit geschlossen berechnetem I_F, Fototransistor sättigt
  const { res: opAn } = await simuliereKopie('ic-10-pc817-mit-licht-schalten', { taster: { T1: 'gedrueckt' } });
  assert.equal(opAn.zustand, 'geloest');
  const u1An = pruefeKirchhoffOp(opAn, 'U1');
  const ifSoll = loeseLedStrom(uB1, rVor, 8.36689e-14, 1.75828, 3.39409);
  nahe('PC817 I_F (geschlossene Shockley-Rechnung)', groesse(u1An, 'I_1'), ifSoll, 1e-3, 1e-6);
  // Galvanische Trennung auch bei aktivem Strom: I_1 + I_2 = 0 und I_3 + I_4 = 0 separat
  assert.ok(Math.abs(groesse(u1An, 'I_1') + groesse(u1An, 'I_2')) < 1e-10);
  assert.ok(Math.abs(groesse(u1An, 'I_3') + groesse(u1An, 'I_4')) < 1e-10);
  const okEl = u1An.elemente.find((e) => e.id === 'U1/OK');
  assert.equal(okEl.zustand, 'saettigung');
  const uCeSatt = netzSpannung(opAn, 'U1.4');
  const iCSatt = (uB2 - uCeSatt) / r4;
  const uK = 0.1 / Math.atanh(0.2);
  nahe('PC817 Sättigungskennlinie', iCSatt, 1.1 * ifSoll * Math.tanh(uCeSatt / uK), 2e-3, 1e-6);
  assert.ok(uCeSatt < 0.15, `PC817 muss bei R4=10kΩ tief sättigen, war ${uCeSatt} V`);

  // TRAN: Schaltvorgang über die galvanische Trennung
  const { res: tr } = await simuliereKopie('ic-10-pc817-mit-licht-schalten', {
    taster: { T1: { zustand: 'los', ereignisse: [{ t: 1e-3, zustand: 'gedrueckt' }] } },
    analyse: { art: 'tran', t_stop: 3e-3, t_schritt: 2e-4 },
  });
  assert.equal(tr.zustand, 'geloest');
  pruefeKirchhoffTran(tr, 'U1', ['1', '2', '3', '4']);
  const nAus = tr.netzliste.find((n) => n.punkte.includes('U1.4')).id;
  nahe('PC817 TRAN Start (aus)', tr.netze[nAus][0], uB2, 1e-3, 1e-3);
  assert.ok(tr.netze[nAus].at(-1) < 0.15, 'PC817 TRAN Ende muss gesättigt sein');
});

test('ic-11 UA741 Summierer: +9 V und −9 V einzeln und gemeinsam addiert', { skip: ohneKern }, async () => {
  const { aufbau, res: op0 } = await simuliereKopie('ic-11-ua741-zwei-signale-addieren');
  assert.equal(op0.zustand, 'geloest');
  assert.deepEqual(op0.nicht_simuliert, []);
  pruefeKirchhoffOp(op0, 'U1');
  nahe('UA741 Ruhe (T1/T2 los) = 0 V', netzSpannung(op0, 'U1.6'), 0, 1e-3, 1e-4);

  const uB1 = teilWert(aufbau, 'B1', 'U');
  const uB2 = teilWert(aufbau, 'B2', 'U');
  const r1 = teilWert(aufbau, 'R1', 'R');
  const r2 = teilWert(aufbau, 'R2', 'R');
  const r3 = teilWert(aufbau, 'R3', 'R');
  const r4 = teilWert(aufbau, 'R4', 'R');
  const r5 = teilWert(aufbau, 'R5', 'R');

  const uT1Soll = -uB1 * (r5 / (r1 + r2));
  const uT2Soll = +uB2 * (r5 / (r3 + r4));
  const uBeideSoll = uT1Soll + uT2Soll;

  const { res: op1 } = await simuliereKopie('ic-11-ua741-zwei-signale-addieren', { taster: { T1: 'gedrueckt' } });
  pruefeKirchhoffOp(op1, 'U1');
  nahe('UA741 nur T1 (−4,5 V)', netzSpannung(op1, 'U1.6'), uT1Soll, 5e-4, 5e-4);

  const { res: op2 } = await simuliereKopie('ic-11-ua741-zwei-signale-addieren', { taster: { T2: 'gedrueckt' } });
  pruefeKirchhoffOp(op2, 'U1');
  nahe('UA741 nur T2 (+4,5 V)', netzSpannung(op2, 'U1.6'), uT2Soll, 5e-4, 5e-4);

  const { res: op12 } = await simuliereKopie('ic-11-ua741-zwei-signale-addieren', { taster: { T1: 'gedrueckt', T2: 'gedrueckt' } });
  pruefeKirchhoffOp(op12, 'U1');
  nahe('UA741 T1 + T2 heben sich zu 0 V auf', netzSpannung(op12, 'U1.6'), uBeideSoll, 1e-3, 1e-3);
});

test('ic-12 ULN2003A Darlington-Last: sperrt bei T1=los, sättigt bei T1=gedrueckt (OP und TRAN)', { skip: ohneKern }, async () => {
  const { aufbau, res: opAus } = await simuliereKopie('ic-12-uln2003a-last-gegen-masse-schalten');
  assert.equal(opAus.zustand, 'geloest');
  assert.deepEqual(opAus.nicht_simuliert, []);
  pruefeKirchhoffOp(opAus, 'U1');

  const uB2 = teilWert(aufbau, 'B2', 'U');
  const r2 = teilWert(aufbau, 'R2', 'R');
  nahe('ULN2003A aus: Ausgang auf U_B2', netzSpannung(opAus, 'U1.16'), uB2, 1e-4, 1e-3);

  const { res: opAn } = await simuliereKopie('ic-12-uln2003a-last-gegen-masse-schalten', { taster: { T1: 'gedrueckt' } });
  assert.equal(opAn.zustand, 'geloest');
  pruefeKirchhoffOp(opAn, 'U1');
  const uAusAn = netzSpannung(opAn, 'U1.16');
  assert.ok(uAusAn > 0.5 && uAusAn < 1.0, `Darlington-Sättigung bei ~0,8 mA muss im typischen Bereich 0,5–1,0 V liegen, war ${uAusAn} V`);
  nahe('Laststrom R2.I = (U_B2 − U_CE)/R2', groesse(opAn.bauteile.find((b) => b.id === 'R2'), 'I'), (uB2 - uAusAn) / r2, 1e-4, 1e-6);

  // TRAN: Taster schaltet die 9-V-Last ein
  const { res: tr } = await simuliereKopie('ic-12-uln2003a-last-gegen-masse-schalten', {
    taster: { T1: { zustand: 'los', ereignisse: [{ t: 1e-3, zustand: 'gedrueckt' }] } },
    analyse: { art: 'tran', t_stop: 3e-3, t_schritt: 2e-4 },
  });
  assert.equal(tr.zustand, 'geloest');
  const n16 = tr.netzliste.find((n) => n.punkte.includes('U1.16')).id;
  nahe('ULN2003A TRAN Start (aus)', tr.netze[n16][0], uB2, 1e-3, 1e-3);
  nahe('ULN2003A TRAN Ende (ein)', tr.netze[n16].at(-1), uAusAn, 1e-2, 5e-3);
});

test('ic-13 ULN2803A Zwei unabhängige Kanäle: Ch1 (T1) und Ch8 (T2) schalten ohne Übersprechen', { skip: ohneKern }, async () => {
  const { aufbau, res: op0 } = await simuliereKopie('ic-13-uln2803a-zwei-unabhaengige-kanaele');
  assert.equal(op0.zustand, 'geloest');
  assert.deepEqual(op0.nicht_simuliert, []);
  pruefeKirchhoffOp(op0, 'U1');
  const uB2 = teilWert(aufbau, 'B2', 'U');
  nahe('ULN2803A beide aus Ch1', netzSpannung(op0, 'U1.18'), uB2, 1e-4, 1e-3);
  nahe('ULN2803A beide aus Ch8', netzSpannung(op0, 'U1.11'), uB2, 1e-4, 1e-3);

  const { res: op1 } = await simuliereKopie('ic-13-uln2803a-zwei-unabhaengige-kanaele', { taster: { T1: 'gedrueckt' } });
  pruefeKirchhoffOp(op1, 'U1');
  assert.ok(netzSpannung(op1, 'U1.18') > 0.5 && netzSpannung(op1, 'U1.18') < 1.0, 'Ch1 muss ein sein');
  nahe('ULN2803A nur T1 -> Ch8 bleibt aus', netzSpannung(op1, 'U1.11'), uB2, 1e-4, 1e-3);

  const { res: op2 } = await simuliereKopie('ic-13-uln2803a-zwei-unabhaengige-kanaele', { taster: { T2: 'gedrueckt' } });
  pruefeKirchhoffOp(op2, 'U1');
  nahe('ULN2803A nur T2 -> Ch1 bleibt aus', netzSpannung(op2, 'U1.18'), uB2, 1e-4, 1e-3);
  assert.ok(netzSpannung(op2, 'U1.11') > 0.5 && netzSpannung(op2, 'U1.11') < 1.0, 'Ch8 muss ein sein');

  const { res: op12 } = await simuliereKopie('ic-13-uln2803a-zwei-unabhaengige-kanaele', { taster: { T1: 'gedrueckt', T2: 'gedrueckt' } });
  pruefeKirchhoffOp(op12, 'U1');
  assert.ok(netzSpannung(op12, 'U1.18') > 0.5 && netzSpannung(op12, 'U1.18') < 1.0, 'Ch1 ein bei T1+T2');
  assert.ok(netzSpannung(op12, 'U1.11') > 0.5 && netzSpannung(op12, 'U1.11') < 1.0, 'Ch8 ein bei T1+T2');
});

test('ic-14 WL431 Platzhalter und Abwärtswandler-Modul stehen ehrlich in nicht_simuliert', { skip: ohneKern }, async () => {
  const { aufbau, res } = await simuliereKopie('ic-14-wl431-pruefpunkte-ohne-pinzuordnung');
  assert.equal(res.zustand, 'geloest');
  const eintrag = res.nicht_simuliert.find((x) => x.bauteil === 'U1');
  assert.ok(eintrag, 'wl431-platzhalter muss in nicht_simuliert erscheinen');
  assert.equal(eintrag.typ, 'wl431-platzhalter');
  assert.ok(eintrag.grund.length > 5);
  assert.ok(
    res.pruefungen.some((p) => p.stufe === 'warnung' && p.bauteil === 'U1'),
    'Warnung für nicht simulierten Platzhalter fehlt'
  );

  // Externes Widerstandsnetz (R1||R2||R3 || R4||R5 in Serie mit R6 + R7) rechnet dennoch exakt
  const uB = teilWert(aufbau, 'B1', 'U');
  const rOben = 1 / (1 / teilWert(aufbau, 'R1', 'R') + 1 / teilWert(aufbau, 'R2', 'R') + 1 / teilWert(aufbau, 'R3', 'R')
    + 1 / teilWert(aufbau, 'R4', 'R') + 1 / teilWert(aufbau, 'R5', 'R'));
  const r6 = teilWert(aufbau, 'R6', 'R');
  const r7 = teilWert(aufbau, 'R7', 'R');
  const uRefOben = uB * ((r6 + r7) / (rOben + r6 + r7));
  const uMitte = uRefOben * (r7 / (r6 + r7));
  nahe('ic-14 Prüfpunkt R6.1', netzSpannung(res, 'R6.1'), uRefOben, 1e-4, 1e-4);
  nahe('ic-14 Prüfpunkt R6.2/R7.1', netzSpannung(res, 'R6.2'), uMitte, 1e-4, 1e-4);

  // Gegenprobe: Abwärtswandler-Modul aus dem Katalog (verbinder ohne Ersatzschaltung) landet in nicht_simuliert
  const { id } = O.aufbauNeu({ titel: 'Abwärtswandler-Modul nicht simuliert' });
  O.bauteilEinsetzen(id, { typ: 'batterie-9v', pins: { '+': 'S1:+a1', '-': 'S1:-a1' } });
  O.bauteilEinsetzen(id, { typ: 'abwaertswandler-hw411-lm2596', pins: { 'IN+': 'S1:+a2', 'IN-': 'S1:-a2' } });
  const resMod = await O.simulieren(id, { analyse: { art: 'op' } });
  assert.equal(resMod.zustand, 'geloest');
  assert.ok(
    resMod.nicht_simuliert.some((x) => x.typ === 'abwaertswandler-hw411-lm2596'),
    `Abwärtswandler-Modul muss in nicht_simuliert erscheinen: ${JSON.stringify(resMod.nicht_simuliert)}`
  );
});

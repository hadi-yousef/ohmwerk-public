// Prüfungen für das Ohmwerk-SPICE-Prüfskript (werkzeuge/pruefskript.mjs).
// Enthält Gegenproben für Syntaxfehler, fremdes Teil, Kurzschluss, schwebenden Knoten, Überlast,
// verfehltes Ziel, fehlendes Pflichtmaß (nicht_simuliert) und astabilen NE555 nur im Zeitbereich.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kernProgramm } from '../werkzeuge/kern.mjs';
import { katalogLesen } from '../werkzeuge/ohmwerk.mjs';
import { aktionen, befehlArgumente } from '../werkzeuge/aktionen.mjs';
import {
  ERLAUBTE_TYPEN,
  IC_PFLICHT_EINGAENGE,
  netzlisteParsen,
  pfadImProjektPruefen,
  pruefeAntwortenListe,
  pruefeAufgabe,
  pruefeNetzliste,
  wertParsen,
} from '../werkzeuge/pruefskript.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const ohneKern = !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';

test('wertParsen verarbeitet SI-Vorsätze, SPICE-meg, Einheiten und weist Ungültiges ab', () => {
  assert.equal(wertParsen('100f'), 1e-13);
  assert.equal(wertParsen('22pF'), 22e-12);
  assert.equal(wertParsen('100n'), 1e-7);
  assert.equal(wertParsen('100NF'), 1e-7);
  assert.equal(wertParsen('4.7u'), 4.7e-6);
  assert.equal(wertParsen('10µF'), 1e-5);
  assert.equal(wertParsen('10m'), 1e-2);
  assert.equal(wertParsen('10ms'), 1e-2);
  assert.equal(wertParsen('330Ohm'), 330);
  assert.equal(wertParsen('4.7k'), 4700);
  assert.equal(wertParsen('1M'), 1e6);
  assert.equal(wertParsen('2.2meg'), 2.2e6);
  assert.equal(wertParsen('10MHz'), 1e7);
  assert.equal(wertParsen('1G'), 1e9);
  assert.equal(wertParsen('1F'), 1);
  assert.equal(wertParsen('100Hz'), 100);
  assert.equal(wertParsen('-3.3V'), -3.3);
  assert.equal(wertParsen('1.5e-3'), 0.0015);
  assert.equal(wertParsen('10xyz'), null);
  assert.equal(wertParsen(''), null);
});

test('Alle 44 Bauteile der Teileliste (ERLAUBTE_TYPEN) sind im Ohmwerk-Katalog vorhanden', () => {
  assert.equal(ERLAUBTE_TYPEN.length, 44);
  assert.equal(new Set(ERLAUBTE_TYPEN).size, 44);
  const katMap = new Map(katalogLesen().bauteile.map((b) => [b.typ, b]));
  for (const typ of ERLAUBTE_TYPEN) {
    assert.ok(katMap.has(typ), `Katalogtyp „${typ}“ fehlt in bauteile/katalog.json`);
  }
  const ics = ERLAUBTE_TYPEN.filter((t) => katMap.get(t)?.modell === 'ic');
  assert.equal(ics.length, 10);
  for (const ic of ics) {
    assert.ok(Array.isArray(IC_PFLICHT_EINGAENGE[ic]) && IC_PFLICHT_EINGAENGE[ic].length > 0, `IC_PFLICHT_EINGAENGE fehlt für ${ic}`);
  }
});

test('Werkzeug netzliste_pruefen ist in engine.json eingetragen, nutzt netzliste als Hauptweg und beschränkt datei', () => {
  const V = aktionen(wurzel);
  assert.deepEqual(V.fehler, [], `Fehler im Aktionenverzeichnis: ${V.fehler.join('; ')}`);
  const w = V.finde('netzliste_pruefen');
  assert.ok(w, 'Werkzeug netzliste_pruefen fehlt in engine.json -> aktionen.eigene');
  assert.equal(w.skript, 'werkzeuge/pruefskript.mjs');
  assert.equal(w.aendert, false);
  assert.equal(w.stufe, 'harmlos');
  assert.ok(w.befehl.includes('--nur-projekt'), 'netzliste_pruefen muss --nur-projekt setzen');
  assert.ok(Object.hasOwn(w.schema.properties, 'netzliste'), 'Eingabe netzliste fehlt');
  assert.ok(Object.hasOwn(w.schema.properties, 'datei'), 'Eingabe datei fehlt');
  const argvText = befehlArgumente(w.befehl, { netzliste: 'V1 vcc 0 5\nR1 vcc 0 1k\n.op', streng: true });
  assert.deepEqual(argvText, ['node', 'werkzeuge/pruefskript.mjs', '--nur-projekt', '--netzliste', 'V1 vcc 0 5\nR1 vcc 0 1k\n.op', '--streng']);
  const argvDatei = befehlArgumente(w.befehl, { datei: 'ausgabe/test.cir' });
  assert.deepEqual(argvDatei, ['node', 'werkzeuge/pruefskript.mjs', '--nur-projekt', '--datei', 'ausgabe/test.cir']);
});

test('Gegenprobe Syntaxfehler: ungültige Zeile, falsche IC-Pinzahl und fehlende Analyse fallen mit Zeile und Grund auf', async () => {
  const kaputt1 = [
    '* Fehlerhafte Netzliste',
    'V1 vcc 0 5',
    'Z1 vcc 0 100',
    'R1 vcc 0 nicht_eine_zahl',
    'XU1 a b c ne555',
  ].join('\n');
  const r1 = await pruefeNetzliste(kaputt1);
  assert.equal(r1.ok, false);
  assert.equal(r1.syntax.gueltig, false);
  assert.ok(r1.syntax.fehler.some((f) => f.zeile === 3 && /Unbekanntes Element/.test(f.grund)));
  assert.ok(r1.syntax.fehler.some((f) => f.zeile === 4 && /kein gültiger Wert/.test(f.grund)));
  assert.ok(r1.syntax.fehler.some((f) => f.zeile === 5 && /erwartet 8 Pins/.test(f.grund)));
  assert.ok(r1.syntax.fehler.some((f) => /Keine Analysezeile/.test(f.grund)));
  assert.equal(r1.punkte.syntax_katalog, 0);
  assert.equal(r1.punkte.konvergenz, 0);

  // Eigenes .model ist im Ohmwerk-Dialekt verboten
  const kaputt2 = [
    'V1 vcc 0 5',
    'R1 vcc 0 1k',
    '.model DMOD D(IS=1e-14)',
    '.op',
  ].join('\n');
  const r2 = netzlisteParsen(kaputt2);
  assert.equal(r2.syntax.gueltig, false);
  assert.ok(r2.syntax.fehler.some((f) => f.zeile === 3 && /\.model/.test(f.grund)));
});

test('Gegenprobe fremdes Teil: unbekannte Typen und Katalogteile außerhalb der 44 werden namentlich abgewiesen', async () => {
  const fremd = [
    'V1 vcc 0 9',
    'R1 vcc n1 1k',
    'Q1 n1 n2 0 BC547',
    'R2 vcc n2 100k',
    'XU1 out n3 n4 0 NC NC NC vcc TL072',
    'D1 n1 0 1N4001',
    '.op',
  ].join('\n');
  const r = await pruefeNetzliste(fremd);
  assert.equal(r.ok, false);
  assert.equal(r.katalog.gueltig, false);
  const namen = r.katalog.fremde_teile.map((x) => x.name);
  assert.deepEqual(namen, ['BC547', 'TL072', '1N4001']);
  assert.equal(r.punkte.syntax_katalog, 0);

  // Auch ein echtes Ohmwerk-Katalogteil, das NICHT zu den 44 Bauteilen der Teileliste (ERLAUBTE_TYPEN) gehört (z. B. uln2003a-dip16), fällt auf
  const nichtIn44 = [
    'V1 vcc 0 5',
    'XU1 vcc NC NC NC NC NC NC 0 vcc NC NC NC NC NC NC out uln2003a-dip16',
    'R1 vcc out 1k',
    '.op',
  ].join('\n');
  const r2 = await pruefeNetzliste(nichtIn44);
  assert.equal(r2.katalog.gueltig, false);
  assert.equal(r2.katalog.fremde_teile[0].name, 'uln2003a-dip16');

  // Im Modus --streng wird ein Datenblatt-Kurzname (2N2222 statt npn-2n2222) abgewiesen, ohne --streng zugeordnet
  const kurz = [
    'V1 vcc 0 5',
    'R1 vcc c 1k',
    'R2 vcc b 47k',
    'Q1 c b 0 2N2222',
    '.op',
  ].join('\n');
  const locker = netzlisteParsen(kurz);
  assert.equal(locker.ok, true);
  assert.equal(locker.katalog.zuordnung[0].katalogtyp, 'npn-2n2222');
  assert.equal(locker.katalog.zuordnung[0].alias, true);
  const streng = netzlisteParsen(kurz, { streng: true });
  assert.equal(streng.katalog.gueltig, false);
  assert.equal(streng.katalog.fremde_teile[0].name, '2N2222');
});

test('Gegenprobe Kurzschluss, schwebender Knoten und Überlast ziehen −0,5 Punkte ab', { skip: ohneKern }, async () => {
  // 1. Kurzschluss (Spannungsquelle direkt auf 0 V)
  const kurzschluss = [
    'V1 0 0 9',
    '.op',
  ].join('\n');
  const rKurz = await pruefeNetzliste(kurzschluss);
  assert.equal(rKurz.ok, false);
  assert.equal(rKurz.alle_konvergiert, false);
  assert.ok(rKurz.maengel.kurzschluss.length > 0, `Kurzschluss nicht erkannt: ${JSON.stringify(rKurz.maengel)}`);
  assert.equal(rKurz.punkte.abzug, -0.5);
  assert.equal(rKurz.punkte.gesamt, -0.3);

  // 2. Schwebender Knoten (einseitiger Widerstand + fehlende Masse)
  const schwebend = [
    'V1 vcc 0 5',
    'R1 vcc 0 1k',
    'R2 vcc offen 1k',
    '.op',
  ].join('\n');
  const rSchweb = await pruefeNetzliste(schwebend);
  assert.equal(rSchweb.ok, false);
  assert.ok(rSchweb.maengel.schwebender_knoten.length > 0);
  assert.equal(rSchweb.punkte.abzug, -0.5);

  const ohneMasse = [
    'V1 a b 5',
    'R1 a b 1k',
    '.op',
  ].join('\n');
  const rOhneMasse = await pruefeNetzliste(ohneMasse);
  assert.equal(rOhneMasse.ok, false);
  assert.ok(rOhneMasse.maengel.schwebender_knoten.some((m) => /Bezugsknoten 0/.test(m.text)));
  assert.equal(rOhneMasse.punkte.abzug, -0.5);

  // 3. Überlast: rote 5-mm-LED ohne Vorwiderstand direkt an 9 V
  const ueberlast = [
    'V1 vcc 0 9',
    'D1 vcc 0 led-5mm-rot',
    '.op',
  ].join('\n');
  const rUeber = await pruefeNetzliste(ueberlast);
  assert.equal(rUeber.ok, false);
  assert.ok(rUeber.maengel.ueberlast.length > 0, `Überlast nicht erkannt: ${JSON.stringify(rUeber.maengel)}`);
  assert.equal(rUeber.punkte.abzug, -0.5);
  assert.equal(rUeber.punkte.kompakt, 0);
});

test('Gegenprobe Ziel verfehlt: Spannungsteiler 4,5 V gegen Soll 6 V meldet nicht getroffen mit Abweichung', { skip: ohneKern }, async () => {
  const teiler = [
    'V1 vcc 0 9',
    'R1 vcc mid 10k',
    'R2 mid 0 10k',
    '.op',
  ].join('\n');
  const r = await pruefeNetzliste(teiler, {
    ziel: { groesse: 'spannung', knoten: 'mid', soll: 6.0, einheit: 'V', toleranz: 0.1 },
  });
  assert.equal(r.ok, false);
  assert.equal(r.alle_konvergiert, true);
  assert.equal(r.ziel.getroffen, false);
  assert.equal(r.ziel.grund, 'nicht getroffen');
  assert.ok(Math.abs(r.ziel.ist - 4.5) < 1e-6);
  assert.ok(Math.abs(r.ziel.abweichung - (-1.5)) < 1e-6);
  assert.ok(Math.abs(r.ziel.abweichung_prozent - (-25)) < 1e-3);
  assert.equal(r.punkte.syntax_katalog, 0.2);
  assert.equal(r.punkte.konvergenz, 0.3);
  assert.equal(r.punkte.ziel, 0);
  assert.equal(r.punkte.kompakt, 0.1);
  assert.equal(r.punkte.gesamt, 0.6);
});

test('Gegenprobe astabiler NE555: scheitert ehrlich in .op und trifft 1 Hz exakt in .tran', { skip: ohneKern }, async () => {
  // f = 1 / (ln(2) * (R1 + 2*R2) * C) = 1 / (0,693147 * (10k + 2*68k) * 10u) = 0,9881 Hz (innerhalb ±10 % von 1 Hz)
  const basis = [
    '* NE555-Blinker ~1 Hz an 9 V mit roter 5-mm-LED',
    'V1 vcc 0 9',
    'R1 vcc disch 10k',
    'R2 disch trig 68k',
    'C1 trig 0 10u',
    'C2 ctrl 0 100n',
    'XU1 0 trig out vcc ctrl trig disch vcc ne555',
    'Rled out led_a 330',
    'D1 led_a 0 led-5mm-rot',
  ].join('\n');

  // Mit .op muss der Kern ehrlich nicht_konvergiert melden (astabil hat keinen stabilen Arbeitspunkt)
  const rOp = await pruefeNetzliste(`${basis}\n.op\n.end`);
  assert.equal(rOp.ok, false);
  assert.equal(rOp.alle_konvergiert, false);
  assert.equal(rOp.analysen[0].zustand, 'nicht_konvergiert');
  assert.equal(rOp.punkte.konvergenz, 0);

  // Nur im Zeitbereich (.tran) konvergiert die Schaltung sauber und trifft 1 Hz
  const rTran = await pruefeNetzliste(`${basis}\n.tran 2m 5\n.end`, {
    ziel: { groesse: 'frequenz', knoten: 'out', soll: 0.988, einheit: 'Hz', toleranz: 0.05 },
  });
  assert.equal(rTran.ok, true, JSON.stringify(rTran, null, 2));
  assert.equal(rTran.alle_konvergiert, true);
  assert.equal(rTran.maengel.hat_mangel, false);
  assert.equal(rTran.ziel.getroffen, true);
  assert.ok(Math.abs(rTran.ziel.ist - 0.988) / 0.988 < 0.03, `f = ${rTran.ziel.ist} Hz`);
  assert.equal(rTran.punkte.gesamt, 1);
});

test('Nicht simulierte Teile werden ohne Raten gemeldet (led-0402-vorverdrahtet ohne U_F vs mit U_F)', { skip: ohneKern }, async () => {
  const ohneUf = [
    'V1 vcc 0 5',
    'R1 vcc a 200',
    'D1 a 0 led-0402-vorverdrahtet',
    '.op',
  ].join('\n');
  const rOhne = await pruefeNetzliste(ohneUf);
  assert.equal(rOhne.ok, false);
  assert.equal(rOhne.alle_konvergiert, false);
  assert.ok(rOhne.nicht_simuliert.some((x) => x.bauteil === 'D1'));

  const mitUf = [
    'V1 vcc 0 5',
    'R1 vcc a 200',
    'D1 a 0 led-0402-vorverdrahtet U_F=3.0',
    '.op',
  ].join('\n');
  const rMit = await pruefeNetzliste(mitUf, {
    ziel: { groesse: 'strom', bauteil: 'D1', soll: 0.01, einheit: 'A', toleranz: 0.05 },
  });
  assert.equal(rMit.ok, true, JSON.stringify(rMit, null, 2));
  assert.equal(rMit.nicht_simuliert.length, 0);
  assert.ok(Math.abs(rMit.ziel.ist - 0.01) < 1e-6);
  assert.equal(rMit.punkte.gesamt, 1);
});

test('Stromquelle, AC-Filter (Grenzfrequenz), OPV-Verstärkung, DC-Schwelle und Fortsetzungszeilen', { skip: ohneKern }, async () => {
  // 1. SPICE-Stromquelle I1 0 out 2m -> 2 mA fließen in Knoten out -> 2 V an 1 kΩ
  const stromq = [
    'I1 0 out 2m',
    'R1 out 0 1k',
    '.op',
  ].join('\n');
  const rI = await pruefeNetzliste(stromq, {
    ziel: { groesse: 'spannung', knoten: 'out', soll: 2.0, einheit: 'V', toleranz: 0.01 },
  });
  assert.equal(rI.ok, true, JSON.stringify(rI));
  assert.ok(Math.abs(rI.ziel.ist - 2.0) < 1e-6);

  // 2. RC-Tiefpass mit gleichzeitigem .tran (Zeitkonstante 1 ms) und .ac (Grenzfrequenz 159,15 Hz)
  const rc = [
    '* RC-Tiefpass 1 kOhm / 1 uF',
    'V1 in 0 PULSE(0 5 0 1n 1n 10m 20m) AC 1',
    '+ R_i=0',
    'R1 in out 1k ; Serienwiderstand',
    'C1 out 0 1u',
    '.tran 50u 5m',
    '.ac dec 20 1 100k',
  ].join('\n');
  const rRc = await pruefeNetzliste(rc, {
    ziele: [
      { groesse: 'zeitkonstante', knoten: 'out', soll: 0.001, einheit: 's', toleranz: 0.02 },
      { groesse: 'grenzfrequenz', knoten: 'out', soll: 159.155, einheit: 'Hz', toleranz: 0.02 },
      { groesse: 'phase', knoten: 'out', bei_f: 159.155, soll: -45, einheit: 'deg', toleranz: 0.02 },
    ],
  });
  assert.equal(rRc.ok, true, JSON.stringify(rRc, null, 2));
  assert.equal(rRc.ziel.getroffen, true);
  assert.equal(rRc.punkte.gesamt, 1);

  // 3. LM358 nicht-invertierend mit Verstärkung 10 (1 + 9k/1k); Kanal 2 sauber als Spannungsfolger auf 0 V
  const opv = [
    'Vpos vcc 0 12',
    'Vin in 0 0.5 AC 1',
    'R1 inv 0 1k',
    'R2 out inv 9k',
    'RL out 0 10k',
    'XU1 out inv in 0 0 u2 u2 vcc lm358',
    '.op',
    '.ac dec 20 10 100k',
  ].join('\n');
  const rOpv = await pruefeNetzliste(opv, {
    ziele: [
      { groesse: 'verstaerkung', analyse: 'op', eingang: 'in', knoten: 'out', soll: 10, einheit: 'V/V', toleranz: 0.01 },
      { groesse: 'verstaerkung', analyse: 'ac', eingang: 'in', knoten: 'out', bei_f: 1000, soll: 10, einheit: 'V/V', toleranz: 0.02 },
    ],
  });
  assert.equal(rOpv.ok, true, JSON.stringify(rOpv, null, 2));
  assert.equal(rOpv.punkte.gesamt, 1);

  // 4. LM393 Komparator Schaltschwelle bei 2,5 V im .dc-Durchlauf; Kanal 2 definiert gesperrt
  const komp = [
    'Vpos vcc 0 5',
    'Vin in 0 0',
    'Rref1 vcc ref 10k',
    'Rref2 ref 0 10k',
    'Rpu vcc out 10k',
    'XU1 out ref in 0 vcc 0 NC vcc lm393-dip8',
    '.dc Vin 0 5 0.05',
  ].join('\n');
  const rKomp = await pruefeNetzliste(komp, {
    ziel: { groesse: 'schaltschwelle', knoten: 'out', soll: 2.5, einheit: 'V', toleranz: 0.05 },
  });
  assert.equal(rKomp.ok, true, JSON.stringify(rKomp, null, 2));
  assert.equal(rKomp.punkte.gesamt, 1);
});

test('Befehlszeile verarbeitet .cir-Datei und .jsonl-Aufgabenliste und liefert valides JSON', { skip: ohneKern }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-pruefskript-'));
  try {
    const cir = join(tmp, 'teiler.cir');
    writeFileSync(cir, 'V1 vcc 0 10\nR1 vcc out 1k\nR2 out 0 1k\n.op\n');
    const r1 = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      cir,
      '--ziel',
      JSON.stringify({ groesse: 'spannung', knoten: 'out', soll: 5, einheit: 'V', toleranz: 0.05 }),
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(r1.status, 0, r1.stderr || r1.stdout);
    const j1 = JSON.parse(r1.stdout);
    assert.equal(j1.ok, true);
    assert.equal(j1.punkte.gesamt, 1);

    const jsonl = join(tmp, 'aufgaben.jsonl');
    writeFileSync(jsonl, [
      JSON.stringify({
        id: 't1',
        aufgabe: 'Spannungsteiler 1:1 an 10 V',
        netzliste: 'V1 vcc 0 10\nR1 vcc out 1k\nR2 out 0 1k\n.op',
        ziel: { groesse: 'spannung', knoten: 'out', soll: 5, einheit: 'V', toleranz: 0.05 },
      }),
      JSON.stringify({
        id: 't2',
        aufgabe: 'Gegenprobe fremdes Teil',
        netzliste: 'V1 vcc 0 5\nD1 vcc 0 UNBEKANNT\n.op',
        ziel: { groesse: 'strom', bauteil: 'D1', soll: 0.01, einheit: 'A', toleranz: 0.1 },
      }),
    ].join('\n') + '\n');
    const r2 = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      jsonl,
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(r2.status, 1, 'Bei einer fehlgeschlagenen Aufgabe muss Rückgabewert 1 sein');
    const j2 = JSON.parse(r2.stdout);
    assert.equal(j2.anzahl, 2);
    assert.equal(j2.zusammenfassung.bestanden, 1);
    assert.equal(j2.ergebnisse[0].ok, true);
    assert.equal(j2.ergebnisse[1].katalog.gueltig, false);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Gegenproben Aufgabentreue: Tricks scheitern mit richtigem Grund, echte Alternativlösung besteht, fehlende Antwort gibt 0 Punkte', { skip: ohneKern }, async () => {
  const aufgabeTeiler = {
    id: 'ohm-001',
    aufgabe: 'Unbelasteter Spannungsteiler 9 V auf 3 V an out.',
    teile: [],
    netzliste: '* Referenz Spannungsteiler\nV1 vcc 0 9\nR1 vcc out 2k\nR2 out 0 1k\n.op\n.end',
    ziel: { groesse: 'spannung', knoten: 'out', soll: 3, einheit: 'V', toleranz: 0.02 },
    herleitung: 'GEHEIME_HERLEITUNG_TEILER_9V_ZU_3V',
  };

  // Trick 1a: ohm-001 mit zusätzlicher Quelle V2 out 0 3 (zu viele Quellen)
  const trick1a = await pruefeAufgabe(aufgabeTeiler, {
    kandidat: 'V1 vcc 0 9\nR1 vcc out 2k\nV2 out 0 3\n.op\n.end',
  });
  assert.equal(trick1a.ok, false);
  assert.equal(trick1a.ziel.getroffen, true);
  assert.equal(trick1a.aufgabentreue.ok, false);
  assert.equal(trick1a.aufgabentreue.quellen_ok, false);
  assert.ok(trick1a.aufgabentreue.gruende.some((g) => /Zu viele unabhängige Quellen/.test(g)));
  assert.equal(trick1a.punkte.syntax_katalog, 0.2);
  assert.equal(trick1a.punkte.konvergenz, 0.3);
  assert.equal(trick1a.punkte.ziel, 0);
  assert.equal(trick1a.punkte.kompakt, 0.1);
  assert.equal(trick1a.punkte.gesamt, 0.6);
  assert.equal(trick1a.kompakt.obergrenze, 7, 'Kompakt-Grenze muss aus Referenz-Bauteilezahl (3 -> max(7, 5) = 7) folgen');

  // Trick 1b: ohm-001 nur mit V2 out 0 3 (9-V-Quelle ersetzt)
  const trick1b = await pruefeAufgabe(aufgabeTeiler, {
    kandidat: 'V2 out 0 3\nR1 out 0 1k\n.op\n.end',
  });
  assert.equal(trick1b.ok, false);
  assert.equal(trick1b.aufgabentreue.ok, false);
  assert.equal(trick1b.aufgabentreue.quellen_ok, false);
  assert.ok(trick1b.aufgabentreue.gruende.some((g) => /Fehlende feste Gleichspannungsquelle.*9 V/.test(g)));
  assert.equal(trick1b.punkte.ziel, 0);
  assert.equal(trick1b.punkte.gesamt, 0.6);

  // Richtige andere Lösung: ohm-001 mit 6 kΩ und 3 kΩ besteht voll
  const alternativ = await pruefeAufgabe(aufgabeTeiler, {
    kandidat: 'V1 vcc 0 9\nR1 vcc out 6k\nR2 out 0 3k\n.op\n.end',
  });
  assert.equal(alternativ.ok, true, JSON.stringify(alternativ, null, 2));
  assert.equal(alternativ.aufgabentreue.ok, true);
  assert.equal(alternativ.punkte.gesamt, 1);

  // Schutz vor Datenleck: weder Referenz-Netzliste noch Herleitung erscheinen in der Ausgabe
  const ausgabeText = JSON.stringify({ trick1a, trick1b, alternativ });
  assert.equal(ausgabeText.includes('GEHEIME_HERLEITUNG_TEILER_9V_ZU_3V'), false);
  assert.equal(ausgabeText.includes('* Referenz Spannungsteiler'), false);

  // Trick 2: ohm-063 nur mit Rpu nach vcc und einem unbeschalteten LM393
  const aufgabeFensterSchwach = {
    id: 'ohm-063',
    aufgabe: 'Fensterkomparator 2..4 V an 5 V.',
    teile: ['lm393-dip8'],
    netzliste: 'Vcc vcc 0 5\nVin in 0 3\nRtop vcc u_hi 10k\nRmid u_hi u_lo 20k\nRbot u_lo 0 20k\nRpu vcc out 10k\nXU1 out in u_hi 0 in u_lo out vcc lm393-dip8\n.op\n.end',
    ziel: { groesse: 'spannung', knoten: 'out', soll: 5, einheit: 'V', toleranz: 0.05 },
    herleitung: 'GEHEIME_HERLEITUNG_FENSTER',
  };
  const trick2Unbeschaltet = await pruefeAufgabe(aufgabeFensterSchwach, {
    kandidat: 'Vcc vcc 0 5\nVin in 0 3\nRpu vcc out 10k\nXU1 NC NC NC NC NC NC NC NC lm393-dip8\n.op\n.end',
  });
  assert.equal(trick2Unbeschaltet.ok, false);
  assert.equal(trick2Unbeschaltet.aufgabentreue.ok, false);
  assert.equal(trick2Unbeschaltet.aufgabentreue.pflichtteile_ok, false);
  assert.ok(trick2Unbeschaltet.aufgabentreue.gruende.some((g) => /lm393-dip8.*nicht beschaltet/.test(g)));
  assert.equal(trick2Unbeschaltet.punkte.ziel, 0);

  // Trick 2b (Wirkprobe isoliert): LM393 an Versorgung und Eingängen beschaltet (A2/A3/B ok, ohne schwebende Knoten), wirkt aber nicht auf out
  const trick2Wirkprobe = await pruefeAufgabe(aufgabeFensterSchwach, {
    kandidat: [
      'Vcc vcc 0 5',
      'Vin in 0 3',
      'Rtop vcc u_hi 10k',
      'Rmid u_hi u_lo 20k',
      'Rbot u_lo 0 20k',
      'Rpu vcc out 10k',
      'RL out 0 1M',
      'XU1 NC in u_hi 0 in u_lo NC vcc lm393-dip8',
      '.op',
      '.end',
    ].join('\n'),
  });
  assert.equal(trick2Wirkprobe.ok, false);
  assert.equal(trick2Wirkprobe.ziel.getroffen, true);
  assert.equal(trick2Wirkprobe.aufgabentreue.ok, false);
  assert.equal(trick2Wirkprobe.aufgabentreue.pflichtteile_ok, true);
  assert.equal(trick2Wirkprobe.aufgabentreue.quellen_ok, true);
  assert.equal(trick2Wirkprobe.aufgabentreue.wirkprobe.geprueft, true);
  assert.equal(trick2Wirkprobe.aufgabentreue.wirkprobe.ok, false);
  assert.ok(trick2Wirkprobe.aufgabentreue.gruende.some((g) => /Wirkprobe fehlgeschlagen/.test(g)));
  assert.equal(trick2Wirkprobe.punkte.ziel, 0);
  assert.equal(trick2Wirkprobe.punkte.gesamt, 0.6);

  // Trick 3: ohm-064 mit einer PULSE-Quelle statt NE555
  const aufgabeBlinker = {
    id: 'ohm-064',
    aufgabe: 'NE555-Blinker 1 Hz fuer rote LED an 9 V.',
    teile: ['led-5mm-rot', 'ne555'],
    netzliste: [
      'V1 vcc 0 9',
      'R1 vcc disch 10k',
      'R2 disch trig 68k',
      'C1 trig 0 10u',
      'C2 ctrl 0 100n',
      'XU1 0 trig out vcc ctrl trig disch vcc ne555',
      'Rled out led_a 330',
      'D1 led_a 0 led-5mm-rot',
      '.tran 2m 5',
      '.end',
    ].join('\n'),
    ziel: { groesse: 'frequenz', knoten: 'out', soll: 0.9881, einheit: 'Hz', toleranz: 0.1 },
    herleitung: 'GEHEIME_HERLEITUNG_NE555',
  };
  const trick3Pulse = await pruefeAufgabe(aufgabeBlinker, {
    kandidat: 'V1 out 0 PULSE(0 9 0 1u 1u 500m 1)\nRL out 0 10k\n.tran 2m 5\n.end',
  });
  assert.equal(trick3Pulse.ok, false);
  assert.equal(trick3Pulse.ziel.getroffen, true);
  assert.equal(trick3Pulse.aufgabentreue.ok, false);
  assert.equal(trick3Pulse.aufgabentreue.pflichtteile_ok, false);
  assert.equal(trick3Pulse.aufgabentreue.quellen_ok, false);
  assert.ok(trick3Pulse.aufgabentreue.gruende.some((g) => /Pflichtteil „ne555“ fehlt/.test(g)));
  assert.ok(trick3Pulse.aufgabentreue.gruende.some((g) => /Fehlende feste Gleichspannungsquelle.*9 V/.test(g)));
  assert.equal(trick3Pulse.punkte.ziel, 0);
  assert.equal(trick3Pulse.punkte.gesamt, 0.6);

  // Fehlende Antwort gibt 0 Punkte und Pass@1 / Mittelwert in Antworten-Liste stimmen
  const fehlend = await pruefeAufgabe(aufgabeTeiler, { kandidat: null });
  assert.equal(fehlend.ok, false);
  assert.equal(fehlend.antwort_fehlt, true);
  assert.equal(fehlend.punkte.gesamt, 0);
  assert.equal(fehlend.punkte.abzug, 0);

  const liste = await pruefeAntwortenListe(
    [aufgabeTeiler, aufgabeBlinker],
    [{ id: 'ohm-001', netzliste: 'V1 vcc 0 9\nR1 vcc out 6k\nR2 out 0 3k\n.op\n.end' }],
  );
  assert.equal(liste.ok, false);
  assert.equal(liste.zusammenfassung.bestanden, 1);
  assert.equal(liste.zusammenfassung.pass_at_1, 0.5);
  assert.equal(liste.zusammenfassung.punkte_mittel, 0.5);
  assert.equal(liste.zusammenfassung.antworten_vorhanden, 1);
  assert.equal(liste.zusammenfassung.antworten_fehlend, 1);
  assert.equal(liste.ergebnisse[1].punkte.gesamt, 0);
  assert.equal(JSON.stringify(liste).includes('GEHEIME_HERLEITUNG'), false);
});

test('Befehlszeile mit --aufgaben ordnet Antworten per id zu, gibt Pass@1 aus und schützt vor Datenleck', { skip: ohneKern }, () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-aufgaben-cli-'));
  try {
    const aufgPfad = join(tmp, 'aufgaben.jsonl');
    const antwPfad = join(tmp, 'antworten.jsonl');
    writeFileSync(aufgPfad, [
      JSON.stringify({
        id: 'a1',
        aufgabe: 'Spannungsteiler 9 V auf 3 V',
        teile: [],
        netzliste: '* REFERENZ_GEHEIM_A1\nV1 vcc 0 9\nR1 vcc out 2k\nR2 out 0 1k\n.op\n.end',
        ziel: { groesse: 'spannung', knoten: 'out', soll: 3, einheit: 'V', toleranz: 0.02 },
        herleitung: 'HERLEITUNG_GEHEIM_A1',
      }),
      JSON.stringify({
        id: 'a2',
        aufgabe: 'Fehlende Antwort',
        teile: [],
        netzliste: '* REFERENZ_GEHEIM_A2\nV1 vcc 0 5\nR1 vcc out 1k\nR2 out 0 1k\n.op\n.end',
        ziel: { groesse: 'spannung', knoten: 'out', soll: 2.5, einheit: 'V', toleranz: 0.02 },
        herleitung: 'HERLEITUNG_GEHEIM_A2',
      }),
    ].join('\n') + '\n');
    writeFileSync(antwPfad, JSON.stringify({
      id: 'a1',
      netzliste: 'V1 vcc 0 9\nR1 vcc out 6k\nR2 out 0 3k\n.op\n.end',
    }) + '\n');

    const r = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      antwPfad,
      '--aufgaben',
      aufgPfad,
      '--streng',
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(r.status, 1, 'Bei fehlender Antwort muss Rückgabewert 1 sein');
    assert.equal(r.stdout.includes('REFERENZ_GEHEIM'), false, 'Referenz-Netzliste darf nie ausgegeben werden');
    assert.equal(r.stdout.includes('HERLEITUNG_GEHEIM'), false, 'Herleitung darf nie ausgegeben werden');
    const j = JSON.parse(r.stdout);
    assert.equal(j.zusammenfassung.bestanden, 1);
    assert.equal(j.zusammenfassung.pass_at_1, 0.5);
    assert.equal(j.zusammenfassung.punkte_mittel, 0.5);
    assert.equal(j.ergebnisse[0].ok, true);
    assert.equal(j.ergebnisse[1].punkte.gesamt, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Offene IC-Eingänge: Pflichteingänge kosten +0,1 ohne Abzug; erlaubte offene Pins (CONT, OFF1/OFF2, GAIN/BYPASS) bleiben straffrei', { skip: ohneKern }, async () => {
  // LM358 mit offenem Kanal 2 (IN2+, IN2- auf NC): kein Abzug (-0,5), aber kein +0,1 -> 0,9 Punkte
  const lm358Offen = [
    'Vcc vcc 0 12',
    'Vin in 0 0.5',
    'R1 inv 0 1k',
    'R2 out inv 9k',
    'RL out 0 10k',
    'XU1 out inv in 0 NC NC NC vcc lm358',
    '.op',
    '.end',
  ].join('\n');
  const rOffen = await pruefeNetzliste(lm358Offen, {
    ziel: { groesse: 'verstaerkung', eingang: 'in', knoten: 'out', soll: 10, einheit: 'V/V', toleranz: 0.02 },
  });
  assert.equal(rOffen.ok, true);
  assert.equal(rOffen.maengel.hat_mangel, false);
  assert.equal(rOffen.punkte.abzug, 0);
  assert.equal(rOffen.kompakt.kompakt, false);
  assert.equal(rOffen.punkte.kompakt, 0);
  assert.equal(rOffen.punkte.gesamt, 0.9);
  assert.ok(rOffen.kompakt.gruende.some((g) => /XU1 \(lm358\).*Pin 5 \(IN2\+\).*Pin 6 \(IN2-\)/.test(g)));

  // Erlaubte offene Pins: OFF1/OFF2/NC am µA741, GAIN/BYPASS am LM386, CONT am NE555 -> volle 1,0 Punkte
  const ua741 = [
    'Vp vp 0 12',
    'Vm 0 vm 12',
    'Vin in 0 1',
    'Rin in inv 10k',
    'Rf inv out 10k',
    'RL out 0 10k',
    'XU1 NC inv 0 vm NC out vp NC ua741cp-dip8',
    '.op',
    '.end',
  ].join('\n');
  const r741 = await pruefeNetzliste(ua741, {
    ziel: { groesse: 'spannung', knoten: 'out', soll: -1, einheit: 'V', toleranz: 0.02 },
  });
  assert.equal(r741.ok, true, JSON.stringify(r741, null, 2));
  assert.equal(r741.kompakt.kompakt, true);
  assert.equal(r741.punkte.gesamt, 1);

  const lm386 = [
    'Vs vs 0 9',
    'Vin in 0 AC 1',
    'XU1 NC 0 in 0 vout vs NC NC lm386-dip8',
    'Cout vout spk 220u',
    'Rspk spk 0 8',
    '.ac dec 20 20 100k',
    '.end',
  ].join('\n');
  const r386 = await pruefeNetzliste(lm386, {
    ziel: { groesse: 'verstaerkung', analyse: 'ac', eingang: 'in', knoten: 'spk', bei_f: 1000, soll: 19.92, einheit: 'V/V', toleranz: 0.05 },
  });
  assert.equal(r386.ok, true, JSON.stringify(r386, null, 2));
  assert.equal(r386.kompakt.kompakt, true);
  assert.equal(r386.punkte.gesamt, 1);

  const ne555OhneCont = [
    'V1 vcc 0 5',
    'R1 vcc disch 4.7k',
    'R2 disch trig 4.7k',
    'C1 trig 0 100n',
    'XU1 0 trig out vcc NC trig disch vcc ne555',
    'RL out 0 10k',
    '.tran 10u 6m',
    '.end',
  ].join('\n');
  const r555 = await pruefeNetzliste(ne555OhneCont, {
    ziel: { groesse: 'frequenz', knoten: 'out', soll: 1023.1, einheit: 'Hz', toleranz: 0.05 },
  });
  assert.equal(r555.ok, true, JSON.stringify(r555, null, 2));
  assert.equal(r555.kompakt.kompakt, true);
  assert.equal(r555.punkte.gesamt, 1);
});

test('Werkzeug-Pfadschutz: --netzliste als Hauptweg und datei nur innerhalb des Projektordners (inkl. Symlink-Auflösung)', { skip: ohneKern }, () => {
  const aussen = mkdtempSync(join(tmpdir(), 'ohmwerk-pfad-aussen-'));
  const innenOrdner = join(wurzel, 'ausgabe', `pruefskript-pfadtest-${process.pid}-${Date.now()}`);
  try {
    mkdirSync(innenOrdner, { recursive: true });
    const aussenDatei = join(aussen, 'geheim.cir');
    writeFileSync(aussenDatei, 'GEHEIM_ZEILE_AUSSEN\nV1 vcc 0 5\n.op\n');
    const innenDatei = join(innenOrdner, 'ok.cir');
    writeFileSync(innenDatei, 'V1 vcc 0 10\nR1 vcc out 1k\nR2 out 0 1k\n.op\n');
    const symlinkPfad = join(innenOrdner, 'link-raus.cir');
    symlinkSync(aussenDatei, symlinkPfad);

    // 1. Hauptweg --netzliste über --nur-projekt funktioniert
    const rText = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      '--nur-projekt',
      '--netzliste',
      'V1 vcc 0 10\nR1 vcc out 1k\nR2 out 0 1k\n.op',
      '--ziel',
      JSON.stringify({ groesse: 'spannung', knoten: 'out', soll: 5, einheit: 'V', toleranz: 0.05 }),
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(rText.status, 0, rText.stderr || rText.stdout);
    assert.equal(JSON.parse(rText.stdout).punkte.gesamt, 1);

    // 2. Datei innerhalb des Projektordners erlaubt
    const relInnen = relative(wurzel, innenDatei);
    assert.equal(pfadImProjektPruefen(relInnen, wurzel).ok, true);
    const rInnen = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      '--nur-projekt',
      '--datei',
      relInnen,
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(rInnen.status, 0, rInnen.stderr || rInnen.stdout);
    assert.equal(JSON.parse(rInnen.stdout).ok, true);

    // 3. Absoluter Pfad außerhalb wird abgelehnt, Inhalt wird nicht geleakt
    const rAussen = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      '--nur-projekt',
      '--datei',
      aussenDatei,
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(rAussen.status, 1);
    assert.equal(rAussen.stdout.includes('GEHEIM_ZEILE_AUSSEN'), false);
    assert.match(JSON.parse(rAussen.stdout).fehler, /außerhalb des Projektordners/);

    // 4. Relativer Pfadausbruch (..) wird abgelehnt
    assert.equal(pfadImProjektPruefen('../package.json', wurzel).ok, false);

    // 5. Symlink innerhalb des Projektordners nach draußen wird nach Auflösung abgelehnt
    const relLink = relative(wurzel, symlinkPfad);
    const pLink = pfadImProjektPruefen(relLink, wurzel);
    assert.equal(pLink.ok, false);
    assert.match(pLink.fehler, /außerhalb des Projektordners/);
    const rLink = spawnSync(process.execPath, [
      join(wurzel, 'werkzeuge', 'pruefskript.mjs'),
      '--nur-projekt',
      '--datei',
      relLink,
    ], { encoding: 'utf8', cwd: wurzel });
    assert.equal(rLink.status, 1);
    assert.equal(rLink.stdout.includes('GEHEIM_ZEILE_AUSSEN'), false);
    assert.match(JSON.parse(rLink.stdout).fehler, /außerhalb des Projektordners/);
  } finally {
    rmSync(aussen, { recursive: true, force: true });
    rmSync(innenOrdner, { recursive: true, force: true });
  }
});

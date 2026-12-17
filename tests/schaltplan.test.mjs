// Schaltplan und Steckplan (docs/SCHALTPLAN.md): Datenmodell aus dem Beispiel „zwei-leds“ und aus einem LED-Feld mit 55 Teilen
// (tests/daten/schaltplan-led-feld.json), Netze gleich denen des Rechenkerns (mit idealen Leitungen und offenen Schaltern), gespeicherte Lage bleibt,
// Bearbeiten ändert keine Netze, SVG mit einem Symbol je Teil, Steckplan vollständig, Speichern mit Basis (409), PDF über Chrome (ohne Chrome übersprungen).
// Alles in Temp-Ordnern (ENGINE_LAGER_ORDNER, OHMWERK_EINSTELLUNGEN), nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beispiele } from './engine-teile.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'schaltplan-'));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'keine-beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'ohmwerk.json');
writeFileSync(process.env.OHMWERK_EINSTELLUNGEN, JSON.stringify({ inventar: { art: 'aus' } }));
for (const [id, quelle] of [['zwei-leds', join(beispiele, 'lager', 'zwei-leds', 'aufbau.json')], ['led-feld', join(wurzel, 'tests', 'daten', 'schaltplan-led-feld.json')]]) {
  mkdirSync(join(tmp, 'lager', id), { recursive: true }); cpSync(quelle, join(tmp, 'lager', id, 'aufbau.json'));
}
const O = await import('../werkzeuge/ohmwerk.mjs');
const S = await import('../werkzeuge/schaltplan.mjs');
const M = await import('../public/ohm/schaltplan-modell.js');
const { kernRechnen, kernProgramm } = await import('../werkzeuge/kern.mjs');
const { chrome } = await import('../werkzeuge/plattform.mjs');
const kat = O.katalogLesen();
const tief = (x) => JSON.parse(JSON.stringify(x));
const IDS = ['zwei-leds', 'led-feld'];
// Netze als Zerlegung: Punkt → sortierte Liste seiner Netzgenossen
const zerlegung = (netze, nur = null) => { const m = new Map(); for (const n of netze) { const p = n.punkte.filter((x) => !nur || nur.has(x)).sort(); for (const x of p) m.set(x, p.join(' ')); } return m; };

test('Datenmodell: je Bauteil ein Symbol mit Pins im Raster, Netze, Leitungen, Version', () => {
  for (const id of IDS) {
    const a = O.aufbauLesen(id), m = M.schaltplanAus(a, kat);
    assert.equal(m.version, 1);
    assert.deepEqual(m.symbole.map((s) => s.teil), a.bauteile.map((b) => b.id), `${id}: je Teil ein Symbol in der Reihenfolge des Aufbaus`);
    for (const s of m.symbole) {
      assert.ok(M.DREHUNGEN.includes(s.drehung)); assert.ok(s.pins.length >= 2, `${s.teil} hat Pins`);
      for (const p of s.pins) { assert.equal(p.x % 10, 0); assert.equal(p.y % 10, 0); assert.ok(p.netz, `${s.teil}.${p.name} hat ein Netz`); }
    }
    assert.ok(m.leitungen.length > 0 && m.leitungen.every((l) => l.weg.length >= 2));
  }
  const m = M.schaltplanAus(O.aufbauLesen('led-feld'), kat);
  assert.equal(m.symbole.length, 55);
  const kz = Object.fromEntries(m.symbole.map((s) => [s.teil, s.kennzeichen]));
  assert.equal(kz.B1, '-G1'); assert.equal(kz.R1, '-R1'); assert.equal(kz.D1, '-P1');
  const z = M.schaltplanAus(O.aufbauLesen('zwei-leds'), kat), k2 = Object.fromEntries(z.symbole.map((s) => [s.teil, s.kennzeichen]));
  assert.deepEqual(k2, { B1: '-G1', R1: '-R1', D1: '-P1', T1: '-S1', R2: '-R2', D2: '-P2', C1: '-C1' }, 'Kennbuchstaben mit Beleg (Fachkunde 2, S. 152)');
  // Strompfad senkrecht: R1 über D1 über T1 in einer Spalte, Plus-Schiene oben
  const lage = Object.fromEntries(z.symbole.map((s) => [s.teil, s]));
  assert.ok(lage.R1.x === lage.D1.x && lage.D1.x === lage.T1.x && lage.R1.y < lage.D1.y && lage.D1.y < lage.T1.y);
  assert.ok(z.leitungen.some((l) => l.schiene === 'plus') && z.leitungen.some((l) => l.schiene === 'minus'));
});

test('Kennbuchstaben ohne Beleg bleiben offen und neutral (Ohmwerk-Kennung ohne Minuszeichen)', () => {
  const a = { bauteile: [{ id: 'Q1', typ: 'npn-2sc945', modell: 'npn', pins: {} }, { id: 'D1', typ: 'diode-1n4148', modell: 'diode', pins: {} }, { id: 'U1', typ: 'lm358', modell: 'ic', pins: {} }, { id: 'U2', typ: 'ne555', modell: 'ic', pins: {} }, { id: 'P1', typ: 'poti-16mm-b10k', modell: 'potentiometer', pins: {} }], leitungen: [], traeger: [] };
  const m = M.schaltplanAus(a, kat), s = Object.fromEntries(m.symbole.map((x) => [x.teil, x]));
  assert.equal(s.Q1.kennzeichen, null); assert.equal(s.Q1.beleg, M.OFFEN);
  assert.equal(s.D1.kennzeichen, null); assert.equal(s.P1.kennzeichen, null); assert.equal(s.U2.kennzeichen, null);
  assert.equal(s.U1.kennzeichen, '-T1', 'LM358: Beispiel Operationsverstärker');
  assert.equal(s.U2.pins.length, 8); assert.equal(s.U2.art, 'kasten');
  const svg = M.schaltplanAus(a, kat) && S.schaltplanSvg(m);
  assert.match(svg, /class="sp-kz sp-offen"[^>]*>Q1</, 'offene Kennung kursiv und ohne Minus');
});

test('Netze des Schaltplans = Netze des Rechenkerns mit idealen Leitungen und offenen Schaltern', { skip: !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut' }, async () => {
  for (const id of IDS) {
    const a = O.aufbauVollstaendig(O.aufbauLesen(id)), plan = tief(a);
    for (const l of plan.leitungen ?? []) delete l.laenge_mm;   // ohne Länge rechnet der Kern eine Leitung ideal (kern/VERTRAG.md)
    for (const b of plan.bauteile) if (['taster', 'schalter', 'umschalter'].includes(b.modell)) { b.intern = b.modell === 'taster' ? [['1', '2'], ['3', '4']] : []; b.modell = 'verbinder'; delete b.zustand; }
    const kern = (await kernRechnen(plan, 'netze')).netze, eigen = M.netzeAus(a, kat);
    const punkte = new Set(kern.flatMap((n) => n.punkte));
    assert.deepEqual(zerlegung(eigen, punkte), zerlegung(kern), `${id}: gleiche Netze wie der Kern`);
    assert.equal(eigen.length, kern.length, `${id}: gleich viele Netze`);
    // Und gegen die echte Rechnung mit offenen Tastern: Jedes Netz des Kerns liegt ganz in einem Netz des Plans (Leitungen mit Widerstand teilen nur feiner)
    const offen = O.aufbauLesen(id); for (const b of offen.bauteile) if (b.modell === 'taster') b.zustand = 'los';
    const echt = (await O.rechnen(null, { aufbau: offen })).netze, z = zerlegung(eigen);
    for (const n of echt) assert.equal(new Set(n.punkte.map((p) => z.get(p))).size, 1, `${id}: ${n.id} liegt in einem Plan-Netz`);
  }
  // Der gedrückte Taster in „zwei-leds“: Der Kern legt ihn zusammen, der Plan zeichnet ihn stromlos mit zwei Netzen
  const a = O.aufbauLesen('zwei-leds'), n = M.netzeAus(a, kat), von = (p) => n.find((x) => x.pins.includes(p)).id;
  assert.notEqual(von('T1.1'), von('T1.3')); assert.equal(von('T1.1'), von('T1.2'));
});

test('Lage: gespeicherte Positionen gehen vor und bleiben nach erneutem Erzeugen erhalten; Bearbeiten ändert keine Netze', async () => {
  const id = 'zwei-leds', vor = O.aufbauLesen(id), netzeVor = M.netzeAus(vor, kat);
  let r = await S.symbolSpeichern(id, { teil: 'R1', x: 333, y: 77, drehung: 180, basis: vor.basis });
  const r1 = r.schaltplan.symbole.find((s) => s.teil === 'R1');
  assert.deepEqual([r1.x, r1.y, r1.drehung, r1.gespeichert], [330, 80, 180, true], 'ins Raster 10 gelegt');
  const neu = await S.schaltplanLesen(id), r1b = neu.schaltplan.symbole.find((s) => s.teil === 'R1');
  assert.deepEqual([r1b.x, r1b.y, r1b.drehung], [330, 80, 180], 'nach erneutem Erzeugen dieselbe Lage');
  assert.deepEqual(M.netzeAus(neu.aufbau, kat), netzeVor, 'Netze unverändert');
  const a = neu.aufbau;
  assert.deepEqual(a.bauteile, vor.bauteile); assert.deepEqual(a.leitungen, vor.leitungen);
  // Leitungsweg: gespeichert, solange er alle Anschlüsse trifft; sonst wieder selbst verlegt und als veraltet markiert
  const n = neu.schaltplan.netze.find((x) => x.pins.includes('R2.2')), punkte = neu.schaltplan.symbole.flatMap((s) => s.pins.filter((p) => p.netz === n.id && !p.zweit).map((p) => [p.x, p.y]));
  const weg = [punkte[0], [punkte[0][0] + 40, punkte[0][1]], [punkte[0][0] + 40, punkte[1][1]], punkte[1]];
  r = await S.wegSpeichern(id, { netz: n.id, weg, basis: neu.aufbau.basis });
  assert.ok(r.schaltplan.leitungen.some((l) => l.netz === n.id && l.quelle === 'gespeichert'));
  assert.deepEqual(M.netzeAus(r.aufbau, kat), netzeVor, 'auch der Leitungsweg ändert keine Netze');
  assert.deepEqual(S.wegAusText('0,0 40,0 | 40,80 40,90'), [[[0, 0], [40, 0]], [[40, 80], [40, 90]]]); assert.equal(S.wegAusText(''), null);
  r = await S.wegSpeichern(id, { netz: n.id, weg: weg.map((p) => p.join(',')).join(' '), basis: r.aufbau.basis });
  assert.ok(r.schaltplan.leitungen.some((l) => l.netz === n.id && l.quelle === 'gespeichert'), 'Weg als Text für Agenten');
  r = await S.symbolSpeichern(id, { teil: 'D2', x: 900, y: 900, drehung: 0, basis: r.aufbau.basis });
  assert.ok(r.schaltplan.leitungen.some((l) => l.netz === n.id && l.veraltet), 'Weg passt nach dem Verschieben nicht mehr');
  // Zurücksetzen: wieder selbst gelegt
  r = await S.symbolSpeichern(id, { teil: 'R1', zuruecksetzen: true, basis: r.aufbau.basis });
  assert.equal(r.schaltplan.symbole.find((s) => s.teil === 'R1').gespeichert, false);
  // Alte Basis: 409, nichts geschrieben
  await assert.rejects(S.symbolSpeichern(id, { teil: 'R1', x: 0, y: 0, basis: vor.basis }), (e) => e.code === 409);
  await assert.rejects(S.symbolSpeichern(id, { teil: 'R1', x: 0, y: 0 }), (e) => e.code === 409, 'ohne Basis kein Speichern');
  assert.throws(() => M.symbolSetzen(tief(vor), 'R1', { x: 0, y: 0, drehung: 45 }), /drehung/);
  assert.throws(() => M.symbolSetzen(tief(vor), 'X9', { x: 0, y: 0 }), /Kein Bauteil/);
  assert.throws(() => M.leitungsWeg(tief(vor), 'N1', [[0, 0]], kat), /weg/);
  assert.throws(() => M.symbolSetzen(tief(vor), 'R1', { x: 0, y: 0, kennzeichen: '<b>' }), /kennzeichen/);
  // Der Kern liest einen Aufbau mit Schaltplan wie vorher
  const e = await O.rechnen(null, { aufbau: O.aufbauLesen(id) }).catch((x) => x);
  if (existsSync(kernProgramm())) assert.ok(Array.isArray(e.netze), 'Rechenkern rechnet mit aufbau.schaltplan');
});

test('SVG: gültiges Dokument mit je einem Symbol je Teil, Werte wie wertText', () => {
  for (const id of IDS) {
    const a = O.aufbauLesen(id), m = M.schaltplanAus(a, kat), svg = S.schaltplanSvg(m, { titel: a.titel });
    assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"[^>]* viewBox="[-\d. ]+"/);
    assert.ok(svg.endsWith('</svg>'));
    for (const b of a.bauteile) assert.equal(svg.split(`data-teil="${b.id}"`).length - 1, 1, `${id}: ein Symbol für ${b.id}`);
    assert.equal((svg.match(/<g class="sp-symbol[ "]/g) ?? []).length, a.bauteile.length);
    // ausgeglichene Tags (einfacher Prüfer ohne Bibliothek)
    const stapel = []; for (const t of svg.replace(/<style>[\s\S]*?<\/style>/, '').matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g)) { if (t[3]) continue; if (t[1]) assert.equal(stapel.pop(), t[2]); else stapel.push(t[2]); }
    assert.equal(stapel.length, 0, `${id}: alle Tags geschlossen`);
    for (const b of O.aufbauVollstaendig(a).bauteile) assert.equal(M.wertText(b), O.wertText(b), `${b.id}: gleicher Wert wie ohmwerk.mjs`);
  }
  const heikel = { titel: '<script>', bauteile: [{ id: 'R1', typ: 'widerstand-0207', modell: 'widerstand', name: '<img onerror=x>', werte: { R: { wert: 1, quelle: 'aufdruck' } }, pins: {} }], leitungen: [], traeger: [] };
  assert.doesNotMatch(S.schaltplanSvg(M.schaltplanAus(heikel, kat), { titel: heikel.titel }), /<script>|<img/);
});

test('Steckplan: jede Belegung je Bauteil und Pin, jede Steckbrücke mit Farbe und IEC-Kurzzeichen', () => {
  for (const id of IDS) {
    const a = O.aufbauLesen(id), st = M.steckplanAus(a, kat);
    const erwartet = a.bauteile.flatMap((b) => kat.bauteile.find((e) => e.typ === b.typ).pins.map((p) => `${b.id}.${p.name}`));
    assert.deepEqual(st.zeilen.map((z) => `${z.teil}.${z.pin}`), erwartet, `${id}: alle Pins`);
    for (const z of st.zeilen) { const b = a.bauteile.find((x) => x.id === z.teil); assert.equal(z.loch, b.pins[z.pin] ?? null); assert.ok(z.netz); }
    assert.equal(st.leitungen.length, a.leitungen.length);
    for (const l of st.leitungen) { assert.ok(l.name && l.beleg.includes('60757')); assert.match(l.kurz, /^[A-Z]{2}$/); assert.match(l.kurzBeleg, /60757:2021, Tabelle 1/); }
  }
  const z = M.steckplanAus(O.aufbauLesen('zwei-leds'), kat).zeilen.find((r) => r.teil === 'R1' && r.pin === '1');
  assert.deepEqual(z.leitungen.map((l) => [l.id, l.name]), [['L1', 'Rot']], 'Steckbrücke L1 steckt im Streifen von R1.1');
  assert.match(z.streifen, /Spalte 10/);
});

test('PDF auf Anforderung: A4 und A3 quer im Export-Ordner, Schriftfeld sagt „angelehnt an“', { skip: !chrome() && 'Chrome nicht gefunden' }, async () => {
  // Frist: Chrome ohne Fenster druckte die Seite am 15.12.2026 in 0,72 s (gemessen); 60 s in schaltplanPdf ist die Grenze für einen hängenden Chrome
  const a4 = await S.schaltplanPdf('zwei-leds', { format: 'A4' });
  assert.equal(a4.datei, join(tmp, 'lager', 'zwei-leds', 'export', 'schaltplan.pdf'));
  const t = readFileSync(a4.datei, 'latin1'); assert.ok(t.startsWith('%PDF-'));
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(t); assert.ok(box, 'Seitengröße lesbar');
  assert.ok(Math.abs(+box[1] - 841.9) < 2 && Math.abs(+box[2] - 595.3) < 2, `A4 quer, war ${box[1]} × ${box[2]}`);
  const a3 = await S.schaltplanPdf('led-feld', { format: 'A3', ziel: join(tmp, 'a3.pdf') });
  const b3 = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/.exec(readFileSync(a3.datei, 'latin1'));
  assert.ok(Math.abs(+b3[1] - 1190.6) < 2 && Math.abs(+b3[2] - 841.9) < 2, `A3 quer, war ${b3[1]} × ${b3[2]}`);
  await assert.rejects(S.schaltplanPdf('zwei-leds', { format: 'A5' }), /A4 oder A3/);
  const html = S.schaltplanSeite(O.aufbauLesen('zwei-leds'), M.schaltplanAus(O.aufbauLesen('zwei-leds'), kat));
  assert.match(html, /angelehnt an/); assert.match(html, /Kein Nachweis der Konformität/);
});

test.after(() => rmSync(tmp, { recursive: true, force: true }));

test('Alle angebotenen Aderfarben haben das Zeichen aus IEC 60757:2021, Tabelle 1', async () => {
  const { LEITUNGSFARBEN } = await import('../public/ohm/farben.js');
  const ist = Object.fromEntries(Object.keys(LEITUNGSFARBEN).map(f => [f, M.farbeAngabe(f).kurz]));
  assert.deepEqual(ist, { rot: 'RD', schwarz: 'BK', blau: 'BU', gelb: 'YE', gruen: 'GN', orange: 'OG', weiss: 'WH', violett: 'VT', grau: 'GY', braun: 'BN' });
  assert.equal(M.farbeAngabe('unbekannt').kurz, null);
  assert.equal(M.farbeAngabe('constructor').kurz, null);
});

test('Schaltzeichen zeigen die historische Referenz am passenden Teil und nie pauschal an einer Stromversorgung', () => {
  const { symbole } = M.schaltplanAus(O.aufbauLesen('zwei-leds'), kat);
  const beleg = id => symbole.find(s => s.teil === id).vergleich;
  assert.equal(beleg('R1').id, 'S00555'); assert.equal(beleg('D1').id, 'S01919');
  assert.equal(beleg('B1').id, 'S01342'); assert.equal(beleg('D1').stand, '2019-03-05');
  assert.equal(M.zeichenBeleg('quelle', 'labornetzteil'), null);
  assert.equal(M.zeichenBeleg('kasten', 'ne555'), null);
  assert.equal(M.zeichenBeleg('taster', 'taster-6x6'), null);
});

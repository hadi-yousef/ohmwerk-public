// Gebogene Beine und versetzte Körper (public/ohm/beine.js, werkzeuge/kollision.mjs). Auftrag des Nutzers: Kollisionen nicht nur durch
// Umstecken lösen, sondern die vorhandene Länge der LED-Beine nutzen und biegen, ohne die Löcher zu ändern. Geprüft:
//  1. Rechnung je Bein mit den belegten Längen (Kingbright WP7113, Katalog „beine“): reicht, reicht nicht, Mindesthöhe der ersten Biegung,
//     Biegeradius (Innenradius als Eingabe, sonst der kleinste geometrisch mögliche).
//  2. Weg der Beine: beginnt im Loch, Bögen mit Radius, endet am versetzten Körper, abgewickelte Länge wie in der Rechnung.
//  3. Kollisionen mit Versatz und Höhe: versetzter Körper, Bein durch fremden Körper, Bein über belegtem Loch, Beine aneinander.
//  4. Auflösen durch Biegen am echten „LED-Feld 9 V“ (Kopie): Löcher und Netze bleiben, keine Kollision danach, jede Biegung besteht die Rechnung.
//  5. Über die Schnittstelle an einem Probe-Server (Temp-Ordner): speichern, Verlauf, Rückgängig, klare Meldung bei zu kurzen Beinen, nur prüfen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beinWege, biegungLesen, biegungPruefen, beineVon, biegungWelt, biegeHoehe, laengeUeber, reichweite, EINSTECKTIEFE } from '../public/ohm/beine.js';
import { kollisionen, aufloesen, anwenden, netzeGleich, leitungenAufloesen } from '../werkzeuge/kollision.mjs';
import { probeServer } from './probe-cdp.mjs';
import { fenster } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const E = (typ) => katalog.bauteile.find((e) => e.typ === typ);
const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } };
const led = (id, a, k, biegung) => ({ id, typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: `S1:${a}`, K: `S1:${k}` }, ...(biegung ? { biegung } : {}) });
const aufbau = (bauteile, leitungen = []) => ({ ohmwerk: 1, titel: 'Probe', traeger: [S1], bauteile, leitungen, messungen: [], masse: [] });
const r2 = (x) => Math.round(x * 100) / 100;

test('Rechnung je Bein mit belegten Längen (Kingbright WP7113: 27 mm, Kathode 1,5 ± 1 mm kürzer, 3 mm bis zur ersten Biegung) und Biegeradius', () => {
  const e = E('led-5mm-rot');
  assert.match(beineVon(e).fundstelle, /WP7113ID.*S\. 4/);
  const ok = biegungPruefen(e, biegungLesen({ versatz_mm: [5, 0] }, beineVon(e)), ['A', 'K']);
  // Mindesthöhe: 3 mm bis zur Biegung + zwei Viertelbögen mit Mittellinienradius 0 + 0,75/2 = 0,375 mm (Innenradius 0, Vierkant-Größtmaß 0,75): 3 + 2·0,375 = 3,75
  assert.equal(ok.ok, true); assert.equal(ok.biegung.hoehe_mm, 3.75);
  // Weg über dem Brett: 3,75 − 0,75 + π·0,375 + (5 − 0,75) = 8,428 mm; mit 3 mm im Loch 11,43. A: 27 − 11,428 = 15,57; K: 24,5 − 11,428 = 13,07
  assert.deepEqual(ok.beine.map((b) => [b.pin, b.noetig_mm, b.da_mm, b.rest_mm]), [['A', 11.43, 27, 15.57], ['K', 11.43, 24.5, 13.07]]);
  assert.match(ok.beine[0].rechnung, /^3 im Loch \+ 3,75 Höhe \+ 5 Versatz − 0,32 durch die Bögen = 11,43 mm/);
  assert.match(ok.hinweise[0], /Innenradius 0 mm \(kein Mindestradius belegt/); assert.match(ok.hinweise[0], /nicht geprüft/);
  // zu weit: 3 + 3,75 + 20 − 0,32 = 26,43 > 24,5 für K
  const weit = biegungPruefen(e, { versatz_mm: [20, 0], hoehe_mm: 3.75 }, ['A', 'K']);
  assert.equal(weit.ok, false); assert.equal(weit.fehler.length, 1);
  assert.match(weit.fehler[0], /^Bein K reicht nicht: 3 im Loch \+ 3,75 Höhe \+ 20 Versatz − 0,32 durch die Bögen = 26,43 mm; belegt 24,5 mm .* Es fehlen 1,93 mm\.$/);
  // Grenze: d = 24,5 − 3 − 3,75 + (4 − π)·0,375 = 18,07 mm
  assert.equal(reichweite(24.5, 3.75, 0.375), 18.07);
  assert.equal(biegungPruefen(e, { versatz_mm: [0, 18.07], hoehe_mm: 3.75 }, ['A', 'K']).ok, true);
  assert.equal(biegungPruefen(e, { versatz_mm: [0, 18.1], hoehe_mm: 3.75 }, ['A', 'K']).ok, false, '0,02 mm zu weit (Rechnung mit 0,01 mm Toleranz)');
  assert.match(biegungPruefen(e, { versatz_mm: [0, 2], hoehe_mm: 3.7 }, ['A', 'K']).fehler[0], /Draht ins Brett/);
  // kleiner Versatz unter 2·R: zwei flachere Bögen, Mindesthöhe 3 + 2·0,375·sin θ mit cos θ = 1 − 0,5/0,75 → 3,71
  assert.equal(biegeHoehe(beineVon(e), 0.5), 3.71);
  // zu tief: erste Biegung frühestens 3 mm unter dem Körper
  const tief = biegungPruefen(e, { versatz_mm: [2, 0], hoehe_mm: 1 }, ['A', 'K']);
  assert.equal(tief.ok, false); assert.match(tief.fehler[0], /frühestens 3 mm/);
  // gemessener Innenradius als Eingabe: 0,5 mm → Mittellinie 0,875, Mindesthöhe 3 + 1,75 = 4,75
  const r = biegungLesen({ versatz_mm: [5, 0], radius_innen_mm: 0.5 }, beineVon(e));
  assert.deepEqual(r, { versatz_mm: [5, 0], hoehe_mm: 4.75, radius_innen_mm: 0.5 });
  assert.equal(biegungPruefen(e, r, ['A', 'K']).ok, true);
  assert.throws(() => biegungLesen({ versatz_mm: [5, 0], radius_innen_mm: -1 }, beineVon(e)), /Innenradius/);
  // belegter Mindestradius (erfundene Probe-Daten im Katalog-Eintrag): kleinerer Radius wird abgelehnt
  const mitMin = { ...e, beine: { ...e.beine, biegeradius_innen_min_mm: 0.5 } };
  assert.equal(biegeHoehe(beineVon(mitMin)), 4.75, 'ohne Angabe gilt der belegte Mindestradius');
  assert.match(biegungPruefen(mitMin, { versatz_mm: [5, 0], hoehe_mm: 4.75, radius_innen_mm: 0.2 }, ['A', 'K']).fehler[0], /kleiner als der belegte Mindestradius 0,5 mm/);
  // gerade höher stellen geht ohne Mindesthöhe
  assert.equal(biegungPruefen(e, biegungLesen({ versatz_mm: [0, 0], hoehe_mm: 10 }, beineVon(e)), ['A', 'K']).ok, true);
  assert.equal(biegungLesen({ versatz_mm: [0, 0], hoehe_mm: 0 }, beineVon(e)), null, 'kein Versatz, keine Höhe: gerade');
  // ohne belegte Beine kein Biegen, klare Meldung
  const w = biegungPruefen(E('widerstand-0207'), { versatz_mm: [1, 0], hoehe_mm: 3 }, ['1', '2']);
  assert.equal(w.ok, false); assert.match(w.fehler.join(' '), /steht nicht auf geraden Beinen/);
  const elko = biegungPruefen(E('elko-100u-35v'), { versatz_mm: [1, 0], hoehe_mm: 3 }, ['+', '-']);
  assert.equal(elko.ok, false); assert.match(elko.fehler.join(' '), /Beinlänge nicht belegt/);
});

test('Weg der Beine: im Loch, Bögen mit Radius, Biegung frühestens 3 mm unter dem Körper, abgewickelte Länge wie in der Rechnung', () => {
  const pins = { A: { x: 0, y: 8.5, z: 0 }, K: { x: 2.54, y: 8.5, z: 0 } };
  for (const R of [0, 0.375, 0.875]) {
    const w = beinWege(pins, { versatz: { x: 3, z: 4 }, hoehe: 7, knick: 3, radius: R });
    assert.deepEqual(w.mitte, { x: 1.27 + 3, y: 15.5, z: 4 });
    for (const [n, p] of Object.entries(pins)) {
      const pts = w.wege[n];
      assert.deepEqual(pts[0], { x: p.x, y: p.y - EINSTECKTIEFE, z: p.z }, 'beginnt im Loch');
      const ende = pts.at(-1); assert.ok(Math.abs(ende.x - (p.x + 3)) < 1e-9 && ende.y === 15.5 && Math.abs(ende.z - 4) < 1e-9, 'endet am Körper, um den Versatz verschoben');
      // Die letzten 3 mm unter dem Körper sind gerade: Der vorletzte Punkt liegt senkrecht darunter, 3 mm tiefer
      assert.ok(Math.abs(pts.at(-2).y - 12.5) < 1e-9 && Math.abs(pts.at(-2).x - ende.x) < 1e-9);
      const sehnen = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - pts[i].x, q.y - pts[i].y, q.z - pts[i].z), 0);
      const genau = EINSTECKTIEFE + laengeUeber(7, 5, R);
      assert.ok(Math.abs(w.laengen[n] - genau) < 1e-9);
      assert.ok(sehnen <= genau + 1e-9 && genau - sehnen < 0.01, `R ${R}: Sehnen ${sehnen} gegen Bogen ${genau}`);
      // Krümmung: Abstand jedes Bogenpunkts zur Bogenmitte = R (Ebene der Biegung)
      if (R) { const u = { x: 3 / 5, z: 4 / 5 }, s = (q) => (q.x - p.x) * u.x + (q.z - p.z) * u.z, yb = 15.5 - 3 - 2 * R;
        const unten = pts.filter((q) => q.y > yb - 1e-9 && q.y < yb + R + 1e-9 && s(q) < R + 1e-9);
        assert.ok(unten.length >= 8 && unten.every((q) => Math.abs(Math.hypot(s(q) - R, q.y - yb) - R) < 1e-9)); }
    }
    if (!R) assert.equal(w.laengen.A, EINSTECKTIEFE + 7 + 5, 'ohne Radius wie der alte Knickzug');
  }
  // Versatz im Rahmen eines gedrehten Trägers dreht mit, Radius aus den Beindaten
  const t90 = { ...S1, lage: { x: 0, z: 0, drehung: 90 } };
  const bw = biegungWelt({ traeger: [t90] }, led('D1', 'c5', 'c6', { versatz_mm: [2, 0], hoehe_mm: 3.75 }), E('led-5mm-rot'));
  assert.deepEqual([r2(bw.versatz.x), r2(bw.versatz.z)], [0, -2]); assert.equal(bw.knick, 3); assert.equal(bw.radius, 0.375);
});

test('Kollisionen mit Biegung: versetzter Körper, Bein durch fremden Körper, Bein über belegtem Loch, Beine aneinander', () => {
  const art = (r) => r.kollisionen.map((k) => `${k.art}:${k.a}|${k.b}`).sort();
  // zwei LEDs mit gemeinsamer Spalte: gerade 1 Kollision; D1 2,5 mm weg gebogen: keine
  const a = aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')]);
  assert.deepEqual(art(kollisionen(a, katalog)), ['koerper:D1|D2']);
  a.bauteile[0].biegung = { versatz_mm: [-1.77, -1.77], hoehe_mm: 3.75 };
  assert.deepEqual(art(kollisionen(a, katalog)), [], 'Körper versetzt, Beine laufen weg vom Nachbarn');
  // Die gerade LED steht auf einem 1,6 mm hohen Sockel. Erst oberhalb von 1,6 + 8,6 = 10,2 mm sind die Körper getrennt.
  const h = aufbau([led('D1', 'c5', 'c6', { versatz_mm: [0, 0], hoehe_mm: 8.7 }), led('D2', 'd6', 'd7')]);
  assert.deepEqual(art(kollisionen(h, katalog)), ['bein:D1.K|D2', 'koerper:D1|D2']);
  h.bauteile[0].biegung.hoehe_mm = 10.3;
  assert.deepEqual(art(kollisionen(h, katalog)), ['bein:D1.K|D2'], 'Körper getrennt in der Höhe, Bein K von D1 läuft durch D2');
  // Bein über ein belegtes Loch: D1 waagrecht über e5 gebogen, dort steckt eine Leitung. Die Leitung steigt dort auf: Sie berührt das Bein und
  // läuft in den versetzten Körper (Art „leitung“)
  const l = aufbau([led('D1', 'c5', 'c6', { versatz_mm: [0, 5.08], hoehe_mm: 3.75 })], [{ id: 'L1', von: 'S1:e5', nach: 'S1:j30' }]);
  const kl = kollisionen(l, katalog).kollisionen;
  assert.ok(kl.some((k) => k.art === 'bein' && k.a === 'D1.A' && k.loch === 'S1:e5' && /L1\.von/.test(k.grund)), JSON.stringify(kl));
  assert.deepEqual(art({ kollisionen: kl.filter((k) => k.art === 'leitung') }), ['leitung:L1|D1', 'leitung:L1|D1.A']);
  // Beine aneinander: D1 (a10, b10) vier Raster nach +x gebogen, D2 (d11, e11) drei Raster nach −z, beide auf derselben Höhe: Die waagrechten
  // Stücke kreuzen sich über Spalte 11, die Körper bleiben 7,62 mm auseinander. Blanke Drähte, die sich berühren: Kurzschluss
  const x = aufbau([led('D1', 'a10', 'b10', { versatz_mm: [10.16, 0], hoehe_mm: 3.75 }), led('D2', 'd11', 'e11', { versatz_mm: [0, -7.62], hoehe_mm: 3.75 })]);
  const kx = kollisionen(x, katalog).kollisionen;
  assert.ok(kx.length >= 2 && kx.every((k) => k.art === 'bein' && /Kurzschluss/.test(k.grund)), JSON.stringify(kx));
  assert.ok(kx.some((k) => k.a === 'D1.K' && k.b === 'D2.A'), 'D2.A läuft über das Bein K von D1');
});

test('Eigene Beine einer LED: Kreuzung und Drahtstärke zählen, Bögen am selben Bein bleiben frei', () => {
  for (const farbe of ['rot', 'gruen', 'gelb', 'blau']) {
    const d = { ...led('D1', 'c5', 'c6'), typ: 'led-5mm-' + farbe }, a = aufbau([d]);
    const pruefe = (versatz_mm) => {
      d.biegung = { versatz_mm, hoehe_mm: 3.75 };
      return kollisionen(a, katalog).kollisionen;
    };
    const direkt = pruefe([5.08, 0]);
    assert.deepEqual(direkt.map((k) => [k.a, k.b]), [['D1.A', 'D1.K']], farbe);
    assert.match(direkt[0].grund, /Kurzschluss/);
    const v = aufloesen(a, katalog, { weg: 'biegen' });
    assert.equal(v.nachher, 0); assert.equal(v.aenderungen.length, 1);
    assert.deepEqual(anwenden(a, v).bauteile[0].pins, d.pins);
    // A biegt um 2,1 mm nach +x: Sein oberer Bogen kommt dem unteren Bogen von K (ab x = 2,54) auf 0,66 mm nahe, nötig 2 · 0,53 = 1,06 mm
    assert.equal(pruefe([2.1, 0])[0].abstand_mm, 0.657);
    // Bei Mindesthöhe steigt K nicht senkrecht, sondern biegt gleich am Brett weg: A bleibt bis 1,6 mm Versatz frei, ab 1,7 mm sind es 1,01 mm < 1,06
    assert.deepEqual(pruefe([1.6, 0]), []);
    assert.equal(pruefe([1.7, 0])[0].abstand_mm, 1.01);
    assert.match(pruefe([-2.31, -0.96])[0].grund, /möglicher Kurzschluss/);
    assert.deepEqual(pruefe([0, 5.08]), []);
  }
});

test('Verschiedene LEDs: Der Abstand der blanken Beine wird in drei Dimensionen geprüft', () => {
  const d1 = led('D1', 'a10', 'b10', { versatz_mm: [10.16, 0], hoehe_mm: 3.75 });
  const d2 = led('D2', 'd11', 'e11', { versatz_mm: [0, -7.62], hoehe_mm: 4.75 });
  const a = aufbau([d1, d2]);
  const treffer = () => kollisionen(a, katalog).kollisionen.filter((k) => k.a === 'D1.K' && k.b === 'D2.A');
  // Die waagrechten Stücke liegen 1 mm übereinander; nötig sind 2 · 0,53 = 1,06 mm (Umkreis des Vierkants 0,75)
  assert.equal(treffer().length, 1); assert.equal(treffer()[0].abstand_mm, 1);
  d2.biegung.hoehe_mm = 4.85;
  assert.deepEqual(treffer(), []);
});

test('Auflösen durch Biegen am echten LED-Feld 9 V (Kopie): Löcher und Netze bleiben, Körper und Beine frei, Brücken mit Vorschlag', () => {
  const a = JSON.parse(readFileSync(join(wurzel, 'tests', 'beispiele', 'kollision', 'led-feld-9v.json'), 'utf8')), roh = JSON.stringify(a);
  const vorher = kollisionen(a, katalog).kollisionen, zahl = (l, art) => l.filter((k) => k.art === art).length;
  // 18 LED-Paare mit gemeinsamer Spalte, dazu 18 Brücken mit einem Ende neben einem LED-Kragen (die Wege weichen sonst aus, public/ohm/wege.js)
  assert.equal(vorher.length, 36); assert.equal(zahl(vorher, 'koerper'), 18); assert.equal(zahl(vorher, 'leitung'), 18);
  const v = aufloesen(a, katalog, { weg: 'biegen' });
  assert.equal(v.weg, 'biegen'); assert.equal(v.vorher, 36);
  assert.equal(v.aenderungen.length, 36, 'alle 36 LEDs: je Paar eine aus der anderen, dazu aus dem Weg der Brücken');
  const nach = anwenden(a, v), k = kollisionen(nach, katalog).kollisionen;
  // Biegen nimmt die LEDs auch aus dem Weg der Brücken: Die Kragen geben die Löcher der Brückenenden frei, die Wege suchen sich selbst
  // um die versetzten Körper und gebogenen Beine herum. Übrig bleibt nichts (bis 16.12.2026 lagen gerade Bügel noch ineinander).
  assert.deepEqual(k, []); assert.deepEqual(v.rest, []);
  assert.ok(netzeGleich(a, nach));
  assert.deepEqual(nach.leitungen, a.leitungen);
  for (const b of nach.bauteile) assert.deepEqual(b.pins, a.bauteile.find((q) => q.id === b.id).pins, `${b.id}: Löcher unverändert`);
  for (const x of v.aenderungen) {
    assert.ok(!x.pins_neu, 'keine Umsteckung');
    const p = biegungPruefen(E(nach.bauteile.find((b) => b.id === x.teil).typ), x.biegung_neu, ['A', 'K']);
    assert.ok(x.biegung_neu.hoehe_mm >= 3.75, 'Platz für Draht und Bögen über dem Brett');
    assert.equal(p.ok, true, `${x.teil}: Länge reicht`); assert.ok(x.beine.every((b) => b.rest_mm >= 0));
  }
  // Danach die Brücken: jede Änderung netzgleich, danach keine Kollision mehr
  const L = leitungenAufloesen(nach, katalog), fertig = anwenden(nach, L);
  assert.equal(L.nachher, 0); assert.equal(kollisionen(fertig, katalog).kollisionen.length, 0); assert.ok(netzeGleich(a, fertig));
  assert.equal(JSON.stringify(a), roh, 'Eingabe bleibt unverändert');
  // Umstecken bleibt wählbar und unverändert die Vorgabe
  assert.equal(aufloesen(a, katalog).weg, 'umstecken');
});

test('Biegen geht nicht, wo die Länge nicht reicht oder nur Teile ohne Beine bewegt werden dürfen: begründeter Rest, nichts geändert', () => {
  const a = aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')]), roh = JSON.stringify(a);
  // Erfundene Probe-Daten: Beine nur 8 mm lang (K: 8 − 2,5 = 5,5 mm < 3 im Loch + 3,75 Mindesthöhe): kein Versatz möglich
  const kurz = structuredClone(katalog); for (const e of kurz.bauteile) if (e.beine) e.beine = { ...e.beine, laenge_min: 8 };
  const v = aufloesen(a, kurz, { weg: 'biegen' });
  assert.deepEqual(v.aenderungen, []); assert.equal(v.nachher, 1);
  assert.match(v.rest[0].grund, /durch Biegen nicht lösbar \(D1: Bein K reicht nicht: .*; D2: Bein K reicht nicht/);
  // nur ein Widerstand darf bewegt werden
  const wid = { id: 'R1', typ: 'widerstand-0207', modell: 'widerstand', werte: {}, pins: { 1: 'S1:a1', 2: 'S1:a5' } };
  const w = aufloesen(aufbau([...a.bauteile, wid]), katalog, { weg: 'biegen', teile: ['R1'] });
  assert.deepEqual(w.aenderungen, []); assert.match(w.rest[0].grund, /nur bestimmte Teile/);
  assert.equal(JSON.stringify(a), roh);
});

// ── über die Schnittstelle (Probe-Server, Temp-Ordner) ───────────────────────────────────────────────────────────────────────────────
let S;
const AGENT = { 'x-engine-aktion': 'probe' };
const sende = async (p, o = {}, kopf = {}) => { const r = await fetch(S.basis + p, { method: 'POST', headers: { ...fenster(S.basis), 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o) }); return { code: r.status, d: await r.json() }; };
const lies = async (p) => (await fetch(S.basis + p)).json();
before(async () => { S = await probeServer({ lager: { zwei: aufbau([led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')]) } }); });
after(async () => { await S?.ende(); });

test('Schnittstelle: Beine biegen, im Aufbau gespeichert, im Verlauf, Rückgängig, klare Meldung, nur prüfen', async () => {
  const P = '/api/app/ohm/aufbau/zwei';
  const vorher = (await lies(P)).aufbau;
  // nur prüfen: nichts gespeichert
  const pr = await sende(`${P}/bauteil/D1/biegen`, { versatz_mm: [-2.5, -1], pruefen: true }, AGENT);
  assert.equal(pr.code, 200); assert.equal(pr.d.ok, true); assert.equal(pr.d.beine.length, 2);
  assert.equal(pr.d.kollisionen.anzahl, 1, 'ausreichend Länge, aber eigene Beine zu nah');
  assert.deepEqual([pr.d.kollisionen.paare[0].a, pr.d.kollisionen.paare[0].b], ['D1.A', 'D1.K']);
  assert.match(pr.d.kollisionen.paare[0].grund, /möglicher Kurzschluss/);
  assert.equal((await lies(P)).aufbau.basis, vorher.basis, 'prüfen speichert nichts');
  // zu kurz: 422 mit Rechnung, Datei unverändert
  const zu = await sende(`${P}/bauteil/D1/biegen`, { versatz_mm: [25, 0], hoehe_mm: 3.75, basis: vorher.basis }, AGENT);
  assert.equal(zu.code, 422); assert.match(zu.d.fehler, /D1 lässt sich so nicht biegen: Bein A reicht nicht: .* = 31,43 mm; .* Es fehlen 4,43 mm\./);
  assert.equal((await lies(P)).aufbau.basis, vorher.basis);
  // biegen als Agent: kurze Antwort mit Rechnung je Bein, Kollision weg
  const ok = await sende(`${P}/bauteil/D1/biegen`, { versatz_mm: [-1.77, -1.77], basis: vorher.basis }, AGENT);
  assert.equal(ok.code, 200, JSON.stringify(ok.d)); assert.deepEqual(ok.d.bauteil.biegung, { versatz_mm: [-1.77, -1.77], hoehe_mm: 3.75 });
  assert.equal(ok.d.biegung.beine.length, 2); assert.equal(ok.d.kollisionen.anzahl, 0);
  assert.deepEqual(ok.d.bauteil.pins, vorher.bauteile[0].pins, 'Löcher bleiben');
  const v = await lies(`${P}/verlauf`);
  assert.match(v.eintraege.at(-1).anlass, /^D1: Beine gebogen \(Versatz -1,77 \| -1,77 mm, Höhe 3,75 mm\)$/); assert.equal(v.eintraege.at(-1).wer, 'agent');
  // Rückgängig (eigener Schritt des Agenten): Biegung weg, Kollision wieder da
  const z = await sende(`${P}/rueckgaengig`, {}, AGENT);
  assert.equal(z.code, 200); const a2 = (await lies(P)).aufbau;
  assert.equal(a2.bauteile[0].biegung, undefined); assert.equal((await lies(`${P}/kollisionen`)).kollisionen.length, 1);
  // Auflösen durch Biegen über die Schnittstelle, ein Schritt
  const k = await sende(`${P}/kollisionen/aufloesen`, { weg: 'biegen', basis: a2.basis });
  assert.equal(k.code, 200); assert.equal(k.d.weg, 'biegen'); assert.equal(k.d.gebogen.length, 1); assert.deepEqual(k.d.rest, []);
  assert.equal((await lies(`${P}/kollisionen`)).kollisionen.length, 0);
  assert.match((await lies(`${P}/verlauf`)).eintraege.at(-1).anlass, /Kollisionen durch Biegen aufgelöst/);
  // gerade stellen (über bauteil_aendern mit biegung null)
  const a3 = (await lies(P)).aufbau, id = k.d.gebogen[0].teil;
  const g = await sende(`${P}/bauteil/${id}`, { biegung: null, basis: a3.basis });
  assert.equal(g.code, 200); assert.equal((await lies(P)).aufbau.bauteile.find((b) => b.id === id).biegung, undefined);
  // Vorschlag zum Biegen lesen, ohne zu ändern
  const vs = await lies(`${P}/kollisionen?weg=biegen`);
  assert.equal(vs.vorschlag.weg, 'biegen'); assert.equal(vs.vorschlag.aenderungen.length, 1);
});

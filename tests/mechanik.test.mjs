// Mechanik im Steckbrett: Halteprüfung, realer Biegeradius, abgewickelte Länge, Kollisionen mit frei verlaufenden Steckbrücken.
// Reine Rechnung ohne Server und ohne Fenster; three.js in Node (tests/three-in-node.mjs) nur, um die gezeichnete Geometrie nachzumessen.
// Belege und Grenzen: docs/MECHANIK.md. Daten: kleine erfundene Aufbauten und eine Kopie des LED-Felds 9 V aus tests/beispiele (nie echte Daten).
//  1. Gleiche Geometrie: Schlauch der Brücke (teile3d.js leitungKoerper mit dem Weg aus wege.js) und Beine der LED (ledBein) liegen genau auf den
//     Punkten, mit denen Server und Kollisionen rechnen (leitung.js, wege.js, beine.js, kollision.mjs).
//  2. Form der Brücke wie in der Drahtfolge: senkrecht aus dem Loch, Biegungen mit höchstens 1,6 mm, Länge genau, gemessene Länge bestimmt
//     die Höhe (16.12.2026 statt des Bügels mit großen Bögen).
//  3. Halteprüfung: Drahtstärke gegen Kontaktbereich, Einstecktiefe, Haltekraft; ohne Beleg „offen“, Werte ohne Quelle zählen nicht.
//  4. Brücken gegen Körper, Beine und Brücken; keine Meldung, wo nichts ist.
//  5. Vorschläge: Umstecken im selben Streifen (der Weg weicht Körpern ohnehin aus), nichts versteckt, Eingabe unverändert, reproduzierbar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leitungsOptionen, leitungsMasse, leitungLaengeMm, leitungRadius, linieAusPlan, hoeheMin, DRAHT, TIEF } from '../public/ohm/leitung.js';
import { beinWege, biegungWelt, laengeUeber } from '../public/ohm/beine.js';
import { traegerMechanik, steckerPruefen, VORLAGEN } from '../public/ohm/mechanik.js';
import { lochWelt } from '../public/ohm/raster.js';
import { kollisionen, leitungenAufloesen, anwenden, netzeGleich, mechanikPruefen, leitungRohr, leitungswege, beinStrecken } from '../werkzeuge/kollision.mjs';

await import('./three-in-node.mjs');
const { bauteilKoerper, leitungKoerper } = await import('../public/ohm/teile3d.js');

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const E = (typ) => katalog.bauteile.find((e) => e.typ === typ);
const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } };
const led = (id, a, k, biegung) => ({ id, typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: `S1:${a}`, K: `S1:${k}` }, ...(biegung ? { biegung } : {}) });
const wid = (id, p1, p2) => ({ id, typ: 'widerstand-0207', modell: 'widerstand', werte: {}, pins: { 1: `S1:${p1}`, 2: `S1:${p2}` } });
const aufbau = (bauteile, leitungen = [], traeger = S1) => ({ ohmwerk: 1, titel: 'Probe', traeger: [traeger], bauteile, leitungen, messungen: [], masse: [] });
const art = (r) => r.kollisionen.map((k) => `${k.art}:${k.a}|${k.b}`).sort();
const loch = (n) => lochWelt(S1, n);
const nahe = (p, q, e = 1e-9) => Math.abs(p.x - q.x) < e && Math.abs(p.y - q.y) < e && Math.abs(p.z - q.z) < e;
const gemessen = (wert) => ({ wert, quelle: 'gemessen' });

test('Gleiche Geometrie: Schlauch der Brücke und Beine der LED liegen auf den Punkten von Server und Kollisionsprüfung', () => {
  for (const [von, nach, l, teile] of [['a5', 'a6', {}, []], ['c5', 'h20', {}, [led('D1', 'e10', 'e11')]], ['-a3', 'e40', { bogen_mm: 12 }, []], ['a1', 'j60', { mechanik: { aussen_mm: gemessen(1.6), laenge_mm: gemessen(140) } }, []]]) {
    const L = { id: 'L1', von: `S1:${von}`, nach: `S1:${nach}`, farbe: 'rot', ...l }, a = loch(von), b = loch(nach), A = aufbau(teile, [L]);
    const w = leitungswege(A, katalog).get('L1'), weg = { plan: w.plan.map((p) => [p.x, p.z]), hoehe: w.hoehe };
    const m = leitungKoerper(L, a, b, weg), soll = linieAusPlan(a, b, w.plan, w.hoehe, { tief: leitungsMasse(L).tief_mm, rho: leitungsMasse(L).rho_mm }).punkte;
    const ist = m.userData.punkte;
    assert.equal(ist.length, soll.length); ist.forEach((p, i) => assert.ok(nahe(p, soll[i]), `${von}→${nach} Punkt ${i}`));
    // Schlauch mit dem Außendurchmesser der Leitung: jeder Ring der Isolierung liegt r um seinen Punkt
    const iso = m.children[0].geometry.attributes.position, r = leitungsMasse(L).aussen_mm / 2, p0 = ist[1];
    for (let k = 0; k < 12; k++) assert.ok(Math.abs(Math.hypot(iso.getX(k) - p0.x, iso.getY(k) - p0.y, iso.getZ(k) - p0.z) - r) < 1e-5, 'Ring mit dem Außenradius');
    // Länge im Aufbau (Server: Weg) gegen die gezeichnete Mittellinie: Sehnen statt Bögen, Unterschied unter 0,06 mm
    let gezeichnet = 0; for (let i = 1; i < ist.length; i++) gezeichnet += Math.hypot(ist[i].x - ist[i - 1].x, ist[i].y - ist[i - 1].y, ist[i].z - ist[i - 1].z);
    assert.ok(Math.abs(gezeichnet - w.laenge_mm) < 0.06, `${gezeichnet} gegen ${w.laenge_mm}`); assert.equal(m.userData.laenge, w.laenge_mm);
    // Kollisionsprüfung: dieselben Punkte, nur auf die Oberfläche (y = 0) bezogen
    const rr = leitungRohr(A, L, null, { katalog }), oben = a.y;
    rr.linie.forEach((p, i) => assert.ok(nahe({ ...p, y: p.y + oben }, soll[i], 1e-9), `Kollision Punkt ${i}`));
    assert.equal(rr.radius, r);
  }
  // LED mit gebogenen Beinen: jedes Stück des gezeichneten Vierkants liegt auf der Strecke, mit der die Kollisionen rechnen
  const d = led('D1', 'c5', 'c6', { versatz_mm: [3.2, -1.5], hoehe_mm: 4.2 }), A = aufbau([d]), e = E('led-5mm-rot');
  const bw = biegungWelt(A, d, e), pins = { A: loch('c5'), K: loch('c6') };
  const g = bauteilKoerper(d, e, pins, { text: () => 'rot', zahl: () => null, zustand: () => null }, bw);
  const wege = beinWege(pins, bw), strecken = beinStrecken(A, d, d.biegung, e);
  for (const pin of ['A', 'K']) {
    const bein = g.children.find((o) => o.name === 'Bein_' + pin), pts = wege.wege[pin];
    assert.ok(nahe(bein.userData.anschluss, pts.at(-1)), 'endet am Körper');
    assert.equal(bein.children.length, pts.length - 1, 'ein Quader je Strecke');
    bein.children.forEach((q, i) => {   // Mitte des Quaders auf der Geraden durch die Strecke, Länge mindestens die Strecke
      const p0 = pts[i], p1 = pts[i + 1], u = { x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z }, l = Math.hypot(u.x, u.y, u.z), c = q.position;
      const t = ((c.x - p0.x) * u.x + (c.y - p0.y) * u.y + (c.z - p0.z) * u.z) / (l * l), f = { x: p0.x + u.x * t, y: p0.y + u.y * t, z: p0.z + u.z * t };
      assert.ok(nahe(c, f, 1e-6) && q.geometry.parameters.height >= l - 1e-9, `${pin} Stück ${i}`);
    });
    // Kollisionen: dieselben Punkte über der Oberfläche (Stück im Loch bei y = 0 abgeschnitten)
    const s = strecken.filter((x) => x.pin === pin), oben = pins.A.y;
    s.forEach((x, i) => assert.ok(nahe({ ...x.b, y: x.b.y + oben }, pts[i + 1], 1e-9)));
  }
});

test('Form der Brücke wie in der Drahtfolge: kleine Biegeradien, Länge genau, gemessene Länge bestimmt die Höhe', () => {
  const a = { x: 0, y: 8.5, z: 0 }, h = hoeheMin(), rho = DRAHT.rho_mm;
  assert.equal(h, DRAHT.blank_mm + rho, 'tiefste Höhe: Biegung beginnt über dem blanken Stück');
  // 2,54 mm gerade: beide Biegungen teilen sich das Stück, Radius 1,27; Länge = 2 · (3 + h − 1,27) + π · 1,27
  const b = { x: 2.54, y: 8.5, z: 0 };
  assert.equal(leitungRadius(a, b).radius_mm, 1.27);
  assert.equal(leitungLaengeMm(a, b), Math.round((2 * (TIEF + h - 1.27) + Math.PI * 1.27) * 10) / 10);
  // 40 mm gerade: Radius 1,6 an beiden Enden, Länge = 2 · (3 + h − 1,6) + π · 1,6 + (40 − 3,2)
  const c = { x: 40, y: 8.5, z: 0 };
  assert.equal(leitungRadius(a, c).radius_mm, rho);
  assert.equal(leitungLaengeMm(a, c), Math.round((2 * (TIEF + h - rho) + Math.PI * rho + 40 - 2 * rho) * 10) / 10);
  // Weg mit einer Ecke (10 mm, dann 5 mm quer): Ecke mit 1,6 mm, alles Waagrechte auf einer Höhe, Länge genau aus Geraden und Bögen
  const e = linieAusPlan(a, { x: 10, y: 8.5, z: 5 }, [{ x: 10, z: 0 }], 4);
  assert.ok(Math.abs(e.rho_min - rho) < 1e-9); assert.ok(e.punkte.filter((p) => p.y > 8.5 + 4 - 1e-9).length >= 10);
  assert.equal(Math.round(e.laenge * 1000) / 1000, Math.round((2 * (TIEF + 4 - rho) + 3 * (Math.PI / 2) * rho + (10 - 2 * rho) + (5 - 2 * rho)) * 1000) / 1000);
  // Innenradius ≥ 0 bei jedem Abstand im Raster (Außen-Ø 1,24 mm): Der Schlauch faltet sich nie in sich selbst
  for (let n = 1; n <= 62; n++) { const r = leitungRadius(a, { x: n * 2.54, y: 8.5, z: 0 }).radius_mm; assert.ok(r - 0.62 >= 0, `${n} Raster: R ${r}`); }
  // gemessene Länge 30 mm über 10 mm Abstand: Höhe so, dass die Länge stimmt (auf 0,1 mm)
  const L = { mechanik: { laenge_mm: gemessen(30) } }, z = { x: 10, y: 8.5, z: 0 };
  assert.equal(leitungLaengeMm(z, a, L), 30); assert.ok(leitungsOptionen(a, z, L).hoehe > h);
  // ohne Quelle zählt die Länge nicht (nicht geraten)
  assert.equal(leitungLaengeMm(a, z, { mechanik: { laenge_mm: { wert: 30 } } }), leitungLaengeMm(a, z));
  // Server-Aufruf mit zwei Punkten bleibt gleich
  assert.equal(leitungLaengeMm(a, z), leitungLaengeMm(a, z, null));
  // Ein belegter Mindestradius innen vergrößert den Biegeradius der Mittellinie
  assert.equal(leitungsMasse({ mechanik: { biegeradius_innen_min_mm: gemessen(2) } }).rho_mm, 2 + 0.62);
});

test('Drahtstärke: Leiter aus dem Querschnitt, Messwerte als Eingabe, Bereich nur mit Beleg am Träger', () => {
  assert.equal(leitungsMasse({}).leiter_mm, 0.511, 'AWG 24: √(4 · 0,205 / π) = 0,511 mm');
  assert.equal(leitungsMasse({ querschnitt_mm2: 0.326 }).leiter_mm, 0.644, 'AWG 22');
  assert.equal(leitungsMasse({ mechanik: { leiter_mm: gemessen(0.6) } }).leiter_mm, 0.6);
  assert.match(leitungsMasse({}).herkunft.aussen_mm, /Modellmaß/);
  // ohne Beleg am Träger: offen, kein Urteil
  const ohne = steckerPruefen({ stecker: 'L1.von', loch: 'S1:a1', draht: { wert: 0.511, art: 'rund', herkunft: 'x' }, tiefe: { wert: 3, herkunft: 'Modellmaß' } }, traegerMechanik(S1), 8.5);
  assert.equal(ohne.status, 'offen'); assert.ok(ohne.punkte.every((p) => p.status === 'offen'));
  // gemessener Bereich am Träger: zu dicker Draht ist ein Fehler
  const t = { ...S1, mechanik: { draht_min_mm: gemessen(0.3), draht_max_mm: gemessen(0.7) } };
  const dick = steckerPruefen({ stecker: 'L1.von', loch: 'S1:a1', draht: { wert: 0.812, art: 'rund', herkunft: 'AWG 20' } }, traegerMechanik(t), 8.5);
  assert.equal(dick.punkte[0].status, 'fehler'); assert.match(dick.punkte[0].text, /Zu dick/);
  assert.equal(steckerPruefen({ draht: { wert: 0.511, art: 'rund', herkunft: 'x' } }, traegerMechanik(t)).punkte[0].status, 'ok');
  // Vorlage BusBoard BB830: nur auf Wunsch am Träger, Datenblatt Rev. 7, Seite 1
  const bb = traegerMechanik({ ...S1, mechanik: { vorlage: 'busboard-bb830' } });
  assert.equal(bb.draht_min_mm, 0.4); assert.equal(bb.draht_max_mm, 0.7); assert.match(bb.herkunft.draht_min_mm, /BB830, Rev. 7/);
  assert.equal(traegerMechanik(S1).draht_max_mm, undefined, 'ein 830er ist nicht stillschweigend ein BB830');
  assert.equal(steckerPruefen({ draht: { wert: 0.511, art: 'rund', herkunft: 'x' } }, bb).punkte[0].status, 'ok');
  // LED-Vierkant 0,5 (bis 0,75) mm: Bereich gilt für Runddraht → Warnung mit Diagonale
  const v = steckerPruefen({ draht: { wert: 0.5, groesst: 0.75, art: 'vierkant', herkunft: 'Kingbright' } }, traegerMechanik(t));
  assert.equal(v.punkte[0].status, 'warnung'); assert.match(v.punkte[0].text, /Diagonale bis 1,06 mm.*Runddraht/);
  // Werte ohne Quelle zählen nicht
  assert.equal(traegerMechanik({ ...S1, mechanik: { draht_max_mm: { wert: 0.7 } } }).draht_max_mm, undefined);
  assert.ok(VORLAGEN['busboard-bb830'].draht_min_mm.fundstelle.includes('21 to 26 AWG'));
});

test('Einstecktiefe und Halt: aus Beinlänge minus Weg über dem Brett, begrenzt durch die Trägerdicke; Haltekraft nur gemessen', () => {
  const t = { ...S1, mechanik: { einstecktiefe_min_mm: gemessen(5), haltekraft_min_n: gemessen(1) } };
  // gerade LED: 27 − 1,6 Flansch = 25,4 mm, mehr als 8,5 mm Trägerdicke → bis 8,5 mm, reicht für 5 mm
  const g = mechanikPruefen(aufbau([led('D1', 'c5', 'c6')], [], t), katalog);
  const a = g.halt.find((h) => h.stecker === 'D1.A'), tiefe = (h) => h.punkte.find((p) => p.frage === 'tiefe');
  assert.equal(tiefe(a).status, 'ok'); assert.match(tiefe(a).text, /Steckt bis 8,5 mm tief/);
  assert.equal(g.beine.find((b) => b.pin === 'K').einstecktiefe_moeglich_mm, 22.9, '24,5 − 1,6');
  // weit gebogen: K hat 24,5 − (3,75 + 18 − 0,32) = 3,07 mm übrig < 5 mm → Fehler
  const w = mechanikPruefen(aufbau([led('D1', 'c5', 'c6', { versatz_mm: [18, 0], hoehe_mm: 3.75 })], [], t), katalog);
  const k = w.halt.find((h) => h.stecker === 'D1.K');
  assert.equal(r2(24.5 - laengeUeber(3.75, 18, 0.375)), 3.07);
  assert.equal(tiefe(k).status, 'fehler'); assert.match(tiefe(k).text, /Steckt bis 3,07 mm tief .* nötig 5 mm/);
  // Haltekraft: ohne Messung offen, gemessen zu klein → Fehler
  assert.equal(k.punkte.find((p) => p.frage === 'halt').status, 'offen');
  const d = led('D1', 'c5', 'c6'); d.werte.haltekraft_n = gemessen(0.8);
  const h = mechanikPruefen(aufbau([d], [], t), katalog).halt.find((x) => x.stecker === 'D1.A').punkte.find((p) => p.frage === 'halt');
  assert.equal(h.status, 'fehler'); assert.match(h.text, /0,8 N \(gemessen\); gefordert 1 N/);
  // Brücke: Einstecktiefe Modellmaß 3 mm < 5 → Fehler; gemessen 6 mm → ok
  const L = { id: 'L1', von: 'S1:a1', nach: 'S1:a9' };
  const b1 = mechanikPruefen(aufbau([], [L], t), katalog).halt.find((x) => x.stecker === 'L1.von');
  assert.equal(tiefe(b1).status, 'fehler'); assert.match(tiefe(b1).text, /Modellmaß/);
  const b2 = mechanikPruefen(aufbau([], [{ ...L, mechanik: { einstecktiefe_mm: gemessen(6) } }], t), katalog).halt.find((x) => x.stecker === 'L1.von');
  assert.equal(tiefe(b2).status, 'ok');
  // Teile ohne belegte Beine: offen, kein Urteil
  assert.ok(mechanikPruefen(aufbau([wid('R1', 'a1', 'a5')]), katalog).offen.some((o) => o.teil === 'R1'));
});

test('Biegeradius der Brücke: Innenradius gegen gemessenen Mindestradius, zu kurze gemessene Länge', () => {
  const kurz = { id: 'L1', von: 'S1:a5', nach: 'S1:a6', mechanik: { biegeradius_innen_min_mm: gemessen(1) } };
  // Die Wegsuche hält den gemessenen Mindestradius ein (jedes gerade Stück mindestens 2 · (0,62 + 1) mm, Befund B6 von Gemini Carbon, 16.12.2026):
  // Der enge Bügel über zwei Löcher (Radius 1,27, innen 0,65 < 1) ist kein gültiger Weg mehr; die Brücke läuft als Schleife mit Radius 1,62, innen 1.
  const r = mechanikPruefen(aufbau([], [kurz]), katalog).leitungen[0];
  assert.equal(r.status, 'ok'); assert.equal(r.innen_mm, 1); assert.ok(r.knicke >= 2 && r.laenge_mm > 10, `Schleife: ${r.knicke} Knicke, ${r.laenge_mm} mm`);
  assert.match(r.text, /Mindestradius 1 mm \(gemessen\)/);
  // Gewählte Höhe 1 mm: Die Biegung aus dem Loch hat nur 1 − 0,35 = 0,65 mm Platz, innen 0,03 < 1 → Fehler
  const tief = mechanikPruefen(aufbau([], [{ ...kurz, bogen_mm: 1 }]), katalog).leitungen[0];
  assert.equal(tief.status, 'fehler'); assert.equal(tief.innen_mm, 0.03); assert.match(tief.text, /Mindestradius 1 mm \(gemessen\)/);
  const lang = mechanikPruefen(aufbau([], [{ ...kurz, nach: 'S1:a30' }]), katalog).leitungen[0];
  assert.equal(lang.status, 'ok');
  const ohne = mechanikPruefen(aufbau([], [{ id: 'L1', von: 'S1:a5', nach: 'S1:a6' }]), katalog).leitungen[0];
  assert.equal(ohne.status, 'offen'); assert.match(ohne.text, /Mindestbiegeradius der Brücke nicht belegt/);
  const zuKurz = mechanikPruefen(aufbau([], [{ id: 'L1', von: 'S1:a5', nach: 'S1:a30', mechanik: { laenge_mm: gemessen(20) } }]), katalog).leitungen[0];
  assert.equal(zuKurz.status, 'fehler'); assert.match(zuKurz.text, /reicht für keinen freien Weg \(kürzester \d/);
});

test('Brücken gegen Körper, Beine und Brücken; keine Meldung, wo nichts ist', () => {
  // Der Weg weicht aus: Brücke von b4 nach b9 an der LED in c5/c6 vorbei (der gerade Bügel lief bis 16.12.2026 durch ihren Kragen)
  const L1 = { id: 'L1', von: 'S1:b4', nach: 'S1:b9' }, k1 = kollisionen(aufbau([led('D1', 'c5', 'c6')], [L1]), katalog);
  assert.deepEqual(art(k1), []);
  // Ende neben dem Kragen (b6: 2,84 mm von der Mitte, Kragen 2,95 + 0,62 Schlauch): Dort kommt kein Draht hoch, ohne die LED zu treffen
  const k1b = kollisionen(aufbau([led('D1', 'c5', 'c6')], [{ id: 'L1', von: 'S1:b6', nach: 'S1:b12' }]), katalog);
  assert.deepEqual(art(k1b), ['leitung:L1|D1']); assert.match(k1b.kollisionen[0].grund, /Ende „von“ steckt in b6 unter dem Körper von D1/);
  // Brücke fest auf 16 mm über die LED (10,2 mm Kuppe): frei
  assert.deepEqual(art(kollisionen(aufbau([led('D1', 'c30', 'c31')], [{ id: 'L1', von: 'S1:c27', nach: 'S1:c34', bogen_mm: 16 }]), katalog)), []);
  // Ende unter dem Widerstandskörper (liegt flach über e11 … e13, Ø 2,4 mm): gemeldet
  const k2 = kollisionen(aufbau([wid('R1', 'e10', 'e14')], [{ id: 'L1', von: 'S1:e12', nach: 'S1:j12' }]), katalog);
  assert.deepEqual(art(k2), ['leitung:L1|R1']);
  // Neben dem Bein des Widerstands (d10 neben e10) auf fester Höhe 1 mm: Der Weg hält Abstand zum Bein, keine Meldung
  assert.deepEqual(art(kollisionen(aufbau([wid('R1', 'e10', 'e14')], [{ id: 'L1', von: 'S1:d10', nach: 'S1:g10', bogen_mm: 1 }]), katalog)), []);
  // zwei Brücken fest auf derselben Höhe (6 mm), die gerade Linie würde kreuzen: Die zweite geht außen herum, keine Meldung
  const zwei = aufbau([], [{ id: 'L1', von: 'S1:c10', nach: 'S1:c20', bogen_mm: 6 }, { id: 'L2', von: 'S1:a15', nach: 'S1:e15', bogen_mm: 6 }]);
  assert.deepEqual(art(kollisionen(zwei, katalog)), []);
  const w2 = leitungswege(zwei, katalog).get('L2');
  assert.ok(w2.plan.length > 2 && w2.hoehe === 6, 'L2 läuft auf 6 mm um L1 herum');
  // nebeneinander in benachbarten Löchern, gleiche Länge: 2,54 mm Abstand > 1,24 mm, keine Meldung
  assert.deepEqual(art(kollisionen(aufbau([], [{ id: 'L1', von: 'S1:a10', nach: 'S1:a20' }, { id: 'L2', von: 'S1:b10', nach: 'S1:b20' }]), katalog)), []);
  // gemessener Außendurchmesser 3 mm: dieselben zwei Brücken berühren sich (1,5 + 1,5 > 2,54)
  const dickL = (id, v, n) => ({ id, von: v, nach: n, mechanik: { aussen_mm: gemessen(3) } });
  const k5 = kollisionen(aufbau([], [dickL('L1', 'S1:a10', 'S1:a20'), dickL('L2', 'S1:b10', 'S1:b20')]), katalog);
  assert.match(k5.kollisionen[0].grund, /Achsabstand 2,54 mm, nötig 3 mm/);
  // Brücke am Pin eines Teils (Verweis „D1.A“): der Verlauf am Teil ist nicht modelliert, keine Selbstkollision
  assert.deepEqual(art(kollisionen(aufbau([led('D1', 'c5', 'c6')], [{ id: 'L1', von: 'D1.A', nach: 'S1:j40' }]), katalog)).filter((s) => s.includes('|D1')), []);
  // Leitung zu einem Teil neben dem Träger: offen statt geraten
  const frei = { id: 'B1', typ: 'batterie-9v', modell: 'quelle', werte: {}, lage: { x: 0, z: 60 }, pins: { '+': null, '-': null } };
  assert.ok(kollisionen(aufbau([frei], [{ id: 'L1', von: 'B1.+', nach: 'S1:a1' }]), katalog).offen.some((o) => o.teil === 'L1'));
});

test('Vorschläge für Brücken: Umstecken im selben Streifen, gewählte Höhe freigeben, nichts versteckt, Eingabe unverändert', () => {
  // Ende neben dem LED-Kragen (b6): Umstecken in ein freies Loch desselben Streifens außerhalb des Kragens (a6 oder e6), Netz gleich
  const a = aufbau([led('D1', 'c5', 'c6')], [{ id: 'L1', von: 'S1:b6', nach: 'S1:b12' }]), roh = JSON.stringify(a);
  assert.deepEqual(art(kollisionen(a, katalog)), ['leitung:L1|D1']);
  const v = leitungenAufloesen(a, katalog);
  assert.equal(v.leitungen.length, 1); assert.equal(v.nachher, 0);
  const z = v.leitungen[0];
  assert.equal(z.von_alt, 'S1:b6'); assert.ok(['S1:a6', 'S1:d6', 'S1:e6'].includes(z.von_neu), z.von_neu); assert.match(z.grund, /selber Streifen, Netz bleibt/);
  const nach = anwenden(a, v);
  assert.equal(nach.leitungen[0].laenge_mm, z.laenge_mm_neu);
  assert.deepEqual(kollisionen(nach, katalog).kollisionen, []); assert.ok(netzeGleich(a, nach));
  assert.equal(JSON.stringify(a), roh, 'Eingabe bleibt unverändert');
  // die Kollision bleibt im Aufbau gemeldet, bis der Vorschlag übernommen ist
  assert.equal(kollisionen(a, katalog).kollisionen.length, 1);
  // gemessene Länge: Umstecken geht ebenso, solange die Länge für den neuen Weg reicht
  const m = aufbau([led('D1', 'c5', 'c6')], [{ id: 'L1', von: 'S1:b6', nach: 'S1:b12', mechanik: { laenge_mm: gemessen(40) } }]);
  const vm = leitungenAufloesen(m, katalog);
  assert.equal(vm.leitungen.length, 1); assert.ok(vm.leitungen[0].von_neu); assert.ok(netzeGleich(m, anwenden(m, vm)));
  // Streifen 6 sonst voll: Umstecken geht nicht. Der Grund nennt das Biegen der LED.
  const voll = ['a6', 'd6', 'e6'].map((l, i) => ({ id: `L${i + 2}`, von: `S1:${l}`, nach: `S1:${l[0]}1` }));
  const f = aufbau([led('D1', 'c5', 'c6')], [{ id: 'L1', von: 'S1:b6', nach: 'S1:b1' }, ...voll]);
  const vf = leitungenAufloesen(f, katalog, { leitungen: ['L1'] });
  const r = vf.rest.find((k) => k.a === 'L1' && k.b === 'D1');
  assert.ok(r, JSON.stringify(vf.rest)); assert.match(r.grund, /mit der Brücke allein nicht lösbar.*D1 kann ausweichen: Beine biegen/);
});

test('LED-Feld 9 V (Kopie im Temp-Ordner): Mechanik reproduzierbar, Biegen und Brücken lösen alles, Netze gleich', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ohm-mechanik-'));
  try {
    copyFileSync(join(wurzel, 'tests', 'beispiele', 'kollision', 'led-feld-9v.json'), join(tmp, 'aufbau.json'));
    const a = JSON.parse(readFileSync(join(tmp, 'aufbau.json'), 'utf8')), roh = JSON.stringify(a);
    const m1 = mechanikPruefen(a, katalog), m2 = mechanikPruefen(a, katalog);
    assert.equal(JSON.stringify(m1), JSON.stringify(m2), 'reproduzierbar');
    assert.equal(m1.leitungen.length, 38); assert.ok(m1.leitungen.every((l) => l.innen_mm >= 0 && l.status === 'offen'), 'kein Schlauch faltet sich; Mindestradius nicht belegt');
    // Ohne Belege am Träger ist kein Stecker „ok“: Kontaktbereich, Tiefe und Haltekraft sind offen
    assert.ok(m1.halt.length > 0 && m1.halt.every((h) => h.status === 'offen'));
    const k = kollisionen(a, katalog);
    // 18 Brücken stecken mit einem Ende neben einem LED-Kragen (Loch näher als Kragen + Schlauch): Dort kommt kein Draht hoch. Alle anderen Wege
    // weichen den Körpern aus (bis 16.12.2026 meldete der gerade Bügel 33 Stellen, auch Durchgänge, die ein echter Draht umgeht).
    assert.equal(k.kollisionen.filter((x) => x.art === 'leitung').length, 18); assert.equal(k.leitungen_geprueft, 38);
    assert.ok(k.kollisionen.filter((x) => x.art === 'leitung').every((x) => /^Steckbrücke L\d+: Ende „von“ steckt in [ef]\d+ unter dem Körper von D\d+/.test(x.grund)));
    assert.equal(JSON.stringify(a), roh);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});

const r2 = (x) => Math.round(x * 100) / 100;

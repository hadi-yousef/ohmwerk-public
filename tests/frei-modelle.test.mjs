// Teile neben dem Träger mit geprüftem 3D-Modell. Bis 16.12.2026 zeigte die Werkbank für HW-411, ZK-4KX, Relaismodul, NEMA 17,
// Einbau-Drucktaster, KCD11 und MX-Schalter nur Klötzchen an den Enden der Leitungen, und ohne Körpermaße prüfte die Kollision sie nicht.
// Geprüft: Daten in bauteile/modelle.json („frei“: Anker je Pin, gegen die .glb gemessen, wo die Assets liegen), Umriss und Anker in der Welt,
// Austrittsrichtung der Zuleitungen, Hülle und Kollision, freier Platz mit Anschlüssen zum Brett, Status im Inspektor. Probe-Aufbauten im Temp-Ordner.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freiFassungFuer, freiUmriss, freiAnkerLokal, freiAnkerWelt, freiRichtung, fassungFuer } from '../public/ohm/modellmass.js';
import { modellStatus } from '../public/ohm/modellstatus.js';
import { LEITUNGSFARBEN } from '../public/ohm/farben.js';
import { glbMasse } from '../werkzeuge/ohm/glb.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-frei-modelle-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const ASSETS = process.env.ENGINE_ASSETS_ORDNER || join(new URL('..', import.meta.url).pathname, 'assets');   // vor dem Umlenken auf den Temp-Ordner
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager'); process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json'); process.env.OHMWERK_BIBLIOTHEK = join(tmp, 'bibliothek');
const O = await import('../werkzeuge/ohmwerk.mjs');
const { kollisionen, freiMasse, freierPlatz } = await import('../werkzeuge/kollision.mjs');
const K = JSON.parse(readFileSync(new URL('../bauteile/katalog.json', import.meta.url), 'utf8'));
const M = JSON.parse(readFileSync(new URL('../bauteile/modelle.json', import.meta.url), 'utf8'));
const eintrag = (typ) => K.bauteile.find((b) => b.typ === typ);
const FREI = M.modelle.flatMap((m) => (m.fassungen ?? []).filter((f) => f.frei).map((f) => ({ m, f })));
const nah = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;

// Beleg: Katalogtypen vom 16.12.2026, bauteile/modelle.json mit Prüfungen gegen Fundstellen
// Seit auch das eigene Modell des Endschalters mit Rollenhebel (bauteile/modelle/, Maße nach Omron SS)
test('Daten: elf freie Typen mit Modell, je Pin ein Anker, Farben der Leitungstabelle, nur geprüfte Fassungen', () => {
  assert.deepEqual(FREI.map(({ f }) => f.frei.typ).sort(), ['abwaertswandler-hw411-lm2596', 'akku-18650', 'akku-lipo-603040', 'drucktaster-pbs110',
    'endschalter-rollenhebel', 'lademodul-tp4056-usbc', 'relaismodul-2k-srd05', 'schrittmotor-nema17-17he15-1504s', 'tastaturschalter-mx-blau', 'wandler-zk-4kx', 'wippschalter-kcd11']);
  for (const { m, f } of FREI) {
    const e = eintrag(f.frei.typ), id = `${m.id}/${f.id}`;
    assert.ok(e?.frei, `${id}: Katalogtyp steht neben dem Träger`);
    assert.equal(f.einbau, undefined, `${id}: kein Einbau im Raster`); assert.ok(f.passt_zu_typ == null, `${id}: kein Einbau-Typ`);
    assert.ok(m.status === 'geprüft' && f.pruefungen.length && f.pruefungen.every((p) => p.ok), `${id}: geprüft gegen eine Fundstelle`);
    assert.ok(m.passt_zu_typen.includes(f.frei.typ), `${id}: Typ in passt_zu_typen`);
    assert.deepEqual(Object.keys(f.frei.anker).sort(), e.pins.map((p) => p.name).sort(), `${id}: Anker je Pin`);
    assert.deepEqual(Object.keys(f.frei.anker_mm).sort(), e.pins.map((p) => p.name).sort(), `${id}: Ankerlage je Pin`);
    for (const pin of e.pins.map((p) => p.name)) assert.ok(LEITUNGSFARBEN[f.frei.farben[pin]], `${id}: Farbe für ${pin}`);
    assert.equal(f.frei.drehung_y_grad % 90, 0, `${id}: Drehung in 90°-Schritten`);
    assert.match(f.frei.quelle, /gemessen/, `${id}: Quelle der Anker`);
  }
  // Ohne Prüfung gegen eine Fundstelle kein Modell: R13-507 (rot16) und der 9-V-Clip bleiben beim bisherigen Körper
  assert.equal(freiFassungFuer(M, 'drucktaster-r13-507'), null); assert.equal(freiFassungFuer(M, 'batterie-9v'), null);
});

// Beleg: Knoten der .glb aus den Skripten der Modellsammlung (werkzeuge/ohm/glb.mjs misst sie ohne Laden der Geometrie)
test('Anker: Lage in modelle.json stimmt mit der .glb überein', (t) => {
  let n = 0;
  for (const { m, f } of FREI) {
    // eigene Modelle von Ohmwerk liegen im Git unter bauteile/modelle/, die übrigen in den Assets
    const p = m.wurzel === 'ohmwerk' ? join(new URL('..', import.meta.url).pathname, 'bauteile', 'modelle', f.glb) : join(ASSETS, f.glb); if (!existsSync(p)) continue;
    const g = glbMasse(p);
    for (const [pin, name] of Object.entries(f.frei.anker)) {
      const q = g.anker[name]; assert.ok(q, `${m.id}/${f.id}: Knoten ${name} fehlt in der .glb`);
      assert.ok(q.every((v, i) => nah(v, f.frei.anker_mm[pin][i], 0.011)), `${m.id}/${f.id} ${pin}: ${q} statt ${f.frei.anker_mm[pin]}`);
    }
    for (let i = 0; i < 3; i++) { assert.ok(nah(g.min[i], f.bbox_mm.min[i], 0.011) && nah(g.max[i], f.bbox_mm.max[i], 0.011), `${m.id}/${f.id}: Umriss`); }
    n++;
  }
  if (!n) t.diagnostic(`Assets nicht da (${ASSETS}): nur die Daten geprüft`);
});

// Beleg: Rechnung in public/ohm/modellmass.js (freiUmriss: Unterkante auf den Tisch, Mitte auf die Lage)
test('Umriss: Unterkante auf dem Tisch, Mitte auf der Lage, Maße wie die gemessene bbox', () => {
  for (const { m, f } of FREI) {
    const u = freiUmriss(f), bb = f.bbox_mm, id = `${m.id}/${f.id}`;
    assert.ok(nah(u.laenge, bb.max[0] - bb.min[0]) && nah(u.breite, bb.max[2] - bb.min[2]) && nah(u.hoehe, bb.max[1] - bb.min[1]), id);
    assert.ok(nah(bb.min[1] + u.versatz[1], 0), `${id}: Unterkante auf y = 0`);
    assert.ok(nah((bb.min[0] + bb.max[0]) / 2 + u.versatz[0], 0) && nah((bb.min[2] + bb.max[2]) / 2 + u.versatz[2], 0), `${id}: Mitte auf der Lage`);
    for (const q of Object.values(freiAnkerLokal(f))) assert.ok(Math.abs(q[0]) <= u.laenge / 2 + 1e-6 && Math.abs(q[2]) <= u.breite / 2 + 1e-6 && q[1] >= -1e-6 && q[1] <= u.hoehe + 1e-6, `${id}: Anker im Umriss`);
  }
});

// Beleg: Drehung wie three.js rotation.y (x' = x·cos + z·sin, z' = −x·sin + z·cos), Anker IN+ des HW-411 bei (−19,1 | 1,6 | −7,6) mm in der .glb
test('Anker in der Welt: Lage verschiebt und dreht, Adern am Stecker liegen nebeneinander', () => {
  const f = freiFassungFuer(M, 'abwaertswandler-hw411-lm2596').fassung, a = freiAnkerWelt(f, { x: 10, y: 0, z: -5, drehung: 90 });
  // lokal (−19,1 | 1,63 | −7,6): x = 10 + (−19,1·0 + −7,6·1) = 2,4; z = −5 − (−19,1·1) + (−7,6·0) = 14,1
  assert.ok(nah(a['IN+'].x, 2.4, 1e-9) && nah(a['IN+'].z, 14.1, 1e-9) && nah(a['IN+'].y, 1.63, 1e-9), JSON.stringify(a['IN+']));
  const n = freiFassungFuer(M, 'schrittmotor-nema17-17he15-1504s').fassung, s = freiAnkerWelt(n, { x: 0, z: 0, drehung: 0 });
  // Reihe A+, B+, A−, B− im Abstand 2 mm (Zeichenhilfe): A+ und B− liegen 3 · 2 = 6 mm auseinander, alle auf derselben Höhe am Stecker
  assert.ok(nah(s['B-'].x - s['A+'].x, 6, 1e-9) && nah(s['B+'].x - s['A+'].x, 2, 1e-9) && nah(s['A-'].z, s['A+'].z, 1e-9));
});

// Beleg: Foto eines Exemplars „2-Kanal-Relaismodul, Gesamtansicht“ (nicht veröffentlicht, Katalog, quellen): von vorn links nach rechts K2 (NO, COM, NC), dann K1; gewinkelte Stifte
test('Austritt: Klemmen vorn hinaus, gewinkelte Stifte zur Seite, Brücke nach oben, sonst die nächste Seite des Umrisses', () => {
  const r = freiFassungFuer(M, 'relaismodul-2k-srd05').fassung, A = freiAnkerLokal(r);
  for (const k of ['K1', 'K2']) for (const p of ['NO', 'COM', 'NC']) assert.equal(freiRichtung(r, `${k}-${p}`).art, 'x-');
  for (const p of ['GND', 'IN1', 'IN2', 'VCC']) assert.equal(freiRichtung(r, p).art, 'x+');
  assert.equal(freiRichtung(r, 'JD-VCC').art, 'oben'); assert.equal(freiRichtung(r, 'JD-VCC').laenge, 6);
  // Blick von −x auf die Öffnungen: links ist −z. Reihenfolge K2-NO, K2-COM, K2-NC, K1-NO, K1-COM, K1-NC mit steigendem z
  const z = ['K2-NO', 'K2-COM', 'K2-NC', 'K1-NO', 'K1-COM', 'K1-NC'].map((p) => A[p][2]);
  assert.deepEqual(z, [...z].sort((a, b) => a - b)); assert.ok(z[0] < 0 && z[5] > 0);
  // Ohne Angabe die nächste Seite: Lötaugen IN des HW-411 nach −x, OUT nach +x, Länge bis 2 mm vor den Umriss
  const h = freiFassungFuer(M, 'abwaertswandler-hw411-lm2596').fassung, u = freiUmriss(h), q = freiAnkerLokal(h)['IN+'], w = freiRichtung(h, 'IN+');
  assert.equal(w.art, 'x-'); assert.equal(freiRichtung(h, 'OUT-').art, 'x+'); assert.ok(nah(q[0] - w.laenge, -u.laenge / 2 - 2, 1e-9));
});

// Beleg: werkzeuge/kollision.mjs freiMasse (Katalog „koerper“ zuerst, sonst Umriss des geprüften Modells)
test('Hülle: Umriss des Modells, im Brett eine Kollision, daneben keine; ohne Modelldaten bleibt der Körper offen', () => {
  const kat = { ...K, modelle: M }, e = eintrag('wandler-zk-4kx');
  const m = freiMasse(e, M); assert.ok(m && nah(m.laenge, 79, 0.001) && nah(m.breite, 44.3, 0.001) && nah(m.hoehe, 34.84, 0.001), JSON.stringify(m));
  assert.match(m.fundstelle, /Umriss des geprüften 3D-Modells/); assert.equal(freiMasse(e), null, 'ohne Modelldaten wie bisher');
  assert.equal(freiMasse(eintrag('batterie-9v'), M).fundstelle, eintrag('batterie-9v').koerper.fundstelle, 'Katalog geht vor');
  const S = { id: 'S1', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } }, U = (lage) => ({ id: 'U1', typ: 'wandler-zk-4kx', modell: 'verbinder', werte: {}, pins: { 'IN+': 'S1:a3', 'IN-': 'S1:a5' }, lage });
  const im = kollisionen({ traeger: [S], bauteile: [U({ x: 0, y: 0, z: 0, drehung: 0 })], leitungen: [] }, kat);
  assert.ok(im.kollisionen.some((k) => k.art === 'koerper' && [k.a, k.b].includes('U1') && [k.a, k.b].includes('S1')), 'im Brett');
  const daneben = kollisionen({ traeger: [S], bauteile: [U({ x: -150, y: 0, z: 0, drehung: 0 })], leitungen: [] }, kat);
  assert.deepEqual(daneben.kollisionen.filter((k) => k.art === 'koerper'), []); assert.ok(!daneben.offen.some((o) => o.teil === 'U1'));
  assert.ok(kollisionen({ traeger: [S], bauteile: [U({ x: -150, y: 0, z: 0 })], leitungen: [] }, K).offen.some((o) => o.teil === 'U1'), 'ohne Modelldaten offen');
});

// Beleg: werkzeuge/kollision.mjs freierPlatz (mit Ankern: kürzeste Summe Anker → Loch über alle Seiten und Drehungen)
test('Freier Platz: Die Anschlüsse zeigen zu ihren Löchern', () => {
  const kat = { ...K, modelle: M }, S = { id: 'S1', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } };
  for (const typ of ['wandler-zk-4kx', 'schrittmotor-nema17-17he15-1504s', 'abwaertswandler-hw411-lm2596']) {
    const pins = Object.fromEntries(eintrag(typ).pins.map((p, i) => [p.name, `S1:a${3 + 2 * i}`]));
    const teil = { id: 'U1', typ, pins }, a = { traeger: [S], bauteile: [], leitungen: [] };
    const lage = freierPlatz(a, kat, teil); assert.ok(lage, typ);
    const f = freiFassungFuer(M, typ).fassung, loch = (p) => { const o = O.punktWelt({ traeger: [S] }, pins[p]); return o; };
    const summe = (l) => { const A = freiAnkerWelt(f, l); return Object.keys(pins).reduce((s, p) => s + Math.hypot(A[p].x - loch(p).x, A[p].z - loch(p).z), 0); };
    // Gleicher Grundriss an derselben Stelle: die Gegen-Drehung (± 180°) ist nie kürzer. Ohne Löcher gilt die erste freie Lage wie bisher; sie ist nie kürzer.
    const gegen = { ...lage, drehung: (lage.drehung + 180) % 360 }, alt = freierPlatz(a, kat, { id: 'U1', typ });
    assert.ok(summe(lage) <= summe(gegen) + 1e-9, `${typ}: ${lage.drehung}° gegen ${gegen.drehung}°`);
    assert.ok(alt && summe(lage) <= summe(alt) + 1e-9, `${typ}: ${summe(lage)} mm gegen ${summe(alt)} mm ohne Löcher`);
    const k = kollisionen({ ...a, bauteile: [{ ...teil, modell: 'verbinder', werte: {}, lage }] }, kat);
    assert.deepEqual(k.kollisionen.filter((x) => x.art === 'koerper'), [], `${typ}: frei bei ${JSON.stringify(lage)}`);
  }
});

// Beleg: Inspektor der Werkbank (public/bereiche/werkbank.js zeigt masse_text); kollision.mjs nimmt für Modelle ohne Katalogmaße den Umriss
test('Status: Modell neben dem Träger, Körpermaße aus dem Umriss; ohne Modell offen', () => {
  const s = modellStatus({ typ: 'relaismodul-2k-srd05', eintrag: eintrag('relaismodul-2k-srd05'), modelle: M });
  assert.equal(s.art, 'modell'); assert.match(s.text, /neben dem Träger/); assert.equal(s.masse, 'modell'); assert.match(s.masse_text, /gemessenen Umriss/);
  const r = modellStatus({ typ: 'drucktaster-r13-507', eintrag: eintrag('drucktaster-r13-507'), modelle: M });
  assert.equal(r.art, 'ersatz'); assert.equal(r.masse, 'katalog');
  // Eingebautes Modell ohne Katalogmaße: dieselbe Quelle wie die Hülle in kollision.mjs (modellMasse), nicht mehr „offen“
  const esp = modellStatus({ typ: 'esp32-s3-devkitc-1', eintrag: eintrag('esp32-s3-devkitc-1'), modelle: M });
  assert.ok(fassungFuer(M, 'esp32-s3-devkitc-1')); assert.equal(esp.masse, eintrag('esp32-s3-devkitc-1').koerper?.fundstelle ? 'katalog' : 'modell');
});

// Beleg: werkzeuge/ohmwerk.mjs bauteilEinsetzen (Lage neben dem Träger über freierPlatz, mit den Pins)
test('Einsetzen: Relaismodul mit elf Leitungen steht frei neben dem Brett, Körper geprüft', () => {
  const { id } = O.aufbauNeu({ titel: 'Relais daneben' });
  const pins = Object.fromEntries(eintrag('relaismodul-2k-srd05').pins.map((p, i) => [p.name, `S1:${i % 2 ? 'j' : 'a'}${3 + 2 * Math.floor(i / 2)}`]));
  const r = O.bauteilEinsetzen(id, { typ: 'relaismodul-2k-srd05', pins }), b = r.bauteil;
  assert.ok(b.lage && [0, 90, 180, 270].includes(b.lage.drehung), JSON.stringify(b.lage));
  const k = kollisionen(r.aufbau, { ...O.katalogLesen(), modelle: O.modelleLesen() });
  assert.ok(!k.offen.some((o) => o.teil === b.id), JSON.stringify(k.offen)); assert.deepEqual(k.kollisionen.filter((x) => x.art === 'koerper'), []);
});

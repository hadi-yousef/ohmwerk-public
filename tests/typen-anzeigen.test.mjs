// Gruppe „Anzeigen und Mikrocontroller“: Teile aus dem Inventar, die noch keinen Typ hatten, mit belegter Pinbelegung.
// Geprüft: Pinfolge laut Fundstelle (Foto, Datenblatt), jeder Typ mit Quelle, Modell sitzt mit allen Anker-Pins auf dem Fußabdruck (0,01 mm),
// Stifte stehen nach dem Einbau unter der Trägeroberfläche (im Loch), Körper für Kollisionen und Wegsuche, Einsetzen auf dem 830er Steckbrett.
// Liegen die .glb in den Assets (ENGINE_ASSETS_ORDNER oder Ordner der Engine), werden die Anker dort nachgemessen, sonst übersprungen.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RASTER, fassungFuer, inRahmen } from '../public/ohm/modellmass.js';
import { glbMasse } from '../werkzeuge/ohm/glb.mjs';
import { koerperMasse, modellMasse, kollisionen } from '../werkzeuge/kollision.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const K = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const D = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'));
const kat = new Map(K.bauteile.map((e) => [e.typ, e]));
const TYPEN = ['esp32-c3-supermini', 'oled-096-i2c', 'fnd367', 'led-5mm-rgb-kathode', 'led-5mm-rgb-anode', 'led-0402-vorverdrahtet', 'joystick-hw504'];
const MIT_MODELL = { 'esp32-c3-supermini': ['esp32-c3-supermini', 'blau'], 'oled-096-i2c': ['oled-096', 'gnd'], fnd367: ['siebensegment', 'fnd367'],
  'led-5mm-rgb-kathode': ['led-5mm-rgb', 'kathode'], 'led-5mm-rgb-anode': ['led-5mm-rgb', 'anode'] };
const reihe = (typ) => kat.get(typ).pins.map((p) => p.name).join(' ');

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-anzeigen-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
process.env.OHMWERK_BIBLIOTHEK = join(tmp, 'bibliothek');

test('Alle Typen der Gruppe sind da, Pins im Raster und eindeutig, jede Quelle mit Fundstelle, Hinweis zum Steckbrett', () => {
  for (const typ of TYPEN) {
    const e = kat.get(typ); assert.ok(e, `${typ} fehlt`);
    const namen = e.pins.map((p) => p.name); assert.equal(new Set(namen).size, namen.length, `${typ}: Pin doppelt`);
    assert.ok(e.pins.every((p) => Number.isInteger(p.dx) && Number.isInteger(p.dz)), `${typ}: Pins außerhalb des Rasters`);
    assert.deepEqual([e.pins[0].dx, e.pins[0].dz], [0, 0], `${typ}: Pin 1 im Ursprung`);
    const orte = e.pins.map((p) => `${p.dx},${p.dz}`); assert.equal(new Set(orte).size, orte.length, `${typ}: zwei Pins im selben Loch`);
    assert.ok(e.quellen?.length && e.quellen.every((q) => q.was && q.fundstelle), `${typ}: Quellen`);
    for (const [n, w] of Object.entries(e.werte ?? {})) assert.ok(w.quelle === 'offen' ? w.wert === null : w.quelle === 'einstellung' ? w.hinweis : w.fundstelle, `${typ}: Wert ${n} ohne Fundstelle`);
    assert.match(e.hinweis, /Steckbrett/, `${typ}: Hinweis zum Steckbrett`);
  }
});

test('Pinfolgen wie in den Fundstellen', () => {
  // Foto der Rückseite (USB-C oben): links 5V G 3.3 4 3 2 1 0, rechts 5 6 7 8 9 10 20 21; Reihen 15,24 mm = 6 Raster
  assert.equal(reihe('esp32-c3-supermini'), '5V GND 3V3 GPIO4 GPIO3 GPIO2 GPIO1 GPIO0 GPIO5 GPIO6 GPIO7 GPIO8 GPIO9 GPIO10 GPIO20 GPIO21');
  const c3 = kat.get('esp32-c3-supermini').pins; assert.ok(c3.slice(8).every((p, i) => p.dz === 6 && p.dx === i));
  assert.equal(reihe('oled-096-i2c'), 'GND VCC SCL SDA');   // Aufdruck auf der Vorderseite des Moduls im Inventar
  // Fairchild FND350/357/360/367 S. 3-6: 1 und 6 gemeinsame Kathode, DIP mit 7,62 mm Reihenabstand
  const f = kat.get('fnd367'); assert.deepEqual(f.pins.map((p) => p.titel.replace(/^Segment /, '')), ['gemeinsame Kathode', 'F', 'G', 'E', 'D', 'gemeinsame Kathode', 'Dezimalpunkt', 'C', 'B', 'A']);
  assert.deepEqual(f.intern, [['1', '6']]); assert.ok(f.pins.slice(5).every((p) => p.dz === -3));
  assert.equal(reihe('led-5mm-rgb-kathode'), 'R K B G');   // Kingbright WP154A4SUREQBFZGC S. 1: 1 Rot, 2 gemeinsam, 3 Blau, 4 Grün
  assert.equal(reihe('led-5mm-rgb-anode'), 'R A B G');     // Kingbright WP154A4SEJ3VBDZGC/CA S. 1
  assert.equal(reihe('joystick-hw504'), 'GND +5V VRx VRy SW');   // Aufdruck auf dem HW-504 im Inventar, Datenblatt TA0051 Table 1
  assert.equal(reihe('led-0402-vorverdrahtet'), 'A K');
  assert.equal(kat.get('led-0402-vorverdrahtet').werte.U_F.wert, null, 'U_F ohne Datenblatt offen');
});

test('Modell: passende Fassung, alle Pins auf dem Fußabdruck (0,01 mm), Typen ohne Modell bleiben ohne', () => {
  for (const [typ, [mid, fid]] of Object.entries(MIT_MODELL)) {
    const t = fassungFuer(D, typ); assert.ok(t, `${typ}: kein Modell`);
    assert.equal(t.modell.id, mid); assert.equal(t.fassung.id, fid); assert.equal(t.modell.status, 'geprüft');
    for (const kp of kat.get(typ).pins) {
      const p = t.fassung.pins.find((x) => x.name === kp.name), q = inRahmen([p.x_mm, 0, p.z_mm], t.fassung.einbau);
      assert.ok(Math.hypot(q[0] - kp.dx * RASTER, q[2] - kp.dz * RASTER) <= 0.01, `${typ}: Pin ${kp.name} bei ${q[0]}, ${q[2]}`);
    }
  }
  for (const typ of ['led-0402-vorverdrahtet', 'joystick-hw504']) assert.equal(fassungFuer(D, typ), null, typ);
  for (const id of ['smd-led', 'daumenjoystick']) assert.ok(D.modelle.find((m) => m.id === id).fassungen.every((f) => !f.passt_zu_typ), id);
});

test('Körper für Kollisionen und Wegsuche: Hülle aus dem Modell, Zylinder aus dem Datenblatt, sonst offen', () => {
  const M = { modelle: D.modelle };
  for (const typ of ['esp32-c3-supermini', 'oled-096-i2c', 'fnd367']) {
    const e = kat.get(typ); assert.ok(koerperMasse({ typ }, e).offen, `${typ}: Hülle soll aus dem Modell kommen`);
    const h = modellMasse({ typ }, e, M); assert.equal(h?.form, 'modell', typ);
    assert.ok(h.rahmen.y1 > 0, `${typ}: Oberkante über dem Träger`);
  }
  // ESP32-C3: Platine 18 × 22,5 plus USB-C (Maßbild, Modell), über der Stiftleiste 2,5 mm
  const c3 = modellMasse({ typ: 'esp32-c3-supermini' }, kat.get('esp32-c3-supermini'), M);
  assert.ok(Math.abs(c3.breite - 18) < 0.01 && Math.abs(c3.laenge - 24.2) < 0.01, `ESP32-C3 ${c3.laenge} × ${c3.breite}`);
  for (const typ of ['led-5mm-rgb-kathode', 'led-5mm-rgb-anode']) assert.deepEqual([koerperMasse({ typ }, kat.get(typ)).durchmesser, koerperMasse({ typ }, kat.get(typ)).hoehe], [5.9, 8.6]);
  for (const typ of ['led-0402-vorverdrahtet', 'joystick-hw504']) assert.ok(koerperMasse({ typ }, kat.get(typ)).offen && !modellMasse({ typ }, kat.get(typ), M), typ);
});

test('Nachmessen in den Assets: Anker wie in modelle.json, Stifte nach dem Einbau im Loch, Unterkante der Körper auf dem Träger', (t) => {
  const assets = process.env.ENGINE_ASSETS_ORDNER || join(wurzel, 'assets');
  const da = Object.values(MIT_MODELL).map(([mid, fid]) => { const m = D.modelle.find((x) => x.id === mid); return [m, m.fassungen.find((f) => f.id === fid)]; })
    .filter(([, f]) => existsSync(join(assets, f.glb)));
  if (!da.length) { t.skip('keine Modelle in den Assets (ENGINE_ASSETS_ORDNER setzen oder werkzeuge/modelle.mjs uebernehmen)'); return; }
  for (const [m, f] of da) {
    const g = glbMasse(join(assets, f.glb));
    for (const p of f.pins) {
      const a = g.anker[p.knoten]; assert.ok(a, `${m.id}/${f.id}: Anker ${p.knoten}`);
      assert.ok(Math.abs(a[0] - p.x_mm) <= 0.002 && Math.abs(a[2] - p.z_mm) <= 0.002, `${m.id}/${f.id}: ${p.name}`);
      assert.ok(inRahmen(a, f.einbau)[1] < 0, `${m.id}/${f.id}: ${p.name} endet über dem Träger`);
    }
    // Was auf dem Träger steht, darf nicht in ihn hineinragen: Stiftleisten-Kunststoff (C3, OLED), Gehäuse (FND367), Flansch (RGB)
    const steht = { 'esp32-c3-supermini': 'Leiterplatte', 'oled-096': 'Leiterplatte', siebensegment: 'Gehaeuse', 'led-5mm-rgb': 'Gehaeuse' }[m.id];
    const unten = inRahmen([0, g.teile[steht].min[1], 0], f.einbau)[1];
    const soll = { 'esp32-c3-supermini': 2.5, 'oled-096': 2.5, siebensegment: 0, 'led-5mm-rgb': 1.6 - 0.3 }[m.id];   // RGB: Gehäuse beginnt 0,3 unter dem Flansch (Sockel)
    assert.ok(Math.abs(unten - soll) <= 0.01, `${m.id}/${f.id}: ${steht} beginnt bei ${unten} statt ${soll}`);
  }
});

test('Einsetzen auf dem 830er Steckbrett wie im Hinweis, Kollisionsprüfung kennt die Körper', async () => {
  const O = await import('../werkzeuge/ohmwerk.mjs');
  const { id } = O.aufbauNeu({ titel: 'Anzeigen' });
  const setz = (typ, anker) => O.bauteilEinsetzen(id, { typ, anker }).bauteil;
  const c3 = setz('esp32-c3-supermini', 'S1:c5');
  assert.equal(c3.pins['5V'], 'S1:c5'); assert.equal(c3.pins.GPIO5, 'S1:g5', 'Reihen 6 Raster auseinander über der Rinne'); assert.equal(c3.pins.GPIO21, 'S1:g12');
  const fnd = setz('fnd367', 'S1:f20'); assert.equal(fnd.pins['10'], 'S1:e20'); assert.equal(fnd.pins['6'], 'S1:e24');
  const oled = setz('oled-096-i2c', 'S1:a30'); assert.equal(oled.pins.SDA, 'S1:a33');
  const rgb = setz('led-5mm-rgb-kathode', 'S1:i40'); assert.equal(rgb.pins.G, 'S1:i43');
  setz('joystick-hw504', 'S1:j50'); setz('led-0402-vorverdrahtet', 'S1:j58');
  const a = O.aufbauLesen(id), r = kollisionen(a, { ...K, modelle: D });
  const offen = new Set(r.offen.map((o) => o.teil));
  for (const b of [c3, fnd, oled, rgb]) assert.ok(!offen.has(b.id), `${b.id} (${b.typ}) ohne Körper`);
  assert.equal(r.offen.length, 2, 'Joystick und vorverdrahtete LED ohne Körper');
});

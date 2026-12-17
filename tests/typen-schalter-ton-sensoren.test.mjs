// Neue Katalogtypen der Gruppe „Taster, Schalter, Ton, Sensoren“: Teile aus dem Inventar mit belegter Pinbelegung.
// Geprüft: Pflichtfelder und Belege, Pinfolge wie im Beleg, Modelle nur dort eingebaut, wo die Anker auf 0,01 mm zum Fußabdruck passen,
// Körper für die Kollisionsprüfung, Rechnung im Kern (Taster gedrückt und los, Schalter an und aus). Ohne Server, Daten in einem Temp-Ordner.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RASTER, fassungFuer, inRahmen } from '../public/ohm/modellmass.js';
import { glbMasse } from '../werkzeuge/ohm/glb.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-typen-sts-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
Object.assign(process.env, { ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'beispiele'), OHMWERK_EINSTELLUNGEN: join(tmp, 'aus.json'), OHMWERK_BIBLIOTHEK: join(tmp, 'bibliothek') });
const O = await import('../werkzeuge/ohmwerk.mjs');
const { kernProgramm, kernRechnen } = await import('../werkzeuge/kern.mjs');
const { koerperMasse, kollisionen } = await import('../werkzeuge/kollision.mjs');

const K = O.katalogLesen(), D = O.modelleLesen(), E = (typ) => K.bauteile.find((e) => e.typ === typ);
const NEU = ['taster-12x12', 'drucktaster-pbs110', 'drucktaster-r13-507', 'wippschalter-kcd11', 'tastaturschalter-mx-blau', 'summer-tmb12a05', 'dht11', 'ir-hindernis-mh-b'];
const FREI = ['drucktaster-pbs110', 'drucktaster-r13-507', 'wippschalter-kcd11', 'tastaturschalter-mx-blau'];
const ohneKern = !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';
const nah = (a, b, tol) => Math.abs(a - b) <= tol + 1e-9;

test('Jeder neue Typ: Pflichtfelder, Werte mit Quelle, Belege mit Fundstelle, Hinweis zum Steckbrett', () => {
  for (const typ of NEU) {
    const e = E(typ); assert.ok(e, `${typ} fehlt im Katalog`);
    for (const k of ['name', 'kategorie', 'modell', 'pins', 'werte', 'quellen', 'hinweis', 'suchworte', 'teilenummern']) assert.ok(e[k] !== undefined, `${typ}: ${k} fehlt`);
    assert.ok(e.quellen.length && e.quellen.every((q) => q.was && q.fundstelle), `${typ}: Quellen`);
    for (const [n, w] of Object.entries(e.werte)) {
      assert.ok(['datenblatt', 'aufdruck', 'katalog', 'einstellung', 'offen'].includes(w.quelle), `${typ}.${n}: Quelle ${w.quelle}`);
      if (w.quelle === 'datenblatt') assert.ok(w.fundstelle, `${typ}.${n}: Datenblatt ohne Fundstelle`);
      if (w.quelle === 'offen') assert.equal(w.wert, null, `${typ}.${n}: offen heißt ohne Zahl`);
    }
    if (e.koerper) assert.ok(e.koerper.fundstelle, `${typ}: Körper ohne Fundstelle`);
    const namen = e.pins.map((p) => p.name); assert.equal(new Set(namen).size, namen.length, `${typ}: Pin doppelt`);
    if (FREI.includes(typ)) { assert.equal(e.frei, true, `${typ}: steht neben dem Träger`); assert.ok(e.pins.every((p) => p.dx === undefined && p.dz === undefined), `${typ}: frei ohne Fußabdruck`); continue; }
    assert.ok(!e.frei, typ);
    assert.ok(e.pins.every((p) => Number.isInteger(p.dx) && Number.isInteger(p.dz)), `${typ}: Pins in ganzen Rasterschritten`);
    assert.deepEqual([e.pins[0].dx, e.pins[0].dz], [0, 0], `${typ}: Pin 1 bei dx 0, dz 0`);
    assert.match(e.hinweis, /830er Steckbrett/, `${typ}: Hinweis zum Sitz auf dem Steckbrett`);
  }
});

// Beleg: Aosong DHT11 S. 6 (Abschnitt 9, Zeichnung „正面“), Fotos IMG_4349/4350 des MH-B, Omron B3F S. 6, Datenblätter der Schalter
test('Pinfolge wie im Beleg', () => {
  assert.deepEqual(E('dht11').pins.map((p) => `${p.name}@${p.dx}:${p.titel.split(':')[0]}`), ['1@0:VDD', '2@1:DATA', '3@2:NC', '4@3:GND']);
  assert.deepEqual(E('ir-hindernis-mh-b').pins.map((p) => `${p.name}@${p.dx}`), ['OUT@0', 'GND@1', 'VCC@2']);
  assert.deepEqual(E('summer-tmb12a05').pins.map((p) => `${p.name}@${p.dx}`), ['+@0', '-@3'], 'Raster 7,6 mm ≈ 3 × 2,54');
  // Omron: 1–2 und 3–4 sind innen fest verbunden und liegen 12,5 mm auseinander (über den Graben, 5 Raster); geschaltet wird quer dazu (5 mm, 2 Raster)
  const t = Object.fromEntries(E('taster-12x12').pins.map((p) => [p.name, [p.dx, p.dz]]));
  assert.deepEqual(t, { 1: [0, 0], 2: [0, -5], 3: [2, 0], 4: [2, -5] });
  assert.equal(E('taster-12x12').modell, 'taster', 'Kern: 1–2 und 3–4 immer verbunden, gedrückt alle');
  for (const typ of FREI) { assert.equal(E(typ).modell, 'schalter'); assert.deepEqual(E(typ).pins.map((p) => p.name), ['1', '2']); assert.equal(E(typ).zustand, 'aus'); }
});

test('Modelle: eingebaut nur DHT11 und aktiver Summer, Anker auf 0,01 mm am Fußabdruck', () => {
  const pruefe = (typ, modell, fassung) => {
    const t = fassungFuer(D, typ); assert.equal(`${t?.modell.id}/${t?.fassung.id}`, `${modell}/${fassung}`, typ);
    assert.equal(t.modell.status, 'geprüft'); assert.ok(t.fassung.pruefungen.length && t.fassung.pruefungen.every((p) => p.ok), `${typ}: Prüfungen gegen Fundstellen`);
    for (const kp of E(typ).pins) {
      const p = t.fassung.pins.find((x) => x.name === kp.name), q = inRahmen([p.x_mm, 0, p.z_mm], t.fassung.einbau);
      assert.ok(nah(q[0], kp.dx * RASTER, 0.01) && nah(q[2], kp.dz * RASTER, 0.01), `${typ}: Pin ${kp.name} bei ${q[0]}, ${q[2]}`);
    }
  };
  pruefe('dht11', 'dht11', 'dht11'); pruefe('summer-tmb12a05', 'summer', 'aktiv');
  for (const typ of ['taster-12x12', 'ir-hindernis-mh-b', ...FREI]) assert.equal(fassungFuer(D, typ), null, `${typ}: kein Modell eingebaut`);
});

// Warum der Taster kein Modell hat: Die Anker der .glb (12,5 × 5,0 mm laut Omron) passen auf den Fußabdruck 12,70 × 5,08 mm nur bis 0,1 mm genau
test('Taster 12 × 12: bester Sitz der Modell-Anker liegt 0,1 mm neben den Löchern, mehr als die Grenze 0,01 mm', () => {
  const f = D.modelle.find((m) => m.id === 'taster').fassungen[0], k = E('taster-12x12');
  // Drehung so, dass B1–B3 (5 mm, Blender x) entlang dx liegt und B1–B2 (12,5 mm) entlang dz: x' = −z, z' = x (rotation.y = −90°)
  const lok = Object.fromEntries(f.pins.map((p) => [p.name, inRahmen([p.x_mm, 0, p.z_mm], { drehung_y_grad: -90 })]));
  const sx = k.pins.reduce((s, p) => s + p.dx * RASTER - lok[p.name][0], 0) / 4, sz = k.pins.reduce((s, p) => s + p.dz * RASTER - lok[p.name][2], 0) / 4;
  const ab = k.pins.map((p) => Math.max(Math.abs(lok[p.name][0] + sx - p.dx * RASTER), Math.abs(lok[p.name][2] + sz - p.dz * RASTER)));
  assert.ok(nah(Math.max(...ab), 0.1, 0.001), `größte Abweichung ${Math.max(...ab)} mm`);
  assert.match(k.hinweis, /nicht eingebaut/);
});

test('Körper für die Kollisionsprüfung aus dem Katalog, Körper aus Summer und DHT11 überlappen nebeneinander', () => {
  assert.deepEqual(koerperMasse({ typ: 'taster-12x12' }, E('taster-12x12')).hoehe, 7.3);
  assert.equal(koerperMasse({ typ: 'summer-tmb12a05' }, E('summer-tmb12a05')).form, 'zylinder');
  assert.equal(koerperMasse({ typ: 'dht11' }, E('dht11')).form, 'quader');
  const a = { ohmwerk: 1, traeger: [{ id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830' }], leitungen: [], bauteile: [
    { id: 'J1', typ: 'summer-tmb12a05', modell: 'verbinder', pins: { '+': 'S1:e10', '-': 'S1:e13' } },
    { id: 'U1', typ: 'dht11', modell: 'verbinder', pins: { 1: 'S1:e14', 2: 'S1:e15', 3: 'S1:e16', 4: 'S1:e17' } }] };
  // Mitten bei Spalte 11,5 (Summer, Radius 6 mm) und 15,5 (DHT11, halbe Länge 6 mm): 4 × 2,54 = 10,16 mm < 6 + 6 mm → Überlappung 1,84 mm.
  // Nebeneinander in e14 bis e17 ist das echte Teil nicht steckbar: beide Gehäuse brauchen mehr Platz, als zwischen den Löchern ist.
  const k = kollisionen(a, K, null, { leitungen: false });
  assert.ok(k.kollisionen.some((x) => x.art === 'koerper' && [x.a, x.b].sort().join() === 'J1,U1'), JSON.stringify(k.kollisionen));
  a.bauteile[1].pins = { 1: 'S1:e25', 2: 'S1:e26', 3: 'S1:e27', 4: 'S1:e28' };
  assert.equal(kollisionen(a, K, null, { leitungen: false }).kollisionen.filter((x) => x.art === 'koerper').length, 0, 'weit genug auseinander');
});

const strom = (e, id) => e.bauteile.find((b) => b.id === id)?.groessen?.find((g) => g.name === 'I')?.wert ?? 0;
test('Kern: Taster 12 × 12 über dem Graben leitet nur gedrückt', { skip: ohneKern }, async () => {
  const aufbau = (zustand) => O.aufbauVollstaendig({ ohmwerk: 1, traeger: [{ id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830' }], leitungen: [], bauteile: [
    { id: 'B1', typ: 'batterie-9v', lage: { x: -120, z: 0, drehung: 90 }, pins: { '+': 'S1:a10', '-': 'S1:a20' } },
    { id: 'T1', typ: 'taster-12x12', zustand, pins: { 1: 'S1:d10', 3: 'S1:d12', 4: 'S1:g12', 2: 'S1:g10' } },
    { id: 'R1', typ: 'widerstand-0207', pins: { 1: 'S1:b12', 2: 'S1:b20' } }] }, K);
  const g = await kernRechnen(aufbau('gedrueckt')); assert.ok(nah(strom(g, 'R1'), 9 / 1000, 1e-6), `gedrückt: ${strom(g, 'R1')} A`);
  const l = await kernRechnen(aufbau('los')); assert.ok(nah(strom(l, 'R1'), 0, 1e-9), `los: ${strom(l, 'R1')} A`);
});

test('Kern: Teile für die Frontplatte rechnen als Schalter neben dem Träger', { skip: ohneKern }, async () => {
  for (const typ of FREI) {
    const aufbau = (zustand) => O.aufbauVollstaendig({ ohmwerk: 1, traeger: [{ id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830' }], leitungen: [], bauteile: [
      { id: 'B1', typ: 'batterie-9v', lage: { x: -120, z: 0, drehung: 90 }, pins: { '+': 'S1:a30', '-': 'S1:a40' } },
      { id: 'T1', typ, zustand, lage: { x: -120, z: 40, drehung: 0 }, pins: { 1: 'S1:b30', 2: 'S1:b35' } },
      { id: 'R1', typ: 'widerstand-0207', pins: { 1: 'S1:c35', 2: 'S1:c40' } }] }, K);
    const an = await kernRechnen(aufbau('an')); assert.ok(nah(strom(an, 'R1'), 9 / 1000, 1e-6), `${typ} an: ${strom(an, 'R1')} A`);
    const aus = await kernRechnen(aufbau('aus')); assert.ok(nah(strom(aus, 'R1'), 0, 1e-9), `${typ} aus: ${strom(aus, 'R1')} A`);
  }
});

test('Nachmessen der eingebauten Modelle in den Assets (nur wenn sie dort liegen)', async (t) => {
  const { assetWurzel } = await import('../werkzeuge/bestand.mjs');
  const w = assetWurzel('e')?.pfad, da = ['dht11', 'summer-tmb12a05'].map((typ) => fassungFuer(D, typ)).filter((x) => w && existsSync(join(w, x.fassung.glb)));
  if (!da.length) { t.skip('Modelle nicht in den Assets (werkzeuge/modelle.mjs uebernehmen holt sie)'); return; }
  for (const { fassung: f } of da) {
    const g = glbMasse(join(w, f.glb));
    for (const p of f.pins) { const a = g.anker[p.knoten]; assert.ok(a && nah(a[0], p.x_mm, 0.002) && nah(a[2], p.z_mm, 0.002), `${f.glb}: Anker ${p.knoten}`); }
  }
});

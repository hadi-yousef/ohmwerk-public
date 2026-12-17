// bauteile/modelle.json: gültig, jede Zahl mit Quelle, keine Pfade oder Namen des Nutzers, Pins der eingebauten Modelle liegen auf dem
// Fußabdruck des Katalogs, die Auswahl nach Werten stimmt. Liegen die Modelle schon in den Assets, werden Bounding Box und Pin-Knoten nachgemessen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RASTER, fassungFuer, inRahmen, lageAusPins } from '../public/ohm/modellmass.js';
import { glbMasse } from '../werkzeuge/ohm/glb.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const roh = readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'), D = JSON.parse(roh);
const K = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const katalog = new Map(K.bauteile.map((e) => [e.typ, e]));
const STATUS = new Set(['geprüft', 'offen', 'ausgeschlossen']);
const nah = (a, b, tol) => Math.abs(a - b) <= tol + 1e-9;

test('Aufbau: Pflichtfelder je Modell', () => {
  assert.equal(D.ohmwerk_modelle, 1);
  assert.ok(D.modelle.length > 0);
  const ids = new Set();
  for (const m of D.modelle) {
    assert.ok(!ids.has(m.id), `${m.id} doppelt`); ids.add(m.id);
    assert.ok(STATUS.has(m.status), `${m.id}: Status ${m.status}`);
    assert.match(m.geprueft, /^\d{4}-\d{2}-\d{2}$/, m.id);
    assert.ok(Array.isArray(m.offen), m.id); assert.equal(typeof m.lizenz, 'string', m.id);
    if (m.status === 'ausgeschlossen') { assert.ok(m.grund, `${m.id}: Grund fehlt`); assert.equal(m.glb, null); continue; }
    for (const k of ['art', 'glb', 'einheit', 'skalierung_auf_mm', 'bbox_mm', 'anker', 'pins', 'quellen', 'fassungen']) assert.ok(m[k] !== undefined, `${m.id}: ${k} fehlt`);
    assert.equal(m.einheit, 'm'); assert.equal(m.skalierung_auf_mm, 1000);
    assert.ok(m.quellen.length && m.quellen.every((q) => q.was && q.fundstelle), `${m.id}: Quellen`);
    assert.equal(m.glb, m.fassungen[0].glb, `${m.id}: glb ist die Hauptfassung`);
  }
  assert.ok(D.ausgeschlossen_fremd.every((f) => f.id.startsWith('fremd-') && f.grund));
});

test('Jede Zahl hat eine Quelle (quelle oder fundstelle am selben Eintrag oder darüber)', () => {
  const ohne = [];
  const zahlIn = (v) => typeof v === 'number' || (Array.isArray(v) && v.some((x) => typeof x === 'number'));
  const geh = (o, pfad, belegt) => {
    if (Array.isArray(o)) { o.forEach((x, i) => geh(x, `${pfad}[${i}]`, belegt)); return; }
    if (!o || typeof o !== 'object') return;
    const hier = belegt || typeof o.quelle === 'string' && o.quelle.length > 0 || typeof o.fundstelle === 'string' && o.fundstelle.length > 0;
    for (const [k, v] of Object.entries(o)) {
      if (zahlIn(v) && !hier) ohne.push(`${pfad}.${k}`);
      if (v && typeof v === 'object') geh(v, `${pfad}.${k}`, hier);
    }
  };
  for (const m of D.modelle) {
    const { skalierung_auf_mm, ...rest } = m;
    if (skalierung_auf_mm !== undefined) assert.ok(m.einheit_quelle, `${m.id}: skalierung_auf_mm ohne einheit_quelle`);
    geh(rest, m.id, false);
  }
  assert.deepEqual(ohne, [], 'Zahlen ohne Quelle');
});

test('Keine Pfade, Rechner- oder Nutzernamen; glb nur relativ unter den Assets', () => {
  const verboten = [/\/Users\//, /\/home\//, /[A-Za-z]:\\/, /~\//, /\/private\//, /\/tmp\//];
  const n = userInfo().username; if (n && n.length > 2) verboten.push(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  if (homedir().length > 1) assert.ok(!roh.includes(homedir()), 'Heimatordner im Text');
  for (const v of verboten) assert.ok(!v.test(roh), `gefunden: ${v}`);
  for (const m of D.modelle.filter((x) => x.glb)) for (const f of m.fassungen) {
    // Eigene Modelle von Ohmwerk (wurzel „ohmwerk“) liegen unter bauteile/modelle/<id>/, die übrigen in den Assets unter <Art>/<id>/
    const vorn = m.wurzel === 'ohmwerk' ? `${m.id}/` : `${m.art}/${m.id}/`;
    assert.ok(m.wurzel === undefined || m.wurzel === 'ohmwerk', `${m.id}: wurzel ${m.wurzel}`);
    assert.ok(f.glb.startsWith(vorn) && f.glb.endsWith('.glb') && !f.glb.includes('..') && !f.glb.startsWith('/'), `${m.id}: ${f.glb}`);
  }
});

test('Status: geprüft heißt mindestens eine bestandene Prüfung gegen eine Fundstelle, Abweichungen stehen in offen', () => {
  for (const m of D.modelle.filter((x) => x.status !== 'ausgeschlossen')) {
    const p = m.fassungen[0].pruefungen;
    if (m.status === 'geprüft') { assert.ok(p.length > 0, `${m.id}: geprüft ohne Prüfung`); assert.ok(p.every((x) => x.ok), `${m.id}: geprüft mit Abweichung`); }
    for (const f of m.fassungen) for (const x of f.pruefungen) {
      assert.ok(x.fundstelle, `${m.id}/${f.id}: Prüfung ohne Fundstelle`);
      assert.equal(x.ok, nah(x.ist, x.soll, x.tol), `${m.id}/${f.id}: ok passt nicht zu ist/soll`);
      if (!x.ok) assert.ok(m.offen.some((o) => o.startsWith(`${f.id}:`)), `${m.id}/${f.id}: Abweichung nicht in offen`);
    }
    const kante = m.bbox_mm.groesse; assert.ok(kante.every((v, i) => nah(v, m.bbox_mm.max[i] - m.bbox_mm.min[i], 0.002)), `${m.id}: bbox in sich`);
  }
});

test('Eingebaute Modelle: Pins landen auf dem Fußabdruck des Katalogs, im 2,54-mm-Raster wo behauptet', () => {
  let n = 0;
  for (const m of D.modelle) for (const f of m.fassungen ?? []) {
    if (!f.passt_zu_typ) { assert.equal(f.einbau, undefined, `${m.id}/${f.id}: einbau ohne Typ`); continue; }
    const k = katalog.get(f.passt_zu_typ); assert.ok(k, `${f.passt_zu_typ} fehlt im Katalog`);
    const tol = f.einbau.raster_toleranz_mm;
    assert.deepEqual(f.pins.map((p) => p.name).sort(), k.pins.map((p) => p.name).sort(), `${m.id}/${f.id}: Pinnamen wie im Katalog`);
    for (const kp of k.pins) {
      const p = f.pins.find((x) => x.name === kp.name), q = inRahmen([p.x_mm, 0, p.z_mm], f.einbau);
      assert.ok(nah(q[0], (kp.dx ?? 0) * RASTER, tol) && nah(q[2], (kp.dz ?? 0) * RASTER, tol), `${m.id}/${f.id}: Pin ${kp.name} bei ${q[0]}, ${q[2]}`);
      if (f.einbau.raster) for (const v of [q[0], q[2]]) assert.ok(nah(v / RASTER, Math.round(v / RASTER), tol / RASTER), `${m.id}/${f.id}: Pin ${kp.name} nicht im Raster`);
      const l = f.einbau.pins_lokal.find((x) => x.name === kp.name); assert.ok(nah(l.x_mm, q[0], 0.001) && nah(l.z_mm, q[2], 0.001), `${m.id}/${f.id}: pins_lokal`);
    }
    for (const typ of m.passt_zu_typen) assert.ok(katalog.has(typ));
    n++;
  }
  assert.ok(n >= 10, `${n} eingebaute Fassungen`);
});

test('Auswahl: Modell nur, wo Typ und eingebaute Werte passen', () => {
  const w = (werte) => (n) => werte[n] ?? null;
  assert.equal(fassungFuer(D, 'widerstand-0207', w({ R: 10000, toleranz: 0.01 }))?.fassung.id, '025w-10k');
  assert.equal(fassungFuer(D, 'widerstand-0207', w({ R: 20, toleranz: 0.01 }))?.fassung.id, '025w-20r');
  assert.equal(fassungFuer(D, 'widerstand-0207', w({ R: 330, toleranz: 0.01 })), null, 'andere Farbringe: prozedural');
  assert.equal(fassungFuer(D, 'widerstand-0207', w({ R: 10000, toleranz: 0.05 })), null, 'anderer Toleranzring');
  assert.equal(fassungFuer(D, 'led-5mm-blau')?.fassung.id, 'blau');
  assert.equal(fassungFuer(D, 'kerko', w({ C: 1e-7 }))?.fassung.id, '100n');
  assert.equal(fassungFuer(D, 'kerko', w({ C: 1e-8 })), null);
  assert.equal(fassungFuer(D, 'stiftleiste-1x4')?.fassung.id, '1x4');
  for (const typ of ['diode-1n4148', 'widerstand-1w', 'taster-6x6', 'batterie-9v']) assert.equal(fassungFuer(D, typ), null, typ);
});

test('Lage aus den Pins: gedrehtes Bauteil, Pin 2 landet am Weltpunkt', () => {
  const k = katalog.get('npn-2sc945'), A = { x: 10, y: 8.5, z: 5 };
  for (const grad of [0, 90, 180, 270, 37]) {
    const g = (grad * Math.PI) / 180, welt = (dx) => ({ x: A.x + dx * RASTER * Math.cos(g), y: A.y, z: A.z - dx * RASTER * Math.sin(g) });
    const pins = { B: welt(0), C: welt(1), E: welt(2) }, lage = lageAusPins(k.pins, pins);
    const e = inRahmen([2 * RASTER, 0, 0], { drehung_y_grad: (lage.winkel * 180) / Math.PI, versatz_mm: [lage.ort.x, lage.ort.y, lage.ort.z] });
    assert.ok(nah(e[0], pins.E.x, 1e-9) && nah(e[2], pins.E.z, 1e-9), `${grad}°`);
  }
  assert.equal(lageAusPins(k.pins, { B: null, C: A, E: A }), null, 'ohne Pin 1 keine Lage');
});

test('Nachmessen in den Assets (nur wenn die Modelle schon kopiert sind)', async (t) => {
  const { assetWurzel } = await import('../werkzeuge/bestand.mjs');
  const w = assetWurzel('e')?.pfad, da = D.modelle.filter((m) => m.glb).flatMap((m) => m.fassungen.map((f) => [m, f])).filter(([, f]) => w && existsSync(join(w, f.glb)));
  if (!da.length) { t.skip('keine Modelle in den Assets (werkzeuge/modelle.mjs uebernehmen holt sie)'); return; }
  for (const [m, f] of da) {
    const g = glbMasse(join(w, f.glb));
    for (const k of ['min', 'max']) assert.ok(g[k].every((v, i) => nah(v, f.bbox_mm[k][i], 0.002)), `${m.id}/${f.id}: bbox ${k} ${g[k]} statt ${f.bbox_mm[k]}`);
    for (const p of f.pins ?? []) { const a = g.anker[p.knoten]; assert.ok(a && nah(a[0], p.x_mm, 0.002) && nah(a[2], p.z_mm, 0.002), `${m.id}/${f.id}: Pin ${p.name}`); }
  }
});

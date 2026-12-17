// Eigene Bauteil-Modelle von Ohmwerk: .glb aus modelle/blender/ liegen im Git unter bauteile/modelle/. Ohne Blender nachgemessen:
// jeder Stift hat einen Anker mit dem Pin-Namen des Katalogs am Sitz auf dem Träger, im 2,54-mm-Raster (höchstens 0,05 mm daneben), Maße der Teile
// gegen die Fundstellen in bauteile/modelle.json, Dateigröße unter 4 MB, Auslieferung über /datei/modelle/ und Auswahl in der Werkbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RASTER, fassungFuer, inRahmen } from '../public/ohm/modellmass.js';
import { glbJson, glbMasse } from '../werkzeuge/ohm/glb.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'));
const K = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const katalog = new Map(K.bauteile.map((e) => [e.typ, e]));
const eigene = D.modelle.filter((m) => m.wurzel === 'ohmwerk');
const datei = (f) => join(wurzel, 'bauteile', 'modelle', f.glb);
const TOL = 0.05;   // Vorgabe des Auftrags: Anker höchstens 0,05 mm neben dem Loch

test('Alle eigenen Modelle sind eingetragen und gebaut', () => {
  assert.deepEqual(eigene.map((m) => m.id).sort(), ['diode-axial', 'elko-jccon', 'endschalter-rollenhebel', 'esp32-s3-devkitc-1', 'esp32-s3-devkitc-1-n16r8', 'esp32-s3-devkitc-1-n16r8-ufl', 'kerko-scheibe', 'stiftleiste-1x4', 'tft-gc9a01-rund', 'tmc2209-stepstick', 'transistor-to92-ow', 'uln2003a-dip16', 'uln2803a-dip18']);
  for (const m of eigene) for (const f of m.fassungen) {
    const g = glbJson(datei(f));
    assert.match(g.asset.generator, /Khronos glTF Blender I\/O/, `${f.glb}: Exporter`);
    assert.ok(statSync(datei(f)).size < 4 * 1024 * 1024, `${f.glb}: ${statSync(datei(f)).size} Byte, Ziel unter 4 MB`);
  }
});

test('Jeder Stift: Anker mit dem Namen des Katalogs, Sitz auf dem Träger, im Raster', () => {
  for (const m of eigene) for (const f of m.fassungen) {
    if (f.frei) {   // neben dem Träger: je Pin des Katalogs ein Anker in der .glb, Lage wie in modelle.json
      const k = katalog.get(f.frei.typ), g = glbMasse(datei(f));
      assert.ok(k?.frei, `${m.id}: Katalogtyp steht neben dem Träger`);
      for (const p of k.pins) {
        const a = g.anker[f.frei.anker[p.name]]; assert.ok(a, `${m.id}: Anker für ${p.name} fehlt in der .glb`);
        assert.ok(a.every((v, i) => Math.abs(v - f.frei.anker_mm[p.name][i]) <= 0.002), `${m.id}: ${p.name} ${a} statt ${f.frei.anker_mm[p.name]}`);
      }
      continue;
    }
    const k = katalog.get(f.passt_zu_typ), g = glbMasse(datei(f));
    assert.equal(k.pins.length, f.pins.length, `${m.id}: Anzahl der Pins`);
    let n = 0;
    for (const p of k.pins) {
      const a = g.anker[p.name]; assert.ok(a, `${m.id}: Anker ${p.name} fehlt in der .glb`);
      const q = inRahmen(a, f.einbau);   // .glb → Rahmen von Ohmwerk (hier ohne Drehung und Versatz)
      assert.ok(Math.abs(q[0] - (p.dx ?? 0) * RASTER) <= TOL, `${m.id}: ${p.name} x ${q[0]}`);
      assert.ok(Math.abs(q[2] - (p.dz ?? 0) * RASTER) <= TOL, `${m.id}: ${p.name} z ${q[2]}`);
      assert.ok(Math.abs(q[1]) <= TOL, `${m.id}: ${p.name} sitzt nicht auf dem Träger (y ${q[1]})`);
      const e = f.pins.find((x) => x.name === p.name); assert.ok(Math.abs(e.x_mm - a[0]) <= 0.002 && Math.abs(e.z_mm - a[2]) <= 0.002, `${m.id}: ${p.name} in modelle.json`);
      n++;
    }
    const erwartet = m.id.startsWith('esp32-s3-devkitc-1') ? 44 : m.id === 'uln2803a-dip18' ? 18 : m.id === 'tmc2209-stepstick' || m.id === 'uln2003a-dip16' ? 16 : m.id === 'tft-gc9a01-rund' ? 8 : m.id === 'stiftleiste-1x4' ? 4 : m.id === 'transistor-to92-ow' ? 3 : 2;
    assert.equal(n, erwartet, m.id);
  }
});

test('Maße: Bounding Box und Prüfungen der Teile wie in bauteile/modelle.json, Leiterplatte des ESP32 62,74 × 25,40', () => {
  for (const m of eigene) for (const f of m.fassungen) {
    const g = glbMasse(datei(f));
    for (const k of ['min', 'max']) assert.ok(g[k].every((v, i) => Math.abs(v - f.bbox_mm[k][i]) <= 0.002), `${m.id}: bbox ${k} ${g[k]} statt ${f.bbox_mm[k]}`);
    for (const p of f.pruefungen) {
      // teil: Größe eines Knotens; lage: Lage eines Ankers (anker) oder Grenze min/max eines Knotens (knoten + grenze); sonst Abstand zweier Anker
      const a = { x: 0, y: 1, z: 2 }[p.achse];
      const lage = () => (p.anker ? g.anker[p.anker]?.[a] : g.teile[p.knoten]?.[p.grenze]?.[a]);
      const ist = p.art === 'teil' ? g.teile[p.knoten]?.groesse[a] : p.art === 'lage' ? lage() : Math.hypot(...[0, 1, 2].map((i) => g.anker[p.von][i] - g.anker[p.nach][i]));
      assert.ok(typeof ist === 'number' && Math.abs(ist - p.ist) <= 0.002, `${m.id}: ${p.knoten ?? p.von} gemessen ${ist}, eingetragen ${p.ist}`);
      assert.ok(Math.abs(ist - p.soll) <= p.tol, `${m.id}: ${p.knoten ?? p.von} ${p.achse ?? ''} ${ist} statt ${p.soll} (${p.fundstelle})`);
    }
  }
  const esp = glbMasse(datei(eigene.find((m) => m.id === 'esp32-s3-devkitc-1').fassungen[0])).teile.Leiterplatte.groesse;
  assert.ok(Math.abs(esp[0] - 62.74) <= TOL && Math.abs(esp[2] - 25.4) <= TOL, `Leiterplatte ${esp}`);
});

// Board (Nachbau nach YD-ESP32-S3, 2 × USB-C) in zwei Fassungen: Hauptvariante mit PCB-Antenne
// und die Fassung mit Anschluss für externe Antenne (U.FL). Belege im Skript modelle/blender/esp32_s3_n16r8.py und in docs/MODELLE.md
const N16R8 = ['esp32-s3-devkitc-1-n16r8', 'esp32-s3-devkitc-1-n16r8-ufl'];
for (const typ of N16R8) test(`N16R8 mit 2 × USB-C (${typ}): Reihen 25,40 auseinander, Anker auf 0,01 mm wie der Katalog, Platine 57,15 × 27,94, Buchsen nach Datenblatt`, () => {
  const m = eigene.find((x) => x.id === typ), f = m.fassungen[0], k = katalog.get(typ);
  assert.equal(f.passt_zu_typ, typ); assert.deepEqual(m.passt_zu_typen, [typ]); assert.equal(m.status, 'geprüft');
  assert.ok(existsSync(datei(f)), `${f.glb} fehlt`);
  assert.ok(k.pins.every((p) => p.dz === 0 || p.dz === -10), 'J3 zehn Raster neben J1 (25,40 mm, Maßbild YD-ESP32-S3)');
  const g = glbMasse(datei(f));
  for (const p of k.pins) {   // Vorgabe des Auftrags: Anker gleich den Katalogpins auf 0,01 mm
    const a = g.anker[p.name];
    assert.ok(Math.abs(a[0] - p.dx * RASTER) <= 0.01 && Math.abs(a[2] - p.dz * RASTER) <= 0.01 && Math.abs(a[1]) <= 0.01, `${p.name}: ${a}`);
  }
  const lp = g.teile.Leiterplatte.groesse;
  assert.ok(Math.abs(lp[0] - 57.15) <= 0.01 && Math.abs(lp[2] - 27.94) <= 0.01, `Leiterplatte ${lp}`);
  for (const b of ['USB_C_USB', 'USB_C_COM']) {   // Mantel: 8,94 breit, 3,16 hoch (Öffnung 2,56 + 2 × 0,30 Blech), 7,35 lang (XUNPU TYPEC-304-BCP16)
    const t = g.teile[b].groesse; assert.ok(Math.abs(t[2] - 8.94) <= 0.01 && Math.abs(t[1] - 3.16) <= 0.01 && Math.abs(t[0] - 7.35) <= 0.01, `${b}: ${t}`);
  }
  // Stirn der Buchsen an der Kante: höchstens 0,1 mm davor, nicht dahinter (gerechnet 0,05 aus Datenblatt und Schlitzen im Maßbild)
  const kante = g.teile.Leiterplatte.max[0];
  for (const a of ['ANKER_USB', 'ANKER_USB_COM']) assert.ok(g.anker[a][0] - kante >= 0 && g.anker[a][0] - kante <= 0.1, `${a} ${g.anker[a][0]} gegen Kante ${kante}`);
  assert.ok(Math.abs(g.anker.ANKER_USB[2] - g.anker.ANKER_USB_COM[2]) > 11.9, 'zwei Buchsen nebeneinander');
});

test('N16R8: Hauptvariante mit PCB-Antenne ohne Buchse und ohne Aufdruck, Fassung U.FL mit Buchse, beide mit gleichen Pins und Maßen', () => {
  const [pcb, ufl] = N16R8.map((id) => eigene.find((x) => x.id === id).fassungen[0]), [gp, gu] = [pcb, ufl].map((f) => glbMasse(datei(f)));
  assert.notEqual(pcb.glb, ufl.glb, 'zwei Dateien');
  // Hauptvariante: Schirmblech nach Datenblatt WROOM-1 (Abb. 10-1) ohne Aussparung, keine Buchse U.FL; Aufdruck nicht belegt, also keiner
  for (const t of ['Modul_UFL', 'Modul_Kleinteile', 'Modul_Gravur']) { assert.equal(gp.teile[t], undefined, `PCB-Antenne: ${t}`); assert.ok(gu.teile[t], `U.FL: ${t} fehlt`); }
  assert.equal(gp.anker.ANKER_UFL, undefined); assert.ok(gu.anker.ANKER_UFL, 'U.FL: Anker der Buchse');
  for (const t of ['Modul', 'Modul_Schirmblech', 'Modul_Antenne', 'Leiterplatte']) assert.deepEqual(gp.teile[t].groesse, gu.teile[t].groesse, t);
  assert.deepEqual(gp.min, gu.min); assert.deepEqual(gp.max, gu.max);
  const ka = katalog.get(N16R8[0]), kb = katalog.get(N16R8[1]);
  assert.deepEqual(ka.pins, kb.pins, 'gleiche Pins'); assert.deepEqual(ka.intern, kb.intern); assert.equal(ka.hinweis, kb.hinweis, 'gleicher Hinweis');
  assert.match(ka.hinweis, /U\.FL/); assert.match(ka.hinweis, /PCB-Antenne/);
  for (const k of [ka, kb]) assert.ok(k.quellen.some((q) => /Inventar/.test(q.fundstelle)), `${k.typ}: Fassung belegt`);
});

test('N16R8: Inventar trennt die Fassungen am Namen (Katalog „inventar“ mit/ohne PCB-Antenne)', async () => {
  const { zuordnen } = await import('../werkzeuge/ohmwerk.mjs');
  // Typische Beispielnamen aus einem eigenen Inventar
  const z = zuordnen([{ id: 'a', name: 'ESP32-S3-DevKitC-1 N16R8', menge: 1, einheit: 'Stück' }, { id: 'b', name: 'ESP32-S3-DevKitC-1 N16R8 (PCB-Antenne, ohne U.FL)', menge: 1, einheit: 'Stück' }]);
  assert.deepEqual(z[N16R8[0]].map((t) => t.id), ['b'], 'Hauptvariante: nur das Board mit PCB-Antenne');
  assert.deepEqual(z[N16R8[1]].map((t) => t.id), ['a'], 'U.FL: nur das Board ohne „PCB-Antenne“ im Namen');
});

test('Werkbank wählt die eigenen Modelle für ihre Typen, die alten Einträge der Modellsammlung bleiben', () => {
  assert.equal(fassungFuer(D, 'esp32-s3-devkitc-1')?.modell.id, 'esp32-s3-devkitc-1');
  for (const typ of N16R8) assert.equal(fassungFuer(D, typ)?.modell.id, typ);
  assert.equal(fassungFuer(D, 'tft-gc9a01-rund')?.modell.id, 'tft-gc9a01-rund');
  for (const id of ['esp32-s3-devkit', 'tft-gc9a01']) assert.ok(D.modelle.some((m) => m.id === id && !m.wurzel), `${id} bleibt`);
});

test('Server liefert die eigenen Modelle unter /datei/modelle/ und bleibt im Ordner', async (t) => {
  const { probeServer } = await import('./probe-cdp.mjs');
  const S = await probeServer();
  t.after(() => S.ende());
  const { modelle } = (await S.get('/api/app/ohm/bauteile?nur=katalog')).d;
  for (const m of eigene) for (const f of m.fassungen) {
    assert.equal(modelle.quellen[f.glb], '/datei/modelle/', f.glb);
    const r = await fetch(`${S.basis}/datei/modelle/${f.glb}`);
    assert.equal(r.status, 200, f.glb); assert.equal(r.headers.get('content-type'), 'model/gltf-binary');
    assert.equal(Buffer.from(await r.arrayBuffer()).length, statSync(datei(f)).size);
  }
  assert.notEqual(modelle.basis, '/datei/modelle/', 'basis bleibt eine Asset-Wurzel');
  assert.equal((await fetch(`${S.basis}/datei/modelle/..%2F..%2Fengine.json`)).status, 404);
  assert.equal((await fetch(`${S.basis}/datei/modelle/..%2Fkatalog.json`)).status, 404);
});

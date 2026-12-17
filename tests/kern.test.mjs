// Rechenkern: Prüffälle aus kern/tests (cargo test), dazu das Beispiel aus tests/beispiele mit Katalogwerten gegen die Handrechnung
// und dieselben Streifen in Oberfläche (public/ohm/raster.js) und Kern. Ohne Rust (cargo) übersprungen mit Grund.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kernProgramm, kernRechnen, cargoProgramm, cargoTest } from '../werkzeuge/kern.mjs';
import { katalogLesen, aufbauVollstaendig } from '../werkzeuge/ohmwerk.mjs';
import { alleLoecher, streifen } from '../public/ohm/raster.js';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const ohneKern = !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';
const ohneCargo = !cargoProgramm() && 'cargo nicht gefunden (CARGO=<Programm>)';

test('Prüffälle des Rechenkerns (cargo test, 18 Schaltungen und JSON)', { skip: ohneCargo }, async () => {
  const r = await cargoTest(); assert.equal(r.code, 0, r.ausgabe.slice(-3000));
  assert.match(r.ausgabe, /test result: ok/);
});

test('Beispiel „Zwei LEDs“ mit Katalogwerten: Zahlen wie von Hand gerechnet', { skip: ohneKern }, async () => {
  const a = aufbauVollstaendig(JSON.parse(readFileSync(join(wurzel, 'tests/beispiele/lager/zwei-leds/aufbau.json'), 'utf8')), katalogLesen());
  const e = await kernRechnen(a); assert.equal(e.zustand, 'geloest');
  const g = (id, n) => e.bauteile.find((b) => b.id === id).groessen.find((x) => x.name === n).wert;
  assert.ok(Math.abs(g('R1', 'I') - (9 - 1.9) / 330) < 1e-4, `I_R1 = ${g('R1', 'I')}`);   // Leitungen mit Länge: wenige mΩ, unter 0,1 mA Unterschied
  assert.ok(Math.abs(g('R2', 'I') - 7e-3) < 1e-4, `I_R2 = ${g('R2', 'I')}`);
  assert.equal(e.bauteile.find((b) => b.id === 'D1').zustand, 'leitet');
  assert.ok(e.rechenweg.some((w) => w.titel === 'Maschenregel'));
});

test('ESP32-S3-DevKitC-1: Reihen b und i, innere G-Verbindung aus dem Katalog erreicht den Kern', { skip: ohneKern }, async () => {
  const e = katalogLesen().bauteile.find((b) => b.typ === 'esp32-s3-devkitc-1'); assert.ok(e, 'Katalogtyp fehlt');
  assert.equal(e.pins.length, 44);
  const pins = Object.fromEntries(e.pins.map((p) => [p.name, `S1:${p.dz === 0 ? 'i' : 'b'}${10 + p.dx}`]));   // J1 in Reihe i, J3 neun Raster weiter in Reihe b
  const a = aufbauVollstaendig({ ohmwerk: 1, traeger: [{ id: 'S1', art: 'steckbrett-830' }], bauteile: [{ id: 'U1', typ: e.typ, pins }], leitungen: [] }, katalogLesen());
  assert.deepEqual(a.bauteile[0].intern, e.intern);
  const r = await kernRechnen(a, 'netze');
  const netz = (p) => r.netze.find((n) => n.punkte.includes(p))?.id;
  assert.ok(netz('S1:i31'), 'J1-22 (G) ohne Netz');
  assert.equal(netz('S1:i31'), netz('S1:b10'), 'J1-22 und J3-1 (beide G) in einem Netz');
  assert.equal(netz('S1:b31'), netz('S1:b10'), 'J3-22 (G) mit J3-1');
  assert.notEqual(netz('S1:i30'), netz('S1:i31'), '5V (J1-21) nicht an G');
});

test('Streifen der Oberfläche und Netze des Kerns stimmen überein (Steckbrett 830, geteilte Schienen, Streifenraster)', { skip: ohneKern }, async () => {
  for (const t of [{ id: 'S1', art: 'steckbrett-830' }, { id: 'S1', art: 'steckbrett-400', schienen_geteilt: true }, { id: 'S1', art: 'streifenraster', spalten: 12, reihen: 4, schnitte: ['x5y2'] }]) {
    const loecher = alleLoecher(t).map((l) => l.name);
    const a = { ohmwerk: 1, traeger: [t], bauteile: [{ id: 'V', modell: 'verbinder', pins: Object.fromEntries(loecher.map((n, i) => [`p${i}`, `S1:${n}`])) }], leitungen: [] };
    const e = await kernRechnen(a, 'netze');
    const kern = new Map(); for (const n of e.netze) for (const p of n.punkte) if (p.startsWith('S1:')) kern.set(p.slice(3), n.id);
    const gruppen = new Map(); for (const n of loecher) { const k = streifen(t, n) ?? `allein:${n}`; if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(n); }
    for (const [k, l] of gruppen) { const netze = new Set(l.map((n) => kern.get(n))); assert.equal(netze.size, 1, `${t.art} ${k}: ${l.join(' ')} → ${[...netze].join(', ')}`); }
    assert.equal(new Set(kern.values()).size, gruppen.size, `${t.art}: Zahl der Streifen`);
  }
});

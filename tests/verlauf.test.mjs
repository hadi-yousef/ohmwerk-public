// Verlauf, Rückgängig je Bearbeiter, mehrere Schritte als einer, kurze Antworten für Agenten. Geprüft an einem Probe-Server mit
// einer Kopie des echten „LED-Felds 9 V“ im Temp-Ordner (tests/beispiele/kollision/led-feld-9v.json), nie an echten Daten:
//  1. Agenten bekommen kurze Antworten (Version, Änderung, Werte der berührten Teile), das Fenster weiter den ganzen Aufbau; gemessen in Zeichen.
//  2. Rückgängig nimmt nur eigene Schritte zurück (Fenster: Cmd-Z, Agent: Werkzeug), Wiederholen bringt sie wieder; Konflikt, wenn ein anderer dasselbe Teil
//     danach geändert hat – dann bleibt alles, wie es ist.
//  3. aufbau_schritte: alle oder keiner, ein Eintrag im Verlauf; aufbau_lesen mit seit liefert nur die Schritte seitdem.
//  4. Konfliktschutz je Teil: ältere basis geht nur durch, wenn das Teil seitdem unverändert ist; ganzer Aufbau nur mit passender basis.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeServer } from './probe-cdp.mjs';
import { fenster } from './fenster-kopf.mjs';
import { aktionen } from '../werkzeuge/aktionen.mjs';
import * as VL from '../werkzeuge/ohm/verlauf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const feld = JSON.parse(readFileSync(join(wurzel, 'tests', 'beispiele', 'kollision', 'led-feld-9v.json'), 'utf8'));
let S;
const AGENT = { 'x-engine-aktion': 'probe' };
const sende = async (p, o = {}, kopf = {}) => { const r = await fetch(S.basis + p, { method: 'POST', headers: { ...fenster(S.basis), 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o) }); const t = await r.text(); return { code: r.status, d: JSON.parse(t), zeichen: t.length }; };
const lies = async (p, kopf = {}) => { const r = await fetch(S.basis + p, { headers: kopf }); const t = await r.text(); return { code: r.status, d: JSON.parse(t), zeichen: t.length }; };
const P = '/api/app/ohm/aufbau/feld';

before(async () => { S = await probeServer({ lager: { feld } }); });
after(async () => { await S?.ende(); });

test('Unterschied und Anwenden: umkehrbar, mit Konflikt je Teil', () => {
  const a = { titel: 'x', bauteile: [{ id: 'R1', w: 1 }, { id: 'R2', w: 2 }], leitungen: [] }, b = { titel: 'y', bauteile: [{ id: 'R1', w: 5 }, { id: 'R3', w: 3 }], leitungen: [] };
  const d = VL.unterschied(a, b);
  assert.deepEqual(VL.kurzform(d), { bauteile: { dazu: ['R3'], geaendert: ['R1'], weg: ['R2'] }, felder: ['titel'] });
  assert.deepEqual(VL.anwenden(b, d, 'zurueck').aufbau, a, 'zurück ergibt den alten Stand samt Reihenfolge');
  assert.deepEqual(VL.anwenden(a, d, 'vor').aufbau, b);
  const anders = { ...b, bauteile: [{ id: 'R1', w: 9 }, { id: 'R3', w: 3 }] };
  assert.deepEqual(VL.anwenden(anders, d, 'zurueck').konflikte, ['bauteile:R1']);
});

// Beleg: Hinweis im Agent-Chat vom 15.12.2026 (je Werkzeug etwa 117 000 Zeichen)
test('Kurze Antworten für Agenten, volle für das Fenster: gemessen am LED-Feld', async () => {
  const a = (await lies(P)).d.aufbau;
  const voll = await sende(P + '/bauteil/R5', { basis: a.basis, werte: { R: '390' } });
  assert.equal(voll.code, 200); assert.ok(voll.d.aufbau.bauteile.length === 55, 'Fenster: ganzer Aufbau');
  const kurz = await sende(P + '/bauteil/R8', { basis: voll.d.aufbau.basis, werte: { R: '390' } }, AGENT);
  assert.equal(kurz.code, 200, JSON.stringify(kurz.d));
  assert.deepEqual(kurz.d.aenderung.bauteile, { geaendert: ['R8'] });
  assert.equal(kurz.d.bauteil.id, 'R8'); assert.ok(kurz.d.ergebnis.werte.R8.I, 'Strom des geänderten Widerstands');
  assert.ok(kurz.d.version > 0 && kurz.d.aufbau.basis, 'Version und neue basis');
  assert.ok(kurz.zeichen * 20 < voll.zeichen, `kurz ${kurz.zeichen} Zeichen gegen voll ${voll.zeichen}`);
  console.log(`# Antwortgröße LED-Feld: Fenster ${voll.zeichen} Zeichen, Agent ${kurz.zeichen} Zeichen`);
  const ganz = await sende(P + '/bauteil/R11', { basis: kurz.d.aufbau.basis, werte: { R: '390' }, antwort: 'voll' }, AGENT);
  assert.equal(ganz.d.aufbau.bauteile.length, 55, 'auf Wunsch ganz');
});

test('aufbau_lesen mit seit: nur die Schritte seitdem', async () => {
  const a = (await lies(P)).d.aufbau;
  await sende(P + '/bauteil/R14', { basis: a.basis, name: 'R14 neu' }, AGENT);
  const d = await lies(`${P}?seit=${a.basis}`, AGENT);
  assert.equal(d.d.schritte.length, 1); assert.deepEqual(VL.kurzform(d.d.schritte[0].diff).bauteile, { geaendert: ['R14'] });
  assert.ok(d.zeichen < 3000, `${d.zeichen} Zeichen`);
  const jetzt = (await lies(P)).d.aufbau.basis;
  assert.equal((await lies(`${P}?seit=${jetzt}`, AGENT)).d.unveraendert, true);
});

test('Rückgängig nur eigene Schritte, Wiederholen, Konflikt bei fremder Änderung', async () => {
  let a = (await lies(P)).d.aufbau;
  const m = await sende(P + '/bauteil/D1', { basis: a.basis, name: 'vom Menschen' });          // Fenster
  const g = await sende(P + '/bauteil/D2', { basis: m.d.aufbau.basis, name: 'vom Agenten' }, AGENT);
  assert.equal(g.code, 200);
  // Cmd-Z im Fenster nimmt den Schritt des Menschen zurück, nicht den neueren des Agenten
  const z = await sende(P + '/rueckgaengig', {});
  assert.equal(z.code, 200, JSON.stringify(z.d)); a = z.d.aufbau;
  assert.equal(a.bauteile.find((b) => b.id === 'D1').name, 'LED 5 mm rot', 'alter Name zurück'); assert.equal(a.bauteile.find((b) => b.id === 'D2').name, 'vom Agenten');
  const w = await sende(P + '/wiederholen', {}); assert.equal(w.d.aufbau.bauteile.find((b) => b.id === 'D1').name, 'vom Menschen');
  // Agent nimmt seinen zurück
  const za = await sende(P + '/rueckgaengig', {}, AGENT); assert.equal(za.code, 200); assert.deepEqual(za.d.aenderung.bauteile, { geaendert: ['D2'] });
  // Konflikt: Agent ändert D3, Mensch ändert D3 danach; Rückgängig des Agenten darf das nicht überschreiben
  let b = (await lies(P)).d.aufbau.basis;
  const g3 = await sende(P + '/bauteil/D3', { basis: b, name: 'Agent' }, AGENT);
  await sende(P + '/bauteil/D3', { basis: g3.d.aufbau.basis, name: 'Mensch' });
  const k = await sende(P + '/rueckgaengig', {}, AGENT);
  assert.equal(k.code, 409); assert.match(k.d.fehler, /D3 wurde danach geändert/);
  assert.equal((await lies(P)).d.aufbau.bauteile.find((x) => x.id === 'D3').name, 'Mensch', 'nichts überschrieben');
  const v = (await lies(P + '/verlauf')).d; assert.ok(v.eintraege.some((e) => e.wer === 'agent') && v.eintraege.some((e) => e.wer === 'fenster'));
});

test('Werkzeugliste nennt Objekte für Schritte und Belege, Zahlen für Maße und Biegung', () => {
  const liste = aktionen(wurzel).liste();
  const felder = (name) => liste.find((x) => x.name === name).inputSchema.properties;
  const s = felder('aufbau_schritte').schritte;
  assert.equal(s.items.type, 'object'); assert.deepEqual(s.items.required, ['was']);
  assert.ok(s.items.properties.was.enum.includes('leitung_ziehen')); assert.equal(s.maxItems, 500);
  assert.equal(felder('erfahrung_eintragen').belege.items.type, 'object');
  assert.equal(felder('beine_biegen').versatz_mm.items.type, 'number');
  assert.equal(felder('mass_eintragen').von.anyOf[1].items.type, 'number');
  assert.equal(felder('traeger_aendern').bruecken.items.items.type, 'string');
  assert.equal(felder('traeger_aendern').pads.items.type, 'object');
  assert.equal(felder('kollisionen_aufloesen').teile.items.type, 'string');
});

test('aufbau_schritte weist Text und fehlende Aktionen vor der ersten Änderung verständlich ab', async () => {
  const basis = (await lies(P)).d.aufbau.basis;
  for (const schritt of ['{"was":"leitung_ziehen"}', null, [], {}, { was: 'toString' }]) {
    const r = await sende(P + '/schritte', { basis, schritte: [{ was: 'bauteil_entfernen', teil: 'R2' }, schritt] }, AGENT);
    assert.equal(r.code, 400); assert.match(JSON.stringify(r.d), /Schritt 2/); assert.doesNotMatch(JSON.stringify(r.d), /undefined/);
    assert.equal((await lies(P)).d.aufbau.basis, basis);
  }
});

test('aufbau_schritte: alle oder keiner, ein Eintrag im Verlauf', async () => {
  const a = (await lies(P)).d.aufbau, vorher = (await lies(P + '/verlauf')).d.nr;
  const falsch = await sende(P + '/schritte', { basis: a.basis, schritte: [{ was: 'bauteil_aendern', teil: 'R2', name: 'gut' }, { was: 'bauteil_einsetzen', typ: 'gibt-es-nicht', anker: 'S1:a1' }] }, AGENT);
  assert.equal(falsch.code, 400); assert.match(falsch.d.fehler, /Schritt 2 .*Nichts wurde gespeichert/);
  assert.equal((await lies(P)).d.aufbau.basis, a.basis, 'unverändert'); assert.equal((await lies(P + '/verlauf')).d.nr, vorher);
  const gut = await sende(P + '/schritte', { basis: a.basis, anlass: 'zwei Namen', schritte: [{ was: 'bauteil_aendern', teil: 'R2', name: 'eins' }, { was: 'bauteil_aendern', teil: 'R17', name: 'zwei' }] }, AGENT);
  assert.equal(gut.code, 200, JSON.stringify(gut.d)); assert.deepEqual(gut.d.aenderung.bauteile.geaendert.sort(), ['R17', 'R2']);
  assert.equal((await lies(P + '/verlauf')).d.nr, vorher + 1, 'ein Eintrag');
  const z = await sende(P + '/rueckgaengig', {}, AGENT); assert.deepEqual(z.d.aenderung.bauteile.geaendert.sort(), ['R17', 'R2'], 'beide auf einmal zurück');
});

test('Konfliktschutz je Teil; ganzer Aufbau nur mit passender basis', async () => {
  const alt = (await lies(P)).d.aufbau;
  await sende(P + '/bauteil/R2', { basis: alt.basis, name: 'A' }, AGENT);
  assert.equal((await sende(P + '/bauteil/R17', { basis: alt.basis, name: 'B' })).code, 200, 'anderes Teil: geht');
  assert.equal((await sende(P + '/bauteil/R2', { basis: alt.basis, name: 'C' })).code, 409, 'dasselbe Teil: Konflikt');
  const ohne = await sende(P + '/schreiben', { aufbau: { ...alt, basis: undefined } }, AGENT);
  assert.equal(ohne.code, 409); assert.match(ohne.d.fehler, /nur mit basis/);
  assert.equal((await sende(P + '/schreiben', { aufbau: alt, basis: alt.basis }, AGENT)).code, 409, 'veraltete basis');
});

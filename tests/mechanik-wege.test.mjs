import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { probeServer } from './probe-cdp.mjs';
import { fenster } from './fenster-kopf.mjs';

const probe = {
  ohmwerk: 1, titel: 'Probe', traeger: [{ id: 'S1', art: 'steckbrett-830', typ: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } }],
  bauteile: [{ id: 'D1', typ: 'led-5mm-rot', modell: 'led', werte: {}, pins: { A: 'S1:c5', K: 'S1:c6' } }],
  leitungen: [{ id: 'L1', von: 'S1:b6', nach: 'S1:b12', farbe: 'rot' }], messungen: [], masse: [],
};
let s;
before(async () => { s = await probeServer({ lager: { probe, radius: probe, halt: probe } }); });
after(async () => { await s?.ende(); });
const P = '/api/app/ohm/aufbau/';
function ok(r) { assert.equal(r.code, 200, r.d.fehler); return r.d; }
const messwert = wert => ({ wert, quelle: 'gemessen' });
const stand = async id => ok(await s.get(P + id + '/mechanik')).basis;

// Der Weg jeder Brücke weicht Körpern selbst aus (public/ohm/wege.js). Was bleibt, liegt am Ende: L1 steckt in b6, 2,84 mm neben der Mitte der LED
// (Kragen 2,95 mm + Schlauch 0,62 mm). Der Vorschlag steckt das Ende im selben Streifen um; Cmd-Z holt das alte Loch zurück.
test('Steckbrücke neben dem LED-Kragen: Vorschlag steckt im selben Streifen um, Cmd-Z holt das alte Loch zurück', async () => {
  const p = P + 'probe';
  const kurz = ok(await s.get(p + '/mechanik'));
  assert.ok(kurz.anzahl.offen > 0 && !kurz.halt && !kurz.leitungen);
  const a = ok(await s.get(p + '/mechanik?teil=L1'));
  assert.equal(a.halt.length, 2); assert.equal(a.leitungen.length, 1); assert.equal(a.beine.length, 0);
  const k = ok(await s.get(p + '/kollisionen?weg=leitungen')).vorschlag;
  assert.ok(k.netze_gleich && k.vorher === 1 && k.nachher === 0, JSON.stringify(k));
  assert.equal((await s.post(p + '/kollisionen/aufloesen', { weg: 'leitungen', basis: 'veraltet' })).code, 409);
  const r = ok(await s.post(p + '/kollisionen/aufloesen', { weg: 'leitungen', basis: kurz.basis }));
  assert.equal(r.bruecken.length, 1);
  const l = r.aufbau.leitungen[0];
  assert.match(l.von, /^S1:[ade]6$/); assert.equal(l.nach, 'S1:b12');
  assert.equal(ok(await s.get(p + '/kollisionen?weg=leitungen')).vorschlag.vorher, 0);
  const u = ok(await s.post(p + '/rueckgaengig')).aufbau;
  assert.equal(u.leitungen[0].von, 'S1:b6');
  assert.equal(ok(await s.get(p + '/kollisionen?weg=leitungen')).vorschlag.vorher, k.vorher);
});
test('Radius zuerst prüfen, dann speichern und je Kontakt mit Herkunft lesen', async () => {
  const p = P + 'radius', basis = await stand('radius');
  const neu = { versatz_mm: [2, 0], hoehe_mm: 6, radius_innen_mm: 0.5, basis };
  const b = ok(await s.post(p + '/bauteil/D1/biegen', { ...neu, pruefen: true }));
  assert.ok(b.ok, b.grund); assert.equal(await stand('radius'), basis);
  assert.equal(ok(await s.post(p + '/bauteil/D1/biegen', neu)).aufbau.bauteile[0].biegung.radius_innen_mm, 0.5);
  const e = ok(await s.get(p + '/mechanik?teil=D1'));
  assert.equal(e.beine.length, 2); assert.equal(e.leitungen.length, 0);
  for (const bein of e.beine) { assert.equal(bein.radius_innen_mm, 0.5); assert.ok(bein.radius_herkunft); }
});
test('Messwerte nur mit Grundlage, fehlender Halt bleibt offen, zu schwacher Halt wird gemeldet', async () => {
  const p = P + 'halt/mechanik', basis = await stand('halt');
  const sende = (teil, werte, b = basis) => s.post(p, { teil, werte, basis: b });
  assert.equal((await sende('S1', { draht_min_mm: { wert: 0.4, quelle: 'datenblatt' } })).code, 422);
  assert.equal((await sende('S1', { draht_min_mm: messwert(1), draht_max_mm: messwert(0.7) })).code, 422);
  assert.equal((await sende('L1', { aussen_mm: messwert(0.3), leiter_mm: messwert(1) })).code, 422);
  assert.equal((await sende('L1', { haltekraft_n: { wert: 1, quelle: 'datenblatt', fundstelle: 'Nennwert' } })).code, 422);
  const r = await fetch(s.basis + p, { method: 'POST', headers: { ...fenster(s.basis), 'Content-Type': 'application/json', 'x-engine-aktion': 'probe' },
    body: JSON.stringify({ teil: 'L1', werte: { haltekraft_n: messwert(1) }, basis }) });
  assert.equal(r.status, 422); assert.equal(await stand('halt'), basis);
  const neu = ok(await sende('S1', { haltekraft_min_n: messwert(1) })).aufbau;
  assert.equal((await sende('L1', { haltekraft_n: messwert(2) })).code, 409);
  ok(await sende('L1', { haltekraft_n: messwert(0.7) }, neu.basis));
  const e = ok(await s.get(p + '?teil=S1'));
  assert.equal(e.halt.length, 4);
  for (const h of e.halt) assert.equal(h.punkte.find(v => v.frage === 'halt').status, h.stecker.startsWith('L1') ? 'fehler' : 'offen');
});

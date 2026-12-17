// Teile neben dem Träger (Batterie, Halter, Labornetzteil). Nutzer: „Das Labornetzteil ist im Brett.“ Bis 16.12.2026
// stellte das Einsetzen ein freies Teil fest 40 mm links neben den ersten Träger, ohne seine Größe (das Netzteil ist 150 mm tief), und die Prüfung
// kannte keinen Körper für solche Teile. Geprüft: Körper aus dem Katalog, Kollision mit Trägern, freier Platz beim Einsetzen und beim Auflösen.
// Nur Probe-Aufbauten in einem Temp-Ordner.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-frei-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager'); process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json'); process.env.OHMWERK_BIBLIOTHEK = join(tmp, 'bibliothek');
const O = await import('../werkzeuge/ohmwerk.mjs');
const { kollisionen, aufloesen, anwenden, freierPlatz } = await import('../werkzeuge/kollision.mjs');
const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const S = (id, x, z) => ({ id, typ: 'steckbrett-830', art: 'steckbrett-830', lage: { x, z, drehung: 0 } });
const netzteil = (lage) => ({ id: 'B1', typ: 'labornetzteil', modell: 'spannungsquelle', werte: {}, pins: { '+': 'S1:+a1', '-': 'S1:-a1' }, ...(lage ? { lage } : {}) });
const koerper = (k) => k.kollisionen.filter((x) => x.art === 'koerper').map((x) => `${x.a}|${x.b}`).sort();

// Beleg: Fehlerbild vom 16.12.2026 (Labornetzteil im Steckbrett)
test('Einsetzen stellt das Labornetzteil auf einen freien Platz neben das Brett, nicht hinein', () => {
  const { id } = O.aufbauNeu({ titel: 'Netzteil daneben' });
  const r = O.bauteilEinsetzen(id, { typ: 'labornetzteil', pins: { '+': 'S1:+a1', '-': 'S1:-a1' } });
  const a = r.aufbau, b = a.bauteile.find((q) => q.typ === 'labornetzteil');
  assert.ok(b.lage, 'Lage gesetzt');
  assert.deepEqual(koerper(kollisionen(a, O.katalogLesen())), [], `frei bei ${JSON.stringify(b.lage)}`);
  // Mit der alten festen Lage (40 mm links vom Rand, um 90° gedreht) stünde es im Brett
  const alt = structuredClone(a); alt.bauteile.find((q) => q.typ === 'labornetzteil').lage = { x: -(165.1 / 2) - 40, z: 0, drehung: 90 };
  assert.deepEqual(koerper(kollisionen(alt, O.katalogLesen())), ['B1|S1']);
});

test('Prüfung meldet ein Teil im Träger, Auflösen stellt es daneben; zwei Bretter werden beide umgangen', () => {
  const a = { ohmwerk: 1, traeger: [S('S1', 0, 0), S('S2', 0, 60)], bauteile: [netzteil({ x: 20, y: 0, z: 10, drehung: 0 })], leitungen: [] };
  const k = kollisionen(a, katalog);
  assert.deepEqual(koerper(k), ['B1|S1', 'B1|S2']);
  assert.match(k.kollisionen.find((x) => x.b === 'S1').grund, /B1 steht im Träger S1 .*Modellmaß.*Auflösen schlägt einen freien Platz vor/);
  const v = aufloesen(a, katalog);
  assert.equal(v.aenderungen.length, 1); assert.ok(v.aenderungen[0].lage_neu && !v.aenderungen[0].pins_neu);
  const nach = anwenden(a, v);
  assert.deepEqual(koerper(kollisionen(nach, katalog)), []);
  assert.deepEqual(nach.bauteile[0].pins, a.bauteile[0].pins, 'Zuleitungen bleiben in ihren Löchern');
  // freierPlatz hält Abstand zu beiden Brettern und zu einem zweiten freien Teil
  const zwei = { ...nach, bauteile: [...nach.bauteile, { id: 'B2', typ: 'batterie-9v', modell: 'spannungsquelle', werte: {}, pins: { '+': 'S2:+a5', '-': 'S2:-a5' } }] };
  const l = freierPlatz(zwei, katalog, zwei.bauteile[1]); assert.ok(l);
  zwei.bauteile[1].lage = l; assert.deepEqual(koerper(kollisionen(zwei, katalog)), []);
});

test('3D-Körper und Prüfung nutzen dieselben Maße aus dem Katalog', async () => {
  await import('./three-in-node.mjs');
  const { bauteilKoerper } = await import('../public/ohm/teile3d.js');
  const e = katalog.bauteile.find((b) => b.typ === 'labornetzteil');
  const g = bauteilKoerper(netzteil({ x: 0, y: 0, z: 0, drehung: 0 }), e, { '+': null, '-': null }, { text: () => null, zahl: () => null, zustand: () => null });
  const box = g.children.find((o) => o.geometry?.type === 'BoxGeometry').geometry.parameters;
  assert.deepEqual([box.width, box.height, box.depth], [e.koerper.laenge, e.koerper.hoehe, e.koerper.breite]);
});

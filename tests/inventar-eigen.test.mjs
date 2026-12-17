// Eigenes Inventar (Auftrag: „Optionales eigenes Inventar. Keine Pflichtverbindung zur Projektverwaltung“). Bis 16.12.2026 kannte Ohmwerk nur
// das Inventar einer angebundenen Projektverwaltung; ohne sie gab es keinen Bestand. Jetzt ist "eigen" die Vorgabe: eine Datei im
// Datenordner (<Bibliothek>/inventar.json), gepflegt in der Bibliothek (Mein Inventar) oder mit inventar_eintragen. Geprüft ohne Server, nur Temp-Ordner.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-inventar-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const EIN = join(tmp, 'einstellungen.json'), BIB = join(tmp, 'bibliothek');
Object.assign(process.env, { ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'beispiele'), OHMWERK_EINSTELLUNGEN: EIN, OHMWERK_BIBLIOTHEK: BIB });
const O = await import('../werkzeuge/ohmwerk.mjs');
const { einstellungen } = await import('../werkzeuge/ohm/einstellungen.mjs');
const setze = (x) => (x === null ? rmSync(EIN, { force: true }) : writeFileSync(EIN, JSON.stringify(x)));

// Beleg: werkzeuge/ohm/einstellungen.mjs (Vorgabe ohne Datei), einstellungen.beispiel.json
test('Einstellung: ohne Datei das eigene Inventar, extern oder aus nur auf Wunsch', () => {
  setze(null); assert.equal(einstellungen().inventar.art, 'eigen');
  setze({ inventar: { art: 'extern' } }); assert.equal(einstellungen().inventar.art, 'extern');
  setze({ inventar: { art: 'aus' } }); assert.equal(einstellungen().inventar.art, 'aus');
  setze({ inventar: { art: 'irgendwas' } }); assert.equal(einstellungen().inventar.art, 'eigen');
  assert.equal(JSON.parse(readFileSync(new URL('../einstellungen.beispiel.json', import.meta.url), 'utf8')).inventar.art, 'eigen');
});

test('Leer: kein Inventar, Aufbauten nicht auf einen Bestand beschränkt', async () => {
  setze(null); assert.deepEqual(O.eigenesInventarLesen(), []); assert.equal(await O.inventarLesen(), null);
});

test('Eintragen, ändern, entfernen: Datei im Datenordner, Eingaben geprüft', async () => {
  setze(null);
  const a = O.inventarTeilSetzen({ name: 'Widerstand 220 Ω, 0,25 W', menge: '48', ort: 'Kiste A', typ: 'widerstand-0207' });
  assert.equal(a.neu, true); assert.equal(a.teil.menge, 48); assert.equal(a.teil.einheit, 'Stück'); assert.equal(a.teil.typ, 'widerstand-0207');
  const b = O.inventarTeilSetzen({ name: 'Steckbrücken, gemischt', menge: '', einheit: 'Beutel' }); assert.equal(b.teil.menge, null, 'leer heißt nicht gezählt');
  const d = JSON.parse(readFileSync(join(BIB, 'inventar.json'), 'utf8')); assert.equal(d.ohmwerk_inventar, 1); assert.equal(d.teile.length, 2);
  const c = O.inventarTeilSetzen({ id: a.teil.id, menge: '45,5' }); assert.equal(c.neu, false); assert.equal(c.teil.menge, 45.5); assert.equal(c.teil.name, 'Widerstand 220 Ω, 0,25 W', 'Rest bleibt');
  for (const [x, muster] of [[{ name: '' }, /name/], [{ name: 'x', menge: -1 }, /menge/], [{ name: 'x', menge: 'viel' }, /menge/], [{ name: 'x', typ: 'gibt-es-nicht' }, /typ/], [{ name: 'x'.repeat(121) }, /name/]])
    assert.throws(() => O.inventarTeilSetzen(x), muster);
  assert.throws(() => O.inventarTeilSetzen({ id: 'i-fehlt', menge: 1 }), /Kein Teil/);
  assert.equal(O.inventarTeilEntfernen(b.teil.id).entfernt.name, 'Steckbrücken, gemischt'); assert.throws(() => O.inventarTeilEntfernen(b.teil.id), /Kein Teil/);
  assert.equal(O.eigenesInventarLesen().length, 1);
});

// Beleg: werkzeuge/ohmwerk.mjs zuordnen (Teil mit Typ genau zu diesem Typ)
test('Bestand: Teil mit Typ gehört genau zu seinem Typ, Menge als Text, Zuordnung für Bibliothek und Agent', async () => {
  setze(null);
  O.inventarTeilSetzen({ name: 'LED rot aus der Grabbelkiste', menge: 25, typ: 'led-5mm-rot' });
  const i = await O.inventarLesen(); assert.equal(i.art, 'eigen');
  assert.deepEqual(i.zuordnung['led-5mm-rot'].map((x) => x.name), ['LED rot aus der Grabbelkiste']);
  assert.deepEqual(i.zuordnung['led-5mm-gruen'], [], 'nicht beim grünen Typ');
  assert.equal(i.zuordnung['widerstand-0207'][0].menge_text, '45,5 Stück');
});

// Beleg: Eine externe Projektverwaltung wird nur gelesen; Ohmwerk schreibt dort nie
test('Mit externer Projektverwaltung oder aus: das eigene Inventar ist nicht aktiv, nichts wird geschrieben', () => {
  for (const art of ['extern', 'aus']) {
    setze({ inventar: { art } }); const vorher = readFileSync(join(BIB, 'inventar.json'), 'utf8');
    assert.throws(() => O.inventarTeilSetzen({ name: 'Neu', menge: 1 }), /nicht eingeschaltet/); assert.equal(readFileSync(join(BIB, 'inventar.json'), 'utf8'), vorher);
  }
  setze(null); assert.ok(existsSync(join(BIB, 'inventar.json')));
});

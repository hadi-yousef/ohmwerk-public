// Eigene Bauteiltypen: ein verlässlicher Weg für neue Typen ohne Änderung am Programm. Vorher änderte der App-Chat dafür
// bauteile/katalog.json und kopierte den Katalog in die installierte App (Signatur gebrochen, 16.12.2026 02:31). Jetzt: Bibliothek im Datenordner,
// Werkzeug bauteiltyp_anlegen, Prüfung der Form und Pflicht zur Fundstelle. Geprüft ohne Server (werkzeuge/ohmwerk.mjs) in einem Temp-Ordner.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-typen-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
process.env.OHMWERK_BIBLIOTHEK = join(tmp, 'bibliothek');
const O = await import('../werkzeuge/ohmwerk.mjs');
const katalogDatei = new URL('../bauteile/katalog.json', import.meta.url);
const TFT = { typ: 'eigen-tft-st7789', name: 'TFT 1,3″ ST7789', kategorie: 'Module', pins: ['GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'BLK'].map((n, i) => ({ name: n, dx: i, dz: 0 })),
  quelle: { was: 'Stifte', fundstelle: 'Aufdruck des eigenen Moduls, nachgebaut für die Prüfung' } };

// Beleg: (neue Typen ohne Projektänderung im App-Chat)
test('Ein eigener Typ landet in der Bibliothek im Datenordner, nicht im Programm, und ist sofort im Katalog', () => {
  const vorher = statSync(katalogDatei).mtimeMs;
  const r = O.typAnlegen(TFT);
  assert.equal(r.typ.typ, 'eigen-tft-st7789'); assert.ok(existsSync(join(tmp, 'bibliothek', 'typen.json')));
  assert.equal(statSync(katalogDatei).mtimeMs, vorher, 'bauteile/katalog.json bleibt unberührt');
  const e = O.katalogLesen().bauteile.find((b) => b.typ === 'eigen-tft-st7789');
  assert.ok(e?.eigen, 'im Katalog, als eigen markiert'); assert.equal(e.modell, 'verbinder'); assert.equal(e.pins.length, 7);
  const { id } = O.aufbauNeu({ titel: 'Mit eigenem Typ' });
  const a = O.bauteilEinsetzen(id, { typ: 'eigen-tft-st7789', anker: 'S1:a10' });
  assert.ok((a.aufbau ?? a).bauteile?.some((b) => b.typ === 'eigen-tft-st7789'), 'in der Werkbank einsetzbar');
});

// Beleg: (nichts erfinden, kein Überschreiben eingebauter Typen)
test('Prüfung: Fundstelle Pflicht, keine eingebaute Kennung, Stifte im Raster, doppeltes nur mit ersetzen', () => {
  assert.throws(() => O.typAnlegen({ ...TFT, typ: 'eigen-ohne', quelle: { fundstelle: '' } }), /Fundstelle|fundstelle/);
  assert.throws(() => O.typAnlegen({ ...TFT, typ: 'esp32-s3-devkitc-1' }), /eingebauter Typ/);
  assert.throws(() => O.typAnlegen({ ...TFT, typ: 'eigen-x', pins: [{ name: 'A', dx: 0.5, dz: 0 }] }), /Rasterschritte/);
  assert.throws(() => O.typAnlegen({ ...TFT, typ: 'eigen-y', pins: [{ name: 'A', dx: 1, dz: 0 }] }), /dx 0, dz 0/);
  assert.throws(() => O.typAnlegen({ ...TFT, typ: 'eigen-z', pins: [{ name: 'A', dx: 0, dz: 0 }, { name: 'A', dx: 1, dz: 0 }] }), /doppelt/);
  assert.throws(() => O.typAnlegen(TFT), (e) => e.code === 409);
  assert.equal(O.typAnlegen({ ...TFT, name: 'TFT 1,3″ ST7789 (neu)' }, { ersetzen: true }).ersetzt, true);
  const d = JSON.parse(readFileSync(join(tmp, 'bibliothek', 'typen.json'), 'utf8'));
  assert.equal(d.typen.length, 1); assert.equal(d.typen[0].name, 'TFT 1,3″ ST7789 (neu)');
});

// Bilder der Aufbauten als echte PNG-Dateien. Befund vom 16.12.2026: bild.png und export/bild-….png im Lager waren Text
// ({"type":"Buffer","data":[…]}), weil der Schreiber in werkzeuge/ohmwerk.mjs alles außer Text als JSON ablegte. Geprüft werden: neue Bilder sind
// Bytes (Vorschau und Export), alte Text-Bilder werden beim Lesen der Liste verlustfrei repariert, anderes bleibt unberührt.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-bilder-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
const O = await import('../werkzeuge/ohmwerk.mjs');

// Kleinstes gültiges PNG (1 × 1 Pixel), Bytes fest im Test
const PNG = Buffer.from(['iVBORw0KGgoAAAANSUhEUgAA', 'AAEAAAABCAYAAAAfFcSJAAAA', 'DUlEQVR4nGNgYPhfDwAChwGA', '60e6kgAAAABJRU5ErkJggg=='].join(''), 'base64');
const istPng = (p) => readFileSync(p).readUInt32BE(0) === 0x89504e47;

// Beleg: (Befund „Lagerbilder als Text gespeichert“)
test('Vorschau und Bild werden als PNG-Bytes gespeichert, nicht als JSON', () => {
  const id = O.aufbauNeu({ titel: 'Bilder' }).id, ordner = join(process.env.ENGINE_LAGER_ORDNER, id);
  const daten = `data:image/png;base64,${PNG.toString('base64')}`;
  O.vorschauSpeichern(id, daten);
  assert.ok(istPng(join(ordner, 'bild.png')), 'bild.png ist ein PNG');
  assert.deepEqual(readFileSync(join(ordner, 'bild.png')), PNG, 'Bytes unverändert');
  assert.equal(JSON.parse(readFileSync(join(ordner, 'eintrag.json'), 'utf8')).bild, 'bild.png', 'der Eintrag zeigt das Bild');
  const vorher = JSON.parse(readFileSync(join(ordner, 'eintrag.json'), 'utf8')).geaendert;
  O.vorschauSpeichern(id, daten);
  assert.equal(JSON.parse(readFileSync(join(ordner, 'eintrag.json'), 'utf8')).geaendert, vorher, 'Vorschau ändert die Änderungszeit nicht');
  const { datei } = O.bildSpeichern(id, daten);
  assert.ok(istPng(join(ordner, datei)), 'Export ist ein PNG');
  assert.throws(() => O.vorschauSpeichern(id, 'data:text/plain;base64,AAAA'), /PNG oder JPEG/);
});

// Beleg: (Reparatur der alten Dateien, Gegenprobe: fremder Text bleibt)
test('Alte Text-Bilder werden beim Lesen der Liste verlustfrei zu PNG, anderes bleibt unberührt', () => {
  const ordner = join(process.env.ENGINE_LAGER_ORDNER, O.aufbauNeu({ titel: 'Alt' }).id);
  const alt = JSON.stringify(PNG, null, 1) + '\n';   // genau so legte der alte Schreiber Bilder ab
  writeFileSync(join(ordner, 'bild.png'), alt);
  const exp = join(ordner, 'export'); writeFileSync(join(ordner, 'leer.txt'), 'x');
  mkdirSync(exp, { recursive: true }); writeFileSync(join(exp, 'bild-1.png'), alt); writeFileSync(join(exp, 'notiz.png'), '{"type":"Buffer","data":[1,2,3]}');   // kein PNG-Inhalt
  const reparierte = O.textBilderReparieren(ordner);
  assert.equal(reparierte.length, 2, 'bild.png und export/bild-1.png');
  assert.deepEqual(readFileSync(join(ordner, 'bild.png')), PNG);
  assert.deepEqual(readFileSync(join(exp, 'bild-1.png')), PNG);
  assert.equal(readFileSync(join(exp, 'notiz.png'), 'utf8'), '{"type":"Buffer","data":[1,2,3]}', 'ohne PNG-Kopf bleibt die Datei, wie sie ist');
  assert.equal(O.textBilderReparieren(ordner).length, 0, 'zweiter Lauf findet nichts mehr');
  assert.ok(existsSync(join(ordner, 'leer.txt')));
});

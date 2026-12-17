// 3D-Modelle übernehmen (werkzeuge/modelle.mjs) und lesen (werkzeuge/bestand.mjs): Kopie statt Verweis, Format von Ohmwerk,
// nichts doppelt in der Liste, nie überschreiben, Auffrischen über den Papierkorb. Mit einer erfundenen Modellsammlung in einem Temp-Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'modelle-')), ce = join(tmp, 'ce'), assets = join(tmp, 'assets'), korb = join(tmp, 'korb');
Object.assign(process.env, { ENGINE_ASSETS_ORDNER: assets, ENGINE_PAPIERKORB: korb, ENGINE_BEISPIELE_ORDNER: join(tmp, 'beispiele') });
const { uebernehmen } = await import('../werkzeuge/modelle.mjs');
const { assetsLesen } = await import('../werkzeuge/bestand.mjs');
const legeAn = (p, t = 'x') => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };

// Erfundene Modellsammlung: Einträge als Module (package.json mit "type": "module" wie dort), fertige Dateien unter ausgabe/3d/assets/<id>/
const B = join(ce, '3d', 'blender', 'bauteile'), D = join(ce, 'ausgabe', '3d', 'assets', 'led');
legeAn(join(ce, 'package.json'), '{ "type": "module" }');
legeAn(join(B, 'led.asset.js'), `export default { id: 'led', name: 'LED', unter: 'Leuchtdiode', kurz: '2 Fassungen', art: 'Elektronik', beschreibung: 'Erfundene LED.',
  skript: 'led.py', blend: 'led.blend', katalogbild: 'vorschau/katalog.png', clip: 'Demo.mp4', verwendet: ['film-x'], masse: [['Höhe', '8,6 mm']], code: "from bauteile import led",
  fassungen: [{ id: 'rot', name: 'Rot', glb: 'led_rot.glb', farbe: '#b80410' }, { id: 'gruen', name: 'Grün', glb: 'led_gruen.glb' }],
  buehne: { stehhoehe: 0.027, drehung: 0, ort: [0.1, -0.1, 0.1], ziel: [0, 0, 0.01], brennweite: 70 }, marken: [{ anker: 'A', text: 'Anode', seite: 'rechts' }],
  bedienung: [{ art: 'farbe', name: 'Leuchten', setze: (h, f) => f }] };`);
legeAn(join(B, 'figur.asset.js'), "export default { id: 'figur', name: 'Figur', art: 'Figuren', fassungen: [{ id: 'a', name: 'A', glb: 'figur.glb' }] };");
legeAn(join(B, 'ungebaut.asset.js'), "export default { id: 'ungebaut', name: 'Ungebaut', art: 'Elektronik', fassungen: [{ id: 'a', name: 'A', glb: 'u.glb' }] };");
legeAn(join(B, 'kaputt.asset.js'), 'export default { id: ');
legeAn(join(B, '_vorlage.asset.js'), "export default { id: 'mein-teil', art: 'Elektronik' };");
for (const [f, t] of [['led_rot.glb', 'glTF rot'], ['led_gruen.glb', 'glTF grün'], ['led.blend', 'blend'], ['Demo.mp4', 'mp4'], ['pruefung.json', '{"gruen":true}'], ['blender_assets.cats.txt', 'VERSION 1'],
  ['vorschau/katalog.png', 'png katalog'], ['vorschau/schraeg.png', 'png schräg'], ['vorschau/asset_rot.png', 'png rot'], ['vorschau/notiz.txt', 'notiz'], ['fotos/a.jpg', 'jpg']]) legeAn(join(D, f), t);
symlinkSync(join(D, 'pruefung.json'), join(D, 'verweis.json'));   // Verknüpfung in der Quelle: im Ziel muss eine echte Datei liegen
legeAn(join(ce, 'ausgabe', '3d', 'assets', 'figur', 'figur.glb'), 'glTF figur');
const alt = new Date('2026-12-01T10:00:00Z'); utimesSync(join(D, 'led.blend'), alt, alt);
const Z = join(assets, 'Elektronik', 'led');
test.after(() => rmSync(tmp, { recursive: true, force: true }));

test('Probe: zeigt den Plan und schreibt nichts', async () => {
  const r = await uebernehmen({ von: ce, probe: true }), led = r.modelle.find((m) => m.id === 'led');
  assert.equal(led.status, 'würde kopiert'); assert.equal(led.fassungen, 2); assert.ok(led.bytes > 0);
  assert.ok(!existsSync(assets), 'kein Ordner angelegt');
});

test('Übernahme: echte Kopie im Format von Ohmwerk, ohne Verweis zurück', async () => {
  const r = await uebernehmen({ von: ce }), s = (id) => r.modelle.find((m) => m.id === id || m.datei === id)?.status;
  assert.equal(s('led'), 'kopiert'); assert.equal(s('ungebaut'), 'fehler', 'ohne fertige Dateien'); assert.equal(s('kaputt.asset.js'), 'fehler', 'unlesbarer Eintrag');
  assert.equal(s('figur'), undefined, 'andere Art bleibt draußen'); assert.equal(s('mein-teil'), undefined, 'die Vorlage zählt nicht');
  const da = readdirSync(Z).sort();
  assert.deepEqual(da, ['Demo.mp4', 'blender_assets.cats.txt', 'fotos', 'led.asset.js', 'led.blend', 'led_gruen.glb', 'led_rot.asset.json', 'led_rot.glb',
    'led_rot.vorschau-asset_rot.png', 'led_rot.vorschau-schraeg.png', 'led_rot.vorschau.png', 'pruefung.json', 'verweis.json', 'vorschau'].sort());
  assert.equal(readFileSync(join(Z, 'led_rot.vorschau.png'), 'utf8'), 'png katalog', 'das Katalogbild wird zum Vorschaubild');
  assert.equal(readFileSync(join(Z, 'vorschau', 'notiz.txt'), 'utf8'), 'notiz', 'was kein Bild ist, bleibt im Ordner vorschau');
  assert.ok(!lstatSync(join(Z, 'verweis.json')).isSymbolicLink(), 'keine Verknüpfung im Ziel'); assert.equal(readFileSync(join(Z, 'verweis.json'), 'utf8'), '{"gruen":true}');
  assert.equal(Math.round(statSync(join(Z, 'led.blend')).mtimeMs / 1000), Math.round(alt.getTime() / 1000), 'Zeitstempel wie die Quelle');
  const roh = readFileSync(join(Z, 'led_rot.asset.json'), 'utf8'), e = JSON.parse(roh);
  assert.ok(!roh.includes(ce) && !roh.includes(tmp), 'kein Pfad der Quelle im Eintrag');
  assert.deepEqual(e.fassungen, [{ id: 'rot', name: 'Rot', datei: 'led_rot.glb', farbe: '#b80410' }, { id: 'gruen', name: 'Grün', datei: 'led_gruen.glb' }]);
  assert.equal(e.blend, 'led.blend'); assert.equal(e.clip, 'Demo.mp4'); assert.deepEqual(e.verwendet, []); assert.equal(e.art, 'Elektronik');
  assert.deepEqual([...e.beiwerk].sort(), ['blender_assets.cats.txt', 'fotos', 'led.asset.js', 'pruefung.json', 'verweis.json', 'vorschau'].sort());
  for (const k of ['code', 'skript', 'bedienung', 'katalogbild']) assert.equal(e[k], undefined, `${k} gehört zur Modellsammlung`);
  assert.match(e.herkunft, /Modellsammlung.*„led“/);
  assert.ok(!readdirSync(join(assets, 'Elektronik')).some((n) => n.startsWith('.')), 'kein Rest der Teilkopie');
  writeFileSync(join(D, 'led_rot.glb'), 'glTF rot, später geändert');
  assert.equal(readFileSync(join(Z, 'led_rot.glb'), 'utf8'), 'glTF rot', 'eine Änderung der Quelle kommt nicht an: eigene Datei, kein Verweis');
});

test('Assets-Liste: ein Modell je Eintrag, Fassungen und Beiwerk nicht doppelt', () => {
  const A = assetsLesen().filter((a) => !a.beispiel), led = A.filter((a) => a.ordner === 'Elektronik/led');
  assert.deepEqual(led.map((a) => a.id), ['e/Elektronik/led/led_rot.glb'], 'Fassung, .blend, Clip, Fotos, Prüfdatei und .asset.js stehen nicht einzeln da');
  const e = led[0].eintrag;
  assert.deepEqual(e.fassungen.map((f) => `${f.id}=${f.name}`), ['rot=Rot', 'gruen=Grün'], 'die erste Fassung behält Kennung und Namen aus dem Eintrag');
  assert.equal(e.clip, 'Demo.mp4'); assert.equal(e.kurz, '2 Fassungen'); assert.match(e.herkunft, /Modellsammlung/); assert.equal(e.privat, false);
  assert.deepEqual(led[0].bilder.map((b) => b.titel), ['Katalogbild', 'asset_rot', 'schraeg']);
  assert.deepEqual(led[0].dateien.map((d) => d.name), ['led_rot.glb', 'led_gruen.glb', 'led.blend', 'Demo.mp4']);
  // Allgemein: Nur was ein Eintrag mit vorhandenem Modell nennt, verschwindet; ein Modell mit eigenem Eintrag bleibt sichtbar
  legeAn(join(assets, 'Teile', 'Halter.glb'), 'g'); legeAn(join(assets, 'Teile', 'Halter kurz.glb'), 'g'); legeAn(join(assets, 'Teile', 'Halter.blend'), 'b');
  legeAn(join(assets, 'Teile', 'Halter.asset.json'), JSON.stringify({ name: 'Halter', fassungen: [{ id: 'kurz', name: 'Kurz', datei: 'Halter kurz.glb' }, { id: 'rad', name: 'Rad', datei: 'Rad.glb' }], blend: 'Halter.blend' }));
  legeAn(join(assets, 'Teile', 'Rad.glb'), 'g'); legeAn(join(assets, 'Teile', 'Rad.asset.json'), JSON.stringify({ name: 'Rad' }));
  legeAn(join(assets, 'Teile', 'Weg.asset.json'), JSON.stringify({ name: 'Weg', beiwerk: ['Lose.stl'] })); legeAn(join(assets, 'Teile', 'Lose.stl'), 's');
  const T = assetsLesen().filter((a) => a.ordner === 'Teile').map((a) => a.datei).sort();
  assert.deepEqual(T, ['Halter.glb', 'Lose.stl', 'Rad.glb'], 'Fassung und .blend des Halters fehlen, Rad hat einen eigenen Eintrag, ein Eintrag ohne Modell versteckt nichts');
});

test('Zweiter Lauf überschreibt nie; Auffrischen legt das Alte in den Papierkorb', async () => {
  writeFileSync(join(Z, 'led.blend'), 'in Ohmwerk bearbeitet');
  const r = await uebernehmen({ von: ce, nur: ['led'] });
  assert.equal(r.modelle.find((m) => m.id === 'led').status, 'da');
  assert.equal(readFileSync(join(Z, 'led.blend'), 'utf8'), 'in Ohmwerk bearbeitet', 'nichts überschrieben');
  const f = await uebernehmen({ von: ce, nur: ['led'], auffrischen: true }), led = f.modelle.find((m) => m.id === 'led');
  assert.equal(led.status, 'aufgefrischt'); assert.equal(readFileSync(join(Z, 'led_rot.glb'), 'utf8'), 'glTF rot, später geändert', 'neu aus der Quelle');
  assert.equal(readFileSync(join(led.papierkorb, 'led.blend'), 'utf8'), 'in Ohmwerk bearbeitet', 'die alte Fassung liegt im Papierkorb');
  assert.ok(led.papierkorb.startsWith(korb));
});

test('Befehlszeile: Hilfe, fehlende Quelle, falscher Ordner', () => {
  const lauf = (...a) => spawnSync(process.execPath, [join(wurzel, 'werkzeuge', 'modelle.mjs'), ...a], { encoding: 'utf8', env: process.env });
  const h = lauf(); assert.equal(h.status, 0); assert.match(h.stdout, /uebernehmen --von/);
  const o = lauf('uebernehmen'); assert.equal(o.status, 1); assert.match(o.stderr, /--von fehlt/);
  const x = lauf('uebernehmen', '--von', tmp); assert.equal(x.status, 1); assert.match(x.stderr, /kein Ordner einer Modellsammlung/);
  const j = lauf('uebernehmen', '--von', ce, '--nur', 'led', '--probe', '--json'); assert.equal(j.status, 0, 'nur led: kein Fehler der anderen Einträge zählt');
  assert.deepEqual(JSON.parse(j.stdout).modelle.filter((m) => m.id).map((m) => `${m.id}=${m.status}`), ['led=da']);
  const p = lauf('uebernehmen', '--von', ce, '--nur', 'led', '--auffrischen', '--probe', '--json'); assert.equal(JSON.parse(p.stdout).modelle.find((m) => m.id === 'led').status, 'würde aufgefrischt');
  const n = lauf('uebernehmen', '--von', ce, '--nur', 'gibt-es-nicht,figur', '--probe', '--json'), g = Object.fromEntries(JSON.parse(n.stdout).modelle.map((m) => [m.id, m.grund]));
  assert.equal(n.status, 1); assert.match(g['gibt-es-nicht'], /nicht gefunden \(unlesbar: kaputt\.asset\.js\)/); assert.match(g.figur, /Art „Figuren“ ist nicht dabei/);
});

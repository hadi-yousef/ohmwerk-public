// Lager und Assets der Referenz-Engine (werkzeuge/bestand.mjs, Schnittstellen in server.mjs): lesen, anlegen, öffnen, Grenzen.
// Läuft mit eigenen Temp-Ordnern und ENGINE_NICHT_OEFFNEN=1: Es öffnet sich kein Programm, nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probenServerStarten } from './server-ende.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { SCHLUESSEL, fenster } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'bestand-')), lager = join(tmp, 'lager'), assets = join(tmp, 'assets'), beispiele = join(tmp, 'beispiele');
Object.assign(process.env, { ENGINE_LAGER_ORDNER: lager, ENGINE_ASSETS_ORDNER: assets, ENGINE_BEISPIELE_ORDNER: beispiele, ENGINE_NICHT_OEFFNEN: '1' });
const { lagerLesen, lagerNeu, lagerOrt, assetsLesen, assetPfad } = await import('../werkzeuge/bestand.mjs');
const legeAn = (p, t = 'x') => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };

// Ein Beispiel und ein eigener Eintrag mit demselben Namen: der eigene gewinnt
legeAn(join(beispiele, 'lager', 'probe', 'eintrag.json'), JSON.stringify({ titel: 'Beispiel', gruppe: 'fertig', bild: 'bild.svg', geaendert: '2026-11-01T10:00:00Z' }));
legeAn(join(beispiele, 'lager', 'probe', 'bild.svg'), '<svg/>');
legeAn(join(beispiele, 'lager', 'alt', 'eintrag.json'), JSON.stringify({ titel: 'Altes Beispiel', gruppe: 'quatsch', bild: '../../geheim.txt', datei: '../weg.txt', schritte: [{ name: 'A', ok: true }, { name: 'B' }], geaendert: '2026-10-01T10:00:00Z' }));
legeAn(join(beispiele, 'lager', 'kaputt', 'eintrag.json'), '{ kein json');
legeAn(join(lager, 'probe', 'eintrag.json'), JSON.stringify({ titel: 'Eigener', art: 'Messung', zahl: 3, einheit: 'Läufe', datei: 'werte.csv', geaendert: '2026-11-09T10:00:00Z' }));
legeAn(join(lager, 'probe', 'werte.csv'), 'a;b\n1;2\n');
// Assets: Endung bestimmt die Art, Vorschaubild eines 3D-Modells gehört zum Modell, Versteckte und Unbekannte fehlen
for (const f of ['Bilder/a.png', '3D/teil.stl', '3D/teil.vorschau.svg', 'Klang/ton.wav', 'tief/x/y/z/w/zu-tief.png', '.versteckt.png', 'notiz.xyz', 'Doku/plan.pdf']) legeAn(join(assets, f));
legeAn(join(beispiele, 'assets', 'Bilder', 'b.svg'), '<svg/>');

test('Lager: Einträge, Reihenfolge, Grenzen', () => {
  const l = lagerLesen();
  assert.deepEqual(l.map((x) => x.id), ['probe', 'alt'], 'kaputtes JSON fehlt, der eigene Eintrag verdrängt das gleichnamige Beispiel, neuester zuerst');
  const [eigen, alt] = l;
  assert.equal(eigen.titel, 'Eigener'); assert.equal(eigen.beispiel, false); assert.equal(eigen.gruppe, 'arbeit'); assert.equal(eigen.datei, 'werte.csv'); assert.equal(eigen.zahl, 3);
  assert.equal(alt.beispiel, true); assert.equal(alt.gruppe, 'arbeit', 'unbekannte Gruppe wird „In Arbeit“');
  assert.equal(alt.bild, null, 'Bild außerhalb des Eintrags wird nicht gezeigt'); assert.equal(alt.datei, null, 'Datei außerhalb des Eintrags wird nicht geöffnet');
  assert.deepEqual(alt.schritte.map((s) => s.ok), [true, false]);
  assert.equal(lagerOrt('../probe'), null); assert.equal(lagerOrt('.'), null); assert.equal(lagerOrt('gibtsnicht'), null);
  assert.ok(lagerOrt('probe').datei.endsWith(join('probe', 'werte.csv')));
});

test('Lager: neuer Eintrag mit eigener Kennung, nie in den Beispielen', () => {
  const a = lagerNeu({ titel: '  Lüfter größer: Maß 120 mm  ', art: 'Messung', beschreibung: 'Probe' });
  assert.equal(a.id, 'luefter-groesser-mass-120-mm'); assert.equal(a.gruppe, 'arbeit'); assert.equal(a.titel, 'Lüfter größer: Maß 120 mm');
  assert.equal(lagerNeu({ titel: 'Lüfter größer: Maß 120 mm' }).id, 'luefter-groesser-mass-120-mm-2');
  assert.equal(lagerNeu({ titel: 'Alt' }).id, 'alt-2', 'Name eines Beispiels wird nicht belegt');
  assert.ok(JSON.parse(readFileSync(join(lager, a.id, 'eintrag.json'), 'utf8')).geaendert);
  assert.throws(() => lagerNeu({ titel: '   ' }), /Titel/);
});

test('Assets: Arten, Vorschau, Kennungen, Grenzen', () => {
  const a = assetsLesen(), id = (x) => a.find((y) => y.id === x);
  assert.deepEqual(a.map((x) => x.id).sort(), ['b/Bilder/b.svg', 'e/3D/teil.stl', 'e/Bilder/a.png', 'e/Doku/plan.pdf', 'e/Klang/ton.wav'].sort());
  assert.equal(id('e/3D/teil.stl').art, '3d'); assert.equal(id('e/3D/teil.stl').vorschau, '/datei/assets/e/3D/teil.vorschau.svg');
  assert.equal(id('e/Klang/ton.wav').art, 'klang'); assert.equal(id('e/Doku/plan.pdf').art, 'dokumente'); assert.equal(id('b/Bilder/b.svg').beispiel, true);
  assert.ok(assetPfad('e/3D/teil.stl')); assert.equal(assetPfad('e/../lager/probe/eintrag.json'), null); assert.equal(assetPfad('x/Bilder/a.png'), null); assert.equal(assetPfad('e/Bilder'), null, 'Ordner sind keine Assets');
});

test('Schnittstellen: lesen, anlegen, öffnen, nur von der eigenen Seite', async () => {
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c') } });
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const post = (p, o, kopf = {}) => fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json', ...kopf }, body: JSON.stringify(o ?? {}) });
    const l = await (await fetch(`${basis}/api/app/lager`)).json();
    assert.ok(l.eintraege.some((x) => x.id === 'probe')); assert.equal(typeof l.zahl, 'string');
    const neu = await post('/api/app/lager/neu', { titel: 'Über die Schnittstelle' }); assert.equal(neu.status, 200);
    assert.equal((await neu.json()).eintrag.id, 'ueber-die-schnittstelle');
    assert.equal((await post('/api/app/lager/neu', { titel: '' })).status, 400);
    assert.equal((await post('/api/app/lager/neu', { titel: 'fremd' }, { Origin: 'https://fremd.example' })).status, 403);
    const o = await post('/api/app/lager/probe/oeffnen'); assert.equal(o.status, 200); assert.equal((await o.json()).art, 'datei');
    assert.equal((await post('/api/app/lager/ueber-die-schnittstelle/oeffnen')).status, 200, 'ohne Hauptdatei öffnet der Ordner');
    assert.equal((await post('/api/app/lager/gibtsnicht/finder')).status, 404);
    assert.equal((await post('/api/app/lager/probe/finder', {}, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await fetch(`${basis}/datei/lager/probe/werte.csv`)).status, 200);
    assert.equal((await fetch(`${basis}/datei/lager/probe/..%2F..%2Fassets%2FBilder%2Fa.png`)).status, 404);
    const a = await (await fetch(`${basis}/api/app/assets`)).json();
    assert.equal(a.kategorien.length, 5); assert.ok(a.assets.some((x) => x.id === 'e/Bilder/a.png'));
    assert.equal((await post('/api/app/assets/oeffnen', { id: 'e/Bilder/a.png' })).status, 200);
    assert.equal((await post('/api/app/assets/finder', { id: 'e/../../x' })).status, 404);
    assert.equal((await post('/api/app/assets/finder', {})).status, 200, 'ohne Kennung: der Assets-Ordner');
    assert.equal((await post('/api/app/assets/oeffnen', { id: 'e/Bilder/a.png' }, { Origin: 'https://fremd.example' })).status, 403);
    assert.equal((await fetch(`${basis}/datei/assets/e/Bilder/a.png`)).status, 200);
    assert.equal((await fetch(`${basis}/datei/assets/q/Bilder/a.png`)).status, 404);
  } finally { await beenden(); }
});

test.after(() => rmSync(tmp, { recursive: true, force: true }));

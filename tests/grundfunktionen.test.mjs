// Einstellungen und die Wege dazu im Server. Mit den erfundenen Beispielen aus beispiele/ (Referenz-Engine) oder tests/beispiele/ (neue Engine; nur gelesen) und eigenen Temp-Ordnern für alles Geschriebene.
// ENGINE_NICHT_OEFFNEN=1: kein Programm startet, Blender wird nur gefunden, nicht geöffnet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probenServerStarten } from './server-ende.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
// Beispiele: die Referenz-Engine hat sie oben in beispiele/, eine neue Engine verschiebt sie nach tests/beispiele/
import { beispiele } from './engine-teile.mjs';
import { SCHLUESSEL, fenster } from './fenster-kopf.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'grund-')), lernen = join(tmp, 'lernen'), korb = join(tmp, 'korb'), aufbauten = join(tmp, 'aufbauten'), assets = join(tmp, 'assets');
Object.assign(process.env, { ENGINE_LERNEN_ORDNER: lernen, ENGINE_PAPIERKORB: korb, ENGINE_AUFBAU_ORDNER: aufbauten, ENGINE_ASSETS_ORDNER: assets, ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_NICHT_OEFFNEN: '1',
  ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json') });   // Konten des Agent-Chats: nicht die echten aus T3
delete process.env.ENGINE_CLAUDE_KONTO;
process.env.ENGINE_BEISPIELE_ORDNER = beispiele; // der gestartete Server erbt es
const L = await import('../werkzeuge/lernen.mjs');
const AB = await import('../werkzeuge/aufbau.mjs');
const { stlLesen } = await import('../public/stl.js');
const { assetsLesen } = await import('../werkzeuge/bestand.mjs');
const E = await import('../werkzeuge/einstellungen.mjs');
const { blenderArgs } = await import('../werkzeuge/plattform.mjs');
const legeAn = (p, t = 'x') => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);

test('Lernen: Beispiele gelesen, Haken aus dem Lernpfad, eigene Kurse vor Beispielen', () => {
  const e = L.education(), k = e.kurse.find((x) => x.id === 'beispiel-werkstatt');
  assert.ok(k?.beispiel, 'Beispielkurs fehlt'); assert.ok(e.kurse.find((x) => x.id === 'beispiel-lernplan').termine.length === 0, 'Lernplan ohne Kurstage');
  assert.deepEqual(k.faecher.map((f) => [f.id, f.themen.filter((t) => t.erledigt).length, f.termine.length]), [['messen', 2, 4], ['loeten', 1, 2], ['sensoren', 0, 2]]);
  assert.ok(k.notizen['2026-11-03|messen'].text.includes('$$U = R'));
  assert.match(e.heute, /^\d{4}-\d{2}-\d{2}$/);
});

test('Lernen: Notizen landen im eigenen Ordner, ein Beispiel bleibt unverändert', () => {
  const vorher = readFileSync(join(beispiele, 'lernen/notizen/beispiel-werkstatt.json'), 'utf8');
  assert.equal(L.notizSchreiben('beispiel-werkstatt', '2026-11-12', 'sensoren', '  NTC **gemessen**  ').ok, true);
  assert.equal(L.notizenVon('beispiel-werkstatt')['2026-11-12|sensoren'].text, 'NTC **gemessen**');
  // Leerer Text verdeckt die Notiz des Beispiels, statt sie zu löschen
  assert.equal(L.notizSchreiben('beispiel-werkstatt', '2026-11-03', 'messen', '').ok, true);
  assert.equal(L.notizenVon('beispiel-werkstatt')['2026-11-03|messen'], undefined);
  assert.equal(readFileSync(join(beispiele, 'lernen/notizen/beispiel-werkstatt.json'), 'utf8'), vorher, 'Beispiel wurde verändert');
  assert.equal(L.notizSchreiben('beispiel-werkstatt', '2026-11-04', 'messen', 'x').code, 404, 'kein Kurstag');
  assert.equal(L.notizSchreiben('gibtsnicht', '2026-11-03', 'messen', 'x').code, 404);
  assert.equal(L.notizSchreiben('beispiel-werkstatt', '2026-11-12', 'sensoren', 'x'.repeat(20001)).code, 400);
});

test('Aufbauten: Beispiel, Eintragen mit Schaltunterlagen, Grenzen', () => {
  const b = AB.aufbautenListe(); assert.deepEqual(b.map((a) => [a.id, a.beispiel]), [['beispiel-led-steckbrett', true]]);
  assert.ok(AB.aufbauDatei('beispiel-led-steckbrett', '1-steckplan.svg')); assert.equal(AB.aufbauDatei('beispiel-led-steckbrett', 'x/../../../lernen/kurse/beispiel-werkstatt.json'), null, 'nichts außerhalb des Aufbaus'); assert.equal(AB.aufbauDatei('../x', 'a'), null);
  legeAn(join(tmp, 'quelle', 'foto.svg'), '<svg/>'); legeAn(join(tmp, 'quelle', 'plan.svg'), '<svg/>');
  const q = join(tmp, 'quelle', 'probe.json');
  writeFileSync(q, JSON.stringify({ id: 'probe', titel: 'Probe', art: 'Lötplan', datum: '2026-11-11', kurz: 'k', bilder: [{ name: 'Foto', datei: 'quelle/foto.svg' }], schaltunterlagen: [{ name: 'Schaltplan', datei: 'quelle/plan.svg' }] }));
  const a = AB.eintragen(q, tmp);
  assert.deepEqual(a.bilder.map((x) => [x.datei, x.gruppe ?? null]), [['1-foto.svg', null], ['2-schaltplan.svg', 'schaltunterlagen']]);
  assert.equal(AB.aufbautenListe()[0].id, 'probe', 'neuestes zuerst');
  writeFileSync(q, JSON.stringify({ id: 'Probe!', titel: '', art: 'x', datum: '11.11.', kurz: 'k', bilder: [{ name: 'F', datei: 'quelle/fehlt.png' }] }));
  assert.throws(() => AB.eintragen(q, tmp), /id fehlt.*titel fehlt.*datum.*Datei fehlt/);
});

test('STL: binär und als Text, Millimeter in Meter, z oben wird y oben', () => {
  const t = readFileSync(join(beispiele, 'assets/3D/Würfel 20 mm.stl')), s = stlLesen(buf(t));
  assert.equal(s.dreiecke, 12); assert.deepEqual(s.groesse, [20, 20, 20]);
  const y = [...s.lage].filter((_, i) => i % 3 === 1); assert.ok(Math.abs(Math.min(...y)) < 1e-9 && Math.abs(Math.max(...y) - 0.02) < 1e-6, 'steht auf dem Boden, 20 mm hoch');
  // Binär: ein Dreieck, 10 mm in x und 5 mm in z → z wird y
  const b = Buffer.alloc(84 + 50); b.writeUInt32LE(1, 80); [0, 0, 0, 0, 0, 0, 10, 0, 0, 0, 0, 5].forEach((v, i) => b.writeFloatLE(v, 84 + i * 4));
  const s2 = stlLesen(buf(b)); assert.deepEqual(s2.groesse, [10, 0, 5]); assert.ok(Math.abs(s2.lage[7] - 0.005) < 1e-9, 'z = 5 mm wird y = 0,005 m');
  assert.throws(() => stlLesen(buf(Buffer.from('solid leer\nendsolid'))), /nicht lesbar/);
});

test('3D-Modelle: Eintrag, Standbilder, Fassungen, Bühne, Blender', () => {
  legeAn(join(assets, 'Teile', 'Halter.glb'), 'glb'); legeAn(join(assets, 'Teile', 'Halter kurz.glb'), 'glb'); legeAn(join(assets, 'Teile', 'Halter.blend'), 'b');
  legeAn(join(assets, 'Teile', 'Halter.vorschau.png'), 'p'); legeAn(join(assets, 'Teile', 'Halter.vorschau-oben.png'), 'p'); legeAn(join(assets, 'Teile', 'Rad.step'), 's');
  legeAn(join(assets, 'Teile', 'Halter.asset.json'), JSON.stringify({ name: 'Halter', art: 'Druckteil', masse: [['Länge', '40 mm']], fassungen: [{ id: 'kurz', name: 'Kurz', datei: 'Halter kurz.glb' }, { id: 'boese', name: 'X', datei: '../x.glb' }], blend: 'Halter.blend', marken: [{ anker: 'loch', text: 'Loch', seite: 'quer' }], buehne: { ort: [1, 2], ziel: [0, 0, 0] } }));
  const A = assetsLesen(), h = A.find((x) => x.id === 'e/Teile/Halter.glb'), r = A.find((x) => x.id === 'e/Teile/Rad.step');
  assert.ok(!A.some((x) => /asset\.json|vorschau/.test(x.datei)), 'Eintrag und Standbilder sind keine eigenen Assets');
  assert.equal(h.eintrag.art, 'Druckteil'); assert.deepEqual(h.eintrag.fassungen.map((f) => f.id), ['haupt', 'kurz'], 'Fassung außerhalb des Ordners fällt weg');
  assert.equal(h.eintrag.blend, 'Halter.blend'); assert.deepEqual(h.eintrag.buehne, {}, 'unvollständige Kamera fällt weg'); assert.equal(h.eintrag.marken[0].seite, undefined);
  assert.deepEqual(h.bilder.map((b) => b.titel), ['Katalogbild', 'oben']); assert.equal(h.buehne, true); assert.equal(r.buehne, false); assert.equal(h.wurzel, '/datei/assets/e/Teile/');
  // Beispiele: Würfel (STL) und Taster-Platine (glTF mit Ankern)
  const w = A.find((x) => x.id === 'b/3D/Würfel 20 mm.stl'), t = A.find((x) => x.id === 'b/3D/Taster-Platine.glb');
  assert.ok(w?.buehne && w.eintrag.masse.length === 3); assert.ok(t?.buehne && t.eintrag.marken.length === 4);
  assert.equal(readFileSync(join(beispiele, 'assets/3D/Taster-Platine.glb')).readUInt32LE(0), 0x46546C67, 'glTF-Kopf');
  // In Blender öffnen: .blend direkt, Modelle mit Import, unbekannt nicht
  assert.deepEqual(blenderArgs('/a/b.blend'), ['/a/b.blend']);
  assert.match(blenderArgs('/a/Würfel 20 mm.stl').at(-1), /stl_import\(filepath=P\)/); assert.match(blenderArgs('/a/x.glb').at(-1), /P = "\/a\/x\.glb"/);
  assert.equal(blenderArgs('/a/x.step'), null);
});

test('Einstellungen: Stand, Vorgabe des Agent-Chats schreiben und zurücknehmen', async () => {
  const s = await E.einstellungenStand({ port: 1234 });
  assert.equal(s.rechner.port, 1234); assert.equal(s.werkzeuge.node.gefunden, true); assert.ok(Array.isArray(s.updates.remotes));
  assert.ok(!JSON.stringify(s).includes(process.env.HOME), 'Benutzerordner steht als ~ da');
  assert.ok(s.updates.remotes.every((r) => !/[@:]/.test(r.repo)), 'keine Adressen der Remotes');
  assert.equal(s.agent.vorgabe.quelle, 'engine.json');
  assert.deepEqual(E.vorgabeSetzen({ modell: 'haiku', denken: 'low' }), { modell: 'haiku', denken: 'low', konto: '~/.claude', modus: 'fragen', quelle: 'einstellungen' });   // dazu Konto und Rechte (E-001, tests/agent-rechte.test.mjs)
  assert.throws(() => E.vorgabeSetzen({ modell: 'Haiku!' }), /Modell/); assert.throws(() => E.vorgabeSetzen({ modell: 'haiku', denken: 'riesig' }), /Denkstufe/);
  assert.equal(E.vorgabeSetzen({ modell: null }).quelle, 'engine.json');
  writeFileSync(process.env.ENGINE_EINSTELLUNGEN, '{ kaputt'); assert.throws(() => E.vorgabeSetzen({ modell: 'opus' }), /beschädigt/);
  rmSync(process.env.ENGINE_EINSTELLUNGEN);
});

test('Server: Lernen, Aufbauten, three.js, Einstellungen, Blender – und nichts von fremden Seiten', async () => {
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs'), CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs') } });
  const post = (p, o, kopf = {}) => fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json', ...kopf }, body: typeof o === 'string' || o instanceof Uint8Array ? o : JSON.stringify(o ?? {}) });
  const fremd = { Origin: 'https://fremd.example' };
  try {
    for (let i = 0; i < 60; i++) { try { await fetch(`${basis}/api/engine`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    // Lernen: Kurse, Notiz lesen und schreiben, Import mit Vorschau und Speichern, Papierkorb, Anhänge
    assert.ok((await (await fetch(`${basis}/api/app/education`)).json()).kurse.length >= 2);
    assert.equal((await post('/api/app/education/notiz', { kurs: 'beispiel-werkstatt', datum: '2026-11-24', fach: 'messen', text: 'über den Server' })).status, 200);
    assert.equal((await (await fetch(`${basis}/api/app/education/notiz?kurs=beispiel-werkstatt&datum=2026-11-24&fach=messen`)).json()).text, 'über den Server');
    assert.equal((await post('/api/app/education/notiz', { kurs: 'beispiel-werkstatt', datum: '2026-11-24', fach: 'messen', text: 'x' }, fremd)).status, 403);
    const csv = Buffer.from('Datum;Von;Bis;Fach\n12.01.2027;17:00;19:00;Messtechnik\n19.01.2027;17:00;19:00;Regelungstechnik\n').toString('base64');
    const v = await (await post('/api/app/education/import', { name: 'stundenplan.csv', inhalt: csv })).json();
    assert.deepEqual([v.vorschau.art, v.vorschau.termine, v.vorschau.faecher.length], ['kurs', 2, 2]);
    assert.ok(!existsSync(join(lernen, 'kurse', 'stundenplan.json')), 'Vorschau speichert nichts');
    const g = await (await post('/api/app/education/import', { name: 'stundenplan.csv', inhalt: csv, speichern: true, titel: 'Probekurs' })).json();
    assert.equal(g.kurs, 'probekurs'); assert.ok(existsSync(join(lernen, 'kurse', 'probekurs.json')));
    const plan = Buffer.from('# Messen\n- Oszilloskop\n- Widerstand und Durchgang\n').toString('base64');   // ein Thema neu, eins gibt es im Beispiel schon
    const lp = await (await post('/api/app/education/import', { name: 'plan.md', inhalt: plan, speichern: true, kurs: 'beispiel-werkstatt' })).json();
    assert.equal(lp.kurs, 'beispiel-werkstatt'); assert.ok(existsSync(join(lernen, 'kurse', 'beispiel-werkstatt.json')), 'Beispiel wird beim Ändern zum eigenen Kurs');
    assert.equal(JSON.parse(readFileSync(join(lernen, 'lernpfade', 'beispiel-werkstatt-messen.json'), 'utf8')).schritte.length, 6, 'fünf aus dem Beispiel und eins neu');
    assert.equal((await post('/api/app/education/import', { name: 'x.txt', inhalt: Buffer.from('nichts').toString('base64') })).status, 422);
    assert.equal((await post('/api/app/education/entfernen', { kurs: 'beispiel-lernplan' })).status, 409, 'Beispiel geht nicht in den Papierkorb');
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const an = await (await fetch(`${basis}/api/app/education/anhang?kurs=probekurs&name=Tafel%20Bild.png`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'image/png' }, body: png })).json();
    assert.equal(an.pfad, 'anhaenge/probekurs/Tafel_Bild.png');
    assert.equal((await fetch(`${basis}/api/app/education/anhang?pfad=${encodeURIComponent(an.pfad)}`)).status, 200);
    assert.equal((await fetch(`${basis}/api/app/education/anhang?pfad=anhaenge/probekurs/..%2F..%2F..%2Fkurse%2Fprobekurs.json`)).status, 404);
    assert.equal((await fetch(`${basis}/api/app/education/anhang?kurs=probekurs&name=x.png`, { method: 'POST', headers: { 'Content-Type': 'image/png', ...fremd }, body: png })).status, 403);
    assert.equal((await fetch(`${basis}/api/app/education/anhang?kurs=probekurs&name=x.pdf`, { method: 'POST', headers: fenster(basis), body: png })).status, 400, 'kein PDF');
    const weg = await (await post('/api/app/education/entfernen', { kurs: 'probekurs' })).json();
    assert.equal(weg.dateien, 4, 'Kurs, zwei Lernpfade und der Ordner der Anhänge im Papierkorb');
    assert.ok(!existsSync(join(lernen, 'kurse', 'probekurs.json'))); assert.ok(readdirSync(korb).some((d) => d.endsWith('kurs-probekurs')));
    const ix = await (await fetch(`${basis}/datei/ausgabe/aufbauten/index.json`)).json(); assert.ok(ix.aufbauten.some((a) => a.id === 'beispiel-led-steckbrett'));
    assert.equal((await fetch(`${basis}/datei/ausgabe/aufbauten/beispiel-led-steckbrett/1-steckplan.svg`)).status, 200);
    assert.equal((await fetch(`${basis}/datei/ausgabe/aufbauten/beispiel-led-steckbrett/..%2Faufbau.json`)).status, 404);
    assert.equal((await fetch(`${basis}/api/app/finder?pfad=ausgabe/aufbauten/beispiel-led-steckbrett/1-steckplan.svg`, { method: 'POST', headers: fenster(basis) })).status, 200);
    assert.equal((await fetch(`${basis}/api/app/finder?pfad=engine.json`, { method: 'POST', headers: fenster(basis) })).status, 404);
    assert.equal((await fetch(`${basis}/three/examples/jsm/loaders/GLTFLoader.js`)).status, 200);
    assert.equal((await fetch(`${basis}/three/..%2Fengine.json`)).status, 404);
    assert.equal((await fetch(`${basis}/app/studio-licht.hdr`)).status, 200);
    // Einstellungen: lesen, Vorgabe setzen (gilt sofort für den Agent-Chat), Grenzen
    assert.ok((await (await fetch(`${basis}/api/app/einstellungen`)).json()).werkzeuge);
    // Beleg:
    assert.equal((await fetch(`${basis}/api/app/einstellungen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agent: { modell: 'haiku', denken: 'low' } }) })).status, 403, 'ohne Fenster der Engine (node fetch): abgelehnt');
    assert.equal((await post('/api/app/einstellungen', { agent: { modell: 'haiku', denken: 'low' } }, fenster(basis))).status, 200);
    assert.deepEqual((await (await fetch(`${basis}/api/app/agent`)).json()).vorgabe, { modell: 'haiku', denken: 'low', konto: '~/.claude', modus: 'fragen' });
    assert.equal((await post('/api/app/einstellungen', { agent: { modell: 'haiku' } }, fremd)).status, 403);
    assert.equal((await post('/api/app/einstellungen', { store: { an: true } }, fenster(basis))).status, 400);
    // In Blender öffnen: nur 3D-Modelle, Probelauf ohne Start
    const bl = await post('/api/app/assets/blender', { id: 'b/3D/Würfel 20 mm.stl' }); assert.ok([200, 404].includes(bl.status));
    if (bl.status === 200) assert.equal((await bl.json()).probe, true); else assert.match((await bl.json()).fehler, /Blender nicht gefunden/);
    assert.equal((await post('/api/app/assets/blender', { id: 'b/Bilder/Farbtafel.svg' })).status, 404);
    assert.equal((await post('/api/app/assets/blender', { id: 'b/3D/Würfel 20 mm.stl' }, fremd)).status, 403);
  } finally { await beenden(); }
});

test.after(() => rmSync(tmp, { recursive: true, force: true }));

// Papierkorb: Ein Ziel im Papierkorb wird nie ersetzt.
// Vorher: Dasselbe Ding am selben Tag zweimal entfernen ersetzte die erste Fassung (Datei) oder brach halb ab (Ordner mit Inhalt: Kurs halb verschoben, Antwort 500).
// Jetzt: Gibt es das Ziel schon, bekommt das Neue einen eigenen Ordner oder Namen mit Uhrzeit; nichts geht verloren, nichts bleibt halb verschoben.
// Alles in Temp-Ordnern (ENGINE_PAPIERKORB, ENGINE_LERNEN_ORDNER), nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const tmp = mkdtempSync(join(tmpdir(), 'korb-')), lernen = join(tmp, 'lernen'), korb = join(tmp, 'korb'), buecher = join(tmp, 'nb');
Object.assign(process.env, { ENGINE_LERNEN_ORDNER: lernen, ENGINE_BEISPIELE_ORDNER: join(tmp, 'leer'), ENGINE_NOTIZBUECHER_ORDNER: buecher, ENGINE_PAPIERKORB: korb, ENGINE_NICHT_OEFFNEN: '1' });
for (const d of [join(tmp, 'leer', 'lernen'), buecher]) mkdirSync(d, { recursive: true });
const L = await import('../werkzeuge/lernen.mjs');
const N = await import('../werkzeuge/notizbuecher.mjs');
const P = await import('../werkzeuge/plattform.mjs');
const { anhaengeWeg } = await import('../werkzeuge/anhaenge.mjs');

const alle = (muster) => (existsSync(korb) ? readdirSync(korb).filter((n) => muster.test(n)).sort() : []);
async function entfernen(kurs) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ kurs }))]), { method: 'POST', headers: { host: 'localhost:3100' } });
  let code = 0, aus = ''; const res = { headersSent: false, writeHead: (c) => { code = c; res.headersSent = true; return res; }, end: (t) => { aus = String(t ?? ''); } };
  await L.lernenApi(req, res, new URL('http://localhost:3100/api/app/education/entfernen'), () => true);
  return { code, d: aus ? JSON.parse(aus) : null };
}
// Ein Kurs mit allem, was beim Entfernen mitgeht; fassung unterscheidet die Fassungen
function kursAnlegen(fassung) {
  for (const d of [join(lernen, 'kurse'), join(lernen, 'lernpfade'), join(lernen, 'notizen', 'anhaenge', 'probe')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(lernen, 'kurse', 'probe.json'), JSON.stringify({ id: 'probe', titel: `Probekurs ${fassung}`, ort: 'Wien', faecher: [{ id: 'a', titel: 'A', lernpfad: 'pfad-a' }], termine: [{ datum: '2026-01-05', fach: 'a' }] }));
  writeFileSync(join(lernen, 'lernpfade', 'pfad-a.json'), JSON.stringify({ id: 'pfad-a', titel: `Pfad ${fassung}`, schritte: [] }));
  writeFileSync(join(lernen, 'notizen', 'probe.json'), JSON.stringify({ '2026-01-05|a': { text: `Notiz ${fassung}`, geaendert: '2026-01-05T10:00:00Z' } }));
  writeFileSync(join(lernen, 'notizen', 'anhaenge', 'probe', 'blatt.pdf'), `%PDF-1.4 ${fassung}`);
}
const kursDateien = () => ['kurse/probe.json', 'lernpfade/pfad-a.json', 'notizen/probe.json', 'notizen/anhaenge/probe'].map((p) => join(lernen, p));

test('Kurs zweimal am selben Tag entfernen: beide Fassungen liegen im Papierkorb, keine ist ersetzt, nichts bleibt halb verschoben', async () => {
  kursAnlegen('eins');
  const a = await entfernen('probe'); assert.equal(a.code, 200, JSON.stringify(a.d));
  assert.deepEqual(kursDateien().filter(existsSync), [], 'erste Fassung ganz weg');
  kursAnlegen('zwei');   // gleiche Kennung, wieder importiert (mit Anhänge-Ordner und Inhalt)
  const b = await entfernen('probe');
  assert.equal(b.code, 200, `zweites Entfernen: ${JSON.stringify(b.d)}`);
  assert.deepEqual(kursDateien().filter(existsSync), [], 'zweite Fassung ganz weg, nichts halb verschoben');
  const ordner = alle(/-kurs-probe/); assert.equal(ordner.length, 2, `zwei Ordner im Papierkorb, gefunden: ${ordner.join(', ')}`);
  const fassungen = ordner.map((o) => JSON.parse(readFileSync(join(korb, o, 'kurse', 'probe.json'), 'utf8')).titel).sort();
  assert.deepEqual(fassungen, ['Probekurs eins', 'Probekurs zwei'], 'die erste Fassung ist nicht ersetzt');
  for (const o of ordner) { const f = JSON.parse(readFileSync(join(korb, o, 'kurse', 'probe.json'), 'utf8')).titel.split(' ')[1]; assert.equal(readFileSync(join(korb, o, 'notizen', 'anhaenge', 'probe', 'blatt.pdf'), 'utf8'), `%PDF-1.4 ${f}`, 'Anhänge gehören zur selben Fassung'); }
  assert.notEqual(a.d.papierkorb, b.d.papierkorb);
  // ein drittes Mal in derselben Sekunde: wieder ein eigener Ordner
  kursAnlegen('drei'); assert.equal((await entfernen('probe')).code, 200); assert.equal(alle(/-kurs-probe/).length, 3);
});

test('Notizbuch zweimal am selben Tag in den Papierkorb: beide Fassungen bleiben, auch einzelne Notizen', () => {
  for (const fassung of ['eins', 'zwei']) {
    const b = N.buchNeu('Doppelbuch'); assert.ok(b.ok, JSON.stringify(b));   // der Name ist nach dem Entfernen wieder frei
    const n = N.notizSchreiben(b.buch.id, null, `## ${fassung}\nText`, { basis: null }); assert.ok(n.ok);
    mkdirSync(join(buecher, b.buch.id, 'anhaenge'), { recursive: true }); writeFileSync(join(buecher, b.buch.id, 'anhaenge', 'bild.png'), `bild ${fassung}`);
    const r = N.inPapierkorb(b.buch.id, null); assert.ok(r.ok, `Entfernen ${fassung}: ${JSON.stringify(r)}`);
  }
  const ordner = alle(/-notizbuch-doppelbuch/); assert.equal(ordner.length, 2, ordner.join(', '));
  const texte = ordner.map((o) => readFileSync(join(korb, o, 'doppelbuch', 'anhaenge', 'bild.png'), 'utf8')).sort();
  assert.deepEqual(texte, ['bild eins', 'bild zwei']);
  // einzelne Notizen mit gleicher Kennung: Zähler (war schon so)
  const b = N.buchNeu('Notizbuch drei').buch;
  for (const t of ['a', 'b']) { const n = N.notizSchreiben(b.id, null, `## ${t}`, { basis: null, kennungWunsch: 'gleich' }); assert.equal(n.notiz.id, 'gleich'); assert.ok(N.inPapierkorb(b.id, 'gleich').ok); }
  assert.equal(readdirSync(join(korb, alle(/-notiz-notizbuch-drei/)[0])).length, 2);
});

test('papierkorbZiel: vorhandene Datei behält ihre Endung, vorhandener Ordner bekommt die Uhrzeit angehängt, Zähler bei gleicher Sekunde', () => {
  const d = join(tmp, 'ziele'); mkdirSync(d);
  const frei = join(d, 'neu.json'); assert.equal(P.papierkorbZiel(frei), frei, 'frei: unverändert');
  writeFileSync(frei, '1');
  const z1 = P.papierkorbZiel(frei); assert.match(z1, /neu-\d{6}\.json$/); writeFileSync(z1, '2');
  const z2 = P.papierkorbZiel(frei); assert.match(z2, /neu-\d{6}-2\.json$/); assert.notEqual(z1, z2);
  mkdirSync(join(d, 'ordner.v2')); assert.match(P.papierkorbZiel(join(d, 'ordner.v2')), /ordner\.v2-\d{6}$/, 'Ordner: Endung wird nicht zerlegt');
});

test('Gespräche und Anhänge des Agent-Chats: anhaengeWeg ersetzt nichts, was im Papierkorb liegt', () => {
  const ordner = join(tmp, 'agent'), ablage = join(tmp, 'ablage'); mkdirSync(ablage, { recursive: true });
  // zwei Gespräche mit einem Anhang gleichen Namens (nach Wiederherstellen): beide Fassungen müssen im Papierkorb bleiben
  const wo = (fassung) => { const dir = join(ordner, 'anhaenge'); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'bild.png'), `bild ${fassung}`); return dir; };
  const verlauf = [{ typ: 'ich', text: 'x', anhaenge: [{ ref: 'bild.png' }] }];
  const korbFn = () => { mkdirSync(join(korb, 'agent-anhaenge-probe'), { recursive: true }); return join(korb, 'agent-anhaenge-probe'); };
  let hat = 0; try { wo('eins'); hat = anhaengeWeg(ordner, verlauf, korbFn).length; } catch (e) { assert.fail(`erstes Entfernen: ${e.message}`); }
  wo('zwei'); try { anhaengeWeg(ordner, verlauf, korbFn); } catch (e) { assert.fail(`zweites Entfernen: ${e.message}`); }
  const dateien = readdirSync(join(korb, 'agent-anhaenge-probe')).sort();
  assert.equal(hat, 1); assert.equal(dateien.length, 2, `beide Fassungen im Papierkorb, gefunden: ${dateien.join(', ')}`);
  assert.deepEqual(dateien.map((f) => readFileSync(join(korb, 'agent-anhaenge-probe', f), 'utf8')).sort(), ['bild eins', 'bild zwei']);
});

test('Aufräumen', () => { rmSync(tmp, { recursive: true, force: true }); });

// Aufbauten › 3D-Druck: eintragen kopiert die STL der Druckteile mit und prüft sie, die App liest sie
// über aufbauDatei (derselbe Weg wie die Bilder). Dazu: jedes Symbol, das die Module in public/ke/ zeichnen, gibt es in public/symbole.js (printer fehlte).
// Alles in einem Temp-Ordner (ENGINE_AUFBAU_ORDNER), nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beispiele } from './engine-teile.mjs';   // beispiele/ oder tests/beispiele/

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'druck-'));
process.env.ENGINE_AUFBAU_ORDNER = join(tmp, 'aufbauten');
const AB = await import('../werkzeuge/aufbau.mjs');
const legeAn = (p, t = 'x') => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };
const basis = { id: 'druck-probe', titel: 'Druck-Probe', art: 'Gehäuse', datum: '2026-11-12', kurz: 'k', bilder: [{ name: 'Foto', datei: 'quelle/foto.svg' }] };
const quelle = (a) => { const q = join(tmp, 'quelle', `${a.id}.json`); writeFileSync(q, JSON.stringify(a)); return q; };
legeAn(join(tmp, 'quelle', 'foto.svg'), '<svg/>');
copyFileSync(join(beispiele, 'assets', '3D', 'Würfel 20 mm.stl'), join(tmp, 'quelle', 'wuerfel.stl'));

test('Druckteile: STL wird mitkopiert, steht im Eintrag und ist über aufbauDatei erreichbar', () => {
  const a = AB.eintragen(quelle({ ...basis, druckteile: [{ name: 'Würfel 20 mm', datei: 'quelle/wuerfel.stl', hinweis: 'ohne Stützen' }] }), tmp);
  assert.deepEqual(a.druckteile.map((t) => [t.name, t.datei, t.hinweis]), [['Würfel 20 mm', 'stl1-würfel-20-mm.stl', 'ohne Stützen']]);
  const p = AB.aufbauDatei('druck-probe', 'stl1-würfel-20-mm.stl'); assert.ok(p, 'die App kann die STL laden');
  assert.ok(readFileSync(p).equals(readFileSync(join(tmp, 'quelle', 'wuerfel.stl'))), 'Kopie ist gleich');
  assert.equal(AB.aufbautenListe().find((x) => x.id === 'druck-probe').druckteile.length, 1, 'die Liste der App kennt die Druckteile (Reiter „3D-Druck“)');
  const ohne = AB.eintragen(quelle({ ...basis, id: 'ohne-druck' }), tmp); assert.equal(ohne.druckteile, undefined, 'ohne Druckteile kein Feld');
});
test('Druckteile: falsche Endung, fehlende Datei, kaputte STL, Teil ohne Namen und alles außer einer Liste werden abgelehnt', () => {
  legeAn(join(tmp, 'quelle', 'kaputt.stl'), 'das ist keine STL'); legeAn(join(tmp, 'quelle', 'teil.obj'), 'o');
  const f = (druckteile) => AB.pruefen({ ...basis, druckteile }, tmp);
  assert.match(f([{ name: 'a', datei: 'quelle/teil.obj' }]).join(), /keine STL/);
  assert.match(f([{ name: 'a', datei: 'quelle/gibt-es-nicht.stl' }]).join(), /Datei fehlt/);
  assert.match(f([{ name: 'a', datei: 'quelle/kaputt.stl' }]).join(), /STL nicht lesbar/);
  assert.match(f([{ datei: 'quelle/wuerfel.stl' }]).join(), /Druckteil ohne name/);
  assert.match(f('quelle/wuerfel.stl').join(), /druckteile als Liste/);
  assert.deepEqual(f([{ name: 'ok', datei: 'quelle/wuerfel.stl' }]), []);
  assert.throws(() => AB.eintragen(quelle({ ...basis, id: 'kaputt', druckteile: [{ name: 'a', datei: 'quelle/kaputt.stl' }] }), tmp), /STL nicht lesbar/);
  assert.ok(!existsSync(join(process.env.ENGINE_AUFBAU_ORDNER, 'kaputt')), 'ein abgelehnter Aufbau wird nicht angelegt');
});
test('Symbole: jedes Symbol der Module in public/ke/ gibt es in public/symbole.js (der Reiter 3D-Druck zeichnet printer)', async () => {
  const { sym } = await import('../public/symbole.js'), fehlt = [];
  for (const f of readdirSync(join(wurzel, 'public', 'ke')).filter((x) => x.endsWith('.js'))) {
    for (const m of readFileSync(join(wurzel, 'public', 'ke', f), 'utf8').matchAll(/\bsym\('([a-z0-9-]+)'/g)) if (!/<(path|circle|rect|line|polyline|polygon|ellipse)/.test(sym(m[1]))) fehlt.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual([...new Set(fehlt)], []);
});
test.after(() => rmSync(tmp, { recursive: true, force: true }));

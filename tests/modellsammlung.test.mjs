// Export der eigenen Modelle in die Modellsammlung (werkzeuge/modellsammlung.mjs), ohne Blender: Die erzeugten Einträge und Skripte
// haben die Pflichtfelder und Dateinamen des Stores der Modellsammlung (Python-Quellen nur mit dem Stamm der id, eintragSicher), keine id doppelt,
// kein import baukasten, keine festen Pfade und keine Namen dieses Rechners. Ob die Skripte in Blender laufen, zeigt der echte Lauf (docs/ASSETS.md, Abschnitt 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EXPORTE, erzeugen, modellQuelle, sammlungsOrt, stammVon, vorhandeneIds } from '../werkzeuge/modellsammlung.mjs';

const ziel = mkdtempSync(join(tmpdir(), 'ow-modellsammlung-'));
let liste;
test.before(async () => { liste = await erzeugen([], { ziel }); });
test.after(() => rmSync(ziel, { recursive: true, force: true }));

// ids, die die Modellsammlung schon hat (Stand 17.12.2026, Auftrag); mit erreichbarer Modellsammlung prüft der Test zusätzlich gegen sie
const SCHON_DA = ['esp32-s3-devkit', 'tft-gc9a01', 'tmc2209-v20', 'transistor-to92', 'dip-ic', 'elko', 'keramikkondensator', 'diode', 'stiftleiste'];

test('Zehn Assets, ids eindeutig und keine der Modellsammlung, die Stiftleiste bleibt draußen', (t) => {
  const ids = EXPORTE.map((e) => e.id);
  assert.equal(ids.length, 10); assert.equal(new Set(ids).size, ids.length, 'id doppelt');
  for (const id of ids) { assert.match(id, /^[a-z0-9][a-z0-9-]+$/); assert.ok(!SCHON_DA.includes(id), `${id} gibt es in der Modellsammlung schon`); }
  assert.ok(!EXPORTE.some((e) => e.skript === 'stiftleiste_1x4'), 'Stiftleiste der Modellsammlung kann 1 bis 40 Pole');
  let ort = null; try { ort = sammlungsOrt(); } catch { /* nicht auf jedem Rechner */ }
  if (!ort) { t.diagnostic('Modellsammlung nicht gefunden: nur gegen die bekannte Liste geprüft'); return; }
  const da = vorhandeneIds(ort); for (const id of ids) assert.ok(!da.has(id), `${id} gibt es in der Modellsammlung schon`);
});

test('Ohne Ort der Modellsammlung bricht das Werkzeug mit klarer Meldung ab', () => {
  assert.throws(() => sammlungsOrt({ env: {}, einst: () => ({ modellsammlung: { ordner: '' } }) }), /Ort der Modellsammlung fehlt: Umgebungsvariable MODELLSAMMLUNG oder Einstellung modellsammlung\.ordner/);
  assert.throws(() => sammlungsOrt({ env: { MODELLSAMMLUNG: ziel }, einst: () => ({}) }), /kein Ordner einer Modellsammlung/);
});

test('Je Asset genau vier Dateien mit dem Stamm der id', () => {
  for (const e of EXPORTE) {
    const s = stammVon(e.id), d = readdirSync(join(ziel, e.id, 'bauteile')).sort();
    assert.deepEqual(d, [`${e.id}.asset.js`, `${s}.py`, `${s}_bauen.py`, `pruefe_${s}.py`].sort(), e.id);
    assert.equal(liste.find((x) => x.id === e.id).stamm, s);
  }
});

test('Eintrag: gültiges JavaScript, nur Daten, Pflichtfelder wie _vorlage.asset.js, sichere Angaben wie eintragSicher im Store', async () => {
  const name = /^[\w.-]+$/, zahl = (v) => typeof v === 'number' && Number.isFinite(v);
  for (const e of EXPORTE) {
    const s = stammVon(e.id), p = join(ziel, e.id, 'bauteile', `${e.id}.asset.js`);
    const a = (await import(pathToFileURL(p).href)).default;
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a, `${e.id}: nur Daten, keine Funktionen`);
    for (const k of ['id', 'name', 'unter', 'kurz', 'art', 'beschreibung', 'skript', 'blend', 'katalogbild', 'code']) assert.equal(typeof a[k], 'string', `${e.id}: ${k}`);
    assert.equal(a.id, e.id); assert.equal(a.skript, `${s}.py`); assert.equal(a.blend, `${s}.blend`); assert.equal(a.katalogbild, 'vorschau/katalog.png');
    assert.ok(a.beschreibung.length <= 2000, `${e.id}: Beschreibung ${a.beschreibung.length} Zeichen`);
    assert.match(a.beschreibung, /Ohmwerk/); assert.match(a.beschreibung, /GESCHÄTZT/, `${e.id}: sagt, was geschätzt ist`);
    assert.ok(Array.isArray(a.masse) && a.masse.length && a.masse.every((z) => Array.isArray(z) && z.every((x) => typeof x === 'string')), `${e.id}: masse`);
    assert.ok(a.fassungen.length >= 1);
    for (const f of a.fassungen) {
      assert.match(f.glb, name); assert.ok(f.glb.startsWith(`${s}_`) && f.glb.endsWith('.glb'), f.glb);
      assert.equal(typeof f.id, 'string'); assert.equal(typeof f.name, 'string'); assert.match(f.farbe, /^#[0-9a-f]{6}$/);
    }
    assert.equal(new Set(a.fassungen.map((f) => f.id)).size, a.fassungen.length, `${e.id}: Fassung doppelt`);
    const b = a.buehne; assert.ok(zahl(b.stehhoehe) && b.stehhoehe > 0 && zahl(b.drehung) && zahl(b.brennweite), `${e.id}: Bühne`);
    for (const k of ['ort', 'ziel']) assert.ok(b[k].length === 3 && b[k].every(zahl), `${e.id}: buehne.${k}`);
    assert.ok(a.marken.length >= 2 && a.marken.length <= 3 && a.marken.every((m) => typeof m.anker === 'string' && typeof m.text === 'string'), `${e.id}: zwei oder drei Marken`);
    assert.deepEqual(a.bedienung, []);
  }
});

test('Skripte: Baukasten eingebettet, kein import baukasten, keine festen Pfade, keine Namen dieses Rechners', () => {
  const verboten = [homedir(), userInfo().username, hostname().split('.')[0]].filter((x) => x && x.length > 2);
  for (const e of EXPORTE) {
    const s = stammVon(e.id);
    for (const n of [`${s}.py`, `${s}_bauen.py`, `pruefe_${s}.py`, `${e.id}.asset.js`]) {
      const t = readFileSync(join(ziel, e.id, 'bauteile', n), 'utf8');
      assert.doesNotMatch(t, /^\s*(import baukasten|from baukasten)\b/m, `${n}: import baukasten`);
      assert.doesNotMatch(t, /\/Users\/|\/home\/|[A-Z]:\\\\|~\//, `${n}: fester Pfad`);
      for (const v of verboten) assert.ok(!t.includes(v), `${n}: enthält ${v}`);
      // Code ohne Kommentare: keine Zeichenkette mit absolutem Pfad
      const code = t.split('\n').filter((z) => !/^\s*(#|\/\/)/.test(z)).join('\n');
      assert.doesNotMatch(code, /['"]\/(Applications|Users|home|opt|usr|tmp|private)\//, `${n}: Pfad im Code`);
      assert.equal((t.match(/'''/g) ?? []).length % 2, 0, `${n}: dreifache Hochkommas nicht paarig`);
      assert.ok(!t.includes('@@'), `${n}: Platzhalter übrig`);
    }
    const m = readFileSync(join(ziel, e.id, 'bauteile', `${s}.py`), 'utf8');
    assert.match(m, /^_OW_BAUKASTEN = _ow_modul\('ow_baukasten', r'''/m); assert.match(m, /^def baue\(fassung=None/m);
    assert.match(m, /^def fuer_ohmwerk\(/m); assert.doesNotMatch(m, /^def (export_alle|exportiere)\b|^if __name__ == /m, `${s}.py: Export von Ohmwerk übrig`);
    assert.doesNotMatch(m, /^(HIER|PROJEKT|ZIEL)\s*=/m, `${s}.py: Pfade von Ohmwerk übrig`);
    assert.match(m, /Commit [0-9a-f]{7,}|Commit ohne Git/, `${s}.py: Herkunft`);
    for (const n of [`${s}_bauen.py`, `pruefe_${s}.py`]) assert.match(readFileSync(join(ziel, e.id, 'bauteile', n), 'utf8'), new RegExp(`^import ${s} as T$`, 'm'));
    assert.match(readFileSync(join(ziel, e.id, 'bauteile', `pruefe_${s}.py`), 'utf8'), /pruefung_merken\(ZIEL, fehler\)/);
  }
});

test('Modellskript umbauen: eigene baue() wird baue_ohmwerk(), Namen der Schnittstelle dürfen nicht schon belegt sein', () => {
  const bk = "MM = 0.001\ndef rgb(h): return h\n";
  const t = modellQuelle("import bpy\nimport baukasten as BK\nfrom baukasten import MM, rgb as farbe\nHIER = 1\ndef baue(x=1):\n    return x\n\ndef fuer_ohmwerk():\n    return baue()\n\nif __name__ == '__main__':\n    baue()\n", { baukasten: bk });
  assert.match(t, /^BK = _OW_BAUKASTEN$/m); assert.match(t, /^MM, farbe = _OW_BAUKASTEN\.MM, _OW_BAUKASTEN\.rgb$/m);
  assert.match(t, /^def baue_ohmwerk\(x=1\):$/m); assert.match(t, /return baue_ohmwerk\(\)/); assert.doesNotMatch(t, /__main__|^HIER/m);
  assert.throws(() => modellQuelle('import baukasten as BK\nclass OwGruppe:\n    pass\n', { baukasten: bk }), /belegt OwGruppe/);
  assert.throws(() => modellQuelle('import bpy\n', { baukasten: bk }), /importiert den Baukasten nicht/);
});

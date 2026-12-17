// Bibliothek und Werkbank müssen dieselbe Modellfassung verwenden. Die Testdatei kommt erst beim zweiten Versuch ins Testlager.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { probeServer, probeChrome, chrome, wurzel } from './probe-cdp.mjs';
import { lochLokal, RASTER } from '../public/ohm/raster.js';

test('Vorschau trifft das physische Raster aller Anschlüsse, auch über Mittelsteg und bei großen Modulen', { skip: !chrome() }, async (t) => {
  const S = await probeServer();
  t.after(() => S.ende());
  const C = await probeChrome(S.basis, S.tmp);
  t.after(() => C.ende());
  await C.sende('Page.navigate', { url: S.basis + '/app/?bereich=werkbank&leiste=aus' });
  assert.ok(await C.bis('document.querySelector("#links") && document.readyState === "complete"'));
  const daten = await C.js(`(async () => {
    const { miniAufbau, vorschau } = await import('/app/ohm/vorschau.js');
    const { katalog } = await (await fetch('/api/app/ohm/bauteile?nur=katalog')).json();
    const kat = new Map(katalog.bauteile.map(e => [e.typ, e]));
    window.probeTyp = (typ) => vorschau(kat.get(typ), kat, { dunkel: true, breite: 500, hoehe: 300 });
    window.probeBild = () => vorschau(kat.get('poti-16mm-b10k'),kat,{dunkel:true});
    return katalog.bauteile.filter(e=>!e.frei).map(e => ({ typ:e.typ, pins:e.pins, mini:miniAufbau(e) }));
  })()`);
  for (const { typ, pins, mini } of daten) {
    const punkt = p => lochLokal(mini.traeger[0], mini.bauteile[0].pins[p.name]?.split(':')[1]);
    const a = punkt(pins[0]); assert.ok(a, typ);
    for (const pin of pins) {
      const b = punkt(pin); assert.ok(b, typ + ' ' + pin.name);
      assert.ok(Math.abs((b.x - a.x) / RASTER - (pin.dx ?? 0)) < 1e-6, typ + ' x');
      assert.ok(Math.abs((b.z - a.z) / RASTER - (pin.dz ?? 0)) < 1e-6, typ + ' z');
    }
  }
  const rel = 'Elektronik/potentiometer/potentiometer_l15.glb', quelle = join(wurzel, 'assets', rel);
  if (!existsSync(quelle)) { t.diagnostic('Nur Raster geprüft, lokales B10K-Modell fehlt.'); return; }
  const ziel = join(S.tmp, 'assets', rel);
  const ersatz = await C.js('probeBild()');
  mkdirSync(dirname(ziel), { recursive: true }); copyFileSync(quelle, ziel);
  const modell = await C.js('probeBild()');
  assert.match(modell, /^data:image\/png;base64,/);
  assert.ok(ersatz !== modell, 'Die geladene B10K-Fassung ersetzt den vorläufigen Körper');
  assert.ok((await C.js('probeBild()')) === modell, 'Derselbe Ausschnitt ist stabil');
  if (process.env.OHMWERK_PRUEFBILD) {
    writeFileSync(process.env.OHMWERK_PRUEFBILD, Buffer.from(modell.split(',')[1], 'base64'));
    for (const typ of ['esp32-s3-devkitc-1', 'diode-1n4148', 'widerstand-0207', 'schiebeschalter']) {
      const png = await C.js(`probeTyp('${typ}')`);
      writeFileSync(join(dirname(process.env.OHMWERK_PRUEFBILD), typ + '.png'), Buffer.from(png.split(',')[1], 'base64'));
    }
  }
});

test('Eigene und mitgelieferte Modelle können gemeinsam im Katalog stehen', async (t) => {
  const S = await probeServer();
  t.after(() => S.ende());
  const pfade = ['Elektronik/diode/diode_1n4007.glb','Elektronik/potentiometer/potentiometer_l15.glb'];
  for (const [i, rel] of pfade.entries()) {
    const p = join(S.tmp, i ? 'keine-beispiele/assets' : 'assets', rel);
    mkdirSync(dirname(p), { recursive:true }); writeFileSync(p, 'Test');
  }
  const { modelle } = (await S.get('/api/app/ohm/bauteile?nur=katalog')).d;
  assert.equal(modelle.quellen[pfade[0]], '/datei/assets/e/');
  assert.equal(modelle.quellen[pfade[1]], '/datei/assets/b/');
});

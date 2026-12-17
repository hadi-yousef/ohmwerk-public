// Teile neben dem Brett in der Werkbank, in Chrome ohne Fenster an einem Probe-Server mit Temp-Ordner, nie an echten Daten.
// Bis 16.12.2026 zeichnete die Werkbank für diese Teile nur Klötzchen an den Enden der Leitungen. Mit den Modelldateien (assets/ oder
// ENGINE_ASSETS_ORDNER, sonst nur der Ersatz): Modell an seiner Lage, eine Zuleitung je Pin vom gemessenen Anker ins Loch, keine Zuleitung durch den
// Umriss des Körpers. OHMWERK_BILD=<datei.png> speichert ein Bild zum Ansehen. Ohne Chrome übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { probeServer, probeChrome, chrome, warte, wurzel } from './probe-cdp.mjs';
import { freierPlatz } from '../werkzeuge/kollision.mjs';
import { freiFassungFuer, freiAnkerWelt, freiRichtung, freiUmriss } from '../public/ohm/modellmass.js';
import { lochWelt } from '../public/ohm/raster.js';
import { TIEF } from '../public/ohm/leitung.js';

const K = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8')), M = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'modelle.json'), 'utf8'));
const ASSETS = process.env.ENGINE_ASSETS_ORDNER || join(wurzel, 'assets');
const modellDatei = (g) => [join(ASSETS, g), join(wurzel, 'bauteile', 'modelle', g)].find(existsSync) ?? null;
const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', name: 'Steckbrett', lage: { x: 0, z: 0, drehung: 0 } };
// Vier Teile, ihre Leitungen in getrennten Spalten; Lage wie beim Einsetzen (kollision.mjs freierPlatz mit den Löchern)
const TEILE = [['U1', 'abwaertswandler-hw411-lm2596', 'a', 3], ['K1', 'relaismodul-2k-srd05', 'j', 20], ['M1', 'schrittmotor-nema17-17he15-1504s', 'a', 45], ['S2', 'wippschalter-kcd11', 'j', 58]];
const aufbau = { ohmwerk: 1, titel: 'Teile daneben', traeger: [S1], bauteile: [], leitungen: [], messungen: [], masse: [] };
for (const [id, typ, reihe, spalte] of TEILE) {
  const e = K.bauteile.find((b) => b.typ === typ), pins = Object.fromEntries(e.pins.map((p, i) => [p.name, `S1:${reihe}${spalte + i}`]));
  const teil = { id, typ, modell: e.modell, werte: {}, pins };
  teil.lage = freierPlatz(aufbau, { ...K, modelle: M }, teil); aufbau.bauteile.push(teil);
}
const vorhanden = TEILE.every(([, typ]) => !!modellDatei(freiFassungFuer(M, typ).fassung.glb));
let S, C;
before(async () => {
  if (!chrome()) return;
  S = await probeServer({ lager: { frei: aufbau } });
  // Nur die vier geprüften Modelldateien in die isolierte Probe geben. Ohne lokales Modellarchiv prüft der Test den Ersatz.
  if (vorhanden) for (const [, typ] of TEILE) { const g = freiFassungFuer(M, typ).fassung.glb, z = join(S.tmp, 'assets', g); mkdirSync(dirname(z), { recursive: true }); copyFileSync(modellDatei(g), z); }
  C = await probeChrome(S.basis, S.tmp);
});
after(async () => { await C?.ende(); await S?.ende(); });

test('Werkbank: Modelle neben dem Brett mit Zuleitungen vom Anker ins Loch, nicht durch den Körper', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async (t) => {
  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  await C.js(`localStorage.setItem('ohmwerk:aufbau','frei')`); await C.sende('Page.reload');
  const W = `(await import(location.origin + '/app/bereiche/werkbank.js')).default`, ids = JSON.stringify(TEILE.map(([id]) => id));
  assert.ok(await C.bis(`!!document.querySelector('#links') && document.readyState === 'complete'`), 'Werkbank geladen');
  await C.js(`(async () => { window.probeW = ${W}; return true; })()`);   // bis() prüft synchron, darum die Werkbank vorher ins Fenster
  assert.ok(await C.bis(`(() => { try { const t = window.probeW.pruefhilfe().w3.teile; return ${ids}.every((id) => typeof t.get(id)?.modell === 'boolean'); } catch { return false; } })()`), 'Modelle geladen oder Ersatz');
  const d = await C.js(`(async () => { const t = ${W}.pruefhilfe().w3.teile; return Object.fromEntries(${ids}.map((id) => [id, { modell: t.get(id).modell, zul: t.get(id).g.userData.zuleitungen ?? null }])); })()`);
  for (const [id] of TEILE) assert.equal(d[id].modell, vorhanden, `${id}: ${vorhanden ? 'Modell' : 'Ersatz kenntlich'}`);
  if (!vorhanden) { t.diagnostic(`Modelldateien nicht da (${ASSETS}): nur der Ersatz geprüft`); assert.deepEqual(C.fehler, []); return; }
  for (const [id, typ] of TEILE) {
    const b = aufbau.bauteile.find((x) => x.id === id), f = freiFassungFuer(M, typ).fassung, A = freiAnkerWelt(f, b.lage), u = freiUmriss(f);
    const w = (b.lage.drehung * Math.PI) / 180, ux = Math.cos(w), uz = -Math.sin(w), oben = u.hoehe;
    assert.deepEqual(Object.keys(d[id].zul).sort(), Object.keys(b.pins).sort(), `${id}: eine Zuleitung je Pin`);
    for (const [pin, P] of Object.entries(d[id].zul)) {
      const a = P[0], e = P[P.length - 1], l = lochWelt(S1, b.pins[pin].split(':')[1]), weit = freiRichtung(f, pin).laenge + 0.5;
      assert.ok(Math.hypot(a.x - A[pin].x, a.y - A[pin].y, a.z - A[pin].z) < 0.01, `${id}.${pin}: Anfang am Anker`);
      assert.ok(Math.hypot(e.x - l.x, e.z - l.z) < 0.01 && Math.abs(e.y - (l.y - TIEF)) < 0.01, `${id}.${pin}: Ende im Loch`);
      // Ab dem Austritt (Länge aus freiRichtung) liegt kein Punkt im Umriss unter der Oberkante (0,3 mm Spiel für die Abtastung der Kurve)
      for (const p of P) {
        if (Math.hypot(p.x - a.x, p.z - a.z) <= weit) continue;
        const dx = p.x - b.lage.x, dz = p.z - b.lage.z, lu = Math.abs(dx * ux + dz * uz), lv = Math.abs(-dx * uz + dz * ux);
        assert.ok(!(lu < u.laenge / 2 - 0.3 && lv < u.breite / 2 - 0.3 && p.y < oben - 0.3), `${id}.${pin}: Zuleitung im Körper bei ${JSON.stringify(p)}`);
      }
    }
  }
  if (process.env.OHMWERK_BILD) {
    // 600 ms wie werkbank-beine.test.mjs: nur für das Bild, keine Prüfung hängt daran
    await C.js(`(async () => ${W}.pruefhilfe().w3.ansicht('schraeg', { rand: 0.9 }))()`); await warte(600);
    const b = await C.sende('Page.captureScreenshot', { format: 'png' }); writeFileSync(process.env.OHMWERK_BILD, Buffer.from(b.result.data, 'base64'));
  }
  assert.deepEqual(C.fehler, [], 'keine Fehler in der Konsole');
});

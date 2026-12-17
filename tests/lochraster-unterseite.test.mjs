// Leitungen auf der Unterseite (Lötseite) von Lochraster-, Streifenraster- und Platinen-Trägern.
//  1. Node (Probe-Server, Temp-Ordner): Lochkoordinaten oben/unten, Geometrie unter der Platine, Wegsuche ohne Kollision mit Bauteilen oben oder
//     bestückten Lötaugen, Werkzeug leitung_ziehen mit seite "unten" (auf Steckbrett abgewiesen), Rechenkern mit identischen Netzen und Strom,
//     Verlauf mit Rückgängig/Wiederholen, Steckplan, Schaltplan und Doku.
//  2. Chrome ohne Fenster: Ansicht „Unten“, Kamera bleibt unter der Platine, Lötaugen auf der Unterseite, Leitung per Klick-Klick und per Ziehen
//     auf der Lötseite legen, 3D-Punkte unter der Platine, Cmd-Z / Shift-Cmd-Z, Anzeige im Steckplan.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { probeServer, probeChrome, chrome, warte } from './probe-cdp.mjs';
import { kernProgramm } from '../werkzeuge/kern.mjs';
import * as R from '../public/ohm/raster.js';
import * as LT from '../public/ohm/leitung.js';

const mitKern = existsSync(kernProgramm());
let S, C;
before(async () => {
  S = await probeServer();
  if (chrome()) C = await probeChrome(S.basis, S.tmp, { breite: 1440, hoehe: 900 });
});
after(async () => { await C?.ende(); await S?.ende(); });

const taste = async (key, code, vk, modifiers = 0) => {
  for (const type of ['rawKeyDown', 'keyUp']) await C.sende('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
};
const META = 4, SHIFT = 8;

test('Lochraster-Unterseite: Koordinaten, Geometrie, leitung_ziehen, Wegsuche, Rechenkern, Verlauf, Steckplan und Schaltplan', async () => {
  const P1 = { id: 'S1', typ: 'lochraster', art: 'lochraster', spalten: 30, reihen: 24, lage: { x: 0, z: 0, drehung: 0 } };
  const BB = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', lage: { x: 0, z: 0, drehung: 0 } };
  assert.equal(R.hatUnterseite?.(P1), true, 'Lochraster hat eine Lötseite');
  assert.equal(R.hatUnterseite?.(BB), false, 'Steckbrett hat keine Lötseite');
  assert.equal(R.lochLokal(P1, 'x5y5', 'oben').y, 1.6);
  assert.equal(R.lochLokal(P1, 'x5y5', 'unten').y, 0);
  assert.equal(R.lochLokal(BB, 'a1', 'unten'), null, 'Steckbrett kennt kein Loch auf der Unterseite');

  // Geometrie: Leitung auf der Unterseite verläuft unter y = 0 und ragt nicht oben aus der 1,6-mm-Platine heraus
  const aU = R.lochWelt(P1, 'x5y5', 'unten'), bU = R.lochWelt(P1, 'x9y5', 'unten');
  const h = LT.hoeheMin(), lin = LT.linieAusPlan(aU, bU, [], h, { seite: 'unten', tief: LT.TIEF_UNTEN });
  assert.ok(lin.y < 0 && Math.abs(lin.y + h) < 1e-9, `waagrechter Teil unter der Platine (${lin.y})`);
  assert.ok(lin.punkte.every((p) => p.y <= 1.6 - 1e-6), 'Stifte der Unterseite ragen nicht oben aus der Platine');
  assert.ok(lin.punkte.slice(1, -1).every((p) => p.y < 0), 'Isolierung liegt ganz unter der Platine');
  let sehne = 0; for (let i = 1; i < lin.punkte.length; i++) sehne += Math.hypot(lin.punkte[i].x - lin.punkte[i - 1].x, lin.punkte[i].y - lin.punkte[i - 1].y, lin.punkte[i].z - lin.punkte[i - 1].z);
  assert.ok(Math.abs(sehne - lin.laenge) < 0.06, `Sehnenlänge ${sehne} passt zu Bogenlänge ${lin.laenge}`);

  // 1. Aufbau mit Lochrasterplatine und vollständigem Stromkreis über Unterseiten-Leitungen
  const neu = await S.post('/api/app/ohm/aufbau', { titel: 'Lochraster Unterseite', traeger: 'lochraster' });
  assert.equal(neu.code, 200, JSON.stringify(neu.d));
  const id = neu.d.aufbau.id;
  assert.equal((await S.post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'batterie-9v', pins: { '+': 'S1:x2y5', '-': 'S1:x2y10' } })).code, 200);
  assert.equal((await S.post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'widerstand-0207', anker: 'S1:x5y5', werte: { R: '470' } })).code, 200);
  assert.equal((await S.post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'led-5mm-rot', anker: 'S1:x9y7' })).code, 200);

  // Ungültige Seite wird abgewiesen
  assert.equal((await S.post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:x2y5', nach: 'S1:x5y5', seite: 'links' })).code, 400);

  // Drei Leitungen auf der Unterseite (direkt an den Lötaugen der Bauteile, L2 unter der LED hindurch)
  const L1 = await S.post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:x2y5', nach: 'S1:x5y5', farbe: 'rot', seite: 'unten' });
  assert.equal(L1.code, 200, JSON.stringify(L1.d));
  assert.equal(L1.d.leitung.seite, 'unten');
  assert.equal(L1.d.wege?.L1?.seite, 'unten');
  assert.ok(!L1.d.wege?.L1?.kein_weg, 'L1 findet freien Weg');

  const L2 = await S.post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:x9y5', nach: 'S1:x9y7', farbe: 'blau', seite: 'unten' });
  assert.equal(L2.code, 200, JSON.stringify(L2.d));
  assert.equal(L2.d.leitung.seite, 'unten');
  assert.ok(!L2.d.wege?.L2?.kein_weg, 'L2 unter D1 findet freien Weg auf der Lötseite');
  assert.equal(L2.d.wege?.L2?.unter?.length ?? 0, 0, 'Bauteilkörper oben blockiert die Unterseite nicht');

  const L3 = await S.post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:x10y7', nach: 'S1:x2y10', farbe: 'schwarz', seite: 'unten' });
  assert.equal(L3.code, 200, JSON.stringify(L3.d));
  assert.equal(L3.d.leitung.seite, 'unten');

  // Eine zweite, kreuzende Leitung auf der Unterseite muss konfliktfrei ausweichen
  const L4 = await S.post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:x7y4', nach: 'S1:x7y9', farbe: 'gruen', seite: 'unten' });
  assert.equal(L4.code, 200, JSON.stringify(L4.d));
  const kol = await S.get(`/api/app/ohm/aufbau/${id}/kollisionen`);
  assert.equal(kol.code, 200);
  assert.equal(kol.d.kollisionen.length, 0, `Keine Kollision auf der Lötseite erwartet: ${JSON.stringify(kol.d.kollisionen)}`);

  // Verlauf, Rückgängig und Wiederholen erhalten seite: "unten"
  const rUndo = await S.post(`/api/app/ohm/aufbau/${id}/rueckgaengig`, {});
  assert.equal(rUndo.code, 200);
  assert.equal(rUndo.d.aufbau.leitungen.some((l) => l.id === 'L4'), false, 'L4 zurückgenommen');
  const rRedo = await S.post(`/api/app/ohm/aufbau/${id}/wiederholen`, {});
  assert.equal(rRedo.code, 200);
  assert.equal(rRedo.d.aufbau.leitungen.find((l) => l.id === 'L4')?.seite, 'unten', 'L4 mit seite "unten" wiederhergestellt');
  assert.equal((await S.post(`/api/app/ohm/aufbau/${id}/leitung/L4/entfernen`, {})).code, 200);

  // Steckplan, Schaltplan und Doku kennen die Unterseite und zeigen dieselben Netze
  const sp = await S.get(`/api/app/ohm/aufbau/${id}/schaltplan`);
  assert.equal(sp.code, 200);
  assert.equal(sp.d.steckplan.leitungen.find((l) => l.id === 'L2')?.seite, 'unten');
  assert.deepEqual(sp.d.steckplan.leitungen.find((l) => l.id === 'L2')?.vonPins, ['R1.2']);
  assert.deepEqual(sp.d.steckplan.leitungen.find((l) => l.id === 'L2')?.nachPins, ['D1.A']);
  const netzR1_2 = sp.d.schaltplan.netze.find((n) => n.pins.includes('R1.2'));
  assert.ok(netzR1_2?.pins.includes('D1.A'), 'Schaltplan verbindet R1.2 und D1.A über Unterseiten-Leitung');
  const dk = await S.get(`/api/app/ohm/aufbau/${id}/doku`);
  assert.equal(dk.code, 200);
  assert.equal(dk.d.doku.schritte.find((x) => x.leitung === 'L2')?.seite, 'unten');

  // Rechenkern: gleiche Netze und gleicher Strom wie auf der Oberseite
  if (mitKern) {
    const ergUnten = (await S.get(`/api/app/ohm/aufbau/${id}/rechnen`)).d.ergebnis;
    assert.equal(ergUnten.zustand, 'geloest');
    const iUnten = ergUnten.bauteile.find((b) => b.id === 'R1').groessen.find((g) => g.name === 'I').wert;
    assert.ok(Math.abs(iUnten - (9 - 1.9) / 470) < 1e-4, `Strom über Unterseiten-Leitungen ${iUnten} A`);

    // Vergleichsaufbau mit denselben Leitungen auf der Oberseite
    const aOben = structuredClone((await S.get(`/api/app/ohm/aufbau/${id}`)).d.aufbau);
    for (const l of aOben.leitungen) delete l.seite;
    const ergOben = (await S.post('/api/app/ohm/rechnen', { aufbau: aOben })).d.ergebnis;
    assert.equal(ergOben.zustand, 'geloest');
    assert.deepEqual(ergUnten.netze.map((n) => n.punkte), ergOben.netze.map((n) => n.punkte), 'Identische Netze wie auf der Oberseite');
    const iOben = ergOben.bauteile.find((b) => b.id === 'R1').groessen.find((g) => g.name === 'I').wert;
    assert.ok(Math.abs(iUnten - iOben) < 1e-5, `Strom oben (${iOben}) und unten (${iUnten}) stimmen überein`);
  }

  // Gegenprobe: auf einem Steckbrett wird seite: "unten" abgewiesen
  const sb = await S.post('/api/app/ohm/aufbau', { titel: 'Steckbrett Gegenprobe', traeger: 'steckbrett-830' });
  const rSb = await S.post(`/api/app/ohm/aufbau/${sb.d.aufbau.id}/leitung`, { von: 'S1:a1', nach: 'S1:a5', seite: 'unten' });
  assert.equal(rSb.code, 400, 'Steckbrett hat keine Lötseite: seite "unten" abgelehnt');
});

test('Werkbank in Chrome: Ansicht „Unten“, Lötaugen auf der Lötseite, Leitung per Klick und per Ziehen legen, Cmd-Z und Steckplan', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  const neu = await S.post('/api/app/ohm/aufbau', { titel: 'Chrome Lochraster', traeger: 'lochraster' });
  const id = neu.d.aufbau.id;
  await S.post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'widerstand-0207', anker: 'S1:x5y5', werte: { R: '330' } });
  await S.post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'led-5mm-rot', anker: 'S1:x9y7' });

  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  await C.js(`localStorage.setItem('ohmwerk:aufbau', ${JSON.stringify(id)})`);
  await C.sende('Page.reload');
  assert.ok(await C.bis(`document.querySelector('.ow-z[data-id="D1"]') !== null`), 'Lochraster-Aufbau geladen');

  const W = `(await import(location.origin + '/app/bereiche/werkbank.js')).default`;
  const H = `${W}.pruefhilfe()`;
  const maus = (type, [x, y], o = {}) => C.sende('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...o });

  // 1. Knopf „Unten“ vorhanden, anklicken dreht Kamera unter die Platine und bleibt dort
  assert.ok(await C.js(`!!document.querySelector('#ow-ansicht [data-v="unten"]')`), 'Ansicht „Unten“ als Knopf da');
  await C.js(`document.querySelector('#ow-ansicht [data-v="unten"]').click()`);
  await warte(250);
  const cam = await C.js(`(async () => { const h = ${H}; h.w3.orbit.update(); const tr = h.w3.traeger.get('S1')?.k?.children?.[0]; return { y: h.w3.cam.position.y, aktiv: document.querySelector('#ow-ansicht .on')?.dataset.v, hatUnten: !!tr?.material?.[3]?.map, flipY: tr?.material?.[3]?.map?.flipY }; })()`);
  assert.equal(cam.aktiv, 'unten');
  assert.ok(cam.y < -10, `Kamera liegt unter der Platine (y = ${cam.y})`);
  assert.equal(cam.hatUnten, true, 'Unterseite hat Lötaugen-Textur');
  assert.equal(cam.flipY, false, 'Unterseiten-Textur ohne Z-Spiegelung');

  // 2. Werkzeug Leitung: Klick-Klick auf zwei freie Löcher der Lötseite
  await C.js(`document.querySelector('#ow-werkzeuge [data-w="leitung"]').click()`);
  const punktBild = (ref) => C.js(`(async () => { const h = ${H}; const p = h.w3.punkt(${JSON.stringify(ref)}, 'unten'); const q = h.w3.aufsBild(p); const b = h.w3.el.getBoundingClientRect(); return [b.left + q.x, b.top + q.y]; })()`);
  const pA = await punktBild('S1:x5y12'), pB = await punktBild('S1:x12y12');
  const trefferA = await C.js(`(async () => { const h = ${H}; const f = h.w3.fange(${pA[0]}, ${pA[1]}); return f && { art: f.art, ref: f.ref, seite: f.seite }; })()`);
  assert.deepEqual(trefferA, { art: 'loch', ref: 'S1:x5y12', seite: 'unten' }, 'Loch von unten eindeutig getroffen');

  for (const pt of [pA, pB]) {
    await maus('mouseMoved', pt);
    await maus('mousePressed', pt, { buttons: 1, clickCount: 1 });
    await maus('mouseReleased', pt, { buttons: 0, clickCount: 1 });
  }
  assert.ok(await C.bis(`document.querySelector('.ow-z[data-id="L1"]') !== null`), 'L1 per Klick-Klick auf der Unterseite angelegt');
  const l1Info = await C.js(`(async () => { const h = ${H}; const o = h.w3.leitungen.get('L1'); const ys = o?.g?.userData?.punkte?.map((p) => p.y) ?? []; return { seite: o?.l?.seite, von: o?.l?.von, nach: o?.l?.nach, yMin: Math.min(...ys), yMax: Math.max(...ys) }; })()`);
  assert.deepEqual([l1Info.seite, l1Info.von, l1Info.nach], ['unten', 'S1:x5y12', 'S1:x12y12']);
  assert.ok(l1Info.yMin < -1 && l1Info.yMax <= 1.6, `L1 liegt unter der Platine (y ${l1Info.yMin} .. ${l1Info.yMax})`);

  // 3. Ziehen (Drag & Drop) von R1.2 (S1:x9y5) zu D1.A (S1:x9y7) auf der Lötseite mit Vorschau unter der Platine
  const pC = await punktBild('S1:x9y5'), pD = await punktBild('S1:x9y7');
  await maus('mouseMoved', pC);
  await maus('mousePressed', pC, { buttons: 1, clickCount: 1 });
  await maus('mouseMoved', [(pC[0] + pD[0]) / 2, (pC[1] + pD[1]) / 2], { buttons: 1 });
  await maus('mouseMoved', pD, { buttons: 1 });
  const vorschauY = await C.js(`(async () => { const h = ${H}; const pts = h.w3.zug?.userData?.punkte ?? []; return pts.length ? Math.min(...pts.map((p) => p.y)) : null; })()`);
  assert.ok(vorschauY !== null && vorschauY < -1, `Zug-Vorschau liegt unter der Platine (yMin = ${vorschauY})`);
  await maus('mouseReleased', pD, { buttons: 0, clickCount: 1 });
  assert.ok(await C.bis(`document.querySelector('.ow-z[data-id="L2"]') !== null`), 'L2 per Ziehen auf der Lötseite angelegt');
  const l2Info = await C.js(`(async () => { const h = ${H}; const o = h.w3.leitungen.get('L2'); const ys = o?.g?.userData?.punkte?.map((p) => p.y) ?? []; return { seite: o?.l?.seite, yMin: Math.min(...ys), yMax: Math.max(...ys), kol: h.st.kollisionen?.anzahl ?? 0 }; })()`);
  assert.equal(l2Info.seite, 'unten');
  assert.ok(l2Info.yMin < -1 && l2Info.yMax <= 1.6, `L2 liegt unter der Platine (y ${l2Info.yMin} .. ${l2Info.yMax})`);
  assert.equal(l2Info.kol, 0, 'Keine Kollision durch L2 an bestückten Lötaugen');

  // 4. Cmd-Z nimmt L2 zurück, Shift-Cmd-Z stellt L2 auf der Unterseite wieder her
  await taste('z', 'KeyZ', 90, META);
  assert.ok(await C.bis(`document.querySelector('.ow-z[data-id="L2"]') === null`), 'Cmd-Z nimmt L2 zurück');
  await taste('z', 'KeyZ', 90, META | SHIFT);
  assert.ok(await C.bis(`document.querySelector('.ow-z[data-id="L2"]') !== null`), 'Shift-Cmd-Z wiederholt L2');
  assert.equal(await C.js(`(async () => ${H}.w3.leitungen.get('L2')?.l?.seite)()`), 'unten');

  // 5. Steckplan zeigt die Unterseiten-Leitungen an
  await C.js(`document.querySelector('[data-blatt="schaltplan"]').click()`);
  assert.ok(await C.bis(`document.querySelector('.ow-sp [data-ansicht="steck"]') !== null`), 'Schaltplan-Blatt offen');
  await C.js(`document.querySelector('.ow-sp [data-ansicht="steck"]').click()`);
  assert.ok(await C.bis(`document.querySelector('.ow-sp-steck')?.textContent.includes('Unterseite')`), 'Steckplan kennzeichnet Unterseite');

  assert.deepEqual(C.fehler, [], 'Keine Fehler in der Chrome-Konsole');
});

// Falsches Lochformat: Die Meldung nennt das Format des Trägers (Lochraster x1y1 … , Steckbrett a1 … mit Schienen), damit ein Agent nicht rät
test('Fehlermeldung zu einem unbekannten Loch nennt das Format des Trägers', async () => {
  const { lochHinweis } = await import('../werkzeuge/ohmwerk.mjs');
  const lr = lochHinweis({ traeger: [{ id: 'S1', art: 'lochraster', spalten: 30, reihen: 24 }] }, 'S1:e10');
  assert.match(lr, /S1:x1y1 bis S1:x30y24/);
  const sb = lochHinweis({ traeger: [{ id: 'S1', art: 'steckbrett-830' }] }, 'S1:x3y5');
  assert.match(sb, /S1:a1 bis S1:j\d+, Schienen wie S1:[+-]/);
  assert.match(lochHinweis({ traeger: [{ id: 'S1', art: 'lochraster' }] }, 'S9:a1'), /Träger im Aufbau: S1 \(lochraster\)/);
});

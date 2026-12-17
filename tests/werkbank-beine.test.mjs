// Beine biegen in der Werkbank, in Chrome ohne Fenster an einem Probe-Server mit Temp-Ordner, nie an echten Daten. Ohne Chrome übersprungen.
//  1. Inspektor einer LED: Abschnitt „Beine“ mit Rechnung je Bein, Pfeile verschieben den Körper um 0,5 mm, die Löcher bleiben.
//  2. Das Gehäuse bleibt erhalten, nur die Beine werden neu gezeichnet. Ohne Datei ist der Ersatz markiert. Cmd-Z nimmt die Biegung zurück.
//  3. „Biegen …“ mit zu weitem Versatz: Das Blatt nennt die Rechnung, gespeichert wird nichts.
//  4. Kollisionsknopf: „Beine biegen“ löst die Kollision, die Löcher bleiben.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeServer, probeChrome, chrome, warte } from './probe-cdp.mjs';

const S1 = { id: 'S1', typ: 'steckbrett-830', art: 'steckbrett-830', name: 'Steckbrett', lage: { x: 0, z: 0, drehung: 0 } };
const led = (id, a, k) => ({ id, typ: 'led-5mm-rot', modell: 'led', werte: { farbe: { wert: 'rot', quelle: 'katalog' } }, pins: { A: `S1:${a}`, K: `S1:${k}` } });
const zwei = { ohmwerk: 1, titel: 'Zwei LEDs eng', traeger: [S1], bauteile: [led('D1', 'c5', 'c6'), led('D2', 'd6', 'd7')], leitungen: [], messungen: [], masse: [] };
let S, C;
const farben = ['rot', 'gruen', 'gelb', 'blau'];
const datei = (farbe) => `Elektronik/led-5mm/led_5mm_${farbe}.glb`;
const quelle = (farbe) => [new URL('../assets/' + datei(farbe), import.meta.url), new URL('../bauteile/modelle/' + datei(farbe), import.meta.url)].find(existsSync) ?? null;
const vorhanden = (farbe) => !!quelle(farbe);
before(async () => {
  if (!chrome()) return;
  const feld = JSON.parse(readFileSync(new URL('./beispiele/kollision/led-feld-9v.json', import.meta.url), 'utf8'));
  const eng = { ...zwei, bauteile: [{ ...zwei.bauteile[0], biegung: { versatz_mm: [2.1, 0], hoehe_mm: 3.75 } }] };
  S = await probeServer({ lager: { zwei, feld, eng } });
  // Nur die vier geprüften Modelldateien in die isolierte Probe geben. Der Test läuft auch ohne lokales Modellarchiv.
  mkdirSync(join(S.tmp, 'assets/Elektronik/led-5mm'), { recursive: true });
  for (const f of farben) { const q = quelle(f); if (q) copyFileSync(q, join(S.tmp, 'assets', datei(f))); }
  C = await probeChrome(S.basis, S.tmp);
});
after(async () => { await C?.ende(); await S?.ende(); });
const teil = async (id) => (await (await fetch(`${S.basis}/api/app/ohm/aufbau/zwei`)).json()).aufbau.bauteile.find((b) => b.id === id);
const taste = async (key, code, vk, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await C.sende('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers }); };

test('Werkbank: Beine biegen im Inspektor, Modellstatus, Cmd-Z, klare Meldung, Kollision durch Biegen lösen', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  await C.js(`localStorage.setItem('ohmwerk:aufbau','zwei')`); await C.sende('Page.reload');
  assert.ok(await C.bis(`document.querySelectorAll('#links .ow-z').length >= 2`), 'Aufbau geladen');
  const W = `(await import(location.origin + '/app/bereiche/werkbank.js')).default`;
  await C.js(`(async () => ${W}.pruefhilfe().waehle({ art: 'teil', id: 'D1' }))()`);
  assert.ok(await C.bis(`!!document.querySelector('#ow-beine')`), 'Abschnitt Beine im Inspektor');
  const d1 = `${W}.pruefhilfe().w3.teile.get('D1')`;
  assert.ok(await C.bis(`${d1}?.modell === ${vorhanden('rot')}`), 'Modell geladen oder Ersatz kenntlich');
  const text = await C.js(`document.querySelector('#rechts').innerText`);
  // 24,5 − 3 − 3,75 + (4 − π) · 0,375 = 18,0719… mm. Auf volle Hundertstel abrunden.
  assert.match(text, /Reichweite\s*bis 18,07 mm Versatz bei 3,75 mm Höhe\s*Bein K/);
  assert.match(text, vorhanden('rot') ? /3D-Körper\s*geprüft/ : /3D-Körper\s*Ersatz/);
  const pins = (await teil('D1')).pins;
  // 1. Pfeil links: 0,5 mm in x −, Höhe 3,75 mm (3 mm bis zur ersten Biegung plus zwei Bögen mit 0,375 mm Radius in der Drahtmitte)
  await C.js(`document.querySelector('#ow-beine [data-schub="-1,0"]').click()`);
  assert.ok(await C.bis(`${d1}?.teil.biegung?.versatz_mm[0] === -0.5 && ${d1}.modell === ${vorhanden('rot')}`), 'verschobene LED in der Werkbank');
  assert.deepEqual((await teil('D1')).biegung, { versatz_mm: [-0.5, 0], hoehe_mm: 3.75 }); assert.deepEqual((await teil('D1')).pins, pins, 'Löcher bleiben');
  assert.ok(await C.bis(`${d1}?.g.userData.gebogen && ${d1}.modell === ${vorhanden('rot')} && /gebogen/.test(document.querySelector('#rechts').innerText)`), 'neue Biegung fertig');
  const nachBiegen = await C.js(`document.querySelector('#rechts').innerText`);
  // 3 + 3,75 − 2 · 0,375 · sin θ + 2 · 0,375 · θ mit cos θ = 1 − 0,5 / 0,75: 3 + 3,966 = 6,97 mm
  assert.match(nachBiegen, /Bein A\s*6,97 mm von 27 mm\s*Rest 20,03 mm/);
  assert.match(nachBiegen, vorhanden('rot') ? /berechneten Beinen/ : /Modelldatei fehlt/);
  if (vorhanden('rot')) {
    const teile = await C.js(`(async () => { const t = ${W}.pruefhilfe().w3.teile;
      const hat = (id, name) => !!t.get(id).g.getObjectByName(name);
      return ['Gehaeuse', 'Chip', 'Beine', 'Bein_A', 'Bein_K'].map(name => [hat('D1', name), hat('D2', name)]); })()`);
    assert.deepEqual(teile, [[true, true], [true, true], [false, true], [true, false], [true, false]], 'nur D1 hat neue Beine, keine Doppelung');
  }
  // 2. Cmd-Z nimmt die Biegung zurück
  await C.js(`document.activeElement?.blur()`);
  await taste('z', 'KeyZ', 90, 4);
  // Die Datei ändert sich vor der Antwort des Rechenkerns. Erst weiterklicken, wenn die Szene
  // und der Inspektor denselben zurückgenommenen Stand zeigen, sonst kann der Schreibschutz noch greifen.
  assert.ok(await C.bis(`${d1}?.modell === ${vorhanden('rot')} && !${d1}.teil.biegung && !${d1}.g.userData.gebogen &&
    document.querySelector('#ow-beine') && !document.querySelector('#ow-gerade') && document.querySelector('#ow-kollision')`), 'Rückgängig auch im Fenster sichtbar');
  assert.equal((await teil('D1')).biegung, undefined, 'Cmd-Z: Beine wieder gerade');
  // 3. Biegen … mit 25 mm: Meldung im Blatt, nichts gespeichert
  assert.ok(await C.bis(`!!document.querySelector('#ow-biegen')`));
  await C.js(`document.querySelector('#ow-biegen').click()`);
  assert.ok(await C.bis(`!!document.querySelector('.vl-blatt #blatt-x')`));
  await C.js(`(() => { const b = document.querySelector('.vl-blatt'); b.querySelector('#blatt-x').value = '25'; b.querySelector('[data-ok]').click(); })()`);
  assert.ok(await C.bis(`!document.querySelector('.vl-blatt-fehler').hidden`), 'Fehler im Blatt');
  assert.match(await C.js(`document.querySelector('.vl-blatt-fehler').textContent`), /Bein A reicht nicht: 3 im Loch \+ 3,75 Höhe \+ 25 Versatz − 0,32 durch die Bögen = 31,43 mm; belegt 27 mm/);
  await C.js(`document.querySelector('.vl-blatt [data-zu]').click()`);
  assert.equal((await teil('D1')).biegung, undefined);
  // 4. Kollisionsknopf → „Beine biegen“
  assert.ok(await C.bis(`!!document.querySelector('#ow-kollision')`), 'Kollision angezeigt');
  await C.js(`document.querySelector('#ow-kollision').click()`);
  assert.ok(await C.bis(`[...document.querySelectorAll('.km button')].some((b) => b.textContent.includes('Beine biegen'))`));
  await C.js(`[...document.querySelectorAll('.km button')].find((b) => b.textContent.includes('Beine biegen')).click()`);
  const geloest = await C.bis(`!document.querySelector('#ow-kollision') && ${W}.pruefhilfe().st.kollisionen?.anzahl === 0 &&
    [...${W}.pruefhilfe().w3.teile.values()].some(t => t.g.userData.gebogen && t.modell === ${vorhanden('rot')})`);
  if (!geloest) assert.fail('Lösung der Kollision fehlt. ' + await C.js(`(async () => {
    const s = ${W}.pruefhilfe().st;
    return JSON.stringify({ kollisionen: s.kollisionen, meldung: s.fehler, teile: s.aufbau.bauteile.map(t => [t.id, t.biegung]) });
  })()`));
  const nach = (await (await fetch(`${S.basis}/api/app/ohm/aufbau/zwei`)).json()).aufbau;
  assert.equal(nach.bauteile.filter((b) => b.biegung).length, 1); assert.deepEqual(nach.bauteile.map((b) => b.pins), zwei.bauteile.map((b) => b.pins), 'Löcher bleiben');
  // Bild für die Durchsicht (nur mit OHMWERK_BILD=<Datei>, nicht im Projekt)
  if (process.env.OHMWERK_BILD) {
    const id = nach.bauteile.find((b) => b.biegung).id;
    for (const art of ['schraeg', 'vorn', 'oben']) {
      await C.js(`(async () => { const h = ${W}.pruefhilfe(); h.waehle({ art: 'teil', id: '${id}' }); const m = h.w3.mitteVon('${id}'), r = 9;
        h.w3.ansicht('${art}', { ziel: { min: { x: m.x - r, y: m.y - 14, z: m.z - r }, max: { x: m.x + r, y: m.y + 2, z: m.z + r }, getCenter: (v) => v.set(m.x, m.y - 6, m.z) } }); })()`); await warte(600);
      const b = await C.sende('Page.captureScreenshot', { format: 'png' }); writeFileSync(process.env.OHMWERK_BILD.replace(/\.png$/, `-${art}.png`), Buffer.from(b.result.data, 'base64'));
    }
  }
  assert.deepEqual(C.fehler, [], 'keine Fehler in der Konsole');
});

test('LED-Modelle in vier Lagen: Flansch und Pins deckungsgleich, Leuchten nach dem Laden, Ersatz bei falschem Raster', {
  skip: !chrome() ? 'Chrome fehlt' : !farben.every(vorhanden) && 'Lokale LED-Modelle fehlen',
}, async () => {
  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  const w = `(await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe().w3`;
  assert.ok(await C.bis(`${w}?.katalog?.has('led-5mm-rot')`));
  const orte = [['a1', 'a2'], ['b8', 'c8'], ['c15', 'c14'], ['d22', 'c22']];
  const teile = farben.map((f, i) => ({ ...led('D' + i, ...orte[i]), typ: 'led-5mm-' + f, biegung: { versatz_mm: [1, -1.5], hoehe_mm: 6 } }));
  teile.push({ ...led('D4', 'a30', 'a32'), biegung: { versatz_mm: [-1, 0], hoehe_mm: 6 } });
  // Nur im Bild der Probe. Die Rechnung liegt vor, bevor die vier Modelldateien geladen sind.
  await C.js(`(async () => { const w = ${w}, bauteile = ${JSON.stringify(teile)};
    w.setze({ traeger: [${JSON.stringify(S1)}], bauteile }, w.katalog);
    w.waehle(null);
    w.ergebnis({ bauteile: bauteile.map(b => ({ id: b.id, zustand: 'leitet', groessen: [{name:'I', wert:0.01}] })) });
  })()`);
  assert.ok(await C.bis(`${w}.teile.has('D4') && [...${w}.teile.values()].every(t => t.modell !== undefined) && !${w}.nachModell`));
  const daten = await C.js(`(async () => { const w = ${w};
    return [...w.teile.values()].map(({ g, modell, teil }) => {
      if (!modell) return 'Ersatz';
      const anker = n => g.getObjectByName(n).getWorldPosition(g.position.clone());
      const pin = n => w.punkt(teil.pins[n]);
      const versatz = ['A', 'K'].map(n => { const p = anker('AUSTRITT_' + n), a = pin(n); return [p.x - a.x, p.z - a.z]; });
      const flansch = anker('ANKER_FLANSCH').y - pin('A').y;
      const licht = g.getObjectByName('Gehaeuse').material.emissiveIntensity;
      return [g.userData.modell.fassung, ...versatz.flat().map(x => +x.toFixed(3)), +flansch.toFixed(3), licht > 0];
    });
  })()`);
  assert.deepEqual(daten, [...farben.map(f => [f, 1, -1.5, 1, -1.5, 6, true]), 'Ersatz']);
  assert.deepEqual(C.fehler, []);
});

test('Inspektor meldet Ersatz, wenn die lokale Modelldatei fehlt', { skip: !chrome() && 'Chrome fehlt' }, async () => {
  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  const h = `(await import('/app/bereiche/werkbank.js')).default.pruefhilfe()`;
  assert.ok(await C.bis(`${h}.w3?.teile.has('D1')`));
  await C.js(`(async () => {
    const { w3, waehle } = ${h}, { modelleSetzen } = await import('/app/ohm/modelle3d.js');
    const { modelle } = await (await fetch('/api/app/ohm/bauteile?nur=katalog')).json();
    modelle.modelle.find(m => m.id === 'led-5mm').fassungen.find(f => f.id === 'rot').glb = 'fehlt.glb';
    modelleSetzen(modelle);
    waehle({ art: 'teil', id: 'D1' });
    w3.teilBauen(w3.teile.get('D1').teil);
  })()`);
  assert.ok(await C.bis(`${h}.w3.teile.get('D1')?.modell === false && document.querySelector('#rechts').innerText.includes('Modelldatei fehlt')`));
  assert.match(await C.js(`document.querySelector('#rechts').innerText`), /3D-Körper\s*Ersatz/);
  assert.deepEqual(C.fehler, []);
});

async function oeffne(id) {
  await C.sende('Page.navigate', { url: S.basis + '/app/?bereich=werkbank&leiste=aus' });
  assert.ok(await C.bis(`location.origin === '${S.basis}' && !!document.querySelector('#ow-werkzeuge')`));
  await C.js(`localStorage.setItem('ohmwerk:aufbau','${id}')`);
  await C.sende('Page.reload');
  const h = `(await import('/app/bereiche/werkbank.js')).default.pruefhilfe()`;
  assert.ok(await C.bis(`${h}.st?.id === '${id}' && !!document.querySelector('#ow-kollision')`), id);
  return h;
}

test('Beinabstand im Inspektor, am Knopf und an beiden betroffenen Löchern', { skip: !chrome() && 'Chrome fehlt' }, async () => {
  const h = await oeffne('eng');
  await C.js(`(async () => ${h}.waehle({ art: 'teil', id: 'D1' }))()`);
  assert.match(await C.js(`document.querySelector('#rechts').innerText`), /möglicher Kurzschluss/);
  assert.match(await C.js(`document.querySelector('#ow-kollision').title`), /Achsabstand 0,657 mm/);
  assert.equal(await C.js(`(async () => ${h}.w3.marken.children.find(x => x.userData.gruppe === 'kollision')?.count)()`), 2);
});

test('Vollständiges LED-Feld: letzte LED beschriftet, Steckbrücken umstecken, 18 Biegungen und zwei getrennte Schritte zurück', { skip: !chrome() && 'Chrome fehlt' }, async () => {
  const h = await oeffne('feld');
  const lesen = async () => (await S.get('/api/app/ohm/aufbau/feld')).d.aufbau;
  const alt = await lesen();
  await C.js(`(async () => ${h}.waehle({ art: 'teil', id: 'D34' }))()`);
  assert.ok(await C.bis(`document.querySelector('.ow-marke.on b')?.textContent === 'D34'`), 'die gewählte LED hat Vorrang');
  // 18 LED-Paare mit gemeinsamer Spalte und 18 Brücken mit einem Ende neben einem LED-Kragen (die Wege weichen sonst selbst aus,
  // public/ohm/wege.js). Erst die Brücken: Jede steckt ihr Ende im selben Streifen außerhalb des Kragens um.
  assert.ok(await C.bis(`${h}.st.kollisionen.anzahl === 36`), '36 Kollisionen am Anfang');
  await C.js(`document.querySelector('#ow-kollision').click()`);
  const bruecken = `[...document.querySelectorAll('.km button')].find(b => b.textContent.includes('Steckbrücken ausweichen'))`;
  assert.ok(await C.bis(bruecken)); await C.js(bruecken + '.click()');
  assert.ok(await C.bis(`${h}.st.kollisionen.anzahl === 18`), 'Brücken umgesteckt, die Körper bleiben');
  const umgesteckt = (await lesen()).leitungen;
  assert.notDeepEqual(umgesteckt, alt.leitungen);
  // Dann die LEDs: Biegen nimmt je Paar eine aus dem Weg der anderen
  await C.js(`document.querySelector('#ow-kollision').click()`);
  const knopf = `[...document.querySelectorAll('.km button')].find(b => b.textContent.includes('Beine biegen'))`;
  assert.ok(await C.bis(knopf)); await C.js(knopf + '.click()');
  const zahl = `[...${h}.w3.teile.values()].filter(t => t.g.userData.gebogen).length`;
  assert.ok(await C.bis(`${h}.st.kollisionen.anzahl === 0 && ${zahl} === 18 && !${h}.w3.nachModell && !document.querySelector('#ow-kollision')`), '18 Teile versetzt, nichts mehr gemeldet');
  const neu = await lesen();
  assert.deepEqual(neu.bauteile.map(t => t.pins), alt.bauteile.map(t => t.pins));
  assert.deepEqual(neu.leitungen.map(({ laenge_mm, ...l }) => l), umgesteckt.map(({ laenge_mm, ...l }) => l), 'Biegen steckt keine Brücke um');
  await C.js(`(async () => ${h}.waehle({ art: 'leitung', id: '${neu.leitungen[0].id}' }))()`);
  await C.js(`document.querySelector('#ow-mechanik summary').click()`);
  assert.ok(await C.bis(`document.querySelector('#ow-mechanik [data-befund]')?.innerText.includes('Radius')`), 'Brückenradius wird am gewählten Teil geprüft');
  await C.js('document.activeElement?.blur()');
  await taste('z', 'KeyZ', 90, 4);
  assert.ok(await C.bis(`${h}.st.kollisionen.anzahl === 18 && ${zahl} === 0`), 'nur der Biegeschritt zurück');
  assert.deepEqual((await lesen()).leitungen.map(({ laenge_mm, ...l }) => l), umgesteckt.map(({ laenge_mm, ...l }) => l));
  await C.js('document.activeElement?.blur()');
  await taste('z', 'KeyZ', 90, 4);
  assert.ok(await C.bis(`${h}.st.kollisionen.anzahl === 36 && ${zahl} === 0`), 'auch der Brückenschritt zurück');
  assert.deepEqual((await lesen()).bauteile, alt.bauteile);
  assert.deepEqual((await lesen()).leitungen.map((l) => [l.id, l.von, l.nach]), alt.leitungen.map((l) => [l.id, l.von, l.nach]));
  assert.deepEqual(C.fehler, []);
});

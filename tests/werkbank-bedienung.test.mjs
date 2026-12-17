// Bedienung der Werkbank nach Apple HIG und etablierten Elektronik-Editoren (Quellen in docs/BEDIENUNG.md). In Chrome ohne Fenster an einem
// Probe-Server mit Kopien im Temp-Ordner (LED-Feld 9 V, Zwei LEDs), nie an echten Daten. Ohne Chrome übersprungen.
//  1. Cmd-Z nimmt den letzten Schritt des Menschen zurück, nicht den neueren des Agenten; Shift-Cmd-Z wiederholt. Hat ein Textfeld den Fokus, gehört
//     Cmd-Z dem Feld: am Aufbau ändert sich nichts.
//  2. Rechtsklick ohne Bewegung bricht eine angefangene Leitung ab (kein Menü, nichts gespeichert); Esc ebenso.
//  3. Nach einem Werkzeug eines Agenten springt die Werkbank zu dessen Aufbau, aber nicht, während der Mensch gerade arbeitet.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeServer, probeChrome, chrome, warte } from './probe-cdp.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const feld = JSON.parse(readFileSync(join(wurzel, 'tests', 'beispiele', 'kollision', 'led-feld-9v.json'), 'utf8'));
const zwei = JSON.parse(readFileSync(join(wurzel, 'tests', 'beispiele', 'lager', 'zwei-leds', 'aufbau.json'), 'utf8'));
let S, C;
before(async () => { if (!chrome()) return; S = await probeServer({ lager: { feld, zwei } }); C = await probeChrome(S.basis, S.tmp); });
after(async () => { await C?.ende(); await S?.ende(); });

const taste = async (key, code, vk, modifiers = 0) => {
  for (const type of ['rawKeyDown', 'keyUp']) await C.sende('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
};
const META = 4, SHIFT = 8;
const name = async (id) => (await (await fetch(`${S.basis}/api/app/ohm/aufbau/feld`)).json()).aufbau.bauteile.find((b) => b.id === id).name;

test('Werkbank in Chrome: Cmd-Z nur eigene Schritte, Textfeld behält sein Rückgängig, Rechtsklick bricht ab, kein Wegspringen beim Arbeiten', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  await C.sende('Page.navigate', { url: `${S.basis}/app/?bereich=werkbank&leiste=aus` });
  await C.js(`localStorage.setItem('ohmwerk:aufbau','feld')`); await C.sende('Page.reload');
  assert.ok(await C.bis(`document.querySelectorAll('#links .ow-z').length > 50`), 'LED-Feld geladen');
  const W = `(await import(location.origin + '/app/bereiche/werkbank.js')).default`;

  // 3. Ohne Bedienung springt sie zum Aufbau, den ein Agent geändert hat
  await C.js(`(async () => ${W}.aktualisieren('zwei/R1'))()`);
  assert.equal(await C.js(`(async () => ${W}.pruefhilfe().st.id)()`), 'zwei', 'ohne laufende Arbeit: zum geänderten Aufbau');
  await C.js(`(async () => ${W}.zustandSetzen({ aufbau: 'feld' }))()`);
  assert.ok(await C.bis(`document.querySelectorAll('#links .ow-z').length > 50`));
  // Der Mensch bedient die Bühne (Mausrad); ein Agent ändert gleich danach den anderen Aufbau: die Werkbank bleibt
  await C.js(`document.querySelector('.ow-flaeche').dispatchEvent(new WheelEvent('wheel', { deltaY: 0, bubbles: true }))`);
  await C.js(`(async () => ${W}.aktualisieren('zwei/D1'))()`);
  assert.equal(await C.js(`(async () => ${W}.pruefhilfe().st.id)()`), 'feld', 'während der Arbeit kein Wegspringen');

  // 1. Mensch ändert D1 (aus dem Fenster), Agent danach D2 (Kopf der Werkzeuge)
  const vorher1 = await name('D1'), vorher2 = await name('D2');
  await C.js(`(async () => { const g = await import(location.origin + '/app/gemeinsam.js'); const a = (await g.api('/api/app/ohm/aufbau/feld')).aufbau; await g.post('/api/app/ohm/aufbau/feld/bauteil/D1', { basis: a.basis, name: 'Mensch' }); })()`);
  const a = (await (await fetch(`${S.basis}/api/app/ohm/aufbau/feld`)).json()).aufbau;
  const r = await fetch(`${S.basis}/api/app/ohm/aufbau/feld/bauteil/D2`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-engine-aktion': 'probe', Origin: S.basis, 'Sec-Fetch-Site': 'same-origin', ...(await import('./fenster-kopf.mjs')).fenster(S.basis) }, body: JSON.stringify({ basis: a.basis, name: 'Agent' }) });
  assert.equal(r.status, 200);
  assert.ok(await C.bis(`document.querySelector('#links .ow-z[data-id="D1"]')?.textContent.includes('Mensch')`), 'Werkbank zeigt den neuen Stand');
  // Textfeld mit Fokus: Cmd-Z gehört dem Feld
  await C.js(`(() => { const f = Object.assign(document.createElement('input'), { id: 'probe-feld', value: 'abc' }); document.querySelector('#rechts').append(f); f.focus(); })()`);
  const nrVorher = (await (await fetch(`${S.basis}/api/app/ohm/aufbau/feld/verlauf`)).json()).nr;
  await taste('z', 'KeyZ', 90, META); await warte(400);
  assert.equal((await (await fetch(`${S.basis}/api/app/ohm/aufbau/feld/verlauf`)).json()).nr, nrVorher, 'Fokus im Textfeld: Aufbau unverändert');
  await C.js(`document.getElementById('probe-feld').remove()`);
  await taste('z', 'KeyZ', 90, META);
  assert.ok(await C.bis(`document.querySelector('#links .ow-z[data-id="D1"]') && !document.querySelector('#links .ow-z[data-id="D1"]').textContent.includes('Mensch')`), 'Cmd-Z hat D1 zurückgenommen');
  assert.equal(await name('D1'), vorher1); assert.equal(await name('D2'), 'Agent', 'Schritt des Agenten bleibt');
  await taste('z', 'KeyZ', 90, META | SHIFT);
  assert.ok(await C.bis(`document.querySelector('#links .ow-z[data-id="D1"]')?.textContent.includes('Mensch')`), 'Shift-Cmd-Z wiederholt');
  assert.notEqual(vorher2, 'Agent');

  // 2. Leitung anfangen, Rechtsklick ohne Bewegung bricht ab
  const start = await C.js(`(async () => { const h = ${W}.pruefhilfe(); h.werkzeug('leitung'); h.antippen({ art: 'loch', ref: 'S1:j60', punkt: null, streifen: [] }, {}); return h.st.leitungStart; })()`);
  assert.equal(start, 'S1:j60', 'Leitung angefangen');
  // eine Stelle, an der wirklich die Bühne oben liegt (nicht die schwebenden Leisten)
  const box = await C.js(`(() => { const f = document.querySelector('.ow-flaeche'), r = f.getBoundingClientRect(); for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.6], [0.7, 0.4], [0.2, 0.3]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; if (document.elementFromPoint(x, y) === f) return { x, y }; } return null; })()`);
  assert.ok(box, 'freie Stelle auf der Bühne');
  for (const type of ['mousePressed', 'mouseReleased']) await C.sende('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'right', buttons: type === 'mousePressed' ? 2 : 0, clickCount: 1 });
  await warte(300);   // contextmenu kommt im selben Ereignislauf wie mouseReleased; 300 ms reichen auch einem langsamen Lauf
  assert.equal(await C.js(`(async () => ${W}.pruefhilfe().st.leitungStart)()`), null, 'Rechtsklick hat die Leitung abgebrochen');
  assert.equal(await C.js(`!!document.querySelector('.kontextmenue, .menue')`), false, 'kein Menü während des Abbruchs');
  // Esc ebenso
  await C.js(`(async () => { const h = ${W}.pruefhilfe(); h.antippen({ art: 'loch', ref: 'S1:j61', punkt: null, streifen: [] }, {}); })()`);
  await taste('Escape', 'Escape', 27);
  assert.equal(await C.js(`(async () => ${W}.pruefhilfe().st.leitungStart)()`), null, 'Esc bricht ab');
  assert.deepEqual(C.fehler, [], 'keine Fehler in der Konsole');
});

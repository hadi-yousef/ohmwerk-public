// Farben: Server, 3D, Oberfläche und die Beschreibung des Werkzeugs leitung_ziehen kennen dieselben Leitungsfarben, und jede
// LED-Farbe des Katalogs hat eine Farbe. Anlass: Die Werkbank hatte eine eigene Tabelle mit 7 der 10 Leitungsfarben. Eine violette, graue oder
// braune Steckbrücke (von einem Agenten oder der Befehlszeile) stand mit Grau in Gliederung und Inspektor und fehlte in der Farbwahl
// (docs/archiv/BUGS-ERLEDIGT.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEITUNGSFARBEN, LED_FARBEN, alsHex } from '../public/ohm/farben.js';
import { FARBEN } from '../werkzeuge/ohmwerk.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (p) => readFileSync(join(wurzel, p), 'utf8');

test('Server erlaubt genau die Leitungsfarben, die 3D und Oberfläche zeichnen', () => {
  assert.deepEqual(FARBEN, Object.keys(LEITUNGSFARBEN));
  assert.equal(FARBEN.length, 10);
});

test('Werkzeug leitung_ziehen nennt dieselben Farben', () => {
  const texte = [];
  JSON.parse(lies('engine.json'), (k, v) => { if (k === '?farbe' && typeof v === 'string') texte.push(v); return v; });
  assert.ok(texte.length >= 1, 'kein Feld „?farbe“ in engine.json');
  for (const t of texte) assert.deepEqual(t.split(',').map((s) => s.trim()), Object.keys(LEITUNGSFARBEN));
});

test('Oberfläche und 3D holen die Farben aus farben.js statt aus eigenen Tabellen', () => {
  for (const p of ['public/bereiche/werkbank.js', 'public/ohm/teile3d.js']) {
    const t = lies(p);
    assert.match(t, /from '\.\.?\/(ohm\/)?farben\.js'/, `${p} holt farben.js nicht`);
    assert.doesNotMatch(t, /\brot:\s*['"]?(#|0x)[0-9a-f]/i, `${p} hat wieder eine eigene Farbtabelle`);
  }
});

test('Jede LED-Farbe des Katalogs hat eine Farbe in 3D und Oberfläche', () => {
  const leds = (JSON.parse(lies('bauteile/katalog.json')).bauteile ?? []).filter((b) => b.modell === 'led');
  assert.ok(leds.length > 0, 'keine LED im Katalog');
  for (const b of leds) {
    const f = b.werte?.farbe?.wert ?? b.werte?.farbe;
    assert.ok(Object.hasOwn(LED_FARBEN, f), `${b.typ}: Farbe „${f}“ fehlt in LED_FARBEN`);
  }
});

test('alsHex schreibt CSS-Farben mit sechs Stellen', () => {
  assert.equal(alsHex(0xd12b2b), '#d12b2b');
  assert.equal(alsHex(0x00ff00), '#00ff00');
  assert.equal(alsHex(0x000000), '#000000');
});

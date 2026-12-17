// Bilder im Agent-Chat: nur Bilder aus ausgabe/, Titel bleibt Text, fremde Adressen werden kein Bild
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textHtml } from '../public/text-format.js';

test('Bild aus ausgabe/ wird gezeigt', () => {
  const h = textHtml('Entwurf:\n![B: Nachtblau](ausgabe/werkstatt/dunkel-blau/b-lager.png)');
  assert.match(h, /<img class="vl-chatbild" src="\/datei\/ausgabe\/werkstatt\/dunkel-blau\/b-lager\.png" alt="B: Nachtblau"/);
});

test('Titel mit HTML bleibt Text, Unterstriche im Pfad bleiben', () => {
  const h = textHtml('![<b>x</b>](ausgabe/a_b_c.jpg)');
  assert.ok(!h.includes('<b>x</b>'));
  assert.match(h, /src="\/datei\/ausgabe\/a_b_c\.jpg"/);
});

test('Keine Bilder von außen oder ohne Bildendung', () => {
  for (const t of ['![x](https://example.com/a.png)', '![x](/etc/a.png)', '![x](ausgabe/a.txt)', '![x](lager/a.png)']) assert.ok(!textHtml(t).includes('<img'), t);
});

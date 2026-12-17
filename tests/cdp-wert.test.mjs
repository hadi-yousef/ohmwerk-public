// Antworten von Runtime.evaluate lesen: Ein Fehler des Protokolls und eine Ausnahme in der Seite kommen getrennt und mit
// Ursache als Fehler, nicht als leerer Wert. Sonst meldete der Browsertest nach dem Neuladen nur „undefined statt 200“.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cdpWert } from './cdp-wert.mjs';

test('cdpWert: Wert, Protokollfehler und Ausnahme in der Seite getrennt (F-170)', () => {
  assert.equal(cdpWert({ id: 1, result: { result: { type: 'number', value: 200 } } }), 200);
  assert.equal(cdpWert({ id: 1, result: { result: { type: 'undefined' } } }), undefined, 'ein Ausdruck ohne Wert bleibt erlaubt');
  assert.throws(() => cdpWert({ id: 2, error: { code: -32000, message: 'Execution context was destroyed.' } }, 'Anfrage'),
    (e) => /Protokoll/.test(e.message) && /-32000/.test(e.message) && /context was destroyed/.test(e.message) && /Anfrage/.test(e.message));
  assert.throws(() => cdpWert({ id: 3, result: { result: { type: 'object' }, exceptionDetails: { text: 'Uncaught (in promise)', exception: { description: 'TypeError: Failed to fetch' } } } }, 'Anfrage'),
    (e) => /Ausnahme in der Seite/.test(e.message) && /Failed to fetch/.test(e.message) && !/Protokoll/.test(e.message));
  assert.throws(() => cdpWert({ id: 4, result: { result: {}, exceptionDetails: { text: 'Uncaught' } } }), /Ausnahme in der Seite: Uncaught/, 'ohne Beschreibung: der Text');
  assert.throws(() => cdpWert(undefined), /keine Antwort/);
});

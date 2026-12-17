import test from 'node:test';
import assert from 'node:assert/strict';
import { wahlkarten } from '../public/bausteine/wahlkarten.js';

test('Fehler am Wahlknopf bleibt bei geschlossener Freitextbox und nach Neuzeichnen sichtbar', async (t) => {
  const offen = [{ id: 'farbe', titel: 'Blau?', status: 'offen', erstellt: 1, bilder: [], wahl: [{ k: 'Ja' }] }];
  const host = { classList: { add() {} }, querySelectorAll: () => [], querySelector: () => ({}),
    addEventListener(art, fn) { this[art] = fn; } };
  t.mock.method(globalThis, 'fetch', async (_url, opt) => ({ json: async () => opt.method === 'POST'
    ? { fehler: 'Speichern <fehlgeschlagen>' } : { offen } }));
  const vorher = globalThis.CSS;
  globalThis.CSS ??= { escape: s => s };
  t.after(() => { if (!vorher) delete globalThis.CSS; });
  const karte = wahlkarten(host);
  karte.setzen({ offen });
  host.click({ target: { closest: s => s === '[data-wahl]' && { dataset: { f: 'farbe', wahl: 'Ja' } } } });
  await new Promise(resolve => setImmediate(resolve));
  karte.setzen({ offen: [{ ...offen[0], erstellt: 2 }] });
  assert.match(host.innerHTML, /role="alert"[^>]*>Speichern &lt;fehlgeschlagen&gt;</);
  assert.match(host.innerHTML, /class="wk-frei" hidden/);
});

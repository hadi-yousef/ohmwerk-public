// Inspektor der Simulation (kern/RECHENWERK.md Abschnitt 12): ICs mit Ersatzschaltung und nicht simulierte Teile.
// Nie „vollständig gelöst“ zeigen, wenn ein Teil nicht simuliert ist; ohne Ergebnis kein Modell-Kennzeichen raten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elementeText, modelleListeHtml, statusKarteHtml } from '../public/ohm/sim-inspektor.js';

const aufbau = { bauteile: [{ id: 'U1', typ: 'lm358', modell: 'ic' }, { id: 'U2', typ: 'wl431-platzhalter', modell: 'verbinder' }, { id: 'D1', typ: 'led-5mm-rot', modell: 'led' }] };
const sim = {
  art: 'tran', zustand: 'geloest', dauer_ms: 1.2, zeit: [0, 1e-4, 2e-4],
  nicht_simuliert: [{ bauteil: 'U2', typ: 'wl431-platzhalter', grund: 'Funktion nicht simuliert, kein Rechenmodell' }],
  bauteile: [
    { id: 'U1', modell: 'ic', modellstufe: 'ersatzschaltung', grund_modellstufe: 'Texas Instruments, LMx58 (SLOS068AB)', elemente: [{ id: 'U1/A', modell: 'opv', modellstufe: 'spice' }, { id: 'U1/B', modell: 'opv', modellstufe: 'spice' }] },
    { id: 'U2', modell: 'verbinder', modellstufe: 'linear', grund_modellstufe: 'Ideale Verbindungen' },
    { id: 'D1', modell: 'led', modellstufe: 'spice', grund_modellstufe: 'SPICE2-Diodenmodell' },
  ],
};

test('Elemente einer Ersatzschaltung kurz zusammengefasst', () => {
  assert.equal(elementeText(sim.bauteile[0].elemente), '2 × OPV');
  assert.equal(elementeText([{ modell: 'widerstand' }, { modell: 'widerstand' }, { modell: 'widerstand' }, { modell: 'kippstufe' }]), '3 × Widerstände · 1 × Kippstufe');
  assert.equal(elementeText([]), '');
});

test('Statuskarte: gelöst mit nicht simuliertem Teil ist orange und nennt das Teil', () => {
  const h = statusKarteHtml(sim, 'fertig');
  assert.match(h, /ow-sim-status offen/);
  assert.match(h, /1 Teil nicht simuliert/);
  assert.match(h, /U2 · wl431-platzhalter/);
  const ganz = statusKarteHtml({ ...sim, nicht_simuliert: [] }, 'fertig');
  assert.match(ganz, /ow-sim-status ok/);
  assert.match(ganz, /Zeitbereich gelöst/);
});

test('Modelle je Bauteil: Ersatzschaltung mit Elementen, nicht simuliert orange, LED nach Ergebnis statt geraten', () => {
  const h = modelleListeHtml(sim, aufbau, () => null);
  const zeile = (id) => h.split('data-modell-teil=').find((z) => z.startsWith(`"${id}"`)) ?? '';
  assert.match(zeile('U1'), /Ersatzschaltung/);
  assert.match(zeile('U1'), /2 × OPV/);
  assert.match(zeile('U1'), /SLOS068AB/);
  assert.match(zeile('U2'), /ow-modell-stufe offen/);
  assert.match(zeile('U2'), /nicht simuliert/);
  assert.match(zeile('U2'), /kein Rechenmodell/);
  assert.match(zeile('D1'), /Gleichung/);
  assert.doesNotMatch(zeile('D1'), /Lehrbuch/);
  // Ohne Lauf: kein Kennzeichen erfinden
  const leer = modelleListeHtml(null, aufbau, () => null);
  assert.match(leer, /noch nicht gerechnet/);
  assert.doesNotMatch(leer, /Lehrbuch|Gleichung/);
});

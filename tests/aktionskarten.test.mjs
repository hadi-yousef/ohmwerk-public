import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aktionenDienst } from '../werkzeuge/aktionen-dienst.mjs';

// Dienst im Speicher mit einem Probe-Befehl. Die Kennung belegt, welchen Lauf ein Aufrufer erhalten hat.
function probe(t, vonAussen = 'fragen') {
  const ordner = mkdtempSync(join(tmpdir(), 'aktionskarte-'));
  const vorher = process.env.ENGINE_AUSWEIS_ORDNER;
  process.env.ENGINE_AUSWEIS_ORDNER = join(ordner, 'ausweise');
  const engine = { aktionen: { vonAussen, eigene: [{ name: 'probe', beschreibung: 'Probe', befehl: ['node', 'probe.mjs'] }] } };
  writeFileSync(join(ordner, 'probe.mjs'), 'console.log("Probe");');
  let dienst;
  try {
    dienst = aktionenDienst({ wurzel: ordner, ordner, engine, fenster: () => true, json: (_, o) => o, koerper: async req => req.body });
  } finally {
    if (vorher === undefined) delete process.env.ENGINE_AUSWEIS_ORDNER; else process.env.ENGINE_AUSWEIS_ORDNER = vorher;
  }
  t.after(() => { dienst.beenden(); rmSync(ordner, { recursive: true, force: true }); });
  const zustand = () => dienst.api({ method: 'GET', url: '/' }, {}, 'letzte');
  const antwort = body => dienst.api({ method: 'POST', body }, {}, 'antwort');
  return { dienst, zustand, antwort, ordner };
}

test('Eine Freigabekarte liefert allen Wartenden denselben Probelauf', async t => {
  const { dienst, zustand, antwort } = probe(t);
  const wartende = [dienst.aufruf({ name: 'probe' }), dienst.aufruf({ name: 'probe' })];
  const { karten } = await zustand();
  assert.equal(karten.length, 1);
  await antwort({ karte: karten[0].id, erlauben: true });
  const [a, b] = await Promise.all(wartende);
  assert.equal(a.ok, true);
  assert.equal(b.lauf, a.lauf);
  const { laeufe, aktionen } = await zustand();
  assert.equal(laeufe.length, 1);
  assert.deepEqual(aktionen.map(e => e.status), ['fertig']);
});

test('Verspätete Auswahl bleibt für den nächsten identischen Aufruf erhalten', async t => {
  const { dienst, zustand, antwort } = probe(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const frage = { name: 'frage_stellen', args: { frage: 'Farbe?', antworten: ['Rot', 'Blau'] } };
  const erster = dienst.aufruf(frage);
  const karte = (await zustand()).karten[0];
  t.mock.timers.tick(10 * 60_000);
  assert.equal((await erster).wartet, true);
  assert.equal((await antwort({ karte: karte.id, antwort: 'Blau' })).ok, true);
  const zweiter = dienst.aufruf({ ...frage, args: { antworten: ['Rot', 'Blau'], frage: 'Farbe?' } });
  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual(await zweiter, { ok: true, antwort: 'Blau' });
  assert.equal((await zustand()).karten.length, 0);
  const neuer = dienst.aufruf(frage);
  const neu = (await zustand()).karten[0];
  assert.notEqual(neu.id, karte.id);
  await antwort({ karte: neu.id, erlauben: false });
  assert.equal((await neuer).abgelehnt, true);
});

test('Unbekannte externe Rechte ergeben Lesebetrieb und einen Konfigurationsfehler', async t => {
  for (const wert of ['unbekannt', '', null]) {
    const { dienst, zustand } = probe(t, wert);
    assert.match(dienst.V.fehler.join(' '), /vonAussen/);
    assert.equal((await dienst.aufruf({ name: 'probe' })).ok, false);
    assert.equal((await dienst.aufruf({ name: 'befehle_lesen' })).ok, true);
    assert.equal((await zustand()).laeufe.length, 0);
  }
});

test('Befehlsende übernimmt die letzte Teilzeile aus beiden Ausgabeströmen', async t => {
  const { dienst, ordner } = probe(t, 'selbst');
  writeFileSync(join(ordner, 'probe.mjs'), "process.stdout.write('Ausgabe'); process.stderr.write('Diagnose'); process.exitCode = 1;");
  const r = await dienst.aufruf({ name: 'probe' });
  assert.equal(r.ok, false);
  assert.deepEqual(r.ausgabe.split('\n').sort(), ['Ausgabe', 'Diagnose']);
  assert.match(r.fehler, /Diagnose/);
});

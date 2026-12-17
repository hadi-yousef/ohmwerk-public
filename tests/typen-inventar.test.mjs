// Katalogtypen aus Kondensator-, Dioden-, Transistor- und IC-Sortimenten sowie Motortreiber, Sensoren, Akkus und Antriebe.
// Prüft Vollständigkeit der Quellen, Körpermaße, 3D-Modellzuordnung, Kollisionsfreiheit mehrteiliger Treiber-Aufbauten,
// Zuordnung von Sortimentsnamen im Bestand und Gleichstromrechnung im Rust-Rechenkern.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fassungFuer, freiFassungFuer } from '../public/ohm/modellmass.js';
import { koerperMasse, kollisionen, modellMasse } from '../werkzeuge/kollision.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-typen-inventar-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
process.env.OHMWERK_BIBLIOTHEK = join(tmp, 'bibliothek');

const O = await import('../werkzeuge/ohmwerk.mjs');
const K = JSON.parse(readFileSync(new URL('../bauteile/katalog.json', import.meta.url), 'utf8'));
const M = JSON.parse(readFileSync(new URL('../bauteile/modelle.json', import.meta.url), 'utf8'));
const kat = new Map(K.bauteile.map((b) => [b.typ, b]));

const ELKOS_36 = [
  'elko-470u-10v', 'elko-680u-10v', 'elko-1000u-10v',
  'elko-100u-16v', 'elko-220u-16v', 'elko-470u-16v', 'elko-680u-16v', 'elko-1000u-16v', 'elko-1500u-16v',
  'elko-47u-25v', 'elko-100u-25v', 'elko-220u-25v', 'elko-330u-25v', 'elko-470u-25v', 'elko-1000u-25v',
  'elko-47u-35v', 'elko-100u-35v-6x7', 'elko-220u-35v', 'elko-330u-35v', 'elko-470u-35v', 'elko-680u-35v', 'elko-1000u-35v',
  'elko-1u-50v', 'elko-4u7-50v', 'elko-10u-50v', 'elko-22u-50v', 'elko-47u-50v', 'elko-100u-50v',
  'elko-220u-50v', 'elko-330u-50v', 'elko-470u-50v', 'elko-680u-50v', 'elko-1000u-50v',
  'elko-100u-63v', 'elko-330u-63v', 'elko-470u-63v',
];
const KERKOS_MIT_KOERPER = ['kerko-100p', 'kerko-220p', 'kerko-330p', 'kerko-680p', 'kerko-1n', 'kerko-4n7', 'kerko-10n', 'kerko-47n', 'kerko-100n'];
const KERKOS_OHNE_KOERPER = ['kerko-10p', 'kerko-20p', 'kerko-30p', 'kerko-47p', 'kerko-56p', 'kerko-68p'];
const TREIBER = ['tmc2209-stepstick', 'uln2003a-dip16', 'uln2803a-dip18'];
const AUFGESTIEGEN = ['sht45-adafruit-5665', 'lm324-dip14', 'lm386-dip8', 'lm393-dip8', 'ne5532-dip8', 'ua741cp-dip8', 'pc817-dip4'];
const DIODEN_NEU = ['diode-1n5819', 'diode-fr107', 'diode-1n5399', 'diode-fr207', 'diode-1n5408', 'diode-1n5822'];
const TO92_NEU = ['pnp-2sa1015', 'npn-2sc1815', 'npn-2n2222', 'pnp-2n3906', 'pnp-2n5401', 'npn-2n5551', 'pnp-s9012', 'npn-s9013', 'npn-s9014', 'pnp-s9015', 'npn-s9018'];

test('Kondensator-Sortimente: 36 Elkos, 47µF/160V und 15 Kerkos mit belegten Werten und Modellen', () => {
  for (const typ of [...ELKOS_36, 'elko-47u-160v']) {
    const e = kat.get(typ);
    assert.ok(e, `${typ} fehlt`);
    assert.equal(e.koerper?.form, 'zylinder', `${typ}: Zylinder-Körper`);
    assert.ok(e.koerper.durchmesser > 0 && e.koerper.hoehe > 0 && e.koerper.fundstelle, `${typ}: Maße belegt`);
    assert.ok(e.werte?.C?.wert > 0 && e.werte?.U_max?.wert > 0, `${typ}: C und U_max`);
    assert.ok(fassungFuer(M, typ), `${typ}: geprüftes 3D-Modell zugeordnet`);
  }
  for (const typ of KERKOS_MIT_KOERPER) {
    const e = kat.get(typ);
    assert.ok(e, `${typ} fehlt`);
    assert.equal(e.koerper?.form, 'quader', `${typ}: Scheiben-Hüllquader`);
    assert.ok(e.koerper.fundstelle, `${typ}: Fundstelle`);
    assert.ok(fassungFuer(M, typ), `${typ}: 3D-Modell zugeordnet`);
  }
  for (const typ of KERKOS_OHNE_KOERPER) {
    const e = kat.get(typ);
    assert.ok(e && e.werte?.C?.wert > 0, `${typ}: Kapazität vorhanden`);
    assert.equal(e.koerper, undefined, `${typ}: Klasse-I-Maß ohne Beleg bleibt ehrlich offen`);
  }
});

test('Motortreiber: TMC2209 StepStick, ULN2003A und ULN2803A mit Körpermaßen, 3D-Modell und vollständiger Kollisionsprüfung', () => {
  for (const typ of TREIBER) {
    const e = kat.get(typ);
    assert.ok(e, `${typ} fehlt`);
    assert.equal(e.koerper?.form, 'quader', `${typ}: Quader`);
    assert.ok(e.koerper.laenge > 0 && e.koerper.breite > 0 && e.koerper.hoehe > 0 && e.koerper.fundstelle, `${typ}: Maße belegt`);
    assert.ok(fassungFuer(M, typ), `${typ}: eigenes 3D-Modell`);
  }
  // Realer Aufbau mit ESP32-S3 N16R8 auf i42 und zwei TMC2209 StepStick auf g7 und g23: 0 offene Körpermaße, 0 Körperkollisionen
  const { id } = O.aufbauNeu({ titel: 'Zwei StepStick und ESP32-S3' });
  O.bauteilEinsetzen(id, { typ: 'esp32-s3-devkitc-1-n16r8', anker: 'S1:i42' });
  O.bauteilEinsetzen(id, { typ: 'tmc2209-stepstick', anker: 'S1:g7' });
  O.bauteilEinsetzen(id, { typ: 'tmc2209-stepstick', anker: 'S1:g23' });
  const k = kollisionen(O.aufbauLesen(id), { ...O.katalogLesen(), modelle: M });
  assert.deepEqual(k.offen, [], 'keine fehlenden Körpermaße');
  assert.deepEqual(k.kollisionen.filter((x) => x.art === 'koerper'), [], 'keine Körperkollisionen');
});

test('Aufgestiegene Bibliothekstypen, Dioden, TO-92 und freie Akkus/Module: Hüllen und 3D-Modelle stimmig', () => {
  for (const typ of AUFGESTIEGEN) {
    const e = kat.get(typ);
    assert.ok(e, `${typ} fehlt`);
    assert.ok(fassungFuer(M, typ), `${typ}: 3D-Modell verknüpft`);
    const km = koerperMasse({ typ }, e), mm = modellMasse({ typ }, e, M);
    assert.ok(!km.offen || mm, `${typ}: Hülle aus Katalog oder Modell vorhanden`);
  }
  for (const typ of [...DIODEN_NEU, 'led-5mm-weiss', ...TO92_NEU, 'stiftleiste-1x4']) {
    const e = kat.get(typ);
    assert.ok(e && e.koerper?.fundstelle, `${typ}: Körper mit Fundstelle`);
    assert.ok(fassungFuer(M, typ), `${typ}: geprüftes 3D-Modell zugeordnet`);
  }
  // Endschalter mit eigenem Modell (Maße nach Omron SS), Körper aus dem Umriss des Modells
  for (const typ of ['lademodul-tp4056-usbc', 'akku-18650', 'akku-lipo-603040', 'endschalter-rollenhebel']) {
    const e = kat.get(typ);
    assert.ok(e?.frei, `${typ}: freies Bauteil`);
    assert.ok(freiFassungFuer(M, typ), `${typ}: freies 3D-Modell mit Ankern`);
  }
  for (const typ of ['schrittmotor-24byj48', 'dc-motor-rs380s']) {
    const e = kat.get(typ);
    assert.ok(e?.frei && e.koerper?.form === 'zylinder' && e.koerper.fundstelle, `${typ}: Zylindermaße belegt`);
  }
  for (const typ of ['sensor-as5600', 'esp32-devkit-30pin', 'summer-passiv']) {
    const e = kat.get(typ);
    assert.ok(e && e.quellen?.length, `${typ}: Quellen vorhanden`);
    assert.equal(e.koerper, undefined, `${typ}: unbelegte Maße ehrlich offen`);
  }
});

test('Bestandszuordnung und Rechenkern: Sortimente treffen genau ihre Typen, neue Transistoren schalten sauber', async () => {
  const probeBestand = [
    { id: 's-elko', name: 'Elektrolytkondensator-Sortiment', menge: 925, einheit: 'Stück' },
    { id: 's-kerko', name: 'Keramikkondensator-Sortiment', menge: 600, einheit: 'Stück' },
    { id: 's-diode', name: 'Hailege Diodensortiment', menge: 100, einheit: 'Stück' },
    { id: 's-to92', name: 'Transistor-Sortiment, 15 Typen', menge: 750, einheit: 'Stück' },
    { id: 's-led', name: 'LEDs rot/grün/klar', menge: 50, einheit: 'Stück' },
  ];
  const z = O.zuordnen(probeBestand);
  assert.deepEqual(z['elko-470u-10v'].map((x) => x.id), ['s-elko']);
  assert.deepEqual(z['kerko-10n'].map((x) => x.id), ['s-kerko']);
  assert.deepEqual(z['diode-fr107'].map((x) => x.id), ['s-diode']);
  assert.deepEqual(z['pnp-2sa1015'].map((x) => x.id), ['s-to92']);
  assert.deepEqual(z['npn-bc546b'].map((x) => x.id), [], 'BC546B gehört nicht zum 15-Typen-Sortiment');
  assert.deepEqual(z['led-5mm-weiss'].map((x) => x.id), ['s-led'], 'klare weiße 5-mm-LED erkannt');

  const kern = join(new URL('..', import.meta.url).pathname, 'kern', 'target', 'release', 'ohmwerk-kern');
  if (!existsSync(kern)) return;
  const { id } = O.aufbauNeu({ titel: 'NPN 2N2222 Schaltstufe' });
  O.bauteilEinsetzen(id, { typ: 'labornetzteil', pins: { '+': 'S1:+a1', '-': 'S1:-a1' }, werte: { U: 5 } });
  O.bauteilEinsetzen(id, { typ: 'npn-2n2222', anker: 'S1:e10' }); // C=e10, B=e11, E=e12
  O.bauteilEinsetzen(id, { typ: 'widerstand-0207', anker: 'S1:c6', werte: { R: 1000 } }); // c6..c10 (Kollektorwiderstand)
  O.bauteilEinsetzen(id, { typ: 'widerstand-0207', anker: 'S1:d11', werte: { R: 10000 } }); // d11..d15 (Basiswiderstand)
  O.leitungZiehen(id, { von: 'S1:+a2', nach: 'S1:a6', farbe: 'rot' });
  O.leitungZiehen(id, { von: 'S1:+a5', nach: 'S1:a15', farbe: 'orange' });
  O.leitungZiehen(id, { von: 'S1:a12', nach: 'S1:-a5', farbe: 'schwarz' });
  const erg = await O.rechnen(id);
  assert.equal(erg.zustand, 'geloest');
});

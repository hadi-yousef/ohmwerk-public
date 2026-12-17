// Schaltplan: Abgleich mit den Normen und dem Vorbild (docs/SCHALTPLAN-NORMEN.md). Reine Rechnung, berührt keine Dateien.
// 1. Die Leitungen zeigen nur Verbindungen, die es gibt: keine Überdeckung fremder Netze, kein Leitungsende und kein Anschluss auf einer fremden
//    Leitung, jedes Netz zusammenhängend, alles achsparallel im Raster (vorher: im Aufbau „zwei-leds“ mit NE555 13 Überdeckungen, 22 Anschlüsse
//    auf fremden Leitungen, gemessen am 16.12.2026 mit derselben Prüfung).
// 2. Schaltzeichen: gepolter Kondensator mit zwei Platten und „+“, Spule mit vier Bögen, Z-Diode mit einer Fahne.
// 3. Kennbuchstaben: ESP32-Modul als Rechner -K (Fachkunde 2, S. 152), als Kasten mit beiden Leisten in echter Reihenfolge.
// 4. Steckplan: jede Steckbrücke nennt, welche Pins sie verbindet (wie „Codex Micro“).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beispiele } from './engine-teile.mjs';
import * as M from '../public/ohm/schaltplan-modell.js';
import { schaltplanSvg } from '../public/ohm/schaltplan-svg.js';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const kat = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
const lies = (p) => JSON.parse(readFileSync(p, 'utf8'));

// Prüfung der Darstellung: liefert Zähler je Fehlerart
function pruefe(m) {
  const auf = (p, a, b) => { const k = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); return Math.abs(k) < 0.5 && p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]); };
  const seg = []; for (const l of m.leitungen) for (let i = 1; i < l.weg.length; i++) seg.push({ n: l.netz, a: l.weg[i - 1], b: l.weg[i] });
  const f = { ueberdeckt: 0, endeAufFremd: 0, pinAufFremd: 0, zerfallen: 0, schraeg: 0, rasterlos: 0, quer: m.leitungen.filter((l) => l.quer).length };
  for (const s of seg) { if (s.a[0] !== s.b[0] && s.a[1] !== s.b[1]) f.schraeg++; if ([...s.a, ...s.b].some((v) => v % M.RAST)) f.rasterlos++; }
  for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length; j++) {
    const s = seg[i], t = seg[j]; if (s.n === t.n) continue;
    const hs = s.a[1] === s.b[1], ht = t.a[1] === t.b[1];
    if ((hs && ht && s.a[1] === t.a[1]) || (!hs && !ht && s.a[0] === t.a[0])) {
      const k = hs ? 0 : 1, lo = Math.max(Math.min(s.a[k], s.b[k]), Math.min(t.a[k], t.b[k])), hi = Math.min(Math.max(s.a[k], s.b[k]), Math.max(t.a[k], t.b[k]));
      if (hi > lo) f.ueberdeckt++;
    }
    for (const p of [t.a, t.b]) if (auf(p, s.a, s.b)) f.endeAufFremd++;
    for (const p of [s.a, s.b]) if (auf(p, t.a, t.b)) f.endeAufFremd++;
  }
  for (const sy of m.symbole) for (const p of sy.pins) for (const s of seg) if (s.n !== p.netz && auf([p.x, p.y], s.a, s.b)) f.pinAufFremd++;
  for (const n of m.netze) {
    const s = seg.filter((x) => x.n === n.id), pins = m.symbole.flatMap((sy) => sy.pins.filter((p) => p.netz === n.id && !p.zweit).map((p) => [p.x, p.y]));
    if (pins.length < 2) continue;
    const da = new Set(s.filter((q) => auf(pins[0], q.a, q.b))), stapel = [...da];
    while (stapel.length) { const q = stapel.pop(); for (const r of s) if (!da.has(r) && (auf(q.a, r.a, r.b) || auf(q.b, r.a, r.b) || auf(r.a, q.a, q.b) || auf(r.b, q.a, q.b))) { da.add(r); stapel.push(r); } }
    if (!pins.every((p) => [...da].some((q) => auf(p, q.a, q.b)))) f.zerfallen++;
  }
  return f;
}
const SAUBER = { ueberdeckt: 0, endeAufFremd: 0, pinAufFremd: 0, zerfallen: 0, schraeg: 0, rasterlos: 0, quer: 0 };

// NE555 als Blinker, verdrahtet von Pin zu Pin (ohne Steckbrett): Kasten mit Pins auf beiden Seiten, Schienen, Zweige
const BLINKER = {
  id: 'blinker', bauteile: [
    { id: 'B1', typ: 'batterie-9v', modell: 'spannungsquelle', pins: {} },
    { id: 'R1', typ: 'widerstand-0207', modell: 'widerstand', werte: { R: { wert: 10000, quelle: 'aufdruck' } }, pins: {} },
    { id: 'R2', typ: 'widerstand-0207', modell: 'widerstand', werte: { R: { wert: 47000, quelle: 'aufdruck' } }, pins: {} },
    { id: 'C1', typ: 'elko-100u-35v', modell: 'elko', pins: {} },
    { id: 'C2', typ: 'kerko', modell: 'kondensator', pins: {} },
    { id: 'U1', typ: 'ne555', modell: 'ic', pins: {} },
    { id: 'R3', typ: 'widerstand-0207', modell: 'widerstand', werte: { R: { wert: 470, quelle: 'aufdruck' } }, pins: {} },
    { id: 'D1', typ: 'led-5mm-rot', modell: 'led', pins: {} },
  ],
  leitungen: [
    ['B1.+', 'U1.8'], ['U1.8', 'U1.4'], ['B1.+', 'R1.1'], ['R1.2', 'U1.7'], ['U1.7', 'R2.1'], ['R2.2', 'U1.6'], ['U1.6', 'U1.2'], ['U1.2', 'C1.+'],
    ['C1.-', 'B1.-'], ['U1.1', 'B1.-'], ['U1.5', 'C2.1'], ['C2.2', 'B1.-'], ['U1.3', 'R3.1'], ['R3.2', 'D1.A'], ['D1.K', 'B1.-'],
  ].map(([von, nach], i) => ({ id: `L${i + 1}`, von, nach, farbe: 'rot' })),
  traeger: [],
};

test('Leitungen zeigen nur Verbindungen, die es gibt (Beispiele, LED-Feld, NE555-Blinker, ESP32, verschobene Symbole)', () => {
  const faelle = [
    ['zwei-leds', lies(join(beispiele, 'lager', 'zwei-leds', 'aufbau.json'))],
    ['led-feld', lies(join(wurzel, 'tests', 'daten', 'schaltplan-led-feld.json'))],
    ['blinker', structuredClone(BLINKER)],
    ['esp32', { id: 'esp', bauteile: [{ id: 'U1', typ: 'esp32-s3-devkitc-1', modell: 'verbinder', pins: {} }], leitungen: [], traeger: [] }],
  ];
  // Symbole weit weg und gedreht: Schienen müssen trotzdem im Raster liegen (vorher endlose Schleife bei krummer Schienenhöhe)
  const weit = structuredClone(BLINKER); M.symbolSetzen(weit, 'D1', { x: 900, y: 900, drehung: 0 }); M.symbolSetzen(weit, 'R1', { x: 333, y: 77, drehung: 180 });
  faelle.push(['blinker verschoben', weit]);
  for (const [name, a] of faelle) {
    if (name === 'esp32' && !kat.bauteile.some((e) => e.typ === 'esp32-s3-devkitc-1')) continue;
    const m = M.schaltplanAus(a, kat);
    assert.deepEqual(pruefe(m), SAUBER, `${name}: Darstellung eindeutig`);
    // Jeder Verbindungspunkt liegt auf genau einem Netz
    for (const [x, y] of m.knoten) assert.equal(new Set(m.leitungen.filter((l) => l.weg.some((p, i) => i && Math.min(p[0], l.weg[i - 1][0]) <= x && x <= Math.max(p[0], l.weg[i - 1][0]) && Math.min(p[1], l.weg[i - 1][1]) <= y && y <= Math.max(p[1], l.weg[i - 1][1]))).map((l) => l.netz)).size, 1, `${name}: Punkt ${x},${y}`);
  }
});

test('Leitungen verlassen Anschlüsse nach außen und meiden Körper; gespeicherte Wege belegen das Raster zuerst', () => {
  const m = M.schaltplanAus(structuredClone(BLINKER), kat), u1 = m.symbole.find((s) => s.teil === 'U1');
  const halb = u1.form.breite / 2;
  for (const l of m.leitungen) for (let i = 1; i < l.weg.length; i++) {
    const [a, b] = [l.weg[i - 1], l.weg[i]];
    // keine Strecke durch den Kasten des NE555
    if (a[1] === b[1] && a[1] > u1.y + u1.form.oben && a[1] < u1.y + u1.form.unten) assert.ok(Math.max(a[0], b[0]) <= u1.x - halb || Math.min(a[0], b[0]) >= u1.x + halb, `${l.netz} läuft durch -U1`);
  }
  // Ein gespeicherter Weg (hier: der selbst verlegte, um R3 verschoben gespeichert) bleibt, und die übrigen Netze laufen nicht über ihn
  const n = m.netze.find((x) => x.pins.includes('R3.1')), a = structuredClone(BLINKER);
  M.leitungsWeg(a, n.id, m.leitungen.filter((l) => l.netz === n.id).map((l) => l.weg), kat);
  const g = M.schaltplanAus(a, kat);
  assert.ok(g.leitungen.some((l) => l.netz === n.id && l.quelle === 'gespeichert'));
  const f = pruefe(g); assert.equal(f.ueberdeckt, 0); assert.equal(f.pinAufFremd, 0);
});

test('Schaltzeichen: gepolter Kondensator, Spule, Z-Diode in der gültigen Form', () => {
  const zwei = { 1: null, 2: null };   // Teile ohne Katalogeintrag: Pins 1 und 2
  const a = { bauteile: [{ id: 'C1', typ: 'x', modell: 'elko', pins: zwei }, { id: 'L1', typ: 'x', modell: 'spule', pins: zwei }, { id: 'Z1', typ: 'x', modell: 'zenerdiode', pins: zwei }], leitungen: [], traeger: [] };
  const svg = schaltplanSvg(M.schaltplanAus(a, kat)), teil = (id) => new RegExp(`data-teil="${id}"[\\s\\S]*?<g class="sp-zeichen"[^>]*>([\\s\\S]*?)</g>`).exec(svg)[1];   // nur das Zeichen
  assert.doesNotMatch(teil('C1'), /<rect/, 'Elko ohne hohle und gefüllte Platte (alte Form)');
  assert.match(teil('C1'), /class="sp-pol">\+</, 'Pluspol gekennzeichnet');
  assert.equal((teil('L1').match(/A 5 5/g) ?? []).length, 4, 'Spule mit vier Bögen');
  assert.doesNotMatch(teil('L1'), /sp-voll/, 'kein gefülltes Rechteck');
  const z = /<polyline points="([^"]+)"\/>/.exec(teil('Z1')); assert.ok(z); assert.equal(z[1].split(' ').length, 3, 'Z-Diode: Strich mit einer Fahne');
});

test('ESP32-Modul: Kennbuchstabe K mit Beleg, Kasten mit beiden Leisten in echter Reihenfolge, Signalnamen', { skip: !kat.bauteile.some((e) => e.typ === 'esp32-s3-devkitc-1') && 'ESP32 nicht im Katalog' }, () => {
  const a = { bauteile: [{ id: 'U1', typ: 'esp32-s3-devkitc-1', modell: 'verbinder', pins: {} }, { id: 'X1', typ: 'stiftleiste-1x4', modell: 'verbinder', pins: {} }], leitungen: [], traeger: [] };
  const m = M.schaltplanAus(a, kat), u = m.symbole.find((s) => s.teil === 'U1'), x = m.symbole.find((s) => s.teil === 'X1');
  assert.equal(u.kennzeichen, '-K1'); assert.match(u.beleg, /Rechner/); assert.equal(u.art, 'kasten');
  assert.equal(x.kennzeichen, '-X1'); assert.equal(x.art, 'leiste', 'Stiftleiste bleibt Leiste');
  const links = u.form.anschluesse.filter((p) => p.x < 0).map((p) => p.name), rechts = u.form.anschluesse.filter((p) => p.x > 0).map((p) => p.name);
  assert.deepEqual(links, Array.from({ length: 22 }, (_, i) => `J1-${i + 1}`));
  assert.deepEqual(rechts, Array.from({ length: 22 }, (_, i) => `J3-${i + 1}`));
  assert.equal(u.form.anschluesse.find((p) => p.name === 'J1-4').titel, 'GPIO4');
  // NE555 bleibt wie ein DIP von oben: links 1 bis 4, rechts 8 bis 5
  const ne = M.schaltplanAus({ bauteile: [{ id: 'U2', typ: 'ne555', modell: 'ic', pins: {} }], leitungen: [], traeger: [] }, kat).symbole[0];
  assert.deepEqual(ne.form.anschluesse.map((p) => p.name), ['1', '2', '3', '4', '8', '7', '6', '5']);
  assert.equal(M.signalName('3V3: 3,3-V-Versorgung'), '3V3'); assert.equal(M.signalName('15: RTC_GPIO15, GPIO15, U0RTS'), 'GPIO15');
  assert.equal(M.signalName('TRIG'), 'TRIG'); assert.equal(M.signalName(''), '');
});

// Beide Fassungen (PCB-Antenne und U.FL) haben dieselben Pins (Katalog, Maßbild YD-ESP32-S3)
for (const typ of ['esp32-s3-devkitc-1-n16r8', 'esp32-s3-devkitc-1-n16r8-ufl']) test(`ESP32-S3 N16R8 mit 2 × USB-C (${typ}): auch Rechner -K, Kasten mit J1 links und J3 rechts, Aufdruck 5Vin und GND`, { skip: !kat.bauteile.some((e) => e.typ === typ) && 'nicht im Katalog' }, () => {
  const u = M.schaltplanAus({ bauteile: [{ id: 'U1', typ, modell: 'verbinder', pins: {} }], leitungen: [], traeger: [] }, kat).symbole[0];
  assert.equal(u.kennzeichen, '-K1'); assert.equal(u.art, 'kasten');
  assert.deepEqual(u.form.anschluesse.filter((p) => p.x < 0).map((p) => p.name), Array.from({ length: 22 }, (_, i) => `J1-${i + 1}`));
  assert.deepEqual(u.form.anschluesse.filter((p) => p.x > 0).map((p) => p.name), Array.from({ length: 22 }, (_, i) => `J3-${i + 1}`));
  const t = (n) => u.form.anschluesse.find((p) => p.name === n).titel;
  assert.equal(t('J1-21'), '5Vin'); assert.equal(t('J1-22'), 'GND'); assert.equal(t('J3-16'), 'GPIO48'); assert.equal(t('J3-2'), 'TX');
});

test('Steckplan: jede Steckbrücke nennt die Pins, die sie verbindet (Vorbild)', () => {
  const st = M.steckplanAus(lies(join(beispiele, 'lager', 'zwei-leds', 'aufbau.json')), kat);
  const l1 = st.leitungen.find((l) => l.id === 'L1');
  assert.ok(l1.vonPins.includes('B1.+') && l1.nachPins.includes('R1.1'), JSON.stringify(l1));
  for (const l of st.leitungen) assert.ok(Array.isArray(l.vonPins) && Array.isArray(l.nachPins));
  const b = M.steckplanAus(structuredClone(BLINKER), kat);
  assert.deepEqual(b.leitungen[0].vonPins, ['B1.+']); assert.deepEqual(b.leitungen[0].nachPins, ['U1.8']);
});

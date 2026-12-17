// Regeln zur Asset-Erstellung (docs/ASSETS.md, abgeleitet aus den Regeln der Modellsammlung der Content Engine):
// Jede Maßkonstante eines eigenen Modellskripts trägt eine Herkunftskennung in eckigen Klammern; eigene Kürzel erklärt der Kopf des Skripts.
// Neue Skripte: keine Konstante ohne Kennung. Altbestand (Stand 17.12.2026, docs/ASSETS.md Abschnitt 6): darf nicht mehr werden.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORDNER = join(dirname(fileURLToPath(import.meta.url)), '..', 'modelle', 'blender');
const KEIN_MODELL = new Set(['baukasten.py', 'bauen.py']);
// Allgemeine Kennungen (docs/ASSETS.md Abschnitt 2); welches Dokument gemeint ist, sagt der Kopf des Skripts
const ALLGEMEIN = new Set(['Datenblatt', 'Norm', 'Maßbild', 'Messung', 'Rechnung', 'Katalog', 'Modell', 'Modellmaß', 'Foto', 'Abgel.', 'GESCHÄTZT', 'Darstellung']);
// Altbestand: Konstanten mit Zahl, aber ohne Kennung, gezählt am 17.12.2026. Kleiner werden darf es, größer nicht.
const ALTBESTAND = {
  'tmc2209_stepstick.py': 35, 'esp32_s3_n16r8.py': 12, 'tft_gc9a01.py': 12, 'stiftleiste_1x4.py': 7, 'transistor_to92.py': 6,
  'uln2803_dip18.py': 4, 'diode_axial.py': 3, 'elko_jccon.py': 3, 'esp32_s3_devkitc1.py': 3, 'kerko_scheibe.py': 1,
};

export function herkunftPruefen(text) {
  const zeilen = text.split('\n');
  // Eigene Kürzel erklärt eine Kommentarzeile, die mit dem Kürzel beginnt: „#   [Kürzel] Fundstelle“ (im Kopf oder im Block über den Maßen)
  const erklaert = new Set([...text.matchAll(/^#\s+\[([^\]]+)\]/gm)].map((m) => m[1].split(':')[0].trim()));
  const ohne = [], unbekannt = new Set();
  zeilen.forEach((z, i) => {
    const m = /^([A-Z][A-Z0-9_]*)\s*=\s*(.+)$/.exec(z);
    if (!m) return;
    const [code, kommentar = ''] = m[2].split(/#(.*)/s);
    if (!/\d/.test(code)) return;   // nur Werte mit Zahl (Maße, Listen von Maßen, Darstellungswerte)
    const kennungen = [...kommentar.matchAll(/\[([^\]]+)\]/g)].map((k) => k[1].split(':')[0].trim());   // auch „[Foto: quadratisch]“
    if (!kennungen.length) { ohne.push(`${i + 1}:${m[1]}`); return; }
    for (const k of kennungen) if (!ALLGEMEIN.has(k) && !erklaert.has(k)) unbekannt.add(k);
  });
  return { ohne, unbekannt: [...unbekannt] };
}

const skripte = readdirSync(ORDNER).filter((f) => f.endsWith('.py') && !KEIN_MODELL.has(f)).sort();

test('Jede Maßkonstante der eigenen Modelle hat eine Herkunftskennung (neue Skripte vollständig, Altbestand wird nicht schlechter)', () => {
  assert.ok(skripte.length >= 10, `nur ${skripte.length} Modellskripte gefunden`);
  for (const f of skripte) {
    const { ohne } = herkunftPruefen(readFileSync(join(ORDNER, f), 'utf8'));
    const erlaubt = ALTBESTAND[f] ?? 0;
    assert.ok(ohne.length <= erlaubt, `${f}: ${ohne.length} Konstanten ohne Kennung (erlaubt ${erlaubt}): ${ohne.slice(0, 8).join(', ')} – Kennung wie [Datenblatt] oder ein im Kopf erklärtes Kürzel setzen (docs/ASSETS.md Abschnitt 2)`);
  }
});

test('Eigene Kürzel erklärt der Kopf des Skripts mit Fundstelle', () => {
  for (const f of skripte) {
    const { unbekannt } = herkunftPruefen(readFileSync(join(ORDNER, f), 'utf8'));
    assert.deepEqual(unbekannt, [], `${f}: Kürzel ohne Erklärung im Kopf: ${unbekannt.join(', ')}`);
  }
});

test('Die Prüfung selbst: fehlende und unerklärte Kennungen fallen auf (Gegenprobe)', () => {
  const gut = '# Kopf\n#   [XY] Hersteller XY, Datenblatt S. 3\nimport bpy\nBREITE = 6.4   # [XY] Breite\nRASTER = 2.54   # [Norm] 0,1 Zoll\nECKE = 0.3   # [Foto: Ecke rund]\nNAME = "Teil"\n';
  assert.deepEqual(herkunftPruefen(gut), { ohne: [], unbekannt: [] });
  const schlecht = '# Kopf\nimport bpy\nBREITE = 6.4   # Breite\nHOEHE = 3.2   # [AB] Höhe\n';
  const r = herkunftPruefen(schlecht);
  assert.deepEqual(r.ohne, ['3:BREITE']);
  assert.deepEqual(r.unbekannt, ['AB']);
});

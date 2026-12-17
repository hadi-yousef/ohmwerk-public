// Fehlt einer Brücke ein Name, startet der Bereich im Browser nicht – ohne dass eine andere Prüfung es merkt. Darum hier ohne
// Browser: Jeder Import aus einer Datei der Oberfläche zeigt auf eine Datei, die es gibt, und jeder eingeführte Name wird dort ausgeführt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const OEFFENTLICH = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const dateien = (d) => readdirSync(d, { withFileTypes: true }).flatMap((n) => (n.isDirectory() ? dateien(join(d, n.name)) : /\.js$/.test(n.name) ? [join(d, n.name)] : []));
// Kommentare weg, damit Beispiele in Kommentaren nicht zählen (Zeichenketten mit „//“ wie Adressen bleiben stehen, die stören hier nicht)
const quelle = (f) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
// Namen aus export function/class/const/let/var, auch mehrere in einer Anweisung (export const a = 1, b = 2) und zerlegt (export const { a, b: c } = …,
// export const [x, y] = …). Vorher kannte das Muster nur export const name = und meldete Fehlalarme.
export function deklariert(s) {
  const aus = [];
  for (const m of s.matchAll(/export\s+(?:async\s+)?(?:function\*?|class)\s+([\w$]+)/g)) aus.push(m[1]);
  for (const m of s.matchAll(/export\s+(?:const|let|var)\s+/g)) {
    // Anweisung bis zum ; oder Zeilenende auf oberster Ebene, an Kommas der obersten Ebene teilen
    let tiefe = 0, teil = '', teile = [];
    for (let i = m.index + m[0].length; i < s.length; i++) {
      const c = s[i];
      if ('([{'.includes(c)) tiefe++; else if (')]}'.includes(c)) tiefe--;
      if (tiefe === 0 && (c === ';' || (c === '\n' && !/[=,]\s*$/.test(teil)))) break;
      if (tiefe === 0 && c === ',') { teile.push(teil); teil = ''; } else teil += c;
    }
    teile.push(teil);
    for (const t of teile) {
      const links = t.split('=')[0].trim();
      if (/^[\w$]+$/.test(links)) aus.push(links);
      else if (/^[{[]/.test(links)) for (const n of links.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean)) aus.push(n.split(':').at(-1).replace(/^\.\.\./, '').split('=')[0].trim());
    }
  }
  return aus.filter((n) => /^[\w$]+$/.test(n));
}
const merk = new Map();
function ausfuhren(f, unterwegs = new Set()) {   // Namen, die eine Datei ausführt (export * folgt der Kette)
  if (merk.has(f)) return merk.get(f);
  if (unterwegs.has(f)) return new Set(); unterwegs.add(f);
  const s = quelle(f), aus = new Set();
  for (const n of deklariert(s)) aus.add(n);
  if (/export\s+default\b/.test(s)) aus.add('default');
  for (const m of s.matchAll(/export\s*\{([^}]*)\}/g)) for (const t of m[1].split(',').map((x) => x.trim()).filter(Boolean)) aus.add(t.split(/\s+as\s+/).at(-1).trim());
  for (const m of s.matchAll(/export\s*\*\s*from\s*['"]([^'"]+)['"]/g)) { const z = join(dirname(f), m[1]); if (existsSync(z)) for (const n of ausfuhren(z, unterwegs)) if (n !== 'default') aus.add(n); }
  merk.set(f, aus); return aus;
}

test('Jeder Import der Oberfläche findet seine Datei und jeden Namen darin (auch über die Brücken der KE-Module)', () => {
  const fehlt = [];
  for (const f of dateien(OEFFENTLICH)) {
    const s = quelle(f), rel = relative(OEFFENTLICH, f);
    for (const m of s.matchAll(/import\s+([\w$]+\s*,?\s*)?(?:\{([^}]*)\}|\*\s+as\s+[\w$]+)?\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const ziel = join(dirname(f), m[3]); if (!existsSync(ziel)) { fehlt.push(`${rel}: ${m[3]} gibt es nicht`); continue; }
      const da = ausfuhren(ziel), namen = (m[2] ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s+as\s+/)[0].trim());
      if (m[1]?.trim()) namen.push('default');
      for (const n of namen) if (!da.has(n)) fehlt.push(`${rel}: „${n}“ fehlt in ${m[3]}`);
    }
    for (const m of s.matchAll(/import\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) if (!existsSync(join(dirname(f), m[1]))) fehlt.push(`${rel}: ${m[1]} (nachgeladen) gibt es nicht`);
  }
  assert.deepEqual(fehlt, []);
});

test('Exporte: mehrere Namen in einer Anweisung und zerlegte Zuweisungen werden erkannt (F-114)', () => {
  assert.deepEqual(deklariert('export const a = 1, b = fn(2, 3), c = { x: 1, y: [1, 2] };'), ['a', 'b', 'c']);
  assert.deepEqual(deklariert('export const { SPEECH, fit: passend, ...rest } = zeit;\nexport const [x, y] = paar;'), ['SPEECH', 'passend', 'rest', 'x', 'y']);
  assert.deepEqual(deklariert('export async function f() {}\nexport class K {}\nexport let z = 1\nconst nicht = 2;'), ['f', 'K', 'z']);
  assert.deepEqual(deklariert('export const ELEKTRON = {\n  ladung: 1,\n  masse: 2,\n};'), ['ELEKTRON']);
});

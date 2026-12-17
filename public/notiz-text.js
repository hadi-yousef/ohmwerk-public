// Reine Textfunktionen der Notizbücher, gleich im Browser und in Node (Server, Befehl, Tests). Kein DOM, nichts gespeichert.
//   normal(text)                 wie gespeichert wird: Zeilenenden \n, ohne Leerraum am Ende
//   titelVon(text), vorschauVon  Titel = erste Zeile ohne Zeichen der Formatierung (wie Apple Notizen), Vorschau = der Text danach
//   falten(text)                 für die Suche: klein, ohne Akzente (ä → a), jede Stelle bleibt an ihrer Stelle (Treffer lassen sich markieren)
// zusammenfuehren(basis, mein, ihr) zwei Fassungen mit gemeinsamer Basis zeilenweise zusammen
import { notizKurz, TRENN } from './ke/notiz-format.js';

export const normal = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/​/g, '').replace(/\s+$/, '');

const ohneAnhang = (t) => String(t ?? '').replace(/!\[([^\]\n]*)\]\([^)\s]+\)/g, '$1').split('\n').filter((z) => !(z.includes('-') && TRENN.test(z)))
  .map((z) => (/^\s*\|.*\|\s*$/.test(z) ? z.trim().slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' · ') : z)).join('\n');
export const klartext = (t) => notizKurz(ohneAnhang(t), 1e9);

export function titelVon(text) {
  const z = String(text ?? '').split('\n').find((x) => x.trim());
  return z ? notizKurz(ohneAnhang(z), 120) : '';
}
// Text ohne die Titelzeile (für Vorschau und Ausschnitt der Suche)
export function koerperVon(text) { const Z = String(text ?? '').split('\n'), i = Z.findIndex((x) => x.trim()); return i < 0 ? '' : Z.slice(i + 1).join('\n'); }
export const vorschauVon = (text, n = 140) => notizKurz(ohneAnhang(koerperVon(text)), n);

// Je Zeichen genau ein Zeichen (auch bei ä, é, İ), damit eine Stelle im gefalteten Text dieselbe Stelle im Original ist
export function falten(text) {
  let aus = '';
  for (const z of String(text ?? '')) aus += z.length === 1 ? (z.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()[0] ?? z) : z;
  return aus;
}
export const suchWorte = (q) => [...new Set(falten(q).split(/\s+/).filter(Boolean))];

// Alle Stellen der Worte in t, sortiert und ohne Überlappung
export function trefferIn(t, worte) {
  const f = falten(t), m = [];
  for (const w of worte) for (let k = f.indexOf(w); k >= 0; k = f.indexOf(w, k + w.length)) m.push([k, k + w.length]);
  m.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const aus = []; for (const x of m) { const l = aus.at(-1); if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else aus.push([...x]); }
  return aus;
}
export function ausschnitt(text, worte, n = 150) {
  const k = klartext(text), f = falten(k);
  let i = -1; for (const w of worte) { const p = f.indexOf(w); if (p >= 0 && (i < 0 || p < i)) i = p; }
  let a = 0;   // Anfang beim Wort vor dem Treffer: in der schmalen Zeile der Liste bleibt die Marke sichtbar
  if (i > 20) { const vor = k.lastIndexOf(' ', i - 1), davor = vor > 0 ? k.lastIndexOf(' ', vor - 1) : -1; a = davor >= 0 && i - davor <= 24 ? davor + 1 : vor >= 0 && i - vor <= 24 ? vor + 1 : i; }
  let s = k.slice(a, a + n);
  if (a + n < k.length) { const e = s.lastIndexOf(' '); if (e > n * 0.6) s = s.slice(0, e); s += '…'; }
  if (a > 0) s = `…${s}`;
  return { ausschnitt: s, marken: trefferIn(s, worte) };
}

// ── Zusammenführen („sicher gegen gleichzeitiges Ändern durch einen Agenten“) ──
// Zeilenweise wie diff3: was nur eine Seite geändert hat, kommt durch; ändern beide dieselbe Stelle verschieden, ist es ein Widerspruch
// (sauber: false, text = ihre Fassung). Gleiche Änderung auf beiden Seiten zählt einmal.
function stuecke(a, b) {   // Änderungen von a nach b: [{ a0, a1, b0, b1 }] (a[a0..a1) wird zu b[b0..b1))
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0; while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const A = a.slice(p, a.length - s), B = b.slice(p, b.length - s), n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const aus = []; let i = 0, j = 0, h = null;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { if (h) { aus.push(h); h = null; } i++; j++; continue; }
    h ??= { a0: i + p, a1: i + p, b0: j + p, b1: j + p };
    if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { j++; h.b1 = j + p; } else { i++; h.a1 = i + p; }
  }
  if (h) aus.push(h);
  return aus;
}
function widerspruch(x, y) {
  const xl = x.a0 === x.a1, yl = y.a0 === y.a1;
  if (xl && yl) return x.a0 === y.a0;
  if (xl) return y.a0 < x.a0 && x.a0 < y.a1;
  if (yl) return x.a0 < y.a0 && y.a0 < x.a1;
  return x.a0 < y.a1 && y.a0 < x.a1;
}
export function zusammenfuehren(basis, mein, ihr) {
  if (mein === basis || mein === ihr) return { text: ihr, sauber: true };
  if (ihr === basis) return { text: mein, sauber: true };
  const B = basis.split('\n'), M = mein.split('\n'), I = ihr.split('\n');
  const hm = stuecke(B, M).map((h) => ({ ...h, z: M.slice(h.b0, h.b1) })), hi = stuecke(B, I).map((h) => ({ ...h, z: I.slice(h.b0, h.b1) }));
  const gleich = (x, y) => x.a0 === y.a0 && x.a1 === y.a1 && x.z.join('\n') === y.z.join('\n');
  const alle = [...hm];
  for (const y of hi) {
    if (hm.some((x) => gleich(x, y))) continue;
    if (hm.some((x) => widerspruch(x, y))) return { text: ihr, sauber: false };
    alle.push(y);
  }
  alle.sort((x, y) => x.a0 - y.a0 || x.a1 - y.a1);
  const aus = []; let pos = 0;
  for (const h of alle) { aus.push(...B.slice(pos, h.a0), ...h.z); pos = h.a1; }
  aus.push(...B.slice(pos));
  return { text: aus.join('\n'), sauber: true };
}

// Medien im Agent-Chat: Ein PDF zeigt im Chat seine
// erste Seite als Bild, Antippen öffnet es groß (public/medien.js). Das Bild
// rechnet Poppler (pdftoppm), wie die PDF-Seiten der Notizen (werkzeuge/lernen.mjs), zwischengespeichert in ausgabe/app-cache/pdf-chat/.
// Nur Dateien unter ausgabe/ und den Assets der Engine (assets/), nie „..“, nie etwas von außen. Nur lesen.
//   GET /api/app/medien/pdfseite?pfad=ausgabe/…pdf[&seite=1][&breite=900]   → PNG (ETag), 404 wenn es die Datei oder Seite nicht gibt,
//                                                                             503 ohne Poppler
//   GET /api/app/medien/pdfinfo?pfad=ausgabe/…pdf                          → { seiten }
// Umlenken für Prüfungen: medienApi(…, { ausgabe, assets, cache }).
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream';
import { darunter, laufen, pdfinfo, pdftoppm } from './plattform.mjs';

// Pfad wie im Chat geschrieben („ausgabe/…“ oder „assets/…“) → Datei auf der Platte, sonst null
export function medienPfad(rel, { ausgabe, assets }) {
  const t = String(rel ?? '').split('/');
  if (t.length < 2 || t.some((x) => !x || x === '.' || x === '..')) return null;
  const basis = t[0] === 'ausgabe' ? ausgabe : t[0] === 'assets' ? assets : null;
  if (!basis) return null;
  const p = join(basis, ...t.slice(1));
  try { return darunter(basis, p) && darunter(realpathSync(basis), realpathSync(p)) && statSync(p).isFile() ? p : null; } catch { return null; }
}
const LAEUFT = new Map();
const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
export async function medienApi(req, res, url, { ausgabe, assets, cache = join(ausgabe, 'app-cache', 'pdf-chat') }) {
  const was = url.pathname.split('/').pop();
  if (req.method !== 'GET' || !['pdfseite', 'pdfinfo'].includes(was)) return json(res, { fehler: 'unbekannt' }, 404);
  const p = medienPfad(url.searchParams.get('pfad'), { ausgabe, assets });
  if (!p || !/\.pdf$/i.test(p)) return json(res, { fehler: 'nicht gefunden' }, 404);
  if (was === 'pdfinfo') { const t = await laufen(pdfinfo(), [p], { ms: 15000 }); return json(res, { seiten: Number(t?.match(/^Pages:\s+(\d+)/m)?.[1] ?? 0) }); }
  const st = statSync(p), n = Math.max(1, Math.min(99999, Math.floor(+url.searchParams.get('seite') || 1))), b = Math.max(80, Math.min(2400, Math.floor(+url.searchParams.get('breite') || 900)));
  const h = createHash('sha1').update(`${p}|${st.size}|${st.mtimeMs}|${n}|${b}`).digest('hex').slice(0, 24), ziel = join(cache, `${h}.png`);
  if (!existsSync(ziel)) {
    if (!pdftoppm()) return json(res, { fehler: 'PDF-Seiten brauchen pdftoppm (Poppler), es fehlt auf diesem Rechner' }, 503);
    if (!LAEUFT.has(h)) { mkdirSync(cache, { recursive: true }); LAEUFT.set(h, laufen(pdftoppm(), ['-png', '-f', n, '-l', n, '-scale-to-x', b, '-scale-to-y', -1, '-singlefile', p, join(cache, h)]).finally(() => LAEUFT.delete(h))); }
    await LAEUFT.get(h);
    if (!existsSync(ziel)) return json(res, { fehler: `Seite ${n} gibt es in diesem PDF nicht` }, 404);
  }
  const etag = `"${h}"`;
  if (req.headers?.['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache', ETag: etag }); pipeline(createReadStream(ziel), res, () => {});
}

// berichte/ brauchen Skripte, der Druck als PDF wartet auf dataset.fertig und holt Daten mit fetch).
// ändern). Ein Skript in einer Lektion, einem Entwurf oder einer heruntergeladenen Seite dürfte das dann auch. Darum laufen solche Seiten in der Sandbox
// (web.mjs). Die Sandbox mit allow-scripts gibt ihnen eine leere Herkunft („null“); fetch auf eigene Dateien bräuchte dann Access-Control-Allow-Origin
// Stattdessen: ein zweiter, schmaler Server auf 127.0.0.1 mit eigenem Port, also eigener Herkunft. Er liefert nur Dateien aus den Ordnern, die die
// Engine in engine.json → inhalt nennt, nur GET, ohne jede Schnittstelle. Skripte laufen dort normal und holen ihre eigenen Dateien; connect-src 'self'
// verbietet fetch zur Engine, und selbst ohne diese Regel lehnte die Engine jede schreibende Anfrage ab (andere Herkunft) und der Browser gäbe die
// Antworten ihrer Schnittstelle nicht heraus (kein CORS).
//   engine.json: "inhalt": [{ "id": "berichte", "ordner": "berichte" }]     (Ordner relativ zur Engine; ENGINE_INHALT_ORDNER für Prüfungen: id „probe“)
//   GET /api/engine meldet { inhalt: "http://127.0.0.1:<port>" }; eine Seite liegt dann unter <inhalt>/<id>/<datei>
//   inhaltServer({ wurzeln, eingebettetVon }) → Promise<{ adresse, schliessen }>
import { createServer } from 'node:http';
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { extname, join, normalize, relative, isAbsolute } from 'node:path';
import { pipeline } from 'node:stream';

const ARTEN = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff' };
const darunter = (ordner, pfad) => { const r = relative(ordner, pfad); return !!r && !r.startsWith('..') && !isAbsolute(r); };
const LOKAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function inhaltServer({ wurzeln = {}, eingebettetVon = [] } = {}) {
  const csp = ["default-src 'self' 'unsafe-inline' data: blob:", "connect-src 'self'", "form-action 'self'", "base-uri 'self'", `frame-ancestors 'self' ${eingebettetVon.join(' ')}`.trim()].join('; ');
  const server = createServer((req, res) => {
    const nein = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };
    if (!LOKAL.test(String(req.headers.host ?? ''))) return nein(403, 'nur über localhost');   // kein DNS-Rebinding
    if (req.method !== 'GET' && req.method !== 'HEAD') return nein(405, 'nur lesen');
    let pfad; try { pfad = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return nein(400, 'Adresse nicht lesbar'); }
    const [, id, ...rest] = pfad.split('/'), wurzel = wurzeln[id];
    if (!wurzel || !rest.length) return nein(404, 'nicht gefunden');
    const p = normalize(join(wurzel, rest.join('/')));
    try { if (!darunter(wurzel, p) || !existsSync(p) || !statSync(p).isFile() || !darunter(realpathSync(wurzel), realpathSync(p))) return nein(404, 'nicht gefunden'); } catch { return nein(404, 'nicht gefunden'); }
    res.writeHead(200, { 'Content-Type': ARTEN[extname(p).toLowerCase()] ?? 'application/octet-stream', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    pipeline(createReadStream(p), res, () => {});
  });
  return new Promise((ok, nein) => {
    server.on('error', nein);
    // exclusive: im Web-Server (Arbeiter von node:cluster) eigener Port statt eines geteilten
    server.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => ok({ adresse: `http://127.0.0.1:${server.address().port}`, schliessen: () => server.close() }));
  });
}

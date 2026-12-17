// Web-Server der Engine (Arbeiter des Wächters server.mjs, aus E-010): liefert die Oberfläche aus public/, die Pflichtteile Agent-Chat und Agenten-Wand, Lager (mit Lernen und Aufbauten),
// Assets (mit 3D-Bühne und Einstellungen), 3D-Render (Render-Stufen), den Baustein Werkstatt live, three.js unter /three/ und Dateien aus ausgabe/. Keine Abhängigkeiten, nur Node 22+. Hört nur auf diesem Rechner (127.0.0.1): Der Agent-Chat kann Befehle ausführen.
//   PORT=3100 node server.mjs      (Vorgabe aus engine.json; belegt → nächster freier)
// Eigene Bereiche und Schnittstellen hängst du unten bei „Eigene Schnittstellen“ an.
import cluster from 'node:cluster';
import { Server as NetServer } from 'node:net';
import { Agent, createServer, request } from 'node:http';
import { dienstFehler, versuch as dienstVersuch } from './dienst-weiter.mjs';   // „noch einmal“ und Text der 502-Antwort (F-176)
import { createReadStream, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { basename, dirname, extname, join, normalize } from 'node:path';
import { agentenWand } from './agenten-live.mjs';
import { DATEN, WURZEL, STAND_ORDNER, staende } from './stand.mjs';
import { blenderOeffnen, darunter, kinderBeenden, oeffnen, zeigen, dateiManager } from './plattform.mjs';
import { KATEGORIEN, anzeigeOrt, assetPfad, assetWurzel, assetsLesen, lagerLesen, lagerNeu, lagerOrt, lagerWurzeln } from './bestand.mjs';
import { lernenApi } from './lernen.mjs';
import { aufbauDatei, aufbautenListe } from './aufbau.mjs';
import { einstellungenApi } from './einstellungen.mjs';
import { medienApi } from './medien.mjs';
import { notizbuecherApi } from './notizbuecher.mjs';
import { fragen } from './fragen-haken.mjs';
import { nutzerName } from '../public/nutzer.js';   // Anrede: engine.json → nutzer geht an die Seite (/api/engine)
import { ANHANG_MAX, ANHANG_MB } from './anhaenge.mjs';   // Grenze für Anhänge des Chats
import { ausDemFenster, fensterKoepfe, fensterSchutz, fensterStreng, schluesselGilt } from './fenster.mjs';   // Wahlkarten beantworten und Vorgabe der Rechte nur aus dem Fenster der Engine (F-075), seit F-149 mit Schlüssel
import { KOPF, debugZu, gleich } from './fenster-schluessel.mjs';
import { inhaltServer } from './inhalt.mjs';   // eigene Herkunft für Seiten mit Skripten (Nachtrag F-085)
import { aktionenWeb } from './aktionen-web.mjs';
import { ohmApi } from './ohm/web.mjs';   // Ohmwerk: Aufbauten, Bauteile, Rechnen   // jede Aktion ein Werkzeug für Agenten, live im Fenster (Vorlage 0.6.0)

if (!cluster.isWorker) throw new Error('Start nur mit node server.mjs');

const ENGINE = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8'));
const MIT_3D_RENDER = (ENGINE.bereiche ?? []).some((b) => b.id === 'render');   // Baustein 3D-Render an
const OEFFENTLICH = join(WURZEL, 'public'), AUSGABE = join(DATEN, 'ausgabe'), THREE = join(WURZEL, 'three');
const ARTEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.pdf': 'application/pdf', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.csv': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.stl': 'model/stl', '.hdr': 'image/vnd.radiance' };

// über seinen Socket; die Adresse gibt der Wächter mit. Die Vorgabe für neue Gespräche liest der Dienst selbst aus ausgabe/einstellungen.json.
const DIENST = process.env.ENGINE_DIENST_ADRESSE;
const DIENST_WARTEN = 15000;   // gewähltes Zeitlimit für eine Anfrage, während der Dienst neu startet
// Agenten-Wand: welche Sitzungen zum Chat der Engine gehören und die Codex-Gespräche, jeweils frisch vom Dienst vor jeder Anfrage an die Wand
let WAND = { laufend: new Map(), codex: [] };
const wand = agentenWand({ wurzel: WURZEL, laufend: () => WAND.laufend, codex: () => WAND.codex });
const FRAGEN = fragen();
// Werkzeuge der Engine (Vorlage 0.6.0, werkzeuge/aktionen-web.mjs): Aktionen mit Weg führt dieser Web-Server im Auftrag des Agenten-Dienstes aus
const WERKZEUGE = aktionenWeb({ wurzel: WURZEL, engine: ENGINE, dienst: process.env.ENGINE_DIENST_ADRESSE, kopf: KOPF, intern: () => FENSTER.intern, port: () => port });

// POST nur von der eigenen Seite (gleiche Herkunft, localhost), damit keine fremde Webseite den Agenten steuert
const eigeneSeite = (req) => { const o = req.headers.origin, h = String(req.headers.host ?? ''); return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) && (!o || o === `http://${h}`) && /json/.test(req.headers['content-type'] ?? 'application/json'); };
// Dasselbe ohne die JSON-Pflicht: für Dateien, die die Seite hochlädt (Anhänge der Notizen), und POST ohne Körper (Im Finder zeigen)
const vonHier = (req) => { const o = req.headers.origin, h = String(req.headers.host ?? ''), sfs = req.headers['sec-fetch-site']; return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h) && (!o || o === `http://${h}`) && (!sfs || sfs === 'same-origin' || sfs === 'none'); };
const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
// Körper einer POST-Anfrage als JSON (höchstens 64 KB)
const koerper = (req) => new Promise((ok, nein) => {
  let t = ''; req.setEncoding('utf8');
  req.on('data', (d) => { t += d; if (t.length > 65536) { nein(new Error('zu groß')); req.destroy(); } });
  req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { nein(new Error('kein JSON')); } }); req.on('error', nein);
});
// Öffnen und Im Finder zeigen: nur von der eigenen Seite, fehlende Datei ist 404
function aufMac(res, was, pfad) {
  if (!pfad) return json(res, { fehler: 'nicht gefunden' }, 404);
  try { const r = was === 'oeffnen' ? oeffnen(pfad) : zeigen(pfad); return json(res, { ok: true, art: r.art ?? null, dateiManager }); } catch (e) { return json(res, { fehler: e.message }, 404); }
}

// mit der Herkunft der Engine: Seit Karten und Rechte nur aus dem Fenster gehen (fenster.mjs), wäre sie genau dieses Fenster. Ausgenommen: /app/ und three.js.
const SANDBOX_ARTEN = new Set(['.html', '.htm', '.xhtml', '.svg', '.xml']);
// Gesperrte Orte unter ausgabe/: Der Dateiserver lieferte alles unter ausgabe/, auch Einstellungen, Gespräche des Agent-Chats und
// was eine Engine dort an Schlüsseln ablegt. Gesperrt sind immer die Einstellungen, die Gesprächsdateien
// (ausgabe/agent/<id>.json; Anhänge und Bildschirmfotos darunter bleiben lesbar, der Chat zeigt sie) und Protokolle; dazu, was engine.json unter
// datei.gesperrt nennt (Pfade relativ zu ausgabe/, ein Ordner sperrt alles darunter). Antwort wie bei einer fehlenden Datei: 404.
const GESPERRT = ['einstellungen.json', 'agent/dienst.log', 'check-letzter-fehler.log', ...(Array.isArray(ENGINE.datei?.gesperrt) ? ENGINE.datei.gesperrt : [])].map((g) => String(g).replace(/^\/+|\/+$/g, '')).filter(Boolean);
export function gesperrt(rel) {
  let r; try { r = normalize(decodeURIComponent(rel)).split('\\').join('/').replace(/^\/+/, ''); } catch { return true; }
  if (/^agent\/[^/]+\.(json|jsonl)$/i.test(r)) return true;
  const klein = r.toLowerCase();   // Mac und Windows unterscheiden Groß und Klein im Dateinamen nicht
  return GESPERRT.some((g) => klein === g.toLowerCase() || klein.startsWith(`${g.toLowerCase()}/`));
}
function datei(res, wurzel, rel, req) {
  let p; try { p = normalize(join(wurzel, decodeURIComponent(rel))); } catch { return json(res, { fehler: 'Pfad nicht lesbar' }, 400); }
  if (!darunter(wurzel, p) || !existsSync(p) || !statSync(p).isFile()) return json(res, { fehler: 'nicht gefunden' }, 404);
  try { if (!darunter(realpathSync(wurzel), realpathSync(p))) return json(res, { fehler: 'nicht gefunden' }, 404); } catch { return json(res, { fehler: 'nicht gefunden' }, 404); }
  const s = statSync(p), art = ARTEN[extname(p).toLowerCase()] ?? 'application/octet-stream';
  const kopf = SANDBOX_ARTEN.has(extname(p).toLowerCase()) && wurzel !== OEFFENTLICH && wurzel !== THREE ? { 'Content-Security-Policy': 'sandbox' } : {};
  const bereich = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');   // Videos brauchen Teilstücke
  // pipeline statt pipe: schließt die Datei, wenn der Browser abbricht (sonst bleibt je Abbruch ein Handle offen), und die Antwort, wenn die Datei verschwindet
  const strom = (opt) => pipeline(createReadStream(p, opt), res, () => {});
  if (bereich && (bereich[1] || bereich[2])) {
    // bytes=-500 heißt „die letzten 500“; ein Bereich hinter dem Dateiende (Video wurde kürzer) ist 416 – sonst wirft der Strom nach gesendetem Kopf und der Server endet
    const von = bereich[1] ? +bereich[1] : Math.max(0, s.size - +bereich[2]), bis = bereich[1] && bereich[2] ? Math.min(+bereich[2], s.size - 1) : s.size - 1;
    if (von > bis || von >= s.size) { res.writeHead(416, { 'Content-Range': `bytes */${s.size}` }); return res.end(); }
    res.writeHead(206, { ...kopf, 'Content-Type': art, 'Content-Range': `bytes ${von}-${bis}/${s.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': bis - von + 1 });
    return strom({ start: von, end: bis });
  }
  res.writeHead(200, { ...kopf, 'Content-Type': art, 'Content-Length': s.size, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' });
  strom();
}

// Anfragen dem Wächter melden (höchstens alle 5 s, bei kurzer Ruhe-Grenze in Prüfungen öfter): ein Probe-Server ohne Anfragen endet von selbst (server.mjs, F-028)
let gemeldet = 0; const MELDEN_MS = Math.min(5000, (Number(process.env.ENGINE_WEB_RUHE_MS) || 3600e3) / 10);
const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host ?? ''))) return json(res, { fehler: 'nur über localhost' }, 403);
  if (!['GET', 'HEAD'].includes(req.method) && !vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
  // Lager und Assets (Finder, Öffnen, Blender, neuer Eintrag) mit curl ohne Origin. Ausgenommen: /api/app/neustart (werkzeuge/neustart.mjs, Agenten starten den
  // Web-Server ohne Browser neu) und die Wege des Agenten-Dienstes (/api/app/agent…), der selbst prüft (Riegel und App-Werkzeuge kommen über den Socket).
  // Fehlt nur der Schlüssel (F-149): Die Antwort sagt es der Seite im Kopf, public/fenster.js fragt dann nach dem Code. Für Programme ändert das nichts.
  const schreibt = !['GET', 'HEAD'].includes(req.method), ohneSchluessel = schreibt && fensterStreng() && fensterKoepfe(req) && !schluesselGilt(req);
  if (ohneSchluessel) res.setHeader('X-Engine-Fenster', 'fehlt');
  // Agenten mit Werkzeugen (Vorlage 0.6.0): nur der Weg der Aktion, die der Agenten-Dienst nach Rechten und Karte freigab (agentWeg oben)
  if (schreibt && !ausDemFenster(req) && !WERKZEUGE.erlaubt(req) && !/^\/api\/app\/(neustart|agent|fenster|aktionen)(\/|$)/.test(String(req.url).split('?')[0])) return json(res, { fehler: ohneSchluessel ? FENSTER_FEHLT : 'nur aus dem Fenster der Engine' }, 403);
  if (Date.now() - gemeldet > MELDEN_MS) { gemeldet = Date.now(); try { process.send?.({ typ: 'anfrage' }); } catch { /* Wächter weg */ } }
  let url; try { url = new URL(req.url, 'http://localhost'); } catch { return json(res, { fehler: 'Ungültige Adresse' }, 400); }
  const pfad = url.pathname;
  WERKZEUGE.protokoll(req, res, schreibt);   // Wege ohne Eintrag im Verzeichnis der Aktionen notieren (nur in Pflichtprüfung und Tests, Vorlage 0.6.0)
  // Beim Neustart (neuer Web-Server lauscht schon): Eine Anfrage, die noch über eine alte Keep-Alive-Verbindung hier ankommt, geht mit 307 an
  // dieselbe Adresse zurück. Diese Verbindung schließt danach, die Wiederholung (gleiches Verfahren, gleicher Körper) nimmt nur noch der neue
  // Web-Server an. So antwortet nach einem Neustart immer der neue Code, auch für Dinge, die nur im Speicher eines Web-Servers liegen (Werkstatt).
  if (schliesst && !beendet) { res.writeHead(307, { Location: req.url, Connection: 'close', 'Cache-Control': 'no-store' }); return res.end(); }
  try {
    if (pfad === '/') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
    if (pfad === '/api/engine') return json(res, { name: ENGINE.name, kurz: ENGINE.kurz, bereiche: ENGINE.bereiche, ...(nutzerName(ENGINE.nutzer) ? { nutzer: nutzerName(ENGINE.nutzer) } : {}), ...(process.env.ENGINE_PROBE ? { probe: true } : {}), ...(INHALT ? { inhalt: INHALT } : {}) });   // probe: F-095; inhalt: Adresse für Seiten mit Skripten
    if (pfad.startsWith('/api/app/agenten')) { await wandAuffrischen(); return await wand.api(req, res, url, pfad.slice('/api/app/agenten'.length).split('/').filter(Boolean), (r) => eigeneSeite(r) && ausDemFenster(r)); }
    // Werkzeuge live (Vorlage 0.6.0): Strom, letzte Aktionen, Karten beantworten (nur aus dem Fenster, prüft der Dienst); an den Agenten-Dienst
    if (pfad === '/api/app/aktionen' || pfad.startsWith('/api/app/aktionen/')) { if (req.method === 'POST' && !eigeneSeite(req)) return json(res, { fehler: 'nur aus der Engine' }, 403); return await anDienst(req, res, url); }
    if (pfad === '/api/app/agent' || pfad.startsWith('/api/app/agent/')) {   // an den Agenten-Dienst; POST nur von der eigenen Seite (prüft der Dienst noch einmal)
      if (req.method === 'POST' && !(pfad === '/api/app/agent/anhang' ? vonHier(req) : eigeneSeite(req))) return json(res, { fehler: 'nur aus der Engine' }, 403);   // Anhänge roh
      return await anDienst(req, res, url);
    }
    if (pfad === '/api/app/neustart') return await neustartApi(req, res);   //
    if (pfad === '/api/app/fenster' || pfad.startsWith('/api/app/fenster/')) return await fensterApi(req, res, pfad.slice('/api/app/fenster'.length));   // F-149
    if (pfad === '/api/app/fragen' || pfad.startsWith('/api/app/fragen/')) {
      const t = pfad.split('/').slice(4).filter(Boolean).map(decodeURIComponent);
      return await FRAGEN.fragenApi(req, res, t, t[1] === 'antwort' ? (r) => eigeneSeite(r) && ausDemFenster(r) : eigeneSeite);
    }
    // Die gemeinsame Aufbau-Ansicht fragt nach einem Drucker. Diese Vorlage hat keinen eingerichtet.
    if (pfad === '/api/app/drucker' && req.method === 'GET') return json(res, { eingerichtet: false, hinweis: 'Kein Drucker in dieser Engine eingerichtet' });
    // Baustein „Werkstatt live“ (werkzeuge/stand.mjs, public/bausteine/werkstatt-live.js): für Engines, deren Werkstatt Schritte live zeigt
    if (pfad === '/api/app/werkstatt') return json(res, { staende: staende() });
    if (pfad.startsWith('/datei/werkstatt/')) return datei(res, STAND_ORDNER, pfad.slice('/datei/werkstatt/'.length), req);   // Bilder und Videos der Werkstatt
    // Oberfläche (public/ke/lernen.js, aufbauten.js) byte-gleich von dort kommt. Die Liste der Aufbauten fügt eigene und Beispiele zusammen.
    if (pfad === '/api/app/notizbuecher' || pfad.startsWith('/api/app/notizbuecher/')) return await notizbuecherApi(req, res, url, { eigeneSeite, vonHier });
    if (pfad === '/api/app/education' || pfad.startsWith('/api/app/education/')) return await lernenApi(req, res, url, vonHier);
    if (pfad === '/datei/ausgabe/aufbauten/index.json') return json(res, { aufbauten: aufbautenListe() });
    if (pfad.startsWith('/datei/ausgabe/aufbauten/')) { const [id, d, ...mehr] = pfad.slice('/datei/ausgabe/aufbauten/'.length).split('/').map((t) => { try { return decodeURIComponent(t); } catch { return ''; } }); const p = !mehr.length && aufbauDatei(id, d); return p ? datei(res, dirname(p), basename(p), req) : json(res, { fehler: 'nicht gefunden' }, 404); }
    if (pfad === '/api/app/finder' && req.method === 'POST') {   // Im Finder zeigen aus den Aufbauten: nur Dateien eines Aufbaus
      if (!vonHier(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      const m = /^ausgabe\/aufbauten\/([^/]+)\/([^/]+)$/.exec(url.searchParams.get('pfad') ?? ''); return aufMac(res, 'finder', m ? aufbauDatei(m[1], m[2]) : null);
    }
    // Medien im Agent-Chat: erste Seite eines PDFs aus ausgabe/ oder assets/ als Bild, nur lesen
    if (pfad.startsWith('/api/app/medien/')) return await medienApi(req, res, url, { ausgabe: AUSGABE, assets: assetWurzel('e').pfad });
    if (pfad.startsWith('/datei/ausgabe/')) { const rel = pfad.slice('/datei/ausgabe/'.length); return gesperrt(rel) ? json(res, { fehler: 'nicht gefunden' }, 404) : datei(res, AUSGABE, rel, req); }
    if (pfad.startsWith('/three/')) return datei(res, THREE, pfad.slice('/three/'.length), req);
    // Einstellungen (Assets › Einstellungen, werkzeuge/einstellungen.mjs); POST führt die Vorgabe des Agent-Chats nach
    // Die Vorgabe enthält die Rechte neuer Gespräche: ändern nur aus dem Fenster (F-075)
    if (pfad === '/api/app/einstellungen') return await einstellungenApi(req, res, { eigeneSeite: (r) => eigeneSeite(r) && ausDemFenster(r), vorgabe: null, port });
    // Lager (Bereich „Lager“, werkzeuge/bestand.mjs)
    if (pfad === '/api/app/lager') return json(res, { eintraege: lagerLesen(), zahl: ENGINE.lager?.zahl ?? 'Umfang', ordner: anzeigeOrt(lagerWurzeln()[0].pfad), dateiManager });
    if (pfad === '/api/app/lager/neu' && req.method === 'POST') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      try { return json(res, { eintrag: lagerNeu(await koerper(req)) }); } catch (e) { return json(res, { fehler: e.message }, 400); }
    }
    const lz = /^\/api\/app\/lager\/([^/]+)\/(oeffnen|finder)$/.exec(pfad);
    if (lz && req.method === 'POST') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      const o = lagerOrt(decodeURIComponent(lz[1])); return aufMac(res, lz[2], o ? o.datei ?? o.ordner : null);
    }
    if (pfad.startsWith('/datei/lager/')) { const [id, ...rest] = pfad.slice('/datei/lager/'.length).split('/'); const o = lagerOrt(decodeURIComponent(id)); return o ? datei(res, o.ordner, rest.join('/'), req) : json(res, { fehler: 'nicht gefunden' }, 404); }
    // Assets (Bereich „Assets“, werkzeuge/bestand.mjs); „finder“ ohne Kennung öffnet den Assets-Ordner selbst
    if (pfad === '/api/app/assets') return json(res, { kategorien: KATEGORIEN.map(({ id, name, symbol }) => ({ id, name, symbol })), assets: assetsLesen(), ordner: anzeigeOrt(assetWurzel('e').pfad), dateiManager });
    const az = /^\/api\/app\/assets\/(oeffnen|finder|blender)$/.exec(pfad);
    if (az && req.method === 'POST') {
      if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
      let o; try { o = await koerper(req); } catch (e) { return json(res, { fehler: e.message }, 400); }
      if (!o.id && az[1] === 'finder') { const w = assetWurzel('e').pfad; mkdirSync(w, { recursive: true }); return aufMac(res, 'oeffnen', w); }
      if (az[1] === 'blender') {   // In Blender öffnen (3D-Modelle): die .blend aus dem Eintrag, sonst das Modell importiert
        const a = assetsLesen().find((x) => x.id === o.id && x.art === '3d'), p = a && assetPfad(a.id); if (!p) return json(res, { fehler: 'nicht gefunden' }, 404);
        try { const r = blenderOeffnen(a.eintrag?.blend ? join(dirname(p), a.eintrag.blend) : p); return json(res, { ok: true, probe: !!r.probe, blend: !!a.eintrag?.blend }); } catch (e) { return json(res, { fehler: e.message }, 404); }
      }
      return aufMac(res, az[1], assetPfad(o.id));
    }
    if (pfad.startsWith('/datei/assets/')) { const [k, ...rest] = pfad.slice('/datei/assets/'.length).split('/'); const w = assetWurzel(k); return w ? datei(res, w.pfad, rest.join('/'), req) : json(res, { fehler: 'nicht gefunden' }, 404); }
    // Eigene Bauteil-Modelle von Ohmwerk: bauteile/modelle/ im Git, nur lesen, Wege und Schutz wie die Assets (datei: bleibt im Ordner)
    if (pfad.startsWith('/datei/modelle/')) return datei(res, join(WURZEL, 'bauteile', 'modelle'), pfad.slice('/datei/modelle/'.length), req);
    // Baustein 3D-Render (optional): Render-Stufen der 3D-Arbeiten (Stand, Bilder, Film, Ton, Starten, Stoppen), byte-gleich aus tools/app-stufen.mjs
    if (MIT_3D_RENDER && (pfad === '/api/app/stufen' || pfad.startsWith('/api/app/stufen/'))) { const { stufenApi } = await import('./app-stufen.mjs'); return await stufenApi(req, res, pfad.split('/').slice(4).map((t) => { try { return decodeURIComponent(t); } catch { return ''; } })); }
    // ── Eigene Schnittstellen deiner Engine hier ──
    // Ohmwerk: Aufbauten, Bauteile, Rechnen, Fassungen, Export, Inventar, Datenblätter (werkzeuge/ohm/web.mjs)
    if (pfad === '/api/app/ohm' || pfad.startsWith('/api/app/ohm/')) return await ohmApi(req, res, url, pfad.slice('/api/app/ohm'.length).split('/').filter(Boolean).map((t) => { try { return decodeURIComponent(t); } catch { return ''; } }), { eigeneSeite });
    // Ohne eigenes Symbol gibt es kein public/favicon.png: 204 statt 404, der Browser-Tab zeigt sein Standard-Symbol
    // wie die App ihres
    if (pfad === '/app/favicon.png' && !existsSync(join(OEFFENTLICH, 'favicon.png'))) { res.writeHead(204, { 'Cache-Control': 'no-store' }); return res.end(); }
    // Übergang der Brücke zur Mac-Hülle (public/uebergang.js): im Produkt nicht dabei, dann ein leeres Modul statt 404 (engine.js lädt es immer)
    if (pfad === '/app/uebergang.js' && !existsSync(join(OEFFENTLICH, 'uebergang.js'))) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('// kein Übergang\n'); }
    // Übergang auf neutrale Namen (public/ke/uebergang-namen.js): ebenso; die Wand und die Spalten laden es immer und nehmen dann nur die neuen Namen
    if (pfad === '/app/ke/uebergang-namen.js' && !existsSync(join(OEFFENTLICH, 'ke', 'uebergang-namen.js'))) { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end('// kein Übergang\n'); }
    if (pfad.startsWith('/app/')) return datei(res, OEFFENTLICH, pfad.slice('/app/'.length) || 'index.html', req);
    return json(res, { fehler: 'nicht gefunden' }, 404);
  } catch (e) { console.error(e); if (!res.headersSent) json(res, { fehler: e.message }, 500); else res.end(); }
});

// ── Agenten-Dienst: Anfragen über seinen Socket weiterreichen ──
// Startet der Dienst gerade neu (Socket fehlt, er nimmt nichts an oder antwortet 503 mit „X-Dienst: zu“, dann hat er nichts getan), versucht es
// die Anfrage weiter, bis DIENST_WARTEN um ist. GET und HEAD ändern nichts: Sie gehen bei jedem Fehler der Verbindung noch einmal (F-176).
// Eine POST-Anfrage, die mittendrin abbricht, wird nie wiederholt: Ob der Dienst sie schon ausgeführt hat, wüsste niemand. Die Regeln stehen in
// werkzeuge/dienst-weiter.mjs (nochmal), die 502-Antwort nennt den Fehlercode.
const STROEME = new Set();   // offene Live-Ströme: enden beim Neustart, der Browser verbindet sich neu
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ROH_MAX = 1 << 20;   // Anhänge des Chats dürfen größer sein: ANHANG_MAX aus anhaenge.mjs
const roh = (req, max = ROH_MAX) => new Promise((ok, nein) => { const t = []; let n = 0; req.on('data', (d) => { n += d.length; if (n > max) { nein(new Error('zu groß')); req.destroy(); } else t.push(d); }); req.on('end', () => ok(Buffer.concat(t))); req.on('error', nein); });
const OHNE = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length']);   // gelten je Verbindung, nicht für die Weitergabe
const kopfOhne = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => !OHNE.has(k.toLowerCase())));
// Verbindungen zum Dienst offen halten (keep-alive): Mit „Connection: close“ schloss der Dienst den Socket gleich nach seiner
// Antwort, und Node meldete bei zwei gleichzeitigen größeren Anfragen (Anhänge) „write EPIPE“, obwohl der Dienst alles gelesen, ausgeführt und mit
// 200 geantwortet hatte (nachgestellt am 16.11.2026: 400 von 800 parallelen Anfragen mit 40 und 22 KB, mit keep-alive 0; Test in
// tests/agent-anhaenge.test.mjs). Freie Sockets schließt der Web-Server nach 2 s selbst, vor dem Dienst (Node-Vorgabe 5 s). Trifft eine Anfrage
// doch einen Socket, den der Dienst gerade schließt (ECONNRESET auf einem wiederverwendeten Socket), hat er sie nie gelesen: dann noch einmal.
// Der Live-Strom bleibt auf eigener Verbindung (agent: false), er ist lange offen.
const ZUM_DIENST = new Agent({ keepAlive: true, timeout: 2000 });
function versuch(req, ziel, koerper) {
  const kopf = { ...kopfOhne(req.headers), ...(koerper ? { 'content-length': koerper.length } : {}) }, lang = req.method === 'GET' && /\/live(\?|$)/.test(ziel);
  // Der Dienst kennt die Schlüssel der Fenster nicht (F-149): Der Web-Server prüft das Fenster und bürgt mit dem internen Geheimnis. Was die Anfrage
  // selbst in diesem Kopf mitbrachte, geht nie weiter.
  delete kopf[KOPF]; if (FENSTER.intern && ausDemFenster(req)) kopf[KOPF] = FENSTER.intern;
  return dienstVersuch({ adresse: DIENST, agent: lang ? false : ZUM_DIENST, methode: req.method, ziel, kopf, koerper, live: lang });
}
async function anDienst(req, res, url) {
  let koerper = null;
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const anhang = url.pathname === '/api/app/agent/anhang', max = anhang ? ANHANG_MAX : ROH_MAX, zuGross = anhang ? `zu groß (höchstens ${ANHANG_MB} MB)` : 'zu groß';
    if (Number(req.headers['content-length']) > max) return json(res, { fehler: zuGross }, 413);
    try { koerper = await roh(req, max); } catch (e) { return json(res, { fehler: e.message === 'zu groß' ? zuGross : e.message }, 413); }
  }
  const live = req.method === 'GET' && /\/live$/.test(url.pathname), bis = Date.now() + DIENST_WARTEN;
  let weg = false, zuletzt = ''; res.on('close', () => { weg = true; });   // zuletzt: Code des letzten Fehlers, nach dem es noch einmal ging
  for (;;) {
    const v = await versuch(req, url.pathname + url.search, koerper); if (v.code) zuletzt = v.code;
    if (v.antwort) {
      if (weg) { v.anfrage.destroy(); return; }
      return live ? stromWeiter(res, v) : (res.writeHead(v.antwort.statusCode, kopfOhne(v.antwort.headers)), pipeline(v.antwort, res, () => {}));
    }
    if (weg) return;
    if (v.fehler || Date.now() > bis) {
      // Live-Strom: als leerer Strom antworten, dann versucht es der Browser von selbst wieder (bei einem Fehler gäbe EventSource auf)
      if (live) { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }); return res.end('retry: 1000\n\n'); }
      return json(res, v.fehler ? dienstFehler(v.fehler) : { fehler: 'Der Agenten-Dienst antwortet gerade nicht. Gleich noch einmal versuchen.', ...(zuletzt ? { code: zuletzt } : {}) }, v.fehler ? 502 : 503);
    }
    await warte(100);
  }
}
// Live-Strom des Chats: zuerst „retry: 500“, damit der Browser sich nach einem Neustart schnell neu verbindet (sonst nach einigen Sekunden)
function stromWeiter(res, { antwort: a, anfrage: r }) {
  res.writeHead(a.statusCode, { ...kopfOhne(a.headers), Connection: 'keep-alive' });
  if (a.statusCode !== 200) return pipeline(a, res, () => {});
  res.write('retry: 500\n\n');
  const schluss = () => { STROEME.delete(schluss); r.destroy(); if (!res.writableEnded) res.end(); };
  STROEME.add(schluss);
  a.on('data', (d) => res.write(d)); a.on('end', schluss); a.on('error', schluss); a.on('close', schluss); res.on('close', schluss);
}
function dienstJson(pfad, ms = 3000) {
  return new Promise((ok, nein) => {
    const r = request({ socketPath: DIENST, path: pfad, agent: false, timeout: ms }, (a) => { let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; }); a.on('end', () => { try { ok(JSON.parse(t)); } catch (e) { nein(e); } }); });
    r.on('timeout', () => r.destroy(new Error('Zeitlimit'))); r.on('error', nein); r.end();
  });
}
async function wandAuffrischen() {
  try { const d = await dienstJson('/dienst/wand'); WAND = { laufend: new Map(d.laufend), codex: d.codex }; } catch { /* Dienst startet gerade neu: letzter Stand */ }
}

// ── Fenster-Schlüssel (werkzeuge/fenster-schluessel.mjs) ──
// Der Wächter hält Schlüssel und Codes. Dieser Web-Server holt sie beim Start über die Leitung von node:cluster und lauscht erst danach.
//   GET  /api/app/fenster           { schutz: huelle | code | alt, frei: stimmt der Schlüssel dieser Anfrage? }
//   POST /api/app/fenster/koppeln   { code } → { schluessel }: Code aus dem Terminal oder aus der App gegen einen eigenen Schlüssel für dieses Fenster
// POST /api/app/fenster/code → { code }: neuer Code für ein Browser-Fenster; nur mit gültigem Schlüssel
const FENSTER = { art: 'alt', intern: '', schluessel: [] };
const FENSTER_FEHLT = 'Dieses Fenster ist noch nicht freigeschaltet. Den Code eingeben, den das Terminal der Engine zeigt (in der App: Ansicht › Code für den Browser).';
async function fensterHolen() {
  // Ohne das Kennzeichen läuft noch ein Wächter von vor F-149 (server.mjs wirkt erst nach Beenden und Öffnen der App): Köpfe wie bisher
  if (!process.env.ENGINE_FENSTER) return fensterSchutz({ streng: false });
  delete process.env.ENGINE_FENSTER;
  try { Object.assign(FENSTER, await waechter({ typ: 'fenster' }, 10000)); } catch (e) { FENSTER.art = 'code'; console.error(`Fenster-Schlüssel: ${e.message} Karten und Rechte gehen nicht, bis der Web-Server neu startet.`); }
  fensterSchutz(FENSTER.art === 'alt' ? { streng: false } : { streng: true, gilt: (s) => FENSTER.schluessel.some((x) => gleich(x, s)) });
}
async function fensterApi(req, res, rest) {
  if (!rest && req.method === 'GET') return json(res, { schutz: FENSTER.art, frei: !fensterStreng() || schluesselGilt(req) });
  if (req.method !== 'POST') return json(res, { fehler: 'unbekannt' }, 404);
  if (!fensterStreng()) return json(res, { fehler: 'Diese Engine prüft noch ohne Schlüssel (alte App). Kein Code nötig.' }, 409);
  if (rest === '/code') {
    if (!schluesselGilt(req)) return json(res, { fehler: 'nur aus dem Fenster der Engine' }, 403);
    try { return json(res, await waechter({ typ: 'fenster-code' }, 10000)); } catch (e) { return json(res, { fehler: e.message }, 503); }
  }
  if (rest === '/koppeln') {
    if (!eigeneSeite(req) || !fensterKoepfe(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
    let o; try { o = await koerper(req); } catch (e) { return json(res, { fehler: e.message }, 400); }
    let r; try { r = await waechter({ typ: 'fenster-koppeln', code: String(o.code ?? '').slice(0, 40) }, 10000); } catch (e) { return json(res, { fehler: e.message }, 503); }
    if (!r?.schluessel) return json(res, { fehler: r?.fehler ?? 'Der Code stimmt nicht.' }, r?.code ?? 403);
    FENSTER.schluessel.push(r.schluessel); res.removeHeader('X-Engine-Fenster');
    return json(res, { schluessel: r.schluessel });
  }
  return json(res, { fehler: 'unbekannt' }, 404);
}

// ── Neustart: Der Wächter macht ihn; dieser Server fragt nur und gibt die Antwort weiter ──
let nr = 0; const WARTEN = new Map();
const waechter = (o, ms = 60000) => new Promise((ok, nein) => {
  const n = ++nr, uhr = setTimeout(() => { WARTEN.delete(n); nein(new Error('Der Wächter antwortet nicht.')); }, ms);
  WARTEN.set(n, (m) => { clearTimeout(uhr); ok(m.ergebnis); });
  try { process.send({ ...o, nr: n }); } catch (e) { clearTimeout(uhr); WARTEN.delete(n); nein(e); }
});
async function neustartApi(req, res) {
  if (req.method === 'GET') { try { return json(res, await waechter({ typ: 'stand' }, 10000)); } catch (e) { return json(res, { fehler: e.message }, 503); } }
  if (req.method !== 'POST') return json(res, { fehler: 'Nur GET oder POST' }, 405);
  if (!eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
  let o; try { o = await koerper(req); } catch (e) { return json(res, { fehler: e.message }, 400); }
  // Hintergrundarbeit (hier 3D-Render) vor einem Neustart schützen; eigene Arbeiten in arbeitImWeb ergänzen.
  const laeuft = await arbeitImWeb();
  if (laeuft.length && o.trotzdem !== true) return json(res, { fehler: `Im Web-Server läuft noch: ${laeuft.join('; ')}. Das endet mit ihm. Neu starten, wenn es fertig ist, oder mit „trotzdem“.`, laeuft }, 409);
  try { const r = await waechter({ typ: 'neustart', dienst: o.dienst === true }); return json(res, r, r.ok ? 200 : 500); } catch (e) { return json(res, { fehler: e.message }, 503); }
}
// Was im Web-Server gerade arbeitet und mit ihm enden würde. Neue Hintergrundarbeit, die ein Neustart nicht abbrechen soll, kommt hierher.
async function arbeitImWeb() {
  if (!MIT_3D_RENDER) return [];
  const { liste } = await import('./app-stufen.mjs');
  return liste().filter((a) => a.zustand === 'laeuft').map((a) => `3D-Render „${a.titel}“`);
}

let port = Number(process.env.PORT || ENGINE.port || 3100);
server.on('error', (e) => { if (e.code === 'EADDRINUSE' && !process.env.PORT && port < (ENGINE.port || 3100) + 20) { port++; server.listen(port, '127.0.0.1'); } else throw e; });
server.on('listening', () => { if (!process.env.ENGINE_WEB_NEU) console.log(`${ENGINE.name}: http://localhost:${port}/app/`); });
// Inhalte mit Skripten (engine.json → inhalt, werkzeuge/inhalt.mjs): eigener Server, eigene Herkunft; nur wenn die Engine Ordner nennt
let INHALT = null;
server.once('listening', () => {   // erst jetzt steht der Port fest (frame-ancestors)
  const wurzeln = Object.fromEntries((Array.isArray(ENGINE.inhalt) ? ENGINE.inhalt : []).filter((x) => /^[\w-]+$/.test(x?.id ?? '') && x.ordner).map((x) => [x.id, join(WURZEL, x.ordner)]));
  if (process.env.ENGINE_INHALT_ORDNER) wurzeln.probe = process.env.ENGINE_INHALT_ORDNER;
  if (Object.keys(wurzeln).length) inhaltServer({ wurzeln, eingebettetVon: [`http://localhost:${port}`, `http://127.0.0.1:${port}`] }).then((x) => { INHALT = x.adresse; }, (e) => console.error(`Inhalte: ${e.message}`));
});
// Eine offene Verbindung (etwa der Live-Strom des Chats) ist Nutzung, auch ohne neue Anfrage.
if (Number(process.env.ENGINE_WEB_RUHE_MS) > 0) setInterval(() => {
  server.getConnections((fehler, anzahl) => { if (!fehler && anzahl > 0) try { process.send?.({ typ: 'anfrage' }); } catch { /* Wächter weg */ } });
}, Math.max(50, MELDEN_MS)).unref();

// Aufhören, weil ein neuer Web-Server schon lauscht (Neustart): nichts Neues annehmen, offene Anfragen zu Ende, Live-Ströme schließen.
// Nur das Lauschen beenden: http.Server.close() schlösse seit Node 19 auch Verbindungen, die eben angenommen wurden und deren Anfrage noch
// unterwegs ist. Gemessen mit node:cluster (Node 26.7.0): so 5 Fehler (ECONNRESET) in 11.760 Anfragen bei 5 Wechseln, mit
// net.Server.prototype.close 0 in 24.027 Anfragen bei 10 Wechseln. Ruhende Keep-Alive-Verbindungen laufen über keepAliveTimeout aus (5 s, Node
// sagt es den Clients im Kopf „Keep-Alive: timeout=5“, sie verwerfen sie vorher selbst); sie früher zu schließen traf im Test eine Anfrage, die gerade
// darüber ging (ECONNRESET). Was bis dahin darüber kommt, geht mit 307 an den neuen Web-Server (oben). Was nach 6,5 s noch offen ist, wird geschlossen.
// Endet die Engine (App beendet, Strg+C: ende), übernimmt niemand: dann alle Verbindungen sofort zu und aus.
let schliesst = false, beendet = false;
function aufhoeren(ende = false) {
  if (schliesst && !ende) return; schliesst = true; beendet ||= ende;
  for (const s of [...STROEME]) s();
  WERKZEUGE.aufhoeren();   // keine neuen Aufträge für Werkzeuge mehr; der neue Web-Server hört schon zu
  kinderBeenden();
  if (ende) { server.close(); server.closeAllConnections(); return void setImmediate(() => process.exit(0)); }
  NetServer.prototype.close.call(server, () => process.exit(0));
  setTimeout(() => { server.closeAllConnections(); process.exit(0); }, server.keepAliveTimeout + 1500).unref();
}
process.on('message', (m) => {
  if (m?.typ === 'aufhoeren') return aufhoeren(m.ende === true);
  if (m?.nr && WARTEN.has(m.nr)) { WARTEN.get(m.nr)(m); WARTEN.delete(m.nr); }
});
process.on('SIGTERM', () => aufhoeren(true)); process.on('SIGINT', () => aufhoeren(true));
// Wie auch immer dieser Prozess endet (auch wenn der Wächter wegfällt und node:cluster ihn beendet): keine Kindprozesse zurücklassen
process.on('exit', () => kinderBeenden());

// Erst die Fenster-Schlüssel vom Wächter holen, dann lauschen (F-149): Vorher gilt keine Anfrage als „aus dem Fenster“.
await debugZu((t) => console.error(t));
await fensterHolen();
server.listen(port, '127.0.0.1');
server.once('listening', () => WERKZEUGE.starten());   // Werkzeuge: Aufträge des Agenten-Dienstes annehmen (Vorlage 0.6.0)

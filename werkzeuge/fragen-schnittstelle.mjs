// den Kopf. Übernommen am 16.11.2026. Ablage und Befehl der Agenten: werkzeuge/frage.mjs.
//   GET  <Wurzel>                      offene Fragen, Antworten mit hängender Weitergabe, zuletzt beantwortete
//   GET  <Wurzel>/<id>                 eine Frage
//   GET  <Wurzel>/<id>/bild/<datei>    ein Bild der Frage (nur Dateien, die in der Frage stehen)
//   POST <Wurzel>/<id>/weitergeben     was bei der Weitergabe scheiterte, noch einmal versuchen
// Weitergabe über zwei austauschbare Haken, jeder `async (frage, satz) => …` (wirft bei Misserfolg; `satz` ist die Antwort in Worten):
//   chat    wird gerufen, wenn die Frage aus einem Gespräch kommt (frage.herkunft.chat): die Antwort als Nachricht an diesen Chat
//   wunsch  wird gerufen, wenn die Frage eine Wunsch-Nummer hat (frage.wunsch): die Antwort als Notiz an den Wunsch
// Fehlt ein Haken, wird dieser Teil nicht weitergegeben (er hängt nie). Die Haken der Vorlage: werkzeuge/fragen-haken.mjs (dort auch verdrahtet).
// Eine Antwort geht nie verloren: Sie steht schon in der Datei, wenn die Weitergabe beginnt; scheitert ein Teil, bleibt der Fehler in der Datei
// und in der Antwort der Schnittstelle sichtbar (die Karte zeigt „Noch einmal senden“), und nur der gescheiterte Teil wird wiederholt.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import { alle, beantworten, bildPfad, lesen, weitergabeSetzen } from './frage.mjs';

const json = (res, o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const koerper = async (req, max = 20_000) => { let t = ''; req.setEncoding?.('utf8'); for await (const d of req) { t += d; if (t.length > max) throw new Error('zu groß'); } return t ? JSON.parse(t) : {}; };
const frei = (n) => String(n ?? '').replace(/\s+/g, ' ').trim();

export function ansicht(f, wurzel = '/api/app/fragen') {
  const bild = (b) => `${wurzel}/${encodeURIComponent(f.id)}/bild/${encodeURIComponent(b.datei)}`;
  const haengt = f.status === 'beantwortet' && !!f.weitergabe && Object.values(f.weitergabe).some((w) => w && w.ok === false);
  return { ...f, bilder: f.bilder.map((b) => ({ ...b, url: bild(b) })), haengt };
}
// Antworttext für den Chat und die Notiz: „Wahl B (Blatt „Neue Kappe“ im 3D-Druck), dazu: …“
export function antwortSatz(f) {
  const a = f.antwort, w = f.wahl.find((x) => x.k === a.wahl), b = f.bilder.find((x) => x.wahl === a.wahl && x.titel);
  const was = a.wahl ? `${f.wahl.length > 2 || !['Ja', 'Nein'].includes(a.wahl) ? 'Wahl ' : ''}${a.wahl}${w?.text ? ` (${w.text})` : b ? ` (${b.titel})` : ''}` : '';
  return [was, a.text && (was ? `dazu: ${a.text}` : a.text)].filter(Boolean).join(', ');
}
async function teil(wer, tu) {
  try { await tu(); return { ok: true, zeit: Date.now(), fehler: '' }; } catch (e) { return { ok: false, zeit: Date.now(), fehler: `${wer}: ${frei(e.message).slice(0, 300)}` }; }
}

// haken: { chat?, wunsch?, wurzel? }. Gibt { fragenApi, weitergeben, antwortGeben } zurück.
export function fragenSchnittstelle({ chat = null, wunsch = null, wurzel = '/api/app/fragen' } = {}) {
  // Weitergabe: nur, was noch nicht angekommen ist (ok !== true)
  const laufend = new Map();
  function weitergeben(id) {
    if (!laufend.has(id)) {
      const versuch = Promise.resolve().then(() => zustellen(id)).finally(() => laufend.delete(id));
      laufend.set(id, versuch);
    }
    return laufend.get(id);
  }
  async function zustellen(id) {
    const f = lesen(id); if (!f || f.status !== 'beantwortet') throw new Error('Diese Frage ist nicht beantwortet.');
    const w = { chat: f.weitergabe?.chat ?? null, wunsch: f.weitergabe?.wunsch ?? null }, satz = antwortSatz(f);
    if (chat && f.herkunft?.chat && w.chat?.ok !== true) w.chat = await teil('Chat', () => chat(f, satz));
    if (wunsch && f.wunsch && w.wunsch?.ok !== true) w.wunsch = await teil('Wunsch', () => wunsch(f, satz));
    return ansicht(weitergabeSetzen(id, w), wurzel);
  }
  async function antwortGeben(id, { wahl = '', text = '' } = {}) {
    beantworten(id, { wahl, text, quelle: 'app' });
    weitergabeSetzen(id, { chat: null, wunsch: null });
    return weitergeben(id);
  }
  async function fragenApi(req, res, teile, eigeneSeite) {
    const [id, was, datei] = teile;
    try {
      if (req.method === 'POST' && !eigeneSeite(req)) return json(res, { fehler: 'nur aus der Engine' }, 403);
      if (!id) {
        const L = alle().map((f) => ansicht(f, wurzel)), jung = Date.now() - 36 * 3600e3;
        return json(res, {
          offen: L.filter((f) => f.status === 'offen').sort((a, b) => a.erstellt - b.erstellt || a.id.localeCompare(b.id)),
          haengt: L.filter((f) => f.haengt),
          beantwortet: L.filter((f) => f.status === 'beantwortet' && f.antwort.zeit > jung).sort((a, b) => b.antwort.zeit - a.antwort.zeit).slice(0, 12),
        });
      }
      const f = lesen(id); if (!f) return json(res, { fehler: 'Frage unbekannt' }, 404);
      if (req.method === 'GET' && was === 'bild') {
        const p = bildPfad(f, datei); if (!p || !existsSync(p)) return json(res, { fehler: 'Bild unbekannt' }, 404);
        res.writeHead(200, { 'Content-Type': MIME[extname(p).toLowerCase()] ?? 'application/octet-stream', 'Content-Length': statSync(p).size, 'Cache-Control': 'max-age=3600' });
        return void createReadStream(p).pipe(res);
      }
      if (req.method === 'GET' && !was) return json(res, ansicht(f, wurzel));
      if (req.method !== 'POST') return json(res, { fehler: 'unbekannt' }, 404);
      const o = await koerper(req).catch((e) => { throw Object.assign(new Error(e.message), { code400: true }); });
      if (was === 'antwort') {
        let r; try { r = await antwortGeben(id, { wahl: o.wahl, text: o.text }); } catch (e) { return json(res, { fehler: e.message }, 409); }
        return json(res, { ok: true, frage: r, weitergabe: r.weitergabe, haengt: r.haengt });
      }
      if (was === 'weitergeben') {
        let r; try { r = await weitergeben(id); } catch (e) { return json(res, { fehler: e.message }, 409); }
        return json(res, { ok: true, frage: r, weitergabe: r.weitergabe, haengt: r.haengt });
      }
      return json(res, { fehler: 'unbekannt' }, 404);
    } catch (e) { return json(res, { fehler: e.message }, e.code400 ? 400 : 500); }
  }
  return { fragenApi, weitergeben, antwortGeben };
}

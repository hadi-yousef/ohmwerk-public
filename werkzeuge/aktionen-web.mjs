// Werkzeuge der Engine im Web-Server (Vorlage 0.6.0). Ein Modul, damit eine Engine mit eigenem werkzeuge/web.mjs nur fünf Stellen einsetzt
// (docs/ANGLEICHEN.md im Baukasten, Nachtrag 0.6.0):
//   const WERKZEUGE = aktionenWeb({ wurzel, engine, dienst, kopf, intern: () => FENSTER.intern, port: () => port });
//   1. in der Prüfung „nur aus dem Fenster“: && !WERKZEUGE.erlaubt(req) und aktionen in der Liste der Wege des Dienstes
//   2. gleich nach dem Lesen des Pfads: WERKZEUGE.protokoll(req, res, schreibt)
//   3. Weg /api/app/aktionen(/…) an den Agenten-Dienst (wie /api/app/agent)
//   4. nach dem Lauschen: WERKZEUGE.starten()        5. in aufhoeren(): WERKZEUGE.aufhoeren()
// Was es tut: Der Agenten-Dienst entscheidet über jeden Aufruf (Rechte, Karte im Fenster, werkzeuge/aktionen-dienst.mjs) und schickt Aufträge für Aktionen mit
// Weg über /dienst/wege an den Web-Server. Der ruft sich selbst mit einem Geheimnis, das nur die Web-Server dieses Laufs kennen (aus dem internen Geheimnis
// des Wächters abgeleitet; ohne es je Prozess). erlaubt(req) lässt eine Anfrage damit nur auf den Weg der genannten Aktion: Karten, Rechte und alles, was
// das Fenster braucht, gehen so nie. protokoll(): In Pflichtprüfung und Tests (ENGINE_WEGE_PROTOKOLL) notiert der Web-Server jeden Weg, der etwas tat und
// weder Werkzeug noch in aktionen.keinWerkzeug ist.
import { eintragen } from './wege-protokoll.mjs';
import { createHmac, randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { WEGE_JSON_GRENZE, ergebnisText, zuGross } from './wege-ergebnis.mjs';
import { aktionen, passt } from './aktionen.mjs';
import { agentWegErlauben } from './fenster.mjs';

const AGENT_KOPF = 'x-engine-agent', AKTION_KOPF = 'x-engine-aktion';

export function aktionenWeb({ wurzel, engine, dienst, kopf, intern = () => '', port = () => 0 }) {
  const V = aktionen(wurzel, { engine }), PROTOKOLL = process.env.ENGINE_WEGE_PROTOKOLL || '';
  let geheim = randomBytes(32).toString('hex'), strom = null, aus = false;
  const pfadVon = (req) => String(req.url ?? '').split('?')[0];

  function erlaubt(req) {
    const s = req.headers[AGENT_KOPF]; if (typeof s !== 'string' || s !== geheim) return false;
    const x = V.alle.find((w) => w.name === req.headers[AKTION_KOPF]); return !!x?.muster && passt(x.muster, req.method, pfadVon(req));
  }
  agentWegErlauben(erlaubt);   // eigene Wege, die selbst ausDemFenster prüfen, gehen damit als Werkzeug (Vorlage 0.6.1, fenster.mjs)
  function protokoll(req, res, schreibt = !['GET', 'HEAD'].includes(req.method)) {
    const pfad = pfadVon(req);
    if (!PROTOKOLL || !schreibt || !pfad.startsWith('/api/')) return;
    res.on('finish', () => { if (![403, 404, 405].includes(res.statusCode) && !V.wegVon(req.method, pfad)) eintragen(PROTOKOLL, `${req.method} ${pfad}`); });
  }
  // Aufträge vom Dienst holen (Ereignisstrom); geht er zu (Dienst startet neu), gleich wieder verbinden
  function hoeren() {
    if (aus || !dienst) return;
    const r = request({ socketPath: dienst, path: '/dienst/wege', agent: false, headers: { [kopf]: intern() } }, (a) => {
      if (a.statusCode !== 200) { a.resume(); return void setTimeout(hoeren, 1000).unref(); }
      let rest = ''; a.setEncoding('utf8');
      a.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 2); if (z.startsWith('data: ')) try { ausfuehren(JSON.parse(z.slice(6))); } catch { /* kaputt */ } } });
      a.on('end', () => { strom = null; setTimeout(hoeren, 300).unref(); });
    });
    r.on('error', () => { strom = null; setTimeout(hoeren, 500).unref(); });
    r.end(); strom = r;
  }
  // Die Anfrage an sich selbst; 307 heißt: dieser Web-Server hört gerade auf, der neue übernimmt (Neustart)
  function selbst(m, versuch = 0) {
    return new Promise((ok) => {
      const k = m.koerper == null ? null : Buffer.from(String(m.koerper)), p = port();
      const r = request({ host: '127.0.0.1', port: p, path: m.pfad, method: m.methode, agent: false,
        headers: { Host: `127.0.0.1:${p}`, 'Content-Type': 'application/json', [AGENT_KOPF]: geheim, [AKTION_KOPF]: String(m.name ?? ''), ...(k ? { 'Content-Length': k.length } : {}) } }, (a) => {
        let t = '', uebergross = false;
        a.setEncoding('utf8');
        a.on('data', (d) => {
          if (uebergross) return;
          if (t.length + d.length > WEGE_JSON_GRENZE) { uebergross = true; t = ''; }
          else t += d;
        });
        a.on('error', (e) => ok({ status: 0, antwort: { fehler: e.message } }));
        a.on('end', () => {
          if (a.statusCode === 307 && versuch < 3) return ok(selbst(m, versuch + 1));
          if (uebergross) return ok(zuGross());
          let antwort = t; try { antwort = JSON.parse(t); } catch { antwort = t.slice(0, 4000); }
          ok({ status: a.statusCode, antwort });
        });
      });
      r.on('error', (e) => ok({ status: 0, antwort: { fehler: e.message } }));
      r.end(k ?? undefined);
    });
  }
  function zustellen(k) {
    return new Promise((ok, nein) => {
      const r = request({ socketPath: dienst, path: '/dienst/wege/ergebnis', method: 'POST', agent: false, headers: { 'Content-Type': 'application/json', 'Content-Length': k.length, [kopf]: intern() } }, (a) => {
        let quittung = '';
        a.setEncoding('utf8');
        a.on('data', (d) => { if (quittung.length < 1024) quittung += d; });
        a.on('error', nein);
        a.on('end', () => {
          try {
            if (a.statusCode !== 200 || JSON.parse(quittung).ok !== true) throw new Error('keine Bestätigung');
            ok();
          } catch (x) { nein(new Error(`HTTP ${a.statusCode}: ${x.message}`)); }
        });
      });
      r.setTimeout(5000, () => r.destroy(new Error('Dienst antwortet nicht')));
      r.on('error', nein);
      r.end(k);
    });
  }
  async function ausfuehren(m) {
    if (m?.typ !== 'weg' || typeof m.pfad !== 'string' || !m.pfad.startsWith('/api/')) return;
    const e = await selbst(m), k = Buffer.from(ergebnisText(m.nr, e));
    // Nur die Zustellung wiederholen. Die Aktion selbst kann bereits geschrieben haben.
    try { await zustellen(k); }
    catch {
      try { await zustellen(k); }
      catch (x) { console.error('Werkzeugergebnis konnte nicht bestätigt werden:', m.nr, x.message); }
    }
  }
  return {
    verzeichnis: V, erlaubt, protokoll,
    // nach dem Lauschen: Geheimnis aller Web-Server dieses Laufs (beim Neustart nimmt node:cluster die Anfrage an sich selbst auch der andere an), dann zuhören
    starten() { const i = intern(); if (i) geheim = createHmac('sha256', i).update('aktion-weg').digest('hex'); hoeren(); },
    aufhoeren() { aus = true; strom?.destroy(); },
  };
}

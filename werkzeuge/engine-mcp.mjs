#!/usr/bin/env node
// MCP-Server „engine“ (Vorlage 0.6.0): die Werkzeuge dieser Engine für Agenten, die im Projekt arbeiten, vor allem Claude Code und Codex in
// T3. Claude Code startet ihn aus .mcp.json (freigegeben in .claude/settings.json), Codex aus .codex/config.toml (gilt in Projekten, denen Codex vertraut,
// auch in ihren Worktrees); beide mit dem Projektordner als Arbeitsordner. Die Liste kommt aus dem Verzeichnis (werkzeuge/aktionen.mjs) ohne Netz, darum
// antwortet er sofort, auch wenn die Engine nicht läuft (F-092: nie blockieren). Aufrufe gehen über den Socket an den Agenten-Dienst (werkzeuge/aktionen-dienst.mjs)
// mit dem Ausweis der Engine (werkzeuge/ausweis.mjs), nie mit dem Schlüssel des Fensters. Läuft die Engine nicht, sagt das Ergebnis es klar.
// Wer handelt, sieht der Nutzer im Fenster: Name des Programms (initialize → clientInfo), T3-Chat (T3CODE_THREAD_ID), Sitzung von Claude Code.
// Im Agent-Chat der Engine selbst (ENGINE_GESPRAECH gesetzt) bietet er nichts an: Dort gibt es dieselben Werkzeuge als mcp__app__… mit den Rechten des Gesprächs.
// Worktree: Läuft dort keine eigene Engine, gilt die Engine im Hauptordner des Repos (dort arbeitet die App).
// MCP über stdio, eine JSON-RPC-Nachricht je Zeile, ohne Pakete.
import { heimatPruefen } from './heimat.mjs';
import { createInterface } from 'node:readline';
import { request } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { aktionen } from './aktionen.mjs';
import { AUSWEIS_KOPF, ausweisLesen } from './ausweis.mjs';
import { randomUUID } from 'node:crypto';
import { adresse } from './dienst-adresse.mjs';

const WURZEL = resolve(import.meta.dirname, '..');
heimatPruefen(WURZEL, { melden: null });   // Werte einer anderen Engine (geerbt) gelten hier nicht (F-182)
const IM_CHAT = !!process.env.ENGINE_GESPRAECH;
let engine = {}; try { engine = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { /* ohne engine.json: nur die eingebauten */ }
const NAME = String(engine.name ?? 'Engine');

// Hauptordner bei einem Git-Worktree: .git ist dort eine Datei „gitdir: <haupt>/.git/worktrees/<name>“ (ohne git zu starten)
function hauptWurzel(w) {
  for (let a = w; ; a = dirname(a)) {
    const g = join(a, '.git');
    if (existsSync(g)) {
      let t = ''; try { t = readFileSync(g, 'utf8'); } catch { return null; }   // ein Ordner: kein Worktree
      const m = /^gitdir:\s*(.+)$/m.exec(t); if (!m) return null;
      const gitdir = resolve(a, m[1].trim()), haupt = /[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.test(gitdir) ? dirname(dirname(dirname(gitdir))) : null;
      if (!haupt) return null;
      const rel = relative(a, w); return rel && !isAbsolute(rel) ? join(haupt, rel) : haupt;
    }
    if (dirname(a) === a) return null;
  }
}
// Wohin: eigene Wurzel, sonst die im Hauptordner. Adresse aus dem Ausweis (trägt der laufende Dienst ein), sonst nach der Regel des Wächters.
function ziele() {
  const aus = [], daten = process.env.ENGINE_DATEN ? resolve(process.env.ENGINE_DATEN) : WURZEL;
  const ordner = resolve(process.env.ENGINE_AGENT_ORDNER || join(daten, 'ausgabe', 'agent'));
  for (const [w, o] of [[WURZEL, ordner], [hauptWurzel(WURZEL), null]]) {
    if (!w || aus.some((x) => x.wurzel === w)) continue;
    const a = ausweisLesen(w);
    aus.push({ wurzel: w, ausweis: a?.ausweis ?? '', adressen: [...new Set([a?.adresse, adresse(o ?? join(w, 'ausgabe', 'agent'))].filter(Boolean))] });
  }
  return aus;
}
function dienst(adr, ausweis, methode, pfad, koerper) {
  return new Promise((ok, nein) => {
    const r = request({ socketPath: adr, path: pfad, method: methode, agent: false, headers: { Host: 'localhost', 'Content-Type': 'application/json', [AUSWEIS_KOPF]: ausweis } }, (a) => {
      let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; });
      a.on('end', () => { let o = null; try { o = JSON.parse(t); } catch { /* keine JSON-Antwort */ } if (a.statusCode === 200 && o) ok(o); else nein(Object.assign(new Error(o?.fehler ?? `Antwort ${a.statusCode}`), { status: a.statusCode })); });
    });
    r.on('error', nein);
    r.end(koerper === undefined ? undefined : JSON.stringify(koerper));
  });
}
const LAEUFT_NICHT = `Die Engine „${NAME}“ läuft gerade nicht. Starte sie im Projektordner mit npm start oder öffne ihre App; dann geht das Werkzeug sofort.`;
async function aufrufen(name, args) {
  const z = ziele();
  if (!z.some((x) => x.ausweis)) return { fehler: `${LAEUFT_NICHT} (Noch kein Ausweis: Die Engine legt ihn beim ersten Start an.)` };
  let letzter = null;
  for (const x of z) {
    if (!x.ausweis) continue;
    for (const adr of x.adressen) {
      try { return { ergebnis: await dienst(adr, x.ausweis, 'POST', '/aktionen/aufruf', { name, args, wer: WER }) }; } catch (e) {
        if (e.status) return { fehler: e.message };   // Der Dienst antwortet, sagt aber nein (Ausweis, Fehler): nicht woanders probieren
        letzter = e;
      }
    }
  }
  return { fehler: LAEUFT_NICHT + (letzter?.code ? ` (${letzter.code})` : '') };
}

const WER = { verbindung: randomUUID(), client: '', faden: process.env.T3CODE_THREAD_ID ?? '', sitzung: process.env.CLAUDE_CODE_SESSION_ID ?? '', ordner: process.cwd() };
let liste = null;
const schreiben = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
const ergebnis = (o, fehler) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) }], isError: !!fehler });
process.stdout.on('error', () => process.exit(0));
createInterface({ input: process.stdin }).on('line', async (z) => {
  let m; try { m = JSON.parse(z); } catch { return; }
  const { id, method, params = {} } = m;
  if (id === undefined || id === null) return;   // Mitteilungen wie notifications/initialized
  try {
    if (method === 'initialize') {
      WER.client = String(params.clientInfo?.name ?? '').slice(0, 60);
      return schreiben({ id, result: { protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'engine', version: String(engine.version ?? '1') },
        instructions: IM_CHAT ? '' : `Werkzeuge der Engine „${NAME}“: Jede Aktion der Engine (lesen, anlegen, öffnen, ändern) geht hier, der Nutzer sieht jeden Aufruf live im Fenster der Engine. Riskantes fragt ihn mit einer Karte; arbeite erst mit seiner Entscheidung weiter.` } });
    }
    if (method === 'ping') return schreiben({ id, result: {} });
    if (method === 'tools/list') { liste ??= IM_CHAT ? [] : aktionen(WURZEL, { engine }).liste(); return schreiben({ id, result: { tools: liste } }); }
    if (method === 'tools/call') {
      if (IM_CHAT) return schreiben({ id, result: ergebnis('Im Agent-Chat der Engine heißen diese Werkzeuge mcp__app__…', true) });
      const r = await aufrufen(String(params.name ?? ''), params.arguments ?? {});
      return schreiben({ id, result: r.fehler ? ergebnis(`Fehler: ${r.fehler}`, true) : ergebnis(r.ergebnis, r.ergebnis?.ok === false) });
    }
    schreiben({ id, error: { code: -32601, message: `Unbekannt: ${method}` } });
  } catch (e) { schreiben({ id, result: ergebnis(`Fehler: ${e.message}`, true) }); }
});

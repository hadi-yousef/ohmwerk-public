#!/usr/bin/env node
// MCP-Server „app“ (Baustein App-Werkzeuge, Stufe A3): gibt dem Agenten im Chat die Werkzeuge der Engine, für Claude Code
// (--mcp-config) und Codex (-c mcp_servers.app…) gleich. werkzeuge/agent.mjs startet ihn je Gespräch. Er kennt selbst keine Werkzeuge: Liste und
// Aufrufe gehen an den Agenten-Dienst (Unix-Socket wie beim Riegel, agent-riegel.mjs; ENGINE_DIENST_ADRESSE, in Prüfungen auch http://…), der sie
// ausführt (app-werkzeuge.mjs). ENGINE_AKTION_SCHLUESSEL gilt je Lauf des Dienstes: Nur Server, die er selbst gestartet hat, rufen Werkzeuge auf.
// hat der Aufruf darum nicht, das setzt der Motor (agent.mjs).
import { createInterface } from 'node:readline';
import { request } from 'node:http';

const ADRESSE = process.env.ENGINE_DIENST_ADRESSE ?? '', GESPRAECH = process.env.ENGINE_GESPRAECH ?? '', SCHLUESSEL = process.env.ENGINE_AKTION_SCHLUESSEL ?? '';

function dienst(methode, was, koerper) {
  return new Promise((ok, nein) => {
    const http = /^https?:\/\//.test(ADRESSE), u = http ? new URL(ADRESSE) : null;
    const r = request({ ...(http ? { host: u.hostname, port: u.port } : { socketPath: ADRESSE }), path: `/api/app/agent/${encodeURIComponent(GESPRAECH)}/${was}`, method: methode, agent: false,
      headers: { Host: http ? u.host : 'localhost', 'Content-Type': 'application/json', 'X-Aktion-Schluessel': SCHLUESSEL } }, (a) => {
      let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; });
      a.on('end', () => { let o = null; try { o = JSON.parse(t); } catch { /* keine JSON-Antwort */ } if (a.statusCode === 200 && o) ok(o); else nein(new Error(o?.fehler ?? `Antwort ${a.statusCode}`)); });
    });
    r.on('error', nein);
    r.end(koerper === undefined ? undefined : JSON.stringify(koerper));
  });
}

let liste = null;
const schreiben = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
const ergebnis = (o, fehler) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) }], isError: !!fehler });
createInterface({ input: process.stdin }).on('line', async (z) => {
  let m; try { m = JSON.parse(z); } catch { return; }
  const { id, method, params = {} } = m;
  if (id === undefined || id === null) return;   // Mitteilungen wie notifications/initialized
  try {
    if (method === 'initialize') return schreiben({ id, result: { protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'app', version: '1' } } });
    if (method === 'ping') return schreiben({ id, result: {} });
    if (method === 'tools/list') { liste ??= (await dienst('GET', 'werkzeuge')).werkzeuge ?? []; return schreiben({ id, result: { tools: liste } }); }
    if (method === 'tools/call') { const r = await dienst('POST', 'aktion', { name: params.name, args: params.arguments ?? {} }); return schreiben({ id, result: ergebnis(r, r?.ok === false) }); }
    schreiben({ id, error: { code: -32601, message: `Unbekannt: ${method}` } });
  } catch (e) {
    if (method === 'tools/list') schreiben({ id, error: { code: -32603, message: `Die Werkzeuge der Engine sind nicht erreichbar: ${e.message}` } });
    else schreiben({ id, result: ergebnis(`Fehler: ${e.message}`, true) });
  }
});

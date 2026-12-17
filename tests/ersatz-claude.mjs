#!/usr/bin/env node
// Ersatz für Claude Code in Prüfungen (CLAUDE_BIN): spricht dasselbe stream-json wie `claude -p --input-format stream-json …`
// Wie das echte Claude Code nimmt er eine Nachricht erst an, wenn der Zug davor zu Ende ist (so fällt auf, wenn eine Nachricht hinter einer Karte hängt).
// auf SIGTERM mit 143, nach einer kurzen Weile (300 ms). Eine Nachricht mit „WERKZEUG <Name> <JSON>“ fragt nach diesem Werkzeug statt nach dem Write im temporären Ordner;
// Für Bilder der Oberfläche (etwa Medien im Chat): ERSATZ_ANTWORTEN zeigt auf eine JSON-Liste; jeder Zug nimmt den ersten Eintrag heraus.
// Ein Text wird die Antwort ohne Werkzeug, { text, werkzeug, input } fragt nach diesem Werkzeug. { text, dauer } oder „DAUER <ms>“ in der Nachricht
//: ein langer Zug ohne Werkzeug, die erste Hälfte des Texts kommt sofort, die zweite nach dauer ms. Ein SIGTERM steht als
// { signal: 'SIGTERM' } im Protokoll. „FREIGABE <Datei>“ dazu: der lange Zug endet erst, wenn die Datei da ist
//.
// Wie das echte Claude Code 2.1.322 (Probeläufe vom 12.11.2026): Mit --replay-user-messages meldet er jede Nachricht zurück (isReplay),
// sobald er sie aufnimmt; Befehle wie /clear nicht, sie enden mit conversation_reset und einem result ohne Zug (num_turns 0). ERSATZ_AUFNEHMEN=1:
// Eine Nachricht, die während eines langen Zugs (DAUER) kommt, geht in DIESEN Zug (Replay, dann ein einziges result), wie beim echten Claude Code,
// wenn sie während eines Werkzeugs kommt. ERSATZ_OHNE_REPLAY=1: keine Rückmeldung (wie ein Claude Code, das sie nicht kennt).
// Modell-Liste: Auf control_request „initialize“ antwortet er wie Claude Code 2.1.322 mit models (Auszug der echten Liste vom
// 12.11.2026). ERSATZ_MODELLE: Pfad zu einer JSON-Liste, die stattdessen gilt (bei jeder Anfrage neu gelesen), „keine“ = Antwort mit Fehler (wie
// ein Claude Code, das die Liste nicht nennt). Ein Prozess, der nur die Liste holt, steht nicht im Protokoll: args erst mit der ersten Nachricht.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
const aus = (o) => process.stdout.write(JSON.stringify(o) + '\n');
// ERSATZ_AUFRUFE: jeder Start mit seinen Argumenten als eine Zeile, auch die Probe und das Holen der Modell-Liste, die sonst nirgends stehen
if (process.env.ERSATZ_AUFRUFE) appendFileSync(process.env.ERSATZ_AUFRUFE, JSON.stringify(process.argv.slice(2)) + '\n');
// Denken anzeigen: Die Engine prüft mit „-p --thinking-display=summarized“ ohne Eingabe, ob Claude Code den Schalter kennt. Echte Antworten:
// „Error: Input must be provided …“ (kennt ihn) oder „error: unknown option …“ (ERSATZ_OHNE_DENKANZEIGE, wie ein älteres Claude Code). Mit dem Schalter
// liefert „DENKEN“ in der Nachricht einen Denk-Block mit Text, ohne ihn leere Denk-Stücke (wie das echte Claude Code im Modus -p).
// Ohne Eingabe heißt wie beim echten Claude Code: ohne --input-format, gleich mit welchen Schaltern sonst (seit F-175 kommt --strict-mcp-config dazu).
const DENKANZEIGE = process.argv.includes('--thinking-display=summarized');
if (DENKANZEIGE && process.env.ERSATZ_OHNE_DENKANZEIGE) { process.stderr.write("error: unknown option '--thinking-display=summarized'\n"); process.exit(1); }
if (DENKANZEIGE && !process.argv.includes('--input-format')) { process.stderr.write('Error: Input must be provided either through stdin or as a prompt argument when using --print\n'); process.exit(1); }
const log = (o) => process.env.ERSATZ_PROTOKOLL && appendFileSync(process.env.ERSATZ_PROTOKOLL, JSON.stringify(o) + '\n');
const START = { pid: process.pid, args: process.argv.slice(2), konto: process.env.CLAUDE_CONFIG_DIR ?? null, agentKonto: process.env.ENGINE_AGENT_KONTO ?? null, eltern: process.env.ENGINE_ELTERN, probe: process.env.ENGINE_PROBE ?? null,
  heimat: process.env.ENGINE_HEIMAT ?? null, pfad: process.env.PATH ?? '' };   // agentKonto: Marke für Werkzeuge im Chat (F-042); heimat, pfad: F-182 (tests/heimat-start.test.mjs)
let gemeldet = false; const melden = () => { if (!gemeldet) { gemeldet = true; log(START); } };
const STUFEN = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODELLE = [
  { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: 'Opus 5.5 · Best for everyday, complex tasks', supportsEffort: true, supportedEffortLevels: STUFEN },
  { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', description: 'For complex work and everyday tasks', supportsEffort: true, supportedEffortLevels: STUFEN },
  { value: 'fable', resolvedModel: 'claude-fable-5-2', displayName: 'Fable 5.2', description: 'For your toughest challenges', supportsEffort: true, supportedEffortLevels: STUFEN },
  { value: 'sonnet', resolvedModel: 'claude-sonnet-5-5', displayName: 'Sonnet 5.5', description: 'Most efficient for simpler tasks', supportsEffort: true, supportedEffortLevels: STUFEN },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5', description: 'Fastest for quick answers', supportsEffort: true, supportedEffortLevels: STUFEN },
  { value: 'claude-fable-5-1', resolvedModel: 'claude-fable-5-1', displayName: 'Fable 5.1', description: 'Most capable for your hardest and longest-running tasks', supportsEffort: true, supportedEffortLevels: STUFEN },
  { value: 'claude-haiku-4-5-20251001', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5', description: 'Fastest for quick answers', supportsThinkingOff: true },
];
function initialisieren(id) {
  const q = process.env.ERSATZ_MODELLE;
  if (q === 'keine') { aus({ type: 'control_response', response: { subtype: 'error', request_id: id, error: 'initialize unbekannt (Prüfung)' } }); return; }
  const models = q && existsSync(q) ? JSON.parse(readFileSync(q, 'utf8')) : MODELLE;
  aus({ type: 'control_response', response: { subtype: 'success', request_id: id, response: { models, claude_code_version: 'ersatz' } } });
}
// „NACHHALL“ in einer Nachricht: Auf SIGTERM gibt der Ersatz danach noch Text und einen Abschluss mit Fehler aus, bevor er endet.
// Damit prüft tests/agent-stopp.test.mjs, dass ein gestoppter Prozess nichts mehr in den Chat bringt. Ob das echte Claude Code beim Enden noch
// etwas ausgibt, ist nicht gemessen.
let nachhall = false;
process.on('SIGTERM', () => {
  if (!gemeldet) process.exit(143);   // nur die Modell-Liste geholt: still enden
  try { if (existsSync(process.env.ERSATZ_PROTOKOLL ?? '')) log({ signal: 'SIGTERM' }); } catch { /* Probe-Ordner schon weg: nichts neu anlegen */ }
  if (nachhall) { aus({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Nachhall ' } } }); aus({ type: 'result', subtype: 'error_during_execution', result: 'Nachhall nach SIGTERM', duration_ms: 1, total_cost_usd: 0 }); }
  setTimeout(() => process.exit(143), 300);   // wie das echte Claude Code: endet nicht sofort
});
// App-Werkzeuge (A3): Mit --mcp-config oder nach dem Steuerbefehl mcp_set_servers (wie das echte Claude Code 2.1.325: Antwort
// { added, removed, errors }, im Protokoll als { mcpSetzen: servers }) startet der Ersatz nach dem Erlauben eines Werkzeugs „mcp__<server>__<name>“
// den Server wie Claude Code (command, args, env), ruft initialize, tools/list und tools/call auf und schreibt { mcp, werkzeuge, ergebnis } ins
// Protokoll; das Ergebnis geht als tool_result zurück. Das Zeitlimit des echten Claude Code („timeout“ je Server) baut er nicht nach.
// ERSATZ_OHNE_SET_SERVERS=1: antwortet auf mcp_set_servers mit einem Fehler (wie ein Claude Code, das den Befehl nicht kennt).
const MCP = (() => { const i = process.argv.indexOf('--mcp-config'); try { return i >= 0 ? JSON.parse(process.argv[i + 1]).mcpServers ?? {} : {}; } catch { return {}; } })();
function serverSetzen(id, servers) {
  log({ mcpSetzen: servers });
  if (process.env.ERSATZ_OHNE_SET_SERVERS) return aus({ type: 'control_response', response: { subtype: 'error', request_id: id, error: 'Unsupported control request subtype: mcp_set_servers' } });
  const neu = Object.keys(servers ?? {}).filter((n) => !MCP[n]); Object.assign(MCP, servers);
  aus({ type: 'control_response', response: { subtype: 'success', request_id: id, response: { added: neu, removed: [], errors: {} } } });
}
function mcpAufruf(voll, input) {
  const t = /^mcp__(.+?)__(.+)$/.exec(voll), s = t && MCP[t[1]];
  if (!s) return Promise.resolve({ fehler: `kein MCP-Server für ${voll}` });
  return new Promise((ok) => {
    const p = spawn(s.command, s.args ?? [], { env: { ...process.env, ...(s.env ?? {}) }, stdio: ['pipe', 'pipe', 'ignore'] });
    let rest = '', nr = 0; const offen = new Map();
    const rpc = (method, params) => new Promise((r) => { const id = ++nr; offen.set(id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    p.stdout.on('data', (d) => { rest += d; let i; while ((i = rest.indexOf('\n')) >= 0) { const z = rest.slice(0, i); rest = rest.slice(i + 1); try { const m = JSON.parse(z); offen.get(m.id)?.(m); offen.delete(m.id); } catch { /* keine JSON-Zeile */ } } });
    p.on('error', (e) => ok({ fehler: e.message }));
    (async () => {
      await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ersatz-claude', version: '1' } });
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      const werkzeuge = (await rpc('tools/list', {})).result?.tools ?? [];
      const r = await rpc('tools/call', { name: t[2], arguments: input });
      p.kill(); ok({ werkzeuge, ergebnis: r.result ?? r.error });
    })();
  });
}
let rest = '', warte = null, n = 0, laeuft = false; const schlange = [];
const REPLAY = process.argv.includes('--replay-user-messages') && !process.env.ERSATZ_OHNE_REPLAY, AUFNEHMEN = !!process.env.ERSATZ_AUFNEHMEN;
let abbrechen = null;
const befehl = (t) => /^\/[\w:-]+(\s|$)/.test(String(t));
const zurueck = (t) => { if (REPLAY) aus({ type: 'user', isReplay: true, message: { role: 'user', content: t } }); };
process.stdin.on('data', (d) => {
  rest += d; let i;
  while ((i = rest.indexOf('\n')) >= 0) {
    const z = rest.slice(0, i); rest = rest.slice(i + 1); if (!z.trim()) continue;
    const m = JSON.parse(z);
    if (m.type === 'control_request' && m.request?.subtype === 'initialize') { initialisieren(m.request_id); continue; }
    melden();
    if (m.type === 'control_request' && m.request?.subtype === 'mcp_set_servers') { serverSetzen(m.request_id, m.request.servers); continue; }
    if (m.type === 'control_response') { log({ antwort: m.response.response }); warte?.(m.response.response); continue; }
    // „Sofort lenken“: interrupt bricht den laufenden langen Zug ab, wie beim echten Claude Code (result error_during_execution)
    if (m.type === 'control_request' && m.request?.subtype === 'interrupt') { log({ interrupt: true }); aus({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id } }); abbrechen?.(); continue; }
    if (m.type === 'user') { schlange.push(m.message.content); weiter(); }
  }
});
async function weiter() { if (laeuft) return; laeuft = true; while (schlange.length) await zug(schlange.shift()); laeuft = false; }
async function zug(text) {
  log({ nachricht: text }); if (/NACHHALL/.test(String(text))) nachhall = true;
  aus({ type: 'system', subtype: 'init', session_id: 'ersatz-sitzung', model: 'ersatz-modell' });
  if (befehl(text)) { aus({ type: 'conversation_reset' }); aus({ type: 'result', subtype: 'success', result: '', num_turns: 0, duration_ms: 1, total_cost_usd: 0 }); return; }
  zurueck(text);
  if (text === 'PRUEFE_KONTOLIMIT') {
    const meldung = 'Kontolimit erreicht (Prüfung)';
    aus({ type: 'assistant', message: { content: [{ type: 'text', text: meldung }] } });
    aus({ type: 'result', subtype: 'success', is_error: true, result: meldung, num_turns: 1, duration_ms: 1, total_cost_usd: 0 });
    return;
  }
  const A = process.env.ERSATZ_ANTWORTEN, liste = A && existsSync(A) ? JSON.parse(readFileSync(A, 'utf8')) : [], vor = liste.shift(); if (vor !== undefined) writeFileSync(A, JSON.stringify(liste));
  if (typeof vor === 'string') { aus({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: vor } } }); aus({ type: 'assistant', message: { content: [{ type: 'text', text: vor }] } }); aus({ type: 'result', subtype: 'success', result: 'ok', duration_ms: 5, total_cost_usd: 0 }); return; }
  if (/DENKEN/.test(String(text))) {
    aus({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } } });
    for (const t of DENKANZEIGE ? ['Ich überlege, ', 'welche Variante passt.'] : ['']) aus({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: t } } });
    await new Promise((ok) => setTimeout(ok, 120));
    aus({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 } });
  }
  const lang = /DAUER (\d+)/.exec(String(text));
  if (lang || (vor?.dauer !== undefined && !vor.werkzeug)) {
    const dauer = lang ? Number(lang[1]) : vor.dauer, ganz = lang ? 'Erster Teil der langen Antwort. Zweiter Teil der langen Antwort.' : String(vor.text ?? 'Eine lange Antwort.');
    const teile = ganz.split(/(?<= )/), halb = Math.ceil(teile.length / 2);
    for (const w of teile.slice(0, halb)) aus({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } });
    const abgebrochen = await new Promise((ok) => { const u = setTimeout(() => ok(false), dauer); abbrechen = () => { clearTimeout(u); ok(true); }; }); abbrechen = null;
    if (abgebrochen) { aus({ type: 'result', subtype: 'error_during_execution', duration_ms: 1, total_cost_usd: 0 }); return; }
    const freigabe = /FREIGABE (.+)$/.exec(String(text))?.[1];   // F-045: erst weiter, wenn der Test die Datei anlegt
    if (freigabe) while (!existsSync(freigabe)) await new Promise((ok) => setTimeout(ok, 25));
    // ERSATZ_AUFNEHMEN: was inzwischen kam (außer Befehlen), geht in diesen Zug
    let dazu = ''; if (AUFNEHMEN) for (let i = 0; i < schlange.length;) { if (befehl(schlange[i])) { i++; continue; } const t = schlange.splice(i, 1)[0]; log({ nachricht: t, aufgenommen: true }); zurueck(t); dazu += ` Aufgenommen: ${t}`; }
    for (const w of [...teile.slice(halb), ...(dazu ? [dazu] : [])]) aus({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } });
    aus({ type: 'assistant', message: { content: [{ type: 'text', text: ganz + dazu }] } }); aus({ type: 'result', subtype: 'success', result: 'ok', duration_ms: dauer, total_cost_usd: 0 }); return;
  }
  if (vor?.werkzeug) text = `${vor.text ?? ''} WERKZEUG ${vor.werkzeug} ${JSON.stringify(vor.input ?? {})}`;
  for (const w of vor?.text ? [vor.text] : ['Ich ', 'lege ', 'die ', 'Datei ', 'an.']) aus({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } });
  const wz = /WERKZEUG (\w+) (\{.*\})/.exec(String(text)), name = wz ? wz[1] : 'Write', input = wz ? JSON.parse(wz[2]) : { file_path: join(tmpdir(), 'x.txt'), content: 'hallo' };
  aus({ type: 'assistant', message: { content: [{ type: 'text', text: vor?.text ?? 'Ich lege die Datei an.' }, { type: 'tool_use', id: `w${++n}`, name, input }] } });
  const r = await new Promise((ok) => { warte = ok; aus({ type: 'control_request', request_id: `frage-${n}`, request: { subtype: 'can_use_tool', tool_name: name, input } }); });
  const mcp = r.behavior === 'allow' && name.startsWith('mcp__') ? await mcpAufruf(name, input) : null;
  if (mcp) log({ mcp: name, werkzeuge: mcp.werkzeuge ?? [], ergebnis: mcp.ergebnis ?? { fehler: mcp.fehler } });
  aus({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `w${n}`, is_error: r.behavior !== 'allow' || !!mcp?.fehler || !!mcp?.ergebnis?.isError, ...(mcp ? { content: JSON.stringify(mcp.ergebnis ?? mcp.fehler) } : {}) }] } });
  if (r.behavior === 'deny' && /schreibt dir dazu/.test(r.message ?? '')) { const a = `Zur Frage: ${r.message.split('\n\n')[1].split('\n')[0]}`; aus({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: a } } }); aus({ type: 'assistant', message: { content: [{ type: 'text', text: a }] } }); }
  aus({ type: 'result', subtype: 'success', result: 'ok', duration_ms: 5, total_cost_usd: 0 });
}

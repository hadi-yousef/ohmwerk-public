#!/usr/bin/env node
// wie Codex, ohne Modell, kostet nichts. Nachricht mit „DATEI“: Dateiänderung mit Rückfrage; mit „BEFEHL“: Befehl mit Rückfrage; mit „LANG“:
// wie der echte Codex (reasoningEffort ohne Auswahl: „xhigh“ aus der Einstellung). Alles, was ankommt, und jede Entscheidung schreibt er
// als JSON-Zeile nach CODEX_ERSATZ_LOG.
// Codex-Regeln mit allow. „SANDBOX: <befehl>“ führt ihn erst in der Sandbox aus (CODEX_SANDBOX=seatbelt); scheitert er, fragt der Ersatz mit
// erlaubt:“ mit dem Befehl in der nächsten Zeile, führt er ihn wie „RIEGEL:“ noch einmal aus. ERSATZ_ECHT: Ordner mit Ersatz für die echten
// Programme (git, curl, open), steht im PATH gleich hinter dem Riegel.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { delimiter } from 'node:path';
import { createInterface } from 'node:readline';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer: Antwort „Hallo <Name>“, ohne Eintrag „Hallo Nutzer“
const LOG = process.env.CODEX_ERSATZ_LOG, log = (o) => LOG && appendFileSync(LOG, JSON.stringify(o) + '\n');
const raus = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const STUFEN = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const modell = (id, name, standard, stufen, vorgabe, hidden = false) => ({ id, model: id, displayName: name, description: `Ersatz ${name}`, hidden, isDefault: standard, defaultReasoningEffort: vorgabe,
  supportedReasoningEfforts: stufen.map((reasoningEffort) => ({ reasoningEffort, description: reasoningEffort })) });
const MODELLE = [modell('gpt-6.1-sol', 'GPT-6.1-Sol', true, STUFEN, 'low'), modell('gpt-6-astra', 'GPT-6-Astra', false, STUFEN, 'xhigh'), modell('gpt-6.1-terra', 'GPT-6.1-Terra', false, STUFEN.slice(0, 4), 'medium'),
  modell('gpt-6-luna', 'GPT-6-Luna', false, STUFEN.slice(0, 3), 'low'), modell('gpt-5.6-alt', 'GPT-5.6-Alt', false, STUFEN.slice(0, 3), 'low', true)];
const offen = new Map(); let zug = 0, frageNr = 900, haengt = null;
function ausfuehren(befehl, sandbox) {
  const pfad = String(process.env.PATH ?? '').split(delimiter), echt = process.env.ERSATZ_ECHT;
  if (echt) { const i = pfad.indexOf(process.env.ENGINE_RIEGEL); pfad.splice(i + 1, 0, echt); }
  const env = { ...process.env, PATH: pfad.join(delimiter), ...(sandbox ? { CODEX_SANDBOX: 'seatbelt', CODEX_SANDBOX_NETWORK_DISABLED: '1' } : {}) };
  return new Promise((ok) => {
    const k = spawn('/bin/sh', ['-c', befehl], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let ausgabe = '';
    k.stdout.on('data', (d) => { ausgabe += d; }); k.stderr.on('data', (d) => { ausgabe += d; });
    k.on('close', (code) => ok({ code, ausgabe }));
  });
}
const fragen = (method, params) => new Promise((ok) => { const id = frageNr++; offen.set(id, ok); raus({ id, method, params }); });
// App-Werkzeuge (A3): Startschalter mitschreiben (-c mcp_servers.app…); „MCP-FRAGE <server>“ fragt wie der echte Codex vor einem
// MCP-Werkzeug mit mcpServer/elicitation/request und schreibt { elicitation: <action> | 'fehler' } ins Protokoll
log({ start: process.argv.slice(2) });
createInterface({ input: process.stdin }).on('line', async (z) => {
  const m = JSON.parse(z); log({ an: m.method ?? null, id: m.id ?? null, params: m.params ?? null, result: m.result ?? null });
  if (m.id !== undefined && !m.method) { offen.get(m.id)?.(m.result ?? (m.error ? { fehler: m.error } : undefined)); offen.delete(m.id); return; }
  if (m.method === 'initialize') return raus({ id: m.id, result: { userAgent: 'ersatz' } });
  if (m.method === 'model/list') return raus({ id: m.id, result: { data: MODELLE, nextCursor: null } });
  if (m.method === 'thread/start') return raus({ id: m.id, result: { thread: { id: 'faden-1', model: m.params.model }, model: m.params.model, reasoningEffort: 'xhigh' } });
  if (m.method === 'thread/resume') return raus({ id: m.id, result: { thread: { id: m.params.threadId, model: m.params.model }, model: m.params.model, reasoningEffort: 'xhigh' } });
  if (m.method === 'turn/steer') return raus({ id: m.id, result: { turnId: m.params.expectedTurnId } });   // in den laufenden Zug
  // „Sofort lenken“: ein hängender Zug (LANG) endet mit status interrupted
  if (m.method === 'turn/interrupt') { raus({ id: m.id, result: {} }); if (haengt) { raus({ method: 'turn/completed', params: { threadId: haengt.threadId, turn: { id: haengt.turnId, status: 'interrupted', items: [] } } }); haengt = null; } return; }
  if (m.method !== 'turn/start') return;
  const turnId = `zug-${++zug}`, threadId = m.params.threadId, text = m.params.input?.[0]?.text ?? '';
  raus({ id: m.id, result: { turn: { id: turnId } } });
  raus({ method: 'turn/started', params: { threadId, turn: { id: turnId } } });
  if (text.includes('LANG')) { haengt = { threadId, turnId }; return; }   // bleibt hängen (für Stopp und „Sofort“)
  // Denken als Zusammenfassung: nur, wenn die Engine summary an turn/start gibt, wie beim echten Codex
  if (text.includes('DENKEN') && m.params.summary && m.params.summary !== 'none') {
    raus({ method: 'item/started', params: { threadId, turnId, item: { id: `r${zug}`, type: 'reasoning', summary: [], content: [] } } });
    for (const d of ['Ich prüfe ', 'die Dateien.']) raus({ method: 'item/reasoning/summaryTextDelta', params: { threadId, turnId, itemId: `r${zug}`, delta: d, summaryIndex: 0 } });
    raus({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { id: `r${zug}`, type: 'reasoning', summary: ['Ich prüfe die Dateien.'], content: [] } } });
  }
  const mcpFrage = /MCP-FRAGE (\S+)/.exec(text);
  if (mcpFrage) {
    const r = await fragen('mcpServer/elicitation/request', { threadId, turnId, serverName: mcpFrage[1], mode: 'form', message: 'Allow tool call?', requestedSchema: { type: 'object', properties: {} },
      _meta: { codex_approval_kind: 'mcp_tool_call', tool_name: 'frage_stellen', tool_params: { frage: 'Weiter?', antworten: ['Ja', 'Nein'] } } });
    log({ elicitation: r?.fehler ? 'fehler' : r?.action ?? null, server: mcpFrage[1] });
  }
  const nochmal = /^.+ hat auf der Karte erlaubt:\n(.+)\n/.exec(text), lauf = nochmal ? [, 'RIEGEL', nochmal[1]] : /^(RIEGEL|SANDBOX): ([\s\S]+)$/.exec(text.trim());
  if (lauf) {
    const [, art, befehl] = lauf, item = { id: `c${zug}`, type: 'commandExecution', status: 'inProgress', command: befehl, commandActions: [], cwd: process.cwd() };
    raus({ method: 'item/started', params: { threadId, turnId, item, startedAtMs: Date.now() } });
    let r = await ausfuehren(befehl, art === 'SANDBOX'); log({ lauf: befehl, sandbox: art === 'SANDBOX', code: r.code, ausgabe: r.ausgabe });
    if (art === 'SANDBOX' && r.code !== 0) {
      const a = await fragen('item/commandExecution/requestApproval', { threadId, turnId, itemId: item.id, startedAtMs: Date.now(), command: befehl, reason: 'braucht Freigabe' });
      log({ entscheidung: a?.decision, art: 'befehl' });
      if (a?.decision === 'accept') { r = await ausfuehren(befehl, false); log({ lauf: befehl, sandbox: false, code: r.code, ausgabe: r.ausgabe }); }
    }
    raus({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { ...item, status: r.code === 0 ? 'completed' : 'failed', exitCode: r.code, aggregatedOutput: r.ausgabe } } });
  }
  if (text.includes('DATEI') || text.includes('BEFEHL')) {
    const datei = text.includes('DATEI'), item = datei ? { id: `i${zug}`, type: 'fileChange', status: 'inProgress', changes: [{ path: `${process.cwd()}/lager/probe/eintrag.json`, kind: 'add', diff: '+hallo' }] }
      : { id: `c${zug}`, type: 'commandExecution', status: 'inProgress', command: 'node werkzeuge/stand.mjs probe "x"', commandActions: [], cwd: process.cwd() };
    raus({ method: 'item/started', params: { threadId, turnId, item, startedAtMs: Date.now() } });
    const r = await fragen(datei ? 'item/fileChange/requestApproval' : 'item/commandExecution/requestApproval', { threadId, turnId, itemId: item.id, startedAtMs: Date.now(), ...(datei ? {} : { command: item.command }) });
    log({ entscheidung: r?.decision, art: datei ? 'datei' : 'befehl' });
    const ok = r?.decision === 'accept' || r?.decision === 'acceptForSession';
    raus({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { ...item, status: ok ? 'completed' : 'declined', ...(datei ? {} : { exitCode: ok ? 0 : null }) } } });
  }
  for (const d of ['Hallo ', N.kurz]) raus({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: 'a1', delta: d } });
  raus({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { id: 'a1', type: 'agentMessage', text: `Hallo ${N.kurz}` } } });
  raus({ method: 'turn/completed', params: { threadId, turn: { id: turnId, status: 'completed', durationMs: 5, items: [] } } });
});

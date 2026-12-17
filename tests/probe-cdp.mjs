// Hilfe für Prüfungen in Chrome ohne Fenster: Probe-Server mit eigenen Ordnern, Chrome-Profil im Temp-Ordner, Verbindung über CDP.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { probenServerStarten, chromeBeenden, ordnerWeg } from './server-ende.mjs';
import { SCHLUESSEL, fenster, fensterSkript } from './fenster-kopf.mjs';
import { cdpWert } from './cdp-wert.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';

export const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
export { warte, chrome };

// Probe-Server auf einem Temp-Ordner (nie die echten Daten). lager: { id: aufbau-Objekt }
export async function probeServer({ lager = {}, env = {} } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-probe-'));
  for (const [id, a] of Object.entries(lager)) { mkdirSync(join(tmp, 'lager', id), { recursive: true }); writeFileSync(join(tmp, 'lager', id, 'aufbau.json'), JSON.stringify(a)); }
  mkdirSync(join(tmp, 'lager'), { recursive: true });
  writeFileSync(join(tmp, 'ohmwerk.json'), JSON.stringify({ inventar: { art: 'aus' } }));
  const port = await freierPort(), basis = `http://127.0.0.1:${port}`;
  const beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    ENGINE_NICHT_OEFFNEN: '1', OHMWERK_BELEGE_ORDNER: join(tmp, 'belege'), OHMWERK_ERFAHRUNGEN_ORDNER: join(tmp, 'erfahrungen'), OHMWERK_EINSTELLUNGEN: join(tmp, 'ohmwerk.json'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'keine-beispiele'), ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'), AGENT_MODEL: '',
    CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs'), ...env } });
  // höchstens 8 s auf den Server: dieselbe Schleife wie in ohmwerk-wege.test.mjs
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${basis}/api/engine`)).ok) break; } catch { await warte(100); } }
  const post = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); const t = await r.text(); return { code: r.status, d: JSON.parse(t), laenge: t.length }; };
  const get = async (p) => { const r = await fetch(basis + p); const t = await r.text(); return { code: r.status, d: JSON.parse(t), laenge: t.length }; };
  return { tmp, basis, post, get, async ende() { try { await beenden(); } finally { await ordnerWeg(tmp); } } };
}

// Chrome ohne Fenster an einer Seite der Probe
export async function probeChrome(basis, tmp, { breite = 1500, hoehe = 950 } = {}) {
  const profil = join(tmp, 'chrome-' + Math.random().toString(36).slice(2)); mkdirSync(profil);
  const ch = spawn(chrome(), ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet */ } }
  let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
  const ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
  let nr = 0; const offen = new Map(), fehler = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') fehler.push(m.params.args.map((a) => a.value ?? a.description).join(' ')); });
  const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), code.slice(0, 80));
  // Frist 15 s je Bedingung: so lange braucht das Laden der Werkbank mit three.js im falschen Fall nie (wie werkbank-agenten.test.mjs)
  const bis = async (bed, ms = 15000) => js(`(async()=>{ for(let i=0;i<${Math.ceil(ms / 100)};i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`);
  await sende('Runtime.enable'); await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });
  await sende('Emulation.setDeviceMetricsOverride', { width: breite, height: hoehe, deviceScaleFactor: 1, mobile: false });
  const werkzeug = (name, a = {}) => js(`(async () => (await import(location.origin + '/app/app-werkzeuge.js')).ausfuehren(${JSON.stringify(name)}, ${JSON.stringify(a)}))()`);
  return { sende, js, bis, fehler, werkzeug, async ende() { try { ws.close(); } catch { /* zu */ } await chromeBeenden(ch); } };
}

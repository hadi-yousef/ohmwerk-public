// Agent-Chat: Menü-Chips unten in Chrome ohne Fenster an einem Probe-Server mit Ersatz-Claude.
// Geprüft: die Vorlage merkt sich wie bisher die zuletzt gewählten Rechte für neue Gespräche, aber nur Fragen, Änderungen erlauben
// gilt wieder diese Vorgabe. Dazu F-010 (Leiste unten: die Chips sind da) und F-009 (angedockt mit langem Titel: „+“ bleibt im Kopf, Unterzeile sichtbar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { chromeBeenden, ordnerWeg, serverBeenden } from './server-ende.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
import { fenster, mitHuelle, fensterSkript } from './fenster-kopf.mjs';
import { erster, mitAssets, vorgabe } from './engine-teile.mjs';   // Bereiche nach engine.json, nie fest Lager und Assets
import { cdpWert } from './cdp-wert.mjs';   // Antwort von Runtime.evaluate mit Ursache (F-170)

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..'), programm = chrome();
const t = mkdtempSync(join(tmpdir(), 'agent-chips-')), heim = join(t, 'heim');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
let server = null;
const chromes = [];
test.after(async () => { for (const c of chromes) await chromeBeenden(c); await serverBeenden(server); await ordnerWeg(t); });

test('Chrome: Rechte gemerkt für neue Gespräche (nicht Nur lesen und Alles erlauben), Einstellungen gehen vor; Chips in der Leiste; langer Titel angedockt', { skip: !programm && 'Chrome nicht gefunden (CHROME=<Programm>)', timeout: 90000 }, async () => {
  mkdirSync(join(heim, '.claude'), { recursive: true }); mkdirSync(join(heim, '.claude-team'), { recursive: true });
  writeFileSync(join(t, 't3.json'), JSON.stringify({ providerInstances: { a: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudePrivat' }, b: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudeTeam', config: { homePath: '~/.claude-team' } } } }));
  const port = await freierPort(), basis = `http://localhost:${port}`;
  const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(t, 'claude.jsonl'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), AGENT_MODEL: '',
    ENGINE_AGENT_ORDNER: join(t, 'agent'), ENGINE_STAND_ORDNER: join(t, 'w'), ENGINE_AGENTEN_WURZELN: join(t, 'c'), ENGINE_PAPIERKORB: join(t, 'korb'), ENGINE_EINSTELLUNGEN: join(t, 'einstellungen.json'),
    ENGINE_KONTEN_HEIM: heim, ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_LAGER_ORDNER: join(t, 'lager'), ENGINE_ASSETS_ORDNER: join(t, 'assets'), ENGINE_LERNEN_ORDNER: join(t, 'lernen'),
    ENGINE_AUFBAU_ORDNER: join(t, 'aufbauten'), ENGINE_AGENTEN_HAKEN: join(t, 'haken.json'), AUFNAHMEN_ORDNER: join(t, 'aufnahmen'), ENGINE_NICHT_OEFFNEN: '1' };
  delete env.ENGINE_CLAUDE_KONTO;
  server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${basis}/api/engine`)).ok) break; } catch { await warte(100); } }
  const anfang = async (id) => { const c = new AbortController(), r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), l = r.body.getReader(), d = new TextDecoder(); let x = '';
    for (;;) { const { value, done } = await l.read(); if (done) break; x += d.decode(value, { stream: true }); let i; while ((i = x.indexOf('\n\n')) >= 0) { const b = x.slice(0, i); x = x.slice(i + 2); if (!b.startsWith('data: ')) continue; c.abort(); return JSON.parse(b.slice(6)); } } return null; };

  const profil = join(t, 'chrome'); mkdirSync(profil);
  const ch = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  chromes.push(ch);
  let ws;
  try {
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet noch */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((x) => x.type === 'page'); } catch { await warte(100); } }
    assert.ok(ziel, 'Chrome meldet sich');
    ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(), fehler = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), `Seite: ${code.slice(0, 80)}`);   // F-170
    const bisJs = (bed, was, ms = 10000) => js(`(async()=>{ const a = Date.now(); while (Date.now() - a < ${ms}) { if(${bed}) return true; await new Promise(r=>setTimeout(r,50)); } return false })()`).then((ok) => assert.ok(ok, was));
    const gid = () => js(`localStorage.getItem('agent-gespraech')`), gemerkt = () => js(`localStorage.getItem('agent-modus')`);
    const rechte = async (id) => { await js(`document.querySelector('.vl-ag-c-rechte').click()`); await bisJs(`document.querySelector('.vl-ag-menue [data-modus="${id}"]')`, 'Menü Rechte offen'); await js(`document.querySelector('.vl-ag-menue [data-modus="${id}"]').click()`); };
    const neuerChat = async () => { const alt = await gid(); await js(`document.querySelector('.agk-neu').click()`); await bisJs(`localStorage.getItem('agent-gespraech') !== ${JSON.stringify(alt)} && document.querySelector('.agk-verlauf .agk-leer')`, 'neuer Chat offen'); return gid(); };
    await sende('Runtime.enable'); await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });   // wie die Hülle (F-149)
    await sende('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bisJs('window.engineBereit', 'Oberfläche bereit');
    await js(`localStorage.removeItem('agent-modus'); localStorage.removeItem('agent-gespraech'); localStorage.setItem('agent-offen', '1'); localStorage.setItem('agent-ansicht', 'fenster')`);
    await sende('Page.reload'); await bisJs(`window.engineBereit && document.querySelector('.agk:not([hidden]) .agk-verlauf .agk-leer')`, 'Chat offen');

    // 1 · Arbeitet selbst wird gemerkt: das nächste neue Gespräch beginnt so
    let g = await gid(); await rechte('selbst'); assert.ok(await (async () => { for (let i = 0; i < 50; i++) { if ((await anfang(g)).modus === 'selbst') return true; await warte(50); } return false; })(), 'Rechte im Gespräch');
    assert.equal(await gemerkt(), 'selbst');
    g = await neuerChat(); assert.equal((await anfang(g)).modus, 'selbst', 'neues Gespräch mit den gemerkten Rechten');
    // 2 · Nur lesen und Alles erlauben gelten nur für das eine Gespräch
    await rechte('lesen'); await warte(200); assert.equal(await gemerkt(), 'selbst', 'Nur lesen wird nicht gemerkt');
    await rechte('alles'); await warte(200); assert.equal(await gemerkt(), 'selbst', 'Alles erlauben wird nicht gemerkt');
    g = await neuerChat(); assert.equal((await anfang(g)).modus, 'selbst');
    // 3 · Rechte in Assets › Einstellungen gespeichert: die gemerkte Wahl weicht, neue Gespräche nehmen die Vorgabe
    //     Ohne den Bereich Assets (engine.json) speichert die Seite dieselbe Vorgabe direkt (POST /api/app/einstellungen von der eigenen Seite) und löscht die
    // gemerkte Wahl wie assets.js (vorgabeSichern); sonst geht es wirklich über Assets › Einstellungen
    if (mitAssets) {
      await sende('Page.navigate', { url: `${basis}/app/?bereich=assets` }); await bisJs('window.engineBereit', 'Assets bereit');
      await js(`(async()=>{ document.querySelector('[data-s="einstellungen"]').click(); })()`); await bisJs(`document.querySelector('#a-rechte')`, 'Einstellungen offen');
      await js(`(()=>{ const r=document.querySelector('#a-rechte'); r.value='aendern'; r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    } else {
      await js(`(async()=>{ const r = await fetch('/api/app/einstellungen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agent: { modell: ${JSON.stringify(vorgabe.modell)}, denken: ${JSON.stringify(vorgabe.denken)}, konto: null, modus: 'aendern' } }) }); if (!r.ok) throw new Error('Einstellungen: ' + r.status); localStorage.removeItem('agent-modus'); })()`);
    }
    assert.ok(await (async () => { for (let i = 0; i < 100; i++) { const v = (await (await fetch(`${basis}/api/app/agent`)).json()).vorgabe; if (v.modus === 'aendern') return true; await warte(50); } return false; })(), 'Vorgabe gespeichert');
    await bisJs(`localStorage.getItem('agent-modus') === null`, 'gemerkte Rechte gelöscht');
    await sende('Page.navigate', { url: `${basis}/app/?bereich=${erster.id}` }); await bisJs(`window.engineBereit && document.querySelector('.agk:not([hidden])')`, 'Chat wieder offen');
    g = await neuerChat(); assert.equal((await anfang(g)).modus, 'aendern', 'neues Gespräch mit der Vorgabe aus den Einstellungen');

    // 4 · F-010: Leiste unten, Konto · Modell, Rechte und Denkstufe sind da
    await js(`localStorage.setItem('agent-ansicht', 'leiste')`); await sende('Page.reload'); await bisJs(`window.engineBereit && document.querySelector('.agk.leiste:not([hidden])')`, 'Leiste unten');
    const leiste = await js(`[...document.querySelectorAll('.agk.leiste .vl-ag-chip')].map((x) => { const b = x.getBoundingClientRect(); return [x.textContent.trim(), Math.round(b.width), Math.round(b.height)]; })`);
    assert.equal(leiste.length, 3, JSON.stringify(leiste)); for (const [n, w, h] of leiste) assert.ok(w > 40 && h >= 20, `${n}: ${w} × ${h}`);
    assert.ok(leiste[1][0].includes('Änderungen erlauben'), JSON.stringify(leiste));

    // 5 · F-009: angedockt im Bereich Agenten, Titel mit 60 Zeichen, 1600 px: „+“ im Kopf, Unterzeile nicht 0 px
    const { id: lang } = await (await fetch(`${basis}/api/app/agent/neu`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modus: 'lesen' }) })).json();
    await fetch(`${basis}/api/app/agent/${lang}/senden`, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Bitte prüf die Abstände der Taster auf der Platine und schreib mir das Ergebnis auf' }) });
    for (let i = 0; i < 100 && !(await anfang(lang)).verlauf.some((e) => e.typ === 'fertig'); i++) await warte(50);
    await js(`localStorage.setItem('agent-ansicht', 'fenster'); localStorage.setItem('agent-gespraech', '${lang}'); localStorage.setItem('ke:agenten-wahl', 'g:${lang}')`);
    await sende('Page.navigate', { url: `${basis}/app/?bereich=agenten` }); await bisJs(`window.engineBereit && document.querySelector('.agk.angedockt .agk-titel')?.textContent.startsWith('Bitte prüf')`, 'angedockt mit langem Titel');
    const k = await js(`(()=>{ const r=(s)=>document.querySelector('.agk.angedockt '+s).getBoundingClientRect(); const k=r('.agk-kopf'), n=r('.agk-neu'), u=r('.agk-unter'), ti=r('.agk-titel'); return { kopfRechts: k.right, neuRechts: n.right, unter: u.width, titel: ti.width }; })()`);
    assert.ok(k.neuRechts <= k.kopfRechts + 0.5, `„+“ ragt aus dem Kopf: ${JSON.stringify(k)}`); assert.ok(k.unter >= 40, `Unterzeile zu schmal: ${JSON.stringify(k)}`);
    assert.deepEqual(fehler, [], 'keine Fehler im Browser');
  } finally {
    try { ws?.close(); } catch { /* zu */ }
    await chromeBeenden(ch);
  }
});

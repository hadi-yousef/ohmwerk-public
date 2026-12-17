// Bilder der echten Oberfläche ohne Bildschirm: Chrome ohne Fenster, eigener Probe-Server mit Temp-Ordnern (nie die echten Daten),
// hell und dunkel. Für Entwürfe (ein Skript füllt die Felder der echten App) und zum Ansehen der fertigen Ansichten.
//   node werkzeuge/bild.mjs --pfad "/app/?vorschau&bereich=werkbank" --aus ausgabe/app-vorschau/x/A [--skript entwurf.js] [--hell] [--dunkel]
//        [--breite 1600 --hoehe 1000] [--warte 400] [--daten <ordner mit aufbauten/ und lager/>]
// Ergebnis: <aus>-hell.png und <aus>-dunkel.png (zweifache Dichte). Das Skript läuft als Modul in der Seite, nachdem die App geladen ist; es setzt
// window.ohmFertig = true, wenn das Bild fertig ist (sonst zählt die Wartezeit). Chrome mit eigenem Profil und freiem Steuer-Port.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { chrome } from './plattform.mjs';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const freierPort = () => new Promise((ok, nein) => { const s = createServer(); s.unref(); s.on('error', nein); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });

export async function bilder({ pfad, aus, skript = null, hell = true, dunkel = true, breite = 1600, hoehe = 1000, wartezeit = 400, daten = null }) {
  const programm = chrome(); if (!programm) throw new Error('Chrome nicht gefunden (CHROME=<Programm> setzen)');
  const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-bild-')), port = await freierPort(), basis = `http://127.0.0.1:${port}`;
  if (daten) for (const o of ['aufbauten', 'lager', 'assets']) if (existsSync(join(daten, o))) cpSync(join(daten, o), join(tmp, o), { recursive: true });
  const env = { ...process.env, PORT: String(port), ENGINE_NICHT_OEFFNEN: '1', ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'),
    ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbau-alt'), OHMWERK_AUFBAUTEN: join(tmp, 'aufbauten'), ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'werkstatt'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'),
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise'),
    OHMWERK_EINSTELLUNGEN: join(tmp, 'ohmwerk.json'), ENGINE_CLAUDE_KONTO: '' };
  writeFileSync(join(tmp, 'ohmwerk.json'), JSON.stringify({ inventar: { art: 'aus' } }));
  // Fenster-Schlüssel wie die Mac-Hülle: über die Standardeingabe, nie über Umgebung oder Datei; die Seite bekommt ihn vor dem Laden.
  // So darf die Probe ändern wie die App (etwa das Vorschaubild der Aufbauten), sonst lehnte die Engine jede schreibende Anfrage ab.
  const schluessel = randomBytes(32).toString('base64url');
  const server = spawn(process.execPath, [join(WURZEL, 'server.mjs')], { cwd: WURZEL, env: { ...env, ENGINE_FENSTER_LEITUNG: '1' }, stdio: ['pipe', 'ignore', 'ignore'] });
  server.stdin.on('error', () => {}); server.stdin.end(`${schluessel}\n`);
  let ch = null, ws = null;
  try {
    let bereit = false; for (let i = 0; i < 100 && !bereit; i++) { try { bereit = (await fetch(`${basis}/app/`)).ok; } catch { await warte(100); } }
    if (!bereit) throw new Error('Probe-Server antwortet nicht');
    const profil = join(tmp, 'chrome'); mkdirSync(profil);
    ch = spawn(programm, ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars',
      '--enable-webgl', '--ignore-gpu-blocklist', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
    if (!ziel) throw new Error('Chrome meldet sich nicht');
    ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r, n) => { ws.addEventListener('open', r); ws.addEventListener('error', n); });
    let nr = 0; const offen = new Map(), fehler = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') fehler.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') fehler.push(m.params.args.map((a) => a.value ?? a.description).join(' ')); });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => { const a = await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (a.result?.exceptionDetails) throw new Error(a.result.exceptionDetails.exception?.description ?? a.result.exceptionDetails.text); return a.result?.result?.value; };
    await sende('Runtime.enable'); await sende('Page.enable');
    await sende('Page.addScriptToEvaluateOnNewDocument', { source: `if (window.top === window && self.origin === ${JSON.stringify(basis)} && location.pathname.indexOf('/app/') === 0) window.__engineFenster = ${JSON.stringify(schluessel)};` });
    await sende('Emulation.setDeviceMetricsOverride', { width: breite, height: hoehe, deviceScaleFactor: 2, mobile: false });
    const quelle = skript ? readFileSync(resolve(skript), 'utf8') : null, ergebnisse = [];
    for (const [art, an] of [['hell', hell], ['dunkel', dunkel]]) {
      if (!an) continue;
      await sende('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: art === 'hell' ? 'light' : 'dark' }] });
      const geladen = new Promise((ok) => { const f = (e) => { const m = JSON.parse(e.data); if (m.method === 'Page.loadEventFired') { ws.removeEventListener('message', f); ok(); } }; ws.addEventListener('message', f); });
      await sende('Page.navigate', { url: basis + pfad }); await geladen;
      for (let i = 0; i < 60; i++) { if (await js('!!document.querySelector("#pages .pg")').catch(() => false)) break; await warte(100); }
      await warte(300);
      if (quelle) {
        await js(`window.__ohmSkript = ${JSON.stringify(quelle)}; (async () => { const b = new Blob([window.__ohmSkript], { type: 'text/javascript' }); const u = URL.createObjectURL(b); await import(u); return true; })()`);
        for (let i = 0; i < 150; i++) { if (await js('window.ohmFertig === true').catch(() => false)) break; await warte(100); }
      }
      await warte(wartezeit);
      const href = await js('location.href'); if (!href.startsWith(basis)) throw new Error(`fremde Seite im Bild: ${href}`);
      const bild = await sende('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const datei = `${aus}-${art}.png`; mkdirSync(dirname(datei), { recursive: true }); writeFileSync(datei, Buffer.from(bild.result.data, 'base64'));
      ergebnisse.push(datei);
    }
    return { dateien: ergebnisse, fehler };
  } finally {
    try { ws?.close(); } catch { /* */ }
    if (ch) { ch.kill('SIGTERM'); await warte(300); }
    server.kill('SIGTERM'); await warte(300);
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome räumt noch */ }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), wert = (n, d = null) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
  const nurHell = a.includes('--hell') && !a.includes('--dunkel'), nurDunkel = a.includes('--dunkel') && !a.includes('--hell');
  const pfad = wert('--pfad', '/app/?vorschau'), aus = wert('--aus');
  if (!aus) { console.error('Aufruf: node werkzeuge/bild.mjs --pfad "/app/?vorschau&bereich=werkbank" --aus <datei ohne Endung> [--skript s.js] [--hell|--dunkel]'); process.exitCode = 2; }
  else {
    const r = await bilder({ pfad, aus, skript: wert('--skript'), hell: !nurDunkel, dunkel: !nurHell, breite: +wert('--breite', 1600), hoehe: +wert('--hoehe', 1000), wartezeit: +wert('--warte', 400), daten: wert('--daten') });
    console.log(JSON.stringify(r));
    if (r.fehler.length) process.exitCode = 1;
  }
}

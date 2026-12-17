// Ohmwerk: alle Wege der Werkbank an einem Probe-Server mit erfundenen Aufbauten im Temp-Ordner (nie die echten Daten).
//  1. Wege: anlegen, einsetzen nach Fußabdruck (belegtes Loch abgelehnt), Leitung mit Länge, rechnen (Zahlen wie von Hand), Messung, Fassung und
//     Zurückholen, Export der Stückliste, nur mit dem Fenster-Schlüssel (fremde Seite und Programme ohne Schlüssel: 403).
//  2. Oberfläche in Chrome ohne Fenster (wenn da): Gliederung mit Werten aus dem Rechenkern, Loch unter dem Zeiger (Strahl in die 3D-Szene),
//     Stecken per Antippen setzt ein Bauteil ein. Ohne Chrome übersprungen (CHROME=<Programm>).
//  4. Ziehen und Doppelklick: Leitung mit echter Maus von Loch zu Loch ziehen (Kabel läuft mit, Kamera steht), Doppelklick fährt
//     hin und auf der Matte zurück, ohne im Werkzeug Leitung einen Anfang zu hinterlassen.
//  3. Aussehen: Stil „Glassmorphism“ lädt als letztes, die Bühne folgt dem Farbschema, Werkzeuge, Farbwahl und
//     Ansichten stoßen bei 1600, 1440, 1280 und 1180 px Fensterbreite nicht aneinander. „Stil gilt, Signalfarben bleiben“ (Nutzer, 13.12.2026):
//     Schrift und Hauptknopf aus dem Stil, Rot, Grün und Orange mit den alten Werten, Schrift auf Hauptknopf und gewählter Zeile lesbar.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { probenServerStarten, chromeBeenden, ordnerWeg } from './server-ende.mjs';
import { SCHLUESSEL, fenster, fensterSkript } from './fenster-kopf.mjs';
import { cdpWert } from './cdp-wert.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';
import { kernProgramm } from '../werkzeuge/kern.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-wege-'));
const mitKern = existsSync(kernProgramm()), warte = (ms) => new Promise((r) => setTimeout(r, ms));
let basis, beenden;
const get = async (p) => { const r = await fetch(basis + p); return { code: r.status, d: await r.json() }; };
const post = async (p, o = {}, kopf = fenster(basis)) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, d: await r.json() }; };

before(async () => {
  cpSync(join(wurzel, 'tests', 'beispiele', 'lager', 'zwei-leds'), join(tmp, 'lager', 'zwei-leds'), { recursive: true });
  writeFileSync(join(tmp, 'ohmwerk.json'), JSON.stringify({ inventar: { art: 'aus' } }));
  const port = await freierPort(); basis = `http://127.0.0.1:${port}`;
  beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    ENGINE_NICHT_OEFFNEN: '1', OHMWERK_EINSTELLUNGEN: join(tmp, 'ohmwerk.json'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'keine-beispiele'), CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs') } });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${basis}/api/engine`)).ok) break; } catch { await warte(100); } }
});
// Den eigenen Probe-Ordner nach dem Ende des Servers immer entfernen, auch wenn das Beenden scheitert (ordnerWeg wartet unter Windows auf freigegebene Dateien)
after(async () => { try { await beenden?.(); } finally { await ordnerWeg(tmp); } });

test('Wege der Werkbank: anlegen, einsetzen, Leitung, rechnen, messen, Fassung, Export, nur aus dem Fenster', async () => {
  const l = await get('/api/app/ohm/aufbauten'); assert.equal(l.code, 200); assert.ok(l.d.aufbauten.some((a) => a.id === 'zwei-leds'), 'Beispiel im Lager');
  assert.equal((await post('/api/app/ohm/aufbau', { titel: 'Fremd' }, { Origin: 'https://fremd.example' })).code, 403, 'fremde Seite darf nichts anlegen');
  assert.equal((await post('/api/app/ohm/aufbau', { titel: 'Ohne Schlüssel' }, { Origin: basis, 'Sec-Fetch-Site': 'same-origin' })).code, 403, 'ohne Fenster-Schlüssel nichts anlegen');
  const n = await post('/api/app/ohm/aufbau', { titel: 'Probe LED' }); assert.equal(n.code, 200, JSON.stringify(n.d)); const id = n.d.aufbau.id; assert.equal(id, 'probe-led');
  const r = await post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'widerstand-0207', anker: 'S1:b10', werte: { R: '470' } });
  assert.equal(r.code, 200, JSON.stringify(r.d)); assert.deepEqual(r.d.bauteil.pins, { 1: 'S1:b10', 2: 'S1:b14' }); assert.equal(r.d.bauteil.werte.R.wert, 470); assert.equal(r.d.bauteil.werte.P_max.quelle, 'datenblatt');
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'led-5mm-rot', anker: 'S1:b10' })).code, 409, 'belegtes Loch');
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'led-5mm-rot', anker: 'S1:c14' })).d.bauteil.pins.K, 'S1:c15');
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'batterie-9v', anker: 'S1:a1' })).code, 400, 'Teil neben dem Brett braucht Pins');
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'batterie-9v', pins: { '+': 'S1:+a1', '-': 'S1:-j1' } })).code, 200);
  const L1 = await post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:+a8', nach: 'S1:a10', farbe: 'rot' }); assert.ok(L1.d.leitung.laenge_mm > 5, `Länge ${L1.d.leitung.laenge_mm}`);
  await post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:a15', nach: 'S1:-a17', farbe: 'schwarz' });
  const L3 = await post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:-a50', nach: 'S1:-j50', farbe: 'blau' }); assert.equal(L3.code, 200);
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:k1', nach: 'S1:a1' })).code, 400, 'Loch, das es nicht gibt');
  if (mitKern) {
    const e = (await get(`/api/app/ohm/aufbau/${id}/rechnen`)).d.ergebnis; assert.equal(e.zustand, 'geloest');
    const I = e.bauteile.find((b) => b.id === 'R1').groessen.find((g) => g.name === 'I').wert;
    assert.ok(Math.abs(I - (9 - 1.9) / 470) < 1e-4, `I_R1 = ${I}, von Hand (9 V − 1,9 V) / 470 Ω`);   // Leitungen haben wenige mΩ
    const m = await post(`/api/app/ohm/aufbau/${id}/messung`, { groesse: 'U', an: { bauteil: 'R1' }, wert: '7,05', geraet: 'Multimeter', genauigkeit: { prozent: 0.5, digits: 2, aufloesung: 0.01 } });
    assert.equal(m.d.messung.id, 'M1'); assert.equal(m.d.ergebnis.messungen[0].bewertung, 'innerhalb', JSON.stringify(m.d.ergebnis.messungen[0]));
  }
  const f = await post(`/api/app/ohm/aufbau/${id}/fassung`, { titel: 'mit 470 Ω' }); assert.equal(f.d.fassung.nr, 1);
  await post(`/api/app/ohm/aufbau/${id}/bauteil/R1`, { werte: { R: { wert: '330', quelle: 'aufdruck' } } });
  assert.equal((await get(`/api/app/ohm/aufbau/${id}`)).d.aufbau.bauteile.find((b) => b.id === 'R1').werte.R.wert, 330);
  await post(`/api/app/ohm/aufbau/${id}/fassung/1/zurueckholen`);
  const a = (await get(`/api/app/ohm/aufbau/${id}`)).d; assert.equal(a.aufbau.bauteile.find((b) => b.id === 'R1').werte.R.wert, 470, 'Fassung 1 zurück'); assert.ok(a.fassungen.length >= 2, 'Stand davor gesichert');
  const x = await post(`/api/app/ohm/aufbau/${id}/export`); assert.equal(x.code, 200, JSON.stringify(x.d));
  const md = readFileSync(x.d.dateien.find((d) => d.endsWith('.md')), 'utf8'); assert.match(md, /470 Ω/); assert.match(md, /LED 5 mm rot/);
  const e2 = readFileSync(join(tmp, 'lager', id, 'eintrag.json'), 'utf8'); assert.match(e2, /"art": "Aufbau"/, 'Lager-Eintrag');
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/bauteil/R1/entfernen`)).code, 200);
  assert.equal((await get(`/api/app/ohm/aufbau/${id}`)).d.aufbau.bauteile.some((b) => b.id === 'R1'), false);
});

test('Werkbank in Chrome: Gliederung mit Werten, Loch unter dem Zeiger, Stecken setzt ein', { skip: (!chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)') || (!mitKern && 'Rechenkern nicht gebaut') }, async () => {
  const profil = join(tmp, 'chrome'); mkdirSync(profil);
  const ch = spawn(chrome(), ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  try {
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
    const ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), code.slice(0, 80));
    const bis = async (bed, was) => assert.ok(await js(`(async()=>{ for(let i=0;i<150;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`), was);
    await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });
    await sende('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=werkbank&leiste=aus` });
    await js(`localStorage.setItem('ohmwerk:aufbau', 'zwei-leds')`); await sende('Page.reload');
    await bis(`document.querySelector('.ow-z[data-id="D1"] .w')?.textContent === '21,5 mA'`, 'D1 zeigt den Strom aus dem Rechenkern (21,5 mA)');
    assert.equal(await js(`document.querySelector('.ow-z[data-id="R1"] .w').textContent`), '330 Ω');
    const h = `(await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe()`;
    // Strahl: Bildpunkt des Lochs S1:c40 → fange() liefert genau dieses Loch
    const loch = await js(`(async () => { const h = ${h}; const p = h.w3.punkt('S1:c40'); const q = h.w3.aufsBild(p); const b = h.w3.el.getBoundingClientRect(); const f = h.w3.fange(b.left + q.x, b.top + q.y); return f?.ref; })()`);
    assert.equal(loch, 'S1:c40', 'Loch unter dem Zeiger');
    await js(`(async () => { const h = ${h}; h.st.setzen = { typ: 'led-5mm-gelb' }; h.werkzeug('stecken'); await h.antippen({ art: 'loch', ref: 'S1:c40', traeger: 'S1', loch: 'c40' }, {}); })()`);
    await bis(`document.querySelector('.ow-z[data-id="D3"]') !== null`, 'gelbe LED als D3 eingesetzt');
    const a = await (await fetch(`${basis}/api/app/ohm/aufbau/zwei-leds`)).json(); assert.deepEqual(a.aufbau.bauteile.find((b) => b.id === 'D3').pins, { A: 'S1:c40', K: 'S1:c41' });
    ws.close();
  } finally { await chromeBeenden(ch); }
});

test('Werkbank in Chrome: Aussehen „Glassmorphism“ mit Signalfarben und Glasfläche, Leisten der Bühne stoßen bei keiner Fensterbreite aneinander', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  // Gegenprobe (13.12.2026): ohne „.ow-oben-mitte { flex-direction: column }“ in ohmwerk.css liegt die Farbwahl bei 1600 px unter den Ansichten,
  // ohne die Container-Regel in design-glas.css stoßen bei 1440 px Werkzeuge und Ansichten aneinander; beide Male ist dieser Test rot.
  // Ebenso mit weißer Schrift auf der hellen Pille im Dunkeln (--akz-ink: #fff): Hauptknopf bei 1440 px nicht lesbar.
  const SIGNAL = { light: ['#ff3b30', '#34c759', '#ff9500'], dark: ['#ff453a', '#30d158', '#ff9f0a'] };   // wie design-apple.css und der Skill design-regeln
  const PILLE = { light: 'rgb(106, 76, 255)', dark: 'rgb(199, 176, 255)' };   // Akzent mit ausreichendem Schriftkontrast, Entwurf B
  const kontrast = (a, b) => { const L = (s) => { const [r, g, bl] = s.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl; }; const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const profil = join(tmp, 'chrome-stil'); mkdirSync(profil);
  const ch = spawn(chrome(), ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  try {
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
    const ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), code.slice(0, 80));
    const bis = async (bed, was) => assert.ok(await js(`(async()=>{ for(let i=0;i<150;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`), was);
    await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=werkbank&leiste=aus` });
    await bis('document.readyState === "complete"', 'Seite geladen'); await js(`localStorage.setItem('ohmwerk:aufbau', 'zwei-leds')`);
    const beruehrt = (a, b) => a.l < b.r && b.l < a.r && a.o < b.u && b.o < a.u;
    for (const [breite, schema] of [[1600, 'light'], [1440, 'dark'], [1280, 'light'], [1180, 'dark']]) {
      await sende('Emulation.setDeviceMetricsOverride', { width: breite, height: 900, deviceScaleFactor: 1, mobile: false });
      await sende('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: schema }] });
      await sende('Page.reload');
      await bis(`document.querySelector('#ow-werkzeuge') && document.querySelector('.ow-z[data-id="R1"]')`, `Werkbank bei ${breite} px bereit`);
      const m = await js(`(async () => { const h = (await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe(); h.waehle({ art: 'teil', id: 'R1' });
        await new Promise((r) => setTimeout(r, 300));
        const farbe = (s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { bg: c.backgroundColor, fg: c.color }; };
        const wurzel = getComputedStyle(document.documentElement);
        const stil = { schrift: getComputedStyle(document.body).fontFamily, signal: ['--red', '--green', '--orange'].map((n) => wurzel.getPropertyValue(n).trim()),
          haupt: farbe('#ow-plus'), zeile: farbe('.ow-z.on') };
        h.werkzeug('leitung');
        await new Promise((r) => setTimeout(r, 300));
        const R = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b ? { l: b.left, r: b.right, o: b.top, u: b.bottom } : null; };
        return { stil, design: document.documentElement.dataset.design, letztes: [...document.querySelectorAll('link[rel=stylesheet]')].pop()?.getAttribute('href'),
          buehne: R('.ow-buehne'), werkzeuge: R('#ow-werkzeuge'), farben: R('#ow-farben'), ansicht: R('#ow-ansicht'),
          schrift: getComputedStyle(document.querySelector('#ow-werkzeuge b')).fontSize, matte: getComputedStyle(document.querySelector('#mmitte')).backgroundColor }; })()`);
      assert.equal(m.design, 'glassmorphism', 'Aussehen im Stil Glassmorphism');
      assert.equal(m.letztes, 'design-glas.css', 'das Stylesheet des Stils lädt als letztes');
      assert.deepEqual(m.stil.signal, SIGNAL[schema], `Signalfarben Rot, Grün und Orange bleiben (${schema})`);
      assert.match(m.stil.schrift, /^"Avenir Next", "Helvetica Neue", -apple-system/, 'Schrift aus dem Bauplan des Stils');
      assert.equal(m.stil.haupt?.bg, PILLE[schema], `Hauptknopf hat den Glas-Akzent (${schema}), nicht Orange und nicht Blau`);
      for (const [n, x] of [['Hauptknopf', m.stil.haupt], ['gewählte Zeile R1', m.stil.zeile]]) {
        assert.ok(x, `${n} da`);
        const k = kontrast(x.bg, x.fg);
        assert.ok(k >= 4.5, `${n} bei ${breite} px (${schema}) lesbar: ${x.fg} auf ${x.bg}, Kontrast ${k.toFixed(1)}`);
      }
      const [r, g, b] = m.matte.match(/[\d.]+/g).map(Number);
      const helligkeit = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      assert.ok(schema === 'dark' ? helligkeit < 0.3 : helligkeit > 0.85, `Bühne bei ${breite} px (${schema}) folgt dem Farbschema (${m.matte})`);
      for (const [n, x] of [['Werkzeuge', m.werkzeuge], ['Farbwahl', m.farben], ['Ansichten', m.ansicht]]) {
        assert.ok(x, `${n} bei ${breite} px da`);
        assert.ok(x.l >= m.buehne.l && x.r <= m.buehne.r, `${n} bei ${breite} px ganz auf der Bühne`);
      }
      assert.ok(!beruehrt(m.werkzeuge, m.ansicht), `Werkzeuge und Ansichten bei ${breite} px getrennt`);
      assert.ok(!beruehrt(m.farben, m.ansicht), `Farbwahl und Ansichten bei ${breite} px getrennt`);
      assert.ok(!beruehrt(m.werkzeuge, m.farben), `Werkzeuge und Farbwahl bei ${breite} px getrennt`);
      if (breite === 1600) assert.notEqual(m.schrift, '0px', 'bei 1600 px stehen die Namen der Werkzeuge da');
      if (breite === 1180) assert.equal(m.schrift, '0px', 'bei 1180 px nur Symbole, der Name steht im Tooltip');
    }
    ws.close();
  } finally { await chromeBeenden(ch); }
});

test('Werkbank in Chrome: Leitung von Loch zu Loch ziehen mit mitlaufendem Kabel, Doppelklick fährt hin und auf der Matte zurück', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  // Gegenprobe (13.12.2026), jedes Mal rot: ohne „w3.orbit.enabled = false“ beim Drücken auf ein Loch steht die Kamera beim Ziehen nicht;
  // ohne das Zurücknehmen über tippVorher bleibt nach dem Doppelklick im Werkzeug Leitung ein Anfang gesetzt; ohne hinzoomen() bleibt der Abstand gleich.
  const profil = join(tmp, 'chrome-ziehen'); mkdirSync(profil);
  const ch = spawn(chrome(), ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  try {
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
    const ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), code.slice(0, 80));
    // Frist 15 s je Bedingung: Bezug ist der falsche Fall (Leitung nie angelegt, Fahrt endet nie), der nie wahr wird; eine Fahrt dauert 0,38 s (fahre() in szene.js)
    const bis = async (bed, was) => assert.ok(await js(`(async()=>{ for(let i=0;i<150;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`), was);
    const maus = (type, [x, y], o = {}) => sende('Input.dispatchMouseEvent', { type, x, y, button: 'left', ...o });
    await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });
    await sende('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=werkbank&leiste=aus` });
    await bis('document.readyState === "complete"', 'Seite geladen'); await js(`localStorage.setItem('ohmwerk:aufbau', 'zwei-leds')`); await sende('Page.reload');
    await bis(`document.querySelector('#ow-werkzeuge') && document.querySelector('.ow-z[data-id="R1"]')`, 'Werkbank bereit');
    const H = `(await import(location.origin + '/app/bereiche/werkbank.js')).default.pruefhilfe()`;
    const bild = (ref) => js(`(async () => { const h = ${H}; const q = h.w3.aufsBild(h.w3.punkt('${ref}')), b = h.w3.el.getBoundingClientRect(); return [b.left + q.x, b.top + q.y]; })()`);
    const blick = () => js(`(async () => { const h = ${H}; const c = h.w3.cam.position, t = h.w3.orbit.target; return { c: [c.x, c.y, c.z], t: [t.x, t.y, t.z], d: c.distanceTo(t) }; })()`);
    const L = async () => (await (await fetch(`${basis}/api/app/ohm/aufbau/zwei-leds`)).json()).aufbau.leitungen;

    // Ziel unter dem Zeiger: Bein am Pin trifft den Pin, die Mitte des liegenden Widerstands keinen
    const ziele = await js(`(async () => { const h = ${H}; const a = h.w3.punkt('S1:b10'), b = h.w3.punkt('S1:b14');
      return [h.leitungsZiel({ art: 'teil', id: 'R1', punkt: a })?.ref ?? null, h.leitungsZiel({ art: 'teil', id: 'R1', punkt: { x: (a.x + b.x) / 2, y: a.y + 3, z: a.z } })?.ref ?? null]; })()`);
    assert.deepEqual(ziele, ['R1.1', null], 'Pin am Bein, keiner in der Mitte des Körpers');

    // Ziehen von j40 nach j44: Kamera steht, das Kabel läuft mit, die Länge steht am Zeiger, Loslassen legt die Leitung
    await js(`(async () => { const h = ${H}; h.werkzeug('leitung'); h.st.farbe = 'gelb'; })()`);
    const vorher = await blick(), n0 = (await L()).length;
    const [a, b] = [await bild('S1:j40'), await bild('S1:j44')];
    await maus('mousePressed', a, { clickCount: 1, buttons: 1 });
    for (let i = 1; i <= 8; i++) await maus('mouseMoved', [a[0] + ((b[0] - a[0]) * i) / 8, a[1] + ((b[1] - a[1]) * i) / 8], { buttons: 1 });
    const mitten = await js(`(async () => { const h = ${H}; return { kabel: !!h.w3.zug, durchsichtig: !!h.w3.zug?.children.some((o) => o.material?.transparent), kamera: h.w3.orbit.enabled, zeiger: document.querySelector('.ow-zeiger')?.textContent ?? '', hinweis: document.querySelector('.ow-hinweis')?.textContent ?? '' }; })()`);
    assert.equal(mitten.kabel, true, 'beim Ziehen ist das Kabel zu sehen');
    assert.equal(mitten.durchsichtig, false, 'über einem Loch rastet das Kabel ein (nicht das freie, halb durchsichtige Ende)');
    assert.equal(mitten.kamera, false, 'die Kamera steht beim Ziehen');
    assert.match(mitten.zeiger, /^j40 → j44 \d+,\d mm$/, `Zeiger zeigt Weg und Länge: „${mitten.zeiger}“`);
    assert.match(mitten.hinweis, /ziehen und loslassen/, 'Hinweis zum Loslassen');
    await maus('mouseReleased', b, { clickCount: 1 });
    await bis(`await fetch('/api/app/ohm/aufbau/zwei-leds').then(r => r.json()).then(d => d.aufbau.leitungen.length === ${n0 + 1})`, 'Leitung angelegt');
    const neu = (await L()).at(-1);
    assert.deepEqual([neu.von, neu.nach, neu.farbe], ['S1:j40', 'S1:j44', 'gelb'], JSON.stringify(neu));
    const nachher = await blick();
    assert.deepEqual(nachher, vorher, 'der Blick hat sich beim Ziehen nicht gedreht');
    const danach = await js(`(async () => { const h = ${H}; return { kabel: !!h.w3.zug, anfang: h.st.leitungStart, kamera: h.w3.orbit.enabled }; })()`);
    assert.deepEqual(danach, { kabel: false, anfang: null, kamera: true }, 'nach dem Loslassen: kein Vorschau-Kabel, kein offener Anfang, Kamera frei');

    // Doppelklick auf ein Loch (im Werkzeug Leitung): fährt hin, Abstand auf 40 %, und lässt keinen Anfang einer Leitung zurück
    const e30 = await bild('S1:e30'), d0 = nachher.d;
    for (const n of [1, 2]) { await maus('mousePressed', e30, { clickCount: n, buttons: 1 }); await maus('mouseReleased', e30, { clickCount: n }); }
    await bis(`await (async () => { const h = ${H}; return !h.w3.fahrt; })()`, 'Fahrt zu Ende');
    const nah = await blick(), p30 = await js(`(async () => { const h = ${H}; return h.w3.punkt('S1:e30'); })()`);
    assert.ok(Math.abs(nah.d - d0 * 0.4) < d0 * 0.01, `Abstand ${nah.d.toFixed(1)} mm statt 40 % von ${d0.toFixed(1)} mm`);
    assert.ok(Math.hypot(nah.t[0] - p30.x, nah.t[2] - p30.z) < 2.54 / 2, `Drehpunkt am Loch e30 (${nah.t.map((v) => v.toFixed(1))})`);
    assert.equal(await js(`(async () => { const h = ${H}; return h.st.leitungStart; })()`), null, 'Doppelklick setzt keinen Anfang');
    assert.equal((await L()).length, n0 + 1, 'Doppelklick legt keine Leitung');

    // Doppelklick auf die Matte (nichts vom Aufbau getroffen): zurück zur ganzen Ansicht
    const matte = await js(`(async () => { const h = ${H}; const b = h.w3.el.getBoundingClientRect();
      for (let y = 0.1; y < 1; y += 0.08) for (let x = 0.1; x < 1; x += 0.08) { const p = [b.left + b.width * x, b.top + b.height * y], f = h.w3.fange(p[0], p[1]); if (!f || f.art === 'boden') return p; } return null; })()`);
    assert.ok(matte, 'ein Stück Matte ist zu sehen');
    for (const n of [1, 2]) { await maus('mousePressed', matte, { clickCount: n, buttons: 1 }); await maus('mouseReleased', matte, { clickCount: n }); }
    await bis(`await (async () => { const h = ${H}; return !h.w3.fahrt; })()`, 'Fahrt zurück zu Ende');
    const weit = await blick();
    assert.ok(Math.abs(weit.d - d0) < d0 * 0.02, `zurück auf ${weit.d.toFixed(1)} mm, ganze Ansicht hatte ${d0.toFixed(1)} mm`);
    ws.close();
  } finally { await chromeBeenden(ch); }
});

// Die offene Werkbank für Agenten. Nutzer, 13.12.2026: „Ist die App so gebaut, dass Agenten sie unmittelbar mit Werkzeugen
// nutzen können?“ Vorher: zustand_lesen sah in der Werkbank nichts (die Zeilen links sind keine .li), zustand_setzen meldete „Dieser Bereich nimmt keine
// Werte an“, und nach einem Werkzeug lud die Werkbank den zuletzt offenen Aufbau statt des geänderten. Geprüft an einem Probe-Server mit erfundenen
// Aufbauten im Temp-Ordner (nie die echten Daten):
//  1. Die Wege der Werkbank nennen in zeige „<aufbau>/<teil>“, alle Werkzeuge der Werkbank markieren damit (engine.json → zeigt.markiere).
//  2. In Chrome ohne Fenster: zustand_lesen meldet Aufbau, Teile und Angebot; zustand_setzen wechselt den Aufbau, wählt, setzt Ansicht und Feld rechts,
//     lehnt Unbekanntes mit Hinweis ab; zeigen(„<aufbau>/<teil>“) öffnet den geänderten Aufbau und wählt das Teil. Ohne Chrome übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { probenServerStarten, chromeBeenden } from './server-ende.mjs';
import { SCHLUESSEL, fenster, fensterSkript } from './fenster-kopf.mjs';
import { cdpWert } from './cdp-wert.mjs';
import { chrome } from '../werkzeuge/plattform.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-agenten-'));
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let basis, beenden;
const post = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, d: await r.json() }; };

before(async () => {
  cpSync(join(wurzel, 'tests', 'beispiele', 'lager', 'zwei-leds'), join(tmp, 'lager', 'zwei-leds'), { recursive: true });
  writeFileSync(join(tmp, 'ohmwerk.json'), JSON.stringify({ inventar: { art: 'aus' } }));
  const port = await freierPort(); basis = `http://127.0.0.1:${port}`;
  beenden = probenServerStarten(join(wurzel, 'server.mjs'), { cwd: wurzel, schluessel: SCHLUESSEL, env: { ...process.env, PORT: String(port), ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
    ENGINE_NICHT_OEFFNEN: '1', OHMWERK_EINSTELLUNGEN: join(tmp, 'ohmwerk.json'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'keine-beispiele'), ERSATZ_PROTOKOLL: join(tmp,'claude.jsonl'), AGENT_MODEL: '', CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs') } });
  // Warten auf den Server selbst, höchstens 8 s: dieselbe Schleife wie in ohmwerk-wege.test.mjs
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${basis}/api/engine`)).ok) break; } catch { await warte(100); } }
});
after(async () => { try { await beenden?.(); } finally { rmSync(tmp, { recursive: true, force: true }); } });

// Beleg:
test('Wege der Werkbank nennen in zeige Aufbau und Teil; jedes Werkzeug der Werkbank markiert damit', async () => {
  const n = await post('/api/app/ohm/aufbau', { titel: 'Zweiter Aufbau' }); assert.equal(n.code, 200, JSON.stringify(n.d)); const id = n.d.aufbau.id;
  assert.equal(n.d.zeige, id, 'neuer Aufbau');
  const r = await post(`/api/app/ohm/aufbau/${id}/bauteil`, { typ: 'widerstand-0207', anker: 'S1:b10', werte: { R: '470' } }); assert.equal(r.code, 200, JSON.stringify(r.d));
  assert.equal(r.d.zeige, `${id}/${r.d.bauteil.id}`, 'eingesetztes Bauteil');
  const l = await post(`/api/app/ohm/aufbau/${id}/leitung`, { von: 'S1:a10', nach: 'S1:a20' }); assert.equal(l.d.zeige, `${id}/${l.d.leitung.id}`, 'gezogene Leitung');
  const m = await post(`/api/app/ohm/aufbau/${id}/mass`, { von: 'S1:a1', nach: 'S1:a11' }); assert.equal(m.code, 200, JSON.stringify(m.d)); assert.equal(m.d.zeige, `${id}/${m.d.mass.id}`, 'Maß');
  assert.equal((await post(`/api/app/ohm/aufbau/${id}/bauteil/${r.d.bauteil.id}/entfernen`)).d.zeige, id, 'entfernt: nur der Aufbau');
  assert.equal((await (await fetch(`${basis}/api/app/ohm/aufbau/${id}`)).json()).zeige, id, 'gelesen');
  const e = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).aktionen.eigene.filter((a) => a.zeigt?.bereich === 'werkbank');
  assert.ok(e.length >= 16, `${e.length} Werkzeuge der Werkbank`);
  for (const a of e) assert.equal(a.zeigt.markiere, 'zeige', a.name);
});

// Beleg:
test('Werkbank in Chrome: zustand_lesen und zustand_setzen bedienen sie, zeigen öffnet den geänderten Aufbau und wählt das Teil', { skip: !chrome() && 'Chrome nicht gefunden (CHROME=<Programm>)' }, async () => {
  const profil = join(tmp, 'chrome'); mkdirSync(profil);
  const ch = spawn(chrome(), ['--headless=new', '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--user-data-dir=${profil}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
  try {
    let dport; for (let i = 0; i < 100 && !dport; i++) { await warte(100); try { dport = readFileSync(join(profil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* startet */ } }
    let ziel; for (let i = 0; i < 50 && !ziel; i++) { try { ziel = (await (await fetch(`http://127.0.0.1:${dport}/json`)).json()).find((t) => t.type === 'page'); } catch { await warte(100); } }
    const ws = new WebSocket(ziel.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
    let nr = 0; const offen = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && offen.has(m.id)) { offen.get(m.id)(m); offen.delete(m.id); } });
    const sende = (method, params = {}) => new Promise((ok) => { const i = ++nr; offen.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
    const js = async (code) => cdpWert(await sende('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }), code.slice(0, 80));
    // Frist 15 s je Bedingung: so lange braucht das Laden der Werkbank mit three.js im falschen Fall nie (ohmwerk-wege.test.mjs nutzt dieselbe Schleife)
    const bis = async (bed, was) => assert.ok(await js(`(async()=>{ for(let i=0;i<150;i++){ if(${bed}) return true; await new Promise(r=>setTimeout(r,100)); } return false })()`), was);
    await sende('Page.enable'); await sende('Page.addScriptToEvaluateOnNewDocument', { source: fensterSkript(basis) });
    await sende('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
    await sende('Page.navigate', { url: `${basis}/app/?bereich=werkbank&leiste=aus` });
    await js(`localStorage.setItem('ohmwerk:aufbau', 'zwei-leds')`); await sende('Page.reload');
    await bis(`document.querySelector('.ow-z[data-id="R1"]') !== null`, 'Werkbank mit „Zwei LEDs“ geladen');
    const w = (name, a = {}) => js(`(async () => (await import(location.origin + '/app/app-werkzeuge.js')).ausfuehren(${JSON.stringify(name)}, ${JSON.stringify(a)}))()`);

    const z = await w('zustand_lesen'); assert.equal(z.ok, true); const b = z.zustand.bereichWerte;
    assert.equal(b.aufbau, 'zwei-leds'); assert.ok(b.teile.includes('R1') && b.teile.includes('D1'), JSON.stringify(b.teile));
    assert.deepEqual(b.angebot.ansicht, ['schraeg', 'oben', 'unten', 'vorn', 'seite']); assert.ok(b.angebot.werkzeug.includes('leitung'));

    const s = await w('zustand_setzen', { werte: { auswahl: 'R1', ansicht: 'oben', rechts: 'rechnung' } }); assert.equal(s.ok, true, JSON.stringify(s));
    assert.deepEqual(s.zustand.bereichWerte.auswahl, { art: 'teil', id: 'R1' }); assert.equal(s.zustand.bereichWerte.ansicht, 'oben'); assert.equal(s.zustand.bereichWerte.rechts, 'rechnung');
    assert.equal(await js(`document.querySelector('.ow-z[data-id="R1"]').classList.contains('on')`), true, 'Zeile R1 links gewählt');
    assert.equal(await js(`document.querySelector('#ow-ansicht .on')?.dataset.v`), 'oben', 'Ansicht „Oben“ auf der Bühne gewählt');

    const falsch = await w('zustand_setzen', { werte: { werkzeug: 'fliegen' } }); assert.equal(falsch.ok, false); assert.match(falsch.fehler, /werkzeug: waehlen, stecken, leitung, messen, mass/);
    const fehlt = await w('zustand_setzen', { werte: { auswahl: 'X9' } }); assert.equal(fehlt.ok, false); assert.match(fehlt.fehler, /X9.*gibt es im Aufbau zwei-leds nicht/);

    const n = await post('/api/app/ohm/aufbau', { titel: 'Dritter Aufbau' }), id = n.d.aufbau.id;
    const g = await w('zustand_setzen', { werte: { aufbau: id } }); assert.equal(g.zustand.bereichWerte.aufbau, id, 'anderer Aufbau offen');
    // Ein Agent ändert „Zwei LEDs“, während der dritte Aufbau offen ist: die Live-Leiste ruft zeigen mit der Kennung aus zeige
    const r = await post('/api/app/ohm/aufbau/zwei-leds/bauteil/D1', { name: 'LED rot' }); assert.equal(r.d.zeige, 'zwei-leds/D1');
    await js(`(async () => (await import(location.origin + '/app/bereiche/werkbank.js')).default.zeigen(${JSON.stringify(r.d.zeige)}))()`);
    const nach = (await w('zustand_lesen')).zustand.bereichWerte;
    assert.equal(nach.aufbau, 'zwei-leds', 'der geänderte Aufbau ist offen'); assert.deepEqual(nach.auswahl, { art: 'teil', id: 'D1' }, 'das geänderte Teil ist gewählt');
    assert.equal(await js(`document.querySelector('.ow-z[data-id="D1"]')?.dataset.zeige`), 'zwei-leds/D1', 'die Live-Leiste findet die Zeile zum Markieren');
    //. Auch ein zweites Werkzeug am bereits offenen Aufbau aktualisiert den sichtbaren Stand.
    const pfad = '/api/app/ohm/aufbau/zwei-leds';
    const stand = await post(pfad + '/feldbuch', { basis: nach.basis, projekt: 'Lichtprobe', nr: 'AB-12', stufe: 'steckbrett', naechstes: 'Strom vergleichen' });
    assert.equal(stand.code, 200, JSON.stringify(stand.d));
    await js(`import('/app/bereiche/werkbank.js').then(m => m.default.zeigen('zwei-leds'))`);
    assert.equal((await w('zustand_lesen')).zustand.bereichWerte.projekt, 'Lichtprobe');
    assert.equal(await js(`document.querySelector('.fb-projekt b').textContent`), 'Lichtprobe');
    // Konfliktschutz je Teil: Mit älterer basis geht nur durch, was nichts berührt, das sich seitdem geändert hat
    assert.equal((await post(pfad + '/feldbuch', { basis: nach.basis, projekt: 'Alt' })).code, 409, 'Feldbuch wurde inzwischen geändert');
    { const r = await post(pfad + '/bauteil/D1', { basis: nach.basis, name: 'Alt' }); assert.equal(r.code, 200, 'D1 blieb seit dieser basis unverändert: ' + JSON.stringify(r.d).slice(0, 300)); }
    assert.equal((await post(pfad + '/bauteil/D1', { basis: nach.basis, name: 'Älter' })).code, 409, 'jetzt hat sich D1 geändert');
    const klick = sel => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const bild = async (name) => {
      if (!process.env.OHMWERK_PRUEFBILDER) return;
      await warte(380);
      const r = await sende('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(process.env.OHMWERK_PRUEFBILDER, name + '.png'), Buffer.from(r.result.data,'base64'));
    };
    await klick('.fb-teiler'); await bis(`document.querySelector('#rechts .agk.angedockt')`, 'Agent rechts');
    await klick('[data-blatt="liste"]');
    await bis(`document.querySelector('.fb-auszug table')?.textContent.includes('R1')`, 'echte Stückliste der Bühne');
    await klick('[data-blatt="rechnung"]'); await bis(`document.querySelector('.fb-auszug table')?.textContent.includes('R1')`, 'Rechenergebnis der Bühne');
    await sende('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await bild('werkbank');
    await klick('[data-blatt="buch"]');
    await bis(`document.querySelector('.fb-form [name=nr]')?.value === 'AB-12'`, 'Stand des offenen Aufbaus in der Doku');
    await bild('doku-stand');
    const eingabe = (name, wert) => js(`(() => { const f = document.querySelector('.fb-form [name=' + ${JSON.stringify(name)} + ']'); f.value = ${JSON.stringify(wert)}; f.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eingabe('notiz', 'Noch im Entwurf');
    const aussen = await post(pfad + '/feldbuch', { basis: stand.d.aufbau.basis, projekt: 'Geändert' });
    assert.equal(aussen.code, 200);
    await klick('.fb-form [type=submit]');
    await bis(`document.querySelector('.fb-warnung:not([hidden])')?.textContent.includes('inzwischen')`, 'zwischenzeitliche Änderung gemeldet');
    assert.equal(await js(`document.querySelector('.fb-form [name=notiz]').value`), 'Noch im Entwurf');
    await klick('[data-neu-lesen]');
    await bis(`document.querySelector('.fb-form [name=projekt]')?.value === 'Geändert'`, 'neuer Stand');
    await eingabe('projekt', 'Laborlicht'); await klick('.fb-form [type=submit]');
    await bis(`document.querySelector('.fb-form [name=projekt]')?.value === 'Laborlicht' && !document.querySelector('.fb-form fieldset').disabled && document.querySelector('[data-neu-lesen]')?.textContent === 'Neu laden'`, 'Stand gespeichert');
    assert.equal((await (await fetch(basis + pfad)).json()).aufbau.feldbuch.projekt, 'Laborlicht', 'im Werkzeug lesbar');
    await klick('[data-werkbank]');
    await bis(`document.querySelector('.fb-projekt b')?.textContent === 'Laborlicht'`, 'zurück auf derselben Werkbank');
    await sende('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await bild('werkbank-dunkel');
    const neu = await post(pfad + '/bauteil/R1', { name: 'Widerstand am Taster' });
    assert.equal(neu.code, 200);
    await bis(`document.querySelector('.ow-z[data-id="R1"]')?.textContent.includes('Widerstand am Taster')`, 'auch ohne Zeigen von selbst nachgezogen');
    await klick('[data-blatt="buch"]'); await bis(`document.querySelector('.fb-form')`, 'Doku wieder offen');
    await bild('doku-dunkel');
    // Die Übernahme aus einem älteren TOML-Feldbuch hat in Ohmwerk keine Oberfläche mehr; sie prüft tests/feldbuch.test.mjs am Server.
    // Echte Strecke vom Gespräch über MCP zur offenen 3D-Werkbank und per Mausklick zurück.
    // Nur der Modellprozess ist ersetzt. Er erhält weder ein echtes Profil noch Hardware.
    await js("localStorage.setItem('agent-offen','1'); localStorage.setItem('ohmwerk:aufbau','zwei-leds')");
    await sende('Page.navigate', { url: basis + '/app/?bereich=werkbank' });
    await bis("!location.search.includes('leiste') && window.engineBereit && document.querySelector('.fb-projekt') && localStorage.getItem('agent-gespraech')", 'Agent und Werkbank verbunden');
    const gid = await js("localStorage.getItem('agent-gespraech')");
    const mcp = () => {
      try { return readFileSync(join(tmp,'claude.jsonl'),'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(x => x.mcp); }
      catch { return []; }
    };
    const aufrufen = async (name,eingabe) => {
      const anzahl = mcp().length;
      const r = await post('/api/app/agent/' + gid + '/senden', { text:'WERKZEUG mcp__app__' + name + ' ' + JSON.stringify(eingabe) });
      assert.equal(r.code,200,JSON.stringify(r.d));
      for (let i=0; i<200; i++) {
        const a = mcp()[anzahl];
        if (a) {
          assert.equal(a.mcp,'mcp__app__' + name);
          assert.equal(!!a.ergebnis.isError,false,JSON.stringify(a.ergebnis).slice(0,200));
          return JSON.parse(a.ergebnis.content[0].text);
        }
        if (name === 'leitung_ziehen' && i%5 === 0) await js(`document.querySelector('.agk [data-frage] [data-antwort="ja"]')?.click()`);
        await warte(50);
      }
      assert.fail('Werkzeug ohne Antwort: ' + name);
    };
    await w('zustand_setzen', {werte:{aufbau:id,ansicht:'oben'}});
    await js("document.querySelector('.agk textarea')?.focus()");
    const vorher = (await aufrufen('zustand_lesen', {})).zustand.bereichWerte;
    assert.equal(vorher.aufbau,id);
    const bruecke = await aufrufen('leitung_ziehen',{id, basis:vorher.basis, von:'S1:a31', nach:'S1:a40', farbe:'violett'});
    assert.ok(bruecke.leitung?.id, JSON.stringify(bruecke).slice(0,240));
    const lid = bruecke.leitung.id;
    const hilfe = "(await import('/app/bereiche/werkbank.js')).default.pruefhilfe()";
    await bis(`${hilfe}.w3.leitungen.has('${lid}') && document.querySelector('[data-ende=nach]')`, 'Brücke auf der Bühne gewählt');
    await klick('[data-ende=nach]');
    const [x,y] = await js(`(async()=>{const h=${hilfe},q=h.w3.aufsBild(h.w3.punkt('S1:a46')),b=h.w3.el.getBoundingClientRect();return [b.left+q.x,b.top+q.y]})()`);
    for (const type of ['mousePressed','mouseReleased']) await sende('Input.dispatchMouseEvent', {type,x,y,button:'left',clickCount:1});
    await bis(`${hilfe}.w3.leitungen.get('${lid}')?.l.nach === 'S1:a46'`, 'neue Position nach Mausklick');
    const rueck = await aufrufen('aufbau_lesen',{id});
    assert.equal(rueck.aufbau.leitungen.length,1);
    const l = rueck.aufbau.leitungen[0];
    assert.deepEqual([l.id,l.von,l.nach,l.farbe],[lid,'S1:a31','S1:a46','violett']);
    assert.notEqual(l.laenge_mm,bruecke.leitung.laenge_mm);
    await bild('bruecke');
    ws.close();
  } finally { await chromeBeenden(ch); }
});

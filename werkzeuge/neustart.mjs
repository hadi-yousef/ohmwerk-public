// Engine neu starten, ohne dass ein Chat etwas merkt. Für Agenten nach jeder Änderung am Server-Code, statt die App zu beenden.
// Fragt die laufende Engine (POST /api/app/neustart, nur von diesem Rechner): Der Web-Server startet sofort neu (alle Schnittstellen und die
// Oberfläche mit dem neuen Code). Hat sich der Code des Agenten-Dienstes geändert (werkzeuge/agent-dienst.mjs, agent.mjs und alles, was sie
// einbinden, dazu engine.json), startet der Dienst sanft neu: erst wenn kein Chat arbeitet oder auf eine Karte wartet. Nur eine Änderung an
// server.mjs (Wächter) wirkt erst nach Beenden und Öffnen der App.
//   node werkzeuge/neustart.mjs              Web-Server neu, Dienst neu, wenn sein Code sich geändert hat
//   node werkzeuge/neustart.mjs --dienst     Dienst auch ohne geänderten Code sanft neu starten
//   node werkzeuge/neustart.mjs --trotzdem   auch bei laufender Hintergrundarbeit (zum Beispiel 3D-Render; kann sie abbrechen)
//   node werkzeuge/neustart.mjs --stand      nur zeigen: was läuft, ist der Code aktuell, worauf wartet ein sanfter Neustart
//   … --port 3401                            andere Engine (Vorgabe: PORT, sonst engine.json)
//   … --json                                 Ergebnis als eine Zeile JSON { ergebnis, grund, … } statt Text
// Rückgabe: 0 neu gestartet (oder --stand gezeigt), 3 abgelehnt, weil noch etwas arbeitet (Hintergrundarbeit; mit --trotzdem
// erzwingen), 1 Fehler (keine Engine, alter Aufbau, Web-Server oder Dienst kaputt). Skripte werten den Code aus, nie den Text: Vorher endete jeder
// Aufruf mit Text, und eine Warteschleife las „arbeitet“ aus der Erfolgsmeldung als „besetzt“.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WURZEL } from './stand.mjs';
import { ende } from './beenden.mjs';
import { heimatPruefen } from './heimat.mjs';

// F-182: Ruft ein Agent aus dem Chat einer anderen Engine diesen Befehl, trägt er deren PORT. Ohne diese Zeile startete er die andere Engine neu.
heimatPruefen(WURZEL);
const a = process.argv.slice(2), hat = (s) => a.includes(s), ALS_JSON = hat('--json');
const CODE = { neu: 0, besetzt: 3, fehler: 1 };
// Ergebnis ausgeben und mit dem passenden Code enden; im Text-Modus steht der Text schon da
const fertig = (ergebnis, grund, mehr = {}) => { if (ALS_JSON) console.log(JSON.stringify({ ergebnis, grund, ...mehr })); else if (grund && ergebnis !== 'neu') console.log(grund); ende(CODE[ergebnis]); };
const port = hat('--port') ? a[a.indexOf('--port') + 1] : process.env.PORT || JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')).port || 3100;
const basis = `http://127.0.0.1:${port}`;
const chats = (l = []) => l.map((c) => `„${c.titel}“ (${c.status === 'wartet' ? 'wartet auf eine Karte' : 'arbeitet'})`).join(', ');

let r;
try {
  r = hat('--stand') ? await fetch(`${basis}/api/app/neustart`)
    : await fetch(`${basis}/api/app/neustart`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dienst: hat('--dienst'), trotzdem: hat('--trotzdem') }) });
} catch { fertig('fehler', `Auf Port ${port} läuft keine Engine.`); }
const d = await r.json().catch(() => ({}));
if (r.status === 404) fertig('fehler', 'Diese Engine läuft noch im alten Aufbau (ohne Wächter). Einmal noch klassisch neu starten: App beenden und öffnen, wenn kein Chat arbeitet.');
if (r.status === 409) fertig('besetzt', d.fehler ?? 'Es arbeitet noch etwas.', { laeuft: d.laeuft ?? [] });
if (d.fehler) fertig('fehler', d.fehler);

if (hat('--stand')) {
  if (ALS_JSON) fertig('neu', 'Stand', { stand: d });
  const x = d.dienst ?? {};
  console.log(`Wächter: pid ${d.waechter.pid}${d.waechter.aktuell ? '' : ' · server.mjs geändert, wirkt erst nach Beenden und Öffnen der App'}`);
  console.log(`Web-Server: pid ${d.web.pid ?? '–'} auf Port ${d.web.port ?? '–'}`);
  // Fenster-Schlüssel (F-149): huelle = Schlüssel der App, code = Code aus dem Terminal, alt = App von vor F-149 (nur Köpfe)
  const FENSTER = { huelle: 'Schlüssel der App', code: 'Code aus dem Terminal (ohne App)', alt: 'ALT, nur Köpfe: App neu bauen (sh app/bauen.sh --einbauen), dann beenden und öffnen' };
  console.log(`Fenster-Schutz: ${d.fenster ? FENSTER[d.fenster.art] ?? d.fenster.art : 'ALT, nur Köpfe: Wächter von vor F-149, App beenden und öffnen, wenn kein Chat arbeitet'}`);
  console.log(x.pid ? `Agenten-Dienst: pid ${x.pid}, Code ${x.aktuell ? 'aktuell' : 'geändert'}${x.sanft ? `, startet sanft neu${x.wartetAuf?.length ? `, wartet auf ${chats(x.wartetAuf)}` : ''}` : ''}${x.ausklingen ? ', klingt aus' : ''}` : 'Agenten-Dienst: nicht erreichbar');
  ende(0);
}

const w = d.web ?? {}, x = d.dienst ?? {};
if (ALS_JSON) fertig(d.ok ? 'neu' : 'fehler', d.ok ? 'neu gestartet' : w.fehler ?? x.fehler ?? 'Neustart gescheitert', { web: w, dienst: x });
console.log(w.fehler ? `Web-Server: ${w.fehler}` : `Web-Server neu gestartet in ${w.ms} ms (pid ${w.vorher} → ${w.pid}).`);
const DIENST = {
  aktuell: 'Agenten-Dienst: Code unverändert, läuft weiter.',
  'startet neu': `Agenten-Dienst: ${x.grund === 'verlangt' ? 'Neustart verlangt' : 'Code geändert'}, kein Chat arbeitet: startet jetzt neu.`,
  wartet: `Agenten-Dienst: ${x.grund === 'verlangt' ? 'Neustart verlangt' : 'Code geändert'}, startet neu, sobald frei ist: ${chats(x.wartetAuf)}. Stand: node werkzeuge/neustart.mjs --stand`,
  fehler: `Agenten-Dienst: ${x.fehler}`,
  'nicht erreichbar': `Agenten-Dienst nicht erreichbar${x.fehler ? ` (${x.fehler})` : ''}; der Wächter startet ihn von selbst neu.`,
};
console.log(DIENST[x.stand] ?? `Agenten-Dienst: ${JSON.stringify(x)}`);
if (d.waechter?.geaendert) console.log('Wächter (server.mjs) geändert: wirkt erst nach Beenden und Öffnen der App, wenn kein Chat arbeitet.');
fertig(d.ok ? 'neu' : 'fehler', '');

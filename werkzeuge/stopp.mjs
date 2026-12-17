// Laufende Engine höflich beenden:   node werkzeuge/stopp.mjs [--port <port>]
// Fragt die Engine auf 127.0.0.1 nach der Prozessnummer ihres Wächters (GET /api/app/neustart) und beendet ihn höflich: am Mac mit SIGTERM,
// unter Windows über die Ende-Pipe (werkzeuge/plattform.mjs, dort gibt es kein SIGTERM). Der Wächter beendet den Web-Server und meldet sich beim
// Agenten-Dienst ab; arbeitet noch ein Chat, macht der Dienst ihn fertig und endet dann von selbst. Gedacht für stopp-windows.cmd und für Agenten,
// die eine Engine über SSH gestartet haben.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WURZEL } from './stand.mjs';
import { hoeflichBeenden } from './plattform.mjs';
import { ende } from './beenden.mjs';
import { heimatPruefen } from './heimat.mjs';

heimatPruefen(WURZEL);   // F-182: PORT einer anderen Engine (geerbt aus deren Chat) beendete sonst die andere Engine
const a = process.argv.slice(2);
const port = a.includes('--port') ? a[a.indexOf('--port') + 1] : process.env.PORT || JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')).port || 3100;
const basis = `http://127.0.0.1:${port}`, warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lebt = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

let d;
try { d = await (await fetch(`${basis}/api/app/neustart`)).json(); } catch { console.log(`Auf Port ${port} läuft keine Engine.`); ende(1); }
const pid = d?.waechter?.pid;
if (!Number.isInteger(pid)) { console.log(`Die Engine auf Port ${port} nennt keinen Wächter (alter Aufbau?). Nichts beendet.`); ende(1); }
const hoeflich = await hoeflichBeenden(pid);
for (const bis = Date.now() + 8000; Date.now() < bis && lebt(pid);) await warte(100);
if (lebt(pid)) { console.log(`Der Wächter (pid ${pid}) läuft nach 8 s noch.`); ende(1); }
console.log(`Engine auf Port ${port} beendet (Wächter pid ${pid}, ${hoeflich ? 'höflich' : 'hart'}).`);

// Engine einer Prüfung beenden und warten, bis sie weg ist. Erst danach darf eine Prüfung ihren
// Probe-Ordner löschen: Vorher löschten Prüfungen gleich nach kill(), der Server schrieb beim Enden noch Gespräche, und im Temp-Ordner blieben
// Probe-Ordner liegen oder das Löschen scheiterte mit ENOTEMPTY. Nach ms gibt es auf, damit keine Prüfung hängt.
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { baumBeenden, hoeflichBeenden } from '../werkzeuge/plattform.mjs';
export const serverBeenden = (k, ms = 6000) => new Promise((ok) => {
  if (!k || k.exitCode !== null || k.signalCode) return ok();
  const uhr = setTimeout(ok, ms); k.once('exit', () => { clearTimeout(uhr); ok(); });
  if (process.platform === 'win32') hoeflichBeenden(k.pid); else k.kill();   // Windows: k.kill() beendet hart, der Server räumte nicht auf
});
// Chrome einer Prüfung beenden und warten, bis es weg ist. Unter Windows samt seinen Kindern: ch.kill() träfe dort nur den einen
// Prozess, die übrigen hielten das Profil im Probe-Ordner noch gesperrt (am PC gemessen: rmSync scheiterte danach mit EPERM).
export const chromeBeenden = (ch, ms = 5000) => new Promise((ok) => {
  if (!ch || ch.exitCode !== null || ch.signalCode) return ok();
  const uhr = setTimeout(ok, ms); ch.once('exit', () => { clearTimeout(uhr); ok(); });
  if (process.platform === 'win32') baumBeenden(ch); else ch.kill();
});
// Probe-Ordner löschen. Windows gibt Dateien eben beendeter Prozesse erst kurz danach frei (EPERM, EBUSY, ENOTEMPTY): bis ms immer wieder
// versuchen, erst dann scheitern. Am Mac gelingt der erste Versuch.
// Am Mac darf ein Agenten-Dienst den Probe-Ordner überleben: Er merkt, dass der Ordner weg ist, und endet. Unter Windows sperrt er den Ordner
// selbst (dienst.log ist offen). Darum dort zuerst jeden Dienst höflich beenden, den dienst.log im Ordner nennt, nie hart (Nummer kann neu vergeben sein).
export async function ordnerWeg(pfad, ms = 10000) {
  if (process.platform === 'win32') for (const o of ['agent', '.']) {
    let log = ''; try { log = readFileSync(join(pfad, o, 'dienst.log'), 'utf8'); } catch { /* kein Dienst */ }
    for (const m of log.matchAll(/Start, pid (\d+)/g)) await hoeflichBeenden(Number(m[1]), 'SIGTERM', { hart: false });
  }
  for (const bis = Date.now() + ms; ;) {
    try { rmSync(pfad, { recursive: true, force: true }); return; }
    catch (e) { if (Date.now() > bis || !['EPERM', 'EBUSY', 'ENOTEMPTY'].includes(e.code)) throw e; await new Promise((ok) => setTimeout(ok, 200)); }
  }
}

const jobParameter = ['-NoProfile', '-NonInteractive', '-File', join(import.meta.dirname, 'probenjob.ps1'), process.execPath];

// Ein verschachtelter Prüflauf darf mit seinem Rückgabecode und seiner Ausgabe erst
// zurückkehren, wenn auch abgekoppelte Kinder die kopierte Engine freigegeben haben.
export function pruefAufruf(argumente, env) {
  if (process.platform !== 'win32') return { programm: process.execPath, argumente, env };
  return { programm: 'powershell.exe', argumente: [...jobParameter, '-Prueflauf'],
    env: { ...env, PROBENJOB_ARGUMENTE: JSON.stringify(argumente) } };
}

// Für eine einzelne, abgeschirmte Probe, deren Dienst auch mitten im Zug enden muss.
// Der Windows-Job umfasst auch abgekoppelte Kinder. Das Ende seiner Standardeingabe
// löst das Aufräumen aus, selbst wenn der Testprozess vorher abbricht.
// schluessel: Die Probe spielt die Hülle und gibt dem Server den Fenster-Schlüssel über dessen Standardeingabe
// (SCHLUESSEL aus tests/fenster-kopf.mjs; ENGINE_FENSTER_LEITUNG=1 sagt nur, dass dort einer kommt). Ohne Angabe startet der Server ohne Hülle.
// Unter Windows geht die Zeile an den Job (probenjob.ps1), der sie an den Server weitergibt; die erste Zeile dorthin ist immer der Schlüssel oder leer.
export function probenServerStarten(skript, { cwd, env, schluessel = '' }) {
  if (schluessel) env = { ...env, ENGINE_FENSTER_LEITUNG: '1' };
  if (process.platform !== 'win32') {
    const server = spawn(process.execPath, [skript], { cwd, env, stdio: [schluessel ? 'pipe' : 'ignore', 'ignore', 'ignore'] });
    if (schluessel) { server.stdin.on('error', () => {}); server.stdin.end(`${schluessel}\n`); }
    return () => serverBeenden(server);
  }
  const job = spawn('powershell.exe', [...jobParameter, skript],
    { cwd, env, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let fehler = '';
  // Bei einem Startfehler kann auch das Schreiben auf stdin scheitern.
  job.stdin.on('error', (e) => { fehler += e.message; });
  job.stdin.write(`${schluessel}\n`);   // erste Zeile: Fenster-Schlüssel oder leer (F-149)
  job.stderr.setEncoding('utf8').on('data', (text) => { fehler = (fehler + text).slice(-2000); });
  const ende = new Promise((ok) => {
    job.once('error', (e) => ok(e.message));
    job.once('close', (code) => ok(code === 0 ? null : `Probenjob endete mit ${code}: ${fehler}`));
  });
  return async () => {
    if (!job.stdin.writableEnded && !job.stdin.destroyed) {
      let pid = '';
      try {
        const log = readFileSync(join(env.ENGINE_AGENT_ORDNER, 'dienst.log'), 'utf8');
        pid = [...log.matchAll(/Start, pid (\d+)/g)].at(-1)?.[1] ?? '';
      } catch { /* Dienst noch nicht gestartet oder vom Test bereits beendet */ }
      job.stdin.end(pid + '\n');
    }
    const meldung = await ende;
    if (meldung) throw new Error(meldung);
  };
}

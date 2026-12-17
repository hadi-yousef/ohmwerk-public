// Haken der Vorlage für die Wahlkarten:
// Befehl der Agenten werkzeuge/frage.mjs. Jeder Haken ist `async (frage, satz) => …` und wirft bei Misserfolg; dann bleibt die Karte mit
// „Noch einmal senden“ stehen. Eine Engine schreibt hier ihre eigenen Haken oder lässt einen weg (null: dieser Teil wird nicht weitergegeben).
//           im Chat (POST /api/app/agent/<chat>/senden beim Agenten-Dienst, über dessen Socket), also auch mit Rückfrage-Regel und Nachschieben
//   wunsch  Notiz am Wunsch (frage.wunsch) über ein eigenes Programm, nur mit Schalter: engine.json → fragen.notiz, ein Befehl als Liste, an den
//           Nummer und Text angehängt werden, etwa ["python3", "~/werkzeuge/notiz.py", "notiz"] → python3 …/notiz.py notiz <nr> "<Name>: …".
//           Ohne Eintrag aus (so im Produkt); ebenso, wenn ein Pfad der Liste (mit / oder ~/) auf diesem Rechner fehlt.
// ENGINE_DIENST_ADRESSE: Socket des Agenten-Dienstes (gibt der Wächter mit), ENGINE_FRAGEN_NOTIZ: dieselbe Liste als JSON, gilt vor engine.json
// (Prüfungen: tests/notiz-ersatz.mjs).
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fragenSchnittstelle } from './fragen-schnittstelle.mjs';
import { N } from './nutzer.mjs';   // Anrede aus engine.json → nutzer

const frei = (n) => String(n ?? '').replace(/\s+/g, ' ').trim();
const pfad = (s) => (s === '~' ? homedir() : s.startsWith('~/') ? join(homedir(), s.slice(2)) : s);
// Befehl für die Notiz am Wunsch: Liste aus Text, sonst null (Schalter aus). In Testläufen (NODE_TEST_CONTEXT, gesetzt von node --test und vererbt an
// gestartete Server) und in Probe-Servern (ENGINE_PROBE) gilt der Eintrag aus engine.json nie, nur ENGINE_FRAGEN_NOTIZ: Ein Test, der noch eine alte
// Umlenkung setzt, schreibt so nie eine echte Notiz.
export function notizBefehl(engine = (() => { try { return JSON.parse(readFileSync(join(import.meta.dirname, '..', 'engine.json'), 'utf8')); } catch { return {}; } })(), umgebung = process.env.ENGINE_FRAGEN_NOTIZ,
  pruefung = !!(process.env.NODE_TEST_CONTEXT || process.env.ENGINE_PROBE)) {
  let l = pruefung ? null : engine?.fragen?.notiz;
  if (umgebung) { try { l = JSON.parse(umgebung); } catch { l = null; } }
  if (!Array.isArray(l) || !l.length || !l.every((x) => typeof x === 'string' && x.trim())) return null;
  const b = l.map(pfad);
  return b.every((x, i) => !(/^[~/]/.test(l[i])) || existsSync(x)) ? b : null;
}

// Nachricht an ein Gespräch des Agent-Chats über den Socket des Agenten-Dienstes (wie der Web-Server, werkzeuge/web.mjs)
function anChat(chat, text, frage = '') {
  const adresse = process.env.ENGINE_DIENST_ADRESSE;
  if (!adresse) return Promise.reject(new Error('Der Agenten-Dienst ist nicht bekannt (ENGINE_DIENST_ADRESSE fehlt).'));
  return new Promise((ok, nein) => {
    const r = request({ socketPath: adresse, path: `/api/app/agent/${encodeURIComponent(chat)}/senden`, method: 'POST', agent: false, timeout: 15000,
      headers: { Host: 'localhost', 'Content-Type': 'application/json', ...(frage ? { 'X-Engine-Frage': frage } : {}) } }, (a) => {
      let t = ''; a.setEncoding('utf8'); a.on('data', (d) => { t += d; });
      a.on('end', () => { let o = {}; try { o = JSON.parse(t); } catch { /* keine Antwort */ } a.statusCode === 200 && o.ok ? ok() : nein(new Error(o.fehler ?? `Der Chat antwortet mit ${a.statusCode}`)); });
    });
    r.on('timeout', () => r.destroy(new Error('Der Agenten-Dienst antwortet nicht.'))); r.on('error', nein);
    r.end(JSON.stringify({ text }));
  });
}
// Notiz am Wunsch über den Befehl aus engine.json → fragen.notiz
function anWunsch(nr, text) {
  const b = notizBefehl(); if (!b) return Promise.reject(new Error('Keine Notiz am Wunsch eingerichtet (engine.json → fragen.notiz).'));
  const [prog, ...vor] = b;
  return new Promise((ok, nein) => execFile(prog, [...vor, String(nr), text], { timeout: 30_000 }, (e, aus, err) => (e ? nein(new Error(frei(err || e.message).slice(0, 300))) : ok())));
}
export const chatHaken = (f, satz) => anChat(f.herkunft.chat, `${N.Wer} hat deine Frage „${f.titel}“ beantwortet: ${satz}\n\n(Frage ${f.id}; sie ist damit erledigt, ihre Karte verschwindet.)`, f.id);
export const wunschHaken = (f, satz) => anWunsch(f.wunsch, `${N.kurz}: Antwort auf „${f.titel}“: ${satz}`);
// Verdrahtung für den Web-Server: Haken „wunsch“ nur mit Schalter (sonst würde jede Antwort mit Wunsch-Nummer rot hängen bleiben)
export const fragen = () => fragenSchnittstelle({ chat: chatHaken, wunsch: notizBefehl() ? wunschHaken : null });

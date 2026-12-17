// Schaltplan und Steckplan eines Aufbaus für Server und Werkzeuge der Agenten. Die Rechnung selbst steht in public/ohm/schaltplan-modell.js
// und public/ohm/schaltplan-svg.js (dieselbe im Browser); hier kommen Lesen und Speichern über ohmwerk.mjs (Basis gegen Konflikte) und das PDF dazu.
// Format, Bedienung und Belege: docs/SCHALTPLAN.md. Lage im Plan ändert nie ein Netz; elektrische Änderungen laufen über bauteil_… und leitung_….
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as O from './ohmwerk.mjs';
import { chrome, chromeTemp } from './plattform.mjs';
import { mitEingabe } from './ohm/plattform.mjs';
import { schaltplanAus, steckplanAus, symbolSetzen, leitungsWeg, VORZEICHEN_BELEG, FARBE_BELEG, OFFEN } from '../public/ohm/schaltplan-modell.js';
import { blattSvg, schaltplanSvg } from '../public/ohm/schaltplan-svg.js';

export { schaltplanAus, steckplanAus, symbolSetzen, leitungsWeg } from '../public/ohm/schaltplan-modell.js';
export { schaltplanSvg } from '../public/ohm/schaltplan-svg.js';

const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tief = (x) => JSON.parse(JSON.stringify(x));

// Netznamen kommen aus dem Rechenkern, wenn er da ist (ohne Kern: Namen der Streifen aus raster.js). Rechnet mit dem übergebenen Stand, schreibt nichts.
async function kernNetze(a) { try { return (await O.rechnen(null, { aufbau: a })).netze ?? null; } catch { return null; } }
function antwort(a, kern, teil = null) {
  const kat = O.katalogLesen(), schaltplan = schaltplanAus(a, kat, kern);
  return { aufbau: a, schaltplan, steckplan: steckplanAus(a, kat, schaltplan), zeige: teil ? `${a.id}/${teil}` : a.id };
}
export async function schaltplanLesen(id) { const a = O.aufbauLesen(id); return antwort(a, await kernNetze(a)); }

// { teil, x, y, drehung, kennzeichen?, zuruecksetzen?, basis }
export async function symbolSpeichern(id, x = {}) {
  const a = O.aufbauLesen(id), teil = String(x.teil ?? '');
  const neu = symbolSetzen(tief(a), teil, x.zuruecksetzen ? null : { x: x.x, y: x.y, drehung: x.drehung, kennzeichen: x.kennzeichen });
  const g = O.schaltplanSpeichern(id, neu.schaltplan, x.basis);
  return antwort(g, await kernNetze(g), teil);
}
// Weg als Text für Werkzeuge der Agenten: „0,0 40,0 40,80“, mehrere Züge mit „|“ getrennt; leer heißt selbst verlegen
export function wegAusText(t) {
  const s = String(t ?? '').trim(); if (!s) return null;
  return s.split('|').map((z) => z.trim().split(/\s+/).map((p) => p.split(',').map(Number)));
}
// { netz (N1 … oder Schlüssel), weg ([[x, y] …], mehrere Züge, Text wie oben oder null), basis }
export async function wegSpeichern(id, x = {}) {
  const w = typeof x.weg === 'string' ? wegAusText(x.weg) : x.weg ?? null;
  const a = O.aufbauLesen(id), neu = leitungsWeg(tief(a), x.netz, w, O.katalogLesen());
  const g = O.schaltplanSpeichern(id, neu.schaltplan, x.basis);
  return antwort(g, await kernNetze(g));
}

// ── PDF ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const FORMATE = { A4: { breite: 297, hoehe: 210 }, A3: { breite: 420, hoehe: 297 } };   // quer, in mm
// Druckseite: Plan auf die Fläche eingepasst, darunter ein Schriftfeld mit Titel, Kennung, Stand und dem Hinweis „angelehnt an“
// blatt: true (Doku je Aufbau): das Blatt nach Codex Micro mit Rahmen, Zonen und Schriftfeld (blattSvg), sonst die bisherige Seite
export function schaltplanSeite(a, modell, { format = 'A4', datum = new Date().toISOString().slice(0, 10), blatt = false } = {}) {
  const f = FORMATE[format]; if (!f) throw fehler('format: A4 oder A3.');
  if (blatt) {
    const st = a.feldbuch ?? {}, stufen = { plan: 'Plan', steckbrett: 'Steckbrett', lochraster: 'Lochraster', platine: 'Platine', gehaeuse: 'Gehäuse', fertig: 'Fertig' };
    const svg = blattSvg(modell, { titel: a.titel ?? a.id, unterzeile: [st.projekt, 'Stromlaufplan aus dem Aufbau', `gedruckt ${datum}`].filter(Boolean).join(' · '), sachnummer: st.nr || '–',
      datum: String(a.geaendert ?? '').slice(0, 10) || datum, status: stufen[st.stufe ?? 'plan'] ?? 'Entwurf' }, { druck: true }).replace(/^<svg /, '<svg width="100%" height="100%" preserveAspectRatio="xMidYMid meet" ');
    return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(a.titel ?? a.id)} · Schaltplan</title><style>@page { size: ${format} landscape; margin: 6mm; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; } .blatt { width: ${f.breite - 12}mm; height: ${f.hoehe - 12}mm; }</style></head><body><div class="blatt">${svg}</div></body></html>`;
  }
  const svg = schaltplanSvg(modell, { druck: true, titel: a.titel }).replace(/ width="[\d.]+" height="[\d.]+"/, ' width="100%" height="100%" preserveAspectRatio="xMidYMid meet"');
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>${esc(a.titel ?? a.id)} · Schaltplan</title><style>
@page { size: ${format} landscape; margin: 10mm; }
html, body { margin: 0; padding: 0; background: #fff; color: #111; font: 9pt Helvetica, Arial, sans-serif; }
.blatt { width: ${f.breite - 20}mm; height: ${f.hoehe - 20}mm; display: flex; flex-direction: column; border: 0.35mm solid #111; box-sizing: border-box; }
.plan { flex: 1; min-height: 0; padding: 4mm; }
.feld { display: grid; grid-template-columns: 2.2fr 1fr 1fr 1fr; border-top: 0.35mm solid #111; }
.feld div { padding: 1.4mm 2mm; border-left: 0.2mm solid #111; } .feld div:first-child { border-left: 0; }
.feld small { display: block; font-size: 6.5pt; color: #444; } .feld b { font-size: 10pt; }
.hinweis { grid-column: 1 / -1; border-left: 0 !important; border-top: 0.2mm solid #111; font-size: 6.5pt; color: #333; }
</style></head><body><div class="blatt"><div class="plan">${svg}</div><div class="feld">
<div><small>Titel</small><b>${esc(a.titel ?? a.id)}</b></div><div><small>Aufbau</small>${esc(a.id)}</div><div><small>Stand</small>${esc(String(a.geaendert ?? '').slice(0, 10) || '–')}</div><div><small>Gedruckt · Blatt</small>${esc(datum)} · 1/1</div>
<div class="hinweis">Stromlaufplan aus Ohmwerk, Darstellung angelehnt an ÖVE/ÖNORM EN 61082-1:2015-11, Schaltzeichen angelehnt an IEC 60617, Kennbuchstaben nach Lehrbuch-Tabelle angelehnt an OVE EN IEC 81346-2:2020-11 (Vorzeichen: ${esc(VORZEICHEN_BELEG)}). Kursive Kennungen: Kennbuchstabe ${esc(OFFEN)}. Aderfarben: ${esc(FARBE_BELEG)}. Kein Nachweis der Konformität mit einer Norm.</div>
</div></div></body></html>`;
}
// PDF auf Anforderung: Seite schreiben, Chrome ohne Fenster druckt sie (eigenes Wegwerf-Profil). Ziel lager/<id>/export/schaltplan.pdf.
export async function schaltplanPdf(id, { format = 'A4', ziel = null, blatt = false } = {}) {
  const prog = chrome(); if (!prog) throw fehler('Chrome nicht gefunden (CHROME=<Programm> setzen).', 503);
  if (!FORMATE[format]) throw fehler('format: A4 oder A3.');
  const a = O.aufbauLesen(id);
  if (!ziel) {
    if (a.beispiel) throw fehler(`„${id}“ ist ein Beispiel und bleibt unverändert. Erst kopieren, dann das PDF erzeugen.`, 409);
    ziel = join(O.aufbauOrdner(), id, 'export', 'schaltplan.pdf');
  }
  const html = schaltplanSeite(a, schaltplanAus(a, O.katalogLesen(), await kernNetze(a), { nurBenutzt: blatt }), { format, blatt });
  const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-schaltplan-')), seite = join(tmp, 'schaltplan.html'), profil = join(tmp, 'profil');
  try {
    writeFileSync(seite, html); mkdirSync(profil); mkdirSync(join(ziel, '..'), { recursive: true });
    const neu = `${ziel}.neu-${process.pid}.pdf`;
    const r = await mitEingabe(prog, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio', '--use-mock-keychain', '--password-store=basic',
      `--user-data-dir=${profil}`, '--no-pdf-header-footer', `--print-to-pdf=${neu}`, pathToFileURL(seite).href], '', { ms: 60000, ...chromeTemp(profil) });
    if (!existsSync(neu) || statSync(neu).size < 500) throw fehler(`Chrome hat kein PDF geschrieben: ${(r.fehler || `Rückgabewert ${r.code}`).slice(0, 300)}`, 500);
    renameSync(neu, ziel);   // erst fertig, dann an seinen Ort: ein halbes PDF liegt nie unter dem Namen
    return { datei: ziel, format, zeige: id };
  } finally { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome räumt noch */ } }
}

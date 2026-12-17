// Erfahrungen aus der Werkbank: Was Agent oder Mensch an einem Aufbau gelernt haben, mit überprüfbarem Beleg und klar getrennt nach
//   praxis      gemessen am echten Aufbau (Beleg: eine Messung im Aufbau)
//   simulation  gerechnet mit dem Rechenkern (Beleg: Aufbau und seine basis zum Zeitpunkt der Rechnung)
//   fehler      ein Fehler, der passiert ist oder gefunden wurde (Beleg: Messung, Rechnung, Fundstelle im Datenblatt oder Quelle mit Adresse)
// und dem Stand der Freigabe: offen → freigegeben oder verworfen. Freigeben und Verwerfen geht nur aus dem Fenster (der Mensch), nie über ein Werkzeug.
// Alles bleibt auf diesem Rechner: <Daten>/ausgabe/erfahrungen/erfahrungen.json. Nichts wird übertragen. Nur auf Wunsch schreibt „Exportieren“ die
// freigegebenen Erfahrungen in eine Datei daneben (export-<Datum>.json), die ein anderer Agent auf diesem Rechner lesen kann.
// Getrennt vom Lernen aus Gesprächen (werkzeuge/erkenntnisse.mjs, Regeln für den Chat): Das hier sind Sachaussagen über Schaltungen, keine Regeln.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATEN } from '../stand.mjs';
import * as O from '../ohmwerk.mjs';

export const ARTEN = { praxis: 'Praxis (gemessen)', simulation: 'Rechnung (Rechenkern)', fehler: 'Fehler' };
const BELEGE = new Set(['messung', 'rechnung', 'datenblatt', 'quelle']);
const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const ordner = () => process.env.OHMWERK_ERFAHRUNGEN_ORDNER || join(DATEN, 'ausgabe', 'erfahrungen');
const datei = () => join(ordner(), 'erfahrungen.json');
const t = (x, n) => String(x ?? '').trim().slice(0, n);
function lies() { try { const d = JSON.parse(readFileSync(datei(), 'utf8')); if (Array.isArray(d?.eintraege)) return d; } catch { /* neu */ } return { eintraege: [] }; }
function schreib(d) { mkdirSync(ordner(), { recursive: true }); const tmp = `${datei()}.neu-${process.pid}`; writeFileSync(tmp, JSON.stringify(d, null, 1) + '\n'); renameSync(tmp, datei()); }

// Beleg prüfen: Was er nennt, muss es geben (Messung im Aufbau, Aufbau mit basis, Fundstelle mit Text, Quelle mit Adresse)
function belegPruefen(b, i) {
  const art = String(b?.art ?? ''); if (!BELEGE.has(art)) throw fehler(`Beleg ${i + 1}: art ${[...BELEGE].join(', ')}`);
  if (art === 'messung') {
    const a = O.aufbauLesen(t(b.aufbau, 80)); if (!(a.messungen ?? []).some((m) => m.id === b.id)) throw fehler(`Beleg ${i + 1}: Messung ${b.id} gibt es in ${a.id} nicht.`);
    return { art, aufbau: a.id, id: String(b.id) };
  }
  if (art === 'rechnung') { const a = O.aufbauLesen(t(b.aufbau, 80)); return { art, aufbau: a.id, basis: t(b.basis, 80) || a.basis, ...(b.teil ? { teil: t(b.teil, 40) } : {}) }; }
  if (art === 'datenblatt') { const f = t(b.fundstelle, 300); if (!f) throw fehler(`Beleg ${i + 1}: Fundstelle (Datenblatt, Seite) fehlt.`); return { art, fundstelle: f }; }
  const url = t(b.url, 500); if (!/^https?:\/\/\S+$/.test(url)) throw fehler(`Beleg ${i + 1}: Quelle braucht eine Adresse (https://…).`); return { art, url, ...(b.titel ? { titel: t(b.titel, 200) } : {}) };
}
export function eintragen({ art, aussage, belege = [], aufbau = null }, { wer = 'agent' } = {}) {
  if (!ARTEN[art]) throw fehler(`art: ${Object.keys(ARTEN).join(', ')}`);
  const text = t(aussage, 1000); if (!text) throw fehler('aussage fehlt');
  if (!Array.isArray(belege) || !belege.length) throw fehler('Ohne Beleg keine Erfahrung: belege mit mindestens einem Eintrag.');
  const B = belege.slice(0, 10).map(belegPruefen);
  if (art === 'praxis' && !B.some((b) => b.art === 'messung')) throw fehler('Praxis braucht eine Messung als Beleg; Gerechnetes ist art simulation.');
  if (art === 'simulation' && !B.some((b) => b.art === 'rechnung')) throw fehler('Simulation braucht die Rechnung als Beleg (aufbau, basis).');
  const d = lies(), e = { id: randomUUID().slice(0, 8), art, aussage: text, belege: B, ...(aufbau ? { aufbau: t(aufbau, 80) } : {}), status: 'offen', von: wer, zeit: new Date().toISOString() };
  d.eintraege.push(e); if (d.eintraege.length > 2000) d.eintraege = d.eintraege.slice(-2000); schreib(d);
  return e;
}
export function lesen({ status = null, art = null } = {}) {
  const l = lies().eintraege.filter((e) => (!status || e.status === status) && (!art || e.art === art));
  return { ort: 'lokal', anzahl: l.length, eintraege: l.slice(-200) };
}
export function entscheiden(id, entscheidung, { wer }) {
  if (wer !== 'fenster') throw fehler('Freigeben und Verwerfen entscheidet der Mensch im Fenster (Berichte › Erfahrungen).', 403);
  if (!['freigegeben', 'verworfen', 'offen'].includes(entscheidung)) throw fehler('entscheidung: freigegeben, verworfen oder offen');
  const d = lies(), e = d.eintraege.find((x) => x.id === id); if (!e) throw fehler(`Keine Erfahrung ${id}.`, 404);
  e.status = entscheidung; e.entschieden = new Date().toISOString(); schreib(d); return e;
}
export function exportieren({ wer }) {
  if (wer !== 'fenster') throw fehler('Exportieren nur auf Wunsch aus dem Fenster.', 403);
  const frei = lies().eintraege.filter((e) => e.status === 'freigegeben'), heute = new Date().toISOString().slice(0, 10);
  const p = join(ordner(), `export-${heute}.json`);
  mkdirSync(ordner(), { recursive: true });
  writeFileSync(p, JSON.stringify({ quelle: 'Ohmwerk', erstellt: new Date().toISOString(), hinweis: 'Nur freigegebene Erfahrungen, je mit Beleg. praxis = gemessen, simulation = gerechnet, fehler = Fehler.', eintraege: frei }, null, 1) + '\n');
  return { datei: p, anzahl: frei.length };
}

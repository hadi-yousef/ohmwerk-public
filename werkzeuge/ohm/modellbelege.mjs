// Modellbelege: Für Katalogtypen ohne geprüftes 3D-Modell erfasst der normale Ablauf Herkunft, reale Körpermaße und Kontakte,
// prüft sie und markiert den Körper, den Ohmwerk dann zeichnet, klar als Ersatz. Nichts wird geraten: Jede Zahl braucht eine Herkunft, sonst
// bleibt der Beleg „unvollständig“ und zählt nirgends. Ein geprüfter Beleg liefert Körpermaße für die Kollisionen (werkzeuge/kollision.mjs) und
// Beinlängen fürs Biegen (public/ohm/beine.js).
//
// Herkunft:  datenblatt  Hersteller, Teilenummer, Fundstelle mit Seite (S. 3, Seite 3, p. 3)
//            gemessen    Messgerät und Datum; nur aus dem Fenster (ein Agent misst nicht, er kann keinen Messwert haben)
// Die Prüfung ist eine Prüfung auf Vollständigkeit und Stimmigkeit (Einheiten, Grenzen, Rastermaß gegen den Fußabdruck im Katalog), keine
// Bestätigung, dass die Zahl am echten Teil stimmt. Das sagt die Antwort auch so.
//
// Ablage: <Daten>/ausgabe/modellbelege/belege.json (nur dieser Rechner), Umlenken für Prüfungen: OHMWERK_BELEGE_ORDNER.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATEN } from '../stand.mjs';
import { RASTER } from '../../public/ohm/raster.js';

const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const ordner = () => process.env.OHMWERK_BELEGE_ORDNER || join(DATEN, 'ausgabe', 'modellbelege');
const datei = () => join(ordner(), 'belege.json');
const t = (x, n) => String(x ?? '').trim().slice(0, n);
const MAX_MM = 500;   // Grenze der Eingabe (größtes Teil im Katalog: Labornetzteil), keine Messung
const SEITE = /(S\.|Seite|p\.|page|Tab\.|Tabelle|Abb\.|Fig\.)\s*\S/i;

export function lesen() { try { const d = JSON.parse(readFileSync(datei(), 'utf8')); if (d && typeof d.belege === 'object') return d; } catch { /* noch keine */ } return { belege: {} }; }
function schreiben(d) { mkdirSync(ordner(), { recursive: true }); const tmp = `${datei()}.neu-${process.pid}`; writeFileSync(tmp, JSON.stringify(d, null, 1) + '\n'); renameSync(tmp, datei()); }
// Map Katalogtyp → Beleg (für kollision.mjs und beine.js)
export function karte() { return new Map(Object.entries(lesen().belege)); }

const zahl = (v) => (v === null || v === undefined || v === '' ? null : Number(String(v).replace(',', '.')));
function mm(name, v, befunde, { pflicht = false } = {}) {
  const z = zahl(v);
  if (z === null) { if (pflicht) befunde.push({ stufe: 'fehler', text: `${name} fehlt.` }); return null; }
  if (!Number.isFinite(z) || z <= 0 || z > MAX_MM) { befunde.push({ stufe: 'fehler', text: `${name}: ${v} ist keine Länge zwischen 0 und ${MAX_MM} mm.` }); return null; }
  return Math.round(z * 1000) / 1000;
}

// Beleg prüfen: liefert { herkunft, koerper, kontakte, befunde, status }
export function pruefen(eingabe, eintrag, { wer = 'fenster' } = {}) {
  const befunde = [], h = eingabe?.herkunft ?? {}, art = t(h.art, 20);
  const herkunft = { art };
  if (art === 'datenblatt') {
    herkunft.hersteller = t(h.hersteller, 80); herkunft.teilenummer = t(h.teilenummer, 80); herkunft.fundstelle = t(h.fundstelle, 300);
    if (!herkunft.hersteller) befunde.push({ stufe: 'fehler', text: 'Herkunft: Hersteller fehlt.' });
    if (!herkunft.teilenummer) befunde.push({ stufe: 'fehler', text: 'Herkunft: Teilenummer fehlt.' });
    if (!SEITE.test(herkunft.fundstelle)) befunde.push({ stufe: 'fehler', text: 'Herkunft: Fundstelle mit Seite fehlt (etwa „Datenblatt Rev. 2, S. 3“).' });
  } else if (art === 'gemessen') {
    herkunft.geraet = t(h.geraet, 80); herkunft.datum = t(h.datum, 10);
    if (wer !== 'fenster') befunde.push({ stufe: 'fehler', text: 'Messwerte trägt der Mensch im Fenster ein: Ein Agent hat kein Messgerät am Teil.' });
    if (!herkunft.geraet) befunde.push({ stufe: 'fehler', text: 'Herkunft: Messgerät fehlt (etwa „Messschieber 0,02 mm“).' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(herkunft.datum)) befunde.push({ stufe: 'fehler', text: 'Herkunft: Datum der Messung fehlt (JJJJ-MM-TT).' });
  } else befunde.push({ stufe: 'fehler', text: 'Herkunft: art „datenblatt“ oder „gemessen“.' });
  if (h.notiz) herkunft.notiz = t(h.notiz, 300);

  let koerper = null;
  const k = eingabe?.koerper;
  if (k && typeof k === 'object') {
    const form = t(k.form, 12);
    if (form === 'zylinder') koerper = { form, durchmesser: mm('Durchmesser', k.durchmesser, befunde, { pflicht: true }), hoehe: mm('Höhe', k.hoehe, befunde, { pflicht: true }) };
    else if (form === 'axial') koerper = { form, laenge: mm('Länge', k.laenge, befunde, { pflicht: true }), durchmesser: mm('Durchmesser', k.durchmesser, befunde, { pflicht: true }) };
    else if (form === 'quader') koerper = { form, laenge: mm('Länge', k.laenge, befunde, { pflicht: true }), breite: mm('Breite', k.breite, befunde, { pflicht: true }), hoehe: mm('Höhe', k.hoehe, befunde, { pflicht: true }) };
    else befunde.push({ stufe: 'fehler', text: 'Körper: form „zylinder“, „axial“ oder „quader“.' });
    const kk = eintrag?.koerper;   // Abgleich mit dem Katalog, wo er Maße mit Fundstelle hat
    if (koerper && kk?.fundstelle && kk.form === koerper.form) for (const n of ['durchmesser', 'laenge', 'breite', 'hoehe']) {
      if (kk[n] > 0 && koerper[n] > 0 && Math.abs(kk[n] - koerper[n]) > 0.1 * kk[n]) befunde.push({ stufe: 'hinweis', text: `Körper ${n}: ${koerper[n]} mm weicht mehr als 10 % vom Katalog ab (${kk[n]} mm, ${kk.fundstelle}). Anderes Teil oder anderer Bezug?` });
    }
  }
  let kontakte = null;
  const c = eingabe?.kontakte;
  if (c && typeof c === 'object') {
    kontakte = {};
    const r = mm('Rastermaß', c.raster_mm, befunde);
    if (r) {
      kontakte.raster_mm = r;
      const P = eintrag?.pins ?? [];
      if (P.length >= 2) {
        const soll = Math.hypot((P[1].dx ?? 0) - (P[0].dx ?? 0), (P[1].dz ?? 0) - (P[0].dz ?? 0)) * RASTER;
        if (Math.abs(soll - r) > 0.05) befunde.push({ stufe: 'hinweis', text: `Rastermaß ${r} mm ≠ Fußabdruck im Katalog ${Math.round(soll * 100) / 100} mm (Pin ${P[0].name}–${P[1].name}): Die Beine werden im Steckbrett gespreizt oder gebogen.` });
      }
    }
    if (c.beine && typeof c.beine === 'object') {
      const b = { laenge_min: mm('Beinlänge (mindestens)', c.beine.laenge_min, befunde, { pflicht: true }), biegung_abstand_min: mm('Abstand Körper bis zur ersten Biegung', c.beine.biegung_abstand_min, befunde, { pflicht: true }) };
      const kurz = zahl(c.beine.kathode_kuerzer), tol = zahl(c.beine.kathode_toleranz);
      if (kurz !== null) { if (Number.isFinite(kurz) && kurz >= 0 && kurz < (b.laenge_min ?? 0)) b.kathode_kuerzer = kurz; else befunde.push({ stufe: 'fehler', text: 'Kathode kürzer: Länge in mm, kleiner als die Beinlänge.' }); }
      if (tol !== null) { if (Number.isFinite(tol) && tol >= 0) b.kathode_toleranz = tol; else befunde.push({ stufe: 'fehler', text: 'Toleranz der Kathode: Länge in mm.' }); }
      if (b.laenge_min && b.biegung_abstand_min && b.biegung_abstand_min >= b.laenge_min) befunde.push({ stufe: 'fehler', text: 'Abstand bis zur ersten Biegung ist nicht kleiner als die Beinlänge.' });
      kontakte.beine = b;
    }
    if (!Object.keys(kontakte).length) kontakte = null;
  }
  if (!koerper && !kontakte) befunde.push({ stufe: 'fehler', text: 'Nichts zu belegen: Körpermaße (koerper) oder Kontakte (kontakte) angeben.' });
  const status = befunde.some((b) => b.stufe === 'fehler') ? 'unvollstaendig' : 'geprueft';
  return { herkunft, koerper, kontakte, befunde, status };
}

// Eintragen oder ersetzen; der vorige Stand bleibt unter frueher (die letzten 10). zurueckziehen: true entfernt den Beleg aus der Wirkung.
export function eintragen(typ, eingabe, eintrag, { wer = 'fenster' } = {}) {
  if (!eintrag) throw fehler(`Unbekannter Katalogtyp „${typ}“.`, 404);
  const d = lesen(), alt = d.belege[typ] ?? null, jetzt = new Date().toISOString();
  if (eingabe?.zurueckziehen === true) {
    if (!alt) throw fehler(`Für „${typ}“ gibt es keinen Beleg.`, 404);
    d.belege[typ] = { ...alt, status: 'zurueckgezogen', zeit: jetzt, wer, frueher: [{ ...alt, frueher: undefined }, ...(alt.frueher ?? [])].slice(0, 10) };
    schreiben(d); return d.belege[typ];
  }
  const p = pruefen(eingabe, eintrag, { wer });
  const neu = { typ, ...p, wer, zeit: jetzt, frueher: alt ? [{ ...alt, frueher: undefined }, ...(alt.frueher ?? [])].slice(0, 10) : [] };
  d.belege[typ] = neu; schreiben(d);
  return neu;
}

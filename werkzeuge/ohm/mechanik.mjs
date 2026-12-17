// Nur den gelesenen Stand prüfen und das gewählte Teil ändern. Der Verlauf bleibt in den normalen Aufbau-Werkzeugen.
import { MESSFELDER } from '../../public/ohm/mechanik-eingabe.js';
import { belegt, leitungsMasse } from '../../public/ohm/leitung.js';
import { traegerMechanik, VORLAGEN } from '../../public/ohm/mechanik.js';
import { leitungsLaenge } from '../ohmwerk.mjs';

const fehler = (text) => Object.assign(new Error(text), { code: 422 });
export function mechanikAendern(a, { teil, werte, vorlage, bogen_mm }, agent) {
  const treffer = ['traeger', 'leitung', 'bauteil'].flatMap((art) => {
    const liste = a[{ traeger: 'traeger', leitung: 'leitungen', bauteil: 'bauteile' }[art]] ?? [];
    return liste.filter((o) => o.id === teil).map((o) => ({ art, o }));
  });
  if (treffer.length !== 1) throw fehler('Teil fehlt oder ist nicht eindeutig.');
  const { art, o } = treffer[0];
  const m = { ...(art === 'bauteil' ? o.werte : o.mechanik) };
  if (werte !== undefined && (!werte || typeof werte !== 'object' || Array.isArray(werte))) throw fehler('Maße als Objekt mit Quelle angeben.');
  for (const [k, w] of Object.entries(werte ?? {})) {
    if (!Object.hasOwn(MESSFELDER[art], k)) throw fehler(`${k} gehört nicht zu diesem Teil.`);
    if (agent && m[k]?.quelle === 'gemessen') throw fehler('Messwerte ändert nur der Mensch im Fenster.');
    if (w === null) { delete m[k]; continue; }
    if (typeof w !== 'object' || Array.isArray(w)) throw fehler('Maß mit Quelle angeben.');
    if (k === 'haltekraft_n' && w.quelle !== 'gemessen') throw fehler('Die tatsächliche Haltekraft muss am Kontakt gemessen werden.');
    if (agent && w.quelle === 'gemessen') throw fehler('Messwerte trägt der Mensch im Fenster ein. Für Datenblätter die Fundstelle nennen.');
    if (typeof w.wert !== 'number' || belegt(w) === null || (w.quelle !== 'gemessen' && (w.quelle !== 'datenblatt' || typeof w.fundstelle !== 'string' || !w.fundstelle.trim()))) throw fehler(`${k} braucht einen positiven Messwert oder ein Datenblatt mit Fundstelle.`);
    m[k] = w.quelle === 'gemessen' ? { wert: w.wert, quelle: w.quelle, datum: new Date().toISOString() }
      : { wert: w.wert, quelle: w.quelle, fundstelle: w.fundstelle.trim().slice(0, 500) };
  }
  if (vorlage !== undefined) {
    if (art !== 'traeger' || (vorlage !== null && (!Object.hasOwn(VORLAGEN, vorlage) || o.art !== 'steckbrett-830'))) throw fehler('Unpassende Steckbrettvorlage.');
    if (vorlage === null) delete m.vorlage; else m.vorlage = vorlage;
  }
  if (bogen_mm !== undefined && art !== 'leitung') throw fehler('Die Höhe der Brücke gehört zur Leitung.');
  if (art === 'bauteil') o.werte = m; else o.mechanik = m;
  if (art === 'traeger') {
    const v = traegerMechanik(o);
    if (v.draht_min_mm > v.draht_max_mm) throw fehler('Drahtstärke von klein nach groß angeben.');
  }
  if (art === 'leitung') {
    const v = leitungsMasse(o);
    if (v.leiter_mm > v.aussen_mm) throw fehler('Der Leiter ist dicker als die Isolierung außen.');
    if (bogen_mm !== undefined && bogen_mm !== null) {
      if (!Number.isFinite(bogen_mm) || bogen_mm <= 0 || v.laenge_mm) throw fehler('Positive Höhe der Brücke angeben. Bei fester Länge ergibt sie sich aus der Länge.');
      o.bogen_mm = bogen_mm;
    } else if (bogen_mm === null || v.laenge_mm) delete o.bogen_mm;
    o.laenge_mm = v.laenge_mm ?? leitungsLaenge(a, o.von, o.nach, o);
  }
  return a;
}

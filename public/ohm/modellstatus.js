// Welcher 3D-Körper steht für ein Bauteil, und wie belegt ist er? Reines Modul, läuft im Browser (Werkbank, Bauteile) und in
// Node (werkzeuge/ohm/web.mjs → modellbelege). „modell“ heißt: geprüftes 3D-Modell aus bauteile/modelle.json (docs/MODELLE.md). Sonst zeichnet
// Ohmwerk einen Ersatzkörper aus teile3d.js; sein Aussehen ist vereinfacht. Für Kollisionen und Biegen zählen dann nur belegte Maße: Katalog
// („koerper“, „beine“ mit Fundstelle) oder ein geprüfter Modellbeleg (werkzeuge/ohm/modellbelege.mjs). Fehlt beides, steht „offen“.
import { fassungFuer, freiFassungFuer, hatSeparateBeine } from './modellmass.js';

// → { art: 'modell'|'ersatz', text, grund?, modell?: { id, fassung }, masse: 'katalog'|'modellbeleg'|'modell'|'offen', masse_text, beine: 'katalog'|'modellbeleg'|'offen' }
// masse 'modell': gemessener Umriss des geprüften Modells, wie ihn werkzeuge/kollision.mjs nimmt (modellMasse ohne Werte, freiMasse für Teile neben dem Träger).
export function modellStatus({ typ, eintrag, modelle, beleg = null, wert = () => null, gebogen = false, geladen = null }) {
  const frei = !!eintrag?.frei, t = modelle && (frei ? freiFassungFuer(modelle, typ) : fassungFuer(modelle, typ, wert)), gut = beleg?.status === 'geprueft';
  const u = modelle && (frei ? t : fassungFuer(modelle, typ)), umriss = !!u && u.modell.status === 'geprüft' && !!(u.fassung.bbox_mm ?? u.modell.bbox_mm)?.min && (frei || !!u.fassung.einbau);
  const masse = eintrag?.koerper?.fundstelle ? 'katalog' : gut && beleg.koerper ? 'modellbeleg' : umriss ? 'modell' : 'offen';
  const beine = eintrag?.beine?.fundstelle ? 'katalog' : gut && beleg.kontakte?.beine ? 'modellbeleg' : 'offen';
  const herkunft = gut ? (beleg.herkunft?.art === 'gemessen' ? `gemessen mit ${beleg.herkunft.geraet} am ${beleg.herkunft.datum}` : beleg.herkunft?.fundstelle) : null;
  const masse_text = masse === 'katalog' ? `Körpermaße aus dem Katalog: ${eintrag.koerper.fundstelle}` : masse === 'modellbeleg' ? `Körpermaße aus dem Modellbeleg: ${herkunft}`
    : masse === 'modell' ? `Körpermaße aus dem gemessenen Umriss des geprüften 3D-Modells „${u.modell.name ?? u.modell.id}“ (bauteile/modelle.json)` : 'Körpermaße offen: keine Fundstelle, keine Kollisionsprüfung für dieses Teil';
  if (t && geladen !== false && (!gebogen || hatSeparateBeine(t.modell))) return { art: 'modell', text: `Geprüftes 3D-Modell „${t.modell.name}“ (Fassung ${t.fassung.id})${gebogen ? " mit berechneten Beinen" : frei ? " neben dem Träger" : ""}`, modell: { id: t.modell.id, fassung: t.fassung.id }, masse, masse_text, beine };
  const grund = !t ? 'Kein geprüftes 3D-Modell für diesen Typ.' : gebogen && !hatSeparateBeine(t.modell)
    ? 'Bei diesem Modell lassen sich die geraden Beine nicht einzeln ersetzen.'
    : 'Modelldatei fehlt oder passt nicht auf die Anschlüsse.';
  return { art: 'ersatz', text: 'Ersatzkörper (vereinfacht, aus Ohmwerk)', grund, masse, masse_text, beine,
    ...(beleg && !gut && beleg.status !== 'zurueckgezogen' ? { beleg_offen: (beleg.befunde ?? []).filter((b) => b.stufe === 'fehler').map((b) => b.text) } : {}) };
}

// Eingaben für die vorhandenen Inspektoren und für die Werkzeuge. Einheit je Feld im Schlüssel.
export const MESSFELDER = {
  traeger: { draht_min_mm: 'Draht ab (mm)', draht_max_mm: 'Draht bis (mm)', einstecktiefe_min_mm: 'Mindesttiefe (mm)', haltekraft_min_n: 'Benötigte Haltekraft (N)' },
  leitung: { leiter_mm: 'Leiter Ø (mm)', aussen_mm: 'Mit Isolierung Ø (mm)', einstecktiefe_mm: 'Einstecktiefe (mm)', laenge_mm: 'Gesamtlänge (mm)', biegeradius_innen_min_mm: 'Mindestradius innen (mm)', haltekraft_n: 'Gemessene Haltekraft (N)' },
  bauteil: { haltekraft_n: 'Gemessene Haltekraft je Bein (N)' },
};

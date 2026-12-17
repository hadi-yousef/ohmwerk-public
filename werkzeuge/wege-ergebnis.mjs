// Der Dienst zählt nach der UTF-8-Dekodierung die Zeichen des ganzen JSON-Umschlags.
export const WEGE_JSON_GRENZE = 1 << 20;
export const zuGross = () => ({ status: 413, antwort: { fehler: 'Werkzeugantwort zu groß für den Agenten-Dienst' } });

export function ergebnisText(nr, ergebnis) {
  const text = JSON.stringify({ nr, ...ergebnis });
  return text.length <= WEGE_JSON_GRENZE ? text : JSON.stringify({ nr, ...zuGross() });
}

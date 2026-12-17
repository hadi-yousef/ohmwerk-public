// Baustein „Leerer Bereich“: ein Bereich, dessen Inhalt jede Engine selbst festlegt.
// inhalt ist engine abhängig“. Ein Feld über die ganze Breite mit ruhigem Leerzustand, keine toten Knöpfe.
// Deine Engine ersetzt die Datei in public/bereiche/<id>.js durch ihren eigenen Bereich (Aufbau: siehe bereiche/lager.js).
import { esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';

export function leererBereich({ id, titel, symbol }) {
  return {
    id, titel, layout: { links: false, rechts: false },
    aktivieren(c) { c.mitte.innerHTML = `<div class="leerzustand vl-leer">${sym(symbol)}<b>${esc(titel)}</b><p>Inhalt kommt je nach Engine.</p></div>`; },
    sicht: () => 'leer, der Inhalt kommt je nach Engine',
  };
}

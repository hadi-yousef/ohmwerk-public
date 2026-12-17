// Projektordner als Kachel mit ihrem letzten Bild oder Video, sonst mit den letzten Schritten (orange, wenn sie dich braucht, rot bei Abbruch), darunter
// „Fertig heute“; rechts den Chat der gewählten Sitzung: Gespräche des Engine-Chats sind dort der echte Chat (angedockt, mit Karten und Senden), T3-Chats
// liest du mit und beantwortest sie hier (t3 thread send), Terminal-Chats nur zum Mitlesen; ein Klick auf ein Bild zeigt es groß.
// Zähler (#k-agchips) und „Neuer Chat“ (#k-agneu). Brücken in ke/: agent-chat.js, sicht.js, berichte-ansicht.js und berichte-stand.js (die Gruppe
// „Berichte“ mit den Absturzberichten vom Engine-Server bleibt hier leer, der Bereich Berichte ist je Engine). Server-Teil: werkzeuge/agenten-live.mjs.
import wand from '../ke/ansicht-agenten.js';
import { sym } from '../symbole.js';

export default {
  ...wand, titel: 'Agenten',
  kopf({ links, rechts }) {
    links.innerHTML = '<span class="titelz">Agenten</span><span class="ag-chips" id="k-agchips"></span>';
    rechts.insertAdjacentHTML('beforeend', `<button class="kn haupt" id="k-agneu" hidden>${sym('plus')}Neuer Chat</button>`);
    wand.kopf();
  },
};

// Eigene App-Werkzeuge dieser Engine (Baustein E-021). Hier führt die offene App aus, was in engine.json unter agent.werkzeuge steht
// (werkzeuge/app-werkzeuge.mjs macht daraus die Liste des MCP-Servers „app“, LIESMICH.md, „App-Werkzeuge im Agent-Chat“). public/app-werkzeuge.js
// lädt diese Datei erst, wenn ein eigenes Werkzeug oder eine Karte kommt. Die Referenz-Engine hat keine eigenen Werkzeuge; eine neue Engine füllt:
//   ausfuehren(name, args)  Ergebnis für den Agenten ({ ok, … }; mit karte: { art, daten } kommt zusätzlich ein App-Teil als Karte in den Chat),
//                           null: kein Werkzeug dieser Datei
//   karteHtml(art, daten)   HTML der Karte im Chat (eigene Klassen mit eigener Vorsilbe), '': keine Karte
// Engines, eine Engine wählen, Karte einer Engine).
export async function ausfuehren() { return null; }
export async function karteHtml() { return ''; }

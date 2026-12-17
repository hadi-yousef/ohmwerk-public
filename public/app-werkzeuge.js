// App-Werkzeuge auf der Seite (Baustein, Stufe A3): führt aus, was der Agent über den MCP-Server „app“ verlangt. Der Chat
// (agent-chat.js) bekommt das Ereignis „aktion“ und schickt das Ergebnis zurück (werkzeuge/agent.mjs, „aktion-ergebnis“). Allgemein in jeder Engine:
// ansicht_oeffnen (Bereich aus engine.json) und ansicht_lesen (sicht.js). Eigene Werkzeuge der Engine (engine.json → agent.werkzeuge) führt
// app-werkzeuge-eigen.js aus: export ausfuehren(name, args) und karteHtml(art, daten). Ein Ergebnis mit karte: { art, daten } zeigt der Chat als
// Karte (Ereignis „karte“). Die Datei der Engine wird erst geladen, wenn ein eigenes Werkzeug oder eine Karte kommt; ohne sie fehlt nur das.
import { offenerBereich, zeigeBereich } from './engine.js';
import { sicht } from './sicht.js';

const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
export async function bis(bed, ms = 3000) { const a = Date.now(); while (Date.now() - a < ms) { if (bed()) return true; await warte(40); } return false; }
const eigen = () => import('./app-werkzeuge-eigen.js');
// Geteilter Zustand: Bereich, Zeile links (#links.li, Art und Wert aus dem ersten data-…,
// gewählt: .on) und was der Bereich selbst meldet (zustand() im Modul des Bereichs). Setzen: Bereich wechseln, Zeile links wählen wie ein Klick, den
// Rest an zustandSetzen(werte) des Bereichs. So geht es in jedem Bereich mit der Leiste links; eigene Werte meldet ein Bereich mit zustand().
const zeileLinks = (el) => { const [art, wert] = Object.entries(el.dataset)[0] ?? []; return art ? { art, wert, name: (el.querySelector('span:not(.n)')?.textContent ?? el.childNodes[0]?.textContent ?? el.textContent).trim().slice(0, 80) } : null; };
export function zustand() {
  const b = offenerBereich(), zeilen = [...document.querySelectorAll('#links .li')].map((el) => ({ el, z: zeileLinks(el) })).filter((x) => x.z);
  let bereichWerte = null; try { bereichWerte = b?.modul.zustand?.() ?? null; } catch (e) { bereichWerte = { fehler: String(e?.message ?? e) }; }
  return { bereich: b?.id ?? document.body.dataset.bereich ?? null, links: { gewaehlt: zeilen.find((x) => x.el.classList.contains('on'))?.z ?? null, angebot: zeilen.slice(0, 60).map((x) => x.z) }, ...(bereichWerte ? { bereichWerte } : {}) };
}
async function zustandSetzen(a) {
  if (a.bereich && a.bereich !== offenerBereich()?.id) {
    await zeigeBereich(a.bereich);
    if (!(await bis(() => document.body.dataset.bereich === a.bereich))) return { ok: false, fehler: `Bereich unbekannt: ${a.bereich}`, zustand: zustand() };
    await warte(150);
  }
  if (a.links !== undefined) {
    const el = [...document.querySelectorAll('#links .li')].find((x) => Object.values(x.dataset)[0] === String(a.links));
    if (!el) return { ok: false, fehler: `Zeile links unbekannt: ${String(a.links).slice(0, 60)} (Angebot in zustand_lesen, links.angebot)`, zustand: zustand() };
    el.click(); await bis(() => el.isConnected ? el.classList.contains('on') : true); await warte(150);
  }
  if (a.werte && typeof a.werte === 'object') {
    const m = offenerBereich()?.modul;
    if (!m?.zustandSetzen) return { ok: false, fehler: 'Dieser Bereich nimmt keine Werte an (kein zustandSetzen).', zustand: zustand() };
    await m.zustandSetzen(a.werte); await warte(100);
  }
  return { ok: true, zustand: zustand() };
}

// Vor dem Lesen und Setzen holt der offene Bereich seinen Stand vom Server (vorZustand im Modul, wenn er es kann). Ohne das antwortete er aus seinem
// Speicher: Gleich nach einem Werkzeug, das Daten ändert, sah der Agent den alten Stand, bis der Bereich nachgeladen hatte (Ohmwerk, 16.12.2026:
// zustand_lesen nach aufbau_schritte meldete die alte basis, zustand_setzen fand die neuen Teile nicht). Höchstens 8 s, dann gilt der Stand, wie er ist.
async function frisch() { const m = offenerBereich()?.modul; if (!m?.vorZustand) return; try { await Promise.race([m.vorZustand(), warte(8000)]); } catch { /* Stand wie er ist */ } }

export async function ausfuehren(name, a = {}) {
  try {
    if (name === 'ansicht_lesen') return { ok: true, sieht: sicht() };
    if (name === 'zustand_lesen') { await frisch(); return { ok: true, zustand: zustand() }; }
    if (name === 'zustand_setzen') { await frisch(); return await zustandSetzen(a); }
    if (name === 'ansicht_oeffnen') {
      const id = String(a.bereich ?? '');
      await zeigeBereich(id);
      if (!(await bis(() => document.body.dataset.bereich === id))) return { ok: false, fehler: `Bereich unbekannt: ${id}`, sieht: sicht() };
      await warte(150);   // bis der Bereich gezeichnet ist
      return { ok: true, sieht: sicht() };
    }
    const r = await (await eigen()).ausfuehren?.(name, a);
    return r ?? { ok: false, fehler: `Werkzeug unbekannt: ${name}` };
  } catch (e) { return { ok: false, fehler: String(e?.message ?? e) }; }
}
// Karte im Chat (Ereignis „karte“): zeichnet die Engine selbst; ohne passende Zeichnung bleibt sie leer
export async function karteHtml(art, daten) {
  try { return (await (await eigen()).karteHtml?.(art, daten ?? {})) ?? ''; } catch { return ''; }
}

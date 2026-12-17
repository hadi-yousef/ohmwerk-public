// Die offene Werkbank für Agenten. Nutzer, 13.12.2026: „Ist die App so gebaut, dass Agenten sie unmittelbar mit
// Werkzeugen nutzen können?“ Die Daten waren es (aufbau_…, bauteil_…), die offene Werkbank nicht: Sie meldete keinen Zustand, nahm keine Werte an, und
// nach jedem Werkzeug lud sie den zuletzt offenen Aufbau statt des geänderten. Dieses Modul gibt dem Bereich die drei Stellen der Vorlage:
//   zustand()          → was offen ist und was man setzen kann (Werkzeug zustand_lesen, public/app-werkzeuge.js → bereichWerte)
//   setzen(werte)      → Aufbau öffnen, Bauteil, Leitung, Messung, Träger oder Loch wählen, Werkzeug, Ansicht, Farbe, Felder links und rechts (zustand_setzen)
//   zeigen(kennung)    → nach einem Werkzeug der Werkbank „<aufbau>/<teil>“ öffnen und wählen (Live-Leiste, public/aktionen-live.js; der Server
//                        nennt die Kennung im Feld zeige, engine.json → zeigt.markiere)
// k: Zugriff auf die Werkbank (werkzeuge der Seite und ihr Stand als Getter, weil die Werkbank st und w3 bei jedem Öffnen neu setzt).
const RECHTS = ['werte', 'messen', 'rechnung', 'datenblatt', 'simulation'];
const LINKS = ['aufbau', 'bibliothek'];
const AENDERN = new Set(['stecken', 'leitung', 'mass']);   // wie in der Werkbank: an Beispielen nur Wählen und Messen
const fehler = (text) => Object.assign(new Error(text), { code: 400 });
const kurzListe = (l, n = 60) => (l ?? []).slice(0, n).map((x) => x.id);

export function steuerung(k) {
  const st = () => k.st, A = () => k.st?.aufbau;
  // Was eine Kennung im offenen Aufbau ist: Bauteil, Leitung, Messung, Maß, Träger, sonst mit „:“ ein Loch (sein Netz)
  function auswahlVon(x) {
    if (x == null || x === '') return null;
    if (typeof x === 'object') { if (!x.id) throw fehler('auswahl: { art, id } oder eine Kennung wie R1'); return { art: String(x.art ?? artVon(String(x.id)) ?? ''), id: String(x.id) }; }
    const id = String(x), art = artVon(id);
    if (!art) throw fehler(`auswahl: „${id.slice(0, 60)}“ gibt es im Aufbau ${st()?.id ?? ''} nicht (Kennungen in zustand_lesen: teile, leitungen, messungen, traeger)`);
    return { art, id };
  }
  function artVon(id) {
    const a = A(); if (!a) return null;
    if (a.bauteile?.some((b) => b.id === id)) return 'teil';
    if (a.leitungen?.some((l) => l.id === id)) return 'leitung';
    if (a.messungen?.some((m) => m.id === id)) return 'messung';
    if (a.masse?.some((m) => m.id === id)) return 'mass';
    if (a.traeger?.some((t) => t.id === id)) return 'traeger';
    return id.includes(':') && a.traeger?.some((t) => id.startsWith(`${t.id}:`)) ? 'netz' : null;
  }
  function zustand() {
    const s = st(), a = A();
    if (!s) return { werkbank: 'noch nicht geöffnet' };
    return { aufbau: s.id, basis: a?.basis, projekt: a?.feldbuch?.projekt, stufe: a?.feldbuch?.stufe, blatt: s.blatt || 'raum', titel: a?.titel ?? null, beispiel: !!a?.beispiel, auswahl: s.auswahl ?? null, werkzeug: s.werkzeug, ansicht: s.ansicht, links: s.links, rechts: s.rechts, farbe: s.farbe,
      teile: kurzListe(a?.bauteile), leitungen: kurzListe(a?.leitungen), messungen: kurzListe(a?.messungen), traeger: kurzListe(a?.traeger),
      gerechnet: s.ergebnis?.zustand === 'geloest', rechenstand: s.ergebnis?.zustand, fehler: s.ergebnis?.pruefungen?.filter((p) => p.stufe === 'fehler').map((p) => p.text).slice(0, 10) ?? [],
      angebot: { werkzeug: k.werkzeuge, ansicht: k.ansichten, links: LINKS, rechts: RECHTS, farbe: k.farben, auswahl: 'Kennung aus teile, leitungen, messungen, traeger oder ein Loch wie S1:a10; null hebt sie auf' } };
  }
  // Reihenfolge wie von Hand: erst den Aufbau, dann Werkzeug und Ansicht, dann die Auswahl, zuletzt das Feld rechts (wählen setzt es sonst zurück)
  async function setzen(w = {}) {
    if (!w || typeof w !== 'object') throw fehler('werte: ein Objekt, etwa { aufbau, auswahl, werkzeug, ansicht, rechts }');
    if (!st()) throw fehler('Die Werkbank ist noch nicht geöffnet.');
    const pruefe = (feld, liste) => { if (w[feld] !== undefined && !liste.includes(w[feld])) throw fehler(`${feld}: ${liste.join(', ')}`); };
    pruefe('werkzeug', k.werkzeuge); pruefe('ansicht', k.ansichten); pruefe('links', LINKS); pruefe('rechts', RECHTS); pruefe('farbe', k.farben);
    if (w.aufbau !== undefined && String(w.aufbau) !== st().id) await k.laden(String(w.aufbau));
    if (w.werkzeug !== undefined) { if (AENDERN.has(w.werkzeug) && A()?.beispiel) throw fehler('Beispiele bleiben unverändert: an ihnen nur Wählen und Messen.'); k.werkzeug(w.werkzeug); }
    if (w.ansicht !== undefined) { st().ansicht = w.ansicht; k.w3?.ansicht(w.ansicht); k.buehneZeigen(); }
    if (w.farbe !== undefined) { st().farbe = w.farbe; k.buehneZeigen(); }
    if (w.links !== undefined) { st().links = w.links; k.linksZeigen(); }
    if (w.auswahl !== undefined) k.waehle(auswahlVon(w.auswahl));
    if (w.rechts !== undefined) { st().rechts = w.rechts; k.rechtsZeigen(); }
    return zustand();
  }
  // Kennung „<aufbau>“ oder „<aufbau>/<teil>“ (Feld zeige der Antworten in werkzeuge/ohm/web.mjs). Die Bühne trägt sie danach als data-zeige, damit die
  // Live-Leiste etwas zum Markieren findet und nicht „Zeigen“ anbietet (public/aktionen-live.js sucht data-… unter #mitte).
  async function zeigen(kennung) {
    const [aufbau, teilId] = String(kennung ?? '').split('/');
    if (!aufbau || !st()) return;
    await k.laden(aufbau, { auffrischen: aufbau === st().id });
    if (teilId && artVon(teilId)) k.waehle(auswahlVon(teilId));
    // markiert wird die Zeile des Teils links, sonst die Bühne
    const zeile = teilId ? [...(k.links()?.querySelectorAll('[data-id]') ?? [])].find((x) => x.dataset.id === teilId) : null, ziel = zeile ?? k.buehne();
    if (ziel) ziel.dataset.zeige = String(kennung);
  }
  return { zustand, setzen, zeigen };
}

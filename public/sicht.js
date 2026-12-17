// „der Agent soll immer sehen, was ich grad sehe“; übernommen mit). Jeder Bereich liefert mit sicht() eine knappe Beschreibung
// (gewählter Eintrag, Auswahl); engine.js meldet sie hier an. Ohne Beschreibung liest sicht() das Nötigste aus der Seite: Überschriften,
// gewählte Einträge, Werte gefüllter Felder. Offene Blätter und Dialoge kommen immer dazu. Das Chat-Fenster selbst zählt nie mit.
// Kostet beim Senden ~100–300 Token; das Bildschirmfoto (agent-chat.js) sieht der Agent nur bei Bedarf an.

const ANSICHTEN = new Map(), MAX_EIGEN = 900, MAX_SEITE = 600;
export const sichtAnmelden = (bereich, fn) => { if (fn) ANSICHTEN.set(bereich, fn); else ANSICHTEN.delete(bereich); };
export const kurz = (s, n = 80) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const chat = (el) => !!el.closest('.agk, .agk-knopf');
const sichtbar = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

// Offene Blätter und Dialoge
function offen() {
  const l = [];
  for (const d of document.querySelectorAll('[role="dialog"], dialog[open], .gross')) {
    if (chat(d) || !sichtbar(d)) continue;
    const t = d.getAttribute('aria-label') || d.querySelector('h1, h2, h3, h4, b, figcaption')?.textContent;
    if (t) l.push(`offen: ${kurz(t, 70)}`);
  }
  return [...new Set(l)].slice(0, 3);
}

// Rückfall aus der Seite für Bereiche ohne eigene Beschreibung
function ausSeite() {
  const teile = [], felder = ['#top-links', '#links', '#mmitte', '#rechts'].map((s) => document.querySelector(s)).filter((f) => f && sichtbar(f));
  const text = (el) => kurz(el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector('b')?.textContent || el.textContent, 50);
  for (const f of felder) {
    const ueb = [...f.querySelectorAll('h1, h2, h3, h4, .titelz')].filter(sichtbar).slice(0, 2).map(text);
    const reiter = [...f.querySelectorAll('.tab.on, [role="tab"][aria-selected="true"]')].filter(sichtbar).slice(0, 2).map((e) => `Reiter ${text(e)}`);
    const wahl = [...f.querySelectorAll('[aria-selected="true"]:not([role="tab"]), .aktiv, .gewaehlt, .on:not(.tab):not(b)')].filter((e) => sichtbar(e) && !chat(e)).slice(0, 2).map((e) => `gewählt ${text(e)}`);
    const werte = [...f.querySelectorAll('select, input[type="search"], input[type="text"], input:not([type])')].filter((e) => sichtbar(e) && e.value)
      .slice(0, 3).map((e) => `${kurz(e.title || e.placeholder || e.name || 'Feld', 30)}: ${kurz(e.tagName === 'SELECT' ? e.selectedOptions[0]?.textContent : e.value, 40)}`);
    teile.push(...ueb, ...reiter, ...wahl, ...werte);
  }
  return kurz([...new Set(teile.filter(Boolean))].join(', '), MAX_SEITE);
}

// Die Sicht für den aktiven Bereich, ein Satz für den Agenten
export function sicht() {
  const b = document.body.dataset.bereich, name = document.body.dataset.bereichName ?? (b && b[0].toUpperCase() + b.slice(1)), fn = ANSICHTEN.get(b);   // der Name kommt erst nach dem Aufbau des Bereichs
  let eigen = ''; if (fn) try { eigen = kurz(fn() ?? '', MAX_EIGEN); } catch (e) { console.warn('Sicht', b, e); }
  return [name && `Bereich ${name}`, eigen || ausSeite(), ...offen()].filter(Boolean).join('; ');
}

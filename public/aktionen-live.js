// gerade bauen“). Entwurf A „Leiste“ (Entwürfe und Wahl: docs/messungen/wunsch-1071/ im Baukasten): eine ruhige Leiste unten mit der letzten Aktion
// (wer · was · Ergebnis), aufklappbar zur Liste der letzten Aktionen; Karten zum Erlauben und Fragen mit einem Klick erscheinen direkt darüber.
// Quelle: werkzeuge/aktionen-dienst.mjs. Beim Laden die letzten Aktionen (GET …/letzte), dann alle 2 s eine kurze Frage nach dem Stand (GET …/stand);
// nur wenn sich etwas tut (neue Ereignisse, Karten, Aufträge, laufende Befehle), öffnet die Seite den Strom (GET …/live) und schließt ihn nach 30 s Ruhe
// (Vorlage 0.6.1: ein immer offener Strom ließ Chrome ohne Fenster nie „Netz ruhig“ erreichen, Bilder und Browser-Tests brachen nach 60 s ab).
// Dazu führt die Seite Aufträge der App aus (Ereignis „seite“, public/app-werkzeuge.js) und zeigt, was sich geändert hat: Bereich öffnen, die Zeile kurz
// markieren (zeigt aus dem Verzeichnis). Blendet der Bereich die Zeile gerade aus (andere Gruppe, Suche), macht zeigen(kennung) des Bereichs sie sichtbar;
// kann er das nicht, steht „Zeigen“ in der Leiste. Befehle zeigen ihre letzte Zeile und „Abbrechen“.
// Karten beantwortet nur dieses Fenster (fenster.js gibt jedem POST den Schlüssel des Fensters, F-149).
import { api, esc, post } from './gemeinsam.js';
import { sym } from './symbole.js';
import { offenerBereich, zeigeBereich } from './engine.js';
import { ausfuehren } from './app-werkzeuge.js';

const L = { aktionen: [], karten: new Map(), offen: false, alle: false };
const ID = 'ak-leiste';
const vor = (t) => { const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 5 ? 'jetzt' : s < 60 ? `vor ${s} s` : s < 3600 ? `vor ${Math.round(s / 60)} min` : s < 86400 ? `vor ${Math.round(s / 3600)} h` : `vor ${Math.round(s / 86400)} d`; };
const zeichen = (a) => (a.wer?.art === 'codex' ? 'X' : a.wer?.art === 'chat' ? 'A' : a.wer?.art === 'claude' ? 'C' : '·');
const gross = (t) => String(t ?? '').replace(/^./, (c) => c.toUpperCase());
function ergebnis(a) {
  if (a.status === 'fertig') return `<span class="ak-erg ak-ok">${sym('check')}fertig</span>`;
  if (a.status === 'laeuft') return `<span class="ak-erg ak-lauf">${sym('loader-circle')}läuft</span>`;
  if (a.status === 'wartet') return `<span class="ak-erg ak-wart">${sym('clock')}${a.imChat ? 'Karte im Chat' : 'wartet auf dich'}</span>`;
  if (a.status === 'abgelehnt') return `<span class="ak-erg">${sym('x')}abgelehnt</span>`;
  return `<span class="ak-erg ak-fehler" title="${esc(a.kurz)}">${sym('x')}${a.kurz ? `Fehler: ${esc(a.kurz.slice(0, 70))}` : 'Fehler'}</span>`;
}
const extra = (a) => (a.status === 'laeuft' && a.lauf ? `<button class="ak-klein" data-ak-stopp="${esc(a.lauf)}">Abbrechen</button>` : a.unsichtbar ? `<button class="ak-klein" data-ak-zeigen="${esc(a.id)}">Zeigen</button>` : '');
const reihe = (a) => `<div class="ak-z" data-ak="${esc(a.id)}"><span class="ak-mono" title="${esc(a.werName)}">${zeichen(a)}</span><span class="ak-t"><b>${esc(a.werName)}</b>&ensp;${esc(a.satz)}${a.status === 'laeuft' && a.fortschritt ? `<span class="ak-fort"> · ${esc(a.fortschritt.slice(0, 160))}</span>` : ''}</span><span class="ak-r">${ergebnis(a)}${extra(a)}<time data-t="${a.zeit}">${vor(a.zeit)}</time></span></div>`;

function leisteZeichnen() {
  let d = document.getElementById(ID);
  const sichtbar = L.aktionen.filter((a) => a.status !== 'ersetzt');
  if (!sichtbar.length) { d?.remove(); return; }
  if (!d) {
    d = document.createElement('div'); d.id = ID; d.className = 'ak-leiste';
    document.getElementById('seiten')?.before(d);
    d.addEventListener('click', (e) => {
      const stopp = e.target.closest('[data-ak-stopp]'); if (stopp) { stopp.disabled = true; post('/api/app/aktionen/abbrechen', { lauf: stopp.dataset.akStopp }).catch(() => { stopp.disabled = false; }); return; }
      const z = e.target.closest('[data-ak-zeigen]'); if (z) { const a = L.aktionen.find((x) => x.id === z.dataset.akZeigen); if (a?.zeigt) zeigen(a.zeigt, a, true).catch(() => {}); return; }
      if (e.target.closest('[data-ak-alle]')) { L.alle = !L.alle; leisteZeichnen(); return; }
      if (e.target.closest('.ak-auf, .ak-unten')) { L.offen = !L.offen; if (!L.offen) L.alle = false; leisteZeichnen(); }
    });
  }
  const letzte = sichtbar.at(-1), davor = sichtbar.slice(0, -1).reverse().slice(0, L.alle ? 30 : 4).reverse();
  d.classList.toggle('ak-offen', L.offen);
  d.innerHTML = (L.offen && davor.length ? `<div class="ak-liste${L.alle ? ' ak-alle-offen' : ''}">${davor.map(reihe).join('')}${sichtbar.length > 5 ? `<button class="ak-alle" data-ak-alle>${L.alle ? 'Weniger anzeigen' : 'Alle anzeigen'}${sym('chevron-right')}</button>` : ''}</div>` : '')
    + `<div class="ak-unten">${reihe(letzte).replace(/<\/div>$/, '')}<button class="ak-auf" title="${L.offen ? 'Verlauf zuklappen' : 'Letzte Aktionen zeigen'}">${sym(L.offen ? 'chevron-down' : 'chevron-right')}</button></div></div>`;
  kartenOrt();
}
const warteSeit = (t) => { const v = vor(t); return v === 'jetzt' ? 'wartet seit eben' : `wartet seit ${v.replace(/^vor /, '')}`; };
setInterval(() => { for (const t of document.querySelectorAll(`#${ID} time[data-t], #ak-karten time[data-t]`)) t.textContent = 'warte' in t.dataset ? warteSeit(Number(t.dataset.t)) : vor(Number(t.dataset.t)); }, 5000);

// ── Karten: Erlauben/Ablehnen oder eine Frage mit Antworten, ein Klick ──
function karteHtml(k) {
  const a = k.aktion ?? {}, frage = k.art === 'frage';
  const text = frage ? '' : a.stufe === 'fragt' ? 'Das löscht, veröffentlicht, sendet oder lädt etwas hoch. Erlaubst du es?' : 'Das ändert etwas in der Engine. Erlaubst du es?';
  const knoepfe = frage ? `${k.antworten.map((x) => `<button class="kn" data-k="${esc(k.id)}" data-antwort="${esc(x)}">${esc(x)}</button>`).join('')}<button class="kn ak-leise" data-k="${esc(k.id)}" data-nein>Ablehnen</button>`
    : `<button class="kn" data-k="${esc(k.id)}" data-nein>Ablehnen</button><button class="kn haupt" data-k="${esc(k.id)}" data-ja>Erlauben</button>`;
  return `<div class="ak-karte${frage ? ' ak-frage' : ''}" data-karte="${esc(k.id)}"><div class="ak-kk"><span class="ak-sym${a.stufe === 'fragt' ? ' ak-rot' : ''}">${sym(frage ? 'circle-help' : a.stufe === 'fragt' ? 'triangle-alert' : 'pencil')}</span>`
    + `<div><div class="ak-wer">${esc(a.werName)}${k.kopf ? ` · ${esc(k.kopf)}` : ''}</div><div class="ak-was">${esc(frage ? k.frage : gross(a.satz))}</div></div></div>`
    + (text ? `<div class="ak-txt">${esc(text)}</div>` : '') + `<div class="ak-knopf"><time data-t="${k.zeit}" data-warte>${warteSeit(k.zeit)}</time>${knoepfe}</div></div>`;
}
function kartenZeichnen() {
  let d = document.getElementById('ak-karten');
  if (!L.karten.size) { d?.remove(); return; }
  if (!d) {
    d = document.createElement('div'); d.id = 'ak-karten'; d.className = 'ak-karten'; document.body.append(d);
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-k]'); if (!b || b.disabled) return;
      for (const x of d.querySelectorAll(`[data-k="${CSS.escape(b.dataset.k)}"]`)) x.disabled = true;
      const o = { karte: b.dataset.k, ...('ja' in b.dataset ? { erlauben: true } : 'nein' in b.dataset ? { erlauben: false } : { antwort: b.dataset.antwort }) };
      try { await post('/api/app/aktionen/antwort', o); L.karten.delete(o.karte); kartenZeichnen(); } catch (x) { for (const y of d.querySelectorAll(`[data-k="${CSS.escape(b.dataset.k)}"]`)) y.disabled = false; console.warn(x); }
    });
  }
  const liste = [...L.karten.values()];
  d.innerHTML = karteHtml(liste[0]) + (liste.length > 1 ? `<div class="ak-weitere">${liste.length - 1} weitere ${liste.length === 2 ? 'Karte wartet' : 'Karten warten'}</div>` : '');
  kartenOrt();
}
function kartenOrt() {
  const d = document.getElementById('ak-karten'); if (!d) return;
  const unten = document.getElementById(ID) ?? document.getElementById('seiten');
  d.style.bottom = `${Math.max(16, innerHeight - (unten?.getBoundingClientRect().top ?? innerHeight) + 8)}px`;
}
addEventListener('resize', kartenOrt);

// ── Was sich geändert hat: Bereich öffnen, Zeile kurz markieren. Nicht, während der Nutzer gerade in ein Feld der Mitte tippt. ──
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const finde = (k) => [...document.querySelectorAll('#mitte [data-id], #mitte [data-b], #mitte [data-wert]')].find((x) => Object.values(x.dataset).includes(k));
async function suche(k, ms) { for (const bis = Date.now() + ms; Date.now() < bis; await warte(80)) { const el = finde(k); if (el) return el; } return finde(k); }
// a: der Eintrag der Leiste (für „Zeigen“, wenn die Zeile nicht sichtbar wird); geklickt: der Nutzer hat „Zeigen“ angetippt (auch während er tippt)
async function zeigen(z, a = null, geklickt = false) {
  const tippt = document.activeElement?.matches?.('input, textarea, [contenteditable="true"]') && document.activeElement.closest('#mitte') && !document.activeElement.closest('.agk');
  if (!z?.bereich || (tippt && !geklickt)) return;
  const offen = offenerBereich();
  // Den offenen Aufbau aktualisieren, ohne Zoom, Auswahl und Werkzeug durch einen Bereichswechsel zurückzusetzen.
  const direkt = z.markiere && offen?.id === z.bereich && offen.modul.aktualisieren;
  if (direkt) await direkt(z.markiere);
  else await zeigeBereich(z.bereich);
  if (!z.markiere) return;
  let el = await suche(z.markiere, 600);
  // ausgeblendet (andere Gruppe, Suche, eigene Ansicht wie „Alle Kurse“): der Bereich macht sie selbst sichtbar, wenn er zeigen(kennung) kennt
  if (!el && !direkt) { try { await offenerBereich()?.modul?.zeigen?.(z.markiere); } catch (x) { console.warn(x); } el = await suche(z.markiere, 2000); }
  if (a) { a.unsichtbar = !el; leisteZeichnen(); }
  if (el) { el.scrollIntoView({ block: 'nearest' }); el.classList.add('ak-neu'); setTimeout(() => el.classList.remove('ak-neu'), 2600); }
}

// ── Strom: nur offen, solange sich etwas tut ──
const TAKT = 2000, RUHE = 30000;   // Frage nach dem Stand (der Dienst zählt ein Fenster 6 s lang als offen) und Ruhe, nach der der Strom schließt (Wahl)
let q = null, n = -1, zuletzt = 0;
function nehmen(a) {
  const i = L.aktionen.findIndex((x) => x.id === a.id);
  if (i >= 0) L.aktionen[i] = { ...a, ...(L.aktionen[i].unsichtbar !== undefined && a.zeigt ? { unsichtbar: L.aktionen[i].unsichtbar } : {}) }; else L.aktionen.push(a);
  if (L.aktionen.length > 60) L.aktionen = L.aktionen.slice(-60);
}
function verbinden() {
  if (q) return;
  q = new EventSource('/api/app/aktionen/live?fenster=1'); zuletzt = Date.now();
  q.onmessage = async (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    zuletzt = Date.now(); if (Number.isInteger(m.n)) n = m.n;
    if (m.typ === 'anfang') {
      // was seit der letzten Frage geschah (Strom war zu): die neueste fertige Aktion mit zeigt der letzten 10 s zeigen
      const neu = (m.letzte ?? []).filter((a) => !L.aktionen.some((x) => x.id === a.id) && a.zeigt && a.status === 'fertig' && Date.now() - a.zeit < 10000).at(-1);
      L.aktionen = m.letzte ?? []; L.karten = new Map((m.karten ?? []).map((k) => [k.id, k])); leisteZeichnen(); kartenZeichnen();
      if (neu) zeigen(neu.zeigt, L.aktionen.find((x) => x.id === neu.id)).catch(() => {});
      return;
    }
    if (m.typ === 'aktion') { nehmen(m.aktion); leisteZeichnen(); return; }
    if (m.typ === 'ende') { nehmen(m.aktion); leisteZeichnen(); if (m.aktion.zeigt) zeigen(m.aktion.zeigt, L.aktionen.find((x) => x.id === m.aktion.id)).catch(() => {}); return; }
    if (m.typ === 'zeile') { const a = L.aktionen.find((x) => x.id === m.id); if (a) { a.fortschritt = m.text; a.lauf = m.lauf; leisteZeichnen(); } return; }
    if (m.typ === 'wer') { for (const a of L.aktionen) if (a.werSchluessel === m.schluessel) a.werName = m.name; leisteZeichnen(); kartenZeichnen(); return; }
    if (m.typ === 'karte') { L.karten.set(m.karte.id, m.karte); kartenZeichnen(); return; }
    if (m.typ === 'karte-weg') { L.karten.delete(m.id); kartenZeichnen(); return; }
    if (m.typ === 'seite') {   // Auftrag eines Agenten von außen an die offene App
      const r = await ausfuehren(m.name, m.args ?? {});
      post('/api/app/aktionen/ergebnis', { nr: m.nr, ergebnis: r }).catch(() => {});
    }
  };
}
const trennen = () => { q?.close(); q = null; };
async function standFragen() {
  let d; try { d = await (await fetch('/api/app/aktionen/stand?fenster=1', { cache: 'no-store' })).json(); } catch { return; }
  const tutSich = d.karten > 0 || d.auftraege > 0 || d.laeufe > 0;
  if (!q && (d.n !== n || tutSich)) verbinden();
  else if (q && !tutSich && Date.now() - zuletzt > RUHE) trennen();
}
// Für Prüfungen, die Anfragen oder Neuladen zählen:?leiste=aus in der Adresse oder window.engineLeisteAus = true vor dem Laden.
// Dann fragt die Seite gar nichts (keine Spuren), Werkzeuge der App gehen in diesem Fenster nicht.
const AUS = new URLSearchParams(location.search).get('leiste') === 'aus' || window.engineLeisteAus === true;
if (!AUS) (async () => {
  try { const d = await api('/api/app/aktionen/letzte?zahl=30'); L.aktionen = d.aktionen ?? []; L.karten = new Map((d.karten ?? []).map((k) => [k.id, k])); n = d.n ?? -1; leisteZeichnen(); kartenZeichnen(); } catch { /* Dienst startet gerade */ }
  standFragen(); setInterval(standFragen, TAKT);
})();
if (!AUS) addEventListener('pagehide', trennen);
export const aktionenLive = { zustand: () => ({ aktionen: L.aktionen.length, karten: L.karten.size, strom: !!q, bereich: offenerBereich()?.id ?? null }) };

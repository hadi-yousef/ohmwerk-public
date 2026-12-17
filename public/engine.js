// Kopfleiste (Titel, Suche, Knöpfe), drei Felder (links Liste, Mitte, rechts Einzelheiten), unten Statuspunkte, Bereiche als Pillen, Lage rechts.
// Die Bereiche stehen in engine.json ({ id, name, symbol, taste }). Jeder Bereich ist ein Modul in bereiche/<id>.js mit
// { titel, layout: { links, rechts }, aktivieren(ctx), deaktivieren(), kopf({ links, rechts }), sicht() }.
// Die Mac-App ruft window.engineBereich(n) und window.engineZiehen(x, y) und wartet für Bilder auf window.engineBereit (referenz/04-mac-huelle.md);
// sie meldet sich als window.webkit.messageHandlers.engine. Alte Namen versteht public/uebergang.js (bis zum nächsten App-Bau, im Produkt leer).
import { api, esc, tastenName, toast } from './gemeinsam.js';
import { sym } from './symbole.js';
import { agentStart } from './agent-chat.js';
import { sicht, sichtAnmelden } from './sicht.js';
import { spaltenGriff } from './ke/spalten-ziehen.js';

export let BEREICHE = [];
const ID = (s) => document.getElementById(s);
await import('./uebergang.js').catch(() => {});   // Übergang: alte Namen der Brücke (setzt engineHuelleAlt bei einer alten App)
const imApp = !!window.webkit?.messageHandlers?.engine || !!window.engineHuelleAlt;
if (imApp) document.documentElement.classList.add('in-app');
if (new URLSearchParams(location.search).has('vorschau')) document.documentElement.classList.add('vorschau');

const FELDER = 'engine:felder';
export const felder = { links: true, rechts: true };
try { Object.assign(felder, JSON.parse(localStorage.getItem(FELDER) ?? '{}')); } catch { /* */ }
function felderSetzen(o) { Object.assign(felder, o); try { localStorage.setItem(FELDER, JSON.stringify(felder)); } catch { /* */ } if (aktiv) { layout(aktiv); kopfBauen(); } }

let engine = null, aktiv = null, aktivId = null, zaehler = 0; const module = new Map();
export const ctx = {
  links: ID('links'), mitte: ID('mmitte'), rechts: ID('rechts'), top: ID('top-links'), topRechts: ID('top-rechts'),
  bereich: (id, o) => zeigeBereich(id, o), toast, pop: popZeigen, engine: () => engine,
};

export { toast };   // liegt in gemeinsam.js (der Agent-Chat braucht ihn auch)
// Geteilter Zustand für den Agent-Chat (App-Werkzeuge zustand_lesen und zustand_setzen, public/app-werkzeuge.js): der offene Bereich
export const offenerBereich = () => (aktiv ? { id: aktivId, modul: aktiv } : null);

async function modul(b) { if (!module.has(b.id)) module.set(b.id, (await import(`./bereiche/${b.id}.js`)).default); return module.get(b.id); }
export async function zeigeBereich(id, o = {}) {
  const b = BEREICHE.find((x) => x.id === id) ?? BEREICHE[0], mein = ++zaehler;
  let v; try { v = await modul(b); } catch (e) { ID('mmitte').innerHTML = `<div class="fehlerbox"><b>Bereich „${esc(b.name)}“ lädt nicht</b>${esc(e.message)}</div>`; console.error(e); return; }
  if (mein !== zaehler) return;
  if (aktiv?.deaktivieren) { try { aktiv.deaktivieren(); } catch (e) { console.warn(e); } }
  for (const f of ['links', 'rechts', 'mmitte']) { ID(f).replaceChildren(); ID(f).onclick = null; ID(f).className = 'feld'; }
  document.querySelector('.pop')?.remove();
  aktiv = v; aktivId = b.id; document.body.dataset.bereich = b.id; document.body.dataset.bereichName = b.name;
  // Ein Bereich ohne eigene sicht() löscht diese Anmeldung nicht.
  if (v.sicht) sichtAnmelden(b.id, () => v.sicht());
  const u = new URL(location.href); u.searchParams.set('bereich', b.id); history.replaceState(null, '', u);
  try { localStorage.setItem('engine:bereich', b.id); } catch { /* */ }
  layout(v); kopfBauen(); seitenBauen();
  await v.aktivieren({ ...ctx, ...o });
}
function layout(v) {
  const l = v.layout ?? { links: true, rechts: true }, m = ID('mitte');
  m.classList.toggle('ohne-links', !(l.links && felder.links));
  m.classList.toggle('ohne-rechts', !(l.rechts && felder.rechts));
  spaltenGriff();   // Griffe an die Innenkanten, gemerkte Breite des Bereichs holen (Doppelklick: Standardbreite)
}

// ── Kopfleiste: links Titel (und Suche) des Bereichs, rechts Feld-Knöpfe, dann die Knöpfe des Bereichs (höchstens ein Hauptknopf) ──
function kopfBauen() {
  const v = aktiv; if (!v) return;
  const links = ID('top-links'), rechts = ID('top-rechts'), b = BEREICHE.find((x) => x.id === aktivId), lay = v.layout ?? {};
  links.innerHTML = `<span class="titelz">${esc(v.titel ?? b.name)}</span>`;
  const r = `${lay.links ? `<button class="ico${felder.links ? ' on' : ''}" id="f-links" title="Linkes Feld ein/aus">${sym('panel-left')}</button>` : ''}`
    + `${lay.rechts ? `<button class="ico${felder.rechts ? ' on' : ''}" id="f-rechts" title="Rechtes Feld ein/aus">${sym('panel-right')}</button>` : ''}`;
  rechts.innerHTML = r ? `${r}<span class="trenn"></span>` : '';
  rechts.querySelector('#f-links')?.addEventListener('click', () => felderSetzen({ links: !felder.links }));
  rechts.querySelector('#f-rechts')?.addEventListener('click', () => felderSetzen({ rechts: !felder.rechts }));
  if (v.kopf) v.kopf({ links, rechts });
  if (rechts.lastElementChild?.classList.contains('trenn')) rechts.lastElementChild.remove();   // kein Trennstrich ohne Knopf dahinter
}

// ── Unten: Bereiche als Pillen (Symbol und Name, Taste im Hinweis), Zähler am Bereich Agenten ──
function seitenBauen() {
  ID('pages').innerHTML = BEREICHE.map((b) => `<button class="pg${b.id === aktivId ? ' on' : ''}" data-b="${b.id}" title="${esc(b.name)}${b.taste ? ` (${tastenName(b.taste)})` : ''}">${sym(b.symbol)}<span class="pg-t">${esc(b.name)}</span>${b.id === 'agenten' ? '<span class="pg-zahl" id="pg-agzahl" hidden></span>' : ''}</button>`).join('');
  ID('pages').onclick = (e) => { const k = e.target.closest('.pg'); if (k) zeigeBereich(k.dataset.b); };
  statusBauen();
}

// ── Statuszeile: Punkte links (grün ok, orange wartet, rot Fehler, grau aus), Lage rechts; ein Klick öffnet die Einzelheiten ──
// Den Punkt „Werkstatt“ gibt es nur, wenn die Engine den Baustein „Werkstatt live“ nutzt (es gibt Stände von werkzeuge/stand.mjs).
let lage = { server: null, ki: null, werkstatt: 0, staende: 0, agenten: { braucht: 0, arbeitet: 0, fehler: 0 } };
const PUNKT = { ok: '', warte: 'w', fehler: 'r', aus: 'g' };
function statusBauen() {
  const a = lage.agenten, L = [
    { id: 'server', name: 'Server', z: lage.server === null ? 'aus' : lage.server ? 'ok' : 'fehler' },
    { id: 'ki', name: 'Claude', z: lage.ki === null ? 'aus' : lage.ki ? 'ok' : 'fehler' },
    ...(lage.staende ? [{ id: 'werkstatt', name: 'Werkstatt', z: lage.werkstatt ? 'warte' : 'ok' }] : []),
    { id: 'agenten', name: 'Agenten', z: a.fehler ? 'fehler' : a.braucht ? 'warte' : 'ok' },
  ];
  ID('st-l').innerHTML = L.map((l) => `<button data-p="${l.id}" title="${esc(l.name)}"><i class="${PUNKT[l.z]}"></i><span>${esc(l.name)}</span></button>`).join('');
  const text = a.braucht ? `${a.braucht} ${a.braucht === 1 ? 'Agent braucht' : 'Agenten brauchen'} dich` : a.arbeitet ? `${a.arbeitet} ${a.arbeitet === 1 ? 'Agent arbeitet' : 'Agenten arbeiten'}` : lage.werkstatt ? `${lage.werkstatt} ${lage.werkstatt === 1 ? 'Arbeit läuft' : 'Arbeiten laufen'}` : 'Alles ruhig';
  ID('st-r').innerHTML = `<button data-p="lage">${esc(text)}</button><button class="ico" data-p="lage" title="Einzelheiten">${sym('cpu')}</button>`;
  const z = ID('pg-agzahl'); if (z) { z.hidden = !a.braucht; z.textContent = a.braucht; }
}
async function statusHolen() {
  try {
    const [w, a, k] = await Promise.all([api('/api/app/werkstatt').catch(() => ({ staende: [] })), api('/api/app/agenten?zahl=1').catch(() => ({})), api('/api/app/agent').catch(() => ({}))]);
    lage = { server: true, ki: k.verfuegbar ?? null, motoren: k.motoren ?? null, werkstatt: w.staende.filter((s) => s.laeuft).length, staende: w.staende.length, agenten: { braucht: a.braucht ?? 0, arbeitet: a.arbeitet ?? 0, fehler: a.fehler ?? 0 } };
  } catch { lage = { ...lage, server: false }; }
  statusBauen();
}
let popId = null;
export function popZeigen(knopf, titel, zeilen, { rechts = false } = {}) {
  document.querySelector('.pop')?.remove();
  if (popId === titel) { popId = null; return; }
  const p = document.createElement('div'); p.className = 'pop';
  p.innerHTML = `<h3>${esc(titel)}</h3>` + zeilen.map(([a, b, lang]) => `<div class="zl${lang ? ' lang' : ''}"><span>${esc(a)}</span><span>${esc(b)}</span></div>`).join('');
  (rechts ? ID('st-r') : ID('st-l')).append(p); popId = titel;
}
document.addEventListener('click', (e) => {
  // Einzelheiten › „Einstellungen …“: öffnet Assets › Einstellungen
  if (e.target.closest('.pop [data-einst]')) { document.querySelector('.pop')?.remove(); popId = null; zeigeBereich(BEREICHE.some((x) => x.id === 'assets') ? 'assets' : aktivId, { seite: 'einstellungen' }); return; }
  if (e.target.closest('.pop')) return;
  const b = e.target.closest('#st-l button, #st-r button');
  if (!b) { if (!e.target.closest('.pop')) { document.querySelector('.pop')?.remove(); popId = null; } return; }
  const p = b.dataset.p, a = lage.agenten;
  const zeilen = {
    server: [['Engine', engine?.name ?? ''], ['Stand', lage.server ? 'antwortet' : 'antwortet nicht']],
    ki: [['Claude Code', lage.motoren ? (lage.motoren.claude ? 'eingerichtet' : 'fehlt') : lage.ki === false ? 'fehlt' : 'unbekannt'], ['Codex', lage.motoren?.codex ? 'eingerichtet' : 'fehlt'], ['Wofür', 'Agent-Chat (Knopf „Agent“ rechts unten)', true]],
    werkstatt: [['Arbeiten gerade', String(lage.werkstatt)], ['Melden', 'node werkzeuge/stand.mjs <kennung> "Text"', true]],
    agenten: [['Brauchen dich', String(a.braucht)], ['Arbeiten', String(a.arbeitet)], ['Abgebrochen', String(a.fehler)]],
    lage: [['Agenten', `${a.arbeitet} arbeiten, ${a.braucht} brauchen dich`], ...(lage.staende ? [['Werkstatt', `${lage.werkstatt} Arbeiten laufen`]] : [])],
  }[p] ?? [];
  popZeigen(b, b.title || b.textContent, zeilen, { rechts: p === 'lage' });
  if (p === 'lage' && BEREICHE.some((x) => x.id === 'assets')) document.querySelector('.pop')?.insertAdjacentHTML('beforeend', '<div class="akt"><button class="kn" data-einst>Einstellungen …</button></div>');
});

// ── Tastatur, Mac-App ──
document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && /^[1-9]$/.test(e.key)) { const b = BEREICHE.find((x) => x.taste === +e.key); if (b) { e.preventDefault(); zeigeBereich(b.id); } } });
document.addEventListener('click', (e) => { if (e.target.matches?.('button')) e.target.blur?.(); }, true);
window.engineBereich = (n) => { const b = BEREICHE.find((x) => x.taste === n) ?? BEREICHE[n - 1]; if (b) zeigeBereich(b.id); };
window.engineZiehen = (x, y) => { const el = document.elementFromPoint(x, y); if (!el || !el.closest('#top')) return false; return !el.closest('button, input, a, label, select, textarea, .chipk, .seg'); };
window.engineSicht = sicht;   // was der Agent sieht, als Satz (sicht.js)
// Knopf „Groß“ im schwebenden Chat: Bereich Agenten, dort sitzt der Chat angedockt in der rechten Spalte
document.addEventListener('engine-agent-gross', (e) => { if (BEREICHE.some((b) => b.id === 'agenten')) zeigeBereich('agenten', { gespraech: e.detail?.gespraech }); });

// ── Start ──
async function start() {
  try { engine = await api('/api/engine'); } catch (e) { document.body.insertAdjacentHTML('beforeend', `<div class="fehlerbox"><b>Keine Verbindung zur Engine</b>${esc(e.message)}</div>`); return; }
  document.title = engine.name ?? 'Engine';
  if (engine.nutzer) document.documentElement.dataset.nutzer = engine.nutzer;   // Anrede für Texte der Seite (public/nutzer.js)
  BEREICHE = (engine.bereiche ?? []).map((b, i) => ({ ...b, taste: b.taste ?? i + 1 }));
  await statusHolen(); setInterval(() => { if (!document.hidden) statusHolen(); }, 4000);
  const q = new URLSearchParams(location.search);
  let gemerkt = null; try { gemerkt = localStorage.getItem('engine:bereich'); } catch { /* */ }
  await zeigeBereich(q.get('bereich') ?? gemerkt ?? BEREICHE[0]?.id);
  await agentStart().catch((e) => console.warn('Agent', e));
  import('./aktionen-live.js').catch((e) => console.warn('Werkzeuge live', e));   // Werkzeuge der Agenten live im Fenster (Vorlage 0.6.0)
  window.engineBereit = true;
  window.dispatchEvent(new Event('engine-bereit'));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) statusHolen(); });
start();

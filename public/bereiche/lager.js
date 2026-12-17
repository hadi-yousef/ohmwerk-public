// Bereich „Aufbauten“ (⌘2, Kennung lager): alle Aufbauten von Ohmwerk an einem Ort wiederfinden. Vorher stand hier das Lager der
// Vorlage mit Kursen und Notizbüchern, und das Feldbuch führte dieselben Aufbauten ein zweites Mal nach Projekt. Jetzt eine Liste:
//   links   Sammlung (Alle, In Arbeit, Ruhend, Fertig, Beispiele) und Projekte (aus dem Stand des Aufbaus)
//   Mitte   Liste oder Raster mit Vorschaubildern; die Werkbank malt sie selbst nach jeder Änderung (bild.png im Ordner des Aufbaus)
//   rechts  Einzelheiten: Öffnen in der Werkbank, Doku, im Finder zeigen, Einordnen, Stand mit Haken
// Suche über Titel, Projekt, Nummer, Bauteile, Pins und Leitungen (GET /api/app/ohm/feldbuch?suche=…, werkzeuge/ohm/feldbuch.mjs).
// Daten: GET /api/app/lager (werkzeuge/bestand.mjs, ein Ordner je Eintrag mit eintrag.json), dazu der Stand der Aufbauten. Nichts wird gelöscht oder umbenannt.
import { api, post, esc, dateiManager } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { menueAuf } from '../kontextmenue.js';
import { felder, BEREICHE } from '../engine.js';

const KEY = 'engine:lager';
const st = { gruppe: 'alle', ansicht: 'liste', suche: '', auswahl: null };
try { const g = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (typeof g.gruppe === 'string' && !/^(lernen|aufbauten|buch:|notizen)/.test(g.gruppe)) st.gruppe = g.gruppe; if (g.ansicht === 'raster') st.ansicht = 'raster'; } catch { /* privates Fenster */ }
const sichern = () => { try { localStorage.setItem(KEY, JSON.stringify({ gruppe: st.gruppe, ansicht: st.ansicht })); } catch { /* privates Fenster */ } };
const GRUPPEN = [['alle', 'Alle', 'layers'], ['arbeit', 'In Arbeit', 'clock'], ['ruhend', 'Ruhend', 'circle-pause'], ['fertig', 'Fertig', 'circle-check']];
const EINORDNEN = [['arbeit', 'In Arbeit'], ['ruhend', 'Ruhend'], ['fertig', 'Fertig']];
const STUFEN = { plan: 'Plan', steckbrett: 'Steckbrett', lochraster: 'Lochraster', platine: 'Platine', gehaeuse: 'Gehäuse', fertig: 'Fertig' };
let c = null, items = [], stand = new Map(), treffer = null, takt = null, signatur = '', sucheNr = 0, verzug = null;
// Bildvorschau ?tab=<gruppe>[,<aufbau>] (für Bilder ohne Bildschirm): einmal lesen und aus der Adresse nehmen, beim ersten Öffnen verbrauchen
const PTAB = (() => { const u = new URL(location.href), t = u.searchParams.get('tab'); if (t === null) return []; u.searchParams.delete('tab'); history.replaceState(null, '', u); return t.split(',').filter(Boolean); })();

const projektVon = (x) => stand.get(x.id)?.projekt || '';
const passt = (x) => {
  const g = st.gruppe;
  if (g === 'beispiele' ? !x.beispiel : g.startsWith('projekt:') ? projektVon(x) !== g.slice(8) : g !== 'alle' && x.gruppe !== g) return false;
  if (!st.suche.trim()) return true;
  const q = st.suche.trim().toLowerCase();
  return treffer?.has(x.id) || `${x.titel} ${x.id} ${projektVon(x)}`.toLowerCase().includes(q);
};
const ja = (x) => x.schritte.filter((s) => s.ok).length;
const wann = (iso) => {
  const t = typeof iso === 'number' ? iso : Date.parse(iso ?? ''); if (!Number.isFinite(t)) return '';
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'gerade'; if (min < 60) return `vor ${min} min`; if (min < 24 * 60) return `vor ${Math.round(min / 60)} h`;
  return new Date(t).toLocaleDateString('de-AT', { day: 'numeric', month: 'numeric', year: '2-digit' });
};
const zahlen = (x) => { const s = stand.get(x.id); return s ? `${s.teile} ${s.teile === 1 ? 'Bauteil' : 'Bauteile'} · ${s.leitungen} ${s.leitungen === 1 ? 'Leitung' : 'Leitungen'}` : [x.zahl, x.einheit].filter((v) => v !== undefined && v !== null && v !== '').join(' '); };
const unterzeile = (x) => { const s = stand.get(x.id); return [s?.projekt, s?.nr].filter(Boolean).join(' · ') || (x.beispiel ? 'Beispiel' : x.art && x.art !== 'Aufbau' ? x.art : ''); };
const bild = (x) => (x.bild ? `<img alt="" loading="lazy" src="${esc(x.bild)}${x.bildStand ? `?v=${esc(x.bildStand)}` : ''}">` : `<span class="ow-ohne-bild">${sym('circuit-board')}</span>`);
const dokuBereich = () => (BEREICHE.some((b) => b.id === 'doku') ? 'doku' : BEREICHE.some((b) => b.id === 'feldbuch') ? 'feldbuch' : null);

function seite() {
  const n = (f) => items.filter(f).length, b = n((x) => x.beispiel), projekte = new Map();
  for (const x of items) { const p = projektVon(x); if (p) projekte.set(p, (projekte.get(p) ?? 0) + 1); }
  if ((st.gruppe === 'beispiele' && !b) || (st.gruppe.startsWith('projekt:') && !projekte.has(st.gruppe.slice(8)))) st.gruppe = 'alle';
  const li = (id, name, zahl, ic) => `<button class="li${st.gruppe === id ? ' on' : ''}" data-g="${esc(id)}">${ic ? sym(ic) : ''}<span class="nm">${esc(name)}</span><span class="n">${zahl}</span></button>`;
  const rolle = c.links.querySelector('.rolle')?.scrollTop ?? 0;
  c.links.innerHTML = `<div class="rolle ow-sammlung"><div class="bh">Sammlung</div>${GRUPPEN.map(([id, name, ic]) => li(id, name, id === 'alle' ? items.length : n((x) => x.gruppe === id), ic)).join('')}${b ? li('beispiele', 'Beispiele', b, 'book-open') : ''}
    ${projekte.size ? `<div class="bh">Projekte</div>${[...projekte].sort((p, q) => p[0].localeCompare(q[0], 'de')).map(([p, z]) => li(`projekt:${p}`, p, z, 'folder')).join('')}` : ''}</div>`;
  c.links.querySelector('.rolle').scrollTop = rolle;
  c.links.onclick = (e) => { const k = e.target.closest('.li[data-g]'); if (!k || k.dataset.g === st.gruppe) return; st.gruppe = k.dataset.g; sichern(); seite(); mitte(); };
}

function kopfTitel() {
  const g = st.gruppe, z = items.filter(passt).length;
  const name = g.startsWith('projekt:') ? g.slice(8) : g === 'beispiele' ? 'Beispiele' : GRUPPEN.find(([id]) => id === g)?.[1] ?? 'Alle';
  return `<b>${esc(name)}</b><span>${z} ${z === 1 ? 'Aufbau' : 'Aufbauten'}${st.suche.trim() ? ` zu „${esc(st.suche.trim())}“` : ', zuletzt bearbeitet zuerst'}</span>`;
}
function standPunkte(x) {
  const l = x.schritte; if (!l.length) return '<span></span>';
  return `<div class="st7" title="${l.map((s) => `${s.name}: ${s.ok ? 'ja' : 'offen'}`).join(', ')}">${l.map((s) => `<i class="${s.ok ? 'j' : ''}"></i>`).join('')}</div>`;
}
const zeile = (x) => `<button class="lf ow-af${x.id === st.auswahl ? ' on' : ''}" data-id="${esc(x.id)}"><span class="th">${bild(x)}</span>
  <span class="ow-af-titel"><b title="${esc(x.titel)}">${esc(x.titel)}</b><small>${esc(unterzeile(x) || zahlen(x))}</small></span>
  <span class="ow-af-stufe">${esc(STUFEN[stand.get(x.id)?.stufe] ?? '')}</span><span class="re ow-af-zahl">${esc(zahlen(x))}</span>${standPunkte(x)}<span class="re ow-af-wann">${esc(wann(x.geaendert))}</span></button>`;
const karte = (x) => `<button class="gk ow-ak${x.id === st.auswahl ? ' on' : ''}" data-id="${esc(x.id)}"><span class="bild">${bild(x)}</span><span class="tx"><b>${esc(x.titel)}</b><span class="u">${esc([unterzeile(x), zahlen(x)].filter(Boolean).join(' · '))}</span></span></button>`;

function mitte() {
  const liste = items.filter(passt), alt = c.mitte.querySelector('#l-rolle')?.scrollTop ?? 0;
  c.mitte.innerHTML = `<div class="kopfzeile-l">${kopfTitel()}</div>${st.ansicht === 'liste' && liste.length ? '<div class="tk2 ow-af-kopf"><span></span><span>Aufbau</span><span>Stufe</span><span class="re">Umfang</span><span>Stand</span><span class="re">Geändert</span></div>' : ''}
    <div class="rolle" id="l-rolle">${liste.length ? (st.ansicht === 'raster' ? `<div class="gitter ow-gitter">${liste.map(karte).join('')}</div>` : `<div class="liste-film">${liste.map(zeile).join('')}</div>`)
      : `<div class="leerzustand">${sym('circuit-board')}<b>${items.length ? 'Nichts gefunden' : 'Noch kein Aufbau'}</b><p>${st.suche.trim() ? `Zu „${esc(st.suche.trim())}“ passt in dieser Gruppe kein Aufbau, auch kein Bauteil, Pin oder Draht.` : items.length ? 'In dieser Gruppe liegt noch nichts.' : '„Neu“ legt den ersten Aufbau an und öffnet ihn in der Werkbank.'}</p></div>`}</div>`;
  const rolle = c.mitte.querySelector('#l-rolle'); rolle.scrollTop = alt;
  rolle.onclick = (e) => { const k = e.target.closest('[data-id]'); if (k) waehlen(k.dataset.id); };
  rolle.ondblclick = (e) => { const k = e.target.closest('[data-id]'); if (k) oeffnen(k.dataset.id); };
  rolle.oncontextmenu = (e) => {
    const k = e.target.closest('[data-id]'); if (!k) return; e.preventDefault(); waehlen(k.dataset.id);
    const d = dokuBereich(), id = k.dataset.id;
    menueAuf(e.clientX, e.clientY, [{ text: 'In der Werkbank öffnen', icon: 'circuit-board', tun: () => oeffnen(id) }, ...(d ? [{ text: 'Doku', icon: 'book-open', tun: () => c.bereich(d, { aufbau: id }) }] : []),
      { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => finder(id) }]);
  };
  if (!st.auswahl || !liste.some((x) => x.id === st.auswahl)) st.auswahl = liste[0]?.id ?? null;
  waehlen(st.auswahl);
}

function waehlen(id) {
  st.auswahl = id;
  c.mitte.querySelectorAll('[data-id]').forEach((k) => k.classList.toggle('on', k.dataset.id === id));
  const x = items.find((i) => i.id === id), r = c.rechts; if (!x) { r.innerHTML = ''; return; }
  const s = stand.get(x.id), l = x.schritte, d = dokuBereich();
  const naechstes = s?.naechstes || s?.schritt;
  r.innerHTML = `<div class="det ow-af-det"><div class="vorschau-gross">${bild(x)}</div><div class="in"><h3>${esc(x.titel)}</h3><div class="mt">${esc([unterzeile(x), zahlen(x)].filter(Boolean).join(' · '))}</div>
    ${s?.stufe ? `<div class="ow-af-stufe-gross">${sym('flag')}<span>Stufe <b>${esc(STUFEN[s.stufe] ?? s.stufe)}</b></span></div>` : ''}
    ${naechstes ? `<div class="kasten"><b>Als Nächstes</b><br>${esc(naechstes)}</div>` : x.beschreibung ? `<div class="kasten">${esc(x.beschreibung)}</div>` : ''}
    <div class="akt"><button class="kn haupt" id="l-oeffnen">${sym('circuit-board')}Öffnen</button>${d ? `<button class="kn" id="l-doku">${sym('book-open')}Doku</button>` : ''}<button class="kn" id="l-finder">${sym('folder')}Im ${dateiManager}</button></div></div>
    ${x.beispiel ? '' : `<div class="dh">Einordnen</div><div class="seg ow-einordnen" role="group" aria-label="Einordnen">${EINORDNEN.map(([g, n]) => `<b data-gruppe="${g}" class="${x.gruppe === g ? 'on' : ''}" role="button" tabindex="0">${n}</b>`).join('')}</div>`}
    ${l.length ? `<div class="dh">Stand<span>${ja(x)} von ${l.length}</span></div><div class="stufen">${l.map((t) => `<div class="stufe ${t.ok ? 'ok' : ''}"><i class="m">${t.ok ? sym('check') : ''}</i><span>${esc(t.name)}</span><span class="w">${esc(t.wert)}</span></div>`).join('')}</div>` : ''}</div>`;
  r.querySelector('#l-oeffnen').onclick = () => oeffnen(x.id);
  r.querySelector('#l-doku')?.addEventListener('click', () => c.bereich(d, { aufbau: x.id }));
  r.querySelector('#l-finder').onclick = () => finder(x.id);
  const seg = r.querySelector('.ow-einordnen');
  if (seg) {
    const setzen = async (g) => { if (!g || g === x.gruppe) return; try { await post(`/api/app/ohm/aufbau/${encodeURIComponent(x.id)}/gruppe`, { gruppe: g }); x.gruppe = g; c.toast(`„${x.titel}“ liegt jetzt unter ${EINORDNEN.find(([k]) => k === g)[1]}.`); await laden(true); } catch (e) { c.toast(e.message, 4000); } };
    seg.onclick = (e) => setzen(e.target.closest('[data-gruppe]')?.dataset.gruppe);
    seg.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setzen(e.target.closest('[data-gruppe]')?.dataset.gruppe); } };
  }
}
function oeffnen(id) {
  const x = items.find((i) => i.id === id);
  if (!x || x.art === 'Aufbau' || x.beispiel) { c.bereich('werkbank', { aufbau: id }); return; }
  post(`/api/app/lager/${encodeURIComponent(id)}/oeffnen`).then((d) => { if (d.art === 'ordner') c.toast(`Der Eintrag hat keine Hauptdatei. Der ${dateiManager} zeigt seinen Ordner.`, 4000); }, (e) => c.toast(e.message, 4000));
}
function finder(id) { post(`/api/app/lager/${encodeURIComponent(id)}/finder`).catch((e) => c.toast(e.message === 'nicht gefunden' ? 'Den Aufbau gibt es nicht mehr.' : e.message, 4000)); }

// Lager und Stand neu lesen, wenn sich etwas geändert hat (Agenten arbeiten mit); Auswahl und Bildlauf bleiben
async function laden(immer = false) {
  const nr = ++sucheNr, q = st.suche.trim();
  let l, s;
  try { [l, s] = await Promise.all([api('/api/app/lager'), api(`/api/app/ohm/feldbuch?suche=${encodeURIComponent(q)}`).catch(() => null)]); }
  catch (e) { if (c && immer) c.mitte.innerHTML = `<div class="fehlerbox"><b>Aufbauten nicht lesbar</b>${esc(e.message)}</div>`; return; }
  if (!c || nr !== sucheNr) return;
  const neu = JSON.stringify([l.eintraege, s?.eintraege ?? null]);
  if (!immer && neu === signatur) return;
  signatur = neu; items = l.eintraege;
  if (s) { if (!q) stand = new Map(s.eintraege.map((e) => [e.id, e])); else { for (const e of s.eintraege) stand.set(e.id, e); } treffer = q ? new Set(s.eintraege.map((e) => e.id)) : null; }
  seite(); mitte();
}
function suchen() { clearTimeout(verzug); verzug = setTimeout(() => laden(true), 160); }

function ansichtSchalter() {
  const r = document.getElementById('top-rechts'); if (!r) return; r.querySelector('#l-ansicht')?.remove();
  r.insertAdjacentHTML('afterbegin', `<div class="seg" id="l-ansicht"><b data-a="liste" class="${st.ansicht === 'liste' ? 'on' : ''}">Liste</b><b data-a="raster" class="${st.ansicht === 'raster' ? 'on' : ''}">Raster</b></div>`);
  r.querySelector('#l-ansicht').onclick = (e) => { const b = e.target.closest('b'); if (b) { st.ansicht = b.dataset.a; sichern(); ansichtSchalter(); mitte(); } };
}

export default {
  id: 'lager', titel: 'Aufbauten', layout: { links: true, rechts: true },
  async aktivieren(k) {
    c = k; signatur = '';
    const [p0, p1] = PTAB.splice(0);
    if (p0 && (['alle', 'beispiele', ...GRUPPEN.map(([g]) => g)].includes(p0) || p0.startsWith('projekt:'))) { st.gruppe = p0; sichern(); }
    if (p1) st.auswahl = p1;
    if (k.aufbau) st.auswahl = k.aufbau;
    document.getElementById('mitte').classList.toggle('ohne-rechts', !felder.rechts);
    await laden(true);
    takt = setInterval(() => { if (!document.hidden && !st.suche.trim()) laden(); }, 5000);
  },
  deaktivieren() { clearInterval(takt); clearTimeout(verzug); takt = null; c = null; },
  // Werkzeuge live (public/aktionen-live.js): einen Aufbau sichtbar machen, den Gruppe oder Suche gerade ausblenden
  async zeigen(id) {
    if (!c) return false;
    await laden(true);
    const x = items.find((i) => i.id === id); if (!x || !c) return false;
    if (!passt(x)) { st.gruppe = 'alle'; st.suche = ''; treffer = null; const f = document.getElementById('l-suchfeld'); if (f) f.value = ''; sichern(); seite(); mitte(); }
    waehlen(id); return true;
  },
  kopf({ links, rechts }) {
    rechts.insertAdjacentHTML('beforeend', `<button class="kn haupt" id="l-neu" title="Neuer Aufbau, öffnet sich in der Werkbank">${sym('plus')}Neu</button>`);
    rechts.querySelector('#l-neu').onclick = () => c?.bereich('werkbank', { neu: true });
    links.insertAdjacentHTML('beforeend', `<label class="suche">${sym('search')}<input id="l-suchfeld" placeholder="Aufbau, Bauteil, Pin oder Nummer" autocomplete="off" spellcheck="false"></label>`);
    const f = links.querySelector('#l-suchfeld'); f.value = st.suche;
    f.oninput = () => { st.suche = f.value; suchen(); };
    f.onkeydown = (e) => { if (e.key === 'Escape') { f.value = ''; st.suche = ''; suchen(); } if (e.key === 'Enter' && st.auswahl) oeffnen(st.auswahl); e.stopPropagation(); };
    ansichtSchalter();
  },
  sicht: () => {
    const x = items.find((i) => i.id === st.auswahl), z = items.filter(passt).length;
    return [`Aufbauten: ${kopfTitel().match(/<b>(.*?)<\/b>/)?.[1] ?? st.gruppe} (${z} ${z === 1 ? 'Aufbau' : 'Aufbauten'}, ${st.ansicht === 'liste' ? 'Liste' : 'Raster'})`, st.suche && `Suche „${st.suche}“`,
      x && `gewählt „${x.titel}“ (Ordner ${x.id}${projektVon(x) ? `, Projekt ${projektVon(x)}` : ''})`].filter(Boolean).join(', ');
  },
};

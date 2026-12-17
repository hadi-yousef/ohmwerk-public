// Lernen › Aufbauten (Entwurf A): Ergebnisse von Aufträgen wie „S3 und Display auf dem Steckbrett“ zum schnellen Ansehen und Nutzen.
// Übersicht als Bildkarten (neuestes zuerst), Antippen öffnet das Blatt. Links (Entwurf „links A“): Reiter Bilder · Demo in Aktion ·
// Schaltunterlagen, großes Bild mit Pfeilen ‹ › (auch Pfeiltasten), Zähler und Punkte; die Schaltunterlagen blättern Blatt für Blatt wie die Bilder.
// Rechts wie bisher: Verbindungen, Teile, Hinweise. Knöpfe Belegung kopieren, Dokumente (z. B. Schaltunterlagen als PDF, öffnet außerhalb),
// Bild öffnen (groß in der App), Im Finder zeigen. Rechtsklick auf eine Karte: Öffnen, Im Finder zeigen.
// Reiter „3D-Druck“ (Entwurf A): STL-Teile des Aufbaus in 3D, Drucker-Stand rechts, „An Drucker senden“ schneidet mit
// OrcaSlicer und schickt über OctoPrint an den Ender-3 V3 SE (tools/drucker.mjs, /api/app/drucker). Drucken nur nach Bestätigung im Blatt.
// Livebild (Entwurf B): Umschalter „Modell | Live“ auf der Bühne, Stream vom Handy über /api/app/drucker/live, beim Druck
// schaltet die Bühne einmal von selbst auf Live. „Ergebnis fotografieren“ zählt 3 s herunter (Teil vor die Kamera halten), das Foto landet
// in ausgabe/aufbauten/<id>/ergebnisse/ und als ausgabe/drucker/kamera/letztes-ergebnis.jpg für den Agenten.
// Daten: ausgabe/aufbauten/index.json (geschrieben von npm run aufbau -- eintragen …), gelesen über /datei/ – neue Einträge erscheinen ohne Neustart.
import { sym } from './symbole.js';
import { esc, dateiManager } from './zustand.js';
import { menueAuf } from './kontextmenue.js';

const QUELLE = '/datei/ausgabe/aufbauten/index.json';
const DATUM = new Intl.DateTimeFormat('de-AT', { day: 'numeric', month: 'numeric', year: 'numeric' });
const tag = (d) => DATUM.format(new Date(d + 'T12:00:00'));
let A = null, wurzel = null, timer = 0, offen = null, gruppe = 'bilder', nr = 0, zahlZeit = 0, signatur = '';
const url = (a, b) => `/datei/ausgabe/aufbauten/${encodeURIComponent(a.id)}/${encodeURIComponent(b.datei)}`;
const holen = () => fetch(QUELLE, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : { aufbauten: [] })).then((d) => d.aufbauten ?? []);

export async function aufbautenZeigen(el) {
  wurzel = el; clearInterval(timer);
  el.innerHTML = '<div class="lade">Lade Aufbauten …</div>';
  await laden(true);
  timer = setInterval(() => { if (!wurzel?.isConnected) clearInterval(timer); else laden(false); }, 15000);   // neue Einträge erscheinen von selbst
}
export const aufbautenEnde = () => { clearInterval(timer); wurzel = null; schliesseGross(); druckEnde(); };
async function laden(immer) {
  try { A = await holen(); } catch { A = null; }
  const s = JSON.stringify(A?.map((a) => [a.id, a.eingetragen]));
  zahlSetzen(); if (immer || s !== signatur) { signatur = s; zeichnen(); }
}

// Zahl in der Seitenleiste, höchstens alle 30 s nachgefragt
export function aufbauZahl() {
  if (Date.now() - zahlZeit > 30000) { zahlZeit = Date.now(); holen().then((d) => { if (!wurzel) A = d; zahlSetzen(d.length); }).catch(() => {}); }
  return A ? String(A.length) : '';
}
function zahlSetzen(n = A?.length) { const z = document.querySelector('[data-g="aufbauten"] .n'); if (z && n !== undefined) z.textContent = n; }

function zeichnen() {
  const el = wurzel; if (!el) return;
  if (!A) { el.innerHTML = `<div class="leerzustand">${sym('cpu')}<b>Aufbauten nicht lesbar</b><p>Die Engine antwortet nicht. Gleich noch einmal versuchen.</p></div>`; return; }
  const a = A.find((x) => x.id === offen);
  if (a) return blatt(el, a);
  offen = null;
  el.innerHTML = `<div class="kopfzeile-l"><b>Aufbauten</b><span>${A.length ? `${A.length} ${A.length === 1 ? 'Ergebnis' : 'Ergebnisse'} · neuestes zuerst` : 'noch nichts eingetragen'}</span></div>
    <div class="ab-rolle">${A.length ? `<div class="ab-gitter">${A.map((x) => `<button class="ab-karte" type="button" data-a="${esc(x.id)}"><img src="${url(x, x.bilder.find((b) => b.name === x.karte) ?? x.bilder.at(-1))}" alt="" loading="lazy"><span class="tx"><small>${esc(x.art)} · ${tag(x.datum)}</small><b>${esc(x.titel)}</b><span class="z">${esc(x.kurz)}</span></span></button>`).join('')}</div>`
      : `<div class="leerzustand">${sym('cpu')}<b>Noch kein Aufbau</b><p>Steckpläne, Lötpläne und Verdrahtungen aus Aufträgen an den Agenten landen hier.</p></div>`}</div>`;
  const g = el.querySelector('.ab-gitter'); if (!g) return;
  const auf = (id) => { offen = id; gruppe = 'bilder'; nr = 0; zeichnen(); };
  g.onclick = (ev) => { const b = ev.target.closest('.ab-karte'); if (b) auf(b.dataset.a); };
  g.oncontextmenu = (ev) => { const b = ev.target.closest('.ab-karte'); if (!b) return; ev.preventDefault(); const x = A.find((y) => y.id === b.dataset.a);
    menueAuf(ev.clientX, ev.clientY, [{ text: 'Öffnen', icon: 'folder-open', tun: () => auf(x.id) }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => finder(x, x.bilder[0]) }]); };
}

// Reiter links: Bilder, Demo in Aktion (Videos), Schaltunterlagen (je Blatt ein Bild aus tools/schaltplan.mjs).
// Ältere Einträge ohne Feld gruppe erkennt die App am Namen, wie tools/aufbau.mjs die Blätter benennt.
const istSchalt = (b) => b.gruppe === 'schaltunterlagen' || (!b.gruppe && /^(Schaltplan|Aufbauplan)/.test(b.name));
const dauern = new Map();   // Video-Adresse → „10,8 s“, einmal aus den Metadaten gelesen
const dauerText = (s) => { if (Math.round(s * 10) / 10 < 60) return `${s.toFixed(1).replace('.', ',')} s`; const m = Math.round(s); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} min`; };   // erst runden, dann teilen: nie „0:60“ oder „60,0 s“
function gruppen(a) {
  const bilder = a.bilder.filter((b) => !istSchalt(b)), schalt = a.bilder.filter(istSchalt), videos = a.videos ?? [], g = [];
  if (bilder.length) g.push({ id: 'bilder', titel: 'Bilder', liste: bilder, zahl: String(bilder.length), leg: (b) => b.name });
  if (videos.length) g.push({ id: 'demo', titel: 'Demo in Aktion', liste: videos, video: true, leg: (b) => b.name,
    zahl: videos.length > 1 ? String(videos.length) : (dauern.get(url(a, videos[0])) ?? '') });
  if (a.druckteile?.length) g.push({ id: 'druck', titel: '3D-Druck', liste: a.druckteile, druck: true, leg: (b) => b.name, zahl: `${a.druckteile.length} ${a.druckteile.length === 1 ? 'Teil' : 'Teile'}` });
  if (schalt.length) g.push({ id: 'schalt', titel: 'Schaltunterlagen', liste: schalt, weiss: true, leg: (b, i) => `Blatt ${i + 1} · ${b.name}`,
    zahl: `${schalt.length} ${schalt.length === 1 ? 'Blatt' : 'Blätter'}` });
  return g;
}
function dauerHolen(a, v) {
  const u = url(a, v); if (dauern.has(u)) return;
  dauern.set(u, ''); const m = document.createElement('video'); m.preload = 'metadata'; m.muted = true;
  m.onloadedmetadata = () => { dauern.set(u, dauerText(m.duration)); const i = wurzel?.querySelector('.ab-seg [data-g="demo"] i'); if (i) i.textContent = dauern.get(u); m.removeAttribute('src'); m.load(); };
  m.src = u;
}

function blatt(el, a) {
  druckEnde();
  const gs = gruppen(a), g = gs.find((x) => x.id === gruppe) ?? gs[0], z = a.tabelle?.zeilen ?? [];
  gruppe = g.id; nr = Math.min(nr, g.liste.length - 1);
  const b = g.liste[nr], n = g.liste.length, leg = esc(g.leg(b, nr));
  for (const v of (a.videos ?? []).slice(0, 1)) dauerHolen(a, v);
  el.innerHTML = `<div class="kopfzeile-l"><button class="ab-zurueck" type="button" data-zurueck>${sym('chevron-left')}<b>Aufbauten</b></button><span>${esc(a.titel)}</span></div>
    <div class="ab-blatt"><p class="ob">${[esc(a.art), tag(a.datum), a.wunsch ? `Wunsch Nr. ${a.wunsch}` : ''].filter(Boolean).join(' · ')}</p><h1>${esc(a.titel)}</h1>
      <div class="ab-zwei"><div>
        ${gs.length > 1 ? `<div class="ab-seg" role="tablist">${gs.map((x) => `<button type="button" role="tab" aria-selected="${x === g}" class="${x === g ? 'on' : ''}" data-g="${x.id}">${x.titel}<i>${esc(x.zahl)}</i></button>`).join('')}</div>` : ''}
        ${g.druck ? druckLinks(a, g) : `<div class="ab-bild${g.weiss ? ' weiss' : ''}">
          ${g.video ? `<video class="ab-gross" src="${url(a, b)}" controls preload="metadata" playsinline></video>`
            : `<img class="ab-gross" src="${url(a, b)}" alt="${leg}" data-gross title="Groß ansehen"><span class="ab-leg">${leg}</span>`}
          ${n > 1 ? `<button type="button" class="ab-pf l" data-schritt="-1" aria-label="Zurück">${sym('chevron-left')}</button><button type="button" class="ab-pf r" data-schritt="1" aria-label="Weiter">${sym('chevron-right')}</button>` : ''}
        </div>`}
        ${g.druck ? '' : `<div class="ab-unter"><span>${n > 1 ? `<b>${nr + 1}</b> / ${n} · ` : ''}${leg}</span>${n > 1 ? `<span class="ab-pkt">${g.liste.map((_, i) => `<button type="button" class="${i === nr ? 'on' : ''}" data-nr="${i}" aria-label="${i + 1} von ${n}"></button>`).join('')}</span>` : ''}</div>`}
        <div class="ab-knoepfe">${g.druck ? `<button type="button" class="ab-knopf haupt" data-senden>${sym('printer')}An Drucker senden</button><button type="button" class="ab-knopf" data-finder>${sym('folder')}STL im ${dateiManager} zeigen</button>` : `${a.belegung ? `<button type="button" class="ab-knopf haupt" data-kopie>${sym('code')}Belegung kopieren</button>` : ''}${(a.dokumente ?? []).map((d) => `<a class="ab-knopf" href="${url(a, d)}" target="_blank" rel="noopener">${sym('file-text')}${esc(d.name)}</a>`).join('')}${g.video ? '' : `<button type="button" class="ab-knopf" data-gross>${sym('maximize-2')}Bild öffnen</button>`}<button type="button" class="ab-knopf" data-finder>${sym('folder')}Im ${dateiManager} zeigen</button>`}</div>
      </div><div>
        ${g.druck ? druckRechts(a) : ''}
        ${z.length ? `<h2>${esc(a.tabelle.titel ?? 'Verbindungen')}</h2><table class="ab-tab">${z.map((r) => `<tr><td><span class="ab-fl" style="background:${/^#[0-9a-f]{3,8}$/i.test(r.hex ?? '') ? r.hex : 'transparent'}"></span>${esc(r.farbe ?? '')}</td><td><b>${esc(r.verbindung)}</b></td><td class="g">${esc(r.loecher ?? '')}</td></tr>`).join('')}</table>` : ''}
        ${a.teile ? `<h2>Teile</h2><p class="ab-text">${esc(a.teile)}</p>` : ''}
        ${a.hinweise?.length ? `<h2>Gut zu wissen</h2><ul class="ab-text">${a.hinweise.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}
        ${a.quelle ? `<p class="ab-quelle">Entstanden aus ${esc(a.quelle)}</p>` : ''}
      </div></div></div>`;
  el.querySelector('[data-zurueck]').onclick = () => { offen = null; zeichnen(); };
  el.querySelector('.ab-seg')?.addEventListener('click', (ev) => { const k = ev.target.closest('[data-g]'); if (k && k.dataset.g !== gruppe) { gruppe = k.dataset.g; nr = 0; zeichnen(); } });
  for (const k of el.querySelectorAll('[data-schritt]')) k.onclick = () => blaettern(+k.dataset.schritt);
  el.querySelector('.ab-pkt')?.addEventListener('click', (ev) => { const k = ev.target.closest('[data-nr]'); if (k) { nr = +k.dataset.nr; zeichnen(); } });
  for (const k of el.querySelectorAll('[data-gross]')) k.onclick = () => gross(a, g.liste, nr, g.leg);
  el.querySelector('[data-finder]').onclick = () => finder(a, g.druck ? g.liste[nr] : b);
  if (g.druck) druckStart(el, a, g);
  el.querySelector('[data-kopie]')?.addEventListener('click', async (ev) => { const k = ev.currentTarget, t = k.lastChild;
    try { await navigator.clipboard.writeText(a.belegung); t.textContent = 'Kopiert ✓'; } catch { t.textContent = 'Kopieren geht hier nicht'; }
    setTimeout(() => { t.textContent = 'Belegung kopieren'; }, 1600); });
}

function finder(a, b) { fetch(`/api/app/finder?pfad=${encodeURIComponent(`ausgabe/aufbauten/${a.id}/${b.datei}`)}`, { method: 'POST' }).catch(() => {}); }

// Pfeile im Blatt: blättern im gewählten Reiter, am Ende geht es vorn weiter
function blaettern(d) {
  const a = A?.find((x) => x.id === offen), g = a && gruppen(a).find((x) => x.id === gruppe); if (!g) return;
  nr = (nr + d + g.liste.length) % g.liste.length; zeichnen();
}
document.addEventListener('keydown', (ev) => {
  if (grossEl || !offen || !wurzel?.isConnected || ev.metaKey || ev.ctrlKey || ev.altKey || (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight')) return;
  if (ev.target.closest?.('input, textarea, select, video, [contenteditable="true"]')) return;
  ev.preventDefault(); blaettern(ev.key === 'ArrowRight' ? 1 : -1);
});

// Bild groß über der App: Pfeile wechseln das Bild im Reiter, Esc oder Klick schließt
let grossEl = null;
function schliesseGross() { grossEl?.remove(); grossEl = null; document.removeEventListener('keydown', taste); }
function taste(ev) { if (!grossEl) return; if (ev.key === 'Escape') { schliesseGross(); zeichnen(); } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { ev.preventDefault(); grossEl.weiter(ev.key === 'ArrowRight' ? 1 : -1); } }
function gross(a, liste, i, leg) {
  schliesseGross();
  grossEl = document.createElement('div'); grossEl.className = 'ab-vollbild';
  const zeig = () => { const b = liste[i]; grossEl.innerHTML = `<img src="${url(a, b)}" alt=""><div class="ab-vb-unten">${esc(a.titel)} · ${esc(leg(b, i))}${liste.length > 1 ? ` · ${i + 1} von ${liste.length}, Pfeiltasten wechseln` : ''} · Esc schließt</div>`; };
  grossEl.weiter = (d) => { i = (i + d + liste.length) % liste.length; nr = i; zeig(); };
  grossEl.onclick = () => { schliesseGross(); zeichnen(); }; zeig(); document.body.append(grossEl); document.addEventListener('keydown', taste);
}

// ── Reiter „3D-Druck“ ──
let buehne = null, druckTimer = 0, druckMod = null, ansicht = 'modell', vonSelbstLive = false;
const ZUSTAND = { Operational: ['Bereit', 'gruen'], Printing: ['Druckt', 'blau'], Paused: ['Pausiert', 'gelb'], Pausing: ['Pausiert gleich', 'gelb'], Cancelling: ['Bricht ab', 'gelb'], Finishing: ['Wird fertig', 'blau'] };
const zahl = (v, s = 0) => (v == null ? '–' : Number(v).toFixed(s).replace('.', ','));
const dauerLang = (sek) => (sek == null ? '–' : `${Math.floor(sek / 3600) ? `${Math.floor(sek / 3600)} h ` : ''}${Math.round((sek % 3600) / 60)} min`);
function druckLinks(a, g) {
  const t = g.liste[nr];
  return `<div class="dr-view"><canvas data-buehne aria-label="${esc(t.name)} in 3D"></canvas><span class="ab-leg" data-leg>${esc(t.name)}</span><span class="dr-tip">Ziehen dreht · Scrollen zoomt</span>
      <div class="lv-umsch" role="tablist" aria-label="Ansicht"><button type="button" role="tab" data-ansicht="modell">Modell</button><button type="button" role="tab" data-ansicht="live">Live</button></div>
      <div class="lv-buehne" data-livebuehne hidden><img alt="Livebild vom Drucker" data-live><span class="lv-marke"><i></i>LIVE</span>
        <button type="button" class="lv-foto" data-foto>${sym('camera')}Ergebnis fotografieren</button><div class="lv-zaehler" data-zaehler hidden></div>
        <div class="lv-leiste" data-leiste><span>Frage den Drucker …</span></div></div></div>
    <div class="dr-reihe">${g.liste.map((x, i) => `<button type="button" class="dr-mini${i === nr ? ' on' : ''}" data-teil="${i}"><img alt="" data-vorschau="${i}"><b>${esc(x.name)}</b><small data-mass="${i}">&nbsp;</small></button>`).join('')}</div>`;
}
function druckRechts(a) {
  return `<h2 style="margin-top:0">3D-Drucker</h2><div class="dr-karte" data-drucker><span class="dr-sym">${sym('printer')}</span><span><b>Ender-3 V3 SE</b><small>Frage den Drucker …</small></span></div>
    <h2>Ergebnisfotos</h2><div class="lv-fotos" data-fotos><span class="g">Noch keine. Teil vor die Kamera halten und „Ergebnis fotografieren“.</span></div>
    <h2>Druckteile · ${a.druckteile.length} STL · Bett 220 × 220 mm</h2><table class="dr-tab">${a.druckteile.map((t, i) => `<tr><td><b>${esc(t.name)}</b><br><span class="g" data-mass2="${i}">&nbsp;</span></td><td class="g r">${esc(t.hinweis ?? '')}</td></tr>`).join('')}</table>`;
}
function druckEnde() { clearInterval(druckTimer); druckTimer = 0; buehne?.abbauen(); buehne = null; document.querySelector('.dr-schleier')?.remove(); const l = document.querySelector('[data-live]'); if (l) l.src = ''; }
async function druckStart(el, a, g) {
  druckMod ??= await import('./druck-buehne.js');
  const D = druckMod, cv = el.querySelector('[data-buehne]'); if (!cv?.isConnected) return;
  buehne = new D.DruckBuehne(cv);
  const zeige = async (i) => { const t = await buehne.zeige(url(a, g.liste[i])); const l = el.querySelector('[data-leg]'); if (l) l.textContent = `${g.liste[i].name} · ${D.massText(t.mass)}`; };
  zeige(nr).catch((e) => { const l = el.querySelector('[data-leg]'); if (l) l.textContent = `STL nicht lesbar: ${e.message}`; });
  g.liste.forEach((t, i) => {
    D.vorschau(url(a, t)).then((bild) => { const im = el.querySelector(`[data-vorschau="${i}"]`); if (im) im.src = bild; }).catch(() => {});
    D.teilLaden(url(a, t)).then((x) => { for (const [s, mm] of [[`[data-mass="${i}"]`, false], [`[data-mass2="${i}"]`, true]]) { const e = el.querySelector(s); if (e) e.textContent = D.massText(x.mass, mm); } }).catch(() => {});
  });
  el.querySelector('.dr-reihe').onclick = (ev) => { const k = ev.target.closest('[data-teil]'); if (!k) return; nr = +k.dataset.teil;
    el.querySelectorAll('.dr-mini').forEach((m) => m.classList.toggle('on', m === k)); zeige(nr); };
  el.querySelector('[data-senden]').onclick = () => sendenBlatt(a, g);
  // Livebild: der Stream läuft nur, solange „Live“ gewählt ist
  const lb = el.querySelector('[data-livebuehne]'), live = el.querySelector('[data-live]');
  const setzen = (w) => { ansicht = w; lb.hidden = w !== 'live'; live.src = w === 'live' ? `/api/app/drucker/live?t=${Date.now()}` : '';
    el.querySelectorAll('[data-ansicht]').forEach((b) => { b.classList.toggle('on', b.dataset.ansicht === w); b.setAttribute('aria-selected', b.dataset.ansicht === w); }); };
  el.querySelector('.lv-umsch').onclick = (ev) => { const b = ev.target.closest('[data-ansicht]'); if (b) setzen(b.dataset.ansicht); };
  // Nur melden, solange die Ansicht steht und wirklich ein Strom läuft: druckEnde() und das Umschalten auf „Modell“ setzen src = '', das löst
  // ebenfalls „error“ aus, oft erst nachdem die Seite schon weg ist (7 Absturzberichte „aufbauten.js:180“, 11. und 12.11.2026, docs/BUGS.md)
  live.onerror = () => { const l = el.querySelector('[data-leiste]'); if (ansicht === 'live' && l && el.isConnected && live.getAttribute('src')) l.innerHTML = '<span>Kamera nicht erreichbar · Handy mit octo4a an?</span>'; };
  el._liveSetzen = setzen; setzen(ansicht);
  const fotosZeigen = async () => { const f = el.querySelector('[data-fotos]'); if (!f) return;
    try { const { fotos = [] } = await (await fetch(`/api/app/drucker/fotos/${encodeURIComponent(a.id)}`, { cache: 'no-store' })).json(); if (!fotos.length) return;
      const liste = fotos.map((n) => ({ datei: `ergebnisse/${n}`, name: n }));
      const zeit = (n) => `${n.slice(6, 8)}.${n.slice(4, 6)}. ${n.slice(9, 11)}:${n.slice(11, 13)}`;
      f.innerHTML = liste.slice(0, 6).map((x, i) => `<button type="button" class="lv-foto-mini" data-fnr="${i}" title="Groß ansehen"><img src="${url(a, x)}" alt="Ergebnisfoto ${zeit(x.name)}"><small>${zeit(x.name)}</small></button>`).join('');
      f.onclick = (ev) => { const k = ev.target.closest('[data-fnr]'); if (k) gross(a, liste, +k.dataset.fnr, (b) => `Ergebnisfoto ${zeit(b.name)}`); };
    } catch {} };
  fotosZeigen();
  el.querySelector('[data-foto]').onclick = async (ev) => {
    const k = ev.currentTarget, z = el.querySelector('[data-zaehler]'); if (k.disabled) return; k.disabled = true;
    try {
      for (const n of [3, 2, 1]) { z.hidden = false; z.textContent = n; await new Promise((r) => setTimeout(r, 1000)); }
      z.textContent = ''; z.classList.add('blitz');
      const r = await (await fetch('/api/app/drucker/foto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aufbau: a.id }) })).json();
      if (!r.ok) throw new Error(r.fehler ?? 'Foto ging nicht');
      k.lastChild.textContent = 'Gespeichert, der Agent sieht es'; await fotosZeigen();
    } catch (e) { k.lastChild.textContent = e.message; }
    finally { setTimeout(() => { z.hidden = true; z.classList.remove('blitz'); }, 300); setTimeout(() => { k.disabled = false; k.lastChild.textContent = 'Ergebnis fotografieren'; }, 2500); }
  };
  const holen = async () => { if (!el.isConnected) return druckEnde(); try { druckerZeigen(el, await (await fetch('/api/app/drucker', { cache: 'no-store' })).json()); } catch { druckerZeigen(el, { fehler: 'Die Engine antwortet nicht' }); } };
  holen(); druckTimer = setInterval(holen, 5000);
}
// Stand des Druckers als HTML: Karte (Seitenspalte, Seite „Drucker“) und Leiste (unten auf dem Livebild), auch für drucker-seite.js
export function standTeile(s) {
  let zeile, rechts = '', balken = '';
  if (s.eingerichtet === false) zeile = `<span class="dr-punkt grau"></span>Nicht eingerichtet · ${esc(s.hinweis ?? '')}`;
  else if (s.fehler) zeile = `<span class="dr-punkt rot"></span>Nicht erreichbar · ${esc(s.fehler)}`;
  else {
    const [wort, farbe] = ZUSTAND[s.verbindung] ?? [s.verbindung ?? 'Unbekannt', 'grau'];
    zeile = `<span class="dr-punkt ${farbe}"></span>${esc(wort)} · über OctoPrint am Server`;
    const t = s.temperaturen ?? {};
    rechts = `<span class="dr-temp">Düse ${zahl(t.duese?.ist)} °C${t.duese?.soll ? ` → ${t.duese.soll}` : ''}<br>Bett ${zahl(t.bett?.ist)} °C${t.bett?.soll ? ` → ${t.bett.soll}` : ''}</span>`;
    if (s.druck) balken = `<div class="dr-fort"><div class="dr-balken"><i style="width:${Math.max(0, Math.min(100, s.druck.prozent ?? 0))}%"></i></div><small>${esc(s.druck.datei)} · ${zahl(s.druck.prozent, 1)} % · Rest ${dauerLang(s.druck.restSek)}</small></div>`;
  }
  const t = s.temperaturen ?? {}, p = s.druck ? Math.max(0, Math.min(100, s.druck.prozent ?? 0)) : 0;
  return { karte: `<span class="dr-sym">${sym('printer')}</span><span class="dr-mitte"><b>Ender-3 V3 SE</b><small>${zeile}</small></span>${rechts}${balken}`,
    leiste: `<span>${zeile}</span><div class="dr-balken"><i style="width:${p}%"></i></div><span>${s.druck ? `${zahl(s.druck.prozent, 1)} % · Rest ${dauerLang(s.druck.restSek)} · ` : ''}Düse ${zahl(t.duese?.ist)} °C · Bett ${zahl(t.bett?.ist)} °C</span>` };
}
function druckerZeigen(el, s) {
  const k = el.querySelector('[data-drucker]'); if (!k) return;
  const teile = standTeile(s); k.innerHTML = teile.karte;
  const l = el.querySelector('[data-leiste]'); if (l) l.innerHTML = teile.leiste;
  if (s.verbindung === 'Printing' && !vonSelbstLive) { vonSelbstLive = true; el._liveSetzen?.('live'); }   // beim Druck einmal von selbst auf Live
  k.dataset.bereit = s.verbindung === 'Operational' ? '1' : '';
}
function sendenBlatt(a, g) {
  document.querySelector('.dr-schleier')?.remove();
  const M = { duese: 205, bett: 60, dueseMin: 190, dueseMax: 220, bettMin: 25, bettMax: 60 };
  const w = document.createElement('div'); w.className = 'dr-schleier';
  w.innerHTML = `<form class="dr-blatt" role="dialog" aria-label="An Drucker senden"><h3>An Ender-3 V3 SE senden</h3><p class="u">${esc(a.titel)}</p>
    <label class="dr-feld"><span>Teile</span><select name="teile"><option value="alle">Alle ${g.liste.length}</option>${g.liste.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('')}</select></label>
    <div class="dr-feld"><span>Material</span><span>PLA (Profil Creality CR-PLA)</span></div>
    <label class="dr-feld"><span>Düse</span><span><input name="duese" type="number" min="${M.dueseMin}" max="${M.dueseMax}" value="${M.duese}"> °C <i>${M.dueseMin}–${M.dueseMax}</i></span></label>
    <label class="dr-feld"><span>Bett</span><span><input name="bett" type="number" min="${M.bettMin}" max="${M.bettMax}" value="${M.bett}"> °C <i>${M.bettMin}–${M.bettMax}</i></span></label>
    <div class="dr-feld"><span>Qualität</span><span>0,20 mm Standard</span></div>
    <div class="dr-feld"><span>Stützen</span><span>aus</span></div>
    <div class="dr-feld"><span>Haftung</span><span>Brim 5 mm · 1. Schicht 215 °C, langsam, ohne Lüfter</span></div>
    <div class="dr-feld"><span>Druckzeit und Filament</span><span data-ergebnis>nach dem Schneiden</span></div>
    <div class="dr-achtung">Vor dem Start: Bett frei und sauber, Filament eingelegt. Der Druck läuft danach ohne Rückfrage.</div>
    <div class="dr-fuss"><button type="button" class="ab-knopf" data-zu>Abbrechen</button><button type="submit" class="ab-knopf" value="hoch">Nur hochladen</button><button type="submit" class="ab-knopf haupt" value="druck">Schneiden und drucken</button></div></form>`;
  const f = w.querySelector('form'), erg = w.querySelector('[data-ergebnis]');
  const zu = () => { w.remove(); document.removeEventListener('keydown', esc_); };
  const esc_ = (ev) => { if (ev.key === 'Escape') zu(); };
  w.querySelector('[data-zu]').onclick = zu; w.onclick = (ev) => { if (ev.target === w) zu(); }; document.addEventListener('keydown', esc_);
  f.onsubmit = async (ev) => {
    ev.preventDefault(); const drucken = ev.submitter?.value === 'druck', knoepfe = f.querySelectorAll('button');
    const teile = f.teile.value === 'alle' ? [] : [+f.teile.value], duese = +f.duese.value, bett = +f.bett.value;
    if (!(duese >= M.dueseMin && duese <= M.dueseMax && bett >= M.bettMin && bett <= M.bettMax)) { erg.textContent = 'Temperatur außerhalb des Bereichs'; return; }
    knoepfe.forEach((k) => { k.disabled = true; }); erg.textContent = 'Schneide …';
    try {
      const r = await fetch('/api/app/drucker/senden', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aufbau: a.id, teile, duese, bett, drucken }) });
      const d = await r.json(); if (!r.ok) throw new Error(d.fehler ?? r.status);
      erg.textContent = `${dauerLang(d.zeitSek)} · ${zahl(d.gramm, 1)} g · ${d.schichten} Schichten (Schätzung des Slicers)`;
      f.querySelector('.dr-achtung').textContent = d.gedruckt ? `Druck gestartet: ${d.datei}. Den Stand siehst du rechts.` : `Hochgeladen: ${d.datei}. Starten in OctoPrint oder hier mit „Schneiden und drucken“.`;
      f.querySelector('.dr-fuss').innerHTML = '<button type="button" class="ab-knopf haupt" data-fertig>Fertig</button>'; f.querySelector('[data-fertig]').onclick = zu;
    } catch (e) { erg.textContent = `Fehler: ${e.message}`; knoepfe.forEach((k) => { k.disabled = false; }); }
  };
  document.body.append(w); f.querySelector('[data-zu]').focus();
}

// Bereich „Bauteile“ (⌘3): die Bibliothek der Bauteile wie die Assets der Vorlage. Links die Arten, in der Mitte Gruppen mit
// „Alle anzeigen“ und Bildern aus der 3D-Szene, rechts die Einzelheiten: Werte mit Quelle und Fundstelle, Pins, Bestand im Inventar, Datenblätter.
// „In die Werkbank“ setzt das Bauteil im offenen Aufbau ein (Werkzeug Stecken). Doppelklick dreht es groß auf der Bühne.
// Dazu die 3D-Modelle: eigene Modelle mit Eintrag aus den Assets von Ohmwerk (GET /api/app/assets, werkzeuge/bestand.mjs), etwa die
// Elektro-Bauteile, die werkzeuge/modelle.mjs als Kopie aus der Modellsammlung geholt hat. Links unter „3D-Modelle“ je Art, rechts Fassungen,
// Beschreibung, Maße, Bilder und Dateien. Doppelklick oder „In 3D ansehen“ zeigt die .glb auf der Bühne (public/ohm/modellbuehne.js) mit Ankern.
import { api, post, esc, dateiManager, groesse } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { vorschau, miniAufbau } from '../ohm/vorschau.js';
import { Werkbank3D } from '../ohm/szene.js';
import { modelleLaden } from '../ohm/modelle3d.js';   // Modelldaten für Teile neben dem Brett (Lage, Anker)
import { ModellBuehne } from '../ohm/modellbuehne.js';
import { blattAuf } from '../blatt.js';

const SYMBOL = { Widerstände: 'component', Potentiometer: 'sliders-horizontal', Kondensatoren: 'cylinder', Dioden: 'zap', LEDs: 'lightbulb', Transistoren: 'cpu', 'Schalter und Taster': 'toggle-right', Quellen: 'battery', ICs: 'microchip', Verbinder: 'plug', Träger: 'circuit-board' };
const QUELLE = { datenblatt: 'Datenblatt', aufdruck: 'Aufdruck', gemessen: 'gemessen', katalog: 'Katalog', annahme: 'Annahme', einstellung: 'wählbar', offen: 'offen' };
const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
const si = (x, e = '') => { if (x === null || x === undefined || !Number.isFinite(x)) return 'offen'; if (x === 0) return `0 ${e}`; const [f, p] = SI.find(([g]) => Math.abs(x) >= g * 0.9995) ?? SI[7]; return `${String(Number((x / f).toPrecision(3))).replace('.', ',')} ${p}${e}`; };
const EINHEIT = { R: 'Ω', P_max: 'W', U_F: 'V', I_max: 'A', U_R_max: 'V', U: 'V', R_i: 'Ω', C: 'F', U_max: 'V', U_BE: 'V', U_CE_sat: 'V', I_C_max: 'A', R_on: 'Ω', I_ruhe: 'A', U_th: 'V' };
const NAME = { R: 'Widerstand', P_max: 'Nennleistung', toleranz: 'Toleranz', U_F: 'Durchlassspannung', I_max: 'Höchststrom', U_R_max: 'Sperrspannung', U: 'Spannung', R_i: 'Innenwiderstand', C: 'Kapazität', U_max: 'Nennspannung',
  beta: 'Stromverstärkung β', U_BE: 'Basis-Emitter-Spannung', U_CE_sat: 'Sättigungsspannung', I_C_max: 'Kollektorstrom max.', stellung: 'Stellung', R_on: 'Kontaktwiderstand', I_ruhe: 'Ruhestrom', farbe: 'Farbe', aufdruck: 'Aufdruck', durchmesser_mm: 'Durchmesser', hoehe_mm: 'Höhe' };
let c = null, katalog = null, zuordnung = null, inventar = null, inventarFehler = null, st = { art: 'alle', auswahl: null, suche: '', offen: false }, w3 = null;
// Eigenes Inventar: Einstellung inventar.art (Vorgabe 'eigen', sonst extern oder 'aus'); eigene = Teile aus <Bibliothek>/inventar.json
let inventarArt = 'aus', eigene = [];
const INV = 'inv';   // Art in der linken Leiste für „Mein Inventar“
// 3D-Modelle: in der Auswahl m:<Kennung des Assets>, als Art m:<Art aus dem Eintrag>; je Modell die gewählte Fassung
const M = 'm:', fassungWahl = new Map();
let modelle = [], mb = null;
const istM = (x) => typeof x === 'string' && x.startsWith(M);
const mArt = (a) => `${M}${a.eintrag?.art ?? 'Modell'}`;
const modell = (sel = st.auswahl) => (istM(sel) ? modelle.find((a) => `${M}${a.id}` === sel) ?? null : null);
const passtM = (a) => { const q = st.suche.trim().toLowerCase(); return !q || `${a.name} ${a.eintrag?.art ?? ''} ${a.eintrag?.unter ?? ''} ${(a.eintrag?.fassungen ?? []).map((f) => f.name).join(' ')}`.toLowerCase().includes(q); };
const alle = () => [...(katalog?.bauteile ?? []), ...(katalog?.traeger ?? []).map((t) => ({ ...t, kategorie: 'Träger' }))];
const passt = (e) => { const q = st.suche.trim().toLowerCase(); return !q || `${e.name} ${e.kategorie} ${(e.suchworte ?? []).join(' ')} ${(e.teilenummern ?? []).join(' ')}`.toLowerCase().includes(q); };
const kat = () => new Map(katalog.bauteile.map((e) => [e.typ, e]));
const wertText = (k, v) => { const w = v && typeof v === 'object' ? v.wert : v; if (w === null || w === undefined) return 'offen'; if (k === 'toleranz') return `±${String(w * 100).replace('.', ',')} %`; if (k === 'stellung') return `${Math.round(w * 100)} %`; return typeof w === 'number' ? si(w, EINHEIT[k] ?? (k.endsWith('_mm') ? 'mm' : '')) : String(w); };
// Titel der Standbilder: „asset_<fassung>“ heißt in der Modellsammlung das Bild einer Fassung
const bildTitel = (a, t) => { const f = /^asset_(.+)$/.exec(t)?.[1], x = f && a.eintrag?.fassungen?.find((y) => y.id === f); return x ? `Fassung ${x.name}` : t; };

function links() {
  const n = (k) => alle().filter((e) => (k === 'alle' || e.kategorie === k) && passt(e)).length + (k === 'alle' ? modelle.filter(passtM).length : 0);
  const nm = (k) => modelle.filter((a) => mArt(a) === k && passtM(a)).length, arten = [...new Set(alle().map((e) => e.kategorie))], marten = [...new Set(modelle.map(mArt))];
  const li = (id, ic, name, zahl) => `<button class="li${st.art === id ? ' on' : ''}" data-k="${esc(id)}">${sym(ic)}<span class="nm">${esc(name)}</span><span class="n">${zahl}</span></button>`;
  const fuss = inventarArt === 'eigen' ? `<button class="ich" data-k="${INV}" title="Mein Inventar öffnen"><span class="bib-punkt${eigene.length ? '' : ' g'}"></span><span><b>Mein Inventar</b> · ${eigene.length ? `${eigene.length} Teile` : 'leer'}</span></button>`
    : `<button class="ich" id="b-inventar" title="Inventar neu lesen"><span class="bib-punkt${inventar ? '' : ' g'}"></span><span>${inventar ? `<b>Inventar</b> · ${inventar.teile} Teile gelesen` : `<b>Inventar</b> · ${esc(inventarFehler ? 'nicht lesbar' : 'aus')}`}</span></button>`;
  c.links.innerHTML = `<div class="bib-leiste"><div class="li hg">Bibliothek</div>${li('alle', 'grid-2x2', 'Alle', n('alle'))}${arten.map((k) => li(k, SYMBOL[k] ?? 'circle', k, n(k))).join('')}${inventarArt === 'eigen' ? `<div class="li hg">Inventar</div>${li(INV, 'package', 'Mein Inventar', eigene.length)}` : ''}${marten.length ? `<div class="li hg">3D-Modelle</div>${marten.map((k) => li(k, 'box', k.slice(M.length), nm(k))).join('')}` : ''}</div>
    <div class="bib-fuss2">${fuss}</div>`;
}
async function bildIn(el, e) { try { const u = await vorschau(e, kat()); if (el.isConnected) el.innerHTML = `<img alt="" src="${u}">`; } catch { /* Symbol bleibt */ } }
function kachel(e) {
  const inv = zuordnung?.[e.typ] ?? [];
  return `<button class="bib-kl${st.auswahl === e.typ ? ' on' : ''}" data-t="${esc(e.typ)}" title="${esc(e.name)}"><span class="bild" data-bild="${esc(e.typ)}">${sym(SYMBOL[e.kategorie] ?? 'circle')}${inv.length ? '<span class="a-st">im Inventar</span>' : ''}</span><b>${esc(e.name)}</b></button>`;
}
const kachelM = (a) => `<button class="bib-kl${st.auswahl === M + a.id ? ' on' : ''}" data-t="${esc(M + a.id)}" title="${esc(a.name)}"><span class="bild">${a.vorschau ? `<img alt="" loading="lazy" src="${esc(a.vorschau)}">` : sym('box')}</span><b>${esc(a.name)}</b></button>`;
// Mein Inventar: Teile mit Menge, Ort und Katalogtyp, im Datenordner (werkzeuge/ohmwerk.mjs inventarTeilSetzen). Menge ändern speichert sofort,
// Entfernen braucht einen zweiten Klick innerhalb von 3 s (kein Dialog, kein versehentliches Löschen).
async function eigeneLaden() {
  try { const d = await api('/api/app/ohm/inventar'); eigene = d.eigene ?? []; zuordnung = d.zuordnung ?? null; inventar = d.an ? { art: d.art, teile: d.teile.length } : null; inventarFehler = null; }
  catch (x) { inventarFehler = x.message; }
}
async function inventarSenden(weg, daten, satz) {
  try { const d = await post(`/api/app/ohm/inventar/${weg}`, daten); await eigeneLaden(); links(); mitte(); rechts(); if (satz) c.toast(satz(d)); return d; }
  catch (x) { c.toast(x.message, 5000); return null; }
}
function inventarMitte() {
  mb?.weg();
  const K = kat(), q = st.suche.trim(), klein = q.toLowerCase();
  const l = eigene.filter((t) => !klein || `${t.name} ${t.ort} ${t.teilenummer} ${K.get(t.typ)?.name ?? ''}`.toLowerCase().includes(klein));
  const arten = [...new Set(katalog.bauteile.map((e) => e.kategorie))];
  const typen = arten.map((a) => `<optgroup label="${esc(a)}">${katalog.bauteile.filter((e) => e.kategorie === a).map((e) => `<option value="${esc(e.typ)}">${esc(e.name)}</option>`).join('')}</optgroup>`).join('');
  const zeile = (t) => `<div class="inv-z" data-id="${esc(t.id)}"><span class="inv-nm"><b>${esc(t.name)}</b><small>${esc([K.get(t.typ)?.name, t.teilenummer, t.ort].filter(Boolean).join(' · ') || 'ohne Katalogtyp')}</small></span>
    <input class="inv-menge" type="number" min="0" step="1" inputmode="numeric" value="${t.menge ?? ''}" placeholder="–" aria-label="Menge: ${esc(t.name)}"><span class="inv-eh">${esc(t.einheit)}</span>
    <button class="ich inv-weg" data-weg title="Aus dem Inventar entfernen" aria-label="Entfernen: ${esc(t.name)}">${sym('trash-2')}</button></div>`;
  c.mitte.innerHTML = `<div class="bib-m"><div class="bib-kopf"><div class="t"><b>Mein Inventar</b><span>${eigene.length} Teile · nur auf diesem Rechner</span></div>
    <div class="suche" style="width:240px;height:28px;border-radius:7px;background:var(--f2);display:flex;align-items:center;gap:6px;padding:0 9px;color:var(--ink3)">${sym('search')}<input id="b-suche" placeholder="Im Inventar suchen" value="${esc(q)}" style="border:0;background:none;color:var(--ink);font:inherit;outline:none;flex:1;min-width:0" spellcheck="false"></div></div>
    <form class="inv-neu" id="inv-neu" autocomplete="off"><input name="name" placeholder="Name des Teils" maxlength="120" aria-label="Name des Teils">
      <input name="menge" type="number" min="0" step="1" inputmode="numeric" placeholder="Menge" aria-label="Menge"><input name="ort" placeholder="Ort" maxlength="80" aria-label="Ort">
      <select name="typ" aria-label="Katalogtyp"><option value="">Typ (wahlweise)</option>${typen}</select><button class="kn haupt" type="submit">${sym('plus')}Hinzufügen</button></form>
    ${l.length ? `<div class="inv-liste">${l.map(zeile).join('')}</div>` : `<div class="a-leer">${eigene.length ? 'Nichts gefunden.' : 'Noch keine Teile. Trag ein, was du da hast: Dann zeigt die Bibliothek bei jedem Bauteil den Bestand, und der Agent baut mit deinen Teilen.'}</div>`}</div>`;
  const s = c.mitte.querySelector('#b-suche'); s.oninput = () => { st.suche = s.value; const p = s.selectionStart; mitte(); links(); const n = c.mitte.querySelector('#b-suche'); n.focus(); n.setSelectionRange(p, p); };
  const f = c.mitte.querySelector('#inv-neu');
  f.querySelector('[name=typ]').onchange = (e) => { const n = f.querySelector('[name=name]'); if (!n.value.trim() && e.target.value) n.value = K.get(e.target.value)?.name ?? ''; };
  f.onsubmit = async (e) => { e.preventDefault(); const w = Object.fromEntries(new FormData(f)); if (!String(w.name ?? '').trim()) { c.toast('Gib dem Teil einen Namen.'); f.querySelector('[name=name]').focus(); return; }
    await inventarSenden('teil', { name: w.name, menge: w.menge === '' ? null : w.menge, ort: w.ort, typ: w.typ }, (d) => `„${d.teil.name}“ ist im Inventar.`); c.mitte.querySelector('#inv-neu [name=name]')?.focus(); };
  c.mitte.querySelectorAll('.inv-menge').forEach((x) => { x.onchange = () => inventarSenden('teil', { id: x.closest('[data-id]').dataset.id, menge: x.value === '' ? null : x.value }); });
  c.mitte.querySelectorAll('[data-weg]').forEach((b) => { b.onclick = () => {
    if (!b.dataset.sicher) { b.dataset.sicher = '1'; b.classList.add('inv-sicher'); b.title = 'Noch einmal klicken: entfernen'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sicher; b.classList.remove('inv-sicher'); b.title = 'Aus dem Inventar entfernen'; } }, 3000); return; }
    inventarSenden('entfernen', { id: b.closest('[data-id]').dataset.id }, (d) => `„${d.entfernt.name}“ entfernt.`); }; });
}
function mitte() {
  if (st.art === INV && inventarArt === 'eigen') return inventarMitte();
  if (st.offen) return buehne();
  mb?.weg();
  const l = alle().filter(passt), lm = modelle.filter(passtM), q = st.suche.trim(), nurM = istM(st.art);
  const zahl = nurM ? `${lm.filter((a) => mArt(a) === st.art).length} 3D-Modelle` : `${l.length} im Katalog${st.art === 'alle' && modelle.length ? ` · ${lm.length} 3D-Modelle` : ''}${zuordnung ? ` · ${Object.values(zuordnung).filter((x) => x.length).length} im Inventar gefunden` : ''}`;
  let h = `<div class="bib-m"><div class="bib-kopf"><div class="t"><b>${st.art === 'alle' ? 'Bauteile' : esc(nurM ? `3D-Modelle · ${st.art.slice(M.length)}` : st.art)}</b><span>${zahl}</span></div>
    <div class="suche" style="width:240px;height:28px;border-radius:7px;background:var(--f2);display:flex;align-items:center;gap:6px;padding:0 9px;color:var(--ink3)">${sym('search')}<input id="b-suche" placeholder="Bauteil suchen" value="${esc(q)}" style="border:0;background:none;color:var(--ink);font:inherit;outline:none;flex:1;min-width:0" spellcheck="false"></div></div>`;
  const leer = '<div class="a-leer">Nichts gefunden.</div>';
  if (st.art === 'alle' && !q) {
    for (const k of [...new Set(l.map((e) => e.kategorie))]) { const g = l.filter((e) => e.kategorie === k);
      h += `<section><div class="bib-h">${sym(SYMBOL[k] ?? 'circle')}${esc(k)}<span>${g.length}</span>${g.length > 6 ? `<a data-k="${esc(k)}" role="button">Alle anzeigen</a>` : ''}</div><div class="bib-r6">${g.slice(0, 6).map(kachel).join('')}</div></section>`; }
    for (const k of [...new Set(lm.map(mArt))]) { const g = lm.filter((a) => mArt(a) === k);
      h += `<section><div class="bib-h">${sym('box')}3D-Modelle · ${esc(k.slice(M.length))}<span>${g.length}</span>${g.length > 6 ? `<a data-k="${esc(k)}" role="button">Alle anzeigen</a>` : ''}</div><div class="bib-r6">${g.slice(0, 6).map(kachelM).join('')}</div></section>`; }
  } else if (nurM) h += `<div class="bib-raster">${lm.filter((a) => mArt(a) === st.art).map(kachelM).join('') || leer}</div>`;
  else h += `<div class="bib-raster">${[...l.filter((e) => st.art === 'alle' || e.kategorie === st.art).map(kachel), ...(st.art === 'alle' ? lm.map(kachelM) : [])].join('') || leer}</div>`;
  c.mitte.innerHTML = `${h}</div>`;
  for (const el of c.mitte.querySelectorAll('[data-bild]')) { const e = alle().find((x) => x.typ === el.dataset.bild); if (e) bildIn(el, e); }
  const s = c.mitte.querySelector('#b-suche'); s.oninput = () => { st.suche = s.value; const p = s.selectionStart; mitte(); links(); const n = c.mitte.querySelector('#b-suche'); n.focus(); n.setSelectionRange(p, p); };
}
function buehne() {
  const a = modell(); if (a) return buehneM(a);
  const e = alle().find((x) => x.typ === st.auswahl); if (!e) { st.offen = false; return mitte(); }
  c.mitte.innerHTML = `<div class="ow-buehne"><div class="ow-schwebe" style="top:12px;left:12px"><button class="kn klein" id="b-zurueck">${sym('chevron-left')}Bauteile</button></div><div class="ow-schwebe ow-oben-rechts"><div class="seg" id="b-ansicht"><b data-v="schraeg" class="on">Schräg</b><b data-v="oben">Oben</b><b data-v="vorn">Vorn</b></div></div><span class="ow-hinweis"><b>${esc(e.name)}</b> · Ziehen dreht · Scrollen zoomt · Esc zurück</span></div>`;
  const B = c.mitte.querySelector('.ow-buehne'); if (!w3) w3 = new Werkbank3D(); B.prepend(w3.el); w3.groesse();
  w3.el.style.visibility = 'hidden';
  Promise.all([w3.licht(), modelleLaden().then((d) => w3.setze(miniAufbau(e, d), kat()))]).then(() => {
    if (!B.isConnected || !B.contains(w3.el)) return;
    w3.schatten(); w3.ergebnis(null);
    w3.ansicht(B.querySelector('#b-ansicht .on')?.dataset.v ?? 'schraeg', { rand: 0.78, seitlich: e.form?.art === 'poti' ? 0.7 : 0 });
    w3.el.style.visibility = '';
  });
  B.querySelector('#b-zurueck').onclick = () => { st.offen = false; mitte(); };
  B.querySelector('#b-ansicht').onclick = (ev) => { const v = ev.target.closest('[data-v]')?.dataset.v; if (!v) return; w3.ansicht(v, { rand: 0.78, seitlich: e.form?.art === 'poti' ? 0.7 : 0 }); B.querySelectorAll('#b-ansicht b').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); };
}
// 3D-Modell groß auf der Bühne: Fassung aus fassungWahl (rechts wählbar), Anker mit Beschriftung ein- und ausschaltbar
function buehneM(a) {
  const e = a.eintrag ?? {};
  c.mitte.innerHTML = `<div class="b-buehne" id="b-mb"><button class="kn klein b-zurueck" id="b-zurueck" title="Zurück (Esc)">${sym('chevron-left')}Bauteile</button><div class="b-titel"><b>${esc(a.name)}</b><span></span></div><div class="b-marken"></div>
    ${e.marken?.length ? `<div class="ow-schwebe ow-oben-rechts"><div class="seg" id="b-anker" title="Beschriftung an den Ankern"><b class="${mb?.anker === false ? '' : 'on'}">Anker</b></div></div>` : ''}<span class="b-hinweis">Ziehen dreht · Scrollen zoomt · Esc zurück</span><div class="b-meldung" hidden></div></div>`;
  const H = c.mitte.querySelector('#b-mb'); if (!mb) mb = new ModellBuehne();
  H.querySelector('#b-zurueck').onclick = () => zurueck();
  H.querySelector('#b-anker')?.addEventListener('click', (ev) => { const b = ev.currentTarget.querySelector('b'); b.classList.toggle('on'); mb.ankerZeigen(b.classList.contains('on')); });
  modellLaden(a);
}
async function modellLaden(a) {
  const H = c?.mitte.querySelector('#b-mb'); if (!H) return;
  const f = await mb.zeige(H, a, fassungWahl.get(a.id)); if (!f) return;
  fassungWahl.set(a.id, f);
  const F = a.eintrag?.fassungen ?? [], t = H.querySelector('.b-titel span');
  if (t) t.textContent = [a.eintrag?.unter, F.length > 1 ? `Fassung ${F.find((x) => x.id === f)?.name ?? f}` : ''].filter(Boolean).join(' · ');
}
function zurueck() { if (!st.offen) return; st.offen = false; mitte(); rechts(); }
function rechts() {
  const m = modell(); if (m) return rechtsM(m);
  const e = alle().find((x) => x.typ === st.auswahl), R = c.rechts;
  if (!e) { R.innerHTML = `<div class="ph"><button class="tab on">Einzelheiten</button></div><div class="ins"><div class="w-text">In der Mitte ein Bauteil wählen: Werte mit Quelle, Pins, Bestand und Datenblätter stehen dann hier.</div><div class="kasten">Jeder Wert nennt seine Quelle. „Datenblatt“ mit Fundstelle, „Aufdruck“ steht auf dem Teil, „wählbar“ stellst du beim Einsetzen ein, „offen“ ist unbekannt und wird nicht geraten.</div></div>`; return; }
  const inv = zuordnung?.[e.typ] ?? [], blaetter = inv.flatMap((x) => x.datenblaetter ?? []);
  const werte = Object.entries(e.werte ?? {}).filter(([k]) => !['durchmesser_mm', 'hoehe_mm'].includes(k));
  R.innerHTML = `<div class="ph"><button class="tab on">Einzelheiten</button></div><div class="ins bib-ins">
    <div class="vorschau-gross" data-gross="${esc(e.typ)}" style="aspect-ratio:16/10;display:grid;place-items:center;background:var(--f2);border-radius:8px;overflow:hidden">${sym(SYMBOL[e.kategorie] ?? 'circle')}</div>
    <div><b style="font-size:15px">${esc(e.name)}</b><div style="color:var(--ink2)">${esc(e.kategorie)}${e.modell ? ` · Modell ${esc(e.modell)}` : ''}${e.teilenummern?.length ? ` · ${esc(e.teilenummern.join(', '))}` : ''}</div></div>
    ${e.modell ? `<button class="kn haupt" id="b-einsetzen">${sym('plus')}In die Werkbank</button>` : `<button class="kn haupt" id="b-traeger">${sym('plus')}Träger in die Werkbank</button>`}
    ${werte.length ? `<div class="ow-abschnitt">Werte</div>${werte.map(([k, v]) => `<div class="ow-wert" style="pointer-events:none" title="${esc([v?.fundstelle, v?.hinweis].filter(Boolean).join(' · '))}"><span class="l">${esc(NAME[k] ?? k)}</span><span class="w">${esc(wertText(k, v))}<span class="ow-q${v?.quelle === 'offen' ? ' offen' : ''}">${esc(QUELLE[v?.quelle] ?? v?.quelle ?? '')}</span></span></div>${v?.fundstelle ? `<div style="color:var(--ink3);font-size:12px;margin:-4px 0 2px">${esc(v.fundstelle)}</div>` : ''}`).join('')}` : ''}
    ${e.pins?.length ? `<div class="ow-abschnitt">Pins<span>${e.pins.length}</span></div><div class="w-text">${e.pins.map((p) => `<b>${esc(p.name)}</b>${p.titel ? ` ${esc(p.titel)}` : ''}`).join(' · ')}</div>` : ''}
    <div class="ow-abschnitt">Passend im Inventar<span>${inv.length}</span></div>${inv.length ? inv.map((x) => `<div class="ow-wert" style="pointer-events:none"><span class="l">${esc(x.name)}</span><span class="w">${esc(x.menge_text)}</span></div>`).join('') : `<div class="w-text" style="color:var(--ink2)">${inventarArt === 'eigen' ? 'Noch nicht in deinem Inventar.' : inventar ? 'Kein passendes Teil im Inventar.' : 'Inventar ist aus (Einstellung inventar.art).'}</div>`}
    ${inventarArt === 'eigen' && e.modell ? `<form class="inv-dazu" id="b-inv-dazu"><input name="menge" type="number" min="0" step="1" inputmode="numeric" placeholder="Menge" aria-label="Menge"><button class="kn" type="submit">${sym('package')}Ins Inventar</button></form>` : ''}
    ${blaetter.length ? `<div class="ow-abschnitt">Datenblätter</div>${blaetter.map((d) => `<button class="ow-wert" data-sha="${esc(d.sha)}"><span>${esc(d.titel)}</span><span class="w">${sym('external-link')}</span></button>`).join('')}` : ''}
  </div>`;
  bildIn(R.querySelector('[data-gross]'), e);
  R.querySelector('#b-einsetzen')?.addEventListener('click', () => c.bereich('werkbank', { setzen: e.typ }));
  R.querySelector('#b-traeger')?.addEventListener('click', async () => { const id = (() => { try { return localStorage.getItem('ohmwerk:aufbau'); } catch { return null; } })(); if (!id) { c.toast('Erst in der Werkbank einen Aufbau öffnen.'); return; }
    try { await post(`/api/app/ohm/aufbau/${encodeURIComponent(id)}/traeger`, { typ: e.typ }); c.bereich('werkbank', { aufbau: id }); } catch (x) { c.toast(x.message, 5000); } });
  R.querySelectorAll('[data-sha]').forEach((x) => { x.onclick = () => post(`/api/app/ohm/datenblatt/${x.dataset.sha}/oeffnen`).catch((er) => c.toast(er.message)); });
  const dazu = R.querySelector('#b-inv-dazu');
  if (dazu) dazu.onsubmit = (ev) => { ev.preventDefault(); const m = dazu.querySelector('[name=menge]').value; inventarSenden('teil', { name: e.name, typ: e.typ, menge: m === '' ? null : m }, (d) => `„${d.teil.name}“ ist im Inventar.`); };
}
// Einzelheiten eines 3D-Modells: Fassung wählen (auf der Bühne wechselt das Modell, sonst das Bild), Beschreibung, Maße, Standbilder, Dateien, Herkunft
function rechtsM(a) {
  const e = a.eintrag ?? {}, R = c.rechts, F = e.fassungen ?? [], BL = a.bilder ?? [], D = a.dateien ?? [], fid = fassungWahl.get(a.id) ?? F[0]?.id;
  const zeile = (l, w) => `<div class="ow-wert" style="pointer-events:none"><span class="l">${esc(l)}</span><span class="w">${esc(w)}</span></div>`;
  R.innerHTML = `<div class="ph"><button class="tab on">Einzelheiten</button></div><div class="ins bib-ins">
    <button class="bib-ibild" id="b-auf" title="In 3D ansehen">${a.vorschau ? `<img alt="" src="${esc(a.vorschau)}">` : sym('box')}<span class="bib-oeffnen">${sym('maximize')}In 3D</span></button>
    <div><b style="font-size:15px">${esc(a.name)}</b><div style="color:var(--ink2)">${esc(['3D-Modell', e.art, e.unter].filter(Boolean).join(' · '))}</div></div>
    ${st.offen ? '' : `<button class="kn haupt" id="b-3d">${sym('box')}In 3D ansehen</button>`}
    ${F.length > 1 ? `<div class="ow-abschnitt">Fassungen<span>${F.length}</span></div><div class="seg ow-fassungen" id="b-fassungen">${F.map((f) => `<b data-f="${esc(f.id)}" class="${f.id === fid ? 'on' : ''}">${esc(f.name)}</b>`).join('')}</div>` : ''}
    ${e.beschreibung ? `<div class="ow-abschnitt">Beschreibung</div><div class="w-text ow-beschreibung">${esc(e.beschreibung)}</div>` : ''}
    ${e.masse?.length ? `<div class="ow-abschnitt">Maße</div>${e.masse.map(([k, v]) => zeile(k, v)).join('')}` : ''}
    ${BL.length > 1 ? `<div class="ow-abschnitt">Bilder<span>${BL.length}</span></div><div class="a-bilder" id="b-bilder">${BL.map((b, i) => `<button class="a-bild${i === 0 ? ' on' : ''}" data-src="${esc(b.src)}" data-titel="${esc(b.titel)}"><img alt="" loading="lazy" src="${esc(b.src)}"><span>${esc(bildTitel(a, b.titel))}</span></button>`).join('')}</div>` : ''}
    ${D.length ? `<div class="ow-abschnitt">Dateien<span>${D.length}</span></div>${D.map((d) => zeile(d.name, groesse(d.groesse))).join('')}` : ''}
    ${e.herkunft ? `<div class="kasten">${esc(e.herkunft)}</div>` : ''}
    <div class="bib-knoepfe"><button class="kn" id="b-finder">Im ${dateiManager} zeigen</button><button class="kn" id="b-blender">In Blender öffnen</button></div>
  </div>`;
  const gross = R.querySelector('#b-auf img'), bildWahl = (b) => { if (!b) return; if (gross) gross.src = b.dataset.src; R.querySelectorAll('#b-bilder .a-bild').forEach((x) => x.classList.toggle('on', x === b)); };
  R.querySelector('#b-auf').onclick = () => oeffnen();
  R.querySelector('#b-3d')?.addEventListener('click', () => oeffnen());
  R.querySelector('#b-fassungen')?.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-f]'); if (!b) return;
    fassungWahl.set(a.id, b.dataset.f); R.querySelectorAll('#b-fassungen b').forEach((x) => x.classList.toggle('on', x === b));
    if (st.offen) modellLaden(a); else bildWahl(R.querySelector(`#b-bilder [data-titel="asset_${CSS.escape(b.dataset.f)}"]`));
  });
  R.querySelector('#b-bilder')?.addEventListener('click', (ev) => bildWahl(ev.target.closest('[data-src]')));
  R.querySelector('#b-finder').onclick = () => post('/api/app/assets/finder', { id: a.id }).catch((x) => c.toast(x.message, 5000));
  R.querySelector('#b-blender').onclick = () => post('/api/app/assets/blender', { id: a.id }).then((r) => c.toast(r.blend ? 'Blender öffnet die .blend des Modells.' : 'Blender öffnet das Modell.')).catch((x) => c.toast(x.message, 5000));
}
function oeffnen() { st.offen = true; mitte(); rechts(); }
const taste = (ev) => { if (ev.key === 'Escape' && document.body.dataset.bereich === 'bauteile' && !document.querySelector('.web-blatt')) zurueck(); };

// Neuer Bauteiltyp: in der eigenen Bibliothek im Datenordner, nie im Programm. Stifte als Reihen im Raster 2,54 mm: je Zeile eine Reihe,
// die erste Reihe bei dz 0, jede weitere um den Reihenabstand tiefer (wie J1 und J3 am ESP32). Ohne Fundstelle kein Typ: nichts erfinden.
const kennungAus = (name) => 'eigen-' + String(name).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
function neuerTyp() {
  const arten = [...new Set((katalog?.bauteile ?? []).map((e) => e.kategorie).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  blattAuf({ titel: 'Neuer Bauteiltyp', knopf: 'Anlegen', text: 'Er kommt in deine eigene Bibliothek (Datenordner) und ist gleich in der Werkbank einsetzbar. Ohne elektrische Rechnung, nur Stifte und Verbindungen.',
    felder: [{ id: 'name', name: 'Name', platzhalter: 'Zum Beispiel: TFT 1,3″ ST7789' }, { id: 'kategorie', name: 'Kategorie', platzhalter: 'Module', vorschlaege: arten },
      { id: 'stifte', name: 'Stifte', mehrzeilig: true, platzhalter: 'Je Zeile eine Reihe, Namen mit Leerzeichen: GND VCC SCL SDA' }, { id: 'abstand', name: 'Reihenabstand', platzhalter: 'in Rasterschritten zu 2,54 mm, etwa 9', wert: '3' },
      { id: 'quelle', name: 'Fundstelle', platzhalter: 'Woher die Stiftfolge stammt: Datenblatt mit Seite, Aufdruck, eigene Messung' }],
    tun: async (w) => {
      const reihen = String(w.stifte ?? '').split('\n').map((z) => z.trim().split(/[\s,;]+/).filter(Boolean)).filter((z) => z.length), abstand = Number.parseInt(w.abstand, 10);
      if (!String(w.name ?? '').trim()) throw new Error('Gib dem Typ einen Namen.');
      if (!reihen.length) throw new Error('Nenne mindestens einen Stift.');
      if (reihen.length > 1 && !(abstand > 0)) throw new Error('Reihenabstand als ganze Zahl von Rasterschritten.');
      const pins = reihen.flatMap((r, i) => r.map((n, k) => ({ name: n, dx: k, dz: -i * (abstand || 0) })));
      const d = await post('/api/app/ohm/bibliothek/typ', { typ: kennungAus(w.name), name: w.name.trim(), kategorie: (w.kategorie || 'Eigene').trim(), pins, quelle: { was: 'Stifte', fundstelle: String(w.quelle ?? '').trim() } });
      const b = await api('/api/app/ohm/bauteile'); ({ katalog, zuordnung, inventar } = b); st.auswahl = d.typ.typ; st.art = 'alle'; links(); mitte(); rechts();
      c?.toast(`„${d.typ.name}“ liegt in deiner Bibliothek.`);
    } });
}

export default {
  id: 'bauteile', titel: 'Bibliothek', layout: { links: true, rechts: true },
  kopf({ rechts: r }) { r.insertAdjacentHTML('beforeend', `<button class="kn haupt" id="b-neu-typ" title="Neuen Bauteiltyp in der eigenen Bibliothek anlegen">${sym('plus')}Neuer Typ</button>`); r.querySelector('#b-neu-typ').onclick = neuerTyp; },
  async aktivieren(k) {
    c = k; c.links.classList.add('bib-l'); document.addEventListener('keydown', taste);
    const [b, m] = await Promise.allSettled([api('/api/app/ohm/bauteile'), api('/api/app/assets')]);
    if (b.status === 'rejected') { c.mitte.innerHTML = `<div class="fehlerbox"><b>Katalog lädt nicht</b>${esc(b.reason?.message ?? '')}</div>`; return; }
    ({ katalog, zuordnung, inventar } = b.value); inventarFehler = b.value.inventarFehler ?? null; inventarArt = b.value.inventarArt ?? 'aus';
    if (inventarArt === 'eigen') await eigeneLaden(); else if (st.art === INV) st.art = 'alle';
    modelle = m.status === 'fulfilled' ? (m.value.assets ?? []).filter((a) => a.art === '3d' && !a.beispiel && a.eintrag?.eintrag) : [];   // nur eigene Modelle mit Eintrag
    if (istM(st.auswahl) && !modell()) { st.auswahl = null; st.offen = false; }
    if (istM(st.art) && !modelle.some((a) => mArt(a) === st.art)) st.art = 'alle';
    links(); mitte(); rechts();
    c.links.onclick = async (e) => { const b = e.target.closest('[data-k]'); if (b) { st.art = b.dataset.k; st.offen = false; links(); mitte(); rechts(); return; }
      if (e.target.closest('#b-inventar')) { try { const d = await api('/api/app/ohm/inventar?frisch=1'); if (d.an) { zuordnung = d.zuordnung; inventar = { teile: d.teile.length }; c.toast(`Inventar gelesen: ${d.teile.length} Teile.`); } else c.toast(d.hinweis, 5000); links(); mitte(); rechts(); } catch (x) { c.toast(x.message, 5000); } } };
    c.mitte.onclick = (e) => { const a = e.target.closest('.bib-h a[data-k]'); if (a) { st.art = a.dataset.k; links(); mitte(); return; } const t = e.target.closest('[data-t]'); if (t) { st.auswahl = t.dataset.t; c.mitte.querySelectorAll('.bib-kl').forEach((x) => x.classList.toggle('on', x.dataset.t === st.auswahl)); rechts(); } };
    c.mitte.ondblclick = (e) => { const t = e.target.closest('[data-t]'); if (t) { st.auswahl = t.dataset.t; oeffnen(); } };
  },
  deaktivieren() { document.removeEventListener('keydown', taste); mb?.weg(); },
  sicht: () => { const a = modell(); return `Bauteile: ${st.art === 'alle' ? 'alle Arten' : st.art === INV ? `Mein Inventar (${eigene.length} Teile)` : istM(st.art) ? `3D-Modelle ${st.art.slice(M.length)}` : st.art}${a ? `, gewählt 3D-Modell ${a.name}${fassungWahl.has(a.id) ? ` (Fassung ${fassungWahl.get(a.id)})` : ''}` : st.auswahl ? `, gewählt ${st.auswahl}` : ''}${st.offen ? ' (groß auf der Bühne)' : ''}`; },
};

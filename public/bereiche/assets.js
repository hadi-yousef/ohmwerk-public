// mit genau ihren Klassen aus assets.css.
// Links die Seitenleiste „Bibliothek“ mit den Arten und Zahlen, unten Einstellungen und der Ordner im Finder; in der Mitte „Alle“ in Gruppen mit
// „Alle anzeigen“ oder als Liste, je Art ein Raster; rechts der Inspektor.
// unter /three/), Ziehen dreht, Scrollen zoomt, Esc oder „‹ 3D-Modelle“ führt zurück. Rechts die Reiter Bedienen, Bilder, Einzelheiten, Verwendung;
// Daten: GET /api/app/assets (werkzeuge/bestand.mjs). Die Art kommt aus der Endung. Bilder, Klang und Videos zeigt der Inspektor in der App,
// „Öffnen“ gibt die Datei an ihr Programm. Bildvorschau: ?tab=<seite>[,<asset-name>][,offen|bedienen|bilder|einzelheiten|verwendung] (Mac-Hülle --tab).
import { api, post, esc, dateiManager, groesse } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { menueAuf } from '../kontextmenue.js';
import { modellLader } from '../stl.js';
import { N } from '../nutzer.js';   // Anrede aus engine.json → nutzer

const MERK = 'engine:assets';
const st = { seite: 'alle', ansicht: 'gruppen', suche: '', sel: null };
try { Object.assign(st, JSON.parse(localStorage.getItem(MERK) ?? '{}'), { suche: '' }); } catch { /* */ }
const sichern = () => { try { localStorage.setItem(MERK, JSON.stringify({ seite: st.seite, ansicht: st.ansicht, sel: st.sel })); } catch { /* */ } };
const TEXT = new Set(['md', 'txt', 'csv', 'json']);
const REITER = ['bedienen', 'bilder', 'einzelheiten', 'verwendung'];
let c = null, A = [], K = [], ordner = 'assets/', takt = null, signatur = '', textNr = 0;
// Bühne: offen = Bühne sichtbar, B = Buehne, griff = geladenes Modell, ladeNr gegen veraltete Ladevorgänge
let B = null, offen = false, griff = null, ladeNr = 0, reiter = 'bedienen', ireiter = 'einzelheiten', ankerAn = true, art3d = '', grossTaste = null, EIN = null, AGENT = null;
const W = new Map();   // je Modell: Fassung, Ansicht, Drahtgitter, Farbe – bleiben beim Wechsel erhalten
const werte = (id) => { if (!W.has(id)) W.set(id, { fassung: null, ansicht: 'schraeg', draht: false, farbe: null }); return W.get(id); };
// Bildvorschau einmal lesen und aus der Adresse nehmen (sonst gälte sie beim nächsten Neuladen wieder). aktivieren() verbraucht sie beim ersten
// Öffnen (splice), sonst gälte sie bei jeder Rückkehr in den Bereich wieder
const PTAB =(() => { const u = new URL(location.href), t = u.searchParams.get('tab'); if (t === null) return []; u.searchParams.delete('tab'); history.replaceState(null, '', u); return t.split(/[,:]/).filter(Boolean); })();

const kat = (id) => K.find((k) => k.id === id);
const passt = (a) => { const q = st.suche.trim().toLowerCase(); return !q || `${a.name} ${a.datei} ${a.ordner} ${a.eintrag?.art ?? ''}`.toLowerCase().includes(q); };
const sichtbar = () => A.filter(passt);
const datum = (ms) => new Date(ms).toLocaleDateString('de-AT', { day: 'numeric', month: 'numeric', year: 'numeric' });
const kopf = (titel, unter, rechts = '') => `<div class="bib-kopf"><div class="t"><b>${esc(titel)}</b><span>${unter}</span></div>${rechts}</div>`;
const marke = (a, still = false) => (a.beispiel ? `<span class="a-st${still ? ' still' : ''}">Beispiel</span>` : '');
const bildOderSym = (a) => (a.vorschau ? `<img alt="" loading="lazy" src="${esc(a.vorschau)}">` : sym(kat(a.art)?.symbol ?? 'file-text'));
const kachel = (a, gross = false) => `<button class="bib-kl${st.sel === a.id ? ' on' : ''}${gross ? ' bib-gross' : ''}" data-a="${esc(a.id)}" title="${esc(a.datei)}"><span class="bild">${bildOderSym(a)}${marke(a)}</span><b>${esc(a.name)}</b></button>`;
const ist3d = (a) => a?.art === '3d';
const leer = (t) => `<div class="a-leer">${t}</div>`;
const zeile = (x, y) => `<div class="zeile"><span style="color:var(--ink2)">${x}</span><span class="w">${y}</span></div>`;
const izeile = (x, y) => `<div class="zeile"><span>${x}</span><span class="w">${y}</span></div>`;

function leiste() {
  const n = (id) => sichtbar().filter((a) => a.art === id).length;
  const li = (id, ic, name, zahl) => `<button class="li${st.seite === id && !(offen && id !== '3d') ? ' on' : ''}" data-s="${esc(id)}">${sym(ic)}<span class="nm">${esc(name)}</span>${zahl === undefined ? '' : `<span class="n">${zahl}</span>`}</button>`;
  const eigene = A.filter((a) => !a.beispiel).length;
  c.links.innerHTML = `<div class="bib-leiste"><div class="li hg">Bibliothek</div>${li('alle', 'grid-2x2', 'Alle', sichtbar().length)}${K.map((k) => li(k.id, k.symbol, k.name, n(k.id))).join('')}</div>
    <div class="bib-fuss2">${li('einstellungen', 'settings', 'Einstellungen')}<button class="ich" id="a-ordner" title="Den Ordner der Assets im ${dateiManager} öffnen. Was dort liegt, steht hier von selbst."><span class="bib-punkt${eigene ? '' : ' g'}"></span><span><b>${esc(ordner)}</b> · ${eigene ? `${eigene} eigene` : 'noch leer'}</span></button></div>`;
}

function mitte() {
  if (offen) return;
  const alt = c.mitte.querySelector('.bib-m')?.scrollTop ?? 0, gleich = c.mitte.dataset.seite === st.seite;
  grossZu();
  const l = sichtbar(), q = st.suche.trim();
  let h;
  if (st.seite === 'einstellungen') { einstellungenSeite(); return; }
  if (!A.length) {
    h = `<div class="leerzustand">${sym('box')}<b>Noch keine Assets</b><p>Leg Bilder, 3D-Modelle, Klang, Videos oder Dokumente in den Ordner ${esc(ordner)}. Die Engine findet sie von selbst.</p><button class="kn" data-ordner>Ordner im ${dateiManager} öffnen</button></div>`;
  } else if (st.seite === 'alle') {
    const b = A.filter((a) => a.beispiel).length;
    const seg = `<div class="seg" id="a-ansicht"><b data-v="gruppen" class="${st.ansicht === 'gruppen' ? 'on' : ''}">Gruppen</b><b data-v="liste" class="${st.ansicht === 'liste' ? 'on' : ''}">Liste</b></div>`;
    h = kopf('Alle Assets', b === A.length ? `${b} ${b === 1 ? 'Beispiel' : 'Beispiele'} der Referenz-Engine · eigene Assets kommen in den Ordner ${esc(ordner)}` : `${A.length} ${A.length === 1 ? 'Asset' : 'Assets'} in deiner Engine${b ? ` · ${b} davon Beispiele` : ''}`, seg);
    if (!l.length) h += leer(`Nichts passt zu „${esc(q)}“.`);
    else if (st.ansicht === 'liste') {
      h += `<div class="bib-gruppe bib-liste">${l.map((a) => `<div class="bib-zt${st.sel === a.id ? ' on' : ''}" data-a="${esc(a.id)}" role="button"><span class="ic">${bildOderSym(a)}</span><span class="lab"><b>${esc(a.name)}</b></span><span class="l-gr">${esc(kat(a.art)?.name ?? '')} · ${esc(a.endung.toUpperCase())}</span><span class="l-mk">${marke(a, true)}</span><span class="l-gz">${groesse(a.groesse)}</span></div>`).join('')}</div>`;
    } else {
      for (const k of K) {
        const g = l.filter((a) => a.art === k.id); if (!g.length) continue;
        h += `<section><div class="bib-h">${sym(k.symbol)}${esc(k.name)}<span>${g.length}</span><a data-s="${esc(k.id)}" role="button">Alle anzeigen</a></div><div class="bib-r6">${g.slice(0, 6).map((a) => kachel(a)).join('')}</div></section>`;
      }
    }
  } else if (st.seite === '3d') {
    const alle = A.filter(ist3d), arten = {}; for (const a of alle) { const x = a.eintrag?.art ?? 'Modell'; arten[x] = (arten[x] ?? 0) + 1; }
    if (art3d && !arten[art3d]) art3d = '';
    const g = l.filter((a) => ist3d(a) && (!art3d || (a.eintrag?.art ?? 'Modell') === art3d));
    const chips = Object.keys(arten).length > 1 ? `<div class="seg" id="a-art"><b data-art="" class="${art3d ? '' : 'on'}">Alle</b>${Object.entries(arten).sort((p, r) => r[1] - p[1]).map(([x]) => `<b data-art="${esc(x)}" class="${art3d === x ? 'on' : ''}">${esc(x)}</b>`).join('')}</div>` : '';
    h = kopf('3D-Modelle', `${g.length !== alle.length ? `${g.length} von ${alle.length} Modellen` : `${alle.length} ${alle.length === 1 ? 'Modell' : 'Modelle'}`} · Doppelklick öffnet ein Teil`, chips);
    h += g.length ? `<div class="bib-raster">${g.map((a) => kachel(a, true)).join('')}</div>` : leer(alle.length ? `Kein Modell passt zu „${esc(q || art3d)}“.` : `Noch keine 3D-Modelle. Leg .glb, .gltf oder .stl in den Ordner ${esc(ordner)}, dann stehen sie hier.`);
  } else {
    const k = kat(st.seite), g = l.filter((a) => a.art === st.seite), alle = A.filter((a) => a.art === st.seite).length;
    h = kopf(k?.name ?? st.seite, `${g.length !== alle ? `${g.length} von ${alle}` : alle} ${alle === 1 ? 'Datei' : 'Dateien'} · Doppelklick öffnet`);
    h += g.length ? `<div class="bib-raster">${g.map((a) => kachel(a, true)).join('')}</div>` : leer(q ? `Nichts passt zu „${esc(q)}“.` : `Noch keine ${esc(k?.name ?? 'Dateien')} im Ordner ${esc(ordner)}.`);
  }
  c.mitte.innerHTML = `<div class="bib-m">${h}</div>`; c.mitte.dataset.seite = st.seite;
  const m = c.mitte.querySelector('.bib-m'); if (gleich) m.scrollTop = alt;
}

// ── Rechts: Inspektor ──
function rechts() {
  if (offen) return rechtsBauen();
  if (st.seite === 'einstellungen') return hilfe();
  const a = A.find((x) => x.id === st.sel), r = c.rechts;
  if (!a) { r.innerHTML = `<div class="ph"><button class="tab on">Einzelheiten</button></div><div class="ins"><div class="w-text">${A.length ? 'In der Mitte etwas wählen.' : `Sobald im Ordner ${esc(ordner)} etwas liegt, steht es hier.`}</div></div>`; return; }
  if (ist3d(a)) return teilInspektor(a);
  const k = kat(a.art), z = izeile;
  const gross = a.art === 'videos' ? `<video class="vl-asset-video" src="${esc(a.url)}" controls playsinline preload="metadata"></video>`
    : a.art === 'klang' ? `<div class="bib-ibild nur sym">${sym('audio-lines')}</div><audio class="vl-asset-ton" src="${esc(a.url)}" controls preload="metadata"></audio>`
      : `<button class="bib-ibild${a.vorschau ? '' : ' nur sym'}" id="a-gross" title="Öffnen">${bildOderSym(a)}<span class="bib-oeffnen">${sym('maximize')}Öffnen</span></button>`;
  r.innerHTML = `<div class="ph"><button class="tab on">Einzelheiten</button></div><div class="ins bib-ins">${gross}
    <h3>${esc(a.name)}</h3>${a.beispiel ? '<div class="w-text bib-satz">Erfundenes Beispiel der Referenz-Engine. Eine neue Engine verschiebt den Ordner beispiele/ nach tests/beispiele/.</div>' : ''}
    <div>${z('Art', `${esc(k?.name ?? a.art)} · ${esc(a.endung.toUpperCase())}`)}${z('Datei', esc(a.datei))}${z('Größe', groesse(a.groesse))}${z('Geändert', datum(a.geaendert))}${z('Ordner', esc(ortVon(a)))}</div>
    ${TEXT.has(a.endung) && a.groesse < 200e3 ? '<pre class="vl-asset-text" id="a-text"></pre>' : ''}
    <div class="bib-knoepfe"><button class="kn" id="a-finder">Im ${dateiManager} zeigen</button><button class="kn haupt" id="a-oeffnen">Öffnen</button></div></div>`;
  r.querySelector('#a-gross')?.addEventListener('click', () => tun(a.id, 'oeffnen'));
  r.querySelector('#a-oeffnen').onclick = () => tun(a.id, 'oeffnen');
  r.querySelector('#a-finder').onclick = () => tun(a.id, 'finder');
  const t = r.querySelector('#a-text'), nr = ++textNr;
  if (t) fetch(a.url, { cache: 'no-store' }).then((x) => (x.ok ? x.text() : '')).then((s) => { if (nr === textNr && t.isConnected) { const z2 = s.split('\n'); t.textContent = z2.slice(0, 40).join('\n') + (z2.length > 40 ? '\n…' : ''); } }).catch(() => t.remove());
}
const ortVon = (a) => (a.beispiel ? `beispiele/assets/${a.ordner}` : `${ordner}${a.ordner}`);
const herkunft = (a) => (a.beispiel ? 'Beispiel der Referenz-Engine' : 'eigenes');
const format = (a) => ({ glb: 'glTF (binär)', gltf: 'glTF', stl: 'STL', obj: 'OBJ', fbx: 'FBX', blend: 'Blender', usdz: 'USDZ', '3mf': '3MF', step: 'STEP', stp: 'STEP' })[a.endung] ?? a.endung.toUpperCase();
const teilGroesse = (a) => (a.dateien ?? []).reduce((s, d) => s + d.groesse, 0) || a.groesse;
const tabs = (l, an, attr) => `<div class="ph">${l.map(([id, n]) => `<button class="tab${an === id ? ' on' : ''}" ${attr}="${id}">${n}</button>`).join('')}</div>`;
// Inspektor eines 3D-Modells ohne Bühne: Einzelheiten, Bilder, Verwendung
function teilInspektor(a) {
  const e = a.eintrag ?? {}, r = c.rechts;
  r.innerHTML = tabs([['einzelheiten', 'Einzelheiten'], ['bilder', 'Bilder'], ['verwendung', 'Verwendung']], ireiter, 'data-ir') + '<div class="ins bib-ins" id="a-ins"></div>';
  r.querySelector('.ph').onclick = (ev) => { const b = ev.target.closest('[data-ir]'); if (b) { ireiter = b.dataset.ir; teilInspektor(a); } };
  const i = r.querySelector('#a-ins');
  if (ireiter === 'bilder') { i.classList.remove('bib-ins'); return bilder(a, i); }
  if (ireiter === 'verwendung') { i.classList.remove('bib-ins'); return verwendung(a, i); }
  i.innerHTML = `<button class="bib-ibild" id="a-auf" title="Auf der Bühne öffnen">${a.vorschau ? `<img alt="" src="${esc(a.vorschau)}">` : sym('box')}<span class="bib-oeffnen">${sym('maximize')}Öffnen</span></button>
    <h3>${esc(a.name)}</h3>${e.beschreibung || e.unter ? `<div class="w-text bib-satz">${esc(e.beschreibung || e.unter)}</div>` : ''}
    <div>${izeile('Gruppe', `3D-Modell · ${esc(e.art ?? 'Modell')}`)}${izeile('Herkunft', esc(herkunft(a)))}${izeile('Format', esc(format(a)))}${izeile('Größe', groesse(teilGroesse(a)))}${izeile('Verwendet in', esc((e.verwendet ?? []).join(', ') || 'noch nirgends'))}</div>
    <div class="bib-knoepfe"><button class="kn" id="a-finder">Im ${dateiManager} zeigen</button><button class="kn haupt" id="a-blender2">In Blender öffnen</button></div>`;
  i.querySelector('#a-auf').onclick = () => oeffneBuehne();
  i.querySelector('#a-finder').onclick = () => tun(a.id, 'finder');
  i.querySelector('#a-blender2').onclick = () => blenderOeffnen(a);
}

// ── Bühne ──
function buehneBauen() {
  c.mitte.innerHTML = `<div class="b-buehne" id="a-buehne"><button class="kn klein b-zurueck" id="a-zurueck" title="Zurück (Esc)">${sym('chevron-left')}3D-Modelle</button><div class="b-titel"><b></b><span></span></div><div class="b-marken" id="a-marken"></div><span class="b-hinweis">Ziehen dreht · Scrollen zoomt</span><div class="b-meldung" id="a-meldung" hidden></div></div>`;
  c.mitte.dataset.seite = '';
  c.mitte.querySelector('#a-zurueck').onclick = () => schliesseBuehne();
  if (B) { c.mitte.querySelector('#a-buehne').prepend(B.el); B.groesse(); }
}
async function oeffneBuehne() {
  const a = A.find((x) => x.id === st.sel); if (!ist3d(a)) return;
  if (st.seite !== '3d') { st.seite = '3d'; sichern(); }
  offen = true; leiste(); buehneBauen(); kopfKnopf(); await waehle(a.id);
}
function schliesseBuehne() {
  if (!offen) return;
  offen = false; ladeNr++; griff = null; grossZu();
  if (B?.jetzt) B.jetzt.wurzel.visible = false;
  B?.el.remove(); c.mitte.innerHTML = ''; leiste(); mitte(); rechts(); kopfKnopf();
}
const meldung = (html) => { const m = c?.mitte.querySelector('#a-meldung'); if (!m) return; m.hidden = !html; m.innerHTML = html ?? ''; };
function titel(a) { const t = c.mitte.querySelector('.b-titel'); if (t) { t.querySelector('b').textContent = a?.name ?? ''; t.querySelector('span').textContent = a ? [a.eintrag?.unter, format(a)].filter(Boolean).join(' · ') : ''; } }
const buehneEintrag = (a) => ({ id: a.id, name: a.name, buehne: Object.keys(a.eintrag?.buehne ?? {}).length ? a.eintrag.buehne : null, fassungen: a.eintrag?.fassungen ?? [{ id: 'haupt', name: 'Modell', glb: a.datei }] });
async function buehneDa(mein) {
  if (B) { if (!B.el.isConnected) c.mitte.querySelector('#a-buehne')?.prepend(B.el); return true; }
  meldung('Die Bühne startet …');
  const [{ Buehne }, THREE] = await Promise.all([import('../ke/assets-buehne.js'), import('three')]); if (mein !== ladeNr) return false;
  B = new Buehne(); B.gltf = B.loader; B.THREE = THREE; B.beiBild = marken;   // B.gltf: der GLTFLoader der Bühne, für .stl kommt modellLader davor
  c.mitte.querySelector('#a-buehne')?.prepend(B.el); meldung(null); return true;
}
async function waehle(id) {
  const mein = ++ladeNr, a = A.find((x) => x.id === id); if (!a) return;
  st.sel = id; sichern(); griff = null; grossZu();
  titel(a); rechtsBauen(); kopfKnopf();
  if (!a.buehne) { meldung(`${a.vorschau ? `<img alt="" src="${esc(a.vorschau)}">` : ''}<b>Dieses Format zeigt die Bühne nicht</b>${esc(format(a))} öffnet sich mit „In Blender öffnen“ oben rechts. Auf der Bühne drehen sich .glb, .gltf und .stl.`); if (B?.jetzt) B.jetzt.wurzel.visible = false; B?.render(); return; }
  const w = werte(id), e = buehneEintrag(a), f = e.fassungen.find((x) => x.id === w.fassung) ?? e.fassungen[0]; w.fassung = f.id;
  if (!(await buehneDa(mein))) return;
  meldung('Das Modell lädt …');
  B.loader = modellLader(B.gltf, B.THREE, { farbe: w.farbe ?? a.eintrag?.farbe ?? undefined });
  if (B.zuletzt !== a.id) { B.asset = null; B.zuletzt = a.id; }   // mehrere Modelle in einem Ordner: neue Kamera je Modell (die Bühne merkt sich nur den Ordner)
  try { griff = await B.zeige(e, f, Math.round(a.geaendert), a.wurzel); } catch (x) { if (mein === ladeNr) meldung(`<b>Das Modell lässt sich nicht laden</b>${esc(x.message)}`); return; }
  if (mein !== ladeNr) return; meldung(null); if (!buehneEintrag(a).buehne?.ort) rahmen(); anwenden(a); B.groesse(); rechtsBauen();
}
// Ohne Kamera im Eintrag: schräg von vorn oben, mit Rand um das ganze Modell (die Vorgabe der Bühne ist für Bauteile mit eigener Kamera gemacht und füllt die Bühne ganz)
function rahmen(richtung = RICHTUNG.schraeg) {
  const m = B?.jetzt, T = B?.THREE; if (!m || !T) return;
  const fov = (B.cam.fov * Math.PI) / 180, d = Math.max(1e-3, m.r) / Math.sin(fov / 2) * 1.55;
  B.cam.position.copy(m.mitte).add(new T.Vector3(...richtung).normalize().multiplyScalar(d)); B.cam.near = d / 100; B.cam.far = d * 50; B.cam.updateProjectionMatrix();
  B.orbit.target.copy(m.mitte); B.orbit.minDistance = d * 0.3; B.orbit.maxDistance = d * 3; B.orbit.update();
}
async function fassungWechseln(a, fid) { const mein = ++ladeNr, w = werte(a.id), e = buehneEintrag(a), f = e.fassungen.find((x) => x.id === fid); if (!f) return; w.fassung = fid; griff = await B.zeige(e, f, Math.round(a.geaendert), a.wurzel); if (mein !== ladeNr) return; anwenden(a); B.render(); }

// Griffe, die für jedes Modell gehen
const ANSICHTEN = [['schraeg', 'Schräg'], ['vorn', 'Vorn'], ['oben', 'Oben'], ['seite', 'Seite']];
const FARBEN = [null, '#b9bdc5', '#e5e5ea', '#3a3a3c', '#0a84ff', '#ff9f0a', '#30d158'];
const RICHTUNG = { schraeg: [-0.62, 0.55, 0.85], vorn: [0, 0.12, 1], oben: [0, 1, 0.02], seite: [1, 0.12, 0] };
function ansichtSetzen(name, weich = true) {
  if (!B?.jetzt) return;
  const m = B.jetzt, T = B.THREE, ziel = B.orbit.target.clone(), d = B.cam.position.distanceTo(ziel), r = RICHTUNG[name] ?? RICHTUNG.schraeg;
  const nach = m.mitte.clone().add(new T.Vector3(...r).normalize().multiplyScalar(d)), von = B.cam.position.clone(), zv = ziel.clone();
  if (!weich) { B.cam.position.copy(nach); B.orbit.target.copy(m.mitte); B.orbit.update(); return; }
  const t0 = performance.now(), schritt = (j) => { const t = Math.min(1, (j - t0) / 320), g = t * t * (3 - 2 * t); B.cam.position.lerpVectors(von, nach, g); B.orbit.target.lerpVectors(zv, m.mitte, g); B.orbit.update(); if (t < 1) requestAnimationFrame(schritt); };
  requestAnimationFrame(schritt);
}
function materialien(f) { const s = new Set(); B?.jetzt?.wurzel.traverse((o) => { for (const m of [].concat(o.material ?? [])) s.add(m); }); for (const m of s) f(m); }
function anwenden(a) {
  const w = werte(a.id);
  materialien((m) => { m.wireframe = w.draht; });
  if (w.farbe && a.endung === 'stl') materialien((m) => m.color?.set(w.farbe));
  if (w.ansicht !== 'schraeg') ansichtSetzen(w.ansicht, false);
  B.render();
}
function marken() {
  const o = c?.mitte.querySelector('#a-marken'); if (!o) return;
  const a = A.find((x) => x.id === st.sel), M = a?.eintrag?.marken ?? []; if (!ankerAn || !M.length || !griff) { o.innerHTML = ''; return; }
  const { punkte, rahmen } = B.punkte(M); if (!rahmen || !punkte.length) { o.innerHTML = ''; return; }
  // Beschriftungen links, rechts und oben ohne Überschneidung
  const { W: bw, H: bh, x0, x1, y0 } = rahmen, mittex = (x0 + x1) / 2, links = Math.max(16, x0 - 56), re0 = Math.min(bw - 16, x1 + 56), oben = 86, unten = bh - 40;
  const spalte = (l) => { l.sort((p, q) => p.y - q.y); let y = oben - 30; for (const p of l) { p.ly = Math.max(p.y, y + 30); y = p.ly; } let b = unten + 30; for (const p of [...l].reverse()) { p.ly = Math.min(p.ly, b - 30); b = p.ly; } };
  const ob = punkte.filter((p) => p.seite === 'oben'), rest = punkte.filter((p) => p.seite !== 'oben');
  const li = rest.filter((p) => (p.seite ? p.seite === 'links' : p.x < mittex)), re = rest.filter((p) => !li.includes(p)); spalte(li); spalte(re);
  ob.sort((p, q) => p.x - q.x); { let x = -1e9; const zy = Math.max(oben - 8, y0 - 26); for (const p of ob) { p.lx = Math.max(p.x, x + 92); x = p.lx; p.ly = zy; } }
  const breit = (t) => String(t).length * 7.2 + 16;
  for (const p of li) p.lr = Math.max(links, 16 + breit(p.text));
  for (const p of re) p.ll = Math.min(re0, bw - 16 - breit(p.text));
  for (const p of ob) { const h = breit(p.text) / 2; p.lx = Math.min(Math.max(p.lx, 16 + h), bw - 16 - h); }
  o.innerHTML = `<svg class="b-linien" viewBox="0 0 ${bw} ${bh}">${[...li.map((p) => [p, p.lr]), ...re.map((p) => [p, p.ll])].map(([p, lx]) => `<line x1="${p.x}" y1="${p.y}" x2="${lx}" y2="${p.ly}"/><circle cx="${p.x}" cy="${p.y}" r="2.6"/>`).join('')}${ob.map((p) => `<line x1="${p.x}" y1="${p.y}" x2="${p.lx}" y2="${p.ly}"/><circle cx="${p.x}" cy="${p.y}" r="2.6"/>`).join('')}</svg>`
    + li.map((p) => `<span class="b-marke" style="right:${bw - p.lr}px;top:${p.ly}px">${esc(p.text)}</span>`).join('') + re.map((p) => `<span class="b-marke" style="left:${p.ll}px;top:${p.ly}px">${esc(p.text)}</span>`).join('') + ob.map((p) => `<span class="b-marke" style="left:${p.lx}px;top:${p.ly}px;translate:-50% 0">${esc(p.text)}</span>`).join('');
}

// ── Rechts auf der Bühne: Bedienen, Bilder, Einzelheiten, Verwendung ──
function rechtsBauen() {
  const a = A.find((x) => x.id === st.sel), r = c.rechts; if (!a) { r.innerHTML = ''; return; }
  const tab = (id, n) => `<button class="tab${reiter === id ? ' on' : ''}" data-r="${id}">${n}</button>`;
  r.innerHTML = `<div class="ph a-reiter5">${tab('bedienen', 'Bedienen')}${tab('bilder', 'Bilder')}${tab('einzelheiten', 'Einzelheiten')}${tab('verwendung', 'Verwendung')}</div><div class="ins" id="a-ins"></div>`;
  r.querySelector('.ph').onclick = (e) => { const b = e.target.closest('[data-r]'); if (b) { reiter = b.dataset.r; rechtsBauen(); } };
  const i = r.querySelector('#a-ins');
  if (reiter === 'bedienen') bedienen(a, i); else if (reiter === 'bilder') bilder(a, i); else if (reiter === 'einzelheiten') einzelheiten(a, i); else verwendung(a, i);
}
function bedienen(a, i) {
  const w = werte(a.id), F = a.eintrag?.fassungen ?? []; let h = '';
  if (F.length > 1) h += `<div class="zeile"><span>Fassung</span><div class="seg" id="a-fassung">${F.map((f) => `<b data-f="${esc(f.id)}" class="${f.id === w.fassung ? 'on' : ''}">${esc(f.name)}</b>`).join('')}</div></div>`;
  h += `<div class="zeile"><span>Ansicht</span><div class="seg" id="a-blick">${ANSICHTEN.map(([id, n]) => `<b data-v="${id}" class="${w.ansicht === id ? 'on' : ''}">${n}</b>`).join('')}</div></div>`;
  h += `<div class="zeile"><span>Drahtgitter</span><span class="sw${w.draht ? ' on' : ''}" id="a-draht" role="switch"></span></div>`;
  if (a.endung === 'stl') h += `<div class="w-tit">Farbe</div><div class="w-farben" id="a-farbe">${FARBEN.map((f, j) => `<button data-i="${j}" title="${f ?? 'aus dem Eintrag'}" class="${(w.farbe ?? null) === f ? 'on' : ''}" style="background:${f ?? (a.eintrag?.farbe ?? 'var(--f4)')}"></button>`).join('')}</div>`;
  if (a.eintrag?.marken?.length) h += `<div class="zeile"><span>Anker zeigen</span><span class="sw${ankerAn ? ' on' : ''}" id="a-anker" role="switch"></span></div>`;
  h += `<div class="w-aktion"><button class="kn" id="a-finder">Im ${dateiManager} zeigen</button><button class="kn" id="a-mitte">Ansicht zurücksetzen</button></div>`;
  i.innerHTML = h;
  i.querySelector('#a-fassung')?.addEventListener('click', (e) => { const f = e.target.closest('[data-f]'); if (!f || f.dataset.f === w.fassung) return; i.querySelectorAll('#a-fassung b').forEach((x) => x.classList.toggle('on', x === f)); fassungWechseln(a, f.dataset.f); });
  i.querySelector('#a-blick').onclick = (e) => { const v = e.target.closest('[data-v]'); if (!v || !griff) return; w.ansicht = v.dataset.v; i.querySelectorAll('#a-blick b').forEach((x) => x.classList.toggle('on', x === v)); ansichtSetzen(w.ansicht); };
  i.querySelector('#a-draht').onclick = (e) => { if (!griff) return; w.draht = !w.draht; e.target.classList.toggle('on', w.draht); materialien((m) => { m.wireframe = w.draht; }); B.render(); };
  i.querySelector('#a-farbe')?.addEventListener('click', (e) => { const x = e.target.closest('[data-i]'); if (!x || !griff) return; w.farbe = FARBEN[+x.dataset.i]; i.querySelectorAll('#a-farbe button').forEach((y) => y.classList.toggle('on', y === x)); materialien((m) => m.color?.set(w.farbe ?? a.eintrag?.farbe ?? '#b9bdc5')); B.render(); });
  i.querySelector('#a-anker')?.addEventListener('click', (e) => { ankerAn = !ankerAn; e.target.classList.toggle('on', ankerAn); marken(); });
  i.querySelector('#a-finder').onclick = () => tun(a.id, 'finder');
  i.querySelector('#a-mitte').onclick = () => { if (!B?.jetzt) return; w.ansicht = 'schraeg'; const k = buehneEintrag(a).buehne; if (k?.ort) B.blick(k, B.jetzt); else rahmen(); B.render(); i.querySelectorAll('#a-blick b').forEach((x) => x.classList.toggle('on', x.dataset.v === 'schraeg')); };
}
// Bilder: die Standbilder (<name>.vorschau*.png|jpg|svg), ein Klick zeigt das Bild groß, ← → blättern, Esc schließt
function bilder(a, i) {
  const l = (a.bilder ?? []).map((b) => ({ ...b, info: groesse(b.groesse) }));
  i.innerHTML = `<h4>Standbilder<span>${l.length}</span></h4>${l.length ? `<div class="a-bilder">${l.map((d, k) => `<button class="a-bild" data-k="${k}" title="${esc(d.titel)}"><img alt="" loading="lazy" src="${esc(d.src)}"><span>${esc(d.titel)}</span></button>`).join('')}</div>` : `<div class="w-text">Noch keine Standbilder. Leg neben das Modell Bilder namens ${esc(a.name)}.vorschau.png oder ${esc(a.name)}.vorschau-oben.png.</div>`}<div class="w-aktion"><button class="kn" id="a-bfinder">Im ${dateiManager} zeigen</button></div>`;
  i.querySelector('.a-bilder')?.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) gross(l, +b.dataset.k); });
  i.querySelector('#a-bfinder').onclick = () => tun(a.id, 'finder');
}
function gross(l, k) {
  const f = c.mitte.querySelector('#a-buehne') ?? c.mitte; if (!f || !l.length) return; grossZu();
  f.insertAdjacentHTML('beforeend', `<div class="a-gross"><div class="a-gross-kopf"><b></b><span class="w"></span><span class="sp"></span><button class="ico" data-g="-1" title="Voriges Bild (←)">${sym('step-back')}</button><button class="ico" data-g="1" title="Nächstes Bild (→)">${sym('step-forward')}</button><button class="kn klein" data-g="zu">Schließen</button></div><div class="a-gross-bild"><img alt=""></div></div>`);
  const el = f.querySelector('.a-gross');
  const zeig = () => { k = (k + l.length) % l.length; const d = l[k]; el.querySelector('img').src = d.src; el.querySelector('b').textContent = d.titel; el.querySelector('.w').textContent = [`${k + 1} von ${l.length}`, d.info].filter(Boolean).join(' · '); c.rechts.querySelectorAll('.a-bild').forEach((x) => x.classList.toggle('on', +x.dataset.k === k)); };
  el.querySelector('.a-gross-kopf').onclick = (e) => { e.stopPropagation(); const g = e.target.closest('[data-g]')?.dataset.g; if (g === 'zu') grossZu(); else if (g) { k += +g; zeig(); } };
  grossTaste = (e) => { if (e.target.closest?.('input, textarea')) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); grossZu(); } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); k += e.key === 'ArrowLeft' ? -1 : 1; zeig(); } };
  document.addEventListener('keydown', grossTaste, true); zeig();
}
function grossZu() { c?.mitte.querySelector('.a-gross')?.remove(); c?.rechts.querySelectorAll('.a-bild.on').forEach((x) => x.classList.remove('on')); if (grossTaste) { document.removeEventListener('keydown', grossTaste, true); grossTaste = null; } }
function einzelheiten(a, i) {
  const e = a.eintrag ?? {};
  let h = `<h4>${esc(a.name)}</h4>${e.beschreibung ? `<div class="w-text">${esc(e.beschreibung)}</div>` : ''}${zeile('Art', esc(e.art ?? 'Modell'))}${zeile('Format', esc(format(a)))}`;
  for (const [x, y] of e.masse ?? []) h += zeile(esc(x), esc(y));
  if ((e.fassungen?.length ?? 0) > 1) h += zeile('Fassungen', e.fassungen.map((f) => esc(f.name)).join(', '));
  if (griff && offen) { const s = B.jetzt?.wurzel ? (() => { let n = 0, d = 0; B.jetzt.wurzel.traverse((o) => { if (o.isMesh) { n++; d += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; } }); return [n, Math.round(d)]; })() : [0, 0];
    h += zeile('Teile', s[0]) + zeile('Dreiecke', s[1].toLocaleString('de-AT')) + zeile('Anker', griff.anker.size); }
  h += zeile('Herkunft', esc(herkunft(a))) + zeile('Ordner', esc(ortVon(a)));
  h += `<div class="w-tit">Dateien</div>${(a.dateien ?? [{ name: a.datei, groesse: a.groesse }]).map((d) => `<div class="w-datei"><span>${esc(d.name)}</span><span>${groesse(d.groesse)}</span></div>`).join('')}`;
  h += e.eintrag ? '' : `<div class="w-text">Name, Art, Maße und Anker kommen aus einer Datei ${esc(a.name)}.asset.json neben dem Modell (Format in werkzeuge/bestand.mjs).</div>`;
  i.innerHTML = h;
}
function verwendung(a, i) {
  const V = a.eintrag?.verwendet ?? [];
  i.innerHTML = `<h4>Verwendet in</h4>${V.length ? V.map((n) => `<div class="w-text" style="color:var(--ink)">${esc(n)}</div>`).join('') : '<div class="w-text">Noch nirgends.</div>'}<div class="w-tit">Im Code deiner Engine</div><pre class="w-code">${esc(`/datei/assets/${a.id.split('/').map(encodeURIComponent).join('/')}`)}</pre><button class="kn klein" id="a-kopie" style="align-self:flex-start">Kopieren</button><div class="w-text">Die Engine liefert die Datei unter dieser Adresse aus. Wo es verwendet wird, steht in <code>verwendet</code> in ${esc(a.name)}.asset.json.</div>`;
  i.querySelector('#a-kopie').onclick = async (e) => { try { await navigator.clipboard.writeText(i.querySelector('.w-code').textContent); e.target.textContent = 'Kopiert'; } catch { e.target.textContent = 'Geht hier nicht'; } setTimeout(() => { e.target.textContent = 'Kopieren'; }, 1500); };
}

// ── Einstellungen ──
const kurzOrdner = (p) => { const t = String(p ?? '').split(/[\\/]/).filter(Boolean); return t.length > 2 ? `…/${t.slice(-2).join('/')}` : p; };
// Modell-Namen: aus den Listen der Motoren (GET /api/app/agent: von Claude Code und Codex selbst); MODELLE nur, solange sie fehlen
const MODELLE = { opus: 'Claude Opus', sonnet: 'Claude Sonnet', haiku: 'Claude Haiku' };
const claudeListe = () => (AGENT?.modelle?.claude ?? Object.keys(MODELLE)).map((m) => (typeof m === 'string' ? { id: m, name: MODELLE[m] ?? m, haupt: true } : m));
const modellName = (id) => claudeListe().find((m) => m.id === id)?.name ?? (AGENT?.modelle?.codex ?? []).find((m) => m.id === id)?.name ?? MODELLE[id] ?? id;
const DENKEN = { '': 'Standard', low: 'Wenig', medium: 'Mittel', high: 'Hoch', xhigh: 'Sehr hoch', max: 'Maximal', ultra: 'Ultra' };
// Rechte für neue Gespräche
const RECHTE = { lesen: 'Nur lesen', fragen: 'Fragen', aendern: 'Änderungen erlauben', selbst: 'Arbeitet selbst', alles: 'Alles erlauben' };
function claudeHinweis(e) {
  const a = e.agent, win = a.system === 'windows';
  if (a.claude.gefunden && a.codex.gefunden) return 'Claude Code und Codex treiben den Agent-Chat (Knopf „Agent“ unten rechts). Angemeldet wird im Terminal; ob die Anmeldung gilt, zeigt das erste Gespräch.';
  const teile = [];
  if (!a.claude.gefunden) teile.push(`<b>Claude Code fehlt.</b> Einrichten: ${win ? 'in PowerShell <code>irm https://claude.ai/install.ps1 | iex</code>' : 'im Terminal <code>curl -fsSL https://claude.ai/install.sh | bash</code>'}, dann <code>claude</code> starten und mit dem eigenen Claude-Konto anmelden. Liegt es woanders, CLAUDE_BIN auf das Programm setzen.`);
  if (!a.codex.gefunden) teile.push('<b>Codex fehlt</b> (zweiter Motor, wahlweise): <code>npm i -g @openai/codex</code>, dann <code>codex login</code>. Liegt es woanders, CODEX_BIN setzen.');
  return `${teile.join(' ')} Danach die Engine neu laden.`;
}
async function einstellungenHolen() { [EIN, AGENT] = await Promise.all([api('/api/app/einstellungen').catch(() => null), api('/api/app/agent').catch(() => null)]); }
function einstellungenSeite() {
  if (!EIN) { c.mitte.innerHTML = `<div class="bib-m">${kopf('Einstellungen', 'Lädt …')}</div>`; c.mitte.dataset.seite = st.seite; einstellungenHolen().then(() => { if (c && st.seite === 'einstellungen' && !offen) mitte(); }); return; }
  const e = EIN, z = (ic, farbe, lab, wert, extra = '') => `<div class="bib-z"${extra}>${ic ? `<span class="sym ${farbe}">${sym(ic)}</span>` : '<span class="sym leer"></span>'}<span class="lab">${lab}</span><span class="w">${wert}</span></div>`;
  const ok = (t, gut = true) => `${t}${sym(gut ? 'circle-check' : 'circle-x', gut ? 'ok' : 'nein')}`;
  const gr = (t, inhalt, fuss = '') => `<div><div class="bib-gt">${t}</div><div class="bib-gruppe">${inhalt}</div>${fuss ? `<div class="bib-fuss">${fuss}</div>` : ''}</div>`;
  const a = e.agent, v = a.vorgabe, codexL = AGENT?.modelle?.codex ?? [], claudeL = claudeListe();
  const bekannt = claudeL.some((m) => m.id === v.modell) || codexL.some((m) => m.id === v.modell);
  const claudeOpt = (l) => l.map((m) => `<option value="${esc(m.id)}"${m.id === v.modell ? ' selected' : ''}${a.claude.gefunden ? '' : ' disabled'}${m.beschreibung ? ` title="${esc(m.beschreibung)}"` : ''}>${esc(m.name)}</option>`).join('');
  const claudeRest = claudeL.filter((m) => !m.haupt);
  const wahl = `<select class="bib-wahl" id="a-modell"><optgroup label="Claude Code">${claudeOpt(claudeL.filter((m) => m.haupt))}</optgroup>${claudeRest.length ? `<optgroup label="Claude Code · weitere Fassungen">${claudeOpt(claudeRest)}</optgroup>` : ''}${codexL.length ? `<optgroup label="Codex">${codexL.map((m) => `<option value="${esc(m.id)}"${m.id === v.modell ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</optgroup>` : ''}${bekannt ? '' : `<option value="${esc(v.modell)}" selected>${esc(v.modell)}</option>`}</select>`;
  const stufen = ['', 'low', 'medium', 'high', 'xhigh', 'max'], denk = `<select class="bib-wahl" id="a-denken">${stufen.map((s) => `<option value="${s}"${s === (v.denken ?? '') ? ' selected' : ''}>${DENKEN[s]}</option>`).join('')}</select>`;
  // Konto wie in T3 (ClaudePrivat, ClaudeTeam …) und Rechte für neue Gespräche
  const kontoW = `<select class="bib-wahl" id="a-konto"${a.claude.gefunden ? '' : ' disabled'}>${(a.konten ?? []).map((k) => `<option value="${esc(k.id)}"${k.id === v.konto ? ' selected' : ''}>${esc(k.t3)} (${esc(k.id)})</option>`).join('')}</select>`;
  const rechteW = `<select class="bib-wahl" id="a-rechte">${(a.rechte ?? Object.keys(RECHTE)).map((r) => `<option value="${r}"${r === (v.modus ?? 'fragen') ? ' selected' : ''}>${esc(RECHTE[r] ?? r)}</option>`).join('')}</select>`;
  const wz = (w) => (w.gefunden ? ok(w.version ? esc(w.version) : 'gefunden') : ok('fehlt', false)), tt = (w) => (w.pfad ? ` title="${esc(w.pfad)}"` : '');
  const u = e.updates, stand = u.stand ? `vom ${datum(Date.parse(u.stand))}` : '–';
  const links = `<div class="bib-sp">
    ${gr('Agent-Chat · Sprachmodell', z('brain', '', 'Anbieter', esc(a.anbieter)) + z('', '', 'Modell', wahl) + z('', '', 'Denkstufe', denk) + z('', '', 'Konto', kontoW) + z('', '', 'Rechte', rechteW)
      + z('', '', 'Claude Code', a.claude.gefunden ? ok('gefunden') : ok('fehlt', false), tt(a.claude)) + z('', '', 'Codex', a.codex.gefunden ? ok('gefunden') : ok('fehlt', false), tt(a.codex)),
      `${claudeHinweis(e)} Modell, Denkstufe, Konto und Rechte gelten für neue Gespräche; im Chat wählst du sie je Gespräch unten. Konten wie in T3, Codex hat seine eigene Anmeldung. ${v.quelle === 'einstellungen' ? `Die Wahl steht in ausgabe/einstellungen.json und gilt vor engine.json (${esc(a.engineVorgabe.modell ? modellName(a.engineVorgabe.modell) : '–')}, ${esc(DENKEN[a.engineVorgabe.denken ?? ''] ?? a.engineVorgabe.denken)}). <a href="#" id="a-zurueck-vorgabe">Zurück zur Vorgabe</a>` : 'Die Vorgabe kommt aus engine.json (agent.modell, agent.denken); eine Wahl hier gilt nur für diesen Rechner.'}`)}
    ${gr('Updates', z('refresh-cw', '', 'Quelle', u.remotes.length ? u.remotes.map((r) => `${esc(r.name)} · ${esc(r.repo)}`).join(', ') : u.git ? 'kein Remote' : 'Git fehlt') + z('', '', 'Stand', esc(stand)) + z('', '', 'Zweig', esc(u.zweig ?? '–')),
      `Hier kommt die Engine über Git. Holen mit <code>git pull</code>, vor der Arbeit${N.du(' ({s} Regel)', '')}.`)}
  </div>`;
  const W2 = e.werkzeuge, O = e.ordner;
  const rechtsSp = `<div class="bib-sp">
    ${gr('Werkzeuge', z('wand-sparkles', 'or', 'Node', wz(W2.node), tt(W2.node)) + z('', '', 'Git', wz(W2.git), tt(W2.git)) + z('', '', 'Blender', wz(W2.blender), tt(W2.blender)) + z('', '', 'Poppler (PDF-Seiten)', wz(W2.pdftoppm), tt(W2.pdftoppm)),
      'Fehlt eines, die Umgebungsvariable GIT, BLENDER oder PDFTOPPM auf das Programm setzen. Blender braucht „In Blender öffnen“, Poppler die PDF-Seiten in den Notizen.')}
    ${gr('Ordner', z('folder', '', 'Lager', esc(kurzOrdner(O.lager)), ` title="${esc(O.lager)}"`) + z('', '', 'Assets', esc(kurzOrdner(O.assets)), ` title="${esc(O.assets)}"`) + z('', '', 'Lernen', esc(kurzOrdner(O.lernen)), ` title="${esc(O.lernen)}"`) + z('', '', 'Ausgabe', esc(O.ausgabe)) + z('', '', 'Papierkorb', esc(kurzOrdner(O.papierkorb)), ` title="${esc(O.papierkorb)}"`), 'Lager, Assets und Lernen setzt engine.json (ordner.lager, ordner.assets, ordner.lernen), den Papierkorb ENGINE_PAPIERKORB.')}
    ${gr('Rechner', z('cpu', 'gy', 'System', esc(e.rechner.system)) + z('', '', 'Port', String(e.rechner.port)), 'PORT setzt den Port, Vorgabe in engine.json.')}
  </div>`;
  c.mitte.innerHTML = `<div class="bib-m">${kopf('Einstellungen', 'Was in deiner Engine austauschbar ist. Gilt nur für diesen Rechner.')}<div class="bib-spalten">${links}${rechtsSp}</div></div>`;
  c.mitte.dataset.seite = st.seite;
  const m = c.mitte.querySelector('#a-modell'), d = c.mitte.querySelector('#a-denken'), k = c.mitte.querySelector('#a-konto'), r = c.mitte.querySelector('#a-rechte');
  const sichern = () => vorgabeSichern(m.value, d.value, k.value || null, r.value);
  m.onchange = sichern; d.onchange = sichern; k.onchange = sichern; r.onchange = sichern;
  c.mitte.querySelector('#a-zurueck-vorgabe')?.addEventListener('click', (ev) => { ev.preventDefault(); vorgabeSichern(null); });
}
async function vorgabeSichern(modell, denken = '', konto = null, modus = null) {
  try {
    const r = await post('/api/app/einstellungen', { agent: { modell, denken, ...(modell === null ? {} : { konto, modus }) } }), kn = EIN?.agent?.konten?.find((x) => x.id === r.vorgabe.konto);
    // Die Rechte, die sich der Chat zuletzt gemerkt hat (localStorage „agent-modus“, agent-chat.js), weichen der Wahl hier: neue Gespräche nehmen jetzt diese
    try { localStorage.removeItem('agent-modus'); } catch { /* ohne Speicher geht es auch */ }
    c?.toast(`Neue Gespräche: ${modellName(r.vorgabe.modell)}, ${DENKEN[r.vorgabe.denken ?? ''] ?? r.vorgabe.denken}${kn ? `, Konto ${kn.name}` : ''}, ${RECHTE[r.vorgabe.modus] ?? r.vorgabe.modus}${r.vorgabe.quelle === 'engine.json' ? ' (aus engine.json)' : ''}`);
  }
  catch (e) { c?.toast(e.message, 4000); }
  await einstellungenHolen(); if (c && st.seite === 'einstellungen' && !offen) mitte();
}
function hilfe() {
  const punkt = (ic, t, p) => `<div class="punkt"><span class="rund">${sym(ic)}</span><span><b>${t}</b><p>${p}</p></span></div>`;
  c.rechts.innerHTML = `<div class="ph"><button class="tab on">Hilfe</button></div><div class="ins bib-hilfe"><h3>Was ist tauschbar?</h3>
    ${punkt('brain', 'Sprachmodell', 'Der Agent-Chat arbeitet mit Claude Code oder Codex. Modell, Denkstufe, Konto und Rechte für neue Gespräche wählst du hier, im Chat je Gespräch.')}
    ${punkt('wand-sparkles', 'Werkzeuge', 'Node, Git, Blender und Poppler findet die Engine selbst. Fehlt eines, steht hier, wo es hingehört.')}
    ${punkt('folder', 'Ordner', 'Lager, Assets und Lernen liegen, wo engine.json sagt. Was dort liegt, zeigt die Engine von selbst.')}
    <div class="bib-kasten bib-unten"><b>${sym('lock')}Nicht hier</b><p>Schlüssel und Anmeldungen stehen nie in der Engine. Angemeldet wird im Terminal bei Claude Code und Codex.</p></div></div>`;
}

function kopfKnopf() {
  const b = document.getElementById('k-blender'); if (!b) return;
  const a = A.find((x) => x.id === st.sel); b.hidden = !(ist3d(a) && (offen || st.seite === '3d' || st.seite === 'alle'));
  b.onclick = () => { if (ist3d(a)) blenderOeffnen(a); };
}
async function blenderOeffnen(a) {
  try { const r = await post('/api/app/assets/blender', { id: a.id }); c?.toast(r.probe ? 'Probelauf: Blender würde jetzt starten.' : r.blend ? 'Blender öffnet die .blend.' : `Blender startet und importiert ${format(a)}.`, 3500); }
  catch (e) { if (offen) meldung(`<b>${esc(e.message)}</b>`); else c?.toast(e.message, 4500); }
}

async function tun(id, was) {
  try { await post(`/api/app/assets/${was}`, { id }); } catch (e) { c?.toast(e.message === 'nicht gefunden' ? 'Die Datei gibt es nicht mehr.' : e.message, 4000); laden(true); }
}
const ordnerOeffnen = () => post('/api/app/assets/finder', {}).catch((e) => c?.toast(e.message, 4000));
// Andere Seite: Liegt die Auswahl nicht darauf, ist das erste Asset der Seite gewählt
function seiteSetzen(s) {
  if (offen) { offen = false; ladeNr++; griff = null; if (B?.jetzt) B.jetzt.wurzel.visible = false; B?.el.remove(); }
  st.seite = s; const l = s === 'alle' ? A : A.filter((a) => a.art === s);
  if (s !== 'einstellungen' && !l.some((a) => a.id === st.sel)) st.sel = l[0]?.id ?? null;
  if (s === 'einstellungen') EIN = null;   // frisch holen
  sichern(); leiste(); mitte(); rechts(); kopfKnopf();
}
function waehlen(id) {
  st.sel = id; sichern();
  c.mitte.querySelectorAll('[data-a]').forEach((k) => k.classList.toggle('on', k.dataset.a === id));
  rechts(); kopfKnopf();
}
function klicks() {
  c.links.onclick = (e) => {
    if (e.target.closest('#a-ordner')) { ordnerOeffnen(); return; }
    const b = e.target.closest('[data-s]'); if (b && (b.dataset.s !== st.seite || offen)) seiteSetzen(b.dataset.s);
  };
  c.mitte.onclick = (e) => {
    if (offen) return;
    if (e.target.closest('[data-ordner]')) { ordnerOeffnen(); return; }
    const v = e.target.closest('#a-ansicht b[data-v]'); if (v) { st.ansicht = v.dataset.v; sichern(); mitte(); return; }
    const ar = e.target.closest('#a-art [data-art]'); if (ar) { art3d = ar.dataset.art; mitte(); return; }
    const s = e.target.closest('a[data-s]'); if (s) { seiteSetzen(s.dataset.s); return; }
    const k = e.target.closest('[data-a]'); if (k) waehlen(k.dataset.a);
  };
  // Doppelklick: ein 3D-Modell öffnet die Bühne, alles andere geht an sein Programm
  c.mitte.ondblclick = (e) => { if (offen) return; const k = e.target.closest('[data-a]'); if (!k) return; const a = A.find((x) => x.id === k.dataset.a); if (ist3d(a)) { waehlen(a.id); oeffneBuehne(); } else tun(k.dataset.a, 'oeffnen'); };
  c.mitte.oncontextmenu = (e) => {
    if (offen) return;
    const k = e.target.closest('[data-a]'); if (!k) return; e.preventDefault(); waehlen(k.dataset.a);
    const a = A.find((x) => x.id === k.dataset.a);
    menueAuf(e.clientX, e.clientY, ist3d(a) ? [{ text: 'Öffnen', icon: 'box', tun: () => oeffneBuehne() }, { text: 'In Blender öffnen', icon: 'external-link', tun: () => blenderOeffnen(a) }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => tun(a.id, 'finder') }]
      : [{ text: 'Öffnen', icon: 'external-link', tun: () => tun(k.dataset.a, 'oeffnen') }, { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => tun(k.dataset.a, 'finder') }]);
  };
}
// Esc schließt die Bühne (ein großes Bild schließt vorher sein eigener Griff)
const escTaste = (e) => { if (e.key !== 'Escape' || !offen || grossTaste || e.target.closest?.('input, textarea, select, .vl-blatt')) return; e.preventDefault(); schliesseBuehne(); };

// Neu laden, wenn sich der Ordner geändert hat; Auswahl und Bildlauf bleiben, eine offene Bühne bleibt offen
async function laden(immer = false) {
  let d; try { d = await api('/api/app/assets'); } catch (e) { if (c && immer) c.mitte.innerHTML = `<div class="fehlerbox"><b>Assets nicht lesbar</b>${esc(e.message)}</div>`; return; }
  if (!c) return;
  const s = JSON.stringify([d.assets, d.ordner]); if (!immer && s === signatur) return;
  signatur = s; A = d.assets; K = d.kategorien; ordner = d.ordner;
  if (st.seite !== 'alle' && st.seite !== 'einstellungen' && !kat(st.seite)) st.seite = 'alle';
  if (!A.some((a) => a.id === st.sel)) st.sel = (st.seite === 'alle' || st.seite === 'einstellungen' ? A : A.filter((a) => a.art === st.seite))[0]?.id ?? null;
  leiste(); kopfKnopf();
  if (offen) { if (ist3d(A.find((a) => a.id === st.sel))) { if (!immer) rechtsBauen(); } else schliesseBuehne(); return; }
  mitte(); rechts();
}

export default {
  id: 'assets', titel: 'Assets', layout: { links: true, rechts: true },
  async aktivieren(k) {
    c = k; c.links.classList.add('bib-l'); signatur = ''; offen = false; klicks(); document.addEventListener('keydown', escTaste);
    await laden(true); if (!c) return;
    // Aus der Statuszeile (Einzelheiten › Einstellungen …) oder aus der Bildvorschau (?tab=…)
    let auf = false;
    if (k.seite === 'einstellungen' || k.seite === '3d') st.seite = k.seite;
    const P = PTAB.splice(0);   // Bildvorschau nur beim ersten Öffnen, danach gilt die eigene Wahl
    for (const t of P) {
      const a = A.find((x) => x.name === t || x.datei === t || x.id === t);
      if (t === 'einstellungen' || kat(t) || t === 'alle') st.seite = t; else if (t === 'liste' || t === 'gruppen') st.ansicht = t; else if (t === 'offen') auf = true;
      else if (REITER.includes(t)) { reiter = t; auf = true; } else if (a) { st.sel = a.id; if (st.seite === 'alle' && ist3d(a)) st.seite = '3d'; }
    }
    if (k.seite || P.length) { EIN = null; leiste(); mitte(); rechts(); kopfKnopf(); }
    if (auf) await oeffneBuehne();
    takt = setInterval(() => { if (!document.hidden) laden(); }, 5000);
  },
  deaktivieren() { clearInterval(takt); takt = null; document.removeEventListener('keydown', escTaste); grossZu(); ladeNr++; offen = false; griff = null; B?.el.remove(); c?.links.classList.remove('bib-l'); c = null; },
  kopf({ links, rechts: r }) {
    links.insertAdjacentHTML('beforeend', `<label class="suche">${sym('search')}<input id="a-suchfeld" placeholder="In der Bibliothek suchen" autocomplete="off" spellcheck="false"></label>`);
    const f = links.querySelector('#a-suchfeld'); f.value = st.suche;
    f.oninput = () => { st.suche = f.value; if (c) { if (offen) schliesseBuehne(); leiste(); mitte(); } };
    f.onkeydown = (e) => { if (e.key === 'Escape') { f.value = ''; st.suche = ''; if (c) { leiste(); mitte(); } } if (e.key === 'Enter' && st.sel) { const a = A.find((x) => x.id === st.sel); if (ist3d(a)) oeffneBuehne(); else tun(st.sel, 'oeffnen'); } e.stopPropagation(); };
    r.insertAdjacentHTML('beforeend', '<button class="kn haupt" id="k-blender" hidden>In Blender öffnen</button>');
    kopfKnopf();
  },
  sicht: () => {
    const a = A.find((x) => x.id === st.sel), k = kat(st.seite);
    if (st.seite === 'einstellungen') return 'Seite Einstellungen (Agent-Chat, Updates, Werkzeuge, Ordner, Rechner)';
    return [`Seite ${k?.name ?? 'Alle'} (${st.seite === 'alle' ? sichtbar().length : sichtbar().filter((x) => x.art === st.seite).length} Assets${st.seite === 'alle' ? `, ${st.ansicht === 'liste' ? 'Liste' : 'Gruppen'}` : ''})`, st.suche && `Suche „${st.suche}“`,
      a && `gewählt „${a.datei}“ (${kat(a.art)?.name ?? a.art}${a.beispiel ? ', Beispiel' : ''})`, offen && `3D-Bühne offen, Reiter ${reiter}`].filter(Boolean).join(', ');
  },
};
// Für Prüfungen in der Seite: Bühne bereit, Prüfbild, Anzahl gezeichneter Bilder und Marken
window.assetsPruefung = { bereit: () => !!griff && !!B && offen, bild: () => B?.pruefbild(), bilder: () => B?.bilder ?? 0, marken: () => document.querySelectorAll('.b-marke').length, oeffneBuehne, schliesseBuehne, waehle };

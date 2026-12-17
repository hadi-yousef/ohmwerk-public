// Geprüfte 3D-Modelle statt prozeduraler Körper. Welche .glb zu welchem Katalogtyp passt und wie sie in den Rahmen von Ohmwerk
// kommt, steht in bauteile/modelle.json (Prüfung und Rechenweg: docs/MODELLE.md). Ohne passendes Modell bleibt es beim Körper aus teile3d.js.
// Rahmen wie teile3d.js und raster.js: Ursprung im Loch von Pin 1 auf der Trägeroberfläche, +x Richtung dx, +z Richtung dz, y oben, mm.
// Die Dateien liegen in den Assets von Ohmwerk (werkzeuge/modelle.mjs kopiert sie), der Server liefert sie unter /datei/assets/e/<pfad>.
// Eigene Modelle von Ohmwerk (wurzel „ohmwerk“, gebaut in modelle/blender/) liegen im Git unter bauteile/modelle/, Weg /datei/modelle/<pfad>.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fassungFuer, freiFassungFuer, freiUmriss, freiAnkerWelt, freiRichtung, lageWelt, hatSeparateBeine, lageAusPins } from './modellmass.js';

let WURZEL = '/datei/assets/e/';   // der Server nennt die Wurzel (modelle.basis): eigene Assets oder, im Paket, Beispiel-Assets
let DATEN = null, laden = null;
const CACHE = new Map();   // URL der .glb → Promise des geladenen glTF (einmal je Datei)
const loader = new GLTFLoader();

// Daten aus bauteile/modelle.json setzen (etwa mit der Antwort, die auch den Katalog bringt)
export function modelleSetzen(daten) { DATEN = daten && Array.isArray(daten.modelle) ? daten : null; laden = null; if (typeof daten?.basis === 'string' && /^\/datei\/assets\/[eb]\/$/.test(daten.basis)) WURZEL = daten.basis; }
// Sonst einmal holen: erwartet { modelle: <Inhalt von bauteile/modelle.json> } unter url
export function modelleLaden(url = '/api/app/ohm/bauteile?nur=katalog') {
  if (DATEN) return Promise.resolve(DATEN);
  laden ??= fetch(url).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.modelle) modelleSetzen(d.modelle); return DATEN; }).catch(() => null);
  return laden;
}

// Wurzel je Datei aus der Antwort des Servers: Assets (e, b) oder die eigenen Modelle von Ohmwerk unter /datei/modelle/
export const glbUrl = (pfad) => {
  const basis = DATEN?.quellen?.[pfad];
  return (/^\/datei\/(assets\/[eb]|modelle)\/$/.test(basis) ? basis : WURZEL) + String(pfad).split('/').map(encodeURIComponent).join('/');
};
function holen(url) {
  if (!CACHE.has(url)) CACHE.set(url, loader.loadAsync(url).catch((e) => { CACHE.delete(url); throw e; }));
  return CACHE.get(url);
}

// Einige exportierte Metallteile haben ohne Rauheitswert den glTF-Standard 1.
// Nur deren Darstellung im Studiolicht korrigieren. Texturen und vorgegebene Oberflächen bleiben erhalten.
function werkstoff(vorlage) {
  const m = vorlage.clone();
  if (m.metalness === 1 && m.roughness === 1 && !m.roughnessMap && !m.metalnessMap) {
    if (/^Poti (Welle|Rahmen|Buchse|Kappe)$/.test(m.name)) m.roughness = 0.32;
    else if (/\b(Bein|Beine|Draht|Anschluss|Pins?)\b/i.test(m.name)) m.roughness = 0.4;
  }
  return m;
}

// Modell für einen Katalogtyp oder null. w: Werte-Leser wie in szene.js (w.zahl(name)); nötig, wo das Modell nur bei einem Wert passt
// (Farbringe des Widerstands, Aufdruck des Kondensators). Ergebnis: Gruppe im Rahmen von Ohmwerk, noch nicht in der Welt (dafür aufPins).
export async function modellFuer(typ, katalogEintrag, w = null) {
  const daten = DATEN ?? (await modelleLaden());
  const treffer = daten && fassungFuer(daten, typ, (n) => w?.zahl?.(n) ?? katalogEintrag?.werte?.[n]?.wert ?? null);
  if (!treffer) return null;
  const { modell, fassung } = treffer, e = fassung.einbau;
  let gltf; try { gltf = await holen(glbUrl(fassung.glb)); } catch { return null; }   // fehlt die Datei, bleibt der prozedurale Körper
  const innen = gltf.scene.clone(true), ausblenden = new Set(e.ausblenden ?? []);
  innen.traverse((o) => {
    if (ausblenden.has(o.name)) o.visible = false;
    if (o.isMesh) { o.userData.geteilteGeometrie = true; o.material = Array.isArray(o.material) ? o.material.map(werkstoff) : werkstoff(o.material); o.castShadow = true; o.receiveShadow = true; }   // eigene Werkstoffe: Tönen und Leuchten trifft nur dieses Teil
  });
  innen.scale.setScalar(modell.skalierung_auf_mm ?? 1000);   // glTF in Metern → mm
  const dreh = new THREE.Group(); dreh.rotation.y = ((e.drehung_y_grad ?? 0) * Math.PI) / 180; dreh.add(innen);
  dreh.position.set(...(e.versatz_mm ?? [0, 0, 0]));
  const g = new THREE.Group(); g.add(dreh);
  g.userData.modell = { id: modell.id, fassung: fassung.id, glb: fassung.glb, kappen: e.beine_kappen_unter_traeger_mm ?? null };
  if (fassung.leuchten) g.userData.leuchten = leuchtenFuer(g, fassung.leuchten);
  return g;
}

// Modell für ein Teil neben dem Träger (Katalog „frei“) oder null: dieselbe .glb wie im Bereich Bauteile, aufgestellt nach
// modellmass.js freiUmriss (Unterkante auf dem Tisch, Mitte des Umrisses im Ursprung). Auf die Lage setzt es aufLage.
export async function freiModellFuer(typ) {
  const daten = DATEN ?? (await modelleLaden());
  const t = daten && freiFassungFuer(daten, typ), u = t && freiUmriss(t.fassung); if (!u) return null;
  const { modell, fassung } = t;
  let gltf; try { gltf = await holen(glbUrl(fassung.glb)); } catch { return null; }
  const innen = gltf.scene.clone(true);
  innen.traverse((o) => { if (o.isMesh) { o.userData.geteilteGeometrie = true; o.material = Array.isArray(o.material) ? o.material.map(werkstoff) : werkstoff(o.material); o.castShadow = true; o.receiveShadow = true; } });
  innen.scale.setScalar(modell.skalierung_auf_mm ?? 1000);
  const dreh = new THREE.Group(); dreh.rotation.y = ((fassung.frei.drehung_y_grad ?? 0) * Math.PI) / 180; dreh.add(innen); dreh.position.set(...u.versatz);
  const g = new THREE.Group(); g.add(dreh);
  g.userData.modell = { id: modell.id, fassung: fassung.id, glb: fassung.glb, frei: true };
  g.userData.fassung = fassung;
  return g;
}
// Freies Modell auf teil.lage stellen und je Pin eine Zuleitung vom Anker ins Loch legen. pins: Weltpunkte der Löcher (szene.js punkt),
// zuleitung(von, richtung, laenge, nach, farbe, koerper): Schlauch aus teile3d.js. Anker aus frei.anker_mm (gemessen, modellmass.js), Richtung aus
// modellmass.js freiRichtung. Ergebnis: Gruppe ohne eigene Lage mit dem gestellten Modell und den Zuleitungen (Weltpunkte).
export function aufLage(g, teil, pins, zuleitung, farben) {
  const f = g?.userData?.fassung, l = teil.lage ?? {}, u = f && freiUmriss(f), anker = u && freiAnkerWelt(f, l); if (!anker) return null;
  g.position.set(Number(l.x) || 0, Number(l.y) || 0, Number(l.z) || 0); g.rotation.y = ((Number(l.drehung) || 0) * Math.PI) / 180; g.updateMatrixWorld(true);
  const w = g.rotation.y, null0 = lageWelt(l, [0, 0, 0]);
  const koerper = { cx: g.position.x, cz: g.position.z, ux: Math.cos(w), uz: -Math.sin(w), hl: u.laenge / 2, hb: u.breite / 2, oben: (Number(l.y) || 0) + u.hoehe };
  const aussen = new THREE.Group(); aussen.add(g); aussen.userData.modell = g.userData.modell; aussen.userData.zuleitungen = {};
  for (const [pin, p] of Object.entries(anker)) {
    const ziel = pins[pin], rt = freiRichtung(f, pin); if (!ziel || !rt) continue;
    const e = lageWelt(l, rt.r), richtung = { x: e.x - null0.x, y: e.y - null0.y, z: e.z - null0.z };   // nur gedreht, nicht verschoben
    const z = zuleitung(new THREE.Vector3(p.x, p.y, p.z), richtung, rt.laenge, ziel, farben[f.frei.farben?.[pin]] ?? farben.rot, koerper);
    aussen.add(z); aussen.userData.zuleitungen[pin] = z.userData.punkte ?? null;
  }
  return aussen;
}

// Gruppe aus modellFuer an die Weltpunkte der Pins setzen (gleiche Pins wie bauteilKoerper in teile3d.js). Beine, die unter dem Träger
// herausragen würden, kappt eine Schnittebene so tief wie die Steckbrücken (leitung.js TIEF); dafür braucht der Renderer localClippingEnabled.
export function aufPins(g, katalogEintrag, pins) {
  const lage = lageAusPins(katalogEintrag?.pins, pins); if (!lage) return null;
  g.position.set(lage.ort.x, lage.ort.y, lage.ort.z); g.rotation.y = lage.winkel;
  const k = g.userData.modell?.kappen;
  if (typeof k === 'number') {
    const ebene = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(lage.ort.y - k));   // behält y ≥ Oberfläche − k
    g.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) m.clippingPlanes = [ebene]; });
  }
  return g;
}

// Das Modell steht bereits auf den Pins. Flansch auf die Zielhöhe setzen und beide
// Austritte mit den berechneten Beinen abgleichen, bevor wir den geraden Draht entfernen.
export function aufGebogeneBeine(modell, ersatz) {
  if (!hatSeparateBeine(modell.userData.modell)) return null;
  const gerade = modell.getObjectByName('Beine'), flansch = modell.getObjectByName('ANKER_FLANSCH');
  const beine = ['A', 'K'].map((pin) => ersatz.getObjectByName('Bein_' + pin));
  if (!gerade || !flansch || beine.some((b) => !b?.userData.anschluss)) return null;
  const [a, k] = beine.map((b) => new THREE.Vector3().copy(b.userData.anschluss));
  const mitte = a.clone().lerp(k, 0.5), delta = mitte.sub(flansch.getWorldPosition(new THREE.Vector3()));
  modell.position.add(delta);
  for (const [pin, ziel] of [['A', a], ['K', k]]) {
    const anker = modell.getObjectByName('AUSTRITT_' + pin);
    if (!anker) return null;
    // Der Austritt liegt unter dem Flansch im kleinen Sockel. Der Draht reicht bis in den Sockel.
    const p = anker.getWorldPosition(new THREE.Vector3());
    if (Math.hypot(p.x - ziel.x, p.z - ziel.z) > 0.01 || p.y > ziel.y + 0.01) return null;
  }
  gerade.removeFromParent();
  for (const pin of ['A', 'K']) modell.getObjectByName('SPITZE_' + pin)?.removeFromParent();
  const g = new THREE.Group();
  g.add(modell, ...beine);
  g.userData = { ...modell.userData, gebogen: true };
  return g;
}

// Leuchten wie in der Modellsammlung (led-5mm.asset.js): Emission auf Gehäuse und Chip in der Lichtfarbe, Stärke nach Anteil am Strom
function leuchtenFuer(g, l) {
  const muster = new RegExp(l.materialien ?? 'Gehaeuse|Chip'), farbe = new THREE.Color(l.farbe);
  return (anteil) => {
    const s = Math.max(0, Math.min(1.2, anteil));
    g.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (!muster.test(m.name) || !('emissive' in m)) continue;
      m.emissive.copy(s > 0 ? farbe : new THREE.Color(0)); m.emissiveIntensity = s * l.staerke * (/Chip/.test(m.name) ? l.faktor_chip : l.faktor_gehaeuse); } });
  };
}

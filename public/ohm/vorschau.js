// Vorschaubilder der Bauteile: jedes Teil auf einem kleinen Stück Steckbrett, gerendert mit derselben Szene wie die Werkbank,
// einmal je Typ und Erscheinung (hell, dunkel) im Speicher. Teile neben dem Brett (Batterie, Netzteil) stehen daneben mit ihren Zuleitungen.
import { Box3 } from 'three';
import { Werkbank3D, werteLeser } from './szene.js';
import { fussabdruck, STECKBRETTER } from './raster.js';
import { modelleLaden, glbUrl } from './modelle3d.js';
import { fassungFuer, freiFassungFuer, freiUmriss, freiAnkerWelt } from './modellmass.js';
import { traegerMasse } from './raster.js';

let buehne = null; const CACHE = new Map();
// Teil neben dem Brett: jeder Pin in ein eigenes Loch (abwechselnd Reihe a und j ab Spalte 3), mit Modell so gedreht, dass die Anker zum Brett zeigen,
// und mit 8 mm Abstand links neben das Brett gestellt. Ohne Modell wie bisher 55 mm links, quer.
function freiDaneben(e, t, daten) {
  const pins = Object.fromEntries((e.pins ?? []).map((p, i) => [p.name, `S1:${i % 2 ? 'j' : 'a'}${3 + 2 * Math.floor(i / 2)}`]));
  const f = daten && freiFassungFuer(daten, e.typ)?.fassung, u = f && freiUmriss(f);
  if (!u) return { lage: { x: -55, z: 0, drehung: 90 }, pins };
  const mitteX = (d) => { const A = Object.values(freiAnkerWelt(f, { x: 0, z: 0, drehung: d }) ?? {}); return A.length ? A.reduce((s, q) => s + q.x, 0) / A.length : 0; };
  const drehung = [90, 0, 180, 270].reduce((b, d) => (mitteX(d) > mitteX(b) + 0.01 ? d : b), 90), quer = drehung % 180 !== 0;
  return { lage: { x: -(traegerMasse(t).breite / 2 + 8 + (quer ? u.breite : u.laenge) / 2), z: 0, drehung }, pins };
}
export const miniAufbau = (e, daten = null) => {
  if (!e.modell) return { traeger: [{ id: 'S1', ...e, art: e.art, name: e.name, lage: { x: 0, z: 0 } }], bauteile: [], leitungen: [] };
  const t = { id: 'S1', art: 'steckbrett-170', name: 'Vorschau', lage: { x: 0, z: 0 } }, b = { id: 'X1', typ: e.typ, modell: e.modell, werte: {}, pins: {}, zustand: e.zustand };
  if (e.frei) { const d = freiDaneben(e, t, daten); b.lage = d.lage; b.pins = d.pins; }
  else {
    // Gleiche Lochsuche wie beim Einsetzen. Der Mittelsteg überspringt zwei Rasterplätze.
    const dx = e.pins.map((p) => p.dx ?? 0), dz = e.pins.map((p) => p.dz ?? 0);
    const quer = Math.max(...dz) !== Math.min(...dz);
    for (const [art, { spalten }] of Object.entries(STECKBRETTER).sort((a, b) => a[1].spalten - b[1].spalten)) {
      if (Math.max(...dx) - Math.min(...dx) >= spalten) continue;
      t.art = art;
      const x = Math.round((spalten + 1 - Math.min(...dx) - Math.max(...dx)) / 2);
      const mitte = -(Math.min(...dz) + Math.max(...dz)) / 2;
      const reihen = [...'abcdefghij'];
      const abstand = (r) => Math.abs(('abcdefghij'.indexOf(r) - (r < 'f' ? 5.5 : 3.5)) - mitte);
      if (quer) reihen.sort((a, b) => abstand(a) - abstand(b)); else reihen.unshift('c');
      let pins;
      for (const r of reihen) {
        pins = fussabdruck(t, r + x, e.pins);
        if (pins) break;
      }
      if (!pins) continue;
      b.pins = Object.fromEntries(Object.entries(pins).map(([name, loch]) => [name, 'S1:' + loch]));
      break;
    }
  }
  return { traeger: [t], bauteile: [b], leitungen: [] };
};
// Eine Szene für alle Bilder: Aufrufe laufen nacheinander (sonst rendert ein Aufruf die Szene eines anderen)
let reihe = Promise.resolve();
export function vorschau(e, katalog, o = {}) { const p = reihe.then(() => bild(e, katalog, o)); reihe = p.catch(() => {}); return p; }
async function bild(e, katalog, { breite = 360, hoehe = 220, dunkel = matchMedia('(prefers-color-scheme: dark)').matches } = {}) {
  const daten = e.modell ? await modelleLaden() : null;
  const w = werteLeser({ werte: {} }, e);
  const f = fassungFuer(daten, e.typ, w.zahl)?.fassung ?? (e.frei ? freiFassungFuer(daten, e.typ)?.fassung : null);
  const k = JSON.stringify([e, f, f && glbUrl(f.glb), dunkel, breite, hoehe]);
  if (CACHE.has(k)) return CACHE.get(k);
  if (!buehne) { buehne = new Werkbank3D(); await buehne.licht(); }
  const r = buehne.r; r.setPixelRatio(2); r.setSize(breite, hoehe, false); buehne.cam.aspect = breite / hoehe; buehne.cam.updateProjectionMatrix();
  r.setClearColor(dunkel ? 0x2c2c2e : 0xf2f2f4, 1);
  await buehne.setze(miniAufbau(e, daten), katalog); buehne.schatten(); buehne.ergebnis(null);
  const nur = e.modell && !e.frei ? buehne.teile.get('X1')?.g : null;
  const ziel = nur && new Box3().setFromObject(nur);
  if (ziel && !ziel.isEmpty()) {
    // Manche Modelle haben ungekürzte Drahtenden. Die Kamera berücksichtigt nur den sichtbaren Teil.
    ziel.min.y = Math.max(ziel.min.y, buehne.punkt(Object.values(buehne.teile.get('X1').teil.pins)[0])?.y ?? ziel.min.y);
    ziel.expandByScalar(1.5);
  }
  buehne.ansicht('schraeg', { rand: 0.86, seitlich: e.form?.art === 'poti' ? 0.7 : e.kategorie === 'Module' ? 0.34 : 0, ziel: ziel && !ziel.isEmpty() ? ziel : undefined });
  r.render(buehne.S, buehne.cam); const url = r.domElement.toDataURL('image/png');
  // Bei vorübergehend fehlender Datei muss der nächste Aufruf erneut laden können.
  if (!e.modell || (daten && (!f || buehne.teile.get('X1')?.modell))) {
    if (CACHE.size >= 96) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(k, url);
  }
  return url;
}

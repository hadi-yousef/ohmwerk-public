// Bauteile und Träger als 3D-Körper. Alles entsteht aus Werten, nichts wird geladen: Farbringe aus dem Widerstandswert,
// Farbe der LED aus ihrem Wert, Pins im Rastermaß. Maße in Millimetern, y oben. Maße der Körper aus den Datenblättern, wo genannt (Fundstelle
// am Wert), sonst als Modellmaß gekennzeichnet. three.js aus der Vorlage (MIT).
import * as THREE from 'three';
import { RASTER, STECKBRETTER, alleLoecher, lochLokal, traegerMasse } from './raster.js';
import { TIEF, leitungsOptionen, leitungsMasse, linieAusPlan, hoeheMin } from './leitung.js';   // Form der Steckbrücken, Weg aus wege.js
import { LEITUNGSFARBEN, LED_FARBEN } from './farben.js';
import { axialBeinWege, beinWege, LED_GERADE } from './beine.js';   // gebogene Beine, versetzte Körper
import { steckbrettKoerper } from './steckbrett3d.js';   // räumliches Steckbrett
import { devkit } from './devkit3d.js';
import { taster3d, schiebeschalter3d } from './schalter3d.js';   // Taster und Schiebeschalter

// ── Werkstoffe (geteilt, je Bauteil geklont, damit die Auswahl nur ein Teil färbt) ──────────────────────────────────────────────
const W = {
  schwarz: () => new THREE.MeshStandardMaterial({ color: 0x1d1d20, roughness: 0.55, metalness: 0 }),
  metall: () => new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.28, metalness: 1 }),
  zinn: () => new THREE.MeshStandardMaterial({ color: 0xd9dbde, roughness: 0.3, metalness: 1 }),
  gold: () => new THREE.MeshStandardMaterial({ color: 0xd6b35a, roughness: 0.3, metalness: 1 }),
  kupfer: () => new THREE.MeshStandardMaterial({ color: 0xc8794a, roughness: 0.35, metalness: 1 }),
  fr4: () => new THREE.MeshStandardMaterial({ color: 0x2f6b45, roughness: 0.6 }),
};

// ── Farbringe (IEC 60062): Ziffern und Multiplikator aus dem Wert, Toleranz als letzter Ring ─────────────────────────────────────────
const RINGFARBE = { '-2': 0xc0c4c8, '-1': 0xc9a43a, 0: 0x1a1a1a, 1: 0x7b4a2a, 2: 0xc8241c, 3: 0xef7d1a, 4: 0xf2c80f, 5: 0x2d9a3a, 6: 0x2058c6, 7: 0x7f3fb8, 8: 0x8a8a8a, 9: 0xf4f4f4 };
const TOLERANZRING = { 0.01: 1, 0.02: 2, 0.005: 5, 0.0025: 6, 0.001: 7, 0.05: -1, 0.1: -2 };
export function farbringe(R, toleranz = 0.05) {
  if (!(R > 0) || !Number.isFinite(R)) return null;
  const fuenf = toleranz <= 0.02, stellen = fuenf ? 3 : 2;
  let e = Math.floor(Math.log10(R)) - (stellen - 1), m = Math.round(R / 10 ** e);
  if (m >= 10 ** stellen) { m = Math.round(m / 10); e += 1; }
  if (e < -2 || e > 9) return null;
  const ziffern = String(m).padStart(stellen, '0').split('').map(Number);
  const tol = Object.entries(TOLERANZRING).find(([k]) => Math.abs(+k - toleranz) < 1e-9)?.[1];
  return [...ziffern, e, ...(tol === undefined ? [] : [tol])].map((z) => RINGFARBE[z]);
}

// ── kleine Helfer ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const V = (p) => new THREE.Vector3(p.x, p.y, p.z);
function stab(a, b, r, mat, seiten = 10) {   // Zylinder von a nach b
  const A = V(a), B = V(b), l = A.distanceTo(B); if (l < 1e-6) return new THREE.Group();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, seiten), mat);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return m;
}
function bein(punkte, r, mat) {   // Draht als Folge von Stäben mit Kugeln an den Übergängen (Knicke und Bogensehnen aus beine.js)
  const g = new THREE.Group();
  for (let i = 0; i + 1 < punkte.length; i++) { g.add(stab(punkte[i], punkte[i + 1], r, mat, 8)); if (i) { const k = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), mat); k.position.copy(V(punkte[i])); g.add(k); } }
  return g;
}
function schatten(g) { g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g; }
function leinwand(b, h, malen) {
  const c = document.createElement('canvas'); c.width = b; c.height = h; malen(c.getContext('2d'), b, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const mitte = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });
function abOberflaeche(punkte, yMin) {
  if (!punkte?.length) return [];
  const aus = [];
  for (let i = 0; i < punkte.length; i++) {
    const p = punkte[i];
    if (p.y >= yMin - 1e-4) {
      if (!aus.length && i > 0 && punkte[i - 1].y < yMin - 1e-4) {
        const q = punkte[i - 1], f = (yMin - q.y) / (p.y - q.y);
        aus.push({ x: q.x + (p.x - q.x) * f, y: yMin, z: q.z + (p.z - q.z) * f });
      }
      aus.push({ x: p.x, y: p.y, z: p.z });
    }
  }
  return aus;
}

// ── Träger ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Steckbrett: räumlicher Körper mit Trichtern, Federn, Graben, Fugen und Aufdruck aus steckbrett3d.js. Die flache Leinwand
// steckbrettOben ist damit ersetzt; die Lochlagen kommen weiter aus raster.js.

function rasterOben(t, unten = false) {
  const m = traegerMasse(t), PX = 12, B = Math.round(m.breite * PX), H = Math.round(m.tiefe * PX), streifen = t.art === 'streifenraster';
  return leinwand(B, H, (g) => {
    g.fillStyle = streifen ? '#b98a4e' : unten ? '#275c3c' : '#2f6b45'; g.fillRect(0, 0, B, H);
    const X = (x) => (x + m.breite / 2) * PX, Z = (z) => (z + m.tiefe / 2) * PX, L = alleLoecher(t);
    if (streifen && unten) { g.fillStyle = '#c98a55'; const ys = new Set(L.map((l) => l.z)); for (const z of ys) g.fillRect(X(-m.breite / 2 + 1), Z(z) - 0.9 * PX, (m.breite - 2) * PX, 1.8 * PX);
      g.fillStyle = '#b98a4e'; for (const n of t.schnitte ?? []) { const p = lochLokal(t, n); if (p) g.fillRect(X(p.x) - 1.1 * PX, Z(p.z) - 1.0 * PX, 2.2 * PX, 2.0 * PX); } }
    if (unten && t.bruecken?.length) {
      g.strokeStyle = '#d4d6d8'; g.lineWidth = 1.3 * PX; g.lineCap = 'round';
      for (const br of t.bruecken) {
        if (!Array.isArray(br) || br.length !== 2) continue;
        const a = lochLokal(t, br[0]), b = lochLokal(t, br[1]); if (!a || !b) continue;
        g.beginPath(); g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(b.x), Z(b.z)); g.stroke();
      }
    }
    for (const l of L) {
      if (!streifen && unten) {
        g.fillStyle = '#d6ae5a'; g.beginPath(); g.arc(X(l.x), Z(l.z), 0.95 * PX, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#e6c87a'; g.beginPath(); g.arc(X(l.x), Z(l.z), 0.78 * PX, 0, Math.PI * 2); g.fill();
      } else if (!streifen) {
        g.fillStyle = '#d4d6d8'; g.beginPath(); g.arc(X(l.x), Z(l.z), 0.85 * PX, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = '#141414'; g.beginPath(); g.arc(X(l.x), Z(l.z), 0.5 * PX, 0, Math.PI * 2); g.fill();
    }
  });
}

function platineOben(t, unten = false) {
  const m = traegerMasse(t), PX = 12, B = Math.round(m.breite * PX), H = Math.round(m.tiefe * PX);
  return leinwand(B, H, (g) => {
    g.fillStyle = '#1f6b3f'; g.fillRect(0, 0, B, H);
    const X = (x) => (x + m.breite / 2) * PX, Z = (z) => (z + m.tiefe / 2) * PX;
    g.strokeStyle = '#c8a24a'; g.lineCap = 'round';
    for (const b of t.leiterbahnen ?? []) { const a = lochLokal(t, b.von), e = lochLokal(t, b.nach); if (!a || !e) continue; g.lineWidth = Math.max(0.3, b.breite_mm ?? 0.5) * PX; g.beginPath(); g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(e.x), Z(e.z)); g.stroke(); }
    for (const p of t.pads ?? []) { const l = lochLokal(t, p.name); if (!l) continue; g.fillStyle = '#d8b35c'; g.beginPath(); g.arc(X(l.x), Z(l.z), 1.0 * PX, 0, Math.PI * 2); g.fill(); g.fillStyle = '#121212'; g.beginPath(); g.arc(X(l.x), Z(l.z), 0.45 * PX, 0, Math.PI * 2); g.fill(); }
    if (!unten) {
      g.fillStyle = '#e9efe9'; g.font = `500 ${1.4 * PX}px -apple-system, sans-serif`;
      for (const p of t.pads ?? []) { const l = lochLokal(t, p.name); if (l) g.fillText(p.name, X(l.x) + 1.3 * PX, Z(l.z) - 1.0 * PX); }
    }
  });
}

export function traegerKoerper(t) {
  if (STECKBRETTER[t.art]) { const s = steckbrettKoerper(t), l = t.lage ?? {}; s.position.set(l.x ?? 0, l.y ?? 0, l.z ?? 0); s.rotation.y = ((l.drehung ?? 0) * Math.PI) / 180; return schatten(s); }
  const m = traegerMasse(t), g = new THREE.Group(); g.userData.traeger = t.id;
  if (t.art === 'gehaeuse') {
    const wand = Math.max(1, t.wand ?? 2), mat = new THREE.MeshStandardMaterial({ color: 0xe9e9ec, roughness: 0.7 });
    const teil = (b, h, ti, x, y, z) => { const k = new THREE.Mesh(new THREE.BoxGeometry(b, h, ti), mat); k.position.set(x, y, z); k.userData.traeger = t.id; g.add(k); };
    teil(m.breite, wand, m.tiefe, 0, wand / 2, 0);
    teil(m.breite, m.hoehe, wand, 0, m.hoehe / 2, -m.tiefe / 2 + wand / 2); teil(m.breite, m.hoehe, wand, 0, m.hoehe / 2, m.tiefe / 2 - wand / 2);
    teil(wand, m.hoehe, m.tiefe, -m.breite / 2 + wand / 2, m.hoehe / 2, 0); teil(wand, m.hoehe, m.tiefe, m.breite / 2 - wand / 2, m.hoehe / 2, 0);
    if (t.deckel && t.deckel !== 'ab') { const d = new THREE.Mesh(new THREE.BoxGeometry(m.breite, wand, m.tiefe), new THREE.MeshStandardMaterial({ color: 0xdcdce0, roughness: 0.7, transparent: true, opacity: t.deckel === 'zu' ? 1 : 0.35 }));
      d.position.set(0, m.hoehe + wand / 2 + (t.deckel === 'offen' ? 18 : 0), 0); d.userData.traeger = t.id; d.userData.deckel = true; g.add(d); }
  } else {
    const oben = t.art === 'platine' ? platineOben(t) : rasterOben(t);
    const unten = t.art === 'platine' ? platineOben(t, true) : rasterOben(t, true);
    unten.flipY = false;   // Unterseite der BoxGeometry (+x → +u, −z → +v): ohne flipY liegt jedes Loch genau auf lochLokal(t, n, 'unten')
    const seite = new THREE.MeshStandardMaterial({ color: t.art === 'streifenraster' ? 0xb98a4e : 0x2a5e3d, roughness: 0.6 });
    const obenMat = new THREE.MeshStandardMaterial({ map: oben, roughness: 0.5 });
    const untenMat = new THREE.MeshStandardMaterial({ map: unten, roughness: 0.45, metalness: 0.2 });
    const k = new THREE.Mesh(new THREE.BoxGeometry(m.breite, m.hoehe, m.tiefe), [seite, seite, obenMat, untenMat, seite, seite]);
    k.position.y = m.hoehe / 2; k.userData.traeger = t.id; k.userData.oben = true; k.userData.unten = true; g.add(k);
  }
  const l = t.lage ?? {}; g.position.set(l.x ?? 0, l.y ?? 0, l.z ?? 0); g.rotation.y = ((l.drehung ?? 0) * Math.PI) / 180;
  return schatten(g);
}

// ── Bauteile ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// pins: { Name: Weltpunkt der Lochmitte auf der Oberfläche } oder null für freie Pins; wert(name) liefert den Zahlenwert eines Werts.
function axial(pa, pb, { laenge, durchmesser, koerper, ringe, band, glas = false, draht = 0.27 }) {
  const g = new THREE.Group(), drahtMat = W.zinn(), weg = axialBeinWege(pa, pb, { laenge, durchmesser });
  if (!weg || weg.halb <= 0) return g;
  const { halb } = weg, A = weg.a[1], B = weg.b[1], M = mitte(A, B), u = V(B).sub(V(A)).normalize();
  g.add(bein(weg.a, draht, drahtMat), bein(weg.b, draht, drahtMat));
  // Körper als Drehteil: an den Enden etwas dicker (Kappen), in der Mitte schlanker, wie bei Metallschicht-Widerständen
  const r = durchmesser / 2, p = glas ? [[0, -halb], [r * 0.7, -halb], [r, -halb + 0.4], [r, halb - 0.4], [r * 0.7, halb], [0, halb]]
    : [[0, -halb], [r * 0.82, -halb], [r, -halb + 0.35], [r, -halb + 1.45], [r * 0.9, -halb + 1.85], [r * 0.9, halb - 1.85], [r, halb - 1.45], [r, halb - 0.35], [r * 0.82, halb], [0, halb]];
  const k = new THREE.Mesh(new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), 28), koerper);
  k.position.copy(V(M)); k.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), u); g.add(k);
  // Aufdruck folgt dem ganzen Profil, auch an den dickeren Endkappen.
  const mantel = p.slice(1, -1);
  function radiusBei(y) {
    const i = mantel.findIndex(([, h]) => h >= y);
    if (i <= 0) return mantel[i === -1 ? mantel.length - 1 : 0][0];
    const [a, x] = mantel[i - 1], [b, z] = mantel[i];
    return a + (b - a) * (y - x) / (z - x);
  }
  const ring = (t, farbe, breite = 0.55) => {
    const von = Math.max(-halb, t - breite / 2), bis = Math.min(halb, t + breite / 2);
    if (von >= bis) return;
    const profil = [von, ...mantel.map(([, y]) => y).filter(y => y > von && y < bis), bis];
    const metall = farbe === 0xc9a43a || farbe === 0xc0c4c8;
    const m = new THREE.Mesh(new THREE.LatheGeometry(profil.map(y => new THREE.Vector2(radiusBei(y) + 0.009, y)), 28),
      new THREE.MeshStandardMaterial({ color: farbe, roughness: metall ? 0.3 : 0.55, metalness: metall ? 0.8 : 0 }));
    m.position.copy(k.position); m.quaternion.copy(k.quaternion); g.add(m);
  };
  if (ringe?.length) { const n = ringe.length, schritt = Math.min(0.95, (halb * 2 - 2.4) / (n + 0.6)); ringe.slice(0, n - 1).forEach((f, i) => ring(-halb + 1.5 + i * schritt, f)); ring(halb - 1.35, ringe[n - 1]); }
  if (band) ring(halb - 0.9, band, 0.7);
  g.userData._axialWege = { a: abOberflaeche(weg.a, pa.y), b: abOberflaeche(weg.b, pb.y) };
  return g;
}

function stehend(pins, hoehe) {   // Mitte und Oberfläche über den Pins eines stehenden Bauteils
  const P = Object.values(pins).filter(Boolean), c = P.reduce((a, p) => ({ x: a.x + p.x / P.length, y: Math.max(a.y, p.y), z: a.z + p.z / P.length }), { x: 0, y: -Infinity, z: 0 });
  return { ...c, oben: c.y + hoehe };
}

// Gerade Beine: Kragen 1,6 mm über dem Loch (Modellmaß von Ohmwerk, wie die geprüften Modelle eingesetzt werden: bauteile/modelle.json einbau).
// Gebogene Beine (bw aus beine.js biegungWelt): Körper um den Versatz verschoben, Kragen auf hoehe_mm, Beine als Knickzug.
// Maße nach Kingbright WP7113ID (V.14A 2026), S. 1 (wie bauteile/katalog.json „koerper“): Kragen Ø 5,9 mm und 1 mm hoch, Körper Ø 5 mm, Höhe 8,6 mm
// vom Kragen bis zur Kuppe. Zylinder 8,6 − 1 (Kragen) − 2,5 (Halbkugel mit Radius 2,5) = 5,1 mm.
const LED_MASS = { kragenR: 5.9 / 2, kragenH: 1.0, koerperR: 5.0 / 2, hoehe: 8.6 };
// Vierkant mit Nennmaß aus der Zeichnung, entlang des Wegs aus beine.js (Geraden und Bogensehnen). Jedes Stück ist ein Quader,
// dessen Flächen zur Biegeebene (senkrecht und Versatzrichtung) ausgerichtet bleiben; an inneren Übergängen um die halbe Kante verlängert, damit
// in Knicken und Bögen keine Lücken klaffen.
function ledBein(punkte, kante, mat) {
  if (!(kante > 0)) return bein(punkte, 0.25, mat);
  const g = new THREE.Group(), oben = new THREE.Vector3(0, 1, 0);
  let quer = null;   // Normale der Biegeebene: aus dem ersten waagrechten Anteil, sonst x
  for (let i = 1; i < punkte.length && !quer; i++) { const d = V(punkte[i]).sub(V(punkte[i - 1])); d.y = 0; if (d.length() > 1e-6) quer = new THREE.Vector3(-d.z, 0, d.x).normalize(); }
  quer ??= new THREE.Vector3(0, 0, 1);
  for (let i = 1; i < punkte.length; i++) {
    const a = V(punkte[i - 1]), b = V(punkte[i]), d = b.clone().sub(a), l0 = d.length(); if (l0 < 1e-6) continue;
    const y = d.clone().normalize(), e0 = i > 1 ? kante / 2 : 0, e1 = i < punkte.length - 1 ? kante / 2 : 0;   // nicht über Loch und Körper hinaus
    const z = quer.clone().sub(y.clone().multiplyScalar(quer.dot(y))); if (z.length() < 1e-6) z.copy(oben.clone().cross(y)); z.normalize();
    const x = y.clone().cross(z).normalize();
    const m = new THREE.Mesh(new THREE.BoxGeometry(kante, l0 + e0 + e1, kante), mat);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    m.position.copy(a).add(b).multiplyScalar(0.5).addScaledVector(y, (e1 - e0) / 2);
    g.add(m);
  }
  return g;
}
function led(pins, w, bw, kante) {
  const g = new THREE.Group(), farbe = LED_FARBEN[w.text('farbe')] ?? LED_FARBEN.rot;
  const weg = beinWege(pins, bw ?? LED_GERADE); if (!weg) return g;
  const M = LED_MASS, zylH = M.hoehe - M.kragenH - M.koerperR, h = weg.mitte.y;
  const mat = new THREE.MeshPhysicalMaterial({ color: farbe, roughness: 0.32, transmission: w.text('farbe') === 'blau' || w.text('farbe') === 'weiss' ? 0.55 : 0.25, thickness: 2, transparent: true, opacity: 0.93, emissive: farbe, emissiveIntensity: 0 });
  const koerper = new THREE.Group(); koerper.position.set(weg.mitte.x, h, weg.mitte.z); g.add(koerper);
  const zyl = new THREE.Mesh(new THREE.CylinderGeometry(M.koerperR, M.koerperR, zylH, 32), mat); zyl.position.y = M.kragenH + zylH / 2; koerper.add(zyl);
  const kuppe = new THREE.Mesh(new THREE.SphereGeometry(M.koerperR, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), mat); kuppe.position.y = M.kragenH + zylH; koerper.add(kuppe);
  const kragen = new THREE.Mesh(new THREE.CylinderGeometry(M.kragenR, M.kragenR, M.kragenH, 32), mat); kragen.position.y = M.kragenH / 2; koerper.add(kragen);
  const draht = W.zinn(), pinsWege = {};
  for (const [pin, punkte] of Object.entries(weg.wege)) {
    const fuss = ledBein(punkte, kante, draht);
    fuss.name = 'Bein_' + pin;
    fuss.userData.anschluss = punkte.at(-1);
    g.add(fuss);
    pinsWege[pin] = abOberflaeche(punkte, pins[pin]?.y ?? weg.oben);
  }
  g.userData.beinWege = pinsWege;
  if (bw) g.userData.gebogen = true;
  // Leuchten: Kugel aus Licht um die Kuppe, hell nach dem Strom (setzt die Szene nach der Rechnung)
  const schein = new THREE.Sprite(new THREE.SpriteMaterial({ map: scheinBild(), color: farbe, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  schein.scale.setScalar(16); schein.position.set(weg.mitte.x, h + 5.6, weg.mitte.z); g.add(schein);
  g.userData.leuchten = (anteil) => { const s = Math.max(0, Math.min(1.2, anteil)); mat.emissiveIntensity = s * 1.6; schein.material.opacity = s * 0.55; schein.scale.setScalar(10 + 10 * Math.min(1, s)); };
  return g;
}
let SCHEIN = null;
function scheinBild() {
  if (SCHEIN) return SCHEIN;
  SCHEIN = leinwand(128, 128, (g) => { const v = g.createRadialGradient(64, 64, 0, 64, 64, 64); v.addColorStop(0, 'rgba(255,255,255,1)'); v.addColorStop(0.25, 'rgba(255,255,255,.45)'); v.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = v; g.fillRect(0, 0, 128, 128); });
  return SCHEIN;
}

function elko(pins, w, bw = null) {
  const g = new THREE.Group(), weg = beinWege(pins, bw ?? { versatz: { x: 0, z: 0 }, hoehe: 0.8, knick: 0 }); if (!weg) return g;   // 0,8 mm: Modellmaß von Ohmwerk
  const c = { ...weg.mitte, y: weg.oben }, D = w.zahl('durchmesser_mm') ?? 6.3, H = w.zahl('hoehe_mm') ?? 11, y0 = weg.mitte.y;
  const huelle = leinwand(512, 256, (x) => { x.fillStyle = '#1b2d63'; x.fillRect(0, 0, 512, 256); x.fillStyle = '#c9d2e6'; x.fillRect(370, 0, 70, 256); x.fillStyle = '#1b2d63'; x.font = '700 44px -apple-system, sans-serif'; x.textAlign = 'center'; for (const y of [50, 128, 206]) x.fillText('−', 405, y + 15);
    x.fillStyle = '#e8ecf5'; x.font = '600 34px -apple-system, sans-serif'; x.fillText(w.text('aufdruck') ?? '', 180, 140); });
  const mat = new THREE.MeshStandardMaterial({ map: huelle, roughness: 0.45 });
  const z = new THREE.Mesh(new THREE.CylinderGeometry(D / 2, D / 2, H, 40, 1, true), mat); z.position.set(c.x, y0 + H / 2, c.z); g.add(z);
  // Streifen (Minus) zeigt zur Seite des Minuspols
  if (pins['-'] && pins['+']) z.rotation.y = Math.atan2(pins['-'].x - pins['+'].x, pins['-'].z - pins['+'].z) - Math.PI * 0.27;
  const deckel = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 - 0.15, D / 2 - 0.15, 0.3, 40), W.metall()); deckel.position.set(c.x, y0 + H + 0.05, c.z); g.add(deckel);
  const boden = new THREE.Mesh(new THREE.CylinderGeometry(D / 2 - 0.1, D / 2 - 0.1, 0.4, 40), W.schwarz()); boden.position.set(c.x, y0 + 0.2, c.z); g.add(boden);
  const draht = W.zinn(), pinsWege = {};
  for (const [pin, punkte] of Object.entries(weg.wege)) { g.add(bein(punkte, 0.25, draht)); pinsWege[pin] = abOberflaeche(punkte, pins[pin]?.y ?? weg.oben); }
  g.userData.beinWege = pinsWege;
  if (bw) g.userData.gebogen = true;
  return g;
}

function kerko(pins) {
  const g = new THREE.Group(), c = stehend(pins, 0), P = Object.values(pins).filter(Boolean), y0 = c.y + 3.2;
  const scheibe = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1.6, 32), new THREE.MeshStandardMaterial({ color: 0xd98a2b, roughness: 0.55 }));
  scheibe.rotation.x = Math.PI / 2; if (P.length === 2) scheibe.rotation.z = 0; scheibe.position.set(c.x, y0 + 2.4, c.z);
  if (P.length === 2) scheibe.rotation.y = Math.atan2(P[1].x - P[0].x, P[1].z - P[0].z) + Math.PI / 2;
  g.add(scheibe); const draht = W.zinn(), pinsWege = {};
  for (const [pin, p] of Object.entries(pins)) {
    if (!p) continue;
    const pts = [{ ...p, y: p.y - TIEF }, { ...p, y: y0 }, { x: c.x + (p.x - c.x) * 0.4, y: y0 + 1.2, z: c.z + (p.z - c.z) * 0.4 }];
    g.add(bein(pts, 0.22, draht)); pinsWege[pin] = abOberflaeche(pts, p.y);
  }
  g.userData.beinWege = pinsWege;
  return g;
}

// TO-92 nach Blue Rocket 2SC945/S8550 Rev. E 2016, S. 4 (Maße laut transistor_to92.py der Modellsammlung, dort mit dieser Fundstelle):
// Breite A 4,6 (4,4–4,8), Höhe B 4,5 (4,3–4,7), Tiefe C 3,6 (3,4–3,8). Der Rücken ist ein Kreis mit der halben Breite, die Beine stehen in seiner
// Mitte, die Flachseite liegt 3,6 − 2,3 = 1,3 mm davor. Raster der Beine am Gehäuse 1,27 (E 1,22–1,32). Von vorn auf die Flachseite liegt
// E-C-B von links nach rechts: Mit der Reihe B → E als Richtung u zeigt die Flachseite nach n = (u.z, −u.x) (bei B links, E rechts im Raster: −z).
// Vorher war die Flachseite für Teile längs der z-Achse falsch gedreht, der Aufdruck lag im Körper, und der Körper war 4,8 × 3,0 statt 4,6 × 3,6.
// Höhe der Unterseite 3,6 mm über dem Loch: Modellmaß von Ohmwerk (wie das geprüfte Modell eingesetzt wird).
const TO92 = { breite: 4.6, hoehe: 4.5, tiefe: 3.6, raster: 1.27, ueberLoch: 3.6 };
function to92(pins, w, reihe) {
  const g = new THREE.Group(), P = reihe.map((n) => pins[n]).filter(Boolean), c = stehend(pins, 0), y0 = c.y + TO92.ueberLoch;
  let u = new THREE.Vector3(1, 0, 0);
  if (P.length >= 2) { const d = new THREE.Vector3(P[P.length - 1].x - P[0].x, 0, P[P.length - 1].z - P[0].z); if (d.length() > 1e-6) u = d.normalize(); }
  const n = new THREE.Vector3(u.z, 0, -u.x), R = TO92.breite / 2, vorn = TO92.tiefe - R, th = Math.asin(vorn / R);
  const form = new THREE.Shape(); form.absarc(0, 0, R, th, Math.PI - th, true); form.closePath();   // langer Bogen über den Rücken, dann die Sehne als Flachseite
  const k = new THREE.Mesh(new THREE.ExtrudeGeometry(form, { depth: TO92.hoehe, bevelEnabled: false, curveSegments: 32 }), W.schwarz());
  k.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, n, new THREE.Vector3(0, 1, 0))); k.position.set(c.x, y0, c.z); g.add(k);
  const schrift = new THREE.Mesh(new THREE.PlaneGeometry(2 * Math.sqrt(R * R - vorn * vorn) - 0.2, 2.6), new THREE.MeshStandardMaterial({ map: leinwand(256, 160, (x) => { x.fillStyle = '#1d1d20'; x.fillRect(0, 0, 256, 160); x.fillStyle = '#b9bcc2'; x.font = '600 52px -apple-system, sans-serif'; x.textAlign = 'center'; x.fillText(w.text('aufdruck') ?? '', 128, 95); }), roughness: 0.6 }));
  schrift.position.set(c.x + n.x * (vorn + 0.02), y0 + TO92.hoehe / 2, c.z + n.z * (vorn + 0.02)); schrift.rotation.y = Math.atan2(n.x, n.z); g.add(schrift);
  const draht = W.zinn(), pinsWege = {};
  reihe.map((name) => [name, pins[name]]).filter(([, p]) => p).forEach(([pin, p], i) => { const off = (i - (P.length - 1) / 2) * TO92.raster, x = c.x + u.x * off, z = c.z + u.z * off;
    const pts = [{ ...p, y: p.y - TIEF }, { ...p, y: c.y + 1.6 }, { x, y: y0 - 0.4, z }, { x, y: y0 + 0.4, z }];
    g.add(bein(pts, 0.22, draht)); pinsWege[pin] = abOberflaeche(pts, p.y); });
  g.userData.beinWege = pinsWege;
  g.userData.flachseite = { x: n.x, z: n.z };   // für Prüfungen: Richtung, in die die Flachseite zeigt
  return g;
}

function dip(pins, w) {
  const g = new THREE.Group(), namen = Object.keys(pins), n = namen.length, P = Object.values(pins).filter(Boolean), c = stehend(pins, 0), y0 = c.y + 0.9;
  if (P.length < 2) return g;
  const xs = P.map((p) => p.x), zs = P.map((p) => p.z), lang = Math.max(...xs) - Math.min(...xs) >= Math.max(...zs) - Math.min(...zs);
  const L = (n / 2) * RASTER + 0.9, B = 6.35, H = 3.3;
  const oben = leinwand(512, 220, (x) => { x.fillStyle = '#1e1e21'; x.fillRect(0, 0, 512, 220); x.fillStyle = '#121214'; x.beginPath(); x.arc(0, 110, 26, -Math.PI / 2, Math.PI / 2); x.fill();
    x.fillStyle = '#c7cad0'; x.font = '600 58px -apple-system, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(w.text('aufdruck') ?? '', 256, 110); x.beginPath(); x.arc(40, 175, 9, 0, Math.PI * 2); x.fill(); });
  const mats = [W.schwarz(), W.schwarz(), new THREE.MeshStandardMaterial({ map: oben, roughness: 0.55 }), W.schwarz(), W.schwarz(), W.schwarz()];
  const k = new THREE.Mesh(new THREE.BoxGeometry(L, H, B), mats); k.position.set(c.x, y0 + H / 2, c.z); if (!lang) k.rotation.y = Math.PI / 2;
  // Pin 1 liegt links vorn: Kerbe zur Seite von Pin 1
  const p1 = pins[namen[0]]; if (p1 && lang && p1.x > c.x) k.rotation.y = Math.PI; if (p1 && !lang && p1.z < c.z) k.rotation.y = -Math.PI / 2;
  g.add(k);
  const bein1 = W.zinn(), pinsWege = {};
  for (const [pin, p] of Object.entries(pins)) {
    if (!p) continue;
    const nach = V(p).sub(new THREE.Vector3(c.x, p.y, c.z)); nach.y = 0; const r = nach.length() ? nach.normalize() : new THREE.Vector3(0, 0, 1);
    const aussen = { x: c.x + (lang ? 0 : r.x * (B / 2)) + (lang ? p.x - c.x : 0), y: y0 + 1.2, z: c.z + (lang ? r.z * (B / 2) : 0) + (lang ? 0 : p.z - c.z) };
    const pts = [{ ...p, y: p.y - TIEF }, { ...p, y: y0 + 0.6 }, aussen];
    g.add(bein(pts, 0.24, bein1)); pinsWege[pin] = abOberflaeche(pts, p.y);
  }
  g.userData.beinWege = pinsWege;
  return g;
}

// Taster und Schiebeschalter mit Deckblech, Stößel, Hebel und flachen Beinen aus schalter3d.js
function taster(pins, w) { return taster3d(pins, w); }

function schiebeschalter(pins, w) { return schiebeschalter3d(pins, w); }

function poti(pins, w) {
  const g = new THREE.Group(), c = stehend(pins, 0), y0 = c.y + 1.2, s = Math.max(0, Math.min(1, w.zahl('stellung') ?? 0.5));
  const dose = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 6.5, 48), W.metall()); dose.position.set(c.x, y0 + 3.25, c.z); g.add(dose);
  const hals = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 4, 32), W.metall()); hals.position.set(c.x, y0 + 8.5, c.z); g.add(hals);
  const knopf = new THREE.Group(); knopf.position.set(c.x, y0 + 10.5, c.z); g.add(knopf);
  const kk = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 7, 9, 48), new THREE.MeshStandardMaterial({ color: 0x232326, roughness: 0.42 })); kk.position.y = 4.5; knopf.add(kk);
  const strich = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 5), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 })); strich.position.set(0, 9.05, -3.2); knopf.add(strich);
  knopf.rotation.y = -(-135 + 270 * s) * Math.PI / 180;
  const draht = W.zinn(), pinsWege = {};
  for (const [pin, p] of Object.entries(pins)) if (p) {
    const pts = [{ ...p, y: p.y - TIEF }, { ...p, y: y0 + 1 }, { x: c.x + (p.x - c.x) * 0.8, y: y0 + 1.5, z: c.z + 6 }];
    g.add(bein(pts, 0.35, draht)); pinsWege[pin] = abOberflaeche(pts, p.y);
  }
  g.userData.beinWege = pinsWege;
  return g;
}

function stiftleiste(pins, typ) {
  const g = new THREE.Group(), P = Object.values(pins).filter(Boolean), gold = W.gold(), plastik = W.schwarz();
  // W+P 943, Abmessung 12. Die Kontakte anderer Baugruppen behalten ihre eigenen Modellmaße.
  const leiste = typ === 'stiftleiste-1x4', d = leiste ? 0.635 : 0.64, h = leiste ? 11.3 : 11.5, unten = leiste ? 3.3 : 3;
  for (const p of P) {
    const k = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, 2.5), plastik);
    k.position.set(p.x, p.y + 1.25, p.z); g.add(k);
    const s = new THREE.Mesh(new THREE.BoxGeometry(d, h, d), gold);
    s.position.set(p.x, p.y + h / 2 - unten, p.z); g.add(s);
  }
  return g;
}

// Teile neben dem Träger (Batterie, Netzteil): Körper an „lage“, Zuleitungen zu den Pins
function zuleitung(von, nach, farbe) {
  const a = V(von), b = V({ ...nach, y: nach.y + 1.2 }), d = a.distanceTo(b), h = Math.max(8, Math.min(30, d * 0.35));
  const kurve = new THREE.CatmullRomCurve3([a, a.clone().add(new THREE.Vector3(0, h * 0.6, 0)), new THREE.Vector3((a.x + b.x) / 2, Math.max(a.y, b.y) + h, (a.z + b.z) / 2), b.clone().add(new THREE.Vector3(0, h * 0.5, 0)), b, V({ ...nach, y: nach.y - TIEF })]);
  const m = new THREE.Mesh(new THREE.TubeGeometry(kurve, 64, 0.65, 10, false), new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.5 }));
  m.userData.punkte = kurve.getPoints(48).map((q) => ({ x: q.x, y: q.y, z: q.z }));
  return m;
}
// Zuleitung eines Modells neben dem Träger: vom Anker um laenge in richtung aus dem Körper (waagrecht vor die nächste Seite oder
// nach oben aus der Stiftleiste, modellmass.js freiRichtung), dann im Bogen zum Loch und senkrecht hinein. Läge der weitere Weg in der Draufsicht über
// dem Körper (koerper: Rechteck wie die Hülle, oben = Oberkante), geht er senkrecht über die Oberkante und erst dann hinüber, damit der Schlauch nicht
// durch das Modell läuft. Bogenhöhen sind Zeichnung, keine Messung.
export function freiZuleitung(von, richtung, laenge, nach, farbe, koerper = null) {
  const a = V(von), b = V({ ...nach, y: nach.y + 1.2 }), unten = V({ ...nach, y: nach.y - TIEF });
  const o = new THREE.Vector3(richtung?.x ?? 0, richtung?.y ?? 0, richtung?.z ?? 0); if (o.lengthSq() < 1e-6) o.set(b.x - a.x, 0, b.z - a.z); if (o.lengthSq() < 1e-6) o.set(1, 0, 0); o.normalize();
  const p1 = a.clone().addScaledVector(o, laenge), d = Math.hypot(b.x - p1.x, b.z - p1.z), h = Math.max(6, Math.min(24, d * 0.3));
  const innen = (x, z) => { if (!koerper) return false; const dx = x - koerper.cx, dz = z - koerper.cz;
    return Math.abs(dx * koerper.ux + dz * koerper.uz) < koerper.hl + 0.5 && Math.abs(-dx * koerper.uz + dz * koerper.ux) < koerper.hb + 0.5; };
  let quer = false; for (let i = 0; i < 40 && !quer; i++) { const t = i / 40; quer = innen(p1.x + (b.x - p1.x) * t, p1.z + (b.z - p1.z) * t); }
  const punkte = [a, p1];
  if (quer) { const oben = Math.max(koerper.oben + 4, p1.y); punkte.push(new THREE.Vector3(p1.x, oben, p1.z), new THREE.Vector3(b.x, oben, b.z)); }
  else { const top = Math.max(p1.y, b.y) + h; punkte.push(new THREE.Vector3((p1.x + b.x) / 2, top, (p1.z + b.z) / 2), b.clone().add(new THREE.Vector3(0, h * 0.5, 0))); }
  punkte.push(b, unten);
  const kurve = new THREE.CatmullRomCurve3(punkte, false, 'centripetal');
  const m = new THREE.Mesh(new THREE.TubeGeometry(kurve, 96, 0.65, 10, false), new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.5 }));
  m.castShadow = true; m.receiveShadow = true; m.userData.punkte = kurve.getPoints(48).map((q) => ({ x: q.x, y: q.y, z: q.z }));
  return m;
}
function kastenMitLeitungen(teil, pins, { mass, farbe, anschluesse, schild }) {
  const g = new THREE.Group(), l = teil.lage ?? {}, [B, H, T] = mass;
  const mats = schild ? [farbe, farbe, schild, farbe, farbe, farbe] : farbe;
  const k = new THREE.Mesh(new THREE.BoxGeometry(B, H, T), mats); k.position.set(l.x ?? 0, (l.y ?? 0) + H / 2, l.z ?? 0); k.rotation.y = ((l.drehung ?? 0) * Math.PI) / 180; g.add(k);
  g.userData.zuleitungen = {};
  for (const [pin, ort, farbeLeitung] of anschluesse) {
    const lokal = new THREE.Vector3(...ort).applyEuler(k.rotation).add(k.position);
    const kl = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 2.2, 20), new THREE.MeshStandardMaterial({ color: farbeLeitung, roughness: 0.4 })); kl.position.copy(lokal); g.add(kl);
    if (pins[pin]) { const zl = zuleitung(lokal, pins[pin], farbeLeitung); g.add(zl); g.userData.zuleitungen[pin] = zl.userData.punkte; }
  }
  return g;
}
// Größe des Kastens [Breite x, Höhe, Tiefe z] aus dem Katalog (koerper laenge, hoehe, breite): dieselben Maße wie die Kollisionsprüfung
const kastenMass = (e, vorgabe) => { const k = e?.koerper; return k?.form === 'quader' && k.laenge > 0 && k.breite > 0 && k.hoehe > 0 ? [k.laenge, k.hoehe, k.breite] : vorgabe; };
function batterie9v(teil, pins, w, mass = [48.5, 17.5, 26.5]) {
  const schild = new THREE.MeshStandardMaterial({ map: leinwand(512, 280, (x) => { x.fillStyle = '#2b2d33'; x.fillRect(0, 0, 512, 280); x.fillStyle = '#f2c230'; x.fillRect(0, 190, 512, 26); x.fillStyle = '#f4f4f4'; x.font = '700 92px -apple-system, sans-serif'; x.fillText(`${w.text('U_text') ?? '9 V'}`, 40, 140); }), roughness: 0.5 });
  return kastenMitLeitungen(teil, pins, { mass, farbe: new THREE.MeshStandardMaterial({ color: 0x2b2d33, roughness: 0.5 }), schild, anschluesse: [['+', [mass[0] / 2 + 1.75, 4, -6], 0xd12b2b], ['-', [mass[0] / 2 + 1.75, 4, 6], 0x26262a]] });
}
function batteriehalter(teil, pins, mass = [57, 15, 32]) {
  return kastenMitLeitungen(teil, pins, { mass, farbe: new THREE.MeshStandardMaterial({ color: 0x232326, roughness: 0.6 }), anschluesse: [['+', [mass[0] / 2 + 0.5, 3, -8], 0xd12b2b], ['-', [mass[0] / 2 + 0.5, 3, 8], 0x26262a]] });
}
function netzteil(teil, pins, w, mass = [110, 62, 150]) {
  const anzeige = leinwand(640, 360, (x) => { x.fillStyle = '#2f3035'; x.fillRect(0, 0, 640, 360); x.fillStyle = '#0d0f10'; x.fillRect(40, 40, 560, 170); x.fillStyle = '#ff9f0a'; x.font = '600 96px ui-monospace, Menlo, monospace'; x.textAlign = 'right';
    x.fillText(w.text('anzeige_u') ?? '–', 300, 160); x.fillStyle = '#30d158'; x.fillText(w.text('anzeige_i') ?? '–', 580, 160);
    x.fillStyle = '#c7c9cf'; x.font = '500 30px -apple-system, sans-serif'; x.textAlign = 'center'; x.fillText('V', 170, 250); x.fillText('A', 450, 250); });
  return kastenMitLeitungen(teil, pins, { mass, farbe: new THREE.MeshStandardMaterial({ color: 0x3a3c42, roughness: 0.55 }), schild: null, anschluesse: [['+', [-20, -12, mass[2] / 2 + 0.5], 0xd12b2b], ['-', [20, -12, mass[2] / 2 + 0.5], 0x26262a]], front: anzeige })
    .add((() => { const f = new THREE.Mesh(new THREE.PlaneGeometry(100, 56), new THREE.MeshStandardMaterial({ map: anzeige, roughness: 0.5 })); f.position.set(teil.lage?.x ?? 0, (teil.lage?.y ?? 0) + 40, (teil.lage?.z ?? 0) + 75.1); return f; })());
}

// Ein Bauteil als Körper. eintrag: Eintrag des Katalogs (form, pins), teil: Bauteil des Aufbaus, pins: Weltpunkte, w: Werte-Leser
// bw: Biegung in Weltmaßen (beine.js biegungWelt) oder null; nur LED und Elko zeichnen gebogene Beine (beine.js STEHEND)
export function bauteilKoerper(teil, eintrag, pins, w, bw = null) {
  const f = eintrag?.form ?? (teil.modell === 'elko' ? { art: 'elko' } : {}); let g;
  const zwei = Object.values(pins).filter(Boolean), zweiNamen = Object.entries(pins).filter(([, p]) => p).map(([k]) => k);
  switch (f.art) {
    case 'widerstand': {
      const R = w.zahl('R'), tol = w.zahl('toleranz') ?? 0.05, ringe = farbringe(R, tol) ?? [];
      g = zwei.length === 2 ? axial(zwei[0], zwei[1], { laenge: f.laenge ?? 6.3, durchmesser: f.durchmesser ?? 2.4, draht: (f.draht ?? 0.55) / 2, ringe, koerper: new THREE.MeshStandardMaterial({ color: f.farbe ?? 0x8fb3d1, roughness: 0.5 }) }) : new THREE.Group();
      if (g.userData._axialWege) { g.userData.beinWege = { [zweiNamen[0]]: g.userData._axialWege.a, [zweiNamen[1]]: g.userData._axialWege.b }; delete g.userData._axialWege; }
      break;
    }
    case 'diode': g = zwei.length === 2 && pins.A && pins.K ? axial(pins.A, pins.K, { laenge: f.laenge ?? 3.8, durchmesser: f.durchmesser ?? 1.8, glas: !!f.glas, draht: (f.draht ?? 0.54) / 2, band: f.glas ? 0x1a1a1a : 0xc9ccd1,
      koerper: f.glas ? new THREE.MeshPhysicalMaterial({ color: 0xe07a2a, roughness: 0.15, transmission: 0.6, thickness: 1, transparent: true, opacity: 0.9 }) : W.schwarz() }) : new THREE.Group();
      if (g.userData._axialWege) { g.userData.beinWege = { A: g.userData._axialWege.a, K: g.userData._axialWege.b }; delete g.userData._axialWege; }
      break;
    case 'led': g = led(pins, w, bw, eintrag.beine?.draht_quadrat_mm); break;
    case 'elko': g = elko(pins, w, bw); break;
    case 'kerko': g = kerko(pins, w); break;
    case 'to92': g = to92(pins, w, f.reihe ?? Object.keys(pins)); break;
    case 'dip': g = dip(pins, w); break;
    case 'taster': g = taster(pins, w); break;
    case 'schiebeschalter': g = schiebeschalter(pins, w); break;
    case 'poti': g = poti(pins, w); break;
    case 'stiftleiste': g = (eintrag.typ === 'esp32-s3-devkitc-1' ? devkit(pins, eintrag) : null) ?? stiftleiste(pins, eintrag.typ); break;
    case 'batterie9v': g = batterie9v(teil, pins, w, kastenMass(eintrag, [48.5, 17.5, 26.5])); break;
    case 'batteriehalter': g = batteriehalter(teil, pins, kastenMass(eintrag, [57, 15, 32])); break;
    case 'netzteil': g = netzteil(teil, pins, w, kastenMass(eintrag, [110, 62, 150])); break;
    default: { g = new THREE.Group(); for (const p of zwei) { const k = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 2.5), W.schwarz()); k.position.set(p.x, p.y + 1.5, p.z); g.add(k); } }
  }
  g.userData.teil = teil.id; g.traverse((o) => { o.userData.teil = teil.id; });
  return schatten(g);
}

// ── Leitungen (Steckbrücken) ───────────────────────────────────────────────────────────────────────────────────────────────────
// Schlauch genau durch die Punkte (Ringe an jedem Punkt, Rahmen durch Paralleltransport): Die gezeichnete Länge ist die der Rechnung, Ecken werden nicht
// abgeschnitten wie beim gleichmäßigen Abtasten einer Kurve.
function rohrGeometrie(P, r, seiten = 12) {
  const n = P.length, pos = [], nor = [], idx = [];
  const T = P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)]; return new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize(); });
  const N = new THREE.Vector3().crossVectors(T[0], Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize(), B = new THREE.Vector3(), ax = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    if (i) { ax.crossVectors(T[i - 1], T[i]); const s = ax.length(); if (s > 1e-9) N.applyAxisAngle(ax.normalize(), Math.atan2(s, T[i - 1].dot(T[i]))); }
    B.crossVectors(T[i], N).normalize();
    for (let k = 0; k <= seiten; k++) {
      const w = (k / seiten) * Math.PI * 2, c = Math.cos(w), sn = Math.sin(w), nx = N.x * c + B.x * sn, ny = N.y * c + B.y * sn, nz = N.z * c + B.z * sn;
      pos.push(P[i].x + r * nx, P[i].y + r * ny, P[i].z + r * nz); nor.push(nx, ny, nz);
    }
  }
  for (let i = 0; i + 1 < n; i++) for (let k = 0; k < seiten; k++) { const a = i * (seiten + 1) + k, b = a + seiten + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
const nahAn = (q, p) => Array.isArray(q) && Math.hypot(q[0] - p.x, q[1] - p.z) < 0.01;
// Mittellinie einer Leitung: mit dem gesuchten Weg (Server, wege.js: { plan: [[x, z], …], hoehe }), wenn er zu den Enden passt; sonst gerade in der
// Draufsicht (Vorschau beim Ziehen, Weg noch nicht da). → linieAusPlan
export function leitungsLinieMit(l, a, b, weg = null) {
  const m = leitungsMasse(l ?? {}), o = { tief: m.tief_mm, rho: m.rho_mm, seite: m.seite };
  if (weg?.plan?.length >= 2 && nahAn(weg.plan[0], a) && nahAn(weg.plan[weg.plan.length - 1], b) && Number.isFinite(weg.hoehe))
    return linieAusPlan(a, b, weg.plan.map(([x, z]) => ({ x, z })), weg.hoehe, o);
  return linieAusPlan(a, b, [], leitungsOptionen(a, b, l).hoehe ?? hoeheMin(m), o);
}
// Steckbrücke: Isolierung mit dem Außendurchmesser der Leitung (gemessen oder Modellmaß 1,24 mm), an den Enden blanker, verzinnter Draht bis ins Loch
// (Leiterdurchmesser aus dem Querschnitt), in Steckdraht-Form. Eine Gruppe; jedes Netz trägt userData.leitung zum Fangen.
export function leitungKoerper(l, a, b, weg = null) {
  const m = leitungsMasse(l ?? {}), x = leitungsLinieMit(l, a, b, weg), farbe = LEITUNGSFARBEN[l?.farbe] ?? LEITUNGSFARBEN.rot, r = m.aussen_mm / 2;
  const g = new THREE.Group(), iso = new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.42 }), zinn = W.zinn();
  const innen = x.punkte.slice(x.blank[0], x.blank[1] + 1);
  const rohr = new THREE.Mesh(rohrGeometrie(innen, r), iso); rohr.userData.isolierung = true; g.add(rohr);
  for (const [p, q] of [[innen[0], innen[1]], [innen[innen.length - 1], innen[innen.length - 2]]]) {   // Stirnseiten der Isolierung
    const d = new THREE.Vector3(q.x - p.x, q.y - p.y, q.z - p.z).normalize(), z = new THREE.Mesh(new THREE.CircleGeometry(r, 12), iso);
    z.position.set(p.x, p.y, p.z); z.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.negate()); z.userData.isolierung = true; g.add(z);
  }
  g.add(stab(x.punkte[0], x.punkte[x.blank[0]], m.leiter_mm / 2, zinn, 8), stab(x.punkte[x.blank[1]], x.punkte[x.punkte.length - 1], m.leiter_mm / 2, zinn, 8));
  g.userData.leitung = l?.id ?? null; g.userData.seite = m.seite; g.userData.laenge = Math.round(x.laenge * 10) / 10; g.userData.punkte = x.punkte;
  g.userData.stromPfad = [{ x: a.x, y: a.y, z: a.z }, ...innen.map((p) => ({ x: p.x, y: p.y, z: p.z })), { x: b.x, y: b.y, z: b.z }];
  g.traverse((o) => { o.userData.leitung = l?.id ?? null; if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
export const leitungLaenge = (a, b, l = null, weg = null) => Math.round(leitungsLinieMit(l, a, b, weg).laenge * 10) / 10;

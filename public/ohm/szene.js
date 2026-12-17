// 3D-Arbeitsfläche der Werkbank: baut die Szene aus einem Aufbau, fängt Löcher, Bauteile und Leitungen unter dem Zeiger,
// zeigt Auswahl, Streifen und Leuchten. Licht und Ton wie die Bühne der Assets (public/ke/assets-buehne.js, aus der Vorlage): Studio-Licht,
// weiche Schatten, Hintergrund durchsichtig (Feldfarbe hell oder dunkel). Gerendert wird nur bei einer Änderung, nie im Leerlauf.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RASTER, alleLoecher, ausWelt, hatUnterseite, lochWelt, naechstesLoch, streifenLoecher, traegerMasse } from './raster.js';
import { bauteilKoerper, freiZuleitung, leitungKoerper, leitungLaenge, traegerKoerper } from './teile3d.js';
import { TIEF, TIEF_UNTEN } from './leitung.js';   // Tiefe im Loch: freies Ende beim Ziehen
import { modellFuer, aufPins, aufGebogeneBeine, freiModellFuer, aufLage } from './modelle3d.js';
import { LEITUNGSFARBEN } from './farben.js';   // Farben der Zuleitungen freier Modelle
import { biegungWelt } from './beine.js';   // gebogene Beine: Körper versetzt, Beine als Knickzug
import { SimBuehne } from './sim-buehne.js';

const AUSWAHL = new THREE.Color(0x0a84ff);

// Werte eines Bauteils lesen: eigener Wert vor Katalogwert
export function werteLeser(teil, eintrag) {
  const roh = (n) => teil.werte?.[n] ?? eintrag?.werte?.[n];
  const wert = (n) => { const v = roh(n); return v !== null && typeof v === 'object' ? v.wert : v; };
  return { zahl: (n) => { const v = wert(n); return typeof v === 'number' && Number.isFinite(v) ? v : null; }, text: (n) => { const v = wert(n); return v === undefined || v === null ? null : String(v); },
    zustand: () => teil.zustand ?? eintrag?.zustand ?? null, roh };
}

export class Werkbank3D {
  constructor({ hintergrund = null } = {}) {
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.localClippingEnabled = true;   // Modelle kappen ihre Beine an der Trägeroberfläche (public/ohm/modelle3d.js)
    r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.15; r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    if (hintergrund !== null) r.setClearColor(hintergrund, 1);
    this.el = r.domElement; this.el.className = 'ow-flaeche';
    this.S = new THREE.Scene(); this.welt = new THREE.Group(); this.S.add(this.welt);
    const k = this.key = new THREE.DirectionalLight(0xffffff, 2.4); k.castShadow = true; k.shadow.mapSize.set(4096, 4096); k.shadow.radius = 4; k.shadow.bias = -0.0004; k.shadow.normalBias = 0.02; this.S.add(k, k.target);
    this.fill = new THREE.DirectionalLight(0xfff5ea, 0.7); this.S.add(this.fill, this.fill.target);
    this.untenLicht = new THREE.DirectionalLight(0xf6f8ff, 1.35); this.S.add(this.untenLicht, this.untenLicht.target);
    this.boden = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.ShadowMaterial({ opacity: 0.2 })); this.boden.rotation.x = -Math.PI / 2; this.boden.position.y = -0.01; this.boden.receiveShadow = true; this.S.add(this.boden);
    this.cam = new THREE.PerspectiveCamera(30, 2, 1, 6000);
    this.orbit = new OrbitControls(this.cam, this.el); this.orbit.enableDamping = false; this.orbit.maxPolarAngle = Math.PI; this.orbit.screenSpacePanning = true;
    this.orbit.addEventListener('change', () => { this.render(); this.beiBlick?.(); });
    this.orbit.addEventListener('start', () => this.halt());   // eigenes Drehen, Schieben oder Scrollen hält eine Kamerafahrt an
    this.marken = new THREE.Group(); this.S.add(this.marken);
    this.teile = new Map(); this.leitungen = new Map(); this.traeger = new Map(); this.ray = new THREE.Raycaster(); this.bilder = 0;
    new ResizeObserver(() => this.groesse()).observe(this.el);
    // WebKit gibt den WebGL-Kontext eines verdeckten Fensters frei; ohne preventDefault kommt er nie wieder, danach bleibt die Bühne leer
    this.el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.verloren = true; });
    this.el.addEventListener('webglcontextrestored', () => { this.verloren = false; this.schatten?.(); this.render(); this.beiBlick?.(); });
  }
  async licht() {
    if (this.lichtDa) return this.lichtDa;
    this.lichtDa = (async () => {
      try { const hdr = await new HDRLoader().loadAsync('/app/studio-licht.hdr'); hdr.mapping = THREE.EquirectangularReflectionMapping;
        const pm = new THREE.PMREMGenerator(this.r), env = pm.fromEquirectangular(hdr).texture; pm.dispose(); hdr.dispose();
        this.S.environment = env; this.S.environmentIntensity = 0.9; this.S.environmentRotation = new THREE.Euler(0, Math.PI * 0.17, 0);
      } catch {
        // Ohne die Studio-HDR (Herkunft offen, THIRD_PARTY_NOTICES.md; fehlt in der öffentlichen Fassung): Raum-Umgebung aus three.js (MIT), selbst gerechnet
        try { const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'); const pm = new THREE.PMREMGenerator(this.r);
          this.S.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose(); this.S.environmentIntensity = 0.8; }
        catch { this.S.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.2)); }
      }
      this.render();
    })();
    return this.lichtDa;
  }
  groesse() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.render(); this.beiBlick?.();
  }

  abbauen(g) {
    this.welt.remove(g);
    const stoffe = new Set(), formen = new Set();
    g.traverse(o => {
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry && !o.userData.geteilteGeometrie) formen.add(o.geometry);
      for (const m of [].concat(o.material ?? [])) stoffe.add(m);
    });
    for (const f of formen) f.dispose();
    for (const m of stoffe) {
      if (m.map?.isCanvasTexture) m.map.dispose();
      m.dispose();
    }
  }

  // Ganze Szene aus dem Aufbau. katalog: Map typ → Eintrag.
  // wege: Wege der Steckbrücken vom Server ({ Kennung: { plan, hoehe } }, public/ohm/wege.js), ohne: gerade Brücken bis der Weg da ist
  setze(aufbau, katalog, wege = null) {
    this.aufbau = aufbau; this.katalog = katalog; this.wege = wege;
    // Leitungen und Bauteile ändern sich oft. Den unveränderten Lochplan und seine Textur behalten.
    const neu = new Map(), behalten = new Set();
    for (const t of aufbau.traeger ?? []) {
      const stand = JSON.stringify(t), alt = this.traeger.get(t.id);
      const k = alt?.stand === stand ? alt.k : traegerKoerper(t);
      neu.set(t.id, { t, k, stand }); behalten.add(k);
    }
    for (const o of [...this.welt.children]) if (!behalten.has(o)) this.abbauen(o);
    this.teile.clear(); this.leitungen.clear(); this.traeger = neu;
    for (const k of behalten) if (!k.parent) this.welt.add(k);
    const geladen = (aufbau.bauteile ?? []).map((teil) => this.teilBauen(teil));
    for (const l of aufbau.leitungen ?? []) this.leitungBauen(l);
    this.simBuehne?.szeneGeaendert();
    this.schatten(); this.render();
    // Die Werkbank bleibt sofort bedienbar. Für ein Standbild zählt erst die fertige Generation der Szene.
    this.modelleBereit = Promise.all(geladen);
    return this.modelleBereit;
  }
  punkt(ref, seite = 'oben') {   // Loch „S1:a10“ oder Pin „R1.1“ → Weltpunkt (oben oder Lötseite unten)
    if (!ref) return null;
    const i = ref.indexOf(':');
    if (i > 0) { const t = this.traeger.get(ref.slice(0, i))?.t; return t ? lochWelt(t, ref.slice(i + 1), seite) : null; }
    const j = ref.indexOf('.'); if (j <= 0) return null;
    const teil = this.aufbau?.bauteile?.find((b) => b.id === ref.slice(0, j)); const p = teil?.pins?.[ref.slice(j + 1)];
    return p && p.includes(':') ? this.punkt(p, seite) : null;
  }
  teilBauen(teil) {
    const alt = this.teile.get(teil.id); if (alt) this.abbauen(alt.g);
    const e = this.katalog?.get(teil.typ), pins = {};
    for (const p of e?.pins ?? Object.keys(teil.pins ?? {}).map((name) => ({ name }))) pins[p.name] = this.punkt(teil.pins?.[p.name]);
    const bw = teil.biegung ? biegungWelt(this.aufbau, teil, e, this.belege?.get?.(teil.typ) ?? null) : null;
    const g = bauteilKoerper(teil, e, pins, werteLeser(teil, e), bw);
    this.welt.add(g); this.teile.set(teil.id, { teil, g, e });
    // Der Ersatz ist sofort sichtbar. Ein später eintreffendes Modell darf nur sein eigenes Teil ersetzen.
    const ersatz = () => {
      const t = this.teile.get(teil.id); if (t?.g !== g) return;
      t.modell = false;
      this.beiModell?.(teil.id);
    };
    // Teile neben dem Träger (Katalog „frei“): Modell auf seine Lage, Zuleitungen von den Ankern ins Loch. Sonst auf die Pins.
    const laden = e?.frei ? freiModellFuer(teil.typ).then((v) => v && aufLage(v, teil, pins, freiZuleitung, LEITUNGSFARBEN))
      : modellFuer(teil.typ, e, werteLeser(teil, e)).then((v) => (v && aufPins(v, e, pins) ? (bw ? aufGebogeneBeine(v, g) : v) : null));
    return laden.then((m) => {
      if (this.teile.get(teil.id)?.g !== g) return;
      if (!m) return ersatz();
      m.traverse((o) => { o.userData.teil = teil.id; });
      if (!m.userData.beinWege && g.userData.beinWege) m.userData.beinWege = g.userData.beinWege;
      if (g.userData.abOberflaeche !== undefined && m.userData.abOberflaeche === undefined) m.userData.abOberflaeche = g.userData.abOberflaeche;
      this.abbauen(g); this.welt.add(m); this.teile.set(teil.id, { teil, g: m, e, modell: true });
      if (!this.nachModell) this.nachModell = requestAnimationFrame(() => {
        this.nachModell = null;
        this.schatten();
        this.simBuehne?.szeneGeaendert();
        if (this.letztes) this.ergebnis(this.letztes);
        else this.simBuehne?.aktualisiereDarstellung();
        if (this.gewaehlt) this.waehle(this.gewaehlt);
        else this.render();
        this.beiBlick?.();
      });
    }).catch(ersatz);
  }
  leitungBauen(l) {
    const alt = this.leitungen.get(l.id); if (alt) this.abbauen(alt.g);
    const s = l.seite === 'unten' ? 'unten' : 'oben', a = this.punkt(l.von, s), b = this.punkt(l.nach, s); if (!a || !b) return null;
    const g = leitungKoerper(l, a, b, this.wege?.[l.id] ?? null); this.welt.add(g); this.leitungen.set(l.id, { l, g, laenge: g.userData.laenge });
    return g;
  }
  laenge(von, nach, seite = 'oben') { const a = this.punkt(von, seite), b = this.punkt(nach, seite); return a && b ? leitungLaenge(a, b, { seite }) : null; }

  // Ergebnis des Rechenkerns: LEDs leuchten nach ihrem Strom (Anteil am Grenzstrom, sonst an 20 mA, nur als Bild)
  ergebnis(e) {
    this.letztes = e;
    for (const { teil, g, e: k } of this.teile.values()) {
      if (!g.userData.leuchten) continue;
      const b = e?.bauteile?.find((x) => x.id === teil.id), I = b?.groessen?.find((q) => q.name === 'I')?.wert ?? 0, max = werteLeser(teil, k).zahl('I_max') ?? 0.02;
      g.userData.leuchten(b?.zustand === 'leitet' && I > 0 ? I / max : 0);
    }
    this.simBuehne?.szeneGeaendert();
    this.simBuehne?.aktualisiereDarstellung();
    this.render();
  }
  _sim() { return (this.simBuehne ??= new SimBuehne(this)); }
  simSetzen(sim, opts) { this._sim().datenSetzen(sim, opts); }
  simZeitSetzen(t) { this.simBuehne?.zeitSetzen(t); }
  simEbenenSetzen(ebenen) { this._sim().ebenenSetzen(ebenen); }
  simWiedergabeSetzen(spielt, opts) { this._sim().wiedergabeSetzen(spielt, opts); }
  simAus() { this.simBuehne?.abbauen(); this.simBuehne = null; }

  // Auswahl und Zeigen: Bauteil oder Leitung blau tönen
  toenen(id, staerke) {
    const z = this.teile.get(id)?.g ?? this.leitungen.get(id)?.g; if (!z) return;
    z.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (!m || !('emissive' in m)) continue;
      if (!m.userData.basis) m.userData.basis = { farbe: m.emissive.clone(), staerke: m.emissiveIntensity };
      if (staerke > 0) { m.emissive.copy(AUSWAHL); m.emissiveIntensity = staerke; } else { m.emissive.copy(m.userData.basis.farbe); m.emissiveIntensity = m.userData.basis.staerke; } } });
  }
  // Auswahl: Teil blau tönen und eine weiche blaue Fläche darunter (Grundriss mit 1,5 mm Rand), damit auch kleine Teile auffallen
  waehle(id) {
    if (this.gewaehlt && this.gewaehlt !== id) this.toenen(this.gewaehlt, 0); this.gewaehlt = id;
    if (this.flaeche) { this.S.remove(this.flaeche); this.flaeche.geometry.dispose(); this.flaeche = null; }
    if (id) {
      this.toenen(id, 0.35); const lt = this.leitungen.get(id), z = this.teile.get(id)?.g ?? lt?.g;
      if (z) { const box = new THREE.Box3().setFromObject(z), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), r = 1.5;
        const form = new THREE.Shape(), w = s.x / 2 + r, d = s.z / 2 + r, k = Math.min(2, w, d);
        form.moveTo(-w + k, -d); form.lineTo(w - k, -d); form.quadraticCurveTo(w, -d, w, -d + k); form.lineTo(w, d - k); form.quadraticCurveTo(w, d, w - k, d); form.lineTo(-w + k, d); form.quadraticCurveTo(-w, d, -w, d - k); form.lineTo(-w, -d + k); form.quadraticCurveTo(-w, -d, -w + k, -d);
        this.flaeche = new THREE.Mesh(new THREE.ShapeGeometry(form), new THREE.MeshBasicMaterial({ color: 0x0a84ff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
        const unten = lt?.l?.seite === 'unten';
        this.flaeche.rotation.x = -Math.PI / 2; this.flaeche.position.set(c.x, unten ? this.unterflaechenHoehe(c) - 0.06 : this.flaechenHoehe(c) + 0.06, c.z); this.flaeche.renderOrder = 4; this.S.add(this.flaeche); }
    }
    this.render();
  }
  // Durchsicht (Doku je Aufbau, Vorbild Drahtfolge): alles außer den genannten Teilen und Leitungen fast durchsichtig, damit der neue
  // Draht und seine Enden frei liegen. behalten = null stellt alles wieder her. Werkstoffe sind je Teil eigene (modelle3d.js), die Werte davor bleiben gemerkt.
  durchsicht(behalten = null, deckung = 0.2) {
    for (const [id, x] of [...this.teile.entries(), ...this.leitungen.entries()]) {
      const an = !!behalten && !behalten.has(id);
      x.g?.traverse((o) => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (!m) continue;
        m.userData.durch ??= { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite };
        const u = m.userData.durch; m.transparent = an || u.transparent; m.opacity = an ? Math.min(u.opacity, deckung) : u.opacity; m.depthWrite = an ? false : u.depthWrite; m.needsUpdate = true; } });
    }
    this.render();
  }
  flaechenHoehe(p) { let y = 0; for (const { t } of this.traeger.values()) { const m = traegerMasse(t), l = t.lage ?? {}; if (Math.abs(p.x - (l.x ?? 0)) <= m.breite / 2 + 2 && Math.abs(p.z - (l.z ?? 0)) <= m.tiefe / 2 + 2) y = Math.max(y, (l.y ?? 0) + (t.art === 'gehaeuse' ? (t.wand ?? 2) : m.hoehe)); } return y; }
  unterflaechenHoehe(p) {
    let y = Infinity;
    for (const { t } of this.traeger.values()) {
      const m = traegerMasse(t), l = t.lage ?? {};
      if (Math.abs(p.x - (l.x ?? 0)) <= m.breite / 2 + 2 && Math.abs(p.z - (l.z ?? 0)) <= m.tiefe / 2 + 2) y = Math.min(y, l.y ?? 0);
    }
    return Number.isFinite(y) ? y : 0;
  }

  // Marken auf Löchern (Streifen unter dem Zeiger, Netz der Auswahl): kleine leuchtende Quadrate (oben, unten oder auf beiden Seiten)
  markiere(refs, farbe = 0x0a84ff, gruppe = 'zeigen', seite = 'oben') {
    for (const o of [...this.marken.children]) if (o.userData.gruppe === gruppe) { this.marken.remove(o); o.geometry.dispose(); }
    const seiten = seite === 'beide' ? ['oben', 'unten'] : [seite === 'unten' ? 'unten' : 'oben'];
    const P = [];
    for (const s of seiten) for (const r of refs) { const p = this.punkt(r, s); if (p) P.push({ p, s }); }
    if (!P.length) { this.render(); return; }
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.12, 1.5), new THREE.MeshBasicMaterial({ color: farbe, transparent: true, opacity: 0.85, depthWrite: false }), P.length);
    const x = new THREE.Object3D(); P.forEach(({ p, s }, i) => { x.position.set(p.x, p.y + (s === 'unten' ? -0.08 : 0.08), p.z); x.updateMatrix(); m.setMatrixAt(i, x.matrix); });
    m.userData.gruppe = gruppe; m.renderOrder = 5; this.marken.add(m); this.render();
  }

  // Steckbrücke, die gerade gezogen wird: derselbe Verlauf wie die fertige Leitung. frei: Ende ohne Ziel, hängt 2 mm über (bzw. unter)
  // dem Punkt unter dem Zeiger und ist halb durchsichtig. Liegt bei den Marken, nicht in der Welt: fange() trifft sie nie.
  zugZeigen(a, b, farbe, { frei = false, seite = 'oben' } = {}) {
    this.zugWeg();
    if (a && b) {
      const u = seite === 'unten', tief = u ? TIEF_UNTEN : TIEF;
      const ende = frei ? { x: b.x, y: b.y + (u ? -(tief + 2) : tief + 2), z: b.z } : b;
      const m = leitungKoerper({ id: null, farbe, ...(u ? { seite: 'unten' } : {}) }, a, ende);
      m.traverse((o) => { if (!o.isMesh) return; o.castShadow = false; o.renderOrder = 6; if (frei) { o.material.transparent = true; o.material.opacity = 0.6; } });
      this.zug = m; this.marken.add(m);
    }
    this.render();
  }
  zugWeg() { if (!this.zug) return; this.marken.remove(this.zug); this.zug.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.zug = null; this.render(); }

  // Was liegt unter dem Zeiger? Bauteil, Leitung, Loch (mit Träger und Seite) oder nichts
  fange(cx, cy) {
    const b = this.el.getBoundingClientRect(), ndc = new THREE.Vector2(((cx - b.left) / b.width) * 2 - 1, -((cy - b.top) / b.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.cam);
    const treffer = this.ray.intersectObjects(this.welt.children, true);
    const abgeschnitten = (h) => [].concat(h.object.material ?? []).some((m) => m?.clippingPlanes?.some((pl) => pl.distanceToPoint(h.point) < -1e-4));
    const istUnten = (p) => {
      for (const { t } of this.traeger.values()) {
        if (!hatUnterseite(t)) continue;
        const m = traegerMasse(t), lok = ausWelt(t, p);
        if (Math.abs(lok.x) <= m.breite / 2 + 1 && Math.abs(lok.z) <= m.tiefe / 2 + 1 && p.y <= (t.lage?.y ?? 0) + 0.05) return true;
      }
      return false;
    };
    for (const h of treffer) {
      if (abgeschnitten(h)) continue;
      const u = h.object.userData;
      if (u.teil) return { art: 'teil', id: u.teil, punkt: h.point, seite: istUnten(h.point) ? 'unten' : 'oben' };
      if (u.leitung) return { art: 'leitung', id: u.leitung, punkt: h.point, seite: this.leitungen.get(u.leitung)?.l?.seite === 'unten' ? 'unten' : 'oben' };
      if (u.traeger) {
        const t = this.traeger.get(u.traeger)?.t; if (!t) continue;
        const ny = h.face?.normal?.y ?? 1;
        const unten = ny < -0.5 && u.unten && hatUnterseite(t), oben = ny > 0.5 && u.oben;
        const lokal = ausWelt(t, h.point), loch = (oben || unten) ? naechstesLoch(t, lokal.x, lokal.z) : null;
        return { art: loch ? 'loch' : 'traeger', traeger: t.id, loch, ref: loch ? `${t.id}:${loch}` : null, seite: unten ? 'unten' : 'oben',
          punkt: h.point, streifen: loch ? streifenLoecher(t, loch).map((n) => `${t.id}:${n}`) : [] };
      }
    }
    const boden = new THREE.Vector3(); return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), boden) ? { art: 'boden', punkt: boden } : null;
  }

  // Weltpunkt → Bildschirm (für Beschriftungen über der Fläche)
  aufsBild(p) { const v = new THREE.Vector3(p.x, p.y, p.z).project(this.cam); return { x: (v.x + 1) / 2 * this.el.clientWidth, y: (1 - v.y) / 2 * this.el.clientHeight, sichtbar: v.z < 1 }; }
  mitteVon(id) {
    const z = this.teile.get(id)?.g ?? this.leitungen.get(id)?.g; if (!z) return null;
    const kuppe = z.getObjectByName('ANKER_KUPPE');
    if (kuppe) return kuppe.getWorldPosition(new THREE.Vector3());
    const box = new THREE.Box3().setFromObject(z), c = box.getCenter(new THREE.Vector3());
    return { x: c.x, y: box.max.y, z: c.z };
  }

  // Ansichten wie die Bühne der Assets: Schräg, Oben, Unten, Vorn, Seite
  rahmen() { const box = new THREE.Box3().setFromObject(this.welt); return box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-80, 0, -30), new THREE.Vector3(80, 10, 30)) : box; }
  // Abstand so, dass alle Ecken des Aufbaus mit Rand ins Bild passen (Ecken in Kamera-Achsen, enger als eine Kugel)
  ansicht(art = 'schraeg', { rand = 0.86, ziel = null, weich = false, seitlich = 0 } = {}) {
    this.halt();
    const box = ziel ?? this.rahmen(), c = box.getCenter(new THREE.Vector3());
    const richtung = new THREE.Vector3(...({ schraeg: [seitlich, 1.05, 1], oben: [0, 1, 0.0001], unten: [0, -1, 0.0001], vorn: [0, 0.28, 1], seite: [1, 0.35, 0.0001], links: [-1, 0.6, 0.35] }[art] ?? [0, 1.05, 1])).normalize();
    const vorn = richtung.clone(), rechts = new THREE.Vector3(0, 1, 0).cross(vorn).normalize(); if (rechts.lengthSq() < 1e-6) rechts.set(1, 0, 0); const hoch = vorn.clone().cross(rechts).normalize();
    const tv = Math.tan((this.cam.fov * Math.PI) / 360) * rand, th = tv * (this.cam.aspect || 1.6); let d = 10;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const p = new THREE.Vector3(x, y, z).sub(c), pz = p.dot(vorn); d = Math.max(d, pz + Math.abs(p.dot(rechts)) / th, pz + Math.abs(p.dot(hoch)) / tv);
    }
    this.cam.near = Math.max(0.5, d / 200); this.cam.far = d * 20; this.cam.updateProjectionMatrix(); this.orbit.minDistance = d * 0.08; this.orbit.maxDistance = d * 4;
    const pos = c.clone().addScaledVector(vorn, d);
    if (weich) return this.fahre(c, pos);
    this.cam.position.copy(pos); this.orbit.target.copy(c); this.orbit.update(); this.render();
  }
  // Doppelklick auf einen Punkt: Drehpunkt dorthin, Abstand auf 40 %, nicht näher als das Doppelte des kleinsten Abstands.
  // Die Blickrichtung bleibt; ein zweiter Doppelklick geht noch näher heran.
  hinzoomen(p) {
    const ziel = new THREE.Vector3(p.x, p.y, p.z), weg = this.cam.position.clone().sub(this.orbit.target), d = weg.length();
    this.fahre(ziel, ziel.clone().addScaledVector(weg.normalize(), Math.min(d, Math.max(this.orbit.minDistance * 2, d * 0.4))));
  }
  // Kamera weich zu Drehpunkt und Ort fahren: Drehpunkt gerade, Richtung auf der Kugel, Abstand gleichmäßig im Verhältnis (wirkt wie Scrollen)
  fahre(ziel, pos, ms = 380) {
    this.halt();
    const z0 = this.orbit.target.clone(), r0 = this.cam.position.clone().sub(z0), r1 = pos.clone().sub(ziel), d0 = r0.length(), d1 = r1.length();
    if (d0 < 1e-6 || d1 < 1e-6) { this.cam.position.copy(pos); this.orbit.target.copy(ziel); this.orbit.update(); return; }
    const dreh = new THREE.Quaternion().setFromUnitVectors(r0.clone().normalize(), r1.clone().normalize()), q = new THREE.Quaternion(), t0 = performance.now();
    const schritt = (t) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;   // langsam auslaufen
      q.identity().slerp(dreh, e);
      this.orbit.target.lerpVectors(z0, ziel, e);
      this.cam.position.copy(r0).normalize().applyQuaternion(q).multiplyScalar(d0 * (d1 / d0) ** e).add(this.orbit.target);
      this.orbit.update();
      this.fahrt = k < 1 ? requestAnimationFrame(schritt) : null;
    };
    this.fahrt = requestAnimationFrame(schritt);
  }
  halt() { if (this.fahrt) { cancelAnimationFrame(this.fahrt); this.fahrt = null; } }
  schatten() {
    const box = this.rahmen(), c = box.getCenter(new THREE.Vector3()), r = Math.max(60, box.getSize(new THREE.Vector3()).length() / 2), k = this.key;
    k.position.copy(c).add(new THREE.Vector3(-0.45, 1.2, 0.75).normalize().multiplyScalar(r * 3)); k.target.position.copy(c);
    this.fill.position.copy(c).add(new THREE.Vector3(0.8, 0.5, 0.3).normalize().multiplyScalar(r * 3)); this.fill.target.position.copy(c);
    this.untenLicht.position.copy(c).add(new THREE.Vector3(0.35, -1.1, -0.55).normalize().multiplyScalar(r * 3)); this.untenLicht.target.position.copy(c);
    Object.assign(k.shadow.camera, { left: -r * 1.4, right: r * 1.4, top: r * 1.4, bottom: -r * 1.4, near: r * 0.2, far: r * 7 }); k.shadow.camera.updateProjectionMatrix(); k.shadow.needsUpdate = true;
    this.boden.scale.setScalar(Math.max(0.1, (r * 2.4) / 4000)); this.boden.position.x = c.x; this.boden.position.z = c.z;
  }
  render() { if (!this.el.clientWidth || this.verloren) return; this.r.render(this.S, this.cam); this.bilder++; this.beiBild?.(); }
  bild(typ = 'image/png') { this.render(); return this.el.toDataURL(typ); }
}

export { RASTER, alleLoecher, traegerMasse };

// Bühne der Assets-Bibliothek: zeigt die .glb eines Bauteils live, gedreht wird mit der Maus. Three.js aus 3d/engine/three (MIT).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const bl = (x, y, z) => new THREE.Vector3(x, z, -y);   // Blender (z oben) in die Achsen der .glb (y oben)
const KEY_RICHTUNG = bl(-0.16, -0.12, 0.3).normalize(), FILL_RICHTUNG = bl(0.22, 0.08, 0.14).normalize();

export class Buehne {
  constructor() {
    const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.15; r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap;
    this.el = r.domElement; this.el.className = 'b-flaeche';
    this.S = new THREE.Scene(); this.bilder = 0; this.beiBild = null; this.modelle = new Map(); this.jetzt = null; this.asset = null; this.loader = new GLTFLoader();
    const k = this.key = new THREE.DirectionalLight(0xffffff, 2.4); k.castShadow = true; k.shadow.mapSize.set(2048, 2048); k.shadow.radius = 9; k.shadow.blurSamples = 24; k.shadow.bias = -0.00012; this.S.add(k, k.target);
    this.fill = new THREE.DirectionalLight(0xfff5ea, 0.7); this.S.add(this.fill, this.fill.target);
    this.boden = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.24 })); this.boden.rotation.x = -Math.PI / 2; this.boden.receiveShadow = true; this.S.add(this.boden);
    this.cam = new THREE.PerspectiveCamera(30, 2, 0.001, 10);
    this.orbit = new OrbitControls(this.cam, this.el); this.orbit.enablePan = false; this.orbit.enableDamping = false; this.orbit.maxPolarAngle = 1.54; this.orbit.addEventListener('change', () => this.render());
    new ResizeObserver(() => this.groesse()).observe(this.el);
  }
  async licht() {
    if (this.lichtDa) return; this.lichtDa = true;
    const hdr = await new HDRLoader().loadAsync('/app/studio-licht.hdr'); hdr.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(this.r), env = pm.fromEquirectangular(hdr).texture; pm.dispose(); hdr.dispose();
    this.S.environment = env; this.S.environmentIntensity = 0.9; this.S.environmentRotation = new THREE.Euler(0, Math.PI * 0.17, 0);
  }
  groesse() {
    const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return;
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.render();
  }
  // wurzel: Ordner der .glb als Adresse. Eigene Teile liegen unter ausgabe/3d/assets/<id>/, Teile aus dem Store unter
  // ausgabe/store/<teilnehmer>/<id>/dateien/ (ihr Eintrag kommt dann aus dem Manifest, nie aus fremdem Code).
  async zeige(a, f, version = 0, wurzel = null) {
    await this.licht();
    const ort = wurzel ?? `/datei/ausgabe/3d/assets/${encodeURIComponent(a.id)}/`, key = `${ort}${f.glb}/${f.id}/${version}`; let m = this.modelle.get(key);
    if (!m) { m = await this.laden(a, f, version, ort); this.modelle.set(key, m); }
    for (const o of this.modelle.values()) o.wurzel.visible = o === m;
    this.jetzt = m;
    if (this.asset !== ort) { this.asset = ort; this.blick(a.buehne, m); }
    this.schatten(m);
    return m.griff;
  }
  async laden(a, f, version, ort) {
    const g = (await this.loader.loadAsync(`${ort}${f.glb.split('/').map(encodeURIComponent).join('/')}?v=${version}`)).scene;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const wurzel = new THREE.Group(); wurzel.add(g); wurzel.position.y = a.buehne?.stehhoehe ?? 0; wurzel.rotation.y = (a.buehne?.drehung ?? 0) * Math.PI / 180; this.S.add(wurzel);
    const box = new THREE.Box3().setFromObject(wurzel), teile = new Map(), anker = new Map(), knoten = [], mats = new Set();
    g.traverse((o) => { knoten.push(o);
      for (const [k, v] of Object.entries(o.userData)) { if (k.endsWith('_teil')) teile.set(v, o); else if (k.endsWith('_anker')) anker.set(v, o); else if (k.endsWith('_pin') && o.userData[k.replace(/_pin$/, '_ort')] === 'oben') anker.set(v, o); }
      for (const m of [].concat(o.material ?? [])) mats.add(m); });
    const griff = { THREE, fassung: f.id, anker, teile, teil: (n) => teile.get(n), alle: (s) => knoten.filter((o) => o.userData[s] !== undefined), material: (mu) => [...mats].filter((m) => mu.test(m.name)), achse: bl, stehhoehe: (y) => { wurzel.position.y = y; }, netze: knoten.filter((o) => o.isMesh).length };
    return { wurzel, griff, box, r: box.getSize(new THREE.Vector3()).length() / 2, mitte: box.getCenter(new THREE.Vector3()) };
  }
  // Ohne Kamera im Eintrag (Manifest eines fremden Teils kann sie auslassen): schräg von vorn oben auf die Mitte des Modells
  blick(b, m) {
    const da = Array.isArray(b?.ort) && Array.isArray(b?.ziel);
    const ziel = da ? bl(...b.ziel) : m.mitte.clone(), ort = da ? bl(...b.ort) : ziel.clone().add(bl(-0.55, -0.85, 0.6).normalize().multiplyScalar(Math.max(0.01, m.r) * 4.2)), d = Math.max(1e-4, ort.distanceTo(ziel));
    b = b ?? {};
    this.cam.fov = 2 * Math.atan(18 / (b.brennweite ?? 70)) * 180 / Math.PI; this.cam.near = d / 100; this.cam.far = d * 50; this.cam.position.copy(ort); this.cam.updateProjectionMatrix();
    this.orbit.target.copy(ziel); this.orbit.minDistance = d * 0.35; this.orbit.maxDistance = d * 2.5; this.orbit.update();
  }
  schatten(m) {
    const d = Math.max(0.36, m.r * 10), e = Math.max(0.08, m.r * 2.5), k = this.key;
    k.position.copy(m.mitte).addScaledVector(KEY_RICHTUNG, d); k.target.position.copy(m.mitte); this.fill.position.copy(m.mitte).addScaledVector(FILL_RICHTUNG, d); this.fill.target.position.copy(m.mitte);
    Object.assign(k.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: d * 0.03, far: d * 3 }); k.shadow.camera.updateProjectionMatrix(); k.shadow.needsUpdate = true;
    this.boden.scale.setScalar(Math.max(1, m.r * 40));
  }
  render() { if (!this.el.clientWidth) return; this.r.render(this.S, this.cam); this.bilder++; this.beiBild?.(); }
  // Ort von Ankern und Rahmen des Modells auf dem Bildschirm, für die Beschriftungen
  punkte(marken) {
    if (!this.jetzt) return { punkte: [], rahmen: null };
    const W = this.el.clientWidth, H = this.el.clientHeight, v = new THREE.Vector3(), aufs = (p) => [(p.x + 1) / 2 * W, (1 - p.y) / 2 * H];
    this.cam.updateMatrixWorld(); const punkte = [];
    for (const m of marken ?? []) { const o = this.jetzt.griff.anker.get(m.anker); if (!o) continue; o.getWorldPosition(v).project(this.cam); const [x, y] = aufs(v); punkte.push({ text: m.text, x, y, seite: m.seite }); }
    const b = this.jetzt.box; let x0 = 1e9, x1 = -1e9, y0 = 1e9;
    for (const sx of [b.min.x, b.max.x]) for (const sy of [b.min.y, b.max.y]) for (const sz of [b.min.z, b.max.z]) { const [x, y] = aufs(v.set(sx, sy, sz).project(this.cam)); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); }
    return { punkte, rahmen: { x0, x1, y0, W, H } };
  }
  // Für die Prüfung: Fingerabdruck des Bildes und wie viel davon bedeckt ist
  pruefbild() {
    this.render(); const c = document.createElement('canvas'); c.width = 128; c.height = 72; const x = c.getContext('2d'); x.drawImage(this.el, 0, 0, 128, 72); const d = x.getImageData(0, 0, 128, 72).data; let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { s = (s * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7 + d[i + 3]) >>> 0; if (d[i + 3] > 8) n++; }
    return { summe: s, bedeckt: n / (128 * 72) };
  }
}

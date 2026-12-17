// STL-Teile eines Aufbaus in 3D (Entwurf A): großes Bild zum Drehen und kleine Vorschauen. Three.js aus 3d/engine/three (MIT).
// Gerendert wird nur, wenn sich etwas ändert (wie die Assets-Bühne): ein offenes Blatt rechnet im Leerlauf nichts.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const teile = new Map();   // Adresse → Promise { g, mass, r }
// Binär- oder Text-STL lesen, Z oben → Y oben, aufs Bett stellen (Mitte x/z, Boden y = 0)
export function stlLesen(buf) {
  const dv = new DataView(buf), n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0; let pos;
  if (n && 84 + n * 50 === buf.byteLength) {
    pos = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
  } else {
    const t = new TextDecoder().decode(buf), z = [...t.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap((m) => [+m[1], +m[2], +m[3]]);
    if (!z.length || z.length % 9) throw new Error('keine lesbare STL'); pos = new Float32Array(z);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.rotateX(-Math.PI / 2); g.computeBoundingBox();
  const b = g.boundingBox, mass = { x: b.max.x - b.min.x, y: b.max.z - b.min.z, z: b.max.y - b.min.y };
  g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2); g.computeVertexNormals(); g.computeBoundingSphere();
  return { g, mass, r: g.boundingSphere.radius };
}
export const teilLaden = (url) => { if (!teile.has(url)) teile.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`STL ${r.status}`); return r.arrayBuffer(); }).then(stlLesen)); return teile.get(url); };
export const massText = (m, mm = true) => `${[m.x, m.y, m.z].map((v) => String(+v.toFixed(2)).replace('.', ',')).join(' × ')}${mm ? ' mm' : ''}`;

const dunkel = () => matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
function szene(t) {
  const d = dunkel(), s = new THREE.Scene();
  s.add(new THREE.HemisphereLight(0xffffff, d ? 0x30343a : 0xb9bcc4, d ? 1.6 : 2.0));
  const l = new THREE.DirectionalLight(0xffffff, 2.4); l.position.set(-t.r * 2, t.r * 4, t.r * 2.7); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0005;
  Object.assign(l.shadow.camera, { left: -t.r * 3, right: t.r * 3, top: t.r * 3, bottom: -t.r * 3, near: 0.1, far: t.r * 12 }); s.add(l);
  const m = new THREE.Mesh(t.g, new THREE.MeshStandardMaterial({ color: 0xf1efea, roughness: 0.55, metalness: 0 })); m.castShadow = true; m.receiveShadow = true; s.add(m);
  const gr = Math.max(60, Math.ceil(t.r * 5 / 10) * 10);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(gr, gr), new THREE.MeshStandardMaterial({ color: d ? 0x2a2b2e : 0xd7d8dc, roughness: 0.9 })); p.rotation.x = -Math.PI / 2; p.receiveShadow = true; s.add(p);
  const raster = new THREE.GridHelper(gr, gr / 10, d ? 0x3c3d42 : 0xc3c4c9, d ? 0x3c3d42 : 0xc3c4c9); raster.position.y = 0.02; s.add(raster);   // 1 cm wie auf dem Bett
  return s;
}
const blick = (cam, t, abstand) => { cam.position.set(-t.r * abstand * 0.9, t.r * abstand * 0.85, t.r * abstand * 1.25); cam.lookAt(0, t.mass.z * 0.4, 0); };
function renderer(canvas) {
  const r = new THREE.WebGLRenderer({ ...(canvas ? { canvas } : { preserveDrawingBuffer: true }), antialias: true, alpha: true });   // ohne Fläche: eigene, für Vorschau-Bilder
  r.toneMapping = THREE.NeutralToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); return r;
}

// Kleine Vorschau als Bild: ein gemeinsamer Renderer für alle, das Ergebnis bleibt je Adresse und Farbschema gemerkt
let klein = null; const bilder = new Map();
export async function vorschau(url, w = 320, h = 240) {
  const key = `${url}|${dunkel()}|${w}x${h}`; if (bilder.has(key)) return bilder.get(key);
  const t = await teilLaden(url); klein ??= renderer(null); klein.setSize(w, h, false);
  const cam = new THREE.PerspectiveCamera(30, w / h, 0.5, 5000); blick(cam, t, 2.1); klein.render(szene(t), cam);
  const d = klein.domElement.toDataURL('image/png'); bilder.set(key, d); return d;
}

// Großes Bild: ziehen dreht, scrollen zoomt; abbauen() gibt den Grafikspeicher frei
export class DruckBuehne {
  constructor(canvas) {
    this.c = canvas; this.r = renderer(canvas); this.cam = new THREE.PerspectiveCamera(30, 1.6, 0.5, 5000);
    this.orbit = new OrbitControls(this.cam, canvas); this.orbit.enablePan = false; this.orbit.maxPolarAngle = 1.5; this.orbit.addEventListener('change', () => this.render());
    this.ro = new ResizeObserver(() => this.groesse()); this.ro.observe(canvas);
  }
  async zeige(url) {
    const t = await teilLaden(url); this.s = szene(t); blick(this.cam, t, 2.7); this.orbit.target.set(0, t.mass.z * 0.4, 0);
    this.orbit.minDistance = t.r * 1.2; this.orbit.maxDistance = t.r * 8; this.orbit.update(); this.groesse(); return t;
  }
  groesse() { const w = this.c.clientWidth, h = this.c.clientHeight; if (!w || !h) return; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.render(); }
  render() { if (this.s && this.c.isConnected) this.r.render(this.s, this.cam); }
  abbauen() { this.ro.disconnect(); this.orbit.dispose(); this.r.dispose(); }
}

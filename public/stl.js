// STL für die Bühne der Assets. Eigener Leser ohne fremden Code:
// binär und als Text (ASCII). STL kommt aus CAD und Slicern in Millimetern mit z oben; die Bühne rechnet wie die .glb der Bauteile in Metern
// mit y oben. Darum: × 0,001, (x, y, z) → (x, z, −y) wie bl() in assets-buehne.js, Mitte über dem Boden, Unterseite auf y = 0.
//   stlLesen(arrayBuffer) → { lage: Float32Array (je Ecke x, y, z in Metern), normalen: Float32Array, dreiecke, groesse: [x, y, z] in mm }
//   modellLader(gltfLoader, THREE, { farbe }) → Objekt mit loadAsync(url) wie GLTFLoader: .stl über stlLesen, alles andere über den GLTFLoader
export function stlLesen(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const n = u8.length >= 84 ? dv.getUint32(80, true) : 0;
  const binaer = u8.length >= 84 && 84 + n * 50 === u8.length;   // Länge passt genau: binär (auch wenn der Kopf mit „solid“ beginnt)
  let roh;
  if (binaer) {
    roh = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) for (let j = 0; j < 9; j++) roh[i * 9 + j] = dv.getFloat32(84 + i * 50 + 12 + j * 4, true);
  } else {
    const t = new TextDecoder().decode(u8), z = [];
    for (const m of t.matchAll(/vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g)) z.push(+m[1], +m[2], +m[3]);
    if (!z.length || z.length % 9) throw new Error('Diese STL-Datei ist nicht lesbar.');
    roh = Float32Array.from(z);
  }
  const ecken = roh.length / 3; if (!ecken) throw new Error('Die STL-Datei hat keine Dreiecke.');
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < roh.length; i++) { const a = i % 3; if (roh[i] < min[a]) min[a] = roh[i]; if (roh[i] > max[a]) max[a] = roh[i]; }
  if (!min.every(Number.isFinite)) throw new Error('Die STL-Datei hat ungültige Zahlen.');
  const mx = (min[0] + max[0]) / 2, my = (min[1] + max[1]) / 2, k = 0.001, lage = new Float32Array(roh.length);
  for (let i = 0; i < ecken; i++) {   // mm, z oben → m, y oben; Mitte über dem Ursprung, Unterseite auf dem Boden
    const x = roh[i * 3] - mx, y = roh[i * 3 + 1] - my, zz = roh[i * 3 + 2] - min[2];
    lage[i * 3] = x * k; lage[i * 3 + 1] = zz * k; lage[i * 3 + 2] = -y * k;
  }
  // Flächennormalen aus den Ecken (die Normalen in der Datei sind oft falsch oder null)
  const normalen = new Float32Array(lage.length);
  for (let i = 0; i < lage.length; i += 9) {
    const ax = lage[i + 3] - lage[i], ay = lage[i + 4] - lage[i + 1], az = lage[i + 5] - lage[i + 2], bx = lage[i + 6] - lage[i], by = lage[i + 7] - lage[i + 1], bz = lage[i + 8] - lage[i + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (let j = 0; j < 9; j += 3) { normalen[i + j] = nx; normalen[i + j + 1] = ny; normalen[i + j + 2] = nz; }
  }
  return { lage, normalen, dreiecke: ecken / 3, groesse: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

export function modellLader(gltf, THREE, { farbe = '#b9bdc5' } = {}) {
  return {
    async loadAsync(url) {
      if (!/\.stl(\?|$)/i.test(url.split('#')[0])) return gltf.loadAsync(url);
      const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(`Die Datei fehlt (HTTP ${r.status})`);
      const s = stlLesen(await r.arrayBuffer()), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(s.lage, 3)); g.setAttribute('normal', new THREE.BufferAttribute(s.normalen, 3)); g.computeBoundingBox();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: farbe, roughness: 0.45, metalness: 0.05, name: 'STL' }));
      m.name = decodeURIComponent(url.split('?')[0].split('/').pop()).replace(/\.stl$/i, '');
      m.userData.stl = { dreiecke: s.dreiecke, groesse: s.groesse };
      const scene = new THREE.Group(); scene.add(m); return { scene };
    },
  };
}

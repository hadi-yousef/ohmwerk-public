// ESP32-S3-DevKitC-1 V1.1. Außenkontur und Stiftreihen nach Espressif DXF, 29.04.2022.
// Lokale x-Achse von der Antenne zum USB-Ende, z zur Reihe J1. Ursprung im Querschnitt von J1-1.
// Aufbauteile nach der Draufsicht. Höhen und unbemaßte Details sind Modellmaße (docs/MODELLE.md).
import * as T from 'three';

function druck(g, x, y, l, b, malen) {
  const c = document.createElement('canvas'), skala = 28;
  c.width = Math.round(l * skala); c.height = Math.round(b * skala);
  const a = c.getContext('2d');
  a.scale(skala, skala); a.textAlign = 'center'; a.textBaseline = 'middle';
  malen(a);
  const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  const m = new T.Mesh(new T.PlaneGeometry(l, b), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  m.position.set(x, y, 0); m.rotation.x = -Math.PI / 2; g.add(m);
}

export function devkit(pins, eintrag) {
  const links = pins['J1-1'], rechts = pins['J3-1'], ende = pins['J1-22'];
  if (!links || !rechts || !ende) return null;
  const laengs = new T.Vector3().subVectors(ende, links), quer = new T.Vector3().subVectors(links, rechts);
  if (Math.abs(laengs.length() - 21 * 2.54) > 0.01 || Math.abs(quer.length() - 22.86) > 0.01) return null;
  const g = new T.Group(), start = new T.Vector3().addVectors(links, rechts).multiplyScalar(0.5);
  g.position.copy(start);
  g.rotation.y = -Math.atan2(laengs.z, laengs.x);
  const gold = 0xe9b657, zinn = 0xc3c9ce, stahl = 0x929aa1, schwarz = 0x191b21, gruen = 0x0c4339;
  const arten = new Map(), pos = new T.Vector3(), q = new T.Quaternion(), faktor = new T.Vector3();
  // Gleiche Werkstoffe teilen einen Zeichenaufruf pro Form, unabhängig von der Anzahl der Pins.
  function setze(farbe, x, y, z, l, h, b, rund = false) {
    const key = farbe + (rund ? 'r' : '');
    if (!arten.has(key)) arten.set(key, { farbe, rund, matrizen: [] });
    arten.get(key).matrizen.push(new T.Matrix4().compose(pos.set(x, y, z), q, faktor.set(l, h, b)));
  }
  for (const [j, seite] of [['J1', 1], ['J3', -1]]) {
    setze(schwarz, 26.67, 1.25, seite * 11.43, 55.88, 2.5, 2.50);
    for (let i = 0; i < 22; i++) {
      const pin = pins[j + '-' + (i + 1)];
      if (!pin) return null;
      const ort = new T.Vector3().subVectors(pin, start).applyAxisAngle(new T.Vector3(0, 1, 0), -g.rotation.y);
      if (ort.distanceTo(new T.Vector3(i * 2.54, 0, seite * 11.43)) > 0.01) return null;
      setze(gold, ort.x, 0.9, ort.z, 0.635, 8.4, 0.635);
      setze(zinn, ort.x, 4.23, ort.z, 1.52, 0.30, 1.52, true);
      setze(stahl, ort.x, 4.47, ort.z, 1.06, 0.28, 1.06, true);
    }
  }
  const platte = new T.Mesh(new T.BoxGeometry(62.74, 1.6, 25.40), new T.MeshStandardMaterial({ color: 0x18272b, roughness: 0.46 }));
  platte.position.set(62.74 / 2 - 1.6, 3.30, 0); platte.name = 'DevKitC-1'; g.add(platte);
  druck(g, platte.position.x, 4.12, 62.74, 25.40, a => {
    a.fillStyle = '#e9ece1'; a.font = 'bold 0.83px sans-serif';
    for (const pin of eintrag.pins) {
      // Bei den zwei langen Leisten bleibt die Beschriftung jeweils zwischen den Lötpunkten lesbar.
      const nr = Number(pin.name.split('-')[1]);
      const z = pin.name.startsWith('J1-') ? 24.13 : 1.27;
      a.fillText(pin.titel.split(':')[0], 1.60 + (nr - 0.5) * 2.54, z, 1.23);
    }
    a.font = 'bold 1.02px sans-serif';
    for (const [text, x, z] of [['UART', 53.8, 19.42], ['USB', 53.8, 5.98], ['BOOT', 45.0, 17.88], ['RST', 45.0, 7.52]]) {
      a.save(); a.translate(x, z); a.rotate(-Math.PI / 2); a.fillText(text, 0, 0); a.restore();
    }
  });
  // WROOM-1 mit überstehender Leiterplattenantenne, Schirm und Lötstellen.
  setze(gruen, 6.45, 4.50, 0, 25.5, 0.8, 18);
  setze(stahl, 9.40, 6.02, 0, 17.45, 2.24, 15.92);
  setze(zinn, 9.40, 7.18, 0, 17.25, 0.10, 15.72);
  druck(g, 9.40, 7.25, 17.25, 15.72, a => {
    a.fillStyle = '#53575a'; a.font = 'bold 1.26px sans-serif';
    a.fillText('ESP32-S3', 8.625, 7.4); a.font = '0.95px sans-serif'; a.fillText('WROOM-1', 8.625, 9.25);
  });
  for (let i = 0; i < 11; i++) {
    setze(gold, -3.2, 4.93, i * 1.35 - 6.75, 4.5, 0.055, 0.38);
    if (i < 10) setze(gold, i % 2 ? -1.14 : -5.26, 4.93, i * 1.35 - 6.075, 0.38, 0.055, 1.36);
  }
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) setze(zinn, -0.5 + 1.27 * i, 4.34, s * 8.94, 0.76, 0.51, 1.12);
  for (let i = 0; i < 12; i++) setze(zinn, 19.1, 4.34, (i - 5.5) * 1.27, 1.12, 0.51, 0.76);
  // Spannungsregler, RGB-LED, Treiber und USB-UART-Wandler mit Kontakten.
  setze(schwarz, 24.9, 4.95, 0.35, 6.5, 1.7, 3.8);
  setze(stahl, 24.9, 4.23, -2.54, 4.3, 0.25, 2.28);
  for (const x of [22.65, 24.9, 27.15]) setze(zinn, x, 4.37, 3.15, 0.82, 0.55, 2.3);
  setze(0xf4eee2, 32.2, 4.84, 5.25, 4.7, 1.48, 4.7);
  setze(0xe4cca8, 32.2, 5.60, 5.25, 3.8, 0.06, 3.8, true);
  setze(schwarz, 40.94, 4.56, -0.86, 5, 0.92, 5);
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) {
    setze(zinn, 40.94 + i * 0.62, 4.22, -0.86 + s * 2.52, 0.31, 0.24, 0.82);
    setze(zinn, 40.94 + s * 2.52, 4.22, -0.86 + i * 0.62, 0.82, 0.24, 0.31);
  }
  for (const z of [-5.25, 0.15]) {
    setze(schwarz, 32.1, 4.69, z, 3, 1.18, 1.45);
    for (const i of [-1, 1]) setze(zinn, 32.1 + i, 4.31, z + 1.18, 0.48, 0.4, 0.99);
    setze(zinn, 32.1, 4.31, z - 1.18, 0.48, 0.4, 0.99);
  }
  for (const s of [-1, 1]) {
    for (const x of [37.6, 39.1, 40.6, 42.1, 49.8, 51.3]) {
      setze(0xa98458, x, 4.46, 6.08 * s, 0.86, 0.72, 1.60);
      for (const j of [-1, 1]) setze(zinn, x, 4.46, 6.08 * s + j * 0.72, 0.86, 0.74, 0.34);
    }
    const z = s * 5.18;
    setze(stahl, 47.36, 4.73, z, 3.18, 1.26, 4.5);
    setze(schwarz, 47.36, 5.73, z, 2.4, 0.8, 2.4, true);
    const usb = s * 6.72;
    setze(schwarz, 57.95, 5.56, usb, 5.78, 2.42, 6.96);
    for (const i of [-1, 1]) {
      setze(zinn, 58.36, 5.56 + i * 1.28, usb, 7.06, 0.21, 7.26);
      setze(zinn, 58.36, 5.56, usb + i * 3.53, 7.06, 2.55, 0.22);
    }
    setze(0x53535b, 61.23, 5.90, usb, 1.28, 0.55, 5.35);
    for (let i = -2; i <= 2; i++) setze(gold, 61.26, 5.60, usb + i * 0.68, 1.12, 0.08, 0.30);
  }
  for (const { farbe, rund, matrizen } of arten.values()) {
    const metall = [gold, zinn, stahl].includes(farbe);
    const m = new T.InstancedMesh(rund ? new T.CylinderGeometry(0.5, 0.5, 1, 20) : new T.BoxGeometry(),
      new T.MeshStandardMaterial({ color: farbe, metalness: metall ? 0.68 : 0, roughness: metall ? 0.36 : 0.65 }), matrizen.length);
    matrizen.forEach((v, i) => m.setMatrixAt(i, v)); g.add(m);
  }
  return g;
}

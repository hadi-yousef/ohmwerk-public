// Anpassung der SPICE-Diodenparameter IS, N und RS an abgelesene I(U)-Kennlinienpunkte aus Hersteller-Datenblättern.
// Modell nach kern/RECHENWERK.md Abschnitt 5.2:
//   I = IS * (exp((U - I * RS) / (N * U_T)) - 1)   <=>   U(I) = N * U_T * ln(I / IS + 1) + RS * I
// Konstanten nach CODATA 2018 bei SPICE-Nenntemperatur T = 300,15 K (27 °C):
//   k = 1,380649e-23 J/K, q = 1,602176634e-19 C  =>  U_T = k * T / q
// Physikalische Nebenbedingungen eines einzelnen pn-Übergangs:
//   N >= 1 (Sah, Noyce, Shockley, Proc. IRE 45, 1228–1243, 1957: Diffusion N = 1, Rekombination N = 2) und RS >= 0.
// Für I >> IS ist U(I) ≈ a + b * ln(I) + RS * I mit b = N * U_T und a = -N * U_T * ln(IS) ein strikt konvexes
// quadratisches Ausgleichsproblem auf dem konvexen Bereich { b >= U_T, RS >= 0 }; alle KKT-Randfälle werden exakt geprüft.

import { fileURLToPath } from 'node:url';

export const K_BOLTZMANN = 1.380649e-23;
export const Q_ELEMENTAR = 1.602176634e-19;
export const T_SPICE_K = 300.15;
export const U_T = (K_BOLTZMANN * T_SPICE_K) / Q_ELEMENTAR;

// Abgelesene Punkte [I in A, U in V] aus dem Vektordiagramm „Forward Current vs. Forward Voltage“ (T_a = 25 °C) auf Seite 3
// der fünf Kingbright-Datenblätter (600-DPI-Rasterung der Vektorgrafik, Achsenrahmen auf Subpixel vermessen).
export const LED_KENNLINIEN = [
  {
    typ: 'led-5mm-rot',
    hersteller: 'Kingbright',
    teilenummer: 'WP7113ID',
    dokument: 'Datenblatt WP7113ID (Spec No: DSAF0012 / 1101005042, Rev. V.14A)',
    stand: '08.01.2026',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf',
    seite: 'S. 3 (Forward Current vs. Forward Voltage, T_a = 25 °C)',
    punkte: [
      [0.0005, 1.6092],
      [0.0010, 1.6448],
      [0.0020, 1.6960],
      [0.0040, 1.7753],
      [0.0080, 1.8696],
      [0.0100, 1.9027],
      [0.0160, 1.9615],
      [0.0195, 1.9964],
    ],
  },
  {
    typ: 'led-5mm-gruen',
    hersteller: 'Kingbright',
    teilenummer: 'WP7113GD',
    dokument: 'Datenblatt WP7113GD (Spec No: DSAE9335 / 1101005001, Rev. V.12B)',
    stand: '02.04.2019',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113GD.pdf',
    seite: 'S. 3 (Forward Current vs. Forward Voltage, T_a = 25 °C)',
    cjo: { wert: 1.5e-11, seite: 'S. 2 (Electrical / Optical Characteristics: Capacitance C typ. 15 pF)' },
    punkte: [
      [0.0005, 1.8298],
      [0.0010, 1.8567],
      [0.0020, 1.8816],
      [0.0040, 1.9235],
      [0.0080, 1.9972],
      [0.0100, 2.0328],
      [0.0160, 2.1315],
      [0.0195, 2.1927],
    ],
  },
  {
    typ: 'led-5mm-gelb',
    hersteller: 'Kingbright',
    teilenummer: 'WP7113YD',
    dokument: 'Datenblatt WP7113YD (Spec No: DSAF2448 / 1101005405, Rev. V.11B)',
    stand: '08.01.2026',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113YD.pdf',
    seite: 'S. 3 (Forward Current vs. Forward Voltage, T_a = 25 °C)',
    punkte: [
      [0.0005, 1.7967],
      [0.0010, 1.8192],
      [0.0020, 1.8335],
      [0.0040, 1.8585],
      [0.0080, 1.9172],
      [0.0100, 1.9485],
      [0.0160, 2.0359],
      [0.0195, 2.0934],
    ],
  },
  {
    typ: 'led-5mm-blau',
    hersteller: 'Kingbright',
    teilenummer: 'WP7113QBC/D',
    dokument: 'Datenblatt WP7113QBC/D (Spec No: DSAG3481 / 1101005179, Rev. V.18B)',
    stand: '26.03.2025',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QBC-D.pdf',
    seite: 'S. 3 (Forward Current vs. Forward Voltage, T_a = 25 °C)',
    punkte: [
      [0.0005, 2.4736],
      [0.0010, 2.5705],
      [0.0020, 2.6538],
      [0.0050, 2.8067],
      [0.0100, 2.9994],
      [0.0150, 3.1597],
      [0.0200, 3.2977],
      [0.0250, 3.4046],
      [0.0295, 3.4966],
    ],
  },
  {
    typ: 'led-5mm-weiss',
    hersteller: 'Kingbright',
    teilenummer: 'WP7113QWC/D',
    dokument: 'Datenblatt WP7113QWC/D (Spec No: DSAI6407 / 1101023015, Rev. V.6B)',
    stand: '09.10.2023',
    url: 'https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QWC-D.pdf',
    seite: 'S. 3 (Forward Current vs. Forward Voltage, T_a = 25 °C)',
    cjo: { wert: 1e-10, seite: 'S. 2 (Electrical / Optical Characteristics: Capacitance C typ. 100 pF)' },
    punkte: [
      [0.0005, 2.4798],
      [0.0010, 2.5668],
      [0.0020, 2.6563],
      [0.0050, 2.8055],
      [0.0100, 3.0006],
      [0.0150, 3.1610],
      [0.0200, 3.2952],
      [0.0250, 3.4058],
      [0.0295, 3.4953],
    ],
  },
];

function loese3x3(M, y) {
  const A = M.map((z) => [...z]), B = [...y];
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-18) return null;
    [A[i], A[p]] = [A[p], A[i]];
    [B[i], B[p]] = [B[p], B[i]];
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let c = i; c < 3; c++) A[r][c] -= f * A[i][c];
      B[r] -= f * B[i];
    }
  }
  return [B[0] / A[0][0], B[1] / A[1][1], B[2] / A[2][2]];
}

export function spannungAusStrom(I, IS, N, RS) {
  return N * U_T * Math.log(I / IS + 1) + I * RS;
}

// Newton-Verfahren auf I = IS * (exp((U - I * RS) / (N * U_T)) - 1) zur Gegenprobe in Stromrichtung
export function stromAusSpannung(U, IS, N, RS) {
  let I = 0.01;
  for (let k = 0; k < 80; k++) {
    const arg = Math.min(700, (U - I * RS) / (N * U_T));
    const e = Math.exp(arg);
    const f = IS * (e - 1) - I;
    const df = -IS * e * (RS / (N * U_T)) - 1;
    const dI = -f / df;
    I = Math.max(0, I + dI);
    if (Math.abs(dI) <= 1e-15 * Math.max(1, I)) break;
  }
  return I;
}

const runde6 = (x) => Number(x.toPrecision(6));

export function kennlinieAnpassen(punkte) {
  if (!Array.isArray(punkte) || punkte.length < 3) {
    throw new Error('Mindestens drei Stützpunkte [I, U] erforderlich.');
  }
  let s1 = 0, sl = 0, si = 0, sll = 0, sli = 0, sii = 0, su = 0, slu = 0, siu = 0;
  for (const [I, U] of punkte) {
    const l = Math.log(I);
    s1 += 1; sl += l; si += I;
    sll += l * l; sli += l * I; sii += I * I;
    su += U; slu += l * U; siu += I * U;
  }

  const kandidaten = [];
  // 1. Inneres Optimum ohne aktive Schranke
  const frei = loese3x3([[s1, sl, si], [sl, sll, sli], [si, sli, sii]], [su, slu, siu]);
  if (frei && frei[1] >= U_T && frei[2] >= 0) {
    kandidaten.push({ a: frei[0], b: frei[1], RS: frei[2], rand: 'frei' });
  }
  // 2. Schranke N = 1 aktiv (b = U_T)
  {
    const b = U_T;
    let sy = 0, siy = 0;
    for (const [I, U] of punkte) {
      const y = U - b * Math.log(I);
      sy += y; siy += I * y;
    }
    const det = s1 * sii - si * si;
    if (Math.abs(det) > 1e-18) {
      const a = (sii * sy - si * siy) / det;
      const RS = (s1 * siy - si * sy) / det;
      if (RS >= 0) kandidaten.push({ a, b, RS, rand: 'N=1' });
    }
  }
  // 3. Schranke RS = 0 aktiv
  {
    const det = s1 * sll - sl * sl;
    if (Math.abs(det) > 1e-18) {
      const a = (sll * su - sl * slu) / det;
      const b = (s1 * slu - sl * su) / det;
      if (b >= U_T) kandidaten.push({ a, b, RS: 0, rand: 'RS=0' });
    }
  }
  // 4. Beide Schranken aktiv (b = U_T, RS = 0)
  {
    const b = U_T;
    const a = (su - b * sl) / s1;
    kandidaten.push({ a, b, RS: 0, rand: 'N=1,RS=0' });
  }

  const fehlerQuadrat = ({ a, b, RS }) =>
    punkte.reduce((sum, [I, U]) => {
      const d = a + b * Math.log(I) + RS * I - U;
      return sum + d * d;
    }, 0);

  kandidaten.sort((x, y) => fehlerQuadrat(x) - fehlerQuadrat(y));
  const best = kandidaten[0];
  const IS = runde6(Math.exp(-best.a / best.b));
  const N = runde6(best.b / U_T);
  const RS = runde6(best.RS);

  const abweichungen_mV = punkte.map(([I, U]) => (spannungAusStrom(I, IS, N, RS) - U) * 1000);
  const rms_mV = Math.sqrt(abweichungen_mV.reduce((s, e) => s + e * e, 0) / punkte.length);
  const max_mV = Math.max(...abweichungen_mV.map(Math.abs));

  return { IS, N, RS, rand: best.rand, rms_mV: runde6(rms_mV), max_mV: runde6(max_mV) };
}

export function anpassenAlle() {
  return LED_KENNLINIEN.map((eintrag) => ({
    ...eintrag,
    anpassung: kennlinieAnpassen(eintrag.punkte),
  }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`Thermospannung U_T(${T_SPICE_K} K) = ${(U_T * 1000).toFixed(6)} mV`);
  for (const e of anpassenAlle()) {
    const { IS, N, RS, rand, rms_mV, max_mV } = e.anpassung;
    console.log(
      `${e.typ.padEnd(16)} (${e.teilenummer.padEnd(11)}): IS = ${IS.toExponential(5)} A, N = ${N}, RS = ${RS} Ω` +
      ` [Rand: ${rand}, RMS = ${rms_mV.toFixed(2)} mV, max |ΔU| = ${max_mV.toFixed(2)} mV, ${e.punkte.length} Punkte]`
    );
  }
}

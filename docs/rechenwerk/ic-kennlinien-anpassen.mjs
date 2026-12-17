// Reproduzierbare Kennlinien-Anpassung und Datenblatt-Belege für analoge IC-Ersatzschaltungen.
// Verwendet dieselbe konvexe Ausgleichsrechnung (Shockley-Gleichung bei T = 300,15 K) wie led-kennlinie-anpassen.mjs.

import { fileURLToPath } from 'node:url';
import { kennlinieAnpassen, spannungAusStrom, stromAusSpannung, T_SPICE_K, U_T } from './led-kennlinie-anpassen.mjs';

// Sharp PC817X Series (Sheet No.: D2-A03101EN, Date Sep. 30, 2003), S. 7, Fig. 7:
// „Forward Current vs. Forward Voltage“ bei T_a = 25 °C (600-DPI-Rasterung, Achsenrahmen auf Subpixel vermessen).
export const PC817_IR_LED = {
  typ: 'pc817-dip4',
  hersteller: 'Sharp Corporation',
  teilenummer: 'PC817X',
  dokument: 'PC817X Series Data Sheet (Sheet No.: D2-A03101EN)',
  stand: '30.09.2003',
  url: 'https://components101.com/sites/default/files/component_datasheet/PC817%20Datasheet.pdf',
  seite: 'S. 7, Fig. 7 (Forward Current vs. Forward Voltage, T_a = 25 °C)',
  punkte: [
    [0.0010, 1.0734],
    [0.0020, 1.0892],
    [0.0030, 1.1023],
    [0.0050, 1.1351],
    [0.0100, 1.1949],
    [0.0200, 1.2731],
    [0.0300, 1.3178],
    [0.0500, 1.3953],
  ],
};

// Klemmdiode ULN2003A / ULN2803A (TI SLRS027T Abschnitt 5.6 S. 6 und ST DocID1536 Rev 4 Tabelle 4 S. 6):
// Clamp forward voltage V_F = 1,7 V typ. (max. 2,0 V) bei I_F = 350 mA; Sperrstrom I_R <= 50 µA bei V_R = 50 V.
// Mit Lehrbuch-Si-Übergang (IS = 1e-12 A, N = 1,2) ergibt sich RS = (1,7 - N*U_T*ln(0,35/IS + 1)) / 0,35 = 2,50 Ω.
export const ULN_KLEMMDIODE = {
  IS: 1e-12,
  N: 1.2,
  RS: 2.5,
  pruefpunkt: { I_F: 0.35, V_F_soll: 1.7 },
};

export function pc817Anpassen() {
  return {
    ...PC817_IR_LED,
    anpassung: kennlinieAnpassen(PC817_IR_LED.punkte),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(`Thermospannung U_T(${T_SPICE_K} K) = ${(U_T * 1000).toFixed(6)} mV`);
  const r = pc817Anpassen();
  const { IS, N, RS, rand, rms_mV, max_mV } = r.anpassung;
  console.log(
    `PC817 IR-LED: IS = ${IS.toExponential(5)} A, N = ${N}, RS = ${RS} Ω ` +
    `[Rand: ${rand}, RMS = ${rms_mV.toFixed(2)} mV, max |ΔU| = ${max_mV.toFixed(2)} mV, ${r.punkte.length} Punkte]`
  );
  for (const [I, U] of r.punkte) {
    const uMod = spannungAusStrom(I, IS, N, RS);
    const iBack = stromAusSpannung(uMod, IS, N, RS);
    console.log(
      `  I = ${(I * 1000).toFixed(1).padStart(4)} mA: Datenblatt ${U.toFixed(4)} V, ` +
      `Modell ${uMod.toFixed(4)} V (Δ = ${((uMod - U) * 1000).toFixed(2)} mV, Rückrechnung ${(iBack * 1000).toFixed(3)} mA)`
    );
  }
  const vfClamp = spannungAusStrom(
    ULN_KLEMMDIODE.pruefpunkt.I_F,
    ULN_KLEMMDIODE.IS,
    ULN_KLEMMDIODE.N,
    ULN_KLEMMDIODE.RS
  );
  console.log(
    `ULN Klemmdiode bei I_F = 350 mA: V_F = ${vfClamp.toFixed(4)} V (Datenblatt typ. ${ULN_KLEMMDIODE.pruefpunkt.V_F_soll} V)`
  );
}

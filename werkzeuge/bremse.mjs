//, Lösung WorldWideWebEngine a55629f (Datei sonst unverändert von dort).
// Neustart-Bremse (Vorsorge V11; Ursprung 22 821 Neustarts ohne Pause). Für alles, was von selbst neu startet
// oder etwas wiederholt: Jeder Start wird gezählt (gleitendes Fenster). Die ersten `frei` Starts im Fenster gehen sofort, danach wächst die
// Pause (basis · 2^n, höchstens `max`). So bleibt ein sofort wieder abstürzender Dienst bei einem Start je Minute, statt Tausende zu fressen.
//   const b = bremse({ fenster: 600000, frei: 3, basis: 1000, max: 60000 });   const pause = b.start();   // ms warten, dann starten
// `jetzt` nur für Tests (Uhr von außen).
export function bremse({ fenster = 10 * 60e3, frei = 3, basis = 1000, max = 60e3 } = {}) {
  const zeiten = [];
  const kuerzen = (jetzt) => { while (zeiten.length && jetzt - zeiten[0] > fenster) zeiten.shift(); };
  return {
    start(jetzt = Date.now()) { kuerzen(jetzt); zeiten.push(jetzt); const n = zeiten.length - frei; return n <= 0 ? 0 : Math.min(max, basis * 2 ** (n - 1)); },
    zahl(jetzt = Date.now()) { kuerzen(jetzt); return zeiten.length; },
    zuruecksetzen() { zeiten.length = 0; },
  };
}

// Mechanische Halteprüfung im Steckbrett. Reines Modul ohne three.js und ohne Systemaufrufe (Browser und Node).
// Je Stecker (Bein eines Bauteils mit belegten Beinen, Ende einer Steckbrücke) drei Fragen, jede nur mit Beleg beantwortet:
//   1. Passt die Drahtstärke in den Kontakt?   Drahtmaß (Katalog „beine“, Leitung) gegen den Bereich des Trägers.
//   2. Steckt der Draht tief genug?            Mögliche Einstecktiefe (Beinlänge minus Weg über dem Brett, höchstens die Dicke des Trägers)
//                                               gegen die Mindesttiefe des Trägers.
//   3. Hält er?                                Gemessene Haltekraft gegen die geforderte.
// Was fehlt, steht als „offen“ mit Grund da; es wird kein Halt behauptet. Federkräfte gebogener Beine und Reibung im Kontakt rechnet Ohmwerk nicht.
//
// Eingaben am Träger (Aufbau, docs/MECHANIK.md), jeder Wert { wert, quelle: 'gemessen' | 'datenblatt', fundstelle? }:
//   "mechanik": { "draht_min_mm": …, "draht_max_mm": …, "einstecktiefe_min_mm": …, "haltekraft_min_n": …, "vorlage": "busboard-bb830" }
// An der Leitung: "mechanik": { "leiter_mm", "einstecktiefe_mm", "haltekraft_n", … } (leitung.js). Am Bauteil: werte.haltekraft_n { wert, quelle }.
import { belegt } from './leitung.js';

// Vorlagen zum Übernehmen (nur wenn der Träger sie nennt; nie stillschweigend für ein „830er“ angenommen, das Fabrikat ist nicht belegt).
export const VORLAGEN = {
  'busboard-bb830': {
    name: 'BusBoard BB830',
    draht_min_mm: { wert: 0.4, quelle: 'datenblatt', fundstelle: 'BusBoard BB830, Rev. 7, S. 1, Insertion Wire Size (21 to 26 AWG)' },
    draht_max_mm: { wert: 0.7, quelle: 'datenblatt', fundstelle: 'BusBoard BB830, Rev. 7, S. 1, Insertion Wire Size (21 to 26 AWG)' },
  },
};

const komma = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
const herkunftVon = (w) => (w.quelle === 'gemessen' ? 'gemessen' : `${w.quelle}: ${w.fundstelle}`);

// Mechanik eines Trägers: { draht_min_mm?, draht_max_mm?, einstecktiefe_min_mm?, haltekraft_min_n?, herkunft: {}, ungeprueft? }
export function traegerMechanik(t, extra = null) {
  const roh = { ...(VORLAGEN[t?.mechanik?.vorlage] ?? {}), ...(t?.mechanik ?? {}), ...(extra ?? {}) }, aus = { herkunft: {} };
  for (const k of ['draht_min_mm', 'draht_max_mm', 'einstecktiefe_min_mm', 'haltekraft_min_n']) {
    const v = belegt(roh[k]); if (v !== null) { aus[k] = v; aus.herkunft[k] = herkunftVon(roh[k]); }
  }
  const eigen = (k) => t?.mechanik?.[k] || extra?.[k];
  if (roh.ungeprueft && ['draht_min_mm', 'draht_max_mm'].some((k) => !eigen(k))) aus.ungeprueft = roh.ungeprueft;
  return aus;
}

// Prüfung eines Steckers. s: { stecker, loch, draht: { wert, art: 'rund'|'vierkant', groesst?, herkunft }, tiefe: { wert, herkunft },
//   haltekraft_n?: { wert, herkunft } }, m: traegerMechanik(…), dicke: Dicke des Trägers in mm (Grenze für die Tiefe)
// → { stecker, loch, status: 'ok'|'warnung'|'fehler'|'offen', punkte: [{ frage, status, text }] }
export function steckerPruefen(s, m, dicke = null) {
  const punkte = [];
  // 1. Drahtstärke
  const d = s.draht?.wert, dg = s.draht?.groesst ?? d;
  if (!(d > 0)) punkte.push({ frage: 'draht', status: 'offen', text: 'Drahtstärke nicht belegt.' });
  else if (m.draht_min_mm === undefined && m.draht_max_mm === undefined) punkte.push({ frage: 'draht', status: 'offen', text: `Draht ${komma(d)} mm (${s.draht.herkunft}); Kontaktbereich des Trägers nicht belegt (Messwert oder Datenblatt am Träger eintragen).` });
  else {
    const zuDick = m.draht_max_mm !== undefined && dg > m.draht_max_mm + 1e-9, zuDuenn = m.draht_min_mm !== undefined && d < m.draht_min_mm - 1e-9;
    const bereich = `${m.draht_min_mm !== undefined ? komma(m.draht_min_mm) : '?'}–${m.draht_max_mm !== undefined ? komma(m.draht_max_mm) : '?'} mm (${m.herkunft.draht_max_mm ?? m.herkunft.draht_min_mm})`;
    const was = s.draht.art === 'vierkant' ? `Vierkant ${komma(d)}${dg !== d ? ` bis ${komma(dg)}` : ''} mm, Diagonale bis ${komma(dg * Math.SQRT2)} mm` : `Draht Ø ${komma(d)} mm`;
    const v = s.draht.art === 'vierkant' ? ' Der Bereich gilt für Runddraht; für Vierkant nennt ihn das Datenblatt nicht.' : '';
    let status = zuDick || zuDuenn ? 'fehler' : s.draht.art === 'vierkant' ? 'warnung' : 'ok';
    if (m.ungeprueft && status !== 'warnung') status = 'warnung';   // Urteil hängt an einem nicht selbst gelesenen Beleg
    if (status === 'fehler' && s.draht.art === 'vierkant') status = 'warnung';
    punkte.push({ frage: 'draht', status, text: `${was} (${s.draht.herkunft}); Kontakt ${bereich}.${zuDick ? ' Zu dick: Der Kontakt kann sich aufbiegen und danach dünne Drähte schlecht halten.' : ''}${zuDuenn ? ' Zu dünn: wackliger Kontakt möglich.' : ''}${v}${m.ungeprueft ? ` ${m.ungeprueft}` : ''}` });
  }
  // 2. Einstecktiefe
  const t = s.tiefe?.wert, tiefe = Number.isFinite(t) ? (dicke > 0 ? Math.min(t, dicke) : t) : null;
  if (tiefe === null) punkte.push({ frage: 'tiefe', status: 'offen', text: 'Einstecktiefe nicht belegt.' });
  else if (tiefe <= 0) punkte.push({ frage: 'tiefe', status: 'fehler', text: `Der Draht erreicht das Loch nicht (${s.tiefe.herkunft}).` });
  else if (m.einstecktiefe_min_mm === undefined) punkte.push({ frage: 'tiefe', status: 'offen', text: `Steckt bis ${komma(tiefe)} mm tief (${s.tiefe.herkunft}${dicke > 0 && t > dicke ? `, begrenzt durch ${komma(dicke)} mm Trägerdicke` : ''}); Mindesttiefe des Kontakts nicht belegt.` });
  else punkte.push({ frage: 'tiefe', status: tiefe >= m.einstecktiefe_min_mm - 1e-9 ? 'ok' : 'fehler', text: `Steckt bis ${komma(tiefe)} mm tief (${s.tiefe.herkunft}); nötig ${komma(m.einstecktiefe_min_mm)} mm (${m.herkunft.einstecktiefe_min_mm}).` });
  // 3. Haltekraft
  const f = s.haltekraft_n?.wert;
  if (!(f > 0)) punkte.push({ frage: 'halt', status: 'offen', text: 'Haltekraft nicht gemessen; Hersteller nennen sie für Steckbretter nicht im vorliegenden Beleg. Kein Urteil über den Halt.' });
  else if (m.haltekraft_min_n === undefined) punkte.push({ frage: 'halt', status: 'offen', text: `Haltekraft ${komma(f)} N (${s.haltekraft_n.herkunft}); geforderte Kraft nicht angegeben.` });
  else punkte.push({ frage: 'halt', status: f >= m.haltekraft_min_n - 1e-9 ? 'ok' : 'fehler', text: `Haltekraft ${komma(f)} N (${s.haltekraft_n.herkunft}); gefordert ${komma(m.haltekraft_min_n)} N (${m.herkunft.haltekraft_min_n}).` });
  const rang = { fehler: 3, warnung: 2, offen: 1, ok: 0 }, status = punkte.reduce((a, p) => (rang[p.status] > rang[a] ? p.status : a), 'ok');
  return { stecker: s.stecker, loch: s.loch, status, punkte };
}

// Haltekraft aus einem Wert mit Beleg: { wert, herkunft } oder null
export function kraftLesen(w) { const v = w?.quelle === 'gemessen' ? belegt(w) : null; return v === null ? null : { wert: v, herkunft: herkunftVon(w) }; }

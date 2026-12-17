// Gebogene Beine und versetzte Körper. Ein stehendes Bauteil bleibt in seinen Löchern; nur der Körper wandert um einen Versatz
// und eine Höhe, die Beine folgen als Knickzug. Wie weit das geht, begrenzen die belegten Beinlängen (Katalog „beine“ mit Fundstelle oder ein
// geprüfter Modellbeleg). Reines Modul ohne three.js und ohne Systemaufrufe: läuft im Browser (teile3d.js, szene.js, Werkbank) und in Node
// (werkzeuge/ohmwerk.mjs, werkzeuge/kollision.mjs, Tests).
//
// Im Aufbau (docs/AUFBAU.md):  "biegung": { "versatz_mm": [x, z], "hoehe_mm": h }
//   versatz_mm  Versatz der Körpermitte gegenüber der Mitte der Löcher, im Rahmen des Trägers von Pin 1 (x längs, z quer wie raster.js), mm
//   hoehe_mm    Unterkante des Körpers (bei der LED der Kragen) über der Trägeroberfläche, mm
// Weg eines Beins (vorher Knickzug mit rechten Winkeln): im Loch EINSTECKTIEFE mm, senkrecht hoch, Biegung mit Radius,
// waagrecht um den Versatz, Biegung zurück, senkrecht knick mm bis zum Körper. knick ist der belegte Mindestabstand vom Körper bis zum Beginn der
// ersten Biegung (bei Kingbright 3 mm). Biegeradius: Innenradius aus der Biegung (radius_innen_mm, etwa gemessen), sonst aus den Beindaten
// (biegeradius_innen_min_mm mit Fundstelle), sonst 0: der kleinste geometrisch mögliche Radius, der Draht scharf um seine Innenkante gefaltet.
// Mittellinie R = Innenradius + halbe Drahtstärke (Vierkant mit Größtmaß, sichere Seite für die Höhe). Ob der Draht den Radius verträgt, nennt
// kein vorliegendes Datenblatt: nicht geprüft. Ist der Versatz kleiner als 2·R, wird mit zwei flacheren Bögen (Winkel θ < 90°) gebogen.
// Federkraft und Halt im Steckbrett: public/ohm/mechanik.js (nur mit Messwerten oder Belegen, sonst offen).
// Diese Rechnung sagt, ob die belegte Länge für den Weg reicht und wie tief das Bein danach noch stecken kann.
import { TIEF } from './leitung.js';

export const EINSTECKTIEFE = TIEF;   // mm im Loch, Modellmaß von Ohmwerk wie die Steckbrücken (leitung.js), nicht aus einem Datenblatt
export const STEHEND = new Set(['led', 'elko']);   // Körperformen in teile3d.js, die gebogene Beine zeichnen können
const EPS = 0.01;
const r2 = (x) => Math.round(x * 100) / 100;
const komma = (x) => String(r2(x)).replace('.', ',');

// Flanschhöhe der Werkbank wie in bauteile/modelle.json.
export const LED_GERADE = { versatz: { x: 0, z: 0 }, hoehe: 1.6, knick: 0 };

// Die waagrechte Drahtmitte liegt mindestens eine halbe Kantenlänge über dem Brett.
// Nur mit belegtem Vierkant. Auf das nächste Hundertstel aufrunden.
// Drahtstärke für die Rechnung: Vierkant-Größtmaß, sonst Nennmaß, sonst runder Draht (draht_mm), sonst 0 (nicht belegt: Mittellinie)
export function drahtDicke(beine) {
  for (const k of ['draht_quadrat_max_mm', 'draht_quadrat_mm', 'draht_mm']) if (Number.isFinite(beine?.[k]) && beine[k] > 0) return beine[k];
  return 0;
}
// Innenradius der Biegung mit Herkunft: { wert, herkunft }
export function innenRadius(beine, b = null) {
  if (Number.isFinite(b?.radius_innen_mm)) return { wert: b.radius_innen_mm, herkunft: 'in der Biegung angegeben' };
  if (Number.isFinite(beine?.biegeradius_innen_min_mm) && beine.biegeradius_innen_min_mm >= 0) return { wert: beine.biegeradius_innen_min_mm, herkunft: beine.fundstelle };
  return { wert: 0, herkunft: 'kein Mindestradius belegt: kleinster geometrisch möglicher Radius (scharf gefaltet), Verträglichkeit nicht geprüft' };
}
// Mittellinienradius R
export const mittenRadius = (beine, b = null) => innenRadius(beine, b).wert + drahtDicke(beine) / 2;
// Zwei Bögen mit Radius R für den waagrechten Versatz d: Winkel θ, gerades Stück, verbrauchte Höhe und Länge der Bögen samt Geradem
export function sBogen(d, R) {
  if (!(d > EPS)) return { theta: 0, gerade: 0, hoehe: 0, laenge: 0 };
  if (!(R > EPS)) return { theta: Math.PI / 2, gerade: d, hoehe: 0, laenge: d };
  const theta = d >= 2 * R ? Math.PI / 2 : Math.acos(1 - d / (2 * R));
  const gerade = d >= 2 * R ? d - 2 * R : 0;
  return { theta, gerade, hoehe: 2 * R * Math.sin(theta), laenge: 2 * R * theta + gerade };
}
// Kleinste Höhe der Körperunterkante: Abstand bis zur ersten Biegung plus Höhe der beiden Bögen. Ohne d: volle 90°-Bögen (sichere Seite).
// Auf das nächste Hundertstel aufgerundet.
export function biegeHoehe(beine, d = Infinity, b = null) {
  return Math.ceil(((beine?.biegung_abstand_min ?? 0) + sBogen(d, mittenRadius(beine, b)).hoehe) * 100 - 1e-9) / 100;
}
// Größter Versatz, den ein Bein der Länge L (mm, ohne Abzug) bei Höhe h noch schafft (Teil im Loch EINSTECKTIEFE). Für die Anzeige der Reichweite.
export function reichweite(L, h, R) {
  const frei = L - EINSTECKTIEFE - h; if (frei < -EPS) return null;
  const voll = frei + (4 - Math.PI) * R;   // ab d ≥ 2R: d = L − Tiefe − h + (4 − π)·R
  if (voll >= 2 * R) return Math.floor(voll * 100 + 1e-9) / 100;
  let lo = 0, hi = 2 * R; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (laengeUeber(h, m, R) <= L - EINSTECKTIEFE) lo = m; else hi = m; }
  return Math.floor(lo * 100 + 1e-9) / 100;
}
// Abgewickelte Länge eines Beins über dem Träger (ohne den Teil im Loch) für Höhe h, Versatz d, Radius R
export function laengeUeber(h, d, R) { const s = sBogen(d, R); return d > EPS ? h - s.hoehe + s.laenge : h; }

// Beindaten eines Typs: aus dem Katalog („beine“ mit Fundstelle) oder aus einem geprüften Modellbeleg (kontakte.beine). null = nicht belegt.
export function beineVon(eintrag, beleg = null) {
  const k = eintrag?.beine;
  if (k?.fundstelle && k.laenge_min > 0 && k.biegung_abstand_min > 0) return { ...k, herkunft: 'katalog' };
  const b = beleg?.status === 'geprueft' ? beleg.kontakte?.beine : null;
  if (b && b.laenge_min > 0 && b.biegung_abstand_min > 0) return { ...b, fundstelle: beleg.herkunft?.fundstelle ?? beleg.herkunft?.text ?? 'Modellbeleg', herkunft: 'modellbeleg' };
  return null;
}

// Belegte Länge je Pin: { Pin: { mm, rechnung } }. Die Kathode einer LED ist kürzer (kathode_kuerzer) mit Toleranz (kathode_toleranz): sichere Seite.
export function beinLaengen(beine, pinNamen) {
  const aus = {};
  for (const p of pinNamen) {
    const kurz = p === 'K' && beine.kathode_kuerzer ? beine.kathode_kuerzer + (beine.kathode_toleranz ?? 0) : 0;
    aus[p] = { mm: r2(beine.laenge_min - kurz), rechnung: kurz ? `${komma(beine.laenge_min)} − ${komma(beine.kathode_kuerzer)} kürzer − ${komma(beine.kathode_toleranz ?? 0)} Toleranz` : `mindestens ${komma(beine.laenge_min)}` };
  }
  return aus;
}

// Eingabe vereinheitlichen: { versatz_mm: [x, z], hoehe_mm } aus { versatz_mm }, { versatz_x_mm, versatz_z_mm } oder { x, z }. null/false = gerade.
export function biegungLesen(roh, beine) {
  if (roh === null || roh === false || roh === undefined || roh?.gerade === true) return null;
  if (typeof roh !== 'object') throw new Error('biegung: { versatz_mm: [x, z], hoehe_mm } oder null für gerade Beine.');
  const v = Array.isArray(roh.versatz_mm) ? roh.versatz_mm : [roh.versatz_x_mm ?? roh.x ?? 0, roh.versatz_z_mm ?? roh.z ?? 0];
  const x = Number(v[0]), z = Number(v[1]);
  if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('biegung.versatz_mm: zwei Zahlen in mm, etwa [3, 0].');
  const versetzt = Math.hypot(x, z) > EPS;
  let ri = roh.radius_innen_mm;
  if (ri !== undefined && ri !== null && ri !== '') { ri = Number(ri); if (!Number.isFinite(ri) || ri < 0) throw new Error('biegung.radius_innen_mm: Innenradius der Biegung in mm, 0 oder größer (etwa gemessen).'); } else ri = null;
  const r = ri === null ? {} : { radius_innen_mm: r2(ri) };
  let h = roh.hoehe_mm ?? roh.hoehe;
  if (h === undefined || h === null || h === '') h = versetzt ? biegeHoehe(beine, Math.hypot(x, z), r) : null;
  h = h === null ? null : Number(h);
  if (h !== null && !Number.isFinite(h)) throw new Error('biegung.hoehe_mm: Zahl in mm (Unterkante des Körpers über dem Träger).');
  if (!versetzt && (h === null || h <= EPS)) return null;
  return { versatz_mm: [r2(x), r2(z)], hoehe_mm: r2(h ?? 0), ...r };
}

// Prüfen, ob die belegten Längen für den Weg reichen. eintrag: Katalog, b: { versatz_mm, hoehe_mm } (biegungLesen), pinNamen: Pins im Loch.
// → { ok, biegung, fehler: [Text], hinweise: [Text], beine: [{ pin, noetig_mm, da_mm, rest_mm, rechnung }], fundstelle }
export function biegungPruefen(eintrag, b, pinNamen, beleg = null) {
  const fehler = [], hinweise = [], form = eintrag?.form?.art;
  if (!b) return { ok: true, biegung: null, fehler, hinweise, beine: [] };
  if (!STEHEND.has(form)) fehler.push(`${eintrag?.name ?? 'Dieses Teil'} steht nicht auf geraden Beinen (Form „${form ?? 'unbekannt'}“): Biegen gibt es für LED und Elko.`);
  const beine = beineVon(eintrag, beleg);
  if (!beine) fehler.push('Beinlänge nicht belegt: Katalog „beine“ mit Fundstelle fehlt und kein geprüfter Modellbeleg nennt sie. Ohne belegte Länge wird nicht gebogen (nicht geraten).');
  if (pinNamen.length < 2) fehler.push('Nur Teile, deren Pins in Löchern stecken, lassen sich biegen.');
  if (fehler.length) return { ok: false, biegung: b, fehler, hinweise, beine: [] };
  const d = Math.hypot(b.versatz_mm[0], b.versatz_mm[1]), h = b.hoehe_mm, a = beine.biegung_abstand_min;
  const ri = innenRadius(beine, b), R = ri.wert + drahtDicke(beine) / 2, hmin = biegeHoehe(beine, d, b);
  if (Number.isFinite(b.radius_innen_mm) && Number.isFinite(beine.biegeradius_innen_min_mm) && b.radius_innen_mm < beine.biegeradius_innen_min_mm - EPS)
    fehler.push(`Innenradius ${komma(b.radius_innen_mm)} mm ist kleiner als der belegte Mindestradius ${komma(beine.biegeradius_innen_min_mm)} mm (${beine.fundstelle}).`);
  if (h < -EPS) fehler.push('Höhe unter null: Der Körper läge im Träger.');
  if (d > EPS && h < a - EPS) fehler.push(`Höhe ${komma(h)} mm reicht nicht zum Biegen: Die erste Biegung liegt frühestens ${komma(a)} mm unter dem Körper (${beine.fundstelle}). Höhe mindestens ${komma(hmin)} mm.`);
  else if (d > EPS && h < hmin - EPS) fehler.push(`Höhe mindestens ${komma(hmin)} mm. Sonst ragt der Draht ins Brett (${komma(a)} mm bis zur Biegung plus ${komma(hmin - a)} mm für zwei Bögen mit Radius ${komma(R)} mm in der Drahtmitte).`);
  const L = beinLaengen(beine, pinNamen), aus = [], ueber = laengeUeber(h, d, R), spar = h + d - ueber;
  for (const p of pinNamen) {
    const noetig = EINSTECKTIEFE + ueber, da = L[p].mm, rest = da - noetig;
    const rechnung = `${komma(EINSTECKTIEFE)} im Loch + ${komma(h)} Höhe${d > EPS ? ` + ${komma(d)} Versatz` : ''}${spar > 0.005 ? ` − ${komma(spar)} durch die Bögen` : ''} = ${komma(noetig)} mm; belegt ${komma(da)} mm (${L[p].rechnung})`;
    aus.push({ pin: p, noetig_mm: r2(noetig), da_mm: da, rest_mm: r2(rest), ueber_mm: r2(ueber), einstecktiefe_moeglich_mm: r2(da - ueber), rechnung });
    if (rest < -EPS) fehler.push(`Bein ${p} reicht nicht: ${rechnung}. Es fehlen ${komma(-rest)} mm.`);
  }
  hinweise.push(`Weg mit zwei Bögen gerechnet: Innenradius ${komma(ri.wert)} mm (${ri.herkunft}), Mittellinie ${komma(R)} mm. Federkraft und Halt im Steckbrett sind nicht belegt; ob der Aufbau so hält, ist ohne Messung nicht geprüft (Halteprüfung). ${komma(EINSTECKTIEFE)} mm im Loch sind ein Modellmaß von Ohmwerk; das Bein kann bis ${komma(Math.min(...aus.map((x) => x.einstecktiefe_moeglich_mm)))} mm tief stecken.`);
  return { ok: !fehler.length, biegung: b, fehler, hinweise, beine: aus, fundstelle: beine.fundstelle };
}

// Versatz aus dem Rahmen des Trägers in die Welt drehen (gleiche Drehung wie raster.js inWelt, ohne Verschiebung)
export function versatzWelt(traeger, v) {
  const w = ((Number(traeger?.lage?.drehung) || 0) * Math.PI) / 180, c = Math.cos(w), s = Math.sin(w);
  return { x: v[0] * c + v[1] * s, z: -v[0] * s + v[1] * c };
}
// und zurück (Welt → Rahmen des Trägers)
export function versatzLokal(traeger, v) {
  const w = ((Number(traeger?.lage?.drehung) || 0) * Math.PI) / 180, c = Math.cos(w), s = Math.sin(w);
  return [v.x * c - v.z * s, v.x * s + v.z * c];
}
// Biegung eines Bauteils in Weltmaßen: { versatz: { x, z }, hoehe, knick } oder null
export function biegungWelt(aufbau, teil, eintrag = null, beleg = null) {
  const b = teil?.biegung; if (!b || !Array.isArray(b.versatz_mm)) return null;
  const ref = Object.values(teil.pins ?? {}).find((r) => typeof r === 'string' && r.includes(':'));
  const t = ref && (aufbau?.traeger ?? []).find((q) => q.id === ref.slice(0, ref.indexOf(':')));
  const beine = beineVon(eintrag, beleg);
  return { versatz: versatzWelt(t, b.versatz_mm), hoehe: Number(b.hoehe_mm) || 0, knick: beine?.biegung_abstand_min ?? 0, radius: beine ? mittenRadius(beine, b) : 0 };
}

// Wege der Beine in der Welt. pins: { Pin: Weltpunkt der Lochmitte auf der Oberfläche }, bw: biegungWelt(…) mit radius (Mittellinie, Vorgabe 0).
// → { mitte: { x, y, z } (Mitte der Körperunterkante), oben: y der Oberfläche, wege: { Pin: [Punkte] }, laengen: { Pin: mm abgewickelt mit Teil im Loch } }
// Bögen als Folge von BOGEN_STUECKE Sehnen je Bogen (zum Zeichnen und für Kollisionen); die Länge ist genau gerechnet.
export const BOGEN_STUECKE = 8;
export function beinWege(pins, bw) {
  const P = Object.entries(pins).filter(([, p]) => p); if (!P.length) return null;
  const oben = Math.max(...P.map(([, p]) => p.y)), v = bw?.versatz ?? { x: 0, z: 0 }, h = bw?.hoehe ?? 0, k = Math.min(bw?.knick ?? 0, h), R = Math.max(0, bw?.radius ?? 0);
  const cx = P.reduce((s, [, p]) => s + p.x, 0) / P.length + v.x, cz = P.reduce((s, [, p]) => s + p.z, 0) / P.length + v.z;
  const d = Math.hypot(v.x, v.z), versetzt = d > EPS, ux = versetzt ? v.x / d : 0, uz = versetzt ? v.z / d : 0, sb = sBogen(d, R);
  const wege = {}, laengen = {};
  for (const [n, p] of P) {
    const Y = oben + h, w = [{ x: p.x, y: p.y - EINSTECKTIEFE, z: p.z }], at = (s, y) => ({ x: p.x + ux * s, y, z: p.z + uz * s });
    if (versetzt) {
      const yb = Math.max(Y - k - sb.hoehe, p.y), th = sb.theta;
      w.push(at(0, yb));
      if (R > EPS) for (let i = 1; i <= BOGEN_STUECKE; i++) { const ps = (th * i) / BOGEN_STUECKE; w.push(at(R - R * Math.cos(ps), yb + R * Math.sin(ps))); }
      const yo = Math.max(Y - k, yb);
      if (R > EPS) for (let i = 0; i <= BOGEN_STUECKE; i++) { const ph = -th + (th * i) / BOGEN_STUECKE; w.push(at(d - R + R * Math.cos(ph), yo + R * Math.sin(ph))); }
      else w.push(at(0, yo), at(d, yo));
    }
    w.push(at(d, Y));
    const sauber = w.filter((q, i) => !i || Math.hypot(q.x - w[i - 1].x, q.y - w[i - 1].y, q.z - w[i - 1].z) > 1e-9);
    wege[n] = sauber;
    laengen[n] = EINSTECKTIEFE + (p.y - oben) + (versetzt ? laengeUeber(h, d, R) : h) + (Y - oben - h);
  }
  return { mitte: { x: cx, y: oben + h, z: cz }, oben, wege, laengen };
}

// Beine eines liegenden (axialen) Teils wie in teile3d.js axial(): senkrecht aus dem Loch bis zur Achse (halber Durchmesser + 0,35 mm über dem
// höheren Loch, Modellmaß von Ohmwerk), dann waagrecht bis zum Körperende. → { Pin: [Punkte] }
export const AXIAL_LUFT = 0.35;
export function axialBeinWege(pa, pb, { laenge, durchmesser }) {
  const h = Math.max(pa.y, pb.y) + durchmesser / 2 + AXIAL_LUFT, A = { x: pa.x, y: h, z: pa.z }, B = { x: pb.x, y: h, z: pb.z };
  const l = Math.hypot(B.x - A.x, B.z - A.z); if (l < 1e-9) return null;
  const ux = (B.x - A.x) / l, uz = (B.z - A.z) / l, mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, halb = Math.min(laenge / 2, l / 2 - 0.6);
  return { a: [{ ...pa, y: pa.y - EINSTECKTIEFE }, A, { x: mx - ux * halb, y: h, z: mz - uz * halb }], b: [{ ...pb, y: pb.y - EINSTECKTIEFE }, B, { x: mx + ux * halb, y: h, z: mz + uz * halb }], achse: h, halb };
}

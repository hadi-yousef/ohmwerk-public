// Form und Länge einer Steckbrücke (Mechanik und Wege). Reines Modul ohne three.js und ohne Systemaufrufe: dieselben
// Punkte für den 3D-Körper (teile3d.js), die Länge im Aufbau (Server, Rechenkern) und die Kollisionen (werkzeuge/kollision.mjs).
//
// Steckdraht-Form: Der Draht steckt TIEF mm im Loch, blank bis knapp über den
// Lochmund, steigt senkrecht, biegt mit kleinem Radius in die Waagrechte, läuft auf einer Höhe den Weg in der Draufsicht entlang (Ecken mit demselben
// kleinen Radius) und biegt am Ziel senkrecht hinunter. Den Weg in der Draufsicht und die Höhe sucht wege.js aus dem ganzen Aufbau.
// Bis 16.12.2026 war jede Brücke ein Bügel gerade von Loch zu Loch mit großen Viertelbögen (Radius bis 16 mm). Er kannte die Körper dazwischen
// nicht und lief durch Platinen und Displays.
export const TIEF = 3;
// Auf der Lötseite einer 1,6-mm-Platine ragt der Draht nur in das Loch, nicht oben hinaus (Modellmaß, nicht gemessen)
export const TIEF_UNTEN = 1.2;
export const LEITUNG_MODELL = { aussen_mm: 1.24, tief_mm: TIEF, querschnitt_mm2: 0.205,
  fundstelle: 'Modellmaß von Ohmwerk (Außendurchmesser 1,24 mm des gezeichneten Schlauchs, 3 mm im Loch); Querschnitt 0,205 mm² (AWG 24) wie im Kern' };
// Biegeradius der Mittellinie und blankes Stück über dem Loch: Modellmaße der Steckdraht-Form, keine Messung.
export const DRAHT = { rho_mm: 1.6, blank_mm: 0.35,
  fundstelle: 'Modellmaß von Ohmwerk (Biegeradius höchstens 1,6 mm, Draht bis 0,35 mm über dem Lochmund blank)' };
const BOGEN_STUECKE = 8;   // Sehnen je Viertelbogen in der Zeichnung; die Länge rechnet mit dem echten Bogen

// Wert mit Beleg lesen: { wert, quelle, fundstelle? } → Zahl oder null
export function belegt(w) {
  if (!w || typeof w !== 'object' || !Number.isFinite(Number(w.wert)) || !(Number(w.wert) > 0)) return null;
  if (w.quelle === 'gemessen' || ((w.quelle === 'datenblatt' || w.quelle === 'katalog') && w.fundstelle)) return Number(w.wert);
  return null;
}
const beleg = (w) => (w.quelle === 'gemessen' ? `gemessen${w.geraet ? ` (${w.geraet}${w.datum ? `, ${w.datum}` : ''})` : ''}` : `${w.quelle}: ${w.fundstelle}`);

// Maße einer Leitung mit Herkunft je Wert: { aussen_mm, leiter_mm, tief_mm, laenge_mm?, bogen_mm?, biegeradius_innen_min_mm?, rho_mm, herkunft: { … } }
// bogen_mm: im Aufbau gewählte Höhe der Mittellinie über dem Brett (fest); ohne Wahl sucht wege.js die Höhe.
export function leitungsMasse(l = {}) {
  const m = l.mechanik ?? {}, herkunft = {}, aus = {}, seite = l?.seite === 'unten' ? 'unten' : 'oben';
  const nimm = (k, modell, text) => { const v = belegt(m[k]); if (v !== null) { aus[k] = v; herkunft[k] = beleg(m[k]); } else if (modell !== undefined) { aus[k] = modell; herkunft[k] = text; } };
  nimm('aussen_mm', LEITUNG_MODELL.aussen_mm, 'Modellmaß von Ohmwerk (nicht gemessen)');
  nimm('einstecktiefe_mm', seite === 'unten' ? TIEF_UNTEN : LEITUNG_MODELL.tief_mm, seite === 'unten' ? 'Modellmaß von Ohmwerk für die Lötseite (1,2 mm im 1,6-mm-Loch, nicht gemessen)' : 'Modellmaß von Ohmwerk (nicht gemessen)');
  const q = Number(l.querschnitt_mm2) > 0 ? Number(l.querschnitt_mm2) : LEITUNG_MODELL.querschnitt_mm2;
  const leiter = belegt(m.leiter_mm);
  aus.leiter_mm = leiter ?? Math.round(Math.sqrt((4 * q) / Math.PI) * 1000) / 1000;
  herkunft.leiter_mm = leiter !== null ? beleg(m.leiter_mm) : `aus dem Querschnitt ${String(q).replace('.', ',')} mm²${l.querschnitt_mm2 ? '' : ' (Vorgabe AWG 24)'}: d = √(4·A/π)`;
  nimm('laenge_mm'); nimm('biegeradius_innen_min_mm'); nimm('haltekraft_n');
  if (Number(l.bogen_mm) > 0) { aus.bogen_mm = Number(l.bogen_mm); herkunft.bogen_mm = 'im Aufbau gewählt'; }
  // Biegeradius der Mittellinie: Modellmaß, mindestens so groß, dass ein belegter Mindestradius innen eingehalten ist
  const innen = aus.biegeradius_innen_min_mm;
  aus.rho_mm = Math.max(DRAHT.rho_mm, innen !== undefined ? innen + aus.aussen_mm / 2 : 0);
  herkunft.rho_mm = innen !== undefined && aus.rho_mm > DRAHT.rho_mm ? `Mindestradius innen ${String(innen).replace('.', ',')} mm + halber Außendurchmesser` : DRAHT.fundstelle;
  return { ...aus, seite, tief_mm: aus.einstecktiefe_mm, herkunft };
}
// Tiefste Höhe der Mittellinie über dem Brett: Die Biegung aus dem Loch beginnt erst über dem blanken Stück.
export const hoeheMin = (m = leitungsMasse()) => DRAHT.blank_mm + m.rho_mm;

// ── Mittellinie aus einem Weg ────────────────────────────────────────────────────────────────────────────────────────────────────
const PL = (p) => ({ x: p.x, z: p.z });
// Doppelte Punkte weg, Punkte auf einer Geraden zusammenlegen
export function planSaeubern(plan) {
  const P = [];
  for (const p of plan) { const q = P[P.length - 1]; if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 1e-6) P.push(PL(p)); }
  for (let i = 1; i + 1 < P.length;) {
    const a = P[i - 1], b = P[i], c = P[i + 1], k = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x), d = (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z);
    if (Math.abs(k) < 1e-9 && d > 0) P.splice(i, 1); else i++;
  }
  return P;
}
// Mittellinie einer Brücke. a, b: Lochmünder { x, y, z } (y = Oberfläche oder bei seite 'unten' Unterseite des Trägers); plan: Punkte in der Draufsicht
// von a nach b (erster bei a, letzter bei b); hoehe: Abstand des waagrechten Teils von der Trägerfläche (positiv, bei 'unten' nach −y); o: { tief, rho, seite }.
// → { punkte, laenge (abgewickelt, Stifte im Loch eingeschlossen, mit echten Bögen), rho_min (kleinster benutzter Radius), y (waagrechter Teil),
//     blank: [Index des Punkts, an dem die Isolierung am Anfang beginnt, Index am Ende] }
export function linieAusPlan(a, b, plan, hoehe, o = {}) {
  const dir = o.seite === 'unten' ? -1 : 1;
  const tief = o.tief ?? (dir < 0 ? TIEF_UNTEN : TIEF), rhoMax = o.rho ?? DRAHT.rho_mm, blank = DRAHT.blank_mm;
  const basis = dir > 0 ? Math.max(a.y, b.y) : Math.min(a.y, b.y), y = basis + dir * hoehe;
  let P = planSaeubern([PL(a), ...(plan ?? []).map(PL), PL(b)]);
  if (P.length < 2) P = [PL(a), { x: a.x + 1e-3, z: a.z }];   // beide Enden im selben Punkt: kein Weg, nur zum Zeichnen
  const S = []; for (let i = 0; i + 1 < P.length; i++) { const dx = P[i + 1].x - P[i].x, dz = P[i + 1].z - P[i].z, L = Math.hypot(dx, dz); S.push({ L, ux: dx / L, uz: dz / L }); }
  const n = S.length;
  // Radien: senkrechte Biegung an beiden Enden, waagrechte Ecken. Jedes Ende eines Stücks darf höchstens die Hälfte des Stücks nehmen.
  // Platz für die senkrechte Biegung über dem blanken Stück (1e-9 mm Rechengenauigkeit: y − a.y ist in Gleitkomma nicht genau die Höhe)
  const distA = dir * (basis - a.y) + hoehe, distB = dir * (basis - b.y) + hoehe;
  const platzA = distA - blank + 1e-9, platzB = distB - blank + 1e-9;
  const rA = Math.max(0, Math.min(rhoMax, S[0].L / 2, platzA)), rB = Math.max(0, Math.min(rhoMax, S[n - 1].L / 2, platzB));
  const ecken = [];
  for (let i = 1; i < n; i++) {
    const u = S[i - 1], v = S[i], c = Math.max(-1, Math.min(1, u.ux * v.ux + u.uz * v.uz)), phi = Math.acos(c), t = Math.tan(phi / 2);
    const r = t > 1e-9 ? Math.max(0, Math.min(rhoMax, Math.min(u.L, v.L) / 2 / t)) : 0;
    ecken.push({ i, u, v, phi, r, t: r * t });
  }
  const punkte = [], add = (p) => { const q = punkte[punkte.length - 1]; if (!q || Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > 1e-9) punkte.push(p); };
  add({ x: a.x, y: a.y - dir * tief, z: a.z }); add({ x: a.x, y: a.y + dir * Math.min(blank, distA), z: a.z });
  const blankA = punkte.length - 1;
  // Steigen (bzw. Absteigen auf der Lötseite) und senkrechte Biegung am Anfang
  const d0 = S[0], cA = { x: a.x + d0.ux * rA, z: a.z + d0.uz * rA, y: y - dir * rA };
  add({ x: a.x, y: y - dir * rA, z: a.z });
  for (let k = 1; k <= BOGEN_STUECKE; k++) { const s = (Math.PI / 2) * (k / BOGEN_STUECKE); add({ x: cA.x - d0.ux * rA * Math.cos(s), y: cA.y + dir * rA * Math.sin(s), z: cA.z - d0.uz * rA * Math.cos(s) }); }
  // Waagrechte Ecken
  for (const e of ecken) {
    const p = P[e.i], tin = { x: p.x - e.u.ux * e.t, z: p.z - e.u.uz * e.t };
    add({ ...tin, y });
    if (e.r > 0) {
      let nx = e.v.ux - e.u.ux * Math.cos(e.phi), nz = e.v.uz - e.u.uz * Math.cos(e.phi); const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
      const c = { x: tin.x + nx * e.r, z: tin.z + nz * e.r }, stuecke = Math.max(2, Math.ceil((BOGEN_STUECKE * e.phi) / (Math.PI / 2)));
      for (let k = 1; k <= stuecke; k++) { const s = (e.phi * k) / stuecke; add({ x: c.x + e.r * (-nx * Math.cos(s) + e.u.ux * Math.sin(s)), y, z: c.z + e.r * (-nz * Math.cos(s) + e.u.uz * Math.sin(s)) }); }
    }
  }
  // Senkrechte Biegung am Ende und ins Loch
  const dn = S[n - 1], cB = { x: b.x - dn.ux * rB, z: b.z - dn.uz * rB, y: y - dir * rB };
  add({ x: cB.x, y, z: cB.z });
  for (let k = 1; k <= BOGEN_STUECKE; k++) { const s = (Math.PI / 2) * (k / BOGEN_STUECKE); add({ x: cB.x + dn.ux * rB * Math.sin(s), y: cB.y + dir * rB * Math.cos(s), z: cB.z + dn.uz * rB * Math.sin(s) }); }
  add({ x: b.x, y: b.y + dir * Math.min(blank, distB), z: b.z });
  const blankB = punkte.length - 1;
  add({ x: b.x, y: b.y - dir * tief, z: b.z });
  // Länge genau: beide Steigen samt Stift, zwei senkrechte Viertelbögen, waagrechte Stücke ohne die Tangenten, waagrechte Bögen
  let laenge = (distA - rA + tief) + (distB - rB + tief) + (Math.PI / 2) * (rA + rB);
  for (let i = 0; i < n; i++) laenge += S[i].L - (i === 0 ? rA : ecken[i - 1].t) - (i === n - 1 ? rB : ecken[i].t);
  for (const e of ecken) laenge += e.r * e.phi;
  const radien = [rA, rB, ...ecken.map((e) => e.r)];
  return { punkte, laenge, rho_min: Math.min(...radien), y, blank: [blankA, blankB] };
}
// Kurzform, wenn noch kein gesuchter Weg da ist (Vorschau beim Ziehen, alte Aufrufe): gerade in der Draufsicht, Höhe aus der Wahl oder die tiefste
export function leitungsLinie(a, b, o = {}) { return linieAusPlan(a, b, [], o.hoehe ?? o.bogen ?? hoeheMin(), o).punkte; }

// Optionen aus einer Leitung (oder {}): tief, rho, seite und, wenn gewählt, die Höhe. Mit gemessener Länge und ohne Wahl die Höhe, die zur Länge passt
// (die Länge wächst mit der Höhe um 2 mm je mm, beide Steigen). plan: Weg in der Draufsicht (Vorgabe gerade).
export function leitungsOptionen(a, b, l = null, plan = []) {
  const m = leitungsMasse(l ?? {}), o = { tief: m.tief_mm, rho: m.rho_mm, seite: m.seite };
  if (m.bogen_mm) o.hoehe = m.bogen_mm;
  else if (m.laenge_mm) {
    const tiefst = hoeheMin(m), L0 = linieAusPlan(a, b, plan, tiefst, o).laenge;
    if (L0 > m.laenge_mm + 1e-9) { o.hoehe = tiefst; o.laenge_zu_kurz = true; }
    else o.hoehe = Math.round((tiefst + (m.laenge_mm - L0) / 2) * 100) / 100;
  }
  return o;
}
// Länge in mm, auf 0,1 mm gerundet, abgewickelt: Stifte im Loch eingeschlossen. Drittes Argument: die Leitung oder Optionen { tief, rho, hoehe, seite }.
export function leitungLaengeMm(a, b, l = null, plan = []) {
  const istOpt = l && ('tief' in l || 'hoehe' in l || 'rho' in l);
  const o = istOpt ? l : leitungsOptionen(a, b, l, plan);
  return Math.round(linieAusPlan(a, b, plan, o.hoehe ?? hoeheMin(leitungsMasse(!istOpt ? (l ?? {}) : {})), o).laenge * 10) / 10;
}
// Kleinster Krümmungsradius der Mittellinie (Mitte) und Höhe des waagrechten Teils
export function leitungRadius(a, b, o = {}, plan = []) { const x = linieAusPlan(a, b, plan, o.hoehe ?? hoeheMin(), o); return { radius_mm: x.rho_min, scheitel: x.y }; }

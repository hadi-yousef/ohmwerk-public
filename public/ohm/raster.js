// Raster der Träger: Wo liegt ein Loch, welche Löcher sind fest verbunden, welches Loch liegt unter dem Zeiger.
// Reine Rechnung ohne three.js, läuft im Browser und in Node (Tests). Maße in Millimetern, y nach oben, Träger liegt auf der x-z-Ebene.
// Die Verbindungsregeln sind dieselben wie im Rechenkern (kern/VERTRAG.md, Abschnitt 3.2); tests/raster.test.mjs vergleicht beide.

export const RASTER = 2.54;   // Rastermaß 0,1 Zoll

// Steckbretter: Spalten, Löcher je Schiene, Modellmaße (Breite, Höhe, Tiefe). Die Lochlagen folgen dem Raster genau, die Außenmaße sind die des
// üblichen 830er, 400er und 170er Steckbretts als Modell, nicht gemessen.
export const STECKBRETTER = {
  'steckbrett-830': { spalten: 63, schiene: 50, mass: [165.1, 8.5, 54.6] },
  'steckbrett-400': { spalten: 30, schiene: 25, mass: [82.5, 8.5, 54.6] },
  'steckbrett-170': { spalten: 17, schiene: 0, mass: [45.7, 8.5, 34.3] },
};
export const REIHEN = 'abcdefghij';
const PLATTE = 1.6;   // Dicke von Lochraster, Streifenraster und Platine (FR4 üblich 1,6 mm)
// Träger mit lötbarer Unterseite (Lötseite, y = 0 im lokalen System; Oberseite y = m.hoehe)
export const hatUnterseite = (t) => !!t && (t.art === 'lochraster' || t.art === 'streifenraster' || t.art === 'platine');

export function traegerMasse(t) {
  const s = STECKBRETTER[t.art];
  if (s) return { breite: s.mass[0], hoehe: s.mass[1], tiefe: s.mass[2] };
  if (t.art === 'lochraster' || t.art === 'streifenraster') {
    const sp = ganz(t.spalten, 30), re = ganz(t.reihen, 20);
    return { breite: sp * RASTER + 2.6, hoehe: PLATTE, tiefe: re * RASTER + 2.6 };
  }
  if (t.art === 'platine') return { breite: zahl(t.breite, 50), hoehe: PLATTE, tiefe: zahl(t.tiefe, 30) };
  if (t.art === 'gehaeuse') return { breite: zahl(t.breite, 120), hoehe: zahl(t.hoehe, 40), tiefe: zahl(t.tiefe, 80) };
  return { breite: 50, hoehe: 2, tiefe: 50 };
}
const ganz = (v, d) => (Number.isInteger(v) && v > 0 && v <= 200 ? v : d);
const zahl = (v, d) => (Number.isFinite(v) && v > 0 ? v : d);

// Schienenloch n (1-basiert) → Lage in Rastern: Gruppen zu fünf mit einer Lücke dazwischen
function schienenX(n, anzahl) { const g = Math.floor((n - 1) / 5), i = (n - 1) % 5, k = g * 6 + i, mitte = (Math.ceil(anzahl / 5) * 6 - 2) / 2; return (k - mitte) * RASTER; }

// Loch im lokalen System des Trägers: { x, y, z } (y = Oberseite oder, bei seite 'unten' auf Lötseiten-Trägern, y = 0) oder null
export function lochLokal(t, loch, seite = 'oben') {
  if (seite !== 'oben' && seite !== 'unten') return null;
  if (seite === 'unten' && !hatUnterseite(t)) return null;
  const s = STECKBRETTER[t.art], m = traegerMasse(t), ly = seite === 'unten' ? 0 : m.hoehe;
  if (s) {
    let r = /^([a-j])(\d{1,2})$/.exec(loch);
    if (r) {
      const c = +r[2], i = REIHEN.indexOf(r[1]); if (c < 1 || c > s.spalten) return null;
      const z = i < 5 ? -(1.5 + (4 - i)) * RASTER : (1.5 + (i - 5)) * RASTER;
      return { x: (c - (s.spalten + 1) / 2) * RASTER, y: ly, z };
    }
    r = /^([+-])([aj])(\d{1,2})$/.exec(loch);
    if (r && s.schiene) {
      const n = +r[3]; if (n < 1 || n > s.schiene) return null;
      const aussen = r[1] === '+', seiteS = r[2] === 'a' ? -1 : 1;
      return { x: schienenX(n, s.schiene), y: ly, z: seiteS * (aussen ? 8.5 : 7.5) * RASTER };
    }
    return null;
  }
  if (t.art === 'lochraster' || t.art === 'streifenraster') {
    const r = /^x(\d{1,3})y(\d{1,3})$/.exec(loch); if (!r) return null;
    const sp = ganz(t.spalten, 30), re = ganz(t.reihen, 20), x = +r[1], y = +r[2];
    if (x < 1 || x > sp || y < 1 || y > re) return null;
    return { x: (x - (sp + 1) / 2) * RASTER, y: ly, z: (y - (re + 1) / 2) * RASTER };
  }
  if (t.art === 'platine') {
    const p = (t.pads ?? []).find((q) => q.name === loch); if (!p) return null;
    return { x: zahl0(p.x) - m.breite / 2, y: ly, z: zahl0(p.y) - m.tiefe / 2 };
  }
  return null;
}
const zahl0 = (v) => (Number.isFinite(v) ? v : 0);

// Lage des Trägers: x, y, z in mm und drehung in Grad um die senkrechte Achse
export function inWelt(t, p) {
  const l = t.lage ?? {}, w = (zahl0(l.drehung) * Math.PI) / 180, c = Math.cos(w), s = Math.sin(w);
  return { x: zahl0(l.x) + p.x * c + p.z * s, y: zahl0(l.y) + p.y, z: zahl0(l.z) - p.x * s + p.z * c };
}
export function ausWelt(t, p) {
  const l = t.lage ?? {}, w = (zahl0(l.drehung) * Math.PI) / 180, c = Math.cos(w), s = Math.sin(w), dx = p.x - zahl0(l.x), dz = p.z - zahl0(l.z);
  return { x: dx * c - dz * s, y: p.y - zahl0(l.y), z: dx * s + dz * c };
}
export const lochWelt = (t, loch, seite = 'oben') => { const p = lochLokal(t, loch, seite); return p && inWelt(t, p); };

// Alle Löcher eines Trägers (zum Zeichnen und Fangen)
export function alleLoecher(t) {
  const s = STECKBRETTER[t.art], aus = [];
  if (s) {
    for (let c = 1; c <= s.spalten; c++) for (const r of REIHEN) aus.push(r + c);
    for (let n = 1; s.schiene && n <= s.schiene; n++) for (const p of ['+a', '-a', '-j', '+j']) aus.push(p + n);
  } else if (t.art === 'lochraster' || t.art === 'streifenraster') {
    const sp = ganz(t.spalten, 30), re = ganz(t.reihen, 20);
    for (let y = 1; y <= re; y++) for (let x = 1; x <= sp; x++) aus.push(`x${x}y${y}`);
  } else if (t.art === 'platine') for (const p of t.pads ?? []) aus.push(p.name);
  return aus.map((name) => ({ name, ...lochLokal(t, name) }));
}

// Fest verbundene Löcher: Schlüssel des Streifens (gleich im Rechenkern). null = Loch steht allein.
export function streifen(t, loch) {
  const s = STECKBRETTER[t.art];
  if (s) {
    let r = /^([a-j])(\d{1,2})$/.exec(loch);
    if (r) return `${t.id}|s${r[2]}${REIHEN.indexOf(r[1]) < 5 ? 'a' : 'f'}`;
    r = /^([+-])([aj])(\d{1,2})$/.exec(loch);
    if (r) { const haelfte = t.schienen_geteilt ? (+r[3] <= Math.floor(s.schiene / 2) ? 1 : 2) : 0; return `${t.id}|${r[1]}${r[2]}${haelfte}`; }
    return null;
  }
  if (t.art === 'streifenraster') {
    const r = /^x(\d{1,3})y(\d{1,3})$/.exec(loch); if (!r) return null;
    const x = +r[1], y = +r[2], schnitte = new Set((t.schnitte ?? []).map(String));
    if (schnitte.has(loch)) return null;
    let abschnitt = 0; for (let i = 1; i < x; i++) if (schnitte.has(`x${i}y${y}`)) abschnitt = i;
    return `${t.id}|r${y}|${abschnitt}`;
  }
  return null;
}

// Alle Löcher desselben Streifens (für das Leuchten beim Zeigen)
export function streifenLoecher(t, loch) {
  const k = streifen(t, loch); if (!k) return [loch];
  return alleLoecher(t).filter((l) => streifen(t, l.name) === k).map((l) => l.name);
}

// Nächstes Loch zu einem Punkt im lokalen System (x, z), innerhalb von halbem Raster
export function naechstesLoch(t, x, z) {
  let best = null, bd = (RASTER * 0.6) ** 2;
  for (const l of alleLoecher(t)) { const d = (l.x - x) ** 2 + (l.z - z) ** 2; if (d < bd) { bd = d; best = l.name; } }
  return best;
}

// Löcher eines Bauteils aus seinem Fußabdruck: pins [{ name, dx, dz }] in Rastern, Anker = Loch von Pin 1, drehung in 90°-Schritten.
// Auf Steckbrettern zählt dx in Spalten und dz in Reihen (über die Rinne zählt sie als drei Raster, wie die echten Lagen).
export function fussabdruck(t, anker, pins, drehung = 0) {
  const a = lochLokal(t, anker); if (!a) return null;
  const w = ((((drehung / 90) | 0) % 4) + 4) % 4, aus = {};
  for (const p of pins) {
    let dx = p.dx ?? 0, dz = p.dz ?? 0;
    for (let i = 0; i < w; i++) [dx, dz] = [-dz, dx];
    const ziel = naechstesLoch(t, a.x + dx * RASTER, a.z + dz * RASTER);
    if (!ziel) return null;
    aus[p.name] = ziel;
  }
  return aus;
}

// Text für einen Streifen in der Oberfläche
export function streifenName(t, loch) {
  const name = t.name || t.id, s = STECKBRETTER[t.art];
  if (s) {
    let r = /^([a-j])(\d{1,2})$/.exec(loch); if (r) return `${name} · Spalte ${r[2]} ${REIHEN.indexOf(r[1]) < 5 ? 'a–e' : 'f–j'}`;
    r = /^([+-])([aj])(\d{1,2})$/.exec(loch); if (r) return `${name} · Schiene ${r[1] === '+' ? '+' : '−'} an ${r[2]}`;
  }
  if (t.art === 'streifenraster') { const r = /^x\d+y(\d+)$/.exec(loch); if (r) return `${name} · Streifen ${r[1]}`; }
  return `${name} · ${loch}`;
}

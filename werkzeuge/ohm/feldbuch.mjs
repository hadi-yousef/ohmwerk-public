// Das Feldbuch ist eine Sicht auf das Ohmwerk-Lager. Es führt keinen zweiten Aufbau.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { WURZEL } from '../stand.mjs';
import { mitEingabe } from './plattform.mjs';
import * as O from '../ohmwerk.mjs';

export const STUFEN = ['plan', 'steckbrett', 'lochraster', 'platine', 'gehaeuse', 'fertig'];
const fehler = (text, code = 400) => Object.assign(new Error(text), { code });
const alle = () => O.aufbautenListe().map(({ id }) => O.aufbauLesen(id));
const text = (x, max = 180) => {
  if (typeof x !== 'string' || x.length > max) throw fehler(`Bitte Text mit höchstens ${max} Zeichen eingeben.`);
  return x.trim();
};
export const abgleich = (a, f, inventar) => {
  const bedarf = new Map(), aus = [];
  for (const b of a.bauteile ?? []) {
    const id = Object.hasOwn(f.bestand ?? {}, b.id) ? f.bestand[b.id] : b.inventar;
    if (!id) { aus.push({ ids: [b.id], typ: b.typ, status: 'offen' }); continue; }
    if (!bedarf.has(id)) bedarf.set(id, []);
    bedarf.get(id).push(b.id);
  }
  for (const [id, ids] of bedarf) {
    const t = inventar?.get(id);
    const zaehlbar = t && ['Stück', 'Stk', 'Stk.'].includes(t.einheit) && Number.isFinite(t.menge);
    const status = !inventar ? 'offline' : !t ? 'unbekannt' : !zaehlbar ? 'offen' : t.menge >= ids.length ? 'da' : 'fehlt';
    aus.push({ ids, id, status, name: t?.name, ort: t?.ort, menge: t?.menge, einheit: t?.einheit,
      einkauf: !!(zaehlbar && Number.isFinite(t.min) && t.menge < t.min),
      fehlend: zaehlbar ? Math.max(0, ids.length - t.menge) : null });
  }
  return aus;
};

export async function feldbuch(suche = '') {
  let inventar = null, hinweis = '';
  try { inventar = await O.inventarLesen(); } catch (e) { hinweis = e.message; }
  const index = inventar ? new Map(inventar.teile.map(t => [t.id, t])) : null;
  const filter = String(suche).trim().toLowerCase().split(/\s+/);
  const eintraege = [];
  for (const a of alle()) {
    const f = a.feldbuch ?? {};
    const lager = abgleich(a, f, index);
    const punkte = [...(a.bauteile ?? []).flatMap(t => [t.id, t.name, t.typ, ...Object.entries(t.pins ?? {}).flatMap(([pin, ziel]) => [t.id + '.' + pin, ziel])]),
      ...(a.leitungen ?? []).flatMap(l => [l.id, l.von, l.nach]), ...lager.flatMap(t => [t.name, t.id, t.ort])];
    const hay = [a.id, a.titel, a.beschreibung, f.nr, f.projekt, f.wunsch, f.stufe, f.naechstes, f.wartet, f.schritt, f.notiz, f.firmware?.repo, f.firmware?.pfad, ...Object.entries(f.firmware?.pins ?? {}).flat(), ...(f.schritte ?? []), ...punkte].join(' ').toLowerCase();
    if (!filter.every(w => hay.includes(w))) continue;
    eintraege.push({ id: a.id, basis: a.basis, titel: a.titel, beispiel: !!a.beispiel, geaendert: a.geaendert,
      projekt: f.projekt || '', nr: f.nr || '', wunsch: f.wunsch ?? null, stufe: f.stufe || 'plan', schritt: f.schritt || '',
      naechstes: f.naechstes || '', wartet: f.wartet || '', wartet_auf: f.wartet_auf || 'leer',
      teile: a.bauteile?.length || 0, leitungen: a.leitungen?.length || 0, messungen: a.messungen?.length || 0,
      fehlt: lager.reduce((n, t) => n + (t.fehlend ?? 0), 0), lager });
  }
  return { eintraege, inventar: !!inventar, hinweis, stufen: STUFEN };
}

function eindeutig(nr, id) {
  if (nr && alle().some(a => a.id !== id && a.feldbuch?.nr?.toLowerCase() === nr.toLowerCase()))
    throw fehler(`Die Nummer ${nr} gehört bereits zu einem anderen Aufbau.`, 409);
}

export function standSetzen(id, x) {
  const a = O.aufbauLesen(id);
  if (!x.basis) throw fehler('Bitte zuerst den aktuellen Aufbau mit seiner Basis lesen.', 409);
  O.basisPruefen(id, x.basis, a, { betrifft: ['feld:feldbuch'] });   // Konflikt nur, wenn inzwischen jemand das Feldbuch geändert hat
  const f = { stufe: 'plan', ...a.feldbuch };
  for (const k of ['projekt', 'nr', 'schritt', 'naechstes', 'wartet', 'notiz', 'stufe', 'wartet_auf'])
    if (Object.hasOwn(x, k)) f[k] = text(x[k], k === 'notiz' ? 4000 : 240);
  if (!STUFEN.includes(f.stufe)) throw fehler('Bitte eine vorhandene Stufe wählen.');
  if (f.wartet_auf && !['mensch', 'agent', 'teil', 'leer'].includes(f.wartet_auf)) throw fehler('Unbekannter Grund für die Pause.');
  if (x.wunsch !== undefined) {
    if (x.wunsch && !/^[1-9]\d{0,8}$/.test(String(x.wunsch))) throw fehler('Eine gültige Wunsch-Nummer eingeben.');
    f.wunsch = x.wunsch ? Number(x.wunsch) : null;
  }
  if (x.bestand !== undefined) {
    if (!x.bestand || typeof x.bestand !== 'object' || Array.isArray(x.bestand)) throw fehler('Bestand je Bauteil angeben.');
    const paare = Object.entries(x.bestand);
    if (paare.some(([b]) => !a.bauteile.some(t => t.id === b))) throw fehler('Ein Bauteil fehlt im Aufbau.');
    f.bestand = { ...f.bestand, ...Object.fromEntries(paare.map(([k, v]) => [k, text(v, 120)])) };
  }
  eindeutig(f.nr, id);
  return { aufbau: O.feldbuchSpeichern(id, f, x.basis) };
}

const leser = () => join(WURZEL, 'feldbuch', 'target', 'release', 'ohmwerk-feldbuch' + (process.platform === 'win32' ? '.exe' : ''));
const einheiten = { U_F:'V', U_BE:'V', U_CE_sat:'V', U_R_max:'V', U_th:'V', R_on:'Ω', R_i:'Ω', I_C_max:'A', I_D_max:'A', I_ruhe:'A', R: 'Ω', R_sense: 'Ω', C: 'F', L: 'H', U: 'V', U_max: 'V', I: 'A', I_max: 'A', P: 'W', P_max: 'W' };
export async function ausProtobook({ toml, probe = true }) {
  if (typeof toml !== 'string' || !toml.trim() || Buffer.byteLength(toml) > 2e6) throw fehler('Eine Feldbuch-Datei bis 2 MB wählen.');
  const r = await mitEingabe(leser(), [], toml);
  let o;
  try { o = JSON.parse(r.aus); } catch { throw fehler('Feldbuch-Leser fehlt. Beide Kerne mit node werkzeuge/kern.mjs bauen einrichten.', 503); }
  if (r.code !== 0 || !o.aufbau) throw fehler(o.fehler || 'Die Quelle lässt sich nicht prüfen.');
  const a = o.aufbau, kat = O.katalogLesen(), warnungen = o.befunde.map(b => b.wo + ' · ' + b.text);
  const sha = createHash('sha256').update(toml).digest('hex');
  const vorher = alle().find(e => e.feldbuch?.import?.sha === sha);
  if (vorher) return { aufbau: vorher, bereitsVorhanden: true, warnungen };
  eindeutig(a.nr);
  const traeger = a.traeger.map(t => {
    const te = kat.traeger.find(k => k.typ === t.typ);
    if (!te) throw fehler('Träger ' + t.typ + ' ist noch nicht im Ohmwerk-Katalog. Die Quelle bleibt unverändert.');
    return O.traegerAusKatalog(te, t.id);
  });
  const bauteile = a.teil.map(t => {
    const k = kat.bauteile.find(b => b.typ === t.typ);
    // Die Bauform eines radialen Elkos ist bekannt. Keine Nennwerte aus einem anderen Fabrikat übernehmen.
    const elko = !k && t.typ === 'elko-radial' && t.pins?.['+'] && t.pins?.['-'];
    const modell = k?.modell ?? (elko ? 'elko' : 'unbekannt');
    if (modell === 'unbekannt') warnungen.push(t.id + ' · ' + t.typ + ' wird mit seinen Pins dargestellt. Kein Rechenmodell.');
    const werte = Object.create(null);
    for (const [name, wert] of Object.entries(t.werte ?? {})) {
      const si = o.si[t.id]?.[name];
      const passt = wert.quelle !== 'offen' && Number.isFinite(si?.wert) && (!Object.hasOwn(einheiten, name) || si.einheit === einheiten[name]);
      werte[name] = { ...wert, original: wert.wert, wert: passt ? si.wert : null, einheit: si?.einheit };
      if (!passt) warnungen.push(t.id + ' · ' + name + ' bleibt als Quellwert erhalten.');
    }
    return { ...t, modell, name: k?.name ?? t.typ, werte: { ...k?.werte, ...werte }, pins: t.pins ?? {} };
  });
  const messungen = [], weitere = [];
  for (const [i, m] of a.messung.entries()) {
    const si = o.messungen[i];
    if (!Number.isFinite(si?.wert) || !['U','I','R'].includes(m.groesse) || einheiten[m.groesse] !== si.einheit) { weitere.push(m); continue; }
    messungen.push({ ...m, an: { bauteil: m.an }, wert: si.wert, einheit: si.einheit });
  }
  if (weitere.length) warnungen.push('Weitere Messwerte erscheinen im Messblatt ohne Rechenvergleich.');
  const leitungen = a.leitung.map(l => ({ ...l, farbe: O.FARBEN.includes(l.farbe) ? l.farbe : 'grau' }));
  const aufbau = { ohmwerk: 1, titel: a.titel, beschreibung: '', traeger, bauteile, leitungen, messungen, masse: [],
    feldbuch: { ...a.stand, nr: a.nr, projekt: a.projekt, wunsch: a.wunsch, firmware: a.firmware, weitere,
      import: { id: a.id, sha, quelle: toml, warnungen } } };
  for (const l of leitungen) {
    l.laenge_mm = O.leitungsLaenge(aufbau, l.von, l.nach);
    if (l.laenge_mm === null) warnungen.push(l.id + ' · Keine eindeutige Lage für die 3D-Ansicht.');
  }
  return { aufbau: probe === false ? O.protobookAnlegen(aufbau) : aufbau, probe: probe !== false, warnungen };
}

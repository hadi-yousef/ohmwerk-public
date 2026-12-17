// Doku je Aufbau, Rechnung ohne DOM: läuft in der Seite (public/bereiche/doku.js) und im Server (Werkzeug doku_lesen).
// Sie entsteht aus dem Aufbau selbst. Gespeichert wird nur, was Mensch oder Agent festlegen (aufbau.doku):
//   { reihenfolge: [Leitungs-Kennungen], hinweise: { "00" | <Leitung>: Text }, gesteckt: [Leitungs-Kennungen], notiz: Text }
// Vorbild der Steckfolge ist die schrittweise Drahtfolge: Schritt 00 zeigt die Bauteile ohne Drähte, danach kommt Verbindung für
// Verbindung mit beiden Enden und den Pins dahinter. Die Enden stehen als Loch („j36“) und als das, was im selben Netz steckt („U1 GPIO11 (J1-17)“).
import { netzeAus, signalName } from './schaltplan-modell.js';
import { streifen } from './raster.js';

export const DOKU_VERSION = 1;
// Stufen eines Aufbaus (Stand in aufbau.feldbuch.stufe, werkzeuge/ohm/feldbuch.mjs → STUFEN)
export const STUFEN = { plan: 'Plan', steckbrett: 'Steckbrett', lochraster: 'Lochraster', platine: 'Platine', gehaeuse: 'Gehäuse', fertig: 'Fertig' };
export const TEXT_MAX = 600, NOTIZ_MAX = 8000;
const J_PIN = /^J\d+-\d+$/i, NUR_ZAHL = /^\d+$/;

// Reihenfolge: zuerst die gespeicherte (nur Kennungen, die es noch gibt), dann die übrigen Leitungen in der Reihenfolge des Aufbaus
export function ordnen(leitungen = [], reihenfolge = []) {
  const nach = new Map(leitungen.map((l) => [l.id, l])), aus = [], gesehen = new Set();
  for (const id of Array.isArray(reihenfolge) ? reihenfolge : []) if (nach.has(id) && !gesehen.has(id)) { aus.push(nach.get(id)); gesehen.add(id); }
  for (const l of leitungen) if (!gesehen.has(l.id)) aus.push(l);
  return aus;
}

// Löcher eines Teils als kurze Bereiche je Reihe: „b20–b41 · i20–i41“
export function bereichText(pins = {}) {
  const reihen = new Map();
  for (const ref of Object.values(pins)) {
    const m = /^([^:]+):([a-z]+)(\d+)$/i.exec(String(ref ?? '')); if (!m) continue;
    const k = `${m[1]}|${m[2]}`, n = Number(m[3]); const r = reihen.get(k) ?? { reihe: m[2], min: n, max: n }; r.min = Math.min(r.min, n); r.max = Math.max(r.max, n); reihen.set(k, r);
  }
  return [...reihen.values()].sort((a, b) => a.reihe.localeCompare(b.reihe)).map((r) => (r.min === r.max ? `${r.reihe}${r.min}` : `${r.reihe}${r.min}–${r.reihe}${r.max}`)).join(' · ');
}

export function dokuAus(a, katalog) {
  const K = new Map((katalog?.bauteile ?? []).map((e) => [e.typ, e])), d = a?.doku ?? {}, teile = new Map((a?.bauteile ?? []).map((b) => [b.id, b]));
  const netze = netzeAus(a, katalog), netzVon = new Map();
  for (const n of netze) for (const p of n.punkte) netzVon.set(p, n);
  const pinAngabe = (ref) => {
    const i = ref.indexOf('.'), teil = ref.slice(0, i), pin = ref.slice(i + 1), b = teile.get(teil), e = K.get(b?.typ);
    const titel = e?.pins?.find((p) => String(p.name) === pin)?.titel ?? '', sig = signalName(titel);
    // Aufdruck nur hinter Nummern-Pins (J1-17 → GPIO11); sprechende Pin-Namen (SDA, VCC) stehen für sich, ohne den langen Titel aus dem Katalog
    const signal = (J_PIN.test(pin) || NUR_ZAHL.test(pin)) && sig && sig !== pin ? sig : null;
    return { teil, pin, signal, text: signal ? `${teil} ${signal} (${pin})` : `${teil} ${pin}` };
  };
  // Pins, die im selben Streifen stecken wie ein Loch (Steckbrett: fünf Löcher einer Spalte; Platine ohne Streifen: genau dieses Loch). Nicht das ganze
  // Netz: Das enthält nach dem Draht auch das andere Ende und Pins, die das Board innen verbindet (G an J1-22, J3-1 …).
  const T = new Map((a?.traeger ?? []).map((t) => [t.id, t]));
  const streifenVon = (ref) => { const i = ref.indexOf(':'), t = i > 0 && T.get(ref.slice(0, i)); const k = t && streifen(t, ref.slice(i + 1)); return k ? `${ref.slice(0, i)}|${k}` : ref; };
  const imStreifen = new Map();
  for (const b of a?.bauteile ?? []) for (const [p, r] of Object.entries(b.pins ?? {})) if (typeof r === 'string' && r.includes(':')) {
    const k = streifenVon(r); if (!imStreifen.has(k)) imStreifen.set(k, []); imStreifen.get(k).push(`${b.id}.${p}`);
  }
  const ende = (ref) => {
    const r = String(ref ?? ''), n = netzVon.get(r), i = r.indexOf(':');
    // Steckt das Ende auf einem Pin („U1.J1-17“), zählt der Pin selbst; sonst die Pins im Streifen des Lochs
    const pins = r.includes(':') ? (imStreifen.get(streifenVon(r)) ?? []).map(pinAngabe) : [pinAngabe(r)];
    return { ref: r, loch: i > 0 ? r.slice(i + 1) : '', pins, netz: n?.id ?? null };
  };
  // Name der Verbindung: ein sprechender Pin-Name (SDA, VCC, GND) vor dem Aufdruck des Boards (GPIO11), sonst nichts
  const signalVon = (von, nach) => {
    const alle = [...nach.pins, ...von.pins];
    const name = alle.find((p) => !J_PIN.test(p.pin) && !NUR_ZAHL.test(p.pin) && !/^[+-]$/.test(p.pin))?.pin;
    return name ?? alle.find((p) => p.signal)?.signal ?? '';
  };
  const gesteckt = new Set(Array.isArray(d.gesteckt) ? d.gesteckt : []);
  const schritte = [{ nr: 0, kennung: '00', art: 'bauteile', titel: 'Bauteile ohne Drähte',
    teile: (a?.bauteile ?? []).map((b) => ({ id: b.id, name: b.name ?? K.get(b.typ)?.name ?? b.typ, wo: bereichText(b.pins) })), hinweis: str(d.hinweise?.['00']) }];
  ordnen(a?.leitungen ?? [], d.reihenfolge).forEach((l, i) => {
    const von = ende(l.von), nach = ende(l.nach), signal = signalVon(von, nach);
    schritte.push({ nr: i + 1, kennung: l.id, art: 'leitung', leitung: l.id, seite: l.seite === 'unten' ? 'unten' : 'oben', farbe: l.farbe ?? null, von, nach, signal, titel: signal || l.id,
      laenge_mm: Number.isFinite(l.laenge_mm) ? l.laenge_mm : null, netz: von.netz ?? nach.netz, hinweis: str(d.hinweise?.[l.id]), gesteckt: gesteckt.has(l.id) });
  });
  return { version: DOKU_VERSION, schritte, gesteckt: schritte.filter((s) => s.gesteckt).length, leitungen: schritte.length - 1, notiz: str(d.notiz) };
}
const str = (x) => (typeof x === 'string' ? x : '');

// Änderung an der Doku prüfen und anwenden (Server). x: { hinweis?: { <kennung>: Text }, gesteckt?: { <Leitung>: true|false }, reihenfolge?: [Leitungen], notiz? }
// Gibt die neue aufbau.doku zurück oder wirft mit einer klaren Meldung. Nichts außer der Doku ändert sich.
export function dokuAendern(a, x = {}) {
  const ids = new Set((a.leitungen ?? []).map((l) => l.id)), d = { ...(a.doku ?? {}) }, fehler = (t) => Object.assign(new Error(t), { code: 400 });
  if (x.hinweis !== undefined) {
    if (!x.hinweis || typeof x.hinweis !== 'object' || Array.isArray(x.hinweis)) throw fehler('hinweis: { "<Schritt>": "Text" }, Schritt ist 00 oder eine Leitung wie L4');
    const h = { ...(d.hinweise ?? {}) };
    for (const [k, v] of Object.entries(x.hinweis)) {
      if (k !== '00' && !ids.has(k)) throw fehler(`Schritt ${k} gibt es nicht. Möglich: 00, ${[...ids].join(', ')}`);
      if (typeof v !== 'string' || v.length > TEXT_MAX) throw fehler(`Hinweis zu ${k}: Text mit höchstens ${TEXT_MAX} Zeichen`);
      if (v.trim()) h[k] = v.trim(); else delete h[k];
    }
    d.hinweise = h;
  }
  if (x.gesteckt !== undefined) {
    if (!x.gesteckt || typeof x.gesteckt !== 'object' || Array.isArray(x.gesteckt)) throw fehler('gesteckt: { "L4": true }');
    const g = new Set(Array.isArray(d.gesteckt) ? d.gesteckt : []);
    for (const [k, v] of Object.entries(x.gesteckt)) { if (!ids.has(k)) throw fehler(`Leitung ${k} gibt es nicht`); if (v) g.add(k); else g.delete(k); }
    d.gesteckt = [...g].filter((k) => ids.has(k));
  }
  if (x.reihenfolge !== undefined) {
    if (!Array.isArray(x.reihenfolge) || x.reihenfolge.some((k) => !ids.has(k))) throw fehler('reihenfolge: Liste der Leitungen, etwa ["L2", "L1"]');
    d.reihenfolge = [...new Set(x.reihenfolge)];
  }
  if (x.notiz !== undefined) { if (typeof x.notiz !== 'string' || x.notiz.length > NOTIZ_MAX) throw fehler(`notiz: Text mit höchstens ${NOTIZ_MAX} Zeichen`); d.notiz = x.notiz; }
  d.version = DOKU_VERSION;
  return d;
}

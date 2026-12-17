// Datenweg der Schaltungssimulation (Vertrag: kern/RECHENWERK.md Abschnitt 7 und 11).
// Ruft POST /api/app/ohm/simulieren mit { id, analyse, optionen } und normalisiert die Antwort für Bühne, Oszilloskop, Bode und Inspektor.

export const STANDARD_OPTIONEN = {
  reltol: 1e-3,
  vntol: 1e-6,
  abstol: 1e-12,
  chgtol: 1e-14,
  trtol: 7,
  gmin: 1e-12,
  itl1: 100,
  itl4: 10,
};

export function standardAnalyse(art = 'tran', aufbau = null) {
  const quelle = (aufbau?.bauteile ?? []).find((b) => b.modell === 'spannungsquelle' || b.modell === 'stromquelle')?.id ?? null;
  const acQuelle = (aufbau?.bauteile ?? []).find((b) => (b.modell === 'spannungsquelle' || b.modell === 'stromquelle') && b.signal?.art === 'ac')?.id ?? quelle;
  switch (art) {
    case 'op':
      return { art: 'op' };
    case 'dc':
      return { art: 'dc', ...(quelle ? { quelle } : {}), von: 0, bis: 9, schritt: 0.5 };
    case 'ac':
      return { art: 'ac', ...(acQuelle ? { quelle: acQuelle } : {}), f_start: 10, f_stop: 1e6, punkte_je_dekade: 20 };
    case 'tran':
    default:
      return { art: 'tran', t_stop: 0.02, t_schritt: 5e-5, verfahren: 'trapez', start: 'arbeitspunkt' };
  }
}

export function normalisiereErgebnis(roh, kontext = {}) {
  if (!roh || typeof roh !== 'object') return null;
  const basisNetze = Array.isArray(kontext?.netze) ? kontext.netze : [];
  // Namen und Punkte der Netze: bei op in netze[], bei dc, tran und ac in netzliste[] (kern/OFFEN.md, Entscheidungen zu 0.2.0)
  const metaRoh = Array.isArray(roh.netze) ? roh.netze : Array.isArray(roh.netzliste) ? roh.netzliste : Array.isArray(roh.netze_info) ? roh.netze_info : basisNetze;
  const metaMap = new Map(metaRoh.map((n) => [n.id, n]));

  const art = roh.analyse?.art ?? (Array.isArray(roh.zeit) ? 'tran' : Array.isArray(roh.frequenz) ? 'ac' : Array.isArray(roh.werte) ? 'dc' : 'op');
  const netzeObj = roh.potentiale ?? roh.spannungen ?? (!Array.isArray(roh.netze) && roh.netze && typeof roh.netze === 'object' ? roh.netze : {});

  // Bei OP stehen Werte in netze[].spannung; bei tran/ac liegen Reihen je Netz-Kennung vor.
  const netzeReihen = {};
  const netzeAc = {};
  if (art === 'tran' || art === 'dc') {
    for (const [id, v] of Object.entries(netzeObj)) {
      if (Array.isArray(v)) netzeReihen[id] = v;
    }
    if (Array.isArray(roh.netze)) {
      for (const n of roh.netze) if (Array.isArray(n.werte)) netzeReihen[n.id] = n.werte;
    }
  } else if (art === 'ac') {
    for (const [id, v] of Object.entries(netzeObj)) {
      if (v && typeof v === 'object' && Array.isArray(v.betrag)) netzeAc[id] = v;
    }
    if (Array.isArray(roh.netze)) {
      for (const n of roh.netze) if (Array.isArray(n.betrag)) netzeAc[n.id] = { betrag: n.betrag, phase_grad: n.phase_grad ?? [] };
    }
  }

  const alleNetzIds = new Set([...metaMap.keys(), ...Object.keys(netzeReihen), ...Object.keys(netzeAc)]);
  const netzeMeta = [...alleNetzIds].map((id) => {
    const m = metaMap.get(id) ?? {};
    return {
      id,
      name: m.name ?? id,
      punkte: Array.isArray(m.punkte) ? m.punkte : [],
      bestimmt: m.bestimmt ?? true,
      kreis: m.kreis ?? 1,
      spannung: m.spannung ?? null,
      text: m.text ?? null,
    };
  });

  const stroemeReihen = {};
  const stroemeAc = {};
  for (const [id, v] of Object.entries(roh.stroeme ?? {})) {
    if (Array.isArray(v)) stroemeReihen[id] = v;
    else if (v && typeof v === 'object' && Array.isArray(v.betrag)) stroemeAc[id] = v;
  }

  const leistungReihen = {};
  for (const [id, v] of Object.entries(roh.leistung ?? {})) {
    if (Array.isArray(v)) leistungReihen[id] = v;
  }

  return {
    ...roh,
    art,
    netzeMeta,
    netzeReihen,
    netzeAc,
    stroemeReihen,
    stroemeAc,
    leistungReihen,
    extreme: roh.extreme ?? {},
    bauteile: Array.isArray(roh.bauteile) ? roh.bauteile : [],
    pruefungen: Array.isArray(roh.pruefungen) ? roh.pruefungen : [],
    grundlage: Array.isArray(roh.grundlage) ? roh.grundlage : [],
  };
}

export async function simulieren({ id, analyse, optionen = STANDARD_OPTIONEN, signal = null, fetchFn = null, kontext = {} } = {}) {
  if (!id) throw Object.assign(new Error('Kein Aufbau gewählt.'), { code: 400 });
  if (!analyse?.art) throw Object.assign(new Error('Analyseart fehlt.'), { code: 400 });
  const rufen = fetchFn ?? globalThis.fetch;
  if (typeof rufen !== 'function') throw new Error('fetch nicht verfügbar.');

  const antwort = await rufen('/api/app/ohm/simulieren', {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, analyse, optionen }),
    ...(signal ? { signal } : {}),
  });
  const daten = await antwort.json().catch(() => ({}));
  if (!antwort.ok) {
    throw Object.assign(new Error(daten.fehler || `HTTP ${antwort.status}`), {
      code: antwort.status,
      nichtVorhanden: antwort.status === 404,
      daten,
    });
  }
  const ergebnis = daten.ergebnis ?? daten;
  return normalisiereErgebnis(ergebnis, kontext);
}

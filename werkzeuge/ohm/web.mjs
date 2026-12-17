// Schnittstelle von Ohmwerk für Oberfläche und Werkzeuge der Agenten. Jeder Weg ist eine Aktion in engine.json → aktionen.eigene.
// Antworten mit Änderung liefern den neuen Aufbau und gleich das Ergebnis des Rechenkerns, damit die Werkbank in einem Schritt nachzieht.
import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import { WURZEL } from '../stand.mjs';
import { oeffnen, zeigen } from '../plattform.mjs';
import { ausProtobook, feldbuch, standSetzen } from './feldbuch.mjs';
import * as O from '../ohmwerk.mjs';
import * as SP from '../schaltplan.mjs';   // Schaltplan und Steckplan, gemeinsam bearbeitbar, PDF auf Anforderung
import { arbeit } from '../arbeit.mjs';   // Arbeitsprotokoll der Agenten, lokal im Projekt
import * as VL from './verlauf.mjs';
import * as ERF from './erfahrungen.mjs';
import { mechanikAendern } from './mechanik.mjs';
import * as K from '../kollision.mjs';
import { dokuAus } from '../../public/ohm/doku-modell.js';   // Doku je Aufbau
import * as MB from './modellbelege.mjs';   // Herkunft und Maße für Teile ohne geprüftes 3D-Modell
import { modellStatus } from '../../public/ohm/modellstatus.js';
import { assetPfad } from '../bestand.mjs';   // Körper, die sich durchdringen, und Vorschlag mit gleichen Netzen   // Erfahrungen mit Beleg, Freigabe nur im Fenster

const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
// Körper als JSON mit eigener Grenze (ganzer Aufbau bis 2 MB, Bild bis 30 MB; die Vorlage nimmt höchstens 64 KB)
const koerper = (req, max = 2e6) => new Promise((ok, nein) => {
  let t = ''; req.setEncoding('utf8');
  req.on('data', (d) => { t += d; if (t.length > max) { nein(Object.assign(new Error('zu groß'), { code: 413 })); req.destroy(); } });
  req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch { nein(Object.assign(new Error('kein JSON'), { code: 400 })); } }); req.on('error', nein);
});
// Kennung „<aufbau>/<teil>“ für die Live-Leiste: Nach einem Werkzeug der Werkbank öffnet die Seite diesen Aufbau und wählt das Teil
// (engine.json → zeigt.markiere = "zeige", public/ohm/steuern.js). Vorher lud sie den zuletzt offenen Aufbau, nicht den geänderten.
const zeige = (r, id) => [r?.aufbau?.id ?? id, (r?.bauteil ?? r?.leitung ?? r?.messung ?? r?.traeger ?? r?.mass)?.id].filter(Boolean).join('/') || null;
// Kurze Antworten für Agenten (Hinweis im Agent-Chat am 15.12.2026): Vorher schickte jedes Werkzeug den ganzen Aufbau samt Rechnung
// zurück, am „LED-Feld 9 V“ gemessen 118 665 Zeichen je Schritt. Jetzt nennt die Antwort nur Version (basis, Nummer im Verlauf), was sich geändert hat,
// das geänderte Teil selbst und das Rechenergebnis der berührten Bauteile. Den ganzen Stand liefert aufbau_lesen (oder antwort: "voll").
// Das Fenster bekommt weiter die volle Antwort: Es zeichnet den ganzen Aufbau neu und fragt ohne die Köpfe der Werkzeuge (werkzeuge/aktionen-web.mjs).
const vomAgenten = (req) => !!req.headers['x-engine-aktion'];
function ergebnisKurz(e, teile) {
  if (!e) return null;
  const fehler = (e.pruefungen ?? []).filter((p) => p.stufe === 'fehler').map((p) => p.text), warn = (e.pruefungen ?? []).filter((p) => p.stufe === 'warnung').map((p) => p.text);
  const werte = {};
  for (const b of e.bauteile ?? []) if (teile.has(b.id)) werte[b.id] = Object.fromEntries((b.groessen ?? []).map((g) => [g.name, g.text]));
  return { zustand: e.zustand, netze: e.netze?.length ?? 0, fehler: fehler.slice(0, 12), warnungen: warn.slice(0, 8), ...(warn.length > 8 ? { weitereWarnungen: warn.length - 8 } : {}), werte };
}
function kurz(r, id, ergebnis, rechenfehler) {
  const eintraege = O.letzteEintraege(), letzt = eintraege.at(-1), aenderung = {};
  for (const e of eintraege) for (const [k, v] of Object.entries(VL.kurzform(e.diff))) aenderung[k] = k === 'felder' ? [...new Set([...(aenderung[k] ?? []), ...v])] : { ...(aenderung[k] ?? {}), ...v };
  const teile = new Set([...(aenderung.bauteile?.dazu ?? []), ...(aenderung.bauteile?.geaendert ?? [])].filter((x) => !String(x).startsWith('…')).slice(0, 40));
  const a = r?.aufbau;
  return { ok: true, aufbau: a ? { id: a.id ?? id, titel: a.titel, basis: a.basis, bauteile: a.bauteile?.length ?? 0, leitungen: a.leitungen?.length ?? 0 } : undefined,
    version: letzt?.nr ?? null, aenderung, ...Object.fromEntries(['bauteil', 'leitung', 'messung', 'traeger', 'mass', 'schritt', 'schritte', 'biegung'].filter((k) => r?.[k]).map((k) => [k, r[k]])),
    ergebnis: ergebnisKurz(ergebnis, teile), ...(rechenfehler ? { rechenfehler } : {}), zeige: zeige(r, id), voll: 'Ganzer Aufbau: aufbau_lesen; Änderungen seit einer basis: aufbau_lesen mit seit' };
}
// Kollisionen nach jeder Änderung (Einsetzen, Verschieben, Laden): Zahl, die Paare mit den berührten Teilen zuerst, Teile ohne belegte Maße
function kollisionKurz(a, teile = new Set()) {
  if (!a?.bauteile) return null;
  try {
    const k = K.kollisionen(a, O.katalogLesen(), MB.karte()), l = k.kollisionen, von = (s) => String(s).split('.')[0];
    const vorn = [...l.filter((x) => teile.has(von(x.a)) || teile.has(von(x.b))), ...l.filter((x) => !teile.has(von(x.a)) && !teile.has(von(x.b)))].slice(0, 12);
    const paare = vorn.map((x) => ({
      a: x.a, b: x.b, art: x.art, ueberlappung_mm: x.ueberlappung_mm,
      ...(x.loch ? { loch: x.loch } : {}),
      ...(['bein', 'leitung'].includes(x.art) ? { grund: x.grund } : {}),
      ...(x.abstand_mm != null ? { abstand_mm: x.abstand_mm, huellmass_mm: x.huellmass_mm } : {}),
    }));
    return { anzahl: l.length, paare, offen: k.offen.length, ...(l.length ? { hinweis: 'kollisionen_aufloesen: weg "biegen" (Löcher bleiben, Beine gebogen) , "umstecken" (netzgleiche Löcher) oder "leitungen" (Brücken)' } : {}) };
  } catch (e) { return { fehler: e.message }; }
}
async function mitErgebnis(r, id, req = null, x = {}) {
  let ergebnis = null, rechenfehler = null;
  try { ergebnis = await O.rechnen(id ?? r?.aufbau?.id); } catch (e) { rechenfehler = e.message; }
  const geaendert = new Set([r?.bauteil?.id, ...O.letzteEintraege().flatMap((e) => (e.diff?.listen?.bauteile ?? []).map((z) => z.id))].filter(Boolean));
  const kollisionen = kollisionKurz(r?.aufbau, geaendert);
  if (req && vomAgenten(req) && x?.antwort !== 'voll') return { ...kurz(r, id ?? r?.aufbau?.id, ergebnis, rechenfehler), kollisionen };
  return { ...r, ergebnis, kollisionen, ...(rechenfehler ? { rechenfehler } : {}), ...(r?.aufbau?.leitungen ? { wege: O.wegeFuerAnsicht(r.aufbau) } : {}), zeige: zeige(r, id) };
}
// Geprüfte Modelle mit der Asset-Wurzel, in der sie liegen: eigene Assets (e, übernommen mit modelle_uebernehmen) oder, im Paket, die Beispiel-Assets (b).
// Modelle mit wurzel „ohmwerk“ baut Ohmwerk selbst (modelle/blender/): Sie liegen im Git unter bauteile/modelle/ (Weg /datei/modelle/).
function modelleMitBasis() {
  const m = O.modelleLesen(); if (!m) return null;
  // Ein einziges eigenes Modell darf den Rest der eingebauten Sammlung nicht verdecken.
  // Auch Fassungen für Teile neben dem Träger („frei“): Die Werkbank zeichnet sie an ihrer Lage.
  // In der öffentlichen Ausfuhr liegen die mitgelieferten Modelle ebenfalls unter bauteile/modelle/<pfad> (/datei/modelle/).
  const fassungen = (m.modelle ?? []).flatMap((x) => (x.fassungen ?? []).filter((f) => (f.einbau || f.frei) && f.glb).map((f) => [f.glb, x.wurzel === 'ohmwerk']));
  const imProgramm = (pfad) => existsSync(join(WURZEL, 'bauteile', 'modelle', pfad));
  const quellen = Object.fromEntries(fassungen.map(([pfad, eigen]) => [pfad, eigen ? '/datei/modelle/'
    : assetPfad(`e/${pfad}`) ? '/datei/assets/e/' : assetPfad(`b/${pfad}`) ? '/datei/assets/b/' : imProgramm(pfad) ? '/datei/modelle/' : '/datei/assets/e/']));
  const erste = fassungen.find(([, eigen]) => !eigen)?.[0], w = quellen[erste];
  return { ...m, basis: /^\/datei\/assets\/[eb]\/$/.test(w) ? w : '/datei/assets/e/', quellen };
}
// Schaltplan für Agenten ohne den ganzen Aufbau (nur basis und Kennung); Plan und Steckplan bleiben
const spKurz = (r, req, x) => (vomAgenten(req) && x?.antwort !== 'voll' && r?.aufbau ? { ...r, aufbau: { id: r.aufbau.id, titel: r.aufbau.titel, basis: r.aufbau.basis } } : r);
// Was eine Änderung berührt (für den Konfliktschutz je Teil in O.basisPruefen)
function betrifft(b, c, d) {
  if (['bauteil', 'leitung', 'messung', 'traeger'].includes(b) && c && c !== 'neu') return [`${{ bauteil: 'bauteile', leitung: 'leitungen', messung: 'messungen', traeger: 'traeger' }[b]}:${c}`];
  if (['bauteil', 'leitung', 'messung', 'traeger', 'mass'].includes(b) && !c) return ['neu'];
  if (b === 'feldbuch') return ['feld:feldbuch'];
  if (b === 'schaltplan') return ['feld:schaltplan'];
  if (b === 'doku') return ['feld:doku'];
  return null;
}

// teile: Pfad nach /api/app/ohm, schon zerlegt und entschlüsselt
export async function ohmApi(req, res, url, teile, o) {
  return O.mitWer(vomAgenten(req) ? 'agent' : 'fenster', () => ohmApiSelbst(req, res, url, teile, o));
}
async function ohmApiSelbst(req, res, url, teile, { eigeneSeite }) {
  const post = req.method === 'POST', [a, id, b, c, d] = teile;
  if (post && !eigeneSeite(req)) return json(res, { fehler: 'nur von der eigenen Seite' }, 403);
  try {
    if (a === 'feldbuch' && !id && !post) return json(res, await feldbuch(url.searchParams.get('suche') || ''));
    if (a === 'feldbuch' && id === 'import' && post) {
      const r = await ausProtobook(await koerper(req, 12e6 + 512));
      return json(res, { ...r, zeige: r.aufbau.id ?? null });
    }
    if (a === 'aufbauten' && !post) return json(res, { aufbauten: O.aufbautenListe(), ordner: O.aufbauOrdner() });
    // Eigene Bauteiltypen im Datenordner: lesen und anlegen, nie im Programm
    if (a === 'bibliothek' && id === 'typen' && !post) return json(res, { typen: O.eigeneTypenLesen(), ordner: O.bibliothekOrdner() });
    if (a === 'bibliothek' && id === 'typ' && post) { const x = await koerper(req, 2e5); const r = O.typAnlegen(x, { ersetzen: x.ersetzen === true }); return json(res, { ...r, zeige: r.typ.typ }); }
    if (a === 'bauteile' && !post) {
      if (url.searchParams.get('nur') === 'katalog') return json(res, { katalog: O.katalogLesen(), modelle: modelleMitBasis() });
      let inventar = null, inventarFehler = null; try { inventar = await O.inventarLesen(); } catch (e) { inventarFehler = e.message; }
      return json(res, { katalog: O.katalogLesen(), zuordnung: inventar?.zuordnung ?? null, inventar: inventar ? { art: inventar.art, gelesen: inventar.gelesen, teile: inventar.teile.length } : null, inventarArt: O.inventarArt(), ...(inventarFehler ? { inventarFehler } : {}) });
    }
    if (a === 'inventar' && !post) {
      const art = O.inventarArt(), i = await O.inventarLesen({ frisch: url.searchParams.has('frisch') }), eigene = art === 'eigen' ? { eigene: O.eigenesInventarLesen() } : {};
      const hinweis = art === 'eigen' ? 'Eigenes Inventar ist leer: Bibliothek › Mein Inventar › Teil hinzufügen.' : 'Inventar ist aus (Einstellung inventar.art).';
      return json(res, i ? { an: true, ...i, art, ...eigene } : { an: false, art, ...eigene, hinweis });
    }
    // Eigenes Inventar: Teil eintragen oder ändern, Teil entfernen. Nur mit inventar.art = "eigen"; eine externe Projektverwaltung ändert Ohmwerk nie.
    if (a === 'inventar' && id === 'teil' && post) { const x = await koerper(req, 2e4); return json(res, O.inventarTeilSetzen(x)); }
    if (a === 'inventar' && id === 'entfernen' && post) { const x = await koerper(req, 2e3); return json(res, O.inventarTeilEntfernen(String(x?.id ?? ''))); }
    if (a === 'rechnen' && post) { const x = await koerper(req); return json(res, { ergebnis: await O.rechnen(null, { aufbau: x.aufbau ?? x }) }); }
    if (a === 'simulieren' && !id && post) {
      const x = await koerper(req);
      if (!x.analyse || typeof x.analyse !== 'object') return json(res, { fehler: 'analyse fehlt (Objekt mit art: op, dc, tran oder ac).' }, 400);
      if (!x.id && !x.aufbau) return json(res, { fehler: 'id oder aufbau fehlt.' }, 400);
      const voll = await O.simulieren(x.id ?? null, { aufbau: x.aufbau ?? null, analyse: x.analyse, optionen: x.optionen });
      // Agenten bekommen höchstens x.punkte Punkte je Reihe (Vorgabe 100), mit antwort: "voll" alle (O.reihenKuerzen)
      const ergebnis = vomAgenten(req) && x.antwort !== 'voll' ? O.reihenKuerzen(voll, x.punkte ?? O.REIHEN_AGENT) : voll;
      return json(res, { ergebnis, ...(x.id ? { zeige: x.id } : {}) });
    }
    if (a === 'datenblatt' && id) {
      const p = O.datenblattPfad(id); if (!p) return json(res, { fehler: 'Datenblatt nicht gefunden (Einstellung bibliothek.ordner)' }, 404);
      if (post && b === 'oeffnen') { oeffnen(p.pfad); return json(res, { ok: true, titel: p.titel }); }
      if (!post) { res.writeHead(200, { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'Content-Security-Policy': 'sandbox' }); return createReadStream(p.pfad).pipe(res); }
    }
    // Arbeit eintragen: GET …/arbeit[?nr=], POST …/arbeit (neu), POST …/arbeit/<nr>/stand, POST …/arbeit/<nr>/fertig
    if (a === 'arbeit') {
      if (!post) return json(res, await arbeit({ was: 'lesen', nr: id || url.searchParams.get('nr') || undefined }));
      const x = await koerper(req, 64e3);
      if (!id) return json(res, await arbeit({ ...x, was: 'neu' }));
      if (b === 'stand' || b === 'fertig') return json(res, await arbeit({ ...x, was: b, nr: id }));
      return json(res, { fehler: 'nicht gefunden' }, 404);
    }
    // Erfahrungen: GET …/erfahrungen[?status=&art=], POST …/erfahrungen (eintragen), POST …/erfahrungen/<id>/entscheiden, POST …/erfahrungen/export
    if (a === 'erfahrungen') {
      const wer = vomAgenten(req) ? 'agent' : 'fenster';
      if (!post) return json(res, ERF.lesen({ status: url.searchParams.get('status'), art: url.searchParams.get('art') }));
      const x = await koerper(req, 64e3);
      if (!id) return json(res, { ok: true, erfahrung: ERF.eintragen(x, { wer }) });
      if (id === 'export') return json(res, { ok: true, ...ERF.exportieren({ wer }) });
      if (b === 'entscheiden') return json(res, { ok: true, erfahrung: ERF.entscheiden(id, x.entscheidung, { wer }) });
      return json(res, { fehler: 'nicht gefunden' }, 404);
    }
    // Modellbelege: GET …/modellbelege (Stand je Katalogtyp: geprüftes Modell oder Ersatz, Beleg), POST …/modellbelege/<typ> (eintragen, prüfen)
    if (a === 'modellbelege') {
      const kat = O.katalogLesen(), mod = O.modelleLesen(), bel = MB.karte();
      const nur = id || url.searchParams.get('typ');
      if (!post) return json(res, { typen: kat.bauteile.filter((e) => !nur || e.typ === nur).map((e) => ({ typ: e.typ, name: e.name, ...modellStatus({ typ: e.typ, eintrag: e, modelle: mod, beleg: bel.get(e.typ) ?? null }), beleg: bel.get(e.typ) ?? null })) });
      if (!id) return json(res, { fehler: 'Katalogtyp fehlt: POST …/modellbelege/<typ>' }, 400);
      const x = await koerper(req, 64e3), e = kat.bauteile.find((q) => q.typ === id);
      const beleg = MB.eintragen(id, x, e, { wer: vomAgenten(req) ? 'agent' : 'fenster' });
      return json(res, { ok: beleg.status === 'geprueft', beleg, ...modellStatus({ typ: id, eintrag: e, modelle: mod, beleg }) });
    }
    if (a === 'aufbau' && !id && post) { const x = await koerper(req); const r = { aufbau: O.aufbauNeu(x) }; return json(res, await mitErgebnis(r, r.aufbau.id, req, x)); }
    if (a !== 'aufbau' || !id) return json(res, { fehler: 'nicht gefunden' }, 404);
    // ── ein Aufbau ──
    if (!b && !post) {
      const aufbau = O.aufbauLesen(id), seit = url.searchParams.get('seit');
      if (seit === aufbau.basis) return json(res, { unveraendert: true, basis: aufbau.basis, zeige: id });
      // Agenten mit bekannter basis bekommen nur die Schritte seitdem (Unterschiede), wenn der Verlauf lückenlos reicht
      if (seit && (vomAgenten(req) || url.searchParams.has('delta')) && !url.searchParams.has('voll')) { const k = O.aenderungenSeit(id, seit); if (k) return json(res, { seit, ...k, zeige: id }); }
      return json(res, { aufbau, fassungen: O.fassungenListe(id), ...(vomAgenten(req) ? {} : { wege: O.wegeFuerAnsicht(aufbau) }), zeige: id });
    }
    if (b === 'verlauf' && !post) return json(res, O.verlaufLesen(id, { anzahl: Number(url.searchParams.get('anzahl')) || 30 }));
    if (b === 'mechanik' && !c && !post) {
      const a = O.aufbauLesen(id), teil = url.searchParams.get('teil');
      const p = K.mechanikPruefen(a, O.katalogLesen(), { belege: MB.karte() });
      const betrifft = (o) => !teil || [o.teil, o.leitung, o.stecker?.split('.')[0], o.loch?.split(':')[0]].includes(teil);
      const anzahl = {};
      for (const x of [...p.halt, ...p.leitungen].filter(betrifft)) anzahl[x.status] = (anzahl[x.status] ?? 0) + 1;
      const details = teil || url.searchParams.get('voll') === 'true';
      return json(res, { basis: a.basis, anzahl, ohne_beindaten: p.offen.filter(betrifft).length,
        ...(details ? Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.filter(betrifft)])) : { hinweis: 'Für die Messwerte und Gründe teil oder voll angeben.' }) });
    }
    if (b === 'kollisionen' && !c && !post) {
      const weg = url.searchParams.get('weg') || 'umstecken', bel = MB.karte();
      if (weg === 'leitungen') {
        const a = O.aufbauLesen(id), kat = O.katalogLesen(), k = K.kollisionen(a, kat, bel);
        return json(res, { basis: a.basis, ...k, vorschlag: { weg, ...K.leitungenAufloesen(a, kat, { belege: bel }) }, zeige: id });
      }
      const a = O.aufbauLesen(id), kat = O.katalogLesen(), k = K.kollisionen(a, kat, bel), v = k.kollisionen.length ? K.aufloesen(a, kat, { weg, belege: bel }) : null;
      return json(res, { basis: a.basis, ...k, vorschlag: v && { weg: v.weg, aenderungen: v.aenderungen, rest: v.rest, nachher: v.nachher?.length ?? v.nachher, netze_gleich: v.netze_gleich }, zeige: id });
    }
    if (b === 'rechnen') return json(res, { ergebnis: await O.rechnen(id), zeige: id });
    if (b === 'stueckliste' && !post) { let inv = null; try { inv = await O.inventarLesen(); } catch { /* ohne */ } return json(res, { zeilen: O.stueckliste(O.aufbauLesen(id), inv) }); }
    if (b === 'fassungen' && !post) return json(res, { fassungen: O.fassungenListe(id) });
    if (b === 'fassung' && c && !d && !post) return json(res, { fassung: O.fassungLesen(id, Number(c)) });
    if (b === 'schaltplan' && !c && !post) return json(res, spKurz(await SP.schaltplanLesen(id), req, {}));
    // Doku je Aufbau: Steckfolge aus dem Aufbau, Hinweise und Haken von Mensch und Agent (public/ohm/doku-modell.js)
    // Bilder im Ordner des Aufbaus (export/, bilder/), für die Doku; Pfade relativ zum Ordner, ausgeliefert über /datei/lager/
    if (b === 'bilder' && !post) { const o = O.aufbauOrdner(); return json(res, { dateien: O.bilderListe(id).map((r) => ({ name: r, url: `/datei/lager/${encodeURIComponent(id)}/${r.split('/').map(encodeURIComponent).join('/')}` })), ordner: `${o}/${id}` }); }
    if (b === 'doku' && !c && !post) { const a = O.aufbauLesen(id); return json(res, { aufbau: { id, titel: a.titel, basis: a.basis, beispiel: !!a.beispiel }, stand: a.feldbuch ?? {}, doku: dokuAus(a, O.katalogLesen()), zeige: id }); }
    if (!post) return json(res, { fehler: 'nicht gefunden' }, 404);
    const x = await koerper(req, b === 'bild' || b === 'export' ? 3e7 : 2e6);
    // schreiben: ganzer Aufbau, nur mit passender basis; Schritte, Rückgängig und Wiederholen prüfen selbst
    if (!['schritte', 'rueckgaengig', 'wiederholen', 'kollisionen'].includes(b)) O.basisPruefen(id, x.basis, null, { betrifft: betrifft(b, c, d) });
    const E = (r) => mitErgebnis(r, id, req, x);
    if (b === 'feldbuch') return json(res, await E(standSetzen(id, x)));
    if (b === 'doku' && !c) { const a = O.dokuSpeichern(id, x, x.basis); return json(res, { aufbau: { id, titel: a.titel, basis: a.basis }, doku: dokuAus(a, O.katalogLesen()), zeige: id }); }
    if (b === 'schaltplan' && c === 'symbol' && !d) return json(res, spKurz(await SP.symbolSpeichern(id, x), req, x));
    if (b === 'schaltplan' && c === 'weg' && !d) return json(res, spKurz(await SP.wegSpeichern(id, x), req, x));
    if (b === 'schaltplan' && c === 'pdf' && !d) return json(res, { ...(await SP.schaltplanPdf(id, { format: x.format ?? 'A4', blatt: x.blatt === true })), zeige: id });
    if (b === 'schreiben') return json(res, await E(O.aufbauSchreiben(id, x.aufbau ? { ...x.aufbau, basis: x.aufbau.basis ?? x.basis } : x)));
    if (b === 'schritte') return json(res, await E(O.schritteAnwenden(id, x)));
    // Kollisionen auflösen: der Vorschlag als ein Schritt (alle oder keiner, rückgängig zu machen); nur Pins in freie Löcher desselben Streifens
    // weg: "umstecken" (Vorgabe, wie bisher) oder "biegen" (Löcher bleiben, Körper auf gebogenen Beinen, begrenzt durch die belegten Längen)
    if (b === 'mechanik' && !c) {
      if (!x.basis) return json(res, { fehler: 'Zuerst den Stand lesen.' }, 409);
      const a = mechanikAendern(O.aufbauLesen(id), x, vomAgenten(req));
      return json(res, await E(O.aufbauSchreiben(id, { ...a, basis: x.basis })));
    }
    if (b === 'kollisionen' && c === 'aufloesen') {
      const weg = x.weg ?? 'umstecken';
      if (weg === 'leitungen') {
        const a = O.aufbauLesen(id);
        if (!x.basis || x.basis !== a.basis) return json(res, { fehler: 'Zuerst den aktuellen Stand lesen.' }, 409);
        const v = K.leitungenAufloesen(a, O.katalogLesen(), { leitungen: Array.isArray(x.teile) ? x.teile.map(String) : null, belege: MB.karte() });
        if (!v.netze_gleich) return json(res, { fehler: 'Der Vorschlag würde die Netze ändern.' }, 409);
        if (!v.leitungen.length) return json(res, { ok: true, weg, rest: v.rest, hinweis: v.rest[0]?.grund ?? 'Keine Kollision mit einer Steckbrücke.' });
        const r = O.aufbauSchreiben(id, K.anwenden(a, v));
        return json(res, { ...(await E(r)), weg, rest: v.rest, bruecken: v.leitungen });
      }
      if (!['umstecken', 'biegen'].includes(weg)) return json(res, { fehler: 'Unbekannter Lösungsweg.' }, 400);
      const a = O.aufbauLesen(id), v = K.aufloesen(a, O.katalogLesen(), { teile: Array.isArray(x.teile) ? x.teile.map(String) : null, weg, belege: MB.karte() });
      if (!v.netze_gleich) return json(res, { fehler: 'Der Vorschlag hätte die Netze verändert und wurde verworfen.', rest: v.rest }, 409);
      if (!v.aenderungen.length) return json(res, { ok: true, weg, aenderungen: 0, rest: v.rest, hinweis: v.rest.length ? (weg === 'biegen' ? `Durch Biegen nicht lösbar: ${v.rest[0].grund}` : 'Nichts lässt sich netzgleich auflösen.') : 'Keine Kollision.' });
      const schritte = v.aenderungen.map((z) => (weg === 'biegen' ? { was: 'bauteil_aendern', teil: z.teil, biegung: z.biegung_neu } : z.lage_neu ? { was: 'bauteil_aendern', teil: z.teil, lage: z.lage_neu } : { was: 'bauteil_aendern', teil: z.teil, pins: z.pins_neu }));
      const r = O.schritteAnwenden(id, { basis: x.basis ?? a.basis, anlass: `${v.aenderungen.length} Kollisionen ${weg === 'biegen' ? 'durch Biegen' : 'durch Umstecken'} aufgelöst`, schritte });
      if (weg === 'biegen') return json(res, { ...(await E(r)), weg, rest: v.rest, gebogen: v.aenderungen.map((z) => ({ teil: z.teil, biegung: z.biegung_neu, beine: z.beine })), hinweis: v.aenderungen[0]?.hinweise?.[0] });
      return json(res, { ...(await E(r)), weg, rest: v.rest, umgesteckt: v.aenderungen.filter((z) => !z.lage_neu).map((z) => ({ teil: z.teil, von: z.pins_alt, nach: z.pins_neu, ...(z.biegung ? { biegung: z.biegung } : {}) })),
        ...(v.aenderungen.some((z) => z.lage_neu) ? { umgestellt: v.aenderungen.filter((z) => z.lage_neu).map((z) => ({ teil: z.teil, von: z.lage_alt, nach: z.lage_neu })) } : {}) });
    }
    // Beine biegen: pruefen: true rechnet nur; gerade: true stellt die Beine gerade
    if (b === 'bauteil' && c && d === 'biegen') {
      const roh = x.gerade === true ? null : { versatz_mm: x.versatz_mm, versatz_x_mm: x.versatz_x_mm, versatz_z_mm: x.versatz_z_mm, hoehe_mm: x.hoehe_mm, radius_innen_mm: x.radius_innen_mm };
      if (x.pruefen === true) {
        const a = O.aufbauLesen(id), t = (a.bauteile ?? []).find((q) => q.id === c);
        if (!t) return json(res, { fehler: `Kein Bauteil „${c}“.` }, 404);
        const probe = O.biegungPruefenFuer(a, t, roh);
        if (probe.ok) {
          const vorschau = K.anwenden(a, { aenderungen: [{ teil: c, biegung_neu: probe.biegung }] });
          probe.kollisionen = kollisionKurz(vorschau, new Set([c]));
        }
        return json(res, { ...probe, zeige: `${id}/${c}` });
      }
      return json(res, await E(O.bauteilAendern(id, c, { biegung: roh })));
    }
    if (b === 'rueckgaengig') return json(res, await E(O.rueckgaengig(id, { wer: vomAgenten(req) ? 'agent' : 'fenster', alle: x.alle === true })));
    if (b === 'wiederholen') return json(res, await E(O.wiederholen(id, { wer: vomAgenten(req) ? 'agent' : 'fenster', alle: x.alle === true })));
    if (b === 'bauteil' && !c) return json(res, await E(O.bauteilEinsetzen(id, x)));
    if (b === 'bauteil' && c && !d) return json(res, await E(O.bauteilAendern(id, c, x)));
    if (b === 'bauteil' && c && d === 'entfernen') return json(res, await E(O.bauteilEntfernen(id, c)));
    if (b === 'leitung' && !c) return json(res, await E(O.leitungZiehen(id, x)));
    if (b === 'leitung' && c && d === 'umsetzen') return json(res, await E(O.leitungUmsetzen(id, c, x)));
    if (b === 'leitung' && c && d === 'entfernen') return json(res, await E(O.leitungEntfernen(id, c)));
    if (b === 'messung' && !c) return json(res, await E(O.messungEintragen(id, x)));
    if (b === 'messung' && c && d === 'entfernen') return json(res, await E(O.messungEntfernen(id, c)));
    if (b === 'mass') { const m = O.massEintragen(id, x); return json(res, vomAgenten(req) && x.antwort !== 'voll' ? { ok: true, mass: m.mass, basis: m.aufbau.basis, zeige: zeige(m, id) } : { ...m, zeige: zeige(m, id) }); }
    if (b === 'traeger' && !c) return json(res, await E(O.traegerEinsetzen(id, x)));
    if (b === 'traeger' && c) return json(res, await E(O.traegerAendern(id, c, x)));
    if (b === 'fassung' && !c) return json(res, { fassung: O.fassungSpeichern(id, x.titel ?? ''), zeige: id });
    if (b === 'fassung' && c && d === 'zurueckholen') return json(res, await E(O.fassungZurueckholen(id, Number(c))));
    if (b === 'export') return json(res, await O.exportieren(id, { bild: x.bild ?? null }));
    if (b === 'bild') return json(res, O.bildSpeichern(id, x.bild));
    if (b === 'vorschau') return json(res, O.vorschauSpeichern(id, x.bild));   // malt die Werkbank selbst nach Änderungen
    if (b === 'gruppe') return json(res, { ...O.gruppeSetzen(id, String(x.gruppe ?? '')), zeige: id });
    if (b === 'finder') { const p = O.aufbauOrdner(); zeigen(`${p}/${id}/aufbau.json`); return json(res, { ok: true }); }
    if (b === 'loeschen') return json(res, O.aufbauLoeschen(id));
    return json(res, { fehler: 'nicht gefunden' }, 404);
  } catch (e) { return json(res, { fehler: e.message }, Number.isInteger(e.code) && e.code >= 400 && e.code < 600 ? e.code : 500); }
}

// Bestand der Engine: Lager und Assets (Referenz-Engine). Beides sind Ordner, die Engine liest sie bei jedem Abruf neu.
// Lager: ein Ordner je Eintrag mit eintrag.json, dazu Vorschaubild und Dateien.
//         eintrag.json: { titel, art, gruppe: "arbeit"|"ruhend"|"fertig", format, zahl, einheit, beschreibung, bild, datei,
//                         schritte: [{ name, ok, wert }], geaendert }  (bild und datei relativ zum Eintragsordner)
// Assets: Dateien in beliebigen Unterordnern, die Art kommt aus der Endung.
//         Ein 3D-Modell zeigt ein Bild, wenn daneben <name>.vorschau.png|jpg|webp|svg liegt; weitere Standbilder heißen <name>.vorschau-<titel>.<endung>.
// Daneben darf <name>.asset.json liegen:
//         { name, art, unter, kurz, beschreibung, masse: [["Kante", "20 mm"]], verwendet: ["…"], marken: [{ anker, text, seite }],
//           buehne: { ort: [x,y,z], ziel: [x,y,z], brennweite, drehung, stehhoehe }, fassungen: [{ id, name, datei }], blend: "<datei>.blend", farbe: "#rrggbb",
//           clip: "<datei>.mp4", beiwerk: ["pruefung.json", "fotos"], herkunft: "…", privat: true }
//         Was der Eintrag nennt (Fassungen, .blend, Clip, Beiwerk), gehört zu seinem Modell und steht nicht noch einmal als eigenes Asset da.
//         Nennen die Fassungen das Modell selbst, gibt dieser Eintrag ihm Kennung und Namen (sonst „Standard“).
//         Auf der Bühne der App drehen sich .glb, .gltf und .stl (STL in mm, z oben); „In Blender öffnen“ nimmt die .blend oder importiert das Modell.
// Orte: engine.json → ordner.lager und ordner.assets (Vorgabe lager/ und assets/, nicht im Git; relativ zum Engine-Ordner oder absolut).
// Dazu beispiele/lager und beispiele/assets: erfundene Beispiele der Referenz-Engine, nur zum Ansehen. Eine neue Engine verschiebt beispiele/ nach tests/beispiele/ (Tests und Demo setzen ENGINE_BEISPIELE_ORDNER darauf)
// (die Pflichtprüfung meldet es sonst). Umlenken für Prüfungen: ENGINE_LAGER_ORDNER, ENGINE_ASSETS_ORDNER, ENGINE_BEISPIELE_ORDNER.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, renameSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { DATEN, WURZEL } from './stand.mjs';
import { darunter } from './plattform.mjs';

const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };
const ort = (p) => (isAbsolute(p) ? p : join(DATEN, p));   // Lager und Assets: unter ENGINE_DATEN, sonst im Projekt
export const beispielOrdner = () => process.env.ENGINE_BEISPIELE_ORDNER || join(WURZEL, 'beispiele');
// Für die Anzeige: relativ zum Engine-Ordner, sonst mit ~ (kein Benutzername auf Bildern); Temp-Ordner (Probelauf, Demo) nur mit Namen
export function anzeigeOrt(p) {
  const r = relative(WURZEL, p); if (r && !r.startsWith('..') && !isAbsolute(r)) return `${r}/`;
  const unter = (w) => { const x = relative(w, p); return !!x && !x.startsWith('..') && !isAbsolute(x); };
  return unter(tmpdir()) || unter('/private/var/folders') ? `${basename(p)}/` : unter(homedir()) ? `~/${relative(homedir(), p)}/` : `${p}/`;
}
// Ein Name im Ordner, der als Kennung taugt: kein Pfadtrenner, nicht versteckt
const name = (n) => typeof n === 'string' && n && n.length <= 120 && !n.startsWith('.') && !/[\\/]/.test(n);
const imOrdner = (ordner, rel) => typeof rel === 'string' && rel !== '' && darunter(ordner, join(ordner, rel));
const pfadUrl = (teile) => teile.map(encodeURIComponent).join('/');

// ── Lager ──
export const GRUPPEN = ['arbeit', 'ruhend', 'fertig'];
export function lagerWurzeln() {
  return [{ pfad: process.env.ENGINE_LAGER_ORDNER || ort(engineJson().ordner?.lager ?? 'lager'), beispiel: false }, { pfad: join(beispielOrdner(), 'lager'), beispiel: true }];
}
const text = (x, n) => (x == null || x === '' ? null : String(x).slice(0, n));
function eintragLesen(ordner, id, beispiel) {
  const p = join(ordner, 'eintrag.json'); let e;
  try { e = JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
  if (!e || typeof e !== 'object') return null;
  const bild = imOrdner(ordner, e.bild) && existsSync(join(ordner, e.bild)) ? e.bild : null;
  return {
    id, titel: text(e.titel, 200) ?? id, art: text(e.art, 40), gruppe: GRUPPEN.includes(e.gruppe) ? e.gruppe : 'arbeit',
    format: text(e.format, 20), zahl: Number.isFinite(e.zahl) ? e.zahl : null, einheit: text(e.einheit, 20), beschreibung: text(e.beschreibung, 2000),
    bild: bild ? `/datei/lager/${encodeURIComponent(id)}/${pfadUrl(bild.split('/'))}` : null, datei: imOrdner(ordner, e.datei) ? e.datei : null,
    bildStand: bild ? Math.round(statSync(join(ordner, bild)).mtimeMs) : null,   // Stand des Bildes: ein neues Vorschaubild ersetzt das alte im Zwischenspeicher
    schritte: Array.isArray(e.schritte) ? e.schritte.slice(0, 20).map((s) => ({ name: text(s?.name, 60) ?? '', ok: !!s?.ok, wert: text(s?.wert, 40) ?? '' })) : [],
    geaendert: Date.parse(e.geaendert ?? '') || statSync(p).mtimeMs, beispiel,
  };
}
// Alle Einträge, zuletzt bearbeitet zuerst. Gleicher Name in Lager und Beispielen: der eigene gewinnt.
export function lagerLesen() {
  const aus = [], ids = new Set();
  for (const w of lagerWurzeln()) {
    let namen; try { namen = readdirSync(w.pfad, { withFileTypes: true }); } catch { continue; }
    for (const n of namen) {
      if (!n.isDirectory() || !name(n.name) || ids.has(n.name)) continue;
      const e = eintragLesen(join(w.pfad, n.name), n.name, w.beispiel); if (e) { aus.push(e); ids.add(n.name); }
    }
  }
  return aus.sort((a, b) => b.geaendert - a.geaendert || a.titel.localeCompare(b.titel, 'de'));
}
// Ordner und Hauptdatei eines Eintrags (für Öffnen, Im Finder zeigen und die Dateien des Eintrags)
export function lagerOrt(id) {
  if (!name(id)) return null;
  for (const w of lagerWurzeln()) {
    const o = join(w.pfad, id);
    if (existsSync(join(o, 'eintrag.json'))) { const e = eintragLesen(o, id, w.beispiel); return e ? { ordner: o, datei: e.datei && existsSync(join(o, e.datei)) ? join(o, e.datei) : null, beispiel: w.beispiel } : null; }
  }
  return null;
}
const kennung = (t) => t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '') || 'eintrag';
// Neuer Eintrag im eigenen Lager (nie in den Beispielen), Gruppe „In Arbeit“
export function lagerNeu({ titel, art, beschreibung } = {}) {
  const t = String(titel ?? '').trim().slice(0, 200); if (!t) throw new Error('Der Eintrag braucht einen Titel.');
  const w = lagerWurzeln()[0].pfad; mkdirSync(w, { recursive: true });
  const basis = kennung(t); let id = basis;
  for (let i = 2; existsSync(join(w, id)) || lagerOrt(id); i++) id = `${basis}-${i}`;
  mkdirSync(join(w, id));
  const e = { titel: t, ...(String(art ?? '').trim() ? { art: String(art).trim().slice(0, 40) } : {}), gruppe: 'arbeit',
    ...(String(beschreibung ?? '').trim() ? { beschreibung: String(beschreibung).trim().slice(0, 2000) } : {}), schritte: [], geaendert: new Date().toISOString() };
  const p = join(w, id, 'eintrag.json'); writeFileSync(`${p}.neu`, JSON.stringify(e, null, 1) + '\n'); renameSync(`${p}.neu`, p);
  return eintragLesen(join(w, id), id, false);
}

// ── Assets ──
export const KATEGORIEN = [
  { id: 'bilder', name: 'Bilder', symbol: 'image', endungen: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'heic', 'tif', 'tiff'] },
  { id: '3d', name: '3D-Modelle', symbol: 'box', endungen: ['glb', 'gltf', 'stl', 'obj', 'fbx', 'blend', 'usdz', '3mf', 'step', 'stp'] },
  { id: 'klang', name: 'Klang', symbol: 'audio-lines', endungen: ['wav', 'mp3', 'm4a', 'aac', 'aif', 'aiff', 'flac', 'ogg'] },
  { id: 'videos', name: 'Videos', symbol: 'film', endungen: ['mp4', 'mov', 'm4v', 'webm'] },
  { id: 'dokumente', name: 'Dokumente', symbol: 'file-text', endungen: ['pdf', 'md', 'txt', 'json', 'csv', 'html', 'docx', 'xlsx', 'pptx', 'rtf'] },
];
const VORSCHAU = /\.vorschau(-[^/]*)?\.(png|jpe?g|webp|svg)$/i, EINTRAG = /\.asset\.json$/i, HOECHSTENS = 3000;
export const BUEHNE = ['glb', 'gltf', 'stl'];   // was die Bühne der App zeigt (public/ke/assets-buehne.js, STL über public/stl.js)
const txt = (x, n) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : null);
const zahlen3 = (a) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? a : null);
// Eintrag <name>.asset.json lesen und säubern (nur Daten, kein Code). Dateien darin liegen im selben Ordner wie das Modell.
function eintrag3d(d, basis, datei) {
  let e = {}; try { e = JSON.parse(readFileSync(join(d, `${basis}.asset.json`), 'utf8')) ?? {}; } catch { /* ohne Eintrag */ }
  const imOrdner = (f) => typeof f === 'string' && name(f) && existsSync(join(d, f)) && statSync(join(d, f)).isFile();
  // bis 16 Fassungen: Das IC im DIP-Gehäuse aus der Content Engine hat 12
  const fassungen = (Array.isArray(e.fassungen) ? e.fassungen : []).filter((f) => f && /^[\w-]{1,40}$/.test(f.id ?? '') && imOrdner(f.datei) && BUEHNE.includes(extname(f.datei).slice(1).toLowerCase()))
    .slice(0, 16).map((f) => ({ id: f.id, name: txt(f.name, 40) ?? f.id, glb: f.datei }));
  const b = e.buehne ?? {}, selbst = fassungen.find((f) => f.glb === datei);
  return {
    name: txt(e.name, 120) ?? basis, art: txt(e.art, 40) ?? 'Modell', unter: txt(e.unter, 160), kurz: txt(e.kurz, 80), beschreibung: txt(e.beschreibung, 2000),
    herkunft: txt(e.herkunft, 300), privat: e.privat === true, clip: imOrdner(e.clip) && /\.(mp4|mov|m4v|webm)$/i.test(e.clip) ? e.clip : null,
    masse: (Array.isArray(e.masse) ? e.masse : []).filter((m) => Array.isArray(m) && m.length === 2).slice(0, 20).map(([x, y]) => [String(x).slice(0, 40), String(y).slice(0, 60)]),
    verwendet: (Array.isArray(e.verwendet) ? e.verwendet : []).map((v) => String(v).slice(0, 120)).slice(0, 30),
    marken: (Array.isArray(e.marken) ? e.marken : []).filter((m) => m?.anker && m?.text).slice(0, 30).map((m) => ({ anker: String(m.anker).slice(0, 60), text: String(m.text).slice(0, 60), ...(['links', 'rechts', 'oben'].includes(m.seite) ? { seite: m.seite } : {}) })),
    buehne: { ...(zahlen3(b.ort) && zahlen3(b.ziel) ? { ort: b.ort, ziel: b.ziel } : {}), ...(Number.isFinite(b.brennweite) ? { brennweite: b.brennweite } : {}), ...(Number.isFinite(b.drehung) ? { drehung: b.drehung } : {}), ...(Number.isFinite(b.stehhoehe) ? { stehhoehe: b.stehhoehe } : {}) },
    fassungen: [{ id: selbst?.id ?? 'haupt', name: selbst?.name ?? (fassungen.length ? 'Standard' : 'Modell'), glb: datei }, ...fassungen.filter((f) => f.glb !== datei)],
    blend: imOrdner(e.blend) && /\.blend$/i.test(e.blend) ? e.blend : null, farbe: /^#[0-9a-f]{6}$/i.test(e.farbe ?? '') ? e.farbe : null, eintrag: existsSync(join(d, `${basis}.asset.json`)),
  };
}
// Was die Einträge eines Ordners nennen (Fassungen, .blend, Clip, Beiwerk), gehört zu ihrem Modell und ist kein eigenes Asset (sonst stand
// jede Fassung und jede .blend noch einmal einzeln in der Liste). Nur Einträge, deren Modell <basis>.<3D-Endung> daneben liegt (zuerst .glb, .gltf, .stl);
// ein Modell mit eigenem Eintrag bleibt immer sichtbar.
const DREI_D = [...BUEHNE, ...KATEGORIEN.find((k) => k.id === '3d').endungen.filter((e) => !BUEHNE.includes(e))];
function zugehoerig(d, namen) {
  const dateien = namen.filter((n) => n.isFile()).map((n) => n.name), modelle = new Set(), teil = new Set();
  for (const n of dateien.filter((x) => EINTRAG.test(x))) {
    const basis = n.slice(0, -'.asset.json'.length), von = (x) => (x.startsWith(`${basis}.`) ? DREI_D.indexOf(x.slice(basis.length + 1).toLowerCase()) : -1);
    const m = dateien.filter((x) => von(x) >= 0).sort((p, q) => von(p) - von(q))[0]; if (!m) continue;
    modelle.add(m);
    let e; try { e = JSON.parse(readFileSync(join(d, n), 'utf8')) ?? {}; } catch { continue; }
    for (const f of [...(Array.isArray(e.fassungen) ? e.fassungen.map((x) => x?.datei) : []), e.blend, e.clip, ...(Array.isArray(e.beiwerk) ? e.beiwerk : [])]) if (name(f)) teil.add(f);
  }
  for (const m of modelle) teil.delete(m);
  return teil;
}
export function assetWurzeln() {
  return [{ kurz: 'e', pfad: process.env.ENGINE_ASSETS_ORDNER || ort(engineJson().ordner?.assets ?? 'assets'), beispiel: false }, { kurz: 'b', pfad: join(beispielOrdner(), 'assets'), beispiel: true }];
}
// Alle Assets nach Namen. Kennung „e/<pfad>“ (eigene) oder „b/<pfad>“ (Beispiel), Dateien unter /datei/assets/<kennung>.
export function assetsLesen() {
  const aus = [];
  for (const w of assetWurzeln()) {
    const gehe = (d, rel, tiefe) => {
      let namen; try { namen = readdirSync(d, { withFileTypes: true }); } catch { return; }
      const teil = zugehoerig(d, namen);
      for (const n of namen) {
        if (aus.length >= HOECHSTENS || n.name.startsWith('.') || teil.has(n.name)) continue;
        const p = join(d, n.name), r = rel ? `${rel}/${n.name}` : n.name;
        if (n.isDirectory()) { if (tiefe < 4) gehe(p, r, tiefe + 1); continue; }
        if (!n.isFile() || VORSCHAU.test(n.name) || EINTRAG.test(n.name)) continue;
        const endung = extname(n.name).slice(1).toLowerCase(), k = KATEGORIEN.find((x) => x.endungen.includes(endung)); if (!k) continue;
        const basis = n.name.slice(0, -(endung.length + 1)), s = statSync(p), id = `${w.kurz}/${r}`, url = `/datei/assets/${pfadUrl(id.split('/'))}`;
        const v = k.id === 'bilder' ? null : ['png', 'jpg', 'webp', 'svg'].map((e) => `${basis}.vorschau.${e}`).find((f) => existsSync(join(d, f)));
        const a = { id, name: basis, datei: n.name, endung, art: k.id, groesse: s.size, geaendert: s.mtimeMs, ordner: rel, url,
          vorschau: k.id === 'bilder' ? url : v ? `/datei/assets/${pfadUrl([w.kurz, ...(rel ? rel.split('/') : []), v])}` : null, beispiel: w.beispiel };
        if (k.id === '3d') {   // 3D-Modell: Eintrag, Standbilder, Ort der Dateien für die Bühne
          const e = eintrag3d(d, basis, n.name), wurzelUrl = `/datei/assets/${pfadUrl([w.kurz, ...(rel ? rel.split('/') : [])])}/`;
          const bilder = namen.filter((x) => x.isFile() && x.name.startsWith(`${basis}.vorschau`) && VORSCHAU.test(x.name)).map((x) => ({ x, t: /\.vorschau-([^/]*)\.\w+$/i.exec(x.name)?.[1] ?? 'Katalogbild' }))
            .sort((p, q) => (p.t === 'Katalogbild' ? -1 : q.t === 'Katalogbild' ? 1 : p.t.localeCompare(q.t, 'de')))
            .map(({ x, t }) => ({ titel: t, src: `${wurzelUrl}${encodeURIComponent(x.name)}`, groesse: statSync(join(d, x.name)).size }));
          Object.assign(a, { name: e.name, eintrag: e, bilder, wurzel: wurzelUrl, buehne: BUEHNE.includes(endung), dateien: [n.name, ...e.fassungen.slice(1).map((f) => f.glb), ...(e.blend ? [e.blend] : []), ...(e.clip ? [e.clip] : [])].map((f) => ({ name: f, groesse: statSync(join(d, f)).size })) });
        }
        aus.push(a);
      }
    };
    gehe(w.pfad, '', 0);
  }
  return aus.sort((a, b) => a.name.localeCompare(b.name, 'de') || a.id.localeCompare(b.id));
}
// Wurzel und Pfad zu einer Kennung; null, wenn sie aus dem Ordner führt oder es die Datei nicht gibt
export function assetWurzel(kurz) { return assetWurzeln().find((w) => w.kurz === kurz) ?? null; }
export function assetPfad(id) {
  const m = /^([eb])\/(.+)$/.exec(String(id ?? '')); if (!m) return null;
  const w = assetWurzel(m[1]), p = w && join(w.pfad, m[2]);
  return w && darunter(w.pfad, p) && existsSync(p) && statSync(p).isFile() ? p : null;
}

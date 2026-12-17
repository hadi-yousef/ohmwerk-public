// 3D-Modelle übernehmen. Nutzer, 13.12.2026: Elektro-Assets aus der Modellsammlung als echte Kopien übernehmen,
// nicht verlinken – Ohmwerk bleibt eigenständig.
// Holt die fertigen Bauteile der Modellsammlung als echte Kopie in die Assets von Ohmwerk. Die Quelle wird nur gelesen:
//   <von>/3d/blender/bauteile/<id>.asset.js   Eintrag des Bauteils (Daten und Code der Bedienung, Format dort in _vorlage.asset.js)
//   <von>/ausgabe/3d/assets/<id>/             fertige Dateien: je Fassung eine .glb, die .blend, vorschau/ mit Katalogbild und Probebildern, Beiwerk
// Ziel: <Assets von Ohmwerk>/<art>/<id>/ im Format von werkzeuge/bestand.mjs, ohne jeden Verweis zurück:
//   Modelle, .blend und Clip mit gleichem Namen, vorschau/katalog.png als <modell>.vorschau.png, die übrigen Probebilder als <modell>.vorschau-<name>.png,
//   alles Übrige (Prüfergebnis, Katalog von Blender, Fotos, die .asset.js der Quelle) als Beiwerk, dazu <modell>.asset.json (nur Daten, kein Code).
//   Die Bedienung eines Bauteils (Code in der .asset.js) läuft in Ohmwerk nicht; die Datei liegt als Beiwerk bei. Die Python-Skripte, aus denen die
//   Modellsammlung die Modelle baut, gehören zu ihrer Blender-Welt und bleiben dort; zum Bearbeiten liegt die .blend bei.
// Kopiert wird Datei für Datei mit dateiKopieren (werkzeuge/ohm/plattform.mjs): auf APFS ein Klon, also eine eigene Datei, die erst Platz belegt,
// wenn sich eine der beiden ändert, sonst eine gewöhnliche Kopie. Verknüpfungen in der Quelle werden aufgelöst, nie mitkopiert. Erst in einen
// versteckten Ordner, dann umbenennen: Ein Abbruch hinterlässt kein halbes Modell. Ein Ziel, das es schon gibt, bleibt unberührt; --auffrischen legt es
// vorher in den Papierkorb.
//
//   node werkzeuge/modelle.mjs uebernehmen --von <Ordner der Modellsammlung> [--art Elektronik,Anlagen] [--nur led-5mm,diode] [--auffrischen] [--probe] [--json]
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { anzeigeOrt, assetWurzel } from './bestand.mjs';
import { papierkorb } from './plattform.mjs';
import { dateiKopieren } from './ohm/plattform.mjs';

// „Elektro“ heißt in der Modellsammlung die Art „Elektronik“ (Bauteile und Module) und „Anlagen“ (Elektroanlagen). Nicht dabei:
// Geräte, 3D-Druck, Mechanik, Figuren, Landschaft, Flugplatz, Fahrzeuge, KI und fremde Modelle.
export const ELEKTRO = ['Elektronik', 'Anlagen'];
// Nicht übernehmen, was bauteile/modelle.json als ausgeschlossen führt (private Modelle eines anderen Projekts, fremde Lizenz): Grund steht dort (docs/MODELLE.md)
const AUSGESCHLOSSEN = (() => {
  try { const m = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'bauteile', 'modelle.json'), 'utf8'));
    return new Map([...(m.modelle ?? []), ...(m.ausgeschlossen_fremd ?? [])].filter((x) => x.status === 'ausgeschlossen' || x.ausgeschlossen || m.ausgeschlossen_fremd?.includes?.(x)).map((x) => [x.id, x.grund ?? x.offen?.[0] ?? 'in bauteile/modelle.json ausgeschlossen']));
  } catch { return new Map(); }
})();
const BILD = /\.(png|jpe?g|webp)$/i, KENNUNG = /^[\w-]{1,60}$/, ART = /^[\p{L}\p{N}][\p{L}\p{N} ._()-]{0,39}$/u;
const datum = (d = new Date()) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
const einfach = (n) => typeof n === 'string' && n !== '' && !n.startsWith('.') && !/[\\/]/.test(n) && n.length <= 120;

// Einträge der Quelle lesen. Die .asset.js sind Module (export default { … }) und laufen dafür einmal in Node: nur auf ausdrückliche Freigabe des Nutzers mit einem Ordner,
// dem er traut (das Werkzeug fragt darum jedes Mal, engine.json → stufe "fragt").
export async function quelleLesen(von) {
  const bauteile = join(von, '3d', 'blender', 'bauteile'), dateien = join(von, 'ausgabe', '3d', 'assets');
  if (!existsSync(bauteile) || !existsSync(dateien)) throw new Error(`Das ist kein Ordner einer Modellsammlung: ${join('3d', 'blender', 'bauteile')} oder ${join('ausgabe', '3d', 'assets')} fehlt`);
  const aus = [];
  for (const f of readdirSync(bauteile).filter((x) => x.endsWith('.asset.js') && !x.startsWith('_')).sort()) {
    try {
      const a = (await import(pathToFileURL(join(bauteile, f)).href)).default;
      if (!a || !KENNUNG.test(a.id ?? '')) { aus.push({ datei: f, fehler: 'ohne gültige Kennung (id)' }); continue; }
      aus.push({ datei: f, eintrag: a, skript: join(bauteile, f), ordner: join(dateien, a.id) });
    } catch (e) { aus.push({ datei: f, fehler: `lässt sich nicht lesen: ${e.message}` }); }
  }
  return aus;
}

// Plan für ein Bauteil: welche Datei wohin, und der Eintrag für Ohmwerk. Wirft, wenn etwas Wesentliches fehlt.
export function planen({ eintrag: a, skript, ordner }, ziel, { heute = datum() } = {}) {
  if (!existsSync(ordner)) throw new Error('keine fertigen Dateien (in der Modellsammlung noch nicht gebaut)');
  const fassungen = (Array.isArray(a.fassungen) ? a.fassungen : []).filter((f) => f && /^[\w-]{1,40}$/.test(f.id ?? '') && einfach(f.glb) && /\.(glb|gltf)$/i.test(f.glb) && existsSync(join(ordner, f.glb)));
  if (!fassungen.length) throw new Error('keine Fassung mit .glb');
  const haupt = fassungen[0].glb, basis = haupt.slice(0, -extname(haupt).length), katalog = typeof a.katalogbild === 'string' ? a.katalogbild : 'vorschau/katalog.png';
  const blend = einfach(a.blend) && existsSync(join(ordner, a.blend)) ? a.blend : null, clip = einfach(a.clip) && existsSync(join(ordner, a.clip)) ? a.clip : null;
  const genannt = new Set([...fassungen.map((f) => f.glb), blend, clip].filter(Boolean)), schritte = [], beiwerk = [], namen = new Set();
  const dazu = (von, nach, bei = false) => {
    if (namen.has(nach)) throw new Error(`zwei Dateien hießen im Ziel ${nach}`);
    namen.add(nach); schritte.push({ von, nach: join(ziel, nach) }); if (bei && !beiwerk.includes(nach.split('/')[0])) beiwerk.push(nach.split('/')[0]);
  };
  const ordnerDazu = (von, nach) => { for (const n of readdirSync(von)) { if (n.startsWith('.')) continue; const p = join(von, n); if (statSync(p).isDirectory()) ordnerDazu(p, `${nach}/${n}`); else dazu(p, `${nach}/${n}`, true); } };
  for (const n of readdirSync(ordner).sort()) {
    if (n.startsWith('.')) continue;
    const p = join(ordner, n), s = statSync(p);   // statSync folgt Verknüpfungen: kopiert wird der Inhalt, nie der Verweis
    if (s.isDirectory() && n === 'vorschau') {
      for (const b of readdirSync(p).sort()) {
        if (b.startsWith('.')) continue;
        const q = join(p, b);
        if (statSync(q).isFile() && BILD.test(b)) dazu(q, `vorschau/${b}` === katalog ? `${basis}.vorschau${extname(b)}` : `${basis}.vorschau-${b.slice(0, -extname(b).length)}${extname(b)}`);
        else if (statSync(q).isDirectory()) ordnerDazu(q, `vorschau/${b}`); else dazu(q, `vorschau/${b}`, true);
      }
    } else if (s.isDirectory()) ordnerDazu(p, n);
    else if (s.isFile()) dazu(p, n, !genannt.has(n));
  }
  dazu(skript, `${a.id}.asset.js`, true);
  const text = (x) => (typeof x === 'string' && x.trim() ? x.trim() : undefined);
  const neu = {
    name: text(a.name) ?? a.id, art: text(a.art), unter: text(a.unter), kurz: text(a.kurz), beschreibung: text(a.beschreibung),
    masse: Array.isArray(a.masse) ? a.masse : [], marken: (Array.isArray(a.marken) ? a.marken : []).map(({ anker, text: t, seite }) => ({ anker, text: t, ...(seite ? { seite } : {}) })),
    buehne: a.buehne ?? {}, fassungen: fassungen.map((f) => ({ id: f.id, name: text(f.name) ?? f.id, datei: f.glb, ...(f.farbe ? { farbe: f.farbe } : {}) })),
    ...(blend ? { blend } : {}), ...(clip ? { clip } : {}), beiwerk, verwendet: [], ...(a.privat === true ? { privat: true } : {}),
    herkunft: `Kopie aus der Modellsammlung (Bauteil „${a.id}“) vom ${heute}. Die Bedienung (Code) gibt es nur dort, ${a.id}.asset.js liegt als Beiwerk bei.`,
  };
  return { id: a.id, art: a.art, basis, schritte, eintrag: neu, bytes: schritte.reduce((s, x) => s + statSync(x.von).size, 0) };
}

// Eine Datei als eigene Kopie (APFS: Klon), Zeitstempel wie die Quelle
function kopiere(von, nach) {
  mkdirSync(dirname(nach), { recursive: true });
  dateiKopieren(von, nach);
  const s = statSync(von); utimesSync(nach, s.atime, s.mtime);
}
// In den Papierkorb (nie endgültig löschen), auch über Laufwerksgrenzen
function wegLegen(von, nach) {
  if (existsSync(nach)) throw new Error(`Im Papierkorb liegt schon ${nach}: nichts ersetzt`);
  mkdirSync(dirname(nach), { recursive: true });
  try { renameSync(von, nach); } catch (e) {
    if (e.code !== 'EXDEV') throw e;
    const kopie = (a, b) => { if (statSync(a).isDirectory()) { mkdirSync(b, { recursive: true }); for (const n of readdirSync(a)) kopie(join(a, n), join(b, n)); } else kopiere(a, b); };
    kopie(von, nach); rmSync(von, { recursive: true, force: true });
  }
}

export async function uebernehmen({ von, arten = ELEKTRO, nur = null, auffrischen = false, probe = false } = {}) {
  if (!von) throw new Error('--von fehlt: der Ordner der Modellsammlung');
  von = resolve(String(von).replace(/^~(?=$|[\\/])/, homedir()));
  const wurzel = assetWurzel('e').pfad, liste = await quelleLesen(von), aus = [], unlesbar = liste.filter((q) => q.fehler), gesehen = new Set();
  // Mit --nur zählen nur die genannten Kennungen: Unlesbare Einträge nennt dann der Grund bei einer Kennung, die fehlt
  if (!nur) for (const q of unlesbar) aus.push({ datei: q.datei, status: 'fehler', grund: q.fehler });
  for (const q of liste.filter((x) => !x.fehler)) {
    const a = q.eintrag; if (nur && !nur.includes(a.id)) continue;
    if (!arten.includes(a.art)) { if (nur) aus.push({ id: a.id, status: 'fehler', grund: `Art „${a.art}“ ist nicht dabei (--art ${arten.join(',')})` }); continue; }
    if (gesehen.has(a.id)) { aus.push({ id: a.id, datei: q.datei, status: 'fehler', grund: 'Kennung doppelt: nur der erste Eintrag zählt' }); continue; }
    gesehen.add(a.id);
    if (AUSGESCHLOSSEN.has(a.id)) { aus.push({ id: a.id, status: 'ausgeschlossen', grund: AUSGESCHLOSSEN.get(a.id) }); continue; }
    if (!ART.test(a.art ?? '')) { aus.push({ id: a.id, status: 'fehler', grund: `Art „${a.art}“ taugt nicht als Ordnername` }); continue; }
    const ziel = join(wurzel, a.art, a.id), zeile = { id: a.id, name: a.name, art: a.art, ziel: anzeigeOrt(ziel) };
    let p; try { p = planen(q, ziel); } catch (e) { aus.push({ ...zeile, status: 'fehler', grund: e.message }); continue; }
    Object.assign(zeile, { dateien: p.schritte.length + 1, bytes: p.bytes, fassungen: p.eintrag.fassungen.length });
    if (existsSync(ziel) && !auffrischen) { aus.push({ ...zeile, status: 'da', grund: 'liegt schon in Ohmwerk (mit --auffrischen neu holen, das alte kommt in den Papierkorb)' }); continue; }
    if (probe) { aus.push({ ...zeile, status: existsSync(ziel) ? 'würde aufgefrischt' : 'würde kopiert' }); continue; }
    const tmp = join(wurzel, a.art, `.${a.id}.uebernahme`);
    try {
      rmSync(tmp, { recursive: true, force: true });   // Rest eines abgebrochenen Laufs: nur eigene Teilkopie, die Quelle hat alles
      for (const s of p.schritte) kopiere(s.von, join(tmp, relative(ziel, s.nach)));
      writeFileSync(join(tmp, `${p.basis}.asset.json`), JSON.stringify(p.eintrag, null, 1) + '\n');
      let korb = null;
      if (existsSync(ziel)) { korb = join(papierkorb('ohmwerk-modelle', { belegt: [join(a.art, a.id)] }), a.art, a.id); wegLegen(ziel, korb); }
      renameSync(tmp, ziel);
      aus.push({ ...zeile, status: korb ? 'aufgefrischt' : 'kopiert', ...(korb ? { papierkorb: korb } : {}) });
    } catch (e) { rmSync(tmp, { recursive: true, force: true }); aus.push({ ...zeile, status: 'fehler', grund: e.message }); }
  }
  for (const id of (nur ?? []).filter((x) => !liste.some((q) => q.eintrag?.id === x))) aus.push({ id, status: 'fehler', grund: `nicht gefunden${unlesbar.length ? ` (unlesbar: ${unlesbar.map((q) => q.datei).join(', ')})` : ''}` });
  return { von, nach: anzeigeOrt(wurzel), arten, modelle: aus };
}

const mb = (b) => `${(b / 1048576).toFixed(1).replace('.', ',')} MB`;
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [befehl, ...rest] = process.argv.slice(2), opt = {};
  for (let i = 0; i < rest.length; i++) { const m = /^--([\w-]+)$/.exec(rest[i]); if (!m) continue; opt[m[1]] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; }
  if (befehl !== 'uebernehmen') {
    console.log('node werkzeuge/modelle.mjs uebernehmen --von <Ordner der Modellsammlung> [--art Elektronik,Anlagen] [--nur id,id] [--auffrischen] [--probe] [--json]');
    process.exit(befehl ? 1 : 0);
  }
  try {
    const r = await uebernehmen({ von: opt.von === true ? null : opt.von, arten: typeof opt.art === 'string' ? opt.art.split(',').map((x) => x.trim()).filter(Boolean) : ELEKTRO,
      nur: typeof opt.nur === 'string' ? opt.nur.split(',').map((x) => x.trim()).filter(Boolean) : null, auffrischen: opt.auffrischen === true, probe: opt.probe === true });
    if (opt.json) console.log(JSON.stringify(r, null, 1));
    else {
      for (const m of r.modelle) console.log(`${m.status.padEnd(18)} ${(m.id ?? m.datei).padEnd(22)} ${m.bytes ? mb(m.bytes).padStart(9) : ''.padStart(9)}  ${m.grund ?? m.ziel ?? ''}`);
      const k = r.modelle.filter((m) => ['kopiert', 'aufgefrischt', 'würde kopiert', 'würde aufgefrischt'].includes(m.status));
      console.log(`${k.length} von ${r.modelle.length} Modellen ${opt.probe ? 'würden übernommen' : 'übernommen'} nach ${r.nach} (${mb(k.reduce((s, m) => s + m.bytes, 0))}, ${k.reduce((s, m) => s + m.dateien, 0)} Dateien)`);
    }
    process.exit(r.modelle.some((m) => m.status === 'fehler') ? 1 : 0);
  } catch (e) { console.error(e.message); process.exit(1); }
}

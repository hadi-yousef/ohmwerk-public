// (engine.json → ordner.lernen, Vorgabe lernen/, Umlenken: ENGINE_LERNEN_ORDNER), nie in den Beispielen (beispiele/lernen: erfundene Beispiele bleiben
// unverändert, ein Bau-Kurs entsteht als eigene Kursdatei lernen/kurse/<kurs>.json mit "art": "bau"), Videos liegen unter ausgabe/ der Engine.
// mit einem Kurstag. Kurse mit art 'bau' zeigt die App als Bautagebuch (public/ke/lernen.js): alle Schritte untereinander, je Schritt Stand, Befund,
// Bilder aus der Notiz und Videos, oben „Jetzt“, unten der nächste Schritt. Dieses Werkzeug trägt das alles ein.
//   node werkzeuge/kurs-schritt.mjs <kurs> "<Titel des Schritts>" [--datum JJJJ-MM-TT] [--von HH:MM] [--bis HH:MM]   neuer Schritt, nummeriert fortlaufend
//   node werkzeuge/kurs-schritt.mjs <kurs> --zu <fach-id> [--datum …] [--von …] [--bis …]                           weiterer Tag zu einem vorhandenen Schritt
//   node werkzeuge/kurs-schritt.mjs <kurs> setzen <fach-id> [--stand erledigt|wartet|laeuft|keiner] [--stand-text "…"] [--befund "…"]
//        [--video ausgabe/….mp4 [--video-titel "…"] [--poster anhaenge/<kurs>/….jpg]] [--videos-leeren]   Stand, Befund (1–2 Sätze) und Videos eines Schritts
//   node werkzeuge/kurs-schritt.mjs <kurs> kurs [--jetzt "…" [--jetzt-schritt <fach-id>] [--jetzt-titel "…"]] [--ohne-jetzt]
//        [--naechster "Titel" [--naechster-text "…"]] [--ohne-naechster]                                    „Jetzt“ oben und der geplante nächste Schritt unten
// Ohne --datum/--von/--bis gilt heute und die Uhrzeit jetzt (von = bis = jetzt, bei neuem Schritt ab Ende des vorigen, falls am selben Tag).
// Ein neuer Schritt nimmt den geplanten nächsten Schritt weg (neu setzen mit „kurs --naechster“). Videos bleiben in ausgabe/ (nicht im Git), die App spielt
// sie über /datei/. Danach die Notiz: node werkzeuge/lernen.mjs notiz ersetzen <kurs> <datum> <fach-id> -   (Ablauf: LIESMICH.md, „Bau-Kurse fortführen“)
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ende } from './beenden.mjs';
import { WURZEL as BASE } from './stand.mjs';
import { eigenOrdner, heute } from './lernen.mjs';

const EDU = eigenOrdner();
const STAENDE = ['erledigt', 'wartet', 'laeuft'], SCHALTER = new Set(['videos-leeren', 'ohne-jetzt', 'ohne-naechster']);
const fehler = (t) => { console.error('✗ ' + t); ende(1); };
const args = process.argv.slice(2), opt = {}, pos = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) { pos.push(a); continue; }
  const n = a.slice(2);
  if (SCHALTER.has(n)) { opt[n] = true; continue; }
  if (i + 1 >= args.length) fehler(`${a} braucht einen Wert`);
  const w = args[++i];
  if (n === 'video') (opt.video ??= []).push({ pfad: w });
  else if (n === 'video-titel' || n === 'poster') { const v = opt.video?.at(-1); if (!v) fehler(`${a} gehört hinter --video`); v[n === 'poster' ? 'poster' : 'titel'] = w; }
  else opt[n] = w;
}
const [kurs, titel] = pos;
const schreiben = (datei, o) => { mkdirSync(dirname(datei), { recursive: true }); const tmp = datei + '.neu'; writeFileSync(tmp, JSON.stringify(o, null, 1) + '\n'); renameSync(tmp, datei); };
const slug = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

if (!kurs || (!titel && !opt.zu)) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((z) => z.startsWith('//')).join('\n')); ende(1); }
const datei = join(EDU, 'kurse', `${kurs.replace(/[^\w-]/g, '')}.json`);
// Beispiele wie in lernen.mjs: ENGINE_BEISPIELE_ORDNER (Tests einer neuen Engine: tests/beispiele/), sonst beispiele/
const BEISPIELE = process.env.ENGINE_BEISPIELE_ORDNER || join(BASE, 'beispiele');
if (!existsSync(datei)) fehler(existsSync(join(BEISPIELE, 'lernen', 'kurse', `${kurs.replace(/[^\w-]/g, '')}.json`)) ? `Kurs „${kurs}“ ist ein erfundenes Beispiel und bleibt unverändert. Den Kurs als eigene Datei in ${join(EDU, 'kurse')} anlegen (mit "art": "bau").` : `Kurs „${kurs}“ gibt es nicht (${join(EDU, 'kurse')})`);
const k = JSON.parse(readFileSync(datei, 'utf8'));
const schritt = (id) => k.faecher.find((f) => f.id === id) ?? fehler(`Schritt „${id}“ gibt es nicht. Vorhanden: ${k.faecher.map((f) => f.id).join(', ')}`);
k.art = 'bau';

if (titel === 'setzen') {   // Stand, Befund und Videos eines Schritts
  const f = schritt(pos[2] ?? fehler('setzen <fach-id> fehlt'));
  if (opt.stand !== undefined) { if (opt.stand === 'keiner') { delete f.stand; delete f.standText; } else if (STAENDE.includes(opt.stand)) f.stand = opt.stand; else fehler(`--stand ${opt.stand}: erlaubt sind ${STAENDE.join(', ')} oder keiner`); }
  for (const [o, feld] of [['stand-text', 'standText'], ['befund', 'befund']]) if (opt[o] !== undefined) { if (opt[o].trim()) f[feld] = opt[o].trim(); else delete f[feld]; }
  if (opt['videos-leeren']) delete f.videos;
  for (const v of opt.video ?? []) {
    if (!/^ausgabe\/[^\s]+\.(mp4|m4v|mov|webm)$/i.test(v.pfad) || v.pfad.split('/').includes('..')) fehler(`--video ${v.pfad}: ein Video unter ausgabe/ (mp4, m4v, mov, webm)`);
    if (!existsSync(join(BASE, v.pfad))) fehler(`--video ${v.pfad} gibt es nicht`);
    if (v.poster !== undefined && (!new RegExp(`^anhaenge/${k.id}/[^/\\s]+\\.(jpe?g|png)$`, 'i').test(v.poster) || !existsSync(join(EDU, 'notizen', v.poster)))) fehler(`--poster ${v.poster}: ein Bild unter anhaenge/${k.id}/, das es gibt`);
    const neu = { pfad: v.pfad, titel: v.titel?.trim() || 'Video', ...(v.poster ? { poster: v.poster } : {}) };
    f.videos = [...(f.videos ?? []).filter((x) => x.pfad !== v.pfad), neu];
  }
  schreiben(datei, k);
  console.log(`✓ ${f.titel}: ${[f.stand ? `Stand ${f.stand}${f.standText ? ` („${f.standText}“)` : ''}` : 'ohne Stand', f.befund ? 'Befund' : 'ohne Befund', `${f.videos?.length ?? 0} Video(s)`].join(' · ')}`);
  ende(0);
}
if (titel === 'kurs') {   // „Jetzt“ oben und der geplante nächste Schritt unten
  if (opt['ohne-jetzt']) delete k.jetzt;
  if (opt.jetzt !== undefined) {
    if (opt['jetzt-schritt'] !== undefined) schritt(opt['jetzt-schritt']);
    k.jetzt = { text: opt.jetzt.trim(), ...(opt['jetzt-schritt'] ? { schritt: opt['jetzt-schritt'] } : {}), ...(opt['jetzt-titel'] ? { titel: opt['jetzt-titel'].trim() } : {}) };
  }
  if (opt['ohne-naechster']) delete k.naechster;
  if (opt.naechster !== undefined) k.naechster = { titel: opt.naechster.trim(), ...(opt['naechster-text'] ? { text: opt['naechster-text'].trim() } : {}) };
  schreiben(datei, k);
  console.log(`✓ ${k.titel}: ${k.jetzt ? `Jetzt „${k.jetzt.text}“` : 'ohne Jetzt'} · ${k.naechster ? `nächster Schritt „${k.naechster.titel}“` : 'ohne nächsten Schritt'}`);
  ende(0);
}

const jetzt = new Date(), pad = (n) => String(n).padStart(2, '0');
const datum = opt.datum ?? heute(jetzt), uhr = `${pad(jetzt.getHours())}:${pad(jetzt.getMinutes())}`;   // Ortsdatum und Ortszeit
if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) fehler('--datum als JJJJ-MM-TT');
const letzterBis = [...k.termine].filter((t) => t.datum === datum).map((t) => t.bis).sort().at(-1);
const von = opt.von ?? letzterBis ?? uhr, bis = opt.bis ?? (uhr > von ? uhr : von);
for (const z of [von, bis]) if (!/^\d{2}:\d{2}$/.test(z)) fehler('Uhrzeit als HH:MM');

let fach, weg = null;
if (opt.zu) fach = schritt(opt.zu);
else {
  const nr = k.faecher.reduce((m, f) => Math.max(m, Number(f.id.match(/^s(\d+)-/)?.[1] ?? -1)), -1) + 1;
  fach = { id: `s${nr}-${slug(titel)}`, titel: `${nr} · ${titel}`, lernpfad: `${k.id}-s${nr}` };
  k.faecher.push(fach);
  const pfad = join(EDU, 'lernpfade', `${fach.lernpfad}.json`);
  if (!existsSync(pfad)) schreiben(pfad, { id: fach.lernpfad, titel: fach.titel, kurs: k.id, fach: fach.id, bibliothek: '', format: {}, verboteneWoerter: [], schritte: [] });
  if (k.naechster) { weg = k.naechster.titel; delete k.naechster; }
}
if (k.termine.some((t) => t.datum === datum && t.fach === fach.id)) fehler(`„${fach.titel}“ hat am ${datum} schon einen Kurstag (eine Notiz je Tag und Schritt). Den Text mit notiz.mjs anhängen.`);
k.termine.push({ datum, von, bis, gegenstand: fach.titel, fach: fach.id, teil: null, trainer: null, raum: k.ort || '' });
k.termine.sort((a, b) => a.datum.localeCompare(b.datum) || a.von.localeCompare(b.von));   // stabil: gleiche Zeit bleibt in Eingabereihenfolge
schreiben(datei, k);
console.log(`✓ ${fach.titel} · ${datum} ${von}–${bis}\n  Notiz schreiben: node werkzeuge/lernen.mjs notiz ersetzen ${k.id} ${datum} ${fach.id} -   (Text über die Standardeingabe)\n  Bilder nach ${join(EDU, 'notizen', 'anhaenge', k.id)}/ und in der Notiz als ![Titel](anhaenge/${k.id}/<datei>.jpg)\n  Stand und Befund: node werkzeuge/kurs-schritt.mjs ${k.id} setzen ${fach.id} --stand … --befund "…"`
  + (weg ? `\n  Geplanter nächster Schritt „${weg}“ entfernt; neu setzen: node werkzeuge/kurs-schritt.mjs ${k.id} kurs --naechster "…"` : ''));
ende(0);

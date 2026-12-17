#!/usr/bin/env node
// Mac-Paket einer Engine (Baustein E-023 der Bürohengst Engine; allgemein in der Vorlage): eine App für andere Leute,
// die sie ohne Warnung öffnen. Engine (committeter Stand aus Git, werkzeuge/paket-quelle.mjs) und offizielles Node im Bundle, die Hülle findet beides
// dort (app/Sources/Engine/main.swift: eingebaut), Daten unter ~/Library/Application Support/<Name> (ENGINE_DATEN), nie ein fremder Server auf dem Port.
// Signiert mit „Developer ID Application“ und Hardened Runtime (Node mit app/berechtigungen.plist), notarisiert über das Schlüsselbund-Profil
// engine-notar (ENGINE_NOTAR_PROFIL), geheftet. Name, Kennung und Version aus engine.json (werkzeuge/paket-namen.mjs).
//   node werkzeuge/mac-paket.mjs --node <node-v…-darwin-arm64.tar.gz> --shasums <SHASUMS256.txt> [--ohne-notar] [--ohne-signatur] [--quelle <ordner>]
// Ergebnis: ausgabe/pakete/mac/<Ordner>-<Version>-mac.zip mit .sha256 und paket.json (Größen und Prüfsummen gemessen).
// Rückgabe: 0 fertig, 1 Fehler, 2 Voraussetzung fehlt (Zertifikat, Notar-Profil, Node, Version) – die Fabrik zeigt dann „wartet“ statt „rot“.
// Keine Schlüssel, Passwörter, Team-Kennungen oder Namen in Code, Git oder paket.json: Identität und Profil liest es zur Laufzeit aus dem Schlüsselbund.
// Für Prüfungen ohne Apple: ENGINE_PAKET_WERKZEUGE=<ordner> nimmt security, codesign, xcrun, spctl, swift, sips, iconutil zuerst von dort.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { N as ANREDE } from './nutzer.mjs';   // Anrede aus engine.json → nutzer
import { WURZEL } from './stand.mjs';
import { paketNamen } from './paket-namen.mjs';
import { quelleAusGit } from './paket-quelle.mjs';
import { ende } from './beenden.mjs';

const arg = (n, w = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : w; }, hat = (n) => process.argv.includes(`--${n}`);
const ENGINE = JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')), N = paketNamen(ENGINE);
const NODE = arg('node'), SHASUMS = arg('shasums'), OHNE_NOTAR = hat('ohne-notar') || hat('ohne-signatur'), OHNE_SIGNATUR = hat('ohne-signatur');
// Lokale Werkstatt-Installation. Die bisherige Kennung erhält WebKit-Daten und die Zuordnung im Dock.
if (hat('intern')) {
  if (!OHNE_SIGNATUR) throw new Error('--intern nur für lokale Ad-hoc-Pakete');
  N.kennung = (ENGINE.app?.vorsilbe ?? 'local.engine') + '.' + N.ordner.toLowerCase();
}
const PROFIL = process.env.ENGINE_NOTAR_PROFIL || 'engine-notar', ZIEL = arg('ziel', join(WURZEL, 'ausgabe', 'pakete', 'mac'));
const WZ = process.env.ENGINE_PAKET_WERKZEUGE;
const prog = (p) => (WZ && existsSync(join(WZ, p)) ? join(WZ, p) : p);
const T = mkdtempSync(join(tmpdir(), 'mac-paket-'));
// Name und Team-Kennung des Zertifikats nie ausgeben: Scheiterte codesign, schrieb lauf() den ganzen Befehl nach stderr, samt
// „Developer ID Application: <Name> (<Team-Kennung>)“. Jede Fehlerausgabe geht darum durch verdeckt(): die gelesene Identität und jede Zeichenfolge dieser Form.
let IDENTITAET = '';
const verdeckt = (t) => (IDENTITAET ? String(t).split(IDENTITAET).join('Developer ID Application') : String(t)).replace(/Developer ID (Application|Installer): [^"\n]*?\([A-Z0-9]{6,12}\)/g, 'Developer ID $1');
const stopp = (t, code = 1) => { console.error(`\n✗ ${verdeckt(t)}${code === 1 ? `\nOrdner zum Nachsehen: ${T}` : ''}`); if (code !== 1) rmSync(T, { recursive: true, force: true }); ende(code); };
const lauf = (cmd, a, o = {}) => { const r = spawnSync(prog(cmd), a, { encoding: 'utf8', maxBuffer: 1 << 28, ...o }); if (r.status !== 0 && !o.darfScheitern) stopp(`${cmd} ${a.join(' ')}\n${(r.stdout ?? '') + (r.stderr ?? '') + (r.error?.message ?? '')}`.slice(0, 4000)); return r; };
const schritt = (t) => console.log(`\n── ${t}`);
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

if (process.platform !== 'darwin' && !WZ) stopp('Mac-Paket nur am Mac', 2);
if (!N.version) stopp('engine.json ohne "version" (z. B. "0.1.0"): ohne Version gibt es kein Paket', 2);
if (!NODE || !existsSync(NODE)) stopp('--node <node-v…-darwin-arm64.tar.gz> fehlt (offizielles Archiv von nodejs.org)', 2);
if (!SHASUMS || !existsSync(SHASUMS)) stopp('--shasums <SHASUMS256.txt> fehlt (von derselben Seite wie das Archiv, zum Prüfen)', 2);
{ // Node gegen die Prüfsummen des Herstellers
  const soll = readFileSync(SHASUMS, 'utf8').split('\n').map((z) => z.trim().split(/\s+/)).find(([, f]) => f === basename(NODE))?.[0];
  if (!soll) stopp(`${basename(NODE)} steht nicht in ${basename(SHASUMS)}`, 2);
  if (sha(NODE) !== soll) stopp(`SHA-256 von ${basename(NODE)} stimmt nicht mit ${basename(SHASUMS)} überein`);
}

schritt('1. Identität (aus dem Schlüsselbund)');
let ID = '-';
if (!OHNE_SIGNATUR) {
  const ids = lauf('security', ['find-identity', '-v', '-p', 'codesigning']).stdout;
  ID = (/"(Developer ID Application: [^"]+)"/.exec(ids) ?? [])[1];
  IDENTITAET = ID ?? '';
  if (!ID) stopp(`keine „Developer ID Application“ im Schlüsselbund: das Zertifikat legt ${ANREDE.wer} an (wartet auf das Zertifikat)`, 2);
  console.log('  Developer ID Application gefunden');   // Name und Team-Kennung bleiben im Schlüsselbund, nicht im Protokoll
  if (!OHNE_NOTAR && lauf('xcrun', ['notarytool', 'history', '--keychain-profile', PROFIL], { darfScheitern: true }).status !== 0) stopp(`Schlüsselbund-Profil „${PROFIL}“ für die Notarisierung fehlt oder gilt nicht (xcrun notarytool store-credentials, tippt ${ANREDE.wer} selbst)`, 2);
} else console.log('  ohne Signatur (nur zur Probe, nicht zum Weitergeben)');

schritt('2. Engine und Node');
const E = join(T, 'engine');
let commit = null;
if (arg('quelle')) cpSync(arg('quelle'), E, { recursive: true }); else ({ commit } = quelleAusGit(WURZEL, E));
if (!existsSync(join(E, 'server.mjs'))) stopp('Quelle ohne server.mjs');
// Was nicht in Git steht, die Engine aber zum Laufen braucht (engine.json → paket.dazu, Ohmwerk): gebaute Programme (Rechenkerne in Rust)
// und die geprüften 3D-Modelle aus den eigenen Assets (bauteile/modelle.json, Fassungen mit Einbau oder für Teile neben dem Träger) als Beispiel-Assets der Engine.
// Programme (paket.programme) sind Mach-O-Dateien: Sie werden unten wie Node signiert und in der Prüfung der Programme zugelassen.
const PROGRAMME = [];
// Gebaute Programme passen nur zur Quelle aus Git, wenn sie aus demselben Stand frisch gebaut sind (paket.vorher). Anlass 16.12.2026: Ein Paket nahm
// kern/target/release vom 12.12. ohne den Befehl „simulieren“, obwohl Git ihn hatte. Offene Änderungen in den Quellordnern stoppen, sonst passte das
// Programm zu keinem Commit.
{
  const V = ENGINE.paket?.vorher;
  if (V?.befehl?.length && !WZ) {
    const offen = (V.quellen ?? []).map((q) => lauf('git', ['-C', WURZEL, 'status', '--porcelain', '--', String(q)]).stdout.trim()).filter(Boolean);
    if (offen.length) stopp(`Offene Änderungen in ${V.quellen.join(', ')}: Das gebaute Programm passte nicht zur Quelle aus Git. Erst committen.\n${offen.join('\n')}`, 2);
    lauf(V.befehl[0] === 'node' ? process.execPath : V.befehl[0], V.befehl.slice(1), { cwd: WURZEL });
    console.log(`  ${V.befehl.join(' ')}: aus ${V.quellen?.join(', ') ?? 'der Quelle'} frisch gebaut`);
  }
}
for (const d of ENGINE.paket?.dazu ?? []) {
  if (d?.modelle) {
    let m; try { m = JSON.parse(readFileSync(join(WURZEL, 'bauteile', 'modelle.json'), 'utf8')); } catch { stopp('paket.dazu modelle: bauteile/modelle.json fehlt'); }
    // Eigene Modelle (wurzel „ohmwerk“) stehen im Git unter bauteile/modelle/ und sind mit der Quelle schon im Paket: nur nachsehen
    const eigene = (m.modelle ?? []).filter((x) => x.status === 'geprüft' && x.wurzel === 'ohmwerk').flatMap((x) => (x.fassungen ?? []).filter((f) => (f.einbau || f.frei) && f.glb).map((f) => f.glb));
    for (const g of eigene) if (g.includes('..') || !existsSync(join(E, 'bauteile', 'modelle', g))) stopp(`Eigenes Modell fehlt in Git: bauteile/modelle/${g} (erst bauen und committen)`);
    if (eigene.length) console.log(`  ${eigene.length} eigene Modelle aus bauteile/modelle`);
    const glbs = new Set((m.modelle ?? []).filter((x) => x.status === 'geprüft' && x.wurzel !== 'ohmwerk').flatMap((x) => (x.fassungen ?? []).filter((f) => (f.einbau || f.frei) && f.glb).map((f) => f.glb)));
    const quelle = join(WURZEL, 'assets'), ziel = join(E, 'beispiele', 'assets');
    if (WZ && !existsSync(quelle)) { console.log('  (Prüfung) keine Assets, Modelle übersprungen'); continue; }
    let kopiert = 0;
    for (const g of glbs) {
      if (g.includes('..')) stopp(`Modellpfad ungültig: ${g}`);
      if (existsSync(join(E, 'bauteile', 'modelle', g))) continue;
      if (!existsSync(join(quelle, g))) stopp(`Modell fehlt in den Assets: ${g} (erst modelle_uebernehmen)`);
      mkdirSync(join(ziel, g, '..'), { recursive: true }); cpSync(join(quelle, g), join(ziel, g)); kopiert++;
    }
    console.log(`  ${kopiert} geprüfte Modelle als Beispiel-Assets${kopiert < glbs.size ? ` (${glbs.size - kopiert} schon unter bauteile/modelle)` : ''}`);
    continue;
  }
  const von = String(d?.von ?? ''), nach = String(d?.nach ?? von);
  if (!von || von.includes('..') || nach.includes('..')) stopp(`paket.dazu: ungültiger Eintrag ${JSON.stringify(d)}`);
  // Prüfungen mit Ersatz-Werkzeugen (ENGINE_PAKET_WERKZEUGE) laufen in einer Kopie ohne Bau-Reste: dort nur melden, sonst fehlt dem Paket der Rechenkern
  if (!existsSync(join(WURZEL, von))) { if (WZ) { console.log(`  (Prüfung) paket.dazu: ${von} fehlt, übersprungen`); continue; } stopp(`paket.dazu: ${von} fehlt (erst bauen, etwa node werkzeuge/kern.mjs bauen)`, 2); }
  mkdirSync(join(E, nach, '..'), { recursive: true }); cpSync(join(WURZEL, von), join(E, nach));
  if (d.programm) PROGRAMME.push(`Contents/Resources/engine/${nach}`);
}
lauf('tar', ['-xzf', NODE, '-C', T]);
const nodeOrdner = join(T, basename(NODE).replace(/\.tar\.(gz|xz)$/, '')), nodeBin = join(nodeOrdner, 'bin', 'node');
if (!existsSync(nodeBin)) stopp(`bin/node nicht im Archiv ${basename(NODE)}`);
const nodeVersion = lauf(nodeBin, ['--version']).stdout.trim();
console.log(`  Engine ${commit ? `aus Git ${commit.slice(0, 12)}` : `aus ${arg('quelle')}`}, Node ${nodeVersion || '(ohne Versionsangabe)'}`);

schritt('3. Hülle bauen');
const appQuelle = join(WURZEL, 'app');
lauf('swift', ['build', '-c', 'release', '--product', 'Engine'], { cwd: appQuelle, timeout: 900e3 });
const huelle = join(lauf('swift', ['build', '-c', 'release', '--show-bin-path'], { cwd: appQuelle }).stdout.trim(), 'Engine');
const APP = join(T, `${N.name}.app`), C = join(APP, 'Contents');
mkdirSync(join(C, 'MacOS'), { recursive: true }); mkdirSync(join(C, 'Resources', 'node', 'bin'), { recursive: true });
cpSync(huelle, join(C, 'MacOS', 'Engine'));
cpSync(nodeBin, join(C, 'Resources', 'node', 'bin', 'node'));
if (existsSync(join(nodeOrdner, 'LICENSE'))) cpSync(join(nodeOrdner, 'LICENSE'), join(C, 'Resources', 'node', 'LICENSE'));
cpSync(E, join(C, 'Resources', 'engine'), { recursive: true });
let symbol = '';
if (existsSync(join(appQuelle, 'icon.swift'))) {   // Symbol aus app/icon.swift wie app/bauen.sh
  const set = join(T, 'AppIcon.iconset'); mkdirSync(set); lauf('swift', [join(appQuelle, 'icon.swift'), join(T, 'icon-1024.png')], { timeout: 300e3 });
  for (const s of [16, 32, 128, 256, 512]) { lauf('sips', ['-z', String(s), String(s), join(T, 'icon-1024.png'), '--out', join(set, `icon_${s}x${s}.png`)]); lauf('sips', ['-z', String(2 * s), String(2 * s), join(T, 'icon-1024.png'), '--out', join(set, `icon_${s}x${s}@2x.png`)]); }
  lauf('iconutil', ['-c', 'icns', set, '-o', join(C, 'Resources', 'AppIcon.icns')]);
  symbol = '\n  <key>CFBundleIconFile</key><string>AppIcon</string>';
}
const xml = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
writeFileSync(join(C, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>${xml(N.name)}</string>
  <key>CFBundleDisplayName</key><string>${xml(N.name)}</string>
  <key>CFBundleIdentifier</key><string>${xml(N.kennung)}</string>
  <key>CFBundleExecutable</key><string>Engine</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${xml(N.version)}</string>
  <key>CFBundleVersion</key><string>${xml(N.version)}</string>${symbol}
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSArchitecturePriority</key><array><string>arm64</string></array>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
`);
// Programme im Bundle: genau Hülle und Node (alles andere müsste einzeln signiert werden und fiele bei der Notarisierung durch)
const macho = [];
(function gehe(d) { for (const n of readdirSync(d)) { const p = join(d, n), s = statSync(p); if (s.isDirectory()) gehe(p); else if (s.size > 4) { const k = readFileSync(p).subarray(0, 4).toString('hex'); if (['cffaedfe', 'cafebabe', 'feedfacf', 'bebafeca'].includes(k)) macho.push(p.slice(APP.length + 1)); } } })(APP);
if (macho.sort().join(',') !== ['Contents/MacOS/Engine', 'Contents/Resources/node/bin/node', ...PROGRAMME].sort().join(',')) stopp(`unerwartete Programme im Bundle: ${macho.join(', ')}`);

schritt(`4. Signieren${OHNE_SIGNATUR ? ' (ad hoc)' : ' (Hardened Runtime, Zeitstempel)'}`);
const recht = join(WURZEL, 'app', 'berechtigungen.plist');
if (!existsSync(recht)) stopp('app/berechtigungen.plist fehlt (Berechtigungen für Node: JIT)');
if (OHNE_SIGNATUR) lauf('codesign', ['--force', '--deep', '--sign', '-', APP]);
else {
  lauf('codesign', ['--force', '--options', 'runtime', '--timestamp', '--entitlements', recht, '--sign', ID, join(C, 'Resources', 'node', 'bin', 'node')]);
  for (const p of PROGRAMME) lauf('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', ID, join(APP, p)]);
  lauf('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', ID, APP]);
}
lauf('codesign', ['--verify', '--deep', '--strict', '--verbose=2', APP]);
console.log('  ✓ codesign --verify --deep --strict');

const ergebnis = { name: N.name, kennung: N.kennung, version: N.version, gebaut: new Date().toISOString(), node: nodeVersion, commit, signiert: !OHNE_SIGNATUR, notarisiert: false, geheftet: false };
if (!OHNE_NOTAR) {
  schritt('5. Notarisieren und heften');
  const zipNotar = join(T, 'notar.zip');
  lauf('ditto', ['-c', '-k', '--keepParent', APP, zipNotar]);
  // Erste Einreichungen brauchen bei Apple lange (Bürohengst, 16.11.2026: über 30 min „In Progress“): einreichen, dann bis 3 h warten
  const n = lauf('xcrun', ['notarytool', 'submit', zipNotar, '--keychain-profile', PROFIL], { timeout: 900e3 });
  const id = (/id: ([0-9a-f-]{36})/.exec(n.stdout) ?? [])[1]; if (!id) stopp(`keine Einreichungs-Kennung:\n${n.stdout}`);
  console.log(`  eingereicht: ${id}`);
  lauf('xcrun', ['notarytool', 'wait', id, '--keychain-profile', PROFIL, '--timeout', '3h'], { timeout: 11000e3, darfScheitern: true });
  const status = (/status: (.+)/.exec(lauf('xcrun', ['notarytool', 'info', id, '--keychain-profile', PROFIL]).stdout) ?? [])[1]?.trim();
  console.log(`  Einreichung ${id}: ${status ?? '?'}`);
  if (status !== 'Accepted') { console.error(verdeckt(lauf('xcrun', ['notarytool', 'log', id, '--keychain-profile', PROFIL], { darfScheitern: true }).stdout.slice(0, 4000))); stopp('Notarisierung nicht angenommen'); }
  lauf('xcrun', ['stapler', 'staple', APP]); lauf('xcrun', ['stapler', 'validate', APP]);
  Object.assign(ergebnis, { notarisiert: true, einreichung: id, geheftet: true });
}
const sp = lauf('spctl', ['-a', '-vv', '-t', 'exec', APP], { darfScheitern: true });
ergebnis.spctl = `${sp.stderr ?? ''}${sp.stdout ?? ''}`.trim().split('\n').filter(Boolean).map((z) => z.replace(APP, `${N.name}.app`)).filter((z) => !/^origin=/.test(z));   // origin nennt den Namen im Zertifikat
console.log(`  spctl: ${ergebnis.spctl.join(' | ')}`);

schritt('6. Packen');
mkdirSync(ZIEL, { recursive: true });
const zip = join(ZIEL, `${N.ordner}-${N.version}-mac.zip`); rmSync(zip, { force: true });
lauf('ditto', ['-c', '-k', '--keepParent', '--sequesterRsrc', APP, zip]);
Object.assign(ergebnis, { zip: basename(zip), bytes: statSync(zip).size, sha256: sha(zip) });
writeFileSync(`${zip}.sha256`, `${ergebnis.sha256}  ${basename(zip)}\n`);
writeFileSync(join(ZIEL, 'paket.json'), `${JSON.stringify(ergebnis, null, 2)}\n`);
console.log(`  ${zip}\n  ${ergebnis.bytes} Bytes, SHA-256 ${ergebnis.sha256}`);
rmSync(T, { recursive: true, force: true });
console.log('\nFertig.');

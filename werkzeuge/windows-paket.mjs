#!/usr/bin/env node
// Bau-Satz für den Windows-Installer einer Engine (Baustein E-022 der Bürohengst Engine; allgemein in der Vorlage).
// Läuft am Mac und lädt nichts: Engine aus Git (committeter Stand, werkzeuge/paket-quelle.mjs), dazu windows/ mit den Namen aus engine.json
// (werkzeuge/paket-namen.mjs): huelle.cs und installer.iss mit eingesetzten Namen, paket-name.json für bauen.ps1 und probe.ps1, symbol.ico aus
// app/icon.swift (falls da), stand.txt mit dem Commit. Den Installer baut dann windows/bauen.ps1 am PC (Inno Setup 7, eigenes Node, WebView2-Hülle),
// die Probe macht windows/probe.ps1 dort in einem Test-Benutzerordner. Downloads stehen mit Größe und Prüfsumme in windows/werkzeuge.json.
//   node werkzeuge/windows-paket.mjs [--ziel <ordner>]
// Ergebnis: ausgabe/pakete/windows/<Ordner>-<Version>/ (Bau-Satz) und daneben <Ordner>-<Version>-bausatz.zip. Rückgabe 0, 1 Fehler, 2 ohne Version.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WURZEL } from './stand.mjs';
import { paketNamen } from './paket-namen.mjs';
import { quelleAusGit } from './paket-quelle.mjs';
import { ende } from './beenden.mjs';

// Platzhalter einsetzen. In C#-Zeichenketten und Inno-Texten stören nur " und \ (C#) bzw. { (Inno): die werden ersetzt.
export function einsetzen(text, n) {
  const sicher = (t) => String(t).replace(/["\\{}]/g, '');
  const v4 = `${String(n.version).split('.').map((x) => parseInt(x, 10) || 0).concat([0, 0, 0, 0]).slice(0, 4).join('.')}`;
  return text.replaceAll('@NAME@', sicher(n.name)).replaceAll('@ORDNER@', n.ordner).replaceAll('@APPID@', n.appId).replaceAll('@KURZ@', sicher(n.kurz || n.name)).replaceAll('@VERSION4@', v4);
}

// PNG in eine ICO-Datei packen (Windows Vista und neuer lesen PNG im ICO), ohne Fremdprogramm
export function icoAusPng(png, groesse = 256) {
  const kopf = Buffer.alloc(6 + 16); kopf.writeUInt16LE(0, 0); kopf.writeUInt16LE(1, 2); kopf.writeUInt16LE(1, 4);
  kopf.writeUInt8(groesse >= 256 ? 0 : groesse, 6); kopf.writeUInt8(groesse >= 256 ? 0 : groesse, 7); kopf.writeUInt16LE(1, 10); kopf.writeUInt16LE(32, 12);
  kopf.writeUInt32LE(png.length, 14); kopf.writeUInt32LE(22, 18);
  return Buffer.concat([kopf, png]);
}

export function bausatz(wurzel, ziel) {
  const e = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')), n = paketNamen(e);
  if (!n.version) { const x = new Error('engine.json ohne "version" (z. B. "0.1.0"): ohne Version gibt es kein Paket'); x.code = 2; throw x; }
  const ordner = join(ziel, `${n.ordner}-${n.version}`); rmSync(ordner, { recursive: true, force: true });
  const { commit } = quelleAusGit(wurzel, ordner);
  const W = join(ordner, 'windows'); mkdirSync(W, { recursive: true });
  for (const f of ['huelle.cs', 'installer.iss']) writeFileSync(join(W, f), einsetzen(readFileSync(join(wurzel, 'windows', f), 'utf8'), n));
  for (const f of ['bauen.ps1', 'probe.ps1', 'werkzeuge.json', 'start.mjs']) copyFileSync(join(wurzel, 'windows', f), join(W, f));
  writeFileSync(join(W, 'paket-name.json'), `${JSON.stringify({ name: n.name, ordner: n.ordner, appId: n.appId, version: n.version, kennung: n.kennung }, null, 2)}\n`);
  writeFileSync(join(W, 'stand.txt'), `${commit}\n`);
  // Symbol: aus app/icon.swift (am Mac mit swift gezeichnet), sonst ohne (Inno nimmt dann sein eigenes)
  let symbol = false;
  if (existsSync(join(wurzel, 'app', 'icon.swift')) && process.platform === 'darwin') {
    const t = mkdtempSync(join(tmpdir(), 'win-symbol-'));
    try {
      const a = spawnSync('swift', [join(wurzel, 'app', 'icon.swift'), join(t, 'gross.png')], { timeout: 300e3 });
      const b = a.status === 0 && spawnSync('sips', ['-z', '256', '256', join(t, 'gross.png'), '--out', join(t, '256.png')]);
      if (b && b.status === 0) { writeFileSync(join(W, 'symbol.ico'), icoAusPng(readFileSync(join(t, '256.png')))); symbol = true; }
    } finally { rmSync(t, { recursive: true, force: true }); }
  }
  if (!symbol) { let iss = readFileSync(join(W, 'installer.iss'), 'utf8'); iss = iss.replace(/^SetupIconFile=.*\n/m, ''); writeFileSync(join(W, 'installer.iss'), iss); }
  return { ordner, namen: n, commit, symbol };
}

// ZIP neben dem Bau-Satz (<Ordner>-<Version>-bausatz.zip); gibt den Pfad zurück, ohne ZIP-Programm null. Am Mac ohne Ressourcen, erweiterte Attribute
// und Quarantäne: Sonst legt ditto für jede Datei und jeden Ordner mit erweiterten Attributen (seit macOS 15 fast alle, etwa
// com.apple.provenance) einen ._-Eintrag an, und bauen.ps1 bricht am PC ab (gemessen am Bau-Satz von 0.3.0: 382 von 765 Einträgen, danach 0 von 383).
// Entscheidend ist --norsrc: Mit --noextattr allein schreibt ditto die ._-Einträge weiter (am Mac nachgestellt, 19.11.2026).
export function bausatzZip(ordner) {
  const zip = `${ordner}-bausatz.zip`; rmSync(zip, { force: true });
  const z = process.platform === 'darwin' ? spawnSync('ditto', ['-c', '-k', '--norsrc', '--noextattr', '--noqtn', '--keepParent', ordner, zip]) : spawnSync('zip', ['-qr', zip, '.'], { cwd: ordner });
  return z.status === 0 ? zip : null;
}

if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) {
  const i = process.argv.indexOf('--ziel'), ziel = i > 0 ? process.argv[i + 1] : join(WURZEL, 'ausgabe', 'pakete', 'windows');
  try {
    const b = bausatz(WURZEL, ziel), zip = bausatzZip(b.ordner);
    console.log(`✓ Bau-Satz für ${b.namen.name} ${b.namen.version} (Commit ${b.commit.slice(0, 12)}): ${b.ordner}${zip ? `\n  ${zip}` : ''}`);
    console.log(`  Am PC: powershell -NoProfile -ExecutionPolicy Bypass -File windows\\bauen.ps1 -Quelle <Bau-Satz> -Downloads <Ordner mit den Dateien aus windows\\werkzeuge.json> -Iscc <ISCC.exe> -Ziel <Temp-Ordner>`);
    console.log(`  Danach: windows\\probe.ps1 -Setup <${b.namen.ordner}-Setup-${b.namen.version}.exe> -Arbeit <neuer Temp-Ordner>`);
    if (!b.symbol) console.log('  ohne symbol.ico (kein app/icon.swift): der Installer nimmt das Standard-Symbol');
    ende(0);
  } catch (e) { if (e?.constructor?.name === 'Ende') throw e; console.error(`✗ ${e.message}`); ende(e.code === 2 ? 2 : 1); }
}

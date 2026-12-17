// Kennung der Mac-App (Lösung Bürohengst Engine f16fba6): app/bauen.sh macht sie aus dem Namen in engine.json.
// Umlaute fielen früher heraus (tr arbeitet mit Bytes). Geprüft wird der echte Block aus bauen.sh (zwischen „# Kennung: Anfang“ und „# Kennung: Ende“),
// mit LC_ALL=C und mit UTF-8. Eine neue Kennung ist für macOS eine neue App (Dock, WebKit-Daten, Schlüsselbund): Die Vorsilbe kommt aus engine.json →
// app.vorsilbe, sonst von der schon eingebauten App aus demselben Ordner, sonst local.engine. Einbauen mit anderer Kennung hält an (Ende 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const wurzel = join(import.meta.dirname, '..');
const quelle = readFileSync(join(wurzel, 'app', 'bauen.sh'), 'utf8');
const block = (/# Kennung: Anfang[^\n]*\n([\s\S]*?)# Kennung: Ende/.exec(quelle) ?? [])[1];
const ohneSh = process.platform === 'win32' && 'Mac-Hülle: app/bauen.sh läuft nur am Mac (unter Windows fehlt sh)';
const ohnePlist = process.platform !== 'darwin' && 'PlistBuddy gibt es nur am Mac';

// Block in einem Ordner mit engine.json und eigenem HOME ausführen; eingebaut: { kennung, ordner } legt ~/Applications/<Name>.app/Contents/Info.plist an
function lauf(name, { locale = 'C', engine = {}, eingebaut = null, einbauen = false, neu = false } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'kennung-')), app = join(d, 'engine', 'app'), heim = join(d, 'heim');
  try {
    mkdirSync(app, { recursive: true }); writeFileSync(join(d, 'engine', 'engine.json'), JSON.stringify({ name, ...engine }));
    if (eingebaut) {
      mkdirSync(join(heim, 'Applications', `${name}.app`, 'Contents'), { recursive: true });
      writeFileSync(join(heim, 'Applications', `${name}.app`, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${eingebaut.kennung}</string><key>EngineOrdner</key><string>${eingebaut.ordner ?? join(d, 'engine')}</string></dict></plist>\n`);
    }
    const r = spawnSync('sh', ['-c', `${block}\nprintf '%s' "$KENNUNG"`], { cwd: app, encoding: 'utf8',
      env: { ...process.env, NAME: name, LC_ALL: locale, HOME: heim, ORDNER: join(d, 'engine'), EINBAUEN: einbauen ? '1' : '0', NEUE_KENNUNG: neu ? '1' : '0' } });
    return { code: r.status, kennung: r.stdout, fehler: r.stderr };
  } finally { rmSync(d, { recursive: true, force: true }); }
}
const kennung = (name, o) => { const r = lauf(name, o); assert.equal(r.code, 0, r.fehler); return r.kennung; };

test('Kennung der App: Umlaute werden umgeschrieben, in der C-Locale und in UTF-8', { skip: ohneSh }, () => {
  assert.ok(block, 'bauen.sh hat den Block „# Kennung: Anfang“ … „# Kennung: Ende“');
  for (const locale of ['C', 'en_US.UTF-8']) {
    assert.equal(kennung('Muster Engine', { locale }), 'local.engine.musterengine', `Muster Engine (LC_ALL=${locale})`);
    assert.equal(kennung('Äpfel Öl Übung Straße', { locale }), 'local.engine.aepfeloeluebungstrasse', `Ä Ö Ü ß (LC_ALL=${locale})`);
  }
});

test('Kennung der App: Namen ohne Umlaut behalten den Teil hinter der Vorsilbe, wie er mit der alten Zeile (nur tr) war', { skip: ohneSh }, () => {
  const name = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).name;
  for (const locale of ['C', 'en_US.UTF-8']) {
    assert.equal(kennung('Probe Engine 2', { locale }), 'local.engine.probeengine2');
    // Mit Umlaut ändert F-089 die Kennung bewusst (prüft der Test oben), sonst wäre dieser Test in jeder Engine mit Umlaut im Namen rot (F-102)
    if (/[^\x00-\x7f]/.test(name)) continue;
    const alt = spawnSync('sh', ['-c', `echo "$NAME" | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9'`], { encoding: 'utf8', env: { ...process.env, NAME: name, LC_ALL: locale } }).stdout;
    assert.equal(kennung(name, { locale, engine: { app: { vorsilbe: 'org.beispiel' } } }), `org.beispiel.${alt}`, `Kennung von „${name}“ (LC_ALL=${locale})`);
  }
});

test('Kennung der App: Vorsilbe aus engine.json, sonst die der eingebauten App aus demselben Ordner, sonst local.engine; falsche Vorsilbe hält an', { skip: ohneSh || ohnePlist }, () => {
  assert.equal(kennung('Muster Engine', { engine: { app: { vorsilbe: 'org.beispiel-team' } } }), 'org.beispiel-team.musterengine');
  for (const falsch of ['Org.Beispiel', 'org..beispiel', 'org beispiel', 7]) assert.notEqual(lauf('Muster Engine', { engine: { app: { vorsilbe: falsch } } }).code, 0, `falsch: ${falsch}`);
  assert.equal(kennung('Muster Engine', { eingebaut: { kennung: 'org.alt.musterengine' } }), 'org.alt.musterengine', 'eingebaute App aus diesem Ordner behält ihre Kennung');
  assert.equal(kennung('Muster Engine', { eingebaut: { kennung: 'org.alt.musterengine', ordner: '/anderer/ordner' } }), 'local.engine.musterengine', 'App aus einem anderen Ordner zählt nicht');
  assert.equal(kennung('Muster Engine', { engine: { app: { vorsilbe: 'org.neu' } }, eingebaut: { kennung: 'org.alt.musterengine' } }), 'org.neu.musterengine', 'engine.json geht vor');
});

test('Kennung der App: Einbauen über eine App mit anderer Kennung hält an, außer mit --neue-kennung', { skip: ohneSh || ohnePlist }, () => {
  const anders = { eingebaut: { kennung: 'org.alt.musterengine', ordner: '/anderer/ordner' }, einbauen: true };
  const r = lauf('Muster Engine', anders);
  assert.equal(r.code, 3, 'hält an'); assert.match(r.fehler, /org\.alt\.musterengine.*local\.engine\.musterengine/s);
  assert.equal(lauf('Muster Engine', { ...anders, neu: true }).code, 0, 'bewusst neu');
  assert.equal(lauf('Muster Engine', { eingebaut: { kennung: 'org.alt.musterengine' }, einbauen: true }).code, 0, 'gleiche Kennung: geht');
  assert.equal(lauf('Muster Engine', { einbauen: true }).code, 0, 'nichts eingebaut: geht');
});
// Dass die Vorlage selbst (das Produkt) keine Vorsilbe einträgt, prüft der Baukasten (tests/nutzer-gleich.test.mjs dort)

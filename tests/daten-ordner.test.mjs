// Datenordner ENGINE_DATEN (Bausteine E-022 und E-023 der Bürohengst Engine): In einem Paket (Mac-App, Windows-Installer) liegt die
// Engine im Programmordner, der nicht beschreibbar sein muss (und am Mac signiert ist: jede neue Datei darin bricht die Signatur). Alles, was die Engine
// schreibt, muss darum unter ENGINE_DATEN landen. Geprüft an einer Kopie des Projekts: Server starten, Lager-Eintrag, Einstellungen und eine Wahlkarte
// anlegen; danach ist die Kopie Datei für Datei unverändert, und alles liegt unter ENGINE_DATEN. Rot-Probe: ohne DATEN in werkzeuge/stand.mjs (vorher
// schrieb die Engine nach ausgabe/ und lager/ im Programmordner). Dazu die Sperren des Dateiservers unter ausgabe/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { freierPort } from './freier-port.mjs';
import { projektKopie } from './projekt-kopie.mjs';
import { ordnerWeg, serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = import.meta.dirname, wurzel = join(hier, '..');
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const alle = (d) => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: true }).filter((n) => n.isFile()).map((n) => join(n.parentPath, n.name)) : []);
const abdruck = (d) => Object.fromEntries(alle(d).map((f) => [relative(d, f).split('\\').join('/'), createHash('sha256').update(readFileSync(f)).digest('hex')]));

test('ENGINE_DATEN: der Programmordner bleibt Datei für Datei gleich, alles Geschriebene liegt unter ENGINE_DATEN', { timeout: 90000 }, async () => {
  // echter Pfad: Befehle erkennen ihren Aufruf an process.argv[1] (/var → /private/var am Mac)
  const t = mkdtempSync(join(realpathSync(tmpdir()), 'daten-')), p = join(t, 'programm'), daten = join(t, 'daten');
  projektKopie(wurzel, p);
  // eigene Sperre der Engine für den Dateiserver (F-116): ausgabe/geheim/ ist gesperrt
  const ej = join(p, 'engine.json'); writeFileSync(ej, JSON.stringify({ ...JSON.parse(readFileSync(ej, 'utf8')), datei: { gesperrt: ['geheim'] } }, null, 2));
  const vorher = abdruck(p), port = await freierPort(), basis = `http://127.0.0.1:${port}`;
  // nur Lesendes außerhalb wird umgelenkt (Konten, Gespräche anderer Agenten); kein ENGINE_*_ORDNER für Daten, das soll ENGINE_DATEN allein tun
  const env = { ...process.env, PORT: String(port), ENGINE_DATEN: daten, CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), AGENT_MODEL: '',
    ENGINE_AGENTEN_WURZELN: join(t, 'claude'), ENGINE_KONTEN_HEIM: join(t, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(t, 't3.json'), ENGINE_NICHT_OEFFNEN: '1' };
  for (const k of Object.keys(env)) if (/^ENGINE_(AGENT|STAND|LAGER|ASSETS|LERNEN|NOTIZBUECHER|AUFBAU|FRAGEN|EINSTELLUNGEN|PAPIERKORB|AGENTEN_HAKEN)(_ORDNER)?$/.test(k) || k === 'AUFNAHMEN_ORDNER') delete env[k];
  delete env.ENGINE_CLAUDE_KONTO;
  const s = mitHuelle([join(p, 'server.mjs')], { cwd: p, env, stdio: 'ignore' });
  try {
    let da = false; for (let i = 0; i < 300 && !da; i++) { try { da = (await fetch(`${basis}/api/engine`, { headers: { connection: 'close' } })).ok; } catch { await warte(100); } }
    assert.ok(da, 'Server antwortet');
    const post = (pfad, k) => fetch(basis + pfad, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json', connection: 'close' }, body: JSON.stringify(k) });
    assert.equal((await post('/api/app/lager/neu', { titel: 'Probe im Datenordner' })).status, 200, 'Lager-Eintrag');
    assert.equal((await post('/api/app/einstellungen', { agent: { modell: 'sonnet' } })).status, 200, 'Einstellungen');
    const f = spawnSync(process.execPath, [join(p, 'werkzeuge', 'frage.mjs'), 'neu', 'Probe', '--frage', 'Geht es?', '--janein'], { cwd: p, env, encoding: 'utf8' });
    assert.equal(f.status, 0, f.stderr + f.stdout);
    const fr = await (await fetch(`${basis}/api/app/fragen`, { headers: { ...fenster(basis), connection: 'close' } })).json();
    assert.ok(fr.offen?.length >= 1, `Wahlkarte sichtbar: ${JSON.stringify(fr).slice(0, 300)}`);
    // Dateiserver (F-116): Einstellungen, Gespräche und was engine.json sperrt, gibt es nicht; Anhänge und Offenes schon
    mkdirSync(join(daten, 'ausgabe', 'geheim'), { recursive: true }); writeFileSync(join(daten, 'ausgabe', 'geheim', 'schluessel.txt'), 'x');
    mkdirSync(join(daten, 'ausgabe', 'agent', 'anhaenge'), { recursive: true }); writeFileSync(join(daten, 'ausgabe', 'agent', 'anhaenge', 'bild.png'), 'x');
    writeFileSync(join(daten, 'ausgabe', 'agent', 'g1.json'), '{}'); writeFileSync(join(daten, 'ausgabe', 'offen.txt'), 'x');
    const code = async (rel) => (await fetch(`${basis}/datei/ausgabe/${rel}`, { headers: { connection: 'close' } })).status;
    for (const rel of ['einstellungen.json', 'Einstellungen.JSON', 'geheim/schluessel.txt', 'geheim%2Fschluessel.txt', 'agent/g1.json', './geheim/schluessel.txt']) assert.equal(await code(rel), 404, `gesperrt: ${rel}`);
    for (const rel of ['offen.txt', 'agent/anhaenge/bild.png']) assert.equal(await code(rel), 200, `lesbar: ${rel}`);
    await warte(300);
  } finally { await serverBeenden(s); }
  const nachher = abdruck(p);
  const neu = Object.keys(nachher).filter((f) => !(f in vorher)), anders = Object.keys(vorher).filter((f) => nachher[f] !== vorher[f]);
  assert.deepEqual({ neu, anders }, { neu: [], anders: [] }, 'nichts im Programmordner geschrieben');
  const geschrieben = alle(daten).map((f) => relative(daten, f).split('\\').join('/'));
  assert.ok(geschrieben.some((f) => f.startsWith('lager/')), `Lager unter ENGINE_DATEN: ${geschrieben.join(', ')}`);
  assert.ok(geschrieben.includes('ausgabe/einstellungen.json'), 'Einstellungen unter ENGINE_DATEN');
  assert.ok(geschrieben.some((f) => f.startsWith('ausgabe/fragen/')), 'Wahlkarte unter ENGINE_DATEN');
  await ordnerWeg?.(t);
});

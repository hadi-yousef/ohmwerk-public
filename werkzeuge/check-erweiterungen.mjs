// Erweiterungen zur Pflichtprüfung. Die festen Startwerte und der Ordner tests bleiben Pflicht.
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

// Eigene Namen ohne ENGINE_ trägt jede Engine in engine.json → pflicht.probeNamen ein. Übergang bis zur nächsten Fassung der
// Vorlage: Diese vier Namen standen bis 0.1.0 fest hier und gehen noch ohne Eintrag, damit eine Engine, die sie nutzt, beim Nachziehen grün bleibt.
const uebergangNamen = new Set(['DRUCKER_ZUGANG', 'KAPPEN_ORDNER', 'PE_CE_ORDNER', 'STECKDOSE_EINSTELLUNG']);
// Namen, die der Probelauf nie umlenkt, auch nicht auf Wunsch einer Engine: System, Benutzerordner, Temp, Node, npm, Lader
const systemName = /^(PATH|PATHEXT|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|SYSTEMROOT|WINDIR|COMSPEC|TMPDIR|TEMP|TMP|SHELL|PWD|USER|USERNAME|LOGNAME|LANG)$|^(NODE|NPM|DYLD|LD|LC)_/;
const objekt = (wert) => wert !== null && typeof wert === 'object' && !Array.isArray(wert);

// Ein Pfad muss auf Mac und Windows innerhalb der Wurzel bleiben.
function relativ(pfad, feld) {
  if (typeof pfad !== 'string' || !pfad.split('/').every(teil =>
    /^[\p{L}\p{N}_. -]+$/u.test(teil) && !/[. ]$/.test(teil) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(teil)))
    throw Error(`${feld}: ungültiger relativer Pfad „${pfad}“`);
  return pfad;
}

// pflicht.probeNamen: zusätzliche erlaubte Namen ohne ENGINE_ (Großbuchstaben, Ziffern, _), nie ein fester Startwert und nie ein Name des Systems.
// Die Liste erlaubt nur; welcher Ordner es wird, steht weiter in pflicht.probeUmgebung.
function probeNamenLesen(namen, fest) {
  if (namen === undefined) return new Set();
  if (!Array.isArray(namen)) throw Error('pflicht.probeNamen muss eine Liste von Namen sein');
  for (const name of namen) {
    if (typeof name !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(name)) throw Error(`pflicht.probeNamen: ungültiger Name „${name}“ (nur A–Z, 0–9 und _, vorne ein Buchstabe)`);
    if (Object.hasOwn(fest, name) || systemName.test(name)) throw Error(`pflicht.probeNamen: „${name}“ ist ein fester Startwert oder ein Name des Systems`);
  }
  return new Set(namen);
}

export function probeUmgebung(tmp, port, wurzel, dazu = {}, namen) {
  // Ohne fünftes Argument (eigene Tests einer Engine von vor F-169): pflicht.probeNamen aus engine.json der Wurzel
  if (namen === undefined) { try { namen = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8')).pflicht?.probeNamen; } catch { /* ohne engine.json: keine eigenen Namen */ } }
  if (!objekt(dazu)) throw Error('pflicht.probeUmgebung muss ein Objekt sein');
  const env = {
    PORT: String(port),
    ENGINE_DATEN: join(tmp, 'daten'),
    ENGINE_AGENT_ORDNER: join(tmp, 'agent'),
    ENGINE_STAND_ORDNER: join(tmp, 'werkstatt'),
    ENGINE_AGENTEN_WURZELN: join(tmp, 'claude'),
    ENGINE_LAGER_ORDNER: join(tmp, 'lager'),
    ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
    ENGINE_LERNEN_ORDNER: join(tmp, 'lernen'),
    ENGINE_AUFBAU_ORDNER: join(tmp, 'aufbauten'),
    ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
    ENGINE_PAPIERKORB: join(tmp, 'korb'),
    AUFNAHMEN_ORDNER: join(tmp, 'aufnahmen'),
    ENGINE_FRAGEN_ORDNER: join(tmp, 'fragen'),
    ENGINE_NOTIZBUECHER_ORDNER: join(tmp, 'notizbuecher'),
    ENGINE_INHALT_ORDNER: join(tmp, 'inhalt'),
    ENGINE_AGENTEN_HAKEN: join(tmp, 'abgehakt.json'),
    ENGINE_KONTEN_HEIM: join(tmp, 'heim'),
    ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'),
    ENGINE_GEHEIM_DATEI: join(tmp, 'geheim.json'),
    ENGINE_AUSWEIS_ORDNER: join(tmp, 'ausweise'),   // Ausweis der Agenten von außen (werkzeuge/ausweis.mjs): im Probelauf nie der echte   // Geheim-Orte des Rechners (agent-heikel.mjs): im Probelauf keine, nie die echte Liste
    ENGINE_NICHT_OEFFNEN: '1',
    CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs')
  };
  const erlaubt = probeNamenLesen(namen, env);
  for (const [name, wert] of Object.entries(dazu)) {
    if (Object.hasOwn(env, name) || systemName.test(name))
      throw Error(`pflicht.probeUmgebung: fester Name „${name}“`);
    if (!/^ENGINE_[A-Z0-9_]+$/.test(name) && !erlaubt.has(name) && !uebergangNamen.has(name))
      throw Error(`pflicht.probeUmgebung: unzulässiger Name „${name}“ (eigene Namen ohne ENGINE_ in engine.json → pflicht.probeNamen eintragen)`);
    const ort = p => join(tmp, relativ(p, `pflicht.probeUmgebung.${name}`));
    if (name === 'ENGINE_OHNE_NETZ') {
      if (wert !== true) throw Error('ENGINE_OHNE_NETZ verlangt true');
      env[name] = '1';
    } else if (objekt(wert)) {
      env[name] = JSON.stringify(Object.fromEntries(Object.entries(wert).map(([k, p]) => [k, ort(p)])));
    } else env[name] = ort(wert);
  }
  return env;
}

export function pflichtTestDateien(wurzel, mitRender, dazu = []) {
  if (!Array.isArray(dazu)) throw Error('pflicht.testOrdner muss eine Liste sein');
  const basis = realpathSync(wurzel), dateien = new Set();
  function imProjekt(pfad) {
    const echt = realpathSync(pfad), rel = relative(basis, echt);
    if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel))
      throw Error(`pflicht.testOrdner: „${pfad}“ liegt außerhalb des Projekts`);
    return echt;
  }
  for (const name of new Set(['tests', ...dazu])) {
    const ordner = imProjekt(join(basis, relativ(name, 'pflicht.testOrdner')));
    const tests = readdirSync(ordner).filter(f => f.endsWith('.test.mjs'));
    if (!tests.length) throw Error(`pflicht.testOrdner: keine Testdatei in „${name}“`);
    for (const f of tests) {
      const pfad = imProjekt(join(ordner, f));
      if (!statSync(pfad).isFile()) throw Error(`Keine Testdatei: ${pfad}`);
      if (mitRender || !/^stufen[\w-]*\.test\.mjs$/.test(f)) dateien.add(pfad);
    }
  }
  return [...dateien];
}

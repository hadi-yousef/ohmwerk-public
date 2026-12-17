// F-132: Ausgaben von Programmen wurden Block für Block in Text gewandelt; ein Umlaut auf einer Blockgrenze wurde zu zwei U+FFFD.
// F-133: Der Notiz-Befehl für den Agenten darf eine kaputte Notizen-Datei nie überschreiben (die anderen Notizen des Kurses gingen sonst verloren).
// F-134: Kurs-Import mit fester id las eine kaputte Kursdatei als „neu“ und schrieb einen frischen Kurs darüber.
// Alles in Temp-Ordnern, nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'daten-umlaute-'));
const KAPUTT = '<<<<<<< HEAD\n{ "2026-01-05|a": { "text": "wichtige Notiz", "geaendert": "2026-01-05T10:00:00Z" } }\n=======\n{}\n>>>>>>> andere\n';

test('F-132: laufen() liefert lange Ausgabe mit Umlauten ganz, ohne U+FFFD', async () => {
  const { laufen } = await import('../werkzeuge/plattform.mjs');
  // 600 000 Bytes: viele Blöcke der Pipe, Umlaute an jeder zweiten Stelle
  const r = await laufen(process.execPath, ['-e', 'process.stdout.write("aä".repeat(200000))'], { ms: 60000 });
  assert.equal(typeof r, 'string', 'das Programm lief');
  assert.equal((r.match(/�/g) ?? []).length, 0, 'kein zerbrochenes Zeichen');
  assert.equal(r.length, 400000);
  assert.equal(r, 'aä'.repeat(200000));
});

test('F-140: Fehlendes Programm liefert null', async () => {
  const { laufen } = await import('../werkzeuge/plattform.mjs');
  assert.equal(await laufen(join(tmp, 'fehlt'), []), null);
});

test('F-132: Ausgaben von Programmen und stdin werden in werkzeuge/ nur als ganze Zeichen zu Text', () => {
  // Wer Rohdaten Block für Block an einen Text hängt (aus += d), braucht vorher setEncoding('utf8') auf demselben Strom
  const funde = [];
  const dateien = (d) => readdirSync(d, { withFileTypes: true }).flatMap((n) => (n.isDirectory() ? dateien(join(d, n.name)) : n.name.endsWith('.mjs') ? [join(d, n.name)] : []));
  for (const f of dateien(join(WURZEL, 'werkzeuge'))) {
    readFileSync(f, 'utf8').split('\n').forEach((z, i) => {
      const ort = `${f.slice(WURZEL.length + 1)}:${i + 1}`;
      if (/\.setEncoding\b.*\/\/.*\b\w+\.(?:on|once)\s*\(/.test(z)) funde.push(`${ort} (Haken im Kommentar)`);
      // jeder Strom, der Text sammelt, kommt als .setEncoding('utf8').on('data', …); frei sind nur leere Handler und Weitergeben als Buffer (push, write)
      for (const m of z.matchAll(/\.(stdout|stderr)\.on\('data', /g)) { const h = z.slice(m.index + m[0].length).split(/\.on\('/)[0]; if (!/^\(\) =>|^\(\w+\) => [\w.]*\.(push|write)\(\w+\)\)/.test(h)) funde.push(`${ort} (${m[1]})`); }
      if (/for await \(const \w+ of process\.stdin\)/.test(z) && !/process\.stdin\.setEncoding\('utf8'\)/.test(z)) funde.push(`${ort} (stdin)`);
    });
  }
  // Beleg:
  assert.deepEqual(funde, [], 'Text aus Rohdaten ohne setEncoding(\'utf8\') (F-132)');
});

test('F-133: Notiz-Befehl (anhaengen, ersetzen) bricht bei kaputter Notizen-Datei ab und lässt sie unverändert', () => {
  const lernen = join(tmp, 'lernen'), leer = join(tmp, 'leer');
  for (const d of [join(lernen, 'kurse'), join(lernen, 'notizen'), join(leer, 'lernen')]) mkdirSync(d, { recursive: true });
  writeFileSync(join(lernen, 'kurse', 'probe.json'), JSON.stringify({ id: 'probe', titel: 'Probekurs', ort: '', faecher: [{ id: 'a', titel: 'Fach A', lernpfad: 'pfad-a' }],
    termine: [{ datum: '2026-01-05', von: '08:00', bis: '09:00', gegenstand: 'Tag eins', fach: 'a', teil: 1 }, { datum: '2026-01-06', von: '08:00', bis: '09:00', gegenstand: 'Tag zwei', fach: 'a', teil: 2 }] }));
  const env = { ...process.env, ENGINE_LERNEN_ORDNER: lernen, ENGINE_BEISPIELE_ORDNER: leer, ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_NICHT_OEFFNEN: '1' };
  const befehl = (...a) => spawnSync(process.execPath, [join(WURZEL, 'werkzeuge', 'lernen.mjs'), 'notiz', ...a], { env, encoding: 'utf8', timeout: 30000 });
  const datei = join(lernen, 'notizen', 'probe.json');
  writeFileSync(datei, KAPUTT);
  for (const art of ['anhaengen', 'ersetzen']) {
    const r = befehl(art, 'probe', '2026-01-06', 'a', 'neue Notiz');
    assert.equal(r.status, 1, `${art}: Code 1 erwartet\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /notizen\/probe\.json ist beschädigt/);
    assert.equal(readFileSync(datei, 'utf8'), KAPUTT, `${art}: Datei unverändert, Byte für Byte`);
  }
  assert.deepEqual(readdirSync(join(lernen, 'notizen')).filter((f) => f.endsWith('.neu')), [], 'keine halbe Datei zurückgeblieben');
  // gesunde Datei: anhaengen behält die anderen Notizen des Kurses
  writeFileSync(datei, JSON.stringify({ '2026-01-05|a': { text: 'wichtige Notiz', geaendert: '2026-01-05T10:00:00Z' } }));
  const ok = befehl('anhaengen', 'probe', '2026-01-06', 'a', 'Ölwechsel prüfen');
  assert.equal(ok.status, 0, ok.stderr);
  const alle = JSON.parse(readFileSync(datei, 'utf8'));
  assert.equal(alle['2026-01-05|a'].text, 'wichtige Notiz', 'die andere Notiz bleibt');
  assert.equal(alle['2026-01-06|a'].text, 'Ölwechsel prüfen');
});

test('F-134: Kurs-Import mit fester id überschreibt keine kaputte Kursdatei, behält von Hand ergänzte Felder', async () => {
  const { kursSpeichern } = await import('../werkzeuge/kurs-import.mjs');
  const edu = join(tmp, 'edu'), kurse = join(edu, 'kurse'); mkdirSync(kurse, { recursive: true });
  const r = { format: 'csv', kurs: { titel: 'Neu importiert', ort: 'Wien', zuordnung: [], termine: [{ datum: '2026-02-02', von: '08:00', bis: '09:00', gegenstand: 'Thema', fach: 'x' }] } };
  const datei = join(kurse, 'probe.json');
  writeFileSync(datei, KAPUTT);
  assert.throws(() => kursSpeichern(edu, r, { id: 'probe' }), (e) => e.code === 409 && /kurse\/probe\.json ist beschädigt/.test(e.message));
  assert.equal(readFileSync(datei, 'utf8'), KAPUTT, 'Datei unverändert, Byte für Byte');
  assert.equal(existsSync(join(edu, 'lernpfade')) && readdirSync(join(edu, 'lernpfade')).length, 0, 'auch kein Lernpfad angelegt');
  // gesunde Datei: von Hand ergänzte Felder bleiben
  writeFileSync(datei, JSON.stringify({ id: 'probe', titel: 'Alt', bereich: 'technik', bereichTitel: 'Technik' }));
  const neu = kursSpeichern(edu, r, { id: 'probe' });
  assert.equal(neu.kurs.titel, 'Neu importiert'); assert.equal(neu.kurs.bereich, 'technik');
  assert.equal(JSON.parse(readFileSync(datei, 'utf8')).bereichTitel, 'Technik');
  // fehlt die Datei: neu angelegt
  rmSync(datei); assert.equal(kursSpeichern(edu, r, { id: 'probe' }).kurs.id, 'probe'); assert.ok(existsSync(datei));
});

test('Aufräumen', () => { rmSync(tmp, { recursive: true, force: true }); });

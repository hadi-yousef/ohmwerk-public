// Bau-Kurse: education() reicht art, jetzt und naechster durch, werkzeuge/kurs-schritt.mjs trägt
// Schritte, Stand, Befund, Videos und „Jetzt“ ein (nur im eigenen Ordner, nie in den Beispielen), das erfundene Beispiel „beispiel-bau“ zeigt die Ansicht.
// Dazu das Ortsdatum (heute() statt toISOString()). Alles in einem Temp-Ordner (ENGINE_LERNEN_ORDNER), nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beispiele as beispielOrdner } from './engine-teile.mjs';   // beispiele/ oder tests/beispiele/

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'bau-')), lernen = join(tmp, 'lernen');
// ENGINE_BEISPIELE_ORDNER erben lernen.mjs hier und kurs-schritt.mjs im gestarteten Prozess
Object.assign(process.env, { ENGINE_LERNEN_ORDNER: lernen, ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_BEISPIELE_ORDNER: beispielOrdner });
const L = await import('../werkzeuge/lernen.mjs');
const beispiele = join(beispielOrdner, 'lernen');
const lesen = (p) => JSON.parse(readFileSync(p, 'utf8'));
const stand = () => readdirSync(beispiele, { recursive: true }).sort().map((f) => { const p = join(beispiele, f); return f + ':' + (existsSync(p) && !readdirSyncSicher(p) ? readFileSync(p, 'utf8').length : 'ordner'); }).join('|');
function readdirSyncSicher(p) { try { readdirSync(p); return true; } catch { return false; } }
const schritt = (...a) => spawnSync(process.execPath, [join(wurzel, 'werkzeuge', 'kurs-schritt.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, ENGINE_LERNEN_ORDNER: lernen } });

test('Das Beispiel „beispiel-bau“ ist ein Bau-Kurs: art, Jetzt und nächster Schritt kommen bei der Oberfläche an', () => {
  const e = L.education(), b = e.kurse.find((k) => k.id === 'beispiel-bau'), w = e.kurse.find((k) => k.id === 'beispiel-werkstatt');
  assert.ok(b?.beispiel); assert.equal(b.art, 'bau'); assert.equal(b.jetzt.schritt, 's2-gehaeuse-drucken'); assert.match(b.naechster.titel, /Dauertest/);
  assert.deepEqual(b.faecher.map((f) => [f.id, f.stand ?? null, f.termine.length]), [['s0-plan-und-teile', 'erledigt', 1], ['s1-schaltung-aufbauen', 'erledigt', 1], ['s2-gehaeuse-drucken', 'laeuft', 1]]);
  assert.match(b.notizen['2026-11-09|s1-schaltung-aufbauen'].text, /!\[Steckbrett[^\]]*\]\(anhaenge\/beispiel-bau\/steckbrett\.svg\)/);
  assert.ok(L.aufloesen('anhaenge/beispiel-bau/steckbrett.svg'), 'das Bild der Notiz gibt es');
  assert.equal(w.art, null); assert.equal(w.jetzt, null); assert.equal(w.naechster, null, 'ein normaler Kurs bleibt ohne art');
});

test('kurs-schritt: neuer Schritt, Stand, Befund, Video, Jetzt und nächster Schritt landen im eigenen Ordner; das Beispiel bleibt unverändert', () => {
  const vorher = stand();
  const kursDatei = join(lernen, 'kurse', 'probe-bau.json'); mkdirSync(dirname(kursDatei), { recursive: true });
  writeFileSync(kursDatei, JSON.stringify({ id: 'probe-bau', titel: 'Probe-Bau', ort: '', faecher: [], termine: [] }));
  let r = schritt('probe-bau', 'Plan machen', '--datum', '2026-11-01', '--von', '10:00', '--bis', '10:30'); assert.equal(r.status, 0, r.stderr);
  r = schritt('probe-bau', 'Teile kaufen', '--datum', '2026-11-02'); assert.equal(r.status, 0, r.stderr);
  let k = lesen(kursDatei); assert.equal(k.art, 'bau'); assert.deepEqual(k.faecher.map((f) => f.id), ['s0-plan-machen', 's1-teile-kaufen']); assert.deepEqual(k.termine.map((t) => t.fach), ['s0-plan-machen', 's1-teile-kaufen']);
  assert.ok(existsSync(join(lernen, 'lernpfade', 'probe-bau-s0.json')), 'Lernpfad je Schritt (der Ordner lernpfade/ wird angelegt)');
  r = schritt('probe-bau', 'setzen', 's0-plan-machen', '--stand', 'erledigt', '--befund', 'Plan steht.'); assert.equal(r.status, 0, r.stderr);
  r = schritt('probe-bau', 'setzen', 's1-teile-kaufen', '--stand', 'laufend'); assert.equal(r.status, 1, 'falscher Stand wird abgelehnt'); assert.match(r.stderr, /erlaubt sind/);
  r = schritt('probe-bau', 'setzen', 's1-teile-kaufen', '--video', 'ausgabe/gibt-es-nicht.mp4'); assert.equal(r.status, 1); assert.match(r.stderr, /gibt es nicht/);
  r = schritt('probe-bau', 'setzen', 's1-teile-kaufen', '--video', '../etc/x.mp4'); assert.equal(r.status, 1, 'Video nur unter ausgabe/');
  r = schritt('probe-bau', 'kurs', '--jetzt', 'Teile kommen morgen', '--jetzt-schritt', 's1-teile-kaufen', '--naechster', 'Zusammenbau'); assert.equal(r.status, 0, r.stderr);
  k = lesen(kursDatei); assert.equal(k.faecher[0].stand, 'erledigt'); assert.equal(k.faecher[0].befund, 'Plan steht.'); assert.equal(k.jetzt.schritt, 's1-teile-kaufen'); assert.equal(k.naechster.titel, 'Zusammenbau');
  r = schritt('probe-bau', 'Zusammenbau'); assert.equal(r.status, 0, r.stderr); assert.equal(lesen(kursDatei).naechster, undefined, 'ein neuer Schritt nimmt den geplanten nächsten weg');
  r = schritt('probe-bau', 'Noch einer', '--datum', '2026-11-02', '--von', '09:00', '--bis', '09:10', '--zu', 's1-teile-kaufen'); assert.equal(r.status, 1, 'ein Kurstag je Tag und Schritt');
  const e = L.education().kurse.find((x) => x.id === 'probe-bau'); assert.equal(e.art, 'bau'); assert.equal(e.jetzt.text, 'Teile kommen morgen'); assert.equal(e.faecher.length, 3);
  // ein Beispiel wird nie beschrieben, auch nicht aus Versehen: der Befehl lehnt es ab und legt nichts an
  r = schritt('beispiel-bau', 'Fremder Schritt'); assert.equal(r.status, 1); assert.match(r.stderr, /erfundenes Beispiel/);
  r = schritt('beispiel-bau', 'setzen', 's0-plan-und-teile', '--stand', 'wartet'); assert.equal(r.status, 1);
  assert.equal(stand(), vorher, 'beispiele/lernen unverändert'); assert.ok(!existsSync(join(lernen, 'kurse', 'beispiel-bau.json')));
});

test('Datum in Ortszeit: heute() nimmt den Kalendertag des Rechners, nicht den in UTC', () => {
  assert.equal(L.heute(new Date(2026, 10, 12, 0, 30)), '2026-11-12', '0:30 Uhr Ortszeit ist noch der 12.');
  assert.equal(L.heute(new Date(2026, 0, 1, 23, 59)), '2026-01-01');
  assert.equal(L.heute(new Date(2026, 11, 31, 0, 5)), '2026-12-31');
  assert.equal(L.education().heute, L.heute());
});
test.after(() => rmSync(tmp, { recursive: true, force: true }));

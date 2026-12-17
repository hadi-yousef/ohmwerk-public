// Kaputte JSON-Dateien werden nie überschrieben. Die Agenten-Wand steht in kaputte-haken.test.mjs.
// Vorher zählte eine vorhandene, aber unlesbare Datei (Konflikt-Marken aus Git, von Hand bearbeitet, halbe Datei) als leer, und das nächste Speichern
// schrieb nur noch den neuen Eintrag zurück: Notizen eines Kurses, Titel und Reihenfolge eines Notizbuchs, Haken der Agenten-Wand waren weg.
// Jetzt: Fehlt die Datei, gilt die Vorgabe. Ist sie da und kaputt, kommt ein Fehler (409) und nichts wird geschrieben.
// Alles in Temp-Ordnern, nichts Echtes wird berührt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const tmp = mkdtempSync(join(tmpdir(), 'kaputt-')), lernen = join(tmp, 'lernen'), buecher = join(tmp, 'nb');
for (const d of [join(lernen, 'kurse'), join(lernen, 'notizen', 'anhaenge', 'probe'), join(tmp, 'leer', 'lernen'), buecher]) mkdirSync(d, { recursive: true });
Object.assign(process.env, { ENGINE_LERNEN_ORDNER: lernen, ENGINE_BEISPIELE_ORDNER: join(tmp, 'leer'), ENGINE_NOTIZBUECHER_ORDNER: buecher, ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_NICHT_OEFFNEN: '1' });
const L = await import('../werkzeuge/lernen.mjs');
const N = await import('../werkzeuge/notizbuecher.mjs');

const KAPUTT = '<<<<<<< HEAD\n{ "2026-01-05|a": { "text": "wichtige Notiz", "geaendert": "2026-01-05T10:00:00Z" } }\n=======\n{}\n>>>>>>> andere\n';
const lesen = (p) => readFileSync(p, 'utf8');
const kurs = { id: 'probe', titel: 'Probekurs', ort: 'Wien', faecher: [{ id: 'a', titel: 'Fach A', lernpfad: 'pfad-a' }], termine: [{ datum: '2026-01-05', von: '08:00', bis: '09:00', gegenstand: 'Tag eins', fach: 'a', teil: 1 }] };
writeFileSync(join(lernen, 'kurse', 'probe.json'), JSON.stringify(kurs));

// Antwort der Schnittstelle, ohne Server: eine Anfrage von der eigenen Seite
async function lernenRuf(was, o, methode = 'POST', suche = '') {
  const req = Object.assign(Readable.from(methode === 'POST' ? [Buffer.from(JSON.stringify(o ?? {}))] : []), { method: methode, headers: { host: 'localhost:3100' } });
  let code = 0, aus = ''; const res = { headersSent: false, writeHead: (c) => { code = c; res.headersSent = true; return res; }, end: (t) => { aus = String(t ?? ''); } };
  await L.lernenApi(req, res, new URL(`http://localhost:3100/api/app/education/${was}${suche}`), () => true);
  return { code, d: aus ? JSON.parse(aus) : null };
}

test('Lernen: kaputte Notizen-Datei wird beim Speichern nicht überschrieben, fehlende Datei wird angelegt', async () => {
  const datei = join(lernen, 'notizen', 'probe.json');
  writeFileSync(datei, KAPUTT);
  const r = L.notizSchreiben('probe', '2026-01-05', 'a', 'neue Notiz');
  assert.equal(r.code, 409, `Antwort war: ${JSON.stringify(r)}`); assert.match(r.fehler, /notizen\/probe\.json ist beschädigt/);
  assert.equal(lesen(datei), KAPUTT, 'Datei unverändert, Byte für Byte');
  assert.deepEqual(readdirSync(join(lernen, 'notizen')).filter((f) => f.endsWith('.neu')), [], 'keine halbe Datei zurückgeblieben');
  // über die Schnittstelle: Antwort 409 mit klarem Text
  const a = await lernenRuf('notiz', { kurs: 'probe', datum: '2026-01-05', fach: 'a', text: 'aus der Oberfläche' });
  assert.equal(a.code, 409); assert.match(a.d.fehler, /beschädigt/); assert.equal(lesen(datei), KAPUTT);
  // Anzeigen darf leer sein, aber mit Hinweis
  const e = L.education().kurse.find((k) => k.id === 'probe');
  assert.deepEqual(e.notizen, {}); assert.match(e.notizenFehler, /notizen\/probe\.json ist beschädigt/);
  // fehlt die Datei: Vorgabe, die Notiz wird angelegt
  rmSync(datei);
  const ok = L.notizSchreiben('probe', '2026-01-05', 'a', 'erste Notiz'); assert.ok(ok.ok, JSON.stringify(ok));
  assert.equal(JSON.parse(lesen(datei))['2026-01-05|a'].text, 'erste Notiz');
  assert.equal(L.education().kurse.find((k) => k.id === 'probe').notizenFehler, undefined, 'gesunde Datei: kein Hinweis');
  // JSON, das kein Objekt ist, gilt auch als kaputt
  writeFileSync(datei, '[1,2]'); assert.equal(L.notizSchreiben('probe', '2026-01-05', 'a', 'x').code, 409); assert.equal(lesen(datei), '[1,2]');
  writeFileSync(datei, ''); assert.equal(L.notizSchreiben('probe', '2026-01-05', 'a', 'x').code, 409); assert.equal(lesen(datei), '');
});

test('Lernen: kaputte Datei der Skript-Wahl wird nicht überschrieben', async () => {
  writeFileSync(join(lernen, 'notizen', 'anhaenge', 'probe', 'skript.pdf'), '%PDF-1.4\n');
  const datei = join(lernen, 'notizen', 'probe.skripte.json');
  writeFileSync(datei, '{ "a": { "pfad": "anhaenge/probe/skript.pdf" ');   // halbe Datei
  const r = await lernenRuf('skript', { kurs: 'probe', fach: 'a', pfad: 'anhaenge/probe/skript.pdf' });
  assert.equal(r.code, 409, JSON.stringify(r.d)); assert.match(r.d.fehler, /probe\.skripte\.json ist beschädigt/);
  assert.equal(lesen(datei), '{ "a": { "pfad": "anhaenge/probe/skript.pdf" ', 'unverändert');
  rmSync(datei);
  const ok = await lernenRuf('skript', { kurs: 'probe', fach: 'a', pfad: 'anhaenge/probe/skript.pdf' });
  assert.equal(ok.code, 200, JSON.stringify(ok.d)); assert.equal(JSON.parse(lesen(datei)).a.pfad, 'anhaenge/probe/skript.pdf');
});

test('Notizbuch: kaputte notizbuch.json wird weder von neuer Notiz noch vom Umbenennen überschrieben', () => {
  const b = N.buchNeu('Kaputtbuch').buch, meta = join(buecher, b.id, 'notizbuch.json');
  const alt = N.notizSchreiben(b.id, null, '## Alt\nbleibt', { basis: null }); assert.ok(alt.ok);
  writeFileSync(meta, KAPUTT);
  // neue Notiz: abgewiesen, es entsteht keine Datei
  const vorher = readdirSync(join(buecher, b.id)).sort();
  const neu = N.notizSchreiben(b.id, null, '## Neu', { basis: null });
  assert.equal(neu.code, 409, JSON.stringify(neu)); assert.match(neu.fehler, /notizbuch\.json ist beschädigt/);
  assert.deepEqual(readdirSync(join(buecher, b.id)).sort(), vorher, 'nichts geschrieben');
  assert.equal(N.notizAnhaengen(b.id, 'gibt-es-nicht', 'Text').code, 409, 'Anhängen an eine neue Notiz ebenso');
  assert.equal(N.buchUmbenennen(b.id, 'Neuer Name').code, 409);
  assert.equal(lesen(meta), KAPUTT, 'Datei unverändert, Byte für Byte');
  // eine vorhandene Notiz lässt sich weiter bearbeiten (die Reihenfolge wird dafür nicht gebraucht)
  const aend = N.notizSchreiben(b.id, alt.notiz.id, '## Alt\nbleibt, ergänzt', { basis: alt.notiz.stand }); assert.ok(aend.ok, JSON.stringify(aend));
  // Anzeigen: Titel fällt auf die Kennung zurück, die Notiz steht trotzdem da
  const gelesen = N.buecherLesen().find((x) => x.id === b.id); assert.equal(gelesen.titel, b.id); assert.equal(gelesen.notizen.length, 1);
  // Entfernen geht, die Datei bleibt dabei unberührt
  const weg = N.inPapierkorb(b.id, alt.notiz.id); assert.ok(weg.ok, JSON.stringify(weg)); assert.match(weg.hinweis, /notizbuch\.json ist beschädigt/);
  assert.equal(lesen(meta), KAPUTT);
  // Datei fehlt ganz: Vorgabe, alles geht wie zuvor
  rmSync(meta);
  const n2 = N.notizSchreiben(b.id, null, '## Wieder', { basis: null }); assert.ok(n2.ok, JSON.stringify(n2));
  assert.deepEqual(JSON.parse(lesen(meta)), { titel: b.id, reihenfolge: [n2.notiz.id] });
});

test('Übernahme eines Kurses als Notizbuch: kaputte Notizen-Datei bricht ab, statt Notizen wegzulassen', () => {
  const datei = join(lernen, 'notizen', 'probe.json');
  writeFileSync(datei, KAPUTT);
  assert.throws(() => N.ausKurs('probe'), /notizen\/probe\.json ist beschädigt/);
  assert.equal(existsSync(join(buecher, 'probe')), false, 'kein halbes Notizbuch');
});

test('Aufräumen', () => { rmSync(tmp, { recursive: true, force: true }); });

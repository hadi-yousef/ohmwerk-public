// Medien im Agent-Chat: gleiche Schreibweise wie Bilder,![Titel](ausgabe/…) oder![Titel](assets/…).
// Videos und Ton mit Steuerung, PDFs mit der ersten Seite als Bild (Poppler, werkzeuge/medien.mjs). Nur ausgabe/ und assets/, nie „..“, nie
// Adressen von außen. Das PDF der Prüfung wird hier erzeugt (eine Seite, ein blaues Rechteck), alles in einem Probe-Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { textHtml } from '../public/text-format.js';
import { medienApi, medienPfad } from '../werkzeuge/medien.mjs';
import { pdftoppm } from '../werkzeuge/plattform.mjs';

test('Video, Ton und PDF aus ausgabe/: mit Steuerung bzw. erster Seite; Bilder wie bisher', () => {
  const v = textHtml('Film:\n![Turm dreht sich](ausgabe/werkstatt/641/turm.mp4)');
  assert.match(v, /<video class="vl-video" src="\/datei\/ausgabe\/werkstatt\/641\/turm\.mp4" controls preload="metadata" playsinline title="Turm dreht sich"><\/video>/);
  for (const e of ['mov', 'm4v', 'webm']) assert.match(textHtml(`![x](ausgabe/a.${e})`), /<video class="vl-video"/, e);
  const t = textHtml('![Hinweiston](ausgabe/ton/hinweis.wav)');
  assert.match(t, /<div class="vl-ton">.*<span>Hinweiston<\/span><\/div><audio src="\/datei\/ausgabe\/ton\/hinweis\.wav" controls preload="metadata"><\/audio><\/div>/s);
  for (const e of ['mp3', 'm4a', 'aac', 'ogg', 'flac']) assert.match(textHtml(`![x](ausgabe/a.${e})`), /<audio src=/, e);
  const p = textHtml('![Bericht](ausgabe/berichte/bericht 1.pdf)');
  assert.ok(!p.includes('<a class="vl-pdf"'), 'Leerzeichen im Pfad: bleibt Text (wie bei Bildern, dann %20 schreiben)');
  const p2 = textHtml('![Bericht](ausgabe/berichte/bericht%201.pdf)');
  assert.match(p2, /<a class="vl-pdf" href="\/datei\/ausgabe\/berichte\/bericht%201\.pdf" data-pdf="\/datei\/ausgabe\/berichte\/bericht%201\.pdf" data-titel="Bericht"/);
  assert.match(p2, /<img src="\/api\/app\/medien\/pdfseite\?pfad=ausgabe%2Fberichte%2Fbericht%25201\.pdf&amp;breite=900"/);
  assert.match(textHtml('![](ausgabe/a.pdf)'), /<span>a\.pdf<\/span>/, 'ohne Titel: der Dateiname');
  assert.match(textHtml('![B](ausgabe/werkstatt/a.png)'), /<img class="vl-chatbild" src="\/datei\/ausgabe\/werkstatt\/a\.png"/);
});
test('assets/ über den Weg der Assets; nichts von außen, kein „..“, Titel bleibt Text', () => {
  assert.match(textHtml('![Klang](assets/Klang/Hinweiston.wav)'), /<audio src="\/datei\/assets\/e\/Klang\/Hinweiston\.wav"/);
  assert.match(textHtml('![Film](assets/Videos/a.mp4)'), /<video class="vl-video" src="\/datei\/assets\/e\/Videos\/a\.mp4"/);
  for (const t of ['![x](https://example.com/a.mp4)', '![x](/etc/a.pdf)', '![x](ausgabe/../engine.json.pdf)', '![x](ausgabe/a/../../b.mp4)', '![x](lager/a.mp4)', '![x](ausgabe/a.exe)', '![x](ausgabe//a.pdf)', '![x](assets/./a.wav)'])
    assert.ok(!/<(video|audio|img) |class="vl-pdf"/.test(textHtml(t)), t);   // eine Adresse von außen bleibt höchstens ein Verweis, nie ein Medium
  const h = textHtml('![<script>alert(1)</script>"](ausgabe/a.mp4)');
  assert.ok(!h.includes('<script>') && !/title="[^"]*"[^ >]/.test(h), 'Titel maskiert');
});

// Kleines PDF mit einer Seite: blaues Rechteck auf weiß
function pdf() {
  const teile = ['%PDF-1.4\n'], off = [];
  const obj = (n, t) => { off[n] = teile.join('').length; teile.push(`${n} 0 obj\n${t}\nendobj\n`); };
  const inhalt = '0 0.4 1 rg 20 20 160 60 re f';
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Contents 4 0 R /Resources << >> >>'); obj(4, `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`);
  const x = teile.join('').length;
  teile.push(`xref\n0 5\n0000000000 65535 f \n${[1, 2, 3, 4].map((n) => `${String(off[n]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`);
  return teile.join('');
}
test('PDF: erste Seite als Bild nur aus ausgabe/ und assets/, Seitenzahl, sonst 404', async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'medien-')), ausgabe = join(tmp, 'ausgabe'), assets = join(tmp, 'assets'), cache = join(tmp, 'cache');
  t.after(() => rmSync(tmp, { recursive: true, force: true }));   // auch wenn eine Prüfung vor dem Server scheitert, bleibt kein Probe-Ordner liegen
  mkdirSync(join(ausgabe, 'probe'), { recursive: true }); mkdirSync(assets); writeFileSync(join(ausgabe, 'probe', 'a.pdf'), pdf()); writeFileSync(join(assets, 'b.pdf'), pdf()); writeFileSync(join(tmp, 'aussen.pdf'), pdf());
  writeFileSync(join(ausgabe, 'probe', 'a.png'), 'kein pdf');
  assert.equal(medienPfad('ausgabe/probe/a.pdf', { ausgabe, assets }), join(ausgabe, 'probe', 'a.pdf'));
  for (const p of ['ausgabe/../aussen.pdf', 'ausgabe/probe/../../aussen.pdf', 'lager/a.pdf', '/etc/passwd', 'ausgabe', 'ausgabe/fehlt.pdf', '']) assert.equal(medienPfad(p, { ausgabe, assets }), null, p);
  const server = createServer((req, res) => medienApi(req, res, new URL(req.url, 'http://localhost'), { ausgabe, assets, cache })).listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const basis = `http://127.0.0.1:${server.address().port}/api/app/medien`;
  try {
    for (const p of ['ausgabe/../aussen.pdf', 'ausgabe/probe/a.png', 'ausgabe/fehlt.pdf', 'lager/a.pdf']) assert.equal((await fetch(`${basis}/pdfseite?pfad=${encodeURIComponent(p)}`)).status, 404, p);
    assert.equal((await fetch(`${basis}/pdfseite?pfad=ausgabe/probe/a.pdf`, { method: 'POST' })).status, 404, 'nur lesen');
    if (!pdftoppm()) { t.diagnostic('Poppler fehlt: Seitenbild nicht geprüft'); assert.equal((await fetch(`${basis}/pdfseite?pfad=ausgabe/probe/a.pdf`)).status, 503); return; }
    for (const p of ['ausgabe/probe/a.pdf', 'assets/b.pdf']) {
      const r = await fetch(`${basis}/pdfseite?pfad=${encodeURIComponent(p)}&breite=300`), b = Buffer.from(await r.arrayBuffer());
      assert.equal(r.status, 200, p); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(b.subarray(1, 4).toString(), 'PNG');
      assert.equal(b.readUInt32BE(16), 300, 'Breite wie bestellt');
      assert.equal((await fetch(`${basis}/pdfseite?pfad=${encodeURIComponent(p)}&breite=300`, { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304, 'zwischengespeichert');
    }
    assert.equal((await (await fetch(`${basis}/pdfinfo?pfad=ausgabe/probe/a.pdf`)).json()).seiten, 1);
    assert.equal((await fetch(`${basis}/pdfseite?pfad=ausgabe/probe/a.pdf&seite=7`)).status, 404, 'Seite gibt es nicht');
  } finally { server.close(); }
});

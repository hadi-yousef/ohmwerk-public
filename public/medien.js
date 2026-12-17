// 644, 645, 674). text-format.js macht aus ![Titel](ausgabe/…) oder ![Titel](assets/…) ein Bild, ein Video oder Ton mit Steuerung oder ein PDF mit
// seiner ersten Seite. Antippen öffnet Bilder und PDFs groß über der Engine (PDF ganz, zum Blättern); Antippen daneben oder Esc schließt wieder.
// Fehlt Poppler für das Seitenbild, zeigt die Karte nur Titel und „PDF“. Geladen von agent-chat.js (engine.js lädt es auf jeder Seite).
// pdfGross(url, titel, knoepfe) zeigt ein PDF genauso groß, für eigene Bereiche (etwa Berichte einer Engine). WebKit zeichnet es selbst, der Text
// lässt sich markieren und kopieren. Knöpfe ({ text, titel?, tun }) stehen unter dem PDF neben dem Titel und schließen es zuerst.
// Klassen vl-gross, vl-chatbild, vl-pdf in public/vorlage.css.

function gross(inhalt, titel, link, knoepfe = []) {
  const g = document.createElement('div'); g.className = 'vl-gross';
  g.setAttribute('role', 'dialog'); g.setAttribute('aria-modal', 'true'); if (titel) g.setAttribute('aria-label', titel);   // so meldet sicht.js dem Agenten „offen: <Titel>“
  function zu() { g.remove(); document.removeEventListener('keydown', taste, true); }
  function taste(e) { if (e.key === 'Escape') { e.stopPropagation(); zu(); } }
  const t = document.createElement('div'); t.className = 'vl-gross-titel'; t.textContent = titel ?? '';
  if (link) { const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'In neuem Fenster'; t.append(a); }
  for (const k of knoepfe) { const b = document.createElement('button'); b.type = 'button'; b.textContent = k.text; if (k.titel) b.title = k.titel; b.addEventListener('click', () => { zu(); k.tun?.(); }); t.append(b); }
  g.append(inhalt, ...(titel || link || knoepfe.length ? [t] : []));
  g.addEventListener('click', (e) => { if (!e.target.closest('a, button')) zu(); }); document.addEventListener('keydown', taste, true);
  document.body.append(g);
}
export function pdfGross(url, titel, knoepfe = []) {
  const f = document.createElement('iframe'); f.src = url; f.title = titel || 'PDF';
  gross(f, titel, null, knoepfe);
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest?.('img.vl-chatbild');
  if (b) { const bild = document.createElement('img'); bild.src = b.src; bild.alt = b.alt; gross(bild, b.alt); return; }
  const p = ev.target.closest?.('a.vl-pdf');
  if (p) {
    ev.preventDefault();
    const f = document.createElement('iframe'); f.src = p.dataset.pdf; f.title = p.dataset.titel || 'PDF';
    gross(f, p.dataset.titel, p.dataset.pdf);
  }
});
// Seitenbild des PDFs fehlt (kein Poppler, Datei kaputt): Karte ohne Bild
document.addEventListener('error', (ev) => { if (ev.target?.matches?.('.vl-pdf img')) ev.target.closest('.vl-pdf').classList.add('ohne-bild'); }, true);

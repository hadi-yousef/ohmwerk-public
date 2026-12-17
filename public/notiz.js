// Schreibfläche einer Notiz im Notizbuch: eingebettet rechts neben der
// Zeichen der Formatierung blass und den Text dazwischen formatiert; neu gezeichnet wird nach Leertaste, Eingabe, Löschen, Einfügen, Leiste und
// beim Verlassen; eigene Rückgängig-Liste (⌘Z, ⇧⌘Z); Einfügen von PDF, Bild, Tabelle und Formel; Tabellen als Raster (Tab, ↩, + Zeile, + Spalte).
//  · speichert ohne Knopf wie Apple Notizen: 0,7 s nach dem letzten Tastendruck, beim Dauertippen spätestens alle 3 s, beim Verlassen sofort
//  · schreibt nur auf den Stand, den es kennt (basis). Hat ein Agent inzwischen geschrieben (409 beim Speichern oder die Nachfrage alle 1,5 s
//    zeigt einen neuen Stand), führt es beide Fassungen zusammen (notiz-text.js): Angehängtes kommt dazu, getrennte Stellen beide; ändern
//    beide dieselbe Stelle, gilt die Fassung des Agenten und ⌘Z holt deine zurück
//  · Anhänge liegen im Notizbuch (anhaenge/), Wege über /api/app/notizbuecher/…; „S. 82“ (Skript eines Kursfachs) gibt es hier nicht
//   schreibflaeche(el, { buch, notiz, text, stand, geaendert, aendert(text), gespeichert(notiz), mehr(x, y) }) → { schliessen, sichern, text, fokus, suche }
import { sym } from './symbole.js';
import { esc, toast, dateiManager } from './gemeinsam.js';
import { liveHtml, aufgabeUmschalten, formelHtml, FORMEL_CSS, TABELLE_ZEILE, TRENN } from './ke/notiz-format.js';
import { normal, zusammenfuehren, falten } from './notiz-text.js';

const API = '/api/app/notizbuecher', enc = encodeURIComponent;
const SPAETER_MS = 700, LAENGSTENS_MS = 3000, HORCHEN_MS = 1500;
const LEISTE = [['bold', 'Fett (⌘B)', 'fett'], ['italic', 'Kursiv (⌘I)', 'kursiv'], ['strikethrough', 'Durchgestrichen', 'weg'], ['highlighter', 'Markieren', 'mark'], '|',
  ['heading-2', 'Überschrift', 'titel'], ['list', 'Liste', 'liste'], ['list-ordered', 'Nummern', 'nummer'], ['list-todo', 'Aufgabe', 'aufgabe'], ['text-quote', 'Zitat', 'zitat'],
  ['code', 'Code oder Formel', 'code'], ['link', 'Link', 'link'], ['minus', 'Linie', 'linie']];
const EINFUEGEN = [['pdf', sym('file-text'), 'PDF', 'auch hineinziehen'], ['bild', sym('image'), 'Bild oder Foto', '⌘V'], ['tabelle', sym('grid-2x2'), 'Tabelle', '3 × 3'], ['formel', '<span class="fx">√x</span>', 'Formel', '$$ … $$']];
const LISTE_RE = /^(\s*)([-*•+]|(\d{1,3})([.)]))(\s+)(\[( |x|X)\]\s+)?/;
const ENDUNG = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/heic': '.heic', 'image/gif': '.gif', 'image/webp': '.webp', 'application/pdf': '.pdf' };

export const anhangUrl = (buch, pfad) => `${API}/anhang?buch=${enc(buch)}&pfad=${enc(pfad)}`;
// notiz-format.js baut die Wege der Kurs-Notizen (/api/app/education/…). Hier zeigen sie ins Notizbuch. Nur in src-Attributen: Der Text der Notiz
// ist darin maskiert (ein " steht als &quot;), darum trifft das Muster nie geschriebenen Text, und textContent je Zeile bleibt der Quelltext.
const umbiegen = (html, buch) => html.replace(/src="\/api\/app\/education\/(anhang|pdfseite)\?pfad=/g, (_, art) => `src="${API}/${art}?buch=${enc(buch)}&amp;pfad=`);
export const datumLang = (iso) => { const d = new Date(iso ?? ''); return isNaN(d) ? '' : `${d.toLocaleDateString('de-AT', { day: 'numeric', month: 'long', year: 'numeric' })} um ${d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}`; };

export function schreibflaeche(el, o) {
  const { buch } = o;
  let notiz = o.notiz ?? null, stand = o.stand ?? null, geaendert = o.geaendert ?? null;
  el.classList.add('vl-nz-schreib');
  el.innerHTML = `<div class="nb-leiste vl-nz-leiste">${LEISTE.map((x) => (x === '|' ? '<span class="nb-trenn"></span>' : `<button type="button" class="nb-k" data-tun="${x[2]}" title="${x[1]}" tabindex="-1">${sym(x[0])}</button>`)).join('')}
<span class="nb-trenn"></span><button type="button" class="nb-plus" title="PDF, Bild, Tabelle oder Formel einfügen" tabindex="-1">${sym('plus')}<span>Einfügen</span></button>
    <span class="nb-frei"></span><small class="vl-nz-stand" aria-live="polite"></small><button type="button" class="ico vl-nz-mehr" title="Mehr: Im ${dateiManager} zeigen, In den Papierkorb" tabindex="-1">${sym('ellipsis')}</button></div>
    <div class="nb-menue" hidden>${EINFUEGEN.map(([art, s, name, tipp]) => `<button type="button" data-ein="${art}">${s}<span>${name}</span><small>${tipp}</small></button>`).join('')}</div>
    <div class="nb-papier vl-nz-papier"><div class="vl-nz-datum"></div><div class="nb-text" contenteditable="true" spellcheck="true" lang="de" role="textbox" aria-multiline="true" aria-label="Notiz" data-leer="Neue Notiz: Die erste Zeile wird der Titel."></div></div>
    <input type="file" class="nb-datei" accept="application/pdf,image/*" multiple hidden>`;
  const feld = el.querySelector('.nb-text'), standEl = el.querySelector('.vl-nz-stand'), datumEl = el.querySelector('.vl-nz-datum');
  let modell = normal(o.text ?? ''), gespeichert = modell, warte = 0, seit = 0, neuZeichnen = false, zu = false, meldete = false, worte = [];
  let kette = Promise.resolve();   // Speichern und Nachfragen nacheinander, nie gleichzeitig
  const rueck = [], vor = [];
  const zeigeStand = (t, fehler = false) => { standEl.textContent = t; standEl.classList.toggle('vl-nz-fehler', fehler); };
  const datumZeigen = () => { datumEl.textContent = notiz ? datumLang(geaendert) : datumLang(new Date().toISOString()); };

  // ── Text und Schreibmarke ↔ Anzeige (wie notiz-blatt.js) ──
  const zeilen = () => [...feld.children];
  const lesen = () => (feld.children.length ? [...feld.childNodes].map((n) => n.textContent).join('\n') : feld.textContent).replace(/ /g, ' ').replace(/​/g, '');
  function stelleVon(knoten, versatz) {
    const Z = [...feld.childNodes]; let n = knoten;
    if (knoten === feld) return Math.max(0, Z.slice(0, versatz).reduce((a, z) => a + z.textContent.length + 1, 0) - 1);
    while (n && n.parentNode !== feld) n = n.parentNode;
    const i = Z.indexOf(n); if (i < 0) return modell.length;
    const r = document.createRange(); r.setStart(Z[i], 0); r.setEnd(knoten, versatz);
    return Z.slice(0, i).reduce((a, z) => a + z.textContent.length + 1, 0) + r.toString().length;
  }
  function auswahl() {
    const s = getSelection(); if (!s.rangeCount || !feld.contains(s.anchorNode)) return [modell.length, modell.length];
    const a = stelleVon(s.anchorNode, s.anchorOffset), b = stelleVon(s.focusNode, s.focusOffset);
    return [Math.min(a, b), Math.max(a, b)];
  }
  function punkt(pos) {
    const Z = zeilen(); let rest = pos;
    for (const z of Z) {
      const l = z.textContent.length;
      if (rest <= l) { const w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT); let t; while ((t = w.nextNode())) { if (rest <= t.length) return [t, rest]; rest -= t.length; } return [z, 0]; }
      rest -= l + 1;
    }
    const letzte = Z.at(-1); return letzte ? [letzte, letzte.childNodes.length] : [feld, 0];
  }
  function setzen(a, b = a) {
    const s = getSelection(), r = document.createRange(), [k1, v1] = punkt(a), [k2, v2] = punkt(b);
    r.setStart(k1, v1); r.setEnd(k2, v2); s.removeAllRanges(); s.addRange(r);
  }
  function zeichnen(a, b) {
    feld.innerHTML = umbiegen(liveHtml(modell), buch); feld.classList.toggle('leer', !modell);
    for (const f of feld.querySelectorAll('.nb-formel')) f.attachShadow({ mode: 'open' }).innerHTML = FORMEL_CSS + formelHtml(f.dataset.f);   // im Schatten: kein Text in der Zeile
    for (const i of feld.querySelectorAll('.nb-anhang img, .nb-bild img')) i.onerror = () => i.closest('[data-pfad]')?.classList.add('fehlt');
    if (a !== undefined) setzen(a, b);
    markieren();
  }
  // Treffer der Suche im Text hervorheben, ohne das DOM zu ändern (CSS Custom Highlight; fehlt es, bleibt der Text ohne Marken)
  function markieren(springen = false) {
    const H = globalThis.CSS?.highlights; if (!H || typeof Highlight === 'undefined') return;
    if (!worte.length) { H.delete('vl-nz-treffer'); return; }
    const R = [], w = document.createTreeWalker(feld, NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) { const f = falten(t.data); for (const x of worte) for (let k = f.indexOf(x); k >= 0; k = f.indexOf(x, k + x.length)) { const r = new Range(); r.setStart(t, k); r.setEnd(t, k + x.length); R.push(r); } }
    H.set('vl-nz-treffer', new Highlight(...R));
    if (springen && R.length) {   // zum ersten Treffer rollen (wie Apple Notizen beim Öffnen aus der Suche)
      const p = el.querySelector('.nb-papier'), r = R[0].getBoundingClientRect(), pr = p.getBoundingClientRect();
      p.scrollTop += r.top - pr.top - pr.height / 3;
    }
  }

  // ── Ändern (über das Modell, mit Rückgängig) ──
  const merken = () => { rueck.push([modell, ...auswahl()]); if (rueck.length > 300) rueck.shift(); vor.length = 0; };
  function ersetzen(a, b, einsatz, markeA = a + einsatz.length, markeB = markeA) { merken(); modell = modell.slice(0, a) + einsatz + modell.slice(b); zeichnen(markeA, markeB); spaeter(); }
  function zurueck(liste, gegen) { const x = liste.pop(); if (!x) return; gegen.push([modell, ...auswahl()]); modell = x[0]; zeichnen(x[1], x[2]); spaeter(); }

  // ── Speichern ohne Knopf ──
  function spaeter() {
    if (zu) return;
    o.aendert?.(modell);
    const dreckig = normal(modell) !== normal(gespeichert) || (!notiz && normal(modell));
    if (!dreckig) { clearTimeout(warte); seit = 0; if (notiz) zeigeStand('Gespeichert'); return; }
    zeigeStand('Wird gespeichert …'); clearTimeout(warte); seit ||= Date.now();
    warte = setTimeout(() => sichern(), Math.max(0, Math.min(SPAETER_MS, seit + LAENGSTENS_MS - Date.now())));
  }
  const nachher = (f) => { kette = kette.then(f, f).catch((e) => console.warn('Notiz', e)); return kette; };
  function sichern({ keepalive = false } = {}) { clearTimeout(warte); let ok = true; return nachher(async () => { ok = await einmal(keepalive); }).then(() => ok); }
  async function einmal(keepalive = false, versuch = 0) {
    const t = normal(modell);
    if (notiz ? t === normal(gespeichert) : !t) { seit = 0; if (notiz) zeigeStand('Gespeichert'); return true; }
    let r;
    try {
      const x = await fetch(`${API}/notiz`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ buch, notiz, text: t, basis: notiz ? stand : null }), keepalive });
      r = { status: x.status, d: await x.json().catch(() => ({})) };
    } catch { r = { status: 0, d: { fehler: 'Die Engine antwortet nicht. Der Text bleibt hier stehen.' } }; }
    if (r.status === 409 && r.d.aktuell && versuch < 3) { uebernehmen(r.d.aktuell); return einmal(keepalive, versuch + 1); }
    if (!r.d.ok) {
      zeigeStand(`Nicht gespeichert: ${r.d.fehler ?? `HTTP ${r.status}`}`, true);
      if (!meldete && !zu) { meldete = true; toast(`Notiz nicht gespeichert: ${r.d.fehler ?? r.status}`, 5000); }   // einmal je Fehlerlauf
      if (r.status === 0 && !zu) { clearTimeout(warte); warte = setTimeout(() => sichern(), 4000); }   // Engine kurz weg: später noch einmal
      return false;
    }
    const n = r.d.notiz, war = notiz;
    notiz = n.id; stand = n.stand; geaendert = n.geaendert; gespeichert = n.text; meldete = false;
    if (normal(modell) === normal(gespeichert)) { seit = 0; zeigeStand('Gespeichert'); } else zeigeStand('Wird gespeichert …');   // während des Speicherns weitergetippt
    if (!zu) datumZeigen();
    o.gespeichert?.({ ...n, neu: !war });
    return true;
  }
  // Fassung von außen (Agent) übernehmen: mit der eigenen zusammenführen, die eigene kommt in die Rückgängig-Liste
  function uebernehmen(aktuell) {
    const basis = normal(gespeichert), ihr = normal(aktuell.text), mein = normal(modell);
    let neu = ihr, satz = 'Vom Agenten geändert';
    if (mein !== basis && mein !== ihr) {
      if (!basis) { neu = `${mein}\n\n${ihr}`; satz = 'Vom Agenten ergänzt'; }
      else if (ihr.startsWith(basis)) { neu = mein + ihr.slice(basis.length); satz = 'Vom Agenten ergänzt'; }
      else { const m = zusammenfuehren(basis, mein, ihr); if (m.sauber) { neu = m.text; satz = 'Mit der Änderung des Agenten zusammengeführt'; } else satz = 'Vom Agenten geändert (⌘Z holt deine Fassung zurück)'; }
    } else if (ihr.startsWith(basis) && ihr !== basis) satz = 'Vom Agenten ergänzt';
    gespeichert = ihr; stand = aktuell.stand; geaendert = aktuell.geaendert;
    if (!zu) {
      const fokus = document.activeElement === feld, [a, b] = fokus ? auswahl() : [modell.length, modell.length], alt = modell;
      const mappe = (p) => (neu.startsWith(alt.slice(0, p)) ? p : neu.endsWith(alt.slice(p)) ? Math.max(0, neu.length - (alt.length - p)) : Math.min(p, neu.length));
      if (neu !== alt) { rueck.push([alt, a, b]); vor.length = 0; }
      modell = neu;
      if (fokus) zeichnen(mappe(a), mappe(b)); else zeichnen();
      datumZeigen();
    } else modell = neu;
    zeigeStand(satz);
    o.extern?.({ ...aktuell, text: ihr });
    o.aendert?.(modell);
  }
  // Nachfragen: hat jemand anderes geschrieben? (alle 1,5 s nur der Stand, die ganze Notiz erst, wenn er sich geändert hat)
  async function pruefen() {
    if (zu || !notiz || document.hidden) return;
    const s = await fetch(`${API}/stand?buch=${enc(buch)}&notiz=${enc(notiz)}`, { cache: 'no-store' }).catch(() => null);
    if (!s || zu) return;
    if (s.status === 404) { zeigeStand('Diese Notiz liegt nicht mehr im Notizbuch. Der Text bleibt hier stehen.', true); return; }
    const d = await s.json().catch(() => null); if (!d?.stand || d.stand === stand) return;
    const n = await fetch(`${API}/notiz?buch=${enc(buch)}&notiz=${enc(notiz)}`, { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (!n || zu || n.stand === stand) return;
    uebernehmen(n);
    if (normal(modell) !== normal(gespeichert)) await einmal();   // zusammengeführt: gleich speichern
  }
  let fragt = false;   // höchstens eine Nachfrage auf einmal, auch wenn die Engine langsam antwortet
  const horchen = setInterval(() => { if (fragt || !notiz || zu || document.hidden) return; fragt = true; nachher(pruefen).finally(() => { fragt = false; }); }, HORCHEN_MS);

  // ── Leiste ──
  const zeileUm = (pos) => [modell.lastIndexOf('\n', pos - 1) + 1, (() => { const e = modell.indexOf('\n', pos); return e < 0 ? modell.length : e; })()];
  function umschliessen(m) {
    let [a, b] = auswahl(); const sel = modell.slice(a, b);
    if (modell.slice(a - m.length, a) === m && modell.slice(b, b + m.length) === m) { merken(); modell = modell.slice(0, a - m.length) + sel + modell.slice(b + m.length); zeichnen(a - m.length, b - m.length); spaeter(); return; }
    if (sel.startsWith(m) && sel.endsWith(m) && sel.length >= 2 * m.length) return ersetzen(a, b, sel.slice(m.length, -m.length), a, b - 2 * m.length);
    while (sel && /\s$/.test(modell.slice(a, b))) b--;
    const innen = modell.slice(a, b);
    ersetzen(a, b, m + innen + m, a + m.length, a + m.length + innen.length);
  }
  function zeilenPraefix(p, nummer = false) {
    const [a, b] = auswahl(), [z0] = zeileUm(a), [, z1] = zeileUm(b), alt = modell.slice(z0, z1).split('\n');
    const hat = (z) => (nummer ? /^\s*\d{1,3}[.)]\s+/.test(z) : z.startsWith(p)), alle = alt.every(hat);
    const neu = alt.map((z, i) => { const ohne = z.replace(/^(#{1,3}\s+|>\s?|\s*(?:[-*•+]|\d{1,3}[.)])\s+(\[[ xX]\]\s+)?)/, ''); return alle ? ohne : (nummer ? `${i + 1}. ` : p) + ohne; }).join('\n');
    ersetzen(z0, z1, neu, z0 + neu.length);
  }
  const TUN = {
    fett: () => umschliessen('**'), kursiv: () => umschliessen('*'), weg: () => umschliessen('~~'), mark: () => umschliessen('=='),
    titel: () => zeilenPraefix('## '), liste: () => zeilenPraefix('- '), nummer: () => zeilenPraefix('', true), aufgabe: () => zeilenPraefix('- [ ] '), zitat: () => zeilenPraefix('> '),
    code: () => { const [a, b] = auswahl(); if (modell.slice(a, b).includes('\n')) { const [z0] = zeileUm(a), [, z1] = zeileUm(b); const t = '```\n' + modell.slice(z0, z1) + '\n```'; ersetzen(z0, z1, t, z0 + t.length); } else umschliessen('`'); },
    link: () => { const [a, b] = auswahl(), t = modell.slice(a, b) || 'Link'; ersetzen(a, b, `[${t}](https://)`, a + t.length + 3 + 8); },
    linie: () => { const [, e] = zeileUm(auswahl()[1]); const t = (e === 0 || modell[e - 1] === '\n' ? '' : '\n') + '---\n'; ersetzen(e, e, t, e + t.length); },
  };
  const leiste = el.querySelector('.nb-leiste');
  leiste.onmousedown = (ev) => { if (!ev.target.closest('.vl-nz-mehr')) ev.preventDefault(); };   // Auswahl im Text bleibt beim Klick auf die Leiste
  leiste.onclick = (ev) => {
    if (ev.target.closest('.nb-plus')) return menueUm();
    const m = ev.target.closest('.vl-nz-mehr'); if (m) { const r = m.getBoundingClientRect(); o.mehr?.(r.left, r.bottom + 4); return; }
    const b = ev.target.closest('[data-tun]'); if (!b) return; feld.focus(); TUN[b.dataset.tun]();
  };

  // ── Einfügen: PDF, Bild oder Foto, Tabelle, Formel ──
  const menue = el.querySelector('.nb-menue'), dateiWahl = el.querySelector('.nb-datei');
  let wahlStelle = 0;
  function menueUm(auf = menue.hidden) {
    if (!auf) { menue.hidden = true; return; }
    const k = el.querySelector('.nb-plus').getBoundingClientRect(), b = el.getBoundingClientRect();
    menue.style.left = `${k.left - b.left}px`; menue.style.top = `${k.bottom - b.top + 4}px`; menue.hidden = false;
  }
  menue.onmousedown = (ev) => ev.preventDefault();
  menue.onclick = (ev) => { const b = ev.target.closest('[data-ein]'); if (!b) return; menueUm(false); einfuegen(b.dataset.ein); };
  const menueZu = (ev) => { if (!menue.hidden && !ev.target.closest('.nb-menue, .nb-plus')) menueUm(false); };
  document.addEventListener('mousedown', menueZu, true);
  function einfuegen(art) {
    if (art === 'pdf' || art === 'bild') { wahlStelle = auswahl()[0]; dateiWahl.accept = art === 'pdf' ? 'application/pdf' : 'image/*'; dateiWahl.value = ''; dateiWahl.click(); return; }
    feld.focus();
    if (art === 'tabelle') return blockEinfuegen('| Spalte 1 | Spalte 2 | Spalte 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |', [2, 10]);
    if (art === 'formel') return blockEinfuegen('$$\\frac{a}{b}$$', [2, 13]);
  }
  dateiWahl.onchange = () => { const f = [...dateiWahl.files]; if (f.length) dateienRein(f, wahlStelle); };
  function blockEinfuegen(block, innen = null, pos = auswahl()[0]) {
    const [z0, z1] = zeileUm(Math.min(pos, modell.length)), leer = !modell.slice(z0, z1).trim(), vorn = leer ? '' : '\n', basis = (leer ? z0 : z1) + vorn.length;
    const [a, b] = innen ? [basis + innen[0], basis + innen[1]] : [basis + block.length, basis + block.length];
    ersetzen(leer ? z0 : z1, z1, vorn + block, a, b);
    return basis + block.length;
  }
  async function dateienRein(dateien, pos) {
    for (const d of dateien) {
      const zeit = new Date().toLocaleString('de-AT', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/[.,:]\s?/g, '-');
      const name = d.name && !/^image\.\w+$/i.test(d.name) ? d.name : `Foto ${zeit}${ENDUNG[d.type] ?? '.png'}`;
      zeigeStand(`Fügt ${name} ein …`);
      let r; try { r = await fetch(`${API}/anhang?buch=${enc(buch)}&name=${enc(name)}`, { method: 'POST', body: d }).then((x) => x.json()); } catch (e) { r = { fehler: e.message }; }
      if (!r.ok) { zeigeStand(`Nicht eingefügt: ${r.fehler ?? 'unbekannter Fehler'}`, true); continue; }
      pos = blockEinfuegen(`![${r.titel.replace(/[[\]]/g, '')}](${r.pfad.replace(/ /g, '%20')})`, null, pos);
    }
  }

  // ── Tabelle als Raster ──
  const zeilenNr = (pos) => modell.slice(0, pos).split('\n').length - 1;
  const anfangVon = (Z, nr) => Z.slice(0, nr).reduce((s, z) => s + z.length + 1, 0);
  function block(nr) { const Z = modell.split('\n'); let a = nr, b = nr; while (a > 0 && TABELLE_ZEILE.test(Z[a - 1])) a--; while (b + 1 < Z.length && TABELLE_ZEILE.test(Z[b + 1])) b++; return { Z, a, b }; }
  function tabelle(was, nr, hier = false) {
    const { Z, a, b } = block(nr), n = Math.max(1, Z[nr].split('|').length - 2);
    merken();
    if (was === 'zeile') {
      let nach = hier ? nr : b; if (TRENN.test(Z[nach + 1] ?? '')) nach++;
      Z.splice(nach + 1, 0, '|' + '  |'.repeat(n)); modell = Z.join('\n'); const p = anfangVon(Z, nach + 1) + 2; zeichnen(p, p);
    } else {
      for (let k = a; k <= b; k++) Z[k] = Z[k].replace(/\s+$/, '') + (TRENN.test(Z[k]) ? ' --- |' : '  |');
      modell = Z.join('\n'); const p = anfangVon(Z, nr) + Z[nr].length - 2; zeichnen(p, p);
    }
    spaeter();
  }
  function zelleSpringen(pos, richtung) {
    const { Z, a, b } = block(zeilenNr(pos)), zellen = [];
    for (let k = a; k <= b; k++) {
      if (TRENN.test(Z[k])) continue;
      const s0 = anfangVon(Z, k), z = Z[k], striche = [...z.matchAll(/\|/g)].map((m) => m.index);
      for (let j = 0; j + 1 < striche.length; j++) { const roh = z.slice(striche[j] + 1, striche[j + 1]), vorn = roh.length - roh.trimStart().length, inhalt = roh.trim(); const von = s0 + striche[j] + 1; zellen.push({ von, bis: s0 + striche[j + 1], a: inhalt ? von + vorn : von + Math.min(1, roh.length), e: inhalt ? von + vorn + inhalt.length : von + Math.min(1, roh.length) }); }
    }
    const jetzt = zellen.findIndex((c) => pos >= c.von && pos <= c.bis), ziel = jetzt + richtung;
    if (ziel >= zellen.length) return tabelle('zeile', b, true);
    const c = zellen[Math.max(0, ziel)]; setzen(c.a, c.e);
  }

  // ── Bild groß, PDF im eigenen Programm ──
  function gross(pfad, titel) {
    const g = document.createElement('div'); g.className = 'vl-gross';
    g.innerHTML = `<img src="${esc(anhangUrl(buch, pfad))}" alt="">${titel ? `<div class="vl-gross-titel">${esc(titel)}</div>` : ''}`;
    const weg = () => { g.remove(); document.removeEventListener('keydown', taste, true); };
    const taste = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); weg(); } };
    g.onclick = weg; document.addEventListener('keydown', taste, true); document.body.append(g);
  }

  // ── Tasten ──
  feld.addEventListener('keydown', (ev) => {
    const cmd = ev.metaKey || ev.ctrlKey;
    if (ev.key === 'Escape' || (ev.key === 'Enter' && cmd)) { ev.preventDefault(); feld.blur(); return; }
    if (cmd && !ev.altKey) {
      const k = ev.key.toLowerCase();
      if (k === 'b') { ev.preventDefault(); TUN.fett(); return; }
      if (k === 'i') { ev.preventDefault(); TUN.kursiv(); return; }
      if (k === 'z') { ev.preventDefault(); ev.shiftKey ? zurueck(vor, rueck) : zurueck(rueck, vor); return; }
      if (k === 'y') { ev.preventDefault(); zurueck(vor, rueck); return; }
      if (k === 's') { ev.preventDefault(); sichern(); return; }
    }
    if (ev.isComposing) return;
    const [ta] = auswahl(), tz = modell.slice(...zeileUm(ta)), inTabelle = TABELLE_ZEILE.test(tz) && !TRENN.test(tz);
    if (inTabelle && ev.key === 'Tab') { ev.preventDefault(); zelleSpringen(ta, ev.shiftKey ? -1 : 1); return; }
    if (inTabelle && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); tabelle('zeile', zeilenNr(ta), true); return; }
    if (inTabelle && (ev.key === 'Backspace' || ev.key === 'Delete')) { const [a, b] = auswahl(); if (a === b && ((ev.key === 'Backspace' && modell[a - 1] === '|') || (ev.key === 'Delete' && modell[a] === '|'))) { ev.preventDefault(); return; } }
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const [a, b] = auswahl(), [z0] = zeileUm(a), vorher = modell.slice(z0, a), m = vorher.match(LISTE_RE);
      if (m && vorher.length === m[0].length && b === zeileUm(a)[1]) return ersetzen(z0, b, '', z0);
      let weiter = '';
      if (m) weiter = m[1] + (m[3] ? `${+m[3] + 1}${m[4]}` : m[2]) + m[5] + (m[6] ? '[ ] ' : '');
      else if (/^>\s?/.test(vorher)) weiter = '> ';
      return ersetzen(a, b, '\n' + weiter);
    }
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const [a] = auswahl(), [z0] = zeileUm(a);
      if (ev.shiftKey) { if (modell.startsWith('  ', z0)) ersetzen(z0, z0 + 2, '', Math.max(z0, a - 2)); }
      else if (LISTE_RE.test(modell.slice(z0))) ersetzen(z0, z0, '  ', a + 2); else ersetzen(a, auswahl()[1], '  ');
      return;
    }
    if (ev.key === ' ' || ev.key === 'Backspace' || ev.key === 'Delete') { merken(); neuZeichnen = true; }
  });
  feld.addEventListener('input', (ev) => {
    if (ev.isComposing) return;
    const [a, b] = auswahl(); modell = lesen();
    if (neuZeichnen || ['insertFromPaste', 'deleteByCut', 'insertFromDrop', 'historyUndo', 'historyRedo'].includes(ev.inputType) || !feld.querySelector('.z')) { neuZeichnen = false; zeichnen(a, b); }
    feld.classList.toggle('leer', !modell);
    spaeter();
  });
  feld.addEventListener('compositionend', () => { const [a, b] = auswahl(); modell = lesen(); zeichnen(a, b); spaeter(); });
  feld.addEventListener('paste', (ev) => { const f = [...(ev.clipboardData?.files ?? [])]; ev.preventDefault(); if (f.length) { dateienRein(f, auswahl()[0]); return; } const t = (ev.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n'); const [a, b] = auswahl(); ersetzen(a, b, t); });
  feld.addEventListener('dragover', (ev) => { if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault(); });
  feld.addEventListener('drop', (ev) => { const f = [...(ev.dataTransfer?.files ?? [])]; if (f.length) { ev.preventDefault(); const r = document.caretRangeFromPoint?.(ev.clientX, ev.clientY); dateienRein(f, r && feld.contains(r.startContainer) ? stelleVon(r.startContainer, r.startOffset) : modell.length); return; } const t = ev.dataTransfer?.getData('text/plain'); if (!t) return; ev.preventDefault(); const [a, b] = auswahl(); ersetzen(a, b, t); });
  feld.addEventListener('blur', () => { if (zu) return; modell = lesen(); zeichnen(); sichern(); });   // beim Verlassen formatiert und gespeichert
  feld.addEventListener('mousedown', (ev) => { if (ev.target.closest('.nb-tplus, .nb-anhang, .nb-bild')) ev.preventDefault(); });
  feld.addEventListener('click', (ev) => {
    const an = ev.target.closest('.nb-anhang'); if (an) { ev.preventDefault(); window.open(anhangUrl(buch, an.dataset.pfad), '_blank'); return; }
    const bi = ev.target.closest('.nb-bild'); if (bi) { ev.preventDefault(); gross(bi.dataset.pfad, bi.dataset.titel); return; }
    const tb = ev.target.closest('[data-tab]'); if (tb) { ev.preventDefault(); tabelle(tb.dataset.tab, +tb.dataset.zeile); return; }
    const k = ev.target.closest('.nb-kasten'); if (!k) return;
    ev.preventDefault(); merken(); const [a, b] = auswahl(); modell = aufgabeUmschalten(modell, +k.dataset.zeile); zeichnen(a, b); spaeter();
  });
  el.querySelector('.nb-papier').addEventListener('mousedown', (ev) => { if (ev.target.classList.contains('nb-papier') || ev.target === datumEl) { ev.preventDefault(); feld.focus(); setzen(modell.length); } });   // unter dem Text: ans Ende

  // Fenster in den Hintergrund: sofort speichern. Seite geht zu: direkt mit keepalive schicken, nicht hinter die Warteschlange (die läuft dann nicht mehr)
  const weg = () => { if (document.hidden) sichern(); };
  const ende = () => {
    const t = normal(modell); if (zu || (notiz ? t === normal(gespeichert) : !t)) return;
    fetch(`${API}/notiz`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ buch, notiz, text: t, basis: notiz ? stand : null }) }).catch(() => {});
  };
  document.addEventListener('visibilitychange', weg); addEventListener('pagehide', ende);

  zeichnen(); datumZeigen(); zeigeStand(notiz ? 'Gespeichert' : '');
  return {
    text: () => modell,
    notiz: () => notiz,
    stand: () => stand,
    sichern,
    fokus(ende = true) { feld.focus(); if (ende) setzen(modell.length); },
    suche(w, { springen = false } = {}) { worte = w ?? []; markieren(springen); },
    // Verlassen: zuerst speichern, dann aufräumen. Ergebnis: { notiz, stand, text, leer }
    async schliessen() {
      if (zu) return { notiz, stand, text: normal(modell), leer: !normal(modell) };
      modell = lesen(); const ok = await sichern(); zu = true;
      clearInterval(horchen); clearTimeout(warte); document.removeEventListener('mousedown', menueZu, true);
      document.removeEventListener('visibilitychange', weg); removeEventListener('pagehide', ende);
      globalThis.CSS?.highlights?.delete('vl-nz-treffer');
      return { ok, notiz, stand, text: normal(modell), leer: !normal(modell) };
    },
  };
}

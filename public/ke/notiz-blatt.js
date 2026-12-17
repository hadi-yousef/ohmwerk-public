// übernehmen und wenn man Del macht dann aufgehoben, z. B. **xx** fett, dann **xx* nicht mehr fett“).
// Ein Blatt über der Seite, ein einziges Schreibfeld. Gespeichert wird der reine Text (Markdown); angezeigt wird er mit liveHtml():
// Zeichen der Formatierung bleiben blass sichtbar, der Text dazwischen ist formatiert. Neu gezeichnet wird nach Leertaste, Eingabetaste,
// Löschen, Einfügen, Ausschneiden, Leiste und beim Verlassen – beim normalen Tippen nicht (Umlaute und tote Tasten bleiben ungestört).
// Eigene Rückgängig-Liste (⌘Z, ⇧⌘Z), weil das Neuzeichnen die des Browsers leert.
// Entwurf C: Knopf „Einfügen“ (PDF, Bild oder Foto, Tabelle, Formel), Dateien auch hineinziehen oder mit ⌘V, Tabellen als Raster
// (Tab springt in die nächste Zelle, ↩ macht eine Zeile, + Zeile / + Spalte), „S. 82“ öffnet rechts daneben die Seite im Skript des Fachs.
// Der Agent-Chat bleibt nutzbar und kann hineinschreiben (tools/notiz.mjs): Das Blatt fragt alle 1,5 s nach und übernimmt seine Änderung.
//   blattOeffnen({ marke, titel, unterzeile, kurs, datum, fach, text, speichern(text) → Promise<string|null> (Fehlertext), zu(text), extern(notiz) })
import { sym } from './symbole.js';
import { esc, toast } from './zustand.js';
import { liveHtml, aufgabeUmschalten, formelHtml, FORMEL_CSS, anhangUrl, seiteUrl, TABELLE_ZEILE, TRENN } from './notiz-format.js';
import { api } from './kern.js';

const LEISTE = [['bold', 'Fett (⌘B)', 'fett'], ['italic', 'Kursiv (⌘I)', 'kursiv'], ['strikethrough', 'Durchgestrichen', 'weg'], ['highlighter', 'Markieren', 'mark'], '|',
  ['heading-2', 'Überschrift', 'titel'], ['list', 'Liste', 'liste'], ['list-ordered', 'Nummern', 'nummer'], ['list-todo', 'Aufgabe', 'aufgabe'], ['text-quote', 'Zitat', 'zitat'],
  ['code', 'Code oder Formel', 'code'], ['link', 'Link', 'link'], ['minus', 'Linie', 'linie']];
const UMSCHLAG = { fett: '**', kursiv: '*', weg: '~~', mark: '==' };
// Wo die Engine Skripte sucht: Ordner aus ihrer Einstellung (GET /api/app/education/skript → gesucht), dazu immer die Anhänge des Kurses
export const gesuchtIn = (orte) => {
  const l = [...(Array.isArray(orte) ? orte.filter((o) => typeof o === 'string' && o.trim()) : []), 'den Anhängen des Kurses'];
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} und ${l.at(-1)}` : l[0];
};
const EINFUEGEN = [['pdf', sym('file-text'), 'PDF', 'auch hineinziehen'], ['bild', sym('image'), 'Bild oder Foto', '⌘V'], ['tabelle', sym('grid-2x2'), 'Tabelle', '3 × 3'], ['formel', '<span class="fx">√x</span>', 'Formel', '$$ … $$']];
const PRAEFIX = { titel: '## ', liste: '- ', aufgabe: '- [ ] ', zitat: '> ' };
const LISTE_RE = /^(\s*)([-*•+]|(\d{1,3})([.)]))(\s+)(\[( |x|X)\]\s+)?/;

export function blattOeffnen({ marke = '', titel = '', unterzeile = '', kurs = '', datum = '', fach = '', text = '', speichern, zu, extern }) {
  const grund = document.createElement('div');
  grund.className = 'nblatt-grund';
  grund.innerHTML = `<div class="nblatt" role="dialog" aria-modal="true" aria-label="Notiz ${esc(titel)}">
    <div class="nb-kopf">${marke}<b>${esc(titel)}</b><span>${esc(unterzeile)}</span><span class="nb-frei"></span><button class="nb-x" type="button" title="Schließen (Esc)">${sym('x')}</button></div>
    <div class="nb-leiste">${LEISTE.map((x) => (x === '|' ? '<span class="nb-trenn"></span>' : `<button type="button" class="nb-k" data-tun="${x[2]}" title="${x[1]}" tabindex="-1">${sym(x[0])}</button>`)).join('')}
<span class="nb-trenn"></span><button type="button" class="nb-plus" title="PDF, Bild, Tabelle oder Formel einfügen" tabindex="-1">${sym('plus')}<span>Einfügen</span></button>
      <span class="nb-frei"></span><small>**fett** · *kursiv* · ## Titel · - Liste · | Tabelle | · $$Formel$$ · S. 82</small></div>
    <div class="nb-menue" hidden>${EINFUEGEN.map(([art, s, name, tipp]) => `<button type="button" data-ein="${art}">${s}<span>${name}</span><small>${tipp}</small></button>`).join('')}</div>
    <div class="nb-mitte"><div class="nb-papier"><div class="nb-text" contenteditable="true" spellcheck="true" lang="de" role="textbox" aria-multiline="true" data-leer="Was wurde an diesem Tag gemacht? Themen, Aufgaben, Hausübung, was offen blieb …"></div></div><aside class="nb-daneben" hidden></aside></div>
    <input type="file" class="nb-datei" accept="application/pdf,image/*" multiple hidden>
    <div class="nb-fuss"><small class="nb-stand">${text ? 'Gespeichert' : 'Wird beim Schreiben gespeichert'}</small><button class="kn haupt nb-fertig" type="button">Fertig</button></div></div>`;
  document.body.append(grund);
  const feld = grund.querySelector('.nb-text'), stand = grund.querySelector('.nb-stand');
  let modell = text.replace(/\r\n?/g, '\n'), gespeichert = modell, warte = 0, neuZeichnen = false, zuGemacht = false, schliesst = false, warnte = false, meldete = false;
  const rueck = [], vor = [];

  // ── Text und Schreibmarke ↔ Anzeige ──
  const zeilen = () => [...feld.children];
  // Text der Anzeige: je Zeile ein Kind; geschützte Leerzeichen, die WebKit beim Tippen einsetzt, werden wieder normale
  const lesen = () => (feld.children.length ? [...feld.childNodes].map((n) => n.textContent).join('\n') : feld.textContent).replace(/\u00a0/g, ' ').replace(/\u200b/g, '');
  function stelleVon(knoten, versatz) {   // Zeichen vor (knoten, versatz) im ganzen Text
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
  function punkt(pos) {   // (knoten, versatz) zu einer Stelle im Text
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
    feld.innerHTML = liveHtml(modell); feld.classList.toggle('leer', !modell);
    for (const f of feld.querySelectorAll('.nb-formel')) f.attachShadow({ mode: 'open' }).innerHTML = FORMEL_CSS + formelHtml(f.dataset.f);   // im Schatten: kein Text in der Zeile
    for (const i of feld.querySelectorAll('.nb-anhang img, .nb-bild img')) i.onerror = () => i.closest('[data-pfad]')?.classList.add('fehlt');
    if (a !== undefined) setzen(a, b);
  }

  // ── Ändern (über das Modell, mit Rückgängig) ──
  const merken = () => { rueck.push([modell, ...auswahl()]); if (rueck.length > 300) rueck.shift(); vor.length = 0; };
  function ersetzen(a, b, einsatz, markeA = a + einsatz.length, markeB = markeA) { merken(); modell = modell.slice(0, a) + einsatz + modell.slice(b); zeichnen(markeA, markeB); spaeter(); }
  function zurueck(liste, gegen) { const x = liste.pop(); if (!x) return; gegen.push([modell, ...auswahl()]); modell = x[0]; zeichnen(x[1], x[2]); spaeter(); }

  // Speichern 700 ms nach der letzten Änderung, beim Schließen sofort
  function spaeter() { stand.textContent = '…'; clearTimeout(warte); warte = setTimeout(sichern, 700); }
  let stempel = 0;   // zählt Speichervorgänge: Eine Nachfrage, die vor einem Speichern losging, zählt nicht (sonst käme der alte Text zurück)
  async function sichern() {
    clearTimeout(warte); stempel++;
    const t = modell.replace(/\u200b/g, '');
    if (t.trim() === gespeichert.trim()) { stand.textContent = t.trim() ? 'Gespeichert' : 'Wird beim Schreiben gespeichert'; return true; }
    const fehler = await speichern(t); stempel++; if (fehler) { stand.textContent = 'Nicht gespeichert: ' + fehler; if (!meldete) { meldete = true; toast('Notiz nicht gespeichert: ' + fehler, 5000); } return false; }   // einmal je Fehlerlauf, nicht bei jedem Versuch
    gespeichert = t; meldete = false; stand.textContent = t.trim() ? 'Gespeichert' : 'Notiz gelöscht'; return true;
  }

  // ── Leiste ──
  const zeileUm = (pos) => [modell.lastIndexOf('\n', pos - 1) + 1, (() => { const e = modell.indexOf('\n', pos); return e < 0 ? modell.length : e; })()];
  function umschliessen(m) {
    let [a, b] = auswahl(); const sel = modell.slice(a, b);
    if (modell.slice(a - m.length, a) === m && modell.slice(b, b + m.length) === m) { merken(); modell = modell.slice(0, a - m.length) + sel + modell.slice(b + m.length); zeichnen(a - m.length, b - m.length); spaeter(); return; }   // schon da: aufheben
    if (sel.startsWith(m) && sel.endsWith(m) && sel.length >= 2 * m.length) return ersetzen(a, b, sel.slice(m.length, -m.length), a, b - 2 * m.length);
    while (sel && /\s$/.test(modell.slice(a, b))) b--;   // Leerzeichen am Ende der Auswahl bleiben draußen
    const innen = modell.slice(a, b);
    ersetzen(a, b, m + innen + m, a + m.length, a + m.length + innen.length);
  }
  function zeilenPraefix(p, nummer = false) {
    const [a, b] = auswahl(), [z0] = zeileUm(a), [, z1] = zeileUm(b), alt = modell.slice(z0, z1).split('\n');
    const hat = (z) => (nummer ? /^\s*\d{1,3}[.)]\s+/.test(z) : z.startsWith(p));
    const alle = alt.every(hat);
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
  grund.querySelector('.nb-leiste').onmousedown = (ev) => ev.preventDefault();   // Auswahl im Text bleibt beim Klick auf die Leiste
  grund.querySelector('.nb-leiste').onclick = (ev) => { if (ev.target.closest('.nb-plus')) return menueUm(); const b = ev.target.closest('[data-tun]'); if (!b) return; feld.focus(); TUN[b.dataset.tun](); };

  // ── Einfügen: PDF, Bild oder Foto, Tabelle, Formel ──
  const menue = grund.querySelector('.nb-menue'), dateiWahl = grund.querySelector('.nb-datei'), blattEl = grund.querySelector('.nblatt');
  let wahlStelle = 0;
  function menueUm(auf = menue.hidden) {
    if (!auf) { menue.hidden = true; return; }
    const k = grund.querySelector('.nb-plus').getBoundingClientRect(), b = blattEl.getBoundingClientRect();
    menue.style.left = `${k.left - b.left}px`; menue.style.top = `${k.bottom - b.top + 4}px`; menue.hidden = false;
  }
  menue.onmousedown = (ev) => ev.preventDefault();
  menue.onclick = (ev) => { const b = ev.target.closest('[data-ein]'); if (!b) return; menueUm(false); einfuegen(b.dataset.ein); };
  grund.addEventListener('mousedown', (ev) => { if (!menue.hidden && !ev.target.closest('.nb-menue, .nb-plus')) menueUm(false); });
  function einfuegen(art) {
    if (art === 'pdf' || art === 'bild') {
      if (!kurs) { stand.textContent = 'Anhänge gibt es nur in Kurs-Notizen'; return; }
      wahlStelle = auswahl()[0]; dateiWahl.accept = art === 'pdf' ? 'application/pdf' : 'image/*'; dateiWahl.value = ''; dateiWahl.click(); return;
    }
    feld.focus();
    if (art === 'tabelle') return blockEinfuegen('| Spalte 1 | Spalte 2 | Spalte 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |', [2, 10]);
    if (art === 'formel') return blockEinfuegen('$$\\frac{a}{b}$$', [2, 13]);
  }
  dateiWahl.onchange = () => { const f = [...dateiWahl.files]; if (f.length) dateienRein(f, wahlStelle); };
  // Ein Block auf eigener Zeile: in die leere Zeile an der Schreibmarke, sonst darunter. innen: was danach markiert ist (im Block gezählt)
  function blockEinfuegen(block, innen = null, pos = auswahl()[0]) {
    const [z0, z1] = zeileUm(Math.min(pos, modell.length)), leer = !modell.slice(z0, z1).trim(), vor = leer ? '' : '\n', basis = (leer ? z0 : z1) + vor.length;
    const [a, b] = innen ? [basis + innen[0], basis + innen[1]] : [basis + block.length, basis + block.length];
    ersetzen(leer ? z0 : z1, z1, vor + block, a, b);
    return basis + block.length;
  }
  const ENDUNG = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/heic': '.heic', 'image/gif': '.gif', 'image/webp': '.webp', 'application/pdf': '.pdf' };
  async function dateienRein(dateien, pos) {
    if (!kurs) { stand.textContent = 'Anhänge gibt es nur in Kurs-Notizen'; return; }
    for (const d of dateien) {
      const zeit = new Date().toLocaleString('de-AT', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).replace(/[.,:]\s?/g, '-');
      const name = d.name && !/^image\.\w+$/i.test(d.name) ? d.name : `Foto ${zeit}${ENDUNG[d.type] ?? '.png'}`;
      stand.textContent = `Fügt ${name} ein …`;
      let r; try { r = await fetch(`/api/app/education/anhang?kurs=${encodeURIComponent(kurs)}&name=${encodeURIComponent(name)}`, { method: 'POST', body: d }).then((x) => x.json()); } catch (e) { r = { fehler: e.message }; }
      if (!r.ok) { stand.textContent = `Nicht eingefügt: ${r.fehler ?? 'unbekannter Fehler'}`; continue; }
      pos = blockEinfuegen(`![${r.titel.replace(/[[\]]/g, '')}](${r.pfad.replace(/ /g, '%20')})`, null, pos);
      if (/\.pdf$/i.test(r.pfad)) danebenPdf(r.pfad, r.titel);
    }
  }

  // ── Tabelle als Raster ──
  const zeilenNr = (pos) => modell.slice(0, pos).split('\n').length - 1;
  const anfangVon = (Z, nr) => Z.slice(0, nr).reduce((s, z) => s + z.length + 1, 0);
  function block(nr) { const Z = modell.split('\n'); let a = nr, b = nr; while (a > 0 && TABELLE_ZEILE.test(Z[a - 1])) a--; while (b + 1 < Z.length && TABELLE_ZEILE.test(Z[b + 1])) b++; return { Z, a, b }; }
  // was: zeile (unter der Tabelle, mit hier=true unter dieser Zeile) oder spalte (rechts an jede Zeile)
  function tabelle(was, nr, hier = false) {
    const { Z, a, b } = block(nr), n = Math.max(1, Z[nr].split('|').length - 2);
    merken();
    if (was === 'zeile') {
      let nach = hier ? nr : b; if (TRENN.test(Z[nach + 1] ?? '')) nach++;   // unter dem Kopf erst nach der Trennzeile
      Z.splice(nach + 1, 0, '|' + '  |'.repeat(n)); modell = Z.join('\n'); const p = anfangVon(Z, nach + 1) + 2; zeichnen(p, p);
    } else {
      for (let k = a; k <= b; k++) Z[k] = Z[k].replace(/\s+$/, '') + (TRENN.test(Z[k]) ? ' --- |' : '  |');
      modell = Z.join('\n'); const p = anfangVon(Z, nr) + Z[nr].length - 2; zeichnen(p, p);
    }
    spaeter();
  }
  // Tab: in die nächste Zelle (ihr Inhalt wird markiert), nach der letzten kommt eine neue Zeile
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

  // ── Daneben: PDF, Bild oder die Seite im Skript des Fachs (Entwurf C) ──
  const dan = grund.querySelector('.nb-daneben');
  let neben = null;   // { art: pdf | bild | skript | wahl, pfad, titel, seite, seiten, versatz, gedruckt, auswahl }
  const enc = encodeURIComponent, roh = (p) => { try { return decodeURIComponent(p); } catch { return p; } };
  function danebenZu() { neben = null; dan.hidden = true; dan.innerHTML = ''; blattEl.classList.remove('mit-daneben'); }
  async function danebenPdf(pfad, titel, seite = 1) {
    neben = { art: 'pdf', pfad, titel, seite, seiten: 0 }; malen();
    const i = await api(`/api/app/education/pdfinfo?pfad=${enc(roh(pfad))}`).catch(() => ({}));
    if (neben?.pfad === pfad) { neben.seiten = i.seiten ?? 0; malen(); }
  }
  function danebenBild(pfad, titel) { neben = { art: 'bild', pfad, titel }; malen(); }
  async function danebenSkript(gedruckt, wechseln = false) {
    const d = await api(`/api/app/education/skript?kurs=${enc(kurs)}&fach=${enc(fach)}`).catch(() => null);
    if (!d) { stand.textContent = 'Skript nicht erreichbar'; return; }
    neben = !d.skript || wechseln ? { art: 'wahl', gedruckt, auswahl: d.auswahl, aktuell: d.skript?.pfad, gesucht: d.gesucht } : { art: 'skript', ...d.skript, gedruckt };
    malen();
  }
  const knopf = (k, s, t) => `<button type="button" class="nbd-k" data-nbd="${k}" title="${t}">${sym(s)}</button>`;
  const nav = (mitte) => `<span class="nbd-nav"><button type="button" data-nbd="vor" title="Vorige Seite">‹</button><span>${esc(mitte)}</span><button type="button" data-nbd="weiter" title="Nächste Seite">›</button></span>`;
  function malen() {
    if (!neben) return danebenZu();
    blattEl.classList.add('mit-daneben'); dan.hidden = false;
    const n = neben;
    if (n.art === 'wahl') {
      dan.innerHTML = `<div class="nbd-kopf">${sym('book-open')}<b>Welches Skript gehört zu diesem Fach?</b><span class="nb-frei"></span>${knopf('zu', 'x', 'Schließen')}</div>
        <div class="nbd-wahl">${n.auswahl.length ? n.auswahl.map((s) => `<button type="button" data-wahl="${esc(s.pfad)}"${s.pfad === n.aktuell ? ' class="on"' : ''}>${sym('file-text')}<span>${esc(s.titel)}</span></button>`).join('') : `<p class="nbd-tipp">Keine Skripte gefunden (gesucht in ${esc(gesuchtIn(n.gesucht))}).</p>`}
        <p class="nbd-tipp">„S. ${n.gedruckt}“ meint die gedruckte Seite. Auf welcher PDF-Seite sie steht, sucht die Engine selbst. Die Wahl gilt für dieses Fach.</p></div>`;
      return;
    }
    let seite = 1, kopf = n.titel || 'PDF', unter = '', mitte = '';
    if (n.art === 'skript') { seite = n.gedruckt + n.versatz; unter = n.versatz ? `PDF-Seite ${seite}` : ''; mitte = nav(`S. ${n.gedruckt}`); }
    if (n.art === 'pdf') { seite = n.seite; unter = n.seiten ? `Seite ${n.seite} von ${n.seiten}` : ''; mitte = n.seiten > 1 ? nav(`${n.seite} / ${n.seiten}`) : ''; }
    if (n.art === 'bild') kopf = n.titel || 'Bild';
    const src = n.art === 'bild' ? anhangUrl(n.pfad) : seiteUrl(n.pfad, seite, 1600);
    dan.innerHTML = `<div class="nbd-kopf">${sym(n.art === 'skript' ? 'book-open' : n.art === 'bild' ? 'image' : 'file-text')}<b>${esc(kopf)}</b><span class="nbd-unter">${esc(unter)}</span><span class="nb-frei"></span>${mitte}${n.art === 'skript' ? knopf('wechseln', 'folder-open', 'Anderes Skript wählen') : ''}${knopf('auf', 'external-link', 'Im eigenen Programm öffnen')}${knopf('zu', 'x', 'Schließen')}</div>
      <div class="nbd-seite"><img src="${esc(src)}" alt=""></div>`;
    const img = dan.querySelector('.nbd-seite img');
    img.onerror = () => img.replaceWith(Object.assign(document.createElement('p'), { className: 'nbd-fehler', textContent: n.art === 'skript' ? `Seite ${n.gedruckt} gibt es in diesem Skript nicht.` : 'Die Datei lässt sich nicht anzeigen.' }));
  }
  dan.addEventListener('click', async (ev) => {
    const w = ev.target.closest('[data-wahl]');
    if (w) {
      w.disabled = true; w.insertAdjacentHTML('beforeend', '<small>sucht die Seiten …</small>');
      const r = await api('/api/app/education/skript', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kurs, fach, pfad: w.dataset.wahl }) }).catch((e) => ({ fehler: e.message }));
      if (r.ok && neben) { neben = { art: 'skript', ...r.skript, gedruckt: neben.gedruckt }; malen(); } else stand.textContent = 'Skript nicht gemerkt: ' + (r.fehler ?? '');
      return;
    }
    const k = ev.target.closest('[data-nbd]')?.dataset.nbd; if (!k || !neben) return;
    if (k === 'zu') return danebenZu();
    if (k === 'wechseln') return danebenSkript(neben.gedruckt, true);
    if (k === 'auf') return window.open(anhangUrl(neben.pfad), '_blank');
    const d = k === 'weiter' ? 1 : -1;
    if (neben.art === 'skript') neben.gedruckt = Math.max(1, Math.min((neben.seiten || 1e5) - neben.versatz, neben.gedruckt + d));
    if (neben.art === 'pdf') neben.seite = Math.max(1, Math.min(neben.seiten || 1, neben.seite + d));
    malen();
  });

  // ── Tasten ──
  feld.addEventListener('keydown', (ev) => {
    const cmd = ev.metaKey || ev.ctrlKey;
    if (ev.key === 'Escape' || (ev.key === 'Enter' && cmd)) { ev.preventDefault(); schliessen(); return; }
    if (cmd && !ev.altKey) {
      const k = ev.key.toLowerCase();
      if (k === 'b') { ev.preventDefault(); TUN.fett(); return; }
      if (k === 'i') { ev.preventDefault(); TUN.kursiv(); return; }
      if (k === 'z') { ev.preventDefault(); ev.shiftKey ? zurueck(vor, rueck) : zurueck(rueck, vor); return; }
      if (k === 'y') { ev.preventDefault(); zurueck(vor, rueck); return; }
    }
    if (ev.isComposing) return;
    const [ta] = auswahl(), tz = modell.slice(...zeileUm(ta)), inTabelle = TABELLE_ZEILE.test(tz) && !TRENN.test(tz);
    if (inTabelle && ev.key === 'Tab') { ev.preventDefault(); zelleSpringen(ta, ev.shiftKey ? -1 : 1); return; }
    if (inTabelle && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); tabelle('zeile', zeilenNr(ta), true); return; }
    if (inTabelle && (ev.key === 'Backspace' || ev.key === 'Delete')) {   // die Striche zwischen den Zellen bleiben
      const [a, b] = auswahl(); if (a === b && ((ev.key === 'Backspace' && modell[a - 1] === '|') || (ev.key === 'Delete' && modell[a] === '|'))) { ev.preventDefault(); return; }
    }
    if (ev.key === 'Enter') {   // neue Zeile; Listen gehen weiter, ein leerer Punkt beendet sie
      ev.preventDefault();
      const [a, b] = auswahl(), [z0] = zeileUm(a), vorher = modell.slice(z0, a), m = vorher.match(LISTE_RE);
      if (m && vorher.length === m[0].length && b === zeileUm(a)[1]) return ersetzen(z0, b, '', z0);
      let weiter = '';
      if (m) weiter = m[1] + (m[3] ? `${+m[3] + 1}${m[4]}` : m[2]) + m[5] + (m[6] ? '[ ] ' : '');
      else if (/^>\s?/.test(vorher)) weiter = '> ';
      return ersetzen(a, b, '\n' + weiter);
    }
    if (ev.key === 'Tab') {   // Einzug in Listen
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
  feld.addEventListener('paste', (ev) => { const f = [...(ev.clipboardData?.files ?? [])]; if (f.length) { ev.preventDefault(); dateienRein(f, auswahl()[0]); return; } ev.preventDefault(); const t = (ev.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n'); const [a, b] = auswahl(); ersetzen(a, b, t); });
  feld.addEventListener('dragover', (ev) => { if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault(); });
  feld.addEventListener('drop', (ev) => { const f = [...(ev.dataTransfer?.files ?? [])]; if (f.length) { ev.preventDefault(); const r = document.caretRangeFromPoint?.(ev.clientX, ev.clientY); dateienRein(f, r && feld.contains(r.startContainer) ? stelleVon(r.startContainer, r.startOffset) : modell.length); return; } const t = ev.dataTransfer?.getData('text/plain'); if (!t) return; ev.preventDefault(); const [a, b] = auswahl(); ersetzen(a, b, t); });
  feld.addEventListener('blur', () => { if (zuGemacht) return; modell = lesen(); zeichnen(); });   // beim Verlassen ist alles formatiert
  feld.addEventListener('mousedown', (ev) => { if (ev.target.closest('.nb-tplus, .nb-anhang, .nb-bild')) ev.preventDefault(); });   // Schreibmarke bleibt
  feld.addEventListener('click', (ev) => {   // Kästchen „[ ]“ hakt ab; PDF, Bild und „S. 82“ öffnen daneben; + Zeile, + Spalte
    const an = ev.target.closest('.nb-anhang'); if (an) { ev.preventDefault(); danebenPdf(an.dataset.pfad, an.dataset.titel); return; }
    const bi = ev.target.closest('.nb-bild'); if (bi) { ev.preventDefault(); danebenBild(bi.dataset.pfad, bi.dataset.titel); return; }
    const tb = ev.target.closest('[data-tab]'); if (tb) { ev.preventDefault(); tabelle(tb.dataset.tab, +tb.dataset.zeile); return; }
    const se = ev.target.closest('.nb-seite'); if (se && getSelection().isCollapsed && kurs) { danebenSkript(+se.dataset.seite); return; }
    const k = ev.target.closest('.nb-kasten'); if (!k) return;
    ev.preventDefault(); merken(); const [a, b] = auswahl(); modell = aufgabeUmschalten(modell, +k.dataset.zeile); zeichnen(a, b); spaeter();
  });

  // ── Schließen ──
  async function schliessen() {
    if (zuGemacht || schliesst) return; schliesst = true;
    modell = lesen(); const ok = await sichern();
    if (!ok && !warnte) { warnte = true; schliesst = false; stand.textContent = 'Nicht gespeichert – die Engine antwortet nicht. Noch einmal schließen verwirft den Text.'; return; }   // erster Versuch bleibt offen, der zweite schließt
    zuGemacht = true;
    grund.remove(); document.removeEventListener('keydown', fensterTaste, true); clearInterval(horchen); delete document.body.dataset.notiz;
    zu?.(gespeichert);
  }
  const fensterTaste = (ev) => { if (ev.key === 'Escape' && !feld.contains(ev.target) && !ev.target.closest?.('.agk')) { ev.preventDefault(); schliessen(); } };   // Esc im Agent-Chat schließt nur den Chat
  document.addEventListener('keydown', fensterTaste, true);
  grund.querySelector('.nb-x').onclick = schliessen;
  grund.querySelector('.nb-fertig').onclick = schliessen;
  grund.addEventListener('mousedown', (ev) => { if (ev.target === grund) schliessen(); });
  grund.querySelector('.nb-papier').addEventListener('mousedown', (ev) => { if (ev.target.classList.contains('nb-papier')) { ev.preventDefault(); feld.focus(); setzen(modell.length); } });   // unter dem Text: ans Ende

  // ── Der Agent schreibt mit: body.dataset.notiz sagt dem Agent-Chat, welche Notiz offen ist ──
  if (kurs && datum) document.body.dataset.notiz = `${kurs}|${datum}|${fach}`;
  async function nachfragen() {
    if (!kurs || !datum || zuGemacht) return;
    const s0 = stempel; let r; try { r = await api(`/api/app/education/notiz?kurs=${encodeURIComponent(kurs)}&datum=${encodeURIComponent(datum)}&fach=${encodeURIComponent(fach)}`); } catch { return; }
    if (s0 !== stempel || zuGemacht || typeof r.text !== 'string' || r.text.trim() === gespeichert.trim()) return;
    const sauber = modell.replace(/\u200b/g, '').trim() === gespeichert.trim(), alt = gespeichert.trim();
    let neu = r.text, satz = 'Vom Agenten ergänzt';
    if (!sauber) {
      if (alt && r.text.startsWith(alt)) neu = modell.trimEnd() + r.text.slice(alt.length); else satz = 'Vom Agenten geändert (⌘Z holt deine Fassung zurück)';
    }
    const fokus = document.activeElement === feld, [a, b] = fokus ? auswahl() : [modell.length, modell.length];
    rueck.push([modell, a, b]); vor.length = 0;
    modell = neu; gespeichert = r.text; stempel++;
    if (fokus) zeichnen(Math.min(a, modell.length), Math.min(b, modell.length)); else zeichnen();
    stand.textContent = satz; extern?.({ text: r.text, geaendert: r.geaendert });
    if (neu.trim() !== r.text.trim()) spaeter();   // zusammengelegt: gleich speichern
  }
  const horchen = setInterval(nachfragen, 1500);

  zeichnen(); feld.focus(); setzen(modell.length);
  return { schliessen, text: () => lesen() };
}

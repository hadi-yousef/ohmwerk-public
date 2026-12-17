// Bereich Lernen: zuerst alle Kurse als Karten (Entwurf C), eine leere Karte importiert Kurs oder Lernplan (Datei wählen oder
// hineinziehen, Vorschau, Übernehmen), Antippen öffnet den Kurs, Rechtsklick legt ihn in den Papierkorb. Im Kurs: Fächer, Themen zum Abhaken
// (Haken = Video fertig), Kurstage mit Notiz je Tag. Daten /api/app/education (nur lokal, privat); Import, Entfernen und
// Notizen über POST /api/app/education/import | entfernen | notiz. Gleiche Quelle, gleiche Regeln wie die Lernpfade.
// Bau-Kurse (art 'bau' in der Kursdatei): eigene Ansicht als Bautagebuch, siehe „Bau-Kurs“ unten.
import { api } from './kern.js';
import { sym } from './symbole.js';
import { esc, fragBlatt } from './zustand.js';
import { menueAuf } from './kontextmenue.js';
import { notizHtml, anhangUrl } from './notiz-format.js';
import { blattOeffnen } from './notiz-blatt.js';

const DATUM = new Intl.DateTimeFormat('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
const tag = (d) => DATUM.format(new Date(d + 'T12:00:00'));
const STATUS = { idee: 'Idee', geruest: 'Gerüst', geprueft: 'Quellen geprüft', skript: 'Skript', film: 'Film in Arbeit', fertig: 'Video fertig', veroeffentlicht: 'veröffentlicht' };
let D = null, kursId = null, fach = null, timer = 0, wurzel = null, offen = null;   // offen = Schlüssel „datum|fach“ der Notiz, die gerade bearbeitet wird
let imp = null, zahlZeit = 0, blatt = null; const neu = new Set();   // imp = laufender Import { name, inhalt, laedt, vorschau, fehler, titel, ziel }; blatt = offene Notiz (notiz-blatt.js); neu = in dieser Sitzung importiert
let gross = null; const btScroll = {}, DAUER = new Map();   // gross = Bild oder Video groß (Bau-Kurs); btScroll = Scrollstand je Bau-Kurs; DAUER = Länge je Video-Adresse
const kursVon = () => D?.kurse.find((x) => x.id === kursId) ?? null;

export async function lernenZeigen(el) {
  wurzel = el; clearInterval(timer);
  el.innerHTML = '<div class="lade">Lade Kurse …</div>';
  await laden();
  timer = setInterval(() => { if (!wurzel?.isConnected) clearInterval(timer); else if (!offen && !imp && !gross) laden(); }, 15000);   // neue Haken erscheinen von selbst, nicht beim Schreiben und nicht über einem laufenden Video
}
export const lernenEnde = () => { clearInterval(timer); blatt?.schliessen(); blatt = null; gross?.zu(); wurzel = null; offen = null; imp = null; };
async function laden() { try { D = await api('/api/app/education'); zahlSetzen(); } catch { D = null; } zeichnen(); }

// Zahl der Kurse in der Seitenleiste („Alle Kurse“), höchstens alle 30 s nachgefragt
export function kursZahl() {
  if (Date.now() - zahlZeit > 30000) { zahlZeit = Date.now(); api('/api/app/education').then((d) => { if (!wurzel) D = d; zahlSetzen(d.kurse.length); }).catch(() => {}); }
  return D ? String(D.kurse.length) : '';
}
function zahlSetzen(n = D?.kurse.length) { const z = document.querySelector('[data-g="lernen"] .n'); if (z && n !== undefined) z.textContent = n; }

function zeichnen() {
  const el = wurzel; if (!el) return;
  if (!D) { el.innerHTML = `<div class="leerzustand">${sym('graduation-cap')}<b>Kurse nicht lesbar</b><p>Die Engine antwortet nicht. Gleich noch einmal versuchen.</p></div>`; return; }
  const k = kursVon();
  if (!k) return uebersicht(el);
  if (k.art === 'bau') return bauTagebuch(el, k);
  if (!k.faecher.length) { el.innerHTML = `${kursKopf(k, 'keine Fächer')}<div class="leerzustand">${sym('graduation-cap')}<b>Dieser Kurs hat keine Fächer</b><p>In der Datei standen nur Termine ohne Fach. Ein Lernplan mit Fächern und Themen lässt sich dazu importieren.</p></div>`; zurueckAn(el); return; }
  const heute = D.heute, fachHeute = k.termine.find((t) => t.datum === heute)?.fach, naechster = (f) => f.termine.find((t) => t.datum >= heute);
  const fachKommt = k.termine.find((t) => t.datum > heute && t.fach)?.fach;   // „kommend“: das Fach, das als Nächstes dran ist
  const alle = k.faecher.flatMap((f) => f.themen), fertig = alle.filter((t) => t.erledigt).length;
  const wahl = k.faecher.find((f) => f.id === fach) ?? k.faecher.find((f) => f.id === fachHeute) ?? k.faecher[0];
  const n = wahl.themen.length, e = wahl.themen.filter((t) => t.erledigt).length;
  const stundenText = (h) => { const z = Math.round(h * 10) / 10; return `${String(z).replace('.', ',')} ${z === 1 ? 'Stunde' : 'Stunden'}`; };   // eine Nachkommastelle, Komma, Einzahl
  const std = wahl.termine.reduce((a, t) => { const [h0, m0] = t.von.split(':').map(Number), [h1, m1] = t.bis.split(':').map(Number); return a + (h1 * 60 + m1 - h0 * 60 - m0) / 60; }, 0);
  const fl = [...k.faecher].sort((a, b) => (naechster(a)?.datum ?? '9').localeCompare(naechster(b)?.datum ?? '9'));
  el.innerHTML = `${kursKopf(k, `${fertig} von ${alle.length} Themen mit Video`)}
    <div class="lernen"><div>${fl.map((f) => { const z = f.themen.length, d = f.themen.filter((t) => t.erledigt).length, nx = naechster(f);
      return `<button class="li fach${f === wahl ? ' on' : ''}${f.id === fachHeute ? ' heute' : ''}${f.id === fachKommt ? ' kommt' : ''}" data-f="${esc(f.id)}"><span><b>${esc(f.titel)}</b><small>${nx ? 'nächster Kurstag ' + tag(nx.datum) : f.termine.length ? 'alle Kurstage vorbei' : 'ohne Kurstage'}</small></span><span class="n">${z ? `${d}/${z}` : '–'}</span></button>`; }).join('')}</div>
    <div><div class="lkopf"><p>${[k.titel, k.ort].filter(Boolean).map(esc).join(' · ')}</p><h1>${esc(wahl.titel)}</h1>
      <div class="lkacheln"><div><b>${e}/${n}</b><small>Themen mit Video</small></div><div><b>${wahl.termine.length}</b><small>Kurstage · ${stundenText(std)}</small></div><div><b>${naechster(wahl) ? tag(naechster(wahl).datum) : '—'}</b><small>nächster Kurstag</small></div></div></div>
      <h2>Themen · abgehakt, sobald das Video fertig ist</h2>
      ${n ? wahl.themen.map((t) => `<div class="lzeile${t.erledigt ? ' erledigt' : ''}"><span class="h">${t.erledigt ? sym('check') : ''}</span><span class="t">${esc(t.titel)}<small>${[t.kurstag ? 'Kurstag ' + tag(t.kurstag) : '', t.film ? 'Video ' + esc(t.film) : '', t.quellen ? `${t.quellen} interne Quellen` : ''].filter(Boolean).join(' · ')}</small></span><span class="ca">${STATUS[t.status] ?? esc(t.status)}</span></div>`).join('') : '<div class="hinweis">Noch keine Themen – sie kommen parallel zu den Kurstagen dazu.</div>'}
      <h2>Kurstage · ${esc(wahl.titel)}${mitNotiz(k, wahl) ? ` · ${mitNotiz(k, wahl)} mit Notiz` : ''}</h2>
      ${wahl.termine.length ? `<table class="termine">${kurstage(k, wahl, heute)}</table>` : '<div class="hinweis">Keine Kurstage – das Fach kommt aus einem Lernplan.</div>'}</div></div>`;
  zurueckAn(el);
  el.querySelector('.lernen > div:first-child').onclick = (ev) => { const b = ev.target.closest('.fach'); if (b) { fach = b.dataset.f; zeichnen(); } };
  const tab = el.querySelector('table.termine'); if (!tab) return;
  for (const v of tab.querySelectorAll('.nansicht')) v.classList.toggle('lang', v.scrollHeight > v.clientHeight + 2);   // lange Notiz läuft unten weich aus
  tab.onclick = (ev) => { const z = ev.target.closest('[data-n]'); if (!z || ev.target.closest('a')) return; blattAuf(z.dataset.n); };
  tab.onkeydown = (ev) => { const z = ev.target.closest?.('tr[data-n]'); if (z && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); blattAuf(z.dataset.n); } };
}

// Kurstage des Fachs; unter dem letzten Block eines Tages steht seine Notiz (ein Tag kann zwei Blöcke im selben Fach haben)
const schluessel = (t) => `${t.datum}|${t.fach ?? ''}`;
const mitNotiz = (k, f) => new Set(f.termine.map(schluessel).filter((s) => k.notizen?.[s]?.text)).size;
// Markierung je Kurstag: vorbei und kommend in Blau, heute orange, der nächste Tag des Fachs kräftig
const TAG_MS = 864e5, abstand = (von, bis) => Math.round((new Date(bis + 'T12:00:00') - new Date(von + 'T12:00:00')) / TAG_MS);
function marke(datum, heute, naechster) {
  if (datum < heute) return `<span class="lst vorbei">${sym('check')}vorbei</span>`;
  if (datum === heute) return '<span class="lst heute">heute</span>';
  const d = abstand(heute, datum), wann = d === 1 ? 'morgen' : d < 14 ? `in ${d} Tagen` : d < 63 ? `in ${Math.round(d / 7)} Wochen` : `in ${Math.round(d / 30.4)} Monaten`;
  return `<span class="lst kommend${naechster ? ' naechster' : ''}">${wann}</span>`;
}
function kurstage(k, wahl, heute) {
  const naechster = wahl.termine.find((t) => t.datum > heute)?.datum;
  return wahl.termine.map((t, i) => {
    const s = schluessel(t), letzter = wahl.termine[i + 1]?.datum !== t.datum, erster = wahl.termine[i - 1]?.datum !== t.datum, n = k.notizen?.[s]?.text ?? '', war = t.datum <= heute;
    const zeile = `<tr class="${t.datum < heute ? 'vorbei' : t.datum === heute ? 'heute' : 'kommend'}${t.datum === naechster ? ' naechster' : ''}" data-n="${esc(s)}" tabindex="0" title="${n ? 'Notiz bearbeiten' : 'Notiz zu diesem Tag schreiben'}">
      <td class="st">${erster ? marke(t.datum, heute, t.datum === naechster) : ''}</td><td>${tag(t.datum)}</td><td>${t.von}–${t.bis}</td><td>${esc(t.gegenstand)}</td><td class="nz">${letzter && !n && war ? 'Notiz' : letzter && n ? sym('file-text') : ''}</td></tr>`;
    if (!letzter) return zeile;
    return n ? zeile + `<tr class="notiz" data-n="${esc(s)}" title="Notiz bearbeiten"><td colspan="5"><div class="nansicht">${notizHtml(n)}</div></td></tr>` : zeile;
  }).join('');
}

// Notiz als großes Blatt öffnen (Entwurf A ohne Teilung): schreibt beim Tippen, zeichnet nach dem Schließen neu
function blattAuf(s) {
  const k = kursVon(); if (!k || blatt) return;
  const [datum, fachId] = s.split('|'), T = k.termine.filter((t) => t.datum === datum && (t.fach ?? '') === fachId), f = k.faecher.find((x) => x.id === fachId);
  const naechster = k.termine.find((t) => t.datum > D.heute && (t.fach ?? '') === fachId)?.datum;
  offen = s;
  blatt = blattOeffnen({ marke: marke(datum, D.heute, datum === naechster), titel: tag(datum), unterzeile: [T.map((t) => `${t.von}–${t.bis}`).join(', '), f?.titel ?? T[0]?.gegenstand].filter(Boolean).join(' · '),
    kurs: k.id, datum, fach: fachId, extern: (n) => { k.notizen ??= {}; if (n.text) k.notizen[s] = n; else delete k.notizen[s]; }, text: k.notizen?.[s]?.text ?? '', speichern: (text) => notizSichern(k, s, text), zu: () => { blatt = null; offen = null; zeichnen(); } });
}
// Speichert eine Notiz (leer = löschen). Gibt null zurück oder einen Satz, warum es nicht ging; der Text bleibt dann im Blatt stehen.
async function notizSichern(k, s, text) {
  const [datum, fachId] = s.split('|'); text = text.trim();
  try {
    const r = await api('/api/app/education/notiz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kurs: k.id, datum, fach: fachId, text }) });
    if (!r.ok) return r.fehler ?? 'unbekannt';
    k.notizen ??= {}; if (text) k.notizen[s] = r.notiz; else delete k.notizen[s];
    return null;
  } catch { return 'Die Engine antwortet nicht. Der Text bleibt hier stehen.'; }
}

// ── Kopf im Kurs: zurück zu allen Kursen ──
const kursKopf = (k, rest) => `<div class="kopfzeile-l"><button class="lzurueck" type="button" title="Alle Kurse">${sym('chevron-left')}Alle Kurse</button><b>${esc(k.bereichTitel ?? k.titel)}</b><span>${esc(rest)}</span></div>`;
function zurueckAn(el) { el.querySelector('.lzurueck').onclick = () => { kursId = null; fach = null; zeichnen(); }; }

// ── Übersicht: Kurse als Karten (Entwurf C) ──
const KURZ = new Intl.DateTimeFormat('de-AT', { day: '2-digit', month: '2-digit', year: 'numeric' });
const kurzTag = (d) => KURZ.format(new Date(d + 'T12:00:00'));
const FORMAT = { wifi: 'WIFI-Export', tabelle: 'Tabelle', kalender: 'Kalender', engine: 'Kursdatei einer Engine', liste: 'Liste' };
const slug = (t) => String(t).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const mehr = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

function karte(k) {
  if (k.art === 'bau') return bauKarte(k);
  const heute = D.heute, T = k.termine.filter((t) => t.fach), tage = new Set(T.map((t) => t.datum)).size, nx = T.find((t) => t.datum >= heute);
  const themen = k.faecher.reduce((a, f) => a + f.themen.length, 0), notizen = Object.values(k.notizen ?? {}).filter((n) => n.text).length;
  const oben = neu.has(k.id) ? '<small class="neu-tag">neu importiert</small>' : `<small>${esc(k.ort || (tage ? 'Kurs' : 'Lernplan'))}</small>`;
  const mitte = tage ? `${mehr(tage, 'Kurstag', 'Kurstage')} · ${mehr(k.faecher.length, 'Fach', 'Fächer')}` : `${mehr(themen, 'Thema', 'Themen')} · ${mehr(k.faecher.length, 'Fach', 'Fächer')}`;
  const unten = [nx ? (nx.datum === heute ? '<span class="heute">heute Kurstag</span>' : 'nächster Kurstag ' + tag(nx.datum)) : tage ? 'alle Kurstage vorbei' : '', notizen ? mehr(notizen, 'Notiz', 'Notizen') : ''].filter(Boolean).join(' · ');
  return `<button class="lkarte" type="button" data-k="${esc(k.id)}">${oben}<b>${esc(k.bereichTitel ?? k.titel)}</b><span class="z">${mitte}</span><span class="u">${unten}</span></button>`;
}

function uebersicht(el) {
  const K = D.kurse;
  el.innerHTML = `<div class="kopfzeile-l"><b>Lernen</b><span>${K.length ? mehr(K.length, 'Kurs', 'Kurse') : 'noch kein Kurs'}</span></div>
    <div class="lkurse"><div class="lkarten">${K.map(karte).join('')}<button class="lkarte neu${imp ? ' auf' : ''}" type="button" data-neu>${sym('plus')}<b>Kurs oder Lernplan importieren</b><small>Datei hierher ziehen oder antippen</small></button></div>
      ${imp ? importFeld(K.length) : K.length ? '' : `<p class="lerklaer">Stundenplan als Tabelle (Datum, Von, Bis, Fach), Kalender (.ics) aus Outlook, Google oder dem Schulportal, WIFI-Export oder ein Lernplan mit Fächern und Themen. Notizen schreibst du danach direkt an die Kurstage.</p>`}
      <input type="file" class="ldateiwahl" hidden accept=".csv,.tsv,.txt,.md,.ics,.json,text/csv,text/calendar,text/plain"></div>`;
  const wahl = el.querySelector('.ldateiwahl'), flaeche = el.querySelector('.lkurse');
  wahl.onchange = () => { if (wahl.files[0]) datei(wahl.files[0]); };
  el.querySelector('.lkarten').onclick = (ev) => { const b = ev.target.closest('.lkarte'); if (!b) return; if (b.dataset.neu !== undefined) { wahl.value = ''; wahl.click(); return; } kursId = b.dataset.k; fach = null; offen = null; zeichnen(); };
  el.querySelector('.lkarten').oncontextmenu = (ev) => { const b = ev.target.closest('.lkarte[data-k]'); if (!b) return; ev.preventDefault(); const k = D.kurse.find((x) => x.id === b.dataset.k);
    // Erfundene Beispiele (k.beispiel, in der Vorlage aus beispiele/lernen) lehnt der Server mit 409 ab: dort kein Papierkorb im Menü (keine toten Knöpfe)
    menueAuf(ev.clientX, ev.clientY, [{ text: 'Öffnen', icon: 'folder-open', tun: () => { kursId = k.id; fach = null; zeichnen(); } },
      ...(k.beispiel ? [] : ['-', { text: 'In den Papierkorb legen …', icon: 'trash-2', rot: true, tun: () => entfernen(k) }])]); };
  flaeche.ondragover = (ev) => { ev.preventDefault(); flaeche.classList.add('zieht'); };
  flaeche.ondragleave = (ev) => { if (!flaeche.contains(ev.relatedTarget)) flaeche.classList.remove('zieht'); };
  flaeche.ondrop = (ev) => { ev.preventDefault(); flaeche.classList.remove('zieht'); const f = ev.dataTransfer?.files?.[0]; if (f) datei(f); };
  if (!imp) return;
  const feld = el.querySelector('.limport');
  feld.querySelector('[data-andere]').onclick = () => { wahl.value = ''; wahl.click(); };
  feld.querySelector('[data-abbrechen]').onclick = () => { imp = null; zeichnen(); };
  const titel = feld.querySelector('[data-titel]'), ziel = feld.querySelector('[data-ziel]');
  if (titel) { titel.oninput = () => { imp.titel = titel.value; }; titel.onkeydown = (ev) => { if (ev.key === 'Enter') uebernehmen(); if (ev.key === 'Escape') { imp = null; zeichnen(); } }; }
  if (ziel) ziel.onchange = () => { imp.ziel = ziel.value; feld.querySelector('.lname').hidden = !!ziel.value; };
  feld.querySelector('[data-uebernehmen]').onclick = uebernehmen;
  // unter die Import-Karte setzen, so weit es die Breite erlaubt (Entwurf C)
  const karteNeu = el.querySelector('.lkarte.neu'), gitter = el.querySelector('.lkarten');
  const platz = Math.min(gitter.clientWidth, 1100) - feld.offsetWidth;
  feld.style.marginLeft = Math.max(0, Math.min(karteNeu.offsetLeft - gitter.offsetLeft, platz)) + 'px';
  feld.scrollIntoView({ block: 'nearest' });
}

function importFeld(n) {
  const v = imp.vorschau, kurs = v?.art === 'kurs';
  const was = imp.laedt ? 'wird gelesen …' : imp.fehler ? 'nicht erkannt' : `${kurs ? (v.format === 'wifi' || v.format === 'engine' ? FORMAT[v.format] : (v.format === 'kalender' ? 'Kalender' : 'Stundenplan als Tabelle')) : 'Lernplan als ' + FORMAT[v.format]} erkannt · ${kurs ? mehr(v.termine, 'Termin', 'Termine') : mehr(v.themen, 'Thema', 'Themen')}`;
  const kachel = (b, s) => `<div><b>${b}</b><small>${s}</small></div>`;
  let inhalt = '';
  if (imp.fehler) inhalt = `<p class="lfehler">${esc(imp.fehler)}</p>`;
  else if (v) {
    const ziele = !kurs && D.kurse.length ? `<label>Wohin?</label><select data-ziel><option value="">Als eigener Lernplan</option>${D.kurse.map((k) => `<option value="${esc(k.id)}"${imp.ziel === k.id ? ' selected' : ''}>Zu „${esc(k.bereichTitel ?? k.titel)}“ dazu</option>`).join('')}</select>` : '';
    inhalt = `${ziele}<div class="lname"${!kurs && imp.ziel ? ' hidden' : ''}><label>Name des ${kurs ? 'Kurses' : 'Lernplans'}</label><input data-titel value="${esc(imp.titel ?? v.titel)}" spellcheck="false"></div>
      <div class="lkacheln">${kurs ? kachel(v.termine, v.termine === 1 ? 'Termin' : 'Termine') + (v.von ? kachel(kurzTag(v.von), 'bis ' + kurzTag(v.bis)) : '') + kachel(v.faecher.length, v.faecher.length === 1 ? 'Fach' : 'Fächer')
        : kachel(v.themen, v.themen === 1 ? 'Thema' : 'Themen') + kachel(v.faecher.length, v.faecher.length === 1 ? 'Fach' : 'Fächer')}</div>
      <p class="lfaecher">${v.faecher.slice(0, 8).map((f) => esc(f.titel)).join(' · ')}${v.faecher.length > 8 ? ` · und ${v.faecher.length - 8} weitere` : ''}</p>
      ${v.hinweise?.length ? `<p class="lwarn">${v.hinweise.map(esc).join(' ')}</p>` : ''}
      <p class="lhinweis">${kurs ? 'Je Fach entsteht ein leerer Lernplan. Themen kannst du später dazu importieren, Notizen schreibst du direkt an die Kurstage.' : 'Die Themen erscheinen je Fach zum Abhaken. Fächer mit gleichem Namen werden zusammengelegt, doppelte Themen bleiben einmal.'}</p>`;
  }
  return `<div class="limport"><div class="ldatei">${sym('file-text')}<span><b>${esc(imp.name)}</b><small>${was}</small></span><button class="kn" type="button" data-andere>Andere Datei</button></div>
    ${inhalt}<div class="akt"><button class="kn" type="button" data-abbrechen>Abbrechen</button><button class="kn haupt" type="button" data-uebernehmen${v && !imp.laedt ? '' : ' disabled'}>Übernehmen</button></div></div>`;
}

const base64 = (buf) => { const u = new Uint8Array(buf); let t = ''; for (let i = 0; i < u.length; i += 0x8000) t += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(t); };
async function datei(f) {
  imp = { name: f.name, laedt: true }; zeichnen();
  if (f.size > 3e6) { imp = { name: f.name, fehler: 'Die Datei ist zu groß (höchstens 3 MB).' }; zeichnen(); return; }
  try {
    imp.inhalt = base64(await f.arrayBuffer());
    const r = await api('/api/app/education/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: f.name, inhalt: imp.inhalt }) });
    if (!r.ok) imp = { name: f.name, fehler: r.fehler ?? 'Die Datei ließ sich nicht lesen.' };
    else {
      imp.laedt = false; imp.vorschau = r.vorschau; imp.titel = r.vorschau.titel;
      if (r.vorschau.art === 'lernplan') {   // Vorschlag: der Kurs mit den meisten gleichnamigen Fächern
        const namen = new Set(r.vorschau.faecher.map((x) => slug(x.titel)));
        const best = D.kurse.map((k) => [k.id, k.faecher.filter((x) => namen.has(slug(x.titel)) || namen.has(x.id)).length]).sort((a, b) => b[1] - a[1])[0];
        imp.ziel = best && best[1] ? best[0] : '';
      }
    }
  } catch { imp = { name: f.name, fehler: 'Die Engine antwortet nicht. Gleich noch einmal versuchen.' }; }
  if (wurzel) zeichnen();
}
async function uebernehmen() {
  if (!imp?.vorschau || imp.laedt) return;
  const knopf = wurzel?.querySelector('[data-uebernehmen]'); if (knopf) { knopf.disabled = true; knopf.textContent = 'Übernehme …'; }
  try {
    const r = await api('/api/app/education/import', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: imp.name, inhalt: imp.inhalt, speichern: true, titel: imp.titel ?? '', kurs: imp.vorschau.art === 'lernplan' ? imp.ziel || null : null }) });
    if (!r.ok) { imp.fehler = r.fehler ?? 'Nicht übernommen.'; imp.vorschau = null; zeichnen(); return; }
    neu.add(r.kurs); imp = null; zahlZeit = 0; await laden();
  } catch { imp.fehler = 'Die Engine antwortet nicht. Nichts übernommen.'; imp.vorschau = null; zeichnen(); }
}
// Blatt statt confirm und alert (F-209): Klappt es nicht, bleibt das Blatt offen und sagt, warum.
function entfernen(k) {
  const notizen = Object.values(k.notizen ?? {}).filter((n) => n.text).length;
  fragBlatt({ titel: `„${k.bereichTitel ?? k.titel}“ in den Papierkorb?`, knopf: 'In den Papierkorb',
    text: `Die Lernpläne der Fächer${notizen ? ` und ${mehr(notizen, 'Notiz', 'Notizen')}` : ''} kommen mit. Aus dem Papierkorb lässt sich alles zurückholen.`,
    tun: async () => {
      const r = await api('/api/app/education/entfernen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kurs: k.id }) })
        .catch(() => ({ fehler: 'Die Engine antwortet nicht. Nichts entfernt.' }));
      if (!r.ok) throw new Error(r.fehler?.startsWith('Die Engine') ? r.fehler : 'Nicht entfernt: ' + (r.fehler ?? 'unbekannt'));
      neu.delete(k.id); zahlZeit = 0; await laden();
    } });
}

// ── Bau-Kurs als Bautagebuch ──
// Alle Schritte untereinander von 0 bis zum fertigen Stück: je Schritt die große Nummer, Titel, Zeit, Stand, Befund, Bilder (aus der Notiz) und Videos,
// „Ganzen Schritt lesen“ öffnet das Notizblatt. Oben „Jetzt“, unten gestrichelt der nächste Schritt, rechts die Sprungleiste. Antippen zeigt groß.
// Kursdatei: art 'bau', jetzt { text, schritt, titel? }, naechster { titel, text? }; je Fach stand (erledigt | wartet | laeuft), standText, befund,
// videos [{ pfad: 'ausgabe/….mp4', titel, poster? }] – Videos bleiben in ausgabe/ (nicht im Git) und kommen über /datei/. Eintragen: tools/kurs-schritt.mjs.
const KURZTAG = new Intl.DateTimeFormat('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit' });
const kurzTag2 = (d) => KURZTAG.format(new Date(d + 'T12:00:00'));
const BILD_RE = /!\[([^\]\n]*)\]\(((?:anhaenge|ausgabe)\/[^\s)]+)\)/g;
const STAND = { erledigt: ['st-ok', 'check', 'erledigt'], wartet: ['st-wartet', 'clock', 'wartet'], laeuft: ['st-laeuft', 'loader', 'läuft'] };   // eigene Klassen: .laeuft gibt es in engine.css schon (Liste laufender Vorgänge)
const ohneNr = (t) => String(t ?? '').replace(/^\d+\s*·\s*/, '');
const schritte = (k) => k.faecher.map((f, i) => ({ f, nr: Number(/^s(\d+)-/.exec(f.id)?.[1] ?? i) })).sort((a, b) => a.nr - b.nr);
const standHtml = (f) => { const s = STAND[f.stand]; return s ? `<span class="bt-st ${s[0]}">${sym(s[1])}${esc(f.standText || s[2])}</span>` : ''; };
const dauerText = (s) => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function zeitText(f) {
  const a = f.termine[0], z = f.termine.at(-1); if (!a) return '';
  return a.datum === z.datum ? `${kurzTag2(a.datum)} · ${a.von}–${z.bis}` : `${kurzTag2(a.datum)} – ${kurzTag2(z.datum)}`;
}
// Bilder eines Schritts aus seinen Notizen (ohne PDF und ohne die Vorschaubilder der Videos), dahinter die Videos
function bauMedien(k, f) {
  const videos = (f.videos ?? []).filter((v) => v?.pfad), poster = new Set(videos.map((v) => v.poster).filter(Boolean)), bilder = [];
  for (const t of f.termine) for (const m of (k.notizen?.[schluessel(t)]?.text ?? '').matchAll(BILD_RE))
    if (!/\.pdf$/i.test(m[2]) && !poster.has(m[2]) && !bilder.some((b) => b.pfad === m[2])) bilder.push({ pfad: m[2], titel: m[1] });
  return [...bilder, ...videos.map((v) => ({ ...v, video: true }))];
}
const kachel = (m, i, rest) => m.video
  ? `<button type="button" class="bt-m bt-vid" data-m="${i}" title="Abspielen">${m.poster ? `<img src="${esc(anhangUrl(m.poster))}" alt="" loading="lazy">` : `<video src="${esc(anhangUrl(m.pfad))}#t=0.5" preload="metadata" muted playsinline></video>`}<i>${sym('play')}</i><b>${esc(m.titel || 'Video')}</b><em data-dauer="${esc(anhangUrl(m.pfad))}"></em>${rest}</button>`
  : `<button type="button" class="bt-m" data-m="${i}" title="Groß ansehen"><img src="${esc(anhangUrl(m.pfad))}" alt="${esc(m.titel)}" loading="lazy">${rest}</button>`;

function bauTagebuch(el, k) {
  const S = schritte(k);
  if (!S.length) { el.innerHTML = `${kursKopf(k, 'noch kein Schritt')}<div class="leerzustand">${sym('hammer')}<b>Noch kein Schritt</b><p>Der erste Schritt kommt mit tools/kurs-schritt.mjs dazu.</p></div>`; zurueckAn(el); return; }
  const block = ({ f, nr }) => {
    const M = bauMedien(k, f), mitText = f.termine.filter((t) => k.notizen?.[schluessel(t)]?.text), t = mitText.at(-1) ?? f.termine.at(-1);
    return `<section class="bt-schritt" data-s="${esc(f.id)}"><div class="bt-nr">${nr}</div><div class="bt-inhalt">
      <div class="bt-kopf"><h2>${esc(ohneNr(f.titel))}</h2><span>${zeitText(f)}</span></div>${standHtml(f)}${f.befund ? `<p>${esc(f.befund)}</p>` : ''}
      ${M.length ? `<div class="bt-medien">${M.slice(0, 4).map((m, i) => kachel(m, i, i === 3 && M.length > 4 ? `<span class="bt-rest">+${M.length - 4}</span>` : '')).join('')}</div>` : ''}
      ${t ? `<button type="button" class="bt-mehr" data-n="${esc(schluessel(t))}">${mitText.length ? 'Ganzen Schritt lesen' : 'Notiz schreiben'}${sym('chevron-right')}</button>` : ''}</div></section>`;
  };
  const j = k.jetzt?.text ? k.jetzt : null, jNr = S.find((s) => s.f.id === j?.schritt)?.nr, weiter = k.naechster?.titel ? S.at(-1).nr + 1 : null;
  el.innerHTML = `${kursKopf(k, [mehr(S.length, 'Schritt', 'Schritte'), k.ort].filter(Boolean).join(' · '))}<div class="bt-rahmen"><div class="bt-rolle"><div class="bt-spalte">
      ${j ? `<div class="bt-jetzt">${sym('clock')}<div><b>${esc(j.titel || 'Jetzt: wartet auf dich')}</b><p>${esc(j.text)}</p></div>${jNr !== undefined ? `<button type="button" class="bt-knopf" data-zu="${esc(j.schritt)}">Zu Schritt ${jNr}</button>` : ''}</div>` : ''}
      ${S.map(block).join('')}
      ${weiter !== null ? `<section class="bt-schritt naechst"><div class="bt-nr">${weiter}</div><div class="bt-inhalt"><div class="bt-kopf"><h2>${esc(k.naechster.titel)}</h2></div>${k.naechster.text ? `<p>${esc(k.naechster.text)}</p>` : ''}</div></section>` : ''}
    </div></div><nav class="bt-index" aria-label="Schritte">${S.map(({ f, nr }) => `<button type="button" data-zu="${esc(f.id)}" title="${esc(ohneNr(f.titel))}">${nr}</button>`).join('')}${weiter !== null ? `<button type="button" class="weg" disabled title="${esc(k.naechster.titel)}">${weiter}</button>` : ''}</nav></div>`;
  zurueckAn(el);
  const rolle = el.querySelector('.bt-rolle'), index = [...el.querySelectorAll('.bt-index [data-zu]')];
  const markiere = () => {   // in der Sprungleiste der Schritt, der oben steht; ganz unten der letzte
    const oben = rolle.getBoundingClientRect().top + 60; let an = S[0].f.id;
    for (const s of rolle.querySelectorAll('.bt-schritt[data-s]')) if (s.getBoundingClientRect().top <= oben) an = s.dataset.s;
    if (rolle.scrollTop > 0 && rolle.scrollTop + rolle.clientHeight >= rolle.scrollHeight - 4) an = S.at(-1).f.id;
    for (const b of index) b.classList.toggle('on', b.dataset.zu === an);
  };
  rolle.scrollTop = btScroll[k.id] ?? 0; markiere();   // Neuzeichnen alle 15 s und nach dem Notizblatt behält die Stelle
  rolle.onscroll = () => { btScroll[k.id] = rolle.scrollTop; markiere(); };
  el.querySelector('.bt-rahmen').onclick = (ev) => {
    const zu = ev.target.closest('[data-zu]'); if (zu) { rolle.querySelector(`.bt-schritt[data-s="${CSS.escape(zu.dataset.zu)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const n = ev.target.closest('[data-n]'); if (n) { blattAuf(n.dataset.n); return; }
    const m = ev.target.closest('[data-m]'); if (!m) return;
    const f = k.faecher.find((x) => x.id === m.closest('.bt-schritt')?.dataset.s); if (f) grossAuf(bauMedien(k, f), +m.dataset.m, ohneNr(f.titel));
  };
  for (const e of el.querySelectorAll('[data-dauer]')) {   // Länge aus dem Video selbst, je Adresse einmal gelesen
    const u = e.dataset.dauer; if (DAUER.has(u)) { e.textContent = DAUER.get(u); continue; }
    const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) { DAUER.set(u, dauerText(v.duration)); for (const x of document.querySelectorAll('[data-dauer]')) if (x.dataset.dauer === u) x.textContent = DAUER.get(u); } v.removeAttribute('src'); v.load(); };
    v.src = u;
  }
}

// Karte unter „Alle Kurse“: Schritte, Bilder, Videos und was gerade offen ist
function bauKarte(k) {
  const S = schritte(k), M = S.flatMap(({ f }) => bauMedien(k, f)), bilder = M.filter((m) => !m.video).length, videos = M.length - bilder;
  const offenS = S.find(({ f }) => f.stand === 'wartet' || f.stand === 'laeuft')?.f, fertig = S.length && !k.naechster?.titel && S.every(({ f }) => f.stand === 'erledigt');
  const T = [...k.termine].sort((a, b) => (a.datum + a.bis).localeCompare(b.datum + b.bis)).at(-1);
  const mitte = [mehr(S.length, 'Schritt', 'Schritte'), bilder ? mehr(bilder, 'Bild', 'Bilder') : '', videos ? mehr(videos, 'Video', 'Videos') : ''].filter(Boolean).join(' · ');
  const unten = [offenS ? `<span class="heute">${esc(offenS.standText || STAND[offenS.stand][2])}</span>` : fertig ? 'fertig' : '', T ? 'zuletzt ' + (T.datum === D.heute ? 'heute ' + T.bis : tag(T.datum)) : ''].filter(Boolean).join(' · ');
  return `<button class="lkarte" type="button" data-k="${esc(k.id)}"><small>${esc([k.ort, 'Bautagebuch'].filter(Boolean).join(' · '))}</small><b>${esc(k.bereichTitel ?? k.titel)}</b><span class="z">${mitte}</span><span class="u">${unten}</span></button>`;
}

// Bild oder Video groß über der App, wie bei den Aufbauten (.ab-vollbild): Pfeile wechseln, Esc oder Klick neben das Video schließt
function grossAuf(liste, i, titel) {
  if (gross || !liste.length) return;
  const e = document.createElement('div'); e.className = 'ab-vollbild';
  const zeig = () => {
    const m = liste[i], u = esc(anhangUrl(m.pfad)), was = esc(m.titel || (m.video ? 'Video' : 'Bild'));
    e.innerHTML = `${m.video ? `<video src="${u}" controls autoplay playsinline${m.poster ? ` poster="${esc(anhangUrl(m.poster))}"` : ''}></video>` : `<img src="${u}" alt="${was}">`}<div class="ab-vb-unten">${esc(titel)} · ${was}${liste.length > 1 ? ` · ${i + 1} von ${liste.length}` : ''}</div>`;
  };
  const taste = (ev) => { if (ev.key === 'Escape') zu(); else if (liste.length > 1 && (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft')) { ev.preventDefault(); i = (i + (ev.key === 'ArrowRight' ? 1 : -1) + liste.length) % liste.length; zeig(); } };
  const zu = () => { e.remove(); document.removeEventListener('keydown', taste); gross = null; };
  e.onclick = (ev) => { if (!ev.target.closest('video')) zu(); };
  gross = { zu }; zeig(); document.body.append(e); document.addEventListener('keydown', taste);
}

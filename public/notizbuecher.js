// „Drei Spalten wie Apple Notizen“). Links in der Seitenleiste des Lagers die Gruppe „Notizen“ mit den Notizbüchern (Name, Zahl) und unten
// „Neues Notizbuch“; in der Mitte die Liste der Notizen des gewählten Notizbuchs (zuletzt geändert zuerst, Abschnitte wie Apple: Heute, Gestern,
// Vorherige 7 Tage, Vorherige 30 Tage, dann Monate und Jahre; je Zeile Titel, Uhrzeit, erste Zeile) und daneben die offene Notiz zum direkten
// Schreiben (notiz.js). Das rechte Feld bleibt zu. Die Suche oben sucht in Titel und Text aller Notizbücher. Rechtsklick: Notiz oder
// Notizbuch im Finder zeigen, in den Papierkorb; Notizbuch umbenennen. Daten: /api/app/notizbuecher (werkzeuge/notizbuecher.mjs).
import { api, post, esc, toast, dateiManager } from './gemeinsam.js';
import { sym } from './symbole.js';
import { menueAuf } from './kontextmenue.js';
import { blattAuf } from './blatt.js';
import { schreibflaeche } from './notiz.js';
import { N as ANREDE } from './nutzer.js';   // Anrede aus engine.json → nutzer, ohne Eintrag „du“
import { titelVon, vorschauVon, suchWorte, trefferIn } from './notiz-text.js';

const API = '/api/app/notizbuecher', enc = encodeURIComponent, MERK = 'engine:notizbuecher';
const SORT = { geaendert: ['Zuletzt geändert', 'zuletzt geändert zuerst'], titel: ['Titel', 'nach Titel'], eigene: ['Eigene Reihenfolge', 'eigene Reihenfolge'] };
const st = { offen: {}, sortierung: {} };   // je Notizbuch die offene Notiz und die Sortierung (nur in diesem Browser)
try { const m = JSON.parse(localStorage.getItem(MERK) ?? '{}'); st.offen = m.offen ?? {}; st.sortierung = m.sortierung ?? {}; } catch { /* ohne Speicher */ }
const merken = () => { try { localStorage.setItem(MERK, JSON.stringify(st)); } catch { /* */ } };

let D = null, fehlt = null, signatur = '';   // D = { heute, ordner, buecher }; fehlt = Satz, warum die Notizbücher nicht kommen
let c = null, buchId = null, ed = null, edBuch = null, entwurf = null, suche = '', treffer = null, nr = 0, suchNr = 0, waehle = null;
const buch = (id = buchId) => D?.buecher.find((b) => b.id === id) ?? null;
const mehr = (n, eins, viele) => `${n.toLocaleString('de-AT')} ${n === 1 ? eins : viele}`;

// ── Laden (das Lager fragt alle 5 s; geändert: true, wenn sich etwas für die Seitenleiste oder Liste getan hat) ──
export async function notizbuecherLaden() {
  let d; try { d = await api(API); fehlt = null; } catch (e) {
    if (!/nicht gefunden|404/.test(e.message)) return false;   // Engine kurz weg (Neustart): die Liste bleibt stehen
    fehlt = 'Die Engine kennt die Notizbücher noch nicht: einmal neu starten (App beenden und öffnen).'; d = null;
  }
  const s = JSON.stringify([fehlt, d?.buecher]); if (s === signatur) return false;
  signatur = s; D = d;
  return true;
}
export const notizbuecher = () => D?.buecher ?? [];
export const notizbuecherGeladen = () => !!D;
export function notizVormerken(b, n) { st.offen[b] = n; merken(); }   // Bildvorschau ?tab=notizen,<buch>,<notiz>
export const ersterBuch = () => notizbuecher()[0]?.id ?? null;

// ── Seitenleiste: Notizbücher in der Gruppe „Notizen“, unten „Neues Notizbuch“ ──
export function notizenGruppe(gruppe) {
  if (fehlt) return `<div class="vl-nz-hinweis">${esc(fehlt)}</div>`;
  if (!D) return '';
  if (!D.buecher.length) return '<div class="vl-nz-hinweis">Noch kein Notizbuch</div>';
  return D.buecher.map((b) => `<button class="li vl-nz-buch${gruppe === `buch:${b.id}` ? ' on' : ''}" data-g="buch:${esc(b.id)}" title="${esc(b.titel)}">${sym('notebook')}<span class="vl-nz-nm">${esc(b.titel)}</span><span class="n">${b.notizen.length}</span></button>`).join('');
}
export const neuesNotizbuchKnopf = () => `<div class="vl-nz-fuss"><button class="vl-nz-neubuch" id="vl-nz-neubuch" type="button" title="Neues Notizbuch anlegen">${sym('circle-plus')}Neues Notizbuch</button></div>`;

// ── Zeit wie Apple Notizen: Abschnitte nach Tagen, in der Zeile Uhrzeit (heute, gestern), Wochentag oder Datum ──
const tagVon = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const tageHer = (iso) => { const d = new Date(iso ?? ''); return isNaN(d) ? null : Math.round((tagVon(new Date()) - tagVon(d)) / 864e5); };
function abschnitt(iso) {
  const t = tageHer(iso), d = new Date(iso ?? '');
  if (t === null) return 'Ohne Datum';
  if (t <= 0) return 'Heute'; if (t === 1) return 'Gestern'; if (t <= 7) return 'Vorherige 7 Tage'; if (t <= 30) return 'Vorherige 30 Tage';
  return d.getFullYear() === new Date().getFullYear() ? d.toLocaleDateString('de-AT', { month: 'long' }) : String(d.getFullYear());
}
function wann(iso, mitAbschnitt) {
  const t = tageHer(iso), d = new Date(iso ?? ''); if (t === null) return '';
  const uhr = d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
  if (t <= 0 || (t === 1 && mitAbschnitt)) return uhr;
  if (t === 1) return 'Gestern';
  if (t <= 7) return d.toLocaleDateString('de-AT', { weekday: 'long' });
  return d.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
const markiert = (t, worte) => { if (!worte.length) return esc(t); let aus = '', p = 0; for (const [a, b] of trefferIn(t, worte)) { aus += `${esc(t.slice(p, a))}<mark>${esc(t.slice(a, b))}</mark>`; p = b; } return aus + esc(t.slice(p)); };

// ── Liste in der Mitte ──
function sortiert(B) {
  const art = st.sortierung[B.id] ?? 'geaendert', N = B.notizen.map((n) => (n.id === ed?.notiz() && edBuch === B.id ? { ...n, ...live() } : n));
  if (art === 'titel') return N.sort((a, b) => (a.titel || 'Neue Notiz').localeCompare(b.titel || 'Neue Notiz', 'de'));
  if (art === 'eigene') return N.sort((a, b) => B.reihenfolge.indexOf(a.id) - B.reihenfolge.indexOf(b.id));
  return N.sort((a, b) => String(b.geaendert ?? '').localeCompare(String(a.geaendert ?? '')));
}
const live = () => { const t = ed?.text() ?? ''; return { titel: titelVon(t), vorschau: vorschauVon(t) }; };
function zeileHtml(n, { an, worte = [], mitAbschnitt, ausschnitt, marken, buchVon } = {}) {
  const titel = n.titel || 'Neue Notiz', vor = ausschnitt ?? (n.vorschau || 'Kein zusätzlicher Text');
  const vorHtml = ausschnitt !== undefined && marken ? (() => { let s = '', p = 0; for (const [a, b] of marken) { s += `${esc(vor.slice(p, a))}<mark>${esc(vor.slice(a, b))}</mark>`; p = b; } return s + esc(vor.slice(p)); })() : esc(vor);
  return `<button type="button" class="vl-nz-zeile${an ? ' vl-an' : ''}" data-n="${esc(n.id ?? '')}"${buchVon ? ` data-b="${esc(buchVon)}"` : ''} role="option" aria-selected="${!!an}" title="${esc(titel)}"><b>${markiert(titel, worte)}</b><span class="vl-nz-z2"><span class="vl-nz-zeit">${esc(wann(n.geaendert, mitAbschnitt))}</span><span class="vl-nz-vor">${vorHtml}</span></span></button>`;
}
function listeZeichnen() {
  const sp = c?.mitte.querySelector('.vl-nz-listsp'); if (!sp) return;
  const liste = sp.querySelector('.vl-nz-liste'), alt = liste?.scrollTop ?? 0, B = buch();
  let kopf, zeilen = '';
  if (suche) {
    const w = suchWorte(suche), T = treffer ?? [];
    kopf = `<div class="vl-nz-lkopf"><b>Suche</b></div><div class="vl-nz-lzahl">${treffer === null ? 'sucht …' : T.length ? `${mehr(T.length, 'Treffer', 'Treffer')} für „${esc(suche)}“ in allen Notizbüchern` : `Keine Treffer für „${esc(suche)}“`}</div>`;
    let vorher = '';
    for (const t of T) {
      if (t.buchTitel !== vorher) { zeilen += `<div class="vl-nz-abschnitt">${esc(t.buchTitel)}</div>`; vorher = t.buchTitel; }
      zeilen += zeileHtml({ id: t.notiz, titel: t.titel, geaendert: t.geaendert }, { an: t.buch === edBuch && t.notiz === ed?.notiz(), worte: w, ausschnitt: t.ausschnitt, marken: t.marken, buchVon: t.buch });
    }
    if (treffer && !T.length) zeilen = `<div class="leerzustand vl-nz-leer">${sym('search')}<b>Keine Treffer</b><p>Gesucht wird in Titel und Text aller Notizbücher.</p></div>`;
  } else if (B) {
    const art = st.sortierung[B.id] ?? 'geaendert', N = sortiert(B), offen = ed?.notiz() ?? null;
    kopf = `<div class="vl-nz-lkopf"><b title="${esc(B.titel)}">${esc(B.titel)}</b><button type="button" class="ico vl-nz-sort" title="Sortieren: zuletzt geändert, Titel oder eigene Reihenfolge">${sym('arrow-up-down')}</button></div>
      <div class="vl-nz-lzahl">${mehr(B.notizen.length + (entwurf ? 1 : 0), 'Notiz', 'Notizen')} · ${SORT[art][1]}</div>`;
    if (entwurf) zeilen += `${art === 'geaendert' ? '<div class="vl-nz-abschnitt">Heute</div>' : ''}${zeileHtml({ ...entwurf, ...live() }, { an: true, mitAbschnitt: art === 'geaendert' })}`;
    let vorher = entwurf && art === 'geaendert' ? 'Heute' : '';
    for (const n of N) {
      if (art === 'geaendert') { const a = abschnitt(n.geaendert); if (a !== vorher) { zeilen += `<div class="vl-nz-abschnitt">${esc(a)}</div>`; vorher = a; } }
      zeilen += zeileHtml(n, { an: !entwurf && n.id === offen && edBuch === B.id, mitAbschnitt: art === 'geaendert' });
    }
    if (!N.length && !entwurf) zeilen = `<div class="leerzustand vl-nz-leer">${sym('notebook')}<b>Keine Notizen</b><p>„Neue Notiz“ oben rechts legt die erste an.</p></div>`;
  } else kopf = '';
  sp.innerHTML = `${kopf}<div class="vl-nz-liste" role="listbox" aria-label="Notizen">${zeilen}</div>`;
  sp.querySelector('.vl-nz-liste').scrollTop = alt;
  sp.querySelector('.vl-nz-sort')?.addEventListener('click', (e) => sortMenue(e.currentTarget));
}
// Zeile der offenen Notiz beim Tippen nachführen (Titel und erste Zeile), ohne die ganze Liste neu zu bauen
function zeileLive() {
  const z = c?.mitte.querySelector('.vl-nz-zeile.vl-an'); if (!z || suche) return;
  const l = live(); z.querySelector('b').textContent = l.titel || 'Neue Notiz'; z.querySelector('.vl-nz-vor').textContent = l.vorschau || 'Kein zusätzlicher Text'; z.title = l.titel || 'Neue Notiz';
}
function sortMenue(k) {
  const B = buch(); if (!B) return; const r = k.getBoundingClientRect(), jetzt = st.sortierung[B.id] ?? 'geaendert';
  menueAuf(r.left, r.bottom + 4, Object.entries(SORT).map(([id, [text]]) => ({ text, an: id === jetzt, tun: () => { st.sortierung[B.id] = id; merken(); listeZeichnen(); } })));
}

// ── Mitte aufbauen: Liste | offene Notiz ──
export async function notizbuchZeigen(ctx, id, { waehlen } = {}) {
  c = ctx; waehle = waehlen ?? waehle;
  if (buchId !== id || !c.mitte.querySelector('.vl-nz-a')) await editorZu();
  buchId = id;
  if (fehlt || !D) { c.mitte.innerHTML = `<div class="leerzustand">${sym('notebook')}<b>Notizen</b><p>${esc(fehlt ?? 'Lädt …')}</p></div>`; return; }
  if (!D.buecher.length) { c.mitte.innerHTML = `<div class="leerzustand">${sym('notebook')}<b>Noch kein Notizbuch</b><p>„Neues Notizbuch“ unten links legt das erste an.</p></div>`; return; }
  if (!c.mitte.querySelector('.vl-nz-a')) {
    c.mitte.innerHTML = '<div class="vl-nz-a"><div class="vl-nz-sp vl-nz-listsp"></div><div class="vl-nz-sp vl-nz-schreibsp"></div></div>';
    const L = c.mitte.querySelector('.vl-nz-listsp');
    L.addEventListener('click', (e) => { const z = e.target.closest('.vl-nz-zeile'); if (z) notizWaehlen(z.dataset.n, z.dataset.b); });
    L.addEventListener('contextmenu', (e) => { const z = e.target.closest('.vl-nz-zeile'); if (!z || !z.dataset.n) return; e.preventDefault(); notizMenue(e.clientX, e.clientY, z.dataset.b ?? buchId, z.dataset.n); });
    L.addEventListener('keydown', (e) => { if (!['ArrowDown', 'ArrowUp'].includes(e.key) || !e.target.closest('.vl-nz-zeile')) return; e.preventDefault(); const Z = [...L.querySelectorAll('.vl-nz-zeile')], i = Z.indexOf(e.target.closest('.vl-nz-zeile')), n = Z[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { n.focus(); n.click(); } });
  }
  listeZeichnen();
  if (!ed && !entwurf) {
    const B = buch(), wahl = B?.notizen.find((n) => n.id === st.offen[B.id]) ?? (B ? sortiert(B)[0] : null);
    await editorAuf(B?.id, wahl?.id ?? null);
    listeZeichnen();   // jetzt mit der offenen Notiz markiert
  }
}
// Neu gelesen (alle 5 s): Liste und Zahlen nachziehen, die offene Notiz bleibt ungestört
export function notizbuchAufgefrischt() { if (!c || !c.mitte.querySelector('.vl-nz-a')) return; if (suche) sucheLos(suche, true); else listeZeichnen(); }

async function editorAuf(bId, nId, { fokus = false } = {}) {
  const mein = ++nr, sp = c?.mitte.querySelector('.vl-nz-schreibsp'); if (!sp) return;
  if (!bId || !nId) { sp.className = 'vl-nz-sp vl-nz-schreibsp'; sp.innerHTML = buch(bId)?.notizen.length === 0 ? `<div class="leerzustand">${sym('square-pen')}<b>Noch keine Notiz</b><p>„Neue Notiz“ oben rechts legt die erste an. Sie wird beim Schreiben gespeichert.</p></div>` : ''; return; }
  let n; try { n = await api(`${API}/notiz?buch=${enc(bId)}&notiz=${enc(nId)}`); } catch (e) { if (mein === nr && c) sp.innerHTML = `<div class="leerzustand">${sym('circle-alert')}<b>Notiz nicht lesbar</b><p>${esc(e.message)}</p></div>`; return; }
  if (mein !== nr || !c) return;
  editorBauen(sp, bId, n);
  st.offen[bId] = nId; merken();
  if (fokus) ed.fokus(false);
}
function editorBauen(sp, bId, n) {
  sp.replaceChildren(); sp.className = 'vl-nz-sp vl-nz-schreibsp';
  edBuch = bId;
  ed = schreibflaeche(sp, { buch: bId, notiz: n.id ?? null, text: n.text ?? '', stand: n.stand ?? null, geaendert: n.geaendert ?? null,
    aendert: () => zeileLive(),
    gespeichert: (x) => { if (entwurf && x.neu) { entwurf = null; st.offen[bId] = x.id; merken(); } eintragen(bId, x); if (!suche) listeZeichnen(); },
    extern: (x) => { eintragen(bId, x); if (!suche) listeZeichnen(); },
    mehr: (x, y) => { const id = ed?.notiz(); if (id) notizMenue(x, y, bId, id); else menueAuf(x, y, [{ text: 'Noch nicht gespeichert', icon: 'info', aus: true, tun: () => {} }]); } });
  ed.suche(suchWorte(suche), { springen: !!suche });
}
// Gespeicherte Fassung in die Liste übernehmen (Zeit, Titel, Stand), ohne neu zu laden
function eintragen(bId, x) {
  const B = buch(bId); if (!B) return;
  const n = { id: x.id, titel: titelVon(x.text), vorschau: vorschauVon(x.text), angelegt: x.angelegt, geaendert: x.geaendert, stand: x.stand };
  const i = B.notizen.findIndex((y) => y.id === x.id); if (i >= 0) B.notizen[i] = n; else { B.notizen.push(n); B.reihenfolge.push(x.id); }
  zahlSetzen(B);
}
const zahlSetzen = (B) => { const z = document.querySelector(`#links [data-g="buch:${CSS.escape(B.id)}"] .n`); if (z) z.textContent = B.notizen.length; };
// Offene Notiz verlassen: speichern; leer verlassen heißt wie in Apple Notizen: weg (nur leer und nur auf bekanntem Stand, sonst bleibt sie)
async function editorZu() {
  const e = ed, b = edBuch; ed = null; edBuch = null; entwurf = null; nr++;
  if (!e) return;
  const r = await e.schliessen();
  if (r.leer && r.notiz) {
    const w = await post(`${API}/weg`, { buch: b, notiz: r.notiz, basis: r.stand }).catch(() => null);
    const B = buch(b); if (w?.ok && B) { B.notizen = B.notizen.filter((n) => n.id !== r.notiz); B.reihenfolge = B.reihenfolge.filter((x) => x !== r.notiz); zahlSetzen(B); if (st.offen[b] === r.notiz) { delete st.offen[b]; merken(); } }
  }
}
export async function notizbuchEnde() { const e = editorZu(); c = null; suche = ''; treffer = null; await e; }

async function notizWaehlen(nId, bId = buchId) {
  if (!c || !nId) return;
  if (bId !== buchId) { buchId = bId; waehle?.(`buch:${bId}`); }
  if (ed?.notiz() === nId && edBuch === bId) return;
  await editorZu();
  if (!c) return;
  if (!suche) listeZeichnen(); else c.mitte.querySelectorAll('.vl-nz-zeile').forEach((z) => z.classList.toggle('vl-an', z.dataset.n === nId && (z.dataset.b ?? buchId) === bId));
  await editorAuf(bId, nId);
  if (suche) c?.mitte.querySelectorAll('.vl-nz-zeile').forEach((z) => z.classList.toggle('vl-an', z.dataset.n === nId && (z.dataset.b ?? buchId) === bId));
  else listeZeichnen();
}

// ── Neue Notiz (Hauptknopf oben): erst beim ersten Zeichen wird eine Datei daraus; leer verlassen, ist sie wieder weg ──
export async function neueNotiz() {
  if (!c) return;
  if (!buch()) { neuesNotizbuch(); return; }
  if (suche) suchFeldLeeren();
  await editorZu();
  if (!c) return;
  entwurf = { id: null, titel: '', vorschau: '', geaendert: new Date().toISOString() };
  listeZeichnen();
  const sp = c.mitte.querySelector('.vl-nz-schreibsp'); if (!sp) return;
  editorBauen(sp, buchId, { id: null, text: '' });
  c.mitte.querySelector('.vl-nz-liste').scrollTop = 0;
  ed.fokus();
}

// ── Suche: Titel und Text aller Notizbücher (Server), Treffer markiert, Esc leert ──
let suchUhr = 0;
export function notizSuche(q) {
  suche = String(q ?? '').trim(); clearTimeout(suchUhr);
  ed?.suche(suchWorte(suche));
  if (!suche) { treffer = null; listeZeichnen(); return; }
  treffer = null; suchUhr = setTimeout(() => sucheLos(suche), 140);
}
async function sucheLos(q, still = false) {
  const mein = ++suchNr;
  let d; try { d = await api(`${API}/suche?q=${enc(q)}`); } catch (e) { d = { treffer: [] }; if (!still) toast(`Suche geht nicht: ${e.message}`, 4000); }
  if (mein !== suchNr || q !== suche || !c) return;
  treffer = d.treffer ?? []; listeZeichnen();
}
function suchFeldLeeren() { const f = document.getElementById('l-suchfeld'); if (f) f.value = ''; notizSuche(''); }

// ── Notizbücher anlegen, umbenennen, in den Papierkorb ──
export function neuesNotizbuch(w) {
  if (w) waehle = w;
  blattAuf({ titel: 'Neues Notizbuch', text: 'Es erscheint links unter „Notizen“. Die Notizen liegen als Markdown in lernen/notizbuecher/.', knopf: 'Anlegen',
    felder: [{ id: 'titel', name: 'Name', platzhalter: 'Zum Beispiel: Messungen' }],
    tun: async (w) => {
      if (!w.titel.trim()) throw new Error('Gib dem Notizbuch einen Namen.');
      const r = await post(`${API}/neu`, { titel: w.titel });
      await notizbuecherLaden(); await editorZu(); buchId = r.buch.id;
      waehle?.(`buch:${r.buch.id}`, { mitte: true });
      toast(`Notizbuch „${r.buch.titel}“ angelegt.`);
    } });
}
export function notizbuchMenue(x, y, bId, w) {
  if (w) waehle = w;
  const B = buch(bId); if (!B) return;
  menueAuf(x, y, [
    { text: 'Umbenennen …', icon: 'pencil', tun: () => blattAuf({ titel: 'Notizbuch umbenennen', knopf: 'Umbenennen', felder: [{ id: 'titel', name: 'Name', wert: B.titel }],
      tun: async (w) => { await post(`${API}/umbenennen`, { buch: B.id, titel: w.titel }); await notizbuecherLaden(); waehle?.(`buch:${B.id}`, { mitte: true }); } }) },
    { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => post(`${API}/finder`, { buch: B.id }).catch((e) => toast(e.message, 4000)) },
    '-',
    { text: 'In den Papierkorb …', icon: 'trash-2', rot: true, tun: () => blattAuf({ titel: `„${B.titel}“ in den Papierkorb?`, knopf: 'In den Papierkorb',
      text: `Das Notizbuch mit ${mehr(B.notizen.length, 'Notiz', 'Notizen')} und seinen Anhängen kommt in den Papierkorb (~/Papierkorb). ${ANREDE.du('Leeren tut nur {}.', 'Leeren tust nur du.')}`,
      tun: async () => { if (edBuch === B.id) await editorZu(); const r = await post(`${API}/papierkorb`, { buch: B.id }); await notizbuecherLaden(); toast(`„${B.titel}“ liegt im Papierkorb.`); waehle?.(ersterBuch() ? `buch:${ersterBuch()}` : 'arbeit', { mitte: true }); return r; } }) },
  ]);
}
function notizMenue(x, y, bId, nId) {
  const B = buch(bId), n = B?.notizen.find((z) => z.id === nId); if (!B || !n) return;
  menueAuf(x, y, [
    { text: `Im ${dateiManager} zeigen`, icon: 'folder', tun: () => post(`${API}/finder`, { buch: bId, notiz: nId }).catch((e) => toast(e.message, 4000)) },
    '-',
    { text: 'In den Papierkorb', icon: 'trash-2', rot: true, tun: async () => {
      if (ed?.notiz() === nId && edBuch === bId) { const e = ed; ed = null; edBuch = null; await e.schliessen(); }
      try { await post(`${API}/papierkorb`, { buch: bId, notiz: nId }); } catch (e) { toast(e.message, 4000); return; }
      B.notizen = B.notizen.filter((z) => z.id !== nId); B.reihenfolge = B.reihenfolge.filter((z) => z !== nId); zahlSetzen(B);
      if (st.offen[bId] === nId) { delete st.offen[bId]; merken(); }
      toast(`„${n.titel || 'Neue Notiz'}“ liegt im Papierkorb.`);
      if (suche) { sucheLos(suche, true); return; }
      listeZeichnen(); const naechste = sortiert(B)[0]; await editorAuf(bId, naechste?.id ?? null);
      listeZeichnen();
    } },
  ]);
}

export function notizSicht() {
  if (fehlt) return `Notizen: ${fehlt}`;
  const B = buch(); if (!B) return D?.buecher.length === 0 ? 'Notizen: noch kein Notizbuch' : 'Notizen';
  const teile = [`Notizbuch „${B.titel}“ (${mehr(B.notizen.length, 'Notiz', 'Notizen')}, ${SORT[st.sortierung[B.id] ?? 'geaendert'][1]})`];
  if (suche) teile.push(`Suche „${suche}“ (${treffer ? mehr(treffer.length, 'Treffer', 'Treffer') : 'sucht'})`);
  const id = ed?.notiz(), b = edBuch;
  if (ed && id) teile.push(`offen: Notiz „${titelVon(ed.text()) || 'Neue Notiz'}“ (Datei ${D.ordner}${b}/${id}.md; ergänzen: node werkzeuge/notizbuecher.mjs anhaengen ${b} ${id} "Text")`);
  else if (ed) teile.push('offen: neue Notiz, noch ohne Text');
  return teile.join(', ');
}
export const notizOffen = () => (ed ? { buch: edBuch, notiz: ed.notiz(), text: ed.text() } : null);

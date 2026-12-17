// Bereich „Doku“ (⌘3): Doku je Aufbau statt Feldbuch. Sie entsteht aus dem Aufbau selbst, Mensch und Agent ergänzen sie (Hinweise,
// Haken, Reihenfolge, Notiz, Stand). Gewählt: Entwurf B „Steckliste links“ (docs/entwuerfe/1676-doku/LIESMICH.md). Vorbild für die Steckfolge ist die
// Drahtfolge: Schritt 00 zeigt die Bauteile ohne Drähte, dann kommt Verbindung für Verbindung mit markierten Enden, Durchsicht, Zoom
// und abhakbarer Liste. Vorbild für den Schaltplan ist Codex Micro: Blatt mit Rahmen, Zonen und Schriftfeld, Module nur mit benutzten Pins.
//   links   Steckfolge mit Haken und Fortschritt, darunter Stand, Stückliste, Messungen, Bilder, Notizen
//   Mitte   Schritt in 3D (eigene Bühne, Aufbau bis zu diesem Draht), Enden gelb markiert und beschriftet; oder der gewählte Abschnitt
//   rechts  Schaltplan mit der aktuellen Verbindung in Gelb, Hinweis zum Schritt (bearbeitbar), Netz der beiden Enden
// Daten: GET/POST /api/app/ohm/aufbau/:id/doku (public/ohm/doku-modell.js), Stand: POST …/feldbuch, Stückliste: GET …/stueckliste. PDF nur auf Wunsch.
import { api, post, esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { Werkbank3D } from '../ohm/szene.js';
import { modelleSetzen } from '../ohm/modelle3d.js';
import { ordnen, STUFEN } from '../ohm/doku-modell.js';
import { schaltplanAus } from '../ohm/schaltplan-modell.js';
import { blattSvg } from '../ohm/schaltplan-svg.js';
import { LEITUNGSFARBEN, alsHex } from '../ohm/farben.js';

export { STUFEN };
const WARTET = { leer: 'Niemanden', mensch: 'Mich', agent: 'Agenten', teil: 'Bauteil' };
const TEILE = [['steckfolge', 'Steckfolge', 'list-checks'], ['stand', 'Stand', 'flag'], ['stueckliste', 'Stückliste', 'list'], ['messungen', 'Messungen', 'gauge'], ['bilder', 'Bilder', 'image'], ['notizen', 'Notizen', 'notebook-pen']];
const MERKEN = 'ohmwerk:aufbau', NEU = 0xffc400, url = (id) => '/api/app/ohm/aufbau/' + encodeURIComponent(id);
const farbe = (f) => alsHex(LEITUNGSFARBEN[f] ?? LEITUNGSFARBEN.rot);
let c = null, st = null, w3 = null, katalog = null, uhr = null, ladeNr = 0, bauNr = 0, schreibt = false;
const neuerStand = () => ({ id: null, aufbau: null, stand: {}, doku: null, schritt: 0, teil: 'steckfolge', durchsicht: true, enden: false, entwurf: null });

// ── Laden und Nachziehen (Agenten arbeiten mit: Hinweise, Haken, Verbindungen) ─────────────────────────────────────────────────────
async function laden(id, { leise = false } = {}) {
  const n = ++ladeNr;
  const [d, a] = await Promise.all([api(url(id) + '/doku'), api(url(id))]);
  if (!c || n !== ladeNr) return;
  const neu = st.id !== id; st.id = id; st.aufbau = a.aufbau; st.wege = a.wege ?? null; st.stand = d.stand ?? {}; st.doku = d.doku;
  if (neu) { st.schritt = Math.min(erstOffen(), st.doku.schritte.length - 1); st.enden = false; st.entwurf = null; }
  st.schritt = Math.min(st.schritt, st.doku.schritte.length - 1);
  try { localStorage.setItem(MERKEN, id); } catch { /* privates Fenster */ }
  if (!leise || neu) allesZeigen(); else { linksZeigen(); if (st.teil === 'steckfolge') { kopfZeile(); rechtsZeigen(); } }
}
// erster Schritt, der noch nicht gesteckt ist (00 gilt als gesteckt, sobald es Leitungen gibt und eine davon gesteckt ist)
function erstOffen() { const s = st.doku.schritte, i = s.findIndex((x, k) => k > 0 && !x.gesteckt); return i < 0 ? (s.length > 1 && s.every((x, k) => !k || x.gesteckt) ? s.length - 1 : 0) : (s.slice(1).some((x) => x.gesteckt) ? i : 0); }
async function nachziehen() {
  if (!st?.id || document.hidden || schreibt || document.activeElement?.matches('textarea, input, select, [contenteditable]')) return;
  try { const a = await api(url(st.id)); if (a.aufbau.basis !== st.aufbau?.basis) await laden(st.id, { leise: true }); } catch { /* nächster Durchgang */ }
}

// ── Links: Steckfolge mit Haken, Abschnitte ──────────────────────────────────────────────────────────────────────────────────────────
function linksZeigen() {
  const d = st.doku, s = d.schritte, rolle = c.links.querySelector('.dk-rolle')?.scrollTop ?? 0;
  const zeile = (x, i) => {
    const an = st.teil === 'steckfolge' && i === st.schritt, gesteckt = x.art === 'bauteile' ? s.slice(1).some((y) => y.gesteckt) || (s.length === 1) : x.gesteckt;
    const titel = x.art === 'bauteile' ? `<b>${esc(x.titel)}</b><span>${esc(x.teile.map((t) => `${t.id} ${t.wo}`).join(' · ') || 'noch keine Bauteile')}</span>`
      : `<b><i class="dk-punkt" style="background:${farbe(x.farbe)}"></i>${esc(x.titel)} · <code>${esc(x.von.loch || x.von.ref)} → ${esc(x.nach.loch || x.nach.ref)}</code>${x.seite === 'unten' ? ' · unten' : ''}</b><span>${esc(endeText(x.von))} → ${esc(endeText(x.nach))}</span>`;
    return `<div class="dk-schritt${an ? ' on' : ''}" data-schritt="${i}" role="button" tabindex="0"><button class="dk-haken${gesteckt ? ' ja' : ''}" type="button" data-haken="${esc(x.kennung)}" ${x.art === 'bauteile' || st.aufbau?.beispiel ? 'disabled' : ''} aria-pressed="${gesteckt}" title="${gesteckt ? 'Gesteckt (antippen: offen)' : 'Als gesteckt abhaken'}">${gesteckt ? sym('check') : ''}</button>
      <span class="dk-nr">${String(x.nr).padStart(2, '0')}</span><div class="dk-text">${titel}</div></div>`;
  };
  c.links.innerHTML = `<div class="dk-rolle"><div class="bh dk-bh"><span>Steckfolge</span><span>${d.gesteckt} von ${d.leitungen} gesteckt</span></div>${s.map(zeile).join('')}
    <div class="bh">Doku</div><div class="dk-teile">${TEILE.slice(1).map(([id, name, ic]) => `<button class="li${st.teil === id ? ' on' : ''}" data-teil="${id}">${sym(ic)}<span class="nm">${name}</span><span class="n">${teilZahl(id)}</span></button>`).join('')}</div></div>`;
  c.links.querySelector('.dk-rolle').scrollTop = rolle;
}
const teilZahl = (id) => ({ stand: STUFEN[st.stand.stufe ?? 'plan'] ?? '', stueckliste: `${st.aufbau?.bauteile?.length ?? 0} Teile`, messungen: `${st.aufbau?.messungen?.length ?? 0}`, notizen: st.doku?.notiz ? '1' : '' }[id] ?? '');
const endeText = (e) => (e.pins.length ? e.pins.map((p) => p.text).join(', ') : `${e.loch || e.ref} (frei)`);
function linksKlicks() {
  c.links.onclick = async (e) => {
    const h = e.target.closest('[data-haken]'); if (h && !h.disabled) { e.stopPropagation(); await haken(h.dataset.haken, !h.classList.contains('ja')); return; }
    const z = e.target.closest('[data-schritt]'); if (z) { st.teil = 'steckfolge'; st.schritt = Number(z.dataset.schritt); st.enden = false; allesZeigen(); return; }
    const t = e.target.closest('[data-teil]'); if (t) { st.teil = t.dataset.teil; allesZeigen(); }
  };
  c.links.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-schritt]')) { e.preventDefault(); e.target.click(); } };
}
async function haken(kennung, an) {
  if (schreibt) return; schreibt = true;
  try { const r = await post(url(st.id) + '/doku', { basis: st.aufbau.basis, gesteckt: { [kennung]: an } }); st.aufbau.basis = r.aufbau.basis; st.doku = r.doku; linksZeigen(); kopfZeile(); }
  catch (e) { c.toast(e.message, 4000); await laden(st.id); }
  finally { schreibt = false; }
}

// ── Mitte: Schritt in 3D ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function mitteSchritt() {
  c.mitte.innerHTML = `<div class="dk-mitte"><div class="dk-kopf" id="dk-kopf"></div><div class="dk-buehne"><div class="dk-werkzeuge"><button class="kn" id="dk-durch" aria-pressed="${st.durchsicht}">${sym(st.durchsicht ? 'eye-off' : 'eye')}Durchsicht</button><button class="kn" id="dk-enden" aria-pressed="${st.enden}">${sym(st.enden ? 'zoom-out' : 'zoom-in')}${st.enden ? 'Ganzer Aufbau' : 'Enden zeigen'}</button></div><div class="dk-marken"></div></div>
    <div class="dk-leiste"><button class="kn" id="dk-zurueck">${sym('arrow-left')}<span></span></button><input type="range" id="dk-regler" min="0" value="0" aria-label="Schritt"><button class="kn haupt" id="dk-weiter"></button></div></div>`;
  const b = c.mitte.querySelector('.dk-buehne');
  if (!w3) w3 = new Werkbank3D(); b.prepend(w3.el); w3.groesse(); w3.licht(); w3.beiBlick = marken;
  c.mitte.querySelector('#dk-durch').onclick = () => { st.durchsicht = !st.durchsicht; mitteSchritt(); schrittZeigen(); };
  c.mitte.querySelector('#dk-enden').onclick = () => { st.enden = !st.enden; const k = c.mitte.querySelector('#dk-enden'); k.setAttribute('aria-pressed', String(st.enden)); k.innerHTML = `${sym(st.enden ? 'zoom-out' : 'zoom-in')}${st.enden ? 'Ganzer Aufbau' : 'Enden zeigen'}`; kamera(true); };
  c.mitte.querySelector('#dk-zurueck').onclick = () => gehe(st.schritt - 1);
  c.mitte.querySelector('#dk-weiter').onclick = async () => { const x = st.doku.schritte[st.schritt]; if (x?.art === 'leitung' && !x.gesteckt && !st.aufbau.beispiel) await haken(x.kennung, true); gehe(st.schritt + 1); };
  c.mitte.querySelector('#dk-regler').oninput = (e) => gehe(Number(e.target.value));
  w3.el.addEventListener('dblclick', () => { st.enden = !st.enden; kamera(true); });
  schrittZeigen();
}
function gehe(i) { const n = st.doku.schritte.length; i = Math.max(0, Math.min(n - 1, i)); if (i === st.schritt && c.mitte.querySelector('.dk-buehne')) { kopfZeile(); return; } st.schritt = i; st.enden = false; linksZeigen(); schrittZeigen(); rechtsZeigen(); }
function kopfZeile() {
  const k = c.mitte.querySelector('#dk-kopf'); if (!k) return;
  const s = st.doku.schritte, x = s[st.schritt], n = s.length - 1;
  k.innerHTML = x.art === 'bauteile'
    ? `<h2>00 · ${esc(x.titel)}</h2><span class="dk-unter">${esc(x.teile.map((t) => `${t.id} ${t.name}${t.wo ? ` in ${t.wo}` : ''}`).join(' · ') || 'Noch keine Bauteile im Aufbau.')}</span>`
    : `<h2>${String(x.nr).padStart(2, '0')} · ${esc(x.titel)}</h2><code class="dk-weg">${esc(x.von.loch || x.von.ref)} → ${esc(x.nach.loch || x.nach.ref)}</code><i class="dk-punkt" style="background:${farbe(x.farbe)}"></i><span class="dk-unter">${esc(farbName(x.farbe))}${x.seite === 'unten' ? ' · Unterseite' : ''}${x.laenge_mm ? ` · ${String(x.laenge_mm).replace('.', ',')} mm` : ''} · ${esc(endeText(x.von))} → ${esc(endeText(x.nach))}</span>${x.gesteckt ? `<span class="dk-ok">${sym('check')}gesteckt</span>` : ''}`;
  const r = c.mitte.querySelector('#dk-regler'); if (r) { r.max = String(n); r.value = String(st.schritt); r.disabled = n === 0; }
  const z = c.mitte.querySelector('#dk-zurueck'); if (z) { z.disabled = st.schritt === 0; z.querySelector('span').textContent = st.schritt ? String(st.schritt - 1).padStart(2, '0') : ''; }
  const w = c.mitte.querySelector('#dk-weiter');
  if (w) { const letzte = st.schritt >= n; w.disabled = letzte && (x.art !== 'leitung' || x.gesteckt); w.innerHTML = x.art === 'leitung' && !x.gesteckt && !st.aufbau.beispiel ? `Gesteckt${letzte ? '' : ' · weiter'}${sym('arrow-right')}` : letzte ? 'Fertig' : `Weiter${sym('arrow-right')}`; }
}
const farbName = (f) => ({ rot: 'Rot', schwarz: 'Schwarz', blau: 'Blau', gelb: 'Gelb', gruen: 'Grün', orange: 'Orange', weiss: 'Weiß', violett: 'Violett', grau: 'Grau', braun: 'Braun' })[f] ?? (f || 'Draht');
// Aufbau bis zu diesem Schritt in 3D: alle Bauteile, die Leitungen der Schritte 1 … n; der neue Draht bleibt deckend, der Rest wird mit Durchsicht fast durchsichtig
async function schrittZeigen() {
  kopfZeile(); if (!w3 || !st.aufbau) return;
  const n = ++bauNr, s = st.doku.schritte, x = s[st.schritt], a = st.aufbau;
  const ids = new Set(s.slice(1, st.schritt + 1).map((y) => y.leitung)), teil = { ...a, leitungen: ordnen(a.leitungen ?? [], s.slice(1).map((y) => y.leitung)).filter((l) => ids.has(l.id)) };
  const K = new Map((katalog?.bauteile ?? []).map((e) => [e.typ, e])), erst = !w3.aufbau;
  const fertig = w3.setze(teil, K, st.wege);
  if (erst) w3.ansicht('schraeg');
  const behalten = x.art === 'leitung' ? new Set([x.leitung, ...[...x.von.pins, ...x.nach.pins].map((p) => p.teil)]) : null;
  w3.durchsicht(st.durchsicht && behalten ? behalten : null);
  const seite = x.art === 'leitung' && x.seite === 'unten' ? 'unten' : 'oben';
  w3.markiere(x.art === 'leitung' ? [x.von.ref, x.nach.ref] : [], NEU, 'doku', seite);
  kamera(false); marken();
  try { await fertig; } catch { /* Modelle fehlen: Ersatzkörper */ }
  if (n === bauNr) { w3.durchsicht(st.durchsicht && behalten ? behalten : null); marken(); }
}
// Kamera: ganzer Aufbau oder beide Enden des neuen Drahts (Zoom), weich gefahren (Unterseiten-Drähte von unten)
function kamera(weich) {
  if (!w3) return; const x = st.doku?.schritte[st.schritt], unten = x?.art === 'leitung' && x.seite === 'unten', seite = unten ? 'unten' : 'oben';
  const blick = unten ? 'unten' : 'schraeg';
  const p = x?.art === 'leitung' ? [w3.punkt(x.von.ref, seite), w3.punkt(x.nach.ref, seite)].filter(Boolean) : [];
  if (st.enden && p.length) { const r = 9, min = { x: Math.min(...p.map((q) => q.x)) - r, y: Math.min(...p.map((q) => q.y)) - (unten ? 8 : 2), z: Math.min(...p.map((q) => q.z)) - r }, max = { x: Math.max(...p.map((q) => q.x)) + r, y: Math.max(...p.map((q) => q.y)) + (unten ? 2 : 8), z: Math.max(...p.map((q) => q.z)) + r };
    w3.ansicht(blick, { ziel: { getCenter: (v) => v.set((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2), min, max }, weich, rand: 0.8 }); }
  else if (weich || unten !== st.letztesUnten) w3.ansicht(blick, { weich: !!weich });
  st.letztesUnten = unten;
  setTimeout(marken, weich ? 420 : 0);
}
// Beschriftung der Enden über der Bühne (Loch, folgt der Kamera)
function marken() {
  const ort = c?.mitte.querySelector('.dk-marken'); if (!ort || !w3) return;
  const x = st.doku?.schritte[st.schritt]; if (x?.art !== 'leitung') { ort.innerHTML = ''; return; }
  const seite = x.seite === 'unten' ? 'unten' : 'oben';
  ort.innerHTML = [x.von, x.nach].map((e) => { const p = w3.punkt(e.ref, seite); if (!p) return ''; const b = w3.aufsBild(p); return b.sichtbar ? `<span class="dk-marke" style="left:${b.x}px;top:${b.y}px">${esc(e.loch || e.ref)}</span>` : ''; }).join('');
}

// ── Rechts: Schaltplan, Hinweis, Netz ────────────────────────────────────────────────────────────────────────────────────────────────────
function rechtsZeigen() {
  const x = st.doku?.schritte[st.schritt], a = st.aufbau; if (!a) { c.rechts.innerHTML = ''; return; }
  let plan = ''; try { const m = schaltplanAus(a, katalog, null, { nurBenutzt: true }); plan = blattSvg(m, kopfDaten()); } catch (e) { plan = `<p class="dk-unter">${esc(e.message)}</p>`; }
  const hinweis = st.teil === 'steckfolge' && x ? x.hinweis : '';
  c.rechts.innerHTML = `<div class="dk-rechts"><div class="dh">Schaltplan<span>${x?.art === 'leitung' ? 'aktuelle Verbindung gelb' : 'aus dem Aufbau'}</span></div><button class="dk-blatt" type="button" title="Schaltplan groß">${plan}</button>
    ${st.teil === 'steckfolge' && x ? `<div class="dh">Hinweis zum Schritt</div><textarea class="dk-hinweis" rows="3" maxlength="600" placeholder="Was beim Stecken zu beachten ist …" ${a.beispiel ? 'disabled' : ''}>${esc(hinweis)}</textarea>
      ${x.art === 'leitung' ? `<div class="dh">Netz der Enden</div><table class="ow-tabelle dk-netz"><tbody>${[...x.von.pins, ...x.nach.pins].map((p) => `<tr><td>${esc(p.teil)}</td><td>${esc(p.signal ? `${p.signal} · ${p.pin}` : p.pin)}</td></tr>`).join('') || '<tr><td>Kein Pin an diesen Enden</td></tr>'}<tr><td>${esc(x.leitung)}</td><td>${esc(farbName(x.farbe))}${x.seite === 'unten' ? ', Unterseite' : ''}${x.laenge_mm ? `, ${String(x.laenge_mm).replace('.', ',')} mm` : ''} · ${esc(x.von.loch)} → ${esc(x.nach.loch)}</td></tr></tbody></table>` : ''}` : ''}</div>`;
  if (x?.art === 'leitung' && x.netz) c.rechts.querySelectorAll(`.sp-linie[data-netz="${CSS.escape(x.netz)}"]`).forEach((l) => l.classList.add('dk-neu'));
  const h = c.rechts.querySelector('.dk-hinweis');
  if (h) h.onchange = async () => { if (schreibt) return; schreibt = true; try { const r = await post(url(st.id) + '/doku', { basis: st.aufbau.basis, hinweis: { [x.kennung]: h.value } }); st.aufbau.basis = r.aufbau.basis; st.doku = r.doku; c.toast('Hinweis gespeichert'); } catch (e) { c.toast(e.message, 4000); } finally { schreibt = false; } };
  c.rechts.querySelector('.dk-blatt').onclick = () => { const w = window.open('', '_blank'); if (w) { w.document.title = `Schaltplan · ${a.titel}`; w.document.body.style.margin = '0'; w.document.body.innerHTML = blattSvg(schaltplanAus(a, katalog, null, { nurBenutzt: true }), kopfDaten(), { druck: true }); } };
}
const kopfDaten = () => ({ titel: st.aufbau.titel, unterzeile: [st.stand.projekt, 'Stromlaufplan aus dem Aufbau'].filter(Boolean).join(' · '), sachnummer: st.stand.nr || '–', datum: (st.aufbau.geaendert ?? '').slice(0, 10) || '–', status: STUFEN[st.stand.stufe ?? 'plan'] ?? 'Entwurf' });

// ── Abschnitte ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const zeile = (k, v, t) => `<label>${t}<input name="${k}" maxlength="240" value="${esc(v ?? '')}"></label>`;
const option = (k, name, wert) => `<option value="${esc(k)}"${wert === k ? ' selected' : ''}>${esc(name)}</option>`;
function mitteStand() {
  const f = st.entwurf?.felder ?? st.stand, basis = st.entwurf?.basis ?? st.aufbau.basis;
  c.mitte.innerHTML = `<div class="dk-abschnitt"><form class="fb-form"><div class="fb-kopf"><b>${esc(st.aufbau.titel)}</b><button type="button" class="kn haupt" data-werkbank>${sym('circuit-board')}3D öffnen</button></div>
    <p class="fb-warnung" role="status" ${basis === st.aufbau.basis ? 'hidden' : ''}>Inzwischen geändert. Deine Eingaben sind noch da.</p>
    <fieldset ${st.aufbau.beispiel ? 'disabled' : ''}>${zeile('projekt', f.projekt, 'Projekt')}${zeile('nr', f.nr, 'Sachnummer')}
    <label>Stufe<select name="stufe">${Object.entries(STUFEN).map(([k, v]) => option(k, v, f.stufe ?? 'plan')).join('')}</select></label>
    ${zeile('schritt', f.schritt, 'Aktueller Schritt')}${zeile('naechstes', f.naechstes, 'Als Nächstes')}
    <label>Wartet auf<select name="wartet_auf">${Object.entries(WARTET).map(([k, v]) => option(k, v, f.wartet_auf ?? 'leer')).join('')}</select></label>
    ${zeile('wartet', f.wartet, 'Offene Frage')}<label>Notizen zum Stand<textarea name="notiz" rows="4" maxlength="4000">${esc(f.notiz ?? '')}</textarea></label>
    <div class="fb-knopfreihe"><button class="kn" type="button" data-neu-lesen>${st.entwurf ? 'Entwurf verwerfen' : 'Neu laden'}</button><button type="submit" class="kn haupt">Speichern</button></div></fieldset></form></div>`;
  const form = c.mitte.querySelector('form');
  form.querySelector('[data-werkbank]').onclick = () => c.bereich('werkbank', { aufbau: st.id });
  form.oninput = () => { st.entwurf = { basis, felder: Object.fromEntries(new FormData(form)) }; form.querySelector('[data-neu-lesen]').textContent = 'Entwurf verwerfen'; };
  form.querySelector('[data-neu-lesen]').onclick = async () => { st.entwurf = null; await laden(st.id); };
  form.onsubmit = async (e) => {
    e.preventDefault(); const daten = Object.fromEntries(new FormData(form)), meldung = form.querySelector('[role=status]');
    form.querySelector('fieldset').disabled = true;
    try { await post(url(st.id) + '/feldbuch', { ...daten, basis }); st.entwurf = null; c.toast('Stand gespeichert'); await laden(st.id); }
    catch (x) { meldung.textContent = `${x.message} Dein Entwurf bleibt erhalten.`; meldung.hidden = false; form.querySelector('fieldset').disabled = false; }
  };
}
async function mitteStueckliste() {
  c.mitte.innerHTML = '<div class="dk-abschnitt"><h2>Stückliste</h2><div class="dk-inhalt">Wird geladen …</div></div>';
  try {
    const { zeilen } = await api(url(st.id) + '/stueckliste'), o = c.mitte.querySelector('.dk-inhalt'); if (!o) return;
    const leit = st.aufbau.leitungen ?? [];
    o.innerHTML = `<table class="ow-tabelle"><thead><tr><th>Anzahl</th><th>Bauteil</th><th>Werte</th><th>Kennungen</th><th>Bestand</th></tr></thead><tbody>${zeilen.map((z) => `<tr><td class="re">${z.anzahl}</td><td>${esc(z.bauteil)}</td><td>${esc(z.werte)}</td><td>${esc(z.ids.join(', '))}</td><td>${esc(z.bestand ?? z.status ?? '')}</td></tr>`).join('') || '<tr><td colspan="5">Noch keine Bauteile.</td></tr>'}</tbody></table>
      <h3>Drähte</h3><table class="ow-tabelle"><thead><tr><th>Leitung</th><th>Farbe</th><th>Von → nach</th><th class="re">Länge</th></tr></thead><tbody>${leit.map((l) => `<tr><td>${esc(l.id)}</td><td><i class="dk-punkt" style="background:${farbe(l.farbe)}"></i>${esc(farbName(l.farbe))}${l.seite === 'unten' ? ' (unten)' : ''}</td><td><code>${esc(l.von)} → ${esc(l.nach)}</code></td><td class="re">${l.laenge_mm ? `${String(l.laenge_mm).replace('.', ',')} mm` : '–'}</td></tr>`).join('') || '<tr><td colspan="4">Noch keine Drähte.</td></tr>'}</tbody></table>`;
  } catch (e) { const o = c.mitte.querySelector('.dk-inhalt'); if (o) o.textContent = e.message; }
}
function mitteMessungen() {
  const m = st.aufbau.messungen ?? [], weitere = st.stand.weitere ?? [];
  c.mitte.innerHTML = `<div class="dk-abschnitt"><h2>Messungen</h2>${m.length ? `<table class="ow-tabelle"><thead><tr><th>Messung</th><th>Größe</th><th>An</th><th class="re">Messwert</th><th>Gerät</th><th>Datum</th></tr></thead><tbody>${m.map((x) => `<tr><td>${esc(x.id)}</td><td>${esc(x.groesse)}</td><td>${esc(typeof x.an === 'object' ? Object.values(x.an).join(' – ') : x.an)}</td><td class="re">${esc(x.text ?? `${x.wert ?? '–'} ${x.einheit ?? ''}`)}</td><td>${esc(x.geraet ?? '')}</td><td>${esc(x.datum ?? '')}</td></tr>`).join('')}</tbody></table>` : '<p class="dk-unter">Noch keine Messungen. In der Werkbank mit „Messen“ einen Wert eintragen, er steht dann neben dem gerechneten.</p>'}
    ${weitere.length ? `<h3>Weitere Messwerte · ohne Rechenvergleich</h3><table class="ow-tabelle"><tbody>${weitere.map((x) => `<tr><td>${esc(x.an)}</td><td>${esc(x.groesse)}</td><td class="re">${esc(x.wert)}</td><td>${esc(x.geraet ?? '')}</td><td>${esc(x.datum ?? '')}</td></tr>`).join('')}</tbody></table>` : ''}</div>`;
}
async function mitteBilder() {
  const bilder = [];
  if (st.aufbau && !st.aufbau.beispiel) bilder.push({ titel: 'Vorschau (malt die Werkbank)', src: `/datei/lager/${encodeURIComponent(st.id)}/bild.png?v=${Date.now()}` });
  c.mitte.innerHTML = `<div class="dk-abschnitt"><h2>Bilder</h2><div class="dk-bilder">${bilder.map((b) => `<figure><img alt="" src="${esc(b.src)}" onerror="this.closest('figure').remove()"><figcaption>${esc(b.titel)}</figcaption></figure>`).join('')}</div>
    <p class="dk-unter">Fotos und Bilder legst du in den Ordner des Aufbaus (Aufbauten › Im Finder); „Bild und Stückliste“ in der Werkbank legt dort ein Bild ab.</p></div>`;
  try {
    const { dateien } = await api(url(st.id) + '/bilder'); const o = c.mitte.querySelector('.dk-bilder'); if (!o) return;
    o.insertAdjacentHTML('beforeend', dateien.map((d) => `<figure><img alt="" loading="lazy" src="${esc(d.url)}"><figcaption>${esc(d.name)}</figcaption></figure>`).join(''));
  } catch { /* ohne weitere Bilder */ }
}
function mitteNotizen() {
  c.mitte.innerHTML = `<div class="dk-abschnitt"><h2>Notizen</h2><textarea class="dk-notiz" rows="16" maxlength="8000" placeholder="Was zu diesem Aufbau gehört: Beobachtungen, Fragen, Ideen …" ${st.aufbau.beispiel ? 'disabled' : ''}>${esc(st.doku.notiz)}</textarea>
    <p class="dk-unter">Speichert beim Verlassen des Felds. Der Agent liest und ergänzt sie mit doku_lesen und doku_setzen.</p></div>`;
  const t = c.mitte.querySelector('.dk-notiz');
  t.onchange = async () => { if (schreibt) return; schreibt = true; try { const r = await post(url(st.id) + '/doku', { basis: st.aufbau.basis, notiz: t.value }); st.aufbau.basis = r.aufbau.basis; st.doku = r.doku; c.toast('Notiz gespeichert'); linksZeigen(); } catch (e) { c.toast(e.message, 4000); } finally { schreibt = false; } };
}

function allesZeigen() {
  if (!c || !st.doku) return;
  linksZeigen();
  ({ steckfolge: mitteSchritt, stand: mitteStand, stueckliste: mitteStueckliste, messungen: mitteMessungen, bilder: mitteBilder, notizen: mitteNotizen }[st.teil] ?? mitteSchritt)();
  rechtsZeigen(); kopfAufbau();
}
// Kopfleiste: Titel des Aufbaus mit Wahl, PDF auf Wunsch, In der Werkbank öffnen
async function kopfAufbau() {
  const t = document.querySelector('#top-links .titelz'); if (!t || !st.aufbau) return;
  t.innerHTML = `Doku <span class="dk-titel-aufbau">${esc(st.aufbau.titel)}${st.stand.stufe ? ` · ${esc(STUFEN[st.stand.stufe] ?? '')}` : ''}</span>`;
}
async function aufbauWahl() {
  const liste = (await api('/api/app/ohm/aufbauten')).aufbauten, k = document.getElementById('dk-wahl'); if (!k) return;
  k.innerHTML = liste.map((a) => `<option value="${esc(a.id)}"${a.id === st.id ? ' selected' : ''}>${esc(a.titel)}${a.beispiel ? ' (Beispiel)' : ''}</option>`).join('');
}

export default {
  id: 'doku', titel: 'Doku', layout: { links: true, rechts: true },
  async aktivieren(k) {
    c = k; st = neuerStand(); const meine = c;
    linksKlicks();
    try { const d = await api('/api/app/ohm/bauteile?nur=katalog'); if (meine !== c) return; katalog = d.katalog; modelleSetzen(d.modelle); } catch { katalog = { bauteile: [], traeger: [] }; }
    let id = k.aufbau ?? (() => { try { return localStorage.getItem(MERKEN); } catch { return null; } })();
    const liste = (await api('/api/app/ohm/aufbauten')).aufbauten; if (meine !== c) return;
    if (!id || !liste.some((a) => a.id === id)) id = liste.find((a) => !a.beispiel)?.id ?? liste[0]?.id ?? null;
    if (!id) { c.mitte.innerHTML = '<div class="leerzustand">Noch kein Aufbau. In der Werkbank einen anlegen, die Doku entsteht dann von selbst.</div>'; return; }
    if (k.teil && TEILE.some(([t]) => t === k.teil)) st.teil = k.teil;
    await laden(id); if (meine !== c) return;
    aufbauWahl();
    uhr = setInterval(nachziehen, 2000);
  },
  deaktivieren() { clearInterval(uhr); ladeNr++; bauNr++; if (w3) { w3.beiBlick = null; w3.el.remove(); } c = null; },
  kopf({ rechts }) {
    rechts.insertAdjacentHTML('beforeend', `<label class="dk-wahl-o">${sym('layers')}<select id="dk-wahl" aria-label="Aufbau wählen"></select></label><button class="kn" id="dk-pdf" title="Schaltplan als PDF (nur auf Wunsch)">${sym('file-down')}PDF</button><button class="kn haupt" id="dk-werkbank">${sym('circuit-board')}In der Werkbank öffnen</button>`);
    rechts.querySelector('#dk-wahl').onchange = (e) => { st.teil = 'steckfolge'; laden(e.target.value); };
    rechts.querySelector('#dk-werkbank').onclick = () => st?.id && c?.bereich('werkbank', { aufbau: st.id });
    rechts.querySelector('#dk-pdf').onclick = async () => { if (!st?.id) return; try { const r = await post(url(st.id) + '/schaltplan/pdf', { basis: st.aufbau.basis, format: 'A3', blatt: true }); c.toast(r.datei ? `PDF liegt im Ordner des Aufbaus: ${r.datei.split('/').slice(-2).join('/')}` : 'PDF erstellt', 5000); } catch (e) { c.toast(e.message, 5000); } };
    if (st?.id) aufbauWahl();
  },
  // Für Agenten (zustand_lesen, zustand_setzen) und die Live-Leiste (zeigt: bereich doku, markiere zeige)
  zustand: () => ({ aufbau: st?.id ?? null, basis: st?.aufbau?.basis ?? null, teil: st?.teil, schritt: st?.schritt ?? 0, kennung: st?.doku?.schritte[st?.schritt ?? 0]?.kennung ?? null, gesteckt: st?.doku?.gesteckt ?? 0, leitungen: st?.doku?.leitungen ?? 0, durchsicht: st?.durchsicht, enden: st?.enden,
    angebot: { teil: TEILE.map(([t]) => t), schritt: `0 bis ${(st?.doku?.schritte.length ?? 1) - 1} oder eine Leitung wie L4` } }),
  async zustandSetzen(w = {}) {
    if (!c) return null;
    if (w.aufbau && w.aufbau !== st.id) await laden(String(w.aufbau));
    if (w.teil !== undefined) { if (!TEILE.some(([t]) => t === w.teil)) throw new Error(`teil: ${TEILE.map(([t]) => t).join(', ')}`); st.teil = w.teil; }
    if (w.schritt !== undefined) { const s = st.doku.schritte, i = typeof w.schritt === 'number' ? w.schritt : s.findIndex((x) => x.kennung === String(w.schritt)); if (i < 0 || i >= s.length) throw new Error(`schritt: 0 bis ${s.length - 1} oder eine Leitung`); st.teil = 'steckfolge'; st.schritt = i; }
    if (w.durchsicht !== undefined) st.durchsicht = !!w.durchsicht;
    if (w.enden !== undefined) st.enden = !!w.enden;
    allesZeigen(); return this.zustand();
  },
  async zeigen(kennung) { if (!c) return false; const [id, teil] = String(kennung ?? '').split('/'); await laden(id); if (teil) { const i = st.doku.schritte.findIndex((x) => x.kennung === teil); if (i >= 0) { st.teil = 'steckfolge'; st.schritt = i; allesZeigen(); } } return true; },
  sicht() {
    if (!st?.doku) return 'Doku ohne geladenen Aufbau';
    const x = st.doku.schritte[st.schritt];
    return `Doku: Aufbau „${st.aufbau.titel}“ (${st.id}), Abschnitt ${TEILE.find(([t]) => t === st.teil)?.[1]}, ${st.teil === 'steckfolge' ? `Schritt ${String(x.nr).padStart(2, '0')} ${x.titel}${x.art === 'leitung' ? ` (${x.leitung}, ${x.von.loch} → ${x.nach.loch})` : ''}, ` : ''}${st.doku.gesteckt} von ${st.doku.leitungen} Drähten gesteckt`;
  },
};

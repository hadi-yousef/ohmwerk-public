// Blatt „Schaltplan“ im Feldbuch-Streifen der Werkbank: Stromlaufplan als SVG über der Bühne, Symbole ziehen, R dreht,
// Esc oder Rechtsklick bricht das Ziehen ab; daneben der Steckplan als Tabelle (nur Ansicht, Sprung zum Teil; Umstecken mit den Werkzeugen der Werkbank).
// Jede Änderung geht mit der Basis an den Server; ist der Aufbau inzwischen anders (409), lädt das Blatt neu und sagt es. Format: docs/SCHALTPLAN.md.
// Aufruf aus public/ohm/streifen.js: schaltplanBlatt(mitte, s, waehlen) beim Blatt „schaltplan“, sonst schaltplanWeg(mitte).
import { esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { fertig, RAST, DREHUNGEN } from './schaltplan-modell.js';
import { schaltplanSvg } from './schaltplan-svg.js';
import { LEITUNGSFARBEN, alsHex } from './farben.js';

const weg = (id) => '/api/app/ohm/aufbau/' + encodeURIComponent(id) + '/schaltplan';
const z = { id: null, basis: null, d: null, ort: null, s: null, waehlen: null, ansicht: 'plan', auswahl: null, zug: null, nr: 0, laedt: false, fehler: '', hinweis: '', warten: false };

export function schaltplanWeg(mitte) {
  mitte.querySelector('.ow-sp')?.remove();
  if (z.ort && !z.ort.isConnected) { z.ort = null; z.zug = null; }
}

export async function schaltplanBlatt(mitte, s, waehlen) {
  z.s = s; z.waehlen = waehlen;
  if (!z.ort || !mitte.contains(z.ort)) { z.ort?.remove(); z.ort = aufbauen(mitte); }
  const a = s.aufbau; if (!a) return;
  if (z.zug) { z.warten = true; return; }   // nach dem Ziehen nachholen
  if (z.id === a.id && z.basis === a.basis && z.d) return zeichnen();
  await laden(a.id);
}

function aufbauen(mitte) {
  const ort = document.createElement('section');
  ort.className = 'ow-sp'; ort.setAttribute('aria-label', 'Schaltplan');
  ort.innerHTML = `<header class="ow-sp-kopf"><b>Schaltplan</b>
    <div class="seg ow-sp-seg" role="tablist"><b data-ansicht="plan" role="tab">Plan</b><b data-ansicht="steck" role="tab">Steckplan</b></div>
    <span class="ow-sp-rest"></span>
    <button class="kn" data-tun="drehen" title="Gewähltes Symbol um 90° drehen (R)">${sym('rotate-cw')}Drehen</button>
    <button class="kn" data-tun="auto" title="Gewähltes Symbol wieder selbst legen lassen">Automatisch</button>
    <button class="kn" data-tun="pdf" title="PDF in den Ordner des Aufbaus (export/schaltplan.pdf)">${sym('file-down')}PDF</button>
    <button class="ow-sp-zu" data-tun="zu" aria-label="Schaltplan schließen">${sym('x')}</button></header>
    <p class="ow-sp-meldung" role="status" hidden></p>
    <div class="ow-sp-flaeche" tabindex="0"></div>
    <footer class="ow-sp-fuss"></footer>`;
  mitte.append(ort);
  ort.querySelector('.ow-sp-seg').onclick = (e) => { const v = e.target.closest('[data-ansicht]')?.dataset.ansicht; if (v) { z.ansicht = v; zeichnen(); } };
  ort.querySelector('.ow-sp-kopf').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tun]')?.dataset.tun;
    if (t === 'zu') z.waehlen?.('raum');
    if (t === 'drehen') drehen();
    if (t === 'auto') zuruecksetzen();
    if (t === 'pdf') pdf(e.target.closest('button'));
  });
  const f = ort.querySelector('.ow-sp-flaeche');
  f.addEventListener('pointerdown', runter); f.addEventListener('pointermove', ziehen); f.addEventListener('pointerup', hoch); f.addEventListener('pointercancel', () => abbrechen());
  f.addEventListener('contextmenu', (e) => { if (z.zug) { e.preventDefault(); abbrechen(); } });
  f.addEventListener('click', (e) => { const r = e.target.closest('[data-sprung]'); if (r) springen(r.dataset.sprung); });
  window.addEventListener('keydown', tasten, true);
  return ort;
}

function meldung(text, art = 'hinweis') {
  const m = z.ort?.querySelector('.ow-sp-meldung'); if (!m) return;
  m.textContent = text; m.hidden = !text; m.dataset.art = art;
}

async function laden(id) {
  const n = ++z.nr; z.laedt = true; if (!z.d) zeichnen();
  try {
    const r = await fetch(weg(id), { cache: 'no-store' }), d = await r.json().catch(() => ({}));
    if (n !== z.nr) return;
    if (!r.ok) throw new Error(d.fehler || `HTTP ${r.status}`);
    uebernehmen(d); z.fehler = '';
  } catch (e) { if (n === z.nr) z.fehler = e.message; }
  finally { if (n === z.nr) { z.laedt = false; zeichnen(); } }
}
function uebernehmen(d) {
  z.d = d; z.id = d.aufbau.id; z.basis = d.aufbau.basis;
  // Die Werkbank bekommt den neuen Stand gleich mit, damit ihr nächstes Speichern nicht an einer alten Basis scheitert
  if (z.s && z.s.aufbau?.id === d.aufbau.id) z.s.aufbau = d.aufbau;
  if (z.auswahl && !d.schaltplan.symbole.some((s) => s.teil === z.auswahl)) z.auswahl = null;
}
async function senden(was, daten) {
  if (!z.d || z.d.aufbau.beispiel) { meldung('Beispiele bleiben unverändert. Erst als eigenen Aufbau kopieren.'); return null; }
  const r = await fetch(`${weg(z.id)}/${was}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...daten, basis: z.basis }) });
  const d = await r.json().catch(() => ({}));
  if (r.status === 409) { await laden(z.id); meldung('Der Aufbau wurde inzwischen geändert. Der neue Stand ist geladen, bitte die Änderung noch einmal machen.', 'warnung'); return null; }
  if (!r.ok) { meldung(d.fehler || `HTTP ${r.status}`, 'fehler'); return null; }
  return d;
}
async function lageSenden(teil, lage) {
  const d = await senden('symbol', { teil, ...lage });
  if (d) { uebernehmen(d); meldung(''); }
  zeichnen();
}

// ── Zeichnen ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function zeichnen() {
  const o = z.ort; if (!o) return;
  const f = o.querySelector('.ow-sp-flaeche'), fuss = o.querySelector('.ow-sp-fuss'), d = z.d, beispiel = !!d?.aufbau?.beispiel;
  o.querySelectorAll('.ow-sp-seg [data-ansicht]').forEach((b) => { b.classList.toggle('on', b.dataset.ansicht === z.ansicht); b.setAttribute('aria-selected', String(b.dataset.ansicht === z.ansicht)); });
  for (const t of ['drehen', 'auto']) { const b = o.querySelector(`[data-tun="${t}"]`); b.hidden = z.ansicht !== 'plan'; b.disabled = !z.auswahl || beispiel; }
  o.querySelector('[data-tun="pdf"]').disabled = !d || beispiel;
  if (!d) { f.innerHTML = `<div class="ow-sp-leer">${z.fehler ? `<b>Schaltplan lädt nicht</b>${esc(z.fehler)}` : 'Schaltplan wird gelesen …'}</div>`; fuss.textContent = ''; return; }
  if (z.ansicht === 'steck') { f.innerHTML = steckHtml(d.steckplan); f.classList.add('steck'); }
  else {
    f.classList.remove('steck');
    f.innerHTML = d.schaltplan.symbole.length ? schaltplanSvg(d.schaltplan, { auswahl: z.auswahl, titel: d.aufbau.titel }) : '<div class="ow-sp-leer"><b>Noch keine Bauteile</b>Bauteile in der Werkbank einsetzen, dann entsteht der Plan von selbst.</div>';
  }
  const offen = d.schaltplan.symbole.filter((s) => !s.kennzeichen).length, veraltet = d.schaltplan.leitungen.some((l) => l.veraltet), quer = d.schaltplan.leitungen.some((l) => l.quer);
  fuss.innerHTML = `<span>${beispiel ? 'Beispiel: nur ansehen.' : z.ansicht === 'plan' ? 'Ziehen verschiebt · R dreht · Esc oder Rechtsklick bricht ab' : 'Zeile antippen: Teil in der Werkbank zeigen'}</span>`
    + (offen ? `<span class="ow-sp-offen">${offen} Kennbuchstaben offen (kursiv)</span>` : '') + (veraltet ? '<span class="ow-sp-offen">Gespeicherter Leitungsweg passt nicht mehr, selbst verlegt</span>' : '')
    + (quer ? '<span class="ow-sp-offen">Eine Leitung fand keinen freien Weg und liegt gestrichelt: Symbole auseinanderziehen</span>' : '')
    + `<span class="ow-sp-norm">Angelehnt an EN 61082-1, IEC 60617, IEC 81346-2 · kein Konformitätsnachweis</span>`;
  if (z.fehler) meldung(z.fehler, 'fehler');
}
function farbPunkt(f) { const n = LEITUNGSFARBEN[f]; return `<span class="ow-farbe" style="background:${n === undefined ? 'transparent' : alsHex(n)}"></span>`; }
function steckHtml(st) {
  if (!st.zeilen.length) return '<div class="ow-sp-leer"><b>Noch keine Bauteile</b>Der Steckplan zeigt je Pin Loch, Netz und Steckbrücke.</div>';
  const kurz = (l) => l.kurz ?? '<i title="Kein Kurzzeichen für diese Farbe hinterlegt">offen</i>';
  const pin = st.zeilen.map((r) => `<tr data-sprung="${esc(r.teil)}"><td><b>${esc(r.kennzeichen)}</b> <span class="ow-sp-grau">${esc(r.teil)}</span></td><td>${esc(r.pin)}${r.pinTitel ? ` <span class="ow-sp-grau">${esc(r.pinTitel)}</span>` : ''}</td>
    <td>${esc(r.loch ?? 'frei')}</td><td class="ow-sp-grau">${esc(r.streifen)}</td><td>${esc(r.netz ?? '–')}</td>
    <td>${r.leitungen.map((l) => `<span class="ow-sp-ader">${farbPunkt(l.farbe)}${esc(l.id)} ${esc(l.name)} · ${kurz(l)}${l.seite === 'unten' ? ' (unten)' : ''}</span>`).join('') || '–'}</td></tr>`).join('');
  const pins = (l) => (l.length ? l.join(', ') : 'nichts');
  const leit = st.leitungen.map((l) => `<tr><td><b>${esc(l.id)}</b></td><td>${esc(l.von)}</td><td>${esc(l.nach)}</td><td>${esc(l.seite === 'unten' ? 'Unterseite' : 'Oberseite')}</td><td>${esc(pins(l.vonPins ?? []))} → ${esc(pins(l.nachPins ?? []))}</td><td><span class="ow-sp-ader">${farbPunkt(l.farbe)}${esc(l.name)}</span></td><td>${kurz(l)}</td><td>${esc(l.netz ?? '–')}</td></tr>`).join('');
  const pr = st.pruefungen.map((p) => `<p class="ow-sp-pruefung ${esc(p.stufe)}">${esc(p.text)}</p>`).join('');
  return `<div class="ow-sp-steck">${pr}<table class="ow-tabelle"><thead><tr><th>Teil</th><th>Pin</th><th>Loch</th><th>Streifen</th><th>Netz</th><th>Steckbrücke</th></tr></thead><tbody>${pin}</tbody></table>
    ${leit ? `<h3>Steckbrücken</h3><table class="ow-tabelle"><thead><tr><th>Leitung</th><th>Von</th><th>Nach</th><th>Seite</th><th>Verbindet</th><th>Farbe</th><th>Kurzzeichen</th><th>Netz</th></tr></thead><tbody>${leit}</tbody></table>` : ''}
    <p class="ow-sp-grau">Farbnamen: ${esc(st.belege.farbe)}. Kurzzeichen nach IEC 60757: ${esc(st.belege.kurzzeichen)}.</p></div>`;
}

// Zum Teil in der Werkbank: Blatt 3D, Liste „Aufbau“, Zeile des Teils antippen (wählt es wie von Hand)
function springen(teil) {
  if (!z.s) return;
  z.s.links = 'aufbau'; z.waehlen?.('raum');
  const zeile = [...document.querySelectorAll('.ow-z[data-art="teil"]')].find((x) => x.dataset.id === teil);
  if (zeile) zeile.click(); else meldung(`${teil} ist in der Liste nicht zu finden.`);
}

// ── Ziehen, Drehen ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
function planPunkt(e) { const svg = z.ort.querySelector('svg.sp-plan'), m = svg?.getScreenCTM(); if (!m) return null; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return [p.x, p.y]; }
const symbolVon = (teil) => z.d?.schaltplan.symbole.find((s) => s.teil === teil);
function runter(e) {
  if (z.ansicht !== 'plan' || e.button !== 0) { if (z.zug && e.button === 2) { e.preventDefault(); abbrechen(); } return; }
  const g = e.target.closest('.sp-symbol'); if (!g) { if (z.auswahl) { z.auswahl = null; zeichnen(); } return; }
  const s = symbolVon(g.dataset.teil), p = planPunkt(e); if (!s || !p) return;
  z.auswahl = s.teil;
  z.zug = { teil: s.teil, start: p, alt: { x: s.x, y: s.y, drehung: s.drehung }, bewegt: false, nur: !!z.d.aufbau.beispiel };
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* Zeiger schon weg */ } e.preventDefault();
  zeichnen();
}
function neuFertig() { z.d.schaltplan = fertig(z.d.schaltplan); }
function ziehen(e) {
  const g = z.zug; if (!g || g.nur) return;
  const p = planPunkt(e); if (!p) return;
  const s = symbolVon(g.teil), x = Math.round((g.alt.x + p[0] - g.start[0]) / RAST) * RAST, y = Math.round((g.alt.y + p[1] - g.start[1]) / RAST) * RAST;
  if (x === s.x && y === s.y) return;
  s.x = x; s.y = y; g.bewegt = true; neuFertig(); zeichnen();
}
async function hoch() {
  const g = z.zug; if (!g) return;
  z.zug = null;
  const s = symbolVon(g.teil);
  if (g.bewegt || s.drehung !== g.alt.drehung) await lageSenden(g.teil, { x: s.x, y: s.y, drehung: s.drehung });
  if (z.warten) { z.warten = false; if (z.s?.aufbau && z.s.aufbau.basis !== z.basis) await laden(z.s.aufbau.id); }
}
function abbrechen() {
  const g = z.zug; if (!g) return;
  z.zug = null; const s = symbolVon(g.teil);
  if (s) { Object.assign(s, g.alt); neuFertig(); }
  zeichnen(); meldung('Ziehen abgebrochen.');
  if (z.warten) { z.warten = false; if (z.s?.aufbau) laden(z.s.aufbau.id); }
}
function drehen() {
  const teil = z.zug?.teil ?? z.auswahl, s = teil && symbolVon(teil); if (!s || z.d.aufbau.beispiel) return;
  s.drehung = DREHUNGEN[(DREHUNGEN.indexOf(s.drehung) + 1) % 4]; neuFertig(); zeichnen();
  if (!z.zug) lageSenden(teil, { x: s.x, y: s.y, drehung: s.drehung });
}
function zuruecksetzen() { if (z.auswahl) senden('symbol', { teil: z.auswahl, zuruecksetzen: true }).then((d) => { if (d) { uebernehmen(d); meldung(''); } zeichnen(); }); }
async function pdf(knopf) {
  knopf.disabled = true; meldung('PDF wird gedruckt …');
  try { const d = await senden('pdf', { format: 'A4' }); if (d) meldung(`PDF liegt im Ordner des Aufbaus: export/schaltplan.pdf`); }
  finally { knopf.disabled = false; }
}
// Tasten nur, solange das Blatt offen ist und kein Eingabefeld den Fokus hat; was das Blatt nimmt, kommt nicht mehr bei der Werkbank an
function tasten(e) {
  if (!z.ort?.isConnected) { window.removeEventListener('keydown', tasten, true); return; }
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '') || document.querySelector('.web-blatt') || z.ansicht !== 'plan') return;
  if (e.key === 'Escape' && z.zug) { abbrechen(); e.preventDefault(); e.stopPropagation(); return; }
  if ((e.key === 'r' || e.key === 'R') && !e.metaKey && !e.ctrlKey && !e.altKey && (z.zug || z.auswahl)) { drehen(); e.preventDefault(); e.stopPropagation(); }
}

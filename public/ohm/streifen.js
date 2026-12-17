// Der Kopf links (Projekt und Stufe) führt in die Doku des offenen Aufbaus; die Ansichten greifen auf denselben Aufbau zu.
import { api, esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { STUFEN as stufen } from './doku-modell.js';   // Stufen des Aufbaus (Doku je Aufbau)
import { agentAbdocken, agentAndocken } from '../agent-chat.js';
import { schaltplanBlatt, schaltplanWeg } from './schaltplan.js';   // Blatt „Schaltplan“ (docs/SCHALTPLAN.md)

const ansichten = [
  ['raum','box','3D-Aufbau'], ['plan','circuit-board','Steckplan'], ['simulation','activity','Simulation'], ['schaltplan','network','Schaltplan'], ['masse','ruler-dimension-line','Mechanik'],
  ['netze','spline','Netze'], ['liste','list','Stückliste'], ['rechnung','zap','Gleichstrom'], ['messung','gauge','Messungen'],
];
export function streifenHtml(s) {
  const f = s.aufbau?.feldbuch ?? {};
  return `<nav class="fb-streifen" aria-label="Ansichten">
    <button class="fb-projekt" data-blatt="buch">${sym('book-open')}<span><b>${esc(f.projekt || 'Doku')}</b><small>${esc([f.nr,stufen[f.stufe ?? 'plan']].filter(Boolean).join(' · '))}</small></span>${sym('chevron-right')}</button>
    <div>${ansichten.map(([id,ic,n]) => `<button data-blatt="${id}" aria-pressed="${(s.blatt || 'raum') === id}">${sym(ic)}${n}</button>`).join('')}</div></nav>`;
}

// Rechte Spalte der Werkbank: oben der Inspektor, darunter der angedockte Agent-Chat. Vorher teilten sich beide die Spalte fest
// etwa 53 zu 47; bei 1180 × 760 blieben dem Verlauf zwei Zeilen (Bild vom 16.12.2026). Jetzt hat der Chat Vorrang: Die Leiste dazwischen lässt sich
// ziehen (Pfeiltasten, Doppelklick klappt die Werte bis auf ihre Reiter ein), der Chat behält mindestens CHAT_MIN, in niedrigen Fenstern startet
// der Inspektor eingeklappt. Gemerkt wird je Rechner: Anteil des Inspektors und ob er eingeklappt ist.
const CHAT_MIN = 260, INS_MIN = 120, NIEDRIG = 700, TEILUNG = 'ohmwerk:teilung';
const lies = () => { try { return JSON.parse(localStorage.getItem(TEILUNG) ?? 'null'); } catch { return null; } };
const merke = (x) => { try { localStorage.setItem(TEILUNG, JSON.stringify(x)); } catch { /* privates Fenster */ } };
export function andocken(k) {
  const ort = k.rechts;
  ort.innerHTML = `<div class="fb-inspektor"></div><div class="fb-leiste" role="separator" aria-orientation="horizontal" tabindex="-1">
    <button class="fb-teiler" type="button" aria-expanded="false">Agent</button><span class="fb-griff" aria-hidden="true"></span>
    <button class="fb-werte" type="button" hidden></button></div>`;
  const rechts = ort.firstElementChild, leiste = ort.lastElementChild, teiler = leiste.querySelector('.fb-teiler'), werte = leiste.querySelector('.fb-werte');
  let offen = false, teilung = lies() ?? {};   // { anteil: 0..1, zu: true|false }; zu fehlt: nach Fensterhöhe
  const hoehe = () => ort.getBoundingClientRect().height;
  const zu = () => offen && (teilung.zu ?? hoehe() < NIEDRIG);
  function setzen() {
    ort.classList.toggle('ow-geteilt', offen);
    rechts.classList.toggle('zu', zu());
    if (!offen) { rechts.style.removeProperty('flex-basis'); return; }
    const h = hoehe(), max = Math.max(INS_MIN, h - CHAT_MIN - leiste.offsetHeight), anteil = teilung.anteil ?? 0.36;
    rechts.style.flexBasis = zu() ? '' : `${Math.round(Math.min(max, Math.max(INS_MIN, anteil * h)))}px`;
  }
  function anzeigen() {
    teiler.setAttribute('aria-expanded', String(offen));
    teiler.innerHTML = `${sym(offen ? 'chevron-down' : 'chevron-up')}<span>${offen ? 'Agent ausblenden' : 'Agent andocken'}</span>`;
    teiler.title = offen ? 'Chat aus der Spalte nehmen (er bleibt über den Knopf „Agent“ erreichbar)' : 'Chat unter den Werten andocken';
    werte.hidden = !offen;
    if (offen) { werte.innerHTML = sym(zu() ? 'panel-top-open' : 'panel-top-close'); werte.title = zu() ? 'Werte aufklappen' : 'Werte einklappen, der Chat bekommt die Spalte'; werte.setAttribute('aria-pressed', String(!zu())); }
    leiste.tabIndex = offen ? 0 : -1; leiste.setAttribute('aria-label', offen ? 'Teiler zwischen Werten und Chat: ziehen oder Pfeiltasten' : 'Agent');
    setzen();
  }
  const klappen = (z = !zu()) => { teilung = { ...teilung, zu: z }; merke(teilung); anzeigen(); };
  async function start() {
    if (!ort.contains(teiler)) return;
    try {
      if (offen) { agentAbdocken(); offen = false; }
      else offen = await agentAndocken(ort);
      anzeigen();
      try { localStorage.setItem('ohmwerk:dock', offen ? '1' : '0'); } catch { /* privates Fenster */ }
    } catch (e) { agentAbdocken(); k.toast(e.message); }
  }
  // Ziehen: Höhe des Inspektors folgt dem Zeiger; unter INS_MIN klappt er ein, darüber wieder auf
  leiste.addEventListener('pointerdown', (e) => {
    if (!offen || e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault(); leiste.setPointerCapture(e.pointerId); leiste.classList.add('zieht');
    const oben = ort.getBoundingClientRect().top;
    const zieh = (m) => { const y = m.clientY - oben, h = hoehe(); teilung = y < INS_MIN * 0.75 ? { ...teilung, zu: true } : { zu: false, anteil: Math.min(0.8, Math.max(0, y / h)) }; anzeigen(); };
    const los = () => { leiste.classList.remove('zieht'); leiste.removeEventListener('pointermove', zieh); merke(teilung); };
    leiste.addEventListener('pointermove', zieh); leiste.addEventListener('pointerup', los, { once: true }); leiste.addEventListener('pointercancel', los, { once: true });
  });
  leiste.addEventListener('dblclick', (e) => { if (offen && !e.target.closest('button')) klappen(); });
  leiste.addEventListener('keydown', (e) => {
    if (!offen || e.target !== leiste) return;
    const h = hoehe(), schritt = 32 / h, a = teilung.anteil ?? 0.36;
    if (e.key === 'ArrowUp') teilung = { zu: false, anteil: Math.max(0, (zu() ? INS_MIN / h : a) - schritt) };
    else if (e.key === 'ArrowDown') teilung = { zu: false, anteil: Math.min(0.8, (zu() ? INS_MIN / h : a) + schritt) };
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); klappen(); return; }
    else return;
    e.preventDefault(); merke(teilung); anzeigen();
  });
  werte.onclick = () => klappen();
  // Eingeklappt bleiben die Reiter sichtbar: ein Klick darauf klappt die Werte wieder auf
  rechts.addEventListener('click', (e) => { if (zu() && e.target.closest('[data-r]')) klappen(false); });
  const beob = new ResizeObserver(() => setzen()); beob.observe(ort);
  anzeigen();
  teiler.onclick = start;
  try {
    if (localStorage.getItem('ohmwerk:dock') === '1') {
      if (window.engineBereit) start();
      else window.addEventListener('engine-bereit', start, { once: true });
    }
  } catch { /* privates Fenster */ }
  return { ...k, rechts, abbauen() {
    beob.disconnect();
    window.removeEventListener('engine-bereit', start);
    agentAbdocken();
  } };
}

function tabelle(kopf, zeilen, leer) {
  if (!zeilen.length) return `<p>${esc(leer)}</p>`;
  return `<table class="ow-tabelle"><thead><tr>${kopf.map(k => `<th>${k}</th>`).join('')}</tr></thead><tbody>${zeilen.map(z =>
    `<tr>${z.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
export async function schublade(mitte, s, messen, waehlen) {
  const a = s.aufbau, e = s.ergebnis, id = s.blatt;
  if (id === 'schaltplan' && a) { mitte.querySelector('.fb-auszug')?.remove(); return schaltplanBlatt(mitte, s, waehlen); }
  schaltplanWeg(mitte);
  mitte.querySelector('.fb-auszug')?.remove();
  if (!a || !id || ['raum','plan','simulation'].includes(id)) return;
  const ort = document.createElement('section');
  ort.className = 'fb-auszug';
  ort.innerHTML = `<header><b>${ansichten.find(x => x[0] === id)[2]}</b><button aria-label="Schließen">${sym('x')}</button></header><div>Wird geladen …</div>`;
  mitte.append(ort);
  ort.querySelector('button').onclick = () => waehlen('raum');
  const box = ort.lastElementChild;
  try {
    if (id === 'messung') {
      const weitere = a.feldbuch?.weitere ?? [];
      box.innerHTML = a.messungen?.length || !weitere.length ? messen(() => true) : '';
      if (weitere.length) box.innerHTML += '<p>Weitere Messwerte · ohne Rechenvergleich</p>' +
        tabelle(['Teil','Größe','Messwert','Gerät','Datum'], weitere.map(m => [m.an,m.groesse,m.wert,m.geraet,m.datum]));
    }
    if (id === 'masse') box.innerHTML = tabelle(['Maß','Abstand','Notiz'], (a.masse ?? []).map(m =>
      [m.id, String(m.laenge_mm).replace('.', ',') + ' mm', m.notiz]), 'Mit „Maß“ zwei Punkte auf der Bühne wählen.');
    if (id === 'netze') box.innerHTML = tabelle(['Netz','Verbundene Punkte'], (e?.netze ?? []).map(n => [n.id,n.punkte.join(' · ')]), s.fehler || 'Noch keine Netze.');
    if (id === 'liste') {
      const { zeilen } = await api('/api/app/ohm/aufbau/' + encodeURIComponent(a.id) + '/stueckliste');
      box.innerHTML = tabelle(['Anzahl','Bauteil','Werte','Kennungen'], zeilen.map(z => [z.anzahl,z.bauteil,z.werte,z.ids.join(', ')]), 'Noch keine Bauteile.');
    }
    if (id === 'rechnung') {
      const reihe = (e?.bauteile ?? []).map(b => [b.id,...['U','I','P'].map(k => b.groessen?.find(g => g.name === k)?.text ?? '–')]);
      const hinweise = [s.fehler,...(e?.pruefungen ?? []).filter(p => p.stufe === 'fehler').map(p => p.text),...(a.feldbuch?.import?.warnungen ?? [])].filter(Boolean);
      box.innerHTML = hinweise.map(h => `<p class="fb-warnung">${esc(h)}</p>`).join('') +
        tabelle(['Teil','Spannung','Strom','Leistung'], e?.zustand === 'nur_netze' ? [] : reihe, e?.zustand === 'nur_netze' ? 'Nur die Verdrahtung kann geprüft werden.' : 'Noch keine berechenbaren Bauteile.');
    }
  } catch (x) { box.textContent = x.message; }
}

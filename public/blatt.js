// Blatt (Dialog) statt prompt und confirm: hängt von der Kopfleiste herab, mittig, Schleier dahinter,
// (bausteine.html, „Blatt“). Schleier und Blatt liegen über dem schwebenden Agent-Chat (vorlage.css, .vl-schleier und .vl-blatt).
//   blattAuf({ titel, text, felder: [{ id, name, platzhalter, wert, mehrzeilig, vorschlaege }], knopf, tun })
//   tun(werte) läuft beim Hauptknopf oder mit Enter (im mehrzeiligen Feld ⌘ Enter). Wirft es, bleibt das Blatt offen und zeigt den Fehler.
//   Esc, „Abbrechen“ und ein Klick auf den Schleier schließen es.
import { esc } from './gemeinsam.js';

let schliessen = null;
export const blattZu = () => schliessen?.();
export function blattAuf({ titel, text = '', felder = [], knopf = 'Anlegen', tun }) {
  schliessen?.();
  const schleier = document.createElement('div'), b = document.createElement('div');
  schleier.className = 'web-schleier vl-schleier'; b.className = 'web-blatt vl-blatt'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', titel);
  b.innerHTML = `<h2>${esc(titel)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${felder.map((f) => {
    const id = `blatt-${f.id}`, liste = f.vorschlaege?.length ? `blatt-l-${f.id}` : '';
    const ein = f.mehrzeilig ? `<textarea class="web-ein" id="${id}" data-f="${esc(f.id)}" placeholder="${esc(f.platzhalter ?? '')}">${esc(f.wert ?? '')}</textarea>`
      : `<input class="web-ein" id="${id}" data-f="${esc(f.id)}" placeholder="${esc(f.platzhalter ?? '')}" value="${esc(f.wert ?? '')}" autocomplete="off" spellcheck="false"${liste ? ` list="${liste}"` : ''}>`;
    return `<div class="web-feld${f.mehrzeilig ? ' oben' : ''}"><label for="${id}">${esc(f.name)}</label>${ein}</div>${liste ? `<datalist id="${liste}">${f.vorschlaege.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>` : ''}`;
  }).join('')}<p class="vl-blatt-fehler" hidden></p><div class="web-knoepfe"><button class="kn" data-zu>Abbrechen</button><button class="kn haupt" data-ok>${esc(knopf)}</button></div>`;
  document.body.append(schleier, b);
  const fehler = b.querySelector('.vl-blatt-fehler'), ok = b.querySelector('[data-ok]');
  const zu = () => { if (schliessen !== zu) return; schliessen = null; schleier.remove(); b.remove(); document.removeEventListener('keydown', taste, true); };
  const los = async () => {
    const werte = Object.fromEntries([...b.querySelectorAll('[data-f]')].map((e) => [e.dataset.f, e.value]));
    ok.disabled = true; fehler.hidden = true;
    try { await tun(werte); zu(); } catch (e) { fehler.textContent = e.message; fehler.hidden = false; ok.disabled = false; }
  };
  // Solange das Blatt offen ist, gehören ihm Enter und Esc (sonst liefen dahinter Kürzel der Engine)
  function taste(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zu(); }
    else if (e.key === 'Enter' && (e.target.tagName !== 'TEXTAREA' || e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); if (!ok.disabled) los(); }
  }
  document.addEventListener('keydown', taste, true);
  schleier.onclick = zu; b.querySelector('[data-zu]').onclick = zu; ok.onclick = los;
  b.querySelector('[data-f]')?.focus();
  schliessen = zu;
}

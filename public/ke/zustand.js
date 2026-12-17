export const WIN = /Windows/i.test(navigator.userAgent);
export const dateiManager = WIN ? 'Explorer' : 'Finder';
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export { toast } from '../gemeinsam.js';
// geändert haben. Hier hat der Bereich 3D-Render nie ein rechtes Feld, darum genügt ein Ereignis auf document („ke-felder“), das niemand braucht.
export const felder = {};
export const senden = (typ, wert) => document.dispatchEvent(new CustomEvent(`ke-${typ}`, { detail: wert }));
// Frage als Blatt statt confirm und alert für lernen.js und stufen-ansicht.js. Die Funktion ist wörtlich aus
let fragZu = null;
export function fragBlatt({ titel, text = '', knopf = 'OK', tun = async () => {} }) {
  fragZu?.();
  const schleier = document.createElement('div'), b = document.createElement('div');
  schleier.className = 'web-schleier ke-oben'; b.className = 'web-blatt ke-oben ke-frage'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); b.setAttribute('aria-label', titel);
  b.innerHTML = `<h2>${esc(titel)}</h2>${String(text).split(/\n+/).filter(Boolean).map((z) => `<p>${esc(z)}</p>`).join('')}`
    + `<p class="ke-frage-fehler" role="alert" hidden></p><div class="web-knoepfe"><button class="kn" data-zu>Abbrechen</button><button class="kn haupt" data-ok>${esc(knopf)}</button></div>`;
  document.body.append(schleier, b);
  const fehler = b.querySelector('.ke-frage-fehler'), ok = b.querySelector('[data-ok]');
  const zu = () => { if (fragZu !== zu) return; fragZu = null; schleier.remove(); b.remove(); document.removeEventListener('keydown', taste, true); };
  const los = async () => {
    ok.disabled = true; fehler.hidden = true;
    try { await tun(); zu(); } catch (e) { fehler.textContent = e.message; fehler.hidden = false; ok.disabled = false; }
  };
  function taste(e) {   // solange das Blatt offen ist, gehören ihm Enter und Esc (sonst liefen dahinter Kürzel der Engine)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); zu(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!ok.disabled) los(); }
  }
  document.addEventListener('keydown', taste, true);
  schleier.onclick = zu; b.querySelector('[data-zu]').onclick = zu; ok.onclick = los; ok.focus();
  fragZu = zu;
}

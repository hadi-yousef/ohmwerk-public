// Kleine Helfer für alle Bereiche: Schnittstelle, Maskieren, schlichtes Markdown (mit Überschriften und Tabellen für Berichte), Uhrzeit.
export async function api(pfad, opt) {
  const r = await fetch(pfad, { cache: 'no-store', ...opt });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.fehler || `HTTP ${r.status}`);
  return d;
}
export const post = (pfad, o = {}) => api(pfad, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
// Kurze Rückmeldung unten
export function toast(text, ms = 3000) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; document.body.append(t); setTimeout(() => t.remove(), ms); }
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>').replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>').replace(/\[([^\]]+)\]\([^)\s]*\)/g, '$1');   // Verweise ins Dokument oder auf Dateien: nur der Text
// Absätze, Listen, Überschriften, Tabellen, **fett**, `code`, Links. Reicht für Antworten der Agenten und die Erfindungsberichte.
export function md(t) {
  return String(t ?? '').trim().split(/\n\s*\n/).map((a) => {
    const z = a.split('\n').filter((l) => l.trim() !== '');
    if (!z.length) return '';
    if (z.every((l) => /^\s*\|/.test(l))) {
      const zellen = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const reihen = z.filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l)).map(zellen);
      return `<table class="md"><thead><tr>${reihen[0].map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${reihen.slice(1).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    }
    if (z.every((l) => /^\s*[-*•]\s+/.test(l))) return `<ul>${z.map((l) => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ''))}</li>`).join('')}</ul>`;
    if (z.every((l) => /^\s*\d+[.)]\s+/.test(l))) return `<ol>${z.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
    return z.map((l) => { const h = /^(#{1,6})\s+(.*)$/.exec(l); return h ? `<h${Math.min(6, h[1].length + 1)}>${inline(h[2])}</h${Math.min(6, h[1].length + 1)}>` : null; }).every(Boolean)
      ? z.map((l) => { const h = /^(#{1,6})\s+(.*)$/.exec(l); const n = Math.min(6, h[1].length + 1); return `<h${n}>${inline(h[2])}</h${n}>`; }).join('')
      : `<p>${z.map((l) => { const h = /^(#{1,6})\s+(.*)$/.exec(l); return h ? `<b>${inline(h[2])}</b>` : inline(l); }).join('<br>')}</p>`;
  }).join('');
}
export function uhr(ms) {
  const d = new Date(ms), heute = new Date().toDateString() === d.toDateString();
  return (heute ? '' : `${d.getDate()}.${d.getMonth() + 1}. `) + d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
}
export function seit(ms) {
  const m = Math.round((Date.now() - ms) / 60e3);
  return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} min` : m < 24 * 60 ? `vor ${Math.round(m / 60)} h` : uhr(ms);
}
export const tag = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('de-AT', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }); };
// Zahlen auf Deutsch, feste Nachkommastellen nur wo nötig
export const zahl = (x, stellen = 2) => (x == null || isNaN(x) ? '–' : Number(x).toLocaleString('de-AT', { maximumFractionDigits: stellen, minimumFractionDigits: 0 }));
export const prozent = (x, stellen = 1) => (x == null || isNaN(x) ? '–' : `${x > 0 ? '+' : ''}${Number(x).toLocaleString('de-AT', { maximumFractionDigits: stellen })} %`);
// Nur http(s)-Adressen werden Links (Zweite Prüfung 09.11.2026, Fund 4); alles andere wird leer
export const link = (u) => (/^https?:\/\//i.test(String(u ?? '')) ? esc(u) : '');
export const ca = (text, farbe = '') => `<span class="ca ${farbe}">${esc(text)}</span>`;
// Windows: Strg statt ⌘ und Explorer statt Finder
export const WIN = /Win/i.test(globalThis.navigator?.platform ?? '');
export const dateiManager = WIN ? 'Explorer' : 'Finder';
export const tastenName = (n) => `${WIN ? 'Strg+' : '⌘'}${n}`;
export const groesse = (b) => (b >= 1e9 ? `${zahl(b / 1e9, 1)} GB` : b >= 1e6 ? `${zahl(b / 1e6, 1)} MB` : `${Math.max(1, Math.round((b ?? 0) / 1e3))} KB`);

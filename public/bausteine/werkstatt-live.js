// in der Mitte die Bühne (neuestes Bild oder die letzten Schritte, unten die Zeile „Läuft gerade“), rechts Protokoll und Bilder.
// Jede Arbeit meldet sich mit `node werkzeuge/stand.mjs <id> "Text"` (Vertrag referenz/07-werkstatt-live.md). Orange nach 10 min ohne Meldung.
// In der Referenz-Engine ist der Bereich Werkstatt leer. Braucht deine Werkstatt diese Live-Ansicht,
// schreib in public/bereiche/werkstatt.js nur: export { default } from '../bausteine/werkstatt-live.js';
import { api, esc, seit, uhr } from '../gemeinsam.js';
import { sym } from '../symbole.js';
const HAENGT = 10 * 60e3;
let c, takt = null, wahl = null, letzte = null, rtab = 'protokoll';
const datei = (id, p) => `/datei/werkstatt/${encodeURIComponent(id)}/${p.split('/').map(encodeURIComponent).join('/')}`;
const zustand = (s) => (s.fehler ? 'fehler' : !s.laeuft ? 'fertig' : Date.now() - s.zeit > HAENGT ? 'haengt' : 'arbeitet');
const NAME = { arbeitet: 'Läuft', haengt: 'Hängt?', fehler: 'Fehler', fertig: 'Fertig' }, FARBE = { arbeitet: 'b', haengt: 'o', fehler: 'r', fertig: 'g' };
export default {
  id: 'werkstatt', titel: 'Werkstatt', layout: { links: true, rechts: true },
  async aktivieren(ctx) { c = ctx; letzte = null; c.links.onclick = (e) => { const k = e.target.closest('[data-id]'); if (k) { wahl = k.dataset.id; zeichnen(); } }; c.rechts.onclick = (e) => { const t = e.target.closest('.tab[data-t]'); if (t) { rtab = t.dataset.t; rechts(); } }; await laden(); takt = setInterval(laden, 2000); },
  deaktivieren() { clearInterval(takt); },
  kopf({ links }) { const L = letzte ?? []; links.innerHTML = `<span class="titelz">Werkstatt</span><span class="chipk">${L.filter((s) => s.laeuft).length} laufen</span>`; },
  sicht: () => { const L = letzte ?? [], s = L.find((x) => x.id === wahl); return s ? `Arbeit „${s.titel ?? s.id}“ gewählt (${NAME[zustand(s)]})` : `${L.filter((x) => x.laeuft).length} Arbeiten laufen`; },
};
async function laden() {
  let d; try { d = await api('/api/app/werkstatt'); } catch (e) { c.mitte.innerHTML = `<div class="fehlerbox"><b>Werkstatt nicht lesbar</b>${esc(e.message)}</div>`; return; }
  const neu = JSON.stringify(d.staende); if (neu === JSON.stringify(letzte)) return; letzte = d.staende;
  if (!wahl || !letzte.some((s) => s.id === wahl)) wahl = letzte.find((s) => s.laeuft)?.id ?? letzte[0]?.id ?? null;
  zeichnen();
}
function zeichnen() {
  const L = letzte ?? [], offen = L.filter((s) => s.laeuft), fertig = L.filter((s) => !s.laeuft);
  const li = (s) => { const z = zustand(s); return `<button class="li${s.id === wahl ? ' on' : ''}" data-id="${esc(s.id)}"><i class="p ${FARBE[z]}"></i><span class="nm">${esc(s.titel ?? s.id)}<small>${NAME[z]}${s.von ? ` · Schritt ${s.schritt} von ${s.von}` : ''} · ${seit(s.zeit)}</small></span></button>`; };
  c.links.innerHTML = `<div class="vl-rolle"><div class="bh">Gerade</div>${offen.map(li).join('') || '<div class="hinweis">Gerade läuft nichts.</div>'}<div class="bh">Fertig</div>${fertig.slice(0, 30).map(li).join('')}</div>`;
  const s = L.find((x) => x.id === wahl);
  if (!s) { c.mitte.innerHTML = `<div class="leerzustand">${sym('hammer')}<b>Nichts in der Werkstatt</b><p>Sobald eine Arbeit einen Schritt meldet, siehst du sie hier live.</p></div>`; c.rechts.innerHTML = ''; return; }
  const z = zustand(s), b = s.bilder?.[0], letzt = s.schritte?.at(-1);
  c.mitte.innerHTML = `<div class="vl-buehne"><div class="b">${b ? `<img alt="" src="${datei(s.id, b.pfad)}?v=${b.zeit}">` : `<div class="ticker">${(s.schritte ?? []).slice(-10).map((x, i, a) => `<div class="${i === a.length - 1 && s.laeuft ? 'jetzt' : ''}">${uhr(x.zeit)}  › ${esc(x.text)}</div>`).join('')}</div>`}</div>
    <div class="z"><span class="vl-chip"><i class="${z === 'arbeitet' ? 'live' : ''}"></i>${z === 'arbeitet' ? 'Läuft gerade' : NAME[z]}</span><b>${esc(s.titel ?? s.id)}</b><span class="tx">${esc(letzt?.text ?? '')}</span>${s.von ? `<span class="chipk">Schritt ${s.schritt} von ${s.von}</span>` : ''}</div></div>`;
  rechts();
}
function rechts() {
  const s = (letzte ?? []).find((x) => x.id === wahl); const R = c.rechts; R.className = 'feld vl-det'; if (!s) { R.innerHTML = ''; return; }
  const tabs = [['protokoll', `Protokoll<span class="n">${s.schritte?.length ?? 0}</span>`], ['bilder', `Bilder<span class="n">${s.bilder?.length ?? 0}</span>`]];
  const inhalt = rtab === 'protokoll' ? `<ul class="log">${[...(s.schritte ?? [])].reverse().map((x) => `<li class="${x.fehler ? 'fehler' : ''}"><time>${uhr(x.zeit)}</time><div><div class="was" ${x.fehler ? 'style="color:var(--red)"' : ''}>${esc(x.text)}</div></div></li>`).join('') || '<li class="hinweis">Noch kein Schritt.</li>'}</ul>`
    : `<div class="bilder">${(s.bilder ?? []).map((b) => `<figure><img alt="" loading="lazy" src="${datei(s.id, b.pfad)}?v=${b.zeit}"><figcaption>${esc(b.pfad)} · ${uhr(b.zeit)}</figcaption></figure>`).join('') || '<div class="hinweis">Noch kein Bild.</div>'}</div>${s.video ? `<video src="${datei(s.id, s.video.pfad)}" controls muted style="width:100%;margin:10px 0"></video>` : ''}`;
  R.innerHTML = `<div class="ph">${tabs.map(([i, n]) => `<button class="tab${i === rtab ? ' on' : ''}" data-t="${i}">${n}</button>`).join('')}</div><div class="det">${inhalt}</div>`;
}

// Bereich „Berichte“ (⌘5): Messprotokoll je Aufbau. Links die Aufbauten, in der Mitte das Protokoll: Kacheln, jede eigene Messung
// neben der Rechnung (Abweichung, Grenze aus der Genauigkeit des Geräts), Prüfungen des Rechenkerns und die Stückliste. Nur lesen; Messwerte trägt
// man in der Werkbank ein („Messen“ oder Inspektor › Messen).
import { api, post, esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';

const SI = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
const si = (x, e = '') => { if (x === null || x === undefined || !Number.isFinite(x)) return '–'; if (x === 0) return `0 ${e}`; const [f, p] = SI.find(([g]) => Math.abs(x) >= g * 0.9995) ?? SI[7]; return `${String(Number((x / f).toPrecision(3))).replace('.', ',').replace('-', '−')} ${p}${e}`; };
const proz = (x) => (x === null || x === undefined ? '–' : `${String(Math.round(x * 100) / 100).replace('.', ',').replace('-', '−')} %`);
let c = null, liste = [], gewaehlt = null;

async function links() {
  liste = (await api('/api/app/ohm/aufbauten')).aufbauten;
  if (gewaehlt !== ERF && (!gewaehlt || !liste.some((a) => a.id === gewaehlt))) gewaehlt = liste.find((a) => a.messungen)?.id ?? liste[0]?.id ?? null;
  let erf = 0; try { erf = (await api('/api/app/ohm/erfahrungen?status=offen')).anzahl; } catch { /* ohne */ }
  c.links.innerHTML = `<div class="ow-feld"><div class="ow-liste"><div class="ow-gruppe">Werkbank</div><button class="ow-z${gewaehlt === ERF ? ' on' : ''}" data-id="${ERF}">${sym('graduation-cap')}<span class="nm">Erfahrungen</span><span class="w">${erf ? `${erf} offen` : 'geprüft'}</span></button><div class="ow-gruppe">Messprotokolle<span>${liste.length}</span></div>${liste.map((a) => `<button class="ow-z${a.id === gewaehlt ? ' on' : ''}" data-id="${esc(a.id)}">${sym('gauge')}<span class="nm">${esc(a.titel)}</span><span class="w">${a.messungen ? `${a.messungen} Messungen` : 'keine Messung'}</span></button>`).join('') || '<div class="ow-gruppe">Noch kein Aufbau</div>'}</div></div>`;
}
// Erfahrungen: getrennt nach Praxis, Rechnung, Fehler; jede mit Beleg; Freigabe nur hier, Export nur auf Knopfdruck in eine lokale Datei
const ERF = '__erfahrungen', ART = { praxis: ['Praxis', 'gemessen am echten Aufbau', 'gauge'], simulation: ['Rechnung', 'mit dem Rechenkern gerechnet', 'calculator'], fehler: ['Fehler', 'passiert oder gefunden', 'circle-x'] };
const belegText = (b) => (b.art === 'messung' ? `Messung ${b.id} in ${b.aufbau}` : b.art === 'rechnung' ? `Rechnung ${b.aufbau}${b.teil ? ` · ${b.teil}` : ''}` : b.art === 'datenblatt' ? b.fundstelle : b.url);
async function erfahrungen() {
  const d = await api('/api/app/ohm/erfahrungen'), E = d.eintraege ?? [];
  const stand = { offen: 'offen', freigegeben: 'freigegeben', verworfen: 'verworfen' };
  const zeile = (e) => `<tr><td>${esc(e.aussage)}<div class="w-text" style="color:var(--ink2)">${e.belege.map((b) => esc(belegText(b))).join(' · ')}</div></td><td>${esc(e.von === 'agent' ? 'Agent' : 'du')}</td><td><span class="${e.status === 'freigegeben' ? 'ow-ok' : e.status === 'verworfen' ? 'ow-schlecht' : ''}">${stand[e.status]}</span></td>
    <td class="r">${e.status !== 'freigegeben' ? `<button class="kn" data-erf="${esc(e.id)}" data-ent="freigegeben">Freigeben</button>` : ''}${e.status !== 'verworfen' ? `<button class="kn" data-erf="${esc(e.id)}" data-ent="verworfen">Verwerfen</button>` : ''}</td></tr>`;
  c.mitte.innerHTML = `<div class="bib-m"><div class="bib-kopf"><div class="t"><b>Erfahrungen</b><span>Was Agent und du an den Aufbauten gelernt habt, je mit Beleg. Bleibt auf diesem Rechner; gesichert gilt nur Freigegebenes.</span></div><div class="ac"><button class="kn" id="erf-export" title="Freigegebene in eine Datei im Projekt schreiben">${sym('download')}Freigegebene exportieren</button></div></div>
    ${Object.entries(ART).map(([art, [n, u, ic]]) => { const l = E.filter((e) => e.art === art); return `<section><div class="bib-h">${sym(ic)}${n}<span>${l.length}</span><small style="margin-left:8px;color:var(--ink2)">${u}</small></div>${l.length ? `<table class="ow-tabelle" style="max-width:1100px"><tr><th>Aussage und Beleg</th><th>von</th><th>Stand</th><th></th></tr>${l.map(zeile).join('')}</table>` : '<div class="w-text" style="color:var(--ink2)">Noch nichts.</div>'}</section>`; }).join('')}</div>`;
  c.mitte.onclick = async (ev) => {
    const k = ev.target.closest('[data-erf]');
    if (k) { try { await post(`/api/app/ohm/erfahrungen/${encodeURIComponent(k.dataset.erf)}/entscheiden`, { entscheidung: k.dataset.ent }); await links(); await erfahrungen(); } catch (x) { c.toast(x.message, 5000); } return; }
    if (ev.target.closest('#erf-export')) { try { const r = await post('/api/app/ohm/erfahrungen/export', {}); c.toast(`${r.anzahl} freigegebene Erfahrungen in ${r.datei}`, 6000); } catch (x) { c.toast(x.message, 5000); } }
  };
}
async function mitte() {
  if (gewaehlt === ERF) return erfahrungen();
  c.mitte.onclick = null;
  if (!gewaehlt) { c.mitte.innerHTML = `<div class="leerzustand vl-leer">${sym('file-text')}<b>Noch kein Aufbau</b><p>In der Werkbank einen Aufbau anlegen und messen; das Protokoll steht dann hier.</p></div>`; return; }
  const [a, r, s] = await Promise.all([api(`/api/app/ohm/aufbau/${encodeURIComponent(gewaehlt)}`), api(`/api/app/ohm/aufbau/${encodeURIComponent(gewaehlt)}/rechnen`).catch((e) => ({ fehler: e.message })), api(`/api/app/ohm/aufbau/${encodeURIComponent(gewaehlt)}/stueckliste`).catch(() => ({ zeilen: [] }))]);
  const A = a.aufbau, E = r.ergebnis, M = A.messungen ?? [], V = new Map((E?.messungen ?? []).map((m) => [m.id, m]));
  const innen = M.filter((m) => V.get(m.id)?.bewertung === 'innerhalb').length, aussen = M.filter((m) => V.get(m.id)?.bewertung === 'ausserhalb').length, P = E?.pruefungen ?? [];
  const ziel = (m) => (m.an?.bauteil ? `an ${m.an.bauteil}` : m.an?.leitung ? `in ${m.an.leitung}` : `${String(m.zwischen?.[0] ?? '').replace(/^S1:/, '')} – ${String(m.zwischen?.[1] ?? '').replace(/^S1:/, '')}`);
  const kachel = (n, v, rot = false) => `<div class="ow-kachel${rot ? ' rot' : ''}"><div class="n">${esc(n)}</div><div class="v">${esc(v)}</div></div>`;
  c.mitte.innerHTML = `<div class="bib-m"><div class="bib-kopf"><div class="t"><b>${esc(A.titel)}</b><span>Messprotokoll · Stand ${esc(new Date(A.geaendert ?? Date.now()).toLocaleString('de-AT', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }))}${r.fehler ? ` · ${esc(r.fehler)}` : ''}</span></div></div>
    <div class="ow-kacheln" style="grid-template-columns:repeat(4,minmax(0,1fr));max-width:760px">${kachel('Messungen', String(M.length))}${kachel('innerhalb der Grenze', String(innen))}${kachel('außerhalb', String(aussen), aussen > 0)}${kachel('Fehler der Rechnung', String(P.filter((p) => p.stufe === 'fehler').length), P.some((p) => p.stufe === 'fehler'))}</div>
    <section><div class="bib-h">${sym('gauge')}Gerechnet und gemessen<span>${M.length}</span></div>${M.length ? `<table class="ow-tabelle" style="max-width:1100px"><tr><th>Messung</th><th class="r">berechnet</th><th class="r">gemessen</th><th class="r">Abweichung</th><th>Bewertung</th><th>Gerät, Datum</th></tr>
      ${M.map((m) => { const v = V.get(m.id), e = { U: 'V', I: 'A', R: 'Ω' }[m.groesse];
        const b = v?.bewertung === 'innerhalb' ? `<span class="ow-ok">innerhalb ±${proz(v.grenze_prozent).replace(' %', '')} %</span>` : v?.bewertung === 'ausserhalb' ? `<span class="ow-schlecht">außerhalb ±${proz(v.grenze_prozent).replace(' %', '')} %</span>` : v?.bewertung === 'nicht_berechenbar' ? esc(v.grund ?? 'nicht berechenbar') : 'ohne Grenze (Genauigkeit des Geräts fehlt)';
        return `<tr><td>${esc(m.id)} · ${esc(m.groesse)} ${esc(ziel(m))}</td><td class="r">${si(v?.berechnet, e)}</td><td class="r">${si(m.wert, e)}</td><td class="r">${proz(v?.abweichung_prozent)}</td><td>${b}</td><td>${esc([m.geraet, m.datum?.split('-').reverse().join('.')].filter(Boolean).join(', '))}</td></tr>`; }).join('')}</table>`
      : '<div class="w-text" style="color:var(--ink2)">Noch keine eigene Messung. In der Werkbank mit „Messen“ zwei Punkte antippen oder im Inspektor › Messen einen Wert eintragen.</div>'}</section>
    <section><div class="bib-h">${sym('triangle-alert')}Prüfungen der Rechnung<span>${P.length}</span></div>${P.length ? P.map((p) => `<div class="ow-pruefung ${p.stufe}">${sym(p.stufe === 'fehler' ? 'circle-x' : p.stufe === 'warnung' ? 'triangle-alert' : 'info')}<span>${esc(p.text)}</span></div>`).join('') : '<div class="w-text" style="color:var(--ink2)">Keine Auffälligkeiten.</div>'}</section>
    <section><div class="bib-h">${sym('list')}Stückliste<span>${s.zeilen.length}</span>${A.beispiel ? '' : '<a role="button" id="b-export">Als Datei sichern</a>'}</div><table class="ow-tabelle" style="max-width:1100px"><tr><th class="r">Anzahl</th><th>Bauteil</th><th>Werte</th><th>Kennungen</th></tr>${s.zeilen.map((z) => `<tr><td class="r">${z.anzahl}</td><td>${esc(z.bauteil)}</td><td>${esc(z.werte)}</td><td>${esc(z.ids.join(' '))}</td></tr>`).join('')}</table></section></div>`;
  c.mitte.querySelector('#b-export')?.addEventListener('click', async () => { try { const d = await post(`/api/app/ohm/aufbau/${encodeURIComponent(gewaehlt)}/export`); c.toast(`Stückliste gesichert (${d.dateien.length} Dateien im Ordner export/ des Aufbaus).`, 4500); } catch (e) { c.toast(e.message, 5000); } });
}

export default {
  id: 'berichte', titel: 'Berichte', layout: { links: true, rechts: false },
  async aktivieren(k) {
    c = k; try { await links(); await mitte(); } catch (e) { c.mitte.innerHTML = `<div class="fehlerbox"><b>Berichte laden nicht</b>${esc(e.message)}</div>`; return; }
    c.links.onclick = async (e) => { const z = e.target.closest('.ow-z'); if (!z) return; gewaehlt = z.dataset.id; c.links.querySelectorAll('.ow-z').forEach((x) => x.classList.toggle('on', x.dataset.id === gewaehlt)); await mitte(); };
  },
  sicht: () => `Berichte: Messprotokoll${gewaehlt ? ` von ${gewaehlt}` : ''}`,
};

// Seit 18.11.2026 fett der Titel und grau die Frage statt des Titels klein im Kopf. Dort gebaut für Heute › „Wartet auf deine Wahl“. Server-Teil: werkzeuge/fragen-schnittstelle.mjs,
// Befehl der Agenten: werkzeuge/frage.mjs, Stylesheet: public/wahlkarten.css. Beispiel mit erfundenen Fragen: public/bausteine.html.
// Eine Karte je offene Frage eines Agenten: Bilder zum Vergrößern, Knöpfe (A/B/C oder Ja/Nein), „Antworten …“ für freien Text.
// (werkzeuge/fragen-schnittstelle.mjs): erst gespeichert, dann weitergegeben. Scheitert die Weitergabe, bleibt die Karte stehen mit „Noch einmal senden“.
// Unter den Karten die zuletzt Beantworteten zum Aufklappen. Nichts davon hängt an anderen Teilen der Engine: nur eine Adresse und ein Element.
//
//   import { wahlkarten } from './wahlkarten.js';          // dazu <link rel="stylesheet" href="wahlkarten.css">
//   const wk = wahlkarten(document.getElementById('wahl'), { adresse: '/api/app/fragen', bei: ({ zahl }) => zaehler(zahl) });
//   await wk.holen(); setInterval(wk.holen, 3000);         // … und beim Verlassen der Seite: wk.beenden()
//
// Einstellungen (alle freiwillig):
//   adresse  Schnittstelle der Fragen (Vorgabe '/api/app/fragen')
//   bei      wird gerufen, wenn sich die Karten geändert haben: ({ zahl, offen, haengt, beantwortet })
//   toast    (text, ms) zeigt eine kurze Meldung; Vorgabe: eine eigene kleine Einblendung
//   symbol   (name) → SVG-Text für 'clock', 'chevron-left', 'chevron-right', 'chevron-down'; Vorgabe: Textzeichen
// Rückgabe: holen() lädt und zeichnet · setzen(daten) für Daten, die schon da sind · zeichnen() · zahl() offene Entscheidungen
//   (offen + hängende) · liste() { offen, haengt, beantwortet } · beenden() räumt auf (Lichtkasten zu, Ereignisse weg).

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const heute = (z) => new Date(z).toDateString() === new Date().toDateString();
const uhrzeit = (z) => new Date(z).toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' });
const wann = (z) => (heute(z) ? uhrzeit(z) : `${new Date(z).getDate()}.${new Date(z).getMonth() + 1}. ${uhrzeit(z)}`);
const TEXTZEICHEN = { 'chevron-left': '‹', 'chevron-right': '›', 'chevron-down': '⌄', clock: '◔' };
const toastVorgabe = (text, ms = 2600) => { const t = document.createElement('div'); t.className = 'wk-toast'; t.textContent = text; document.body.append(t); setTimeout(() => t.remove(), ms); };

export const antwortText = (f) => {
  const a = f.antwort ?? {}, w = f.wahl.find((x) => x.k === a.wahl), b = f.bilder.find((x) => x.wahl === a.wahl && x.titel);
  return [a.wahl && `${a.wahl}${w?.text ? ` (${w.text})` : b ? ` (${b.titel})` : ''}`, a.text].filter(Boolean).join(' · ');
};

export function wahlkarten(host, opt = {}) {
  const adresse = opt.adresse ?? '/api/app/fragen', toast = opt.toast ?? toastVorgabe, symbol = opt.symbol ?? ((n) => `<span class="wk-zeichen" aria-hidden="true">${TEXTZEICHEN[n] ?? ''}</span>`);
  let F = { offen: [], haengt: [], beantwortet: [] };
  let sig = '', beaOffen = false, lichtbox = null, holt = false, tot = false;
  const entwurf = new Map();   // Frage → { text, offen, fokus }: angefangener freier Text überlebt das Neuzeichnen
  const sendet = new Set();
  const sendefehler = new Map();
  host.classList.add('wk');
  const zahl = () => F.offen.length + F.haengt.length;

  // ── Daten ──
  function setzen(d) { if (d?.offen) F = { offen: d.offen, haengt: d.haengt ?? [], beantwortet: d.beantwortet ?? [] }; zeichnen(); }
  async function holen() {
    if (holt || tot) return; holt = true;
    try { setzen(await fetch(adresse, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)); } finally { holt = false; }
  }

  // ── Zeichnen ──
  function zeichnen() {
    if (tot) return;
    // angefangener Text bleibt, deshalb nur bei Änderung der Fragen neu bauen
    const karten = [...F.haengt, ...F.offen], bea = F.beantwortet.filter((f) => !f.haengt);
    const s = JSON.stringify([karten.map((f) => [f.id, f.status, f.weitergabe, f.erstellt]), bea.map((f) => f.id), beaOffen, [...sendet], [...sendefehler]]);
    if (s === sig) return;
    sig = s; entwurfSichern();
    host.innerHTML = (karten.length ? `<div class="wk-liste">${karten.map(karte).join('')}</div>`
      : `<div class="wk-karte wk-leer">${symbol('clock')}<b>Nichts wartet auf deine Wahl</b><p>Fragen und Entwürfe der Agenten erscheinen hier mit Bildern und Knöpfen und bleiben stehen, bis du antwortest.</p></div>`)
      + (bea.length ? `<button class="wk-bea" type="button" aria-expanded="${beaOffen}">${symbol(beaOffen ? 'chevron-down' : 'chevron-right')}Beantwortet<span class="wk-z">${bea.length}</span></button>${beaOffen ? `<div class="wk-karte wk-bealiste">${bea.map(beantwortetZeile).join('')}</div>` : ''}` : '');
    entwurfZurueck();
    opt.bei?.({ zahl: zahl(), offen: F.offen, haengt: F.haengt, beantwortet: bea });
  }
  // Fett der Titel, grau darunter die Frage, wenn sie mehr sagt: vorher stand der Titel klein im Kopf
  // hinter „Wunsch Nr. …“ und wurde mitten im Wort abgeschnitten, fett stand die Frage
  const titelUndFrage = (f) => { const t = String(f.titel ?? '').trim(), q = String(f.frage ?? '').trim(); return `<h3 title="${esc(t || q)}">${esc(t || q)}</h3>${t && q && q !== t ? `<p class="wk-erkl">${esc(q)}</p>` : ''}`; };
  function karte(f) {
    const hg = f.status === 'beantwortet';   // Antwort gespeichert, Weitergabe hängt
    const meldung = sendefehler.has(f.id) ? `<p class="wk-fehler" role="alert">${esc(sendefehler.get(f.id))}</p>` : '';
    const kopf = `<div class="wk-kopf"><i class="${hg ? 'rot' : ''}"></i><b>${hg ? 'Antwort gespeichert' : 'Wartet auf dich'}</b><span class="wk-ort">${f.wunsch ? `Wunsch Nr. ${f.wunsch}` : ''}</span><span class="wk-seit">seit ${wann(f.erstellt)}</span></div>`;
    if (hg) {
      const fehler = Object.values(f.weitergabe ?? {}).filter((w) => w && w.ok === false).map((w) => w.fehler);
      return `<div class="wk-karte wk-frage wk-haengt" data-f="${esc(f.id)}">${kopf}${titelUndFrage(f)}${meldung}<p class="wk-antwort">Deine Antwort: ${esc(antwortText(f))}</p>
      <p class="wk-fehler">Gespeichert, aber noch nicht angekommen. ${esc(fehler.join(' · '))}</p>
      <div class="wk-knoepfe"><button class="wk-pille blau" type="button" data-nochmal="${esc(f.id)}"${sendet.has(f.id) ? ' disabled' : ''}>${sendet.has(f.id) ? 'Sendet …' : 'Noch einmal senden'}</button><span class="wk-g">die Antwort geht nicht verloren</span></div></div>`;
    }
    const mitBild = f.bilder.length, deckt = new Set(f.bilder.map((b) => b.wahl)), ohneBild = f.wahl.filter((w) => w.text && !deckt.has(w.k));
    const bilder = mitBild ? `<div class="wk-bilder">${f.bilder.map((b, i) => `<button type="button" class="wk-bild" data-bild="${esc(f.id)}" data-i="${i}" title="Vergrößern"><img src="${esc(b.url)}" alt="" loading="lazy">${b.wahl ? `<em>${esc(b.wahl)}</em>` : ''}<small>${esc(b.titel)}</small></button>`).join('')}</div>` : '';
    const optionen = ohneBild.length ? `<ul class="wk-opt">${ohneBild.map((w) => `<li><b>${esc(w.k)}</b>${esc(w.text)}</li>`).join('')}</ul>` : '';
    const blau = f.empfehlung || (f.wahl.length === 2 && f.wahl[0].k === 'Ja' ? 'Ja' : ''), zu = sendet.has(f.id) ? ' disabled' : '';
    const knoepfe = f.wahl.map((w) => `<button class="wk-pille${w.k === blau ? ' blau' : ''}" type="button" data-wahl="${esc(w.k)}" data-f="${esc(f.id)}"${w.k === f.empfehlung ? ' title="Empfehlung des Agenten"' : ''}${zu}><b>${esc(w.k)}</b></button>`).join('');
    const e = entwurf.get(f.id);
    return `<div class="wk-karte wk-frage" data-f="${esc(f.id)}">${kopf}${titelUndFrage(f)}${meldung}${bilder}${optionen}
    <div class="wk-knoepfe">${knoepfe}<button class="wk-pille leer" type="button" data-frei="${esc(f.id)}">Antworten …</button><span class="wk-g">${sendet.has(f.id) ? 'sendet …' : f.empfehlung ? `Empfehlung: ${esc(f.empfehlung)} · bleibt hier, bis du wählst` : 'bleibt hier, bis du wählst'}</span></div>
    <div class="wk-frei"${e?.offen ? '' : ' hidden'}><textarea rows="3" placeholder="Deine Antwort …" spellcheck="true" lang="de">${esc(e?.text ?? '')}</textarea><div class="wk-frei-z"><span class="wk-meldung" hidden></span><button class="wk-pille blau" type="button" data-senden="${esc(f.id)}"${zu}>Senden</button></div></div></div>`;
  }
  const beantwortetZeile = (f) => `<div class="wk-bz"><span><b>${esc(f.titel || f.frage)}</b><small>${esc(antwortText(f))}</small></span><span class="wk-g">${wann(f.antwort.zeit)}</span></div>`;
  // angefangenen Text und Fokus über das Neuzeichnen retten
  function entwurfSichern() {
    for (const k of host.querySelectorAll('.wk-frage[data-f]')) {
      const ta = k.querySelector('textarea'), id = k.dataset.f; if (!ta) continue;
      const alt = entwurf.get(id) ?? {}; entwurf.set(id, { ...alt, text: ta.value, offen: !k.querySelector('.wk-frei').hidden, fokus: document.activeElement === ta });
    }
  }
  function entwurfZurueck() {
    for (const k of host.querySelectorAll('.wk-frage[data-f]')) { const e = entwurf.get(k.dataset.f); if (e?.fokus) { const ta = k.querySelector('textarea'); ta?.focus(); ta?.setSelectionRange(ta.value.length, ta.value.length); e.fokus = false; } }
  }

  // ── Antworten: erst gespeichert, dann weitergegeben (Schnittstelle) ──
  async function antworten(id, o) {
    if (sendet.has(id)) return; const f = [...F.offen, ...F.haengt].find((x) => x.id === id); if (!f) return;
    sendefehler.delete(id); sendet.add(id); zeichnen();
    let r;
    try { r = await (await fetch(`${adresse}/${encodeURIComponent(id)}/${o.nochmal ? 'weitergeben' : 'antwort'}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o.nochmal ? {} : { wahl: o.wahl ?? '', text: o.text ?? '' }) })).json(); }
    catch (e) { r = { fehler: `Die Engine antwortet gerade nicht (${e.message}). Deine Antwort ist noch nicht gespeichert.` }; }
    sendet.delete(id); sig = '';
    if (!r.ok) {
      sendefehler.set(id, r.fehler ?? 'Nicht gesendet.');
      zeichnen();
      await holen(); return;
    }
    entwurf.delete(id);
    toast(r.haengt ? 'Antwort gespeichert, aber noch nicht angekommen. Du kannst sie noch einmal senden.' : 'Antwort gesendet.', r.haengt ? 5000 : 2600);
    await holen();
  }
  function klick(ev) {
    const t = ev.target;
    const wahl = t.closest('[data-wahl]'); if (wahl) { antworten(wahl.dataset.f, { wahl: wahl.dataset.wahl }); return; }
    const senden = t.closest('[data-senden]'); if (senden) { const k = senden.closest('.wk-frage'), text = k.querySelector('textarea').value.trim(); if (text) antworten(senden.dataset.senden, { text }); else { const m = k.querySelector('.wk-meldung'); m.textContent = 'Schreib erst deine Antwort.'; m.hidden = false; } return; }
    const frei = t.closest('[data-frei]'); if (frei) { const k = frei.closest('.wk-frage'), box = k.querySelector('.wk-frei'); box.hidden = !box.hidden; const ta = box.querySelector('textarea'); entwurf.set(k.dataset.f, { text: ta.value, offen: !box.hidden }); if (!box.hidden) ta.focus(); return; }
    const nochmal = t.closest('[data-nochmal]'); if (nochmal) { antworten(nochmal.dataset.nochmal, { nochmal: true }); return; }
    const bild = t.closest('[data-bild]'); if (bild) { gross(bild.dataset.bild, +bild.dataset.i); return; }
    if (t.closest('.wk-bea')) { beaOffen = !beaOffen; zeichnen(); }
  }
  function eingabe(ev) {
    const id = ev.target.closest('.wk-frage')?.dataset.f;
    if (sendefehler.delete(id)) zeichnen();
  }
  function tasten(ev) {
    if (!ev.target.matches?.('textarea')) return;
    if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); ev.stopPropagation(); ev.target.closest('.wk-frage')?.querySelector('[data-senden]')?.click(); return; }
    if (ev.metaKey || ev.ctrlKey) return;   // Tastenkürzel der Seite (z. B. ⌘1–⌘9) gelten weiter
    ev.stopPropagation();   // Leertaste und Pfeile gehören hier dem Text
  }

  // ── Bild vergrößern ──
  function gross(id, i) {
    const f = F.offen.find((x) => x.id === id) ?? F.haengt.find((x) => x.id === id); if (!f?.bilder.length) return;
    schliessen(); let n = i;
    const g = document.createElement('div'); g.className = 'wk-gross'; g.setAttribute('role', 'dialog'); g.setAttribute('aria-label', 'Bild vergrößert');
    const bau = () => { const b = f.bilder[n]; g.innerHTML = `<figure><img alt="" src="${esc(b.url)}"><figcaption>${b.wahl ? `<b>${esc(b.wahl)}</b> ` : ''}${esc(b.titel)}<small>${n + 1} von ${f.bilder.length}</small></figcaption></figure>${f.bilder.length > 1 ? `<button class="wk-gv zu" type="button" data-r="-1" aria-label="Vorheriges Bild">${symbol('chevron-left')}</button><button class="wk-gv vor" type="button" data-r="1" aria-label="Nächstes Bild">${symbol('chevron-right')}</button>` : ''}`; };
    bau();
    g.onclick = (ev) => { const r = ev.target.closest('[data-r]'); if (r) { n = (n + +r.dataset.r + f.bilder.length) % f.bilder.length; bau(); } else schliessen(); };
    lichtbox = { g, taste: (ev) => { if (ev.key === 'Escape') schliessen(); else if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') { n = (n + (ev.key === 'ArrowRight' ? 1 : -1) + f.bilder.length) % f.bilder.length; bau(); } else return; ev.preventDefault(); ev.stopPropagation(); } };
    document.addEventListener('keydown', lichtbox.taste, true); document.body.append(g);
  }
  function schliessen() { if (!lichtbox) return; document.removeEventListener('keydown', lichtbox.taste, true); lichtbox.g.remove(); lichtbox = null; }

  host.addEventListener('input', eingabe); host.addEventListener('click', klick); host.addEventListener('keydown', tasten);   // gezeichnet wird erst mit den ersten Daten (holen oder setzen)
  return {
    holen, setzen, zeichnen, zahl, liste: () => F,
    beenden() { tot = true; schliessen(); host.removeEventListener('input', eingabe); host.removeEventListener('click', klick); host.removeEventListener('keydown', tasten); host.classList.remove('wk'); },
  };
}

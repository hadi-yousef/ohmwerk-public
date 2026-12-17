// Arbeitsbereich Agenten: live sehen, was alle Agenten im Engine-Ordner tun.
// rot, wenn Claude abbrach (etwa Verbindung weg). Darunter „Fertig heute“. Rechts der Chat der gewählten Sitzung: Gespräche des Agenten in der
// (die Antwort geht mit „t3 thread send“ in den T3-Chat, als nächster Zug, wenn er gerade arbeitet). Terminal-Chats nur zum Mitlesen.
// Daten: tools/agenten-live.mjs liest die Protokolle von Claude Code mit, alle 2 s neu, solange der Bereich offen ist und das Fenster zu sehen.
// Absturzberichte stehen als Gruppe „Berichte“ in der Live-Wand; ein angetippter Bericht
// erscheint rechts statt des Chats (Wahl „b:<id>“), ein Chat holt die Spalte zurück (berichte-ansicht.js, inWand).
// Kacheln werden nicht neu gebaut, nur geändert: Bilder und Videos flackern nicht, wenn sich nur Zeit oder Schritt ändern.
import { api } from './kern.js';
import { sym } from './symbole.js';
import { esc } from './zustand.js';
import { notizHtml } from './notiz-format.js';
import * as B from './berichte-ansicht.js';
import { stand as berichteStand } from './berichte-stand.js';
import { sichtAnmelden, kurz } from './sicht.js';

// Anrede wie public/nutzer.js der Vorlage: Name aus <html data-nutzer> (Einstellung der Engine), ohne Namen neutral
const nutzerWen = () => String(globalThis.document?.documentElement?.dataset?.nutzer ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'den Nutzer';
// Übergang (uebergang-namen.js daneben, fehlt im Produkt): alte Namen für die Nachrichten des Nutzers im Verlauf und für das Ereignis der Berichte
let ALT = {};
export const alteNamen = import('./uebergang-namen.js').then((m) => { ALT = m; }, () => {});
export const vomNutzer = (e) => e?.typ === 'nutzer' || [].concat(ALT.NUTZER_TYPEN ?? []).includes(e?.typ);
export const berichteEreignisse = () => ['engine-berichte', ...[].concat(ALT.BERICHTE_EREIGNISSE ?? [])];

const TAKT = 2000, FERTIG_MAX = 8;
const WORT = { braucht: 'Braucht dich', arbeitet: 'Arbeitet', fehler: 'Abgebrochen', fertig: 'Fertig', unterbrochen: 'Unterbrochen', ruht: 'Fertig' };
const HER = { engine: 'Engine', t3: 'T3', terminal: 'Terminal', claude: 'Claude', helfer: 'Helfer' };
const FUSS = {
  t3: 'Dieser Chat läuft in T3. Hier liest du live mit, antworten kannst du dort.',
  terminal: 'Dieser Chat läuft im Terminal. Hier liest du live mit, antworten kannst du dort.',
  helfer: 'Ein Helfer, den ein anderer Agent oder ein Programm gestartet hat. Hier liest du live mit.',
  claude: 'Hier liest du live mit, antworten kannst du dort, wo der Chat läuft.',
};
const merke = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ohne Speicher geht es auch */ } };
const lies = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
// wahl: „g:<Gespräch>“ für Gespräche des App-Agenten, „f:<Name>“ für T3-Chats, sonst „s:<Sitzung>“
let c = null, uhr = 0, L = [], wahl = lies('ke:agenten-wahl'), alle = false, AC = null, D = null, dSig = '', rechtsArt = '', holt = false;
const unterwegs = new Map();   // Sitzung → gesendete Nachrichten, die im Protokoll noch nicht stehen (T3 nimmt sie als nächsten Zug)
let sendet = false;

const live = (a) => a.status === 'braucht' || a.status === 'arbeitet' || a.status === 'fehler';
// Abhaken: Oben bleibt,
// Läuft der Server noch mit altem Code (bis zum Neustart), fehlt das Feld abgehakt: Dann gilt die alte Ordnung, und es gibt keinen Haken, der ins Leere liefe.
const kenntHaken = (a) => a.abgehakt !== undefined;
const oben = (a) => (kenntHaken(a) ? a.status === 'arbeitet' || !a.abgehakt : live(a));
const MARKE = { braucht: 'Braucht dich', fehler: 'Abgebrochen', arbeitet: 'Live', unterbrochen: 'Unterbrochen', fertig: 'Fertig', ruht: 'Fertig' };
const heute = (z) => new Date(z).toDateString() === new Date().toDateString();
const wann = (z) => {
  const m = Math.round((Date.now() - z) / 60000); if (m < 1) return 'jetzt'; if (m < 60) return `vor ${m} min`;
  const d = new Date(z), t = d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' }); return heute(z) ? t : `${d.getDate()}.${d.getMonth() + 1}. ${t}`;
};
const schl = (a) => (a.gespraech ? `g:${a.gespraech}` : a.faden ? `f:${a.faden}` : `s:${a.id}`);   // bleibt gleich, auch wenn Claude eine neue Sitzung beginnt
const gewaehlt = () => L.find((a) => schl(a) === wahl || `s:${a.id}` === wahl) ?? null;
const text = (a) => (a.status === 'braucht' ? a.frage : a.status === 'arbeitet' ? a.jetzt : a.letzter) || '';
const zahlwort = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;

// Für den Agenten-Chat: wie viele Agenten, welcher gewählt, was er tut oder fragt
sichtAnmelden('agenten', () => {
  const a = gewaehlt(), bericht = wahl?.startsWith('b:') && c?.rechts.querySelector('h1, h2, h3, b')?.textContent;
  return [`Wand mit ${zahlwort(L.length, 'Agent', 'Agenten')}, ${L.filter((x) => x.status === 'braucht' && !x.abgehakt).length} brauchen ${nutzerWen()}, ${L.filter((x) => !live(x) && !x.abgehakt).length} fertig und noch nicht abgehakt, ${L.filter((x) => x.status === 'arbeitet').length} arbeiten`,
    a && `gewählt „${kurz(a.titel, 70)}“ (${WORT[a.status] ?? a.status}, ${HER[a.herkunft] ?? a.herkunft ?? ''}${a.motor === 'codex' ? ', Codex' : ''}): ${kurz(text(a), 120)}`,
    bericht && `rechts Bericht „${kurz(bericht, 80)}“`].filter(Boolean).join(', ');
});

// ── Mitte: die Wand ──
function wand() {
  if (!c) return;
  let w = c.mitte.querySelector('.agw');
  if (!w) {
    c.mitte.innerHTML = '<div class="agw"><div class="agw-gr" data-g="live"></div><div class="leerzustand agw-leer" hidden></div><div class="agw-raster"></div><div class="agw-ber" hidden></div><div class="agw-gr" data-g="fertig"></div><div class="agw-reihe"></div><button class="agw-alle" type="button"></button></div>';
    w = c.mitte.querySelector('.agw');
    B.oeffnen(w.querySelector('.agw-ber'), c.rechts, { inWand: true, AC, extern: (u) => c.extern?.(u), beiWahl: (id) => waehlen(`b:${id}`), beiClaude: (g) => waehlen(`g:${g}`) });
  }
  const lv = L.filter(oben), rest = L.filter((a) => !oben(a)), fe = alle ? rest : rest.filter((a) => heute(a.zeit)).slice(0, FERTIG_MAX);
  const nLive = lv.filter(live).length, nHaken = lv.length - nLive;
  w.querySelector('[data-g="live"]').innerHTML = `Live <span>${nLive}</span>${nHaken ? `<em>${nHaken} fertig, ${nHaken === 1 ? 'wartet' : 'warten'} auf deinen Haken</em>` : ''}`;
  const leer = w.querySelector('.agw-leer'); leer.hidden = lv.length > 0;
  if (!lv.length && !leer.innerHTML) leer.innerHTML = `${sym('bot')}<b>Gerade arbeitet kein Agent</b><p>Sobald ein Chat in T3, im Terminal oder hier in der Engine arbeitet, siehst du ihn hier live. Was dich braucht, wird orange.</p>`;
  abgleich(w.querySelector('.agw-raster'), lv, kachel);
  const fg = w.querySelector('[data-g="fertig"]'); fg.hidden = !fe.length; fg.innerHTML = `${alle ? 'Die letzten 36 Stunden' : 'Fertig heute'} <span>${fe.length}</span>`;
  abgleich(w.querySelector(':scope > .agw-reihe'), fe, zeile);
  const ab = w.querySelector('.agw-alle'); ab.hidden = !alle && rest.length <= fe.length; ab.textContent = alle ? 'Weniger anzeigen' : 'Alle anzeigen';
}
// Elemente nach Kennung wiederverwenden, nur Reihenfolge und Inhalt angleichen
function abgleich(box, liste, bau) {
  const alt = new Map([...box.children].map((e) => [e.dataset.id, e]));
  liste.forEach((a, i) => { const el = bau(alt.get(a.id), a); alt.delete(a.id); if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null); });
  for (const e of alt.values()) e.remove();
}
function flaeche(a) {
  const b = a.bild;
  if (b?.art === 'video') return `<video muted playsinline preload="metadata" src="${esc(b.url)}#t=1"></video><span class="agw-play">${sym('play', 'voll')}</span>`;
  if (b) return `<img alt="" src="${esc(b.url)}">`;
  const s = a.schritte ?? [];
  return `<div class="agw-ticker">${s.map((x, i) => `<div${i === s.length - 1 && a.status === 'arbeitet' ? ' class="jetzt"' : ''}><span class="z">${i === s.length - 1 && a.status === 'arbeitet' ? '…' : '✓'}</span>${esc(x)}</div>`).join('') || '<div class="jetzt"><span class="z">…</span>denkt nach</div>'}</div>`;
}
function kachel(el, a) {
  if (!el) { el = document.createElement('button'); el.type = 'button'; el.dataset.id = a.id; el.innerHTML = `<div class="agw-b"></div><div class="agw-i"></div><span class="agw-haken" role="button" aria-label="Abhaken" title="Abhaken: Der Chat rutscht nach unten zu „Fertig heute“. Tut sich dort wieder etwas, steht er wieder oben.">${sym('check')}</span>`; }
  el.className = `agw-k ${a.status}${schl(a) === wahl ? ' on' : ''}`;
  const b = el.firstElementChild, i = el.children[1];
  el.lastElementChild.hidden = a.status === 'arbeitet' || !kenntHaken(a);   // wer arbeitet, lässt sich nicht abhaken
  const mSig = a.bild ? `${a.bild.art}|${a.bild.url}` : `t|${a.status}|${(a.schritte ?? []).join('\n')}`;
  if (b.dataset.sig !== mSig) { b.dataset.sig = mSig; b.innerHTML = `${flaeche(a)}<span class="agw-marke"></span>`; }
  const mk = b.querySelector('.agw-marke'), mw = MARKE[a.status] ?? 'Live';
  if (mk.dataset.w !== mw) { mk.dataset.w = mw; mk.className = `agw-marke ${a.status}`; mk.innerHTML = `<i></i>${mw}`; }
  const iSig = [a.status, a.herkunft, wann(a.zeit), a.titel, text(a)].join('|');
  if (i.dataset.sig !== iSig) { i.dataset.sig = iSig; i.innerHTML = `<span class="st"><i></i>${WORT[a.status]} · ${HER[a.herkunft] ?? ''}${a.motor === 'codex' ? ' · Codex' : ''}</span><span class="wann">${wann(a.zeit)}</span><b>${esc(a.titel)}</b><p>${esc(text(a))}</p>`; }
  return el;
}
function zeile(el, a) {
  if (!el) { el = document.createElement('button'); el.type = 'button'; el.dataset.id = a.id; }
  el.className = `agw-z ${a.status === 'ruht' ? 'fertig' : a.status}${schl(a) === wahl ? ' on' : ''}`;
  const sig = [a.status, wann(a.zeit), a.titel, a.letzter].join('|');
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig;
    el.innerHTML = `<span class="st"><i></i>${WORT[a.status]} · ${HER[a.herkunft] ?? ''}${a.motor === 'codex' ? ' · Codex' : ''}</span><span class="wann">${wann(a.zeit)}</span><b>${esc(a.titel)}</b><p>${esc(a.letzter || '')}</p><span class="agw-zurueck" role="button" aria-label="Wieder nach oben holen" title="Wieder nach oben holen">${sym('undo-2')}</span>`;
  }
  el.lastElementChild.hidden = !kenntHaken(a);
  return el;
}

function kopfChips() {
  const el = document.getElementById('k-agchips'); if (!el) return;
  const n = (s) => L.filter((a) => a.status === s && !a.abgehakt).length, b = n('braucht'), f = n('fehler'), w = n('arbeitet');   // Abgehaktes zählt nicht mehr
  const bz = berichteStand.zahl;
  el.innerHTML = (bz ? `<span class="chipk ag-or"><i></i>${bz} ${bz === 1 ? 'neuer Bericht' : 'neue Berichte'}</span>` : '') + (b ? `<span class="chipk ag-or"><i></i>${zahlwort(b, 'braucht', 'brauchen')} dich</span>` : '') + (f ? `<span class="chipk ag-rot"><i></i>${f} abgebrochen</span>` : '') + `<span class="chipk ag-blau"><i></i>${zahlwort(w, 'arbeitet', 'arbeiten')}</span>`;
}

// ── Rechts: der Chat der gewählten Sitzung ──
async function rechts() {
  if (!c) return;
  const a = gewaehlt(), g = wahl?.startsWith('g:') ? wahl.slice(2) : null;
  if (wahl?.startsWith('b:')) {   // ein Bericht aus der Wand: der Chat geht ins (im Bereich verborgene) schwebende Fenster, rechts steht der Bericht
    if (rechtsArt === 'chat') AC?.agentAbdocken();
    if (rechtsArt !== 'bericht') { c.rechts.replaceChildren(); rechtsArt = 'bericht'; document.body.dataset.agRechts = 'bericht'; }
    B.zeigeDetail(wahl.slice(2)); return;
  }
  if (rechtsArt === 'bericht') { B.detailWeg(); delete document.body.dataset.agRechts; c.rechts.replaceChildren(); rechtsArt = ''; }
  if (g && AC?.agentDa()) {
    if (rechtsArt !== 'chat') { c.rechts.replaceChildren(); rechtsArt = 'chat'; }
    await AC.agentAndocken(c.rechts, g); return;
  }
  if (rechtsArt === 'chat') AC?.agentAbdocken();
  rechtsArt = 'lesen';
  if (!a) {
    c.rechts.innerHTML = `<div class="leerzustand">${sym('bot')}<b>Kein Chat gewählt</b><p>Tippe links auf eine Kachel. Chats aus T3 und dem Terminal liest du hier mit, Chats der Engine kannst du hier auch beantworten.</p></div>`;
    return;
  }
  await lesenHolen(a, true);
}
async function lesenHolen(a, erzwingen) {
  const sig = `${a.id}|${a.zeit}|${a.status}`;
  if (!erzwingen && sig === dSig) return;
  dSig = sig;
  const d = await api(`/api/app/agenten/${encodeURIComponent(a.id)}`).catch(() => null);
  if (!c || rechtsArt !== 'lesen' || gewaehlt()?.id !== a.id) return;
  if (!d || (d.fehler && !d.titel)) {   // Abruf gescheitert: Marke zurück, der nächste Takt versucht es noch einmal; bis dahin ein ehrlicher Text
    if (dSig === sig) dSig = '';
    if (!c.rechts.querySelector('.agl')) c.rechts.innerHTML = `<div class="leerzustand">${sym('bot')}<b>Chat nicht abrufbar</b><p>Die Engine antwortet gerade nicht. Der nächste Versuch folgt von selbst.</p></div>`;
    return;
  }
  D = d; lesen();
}
function lesen() {
  const a = D; if (!a || !c) return;
  let box = c.rechts.querySelector('.agl');
  const antworten = !!a.t3, k = schl(a);   // T3-Chat gefunden: Eingabe statt Hinweis
  if (!box || box.dataset.k !== k || box.dataset.antworten !== String(antworten)) {
    c.rechts.innerHTML = `<div class="agl" data-k="${esc(k)}" data-antworten="${antworten}"><div class="agl-kopf"></div><div class="agl-verlauf"></div><div class="agl-fuss"></div>${antworten ? eingabeHtml() : ''}</div>`;
    box = c.rechts.querySelector('.agl'); if (antworten) eingabeVerbinden(box, k);
  }
  box.querySelector('.agl-kopf').innerHTML = `<b>${esc(a.titel)}</b><small>${HER[a.herkunft] ?? ''} · ${WORT[a.status]}${a.sitzungen > 1 ? ` · ${a.sitzungen} Sitzungen` : ''}</small>`;
  const v = box.querySelector('.agl-verlauf'), neu = !v.dataset.da, unten = neu || v.scrollHeight - v.scrollTop - v.clientHeight < 80, oben = v.scrollTop;
  v.innerHTML = verlaufHtml(a) + wartendHtml(a); v.dataset.da = '1';
  v.scrollTop = unten ? v.scrollHeight : oben;
  const f = box.querySelector('.agl-fuss'); f.className = `agl-fuss ${a.status}`;
  const wo = a.herkunft === 't3' ? ' in T3' : a.herkunft === 'terminal' ? ' im Terminal' : '';
  f.textContent = antworten
    ? (a.auswahl ? `Die Frage hat Auswahlknöpfe in T3: ${a.frage} Eine Nachricht von hier kommt erst danach an.` : a.status === 'braucht' ? `Wartet auf deine Antwort: ${a.frage}` : a.status === 'fehler' ? `${a.letzter.replace(/ Schreib „weiter“.*$/, '')} Schreib „weiter“, dann macht er weiter.` : '')
    : a.status === 'braucht' ? `Wartet auf deine Antwort${wo}: ${a.frage}` : a.status === 'fehler' ? `${a.letzter}${wo ? ` (${wo.trim()})` : ''}` : FUSS[a.herkunft] ?? FUSS.claude;
  f.hidden = !f.textContent;
  const z = box.querySelector('.agl-wo'); if (z) z.textContent = a.t3.status === 'running' ? 'geht an T3, nach dem laufenden Zug' : 'geht an T3';
}
// ── Antworten an T3 ──
const eingabeHtml = () => `<div class="agl-eingabe"><div class="agl-feld"><textarea rows="2" placeholder="Antworte in diesem Chat …" spellcheck="true" lang="de"></textarea>
  <div class="agl-zeile"><span class="agl-wo"></span><span class="agl-frei"></span><button class="kn haupt agl-senden" type="button" title="Senden (↩)">Senden</button></div></div><div class="agl-meldung" hidden></div></div>`;
function eingabeVerbinden(box, k) {
  const ta = box.querySelector('.agl-feld textarea'), kn = box.querySelector('.agl-senden');
  const hoehe = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`; };
  ta.value = lies(`ke:agenten-entwurf:${k}`) ?? ''; hoehe();   // angefangener Text bleibt, auch beim Wechsel zwischen Kacheln
  ta.addEventListener('input', () => { hoehe(); merke(`ke:agenten-entwurf:${k}`, ta.value || null); });
  ta.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey) return;   // ⌘1–⌘9 wechseln weiter den Bereich
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); senden(k, ta, kn); }
    else if (ev.key === 'Escape') ta.blur();
    ev.stopPropagation();   // Leertaste und Pfeile gehören hier dem Text
  });
  kn.onclick = () => senden(k, ta, kn);
}
async function senden(k, ta, kn) {
  const text = ta.value.trim(), id = D && schl(D) === k ? D.id : null; if (!text || sendet || !id) return;
  const meldung = ta.closest('.agl-eingabe').querySelector('.agl-meldung');
  sendet = true; kn.disabled = true; kn.textContent = 'Sendet …'; meldung.hidden = true;
  let r; try { r = await (await fetch(`/api/app/agenten/${encodeURIComponent(id)}/senden`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })).json(); } catch (e) { r = { ok: false, fehler: e.message }; }
  sendet = false; kn.disabled = false; kn.textContent = 'Senden';
  if (!r.ok) { meldung.textContent = r.fehler ?? 'Nicht gesendet.'; meldung.hidden = false; return; }
  ta.value = ''; ta.style.height = 'auto'; merke(`ke:agenten-entwurf:${k}`, null);
  unterwegs.set(k, [...(unterwegs.get(k) ?? []), { text, zeit: Date.now(), beschaeftigt: !!r.beschaeftigt }]);
  if (D && schl(D) === k) { lesen(); const v = c?.rechts.querySelector('.agl-verlauf'); if (v) v.scrollTop = v.scrollHeight; }
  dSig = ''; ta.focus();
}
// Gesendet, aber noch nicht im Protokoll: als blasse Blase am Ende. Sie verschwindet, sobald T3 die Nachricht an Claude gibt (die nächste
function wartendHtml(a) {
  const k = schl(a), W = (unterwegs.get(k) ?? []).filter((w) => Date.now() - w.zeit < 10 * 60e3 && !a.verlauf.some((v) => vomNutzer(v) && v.zeit >= w.zeit - 5000));
  unterwegs.set(k, W);
  return W.map((w) => `<div class="agl-ich wartet">${esc(w.text)}<small>${w.beschaeftigt ? 'gesendet, kommt nach dem laufenden Zug' : 'gesendet'}</small></div>`).join('');
}
function verlaufHtml(a) {
  const E = [...a.verlauf, ...(a.medien ?? []).map((m) => ({ typ: 'medium', zeit: m.zeit, m }))].sort((x, y) => x.zeit - y.zeit || (x.typ === 'medium') - (y.typ === 'medium'));
  let h = '', st = [];
  const raus = () => {
    if (!st.length) return; const n = st.length - 3;
    h += `<div class="agl-schritte">${n > 0 ? `<div class="mehr">${zahlwort(n, 'Schritt', 'Schritte')} davor</div>` : ''}${st.slice(-3).map((s) => `<div><span class="z ${s.ok === false ? 'nein' : s.ok ? 'ok' : 'laeuft'}">${s.ok === false ? '✗' : s.ok ? '✓' : '…'}</span><span>${esc(s.satz)}</span></div>`).join('')}</div>`; st = [];
  };
  for (const e of E) {
    if (e.typ === 'schritt') { st.push(e); continue; }
    raus();
    if (vomNutzer(e)) h += `<div class="agl-ich">${esc(e.text)}</div>`;
    else if (e.typ === 'text') h += `<div class="agl-er nblatt-ansicht">${notizHtml(e.text)}</div>`;
    else if (e.typ === 'fehler') h += `<div class="agl-fehler">${esc(e.text)}</div>`;
    else if (e.typ === 'medium') h += `<figure class="agl-m">${e.m.art === 'video' ? `<video controls muted playsinline preload="metadata" src="${esc(e.m.url)}"></video>` : `<img alt="" loading="lazy" src="${esc(e.m.url)}" data-name="${esc(e.m.name)}">`}<figcaption>${e.m.was === 'ansehen' ? 'sieht an' : 'macht'}: ${esc(e.m.name)} · ${wann(e.m.zeit)}</figcaption></figure>`;
  }
  raus();
  return h || '<p class="agl-leer">Noch nichts zu sehen.</p>';
}
function gross(src, name) { const g = document.createElement('div'); g.className = 'gross'; g.innerHTML = `<img alt="" src="${esc(src)}"><figcaption>${esc(name)}</figcaption>`; g.onclick = () => g.remove(); document.body.append(g); }

// ── Wählen, holen, neuer Chat ──
function waehlen(w) { if (!w || w === wahl) return; wahl = w; merke('ke:agenten-wahl', w); dSig = ''; wand(); rechts(); }
function startWahl(k) {
  if (k.gespraech) return `g:${k.gespraech}`;
  if (wahl && gewaehlt()) return schl(gewaehlt());   // alte Auswahl „s:<Sitzung>“ eines T3-Chats wird zu „f:<Name>“
  if (wahl?.startsWith('g:')) return wahl;
  const a = L.find((x) => x.status === 'braucht') ?? L.find(live) ?? L[0];
  if (a) return schl(a);
  const g = AC?.agentGespraech?.(); return g ? `g:${g}` : null;
}
async function holen() {
  if (holt || !c) return; holt = true;
  try {
    const d = await api('/api/app/agenten'); if (!c) return;
    L = d.agenten ?? []; kopfChips(); wand(); neuKnopf();
    const a = gewaehlt();
    if (wahl?.startsWith('g:') && rechtsArt !== 'chat' && AC?.agentDa()) rechts();   // der Agent der App war beim Öffnen noch nicht bereit
    else if (rechtsArt === 'lesen' && a) lesenHolen(a);
  } catch { /* Server kurz weg: beim nächsten Takt wieder */ } finally { holt = false; }
}
// „Neuer Chat“ gibt es nur mit Claude Code in der App (sonst fehlt das Fenster, etwa bei Kollegen ohne eigenes Konto)
function neuKnopf() { const n = document.getElementById('k-agneu'); if (n) { n.hidden = !AC?.agentDa?.(); n.onclick = neuerChat; } }
async function neuerChat() {
  if (!c || !AC?.agentDa()) return;
  if (rechtsArt === 'bericht') { B.detailWeg(); delete document.body.dataset.agRechts; }   // rechts stand ein Bericht
  c.rechts.replaceChildren(); rechtsArt = 'chat';
  await AC.agentAndocken(c.rechts); const g = await AC.agentNeu();
  if (g) { wahl = `g:${g}`; merke('ke:agenten-wahl', wahl); wand(); }
}
// Haken setzen oder zurücknehmen: sofort in der Wand, dann beim Server (ausgabe/agent/abgehakt.json), damit es nach dem Neustart noch gilt
async function abhaken(a, zurueck) {
  a.abgehakt = !zurueck; kopfChips(); wand();
  try { await fetch(`/api/app/agenten/${encodeURIComponent(a.id)}/abhaken`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ zurueck }) }); } catch { /* Server kurz weg: der nächste Takt zeigt den wahren Stand */ }
  holen();
}
function klickMitte(ev) {
  if (ev.target.closest('.agw-alle')) { alle = !alle; wand(); return; }
  const h = ev.target.closest('.agw-haken, .agw-zurueck');
  if (h) { const a = L.find((x) => x.id === h.closest('.agw-k, .agw-z')?.dataset.id); if (a) abhaken(a, h.classList.contains('agw-zurueck')); return; }
  const k = ev.target.closest('.agw-k, .agw-z'); if (!k || k.dataset.bericht) return;   // Berichte klickt berichte-ansicht.js
  const a = L.find((x) => x.id === k.dataset.id); if (a) waehlen(schl(a));
}
function klickRechts(ev) { const i = ev.target.closest('.agl-m img'); if (i) gross(i.src, i.dataset.name ?? ''); }

function beiBerichten() { kopfChips(); }

export default {
  id: 'agenten', top: 'agenten', film: false,
  layout: { links: false, rechts: true, zeit: false, unten: false, spieler: null },
  async aktivieren(k) {
    c = k; rechtsArt = ''; dSig = ''; D = null;
    AC = await import('./agent-chat.js').catch(() => null);
    await alteNamen;   // Übergang: alte Namen sind bekannt, bevor die Wand den ersten Verlauf zeigt
    try { L = (await api('/api/app/agenten')).agenten ?? []; } catch { L = []; }
    if (!c) return;
    wahl = startWahl(k); merke('ke:agenten-wahl', wahl);
    c.mitte.replaceChildren(); wand(); kopfChips(); neuKnopf();
    c.mitte.onclick = klickMitte; c.rechts.onclick = klickRechts;
    await rechts();
    for (const n of berichteEreignisse()) document.addEventListener(n, beiBerichten);
    clearInterval(uhr); uhr = setInterval(() => { if (!document.hidden) holen(); }, TAKT);
  },
  kopf() { kopfChips(); neuKnopf(); },
  deaktivieren() { clearInterval(uhr); uhr = 0; B.schliessen(); for (const n of berichteEreignisse()) document.removeEventListener(n, beiBerichten); delete document.body.dataset.agRechts; if (rechtsArt === 'chat') AC?.agentAbdocken(); rechtsArt = ''; c = null; L = []; D = null; dSig = ''; },
};

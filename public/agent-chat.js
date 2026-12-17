// Antippen öffnet das Fenster. Rückteil: werkzeuge/agent.mjs (Claude Code oder Codex, Rückfrage vor jeder Änderung).
// Modell: Claude und Codex in Gruppen, je nachdem was auf dem Rechner eingerichtet ist. Beide Listen und ihre Denkstufen kommen vom Motor selbst
// (Claude Code nennt etwa Opus, Fable, Sonnet, Haiku; ältere Fassungen unter „Alle anzeigen“), nichts davon steht hier fest; die Unterzeile zeigt, was wirklich läuft (Ereignis „motor“). Das erste Gespräch startet mit der Vorgabe
// Antworten kommen Wort für Wort, Schritte („liest …“) als graue Zeilen, Rückfragen als Karte mit Erlauben / Immer in diesem Gespräch / Ablehnen.
// Eingabe: ↩ sendet, ⇧↩ neue Zeile, Esc schließt. Unten: Konto · Modell, Rechte, Denkstufe, was der Agent sieht („sieht: …“, sicht.js), in der Mac-App
// das Auge (Bildschirmfoto mitschicken an/aus). Ansicht: Fenster rechts oder Leiste unten in der Mitte mit Glasfläche darüber.
// Groß: öffnet den Bereich „Agenten“, dort sitzt dasselbe Fenster angedockt in der rechten Spalte (agentAndocken).
// Vorschläge als Knöpfe und Anhänge (Bild, PDF, Ton, Video), siehe unten.
// Nicht übernommen: offene Notiz im Kontext und „Stile erkunden“ (Content-Sache).
// „Konto · Modell“ wie in T3 (Konten aus T3, je Konto die Modelle von Claude Code; dazu Codex mit seinen Modellen), „Rechte“ (Nur lesen · Fragen ·
// Änderungen erlauben · Arbeitet selbst · Alles erlauben, Schalter Planen, die „Immer“-Freigaben mit Zurücknehmen) und die Denkstufe.
// Konto und Rechte gelten je Gespräch; ein Wechsel steht als Marke im Verlauf („Ab hier Konto Privat · vorher Team“). Neue Gespräche nehmen
// Konto und Rechte aus der Vorgabe (Assets › Einstellungen). Wie bisher in der Vorlage merkt sich der Chat die zuletzt gewählten
// Rechte als Vorgabe für neue Gespräche (localStorage „agent-modus“), aber nur Fragen, Änderungen erlauben und Arbeitet selbst: „Nur lesen“ und
// Medien in Antworten (![Titel](ausgabe/…), E-002): text-format.js zeichnet sie, medien.js öffnet Bilder und PDFs groß. Klassen vl-ag- und
// die Medien in public/vorlage.css.
// App-Werkzeuge:
// Ereignis „aktion“ führt ein Werkzeug des Agenten in der offenen App aus (app-werkzeuge.js) und schickt das Ergebnis zurück, „karte“ zeigt einen
// App-Teil im Chat. Eine Frage mit Auswahl ohne „mehrere möglich“ (Claudes AskUserQuestion mit einer Frage, frage_stellen) beantwortet ein Klick.
// Auswertung und Lernen (Nachtrag Nr. 7, Entwurf A „Im Chat“): Das Symbol im Kopf öffnet eine Seite im Fenster statt Verlauf und
// Eingabe, siehe ganz unten.
import { sym } from './symbole.js';
import { esc, toast } from './gemeinsam.js';
import { blattAuf } from './blatt.js';
import { medienHtml, textHtml } from './text-format.js';
import './medien.js';   // Bilder und PDFs aus Antworten groß zeigen (Antippen, Esc schließt)
import { sicht } from './sicht.js';
import('./uebergang.js').catch(() => {});   // Übergang der Brücke zur Mac-Hülle, auch in Engines mit eigener engine.js (public/uebergang.js)

const api = (p, o) => fetch(p, { cache: 'no-store', ...o }).then((r) => r.json().catch(() => ({ fehler: `HTTP ${r.status}` })));
// Claude-Modelle vom Server (GET /api/app/agent → modelle.claude, dort von Claude Code selbst): [{ id, name, beschreibung, denken, haupt }]
let claudeM = [{ id: 'sonnet', name: 'Sonnet', denken: null, haupt: true }];
// Ein älterer Server schickt nur Kennungen: daraus Einträge machen
const claudeListe = (l) => (Array.isArray(l) && l.length ? l.map((m) => (typeof m === 'string' ? { id: m, name: m[0].toUpperCase() + m.slice(1), denken: null, haupt: true } : m)) : claudeM);
const claudeName = (m) => claudeM.find((x) => x.id === m)?.name ?? m;
const standardClaude = () => (claudeM.some((x) => x.id === 'sonnet') ? 'sonnet' : (claudeM.find((x) => x.haupt) ?? claudeM[0])?.id ?? 'sonnet');
let claudeEcht = false;   // false: Rückfall-Liste des Servers, dann wird ein unbekanntes Claude-Modell nicht zurückgesetzt
let codexM = [], codexEcht = false;   // [{ id, name, beschreibung, denken, vorgabe, standard }] von Codex; echt: nicht die Rückfall-Liste
let motoren = { claude: true, codex: false }, motorInfo = null;   // motorInfo: { motor, modell, denken?, vorgabe? } was der Motor wirklich nimmt
const motorVon = (m) => (claudeM.some((x) => x.id === m) ? 'claude' : codexM.some((x) => x.id === m) || /^gpt-/.test(m) ? 'codex' : 'claude');
const standardCodex = () => (codexM.find((x) => x.standard) ?? codexM[0])?.id ?? 'gpt-6.1-sol';
const bekannt = (m) => claudeM.some((x) => x.id === m) || codexM.some((x) => x.id === m);
const STUFEN_CLAUDE = ['low', 'medium', 'high', 'xhigh', 'max'];
const DENKEN = { '': 'Standard', low: 'Wenig', medium: 'Mittel', high: 'Hoch', xhigh: 'Sehr hoch', max: 'Maximal', ultra: 'Ultra' };   // kurz, damit „Senden“ in die Zeile passt
const merke = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ohne Speicher geht es auch */ } };
const lies = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
let knopf, fenster, verlauf, eingabe, quelle = null, gid = lies('agent-gespraech'), zustand = 'frei', modus = 'fragen', modell = 'sonnet', denken = '', stueck = null, stueckText = '', leerText = '';
// Konto des Gesprächs (Kennung aus werkzeuge/konten.mjs), Planen, „Immer“-Freigaben; Konten wie in T3; Vorgabe für neue Gespräche
let konto = null, plan = false, immerL = [], konten = [], codexPlan = false, vorgabe = {}, menue = null, codexAlle = false, claudeAlle = null;   // claudeAlle: Konto mit „Alle anzeigen“
// Zuletzt gewählte Rechte als Vorgabe für neue Gespräche; { modus } oder {}, dann nimmt der Server die Vorgabe der Einstellungen
const MERK_RECHTE = new Set(['fragen', 'aendern', 'selbst']);
const gemerkt = () => { const m = lies('agent-modus'); return MERK_RECHTE.has(m) ? { modus: m } : {}; };
let angedockt = null;   // { warOffen, warLeiste } solange das Fenster im Bereich „Agenten“ steckt
// Vorschläge und Anhänge: Liste aus engine.json, Grenzen der Anhänge vom Server ({ mb, arten, je }, null = ohne Anhänge),
// Anhänge im Eingabefeld [{ nr, name, art, groesse, vorschau, laden, ref, fehler }]
let vorschlaege = [], anhang = null, anhangNr = 0;
const leererEntwurf = () => ({ text: '', anhaenge: [], fehler: '' });
let entwurf = leererEntwurf();
const entwuerfe = new Map();

function entwurfZeigen() {
  if (eingabe.value !== entwurf.text) eingabe.value = entwurf.text;
  hoehe();
  anhaengeZeigen();
  const meldung = fenster.querySelector('.agk-entwurffehler');
  meldung.className = entwurf.fehler ? 'agk-entwurffehler agk-fehler' : 'agk-entwurffehler';
  meldung.textContent = entwurf.fehler;
  meldung.hidden = !entwurf.fehler;
}

function gespraechSetzen(id, uebernehmen = false) {
  if (gid === id) return;
  entwurf.text = eingabe.value;
  if (!uebernehmen) {
    entwuerfe.set(gid, entwurf);
    entwurf = entwuerfe.get(id) ?? leererEntwurf();
  }
  gid = id;
  entwuerfe.delete(id);
  merke('agent-gespraech', id ?? undefined);
  entwurfZeigen();
}
let fotoAn = lies('agent-foto') !== '0';   // Bildschirmfoto mitschicken, nur in der Mac-App
const imApp = () => document.documentElement.classList.contains('in-app');

export async function agentStart() {
  let d; try { d = await api('/api/app/agent'); } catch { return; }
  if (!d.verfuegbar) return;   // ohne Claude Code und ohne Codex bleibt alles weg (Einrichten: claude.ai/code, dann `claude` einmal anmelden)
  motoren = d.motoren ?? motoren; codexM = d.modelle?.codex ?? []; codexEcht = !!d.modelle?.echt; claudeM = claudeListe(d.modelle?.claude); claudeEcht = !!d.modelle?.claudeEcht; leerText = d.leer ?? '';
  vorschlaege = Array.isArray(d.vorschlaege) ? d.vorschlaege : []; anhang = d.anhang?.arten?.length ? d.anhang : null;   //
  offenZahl = Number(d.erkenntnisse?.offen) || 0;   // offene Vorschläge des Lernens: Punkt am Symbol (Nachtrag Nr. 7)
  modell = d.vorgabe?.modell ?? (!motoren.claude && motoren.codex ? standardCodex() : 'sonnet'); denken = d.vorgabe?.denken ?? '';   // Vorgabe aus engine.json
  konten = d.konten ?? []; codexPlan = !!d.codexPlan; vorgabe = d.vorgabe ?? {}; konto = vorgabe.konto ?? konten[0]?.id ?? null; modus = gemerkt().modus ?? vorgabe.modus ?? 'fragen';
  if (gid && !d.gespraeche.some((g) => g.id === gid)) gid = null;
  knopf = document.createElement('button'); knopf.className = 'agk-knopf'; knopf.type = 'button';
  fenster = document.createElement('div'); fenster.className = 'agk'; fenster.hidden = true; fenster.setAttribute('role', 'dialog'); fenster.setAttribute('aria-label', 'Agent');
  fenster.innerHTML = `<div class="agk-kopf"><button class="agk-liste" type="button" title="Gespräche">${sym('list')}</button><b class="agk-titel">Agent</b><span class="agk-unter"></span>
      <span class="agk-frei"></span><span class="agk-st"></span><button class="vl-ag-auswertung" type="button" title="Auswertung und Lernen" aria-label="Auswertung und Lernen">${sym('chart-column')}</button><button class="agk-neu" type="button" title="Neues Gespräch">${sym('plus')}</button><button class="agk-gross" type="button" title="Groß: im Bereich Agenten">${sym('maximize-2')}</button><button class="agk-zu" type="button" title="Schließen (Esc)">${sym('x')}</button></div>
    <div class="agk-gespraeche" hidden></div>
    <div class="agk-verlauf"></div>
    <div class="agk-fuss"><div class="agk-feld"><div class="agk-entwurffehler" role="status" hidden></div><div class="agk-anh" hidden></div><input class="agk-datei" type="file" multiple hidden><textarea rows="2" placeholder="Frag die Engine oder gib ihr eine Aufgabe …" spellcheck="true" lang="de"></textarea>
      <div class="agk-chips"><button class="vl-ag-anhang" type="button" hidden title="Anhang: Bild, PDF, Ton oder Video. Auch hineinziehen oder einfügen (⌘V)">${sym('paperclip')}</button><button class="vl-ag-chip vl-ag-c-konto" type="button" title="Konto und Modell" aria-haspopup="menu"></button><button class="vl-ag-chip vl-ag-c-rechte" type="button" title="Rechte in diesem Gespräch" aria-haspopup="menu"></button><button class="vl-ag-chip vl-ag-c-denken" type="button" title="Denkstufe: wie gründlich der Agent nachdenkt" aria-haspopup="menu"></button>
      <span class="agk-sz"><button class="agk-auge" type="button" hidden></button><span class="agk-sieht"></span></span><span class="agk-frei"></span><button class="agk-chip agk-ansicht" type="button"></button><button class="kn agk-stopp" type="button" hidden>Stopp</button><button class="kn haupt agk-senden" type="button" title="Senden (↩)"><span>Senden</span>${sym('send')}</button></div></div></div>
    <div class="vl-ag-seite" hidden></div>`;
  document.body.append(fenster, knopf);
  verlauf = fenster.querySelector('.agk-verlauf'); eingabe = fenster.querySelector('textarea');
  knopf.onclick = () => (fenster.hidden ? oeffnen() : schliessen());
  fenster.querySelector('.agk-zu').onclick = schliessen;
  fenster.querySelector('.agk-gross').onclick = () => document.dispatchEvent(new CustomEvent('engine-agent-gross', { detail: { gespraech: gid } }));
  fenster.querySelector('.agk-neu').onclick = neu;
  fenster.querySelector('.agk-liste').onclick = gespraecheZeigen;
  // Auswertung und Lernen (Nachtrag Nr. 7): mit offenen Vorschlägen gleich „Lernen“
  fenster.querySelector('.vl-ag-auswertung').onclick = () => seiteAuf(offenZahl ? 'lernen' : 'auswertung');
  const seiteEl = fenster.querySelector('.vl-ag-seite');
  seiteEl.addEventListener('click', seiteKlick);
  seiteEl.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('[data-seite], [data-tage]')) { ev.preventDefault(); seiteKlick(ev); } });
  punktZeigen();
  fenster.querySelector('.agk-senden').onclick = abschicken;
  fenster.querySelector('.agk-stopp').onclick = () => gid && post(`${gid}/stopp`);
  // Menüs: Antippen öffnet, noch einmal oder daneben tippen oder Esc schließt
  for (const art of ['konto', 'rechte', 'denken']) fenster.querySelector(`.vl-ag-c-${art}`).onclick = () => menueAuf(art);
  document.addEventListener('pointerdown', (ev) => { if (menue && !menue.el.contains(ev.target) && !menue.chip.contains(ev.target)) menueZu(); }, true);
  document.addEventListener('keydown', (ev) => { if (menue && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); menueZu(); } }, true);
  addEventListener('resize', () => menue && menueSetzen());
  eingabe.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); abschicken(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); if (!angedockt) schliessen(); }
    ev.stopPropagation();   // Tasten gehören hier dem Text, nicht der Seite
  });
  eingabe.addEventListener('input', hoehe);
  // Motor starten, während der Nutzer schreibt, aber nur nach einer echten Handlung (siehe vorwaermen): Anwählen
  // zählt nur direkt nach einem Klick oder einer Taste, Klicken ins Feld und Tippen immer (isTrusted: nie aus einem Skript)
  eingabe.addEventListener('focus', () => vorwaermen()); eingabe.addEventListener('pointerdown', (ev) => vorwaermen(ev.isTrusted)); eingabe.addEventListener('input', (ev) => vorwaermen(ev.isTrusted));
  verlauf.addEventListener('click', antwortKlick);
  // gesendete Nachricht mit Foto halb verdeckt). Hat er hochgescrollt, bleibt alles, wo es ist.
  let amEnde = true;
  verlauf.addEventListener('scroll', () => { amEnde = verlauf.scrollHeight - verlauf.scrollTop - verlauf.clientHeight < 80; }, { passive: true });
  const nachladen = (ev) => { if (amEnde && /^(IMG|VIDEO)$/.test(ev.target?.tagName)) verlauf.scrollTop = verlauf.scrollHeight; };
  verlauf.addEventListener('load', nachladen, true); verlauf.addEventListener('loadedmetadata', nachladen, true);
  // Vorschläge und Anhänge: Knopf, Hineinziehen ins Fenster, Einfügen (⌘V)
  verlauf.addEventListener('click', (ev) => { const v = ev.target.closest?.('[data-vorschlag]'); if (v) vorschlagSenden(vorschlaege[Number(v.dataset.vorschlag)]?.text); });
  // Denken auf- und zuklappen, „Jetzt lenken“ (Entwurf A „Zeile“)
  verlauf.addEventListener('click', (ev) => {
    const d = ev.target.closest?.('.agk-gedanke[data-auf]'); if (d) { const auf = d.dataset.auf !== '1'; d.dataset.auf = auf ? '1' : '0'; d.nextElementSibling.hidden = !auf; d.querySelector('.pfeil').textContent = auf ? '⌄' : '›'; return; }
    const j = ev.target.closest?.('.agk-jetzt'); if (j && !j.disabled && gid) { j.disabled = true; j.textContent = 'wird gelenkt …'; post(`${gid}/lenken`).then((r) => { if (!r?.ok) { j.remove(); if (r?.grund) toast(r.grund, 3000); } }).catch(() => j.remove()); }
  });
  setInterval(lenkungZeit, 1000);
  const datei = fenster.querySelector('.agk-datei'), anhKnopf = fenster.querySelector('.vl-ag-anhang');
  anhKnopf.hidden = !anhang; if (anhang) datei.accept = anhang.arten.map((e) => `.${e}`).join(',');
  anhKnopf.onclick = () => datei.click();
  datei.onchange = (ev) => { anhaengeDazu([...datei.files]); datei.value = ''; eingabe.focus(); vorwaermen(ev.isTrusted); };   // nach dem Dialog ist die Aktivierung oft vorbei (F-175)
  fenster.querySelector('.agk-anh').onclick = (ev) => { const w = ev.target.closest('[data-anh-weg]'); if (w) anhangWeg(Number(w.dataset.anhWeg)); };
  const dateienDabei = (ev) => !!anhang && [...(ev.dataTransfer?.types ?? [])].includes('Files');
  fenster.addEventListener('dragover', (ev) => { if (!dateienDabei(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; fenster.classList.add('ziehen'); });
  fenster.addEventListener('dragleave', (ev) => { if (!fenster.contains(ev.relatedTarget)) fenster.classList.remove('ziehen'); });
  fenster.addEventListener('drop', (ev) => { fenster.classList.remove('ziehen'); if (!dateienDabei(ev)) return; ev.preventDefault(); anhaengeDazu([...ev.dataTransfer.files]); eingabe.focus(); vorwaermen(ev.isTrusted); });   // Hineinziehen aktiviert die Seite nicht (F-175)
  eingabe.addEventListener('paste', (ev) => { const f = [...(ev.clipboardData?.files ?? [])]; if (!anhang || !f.length) return; ev.preventDefault(); anhaengeDazu(f); });
  verlauf.addEventListener('input', (e) => { const k = e.target.closest?.('[data-auswahl]'); if (k) auswahlBereit(k); });   // Karte mit Auswahl
  verlauf.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.target.matches?.('.vl-ag-f-text')) { e.preventDefault(); e.target.closest('[data-frage]')?.querySelector('[data-antwort="ja"]:not([disabled])')?.click(); } });
  fenster.classList.toggle('leiste', lies('agent-ansicht') === 'leiste'); ansichtZeigen();
  fenster.querySelector('.agk-ansicht').onclick = () => { const l = fenster.classList.toggle('leiste'); merke('agent-ansicht', l ? 'leiste' : 'fenster'); ansichtZeigen(); verlauf.scrollTop = verlauf.scrollHeight; eingabe.focus(); };
  chips(); knopfZeigen();
  fenster.querySelector('.agk-auge').onclick = () => { fotoAn = !fotoAn; merke('agent-foto', fotoAn ? '1' : '0'); siehtZeigen(); };
  eingabe.addEventListener('focus', siehtZeigen); fenster.addEventListener('pointerenter', siehtZeigen);
  new MutationObserver(() => chips()).observe(document.body, { attributes: true, attributeFilter: ['data-bereich', 'data-bereich-name'] });   // Bereich gewechselt: Zeile „sieht“ neu
  if (lies('agent-offen') === '1') oeffnen();
  document.dispatchEvent(new CustomEvent('engine-agent-bereit'));   // der Bereich Agenten dockt dann gleich an
}

function ansichtZeigen() { const l = fenster.classList.contains('leiste'), b = fenster.querySelector('.agk-ansicht'); b.innerHTML = sym(l ? 'panel-right' : 'panel-bottom'); b.title = l ? 'Als Fenster rechts' : 'Als Leiste unten in der Mitte'; }
const post = (pfad, o = {}) => api(`/api/app/agent/${pfad}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
function hoehe() { eingabe.style.height = 'auto'; eingabe.style.height = Math.min(eingabe.scrollHeight, 160) + 'px'; }
// Dienst den Motor des Gesprächs schon (werkzeuge/agent.mjs, „vorwaermen“). Mit den App-Werkzeugen wartet Claude Code beim Start auf alle seine
// Nur nach einer echten Handlung: Bis 0.3.0 zählte jedes Anwählen des Felds, auch wenn die Seite es selbst tat (Chat beim letzten Mal
// offen, im Bereich Agenten angedockt, neues Gespräch nach einem Neustart des Servers). Dann startete Claude mit allen MCP-Servern, ohne dass jemand etwas
// tat. selbst: der Aufrufer weiß es (echtes Ereignis); sonst zählt die Aktivierung durch einen Klick oder eine Taste gerade eben (navigator.userActivation,
// wie public/fenster.js). Browser ohne diese Auskunft wärmen erst beim Klicken ins Feld oder Tippen vor.
const selbstGetan = () => !!navigator.userActivation?.isActive;
let gewaermt = { id: null, zeit: 0 };
function vorwaermen(selbst = selbstGetan()) {
  if (!selbst || !gid || (gewaermt.id === gid && Date.now() - gewaermt.zeit < 5000)) return;
  gewaermt = { id: gid, zeit: Date.now() }; post(`${gid}/vorwaermen`).catch(() => {});
}
// Was der Agent mit jeder Nachricht sieht: die Sicht aus sicht.js (Bereich, Auswahl, offene Blätter). Die Zeile unten zeigt nur den Anfang,
// den ganzen Text beim Darüberfahren.
function kontext(kurz = false) {
  let s = ''; try { s = sicht(); } catch (e) { console.warn('Sicht', e); }
  return kurz ? s.replace(/^Bereich /, '').replace(/; /g, ' · ') : s;
}
function siehtZeigen() {
  if (!fenster) return;
  const k = kontext(true), z = fenster.querySelector('.agk-sieht'), a = fenster.querySelector('.agk-auge'), foto = fotoAn && imApp();
  z.textContent = k ? `sieht: ${k}` : ''; z.title = k ? `Geht mit jeder Nachricht an den Agenten: ${kontext()}${foto ? ' · dazu ein Bildschirmfoto, das er nur bei Bedarf ansieht' : ''}` : '';
  a.hidden = !imApp(); a.innerHTML = sym(fotoAn ? 'eye' : 'eye-off'); a.classList.toggle('aus', !fotoAn);
  a.title = fotoAn ? 'Bildschirmfoto geht mit (der Agent sieht es nur bei Bedarf an). Antippen: nur Text' : 'Nur Text, ohne Bildschirmfoto. Antippen: Foto wieder mitschicken';
}
// Bildschirmfoto der Mac-App (app/Sources/Engine/main.swift): fotografiert das Fenster nach ausgabe/agent/sicht/ und gibt den Pfad zurück.
// Im Browser ohne App, ausgeschaltet oder nach gut 1 s ohne Antwort geht nur der Text.
async function bildschirmfoto() {
  const h = fotoAn && imApp() ? (window.webkit?.messageHandlers?.engineAntwort ?? window.engineHuelleAlt?.antwort) : null; if (!h) return null;
  try { const r = await Promise.race([h.postMessage({ bildschirmfoto: true }), new Promise((ok) => setTimeout(() => ok(null), 1200))]); return typeof r === 'string' && r ? r : null; } catch { return null; }
}
// Was wirklich läuft, z. B. „Codex · GPT-6-Astra · xhigh · arbeitet im Engine-Ordner“ (bis der Motor es meldet: das gewählte Modell)
function unterzeile() {
  const codex = motorVon(modell) === 'codex', i = motorInfo?.motor === (codex ? 'codex' : 'claude') ? motorInfo : null;
  const teile = codex ? ['Codex', codexM.find((x) => x.id === (i?.modell ?? modell))?.name ?? i?.modell ?? modell, i?.denken || denken]
    : ['Claude Code', i?.modell ?? claudeName(modell)];
  return [...teile.filter(Boolean), 'arbeitet im Engine-Ordner'].join(' · ');
}
// ── Menü-Chips unten (Entwurf A „Wie T3“): Konto · Modell, Rechte, Denkstufe ──
// Rechte von wenig nach viel; die Engine entscheidet jede Rückfrage danach (werkzeuge/agent.mjs, entscheiden), für Claude Code und Codex gleich
const RECHTE = [
  { id: 'lesen', name: 'Nur lesen', icon: 'eye', satz: 'Liest und antwortet, ändert nichts' },
  { id: 'fragen', name: 'Fragen', icon: 'hand', satz: 'Fragt vor jeder Änderung und jedem Befehl' },
  { id: 'aendern', name: 'Änderungen erlauben', icon: 'pencil', satz: 'Ändert Dateien im Projekt ohne Frage, fragt vor Befehlen und vor dem Löschen' },
  { id: 'selbst', name: 'Arbeitet selbst', icon: 'wand-sparkles', satz: 'Ändert und führt aus ohne Frage. Heikles fragt weiter: Ordner löschen, hochladen, sudo, Zugangsdaten' },
  { id: 'alles', name: 'Alles erlauben', icon: 'zap', satz: 'Fragt gar nicht mehr. Nur, wenn nichts schiefgehen kann', rot: true },
];
const recht = (id) => RECHTE.find((r) => r.id === id) ?? RECHTE[1];
// Symbol „users“ (Lucide, ISC) für Konten außer der Anmeldung des Rechners; je Konto eine Farbe (vl-ag-k k0 Mint, k1 Lila …)
const USERS = '<svg class="i" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>';
const kontoVon = (id) => konten.find((k) => k.id === id) ?? null;
const kontoSym = (id) => { const i = Math.max(0, konten.findIndex((k) => k.id === id)), k = konten[i]; return `<span class="vl-ag-k k${i % 4}">${k && !k.standard ? USERS : sym('user')}</span>`; };
const pfeil = () => sym('chevron-down', 'vl-ag-pfeil');
const codexName = (m) => codexM.find((x) => x.id === m)?.name ?? m;
function chipsZeigen() {
  const codex = motorVon(modell) === 'codex', k = kontoVon(konto), r = recht(modus);
  const ck = fenster.querySelector('.vl-ag-c-konto');
  ck.innerHTML = codex ? `${sym('bot')}<span>Codex · <b>${esc(codexName(modell))}</b></span>${pfeil()}` : `${kontoSym(konto)}<span>${esc(k?.name ?? 'Claude')} · <b>${esc(claudeName(modell))}</b></span>${pfeil()}`;
  ck.title = codex ? 'Codex mit eigener Anmeldung. Antippen: Konto und Modell' : `Konto ${k?.t3 ?? ''} (${k?.id ?? '–'}), Modell ${claudeName(modell)}. Antippen: Konto und Modell`;
  const cr = fenster.querySelector('.vl-ag-c-rechte');
  cr.innerHTML = `${sym(r.icon)}<span>${esc(r.name)}${plan && !codex ? ' · Plan' : ''}</span>${pfeil()}`; cr.classList.toggle('rot', !!r.rot);
  cr.title = `${r.name}: ${r.satz}${plan && !codex ? '. Planen ist an: erst ein Plan, geändert wird erst nach deinem OK' : ''}`;
  const stufen = denkStufen(), vg = denkVorgabe();
  fenster.querySelector('.vl-ag-c-denken').innerHTML = `<span>${esc(stufen.includes(denken) ? DENKEN[denken] ?? denken : vg ? `Standard (${vg})` : 'Standard')}</span>${pfeil()}`;
}
// Denkstufen passend zum Motor und Modell; bei Codex steht hinter „Standard“ die echte Vorgabe, sobald der Motor sie gemeldet hat
const denkStufen = () => ((motorVon(modell) === 'codex' ? codexM : claudeM).find((x) => x.id === modell)?.denken ?? STUFEN_CLAUDE);
const denkVorgabe = () => (motorVon(modell) === 'codex' && motorInfo?.motor === 'codex' && motorInfo.modell === modell ? motorInfo.vorgabe : '');
const haken = (an) => (an ? sym('check', 'vl-ag-haken') : '<span></span>');
function kontoMenue() {
  // Je Konto zuerst die Kurznamen (Opus, Fable, Sonnet, Haiku), das gewählte Modell immer; „Alle anzeigen“ zeigt die übrigen Fassungen
  const claude = motoren.claude ? konten.map((k) => {
    const alle = claudeAlle === k.id, zeilen = claudeM.filter((m) => alle || m.haupt || (m.id === modell && k.id === konto)), rest = claudeM.length - zeilen.length;
    return `<h6>${kontoSym(k.id)}${esc(k.t3)}<span>${esc(k.id)}</span></h6>${zeilen.map((m) => { const an = motorVon(modell) === 'claude' && k.id === konto && m.id === modell; return `<button type="button" class="vl-ag-zeile eng${an ? ' on' : ''}" data-konto="${esc(k.id)}" data-modell="${esc(m.id)}" title="${esc(m.beschreibung ?? '')}" role="menuitemradio" aria-checked="${an}"><span></span><b>${esc(m.name)}</b>${haken(an)}</button>`; }).join('')}${rest > 0 ? `<button type="button" class="vl-ag-zeile eng mehr" data-claude-alle="${esc(k.id)}"><span></span><b>Alle ${claudeM.length} anzeigen</b><span></span></button>` : ''}`;
  }).join('') : '';
  const liste = codexAlle ? codexM : codexM.slice(0, 3), rest = codexM.length - liste.length;
  const cx = motoren.codex && codexM.length ? `<h6>${sym('bot')}Codex<span>eigene Anmeldung</span></h6>${liste.map((m) => { const an = m.id === modell; return `<button type="button" class="vl-ag-zeile eng${an ? ' on' : ''}" data-modell="${esc(m.id)}" title="${esc(m.beschreibung ?? '')}" role="menuitemradio" aria-checked="${an}"><span></span><b>${esc(m.name)}</b>${an ? sym('check', 'vl-ag-haken') : m.standard ? '<small>Standard</small>' : '<span></span>'}</button>`; }).join('')}${rest > 0 ? `<button type="button" class="vl-ag-zeile eng mehr" data-codex-alle><span></span><b>Alle ${codexM.length} anzeigen</b><span></span></button>` : ''}` : '';
  return `${claude}${cx}<hr><p class="vl-ag-fussnote">Konto und Modell gelten ab der nächsten Nachricht, der Verlauf geht mit. Vorgabe für neue Gespräche: Assets › Einstellungen.</p>`;
}
function rechteMenue() {
  const codex = motorVon(modell) === 'codex', planGeht = !codex || codexPlan;
  const zeilen = RECHTE.map((r) => `<button type="button" class="vl-ag-zeile${r.id === modus ? ' on' : ''}${r.rot ? ' rot' : ''}" data-modus="${r.id}" role="menuitemradio" aria-checked="${r.id === modus}">${sym(r.icon)}<b>${r.name}</b>${haken(r.id === modus)}<small>${r.satz}</small></button>`).join('');
  const planZ = `<button type="button" class="vl-ag-zeile schalt${planGeht ? '' : ' aus'}" data-plan${planGeht ? '' : ' disabled'} role="menuitemcheckbox" aria-checked="${plan && planGeht}">${sym('list-checks')}<b>Planen</b><span class="sw${plan && planGeht ? ' on' : ''}"></span><small>${planGeht ? 'Erst ein Plan, geändert wird erst nach deinem OK' : 'Gibt es nur mit Claude Code: Codex legt hier keinen Plan vor, bevor es ändert'}</small></button>`;
  const tags = immerL.length ? `${immerL.map((t) => `<span class="vl-ag-tag${t.befehl ? ' befehl' : ''}" title="${t.befehl ? `Befehle, die mit „${esc(t.text)}“ beginnen` : `Werkzeug ${esc(t.text)}${/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t.text) ? ', nur Dateien im Projekt' : ''}`}"><span class="t">${esc(t.text)}</span><button type="button" data-immer-weg="${esc(t.id)}" title="Zurücknehmen" aria-label="${esc(t.text)} zurücknehmen">${sym('x')}</button></span>`).join('')}<button class="vl-ag-link" type="button" data-immer-alle>Alle zurücknehmen</button>`
    : '<small class="vl-ag-leer">Noch nichts. Auf einer Karte heißt es „Immer in diesem Gespräch“; Löschen fragt immer.</small>';
  return `<h6>Rechte in diesem Gespräch</h6>${zeilen}<hr>${planZ}<hr><div class="vl-ag-immer"><small>Immer erlaubt in diesem Gespräch</small><div class="vl-ag-tags">${tags}</div></div>`;
}
function denkenMenue() {
  const stufen = denkStufen(), vg = denkVorgabe(), jetzt = stufen.includes(denken) ? denken : '';
  return `<h6>Denkstufe</h6>${['', ...stufen].map((k) => `<button type="button" class="vl-ag-zeile eng${k === jetzt ? ' on' : ''}" data-denken="${k}" role="menuitemradio" aria-checked="${k === jetzt}"><span></span><b>${k ? DENKEN[k] ?? k : vg ? `Standard (${esc(vg)})` : 'Standard'}</b>${haken(k === jetzt)}</button>`).join('')}<hr><p class="vl-ag-fussnote">Wie gründlich der Agent nachdenkt. Gilt ab der nächsten Nachricht.</p>`;
}
function menueAuf(art) {
  if (menue?.art === art) { menueZu(); return; }
  menueZu();
  const chip = fenster.querySelector(`.vl-ag-c-${art}`), el = document.createElement('div');
  el.className = `vl-ag-menue vl-ag-m-${art}`; el.setAttribute('role', 'menu'); el.addEventListener('click', menueKlick);
  document.body.append(el); chip.classList.add('offen'); chip.setAttribute('aria-expanded', 'true');
  if (art === 'konto') { codexAlle = false; claudeAlle = null; }   // „Alle anzeigen“ gilt bis zum Schließen
  menue = { art, el, chip }; menueFuellen();
  if (art === 'konto') api('/api/app/agent').then((d) => { if (d.konten) { konten = d.konten; codexM = d.modelle?.codex ?? codexM; claudeM = claudeListe(d.modelle?.claude); if (menue?.art === 'konto') menueFuellen(); chipsZeigen(); } }).catch(() => {});   // Konten frisch aus T3
}
function menueFuellen() { if (!menue) return; menue.el.innerHTML = menue.art === 'konto' ? kontoMenue() : menue.art === 'rechte' ? rechteMenue() : denkenMenue(); menueSetzen(); }
// Über dem Chip, im Chat-Fenster gehalten (in der Leiste unten: über der Leiste)
function menueSetzen() {
  if (!menue) return;
  const m = menue.el, c = menue.chip.getBoundingClientRect(), w = fenster.getBoundingClientRect();
  const links = Math.max(Math.max(8, w.left + 8), Math.min(c.left - 6, Math.min(innerWidth, w.right) - m.offsetWidth - 8));
  m.style.left = `${Math.round(links)}px`; m.style.bottom = `${Math.round(innerHeight - c.top + 6)}px`; m.style.maxHeight = `${Math.max(160, Math.round(c.top - 16))}px`;
}
function menueZu() { if (!menue) return; menue.el.remove(); menue.chip.classList.remove('offen'); menue.chip.removeAttribute('aria-expanded'); menue = null; }
async function menueKlick(ev) {
  const b = ev.target.closest('button'); if (!b || b.disabled || !gid) return;
  if (b.dataset.immerWeg !== undefined) { post(`${gid}/immer`, { weg: b.dataset.immerWeg }); return; }   // Menü bleibt offen, das Ereignis „immer“ zeichnet neu
  if (b.dataset.immerAlle !== undefined) { post(`${gid}/immer`, { alle: true }); return; }
  if (b.dataset.codexAlle !== undefined) { codexAlle = true; menueFuellen(); return; }
  if (b.dataset.claudeAlle !== undefined) { claudeAlle = b.dataset.claudeAlle; menueFuellen(); return; }
  if (b.dataset.plan !== undefined) { post(`${gid}/plan`, { plan: !plan }); return; }
  if (b.dataset.modus) { menueZu(); if (MERK_RECHTE.has(b.dataset.modus)) merke('agent-modus', b.dataset.modus); if (b.dataset.modus !== modus) post(`${gid}/modus`, { modus: b.dataset.modus }); return; }
  if (b.dataset.denken !== undefined) { menueZu(); post(`${gid}/denken`, { denken: b.dataset.denken }); return; }
  if (b.dataset.modell) {
    menueZu();
    if (b.dataset.konto && b.dataset.konto !== konto) { const r = await post(`${gid}/konto`, { konto: b.dataset.konto }); if (r.fehler) { toast(r.fehler, 4000); return; } }
    if (b.dataset.modell !== modell) post(`${gid}/modell`, { modell: b.dataset.modell });
  }
}
function wechselZeigen(e) {
  const l = verlauf.lastElementChild;
  if (l?.classList.contains('vl-ag-wechsel') && l.dataset.art === e.art) l.remove();
  if (e.weg) return;
  const icon = e.art === 'konto' ? kontoSym(e.wert) : sym(recht(String(e.wert).split('+')[0]).icon);
  dazu(`<div class="vl-ag-wechsel" data-art="${esc(e.art)}">${icon}<span>Ab hier ${e.art === 'konto' ? 'Konto' : 'Rechte'} <b>${esc(e.name)}</b>${e.vorherName ? ` · vorher ${esc(e.vorherName)}` : ''}</span></div>`);
}
function chips() {
  chipsZeigen(); if (menue) menueFuellen();
  const u = fenster.querySelector('.agk-unter'); u.textContent = u.title = unterzeile();
  siehtZeigen();
  const arbeitet = zustand === 'denkt' || zustand === 'wartet';
  fenster.querySelector('.agk-stopp').hidden = !arbeitet; fenster.querySelector('.agk-senden').disabled = false;
  fenster.querySelector('.agk-senden').title = zustand === 'wartet' ? 'Stellt die Rückfrage zurück und geht sofort an den Agenten (↩)' : arbeitet ? (motorVon(modell) === 'codex' ? 'Geht in den laufenden Zug (↩)' : 'Kommt nach dem laufenden Schritt (↩)') : 'Senden (↩)';
}
// ── Andocken im Bereich „Agenten“: dasselbe Fenster mit allem, was es kann, in der rechten Spalte ──
export const agentDa = () => !!fenster;
export async function agentAndocken(ziel, id) {
  if (!fenster) return false;
  if (!angedockt) { angedockt = { warOffen: !fenster.hidden, warLeiste: fenster.classList.contains('leiste') }; fenster.classList.remove('leiste'); }
  menueZu(); fenster.classList.add('angedockt'); ziel.append(fenster); fenster.hidden = false; knopf.hidden = true; fenster.querySelector('.agk-gespraeche').hidden = true;
  if (id && id !== gid) { if (seite) seiteZu(); gespraechSetzen(id); verbinden(gid); }   // ein bestimmtes Gespräch: die Seite „Auswertung und Lernen“ geht zu
  else if (!gid) await neu(); else if (!quelle) verbinden(gid);
  chips(); verlauf.scrollTop = verlauf.scrollHeight; return true;
}
export function agentAbdocken() {
  if (!fenster || !angedockt) return;
  if (angedockt.warLeiste && seite) seiteZu();   // in der Leiste unten gibt es die Seite „Auswertung und Lernen“ nicht
  menueZu(); fenster.classList.remove('angedockt'); fenster.classList.toggle('leiste', angedockt.warLeiste); document.body.insertBefore(fenster, knopf);
  fenster.hidden = !angedockt.warOffen; knopf.hidden = false; angedockt = null; knopfZeigen();
}
export async function agentNeu() { return neu(); }
// Ein Bereich gibt dem Agenten eine Aufgabe: immer ein neues Gespräch, damit kein laufendes gestört wird. o: { modell?, denken? }
// Konto und Rechte kommen aus der Vorgabe für neue Gespräche (Assets › Einstellungen), die Rechte zuerst aus der letzten Wahl
export async function agentAuftrag(text, o = {}) {
  if (!fenster) return { fehler: 'Weder Claude Code noch Codex ist an diesem Rechner eingerichtet.' };
  const k = kontext();
  const r = await post('neu', { ...gemerkt(), modell: o.modell ?? modell, denken: o.denken ?? denken });
  if (!r.id) return { fehler: r.fehler ?? 'Kein neues Gespräch.' };
  gespraechSetzen(r.id); verbinden(gid); if (seite) seiteZu();   // der Auftrag soll zu sehen sein, nicht die Seite „Auswertung und Lernen“
  if (!angedockt && document.body.dataset.bereich !== 'agenten') { fenster.hidden = false; merke('agent-offen', '1'); }   // im Bereich Agenten schwebt nichts (agenten.css)
  const s = await post(`${r.id}/senden`, { text, kontext: k });
  chips(); knopfZeigen(); verlauf.scrollTop = verlauf.scrollHeight;
  return s.ok ? { ok: true, gespraech: r.id } : { fehler: s.fehler ?? 'Nicht gesendet.' };
}
export const agentGespraech = () => gid;
// Ein bestimmtes Gespräch im schwebenden Fenster zeigen (zum Beispiel aus einem Bereich heraus)
export function agentOeffnen(id) { if (!fenster) return; if (seite) seiteZu(); if (id && id !== gid) { gespraechSetzen(id); verbinden(gid); } oeffnen(); }
function knopfZeigen() {
  const t = zustand === 'wartet' ? 'wartet auf dich' : zustand === 'denkt' ? 'arbeitet …' : '';
  knopf.innerHTML = `${sym('pencil')}<span>Agent${t ? ' · ' + t : ''}</span>`;
  knopf.className = `agk-knopf${zustand === 'wartet' ? ' wartet' : zustand === 'denkt' ? ' denkt' : ''}${fenster.hidden ? '' : ' auf'}`;
  const st = fenster.querySelector('.agk-st'); st.textContent = t; st.className = `agk-st${t ? ' an' : ''}${zustand === 'wartet' ? ' wartet' : ''}`;
  fenster.querySelector('.vl-ag-zurueck')?.classList.toggle('vl-ag-wartet', zustand === 'wartet');   // offene Seite: der Chat wartet auf dich
}

async function oeffnen() {
  fenster.hidden = false; merke('agent-offen', '1');
  if (!gid) { await neu(); return; }
  if (!quelle) verbinden(gid);
  chips(); knopfZeigen(); eingabe.focus();
}
function schliessen() { menueZu(); fenster.hidden = true; merke('agent-offen', '0'); fenster.querySelector('.agk-gespraeche').hidden = true; knopfZeigen(); }
// Neues Gespräch: Modell und Denkstufe wie das laufende, Konto und Rechte aus der Vorgabe (Assets › Einstellungen),
// die Rechte zuerst aus der letzten Wahl (gemerkt)
const neueGespraeche = new WeakMap();
function neu() {
  const alt = entwurf, erster = !gid;
  if (neueGespraeche.has(alt)) return neueGespraeche.get(alt);
  const anlegen = post('neu', { ...gemerkt(), modell, denken }).then((r) => {
    if (!r.id) throw new Error(r.fehler ?? 'Kein Gespräch.');
    if (entwurf === alt) {
      gespraechSetzen(r.id, erster); verbinden(gid); fenster.hidden = false; chips(); eingabe.focus();
    } else if (erster) {
      if (entwuerfe.get(null) === alt) entwuerfe.delete(null);
      entwuerfe.set(r.id, alt);
    }
    return r.id;
  }).catch((e) => { if (entwurf === alt) { alt.text = eingabe.value; alt.fehler = e.message; entwurfZeigen(); } return null; })
    .finally(() => neueGespraeche.delete(alt));
  neueGespraeche.set(alt, anlegen);
  return anlegen;
}
async function gespraecheZeigen() {
  const box = fenster.querySelector('.agk-gespraeche');
  if (!box.hidden) { box.hidden = true; return; }
  const d = await api('/api/app/agent');
  if (d.erkenntnisse) { offenZahl = Number(d.erkenntnisse.offen) || 0; punktZeigen(); }
  const wann = (z) => new Date(z).toLocaleString('de-AT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  box.innerHTML = d.gespraeche?.length ? d.gespraeche.map((g) => `<div class="agk-g${g.id === gid ? ' on' : ''}"><button type="button" data-g="${esc(g.id)}"><b>${esc(g.titel)}</b><small>${wann(g.zeit)}${g.status === 'wartet' ? ' · wartet auf dich' : ''}</small></button><button type="button" class="agk-weg" data-weg="${esc(g.id)}" title="In den Papierkorb">${sym('trash-2')}</button></div>`).join('') : '<p class="agk-leer">Noch keine Gespräche.</p>';
  box.hidden = false;
  box.onclick = async (ev) => {
    const w = ev.target.closest('[data-weg]');
    if (w) { gespraechWeg(w.dataset.weg, d.gespraeche?.find((g) => g.id === w.dataset.weg)?.titel); return; }
    const b = ev.target.closest('[data-g]'); if (!b) return;
    gespraechSetzen(b.dataset.g); box.hidden = true; verbinden(gid);
  };
}
// Gespräch in den Papierkorb: Blatt statt confirm. Der Server legt den Verlauf und seine
// Anhänge in den Papierkorb (werkzeuge/agent.mjs, „entfernen“). Klappt es nicht, bleibt das Blatt offen und sagt, warum.
function gespraechWeg(id, titel) {
  blattAuf({ titel: titel ? `„${titel}“ in den Papierkorb?` : 'Gespräch in den Papierkorb?', knopf: 'In den Papierkorb',
    text: 'Der Verlauf und seine Anhänge kommen in den Papierkorb. Von dort lässt sich beides zurückholen.',
    tun: async () => {
      const r = await post(`${id}/entfernen`).catch(() => ({ fehler: 'Die Engine antwortet nicht.' }));
      if (r.fehler) throw new Error(`Nicht in den Papierkorb gelegt: ${r.fehler}`);
      if (id === gid) { gespraechSetzen(null); quelle?.close(); quelle = null; verlauf.innerHTML = ''; }
      fenster.querySelector('.agk-gespraeche').hidden = true; gespraecheZeigen();
    } });
}

// ── Verlauf ──
// Live-Strom beim Verlassen der Seite schließen: Sonst hält Chrome ihn nach jedem Neuladen offen, nach wenigen Aufrufen sind alle 6 Verbindungen
// je Adresse belegt und jede Anfrage wartet rund 60 s (Test in tests/notizen-oberflaeche.test.mjs)
addEventListener('pagehide', () => { quelle?.close(); });
function verbinden(id) {
  menueZu(); quelle?.close(); verlauf.innerHTML = ''; stueck = null; stueckText = ''; geladen = null;
  const q = quelle = new EventSource(`/api/app/agent/${id}/live`);
  q.onmessage = (m) => { let e; try { e = JSON.parse(m.data); } catch { return; } if (e.typ === 'anfang') geladen = id; ereignis(e); };
  q.onerror = () => { if (q === quelle && q.readyState === EventSource.CLOSED) ersetzen(id); };   // geschlossen statt neu verbunden: Server kennt das Gespräch nicht
}
// Leere Gespräche hält der Server nur im Speicher. Kennt er das offene nicht mehr, etwa nach einem Neustart, und steht darin
// wie bei „Neues Gespräch“ (Konto und Rechte aus der Vorgabe). Ein Gespräch mit Nachrichten bleibt, wie es ist.
let geladen = null, ersatz = null;   // geladen: das Gespräch, dessen „anfang“ angekommen ist
const ersetztDurch = new Map();   // altes Gespräch → das neue, das es ersetzt hat (für eine Nachricht, die beim Ersetzen noch unterwegs war)
function ersetzen(alt) {
  if (alt !== gid || verlauf.querySelector('.agk-ich')) return Promise.resolve(false);
  ersatz ??= post('neu', { modell, denken, ...(geladen === alt ? { modus, konto, plan } : gemerkt()) })
    .then((r) => { if (!r.id || gid !== alt) return false; ersetztDurch.set(alt, r.id); gespraechSetzen(r.id, true); verbinden(gid); return true; })
    .catch(() => false).finally(() => { ersatz = null; });
  return ersatz;
}
const unten = () => { const nah = verlauf.scrollHeight - verlauf.scrollTop - verlauf.clientHeight < 80; return () => { if (nah) verlauf.scrollTop = verlauf.scrollHeight; }; };
function dazu(html) { const fertig = unten(); verlauf.insertAdjacentHTML('beforeend', html); fertig(); }
// Frage mit Auswahl: je Frage Kopf, Frage und die Optionen untereinander mit Beschreibung.
// Eine Option antippen (bei „mehrere möglich“ mehrere), dazu ein Feld für eine eigene Antwort. „Antworten“ geht erst, wenn etwas gewählt oder
// geschrieben ist; die Wahl kommt bei Claude Code als answers an (werkzeuge/agent.mjs, auswahlAntwort), „Ablehnen“ wie bei jeder Karte.
// Ein Klick (A3): Bei genau einer Frage ohne „mehrere möglich“ antwortet das Antippen einer Option sofort; „Antworten“ bleibt für
// die eigene Antwort im Feld (oder Enter).
const auswahlHtml = (f, fragen) => `<div class="agk-frage vl-ag-f" data-frage="${esc(f.frage)}" data-auswahl="1"${fragen.length === 1 && !fragen[0].mehrere ? ' data-ein-klick="1"' : ''}>${fragen.map((q, i) => `${i ? '<div class="vl-ag-f-trenn"></div>' : ''}
  <div class="vl-ag-f-q" data-text="${esc(q.frage)}" data-mehrere="${q.mehrere ? '1' : ''}">${q.kopf ? `<span class="vl-ag-f-kopf">${esc(q.kopf)}</span>` : ''}
    <div class="vl-ag-f-frage">${esc(q.frage)}${q.mehrere ? ' <small>(mehrere möglich)</small>' : ''}</div>
    <div class="vl-ag-f-liste">${(q.optionen ?? []).map((o) => `<button class="vl-ag-f-opt${q.mehrere ? ' mehr' : ''}" type="button" data-wahl data-label="${esc(o.label)}" aria-pressed="false"><i></i><span><b>${esc(o.label)}</b>${o.text ? `<small>${esc(o.text)}</small>` : ''}</span></button>`).join('')}</div></div>`).join('')}
  <input class="vl-ag-f-text" type="text" maxlength="4000" placeholder="Oder selbst antworten …" aria-label="Eigene Antwort">
  <div class="agk-knoepfe"><button class="kn" type="button" data-antwort="nein">Ablehnen</button><button class="kn haupt" type="button" data-antwort="ja" disabled>Antworten</button></div></div>`;
const auswahlBereit = (k) => { const b = k.querySelector('[data-antwort="ja"]'); if (b) b.disabled = !k.querySelector('[data-wahl].on') && !k.querySelector('.vl-ag-f-text')?.value.trim(); };
function auswahlVon(k) {
  const antworten = {};
  for (const q of k.querySelectorAll('.vl-ag-f-q')) { const l = [...q.querySelectorAll('[data-wahl].on')].map((x) => x.dataset.label); if (l.length) antworten[q.dataset.text] = q.dataset.mehrere ? l : l[0]; }
  const text = k.querySelector('.vl-ag-f-text')?.value.trim() ?? '';
  return { antworten, ...(text ? { text } : {}) };
}
const frageHtml = (f) => {
  const v = f.vorschau ?? {};
  const inhalt = v.alt !== undefined ? `<pre class="agk-diff">${v.alt.split('\n').map((z) => `<span class="weg">− ${esc(z)}</span>`).join('\n')}\n${v.neu.split('\n').map((z) => `<span class="neu">+ ${esc(z)}</span>`).join('\n')}</pre>`
    : v.neu !== undefined ? `<pre class="agk-diff">${v.neu.split('\n').map((z) => `<span class="neu">+ ${esc(z)}</span>`).join('\n')}</pre>` : v.befehl ? `<pre class="agk-diff">${esc(v.befehl)}</pre>` : v.roh ? `<pre class="agk-diff">${esc(v.roh)}</pre>` : '';
  if (f.name === 'AskUserQuestion' && Array.isArray(v.auswahl) && v.auswahl.length) return auswahlHtml(f, v.auswahl);
  if (f.name === 'ExitPlanMode') return `<div class="agk-frage vl-ag-planfrage" data-frage="${esc(f.frage)}"><b>Plan annehmen?</b><div class="agk-was">Erst nach deinem OK ändert der Agent etwas.</div><div class="vl-ag-plan nblatt-ansicht">${textHtml(v.plan ?? '')}</div>
    <div class="agk-knoepfe"><button class="kn" type="button" data-antwort="nein">Ablehnen</button><button class="kn haupt" type="button" data-antwort="ja">Plan annehmen</button></div></div>`;
  // Was „Immer“ freigäbe (bei Bash nur der Befehlsanfang) oder warum es hier nicht geht (Löschen, Überschreiben, Heikles); ältere Karten ohne Angabe wie früher
  const immerWas = f.immer ? `<div class="vl-ag-immer-was">„Immer“ gibt frei: ${f.immer.map((k) => `<code>${esc(k)}</code>`).join(' · ')}</div>` : f.ohneImmer ? `<div class="vl-ag-immer-was">„Immer“ geht hier nicht: ${esc(f.ohneImmer)}</div>` : '';
  const immerKnopf = f.ohneImmer ? '' : `<button class="kn" type="button" data-antwort="immer" title="${f.immer ? `${f.name === 'Bash' ? `Befehle, die mit ${f.immer.map((k) => `„${esc(k)}“`).join(' und ')} beginnen,` : `${esc(f.name)}`} fragen in diesem Gespräch nicht mehr` : `Dieses Werkzeug (${esc(f.name)}) fragt in diesem Gespräch nicht mehr`}">Immer in diesem Gespräch</button>`;
  // Bei Bash steht der ganze Befehl darunter: statt des gekürzten Satzes die Beschreibung des Agenten, ohne sie nichts doppelt
  const was = f.name === 'Bash' && v.befehl ? (v.beschreibung ? `<div class="agk-was vl-ag-zweck">${esc(v.beschreibung)}</div>` : '') : `<div class="agk-was">${esc(f.satz)}</div>`;
  return `<div class="agk-frage" data-frage="${esc(f.frage)}"><b>${f.name === 'Bash' ? 'Darf ich das ausführen?' : 'Darf ich das ändern?'}</b>${was}${inhalt}${immerWas}
    <div class="agk-knoepfe"><button class="kn" type="button" data-antwort="nein">Ablehnen</button>${immerKnopf}<button class="kn haupt" type="button" data-antwort="ja">Erlauben</button></div></div>`;
};
function ereignis(e) {
  switch (e.typ) {
    case 'anfang':
      verlauf.innerHTML = ''; modus = e.modus; modell = e.modell ?? 'sonnet'; denken = e.denken ?? ''; motorInfo = e.motor ?? null;
      konto = e.konto ?? konto; plan = !!e.plan; immerL = e.immer ?? [];   //
      if (!bekannt(modell) && gid && (motorVon(modell) === 'codex' ? !motoren.codex || codexEcht : claudeEcht || !motoren.claude)) { const neuM = (motorVon(modell) === 'codex' && motoren.codex) || !motoren.claude ? standardCodex() : standardClaude(); modell = neuM; denken = ''; post(`${gid}/modell`, { modell: neuM }).catch(() => {}); }   // gespeichertes Modell gibt es nicht mehr: sauber auf Standard
      fenster.querySelector('.agk-titel').textContent = e.titel === 'Neues Gespräch' ? 'Agent' : e.titel;
      for (const x of e.verlauf) if (x.typ !== 'status') ereignis(x);
      for (const f of e.offen ?? []) ereignis({ typ: 'frage', ...f });
      if (e.laufend) ereignis({ typ: 'stueck', text: e.laufend });
      if (!e.verlauf.length) dazu(`<p class="agk-leer">${esc(leerText || 'Frag etwas oder gib eine Aufgabe. Unten stellst du ein, ob der Agent vor Änderungen fragt oder selbst arbeitet.')}</p>${vorschlaegeHtml()}`);
      zustand = e.status; if (zustand !== 'denkt' && zustand !== 'wartet') lenkungRuhig(); chips(); knopfZeigen(); verlauf.scrollTop = verlauf.scrollHeight; return;
    case 'ich': {
      verlauf.querySelector('.agk-leer')?.remove(); verlauf.querySelector('.vl-ag-vorschlaege')?.remove();
      const nach = e.rueckfrage ? '<small class="agk-nach">statt Erlauben, geht sofort an den Agenten</small>' : e.nachgeschoben ? `<div class="agk-lenkung"><span class="w">⏳ wartet auf den laufenden Schritt · <span class="s">${lenkungSek(e.zeit)}</span></span><button type="button" class="agk-jetzt" title="Bricht den laufenden Schritt ab, damit die Nachricht gleich ankommt">Jetzt lenken</button></div>` : '';
      dazu(anhangVerlauf(e.anhaenge) + (e.text || nach ? `<div class="agk-ich"${e.nachgeschoben ? ` data-lenkung="wartet" data-seit="${Number(e.zeit) || Date.now()}"` : ''}>${esc(e.text)}${nach}</div>` : ''));   // Anhänge über der Blase
      if (fenster.querySelector('.agk-titel').textContent === 'Agent') fenster.querySelector('.agk-titel').textContent = (e.text || e.anhaenge?.[0]?.name || 'Agent').slice(0, 60);
      return;
    }
    // Denken (Entwurf A): eine leise Zeile „✦ Denkt nach …“, danach „✦ 4 s nachgedacht ›“, aufklappbar; ohne Text (Claude Code ohne
    // Zusammenfassung) nur die Dauer
    case 'gedanke-start': if (!verlauf.querySelector('.agk-gedanke.live')) dazu('<div class="agk-gedanke live"><span class="z">✦</span><span class="t">Denkt nach …</span></div>'); return;
    case 'gedanke-stueck': return;
    case 'gedanke': {
      const sek = Math.max(1, Math.round((Number(e.ms) || 0) / 1000)), t = String(e.text ?? '').trim();
      const html = `<div class="agk-gedanke"${t ? ' data-auf="0"' : ''}><span class="z">✦</span><span class="t">${sek} s nachgedacht</span>${t ? '<span class="pfeil">›</span>' : ''}</div>${t ? `<div class="agk-gedanke-text" hidden>${esc(t)}</div>` : ''}`;
      const live = verlauf.querySelector('.agk-gedanke.live'); if (live) live.outerHTML = html; else dazu(html); return;
    }
    case 'angekommen': {
      const b = verlauf.querySelector('.agk-ich[data-lenkung="wartet"]'); if (!b) return;
      b.dataset.lenkung = 'da'; b.querySelector('.agk-lenkung').innerHTML = `<span class="w">✓ angekommen${e.ms != null ? ` nach ${Math.max(1, Math.round(e.ms / 1000))} s` : ''}</span>`; return;
    }
    case 'stueck': { const fertig = unten(); if (!stueck) { verlauf.insertAdjacentHTML('beforeend', '<div class="agk-er agk-laeuft"></div>'); stueck = verlauf.lastElementChild; stueckText = ''; } stueckText += e.text; stueck.textContent = stueckText; fertig(); return; }
    case 'text': { const html = `<div class="agk-er nblatt-ansicht">${textHtml(e.text)}</div>`; if (stueck) { stueck.outerHTML = html; stueck = null; } else dazu(html); return; }
    case 'werkzeug': dazu(`<div class="agk-schritt" data-w="${esc(e.id)}"><span class="z">…</span><span>${esc(e.satz)}</span></div>`); return;
    case 'werkzeug-ende': { const s = verlauf.querySelector(`[data-w="${CSS.escape(e.id)}"] .z`); if (s && s.textContent !== '↩') { s.textContent = e.ok ? '✓' : '✗'; s.className = e.ok ? 'z ok' : 'z nein'; } return; }   // ↩ zurückgestellt bleibt
    case 'frage': if (!verlauf.querySelector(`[data-frage="${CSS.escape(e.frage)}"]`)) dazu(frageHtml(e)); return;
    case 'entschieden': {   // die Entscheidung kommt in die Schrittzeile des Werkzeugs, die Karte geht weg
      verlauf.querySelector(`[data-frage="${CSS.escape(e.frage)}"]`)?.remove();
      const wort = e.antwort ? 'du hast geantwortet: ' : e.erlaubt ? (e.immer ? `erlaubt, ab jetzt ohne Frage${e.schluessel ? ` (${e.schluessel.join(' · ')})` : ''}: ` : e.ohneImmer ? `erlaubt, nur dieses Mal (${e.ohneImmer}): ` : 'erlaubt: ') : e.zurueck ? 'zurückgestellt, du hast nachgefragt: ' : 'abgelehnt: ';
      const was = e.antwort || e.satz;   // Frage mit Auswahl: „du hast geantwortet: Download: nur die erste“
      const s = [...verlauf.querySelectorAll('.agk-schritt[data-w]')].reverse().find((x) => x.querySelector('.z').textContent === '…' && x.lastChild.textContent === e.satz);
      const zeichen = e.erlaubt ? '✓' : e.zurueck ? '↩' : '✗', art = e.erlaubt ? 'z ok' : e.zurueck ? 'z' : 'z nein';
      if (s) { s.lastChild.textContent = wort + was; if (!e.erlaubt) { s.querySelector('.z').textContent = zeichen; s.querySelector('.z').className = art; } }
      else dazu(`<div class="agk-schritt"><span class="${art}">${zeichen}</span>${esc(wort + was)}</div>`);
      return;
    }
    case 'frage-weg': verlauf.querySelector(`[data-frage="${CSS.escape(e.frage)}"]`)?.remove(); return;
    case 'status': zustand = e.status === 'gestoppt' ? 'frei' : e.status; if (zustand !== 'denkt' && stueck && !stueckText) { stueck.remove(); stueck = null; } if (zustand === 'frei') lenkungRuhig(); chips(); knopfZeigen(); return;
    case 'modus': modus = e.modus; chips(); return;
    case 'konto': konto = e.konto; chips(); return;   // Konto, Planen, Freigaben, Marke im Verlauf
    case 'plan': plan = !!e.plan; chips(); return;
    case 'immer': immerL = e.immer ?? []; chips(); return;
    case 'wechsel': wechselZeigen(e); return;
    case 'modell': modell = e.modell; motorInfo = null; chips(); return;
    case 'motor': motorInfo = e; chips(); return;
    case 'denken': denken = e.denken ?? ''; if (motorInfo?.motor === 'codex') motorInfo = { ...motorInfo, denken: denken || motorInfo.vorgabe };   /* Standard heißt Codex' eigene Vorgabe */ chips(); return;
    // App-Werkzeuge (A3): Werkzeug in der offenen App ausführen (nur live, nie aus dem Verlauf), App-Teil als Karte im Chat
    case 'aktion': { const ziel = gid; if (e.nr) import('./app-werkzeuge.js').then((m) => m.ausfuehren(e.name, e.args ?? {})).catch((x) => ({ ok: false, fehler: String(x?.message ?? x) })).then((ergebnis) => post(`${ziel}/aktion-ergebnis`, { nr: e.nr, ergebnis })).catch(() => {}); return; }
    case 'karte': {
      const fertig = unten(); verlauf.insertAdjacentHTML('beforeend', '<div class="agk-karte"></div>'); const el = verlauf.lastElementChild;
      import('./app-werkzeuge.js').then(async (m) => { const html = await m.karteHtml(e.art, e.daten); if (html) { el.innerHTML = html; fertig(); } else el.remove(); }).catch(() => el.remove());
      return;
    }
    case 'fehler': dazu(`<div class="agk-fehler">${esc(e.text)}</div>`); return;
    case 'hinweis': dazu(`<div class="agk-hinweis">${esc(e.text)}</div>`); return;
    default: return;
  }
}
// Lenkung: Wartezeit in der Blase mitzählen; arbeitet der Agent nicht mehr, gibt es nichts abzubrechen (Knopf weg, Denk-Zeile ohne Ende weg)
const lenkungSek = (seit) => `${Math.max(0, Math.round((Date.now() - (Number(seit) || Date.now())) / 1000))} s`;
function lenkungZeit() { if (!verlauf) return; for (const b of verlauf.querySelectorAll('.agk-ich[data-lenkung="wartet"]')) { const x = b.querySelector('.s'); if (x) x.textContent = lenkungSek(b.dataset.seit); } }
function lenkungRuhig() {
  for (const b of verlauf.querySelectorAll('.agk-ich[data-lenkung="wartet"]')) { b.dataset.lenkung = 'ruhig'; b.querySelector('.agk-lenkung')?.remove(); }
  verlauf.querySelector('.agk-gedanke.live')?.remove();
}
async function antwortKlick(ev) {
  const w = ev.target.closest('[data-wahl]');
  if (w && !w.disabled) {   // Option der Karte mit Auswahl: eine je Frage, bei „mehrere möglich“ an und aus
    const q = w.closest('.vl-ag-f-q'), an = q.dataset.mehrere ? !w.classList.contains('on') : true;
    if (!q.dataset.mehrere) for (const x of q.querySelectorAll('[data-wahl]')) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false'); }
    const k = w.closest('[data-frage]');
    w.classList.toggle('on', an); w.setAttribute('aria-pressed', String(an)); auswahlBereit(k);
    if (k.dataset.einKlick) k.querySelector('[data-antwort="ja"]')?.click();   // eine Frage ohne „mehrere möglich“: Antippen antwortet sofort
    return;
  }
  const b = ev.target.closest('[data-antwort]'); if (!b || b.disabled) return;
  const k = b.closest('[data-frage]'), wahl = k.dataset.auswahl && b.dataset.antwort === 'ja' ? auswahlVon(k) : {};
  k.querySelectorAll('button, input').forEach((x) => (x.disabled = true));
  let r = null;
  try { r = await post(`${gid}/antwort`, { frage: k.dataset.frage, erlauben: b.dataset.antwort !== 'nein', immer: b.dataset.antwort === 'immer', ...wahl }); } catch { r = null; }
  if (!r || r.ok === false || r.fehler) { k.querySelectorAll('button, input').forEach((x) => (x.disabled = false)); if (k.dataset.auswahl) auswahlBereit(k); toast('Die Antwort ist nicht angekommen. Bitte noch einmal tippen.', 4000); }   // sonst bliebe die Karte tot
}
// Text sofort aus dem Feld nehmen: ein zweites ↩ während Foto und Post schickt nichts doppelt, Weitergetipptes bleibt.
// Klappt das Senden nicht, kommt alles zurück ins Feld.
// Nachrichten gehen der Reihe nach hinaus. Vorher ignorierte die Seite Enter, solange die vorige Nachricht noch unterwegs war (Bildschirmfoto, Anhänge,
// Start des Motors): Der Text blieb still im Feld, eine Lenkung kam nie an. Jetzt wartet sie dahinter.
let sendet = false, kette = Promise.resolve();
async function abschicken() {
  const text = eingabe.value.trim(); if (!text && !entwurf.anhaenge.length) return;   // auch während der Agent arbeitet; nur Anhänge geht auch
  const ursprung = entwurf, zielBeimSenden = gid ?? neu();
  const k = kontext(), fotoBeimSenden = bildschirmfoto();
  ursprung.fehler = '';
  const mit = ursprung.anhaenge; ursprung.anhaenge = []; ursprung.text = ''; entwurfZeigen();
  const vorher = kette; let weiter; kette = new Promise((ok) => { weiter = ok; });
  await vorher; sendet = true;
  let r;
  try {
    await Promise.all(mit.map((a) => a.laden));   // Anhang lädt noch hoch: erst fertig werden
    const kaputt = mit.find((a) => !a.ref); if (kaputt) throw new Error(`${kaputt.name}: ${kaputt.fehler ?? 'nicht hochgeladen'}`);
    const ziel = await zielBeimSenden;
    if (!ziel) throw new Error('Kein Gespräch.');
    const foto = await fotoBeimSenden, was = { text, kontext: k, ...(foto ? { bildschirm: foto } : {}), ...(mit.length ? { anhaenge: mit.map((a) => a.ref) } : {}) };
    r = await post(`${ziel}/senden`, was);
    // Leeres Gespräch nach einem Neustart: im neuen weiter. Hat der Live-Strom es schon ersetzt, während die Nachricht unterwegs war, gilt das neue
    //sonst ersetzt es die Antwort, und zwar nur das Gespräch, an das die
    // Nachricht ging. Früher ersetzte sie dann auch das neue noch einmal, ohne die Rechte, wenn dessen „anfang“ noch fehlte
    if (r.fehler === 'Gespräch unbekannt') {
      if (!ersetztDurch.has(ziel)) await ersetzen(ziel);
      const ersatzZiel = ersetztDurch.get(ziel);
      if (ersatzZiel) r = await post(`${ersatzZiel}/senden`, was);
    }
  } catch (e) { r = { fehler: e.message }; } finally { sendet = false; weiter(); }
  if (r.ok) { for (const a of mit) if (a.vorschau) URL.revokeObjectURL(a.vorschau); return; }
  ursprung.fehler = r.fehler ?? 'Nicht gesendet.';
  ursprung.text = [text, ursprung === entwurf ? eingabe.value : ursprung.text].filter(Boolean).join('\n');
  ursprung.anhaenge.unshift(...mit.filter((a) => a.ref));
  if (ursprung === entwurf) entwurfZeigen();
}

// ── Vorschläge als Knöpfe und Anhänge ──
// Vorschläge: feste Liste aus engine.json (agent.vorschlaege) im leeren Chat; Antippen schickt den Text ab, Getipptes bleibt im Feld.
// Anhänge: Bild, PDF, Ton, Video. Jede Datei geht schon beim Auswählen, Hineinziehen oder Einfügen hoch (POST /api/app/agent/anhang, Ablage
// ausgabe/agent/anhaenge/); „Senden“ wartet auf laufende Uploads und schickt die Kennungen mit. Der Server prüft Art und Größe noch einmal.
function vorschlagSenden(text) { if (!text || sendet) return; const alt = eingabe.value; eingabe.value = text; abschicken(); eingabe.value = alt; hoehe(); }
const vorschlaegeHtml = () => (vorschlaege.length ? `<div class="vl-ag-vorschlaege">${vorschlaege.map((v, i) => `<button type="button" class="vl-ag-vor" data-vorschlag="${i}">${sym('sparkles')}<span>${esc(v.text)}</span>${sym('arrow-up-right', 'vl-ag-vor-los')}</button>`).join('')}</div>` : '');
const endungVon = (n) => String(n).match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? '';
const anhangArt = (e) => (/^(png|jpe?g|webp|gif)$/.test(e) ? 'bild' : e === 'pdf' ? 'pdf' : /^(mp3|wav|m4a|aac|ogg|flac)$/.test(e) ? 'ton' : /^(mp4|mov|m4v|webm)$/.test(e) ? 'video' : '');
const groesseText = (b) => (b >= 1048576 ? `${(b / 1048576).toLocaleString('de-AT', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function anhaengeDazu(dateien) {
  if (!anhang) return;
  const besitzer = entwurf;
  for (const f of dateien) {
    const e = endungVon(f.name), art = anhangArt(e);
    if (!art || !anhang.arten.includes(e)) { toast(`${f.name}: nur Bild, PDF, Ton oder Video`, 4000); continue; }
    if (!f.size) { toast(`${f.name} ist leer`, 4000); continue; }
    if (f.size > anhang.mb * 1048576) { toast(`${f.name} ist zu groß: höchstens ${anhang.mb} MB`, 4000); continue; }
    if (entwurf.anhaenge.length >= anhang.je) { toast(`Höchstens ${anhang.je} Anhänge je Nachricht`, 4000); break; }
    const a = { nr: ++anhangNr, name: f.name, art, groesse: f.size, vorschau: art === 'bild' ? URL.createObjectURL(f) : '' };
    a.laden = fetch(`/api/app/agent/anhang?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f })
      .then((r) => r.json().catch(() => ({ fehler: `HTTP ${r.status}` })))
      .then((r) => { if (r.ok && r.ref) a.ref = r.ref; else a.fehler = r.fehler || 'nicht hochgeladen'; }, (err) => { a.fehler = err.message; })
      .finally(() => { a.laden = null; if (a.fehler) {
        const i = besitzer.anhaenge.indexOf(a);
        if (i >= 0) besitzer.anhaenge.splice(i, 1);
        if (a.vorschau) URL.revokeObjectURL(a.vorschau);
        besitzer.fehler = `${a.name}: ${a.fehler}`;
      }
      if (besitzer === entwurf) { besitzer.text = eingabe.value; entwurfZeigen(); } });
    entwurf.anhaenge.push(a);
  }
  anhaengeZeigen();
}
function anhangWeg(nr) { const i = entwurf.anhaenge.findIndex((a) => a.nr === nr); if (i < 0) return; const [a] = entwurf.anhaenge.splice(i, 1); if (a.vorschau) URL.revokeObjectURL(a.vorschau); anhaengeZeigen(); }
const anhangBild = (a) => (a.vorschau ? `<img src="${a.vorschau}" alt="">` : `<span class="vl-ag-anh-i ${a.art}">${a.art === 'pdf' ? 'PDF' : sym(a.art === 'ton' ? 'music' : 'film')}</span>`);
function anhaengeZeigen() {
  const box = fenster.querySelector('.agk-anh'); box.hidden = !entwurf.anhaenge.length;
  box.innerHTML = entwurf.anhaenge.map((a) => `<span class="vl-ag-anh${a.laden ? ' laedt' : ''}" title="${esc(a.name)}">${anhangBild(a)}<span class="vl-ag-anh-t"><b>${esc(a.name)}</b><small>${a.laden ? 'lädt hoch …' : groesseText(a.groesse)}</small></span><button type="button" data-anh-weg="${a.nr}" title="Entfernen">${sym('x')}</button></span>`).join('');
}
const anhangVerlauf = (l) => (Array.isArray(l) && l.length ? `<div class="vl-ag-ich-anh">${l.map((a) => (/^ausgabe\//.test(String(a.pfad)) && medienHtml(esc(a.name), esc(a.pfad), endungVon(a.pfad))) || `<span class="vl-ag-anh-name">${esc(a.name)}</span>`).join('')}</div>` : '');

// Fenster des Chats, statt Verlauf und Eingabe: „‹ Chat“, Umschalter Auswertung | Lernen (mit der Zahl offener Vorschläge), ×; auch angedockt im Bereich
// Agenten, nicht in der Leiste unten. Daten: GET /api/app/agent/auswertung?tage=7|30 und /api/app/agent/erkenntnisse (werkzeuge/auswertung.mjs,
// werkzeuge/erkenntnisse.mjs). Ein Balken zeigt darunter die Gespräche seines Tages; ein Gespräch oder ein Beleg öffnet das Gespräch im Chat. Die
// Kacheln öffnen nichts, darum ohne Pfeil. Den Punkt am Symbol setzt GET /api/app/agent (erkenntnisse.offen), kein eigener Abruf beim Start.
// Klassen vl-ag- in public/vorlage.css, auch für die Kinder: engine.css hat allgemeine Klassen (.zahl, .zeile, .gross, .vor), die sonst griffen.
let seite = null, offenZahl = 0, auswTage = lies('agent-auswertung-tage') === '30' ? 30 : 7, auswDaten = null, auswTag = null, wzAlle = false, lernDaten = null, uebAlle = false, lernUhr = null, seiteNr = 0;
const ZAHL = (n) => Number(n ?? 0).toLocaleString('de-DE');
const KOMMA = (n, stellen = 1) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: stellen });
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MON_KURZ = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const tagDatum = (k) => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d); };
const datumKurz = (ms) => { const d = new Date(ms); return `${d.getDate()}.${d.getMonth() + 1}.`; };
const uhrzeit = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
const mehrzahl = (n, eins, viele) => `${ZAHL(n)} ${n === 1 ? eins : viele}`;
// „14.–20. November“, „28. Oktober – 3. November“, über den Jahreswechsel mit Jahr; kurz: „7.–13. Nov.“
function spanne(a, b, kurz = false) {
  const M = kurz ? MON_KURZ : MONATE;
  if (a.getFullYear() !== b.getFullYear()) return `${a.getDate()}. ${M[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()}. ${M[b.getMonth()]} ${b.getFullYear()}`;
  if (a.getMonth() !== b.getMonth()) return `${a.getDate()}. ${M[a.getMonth()]} – ${b.getDate()}. ${M[b.getMonth()]}`;
  return a.getDate() === b.getDate() ? `${b.getDate()}. ${M[b.getMonth()]}` : `${a.getDate()}.–${b.getDate()}. ${M[b.getMonth()]}`;
}
// Dauer eines Zugs: „850 ms“, „41 s“, „3:12 min“
function dauerText(ms) {
  if (ms == null) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
}
// Werkzeuge mit Namen, wie sie die Schrittzeilen meinen; der Name des Motors steht klein daneben
const WERKZEUG_NAMEN = { Bash: 'Befehle ausführen', Read: 'Dateien lesen', Edit: 'Dateien ändern', MultiEdit: 'Dateien ändern', Write: 'Dateien schreiben', Grep: 'Suchen',
  Glob: 'Dateien suchen', LS: 'Ordner ansehen', WebFetch: 'Webseiten lesen', WebSearch: 'Im Netz suchen', TodoWrite: 'Schritte planen', NotebookEdit: 'Notebook ändern',
  NotebookRead: 'Notebook lesen', AskUserQuestion: 'Frage mit Auswahl', ExitPlanMode: 'Plan vorlegen', ToolSearch: 'Werkzeuge suchen', Task: 'Helfer', Agent: 'Helfer', MCP: 'MCP-Werkzeug' };
function wzName(n) { if (WERKZEUG_NAMEN[n]) return WERKZEUG_NAMEN[n]; const m = /^mcp__(.+?)__(.+)$/.exec(n); return m ? `${m[1] === 'app' ? 'App' : m[1]}: ${m[2].replace(/_/g, ' ')}` : n; }
const ART = { regel: ['Regel', 'scroll-text'], knopf: ['Knopf', 'sparkles'], ablauf: ['Ablauf', 'list-ordered'] };
const artMarke = (a) => `<span class="vl-ag-art vl-ag-art-${esc(a)}">${sym(ART[a]?.[1] ?? 'sparkles')}${esc(ART[a]?.[0] ?? a)}</span>`;
const artSym = (a) => `<span class="vl-ag-q vl-ag-q-${esc(a)}">${sym(ART[a]?.[1] ?? 'sparkles')}</span>`;
const LAEDT = '<p class="vl-ag-leise">Lädt …</p>';

function punktZeigen() {
  const b = fenster?.querySelector('.vl-ag-auswertung'); if (!b) return;
  b.classList.toggle('vl-ag-hat', offenZahl > 0);
  b.title = offenZahl ? `Auswertung und Lernen · ${mehrzahl(offenZahl, 'neuer Vorschlag', 'neue Vorschläge')}` : 'Auswertung und Lernen';
}
function seiteAuf(welche) {
  menueZu(); fenster.querySelector('.agk-gespraeche').hidden = true;
  seite = welche; auswTag = null; fenster.classList.add('vl-ag-seite-auf'); fenster.querySelector('.vl-ag-seite').hidden = false;
  seiteZeichnen(false); seiteLaden();
}
function seiteZu() {
  seite = null; seiteNr++; clearTimeout(lernUhr);
  fenster.classList.remove('vl-ag-seite-auf'); const s = fenster.querySelector('.vl-ag-seite'); s.hidden = true; s.innerHTML = '';
  verlauf.scrollTop = verlauf.scrollHeight;
}
// Laden: Auswertung mit dem Stand des Lernens (Zahl am Umschalter), Lernen allein. Eine ältere Antwort (Umschalten während des Ladens) zählt nicht.
async function seiteLaden() {
  const nr = ++seiteNr, welche = seite;
  clearTimeout(lernUhr);
  try {
    const [a, e] = await Promise.all([welche === 'auswertung' ? api(`/api/app/agent/auswertung?tage=${auswTage}`) : null, api('/api/app/agent/erkenntnisse')]);
    if (nr !== seiteNr) return;
    if (a) { const f = typeof a.fehler === 'string' ? a.fehler : ''; auswDaten = f ? null : a; if (f) toast(f, 4000); }   // Fehlermeldung ist ein Text
    lernStand(e);
  } catch (x) { if (nr === seiteNr) toast(`Nicht geladen: ${x.message}`, 4000); }
  if (nr === seiteNr) seiteZeichnen();
}
async function lernNeu() {
  const nr = seiteNr; let e = null; try { e = await api('/api/app/agent/erkenntnisse'); } catch { /* gleich noch einmal */ }
  if (nr !== seiteNr || !seite) return;
  lernStand(e); seiteZeichnen();
}
// Stand des Lernens merken; läuft ein Lauf, alle 1,5 s nachsehen (Wahl), bis er fertig ist, dann zeigt die Seite das Ergebnis
function lernStand(e) {
  if (!e || typeof e.fehler === 'string') return;
  lernDaten = e; offenZahl = (e.vorschlaege ?? []).filter((v) => v.status === 'offen').length; punktZeigen();
  clearTimeout(lernUhr); if (e.stand?.laeuft && seite) lernUhr = setTimeout(lernNeu, 1500);
}
function seiteZeichnen(bleiben = true) {
  const s = fenster.querySelector('.vl-ag-seite'); if (!seite || !s) return;
  const oben = bleiben ? s.querySelector('.vl-ag-sinhalt')?.scrollTop ?? 0 : 0;
  const inhalt = seite === 'auswertung' ? zeitraumSeg() + (auswDaten?.zeitraum?.tage === auswTage ? auswertungHtml(auswDaten) : LAEDT) : lernDaten ? lernenHtml(lernDaten) : LAEDT;
  s.innerHTML = `${seiteKopf()}<div class="vl-ag-sinhalt"><div class="vl-ag-sblatt">${inhalt}</div></div>`;
  s.querySelector('.vl-ag-sinhalt').scrollTop = oben;
}
const seiteKopf = () => `<div class="agk-kopf vl-ag-skopf"><button class="vl-ag-zurueck${zustand === 'wartet' ? ' vl-ag-wartet' : ''}" type="button" data-zurueck title="Zurück zum Gespräch">${sym('chevron-left')}<span>Chat</span></button>
  <div class="seg vl-ag-kseg" role="tablist">${[['auswertung', 'Auswertung'], ['lernen', 'Lernen']].map(([id, name]) => `<b role="tab" tabindex="0" data-seite="${id}" class="${seite === id ? 'on' : ''}" aria-selected="${seite === id}">${name}${id === 'lernen' && offenZahl ? `<span class="vl-ag-anzahl">${ZAHL(offenZahl)}</span>` : ''}</b>`).join('')}</div>
  <div class="vl-ag-kr"><button class="agk-zu" type="button" data-zu title="Schließen">${sym('x')}</button></div></div>`;
const zeitraumSeg = () => `<div class="seg vl-ag-zeitraum" role="tablist">${[7, 30].map((n) => `<b role="tab" tabindex="0" data-tage="${n}" class="${n === auswTage ? 'on' : ''}" aria-selected="${n === auswTage}">${n} Tage</b>`).join('')}</div>`;

async function seiteKlick(ev) {
  const b = ev.target.closest?.('button, [data-seite], [data-tage]'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.zurueck !== undefined) { seiteZu(); return; }
  if (d.zu !== undefined) { seiteZu(); schliessen(); return; }
  if (d.seite) { if (d.seite !== seite) { seite = d.seite; auswTag = null; seiteZeichnen(false); seiteLaden(); } return; }
  if (d.tage) { const t = Number(d.tage); if (t !== auswTage) { auswTage = t; merke('agent-auswertung-tage', String(t)); auswTag = null; seiteZeichnen(); seiteLaden(); } return; }
  if (d.tag) { auswTag = auswTag === d.tag ? null : d.tag; seiteZeichnen(); return; }
  if (d.gespraech) { gespraechOeffnen(d.gespraech); return; }
  if (d.wzAlle !== undefined) { wzAlle = !wzAlle; seiteZeichnen(); return; }
  if (d.uebAlle !== undefined) { uebAlle = !uebAlle; seiteZeichnen(); return; }
  if (d.lernen !== undefined) { lernenStarten(b); return; }
  if (d.entscheidung && d.id) await entscheidungSenden(b, d.id, d.entscheidung);
}
// Ein Gespräch aus der Auswertung oder einem Beleg im Chat öffnen
function gespraechOeffnen(id) {
  seiteZu();
  if (id !== gid) { gespraechSetzen(id); verbinden(gid); }
  chips(); knopfZeigen();
}
async function lernenStarten(b) {
  b.disabled = true;
  const r = await post('erkenntnisse/lernen').catch((x) => ({ fehler: x.message }));
  if (r.laeuft) {   // gestartet (202) oder lief schon (409): „lernt …“ bis zum Ende, dann neu laden
    if (lernDaten) lernDaten = { ...lernDaten, stand: { ...lernDaten.stand, laeuft: r.laeuft === true ? { seit: Date.now(), gespraeche: r.gespraeche ?? null } : r.laeuft } };
    seiteZeichnen(); clearTimeout(lernUhr); lernUhr = setTimeout(lernNeu, 1500); return;
  }
  toast(r.hinweis ?? r.fehler ?? 'Nicht gestartet.', 4000);
  lernNeu();
}
async function entscheidungSenden(b, id, entscheidung) {
  b.closest('.vl-ag-vk, .vl-ag-ueb')?.querySelectorAll('button').forEach((x) => { x.disabled = true; });
  const r = await post(`erkenntnisse/${encodeURIComponent(id)}`, { entscheidung }).catch((x) => ({ fehler: x.message }));
  if (!r.ok) toast(r.fehler ?? 'Nicht gespeichert.', 4000);
  if (r.vorschlag?.art === 'knopf') vorschlaegeNeu();   // Knöpfe im leeren Chat gleich nachziehen
  await lernNeu();
}
function vorschlaegeNeu() {
  api('/api/app/agent').then((d) => {
    if (!Array.isArray(d.vorschlaege)) return;
    vorschlaege = d.vorschlaege;
    const alt = verlauf.querySelector('.vl-ag-vorschlaege'), leer = verlauf.querySelector('.agk-leer');
    if (alt) alt.outerHTML = vorschlaegeHtml(); else if (leer && !verlauf.querySelector('.agk-ich')) leer.insertAdjacentHTML('afterend', vorschlaegeHtml());
  }).catch(() => {});
}

// ── Auswertung ──
function auswertungHtml(d) {
  const t = d.zeitraum.tage, von = new Date(d.zeitraum.von), bis = new Date(d.zeitraum.bis), davorName = t === 7 ? 'der Woche davor' : `den ${t} Tagen davor`;
  let delta = '';
  if (d.davor?.zuege > 0) {   // Vergleich nur, wenn es im Zeitraum davor Züge gab
    const p = Math.round((d.zuege / d.davor.zuege - 1) * 100);
    delta = `<div class="vl-ag-delta${p < 0 ? ' vl-ag-weniger' : p === 0 ? ' vl-ag-gleich' : ''}">${sym(p === 0 ? 'arrow-right' : 'arrow-up-right')}${p > 0 ? `${ZAHL(p)} % mehr als in ${davorName}` : p < 0 ? `${ZAHL(-p)} % weniger als in ${davorName}` : `so viele wie in ${davorName}`}</div>`;
  }
  const held = `<section class="vl-ag-held"><small>${spanne(von, bis)}</small><div class="vl-ag-hz">${ZAHL(d.zuege)}<span>${d.zuege === 1 ? 'Zug' : 'Züge'}</span></div>
    <div class="vl-ag-held-u">in <b>${mehrzahl(d.gespraeche, 'Gespräch', 'Gesprächen')}</b> · <b>${mehrzahl(d.nachrichten, 'Nachricht', 'Nachrichten')}</b> von dir</div>${delta}</section>`;
  return held + balkenHtml(d) + tagHtml(d) + kachelnHtml(d) + werkzeugeHtml(d) + erklaerungHtml();
}
// Gitterlinien in runden Schritten (1, 2, 5 mal 10er-Potenz), etwa drei unter dem höchsten Balken
function schrittVon(top) { if (!top) return 1; const roh = top / 3, mag = 10 ** Math.floor(Math.log10(roh)), n = roh / mag; return Math.max(1, (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag); }
// Balken je Tag: 7 Tage mit den 7 Tagen davor in Grau, 30 Tage ohne Vergleich. Fehler als roter Teil oben, Ø-Linie über dem Zeitraum.
function balkenHtml(d) {
  const t = d.zeitraum.tage, mit = t === 7 && Array.isArray(d.davor?.jeTag), liste = [...(mit ? d.davor.jeTag.map((x) => ({ ...x, vorw: true })) : []), ...d.jeTag];
  const top = Math.max(0, ...liste.map((x) => Math.max(x.zuege, x.fehler))), stufe = schrittVon(top), skala = Math.max(top * 1.1, 1), H = 116, px = (v) => (v / skala) * H;
  const gitter = (top ? Array.from({ length: Math.floor(top / stufe) }, (_, i) => (i + 1) * stufe) : []).map((v) => `<span class="vl-ag-linie" style="bottom:${px(v).toFixed(1)}px"><span>${ZAHL(v)}</span></span>`).join('');
  const schnitt = d.zuege / t;
  const schnittHtml = d.zuege ? `<span class="vl-ag-schnitt" style="bottom:${px(schnitt).toFixed(1)}px"><span>Ø ${schnitt >= 10 ? ZAHL(Math.round(schnitt)) : KOMMA(schnitt, 1)}</span></span>` : '';
  const saeulen = liste.map((x, i) => {
    const h = px(x.zuege), fh = x.fehler ? Math.max(3, px(x.fehler)) : 0, hoch = Math.max(h, fh), dt = tagDatum(x.tag), an = x.tag === auswTag;
    const name = mit ? WT[dt.getDay()] : (liste.length - 1 - i) % 5 === 0 ? `${dt.getDate()}.` : '';
    return `<button type="button" class="vl-ag-balken${x.vorw ? ' vl-ag-vorw' : ''}${an ? ' vl-ag-an' : ''}" data-tag="${esc(x.tag)}" aria-pressed="${an}" title="${WT_LANG[dt.getDay()]}, ${dt.getDate()}. ${MONATE[dt.getMonth()]}: ${mehrzahl(x.zuege, 'Zug', 'Züge')}${x.fehler ? `, ${ZAHL(x.fehler)} Fehler` : ''}"><span class="vl-ag-platz" style="height:${H}px"><span class="vl-ag-saeule" style="height:${hoch.toFixed(1)}px">${fh ? `<i style="height:${Math.min(fh, hoch).toFixed(1)}px"></i>` : ''}</span></span><span class="vl-ag-wt">${name || '&nbsp;'}</span></button>`;
  }).join('');
  const wochen = mit ? `<div class="vl-ag-wochen"><span>${spanne(new Date(d.davor.von), new Date(d.davor.bis), true)} · ${ZAHL(d.davor.zuege)}</span><span>${spanne(new Date(d.zeitraum.von), new Date(d.zeitraum.bis), true)} · ${ZAHL(d.zuege)}</span></div>`
    : `<div class="vl-ag-wochen vl-ag-eine"><span>${spanne(new Date(d.zeitraum.von), new Date(d.zeitraum.bis), true)} · ${ZAHL(d.zuege)}</span></div>`;
  return `<section class="vl-ag-karte"><div class="vl-ag-dia${mit ? ' vl-ag-mitdavor' : ''}" style="--hoehe:${H}px;--n:${liste.length};--abstand:${mit ? 6 : 3}px">
    <div class="vl-ag-flaeche">${gitter}<span class="vl-ag-linie vl-ag-null" style="bottom:0"></span>${schnittHtml}<div class="vl-ag-saeulen">${saeulen}</div></div>${wochen}</div>
    <div class="vl-ag-unterzeile"><span class="vl-ag-legende"><i class="vl-ag-lb"></i>Züge<i class="vl-ag-lr"></i>davon Fehler${d.zuege ? '<i class="vl-ag-ls"></i>Ø am Tag' : ''}</span></div></section>`;
}
// Gespräche des angetippten Tages; Antippen öffnet das Gespräch im Chat
function tagHtml(d) {
  if (!auswTag) return '';
  const x = [...(d.davor?.jeTag ?? []), ...d.jeTag].find((y) => y.tag === auswTag); if (!x) return '';
  const dt = tagDatum(x.tag);
  const zeilen = x.gespraeche.map((g) => `<button type="button" class="vl-ag-tg" data-gespraech="${esc(g.id)}">${sym('message-square')}<span class="vl-ag-tg-t"><b>${esc(g.titel)}</b><small>${uhrzeit(g.zeit)} · ${mehrzahl(g.zuege, 'Zug', 'Züge')}${g.fehler ? ` · <em>${ZAHL(g.fehler)} Fehler</em>` : ''}</small></span>${sym('chevron-right')}</button>`).join('');
  return `<section class="vl-ag-tagwahl"><div class="vl-ag-h">${WT_LANG[dt.getDay()]}, ${dt.getDate()}. ${MONATE[dt.getMonth()]}<span>${mehrzahl(x.zuege, 'Zug', 'Züge')} · ${ZAHL(x.fehler)} Fehler</span></div>
    ${zeilen ? `<div class="vl-ag-gruppe">${zeilen}</div>` : '<p class="vl-ag-leise">Keine Gespräche an diesem Tag.</p>'}</section>`;
}
function kachelnHtml(d) {
  const r = d.rueckfragen, summe = r.erlaubt + r.abgelehnt, usd = d.verbrauch.usd;
  const usdText = usd === null ? '–' : `${usd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}<em>USD</em>`;
  return `<div class="vl-ag-kacheln">
    <div class="vl-ag-kachel" data-kachel="fehler"><span class="vl-ag-k-kopf">${sym('triangle-alert')}Fehlerquote</span><b>${d.fehlerquote === null ? '–' : `${KOMMA(d.fehlerquote * 100, 1)} %`}</b><small>${d.zuege ? `${ZAHL(d.zuegeMitFehler)} von ${mehrzahl(d.zuege, 'Zug', 'Zügen')} mit Fehler` : 'noch keine Züge'}</small></div>
    <div class="vl-ag-kachel" data-kachel="zeit"><span class="vl-ag-k-kopf">${sym('timer')}Antwortzeit</span><b>${dauerText(d.antwortzeit.median)}</b><small>${d.antwortzeit.werte ? `Median · 90 % bis ${dauerText(d.antwortzeit.p90)}` : 'noch keine Werte'}</small></div>
    <div class="vl-ag-kachel" data-kachel="rueckfragen"><span class="vl-ag-k-kopf">${sym('hand')}Rückfragen</span><b>${ZAHL(r.erlaubt)}<em>erlaubt</em></b><small>${summe ? `<i class="vl-ag-teil"><i style="width:${((r.erlaubt / summe) * 100).toFixed(1)}%"></i></i>` : ''}${ZAHL(r.abgelehnt)} abgelehnt${r.zurueckgestellt ? ` · ${ZAHL(r.zurueckgestellt)} zurückgestellt` : ''}</small></div>
    <div class="vl-ag-kachel" data-kachel="verbrauch" title="${usd === null ? 'Kein Zug mit Kosten im Zeitraum (Codex meldet keine)' : `Aus ${mehrzahl(d.verbrauch.zuege, 'Zug', 'Zügen')} mit Wert${d.verbrauch.ohneWert ? `, ${ZAHL(d.verbrauch.ohneWert)} ohne (Codex meldet keine Kosten)` : ''}`}"><span class="vl-ag-k-kopf">${sym('gauge')}Verbrauch</span><b>${usdText}</b><small>${usd === null ? 'keine Kosten gemeldet' : 'laut Claude Code · im Abo nicht bezahlt'}</small></div>
  </div>`;
}
function werkzeugeHtml(d) {
  const wz = d.werkzeuge ?? [], zeigen = wzAlle ? wz : wz.slice(0, 5), max = wz[0]?.anzahl || 1;
  const kopf = `<div class="vl-ag-h">Werkzeuge${wz.length > 5 && !wzAlle ? '<span>Top 5</span>' : wz.length ? `<span>${ZAHL(wz.length)}</span>` : ''}${wz.length > 5 ? `<button type="button" class="vl-ag-hlink" data-wz-alle>${wzAlle ? 'Weniger anzeigen' : 'Alle anzeigen'}</button>` : ''}</div>`;
  const zeilen = zeigen.map((w) => { const n = wzName(w.name); return `<div class="vl-ag-wz"><span class="vl-ag-wz-n"><b>${esc(n)}</b>${n !== w.name ? `<small>${esc(w.name)}</small>` : ''}</span><span class="vl-ag-wz-z"><b>${ZAHL(w.anzahl)}</b>${w.fehlgeschlagen ? `<small class="vl-ag-rot">${ZAHL(w.fehlgeschlagen)} fehlgeschlagen</small>` : '<small>keine Fehlschläge</small>'}</span><i class="vl-ag-band"><i style="width:${((w.anzahl / max) * 100).toFixed(1)}%"></i></i></div>`; }).join('');
  return `<section>${kopf}${zeilen ? `<div class="vl-ag-gruppe">${zeilen}</div>` : '<p class="vl-ag-leise">Keine Werkzeuge in diesem Zeitraum.</p>'}</section>`;
}
const erklaerungHtml = () => `<section class="vl-ag-erkl"><div class="vl-ag-h">Was gezählt wird</div><dl>
  <dt>Zug</dt><dd>Eine Runde des Agenten: von deiner Nachricht bis zu seiner fertigen Antwort, mit allen Werkzeugen dazwischen.</dd>
  <dt>Fehler</dt><dd>Claude Code oder Codex melden einen Fehler, etwa einen Abbruch oder ein Kontolimit. Abgelehnte oder fehlgeschlagene Werkzeuge stehen bei den Werkzeugen.</dd>
  <dt>Antwortzeit</dt><dd>Dauer eines Zugs, wie der Motor sie meldet. Median: die Hälfte der Züge war schneller.</dd>
  <dt>Verbrauch</dt><dd>Claude Code meldet die laufende Summe eines Gesprächs; gezählt wird je Zug die Differenz. Eine Schätzung von Claude Code, keine Rechnung; im Abo bezahlst du sie nicht. Codex meldet keine Kosten.</dd>
  </dl><p class="vl-ag-leise">Es zählen nur Gespräche mit einer Nachricht von dir. Gezählt wird auf diesem Rechner, aus den gespeicherten Gesprächen.</p></section>`;

// ── Lernen ──
function lernenHtml(d) {
  const st = d.stand ?? {}, l = st.letzterLauf, au = d.automatisch ?? {}, neu = Number(st.neu) || 0;
  const titel = st.laeuft ? `Lernt gerade${st.laeuft.gespraeche ? ` aus ${mehrzahl(st.laeuft.gespraeche, 'Gespräch', 'Gesprächen')}` : ''} …`
    : l ? (l.fehler ? `Letzter Lauf am ${datumKurz(l.start)} um ${uhrzeit(l.start)} ohne Ergebnis` : `Zuletzt gelernt am ${datumKurz(l.ende)} um ${uhrzeit(l.ende)}`) : 'Noch nicht gelernt';
  const unter = st.laeuft ? `seit ${uhrzeit(st.laeuft.seit)} · der Chat bleibt frei` : l ? (l.fehler ? esc(l.fehler) : `aus ${mehrzahl(l.gespraeche, 'Gespräch', 'Gesprächen')} · ${l.vorschlaege ? mehrzahl(l.vorschlaege, 'Vorschlag', 'Vorschläge') : 'nichts Neues'}`)
    : 'Der Agent liest deine Gespräche und schlägt Regeln, Knöpfe und Abläufe vor.';
  let fort;
  if (!au.an) fort = `<small><b>${mehrzahl(neu, 'neues Gespräch', 'neue Gespräche')}</b> · Nur auf Wunsch: Erst „Jetzt lernen“ schickt etwas weg</small>`;
  else {
    const ab = Number(au.ab) || 15, frueh = l ? Number(l.start) + 24 * 3600e3 : 0;
    const wann = neu < ab ? `automatisch ab ${mehrzahl(ab, 'neuem Gespräch', 'neuen Gesprächen')}, höchstens einmal am Tag` : frueh > Date.now() ? `automatisch frühestens am ${datumKurz(frueh)} um ${uhrzeit(frueh)}` : 'lernt automatisch nach dem nächsten fertigen Zug';
    fort = `<i class="vl-ag-band"><i style="width:${Math.min(100, (neu / ab) * 100).toFixed(1)}%"></i></i><small><b>${ZAHL(neu)} von ${ZAHL(ab)}</b> neuen Gesprächen · ${wann}</small>`;
  }
  const knopfTitel = !d.claude ? 'Claude Code ist auf diesem Rechner nicht eingerichtet' : st.laeuft ? 'Ein Lauf läuft gerade' : 'Neue Gespräche jetzt auswerten';
  const stand = `<section class="vl-ag-stand"><div class="vl-ag-stand-o"><span class="vl-ag-q vl-ag-q-blau">${sym('sparkles')}</span><span class="vl-ag-stand-t"><b>${titel}</b><small>${unter}</small></span>
    <button class="kn" type="button" data-lernen${!d.claude || st.laeuft ? ' disabled' : ''} title="${knopfTitel}">${sym('refresh-cw')}${st.laeuft ? 'lernt …' : 'Jetzt lernen'}</button></div>
    <div class="vl-ag-stand-f">${fort}</div>${st.kaputt ? `<small class="vl-ag-rot">${esc(st.hinweis ?? 'Die Ablage ist beschädigt.')}</small>` : ''}</section>`;
  const alle = d.vorschlaege ?? [], offen = alle.filter((v) => v.status === 'offen'), nachEntscheid = (a, b) => (b.entschieden ?? 0) - (a.entschieden ?? 0);
  const ueb = alle.filter((v) => v.status === 'uebernommen').sort(nachEntscheid), verw = alle.filter((v) => v.status === 'verworfen').sort(nachEntscheid);
  const vors = `<section class="vl-ag-vors"><div class="vl-ag-h">Vorschläge aus Gesprächen${offen.length ? `<span>${ZAHL(offen.length)} neu</span>` : ''}</div>
    ${offen.length ? offen.map(vorschlagHtml).join('') : '<p class="vl-ag-leise">Keine offenen Vorschläge.</p>'}</section>`;
  const mehr = ueb.length > 3 || verw.length;
  const uebHtml = `<section><div class="vl-ag-h">Übernommen<span>${ZAHL(ueb.length)}</span>${mehr ? `<button type="button" class="vl-ag-hlink" data-ueb-alle>${uebAlle ? 'Weniger anzeigen' : 'Alle anzeigen'}</button>` : ''}</div>
    ${ueb.length ? `<div class="vl-ag-gruppe">${(uebAlle ? ueb : ueb.slice(0, 3)).map(entschiedenHtml).join('')}</div>` : '<p class="vl-ag-leise">Noch nichts übernommen.</p>'}</section>
    ${uebAlle ? `<section><div class="vl-ag-h">Verworfen<span>${ZAHL(verw.length)}</span></div>${verw.length ? `<div class="vl-ag-gruppe">${verw.map(entschiedenHtml).join('')}</div>` : '<p class="vl-ag-leise">Nichts verworfen.</p>'}</section>` : ''}`;
  const schutz = `<p class="vl-ag-schutz">${sym('lock')}<span>${au.an ? `Automatisch an: Nach ${mehrzahl(Number(au.ab) || 15, 'neuem Gespräch', 'neuen Gesprächen')} geht eine Abschrift der Gespräche an Claude (Sonnet), mit der Anmeldung dieses Chats, auch aus Gesprächen mit Codex.` : 'Automatisch aus: Ohne „Jetzt lernen“ geht nichts weg. Erst der Knopf schickt eine Abschrift neuer Gespräche an Claude (Sonnet), mit der Anmeldung dieses Chats.'} Vorschläge und Übernommenes bleiben auf diesem Rechner und gelten erst nach deiner Freigabe. Geprüfte Erfahrungen aus der Werkbank (Praxis, Rechnung, Fehler) stehen getrennt davon unter Berichte › Erfahrungen.</span></p>`;
  return stand + vors + uebHtml + schutz;
}
const vorschlagText = (v) => (v.art === 'knopf' ? `„${v.text}“` : v.text);
const WIRKUNG = { regel: 'Übernommen gilt die Regel ab dem nächsten neuen Gespräch.', ablauf: 'Übernommen gilt der Ablauf ab dem nächsten neuen Gespräch.', knopf: 'Übernommen steht der Knopf im leeren Chat.' };
function vorschlagHtml(v) {
  const b = v.belege?.[0], weitere = (v.belege?.length ?? 0) - 1;
  const beleg = b ? `<button type="button" class="vl-ag-beleg" data-gespraech="${esc(b.gespraech)}" title="Gespräch öffnen"><span class="vl-ag-beleg-q">„${esc(b.zitat)}“</span><span class="vl-ag-beleg-w">${sym('message-square')}<span>${esc(b.titel)}${b.zeit ? ` · ${datumKurz(b.zeit)}` : ''}${weitere > 0 ? ` · ${ZAHL(weitere)} weitere` : ''}</span>${sym('chevron-right')}</span></button>` : '';
  return `<article class="vl-ag-vk" data-vorschlag-id="${esc(v.id)}"><div class="vl-ag-vk-kopf">${artMarke(v.art)}</div><b class="vl-ag-vk-t">${esc(vorschlagText(v))}</b>
    ${v.grund ? `<p class="vl-ag-vk-g"><span>Grund:</span> ${esc(v.grund)}</p>` : ''}${beleg}
    <div class="agk-knoepfe"><button class="kn" type="button" data-entscheidung="verwerfen" data-id="${esc(v.id)}">Verwerfen</button><button class="kn haupt" type="button" data-entscheidung="uebernehmen" data-id="${esc(v.id)}">Übernehmen</button></div>
    <small class="vl-ag-vk-wirkung">${WIRKUNG[v.art] ?? ''}</small></article>`;
}
const entschiedenHtml = (v) => `<div class="vl-ag-ueb" data-vorschlag-id="${esc(v.id)}">${artSym(v.art)}<span class="vl-ag-ueb-t"><b>${esc(vorschlagText(v))}</b><small>${esc(ART[v.art]?.[0] ?? v.art)} · ${v.status === 'uebernommen' ? 'übernommen' : 'verworfen'}${v.entschieden ? ` am ${datumKurz(v.entschieden)}` : ''}</small></span><button type="button" class="vl-ag-zlink" data-entscheidung="zuruecknehmen" data-id="${esc(v.id)}">Zurücknehmen</button></div>`;

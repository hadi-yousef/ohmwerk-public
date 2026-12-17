// Simulationsleiste unter der Bühne:
//  - Reiter Zeitverlauf (Oszilloskop mit uPlot, Cursor A/B, Trapez-RMS/Mittelwert, Zeitlupe)
//  - Reiter Bode (Betrag dB + Phase ° über log10(f), −3-dB-Grenzfrequenz, Phasenreserve)
//  - Reiter Messungen (vollständige Kennwerte + Vergleich mit eigenen Messwerten)
import { esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import {
  achsStellen,
  dbVonBetrag,
  grenzfrequenzen3dB,
  interpoliereWert,
  minMaxAusduennen,
  phaseEntfalten,
  phasenreserve,
  si,
  zahlText,
  zeitreiheKennwerte,
} from './sim-mathe.js';

const SPUR_FARBEN = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#332288', '#882255'];
const SPUR_MUSTER = [[], [6, 3], [2, 3], [8, 3, 2, 3]];
const GRAU_TOENE = ['#7a7f87', '#8c9199', '#6c7078', '#989ca3'];

const aktionen = new WeakMap();
const instanzen = new WeakMap();

function farbenVomThema() {
  const dunkel = document.documentElement.classList.contains('dunkel') || !!globalThis.matchMedia?.('(prefers-color-scheme: dark)')?.matches;
  const st = getComputedStyle(document.documentElement);
  const lesen = (v, fallback) => st.getPropertyValue(v).trim() || fallback;
  return {
    dunkel,
    ink: lesen('--ink', dunkel ? '#f1f5f9' : '#0f172a'),
    ink2: lesen('--ink2', dunkel ? '#94a3b8' : '#475569'),
    gitter: dunkel ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
    achse: dunkel ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.22)',
    cursorA: dunkel ? '#60a5fa' : '#2563eb',
    // Rot, Grün und Orange bleiben Fehler, fertig und offen; Cursor, Spielkopf und −3-dB-Marke neutral
    cursorB: dunkel ? '#c4b5fd' : '#7c3aed',
    spielkopf: lesen('--ink', dunkel ? '#f1f5f9' : '#0f172a'),
    marke3db: lesen('--ink2', dunkel ? '#94a3b8' : '#475569'),
  };
}

// ── Kanäle aus normalisiertem Ergebnis ableiten ───────────────────────────────────────────────────────────────────────────────────
export function verfuegbareKanaele(sim, aufbau = null) {
  if (!sim) return [];
  const kanaele = [];
  const art = sim.art;
  const bezugId = sim.bezug?.netz;

  if (art === 'tran' || art === 'dc') {
    for (const n of sim.netzeMeta ?? []) {
      const kurve = sim.netzeReihen?.[n.id];
      if (!Array.isArray(kurve) || !kurve.length) continue;
      if (n.id === bezugId) continue;
      kanaele.push({
        key: `U:${n.id}`,
        groesse: 'U',
        id: n.id,
        label: `U(${n.id})`,
        zusatz: n.name && n.name !== n.id ? n.name : '',
        einheit: 'V',
        kurve,
      });
    }
    for (const [id, kurve] of Object.entries(sim.stroemeReihen ?? {})) {
      if (!Array.isArray(kurve) || !kurve.length) continue;
      kanaele.push({
        key: `I:${id}`,
        groesse: 'I',
        id,
        label: `I(${id})`,
        zusatz: '',
        einheit: 'A',
        kurve,
      });
    }
    for (const [id, kurve] of Object.entries(sim.leistungReihen ?? {})) {
      if (!Array.isArray(kurve) || !kurve.length) continue;
      kanaele.push({
        key: `P:${id}`,
        groesse: 'P',
        id,
        label: `P(${id})`,
        zusatz: '',
        einheit: 'W',
        kurve,
      });
    }
  } else if (art === 'ac') {
    for (const n of sim.netzeMeta ?? []) {
      const ac = sim.netzeAc?.[n.id];
      if (!ac || !Array.isArray(ac.betrag) || !ac.betrag.length) continue;
      if (n.id === bezugId) continue;
      kanaele.push({
        key: `U:${n.id}`,
        groesse: 'U',
        id: n.id,
        label: `U(${n.id})`,
        zusatz: n.name && n.name !== n.id ? n.name : '',
        einheit: 'V',
        ac,
      });
    }
    for (const [id, ac] of Object.entries(sim.stroemeAc ?? {})) {
      if (!ac || !Array.isArray(ac.betrag) || !ac.betrag.length) continue;
      kanaele.push({
        key: `I:${id}`,
        groesse: 'I',
        id,
        label: `I(${id})`,
        zusatz: '',
        einheit: 'A',
        ac,
      });
    }
  } else if (art === 'op') {
    for (const n of sim.netzeMeta ?? []) {
      if (!Number.isFinite(n.spannung)) continue;
      kanaele.push({
        key: `U:${n.id}`,
        groesse: 'U',
        id: n.id,
        label: `U(${n.id})`,
        zusatz: n.name && n.name !== n.id ? n.name : '',
        einheit: 'V',
        wert: n.spannung,
      });
    }
    for (const b of sim.bauteile ?? []) {
      const i = b.groessen?.find((q) => q.name === 'I')?.wert;
      if (Number.isFinite(i)) {
        kanaele.push({ key: `I:${b.id}`, groesse: 'I', id: b.id, label: `I(${b.id})`, zusatz: b.modell ?? '', einheit: 'A', wert: i });
      }
      const p = b.groessen?.find((q) => q.name === 'P')?.wert;
      if (Number.isFinite(p)) {
        kanaele.push({ key: `P:${b.id}`, groesse: 'P', id: b.id, label: `P(${b.id})`, zusatz: '', einheit: 'W', wert: p });
      }
    }
  }

  // Fallback auf nicht-Bezug falls bezug selbst der einzige Knoten war
  if (!kanaele.length && bezugId && sim.netzeReihen?.[bezugId]) {
    const n = sim.netzeMeta.find((x) => x.id === bezugId) ?? { id: bezugId, name: bezugId };
    kanaele.push({ key: `U:${n.id}`, groesse: 'U', id: n.id, label: `U(${n.id})`, zusatz: n.name, einheit: 'V', kurve: sim.netzeReihen[n.id] });
  }
  void aufbau;
  return kanaele;
}

export function standardKanaele(verfuegbar) {
  if (!verfuegbar.length) return [];
  const span = (k) => Array.isArray(k.kurve) && k.kurve.length > 1 ? Math.max(...k.kurve) - Math.min(...k.kurve) : 0;
  const uAlle = verfuegbar.filter((k) => k.groesse === 'U');
  const uSorted = [...uAlle].sort((a, b) => (span(b) > 1e-4) - (span(a) > 1e-4));
  const u = uSorted.slice(0, 2);
  const i = verfuegbareTopStroeme(verfuegbar).slice(0, 1);
  return [...u, ...i].map((k) => k.key);
}

export function standardBodeKanal(verfuegbar) {
  const mitAc = verfuegbar.filter((k) => k.ac && Array.isArray(k.ac.betrag) && k.ac.betrag.length > 1);
  if (!mitAc.length) return verfuegbar[0]?.key ?? null;
  const span = (k) => {
    const db = dbVonBetrag(k.ac.betrag).filter((v) => v !== null && Number.isFinite(v));
    if (db.length < 2) return 0;
    return Math.max(...db) - Math.min(...db);
  };
  const spannung = mitAc.filter((k) => k.groesse === 'U');
  const pool = spannung.length ? spannung : mitAc;
  let beste = pool[0], besteSpan = span(pool[0]);
  for (const k of pool.slice(1)) {
    const s = span(k);
    if (s > besteSpan + 0.1) { beste = k; besteSpan = s; }
  }
  return beste?.key ?? mitAc[0].key;
}

function verfuegbareTopStroeme(verfuegbar) {
  const is = verfuegbar.filter((k) => k.groesse === 'I');
  const mitWert = is.filter((k) => Array.isArray(k.kurve) && k.kurve.some((v) => Math.abs(v) > 1e-6));
  return mitWert.length ? mitWert : is;
}

function fehlerTypErkennen(sim, aufbau = null, analyseArt = 'tran') {
  if (!sim) {
    const hatQuelle = (aufbau?.bauteile ?? []).some((b) => b.modell === 'spannungsquelle' || b.modell === 'stromquelle');
    if (aufbau && !hatQuelle) {
      return {
        art: 'keine_quelle',
        icon: 'plug-zap',
        klasse: 'hinweis',
        titel: 'Keine Quelle im Aufbau',
        text: 'Ohne Spannungs- oder Stromquelle treibt nichts den Stromkreis.',
      };
    }
    return {
      art: 'leer',
      icon: 'activity',
      klasse: 'hinweis',
      titel: 'Noch keine Simulation',
      text: 'Warte auf die erste Berechnung oder starte rechts unter „Neu simulieren“.',
    };
  }
  if (sim.zustand === 'nicht_konvergiert') {
    const ort = Number.isFinite(sim.zeitpunkt) ? ` bei t = ${si(sim.zeitpunkt, 's')}` : '';
    return {
      art: 'nicht_konvergiert',
      icon: 'circle-x',
      klasse: 'fehler',
      titel: `Nicht konvergiert${ort}`,
      text: sim.grund || 'Das Gleichungssystem fand keinen stabilen Zeitschritt.',
    };
  }
  if (sim.zustand === 'keine_quelle') {
    const acText = (sim.analyse?.art ?? analyseArt) === 'ac' || /erregung|ac/i.test(sim.grund ?? '');
    return {
      art: acText ? 'ac_ohne_erregung' : 'keine_quelle',
      icon: acText ? 'waves' : 'plug-zap',
      klasse: 'offen',
      titel: acText ? 'Wechselstrom ohne Erregung' : 'Keine Quelle im Aufbau',
      text: sim.grund || (acText ? 'Wähle rechts eine Quelle mit AC-Signal (z. B. 1 V / 0°).' : 'Alle Spannungen und Ströme sind 0.'),
    };
  }
  if (sim.zustand === 'fehler') {
    const warn = (sim.bauteile ?? []).filter((b) => b.zustand === 'nicht_gerechnet');
    return {
      art: warn.length ? 'bauteil_nicht_gerechnet' : 'fehler',
      icon: 'triangle-alert',
      klasse: warn.length ? 'offen' : 'fehler',
      titel: warn.length ? 'Bauteil nicht gerechnet' : 'Simulation abgebrochen',
      text: sim.grund || warn.map((b) => `${b.id}: ${b.grund_modellstufe || 'nicht gerechnet'}`).join(' · ') || 'Siehe Prüfungen im Inspektor.',
    };
  }
  return null;
}

function schrittZusammenfassung(sim, status) {
  if (status === 'rechnet') return `<span class="ow-sim-badge rechnet">${sym('loader-circle', 'dreht')}Simuliere …</span>`;
  if (!sim) return '';
  const dauer = Number.isFinite(sim.dauer_ms) ? `${zahlText(sim.dauer_ms, 3)} ms` : '';
  if (sim.zustand === 'nicht_konvergiert') {
    const ort = Number.isFinite(sim.zeitpunkt) ? ` · t = ${si(sim.zeitpunkt, 's')}` : '';
    return `<span class="ow-sim-badge fehler">${sym('circle-x')}Nicht konvergiert${esc(ort)}</span>`;
  }
  if (sim.zustand === 'keine_quelle' || sim.zustand === 'fehler') {
    const offen = (sim.bauteile ?? []).some((b) => b.zustand === 'nicht_gerechnet');
    const txt = sim.zustand === 'keine_quelle'
      ? (sim.analyse?.art === 'ac' ? 'AC ohne Erregung' : 'Keine Quelle')
      : (offen ? 'Bauteil nicht gerechnet' : 'Fehler');
    return `<span class="ow-sim-badge ${offen || sim.zustand === 'keine_quelle' ? 'offen' : 'fehler'}">${sym('triangle-alert')}${esc(txt)}</span>`;
  }
  const nSchritte = sim.schritte?.angenommen ?? sim.zeit?.length ?? sim.frequenz?.length ?? null;
  const info = [
    nSchritte ? `${nSchritte} Schr.` : (sim.netzeMeta?.length ? `${sim.netzeMeta.length} Netze` : null),
    sim.analyse?.verfahren,
    dauer,
  ].filter(Boolean).join(' · ');
  return `<span class="ow-sim-badge ok">${sym('circle-check')}Gelöst${info ? ` · ${esc(info)}` : ''}</span>`;
}

// ── Hilfen für Cursor & Zeichnung ────────────────────────────────────────────────────────────────────────────────────────────────
// Schrift auf einem farbigen Etikett: dunkel auf hellen Farben (dunkles Aussehen), weiß auf dunklen; relative Leuchtdichte nach WCAG 2.2
function schriftAuf(farbe) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(farbe).trim());
  if (!m) return '#ffffff';
  const kanal = (i) => { const c = parseInt(m[1].slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * kanal(0) + 0.7152 * kanal(2) + 0.0722 * kanal(4);
  return L > 0.179 ? '#1a1426' : '#ffffff';
}
// Achsenmarken: genau lesbar (achsStellen); Marken, die uPlot bei log. Achsen ausblendet (null), bleiben leer statt „–“
const achsText = (s, e) => { const n = achsStellen(s); return s.map((v) => (v === null || v === undefined ? '' : si(v, e, n))); };

function vertikalLinie(ctx, u, xVal, farbe, strich, etikett, unten = false) {
  if (!Number.isFinite(xVal)) return;
  const x = u.valToPos(xVal, 'x', true);
  const { left, top, width, height } = u.bbox;
  if (x < left - 1 || x > left + width + 1) return;
  const dpr = uPlot?.pxRatio || window.devicePixelRatio || 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.strokeStyle = farbe;
  ctx.lineWidth = Math.max(1, Math.round(1.5 * dpr));
  ctx.setLineDash(strich.map((n) => n * dpr));
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, top + height);
  ctx.stroke();
  ctx.setLineDash([]);

  if (etikett) {
    ctx.font = `600 ${Math.round(10 * dpr)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    const padX = 4 * dpr, tw = ctx.measureText(etikett).width;
    const bw = tw + padX * 2, bh = 15 * dpr;
    const bx = Math.max(left + 2, Math.min(left + width - bw - 2, x - bw / 2));
    const by = unten ? top + height - bh - 2 * dpr : top + 2 * dpr;
    ctx.fillStyle = farbe;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = schriftAuf(farbe);
    ctx.textAlign = 'left';   // uPlot hinterlässt beim Zeichnen der Achsen oft 'right' oder 'center'; sonst stand die Schrift links neben dem Etikett
    ctx.textBaseline = 'middle';
    ctx.fillText(etikett, bx + padX, by + bh / 2);
  }
  ctx.restore();
}

function horizontalLinie(ctx, u, yVal, scale, farbe, etikett) {
  if (!Number.isFinite(yVal) || !u.scales?.[scale]) return;
  const y = u.valToPos(yVal, scale, true);
  const { left, top, width, height } = u.bbox;
  if (y < top || y > top + height) return;
  const dpr = uPlot?.pxRatio || window.devicePixelRatio || 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.strokeStyle = farbe;
  ctx.lineWidth = Math.max(1, dpr);
  ctx.setLineDash([4 * dpr, 4 * dpr]);
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(left + width, y);
  ctx.stroke();
  ctx.setLineDash([]);
  if (etikett) {
    ctx.font = `600 ${Math.round(10 * dpr)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = farbe;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(etikett, left + 6 * dpr, Math.max(top + 12 * dpr, y - 2 * dpr));
  }
  ctx.restore();
}

// ── Aufräumen alter uPlot-/Observer-Instanzen ────────────────────────────────────────────────────────────────────────────────────
export function simLeisteAbbauen(mitte) {
  mitte?.style?.removeProperty?.('--ow-sim-hoehe');
  const prev = instanzen.get(mitte);
  if (!prev) return;
  prev.ro?.disconnect();
  prev.plots?.forEach((p) => { try { p.destroy(); } catch {} });
  if (prev.keyEl && prev.keyFn) prev.keyEl.removeEventListener('keydown', prev.keyFn);
  if (prev.windowUp) window.removeEventListener('pointerup', prev.windowUp);
  if (prev.themaMm && prev.themaFn) prev.themaMm.removeEventListener?.('change', prev.themaFn);
  instanzen.delete(mitte);
}

// ── Leichtgewichtiges Update während 60-fps-Zeitlupen-Wiedergabe ─────────────────────────────────────────────────────────────────
export function simLeisteZeitAktualisieren(mitte, st) {
  const inst = instanzen.get(mitte);
  if (!inst || st.blatt !== 'simulation') return;
  const reg = mitte.querySelector('.ow-zeit-regler');
  if (reg && st.sim?.zeit?.length > 1) {
    const t0 = st.sim.zeit[0], t1 = st.sim.zeit.at(-1);
    const pct = t1 > t0 ? ((st.simZeit - t0) / (t1 - t0)) * 1000 : 0;
    reg.value = String(Math.round(Math.max(0, Math.min(1000, pct))));
  }
  const zeitTxt = mitte.querySelector('.ow-zeit-wert');
  if (zeitTxt) zeitTxt.textContent = si(st.simZeit, 's', 3);
  for (const p of inst.plots ?? []) {
    try { p.redraw(false, false); } catch {}
  }
}

// ── Haupt-Render der Simulationsleiste ──────────────────────────────────────────────────────────────────────────────────────────
export function simLeiste(mitte, st, cb = {}) {
  simLeisteAbbauen(mitte);
  mitte.querySelector('.ow-sim-leiste')?.remove();
  if (st.blatt !== 'simulation') return;

  aktionen.set(mitte, cb);
  const rechnet = st.simStatus === 'rechnet';
  const rohSim = st.sim ?? (rechnet ? st.simAlt : null);
  const sim = rechnet && st.simAlt && !st.sim ? st.simAlt : (rechnet && st.sim?.zustand === 'nicht_konvergiert' && st.simAlt ? st.simAlt : rohSim);
  const reiter = st.simReiter || 'zeitverlauf';
  const fehler = (!rechnet || !sim) ? fehlerTypErkennen(sim, st.aufbau, st.simAnalyse?.art) : fehlerTypErkennen(st.sim, st.aufbau, st.simAnalyse?.art);
  const istFatal = !rechnet && fehler && (fehler.art === 'nicht_konvergiert' || fehler.art === 'keine_quelle' || fehler.art === 'ac_ohne_erregung');

  const verfuegbar = (!istFatal && sim) ? verfuegbareKanaele(sim, st.aufbau) : [];
  const gueltigeKeys = new Set(verfuegbar.map((k) => k.key));
  const gewaehltKeys = (st.simKanaele ?? []).filter((k) => gueltigeKeys.has(k));
  const gewaehlt = gewaehltKeys.map((k) => verfuegbar.find((x) => x.key === k)).filter(Boolean);

  // Kopfzeile + Reiter + Werkzeuge bauen
  const wrap = document.createElement('section');
  wrap.className = `ow-sim-leiste${rechnet ? ' rechnet' : ''}`;
  wrap.setAttribute('aria-label', 'Simulationsdarstellung');
  if (Number.isFinite(st.simHoehe)) wrap.style.height = `${st.simHoehe}px`;
  mitte.style.setProperty('--ow-sim-hoehe', `${Number.isFinite(st.simHoehe) ? st.simHoehe : 256}px`);

  const rechtsWerkzeuge = bautWerkzeugeHtml(sim, st, reiter, verfuegbar, gewaehlt, istFatal);
  const warnBauteile = (sim?.bauteile ?? []).filter((b) => b.zustand === 'nicht_gerechnet');

  wrap.innerHTML = `
    <div class="ow-sim-teiler" title="Höhe der Leiste ziehen" role="separator" aria-orientation="horizontal"></div>
    <header class="ow-sim-leiste-kopf">
      <div class="seg ow-sim-reiter" role="tablist" aria-label="Darstellungsreiter">
        <b role="tab" aria-selected="${reiter === 'zeitverlauf'}" data-sim-reiter="zeitverlauf" class="${reiter === 'zeitverlauf' ? 'on' : ''}">${sym('activity')}Zeitverlauf</b>
        <b role="tab" aria-selected="${reiter === 'bode'}" data-sim-reiter="bode" class="${reiter === 'bode' ? 'on' : ''}">${sym('waves')}Bode</b>
        <b role="tab" aria-selected="${reiter === 'messungen'}" data-sim-reiter="messungen" class="${reiter === 'messungen' ? 'on' : ''}">${sym('gauge')}Messungen</b>
      </div>
      <div class="ow-sim-statuszeile">${schrittZusammenfassung(sim, st.simStatus)}</div>
      <div class="ow-sim-werkzeuge">
        ${rechtsWerkzeuge}
        <button class="kn klein ow-sim-schliessen" data-sim-akt="schliessen" title="Simulationsleiste schließen">${sym('x')}</button>
      </div>
    </header>
    ${warnBauteile.length ? `<div class="ow-sim-warnband" role="status">${sym('triangle-alert')}<span><strong>Bauteil nicht gerechnet:</strong> ${warnBauteile.map((b) => `${esc(b.id)} (${esc(b.grund_modellstufe || 'Grund offen')})`).join(' · ')}</span></div>` : ''}
    <div class="ow-sim-inhalt"></div>`;

  mitte.append(wrap);
  const inhalt = wrap.querySelector('.ow-sim-inhalt');

  const metaInst = { plots: [], ro: null, keyEl: wrap, keyFn: null, themaMm: null, themaFn: null };
  instanzen.set(mitte, metaInst);
  metaInst.themaMm = globalThis.matchMedia?.('(prefers-color-scheme: dark)') ?? null;
  metaInst.themaFn = () => { if (mitte.isConnected && st.blatt === 'simulation') simLeiste(mitte, st, cb); };
  metaInst.themaMm?.addEventListener?.('change', metaInst.themaFn);

  // Inhalt je Reiter füllen
  if (istFatal) {
    rendereZustand(inhalt, fehler, st, cb);
  } else if (reiter === 'zeitverlauf') {
    rendereZeitverlauf(inhalt, wrap, metaInst, sim, st, verfuegbar, gewaehlt, rechnet, cb);
  } else if (reiter === 'bode') {
    rendereBode(inhalt, wrap, metaInst, sim, st, verfuegbar, rechnet, cb);
  } else {
    rendereMessungen(inhalt, sim, st, verfuegbar, cb);
  }

  // Ereignisse binden
  bindeEreignisse(mitte, wrap, metaInst, sim, st, verfuegbar, cb);
}

function bautWerkzeugeHtml(sim, st, reiter, verfuegbar, gewaehlt, istFatal) {
  if (istFatal || !sim) return '';
  if (reiter === 'zeitverlauf') {
    if (sim.art !== 'tran' && sim.art !== 'dc') return '';
    const x = sim.art === 'tran' ? sim.zeit : sim.werte;
    const tA = st.simCursorA ?? x?.[0] ?? 0;
    const tB = st.simCursorB ?? tA;
    const dt = Math.abs(tB - tA);
    const invDt = dt > 1e-12 ? ` · 1/Δt = ${si(1 / dt, 'Hz')}` : '';
    const curAkt = st.simCursorAktiv === 'B' ? 'B' : 'A';
    return `
      <div class="seg ow-cursor-wahl" title="Aktiver Cursor (Klick ins Diagramm oder Pfeiltasten)">
        <b data-cur="A" class="${curAkt === 'A' ? 'on' : ''}">A: ${esc(si(tA, 's'))}</b>
        <b data-cur="B" class="${curAkt === 'B' ? 'on' : ''}">B: ${esc(si(tB, 's'))}</b>
      </div>
      <span class="ow-sim-delta" title="Abstand zwischen Cursor A und B">Δt = ${esc(si(dt, 's'))}${esc(invDt)}</span>`;
  }
  if (reiter === 'bode') {
    if (sim.art !== 'ac') return '';
    const kan = verfuegbar.find((k) => k.key === st.simBodeKanal) ?? verfuegbar[0];
    return `
      <label class="ow-sim-feld"><span>Kanal</span>
        <select class="ein ow-bode-kanal" aria-label="Bode-Kanal">
          ${verfuegbar.map((k) => `<option value="${esc(k.key)}"${k.key === kan?.key ? ' selected' : ''}>${esc(k.label)}${k.zusatz ? ` · ${esc(k.zusatz)}` : ''}</option>`).join('')}
        </select>
      </label>
      <button class="kn klein${st.simEntfaltet ? ' on' : ''}" data-sim-akt="bode-phase" title="Zwischen entfalteter und ±180°-Phase umschalten">
        ${st.simEntfaltet ? 'Phase entfaltet' : 'Phase ±180°'}
      </button>`;
  }
  return '';
}

// ── Zustands-Karten (keine Quelle, nicht konvergiert, AC ohne Erregung, leer) ────────────────────────────────────────────────────
function rendereZustand(inhalt, fehler, st, cb) {
  const aktion = fehler.art === 'ac_ohne_erregung'
    ? `<button class="kn klein" data-sim-akt="ac-einrichten">${sym('waves')}AC-Erregung prüfen</button>`
    : fehler.art === 'nicht_konvergiert'
      ? `<button class="kn klein" data-sim-akt="neu-simulieren">${sym('refresh-cw')}Neu versuchen</button>`
      : '';
  inhalt.innerHTML = `
    <div class="ow-sim-zustand ${esc(fehler.klasse)}" role="status">
      <div class="ow-sim-zustand-icon">${sym(fehler.icon)}</div>
      <div class="ow-sim-zustand-text">
        <strong>${esc(fehler.titel)}</strong>
        <p>${esc(fehler.text)}</p>
      </div>
      ${aktion ? `<div class="ow-sim-zustand-akt">${aktion}</div>` : ''}
    </div>`;
  void st; void cb;
}

// ── Reiter 1: Zeitverlauf + Oszilloskop + Cursor + Trapez-Statistik + Zeitleiste ──────────────────────────────────────────────────
function rendereZeitverlauf(inhalt, wrap, metaInst, sim, st, verfuegbar, gewaehlt, rechnet, cb) {
  if (!sim) {
    rendereZustand(inhalt, fehlerTypErkennen(null, st.aufbau), st, cb);
    return;
  }
  if (sim.art === 'op') {
    const werte = gewaehlt.length ? gewaehlt : verfuegbar.slice(0, 6);
    inhalt.innerHTML = `
      <div class="ow-sim-op-ansicht">
        <div class="ow-sim-op-hinweis">
          ${sym('info')}
          <div>
            <strong>Gleichstrom-Arbeitspunkt</strong>
            <span>Der Arbeitspunkt ist zeitlos. Für Einschwingvorgänge auf „Zeitbereich“ wechseln.</span>
          </div>
          <button class="kn klein" data-sim-akt="zu-tran">${sym('activity')}Zeitbereich starten</button>
        </div>
        ${werte.length ? `<div class="ow-sim-tabelle-wrap"><table class="ow-sim-tabelle">
          <thead><tr><th>Größe</th><th>Wert</th><th>Bezug</th></tr></thead>
          <tbody>${werte.map((k) => `<tr><td><strong>${esc(k.label)}</strong>${k.zusatz ? ` <span class="ow-leise">${esc(k.zusatz)}</span>` : ''}</td><td>${esc(si(k.wert, k.einheit))}</td><td>Arbeitspunkt</td></tr>`).join('')}</tbody>
        </table></div>` : ''}
      </div>`;
    return;
  }
  if (sim.art === 'ac') {
    inhalt.innerHTML = `
      <div class="ow-sim-op-hinweis">
        ${sym('waves')}
        <div>
          <strong>Wechselstrom-Ergebnis liegt im Frequenzbereich</strong>
          <span>Im Reiter „Bode“ erscheinen Betrag und Phase; für den Zeitverlauf auf „Zeitbereich“ umschalten.</span>
        </div>
        <button class="kn klein" data-sim-akt="zu-bode">Zum Bode-Diagramm</button>
        <button class="kn klein" data-sim-akt="zu-tran">Zeitbereich starten</button>
      </div>`;
    return;
  }

  const x = sim.art === 'tran' ? sim.zeit : sim.werte;
  if (!Array.isArray(x) || x.length < 2) {
    rendereZustand(inhalt, { art: 'leer', icon: 'activity', klasse: 'hinweis', titel: 'Zu wenig Stützstellen', text: 'Die Simulation lieferte keinen Verlauf.' }, st, cb);
    return;
  }

  const t0 = x[0], tEnd = x.at(-1);
  const tA = Math.max(t0, Math.min(tEnd, st.simCursorA ?? t0));
  const tB = Math.max(t0, Math.min(tEnd, st.simCursorB ?? tEnd));
  const zeitFensterVon = Math.abs(tB - tA) > 1e-12 ? Math.min(tA, tB) : t0;
  const zeitFensterBis = Math.abs(tB - tA) > 1e-12 ? Math.max(tA, tB) : tEnd;
  const fensterLabel = Math.abs(tB - tA) > 1e-12 ? 'A–B' : 'Lauf';

  const chipsHtml = gewaehlt.map((k, idx) => {
    const col = rechnet ? GRAU_TOENE[idx % GRAU_TOENE.length] : SPUR_FARBEN[idx % SPUR_FARBEN.length];
    return `<span class="ow-kanal-chip" data-kanal-key="${esc(k.key)}">
      <i class="ow-kanal-strich" style="--c:${col}" data-muster="${idx % SPUR_MUSTER.length}"></i>
      <span>${esc(k.label)}</span>
      <button type="button" data-kanal-weg="${esc(k.key)}" title="${esc(k.label)} ausblenden" aria-label="${esc(k.label)} ausblenden">×</button>
    </span>`;
  }).join('');

  if (!gewaehlt.length) {
    inhalt.innerHTML = `
      <div class="ow-sim-spur-kopf">
        <div class="ow-kanal-chips"></div>
        <div class="ow-kanal-wrap" style="margin-left:auto">
          <button class="kn klein" data-sim-akt="kanal-menu" aria-expanded="false">${sym('plus')}Kanal (0/${verfuegbar.length})</button>
        </div>
      </div>
      <div class="ow-sim-leere-kanaele">
        ${sym('chart-line')}
        <div>
          <strong>Keine Kanäle gewählt</strong>
          <span>Wähle unter „+ Kanal“ mindestens ein Netz oder einen Bauteil-Strom.</span>
        </div>
        ${verfuegbar.length ? `<button class="kn klein" data-sim-akt="standard-kanaele">Standardkanäle laden</button>` : ''}
      </div>`;
    return;
  }

  const reihenStatistik = gewaehlt.map((k, idx) => {
    const col = rechnet ? GRAU_TOENE[idx % GRAU_TOENE.length] : SPUR_FARBEN[idx % SPUR_FARBEN.length];
    const vA = interpoliereWert(x, k.kurve, tA);
    const vB = interpoliereWert(x, k.kurve, tB);
    const diff = (Number.isFinite(vA) && Number.isFinite(vB)) ? vB - vA : null;
    const kw = zeitreiheKennwerte(x, k.kurve, zeitFensterVon, zeitFensterBis);
    return {
      k, col, idx,
      vA: si(vA, k.einheit),
      vB: si(vB, k.einheit),
      diff: diff === null ? '–' : `${diff > 0 ? '+' : ''}${si(diff, k.einheit)}`,
      eff: si(kw?.effektiv, k.einheit),
      mit: si(kw?.mittel, k.einheit),
    };
  });

  const zeit = Math.max(t0, Math.min(tEnd, st.simZeit ?? t0));
  const pct = tEnd > t0 ? Math.round(((zeit - t0) / (tEnd - t0)) * 1000) : 0;
  const lupe = st.simZeitlupe || 1000;

  inhalt.innerHTML = `
    <div class="ow-sim-spur-kopf">
      <div class="ow-kanal-chips">${chipsHtml}</div>
      <div class="ow-kanal-wrap" style="margin-left:auto">
        <button class="kn klein" data-sim-akt="kanal-menu" aria-expanded="false">${sym('plus')}Kanal (${gewaehlt.length}/${verfuegbar.length})</button>
      </div>
    </div>
    <div class="ow-sim-grid-oszi">
      <div class="ow-sim-plot-box" tabindex="0" aria-label="Oszilloskop-Diagramm, Pfeiltasten bewegen Cursor, Leertaste Wiedergabe"></div>
      <aside class="ow-sim-tabelle-wrap">
        <table class="ow-sim-tabelle">
          <thead>
            <tr>
              <th>Kanal</th>
              <th>A</th>
              <th>B</th>
              <th>Δ (B−A)</th>
              <th title="Zeitgewichteter Effektivwert nach Trapezregel (${fensterLabel})">RMS</th>
              <th title="Zeitgewichteter Mittelwert nach Trapezregel (${fensterLabel})">Mittel</th>
            </tr>
          </thead>
          <tbody>
            ${reihenStatistik.map((r) => `
              <tr>
                <td><i class="ow-kanal-punkt" style="background:${r.col}"></i><strong>${esc(r.k.label)}</strong></td>
                <td>${esc(r.vA)}</td>
                <td>${esc(r.vB)}</td>
                <td>${esc(r.diff)}</td>
                <td>${esc(r.eff)}</td>
                <td>${esc(r.mit)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </aside>
    </div>
    ${sim.art === 'tran' ? `
    <footer class="ow-zeitleiste">
      <button class="kn klein" data-sim-akt="wiedergabe" aria-label="${st.simSpielt ? 'Pause' : 'Abspielen'}">${sym(st.simSpielt ? 'pause' : 'play')}${st.simSpielt ? 'Pause' : 'Abspielen'}</button>
      <button class="kn klein" data-sim-akt="zeit-reset" title="Anfang">${sym('skip-back')}</button>
      <input type="range" class="ow-zeit-regler" min="0" max="1000" value="${pct}" aria-label="Simulationszeitpunkt">
      <span class="ow-zeit-wert">${esc(si(zeit, 's', 3))}</span>
      <span class="ow-zeit-ende">/ ${esc(si(tEnd, 's', 3))}</span>
      <label class="ow-sim-feld" title="Zeitlupe auf der Bühne">
        <span>Zeitlupe</span>
        <select class="ein ow-zeitlupe" aria-label="Zeitlupe">
          ${[100, 500, 1000, 2500, 5000, 10000].map((f) => `<option value="${f}"${f === lupe ? ' selected' : ''}>1 : ${zahlText(f, 5)} (${esc(si(1 / f, 's'))}/s)</option>`).join('')}
        </select>
      </label>
    </footer>` : ''}`;

  const plotBox = inhalt.querySelector('.ow-sim-plot-box');
  if (!globalThis.uPlot) {
    plotBox.innerHTML = `<div class="ow-sim-zustand fehler"><strong>uPlot nicht geladen</strong></div>`;
    return;
  }

  // Daten für uPlot aufbereiten (+ Min-Max-Ausdünnung bei > 4000 Punkten)
  const ys = gewaehlt.map((k) => k.kurve);
  const daten = x.length > 4000 ? minMaxAusduennen(x, ys, 4000) : [x, ...ys];
  const thema = farbenVomThema();
  const groessenVorhanden = new Set(gewaehlt.map((k) => k.groesse));
  const ySkalen = {};
  const achsen = [
    {
      scale: 'x',
      stroke: thema.ink2,
      grid: { stroke: thema.gitter, width: 1 },
      ticks: { stroke: thema.achse },
      values: (_u, s) => achsText(s, sim.art === 'dc' ? 'V' : 's'),
    },
  ];
  const einheiten = { U: { side: 3, unit: 'V', title: 'U' }, I: { side: 1, unit: 'A', title: 'I' }, P: { side: 1, unit: 'W', title: 'P' } };
  for (const g of ['U', 'I', 'P']) {
    if (!groessenVorhanden.has(g)) continue;
    const cfg = einheiten[g];
    ySkalen[g] = {
      range: (_u, min, max) => {
        if (!Number.isFinite(min) || !Number.isFinite(max)) return [-1, 1];
        if (Math.abs(max - min) < 1e-12) {
          const d = Math.max(1e-5, Math.abs(min) * 0.1 || 1);
          return [min - d, max + d];
        }
        const pad = (max - min) * 0.08;
        return [min - pad, max + pad];
      },
    };
    achsen.push({
      scale: g,
      side: cfg.side,
      stroke: thema.ink2,
      grid: { show: g === 'U' || !groessenVorhanden.has('U'), stroke: thema.gitter, width: 1 },
      ticks: { stroke: thema.achse },
      values: (_u, s) => achsText(s, cfg.unit),
    });
  }

  const dpr = window.devicePixelRatio || 1;
  const serien = [
    {},
    ...gewaehlt.map((k, idx) => ({
      label: k.label,
      scale: k.groesse,
      stroke: rechnet ? GRAU_TOENE[idx % GRAU_TOENE.length] : SPUR_FARBEN[idx % SPUR_FARBEN.length],
      width: rechnet ? 1.5 : 2,
      dash: SPUR_MUSTER[idx % SPUR_MUSTER.length].map((n) => n * dpr),
      points: { show: false },
    })),
  ];

  const boxRect = plotBox.getBoundingClientRect();
  const plot = new globalThis.uPlot({
    width: Math.max(220, Math.floor(boxRect.width || 620)),
    height: Math.max(120, Math.floor(boxRect.height || 170)),
    scales: { x: { time: false }, ...ySkalen },
    axes: achsen,
    series: serien,
    legend: { show: false },
    cursor: { drag: { x: false, y: false }, points: { show: false } },
    hooks: {
      draw: [(u) => {
        const th = farbenVomThema();
        vertikalLinie(u.ctx, u, st.simCursorA, th.cursorA, [5, 4], 'A');
        vertikalLinie(u.ctx, u, st.simCursorB, th.cursorB, [5, 4], 'B');
        if (sim.art === 'tran' && Number.isFinite(st.simZeit)) {
          vertikalLinie(u.ctx, u, st.simZeit, th.spielkopf, [], 't', true);
        }
      }],
    },
  }, daten, plotBox);
  metaInst.plots.push(plot);

  // Zeiger-Klick setzt aktiven Cursor A/B (Shift+Klick setzt B)
  const over = plot.root.querySelector('.u-over');
  let zieht = false;
  const setzeAusEvent = (ev) => {
    const r = over.getBoundingClientRect();
    const px = Math.max(0, Math.min(r.width, ev.clientX - r.left));
    const val = Math.max(t0, Math.min(tEnd, plot.posToVal(px, 'x')));
    const ziel = ev.shiftKey ? 'B' : (st.simCursorAktiv || 'A');
    cb.onCursor?.(ziel, val);
  };
  metaInst.windowUp = () => { zieht = false; };
  over?.addEventListener('pointerdown', (ev) => { zieht = true; setzeAusEvent(ev); });
  over?.addEventListener('pointermove', (ev) => { if (zieht) setzeAusEvent(ev); });
  window.addEventListener('pointerup', metaInst.windowUp);

  // Tastaturbedienung auf Plot
  metaInst.keyFn = (ev) => {
    if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT') return;
    if (ev.key === ' ') { ev.preventDefault(); cb.onWiedergabe?.(); return; }
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      const schritt = (tEnd - t0) * (ev.shiftKey ? 0.002 : 0.01) * (ev.key === 'ArrowLeft' ? -1 : 1);
      const ziel = st.simCursorAktiv === 'B' ? 'B' : 'A';
      const alt = ziel === 'B' ? (st.simCursorB ?? tEnd) : (st.simCursorA ?? t0);
      cb.onCursor?.(ziel, Math.max(t0, Math.min(tEnd, alt + schritt)));
    }
    if (ev.key === 'Home') { ev.preventDefault(); cb.onZeit?.(t0); }
    if (ev.key === 'End') { ev.preventDefault(); cb.onZeit?.(tEnd); }
  };
  metaInst.keyEl = plotBox;
  plotBox.addEventListener('keydown', metaInst.keyFn);

  // Größenanpassung
  const ro = new ResizeObserver(() => {
    const r = plotBox.getBoundingClientRect();
    if (r.width > 40 && r.height > 40) plot.setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
  });
  ro.observe(plotBox);
  metaInst.ro = ro;
  void wrap;
}

// ── Reiter 2: Bode-Diagramm (Betrag dB + Phase ° über log10(f) mit −3-dB-Marke) ─────────────────────────────────────────────────
function rendereBode(inhalt, wrap, metaInst, sim, st, verfuegbar, rechnet, cb) {
  if (!sim || sim.art !== 'ac' || !Array.isArray(sim.frequenz) || sim.frequenz.length < 2) {
    inhalt.innerHTML = `
      <div class="ow-sim-op-hinweis">
        ${sym('waves')}
        <div>
          <strong>Bode-Diagramm braucht eine Wechselstrom-Analyse (AC)</strong>
          <span>${sim?.art ? `Aktuell liegt „${sim.art.toUpperCase()}“ vor.` : 'Noch kein Frequenzgang gerechnet.'}</span>
        </div>
        <button class="kn klein" data-sim-akt="zu-ac">${sym('waves')}Wechselstrom starten</button>
      </div>`;
    return;
  }

  const kanal = verfuegbar.find((k) => k.key === st.simBodeKanal) ?? verfuegbar[0];
  if (!kanal?.ac) {
    rendereZustand(inhalt, { art: 'leer', icon: 'waves', klasse: 'hinweis', titel: 'Kein AC-Kanal vorhanden', text: 'Keine gültigen Knoten- oder Zweigdaten im Frequenzgang.' }, st, cb);
    return;
  }

  const freqs = sim.frequenz;
  const db = dbVonBetrag(kanal.ac.betrag);
  const phaseRoh = kanal.ac.phase_grad ?? [];
  const phase = st.simEntfaltet ? phaseEntfalten(phaseRoh) : phaseRoh;
  const g3 = grenzfrequenzen3dB(freqs, db, phase);
  const res = phasenreserve(freqs, db, phase);

  const f0 = freqs[0], fEnd = freqs.at(-1);
  const fA = Math.max(f0, Math.min(fEnd, st.simBodeCursorA ?? g3?.schnitte?.[0]?.f ?? f0));
  const fB = Math.max(f0, Math.min(fEnd, st.simBodeCursorB ?? fEnd));

  const mA = interpoliereWert(freqs, db, fA), mB = interpoliereWert(freqs, db, fB);
  const pA = interpoliereWert(freqs, phase, fA), pB = interpoliereWert(freqs, phase, fB);

  inhalt.innerHTML = `
    <div class="ow-sim-bode-grid">
      <div class="ow-sim-bode-plots">
        <div class="ow-sim-bode-mag" aria-label="Betragsfrequenzgang in Dezibel"></div>
        <div class="ow-sim-bode-phase" aria-label="Phasenfrequenzgang in Grad"></div>
      </div>
      <aside class="ow-sim-tabelle-wrap">
        <table class="ow-sim-tabelle">
          <thead><tr><th>Kenngröße (${esc(kanal.label)})</th><th>Wert</th></tr></thead>
          <tbody>
            <tr><td>Durchlass-Maximum</td><td>${esc(zahlText(g3?.passbandMaxDb, 3, 'dB'))}</td></tr>
            <tr><td>−3-dB-Grenzfrequenz f<sub>g</sub></td><td>${g3?.schnitte?.length ? g3.schnitte.map((s) => `${esc(si(s.f, 'Hz'))}${Number.isFinite(s.phase) ? ` (${esc(zahlText(s.phase, 3, '°'))})` : ''}`).join(' · ') : 'keine'}</td></tr>
            ${g3?.bandbreite !== null && g3?.bandbreite !== undefined ? `<tr><td>Bandbreite B</td><td>${esc(si(g3.bandbreite, 'Hz'))}</td></tr>` : ''}
            ${res ? `<tr><td>Phasenreserve (bei 0 dB)</td><td>${esc(zahlText(res.reserveGrad, 3, '°'))} (${esc(si(res.fT, 'Hz'))})</td></tr>` : ''}
            <tr><td>Cursor A (${esc(si(fA, 'Hz'))})</td><td>${esc(zahlText(mA, 3, 'dB'))} · ${esc(zahlText(pA, 3, '°'))}</td></tr>
            <tr><td>Cursor B (${esc(si(fB, 'Hz'))})</td><td>${esc(zahlText(mB, 3, 'dB'))} · ${esc(zahlText(pB, 3, '°'))}</td></tr>
          </tbody>
        </table>
      </aside>
    </div>`;

  if (!globalThis.uPlot) return;
  const magBox = inhalt.querySelector('.ow-sim-bode-mag');
  const phBox = inhalt.querySelector('.ow-sim-bode-phase');
  const th = farbenVomThema();
  const colMag = rechnet ? GRAU_TOENE[0] : SPUR_FARBEN[0];
  const colPh = rechnet ? GRAU_TOENE[1] : SPUR_FARBEN[1];

  const syncKey = globalThis.uPlot.sync('bode');
  const xAchse = (mitBeschriftung) => ({
    scale: 'x',
    stroke: th.ink2,
    grid: { stroke: th.gitter, width: 1 },
    ticks: { stroke: th.achse, size: mitBeschriftung ? 6 : 0 },
    // Ohne Beschriftung kaum Platz für die Achse, sonst blieben vom Betrag nur rund 30 px (uPlot reserviert 50 px je x-Achse)
    size: mitBeschriftung ? 30 : 4,
    values: (_u, s) => (mitBeschriftung ? achsText(s, 'Hz') : s.map(() => '')),
  });
  const flachBereich = (_u, min, max) => {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return [-10, 10];
    if (Math.abs(max - min) < 1e-6) return [min - 5, max + 5];
    const p = (max - min) * 0.08;
    return [min - p, max + p];
  };

  const w = Math.max(220, Math.floor(magBox.getBoundingClientRect().width || 620));
  const hMag = Math.max(84, Math.floor(magBox.getBoundingClientRect().height || 105));
  const hPh = Math.max(72, Math.floor(phBox.getBoundingClientRect().height || 90));

  const magPlot = new globalThis.uPlot({
    width: w,
    height: hMag,
    scales: { x: { time: false, distr: 3 }, db: { range: flachBereich } },
    axes: [
      xAchse(false),
      { scale: 'db', size: 60, stroke: th.ink2, grid: { stroke: th.gitter }, values: (_u, s) => s.map((v) => zahlText(v, 3, 'dB')) },   // 60 px: „−100 dB“ ohne abgeschnittenes Minus
    ],
    series: [{}, { label: 'Betrag', scale: 'db', stroke: colMag, width: 2, points: { show: false } }],
    legend: { show: false },
    cursor: { drag: { x: false, y: false }, points: { show: false }, sync: { key: syncKey.key } },
    hooks: {
      draw: [(u) => {
        const cur = farbenVomThema();
        if (g3) {
          horizontalLinie(u.ctx, u, g3.zielDb, 'db', cur.marke3db, `−3 dB (${zahlText(g3.zielDb, 3, 'dB')})`);
          for (const s of g3.schnitte) {
            vertikalLinie(u.ctx, u, s.f, cur.marke3db, [3, 3], `fg=${si(s.f, 'Hz')}`);
          }
        }
        vertikalLinie(u.ctx, u, fA, cur.cursorA, [5, 4], 'A', true);
        vertikalLinie(u.ctx, u, fB, cur.cursorB, [5, 4], 'B', true);
      }],
    },
  }, [freqs, db], magBox);

  const phPlot = new globalThis.uPlot({
    width: w,
    height: hPh,
    scales: { x: { time: false, distr: 3 }, deg: { range: flachBereich } },
    axes: [
      xAchse(true),
      { scale: 'deg', size: 60, stroke: th.ink2, grid: { stroke: th.gitter }, values: (_u, s) => s.map((v) => zahlText(v, 3, '°')) },
    ],
    series: [{}, { label: 'Phase', scale: 'deg', stroke: colPh, width: 2, dash: [6, 3], points: { show: false } }],
    legend: { show: false },
    cursor: { drag: { x: false, y: false }, points: { show: false }, sync: { key: syncKey.key } },
    hooks: {
      draw: [(u) => {
        const cur = farbenVomThema();
        for (const s of g3?.schnitte ?? []) vertikalLinie(u.ctx, u, s.f, cur.marke3db, [3, 3], '');
        vertikalLinie(u.ctx, u, fA, cur.cursorA, [5, 4], 'A', true);
        vertikalLinie(u.ctx, u, fB, cur.cursorB, [5, 4], 'B', true);
      }],
    },
  }, [freqs, phase], phBox);

  metaInst.plots.push(magPlot, phPlot);

  for (const p of [magPlot, phPlot]) {
    const over = p.root.querySelector('.u-over');
    over?.addEventListener('pointerdown', (ev) => {
      const r = over.getBoundingClientRect();
      const val = Math.max(f0, Math.min(fEnd, p.posToVal(Math.max(0, Math.min(r.width, ev.clientX - r.left)), 'x')));
      cb.onBodeCursor?.(ev.shiftKey ? 'B' : 'A', val);
    });
  }

  const ro = new ResizeObserver(() => {
    const rM = magBox.getBoundingClientRect(), rP = phBox.getBoundingClientRect();
    if (rM.width > 40 && rM.height > 40) magPlot.setSize({ width: Math.floor(rM.width), height: Math.floor(rM.height) });
    if (rP.width > 40 && rP.height > 40) phPlot.setSize({ width: Math.floor(rP.width), height: Math.floor(rP.height) });
  });
  ro.observe(magBox);
  metaInst.ro = ro;
  void wrap;
}

// ── Reiter 3: Vollständige Messungen & Kennwerte ──────────────────────────────────────────────────────────────────────────────────
function rendereMessungen(inhalt, sim, st, verfuegbar, cb) {
  let kennwerteHtml = '';
  if (sim?.art === 'tran' && Array.isArray(sim.zeit) && sim.zeit.length >= 2) {
    const x = sim.zeit;
    const t = Math.max(x[0], Math.min(x.at(-1), st.simZeit ?? x[0]));
    kennwerteHtml = `
      <div class="ow-sim-mess-block">
        <h4>Simulations-Kennwerte (Trapezregel über Gesamtlauf)</h4>
        <table class="ow-sim-tabelle">
          <thead><tr><th>Kanal</th><th>Bei t (${esc(si(t, 's'))})</th><th>Effektivwert</th><th>Mittelwert</th><th>Min</th><th>Max</th><th>Spitze-Spitze</th><th>Frequenz</th></tr></thead>
          <tbody>
            ${verfuegbar.map((k) => {
              const kw = zeitreiheKennwerte(x, k.kurve);
              const mom = interpoliereWert(x, k.kurve, t);
              return `<tr>
                <td><strong>${esc(k.label)}</strong>${k.zusatz ? ` <span class="ow-leise">${esc(k.zusatz)}</span>` : ''}</td>
                <td>${esc(si(mom, k.einheit))}</td>
                <td>${esc(si(kw?.effektiv, k.einheit))}</td>
                <td>${esc(si(kw?.mittel, k.einheit))}</td>
                <td>${esc(si(kw?.min, k.einheit))}</td>
                <td>${esc(si(kw?.max, k.einheit))}</td>
                <td>${esc(si(kw?.ss, k.einheit))}</td>
                <td>${kw?.frequenz ? esc(si(kw.frequenz, 'Hz')) : '–'}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  } else if (sim?.art === 'ac' && Array.isArray(sim.frequenz)) {
    kennwerteHtml = `
      <div class="ow-sim-mess-block">
        <h4>Frequenzgang-Kennwerte</h4>
        <table class="ow-sim-tabelle">
          <thead><tr><th>Kanal</th><th>Durchlass-Max</th><th>f<sub>g</sub> (−3 dB)</th><th>Bandbreite</th><th>Phasenreserve</th></tr></thead>
          <tbody>
            ${verfuegbar.map((k) => {
              const db = dbVonBetrag(k.ac.betrag);
              const ph = phaseEntfalten(k.ac.phase_grad ?? []);
              const g3 = grenzfrequenzen3dB(sim.frequenz, db, ph);
              const pr = phasenreserve(sim.frequenz, db, ph);
              return `<tr>
                <td><strong>${esc(k.label)}</strong></td>
                <td>${esc(zahlText(g3?.passbandMaxDb, 3, 'dB'))}</td>
                <td>${g3?.schnitte?.length ? g3.schnitte.map((s) => esc(si(s.f, 'Hz'))).join(' · ') : '–'}</td>
                <td>${g3?.bandbreite ? esc(si(g3.bandbreite, 'Hz')) : '–'}</td>
                <td>${pr ? esc(zahlText(pr.reserveGrad, 3, '°')) : '–'}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  } else if (sim?.art === 'op') {
    kennwerteHtml = `
      <div class="ow-sim-mess-block">
        <h4>Arbeitspunkt</h4>
        <table class="ow-sim-tabelle">
          <thead><tr><th>Größe</th><th>Wert</th><th>Hinweis</th></tr></thead>
          <tbody>
            ${verfuegbar.map((k) => `<tr><td><strong>${esc(k.label)}</strong></td><td>${esc(si(k.wert, k.einheit))}</td><td>${esc(k.zusatz)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  const realHtml = cb.messenTabelle ? `<div class="ow-sim-mess-block"><h4>Eigene Messwerte</h4>${cb.messenTabelle(() => true)}</div>` : '';
  inhalt.innerHTML = `<div class="ow-sim-messungen">${kennwerteHtml}${realHtml || '<p class="ow-leise">Noch keine eigenen Messwerte zum Vergleich gespeichert.</p>'}</div>`;
}

// ── Klick- und Eingabe-Bindung ───────────────────────────────────────────────────────────────────────────────────────────────────
function bindeEreignisse(mitte, wrap, metaInst, sim, st, verfuegbar, cb) {
  wrap.addEventListener('click', (ev) => {
    const tab = ev.target.closest('[data-sim-reiter]');
    if (tab) { cb.onReiter?.(tab.dataset.simReiter); return; }

    const cur = ev.target.closest('[data-cur]');
    if (cur) { cb.onCursorAktiv?.(cur.dataset.cur); return; }

    const weg = ev.target.closest('[data-kanal-weg]');
    if (weg) { cb.onKanalEntfernen?.(weg.dataset.kanalWeg); return; }

    const akt = ev.target.closest('[data-sim-akt]');
    if (akt) {
      const a = akt.dataset.simAkt;
      if (a === 'schliessen') { cb.onSchliessen?.(); return; }
      if (a === 'wiedergabe') { cb.onWiedergabe?.(); return; }
      if (a === 'zeit-reset') { cb.onZeit?.(sim?.zeit?.[0] ?? 0); return; }
      if (a === 'standard-kanaele') { cb.onKanaeleSetzen?.(standardKanaele(verfuegbar)); return; }
      if (a === 'kanaele-leeren') { cb.onKanaeleSetzen?.([]); return; }
      if (a === 'bode-phase') { cb.onBodePhaseToggle?.(); return; }
      if (a === 'zu-tran') { cb.onAnalyseWechsel?.('tran'); return; }
      if (a === 'zu-ac') { cb.onAnalyseWechsel?.('ac'); return; }
      if (a === 'zu-bode') { cb.onReiter?.('bode'); return; }
      if (a === 'neu-simulieren' || a === 'ac-einrichten') { cb.onNeuSimulieren?.(); return; }
      if (a === 'kanal-menu') {
        const kw = wrap.querySelector('.ow-kanal-wrap');
        const alt = kw?.querySelector('.ow-kanal-pop');
        if (alt) { alt.remove(); akt.setAttribute('aria-expanded', 'false'); return; }
        akt.setAttribute('aria-expanded', 'true');
        const pop = document.createElement('div');
        pop.className = 'ow-kanal-pop';
        const aktiv = new Set(st.simKanaele ?? []);
        pop.innerHTML = `
          <div class="ow-kanal-pop-akt">
            <button type="button" class="kn klein" data-sim-akt="standard-kanaele">Standard</button>
            <button type="button" class="kn klein" data-sim-akt="kanaele-leeren">Alle aus</button>
          </div>
          <div class="ow-kanal-pop-liste">
            ${verfuegbar.map((k) => `<label class="ow-kanal-opt">
              <input type="checkbox" data-kanal-check="${esc(k.key)}"${aktiv.has(k.key) ? ' checked' : ''}>
              <span><strong>${esc(k.label)}</strong>${k.zusatz ? ` <small>${esc(k.zusatz)}</small>` : ''}</span>
            </label>`).join('')}
          </div>`;
        kw.append(pop);
        return;
      }
    }
  });

  wrap.addEventListener('change', (ev) => {
    const chk = ev.target.closest('[data-kanal-check]');
    if (chk) { cb.onKanalToggle?.(chk.dataset.kanalCheck, chk.checked); return; }
    if (ev.target.matches('.ow-zeitlupe')) { cb.onZeitlupe?.(Number(ev.target.value)); return; }
    if (ev.target.matches('.ow-bode-kanal')) { cb.onBodeKanal?.(ev.target.value); return; }
  });

  wrap.addEventListener('input', (ev) => {
    if (ev.target.matches('.ow-zeit-regler') && sim?.zeit?.length > 1) {
      const f = Number(ev.target.value) / 1000;
      const t0 = sim.zeit[0], t1 = sim.zeit.at(-1);
      cb.onZeit?.(t0 + (t1 - t0) * f);
    }
  });

  // Höhe der Leiste mit Zieher anpassen
  const teiler = wrap.querySelector('.ow-sim-teiler');
  teiler?.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const y0 = ev.clientY, h0 = wrap.getBoundingClientRect().height;
    const ziehen = (e) => {
      const h = Math.max(180, Math.min(440, Math.round(h0 + (y0 - e.clientY))));
      wrap.style.height = `${h}px`;
      mitte.style.setProperty('--ow-sim-hoehe', `${h}px`);
      cb.onHoehe?.(h);
      metaInst.plots?.forEach((p) => {
        const box = p.root.parentElement?.getBoundingClientRect();
        if (box && box.width > 40 && box.height > 40) p.setSize({ width: Math.floor(box.width), height: Math.floor(box.height) });
      });
    };
    const los = () => { window.removeEventListener('pointermove', ziehen); window.removeEventListener('pointerup', los); };
    window.addEventListener('pointermove', ziehen);
    window.addEventListener('pointerup', los);
  });
  void mitte;
}

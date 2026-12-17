// Simulations-Inspektor im rechten Feld (#rechts) 
// Analyse-Wahl & -Einstellungen, Schalter-Ereignisse, Status mit Dauer, Modelle je Teil (Gleichung/Lehrbuch/nicht gerechnet),
// Grenzen über den gesamten Lauf aus extreme und Prüfungen mit Zeitpunkt.
import { esc } from '../gemeinsam.js';
import { sym } from '../symbole.js';
import { si, siEingabe, zahlText } from './sim-mathe.js';

const MODELL_STUFE_TEXT = {
  spice: { text: 'Gleichung', klasse: 'gleichung', icon: 'circle-check' },
  gleichung: { text: 'Gleichung', klasse: 'gleichung', icon: 'circle-check' },
  linear: { text: 'Gleichung', klasse: 'gleichung', icon: 'circle-check' },
  lehrbuch: { text: 'Lehrbuch', klasse: 'lehrbuch', icon: 'book-open' },
  // ICs über ihre Ersatzschaltung aus dem Datenblatt (kern/RECHENWERK.md Abschnitt 12)
  ersatzschaltung: { text: 'Ersatzschaltung', klasse: 'gleichung', icon: 'microchip' },
};
const NICHT_SIMULIERT = { text: 'nicht simuliert', klasse: 'offen', icon: 'unplug' };
const ELEMENT_NAME = {
  opv: ['OPV', 'OPV'], komparator: ['Komparator', 'Komparatoren'], logik: ['Gatter', 'Gatter'], kippstufe: ['Kippstufe', 'Kippstufen'],
  zaehler: ['Zähler', 'Zähler'], optokoppler: ['Optokoppler', 'Optokoppler'], widerstand: ['Widerstand', 'Widerstände'],
  kondensator: ['Kondensator', 'Kondensatoren'], diode: ['Diode', 'Dioden'], npn: ['NPN', 'NPN'], pnp: ['PNP', 'PNP'],
  nmos: ['N-MOSFET', 'N-MOSFET'], pmos: ['P-MOSFET', 'P-MOSFET'], spannungsquelle: ['Quelle', 'Quellen'], stromquelle: ['Stromquelle', 'Stromquellen'],
};
// Elemente einer Ersatzschaltung kurz: „2 × OPV“ oder „3 × Widerstand · 1 × Kippstufe“
export function elementeText(elemente) {
  const n = new Map();
  for (const e of elemente ?? []) n.set(e.modell, (n.get(e.modell) ?? 0) + 1);
  return [...n].map(([m, k]) => `${k} × ${(ELEMENT_NAME[m] ?? [m, m])[k === 1 ? 0 : 1]}`).join(' · ');
}

function teilWertZahl(teil, eintrag, key) {
  const v = teil?.werte?.[key] ?? eintrag?.werte?.[key];
  const w = v !== null && typeof v === 'object' ? v.wert : v;
  return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : null;
}

function teilQuelleZusammenfassung(teil, eintrag) {
  const quellen = new Map();
  const obj = { ...(eintrag?.werte ?? {}), ...(teil?.werte ?? {}) };
  for (const [k, v] of Object.entries(obj)) {
    if (['farbe', 'durchmesser_mm', 'hoehe_mm', 'stellung'].includes(k)) continue;
    if (v && typeof v === 'object' && v.quelle) quellen.set(k, v.quelle);
  }
  if (!quellen.size) return 'Standardwerte';
  return [...quellen.entries()].slice(0, 3).map(([k, q]) => `${k}: ${q}`).join(' · ');
}

export function statusKarteHtml(sim, status) {
  if (status === 'rechnet') {
    return `<div class="ow-sim-status rechnet" role="status">${sym('loader-circle', 'dreht')}<div><strong>Berechnet …</strong><span>Laufende Aktualisierung im Hintergrund</span></div></div>`;
  }
  if (!sim) {
    return `<div class="ow-sim-status leer" role="status">${sym('info')}<div><strong>Bereit</strong><span>Noch kein Simulationslauf für diesen Aufbau.</span></div></div>`;
  }
  const dauer = Number.isFinite(sim.dauer_ms) ? `${zahlText(sim.dauer_ms, 3)} ms` : '–';
  if (sim.zustand === 'nicht_konvergiert') {
    const wann = Number.isFinite(sim.zeitpunkt) ? `bei t = ${si(sim.zeitpunkt, 's')}` : 'ohne Zeitpunkt';
    return `<div class="ow-sim-status fehler" role="status">${sym('circle-x')}<div><strong>Nicht konvergiert (${esc(wann)})</strong><span>${esc(sim.grund || 'Kein Gleichgewicht gefunden')} · Rechenzeit ${esc(dauer)}</span></div></div>`;
  }
  if (sim.zustand === 'keine_quelle') {
    return `<div class="ow-sim-status offen" role="status">${sym('plug-zap')}<div><strong>${sim.analyse?.art === 'ac' ? 'AC ohne Erregung' : 'Keine Quelle'}</strong><span>${esc(sim.grund || 'Alle Spannungen und Ströme sind 0.')} · ${esc(dauer)}</span></div></div>`;
  }
  const warn = (sim.bauteile ?? []).filter((b) => b.zustand === 'nicht_gerechnet');
  if (sim.zustand === 'fehler' || warn.length) {
    return `<div class="ow-sim-status offen" role="status">${sym('triangle-alert')}<div><strong>${warn.length ? `${warn.length} Bauteil(e) nicht gerechnet` : 'Mit Fehlern beendet'}</strong><span>${esc(sim.grund || warn.map((b) => `${b.id}: ${b.grund_modellstufe || 'offen'}`).join(' · '))} · ${esc(dauer)}</span></div></div>`;
  }
  const artName = { op: 'Arbeitspunkt', tran: 'Zeitbereich', ac: 'Wechselstrom', dc: 'Gleichstrom-Durchlauf' }[sim.art] ?? sim.art;
  const punkte = sim.zeit?.length ? ` · ${sim.zeit.length} Schritte` : sim.frequenz?.length ? ` · ${sim.frequenz.length} Frequenzen` : '';
  // Gelöst, aber nicht alles simuliert (Module, ICs ohne Ersatzschaltung, Platzhalter): nie als „vollständig“ zeigen (RECHENWERK.md 12.5)
  const ohne = sim.nicht_simuliert ?? [];
  if (ohne.length) {
    return `<div class="ow-sim-status offen" role="status">${sym('unplug')}<div><strong>${esc(artName)} gelöst, ${ohne.length === 1 ? '1 Teil' : `${ohne.length} Teile`} nicht simuliert</strong><span>${esc(ohne.map((x) => `${x.bauteil} · ${x.typ}`).join(', '))}. Dauer ${esc(dauer)}${esc(punkte)}</span></div></div>`;
  }
  return `<div class="ow-sim-status ok" role="status">${sym('circle-check')}<div><strong>${esc(artName)} gelöst</strong><span>Dauer ${esc(dauer)}${esc(punkte)}</span></div></div>`;
}

function einstellungenHtml(analyse, aufbau) {
  const art = analyse?.art || 'tran';
  const quellen = (aufbau?.bauteile ?? []).filter((b) => b.modell === 'spannungsquelle' || b.modell === 'stromquelle');
  if (art === 'op') {
    return `<p class="w-text">Löst den stationären Gleichstrom-Arbeitspunkt aller Netze und Zweige.</p>`;
  }
  if (art === 'ac') {
    const gewaehlt = analyse.quelle ?? quellen.find((q) => q.signal?.art === 'ac')?.id ?? '';
    return `
      <div class="ow-sim-form">
        <label><span>Erregungsquelle</span>
          <select class="ein" data-sim-opt="quelle">
            <option value="">Keine (AC ohne Erregung)</option>
            ${quellen.map((q) => `<option value="${esc(q.id)}"${q.id === gewaehlt ? ' selected' : ''}>${esc(q.id)}${q.name ? ` · ${esc(q.name)}` : ''}${q.signal?.art === 'ac' ? ' (AC)' : ''}</option>`).join('')}
          </select>
        </label>
        <label><span>f_start</span><input class="ein" type="text" data-sim-opt="f_start" value="${esc(si(analyse.f_start ?? 10, 'Hz'))}"></label>
        <label><span>f_stop</span><input class="ein" type="text" data-sim-opt="f_stop" value="${esc(si(analyse.f_stop ?? 1e6, 'Hz'))}"></label>
        <label><span>Punkte / Dekade</span><input class="ein" type="number" min="2" max="200" data-sim-opt="punkte_je_dekade" value="${esc(String(analyse.punkte_je_dekade ?? 20))}"></label>
      </div>`;
  }
  return `
    <div class="ow-sim-form">
      <label><span>Dauer t_stop</span><input class="ein" type="text" data-sim-opt="t_stop" value="${esc(si(analyse.t_stop ?? 0.02, 's'))}"></label>
      <label><span>Ausgabe alle</span><input class="ein" type="text" data-sim-opt="t_schritt" value="${esc(si(analyse.t_schritt ?? 5e-5, 's'))}"></label>
      <label><span>Verfahren</span>
        <select class="ein" data-sim-opt="verfahren">
          <option value="trapez"${(analyse.verfahren || 'trapez') === 'trapez' ? ' selected' : ''}>Trapez</option>
          <option value="euler"${analyse.verfahren === 'euler' ? ' selected' : ''}>Rückwärts-Euler</option>
        </select>
      </label>
      <label><span>Start</span>
        <select class="ein" data-sim-opt="start">
          <option value="arbeitspunkt"${(analyse.start || 'arbeitspunkt') === 'arbeitspunkt' ? ' selected' : ''}>Arbeitspunkt</option>
          <option value="null"${analyse.start === 'null' ? ' selected' : ''}>Null (ab 0 V)</option>
        </select>
      </label>
    </div>`;
}

function schalterEreignisseHtml(aufbau) {
  const schalter = (aufbau?.bauteile ?? []).filter((b) => ['taster', 'schalter', 'umschalter'].includes(b.modell));
  if (!schalter.length) return '';
  const optionen = (b) => b.modell === 'taster' ? ['los', 'gedrueckt'] : b.modell === 'umschalter' ? ['a', 'b'] : ['aus', 'an'];
  return `
    <div class="ow-abschnitt">Schalter-Ereignisse im Zeitbereich<span>${schalter.length}</span></div>
    <div class="ow-sim-ereignisse">
      ${schalter.map((b) => {
        const opts = optionen(b);
        const liste = Array.isArray(b.ereignisse) ? b.ereignisse : [];
        return `<div class="ow-sim-schalter-box" data-schalter="${esc(b.id)}">
          <div class="ow-sim-schalter-kopf">
            <strong>${esc(b.id)}</strong>
            <span class="ow-leise">Start: ${esc(b.zustand || opts[0])}</span>
            <button type="button" class="kn klein" data-ereignis-neu="${esc(b.id)}">${sym('plus')}Ereignis</button>
          </div>
          ${liste.length ? liste.map((ev, idx) => `
            <div class="ow-sim-ereignis-zeile" data-ev-idx="${idx}">
              <input class="ein" type="text" data-ev-t="${esc(b.id)}" data-idx="${idx}" value="${esc(si(ev.t ?? 0, 's'))}" aria-label="Schaltzeitpunkt ${esc(b.id)}">
              <select class="ein" data-ev-z="${esc(b.id)}" data-idx="${idx}" aria-label="Schaltzustand ${esc(b.id)}">
                ${opts.map((o) => `<option value="${esc(o)}"${o === ev.zustand ? ' selected' : ''}>${esc(o)}</option>`).join('')}
              </select>
              <button type="button" class="kn klein" data-ev-weg="${esc(b.id)}" data-idx="${idx}" title="Ereignis löschen">${sym('x')}</button>
            </div>`).join('') : '<span class="ow-leise">Kein Schaltvorgang geplant.</span>'}
        </div>`;
      }).join('')}
    </div>`;
}

export function modelleListeHtml(sim, aufbau, eintragFn) {
  const simMap = new Map((sim?.bauteile ?? []).map((b) => [b.id, b]));
  const ohne = new Map((sim?.nicht_simuliert ?? []).map((x) => [x.bauteil, x]));
  const teile = aufbau?.bauteile ?? [];
  if (!teile.length) return '';
  return `
    <div class="ow-abschnitt">Modelle je Bauteil<span>${teile.length}</span></div>
    <div class="ow-sim-modelle">
      ${teile.map((b) => {
        const sb = simMap.get(b.id);
        const kat = eintragFn?.(b.typ);
        const nichtSim = ohne.get(b.id);
        const nichtGerechnet = sb?.zustand === 'nicht_gerechnet' || !!nichtSim;
        // Ohne Ergebnis kein Kennzeichen raten (vorher galt jede LED als „Lehrbuch“, auch mit SPICE-Werten)
        const stufeInfo = nichtSim ? NICHT_SIMULIERT
          : sb?.zustand === 'nicht_gerechnet' ? { text: 'nicht gerechnet', klasse: 'offen', icon: 'triangle-alert' }
          : MODELL_STUFE_TEXT[sb?.modellstufe] ?? (sb ? { text: sb.modellstufe ?? '–', klasse: '', icon: 'info' } : { text: 'noch nicht gerechnet', klasse: '', icon: 'info' });
        const grund = nichtSim?.grund || sb?.grund_modellstufe || (nichtGerechnet ? 'Pflichtwert fehlt' : '');
        const elemente = sb?.modellstufe === 'ersatzschaltung' && sb.elemente?.length ? elementeText(sb.elemente) : '';
        const quelle = teilQuelleZusammenfassung(b, kat);
        return `<div class="ow-sim-modell-zeile${nichtGerechnet ? ' offen' : ''}" data-modell-teil="${esc(b.id)}">
          <div class="ow-sim-modell-kopf">
            <strong>${esc(b.id)}</strong>
            <span class="ow-modell-stufe ${esc(stufeInfo.klasse)}">${sym(stufeInfo.icon)}${esc(stufeInfo.text)}</span>
          </div>
          <div class="ow-sim-modell-quelle">${esc(quelle)}</div>
          ${elemente ? `<div class="ow-sim-modell-elemente">${esc(elemente)}</div>` : ''}
          ${grund ? `<div class="ow-sim-modell-grund ${nichtGerechnet ? 'offen' : ''}">${esc(grund)}</div>` : ''}
        </div>`;
      }).join('')}
    </div>`;
}

function grenzenListeHtml(sim, aufbau, eintragFn) {
  const ext = sim?.extreme;
  if (!ext || typeof ext !== 'object') return '';
  const zeilen = [];
  const teilMap = new Map((aufbau?.bauteile ?? []).map((b) => [b.id, b]));
  const dazu = (id, label, peak, limit, einheit, tPeak) => {
    if (!Number.isFinite(peak)) return;
    const anteil = limit ? peak / limit : null;
    const pct = anteil !== null ? Math.round(anteil * 100) : null;
    const klasse = anteil === null ? '' : anteil > 1 ? 'rot' : anteil > 0.85 ? 'orange' : '';
    const statusText = anteil === null ? '' : anteil > 1 ? 'Überlast' : anteil > 0.85 ? 'nah an Grenze' : `${pct} %`;
    const zeitInfo = Number.isFinite(tPeak) ? ` · bei ${si(tPeak, 's')}` : '';
    zeilen.push({
      sort: anteil ?? -1,
      html: `
        <div class="ow-sim-grenze" data-grenze="${esc(id)}-${esc(label)}">
          <div class="ow-wert" style="pointer-events:none">
            <span class="l">${esc(id)} · ${esc(label)}${esc(zeitInfo)}</span>
            <span class="w">${esc(si(peak, einheit))}${limit ? ` / ${esc(si(limit, einheit))}` : ''}${statusText ? ` <em class="ow-grenz-tag ${klasse}">${esc(statusText)}</em>` : ''}</span>
          </div>
          ${anteil !== null ? `<div class="ow-balken"><i class="${klasse}" style="width:${Math.min(100, pct)}%"></i></div>` : ''}
        </div>`,
    });
  };

  if (ext.stroeme || ext.leistung || ext.netze) {
    for (const [id, st] of Object.entries(ext.stroeme ?? {})) {
      const teil = teilMap.get(id); if (!teil) continue;
      const kat = eintragFn?.(teil.typ);
      const peak = Math.max(Math.abs(st.min ?? 0), Math.abs(st.max ?? 0));
      const tPeak = Math.abs(st.max ?? 0) >= Math.abs(st.min ?? 0) ? st.t_max : st.t_min;
      dazu(id, 'max |I|', peak, teilWertZahl(teil, kat, 'I_max'), 'A', tPeak);
    }
    for (const [id, le] of Object.entries(ext.leistung ?? {})) {
      const teil = teilMap.get(id); if (!teil) continue;
      const kat = eintragFn?.(teil.typ);
      const peak = Math.max(Math.abs(le.min ?? 0), Math.abs(le.max ?? 0));
      const tPeak = Math.abs(le.max ?? 0) >= Math.abs(le.min ?? 0) ? le.t_max : le.t_min;
      dazu(id, 'max P', peak, teilWertZahl(teil, kat, 'P_max'), 'W', tPeak);
    }
    for (const [id, nv] of Object.entries(ext.netze ?? {})) {
      const peak = Math.max(Math.abs(nv.min ?? 0), Math.abs(nv.max ?? 0));
      if (peak <= 0) continue;
      const tPeak = Math.abs(nv.max ?? 0) >= Math.abs(nv.min ?? 0) ? nv.t_max : nv.t_min;
      dazu(id, 'max |U|', peak, null, 'V', tPeak);
    }
  } else {
    for (const [id, werte] of Object.entries(ext)) {
      if (!werte || typeof werte !== 'object') continue;
      const teil = teilMap.get(id), kat = teil ? eintragFn?.(teil.typ) : null;
      dazu(id, 'max |I|', werte.max_betrag_I, teilWertZahl(teil, kat, 'I_max'), 'A', werte.t_I);
      dazu(id, 'max P', werte.max_P, teilWertZahl(teil, kat, 'P_max'), 'W', werte.t_P);
      dazu(id, 'max |U|', werte.max_betrag_U, teilWertZahl(teil, kat, 'U_max'), 'V', werte.t_U);
    }
  }
  if (!zeilen.length) return '';
  zeilen.sort((a, b) => b.sort - a.sort);
  return `<div class="ow-abschnitt">Grenzen im ganzen Lauf<span>${zeilen.length}</span></div><div class="ow-sim-grenzen">${zeilen.map((z) => z.html).join('')}</div>`;
}

function pruefungenListeHtml(sim) {
  const P = sim?.pruefungen ?? [];
  if (!P.length) return `<div class="ow-abschnitt">Prüfungen<span>0</span></div><div class="w-text" style="color:var(--ink2)">Keine Auffälligkeiten.</div>`;
  return `
    <div class="ow-abschnitt">Prüfungen<span>${P.length}</span></div>
    <div class="ow-sim-pruefungen">
      ${P.map((p) => {
        const ic = p.stufe === 'fehler' ? 'circle-x' : p.stufe === 'warnung' ? 'triangle-alert' : 'info';
        const wann = Number.isFinite(p.zeitpunkt) ? `<span class="ow-pruef-zeit">bei ${esc(si(p.zeitpunkt, 's'))}</span>` : '';
        return `<div class="ow-pruefung ${esc(p.stufe || 'hinweis')}">${sym(ic)}<div>${wann}<span>${esc(p.text)}</span></div></div>`;
      }).join('')}
    </div>`;
}

// ── Haupt-Render des Simulations-Inspektors ──────────────────────────────────────────────────────────────────────────────────────
export function simInspektor(R, st, { reiterHtml, eintragFn, onAnalyse, onOption, onNeuSimulieren, onEreignisse, onAutoToggle } = {}) {
  const a = st.aufbau;
  if (!a) { R.innerHTML = ''; return; }
  const sim = st.simStatus === 'rechnet' && st.simAlt ? st.simAlt : st.sim;
  const analyse = st.simAnalyse ?? { art: 'tran', t_stop: 0.02, t_schritt: 5e-5, verfahren: 'trapez', start: 'arbeitspunkt' };
  const art = analyse.art || 'tran';

  R.innerHTML = `${reiterHtml || ''}
    <div class="ow-kopf">
      <div class="ow-bild">${sym('activity')}</div>
      <div><b>Simulation</b><span>${esc(a.titel || 'Schaltung')}</span></div>
    </div>
    <div class="ins">
      ${statusKarteHtml(st.sim ?? sim, st.simStatus)}
      <div class="ow-abschnitt">Analyseart</div>
      <div class="seg ow-sim-analyse" role="tablist" aria-label="Analyseart">
        <b data-art="op" class="${art === 'op' ? 'on' : ''}">Arbeitspunkt</b>
        <b data-art="tran" class="${art === 'tran' ? 'on' : ''}">Zeitbereich</b>
        <b data-art="ac" class="${art === 'ac' ? 'on' : ''}">Wechselstrom</b>
      </div>
      ${einstellungenHtml(analyse, a)}
      <div class="ow-sim-steuerzeile">
        <button type="button" class="kn" id="ow-neu-simulieren">${sym('refresh-cw')}Neu simulieren</button>
        <label class="ow-sim-auto" title="Nach Aufbau-Änderungen selbsttätig neu simulieren">
          <input type="checkbox" id="ow-sim-auto"${st.simAuto !== false ? ' checked' : ''}>
          <span>Selbsttätig</span>
        </label>
      </div>
      ${art === 'tran' ? schalterEreignisseHtml(a) : ''}
      ${modelleListeHtml(st.sim ?? sim, a, eintragFn)}
      ${grenzenListeHtml(st.sim ?? sim, a, eintragFn)}
      ${pruefungenListeHtml(st.sim ?? sim)}
    </div>`;

  // Ereignis-Handler im Inspektor
  R.querySelectorAll('.ow-sim-analyse [data-art]').forEach((b) => {
    b.onclick = () => onAnalyse?.(b.dataset.art);
  });
  R.querySelector('#ow-neu-simulieren')?.addEventListener('click', () => onNeuSimulieren?.());
  R.querySelector('#ow-sim-auto')?.addEventListener('change', (ev) => onAutoToggle?.(ev.target.checked));

  R.querySelectorAll('[data-sim-opt]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = el.dataset.simOpt;
      if (key === 'quelle' || key === 'verfahren' || key === 'start') {
        onOption?.(key, el.value || null);
      } else if (key === 'punkte_je_dekade') {
        const n = Math.max(2, Math.min(200, Math.round(Number(el.value) || 20)));
        onOption?.(key, n);
      } else {
        const v = siEingabe(el.value);
        if (v !== null && v > 0) onOption?.(key, v);
      }
    });
  });

  // Schalter-Ereignisse bearbeiten
  const aendereListe = (teilId, fn) => {
    const b = a.bauteile?.find((x) => x.id === teilId);
    if (!b) return;
    const neu = (Array.isArray(b.ereignisse) ? b.ereignisse.map((e) => ({ ...e })) : []);
    fn(neu, b);
    neu.sort((x, y) => (x.t ?? 0) - (y.t ?? 0));
    onEreignisse?.(teilId, neu);
  };
  R.querySelectorAll('[data-ereignis-neu]').forEach((k) => {
    k.onclick = () => aendereListe(k.dataset.ereignisNeu, (neu, b) => {
      const stand = b.modell === 'taster' ? (b.zustand === 'gedrueckt' ? 'los' : 'gedrueckt') : b.modell === 'umschalter' ? (b.zustand === 'b' ? 'a' : 'b') : (b.zustand === 'an' ? 'aus' : 'an');
      const letzteT = neu.length ? (neu.at(-1).t ?? 0) : 0;
      const tNeu = Math.min(analyse.t_stop ?? 0.02, Math.max(0, letzteT + (analyse.t_stop ?? 0.02) * 0.1));
      neu.push({ t: tNeu, zustand: stand });
    });
  });
  R.querySelectorAll('[data-ev-t]').forEach((el) => {
    el.addEventListener('change', () => {
      const v = siEingabe(el.value);
      if (v === null || v < 0) return;
      aendereListe(el.dataset.evT, (neu) => {
        const idx = Number(el.dataset.idx);
        if (neu[idx]) neu[idx].t = v;
      });
    });
  });
  R.querySelectorAll('[data-ev-z]').forEach((el) => {
    el.addEventListener('change', () => aendereListe(el.dataset.evZ, (neu) => {
      const idx = Number(el.dataset.idx);
      if (neu[idx]) neu[idx].zustand = el.value;
    }));
  });
  R.querySelectorAll('[data-ev-weg]').forEach((el) => {
    el.addEventListener('click', () => aendereListe(el.dataset.evWeg, (neu) => {
      neu.splice(Number(el.dataset.idx), 1);
    }));
  });
}

// 3D-Visualisierung der Simulation in Werkbank3D:
//  - Strompunkte (und bei prefers-reduced-motion stehende Pfeile) als InstancedMesh entlang Leitungen, Bauteilbeinen und Steckbrettstreifen
//  - Richtung nach technischer Stromrichtung (+ → −), Tempo logarithmisch gestaucht mit Nyquist-Deckel gegen Stroboskop-Effekt
//  - Potentialfarben nach Paul Tol „BuRd“ (0 V neutral, Kontur #2a2140, toneMapped: false) für Streifen, Schienen und Leitungen als eigene Ebene
//  - Statische Warnringe für Überlast und nicht gerechnete Bauteile
import * as THREE from 'three';
import { STECKBRETT_MASS } from './steckbrett3d.js';
import { alleLoecher, inWelt, lochLokal, streifen, streifenLoecher, traegerMasse } from './raster.js';
import {
  BURD_KONTUR,
  STROM_ABSTAND_MM,
  STROM_DT_MAX,
  STROM_I_MIN,
  interpoliereWert,
  potentialFarbe,
  potentialSkala,
  streifenStroeme,
  stroemeAusErgebnis,
  stromTempo,
} from './sim-mathe.js';

const START_KAP = 2048;
const Y_STREIFEN = 0.035;
const Y_STROM_STREIFEN = 0.24;
const ACHSE_Y = new THREE.Vector3(0, 1, 0);
const KONTUR_HEX = 0x2a2140;

// ── Bogenlängen-Tabelle für eine 3D-Polylinie (einmal beim Aufbau, O(log n) je Frame) ───────────────────────────────────────────
function pfadBauen(punkte) {
  if (!Array.isArray(punkte) || punkte.length < 2) return null;
  const P = [], S = [0];
  for (const p of punkte) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) continue;
    const prev = P.at(-1);
    if (prev) {
      const d = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
      if (d < 1e-4) continue;
      S.push(S.at(-1) + d);
    }
    P.push(p);
  }
  const L = S.at(-1);
  if (P.length < 2 || L < 0.2) return null;
  return { P, S, L };
}

function pfadAbfragen(pfad, s) {
  const { P, S, L } = pfad;
  const u = Math.max(0, Math.min(L, s));
  let lo = 0, hi = S.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (S[mid] <= u) lo = mid; else hi = mid;
  }
  const seg = S[hi] - S[lo];
  const f = seg > 1e-9 ? (u - S[lo]) / seg : 0;
  const a = P[lo], b = P[hi];
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l = Math.hypot(dx, dy, dz) || 1;
  return {
    x: a.x + dx * f,
    y: a.y + dy * f,
    z: a.z + dz * f,
    tx: dx / l,
    ty: dy / l,
    tz: dz / l,
  };
}

function abOberflaeche(punkte, yMin) {
  if (!Array.isArray(punkte) || punkte.length < 2) return null;
  const aus = [];
  for (let i = 0; i < punkte.length; i++) {
    const p = punkte[i];
    if (p.y >= yMin - 0.05) {
      if (!aus.length && i > 0 && punkte[i - 1].y < yMin - 0.05) {
        const q = punkte[i - 1], f = (yMin - q.y) / (p.y - q.y);
        aus.push({ x: q.x + (p.x - q.x) * f, y: yMin, z: q.z + (p.z - q.z) * f });
      }
      aus.push(p);
    }
  }
  return aus.length >= 2 ? aus : null;
}

// ── Gelochte Streifen-Geometrie für Potential-Farben auf Steckbrett & Streifenraster ────────────────────────────────────────────
function streifenFlaeche(traeger, loecherNamen) {
  const punkte = loecherNamen.map((n) => ({ n, p: lochLokal(traeger, n) })).filter((x) => x.p);
  if (!punkte.length) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, y = 0;
  for (const { p } of punkte) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
    y = Math.max(y, p.y);
  }
  const pad = 1.12, r = 0.95, x0 = minX - pad, x1 = maxX + pad, z0 = minZ - pad, z1 = maxZ + pad;
  const form = new THREE.Shape();
  form.moveTo(x0 + r, z0);
  form.lineTo(x1 - r, z0); form.quadraticCurveTo(x1, z0, x1, z0 + r);
  form.lineTo(x1, z1 - r); form.quadraticCurveTo(x1, z1, x1 - r, z1);
  form.lineTo(x0 + r, z1); form.quadraticCurveTo(x0, z1, x0, z1 - r);
  form.lineTo(x0, z0 + r); form.quadraticCurveTo(x0, z0, x0 + r, z0);

  const lh = STECKBRETT_MASS.trichterOben / 2 + 0.04;
  for (const { p } of punkte) {
    const loch = new THREE.Path();
    loch.moveTo(p.x - lh, p.z - lh);
    loch.lineTo(p.x - lh, p.z + lh);
    loch.lineTo(p.x + lh, p.z + lh);
    loch.lineTo(p.x + lh, p.z - lh);
    loch.closePath();
    form.holes.push(loch);
  }
  const geo = new THREE.ShapeGeometry(form, 4);
  geo.rotateX(Math.PI / 2);

  // Kontur um den Umfang des Streifens (mit 0 V auf weißem Brett >= 3:1 Kontrast)
  const kontur = [];
  const kPts = form.getPoints(4);
  for (const q of kPts) kontur.push(new THREE.Vector3(q.x, 0.012, q.y));
  const konturGeo = new THREE.BufferGeometry().setFromPoints(kontur);
  return { geo, konturGeo, y: y + Y_STREIFEN };
}

export class SimBuehne {
  constructor(w3) {
    this.w3 = w3;
    this.gruppe = new THREE.Group();
    this.gruppe.name = 'Simulation_Buehne';
    w3.S.add(this.gruppe);

    this.potentialGruppe = new THREE.Group();
    this.potentialGruppe.name = 'Simulation_Potentiale';
    this.gruppe.add(this.potentialGruppe);

    this.warnGruppe = new THREE.Group();
    this.warnGruppe.name = 'Simulation_Warnungen';
    this.gruppe.add(this.warnGruppe);

    this.kapazitaet = 0;
    this._allokieren(START_KAP);

    this.stromAktiv = false;
    this.spannungAktiv = false;
    this.spielt = false;
    this.reduziert = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

    this.sim = null;
    this.zeit = 0;
    this.zeitlupe = 1000;
    this.pfade = [];       // [{ pfad, quelle, phase, i }]
    this.streifenMeshes = [];   // [{ mesh, kontur, netzId }]
    this.basisStrom = {};
    this.basisNetze = [];

    this._raf = null;
    this._letzterTick = 0;
    this._onBeiZeit = null;
    this._obj = new THREE.Object3D();
    this._dir = new THREE.Vector3();
    this._quat = new THREE.Quaternion();

    this._mm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    this._mmListener = () => {
      this.reduziert = !!this._mm?.matches;
      this.aktualisiereDarstellung();
      this._schleifePruefen();
    };
    this._mm?.addEventListener?.('change', this._mmListener);
    this._visListener = () => this._schleifePruefen();
    globalThis.document?.addEventListener?.('visibilitychange', this._visListener);
  }

  _allokieren(kap) {
    for (const m of [this.punktKern, this.punktKontur, this.schweifKern, this.schweifKontur, this.pfeilKern, this.pfeilKontur]) {
      if (m) { this.gruppe.remove(m); m.geometry.dispose(); m.material.dispose(); }
    }
    this.kapazitaet = kap;
    const mk = (geo, mat, order) => {
      const m = new THREE.InstancedMesh(geo, mat, kap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = order;
      m.count = 0;
      this.gruppe.add(m);
      return m;
    };
    this.punktKern = mk(new THREE.SphereGeometry(0.42, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 7);
    this.punktKontur = mk(new THREE.SphereGeometry(0.58, 10, 8), new THREE.MeshBasicMaterial({ color: KONTUR_HEX, side: THREE.BackSide, toneMapped: false }), 6);
    this.schweifKern = mk(new THREE.ConeGeometry(0.24, 1.35, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, toneMapped: false }), 7);
    this.schweifKontur = mk(new THREE.ConeGeometry(0.36, 1.55, 8), new THREE.MeshBasicMaterial({ color: KONTUR_HEX, side: THREE.BackSide, transparent: true, opacity: 0.75, toneMapped: false }), 6);
    this.pfeilKern = mk(new THREE.ConeGeometry(0.52, 1.55, 10), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), 7);
    this.pfeilKontur = mk(new THREE.ConeGeometry(0.7, 1.85, 10), new THREE.MeshBasicMaterial({ color: KONTUR_HEX, side: THREE.BackSide, toneMapped: false }), 6);
  }

  abbauen() {
    this._stopp();
    this._mm?.removeEventListener?.('change', this._mmListener);
    globalThis.document?.removeEventListener?.('visibilitychange', this._visListener);
    this._potentialLeeren();
    this._warnLeeren();
    for (const m of [this.punktKern, this.punktKontur, this.schweifKern, this.schweifKontur, this.pfeilKern, this.pfeilKontur]) {
      if (m) { this.gruppe.remove(m); m.geometry.dispose(); m.material.dispose(); }
    }
    this.w3.S.remove(this.gruppe);
  }

  ebenenSetzen({ strom, spannung } = {}) {
    if (typeof strom === 'boolean') this.stromAktiv = strom;
    if (typeof spannung === 'boolean') this.spannungAktiv = spannung;
    this.aktualisiereDarstellung();
    this._schleifePruefen();
  }

  szeneGeaendert() {
    this._topologieBauen();
    this.aktualisiereDarstellung();
    this._schleifePruefen();
  }

  datenSetzen(sim, { zeit = null, zeitlupe = null, spielt = null, onZeit = null } = {}) {
    this.sim = sim ?? null;
    if (zeit !== null && Number.isFinite(zeit)) this.zeit = zeit;
    if (zeitlupe !== null && Number.isFinite(zeitlupe) && zeitlupe > 0) this.zeitlupe = zeitlupe;
    if (typeof spielt === 'boolean') this.spielt = spielt;
    if (onZeit !== null) this._onBeiZeit = onZeit;
    this._topologieBauen();
    this.aktualisiereDarstellung();
    this._schleifePruefen();
  }

  wiedergabeSetzen(spielt, { zeitlupe = null } = {}) {
    this.spielt = !!spielt;
    if (zeitlupe !== null && Number.isFinite(zeitlupe) && zeitlupe > 0) this.zeitlupe = zeitlupe;
    this._schleifePruefen();
  }

  zeitSetzen(t) {
    this.zeit = t;
    this.aktualisiereDarstellung();
    this._schleifePruefen();
  }

  _potentialLeeren() {
    for (const o of [...this.potentialGruppe.children]) {
      this.potentialGruppe.remove(o);
      o.geometry?.dispose();
      o.material?.dispose?.();
    }
    this.streifenMeshes = [];
    // Leitungsfarben wiederherstellen
    for (const { g } of this.w3.leitungen.values()) {
      g?.traverse((o) => {
        if (o.isMesh && o.userData.isolierung && o.userData._origMat) {
          if (o.material !== o.userData._origMat) o.material.dispose();
          o.material = o.userData._origMat;
          delete o.userData._potMat;
        }
      });
    }
  }

  _warnLeeren() {
    for (const o of [...this.warnGruppe.children]) {
      this.warnGruppe.remove(o);
      o.geometry?.dispose();
      o.material?.dispose?.();
    }
  }

  // Baut statische Pfade (Leitungen, Beine, Streifen) und Streifen-Overlays einmal je Topologie-/Ergebniswechsel
  _topologieBauen() {
    this._potentialLeeren();
    this._warnLeeren();
    this.pfade = [];

    const aufbau = this.w3.aufbau;
    if (!aufbau) return;

    const zustand = this.sim?.zustand ?? this.w3.letztes?.zustand;
    const fehlerhaft = zustand === 'nicht_konvergiert';
    if (fehlerhaft) return;

    // 1. Pfade für Leitungen
    for (const l of aufbau.leitungen ?? []) {
      const eintrag = this.w3.leitungen.get(l.id);
      const pts = eintrag?.g?.userData?.stromPfad ?? eintrag?.g?.userData?.punkte;
      const pfad = pfadBauen(pts);
      if (pfad) this.pfade.push({ pfad, art: 'leitung', id: l.id, phase: 0, i: 0 });
    }

    // 2. Pfade für Bauteilbeine und Zuleitungen
    for (const b of aufbau.bauteile ?? []) {
      const eintrag = this.w3.teile.get(b.id);
      const g = eintrag?.g;
      if (!g) continue;
      if (g.userData.zuleitungen) {
        for (const [pin, pts] of Object.entries(g.userData.zuleitungen)) {
          const pinWelt = this.w3.punkt(b.pins?.[pin]);
          const sauber = pinWelt ? abOberflaeche(pts, pinWelt.y) : pts;
          const pfad = pfadBauen(sauber);
          if (pfad) this.pfade.push({ pfad, art: 'zuleitung', id: b.id, pin, modell: b.modell, b, phase: 0, i: 0 });
        }
      }
      if (g.userData.beinWege) {
        for (const [pin, pts] of Object.entries(g.userData.beinWege)) {
          const pfad = pfadBauen(pts);
          if (pfad) this.pfade.push({ pfad, art: 'bein', id: b.id, pin, modell: b.modell, b, phase: 0, i: 0 });
        }
      }
    }

    // 3. Potential-Streifen für alle Netze des aktuellen Ergebnisses
    const netzeMeta = this._aktuelleNetzeMeta();
    const traegerMap = new Map((aufbau.traeger ?? []).map((t) => [t.id, t]));
    const geseheneStreifen = new Set();

    for (const netz of netzeMeta) {
      for (const ref of netz.punkte ?? []) {
        const idx = ref.indexOf(':');
        if (idx <= 0) continue;
        const tid = ref.slice(0, idx), loch = ref.slice(idx + 1);
        const t = traegerMap.get(tid);
        if (!t) continue;
        const sk = streifen(t, loch);
        if (!sk || geseheneStreifen.has(sk)) continue;
        geseheneStreifen.add(sk);
        const loecher = streifenLoecher(t, loch);
        const fl = streifenFlaeche(t, loecher);
        if (!fl) continue;

        const gruppe = new THREE.Group();
        const l = t.lage ?? {};
        gruppe.position.set(l.x ?? 0, (l.y ?? 0) + fl.y, l.z ?? 0);
        gruppe.rotation.y = ((l.drehung ?? 0) * Math.PI) / 180;

        const mat = new THREE.MeshBasicMaterial({ color: 0xf7f7f7, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
        const mesh = new THREE.Mesh(fl.geo, mat);
        mesh.renderOrder = 3;
        mesh.raycast = () => {};

        const kMat = netz.bestimmt === false
          ? new THREE.LineDashedMaterial({ color: KONTUR_HEX, dashSize: 1.5, gapSize: 1.0, toneMapped: false })
          : new THREE.LineBasicMaterial({ color: KONTUR_HEX, toneMapped: false });
        const kontur = new THREE.LineLoop(fl.konturGeo, kMat);
        if (netz.bestimmt === false) kontur.computeLineDistances();
        kontur.renderOrder = 4;
        kontur.raycast = () => {};

        gruppe.add(mesh, kontur);
        this.potentialGruppe.add(gruppe);
        this.streifenMeshes.push({ mesh, kontur, netzId: netz.id });
      }
    }

    // 4. Statische Warnringe für Überlast oder nicht gerechnete Teile
    this._warnungenBauen();
  }

  _warnungenBauen() {
    this._warnLeeren();
    const res = this.sim ?? this.w3.letztes;
    if (!res?.bauteile?.length) return;
    const fehlerIds = new Set((res.pruefungen ?? []).filter((p) => p.stufe === 'fehler' && p.bauteil).map((p) => p.bauteil));
    for (const b of res.bauteile) {
      const ueberlast = (b.auslastung ?? []).some((a) => a.anteil > 1) || fehlerIds.has(b.id);
      const nichtGerechnet = b.zustand === 'nicht_gerechnet';
      if (!ueberlast && !nichtGerechnet) continue;
      const g = this.w3.teile.get(b.id)?.g;
      if (!g) continue;
      const box = new THREE.Box3().setFromObject(g);
      if (box.isEmpty()) continue;
      const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      const r = Math.max(3.5, Math.hypot(sz.x, sz.z) / 2 + 1.4);
      const pts = [];
      for (let i = 0; i <= 36; i++) {
        const w = (i / 36) * Math.PI * 2;
        pts.push(new THREE.Vector3(c.x + Math.cos(w) * r, this.w3.flaechenHoehe(c) + 0.14, c.z + Math.sin(w) * r));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineDashedMaterial({ color: ueberlast ? 0xff3b30 : 0xff9500, dashSize: 1.6, gapSize: 1.1, toneMapped: false })
      );
      line.computeLineDistances();
      line.renderOrder = 5;
      line.raycast = () => {};
      this.warnGruppe.add(line);
    }
  }

  _aktuelleNetzeMeta() {
    if (this.sim?.netzeMeta?.length) return this.sim.netzeMeta;
    return Array.isArray(this.w3.letztes?.netze) ? this.w3.letztes.netze : [];
  }

  // Liefert Momentan-Spannungen und -Ströme zum aktuellen Zeitpunkt / Frequenz / OP
  momentanWerte() {
    const s = this.sim;
    if (s && s.zustand === 'nicht_konvergiert') return { netze: [], stroeme: {}, bezug: s.bezug, ungueltig: true };
    if (s && s.art === 'tran' && Array.isArray(s.zeit) && s.zeit.length) {
      const t = this.zeit;
      const netze = s.netzeMeta.map((n) => {
        const reihe = s.netzeReihen[n.id];
        const u = reihe ? interpoliereWert(s.zeit, reihe, t) : n.spannung;
        return { ...n, spannung: u };
      });
      const stroeme = {};
      for (const [k, reihe] of Object.entries(s.stroemeReihen)) {
        const v = interpoliereWert(s.zeit, reihe, t);
        if (v !== null) stroeme[k] = v;
      }
      return { netze, stroeme, bezug: s.bezug, ungueltig: false };
    }
    if (s && s.art === 'ac' && Array.isArray(s.frequenz) && s.frequenz.length) {
      const f = this.zeit; // Im AC-Modus hält zeit die gewählte Cursor-Frequenz in Hz
      const netze = s.netzeMeta.map((n) => {
        const ac = s.netzeAc[n.id];
        const u = ac ? interpoliereWert(s.frequenz, ac.betrag, f) : n.spannung;
        return { ...n, spannung: u };
      });
      const stroeme = {};
      for (const [k, ac] of Object.entries(s.stroemeAc)) {
        const v = interpoliereWert(s.frequenz, ac.betrag, f);
        if (v !== null) stroeme[k] = v;
      }
      return { netze, stroeme, bezug: s.bezug, ungueltig: false };
    }
    if (s && s.art === 'op') {
      return { netze: s.netzeMeta, stroeme: stroemeAusErgebnis(s), bezug: s.bezug, ungueltig: false };
    }
    const dc = this.w3.letztes;
    if (dc) {
      return { netze: Array.isArray(dc.netze) ? dc.netze : [], stroeme: stroemeAusErgebnis(dc), bezug: dc.bezug, ungueltig: dc.zustand === 'fehler' };
    }
    return { netze: [], stroeme: {}, bezug: null, ungueltig: true };
  }

  _pinStromIn(pf, stroeme) {
    const { art, id, pin, modell, b } = pf;
    if (art === 'leitung') return stroeme[id] ?? 0;
    const perPin = stroeme[`${id}.${pin}`];
    if (Number.isFinite(perPin)) return art === 'zuleitung' ? -perPin : perPin;
    const i = stroeme[id];
    if (!Number.isFinite(i)) return 0;

    let iIn = 0;
    if (modell === 'spannungsquelle' || modell === 'stromquelle') {
      // Quellenstrom laut VERTRAG.md 5.1 aus „+“ heraus (+I), in „−“ hinein (−I)
      iIn = pin === '+' ? -i : pin === '-' ? +i : 0;
    } else if (modell === 'taster') {
      const i1 = b?.pins?.['1'] || b?.pins?.['2'];
      iIn = (pin === '1' || pin === '2') ? +i : (pin === '3' || pin === '4') ? -i : 0;
      if (!i1) iIn = 0;
    } else if (modell === 'umschalter') {
      const aktiv = b?.zustand === 'b' ? 'B' : 'A';
      iIn = pin === 'C' ? +i : pin === aktiv ? -i : 0;
    } else {
      const pFirst = pin === '1' || pin === 'A' || pin === '+';
      const pSecond = pin === '2' || pin === 'K' || pin === '-';
      iIn = pFirst ? +i : pSecond ? -i : 0;
    }
    return art === 'zuleitung' ? -iIn : iIn;
  }

  aktualisiereDarstellung() {
    const { netze, stroeme, ungueltig } = this.momentanWerte();

    // ── Potential-Ebene (Streifen, Schienen, Leitungen) ──
    this.potentialGruppe.visible = this.spannungAktiv && !ungueltig && netze.length > 0;
    if (this.potentialGruppe.visible) {
      const skala = potentialSkala(netze);
      const netzMap = new Map(netze.map((n) => [n.id, n]));
      for (const sm of this.streifenMeshes) {
        const n = netzMap.get(sm.netzId);
        const f = potentialFarbe(n?.spannung, skala.uMax, n?.bestimmt !== false);
        sm.mesh.material.color.setHex(f.hex);
      }
      // Leitungs-Isolierung im Potential einfärben
      for (const [lid, { l, g }] of this.w3.leitungen.entries()) {
        if (!g) continue;
        const nVon = netze.find((n) => n.punkte?.includes(l.von)) ?? netze.find((n) => {
          const idx = l.von?.indexOf(':'); if (idx <= 0) return false;
          const t = this.w3.traeger.get(l.von.slice(0, idx))?.t;
          const sk = t && streifen(t, l.von.slice(idx + 1));
          return sk && n.punkte?.some((p) => p.startsWith(`${t.id}:`) && streifen(t, p.slice(t.id.length + 1)) === sk);
        });
        const f = potentialFarbe(nVon?.spannung, skala.uMax, nVon ? nVon.bestimmt !== false : false);
        g.traverse((o) => {
          if (!o.isMesh || !o.userData.isolierung) return;
          if (!o.userData._origMat) o.userData._origMat = o.material;
          if (!o.userData._potMat) o.userData._potMat = new THREE.MeshBasicMaterial({ color: f.hex, toneMapped: false });
          else o.userData._potMat.color.setHex(f.hex);
          o.material = o.userData._potMat;
        });
      }
    } else {
      // Originalfarben der Leitungen zurücksetzen
      for (const { g } of this.w3.leitungen.values()) {
        g?.traverse((o) => {
          if (o.isMesh && o.userData.isolierung && o.userData._origMat) {
            o.material = o.userData._origMat;
          }
        });
      }
    }

    // ── LEDs leuchten zum aktuellen Zeitpunkt (auch im Zeitverlauf) ──
    if (!ungueltig && this.sim) {
      for (const { teil, g, e: k } of this.w3.teile.values()) {
        if (!g.userData.leuchten) continue;
        const i = stroeme[teil.id] ?? 0;
        const max = Number(teil.werte?.I_max?.wert ?? k?.werte?.I_max?.wert) || 0.02;
        g.userData.leuchten(i > 0 ? i / max : 0);
      }
    }

    // ── Strompfade aktualisieren (Leitungen, Beine + Streifen-KCL) ──
    this._streifenPfade = [];
    if (this.stromAktiv && !ungueltig && this.w3.aufbau) {
      for (const seg of streifenStroeme(this.w3.aufbau, stroeme)) {
        if (Math.abs(seg.strom) < STROM_I_MIN) continue;
        const pA = this.w3.punkt(seg.von), pB = this.w3.punkt(seg.nach);
        if (!pA || !pB) continue;
        const pfad = pfadBauen([
          { x: pA.x, y: pA.y + Y_STROM_STREIFEN, z: pA.z },
          { x: pB.x, y: pB.y + Y_STROM_STREIFEN, z: pB.z },
        ]);
        if (pfad) this._streifenPfade.push({ pfad, i: seg.strom, phase: 0 });
      }
      for (const pf of this.pfade) {
        pf.i = this._pinStromIn(pf, stroeme);
      }
    } else {
      for (const pf of this.pfade) pf.i = 0;
    }

    this._instanzenSchreiben();
    this.w3.render();
  }

  _alleAktivenPfade() {
    if (!this.stromAktiv) return [];
    const liste = [];
    for (const pf of this.pfade) if (Math.abs(pf.i) >= STROM_I_MIN) liste.push(pf);
    for (const sf of this._streifenPfade ?? []) if (Math.abs(sf.i) >= STROM_I_MIN) liste.push(sf);
    return liste;
  }

  _instanzenSchreiben() {
    const aktiv = this._alleAktivenPfade();
    if (!aktiv.length) {
      this.punktKern.count = 0; this.punktKontur.count = 0;
      this.schweifKern.count = 0; this.schweifKontur.count = 0;
      this.pfeilKern.count = 0; this.pfeilKontur.count = 0;
      return;
    }
    let bedarf = 0;
    for (const pf of aktiv) bedarf += Math.max(1, Math.floor(pf.pfad.L / STROM_ABSTAND_MM) + 1);
    if (bedarf > this.kapazitaet) {
      let neu = this.kapazitaet;
      while (neu < bedarf) neu *= 2;
      this._allokieren(neu);
    }

    const obj = this._obj, dir = this._dir, quat = this._quat;
    let n = 0;
    for (const pf of aktiv) {
      const v = stromTempo(pf.i);
      const sgn = pf.i >= 0 ? 1 : -1;
      const abstand = STROM_ABSTAND_MM;
      const start = ((pf.phase % abstand) + abstand) % abstand;
      const schweifSkala = 0.45 + 0.75 * Math.min(1, Math.abs(v) / 48);

      for (let s = start; s <= pf.pfad.L; s += abstand) {
        if (n >= this.kapazitaet) break;
        const q = pfadAbfragen(pf.pfad, s);
        dir.set(q.tx * sgn, q.ty * sgn, q.tz * sgn).normalize();
        quat.setFromUnitVectors(ACHSE_Y, dir);

        if (this.reduziert) {
          obj.position.set(q.x, q.y, q.z);
          obj.quaternion.copy(quat);
          obj.scale.set(1, 1, 1);
          obj.updateMatrix();
          this.pfeilKern.setMatrixAt(n, obj.matrix);
          this.pfeilKontur.setMatrixAt(n, obj.matrix);
        } else {
          obj.position.set(q.x, q.y, q.z);
          obj.quaternion.identity();
          obj.scale.set(1, 1, 1);
          obj.updateMatrix();
          this.punktKern.setMatrixAt(n, obj.matrix);
          this.punktKontur.setMatrixAt(n, obj.matrix);

          // Schweif weist in Gegenrichtung (−dir) vom Punkt weg
          const schwLen = 0.75 * schweifSkala;
          obj.position.set(q.x - dir.x * schwLen, q.y - dir.y * schwLen, q.z - dir.z * schwLen);
          obj.quaternion.copy(quat);
          obj.scale.set(1, schweifSkala, 1);
          obj.updateMatrix();
          this.schweifKern.setMatrixAt(n, obj.matrix);
          this.schweifKontur.setMatrixAt(n, obj.matrix);
        }
        n++;
      }
    }

    if (this.reduziert) {
      this.punktKern.count = 0; this.punktKontur.count = 0;
      this.schweifKern.count = 0; this.schweifKontur.count = 0;
      this.pfeilKern.count = n; this.pfeilKontur.count = n;
      this.pfeilKern.instanceMatrix.needsUpdate = true;
      this.pfeilKontur.instanceMatrix.needsUpdate = true;
    } else {
      this.pfeilKern.count = 0; this.pfeilKontur.count = 0;
      this.punktKern.count = n; this.punktKontur.count = n;
      this.schweifKern.count = n; this.schweifKontur.count = n;
      this.punktKern.instanceMatrix.needsUpdate = true;
      this.punktKontur.instanceMatrix.needsUpdate = true;
      this.schweifKern.instanceMatrix.needsUpdate = true;
      this.schweifKontur.instanceMatrix.needsUpdate = true;
    }
  }

  _mussAnimieren() {
    if (globalThis.document?.hidden) return false;
    if (this.reduziert) return false;
    if (!this.stromAktiv && !this.spielt) return false;
    const istTran = this.sim?.art === 'tran' && Array.isArray(this.sim.zeit) && this.sim.zeit.length > 1;
    if (istTran && this.spielt) return true;
    return this.stromAktiv && this._alleAktivenPfade().length > 0;
  }

  _schleifePruefen() {
    const soll = this._mussAnimieren();
    this.w3.r.shadowMap.autoUpdate = !soll;
    if (soll && !this._raf) {
      this._letzterTick = performance.now();
      const tick = (jetzt) => {
        if (!this._mussAnimieren()) { this._raf = null; this.w3.r.shadowMap.autoUpdate = true; return; }
        const dt = Math.min(STROM_DT_MAX, Math.max(0, (jetzt - this._letzterTick) / 1000));
        this._letzterTick = jetzt;

        if (this.sim?.art === 'tran' && this.spielt && this.sim.zeit?.length > 1) {
          const t0 = this.sim.zeit[0], tEnd = this.sim.zeit.at(-1);
          let tNeu = this.zeit + dt / this.zeitlupe;
          if (tNeu > tEnd) tNeu = t0;
          this.zeit = tNeu;
          this.aktualisiereDarstellung();
          this._onBeiZeit?.(this.zeit);
        }

        // Phasen-Akkumulatoren der Strompunkte fortschreiben
        for (const pf of this.pfade) {
          const v = stromTempo(pf.i);
          if (v !== 0) pf.phase = (pf.phase + v * dt) % STROM_ABSTAND_MM;
        }
        for (const sf of this._streifenPfade ?? []) {
          const v = stromTempo(sf.i);
          if (v !== 0) sf.phase = (sf.phase + v * dt) % STROM_ABSTAND_MM;
        }
        this._instanzenSchreiben();
        this.w3.render();
        this._raf = requestAnimationFrame(tick);
      };
      this._raf = requestAnimationFrame(tick);
    } else if (!soll && this._raf) {
      this._stopp();
    }
  }

  _stopp() {
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = null; }
    this.w3.r.shadowMap.autoUpdate = true;
  }
}

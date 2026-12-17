// Bühne für 3D-Modelle im Bereich Bauteile: die Bühne der Assets (public/ke/assets-buehne.js, byte-gleich aus der Vorlage) mit den
// Fassungen und den Beschriftungen an den Ankern aus dem Eintrag <modell>.asset.json. Die Beschriftungen legt marken() wie im Bereich Assets
// (public/bereiche/assets.js) links, rechts und oben ohne Überschneidung an. Die Bedienung aus dem Code eines Bauteils gibt es nur in der Modellsammlung.
import { esc } from '../gemeinsam.js';
import { modellLader } from '../stl.js';

export class ModellBuehne {
  constructor() { this.B = null; this.nr = 0; this.a = null; this.huelle = null; this.anker = true; }
  // Modell a (Eintrag aus GET /api/app/assets) mit der Fassung fid in die Hülle (.b-buehne mit .b-marken und .b-meldung). Ergebnis: Kennung der Fassung oder null
  async zeige(huelle, a, fid) {
    const mein = ++this.nr; this.a = a; this.huelle = huelle;
    if (!this.B) {
      const [{ Buehne }, THREE] = await Promise.all([import('../ke/assets-buehne.js'), import('three')]);
      if (!this.B) { this.B = new Buehne(); this.B.gltf = this.B.loader; this.B.THREE = THREE; this.B.beiBild = () => this.marken(); }   // B.gltf: GLTFLoader, für .stl kommt modellLader davor
    }
    if (mein !== this.nr || !huelle.isConnected) return null;
    const B = this.B, e = a.eintrag ?? {}, F = e.fassungen?.length ? e.fassungen : [{ id: 'haupt', name: 'Modell', glb: a.datei }], f = F.find((x) => x.id === fid) ?? F[0];
    if (B.el.parentNode !== huelle) huelle.prepend(B.el);
    B.groesse(); this.meldung('Das Modell lädt …');
    B.loader = modellLader(B.gltf, B.THREE, { farbe: e.farbe ?? undefined });
    if (B.zuletzt !== a.id) { B.asset = null; B.zuletzt = a.id; }   // neue Kamera je Modell (die Bühne merkt sich sonst nur den Ordner)
    try { await B.zeige({ id: a.id, name: a.name, buehne: Object.keys(e.buehne ?? {}).length ? e.buehne : null, fassungen: F }, f, Math.round(a.geaendert), a.wurzel); }
    catch (x) { if (mein === this.nr) this.meldung(`<b>Das Modell lässt sich nicht laden</b>${esc(x.message)}`); return null; }
    if (mein !== this.nr) return null;
    this.meldung(null); B.groesse(); B.render(); return f.id;
  }
  meldung(html) { const m = this.huelle?.querySelector('.b-meldung'); if (!m) return; m.hidden = !html; m.innerHTML = html ?? ''; }
  ankerZeigen(an) { this.anker = an; this.marken(); }
  weg() { this.nr++; this.a = null; if (this.B?.jetzt) this.B.jetzt.wurzel.visible = false; this.B?.el.remove(); this.huelle = null; }
  marken() {
    const o = this.huelle?.querySelector('.b-marken'), B = this.B, M = this.a?.eintrag?.marken ?? []; if (!o) return;
    if (!this.anker || !M.length || !B?.jetzt) { o.innerHTML = ''; return; }
    const { punkte, rahmen } = B.punkte(M); if (!rahmen || !punkte.length) { o.innerHTML = ''; return; }
    const { W: bw, H: bh, x0, x1, y0 } = rahmen, mittex = (x0 + x1) / 2, links = Math.max(16, x0 - 56), re0 = Math.min(bw - 16, x1 + 56), oben = 86, unten = bh - 40;
    const spalte = (l) => { l.sort((p, q) => p.y - q.y); let y = oben - 30; for (const p of l) { p.ly = Math.max(p.y, y + 30); y = p.ly; } let b = unten + 30; for (const p of [...l].reverse()) { p.ly = Math.min(p.ly, b - 30); b = p.ly; } };
    const ob = punkte.filter((p) => p.seite === 'oben'), rest = punkte.filter((p) => p.seite !== 'oben');
    const li = rest.filter((p) => (p.seite ? p.seite === 'links' : p.x < mittex)), re = rest.filter((p) => !li.includes(p)); spalte(li); spalte(re);
    ob.sort((p, q) => p.x - q.x); { let x = -1e9; const zy = Math.max(oben - 8, y0 - 26); for (const p of ob) { p.lx = Math.max(p.x, x + 92); x = p.lx; p.ly = zy; } }
    const breit = (t) => String(t).length * 7.2 + 16;
    for (const p of li) p.lr = Math.max(links, 16 + breit(p.text));
    for (const p of re) p.ll = Math.min(re0, bw - 16 - breit(p.text));
    for (const p of ob) { const h = breit(p.text) / 2; p.lx = Math.min(Math.max(p.lx, 16 + h), bw - 16 - h); }
    o.innerHTML = `<svg class="b-linien" viewBox="0 0 ${bw} ${bh}">${[...li.map((p) => [p, p.lr]), ...re.map((p) => [p, p.ll]), ...ob.map((p) => [p, p.lx])].map(([p, lx]) => `<line x1="${p.x}" y1="${p.y}" x2="${lx}" y2="${p.ly}"/><circle cx="${p.x}" cy="${p.y}" r="2.6"/>`).join('')}</svg>`
      + li.map((p) => `<span class="b-marke" style="right:${bw - p.lr}px;top:${p.ly}px">${esc(p.text)}</span>`).join('') + re.map((p) => `<span class="b-marke" style="left:${p.ll}px;top:${p.ly}px">${esc(p.text)}</span>`).join('')
      + ob.map((p) => `<span class="b-marke" style="left:${p.lx}px;top:${p.ly}px;translate:-50% 0">${esc(p.text)}</span>`).join('');
  }
}

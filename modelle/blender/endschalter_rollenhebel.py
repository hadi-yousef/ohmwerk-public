# Endschalter mit Rollenhebel (Subminiatur-Mikroschalter SPDT, Bauform Omron SS mit Scharnier-Rollenhebel) als Blender-Modell für Ohmwerk.
# Direktaufruf:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/endschalter_rollenhebel.py
# schreibt bauteile/modelle/endschalter-rollenhebel/rollenhebel.glb; fuer_ohmwerk() liefert (wurzel, sammlung) für modelle/blender/bauen.py.
#
# Quellen der Maße:
#   [SS]     Omron SS Subminiature Basic Switch, Datenblatt (en-ss.pdf), S. 6 „Hinge roller lever SS-5GL2“ (Einheit mm, ohne Angabe ±0,4):
#            Gehäuse 19,8 lang, 6,4 dick, 10,2 hoch (zur Rollenseite 9,5), zwei Befestigungslöcher Ø 2,35 im Abstand 9,5 ± 0,1,
#            das erste 5,1 vom Ende, Mitte 2,5 über der Unterkante, Augen 2,9 um die Lochmitte; drei Lötfahnen 0,5 × 3,2 mit Ø 1,6 bei
#            1,6 / 1,6 + 8,8 / 1,6 + 8,8 + 7,3 vom Ende, Fahnenende 6,4 unter der Lochmitte; Edelstahlhebel t = 0,3, Rolle Ø 4,8 × 3,2,
#            Rollenmitte 14,5 hinter dem ersten Loch, Betätigungsstellung OP 14,5 ± 0,8, Ruhestellung FP max. 19,3 (Rollenoberkante über der
#            Lochmitte). S. 5 „Pin plunger SS-5“: Stößel OP 8,4 ± 0,5 über der Lochmitte.
#   [Foto]   Produktbild des Händlers zum 35er-Set (nicht veröffentlicht): gleiche Bauform (schwarzes Gehäuse, zwei Löcher,
#            drei Lötfahnen, Scharnierhebel aus Blech), rote Rolle und roter Stößel, Prägung „NC“ an der Fahne auf der Rollenseite, „NO“ an
#            der mittleren, COM am Hebelgelenk.
#   [Modell] Abgeleitet: Hebel in Ruhestellung um 16,5° gegenüber der Betätigungsstellung gedreht, damit die Rollenoberkante bei FP max. 19,3
#            über der Lochmitte liegt (gezeichnete Ruhestellung des Datenblatts, ergibt die größte Höhe für die Kollisionsprüfung); der Stößel
#            reicht bis an den Hebel. Gelenkpunkt, Gabel und Hebelbreite 3,6 aus der Zeichnung abgegriffen (Maßstab über 19,8 mm).
#            Das Exemplar ist nicht mit dem Messschieber gemessen.
#
# Rahmen (Blender, mm): x längs vom Hebelgelenk (x = 0) zur Rollenseite (x = 19,8), y quer (Dicke 6,4 um y = 0), z nach oben,
#   Unterkante des Gehäuses bei z = 0 (Augen bis −0,4, Fahnen bis −3,9). glTF (export_yup): x bleibt, z wird y, y wird −z.
import bmesh, bpy, math, os, sys
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path: sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import Netz, _bm, _kanten, _leer, _m

# ============================== Maße in mm ==============================
LAENGE = 19.8                    # [SS] Gehäuselänge
DICKE = 6.4                      # [SS] Gehäusedicke
HOEHE_GELENK = 10.2              # [SS] Höhe auf der Seite des Hebelgelenks
HOEHE_ROLLE = 9.5                # [SS] Höhe zur Rollenseite
STUFE_X = (9.0, 9.8)             # [Modell] Übergang 10,2 → 9,5 nach der Zeichnung
LOECHER_X = (5.1, 5.1 + 9.5)     # [SS] Befestigungslöcher, 9,5 ± 0,1 auseinander
LOCH_Z = 2.5                     # [SS] Lochmitte über der Unterkante
LOCH_D = 2.35                    # [SS] Ø 2,35 (+0,075 / −0,05)
AUGE_R = 2.9                     # [SS] Unterkante der Augen 2,9 unter der Lochmitte (0,4 unter dem Gehäuse)
ECKE_R = 0.8                     # [Modell] gerundete Ecke am Hebelgelenk

FAHNEN = (('COM', 1.6), ('NO', 1.6 + 8.8), ('NC', 1.6 + 8.8 + 7.3))   # [SS][Foto] Lötfahnen: Name, Mitte x
FAHNE_DICKE = 0.5                # [SS]
FAHNE_BREITE = 3.2               # [SS]
FAHNE_ENDE_Z = LOCH_Z - 6.4      # [SS] Fahnenende 6,4 unter der Lochmitte → −3,9
FAHNE_LOCH_Z = LOCH_Z - 5.06     # [Modell] Ø 1,6 nahe dem Fahnenende (Zeichnung)
FAHNE_LOCH_D = 1.6               # [SS]

GELENK = (3.0, 10.85)            # [Modell] Drehpunkt des Hebels (Zeichnung)
STOESSEL_X = 7.1                 # [Modell] Mitte des Stößels (Zeichnung)
STOESSEL_OP_Z = LOCH_Z + 8.4     # [SS] Stößel in Betätigungsstellung 8,4 über der Lochmitte = 10,9
HEBEL_T = 0.3                    # [SS] Edelstahl t = 0,3
HEBEL_BREITE = 3.6               # [Modell] Breite des Blechs (Zeichnung, Seitenansicht)
HEBEL_ENDE_X = 17.9              # [Modell] Ende des geraden Blechs vor der Gabel (Betätigungsstellung)
ROLLE_D, ROLLE_B = 4.8, 3.2      # [SS] Rolle Ø 4,8 × 3,2
ROLLE_OP = (LOECHER_X[0] + 14.5, LOCH_Z + 14.5 - ROLLE_D / 2)   # [SS] Rollenmitte in Betätigungsstellung (x 19,6; z 14,6)
FP_MAX = 19.3                    # [SS] Ruhestellung: Rollenoberkante max. 19,3 über der Lochmitte


def _ruhewinkel():
    """Drehung des Hebels von OP nach FP um das Gelenk, so dass die Rollenoberkante bei FP max. liegt."""
    dx, dz = ROLLE_OP[0] - GELENK[0], ROLLE_OP[1] - GELENK[1]
    r, phi = math.hypot(dx, dz), math.atan2(dz, dx)
    ziel = LOCH_Z + FP_MAX - ROLLE_D / 2 - GELENK[1]
    return math.asin(ziel / r) - phi


ALPHA = _ruhewinkel()


def _dreh(x, z, a=None):
    """Punkt (x, z) der Betätigungsstellung um das Gelenk in die Ruhestellung drehen."""
    a = ALPHA if a is None else a
    dx, dz = x - GELENK[0], z - GELENK[1]
    return (GELENK[0] + dx * math.cos(a) - dz * math.sin(a), GELENK[1] + dx * math.sin(a) + dz * math.cos(a))


# ============================== Materialien ==============================
def _materialien():
    M = {}
    M['gehaeuse'], _ = _m('ES_Gehaeuse', farbe=BK.rgb('#141417'), rau=0.55, spec=0.35)
    M['hebel'], _ = _m('ES_Edelstahl', farbe=BK.rgb('#c9ccd1'), metall=1.0, rau=0.28)
    M['rolle'], _ = _m('ES_Rolle_Rot', farbe=BK.rgb('#c8232b'), rau=0.42, spec=0.45)
    M['achse'], _ = _m('ES_Achse', farbe=BK.rgb('#b9bdc3'), metall=1.0, rau=0.3)
    M['fahne'], _ = _m('ES_Fahne_Zinn', farbe=BK.rgb('#d6d7d3'), metall=1.0, rau=0.3)
    return M


# ============================== Hilfen ==============================
def _flaeche_mit_loechern(umriss, loecher, tiefe, abbildung):
    """2D-Umriss (a, b) mit runden Löchern [(a, b, r)] als Platte der Dicke tiefe; abbildung(a, b, w) → (x, y, z) muss eine Drehung sein."""
    cu = bpy.data.curves.new('tmp_es', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = tiefe / 2; cu.resolution_u = 1
    def spline(pts):
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, (a, b) in zip(sp.points, pts): p.co = (a, b, 0, 1)
        sp.use_cyclic_u = True
    spline(umriss)
    for a, b, r in loecher:
        spline([(a + r * math.cos(2 * math.pi * j / 24), b + r * math.sin(2 * math.pi * j / 24)) for j in range(24)])
    ob = bpy.data.objects.new('tmp_es', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(me)
    for v in bm.verts: v.co = Vector(abbildung(v.co.x, v.co.y, v.co.z))
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    return bm


def _bogen(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * k / n), cz + r * math.sin(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]


def _huelle(punkte):
    """Konvexe Hülle (gegen den Uhrzeigersinn) für die Gabelbleche."""
    p = sorted(set((round(a, 6), round(b, 6)) for a, b in punkte))
    def kreuz(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    unten, oben = [], []
    for q in p:
        while len(unten) >= 2 and kreuz(unten[-2], unten[-1], q) <= 0: unten.pop()
        unten.append(q)
    for q in reversed(p):
        while len(oben) >= 2 and kreuz(oben[-2], oben[-1], q) <= 0: oben.pop()
        oben.append(q)
    return unten[:-1] + oben[:-1]


def _platte_xz(netz, poly, y0, y1, mat, r=0.0):
    """Vieleck in der x-z-Ebene von y0 bis y1 (Gabelbleche, Hebel)."""
    netz.prisma(poly, y0, y1, mat, ebene='xz', r=r)


# ============================== Teile ==============================
def _gehaeuse(M, wurzel, samm):
    """Eigener Knoten 'Gehaeuse': 19,8 × 6,4 mm, Höhe 10,2 / 9,5 mit Stufe, zwei Löcher Ø 2,35 mit Augen bis 0,4 unter der Unterkante."""
    u = [(0.0, 0.0)]
    for hx in LOECHER_X:
        w = math.sqrt(AUGE_R ** 2 - LOCH_Z ** 2)                      # Auge schneidet die Unterkante bei hx ± 1,47
        a0, a1 = math.atan2(-LOCH_Z, -w), math.atan2(-LOCH_Z, w)
        u += _bogen(hx, LOCH_Z, AUGE_R, a0, a1, 12)
    u += [(LAENGE, 0.0), (LAENGE, HOEHE_ROLLE - 0.3)]
    u += _bogen(LAENGE - 0.3, HOEHE_ROLLE - 0.3, 0.3, 0.0, math.pi / 2, 4)[1:]
    u += [(STUFE_X[1], HOEHE_ROLLE), (STUFE_X[0], HOEHE_GELENK), (ECKE_R, HOEHE_GELENK)]
    u += _bogen(ECKE_R, HOEHE_GELENK - ECKE_R, ECKE_R, math.pi / 2, math.pi, 6)[1:]
    loecher = [(hx, LOCH_Z, LOCH_D / 2) for hx in LOECHER_X]
    bm = _flaeche_mit_loechern(u, loecher, DICKE, lambda a, b, w: (a, -w, b))
    _kanten(bm, 0.12, 1, 60)
    n = Netz('Gehaeuse'); n.dazu(bm, 'gehaeuse')
    return n.objekt(M, wurzel, samm, winkel=40)


def _loetfahnen(M, wurzel, samm):
    """Eigener Knoten 'Loetfahnen': drei Fahnen 0,5 × 3,2 mm mit Loch Ø 1,6, von innen bis 3,9 mm unter die Unterkante."""
    n = Netz('Loetfahnen'); hb = FAHNE_BREITE / 2; f = 0.35
    for _, fx in FAHNEN:
        umriss = [(-hb, 1.2), (-hb, FAHNE_ENDE_Z + f), (-hb + f, FAHNE_ENDE_Z), (hb - f, FAHNE_ENDE_Z), (hb, FAHNE_ENDE_Z + f), (hb, 1.2)]
        bm = _flaeche_mit_loechern(umriss, [(0.0, FAHNE_LOCH_Z, FAHNE_LOCH_D / 2)], FAHNE_DICKE, lambda a, b, w, fx=fx: (fx + w, a, b))
        n.dazu(bm, 'fahne')
    return n.objekt(M, wurzel, samm, winkel=50)


def _hebel_und_rolle(M, wurzel, samm):
    """Knoten 'Hebel' (Edelstahlblech mit Gelenklasche und Gabel) und 'Rolle' (Ø 4,8 × 3,2 mit Achse), in Ruhestellung gedreht."""
    h = Netz('Hebel'); hb = HEBEL_BREITE / 2; z0 = STOESSEL_OP_Z; z1 = z0 + HEBEL_T
    # gerades Blech vom Gelenk bis vor die Gabel, Gelenklasche taucht ins Gehäuse
    blech = [(GELENK[0] - 0.45, z0), (HEBEL_ENDE_X, z0), (HEBEL_ENDE_X, z1), (GELENK[0] - 0.15, z1)]
    lasche = [(GELENK[0] - 0.45, z0 - 1.3), (GELENK[0] - 0.15, z0 - 1.3), (GELENK[0] - 0.15, z1), (GELENK[0] - 0.45, z1)]
    for poly in (blech, lasche):
        h.prisma([_dreh(x, z) for x, z in poly], -hb, hb, 'hebel', ebene='xz', r=0.0)
    # Gabel: zwei Bleche vom Blechende bis um die Achse, außen an der Rolle
    rx, rz = ROLLE_OP; gabel = _huelle([(HEBEL_ENDE_X - 1.2, z0), (HEBEL_ENDE_X, z0), (HEBEL_ENDE_X, z1), (HEBEL_ENDE_X - 1.2, z1)]
                                       + _bogen(rx, rz, 1.25, 0, 2 * math.pi, 20)[:-1])
    for y0 in (ROLLE_B / 2 + 0.1, -(ROLLE_B / 2 + 0.1 + HEBEL_T)):
        h.prisma([_dreh(x, z) for x, z in gabel], y0, y0 + HEBEL_T, 'hebel', ebene='xz', r=0.0)
    # Steg zwischen Blech und Gabelblechen (Biegung)
    steg = [(HEBEL_ENDE_X - 1.2, z0), (HEBEL_ENDE_X, z0), (HEBEL_ENDE_X, z1), (HEBEL_ENDE_X - 1.2, z1)]
    h.prisma([_dreh(x, z) for x, z in steg], -(ROLLE_B / 2 + 0.1 + HEBEL_T), ROLLE_B / 2 + 0.1 + HEBEL_T, 'hebel', ebene='xz', r=0.0)
    h.objekt(M, wurzel, samm, winkel=30)

    r = Netz('Rolle'); ax, az = _dreh(rx, rz); rr = ROLLE_D / 2
    prof = [(0.35, -ROLLE_B / 2), (rr - 0.25, -ROLLE_B / 2), (rr, -ROLLE_B / 2 + 0.25), (rr, ROLLE_B / 2 - 0.25), (rr - 0.25, ROLLE_B / 2), (0.35, ROLLE_B / 2)]
    v, f = [], []; seg = 32
    for i, (ra, yy) in enumerate(prof):
        for j in range(seg):
            ph = 2 * math.pi * j / seg; v.append((ax + ra * math.cos(ph), yy, az + ra * math.sin(ph)))
    for i in range(len(prof) - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg; f.append((a, a + seg, b + seg, b))
    for j in range(seg):   # Innenwand zur Achse schließen
        a, b = (len(prof) - 1) * seg + j, (len(prof) - 1) * seg + (j + 1) % seg; f.append((a, j, (j + 1) % seg, b))
    bm = _bm(v, f); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); r.dazu(bm, 'rolle')
    # Achse mit Nietköpfen außen an den Gabelblechen
    ay = ROLLE_B / 2 + 0.1 + HEBEL_T + 0.25
    v, f = [], []
    for yy, ra in ((-ay, 0.55), (-ay + 0.25, 0.55), (-ay + 0.25, 0.38), (ay - 0.25, 0.38), (ay - 0.25, 0.55), (ay, 0.55)):
        for j in range(seg):
            ph = 2 * math.pi * j / seg; v.append((ax + ra * math.cos(ph), yy, az + ra * math.sin(ph)))
    for i in range(5):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg; f.append((a, a + seg, b + seg, b))
    f.append(tuple(range(seg))); f.append(tuple(5 * seg + j for j in range(seg - 1, -1, -1)))
    bm = _bm(v, f); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)); r.dazu(bm, 'achse')
    return r.objekt(M, wurzel, samm, winkel=40)


def _stoessel(M, wurzel, samm):
    """Knoten 'Stoessel': roter Stößel 1,9 × 2,4 mm, reicht in Ruhestellung bis an den Hebel."""
    n = Netz('Stoessel')
    # Unterkante des Blechs über dem Stößel in Ruhestellung
    gx, gz = _dreh(STOESSEL_X, STOESSEL_OP_Z)
    n.quader(STOESSEL_X - 0.95, STOESSEL_X + 0.95, -1.2, 1.2, HOEHE_GELENK - 0.6, gz - 0.01, 'rolle', r=0.15, seg=2)
    return n.objekt(M, wurzel, samm, winkel=40)


# ============================== Hauptaufbau & Export ==============================
def baue(name='Endschalter_Rollenhebel', sammlung=None):
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung: S.collection.children.link(samm)
    M = _materialien()
    wurzel = bpy.data.objects.new(name, None); samm.objects.link(wurzel); wurzel.empty_display_size = 0.005
    _gehaeuse(M, wurzel, samm)
    _loetfahnen(M, wurzel, samm)
    _stoessel(M, wurzel, samm)
    _hebel_und_rolle(M, wurzel, samm)
    # Anker der Zuleitungen in den Löchern der Lötfahnen, dazu die Lochmitten für die Prüfung des Lochabstands
    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.002)
    for pin, fx in FAHNEN:
        _leer('ANKER_' + pin, gr, samm, (fx, 0.0, FAHNE_LOCH_Z))
    for i, hx in enumerate(LOECHER_X, 1):
        _leer(f'LOCH_{i}', gr, samm, (hx, 0.0, LOCH_Z))
    return wurzel, samm


def fuer_ohmwerk():
    return baue()


def exportiere(ziel_glb=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _, samm = fuer_ohmwerk()
    projekt = os.path.dirname(os.path.dirname(HIER))
    basis = os.environ.get('ZIEL') or os.path.join(projekt, 'bauteile', 'modelle')
    glb = ziel_glb or os.path.join(basis, 'endschalter-rollenhebel', 'rollenhebel.glb')
    os.makedirs(os.path.dirname(glb), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in samm.objects:
        if ob.type != 'LIGHT': ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=glb, export_format='GLB', use_selection=True, export_apply=True,
        export_extras=False, export_lights=False, export_cameras=False,
        export_animations=False, export_image_format='AUTO', export_yup=True,
    )
    print('GLB', glb, os.path.getsize(glb), 'Ruhewinkel', round(math.degrees(ALPHA), 2), flush=True)
    return glb


if __name__ == '__main__':
    exportiere()

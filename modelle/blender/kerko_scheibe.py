# Keramik-Scheibenkondensatoren (NIC Components NCD Series Class II/III, 50/100 V) als Blender-Modelle für Ohmwerk.
# Bauen der 8 belegten Scheibenwerte (100 pF bis 47 nF):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/kerko_scheibe.py
#
# Rahmen von Ohmwerk:
#   - Pin „1“ im Ursprung (0, 0, 0), Pin „2“ bei (5,08, 0, 0) auf der Trägeroberfläche (2 Raster = 5,08 mm).
#   - Scheiben-Mitte bei cx = 2,54 mm, cy = 0, Unterkante des runden Scheibenrands auf z0 = 3,2 mm über dem Träger
#     (wie teile3d.js kerko), Tropfenschultern an den Beinen bis 2,0 mm darunter (z = 1,2 mm, Coating Run-down 2 mm max.
#     laut NIC NCD S. 2), Beinabstand am Tropfen P = 5,0 mm (.200LS), Draht Ø 0,6 mm weich ins 5,08-mm-Raster bis z = −3,0 mm.
#   - Ocker-orange getauchte Keramikscheibe (Ø 6,0 bzw. 7,0 mm, Dicke 3,0 mm innerhalb 2–4 mm laut NIC NCD S. 2)
#     mit dunkelbraunem Aufdruck (101 … 473) aus der Schrift Inter (liegt Blender bei, SIL OFL 1.1) auf der Vorderseite.
import bmesh, bpy, math, os, sys
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path:
    sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import Netz, _bm, _leer, _m

PROJEKT = os.path.dirname(os.path.dirname(HIER))
ZIEL = os.environ.get('ZIEL') or os.path.join(PROJEKT, 'bauteile', 'modelle')

PIN_RASTER = 2.54                # [Norm] Steckbrett-Raster 2,54 mm
DX_RASTER = 2                    # [Katalog] Pin 2 bei dx = 2 (5,08 mm)
LEAD_SPACING = 5.0               # [Datenblatt] NIC NCD Series, S. 2: Lead Spacing 5,0 ± 0,8 mm (.200LS)
DRAHT_D = 0.6                    # [Datenblatt] NIC NCD Series, S. 2: Lead Diameter 0,6 mm
SCHEIBE_DICKE = 3.0              # [Datenblatt] NIC NCD Series, S. 2: Body Thickness 2–4 mm (Mitte 3,0 mm)
TROPFEN_LAENGE = 2.0             # [Datenblatt] NIC NCD Series, S. 2: Coating Run-down 2,0 mm max.
Z_SCHEIBE_UNTEN = 3.2            # [Modellmaß] Unterkante des Scheibenrands über dem Träger (wie teile3d.js kerko)
Z_STECK_TIEF = -3.0              # [Modellmaß] Einstecktiefe im Träger (wie leitung.js TIEF = 3 mm)
SEG_SCHEIBE = 48                 # Vielfaches von 4: Achsextrema treffen exakt ±D/2

# 9 über NIC Components NCD Series Class II/III, S. 2 (50/100 Vdc) belegte Werte aus dem 15-Werte-Sortiment:
# wert: (D_max_mm, aufdruck)
FASSUNGEN = {
    '100p': (6.0, '101'),
    '220p': (6.0, '221'),
    '330p': (6.0, '331'),
    '680p': (6.0, '681'),
    '1n':   (6.0, '102'),
    '4n7':  (6.0, '472'),
    '10n':  (7.0, '103'),
    '47n':  (7.0, '473'),
    '100n': (8.0, '104'),
}


def _materialien():
    M = {}
    M['tauchlack'], _ = _m('Kerko_Tauchlack', farbe=BK.rgb('#d47e28'), rau=0.40, coat=0.16, coat_rau=0.24, spec=0.44)
    M['druck'], _ = _m('Kerko_Druck', farbe=BK.rgb('#28160b'), rau=0.58, spec=0.25)
    M['draht'], _ = _m('Kerko_Draht', farbe=BK.rgb('#d8dad8'), metall=1.0, rau=0.22)
    return M


def _halb_dicke(r, R):
    """Halbe Dicke |y| der getauchten Scheibe in Abhängigkeit vom Radialabstand r <= R."""
    u = min(1.0, max(0.0, r / R))
    return 0.5 * SCHEIBE_DICKE * math.sqrt(max(0.0, 1.0 - (u ** 3.2)))


def _scheibe(M, wurzel, samm, cx, cz, D):
    """Getauchte Keramikscheibe als Drehkörper um die y-Achse mit exaktem Maß [D, D, 3,0] in glTF."""
    R = D / 2.0
    # Profil in (y, r) von vorn (y = -1,5, r = 0) über den abgerundeten Äquator (y = 0, r = R) nach hinten (y = +1,5, r = 0)
    n_halb = 12
    ringe = []   # Liste aus (r, y) für r > 0, Pole werden separat geschlossen
    for k in range(1, n_halb):
        th = 0.5 * math.pi * k / n_halb
        r = R * math.sin(th)
        ringe.append((r, -_halb_dicke(r, R)))
    ringe.append((R, 0.0))
    for k in range(n_halb - 1, 0, -1):
        th = 0.5 * math.pi * k / n_halb
        r = R * math.sin(th)
        ringe.append((r, _halb_dicke(r, R)))

    v, f = [], []
    # Vorderer Pol (Index 0) und hinterer Pol (Index 1)
    v.append((cx, -0.5 * SCHEIBE_DICKE, cz))
    v.append((cx, +0.5 * SCHEIBE_DICKE, cz))

    for r, yy in ringe:
        for j in range(SEG_SCHEIBE):
            ph = 2.0 * math.pi * j / SEG_SCHEIBE
            v.append((cx + r * math.cos(ph), yy, cz + r * math.sin(ph)))

    # Kappe vorn (um Pol 0, Normale nach -y)
    o_erster = 2
    for j in range(SEG_SCHEIBE):
        jn = (j + 1) % SEG_SCHEIBE
        f.append((0, o_erster + jn, o_erster + j))

    # Mantelstreifen zwischen den Ringen
    for ir in range(len(ringe) - 1):
        o0 = 2 + ir * SEG_SCHEIBE
        o1 = 2 + (ir + 1) * SEG_SCHEIBE
        for j in range(SEG_SCHEIBE):
            jn = (j + 1) % SEG_SCHEIBE
            f.append((o0 + j, o0 + jn, o1 + jn, o1 + j))

    # Kappe hinten (um Pol 1, Normale nach +y)
    o_letzter = 2 + (len(ringe) - 1) * SEG_SCHEIBE
    for j in range(SEG_SCHEIBE):
        jn = (j + 1) % SEG_SCHEIBE
        f.append((1, o_letzter + j, o_letzter + jn))

    n = Netz('Scheibe')
    n.dazu(_bm(v, f), 'tauchlack')
    return n.objekt(M, wurzel, samm, winkel=45)


def _tropfenschultern(M, wurzel, samm, cx, cz, D):
    """Zwei getauchte Tropfenschultern (Coating Run-down bis z = 1,2 mm) an den Beinaustritten, nahtlos in die Scheibe laufend."""
    R = D / 2.0
    z_unten = Z_SCHEIBE_UNTEN - TROPFEN_LAENGE   # 1,2 mm über dem Träger
    z_oben = cz - R * 0.32                       # endet tief im dicken Scheibenkern ohne sichtbare Außenkante
    n = Netz('Fuesse')
    seg = 16
    stufen = 10

    for sg in (-1.0, 1.0):
        x_bein = cx + sg * (LEAD_SPACING / 2.0)
        x_oben = cx + sg * (R * 0.48)
        v, f = [], []
        for i in range(stufen + 1):
            t = i / stufen   # 0 = unten am Draht (z_unten), 1 = oben im Inneren der Scheibe (z_oben)
            z = z_unten + (z_oben - z_unten) * t
            # Unten eng am Draht (0,32 mm), nach oben konkav als Lacktrichter in die Scheibe aufgehend
            kappe = 1.0 - 0.35 * max(0.0, (t - 0.75) / 0.25) ** 2
            w = (t ** 1.35) * kappe
            rx = 0.32 + 0.44 * w
            ry = 0.32 + 0.52 * w
            xm = x_bein + (x_oben - x_bein) * (t ** 1.6)
            for j in range(seg):
                ph = 2.0 * math.pi * j / seg
                v.append((xm + rx * math.cos(ph), ry * math.sin(ph), z))
        for i in range(stufen):
            o0, o1 = i * seg, (i + 1) * seg
            for j in range(seg):
                jn = (j + 1) % seg
                f.append((o0 + j, o0 + jn, o1 + jn, o1 + j))
        f.append(tuple(range(seg - 1, -1, -1)))
        f.append(tuple(stufen * seg + j for j in range(seg)))
        n.dazu(_bm(v, f), 'tauchlack')

    return n.objekt(M, wurzel, samm, winkel=45)


_glyphen_cache = {}
def _glyphen_kompakt(text, fett=0.0):
    k = (text, round(fett, 4))
    if k in _glyphen_cache:
        return _glyphen_cache[k]
    def roh(t):
        cu = bpy.data.curves.new('tmp', 'FONT')
        cu.font = bpy.data.fonts.load(BK.schrift_pfad(), check_existing=True)
        cu.body = t; cu.size = 1; cu.resolution_u = 2; cu.fill_mode = 'BOTH'; cu.offset = fett
        ob = bpy.data.objects.new('tmp', cu); bpy.context.scene.collection.objects.link(ob)
        dg = bpy.context.evaluated_depsgraph_get(); dg.update()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        vs = [(v.co.x, v.co.y) for v in me.vertices]; fs = [list(p.vertices) for p in me.polygons]
        bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
        return vs, fs
    hk = ('H', round(fett, 4), 'mass')
    if hk not in _glyphen_cache:
        hv, _ = roh('H')
        _glyphen_cache[hk] = (min(v[1] for v in hv), max(v[1] for v in hv))
    y0, y1 = _glyphen_cache[hk]; s = 1.0 / (y1 - y0)
    vs, fs = roh(text)
    if not vs:
        _glyphen_cache[k] = ([], [], 0.0)
        return _glyphen_cache[k]
    x0 = min(v[0] for v in vs)
    _glyphen_cache[k] = ([((x - x0) * s, (y - y0) * s - 0.5) for x, y in vs], fs, (max(v[0] for v in vs) - x0) * s)
    return _glyphen_cache[k]


def _aufdruck(M, wurzel, samm, cx, cz, D, code):
    """Dunkelbrauner dreistelliger Kapazitätsaufdruck vorn (-y in Blender, +z in glTF) auf der gewölbten Scheibe."""
    R = D / 2.0
    h = 1.50 if D <= 6.0 else 1.72
    breite = 0.96
    fett = 0.015
    vs, fs, lg = _glyphen_kompakt(code, fett=fett)
    n = Netz('Aufdruck')
    if not vs or not fs:
        return n.objekt(M, wurzel, samm)

    bm = bmesh.new()
    u_halb = 0.5 * lg * breite * h
    bverts = [bm.verts.new(((a * breite * h) - u_halb, b * h, 0.0)) for a, b in vs]
    for fl in fs:
        try:
            bm.faces.new([bverts[k] for k in fl])
        except ValueError:
            pass

    # In beiden Richtungen schneiden, damit die Schrift der zweidimensionalen Linsenwölbung sauber folgt
    schritt = 0.34
    for achse in (0, 1):
        c_min = min(v.co[achse] for v in bm.verts)
        c_max = max(v.co[achse] for v in bm.verts)
        c = c_min + schritt
        no = (1.0, 0.0, 0.0) if achse == 0 else (0.0, 1.0, 0.0)
        while c < c_max - 1e-4:
            co = (c, 0.0, 0.0) if achse == 0 else (0.0, c, 0.0)
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)
            c += schritt

    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.verts.index_update()

    pts = []
    for v in bm.verts:
        dx, dz = v.co.x, v.co.y
        rr = math.hypot(dx, dz)
        yy = -_halb_dicke(rr, R) - 0.007
        pts.append((cx + dx, yy, cz + dz))

    mi = n._i('druck')
    n.v.extend(pts)
    vorn = Vector((0.0, -1.0, 0.0))
    for fa in bm.faces:
        idx = [v.index for v in fa.verts]
        if len(idx) < 3:
            continue
        p0, p1, p2 = Vector(pts[idx[0]]), Vector(pts[idx[1]]), Vector(pts[idx[2]])
        if (p1 - p0).cross(p2 - p0).dot(vorn) < 0.0:
            idx = idx[::-1]
        n.f.append(idx)
        n.m.append(mi)
    bm.free()

    return n.objekt(M, wurzel, samm, winkel=75, gewichtet=False)


def _rohr_entlang(netz, pfad, radius, mat, seg=12):
    pts = [Vector(p) for p in pfad]
    n_p = len(pts)
    tangenten = [(pts[min(n_p - 1, i + 1)] - pts[max(0, i - 1)]).normalized() for i in range(n_p)]
    v, f = [], []
    by = Vector((0.0, 1.0, 0.0))
    for i, (p, t) in enumerate(zip(pts, tangenten)):
        nx = by.cross(t).normalized()
        rr = radius * (0.62 if i == n_p - 1 else 1.0)
        for j in range(seg):
            ph = 2.0 * math.pi * j / seg
            q = p + (nx * math.cos(ph) + by * math.sin(ph)) * rr
            v.append((q.x, q.y, q.z))
    for i in range(n_p - 1):
        for j in range(seg):
            a = i * seg + j
            b = i * seg + (j + 1) % seg
            f.append((a, a + seg, b + seg, b))
    f.append(tuple(range(seg)))
    f.append(tuple((n_p - 1) * seg + j for j in range(seg - 1, -1, -1)))
    netz.dazu(_bm(v, f), mat)


def _beine(M, wurzel, samm, cx, cz):
    """Zwei verzinnte Anschlussdrähte Ø 0,6 mm von P = 5,0 mm am Tropfen weich auf (0,0,0) und (5,08,0,0) bis z = -3,0 mm."""
    r_draht = DRAHT_D / 2.0
    z_tropfen = Z_SCHEIBE_UNTEN - TROPFEN_LAENGE   # 1,2 mm
    n = Netz('Beine')
    paare = [
        (cx - LEAD_SPACING / 2.0, 0.0),
        (cx + LEAD_SPACING / 2.0, DX_RASTER * PIN_RASTER),
    ]
    for x_oben, x_unten in paare:
        pfad = [(x_oben, 0.0, z_tropfen + 0.32), (x_oben, 0.0, z_tropfen)]
        z_bogen_ende = 0.08
        schritte = 6
        for k in range(1, schritte + 1):
            t = k / schritte
            z = z_tropfen + (z_bogen_ende - z_tropfen) * t
            x = x_oben + (x_unten - x_oben) * (0.5 - 0.5 * math.cos(math.pi * t))
            pfad.append((x, 0.0, z))
        pfad.extend([
            (x_unten, 0.0, 0.0),
            (x_unten, 0.0, Z_STECK_TIEF + 0.14),
            (x_unten, 0.0, Z_STECK_TIEF),
        ])
        _rohr_entlang(n, pfad, r_draht, 'draht', seg=12)
    return n.objekt(M, wurzel, samm, winkel=45)


def baue(wert='100p', name=None, sammlung=None):
    """Baut einen Keramik-Scheibenkondensator im Rahmen von Ohmwerk und gibt (Wurzel, Sammlung) zurück."""
    if wert not in FASSUNGEN:
        raise ValueError(f'Unbekannte Kerko-Fassung: {wert}')
    D, code = FASSUNGEN[wert]
    cx = DX_RASTER * PIN_RASTER / 2.0   # 2,54 mm
    cz = Z_SCHEIBE_UNTEN + D / 2.0
    z_tropfen = Z_SCHEIBE_UNTEN - TROPFEN_LAENGE

    ob_name = name or f'Kerko_{wert}'
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(ob_name)
    if not sammlung:
        S.collection.children.link(samm)
    M = _materialien()

    wurzel = bpy.data.objects.new(ob_name, None)
    samm.objects.link(wurzel)
    wurzel.empty_display_size = 0.005

    _scheibe(M, wurzel, samm, cx, cz, D)
    _tropfenschultern(M, wurzel, samm, cx, cz, D)
    _aufdruck(M, wurzel, samm, cx, cz, D, code)
    _beine(M, wurzel, samm, cx, cz)

    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.002)
    _leer('1', gr, samm, (0.0, 0.0, 0.0))
    _leer('2', gr, samm, (DX_RASTER * PIN_RASTER, 0.0, 0.0))
    _leer('BEIN_1_TROPFEN', gr, samm, (cx - LEAD_SPACING / 2.0, 0.0, z_tropfen))
    _leer('BEIN_2_TROPFEN', gr, samm, (cx + LEAD_SPACING / 2.0, 0.0, z_tropfen))
    _leer('ANKER_KOPF', gr, samm, (cx, 0.0, Z_SCHEIBE_UNTEN + D))

    return wurzel, samm


def fuer_ohmwerk(wert='100p'):
    return baue(wert=wert)


def export_alle(ziel_basis=ZIEL, auswahl=None):
    ziel = os.path.join(ziel_basis, 'kerko-scheibe')
    os.makedirs(ziel, exist_ok=True)
    liste = auswahl or list(FASSUNGEN)
    for w in liste:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _, samm = fuer_ohmwerk(wert=w)
        glb = os.path.join(ziel, f'{w}.glb')
        bpy.ops.object.select_all(action='DESELECT')
        for ob in samm.objects:
            if ob.type != 'LIGHT':
                ob.select_set(True)
        bpy.ops.export_scene.gltf(
            filepath=glb, export_format='GLB', use_selection=True, export_apply=True,
            export_extras=False, export_lights=False, export_cameras=False,
            export_animations=False, export_image_format='AUTO', export_yup=True,
        )
        print('GLB', glb, os.path.getsize(glb), flush=True)


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    export_alle(auswahl=argv or None)

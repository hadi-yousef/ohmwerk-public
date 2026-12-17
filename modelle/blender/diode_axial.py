# Axiale Gleichrichter- und Schottky-Dioden (Bauformen DO-41, DO-15 und DO-201AD) als Blender-Modelle für Ohmwerk.
# Bauen aller 5 Fassungen:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/diode_axial.py
#
# Rahmen von Ohmwerk:
#   - Pin „A“ (Anode) im Ursprung (0, 0, 0), Pin „K“ (Kathode, Ring) bei (dx · 2,54, 0, 0) auf der Trägeroberfläche.
#   - Epoxidzylinder („Koerper“) waagrecht längs x um cx = dx · 2,54 / 2 auf Achshöhe z_m = D / 2 + 0,8 mm über dem Träger,
#     mit Nennmaßen innerhalb der Datenblatt-Grenzwerte (DO-41: 4,7 × Ø 2,4 mm; DO-15: 6,7 × Ø 3,1 mm; DO-201AD: 8,4 × Ø 5,0 mm).
#   - Silbergrauer Kathodenring auf der +x-Seite (bei K), lesbarer Typaufdruck aus der Schrift Inter (liegt Blender bei, SIL OFL 1.1),
#     zwei verzinnte Anschlussdrähte (DO-41 Ø 0,76 mm, DO-15 Ø 0,81 mm, DO-201AD Ø 1,25 mm nach JEDEC DO-204AL/AC und DO-201AD)
#     mit weichem Viertelkreisbogen in die Löcher bis z = −3,0 mm.
import bmesh, bpy, math, os, sys

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path:
    sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import MM, Netz, _bm, _leer, _m

PROJEKT = os.path.dirname(os.path.dirname(HIER))
ZIEL = os.environ.get('ZIEL') or os.path.join(PROJEKT, 'bauteile', 'modelle')

PIN_RASTER = 2.54
Z_STECK_TIEF = -3.0
SEG_KOERPER = 36   # Vielfaches von 4: Achsextrema treffen exakt ±D/2

# kuerzel: (L_mm, D_mm, draht_d_mm, dx_raster, aufdruck)
# Maße in der Mitte des Datenblattfensters:
#   - DO-41 (MCC FR101-FR107): L 4,2..5,2 → 4,7 mm; D 2,0..2,7 → 2,4 mm; Draht 0,7..0,8 → 0,76 mm
#   - DO-15 (Vishay 1N5399 Dok. 88514 / MCC FR207): L 5,8..7,6 → 6,7 mm; D 2,6..3,6 → 3,1 mm; Draht 0,7..0,9 → 0,81 mm
#   - DO-201AD (Vishay 1N5408 Dok. 88516 / 1N5822 Dok. 88526): L 7,2..9,5 → 8,4 mm; D 4,8..5,3 → 5,0 mm; Draht 1,2..1,3 → 1,25 mm
FASSUNGEN = {
    'fr107':  (4.7, 2.4, 0.76, 4, 'FR107'),
    '1n5399': (6.7, 3.1, 0.81, 5, '1N5399'),
    'fr207':  (6.7, 3.1, 0.81, 5, 'FR207'),
    '1n5408': (8.4, 5.0, 1.25, 6, '1N5408'),
    '1n5822': (8.4, 5.0, 1.25, 6, '1N5822'),
}


def _materialien():
    M = {}
    M['epoxid'], _ = _m('Diode_Epoxid', farbe=BK.rgb('#191a1d'), rau=0.40, spec=0.42)
    M['ring'], _ = _m('Diode_Ring', farbe=BK.rgb('#cfd3d8'), metall=0.28, rau=0.34, spec=0.48)
    M['druck'], _ = _m('Diode_Druck', farbe=BK.rgb('#d9dde2'), metall=0.18, rau=0.38)
    M['draht'], _ = _m('Diode_Draht', farbe=BK.rgb('#d6d8d6'), metall=1.0, rau=0.22)
    return M


def _zylinder_x(netz, x0, x1, cy, cz, R, mat, seg=SEG_KOERPER, deckel=True):
    """Waagrechter Zylinder längs x mit exakten Extrema ±R in y und z."""
    v, f = [], []
    for x in (x0, x1):
        for j in range(seg):
            ph = 2.0 * math.pi * j / seg
            v.append((x, cy + R * math.cos(ph), cz + R * math.sin(ph)))
    for j in range(seg):
        jn = (j + 1) % seg
        f.append((j, j + seg, jn + seg, jn))
    if deckel:
        f.append(tuple(range(seg - 1, -1, -1)))
        f.append(tuple(seg + j for j in range(seg)))
    netz.dazu(_bm(v, f), mat)


def _rohr(netz, punkte, radius, mat, seg=16):
    """Runddraht entlang einer Mittellinie (x, 0, z) in der x-z-Ebene."""
    from mathutils import Vector
    ringe = []
    n = len(punkte)
    for i, p in enumerate(punkte):
        pv = Vector(p)
        if i == 0:
            t = (Vector(punkte[1]) - pv).normalized()
        elif i == n - 1:
            t = (pv - Vector(punkte[-2])).normalized()
        else:
            t = (Vector(punkte[i + 1]) - Vector(punkte[i - 1])).normalized()
        ny = Vector((0.0, 1.0, 0.0))
        nb = ny.cross(t).normalized()
        ringe.append([
            (pv.x + radius * (math.cos(2.0 * math.pi * j / seg) * nb.x),
             pv.y + radius * math.sin(2.0 * math.pi * j / seg),
             pv.z + radius * (math.cos(2.0 * math.pi * j / seg) * nb.z))
            for j in range(seg)
        ])
    v = [pt for r in ringe for pt in r]
    f = []
    for i in range(n - 1):
        for j in range(seg):
            jn = (j + 1) % seg
            a, b = i * seg + j, i * seg + jn
            f.append((a, b, b + seg, a + seg))
    f.append(tuple(range(seg - 1, -1, -1)))
    f.append(tuple((n - 1) * seg + j for j in range(seg)))
    netz.dazu(_bm(v, f), mat)


def _aufdruck(M, wurzel, samm, x_mitte, cz, R, text_str):
    """Gebogener Typaufdruck oben auf dem Zylindermantel (in Blender +z → in glTF +y, von oben und schräg vorn lesbar)."""
    n = Netz('Aufdruck')
    h = min(1.30, max(0.72, R * 0.56))
    vs, fs, L = BK.glyphen(text_str, fett=0.02)
    r_druck = R + 0.014
    ph_mitte = 0.50 * math.pi   # Scheitel oben (+z in Blender = +y in glTF)
    o = len(n.v)
    mi = n._i('druck')
    for a, b in vs:
        px = x_mitte + (a - L / 2.0) * h * 0.88
        bogen = b * h
        # +a nach +x, +b nach +y in Blender (−z in glTF) → Normale (+x) × (+y) = +z (nach außen oben)
        ph = ph_mitte - bogen / R
        n.v.append((px, r_druck * math.cos(ph), cz + r_druck * math.sin(ph)))
    for tri in fs:
        n.f.append([o + k for k in tri])
        n.m.append(mi)
    return n.objekt(M, wurzel, samm, winkel=55, gewichtet=False)


def baue(kuerzel='fr107', name=None, sammlung=None):
    if kuerzel not in FASSUNGEN:
        raise ValueError(f'Unbekannte Dioden-Fassung: {kuerzel}')
    L, D, d_draht, dx, aufdruck = FASSUNGEN[kuerzel]
    span = dx * PIN_RASTER
    cx = span / 2.0
    R = D / 2.0
    cz = R + 0.80   # 0,80 mm Luft unter dem Körper auf dem Träger
    x0, x1 = cx - L / 2.0, cx + L / 2.0

    ob_name = name or f'Diode_{kuerzel}'
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(ob_name)
    if not sammlung:
        S.collection.children.link(samm)
    M = _materialien()

    wurzel = bpy.data.objects.new(ob_name, None)
    samm.objects.link(wurzel)
    wurzel.empty_display_size = 0.004

    # 1. Epoxidzylinder exakt [L, D, D] (Knoten „Koerper“ für Maßprüfungen)
    k = Netz('Koerper')
    _zylinder_x(k, x0, x1, 0.0, cz, R, 'epoxid')
    k.objekt(M, wurzel, samm, winkel=42)

    # 2. Kathodenring auf der +x-Seite (bei K)
    ring_b = max(0.75, L * 0.16)
    rx1 = x1 - max(0.35, L * 0.07)
    rx0 = rx1 - ring_b
    rg = Netz('Kathodenring')
    _zylinder_x(rg, rx0, rx1, 0.0, cz, R + 0.008, 'ring', deckel=False)
    rg.objekt(M, wurzel, samm, winkel=45, gewichtet=False)

    # 3. Typaufdruck zwischen Anodenende und Kathodenring
    _aufdruck(M, wurzel, samm, (x0 + rx0) / 2.0, cz, R, aufdruck)

    # 4. Zwei gebogene Anschlussdrähte nach (0, 0, 0) und (span, 0, 0) bis z = −3,0 mm
    dr = Netz('Beine')
    rad_draht = d_draht / 2.0
    r_biege = min(max(0.75, d_draht * 1.1), (cx - L / 2.0) * 0.72, cz * 0.82)
    for x_loch, x_stirn, vz in ((0.0, x0, -1.0), (span, x1, 1.0)):
        xb = x_loch - vz * r_biege   # Bogenmittelpunkt innen
        zb = cz - r_biege
        pts = [(x_stirn - vz * 0.15, 0.0, cz)]
        for i in range(9):
            w = (math.pi / 2.0) * (i / 8.0)
            pts.append((xb + vz * r_biege * math.sin(w), 0.0, zb + r_biege * math.cos(w)))
        pts.append((x_loch, 0.0, 0.0))
        pts.append((x_loch, 0.0, Z_STECK_TIEF))
        _rohr(dr, pts, rad_draht, 'draht')
    dr.objekt(M, wurzel, samm, winkel=45)

    # 5. Anker: Pin-Namen „A“ und „K“ exakt im Raster auf der Trägeroberfläche
    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.002)
    _leer('A', gr, samm, (0.0, 0.0, 0.0))
    _leer('K', gr, samm, (span, 0.0, 0.0))

    return wurzel, samm


def fuer_ohmwerk(kuerzel='fr107'):
    return baue(kuerzel=kuerzel)


def export_alle(ziel_basis=ZIEL, auswahl=None):
    ziel = os.path.join(ziel_basis, 'diode-axial')
    os.makedirs(ziel, exist_ok=True)
    for k in (auswahl or list(FASSUNGEN)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _, samm = fuer_ohmwerk(kuerzel=k)
        glb = os.path.join(ziel, f'{k}.glb')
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

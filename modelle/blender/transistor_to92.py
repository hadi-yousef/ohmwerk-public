# Bipolartransistoren im Gehäuse TO-92 (JEDEC TO-92 / EIAJ SC-43, 14 Typen) als Blender-Modelle für Ohmwerk.
# Bauen aller 14 Fassungen:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/transistor_to92.py
#
# Rahmen von Ohmwerk:
#   - Drei Stifte nebeneinander längs +x bei (0, 0, 0), (2,54, 0, 0) und (5,08, 0, 0) mit exakt den Pin-Namen des jeweiligen
#     Katalogeintrags (z. B. C-B-E bei onsemi 2N3904/2N2222/S8050/S901x, E-B-C bei BC546B, B-C-E bei Toshiba 2SA1015/2SC1815).
#   - Wie beim prozeduralen Körper in public/ohm/teile3d.js (to92) zeigt die Flachseite für Pins längs +x nach −z in glTF
#     (das ist +y in Blender mit export_yup=True: y_flach = +1,30 mm, halbrunder Rücken bis y_ruecken = −2,30 mm).
#     Beim Blick frontal auf die Flachseite (Blickrichtung +z in glTF) liegt dx = 2 links, dx = 1 mittig und dx = 0 rechts —
#     damit stimmt die gesehene Beinfolge (z. B. E-B-C bei 2N3904, C-B-E bei BC546B, E-C-B bei 2SA1015) exakt mit dem Datenblatt überein.
#   - Gehäuseunterkante auf z0 = 3,60 mm über dem Träger, Breite 4,60 mm, Tiefe 3,60 mm, Höhe 4,50 mm (innerhalb JEDEC TO-92 / CASE 29-11
#     4,45..5,20 × 3,18..4,19 × 4,32..5,33 mm sowie Toshiba 2-5F1B und Blue Rocket TO-92), lasergravierter zweizeiliger Aufdruck auf der Flachseite.
import bmesh, bpy, math, os, sys
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path:
    sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import MM, Netz, _bm, _leer, _m

PROJEKT = os.path.dirname(os.path.dirname(HIER))
ZIEL = os.environ.get('ZIEL') or os.path.join(PROJEKT, 'bauteile', 'modelle')

PIN_RASTER = 2.54
Z_BODEN = 3.60        # Gehäuseunterseite über dem Träger (wie teile3d.js to92)
Z_STECK_TIEF = -3.00  # Einstecktiefe im Träger
KOERPER_B = 4.60      # Breite längs x (4,45..5,20 mm)
KOERPER_H = 4.50      # Körperhöhe längs z (4,32..5,33 mm)
Y_FLACH = 1.30        # Flachseite bei +y in Blender (= −z in glTF, Tiefe 1,30 + 2,30 = 3,60 mm)

# kuerzel: (katalog_typ, pins_dx0_1_2, zeile1, zeile2)
FASSUNGEN = {
    '2n3904':  ('npn-2n3904',  ('C', 'B', 'E'), '2N3904', 'B331'),
    'bc546b':  ('npn-bc546b',  ('E', 'B', 'C'), 'BC546B', 'ON'),
    's8050':   ('npn-s8050',   ('C', 'B', 'E'), 'S8050',  'D 331'),
    '2sa1015': ('pnp-2sa1015', ('B', 'C', 'E'), 'A1015',  'GR'),
    '2sc1815': ('npn-2sc1815', ('B', 'C', 'E'), 'C1815',  'GR'),
    '2n2222':  ('npn-2n2222',  ('C', 'B', 'E'), '2N2222', 'A331'),
    '2n3906':  ('pnp-2n3906',  ('C', 'B', 'E'), '2N3906', 'B331'),
    '2n5401':  ('pnp-2n5401',  ('C', 'B', 'E'), '2N5401', 'Y331'),
    '2n5551':  ('npn-2n5551',  ('C', 'B', 'E'), '2N5551', 'G331'),
    's9012':   ('pnp-s9012',   ('C', 'B', 'E'), 'S9012',  'H 331'),
    's9013':   ('npn-s9013',   ('C', 'B', 'E'), 'S9013',  'H 331'),
    's9014':   ('npn-s9014',   ('C', 'B', 'E'), 'S9014',  'C 331'),
    's9015':   ('pnp-s9015',   ('C', 'B', 'E'), 'S9015',  'C 331'),
    's9018':   ('npn-s9018',   ('C', 'B', 'E'), 'S9018',  'H 331'),
}


def _materialien():
    M = {}
    M['epoxid'], _ = _m('TO92_Epoxid', farbe=BK.rgb('#1b1c1f'), rau=0.42, spec=0.40)
    M['gravur'], _ = _m('TO92_Gravur', farbe=BK.rgb('#c9c4b8'), rau=0.48, spec=0.30)
    M['bein'], _ = _m('TO92_Bein', farbe=BK.rgb('#d6d8d6'), metall=1.0, rau=0.22)
    return M


def _d_profil(cx):
    """Querschnitt des TO-92-Körpers in der x-y-Ebene: Flachseite bei y = +1,30, Kreisbogen R = 2,30 bis y = −2,30."""
    R = KOERPER_B / 2.0   # 2,30 mm
    ph_flach = math.asin(Y_FLACH / R)
    # Winkel auf dem Kreis von +ph_flach über pi/2? Nein: y = R * sin(ph); wir wollen den Bogen mit y <= Y_FLACH (über −y, d. h. ph von ph_flach rückwärts über −pi/2 bis −pi − ph_flach)
    n_bogen = 28
    pts = []
    ph0 = ph_flach
    ph1 = -math.pi - ph_flach
    for i in range(n_bogen + 1):
        ph = ph0 + (ph1 - ph0) * (i / n_bogen)
        pts.append((cx + R * math.cos(ph), R * math.sin(ph)))
    return pts   # gegen den Uhrzeigersinn? Prüfen/korrigieren in prisma via recalc_face_normals


def _vierkant_bein(netz, x_austritt, x_loch, breite=0.44, dicke=0.38):
    """Geformtes TO-92-Anschlussbein von (x_austritt, 0, Z_BODEN) S-förmig auf (x_loch, 0, 0) und senkrecht bis Z_STECK_TIEF."""
    pts_mitte = [(x_austritt, Z_BODEN + 0.15), (x_austritt, Z_BODEN - 0.35)]
    n_s = 10
    z_oben = Z_BODEN - 0.35
    z_unten = 0.65
    for i in range(1, n_s + 1):
        t = i / n_s
        s = 0.5 - 0.5 * math.cos(math.pi * t)
        pts_mitte.append((x_austritt + (x_loch - x_austritt) * s, z_oben + (z_unten - z_oben) * t))
    pts_mitte.append((x_loch, 0.0))
    pts_mitte.append((x_loch, Z_STECK_TIEF))

    hb, hd = breite / 2.0, dicke / 2.0
    ringe = []
    for i, (xm, zm) in enumerate(pts_mitte):
        if i == 0:
            tx, tz = pts_mitte[1][0] - xm, pts_mitte[1][1] - zm
        elif i == len(pts_mitte) - 1:
            tx, tz = xm - pts_mitte[-2][0], zm - pts_mitte[-2][1]
        else:
            tx, tz = pts_mitte[i + 1][0] - pts_mitte[i - 1][0], pts_mitte[i + 1][1] - pts_mitte[i - 1][1]
        L = math.hypot(tx, tz) or 1.0
        nx, nz = -tz / L, tx / L
        ringe.append([
            (xm - hb * nx, -hd, zm - hb * nz),
            (xm + hb * nx, -hd, zm + hb * nz),
            (xm + hb * nx, +hd, zm + hb * nz),
            (xm - hb * nx, +hd, zm - hb * nz),
        ])
    v = [p for r in ringe for p in r]
    f = []
    nr = len(ringe)
    for i in range(nr - 1):
        for j in range(4):
            jn = (j + 1) % 4
            f.append((i * 4 + j, i * 4 + jn, (i + 1) * 4 + jn, (i + 1) * 4 + j))
    f.append((3, 2, 1, 0))
    b = (nr - 1) * 4
    f.append((b, b + 1, b + 2, b + 3))
    netz.dazu(_bm(v, f), 'bein')


def _aufdruck_flachseite(M, wurzel, samm, cx, zeile1, zeile2):
    """Laserbeschriftung auf der Flachseite y = +Y_FLACH (Normalenrichtung +y in Blender = −z in glTF)."""
    n = Netz('Aufdruck')
    y_druck = Y_FLACH + 0.012
    mi = n._i('gravur')
    for text_str, z_mitte, h in ((zeile1, Z_BODEN + KOERPER_H * 0.64, 0.78), (zeile2, Z_BODEN + KOERPER_H * 0.34, 0.62)):
        vs, fs, L = BK.glyphen(text_str, fett=0.015)
        o = len(n.v)
        # Blick frontal auf y = +Y_FLACH: links ist +x, rechts ist −x → Leserichtung (−1, 0, 0), oben (0, 0, +1), Normale (−1,0,0)×(0,0,1) = (0,+1,0)
        for a, b in vs:
            px = cx - (a - L / 2.0) * h * 0.88
            pz = z_mitte + b * h
            n.v.append((px, y_druck, pz))
        for tri in fs:
            n.f.append([o + k for k in tri])
            n.m.append(mi)
    return n.objekt(M, wurzel, samm, winkel=55, gewichtet=False)


def baue(kuerzel='2n3904', name=None, sammlung=None):
    if kuerzel not in FASSUNGEN:
        raise ValueError(f'Unbekannte TO-92-Fassung: {kuerzel}')
    _, pins, z1, z2 = FASSUNGEN[kuerzel]
    cx = PIN_RASTER   # 2,54 mm (Mitte über Pin 2)

    ob_name = name or f'TO92_{kuerzel}'
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(ob_name)
    if not sammlung:
        S.collection.children.link(samm)
    M = _materialien()

    wurzel = bpy.data.objects.new(ob_name, None)
    samm.objects.link(wurzel)
    wurzel.empty_display_size = 0.004

    # 1. D-förmiger Epoxidkörper (Knoten „Koerper“ misst exakt [4,60, 4,50, 3,60] in glTF)
    k = Netz('Koerper')
    k.prisma(_d_profil(cx), Z_BODEN, Z_BODEN + KOERPER_H, 'epoxid', ebene='xy', r=0.08, seg=2, winkel=40)
    k.objekt(M, wurzel, samm, winkel=38)

    # 2. Zweizeiliger Aufdruck auf der Flachseite
    _aufdruck_flachseite(M, wurzel, samm, cx, z1, z2)

    # 3. Drei Beine vom 1,27-mm-Austrittsraster am Gehäuseboden auf das 2,54-mm-Steckbrettraster
    bn = Netz('Beine')
    for dx_i, x_aus in ((0, cx - 1.27), (1, cx), (2, cx + 1.27)):
        _vierkant_bein(bn, x_aus, dx_i * PIN_RASTER)
    bn.objekt(M, wurzel, samm, winkel=42)

    # 4. Anker exakt mit den Katalog-Pin-Namen bei dx = 0, 1, 2
    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.002)
    for dx_i, p_name in enumerate(pins):
        _leer(p_name, gr, samm, (dx_i * PIN_RASTER, 0.0, 0.0))

    return wurzel, samm


def fuer_ohmwerk(kuerzel='2n3904'):
    return baue(kuerzel=kuerzel)


def export_alle(ziel_basis=ZIEL, auswahl=None):
    ziel = os.path.join(ziel_basis, 'transistor-to92-ow')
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

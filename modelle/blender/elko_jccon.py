# Radiale Elektrolytkondensatoren der Serie JCCON (105 °C, 2000 h, 36 Nennwerte) als Blender-Modelle für Ohmwerk.
# Bauen aller 36 Fassungen:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/elko_jccon.py
#
# Rahmen von Ohmwerk:
#   - Pin „+“ im Ursprung (0, 0, 0), Pin „-“ bei (dx · 2,54, 0, 0) auf der Trägeroberfläche.
#   - Becher-Mitte bei cx = dx · 2,54 / 2, cy = 0, Unterkante auf z0 = 0,8 mm über dem Träger, Oberkante exakt bei z0 + L,
#     Außendurchmesser exakt D mm (Knoten „Becher“ misst [D, L, D]).
#   - Dunkelgrüne Schrumpfhülse (#124a2f) mit goldenem Minus-Streifen (#d5b152) auf der +x-Seite (über dem Minus-Pin),
#     goldener Aufdruck aus der Schrift Inter (liegt Blender bei, SIL OFL 1.1) auf der Vorderseite (−y in Blender, +z in glTF),
#     Aluminium-Deckel mit eingeprägter Sicherheitskerbe oben, Sicke und Gummistopfen unten, zwei verzinnte Anschlussdrähte
#     vom Gehäuseabstand P (IEC-Raster / Nichicon VR CAT.8100Z, S. 1) weich in das 2,54-mm-Steckbrettraster bis z = −3,0 mm.
import bmesh, bpy, math, os, sys
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path:
    sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import MM, Netz, _bm, _leer, _m

PROJEKT = os.path.dirname(os.path.dirname(HIER))
ZIEL = os.environ.get('ZIEL') or os.path.join(PROJEKT, 'bauteile', 'modelle')

PIN_RASTER = 2.54                # [Norm] Steckbrett-Raster 2,54 mm
Z_BECHER = 0.8                   # [Modellmaß] Becherunterseite 0,8 mm über dem Träger (wie teile3d.js elko)
Z_STECK_TIEF = -3.0              # [Modellmaß] Einstecktiefe im Träger (wie leitung.js TIEF = 3 mm)
SEG_BECHER = 48                  # Vielfaches von 4: Achsextrema treffen exakt ±D/2, jede .glb bleibt unter 120 KB

# Gehäuseabstand P und Drahtdurchmesser am Gummistopfen nach Nichicon VR (CAT.8100Z), S. 1 / IEC 60384-4:
# Ø 5 → P = 2,0 mm, d = 0,5 mm; Ø 6/6,3 → P = 2,5 mm, d = 0,5 mm; Ø 8 → P = 3,5 mm, d = 0,6 mm; Ø 10/12,5/13 → P = 5,0 mm, d = 0,6 mm.
BEIN_RASTER_P = {5: 2.0, 6: 2.5, 8: 3.5, 10: 5.0, 13: 5.0}
DRAHT_D = {5: 0.5, 6: 0.5, 8: 0.6, 10: 0.6, 13: 0.6}

# 36 Werte aus dem Sortiment „925Pcs 36Values Aluminum Capacitor Assorted Kit“ (JCCON, General standard, 105 °C, 2000 h):
# kuerzel: (D_mm, L_mm, dx_raster, aufdruck)
FASSUNGEN = {
    '470u-10v':      (6,  7,  1, '470µF 10V'),
    '680u-10v':      (6,  12, 1, '680µF 10V'),
    '1000u-10v':     (8,  12, 1, '1000µF 10V'),
    '100u-16v':      (5,  11, 1, '100µF 16V'),
    '220u-16v':      (6,  7,  1, '220µF 16V'),
    '470u-16v':      (8,  12, 1, '470µF 16V'),
    '680u-16v':      (8,  12, 1, '680µF 16V'),
    '1000u-16v':     (8,  16, 1, '1000µF 16V'),
    '1500u-16v':     (10, 20, 2, '1500µF 16V'),
    '47u-25v':       (5,  11, 1, '47µF 25V'),
    '100u-25v':      (6,  11, 1, '100µF 25V'),
    '220u-25v':      (6,  12, 1, '220µF 25V'),
    '330u-25v':      (8,  12, 1, '330µF 25V'),
    '470u-25v':      (8,  12, 1, '470µF 25V'),
    '1000u-25v':     (10, 17, 2, '1000µF 25V'),
    '47u-35v':       (5,  11, 1, '47µF 35V'),
    '100u-35v-6x7':  (6,  7,  1, '100µF 35V'),
    '220u-35v':      (8,  12, 1, '220µF 35V'),
    '330u-35v':      (8,  16, 1, '330µF 35V'),
    '470u-35v':      (8,  16, 1, '470µF 35V'),
    '680u-35v':      (10, 17, 2, '680µF 35V'),
    '1000u-35v':     (10, 20, 2, '1000µF 35V'),
    '1u-50v':        (5,  11, 1, '1µF 50V'),
    '4u7-50v':       (5,  11, 1, '4,7µF 50V'),
    '10u-50v':       (5,  11, 1, '10µF 50V'),
    '22u-50v':       (5,  11, 1, '22µF 50V'),
    '47u-50v':       (6,  12, 1, '47µF 50V'),
    '100u-50v':      (8,  12, 1, '100µF 50V'),
    '220u-50v':      (10, 13, 2, '220µF 50V'),
    '330u-50v':      (10, 17, 2, '330µF 50V'),
    '470u-50v':      (10, 20, 2, '470µF 50V'),
    '680u-50v':      (13, 21, 2, '680µF 50V'),
    '1000u-50v':     (13, 25, 2, '1000µF 50V'),
    '100u-63v':      (8,  12, 1, '100µF 63V'),
    '330u-63v':      (10, 20, 2, '330µF 63V'),
    '470u-63v':      (6,  11, 1, '470µF 63V'),
}


def _materialien():
    M = {}
    M['huelse'], _ = _m('JCCON_Huelse', farbe=BK.rgb('#124a2f'), rau=0.33, coat=0.22, coat_rau=0.18, spec=0.45)
    M['gold_druck'], _ = _m('JCCON_Golddruck', farbe=BK.rgb('#d5b152'), metall=0.45, rau=0.32, spec=0.45)
    M['alu'], _ = _m('JCCON_Alu', farbe=BK.rgb('#cfd3d7'), metall=1.0, rau=0.27)
    M['gummi'], _ = _m('JCCON_Gummi', farbe=BK.rgb('#17181a'), rau=0.72, spec=0.22)
    M['draht'], _ = _m('JCCON_Draht', farbe=BK.rgb('#d8dad8'), metall=1.0, rau=0.22)
    return M


def _sicke_parameter(D, L):
    """Lage, Halbhöhe und Tiefe der unteren Einschnürung (Sicke) in mm."""
    R = D / 2.0
    zs = Z_BECHER + min(1.85, L * 0.22)
    hs = min(0.55, L * 0.078)
    ts = min(0.24, R * 0.082)
    return zs, hs, ts


def _mantel_r(z, D, L):
    """Außenradius der Schrumpfhülse auf Höhe z (inklusive Sicke und Bördelrändern)."""
    R = D / 2.0
    z0, z1 = Z_BECHER, Z_BECHER + L
    zs, hs, ts = _sicke_parameter(D, L)
    if abs(z - zs) < hs:
        return R - ts * 0.5 * (1.0 + math.cos(math.pi * (z - zs) / hs))
    if z < z0 + 0.22:
        t = max(0.0, (z - z0) / 0.22)
        return R * (0.86 + 0.14 * math.sin(0.5 * math.pi * t))
    if z > z1 - 0.22:
        t = max(0.0, (z1 - z) / 0.22)
        return R * (0.88 + 0.12 * math.sin(0.5 * math.pi * t))
    return R


def _mantel_z_stufen(D, L):
    """Stützstellen entlang z für Becher und Minus-Streifen."""
    z0, z1 = Z_BECHER, Z_BECHER + L
    zs, hs, _ = _sicke_parameter(D, L)
    unten = [z0, z0 + 0.06, z0 + 0.20]
    sicke = [zs - hs + (2.0 * hs * i / 6.0) for i in range(7)]
    oben = [z1 - 0.20, z1 - 0.06, z1]
    alle = sorted({round(z, 5) for z in (unten + sicke + oben) if z0 <= z <= z1})
    return alle


def _becher(M, wurzel, samm, cx, D, L):
    """Baut Schrumpfhülse und Gummistopfen als Knoten 'Becher' mit exaktem Außenmaß [D, L, D]."""
    R = D / 2.0
    z0, z1 = Z_BECHER, Z_BECHER + L
    z_deckel = z1 - 0.12

    # Profil von unten innen (Gummistopfen) über Außenmantel bis oben innen (umgelegter Schrumpfrand)
    stufen = _mantel_z_stufen(D, L)
    profil = [
        (0.0, z0 + 0.08),
        (R * 0.62, z0 + 0.08),
        (R * 0.76, z0 + 0.03),
        (R * 0.82, z0 + 0.08),
    ]
    for z in stufen:
        profil.append((_mantel_r(z, D, L), z))
    profil.extend([
        (R * 0.80, z1 - 0.04),
        (R * 0.76, z_deckel),
        (R * 0.74, z_deckel - 0.02),
    ])

    # Drehkörper mit Materialwahl: Stopfen unten schwarz, Hülse dunkelgrün
    v, f = [], []
    n_p = len(profil)
    for ra, z in profil:
        for j in range(SEG_BECHER):
            ph = 2.0 * math.pi * j / SEG_BECHER
            v.append((cx + ra * math.cos(ph), ra * math.sin(ph), z))
    for i in range(n_p - 1):
        for j in range(SEG_BECHER):
            a = i * SEG_BECHER + j
            b = i * SEG_BECHER + (j + 1) % SEG_BECHER
            f.append((a, b, b + SEG_BECHER, a + SEG_BECHER))
    f.append(tuple(range(SEG_BECHER - 1, -1, -1)))
    f.append(tuple((n_p - 1) * SEG_BECHER + j for j in range(SEG_BECHER)))

    bm = _bm(v, f)
    def wahl(fa):
        c = fa.calc_center_median()
        rr = math.hypot(c.x - cx, c.y)
        if c.z < z0 + 0.10 and rr < R * 0.815:
            return 'gummi'
        return 'huelse'

    n = Netz('Becher')
    n.dazu(bm, 'huelse', wahl=wahl)
    return n.objekt(M, wurzel, samm, winkel=42)


def _deckel(M, wurzel, samm, cx, D, L):
    """Aluminium-Deckel oben mit eingeprägtem X-Sicherheitskreuz (Sollbruchkerbe)."""
    R = D / 2.0
    r_alu = R * 0.77
    z_oben = Z_BECHER + L - 0.115
    nut_b = max(0.11, min(0.22, D * 0.024))      # halbe Nutbreite
    nut_t = max(0.06, min(0.13, D * 0.015))      # Nuttiefe
    r_nut = r_alu * 0.84                         # Länge der Kreuzarme

    # Polares Gitter mit feiner Auflösung um die 4 Kreuzarme (45°, 135°, 225°, 315°)
    radien = [0.0, nut_b * 0.8, nut_b * 1.7, r_alu * 0.45, r_nut, r_alu]
    n_phi = 48
    v, f = [], []
    # Mittelpunkt in der Kreuzmitte abgesenkt
    v.append((cx, 0.0, z_oben - nut_t))
    for r in radien[1:]:
        for j in range(n_phi):
            ph = 2.0 * math.pi * j / n_phi
            x_l = r * math.cos(ph)
            y_l = r * math.sin(ph)
            # Abstand zu den beiden Diagonalen y = x und y = -x
            d_diag = min(abs(x_l - y_l), abs(x_l + y_l)) / math.sqrt(2.0)
            absenk = 0.0
            if r <= r_nut and d_diag < nut_b:
                ende = min(1.0, (r_nut - r) / (nut_b * 1.2) + 0.15)
                quer = 1.0 - (d_diag / nut_b)
                absenk = nut_t * max(0.0, min(1.0, quer * ende))
            # Leichte Wölbung am äußeren Rand unter die Schrumpfhülse
            rand_ab = 0.025 if r >= r_alu - 1e-6 else 0.0
            v.append((cx + x_l, y_l, z_oben - absenk - rand_ab))

    for j in range(n_phi):
        jn = (j + 1) % n_phi
        f.append((0, 1 + j, 1 + jn))
    for ir in range(len(radien) - 2):
        o0 = 1 + ir * n_phi
        o1 = 1 + (ir + 1) * n_phi
        for j in range(n_phi):
            jn = (j + 1) % n_phi
            f.append((o0 + j, o1 + j, o1 + jn, o0 + jn))

    n = Netz('Deckel')
    n.dazu(_bm(v, f), 'alu')
    return n.objekt(M, wurzel, samm, winkel=24)


_glyphen_cache = {}
def _glyphen_kompakt(text, fett=0.0):
    """Schrift Inter mit kompakter Kurvenauflösung (resolution_u = 2) für schlanke .glb-Dateien."""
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


def _text_auf_mantel(netz, text, cx, R_druck, phi_mitte, z_mitte, h, breite=1.0, fett=0.0):
    """Projiziert Text aus der Schrift Inter verzerrungsfrei auf den Zylindermantel."""
    vs, fs, L_g = _glyphen_kompakt(text, fett=fett)
    if not vs or not fs:
        return
    bm = bmesh.new()
    u_halb = 0.5 * L_g * breite * h
    bverts = [bm.verts.new(((a * breite * h) - u_halb, b * h, 0.0)) for a, b in vs]
    for fl in fs:
        try:
            bm.faces.new([bverts[k] for k in fl])
        except ValueError:
            pass

    u_min = min(v.co.x for v in bm.verts)
    u_max = max(v.co.x for v in bm.verts)
    schritt = R_druck * 0.095
    u = u_min + schritt
    while u < u_max - 1e-4:
        geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=(u, 0.0, 0.0), plane_no=(1.0, 0.0, 0.0))
        u += schritt
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bm.verts.index_update()

    pts = []
    for v in bm.verts:
        ph = phi_mitte + (v.co.x / R_druck)
        pts.append((cx + R_druck * math.cos(ph), R_druck * math.sin(ph), z_mitte + v.co.y))

    o = len(netz.v)
    mi = netz._i('gold_druck')
    netz.v.extend(pts)
    for fa in bm.faces:
        idx = [v.index for v in fa.verts]
        if len(idx) < 3:
            continue
        p0, p1, p2 = Vector(pts[idx[0]]), Vector(pts[idx[1]]), Vector(pts[idx[2]])
        norm = (p1 - p0).cross(p2 - p0)
        mid = (p0 + p1 + p2) / 3.0
        radial = Vector((mid.x - cx, mid.y, 0.0))
        if norm.dot(radial) < 0.0:
            idx = idx[::-1]
        netz.f.append([o + k for k in idx])
        netz.m.append(mi)
    bm.free()


def _aufdruck(M, wurzel, samm, cx, D, L, aufdruck):
    """Goldener Minus-Streifen auf der +x-Seite (mit ausgesparten Minus-Balken) und Typaufdruck vorn."""
    R = D / 2.0
    z0, z1 = Z_BECHER, Z_BECHER + L
    n = Netz('Aufdruck')
    mi = n._i('gold_druck')

    # 1. Minus-Streifen um phi = 0 (+x, über dem Minus-Pin), ±18° mit Scheitel bei 0° und Minus-Fenstern in [-5.5°, +5.5°]
    phi_spalten = [math.radians(w) for w in (-18.0, -12.0, -5.5, 0.0, 5.5, 12.0, 18.0)]
    z_unten, z_oben = z0 + 0.30, z1 - 0.30
    spanne = z_oben - z_unten
    anz_balken = 2 if L <= 8 else 3
    balken_l = min(2.1, spanne / (anz_balken * 2.15))
    fenster = []
    for k in range(anz_balken):
        zm = z_unten + spanne * (k + 0.5) / anz_balken
        fenster.append((round(zm - 0.5 * balken_l, 5), round(zm + 0.5 * balken_l, 5)))

    basis_z = [z for z in _mantel_z_stufen(D, L) if z_unten < z < z_oben]
    extra_z = [z_unten, z_oben] + [z for a, b in fenster for z in (a, b)]
    alle_z = sorted({round(z, 5) for z in (basis_z + extra_z) if z_unten <= z <= z_oben})

    o = len(n.v)
    n_sp = len(phi_spalten)
    abhebung = max(0.009, R * 0.0022)
    for z in alle_z:
        rr = _mantel_r(z, D, L) + abhebung
        for ph in phi_spalten:
            n.v.append((cx + rr * math.cos(ph), rr * math.sin(ph), z))

    for iz in range(len(alle_z) - 1):
        zm = 0.5 * (alle_z[iz] + alle_z[iz + 1])
        im_fenster = any(a + 1e-5 < zm < b - 1e-5 for a, b in fenster)
        for ip in range(n_sp - 1):
            # Mittlere Spalten (zwischen -5.5° und +5.5°, ip in (2, 3)) im Minus-Fenster aussparen
            if im_fenster and ip in (2, 3):
                continue
            a = o + iz * n_sp + ip
            b = a + 1
            c = b + n_sp
            d = a + n_sp
            n.f.append([a, b, c, d])
            n.m.append(mi)

    # 2. Beschriftung auf der Vorderseite (phi_mitte = -96°: vorn -y, mit Sicherheitsabstand zum Minus-Streifen bei -18°)
    zs, hs, _ = _sicke_parameter(D, L)
    z_feld_u = zs + hs + 0.25
    z_feld_o = z1 - 0.35
    feld_h = max(2.0, z_feld_o - z_feld_u)
    feld_m = 0.5 * (z_feld_u + z_feld_o)
    R_druck = R + abhebung
    max_bogen = R_druck * math.radians(104.0)
    phi_mitte = math.radians(-88.0)

    zeilen = [
        ('JCCON',    0.72, 0.010, 0.96),
        (aufdruck,   1.00, 0.015, 0.94),
        ('105°C',    0.74, 0.008, 0.96),
    ]
    # Basishöhe so wählen, dass sowohl die 3 Zeilen vertikal als auch die längste Zeile horizontal sicher passen
    h_max_v = feld_h / 3.55
    h_basis = min(1.38, max(0.68, h_max_v))
    for txt, rel, fett, br in zeilen:
        _, _, lg = _glyphen_kompakt(txt, fett=fett)
        if lg > 1e-4:
            h_basis = min(h_basis, max_bogen / (lg * br * rel))

    abstand = h_basis * 1.18
    z_lagen = [feld_m + abstand, feld_m, feld_m - abstand]
    for (txt, rel, fett, br), zz in zip(zeilen, z_lagen):
        _text_auf_mantel(n, txt, cx, R_druck, phi_mitte, zz, h_basis * rel, breite=br, fett=fett)

    return n.objekt(M, wurzel, samm, winkel=75, gewichtet=False)


def _rohr_entlang(netz, pfad, radius, mat, seg=16):
    """Runddraht entlang einer Punktliste [(x, y, z), ...] mit gefasten Endkappen."""
    pts = [Vector(p) for p in pfad]
    n_p = len(pts)
    tangenten = []
    for i in range(n_p):
        t = (pts[min(n_p - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        tangenten.append(t)

    # Stabiler Rahmen per Paralleltransport (Draht biegt in der x-z-Ebene → Binormale entlang y)
    v, f = [], []
    for i, (p, t) in enumerate(zip(pts, tangenten)):
        by = Vector((0.0, 1.0, 0.0))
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
    # Deckflächen oben und unten
    f.append(tuple(range(seg)))
    f.append(tuple((n_p - 1) * seg + j for j in range(seg - 1, -1, -1)))
    netz.dazu(_bm(v, f), mat)


def _beine(M, wurzel, samm, cx, D, dx):
    """Zwei verzinnte Anschlussdrähte vom Stopfenabstand P weich auf (0,0,0) und (dx·2,54, 0, 0) bis z = -3,0 mm."""
    P = BEIN_RASTER_P[D]
    r_draht = DRAHT_D[D] / 2.0
    n = Netz('Beine')
    paare = [
        (cx - P / 2.0, 0.0),
        (cx + P / 2.0, dx * PIN_RASTER),
    ]
    for x_oben, x_unten in paare:
        pfad = [(x_oben, 0.0, Z_BECHER + 0.25), (x_oben, 0.0, Z_BECHER)]
        z_bogen_ende = 0.08
        schritte = 7
        for k in range(1, schritte + 1):
            t = k / schritte
            z = Z_BECHER + (z_bogen_ende - Z_BECHER) * t
            x = x_oben + (x_unten - x_oben) * (0.5 - 0.5 * math.cos(math.pi * t))
            pfad.append((x, 0.0, z))
        pfad.extend([
            (x_unten, 0.0, 0.0),
            (x_unten, 0.0, Z_STECK_TIEF + 0.14),
            (x_unten, 0.0, Z_STECK_TIEF),
        ])
        _rohr_entlang(n, pfad, r_draht, 'draht', seg=12)
    return n.objekt(M, wurzel, samm, winkel=45)


def baue(kuerzel='470u-10v', name=None, sammlung=None):
    """Baut einen JCCON-Elko im Rahmen von Ohmwerk in die Szene und gibt (Wurzel, Sammlung) zurück."""
    if kuerzel not in FASSUNGEN:
        raise ValueError(f'Unbekannte Elko-Fassung: {kuerzel}')
    D, L, dx, aufdruck = FASSUNGEN[kuerzel]
    cx = dx * PIN_RASTER / 2.0
    P = BEIN_RASTER_P[D]

    ob_name = name or f'Elko_JCCON_{kuerzel.replace("-", "_")}'
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(ob_name)
    if not sammlung:
        S.collection.children.link(samm)
    M = _materialien()

    wurzel = bpy.data.objects.new(ob_name, None)
    samm.objects.link(wurzel)
    wurzel.empty_display_size = 0.005

    _becher(M, wurzel, samm, cx, D, L)
    _deckel(M, wurzel, samm, cx, D, L)
    _aufdruck(M, wurzel, samm, cx, D, L, aufdruck)
    _beine(M, wurzel, samm, cx, D, dx)

    # Anker: Pin-Namen wie im Katalog („+“ und „-“) exakt auf der Trägeroberfläche, dazu Prüfpunkte am Stopfen und Kopf
    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.002)
    _leer('+', gr, samm, (0.0, 0.0, 0.0))
    _leer('-', gr, samm, (dx * PIN_RASTER, 0.0, 0.0))
    _leer('PLUS_STOPFEN', gr, samm, (cx - P / 2.0, 0.0, Z_BECHER))
    _leer('MINUS_STOPFEN', gr, samm, (cx + P / 2.0, 0.0, Z_BECHER))
    _leer('ANKER_KOPF', gr, samm, (cx, 0.0, Z_BECHER + L))

    return wurzel, samm


def fuer_ohmwerk(kuerzel='470u-10v'):
    return baue(kuerzel=kuerzel)


def export_alle(ziel_basis=ZIEL, auswahl=None):
    ziel = os.path.join(ziel_basis, 'elko-jccon')
    os.makedirs(ziel, exist_ok=True)
    liste = auswahl or list(FASSUNGEN)
    for k in liste:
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

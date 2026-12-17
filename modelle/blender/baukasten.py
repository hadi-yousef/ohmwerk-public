# Baukasten für die Blender-Modelle von Ohmwerk: Netze in mm, Formen für Bauteile auf Leiterplatten, Aufdruck aus der Schrift Inter,
# Materialien. Läuft eigenständig in Blender 5.2 (ohne Fenster: Blender -b --factory-startup -P modelle/blender/bauen.py -- …).
#
# Herkunft: übernommen aus der Modellsammlung (3d/blender/bauteile/esp32_s3_devkit.py, Abschnitte „Baukasten“, „Materialien“, „Druck“,
# Kleinteile _chip/_transistor/_qfn, und 3d/blender/bausteine.py: material, setze, rgb), Stand 05.11.2026. Für Ohmwerk eigenständig gemacht:
# keine Pfade in die Modellsammlung, die Schrift kommt aus Blender selbst (Inter, SIL OFL 1.1, liegt jedem Blender bei: datafiles/fonts/Inter.woff2),
# UV-Abbildung als Parameter statt fest für eine Platine. Alle Maße in mm, z = 0 an der Unterseite der Leiterplatte, erst objekt() rechnet in Meter.
import bmesh, bpy, math, os
from mathutils import Vector

MM = 0.001
PLATINE_DICKE = 1.6              # [GESCHÄTZT] übliche Dicke; Kleinteile und Rückseite des TFT bauen auf dieser Höhe (wie in der Modellsammlung)
PAD_DICKE = 0.04                 # [GESCHÄTZT] sichtbar erhabene Verzinnung
Z_OBEN = PLATINE_DICKE
Z_PAD = Z_OBEN + PAD_DICKE
Z_DRUCK = Z_OBEN + 0.03

# ============================== Materialwerte (aus bausteine.py) ==============================
def material(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes['Principled BSDF']; return m, nt, p

def setze(p, **k):
    namen = {'farbe': 'Base Color', 'rau': 'Roughness', 'metall': 'Metallic', 'coat': 'Coat Weight', 'coat_rau': 'Coat Roughness',
             'emission': 'Emission Color', 'emission_st': 'Emission Strength', 'spec': 'Specular IOR Level', 'trans': 'Transmission Weight', 'ior': 'IOR'}
    for k_, v in k.items(): p.inputs[namen[k_]].default_value = v

def rgb(h, a=1.0):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c) + (a,)

def _m(name, **k):
    m = bpy.data.materials.get(name)
    if m: return m, None
    m, nt, p = material(name); setze(p, **k); return m, nt

def _noise_bump(m, nt, skala=9000.0, staerke=0.3, abstand=0.00002, rau=None):
    """Feine Unebenheit nur im Blender-Bild; die .glb behält die Grundwerte (der Exporter nimmt prozedurale Knoten nicht mit)."""
    p = nt.nodes['Principled BSDF']; tc = nt.nodes.new('ShaderNodeTexCoord')
    no = nt.nodes.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value = skala; no.inputs['Detail'].default_value = 4.0; nt.links.new(tc.outputs['Object'], no.inputs['Vector'])
    bu = nt.nodes.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = staerke; bu.inputs['Distance'].default_value = abstand
    nt.links.new(no.outputs['Fac'], bu.inputs['Height']); nt.links.new(bu.outputs['Normal'], p.inputs['Normal'])
    if rau:
        mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = rau[0]; mr.inputs['To Max'].default_value = rau[1]
        nt.links.new(no.outputs['Fac'], mr.inputs['Value']); nt.links.new(mr.outputs['Result'], p.inputs['Roughness'])

# ============================== Netze ==============================
def _kanten(bm, r, seg=2, winkel=35):
    if r <= 0: return
    bm.edges.ensure_lookup_table()
    k = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(winkel)]
    if k: bmesh.ops.bevel(bm, geom=k, offset=r, offset_type='OFFSET', segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)

def _bm(verts, faces):
    bm = bmesh.new(); vv = [bm.verts.new(v) for v in verts]
    for f in faces:
        try: bm.faces.new([vv[i] for i in f])
        except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    return bm

class Netz:
    """Sammelt Formen (mm) zu einem Objekt mit mehreren Materialien."""
    def __init__(s, name): s.name = name; s.v = []; s.f = []; s.m = []; s.mats = []
    def _i(s, mat):
        if mat not in s.mats: s.mats.append(mat)
        return s.mats.index(mat)
    def dazu(s, bm, mat, wahl=None):
        bm.verts.index_update(); o = len(s.v); i = s._i(mat)
        s.v.extend(tuple(v.co) for v in bm.verts)
        for f in bm.faces:
            s.f.append([o + v.index for v in f.verts]); s.m.append(s._i(wahl(f)) if wahl else i)
        bm.free()
    def flaeche(s, pts, mat):
        o = len(s.v); s.v.extend(tuple(p) for p in pts); s.f.append(list(range(o, o + len(pts)))); s.m.append(s._i(mat))
    def quader(s, x0, x1, y0, y1, z0, z1, mat, r=0.04, seg=2, schraege=0.0):
        """Kasten mit gerundeten Kanten; schraege > 0: Formteil mit umlaufender Trennkante in halber Höhe (wie vergossene Chips)."""
        if schraege:
            zm = (z0 + z1) / 2; ringe = [(z0, schraege), (zm, 0), (z1, schraege)]
            v = []
            for z, d in ringe: v += [(x0 + d, y0 + d, z), (x1 - d, y0 + d, z), (x1 - d, y1 - d, z), (x0 + d, y1 - d, z)]
            f = [(0, 3, 2, 1), (8, 9, 10, 11)]
            for k in range(2):
                for j in range(4): f.append((k * 4 + j, k * 4 + (j + 1) % 4, (k + 1) * 4 + (j + 1) % 4, (k + 1) * 4 + j))
            bm = _bm(v, f); _kanten(bm, r, seg, 12); s.dazu(bm, mat); return
        v = [(x, y, z) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        bm = _bm(v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
        _kanten(bm, r, seg); s.dazu(bm, mat)
    def prisma(s, poly, von, bis, mat, ebene='xy', r=0.0, seg=1, winkel=35):
        """Vieleck poly (a, b) von c=von bis c=bis. Ebene 'xy': (a, b, c), 'xz': (a, c, b), 'yz': (c, a, b)."""
        def P(a, b, c): return (a, b, c) if ebene == 'xy' else ((a, c, b) if ebene == 'xz' else (c, a, b))
        n = len(poly); v = [P(a, b, von) for a, b in poly] + [P(a, b, bis) for a, b in poly]
        f = [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))] + [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)]
        bm = _bm(v, f); _kanten(bm, r, seg, winkel); s.dazu(bm, mat)
    def dreh(s, cx, cy, profil, mat, seg=32, welle=None, r=0.0):
        """Drehkörper um z durch (cx, cy), Profil (Radius, z). welle(i, phi) verschiebt den Radius, damit Lötstellen nicht alle gleich sind."""
        v, f = [], []; n = len(profil)
        for i, (ra, z) in enumerate(profil):
            for j in range(seg):
                ph = 2 * math.pi * j / seg; rr = ra + (welle(i, ph) if welle else 0)
                v.append((cx + rr * math.cos(ph), cy + rr * math.sin(ph), z))
        for i in range(n - 1):
            for j in range(seg):
                a, b = i * seg + j, i * seg + (j + 1) % seg; f.append((a, b, b + seg, a + seg))
        f.append(tuple(range(seg - 1, -1, -1))); f.append(tuple((n - 1) * seg + j for j in range(seg)))
        bm = _bm(v, f); _kanten(bm, r, 1, 50); s.dazu(bm, mat)
    def kuppe(s, x0, x1, y0, y1, h, mat, z0=Z_OBEN, nx=8, ny=8):
        """Verzinnte Fläche: leicht gewölbt wie echtes Lot, nicht spiegelglatt."""
        v, f = [], []
        for j in range(ny + 1):
            for i in range(nx + 1):
                u, w = i / nx * 2 - 1, j / ny * 2 - 1
                k = (1 - abs(u) ** 5) * (1 - abs(w) ** 5)
                v.append((x0 + (x1 - x0) * (u + 1) / 2, y0 + (y1 - y0) * (w + 1) / 2, z0 + h * k ** 0.6))
        for j in range(ny):
            for i in range(nx):
                a = j * (nx + 1) + i; f.append((a, a + 1, a + nx + 2, a + nx + 1))
        s.dazu(_bm(v, f), mat)
    def kehle(s, a_aussen, a_innen, b0, b1, h, mat, achse='x', z0=Z_PAD):
        """Lötkehle: flach am Pad, steil am Bauteil. achse = Richtung vom Pad zum Bauteil."""
        pts = []
        for i in range(7):
            t = i / 6; pts.append((a_aussen + (a_innen - a_aussen) * t, z0 + h * t ** 2.6))
        pts.append((a_innen, z0 - 0.01)); pts.append((a_aussen, z0 - 0.01))
        s.prisma(pts, b0, b1, mat, ebene='xz' if achse == 'x' else 'yz', r=0.0)
    def fluegel(s, a_koerper, a_fuss, b, breite, z_austritt, mat, achse='x', dicke=0.22, z_boden=Z_PAD):
        """Gull-Wing-Beinchen vom Gehäuse zur Lötfläche, b = Mitte quer."""
        o, u = [], []; d = a_fuss - a_koerper; n = 14
        for i in range(n + 1):
            t = i / n; a = a_koerper + d * t
            z = z_austritt if t < 0.28 else (z_boden + dicke if t > 0.72 else z_boden + dicke + (z_austritt - z_boden - dicke) * (0.5 + 0.5 * math.cos(math.pi * (t - 0.28) / 0.44)))
            o.append((a, z)); u.append((a, z - dicke))
        s.prisma(o + u[::-1], b - breite / 2, b + breite / 2, mat, ebene='xz' if achse == 'x' else 'yz', r=0.025, winkel=60)
    def objekt(s, M, eltern, sammlung, uv=None, winkel=35, gewichtet=True, schluessel=None):
        """uv: Abbildung (x, y) in mm → (u, v) oder None."""
        me = bpy.data.meshes.new(s.name)
        me.from_pydata([(x * MM, y * MM, z * MM) for x, y, z in s.v], [], s.f); me.update()
        me.polygons.foreach_set('material_index', s.m)
        for m in s.mats: me.materials.append(M[m])
        if uv: uv_setzen(me, uv)
        me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(winkel)); me.update()
        ob = bpy.data.objects.new(s.name, me); sammlung.objects.link(ob); ob.parent = eltern
        ob['ow_teil'] = schluessel or s.name
        if gewichtet:
            w = ob.modifiers.new('Normalen', 'WEIGHTED_NORMAL'); w.keep_sharp = True; w.weight = 100
        return ob

def uv_setzen(me, abbildung, name='UVMap'):
    uv = me.uv_layers.new(name=name); co = me.vertices; d = uv.data
    for l in me.loops:
        p = co[l.vertex_index].co / MM; d[l.index].uv = abbildung(p.x, p.y)

def _leer(name, eltern, samm, ort, groesse=0.0006):
    ob = bpy.data.objects.new(name, None); samm.objects.link(ob); ob.parent = eltern; ob.location = Vector(ort) * MM
    ob.empty_display_size = groesse; ob.empty_display_type = 'PLAIN_AXES'; return ob

def _kurven(idblock, art):
    """Blender 5: Kurven liegen im Channelbag der Aktion."""
    from bpy_extras import anim_utils
    ad = idblock.animation_data
    if not ad or not ad.action: return
    cb = anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)
    if not cb: return
    for fc in cb.fcurves:
        for kp in fc.keyframe_points: kp.interpolation = art

# ============================== Schrift ==============================
def schrift_pfad():
    """Inter liegt jedem Blender bei (UI-Schrift, SIL OFL 1.1). Kein Pfad in ein anderes Projekt."""
    p = os.path.join(bpy.utils.system_resource('DATAFILES', path='fonts'), 'Inter.woff2')
    if not os.path.exists(p): raise FileNotFoundError(f'Schrift Inter fehlt in Blender: {p}')
    return p

def glyphen_roh(text, fett=0.0):
    """Text als Dreiecke (Punkte (x, y), Flächen) in Schrifteinheiten, ungeteilt."""
    cu = bpy.data.curves.new('tmp', 'FONT'); cu.font = bpy.data.fonts.load(schrift_pfad(), check_existing=True); cu.body = text; cu.size = 1; cu.resolution_u = 4; cu.fill_mode = 'BOTH'; cu.offset = fett
    ob = bpy.data.objects.new('tmp', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    vs = [(v.co.x, v.co.y) for v in me.vertices]; fs = [list(p.vertices) for p in me.polygons]
    bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    return vs, fs

_vorrat = {}
def glyphen(text, fett=0.0):
    """Inter als Geometrie: Versalhöhe 1 (gemessen am H), Grundlinie bei b = −0,5, Anfang bei a = 0. Gibt Punkte, Flächen und Länge zurück."""
    k = (text, round(fett, 4))
    if k in _vorrat: return _vorrat[k]
    hk = ('H', round(fett, 4), 'mass')
    if hk not in _vorrat: hv, _ = glyphen_roh('H', fett); _vorrat[hk] = (min(v[1] for v in hv), max(v[1] for v in hv))
    y0, y1 = _vorrat[hk]; s = 1 / (y1 - y0)
    vs, fs = glyphen_roh(text, fett)
    if not vs: _vorrat[k] = ([], [], 0.0); return _vorrat[k]
    x0 = min(v[0] for v in vs)
    _vorrat[k] = ([((x - x0) * s, (y - y0) * s - 0.5) for x, y in vs], fs, (max(v[0] for v in vs) - x0) * s)
    return _vorrat[k]

class Druck(Netz):
    """Aufdruck als flache Geometrie auf Höhe z (Lack + 0,03). Linien, Rahmen, Punkte und Text aus Inter; aus der Nähe beliebig scharf."""
    def __init__(s, name='Aufdruck', z=Z_DRUCK, mat='aufdruck'): super().__init__(name); s.z = z; s.mat = mat
    def _vieleck(s, pts):
        fl = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
        if fl < 0: pts = pts[::-1]   # gegen den Uhrzeigersinn: Fläche zeigt nach oben
        s.flaeche([(x, y, s.z) for x, y in pts], s.mat)
    def linie(s, pts, b=0.14):
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            d = Vector((x1 - x0, y1 - y0)); L = d.length
            if L < 1e-6: continue
            d /= L; n = Vector((-d.y, d.x)) * b / 2; e = d * b / 2
            s._vieleck([(x0 - e.x - n.x, y0 - e.y - n.y), (x1 + e.x - n.x, y1 + e.y - n.y), (x1 + e.x + n.x, y1 + e.y + n.y), (x0 - e.x + n.x, y0 - e.y + n.y)])
    def rahmen(s, x0, x1, y0, y1, b=0.14): s.linie([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], b)
    def punkt(s, x, y, r=0.16, seg=16): s._vieleck([(x + r * math.cos(2 * math.pi * j / seg), y + r * math.sin(2 * math.pi * j / seg)) for j in range(seg)])
    def text(s, t, x, y, h, richtung=(1, 0), anker='anfang', breite=1.0, fett=0.0, grundlinie=True):
        """Text mit Versalhöhe h. (x, y): Grundlinie am Anfang (wie TEXT in einer DXF) oder, mit grundlinie=False, Mitte der Versalhöhe.
        richtung: Leserichtung. anker 'anfang', 'mitte' oder 'ende' liegt auf (x, y)."""
        vs, fs, L = glyphen(t, fett)
        a_ref = {'anfang': 0.0, 'mitte': L / 2, 'ende': L}[anker]; b_ref = -0.5 if grundlinie else 0.0
        d = Vector(richtung).normalized(); u = Vector((-d.y, d.x))
        o = len(s.v); i = s._i(s.mat)
        for a, b in vs:
            p = Vector((x, y)) + d * ((a - a_ref) * breite * h) + u * ((b - b_ref) * h); s.v.append((p.x, p.y, s.z))
        for f in fs: s.f.append([o + k for k in f]); s.m.append(i)

# ============================== Kleinteile (Bauformen nach Norm, Lage je Platine) ==============================
def chip(k, lp, x, y, l, b, h, achse='x', koerper='chip_koerper', ende='chip_ende', pad_ueber=0.3, pad_quer=0.08):
    """Chipbauteil (Widerstand, Kondensator): Lötflächen, Kehlen, metallene Enden, Körper in der Mitte. l entlang achse."""
    e = max(0.18, l * 0.2)
    def R(a0, a1, b0, b1):   # lokale Länge a, Breite b → x/y
        return (x + a0, x + a1, y + b0, y + b1) if achse == 'x' else (x + b0, x + b1, y + a0, y + a1)
    for sg in (-1, 1):
        a0, a1 = sorted((sg * (l / 2 - e * 0.9), sg * (l / 2 + pad_ueber)))
        r = R(a0, a1, -b / 2 - pad_quer, b / 2 + pad_quer); lp.kuppe(r[0], r[1], r[2], r[3], 0.05, 'zinn', nx=6, ny=6)
        a0, a1 = sorted((sg * (l / 2 - e), sg * l / 2)); r = R(a0, a1, -b / 2, b / 2)
        k.quader(r[0], r[1], r[2], r[3], Z_PAD, Z_PAD + h, ende, r=min(0.05, h * 0.15))
        if achse == 'x': k.kehle(x + sg * (l / 2 + pad_ueber * 0.9), x + sg * (l / 2 - 0.01), y - b / 2, y + b / 2, h * 0.62, 'zinn', achse='x')
        else: k.kehle(y + sg * (l / 2 + pad_ueber * 0.9), y + sg * (l / 2 - 0.01), x - b / 2, x + b / 2, h * 0.62, 'zinn', achse='y')
    r = R(-l / 2 + e - 0.02, l / 2 - e + 0.02, -b / 2 + 0.015, b / 2 - 0.015)
    k.quader(r[0], r[1], r[2], r[3], Z_PAD + 0.005, Z_PAD + h - 0.012, koerper, r=min(0.05, h * 0.15))

def sot23(k, lp, x, y, einzeln=1, mat='schwarz'):
    """SOT-23 [Norm JEDEC TO-236: Körper 2,9 × 1,3 × 1,0, Beine im Raster 0,95]: Körper längs x, ein Bein auf der Seite einzeln (+1: +y, −1: −y)."""
    k.quader(x - 1.45, x + 1.45, y - 0.65, y + 0.65, Z_PAD + 0.1, Z_PAD + 0.95, mat, r=0.05, seg=2, schraege=0.06)
    for dx, sg in ((0, einzeln), (-0.95, -einzeln), (0.95, -einzeln)):
        k.fluegel(y + sg * 0.6, y + sg * 1.22, x + dx, 0.42, Z_PAD + 0.5, 'zinn', achse='y', dicke=0.12)
        ya, yb = sorted((y + sg * 0.85, y + sg * 1.42)); lp.kuppe(x + dx - 0.42, x + dx + 0.42, ya, yb, 0.05, 'zinn', nx=6, ny=6)

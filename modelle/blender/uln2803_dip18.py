# Parametrischer DIP-IC-Generator für Ohmwerk: Darlington-Motortreiber ULN2003A (DIP-16) und ULN2803A (DIP-18).
# Direktaufruf:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/uln2803_dip18.py
# exportiert bauteile/modelle/uln2803a-dip18/dip18.glb und bauteile/modelle/uln2003a-dip16/dip16.glb;
# fuer_ohmwerk(typ='uln2803a' | 'uln2003a') liefert (wurzel, sammlung) für modelle/blender/bauen.py.
#
# Quellen der Maße:
#   [TI-16]   Texas Instruments ULN2003A (SLRS027Q), Package Outline N0016A (PDIP-16):
#             Gehäuselänge D = 18,92–19,69 mm (Mitte 19,30 mm), Gehäusebreite E1 = 6,10–6,60 mm (Mitte 6,35 mm),
#             Körperhöhe A2 = 3,30 mm, Auflagefreiheit A1 ≥ 0,38 mm (Modell 0,85 mm → Oberkante 4,15 mm ≤ 4,57 mm),
#             Reihenabstand 7,62 mm, Stiftraster 2,54 mm, Schulterbreite 1,52 mm, Stiftbreite 0,46 mm, Blechdicke 0,25 mm.
#   [ST-18]   STMicroelectronics ULN2803A (DocID1536 Rev 4), S. 12, Tab. 7 & Abb. 19 (DIP-18 Mechanical Data):
#             Gehäuselänge D = 22,86–23,24 mm (Mitte 23,05 mm), Gehäusebreite E1 = 6,35–6,60 mm (Mitte 6,48 mm),
#             Körperhöhe A2 = 3,30 mm, Auflagefreiheit A1 ≥ 0,38 mm (Modell 0,85 mm → Oberkante 4,15 mm ≤ 4,32 mm max.),
#             Reihenabstand E = 7,62 mm, Stiftraster e = 2,54 mm, Schulterbreite B1 = 1,52 mm, Stiftbreite B = 0,46 mm, Blechdicke c = 0,25 mm.
#
# Rahmen: Direkt im Rahmen von Ohmwerk gebaut (mm in den Netzen, Umrechnung in Meter über MM = 0,001).
#   Pin 1 sitzt im Ursprung (0, 0, 0); Pins 1..N/2 entlang +x bei y = 0 (glTF z = 0, dz = 0);
#   Pins N/2+1..N von rechts nach links bei Blender y = +7,62 mm (wird mit export_yup=True zu glTF z = -7,62 mm, dz = -3);
#   Auflageebene der Schulterbeinchen auf z = 0 (glTF y = 0), Beinchen im Steckbrett bis z = -3,00 mm.
import bmesh, bpy, math, os, sys
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path: sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import MM, Netz, Druck, _bm, _kanten, _m, _noise_bump, _leer

RASTER = 2.54
REIHEN_ABSTAND = 3 * RASTER      # 7,62 mm (dz = -3)
AUFLAGE_Z = 0.85                 # [TI-16][ST-18] A1 ≥ 0,38 mm; mit A2 = 3,30 mm liegt Oberkante bei 4,15 mm
KOERPER_H = 3.30                 # [TI-16][ST-18] A2 = 3,30 mm
SCHRAEGE = 0.14                  # Formschräge je Formhälfte ab der Trennebene
BLECH_DICKE = 0.25               # [TI-16][ST-18] c = 0,25 mm
STIFT_BREITE = 0.46              # [TI-16][ST-18] B = 0,46 mm
SCHULTER_BREITE = 1.52           # [TI-16][ST-18] B1 = 1,52 mm
STIFT_TIEFE = -3.00              # Einstecktiefe unter der Trägeroberfläche

TYPEN = {
    'uln2003a': dict(
        name='ULN2003A_DIP16', ordner='uln2003a-dip16', datei='dip16.glb',
        pins=16, laenge=19.30, breite=6.35, hoehe=KOERPER_H, auflage=AUFLAGE_Z,
        aufdruck='ULN2003AN',
    ),
    'uln2803a': dict(
        name='ULN2803A_DIP18', ordner='uln2803a-dip18', datei='dip18.glb',
        pins=18, laenge=23.05, breite=6.48, hoehe=KOERPER_H, auflage=AUFLAGE_Z,
        aufdruck='ULN2803A',
    ),
}
TYPEN['dip16'] = TYPEN['uln2003a']
TYPEN['dip18'] = TYPEN['uln2803a']


def _materialien():
    M = {}
    M['epoxid'], nt = _m('DIP_Epoxid_Schwarz', farbe=BK.rgb('#17181b'), rau=0.46, spec=0.38)
    if nt: _noise_bump(M['epoxid'], nt, skala=9500.0, staerke=0.14, abstand=0.000012, rau=(0.40, 0.52))
    M['mulde'], _ = _m('DIP_Kerbe_Matt', farbe=BK.rgb('#101114'), rau=0.64, spec=0.22)
    M['zinn'], nt = _m('DIP_Bein_Zinn', farbe=BK.rgb('#d5d7d8'), metall=1.0, rau=0.25)
    if nt: _noise_bump(M['zinn'], nt, skala=6200.0, staerke=0.12, abstand=0.000008, rau=(0.20, 0.32))
    M['laser'], _ = _m('DIP_Lasergravur', farbe=BK.rgb('#c4beb2'), rau=0.64, spec=0.28)
    return M


def _kontur_ring(x0, x1, y0, y1, ym, d, r_kerbe=0.90, ecke=0.08, n_bogen=16):
    """2D-Umriss des DIP-Gehäuses mit Einzug d (Formschräge) und Halbrund-Kerbe an der Pin-1-Stirnseite (x0)."""
    xa, xb = x0 + d, x1 - d
    ya, yb = y0 + d, y1 - d
    rk = r_kerbe - 0.30 * d
    pts = [
        (xa + ecke, ya),
        (xb - ecke, ya),
        (xb, ya + ecke),
        (xb, yb - ecke),
        (xb - ecke, yb),
        (xa + ecke, yb),
        (xa, yb - ecke),
        (xa, ym + rk),
    ]
    # Halbrund-Kerbe nach innen (+x) von +90° bis -90°
    for k in range(1, n_bogen):
        w = math.pi / 2 - math.pi * k / n_bogen
        pts.append((xa + rk * math.cos(w), ym + rk * math.sin(w)))
    pts += [
        (xa, ym - rk),
        (xa, ya + ecke),
    ]
    return pts


def _deckel_flaeche(ring_pts, z_ebene, oben=True, loch=None):
    """Trianguliert eine ebene Deck- oder Bodenfläche (optional mit kreisrundem Loch für die Pin-1-Vertiefung)."""
    cu = bpy.data.curves.new('tmp_dip_deckel', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.resolution_u = 1
    def spline(pts):
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, (x, y) in zip(sp.points, pts): p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    spline(ring_pts)
    if loch:
        lx, ly, lr, n_seg = loch
        spline([(lx + lr * math.cos(2 * math.pi * j / n_seg), ly + lr * math.sin(2 * math.pi * j / n_seg)) for j in range(n_seg)])
    ob = bpy.data.objects.new('tmp_dip_deckel', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    vs = [(v.co.x, v.co.y, z_ebene) for v in me.vertices]
    fs = [list(p.vertices) if oben else list(reversed(p.vertices)) for p in me.polygons]
    bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    return vs, fs


def _gehaeuse(M, wurzel, samm, x0, x1, y0, y1, z0, z1):
    """Eigener Mesh-Knoten 'Gehaeuse' mit exakten Außenmaßen (x1-x0) × (y1-y0) × (z1-z0), Formschräge, Kerbe und Pin-1-Mulde."""
    ym = (y0 + y1) / 2; zm = (z0 + z1) / 2
    r_unten = _kontur_ring(x0, x1, y0, y1, ym, SCHRAEGE)
    r_mitte = _kontur_ring(x0, x1, y0, y1, ym, 0.0)
    r_oben = _kontur_ring(x0, x1, y0, y1, ym, SCHRAEGE)
    k = len(r_mitte)

    n = Netz('Gehaeuse')
    # Seitenwände über die drei Ringe (unten → Trennebene → oben); die Halbrund-Kerbe bekommt dunkleres Matt-Material
    v_wand = (
        [(x, y, z0) for x, y in r_unten]
        + [(x, y, zm) for x, y in r_mitte]
        + [(x, y, z1) for x, y in r_oben]
    )
    for band in (0, 1):
        for j in range(k):
            jn = (j + 1) % k
            pts = [
                v_wand[band * k + j],
                v_wand[band * k + jn],
                v_wand[(band + 1) * k + jn],
                v_wand[(band + 1) * k + j],
            ]
            ist_kerbe = (7 <= j <= 7 + 15)
            n.flaeche(pts, 'mulde' if ist_kerbe else 'epoxid')

    # Bodenfläche bei z = z0
    vb, fb = _deckel_flaeche(r_unten, z0, oben=False)
    ob_i = len(n.v); mi_e = n._i('epoxid')
    n.v.extend(vb)
    for f in fb:
        n.f.append([ob_i + idx for idx in f]); n.m.append(mi_e)

    # Deckfläche bei z = z1 mit kreisrunder Öffnung für die Pin-1-Vertiefung nahe Ecke (x0, y0)
    px1, py1, pr1 = x0 + 1.85, y0 + 1.25, 0.42
    vt, ft = _deckel_flaeche(r_oben, z1, oben=True, loch=(px1, py1, pr1, 24))
    ot_i = len(n.v)
    n.v.extend(vt)
    for f in ft:
        n.f.append([ot_i + idx for idx in f]); n.m.append(mi_e)

    # Konkave Pin-1-Vertiefung (geht von z1 nach innen bis z1 - 0,14 mm, überragt z1 nicht)
    mulde_prof = []
    for i in range(7):
        t = i / 6
        rr = max(0.005, pr1 * math.cos(t * math.pi / 2))
        zz = z1 - 0.14 * math.sin(t * math.pi / 2)
        mulde_prof.append((rr, zz))
    n.dreh(px1, py1, mulde_prof, 'mulde', seg=24)

    return n.objekt(M, wurzel, samm, winkel=28)


def _schulter_bein(netz, cx, y_reihe, y_koerper, z_trennebene, links_halb=False, rechts_halb=False):
    """Gestanztes DIP-Beinchen: Austritt an der Trennebene, 90°-Biegung, breite Schulter bis z = 0, schmaler Steckstift bis z = -3,00 mm."""
    c2 = BLECH_DICKE / 2
    sg = -1.0 if y_reihe < y_koerper else 1.0   # Richtung vom Körper nach außen zur Stiftreihe
    y_innen = y_koerper - sg * 0.25             # steckt im Epoxidkörper

    # Waagrechter Steg + 90°-Bogen in der yz-Ebene (volle Schulterbreite; Endpins mit echter Halbschulter)
    x_s0 = cx - (STIFT_BREITE / 2 if links_halb else SCHULTER_BREITE / 2)
    x_s1 = cx + (STIFT_BREITE / 2 if rechts_halb else SCHULTER_BREITE / 2)
    r_mittel = 0.28; z_bogen_unten = z_trennebene - r_mittel
    y_knick = y_reihe - sg * r_mittel

    aussen_yz = [(y_innen, z_trennebene + c2), (y_knick, z_trennebene + c2)]
    innen_yz = [(y_innen, z_trennebene - c2), (y_knick, z_trennebene - c2)]
    r_a, r_i = r_mittel + c2, max(0.04, r_mittel - c2)
    for k in range(1, 7):
        w = (math.pi / 2) * k / 6
        aussen_yz.append((y_knick + sg * r_a * math.sin(w), z_bogen_unten + r_a * math.cos(w) - c2))
        innen_yz.append((y_knick + sg * r_i * math.sin(w), z_bogen_unten + r_i * math.cos(w) + c2))

    # Das gebogene Oberteil reicht senkrecht bis knapp unter z_bogen_unten
    z_schulter_oben = z_bogen_unten + 0.02
    aussen_yz.append((y_reihe + sg * c2, z_schulter_oben))
    innen_yz.append((y_reihe - sg * c2, z_schulter_oben))
    poly_bogen = aussen_yz + list(reversed(innen_yz))
    netz.prisma(poly_bogen, x_s0, x_s1, 'zinn', ebene='yz', r=0.0, seg=1, winkel=45)

    # Senkrechter Teil in der Ebene y = y_reihe ± c2: breite Schulter → Schräge auf z = 0 → Steckstift bis z = -3,00 mm
    xb0, xb1 = cx - STIFT_BREITE / 2, cx + STIFT_BREITE / 2
    xs0, xs1 = cx - STIFT_BREITE * 0.26, cx + STIFT_BREITE * 0.26
    z_uebergang = 0.22
    z_spitze = STIFT_TIEFE + 0.34
    profil_xz = [
        (x_s0, z_schulter_oben + 0.02),
        (x_s1, z_schulter_oben + 0.02),
        (x_s1, z_uebergang),
        (xb1, 0.0),
        (xb1, z_spitze),
        (xs1, STIFT_TIEFE),
        (xs0, STIFT_TIEFE),
        (xb0, z_spitze),
        (xb0, 0.0),
        (x_s0, z_uebergang),
    ]
    netz.prisma(profil_xz, y_reihe - c2, y_reihe + c2, 'zinn', ebene='xz', r=0.018, seg=1, winkel=50)


def pin_koordinaten(anzahl):
    """Liefert (pin_name, dx, x_mm, y_blender_mm) für alle Pins 1..anzahl im 2,54-mm-Steckbrett-Raster."""
    halb = anzahl // 2
    for i in range(halb):
        yield str(i + 1), i, i * RASTER, 0.0
    for i in range(halb):
        dx = halb - 1 - i
        yield str(halb + 1 + i), dx, dx * RASTER, REIHEN_ABSTAND


def baue_dip(pins=18, laenge=23.05, breite=6.48, hoehe=KOERPER_H, auflage=AUFLAGE_Z, aufdruck='ULN2803A', name='ULN2803A_DIP18', sammlung=None):
    """Baut ein DIP-IC direkt im Rahmen von Ohmwerk in die Szene."""
    halb = pins // 2
    spanne_x = (halb - 1) * RASTER
    xm = spanne_x / 2
    ym = REIHEN_ABSTAND / 2
    x0, x1 = xm - laenge / 2, xm + laenge / 2
    y0, y1 = ym - breite / 2, ym + breite / 2
    z0, z1 = auflage, auflage + hoehe
    zm = (z0 + z1) / 2

    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung: S.collection.children.link(samm)
    M = _materialien()
    wurzel = bpy.data.objects.new(name, None); samm.objects.link(wurzel); wurzel.empty_display_size = 0.005

    _gehaeuse(M, wurzel, samm, x0, x1, y0, y1, z0, z1)

    beine = Netz('Beine')
    for pin_name, dx, px, py in pin_koordinaten(pins):
        yk = y0 if py < ym else y1
        _schulter_bein(beine, px, py, yk, zm, links_halb=(dx == 0), rechts_halb=(dx == halb - 1))
    beine.objekt(M, wurzel, samm, winkel=38)

    if aufdruck:
        dr = Druck('Aufdruck', z1 + 0.006, 'laser')
        dr.text(aufdruck, xm + 0.35, ym, 1.38, richtung=(1, 0), anker='mitte', breite=0.92, fett=0.02, grundlinie=False)
        dr.objekt(M, wurzel, samm, winkel=89, gewichtet=False)

    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.0015)
    for pin_name, _, px, py in pin_koordinaten(pins):
        _leer(pin_name, gr, samm, (px, py, 0.0), 0.0007)

    return wurzel, samm


def fuer_ohmwerk(typ='uln2803a'):
    if typ not in TYPEN:
        raise ValueError(f'Unbekannter DIP-Typ: {typ} ({", ".join(TYPEN)})')
    cfg = TYPEN[typ]
    return baue_dip(
        pins=cfg['pins'], laenge=cfg['laenge'], breite=cfg['breite'],
        hoehe=cfg['hoehe'], auflage=cfg['auflage'],
        aufdruck=cfg['aufdruck'], name=cfg['name'],
    )


def exportiere(typ, ziel_glb=None):
    """Exportiert ein DIP-Modell als .glb mit denselben glTF-Einstellungen wie modelle/blender/bauen.py."""
    cfg = TYPEN[typ]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _, samm = fuer_ohmwerk(typ=typ)
    projekt = os.path.dirname(os.path.dirname(HIER))
    basis = os.environ.get('ZIEL') or os.path.join(projekt, 'bauteile', 'modelle')
    glb = ziel_glb or os.path.join(basis, cfg['ordner'], cfg['datei'])
    os.makedirs(os.path.dirname(glb), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in samm.objects:
        if ob.type != 'LIGHT': ob.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=glb, export_format='GLB', use_selection=True, export_apply=True,
        export_extras=False, export_lights=False, export_cameras=False,
        export_animations=False, export_image_format='AUTO', export_yup=True,
    )
    print('GLB', glb, os.path.getsize(glb), flush=True)
    return glb


if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['uln2003a', 'uln2803a']
    for w in argv:
        exportiere(w)

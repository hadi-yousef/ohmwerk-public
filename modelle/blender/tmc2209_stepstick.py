# TMC2209 Schrittmotortreiber (StepStick V2.0) als Blender-Modell für Ohmwerk.
# Direktaufruf:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/tmc2209_stepstick.py
# schreibt bauteile/modelle/tmc2209-stepstick/v2-0.glb; fuer_ohmwerk() liefert (wurzel, sammlung) für modelle/blender/bauen.py.
#
# Quellen der Maße und Bauteile:
#   [Pololu]  Pololu StepStick Carrier Dimension Diagram (a4988-stepper-motor-driver-carrier-dimension-diagram.pdf):
#             Platine 0,8" × 0,6" = 20,32 × 15,24 mm, Stiftreihen 0,5" = 12,70 mm auseinander, 8 Stifte je Reihe im Raster 0,1" = 2,54 mm,
#             Randabstand der äußeren Stifte je 0,05" = 1,27 mm.
#   [TMC]     Analog Devices / Trinamic TMC2209 Datasheet Rev. 1.09 (16.02.2023), S. 9 (Pinbild, Draufsicht) und S. 114 (Package Outline QFN28):
#             Gehäuse 5,0 × 5,0 mm, Höhe typ. 0,85 mm (max. 0,90 mm), 28 Anschlüsse (7 je Seite) im Raster 0,50 mm, Mittelpad 3,3 × 3,3 mm.
#   [Foto]    Aufnahmen von Ober- und Unterseite eines Exemplars TMC2209 V2.0 (nicht veröffentlicht), vermessen am 16.12.2026:
#             beide Fotos auf den Rahmen dieses Modells entzerrt, Maßstab über die Platinenkanten (Oberseite) bzw. die Platinenenden (Unterseite)
#             mit 20,32 × 15,24 mm [Pololu], Lagen auf etwa ±0,3 mm. Ober- und Unterseite sind über die drei Prüflöcher (Durchkontaktierungen,
#             auf beiden Fotos) zugeordnet; die Seiten über das Pinbild [TMC]: Logikanschlüsse des ICs zeigen zur roten Leiste, Motorausgänge
#             und Messwiderstände zur schwarzen. Daraus mit der Pinfolge jeder StepStick-Fassung (Draufsicht: EN oben links, VM oben rechts):
#             Oberseite: vergoldete Kühlfläche 10,19 × 9,84 mm über dem IC mit 5 × 5 Durchkontaktierungen, Trimmer RP1 an der Kante neben VM,
#             drei Prüflöcher im Dreieck neben EN, goldener Schriftzug „TMC2209 V2.0“ quer am Ende DIR/GND, viereckiges Lötauge nur an VM,
#             keine Pinbeschriftung. Unterseite: TMC2209-LA mit Pin 1 zur Ecke DIR/Motorreihe, zwei Messwiderstände „R110“ an der schwarzen
#             Leiste, vier Widerstände „30E“, Keramikkondensatoren, zwei unbestückte Lötflächen.
#   [Norm]    Stiftleiste 2,54 mm (Kunststoffhöhe 2,50 mm, Vierkantstift 0,64 mm), Leiterplatte 1,60 mm, SMD-Bauformen 0603, 0805 und 1206 nach EIA.
#   [Modell]  Höhe des Trimmers RP1 1,48 mm über der Platine (Gesamthöhe über Träger 2,50 + 1,60 + 1,48 = 5,58 mm), Stiftlänge im Träger 3,00 mm,
#             Bauform der Kleinteile unten nach ihrer Größe im Foto.
#
# Rahmen: Direkt im Rahmen von Ohmwerk gebaut (mm in den Netzen, Umrechnung in Meter über MM = 0,001).
#   Anker EN liegt bei (0, 0, 0); Steuerreihe EN..DIR bei y = 0 (dx = 0..7 → x = 0..17,78);
#   Motorreihe VM..GND2 bei Blender y = +12,70 (wird beim glTF-Export mit export_yup=True zu z = -12,70 mm, dz = -5);
#   Trägeroberfläche bei z = 0 (wird zu glTF y = 0).
import bmesh, bpy, math, os, random, sys
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path: sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import MM, Netz, Druck, _bm, _kanten, _m, _noise_bump, _leer

# ============================== Maße in mm ==============================
RASTER = 2.54                    # [Pololu][Norm] 0,1" Stiftraster
REIHE_Y = {'steuer': 0.0, 'motor': 5 * RASTER}   # [Pololu] 0,5" = 12,70 mm Reihenabstand (Blender +y → glTF -z)
PINS_STEUER = ('EN', 'MS1', 'MS2', 'SPREAD', 'PDN_UART1', 'PDN_UART2', 'STEP', 'DIR')
PINS_MOTOR = ('VM', 'GND1', 'M2B', 'M2A', 'M1A', 'M1B', 'VIO', 'GND2')
PIN_ECKIG = 'VM'                 # [Foto] einziges viereckiges Lötauge der Oberseite, alle anderen rund

BRETT_X = (-1.27, 19.05)         # [Pololu] 20,32 mm lang (8 × 2,54), Stifte 0..17,78 mittig mit 1,27 mm Randabstand
BRETT_Y = (-1.27, 13.97)         # [Pololu] 15,24 mm breit (6 × 2,54), Reihen 0 und 12,70 mittig mit 1,27 mm Randabstand
ECKE_R = 0.28                    # [Modell] leicht gebrochene Platinenecken, Tangenten bleiben exakt auf BRETT_X/BRETT_Y

STIFTLEISTE_HOEHE = 2.50         # [Norm] Kunststoffkörper sitzt von z = 0,00 bis z = 2,50 auf dem Träger
STIFTLEISTE_HALB = 1.24          # [Norm] halbe Breite des Kunststoffkörpers (2,48 mm, innerhalb der Platinenkante 1,27 mm)
PLATINE_DICKE = 1.60             # [Norm] Leiterplatte von z = 2,50 bis z = 4,10
Z_UNTEN = STIFTLEISTE_HOEHE      # 2,50 mm: Unterseite der Leiterplatte
Z_OBEN = Z_UNTEN + PLATINE_DICKE # 4,10 mm: Oberseite der Leiterplatte
PAD_DICKE = 0.035                # [Modell] Schichtdicke der vergoldeten Kupferflächen
Z_PAD_OBEN = Z_OBEN + PAD_DICKE
Z_PAD_UNTEN = Z_UNTEN - PAD_DICKE
Z_DRUCK_OBEN = Z_OBEN + 0.032
Z_AUF_PAD = Z_PAD_OBEN + 0.010   # Bohrungen und Ringe auf der Kühlfläche liegen 0,01 mm darüber (kein Flimmern)

LOCH_D = 1.00                    # [Norm] Stiftbohrung
PAD_D = 1.64                     # [Foto] Lötauge Ø 1,64 mm, an VM Quadrat 1,64 mm (Radius 0,82 < 1,27 mm Randabstand)
STIFT_KANTE = 0.64               # [Norm] Vierkantstift 0,64 mm
STIFT_TIEFE = -3.00              # [Modell] Stiftspitze 3,00 mm unter der Trägeroberfläche
STIFT_UEBER_OBEN = 0.72          # [Modell] gelöteter Stiftstummel oben (z bis ~4,86 mm, unterhalb Trimmer 5,58 mm)
LOET_HOEHE = 0.78                # [Modell] Lötkegel oben

# Oberseite [Foto, vermessen]: Kühlfläche, Durchkontaktierungen, Prüflöcher, Trimmer RP1, Aufdruck
KUEHL_X = (4.04, 14.23)          # vergoldete Kühlfläche: 10,19 mm entlang der Reihen …
KUEHL_Y = (1.52, 11.36)          # … und 9,84 mm quer, über dem Treiber-IC
KUEHL_KERBE = (5.27, 0.30)       # halbrunde Aussparung in der Kante x = 14,23: Mitte y, Radius
KUEHL_ECKE_R = 0.48              # Ecke (14,23 | 1,52) als Viertelkreis ausgespart
VIA_XS = (7.86, 8.62, 9.42, 10.19, 10.98)   # 5 × 5 Durchkontaktierungen über dem IC (Bohrung Ø 0,24)
VIA_YS = (7.90, 7.27, 6.52, 5.72, 5.06)
VIA_R = 0.12
VIA_VERZINNT = ((8.62, 7.27), (10.19, 7.27), (8.62, 5.72), (10.19, 5.72))   # vier davon verzinnt, Ring Ø 0,73
VIA_VERZINNT_R = 0.365
VIA_FREI = ((6.94, 9.00), (11.77, 9.01))    # zwei Vias, Ring Ø 0,75 in einer Freistellung Ø 0,97
VIA_FREI_R = (0.375, 0.485)
VIA_KLEIN = ((4.89, 10.94), (4.89, 10.31), (14.08, 10.92), (14.08, 10.27), (6.36, 4.13))   # weitere Bohrungen in der Kühlfläche
VIA_LACK = ((2.35, 8.64), (2.35, 7.71), (2.79, 5.81), (3.48, 3.71), (3.48, 2.89), (14.94, 3.74), (17.28, 4.71), (18.01, 4.66),
            (18.35, 3.69), (18.45, 2.37), (17.43, 8.66), (17.67, 9.54), (18.28, 11.39))   # abgedeckte Vias im Lack, Ø ~0,3

PRUEF_LOECHER = ((-0.15, 5.08), (-0.15, 2.52), (1.60, 3.81))   # drei durchkontaktierte Prüflöcher im Dreieck neben EN
PRUEF_LOCH_D = 1.00              # Bohrung Ø 1,00
PRUEF_RING_SW = 1.56             # achteckiger Ring, Schlüsselweite 1,56

RP1_MITTE = (0.375, 8.575)       # Trimmer an der Kante neben VM: Sockel x -1,20..1,95, y 6,75..10,40
RP1_BASIS = (3.15, 3.65, 0.76)   # Sockel 3,15 × 3,65 mm, Höhe 0,76 [Modell]
RP1_HOEHE = 1.48                 # [Modell] Höhe über Z_OBEN → Oberkante exakt bei 4,10 + 1,48 = 5,58 mm
RP1_ROTOR = (0.30, 8.83, 1.25)   # Metallrotor: Mitte x, y und Radius
RP1_SCHLEIFER = (0.40, 11.00, 1.05, 0.92)   # Schleiferanschluss zur Motorreihe: Mitte x, y, Breite (x), Länge (y)
RP1_ENDEN = ((-0.40, 6.68), (1.355, 6.68))  # zwei Endanschlüsse zur Steuerreihe …
RP1_ENDE_MASS = (1.02, 0.97)                # … je 1,02 × 0,97 mm
RP1_RAHMEN = (((-1.20, 10.65), (-0.57, 10.65)), ((1.33, 10.65), (2.07, 10.65), (2.07, 7.27)))   # weißer Bestückungsrahmen
RP1_TEXT = (3.06, 9.10, 1.12, 2.30)      # „RP1“: Mitte x, Mitte y, Versalhöhe, Länge; liest zur Steuerreihe, Buchstabenoberkante zu DIR
SCHRIFT = (16.33, 6.735, 1.22, 11.07)    # „TMC2209 V2.0“ (gold) in derselben Richtung, quer am Ende DIR/GND
TEXT_RICHTUNG = (0, -1)

# Unterseite [TMC][Foto, vermessen]: Treiber-IC TMC2209-LA (QFN28), Messwiderstände, Widerstände, Kondensatoren
IC_MITTE = (9.49, 6.32)          # mittig unter den 5 × 5 Durchkontaktierungen
IC_KANTE = 5.00                  # [TMC] QFN28 5,0 × 5,0 mm
IC_HOEHE = 0.85                  # [TMC] QFN28 typ. 0,85 mm (max. 0,90 mm) → z = 1,65 .. 2,50 mm
IC_PIN1 = (1.80, 1.80)           # Pin-1-Punkt zur Ecke DIR/Motorreihe (Abstand von der Mitte)
IC_TEXT = (('TMC2209-LA', 9.55, 5.98, 4.00), ('GERMANY', 10.18, 4.50, 2.65))   # Zeile: Mitte x, Mitte y, Länge; liest nach −x
IC_TEXT_H = 0.48
BAUFORM = {'0603': (1.60, 0.80), '0805': (2.00, 1.25), '1206': (3.20, 1.60)}   # [Norm] Länge × Breite
WIDERSTAENDE = (   # x, y, Bauform, Achse, Aufdruck, Leserichtung des Aufdrucks (von unten)
    (6.94, 10.40, '1206', 'x', 'R110', (1, 0)),     # R7, Messwiderstand
    (11.97, 10.40, '1206', 'x', 'R110', (-1, 0)),   # R6, Messwiderstand
    (0.32, 8.54, '0805', 'y', '30E', (0, -1)),      # R4
    (4.25, 5.76, '0805', 'x', '30E', (-1, 0)),      # R2
    (4.25, 4.26, '0805', 'x', '30E', (-1, 0)),      # R1
    (17.22, 2.18, '0805', 'x', '30E', (-1, 0)),
    (11.60, 2.10, '0805', 'x', None, None),         # Aufdruck auf dem Foto nicht sicher lesbar, bleibt leer
)
KONDENSATOREN = (   # x, y, Bauform, Achse
    (4.91, 8.87, '0805', 'x'), (13.96, 8.85, '0805', 'x'), (13.69, 6.16, '0805', 'y'), (15.63, 6.07, '0805', 'y'),
    (17.31, 10.26, '0805', 'x'), (17.27, 3.50, '0805', 'x'), (17.66, 6.38, '1206', 'y'),
)
LEER_0603 = ((13.58, 3.57), (14.46, 2.08))   # unbestückte, verzinnte Lötflächen (Abstand 1,55 mm), längs x
LACK_KACHEL = 4.0


def alle_pins():
    for dx, name in enumerate(PINS_STEUER):
        yield 'steuer', dx, name, dx * RASTER, REIHE_Y['steuer']
    for dx, name in enumerate(PINS_MOTOR):
        yield 'motor', dx, name, dx * RASTER, REIHE_Y['motor']


# ============================== Materialien ==============================
def _lack_normalen(px=256):
    """Feine Struktur des mattschwarzen Lötstopplacks als nahtloses Normalenbild."""
    import numpy as np
    name = f'StepStick_Lack_Normalen_{px}'
    if name in bpy.data.images: return bpy.data.images[name]
    rng = np.random.default_rng(2209)
    def rauschen(raster, stark):
        n = px // raster; k = rng.random((n, n), dtype=np.float32)
        k = np.concatenate((k, k[:1]), 0); k = np.concatenate((k, k[:, :1]), 1)
        t = np.arange(px, dtype=np.float32) / raster; i = t.astype(int); f = t - i
        a = k[i][:, i] * (1 - f[None, :]) + k[i][:, i + 1] * f[None, :]
        b = k[i + 1][:, i] * (1 - f[None, :]) + k[i + 1][:, i + 1] * f[None, :]
        return (a * (1 - f[:, None]) + b * f[:, None] - 0.5) * stark
    h = rauschen(16, 0.55) + rauschen(4, 0.22)
    gy = np.gradient(np.concatenate((h[-1:], h, h[:1]), 0))[0][1:-1]
    gx = np.gradient(np.concatenate((h[:, -1:], h, h[:, :1]), 1))[1][:, 1:-1]
    nx, ny = -gx * 0.75, -gy * 0.75; n = np.sqrt(nx * nx + ny * ny + 1)
    im = bpy.data.images.new(name, px, px, alpha=False); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.stack((nx / n * 0.5 + 0.5, ny / n * 0.5 + 0.5, 1 / n * 0.5 + 0.5, np.ones_like(n)), -1).astype(np.float32).ravel())
    im.update(); im.pack()
    return im


def _materialien():
    M = {}
    for sch, name in (('oben', 'TMC_Lack_Oben'), ('unten', 'TMC_Lack_Unten')):
        m = bpy.data.materials.get(name)
        if not m:
            m, nt, p = BK.material(name)
            BK.setze(p, farbe=BK.rgb('#111215'), rau=0.38, coat=0.18, coat_rau=0.18, spec=0.28)
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = _lack_normalen()
            nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.30
            nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
        M['lack_' + sch] = m
    M['fr4'], _ = _m('TMC_FR4_Kante', farbe=BK.rgb('#3d3b33'), rau=0.65)
    M['gold'], _ = _m('TMC_ENIG_Gold', farbe=BK.rgb('#e5c778'), metall=1.0, rau=0.25)
    M['gold_innen'], _ = _m('TMC_Via_Innen', farbe=BK.rgb('#8b7338'), metall=1.0, rau=0.45)
    M['loch'], _ = _m('TMC_Bohrung', farbe=BK.rgb('#060607'), rau=0.55)
    M['zinn'], nt = _m('TMC_Zinn', farbe=BK.rgb('#d4d5d2'), metall=1.0, rau=0.24)
    if nt: _noise_bump(M['zinn'], nt, skala=5200.0, staerke=0.32, abstand=0.00004, rau=(0.16, 0.32))
    M['stift'], _ = _m('TMC_Stift', farbe=BK.rgb('#e2c882'), metall=1.0, rau=0.24)
    M['leiste_rot'], nt = _m('TMC_Leiste_Rot', farbe=BK.rgb('#b51f1b'), rau=0.44, spec=0.45)
    if nt: _noise_bump(M['leiste_rot'], nt, skala=7000.0, staerke=0.10, abstand=0.00001)
    M['leiste_schwarz'], nt = _m('TMC_Leiste_Schwarz', farbe=BK.rgb('#151518'), rau=0.48, spec=0.45)
    if nt: _noise_bump(M['leiste_schwarz'], nt, skala=7000.0, staerke=0.12, abstand=0.00001)
    M['ic_gehaeuse'], _ = _m('TMC_QFN_Epoxid', farbe=BK.rgb('#17181b'), rau=0.46, spec=0.35)
    M['keramik_trim'], _ = _m('TMC_Trimmer_Keramik', farbe=BK.rgb('#e6e2d8'), rau=0.48, spec=0.35)
    M['metall_trim'], _ = _m('TMC_Trimmer_Rotor', farbe=BK.rgb('#c9ccd0'), metall=1.0, rau=0.28)
    M['chip_koerper'], _ = _m('TMC_Widerstand', farbe=BK.rgb('#16171a'), rau=0.42)
    M['chip_ende'], _ = _m('TMC_SMD_Ende', farbe=BK.rgb('#cecfc9'), metall=1.0, rau=0.28)
    M['keramik'], _ = _m('TMC_Keramik', farbe=BK.rgb('#8c6f50'), rau=0.48, spec=0.42)
    M['aufdruck'], _ = _m('TMC_Aufdruck_Weiss', farbe=BK.rgb('#ecece4'), rau=0.68, spec=0.30)
    M['gravur'], _ = _m('TMC_IC_Gravur', farbe=BK.rgb('#9e9a90'), rau=0.62, spec=0.25)
    return M


# ============================== Leiterplatte & Durchkontaktierungen ==============================
def _umriss_platine():
    """Rechteck 20,32 × 15,24 mm mit gerundeten Ecken; Geraden liegen exakt auf BRETT_X und BRETT_Y."""
    x0, x1 = BRETT_X; y0, y1 = BRETT_Y; r = ECKE_R; seg = 6
    ecken = [
        (x1 - r, y0 + r, -math.pi / 2, 0.0),
        (x1 - r, y1 - r, 0.0, math.pi / 2),
        (x0 + r, y1 - r, math.pi / 2, math.pi),
        (x0 + r, y0 + r, math.pi, 1.5 * math.pi),
    ]
    pts = []
    for cx, cy, a0, a1 in ecken:
        for k in range(seg + 1):
            a = a0 + (a1 - a0) * k / seg
            pts.append((round(cx + r * math.cos(a), 6), round(cy + r * math.sin(a), 6)))
    return pts


def _leiterplatte(M, wurzel, samm):
    """Eigener Mesh-Knoten 'Leiterplatte' (20,32 × 15,24 × 1,60 mm) mit 16 Stiftlöchern und 3 Prüflöchern."""
    cu = bpy.data.curves.new('tmp_lp', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
    cu.extrude = PLATINE_DICKE / 2; cu.resolution_u = 1
    def spline(pts):
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, (x, y) in zip(sp.points, pts): p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    spline(_umriss_platine())
    r_pin = LOCH_D / 2
    for _, _, _, x, y in alle_pins():
        spline([(x + r_pin * math.cos(2 * math.pi * j / 20), y + r_pin * math.sin(2 * math.pi * j / 20)) for j in range(20)])
    r_pruef = PRUEF_LOCH_D / 2
    for px, py in PRUEF_LOECHER:
        spline([(px + r_pruef * math.cos(2 * math.pi * j / 20), py + r_pruef * math.sin(2 * math.pi * j / 20)) for j in range(20)])
    ob = bpy.data.objects.new('tmp_lp', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.ops.translate(bm, verts=list(bm.verts), vec=(0, 0, Z_UNTEN + PLATINE_DICKE / 2))
    bm.normal_update(); bm.verts.index_update()
    n = Netz('Leiterplatte')
    n.v = [tuple(v.co) for v in bm.verts]
    n.f = [[v.index for v in f.verts] for f in bm.faces]
    n.m = [n._i('lack_oben') if f.normal.z > 0.95 else (n._i('lack_unten') if f.normal.z < -0.95 else n._i('fr4')) for f in bm.faces]
    bm.free(); bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    o = n.objekt(M, wurzel, samm, uv=lambda x, y: (x / LACK_KACHEL, y / LACK_KACHEL), winkel=30, gewichtet=False)
    for p_ in o.data.polygons: p_.use_smooth = abs(p_.normal.z) <= 0.95
    return o


def _durchkontaktierung(n, cx, cy, ra, ri, mat='gold', form='rund', seg=32):
    """Vergoldetes Lötauge auf Ober- und Unterseite der Leiterplatte samt Hülse.
    form 'rund' (ra = Radius), 'eckig' (Quadrat, ra = halbe Kante) oder 'achteck' (ra = halbe Schlüsselweite, Seiten achsparallel)."""
    v, f = [], []
    for j in range(seg):
        ph = 2 * math.pi * j / seg; c, si = math.cos(ph), math.sin(ph)
        if form == 'eckig':
            q = ra * 0.96 / max(abs(c), abs(si)); ax, ay = q * c, q * si
        elif form == 'achteck':
            d = (ph + math.pi / 8) % (math.pi / 4) - math.pi / 8; q = ra / math.cos(d); ax, ay = q * c, q * si
        else:
            ax, ay = ra * c, ra * si
        kr = 1 - 0.04 / ra
        v += [
            (cx + ax, cy + ay, Z_OBEN - 0.004),
            (cx + ax * kr, cy + ay * kr, Z_PAD_OBEN),
            (cx + (ri + 0.03) * c, cy + (ri + 0.03) * si, Z_PAD_OBEN),
            (cx + ri * c, cy + ri * si, Z_OBEN - 0.04),
            (cx + ri * c, cy + ri * si, Z_UNTEN + 0.04),
            (cx + (ri + 0.03) * c, cy + (ri + 0.03) * si, Z_PAD_UNTEN),
            (cx + ax * kr, cy + ay * kr, Z_PAD_UNTEN),
            (cx + ax, cy + ay, Z_UNTEN + 0.004),
        ]
    k = 8
    for j in range(seg):
        for i in range(k - 1):
            f.append((j * k + i, j * k + i + 1, ((j + 1) % seg) * k + i + 1, ((j + 1) % seg) * k + i))
    n.dazu(_bm(v, f), mat)


def _ring_flach(n, cx, cy, ri, ra, z, mat, seg=32):
    """Flacher Kreisring auf Höhe z, Fläche nach oben."""
    v, f = [], []
    for j in range(seg):
        ph = 2 * math.pi * j / seg; c, s = math.cos(ph), math.sin(ph)
        v += [(cx + ri * c, cy + ri * s, z), (cx + ra * c, cy + ra * s, z)]
    for j in range(seg):
        a, b = 2 * j, 2 * ((j + 1) % seg)
        f.append((a, a + 1, b + 1, b))
    n.dazu(_bm(v, f), mat)


def _scheibe(n, cx, cy, r, z, mat, seg=20):
    """Flache Kreisscheibe auf Höhe z, Fläche nach oben (Bohrung, abgedecktes Via)."""
    n.flaeche([(cx + r * math.cos(2 * math.pi * j / seg), cy + r * math.sin(2 * math.pi * j / seg), z) for j in range(seg)], mat)


def _lotaugen_und_pruefloecher(M, wurzel, samm):
    """16 vergoldete Lötaugen (VM viereckig) und, als eigener Knoten 'Pruefloecher', drei achteckige Prüflöcher neben EN."""
    n = Netz('Kupfer_Gold')
    for _, _, name, cx, cy in alle_pins():
        _durchkontaktierung(n, cx, cy, PAD_D / 2, LOCH_D / 2, mat='gold', form='eckig' if name == PIN_ECKIG else 'rund', seg=28)
    # abgedeckte Vias im Lötstopplack: kleine dunkle Punkte
    for vx, vy in VIA_LACK:
        _scheibe(n, vx, vy, 0.15, Z_OBEN + 0.006, 'loch', seg=14)
    n.objekt(M, wurzel, samm, winkel=55, gewichtet=False)
    p = Netz('Pruefloecher')
    for px, py in PRUEF_LOECHER:
        _durchkontaktierung(p, px, py, PRUEF_RING_SW / 2, PRUEF_LOCH_D / 2, mat='gold', form='achteck', seg=32)
    return p.objekt(M, wurzel, samm, winkel=40, gewichtet=False)


def _kuehl_umriss():
    """Umriss der Kühlfläche gegen den Uhrzeigersinn: Rechteck mit Viertelkreis an der Ecke (x1 | y0) und halbrunder Kerbe in der Kante x1."""
    x0, x1 = KUEHL_X; y0, y1 = KUEHL_Y; yk, rk = KUEHL_KERBE; re = KUEHL_ECKE_R
    pts = [(x0, y0), (x1 - re, y0)]
    for k in range(1, 8):
        t = math.pi - (math.pi / 2) * k / 8
        pts.append((x1 + re * math.cos(t), y0 + re * math.sin(t)))
    pts += [(x1, y0 + re), (x1, yk - rk)]
    for k in range(1, 12):
        t = 1.5 * math.pi - math.pi * k / 12
        pts.append((x1 + rk * math.cos(t), yk + rk * math.sin(t)))
    pts += [(x1, yk + rk), (x1, y1), (x0, y1)]
    return pts


def _kuehlflaeche(M, wurzel, samm):
    """Eigener Knoten 'Kuehlflaeche': vergoldete Fläche 10,19 × 9,84 mm mit 5 × 5 Durchkontaktierungen (vier verzinnt),
    zwei Vias in Freistellungen und weiteren Bohrungen, Lage wie auf dem Foto vermessen."""
    n = Netz('Kuehlflaeche')
    n.prisma(_kuehl_umriss(), Z_OBEN - 0.003, Z_PAD_OBEN, 'gold', r=0.0)
    verzinnt = set(VIA_VERZINNT)
    for vx in VIA_XS:
        for vy in VIA_YS:
            if (vx, vy) in verzinnt: _ring_flach(n, vx, vy, VIA_R + 0.02, VIA_VERZINNT_R, Z_AUF_PAD, 'zinn', seg=24)
            _scheibe(n, vx, vy, VIA_R, Z_AUF_PAD + 0.002, 'loch', seg=16)
    ri, ra = VIA_FREI_R
    for vx, vy in VIA_FREI:
        _ring_flach(n, vx, vy, ri, ra, Z_AUF_PAD, 'lack_oben', seg=32)
        _scheibe(n, vx, vy, VIA_R, Z_AUF_PAD + 0.002, 'loch', seg=16)
    for vx, vy in VIA_KLEIN:
        _scheibe(n, vx, vy, VIA_R, Z_AUF_PAD + 0.002, 'loch', seg=16)
    return n.objekt(M, wurzel, samm, winkel=55, gewichtet=False)


# ============================== Stiftleisten & Lötstellen ==============================
def _stiftleisten(M, wurzel, samm):
    """Rote 8-polige Stiftleiste (EN..DIR) und schwarze 8-polige Stiftleiste (VM..GND2) mit Stiften und Lötkegeln."""
    rnd = random.Random(2209); objekte = []
    for reihe, mat_leiste, titel in (('steuer', 'leiste_rot', 'Stiftleiste_Steuer'), ('motor', 'leiste_schwarz', 'Stiftleiste_Motor')):
        n = Netz(titel); cy = REIHE_Y[reihe]; bb = STIFTLEISTE_HALB; k = 0.38
        for dx in range(8):
            cx = dx * RASTER
            h0 = RASTER / 2 - (0.03 if dx == 0 else 0.0)
            h1 = RASTER / 2 - (0.03 if dx == 7 else 0.0)
            poly = [
                (cx - h0 + k, cy - bb), (cx + h1 - k, cy - bb),
                (cx + h1, cy - bb + k), (cx + h1, cy + bb - k),
                (cx + h1 - k, cy + bb), (cx - h0 + k, cy + bb),
                (cx - h0, cy + bb - k), (cx - h0, cy - bb + k),
            ]
            n.prisma(poly, 0.0, Z_UNTEN - 0.004, mat_leiste, r=0.045, seg=1, winkel=55)

            # Vierkantstift von z = -3,00 mm bis über die Oberseite der Platine
            a = STIFT_KANTE / 2
            zo = Z_PAD_OBEN + STIFT_UEBER_OBEN * rnd.uniform(0.92, 1.04)
            zu = STIFT_TIEFE; sp = 0.42
            ringe = [(zu, a * 0.42), (zu + sp, a), (zo - 0.12, a), (zo, a * 0.76)]
            v, f = [], []
            for z, q in ringe:
                v += [(cx - q, cy - q, z), (cx + q, cy - q, z), (cx + q, cy + q, z), (cx - q, cy + q, z)]
            for i in range(len(ringe) - 1):
                for j in range(4):
                    f.append((i * 4 + j, i * 4 + (j + 1) % 4, (i + 1) * 4 + (j + 1) % 4, (i + 1) * 4 + j))
            f.append((3, 2, 1, 0)); f.append(tuple(12 + j for j in range(4)))
            bm = _bm(v, f); _kanten(bm, 0.03, 1, 60); n.dazu(bm, 'stift')
        objekte.append(n.objekt(M, wurzel, samm, winkel=32))

    # Lötkegel auf der Oberseite (z = 4,135 .. ~4,98 mm, sicher unter RP1 5,58 mm) und kleine Kehle unten
    loet = Netz('Loetstellen'); rnd_l = random.Random(16); ra = PAD_D / 2 * 0.94; rs = STIFT_KANTE / 2 * 1.12
    for _, _, _, cx, cy in alle_pins():
        hh = LOET_HOEHE * rnd_l.uniform(0.88, 1.04); ph0 = rnd_l.uniform(0, 6.28); am = rnd_l.uniform(0.012, 0.04)
        prof = []
        for i in range(11):
            t = i / 10
            r = rs + (ra - rs) * (1 - t) ** 1.25 * (1 - 0.16 * math.sin(math.pi * t))
            prof.append((r, Z_PAD_OBEN - 0.008 + hh * (1 - (1 - t) ** 1.55)))
        for q, dz in ((0.82, 0.04), (0.45, 0.07), (0.02, 0.08)):
            prof.append((rs * q, Z_PAD_OBEN + hh + dz))
        loet.dreh(cx, cy, prof, 'zinn', seg=22,
                  welle=lambda i, ph, ph0=ph0, am=am: am * math.sin(2 * ph + ph0) * (1 - i / 13))
    objekte.append(loet.objekt(M, wurzel, samm, winkel=70, gewichtet=False))
    return objekte


# ============================== SMD-Trimmer RP1 (Oberseite) ==============================
def _trimmer_rp1(M, wurzel, samm):
    """SMD-Trimmer RP1 an der Kante neben VM: weißer Sockel, Schleiferanschluss zur Motorreihe, zwei Endanschlüsse zur Steuerreihe,
    runder Metallrotor mit Kreuzschlitz bis exakt z = 5,58 mm."""
    cx, cy = RP1_MITTE; bx, by, bh = RP1_BASIS[0] / 2, RP1_BASIS[1] / 2, RP1_BASIS[2]
    rx, ry, rr = RP1_ROTOR
    z0 = Z_PAD_OBEN; z_sockel = z0 + bh; z_top = Z_OBEN + RP1_HOEHE   # exakt 4,10 + 1,48 = 5,58 mm
    n = Netz('Trimmer_RP1')

    # Drei SMD-Anschlüsse: verzinnte Lötfläche wie im Foto, Metallfahne vom Sockel bis auf die Lötfläche
    sx, sy, sb, sl = RP1_SCHLEIFER; eb, el = RP1_ENDE_MASS
    for px, py, pb, pl, richtung in [(sx, sy, sb, sl, 1)] + [(ex, ey, eb, el, -1) for ex, ey in RP1_ENDEN]:
        n.kuppe(px - pb / 2, px + pb / 2, py - pl / 2, py + pl / 2, 0.06, 'zinn', z0=Z_OBEN, nx=5, ny=5)
        kante = cy + richtung * by                       # Sockelkante, an der die Fahne austritt
        fa, fb = sorted((kante - richtung * 0.15, py + richtung * (pl / 2 - 0.12)))
        n.quader(px - pb * 0.40, px + pb * 0.40, fa, fb, z0, z0 + 0.30, 'chip_ende', r=0.02, seg=1)

    # Weißer Sockel und gestanzter Schleiferrahmen
    n.quader(cx - bx, cx + bx, cy - by, cy + by, z0 + 0.02, z_sockel, 'keramik_trim', r=0.06, seg=2)
    n.quader(cx - bx + 0.14, cx + bx - 0.14, cy - by + 0.12, cy + by - 0.12, z_sockel - 0.02, z_sockel + 0.16, 'metall_trim', r=0.03, seg=1)

    # Runder Metallrotor: Sockelring + vier Viertelkreis-Sektoren um den Kreuzschlitz (Oberkante exakt z_top = 5,580 mm)
    z_schlitz_boden = z_top - 0.34
    n.dreh(rx, ry, [
        (0.45, z_sockel + 0.14),
        (rr, z_sockel + 0.14),
        (rr, z_schlitz_boden + 0.02),
        (0.32, z_schlitz_boden + 0.02),
        (0.32, z_sockel + 0.10),
        (0.01, z_sockel + 0.10),
    ], 'metall_trim', seg=32)

    halb_s = 0.20; r_aussen = rr - 0.03; dreh = math.radians(22.0)
    def rot_pt(lx, ly):
        c, s = math.cos(dreh), math.sin(dreh)
        return (rx + lx * c - ly * s, ry + lx * s + ly * c)

    for q in range(4):
        w0 = q * math.pi / 2
        c0, s0 = math.cos(w0), math.sin(w0)
        c1, s1 = -s0, c0
        t_start = math.asin(halb_s / r_aussen)
        t_ende = math.pi / 2 - t_start
        bogen = []
        for k in range(8):
            t = t_start + (t_ende - t_start) * k / 7
            lx = r_aussen * (math.cos(t) * c0 + math.sin(t) * c1)
            ly = r_aussen * (math.cos(t) * s0 + math.sin(t) * s1)
            bogen.append(rot_pt(lx, ly))
        ecke = rot_pt(halb_s * (c0 + c1), halb_s * (s0 + s1))
        n.prisma([ecke] + bogen, z_schlitz_boden, z_top, 'metall_trim', r=0.0, seg=1, winkel=45)

    return n.objekt(M, wurzel, samm, winkel=40)


# ============================== Unterseite: TMC2209-LA & SMD-Bauteile ==============================
def _treiber_ic(M, wurzel, samm):
    """Eigener Mesh-Knoten 'Treiber_IC': TMC2209-LA im QFN28-Gehäuse exakt 5,00 × 5,00 × 0,85 mm [TMC, S. 114]."""
    cx, cy = IC_MITTE; a = IC_KANTE / 2
    n = Netz('Treiber_IC')
    # Kein überstehendes Bevel über die Außenmaße: quader exakt [cx - 2,50 .. cx + 2,50] × [cy - 2,50 .. cy + 2,50] × [1,65 .. 2,50]
    n.quader(cx - a, cx + a, cy - a, cy + a, Z_UNTEN - IC_HOEHE, Z_UNTEN, 'ic_gehaeuse', r=0.03, seg=1)
    return n.objekt(M, wurzel, samm, winkel=35)


def _chip_unten(k, lp, cx, cy, l, b, h, achse='x', koerper='chip_koerper', pad_ueber=0.28):
    """SMD-Chipbauteil hängend an der Platinenunterseite (z = Z_PAD_UNTEN abwärts bis Z_PAD_UNTEN - h)."""
    e = max(0.18, l * 0.20)
    z_pad = Z_PAD_UNTEN
    z_unten = z_pad - h
    def R(a0, a1, b0, b1):
        return (cx + a0, cx + a1, cy + b0, cy + b1) if achse == 'x' else (cx + b0, cx + b1, cy + a0, cy + a1)
    for sg in (-1, 1):
        a0, a1 = sorted((sg * (l / 2 - e * 0.85), sg * (l / 2 + pad_ueber)))
        r = R(a0, a1, -b / 2 - 0.06, b / 2 + 0.06)
        lp.quader(r[0], r[1], r[2], r[3], z_pad - 0.03, Z_UNTEN + 0.002, 'zinn', r=0.01, seg=1)
        a0, a1 = sorted((sg * (l / 2 - e), sg * l / 2))
        r = R(a0, a1, -b / 2, b / 2)
        k.quader(r[0], r[1], r[2], r[3], z_unten, z_pad + 0.005, 'chip_ende', r=min(0.04, h * 0.14), seg=1)
        # Lötkehle an der Unterseite
        ka0, ka1 = sorted((sg * l / 2, sg * (l / 2 + pad_ueber * 0.85)))
        rk = R(ka0, ka1, -b / 2 + 0.02, b / 2 - 0.02)
        lp.quader(rk[0], rk[1], rk[2], rk[3], z_pad - h * 0.42, z_pad + 0.002, 'zinn', r=0.02, seg=1)
    rk = R(-l / 2 + e - 0.02, l / 2 - e + 0.02, -b / 2 + 0.015, b / 2 - 0.015)
    k.quader(rk[0], rk[1], rk[2], rk[3], z_unten + 0.012, z_pad - 0.004, koerper, r=min(0.04, h * 0.14), seg=1)
    return z_unten + 0.012


def _unterseite_smd(M, wurzel, samm):
    """QFN28-Lötflächen, Messwiderstände R110 (1206), Widerstände 30E (0805), Keramikkondensatoren und zwei unbestückte Lötflächen.
    Gibt die Aufdrucke der Widerstände zurück: (Text, x, y, z der Unterseite, Leserichtung, Bauform)."""
    kl = Netz('Unterseite_Teile'); lp = Netz('Loetflaechen_Unten'); marken = []

    # 28 Randkontakte des TMC2209-LA (7 je Seite im Raster 0,50 mm) + Mittelpad-Rand + Pin-1-Punkt
    icx, icy = IC_MITTE; hi = IC_KANTE / 2
    lp.quader(icx - 1.65, icx + 1.65, icy - 1.65, icy + 1.65, Z_UNTEN - 0.03, Z_UNTEN + 0.002, 'zinn', r=0.0, seg=1)
    for i in range(7):
        o = (i - 3) * 0.50
        for sg in (-1, 1):
            lp.quader(icx + sg * (hi - 0.15) - 0.25, icx + sg * (hi - 0.15) + 0.25, icy + o - 0.13, icy + o + 0.13,
                      Z_UNTEN - 0.05, Z_UNTEN + 0.002, 'zinn', r=0.01, seg=1)
            kl.quader(icx + sg * (hi - 0.02) - 0.04, icx + sg * (hi - 0.02) + 0.04, icy + o - 0.12, icy + o + 0.12,
                      Z_UNTEN - 0.24, Z_UNTEN - 0.01, 'chip_ende', r=0.0, seg=1)
            lp.quader(icx + o - 0.13, icx + o + 0.13, icy + sg * (hi - 0.15) - 0.25, icy + sg * (hi - 0.15) + 0.25,
                      Z_UNTEN - 0.05, Z_UNTEN + 0.002, 'zinn', r=0.01, seg=1)
            kl.quader(icx + o - 0.12, icx + o + 0.12, icy + sg * (hi - 0.02) - 0.04, icy + sg * (hi - 0.02) + 0.04,
                      Z_UNTEN - 0.24, Z_UNTEN - 0.01, 'chip_ende', r=0.0, seg=1)
    # Pin-1-Markierung am Treiber-IC unten, zur Ecke DIR/Motorreihe
    kl.dreh(icx + IC_PIN1[0], icy + IC_PIN1[1], [(0.22, Z_UNTEN - IC_HOEHE - 0.003), (0.22, Z_UNTEN - IC_HOEHE + 0.002)], 'gravur', seg=16)

    hoehe_r = {'0603': 0.45, '0805': 0.50, '1206': 0.60}
    for x, y, bf, achse, text, richtung in WIDERSTAENDE:
        l, b = BAUFORM[bf]
        z = _chip_unten(kl, lp, x, y, l, b, hoehe_r[bf], achse=achse, koerper='chip_koerper', pad_ueber=0.35 if bf == '1206' else 0.28)
        if text: marken.append((text, x, y, z, richtung, bf))
    hoehe_c = {'0805': 0.80, '1206': 1.25}
    for x, y, bf, achse in KONDENSATOREN:
        l, b = BAUFORM[bf]
        _chip_unten(kl, lp, x, y, l, b, hoehe_c[bf], achse=achse, koerper='keramik', pad_ueber=0.28)
    for x, y in LEER_0603:
        for sg in (-1, 1):
            lp.quader(x + sg * 0.775 - 0.31, x + sg * 0.775 + 0.31, y - 0.37, y + 0.37, Z_PAD_UNTEN - 0.05, Z_UNTEN + 0.002, 'zinn', r=0.02, seg=1)

    kl.objekt(M, wurzel, samm, winkel=40)
    lp.objekt(M, wurzel, samm, winkel=65, gewichtet=False)
    return marken


# ============================== Aufdruck oben & unten ==============================
def _breite(text, h, laenge, fett):
    """Breitenfaktor, mit dem der Text in Inter bei Versalhöhe h genau die gemessene Länge bekommt."""
    return laenge / (BK.glyphen(text, fett)[2] * h)


def _text_unten(netz, text, x, y, z, h, mat, richtung=(1, 0), breite=0.92, fett=0.02):
    """Schrift aus Inter auf einer nach unten (-z in Blender, -y in glTF) zeigenden Fläche, von unten ungespiegelt lesbar."""
    vs, fs, L = BK.glyphen(text, fett)
    a_ref = L / 2; b_ref = 0.0
    d = Vector(richtung).normalized()
    u = Vector((d.y, -d.x))   # von unten (-z) betrachtet zeigt u nach oben, Determinante negativ → Flächen umkehren
    o = len(netz.v); mi = netz._i(mat)
    for a, b in vs:
        p = Vector((x, y)) + d * ((a - a_ref) * breite * h) + u * ((b - b_ref) * h)
        netz.v.append((p.x, p.y, z))
    for f in fs:
        netz.f.append([o + k for k in reversed(f)])
        netz.m.append(mi)


def _aufdruck(M, wurzel, samm, marken):
    """Goldener Schriftzug 'TMC2209 V2.0' quer am Ende DIR/GND und weißer Aufdruck 'RP1' mit Bestückungsrahmen oben
    (keine Pinbeschriftung, wie am Exemplar); Bauteilaufdruck 'TMC2209-LA', 'GERMANY', 'R110' und '30E' unten."""
    gold_dr = Druck('Aufdruck_Gold', Z_DRUCK_OBEN, 'gold')
    x, y, h, laenge = SCHRIFT
    gold_dr.text('TMC2209 V2.0', x, y, h, richtung=TEXT_RICHTUNG, anker='mitte', breite=_breite('TMC2209 V2.0', h, laenge, 0.03), fett=0.03, grundlinie=False)
    gold_dr.objekt(M, wurzel, samm, winkel=89, gewichtet=False)

    weiss_dr = Druck('Aufdruck_Oben', Z_DRUCK_OBEN, 'aufdruck')
    x, y, h, laenge = RP1_TEXT
    weiss_dr.text('RP1', x, y, h, richtung=TEXT_RICHTUNG, anker='mitte', breite=_breite('RP1', h, laenge, 0.025), fett=0.025, grundlinie=False)
    for zug in RP1_RAHMEN: weiss_dr.linie(list(zug), b=0.12)
    weiss_dr.objekt(M, wurzel, samm, winkel=89, gewichtet=False)

    unten_dr = Netz('Aufdruck_Unten')
    z_ic = Z_UNTEN - IC_HOEHE - 0.004
    for t, tx, ty, laenge in IC_TEXT:
        _text_unten(unten_dr, t, tx, ty, z_ic, IC_TEXT_H, 'gravur', richtung=(-1, 0), breite=_breite(t, IC_TEXT_H, laenge, 0.012), fett=0.012)
    for text, x, y, z, richtung, bf in marken:
        h = 0.64 if bf == '1206' else 0.40
        _text_unten(unten_dr, text, x, y, z - 0.004, h, 'aufdruck', richtung=richtung, breite=0.86, fett=0.02 if bf == '1206' else 0.015)
    unten_dr.objekt(M, wurzel, samm, winkel=89, gewichtet=False)


# ============================== Hauptaufbau & Export ==============================
def baue(name='TMC2209_StepStick_V2_0', sammlung=None):
    """Baut das StepStick-Modul direkt im Rahmen von Ohmwerk in die Szene."""
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung: S.collection.children.link(samm)
    M = _materialien()
    wurzel = bpy.data.objects.new(name, None); samm.objects.link(wurzel); wurzel.empty_display_size = 0.005

    _leiterplatte(M, wurzel, samm)
    _lotaugen_und_pruefloecher(M, wurzel, samm)
    _kuehlflaeche(M, wurzel, samm)
    _stiftleisten(M, wurzel, samm)
    _trimmer_rp1(M, wurzel, samm)
    _treiber_ic(M, wurzel, samm)
    marken = _unterseite_smd(M, wurzel, samm)
    _aufdruck(M, wurzel, samm, marken)

    # 16 Pin-Anker exakt auf der Trägeroberfläche z = 0 im 2,54-mm-Raster
    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.0015)
    for _, _, pin_name, x, y in alle_pins():
        _leer(pin_name, gr, samm, (x, y, 0.0), 0.0008)
    return wurzel, samm


def fuer_ohmwerk():
    return baue()


def exportiere(ziel_glb=None):
    """Exportiert bauteile/modelle/tmc2209-stepstick/v2-0.glb mit denselben glTF-Einstellungen wie modelle/blender/bauen.py."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _, samm = fuer_ohmwerk()
    projekt = os.path.dirname(os.path.dirname(HIER))
    basis = os.environ.get('ZIEL') or os.path.join(projekt, 'bauteile', 'modelle')
    glb = ziel_glb or os.path.join(basis, 'tmc2209-stepstick', 'v2-0.glb')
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
    exportiere()

# Gerade 4-polige Stiftleiste im Raster 2,54 mm (W+P Products Serie 943, Abmessung 12) als Blender-Modell für Ohmwerk.
# Bauen:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/stiftleiste_1x4.py
#
# Rahmen von Ohmwerk:
#   - Pins „1“ .. „4“ bei (0, 0, 0), (2,54, 0, 0), (5,08, 0, 0) und (7,62, 0, 0) auf der Trägeroberfläche.
#   - Schwarzer Isolierkörper („Isolierkoerper“) aus 4 gefasten Segmenten zu je 2,54 × 2,50 × 2,50 mm (Gesamtlänge 4 × 2,54 = 10,16 mm,
#     Breite 2,50 mm, Höhe 2,50 mm auf z = 0 .. 2,50 mm).
#   - Vier vergoldete Vierkantstifte 0,635 × 0,635 mm mit Pyramidenspitzen: 5,50 mm über dem Kunststoff (Spitze bei z = +8,00 mm)
#     und 3,30 mm Einstecklänge unter dem Träger (Spitze bei z = −3,30 mm; Gesamtlänge 11,30 mm nach W+P 943 Abmessung 12).
import bpy, math, os, sys

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path:
    sys.path.insert(0, HIER)
import baukasten as BK
from baukasten import Netz, _bm, _leer, _m

PROJEKT = os.path.dirname(os.path.dirname(HIER))
ZIEL = os.environ.get('ZIEL') or os.path.join(PROJEKT, 'bauteile', 'modelle')

PIN_RASTER = 2.54
POLE = 4
ISO_BREITE = 2.50
ISO_HOEHE = 2.50
STIFT_KANTE = 0.635
Z_OBEN_STIFT = 8.00    # 2,50 mm Kunststoff + 5,50 mm Stift oben
Z_UNTEN_STIFT = -3.30  # 3,30 mm unter dem Kunststoff (Gesamtlänge 11,30 mm)


def _materialien():
    M = {}
    M['kunststoff'], _ = _m('Stiftleiste_Kunststoff', farbe=BK.rgb('#18191c'), rau=0.46, spec=0.38)
    M['gold'], _ = _m('Stiftleiste_Gold', farbe=BK.rgb('#dfb553'), metall=1.0, rau=0.18)
    return M


def _vierkant_stift(netz, cx, cy, kante, z_unten, z_oben, fase=0.32):
    """Vierkantstift mit verjüngten Pyramidenspitzen oben und unten."""
    h = kante / 2.0
    hs = h * 0.36
    profile = [
        (z_unten, hs),
        (z_unten + fase, h),
        (z_oben - fase, h),
        (z_oben, hs),
    ]
    v, f = [], []
    for z, r in profile:
        v.extend([(cx - r, cy - r, z), (cx + r, cy - r, z), (cx + r, cy + r, z), (cx - r, cy + r, z)])
    for i in range(len(profile) - 1):
        for j in range(4):
            jn = (j + 1) % 4
            f.append((i * 4 + j, i * 4 + jn, (i + 1) * 4 + jn, (i + 1) * 4 + j))
    f.append((3, 2, 1, 0))
    b = (len(profile) - 1) * 4
    f.append((b, b + 1, b + 2, b + 3))
    netz.dazu(_bm(v, f), 'gold')


def baue(name='Stiftleiste_1x4', sammlung=None):
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung:
        S.collection.children.link(samm)
    M = _materialien()

    wurzel = bpy.data.objects.new(name, None)
    samm.objects.link(wurzel)
    wurzel.empty_display_size = 0.004

    # 1. Isolierkörper exakt 10,16 × 2,50 × 2,50 mm aus 4 Segmenten mit Kerben an den Teilfugen
    iso = Netz('Isolierkoerper')
    hy = ISO_BREITE / 2.0
    for i in range(POLE):
        xm = i * PIN_RASTER
        x0 = xm - PIN_RASTER / 2.0 + (0.0 if i == 0 else 0.03)
        x1 = xm + PIN_RASTER / 2.0 - (0.0 if i == POLE - 1 else 0.03)
        iso.quader(x0, x1, -hy, hy, 0.0, ISO_HOEHE, 'kunststoff', r=0.14, seg=1)
    # Schmale Stege innen, damit die 4 Segmente zusammenhängen, ohne die Außenlänge 10,16 mm zu ändern
    for i in range(POLE - 1):
        xf = i * PIN_RASTER + PIN_RASTER / 2.0
        iso.quader(xf - 0.08, xf + 0.08, -hy + 0.22, hy - 0.22, 0.15, ISO_HOEHE - 0.15, 'kunststoff', r=0.0)
    iso.objekt(M, wurzel, samm, winkel=38)

    # 2. Vier vergoldete Vierkantstifte
    st = Netz('Stifte')
    for i in range(POLE):
        _vierkant_stift(st, i * PIN_RASTER, 0.0, STIFT_KANTE, Z_UNTEN_STIFT, Z_OBEN_STIFT)
    st.objekt(M, wurzel, samm, winkel=42)

    # 3. Anker „1“ .. „4“ exakt im 2,54-mm-Raster
    gr = _leer('Anker', wurzel, samm, (0.0, 0.0, 0.0), 0.002)
    for i in range(POLE):
        _leer(str(i + 1), gr, samm, (i * PIN_RASTER, 0.0, 0.0))

    return wurzel, samm


def fuer_ohmwerk():
    return baue()


def export_alle(ziel_basis=ZIEL):
    ziel = os.path.join(ziel_basis, 'stiftleiste-1x4')
    os.makedirs(ziel, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _, samm = fuer_ohmwerk()
    glb = os.path.join(ziel, '1x4.glb')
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
    export_alle()

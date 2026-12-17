@@KOPF@@
# Baut alle fertigen Dateien des Teils nach ausgabe/3d/assets/<id>/: Probebilder, Katalogbild (bauteile/katalog.py), je Fassung eine .glb und die
# .blend mit allen Fassungen als Asset. Ein Befehl im Ordner der Modellsammlung:
#   <Blender> -b --factory-startup -P 3d/blender/bauteile/@@STAMM@@_bauen.py -- alles
# Teile: -- dateien (nur .blend + .glb) · -- katalog · -- bilder [namen]. ZIEL=<ordner> setzt einen anderen Ordner; MODELLSAMMLUNG=<ordner> nennt
# den Ordner der Modellsammlung, wenn dieses Skript nicht in 3d/blender/bauteile liegt (so baut Ohmwerk die Dateien vor dem Einspielen).
import bpy, json, math, os, sys
sys.dont_write_bytecode = True   # keine __pycache__-Ordner neben fremden Skripten

HIER = os.path.dirname(os.path.abspath(__file__))
WURZEL = os.environ.get('MODELLSAMMLUNG') or os.path.dirname(os.path.dirname(os.path.dirname(HIER)))
for _p in (os.path.join(WURZEL, '3d', 'blender'), HIER):   # HIER zuletzt eingefügt, also zuerst gesucht: das Modell liegt neben diesem Skript
    if _p in sys.path: sys.path.remove(_p)
    sys.path.insert(0, _p)
import @@STAMM@@ as T
from bauteile import werkbank as WB
from bauteile.katalog import katalogbild

D = json.loads(r'''@@DATEN@@''')
ZIEL = os.environ.get('ZIEL') or os.path.join(WURZEL, 'ausgabe', '3d', 'assets', D['id'])
BILDER = os.path.join(ZIEL, 'vorschau')
MM = 0.001


def glb_export(samm, pfad):
    """Wie modelle/blender/bauen.py von Ohmwerk (export_yup, nur Auswahl, ohne Lichter, Texturen wie gebaut), dazu die Angaben ow_anker und ow_teil (extras)."""
    bpy.ops.object.select_all(action='DESELECT')
    for ob in samm.all_objects:
        if ob.type != 'LIGHT': ob.select_set(True)
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=pfad, export_format='GLB', use_selection=True, export_apply=True, export_extras=True, export_lights=False,
                              export_cameras=False, export_animations=False, export_image_format='AUTO', export_yup=True)
    print('GLB', pfad, os.path.getsize(pfad), flush=True)


def bilder(namen=None):
    for name, a in D['ansichten'].items():
        if namen and name not in namen: continue
        WB.leer(); WB.fotostudio(64, a['breite'], a['hoehe'])
        for fid, ort in a['teile']:
            T.baue(fid, ort=tuple(v * MM for v in ort))
        WB.kam(a['pos'], a['ziel'], a['lens']); WB.render(BILDER, name)


def katalog():
    b = D['buehne']; f0 = D['fassungen'][0]['id']
    katalogbild(lambda: T.baue(f0, auf_tisch=True), os.path.join(BILDER, 'katalog.png'), ort=tuple(b['ort']), ziel=tuple(b['ziel']), brennweite=b['brennweite'])


def dateien():
    os.makedirs(ZIEL, exist_ok=True)
    for f in D['fassungen']:
        WB.leer(); g = T.baue(f['id']); glb_export(g.sammlung, os.path.join(ZIEL, f['glb']))
    WB.leer(); vorschau = os.path.join(BILDER, 'schraeg.png')
    for f in D['fassungen']:
        g = T.baue(f['id'])
        WB.als_asset(g.sammlung, f"{f['name']}. {D['asset_text']}", D['stichwoerter'], vorschau)
    for im in bpy.data.images:   # Texturen, die das Skript erzeugt, gehören in die Datei
        if im.source == 'GENERATED' or im.is_dirty or (im.packed_file is None and im.source == 'FILE' and not im.filepath):
            try: im.pack()
            except Exception as e: print('Packen', im.name, e)
    WB.blend_speichern(os.path.join(ZIEL, D['blend']), f"{D['id']}_{D['fassungen'][0]['id']}")


was, rest = WB.befehl()
if was == 'alles': bilder(); katalog(); dateien()
elif was == 'katalog': katalog()
elif was == 'dateien': dateien()
elif was == 'bilder': bilder(rest or None)
else: raise SystemExit('Unbekannt: ' + was)

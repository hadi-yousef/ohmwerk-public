# Baut die eigenen Bauteil-Modelle von Ohmwerk als .glb. Ein Befehl im Projektordner:
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/bauen.py -- alle [bilder]
# Teile: -- esp32 | n16r8 | n16r8-ufl | tft | alle, dazu „bilder“ für Probebilder (nur Lichter im Skript, keine HDRI-Datei). Ohne „dateien“-Schreibschutz:
# ZIEL=<ordner> schreibt die .glb dorthin statt nach bauteile/modelle/, BILDER=<ordner> die Probebilder statt nach ausgabe/modelle-blender/.
# Danach prüft `node --test tests/modelle-eigene.test.mjs` die Anker und Maße in den .glb (ohne Blender).
#
# Herkunft: Ablauf wie esp32_s3_devkit_bauen.py und tft_gc9a01_bauen.py der Modellsammlung (Export mit export_yup, nur Auswahl, ohne Lichter),
# für Ohmwerk eigenständig: keine HDRI, keine Pfade in andere Projekte, Texturen klein für die Werkbank.
import bpy, math, os, sys
HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path: sys.path.insert(0, HIER)
import baukasten as BK

PROJEKT = os.path.dirname(os.path.dirname(HIER))
ZIEL = os.environ.get('ZIEL') or os.path.join(PROJEKT, 'bauteile', 'modelle')
BILDER = os.environ.get('BILDER') or os.path.join(PROJEKT, 'ausgabe', 'modelle-blender')
MODELLE = {
    'esp32': dict(modul='esp32_s3_devkitc1', ordner='esp32-s3-devkitc-1', datei='v1-1.glb'),
    # Board mit 2 × USB-C in zwei Fassungen (Kopfzeilen von esp32_s3_n16r8.py): Hauptvariante mit PCB-Antenne, dazu die mit U.FL
    'n16r8': dict(modul='esp32_s3_n16r8', ordner='esp32-s3-devkitc-1-n16r8', datei='2x-usb-c.glb', wahl=dict(antenne='pcb')),
    'n16r8-ufl': dict(modul='esp32_s3_n16r8', ordner='esp32-s3-devkitc-1-n16r8-ufl', datei='2x-usb-c-ufl.glb', wahl=dict(antenne='ufl')),
    'tft': dict(modul='tft_gc9a01', ordner='tft-gc9a01-rund', datei='aywhp.glb'),
    'tmc2209': dict(modul='tmc2209_stepstick', ordner='tmc2209-stepstick', datei='v2-0.glb'),
    'uln2003': dict(modul='uln2803_dip18', ordner='uln2003a-dip16', datei='dip16.glb', wahl=dict(typ='uln2003a')),
    'uln2803': dict(modul='uln2803_dip18', ordner='uln2803a-dip18', datei='dip18.glb', wahl=dict(typ='uln2803a')),
    'endschalter': dict(modul='endschalter_rollenhebel', ordner='endschalter-rollenhebel', datei='rollenhebel.glb'),   #
}

def leer():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def bauen(was):
    import importlib
    m = importlib.import_module(MODELLE[was]['modul'])
    return m.fuer_ohmwerk(**MODELLE[was].get('wahl', {}))

def export(was):
    leer(); wurzel, samm = bauen(was)
    ziel = os.path.join(ZIEL, MODELLE[was]['ordner']); os.makedirs(ziel, exist_ok=True); glb = os.path.join(ziel, MODELLE[was]['datei'])
    bpy.ops.object.select_all(action='DESELECT')
    for ob in samm.objects:
        if ob.type != 'LIGHT': ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=True, export_extras=False, export_lights=False,
                              export_cameras=False, export_animations=False, export_image_format='AUTO', export_yup=True)
    print('GLB', glb, os.path.getsize(glb), flush=True)

# ---------- Probebilder: heller Tisch, drei Flächenlichter, EEVEE ----------
def studio(breite, hoehe, proben=48, draufsicht=False):
    """draufsicht: Lichter flach von drei Seiten und dunkle Welt, sonst spiegeln sie sich von oben gesehen im glänzenden Lack (Bild wird grau)."""
    S = bpy.context.scene; r = S.render; r.resolution_x, r.resolution_y, r.resolution_percentage = breite, hoehe, 100
    for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try: r.engine = e; break
        except Exception: pass
    for k, v in (('taa_render_samples', proben), ('use_raytracing', True), ('use_shadows', True), ('use_gtao', True)):
        try: setattr(S.eevee, k, v)
        except Exception: pass
    S.view_settings.view_transform = 'AgX'
    try: S.view_settings.look = 'AgX - Medium High Contrast'
    except Exception: pass
    w = bpy.data.worlds.new('Welt'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.62, 0.64, 0.68, 1); w.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.1 if draufsicht else 0.6; S.world = w
    m, nt, p = BK.material('Tisch'); BK.setze(p, farbe=BK.rgb('#e6e6e3'), rau=0.55, spec=0.3)
    me = bpy.data.meshes.new('Tisch'); b = 2.0; me.from_pydata([(-b, -b, 0), (b, -b, 0), (b, b, 0), (-b, b, 0)], [], [(0, 1, 2, 3)]); me.materials.append(m)
    ob = bpy.data.objects.new('Tisch', me); S.collection.objects.link(ob)
    lichter = ((('Links', (-0.30, -0.05, 0.12), 0.30, 14.0), ('Rechts', (0.35, 0.05, 0.14), 0.30, 14.0), ('Hinten', (0.02, 0.35, 0.12), 0.30, 10.0)) if draufsicht else
               (('Softbox', (-0.12, -0.16, 0.30), 0.30, 9.0), ('Streif', (0.22, 0.10, 0.14), 0.16, 3.5), ('Oben', (0.02, 0.04, 0.45), 0.5, 6.0)))
    for name, pos, gr, en in lichter:
        l = bpy.data.lights.new(name, 'AREA'); l.shape = 'DISK'; l.size = gr; l.energy = en
        lo = bpy.data.objects.new(name, l); lo.location = pos; S.collection.objects.link(lo)
        from mathutils import Vector
        lo.rotation_euler = (Vector((0.03, 0.03, 0.0)) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()

def kamera(pos, ziel, lens):
    from mathutils import Vector
    cam = bpy.data.cameras.new('Kamera'); cam.lens = lens; cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24; cam.clip_start = 0.001
    co = bpy.data.objects.new('Kamera', cam); bpy.context.scene.collection.objects.link(co)
    co.location = pos; co.rotation_euler = (Vector(ziel) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler(); bpy.context.scene.camera = co

def bild(was, name, pos, ziel, lens, breite=1400, hoehe=1000):
    leer(); studio(breite, hoehe, draufsicht=name.startswith('oben')); bauen(was); kamera(pos, ziel, lens)
    os.makedirs(BILDER, exist_ok=True); p = os.path.join(BILDER, f'{MODELLE[was]["ordner"]}-{name}.png')
    bpy.context.scene.render.filepath = p; bpy.ops.render.render(write_still=True); print('BILD', p, flush=True)

ANSICHTEN = {   # Wurzel im Rahmen von Ohmwerk: Board längs +x (Blender), Tisch = Trägeroberfläche
    'esp32': [('schraeg', (0.095, -0.065, 0.085), (0.030, 0.0115, 0.004), 50), ('oben', (0.030, 0.0115, 0.30), (0.030, 0.0115, 0.0), 30)],
    # USB-C-Seite bei +x (Blender), Buchsen bei y = 6,73 und 18,67 mm; „usb“ zeigt beide Buchsen von vorn oben, „usb_nah“ eine Buchse sehr nah
    'n16r8': [('schraeg', (0.090, -0.070, 0.085), (0.026, 0.0127, 0.004), 50), ('oben', (0.0235, 0.0127, 0.32), (0.0235, 0.0127, 0.0), 105),
              ('usb', (0.105, -0.010, 0.032), (0.0545, 0.0127, 0.0045), 85), ('usb_nah', (0.078, 0.0020, 0.0135), (0.0553, 0.0067, 0.0060), 80),
              ('modul', (-0.004, -0.030, 0.060), (0.004, 0.0127, 0.0052), 70)],   # Modul mit Antennenteil (−x) schräg von oben
    'n16r8-ufl': None,   # gleiche Ansichten wie n16r8 (unten gesetzt)
    'tft': [('schraeg', (0.070, -0.085, 0.075), (0.009, -0.020, 0.004), 50), ('oben', (0.009, -0.020, 0.30), (0.009, -0.020, 0.0), 30)],
    'tmc2209': [('schraeg', (0.045, -0.045, 0.045), (0.009, 0.006, 0.003), 55), ('oben', (0.009, 0.006, 0.16), (0.009, 0.006, 0.0), 50)],
    'uln2003': [('schraeg', (0.042, -0.042, 0.040), (0.009, 0.004, 0.002), 55), ('oben', (0.009, 0.004, 0.14), (0.009, 0.004, 0.0), 50)],
    'uln2803': [('schraeg', (0.046, -0.044, 0.042), (0.010, 0.004, 0.002), 55), ('oben', (0.010, 0.004, 0.15), (0.010, 0.004, 0.0), 50)],
    'endschalter': [('schraeg', (0.050, -0.060, 0.045), (0.010, 0.0, 0.008), 55), ('seite', (0.010, -0.150, 0.009), (0.010, 0.0, 0.009), 60)],
}

ANSICHTEN['n16r8-ufl'] = ANSICHTEN['n16r8']

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['alle']
welche = list(MODELLE) if (argv[0] if argv else 'alle') == 'alle' else [argv[0]]
for w in welche:
    if w not in MODELLE: raise SystemExit(f'Unbekannt: {w} ({", ".join(MODELLE)}, alle)')
    export(w)
    if 'bilder' in argv:
        for n, pos, ziel, lens in ANSICHTEN[w]: bild(w, n, pos, ziel, lens)

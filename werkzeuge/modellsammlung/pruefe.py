@@KOPF@@
# Prüft die gebauten Dateien wie tests/modelle-eigene.test.mjs in Ohmwerk: je Fassung die .glb gegen die Werte, die Ohmwerk an seiner eigenen .glb
# gemessen hat (Box auf 0,002 mm, Anker im Raster höchstens 0,05 mm daneben, Prüfungen teil, abstand und lage mit ihren Fundstellen), dazu die
# Angaben ow_anker und ow_teil, das Einlesen in Blender, die Schnittstelle baue() und die .blend. Gegenproben müssen auffallen. Am Ende pruefung_merken.
#   <Blender> -b --factory-startup -P 3d/blender/bauteile/pruefe_@@STAMM@@.py      (ZIEL und MODELLSAMMLUNG wie beim Bauskript)
import bpy, copy, json, math, os, struct, sys
sys.dont_write_bytecode = True

HIER = os.path.dirname(os.path.abspath(__file__))
WURZEL = os.environ.get('MODELLSAMMLUNG') or os.path.dirname(os.path.dirname(os.path.dirname(HIER)))
for _p in (os.path.join(WURZEL, '3d', 'blender'), HIER):
    if _p in sys.path: sys.path.remove(_p)
    sys.path.insert(0, _p)
import @@STAMM@@ as T
from bauteile.katalog import pruefung_merken
from mathutils import Euler, Vector

D = json.loads(r'''@@DATEN@@''')
ZIEL = os.environ.get('ZIEL') or os.path.join(WURZEL, 'ausgabe', '3d', 'assets', D['id'])
MM = 0.001
GLEICH = 0.002   # mm: so genau misst Ohmwerk seine eigenen .glb (Rundung auf 0,001 mm, werkzeuge/ohm/glb.mjs)
fehler = []
def soll(bed, text):
    if not bed: fehler.append(text)
    return bool(bed)


# ---------- .glb lesen wie werkzeuge/ohm/glb.mjs von Ohmwerk: Box aus Accessor-min/max mit den Knotenmatrizen, Knoten ohne Netz als Anker ----------
def glb_json(pfad):
    with open(pfad, 'rb') as f: roh = f.read()
    if struct.unpack('<I', roh[0:4])[0] != 0x46546C67: raise ValueError('keine .glb')
    n = struct.unpack('<I', roh[12:16])[0]; return json.loads(roh[20:20 + n])

def _mal(a, b):
    o = [0.0] * 16
    for i in range(4):
        for j in range(4):
            for k in range(4): o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]
    return o

def _lokal(n):
    if 'matrix' in n: return n['matrix']
    x, y, z, w = n.get('rotation', [0, 0, 0, 1]); sx, sy, sz = n.get('scale', [1, 1, 1]); tx, ty, tz = n.get('translation', [0, 0, 0])
    return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy,
            2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1]

def _punkt(m, p): return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]
def _mm(v): return round(v * 1e6) / 1e3

def glb_masse(pfad):
    j = glb_json(pfad); lo, hi = [math.inf] * 3, [-math.inf] * 3; anker, teile, extras = {}, {}, {}
    def geh(i, M):
        n = j['nodes'][i]; W = _mal(M, _lokal(n)); name = n.get('name')
        if name: extras.setdefault(name, n.get('extras', {}))
        if 'mesh' in n:
            tl, th = [math.inf] * 3, [-math.inf] * 3
            for p in j['meshes'][n['mesh']]['primitives']:
                a = j['accessors'][p['attributes']['POSITION']] if 'POSITION' in p.get('attributes', {}) else None
                if not a or 'min' not in a: continue
                for c in range(8):
                    q = _punkt(W, [a['max'][0] if c & 1 else a['min'][0], a['max'][1] if c & 2 else a['min'][1], a['max'][2] if c & 4 else a['min'][2]])
                    for k in range(3): lo[k] = min(lo[k], q[k]); hi[k] = max(hi[k], q[k]); tl[k] = min(tl[k], q[k]); th[k] = max(th[k], q[k])
            if name and tl[0] <= th[0]: teile[name] = {'min': [_mm(v) for v in tl], 'max': [_mm(v) for v in th], 'groesse': [_mm(th[k] - tl[k]) for k in range(3)]}
        elif name: anker[name] = [_mm(v) for v in _punkt(W, [0, 0, 0])]
        for c in n.get('children', []): geh(c, W)
    for r in j['scenes'][j.get('scene', 0)]['nodes']: geh(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    return {'min': [_mm(v) for v in lo], 'max': [_mm(v) for v in hi], 'anker': anker, 'teile': teile, 'extras': extras, 'json': j}


def vergleichen(m, f):
    """Fehler einer gemessenen .glb gegen die Werte einer Fassung (leer heißt: passt)."""
    aus = []; A = {'x': 0, 'y': 1, 'z': 2}
    for k in ('min', 'max'):
        if any(abs(m[k][i] - f['bbox'][k][i]) > GLEICH for i in range(3)): aus.append(f"{f['id']}: Box {k} {m[k]} statt {f['bbox'][k]} (.glb von Ohmwerk)")
    for name, p, tol, quelle in f['anker']:
        a = m['anker'].get(name)
        if a is None: aus.append(f"{f['id']}: Anker {name} fehlt"); continue
        d = max(abs(a[i] - p[i]) for i in range(3))
        if d > tol: aus.append(f"{f['id']}: Anker {name} bei {a}, {d:.3f} mm neben {p} ({quelle})")
    for p in f['pruefungen']:
        a = A.get(p.get('achse'), 0)
        if p['art'] == 'teil': ist = (m['teile'].get(p['knoten']) or {}).get('groesse', [None] * 3)[a]
        elif p['art'] == 'lage': ist = (m['anker'].get(p['anker']) or [None] * 3)[a] if p.get('anker') else ((m['teile'].get(p['knoten']) or {}).get(p['grenze']) or [None] * 3)[a]
        else:
            v, n = m['anker'].get(p['von']), m['anker'].get(p['nach'])
            ist = math.dist(v, n) if v and n else None
        wer = p.get('knoten') or p.get('anker') or f"{p.get('von')}–{p.get('nach')}"
        if ist is None: aus.append(f"{f['id']}: {p['art']} {wer} nicht messbar"); continue
        if abs(ist - p['ist']) > GLEICH: aus.append(f"{f['id']}: {p['art']} {wer} {ist} statt {p['ist']} wie in der .glb von Ohmwerk")
        if abs(ist - p['soll']) > p['tol']: aus.append(f"{f['id']}: {p['art']} {wer} {ist} statt {p['soll']} ± {p['tol']} ({p['fundstelle']})")
    return aus


def angaben(m, f):
    """Anker und Teile an ihren Angaben erkennbar, wie die App der Modellsammlung sie sucht (_anker, _teil)."""
    aus = []; ex = m['extras']
    for name, *_ in f['anker'] + [[mk['anker']] for mk in D['marken']]:
        if not any(k.endswith('_anker') for k in ex.get(name, {})): aus.append(f"{f['id']}: Knoten {name} ohne Angabe …_anker")
    ohne = [n.get('name') for n in m['json']['nodes'] if 'mesh' in n and not any(k.endswith('_teil') for k in n.get('extras', {}))]
    if ohne: aus.append(f"{f['id']}: Teile ohne Angabe …_teil: {ohne[:5]}")
    if not any(e.get('ow_bauteil') == D['id'] for e in ex.values()): aus.append(f"{f['id']}: keine Wurzel mit ow_bauteil")
    return aus


# 1. Jede Fassung: Datei da, Maße wie in Ohmwerk, Angaben
masse = {}
for f in D['fassungen']:
    p = os.path.join(ZIEL, f['glb'])
    if not soll(os.path.exists(p), f'Fehlt: {p}'): continue
    m = glb_masse(p); masse[f['id']] = m
    fehler.extend(vergleichen(m, f)); fehler.extend(angaben(m, f))
print(f"MASSE: {len(masse)} von {len(D['fassungen'])} Fassungen gemessen, {sum(len(f['anker']) for f in D['fassungen'])} Anker, "
      f"{sum(len(f['pruefungen']) for f in D['fassungen'])} Prüfungen mit Fundstelle", flush=True)

# 2. Gegenproben: falsche Werte müssen auffallen
f0 = D['fassungen'][0]; m0 = masse.get(f0['id'])
if m0:
    g = copy.deepcopy(m0); name = f0['anker'][0][0]; g['anker'][name][0] += 0.1
    soll(any(name in t for t in vergleichen(g, f0)), f'Gegenprobe: Anker {name} 0,1 mm verschoben fällt nicht auf')
    teil = [p for p in f0['pruefungen'] if p['art'] == 'teil']
    if teil:
        p = teil[0]; g = copy.deepcopy(m0); g['teile'][p['knoten']]['groesse'][{'x': 0, 'y': 1, 'z': 2}[p['achse']]] += 2 * p['tol'] + 0.01
        soll(any(p['knoten'] in t for t in vergleichen(g, f0)), f"Gegenprobe: Teil {p['knoten']} zu groß fällt nicht auf")
    g = copy.deepcopy(m0); g['max'][1] += 0.05
    soll(any('Box max' in t for t in vergleichen(g, f0)), 'Gegenprobe: Box 0,05 mm höher fällt nicht auf')
    andere = [f for f in D['fassungen'][1:] if f['id'] in masse and f['bbox'] != f0['bbox']]
    if andere: soll(vergleichen(masse[andere[0]['id']], f0), f"Gegenprobe: .glb der Fassung {andere[0]['id']} geht als {f0['id']} durch")
    g = copy.deepcopy(m0); g['extras'][name] = {}
    soll(angaben(g, f0), f'Gegenprobe: Anker {name} ohne Angabe fällt nicht auf')
    print('GEGENPROBEN: Anker verschoben, Teil zu groß, Box zu hoch' + (', fremde Fassung' if andere else '') + ', Angabe fehlt', flush=True)

# 3. Einlesen in Blender: Anker an der richtigen Stelle (Blender-Achsen: x, −z, y der .glb)
bpy.ops.wm.read_factory_settings(use_empty=True)
p0 = os.path.join(ZIEL, f0['glb'])
if os.path.exists(p0):
    bpy.ops.import_scene.gltf(filepath=p0); bpy.context.view_layer.update()
    ank = {o['ow_anker']: o for o in bpy.data.objects if 'ow_anker' in o}
    for name, p, tol, _ in f0['anker']:
        o = ank.get(name)
        if not soll(o is not None, f'Eingelesen: Anker {name} fehlt'): continue
        w = o.matrix_world.translation / MM
        soll((w - Vector((p[0], -p[2], p[1]))).length <= tol + GLEICH, f'Eingelesen: Anker {name} bei {tuple(round(c, 3) for c in w)}')
    soll(all(any(k.endswith('_teil') for k in o.keys()) for o in bpy.data.objects if o.type == 'MESH'), 'Eingelesen: Netz ohne Angabe …_teil')

# 4. Schnittstelle: Ort, Drehung und Maßstab wirken auf die Anker, auf_tisch stellt das Teil auf z = 0
bpy.ops.wm.read_factory_settings(use_empty=True)
ort, dreh = Vector((0.01, -0.02, 0.003)), Euler((0, 0, math.radians(90)))
g = T.baue(f0['id'], ort=tuple(ort), drehung=tuple(dreh), massstab=2.0)
name, p, tol, _ = f0['anker'][0]
erwartet = ort + (dreh.to_matrix() @ Vector((p[0], -p[2], p[1]))) * 2.0 * MM
soll((g.ort(name) - erwartet).length / MM <= 2 * (tol + GLEICH), f'baue(): Anker {name} bei {tuple(round(c / MM, 3) for c in g.ort(name))} mm statt {tuple(round(c / MM, 3) for c in erwartet)}')
soll(set(g.anker) >= {a[0] for a in f0['anker']} | {mk['anker'] for mk in D['marken']}, 'baue(): Anker unvollständig')
bpy.ops.wm.read_factory_settings(use_empty=True)
g = T.baue(f0['id'], auf_tisch=True); bpy.context.view_layer.update()
tief = min((o.matrix_world @ Vector(c)).z for o in g.sammlung.all_objects if o.type == 'MESH' for c in o.bound_box) / MM
soll(abs(tief) <= GLEICH * 5, f'baue(auf_tisch=True): tiefster Punkt bei z = {tief:.4f} mm statt 0')
try: T.baue('gibt-es-nicht'); fehler.append('baue(): unbekannte Fassung wird nicht abgewiesen')
except KeyError: pass

# 5. Asset-Datei: alle Fassungen als Asset, Katalogbild da
blend = os.path.join(ZIEL, D['blend'])
if soll(os.path.exists(blend), 'Fehlt: ' + blend):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(blend, link=False, assets_only=True) as (von, nach): nach.collections = list(von.collections)
    gef = sorted(c.name for c in nach.collections); erw = sorted(f"{D['id']}_{f['id']}" for f in D['fassungen'])
    soll(gef == erw, f'.blend zeigt {gef[:5]} … statt {erw[:5]} …')
    soll(all(c.asset_data is not None and len(c.asset_data.tags) >= 3 for c in nach.collections), '.blend: Sammlung ohne Asset-Angaben')
soll(os.path.exists(os.path.join(ZIEL, D['katalogbild'])), 'Katalogbild fehlt')

pruefung_merken(ZIEL, fehler)
print('FEHLER' if fehler else 'ALLES GRÜN', *fehler[:30], sep='\n  ')
if fehler: raise SystemExit(1)

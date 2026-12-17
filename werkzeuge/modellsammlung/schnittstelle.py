
# ============================== Schnittstelle der Modellsammlung (erzeugt von Ohmwerk, werkzeuge/modellsammlung.mjs) ==============================
# baue(fassung, ort, drehung, massstab, auf_tisch) setzt das Teil in die Szene und gibt eine Gruppe zurück. Die Wurzel (Empty mit ow_bauteil)
# trägt das Modell von Ohmwerk unverändert: Anker auf der Auflage (z = 0 der Wurzel), Beine und Stifte reichen STEHHOEHE_MM[fassung] darunter.
# auf_tisch=True hebt das Teil um diese Höhe, dann steht es mit dem tiefsten Punkt auf z = 0. Anker sind Empties mit ow_anker, Teile Objekte
# mit ow_teil oder einer eigenen Angabe des Modells auf _teil (die App der Modellsammlung findet sie in der .glb an diesen Angaben).
import json as _json, re as _re
_SCHNITTSTELLE = _json.loads(r'''@@SCHNITTSTELLE@@''')
SAMMLUNG_ID = _SCHNITTSTELLE['id']
FASSUNGEN_SAMMLUNG = {f['id']: f['wahl'] for f in _SCHNITTSTELLE['fassungen']}      # Fassung → Wahl für fuer_ohmwerk()
FASSUNG_STANDARD = _SCHNITTSTELLE['fassungen'][0]['id']
STEHHOEHE_MM = {f['id']: f['stehhoehe_mm'] for f in _SCHNITTSTELLE['fassungen']}   # [Messung] tiefster Punkt der .glb von Ohmwerk unter der Auflage
MM = globals().get('MM', _OW_BAUKASTEN.MM)


class OwGruppe:
    """Griff zu einem gebauten Teil: wurzel, sammlung, fassung, teile {Name: Objekt}, anker {Name: Empty}; ort(name) ist der Weltort eines Ankers."""
    def __init__(s, wurzel):
        s.wurzel = wurzel; s.fassung = wurzel.get('ow_fassung'); s.teile = {}; s.anker = {}
        s.sammlung = bpy.data.collections.get(wurzel.get('ow_sammlung', '')) or (wurzel.users_collection[0] if wurzel.users_collection else None)
        for ob in wurzel.children_recursive:
            if 'ow_anker' in ob: s.anker[ob['ow_anker']] = ob
            t = next((ob[k] for k in ob.keys() if k.endswith('_teil')), None)   # ow_teil, oder die eigene Angabe des Modells (tft_teil)
            if t is not None and ob.type == 'MESH': s.teile.setdefault(t, ob)
    def ort(s, name):
        if name not in s.anker: raise KeyError(f'Anker {name!r} gibt es nicht ({", ".join(sorted(s.anker))})')
        bpy.context.view_layer.update(); return s.anker[name].matrix_world.translation.copy()


def gruppe_von(wurzel):
    """Griff aus einer Wurzel, auch nach dem Laden aus der .blend."""
    return OwGruppe(wurzel)


def _ow_kennzeichnen(wurzel, innen, samm):
    for ob in samm.all_objects:
        basis = _re.sub(r'\.\d{3}$', '', ob.name)
        if ob.type == 'MESH' and not any(k.endswith('_teil') for k in ob.keys()): ob['ow_teil'] = basis
        if ob.type == 'EMPTY' and ob is not wurzel and ob is not innen and not ob.children: ob['ow_anker'] = basis


def baue(fassung=None, ort=(0.0, 0.0, 0.0), drehung=(0.0, 0.0, 0.0), massstab=1.0, auf_tisch=False, name=None):
    fassung = fassung or FASSUNG_STANDARD
    if fassung not in FASSUNGEN_SAMMLUNG: raise KeyError(f'Unbekannte Fassung {fassung!r} ({", ".join(FASSUNGEN_SAMMLUNG)})')
    innen, samm = fuer_ohmwerk(**FASSUNGEN_SAMMLUNG[fassung])
    n = name or f'{SAMMLUNG_ID}_{fassung}'
    w = bpy.data.objects.new('OW_' + n, None); samm.objects.link(w); w.empty_display_size = 0.004; w.empty_display_type = 'PLAIN_AXES'
    innen.parent = w
    samm.name = n
    w['ow_bauteil'] = SAMMLUNG_ID; w['ow_fassung'] = fassung; w['ow_massstab'] = massstab; w['ow_sammlung'] = samm.name
    w.location = (ort[0], ort[1], ort[2] + (STEHHOEHE_MM[fassung] * MM * massstab if auf_tisch else 0.0))
    w.rotation_euler = drehung; w.scale = (massstab,) * 3
    _ow_kennzeichnen(w, innen, samm)
    return OwGruppe(w)

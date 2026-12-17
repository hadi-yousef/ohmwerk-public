# ESP32-S3-DevKitC-1 v1.1 von Espressif (mit ESP32-S3-WROOM-1) als Blender-Modell für Ohmwerk.
# Bauen: Blender -b --factory-startup -P modelle/blender/bauen.py -- esp32   (schreibt bauteile/modelle/esp32-s3-devkitc-1/v1-1.glb)
#
# Herkunft: Bauweise, Formen und Materialien aus dem Modell der Modellsammlung (3d/blender/bauteile/esp32_s3_devkit.py, Stand 05.11.2026:
# Stiftleisten, Lötstellen, Modul mit Lötkanten und Schirmblech, Taster, RGB-LED, Kleinteile). Jenes Modell bildet einen Nachbau mit 28 × 57 mm
# und USB-C ab. Dieses Modell folgt stattdessen den Unterlagen von Espressif für v1.1. Lage und Art der Teile nur aus diesen Belegen:
#   [DXF]   Maßzeichnung DXF_ESP32-S3-DevKitC-1_V1.1_20220429.dxf von Espressif (dl.espressif.com/dl/schematics/esp_idf/), Ebenen BOARD_OUTLINE,
#           PADLAYER_TOP (Lötflächen), TOOL_BOT (Stiftlöcher), PLACEMENT_OUTLINE_TOP und 2DLINES_1 (Umrisse), LAYNR3 (Aufdruck). x quer, y längs,
#           Ursprung links unten an der Kontur, Antenne oben. Dieselbe Zeichnung als PDF: DXF_ESP32-S3-DevKitC-1_V1.1_20220429.pdf.
#   [SCH]   Schaltplan SCH_ESP32-S3-DevKitC-1_V1.1_20221130.pdf: Bauteile (CP2102N-A02-GQFN28, SGM2212-3.3 SOT-223, SK68XXMINI-HS, RED LED,
#           1N5819HW, LESD5D5.0CT1G, MICRO USB) und nicht bestückte Teile (NC: C13, C14, R14, C15).
#   [UG]    User Guide v1.1 (docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html): zwei Micro-USB-Buchsen
#           („USB-to-UART Port: A Micro-USB port“, Kabel „Standard-A to Micro-B“), RGB-LED an GPIO38, Pins J1 und J3. Fotos dort: schwarzer Lack,
#           weißer Aufdruck, Stifte silbern, Kunststoff der Leisten schwarz.
#   [WROOM] Datenblatt ESP32-S3-WROOM-1 v1.8, Abschnitt 10.1, Abb. 10-1 (S. 42): Modul 18 × 25,5 × 3,1, Träger 0,8, Schirmblech 15,8 × 17,6,
#           1,05 über der Unterkante, Antennenbereich 6, 14 + 12 + 14 Lötkanten im Raster 1,27, erste 1,5 über der Unterkante.
#   [Norm]  Bauform nach Norm (SOT-223, SOT-23, Chipgrößen 0402/0603 nach EIA, Stiftleiste 2,54).
#   [GESCHÄTZT] nirgends belegt, Modellmaß. Steht in docs/MODELLE.md unter „offen“.
#
# Achsen in Blender (z oben, Meter): gebaut wird in den Koordinaten der DXF (mm), z = 0 an der Unterseite der Leiterplatte. Die Wurzel dreht um +90°
# um z und setzt so, dass in der .glb (y oben) der Rahmen von Ohmwerk gilt: Ursprung im Loch von J1-1 auf der Trägeroberfläche, +x zu J1-22,
# −z zu J3 (22,86 mm), y oben. Anker J1-1 … J3-22 (Empties) sitzen dort, wo die Stifte in den Träger gehen.
import bmesh, bpy, math, random
from mathutils import Vector
import baukasten as BK
from baukasten import MM, Netz, Druck, Z_OBEN, Z_PAD, Z_DRUCK, _bm, _kanten, _m, _noise_bump, _leer

# ============================== Maße in mm ==============================
BRETT_X = (0.0, 25.40)           # [DXF] BOARD_OUTLINE x 0 … 25,4; Bemaßung „25.40mm“
BRETT_Y = (0.127, 62.865)        # [DXF] Bemaßung „62.74mm“: Maßlinie von y = 0,127 bis 62,865 (62,738). BOARD_OUTLINE reicht bis y = 0 (62,865), offen
FASE = 0.5                       # [DXF] BOARD_OUTLINE: 45°-Fasen 0,5 × 0,5 an allen Ecken
PIN_X = {'J1': 1.27, 'J3': 24.13}   # [DXF] PADLAYER_TOP: Mitte der Lötflächen, 1,27 vom Rand (Bemaßung „1.27mm“)
PIN_Y1 = 61.30                   # [DXF] PADLAYER_TOP: Mitte der ersten Lötfläche (J1-1, J3-1), dann je 2,54 nach unten bis 7,96
RASTER = 2.54                    # [DXF] Bemaßung „2.54mm“
PINS = 22                        # [DXF] 22 Lötflächen je Reihe; [UG] J1, J3
LOCH_D = 1.016                   # [DXF] TOOL_BOT: Bohrkreise Ø 1,016 an allen 44 Stiften
PAD_L, PAD_B = 1.905, 1.27       # [DXF] PADLAYER_TOP: Langloch-Pad quer (x 0,32 … 2,22), Form aus der Zeichnung abgelesen
STIFTLEISTE_HOEHE = 2.5          # [Norm] Kunststoff 2,5 × 2,5 je Stift; die Leiste sitzt auf dem Träger
STIFT_KANTE = 0.64               # [Norm]
STIFT_UNTER_KUNSTSTOFF = 6.0     # [GESCHÄTZT] wie im Modell der Modellsammlung; Ohmwerk kappt 3 mm unter dem Träger
STIFT_UEBER_PAD = 0.7            # [GESCHÄTZT] Stummel in der Lötstelle
LOETSTELLE_HOEHE = 0.82          # [GESCHÄTZT]
STIFT_UNTEN = STIFTLEISTE_HOEHE + STIFT_UNTER_KUNSTSTOFF

# Modul ESP32-S3-WROOM-1 (U4)
MODUL_X = (3.75, 21.75)          # [DXF] 2DLINES_1 und TOP: Umriss des Antennenteils x 3,75 … 21,75 (18,0); [WROOM] 18 ± 0,2
MODUL_Y = (43.64, 69.14)         # [DXF] oben 69,14 (Antennenteil bis 69,14, 6,275 über die Kante); unten 69,14 − 25,5 [WROOM] = 43,64
MODUL_TRAEGER = 0.8              # [WROOM] Abb. 10-1, Seitenansicht
MODUL_HOEHE = 3.1                # [WROOM] 3,1 ± 0,15
SCHIRM_B, SCHIRM_L = 15.8, 17.6  # [WROOM] Abb. 10-1
SCHIRM_UNTEN = 1.05              # [WROOM] Abb. 10-1: 1,05 über der Unterkante; seitlich mittig [GESCHÄTZT]
ANTENNE_L = 6.0                  # [WROOM] Abb. 10-1: Antennenbereich 6 von oben
MODUL_SEITE_Y = [45.14 + k * 1.27 for k in range(14)]   # [DXF] PADLAYER_TOP x 4,0 und 21,5: 14 Lötflächen 1,5 × 0,9 je Seite; [WROOM] 1,5 über der Unterkante
MODUL_UNTEN_X = [5.765 + k * 1.27 for k in range(12)]   # [DXF] PADLAYER_TOP y 43,89: 12 Lötflächen 0,9 × 1,5; [WROOM] 2,015 vom Rand
MODUL_PAD = (1.5, 0.9)           # [DXF]
MODUL_KERBE = 0.275              # [WROOM] 40 × Ø 0,55 (Halblöcher an der Kante)

# Bauteile laut [DXF] (Lage) und [SCH] (Art); Größe nach [Norm] oder Umriss in der DXF
U2 = dict(x=13.488, y=36.373)    # SGM2212-3.3 in SOT-223 [SCH]; Mitte zwischen Bein-Pads x 10,338 und Laschen-Pad x 16,638 [DXF]
U2_KOERPER = (3.5, 6.5, 1.6)     # [Norm] SOT-223 (JEDEC TO-261AA): 3,5 quer zu den Beinen, 6,5 längs, Höhe 1,6
U2_BEINE_Y = (34.073, 36.373, 38.673)   # [DXF] Pads 2,0 × 1,5 bei x 10,338
U2_BEIN_X, U2_LASCHE_X = 10.338, 16.638 # [DXF]
U3 = dict(x=13.589, y=20.142)    # CP2102N-A02-GQFN28 [SCH]; Mitte der 28 Pads im Raster 0,5 und des Mittelpads 3,25 [DXF]
U3_KANTE, U3_HOEHE = 5.0, 0.85   # [GESCHÄTZT] Gehäuse GQFN28 5 × 5: Die Pads liegen 1,95 … 2,85 von der Mitte, also unter der Kante 2,5; Höhe nicht belegt
U3_PIN1 = (12.319, 22.556)       # [DXF] Ebene TOP: Markierung 0,635 × 0,635 an der Ecke links oben
SOT23 = {'Q1': (17.780, 29.083), 'Q2': (12.573, 29.083)}   # [DXF] Pads: einzeln y 30,233, Paar y 27,933, Raster 1,9
RGB = dict(x=7.493, y=29.083)    # SK68XXMINI-HS [SCH]; [DXF] 2DLINES_1 Umriss 5,743 … 9,243 × 27,333 … 30,833
RGB_KANTE, RGB_HOEHE = 3.5, 1.45  # Kante [DXF]; Höhe [GESCHÄTZT]
RGB_LINSE_D = 2.6                # [GESCHÄTZT] nach dem Foto im [UG]
RGB_PADS = [(6.593, 27.433), (8.393, 27.433), (6.593, 30.733), (8.393, 30.733)]   # [DXF] 1,0 × 1,5
TASTER = {'BOOT': (7.525, 13.959), 'RESET': (17.905, 13.959)}   # SW1, SW2 [DXF] Bestückungsumriss 3,0 × 2,2 mit Pads an den Ecken
TASTER_KOERPER = (3.0, 2.2)      # [DXF] PLACEMENT_OUTLINE_TOP
TASTER_PAD_X, TASTER_PAD_Y = 2.075, 1.075   # [DXF] Pads 1,05 × 0,65 bei x ± 2,075, y ± 1,075 um die Mitte
TASTER_HOEHE, KNOPF_D, KNOPF_HOEHE, TASTER_HUB = 1.3, 1.6, 0.4, 0.25   # [GESCHÄTZT]
USB = {'UART': 6.0, 'USB': 19.4} # J2, J4 [DXF]: Mitte der fünf Kontakte 4,7 … 7,3 bzw. 18,1 … 20,7 im Raster 0,65
USB_VORN = -0.873                # [DXF] 2DLINES_1: Umriss der Buchse beginnt 1,0 vor der Kante
USB_HINTEN = 3.85                # [GESCHÄTZT] bis vor die Kontakt-Pads (y 3,89 … 6,04)
USB_BREITE, USB_HOEHE = 7.5, 2.55   # [GESCHÄTZT] Micro-B-Buchse, im Umriss 8,1 breit [DXF]
USB_LASCHEN_X, USB_LASCHEN_Y = 3.575, (1.927, 5.397)   # [DXF] Pads 1,05 × 1,275 und Langlöcher (DRILLHOLE) der Haltelaschen
LED_PWR = dict(x=19.101, y=34.976)   # D5 „RED LED“ [SCH], 0603-Pads [DXF]
DIODEN_SOD = [(10.439, 8.950), (14.884, 8.950)]   # D1, D7 1N5819HW [SCH]; Pads 1,0 × 0,6 im Abstand 2,8, Umriss 1,5 × 1,2 [DXF]
DIODEN_KLEIN = [4.590, 5.994, 7.010, 17.550, 19.070, 20.090]   # D2–D4, D8–D10 LESD5D5.0CT1G [SCH]; y 9,0, Pads 0,4 × 0,48, Umriss 0,8 × 0,7 [DXF]
# Chipbauteile: (Art, x, y, Achse, Bezeichner). Lage und Größe aus Pad-Paaren der DXF (0402: Pads 0,508 im Abstand 1,016; 0603: 0,914 × 0,813 im Abstand
# 1,651), Bezeichner aus den Texten der DXF. Nicht bestückt laut [SCH]: C13 (6,248 | 11,459), C14 (19,075 | 11,459), R14 (6,731 | 17,856), C15 (12,725 | 14,834).
CHIPS = [
    ('0402', 12.497, 40.437, 'x', 'C6'), ('0402', 10.465, 40.437, 'x', 'R5'), ('0402', 19.101, 38.405, 'y', 'R11'),
    ('0402', 6.147, 35.611, 'y', 'C9'), ('0402', 7.036, 35.611, 'y', 'C2'), ('0402', 8.306, 35.611, 'y', 'C8'),
    ('0402', 8.890, 25.781, 'x', 'R17'), ('0402', 11.684, 25.781, 'x', 'R13'), ('0402', 13.970, 25.781, 'x', 'R8'), ('0402', 16.383, 25.781, 'x', 'R10'), ('0402', 18.669, 25.781, 'x', 'R12'),
    ('0402', 6.731, 21.031, 'x', 'R18'), ('0402', 6.731, 20.015, 'x', 'R19'), ('0402', 6.731, 18.745, 'x', 'R16'), ('0402', 8.255, 20.523, 'y', 'C12'),
    ('0402', 18.669, 21.031, 'x', 'R7'), ('0402', 18.669, 19.761, 'x', 'R9'),
    ('0603', 6.528, 39.675, 'y', 'C1'), ('0603', 8.179, 39.675, 'y', 'R24'), ('0603', 7.290, 37.389, 'x', 'C10'), ('0603', 7.290, 33.833, 'x', 'C7'),
    ('0603', 7.239, 22.428, 'x', 'C11'), ('0603', 12.725, 13.059, 'x', 'C3')]
NC_PADS = [('0402', 6.248, 11.459, 'x'), ('0402', 19.075, 11.459, 'x'), ('0402', 6.731, 17.856, 'x'), ('0603', 12.725, 14.834, 'x')]
CHIP_MASS = {('0402', 'R'): (1.0, 0.5, 0.35), ('0402', 'C'): (1.0, 0.5, 0.5), ('0603', 'R'): (1.6, 0.8, 0.45), ('0603', 'C'): (1.6, 0.8, 0.8)}   # [Norm] EIA, typisch
CHIP_PAD = {'0402': (1.016, 0.508), '0603': (1.651, 0.914)}   # [DXF] Abstand und Breite der Pads
# Aufdruck [DXF] Ebene LAYNR3: (Text, x, y der linken unteren Ecke, Höhe). Reihenfolge der Stiftnamen wie [UG] Header Block.
AUFDRUCK = [('BOOT', 5.867, 16.0, 1.179), ('RGB@IO38', 5.077, 31.265, 1.0), ('UART', 4.059, 6.183, 1.179), ('USB', 17.644, 6.028, 1.179), ('RESET', 16.154, 16.001, 1.179),
    ('3V3', 0.203, 59.386, 0.8), ('3V3', 0.203, 56.795, 0.8), ('RST', 0.362, 54.273, 0.8), ('4', 0.889, 51.669, 0.8), ('5', 0.953, 49.193, 0.8), ('6', 0.889, 46.589, 0.8),
    ('7', 0.889, 44.119, 0.8), ('15', 0.539, 41.579, 0.8), ('16', 0.635, 38.964, 0.8), ('17', 0.667, 36.524, 0.8), ('18', 0.635, 33.883, 0.8), ('8', 0.921, 31.476, 0.8),
    ('3', 0.889, 28.841, 0.8), ('46', 0.539, 26.364, 0.8), ('9', 0.953, 23.824, 0.8), ('10', 0.667, 21.252, 0.8), ('11', 0.763, 18.738, 0.8), ('12', 0.539, 16.198, 0.8),
    ('13', 0.571, 13.696, 0.8), ('14', 0.667, 11.163, 0.8), ('5V', 0.539, 8.552, 0.8), ('G', 0.953, 6.248, 0.8),
    ('G', 23.876, 59.354, 0.8), ('TX', 23.368, 56.795, 0.8), ('RX', 23.495, 54.209, 0.8), ('1', 24.004, 51.796, 0.8), ('2', 23.845, 49.161, 0.8), ('42', 23.336, 46.653, 0.8),
    ('41', 23.444, 44.221, 0.8), ('40', 23.431, 41.611, 0.8), ('39', 23.431, 38.994, 0.8), ('38', 23.431, 36.556, 0.8), ('37', 23.463, 34.043, 0.8), ('36', 23.399, 31.444, 0.8),
    ('35', 23.368, 28.904, 0.8), ('0', 23.876, 26.269, 0.8), ('45', 23.399, 23.792, 0.8), ('48', 23.399, 21.22, 0.8), ('47', 23.431, 18.674, 0.8), ('21', 23.495, 16.198, 0.8),
    ('20', 23.495, 13.632, 0.8), ('19', 23.495, 11.156, 0.8), ('G', 23.749, 8.616, 0.8), ('G', 23.877, 6.217, 0.8)]
SCHRIFT_BREITE = 0.82            # [GESCHÄTZT] Schrift der Zeichnung ist schmaler als Inter
LACK_KACHEL = 4.0                # mm je Kachel der feinen Lackstruktur (Normalenbild 256 × 256, wiederholt)

def pin_y(nr): return PIN_Y1 - (nr - 1) * RASTER
def pins():
    for reihe in ('J1', 'J3'):
        for nr in range(1, PINS + 1): yield reihe, nr, PIN_X[reihe], pin_y(nr)

# ============================== Materialien ==============================
def _lack_normalen(px=256):
    """Feine Orangenhaut des Lötstopplacks als kleines Normalenbild, wiederholt (keine Leiterbahnen: die Lagen von Espressif sind nicht übernommen)."""
    import numpy as np
    name = f'DevKit_Lack_Normalen_{px}'
    if name in bpy.data.images: return bpy.data.images[name]
    rng = np.random.default_rng(1676)
    def rauschen(raster, stark):   # nahtlos: Gitter wiederholt sich
        n = px // raster; k = rng.random((n, n), dtype=np.float32); k = np.concatenate((k, k[:1]), 0); k = np.concatenate((k, k[:, :1]), 1)
        t = np.arange(px, dtype=np.float32) / raster; i = t.astype(int); f = t - i
        a = k[i][:, i] * (1 - f[None, :]) + k[i][:, i + 1] * f[None, :]; b = k[i + 1][:, i] * (1 - f[None, :]) + k[i + 1][:, i + 1] * f[None, :]
        return (a * (1 - f[:, None]) + b * f[:, None] - 0.5) * stark
    h = rauschen(16, 0.6) + rauschen(4, 0.25)
    gy, gx = np.gradient(np.concatenate((h[-1:], h, h[:1]), 0))[0][1:-1], np.gradient(np.concatenate((h[:, -1:], h, h[:, :1]), 1))[1][:, 1:-1]
    nx, ny = -gx * 0.8, -gy * 0.8; n = np.sqrt(nx * nx + ny * ny + 1)
    im = bpy.data.images.new(name, px, px, alpha=False); im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(np.stack((nx / n * 0.5 + 0.5, ny / n * 0.5 + 0.5, 1 / n * 0.5 + 0.5, np.ones_like(n)), -1).astype(np.float32).ravel()); im.update(); im.pack()
    return im

def _materialien():
    M = {}
    for sch, name, farbe in (('oben', 'DevKit_Lack_Oben', '#121315'), ('unten', 'DevKit_Lack_Unten', '#121315'), ('modul', 'WROOM_Traeger', '#101113')):
        m = bpy.data.materials.get(name)
        if not m:   # schwarzer Lack laut Foto [UG]; Farbwert Modellmaß
            m, nt, p = BK.material(name); BK.setze(p, farbe=BK.rgb(farbe), rau=0.34, coat=0.25, coat_rau=0.14, spec=0.3)
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = _lack_normalen(); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.35
            nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
        M['lack_' + sch] = m
    M['fr4'], _ = _m('DevKit_FR4_Kante', farbe=BK.rgb('#4f4c42'), rau=0.62)
    M['zinn'], nt = _m('DevKit_Zinn', farbe=BK.rgb('#d6d6d3'), metall=1.0, rau=0.24)
    if nt: _noise_bump(M['zinn'], nt, skala=5200.0, staerke=0.35, abstand=0.00004, rau=(0.16, 0.34))
    M['stift'], nt = _m('DevKit_Stift', farbe=BK.rgb('#d9dadb'), metall=1.0, rau=0.26)   # silbern laut Foto [UG]
    M['schirm'], nt = _m('WROOM_Schirmblech', farbe=BK.rgb('#c2c1bc'), metall=1.0, rau=0.34)
    if nt: _noise_bump(M['schirm'], nt, skala=26000.0, staerke=0.015, abstand=0.000005, rau=(0.31, 0.37))
    M['stahl'], _ = _m('DevKit_Stahl', farbe=BK.rgb('#cfd0d2'), metall=1.0, rau=0.22)
    M['stahl_innen'], _ = _m('DevKit_Stahl_Innen', farbe=BK.rgb('#2c2c2e'), metall=1.0, rau=0.38)
    M['gold'], _ = _m('DevKit_Gold', farbe=BK.rgb('#e9d59c'), metall=1.0, rau=0.27)
    M['gold_pad'], _ = _m('WROOM_Loetkante', farbe=BK.rgb('#c7b28a'), metall=1.0, rau=0.32)
    M['kupfer'], _ = _m('WROOM_Antenne', farbe=BK.rgb('#1d1d1f'), rau=0.42, spec=0.4)   # Kupfer unter schwarzem Lack: nur als Relief zu sehen
    M['schwarz'], nt = _m('DevKit_Kunststoff_Schwarz', farbe=BK.rgb('#121214'), rau=0.48, spec=0.45)
    if nt: _noise_bump(M['schwarz'], nt, skala=7000.0, staerke=0.12, abstand=0.00001)
    M['knopf'], _ = _m('DevKit_Knopf', farbe=BK.rgb('#0d0d0f'), rau=0.33, spec=0.5)
    M['taster_blech'], _ = _m('DevKit_Taster_Blech', farbe=BK.rgb('#8a8a86'), metall=1.0, rau=0.42)
    M['modul_kante'], _ = _m('WROOM_Kante', farbe=BK.rgb('#16161a'), rau=0.55)
    M['keramik'], _ = _m('DevKit_Keramik', farbe=BK.rgb('#8a6f52'), rau=0.48, spec=0.45)
    M['chip_koerper'], _ = _m('DevKit_Widerstand', farbe=BK.rgb('#17171a'), rau=0.42)
    M['chip_ende'], _ = _m('DevKit_Bauteil_Enden', farbe=BK.rgb('#cdcdc8'), metall=1.0, rau=0.3)
    M['weiss'], _ = _m('DevKit_LED_Gehaeuse', farbe=BK.rgb('#efede6'), rau=0.4, spec=0.5)
    M['linse_rgb'], _ = _m('DevKit_LED_RGB_Linse', farbe=BK.rgb('#d9d6cc'), rau=0.22, coat=0.7, coat_rau=0.1)
    M['linse_rot'], _ = _m('DevKit_LED_Rot', farbe=BK.rgb('#b0261c'), rau=0.25, coat=0.6, coat_rau=0.1)
    M['led_koerper'], _ = _m('DevKit_LED_Koerper', farbe=BK.rgb('#e7e4d6'), rau=0.4)
    M['aufdruck'], _ = _m('DevKit_Aufdruck', farbe=BK.rgb('#e8e8e0'), rau=0.72, spec=0.3)
    M['gravur'], _ = _m('WROOM_Gravur', farbe=BK.rgb('#6d6d6a'), metall=0.6, rau=0.55)
    M['halbleiter'], _ = _m('DevKit_Kristall', farbe=BK.rgb('#3a3a3a'), rau=0.3)
    return M

# ============================== Leiterplatte ==============================
def _umriss():
    x0, x1 = BRETT_X; y0, y1 = BRETT_Y; f = FASE
    return [(x0 + f, y0), (x1 - f, y0), (x1, y0 + f), (x1, y1 - f), (x1 - f, y1), (x0 + f, y1), (x0, y1 - f), (x0, y0 + f)]

def _leiterplatte(M, wurzel, samm):
    """Kontur und 44 Stiftlöcher als Kurve, damit das Dreiecksnetz sauber bleibt (wie in der Modellsammlung)."""
    cu = bpy.data.curves.new('tmp', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = BK.PLATINE_DICKE / 2; cu.resolution_u = 1
    def spline(pts):
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, (x, y) in zip(sp.points, pts): p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    spline(_umriss()); r = LOCH_D / 2
    for _, _, x, y in pins(): spline([(x + r * math.cos(2 * math.pi * j / 20), y + r * math.sin(2 * math.pi * j / 20)) for j in range(20)])
    ob = bpy.data.objects.new('tmp', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.ops.translate(bm, verts=list(bm.verts), vec=(0, 0, BK.PLATINE_DICKE / 2)); bm.normal_update(); bm.verts.index_update()
    n = Netz('Leiterplatte'); n.v = [tuple(v.co) for v in bm.verts]; n.f = [[v.index for v in f.verts] for f in bm.faces]
    n.m = [n._i('lack_oben') if f.normal.z > 0.95 else (n._i('lack_unten') if f.normal.z < -0.95 else n._i('fr4')) for f in bm.faces]
    bm.free(); bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    o = n.objekt(M, wurzel, samm, uv=lambda x, y: (x / LACK_KACHEL, y / LACK_KACHEL), winkel=30, gewichtet=False)
    for p_ in o.data.polygons: p_.use_smooth = abs(p_.normal.z) <= 0.95
    return o

def _stadion(cx, cy, l, b, phi):
    """Punkt auf dem Rand eines Langlochs (Länge l in x, Breite b) in Richtung phi ab der Mitte."""
    c, s = math.cos(phi), math.sin(phi); r = b / 2; a = l / 2 - r
    lo, hi = 0.0, l
    for _ in range(40):   # Halbierung: liegt der Punkt im Langloch?
        m = (lo + hi) / 2; x, y = m * c, m * s
        if math.hypot(max(abs(x) - a, 0), y) <= r: lo = m
        else: hi = m
    return cx + lo * c, cy + lo * s

def _pads(M, wurzel, samm):
    """Durchkontaktierte Pads: oben und unten Langloch-Ring, im Loch die Hülse."""
    n = Netz('Pads'); ri = LOCH_D / 2; d = BK.PAD_DICKE; seg = 32
    for _, _, cx, cy in pins():
        v, f = [], []
        for j in range(seg):
            ph = 2 * math.pi * j / seg; c, si = math.cos(ph), math.sin(ph)
            ax, ay = _stadion(0, 0, PAD_L, PAD_B, ph); kr = 0.97
            v += [(cx + ax, cy + ay, Z_OBEN - 0.005), (cx + ax, cy + ay, Z_OBEN + d * 0.5), (cx + ax * kr, cy + ay * kr, Z_OBEN + d), (cx + ri * 1.1 * c, cy + ri * 1.1 * si, Z_OBEN + d), (cx + ri * c, cy + ri * si, Z_OBEN - 0.05),
                  (cx + ri * c, cy + ri * si, 0.05), (cx + ri * 1.1 * c, cy + ri * 1.1 * si, -d), (cx + ax * kr, cy + ay * kr, -d), (cx + ax, cy + ay, 0.005)]
        k = 9
        for j in range(seg):
            for i in range(k - 1): f.append((j * k + i, j * k + i + 1, ((j + 1) % seg) * k + i + 1, ((j + 1) % seg) * k + i))
        n.dazu(_bm(v, f), 'zinn')
    return n.objekt(M, wurzel, samm, winkel=60, gewichtet=False)

def _stiftleisten(M, wurzel, samm):
    rnd = random.Random(1676); ob = []
    for reihe in ('J1', 'J3'):
        n = Netz('Stiftleiste_' + reihe); cx = PIN_X[reihe]; bb = STIFTLEISTE_HOEHE / 2; k = 0.42
        for nr in range(1, PINS + 1):
            cy = pin_y(nr); h = RASTER / 2
            n.prisma([(cx - bb, cy - h + k), (cx - bb + k, cy - h), (cx + bb - k, cy - h), (cx + bb, cy - h + k), (cx + bb, cy + h - k), (cx + bb - k, cy + h), (cx - bb + k, cy + h), (cx - bb, cy + h - k)],
                     -STIFTLEISTE_HOEHE, -0.005, 'schwarz', r=0.05, seg=1, winkel=60)
            a = STIFT_KANTE / 2; zo = Z_PAD + STIFT_UEBER_PAD * rnd.uniform(0.85, 1.1); zu = -STIFT_UNTEN; sp = 0.45
            lage = [(zu, a * 0.42), (zu + sp, a), (zo - 0.12, a), (zo, a * 0.78)]; v = []; f = []
            for z, q in lage: v += [(cx - q, cy - q, z), (cx + q, cy - q, z), (cx + q, cy + q, z), (cx - q, cy + q, z)]
            for i in range(len(lage) - 1):
                for j in range(4): f.append((i * 4 + j, i * 4 + (j + 1) % 4, (i + 1) * 4 + (j + 1) % 4, (i + 1) * 4 + j))
            f.append((3, 2, 1, 0)); f.append(tuple(12 + j for j in range(4)))
            bm = _bm(v, f); _kanten(bm, 0.035, 1, 60); n.dazu(bm, 'stift')
        ob.append(n.objekt(M, wurzel, samm, winkel=30))
    # Lötstellen: glänzende Kegel um die Stummel, jede etwas anders (wie in der Modellsammlung)
    n = Netz('Loetstellen'); rnd = random.Random(44); ra, rs = PAD_B / 2 * 0.98, STIFT_KANTE / 2 * 1.12
    for _, _, cx, cy in pins():
        hh = LOETSTELLE_HOEHE * rnd.uniform(0.84, 1.1); ph0 = rnd.uniform(0, 6.28); am = rnd.uniform(0.015, 0.06); prof = []
        for i in range(13):
            t = i / 12; r = rs + (ra - rs) * (1 - t) ** 1.25 * (1 - 0.18 * math.sin(math.pi * t)); prof.append((r, Z_PAD - 0.01 + hh * (1 - (1 - t) ** 1.55)))
        for q, dz in ((0.82, 0.05), (0.5, 0.09), (0.02, 0.1)): prof.append((rs * q, Z_PAD + hh + dz))
        n.dreh(cx, cy, prof, 'zinn', seg=24, welle=lambda i, ph, ph0=ph0, am=am: am * math.sin(2 * ph + ph0) * (1 - i / 16) + am * 0.3 * math.sin(3 * ph - ph0))
    ob.append(n.objekt(M, wurzel, samm, winkel=70, gewichtet=False))
    return ob

# ============================== Modul ESP32-S3-WROOM-1 ==============================
def _modul(M, wurzel, samm):
    z0 = Z_PAD; xa, xb = MODUL_X; yu, yo = MODUL_Y; zt = z0 + MODUL_TRAEGER; rk = MODUL_KERBE; xm = (xa + xb) / 2
    ys, xs = MODUL_SEITE_Y, MODUL_UNTEN_X
    um = [(xa, yo)]
    for y in ys[::-1]: um += [(xa + rk * math.sin(math.pi * i / 8), y + rk * math.cos(math.pi * i / 8)) for i in range(9)]   # links, von oben nach unten
    um.append((xa, yu))
    for x in xs: um += [(x - rk * math.cos(math.pi * i / 8), yu + rk * math.sin(math.pi * i / 8)) for i in range(9)]           # unten, links nach rechts
    um.append((xb, yu))
    for y in ys: um += [(xb - rk * math.sin(math.pi * i / 8), y - rk * math.cos(math.pi * i / 8)) for i in range(9)]           # rechts, unten nach oben
    um.append((xb, yo))
    tr = Netz('Modul'); k_ = len(um)
    v = [(x, y, z0) for x, y in um] + [(x, y, zt) for x, y in um]
    f = [tuple(range(k_ - 1, -1, -1)), tuple(range(k_, 2 * k_))] + [(j, (j + 1) % k_, k_ + (j + 1) % k_, k_ + j) for j in range(k_)]
    bm = _bm(v, f); bm.faces.ensure_lookup_table()
    oben = [fa for fa in bm.faces if fa.normal.z > 0.9]
    if oben: bmesh.ops.triangulate(bm, faces=oben)
    unten = [fa for fa in bm.faces if fa.normal.z < -0.9]
    if unten: bmesh.ops.triangulate(bm, faces=unten)
    tr.dazu(bm, 'modul_kante', wahl=lambda fa: 'lack_modul' if abs(fa.normal.z) > 0.9 else 'modul_kante')
    ob = tr.objekt(M, wurzel, samm, uv=lambda x, y: (x / LACK_KACHEL, y / LACK_KACHEL), winkel=30, gewichtet=False)
    for p_ in ob.data.polygons: p_.use_smooth = abs(p_.normal.z) <= 0.9
    # Schirmblech [WROOM]: 15,8 × 17,6, 1,05 über der Unterkante, Oberseite auf 3,1
    n = Netz('Modul_Schirmblech'); sb = SCHIRM_B / 2; e = 0.28; s0 = yu + SCHIRM_UNTEN; s1 = s0 + SCHIRM_L; umr = []
    for cx, cy, a0 in ((xm + sb - e, s1 - e, 0), (xm - sb + e, s1 - e, 90), (xm - sb + e, s0 + e, 180), (xm + sb - e, s0 + e, 270)):
        for i in range(7): a = math.radians(a0 + i * 15); umr.append((cx + e * math.cos(a), cy + e * math.sin(a)))
    n.prisma(umr, zt - 0.02, z0 + MODUL_HOEHE, 'schirm', r=0.13, seg=4, winkel=60)
    n.objekt(M, ob, samm, winkel=30)
    # Antenne: Kupfer unter dem Lack als flaches Relief im oberen Bereich [WROOM] Abb. 10-1; Verlauf der Bahn nach der Skizze [GESCHÄTZT]
    an = Netz('Modul_Antenne'); za = zt + 0.012; w = 0.55; ya, yb = yo - ANTENNE_L + 0.9, yo - 0.7
    bahn = [(xa + 1.0, ya), (xa + 1.0, yb)]
    x = xa + 1.0; schritt = 2.0
    for i in range(6):
        x += schritt; y_ = yb if i % 2 else ya + 1.6; bahn += [(x, bahn[-1][1]), (x, y_)]
    bahn += [(xb - 1.0, bahn[-1][1]), (xb - 1.0, yb)]
    for (x0, y0), (x1, y1) in zip(bahn, bahn[1:]):
        an.quader(min(x0, x1) - w / 2, max(x0, x1) + w / 2, min(y0, y1) - w / 2, max(y0, y1) + w / 2, zt - 0.01, za, 'kupfer', r=0.0)
    an.objekt(M, ob, samm, winkel=50, gewichtet=False)
    # Gravur auf dem Schirm wie auf dem Foto [UG]: nur der Name, kein Logo
    d = Druck('Modul_Gravur', z0 + MODUL_HOEHE + 0.004, 'gravur')
    d.text('ESP32-S3-WROOM-1', xm, s0 + SCHIRM_L * 0.62, 1.0, anker='mitte', grundlinie=False, fett=0.02)
    d.objekt(M, ob, samm, winkel=89, gewichtet=False)
    # Lötkanten: Gold in den Kerben, Lötzinn zum Pad der Leiterplatte
    lk = Netz('Modul_Loetkanten')
    for sx, xr in ((-1, xa), (1, xb)):
        for y in ys:
            arc = [(xr - sx * (rk + 0.02) * math.sin(math.pi * i / 8), y + (rk + 0.02) * math.cos(math.pi * i / 8)) for i in range(9)]
            arc2 = [(xr - sx * (rk + 0.08) * math.sin(math.pi * i / 8), y + (rk + 0.08) * math.cos(math.pi * i / 8)) for i in range(9)][::-1]
            lk.prisma(arc + arc2, z0 - 0.01, zt + 0.012, 'gold_pad')
            lk.kehle(xr + sx * MODUL_PAD[0] * 0.45, xr - sx * 0.04, y - 0.36, y + 0.36, MODUL_TRAEGER * 0.72, 'zinn', achse='x')
    for x in xs:
        arc = [(x + (rk + 0.02) * math.cos(math.pi * i / 8), yu + (rk + 0.02) * math.sin(math.pi * i / 8)) for i in range(9)]
        arc2 = [(x + (rk + 0.08) * math.cos(math.pi * i / 8), yu + (rk + 0.08) * math.sin(math.pi * i / 8)) for i in range(9)][::-1]
        lk.prisma(arc + arc2, z0 - 0.01, zt + 0.012, 'gold_pad')
        lk.kehle(yu - MODUL_PAD[0] * 0.45, yu + 0.04, x - 0.36, x + 0.36, MODUL_TRAEGER * 0.72, 'zinn', achse='y')
    lk.objekt(M, ob, samm, winkel=50, gewichtet=False)
    return ob

def _modul_pads(lp):
    """Lötflächen der Leiterplatte für das Modul [DXF]: der Teil außerhalb des Moduls ist zu sehen."""
    l, b = MODUL_PAD
    for x in (4.0, 21.5):
        for y in MODUL_SEITE_Y: lp.kuppe(x - l / 2, x + l / 2, y - b / 2, y + b / 2, 0.05, 'zinn')
    for x in MODUL_UNTEN_X: lp.kuppe(x - b / 2, x + b / 2, 43.89 - l / 2, 43.89 + l / 2, 0.05, 'zinn')

# ============================== Bauteile ==============================
def _regler(M, wurzel, samm, lp):
    """SGM2212-3.3 in SOT-223 [SCH]; Lage [DXF], Körper [Norm]."""
    n = Netz('Spannungsregler'); bx, by, h = U2_KOERPER[0] / 2, U2_KOERPER[1] / 2, U2_KOERPER[2]; cx, cy = U2['x'], U2['y']
    z0 = Z_PAD + 0.05; zt = Z_OBEN + h + 0.1; zm = (z0 + zt) / 2
    n.quader(cx - bx, cx + bx, cy - by, cy + by, z0, zt, 'schwarz', r=0.07, seg=2, schraege=0.13)
    for y in U2_BEINE_Y:
        n.fluegel(cx - bx + 0.04, U2_BEIN_X - 0.4, y, 0.72, zm, 'zinn', achse='x', dicke=0.2)   # [Norm] Beinbreite 0,66 … 0,84
        lp.kuppe(U2_BEIN_X - 1.0, U2_BEIN_X + 1.0, y - 0.75, y + 0.75, 0.05, 'zinn')
    n.fluegel(cx + bx - 0.04, U2_LASCHE_X + 0.4, cy, 3.0, zm, 'stahl', achse='x', dicke=0.24)   # [Norm] Lasche 2,9 … 3,1
    lp.kuppe(U2_LASCHE_X - 1.0, U2_LASCHE_X + 1.0, cy - 1.9, cy + 1.9, 0.05, 'zinn')
    return n.objekt(M, wurzel, samm, winkel=40)

def _qfn(k, lp, x, y):
    """CP2102N in GQFN28 [SCH]: 7 Pads je Seite im Raster 0,5 [DXF], Gehäuse 5 × 5 [GESCHÄTZT]."""
    a = U3_KANTE / 2
    k.quader(x - a, x + a, y - a, y + a, Z_OBEN + 0.02, Z_OBEN + U3_HOEHE, 'schwarz', r=0.03, seg=1)
    for i in range(7):
        o = (i - 3) * 0.5
        for sg in (-1, 1):
            lp.kuppe(x + sg * 2.4 - 0.45, x + sg * 2.4 + 0.45, y + o - 0.125, y + o + 0.125, 0.04, 'zinn', nx=4, ny=3)
            lp.kuppe(x + o - 0.125, x + o + 0.125, y + sg * 2.4 - 0.45, y + sg * 2.4 + 0.45, 0.04, 'zinn', nx=3, ny=4)
    # Markierung an Pin 1 (Ecke links oben) als kleine Vertiefung
    k.dreh(U3_PIN1[0] + 0.25, U3_PIN1[1] - 0.25, [(0.2, Z_OBEN + U3_HOEHE + 0.001), (0.2, Z_OBEN + U3_HOEHE + 0.004)], 'chip_ende', seg=16)

def _rgb_led(M, wurzel, samm, lp):
    """SK68XXMINI-HS [SCH]: weißes Gehäuse 3,5 × 3,5 [DXF], runde Linse [GESCHÄTZT]."""
    cx, cy = RGB['x'], RGB['y']; a = RGB_KANTE / 2; n = Netz('LED_RGB'); z0 = Z_PAD; seg = 64; ra = RGB_LINSE_D / 2
    for px, py in RGB_PADS:
        lp.kuppe(px - 0.5, px + 0.5, py - 0.75, py + 0.75, 0.05, 'zinn')
    def ring(z, q, n_=14):
        pts = []
        for j in range(seg):
            t = 2 * math.pi * j / seg; c, si = math.cos(t), math.sin(t)
            rr = q / (abs(c) ** n_ + abs(si) ** n_) ** (1 / n_); pts.append((cx + rr * c, cy + rr * si, z))
        return pts
    def kreis(z, r): return [(cx + r * math.cos(2 * math.pi * j / seg), cy + r * math.sin(2 * math.pi * j / seg), z) for j in range(seg)]
    H = RGB_HOEHE
    S = [ring(z0 - 0.01, a - 0.02), ring(z0 + H - 0.25, a), ring(z0 + H - 0.05, a - 0.08), ring(z0 + H, a - 0.18, 10), kreis(z0 + H, ra + 0.03), kreis(z0 + H - 0.3, ra - 0.05)]
    v = [p for r in S for p in r]; f = [tuple(range(seg - 1, -1, -1))]
    for i in range(len(S) - 1):
        for j in range(seg): f.append((i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j))
    n.dazu(_bm(v, f), 'weiss')
    zl = z0 + H - 0.3; prof = []
    for i in range(9): t = i / 8; prof.append((max(0.002, (ra - 0.06) * (1 - t)), zl + 0.1 * (1 - (1 - t) ** 2)))
    n.dreh(cx, cy, prof, 'linse_rgb', seg=seg)
    for dx, dy in ((-0.28, 0.1), (0.05, 0.24), (0.02, -0.2)):   # drei Kristalle unter dem Verguss [GESCHÄTZT]
        n.quader(cx + dx - 0.1, cx + dx + 0.1, cy + dy - 0.1, cy + dy + 0.1, zl + 0.03, zl + 0.08, 'halbleiter', r=0.0)
    return n.objekt(M, wurzel, samm, winkel=45, gewichtet=False)

def _taster(M, wurzel, samm, lp, name, cx, cy, knoepfe):
    """Taster SW1/SW2 [DXF]: Körper 3,0 × 2,2, vier Beine zu den Eck-Pads; Höhe und Knopf [GESCHÄTZT]."""
    n = Netz('Taster_' + name); bx, by = TASTER_KOERPER[0] / 2, TASTER_KOERPER[1] / 2; zo = Z_OBEN + TASTER_HOEHE
    n.quader(cx - bx, cx + bx, cy - by, cy + by, Z_PAD - 0.02, Z_OBEN + 0.7, 'schwarz', r=0.08, seg=2)
    n.quader(cx - bx + 0.04, cx + bx - 0.04, cy - by + 0.04, cy + by - 0.04, Z_OBEN + 0.68, zo, 'taster_blech', r=0.07, seg=2)
    for sx in (-1, 1):
        for sy in (-1, 1):
            n.fluegel(cx + sx * (bx - 0.05), cx + sx * (TASTER_PAD_X + 0.3), cy + sy * TASTER_PAD_Y, 0.5, Z_OBEN + 0.45, 'zinn', achse='x', dicke=0.12)
            x0, x1 = sorted((cx + sx * (TASTER_PAD_X - 0.525), cx + sx * (TASTER_PAD_X + 0.525))); lp.kuppe(x0, x1, cy + sy * TASTER_PAD_Y - 0.325, cy + sy * TASTER_PAD_Y + 0.325, 0.05, 'zinn')
    kragen = KNOPF_D / 2 + 0.12
    n.dreh(cx, cy, [(kragen, zo - 0.02), (kragen, zo + 0.035), (kragen - 0.06, zo + 0.05), (KNOPF_D / 2 - 0.03, zo + 0.05)], 'schwarz', seg=40)
    ob = n.objekt(M, wurzel, samm, winkel=40)
    kn = Netz('Knopf_' + name); R = KNOPF_D / 2; H = KNOPF_HOEHE; prof = [(R * 0.98, -0.3)]
    for i in range(10): t = i / 9; prof.append((max(0.005, R * math.cos(t * math.pi / 2) ** 0.55), H * math.sin(t * math.pi / 2) ** 0.9))
    kn.dreh(0, 0, prof, 'knopf', seg=40)
    ok = kn.objekt(M, ob, samm, winkel=60, gewichtet=False); ok.location = (cx * MM, cy * MM, zo * MM); knoepfe.append(ok)
    return ob

def _micro_usb(M, wurzel, samm, lp, name, cx):
    """Micro-B-Buchse [UG][SCH]: Lage, Kontakte und Laschen [DXF]; Querschnitt, Höhe und Tiefe [GESCHÄTZT]."""
    n = Netz('USB_' + name); W, H, t = USB_BREITE, USB_HOEHE, 0.22; yf, yb = USB_VORN, USB_HINTEN; z0 = Z_OBEN + 0.02
    def querschnitt(w, h, fase):   # Trapez: oben breit, unten abgeschrägte Ecken (wie Micro-B)
        return [(-w / 2, h), (-w / 2, fase), (-w / 2 + fase, 0), (w / 2 - fase, 0), (w / 2, fase), (w / 2, h)]
    aus = [(x + cx, z + z0) for x, z in querschnitt(W, H, 0.95)]; inn = [(x + cx, z + z0 + t) for x, z in querschnitt(W - 2 * t, H - 2 * t, 0.85)]
    # Blechmantel als Prisma mit Öffnung: aus äußerem und innerem Umriss ein Ring
    k = len(aus); v = []; f = []
    for y in (yf, yb):
        v += [(x, y, z) for x, z in aus] + [(x, y, z) for x, z in inn]
    A = lambda e, i: e * 2 * k + i; I = lambda e, i: e * 2 * k + k + i
    for i in range(k):
        j = (i + 1) % k
        f.append((A(0, i), A(0, j), A(1, j), A(1, i))); f.append((I(0, j), I(0, i), I(1, i), I(1, j)))
        f.append((A(0, j), A(0, i), I(0, i), I(0, j)))   # Stirnseite vorn
    f.append(tuple(A(1, i) for i in range(k)))   # Rückwand zu
    bm = _bm(v, f); _kanten(bm, 0.04, 1, 50)
    n.dazu(bm, 'stahl', wahl=lambda fa: 'stahl_innen' if (fa.calc_center_median().y > yf + 0.05 and fa.calc_center_median().z < z0 + H - t * 0.5 and abs(fa.calc_center_median().x - cx) < W / 2 - t * 0.5 and abs(fa.normal.y) < 0.5) else 'stahl')
    # Zunge mit fünf Kontakten
    zc = z0 + H * 0.62
    n.quader(cx - 3.0, cx + 3.0, yf + 0.6, yb - 0.05, zc - 0.3, zc + 0.3, 'schwarz', r=0.05, seg=1)
    for i in range(5):
        x = cx + (i - 2) * 0.65
        n.quader(x - 0.15, x + 0.15, yf + 0.9, yb - 0.3, zc - 0.33, zc - 0.3, 'gold', r=0.0)
        n.fluegel(yb - 0.05, yb + 1.0, x, 0.25, z0 + 0.4, 'zinn', achse='y', dicke=0.1)   # Kontakte nach hinten zu den Pads [DXF] (y 3,89 … 6,04)
        lp.kuppe(x - 0.2, x + 0.2, 3.892, 6.042, 0.04, 'zinn', nx=3, ny=6)
    # Haltelaschen in die Langlöcher [DXF]: Bogen über die Kante, Lötkegel daneben
    for sx in (-1, 1):
        for yl in USB_LASCHEN_Y:
            x = cx + sx * USB_LASCHEN_X
            n.quader(x - 0.35, x + 0.35, yl - 0.4, yl + 0.4, Z_OBEN - 0.6, z0 + 0.8, 'stahl', r=0.05, seg=1)
            n.dreh(x, yl, [(0.62, Z_OBEN - 0.01), (0.62, Z_PAD), (0.5, Z_PAD + 0.2), (0.38, Z_PAD + 0.7), (0.02, Z_PAD + 0.75)], 'zinn', seg=24)
    return n.objekt(M, wurzel, samm, winkel=38)

def _aufdruck(M, wurzel, samm):
    d = Druck('Aufdruck', Z_DRUCK, 'aufdruck')
    for t, x, y, h in AUFDRUCK: d.text(t, x, y, h, breite=SCHRIFT_BREITE, fett=0.03)
    return d.objekt(M, wurzel, samm, winkel=89, gewichtet=False)

# ============================== Das Board ==============================
ANKER_TIEFE = -STIFTLEISTE_HOEHE   # Sitz auf dem Träger: Unterseite des Kunststoffs, 2,5 unter der Leiterplatte

def baue(name='ESP32_S3_DevKitC_1', sammlung=None):
    """Baut das Board in die Szene. Die Wurzel (Empty) liegt im Rahmen von Ohmwerk; Kinder in Koordinaten der DXF."""
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung: S.collection.children.link(samm)
    M = _materialien()
    wurzel = bpy.data.objects.new(name, None); samm.objects.link(wurzel); wurzel.empty_display_size = 0.01
    brett = bpy.data.objects.new('Board', None); samm.objects.link(brett); brett.parent = wurzel; brett.empty_display_size = 0.005
    # DXF (x, y, z) → Ohmwerk: X = 61,30 − y, Z = 1,27 − x (in Blender y = −Z = x − 1,27), Höhe: Sitz auf dem Träger bei 0
    brett.rotation_euler = (0, 0, math.pi / 2); brett.location = (PIN_Y1 * MM, -PIN_X['J1'] * MM, -ANKER_TIEFE * MM)
    _leiterplatte(M, brett, samm)
    _pads(M, brett, samm)
    _stiftleisten(M, brett, samm)
    _modul(M, brett, samm)
    lp = Netz('Loetflaechen'); kl = Netz('Kleinteile')
    _modul_pads(lp)
    _regler(M, brett, samm, lp)
    _qfn(kl, lp, U3['x'], U3['y'])
    for x, y in SOT23.values(): BK.sot23(kl, lp, x, y, einzeln=1)
    _rgb_led(M, brett, samm, lp)
    knoepfe = []
    for nm, (x, y) in TASTER.items(): _taster(M, brett, samm, lp, nm, x, y, knoepfe)
    for nm, x in USB.items(): _micro_usb(M, brett, samm, lp, nm, x)
    for art, x, y, achse, bez in CHIPS:
        l, b, h = CHIP_MASS[(art, bez[0])]
        BK.chip(kl, lp, x, y, l, b, h, achse=achse, koerper='keramik' if bez[0] == 'C' else 'chip_koerper', pad_ueber=(CHIP_PAD[art][0] + CHIP_PAD[art][1] - l) / 2 * 0.9, pad_quer=0.06)
    for art, x, y, achse in NC_PADS:   # nicht bestückt [SCH]: nur die verzinnten Pads
        ab, s = CHIP_PAD[art]
        for sg in (-1, 1):
            px, py = (x + sg * ab / 2, y) if achse == 'x' else (x, y + sg * ab / 2)
            lp.kuppe(px - s / 2, px + s / 2, py - s / 2, py + s / 2, 0.05, 'zinn', nx=5, ny=5)
    # D5: rote LED 0603 [SCH][DXF]
    x, y = LED_PWR['x'], LED_PWR['y']
    BK.chip(kl, lp, x, y, 1.6, 0.8, 0.55, achse='y', koerper='led_koerper', pad_ueber=0.4, pad_quer=0.06)
    kl.quader(x - 0.32, x + 0.32, y - 0.45, y + 0.45, Z_PAD + 0.5, Z_PAD + 0.62, 'linse_rot', r=0.04)
    # Dioden: D1, D7 Umriss 1,5 × 1,2 mit Ring; D2–D4, D8–D10 Umriss 0,8 × 0,7 [DXF], Höhen [GESCHÄTZT]
    for x, y in DIODEN_SOD:
        kl.quader(x - 0.75, x + 0.75, y - 0.6, y + 0.6, Z_PAD + 0.05, Z_PAD + 0.9, 'schwarz', r=0.05, seg=2, schraege=0.05)
        kl.quader(x - 0.62, x - 0.42, y - 0.6, y + 0.6, Z_PAD + 0.9, Z_PAD + 0.905, 'aufdruck', r=0.0)
        for sg in (-1, 1):
            kl.fluegel(x + sg * 0.7, x + sg * 1.45, y, 0.5, Z_PAD + 0.45, 'zinn', achse='x', dicke=0.12)
            a0, a1 = sorted((x + sg * 0.9, x + sg * 1.9)); lp.kuppe(a0, a1, y - 0.3, y + 0.3, 0.05, 'zinn', nx=6, ny=4)
    for x in DIODEN_KLEIN:
        y = 9.0
        kl.quader(x - 0.4, x + 0.4, y - 0.35, y + 0.35, Z_PAD + 0.02, Z_PAD + 0.55, 'schwarz', r=0.04, seg=1)
        for sg in (-1, 1):
            a0, a1 = sorted((y + sg * 0.42, y + sg * 0.9)); lp.kuppe(x - 0.2, x + 0.2, a0, a1, 0.05, 'zinn', nx=4, ny=4)
            kl.quader(x - 0.15, x + 0.15, *sorted((y + sg * 0.33, y + sg * 0.6)), Z_PAD, Z_PAD + 0.1, 'chip_ende', r=0.0)
    lp.objekt(M, brett, samm, winkel=70, gewichtet=False)
    kl.objekt(M, brett, samm, winkel=40)
    _aufdruck(M, brett, samm)
    # Anker: Sitz jedes Stifts auf dem Träger, Name wie im Katalog (J1-1 … J3-22)
    gr = _leer('Anker', brett, samm, (0, 0, 0), 0.002)
    for reihe, nr, x, y in pins(): _leer(f'{reihe}-{nr}', gr, samm, (x, y, ANKER_TIEFE))
    for nm, o in (('ANKER_MODUL', ((MODUL_X[0] + MODUL_X[1]) / 2, MODUL_Y[0] + SCHIRM_UNTEN + SCHIRM_L / 2, Z_PAD + MODUL_HOEHE)), ('ANKER_ANTENNE', ((MODUL_X[0] + MODUL_X[1]) / 2, MODUL_Y[1] - ANTENNE_L / 2, Z_PAD + MODUL_TRAEGER)),
                  ('ANKER_RGB', (RGB['x'], RGB['y'], Z_PAD + RGB_HOEHE)), ('ANKER_BOOT', (*TASTER['BOOT'], Z_OBEN + TASTER_HOEHE + KNOPF_HOEHE)), ('ANKER_RESET', (*TASTER['RESET'], Z_OBEN + TASTER_HOEHE + KNOPF_HOEHE)),
                  ('ANKER_USB_UART', (USB['UART'], USB_VORN, Z_OBEN + USB_HOEHE / 2)), ('ANKER_USB', (USB['USB'], USB_VORN, Z_OBEN + USB_HOEHE / 2)), ('ANKER_LED_PWR', (LED_PWR['x'], LED_PWR['y'], Z_PAD + 0.62))):
        _leer(nm, gr, samm, o)
    return wurzel, samm

def fuer_ohmwerk(): return baue()

# ESP32-S3-DevKitC-1 N16R8 mit zwei USB-C-Buchsen als Blender-Modell für Ohmwerk. Das Board ist ein Nachbau nach dem
# YD-ESP32-S3 von VCC-GND Studio (Händler diymore, „Dual Type-C“), nicht das Board von Espressif (dafür esp32_s3_devkitc1.py).
# Zwei Fassungen, Wahl `antenne` in baue() und fuer_ohmwerk():
#   'pcb'  Hauptvariante: Modul ESP32-S3-WROOM-1 mit PCB-Antenne, glattes Schirmblech ohne Aussparung und ohne Buchse [WROOM].
#          Aufdruck des Schirms nicht belegt (keine Aufnahme der Oberseite), darum ohne Aufdruck.            Katalogtyp esp32-s3-devkitc-1-n16r8
#   'ufl'  Fassung mit Anschluss für externe Antenne (U.FL), nach dem Produktbild des Händlers [Foto].       Katalogtyp esp32-s3-devkitc-1-n16r8-ufl
# Bauen: Blender -b --factory-startup -P modelle/blender/bauen.py -- n16r8      (schreibt bauteile/modelle/esp32-s3-devkitc-1-n16r8/2x-usb-c.glb)
#        Blender -b --factory-startup -P modelle/blender/bauen.py -- n16r8-ufl  (schreibt bauteile/modelle/esp32-s3-devkitc-1-n16r8-ufl/2x-usb-c-ufl.glb)
#
# Herkunft: Bauweise, Baukasten und Materialien wie esp32_s3_devkitc1.py (aus dem Modell der Modellsammlung). Lage und Art der Teile nur aus:
#   [Maßbild] Maßbild „YD-ESP32-S3 metrisch“ (VCC-GND Studio, github.com/vcc-gnd/YD-ESP32-S3, Datei ESP32-S3-Metric.pdf, Altium-Druck der
#             Leiterplatte ESP32-S3-M.PcbDoc). Bemaßung 27,94 × 57,15, Stiftreihen 25,40, Stift 1 und 22 je 1,91 vom
#             Rand, 63,39 mit Modul. Lage aller Lötflächen, Schlitze, Löcher und des Aufdrucks aus den Vektoren der Zeichnung gemessen. Maßstab je
#             Achse aus der Bemaßung: x aus 27,94 und 25,40, y aus 57,15 und 53,34 (die Zeichnung ist in y um 0,17 % gestreckt).
#   [SCH]     Schaltplan YD-ESP32-S3-COREBOARD V1.4 (VCC-GND Studio, 23.09.2022): ESP32-S3-WROOM-1, CH343P,
#             CJ6107A33GW, XL-5050RGBC-WS2812B an GPIO48 über Lötbrücke RGB, SS8050 (Q1, Q2), Dioden D1–D3, LED PWR rot, LEDs TX und RX,
#             zwei Buchsen TYPEC-304-BCP16: USB2 nativ (GPIO19/20, 5Vin), USB1 am CH343P.
#   [USB-C]   Datenblatt XUNPU TYPEC-304-BCP16 (Dongguan XunPu, Zeichnung Rev. A, LCSC C720629): Gehäuse 8,94 × 7,35, Höhe 3,26, Öffnung
#             8,34 × 2,56, Blech 0,30, Zunge 6,69 × 0,70, Öffnung 4,79 tief, Zungenspitze 4,45 vor dem Grund, Beine 0,80 und 1,10 breit,
#             2,60 und 6,75 hinter der Stirn, Kunststoffzapfen Ø 0,50 im Abstand 5,78, Lötbeine 0,30 hinter dem Gehäuse, 16 Kontakte.
#   [WROOM]   Datenblatt ESP32-S3-WROOM-1 v1.8, Abschnitt 10.1, Abb. 10-1 (S. 42): Modul 18 × 25,5 × 3,1, Träger 0,8, Schirmblech 15,8 × 17,6,
#             1,05 über der Unterkante, Antennenbereich 6. Die Abbildung zeigt das Schirmblech als Rechteck ohne Aussparung (Fassung 'pcb').
#   [Foto]    Produktbild des Händlers (diymore, 2er-Pack mit Antennen) und Foto der Unterseite eines Exemplars (nicht veröffentlicht):
#             schwarzer Lack, weißer Aufdruck, gelbe Stiftleisten, silberne Stifte, Buchsen „USB“ (links) und „COM“
#             (rechts), Wandler im quadratischen QFN-Gehäuse; nur Fassung 'ufl': Modul mit Antennenbuchse U.FL und Aufdruck „WIFI+BT MODEL“.
#   [Norm]    Bauformen SOT-223 (JEDEC TO-261AA), SOT-23 (JEDEC TO-236), Chipgrößen 0402, 0603, 1206 nach EIA, Stiftleiste 2,54.
#   [Abgel.]  aus einem der Belege abgelesen, nicht bemaßt. [GESCHÄTZT] nirgends belegt, Modellmaß; steht in docs/MODELLE.md unter „offen“.
#
# Rahmen: gebaut wird in Koordinaten der Platine (mm): x quer (0 an der Kante bei J1, 27,94 bei J3), y längs (0 an der USB-Kante, 57,15 an der
# Kante zum Modul), z = 0 an der Unterseite der Leiterplatte. Die Wurzel dreht um +90° um z und setzt so, dass in der .glb (y oben) der Rahmen
# von Ohmwerk gilt: Ursprung im Loch von J1-1 auf der Trägeroberfläche, +x zu J1-22, J3 bei z = −25,4, y oben. Anker J1-1 … J3-22 (Empties)
# sitzen dort, wo die Stifte in den Träger gehen (Unterseite des Kunststoffs der Stiftleiste). J3 heißt im Schaltplan J2; der Name folgt dem
# Katalogtyp esp32-s3-devkitc-1, damit beide Boards dieselben Pinnamen haben.
import bmesh, bpy, math, random
from mathutils import Vector
import baukasten as BK
from baukasten import MM, Netz, Druck, Z_OBEN, Z_PAD, Z_DRUCK, _bm, _kanten, _m, _noise_bump, _leer
from esp32_s3_devkitc1 import _lack_normalen   # feine Struktur des Lötstopplacks, dieselbe wie beim Board von Espressif

# ============================== Leiterplatte und Stifte ==============================
BRETT_X = (0.0, 27.94)           # [Maßbild] Bemaßung „27.94mm“
BRETT_Y = (0.0, 57.15)           # [Maßbild] Bemaßung „57.15mm“, USB-Kante bei y = 0
KANTE_FASE = 0.07                # [GESCHÄTZT] gebrochene Kante der Leiterplatte (die Zeichnung zeigt rechte Ecken)
PIN_X = {'J1': 1.27, 'J3': 26.67}   # [Maßbild] Bemaßung „25.40mm“ zwischen den Reihen, mittig: (27,94 − 25,40) / 2 = 1,27 vom Rand
PIN_Y1 = 55.245                  # [Maßbild] Bemaßung „1.91mm“ und „53.34mm“: Stift 1 (57,15 − 53,34) / 2 = 1,905 unter der Kante
RASTER = 2.54                    # [Maßbild] 53,34 / 21
PINS = 22                        # [Maßbild] 22 Lötaugen je Reihe; [SCH] Stecker J1 und J2 „Header 22“
PAD_D = 1.5                      # [Maßbild] Lötauge Ø 1,50; Stift 1 beider Reihen quadratisch 1,50
LOCH_D = 1.0                     # [GESCHÄTZT] Bohrung, in der Zeichnung nicht enthalten
STIFTLEISTE_HOEHE = 2.5          # [Norm] Kunststoff 2,5 × 2,5 je Stift; die Leiste sitzt auf dem Träger
STIFT_KANTE = 0.64               # [Norm]
STIFT_UNTER_KUNSTSTOFF = 6.0     # [GESCHÄTZT] wie esp32_s3_devkitc1.py; Ohmwerk kappt 3 mm unter dem Träger
STIFT_UEBER_PAD = 0.7            # [GESCHÄTZT] Stummel in der Lötstelle
LOETSTELLE_HOEHE = 0.82          # [GESCHÄTZT]
STIFT_UNTEN = STIFTLEISTE_HOEHE + STIFT_UNTER_KUNSTSTOFF
LACK_KACHEL = 4.0                # mm je Kachel der feinen Lackstruktur (Normalenbild 256 × 256, wiederholt)

# ============================== Modul (ESP32-S3-WROOM-1 laut [SCH], Form nach [Foto]) ==============================
MODUL_X = (4.97, 22.97)          # [WROOM] 18,0 breit; Mitte 13,97 zwischen den Lötflächen x 5,184 und 22,756 [Maßbild]
MODUL_Y = (37.89, 63.39)         # [Maßbild] Bemaßung „63.39mm“ bis zur Antennenkante; unten 63,39 − 25,5 [WROOM]
MODUL_TRAEGER = 0.8              # [WROOM]
MODUL_HOEHE = 3.1                # [WROOM]
SCHIRM_B, SCHIRM_L = 15.8, 17.6  # [WROOM]
SCHIRM_UNTEN = 1.05              # [WROOM]; seitlich mittig [GESCHÄTZT]
ANTENNE_L = 6.0                  # [WROOM]
MODUL_KERBE = 0.275              # [WROOM] Halblöcher Ø 0,55 an der Kante
MODUL_SEITE_Y = [39.459 + k * 1.27 for k in range(14)]   # [Maßbild] 14 Lötflächen 1,8 × 0,9 je Seite bei x 5,184 und 22,756
MODUL_UNTEN_X = [6.985 + k * 1.27 for k in range(12)]    # [Maßbild] 12 Lötflächen 0,9 × 1,8 bei y 37,861
MODUL_PAD_SEITE_X, MODUL_PAD_UNTEN_Y, MODUL_PAD = (5.184, 22.756), 37.861, (1.8, 0.9)   # [Maßbild]
ANTENNEN = ('pcb', 'ufl')        # Wahl der Fassung (Kopfzeilen): PCB-Antenne [WROOM] oder Anschluss für externe Antenne [Foto]
UFL = dict(x=20.6, y=54.9)       # nur 'ufl': [Abgel.] Antennenbuchse U.FL in der ausgesparten Ecke des Schirms oben rechts, laut [Foto]
UFL_KANTE, UFL_HOEHE, UFL_D = 2.6, 1.25, 2.0   # [GESCHÄTZT] übliche U.FL-Buchse; Durchmesser des Rings
SCHIRM_AUSSPARUNG = (3.6, 3.3)   # [GESCHÄTZT] Breite und Höhe der Aussparung im Schirm für die Buchse, nach [Foto]
# Aufdruck des Schirms je Fassung: nur, was belegt ist. 'ufl': [Foto] (ohne Zeichen und Logos), Lage [Abgel.]. 'pcb': nicht belegt, Schirm ohne Aufdruck
MODUL_TEXT = {'pcb': [], 'ufl': [('WIFI+BT MODEL', 49.5, 1.0), ('ISM 2.4G 802.11 b/g/n', 44.2, 0.8)]}

# ============================== USB-C: zwei TYPEC-304-BCP16 [SCH][USB-C], Lage [Maßbild] ==============================
USB_MITTE = {'USB': 8.001, 'COM': 19.939}   # [Maßbild] Mitte der Schlitze x 3,681/12,321 bzw. 15,619/24,259 und der Löcher; [SCH] USB2 nativ, USB1 am CH343P
USB_B, USB_H = 8.94, 3.16        # [USB-C] außen: Öffnung 8,34 × 2,56 plus zweimal das Blech 0,30
USB_INNEN = (8.34, 2.56)         # [USB-C] Öffnung „8.34 +0.06 −0.02“ × „2.56 ± 0.04“
USB_BLECH = 0.30                 # [USB-C] „SHELL: SUS, T=0.30mm“
USB_L = 7.35                     # [USB-C] Länge des Gehäuses
USB_ABSTAND = 0.10               # [USB-C] Höhe 3,26 über der Leiterplatte − 3,16: Mantel steht 0,10 über dem Lack
USB_BEIN = {'vorn': (2.60, 0.80, 2.5325), 'hinten': (6.75, 1.10, 6.713)}   # [USB-C] Mitte hinter der Stirn, Breite; [Maßbild] Mitte des Schlitzes in y
USB_STIRN = -0.05                # gerechnet: Schlitz − Abstand zur Stirn: 2,5325 − 2,60 = −0,068 und 6,713 − 6,75 = −0,037, Mittel −0,05 (0,05 über der Kante)
USB_BEIN_X = 4.32                # [Maßbild] Schlitze 8,64 auseinander; [USB-C] „8.64“
USB_BEIN_UNTEN = 1.01            # [GESCHÄTZT] so tief reichen die Beine unter den Lack; in [USB-C] nicht bemaßt, Datenblatt HRO TYPE-C-31-M-12 (gleiche Bauform) „4−1.01“
USB_TIEFE = 4.79                 # [USB-C] Schnitt A-A: Grund der Öffnung hinter der Stirn
USB_ZUNGE = (6.69, 0.70, 4.45)   # [USB-C] Breite, Dicke (Schnitt B-B „0.70 ± 0.05“), Länge ab dem Grund (Schnitt A-A „4.45 ± 0.10“)
USB_ZUNGE_FASE = 0.25            # [Abgel.] Schnitt A-A: Fase an den Ecken der Spitze
USB_RAST = (1.51, 3.12, 6.27)    # [Abgel.] Schnitt A-A: schmaler Bereich der Zunge (Rastung) von 1,51 bis 3,12 hinter der Stirn, Breite 6,27
USB_KONTAKTE = (1, 4, 5, 6, 7, 8, 9, 12)   # [USB-C] Belegungstabelle: A1, A4–A9, A12 (A2, A3, A10, A11 frei), ebenso B
USB_KONTAKT_B = 0.25             # [GESCHÄTZT] Breite der Kontaktflächen auf der Zunge, Raster 0,50 [USB-C]
USB_SCHWANZ = 0.30               # [USB-C] Draufsicht „0.30“: Lötbeine stehen hinter dem Gehäuse vor
USB_SCHWANZ_B = 0.20             # [GESCHÄTZT] Breite eines Lötbeins (Kontaktblech „T=0.20mm“ [USB-C])
USB_ZAPFEN = (0.50, 2.89, 6.25)  # [USB-C] Zapfen Ø 0,50 im Abstand 5,78, 0,50 vor den hinteren Beinen (6,75 − 0,50); [Maßbild] Löcher Ø 0,70 bei y 6,182
USB_FEDER = (1.06, 2.70, 1.26, 0.70)   # [Abgel.] Draufsicht [USB-C]: Ausschnitte der Rastfedern hinten im Deckel (x 1,06–2,70 von der Mitte, 1,26 tief), Feder 0,70 breit
USB_FENSTER = (1.22, 2.46, 2.06, 2.56) # [Abgel.] Draufsicht [USB-C]: Fenster im Deckel (x 1,22–2,46 von der Mitte, 2,06–2,56 vor dem Ende)
# Lötflächen der Buchse [Maßbild]: (x von der Mitte, Breite), y 6,902 … 8,353
USB_PADS = [(-3.225, 0.6), (-2.45, 0.6), (-1.75, 0.3), (-1.26, 0.3), (-0.75, 0.3), (-0.25, 0.3), (0.25, 0.3), (0.75, 0.3), (1.25, 0.3), (1.75, 0.3), (2.45, 0.6), (3.22, 0.6)]
USB_PAD_Y = (6.902, 8.353)
USB_LOCH = (2.98, 6.182, 0.70)   # [Maßbild] Löcher für die Zapfen: x ± 2,98 von der Mitte, y 6,182, Ø 0,70
USB_SCHLITZ_PAD = {'vorn': (2.232, 2.833), 'hinten': (6.163, 7.263)}   # [Maßbild] Strich der Schlitz-Lötfläche (Breite 1,0, runde Enden)
USB_BOHRUNG = {'vorn': 1.2, 'hinten': 1.7}   # [USB-C] empfohlene Bohrung 0,60 × 1,40 bzw. 0,60 × 1,70; vorn hier 1,2, weil die Lötfläche im Maßbild nur 1,6 lang ist

# ============================== Bauteile: Lage [Maßbild], Art [SCH], Größe [Norm] oder [GESCHÄTZT] ==============================
U3 = dict(pins_x=5.996, pins_y=(30.864, 28.564, 26.264), lasche_x=12.746, mitte=(9.371, 28.564))   # CJ6107A33GW in SOT-223 [SCH]
U3_KOERPER = (3.5, 6.5, 1.6)     # [Norm] SOT-223
TASTER = {'RST': (19.127, 33.475), 'BOOT': (19.127, 28.222)}   # [Maßbild] Lötflächen 1,15 × 1,7 bei x ± 2,175
TASTER_PAD = (2.175, 1.15, 1.7)  # [Maßbild]
TASTER_KOERPER = (3.6, 2.6)      # [GESCHÄTZT] innerhalb des Rahmens 4,0 × 3,0 im Aufdruck [Maßbild]
TASTER_HOEHE, KNOPF_D, KNOPF_HOEHE, TASTER_HUB = 1.4, 1.9, 0.45, 0.25   # Höhen [GESCHÄTZT]; Knopf im Kreis Ø 2,0 des Aufdrucks [Maßbild]
RGB = dict(x=8.819, y=18.377)    # XL-5050RGBC-WS2812B [SCH]; Lötflächen 1,5 × 1,0 bei x ± 2,5, y ± 1,5 [Maßbild]
RGB_KANTE, RGB_HOEHE = 5.0, 1.6  # Kante: Rahmen 5,0 × 5,0 im Aufdruck [Maßbild]; Höhe [GESCHÄTZT]
RGB_LINSE_D = 3.0                # [Maßbild] Kreis Ø 3,0 im Aufdruck
LEDS = {'PWR': 17.147, 'TX': 19.764, 'RX': 22.382}   # [Maßbild] 0603-Lötflächen 0,889 × 1,016 bei y 20,126 ± 0,76; Namen aus den Pad-Texten der Zeichnung
LED_Y = 20.126
DIODEN = [6.303, 8.915, 11.528]  # D3, D2, D1 [Maßbild]: Lötflächen 1,5 × 1,3 bei y 12,777 ± 1,4225; Kathode zu +y (Diodenzeichen im Aufdruck)
DIODE_Y = 12.777
DIODE_KOERPER = (1.6, 2.7, 1.05) # [GESCHÄTZT] flache Bauform SOD-123F passend zu den Lötflächen
U2 = dict(x=20.581, y=13.185)    # CH343P [SCH] im Gehäuse QFN16 [Foto: quadratisch]; Mitte der Lötflächen von U2 im [Maßbild] (dort ESSOP-10, ältere Fassung);
                                 # die Modellsammlung las aus Produktbildern (21,17 | 14,28) ab [Abgel.], also 0,6 bzw. 1,1 daneben
U2_KANTE, U2_HOEHE = 3.0, 0.75   # [GESCHÄTZT] QFN16 3 × 3
SOT23 = {'Q1': (17.174, 23.881), 'Q2': (21.51, 23.881)}   # SS8050 [SCH]; Lötflächen 0,9 × 0,95, einzeln bei +1,175, Paar ± 0,95 bei −1,175 [Maßbild]
# Chipbauteile (Art, x, y, Achse, Name) [Maßbild]; 0402-Lötflächen 0,54 × 0,565 im Abstand 0,865, 1206: 1,8 × 1,8 im Abstand 2,794
CHIPS = [('0402', 4.637, 33.785, 'y', 'C5'), ('0402', 5.648, 33.785, 'y', 'C6'), ('0402', 15.078, 33.475, 'y', 'C9'), ('0402', 15.078, 28.222, 'y', 'C8'),
         ('0402', 12.976, 23.881, 'y', 'R8'), ('0402', 14.008, 23.881, 'y', 'C7'), ('0402', 15.041, 23.881, 'y', 'R5'), ('0402', 19.396, 23.881, 'y', 'R7'),
         ('0402', 15.850, 20.142, 'y', 'R6'), ('0402', 18.453, 20.142, 'y', 'R1'), ('0402', 21.057, 20.142, 'y', 'R4'),
         ('0402', 19.181, 17.575, 'x', 'C1'), ('0402', 22.053, 17.575, 'x', 'C2'),
         ('0402', 13.491, 12.776, 'y', 'R9'), ('0402', 14.550, 12.776, 'y', 'R10'), ('0402', 15.893, 12.776, 'y', 'R2'), ('0402', 16.926, 12.776, 'y', 'R3'),
         ('1206', 9.562, 33.838, 'x', 'C3'), ('1206', 9.562, 23.370, 'x', 'C4')]
CHIP_MASS = {('0402', 'R'): (1.0, 0.5, 0.35), ('0402', 'C'): (1.0, 0.5, 0.5), ('1206', 'C'): (3.2, 1.6, 1.6)}   # [Norm] EIA; Höhen typisch [GESCHÄTZT]
CHIP_PAD = {'0402': (0.865, 0.54, 0.565), '1206': (2.794, 1.8, 1.8)}   # [Maßbild] Abstand, Länge, Breite der Lötflächen
BRUECKEN = {'RGB': (13.447, 18.3765), 'IN-OUT': (4.245, 12.776)}   # [Maßbild] Lötbrücken mit Pfeilform; offen [GESCHÄTZT: Zustand nicht gesehen]

# ============================== Aufdruck [Maßbild]: Schrift Inter statt der Plotschrift, Lage, Höhe und Länge wie in der Zeichnung ==============================
# Stiftnamen: (Text, Mitte quer, Mitte längs, Länge), links lesend von oben nach unten (Fuß zum Stift), rechts von unten nach oben; Versalhöhe 1,17
NAMEN_J1 = [('3V3', 2.805, 55.28, 1.96), ('3V3', 2.805, 52.815, 1.95), ('RST', 2.805, 50.12, 1.90), ('4', 2.805, 47.63, 0.64), ('5', 2.805, 44.95, 0.56),
            ('6', 2.805, 42.425, 0.59), ('7', 2.805, 39.885, 0.59), ('15', 2.805, 37.41, 0.96), ('16', 2.805, 34.895, 0.97), ('17', 2.805, 32.32, 0.94),
            ('18', 2.805, 29.765, 0.97), ('8', 2.805, 27.29, 0.58), ('3', 2.805, 24.56, 0.56), ('46', 2.805, 22.17, 1.32), ('9', 2.805, 19.5, 0.56),
            ('10', 2.805, 17.215, 0.97), ('11', 2.805, 14.56, 0.58), ('12', 2.805, 11.97, 0.94), ('13', 2.805, 9.42, 0.96), ('5Vin', 2.73, 4.415, 2.19),
            ('GND', 2.625, 1.495, 2.03)]
NAMEN_J3 = [('GND', 25.085, 55.265, 2.03), ('TX', 25.085, 52.66, 1.24), ('RX', 25.085, 50.15, 1.30), ('1', 25.085, 47.635, 0.23), ('2', 25.085, 45.03, 0.56),
            ('42', 25.085, 42.365, 1.27), ('41', 25.085, 39.82, 0.96), ('40', 25.085, 37.295, 1.29), ('39', 25.085, 34.815, 1.27), ('38', 25.085, 32.225, 1.27),
            ('37', 25.085, 29.725, 1.25), ('36', 25.085, 27.225, 1.27), ('35', 25.085, 24.705, 1.27), ('0', 25.085, 22.09, 0.56), ('45', 25.085, 19.59, 1.30),
            ('48', 25.085, 17.0, 1.30), ('47', 25.085, 14.495, 1.27), ('21', 25.085, 11.855, 0.91), ('20', 25.085, 9.455, 1.25), ('GND', 25.26, 4.39, 2.04),
            ('GND', 25.285, 1.645, 2.03)]
NAMEN_QUER = [('14', 2.595, 7.055, 0.99), ('19', 25.32, 6.905, 0.94)]   # an J1-20 und J3-20 waagrecht, neben den Buchsen
TEXTE = [('RST', 22.615, 33.51, 1.17, (0, -1)), ('BOOT', 22.555, 28.085, 1.09, (0, -1)), ('RGB', 13.40, 20.565, 1.17, (1, 0)), ('IN-OUT', 4.28, 15.855, 1.02, (0, 1))]
SCHRIFT_HOEHE = 1.17             # [Maßbild] Versalhöhe der Stiftnamen (Glyphen 1,17 breit)

def pin_y(nr): return PIN_Y1 - (nr - 1) * RASTER
def pins():
    for reihe in ('J1', 'J3'):
        for nr in range(1, PINS + 1): yield reihe, nr, PIN_X[reihe], pin_y(nr)

# ============================== Materialien ==============================
def _materialien():
    M = {}
    for sch, name, farbe in (('oben', 'N16R8_Lack_Oben', '#111214'), ('unten', 'N16R8_Lack_Unten', '#111214'), ('modul', 'N16R8_Modul_Traeger', '#0f1012')):
        m = bpy.data.materials.get(name)
        if not m:   # schwarzer Lack laut [Foto]; Farbwert Modellmaß
            m, nt, p = BK.material(name); BK.setze(p, farbe=BK.rgb(farbe), rau=0.34, coat=0.25, coat_rau=0.14, spec=0.3)
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = _lack_normalen(); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 0.35
            nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
        M['lack_' + sch] = m
    M['fr4'], _ = _m('N16R8_FR4_Kante', farbe=BK.rgb('#2e2b25'), rau=0.7)   # Kante zwischen schwarzem Lack: dunkel
    M['zinn'], nt = _m('N16R8_Zinn', farbe=BK.rgb('#d6d6d3'), metall=1.0, rau=0.24)
    if nt: _noise_bump(M['zinn'], nt, skala=5200.0, staerke=0.35, abstand=0.00004, rau=(0.16, 0.34))
    M['stift'], _ = _m('N16R8_Stift', farbe=BK.rgb('#d9dadb'), metall=1.0, rau=0.26)   # silbern laut [Foto]
    M['gelb'], nt = _m('N16R8_Stiftleiste_Gelb', farbe=BK.rgb('#e2b400'), rau=0.4, spec=0.45)   # gelb laut [Foto]
    if nt: _noise_bump(M['gelb'], nt, skala=7000.0, staerke=0.1, abstand=0.00001)
    M['schirm'], nt = _m('N16R8_Schirmblech', farbe=BK.rgb('#c2c1bc'), metall=1.0, rau=0.34)
    if nt: _noise_bump(M['schirm'], nt, skala=26000.0, staerke=0.015, abstand=0.000005, rau=(0.31, 0.37))
    M['stahl'], nt = _m('N16R8_USB_Mantel', farbe=BK.rgb('#d3d4d6'), metall=1.0, rau=0.2)
    if nt: _noise_bump(M['stahl'], nt, skala=30000.0, staerke=0.012, abstand=0.000005, rau=(0.17, 0.24))
    M['stahl_innen'], _ = _m('N16R8_USB_Innen', farbe=BK.rgb('#2a2a2c'), metall=1.0, rau=0.4)
    M['gold'], _ = _m('N16R8_Gold', farbe=BK.rgb('#e9d59c'), metall=1.0, rau=0.27)
    M['gold_pad'], _ = _m('N16R8_Loetkante', farbe=BK.rgb('#c7b28a'), metall=1.0, rau=0.32)
    M['kupfer'], _ = _m('N16R8_Antenne', farbe=BK.rgb('#1b1b1d'), rau=0.42, spec=0.4)   # Kupfer unter Lack: nur als Relief zu sehen
    M['schwarz'], nt = _m('N16R8_Kunststoff_Schwarz', farbe=BK.rgb('#121214'), rau=0.48, spec=0.45)
    if nt: _noise_bump(M['schwarz'], nt, skala=7000.0, staerke=0.12, abstand=0.00001)
    M['zunge'], _ = _m('N16R8_USB_Zunge', farbe=BK.rgb('#0c0c0e'), rau=0.36, spec=0.5)
    M['knopf'], _ = _m('N16R8_Knopf', farbe=BK.rgb('#0d0d0f'), rau=0.33, spec=0.5)
    M['taster_blech'], _ = _m('N16R8_Taster_Blech', farbe=BK.rgb('#9a9a96'), metall=1.0, rau=0.38)
    M['modul_kante'], _ = _m('N16R8_Modul_Kante', farbe=BK.rgb('#16161a'), rau=0.55)
    M['keramik'], _ = _m('N16R8_Keramik', farbe=BK.rgb('#9b7a55'), rau=0.48, spec=0.45)   # hellbraune Kondensatoren laut [Foto]
    M['chip_koerper'], _ = _m('N16R8_Widerstand', farbe=BK.rgb('#17171a'), rau=0.42)
    M['chip_ende'], _ = _m('N16R8_Bauteil_Enden', farbe=BK.rgb('#cdcdc8'), metall=1.0, rau=0.3)
    M['weiss'], _ = _m('N16R8_LED_Gehaeuse', farbe=BK.rgb('#efede6'), rau=0.4, spec=0.5)
    M['linse_rgb'], _ = _m('N16R8_LED_RGB_Linse', farbe=BK.rgb('#ddd6d6'), rau=0.2, coat=0.7, coat_rau=0.1)
    M['led_koerper'], _ = _m('N16R8_LED_Koerper', farbe=BK.rgb('#e9e6d8'), rau=0.4)
    M['linse_klar'], _ = _m('N16R8_LED_Klar', farbe=BK.rgb('#efe9cf'), rau=0.2, coat=0.6, coat_rau=0.1)
    M['linse_rot'], _ = _m('N16R8_LED_Rot', farbe=BK.rgb('#b0261c'), rau=0.25, coat=0.6, coat_rau=0.1)
    M['aufdruck'], _ = _m('N16R8_Aufdruck', farbe=BK.rgb('#e8e8e0'), rau=0.72, spec=0.3)
    M['gravur'], _ = _m('N16R8_Gravur', farbe=BK.rgb('#6d6d6a'), metall=0.6, rau=0.55)
    M['halbleiter'], _ = _m('N16R8_Kristall', farbe=BK.rgb('#3a3a3a'), rau=0.3)
    return M

# ============================== Leiterplatte ==============================
def _stadion_pts(cx, cy, l, b, n=8, quer=False):
    """Langloch (Stadion) der Länge l und Breite b um (cx, cy), längs y (quer=False) oder längs x. n Punkte je Halbkreis, Umlauf gegen den Uhrzeigersinn."""
    r = b / 2; a = l / 2 - r; pts = []
    for i in range(n + 1):
        t = math.pi * i / n
        pts.append((cx + r * math.cos(t), cy + a + r * math.sin(t)) if not quer else (cx + a + r * math.cos(t - math.pi / 2), cy + r * math.sin(t - math.pi / 2)))
    for i in range(n + 1):
        t = math.pi + math.pi * i / n
        pts.append((cx + r * math.cos(t), cy - a + r * math.sin(t)) if not quer else (cx - a + r * math.cos(t - math.pi / 2), cy + r * math.sin(t - math.pi / 2)))
    return pts

def _leiterplatte(M, wurzel, samm):
    """Kontur mit Bohrungen für Stifte, Schlitze und Zapfen der Buchsen als Kurve, damit das Dreiecksnetz sauber bleibt (wie in der Modellsammlung)."""
    cu = bpy.data.curves.new('tmp', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = BK.PLATINE_DICKE / 2; cu.resolution_u = 1
    def spline(pts):
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, (x, y) in zip(sp.points, pts): p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    x0, x1 = BRETT_X; y0, y1 = BRETT_Y
    spline([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]); r = LOCH_D / 2
    for _, _, x, y in pins(): spline([(x + r * math.cos(2 * math.pi * j / 20), y + r * math.sin(2 * math.pi * j / 20)) for j in range(20)])
    for cx in USB_MITTE.values():
        for wo, (_, _, ym) in USB_BEIN.items():
            for sx in (-1, 1): spline(_stadion_pts(cx + sx * USB_BEIN_X, ym, USB_BOHRUNG[wo], 0.6, n=6))   # Bohrung 0,60 breit [USB-C]
        for sx in (-1, 1):
            hx, hy, hd = cx + sx * USB_LOCH[0], USB_LOCH[1], USB_LOCH[2]
            spline([(hx + hd / 2 * math.cos(2 * math.pi * j / 16), hy + hd / 2 * math.sin(2 * math.pi * j / 16)) for j in range(16)])
    ob = bpy.data.objects.new('tmp', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.ops.translate(bm, verts=list(bm.verts), vec=(0, 0, BK.PLATINE_DICKE / 2))
    aussen = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(50) and all(min(abs(v.co.x - x0), abs(v.co.x - x1), abs(v.co.y - y0), abs(v.co.y - y1)) < 1e-4 for v in e.verts)]
    bmesh.ops.bevel(bm, geom=aussen, offset=KANTE_FASE, offset_type='OFFSET', segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    bm.normal_update(); bm.verts.index_update()
    n = Netz('Leiterplatte'); n.v = [tuple(v.co) for v in bm.verts]; n.f = [[v.index for v in f.verts] for f in bm.faces]
    n.m = [n._i('lack_oben') if f.normal.z > 0.95 else (n._i('lack_unten') if f.normal.z < -0.95 else n._i('fr4')) for f in bm.faces]
    bm.free(); bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    o = n.objekt(M, wurzel, samm, uv=lambda x, y: (x / LACK_KACHEL, y / LACK_KACHEL), winkel=30, gewichtet=False)
    for p_ in o.data.polygons: p_.use_smooth = abs(p_.normal.z) <= 0.95
    return o

def _pads(M, wurzel, samm):
    """Durchkontaktierte Lötaugen: oben und unten Ring (rund Ø 1,5, Stift 1 quadratisch), im Loch die Hülse."""
    n = Netz('Pads'); ri = LOCH_D / 2; d = BK.PAD_DICKE; seg = 32; ra = PAD_D / 2
    for reihe, nr, cx, cy in pins():
        v, f = [], []
        for j in range(seg):
            ph = 2 * math.pi * j / seg; c, si = math.cos(ph), math.sin(ph)
            q = ra / max(abs(c), abs(si)) * 0.985 if nr == 1 else ra   # quadratisch an Stift 1 [Maßbild]
            ax, ay = q * c, q * si; kr = 0.97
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
                     -STIFTLEISTE_HOEHE, -0.005, 'gelb', r=0.05, seg=1, winkel=60)
            a = STIFT_KANTE / 2; zo = Z_PAD + STIFT_UEBER_PAD * rnd.uniform(0.85, 1.1); zu = -STIFT_UNTEN; sp = 0.45
            lage = [(zu, a * 0.42), (zu + sp, a), (zo - 0.12, a), (zo, a * 0.78)]; v = []; f = []
            for z, q in lage: v += [(cx - q, cy - q, z), (cx + q, cy - q, z), (cx + q, cy + q, z), (cx - q, cy + q, z)]
            for i in range(len(lage) - 1):
                for j in range(4): f.append((i * 4 + j, i * 4 + (j + 1) % 4, (i + 1) * 4 + (j + 1) % 4, (i + 1) * 4 + j))
            f.append((3, 2, 1, 0)); f.append(tuple(12 + j for j in range(4)))
            bm = _bm(v, f); _kanten(bm, 0.035, 1, 60); n.dazu(bm, 'stift')
        ob.append(n.objekt(M, wurzel, samm, winkel=30))
    # Lötstellen oben: glänzende Kegel um die Stummel, jede etwas anders (wie in der Modellsammlung)
    n = Netz('Loetstellen'); rnd = random.Random(44); ra, rs = PAD_D / 2 * 0.96, STIFT_KANTE / 2 * 1.12
    for _, _, cx, cy in pins():
        hh = LOETSTELLE_HOEHE * rnd.uniform(0.84, 1.1); ph0 = rnd.uniform(0, 6.28); am = rnd.uniform(0.015, 0.06); prof = []
        for i in range(13):
            t = i / 12; r = rs + (ra - rs) * (1 - t) ** 1.25 * (1 - 0.18 * math.sin(math.pi * t)); prof.append((r, Z_PAD - 0.01 + hh * (1 - (1 - t) ** 1.55)))
        for q, dz in ((0.82, 0.05), (0.5, 0.09), (0.02, 0.1)): prof.append((rs * q, Z_PAD + hh + dz))
        n.dreh(cx, cy, prof, 'zinn', seg=24, welle=lambda i, ph, ph0=ph0, am=am: am * math.sin(2 * ph + ph0) * (1 - i / 16) + am * 0.3 * math.sin(3 * ph - ph0))
    ob.append(n.objekt(M, wurzel, samm, winkel=70, gewichtet=False))
    return ob

# ============================== Modul ==============================
def _modul(M, wurzel, samm, lp, antenne):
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
    for z_ in (0.9, -0.9):
        fl = [fa for fa in bm.faces if fa.normal.z * z_ > 0.81]
        if fl: bmesh.ops.triangulate(bm, faces=fl)
    tr.dazu(bm, 'modul_kante', wahl=lambda fa: 'lack_modul' if abs(fa.normal.z) > 0.9 else 'modul_kante')
    ob = tr.objekt(M, wurzel, samm, uv=lambda x, y: (x / LACK_KACHEL, y / LACK_KACHEL), winkel=30, gewichtet=False)
    for p_ in ob.data.polygons: p_.use_smooth = abs(p_.normal.z) <= 0.9
    # Schirmblech [WROOM]: 'pcb' Rechteck mit gerundeten Ecken wie esp32_s3_devkitc1.py, 'ufl' mit Aussparung oben rechts für die Antennenbuchse [Foto]
    n = Netz('Modul_Schirmblech'); sb = SCHIRM_B / 2; e = 0.28; s0 = yu + SCHIRM_UNTEN; s1 = s0 + SCHIRM_L; aw, ah = SCHIRM_AUSSPARUNG
    xl, xr = xm - sb, xm + sb
    def ecke(cx, cy, a0, n_=7): return [(cx + e * math.cos(math.radians(a0 + i * 90 / (n_ - 1))), cy + e * math.sin(math.radians(a0 + i * 90 / (n_ - 1)))) for i in range(n_)]
    if antenne == 'ufl':
        umr = ecke(xr - e, s0 + e, 270) + [(xr, s1 - ah - 0.15), (xr - 0.15, s1 - ah)] + [(xr - aw + 0.15, s1 - ah), (xr - aw, s1 - ah + 0.15)] + \
              [(xr - aw, s1 - 0.15), (xr - aw - 0.15, s1)] + ecke(xl + e, s1 - e, 90) + ecke(xl + e, s0 + e, 180)
    else:
        umr = ecke(xr - e, s1 - e, 0) + ecke(xl + e, s1 - e, 90) + ecke(xl + e, s0 + e, 180) + ecke(xr - e, s0 + e, 270)
    n.prisma(umr, zt - 0.02, z0 + MODUL_HOEHE, 'schirm', r=0.13, seg=4, winkel=60)
    n.objekt(M, ob, samm, winkel=30)
    # Antenne: Kupfer unter dem Lack als flaches Relief [WROOM]; Verlauf der Bahn [GESCHÄTZT]
    an = Netz('Modul_Antenne'); za = zt + 0.012; w = 0.55; ya, yb = yo - ANTENNE_L + 0.9, yo - 0.7
    bahn = [(xa + 1.0, ya), (xa + 1.0, yb)]; x = xa + 1.0
    for i in range(6):
        x += 2.0; y_ = yb if i % 2 else ya + 1.6; bahn += [(x, bahn[-1][1]), (x, y_)]
    bahn += [(xb - 1.0, bahn[-1][1]), (xb - 1.0, yb)]
    for (x0_, y0_), (x1_, y1_) in zip(bahn, bahn[1:]):
        an.quader(min(x0_, x1_) - w / 2, max(x0_, x1_) + w / 2, min(y0_, y1_) - w / 2, max(y0_, y1_) + w / 2, zt - 0.01, za, 'kupfer', r=0.0)
    an.objekt(M, ob, samm, winkel=50, gewichtet=False)
    # Aufdruck des Schirms nur, wo belegt (MODUL_TEXT): 'ufl' wie auf dem [Foto], nur Text, keine Zeichen, keine Logos; 'pcb' ohne Aufdruck
    if MODUL_TEXT[antenne]:
        d = Druck('Modul_Gravur', z0 + MODUL_HOEHE + 0.004, 'gravur')
        for t, y, h in MODUL_TEXT[antenne]: d.text(t, xm, y, h, anker='mitte', grundlinie=False, fett=0.02)
        d.objekt(M, ob, samm, winkel=89, gewichtet=False)
    if antenne == 'ufl': _ufl(M, ob, samm, zt)
    _loetkanten(M, ob, samm, lp)
    return ob

def _ufl(M, ob, samm, zt):
    # Antennenbuchse U.FL [Foto]: Sockel, Ring und Mittelstift [GESCHÄTZT]
    u = Netz('Modul_UFL'); ux, uy = UFL['x'], UFL['y']; a = UFL_KANTE / 2
    u.quader(ux - a, ux + a, uy - a, uy + a, zt - 0.01, zt + 0.35, 'schwarz', r=0.06, seg=1)
    u.dreh(ux, uy, [(UFL_D / 2, zt + 0.3), (UFL_D / 2, zt + UFL_HOEHE - 0.12), (UFL_D / 2 - 0.08, zt + UFL_HOEHE), (UFL_D / 2 - 0.2, zt + UFL_HOEHE), (UFL_D / 2 - 0.2, zt + 0.5)], 'gold', seg=40)
    u.dreh(ux, uy, [(0.22, zt + 0.5), (0.22, zt + UFL_HOEHE - 0.25), (0.12, zt + UFL_HOEHE - 0.18), (0.01, zt + UFL_HOEHE - 0.18)], 'gold', seg=20)
    u.dreh(ux, uy, [(UFL_D / 2 - 0.2, zt + 0.49), (0.22, zt + 0.49)], 'weiss', seg=40)
    for sx in (-1, 1): u.quader(ux + sx * a - 0.2, ux + sx * a + 0.2, uy - 0.5, uy + 0.5, zt - 0.01, zt + 0.12, 'gold', r=0.02)
    u.objekt(M, ob, samm, winkel=40)
    kt = Netz('Modul_Kleinteile')   # zwei kleine Teile neben der Buchse [Foto], Größe 0201 [GESCHÄTZT]; gebaut auf der Leiterplatte, dann auf den Träger gehoben
    for dx in (-2.6, -1.9): BK.chip(kt, kt, ux + dx, uy + 0.7, 0.6, 0.3, 0.25, achse='y', pad_ueber=0.1, pad_quer=0.03)
    ok = kt.objekt(M, ob, samm, winkel=40); ok.location.z = (zt - Z_OBEN) * MM

def _loetkanten(M, ob, samm, lp):
    # Lötkanten: Gold in den Kerben, Lötzinn zum Pad der Leiterplatte
    z0 = Z_PAD; xa, xb = MODUL_X; yu = MODUL_Y[0]; zt = z0 + MODUL_TRAEGER; rk = MODUL_KERBE; ys, xs = MODUL_SEITE_Y, MODUL_UNTEN_X
    lk = Netz('Modul_Loetkanten')
    for sx, xr_ in ((-1, xa), (1, xb)):
        for y in ys:
            arc = [(xr_ - sx * (rk + 0.02) * math.sin(math.pi * i / 8), y + (rk + 0.02) * math.cos(math.pi * i / 8)) for i in range(9)]
            arc2 = [(xr_ - sx * (rk + 0.08) * math.sin(math.pi * i / 8), y + (rk + 0.08) * math.cos(math.pi * i / 8)) for i in range(9)][::-1]
            lk.prisma(arc + arc2, z0 - 0.01, zt + 0.012, 'gold_pad')
            lk.kehle(xr_ + sx * 0.6, xr_ - sx * 0.04, y - 0.36, y + 0.36, MODUL_TRAEGER * 0.72, 'zinn', achse='x')
    for x in xs:
        arc = [(x + (rk + 0.02) * math.cos(math.pi * i / 8), yu + (rk + 0.02) * math.sin(math.pi * i / 8)) for i in range(9)]
        arc2 = [(x + (rk + 0.08) * math.cos(math.pi * i / 8), yu + (rk + 0.08) * math.sin(math.pi * i / 8)) for i in range(9)][::-1]
        lk.prisma(arc + arc2, z0 - 0.01, zt + 0.012, 'gold_pad')
        lk.kehle(yu - 0.8, yu + 0.04, x - 0.36, x + 0.36, MODUL_TRAEGER * 0.72, 'zinn', achse='y')
    lk.objekt(M, ob, samm, winkel=50, gewichtet=False)
    # Lötflächen der Leiterplatte [Maßbild]: der Teil außerhalb des Moduls ist zu sehen
    l, b = MODUL_PAD
    for x in MODUL_PAD_SEITE_X:
        for y in ys: lp.kuppe(x - l / 2, x + l / 2, y - b / 2, y + b / 2, 0.05, 'zinn')
    for x in xs: lp.kuppe(x - b / 2, x + b / 2, MODUL_PAD_UNTEN_Y - l / 2, MODUL_PAD_UNTEN_Y + l / 2, 0.05, 'zinn')

# ============================== USB-C ==============================
def _stadion_xz(cx, cz, w, h, n=18):
    """Querschnitt eines Langlochs in x–z: gerade oben und unten, halbrunde Enden; Umlauf rechts oben → rechts unten → links unten → links oben."""
    r = h / 2; a = w / 2 - r; pts = []
    for i in range(n + 1): t = math.pi / 2 - math.pi * i / n; pts.append((cx + a + r * math.cos(t), cz + r * math.sin(t)))
    for i in range(n + 1): t = -math.pi / 2 - math.pi * i / n; pts.append((cx - a + r * math.cos(t), cz + r * math.sin(t)))
    return pts

def _usb_c(M, wurzel, samm, lp, name, cx):
    """Buchse TYPEC-304-BCP16 [SCH][USB-C]: Mantel als Langloch-Rohr aus 0,30 Blech, Grund und Zunge aus schwarzem Kunststoff mit 2 × 8 Kontakten,
    Rastfedern und Fenster im Deckel, vier Haltelaschen durch die Schlitze, 16 Lötbeine hinten, zwei Zapfen. Stirn bei y = USB_STIRN."""
    n = Netz('USB_C_' + name); y0 = USB_STIRN; y1 = y0 + USB_L; zb = Z_OBEN + USB_ABSTAND; zc = zb + USB_H / 2; zt = zb + USB_H
    W, H = USB_B, USB_H; wi, hi = USB_INNEN
    # Mantel: Ring aus äußerem und innerem Langloch, mehrere Ringe längs, damit die Fase an der Stirn sauber bleibt
    ao, ai = _stadion_xz(cx, zc, W, H), _stadion_xz(cx, zc, wi, hi); k = len(ao)
    ringe = [y0, y0 + 0.12, y0 + 0.6, y0 + 3.0, y1 - 0.6, y1]; N = len(ringe); v, f = [], []
    for y in ringe: v += [(x, y, z) for x, z in ao]
    for y in ringe: v += [(x, y, z) for x, z in ai]
    A = lambda i, j: i * k + j % k; I = lambda i, j: N * k + i * k + j % k
    for i in range(N - 1):
        for j in range(k):
            f.append((A(i, j), A(i, j + 1), A(i + 1, j + 1), A(i + 1, j))); f.append((I(i, j), I(i + 1, j), I(i + 1, j + 1), I(i, j + 1)))
    for j in range(k):
        f.append((A(0, j + 1), A(0, j), I(0, j), I(0, j + 1))); f.append((A(N - 1, j), A(N - 1, j + 1), I(N - 1, j + 1), I(N - 1, j)))
    bm = _bm(v, f); _kanten(bm, 0.09, 2, 50)
    def seite(fa):   # Innenfläche dunkel: auf dem [Foto] ist die Öffnung fast schwarz
        c = fa.calc_center_median(); innen = (c.x - cx) * fa.normal.x + (c.z - zc) * fa.normal.z < -1e-4
        return 'stahl_innen' if innen and c.y > y0 + 0.1 else 'stahl'
    n.dazu(bm, 'stahl', wahl=seite)
    mantel = n.objekt(M, wurzel, samm, winkel=38)
    # Grund der Öffnung und Gehäuse aus Kunststoff hinter dem Grund, bis zum Ende des Mantels [USB-C]
    k2 = Netz('USB_C_' + name + '_Innen')
    poly = _stadion_xz(cx, zc, wi - 0.01, hi - 0.01, n=14)
    k2.prisma(poly, y0 + USB_TIEFE, y1 - 0.02, 'schwarz', ebene='xz', r=0.02, seg=1)
    # Zunge mit Fase an der Spitze und schmalerem Bereich für die Rastung [USB-C]
    zb_, zd, zl = USB_ZUNGE; ys = y0 + USB_TIEFE - zl; c_ = USB_ZUNGE_FASE; hb = zb_ / 2; rb = USB_RAST[2] / 2; r0, r1 = y0 + USB_RAST[0], y0 + USB_RAST[1]
    zunge = [(cx - hb + c_, ys), (cx + hb - c_, ys), (cx + hb, ys + c_), (cx + hb, r0), (cx + rb, r0 + 0.1), (cx + rb, r1 - 0.1), (cx + hb, r1), (cx + hb, y0 + USB_TIEFE + 0.02),
             (cx - hb, y0 + USB_TIEFE + 0.02), (cx - hb, r1), (cx - rb, r1 - 0.1), (cx - rb, r0 + 0.1), (cx - hb, r0), (cx - hb, ys + c_)]
    k2.prisma(zunge, zc - zd / 2, zc + zd / 2, 'zunge', r=0.04, seg=1, winkel=60)
    for sx in (-1, 1):   # Mittelblech sichtbar in der Rastung [USB-C: MIDDLE CLIP]
        k2.quader(*sorted((cx + sx * rb, cx + sx * (hb - 0.02))), r0 + 0.12, r1 - 0.12, zc - 0.075, zc + 0.075, 'stahl', r=0.0)
    # Kontakte oben (A) und unten (B), Raster 0,50; die 16-polige Fassung hat 8 je Seite [USB-C]
    for i in USB_KONTAKTE:
        x = cx + (i - 6.5) * 0.5; ka, kb = ys + 0.45, y0 + USB_TIEFE - 0.05
        k2.quader(x - USB_KONTAKT_B / 2, x + USB_KONTAKT_B / 2, ka, kb, zc + zd / 2 - 0.01, zc + zd / 2 + 0.008, 'gold', r=0.0)
        k2.quader(x - USB_KONTAKT_B / 2, x + USB_KONTAKT_B / 2, ka, kb, zc - zd / 2 - 0.008, zc - zd / 2 + 0.01, 'gold', r=0.0)
    # Rastfedern und Fenster im Deckel [Abgel. Draufsicht]: dunkle Öffnung, darin das Blech der Feder bzw. zwei Stege
    fx0, fx1, ft, fb = USB_FEDER; wx0, wx1, wy0, wy1 = USB_FENSTER
    for sx in (-1, 1):
        xa_, xb_ = sorted((cx + sx * fx0, cx + sx * fx1))
        k2.quader(xa_, xb_, y1 - ft, y1 - 0.03, zt - 0.02, zt + 0.004, 'stahl_innen', r=0.0)
        xm_ = (xa_ + xb_) / 2
        k2.quader(xm_ - fb / 2, xm_ + fb / 2, y1 - ft + 0.12, y1 - 0.03, zt - 0.01, zt + 0.014, 'stahl', r=0.02)
        xa_, xb_ = sorted((cx + sx * wx0, cx + sx * wx1))
        k2.quader(xa_, xb_, y1 - wy1, y1 - wy0, zt - 0.02, zt + 0.004, 'stahl_innen', r=0.0)
        for q in (1 / 3, 2 / 3): k2.quader(xa_ + (xb_ - xa_) * q - 0.05, xa_ + (xb_ - xa_) * q + 0.05, y1 - wy1, y1 - wy0, zt - 0.01, zt + 0.006, 'stahl', r=0.0)
    # Haltelaschen: Blech 0,30 an den Seiten, durch die Schlitze der Leiterplatte [Maßbild][USB-C]
    for wo, (hinter, breite, _) in USB_BEIN.items():
        ym = y0 + hinter
        for sx in (-1, 1):
            xa_, xb_ = sorted((cx + sx * (W / 2 - USB_BLECH), cx + sx * W / 2))
            k2.quader(xa_, xb_, ym - breite / 2, ym + breite / 2, Z_OBEN - USB_BEIN_UNTEN, zc - 0.02, 'stahl', r=0.06, seg=2)   # oben bis zur Mitte des Mantels
    # Zapfen aus Kunststoff in den Löchern [USB-C]
    zd_, zx, zy = USB_ZAPFEN
    for sx in (-1, 1): k2.dreh(cx + sx * zx, y0 + zy, [(zd_ / 2, zb + 0.05), (zd_ / 2, Z_OBEN - 0.55), (zd_ / 2 - 0.08, Z_OBEN - 0.65), (0.01, Z_OBEN - 0.66)], 'schwarz', seg=16)
    # Lötbeine hinten: 16 Beine, an GND und VBUS paarweise auf einer Lötfläche [USB-C][Maßbild]
    for dx, bp in USB_PADS:
        lagen = [dx - 0.15, dx + 0.15] if bp > 0.4 else [dx]
        for x_ in lagen:
            x = cx + x_; hb_ = USB_SCHWANZ_B / 2
            k2.quader(x - hb_, x + hb_, y1 - 0.3, y1 + USB_SCHWANZ, Z_PAD, Z_PAD + 0.1, 'stift', r=0.02)           # flach auf der Lötfläche
            k2.quader(x - hb_, x + hb_, y1 - 0.02, y1 + 0.1, Z_PAD + 0.05, zb + 0.32, 'stift', r=0.02)           # Biegung in den Kunststoff
            k2.kehle(y1 + USB_SCHWANZ + 0.18, y1 + USB_SCHWANZ - 0.02, x - hb_ - 0.02, x + hb_ + 0.02, 0.1, 'zinn', achse='y')
    k2.objekt(M, mantel, samm, winkel=40)
    # Lötflächen der Leiterplatte [Maßbild]: SMD oben, Schlitze oben und unten mit Lötzinn
    for dx, bp in USB_PADS: lp.kuppe(cx + dx - bp / 2, cx + dx + bp / 2, USB_PAD_Y[0], USB_PAD_Y[1], 0.04, 'zinn', nx=3, ny=8)
    for wo, (ya, yb) in USB_SCHLITZ_PAD.items():
        for sx in (-1, 1):
            x = cx + sx * USB_BEIN_X
            lp.kuppe(x - 0.5, x + 0.5, ya - 0.5, yb + 0.5, 0.32, 'zinn', nx=8, ny=10)               # Lötzinn um das Bein, oben
            lp.kuppe(x - 0.5, x + 0.5, ya - 0.5, yb + 0.5, -0.22, 'zinn', z0=-BK.PAD_DICKE, nx=8, ny=10)   # unten, gewölbt nach unten
    return mantel

# ============================== Bauteile ==============================
def _regler(M, wurzel, samm, lp):
    """CJ6107A33GW in SOT-223 [SCH]; Lage [Maßbild], Körper [Norm]."""
    n = Netz('Spannungsregler'); bx, by, h = U3_KOERPER[0] / 2, U3_KOERPER[1] / 2, U3_KOERPER[2]; cx, cy = U3['mitte']
    z0 = Z_PAD + 0.05; zt = Z_OBEN + h + 0.1; zm = (z0 + zt) / 2
    n.quader(cx - bx, cx + bx, cy - by, cy + by, z0, zt, 'schwarz', r=0.07, seg=2, schraege=0.13)
    for y in U3['pins_y']:
        n.fluegel(cx - bx + 0.04, U3['pins_x'] - 0.35, y, 0.72, zm, 'zinn', achse='x', dicke=0.2)   # [Norm] Beinbreite 0,66 … 0,84
        lp.kuppe(U3['pins_x'] - 0.775, U3['pins_x'] + 0.775, y - 0.55, y + 0.55, 0.05, 'zinn')   # [Maßbild] 1,55 × 1,1
    n.fluegel(cx + bx - 0.04, U3['lasche_x'] + 0.35, cy, 3.0, zm, 'stahl', achse='x', dicke=0.24)   # [Norm] Lasche 2,9 … 3,1
    lp.kuppe(U3['lasche_x'] - 0.775, U3['lasche_x'] + 0.775, cy - 1.725, cy + 1.725, 0.05, 'zinn')   # [Maßbild] 1,55 × 3,45
    return n.objekt(M, wurzel, samm, winkel=40)

def _qfn(k, lp, x, y):
    """CH343P im QFN16 [SCH][Foto]: Gehäuse 3 × 3 [GESCHÄTZT], vier Anschlüsse je Seite im Raster 0,5 [GESCHÄTZT], Punkt an Pin 1."""
    a = U2_KANTE / 2
    k.quader(x - a, x + a, y - a, y + a, Z_OBEN + 0.02, Z_OBEN + U2_HOEHE, 'schwarz', r=0.03, seg=1)
    for i in range(4):
        o = (i - 1.5) * 0.5
        for sg in (-1, 1):
            xa, xb = sorted((x + sg * (a - 0.3), x + sg * (a + 0.12))); lp.kuppe(xa, xb, y + o - 0.12, y + o + 0.12, 0.04, 'zinn', nx=4, ny=3)
            ya, yb = sorted((y + sg * (a - 0.3), y + sg * (a + 0.12))); lp.kuppe(x + o - 0.12, x + o + 0.12, ya, yb, 0.04, 'zinn', nx=3, ny=4)
    k.dreh(x - a + 0.45, y - a + 0.45, [(0.18, Z_OBEN + U2_HOEHE + 0.001), (0.18, Z_OBEN + U2_HOEHE + 0.004)], 'chip_ende', seg=16)

def _sot23(k, lp, x, y):
    """SS8050 in SOT-23 [SCH][Norm 2,9 × 1,3 × 1,0]; Lötflächen 0,9 × 0,95 [Maßbild]: einzeln bei +1,175, Paar bei −1,175."""
    k.quader(x - 1.45, x + 1.45, y - 0.65, y + 0.65, Z_PAD + 0.1, Z_PAD + 0.95, 'schwarz', r=0.05, seg=2, schraege=0.06)
    for dx, sg in ((0, 1), (-0.95, -1), (0.95, -1)):
        k.fluegel(y + sg * 0.6, y + sg * 1.25, x + dx, 0.42, Z_PAD + 0.5, 'zinn', achse='y', dicke=0.12)
        ya, yb = sorted((y + sg * 0.7, y + sg * 1.65)); lp.kuppe(x + dx - 0.45, x + dx + 0.45, ya, yb, 0.05, 'zinn', nx=6, ny=6)

def _rgb_led(M, wurzel, samm, lp):
    """XL-5050RGBC-WS2812B [SCH]: weißes Gehäuse 5,0 × 5,0 [Maßbild], runde Linse Ø 3,0 [Maßbild], Ecke abgeschrägt wie das Dreieck im Aufdruck."""
    cx, cy = RGB['x'], RGB['y']; a = RGB_KANTE / 2; n = Netz('LED_RGB'); z0 = Z_PAD; seg = 64; ra = RGB_LINSE_D / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            px, py = cx + sx * 2.5, cy + sy * 1.5
            lp.kuppe(px - 0.75, px + 0.75, py - 0.5, py + 0.5, 0.05, 'zinn')   # [Maßbild] 1,5 × 1,0
            n.quader(*sorted((cx + sx * (a - 0.15), cx + sx * (a + 0.45))), py - 0.45, py + 0.45, z0, z0 + 0.12, 'zinn', r=0.03)   # Anschlussblech [GESCHÄTZT]
    def ring(z, q, n_=16, fase=0.0):
        pts = []
        for j in range(seg):
            t = 2 * math.pi * j / seg; c, si = math.cos(t), math.sin(t)
            rr = q / (abs(c) ** n_ + abs(si) ** n_) ** (1 / n_); px, py = rr * c, rr * si
            if fase and px - py > 2 * q - fase:   # Ecke unten rechts abgeschrägt (Linie x − y = 2q − fase) [Maßbild: Dreieck im Aufdruck]
                s = (2 * q - fase) / (px - py); px, py = px * s, py * s
            pts.append((cx + px, cy + py, z))
        return pts
    def kreis(z, r): return [(cx + r * math.cos(2 * math.pi * j / seg), cy + r * math.sin(2 * math.pi * j / seg), z) for j in range(seg)]
    H = RGB_HOEHE
    S = [ring(z0 - 0.01, a - 0.02, fase=0.45), ring(z0 + H - 0.25, a, fase=0.45), ring(z0 + H - 0.05, a - 0.08, fase=0.4), ring(z0 + H, a - 0.18, 10, fase=0.35),
         kreis(z0 + H, ra + 0.03), kreis(z0 + H - 0.3, ra - 0.05)]
    v = [p for r in S for p in r]; f = [tuple(range(seg - 1, -1, -1))]
    for i in range(len(S) - 1):
        for j in range(seg): f.append((i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j))
    n.dazu(_bm(v, f), 'weiss')
    zl = z0 + H - 0.3; prof = []
    for i in range(9): t = i / 8; prof.append((max(0.002, (ra - 0.06) * (1 - t)), zl + 0.1 * (1 - (1 - t) ** 2)))
    n.dreh(cx, cy, prof, 'linse_rgb', seg=seg)
    n.quader(cx - 0.55, cx + 0.15, cy - 0.35, cy + 0.35, zl + 0.02, zl + 0.07, 'halbleiter', r=0.0)   # Steuerchip unter dem Verguss [GESCHÄTZT]
    for dx, dy in ((0.45, 0.45), (0.5, 0.0), (0.45, -0.45)):   # drei Leuchtkristalle [GESCHÄTZT]
        n.quader(cx + dx - 0.1, cx + dx + 0.1, cy + dy - 0.1, cy + dy + 0.1, zl + 0.03, zl + 0.08, 'halbleiter', r=0.0)
    return n.objekt(M, wurzel, samm, winkel=45, gewichtet=False)

def _taster(M, wurzel, samm, lp, name, cx, cy, knoepfe):
    """Taster RST/BOOT [SCH]: Lötflächen [Maßbild], Gehäuse mit Blechdeckel und runder Knopf, Maße [GESCHÄTZT] innerhalb des Rahmens im Aufdruck."""
    n = Netz('Taster_' + name); bx, by = TASTER_KOERPER[0] / 2, TASTER_KOERPER[1] / 2; zo = Z_OBEN + TASTER_HOEHE; px, pl, pb = TASTER_PAD
    n.quader(cx - bx, cx + bx, cy - by, cy + by, Z_PAD - 0.02, Z_OBEN + 0.75, 'schwarz', r=0.08, seg=2)
    n.quader(cx - bx + 0.04, cx + bx - 0.04, cy - by + 0.04, cy + by - 0.04, Z_OBEN + 0.72, zo, 'taster_blech', r=0.07, seg=2)
    for sg in (-1, 1):
        n.fluegel(cx + sg * (bx - 0.05), cx + sg * (px + 0.35), cy, 1.0, Z_OBEN + 0.45, 'zinn', achse='x', dicke=0.13)
        x0, x1 = sorted((cx + sg * (px - pl / 2), cx + sg * (px + pl / 2))); lp.kuppe(x0, x1, cy - pb / 2, cy + pb / 2, 0.05, 'zinn')
        for xx in (-0.9, 0.9):   # Haltelaschen des Deckels an den langen Seiten
            yy = sorted((cy + sg * (by - 0.03), cy + sg * by)); n.quader(cx + xx - 0.32, cx + xx + 0.32, yy[0], yy[1], Z_OBEN + 0.15, zo - 0.02, 'taster_blech', r=0.015, seg=1)
    kragen = KNOPF_D / 2 + 0.1
    n.dreh(cx, cy, [(kragen, zo - 0.02), (kragen, zo + 0.035), (kragen - 0.06, zo + 0.05), (KNOPF_D / 2 - 0.03, zo + 0.05)], 'schwarz', seg=40)
    ob = n.objekt(M, wurzel, samm, winkel=40)
    kn = Netz('Knopf_' + name); R = KNOPF_D / 2 - 0.05; H = KNOPF_HOEHE; prof = [(R * 0.98, -0.3)]
    for i in range(10): t = i / 9; prof.append((max(0.005, R * math.cos(t * math.pi / 2) ** 0.55), H * math.sin(t * math.pi / 2) ** 0.9))
    kn.dreh(0, 0, prof, 'knopf', seg=40)
    ok = kn.objekt(M, ob, samm, winkel=60, gewichtet=False); ok.location = (cx * MM, cy * MM, zo * MM); knoepfe.append(ok)
    return ob

def _bruecke(lp, cx, cy):
    """Lötbrücke mit Pfeilform [Maßbild]: Pad A oben mit Spitze nach unten, Pad B unten mit Kerbe, Spalt 0,254. Offen [GESCHÄTZT]."""
    a = [(-0.508, 1.2635), (0.508, 1.2635), (0.508, 0.35), (0.0, -0.1585), (-0.508, 0.35)]
    b = [(-0.508, -1.2635), (0.508, -1.2635), (0.508, 0.0955), (0.0, -0.4125), (-0.508, 0.0955)]
    for poly in (a, b): lp.prisma([(cx + x, cy + y) for x, y in poly], Z_OBEN - 0.01, Z_PAD + 0.02, 'zinn', r=0.012, seg=1, winkel=50)

def _aufdruck(M, wurzel, samm):
    """Aufdruck nach dem [Maßbild]: Stiftnamen, Beschriftungen und Rahmen. Schrift Inter, Breite je Zeile so, dass die Länge der Zeichnung gilt."""
    d = Druck('Aufdruck', Z_DRUCK, 'aufdruck')
    def zeile(t, x, y, laenge, h, richtung):
        _, _, L = BK.glyphen(t, 0.03)
        d.text(t, x, y, h, richtung=richtung, anker='mitte', breite=min(1.0, laenge / max(L * h, 1e-6)), fett=0.03, grundlinie=False)
    # Einheitliche Breite für die Stiftnamen aus den mehrstelligen Namen (Mittel), dann je Name auf die Mitte der Zeichnung gesetzt
    q = [laenge / (BK.glyphen(t, 0.03)[2] * SCHRIFT_HOEHE) for t, _, _, laenge in NAMEN_J1 + NAMEN_J3 if len(t) >= 2]
    breite = sorted(q)[len(q) // 2]
    for liste, richtung in ((NAMEN_J1, (0, -1)), (NAMEN_J3, (0, 1))):
        for t, x, y, _ in liste: d.text(t, x, y, SCHRIFT_HOEHE, richtung=richtung, anker='mitte', breite=breite, fett=0.03, grundlinie=False)
    for t, x, y, _ in NAMEN_QUER: d.text(t, x, y, SCHRIFT_HOEHE, richtung=(1, 0), anker='mitte', breite=breite, fett=0.03, grundlinie=False)
    for t, x, y, h, r in TEXTE:
        laenge = {'RST': 1.90, 'BOOT': 2.49, 'RGB': 1.98, 'IN-OUT': 2.97}[t]   # [Maßbild] Länge der Zeile
        zeile(t, x, y, laenge, h, r)
    L = d.linie
    # Ecken des Moduls (Winkel an den unteren Ecken, kurze Striche an der oberen Kante)
    L([(5.017, 38.778), (5.017, 37.959), (6.325, 37.959)], 0.254); L([(21.615, 37.833), (23.051, 37.833), (23.051, 38.778)], 0.254)
    L([(5.017, 56.65), (5.017, 57.0)], 0.254); L([(23.051, 56.65), (23.051, 57.0)], 0.254)
    # Kondensatoren 1206: Rahmen mit doppeltem Strich links
    for y0, y1 in ((32.568, 35.108), (22.101, 24.641)):
        L([(6.666, y0), (12.077, y0), (12.077, y1), (6.666, y1), (6.666, y0)], 0.254); L([(6.997, y0), (6.997, y1)], 0.254)
    # Spannungsregler, Taster mit Kreis
    L([(7.521, 25.214), (11.221, 25.214), (11.221, 31.914), (7.521, 31.914), (7.521, 25.214)], 0.2)
    for _, (x, y) in TASTER.items():
        for sg in (-1, 1):
            L([(17.127, y + sg * 1.081), (17.127, y + sg * 1.5), (21.127, y + sg * 1.5), (21.127, y + sg * 1.081)], 0.254)
        L([(x + math.cos(2 * math.pi * j / 32), y + math.sin(2 * math.pi * j / 32)) for j in range(33)], 0.254)
    # Transistoren: Klammern
    for x0, x1 in ((15.874, 18.474), (20.21, 22.81)):
        L([(x0, 23.581), (x0, 25.056), (x0 + 0.45, 25.056)], 0.2); L([(x1 - 0.45, 25.056), (x1, 25.056), (x1, 23.581)], 0.2)
    # LEDs: Rahmen mit Diodenzeichen (Kathode unten)
    for x in LEDS.values():
        L([(x - 0.65, 18.602), (x + 0.65, 18.602), (x + 0.65, 21.65), (x - 0.65, 21.65), (x - 0.65, 18.602)], 0.2)
        L([(x - 0.25, 20.329), (x + 0.25, 20.329), (x, 20.029), (x - 0.25, 20.329)], 0.2); L([(x - 0.2, 19.979), (x + 0.2, 19.979)], 0.2); L([(x, 19.829), (x, 20.529)], 0.2)
    # RGB-LED: Rahmen mit Lücken an den Lötflächen, Kreis, Dreieck, Plus
    L([(6.319, 20.607), (6.319, 20.877), (11.319, 20.877), (11.319, 20.607)], 0.254); L([(6.319, 16.147), (6.319, 15.877), (11.319, 15.877), (11.319, 16.147)], 0.254)
    L([(6.319, 17.607), (6.319, 19.147)], 0.254); L([(11.319, 17.607), (11.319, 19.147)], 0.254)
    L([(RGB['x'] + 1.5 * math.cos(2 * math.pi * j / 40), RGB['y'] + 1.5 * math.sin(2 * math.pi * j / 40)) for j in range(41)], 0.254)
    L([(9.819, 16.177), (10.219, 16.177), (10.219, 16.577), (9.819, 16.177)], 0.254)
    L([(5.02, 19.577), (5.02, 20.177)], 0.254); L([(4.72, 19.877), (5.32, 19.877)], 0.254)
    # Dioden: Rahmen und Zeichen (Kathode oben)
    for x in DIODEN:
        L([(x - 1.0, 11.276), (x - 1.0, 14.276)], 0.254); L([(x + 1.0, 11.276), (x + 1.0, 14.276)], 0.254)
        L([(x - 0.406, 12.37), (x + 0.406, 12.37), (x, 12.954), (x - 0.406, 12.37)], 0.254); L([(x - 0.508, 13.183), (x + 0.508, 13.183)], 0.254)
    # Umriss der Buchsen neben dem Mantel und hinten
    for cx in USB_MITTE.values():
        for sx in (-1, 1):
            x = cx + sx * 4.318
            L([(x, 0.15), (x, 1.501)], 0.254); L([(x, 3.564), (x, 5.432)], 0.254); L([(x, 7.994), (x, 8.128), (x - sx * 0.565, 8.128)], 0.254)
    return d.objekt(M, wurzel, samm, winkel=89, gewichtet=False)

# ============================== Das Board ==============================
ANKER_TIEFE = -STIFTLEISTE_HOEHE   # Sitz auf dem Träger: Unterseite des Kunststoffs, 2,5 unter der Leiterplatte

def baue(name='ESP32_S3_DevKitC_1_N16R8', sammlung=None, antenne='pcb'):
    """Baut das Board in die Szene. Die Wurzel (Empty) liegt im Rahmen von Ohmwerk; Kinder in Koordinaten der Platine.
    antenne: 'pcb' (Hauptvariante, PCB-Antenne) oder 'ufl' (Anschluss für externe Antenne), siehe Kopfzeilen."""
    if antenne not in ANTENNEN: raise ValueError(f'antenne: {antenne} ({", ".join(ANTENNEN)})')
    S = bpy.context.scene
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung: S.collection.children.link(samm)
    M = _materialien()
    wurzel = bpy.data.objects.new(name, None); samm.objects.link(wurzel); wurzel.empty_display_size = 0.01
    brett = bpy.data.objects.new('Board', None); samm.objects.link(brett); brett.parent = wurzel; brett.empty_display_size = 0.005
    # Platine (x, y, z) → Ohmwerk: X = 55,245 − y, Z = 1,27 − x (in Blender y = −Z = x − 1,27), Höhe: Sitz auf dem Träger bei 0
    brett.rotation_euler = (0, 0, math.pi / 2); brett.location = (PIN_Y1 * MM, -PIN_X['J1'] * MM, -ANKER_TIEFE * MM)
    _leiterplatte(M, brett, samm)
    _pads(M, brett, samm)
    _stiftleisten(M, brett, samm)
    lp = Netz('Loetflaechen'); kl = Netz('Kleinteile')
    _modul(M, brett, samm, lp, antenne)
    for nm, cx in USB_MITTE.items(): _usb_c(M, brett, samm, lp, nm, cx)
    _regler(M, brett, samm, lp)
    _qfn(kl, lp, U2['x'], U2['y'])
    for x, y in SOT23.values(): _sot23(kl, lp, x, y)
    _rgb_led(M, brett, samm, lp)
    knoepfe = []
    for nm, (x, y) in TASTER.items(): _taster(M, brett, samm, lp, nm, x, y, knoepfe)
    for art, x, y, achse, bez in CHIPS:
        l, b, h = CHIP_MASS[(art, bez[0])]; ab, pl, pb = CHIP_PAD[art]
        BK.chip(kl, lp, x, y, l, b, h, achse=achse, koerper='keramik' if bez[0] == 'C' else 'chip_koerper', pad_ueber=ab / 2 + pl / 2 - l / 2, pad_quer=(pb - b) / 2)
    # LEDs PWR (rot laut [SCH]), TX und RX (Farbe nicht belegt: klar) in 0603 [Norm], Lötflächen [Maßbild]
    for nm, x in LEDS.items():
        BK.chip(kl, lp, x, LED_Y, 1.6, 0.8, 0.5, achse='y', koerper='led_koerper', pad_ueber=0.76 + 0.508 - 0.8, pad_quer=(0.889 - 0.8) / 2)
        kl.quader(x - 0.3, x + 0.3, LED_Y - 0.42, LED_Y + 0.42, Z_PAD + 0.45, Z_PAD + 0.6, 'linse_rot' if nm == 'PWR' else 'linse_klar', r=0.04)
    # Dioden D1–D3: flacher Körper mit Band an der Kathode (+y), Lötflächen [Maßbild]
    for x in DIODEN:
        bx, by, h = DIODE_KOERPER[0] / 2, DIODE_KOERPER[1] / 2, DIODE_KOERPER[2]
        kl.quader(x - bx, x + bx, DIODE_Y - by, DIODE_Y + by, Z_PAD + 0.05, Z_PAD + h, 'schwarz', r=0.06, seg=2, schraege=0.05)
        kl.quader(x - bx + 0.05, x + bx - 0.05, DIODE_Y + by - 0.55, DIODE_Y + by - 0.3, Z_PAD + h, Z_PAD + h + 0.004, 'aufdruck', r=0.0)
        for sg in (-1, 1):
            lp.kuppe(x - 0.75, x + 0.75, *sorted((DIODE_Y + sg * 0.7725, DIODE_Y + sg * 2.0725)), 0.05, 'zinn', nx=6, ny=6)
            kl.quader(x - 0.45, x + 0.45, *sorted((DIODE_Y + sg * (by - 0.4), DIODE_Y + sg * (by + 0.35))), Z_PAD, Z_PAD + 0.12, 'zinn', r=0.03)
            kl.kehle(DIODE_Y + sg * (by + 0.55), DIODE_Y + sg * (by + 0.3), x - 0.45, x + 0.45, 0.12, 'zinn', achse='y')
    for x, y in BRUECKEN.values(): _bruecke(lp, x, y)
    lp.objekt(M, brett, samm, winkel=70, gewichtet=False)
    kl.objekt(M, brett, samm, winkel=40)
    _aufdruck(M, brett, samm)
    # Anker: Sitz jedes Stifts auf dem Träger, Name wie im Katalog (J1-1 … J3-22)
    gr = _leer('Anker', brett, samm, (0, 0, 0), 0.002)
    for reihe, nr, x, y in pins(): _leer(f'{reihe}-{nr}', gr, samm, (x, y, ANKER_TIEFE))
    zc = Z_OBEN + USB_ABSTAND + USB_H / 2
    for nm, o in (('ANKER_MODUL', ((MODUL_X[0] + MODUL_X[1]) / 2, MODUL_Y[0] + SCHIRM_UNTEN + SCHIRM_L / 2, Z_PAD + MODUL_HOEHE)),
                  ('ANKER_ANTENNE', ((MODUL_X[0] + MODUL_X[1]) / 2, MODUL_Y[1] - ANTENNE_L / 2, Z_PAD + MODUL_TRAEGER)), ('ANKER_UFL', (UFL['x'], UFL['y'], Z_PAD + MODUL_TRAEGER + UFL_HOEHE)),
                  ('ANKER_RGB', (RGB['x'], RGB['y'], Z_PAD + RGB_HOEHE)), ('ANKER_BOOT', (*TASTER['BOOT'], Z_OBEN + TASTER_HOEHE + KNOPF_HOEHE)),
                  ('ANKER_RESET', (*TASTER['RST'], Z_OBEN + TASTER_HOEHE + KNOPF_HOEHE)), ('ANKER_USB', (USB_MITTE['USB'], USB_STIRN, zc)), ('ANKER_USB_COM', (USB_MITTE['COM'], USB_STIRN, zc)),
                  ('ANKER_LED_PWR', (LEDS['PWR'], LED_Y, Z_PAD + 0.6)), ('ANKER_LED_TX', (LEDS['TX'], LED_Y, Z_PAD + 0.6)), ('ANKER_LED_RX', (LEDS['RX'], LED_Y, Z_PAD + 0.6)),
                  ('KANTE_ANTENNE', ((BRETT_X[0] + BRETT_X[1]) / 2, MODUL_Y[1], Z_OBEN)), ('KANTE_USB', ((BRETT_X[0] + BRETT_X[1]) / 2, BRETT_Y[0], Z_OBEN))):   # Bemaßung „63.39mm“
        if nm != 'ANKER_UFL' or antenne == 'ufl': _leer(nm, gr, samm, o)   # Buchse nur in der Fassung 'ufl'
    return wurzel, samm

def fuer_ohmwerk(antenne='pcb'): return baue(antenne=antenne)

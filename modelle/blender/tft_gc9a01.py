# Rundes TFT-Display 1,28 Zoll (Treiber GC9A01, 240 × 240, IPS, SPI) auf der quadratischen Platine als Blender-Modell für Ohmwerk.
# Bauen: Blender -b --factory-startup -P modelle/blender/bauen.py -- tft   (schreibt bauteile/modelle/tft-gc9a01-rund/aywhp.glb)
#
# Herkunft: Modell aus der Modellsammlung, 3d/blender/bauteile/tft_gc9a01.py (Stand 06.11.2026), Kopie mit diesen Änderungen:
#   – eigenständig: Baukasten, Materialien und Schrift aus modelle/blender/baukasten.py (Schrift Inter liegt Blender bei, SIL OFL 1.1);
#     die Hilfen zum Stecken aufs Steckbrett der Modellsammlung (loecher, setze_aufs_steckbrett) sind entfernt, Ohmwerk setzt über die Anker;
#   – Schrift im Bildspeicher (Bild.text): Die 5×7-Schrifttafel der Modellsammlung („wie in vielen Display-Bibliotheken“, Herkunft und Lizenz laut
#     Modellsammlung nicht geprüft) ist ersetzt. Bild.text rastert jetzt die Schrift Inter auf die 240 × 240 Pixel; Herkunft eindeutig, Lizenz OFL 1.1;
#   – Anker mit den Namen des Katalogs (GND VCC SCL SDA RES DC CS BLK) am Sitz auf dem Träger, fuer_ohmwerk() legt die Wurzel in den Rahmen von Ohmwerk.
# Vorlage der Modellsammlung: Fotos eines Exemplars von AYWHP („Quadratische Platte“), das Glas nach der Zeichnung DisplayModule DM-TFTR128-446.
#   g = baue(ort=(0, 0, STEHHOEHE * MM))                         # steht auf den Stiften; stiftleiste=False zeigt offene Löcher
#   zeige(g, 'test')                                             # 'aus', 'test', 'ring', 'uhr', 'weiss', ein Bild, ein Feld 240 × 240 × 3 (sRGB) oder ein Bildpfad
#   licht(g, False, frame=1); licht(g, True, frame=12)           # Hintergrundlicht (BLK)
#
# Achsen: Stifte oben (+y), Folienkabel unten (−y), Glas nach +z. Ursprung: Mitte der Platine, z = 0 an ihrer Rückseite.
# Die Stifte reichen bis z = −STEHHOEHE: Auf einem Tisch steht das Modul mit ort=(x, y, Tisch + STEHHOEHE * 0,001).
import bmesh, bpy, math, os, random, sys
import numpy as np
from mathutils import Vector

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path: sys.path.insert(0, HIER)
import baukasten as BS
import baukasten as ESP   # Kleinteile und Höhen wie im Baukasten des ESP32 (Z_OBEN 1,6)
from baukasten import Netz, _bm, _kanten, _m, _noise_bump, _leer, _kurven

# ============================== Maße in mm ==============================
# [Fotos des Moduls] aus sechs Fotos eines Exemplars (nicht veröffentlicht): Angaben darauf, sonst am entzerrten Foto gemessen (Maßstab: Stiftraster 2,54 waagerecht, Kreis im Aufdruck senkrecht;
#                  das Foto ist senkrecht um 5 % gestreckt) · [Datenblatt] DM-TFTR128-446 von DisplayModule · [Norm] Stiftleiste 2,54 · [GESCHÄTZT] nirgends belegt, am echten Teil nachmessen
MM = 0.001
PLATINE_BREITE = 36.0            # [Fotos des Moduls] Maßbild „3,6 cm“, Foto 35,8. Die Tabelle nennt 38 × 45,5: Das passt nicht zum Foto (das Glas Ø 35,6 füllt fast die ganze Breite)
PLATINE_HOEHE = 44.0             # [Fotos des Moduls] Maßbild „4,4 cm“, Foto 44,0
PLATINE_DICKE = 1.2              # [Fotos des Moduls] Seitenansicht, mit der Stiftleiste (2,5) als Maßstab
MODUL_DICKE = 3.2                # [Fotos des Moduls] Tabelle „38 × 45.5 × 3.2 mm“: Rückseite der Platine bis Glas
FASE = 6.0                       # [Fotos des Moduls] 45° an allen vier Ecken, im Foto 6,05 × 6,02
FASE_RUND = 0.3                  # [GESCHÄTZT] Rundung an den Knicken der Fasen
KERBE_BREITE = 16.0              # [Fotos des Moduls] Aussparung unten, durch die das Folienkabel läuft (vorn 15,9, hinten 16,3)
KERBE_TIEFE = 2.9                # [Fotos des Moduls] vorn 3,0, hinten 2,75
KERBE_RUND = 0.4                 # [GESCHÄTZT] Fräsradius in den inneren Ecken
LOCH_X = 15.1                    # [Fotos des Moduls] Mitte der Befestigungslöcher ab Mitte
LOCH_Y_OBEN = 14.2               # [Fotos des Moduls] 7,8 unter der Oberkante
LOCH_Y_UNTEN = -16.35            # [Fotos des Moduls] 5,65 über der Unterkante; Mitte der vier Löcher bei y = −1,08 wie der Kreis hinten
LOCH_D = 2.3                     # [Fotos des Moduls]
RING_D = 3.6                     # [Fotos des Moduls] verzinnter Ring
HOF_D = 4.4                      # [Fotos des Moduls] dunklerer Rand ohne Kupfer
PIN_RASTER = 2.54                # [Norm]
PIN_Y = 20.6                     # [Fotos des Moduls] 1,4 unter der Oberkante, mittig
PAD_D = 1.75                     # [Fotos des Moduls]
PAD_GND = 1.6                    # [Fotos des Moduls] eckiges Pad an GND, Kante
PAD_LOCH_D = 1.0                 # [GESCHÄTZT]
PAD_DICKE = 0.04                 # [GESCHÄTZT]
STIFT_KANTE = 0.64               # [Norm]
STIFTLEISTE_HOEHE = 2.5          # [Norm]
STIFTLEISTE_BREITE = 2.5         # [Norm]
GESAMT_HOEHE = 11.0              # [Fotos des Moduls] Maßbild „1,1 cm“: Glas bis Stiftspitze
STIFT_UEBER_PLATINE = 1.4        # [Fotos des Moduls] Seitenansicht: abgeknipster Stummel über der Vorderseite
LOETSTELLE_HOEHE = 0.9           # [GESCHÄTZT]
SCHRIFT_HOEHE = 0.92             # [Fotos des Moduls] Versalhöhe GND VCC … vorn
SCHRIFT_JE_ZEICHEN = 0.78        # [Fotos des Moduls] „GND“ 2,35 mm lang, „DC“ 1,5
SCHRIFT_OBEN = 19.3              # [Fotos des Moduls] vorn beginnt die senkrechte Schrift hier, oben bündig
SCHRIFT_HINTEN_OBEN = 18.65      # [Fotos des Moduls] hinten endet sie hier, oben bündig
# Glas, nach DisplayModule DM-TFTR128-446 (Seite 5). Alle y ab der Mitte der aktiven Fläche
GLAS_MITTE_Y = -0.9              # [Fotos des Moduls] Mitte der aktiven Fläche: Foto vorn −0,84, Kreis im Aufdruck hinten −1,03
LICHT_D = 35.6                   # [Datenblatt] Hintergrundlicht (BL) 35,60 ± 0,1
LICHT_UNTEN = -20.3              # [Datenblatt] 38,10 hoch, Oberkante 1,60 über der aktiven Fläche
LCD_D = 35.2                     # [Datenblatt] Glas 35,2 ± 0,15
LCD_UNTEN = -19.64               # [Datenblatt] 37,24 hoch
POL_D = 34.74                    # [Datenblatt] Polfilter 34,74 ± 0,2
POL_UNTEN = -17.16               # [Datenblatt] 34,32 hoch; unten gerade über die Lasche abgeschnitten, im Foto bei −17,18
AKTIV_D = 32.4                   # [Datenblatt] und hinten aufgedruckt „Active Area Diameter:32.4mm“
PIXEL = 240                      # [Datenblatt] 240 × 240, Raster 0,135
LASCHE_OBEN_B = 15.84            # [Datenblatt] Breite der Lasche oben, aus der Zeichnung abgelesen
LASCHE_OBEN_Y = -16.45           # [Datenblatt] aus der Zeichnung abgelesen
LASCHE_UNTEN_B = 12.96           # [Datenblatt] Breite unten, aus der Zeichnung abgelesen
LASCHE_KEHLE = 0.9               # [GESCHÄTZT] Rundung zwischen Kreis und Lasche
LCD_INNEN = 0.5                  # [Datenblatt] Lasche des Glases so viel schmaler als die des Hintergrundlichts: unten 12,46 (Zeichnung 12,3), auf Höhe des Polfilters 14,3 (Foto 14,4)
GLAS_DICKE = 1.5                 # [Datenblatt] 1,50 ± 0,1
LICHT_DICKE = 0.8                # [GESCHÄTZT] Anteil des Hintergrundlichts an den 1,5
TFT_GLAS = 0.25                  # [GESCHÄTZT]
CF_GLAS = 0.25                   # [GESCHÄTZT]
POL_DICKE = 0.2                  # [GESCHÄTZT]
CF_UNTEN = -17.4                 # [GESCHÄTZT] das Farbfilterglas endet knapp unter dem Polfilter, darunter liegt die Lasche des TFT-Glases frei
SCHAUM_D = 32.6                  # [GESCHÄTZT] schwarzes Schaumband unter dem Glas
TREIBER_B = 10.8                 # [Fotos des Moduls] blauer Balken über dem Treiber
TREIBER_Y = (-17.93, -18.77)     # [Fotos des Moduls]
TREIBER_H = 0.22                 # [GESCHÄTZT]
BAND_BIS = -19.27                # [Fotos des Moduls] blaues Band bis hier, darunter schwarzes Band
LED_ANZAHL = 2                   # [Datenblatt] 2 weiße LEDs parallel, 40 mA, 3,0 V
# Folienkabel des Glases (Aufdruck „T128HC-H12-01“), durch die Kerbe nach hinten gelegt
FLEX_DICKE = 0.13                # [Datenblatt] 0,13 ± 0,03
FLEX_BREITE = 11.8               # [Fotos des Moduls] hinten 11,6 bis 12,3
FLEX_AN_Y = -19.2                # [GESCHÄTZT] ab hier aufs Glas gebondet (ab Mitte der aktiven Fläche)
FLEX_ENDE_Y = -12.5              # [Fotos des Moduls] Ende auf der Rückseite
FLEX_RASTER = 0.7                # [Datenblatt] P0,7 × (12 − 1) = 7,7, im Foto 0,705
FLEX_FINGER_B = 0.35             # [Datenblatt]
FLEX_FINGER_L = 2.5              # [Fotos des Moduls]
FLEX_LOCH_D = 1.0                # [Datenblatt] 2-ø1,0 ± 0,05
FLEX_LOCH_X = 4.75               # [Fotos des Moduls] Abstand 9,5 (Zeichnung: 10,0)
FLEX_LOCH_Y = -15.75             # [Fotos des Moduls]
FLEX_BAND_WINKEL = 111.0         # [Fotos des Moduls] das schwarze Band reicht vorn bis y = −21,08
LOETFLAECHE_Y = (-11.1, -12.55)  # [Fotos des Moduls] sichtbarer Teil der 12 Lötflächen hinter dem Ende des Folienkabels
LOETFLAECHE_B = 0.4              # [GESCHÄTZT]
# Rückseite: Stecker U1 (8 Kontakte im Raster 0,5, Klappbügel), Bauteile des Hintergrundlichts
U1_B = 8.7                       # [Fotos des Moduls] weißes Gehäuse
U1_Y = (5.4, 8.7)                # [Fotos des Moduls]
U1_BUEGEL_B = 9.7                # [Fotos des Moduls] schwarzer Klappbügel zur Stiftleiste hin
U1_BUEGEL_Y = 9.9                # [Fotos des Moduls]
U1_HOEHE = 1.6                   # [Fotos des Moduls] Seitenansicht
U1_RASTER = 0.5                  # [Fotos des Moduls] 8 Kontakte über 3,8 mm
U1_KONTAKT_Y = 3.8               # [Fotos des Moduls] Enden der Kontakte
U1_BLECH_X = 3.0                 # [Fotos des Moduls] Haltebleche an den Enden ab hier
BAUTEILE = {                     # [Fotos des Moduls] Lage (Mitte, Rückseite, von vorn gemessen) · [Norm] Größe 0603 und SOT-23
    'R3': (8.9, -0.45), 'R2': (6.8, -0.45), 'R1': (5.6, -6.75), 'C1': (3.45, -6.8), 'Q2': (8.45, -5.0)}
CHIP_L, CHIP_B = 1.6, 0.8        # [Norm] 0603, im Foto 1,6 lang mit 0,5 Lötfläche je Ende
CHIP_H_R, CHIP_H_C = 0.45, 0.8   # [Norm] Widerstand, Kondensator
VIAS = ((-14.3, 17.45), (8.25, 16.0), (12.4, 20.1), (14.75, 16.9), (12.75, 14.4), (-10.5, 20.75), (-16.5, 11.25), (-16.4, 8.9),
        (-16.75, -8.5), (16.5, 11.5), (17.0, -8.0), (-8.7, 7.7), (-8.7, 2.4))   # [Fotos des Moduls] Lage ungefähr
KREIS_HINTEN_D = 33.64           # [Fotos des Moduls] weißer Kreis im Aufdruck hinten
KREIS_HINTEN_Y = -1.03           # [Fotos des Moduls]

PINS = ('GND', 'VCC', 'SCL', 'SDA', 'RES', 'DC', 'CS', 'BLK')   # [Fotos des Moduls] von links nach rechts, Glas vorn, Stifte oben; GND hat das eckige Pad
PIN_TEXT = {'GND': 'Masse', 'VCC': '3,3–5 V', 'SCL': 'SPI-Takt', 'SDA': 'SPI-Daten', 'RES': 'Reset', 'DC': 'Daten/Befehl', 'CS': 'Chipauswahl', 'BLK': 'Hintergrundlicht'}
TEXTUR_PX_JE_MM = 40             # Lack: 1440 × 1760 Pixel
SUB = 6                          # Texel je Display-Pixel in Blender: R, G, B je 2 Spalten, die unterste Zeile ist die Schwarzmatrix
SUB_AUSGLEICH = SUB * SUB / (SUB // 3 * (SUB - 1))   # 3,6: so viel heller leuchten die Teilpixel, damit das Mittel stimmt
STAERKE = 2.2                    # Leuchtstärke der Bildfläche bei vollem Licht (AgX bleicht starkes Licht aus, Farben bleiben so satt)
LECK = 1 / 1100                  # [Datenblatt] Kontrast 1100 : 1 typ.: Schwarz lässt bei Licht etwas durch
LICHT_JE_STAERKE = 1.93e-3       # Watt der Flächenlampe je Einheit Leuchtstärke bei weißem Bild, echte Größe: in Cycles eingemessen, der Tisch davor wird so hell wie von der leuchtenden Fläche selbst

B2, H2 = PLATINE_BREITE / 2, PLATINE_HOEHE / 2
Z_OBEN = PLATINE_DICKE
Z_PAD = Z_OBEN + PAD_DICKE
Z_DRUCK = Z_OBEN + 0.03
Z_DRUCK_HINTEN = -0.03
KLEBER_DICKE = MODUL_DICKE - PLATINE_DICKE - GLAS_DICKE   # 0,5: in der Seitenansicht 0,4 bis 0,5
Z_LICHT = Z_OBEN + KLEBER_DICKE
Z_TFT = Z_LICHT + LICHT_DICKE
Z_CF = Z_TFT + TFT_GLAS
Z_POL = Z_CF + CF_GLAS
Z_GLAS = Z_POL + POL_DICKE
Z_BILD = Z_GLAS + 0.012          # Bildfläche knapp über dem Polfilter
STIFT_UNTER_KUNSTSTOFF = GESAMT_HOEHE - MODUL_DICKE - STIFTLEISTE_HOEHE   # 5,3
STEHHOEHE = STIFTLEISTE_HOEHE + STIFT_UNTER_KUNSTSTOFF                    # 7,8
LOECHER = {'LO': (-LOCH_X, LOCH_Y_OBEN), 'RO': (LOCH_X, LOCH_Y_OBEN), 'LU': (-LOCH_X, LOCH_Y_UNTEN), 'RU': (LOCH_X, LOCH_Y_UNTEN)}

def pin_x(platz): return (platz - (len(PINS) - 1) / 2) * PIN_RASTER   # platz 0 (GND) bis 7 (BLK), von links
def flex_x(nr): return (6.5 - nr) * FLEX_RASTER                       # Lötfläche 1 bis 12; 1 liegt bei +x (hinten links aufgedruckt)
def kehre_y(): return GLAS_MITTE_Y + LCD_UNTEN                         # hier verlässt das Folienkabel das Glas und biegt nach hinten

# ============================== Bildspeicher: 240 × 240, Farben ==============================
# Schrift im Bildspeicher: Inter (liegt Blender bei, SIL OFL 1.1), gerastert in Bild.text. Ersetzt die 5×7-Tafel der Modellsammlung (Herkunft ungeprüft).
_PY, _PX = (np.mgrid[0:PIXEL, 0:PIXEL].astype(np.float32) + 0.5)          # Pixelmitten
KREIS = np.hypot(_PX - PIXEL / 2, _PY - PIXEL / 2) <= PIXEL / 2              # sichtbare Pixel: der Kreis der aktiven Fläche

def farbe(c):
    """'#rrggbb' oder (r, g, b) in sRGB 0 bis 1 → Feld."""
    if isinstance(c, str): c = c.lstrip('#'); return np.array([int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)
    return np.asarray(c, dtype=np.float32)[:3]
def linear(s): s = np.asarray(s, dtype=np.float32); return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
def srgb(l): l = np.clip(np.asarray(l, dtype=np.float32), 0, None); return np.where(l <= 0.0031308, l * 12.92, 1.055 * np.power(l, 1 / 2.4) - 0.055)

class Bild:
    """Bildspeicher wie im Display: 240 × 240 Pixel in sRGB. (0, 0) liegt links oben, wenn die Stifte oben sind. Zu sehen ist nur der Kreis (KREIS)."""
    def __init__(s, grund='#000000'): s.feld = np.zeros((PIXEL, PIXEL, 3), dtype=np.float32); s.leeren(grund)
    def leeren(s, grund='#000000'): s.feld[:] = farbe(grund); return s
    def _setze(s, maske, f): s.feld[maske] = farbe(f); return s
    def pixel(s, x, y, f='#ffffff'):
        if 0 <= x < PIXEL and 0 <= y < PIXEL: s.feld[int(y), int(x)] = farbe(f)
        return s
    def flaeche(s, x, y, w, h, f='#ffffff'):
        s.feld[max(0, int(y)):max(0, int(y + h)), max(0, int(x)):max(0, int(x + w))] = farbe(f); return s
    def kreis(s, cx, cy, r, f='#ffffff', dicke=None):
        """Volle Scheibe, mit dicke ein Ring nach innen."""
        d = np.hypot(_PX - cx, _PY - cy); return s._setze((d <= r) if dicke is None else ((d <= r) & (d > r - dicke)), f)
    def bogen(s, cx, cy, r, dicke, von, bis, f='#ffffff'):
        """Ringstück von Winkel von bis bis, Grad, 0 oben, im Uhrzeigersinn."""
        d = np.hypot(_PX - cx, _PY - cy); w = (np.degrees(np.arctan2(_PX - cx, cy - _PY)) - von) % 360
        return s._setze((d <= r) & (d > r - dicke) & (w <= bis - von), f)
    def linie(s, x0, y0, x1, y1, f='#ffffff', dicke=1.0):
        dx, dy = x1 - x0, y1 - y0; L2 = dx * dx + dy * dy + 1e-9; t = np.clip(((_PX - x0) * dx + (_PY - y0) * dy) / L2, 0, 1)
        return s._setze(np.hypot(_PX - x0 - t * dx, _PY - y0 - t * dy) <= dicke / 2, f)
    def dreieck(s, a, b, c, f='#ffffff'):
        def seite(p, q): return (q[0] - p[0]) * (_PY - p[1]) - (q[1] - p[1]) * (_PX - p[0])
        e1, e2, e3 = seite(a, b), seite(b, c), seite(c, a)
        return s._setze(((e1 >= 0) & (e2 >= 0) & (e3 >= 0)) | ((e1 <= 0) & (e2 <= 0) & (e3 <= 0)), f)
    def farbkreis(s, cx, cy, r, dicke):
        """Ring mit allen Farbtönen: oben Rot, im Uhrzeigersinn über Gelb, Grün, Blau."""
        d = np.hypot(_PX - cx, _PY - cy); m = (d <= r) & (d > r - dicke); h = ((np.degrees(np.arctan2(_PX - cx, cy - _PY)) % 360) / 60.0)
        i = np.floor(h).astype(int) % 6; fr = h - np.floor(h); q, t = 1 - fr, fr; o, e = np.zeros_like(h), np.ones_like(h)
        rgb = np.select([i[..., None] == k for k in range(6)], [np.stack(v, -1) for v in ((e, t, o), (q, e, o), (o, e, t), (o, q, e), (t, o, e), (e, o, q))])
        s.feld[m] = rgb[m]; return s
    def text(s, t, x, y, gross=1, f='#ffffff'):
        """Text ab (x, y) links oben, Versalhöhe 7 · gross Pixel (so groß wie die frühere 5×7-Schrift). Schrift Inter, je Pixelmitte gerastert."""
        if not t: return s
        h = 7 * gross; vs, fs, L = BS.glyphen(t)
        P = np.array([(x + a * h, y + (0.5 - b) * h) for a, b in vs], dtype=np.float32)
        m = np.zeros((PIXEL, PIXEL), dtype=bool)
        for fl in fs:   # gerade-ungerade-Regel je Fläche (Flächen des Netzes überlappen nicht)
            q = P[fl]; x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
            x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, PIXEL), min(y1, PIXEL)
            if x0 >= x1 or y0 >= y1: continue
            X, Y = _PX[y0:y1, x0:x1], _PY[y0:y1, x0:x1]; innen = np.zeros(X.shape, dtype=bool)
            for (ax, ay), (bx, by) in zip(q, np.roll(q, -1, 0)):
                kreuzt = ((ay > Y) != (by > Y)) & (X < (bx - ax) * (Y - ay) / (by - ay + 1e-12) + ax)
                innen ^= kreuzt
            m[y0:y1, x0:x1] |= innen
        return s._setze(m, f)
    @staticmethod
    def breite(t, gross=1): return int(round(BS.glyphen(t)[2] * 7 * gross)) if t else 0

def bild_test():
    """Testbild für den runden Schirm: Farbkreis am Rand, Fadenkreuz, Pfeil nach oben, Schrift und die drei Grundfarben. Zeigt Lage, Farben und ob etwas gespiegelt ist."""
    a = Bild('#000000'); a.farbkreis(120, 120, 120, 14)
    a.kreis(120, 120, 104, '#ffffff', 1.5); a.kreis(120, 120, 76, '#3a4048', 1.0); a.kreis(120, 120, 40, '#3a4048', 1.0)
    a.linie(120, 20, 120, 220, '#3a4048', 1.0); a.linie(20, 120, 220, 120, '#3a4048', 1.0)
    a.dreieck((120, 26), (109, 45), (131, 45), '#ffffff')
    t = 'GC9A01'; b = Bild.breite(t, 3); a.flaeche(120 - b // 2 - 4, 92, b + 8, 30, '#000000'); a.text(t, 120 - b // 2, 96, 3, '#ffffff')
    t = '240x240'; b = Bild.breite(t, 2); a.flaeche(120 - b // 2 - 3, 128, b + 6, 20, '#000000'); a.text(t, 120 - b // 2, 131, 2, '#9aa3ad')
    for i, f in enumerate(('#ff0000', '#00ff00', '#0000ff')): a.flaeche(87 + i * 22, 162, 22, 16, f)
    return a

def bild_ring(anteil=0.62, text='KONTEXT', f='#2fd3ff'):
    """Eigenes Bild als Beispiel: Ringanzeige, Anteil 0 bis 1."""
    a = Bild('#05070a'); an = max(0.0, min(1.0, float(anteil)))
    a.bogen(120, 120, 114, 18, -135, 135, '#1c2733')
    if an > 0: a.bogen(120, 120, 114, 18, -135, -135 + 270 * an, f)
    z = f'{round(an * 100)}%'; a.text(z, 120 - Bild.breite(z, 6) // 2, 90, 6, '#ffffff')
    a.text(text, 120 - Bild.breite(text, 2) // 2, 150, 2, '#7d8a96'); return a

def bild_uhr(stunde=10, minute=10, sekunde=30):
    """Eigenes Bild als Beispiel: Zifferblatt."""
    a = Bild('#0b0e12')
    for i in range(60):
        w = math.radians(i * 6); lang = i % 5 == 0; r0 = 98 if lang else 108
        a.linie(120 + r0 * math.sin(w), 120 - r0 * math.cos(w), 120 + 114 * math.sin(w), 120 - 114 * math.cos(w), '#e8ecf0' if lang else '#59626c', 4 if lang else 1.5)
    hw = math.radians((stunde % 12 + minute / 60) * 30); mw = math.radians((minute + sekunde / 60) * 6); sw = math.radians(sekunde * 6)
    a.linie(120, 120, 120 + 58 * math.sin(hw), 120 - 58 * math.cos(hw), '#ffffff', 8)
    a.linie(120, 120, 120 + 90 * math.sin(mw), 120 - 90 * math.cos(mw), '#ffffff', 5)
    a.linie(120 - 20 * math.sin(sw), 120 + 20 * math.cos(sw), 120 + 100 * math.sin(sw), 120 - 100 * math.cos(sw), '#ff3b30', 2)
    a.kreis(120, 120, 6, '#ff3b30'); return a

def bild_datei(pfad):
    """Beliebiges Bild (PNG, JPG …): mittiges Quadrat, auf 240 × 240 gerechnet."""
    im = bpy.data.images.load(pfad, check_existing=False); w, h = im.size; p = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(p); flt = im.is_float; bpy.data.images.remove(im)
    p = p.reshape(h, w, 4)[::-1, :, :3]
    if flt: p = srgb(p)
    k = min(w, h); p = p[(h - k) // 2:(h - k) // 2 + k, (w - k) // 2:(w - k) // 2 + k]
    q = np.clip((np.arange(PIXEL) + 0.5) * k / PIXEL - 0.5, 0, k - 1); i0 = np.floor(q).astype(int); i1 = np.minimum(i0 + 1, k - 1); f = (q - i0).astype(np.float32)
    z = p[i0] * (1 - f)[:, None, None] + p[i1] * f[:, None, None]; z = z[:, i0] * (1 - f)[None, :, None] + z[:, i1] * f[None, :, None]
    b = Bild(); b.feld[:] = np.clip(z, 0, 1); return b

def als_bild(x):
    if x is None or (isinstance(x, str) and x in ('aus', 'schwarz')): return Bild('#000000')
    if isinstance(x, Bild): return x
    if isinstance(x, str):
        if x == 'test': return bild_test()
        if x == 'ring': return bild_ring()
        if x == 'uhr': return bild_uhr()
        if x in ('weiss', 'weiß'): return Bild('#ffffff')
        if x.startswith('#'): return Bild(x)
        return bild_datei(x)
    a = np.asarray(x); b = Bild(); b.feld[:] = a[..., :3] / (255.0 if a.dtype == np.uint8 else 1.0); return b

# ============================== Baukasten ==============================
def _glyphen(text, fett=0.0): return BS.glyphen(text, fett)   # Inter: Grundlinie b = −0,5, Versalhöhe 1, Anfang a = 0

class Druck(Netz):
    """Aufdruck als flache Geometrie auf der Höhe z. seite='vorn' liest man von +z, 'hinten' von −z (wie auf dem Foto der Rückseite)."""
    def __init__(s, name, z, mat='aufdruck', seite='vorn'): super().__init__(name); s.z = z; s.mat = mat; s.hinten = seite == 'hinten'
    def _vieleck(s, pts, mat=None):
        fl = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))
        if (fl < 0) != s.hinten: pts = pts[::-1]   # vorn gegen den Uhrzeigersinn, hinten umgekehrt: Die Fläche zeigt zum Betrachter
        s.flaeche([(x, y, s.z) for x, y in pts], mat or s.mat)
    def linie(s, pts, b=0.15):
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            d = Vector((x1 - x0, y1 - y0)); L = d.length
            if L < 1e-6: continue
            d /= L; n = Vector((-d.y, d.x)) * b / 2; e = d * b / 2
            s._vieleck([(x0 - e.x - n.x, y0 - e.y - n.y), (x1 + e.x - n.x, y1 + e.y - n.y), (x1 + e.x + n.x, y1 + e.y + n.y), (x0 - e.x + n.x, y0 - e.y + n.y)])
    def rahmen(s, x0, x1, y0, y1, b=0.15): s.linie([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], b)
    def kreis(s, cx, cy, r, b=0.15, seg=200):
        for j in range(seg):
            a0, a1 = 2 * math.pi * j / seg, 2 * math.pi * (j + 1) / seg; ra, ri = r + b / 2, r - b / 2
            s._vieleck([(cx + ri * math.cos(a0), cy + ri * math.sin(a0)), (cx + ra * math.cos(a0), cy + ra * math.sin(a0)), (cx + ra * math.cos(a1), cy + ra * math.sin(a1)), (cx + ri * math.cos(a1), cy + ri * math.sin(a1))])
    def scheibe(s, cx, cy, r, mat=None, seg=24): s._vieleck([(cx + r * math.cos(2 * math.pi * j / seg), cy + r * math.sin(2 * math.pi * j / seg)) for j in range(seg)], mat)
    def text(s, t, x, y, h, richtung=(1, 0), breite=1.0, fett=0.0, anker='mitte', laenge=None):
        """richtung: Leserichtung im Modell. anker: 'anfang', 'mitte' oder 'ende' liegt auf (x, y). laenge: Breite in mm, wie im Foto gemessen."""
        vs, fs, L = _glyphen(t, fett)
        if laenge: breite = laenge / (L * h)
        a_ref = {'anfang': 0.0, 'mitte': L / 2, 'ende': L}[anker]
        d = Vector(richtung).normalized(); u = Vector((d.y, -d.x)) if s.hinten else Vector((-d.y, d.x))
        o = len(s.v); i = s._i(s.mat)
        for a, b in vs:
            p = Vector((x, y)) + d * ((a - a_ref) * breite * h) + u * (b * h); s.v.append((p.x, p.y, s.z))
        for f in fs: s.f.append([o + k for k in f]); s.m.append(i)

def _ecken(pts, radien, seg=6):
    """Vieleck mit gerundeten Ecken (Radius je Ecke, außen und innen)."""
    out = []; n = len(pts)
    for i in range(n):
        p = Vector(pts[i]); a = Vector(pts[i - 1]); b = Vector(pts[(i + 1) % n]); r = radien[i]
        if r <= 0: out.append((p.x, p.y)); continue
        v1, v2 = (a - p).normalized(), (b - p).normalized(); phi = math.acos(max(-1.0, min(1.0, v1.dot(v2))))
        d = r / math.tan(phi / 2); A = p + v1 * d; Bp = p + v2 * d; c = p + (v1 + v2).normalized() * (r / math.sin(phi / 2))
        a0 = math.atan2(A.y - c.y, A.x - c.x); a1 = math.atan2(Bp.y - c.y, Bp.x - c.x); da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        out += [(c.x + r * math.cos(a0 + da * k / seg), c.y + r * math.sin(a0 + da * k / seg)) for k in range(seg + 1)]
    return out

def umriss_platine():
    """Umriss gegen den Uhrzeigersinn: vier Fasen, unten die Kerbe."""
    F, KB, KT = FASE, KERBE_BREITE / 2, KERBE_TIEFE
    P = [(-B2 + F, -H2), (-KB, -H2), (-KB, -H2 + KT), (KB, -H2 + KT), (KB, -H2), (B2 - F, -H2), (B2, -H2 + F), (B2, H2 - F), (B2 - F, H2), (-B2 + F, H2), (-B2, H2 - F), (-B2, -H2 + F)]
    R = [FASE_RUND, 0.15, KERBE_RUND, KERBE_RUND, 0.15, FASE_RUND, FASE_RUND, FASE_RUND, FASE_RUND, FASE_RUND, FASE_RUND, FASE_RUND]
    return _ecken(P, R)

def auf_platine(x, y, rand=0.0):
    """Liegt (x, y) auf der Platine, mindestens rand vom Rand entfernt? Für Felder (numpy) und einzelne Punkte."""
    ax, ay = np.abs(x), np.abs(y)
    innen = (ax <= B2 - rand) & (ay <= H2 - rand) & (ax + ay <= B2 + H2 - FASE - rand * math.sqrt(2))
    return innen & ~((ax < KERBE_BREITE / 2 + rand) & (y < -H2 + KERBE_TIEFE + rand))

def _bogen_pts(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]

def umriss_glas(R, unten, innen=0.0, n=180):
    """Kreis mit Lasche unten (Hintergrundlicht und TFT-Glas), gegen den Uhrzeigersinn, in mm ab der Mitte der aktiven Fläche.
    Die Seiten der Lasche laufen schräg nach innen (Zeichnung: oben 15,84, unten 12,96 breit), zwischen Kreis und Lasche eine Kehle."""
    S = Vector((LASCHE_OBEN_B / 2 - innen, LASCHE_OBEN_Y)); U = Vector((LASCHE_UNTEN_B / 2 - innen, LICHT_UNTEN)); d = (U - S).normalized()
    sd = S.dot(d); t = -sd + math.sqrt(max(0.0, sd * sd - S.length_squared + R * R)); P = S + d * t   # Schnittpunkt der Seite mit dem Kreis, gleich über der Schulter
    u = (unten - S.y) / d.y; Ub = S + d * u                                                              # Seite auf Höhe der Unterkante
    wP = math.atan2(P.y, P.x); k = LASCHE_KEHLE; A = Vector((R * math.cos(wP + k / R), R * math.sin(wP + k / R))); Bk = P + d * k
    rechts = []
    for i in range(7):   # Kehle als Bézier von der Seite zum Kreis
        q = i / 6; rechts.append(tuple((1 - q) ** 2 * Bk + 2 * (1 - q) * q * P + q * q * A))
    oben = [(R * math.cos(w), R * math.sin(w)) for w in np.linspace(wP + k / R, math.pi - wP - k / R, n)[1:-1]]
    links = [(-x, y) for x, y in reversed(rechts)]
    unten_ecken = _ecken([(-Ub.x, Ub.y), (Ub.x, Ub.y), tuple(Bk), (-Bk.x, Bk.y)], [0.3, 0.3, 0, 0], 5)
    # unten_ecken: links unten, rechts unten (gerundet), dann die Kehlenpunkte als Anschluss
    ul = unten_ecken[:6]; ur = unten_ecken[6:12]
    return ul + ur + rechts + oben + links

def lasche_x(y, innen=0.0):
    """Halbe Breite der Lasche auf Höhe y (unterhalb der Kehle)."""
    S = Vector((LASCHE_OBEN_B / 2 - innen, LASCHE_OBEN_Y)); U = Vector((LASCHE_UNTEN_B / 2 - innen, LICHT_UNTEN)); d = (U - S).normalized()
    return S.x + d.x * (y - S.y) / d.y

def _ring(n, cx, cy, ra, ri, mat='zinn', eckig=False, seg=48, d=PAD_DICKE):
    """Durchkontaktierter Ring: oben und unten Lötauge, im Loch die Hülse. Eckig für GND."""
    v, f = [], []
    for j in range(seg):
        ph = 2 * math.pi * j / seg; c, si = math.cos(ph), math.sin(ph)
        if eckig: q = ra * 0.96 / max(abs(c), abs(si)); ax, ay = q * c, q * si
        else: ax, ay = ra * c, ra * si
        kr = 1 - 0.05 / ra
        v += [(cx + ax, cy + ay, Z_OBEN - 0.005), (cx + ax, cy + ay, Z_OBEN + d * 0.5), (cx + ax * kr, cy + ay * kr, Z_OBEN + d), (cx + (ri + 0.05) * c, cy + (ri + 0.05) * si, Z_OBEN + d), (cx + ri * c, cy + ri * si, Z_OBEN - 0.04),
              (cx + ri * c, cy + ri * si, 0.04), (cx + (ri + 0.05) * c, cy + (ri + 0.05) * si, -d), (cx + ax * kr, cy + ay * kr, -d), (cx + ax, cy + ay, 0.005)]
    k = 9
    for j in range(seg):
        for i in range(k - 1): f.append((j * k + i, j * k + i + 1, ((j + 1) % seg) * k + i + 1, ((j + 1) % seg) * k + i))
    n.dazu(_bm(v, f), mat)

def _prisma(n, poly, z0, z1, oben, seite, unten=None, r=0.0, seg=1, winkel=35):
    """Vieleck von z0 bis z1, Deckfläche mit eigenem Material (Glas: oben schwarz, an der Kante hell)."""
    k = len(poly); v = [(a, b, z0) for a, b in poly] + [(a, b, z1) for a, b in poly]
    bm = _bm(v, [tuple(range(k - 1, -1, -1)), tuple(range(k, 2 * k))] + [(j, (j + 1) % k, k + (j + 1) % k, k + j) for j in range(k)])
    _kanten(bm, r, seg, winkel); bm.normal_update()
    n.dazu(bm, seite, wahl=lambda fa: oben if fa.normal.z > 0.98 else ((unten or seite) if fa.normal.z < -0.98 else seite))

def _band(pfad, breite, dicke, ab=0.0):
    """Band quer zu x entlang eines Pfads (y, z) mit Bogenlänge: Punkte, Flächen und (x, s) je Punkt für die Textur. Der Pfad ist die Innenseite, außen liegt +dicke."""
    P = [Vector(p) for p in pfad]; L = [0.0]
    for a, b in zip(P, P[1:]): L.append(L[-1] + (b - a).length)
    v, uv, f = [], [], []; N = len(P)
    for i, p in enumerate(P):
        t = (P[min(i + 1, N - 1)] - P[max(i - 1, 0)]).normalized(); no = Vector((t.y, -t.x)); w = breite(i, L[i]) / 2
        for sx, off in ((-1, ab + dicke), (1, ab + dicke), (1, ab), (-1, ab)):
            q = p + no * off; v.append((sx * w, q.x, q.y)); uv.append((sx * w, L[i]))
    for i in range(N - 1):
        for j in range(4): f.append((i * 4 + j, i * 4 + (j + 1) % 4, (i + 1) * 4 + (j + 1) % 4, (i + 1) * 4 + j))
    f.append((0, 1, 2, 3)); f.append(tuple((N - 1) * 4 + j for j in range(3, -1, -1)))
    return v, f, uv, L[-1]

def flex_pfad():
    """Weg des Folienkabels (Innenseite, y und z): aufs Glas gebondet, an der Kante des Glases in einer U-Biegung durch die Kerbe nach hinten, hinten flach bis zum Ende."""
    yk = kehre_y(); r = Z_CF / 2; zc = r
    pts = [(GLAS_MITTE_Y + FLEX_AN_Y, Z_CF), (yk + 0.0001, Z_CF)]
    for i in range(1, 32): a = math.pi / 2 + math.pi * i / 32; pts.append((yk + r * math.cos(a), zc + r * math.sin(a)))
    for i in range(0, 13): pts.append((yk + (FLEX_ENDE_Y - yk) * i / 12, 0.0))
    return pts

# ============================== Materialien ==============================
def _bahnen_hinten():
    """Leiterbahnen der Rückseite, nach dem Foto soweit erkennbar (im Lack nur schwach zu sehen), Weg geschätzt: Stifte zu U1 und weiter zum Folienkabel, Masse außen, Hintergrundlicht über Q2."""
    T = []
    def t(b, *pts): T.append((b, pts))
    for i in range(len(PINS)):
        x = pin_x(i); xu = (i - 3.5) * U1_RASTER
        t(0.25, (x, PIN_Y), (x, 16.6), (xu * 2.4, 11.6), (xu, 9.6), (xu, 4.4))
        t(0.22, (xu, 3.8), (xu, 0.6), (xu * 1.7, -1.6), (xu * 1.7, -9.0), (xu * 1.1, -10.6))
    t(0.4, (pin_x(0), PIN_Y), (-8.0, 18.2), (-8.0, -9.6), (-6.6, -10.6))
    t(0.3, (pin_x(1), PIN_Y), (-6.6, 18.6), (-6.6, -8.6), (-5.4, -10.2))
    t(0.25, (pin_x(7), PIN_Y), (11.2, 17.6), (11.2, 1.8), (8.9, 0.6))
    t(0.25, (8.9, -1.5), (8.9, -3.7)); t(0.25, (6.8, -1.5), (6.8, -3.3), (7.5, -3.8))
    t(0.25, (8.45, -6.2), (8.45, -8.2), (4.6, -10.0), (flex_x(2), -10.9)); t(0.25, (5.6, -8.0), (5.6, -9.4), (flex_x(3), -10.9)); t(0.25, (3.45, -8.0), (3.45, -9.8))
    return T

def _lack_texturen(seite, px):
    W, H = int(PLATINE_BREITE * px), int(PLATINE_HOEHE * px)
    name_f, name_n = f'TFT_Lack_{seite}_Farbe_{px}', f'TFT_Lack_{seite}_Normalen_{px}'
    if name_f in bpy.data.images and name_n in bpy.data.images: return bpy.data.images[name_f], bpy.data.images[name_n]
    X = ((np.arange(W, dtype=np.float32) + 0.5) / px - B2)[None, :]; Y = ((np.arange(H, dtype=np.float32) + 0.5) / px - H2)[:, None]
    h = np.full((H, W), 0.55, dtype=np.float32)   # Kupferfläche unter dem Lack
    def bereich(x0, x1, y0, y1):
        i0 = max(0, int((x0 + B2) * px)); i1 = min(W, int((x1 + B2) * px) + 2); j0 = max(0, int((y0 + H2) * px)); j1 = min(H, int((y1 + H2) * px) + 2)
        if i0 >= i1 or j0 >= j1: return None
        return (j0, j1, i0, i1), X[:, i0:i1], Y[j0:j1, :]
    def strecke(a, b, breite, hoehe, kleiner, weich=0.06):
        m = breite / 2 + weich + 0.02; r = bereich(min(a[0], b[0]) - m, max(a[0], b[0]) + m, min(a[1], b[1]) - m, max(a[1], b[1]) + m)
        if r is None: return
        sl, Xs, Ys = r; dx, dy = b[0] - a[0], b[1] - a[1]; L2 = dx * dx + dy * dy + 1e-9
        t = np.clip(((Xs - a[0]) * dx + (Ys - a[1]) * dy) / L2, 0, 1); d = np.hypot(Xs - a[0] - t * dx, Ys - a[1] - t * dy)
        k = np.clip((breite / 2 + weich - d) / (2 * weich), 0, 1); k = k * k * (3 - 2 * k)
        z = h[sl[0]:sl[1], sl[2]:sl[3]]; z[:] = np.minimum(z, hoehe + (1 - k) * (1 - hoehe)) if kleiner else np.maximum(z, hoehe * k)
    T = _bahnen_hinten() if seite == 'unten' else []
    for b, pts in T:
        for a, c in zip(pts, pts[1:]): strecke(a, c, b + 0.24, 0.3, True)
    for x, y in LOECHER.values(): strecke((x, y), (x, y), HOF_D, 0.0, True)
    for i in range(len(PINS)): strecke((pin_x(i), PIN_Y), (pin_x(i), PIN_Y), PAD_D + 0.5, 0.0, True)
    for b, pts in T:
        for a, c in zip(pts, pts[1:]): strecke(a, c, b, 1.0, False)
    for x, y in VIAS:   # abgedeckte Durchkontaktierung: Wulst mit dunkler Mitte
        strecke((x, y), (x, y), 0.62, 1.0, False); strecke((x, y), (x, y), 0.3, 0.0, True, weich=0.04)
    h *= auf_platine(X, Y, 0.3).astype(np.float32)   # kein Kupfer am Rand, auch an Fasen und Kerbe
    rng = np.random.default_rng(384)
    def rauschen(raster, stark):
        k = rng.random((H // raster + 2, W // raster + 2), dtype=np.float32)
        yi, xi = np.arange(H, dtype=np.float32) / raster, np.arange(W, dtype=np.float32) / raster
        y0, x0 = yi.astype(int), xi.astype(int); fy, fx = (yi - y0)[:, None], (xi - x0)[None, :]
        a = k[y0][:, x0] * (1 - fx) + k[y0][:, x0 + 1] * fx; b = k[y0 + 1][:, x0] * (1 - fx) + k[y0 + 1][:, x0 + 1] * fx
        return (a * (1 - fy) + b * fy - 0.5) * stark
    h2 = h + rauschen(max(4, px // 6), 0.05) + rauschen(max(2, px // 20), 0.02)
    for _ in range(2): h2[1:-1, 1:-1] = (h2[1:-1, 1:-1] * 4 + h2[:-2, 1:-1] + h2[2:, 1:-1] + h2[1:-1, :-2] + h2[1:-1, 2:]) / 8
    gy, gx = np.gradient(h2); k = 0.035 * px * 0.3
    nx, ny = -gx * k, -gy * k; n = np.sqrt(nx * nx + ny * ny + 1); nz = 1 / n; nx /= n; ny /= n
    # Grundfarbe (sRGB) so gewählt, dass der Lack im Fotostudio wie im Foto aussieht (#234b75 über Kupfer); ohne Kupfer dunkler, Bahnen eine Spur heller
    q = np.clip(h / 0.55, 0, 1)[..., None]; bahn = np.clip((h - 0.55) / 0.45, 0, 1)[..., None]
    dunkel, mitte, hell = (np.array(c, dtype=np.float32) for c in ((0.026, 0.088, 0.19), (0.042, 0.142, 0.262), (0.058, 0.172, 0.305)))
    fb = dunkel * (1 - q) + mitte * q; fb = fb * (1 - bahn) + hell * bahn
    def bild(name, pix, srgb_):
        im = bpy.data.images.new(name, W, H, alpha=False); im.colorspace_settings.name = 'sRGB' if srgb_ else 'Non-Color'
        im.pixels.foreach_set(np.concatenate((pix, np.ones((H, W, 1), dtype=np.float32)), axis=-1).astype(np.float32).ravel()); im.update(); im.pack(); return im
    return bild(name_f, fb, True), bild(name_n, np.stack((nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5), axis=-1), False)

def _flex_textur(L, W, s_kante, s_hinten, px=40):
    """Folienkabel: Bernstein, 12 Bahnen im Raster 0,7 bis zu den Fingern am Ende, daneben das Masse-Gitter (dunkle Punkte), zwei lange Bahnen quer."""
    name = f'TFT_Flex_{px}'
    if name in bpy.data.images: return bpy.data.images[name]
    Wp, Hp = int(W * px), int(L * px); x = ((np.arange(Wp) + 0.5) / px - W / 2)[None, :]; s = ((np.arange(Hp) + 0.5) / px)[:, None]
    grund = np.array((0.30, 0.135, 0.05), dtype=np.float32); kupfer = np.array((0.58, 0.37, 0.14), dtype=np.float32); finger = np.array((0.74, 0.58, 0.3), dtype=np.float32); gitter = np.array((0.12, 0.06, 0.03), dtype=np.float32)
    fb = np.tile(grund, (Hp, Wp, 1))
    hinten = s > s_hinten
    gm = hinten & (np.abs(x) > 4.4) & (np.hypot((x + 10) % 0.28 - 0.14, s % 0.28 - 0.14) < 0.085)   # Masse als Gitter: dunkle Punkte (Foto)
    fb[np.broadcast_to(gm, (Hp, Wp))] = gitter
    zw = hinten & (np.abs(x) < 4.4) & (s < L - FLEX_FINGER_L - 0.3) & (s > s_hinten + 1.2); fb[np.broadcast_to(zw, (Hp, Wp))] *= 0.55   # zwischen den Bahnen dunkel abgedeckt
    biegung = (s > s_kante - 0.2) & (s < s_hinten + 0.4); fb[np.broadcast_to(biegung, (Hp, Wp))] *= 0.45   # in der Biegung dunkel, die Bahnen glänzen (Foto vorn)
    for nr in range(1, 13):
        xb = flex_x(nr); schraeg = xb + 0.55 * np.clip(s - s_kante, 0, s_hinten - s_kante)   # im Foto laufen die Bahnen in der Biegung schräg
        m = biegung & (np.abs(x - schraeg) < 0.14); fb[np.broadcast_to(m, (Hp, Wp))] = kupfer
        m = (np.abs(x - xb) < 0.14) & (s > L - FLEX_FINGER_L - 0.9); fb[np.broadcast_to(m, (Hp, Wp))] = kupfer * 0.85
        m = (np.abs(x - xb) < FLEX_FINGER_B / 2) & (s > L - FLEX_FINGER_L); fb[np.broadcast_to(m, (Hp, Wp))] = finger
    for yq, xa, xb_ in ((-17.25, 2.4, -4.3), (-18.1, 1.9, -5.3)):   # zwei lange Bahnen quer, hinten (Foto)
        sq = s_hinten + (yq - kehre_y()); m = hinten & (np.abs(s - sq) < 0.11) & (x <= max(xa, xb_)) & (x >= min(xa, xb_)); fb[np.broadcast_to(m, (Hp, Wp))] = kupfer
    rand = (np.abs(x) > W / 2 - 0.12); fb[np.broadcast_to(rand, (Hp, Wp))] *= 0.7
    im = bpy.data.images.new(name, Wp, Hp, alpha=False); im.colorspace_settings.name = 'sRGB'
    im.pixels.foreach_set(np.concatenate((fb, np.ones((Hp, Wp, 1), dtype=np.float32)), axis=-1).astype(np.float32).ravel()); im.update(); im.pack(); return im

def _materialien(px):
    M = {}
    for sch, name in (('oben', 'TFT_Lack_Oben'), ('unten', 'TFT_Lack_Unten')):
        m = bpy.data.materials.get(name)
        if not m:
            m, nt, p = BS.material(name); BS.setze(p, rau=0.38, coat=0.06, coat_rau=0.2, spec=0.18)
            fa, no = _lack_texturen(sch, px)
            tf = nt.nodes.new('ShaderNodeTexImage'); tf.image = fa; nt.links.new(tf.outputs['Color'], p.inputs['Base Color'])
            tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = no; nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = 1.0
            nt.links.new(tn.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], p.inputs['Normal'])
        M['lack_' + sch] = m
    M['fr4'], _ = _m('TFT_FR4_Kante', farbe=BS.rgb('#5e5c4c'), rau=0.62)
    M['zinn'], nt = _m('TFT_Zinn', farbe=BS.rgb('#c2c2be'), metall=1.0, rau=0.18)
    if nt: _noise_bump(M['zinn'], nt, skala=5200.0, staerke=0.3, abstand=0.00004, rau=(0.1, 0.26))
    M['stift'], nt = _m('TFT_Stift', farbe=BS.rgb('#d6d7d4'), metall=1.0, rau=0.27)
    if nt: _noise_bump(M['stift'], nt, skala=6000.0, staerke=0.1, abstand=0.000006, rau=(0.22, 0.34))
    M['schwarz'], nt = _m('TFT_Kunststoff', farbe=BS.rgb('#0e0e10'), rau=0.5, spec=0.4)
    if nt: _noise_bump(M['schwarz'], nt, skala=7000.0, staerke=0.12, abstand=0.00001)
    M['pol'], nt = _m('TFT_Polfilter', farbe=BS.rgb('#050506'), rau=0.34, spec=0.24)   # entspiegelt: matter Schimmer wie im Foto, schräg nicht grau
    if nt: _noise_bump(M['pol'], nt, skala=900.0, staerke=0.006, abstand=0.00001, rau=(0.31, 0.37))
    M['pol_seite'], _ = _m('TFT_Polfilter_Kante', farbe=BS.rgb('#0c0c0d'), rau=0.4)
    M['cf'], _ = _m('TFT_Glasrand', farbe=BS.rgb('#08090a'), rau=0.1, spec=0.4)
    M['glaskante'], _ = _m('TFT_Glaskante', farbe=BS.rgb('#7f8b86'), rau=0.32, spec=0.45)
    M['glasseite'], _ = _m('TFT_Glas_Seite', farbe=BS.rgb('#4b5552'), rau=0.2, spec=0.45)
    M['tft'], _ = _m('TFT_Glas_Lasche', farbe=BS.rgb('#0d1012'), rau=0.15, spec=0.4)
    M['rahmen'], _ = _m('TFT_Licht_Rahmen', farbe=BS.rgb('#c9ccd0'), metall=0.85, rau=0.32)
    M['rahmen_oben'], _ = _m('TFT_Licht_Oben', farbe=BS.rgb('#1c1e21'), rau=0.45, spec=0.35)   # Oberseite des Hintergrundlichts um das Glas: dunkles Band, im Foto nur die Kanten hell
    M['schaum'], _ = _m('TFT_Schaumband', farbe=BS.rgb('#0b0b0c'), rau=0.9, spec=0.2)
    M['band_blau'], _ = _m('TFT_Band_Blau', farbe=BS.rgb('#0c1736'), rau=0.35, spec=0.3)
    M['treiber_blau'], _ = _m('TFT_Treiber_Blau', farbe=BS.rgb('#1b3c98'), rau=0.5, spec=0.15)
    M['flex_band'], _ = _m('TFT_Flex_Band', farbe=BS.rgb('#0c0c0e'), rau=0.5, spec=0.25)
    M['flex_kupfer'], _ = _m('TFT_Flex_Kupfer', farbe=BS.rgb('#7a5530'), metall=0.7, rau=0.4)
    M['flex_loch'], _ = _m('TFT_Flex_Loch', farbe=BS.rgb('#0f2443'), rau=0.4)
    M['aufdruck'], _ = _m('TFT_Aufdruck', farbe=BS.rgb('#f2f2ee'), rau=0.7, spec=0.3)
    M['flex_druck'], _ = _m('TFT_Flex_Druck', farbe=BS.rgb('#f4f1ea'), rau=0.6, spec=0.3)
    M['u1_weiss'], _ = _m('TFT_U1_Gehaeuse', farbe=BS.rgb('#efefea'), rau=0.45, spec=0.35)
    M['u1_schwarz'], _ = _m('TFT_U1_Buegel', farbe=BS.rgb('#141416'), rau=0.4, spec=0.4)
    M['u1_blech'], _ = _m('TFT_U1_Blech', farbe=BS.rgb('#cfd1d3'), metall=1.0, rau=0.3)
    M['gold'], _ = _m('TFT_Gold', farbe=BS.rgb('#e3c58a'), metall=1.0, rau=0.28)
    M['chip_koerper'], _ = _m('TFT_Widerstand', farbe=BS.rgb('#17171a'), rau=0.42)
    M['chip_ende'], _ = _m('TFT_Bauteil_Enden', farbe=BS.rgb('#cdcdc8'), metall=1.0, rau=0.3)
    M['keramik'], _ = _m('TFT_Keramik', farbe=BS.rgb('#6b5749'), rau=0.5, spec=0.4)
    M['sot'], _ = _m('TFT_SOT23', farbe=BS.rgb('#141518'), rau=0.55, spec=0.3)
    m = bpy.data.materials.get('TFT_Flex')
    if not m:
        m, nt, p = BS.material('TFT_Flex'); BS.setze(p, rau=0.5, spec=0.25)
        L = flex_laenge(); te = nt.nodes.new('ShaderNodeTexImage'); te.image = _flex_textur(L[0], FLEX_BREITE, L[1], L[2])
        nt.links.new(te.outputs['Color'], p.inputs['Base Color'])
    M['flex'] = m
    return M

def flex_laenge():
    """Länge des Folienkabels, Bogenlänge an der Kante des Glases und am Anfang der Rückseite."""
    P = [Vector(p) for p in flex_pfad()]; L = [0.0]
    for a, b in zip(P, P[1:]): L.append(L[-1] + (b - a).length)
    yk = kehre_y(); i_k = next(i for i, p in enumerate(P) if p.x <= yk + 0.001); i_h = next(i for i, p in enumerate(P) if i > i_k and p.y <= 0.0001)
    return L[-1], L[i_k], L[i_h]

def _bild_material(name):
    """Jedes Display hat seinen eigenen Bildspeicher und sein eigenes Leuchten."""
    m, nt, p = BS.material(name + '_TFT_Bild'); BS.setze(p, farbe=BS.rgb('#050506'), rau=0.34, spec=0.24)
    _noise_bump(m, nt, skala=900.0, staerke=0.006, abstand=0.00001, rau=(0.31, 0.37))   # wie der Polfilter: ausgeschaltet ist keine Grenze zu sehen
    sub = _SUB[0]   # Texel je Pixel: SUB in Blender-Bildern, 1 für die .glb der Werkbank
    im = bpy.data.images.new(name + '_TFT_Pixel', PIXEL * sub, PIXEL * sub, alpha=False); im.colorspace_settings.name = 'sRGB'
    im.pixels.foreach_set(np.tile(np.array((0.0, 0.0, 0.0, 1.0), dtype=np.float32), PIXEL * sub * PIXEL * sub)); im.update(); im.pack()
    te = nt.nodes.new('ShaderNodeTexImage'); te.image = im; te.name = 'Pixel'; nt.links.new(te.outputs['Color'], p.inputs['Emission Color'])
    p.inputs['Emission Strength'].default_value = 0.0
    m['tft_bild'] = True; m['tft_licht'] = 1.0; m['tft_staerke'] = STAERKE; m['tft_k'] = SUB_AUSGLEICH if sub > 1 else 1.0
    return m

def _treiber(fc_ziel, pfad, ausdruck, var):
    """Treiber mit einfachem Ausdruck (läuft ohne Python-Freigabe). var: (Name, ID-Typ, ID, Pfad)."""
    fc = fc_ziel.driver_add(pfad); d = fc.driver; d.type = 'SCRIPTED'
    for nm, typ, idb, dp in var:
        v = d.variables.new(); v.name = nm; v.type = 'SINGLE_PROP'; v.targets[0].id_type = typ; v.targets[0].id = idb; v.targets[0].data_path = dp
    d.expression = ausdruck
    return fc

# ============================== Griffe ==============================
class Griffe:
    """Alle Griffe eines Displays. Aus einem .blend wieder herstellbar: griffe_von(wurzel)."""
    def __init__(s, wurzel):
        s.wurzel = wurzel; s.massstab = wurzel.get('tft_massstab', 1.0); s.teile = {}; s.pins = {}; s.anker = {}; s.material = None; s.leinwand = None; s.lampe = None; s.bild = Bild()
    def pin(s, name, wo='oben'):
        """Weltort eines Stifts: wo = 'oben' (Stummel vorn über der Lötstelle) oder 'spitze' (Stiftende hinten). Namen wie aufgedruckt: GND VCC SCL SDA RES DC CS BLK."""
        k = str(name).upper().replace('PIN_', '')
        if 'PIN_' + k not in s.pins: raise KeyError(f'Stift {name!r} gibt es nicht: {" ".join(PINS)}')
        bpy.context.view_layer.update(); return s.pins['PIN_' + k][wo].matrix_world.translation.copy()
    def ort(s, name):
        """Weltort eines Ankers: ANZEIGE, TREIBER, FOLIENKABEL, U1, Q2, R1, R2, R3, C1, LOCH_LO … LOCH_RU, MARKE_GND …"""
        bpy.context.view_layer.update(); return s.anker[name].matrix_world.translation.copy()
    def pixel_ort(s, x, y):
        """Weltort eines Pixels auf dem Glas: (0, 0) links oben, wenn die Stifte oben sind."""
        bpy.context.view_layer.update(); a = AKTIV_D / PIXEL
        return s.wurzel.matrix_world @ (Vector((-AKTIV_D / 2 + (x + 0.5) * a, GLAS_MITTE_Y + AKTIV_D / 2 - (y + 0.5) * a, Z_BILD)) * MM)

def griffe_von(wurzel):
    g = Griffe(wurzel)
    for ob in wurzel.children_recursive:
        if 'tft_teil' in ob: g.teile[ob['tft_teil']] = ob
        if 'tft_anker' in ob: g.anker[ob['tft_anker']] = ob
        if 'tft_pin' in ob: g.pins.setdefault(ob['tft_pin'], {'platz': ob['tft_platz'], 'aufdruck': ob['tft_aufdruck']})[ob['tft_ort']] = ob
        if 'tft_lampe' in ob: g.lampe = ob
        if ob.type == 'MESH':
            for sl in ob.material_slots:
                m = sl.material
                if m and m.get('tft_bild'): g.material = m; g.leinwand = m.node_tree.nodes['Pixel'].image
    return g

def textur(feld, sub=SUB):
    """Bild (sRGB, Zeile 0 oben) als Leuchtbild mit Teilpixeln: je Pixel sub × sub Texel, Rot, Grün, Blau nebeneinander, unten die Schwarzmatrix."""
    if sub <= 1: big = feld
    else:
        big = np.repeat(np.repeat(feld, sub, 0), sub, 1); spalte = np.tile(np.repeat(np.arange(3), sub // 3), PIXEL); zeile = np.tile((np.arange(sub) < sub - 1).astype(np.float32), PIXEL)
        big = big * np.stack([(spalte == c).astype(np.float32) for c in range(3)], -1)[None, :, :] * zeile[:, None, None]
    return np.concatenate((big, np.ones((*big.shape[:2], 1), dtype=np.float32)), axis=-1)[::-1]   # Blender legt Zeile 0 nach unten

def zeige(g, bild=None):
    """Bild aufs Display (siehe als_bild). Ohne Angabe bleibt, was war. Die Lampe nimmt Farbe und Helligkeit des Bilds an."""
    if bild is not None: g.bild = als_bild(bild)
    sub = g.leinwand.size[0] // PIXEL
    g.leinwand.pixels.foreach_set(textur(np.clip(g.bild.feld, 0, 1), sub).ravel()); g.leinwand.update()
    if g.lampe:
        f = linear(np.clip(g.bild.feld, 0, 1))[KREIS]; m = f.mean(axis=0); lum = float(0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2])
        g.lampe.data.color = tuple(float(c) for c in (m / m.max() if m.max() > 1e-6 else np.ones(3)))
        g.lampe.data['tft_basis'] = LICHT_JE_STAERKE * max(lum, LECK) * g.massstab ** 2
        g.lampe.data.update_tag()
    bpy.context.view_layer.update()

def licht(g, an=True, frame=None, weich=False):
    """Hintergrundlicht (BLK): True/False oder Helligkeit 0 bis 1 wie mit PWM an BLK. Mit frame als Keyframe, hart schaltend; weich=True blendet über."""
    w = (1.0 if an else 0.0) if isinstance(an, bool) else max(0.0, min(1.0, float(an)))
    g.material['tft_licht'] = w
    if frame is not None: g.material.keyframe_insert('["tft_licht"]', frame=frame); _kurven(g.material, 'LINEAR' if weich else 'CONSTANT')
    g.material.update_tag(); bpy.context.view_layer.update()   # ohne update_tag rechnen die Treiber erst beim nächsten Bild neu

_handler = []
def film(g, fn):
    """Inhalt je Filmbild: fn(bildnummer) gibt ein Bild zurück (oder None: bleibt). Läuft auch beim Spulen."""
    def h(S, *_):
        b = fn(S.frame_current)
        if b is not None: zeige(g, b)
    bpy.app.handlers.frame_change_pre.append(h); _handler.append(h); h(bpy.context.scene); return h

# ============================== Das Modul ==============================
def _platine_daten():
    cu = bpy.data.curves.new('tmp', 'CURVE'); cu.dimensions = '2D'; cu.fill_mode = 'BOTH'; cu.extrude = PLATINE_DICKE / 2; cu.resolution_u = 1
    def spline(pts):
        sp = cu.splines.new('POLY'); sp.points.add(len(pts) - 1)
        for p, (x, y) in zip(sp.points, pts): p.co = (x, y, 0, 1)
        sp.use_cyclic_u = True
    spline(umriss_platine())
    kreise = [(x, y, LOCH_D / 2 + 0.04) for x, y in LOECHER.values()] + [(pin_x(i), PIN_Y, PAD_LOCH_D / 2 + 0.04) for i in range(len(PINS))]
    for cx, cy, r in kreise: spline([(cx + r * math.cos(2 * math.pi * j / 40), cy + r * math.sin(2 * math.pi * j / 40)) for j in range(40)])
    ob = bpy.data.objects.new('tmp', cu); bpy.context.scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bmesh.ops.translate(bm, verts=list(bm.verts), vec=(0, 0, PLATINE_DICKE / 2))
    def am_loch(v): return any((v.co.x - cx) ** 2 + (v.co.y - cy) ** 2 < (r + 0.03) ** 2 for cx, cy, r in kreise)
    aussen = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(50) and not am_loch(e.verts[0]) and not am_loch(e.verts[1])]
    bmesh.ops.bevel(bm, geom=aussen, offset=0.06, offset_type='OFFSET', segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    bm.normal_update(); bm.verts.index_update()
    daten = ([tuple(v.co) for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], [f.normal.z for f in bm.faces])
    bm.free(); bpy.data.meshes.remove(me); bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    return daten

def _uv_lage(me, x0=-B2, x1=B2, y0=-H2, y1=H2):
    uv = me.uv_layers.new(name='UVMap'); co = me.vertices; d = uv.data
    for l in me.loops:
        p = co[l.vertex_index].co / MM; d[l.index].uv = ((p.x - x0) / (x1 - x0), (p.y - y0) / (y1 - y0))

def _leiterplatte(M, wurzel, samm):
    v, f, nz = _platine_daten(); n = Netz('Leiterplatte'); n.v = list(v); n.f = [list(x) for x in f]
    n.m = [n._i('lack_oben') if z > 0.95 else (n._i('lack_unten') if z < -0.95 else n._i('fr4')) for z in nz]
    ob = n.objekt(M, wurzel, samm, winkel=30); _uv_lage(ob.data)
    for p_, z in zip(ob.data.polygons, nz): p_.use_smooth = abs(z) <= 0.95   # Deckflächen flach: lange, dünne Dreiecke zeichneten sonst helle Streifen
    return ob

def _stiftleiste(M, gruppe, samm):
    n = Netz('Stiftleiste'); bb, k = STIFTLEISTE_BREITE / 2, 0.42; h = PIN_RASTER / 2
    for i in range(len(PINS)):
        cx, cy = pin_x(i), PIN_Y
        n.prisma([(cx - h + k, cy - bb), (cx - h, cy - bb + k), (cx - h, cy + bb - k), (cx - h + k, cy + bb), (cx + h - k, cy + bb), (cx + h, cy + bb - k), (cx + h, cy - bb + k), (cx + h - k, cy - bb)],
                 -STIFTLEISTE_HOEHE, -0.005, 'schwarz', r=0.05, seg=1, winkel=60)
        a = STIFT_KANTE / 2; zo = Z_OBEN + STIFT_UEBER_PLATINE; zu = -STEHHOEHE; sp = 0.45
        lage = [(zu, a * 0.42), (zu + sp, a), (zo - 0.16, a), (zo, a * 0.7)]; v = []; f = []
        for z, q in lage: v += [(cx - q, cy - q, z), (cx + q, cy - q, z), (cx + q, cy + q, z), (cx - q, cy + q, z)]
        for j in range(3):
            for m in range(4): f.append((j * 4 + m, j * 4 + (m + 1) % 4, (j + 1) * 4 + (m + 1) % 4, (j + 1) * 4 + m))
        f.append((3, 2, 1, 0)); f.append(tuple(12 + m for m in range(4)))
        bm = _bm(v, f); _kanten(bm, 0.035, 1, 60); n.dazu(bm, 'stift')
    o = n.objekt(M, gruppe, samm, winkel=30, schluessel='Stiftleiste_Teil')
    ls = Netz('Loetstellen'); rnd = random.Random(384); ra, rs = PAD_D / 2 * 1.0, STIFT_KANTE / 2 * 1.12
    for i in range(len(PINS)):
        cx, cy = pin_x(i), PIN_Y; hh = LOETSTELLE_HOEHE * rnd.uniform(0.9, 1.04); ph0 = rnd.uniform(0, 6.28); am = rnd.uniform(0.03, 0.07); prof = []
        for j in range(13):
            t = j / 12; r = rs + (ra - rs) * math.cos(t * math.pi / 2) ** 0.8; prof.append((r, Z_PAD - 0.01 + hh * math.sin(t * math.pi / 2) ** 0.7))   # Kuppe wie eine Kugel, im Foto rund
        if i == 0:   # GND: eckiges Pad, die Lötstelle wird unten eckig
            wl = lambda j, ph, prof=prof: (prof[j][0] * (min(1 / max(abs(math.cos(ph)), abs(math.sin(ph))), 1.32) - 1)) * (1 - j / 12) ** 2 * 0.9
        else: wl = lambda j, ph, ph0=ph0, am=am: am * math.sin(2 * ph + ph0) * (1 - j / 16) + am * 0.3 * math.sin(3 * ph - ph0)
        ls.dreh(cx, cy, prof, 'zinn', seg=40, welle=wl)
    ls.objekt(M, gruppe, samm, winkel=70, gewichtet=False, schluessel='Loetstellen')
    return o

def _glas(M, wurzel, samm, name):
    gy = GLAS_MITTE_Y; P = lambda pts: [(x, y + gy) for x, y in pts]
    sb = Netz('Schaumband'); _prisma(sb, P([(SCHAUM_D / 2 * math.cos(2 * math.pi * j / 96), SCHAUM_D / 2 * math.sin(2 * math.pi * j / 96)) for j in range(96)]), Z_OBEN - 0.002, Z_LICHT + 0.002, 'schaum', 'schaum', r=0.0)
    sb.objekt(M, wurzel, samm, winkel=30)
    g = Netz('Glas')
    _prisma(g, P(umriss_glas(LICHT_D / 2, LICHT_UNTEN)), Z_LICHT, Z_TFT, 'rahmen_oben', 'rahmen', r=0.08, seg=2)                       # Hintergrundlicht mit Blechrahmen
    _prisma(g, P(umriss_glas(LCD_D / 2, LCD_UNTEN, LCD_INNEN)), Z_TFT, Z_CF, 'tft', 'glasseite', r=0.05, seg=1)                             # TFT-Glas mit Lasche
    _prisma(g, P(umriss_glas(LCD_D / 2, CF_UNTEN, LCD_INNEN)), Z_CF, Z_POL, 'cf', 'glaskante', r=0.05, seg=1)                         # Farbfilterglas: Umriss des Glases, unten gerade
    _prisma(g, P(umriss_glas(POL_D / 2, POL_UNTEN, LCD_INNEN + (LCD_D - POL_D) / 2)), Z_POL, Z_GLAS, 'pol', 'pol_seite', r=0.03, seg=1)   # Polfilter: Schwarz bis zur geraden Kante über der Lasche, wie im Foto
    ob = g.objekt(M, wurzel, samm, winkel=30, gewichtet=False)
    for p_ in ob.data.polygons: p_.use_smooth = abs(p_.normal.z) <= 0.95   # Deckflächen hart flach: Die langen Fächerdreiecke zeichneten sonst einen hellen Bogen ins Schwarz
    # Treiber auf der Lasche unter blauem Schutzband, wie im Foto
    t = Netz('Treiber'); y0, y1 = sorted(TREIBER_Y)
    t.quader(-TREIBER_B / 2, TREIBER_B / 2, gy + y0, gy + y1, Z_CF - 0.002, Z_CF + TREIBER_H, 'treiber_blau', r=0.06, seg=2)
    yo, yu = CF_UNTEN - 0.02, BAND_BIS; band = [(-lasche_x(yu, LCD_INNEN + 0.15), yu), (lasche_x(yu, LCD_INNEN + 0.15), yu), (lasche_x(yo, LCD_INNEN + 0.15), yo), (-lasche_x(yo, LCD_INNEN + 0.15), yo)]
    _prisma(t, P(_ecken(band, [0.15, 0.15, 0.1, 0.1], 3)), Z_CF + 0.001, Z_CF + 0.03, 'band_blau', 'band_blau', r=0.0)
    t.objekt(M, ob, samm, winkel=40, schluessel='Treiber')
    # Bildfläche knapp über dem Polfilter, gleich glänzend; eigenes Material je Display
    bm_ = {**M, 'bild': _bild_material(name)}; b = Netz('Bildflaeche'); z = Z_BILD; ra = AKTIV_D / 2
    b.flaeche([(ra * math.cos(2 * math.pi * j / 192), gy + ra * math.sin(2 * math.pi * j / 192), z) for j in range(192)], 'bild')
    fo = b.objekt(bm_, ob, samm, winkel=89, gewichtet=False, schluessel='Bildflaeche'); _uv_lage(fo.data, -ra, ra, gy - ra, gy + ra)
    fo.visible_diffuse = fo.visible_glossy = fo.visible_transmission = fo.visible_volume_scatter = False   # Cycles: das Licht in die Szene bringt die Lampe, sonst zählte es doppelt
    fo.visible_shadow = False
    return ob

def _flex(M, wurzel, samm):
    pf = flex_pfad(); v, f, uv, L = _band(pf, lambda i, s: FLEX_BREITE, FLEX_DICKE)
    me = bpy.data.meshes.new('Folienkabel'); me.from_pydata([(a * MM, b * MM, c * MM) for a, b, c in v], [], f); me.update(); me.materials.append(M['flex'])
    lay = me.uv_layers.new(name='UVMap')
    for l in me.loops: x, s = uv[l.vertex_index]; lay.data[l.index].uv = ((x + FLEX_BREITE / 2) / FLEX_BREITE, s / L)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(40))
    ob = bpy.data.objects.new('Folienkabel', me); samm.objects.link(ob); ob.parent = wurzel; ob['tft_teil'] = 'Folienkabel'
    # Schwarzes Band über dem Anschluss am Glas und dem Anfang der Biegung
    yk = kehre_y(); r = Z_CF / 2; n_b = [pf[0], pf[1]] + [(yk + r * math.cos(math.radians(a)), r + r * math.sin(math.radians(a))) for a in np.linspace(90, FLEX_BAND_WINKEL, 8)[1:]]
    bv, bf, _, _ = _band(n_b, lambda i, s: FLEX_BREITE + 0.6, 0.05, ab=FLEX_DICKE + 0.002)
    nb = Netz('Folienkabel_Band'); nb.v = bv; nb.f = [list(q) for q in bf]; nb.m = [nb._i('flex_band')] * len(bf); nb.objekt(M, ob, samm, winkel=40, gewichtet=False)
    # Aufdruck, Löcher und Lötflächen auf der Außenseite hinten (von hinten auf dem Kopf zu lesen, wie im Foto)
    d = Druck('Folienkabel_Aufdruck', -FLEX_DICKE - 0.02, 'flex_druck', 'hinten')   # Abstand über 0,01: sonst verschluckt die Tiefe in EEVEE den Druck
    d.text('T128HC-H12-01', -0.67, -19.1, 0.95, richtung=(1, 0), anker='mitte', laenge=10.6, fett=0.02)
    d.text('U2', -0.7, -17.9, 0.85, richtung=(1, 0), anker='mitte', fett=0.02); d.text('1', 2.7, -16.0, 0.85, richtung=(1, 0), fett=0.02); d.text('12', -3.2, -16.0, 0.85, richtung=(1, 0), fett=0.02)
    for sx in (-1, 1): d.scheibe(sx * FLEX_LOCH_X, FLEX_LOCH_Y, FLEX_LOCH_D / 2 - 0.01, 'flex_loch', seg=24)
    d.objekt(M, ob, samm, winkel=89, gewichtet=False)
    # Kupferringe der Löcher in eigener Farbe
    kr = Druck('Folienkabel_Ringe', -FLEX_DICKE - 0.015, 'flex_kupfer', 'hinten')
    for sx in (-1, 1): kr.kreis(sx * FLEX_LOCH_X, FLEX_LOCH_Y, (FLEX_LOCH_D + 0.3) / 2, 0.3, seg=48)
    kr.objekt(M, ob, samm, winkel=89, gewichtet=False)
    return ob

def _sot23(k, lp, x, y):
    """SOT-23 auf der Rückseite: zwei Beine zur Stiftleiste hin, eins zum Folienkabel (wie Q2 im Foto)."""
    z = ESP.Z_PAD
    k.quader(x - 1.45, x + 1.45, y - 0.65, y + 0.65, z + 0.1, z + 0.95, 'sot', r=0.05, seg=2, schraege=0.06)
    for dx, sg in ((0, -1), (-0.95, 1), (0.95, 1)):
        k.fluegel(y + sg * 0.6, y + sg * 1.22, x + dx, 0.42, z + 0.5, 'zinn', achse='y', dicke=0.12)
        ya, yb = sorted((y + sg * 0.85, y + sg * 1.42)); lp.kuppe(x + dx - 0.42, x + dx + 0.42, ya, yb, 0.05, 'zinn', nx=6, ny=6)

def _u1(n, lp):
    """Stecker U1: 8 Kontakte im Raster 0,5, weißes Gehäuse, schwarzer Klappbügel zur Stiftleiste, Haltebleche an den Enden."""
    z0 = ESP.Z_OBEN; H = U1_HOEHE; y0, y1 = U1_Y; bx = U1_B / 2
    n.quader(-bx, bx, y0, y1, z0 + 0.02, z0 + H, 'u1_weiss', r=0.08, seg=2)
    n.quader(-U1_BUEGEL_B / 2, U1_BUEGEL_B / 2, y1 - 0.05, U1_BUEGEL_Y, z0 + 0.25, z0 + H - 0.08, 'u1_schwarz', r=0.12, seg=2)
    for sg in (-1, 1):
        xa, xb = sorted((sg * U1_BLECH_X, sg * (bx + 0.06)))
        n.quader(xa, xb, y0 + 0.25, y1 - 0.25, z0 + H - 0.03, z0 + H + 0.04, 'u1_blech', r=0.02, seg=1)        # Blech oben über dem Ende
        xa, xb = sorted((sg * bx, sg * (bx + 0.08)))
        n.quader(xa, xb, y0 + 0.25, y1 - 0.25, z0 + 0.0, z0 + H + 0.04, 'u1_blech', r=0.02, seg=1)                # Blech auf der Stirnseite
        xa, xb = sorted((sg * (bx - 0.2), sg * (bx + 0.55)))
        lp.kuppe(xa, xb, y0 + 0.6, y1 - 0.6, 0.06, 'zinn')                                                         # Lötstelle des Blechs
    for k in range(8):
        x = (k - 3.5) * U1_RASTER
        n.fluegel(y0 + 0.15, U1_KONTAKT_Y, x, 0.22, z0 + 0.45, 'gold', achse='y', dicke=0.1)
        lp.kuppe(x - 0.15, x + 0.15, U1_KONTAKT_Y - 0.05, U1_KONTAKT_Y + 1.0, 0.05, 'zinn', nx=4, ny=6)

def _rueckseite(M, wurzel, samm):
    """Bauteile der Rückseite. Gebaut wie oben auf einer Platine mit z = 1,6 (Baukasten des ESP32), dann um y auf die Rückseite gedreht: x wird dabei gespiegelt."""
    r = bpy.data.objects.new('Rueckseite', None); samm.objects.link(r); r.parent = wurzel; r.empty_display_size = 0.002; r.location = (0, 0, ESP.Z_OBEN * MM); r.rotation_euler = (0, math.pi, 0); r['tft_teil'] = 'Rueckseite'
    X = lambda x: -x
    lp, kl, ke, q, u = Netz('Rueckseite_Loetflaechen'), Netz('Rueckseite_Widerstaende'), Netz('Rueckseite_Kondensator'), Netz('Q2'), Netz('U1')
    for k_ in ('R1', 'R2', 'R3'): x, y = BAUTEILE[k_]; ESP.chip(kl, lp, X(x), y, CHIP_L, CHIP_B, CHIP_H_R, achse='y', pad_ueber=0.4, pad_quer=0.1)
    x, y = BAUTEILE['C1']; ESP.chip(ke, lp, X(x), y, CHIP_L, CHIP_B, CHIP_H_C, achse='y', koerper='keramik', pad_ueber=0.4, pad_quer=0.1)
    x, y = BAUTEILE['Q2']; _sot23(q, lp, X(x), y)
    _u1(u, lp)
    y0, y1 = sorted(LOETFLAECHE_Y)
    for nr in range(1, 13): x = X(flex_x(nr)); lp.kuppe(x - LOETFLAECHE_B / 2, x + LOETFLAECHE_B / 2, y0, y1, 0.07, 'zinn', nx=4, ny=8)
    lp.objekt(M, r, samm, winkel=70, gewichtet=False)
    for nt_, k_ in ((kl, 'Widerstaende'), (ke, 'Kondensator'), (q, 'Q2'), (u, 'U1')):
        o = nt_.objekt(M, r, samm, winkel=40); o['tft_teil'] = k_
    return r

def _aufdruck_vorn(M, w, samm):
    d = Druck('Aufdruck', Z_DRUCK, 'aufdruck', 'vorn')
    for i, t in enumerate(PINS): d.text(t, pin_x(i), SCHRIFT_OBEN, SCHRIFT_HOEHE, richtung=(0, -1), anker='anfang', laenge=SCHRIFT_JE_ZEICHEN * len(t), fett=0.04)
    return d.objekt(M, w, samm, winkel=89, gewichtet=False)

def _aufdruck_hinten(M, w, samm):
    d = Druck('Aufdruck_Hinten', Z_DRUCK_HINTEN, 'aufdruck', 'hinten')
    for i, t in enumerate(PINS): d.text(t, pin_x(i), SCHRIFT_HINTEN_OBEN, 0.95, richtung=(0, 1), anker='ende', laenge=0.8 * len(t), fett=0.03)
    for k, t in enumerate(reversed(PINS)): d.text(t, 3.66 - k * 1.294, 1.2, 0.85, richtung=(0, 1), anker='anfang', laenge=0.77 * len(t), fett=0.03)   # unter U1
    for t, xa, xb, y, hh in (('U1', -2.9, -4.6, 10.8, 1.0), ('R3', 11.4, 10.0, -0.4, 0.85), ('R2', 5.7, 4.2, -0.4, 0.85), ('Q2', 10.9, 9.4, -6.75, 0.85), ('R1', 6.2, 5.0, -4.2, 0.85), ('C1', 4.2, 2.9, -4.2, 0.85),
                             ('1.28"TFT V1.0', 2.0, -7.6, -3.6, 0.95), ('IC:GC9A01', 1.9, -6.5, -5.45, 0.95), ('240*240', 1.9, -5.0, -7.4, 0.95), ('Active Area Diameter:32.4mm', 12.0, -14.0, -9.35, 1.0),
                             ('1', 5.75, 5.17, -11.0, 1.0), ('12', -6.17, -7.92, -11.0, 1.0)):
        d.text(t, xa, y, hh, richtung=(-1, 0), anker='anfang', laenge=abs(xa - xb), fett=0.0)
    d.linie([(8.1, -12.1), (4.33, -12.1)]); d.linie([(-4.42, -12.1), (-8.08, -12.1)])
    d.kreis(0.0, KREIS_HINTEN_Y, KREIS_HINTEN_D / 2, 0.15)
    for k_, (x, y) in BAUTEILE.items():
        if k_ == 'Q2': d.rahmen(x - 1.6, x + 1.6, y - 0.8, y + 0.8, 0.12)
        elif k_ == 'C1': d.rahmen(x - 0.95, x + 0.95, y - 1.6, y + 1.6, 0.12)
        else: d.rahmen(x - 0.8, x + 0.8, y - 1.55, y + 1.55, 0.12)
    bx = U1_B / 2
    for sg in (-1, 1): d.linie([(sg * 2.1, U1_Y[0] - 0.35), (sg * (bx + 0.1), U1_Y[0] - 0.35), (sg * (bx + 0.1), U1_Y[0] + 0.1)], 0.12)
    d.scheibe(-2.4, 4.2, 0.12)   # Punkt an Kontakt 1 von U1
    return d.objekt(M, w, samm, winkel=89, gewichtet=False)

def _lampe(w, samm, name):
    """Flächenlampe auf der aktiven Fläche: bringt das Licht des Displays wirklich in die Szene (EEVEE und Cycles). Farbe und Stärke folgen dem Bild und BLK."""
    li = bpy.data.lights.new(name + '_Licht', 'AREA'); li.shape = 'DISK'; li.size = AKTIV_D * MM; li.energy = 0.0; li['tft_basis'] = 0.0
    lo = bpy.data.objects.new(name + '_Licht', li); samm.objects.link(lo); lo.parent = w
    lo.location = (0, GLAS_MITTE_Y * MM, (Z_GLAS + 0.05) * MM); lo.rotation_euler = (math.pi, 0, 0)   # Flächenlampen leuchten entlang −z, das Display nach +z
    lo.visible_camera = False; lo['tft_lampe'] = 1
    return lo

_SUB = [SUB]
def baue(ort=(0, 0, 0), drehung=(0, 0, 0), massstab=1.0, stiftleiste=True, bild='test', licht_an=True, name='TFT_GC9A01', sammlung=None, textur_px_je_mm=TEXTUR_PX_JE_MM, mit_lampe=True, sub=SUB):
    """Setzt das Display in die aktuelle Szene und gibt die Griffe zurück.
    ort in Metern, drehung als Euler in Bogenmaß, massstab 1 = echte Größe (1 mm = 0,001 Einheiten). stiftleiste=False: offene Löcher. bild wie bei zeige(), licht_an: Hintergrundlicht."""
    S = bpy.context.scene; _SUB[0] = sub
    samm = sammlung or bpy.data.collections.new(name)
    if not sammlung: S.collection.children.link(samm)
    M = _materialien(textur_px_je_mm)
    w = bpy.data.objects.new(name, None); samm.objects.link(w); w.empty_display_size = 0.01; w.empty_display_type = 'PLAIN_AXES'
    w.location = ort; w.rotation_euler = drehung; w.scale = (massstab,) * 3; w['tft_bauteil'] = 'tft_gc9a01'; w['tft_massstab'] = massstab; w['tft_stiftleiste'] = bool(stiftleiste)
    def teil(o, k): o['tft_teil'] = k; o.pop('ow_teil', None); return o
    teil(_leiterplatte(M, w, samm), 'Leiterplatte')
    ri = Netz('Ringe')
    for x, y in LOECHER.values(): _ring(ri, x, y, RING_D / 2, LOCH_D / 2)
    for i in range(len(PINS)): _ring(ri, pin_x(i), PIN_Y, PAD_GND / 2 if i == 0 else PAD_D / 2, PAD_LOCH_D / 2, eckig=(i == 0), seg=40)
    teil(ri.objekt(M, w, samm, winkel=60, gewichtet=False), 'Ringe')
    if stiftleiste:
        gr = bpy.data.objects.new('Stiftleiste', None); samm.objects.link(gr); gr.parent = w; gr['tft_teil'] = 'Stiftleiste'; gr.empty_display_size = 0.002
        _stiftleiste(M, gr, samm)
    teil(_glas(M, w, samm, name), 'Glas')
    _flex(M, w, samm)
    teil(_rueckseite(M, w, samm), 'Rueckseite')
    teil(_aufdruck_vorn(M, w, samm), 'Aufdruck')
    teil(_aufdruck_hinten(M, w, samm), 'Aufdruck_Hinten')
    # Anker für Kabel, Kamera und Beschriftung
    gr_a = _leer('Anker', w, samm, (0, 0, 0), 0.002)
    for i, t in enumerate(PINS):
        k = 'PIN_' + t
        for wo, z, nm in (('oben', Z_OBEN + STIFT_UEBER_PLATINE if stiftleiste else Z_PAD, k), ('spitze', -STEHHOEHE if stiftleiste else -PAD_DICKE, k + '_SPITZE')):
            e = _leer(nm, gr_a, samm, (pin_x(i), PIN_Y, z)); e['tft_pin'] = k; e['tft_ort'] = wo; e['tft_platz'] = i; e['tft_aufdruck'] = t
        e = _leer('MARKE_' + t, gr_a, samm, (pin_x(i), SCHRIFT_OBEN - 1.0, Z_DRUCK)); e['tft_anker'] = 'MARKE_' + t
        if stiftleiste: _leer(t, gr_a, samm, (pin_x(i), PIN_Y, -STIFTLEISTE_HOEHE))   # Ohmwerk: Sitz auf dem Träger, Name wie im Katalog
    gy = GLAS_MITTE_Y; yk = kehre_y()
    for nm, o in (('ANZEIGE', (0, gy, Z_BILD)), ('GLASRAND', (LCD_D / 2 * 0.7071, gy + LCD_D / 2 * 0.7071, Z_CF)), ('TREIBER', (0, gy + sum(TREIBER_Y) / 2, Z_CF + TREIBER_H)),
                  ('FOLIENKABEL', (0, yk - Z_CF / 2 - FLEX_DICKE, Z_CF / 2)), ('U1', (0, sum(U1_Y) / 2, -U1_HOEHE)), ('HINTERGRUNDLICHT', (LICHT_D / 2, gy, (Z_LICHT + Z_TFT) / 2)),
                  ('AUFDRUCK_HINTEN', (-2.8, -5.4, Z_DRUCK_HINTEN))):
        e = _leer('ANKER_' + nm, gr_a, samm, o); e['tft_anker'] = nm
    for k_, (x, y) in BAUTEILE.items():
        e = _leer('ANKER_' + k_, gr_a, samm, (x, y, -(CHIP_H_C if k_ == 'C1' else (1.0 if k_ == 'Q2' else CHIP_H_R)) - 0.05)); e['tft_anker'] = k_
    for k_, (x, y) in LOECHER.items():
        e = _leer('ANKER_LOCH_' + k_, gr_a, samm, (x, y, Z_PAD)); e['tft_anker'] = 'LOCH_' + k_
    if mit_lampe: _lampe(w, samm, name)
    for ob in w.children_recursive:   # Der Baukasten schreibt ow_teil, hier heißt es tft_teil
        if 'ow_teil' in ob:
            if 'tft_teil' not in ob: ob['tft_teil'] = ob['ow_teil']
            del ob['ow_teil']
    w['tft_sammlung'] = samm.name
    g = griffe_von(w); g.teile[name] = w; g.sammlung = samm
    if g.lampe:
        m = g.material; li = g.lampe.data
        _treiber(li, 'energy', 'licht * staerke * basis', [('licht', 'MATERIAL', m, '["tft_licht"]'), ('staerke', 'MATERIAL', m, '["tft_staerke"]'), ('basis', 'LIGHT', li, '["tft_basis"]')])
    _treiber(g.material.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'], 'default_value', 'licht * staerke * k',
             [('licht', 'MATERIAL', g.material, '["tft_licht"]'), ('staerke', 'MATERIAL', g.material, '["tft_staerke"]'), ('k', 'MATERIAL', g.material, '["tft_k"]')])
    zeige(g, bild); licht(g, licht_an)
    return g

# ============================== Für Ohmwerk ==============================
def fuer_ohmwerk(name='TFT_GC9A01_rund'):
    """Für die .glb der Werkbank: Wurzel im Rahmen von Ohmwerk (Ursprung im Loch von GND auf der Trägeroberfläche, GND → BLK entlang +x, Glas oben,
    Platine in der .glb zu +z), Bildschirm aus, Texturen klein (Lack 20 px/mm, Bildspeicher 240 × 240). Gibt (Wurzel, Sammlung) zurück."""
    g = baue(ort=(-pin_x(0) * MM, -PIN_Y * MM, STIFTLEISTE_HOEHE * MM), bild='aus', licht_an=False, name=name, textur_px_je_mm=20, mit_lampe=False, sub=1)
    return g.wurzel, g.sammlung

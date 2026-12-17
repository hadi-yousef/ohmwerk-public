# SPICE-Parameter und IC-Kennwerte im Bauteilkatalog

Stand: 16.12.2026. Grundlage sind [`kern/RECHENWERK.md`](../../kern/RECHENWERK.md) (Abschnitte 1, 5.2 und 5.4) sowie [`kern/VERTRAG.md`](../../kern/VERTRAG.md) (Abschnitt 3).

## Ergebnis im Überblick

Im Katalog [`bauteile/katalog.json`](../../bauteile/katalog.json) stehen **39 Zieltypen** (34 diskrete Halbleiter mit `modell` aus `diode`, `led`, `npn`, `pnp`, `nmos` – `zenerdiode` und `pmos` kommen derzeit nicht im Katalog vor – sowie 5 ICs, die Operationsverstärker oder Komparatoren sind):

| Gruppe | Zieltypen | Vollständig eingetragen | Offen |
|---|---:|---:|---:|
| Dioden (`diode`) | 8 | 2 | 6 |
| Leuchtdioden (`led`) | 6 | 5 | 1 |
| Bipolartransistoren (`npn`, `pnp`) | 19 | 5 | 14 |
| MOSFET (`nmos`) | 1 | 0 | 1 |
| Operationsverstärker und Komparatoren (`ic` → `opv` / `komparator`) | 5 | 5 | 0 |
| **Summe** | **39** | **17** | **22** |

Alle Zahlen stehen in **SI-Grundeinheiten** nach [`kern/VERTRAG.md`](../../kern/VERTRAG.md) 3.1 (`IS`, `IBV`, `IKF`, `IKR`, `ISE`, `ISC`, `I_aus_max` in A; `RS`, `RB`, `RE`, `RC`, `R_ein`, `R_aus` in Ω; `CJO`, `CJE`, `CJC` in F; `VJ`, `BV`, `VAF`, `VAR`, `VJE`, `VJC`, `U_aus_min`, `U_aus_max`, `U_CE_sat` in V; `TT`, `TF`, `TR` in s; `GBW` in Hz; `SR` in V/s; `A_OL` dimensionslos in V/V). Nicht im Herstellermodell oder Datenblatt angegebene optionale Parameter bleiben leer, damit keine SPICE-Vorgabewerte als Bauteilwerte ausgegeben werden.

## Alle 39 Zieltypen

| Typ | Hersteller | Modellname | Fundstelle | Status |
|---|---|---|---|---|
| `diode-1n4148` | ON Semiconductor | `D1N4148` | ON Semiconductor, Modelldatei `1N4148.MOD`, [1N4148.MOD](https://www.onsemi.com/pub/Collateral/1N4148.MOD), Stand abgerufen am 16.12.2026 | **eingetragen** (`IS`, `N`, `RS`, `CJO`, `VJ`, `M`, `FC`, `TT`, `BV`, `IBV`) |
| `diode-1n4007` | Vishay / Diodes Inc. / ON Semiconductor | – | Geprüft: Vishay Dok. 88503 ([1n4001.pdf](https://www.vishay.com/docs/88503/1n4001.pdf)), onsemi [1N4007](https://www.onsemi.com/products/discrete-power-modules/rectifiers/1n4007) | **offen** – kein frei verifizierbares Hersteller-`.model` (Datenblätter ohne SPICE-Parameter, `1N4007.LIB` bei onsemi nicht vorhanden, Diodes Inc. blockiert Direktabruf mit HTTP 403) |
| `diode-1n5819` | ON Semiconductor | `D1n5819` | ON Semiconductor, Modelldatei `1N5819.LIB`, [1N5819.LIB](https://www.onsemi.com/pub/Collateral/1N5819.LIB), Stand 21.08.2000 | **eingetragen** (`IS`, `N`, `RS`, `CJO`, `VJ`, `M`, `FC`, `TT`, `BV`, `IBV`) |
| `diode-fr107` | Micro Commercial Components (MCC) | – | Geprüft: MCC FR101–FR107 Datenblatt | **offen** – MCC sowie onsemi, Vishay und Diodes Inc. veröffentlichen kein Hersteller-`.model` für FR107 |
| `diode-1n5399` | Vishay General Semiconductor | – | Geprüft: Vishay Dok. 88514 | **offen** – weder im Vishay-Datenblatt noch bei Vishay/onsemi als Hersteller-`.model` veröffentlicht |
| `diode-fr207` | Micro Commercial Components (MCC) | – | Geprüft: MCC FR201–FR207 Datenblatt | **offen** – MCC sowie onsemi, Vishay und Diodes Inc. veröffentlichen kein Hersteller-`.model` für FR207 |
| `diode-1n5408` | Vishay / ON Semiconductor | – | Geprüft: Vishay Dok. 88516, onsemi [1N5408](https://www.onsemi.com/products/discrete-power-modules/rectifiers/1N5408) | **offen** – weder auf der onsemi-Produktseite (`notFound=1N5408.LIB`) noch bei Vishay als offene `.model`-Datei abrufbar |
| `diode-1n5822` | Vishay / ON Semiconductor / STMicroelectronics | – | Geprüft: Vishay Dok. 88526 ([1n5820.pdf](https://www.vishay.com/docs/88526/1n5820.pdf)), onsemi [1N5822](https://www.onsemi.com/products/discrete-power-modules/schottky-diodes-schottky-rectifiers/1n5822), ST [1N5822](https://www.st.com/en/diodes-and-rectifiers/1n5822.html) | **offen** – kein frei lesbares Hersteller-`.model` abrufbar (`notFound=1N5822.LIB` bei onsemi) |
| `led-5mm-rot` | Kingbright | `WP7113ID` | Kingbright, Datenblatt WP7113ID (Spec No: DSAF0012 / 1101005042, Rev. V.14A), S. 3, [WP7113ID.pdf](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf), Stand 08.01.2026 | **eingetragen** (`IS`, `N`, `RS` aus 8 Kennlinienpunkten mit [`led-kennlinie-anpassen.mjs`](led-kennlinie-anpassen.mjs)) |
| `led-5mm-gruen` | Kingbright | `WP7113GD` | Kingbright, Datenblatt WP7113GD (Spec No: DSAE9335 / 1101005001, Rev. V.12B), S. 2–3, [WP7113GD.pdf](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113GD.pdf), Stand 02.04.2019 | **eingetragen** (`IS`, `N`, `RS` aus 8 Kennlinienpunkten auf S. 3; `CJO = 15 pF` aus S. 2) |
| `led-5mm-gelb` | Kingbright | `WP7113YD` | Kingbright, Datenblatt WP7113YD (Spec No: DSAF2448 / 1101005405, Rev. V.11B), S. 3, [WP7113YD.pdf](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113YD.pdf), Stand 08.01.2026 | **eingetragen** (`IS`, `N`, `RS` aus 8 Kennlinienpunkten mit [`led-kennlinie-anpassen.mjs`](led-kennlinie-anpassen.mjs)) |
| `led-5mm-blau` | Kingbright | `WP7113QBC/D` | Kingbright, Datenblatt WP7113QBC/D (Spec No: DSAG3481 / 1101005179, Rev. V.18B), S. 3, [WP7113QBC-D.pdf](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QBC-D.pdf), Stand 26.03.2025 | **eingetragen** (`IS`, `N`, `RS` aus 9 Kennlinienpunkten mit [`led-kennlinie-anpassen.mjs`](led-kennlinie-anpassen.mjs)) |
| `led-5mm-weiss` | Kingbright | `WP7113QWC/D` | Kingbright, Datenblatt WP7113QWC/D (Spec No: DSAI6407 / 1101023015, Rev. V.6B), S. 2–3, [WP7113QWC-D.pdf](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QWC-D.pdf), Stand 09.10.2023 | **eingetragen** (`IS`, `N`, `RS` aus 9 Kennlinienpunkten auf S. 3; `CJO = 100 pF` aus S. 2) |
| `led-0402-vorverdrahtet` | unbekannt (Sortiment `L-0402`) | – | Nur Beipackzettel ohne Hersteller-Datenblatt | **offen** – kein Hersteller-Datenblatt und keine I(U)-Kennlinie vorhanden |
| `npn-2sc945` | Blue Rocket Electronics | – | Geprüft: Blue Rocket 2SC945 Rev. E (2016) | **offen** – weder Blue Rocket noch NEC/Renesas veröffentlichen ein Hersteller-`.model` für 2SC945 |
| `npn-2n3904` | ON Semiconductor | `Q2n3904` | ON Semiconductor, Modelldatei `2N3904.LIB`, [2N3904.LIB](https://www.onsemi.com/pub/Collateral/2N3904.LIB), Stand 07.08.2001 | **eingetragen** (alle 24 Gummel-Poon-Parameter aus `RECHENWERK.md` 5.2) |
| `npn-bc546b` | ON Semiconductor | – | Geprüft: onsemi [BC546B](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/bc546b) | **offen** – kein Hersteller-`.model` für BC546B bei onsemi (`notFound=BC546B.LIB`; `BC547B.LIB` und SMD `BC846B` gehören zu anderen Typen) |
| `npn-s8050` | Blue Rocket Electronics (`BR 8050`) | – | Geprüft: Blue Rocket S8050 Rev. F (2021) | **offen** – Blue Rocket und JCET veröffentlichen kein `.model` für S8050 (`SS8050.LIB` von Fairchild/onsemi beschreibt den abweichenden 1,5-A-Typ SS8050) |
| `pnp-s8550` | Blue Rocket Electronics (`BR 8550`) | – | Geprüft: Blue Rocket S8550 Rev. E (2016) | **offen** – Blue Rocket und JCET veröffentlichen kein `.model` für S8550 (`SS8550.LIB` von Fairchild/onsemi beschreibt den abweichenden 1,5-A-Typ SS8550) |
| `pnp-bc640` | Fairchild / ON Semiconductor | – | Geprüft: onsemi [BC640](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/bc640) | **offen** – kein frei abrufbares Hersteller-`.model` bei onsemi (`notFound=BC640.LIB`) oder Nexperia |
| `npn-2sc1317` | Panasonic | – | Geprüft: Panasonic 2SC1317/2SC1318 Datenblatt | **offen** – abgekündigter Panasonic-Typ ohne Hersteller-SPICE-Modell |
| `npn-2sc1359` | Panasonic | – | Geprüft: Panasonic 2SC1359 Datenblatt | **offen** – abgekündigter Panasonic-HF-Typ ohne Hersteller-SPICE-Modell |
| `pnp-2sa1015` | Toshiba | – | Geprüft: Toshiba 2SA1015 Datenblatt (2003-03-25) und `toshiba.semicon-storage.com` | **offen** – abgekündigter Toshiba-TO-92-Typ ohne veröffentlichtes Toshiba-SPICE-Modell |
| `npn-2sc1815` | Toshiba | – | Geprüft: Toshiba 2SC1815 Datenblatt (2003-03-25) und `toshiba.semicon-storage.com` | **offen** – abgekündigter Toshiba-TO-92-Typ ohne veröffentlichtes Toshiba-SPICE-Modell |
| `npn-2n2222` | ON Semiconductor | – | Geprüft: onsemi [PN2222A](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/pn2222a) und [P2N2222A](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/p2n2222a) | **offen** – kein direkt verifizierbares Hersteller-`.model` für die TO-92-Bauform auf `onsemi.com` oder `nexperia.com` (SMD-Typen `MMBT2222A`/`PXT2222A` zählen nicht) |
| `pnp-2n3906` | ON Semiconductor | `q2n3906` | ON Semiconductor, Modelldatei `2N3906.LIB`, [2N3906.LIB](https://www.onsemi.com/pub/Collateral/2N3906.LIB), Stand 07.08.2001 | **eingetragen** (alle 24 Gummel-Poon-Parameter aus `RECHENWERK.md` 5.2) |
| `pnp-2n5401` | ON Semiconductor | – | Geprüft: onsemi [2N5401](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/2n5401) | **offen** – kein verifizierbares Hersteller-`.model` für 2N5401 bei onsemi (`notFound=2N5401.LIB`) oder Nexperia |
| `npn-2n5551` | ON Semiconductor | – | Geprüft: onsemi [2N5551](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/2n5551) | **offen** – kein verifizierbares Hersteller-`.model` für 2N5551 bei onsemi (`notFound=2N5551.LIB`; SMD `PMBT5551` zählt nicht) |
| `pnp-s9012` | Fairchild / ON Semiconductor | `SS9012` | Fairchild / ON Semiconductor, Modelldatei `SS9012.LIB`, [SS9012.LIB](https://www.onsemi.com/pub/Collateral/SS9012.LIB), Stand 01.02.2002 | **eingetragen** (22 Gummel-Poon-Parameter; `TF` und `TR` im Herstellermodell nicht angegeben) |
| `npn-s9013` | Fairchild / ON Semiconductor | `SS9013` | Fairchild / ON Semiconductor, Modelldatei `SS9013.LIB`, [SS9013.LIB](https://www.onsemi.com/pub/Collateral/SS9013.LIB), Stand 01.02.2002 | **eingetragen** (22 Gummel-Poon-Parameter; `TF` und `TR` im Herstellermodell nicht angegeben) |
| `npn-s9014` | Fairchild / ON Semiconductor | `SS9014` | Fairchild / ON Semiconductor, Modelldatei `SS9014.LIB`, [SS9014.LIB](https://www.onsemi.com/pub/Collateral/SS9014.LIB), Stand 27.01.2005 | **eingetragen** (23 Gummel-Poon-Parameter; `TR` im Herstellermodell nicht angegeben) |
| `pnp-s9015` | Fairchild / ON Semiconductor & Blue Rocket | – | Geprüft: onsemi [SS9015](https://www.onsemi.com/products/discrete-power-modules/general-purpose-and-low-vcesat-transistors/ss9015) | **offen** – weder unter `onsemi.com/pub/Collateral/` (`notFound=SS9015.LIB`) noch bei Blue Rocket/JCET ein Hersteller-`.model` veröffentlicht |
| `npn-s9018` | Fairchild / ON Semiconductor & Blue Rocket | – | Geprüft: onsemi [SS9018](https://www.onsemi.com/products/discrete-power-modules/rf-transistors/ss9018) | **offen** – weder unter `onsemi.com/pub/Collateral/` (`notFound=SS9018.LIB`) noch bei Blue Rocket/JCET ein Hersteller-`.model` veröffentlicht |
| `nmos-ao3400` | Alpha & Omega Semiconductor | – | Geprüft: Alpha & Omega `AO3400.mod` ([AO3400.mod](https://www.aosmd.com/res/spice_models/AO3400.mod), Stand 12.02.2019) und Datenblatt Rev. 8 (Dez. 2011, [AO3400.pdf](https://www.aosmd.com/res/datasheets/AO3400.pdf)) | **offen** – Hersteller liefert kein Level-1-`.MODEL` (Shichman-Hodges) mit `VTO` und `KP`, sondern ein `.SUBCKT AO3400` mit Level-3-MOSFET (`TOX=2,5e-8`, `NSUB=1,6e17`, `W=998956u`, `L=1u`, ohne `VTO`), Miller-PMOS `M2`, Außenwiderstand `R1 = 15 mΩ` und Body-Diode `DBD` |
| `lm358` | Texas Instruments | `LM358` (`opv`) | Texas Instruments, Datenblatt `SLOS068AB`, Abschnitt 5.7, S. 10, [lm358.pdf](https://www.ti.com/lit/ds/symlink/lm358.pdf), Stand Oktober 2024 | **eingetragen** (`A_OL = 1e5`, `GBW = 7e5 Hz`, `SR = 3e5 V/s`, `U_aus_min = 0,005 V`, `U_aus_max = 1,5 V`, dazu `I_ruhe`) |
| `lm324-dip14` | Texas Instruments | `LM324` (`opv`) | Texas Instruments, Datenblatt `SLOS066AE`, Abschnitte 6.7 und 6.10, S. 11 und S. 13, [lm324.pdf](https://www.ti.com/lit/ds/symlink/lm324.pdf), Stand September 2025 | **eingetragen** (`A_OL = 1e5`, `GBW = 1,2e6 Hz`, `SR = 5e5 V/s`, `U_aus_min = 0,005 V`, `U_aus_max = 1,5 V`, dazu `I_ruhe`) |
| `ne5532-dip8` | Texas Instruments | `NE5532` (`opv`) | Texas Instruments, Datenblatt `SLOS075K`, Abschnitte 5.5 und 5.6, S. 4, [ne5532.pdf](https://www.ti.com/lit/ds/symlink/ne5532.pdf), Stand Dezember 2025 | **eingetragen** (`A_OL = 1e5`, `GBW = 1,2e7 Hz`, `R_ein = 3e5 Ω`, `SR = 5e6 V/s`, dazu `I_ruhe`; `R_aus` und Ausgangshub in Rev. K entfernt) |
| `ua741cp-dip8` | Texas Instruments | `µA741C` (`opv`) | Texas Instruments, Datenblatt `SLOS094H`, Abschnitte 5.4, 5.6 und 5.8 (Fig. 5-7), S. 5–8, [ua741.pdf](https://www.ti.com/lit/ds/symlink/ua741.pdf), Stand Februar 2026 | **eingetragen** (`A_OL = 2e5`, `GBW = 1e6 Hz`, `R_ein = 5,4e11 Ω`, `R_aus = 575 Ω`, `SR = 5e5 V/s`, `U_aus_min = 0,05 V`, `U_aus_max = 0,05 V`, dazu `I_ruhe`) |
| `lm393-dip8` | Texas Instruments | `LM393` (`komparator`) | Texas Instruments, Datenblatt `SLCS005AH`, Abschnitte 5.1 und 5.8, S. 4 und S. 8, [lm393.pdf](https://www.ti.com/lit/ds/symlink/lm393.pdf), Stand April 2025 | **eingetragen** (`A_OL = 2e5`, `U_CE_sat = 0,13 V`, `I_aus_max = 0,02 A`, dazu `I_ruhe`) |

## LED-Kennlinienanpassung

Für die fünf 5-mm-LEDs von Kingbright existiert kein Hersteller-SPICE-Modell, jedoch jeweils auf **Seite 3** des Datenblatts das Diagramm **„Forward Current vs. Forward Voltage“** bei $T_a = 25\,^\circ\text{C}$. Das Skript [`docs/rechenwerk/led-kennlinie-anpassen.mjs`](led-kennlinie-anpassen.mjs) passt die Gleichung aus [`kern/RECHENWERK.md`](../../kern/RECHENWERK.md) 5.2

$$U(I) = N \cdot U_T \cdot \ln\!\left(\frac{I}{I_S} + 1\right) + R_S \cdot I, \qquad U_T = \frac{k \cdot 300{,}15\,\text{K}}{q} \approx 25{,}8649\,\text{mV}$$

unter den physikalischen Schranken $N \ge 1$ (Sah, Noyce, Shockley, *Proc. IRE* 45, 1228–1243, 1957) und $R_S \ge 0$ exakt nach der Methode der kleinsten Quadrate an 8 bzw. 9 abgelesene Stützpunkte an:

| Typ | Datenblatt (Seite 3) | Abgelesene Punkte $(I / \text{mA},\; U / \text{V})$ | `IS` (A) | `N` | `RS` (Ω) | `CJO` (F, S. 2) | RMS / Max $\|\Delta U\|$ |
|---|---|---|---:|---:|---:|---:|---|
| `led-5mm-rot` | `WP7113ID` Rev. V.14A, S. 3 | (0,5; 1,6092), (1,0; 1,6448), (2,0; 1,6960), (4,0; 1,7753), (8,0; 1,8696), (10,0; 1,9027), (16,0; 1,9615), (19,5; 1,9964) | `5,65569e-13` | `2,98878` | `6,51064` | – | 10,50 mV / 16,67 mV |
| `led-5mm-gruen` | `WP7113GD` Rev. V.12B, S. 3 | (0,5; 1,8298), (1,0; 1,8567), (2,0; 1,8816), (4,0; 1,9235), (8,0; 1,9972), (10,0; 2,0328), (16,0; 2,1315), (19,5; 2,1927) | `1,45626e-34` | `1` | `14,0312` | `1,5e-11` | 4,43 mV / 6,15 mV |
| `led-5mm-gelb` | `WP7113YD` Rev. V.11B, S. 3 | (0,5; 1,7967), (1,0; 1,8192), (2,0; 1,8335), (4,0; 1,8585), (8,0; 1,9172), (10,0; 1,9485), (16,0; 2,0359), (19,5; 2,0934) | `7,32089e-34` | `1` | `10,6089` | – | 12,47 mV / 16,21 mV |
| `led-5mm-blau` | `WP7113QBC/D` Rev. V.18B, S. 3 | (0,5; 2,4736), (1,0; 2,5705), (2,0; 2,6538), (5,0; 2,8067), (10,0; 2,9994), (15,0; 3,1597), (20,0; 3,2977), (25,0; 3,4046), (29,5; 3,4966) | `1,96821e-13` | `4,39681` | `19,8517` | – | 11,34 mV / 18,41 mV |
| `led-5mm-weiss` | `WP7113QWC/D` Rev. V.6B, S. 3 | (0,5; 2,4798), (1,0; 2,5668), (2,0; 2,6563), (5,0; 2,8055), (10,0; 3,0006), (15,0; 3,1610), (20,0; 3,2952), (25,0; 3,4058), (29,5; 3,4953) | `1,50925e-13` | `4,34814` | `19,9315` | `1e-10` | 11,29 mV / 18,46 mV |

Die Sperrspannung `Reverse Voltage V_R = 5 V` aus den Grenzdaten (Seite 2) ist ein zulässiger Höchstwert und **keine** Durchbruchspannung `BV`; sie wird daher bewusst nicht als `BV` eingetragen.

## Übrige ICs im Katalog (keine OPVs oder Komparatoren)

Die fünf übrigen Katalogeinträge mit `modell: "ic"` fallen nicht unter [`kern/RECHENWERK.md`](../../kern/RECHENWERK.md) 5.4 und bleiben unverändert beim Ruhestrommodell nach [`kern/VERTRAG.md`](../../kern/VERTRAG.md) 3.3:
- `ne555` (Timer NE555),
- `cd4011ub` (CMOS-NAND-Gatter CD4011UB),
- `cd4018b` (CMOS-Teiler CD4018B),
- `sn7410` (TTL-NAND-Gatter SN7410),
- `lm386-dip8` (NF-Audio-Leistungsverstärker LM386 mit intern fest verdrahteter Gegenkopplung $V = 20 \dots 200$, kein Operationsverstärker mit offenem Differenzverstärkereingang).

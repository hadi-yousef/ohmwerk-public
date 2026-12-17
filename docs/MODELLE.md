# 3D-Modelle: fachliche Prüfung

Welche Modelle der Modellsammlung Ohmwerk nutzen darf, wie groß sie sind und wie sie auf die Pins passen. Die Daten stehen in [`bauteile/modelle.json`](../bauteile/modelle.json), das Einsetzen macht [`public/ohm/modelle3d.js`](../public/ohm/modelle3d.js), die Rechnung [`public/ohm/modellmass.js`](../public/ohm/modellmass.js), das Nachmessen [`werkzeuge/ohm/glb.mjs`](../werkzeuge/ohm/glb.mjs). Geprüft am 15.12.2026 an den .glb der Modellsammlung (nur gelesen). Die Kopie in die Assets macht `node werkzeuge/modelle.mjs uebernehmen`.

**Regeln für neue und geänderte Modelle:** [`ASSETS.md`](ASSETS.md) (abgeleitet aus den Regeln der Modellsammlung der Content Engine).

## Ergebnis

| | Anzahl |
|---|---|
| Elektro-Modelle (Arten Elektronik und Anlagen) | 43 |
| geprüft (mindestens ein Maß gegen eine Fundstelle, alle bestanden) | 36 |
| offen (kein Maß gegen eine Fundstelle prüfbar) | 3: daumenjoystick, smd-led, tft-gc9a01 |
| ausgeschlossen | 4 Elektro (privat), dazu 2 fremde Modelle |
| eingebaut für einen Katalogtyp | 15 Modelle, 28 Fassungen, 27 Katalogtypen; dazu 4 eigene Modelle von Ohmwerk (unten) |

„geprüft“ heißt: Maßstab und Einheit sind an mindestens einem Datenblattmaß belegt. Was am Modell sonst offen ist (Überstände, geschätzte Teile), steht je Modell in `offen`.

## So wird gemessen und skaliert

- **Einheit:** glTF rechnet in Metern (glTF 2.0, Abschnitt 3.4). Alle .glb kommen aus dem Exporter „Khronos glTF Blender I/O v5.2.40“ (Feld `asset.generator`), die Skripte der Modellsammlung bauen mit `MM = 0,001`. Darum `skalierung_auf_mm = 1000`.
- **Bounding Box:** aus dem JSON-Teil der .glb. Je Primitive die acht Ecken aus `min`/`max` des Accessors POSITION, mit den Matrizen aller Elternknoten in die Szene gerechnet, dann × 1000 und auf 0,001 mm gerundet. Die Geometrie wird dafür nicht geladen.
- **Achsen:** Blender hat z oben, die .glb y oben (Exporter mit `export_yup`). Aus Blender (x, y, z) wird (x, z, −y): Was im Skript „vorn (−y)“ heißt, liegt in der .glb bei +z.
- **Rechenweg am Beispiel LED 5 mm (rot):** POSITION-Accessoren ergeben in der Szene y von −0,027 bis 0,0086 m. (0,0086 − (−0,027)) × 1000 = 35,6 mm. Soll laut Kingbright WP7113ID: Höhe 8,6 + Anode 27 Min. = 35,6 mm. Abweichung 0. Breite z: 0,0059 m × 1000 = 5,9 mm, Soll Flansch Ø 5,9.
- **Prüfungen:** Kante der Box, Abstand zweier Anker oder Lage eines Ankers, je mit Soll, Toleranz und Fundstelle. Die Anker sind leere Knoten, die die Skripte mitliefern (etwa `SPITZE_A`, `B1_SPITZE_BRETT`). Gemessen wurden 99 Fassungen; `werkzeuge/ohm/glb.mjs` misst sie später in den Assets nach, mit 0 Abweichungen gegen die Quelle.

## Einbau in den Rahmen von Ohmwerk

Die prozeduralen Körper in `teile3d.js` entstehen aus den Weltpunkten der Pins. Ein Modell kommt in denselben Rahmen wie der Fußabdruck in `raster.js`: Ursprung im Loch von Pin 1 auf der Trägeroberfläche, +x in Richtung `dx`, +z in Richtung `dz`, y oben, mm.

1. .glb × 1000 (mm).
2. Um y drehen: 0°, 90° oder 180° (`einbau.drehung_y_grad`).
3. Versetzen (`einbau.versatz_mm`). x und z: Der Schwerpunkt der Pin-Anker kommt auf den Schwerpunkt des Fußabdrucks im Katalog. Bei exakten Lagen ist das „Pin 1 auf Pin 1“. y: dieselbe Höhe wie der prozedurale Körper in `teile3d.js` (Modellmaß von Ohmwerk, kein Datenblattwert), beim DIP die Auflageebene auf der Trägeroberfläche.
4. Gerade Beine des Lieferzustands ausblenden (`einbau.ausblenden`, etwa `Beine_gerade`), wo die .glb auch Steckbrett-Beine hat.
5. Beine 3 mm unter der Oberfläche kappen, so tief wie die Steckbrücken (`leitung.js` TIEF).

Rechenweg TO-92 (C945): Steckbrett-Anker B (+2,54 | 0), C (0 | 0), E (−2,54 | 0). Drehung 180°: B (−2,54), C (0), E (+2,54). Schwerpunkt 0, Fußabdruck B 0, C 2,54, E 5,08 mit Schwerpunkt 2,54. Versatz x = 2,54. Ergebnis B 0, C 2,54, E 5,08, Abweichung 0. Höhe 3,6 mm wie `to92()`.

| Katalogtyp | Modell / Fassung | Drehung | Versatz x, y, z (mm) | größte Pin-Abweichung | Bedingung |
|---|---|---|---|---|---|
| `diode-1n4007` | diode / 1n4007 | 0° | 5,08 · 1,6 · 0 | 0 mm | – |
| `ne555` | dip-ic / ne555 | 0° | 3,81 · -3,315 · -3,81 | 0,265 mm | – |
| `lm358` | dip-ic / lm358 | 0° | 3,81 · -3,315 · -3,81 | 0,265 mm | – |
| `elko-100u-35v` | elko / 100u35 | 180° | 1,27 · 0,8 · 0 | 0 mm | – |
| `kerko` | keramikkondensator / 100n | 0° | 2,54 · 3,2 · 0 | 0 mm | C = 1e-7 |
| `led-5mm-rot` | led-5mm / rot | 180° | 1,27 · 1,6 · 0 | 0 mm | – |
| `led-5mm-gruen` | led-5mm / gruen | 180° | 1,27 · 1,6 · 0 | 0 mm | – |
| `led-5mm-gelb` | led-5mm / gelb | 180° | 1,27 · 1,6 · 0 | 0 mm | – |
| `led-5mm-blau` | led-5mm / blau | 180° | 1,27 · 1,6 · 0 | 0 mm | – |
| `poti-16mm-b10k` | potentiometer / l15 | 0° | 5,08 · 0 · 0 | 0,08 mm | – |
| `npn-2sc945` | transistor-to92 / c945 | 180° | 2,54 · 3,6 · 0 | 0 mm | – |
| `widerstand-0207` | widerstand / 025w-10k | 0° | 5,08 · 1,55 · 0 | 0 mm | R = 10000, toleranz = 0,01 |
| `widerstand-0207` | widerstand / 025w-20r | 0° | 5,08 · 1,55 · 0 | 0 mm | R = 20, toleranz = 0,01 |
| `dht11` | dht11 / dht11 | 0° | 3,81 · 0 · 0 | 0 mm | – |
| `cd4011ub` | dip-ic / cd4011 | 0° | 7,62 · -3,315 · -3,81 | 0,265 mm | – |
| `sn7410` | dip-ic / sn7410 | 0° | 7,62 · -3,315 · -3,81 | 0,265 mm | – |
| `cd4018b` | dip-ic / cd4018 | 0° | 8,89 · -3,315 · -3,81 | 0,265 mm | – |
| `esp32-c3-supermini` | esp32-c3-supermini / blau | 90° | 9,75 · 2,5 · 7,62 | 0 mm | – |
| `led-5mm-rgb-kathode` | led-5mm-rgb / kathode | 0° | 3,81 · 1,6 · 0 | 0 mm | – |
| `led-5mm-rgb-anode` | led-5mm-rgb / anode | 0° | 3,81 · 1,6 · 0 | 0 mm | – |
| `nmos-ao3400` | mosfet-sot23 / ao3400 | 0° | 2,54 · 1,1 · -3,4 | 0 mm | – |
| `oled-096-i2c` | oled-096 / gnd | 0° | 3,81 · 2,5 · 12,65 | 0 mm | – |
| `fnd367` | siebensegment / fnd367 | 90° | 5,08 · 0 · -3,81 | 0 mm | – |
| `summer-tmb12a05` | summer / aktiv | 0° | 3,81 · 0 · 0 | 0,01 mm | – |
| `pnp-s8550` | transistor-to92 / s8550 | 180° | 2,54 · 3,6 · 0 | 0 mm | – |
| `pnp-bc640` | transistor-to92 / bc640 | 180° | 2,54 · 3,6 · 0 | 0 mm | – |
| `npn-2sc1317` | transistor-to92 / c1317 | 180° | 2,54 · 3,6 · 0 | 0 mm | – |
| `npn-2sc1359` | transistor-to92 / c1359 | 180° | 2,54 · 3,6 · 0 | 0 mm | – |

Die Pin-Abweichung beim Poti kommt vom Raster 5,0 mm im Datenblatt (KLS4-WH148) gegen 2 × 2,54 = 5,08 im Katalog. Beim DIP liegen die Beine laut Skript gespreizt wie neu aus der Stange: an der Auflageebene 0,265 mm außerhalb der Reihe 7,62 (auch CD4011UB, CD4018B, SN7410). Beim Summer nennt das Datenblatt ein Raster von 7,6 mm, auf dem Brett sind es 3 × 2,54 = 7,62 mm.

Die Zeilen ab `esp32-c3-supermini` kamen am 16.12.2026 dazu (Abschnitt [Ergänzte Katalogtypen](#ergänzte-katalogtypen-16122026-wunsch-nr-1676)).

## Alle Elektro-Modelle

Maße in mm (x × y × z der .glb, y oben), Hauptfassung. Prüfungen: gemessen gegen Soll laut Fundstelle; ✗ = außerhalb der Toleranz. Alle Fundstellen, Lizenz und offene Punkte je Modell in `bauteile/modelle.json`.

| Modell | Art | Fassungen | Maße (mm) | erste Quelle | Prüfungen der Hauptfassung | Status | eingebaut für |
|---|---|---|---|---|---|---|---|
| batterie | Elektronik | 5 | 25,5 × 47,55 × 16,56 | Energizer 522 „Industry Standard Dimensions“ | Kante x 25,5 (Soll 25,5); Kante y 47,55 (Soll 47,5); Kante z 16,56 (Soll 16,5); ANKER_PLUS–ANKER_MINUS 12,702 (Soll 12,7) | geprüft | – |
| buck-lm2596 | Elektronik | 1 | 43 × 14,04 × 21 | Händler Addicore und Envistia | Kante x 43 (Soll 43); Kante z 21 (Soll 21); Kante y 14,04 (Soll 14) | geprüft | – |
| daumenjoystick | Elektronik | 2 | 21,78 × 22,077 × 21,78 | daumenjoystick.py | keine Fundstelle prüfbar | offen | – |
| dht11 | Elektronik | 1 | 12 × 23,5 × 5,5 | Aosong DHT11 | Kante x 12 (Soll 12); Kante y 23,5 (Soll 23,5); Kante z 5,5 (Soll 5,5); ANKER_P1–ANKER_P2 2,54 (Soll 2,54) | geprüft | `dht11` |
| diode | Elektronik | 3 | 54,1 × 8,675 × 1,65 | Vishay 1N4148 Rev. 1.6 | Kante x 54,1 (Soll 54,1); Kante z 1,65 (Soll 1,65) | geprüft | `diode-1n4007` |
| dip-ic | Elektronik | 12 | 9,58 × 7,261 × 9,319 | TI P | Kante x 9,58 (Soll 9,59); AUSTRITT_1–AUSTRITT_2 2,54 (Soll 2,54); AUSTRITT_1–AUSTRITT_8 6,35 (Soll 6,35) | geprüft | `ne555`, `lm358`, `cd4011ub`, `sn7410`, `cd4018b` |
| drucktaster | Elektronik | 2 | 9,937 × 27,28 × 11,263 | SparkFun COM-11992 | ANKER_FLANSCH z 4,832 (Soll 4,832) | geprüft | – |
| elko | Elektronik | 2 | 6,314 × 30 × 6,3 | Nichicon „VR series“ | Kante z 6,3 (Soll 6,3); Kante y 30 (Soll 30); PLUS–MINUS 2,5 (Soll 2,5); PLUS_SPITZE_BRETT x 1,27 (Soll 1,27); MINUS_SPITZE_BRETT x -1,27 (Soll -1,27); PLUS_SPITZE y -19 (Soll -19) | geprüft | `elko-100u-35v` |
| esp32-c3-supermini | Elektronik | 2 | 18 × 12,782 × 24,2 | Maßbild „ESP32-C3 SuperMini Size“ | Kante x 18 (Soll 18) | geprüft | `esp32-c3-supermini` |
| esp32-s3-devkit | Elektronik | 1 | 28 × 13,382 × 63,7 | Produktbilder und Maßbild des ESP32-S3-DevKitC-1 | Kante x 28 (Soll 28) | geprüft | – |
| jst-ph | Elektronik | 4 | 5,9 × 9,4 × 4,85 | JST „PH Connector“ | Kante x 5,9 (Soll 5,9); Kante y 9,4 (Soll 9,4) | geprüft | – |
| jumperkabel | Elektronik | 3 | 26,54 × 2,548 × 40,425 | Händler protosupplies.com „2.54mm Housing 1P“ | Kante y 2,548 (Soll 2,54) | geprüft | – |
| keramikkondensator | Elektronik | 1 | 8 × 33 × 3,006 | NIC Components „Ceramic Disc Capacitors NCD Series Class II/III“ | Kante x 8 (Soll 8); Kante y 33 (Soll 33); BEIN_1–BEIN_2 5 (Soll 5); BEIN_1_SPITZE_BRETT–BEIN_2_SPITZE_BRETT 5,08 (Soll 5,08) | geprüft | `kerko` |
| kiesel-fluss | Elektronik | – | – | privat: true im Eintrag der Modellsammlung; Animationsvorlage für den Film Kiesel, kein Bauteil (Szene in Metern, 12,5 × 28,2 × 24,8 m) | – | ausgeschlossen | – |
| kiesel-datenkern | Elektronik | – | – | privat: true; freie Filmvisualisierung, „kein Maßbild und kein Schaltplan“ (kiesel_datenkern.py) | – | ausgeschlossen | – |
| kiesel-pruefadapter | Elektronik | – | – | privat: true; Nachbau für den Film Kiesel, „keine elektrische Netzliste“ (kiesel_pruefadapter.py) | – | ausgeschlossen | – |
| led-5mm-rgb | Elektronik | 2 | 8,12 × 33,1 × 5,9 | Kingbright WP154A4SUREQBFZGC Rev. V.11A und WP154A4SEJ3VBDZGC/CA | Kante y 33,1 (Soll 33,1); Kante z 5,9 (Soll 5,9) | geprüft | `led-5mm-rgb-kathode`, `led-5mm-rgb-anode` |
| led-5mm | Elektronik | 6 | 5,452 × 35,6 × 5,9 | Kingbright WP7113ID | Kante y 35,6 (Soll 35,6); Kante z 5,9 (Soll 5,9); Kante x 5,452 (Soll 5,452); AUSTRITT_A–AUSTRITT_K 2,54 (Soll 2,54); SPITZE_K y -25,5 (Soll -25,5) | geprüft | `led-5mm-rot`, `led-5mm-gruen`, `led-5mm-gelb`, `led-5mm-blau` |
| lochraster | Elektronik | 4 | 70 × 1,74 × 50 | Händlerangaben doppelseitiger Lochrasterplatinen | Kante x 70 (Soll 70); Kante z 50 (Soll 50) | geprüft | – |
| microcontrol-plus | Anlagen | 2 | 350,6 × 663 × 233,541 | Schrack Technik | Kante x 350,6 (Soll 350) | geprüft | – |
| mosfet-sot23 | Elektronik | 1 | 7,62 × 2,253 × 7,7 | Alpha & Omega „SOT23 Package Outline“ PO-00001 Version N; Belegung AO3400 Rev 8 | G–S 1,9 (Soll 1,9); LOCH_G–LOCH_S 2,54 (Soll 2,54) | geprüft | `nmos-ao3400` |
| nema17 | Elektronik | 1 | 42,335 × 61,52 × 48,81 | Maßzeichnung 17HE15-1504S | Kante x 42,335 (Soll 42,3); Kante y 61,52 (Soll 61,5) | geprüft | – |
| oled-096 | Elektronik | 2 | 27,3 × 11,312 × 27,8 | Maßbild eines Exemplars | Kante x 27,3 (Soll 27,3); Kante z 27,8 (Soll 27,8) | geprüft | `oled-096-i2c` |
| potentiometer | Elektronik | 2 | 16,999 × 25 × 24,2 | KLS4-WH148 „16mm Rotary Potentiometers“ | Kante x 16,999 (Soll 17); ANKER_ACHSE y 12,5 (Soll 12,5); ANFANG_SPITZE–ENDE_SPITZE 10 (Soll 10) | geprüft | `poti-16mm-b10k` |
| relais | Elektronik | 2 | 49,5 × 19,01 × 38 | Songle „SRD“ | Kante x 49,5 (Soll 49,5); Kante z 38 (Soll 38) | geprüft | – |
| schalter | Elektronik | 2 | 15 × 20,89 × 10,5 | SHOU HAN KCD11-2P-R | Kante x 15 (Soll 15); Kante z 10,5 (Soll 10,5) | geprüft | – |
| schraubklemme | Elektronik | 2 | 10,958 × 13,7 × 7,7 | KEFA „KF301-5.0“ Produktspezifikation | Kante y 13,7 (Soll 13,7); Kante z 7,7 (Soll 7,7); ANKER_P1–ANKER_P2 5 (Soll 5) | geprüft | – |
| sensormodul | Elektronik | 4 | 33 × 14,25 × 14 | Händler | Kante x 33 (Soll 33); Kante z 14 (Soll 14) | geprüft | – |
| sht45 | Elektronik | 1 | 25,41 × 4,53 × 17,78 | Adafruit Produkt 5665 | Kante x 25,41 (Soll 25,4); Kante z 17,78 (Soll 17,78) | geprüft | – |
| siebensegment | Elektronik | 1 | 7,87 × 12,326 × 14,1 | Fairchild „FND350 | Kante z 14,1 (Soll 14,1); Kante x 7,87 (Soll 7,87); ANKER_P1–ANKER_P2 2,54 (Soll 2,54) | geprüft | `fnd367` |
| smd-led | Elektronik | 4 | 105,586 × 0,498 × 49,899 | Würth Elektronik WL-SMCC 0402 | keine Fundstelle prüfbar | offen | – |
| starboy-platine | Elektronik | – | – | privat: true; „FREMDES PRODUKTDESIGN, NUR PRIVAT“ (starboy_platine.py, Zeile 2) | – | ausgeschlossen | – |
| steckbrett | Elektronik | 2 | 166,871 × 8,512 × 56,871 | BusBoard BB830; Händler zu BB830 und MB-102 | Kante y 8,512 (Soll 8,5); LOCH_a1–LOCH_a63 157,48 (Soll 157,48); LOCH_e1–LOCH_f1 7,62 (Soll 7,62) | geprüft | – |
| stiftleiste | Elektronik | 4 | 25,4 × 11,3 × 2,5 | W+P 943/944 „Stiftleisten RM 2 | Kante x 25,4 (Soll 25,4); Kante y 11,3 (Soll 11,3); Kante z 2,5 (Soll 2,5); ANKER_P1–ANKER_P2 2,54 (Soll 2,54) | geprüft | – |
| summer | Elektronik | 2 | 12 × 15,007 × 12 | Jiangsu Huawha | Kante x 12 (Soll 12); Kante z 12 (Soll 12); ANKER_PLUS–ANKER_MINUS 7,6 (Soll 7,6); ANKER_PLUS_SPITZE y -5,5 (Soll -5,5); ANKER_MINUS_SPITZE y -4 (Soll -4) | geprüft | `summer-tmb12a05` |
| tastaturschalter | Elektronik | 1 | 15,6 × 18,7 × 15,6 | Cherry MX Series | Kante x 15,6 (Soll 15,6); Kante z 15,6 (Soll 15,6) | geprüft | – |
| taster | Elektronik | 1 | 13,799 × 14 × 12,6 | Omron B3F | B1–B2 12,5 (Soll 12,5); B1–B3 5 (Soll 5); B1 y -3,5 (Soll -3,5) | geprüft | – |
| tft-gc9a01 | Elektronik | 1 | 36 × 11,012 × 44,045 | DisplayModule DM-TFTR128-446 | keine Fundstelle prüfbar | offen | – |
| tmc2209-v20 | Elektronik | 1 | 20,32 × 11,08 × 15,24 | Pololu-Maßzeichnung „a4988-stepper-motor-driver-carrier-dimension-diagram.pdf“ | Kante x 20,32 (Soll 20,32); Kante z 15,24 (Soll 15,24) | geprüft | – |
| tp4056 | Elektronik | 1 | 28,62 × 4,39 × 17 | Händlerangebote der USB-C-Fassung mit Schutzschaltung | Kante z 17 (Soll 17) | geprüft | – |
| transistor-to92 | Elektronik | 5 | 5,58 × 18,5 × 3,61 | Blue Rocket 2SC945 und S8550 | Kante y 18,5 (Soll 18,5); Kante z 3,61 (Soll 3,6); B_SPITZE–C_SPITZE 1,27 (Soll 1,27); B_SPITZE_BRETT–E_SPITZE_BRETT 5,08 (Soll 5,08) | geprüft | `npn-2sc945`, `pnp-s8550`, `pnp-bc640`, `npn-2sc1317`, `npn-2sc1359` |
| widerstand | Elektronik | 5 | 61 × 10,349 × 3,324 | Yageo MFR | Kante x 61 (Soll 61); Kante z 3,324 (Soll 3,3) | geprüft | `widerstand-0207` |
| zk-4kx | Elektronik | 1 | 79 × 34,84 × 44,3 | Händler store.siqma.com und Maßbild ZK-4KX | Kante x 79 (Soll 79) | geprüft | – |

**Fremde Modelle, nicht übernommen:** `fremd-f16` und `fremd-ghost-mwii` (Art „Fremd (nur privat)“ in der Modellsammlung, nicht Elektro). Ausgeschlossen sind außerdem die privaten Elektro-Einträge `kiesel-fluss`, `kiesel-datenkern`, `kiesel-pruefadapter` (Film Kiesel, keine Bauteile) und `starboy-platine` (fremdes Produktdesign laut Skript). `werkzeuge/modelle.mjs` kopiert diese vier bisher mit (Art Elektronik, `privat: true` wird nur weitergegeben).

## Lizenz

Alle geprüften Modelle sind eigene Arbeit der Modellsammlung: Jedes entsteht aus einem eigenen Blender-Skript, keines aus einer fremden Modellvorlage. Für die Modelle selbst gibt es in der Modellsammlung keine Lizenzdatei. Hinweise je Modell in `lizenz`:

- Die Schrift **Inter** (SIL OFL 1.1, laut `3d/engine/LIZENZEN.md` der Modellsammlung) laden diese Skripte direkt (Konstante `SCHRIFT`): elko, esp32-c3-supermini, esp32-s3-devkit, microcontrol-plus, oled-096, potentiometer, schalter, steckbrett, tft-gc9a01, transistor-to92, widerstand. Andere setzen Aufdrucke über deren Hilfsfunktionen (etwa diode.py über `widerstand.text_auf_zylinder`); dort ist die Schrift nicht einzeln geprüft.
- **5×7-Schrifttafel** in oled-096 und tft-gc9a01: Herkunft und Lizenz laut Skript nicht geprüft. Vor einer Veröffentlichung klären.
- **microcontrol-plus** ist der Nachbau eines Geräts von Schrack Technik (Marke), Displayschrift DejaVu Sans Mono (Bitstream-Vera-Lizenz, laut Skript).

## Katalogteile ohne Modell

| Katalogtyp | prozedural aus belegten Maßen | was fehlt |
|---|---|---|
| `widerstand-0207` (andere Werte als 10 kΩ, 20 Ω) | ja: Yageo MFR S. 3 (6,3 × 2,4, Draht 0,55), Ringe nach IEC 60062 aus dem Wert | nichts; die .glb hat feste Ringe |
| `widerstand-1w` | ja: Yageo MFR S. 3, MFR100 (11,5 × 4,5, Draht 0,8) | das Modell ist MFR1WS (9,0 × 3,3), andere Bauform |
| `diode-1n4148` | [Vishay, Dok. 81857, S. 3](https://www.vishay.com/docs/81857/1n4148.pdf#page=3) | Gehäuse maximal 3,4 × 1,75 mm, Draht maximal 0,55 mm. Parametrischer Körper für vier Raster. |
| `kerko` (andere Werte als 100 nF) | nein | Scheibendurchmesser je Kapazität (NIC NCD, Tabelle „Maximum Diameter“) und Nennspannung |
| `taster-6x6` | nein | Maße aus Omron B3F (Cat. No. A070-E1-08) für die 6-×-6-Bauform: nicht gelesen. Das Modell ist B3F-4055 (12 × 12) |
| `schiebeschalter` | nein | Hersteller, Teilenummer, alle Maße |
| `stiftleiste-1x4` | ja: W+P 943 (Körper 2,5, Stift 0,635, 5,5 oben, 3,3 unten, laut stiftleiste.py) | Körper für vier Pole korrigiert, Stifte 0,635 × 11,3 mm. Das GLB hat zehn Pole. |
| `batterie-9v` | ja: Energizer 522 (Höchstmaße 48,5 × 26,5 × 17,5, `teile3d.js`) | Modell da, aber ohne die Zuleitungen zum Träger |
| `batterie-2aa` | nein | Halter: Hersteller und Maße |
| `labornetzteil` | nein | Gerät und Maße |
| `elko-100u-35v`, `poti-16mm-b10k`, `npn-2sc945`, `ne555`, `lm358`, `led-5mm-*` | Modell eingebaut | – |
| `npn-2n3904`, `npn-bc546b`, `npn-s8050` | ja: Quader um die Beinreihe nach onsemi CASE 29-11 (5,20 × 5,32 × 8,93) und Blue Rocket (4,8 × 4,8 × 8,3), Höhe mit 3,6 mm über dem Loch (Modellmaß) | kein Modell dieser Fassung; `to92()` zeichnet die Flachseite nach der Folge des Herstellers |
| `taster-12x12` | ja: Omron B3F (12 × 12 × 7,3) | Einbau des Modells `taster`: Beine 12,5 × 5,0 mm, auf dem Brett 12,70 × 5,08, Anker bis 0,1 mm neben den Löchern (Grenze 0,01 mm) |
| `ir-hindernis-mh-b` | nein | Modell `sensormodul` mit gerader Stiftleiste, das vorliegende Exemplar mit gewinkelter (Fotos eines Exemplars, nicht veröffentlicht) |
| `joystick-hw504` | nein | `daumenjoystick` zeigt nur den Joystick, ohne die Platine HW-504 |
| `led-0402-vorverdrahtet` | nein | `smd-led` hat keine Anker am Steckbrett |
| neben dem Träger: `abwaertswandler-hw411-lm2596`, `wandler-zk-4kx`, `relaismodul-2k-srd05`, `schrittmotor-nema17-17he15-1504s`, `drucktaster-pbs110`, `wippschalter-kcd11`, `tastaturschalter-mx-blau` | Umriss des geprüften Modells (`freiMasse`) | Modell an `lage` mit Zuleitungen von den Ankern (Abschnitt „Teile neben dem Träger“) |
| neben dem Träger: `drucktaster-r13-507` | nein | Fassung `rot16` gegen keine Fundstelle geprüft: Klötzchen an den Enden der Leitungen |
| Träger `steckbrett-830` | `raster.js` (Lochlagen im Raster, Außenmaße Modellmaß) | Modell da, Lochplan weicht ab (unten) |
| Träger `steckbrett-400`, `steckbrett-170`, `lochraster`, `streifenraster`, `platine`, `gehaeuse` | `raster.js` | kein Modell; `lochraster` der Modellsammlung hat feste Größen |

## Ergänzte Katalogtypen (16.12.2026)

Vier Agenten haben am 16.12.2026 weitere Bauteile als Katalogtypen angelegt, je mit belegter Pinfolge (Datenblatt, Aufdruck oder Foto
eines Exemplars) und, wo ein geprüftes Modell passt, mit Einbau (Zeilen oben). Prüfungen je Gruppe in `tests/typen-*.test.mjs`; mit
`ENGINE_ASSETS_ORDNER` messen sie auch die .glb nach.

### Anzeigen und Mikrocontroller

Fünf geprüfte Modelle der Modellsammlung sind eingebaut. ESP32-C3 SuperMini und FND367 haben ihre Stiftreihen in der .glb entlang z; sie werden
um 90° gedreht, damit die Reihen wie beim DIP entlang `dx` liegen und das Teil über der Rinne steckt. Die Stiftleisten von C3 und OLED stehen mit
2,5 mm Kunststoff auf dem Träger, die FND367 liegt mit dem Gehäuse auf. Die RGB-LED nutzt die gespreizten Steckbrett-Beine (`*_SPITZE_BRETT`),
die geraden Beine sind ausgeblendet. Pin-Anker: C3 und OLED `PIN_*_SPITZE`, FND367 `ANKER_P1` bis `ANKER_P10`. Zusätzliche Prüfungen: C3 Reihen
15,24, OLED Fassung gnd 27,30 × 27,80 und GND–SDA 7,62, RGB Austritte 3,81 (3 × 1,27 laut Kingbright) und Spitzen 7,62, alle bestanden. Die Hülle
für Kollisionen und Wegsuche kommt bei C3, OLED und FND367 aus dem Modell, bei der RGB-LED aus dem Datenblatt (Zylinder Ø 5,9 × 8,6).

### ICs und Transistoren

Pins der TO-92 aus den Ankern `…_SPITZE_BRETT` (Beine auf 2,54 mm gespreizt) wie bei C945. Pins des AO3400 aus `LOCH_G`, `LOCH_S`, `LOCH_D` der
Adapterplatine; ihre Folge ist in `mosfet_sot23.py` nur als Beispiel gekennzeichnet, die Platine liegt auf dem Träger, weil die Stiftleiste darunter
nicht im Modell ist. Prüfungen je Fassung: Gehäuse gegen das Datenblatt (TI N 4040049/E; Fairchild BC640 Fig. 6; Panasonic TO-92; Blue Rocket S. 4;
AOS PO-00001), alle bestanden. Offen: Beschriftung eines gekauften Adapters für den AO3400 vergleichen; BC546B mit dem Diodentest prüfen (Aufdruck
folgt nicht dem Markierungsbild von onsemi); S8050 und S8550 aus dem Sortiment können einen anderen Hersteller haben.

### Taster, Schalter, Ton, Sensoren

Eingebaut sind DHT11 (Unterseite des Gehäuses auf der Trägeroberfläche, Modellmaß; die Einstecktiefe ist nicht gemessen) und der aktive Summer
TMB12A05 (Unterkante des Abstandsrings auf der Oberfläche, laut `summer.py`). Für die vorhandenen Ein/Aus-Schalter ist die Bauform KCD11
nicht bestätigt (steht im Hinweis des Typs). Weggelassen: Licht- und Regensensormodul (Pinfolge im Skript nur geschätzt, Fotos fehlen), passiver
Summer (kein Datenblatt). Spannung und Strom des Summers sind offen, das Datenblatt TMB12A05 liegt nicht vor.

### Strom und Antrieb (neben dem Träger)

Vier Katalogtypen stehen neben dem Steckbrett (`frei`), nur ihre Leitungen stecken: `abwaertswandler-hw411-lm2596` (Lötaugen),
`wandler-zk-4kx` (Schraubklemmen), `relaismodul-2k-srd05` (gewinkelte Stifte und Schraubklemmen) und `schrittmotor-nema17-17he15-1504s` (Kabel).
Die geprüften Modelle `buck-lm2596`, `zk-4kx`, `relais` (Fassung modul2) und `nema17` bleiben ohne `einbau` (`lageAusPins` braucht Pins im
Raster) und stehen seit 16.12.2026 mit `frei` an ihrer Lage (Abschnitt „Teile neben dem Träger“). Lagen der Anschlüsse in den Skripten der
Modellsammlung sind dort als geschätzt markiert.

### Teile neben dem Träger

Bis 16.12.2026 zeichnete die Werkbank für Teile neben dem Träger ohne eigenen Körper nur Klötzchen an den Enden der Leitungen, und die
Kollisionsprüfung meldete sie als „ohne Körpermaße“. Jetzt trägt eine Fassung statt `einbau` den Block `frei` (bauteile/modelle.json):

| Feld | Bedeutung |
|---|---|
| `typ` | freier Katalogtyp (`frei: true`), den die Fassung zeichnet |
| `anker`, `anker_mm` | je Pin der Knoten der .glb, an dem die Zuleitung beginnt, und seine Lage (gemessen wie `bbox_mm`, Knotenmatrizen × 1000) |
| `farben` | Farbe der Zuleitung je Pin aus `LEITUNGSFARBEN` (NEMA 17: Aderfarben der Maßzeichnung) |
| `richtung` | Austritt je Pin, wo der Beleg ihn kennt (`x-`, `x+`, `z-`, `z+`, `oben`); sonst die nächste Seite des Umrisses |
| `reihe`, `spreizung_mm` | Adern am selben Stecker nebeneinander, Abstand als Zeichenhilfe (kein Rastermaß) |
| `quelle`, `offen` | Herkunft der Zahlen, offene Punkte der Zuordnung |

Rechnung in `public/ohm/modellmass.js`: `freiUmriss` stellt die Unterkante des gemessenen Umrisses auf den Tisch und seine Mitte auf die Lage,
`freiAnkerWelt` dreht und verschiebt die Anker mit der Lage, `freiRichtung` gibt den Austritt. Nur Fassungen mit bestandener Prüfung gegen eine
Fundstelle zählen (`freiFassungFuer`), darum bleibt `drucktaster-r13-507` (Fassung `rot16`) beim Ersatz. Die Werkbank (`szene.js`) stellt das
Modell auf die Lage und zieht je Pin einen Schlauch vom Anker ins Loch (`teile3d.js` `freiZuleitung`), der über die Oberkante geht, wo der Weg
über dem Körper läge. Die Kollisionsprüfung nimmt den Umriss als Körper, wenn der Katalog keinen `koerper` hat (`kollision.mjs` `freiMasse`), und
`freierPlatz` wählt beim Einsetzen mit Löchern unter allen Seiten und Drehungen die kürzeste Summe der Wege Anker → Loch, damit die Anschlüsse zum
Brett zeigen. Die Vorschau der Bibliothek stellt das Modell mit allen Zuleitungen neben ein kleines Brett.

Relaismodul: Die Klemmen folgen dem Foto des Teils (von vorn links nach rechts K2 NO, COM, NC, dann K1); im Modell heißen dieselben Plätze K1 und
K2 vertauscht. JD-VCC liegt am ersten Stift der dreipoligen Leiste, gelesen wie die Eingangsleiste. Das Modell zeigt die vierpolige Leiste senkrecht,
das Teil hat gewinkelte Stifte. Prüfungen: `tests/frei-modelle.test.mjs` (Daten, Rechnung, Hülle, Platz, Status) und
`tests/frei-modelle-werkbank.test.mjs` (Werkbank in Chrome: Modell, Anfang am Anker, Ende im Loch, keine Zuleitung durch den Umriss).

| Katalogtyp | Pins | Beleg |
|---|---|---|
| `abwaertswandler-hw411-lm2596` | IN+, IN−, OUT+, OUT− | Produktbild HW-411 (nicht veröffentlicht); TI LM2596 SNVS124G, S. 1 |
| `wandler-zk-4kx` | IN+, IN−, OUT+, OUT− | Anleitung ZK-4KX eines Händlers (kein Datenblatt eines Herstellers gefunden), Specifications und Tips 1: IN− und OUT− nicht verbinden |
| `relaismodul-2k-srd05` | GND, IN1, IN2, VCC, JD-VCC, K1/K2-NO, -COM, -NC | Fotos eines Exemplars (nicht veröffentlicht), Aufdruck SRD-05VDC-SL-C; NO/NC aus dem Schaltzeichen gelesen |
| `schrittmotor-nema17-17he15-1504s` | A+ schwarz, A− blau, B+ grün, B− rot | Maßzeichnung 17HE15-1504S (OYOSTEPPER, 6.7.2022) |

Ohne Typ: TP4056 (kein Foto der Lötaugen), 24BYJ48, HF118F-Modul und Hochspannungsmodule (kein Datenblatt).

## Maße und Quellen für die Werkbank

- [WP7113ID rot](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf), [WP7113GD grün](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113GD.pdf), [WP7113YD gelb](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113YD.pdf) und [WP7113QBC/D blau](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113QBC-D.pdf) von Kingbright, jeweils Zeichnung auf Seite 1. Die vier Modelle haben einen Kragen von 5,9 mm Durchmesser, eine Höhe von 8,6 mm und einen Abstand der Anschlüsse von 2,54 mm. Der Vierkant hat 0,50 mm Kantenlänge mit +0,25/−0,10 mm Toleranz. Die Darstellung nutzt das Nennmaß. Für die [Abstandswarnung](AUFBAU.md#gebogene-beine-wunsch-nr-1572) zählt das obere Maß. Die Angaben zum Biegen stehen auf Seite 4.
- [Blue Rocket 2SC945, Rev. E, Seite 4](https://xonstorage.z8.web.core.windows.net/pdf/bluerocket_2sc945_apr22_xonlink.pdf#page=4). Die Mittelpunkte der Bereiche A (4,4–4,8 mm), C (3,4–3,8 mm) und B (4,3–4,7 mm) ergeben 4,6 × 3,6 × 4,5 mm. Die Lage der Flachseite ist eine Annahme der Modellgeometrie. Sie ergibt sich aus der Tiefe minus dem angenommenen Radius des Rückens, 3,6 − 4,6 / 2 = 1,3 mm.

Bei einer gebogenen WP7113 wird der Flansch des geladenen Modells an die berechnete Körpermitte gesetzt. Die seitlichen Abstände der beiden Austritte vom jeweiligen Bein dürfen höchstens 0,01 mm betragen. Erst dann entfernt die Werkbank die starren Beine aus der dargestellten Instanz. Das Original bleibt unverändert. [Prüfung mit vier Farben und vier Einbaulagen](../tests/werkbank-beine.test.mjs).

## Befunde für andere Teile

- **TO-92 in `teile3d.js`** (behoben 15.12.2026, [`archiv/BUGS-ERLEDIGT.md`](archiv/BUGS-ERLEDIGT.md)): Laut Blue Rocket 2SC945 liegt von vorn auf die Flachseite E-C-B. Nachgemessen: Für B bei `dx` 0 und E bei `dx` 2 zeigte die Flachseite schon nach −z, falsch war sie für Lagen quer dazu; außerdem 4,8 × 3,0 statt 4,6 × 3,6 mm und der Aufdruck im Körper. Jetzt wie das Modell: Flachseite 1,3 mm vor der Beinreihe, Rücken 2,3 mm dahinter, in jeder Lage (`tests/koerper3d.test.mjs`).
- **LED-Kragen in `teile3d.js`** (behoben 15.12.2026): Ø 5,9 statt 5,8 mm, Höhe 8,6 statt 8,9 mm (Kingbright WP7113ID, S. 1).
- **Steckbrett, Lochplan anders als `raster.js`:** Verglichen wurden alle 830 Loch-Anker der .glb mit `lochLokal()`. Die 630 Feldlöcher stimmen nur gespiegelt: Reihe a liegt im Modell bei +z (Blender −y), in `raster.js` bei −z. Die Schienen liegen im Modell 8,5 und 9,5 Raster von der Mitte (steckbrett.py: 3 Raster von Reihe j zur inneren Schiene, nach Fritzing), in `raster.js` 7,5 und 8,5. Die Pole außen: im Modell oben −, unten +; in `raster.js` auf beiden Seiten +. Nach Spiegelung gleich: 680 von 830 Löchern. Welcher Lochplan einem echten BB830 entspricht, ist nicht gemessen. Als Träger darum nicht eingebunden.
- **Diode 1N4148** am 16.12.2026 korrigiert. Der Ring folgt wie die Widerstandsringe dem Mantel des Drehteils bis über die Endkappen.
- [Die Übernahme](../werkzeuge/modelle.mjs) überspringt die vier privaten Modelle vor dem Kopieren.

## Modellbelege und Ersatzkörper

Für Katalogtypen ohne geprüftes Modell (Tabelle oben) zeichnet Ohmwerk einen **Ersatzkörper** aus `teile3d.js`. Die Werkbank markiert ihn im Inspektor („3D-Körper · Ersatz“, mit Grund) und nennt, woher die Körpermaße kommen: Katalog mit Fundstelle, Modellbeleg oder offen. Für gebogene Teile ohne getrenntes Gehäuse und Drahtgeometrie bleibt der Ersatzkörper sichtbar. Das gilt auch bei fehlenden Dateien oder unpassenden Anschlüssen. Rechnung: [`public/ohm/modellstatus.js`](../public/ohm/modellstatus.js).

Fehlt etwas, erfasst der normale Ablauf einen **Modellbeleg** ([`werkzeuge/ohm/modellbelege.mjs`](../werkzeuge/ohm/modellbelege.mjs)): im Fenster mit „Maße belegen …“ am Inspektor, für Agenten mit `modellbeleg_eintragen`, lesen mit `modellbelege_lesen`.

| Teil | Regel |
|---|---|
| Herkunft | `datenblatt`: Hersteller, Teilenummer, Fundstelle mit Seite. `gemessen`: Messgerät und Datum, nur aus dem Fenster (ein Agent hat kein Messgerät am Teil) |
| Körper | `zylinder` (Durchmesser, Höhe), `axial` (Länge, Durchmesser), `quader` (Länge, Breite, Höhe) in mm, je größer 0 und höchstens 500 |
| Kontakte | `raster_mm` (Abgleich mit dem Fußabdruck im Katalog, Abweichung als Hinweis: dann werden die Beine gespreizt), `beine` (`laenge_min`, `biegung_abstand_min`, bei LEDs `kathode_kuerzer`, `kathode_toleranz`) |
| Prüfung | Vollständigkeit und Stimmigkeit, nicht am echten Teil. Nur `geprueft` wirkt: Körpermaße für Kollisionen, Beinlänge fürs Biegen. `unvollstaendig` nennt, was fehlt, und wirkt nirgends. Abweichung von belegten Katalogmaßen um mehr als 10 % ist ein Hinweis |
| Ablage | `<Daten>/ausgabe/modellbelege/belege.json`, nur dieser Rechner; der vorige Stand bleibt unter `frueher` (die letzten 10), `zurueckziehen: true` nimmt einen Beleg aus der Wirkung |

Ein Beleg ersetzt kein geprüftes 3D-Modell: Das Aussehen bleibt der vereinfachte Ersatzkörper. Ein neues geprüftes Modell kommt weiter über `bauteile/modelle.json` mit Messung an der .glb.

## Inventar

`bauteile/modelle.json` enthält keine Pfade, keine Namen von Nutzern, Geräten oder Konten und keine Teilenummern. Die Zuordnung zum Inventar bleibt bei den `teilenummern` des Katalogs (`werkzeuge/ohmwerk.mjs`). `tests/modelle-daten.test.mjs` prüft das.

## Tests

`node --test tests/modelle*.test.mjs tests/modellbelege.test.mjs tests/koerper3d.test.mjs`: Modellbelege (Herkunft, Grenzen, Wirkung, Agent ohne Messwerte), Maße der Ersatzkörper (LED, TO-92 in drei Lagen gegen das geprüfte Modell), Aufbau, jede Zahl mit Quelle, keine Pfade oder Namen, Status und Prüfungen, Pins der eingebauten Fassungen auf dem Fußabdruck (im 2,54-mm-Raster, wo `einbau.raster` gilt), Auswahl nach Werten, Lage aus gedrehten Pins. Liegen die Modelle in den Assets, misst der Test Box und Pin-Knoten jeder .glb nach.

## Bauteilvorschau und Maßprüfung vom 16.12.2026

[Recherche aller 28 Typen](MODELLRECHERCHE.md) und [Gegenprüfung](CC0-MASSABGLEICH.md). Beteiligte Fundstellen und Belege bleiben im Projekt. Es wurden keine fremden Modellpakete eingebaut.

- Die Bildvorschau wartet auf das Licht und die geladene Fassung. Der Schlüssel enthält Typ, Modellfassung, Dateiort, Ausschnitt und Helligkeit. Eine misslungene Übertragung wird erneut versucht. Die Auswahl der Stecklöcher verwendet denselben physischen Abstand wie die Werkbank.
- [Steckbretter und Schalter](entwuerfe/1676-steckbrett/LIESMICH.md) für 170, 400 und 830 Kontakte verwenden die Lochlagen des Rechenkerns. Die Werkbank behält unveränderte Bretter. Beim Wechsel gibt sie eigene Geometrie, Materialien und Leinwandtexturen frei. Der Zwischenspeicher behält gemeinsam genutzte GLB-Geometrie.
- Das Modell ESP32-S3-DevKitC-1 v1.1 hat eine Platine von 62,74 × 25,40 mm und 44 Kontakte im Raster 2,54 mm mit 22,86 mm Reihenabstand. [Zeichnung von Espressif](https://dl.espressif.com/dl/schematics/esp_idf/DXF_ESP32-S3-DevKitC-1_V1.1_20220429.pdf) vom 29.04.2022, [Anschlüsse und Tasten](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html) und [WROOM-1, S. 3](https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf#page=3). Die 28 mm breite USB-C-Fassung aus der vorhandenen Sammlung gehört zu einer anderen Bauform. Die Darstellung hier zeigt die WROOM-1-Variante mit zwei Micro-USB-Buchsen. Lage der Kleinteile aus der Zeichnung abgeleitet, Abstand zur Platinenkante gerundet. Höhen, Relief, Antennenmuster, unbemaßte Details und Farben sind Modellmaße. Kein Nachweis für Gehäusefreiraum oder HF-Eigenschaften. Bei abweichenden Pinpositionen wird keine passende Platine vorgetäuscht.
- [Mechanik und Grenzen](MECHANIK.md) sowie [Belege für die gezeichneten Körper](../tests/axial.test.mjs). Die Biegung ersetzt bei passenden LEDs nur die Beine.

## Eigene Modelle von Ohmwerk

Für das ESP32-S3-DevKitC-1 (Espressifs v1.1 und den Nachbau N16R8 mit 2 × USB-C in zwei Fassungen) und das runde TFT baut Ohmwerk eigene Modelle in Blender. Sie ersetzen in der Werkbank den Ersatzkörper aus `devkit3d.js` und die Stiftleiste. Die Einträge `esp32-s3-devkit` und `tft-gc9a01` aus der Modellsammlung bleiben unverändert.

| | ESP32-S3-DevKitC-1 v1.1 | ESP32-S3-DevKitC-1 N16R8, 2 × USB-C, PCB-Antenne | N16R8, 2 × USB-C, Anschluss für externe Antenne (U.FL) | Rundes TFT 1,28″ GC9A01 |
|---|---|---|---|---|
| Katalogtyp | `esp32-s3-devkitc-1` | `esp32-s3-devkitc-1-n16r8` (Hauptvariante) | `esp32-s3-devkitc-1-n16r8-ufl` | `tft-gc9a01-rund` |
| Skript | [`modelle/blender/esp32_s3_devkitc1.py`](../modelle/blender/esp32_s3_devkitc1.py) | [`modelle/blender/esp32_s3_n16r8.py`](../modelle/blender/esp32_s3_n16r8.py), `antenne='pcb'` | dasselbe, `antenne='ufl'` | [`modelle/blender/tft_gc9a01.py`](../modelle/blender/tft_gc9a01.py) |
| Datei (im Git) | `bauteile/modelle/esp32-s3-devkitc-1/v1-1.glb`, 3,1 MB | `bauteile/modelle/esp32-s3-devkitc-1-n16r8/2x-usb-c.glb`, 3,4 MB | `bauteile/modelle/esp32-s3-devkitc-1-n16r8-ufl/2x-usb-c-ufl.glb`, 3,5 MB | `bauteile/modelle/tft-gc9a01-rund/aywhp.glb`, 2,0 MB |
| Bounding Box (mm, x × y × z) | 70,013 × 13,244 × 25,4 | 63,44 × 13,374 × 27,94 | 63,44 × 13,374 × 27,94 | 36 × 11,012 × 44,045 |
| Anker | 44: `J1-1` … `J1-22`, `J3-1` … `J3-22` | 44: `J1-1` … `J1-22`, `J3-1` … `J3-22` | 44 wie links, dazu `ANKER_UFL` | 8: `GND` `VCC` `SCL` `SDA` `RES` `DC` `CS` `BLK` |
| größte Anker-Abweichung vom Raster | 0 mm | 0 mm | 0 mm | 0 mm |

**Bauen:** `Blender -b --factory-startup -P modelle/blender/bauen.py -- alle [bilder]`, einzeln `-- esp32`, `-- n16r8`, `-- n16r8-ufl` oder `-- tft` ([`docs/BEFEHLE.md`](BEFEHLE.md)). Blender 5.2.2, ohne HDRI, ohne Pfade in andere Projekte. Der Baukasten [`modelle/blender/baukasten.py`](../modelle/blender/baukasten.py) stammt aus dem ESP32-Skript der Modellsammlung. Die Schrift Inter (SIL OFL 1.1) liegt jedem Blender bei und wird nicht mitgeliefert.

**Rahmen:** Die .glb liegen schon im Rahmen von Ohmwerk. Der Ursprung liegt im Loch von Pin 1 auf der Trägeroberfläche, +x zeigt zum nächsten Pin, y nach oben. Darum gilt `einbau` ohne Drehung und ohne Versatz. Die Anker sitzen dort, wo die Stifte in den Träger gehen, also unter dem Kunststoff der Stiftleiste (2,5 mm, Norm). Die Werkbank kappt die Stifte 3 mm unter der Oberfläche.

**Auslieferung:** Die Einträge tragen `"wurzel": "ohmwerk"`. Der Server liefert sie unter `/datei/modelle/<id>/<datei>.glb` aus `bauteile/modelle/`, mit demselben Schutz wie die Assets ([`werkzeuge/web.mjs`](../werkzeuge/web.mjs)). `werkzeuge/ohm/web.mjs` meldet die Wurzel je Datei in `quellen`. Das Mac-Paket bekommt sie über Git. `werkzeuge/mac-paket.mjs` prüft nur, ob sie da sind.

### ESP32-S3-DevKitC-1 v1.1: Maße mit Fundstelle

| Maß | Wert | Fundstelle |
|---|---|---|
| Leiterplatte | 62,74 × 25,40, Fasen 0,5 | [DXF von Espressif](https://dl.espressif.com/dl/schematics/esp_idf/DXF_ESP32-S3-DevKitC-1_V1.1_20220429.dxf) vom 29.04.2022, Bemaßung und Ebene BOARD_OUTLINE |
| Stifte | 2 × 22, x 1,27 und 24,13, y 61,30 bis 7,96, Raster 2,54, Bohrung Ø 1,016 | DXF, Ebenen PADLAYER_TOP und TOOL_BOT |
| Modul WROOM-1 | 18 × 25,5 × 3,1, Träger 0,8, Schirm 15,8 × 17,6 ab 1,05, Antennenbereich 6, steht 6,275 über die Kante | [Datenblatt WROOM-1 v1.8, Abb. 10-1, S. 42](https://documentation.espressif.com/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf#page=42), Lage aus der DXF |
| Bauteile | Lage aus Lötflächen und Umrissen der DXF; Art laut [Schaltplan](https://dl.espressif.com/dl/schematics/SCH_ESP32-S3-DevKitC-1_V1.1_20221130.pdf): CP2102N (GQFN28), SGM2212-3.3 (SOT-223), SK68XXMINI-HS, rote LED, 1N5819HW, LESD5D5.0CT1G, zwei Micro-USB. C13, C14, R14 und C15 sind dort NC und fehlen im Modell | DXF, Schaltplan |
| Buchsen | zwei Micro-USB (UART an J2, USB an J4) | [User Guide v1.1](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html): „USB-to-UART Port: A Micro-USB port“, Kabel „Standard-A to Micro-B“ |
| Aufdruck | Stiftnamen, BOOT, RESET, UART, USB, RGB@IO38 an der Stelle der DXF | DXF, Ebene LAYNR3 |

Prüfungen in `bauteile/modelle.json`, alle bestanden: Leiterplatte 62,738 (Soll 62,74) und 25,4. J1-1 bis J1-22 messen 53,34 mm, J1-1 bis J3-1 messen 22,86 mm. Das Modul misst 25,5 × 18 mm, der Schirm 17,6 × 15,8 mm.

**Offen:** Höhen ohne Beleg sind im Skript als [GESCHÄTZT] markiert: Leiterplatte 1,6, Taster, RGB-LED, Gehäuse CP2102N 5 × 5 × 0,85, Micro-USB 7,5 × 2,55, Dioden und Stiftlänge unter der Leiste 6,0. Die Antennenbahn folgt nur der Skizze im Datenblatt. Die Pad-Form ist aus der Zeichnung abgelesen. Die Längen in der DXF weichen um 0,125 mm voneinander ab ([`BUGS.md`](BUGS.md)). Leiterbahnen sind nicht nachgebildet. Die Lagen im PCB-PDF von Espressif tragen den Vermerk „Proprietary“. Übernommen sind nur Maße und Lagen, keine Grafik und kein Logo.

### ESP32-S3-DevKitC-1 N16R8 mit 2 × USB-C: Maße mit Fundstelle

**Zwei Fassungen** (Stand 16.12.2026): die Hauptvariante „ESP32-S3-DevKitC-1 N16R8 (PCB-Antenne, ohne U.FL)“ und die Fassung „ESP32-S3-DevKitC-1 N16R8“ mit Anschluss für externe Antenne (U.FL). Der Nutzer wies nach der Ansicht in der Werkbank darauf hin, dass neben der Variante mit Antennenbuchse auch die Bauform ohne Anschluss für eine externe Antenne benötigt wird. Beide Fassungen haben dieselbe Leiterplatte, dieselben Pins und dieselben Maße. Sie unterscheiden sich nur am Modul:

| | `esp32-s3-devkitc-1-n16r8` (PCB-Antenne) | `esp32-s3-devkitc-1-n16r8-ufl` (U.FL) |
|---|---|---|
| Schirmblech | 15,8 × 17,6, Rechteck mit gerundeten Ecken, ohne Aussparung | 15,8 × 17,6 mit Aussparung oben rechts (3,6 × 3,3 [GESCHÄTZT]) |
| Antennenbuchse | keine | U.FL in der Aussparung, Lage abgelesen, Größe [GESCHÄTZT]; zwei Kleinteile daneben |
| Aufdruck des Schirms | keiner: nicht belegt, die Oberseite des Exemplars ist auf keinem Foto | „WIFI+BT MODEL“ und „ISM 2.4G 802.11 b/g/n“ (ohne Zeichen und Logos) |
| Fundstelle | [Datenblatt WROOM-1 v1.8, Abb. 10-1, S. 42](https://documentation.espressif.com/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf#page=42) (Schirm ohne Aussparung); Vorlage für den Schirm: `esp32_s3_devkitc1.py`. Gegenprobe: das Modell in der Modellsammlung (`esp32_s3_devkit.py`) zeigt ebenfalls einen glatten Schirm | Produktbild des Händlers diymore (2er-Pack mit Antennen), Lage abgelesen |

Die Datei der Fassung U.FL ist die bisherige `.glb` unter neuem Namen. Neu gebaut aus dem Skript mit `antenne='ufl'` ist sie bytegleich. Im Inventar trennt der Katalogeintrag `inventar` die Fassungen: Die Hauptvariante nimmt nur Teile mit „PCB-Antenne“ im Namen, die Fassung U.FL nur Teile ohne.

Vorliegende Bauform: „ESP32-S3-DevKitC-1 N16R8 · ESP32-S3-WROOM-1, 16 MB Flash, 8 MB Octal-PSRAM, 44 Pins, 2 × USB-C“, ein Nachbau (Händler diymore, „Dual Type-C“). Es folgt dem YD-ESP32-S3 von VCC-GND Studio: Aufdruck USB, COM und USB-OTG auf der Unterseite, Wandler CH343P (USB-Kennung `1a86:55d3`). Das Modell des Typs `esp32-s3-devkitc-1` zeigt dagegen Espressifs Board mit zwei Micro-USB-Buchsen; nach der Ansicht in der Werkbank wies der Nutzer auf den Unterschied zu USB-C hin.

Belege (interne Unterlagen, nicht veröffentlicht, außer den verlinkten Herstellerdatenblättern):

- **Maßbild** „YD-ESP32-S3 metrisch“ (VCC-GND Studio, [github.com/vcc-gnd/YD-ESP32-S3](https://github.com/vcc-gnd/YD-ESP32-S3), `ESP32-S3-Metric.pdf`): ein Altium-Druck der Leiterplatte mit Bemaßung. Die Lagen aller Lötflächen, Schlitze, Löcher und des Aufdrucks sind aus den Vektoren der Zeichnung gemessen, nicht aus einem Bild. Der Maßstab gilt je Achse aus der Bemaßung: quer aus 27,94 und 25,40, längs aus 57,15 und 53,34. Die Zeichnung ist längs um 0,17 % gestreckt (11,558 statt 11,538 Einheiten je mm); beide Bemaßungen je Achse stimmen damit auf 0,001 mm.
- **Schaltplan** YD-ESP32-S3-COREBOARD V1.4 (VCC-GND Studio, 23.09.2022): Bauteile und Netze.
- **Datenblatt** der Buchse [XUNPU TYPEC-304-BCP16](https://www.lcsc.com/datasheet/C720629.pdf) (Dongguan XunPu Electronics, Zeichnung Rev. A, LCSC C720629; der Schaltplan nennt diese Buchse). Geladen am 16.12.2026 (213 kB). Zum Vergleich das Datenblatt der gleichen Bauform [HRO TYPE-C-31-M-12](https://www.lcsc.com/datasheet/C165948.pdf) (118 kB): Tiefe der Beine „4−1.01“.
- **Fotos:** Produktbild des Händlers diymore (Oberseite) und Foto der Unterseite eines Exemplars vom 05.12.2026 (nicht veröffentlicht).

| Maß | Wert | Fundstelle |
|---|---|---|
| Leiterplatte | 57,15 × 27,94, rechte Ecken | Maßbild: Bemaßung „57.15mm“ und „27.94mm“ |
| Stifte | 2 × 22, Raster 2,54, Reihen 25,40 auseinander, je 1,27 vom Rand, Stift 1 und 22 je 1,905 von der Kante | Maßbild: „25.40mm“, „53.34mm“, „1.91mm“ |
| Lötaugen | Ø 1,50, Stift 1 beider Reihen quadratisch 1,50; Bohrung Ø 1,0 [GESCHÄTZT] | Maßbild (Strichbreite der Pads); Bohrungen fehlen in der Zeichnung |
| Modul | WROOM-1-Form 18 × 25,5 × 3,1, Schirm 15,8 × 17,6 ab 1,05; Antennenkante 63,39 von der USB-Kante, steht 6,24 über | Maßbild „63.39mm“; [Datenblatt WROOM-1 v1.8, Abb. 10-1, S. 42](https://documentation.espressif.com/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf#page=42) |
| Modul, Aussehen | je Fassung, siehe oben | Datenblatt WROOM-1 (PCB-Antenne), Produktbild des Händlers (U.FL) |
| Buchsen | zwei USB-C, Mitte 8,001 (USB, nativ, links) und 19,939 (COM, CH343P, rechts) von der Kante bei J1; 11,938 auseinander | Maßbild: Mitte der Schlitze und Löcher; Schaltplan: USB2 an GPIO19/20, USB1 am CH343P; Foto der Unterseite: Aufdruck USB links, COM rechts |
| USB-C-Mantel | Langloch außen 8,94 × 3,16, Blech 0,30, Öffnung 8,34 × 2,56, Länge 7,35, 0,10 über der Leiterplatte (Höhe 3,26) | Datenblatt TYPEC-304-BCP16: „8.94“, „7.35“, „3.26“, „8.34“, „2.56“, „SHELL: SUS, T=0.30mm“ |
| USB-C innen | Zunge 6,69 × 0,70, Spitze 0,34 hinter der Stirn, Grund 4,79 tief, Rastung 6,27 breit von 1,51 bis 3,12; 8 Kontakte je Seite (A1, A4–A9, A12) im Raster 0,50, 0,25 breit [GESCHÄTZT] | Datenblatt: Schnitt A-A „6.69“, „4.45“, „4.79“, Schnitt B-B „0.70“, Belegungstabelle |
| USB-C Laschen | Beine 0,80 und 1,10 breit, 2,60 und 6,75 hinter der Stirn, in Schlitzen 8,64 auseinander, 1,01 tief [GESCHÄTZT]; Zapfen Ø 0,50 im Abstand 5,78 in Löchern Ø 0,70; 16 Lötbeine 0,30 hinter dem Gehäuse | Datenblatt Seitenansicht und Draufsicht; Maßbild: Schlitze und Löcher |
| USB-C Stirn | 0,05 vor der Kante der Leiterplatte | gerechnet: Schlitzmitte im Maßbild minus Abstand der Beine laut Datenblatt (2,532 − 2,60 = −0,068; 6,713 − 6,75 = −0,037); das Foto der Unterseite zeigt keinen Überstand |
| Bauteile | Lage aus den Lötflächen im Maßbild, Namen aus den Pad-Texten der Zeichnung; Art laut Schaltplan: CJ6107A33GW (SOT-223), XL-5050RGBC-WS2812B, SS8050 (SOT-23), D1–D3, LEDs PWR (rot), TX, RX (0603), Taster RST und BOOT, 1206 (C3, C4), 0402 | Maßbild, Schaltplan; Bauformen nach Norm |
| Wandler U2 | CH343P als QFN16 3 × 3 [GESCHÄTZT] auf der Mitte der Lötflächen von U2 | Schaltplan V1.4 (16 Anschlüsse), Produktbild (quadratisch); das Maßbild zeigt dort ein Gehäuse mit 10 Anschlüssen (ältere Fassung); die Modellsammlung las aus Produktbildern die Mitte 0,6 mm weiter zu J3 und 1,1 mm weiter zum Modul ab |
| Aufdruck | Stiftnamen links lesend von oben nach unten, rechts von unten nach oben, „14“ und „19“ waagrecht neben den Buchsen, RST, BOOT, RGB, IN-OUT, Rahmen der Bauteile; Versalhöhe 1,17 | Maßbild; Schrift Inter statt der Plotschrift, Länge je Zeile wie in der Zeichnung |
| Farben | schwarzer Lack, weißer Aufdruck, gelbe Stiftleisten, silberne Stifte | Produktbild, Foto der Unterseite |

**Reihenabstand 25,40 mm (10 Raster, `dz` −10):** Das Maßbild bemaßt 25,40 Mitte zu Mitte. Das Foto der Unterseite eines Exemplars bestätigt das unabhängig: Die Haltelaschen einer Buchse liegen 372 px auseinander, das sind 8,64 mm laut Datenblatt, also 43,1 px/mm. Die Innenkanten der gelben Leisten liegen 994 px auseinander, das sind 23,08 mm, dazu zweimal 1,25 mm Kunststoff bis zur Stiftmitte: 25,6 mm. Die Perspektive des Fotos lässt etwa ± 0,5 mm offen. Espressifs 22,86 mm sind damit ausgeschlossen, denn dann lägen die Innenkanten 2,5 mm (über 100 px) näher beieinander. Die Modellsammlung hatte aus Produktbildern 25,4–25,8 abgelesen.

**Steckbrett:** Auf dem 830er Steckbrett sitzt J1 in Reihe j und J3 in Reihe b, oder J1 in i und J3 in a. Frei bleibt nur auf einer Seite eine Reihe (a bzw. j), auf der anderen keine. Für Leitungen auf beiden Seiten kommen zwei Steckbretter nebeneinander.

Prüfungen in `bauteile/modelle.json`, für beide Fassungen bestanden: Leiterplatte 57,15 × 27,94, J1-1 bis J1-22 53,34, J1-1 bis J3-1 25,40, USB-Kante bis Antennenkante 63,39, Modul 25,5 × 18, Schirm 17,6 × 15,8, Mantel der Buchse 8,94 × 3,16 × 7,35, Mitten der Buchsen 11,938 auseinander.

Prüfbilder (nicht im Git): Blender `ausgabe/probebilder-1676/esp32-s3-devkitc-1-n16r8{,-ufl}-{schraeg,oben,usb,usb_nah,modul}.png` (`modul`: Nahbild des Moduls), Werkbank `ausgabe/probebilder-1676/werkbank-n16r8-pcb-und-ufl-hell.png` (beide Fassungen auf einem Steckbrett) und `werkbank-n16r8-{uebersicht,oben,usb,usb_nah}.png`.

**Offen:** Der Reihenabstand ist am Board noch nicht mit dem Messschieber gemessen. Höhen ohne Beleg sind [GESCHÄTZT]: Leiterplatte 1,6, Taster 1,4 mit Knopf Ø 1,9 × 0,45, RGB-LED 1,6, Dioden 1,05, QFN 0,75, 1206 1,6, U.FL 1,25, Stiftlänge 6,0, bei U.FL dazu die Buchse 1,25. Die Oberseite des Exemplars ist auf keinem Foto: Bei der Hauptvariante ist der Aufdruck des Schirms nicht belegt und darum nicht gezeichnet; bei der Fassung U.FL kommen Aufdruck und Buchse nur vom Produktbild. Der Radius der Schirmecken (0,28) und die Antennenbahn folgen der Skizze im Datenblatt. Die Lage des Wandlers U2 ist für die Fassung mit QFN nicht belegt. Die Löcher der Zapfen im Maßbild (Ø 0,70, 5,96 auseinander) weichen vom Datenblatt ab (Ø 0,65, 5,78). Lötbrücken RGB und IN-OUT sind offen gezeichnet, ihr Zustand ist nicht gesehen; Farbe der LEDs TX und RX nicht belegt. Die Unterseite (Aufdruck USB, COM, USB-OTG, ESP32-S3, Lötbrücken USB-OTG und USB-JTAG) und Leiterbahnen sind nicht nachgebildet. Aus Maßbild und Datenblatt sind nur Maße und Lagen übernommen, keine Grafik und keine Plotschrift.

### Rundes TFT GC9A01

Das Skript ist eine Kopie des Modells `tft_gc9a01.py` aus der Modellsammlung. Es hat drei Änderungen:

- Anker mit den Namen aus dem Katalog.
- `fuer_ohmwerk()`: Bildschirm aus, Lack 20 px/mm, Bildspeicher 240 × 240.
- Neue Schrift im Bildspeicher.

Die 5×7-Schrifttafel hatte laut Modellsammlung eine ungeprüfte Herkunft. Sie ist entfernt. `Bild.text` rastert jetzt Inter (OFL 1.1) auf die Pixel (Probebild `ausgabe/probebilder-1676/tft-bildspeicher-test.png`, nicht im Git). Das Modul liegt mit dem Glas nach oben über dem Träger. Von GND nach BLK zeigt +x, die Platine zeigt nach +z.

Prüfungen gegen [DisplayModule DM-TFTR128-446](https://www.displaymodule.com/) (laut Skript): Hintergrundlicht 35,599 (Soll 35,60) und 38,098 hoch (Soll 38,10). GND bis BLK misst 17,78 mm. **Offen:** Die Platine (36 × 44) und die Lage der Teile sind nur aus Fotos abgelesen.

### Tests

`node --test tests/modelle-eigene.test.mjs` läuft ohne Blender und liest die .glb. Der Test prüft:

- Name und Lage aller Anker im Raster, höchstens 0,05 mm daneben; bei beiden N16R8 auf 0,01 mm.
- Die Box und jede Prüfung aus `modelle.json`: `teil` (Größe eines Knotens), `abstand` (zwischen zwei Ankern) und `lage` (mit `anker`: Lage eines Ankers je Achse auch mit `knoten` und `grenze`: Grenze `min` oder `max` eines Knotens je Achse, etwa gegen eine am Foto vermessene Lage mit `tol` 0,3 mm). Lagen aus einem Foto gelten erst als geprüft, wenn sie so eingetragen sind; Augenmaß reicht nicht.
- Die Leiterplatte des ESP32 v1.1: 62,74 × 25,40; die beider N16R8: 57,15 × 27,94, J3 zehn Raster neben J1, Mantel beider USB-C 8,94 × 3,16 × 7,35, Stirn höchstens 0,1 mm vor der Kante.
- N16R8: Die Hauptvariante hat keine Buchse, keine Kleinteile daneben und keinen Aufdruck auf dem Schirm, die Fassung U.FL hat alle drei; Maße, Pins und Hinweis sind gleich; das Inventar trennt die Fassungen am Namen.
- Dateigröße unter 4 MB.
- Die Auswahl für die Werkbank.
- Den Weg `/datei/modelle/`, ohne Ausbruch aus dem Ordner.

### Erweiterte Sortimente, Motortreiber und Halbleiter (16.12.2026)

Zusätzlich zu den vier Platinen oben liefert Ohmwerk neun weitere eigene Modellgruppen (`"wurzel": "ohmwerk"`) mit zusammen 69 `.glb`-Dateien (der Endschalter) in `bauteile/modelle/` sowie zwölf neu verknüpfte Fassungen geprüfter Modelle aus `assets/Elektronik/`:

| Gruppe (`modelle.json`) | Skript | Fassungen | Katalogtypen & Maßbelege |
|---|---|---|---|
| `elko-jccon` | [`modelle/blender/elko_jccon.py`](../modelle/blender/elko_jccon.py) | 36 | `elko-470u-10v` … `elko-470u-63v` (Ø 5×11 bis Ø 13×25 mm laut Maß- und Wertetabelle des 36-Werte-Sortiments; Drahtraster nach Nichicon VR CAT.8100Z S. 1) |
| `kerko-scheibe` | [`modelle/blender/kerko_scheibe.py`](../modelle/blender/kerko_scheibe.py) | 9 | `kerko-100p` … `kerko-100n` (NIC Components NCD Series Class II/III S. 2: Ø max. 6,0 / 7,0 / 8,0 mm, Raster 2 × 2,54 = 5,08 mm; `kerko-10p` … `kerko-68p` bleiben mangels Klasse-I-Maßblatt ohne `koerper`) |
| `tmc2209-stepstick` | [`modelle/blender/tmc2209_stepstick.py`](../modelle/blender/tmc2209_stepstick.py) | 1 | `tmc2209-stepstick` (Platine 20,32 × 15,24 × 1,6 mm, Reihenabstand 12,70 mm = 5 Raster nach Pololu StepStick-Maßzeichnung; TMC2209-LA QFN28 5 × 5 × 0,85 mm unten, 2 × R110 alle Lagen am Foto vermessen: Kühlfläche 10,19 × 9,84 mm mittig, Trimmer RP1 an der Kante neben VM, drei Prüflöcher im Dreieck neben EN, Schriftzug quer am Ende DIR/GND, keine Pinnamen, 17 Prüfungen `lage`) |
| `uln2003a-dip16`, `uln2803a-dip18` | [`modelle/blender/uln2803_dip18.py`](../modelle/blender/uln2803_dip18.py) | 2 | `uln2003a-dip16` (TI Package N, 19,30 × 6,35 × 4,57 mm), `uln2803a-dip18` (TI Package N 4040050/D, 23,24 × 6,60 × 4,32 mm) |
| `diode-axial` | [`modelle/blender/diode_axial.py`](../modelle/blender/diode_axial.py) | 5 | `diode-fr107` (DO-41), `diode-1n5399` & `diode-fr207` (DO-15), `diode-1n5408` & `diode-1n5822` (DO-201AD, mit Drahtstärkenwarnung für Steckbretter); `diode-1n5819` nutzt `diode/1n5819` |
| `transistor-to92-ow` | [`modelle/blender/transistor_to92.py`](../modelle/blender/transistor_to92.py) | 14 | `npn-2n3904`, `npn-bc546b`, `npn-s8050`, `pnp-2sa1015`, `npn-2sc1815`, `npn-2n2222`, `pnp-2n3906`, `pnp-2n5401`, `npn-2n5551`, `pnp-s9012`, `npn-s9013`, `npn-s9014`, `pnp-s9015`, `npn-s9018` (herstellergerechte Pinfolge und Flachseite nach −z) |
| `stiftleiste-1x4` | [`modelle/blender/stiftleiste_1x4.py`](../modelle/blender/stiftleiste_1x4.py) | 1 | `stiftleiste-1x4` (W+P Products Serie 943 Abmessung 12: Isolierkörper 10,16 × 2,50 × 2,50 mm, Vierkantstifte 0,635 × 11,30 mm) |
| `endschalter-rollenhebel` | [`modelle/blender/endschalter_rollenhebel.py`](../modelle/blender/endschalter_rollenhebel.py) | 1 | `endschalter-rollenhebel`, neben dem Träger (`frei`, Anker COM, NO, NC in den Löchern der Lötfahnen). Seit, Maße nach Omron SS-5GL2 (Datenblatt S. 6): Gehäuse 19,8 × 6,4 × 10,2 mm, Löcher 9,5 auseinander, Lötfahnen im Abstand 8,8 und 7,3, Rolle Ø 4,8 × 3,2, Hebel in Ruhestellung bei FP max. 19,3; Seitenansicht über die Zeichnung gelegt. Das Exemplar ist nicht nachgemessen |
| Verknüpfte `Elektronik/`-Fassungen | `bauteile/modelle.json` | 12 | `sht45-adafruit-5665` (`sht45`), `lm324-dip14`, `lm386-dip8`, `lm393-dip8`, `ne5532-dip8`, `ua741cp-dip8`, `pc817-dip4` (`dip-ic`), `elko-47u-160v` (`elko/47u160`), `diode-1n5819` (`diode/1n5819`), `led-5mm-weiss` (`led-5mm/weiss`), sowie neben dem Träger (`frei`): `lademodul-tp4056-usbc` (`tp4056/usbc`), `akku-18650` (`batterie/18650`), `akku-lipo-603040` (`batterie/lipo`) |

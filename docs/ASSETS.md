# Regeln für 3D-Bauteile (Assets)

Diese Regeln gelten für jedes neue oder geänderte 3D-Modell, das die Werkbank zeigt: die eigenen Modelle (`modelle/blender/`, `bauteile/modelle/`, Einträge mit `"wurzel": "ohmwerk"`) und die Fassungen, die `bauteile/modelle.json` einbaut. Grundsatz: Ein Modell bildet das echte Teil ab, jedes Maß hat eine Herkunft, und nichts wird erfunden.

## 1. Aussehen

| Bereich | Regel | Wie geprüft |
|---|---|---|
| Realismus | Technisch realistisch. Im direkten Vergleich mit Produktfotos muss das Modell bestehen. | Probebilder neben Fotos (Abschnitt 4) |
| Geometrie | Saubere Flächen, gerundete Kanten, echte Bohrungen und Aussparungen als Geometrie (je Form ein eigener Schneider), keine Löcher als Textur. | Probebilder, Prüfungen `teil` und `lage` |
| Werkstoffe | Metall, Kunststoff, Leiterplatte (Lötstopplack, Kupfer, Gold), Glas und Lötzinn sichtbar verschieden. Einfache PBR-Werte; Metall mit eigenem Rauheitswert. | Probebilder; `werkstoff()` in `public/ohm/modelle3d.js` korrigiert nur Rauheit 1 bei Metall |
| Detailgrad | Einzelne Pins, Lötstellen, Leiterbahnen, SMD-Teile und mechanische Einzelteile, so weit sie in der Werkbank aus der Nähe sichtbar sind. Je `.glb` höchstens 4 MB, Texturen klein. | `tests/modelle-eigene.test.mjs` (Dateigröße) |
| Beschriftung | Aufdrucke als echte Geometrie (Schrift Inter, SIL OFL 1.1, liegt Blender bei), sauber gesetzt und lesbar. Lage und Text nach Foto oder Zeichnung; nichts erfinden. Marken nur so, wie sie auf dem echten Teil stehen. | Probebilder; Markenhinweis in `THIRD_PARTY_NOTICES.md` |
| Licht | Probebilder mit gesteuerten Flächenlichtern im Skript, weiche Schatten, ohne HDRI-Datei (`modelle/blender/bauen.py`). In der Werkbank gilt das Studiolicht der App. | Probebilder |
| Vorschaubild | Die Bibliothek zeigt das Vorschaubild der App (`public/ohm/vorschau.js`, gleiches Licht für alle Typen). | Vorschau in der Bibliothek |

## 2. Konstruktion

| Regel | Umsetzung |
|---|---|
| Maßstab 1:1 in Millimetern, z oben | Blender rechnet in mm mit z oben. Der Export (glTF, `export_yup`) macht aus (x, y, z) die Achsen (x, z, −y). |
| Rahmen | Teile auf dem Träger: Ursprung im Loch von Pin 1 auf der Trägeroberfläche, +x zum nächsten Pin, y oben (glTF). Dann gilt `einbau` ohne Drehung und ohne Versatz. Teile neben dem Träger (`frei`): Unterkante auf dem Tisch, Mitte des Umrisses im Ursprung (`freiUmriss` in `public/ohm/modellmass.js`). |
| Maße zentral, mit Herkunft | Alle Maße stehen oben im Skript als benannte Konstanten in mm. Jede Konstante mit einer Zahl trägt im Kommentar eine Kennung in eckigen Klammern (Tabelle unten). Eigene Kürzel für ein Dokument (etwa `[SS]`, `[TMC]`) erklärt eine Kommentarzeile im Kopf oder über den Maßen, die mit dem Kürzel beginnt, mit voller Fundstelle: Hersteller, Dokument, Seite, Stand. Eine Erläuterung nach Doppelpunkt ist erlaubt (`[Foto: Ecke rund]`). |
| Passungsmaße nie schätzen | Passungsmaße sind die Maße, mit denen die Werkbank rechnet: Raster und Lage der Pins und Anker, Reihenabstand, Steckhöhe im Träger, Lage und Durchmesser von Befestigungslöchern, Körpermaße für die Kollisionsprüfung und Beinlängen fürs Biegen. Sie kommen nur aus Datenblatt, Norm, Maßbild des Herstellers oder Händlers, offenen Platinendaten, einer Messung am Teil oder einer Rechnung daraus. Fehlt der Beleg, bleibt `[GESCHÄTZT]` stehen, und das Maß kommt mit Messanweisung unter `offen` des Modells in `bauteile/modelle.json`. |
| Mikro-Details vereinfachen, gekennzeichnet | Radien, Kanten, Farben, Innenleben, Lötkontur und aus Fotos abgelesene Werte ohne Wirkung auf die Werkbank dürfen vereinfacht sein. Sie tragen `[GESCHÄTZT]`, `[Foto]` oder `[Abgel.]` und werden nie als gemessen ausgegeben. |
| Jedes Einzelteil ein Objekt | Je Teil ein eigener Knoten mit festem Namen (Leiterplatte, Gehäuse, Buchse, Kühlfläche …). Die Prüfungen `teil` und `lage` mit `knoten` in `bauteile/modelle.json` messen an diesen Knoten. |
| Anker je Anschluss | Je elektrischem Anschluss ein leerer Knoten, benannt wie der Pin im Katalog, an der Stelle, wo der Pin in den Träger geht (bei Stiftleisten unter dem Kunststoff). Leitungen, Strompunkte der Simulation und Beschriftungen setzen dort an. Abweichung vom Raster höchstens 0,05 mm. |
| Bewegliche Teile einzeln | Eigener Knoten mit Drehpunkt in der echten Achse (Tasterkappe, Poti-Welle, Hebel, Joystick), damit die Werkbank sie einzeln stellen kann. Die Ruhestellung folgt dem Datenblatt und ergibt die größte Höhe für die Kollisionsprüfung (Beispiel Endschalter, FP max.). |
| Funktionen unabhängig steuerbar | LED-Gehäuse und Chip, Displayfläche und Tasten bekommen eigene Werkstoffe mit festen Namen. Die Werkbank steuert sie über `leuchten` in `bauteile/modelle.json` (Muster der Werkstoffnamen); die Simulation setzt so die Helligkeit nach dem Strom. |
| Exemplare unabhängig | Jedes Exemplar bekommt eigene Werkstoffe; nur die Geometrie wird geteilt (`modellFuer` in `public/ohm/modelle3d.js`). Ein Zustand lebt darum nur in Werkstoffen und Knoten, nie in verformter Geometrie. |

**Kennungen für die Herkunft:**

| Kennung | Bedeutung | Für Passungsmaße |
|---|---|---|
| `[Datenblatt]`, eigenes Kürzel eines Datenblatts | Herstellerangabe, Seite im Kopf | ja |
| `[Norm]` | Norm oder Normzeichnung (etwa JEDEC MS-001, 2,54-mm-Raster) | ja |
| `[Maßbild]` | Maßzeichnung des Herstellers oder Händlers | ja |
| `[Messung]` | am Teil gemessen, mit Messgerät und Datum im Kopf | ja |
| `[Rechnung]` | aus belegten Werten gerechnet, Rechenweg im Kommentar | ja |
| `[Katalog]` | Wert aus `bauteile/katalog.json`, der dort eine Fundstelle hat | ja |
| `[Modell]`, `[Modellmaß]` | Festlegung des Modells ohne Wirkung auf die Passung, Grund im Kommentar | nein |
| `[Foto]`, `[Abgel.]` | aus einem Foto oder einer Zeichnung abgegriffen; Erläuterung nach Doppelpunkt erlaubt, etwa `[Foto: Ecke rund]` | nur als Lage mit Toleranz, geprüft in `bauteile/modelle.json` |
| `[GESCHÄTZT]` | ohne Beleg | nein: dann Eintrag unter `offen` |
| `[Darstellung]` | Darstellungswert ohne Maß (Segmentzahl, Texturauflösung, Einheit) | nein |

## 3. Dateien

| Datei | Inhalt |
|---|---|
| `modelle/blender/<teil>.py` | Modellskript mit `fuer_ohmwerk()`, gebaut mit dem Baukasten `modelle/blender/baukasten.py` |
| `modelle/blender/bauen.py` | ein Bauskript für alle eigenen Teile (`MODELLE`, `ANSICHTEN`), ein Befehl baut alles neu |
| `bauteile/modelle.json` | Fassungen, Einbau, Anker, Prüfungen (`teil`, `abstand`, `lage`), Quellen, Lizenz, `offen`; gelesen von `tests/modelle-eigene.test.mjs`, läuft ohne Blender in jeder Pflichtprüfung |
| `bauteile/modelle/<id>/<fassung>.glb` | je Fassung eine Datei, höchstens 4 MB; die `.blend` entsteht aus dem Skript und liegt nicht im Repo |

**Export in eine Modellsammlung:** `node werkzeuge/modellsammlung.mjs [ids…]` schreibt je Asset nach `ausgabe/modellsammlung/<id>/` ein eigenständiges Modellskript mit eingebettetem Baukasten und der Schnittstelle `baue(fassung, ort, drehung, massstab, auf_tisch)`, ein Bau- und ein Prüfskript sowie einen Eintrag `<id>.asset.js`. Den Ort der Sammlung nennt die Umgebungsvariable `MODELLSAMMLUNG` oder die Einstellung `modellsammlung.ordner`. Es läuft immer nur ein Blender zur Zeit (`--parallel 1`); vor jedem Start prüft das Werkzeug den freien Speicher (`speicherFrei()` in `werkzeuge/ohm/plattform.mjs`). `--nur-pruefen` prüft fertige Dateien neu, `--nur-skripte` schreibt nur Skripte und Einträge. `tests/modellsammlung.test.mjs` prüft die erzeugten Dateien ohne Blender.

## 4. Prüfen, bevor ein Modell fertig ist

1. `npm run check` grün, darin `tests/modelle-eigene.test.mjs` (Anker, Box, Prüfungen, Dateigröße) und `tests/assets-regeln.test.mjs` (Herkunft der Maße).
2. Probebilder aus mindestens drei Blickrichtungen (`bauen.py -- <teil> bilder`) neben Produktfotos und Maßzeichnung. Zeichnung oder entzerrtes Foto über das Modell legen, Lagen messen und jede Lücke nennen. Lagen aus dem Foto gelten erst als geprüft, wenn sie als `lage` mit Toleranz in `bauteile/modelle.json` stehen.
3. In der Werkbank einsetzen: Pins im Loch, keine Kollision mit Nachbarn, Leuchten und bewegliche Teile funktionieren, zwei Exemplare nebeneinander unabhängig.
4. Was offen bleibt, steht unter `offen` des Modells.

## 5. Farben

Die Werkbank zeigt Potentiale in Paul Tol BuRd und Kurven in farbenblind-tauglichen Farben. Grund: Sie muss hell und dunkel lesbar sein, und Rot, Grün und Orange melden dort Fehler, Fertiges und Offenes.

## 6. Altbestand

`tests/assets-regeln.test.mjs` zählt je Skript die Konstanten mit Zahl, aber ohne Kennung. Neue Skripte müssen bei 0 liegen. Bestehende dürfen nicht mehr werden; wer ein Skript anfasst, trägt die fehlenden Kennungen nach. Die erlaubten Zahlen je Skript stehen in `ALTBESTAND` im Test.

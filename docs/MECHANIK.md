# Mechanik im Steckbrett

Ohmwerk prüft, ob ein Aufbau mechanisch so gesteckt werden kann, wie er gezeichnet ist: Halt im Kontakt, Biegeradius, abgewickelte Länge
und Kollisionen mit frei verlaufenden Steckbrücken. Jede Aussage braucht einen Beleg. Was nicht belegt ist, steht als **offen** da; Ohmwerk
behauptet dann weder „hält“ noch „hält nicht“.

## Dateien

| Datei | Inhalt |
|---|---|
| `public/ohm/leitung.js` | Form der Steckbrücke aus Weg und Höhe (nach der Drahtfolge), abgewickelte Länge, Maße der Leitung mit Herkunft, gemessene Werte als Eingabe |
| `public/ohm/wege.js` | Weg jeder Steckbrücke um Körper, Beine und ältere Brücken: Raster, Höhen, A*, genaue Nachprüfung |
| `public/ohm/beine.js` | Wege der Beine mit Biegeradius, abgewickelte Länge, Mindesthöhe, Reichweite, Beine liegender Teile (`axialBeinWege`) |
| `public/ohm/mechanik.js` | Halteprüfung je Stecker (Drahtstärke, Einstecktiefe, Haltekraft), Mechanik des Trägers, Vorlagen |
| `public/ohm/teile3d.js` | nur `bein`, `ledBein`, `leitungsKurve`, `leitungKoerper`: zeichnen genau die Punkte aus `leitung.js` und `beine.js` |
| `werkzeuge/kollision.mjs` | Kollisionen der Brücken (Art `leitung`), `leitungenAufloesen`, `mechanikPruefen`, `leitungRohr` |
| `tests/mechanik.test.mjs` | Prüfungen ohne Server und ohne Fenster, dazu `beine`, `kollision`, `koerper3d`, `werkbank-beine` |

## Gleiche Geometrie überall

Renderer, Server und Kollisionsprüfung rechnen mit denselben Punkten:

- **Steckbrücke:** `leitungsLinie(a, b, leitungsOptionen(a, b, leitung))`. Der Schlauch in `teile3d.js` folgt genau diesen Punkten und hat den
  Außendurchmesser der Leitung. `leitungLaengeMm` rechnet die Länge derselben Form genau (Bögen statt Sehnen; Unterschied zur gezeichneten
  Länge unter 0,05 mm). `kollision.mjs leitungRohr` nimmt dieselbe Linie, auf die Oberfläche bezogen.
- **Beine:** `beinWege(pins, biegungWelt(…))` für den Vierkant in `ledBein` und für `beinStrecken` in den Kollisionen.

Der Test „Gleiche Geometrie“ misst das am gezeichneten three.js-Körper nach.

### Form der Steckbrücke

Wie in der Drahtfolge (Modellsammlung): 3 mm im Loch, blank bis 0,35 mm über dem Lochmund, senkrecht
hoch, Biegung in die Waagrechte, auf einer Höhe den Weg in der Draufsicht entlang, Ecken mit demselben Radius, Biegung senkrecht ins Ziel. Der
Radius der Mittellinie ist höchstens 1,6 mm (Modellmaß aus der Drahtfolge), bei einem belegten Mindestradius innen entsprechend größer; jedes
Ende eines Stücks nimmt höchstens seine Hälfte. Die tiefste Höhe ist 0,35 + 1,6 = 1,95 mm. Länge genau aus Geraden und Bögen.

Bis 16.12.2026 lief jede Brücke als Bügel gerade von Loch zu Loch, mit großen Viertelbögen und einem Scheitel von 0,22 × Abstand (2,5 bis 16 mm).
Er kannte die Körper dazwischen nicht und lief durch Platinen und Displays. Davor war der Bogen eine Bézierkurve, deren Schlauch sich bei vielen
Abständen in sich selbst gefaltet hätte.

### Weg der Steckbrücke (`wege.js`)

Nutzer, 16.12.2026: „Du sollst nicht die Drähte bauen, sondern die Mathematik dahinter, damit es nicht mehr passiert. Nicht tricksen.“
Geprüft am 16.12.2026 auf Korrektheit und Effizienz des kürzesten Wegs. Die zehn Befunde und die Neufassung danach stehen in `docs/BUGS.md`, die Prüfungen in
`tests/wege-pruefung.test.mjs`.

- **Hindernisse:** Hüllen der Körper (`kollision.mjs`; Module mit geprüftem 3D-Modell bekommen ihre Hülle aus dem gemessenen Umriss der .glb,
  Teile mit `koerper` im Katalog aus dem Datenblatt), Beine als Strecken (gerade und gebogene LED-Beine, Beine liegender Teile), Pins ohne
  bekannten Verlauf als Pfosten bis zur Oberkante ihres Teils (ohne Hülle: unbekannt hoch), die Mittellinien der schon verlegten Brücken und die
  Enden der noch folgenden (Pfosten bis ganz oben: ihre Höhe steht noch nicht fest).
- **Ziel:** in dieser Rangfolge 1. kürzeste Länge (Weg in der Draufsicht plus beide Steigen, also 2 mm je mm Höhe), 2. weniger Knicke,
  3. weniger Weg über oder unter anderen Drähten. Knick und Kreuzen wiegen 0,01 mm und 0,001 mm je mm, zusammen auch bei 20 Knicken und 200 mm
  unter einem Rasterschritt: Sie ordnen nur gleich lange Wege. Bis 16.12.2026 kostete ein Knick 6 mm; darum lief eine Brücke über eine 10 mm hohe
  LED (45,0 mm Draht) statt flach drumherum (35,1 mm, Befund B8).
- **Raster:** Knoten im Abstand 1,27 mm (halbes Lochraster) mit dem Ursprung im Startloch. Liegt das Ziel neben diesem Raster (zweites Brett,
  gedrehtes Brett, Platine mit eigenen Pads), kommen seine beiden Achsen als eigene Linien dazu: Der Weg endet genau im Loch. Bis 16.12.2026
  rundete das Ziel auf den nächsten Knoten; der Draht schoss bis 0,635 mm übers Loch und machte kehrt, der Schlauch faltete sich (Befund B1).
- **Biegungen:** Jedes gerade Stück ist mindestens 2·ρmin lang (ρmin = halber Außendurchmesser + belegter Mindestradius innen), sonst faltet sich
  der Schlauch. Beim Standarddraht reicht ein Rasterschritt (2 · 0,62 = 1,24 ≤ 1,27 mm); ein dicker oder steifer Draht macht längere Stücke, notfalls
  eine Schleife statt eines engen Bügels (Befund B6).
- **Prüfung je Kante:** A* fragt jede Kante als Strecke im Raum gegen alle Hindernisse in Reichweite ab (Strecke gegen Hülle, Bein, Pin, Draht; ein
  Fach mit Zellen von 3 mm findet jeden Nachbarn): Luft 0,5 mm zu Körpern, Beinen und Pins, 0,1 mm zu Drähten (Modellmaße). Steige, Biegung am Loch
  und der erste und letzte Schritt liegen mit dem Loch fest; dort zählt nur Berühren.
- **Höhen:** die tiefste (0,35 + ρ) und je eine knapp über jedem Hindernis (und eine um ρ höher für die Biegung am Loch). Zuerst die oberste: Dort liegt
  alles Endliche darunter. Gibt es dort keinen Weg, gibt es auf keiner Höhe einen. Sonst ist ihr Weg die Schranke: Auf jeder tieferen Höhe sucht A*
  nur Wege, die billiger sind, und Höhen, deren Untergrenze (Gerade plus Steigen, bei weit entfernten Hindernissen plus Umweg) nicht darunter
  liegt, entfallen. A* sucht im ganzen Feld (bis 16.12.2026 nur in einem Ausschnitt von 25 mm mit Abbruch beim ersten Treffer, Befund B7).
- **Genaue Nachprüfung:** Die gezeichnete Linie mit allen Rundungen wird nachgerechnet. Trifft eine Rundung, wird genau diese Ecke (oder diese
  Richtung am Loch) auf dieser Höhe gesperrt und neu gesucht.
- **Gemessene Länge:** Die Länge wächst mit der Höhe um 2 mm je mm. Je Höhe wird der kürzeste Weg so weit angehoben, bis die Länge passt, und auf
  der neuen Höhe geprüft; genommen wird der tiefste freie. Passt keiner, bleibt der kürzeste freie Weg, und die Mechanik meldet die Länge als Fehler
  (zu kurz oder zu lang). Bis 16.12.2026 hob die Länge den Weg nach der Suche ungeprüft an, mitten in andere Brücken (Befund B2).
- **Reihenfolge:** Die Brücken werden in ihrer Reihenfolge im Aufbau verlegt. Eine neue Brücke ändert die Wege der älteren nicht. Das kann eine
  spätere Brücke einsperren, die bei anderer Reihenfolge einen Weg hätte (Befund B9, offen).
- **Was nicht geht, bleibt sichtbar:** Steckt ein Ende in einem Loch unter einem Körper, der so tief beginnt, dass der Draht nicht darunter
  herausfährt, steigt der Draht dort hindurch; die Prüfung meldet es als Ende (`enden`). Ein höher schwebender Körper ist ein Hindernis wie jedes
  andere: Die Steige bleibt darunter oder es gibt keinen Weg (Befund B5). Findet sich kein freier Weg, läuft die Brücke über allem (`kein_weg`);
  spätere Brücken behandeln diesen Platzhalter nicht als Hindernis.
- **Eine Rechnung für alles:** Der Server rechnet die Wege (`kollision.mjs leitungswege`, zwischengespeichert je Stand, je Aufruf eine eigene
  Karte). Länge im Aufbau (`laenge_mm`, auch für den Rechenkern), Kollisionen, Mechanik und das 3D-Bild (der Weg kommt mit dem Aufbau an die
  Oberfläche, `wegeFuerAnsicht`) nutzen denselben Weg.

Probe: Zufällige Aufbauten mit festem Startwert (`tests/wege.test.mjs`, 80 Aufbauten): Was die Prüfung an einer Brücke meldet, liegt an einem Ende
oder an `kein_weg`; einen gefundenen Weg meldet sie nie. Die zehn Gegenbeispiele stehen als Prüfungen in `tests/wege-pruefung.test.mjs`.

Rechenzeit (gemessen am 16.12.2026 auf derselben Maschine, Node 26.13.1, gleiche Aufbauten, je ein Lauf nach einem Aufwärmlauf; Aufbauten mit festem Startwert wie in `tests/wege-pruefung.test.mjs`):

| Aufbau | bis 16.12.2026 | jetzt |
|---|---|---|
| LED-Feld 9 V, 38 Brücken | 54,7 ms | 7,1 ms |
| Brücken ausweichen (`leitungenAufloesen`) am LED-Feld | 5134 ms | 816 ms |
| 40 zufällige Brücken quer über ein Brett | 1094 ms | 224 ms |
| 100 zufällige Brücken | 15 554 ms | 2183 ms |
| 150 zufällige Brücken auf zwei Brettern | 35 296 ms | 5693 ms |

Die Prüfung „Aufwand“ zählt die Zustände der Suche statt der Zeit: Von 40 auf 100 Brücken wächst die Arbeit mit einem Exponenten unter 2,3 (die
alte Suche lag bei 2,9, fast kubisch).

### Form gebogener Beine

Senkrecht aus dem Loch, Bogen, waagrecht um den Versatz, Bogen zurück, die letzten 3 mm unter dem Körper gerade (Kingbright WP7113, S. 4).
Mittellinienradius R = Innenradius + halbe Drahtstärke (Vierkant-Größtmaß 0,75 mm, sichere Seite für die Höhe). Ist der Versatz kleiner als
2 R, biegen zwei flachere Bögen (Winkel θ < 90°). Mindesthöhe der Körperunterkante: 3 mm + 2 R sin θ, bei LEDs ohne Radiusangabe 3,75 mm
(vorher 3,38 mm mit rechtwinkligen Knicken).

Abgewickelte Länge über dem Brett: h − 2 R sin θ + 2 R θ + Gerade. Bei 90°-Bögen spart das (4 − π) R gegenüber dem Knickzug.

## Belege und Modellmaße

| Größe | Wert | Herkunft | Stand |
|---|---|---|---|
| LED-Beine | mindestens 27 mm, Kathode 1,5 ± 1 mm kürzer, Vierkant 0,50 (+0,25/−0,10) mm, 3 mm bis zur ersten Biegung | Kingbright WP7113-Datenblätter (Katalog `beine`) | belegt |
| Innenradius der Biegung (Beine) | 0 mm, wenn nichts angegeben | kleinster geometrisch möglicher Radius (Draht scharf gefaltet) | **nicht belegt**, ob der Draht das verträgt |
| Mindestbiegeradius (Beine, Brücken) | – | keine frei lesbare Quelle gefunden (IPC-A-610 und IPC-7251 sind nicht frei; Vertriebsblogs nennen „1 × Drahtdicke“ ohne Normstelle) | **offen**, nur als Eingabe |
| Einstecktiefe im Modell | 3 mm | Modellmaß von Ohmwerk | nicht gemessen |
| Außendurchmesser der Brücke | 1,24 mm | Modellmaß von Ohmwerk (gezeichneter Schlauch) | nicht gemessen |
| Leiterdurchmesser der Brücke | √(4 A / π), A = `querschnitt_mm2`, sonst 0,205 mm² (AWG 24) → 0,511 mm | Rechnung aus dem Querschnitt | so belegt wie der Querschnitt |
| Kontaktbereich BusBoard BB830 | 0,4 bis 0,7 mm für Runddraht (21 bis 26 AWG) | [Herstellerdatenblatt BB830 Rev. 7, S. 1](https://busboard.com/documents/datasheets/BPS-DAT-%28BB830%29-Datasheet.pdf#page=1), Zeile „Insertion Wire Size“, am 16.12.2026 direkt gelesen. Keine Angaben zur Mindesttiefe oder Haltekraft. |
| Dicke des Steckbretts | 8,5 mm | `raster.js` (Händlerangabe zu BB830, siehe `docs/MODELLE.md`) | Obergrenze der Einstecktiefe |
| Haltekraft, Mindest-Einstecktiefe des Kontakts | – | im vorliegenden Beleg nicht genannt | **offen**, nur als Messwert |

Die Vorlage `busboard-bb830` gilt nur, wenn der Träger sie nennt. Ein „Steckbrett 830 Kontakte“ ist nicht stillschweigend ein BB830.

## Messwerte eingeben

Jeder Wert braucht eine Quelle: `{ "wert": 0.6, "quelle": "gemessen" }` oder `{ "wert": …, "quelle": "datenblatt", "fundstelle": "…" }`.
Werte ohne Quelle zählen nicht.

```json
"traeger": [{ "id": "S1", …, "mechanik": {
  "vorlage": "busboard-bb830",
  "draht_min_mm": { "wert": 0.4, "quelle": "gemessen" },
  "draht_max_mm": { "wert": 0.7, "quelle": "gemessen" },
  "einstecktiefe_min_mm": { "wert": 5, "quelle": "gemessen" },
  "haltekraft_min_n": { "wert": 1, "quelle": "gemessen" } } }],
"leitungen": [{ "id": "L1", …, "bogen_mm": 12, "mechanik": {
  "aussen_mm": { "wert": 1.5, "quelle": "gemessen" },
  "leiter_mm": { "wert": 0.64, "quelle": "gemessen" },
  "einstecktiefe_mm": { "wert": 6, "quelle": "gemessen" },
  "laenge_mm": { "wert": 60, "quelle": "gemessen" },
  "biegeradius_innen_min_mm": { "wert": 1, "quelle": "datenblatt", "fundstelle": "…" },
  "haltekraft_n": { "wert": 1.2, "quelle": "gemessen" } } }],
"bauteile": [{ "id": "D1", …, "werte": { "haltekraft_n": { "wert": 0.9, "quelle": "gemessen" } },
  "biegung": { "versatz_mm": [3, 0], "hoehe_mm": 4.75, "radius_innen_mm": 0.5 } }]
```

- `laenge_mm` gemessen: Die Höhe folgt aus der Länge (abgewickelt, Stifte eingeschlossen; je mm Höhe 2 mm Länge), geprüft auf der neuen Höhe.
  Passt sie zu keinem freien Weg (zu kurz oder zu lang): Fehler, gezeichnet ist der kürzeste freie Weg.
- `bogen_mm`: gewählte Höhe der Mittellinie über dem höheren Lochmund (fest); die Suche sucht dann nur den Weg auf dieser Höhe.
- `radius_innen_mm` an der Biegung: gemessener oder gewählter Innenradius; kleiner als ein belegter `biegeradius_innen_min_mm` ist ein Fehler.
- Beindaten aus einem geprüften Modellbeleg dürfen `biegeradius_innen_min_mm` tragen.

## Halteprüfung (`mechanikPruefen`)

Je Stecker drei Punkte, jeder `ok`, `warnung`, `fehler` oder `offen`:

1. **Drahtstärke** gegen den Kontaktbereich des Trägers. Vierkant: Kante gegen den Bereich, Diagonale genannt; der Bereich gilt für
   Runddraht, darum höchstens eine Warnung.
2. **Einstecktiefe**: Beinlänge minus Weg über dem Brett, höchstens die Trägerdicke; bei Brücken das Modellmaß oder der Messwert. Gegen die
   Mindesttiefe nur, wenn sie belegt ist.
3. **Haltekraft**: nur gemessen, gegen eine geforderte Kraft am Träger.

Federkräfte gebogener Beine, Reibung und Alterung der Kontakte rechnet Ohmwerk nicht.

Dazu je Brücke: Länge, Höhe, kleinster Radius der Biegungen, Innenradius (Radius − halber Außendurchmesser). Innenradius unter 0 ist ein Fehler
(nicht baubar), gegen einen belegten Mindestradius geprüft, sonst offen.

## Kollisionen mit Steckbrücken (Art `leitung`)

- Brücke durch einen Körper: Schlauch gegen die Hülle des Teils, um den Halbmesser aufgeblasen (Ecken eckig: sichere Seite). Liegt ein Ende
  darin, heißt die Meldung „Ende … steckt in … unter dem Körper von …“.
- Brücke an einem Bein: gebogene und gerade LED-Beine (Umkreis des Vierkants), Beine liegender Teile wie in `teile3d.js axial`
  (`beine.js axialBeinWege`, Mittellinie). Isoliert gegen blank: kein Kurzschluss, solange die Isolierung heil ist, aber im Weg.
- Brücke an Brücke: Abstand der Mittellinien kleiner als die Summe der Halbmesser. Beide isoliert; im echten Aufbau liegt eine auf der
  anderen oder wird verdrängt.
- Nicht geprüft und unter `offen`: Brücken zu Teilen neben dem Träger. Brücken, die an einem Pin hängen (`D1.A`), nicht gegen dieses Teil.

## Vorschläge

- `aufloesen(…, { weg: 'biegen' })` prüft jede Biegung auch gegen die Brücken; die LEDs weichen so auch Brücken aus.
- `leitungenAufloesen(aufbau, katalog, { leitungen? })`: Der Weg weicht Körpern schon selbst aus. Was bleibt, liegt am Ende, an einer
  gewählten Höhe oder an einer gemessenen Länge. Vorschläge: die gewählte Höhe freigeben (die Suche wählt sie) oder ein Ende in ein freies Loch
  desselben Streifens (netzgleich). Jeder Vorschlag muss alle Kollisionen dieser Brücke aufheben und darf keine neue erzeugen. Er nennt die
  neue abgewickelte Länge. Was nicht geht, steht im Rest mit Grund, etwa „mit der Brücke allein nicht lösbar … D1 kann ausweichen: Beine biegen“.
- Kollisionen bleiben gemeldet, bis ein Vorschlag übernommen ist (`anwenden(aufbau, vorschlag)` kennt `leitungen: [{ leitung, bogen_mm_neu,
  von_neu, nach_neu, laenge_mm_neu }]`).

Am LED-Feld 9 V (Kopie in `tests/beispiele/kollision`): 36 Kollisionen (18 LED-Paare, 18 Brücken mit einem Ende neben einem LED-Kragen; bis
16.12.2026 meldete der gerade Bügel 33 Brückenstellen). Biegen löst alle 36; oder erst `leitungenAufloesen` (18 Umsteckungen), dann 18 Biegungen.

## Grenzen

- Mindestbiegeradien, Haltekräfte und Kontakttiefen sind ohne Messung offen.
- Der BB830-Bereich ist nicht am PDF geprüft.
- Die Höhe der Körper über dem Träger ohne Biegung bleibt wie bisher ein Modellmaß (LED-Flansch 1,6 mm, andere Teile ab 0).
- Brücken sind starre Drähte wie in der Drahtfolge (Steckdraht). Biegsame Steckkabel mit Steckergehäuse (Dupont) und wie sie hängen, rechnet
  Ohmwerk nicht.
- Der Weg liegt auf einer Höhe je Brücke. Unter einem hoch liegenden Körper hindurch geht er nur, wenn er ganz darunter passt.
- Der Weg ist rechtwinklig in der Draufsicht (wie in der Drahtfolge). Auf einem gedrehten Brett läuft er nach der Welt ausgerichtet, nicht nach
  den Reihen des Bretts.
- Eine gemessene Länge wird nur über die Höhe angepasst, nicht über einen Umweg auf derselben Höhe.
- Beine liegender Teile und gerade Beine anderer Teile zählen nur gegen Brücken, nicht gegen andere Teile.

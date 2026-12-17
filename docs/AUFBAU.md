# Ein Aufbau als Datei

Ein Aufbau ist ein Ordner im Lager (`lager/<id>/`, Ort aus `engine.json` → `ordner.lager` oder der Einstellung `aufbauten`)..

| Datei | Inhalt |
|---|---|
| `aufbau.json` | der Aufbau (unten) |
| `eintrag.json` | Eintrag im Lager mit Stand: Aufgebaut, Gerechnet, Gemessen, Exportiert (schreibt Ohmwerk) |
| `fassungen/001.json` … | gesicherte Fassungen (ganzer Aufbau mit `fassung: { nr, titel, wann }`) |
| `export/` | `stueckliste.csv`, `stueckliste.md`, Bilder `bild-<zeit>.png` |
| `bild.png` | Vorschau im Lager (letztes Bild aus „Bild und Stückliste“) |

Ändern nur über die Werkzeuge der Engine (`bauteil_einsetzen`, `leitung_ziehen`, `messung_eintragen` …) oder `node werkzeuge/ohmwerk.mjs`, damit Lager, Fassungen und Länge der Leitungen stimmen. Der Rechenkern liest dieselbe Datei; was er braucht, steht genau in [`kern/VERTRAG.md`](../kern/VERTRAG.md).

## aufbau.json

```json
{
  "ohmwerk": 1,
  "titel": "LED mit Vorwiderstand",
  "beschreibung": "ein Satz",
  "erstellt": "2026-12-12T22:00:00.000Z",
  "geaendert": "2026-12-12T22:10:00.000Z",
  "traeger": [
    { "id": "S1", "typ": "steckbrett-830", "art": "steckbrett-830", "name": "Steckbrett 830 Kontakte", "lage": { "x": 0, "z": 0, "drehung": 0 }, "schienen_geteilt": false }
  ],
  "bauteile": [
    { "id": "R1", "typ": "widerstand-0207", "modell": "widerstand",
      "werte": { "R": { "wert": 330, "quelle": "aufdruck" }, "P_max": { "wert": 0.25, "quelle": "datenblatt", "fundstelle": "Yageo MFR (V.4 2024), S. 3: MFR-25 ¼ W" } },
      "pins": { "1": "S1:b10", "2": "S1:b14" } },
    { "id": "B1", "typ": "batterie-9v", "modell": "spannungsquelle", "lage": { "x": -118, "z": 6, "drehung": 90 },
      "werte": { "U": { "wert": 9, "quelle": "aufdruck" } }, "pins": { "+": "S1:+a1", "-": "S1:-j1" } },
    { "id": "T1", "typ": "taster-6x6", "modell": "taster", "zustand": "gedrueckt", "pins": { "1": "S1:f15", "2": "S1:e15", "3": "S1:f17", "4": "S1:e17" } }
  ],
  "leitungen": [ { "id": "L1", "von": "S1:+a8", "nach": "S1:a10", "farbe": "rot", "laenge_mm": 42.1 } ],
  "messungen": [ { "id": "M1", "groesse": "U", "an": { "bauteil": "R1" }, "wert": 7.04, "einheit": "V", "geraet": "Multimeter", "datum": "2026-12-12",
                   "genauigkeit": { "prozent": 0.5, "digits": 2, "aufloesung": 0.01 } } ],
  "masse": [ { "id": "A1", "von": [0, 8.5, 0], "nach": [10.16, 8.5, 0], "laenge_mm": 10.16, "notiz": "Rastermaß × 4" } ]
}
```

| Teil | Regeln |
|---|---|
| Kennungen | Träger `S1`, `P1`, `G1` …; Bauteile nach Art (`R` Widerstand, `D` Diode und LED, `C` Kondensator, `Q` Transistor, `T` Taster und Schalter, `B` Quelle, `U` IC, `J` Verbinder, `P` Potentiometer; ein Katalogtyp kann mit `kennung` eine eigene Vorgabe setzen, etwa `U` für das ESP32-S3-DevKitC-1); Leitungen `L1` …, Messungen `M1` …, Maße `A1` … |
| Punkte | Loch `<Träger>:<Loch>` (Steckbrett `a1`…`j63`, Schienen `+a1`, `-a1`, `+j1`, `-j1`; Lochraster `x3y5`) oder Pin `<Bauteil>.<Pin>` (`R1.1`, `B1.+`) |
| Werte | `{ "wert": Zahl in SI-Einheit, "quelle": "datenblatt" \| "aufdruck" \| "gemessen" \| "katalog" \| "annahme" \| "einstellung" \| "offen", "fundstelle"?: "…", "hinweis"?: "…" }`. Beim Einsetzen kommen alle Werte aus dem Katalog in die Datei; danach ändert sich ein Aufbau nicht, wenn der Katalog sich ändert. `wert: null` heißt offen: der Kern rechnet das Bauteil nicht, statt zu raten |
| Lage | Millimeter, y nach oben, `drehung` in Grad um die senkrechte Achse. Bauteile im Loch brauchen keine Lage (sie folgt den Pins); Teile neben dem Brett (Batterie, Netzteil) schon |
| Leitungen | `laenge_mm` aus dem gesuchten Weg um alle Körper (senkrecht aus dem Loch, waagrecht auf einer Höhe, kleine Biegungen, 3 mm im Loch; `public/ohm/wege.js`, `public/ohm/leitung.js`; beim Lesen und Speichern neu gerechnet, eine gemessene Länge bleibt), `querschnitt_mm2` sonst 0,205 mm² (AWG 24); Widerstand rechnet der Kern mit Kupfer, γ = 56 m/(Ω·mm²). Optionales Feld `seite`: `"oben"` (Vorgabe, weggelassen) oder `"unten"` (Lötseite auf Lochraster, Streifenraster und Platine, 1,2 mm im Loch der 1,6-mm-Platine, Verlauf unter der Platine; elektrisch gleich wie oben, auf Steckbrettern nicht erlaubt) |
| Biegung | `biegung: { "versatz_mm": [x, z], "hoehe_mm": h, "radius_innen_mm": r }` (Radius optional) an einem stehenden Bauteil (LED; Elko mit Modellbeleg): Die Löcher bleiben, der Körper wandert um den Versatz (Rahmen des Trägers von Pin 1, x längs, z quer) und steht mit der Unterkante auf `h` mm über dem Träger. Ohne das Feld stehen die Beine gerade. Unten mehr |
| Messungen | `groesse` U, I oder R; Ziel `an: { bauteil }`, `an: { leitung }` oder `zwischen: [Punkt, Punkt]`; mit `genauigkeit` bewertet der Kern die Abweichung (innerhalb, außerhalb), sonst „ohne Grenze“ |

## Katalog

[`bauteile/katalog.json`](../bauteile/katalog.json): Träger und Bauteile mit Modell für den Rechenkern, Form für die 3D-Szene, Pins mit Fußabdruck (`dx`, `dz` in Rastern ab Pin 1) und Werten mit Quelle und Fundstelle. Werte aus Datenblättern nennen Hersteller, Fassung und Seite; die Datenblätter selbst sind intern (nicht veröffentlicht) und werden über den konfigurierten Bibliotheksordner gelesen. Ein neues Bauteil: Eintrag mit Werten aus dem Datenblatt (nie geschätzt), dann `npm run check`.

## Gebogene Beine

In der Werkbank unter **Kollisionen → Auflösen → Beine biegen** bleiben alle Stecklöcher erhalten. Eine einzelne LED lässt sich im Inspektor unter **Beine** verschieben. Mit **Gerade** wird die Biegung zurückgenommen. ⌘Z nimmt den eigenen letzten Schritt zurück.

Fenster und Agenten nutzen dieselben [Beinwege](../public/ohm/beine.js) und dieselbe [Kollisionsprüfung](../werkzeuge/kollision.mjs).

| Vorgang | Verhalten |
|---|---|
| Prüfen | `beine_biegen` mit `pruefen: true` speichert nichts. `ok` bestätigt Länge und Höhe. Bei gültiger Biegung zeigt `kollisionen` die Konflikte des entstehenden Aufbaus, zuerst die betroffenen Paare. `offen` zählt ungeprüfte Teile. |
| Bearbeiten | `beine_biegen` oder `bauteil_aendern` mit `biegung` verschiebt den Körper. Bei zu kurzen Beinen oder zu geringer Höhe kommt Fehler 422 mit Begründung. `gerade: true` beim Biegewerkzeug stellt die Beine gerade. |
| Auflösen | `kollisionen_aufloesen` mit `weg: "biegen"` sucht in 16 Richtungen in Schritten von 0,5 mm bis 15 mm. Es prüft die Mindesthöhe und die Höhe über Nachbarn. Kandidaten mit möglichem Drahtkontakt scheiden aus. Der ganze Vorschlag ist ein Schritt im Verlauf. `weg: "umstecken"` bleibt die Vorgabe. |
| 3D | Bei den vier WP7113-Modellen bleiben Gehäuse, Chip und Innenleben erhalten. Die geraden Drähte werden durch berechnete Vierkantbeine ersetzt. Fehlen die Datei oder passende Anker, kennzeichnet der Inspektor den Ersatzkörper. |

**Beispiel für die [WP7113](MODELLE.md#maße-und-quellen-für-die-werkbank)**

- Die Berechnung verwendet die abgewickelte Drahtlänge mit Radien. 3 mm Einstecktiefe sind ein Modellmaß.
- Das kürzere Bein hat mindestens 27 − 1,5 − 1 = 24,5 mm. Über dem Brett bleiben 3 mm gerader Abschnitt am Körper und zwei Radien der Drahtmitte. Beim dicksten Draht ergibt sich die geometrische Mindesthöhe 3 + 2 × (0,75 / 2) = 3,75 mm. Ein geforderter Innenradius erhöht sie.
- Die Prüfung vergleicht den kleinsten räumlichen Abstand der Mittellinien von zwei Beinen mit der Summe ihrer Umkreisradien. Bei zwei WP7113 sind das 0,75 × √2 ≈ 1,061 mm. Sie warnt auch bei den beiden Anschlüssen derselben LED. Die Warnung ist vorsorglich, da der Vierkant je nach Drehung weniger Platz braucht.
- Die [Probe am LED-Feld](../tests/mechanik.test.mjs) findet 18 LED-Paare und 33 Konflikte mit Steckbrücken. Nach dem Biegen bleiben fünf Brückenpaare. Der zweite Schritt löst diese Konflikte netzgleich. [Zwei Schritte zurück](../tests/werkbank-beine.test.mjs) stellen den Ausgangsstand wieder her.

**Grenzen**

Die [Mechanikprüfung](MECHANIK.md) unterscheidet modellierte Geometrie, Herstellergrenzen und Messwerte. Die Federkraft der gebogenen Beine ist unbekannt. Tatsächlicher Halt braucht einen Messwert und eine geforderte Mindestkraft. Ohne diese Angaben bleibt die Frage offen.

# Schaltplan und Steckplan

. Aus jedem Aufbau entsteht ein Stromlaufplan (Symbole, Netze, Leitungen) und ein Steckplan (je Pin: Loch, Netz, Steckbrücke mit Farbe). Vorbild für den Steckplan war der echte Steckplan „Codex Micro“: Belegung je Loch, Netze aus den Streifen, Farbe je Brücke, Prüfung auf doppelt belegte Löcher und Anschlüsse, die nirgends hängen.

**Angelehnt, kein Nachweis:** Die Darstellung ist angelehnt an ÖVE/ÖNORM EN 61082-1:2015-11, die Schaltzeichen an IEC 60617, die Kennbuchstaben an OVE EN IEC 81346-2:2020-11, die Aderfarben an IEC 60757. Ohmwerk verspricht keine Konformität mit diesen Normen. Was belegt ist und was offen bleibt, steht unten; den Abgleich je Norm mit Quellen und Befunden zeigt [SCHALTPLAN-NORMEN.md](SCHALTPLAN-NORMEN.md).

## Dateien

| Datei | Inhalt |
|---|---|
| [`public/ohm/schaltplan-modell.js`](../public/ohm/schaltplan-modell.js) | Rechnung ohne DOM (Browser und Node): Netze, Erstlayout, Kennzeichen, Leitungen, Bearbeiten, Steckplan |
| [`public/ohm/schaltplan-svg.js`](../public/ohm/schaltplan-svg.js) | Wiedergabe als SVG, Zeichen selbst gezeichnet |
| [`public/ohm/schaltplan.js`](../public/ohm/schaltplan.js) | Blatt „Schaltplan“ im Feldbuch-Streifen der Werkbank |
| [`werkzeuge/schaltplan.mjs`](../werkzeuge/schaltplan.mjs) | Lesen, Speichern mit Basis, Druckseite, PDF über Chrome ohne Fenster |
| `werkzeuge/ohmwerk.mjs` → `schaltplanSpeichern` | schreibt nur `aufbau.schaltplan` |
| [`tests/schaltplan.test.mjs`](../tests/schaltplan.test.mjs) | Prüfungen, mit [`tests/daten/schaltplan-led-feld.json`](../tests/daten/schaltplan-led-feld.json) (55 Teile) |
| [`tests/schaltplan-normen.test.mjs`](../tests/schaltplan-normen.test.mjs) | Abgleich: eindeutige Leitungen, Schaltzeichen, Kennbuchstaben, Steckplan „Verbindet“ |

## Datenmodell

Im Aufbau steht nur, was Nutzer oder Agent festgelegt haben:

```json
"schaltplan": {
  "version": 1,
  "symbole": { "R1": { "x": 130, "y": 80, "drehung": 90, "kennzeichen": "-R7" } },
  "leitungen": { "R2.2": [[[200, 140], [240, 140], [240, 180]]] }
}
```

- `symbole`: Lage je Bauteil im Raster 10, `drehung` 0, 90, 180 oder 270 (im Uhrzeigersinn, 90 = erster Anschluss oben). `kennzeichen` ist freiwillig und ersetzt das selbst vergebene.
- `leitungen`: eigene Wege je Netz, als Liste von Zügen. Schlüssel ist der kleinste Pin des Netzes („R2.2“), nicht die Nummer N1 …, damit der Weg beim Umnummerieren nicht verrutscht.

`schaltplanAus(aufbau, katalog, ergebnisNetze?)` liefert das ganze Modell:

| Feld | Inhalt |
|---|---|
| `symbole[]` | `teil`, `kennzeichen` (oder `null`), `kennung` (Ohmwerk-Kennung), `beleg`, `art` (Zeichen), `modell`, `typ`, `wert`, `x`, `y`, `drehung`, `gespeichert`, `pins[]` mit `name`, `x`, `y`, `netz` |
| `netze[]` | `id` (N1 …), `schluessel`, `punkte` (Löcher und Pins), `pins`, `art` (`plus`, `minus`, `signal`), `name`, mit Kern auch `kern` und `spannung` |
| `leitungen[]` | `netz`, `schluessel`, `weg` [[x, y] …], `quelle` (`auto` oder `gespeichert`), `schiene`, `veraltet`, `quer` (kein freier Weg gefunden, gestrichelt) |
| `knoten[]`, `grenzen`, `version` | Verbindungspunkte, Ausschnitt fürs SVG, Fassung des Formats |

**Netze:** Dieselben Verbindungsregeln wie im Rechenkern (Streifen aus `public/ohm/raster.js`, Pin im Loch, Taster 1–2 und 3–4 innen verbunden, Verbinder mit `intern`, Lötbrücken, Leiterbahnen). Zwei Unterschiede sind gewollt: Eine Steckbrücke verbindet ihre Enden immer (der Kern rechnet sie mit Widerstand, also als zwei Netze), und Schalter stehen im stromlosen Zustand (der Kern legt einen gedrückten Taster zusammen). Der Test vergleicht beides mit dem Kern bei idealen Leitungen und offenen Schaltern: gleiche Netze.

**Erstlayout:** Quellen links, jeder Strompfad als senkrechte Spalte zwischen Plus-Schiene oben und Minus-Schiene unten, Spalten in der Reihenfolge des Aufbaus von links nach rechts, Teile mit mehr als zwei Anschlüssen (IC, Transistor, Poti, Umschalter, Leiste) rechts daneben. Gespeicherte Lage geht immer vor.

**Kasten und Leiste:** ICs und Module (Katalog-Kategorie „Module“, etwa ESP32) sind ein Kasten mit Pins links und rechts. Hat der Katalog zwei Pin-Reihen (`dz`), steht links die Reihe mit Pin 1, rechts die andere, je in Lage entlang der Reihe (`dx`): NE555 links 1–4, rechts 8–5; ESP32 links J1-1 bis J1-22, rechts J3-1 bis J3-22. Im Kasten steht der Signalname aus dem Pin-Titel (`signalName`: „3V3: 3,3-V-Versorgung“ → „3V3“, „4: RTC_GPIO4, GPIO4 …“ → „GPIO4“); der Kasten wird so breit, dass er passt. Nur Verbinder ohne „Module“ (Stiftleiste) bleiben eine Leiste.

**Leitungen**: im Raster 10 mit Hindernissen, damit der Plan nur Verbindungen zeigt, die es gibt. Leitungen fremder Netze laufen nie übereinander und enden nie auf einer fremden Leitung; sie kreuzen nur gerade (ohne Punkt, keine Verbindung). Kein Weg durch einen Symbolkörper oder einen fremden Anschluss, mit einem halben Rasterschritt Abstand quer zum Körper. Jeder Anschluss wird zuerst einen Rasterschritt nach außen verlassen (Kasten und Leiste: nur seitlich). Plus und Minus laufen auf je eine Schiene, alle anderen Netze als Baum, der an der nächsten freien Stelle anschließt; dort entsteht ein Verbindungspunkt, nie ein Punkt mit vier Leitungen. Beschriftungen (Kennzeichen, Wert) sind erlaubt, kosten aber sechs Rasterschritte je Feld. Gespeicherte Wege belegen das Raster zuerst. Findet die Suche keinen Weg (Symbole liegen zu dicht), gilt der alte Winkel: gestrichelt, Feld `quer`, Hinweis im Fuß.

**Bearbeiten ändert keine Netze:** `symbolSetzen(aufbau, teil, {x, y, drehung, kennzeichen?} | null)` und `leitungsWeg(aufbau, netz, weg | null, katalog?)` schreiben nur in `aufbau.schaltplan`. Elektrisches ändert sich nur über `bauteil_…` und `leitung_…`. Passt ein gespeicherter Weg nach einer Änderung nicht mehr zu den Anschlüssen, verlegt der Plan das Netz selbst, zeigt es gestrichelt in Orange und sagt es im Fuß. Der gespeicherte Weg bleibt in der Datei.

**Steckplan:** `steckplanAus(aufbau, katalog)` liefert `zeilen` je Bauteil und Pin (Loch, Streifen, Netz, Steckbrücken an diesem Streifen mit Farbe), `leitungen` (von, nach, `vonPins` und `nachPins`: was die Brücke verbindet, wie die Spalte „Verbindung“ im Steckplan „Codex Micro“; Farbe, Kurzzeichen, Netz, Länge), `belegung` je Loch und `pruefungen`.

## Bedienung

- Werkbank, Feldbuch-Streifen links: Blatt **Schaltplan**. Der Plan liegt über der Bühne, oben „Plan“ und „Steckplan“.
- Symbol ziehen: verschiebt im Raster 10. **R** dreht das gezogene oder gewählte Symbol um 90°. **Esc** oder **Rechtsklick** während des Ziehens bricht ab, das Symbol springt zurück.
- **Automatisch:** Das gewählte Symbol bekommt wieder die selbst gelegte Lage. **PDF:** A4 quer nach `lager/<id>/export/schaltplan.pdf`.
- Jede Änderung geht mit der `basis` an den Server. Hat inzwischen jemand den Schaltplan geändert (409), lädt das Blatt neu und sagt es. Änderungen an anderen Teilen des Aufbaus stören nicht (Konfliktschutz je Feld über den Verlauf).
- Steckplan: Zeile antippen zeigt das Teil in der Werkbank (Blatt 3D, Liste „Aufbau“). Umstecken nur mit den Werkzeugen der Werkbank.
- Beispiele: nur ansehen und wählen, nicht verschieben.

Wege (in `werkzeuge/ohm/web.mjs`) und Werkzeuge (`engine.json`):

| Weg | Werkzeug |
|---|---|
| `GET /api/app/ohm/aufbau/<id>/schaltplan` | `schaltplan_lesen` |
| `POST …/schaltplan/symbol` mit `teil`, `x`, `y`, `drehung`, `kennzeichen?`, `zuruecksetzen?`, `basis` | `schaltplan_symbol_setzen` |
| `POST …/schaltplan/weg` mit `netz`, `weg` (Liste oder Text „0,0 40,0 \| …“, leer = selbst), `basis` | `schaltplan_weg_setzen` |
| `POST …/schaltplan/pdf` mit `format` (A4, A3) | `schaltplan_pdf` |

## Belege

Fundstellen aus internen Fachbüchern und Normen (nicht veröffentlicht), am 15.12.2026 gelesen. Die Quellen sind intern: nichts davon in Veröffentlichtes übernehmen. Übernommen sind nur Zuordnungen, kein Normtext.

| Was | Beleg |
|---|---|
| Kennbuchstaben R (Widerstand: Zweck „Begrenzung“, Beispiel Anlasswiderstand), C (Kondensator), P (LED), G (Batterie, Netzgerät), S (Steuertaster, Steuerschalter), X (Stecker, Klemmleiste), F (Leitungsschutzsicherungen), T (Operationsverstärker, nur LM358), K (Rechner, Steuergerät: ESP32-Modul) | Elektrotechnik Fachkunde 2, S. 152, „Tabelle 1: Kennbuchstaben für Betriebsmittel“ |
| Minuszeichen vor dem Kennzeichen (-Q1, -P1) | Elektrotechnik Fachkunde 2, S. 138, Abb. 2 |
| Stromloser Zustand, Schaltzeichen senkrecht, Kennzeichen links neben dem Betriebsmittel | Elektrotechnik Fachkunde 2, S. 152, „Regeln für Schaltpläne“ 1 bis 3 |
| Stromlaufplan als ausführliche Darstellung | Elektrotechnik Fachkunde 2, S. 138 |
| Zwei Buchstaben je einfarbiger Steckbrücke, in Belegung und Leitungsliste | [IEC 60757:2021, Tabelle 1, S. 6](https://cdn.standards.iteh.ai/samples/103882/e7a5e9308b7a45848379ac3ec2b8e061/IEC-60757-2021.pdf#page=8) |
| Farbnamen der Adern (Schwarz, Braun, Rot, Orange, Gelb, Grün, Blau, Violett, Grau, Weiß, Rosa, Türkis), von OVE EN IEC 60757 abgeleitet | OVE E 8101:2025, 51.NE.2.1, PDF-Seite 296; Titel der Norm im Literaturverzeichnis PDF-Seite 843 |
| Gepolter Kondensator nur mit „+“ (die Form mit hohler und gefüllter Platte ist alt), Spule nur mit vier Bögen (gefülltes Rechteck nicht mehr gültig), Z-Diode mit einer Fahne | Sekundärquelle: [Liste der Schaltzeichen](https://de.wikipedia.org/wiki/Liste_der_Schaltzeichen_(Elektrik/Elektronik)) nach DIN EN 60617-4 und -5, am 16.12.2026 gelesen |

## Offen, ohne Beleg

| Was | Darstellung jetzt |
|---|---|
| Kennbuchstaben, die vom Zweck abhängen: Diode (Gleichrichter T?), Transistor (Verstärker T oder Schalter Q?), Poti (Sollwertgeber S oder Begrenzung R?), NE555 (Zeitglied K oder Signalgenerator G?), Lampe, Spule, unbekannte Module | Ohmwerk-Kennung ohne Minuszeichen, kursiv (D1, Q1, U2); eigenes Kennzeichen mit `schaltplan_symbol_setzen` |
| Ob die Tabelle im Lehrbuch der Ausgabe OVE EN IEC 81346-2:2020-11 entspricht (das Buch nennt keine Ausgabe). Seit 14.12.2026 gibt es IEC 81346-2:2026 (Ausgabe 3.0) mit geänderten Klassen | „angelehnt an“ |
| Aktueller Stand der IEC 60617 DB und exakte Linienmaße | Zwölf historische Referenzen mit Datum im [Abgleich](SCHALTPLAN-NORMEN.md#belegte-vergleichszeichen). Der Hinweis am Symbol nennt nur eindeutig zugeordnete Nummern. |
| Regeln aus ÖVE/ÖNORM EN 61082-1:2015-11 selbst (Schriftfeld, Linienbreiten, Rasterteilung): Normtext nicht in der Bibliothek | eigenes Schriftfeld im PDF, Linien 1,4 Einheiten |

## Grenzen

- Liegen Symbole so dicht, dass kein freier Weg bleibt, liegt die Leitung gestrichelt als einfacher Winkel (`quer`) und kann Symbole kreuzen. Dann Symbole auseinanderziehen oder den Weg mit `schaltplan_weg_setzen` legen.
- Die Pin-Nummern außen am Kasten (J1-12 …) zählen nicht als Beschriftung: Eine senkrechte Leitung am Kasten kann sie kreuzen.
- Gespeicherte Wege prüft der Plan nur darauf, ob sie alle Anschlüsse treffen, nicht, ob sie fremde Netze berühren: Wer einen Weg legt, verantwortet ihn.
- Ein Strompfad wird nur erkannt, wenn er als Kette von Zweipolen zwischen den Schienen läuft; Verzweigungen und Teile mit mehr Anschlüssen landen in eigenen Spalten.
- Mehrere Quellen bekommen je eigene Schienen übereinander; getrennte Stromkreise sind nicht als Blöcke gruppiert.
- Kennzeichen werden in der Reihenfolge der Bauteile im Aufbau vergeben, nicht nach der Lage im Plan. So bleibt -R3 dasselbe Teil, wenn es verschoben wird.
- Das PDF hat ein Blatt; sehr breite Pläne werden auf die Seite verkleinert (A3 wählen).

# Schaltplan: Abgleich mit Normen und Vorbild

Stand 16.12.2026. Geprüft wurden Stromlaufplan und Steckplan aus [`public/ohm/schaltplan-modell.js`](../public/ohm/schaltplan-modell.js), [`public/ohm/schaltplan-svg.js`](../public/ohm/schaltplan-svg.js) und [`public/ohm/schaltplan.js`](../public/ohm/schaltplan.js) gegen die Vorgaben aus dem Auftrag:

| Bereich | Vorgabe |
|---|---|
| Darstellung | ÖVE/ÖNORM EN 61082-1:2015-11 |
| Kennbuchstaben | OVE EN IEC 81346-2:2020-11 |
| Schaltzeichen | IEC 60617 DB |
| Aderfarben | IEC 60757 |
| Steckplan | Steckplan „Codex Micro“ |

**Kein Nachweis der Konformität.** Für Farben und Hauptklassen liegen die Tabellen der internationalen Ausgaben vor. Zwölf Zeichen haben historische Vergleichsnummern. Die österreichischen Volltexte und die laufende IEC-Datenbank konnten wir nicht vollständig prüfen. Käufe und Anmeldungen gab es keine.

Die Quellen aus der Bibliothek sind intern (Bücher, Normen): Übernommen sind nur Zuordnungen und eigene Zeichnungen, kein Normtext und keine Grafik.

## Quellen

| Kürzel | Quelle | Art, gelesen am 16.12.2026 |
|---|---|---|
| FK2 | Elektrotechnik Fachkunde 2, S. 138 und S. 152 (nicht veröffentlicht, PDF-Seite 140 und 154) | Lehrbuch [intern], Seite als Bild gelesen |
| FK1 | Elektrotechnik Fachkunde 1, S. 128 und S. 142 (PDF-Seite 130 und 144) | Lehrbuch [intern] |
| E8101 | OVE E 8101:2025-10-01, 51.NE.2.1 und Tabelle 51.NE.001.AT (PDF-Seite 296 bis 300) | Norm [intern] |
| IEC-WS | IEC Webstore: [IEC 61082-1:2014](https://webstore.iec.ch/en/publication/22289), [IEC 81346-2:2019](https://webstore.iec.ch/publication/29181), [IEC 81346-2:2026](https://webstore.iec.ch/publication/75830), [IEC 60757:2021](https://webstore.iec.ch/publication/66266), [IEC 60757:1983](https://webstore.iec.ch/en/publication/3406) | Primärquelle, nur Ausgabe, Datum und Inhaltsangabe |
| WP | [Liste der Schaltzeichen (Elektrik/Elektronik)](https://de.wikipedia.org/wiki/Liste_der_Schaltzeichen_(Elektrik/Elektronik)) mit Bildern aus Wikimedia Commons | Sekundärquelle, nennt die Zeichennummern aus DIN EN 60617 |

Der Zugriff auf die laufende [IEC 60617 DB](https://std.iec.ch/iec60617) und das [IEC Common Data Dictionary](https://cdd.iec.ch) scheiterte mit 403. Die unten verlinkten veröffentlichten Auszüge liefern einzelne Belege.

## Ausgaben der Normen

| Norm | Befund | Folge |
|---|---|---|
| IEC 61082-1 | Ausgabe 3.0 vom 28.10.2014, Stabilitätsdatum 2029 (IEC-WS). ÖVE/ÖNORM EN 61082-1:2015-11 ist die österreichische Fassung dieser Ausgabe. | passt; ob Austrian Standards sie als gültig führt, nicht geprüft |
| IEC 81346-2 | **Ausgabe 3.0 vom 14.12.2026 erschienen**, ersetzt die Ausgabe 2019; die Ausgabe 2019 trägt das Rückzugsdatum 14.12.2026 (IEC-WS). Laut Inhaltsangabe: Klassen neu gefasst, neue Klassen, Klassennamen geändert, veraltete Klassen gekennzeichnet. | OVE EN IEC 81346-2:2020-11 (= IEC 81346-2:2019) ist international überholt; ob die europäische und die österreichische Fassung schon ersetzt sind, nicht geprüft. **Offener Hinweis**, siehe unten |
| IEC 60757 | Ausgabe 2.0 vom 16.06.2021 (IEC-WS), die Ausgabe 1983 ist zurückgezogen. Neu 2021: nur noch Buchstabencodes, Regeln für abwechselnde Farben, Anhang mit RGB-Werten. | „IEC 60757“ meint jetzt die Ausgabe 2021; E8101 verweist auf OVE EN IEC 60757 |
| IEC 60617 | Aktuelle Datenbank nicht zugänglich | Historische Referenzen aus dem IEC-Auszug 2019, ergänzend WP und FK1 |

## Abgleich Darstellung (EN 61082-1)

| Punkt | Quelle | Befund vorher | Jetzt |
|---|---|---|---|
| Stromloser Zustand | FK2 S. 152, Regel 1 | erfüllt (Schalter offen, Taster nicht gedrückt) | unverändert |
| Wirkrichtung von links nach rechts, Zeichen senkrecht | FK2 S. 152, Regel 2 | erfüllt im Erstlayout | unverändert |
| Kennzeichen links neben dem Betriebsmittel | FK2 S. 152, Regel 3 | erfüllt | unverändert |
| Stromlaufplan als ausführliche Darstellung | FK2 S. 138 | erfüllt | unverändert |
| **Leitungen zeigen nur bestehende Verbindungen** | Grundsatz jedes Stromlaufplans: Linie = Verbindung, Kreuzen ohne Punkt = keine Verbindung (FK2 S. 138 ff. zeigt es so; Wortlaut der Norm nicht geprüft) | **Fehler:** Die Leitungen wurden als einfache Winkel gelegt, ohne Rücksicht auf andere Netze. Messung am 16.12.2026 mit `pruefe()` aus [`tests/schaltplan-normen.test.mjs`](../tests/schaltplan-normen.test.mjs): Aufbau „zwei-leds“ im Lager (10 Teile, NE555) 13 Überdeckungen fremder Netze, 22 Anschlüsse und 45 Leitungsenden auf fremden Leitungen; ESP32-Modul allein 19 Anschlüsse auf der Masseleitung; NE555-Blinker im Test 11, 19 und 40. Leitungen liefen durch den Kasten des NE555. | **behoben:** Leitungsführung im Raster mit Hindernissen (siehe [SCHALTPLAN.md](SCHALTPLAN.md) „Leitungen“). Alle sechs geprüften Aufbauten danach 0 in jeder Fehlerart, kein Netz zerfallen |
| Verbindungspunkt an Abzweigen, keine Kreuzung mit Punkt | WP 03-02-…; FK1/FK2 Schaltbilder | Punkte richtig gesetzt, aber an falschen Stellen möglich (s. o.) | Abzweig nur an freien Stellen eines Netzes, nie an einem Punkt, an dem schon drei Leitungen enden; Test prüft: jeder Punkt liegt auf genau einem Netz |
| Leitungen durch Beschriftungen | – (Lesbarkeit) | Leitung lief zwischen „-R4“ und „680 Ω“ hindurch | Beschriftungen kosten bei der Wegsuche sechs Rasterschritte je Feld; im NE555-Plan keine Leitung mehr durch eine Beschriftung (Bild geprüft) |
| Schriftfeld, Linienbreiten, Schrift | IEC 61082-1 selbst (nicht vorhanden) | eigenes Schriftfeld, Linie 1,4 Einheiten, Helvetica | **offen**, nicht geprüft |

## Abgleich Kennbuchstaben (OVE EN IEC 81346-2:2020-11)

Grundlage sind die Hauptklassen der [IEC 81346-2:2019, Tabelle 1, S. 10](https://cdn.standards.iteh.ai/samples/21908/1b996d119d0945b2b28359332ffa9b3f/IEC-81346-2-2019.pdf#page=12) und die Beispiele aus FK2 S. 152. R begrenzt, C speichert, P zeigt an, G erzeugt, S erkennt eine Bedienhandlung, X verbindet, F schützt, T wandelt und K verarbeitet Signale. Das bestätigt die Klassen für die angegebenen Funktionen. Der konkrete Einsatz kann diese Zuordnung ändern, etwa bei einer Anzeige-LED gegenüber einer Beleuchtung. Nationale Ergänzungen und die feinen Unterklassen sind nicht geprüft.

| Teil in Ohmwerk | Buchstabe | Beleg in FK2 S. 152 | Befund |
|---|---|---|---|
| Widerstand | R | „Begrenzung oder Stabilisierung“, Beispiel Anlasswiderstand | belegt |
| Kondensator, Elko | C | „Speichern“, Beispiel Kondensator | belegt |
| LED | P | „Darstellung von Informationen“, Beispiel LED | belegt |
| Batterie, Netzgerät | G | Beispiele Batterie, Netzgerät | belegt |
| Taster, Schalter, Umschalter | S | Beispiele Steuertaster, Steuerschalter | belegt |
| Stiftleiste | X | Beispiele Stecker, Klemmleiste, Buchsen | belegt |
| Sicherung | F | Beispiel Leitungsschutzsicherungen | belegt |
| LM358 | T | Beispiel Operationsverstärker | belegt |
| **ESP32-S3-DevKitC-1** | **K** | „Empfang, Verarbeitung und Bereitstellung von Signalen oder Informationen“, Beispiele „Analoge und digitale Rechner“, Computer, Steuergerät | **Fehler behoben:** bekam vorher -X1 (Stecker), weil das Modul im Katalog als Verbinder geführt wird, und wurde als Leiste gezeichnet. Jetzt -K1, als Baugruppe (Kasten) mit beiden Leisten in echter Reihenfolge, wie im Plan „Codex Micro“ (-K1 für den ESP32-S3) |
| Diode, Transistor, Poti, NE555, Lampe, Spule | – | hängt vom Zweck ab (Gleichrichter T, Schalten Q, Sollwerteinsteller S, Zeitglied K, Signallampe P oder Leuchte E, Drosselspule R) | **offen**, neutral kursiv ohne Minus; Nutzer setzt das Kennzeichen |

Weitere Fundstelle: Minuszeichen vor dem Kennzeichen (-Q1, -P1), FK2 S. 138, Abb. 2.

## Abgleich Schaltzeichen (IEC 60617)

Gegen WP (Zeichennummern aus DIN EN 60617, Bilder aus Commons am 16.12.2026 angesehen) und FK1 S. 142 (Taster).

| Zeichen | Nummer laut WP | Befund vorher | Jetzt |
|---|---|---|---|
| Widerstand (Rechteck) | 04-01-01 | passt | unverändert |
| Potentiometer (Rechteck mit Pfeil auf den Körper) | 04-01-07 | passt | unverändert |
| Kondensator (zwei Platten) | 04-02-01 | passt | unverändert |
| **Gepolter Kondensator** | 04-02-05 | **Fehler:** hohle und gefüllte Platte. WP: „Nach DIN EN 60617-4 ist nur die Variante mit dem durch das + Zeichen gekennzeichneten Pol gültig“, die Form mit hohler und gefüllter Platte zeigt WP als „altes Symbol“ | **behoben:** zwei Platten, Pluspol mit „+“ |
| **Spule, Induktivität** | Induktivität allgemein | **Fehler:** schwarz gefülltes Rechteck. WP: „Nach DIN EN 60617-4 ist nur die Variante mit den 4 Bögen gültig. Die Variante als schwarz gefülltes Rechteck ist nicht mehr gültig.“ | **behoben:** vier Bögen |
| Diode | 05-03-01 | passt | unverändert |
| LED | 05-03-02 | passt (Pfeile nach außen) | unverändert |
| **Z-Diode** | 05-03-06 | **Fehler:** Fahnen an beiden Enden des Strichs (Z-Form); WP zeigt eine Fahne an einem Ende | **behoben:** eine Fahne |
| Ideale Stromquelle (Strich quer zur Leitung) | 02-16-01 | passt | unverändert |
| Batterie (langer Strich +, kurzer dicker −) | WP „Galvanische Zelle“ | passt | unverändert |
| Taster (Schließer mit Betätigung durch Drücken, Wirklinie gestrichelt) | WP Schließer; FK1 S. 142 | passt | unverändert |
| Wechsler, Schalter, Lampe, Sicherung, Transistor | WP | Form wie WP, einzeln nicht weiter vermessen | unverändert |
| Symbolnummern | Historischer Auszug der IEC 60617 DB | fehlten | Vergleich im Werkzeug und als Hinweis am Symbol |

### Belegte Vergleichszeichen

Die folgenden Referenzen stammen aus den öffentlich auffindbaren Einträgen des IEC-Auszuges vom 05.03.2019. Die Nummer ist ein Vergleich für die Bauart. Das Fenster zeigt Quelle und Stand im Titel am Symbol. Im Werkzeug steht derselbe Stand unter `vergleich`. Ein Taster bekommt nicht einfach die Nummer eines gewöhnlichen Schalters, ein Labornetzteil nicht die einer Batterie. Ohne eindeutige Entsprechung bleibt der Eintrag leer.

| Funktion | Eintrag im Auszug |
|---|---|
| Widerstand | [S00555, S. 502](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=502) |
| Kondensator | [S00567, S. 513](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=513) |
| Leuchtdiode | [S01919, S. 1603](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=1603) |
| Diode | [S00641, S. 571](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=571) |
| Spule | [S00583, S. 521](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=521) |
| Gepolter Kondensator | [S00571, S. 514](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=514) |
| Durchbruchdiode, einseitig | [S00646, S. 575](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=575) |
| PNP-Transistor | [S00663, S. 592](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=592) |
| Potentiometer mit Schleifer | [S00561, S. 507](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=507) |
| Batterie aus Zellen | [S01342, S. 1105](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=1105) |
| Sicherung | [S00362, S. 323](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=323) |
| Schließer | [S00227, S. 213](https://library.iec.ch/grasymb/grasymb.nsf/5FDC3327D03AD13DC125846A00501C93/%24FILE/IEC60617_Snapshot_2019-03-05.pdf#page=213) |

Der Auszug belegt die Eintragsnummer und das Vergleichszeichen. Er belegt weder den heutigen Status noch jedes Linienmaß in der App. Die App zeichnet ihre eigenen Symbole und liefert keine fremden Grafiken mit.

## Abgleich Aderfarben (IEC 60757)

| Punkt | Befund |
|---|---|
| Farbnamen | belegt: E8101, 51.NE.2.1 nennt zwölf Farben und sagt, die Liste sei von OVE EN IEC 60757 abgeleitet. Ohmwerk nutzt zehn davon (`LEITUNGSFARBEN` in `public/ohm/farben.js`), alle in der Liste |
| Kurzzeichen (zweibuchstabig) | [IEC 60757:2021, Tabelle 1, S. 6](https://cdn.standards.iteh.ai/samples/103882/e7a5e9308b7a45848379ac3ec2b8e061/IEC-60757-2021.pdf#page=8) direkt geprüft. Alle zehn auswählbaren Einzelfarben stehen mit ihrem Kurzzeichen in der Belegung und der Leitungsliste. Unbekannte Farben bleiben offen. Mehrfarbige Adern bietet Ohmwerk zurzeit nicht an. |
| Gleichstromleiter Plus rot, Minus weiß | E8101 Tabelle 51.NE.001.AT gilt für Leiter in Niederspannungsanlagen, nicht für Steckbrücken auf dem Steckbrett. Ohmwerk schreibt keine Farbe je Netz vor. Kein Fehler |

## Abgleich Steckplan

Vorbild: Steckplan „Codex Micro“ aus der Modellsammlung, Tabelle mit Farbe, Verbindung in Worten und Löchern.

| Punkt | Befund vorher | Jetzt |
|---|---|---|
| Belegung je Loch, Netze aus den Streifen | vorhanden | unverändert |
| Farbe je Brücke | vorhanden | unverändert |
| **Was die Brücke verbindet** | **fehlte:** nur Löcher („S1:+a8 → S1:a10“) | `vonPins` und `nachPins` je Steckbrücke, Spalte „Verbindet“ im Blatt („B1.+, C1.+ → R1.1“) |
| Prüfung doppelt belegter Löcher, Anschlüsse ohne Verbindung | vorhanden | unverändert |
| Schaltplan und Aufbauplan als Blätter mit Schriftfeld (Plan „Codex Micro“: Sachnummer, Dokumentart, Blatt, Erstellt, Geprüft, Eigentümer, Status) | Ohmwerk-PDF: Titel, Aufbau, Stand, Blatt | **offen**: Felder des Schriftfelds ohne Normtext nicht festgelegt |

## Prüfung

- [`tests/schaltplan-normen.test.mjs`](../tests/schaltplan-normen.test.mjs), 5 Tests: eindeutige Leitungen (Beispiele, LED-Feld mit 55 Teilen, NE555-Blinker, ESP32, verschobene und gedrehte Symbole), Körper und gespeicherte Wege, Schaltzeichen, ESP32 und NE555-Reihenfolge, Steckplan „Verbindet“.
- Gegenprobe am 16.12.2026: dieselben 5 Tests gegen den Stand vor der Änderung (HEAD, Temp-Kopie): alle 5 rot.
- `tests/schaltplan.test.mjs` und die neuen Tests zusammen zehnmal hintereinander: 10 von 10 Läufen mit 12 bestanden, 0 rot.
- Rechenzeit von `fertig()` (läuft beim Ziehen bei jedem Rasterschritt), je 15 Läufe am Mac gemessen: NE555-Aufbau mit 10 Teilen Median 8,9 ms, höchstens 12,9 ms; LED-Feld mit 55 Teilen Median 0,9 ms, höchstens 1,3 ms.

## Offene Hinweise

- **IEC 81346-2 hat seit 14.12.2026 eine neue Ausgabe (3.0).** Der Auftrag nennt OVE EN IEC 81346-2:2020-11. Vorschlag: dabei bleiben, bis die österreichische Fassung der Ausgabe 2026 erscheint, und dann die Klassen neu abgleichen; dafür wird der kostenpflichtige Normtext benötigt (Beschaffung nur nach Freigabe des Nutzers).
- Für einen echten Nachweis fehlen die Normtexte von EN 61082-1, EN IEC 81346-2 und der Zugang zur IEC 60617 DB.

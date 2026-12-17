# Ohmwerk

Elektronik-Werkbank in 3D für Steckbrett, Lochraster, Streifenraster, Platine und Gehäuse. Bauteile mit belegten Maßen und Datenblatt-Quellen einsetzen, Steckbrücken kollisionsfrei routen, Gleichstromkreise mit Rechenweg ausrechnen (Knotenpotentialverfahren, Ohm, Kirchhoff), Schaltungen wie SPICE simulieren (Arbeitspunkt, Gleichstrom-Durchlauf, Zeitbereich und Wechselstrom, ICs als Ersatzschaltung aus dem Datenblatt), eigene Messwerte danebenlegen und je Aufbau automatisch eine bearbeitbare Steckfolge samt Schaltplan und Stückliste führen. Auf Lochraster, Streifenraster und Platine liegen Leitungen auf der Bestückungsseite oder auf der Lötseite.

Mensch und KI-Agent (Claude Code oder Codex) arbeiten live am selben Aufbau in beide Richtungen – mit Konfliktschutz je Bauteil, getrenntem Rückgängig-Verlauf und Rückfrage-Karten für heikle Befehle.

<p align="center">
  <a href="docs/medien/ohmwerk-demo-de.mp4"><img src="docs/medien/ohmwerk-demo-vorschau.webp" width="880" alt="Ohmwerk in Bewegung: Leitungen auf der Lötseite einer Lochrasterplatine, danach ein NE555 im Zeitbereich mit Oszilloskop und Potentialen"></a>
  <br>
  <a href="docs/medien/ohmwerk-demo-de.mp4"><b>▶ Überblick (1:15, vertont)</b></a> · <a href="docs/medien/ohmwerk-agent-chat-555-de.mp4"><b>▶ Agent-Chat: 555-Blinker (2:20, vertont)</b></a> · <a href="docs/medien/ohmwerk-agent-chat.mp4"><b>▶ Agent-Chat mit Claude Code (1:49)</b></a>
</p>

## Auf einen Blick

- **3D-Werkbank** für Steckbrett, Lochraster, Streifenraster, Platine und Gehäuse, mit Bauteilmodellen im Maßstab 1:1 in Millimetern und einem Anker je Pin.
- **Leitungen** laufen um alle Körper herum auf einem Raster von 1,27 mm; auf Lochraster, Streifenraster und Platine auch auf der Lötseite.
- **Gleichstrom mit Rechenweg**: Knotenpotentialverfahren, Ohm und Kirchhoff, jeder Wert mit Quelle (Datenblatt, Aufdruck, Messung, Katalog, Annahme).
- **Simulation wie SPICE** im Rechenkern in Rust: Arbeitspunkt, Gleichstrom-Durchlauf, Zeitbereich und Wechselstrom (Bode); Dioden, Transistoren und MOSFETs mit Werten aus dem Datenblatt (SPICE-Werte, wo der Katalog sie hat), ICs als Ersatzschaltung aus dem Datenblatt; Oszilloskop mit Cursorn, Stromfluss und Potentiale in 3D.
- **Doku je Aufbau**: Steckfolge Schritt für Schritt mit markierten Enden, Schaltplan-Blatt, Stückliste und eigene Messwerte neben der Rechnung.
- **Mensch und KI-Agent** (Claude Code oder Codex) arbeiten am selben Aufbau, mit Konfliktschutz je Bauteil und Rückgängig.
- **Läuft lokal**: kein Konto, kein Cloud-Dienst, Apache-Lizenz 2.0.

## Agent-Chat

| | |
|---|---|
| [![Vorbereitete Demo im Agent-Chat: ein NE555-LED-Blinker, Schritt für Schritt auf dem Steckbrett gebaut, daneben die Zusammenfassung des Agenten](docs/medien/agent-chat-555.png)](docs/medien/ohmwerk-agent-chat-555-de.mp4) | [![Claude Code im Agent-Chat von Ohmwerk: Antwort mit dem errechneten LED-Strom neben dem Aufbau auf der Lochrasterplatine](docs/medien/agent-chat.png)](docs/medien/ohmwerk-agent-chat.mp4) |
| **[▶ Vorbereitete Demo, vertont (2:20, MP4)](docs/medien/ohmwerk-agent-chat-555-de.mp4)**: Der Agent baut einen NE555-LED-Blinker Schritt für Schritt: acht Bauteile, fünfzehn Leitungen, eine Prüfung und 6 s Simulation im Zeitbereich. Danach blinkt die LED in 3D, während die Simulationszeit läuft. Die Antworten des Agenten sind vorbereitet, jeder Werkzeugaufruf läuft echt in Ohmwerk. | **[▶ Claude Code, echter Lauf (1:49, MP4)](docs/medien/ohmwerk-agent-chat.mp4)**: Claude Code bekommt im Chat eine Bitte und fragt vor der ersten Änderung nach. Dann setzt es eine rote LED, einen Widerstand mit 470 Ω und einen 9-V-Block auf die Lochrasterplatine, zieht drei Leitungen auf der Lötseite und rechnet den LED-Strom (15,1 mA) mit Rechenweg aus. Der Agent benutzt nur die Werkzeuge der App. Wartezeiten laufen im Video schneller. |

## Bilder

| | |
|---|---|
| ![NE555 als astabile Kippstufe auf dem Steckbrett: Zeitbereich mit Oszilloskop, Potentialen und Modell je Bauteil](docs/medien/ne555-simulation.png) | ![Lochrasterplatine von unten: drei Leitungen auf der Lötseite](docs/medien/lochraster-unten.png) |
| **Simulation**: NE555 als astabile Kippstufe auf dem Steckbrett, Zeitbereich mit Oszilloskop, Potentialen auf den Leitungen und dem Modell je Bauteil | **Lötseite**: Leitungen unter der Lochrasterplatine, gerechnet wie Leitungen oben |
| ![Steckfolge Schritt für Schritt zum NE555-Aufbau](docs/medien/ne555-doku.png) | ![Schaltplan-Blatt zum NE555-Aufbau im hellen Aussehen](docs/medien/ne555-schaltplan-hell.png) |
| **Doku**: Steckfolge Schritt für Schritt, Enden in 3D markiert, abhakbare Liste und Schaltplan daneben | **Schaltplan**: erzeugtes Schaltplan-Blatt, hier im hellen Aussehen |

Bilder und Videos zeigen die eingebaute Demo mit erfundenen Beispieldaten (`node werkzeuge/demo.mjs`). Die vertonten Videos haben eine deutsche KI-Stimme und eingebrannte deutsche Untertitel; die englischen Fassungen stehen in der [README](README.md).

## Bereiche

| Bereich | Taste | Aufgabe |
|---|---|---|
| Werkbank | ⌘1 | 3D-Bühne mit Trägern, Bauteilen und gebogenen Beinen, Steckbrücken-Wegsuche (auf Lochraster und Platine auch auf der Lötseite), Gleichstrom-Rechnung, Simulation mit Oszilloskop und Bode-Diagramm, Inspektor, Kollisions- und Mechanikprüfung |
| Aufbauten | ⌘2 | Alle Aufbauten mit automatisch gerendertem Vorschaubild, Einordnung nach Projekt und Stand sowie Suche über Bauteile, Pins und Leitungen |
| Doku | ⌘3 | Bearbeitbare Dokumentation je Aufbau: Steckfolge Schritt für Schritt (`00` Bauteile ohne Drähte, danach Verbindung für Verbindung mit markierten Enden, Durchsicht, Zoom und abhakbarer Steckliste), Schaltplan-Blatt, Stückliste, Messungen, Bilder und Notizen |
| Bibliothek | ⌘4 | Geprüfter Bauteilkatalog mit Quellen, eigene Bauteiltypen im Datenordner (`bibliothek/typen.json`), eigenes lokales Inventar (`bibliothek/inventar.json`) und 3D-Modellbühne |
| Berichte | ⌘5 | Messprotokoll (Rechnung neben Messung) und belegte Erfahrungen |
| Assets | ⌘7 | Lokale 3D-Modelle und Mediendateien |
| Agenten | ⌘9 | Live-Übersicht der aktiven Agenten-Sitzungen im Projekt |

## Voraussetzungen

- **Node.js 22** oder neuer (keine npm-Abhängigkeiten).
- **Rust (`cargo`)** zum Bauen des Rechenkerns für Rechnung und Simulation (`kern/`) und des TOML-Lesers (`feldbuch/`).
- Freiwillig: **Claude Code** oder **Codex** für den eingebauten Agent-Chat, **Google Chrome** für Browser-Tests, Vorschaubilder ohne Fenster und PDF-Export des Schaltplans, **Xcode Command Line Tools** auf macOS für die native Mac-Hülle (`app/`).

## Einrichten und Starten

Auf einem frischen Rechner genügt ein Befehl vor dem ersten Start:

```bash
npm run einrichten              # lädt fehlende Cargo-Pakete aus Cargo.lock und baut beide Rust-Programme
npm start                       # startet Ohmwerk auf http://localhost:4500/app/
```

Weitere Befehle für Entwicklung und Prüfung:

```bash
npm test                        # schnelle Tests ohne Fenster und ohne echte Nutzerdaten
npm run check                   # volle Pflichtprüfung (Syntax, Werkzeuge, Rust-Prüffälle, Server- und Browser-Tests)
node werkzeuge/demo.mjs         # Probelauf mit erfundenen Beispieldaten auf freiem Port
sh app/bauen.sh                 # baut die Mac-App nach app/build/
```

Alle Einzelbefehle der Werkzeuge stehen in [`docs/BEFEHLE.md`](docs/BEFEHLE.md).

## Datenorte und Einstellungen

Ohmwerk läuft vollständig lokal ohne Konto, Cloud-Zwang oder feste Benutzerpfade:

- Aufbauten (`lager/`), eigene Bauteiltypen und eigenes Inventar (`bibliothek/`), lokale 3D-Modelle (`assets/`) sowie Exporte und das lokale Arbeitsprotokoll (`ausgabe/`) liegen im Projektordner oder unter dem in `ENGINE_DATEN` gesetzten Datenordner (in der gebauten Mac-App: `~/Library/Application Support/Ohmwerk`).
- Freiwillige Einstellungen (eigener Pfad zu `cargo`, Ordner für Aufbauten oder lokale Datenblatt-Bibliothek) werden aus `~/.config/ohmwerk/einstellungen.json` (oder `OHMWERK_EINSTELLUNGEN`) gelesen; Vorlage: [`einstellungen.beispiel.json`](einstellungen.beispiel.json). Einzelheiten: [`docs/EIGENSTAENDIGKEIT.md`](docs/EIGENSTAENDIGKEIT.md).

## Gemeinsam am Aufbau (Mensch und Agent)

- Jede Aktion der Oberfläche ist zugleich ein Werkzeug für Agenten (`engine.json` → `aktionen.eigene`, MCP-Server `engine` bzw. `app` im Agent-Chat) und erscheint live in der Statusleiste.
- Änderungen am Aufbau senden die aktuelle `basis` mit (`zustand_lesen`, `aufbau_lesen`) und landen im Verlauf (`verlauf_lesen`). Mehrere Schritte laufen atomar über `aufbau_schritte`; eigene Schritte nimmt der Agent mit `aufbau_rueckgaengig` zurück, Schritte des Menschen bleiben geschützt ([`docs/BEDIENUNG.md`](docs/BEDIENUNG.md)).
- Jeder Bauteilwert trägt eine nachvollziehbare Quelle (`datenblatt`, `aufdruck`, `gemessen`, `katalog`, `annahme`, `einstellung`, `offen`). Fehlende Werte werden nie geraten, sondern bleiben offen.

## Weiterführende Dokumentation

- [`docs/STANDARDS.md`](docs/STANDARDS.md) — Architektur, Sprachen und Datenwege
- [`kern/VERTRAG.md`](kern/VERTRAG.md) — Vertrag des Rust-Rechenkerns, Bauteilmodelle und Prüffälle
- [`kern/RECHENWERK.md`](kern/RECHENWERK.md) — Simulation wie SPICE: Knotenpotentialverfahren, Newton-Verfahren, Zeitbereich und Wechselstrom, Bauteilmodelle, ICs als Ersatzschaltung
- [`docs/PRUEFSKRIPT.md`](docs/PRUEFSKRIPT.md) — Prüfskript für SPICE-Netzlisten mit Katalogteilen: Simulation, Zielwerte und Bewertung (`werkzeuge/pruefskript.mjs`)
- [`docs/AUFBAU.md`](docs/AUFBAU.md) — Dateiformat eines Aufbaus, Katalog und gebogene Beine
- [`docs/MODELLE.md`](docs/MODELLE.md) — 3D-Modelle, Maßbelege und Ankerpunkte
- [`docs/ASSETS.md`](docs/ASSETS.md) — Regeln für 3D-Bauteile (Maße mit Herkunft, Anker, Prüfungen)
- [`docs/MECHANIK.md`](docs/MECHANIK.md) — Biegeradius, Beinlängen und Halt im Steckbrett
- [`docs/SCHALTPLAN.md`](docs/SCHALTPLAN.md) und [`docs/SCHALTPLAN-NORMEN.md`](docs/SCHALTPLAN-NORMEN.md) — Schaltplan-Blatt, Schaltzeichen und Normbezug
- [`docs/BUGS.md`](docs/BUGS.md) — bekannte offene Punkte und Grenzen

## Lizenz

Veröffentlicht unter der **Apache License, Version 2.0** – siehe [`LICENSE`](LICENSE) und [`NOTICE`](NOTICE). Hinweise zu Drittkomponenten und Markenrechten stehen in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

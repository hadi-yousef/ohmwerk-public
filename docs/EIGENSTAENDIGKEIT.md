# Eigenständigkeit: was Ohmwerk wirklich braucht

Stand 16.12.2026. Belegt durch Suche im Code (`werkzeuge/`, `public/bereiche/`, `public/ohm/`, `server.mjs`, `engine.json`, `bauteile/`) und durch die Tests, die jede Anbindung ohne die echte Gegenstelle prüfen.

## Ohne jede Einrichtung

Werkbank, Bibliothek, Rechnen (gebauter Rechenkern), Verlauf mit Rückgängig, Kollisionen, Feldbuch, Berichte, Erfahrungen, Arbeitsprotokoll und die 3D-Modelle aus den eigenen Assets laufen nur mit Node und den Dateien dieses Projekts. Kein Konto, kein Netz, kein fester Pfad im Code.

## Freiwillige Anbindungen (ohne Einstellung aus; das eigene Inventar wirkt erst ab dem ersten Teil)

| Anbindung | Wofür | Ein, wenn … | Ohne sie | Beleg |
|---|---|---|---|---|
| Eigenes Inventar | Bestand je Bauteil, gepflegt in der Bibliothek (Mein Inventar), Datei `<Bibliothek>/inventar.json` im Datenordner | Vorgabe (`inventar.art = "eigen"`), sobald ein Teil eingetragen ist | kein Bestand, sonst alles gleich | `werkzeuge/ohmwerk.mjs` `inventarTeilSetzen`, `tests/inventar-eigen.test.mjs` |
| Externes Inventar (Projektverwaltung) | Bestand je Bauteil anzeigen, nur lesen | `inventar.art = "extern"` **und** `inventar.client` in den Einstellungen | wie oben | `werkzeuge/ohmwerk.mjs` `inventarLesen` (ohne festen Vorgabepfad) |
| Bibliothek | Datenblätter öffnen | `bibliothek.ordner` | kein Datenblatt-Knopf | `datenblattPfad` |
| Claude Code | Agent-Chat in der App | auf dem Rechner eingerichtet | kein Agent, App läuft | `werkzeuge/agent.mjs` |
| Rust (cargo) | Rechenkern **bauen** | nur zum Bauen | gebauter Kern genügt zur Laufzeit | `werkzeuge/kern.mjs` |
| Chrome | Bilder ohne Bildschirm, PDF des Schaltplans | auf Anforderung | kein Bild, kein PDF | `werkzeuge/bild.mjs` |
| Projektverwaltung | Arbeitsprotokoll zusätzlich dorthin übertragen | nur Befehlszeile `node werkzeuge/arbeit.mjs extern …` **und** `extern.art = "an"` | – (Standard) | `werkzeuge/arbeit.mjs` `anExtern`, `tests/arbeit.test.mjs` prüft, dass der Client nie geladen wird |

Die Modellsammlung kommt nur im Befehl `modelle_uebernehmen` vor (Ordner wird beim Aufruf genannt, jedes Mal mit Rückfrage). Danach liegen die Modelle als eigene Kopie in `assets/` (APFS-Klon, keine Verknüpfung) und werden zur Laufzeit nur von dort geladen. Sonst nennen nur Kommentare ihren Namen.

## Was die Teile tun

| Teil | Inhalt und Funktion | Daten | Abhängigkeit |
|---|---|---|---|
| **Feldbuch** (⌘4) | Projektstand je Aufbau: Projekt, Nummer, Stufe, Schritt, Als Nächstes, Notiz, Bestand je Bauteil; Import von TOML-Aufbaudateien (`aufbau.toml`) | im Aufbau (`feldbuch`) | keine; Aufbaudateien wählt der Nutzer selbst |
| **Berichte** (⌘5) | Messprotokoll je Aufbau (eigene Messung neben der Rechnung, Abweichung, Prüfungen, Stückliste) und **Erfahrungen** | Aufbau, `ausgabe/erfahrungen/` | keine |
| **Erfahrungen** | Sachaussagen mit Pflichtbeleg, getrennt nach Praxis (Messung), Rechnung (Aufbau und basis) und Fehler; Stand offen, freigegeben, verworfen; Freigabe nur im Fenster; Export nur auf Knopfdruck in eine lokale Datei | `ausgabe/erfahrungen/erfahrungen.json` | keine; nichts wird übertragen |
| **Lernen aus Gesprächen** (Agent-Chat › Auswertung › Lernen) | schlägt aus Gesprächen Regeln, Knöpfe und Abläufe für den Chat vor | `ausgabe/agent/erkenntnisse.json` | Claude Code; **seit diesem Stand nur auf Knopfdruck** (`engine.json` → `agent.lernen.automatisch: false`); vorher automatisch ab 15 neuen Gesprächen. Die Seite sagt, dass beim Lernen eine Abschrift an Claude geht |
| **Lager › Lernen › Alle Kurse** | Kursteil der Vorlage (Kurse, Lernpfade, Notizen) | `lernen/` (leer) | keine; in Ohmwerk ungenutzt |
| **Arbeitsprotokoll** | größere Aufträge im Agent-Chat mit Stand und Ergebnis | `ausgabe/arbeit/protokoll.json` | keine |

## Ein internes Paket für den Mac

Die interne Fassung bringt Node, die Webanwendung, beide Rechenkerne, die geprüften Modellfassungen und das Symbol mit. Der App-Name und die Kennung der lokalen Installation bleiben erhalten. Sie braucht zum Start keinen Projektordner. Die freiwilligen Anbindungen stehen oben. Das Paket ist für den eigenen Mac lokal signiert. Für die Weitergabe fehlen die Developer-ID-Signatur und die Notarisierung.

Der Aufruf [app/intern.py](../app/intern.py) erwartet ein passendes offizielles Node-Archiv und die zugehörige SHA-256-Liste. Er verwendet den in Git gesicherten Stand sowie die lokal gebauten Kerne und Modelle. Der normale Testlauf geht der Installation voraus.

```sh
python3 app/intern.py --node "$NODE_ARCHIV" --shasums "$NODE_SUMMEN" --bei-ende
```

`--probe` prüft nur das Paket. Ohne `--bei-ende` stoppt die Installation bei laufender App. Mit der Option bleibt die bisherige Sitzung vollständig offen. Ein einmaliger Auftrag über launchd wartet mit kqueue auf das Ende der App und ihrer Dienste. Der Mac protokolliert den Einbau in `~/Library/Logs/Ohmwerk-Einbau.log`. Die Auftragsdatei liegt bis zum Erfolg in `~/Library/LaunchAgents/local.ohmwerk.einmal-…plist`. Paket und Auftrag werden nach dem geprüften Einbau entfernt.

### Ein gemeinsamer Bestand

Unter `~/Library/Application Support/Ohmwerk/` liegen nach dem Wechsel:

| Ordner | Zweck |
|---|---|
| `lager` | Aufbauten, Fassungen und Messungen. Für die nächtliche Sicherung vorgesehen. |
| `ausgabe` | Eigene Bilder, PDF-Exporte, Arbeitsprotokoll, Modellbelege, Erfahrungen und Gesprächsdaten. Auch diese Dateien sollen beim Wechsel erhalten bleiben. |
| `assets` | Eigene Materialien und ergänzende Modelle. Der Katalog kann zusätzlich die mitgelieferten Fassungen nutzen. |
| `lernen` | Lokale Lerndaten, falls eingerichtet. |

Die Ordner ziehen auf demselben Volume durch atomaren Namenstausch um. Die bisherigen Pfade verweisen danach auf dieselben Ordner. Die Anwendung traut keinem fremden Link am Ziel. Zwei Bestände werden nie automatisch zusammengeführt. Die Installation vergleicht Dateiinhalt per SHA-256 und prüft die Identität des Verzeichnisses. Sie löscht keinen Nutzerdatenordner. Bei einem Fehler im Selbsttest der eingebauten Fassung wechselt sie die App zurück. Alte und neue Fassung finden dieselben Dateien. Die [Umzugstests](../tests/test_mac_intern.py) verwenden nur Probeordner.

### App-Chat

Arbeit im App-Chat bleibt im lokalen Protokoll. Die Engine fordert bei sensiblen Verwaltungsbefehlen weiterhin eine Bestätigung an. Für Werkbank und Lager ist kein Zugang zur Projektverwaltung nötig.

# Alle Befehle

Die täglichen stehen auch in `AGENTS.md`. Je Befehl eine Zeile: was er tut.

```bash
npm start                                   # Engine auf http://localhost:4500/app/ (PORT=… für einen anderen Port)
node werkzeuge/neustart.mjs [--stand]        # Web-Neustart ohne Chat-Verlust; --stand zeigt nur den Zustand
node werkzeuge/notizbuecher.mjs liste         # Bücher/Notizen; weitere Befehle ohne Argumente anzeigen
npm run check                               # Pflichtprüfung vor jedem Commit
python3 app/colab-pruefung.py [--quelle <arbeitskopie>] [--log <datei>] [--vorgemerkt]
                                            # dieselbe Pflichtprüfung auf einer Colab-Maschine (entlastet den eigenen Rechner;
                                            # Colab CLI angemeldet, Sitzung OHMWERK_COLAB_SITZUNG bleibt für die nächste Prüfung;
                                            # --vorgemerkt prüft nur den vorgemerkten Stand, wie er committet würde)
npm test                                    # Tests ohne Fenster und ohne Ton
node werkzeuge/stand.mjs <id> "Text" [--schritt n --von m] [--bild x.png …] [--video f.mp4] [--titel Name] [--fehler] [--fertig]
                                            # Arbeitsschritt live in der Werkstatt zeigen
node werkzeuge/demo.mjs [--port 3150]       # Engine mit erfundenen Daten (Bilder, Ausprobieren; Chat mit Ersatz-Claude)
AGENT_MODEL=haiku npm start                 # Agent-Chat mit Haiku prüfen (wenig Kosten)
sh app/bauen.sh [--einbauen]                # Mac-App bauen (nach ~/Applications mit --einbauen)
"app/build/<Name>.app/Contents/MacOS/Engine" --vorschau <bereich> <bild.png> [--erscheinung hell|dunkel]
                                            # Bild der Oberfläche aus WebKit, ohne Bildschirmzugriff (besser: open -n -g --env ENGINE_PORT=… "<App>" --args --vorschau …)
```

## Ohmwerk

```bash
node werkzeuge/kern.mjs bauen                 # Gleichstromkern und Feldbuch-Leser offline bauen (Cargo-Cache nötig)
node werkzeuge/kern.mjs pruefen               # Prüffälle beider Rust-Programme
node --test tests/feldbuch.test.mjs tests/werkbank-agenten.test.mjs  # Import und gemeinsames Bearbeiten
~/Applications/Ohmwerk.app/Contents/MacOS/Engine --selbsttest        # WebKit ohne Fenster mit temporärem Lager
node werkzeuge/kern.mjs rechnen <aufbau.json> # eine Datei direkt durch den Kern (ohne Katalogwerte)
node werkzeuge/pruefskript.mjs <netzliste.cir | aufgaben.jsonl> [--ziel '<json>'] [--streng]
node werkzeuge/pruefskript.mjs <antworten.jsonl> --aufgaben <aufgaben.jsonl> [--streng]
node werkzeuge/pruefskript.mjs --netzliste '<text>' [--ziel '<json>'] [--streng]
                                              # SPICE-Netzliste, Aufgabenliste oder Antworten im Ohmwerk-Dialekt prüfen (Syntax, 44 Bauteile der Teileliste ERLAUBTE_TYPEN, Aufgabentreue, offene IC-Eingänge, Simulation, Ziel, Punktebewertung; Werkzeug netzliste_pruefen, docs/PRUEFSKRIPT.md)
node werkzeuge/ohmwerk.mjs liste              # Aufbauten im Lager
node werkzeuge/ohmwerk.mjs neu "Titel" [--traeger steckbrett-830] [--von <id>]
node werkzeuge/ohmwerk.mjs einsetzen <id> <typ> <loch> [--drehung 90] [--wert R=330]
node werkzeuge/ohmwerk.mjs leitung <id> <von> <nach> [--farbe rot]
node werkzeuge/ohmwerk.mjs messung <id> U --an R1 7,04 [--geraet Multimeter]
node werkzeuge/ohmwerk.mjs rechnen <id>        # mit Katalogwerten und Längen der Leitungen
node werkzeuge/ohmwerk.mjs fassung <id> "Titel" | fassungen <id> | zurueckholen <id> <nr>
node werkzeuge/ohmwerk.mjs export <id>         # Stückliste nach lager/<id>/export/
node werkzeuge/ohmwerk.mjs bauteile | inventar  # Katalog; Inventar: eigenes (Vorgabe, Bibliothek › Mein Inventar) oder mit inventar.art = "extern"
node werkzeuge/modelle.mjs uebernehmen --von <Ordner der Modellsammlung> [--art Elektronik,Anlagen] [--nur led-5mm,diode] [--auffrischen] [--probe] [--json]
                                              # 3D-Modelle als eigene Kopie nach assets/<Art>/<id>/ (APFS: Klon); Vorhandenes bleibt,
                                              # --auffrischen legt es in den Papierkorb
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P modelle/blender/bauen.py -- alle|esp32|n16r8|n16r8-ufl|tft [bilder]
                                              # eigene Bauteil-Modelle (ESP32-S3-DevKitC-1 v1.1, N16R8 mit 2 × USB-C als PCB-Antenne und als U.FL, rundes TFT) neu bauen → bauteile/modelle/<id>/,
                                              # Probebilder nach ausgabe/modelle-blender/; danach node --test tests/modelle-eigene.test.mjs
MODELLSAMMLUNG=<Ordner der Modellsammlung> node werkzeuge/modellsammlung.mjs [ids…] [--nur-skripte | --nur-pruefen] [--ziel <ordner>] [--parallel <n>] [--json]
                                              # eigene Modelle als Asset für die Modellsammlung (Store) nach ausgabe/modellsammlung/<id>/: Skripte, Eintrag und mit
                                              # Blender gebaute und geprüfte Dateien; Modellsammlung nur gelesen, Ort auch als Einstellung modellsammlung.ordner;
                                              # ein Blender zur Zeit, jeder Start erst bei mindestens 8,4 GB frei und inaktiv
                                              # (docs/ASSETS.md, Abschnitt 3)
node werkzeuge/bild.mjs --pfad "/app/?vorschau&bereich=werkbank" --aus <datei> [--skript s.js] [--daten tests/beispiele]
                                              # Bilder der Oberfläche hell und dunkel, eigener Probe-Server
```
Agenten nehmen dieselben Wege als Werkzeuge der Engine (`aufbau_…`, `bauteil_…`, `leitung_…`, `messung_…`, `fassung_…`, `kern_bauen`, `modelle_uebernehmen`, `modelle_exportieren`); jede Aktion erscheint live im Fenster.

## App aktualisieren (einbauen, Mac)

Die installierte App `~/Applications/Ohmwerk.app` bringt ihre eigene Kopie der Engine mit, auch `bauteile/katalog.json`. Neue Stände kommen nur so hinein, erst nach Commit und grüner Pflichtprüfung:
```sh
python3 app/intern.py --node "$NODE_ARCHIV" --shasums "$NODE_SUMMEN" --bei-ende   # baut aus Git, prüft, spielt beim Schließen der App ein
```
Node-Archiv und SHA-256-Liste: offizielles Archiv passend zum Mac, Einzelheiten in [`EIGENSTAENDIGKEIT.md`](EIGENSTAENDIGKEIT.md). **Nie Dateien direkt in die App kopieren:** Das bricht ihre Signatur (`codesign --verify --deep --strict` meldet „a sealed resource is missing or invalid“), und jedes weitere Update bricht an dieser Prüfung ab.

## Arbeitsprotokoll (lokal)

Schreibt nur `ausgabe/arbeit/protokoll.json` und die Werkstatt; nichts geht nach außen. Eine externe Brücke gibt es nur ausdrücklich (`extern …`, Einstellung `extern.art = "an"`), nie für Agenten.

```bash
node werkzeuge/arbeit.mjs neu "Titel" --text "Wortlaut des Auftrags" [--prio hoch|mittel|niedrig] [--naechstes "erster Schritt"] [--aufbau <id>]
node werkzeuge/arbeit.mjs stand <nr> "Was erledigt ist, mit Beleg" --naechstes "nächster Schritt" [--wartet "…"]
node werkzeuge/arbeit.mjs fertig <nr> --ergebnis "Ergebnis mit Beleg" [--naechstes "…"]
node werkzeuge/arbeit.mjs lesen [<nr>]
node werkzeuge/arbeit.mjs extern neu|stand|fertig|lesen …   # nur ausdrücklich, Einstellung extern.art = "an"
```
Agenten nehmen `arbeit_neu`, `arbeit_stand`, `arbeit_fertig`, `arbeit_lesen` (lokal).

## Verlauf, Rückgängig, mehrere Schritte, Kollisionen, Erfahrungen

Werkzeuge für Agenten: `verlauf_lesen`, `aufbau_rueckgaengig`, `aufbau_wiederholen` (nur eigene Schritte), `aufbau_schritte` (alle oder keine), `aufbau_lesen` mit `seit` (nur Änderungen), `kollisionen_pruefen`, `kollisionen_aufloesen` (`weg`: `biegen` oder `umstecken`), `beine_biegen` (Löcher bleiben, `pruefen: true` zeigt Länge und mögliche Kollisionen ohne Speichern, `gerade: true`), `modellbelege_lesen`, `modellbeleg_eintragen` ([`AUFBAU.md`](AUFBAU.md#gebogene-beine-wunsch-nr-1572), [`MODELLE.md`](MODELLE.md#modellbelege-und-ersatzkörper)), `erfahrung_eintragen`, `erfahrungen_lesen`. Im Fenster: ⌘Z, ⇧⌘Z, Esc, Rechtsklick ([`BEDIENUNG.md`](BEDIENUNG.md)), Knopf „Kollisionen · Auflösen“ auf der Bühne (Beine biegen oder Umstecken), im Inspektor „Beine“ (Pfeile 0,5 mm, „Biegen …“, „Gerade“) und „3D-Körper“ („Maße belegen …“), Berichte › Erfahrungen (Freigabe, Export).

```bash
node --test tests/verlauf.test.mjs tests/werkbank-bedienung.test.mjs tests/kollision.test.mjs tests/modelle-daten.test.mjs
node --test tests/beine.test.mjs tests/werkbank-beine.test.mjs tests/koerper3d.test.mjs tests/modellbelege.test.mjs
node werkzeuge/mac-paket.mjs --node <node-v…-darwin-arm64.tar.gz> --shasums <SHASUMS256.txt> --ohne-signatur   # Paket mit Engine, Node, Rechenkernen, Modellen (engine.json → paket.dazu)
```

## Mechanik im offenen Aufbau

- `mechanik_pruefen` mit `id` liefert die Zusammenfassung und `basis`. Über `teil` kommen die Befunde für ein Teil, einen Träger oder eine Leitung. `voll: true` liest alle Befunde.
- `mechanik_eintragen` verlangt `id`, `basis` und `teil`. Werte tragen eine Quelle mit Fundstelle. Messwerte und die tatsächliche Haltekraft trägt der Mensch im Inspektor unter „Halt und Biegung“ ein. Die Vorlage `busboard-bb830` gilt nur für das ausdrücklich gewählte Fabrikat. Die Felder nennt [mechanik-eingabe.js](../public/ohm/mechanik-eingabe.js).
- `beine_biegen` erlaubt `radius_innen_mm`, mit `pruefen: true` als Vorschau. Die zulässige Länge und der geometrische Radius allein belegen keinen mechanischen Halt.
- `kollisionen_pruefen` und `kollisionen_aufloesen` nehmen für Steckbrücken `weg: "leitungen"`. Erst den aktuellen Vorschlag samt Prüfsumme lesen, dann mit dieser `basis` übernehmen. Die Netze bleiben gleich. `aufbau_rueckgaengig` nimmt den Schritt zurück.
- `aufbau_schritte` erwartet Objekte, z. B. `{"schritte":[{"was":"leitung_ziehen","von":"S1:a1","nach":"S1:b3","farbe":"rot"}]}`. Die ganze Gruppe zählt als ein Schritt.

[Mac-Paket und gemeinsames Lager](EIGENSTAENDIGKEIT.md#ein-internes-paket-für-den-mac)

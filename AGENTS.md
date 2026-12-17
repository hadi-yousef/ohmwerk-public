# Ohmwerk: Anleitung für Agenten

Ohmwerk ist eine lokale Elektronik-Werkbank in 3D: Aufbauten auf Steckbrett, Lochraster, Streifenraster, Platine und im Gehäuse drehen und bearbeiten, Bauteile aus der Bibliothek einsetzen, Gleichstromkreise mit Rechenweg im Rust-Rechenkern ausrechnen, messen und eigene Messwerte danebenlegen. Antworte kurz, klar und sachlich.

Alle Befehle stehen in [`docs/BEFEHLE.md`](docs/BEFEHLE.md), technische Entscheidungen in [`docs/STANDARDS.md`](docs/STANDARDS.md).

## Arbeitsweise

- **Arbeit in der Werkbank (App-Chat oder MCP-Server `engine`):** Größere Schaltungsaufträge im lokalen Arbeitsprotokoll festhalten (`arbeit_neu`, `arbeit_stand`, `arbeit_fertig`, Datei `ausgabe/arbeit/protokoll.json`), kleine Schritte direkt ausführen. Keine externen Dienste aufrufen; Grenzen in [`docs/EIGENSTAENDIGKEIT.md`](docs/EIGENSTAENDIGKEIT.md).
- **Gemeinsam am Aufbau:** Mensch und Agent schreiben über dieselben Wege; jede Änderung landet im Verlauf (`verlauf_lesen`). Vor Änderungen `zustand_lesen` und `aufbau_lesen` rufen und die aktuelle `basis` mitsenden. Mehrere Änderungen in einem Schritt über `aufbau_schritte` bündeln. Mit `aufbau_rueckgaengig` nur eigene Schritte zurücknehmen, nie Schritte des Menschen ([`docs/BEDIENUNG.md`](docs/BEDIENUNG.md)).
- **Neue Bauteiltypen und eigenes Inventar:** Im Betrieb neue Typen nur über Bibliothek › Neuer Typ oder das Werkzeug `bauteiltyp_anlegen` mit belegter Quelle im Datenordner (`bibliothek/typen.json`) anlegen. Den mitgelieferten Katalog `bauteile/katalog.json` nur bei Code-Arbeit am Projekt mit Datenblatt-Fundstelle erweitern. Das eigene Inventar (`bibliothek/inventar.json`) nur nach Rückfrage über `inventar_eintragen` und `inventar_entfernen` ändern.
- **Nichts erfinden:** Jeder Bauteilwert trägt eine Quelle (`datenblatt`, `aufdruck`, `gemessen`, `katalog`, `annahme`, `einstellung`, `offen`). Fehlt ein Wert, bleibt er `offen` und wird nicht geraten. Zahlen zu Zeiten oder Größen nur gemessen oder aus Messungen berechnet angeben.
- **Jede Aktion ein Werkzeug:** Neue Wege im Server (`/api/app/…`) oder Befehle für Agenten im selben Schritt in `engine.json` → `aktionen.eigene` eintragen (riskante mit `"stufe": "fragt"`) oder mit Grund in `aktionen.keinWerkzeug`. Systemaufrufe gehören nur nach `werkzeuge/plattform.mjs` bzw. `werkzeuge/ohm/plattform.mjs`.
- **Rechenkern (`kern/`):** Änderungen am Gleichstrom-Rechenkern nur mit Prüffall in `kern/tests/faelle/` (Vertrag [`kern/VERTRAG.md`](kern/VERTRAG.md)). Bauen mit `kern_bauen` (`node werkzeuge/kern.mjs bauen`), prüfen mit `kern_pruefen` (`node werkzeuge/kern.mjs pruefen`).
- **Probe-Server immer abschirmen:** Eigener freier `PORT` und alle `ENGINE_*`-Ordner auf ein temporäres Verzeichnis setzen, nie auf echte Nutzerdaten. Server nur gezielt über ihren eigenen Port beenden, nie pauschal per `pkill`.

## Befehle

```bash
npm run einrichten                # einmalig: Cargo-Pakete laden und Rust-Programme bauen
npm start                         # Engine auf http://localhost:4500/app/
npm run check                     # Pflichtprüfung vor jedem Commit
npm test                          # Tests ohne Fenster und ohne Ton
node werkzeuge/demo.mjs           # Engine mit erfundenen Beispieldaten
sh app/bauen.sh                   # Mac-App nach app/build/ bauen
```

## Absicherung vor jedem Commit

`npm run check` muss vollständig grün enden, bevor committet wird (keine Pipe wie `| tail` davor, die den Exit-Code verdeckt; bei Fehlern liegt das Protokoll in `ausgabe/check-letzter-fehler.log`). Fristen in Tests leiten sich mit Kommentar aus dem Fehlerfall ab; wo möglich, wartet der Test direkt auf das Ereignis statt auf ein festes Zeitfenster.

## Ordner

| Ordner | Inhalt |
|---|---|
| `kern/`, `feldbuch/` | Rechenkern und TOML-Leser in Rust (Bau-Reste in `target/` nicht im Git) |
| `bauteile/` | Katalog (`katalog.json`), Modellprüfungen (`modelle.json`) und eigene 3D-Modelle (`modelle/`) |
| `modelle/blender/` | Blender-Skripte der eigenen Bauteilmodelle |
| `werkzeuge/` | Server-Teile und Befehle |
| `public/` | Oberfläche (`public/bereiche/`, `public/ohm/`, eigene Stile in `ohmwerk.css` und `design-glas.css`) |
| `tests/` | Automatisierte Prüfungen und erfundene Beispieldaten |
| `app/`, `windows/` | Native Hüllen für macOS und Windows |
| `docs/` | Technische Dokumentation |

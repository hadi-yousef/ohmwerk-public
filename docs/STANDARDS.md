# Ohmwerk: Standards (vor dem Bau entschieden)

Auftrag vom 12.12.2026: Ein eigenständiges Elektronik-Programm auf Basis der Engine-Vorlage, mit dem sich Aufbauten in 3D drehen und bearbeiten, Bauteile einsetzen sowie Messungen und eigene Werte eintragen lassen.

Vor dem Bau wurden am 12.12.2026 die folgenden technischen Standards für Ohmwerk festgelegt:

| Frage | Entscheidung | Grund |
|---|---|---|
| Name | **Ohmwerk** | Kurz und technisch: das Ohm der Rechnung, das Werk der Werkbank. Am 12.12.2026 im Netz gesucht („Ohmwerk“, „Ohmwerk software“, auf GitHub, npm und crates.io): keine gleichnamige Software gefunden. |
| Engine | **Node, aus der Vorlage 0.6.3** | Vorgabe: Engine nach Vorlage in Node. Stylesheets der Vorlage byte-gleich (das Aussehen kommt seit 13.12.2026 aus dem Glas-Entwurf, Zeile „Aussehen“), Lager, Assets, Agent-Chat, Agenten-Wand, Werkzeuge für Agenten, Pflichtprüfung und Mac-Hülle kommen fertig mit. Der Baustein 3D-Render (Blender) ist entfernt: Ohmwerk zeichnet selbst mit three.js. Das Modul „Lernen › Aufbauten“ der Vorlage ist ausgeblendet (Gruppe im Lager weg, Werkzeuge `aufbau_eintragen` und `aufbau_im_finder` über `aktionen.ohne`): In Ohmwerk ist ein Aufbau der Aufbau der Werkbank (entschieden am 13.12.2026). |
| Rechenkern | **Rust**, eigenes Programm `kern/` mit JSON-Vertrag ([`kern/VERTRAG.md`](../kern/VERTRAG.md)) | Standard „Kern Rust“ (entschieden am 03.12.2026). Ein Programm ohne Laufzeit, schnell und sicher; die Engine ruft es über Standard-Ein- und Ausgabe wie eine andere Engine ihren Messkern. Nur Standardbibliothek, keine Crates von außen (Standard „kaum Fremdpakete“). |
| Oberfläche | **Browser, JavaScript-Module wie die Vorlage** | Die Module der Vorlage sind JavaScript. Ein Wechsel auf TypeScript hätte hier zwei Sprachen in einer Oberfläche bedeutet und für die Typprüfung `tsc` erfordert. **Vom Nutzer bestätigt am 12.12.2026**: JavaScript für die Oberfläche von Ohmwerk. |
| Aussehen | [Glas-Gestaltung](entwuerfe/1660-glas/LIESMICH.md) in [design-glas.css](../public/design-glas.css) | Das Feldbuch bleibt neben der Bühne. Inspektor und Agent liegen rechts, damit keine Pins verdeckt werden. |
| 3D | **three.js** aus der Vorlage (MIT) | bereits enthalten, kein Download. Bauteile entstehen als Geometrie aus ihren Werten (Farbringe aus dem Widerstandswert, Farbe der LED, Pins im Rastermaß), dazu eigene Modelle (.glb, .stl) aus den Assets. |
| Feldbuch-Leser | [Rust-Leser](../feldbuch/Cargo.toml) mit festgeschriebenem Abhängigkeitsstand | Bewährte TOML-Prüfung und Einheiten für den Import von Aufbaudateien. Der Gleichstromkern behält seinen JSON-Vertrag. |
| Datenwege | Browser ↔ Engine: HTTP auf `localhost:4500`. Engine ↔ Rechenkern: Standard-Ein- und Ausgabe mit JSON, kein Netz. Agenten: Werkzeuge der Engine (MCP-Server „engine“) und die Befehlszeile. Inventar: nur lesen, über den [beschränkten Stücklistenzugang](FELDBUCH.md#bestand) am fest eingerichteten HTTPS-Ziel. Datenblätter: nur lesen, aus dem Ordner der Bibliothek. | Alles lokal, keine Cloud, kein Konto. Inventar und Bibliothek sind Anbindungen in den Einstellungen: ohne sie arbeitet Ohmwerk mit dem eigenen Katalog. |
| Nutzer-agnostisch | Einstellungen in `~/.config/ohmwerk/einstellungen.json` oder `OHMWERK_EINSTELLUNGEN`, Vorlage [`einstellungen.beispiel.json`](../einstellungen.beispiel.json). Keine Pfade, Namen oder Adressen im Code. | Regel „Nutzer-agnostisch bauen“ (03.12.2026). |

## Übernommene Grundsätze

Aus einem früheren Konzeptentwurf („Werkstatt-CAD“ vom 24.10.2026) wurden nach Prüfung vier Grundsätze übernommen:

| Grundsatz | In Ohmwerk |
|---|---|
| „Nichts erfinden. Unbekannte Werte werden sichtbar als offen markiert. Jeder Bauteilwert trägt eine Quelle.“ | Jeder Wert hat `quelle` (Datenblatt, Aufdruck, gemessen, Katalog, Annahme, Einstellung, offen). Der Rechenkern rechnet ein Bauteil mit offenem Pflichtwert nicht und sagt es. |
| „Das Modell ist Text.“ | Ein Aufbau ist eine JSON-Datei (`aufbauten/<id>/aufbau.json`), lesbar für Git, Agenten und Menschen. |
| „Für KI-Agenten bedienbar.“ | Jede Aktion ist ein Werkzeug der Engine und ein Befehl mit JSON-Ausgabe. |
| „Eigene Messung eintragen → Abweichung zum Soll anzeigen.“ | Messungen mit Gerät und Genauigkeit liegen neben der Rechnung, mit Abweichung und Grenze. |

Nicht übernommen: Python mit build123d und FreeCAD (mechanisches CAD ist nicht die Aufgabe), Slicer und Druck.

## Open-Source-Bausteine, geprüft am 12.12.2026

| Baustein | Was er bringt | Lizenz | Größe | Entscheidung |
|---|---|---|---|---|
| [three.js](https://threejs.org) | 3D im Browser | MIT | in der Vorlage | genutzt |
| [Lucide](https://lucide.dev) | Symbole | ISC | nur die benötigten SVG-Symbole eingebunden | genutzt, nur die nötigen |
| [ngspice](https://ngspice.sourceforge.io) | erprobter Schaltungssimulator, auch Zeitverläufe | BSD-3 („modified BSD“, laut [FAQ](https://ngspice.sourceforge.io/faq.html)) | Debian-Paket 45.2: rund 8,8 MB installiert ([Debian](https://ftp-master.debian.org/new/ngspice_45.2%2Bds-1~bpo13%2B1.html)) | nicht jetzt: liefert Zahlen, aber keinen Rechenweg, und wäre ein Download. Kandidat für spätere Zeitverläufe (Wechselstrom, Kondensator laden) |
| [CircuitJS1](https://github.com/sharpie7/circuitjs1) (Falstad) | Schaltungssimulation im Browser | GPL-2.0 | – | nicht genutzt (GPL-2.0 passt nicht zur gewählten Lizenz) |
| [tscircuit](https://github.com/tscircuit/tscircuit) mit [3d-viewer](https://github.com/tscircuit/3d-viewer) | Platinen als Code, 3D-Ansicht | MIT | npm-Pakete mit React | nicht: Platinen-Entwurf statt Werkbank, kein Steckbrett, braucht React und viele Pakete |

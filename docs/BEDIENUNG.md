# Bedienung der Werkbank: Regeln und Quellen

. Recherche am 15.12.2026 in Primärquellen (Apple, KiCad, Wokwi, Fritzing, Figma, Fachliteratur). Was davon in Ohmwerk umgesetzt ist, steht unten mit dem Test, der es belegt.

## Umgesetzt

| Bedienung | Verhalten in Ohmwerk | Quelle | Beleg im Code und Test |
|---|---|---|---|
| Rückgängig | ⌘Z nimmt den letzten **eigenen** Schritt des Menschen zurück, auch über Neuladen hinweg (Verlauf je Aufbau auf dem Server). Schritte des Agenten bleiben. | Apple HIG Undo and redo; Prakash/Knister 1994; Figma (Regel 1, 14) | `public/bereiche/werkbank.js` (`verlaufSchritt`), `werkzeuge/ohm/verlauf.mjs`, `tests/werkbank-bedienung.test.mjs`, `tests/verlauf.test.mjs` |
| Wiederholen | ⇧⌘Z, still auch ⌘Y | Apple HIG; Wokwi (Regel 1, 2) | wie oben |
| Textfelder | Hat ein Textfeld den Fokus, gehört ⌘Z dem Feld; am Aufbau ändert sich nichts | Apple, AppKit Undo-Architektur (Regel 4) | `textFokus()`, Test „Fokus im Textfeld“ |
| Konflikt beim Rückgängig | Hat ein anderer dasselbe Teil danach geändert, bleibt alles, wie es ist; die Meldung nennt das Teil | Liveblocks über Figma und Google Slides (Regel 15) | `VL.anwenden`, Test „Konflikt bei fremder Änderung“ |
| Agent nimmt zurück | eigenes Werkzeug `aufbau_rueckgaengig` (nur Schritte des Agenten), `verlauf_lesen` zeigt, wer was geändert hat | Figma-Agent (Regel 14) | `engine.json`, `tests/verlauf.test.mjs` |
| Esc | bricht zuerst die laufende Aktion ab (Leitung, Versetzen, Bauteil zum Setzen, halbes Maß, erste Messspitze), beim zweiten Mal das Werkzeug, dann die Auswahl; ⌘. ebenso | Apple HIG Keyboards; KiCad (Regel 6, 9) | `abbrechen()`, Test „Esc bricht ab“ |
| Rechtsklick | ohne Bewegung bricht er eine laufende Aktion ab (kein Menü); mit Bewegung schwenkt er wie bisher | Wokwi; KiCad (Regel 8, 11) | `contextmenu` in `buehneEinrichten`, Test „Rechtsklick“ |
| Leitung legen | Drücken, Ziehen, Loslassen von Pin zu Pin mit mitlaufendem Kabel; ebenso Klick, Klick. Auf der Lötseite (Ansicht „Unten“ oder Kamera unter die Lochraster-, Streifenraster- oder Platinen-Unterseite gedreht) genauso auf Lötaugen oder durchgesteckte Beine (`seite: "unten"`). | Fritzing; Wokwi (Regel 8, 13) | `tests/ohmwerk-wege.test.mjs` („Leitung von Loch zu Loch ziehen …“), `tests/lochraster-unterseite.test.mjs` |
| Ansichten | Schräg, Oben, Unten (Lötseite), Vorn, Seite; Kamera lässt sich frei unter den Träger drehen | Vorlage / eigene Entscheidung | `public/ohm/szene.js`, `public/bereiche/werkbank.js`, `tests/lochraster-unterseite.test.mjs` |
| Doppelklick | fährt die Kamera an die Stelle, auf der Matte zurück zur ganzen Ansicht | keine Primärquelle (Regel 12: nirgends belegt) | wie oben |
| Zwei Finger, Mausrad | Schwenken, Zoomen (OrbitControls) | Apple Trackpad-Gesten (Regel 12) | unverändert |

## Gemeinsam am selben Modell

- Mensch und Agent schreiben über dieselben Wege (`werkzeuge/ohm/web.mjs`). Jede Änderung ist atomar (eine Datei, Schreiben über eine Zwischendatei und Umbenennen) und landet als umkehrbarer Unterschied im Verlauf (`<Aufbau>/verlauf.json`, höchstens 300 Schritte).
- Konfliktschutz je Teil: Wer mit einer älteren `basis` ändert, kommt durch, wenn die Schritte seitdem sein Teil nicht berührt haben; sonst 409 mit dem Namen des Teils. Den ganzen Aufbau (`aufbau_schreiben`) nimmt der Server nur mit passender `basis`.
- `aufbau_schritte`: mehrere Änderungen als ein Schritt, alle oder keine.
- Die Werkbank zieht den neuen Stand sofort nach, auch wenn das Fenster verdeckt war (Rückkehr, verlorener WebGL-Kontext). Während der Mensch arbeitet (laufende Aktion, Textfeld, in den letzten 8 s bedient), springt sie nicht zu einem anderen Aufbau, den ein Agent ändert; die Leiste bietet „Zeigen“ an.

## Abweichungen zwischen den Quellen

- Redo: Apple nennt nur ⇧⌘Z, Wokwi und ein Tinkercad-Wiki Strg-Y.
- Rechtsklick: Wokwi bricht damit ab, KiCad schwenkt mit gedrückter rechter Taste. Ohmwerk trennt nach Bewegung (eigene Entscheidung, keine Quellenregel).

## Nicht belegt

Eagle/Fusion Electronics und Tinkercad Circuits (keine Primärdoku gefunden), Fritzing-Lernseiten (403), Doppelklick-Zoom und Leertaste zum Schwenken (nirgends belegt).

## Quellen

- Apple HIG: [Undo and redo](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo), [Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards), [Drag and drop](https://developer.apple.com/design/human-interface-guidelines/drag-and-drop), [Context menus](https://developer.apple.com/design/human-interface-guidelines/context-menus), [Pointing devices](https://developer.apple.com/design/human-interface-guidelines/pointing-devices)
- Apple: [Undo-Architektur in AppKit](https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/UndoArchitecture/Articles/AppKitUndo.html) (Archiv), [Trackpad-Gesten](https://support.apple.com/en-us/102482)
- [KiCad Eeschema 9.0](https://docs.kicad.org/9.0/en/eeschema/eeschema.html), [KiCad 9.0](https://docs.kicad.org/9.0/en/kicad/kicad.html)
- [Wokwi Diagram Editor](https://docs.wokwi.com/guides/diagram-editor)
- [Fritzing gets the bends (2011)](https://blog.fritzing.org/2011/08/18/fritzing-gets-the-bends)
- [Prakash, Knister: A framework for undoing actions in collaborative systems (1994)](https://web.eecs.umich.edu/~aprakash/papers/undo-tochi94.pdf)
- [Liveblocks: Undo/redo im Mehrbenutzerbetrieb](https://liveblocks.io/blog/how-to-build-undo-redo-in-a-multiplayer-environment), [Figma Widgets: Undo/redo](https://developers.figma.com/docs/widgets/undo-redo), [Figma-Forum zum Agenten](https://forum.figma.com/ask-the-community-7/does-figma-ai-agent-support-undo-55401)

Rohfassung der Recherche mit allen 15 Regeln: unten.

## Tabelle: Regel | Quelle | Empfehlung

| Nr | Regel | Quelle | Empfehlung für unsere Werkbank |
|---|---|---|---|
| 1 | Mac: Cmd-Z = Rückgängig, Shift-Cmd-Z = Wiederholen; Menüpunkte oben im Bearbeiten-Menü | https://developer.apple.com/design/human-interface-guidelines/undo-and-redo und https://developer.apple.com/design/human-interface-guidelines/keyboards | Genau so belegen. Bearbeiten-Menü mit beschrifteten Einträgen ("Rückgängig: Draht setzen"). |
| 2 | Cmd-Y steht in den Apple-HIG nicht. Wokwi nutzt Strg-Y (Mac: Cmd-Y), Tinkercad Strg-Y (Uni-Wiki) | https://docs.wokwi.com/guides/diagram-editor ; https://scil-wiki.su.edu/books/3d-modeling/page/tinkercad | Cmd-Y nur als stille Zusatzbelegung, Shift-Cmd-Z bleibt Hauptweg. (Entscheidung, keine Apple-Vorgabe.) |
| 3 | Viele Schritte zurück, ohne künstliche Grenze; Ergebnis sichtbar machen; Menütitel nennen die Aktion | https://developer.apple.com/design/human-interface-guidelines/undo-and-redo | Unbegrenzter Verlauf je Dokument; nach Undo die betroffene Stelle hervorheben/Kamera nicht verreißen. |
| 4 | Textfeld behält eigenes Rückgängig, solange es den Fokus hat; verlässt der Cursor das Feld, ist das Feld-Rückgängig weg. Sonst läuft Undo über die Responder-Kette zum Fenster-/Dokument-UndoManager | https://developer.apple.com/library/archive/documentation/Cocoa/Conceptual/UndoArchitecture/Articles/AppKitUndo.html (Archiv-Doku, alt) | Fokus im Textfeld: Cmd-Z gehört dem Feld. Sonst Dokument. Gilt auch im Web-View: nicht auf Textfeldern abfangen. |
| 5 | Standardkürzel nicht umdeuten | https://developer.apple.com/design/human-interface-guidelines/keyboards | Cmd-Z/Esc nur im Sinn der Norm verwenden. |
| 6 | Esc = "Cancel the current action or process"; Cmd-Punkt = Vorgang abbrechen | https://developer.apple.com/design/human-interface-guidelines/keyboards (Tabelle) | Esc bricht Ziehen/Leitung legen ab, ohne Undo-Eintrag. Cmd-Punkt als Zweitbelegung. |
| 7 | Ziehen: Rückgängig bevorzugen; Rückmeldung während des Ziehens, ungültiges Ziel sichtbar machen; Alternativen zum Ziehen anbieten | https://developer.apple.com/design/human-interface-guidelines/drag-and-drop (Esc zum Abbrechen steht dort nicht) | Ghost/Vorschau, rotes Ziel bei ungültigem Pin, Menübefehle als Alternative. |
| 8 | Wokwi: Klick auf Pin, Klick auf Ziel-Pin = Draht; Abbruch mit Rechtsklick oder Esc | https://docs.wokwi.com/guides/diagram-editor | Klick-Klick und Drücken-Ziehen-Loslassen beide erlauben; Esc und Rechtsklick brechen ab. |
| 9 | KiCad: Esc bricht immer aktives Werkzeug/Vorgang ab, zurück zum Auswahlwerkzeug; Esc bei Auswahl hebt Auswahl auf | https://docs.kicad.org/9.0/en/eeschema/eeschema.html | Gleiches zweistufiges Esc: erst Aktion, dann Auswahl. |
| 10 | KiCad: Draht startet auch per Klick auf freien Pin/Drahtende; Rechtsklick = Kontextmenü, Inhalt je nach Werkzeug; Doppelklick auf Objekt = Eigenschaften | https://docs.kicad.org/9.0/en/eeschema/eeschema.html | Rechtsklick ohne laufende Aktion = Kontextmenü (Apple: auch Ctrl-Klick, Zweifinger-Tipp). Doppelklick = Eigenschaften. |
| 11 | KiCad: Mittel- oder rechte Taste ziehen = schwenken; Mausrad = zoomen; Einstellung "Zoom zentriert auf Cursor"; Zoom-Tasten zoomen auf Fenstermitte | https://docs.kicad.org/9.0/en/eeschema/eeschema.html ; https://docs.kicad.org/9.0/en/kicad/kicad.html (Mouse and Touchpad) | Zoom auf Cursor als Standard (in 3D: auf Punkt unter dem Cursor). Rechte Taste ziehen = schwenken, kurzer Rechtsklick = Menü. |
| 12 | Mac-Trackpad: Zweifinger-Wischen = scrollen, Spreizen = zoomen, Doppeltipp zwei Finger = Smart Zoom, Zweifinger-Tipp = Zweitklick; systemweite Gesten nicht umdefinieren | https://support.apple.com/en-us/102482 ; https://developer.apple.com/design/human-interface-guidelines/pointing-devices | Zwei Finger = Schwenken, Pinch = Zoom, Zweifinger-Tipp = Kontextmenü. Doppelklick-Zoom: keine Primärquelle (siehe unten). |
| 13 | Fritzing Breadboard: Drahtende ziehen dehnt den Draht; Knickpunkt entsteht durch Drücken auf die Drahtmitte und Ziehen | https://blog.fritzing.org/2011/08/18/fritzing-gets-the-bends (2011, alt) | Drücken-Ziehen-Loslassen von Pin zu Pin mit Gummiband-Vorschau; Knick durch Ziehen aus der Drahtmitte. |
| 14 | Mehrbearbeiter: Eigene-Schritte-Undo ist die empfohlene Regel (Prakash/Knister 1994; Liveblocks); Google Realtime API: Undo nur lokale Änderungen; Figma-Widgets: eigener Undo-Stapel je Nutzer; Figma-Agent: Cmd-Z nur eigene manuelle Änderungen, Agent-Änderungen eigener Verlauf im Chat, kein selektives Zurücknehmen | https://web.eecs.umich.edu/~aprakash/papers/undo-tochi94.pdf ; https://liveblocks.io/blog/how-to-build-undo-redo-in-a-multiplayer-environment ; https://developers.figma.com/docs/widgets/undo-redo ; https://forum.figma.com/ask-the-community-7/does-figma-ai-agent-support-undo-55401 | Cmd-Z nimmt nur Schritte des Menschen zurück. Agent-Schritte: eigener Verlauf mit sichtbarer Liste "Agent-Schritte zurücknehmen" (auch Block). |
| 15 | Konflikt bei fremd gelöschtem Objekt: Figma und Google Slides tun "nichts" (laut Liveblocks) | https://liveblocks.io/blog/how-to-build-undo-redo-in-a-multiplayer-environment | Undo überspringt/meldet kurz "Bauteil wurde vom Agenten entfernt", kein stilles Neuanlegen. |

## Abweichungen und Lücken
- Redo: Apple nennt nur Shift-Cmd-Z; Wokwi und Tinkercad (Wiki) nennen Strg-Y. Cmd-Y steht nicht in den HIG.
- Abbruch: Wokwi bricht mit Rechtsklick oder Esc ab (englische Seite nennt nur Esc, deutsche Seite beide). KiCad: Esc; Rechtsklick öffnet Kontextmenü, Verhalten beim Drahtziehen steht im gelesenen Teil nicht. Apple nennt Esc, aber nicht Rechtsklick-Abbruch.
- Rechtsklick: KiCad schwenkt mit rechter Taste gedrückt (einstellbar), Wokwi bricht damit ab. Beides kollidiert mit Kontextmenü. Lösung nur Empfehlung: kurzer Klick ohne Bewegung = Abbruch/Menü, Ziehen = Schwenken.
- Klick-Klick vs Ziehen: Wokwi dokumentiert Klick-Klick; für KiCad nur "Klick auf freien Pin startet Draht", Fertigstellung (Doppelklick/Ende) im gelesenen Teil nicht belegt; Fritzing: Ziehen (Blog 2011). Keine Primärquelle für "beides erlaubt".
- Apple-Undo-Seite gehört nur auf Responder-Kette/Fokus laut Archiv-Doku (alt); die aktuelle HIG sagt zu Textfeldern nichts (gelesene Fassung).

## Nicht gefunden / nicht geprüft
- Autodesk Eagle/Fusion Electronics: keine Primärdoku gefunden.
- Tinkercad Circuits: keine Primärdoku zu Draht/Esc; nur Fremdseiten (Uni-Wiki).
- Doppelklick-Zoom und Leertaste-Schwenken: in keiner gelesenen Primärquelle belegt (KiCad: Leertaste setzt relative Koordinaten zurück). Zoom auf Cursor: nur KiCad-Einstellung belegt.
- KiCad-Abschnitte "Wire tool" Details und "Routing tracks": Seiten zu lang, Teil nicht gelesen.
- Fritzing: offizielle Seiten (fritzing.org Tutorials) lieferten 403; Aussagen zu Drag von Pin aus Suchauszug/Blog 2011, Forum.
- Google Docs: keine Hilfeseite gefunden, die "Undo nur eigene" festschreibt (nur Computerworld und Realtime-API-Hinweis; Blogtext nicht abrufbar). Selektives Undo praktisch kaum umgesetzt laut Literatur (Yu-Paper, nur über Suchzusammenfassung, nicht geprüft).
- Just Undo It (VR, arXiv 2403.11756): nur Abstract gelesen: Undo-Technik beeinflusst Leistung und soziale Verbindung.

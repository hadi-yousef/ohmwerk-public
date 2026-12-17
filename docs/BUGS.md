# Bekannte Fehler

Jeder gefundene Fehler kommt hierher – auch wenn er (noch) nicht behoben wird –, damit man ihn später gezielt beheben kann.
Je Eintrag: **Symptom**, **Ursache**, **Fix / Umgehung**, **Status** (offen · behoben in <commit>) und wie man ihn nachstellt.
Erledigtes kommt nach `docs/archiv/BUGS-ERLEDIGT.md`.

## Offen

### Agent-Chat: Rückfrage-Karte unten abgeschnitten, wenn die Aktionsleiste erscheint (17.12.2026)
- **Symptom:** In der Aufnahme „555-Blinker“ kam die erste Karte („Darf ich das ändern?“) im selben Moment wie die Aktionsleiste über der Fußleiste. Das Chatfenster wurde niedriger, die Knopfreihe „Immer in diesem Gespräch / Erlauben“ stand nur halb im Bild, bis man scrollt. Spätere Karten waren ganz zu sehen.
- **Ursache:** `public/agent-chat.js` merkt sich „unten“ (`amEnde`) nur beim Scrollen und hält den Verlauf nur beim Einfügen unten (`unten()`, `dazu()`). Wird der Verlauf niedriger, weil sich die Seite darunter ändert (Aktionsleiste, Teiler, Fenstergröße), scrollt nichts nach. Im Video zu sehen: Das Eingabefeld rückt beim Erscheinen der Leiste nach oben, die Karte bleibt stehen (Aufnahme vom 17.12.2026, 14:21). Die Vorlage der Engines hat dieselben Zeilen (`public/agent-chat.js`, Zeilen 144–146); dort im Fenster nicht nachgestellt.
- **Fix / Umgehung:** Im Chat einen `ResizeObserver` auf den Verlauf setzen: Stand er vor der Größenänderung unten, wieder ans Ende scrollen. Gehört in die Vorlage, weil der Agent-Chat ein gemeinsamer Teil ist; danach in Ohmwerk übernehmen. Umgehung: einmal nach unten scrollen.
- **Nachstellen:** Gespräch im Modus „Fragen“ mit einem ändernden Werkzeug als erstem Schritt beginnen, solange die Aktionsleiste noch nicht zu sehen ist.
- **Status:** offen.

### Aufdruck der axialen Dioden mit Lücken in den Zeichen (17.12.2026)
- **Symptom:** Im Probebild von oben fehlen in „FR107“ Teile der Ziffern 1 und 7 (auch bei FR207, 1N5399, 1N5408, 1N5822 sichtbar), in der .glb von Ohmwerk wie im Export für die Modellsammlung.
- **Ursache (Vermutung, nicht nachgemessen):** `_aufdruck()` in `modelle/blender/diode_axial.py` legt die Dreiecke der Schrift ungeteilt auf den Zylinder; lange Dreiecke liegen als Sehne unter dem Mantel. Die Modellsammlung kennt das von den Rundzellen und unterteilt die Schrift vor dem Aufwickeln (README der Modellsammlung, Batterien).
- **Fix / Umgehung:** Schrift vor dem Aufwickeln fein unterteilen, dann neu bauen (`modelle/blender/diode_axial.py`) und neu exportieren (`node werkzeuge/modellsammlung.mjs diode-axial`).
- **Nachstellen:** `ausgabe/modellsammlung/diode-axial/assets/diode-axial/vorschau/oben.png` nach `node werkzeuge/modellsammlung.mjs diode-axial`.
- **Status:** offen.

### Prüffälle des Rechenkerns scheitern mit „No such file or directory“ nach dem Update auf cargo 1.100 (16.12.2026)
- **Symptom:** `npm run check` rot: „Prüffälle des Rechenkerns … 4 passed; 26 failed“, jeder Fall mit `Os { code: 2, kind: NotFound }` beim Start von `ohmwerk-kern` (kern/tests/faelle.rs:202).
- **Ursache:** cargo 1.100 legt Testprogramme unter `target/debug/build/<paket>/<hash>/out/` ab statt unter `target/debug/deps/`. Lagen im Zielordner noch Bau-Reste der alten Ordnung, zeigte `CARGO_BIN_EXE_ohmwerk-kern` auf ein Programm, das es dort nicht gab. Ein frischer Ordner (Colab, neuer Rechner) ist nicht betroffen.
- **Fix / Umgehung:** einmal `cargo clean --manifest-path kern/Cargo.toml --profile dev` (nur Bau-Reste, baut neu); gemessen: danach 30 von 30 grün.
- **Nachstellen:** Zielordner mit Bau-Resten einer älteren cargo-Fassung, dann `cargo test --manifest-path kern/Cargo.toml`.
- **Status:** offen als Hinweis; in der Arbeitskopie am 16.12.2026 umgangen.

### Relaismodell der Content Engine: Klemmen K1 und K2 gegenüber dem Foto vertauscht, Eingangsleiste senkrecht (16.12.2026)
- **Symptom:** Im Modell `relais` (Fassung modul2) liegen die Knoten `ANKER_K1_*` links, wenn man von vorn auf die Drahtöffnungen schaut. Das Foto des Teils (Katalog `relaismodul-2k-srd05`, quellen) zeigt dort K2 (NO, COM, NC), rechts K1. Die vierpolige Leiste steht im Modell senkrecht, am Teil ist sie gewinkelt.
- **Ursache:** Das Skript der Content Engine legt Klemmen und Leisten „nach üblichen Modulen geschätzt, nicht am Teil gemessen“ (Beschreibung des Modells).
- **Fix / Umgehung:** Ohmwerk ordnet die Zuleitungen nach dem Foto zu (`bauteile/modelle.json`, `frei.anker`), nicht nach den Knotennamen. Das Modell selbst bleibt unverändert (kein Eingriff in die Content Engine); eine berichtigte Fassung käme mit dem nächsten Übernehmen.
- **Nachstellen:** `node -e` mit `werkzeuge/ohm/glb.mjs` `glbMasse(<assets>/Elektronik/relais/relais_modul2.glb).anker`: `ANKER_K1_NO` bei z = −13,6 mm, Blick von −x.
- **Status:** offen im Modell, in Ohmwerk umgangen.

### Wegsuche hängt von der Reihenfolge der Brücken ab (Befund B9 von Gemini Carbon, 16.12.2026)
- **Symptom:** Zwei Brücken durch einen engen Kanal (2,54 mm zwischen zwei LEDs): In der Reihenfolge L1, L2 nimmt L1 die Mitte des Kanals, L2 findet keinen Weg (`kein_weg`, 1 Kollision). In der Reihenfolge L2, L1 passen beide.
- **Ursache:** `public/ohm/wege.js` verlegt die Brücken nacheinander, jede um die älteren herum; ältere werden nie umgelegt (gewollt: Eine neue Brücke ändert die Wege der älteren nicht). Zwei Drähte brauchen 1,34 mm Achsabstand, zwei Rasterlinien liegen 1,27 mm auseinander: Eine Brücke in der Mitte sperrt beide Nachbarlinien.
- **Fix / Umgehung:** Umgehung: die Brücke, die keinen Weg findet, im Aufbau vor die andere stellen oder ein Ende umstecken (Vorschlag „Steckbrücken ausweichen“). Lösung wäre ein Umlegen nur für Brücken ohne Weg (Rip-up and Reroute, etwa nach McMurchie und Ebeling 1995, „PathFinder“), mit der Regel, dass ältere Brücken nur dann weichen.
- **Nachstellen:** Carbons Aufbau G10 (Bericht vom 16.12.2026): Kanal zwischen D1 in c30/c31 und D2 in f30/f31, L1 d26 → g35 und L2 e24 → e36 auf 2 mm Höhe.
- **Status:** offen.

### `node werkzeuge/kern.mjs bauen` scheitert auf einem frischen Rechner (16.12.2026)
- **Symptom:** Auf einer neuen Colab-Maschine: „error: no matching package named `serde` found … offline mode (via `--offline`)“. Danach fehlen Feldbuch-Leser und Rechenkern, drei Prüfungen werden rot.
- **Ursache:** `kern.mjs` baut mit `--locked --offline`. Ohne Cargo-Zwischenspeicher (`~/.cargo/registry`) findet cargo die Pakete aus `Cargo.lock` nicht.
- **Fix / Umgehung:** `app/colab-pruefung.py` holt die Pakete vorher mit `cargo fetch --locked`. Lösung für jeden Rechner: `kern.mjs bauen` ruft bei fehlendem Zwischenspeicher einmal `cargo fetch --locked` auf (einrichten mit einem Befehl, Regel „Nutzer-agnostisch bauen“).
- **Nachstellen:** frische Maschine mit Rust, `node werkzeuge/kern.mjs bauen`.
- **Status:** offen (Umgehung in der Prüfung auf Colab).

### Prüfung „Leistung: wenige Dreiecke und schneller Bau“ hat eine Frist ohne Bezug (16.12.2026)
- **Symptom:** `tests/steckbrett3d.test.mjs` verlangt den Bau eines Steckbretts unter 250 ms. Bei einer Rechnerlast von 42 bis 136 (vier Agenten prüften gleichzeitig) dauerte er 288 ms, die Pflichtprüfung war rot.
- **Ursache:** Die 250 ms sind nicht aus dem falschen Fall abgeleitet (Regel der Vorlage 0.5.0). Die Zahl der Dreiecke prüft der Test schon ohne Uhr.
- **Fix / Umgehung:** Lösung: die Uhr durch ein Maß ohne Uhr ersetzen (Dreiecke und Netze, wie schon da) oder die Frist aus einer Messung des falschen Falls ableiten.
- **Nachstellen:** Pflichtprüfung bei hoher Rechnerlast.
- **Status:** offen.

### `aufbau_bild` braucht ein Bild, das nur die offene Seite machen kann
- **Symptom:** Das Werkzeug nimmt ein PNG als data-URL. Ein Agent kann es nicht selbst erzeugen; nur die offene Werkbank (`w3.bild()`) oder `werkzeuge/bild.mjs` mit eigenem Probe-Server.
- **Nachstellen:** `aufbau_bild` ohne `bild` aufrufen → Fehler.
- **Status:** offen, Umgehung: Der Agent im Chat sieht die App mit jeder Nachricht als Bildschirmfoto; Agenten in T3 nehmen `node werkzeuge/bild.mjs`. Lösung wäre ein Werkzeug der Seite (`public/app-werkzeuge-eigen.js`), das die Bühne rendert und speichert.

### Kern rechnet Netze an einem IC-Ausgang ohne Hinweis, als wäre der Pin offen (15.12.2026)
- **Symptom:** Am NE555-Wechselblinker (Aufbau `zwei-leds`) zeigt die Werkbank beide LEDs mit 3,75 mA. In echt treibt Pin 3 hoch oder tief, und es leuchtet immer nur eine LED.
- **Ursache:** Das Modell `ic` rechnet nur den Ruhestrom zwischen `versorgung.plus` und `versorgung.minus` ([`kern/VERTRAG.md`](../kern/VERTRAG.md)), Pin 3 bleibt offen. Damit liegen D3, R5, R4 und D2 in Reihe an 9 V: (9 V − 1,9 V − 2,0 V) / 1360 Ω = 3,75 mA. Es fehlt ein Hinweis, dass Werte in einem Netz an einem nicht gerechneten IC-Pin nur unter dieser Annahme gelten.
- **Fix / Umgehung:** Umgehung: jede Phase von Hand rechnen (Pin 3 auf 9 V oder 0 V). Lösung: ein Hinweis je Netz an einem nicht gerechneten IC-Pin und ein Zustand für den Ausgang (`hoch`, `tief`) wie beim Taster, mit Prüffall in `kern/tests/faelle/`.
- **Nachstellen:** NE555 an 9 V, LED mit Widerstand von Pin 3 nach Masse und LED mit Widerstand von 9 V nach Pin 3, dann rechnen: Beide LEDs leiten mit 3,75 mA, keine Warnung.
- **Status:** offen.

### `arbeit_fertig` ohne `naechstes` lässt den alten nächsten Schritt stehen (15.12.2026)
- **Symptom:** Ein Auftrag wurde ohne `naechstes` abgehakt. Danach stand als „Als Nächstes“ des Projekts weiter „Auf Wunsch R5, R8, R14 und R17 auf 390 Ω setzen …“, also genau der erledigte Schritt (Antwort von `arbeit_fertig`: `alsNaechstes` mit dem alten Text).
- **Ursache:** Beim Abhaken entsteht eine Schluss-Notiz nur, wenn `naechstes` mitkommt. Ohne sie bleibt die letzte Notiz mit ihrem alten `naechstes` der Stand. Im neuen lokalen Arbeitsprotokoll (`werkzeuge/arbeit.mjs`, Commit 30a1ea7) ist es weiter so: In `arbeit()` legt `fertig` nur mit `auftrag.naechstes` eine Notiz an, und `kurz()` nimmt `e.notizen.at(-1)` als `stand`.
- **Fix / Umgehung:** Umgehung: `arbeit_fertig` immer mit `naechstes` aufrufen (notfalls „–“). Lösung: Beim Abhaken immer eine Schluss-Notiz „Fertig“ mit `naechstes: '–'` anlegen, wenn keins mitkommt.
- **Nachstellen:** `arbeit_neu` mit `naechstes: "A"`, dann `arbeit_fertig` ohne `naechstes`, dann `arbeit_lesen`: Der Stand nennt als nächsten Schritt weiter „A“.
- **Status:** offen (Entscheidung vom 16.12.2026: „nur eintragen“).

### Skripte für `werkzeuge/bild.mjs` laden Module nur mit voller Adresse (16.12.2026)
- **Symptom:** Ein Skript mit `await import('/app/bereiche/werkbank.js')` bricht ab: „Failed to resolve module specifier“.
- **Ursache:** `bild.mjs` lädt das Skript als Blob-Modul. Darin gilt kein Pfad ab der Wurzel der Seite.
- **Fix / Umgehung:** Umgehung: `import(location.origin + '/app/…')`, ebenso für three.js (`/three/build/three.module.js`). Lösung wäre, das Skript in `bild.mjs` unter einer eigenen Adresse des Probe-Servers zu laden.
- **Nachstellen:** `node werkzeuge/bild.mjs --pfad "/app/?bereich=werkbank" --aus /tmp/x --skript s.js` mit obigem Import.
- **Status:** offen (Umgehung genutzt für die Probebilder).

### Maßzeichnung des ESP32-S3-DevKitC-1 v1.1 in sich nicht einig (16.12.2026)
- **Symptom:** Die DXF von Espressif bemaßt die Leiterplatte mit 62,74 mm, ihre Kontur (Ebene BOARD_OUTLINE) ist 62,865 mm lang.
- **Ursache:** Die Maßlinie beginnt bei y = 0,127, die Kontur bei y = 0. Fehler der Zeichnung, nicht von Ohmwerk.
- **Fix / Umgehung:** Das eigene Modell folgt der Bemaßung (62,738 mm, Prüfung ±0,05 gegen 62,74). Die Stiftlöcher hängen davon nicht ab.
- **Status:** offen bei Espressif; in [`MODELLE.md`](MODELLE.md#eigene-modelle-von-ohmwerk-wunsch-nr-1676) unter „offen“.

Die behobenen Fehler an den LED-Beinen und beim Wechsel des Agentengesprächs stehen im [Archiv](archiv/BUGS-ERLEDIGT.md).

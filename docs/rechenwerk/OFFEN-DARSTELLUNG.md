# Offene Punkte zwischen Darstellung und Rechenwerk

Die Darstellung entstand gegen Prüfdaten, bevor der Kern 0.2 zusammengeführt war. Stand nach dem Zusammenführen (16.12.2026):

| Punkt | Stand |
|---|---|
| Weg `POST /api/app/ohm/simulieren` und Werkzeug `schaltung_simulieren` | erledigt mit Kern 0.2 (`werkzeuge/ohm/web.mjs`, `engine.json`); der Rückfall auf `/rechnen` bei 404 bleibt für alte Server |
| `ereignisse` (Schalter, Taster, Umschalter) und `signal` (Quellen) speichern | erledigt: `bauteilAendern` in `werkzeuge/ohmwerk.mjs` prüft beide mit denselben Regeln wie der Kern und speichert sie; Werkzeug `bauteil_aendern` kennt `?signal` und `?ereignisse`; Test in `tests/simulieren.test.mjs` |
| `netze` bei `dc`, `tran`, `ac` | Der Kern liefert Namen und Punkte in `netzliste` (Entscheidung in `kern/OFFEN.md`), die Verläufe in `netze`. `normalisiereErgebnis` liest `netzliste`; Test gegen die echte Kernausgabe in `tests/simulieren.test.mjs` |
| Spule im Katalog | offen: Es gibt noch keinen Katalogtyp `spule` mit Datenblatt. Der Kern rechnet Spulen (`modell: "spule"`), sobald ein Typ mit Fundstelle angelegt ist |
| OPV und Komparator | kommen über die Ersatzschaltungen der ICs (`kern/RECHENWERK.md` Abschnitt 12), nicht als eigene Katalogtypen |

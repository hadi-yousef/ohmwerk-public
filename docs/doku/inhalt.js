// Inhalt der Doku von Ohmwerk (Inhalt). Agenten ändern nur diese Datei sowie Titel und Stand
// in einblick.json. Jede Seite: titel, untertitel, knoten (Kästen), kanten (Pfeile), gruppen (Rahmen), html (freier Teil). Bühne 1054 × 630 (A4 quer).
// Belege: Code und Messungen im Repo (kern/tests, tests/ohmwerk-wege.test.mjs), Fundstellen der Werte in bauteile/katalog.json.
(function () {
  'use strict';
  window.DOK = { titel: 'Ohmwerk', fussIntern: 'Ohmwerk · Doku · intern' };
  window.SEITEN = [
    {
      titel: 'Auf einen Blick', untertitel: 'Das Feldbuch bündelt Projekte, Stücklisten und Messwerte. Mensch und Agent bearbeiten denselben Aufbau in 3D.',
      gruppen: [{ id: 'app', x: 262, y: 18, w: 336, h: 594, art: 'blau', titel: 'Ohmwerk (Mac-App, Engine nach Vorlage 0.6.3)', icon: 'mac' }],
      knoten: [
        { id: 'mensch', x: 24, y: 96, w: 206, h: 112, art: 'mensch', icon: 'mensch', titel: 'Mensch', text: 'Bauteile setzen, messen und Werte prüfen' },
        { id: 'agenten', x: 24, y: 420, w: 206, h: 112, art: 'lila', icon: 'agent', titel: 'Agenten', text: 'Die offene Werkbank mitbearbeiten. Schritte lokal protokollieren.' },
        { id: 'werkbank', x: 282, y: 60, w: 296, h: 132, art: 'blau', icon: 'engine', titel: 'Werkbank (⌘1)', text: 'LED-Beine biegen und Brücken ausweichen lassen. Schaltplan und Steckplan gemeinsam bearbeiten.' },
        { id: 'bauteile', x: 282, y: 212, w: 296, h: 104, art: 'gruen', icon: 'paket', titel: 'Bauteile (⌘3)', text: 'Eigene 3D-Modelle, Maße mit Herkunft und gekennzeichnete Ersatzkörper.' },
        { id: 'berichte', x: 282, y: 336, w: 296, h: 96, art: 'tuerkis', icon: 'tabelle', titel: 'Berichte (⌘5)', text: 'Messwerte und Rechnung vergleichen. Erfahrungen mit Beleg festhalten.' },
        { id: 'lager', x: 282, y: 452, w: 296, h: 96, art: 'grau', icon: 'ordner', titel: 'Lager (⌘2)', text: 'Aufbauten, Fassungen und Messwerte in den Programmdaten.' },
        { id: 'engine', x: 640, y: 60, w: 186, h: 132, art: 'orange', icon: 'server', titel: 'Engine (Node)', text: 'Fassungen, Werkzeuge und Daten im JSON-Format für den Rechenkern' },
        { id: 'kern', x: 852, y: 60, w: 180, h: 132, art: 'rot', icon: 'pruefung', titel: 'Rechenkern (Rust)', text: 'Netze, Knotenpotentiale, Halbleiter, Rechenweg, Messvergleich' },
        { id: 'datei', x: 640, y: 248, w: 186, h: 120, art: 'gelb', icon: 'ordner', titel: 'Aufbau als Datei', text: 'lager/<id>/aufbau.json, fassungen/, export/' },
        { id: 'katalog', x: 852, y: 248, w: 180, h: 120, art: 'tuerkis', icon: 'tabelle', titel: 'Katalog', text: 'bauteile/katalog.json: Werte aus Datenblättern mit Seite' },
        { id: 'inventar', x: 640, y: 430, w: 186, h: 112, art: 'grau', icon: 'verbund', titel: 'Inventar', text: 'Bestand je Bauteil, optional und nur lesend' },
        { id: 'bibliothek', x: 852, y: 430, w: 180, h: 112, art: 'grau', icon: 'wissen', titel: 'Bibliothek', text: 'Datenblätter, optional und nur lesend' },
      ],
      kanten: [
        { von: 'mensch', nach: 'werkbank', s: 'rl' }, { von: 'agenten', nach: 'werkbank', s: 'rl' },
        { von: 'werkbank', nach: 'engine', s: 'rl', text: 'HTTP' }, { von: 'engine', nach: 'kern', s: 'rl' },
        { von: 'engine', nach: 'datei', s: 'bt' }, { von: 'katalog', nach: 'kern', s: 'tb', stil: 'lesen' },
        { von: 'inventar', nach: 'datei', s: 'tb', stil: 'lesen' }, { von: 'bibliothek', nach: 'katalog', s: 'tb', stil: 'lesen' },
      ],
    },
    {
      titel: 'Wie Ohmwerk rechnet', untertitel: 'Vom Aufbau zu Spannungen, Strömen und Rechenweg. Gleichstrom, stationär; der Vertrag steht in kern/VERTRAG.md, 18 Prüffälle in kern/tests/faelle.',
      knoten: [
        { id: 'a', x: 20, y: 90, w: 180, h: 170, art: 'gelb', icon: 'ordner', nr: 1, titel: 'Aufbau', liste: ['Träger mit Löchern', 'Bauteile mit Werten und Pins', 'Leitungen mit Länge', 'Messungen'] },
        { id: 'n', x: 232, y: 90, w: 180, h: 170, art: 'blau', icon: 'netz', nr: 2, titel: 'Netze', liste: ['Streifen und Schienen', 'Pin im Loch = verbunden', 'Leitung: R = L / (γ · A), γ = 56'] },
        { id: 'g', x: 444, y: 90, w: 180, h: 170, art: 'orange', icon: 'tabelle', nr: 3, titel: 'Gleichungen', liste: ['Knotenpotentialverfahren', 'Halbleiter stückweise linear', 'Shockley, wenn I_S und n da sind'] },
        { id: 'l', x: 656, y: 90, w: 180, h: 170, art: 'gruen', icon: 'haken', nr: 4, titel: 'Lösung', liste: ['Potentiale der Netze', 'U, I, P je Bauteil', 'Auslastung gegen Grenzwerte'] },
        { id: 'w', x: 868, y: 30, w: 170, h: 130, art: 'tuerkis', icon: 'lupe', titel: 'Rechenweg', text: 'Zusammenfassen, Ohm, Knoten- und Maschenregel mit Zahlen' },
        { id: 'p', x: 868, y: 180, w: 170, h: 110, art: 'rot', icon: 'schild', titel: 'Prüfungen', text: 'Grenzwerte, Kurzschluss, Pin ohne Verbindung' },
        { id: 'm', x: 868, y: 310, w: 170, h: 120, art: 'lila', icon: 'pruefung', titel: 'Messvergleich', text: 'Abweichung; Grenze aus der Genauigkeit des Geräts' },
        { id: 'nichts', x: 20, y: 330, w: 404, h: 130, art: 'mensch', icon: 'frage', titel: 'Nichts erfinden', text: 'Jeder Wert hat eine Quelle (Datenblatt, Aufdruck, gemessen, Katalog, Annahme, Einstellung). Fehlt ein Pflichtwert, wird das Bauteil nicht gerechnet und die Prüfung sagt es.' },
        { id: 'beleg', x: 444, y: 330, w: 392, h: 130, art: 'grau', icon: 'uhr', titel: 'Belegt', text: 'Beispiel 9 V, 330 Ω, LED rot (U_F 1,9 V): 21,5 mA, 153 mW am Widerstand, wie von Hand. Brücke mit fünf Widerständen: 0,17 ms je Rechnung (gemessen, Feld dauer_ms).' },
      ],
      kanten: [
        { von: 'a', nach: 'n', s: 'rl' }, { von: 'n', nach: 'g', s: 'rl' }, { von: 'g', nach: 'l', s: 'rl' },
        { von: 'l', nach: 'w', s: 'rl', f2: 0.6 }, { von: 'l', nach: 'p', s: 'rl' }, { von: 'l', nach: 'm', s: 'rl', f1: 0.85 },
      ],
    },
    {
      // Rechenwerk: Vertrag kern/RECHENWERK.md, Entscheidungen und Messungen kern/OFFEN.md
      titel: 'Wie Ohmwerk simuliert', untertitel: 'Rechenwerk nach den Verfahren von SPICE: Arbeitspunkt, Gleichstrom-Durchlauf, Zeitbereich und Wechselstrom. Vertrag in kern/RECHENWERK.md, Prüffälle in kern/tests/sim.',
      knoten: [
        { id: 'a', x: 20, y: 80, w: 190, h: 190, art: 'gelb', icon: 'ordner', nr: 1, titel: 'Aufbau und Katalog', liste: ['Werte mit Fundstelle', 'SPICE-Werte aus Datenblättern', 'ICs als Ersatzschaltung', 'Signale und Schaltzeitpunkte'] },
        { id: 'm', x: 236, y: 80, w: 190, h: 190, art: 'blau', icon: 'netz', nr: 2, titel: 'Gleichungen (MNA)', liste: ['Knotenpotentiale und Zweigströme', 'LU mit Pivotsuche', 'Newton wie SPICE2', 'gmin- und Quellen-Stepping'] },
        { id: 'z', x: 452, y: 80, w: 190, h: 190, art: 'orange', icon: 'uhr', nr: 3, titel: 'Analysen', liste: ['Arbeitspunkt', 'Gleichstrom-Durchlauf', 'Zeitbereich: Euler, Trapez, Gear 2, Schritt nach dem Fehler', 'Wechselstrom (Bode)'] },
        { id: 'd', x: 668, y: 80, w: 190, h: 190, art: 'gruen', icon: 'haken', nr: 4, titel: 'Darstellung', liste: ['Strompunkte, Tempo logarithmisch', 'Potentialfarben (Paul Tol BuRd)', 'Oszilloskop mit Cursorn', 'Bode, Inspektor, Grenzen'] },
        { id: 'mod', x: 884, y: 30, w: 154, h: 160, art: 'tuerkis', icon: 'paket', titel: 'Modelle', text: 'Diode und LED (Shockley), Gummel-Poon, MOS Level 1, OPV, Komparator, Optokoppler, Gatter, Kippstufe, Zähler' },
        { id: 'ic', x: 884, y: 210, w: 154, h: 150, art: 'lila', icon: 'verbund', titel: 'ICs', text: 'Ersatzschaltung wie .SUBCKT aus dem Datenblatt: 13 IC-Typen, etwa LM358, NE555, ULN2003A' },
        { id: 'nichts', x: 20, y: 320, w: 406, h: 150, art: 'mensch', icon: 'frage', titel: 'Nicht tricksen', text: 'Jedes Teil sagt, womit es rechnet: Gleichung, Lehrbuch oder Ersatzschaltung. Was kein Modell hat (Module, Platzhalter), steht orange als „nicht simuliert“. Konvergiert eine Rechnung nicht, sagt das Ergebnis es mit Grund.' },
        { id: 'beleg', x: 452, y: 320, w: 406, h: 150, art: 'grau', icon: 'pruefung', titel: 'Belegt', text: 'Sollwerte rechnen die Prüffälle selbst aus der Formel. Rote LED im Beispiel „Zwei LEDs“: Strom auf 3,8 · 10⁻¹² genau wie die Shockley-Gleichung. Vergleich mit ngspice-47. Die IC-Reihe ic-01 bis ic-14 läuft als Prüfung.' },
      ],
      kanten: [
        { von: 'a', nach: 'm', s: 'rl' }, { von: 'm', nach: 'z', s: 'rl' }, { von: 'z', nach: 'd', s: 'rl' },
      ],
    },
    {
      titel: 'Bedienen und einrichten', untertitel: 'Ohmwerk speichert Änderungen sofort. Fassungen halten wichtige Zwischenstände fest.',
      html: `<div style="position:absolute;left:24px;top:20px;right:24px;display:grid;grid-template-columns:1fr 1fr;gap:18px;font-size:13px;line-height:1.45">
        <table style="border-collapse:collapse;width:100%"><tr><th style="text-align:left;padding:4px 6px">Werkbank</th><th style="text-align:left;padding:4px 6px">Bedienung</th></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Wählen</b></td><td style="text-align:left;padding:4px 6px">Teil oder Loch antippen. Doppelklick vergrößert den Ausschnitt, auf der Matte setzt er ihn zurück.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Stecken</b></td><td style="text-align:left;padding:4px 6px">Bauteil wählen und Loch für Pin 1 antippen. R dreht das Teil um 90°.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Leitung</b></td><td style="text-align:left;padding:4px 6px">Farbe wählen. Zwei Löcher oder Pins anklicken oder die Leitung zwischen ihnen ziehen.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Beine</b></td><td style="text-align:left;padding:4px 6px">LED auswählen und im Inspektor verschieben. Bei Kollisionen „Auflösen“ und „Beine biegen“ wählen. Die Löcher bleiben gleich.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Modelle</b></td><td style="text-align:left;padding:4px 6px">„Maße belegen …“ erfasst die Quelle für einen Ersatzkörper. „Halt und Biegung“ zeigt Werte und Lücken.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Messen</b></td><td style="text-align:left;padding:4px 6px">Rote und schwarze Spitze setzen. Den Wert mit „Als Messung eintragen“ festhalten.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Maß</b></td><td style="text-align:left;padding:4px 6px">Zwei Punkte für den Abstand in Millimetern wählen.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Werte</b></td><td style="text-align:left;padding:4px 6px">Wert und Quelle im Inspektor eintragen.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Abbrechen</b></td><td style="text-align:left;padding:4px 6px">Esc, ⌘. oder Rechtsklick. Zum Schwenken die rechte Taste halten und ziehen.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Verlauf</b></td><td style="text-align:left;padding:4px 6px">⌘Z nimmt einen eigenen Schritt zurück. ⇧⌘Z wiederholt ihn.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Simulation</b></td><td style="text-align:left;padding:4px 6px">Links „Simulation“ wählen, rechts Arbeitspunkt, Zeitbereich oder Wechselstrom. Schaltzeitpunkte an Tastern setzen. Cursor A und B im Oszilloskop ziehen.</td></tr>
        </table>
        <table style="border-collapse:collapse;width:100%"><tr><th style="text-align:left;padding:4px 6px">Bereich</th><th style="text-align:left;padding:4px 6px">Funktion</th></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Start</b></td><td style="text-align:left;padding:4px 6px">Ohmwerk-App öffnen oder <code>npm start</code>.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Einrichten</b></td><td style="text-align:left;padding:4px 6px">Im Projekt mit <code>node werkzeuge/kern.mjs bauen</code> beide Rechenkerne bauen. Inventar und Datenblätter sind optional.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Fassungen</b></td><td style="text-align:left;padding:4px 6px">Oben einen Stand mit Titel sichern oder eine frühere Fassung öffnen.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Feldbuch ⌘4</b></td><td style="text-align:left;padding:4px 6px">Projekt, Stand und nächsten Schritt zum Aufbau festhalten. Vorhandene TOML-Aufbaudateien lassen sich übernehmen.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Berichte ⌘5</b></td><td style="text-align:left;padding:4px 6px">Messungen, Abweichungen und Stückliste prüfen. Belegte Erfahrungen hier freigeben und bei Bedarf lokal exportieren.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Pläne</b></td><td style="text-align:left;padding:4px 6px">Schaltplan und Steckplan direkt ändern. Das Schaltplan-PDF entsteht auf Anforderung. Die Normprüfung ist unvollständig.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Export</b></td><td style="text-align:left;padding:4px 6px">„Bild und Stückliste“ erzeugt PNG, CSV und Markdown im Exportordner des Aufbaus.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Agenten</b></td><td style="text-align:left;padding:4px 6px">Änderungen erscheinen direkt in der Werkbank. Das Arbeitsprotokoll bleibt lokal. Die Gesprächsauswertung startet nur auf Wunsch.</td></tr>
          <tr><td style="text-align:left;padding:4px 6px"><b>Prüfen</b></td><td style="text-align:left;padding:4px 6px"><code>npm run check</code> prüft Rechenkerne, Werkzeuge und Bedienung.</td></tr>
        </table></div>`,
    },
  ];
})();

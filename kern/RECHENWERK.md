# Rechenwerk: Vertrag für die Simulation (Kern 0.2)

Stand: 16.12.2026. Auftrag: ein Rechenwerk für die Simulation elektrischer Kreise, mathematisch korrekt und ohne Tricks; es simuliert und zeigt alles richtig in Ohmwerk und stützt sich auf Recherche.

Dieser Vertrag ergänzt [VERTRAG.md](VERTRAG.md). Der Befehl `rechnen` (Gleichstrom stationär mit Rechenweg) bleibt unverändert. Neu ist der Befehl `simulieren`: Arbeitspunkt, Gleichstrom-Durchlauf, Zeitbereich und Wechselstrom-Kleinsignal nach den Verfahren, die SPICE seit Nagel (1975) verwendet. Grundlagen und Quellen: [`docs/rechenwerk/RECHERCHE-NUMERIK.md`](../docs/rechenwerk/RECHERCHE-NUMERIK.md).

## 1. Grundsätze

| Grundsatz | Was es heißt |
|---|---|
| Nicht tricksen | Jede Größe kommt aus den Gleichungen des genannten Modells. Keine Glättung, keine Kosmetik, kein stilles Begrenzen von Werten. Konvergiert eine Rechnung nicht, sagt das Ergebnis es (`zustand: "nicht_konvergiert"` mit Zeitpunkt und Grund) und liefert keine erfundenen Zahlen. |
| Modell sichtbar | Jedes Bauteil meldet seine `modellstufe` (`spice` oder `lehrbuch`) und den Grund. Fehlen die Parameter für `spice`, rechnet es mit `lehrbuch` und `grundlage` sagt, welche Werte fehlen. |
| Nichts erfinden | Kein Bauteilparameter ohne Quelle. Vorgabewerte von SPICE (etwa IS = 1e-14) gelten nicht als Werte eines echten Teils. Numerische Steuerwerte (Toleranzen, gmin) sind Einstellungen der Rechnung und stehen im Ergebnis. |
| Nur Standardbibliothek | Wie VERTRAG.md: keine Crates von außen. |
| Deterministisch | Gleiche Eingabe, gleiches Ergebnis (bitgleich auf derselben Maschine). |
| Deutsch | Texte im Ergebnis auf Deutsch, Zahlen als Text nach VERTRAG.md 5.4. |

## 2. Aufruf

```
ohmwerk-kern simulieren [--datei <pfad>]   {"aufbau": …, "analyse": …} von stdin → Ergebnis auf stdout
```

Rückgabewerte wie VERTRAG.md 2. Die Ausgabe ist eine Zeile JSON.

Eingabe:

```json
{ "aufbau": { …wie VERTRAG.md 3… }, "analyse": { "art": "tran", "t_stop": 0.01, "t_schritt": 1e-5 }, "optionen": { "reltol": 1e-3 } }
```

## 3. Analysen

| `art` | Felder | Bedeutung |
|---|---|---|
| `op` | – | Arbeitspunkt (Gleichstrom, Kondensatoren offen, Spulen leitend, Quellen mit ihrem Gleichwert bzw. Wert bei t = 0) |
| `dc` | `quelle` (Bauteil-Id), `von`, `bis`, `schritt` | Gleichstrom-Durchlauf: Wert der Quelle schrittweise, je Punkt ein Arbeitspunkt (Startwert ist die Lösung des vorigen Punkts) |
| `tran` | `t_stop`, `t_schritt` (Abstand der Ausgabepunkte), `t_max` (größte innere Schrittweite, Vorgabe `min(t_schritt, t_stop/50)`), `verfahren` (`trapez` Vorgabe, `gear2`, `euler`), `start` (`arbeitspunkt` Vorgabe oder `anfangswerte`) | Zeitbereich |
| `ac` | `quelle` (Bauteil-Id der Erregung), `f_start`, `f_stop`, `punkte_je_dekade` (Vorgabe 20) oder `verlauf: "linear"` mit `punkte` | Wechselstrom-Kleinsignal um den Arbeitspunkt |

`optionen` (alle mit Vorgabe wie SPICE, stehen im Ergebnis unter `optionen`): `reltol` 1e-3, `vntol` 1e-6 V, `abstol` 1e-12 A, `chgtol` 1e-14 C, `trtol` 7, `gmin` 1e-12 S, `itl1` 100 (Newton-Schritte Arbeitspunkt), `itl4` 10 (Newton-Schritte je Zeitschritt), `max_punkte` 20000 (Ausgabepunkte je Signal; mehr ist ein Fehler der Eingabe mit konkretem Vorschlag für `analyse.t_schritt`, kein stilles Ausdünnen).

## 4. Quellen mit Verlauf

Spannungs- und Stromquellen tragen im Bauteil ein Feld `signal` (Einstellungen des Nutzers, keine Bauteilwerte):

| `art` | Felder | Verlauf |
|---|---|---|
| `gleich` | – | Wert `U` bzw. `I` (Vorgabe, wenn `signal` fehlt) |
| `puls` | `u1`, `u2`, `td`, `tr`, `tf`, `pw`, `per` | wie SPICE PULSE |
| `sinus` | `u0`, `ua`, `f`, `td`, `theta`, `phase_grad` | wie SPICE SIN: u0 + ua · e^(−θ(t−td)) · sin(2π f (t−td) + φ) für t ≥ td |
| `stueckweise` | `punkte: [[t, u], …]` | wie SPICE PWL, linear zwischen den Punkten |
| `ac` | `betrag`, `phase_grad` | Erregung für die Analyse `ac` (zusätzlich zum Gleichwert) |

Jeder Knick eines Verlaufs ist ein Bruchpunkt: Die Rechnung trifft ihn genau und beginnt danach mit Euler-Schritt.

Schalter, Taster und Umschalter dürfen im Bauteil `ereignisse: [{ "t": 0.002, "zustand": "an" }, …]` tragen (Zustand ab Zeitpunkt t). Jeder Zeitpunkt ist ein Bruchpunkt.

## 5. Modelle

### 5.1 Linear

Wie VERTRAG.md 3.3 (Widerstand, Potentiometer, Lampe mit festem R, Sicherung, Quellen mit R_i, Schalter, Taster, Umschalter, Verbinder, IC-Ruhestrom). Neu im Zeitbereich und bei AC:

| `modell` | Werte | Gleichung |
|---|---|---|
| `kondensator`, `elko` | **`C`**, `ESR` (Reihenwiderstand), `R_leck` (Parallelwiderstand) | i = C · du/dt; im Arbeitspunkt offen |
| `spule` | **`L`**, `R_DC` | u = L · di/dt (+ R_DC · i); im Arbeitspunkt leitend; Strom ist Unbekannte (Zweigstrom) |

Fehlt C oder L, ist das Bauteil im Zeitbereich und bei AC `nicht_gerechnet` (Prüfung „fehler“), wie jeder fehlende Pflichtwert.

### 5.2 Halbleiter, Stufe `spice`

Gleichungen nach SPICE2 (Nagel 1975) bzw. ngspice-Handbuch; Parameter heißen wie dort. Die Stufe `spice` gilt, wenn alle fett gedruckten Parameter mit Quelle vorhanden sind. Nicht fette Parameter fehlen ⇒ ihr Effekt entfällt (RS = 0, keine Kapazität, kein Durchbruch, VAF = ∞); das steht in `grundlage`.

| `modell` | Parameter | Gleichungen (Kurzfassung, vollständig in der Recherche) |
|---|---|---|
| `diode`, `led`, `zenerdiode` | **`IS`**, **`N`**, `RS`, `CJO`, `VJ`, `M`, `FC`, `TT`, `BV`, `IBV` | I = IS · (e^(U/(N·U_T)) − 1), Durchbruch für U < −BV nach SPICE2; Sperrschicht- und Diffusionskapazität; RS als innerer Knoten |
| `npn`, `pnp` | **`IS`**, **`BF`**, `BR`, `NF`, `NR`, `VAF`, `VAR`, `IKF`, `IKR`, `ISE`, `NE`, `ISC`, `NC`, `RB`, `RE`, `RC`, `CJE`, `VJE`, `MJE`, `CJC`, `VJC`, `MJC`, `TF`, `TR` | Gummel-Poon wie SPICE2 (ohne Quasi-Sättigung, ohne Temperaturgang über TNOM hinaus) |
| `nmos`, `pmos` | **`VTO`**, **`KP`**, `LAMBDA`, `RD`, `RS`, `CGSO`, `CGDO`, `CBD`, `CBS` | Level 1 (Shichman-Hodges), W/L in KP enthalten |

U_T = k·T/q mit T = 300,15 K (27 °C, Vorgabe von SPICE; Einstellung `temperatur_c`). Konstanten nach CODATA 2018: k = 1,380649e-23 J/K, q = 1,602176634e-19 C.

### 5.3 Halbleiter, Stufe `lehrbuch`

Die stückweise linearen Modelle aus VERTRAG.md 3.3 (Diode mit U_F und r_d, Zener, Transistor mit β, U_BE, U_CE,sat, MOSFET als Schalter). Im Zeitbereich ändern sie ihren Zustand nur an einem Ereignis: Die Rechnung findet den Zeitpunkt, an dem eine Bedingung wechselt, durch Halbieren des Schritts auf `t_ereignis` (Vorgabe 1e-9 s oder 1e-6 · t_stop, das Kleinere) genau und rechnet von dort weiter. Bei AC gilt das Kleinsignalmodell des Zustands im Arbeitspunkt (leitend: r_d, sonst offen; Transistor aktiv: gesteuerte Stromquelle β · i_B).

### 5.4 ICs

| `modell` | Werte | Modell |
|---|---|---|
| `opv` (neu) | **`A_OL`**, **`GBW`**, `R_ein`, `R_aus`, `SR`, `U_aus_min`, `U_aus_max` (Abstand zu den Versorgungen), `I_ruhe` | Eingang R_ein, Spannungsquelle A_OL · u_d hinter einem Pol bei f_p = GBW / A_OL, Ausgang über R_aus; Ausgangshub durch Dioden-Klemmung an die Versorgung minus Abstand; SR als Begrenzung von du/dt der inneren Stufe. Pins `+`, `-`, `aus`, `V+`, `V-` |
| `komparator` (neu) | **`A_OL`**, `U_CE_sat`, `I_aus_max` | offener Kollektor wie LM393 |
| `optokoppler` (neu) | **`IS`**, **`N`**, **`CTR`**, `RS`, `CJO`, `VJ`, `M`, `FC`, `TT`, `U_CE_sat`, `VAF`, `C_ce` | galvanisch getrennte IR-Sendediode (Shockley zwischen `A` und `K`) und Fototransistor (gesteuerte Stromquelle `I_C = CTR · I_F · tanh(U_CE / U_k)` mit `U_k = U_CE_sat / atanh(0,2)` zwischen `C` und `E`); `{A, K}` und `{C, E}` bleiben getrennte Stromkreise. Pins `A`, `K`, `C`, `E` |

Ein IC im Katalog rechnet über seine Ersatzschaltung (Abschnitt 12) mit diesen Modellen, wenn der Katalog die Werte mit Quelle hat; sonst bleibt es beim Ruhestrom nach VERTRAG.md und steht in `nicht_simuliert` (12.5).

## 6. Lösen

1. Netze und Stromkreise wie VERTRAG.md 4.1–4.2 (Code aus `netz.rs` wiederverwenden).
2. **MNA**: Unbekannte sind Knotenpotentiale, Zweigströme der Spannungsquellen, Spulen, idealen Verbindungen und Hilfsknoten (RS, RB, RE, RC, RD, ESR). Jedes Bauteil liefert seine Stempel (Leitwerte, Ströme, Zweige) über eine gemeinsame Schnittstelle; Zeitbereich und AC benutzen dieselben Stempel.
3. **Lineare Gleichungen**: LU-Zerlegung mit Spaltenpivotsuche in `f64`, komplex für AC. Bleibt die Matrix gleich (lineare Schaltung, gleiche Schrittweite), wird die Zerlegung wiederverwendet. Grenze 4096 Unbekannte wie bisher.
4. **Newton-Raphson**: Konvergenz, wenn für jede Unbekannte |x_k − x_{k−1}| ≤ reltol · max(|x_k|, |x_{k−1}|) + vntol (Spannungen) bzw. + abstol (Ströme) und jedes nichtlineare Bauteil seinen Strom ebenso erfüllt (SPICE2). Spannungsbegrenzung an pn-Übergängen (pnjlim) und MOS (fetlim). Scheitert der Arbeitspunkt nach `itl1` Schritten: gmin-Stepping (10 Stufen von 1e-3 S herab), dann Source-Stepping (Quellen von 0 auf 100 %). Was davon nötig war, steht in `konvergenz`.
5. **Zeitbereich**: Begleitmodelle für C und L; erster Schritt und jeder Schritt nach einem Bruchpunkt mit Euler rückwärts, danach `verfahren`. Schrittweite nach dem lokalen Abbruchfehler (LTE) aus dividierten Differenzen mit `trtol`, `reltol`, `abstol`, `chgtol` wie SPICE2; Schritt verwerfen und verkleinern, wenn LTE zu groß oder Newton nach `itl4` Schritten nicht konvergiert; kleinste Schrittweite 1e-18 · t_stop, darunter `nicht_konvergiert`. Ausgabe an den Punkten k · t_schritt durch Interpolation mit dem Polynom des Verfahrens (Trapez: linear in den Zuständen); die tatsächlichen Schritte stehen in `schritte`.
6. **AC**: Linearisierung aller nichtlinearen Bauteile im Arbeitspunkt (Leitwerte und Kapazitäten), komplexe MNA je Frequenz, Erregung aus `signal.art = "ac"` der genannten Quelle (alle anderen Quellen auf 0).

## 7. Ausgabe

Gemeinsam: `ok`, `kern` ("0.2.0"), `analyse` (Eingabe), `optionen` (wirksame Werte), `zustand` (`geloest`, `nicht_konvergiert`, `fehler`, `keine_quelle`), `netze` (Kennungen, Namen und Punkte wie VERTRAG.md 5), `bauteile[]` mit `id`, `modell`, `modellstufe`, `grund_modellstufe`, `pruefungen`, `grundlage`, `konvergenz` (`newton_schritte`, `gmin_stepping`, `source_stepping`), `dauer_ms`.

| Analyse | Zusätzliche Felder |
|---|---|
| `op` | `netze[].spannung`, `bauteile[].groessen` und `auslastung` wie VERTRAG.md 5; bei Halbleitern zusätzlich Kleinsignalwerte (`g_m`, `r_d`, Kapazitäten) |
| `dc` | `werte: [..]` (Werte der Quelle) und je Netz und Bauteilgröße eine Reihe gleicher Länge |
| `tran` | `zeit: [..]`, `netze: { "N1": [..], … }` (Potentiale), `stroeme: { "R1": [..], "B1": [..], … }` (Strom je Zweipol in seiner Zählrichtung, bei Drei- und Vierpolen je Pin als `"T1.C"`), `leistung: { "R1": [..] }`, `extreme` je Reihe (`min`, `max`, `t_min`, `t_max`, aus allen inneren Schritten, nicht nur den Ausgabepunkten), `schritte` (`angenommen`, `verworfen`, `kleinste`, `groesste`), `pruefungen` mit Zeitpunkt (etwa „R1: P = 410 mW > P_max = 250 mW bei t = 2,1 ms“) |
| `ac` | `frequenz: [..]`, `netze: { "N1": { "betrag": [..], "phase_grad": [..] } }`, `stroeme` ebenso, Bezug ist die Erregung (Betrag 1 = Erregung 1 V bzw. 1 A, wenn `betrag` fehlt) |

Zahlen sind `f64` als JSON-Zahl; `null` nur für nicht bestimmbare Werte mit Grund.

## 8. Genauigkeit und Prüffälle (Pflicht in `kern/tests/sim/`)

Jeder Fall ist eine Datei `kern/tests/sim/<name>.json` mit Aufbau, Analyse und erwarteten Werten **aus geschlossener Rechnung** (Formel steht im Fall). Die erwarteten Zahlen rechnet der Test selbst aus der Formel, nicht abgeschrieben.

| Fall | Erwartet |
|---|---|
| Alle linearen Fälle aus VERTRAG.md 6 als `op` | dieselben Spannungen und Ströme wie `rechnen`, relative Abweichung ≤ 1e-9 |
| Diode Shockley am Widerstand (5 V, 1 kΩ, IS = 1e-14 A, N = 1, Werte mit Quelle „annahme“) | U_D ist die Nullstelle von (5 − U)/1000 − IS(e^(U/U_T) − 1), vom Test per Bisektion auf 1e-15 V bestimmt; Abweichung ≤ vntol + reltol · U |
| RC laden (Puls 0 → 5 V, tr = 1 ns, R = 1 kΩ, C = 1 µF) | u_C(t) = 5 V · (1 − e^(−t/τ)) bei t = τ, 2τ, 5τ: relative Abweichung ≤ 1e-3 mit Vorgaben, ≤ 1e-5 mit reltol = 1e-6 |
| RL einschalten | i(t) = U/R · (1 − e^(−t·R/L)), Toleranzen wie RC |
| LC ungedämpft (C auf 1 V vorgeladen, `start: "anfangswerte"`) | Frequenz 1/(2π√(LC)) aus Nulldurchgängen ± 0,1 %; Trapez: Amplitude nach 10 Perioden ≥ 99 %; Euler: Amplitude sinkt (Dämpfung des Verfahrens, als Hinweis im Ergebnis) |
| RLC gedämpft (Sprung) | analytische Sprungantwort (schwingend, aperiodischer Grenzfall, kriechend), Abweichung ≤ 1e-3 relativ zum Endwert |
| Tiefpass RC als `ac` | Betrag bei f_g = 1/(2πRC): −3,0103 dB ± 0,01 dB, Phase −45° ± 0,1°; bei 100 · f_g: Steigung −20 dB/Dekade ± 0,05 dB |
| Schwingkreis RLC als `ac` | Maximum bei f_0 ± 0,5 %, Güte aus der 3-dB-Bandbreite ± 1 % |
| Einweggleichrichter mit Glättung (Sinus 10 V, 50 Hz, Diode `spice`, 1000 µF, 1 kΩ) | Energie- und Ladungsbilanz je Periode im eingeschwungenen Zustand: Ladung in C rein = raus ± 0,5 %; Vergleich mit ngspice, wenn vorhanden (Abschnitt 9) |
| Lehrbuch-Diode im Zeitbereich (Sinus 5 V an Diode U_F = 0,7 V, r_d = 0, 1 kΩ) | Strom 0 für u < 0,7 V, sonst (u − 0,7 V)/1 kΩ; Umschaltzeitpunkte auf t_ereignis genau |
| Invertierender OPV (A_OL = 1e5, R1 = 1 kΩ, R2 = 10 kΩ) | Verstärkung −10/(1 + 11/A_OL) ± 1e-9 relativ (op) |
| Nicht-Konvergenz | absichtlich widersprüchliche Schaltung (ideale Spannungsquellen parallel mit verschiedenen Werten): `zustand: "fehler"` mit Grund, kein Absturz |

Zusätzlich Prüfungen der Bausteine: LU gegen bekannte Lösungen (auch schlecht konditioniert), komplexe LU, Bruchpunkte von PULSE/SIN/PWL, Interpolation an Ausgabepunkten.

## 9. Referenz ngspice

Ist `ngspice` auf dem Rechner (`OHMWERK_NGSPICE` oder Suchpfad), vergleicht `kern/tests/sim_ngspice.rs` ausgewählte nichtlineare Fälle (Gleichrichter, Transistorverstärker, OPV-Schaltung) mit ngspice auf relative Abweichung ≤ 1e-3 bzw. 1 mV. Ohne ngspice wird der Vergleich übersprungen und das steht im Testprotokoll. ngspice wird nicht mitgeliefert und nie zur Laufzeit von Ohmwerk benutzt.

## 10. Leistung

Gemessen auf dem Entwicklungsrechner, festgehalten in `kern/OFFEN.md`: Zeitbereich einer Schaltung mit 50 Unbekannten über 10 000 Ausgabepunkte; Arbeitspunkt mit 4 Transistoren. Zielwerte stehen erst nach der ersten Messung fest (keine geschätzten Zahlen).

## 11. Code

```
kern/src/sim/mod.rs        Befehl simulieren, Eingabe, Ausgabe
kern/src/sim/mna.rs        Unbekannte, Stempel-Schnittstelle, Aufbau der Matrix
kern/src/sim/lu.rs         LU reell und komplex, Wiederverwendung
kern/src/sim/newton.rs     Newton, Begrenzung, gmin- und Source-Stepping
kern/src/sim/zeit.rs       Zeitbereich: Verfahren, LTE, Schrittweite, Bruchpunkte, Ereignisse, Interpolation
kern/src/sim/ac.rs         Kleinsignal
kern/src/sim/quellen.rs    Verläufe gleich, puls, sinus, stueckweise, ac
kern/src/sim/geraete/      je Bauteilfamilie ein Modul (linear, diode, bjt, mos, opv, logik, kippstufe, zaehler, lehrbuch)
kern/tests/sim/*.json      Prüffälle
kern/tests/sim.rs          läuft alle Fälle
```

Die Engine ruft `simulieren` über `werkzeuge/kern.mjs` (`kernSimulieren(aufbau, analyse, optionen)`), den Weg `POST /api/app/ohm/simulieren` und das Werkzeug `schaltung_simulieren` (Eintrag in `engine.json` → `aktionen.eigene`). Die Werte der Bauteile kommen wie bei `rechnen` aus dem Katalog und dem Aufbau (`werkzeuge/ohmwerk.mjs`). Agenten bekommen über den Weg höchstens 100 Punkte je Reihe (Eingabe `punkte`, gleichmäßig über die Achse verteilt, Vermerk `gekuerzt`); `extreme`, `ereignisse` und `pruefungen` bleiben vollständig, `antwort: "voll"` liefert alle Punkte bis zur Grenze des Agenten-Dienstes von 1 MiB (`reihenKuerzen()` in `werkzeuge/ohmwerk.mjs`).

## 12. Ersatzschaltungen für ICs und Module (M7, Kern 0.3)

Anlass (16.12.2026): Die IC-Reihe im Lager (`ic-01` bis `ic-14`: CD4011UB, CD4018B, SN7410, NE555, LM358, LM324, LM386, LM393, NE5532, PC817, µA741, ULN2003A, ULN2803A) rechnete falsch. ICs zählten nur als Ruhestrom, ältere Aufbauten führten sie als ideale Verbinder, und das Ergebnis meldete trotzdem `geloest`. Ab Kern 0.3 rechnet jedes IC über eine Ersatzschaltung aus Datenblattangaben, wie `.SUBCKT` in SPICE.

### 12.1 Katalogfeld `ersatz`

```json
"ersatz": {
  "fundstelle": "Texas Instruments, LMx58 (SLOS068AB), Abschnitt 4 Pin Configuration and Functions, S. 3",
  "elemente": [
    { "id": "A", "modell": "opv", "pins": { "+": "@3", "-": "@2", "aus": "@1", "V+": "@8", "V-": "@4" }, "werte": "ic", "teilen": ["I_ruhe"] },
    { "id": "B", "modell": "opv", "pins": { "+": "@5", "-": "@6", "aus": "@7", "V+": "@8", "V-": "@4" }, "werte": "ic", "teilen": ["I_ruhe"] }
  ]
}
```

- `@<pin>` ist ein Pin des ICs (Name wie in `pins` des Katalogs), `#<name>` ein innerer Knoten, den es nur in dieser Ersatzschaltung gibt.
- `werte: "ic"` übernimmt die Werte des ICs (Katalog, darüber Aufbau). `teilen` nennt Werte, die das Datenblatt für das ganze IC angibt; sie werden gleich auf alle Elemente mit diesem Eintrag aufgeteilt (Ruhestrom zweier Verstärker). Ein Objekt statt `"ic"` gibt eigene Werte, jeder mit `wert`, `quelle` und `fundstelle` wie im Katalog (etwa die inneren Widerstände aus dem Innenschaltbild des Datenblatts).
- Erlaubt sind die Modelle aus Abschnitt 5 und die Bausteine aus 12.3. Keine Verschachtelung.
- Fehlt ein Pflichtwert eines Elements, rechnet das IC nicht (`modellstufe: "nicht_gerechnet"` mit Grund); nichts wird ergänzt oder geraten.

### 12.2 Weitergabe und Vorrang

`aufbauVollstaendig` in `werkzeuge/ohmwerk.mjs` übernimmt `ersatz` aus dem Katalog wie `versorgung`. Hat ein Bauteil eine Ersatzschaltung, rechnet der Kern sie, egal welches `modell` im Aufbau steht (ältere Aufbauten führen manche ICs als `verbinder`). Eigene Typen der Bibliothek (`bibliothek/typen.json`) dürfen `ersatz` haben, mit denselben Regeln.

### 12.3 Bausteine für Logik und Zeitgeber

Für Gatter, Kippstufen und Zähler gibt es eigene Bausteine (Modelle `logik`, `kippstufe`, `zaehler` oder nach Recherche passender). Bedingungen:

- Statisch eine glatte (mindestens C¹) Übertragungskennlinie zwischen den Datenblattgrenzen (`U_IL`, `U_IH` oder Schwelle), Ausgangsstufe mit `U_OH`/`U_OL` bei `I_OH`/`I_OL` aus dem Datenblatt, Eingangsströme wie im Datenblatt (TTL-Eingänge liefern Strom, CMOS-Eingänge fast keinen), Ruhestrom.
- Zustände (Kippstufe, Zähler) ändern sich nur an Ereignissen: Die Rechnung findet die Schwellen- oder Flankenüberschreitung wie in 5.3 auf `t_ereignis` genau. Ausgänge wechseln mit `t_r`, `t_f` und Verzögerung aus dem Datenblatt.
- Arbeitspunkt (`op`) und Zeitbereich (`tran` mit `start: "arbeitspunkt"`): Gibt es keinen stabilen Gleichstromzustand (astabile Schaltung, etwa NE555 als Taktgeber), meldet `op` ehrlich `zustand: "nicht_konvergiert"` als Prüfung mit Grund und dem Hinweis auf den Zeitbereich; der Kern erfindet keinen Gleichgewichtszustand. Im Zeitbereich (`tran`) mit `start: "arbeitspunkt"` (Vorgabe der Oberfläche) scheitert die Rechnung bei erkannter astabiler Schaltung nicht, sondern meldet denselben Sachverhalt ehrlich als `hinweis` und startet ab dokumentiertem Einschaltzustand: Kondensatoren, deren Ladeweg zu einer Spannungsquelle nur aus idealen Verbindungen, Leitungen und Spannungsquellen ohne bekannten Innenwiderstand (`R_i` offen/0) besteht und die keinen expliziten Anfangswert (`U_0`/`anfangswerte`) tragen, bleiben bei `t = 0` offen (`I_C(0) = 0 A`) und starten auf ihrer konsistenten Gleichspannung (da eine Einschaltspitze ohne bekanntes `R_i` nicht bestimmbar ist); die betroffenen Kondensatoren samt Startspannung stehen im `hinweis`. Alle anderen Kondensatoren starten wie bisher bei `0 V` (bzw. `U_0`), Spulen bei `0 A` (bzw. `I_0`) und Kippstufen/Zähler ab `anfangszustand` mit unmittelbarer Auswertung der Schwellen bei `t = 0`. Hat die Spannungsquelle einen bekannten Innenwiderstand (`R_i > 0`), ist die Einschaltspitze `U / (R_i + R_Leitung)` bestimmbar und wird unverändert gerechnet. Anfangszustand von Kippstufen nach Datenblatt, sonst als Einstellung `anfangszustand` sichtbar im Ergebnis.
- Die genaue Form (Pins, Werte, Gleichungen) steht in der folgenden Tabelle (fett = Pflichtwerte, alle Ströme in den Pin hinein mit exakter Kirchhoff-Bilanz Σ I_pin = 0):

| `modell` | Pins | Werte | Gleichungen |
|---|---|---|---|
| `logik` | `Y`, `VDD`, `VSS`, `A1`..`An` (oder `A` bei `not`, `n ≤ 16`) | **`funktion`** (`nand`/`nor`/`and`/`or`/`not`/`xor`), **`U_DD_ref`**, **`U_OH`**, **`I_OH`**, **`U_OL`**, **`I_OL`**, **`U_IL`/`U_IH`** oder **`U_IL_rel`/`U_IH_rel`**, optional `R_OH`, `U_OH_abstand`, `R_OL`, `U_OL_abstand`, `steilheit` (Vorgabe `3,5`), `I_IL`, `I_IH`, `I_IN`, `U_IN_ref`, `I_ruhe`, `C_ein`, `t_pd`, `t_pLH`, `t_pHL`, `t_r`, `t_f` | Je Eingang `ξ_j = ½·(1 + tanh(k·(u_j − u_m)/Δu))` mit `u_m = ½(U_IL + U_IH)`, `Δu = ½(U_IH − U_IL)` (bei `*_rel` proportional zu `V_DD`); `y_stat` aus der glatten Booleschen Polynomform (`AND: ∏ξ_j`, `NAND: 1−∏ξ_j`, `OR: 1−∏(1−ξ_j)`, `NOR: ∏(1−ξ_j)`, `NOT: 1−ξ_1`, `XOR: ½(1−∏(1−2ξ_j))`). Im Zeitbereich innerer 1.-Ordnung-Pol `C_y·dv_y/dt = g_y·(y_soll(t−t_d) − v_y)` mit `τ = t_r/ln 9` (oder `t_p/ln 2`), Totzeit `t_d = max(0, t_p − τ·ln 2)`. Push-Pull-Ausgangsstufe `g_eff(y) = y/R_OH + (1−y)/R_OL`, `i_h = y·g_eff·(V_DD − U_drop,H − u_Y)` (`VDD → Y`), `i_l = (1−y)·g_eff·(u_Y − U_drop,L)` (`Y → VSS`) — Leerlaufspannung exakt linear `U_OL + y·(U_OH − U_OL)`, Lastwiderstand an Endpunkten exakt `R_OH`/`R_OL`. Eingänge: CMOS-Leckleitwert `g_ein = I_IN/U_IN_ref` + `C_ein` nach `VSS`; TTL-Eingangsströme `i_em = |I_IL|·(1−s)` (`VDD → A_j`), `i_ih = I_IH·s` (`A_j → VSS`) mit `s = ½(1 + tanh((u_j − u_m)/0,05 V))`. Ruhestrom `I_ruhe·h_vers(V_DD)` (`VDD → VSS`, C¹-Hermite-Aktivierung `h_vers` auf `[0, 2 V]` für Source-Stepping). |
| `kippstufe` | `Q`, `Qn`*, `DISCH`*, `S+`, `S-`*, `R+`, `R-`*, `RST`*, `VDD`, `VSS` (* = optional) | **`U_DD_ref`**, **`U_OH`**, **`I_OH`**, **`U_OL`**, **`I_OL`**, optional `R_OH`, `U_OH_abstand`, `R_OL`, `U_OL_abstand`, `R_DISCH` bzw. `U_DISCH_on`+`I_DISCH_on`, `I_DISCH_off`, `U_DISCH_off_ref`, `U_RST` (Vorgabe `0,5·V_DD`; NE555 `0,7 V`), `I_THRES` (in `R+`), `I_TRIG` (aus `S-`), `I_RST_low`/`I_RST_high`, `I_IN`, `U_IN_ref`, `C_ein`, `I_ruhe`, `I_ruhe_high`, `t_pd`, `t_pLH`, `t_pHL`, `t_r`, `t_f`, `flanke_bezug` (`10_90` Vorgabe oder `20_80` für NE555), `anfangszustand` (`low` Vorgabe oder `high`) | Diskreter Zustand `q ∈ {low, high}` ändert sich nur an Ereignissen (Bisektion auf `t_ereignis`): Priorität `RST < U_RST ⇒ low`, sonst `u(S+) > u(S−) ⇒ high` (ohne `S−`: `u(S+) > 0,5·V_DD`), sonst `u(R+) > u(R−) ⇒ low`, sonst Halten. Nach Ereignis bei `t_ev` gleitet `y_q(t)` per C¹-Hermite-Rampe `3s² − 2s³` über `[t_start, t_ende]` (`t_flanke = t_r / 0,6084` bei 10–90 % bzw. `t_r / 0,4257` bei 20–80 %, 50-%-Punkt bei `t_ev + t_pd`). Ausgänge `Q` (`y_q`) und `Qn` (`1−y_q`) mit obiger Push-Pull-Stufe; `DISCH` als Open-Collector-Leitwert `g_DISCH = (1−y_q)/R_DISCH + y_q·g_off` nach `VSS`; Ruhestrom `(y_q·I_ruhe_high + (1−y_q)·I_ruhe)·h_vers(V_DD)`. Zyklus in den `op`-Zustandsrunden meldet ehrlich astabil mit Hinweis auf `tran`. |
| `zaehler` | `Q1n`..`Q5n`*, `DATA`, `CLK`, `RST`*, `PE`*, `JAM1`..`JAM5`*, `VDD`, `VSS` (* = optional) | **`U_DD_ref`**, **`U_OH`**, **`I_OH`**, **`U_OL`**, **`I_OL`**, **`U_T_minus_rel`/`U_T_plus_rel`** (oder `U_IL_rel`/`U_IH_rel` bzw. absolut), optional `R_OH`, `U_OH_abstand`, `R_OL`, `U_OL_abstand`, `I_IN`, `U_IN_ref`, `I_ruhe`, `C_ein`, `t_pd`, `t_pLH`, `t_pHL`, `t_p_rst`, `t_r`, `t_f`, `anfangszustand` (5 Bit `q1..q5`, Vorgabe `00000`) | 5-stufiger voreinstellbarer Johnson-Zähler nach TI CD4018B (SCHS028C Fig. 1) mit invertierten Ausgängen `Q̄_k = ¬q_k`: Schmitt-Trigger am Takt `CLK` (`U_T−` / `U_T+`), Ereignisbisektion auf `t_ereignis`. Priorität: `RST > u_m ⇒ q = 00000` (asynchron, `t_p_rst`); sonst `PE > u_m ⇒ q_k = (JAM_k > u_m)` (asynchron, `t_p_rst`); sonst bei steigender `CLK`-Flanke (`¬clk_alt ∧ u_CLK ≥ U_T+`): `q' = (DATA > u_m, q_1, q_2 ∧ (q_1 ∨ q_3), q_3, q_4)` (Anti-Lock-Verknüpfung für alle Teiler ÷2..÷10 aus äußerer Rückkopplung). Ausgänge `Q1n..Q5n` mit je eigener Hermite-Flanke (`t_pLH`/`t_pHL`, `t_r`/`t_f` 10–90 %) und Push-Pull-Ausgangsstufe; Eingänge mit `g_ein` und `C_ein` nach `VSS`. |

### 12.4 Ausgabe

- Das IC steht einmal in `bauteile` mit seiner `id`, `modell` aus dem Katalog, `modellstufe: "ersatzschaltung"`, `grund_modellstufe` (Fundstelle der Ersatzschaltung), `pins` (Netz je Pin), `groessen` mit `I_<pin>` (Strom in den Pin hinein) und `P` (aufgenommene Leistung Σ U_pin · I_pin), dazu `elemente[]` mit den Ergebnissen der Elemente (`id` wie `U1/A`, `modell`, `modellstufe`, `grund_modellstufe`, `zustand`, `groessen`, `kleinsignal`).
- `tran`, `dc`, `ac`: Strom je Pin als `"U1.3"` wie bei Drei- und Vierpolen, Leistung als `"U1"`, Reihen der Elemente unter ihrer Kennung (`"U1/A.U_aus"`). `extreme` auch für die Pins.
- Kirchhoff am IC: Σ I_pin = 0 bis auf die Toleranzen der Rechnung.

### 12.5 Nicht simulierte Teile

Ein Teil ohne Rechenmodell (IC ohne `ersatz`, Module als `verbinder` wie ESP32-Board, TMC2209 oder Abwärtswandler, Platzhalter ohne Pinzuordnung) steht in `nicht_simuliert: [{ "bauteil", "typ", "grund" }]` und als Prüfung `stufe: "warnung"` („U1 · ESP32-S3-DevKitC-1: Funktion nicht simuliert, nur innere Verbindungen“). Innere Verbindungen eines Moduls (`intern`) bleiben, weil sie echt sind. Die Oberfläche zeigt das orange und nie „vollständig simuliert“.

### 12.6 Versorgungsstrom von OPV und Komparator

- OPV mit angeschlossener Versorgung: Der Ausgangsstrom fließt über `V+` (Quelle) bzw. `V−` (Senke), nicht über den Bezug, damit Batterie- und Leistungsbilanz stimmen. Die Aufteilung ist glatt (i⁺ = (i + √(i² + ε²))/2, i⁻ = i − i⁺); ε und der dadurch entstehende zusätzliche Strom (höchstens ε/2) stehen in `kern/OFFEN.md` und im Ergebnis unter `optionen`.
- Komparator mit offenem Kollektor: Ausgangstransistor zwischen `aus` und `V−`.
- Ohne angeschlossene Versorgung bleibt das bisherige Verhalten gegen den Bezug, mit Hinweis im Ergebnis.

### 12.7 Prüffälle

- Je IC mit Ersatzschaltung mindestens ein Fall in `kern/tests/sim/` nach Abschnitt 8, Sollwerte aus geschlossener Rechnung: Spannungsfolger, Verstärkung 2, invertierender Verstärker, Summierer (mit endlichem A_OL), Komparatorschwelle und Sättigungsspannung, LM386 Verstärkung 20 und 200, Darlington-Sättigung und Klemmdiode, Übertragungsverhältnis des Optokopplers, NE555-Frequenz aus den inneren Schwellen 1/3 und 2/3 der Versorgung, Wahrheitstafeln mit Pegeln und Eingangsströmen, Teilerverhältnis des CD4018B.
- Kirchhoff je IC (Σ I_pin = 0) und Bilanz der Quelle (Strom der Batterie = Ruheströme + Lastströme) in jedem Fall.
- Die Aufbauten `ic-01` bis `ic-14` laufen als Probe in `tests/` (Kopien unter `tests/beispiele/`), jedes IC rechnet mit `modellstufe: "ersatzschaltung"` oder steht mit Grund in `nicht_simuliert`.
- ngspice-Vergleich (Abschnitt 9) für die analogen ICs, wo dasselbe Modell in ngspice nachgebaut werden kann.

`simulieren` meldet ab diesem Abschnitt `"kern": "0.3.0"`.

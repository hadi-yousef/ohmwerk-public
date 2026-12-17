# Rechenkern von Ohmwerk: Vertrag

Stand: 12.12.2026. Der Rechenkern ist ein eigenes Programm in **Rust** (siehe `docs/STANDARDS.md`). Die Engine (Node) ruft es als Befehl auf: Aufbau als JSON hinein, Ergebnis als JSON heraus. Derselbe Vertrag gilt für die Oberfläche, die Werkzeuge der Agenten und die Tests.

## 1. Grundsätze

| Grundsatz | Was es heißt |
|---|---|
| Nur Standardbibliothek | Keine Crates von außen (kein serde). JSON lesen und schreiben macht ein eigenes Modul `json.rs`. Kein Netz, keine Dateien außer der Eingabe. |
| Nichts erfinden | Fehlt ein Pflichtwert eines Bauteils, wird das Bauteil nicht gerechnet und das Ergebnis sagt es. Kein Ersatzwert, kein Raten. |
| Jeder Wert mit Quelle | Werte kommen mit `quelle` (`datenblatt`, `aufdruck`, `gemessen`, `katalog`, `annahme`, `einstellung`, `offen`). Das Ergebnis listet unter `grundlage`, welche Werte nicht aus Datenblatt, Aufdruck oder Messung stammen. |
| Gleichstrom, stationär | Kondensatoren sind offen, Spulen leiten (mit `R_DC` oder ideal). Keine Zeitverläufe. |
| Ehrliche Modelle | Halbleiter als stückweise lineare Lehrbuchmodelle (feste Durchlassspannung, Transistor mit β, U_BE und U_CE,sat) oder Diode nach Shockley, wenn `I_S` und `n` gegeben sind. Das Modell steht im Rechenweg. |
| Deutsch | Texte im Ergebnis auf Deutsch, Zahlen mit Komma, Einheiten mit SI-Vorsatz. |

## 2. Aufruf

```
ohmwerk-kern rechnen [--datei <pfad>]   Aufbau von stdin (oder Datei) → Ergebnis auf stdout
ohmwerk-kern netze   [--datei <pfad>]   nur Verbindungen: Netze mit Punkten, Pins je Bauteil, ohne Rechnung
ohmwerk-kern version                   {"ok":true,"kern":"0.1.0"}
```

Rückgabewert 0: Ergebnis geschrieben, auch wenn die Schaltung Fehler hat (die stehen im JSON). Rückgabewert 2: Eingabe kein gültiges JSON oder kein Aufbau, dann `{"ok":false,"fehler":"…"}` auf stdout. Rückgabewert 1: innerer Fehler (Text auf stderr). Ausgabe ist **eine Zeile** JSON, UTF-8, ohne Zeilenumbruch im Inneren.

## 3. Eingabe: der Aufbau

Der Kern liest die Datei `aufbau.json` so, wie die Engine sie speichert (Format für Menschen: `docs/AUFBAU.md`). Er braucht nur diese Felder und überliest alle anderen (`lage`, `titel`, `farbe`, `verlauf` …):

```json
{
  "ohmwerk": 1,
  "bezug": "S1:-a1",
  "traeger": [ { "id": "S1", "art": "steckbrett-830", "name": "Steckbrett", "schienen_geteilt": false } ],
  "bauteile": [
    { "id": "B1", "modell": "spannungsquelle", "werte": { "U": { "wert": 9, "quelle": "aufdruck" }, "R_i": { "wert": null, "quelle": "offen" } }, "pins": { "+": "S1:+a1", "-": "S1:-a1" } },
    { "id": "R1", "modell": "widerstand", "werte": { "R": { "wert": 330, "quelle": "aufdruck" }, "P_max": { "wert": 0.25, "quelle": "datenblatt" }, "toleranz": { "wert": 0.01, "quelle": "aufdruck" } }, "pins": { "1": "S1:a10", "2": "S1:a14" } },
    { "id": "D1", "modell": "led", "werte": { "U_F": { "wert": 2.0, "quelle": "katalog" }, "I_max": { "wert": 0.02, "quelle": "katalog" } }, "pins": { "A": "S1:e14", "K": "S1:e17" } }
  ],
  "leitungen": [
    { "id": "L1", "von": "S1:+a3", "nach": "S1:b10", "laenge_mm": 42.5, "querschnitt_mm2": 0.205 },
    { "id": "L2", "von": "S1:a17", "nach": "S1:-a20", "laenge_mm": 31.0, "querschnitt_mm2": 0.205 }
  ],
  "messungen": [
    { "id": "M1", "groesse": "U", "an": { "bauteil": "R1" }, "wert": 6.88, "geraet": "Multimeter", "genauigkeit": { "prozent": 0.5, "digits": 2, "aufloesung": 0.01 } },
    { "id": "M2", "groesse": "I", "an": { "bauteil": "D1" }, "wert": 0.0209 },
    { "id": "M3", "groesse": "U", "zwischen": ["S1:a14", "S1:-a5"], "wert": 2.05 },
    { "id": "M4", "groesse": "R", "an": { "bauteil": "R1" }, "wert": 328.6 }
  ]
}
```

### 3.1 Werte

Ein Wert ist ein Objekt `{ "wert": Zahl|Text|null, "quelle": "…" }` oder kurz eine bloße Zahl (gilt dann als `quelle: "unbekannt"`). `wert: null` oder `quelle: "offen"` heißt: fehlt. Alle Zahlen in SI-Grundeinheiten (V, A, Ω, W, F, H, Anteile wie `toleranz: 0.05` = 5 %).

### 3.2 Punkte (Löcher und Pins)

Ein **Punkt** ist ein Loch auf einem Träger (`<träger-id>:<loch>`) oder ein Pin eines Bauteils (`<bauteil-id>.<pin>`). Kennungen von Trägern, Bauteilen und Leitungen bestehen aus `A–Z a–z 0–9 _ -`.

| Träger `art` | Löcher | Fest verbunden |
|---|---|---|
| `steckbrett-830` | `a1`…`j63`; Schienen `+a1`…`+a50`, `-a1`…`-a50`, `+j1`…`+j50`, `-j1`…`-j50` | Spalte n: `a`–`e` miteinander, `f`–`j` miteinander (die Rinne trennt). Jede Schiene über ihre ganze Länge; mit `"schienen_geteilt": true` getrennt in 1–25 und 26–50 |
| `steckbrett-400` | `a1`…`j30`; Schienen `+a1`…`+a25` usw. | wie oben; geteilt in 1–12 und 13–25 |
| `steckbrett-170` | `a1`…`j17`, keine Schienen | wie oben |
| `lochraster` | `x1y1`…`x<spalten>y<reihen>` (Felder `spalten`, `reihen`) | keine; ideale Lötbrücken in `bruecken: [["x3y4","x4y4"], …]` |
| `streifenraster` | wie Lochraster | je Reihe `y` alle Löcher eines Streifens; `schnitte: ["x5y3", …]` trennt den Streifen an diesem Loch, das Loch selbst ist danach allein |
| `platine` | Namen aus `pads: [{ "name": "J1" }, …]` | keine; Leiterbahnen in `leiterbahnen: [{ "id": "T1", "von": "J1", "nach": "J2", "laenge_mm": 20, "breite_mm": 0.5, "kupfer_um": 35 }]`, gerechnet wie Leitungen (Querschnitt = Breite × Kupferdicke) |
| `gehaeuse` | keine | – |

Ein Loch, das es auf dem Träger nicht gibt (`S1:k5`, `S1:a64`), ist ein Fehler der Eingabe (Rückgabewert 0, Prüfung „fehler“, das Bauteil oder die Leitung wird nicht gerechnet).

**Pins:** `pins` ordnet Pin-Namen Punkten zu. Ein Pin im Loch ist ideal mit dem Loch verbunden. Ein Pin ohne Eintrag ist frei (Punkt `R1.1`), Leitungen dürfen an ihm enden. Zwei Pins im selben Loch sind erlaubt (ideal verbunden).

**Leitungen:** `von` und `nach` sind Punkte. Widerstand R = ρ · L / A mit ρ(Kupfer, 20 °C) = 1/56 Ω·mm²/m (Leitfähigkeit γ = 56 m/(Ω·mm²) laut Lehrbuch „Elektrotechnik Grundlagen“, S. 28, Tabelle 1), L = `laenge_mm`, A = `querschnitt_mm2` (fehlt A: 0,205 mm², AWG 24, als `grundlage` mit Quelle „Vorgabe Steckbrücke AWG 24“). Fehlt `laenge_mm`, ist die Leitung ideal (Punkte werden ein Netz) und `grundlage` sagt „Länge unbekannt, Leitung ideal“. `material` darf `"kupfer"` sein, andere Werte sind ein Fehler.

**Bezug (0 V):** `bezug` ist ein Punkt. Fehlt er, gilt der Minuspol der ersten Spannungsquelle (Reihenfolge in `bauteile`), sonst der Minuspol der ersten Stromquelle, sonst das erste Netz. Teile, die keine leitende Verbindung zum Bezug haben, bilden einen **eigenen Stromkreis** mit eigenem Bezug (Minuspol seiner ersten Quelle, sonst sein erstes Netz). Spannungen zwischen getrennten Stromkreisen sind unbestimmt (`bestimmt: false`).

### 3.3 Modelle

Pins, Pflichtwerte (fett) und Kann-Werte je Modell. Zustände stehen im Bauteil unter `zustand`.

| `modell` | Pins | Werte | Rechnung |
|---|---|---|---|
| `widerstand` | `1`, `2` | **`R`**, `P_max`, `toleranz` | R |
| `potentiometer` | `A`, `S`, `E` (S = Schleifer) | **`R`**, **`stellung`** (0…1, Anteil von A aus), `P_max`, `toleranz`, `R_rest` (Restwiderstand je Ende, sonst 0) | R_AS = R · s + R_rest, R_SE = R · (1 − s) + R_rest; ein Teil mit 0 Ω ist eine ideale Verbindung |
| `spannungsquelle` | `+`, `-` | **`U`**, `R_i` (sonst ideal), `I_max` | U in Reihe mit R_i |
| `stromquelle` | `+`, `-` | **`I`** (fließt aus + in die Schaltung), `U_max` | I |
| `diode`, `led` | `A`, `K` | **`U_F`**, `r_d` (Bahnwiderstand, sonst 0), `I_max`, `U_R_max`; Kennlinie statt fester Spannung, wenn **`I_S`** und **`n`** da sind; `led` zusätzlich `farbe` (Text) | fest: leitet (Quelle U_F in Reihe mit r_d) oder sperrt (offen). Kennlinie: I = I_S · (e^(U/(n·U_T)) − 1), U_T = 25,69 mV (25 °C) |
| `zenerdiode` | `A`, `K` | **`U_F`**, **`U_Z`**, `r_z`, `P_max` | leitet vorwärts mit U_F, bricht rückwärts bei U_Z durch, sonst offen |
| `npn`, `pnp` | `B`, `C`, `E` | **`beta`**, **`U_BE`**, **`U_CE_sat`**, `I_C_max`, `P_max` | Zustände aus, aktiv (U_BE fest, I_C = β · I_B), gesättigt (U_BE und U_CE,sat fest); pnp mit umgekehrten Vorzeichen |
| `nmos`, `pmos` | `G`, `D`, `S` | **`U_th`**, **`R_on`**, `I_D_max` | Schaltmodell: U_GS ≥ U_th (pmos: U_GS ≤ U_th, U_th negativ) → D–S mit R_on, sonst offen; Gate ohne Strom |
| `kondensator` | `1`, `2` | `C`, `U_max` | offen; meldet U, Ladung Q = C · U und Energie W = ½ · C · U², wenn C da ist |
| `elko` | `+`, `-` | wie `kondensator` | dazu Warnung bei U(+) < U(−) |
| `spule` | `1`, `2` | `L`, `R_DC` (sonst ideal), `I_max` | leitet |
| `schalter` | `1`, `2` | `R_on` (sonst ideal) | `zustand`: `"an"` leitet, `"aus"` offen (Vorgabe `"aus"`) |
| `taster` | `1`, `2`, `3`, `4` | `R_on` | `1`–`2` und `3`–`4` immer verbunden (ideal); `zustand: "gedrueckt"` verbindet beide Paare (Vorgabe `"los"`) |
| `umschalter` | `C`, `A`, `B` | `R_on` | `zustand: "a"` verbindet C–A, `"b"` C–B (Vorgabe `"a"`) |
| `lampe` | `1`, `2` | **`R`** oder **`U_nenn`** und **`P_nenn`** (dann R = U²/P, „Widerstand im Betrieb“) | R |
| `sicherung` | `1`, `2` | **`I_nenn`**, `R` (sonst ideal) | leitet; Prüfung bei I > I_nenn |
| `ic` | `"1"`…`"n"` | `I_ruhe` | nur Ruhestrom: Stromquelle von `versorgung.plus` nach `versorgung.minus` (Feld `versorgung: { "plus": "8", "minus": "1" }` im Bauteil), sonst nicht gerechnet |
| `verbinder` | beliebig | – | keine Rechnung; `intern: [["1","5"], …]` sind ideale Verbindungen im Bauteil (etwa alle GND-Pins eines Moduls) |

Unbekanntes `modell`: Prüfung „fehler“, Bauteil nicht gerechnet.

**Ideale Verbindungen** (Pin im Loch, Lötbrücke, Streifen, Leitung ohne Länge, 0-Ω-Teile wie Schalter ohne `R_on`, `intern`) legen Punkte zu einem Netz zusammen. Ideale Bauteile, deren Strom man wissen will (Schalter, Taster, Umschalter, Sicherung, Spule ohne Widerstand, Potentiometer-Ende mit 0 Ω), rechnet der Kern als Spannungsquelle mit 0 V, damit ihr Strom herauskommt. Schließt ein solches Bauteil einen Ring aus idealen Verbindungen, ist sein Strom nicht bestimmbar: Es wird zusammengelegt und meldet `strom: null` mit Grund „ideale Verbindungen im Ring“.

## 4. Lösen

1. Punkte sammeln, ideale Verbindungen mit Union-Find zu Netzen zusammenlegen. Netze bekommen Kennungen `N0` (Bezug), `N1`, `N2` … in der Reihenfolge, in der ihr erster Punkt in der Eingabe vorkommt (Bauteile in Reihenfolge, Pins in Reihenfolge der Modell-Tabelle, dann Leitungen).
2. Stromkreise bestimmen (Netze, die über Bauteile oder Leitungen leitend verbunden sind; Kondensatoren und offene Schalter zählen nicht).
3. Knotenpotentialverfahren (Modified Nodal Analysis): Unbekannte sind die Netzspannungen und die Ströme aller Spannungsquellen (auch der 0-V-Quellen). Jedes Netz bekommt zusätzlich 1 pS zum Bezug seines Stromkreises (wie `gmin` bei SPICE, Einfluss unter 1 nA bis 1 kV), damit freie Netze die Rechnung nicht sperren. Gaußsche Elimination mit Spaltenpivotsuche in `f64`.
4. Stückweise lineare Bauteile (Diode fest, Zener, Transistoren, MOSFET): Zustände annehmen (Vorgabe: Dioden sperren, Transistoren aus), lösen, Bedingungen prüfen, widersprechende Zustände umstellen, wiederholen (höchstens 60 Runden). Bedingungen: Diode leitet ⇔ I ≥ 0; sperrt ⇔ U < U_F. Transistor aktiv ⇔ I_B ≥ 0 und U_CE ≥ U_CE,sat; gesättigt ⇔ I_B ≥ 0 und 0 ≤ I_C ≤ β · I_B; aus ⇔ U_BE < U_BE(Wert). Kreist es, stoppen mit `zustand: "fehler"` und Text „Zustände der Halbleiter finden keinen Ruhepunkt“.
5. Dioden mit Kennlinie: Newton-Verfahren mit Begrenzung der Spannungsänderung je Schritt (wie `pnjlim` bei SPICE), höchstens 200 Schritte, Abbruch bei |ΔU| < 1 µV und |ΔI| < 1 nA.
6. Ergebnis zusammenstellen (Abschnitt 5). Zahlen kleiner als 1e-12 im Betrag werden 0.

## 5. Ausgabe

```json
{
  "ok": true, "kern": "0.1.0", "zustand": "geloest",
  "bezug": { "netz": "N0", "grund": "Minuspol von B1" },
  "netze": [ { "id": "N0", "name": "Steckbrett · Schiene − an a", "punkte": ["S1:-a1", "B1.-", "S1:-a20"], "spannung": 0, "text": "0 V", "bestimmt": true, "kreis": 1 } ],
  "bauteile": [
    { "id": "R1", "modell": "widerstand", "zustand": "leitet", "pins": { "1": "N1", "2": "N2" },
      "groessen": [ { "name": "U", "wert": 6.9939, "einheit": "V", "text": "6,99 V" }, { "name": "I", "wert": 0.021194, "einheit": "A", "text": "21,2 mA" }, { "name": "P", "wert": 0.14823, "einheit": "W", "text": "148 mW" } ],
      "auslastung": [ { "groesse": "P", "wert": 0.14823, "grenze": 0.25, "anteil": 0.593, "text": "59 % von 250 mW" } ] }
  ],
  "leitungen": [ { "id": "L1", "widerstand": 0.00369, "strom": 0.021194, "spannung": 0.0000782, "text": "3,69 mΩ · 21,2 mA" } ],
  "pruefungen": [ { "stufe": "fehler", "bauteil": "D1", "text": "D1 führt 21,2 mA, mehr als I_max = 20 mA (106 %)." } ],
  "messungen": [ { "id": "M1", "groesse": "U", "berechnet": 6.9939, "gemessen": 6.88, "einheit": "V", "abweichung": -0.1139, "abweichung_prozent": -1.63, "grenze_prozent": 0.79, "bewertung": "ausserhalb", "grund": "Messgerät ±(0,5 % + 2 Digits)", "text": "gemessen 6,88 V, berechnet 6,99 V, −1,63 %" } ],
  "rechenweg": [ { "titel": "Ohmsches Gesetz", "schritte": [ { "bauteil": "R1", "text": "Spannung an R1", "formel": "U = φ(N1) − φ(N2)", "einsetzen": "9 V − 2,01 V", "ergebnis": "6,99 V" } ] } ],
  "grundlage": [ { "bauteil": "D1", "wert": "U_F", "quelle": "katalog", "text": "D1: U_F = 2 V aus dem Katalog (typischer Wert), nicht aus dem Datenblatt deines Teils" } ],
  "kreise": [ { "nr": 1, "bezug": "N0", "netze": ["N0", "N1", "N2"] } ],
  "runden": 2, "dauer_ms": 0.31
}
```

### 5.1 Felder

| Feld | Inhalt |
|---|---|
| `zustand` | `geloest`, `keine_quelle` (nichts treibt Strom, alle Werte 0), `fehler` (Rechnung unmöglich, Grund in `pruefungen`) |
| `netze[].spannung` | Potential gegen den Bezug seines Stromkreises in V; `bestimmt: false` und `spannung: null`, wenn das Netz keine leitende Verbindung zu einer Quelle seines Kreises hat und nur über gmin festhängt |
| `bauteile[].zustand` | `leitet`, `sperrt`, `aktiv`, `gesaettigt`, `aus`, `an`, `durchbruch` (Zener), `offen` (Kondensator, offener Schalter), `nicht_gerechnet` (Grund in `pruefungen`) |
| `bauteile[].groessen` | je Modell: Zweipole `U` (Pin 1 → 2, A → K, + → −), `I` (im Bauteil von Pin 1 nach 2), `P = U · I`; Quellen `U`, `I` (aus + heraus), `P` (abgegeben); Potentiometer `U_AS`, `U_SE`, `I_A`, `I_S`, `I_E`, `P`; Transistoren `U_BE`, `U_CE`, `I_B`, `I_C`, `I_E`, `P`; MOSFET `U_GS`, `U_DS`, `I_D`, `P`; Kondensator `U`, `Q`, `W`; `strom: null`-Fälle als Größe mit `wert: null` und `text: "nicht bestimmbar"` |
| `auslastung` | jede Größe mit Grenzwert (P_max, I_max, I_C_max, I_D_max, U_max, U_R_max, I_nenn) als Anteil |
| `pruefungen[].stufe` | `fehler` (Grenze überschritten, Kurzschluss, Eingabe kaputt, Pflichtwert fehlt), `warnung` (Elko verpolt, Pin ohne Verbindung an einem gerechneten Bauteil, ideale Quellen parallel), `hinweis` (eigener Stromkreis, Netz unbestimmt, IC nicht gerechnet, Leitung ideal) |
| `messungen[]` | siehe 5.3 |
| `rechenweg` | Abschnitte mit Schritten, siehe 5.2 |
| `grundlage` | jeder benutzte Wert mit Quelle `katalog`, `annahme`, `unbekannt` oder einer Vorgabe des Kerns (AWG 24) |

Feste Prüfungen: Leistung über `P_max`; Strom über `I_max`, `I_C_max`, `I_D_max`, `I_nenn` (Sicherung: „löst aus“); Spannung über `U_max` (Kondensator) oder Sperrspannung über `U_R_max`; Plus- und Minuspol einer Quelle im selben Netz („Kurzschluss“); ideale Spannungsquellen im Ring ohne Innenwiderstand; Pin eines gerechneten Bauteils an einem Netz ohne weiteren Anschluss („D1.K hat keine Verbindung“, Warnung).

### 5.2 Rechenweg

Abschnitte in dieser Reihenfolge, leere Abschnitte fallen weg:

1. **„Modell und Bezug“**: Sätze ohne Formeln: Gleichstrom stationär, wer der Bezug ist, welche Halbleitermodelle, wie viele Netze und Unbekannte, Leitungen mit Widerstand oder ideal.
2. **„Zusammenfassen“**: nur wenn der Kreis genau eine Quelle und sonst nur Widerstände hat (Leitungen dafür ideal, ihr Widerstand steht als Satz dabei). Schritt für Schritt Reihe (`R12 = R1 + R2`) und Parallel (`R23 = R2 · R3 / (R2 + R3)`, bei mehr als zwei `1/R = 1/R1 + 1/R2 + …`), dann `I = U / R_ges` (Spannungsquelle mit R_i: `I = U / (R_ges + R_i)`). Lässt sich das Netz nicht nur aus Reihe und Parallel bilden (Brücke), steht dort ein Satz: „Brückenschaltung: weiter mit dem Knotenpotentialverfahren“.
3. **„Knotenpotentiale“**: je Netz außer dem Bezug eine Gleichung nach der Knotenregel in Leitwerten, mit Zahlen, und die Lösung `φ(N1) = 9 V`.
4. **„Ohmsches Gesetz“**: je Widerstand, Potentiometer-Teil, Lampe, Leitung mit mehr als 1 mV Spannungsfall: `U = φ(a) − φ(b)`, `I = U / R`, `P = U · I`.
5. **„Halbleiter“**: je Diode, LED, Zener, Transistor, MOSFET der Zustand mit Begründung („D1 leitet: U_F = 2 V, I = 21,2 mA ≥ 0“; „T1 gesättigt: β · I_B = 43 mA > I_C = 12,7 mA“).
6. **„Knotenregel“**: je Netz mit drei oder mehr Anschlüssen die Summe der zufließenden gleich der abfließenden Ströme mit Zahlen, Ergebnis „✓“ wenn |Σ| < 1 µA + 1e-6 · max|I|, sonst die Summe.
7. **„Maschenregel“**: höchstens 8 unabhängige Maschen (Fundamentalmaschen über einen Spannbaum), je Masche die Spannungen im Umlauf mit Vorzeichen und „= 0 V ✓“.
8. **„Leitungen“**: Gesamtwiderstand der Leitungen und der größte Spannungsfall.

Ein Schritt: `{ "bauteil"?: "R1", "netz"?: "N2", "text": "…", "formel"?: "…", "einsetzen"?: "…", "ergebnis"?: "…" }`. Formelzeichen: `φ(N1)` Potential, `·` mal, `∥` parallel, `−` minus (U+2212), `Σ` Summe.

### 5.3 Messungen

| `groesse` | Ziel | Vergleich |
|---|---|---|
| `U` | `an: { "bauteil": "R1" }` (Zweipol, Richtung wie in 5.1), `an: { "bauteil": "T1", "pins": ["C", "E"] }`, `zwischen: [Punkt, Punkt]`, `an: { "leitung": "L1" }` | berechnete Spannung |
| `I` | `an: { "bauteil": "R1" }` (Zweipol), `an: { "bauteil": "T1", "pin": "C" }` (Strom in den Pin hinein), `an: { "leitung": "L1" }` (von → nach) | berechneter Strom |
| `R` | `an: { "bauteil": "R1" }` (ausgebaut gemessen) | Nennwert `R` des Bauteils |

`abweichung = gemessen − berechnet`, `abweichung_prozent = 100 · abweichung / |berechnet|` (bei berechnet = 0: `null`). Grenze in Prozent: bei `R` die Toleranz des Bauteils, dazu bei allen Größen die Genauigkeit des Messgeräts, wenn `genauigkeit` da ist (`prozent` + `digits` · `aufloesung` / |gemessen| · 100), oder `grenze_prozent` der Messung selbst. Ohne Grenze: `bewertung: "ohne_grenze"`. Ziel unbekannt oder nicht berechenbar: `bewertung: "nicht_berechenbar"` mit Grund.

### 5.4 Zahlen als Text

`text`-Felder: drei gültige Stellen, Nullen am Ende weg, Komma, SI-Vorsatz (p, n, µ, m, –, k, M, G), Leerzeichen vor der Einheit, Minus als „−“. Beispiele: 0,021212 A → „21,2 mA“; 2200 Ω → „2,2 kΩ“; 1 V → „1 V“; 0 → „0 V“; 0,000001 F → „1 µF“; −0,5 V → „−500 mV“; 0,59 als Anteil → „59 %“.

## 6. Prüffälle (Pflicht in `kern/tests/`)

Jeder Fall ist eine Datei `kern/tests/faelle/<name>.json` mit dem Aufbau und den erwarteten Werten; der Test vergleicht mit relativer Abweichung höchstens 1e-6 (Leitungen im Fall ideal, also ohne `laenge_mm`, wenn nicht anders gesagt).

| Fall | Aufbau | Erwartet |
|---|---|---|
| Spannungsteiler | 9 V ideal, R1 = 1 kΩ, R2 = 2 kΩ in Reihe auf `steckbrett-830` | I = 3 mA, U_R1 = 3 V, U_R2 = 6 V, Rechenweg „Zusammenfassen“ mit R_ges = 3 kΩ |
| Reihe und parallel | 12 V, R1 = 100 Ω in Reihe mit R2 = 200 Ω ∥ R3 = 300 Ω | R23 = 120 Ω, R_ges = 220 Ω, I = 54,5454545 mA, U_R1 = 5,4545455 V, I_R2 = 32,727273 mA, I_R3 = 21,818182 mA |
| Brücke | A = 10 V gegen B; R1 A–C 100 Ω, R2 A–D 200 Ω, R3 C–B 300 Ω, R4 D–B 400 Ω, R5 C–D 500 Ω | φ(C) = 7,4117647 V, φ(D) = 6,8235294 V, I_R5 = 1,1764706 mA (C → D), I_ges = 41,764706 mA; „Brückenschaltung“ im Rechenweg |
| Innenwiderstand | 9 V mit R_i = 2 Ω, Last 100 Ω | I = 88,235294 mA, Klemmenspannung 8,8235294 V |
| LED fest | 9 V, R1 = 330 Ω mit P_max = 0,125 W, LED U_F = 2 V, I_max = 20 mA | I = 21,212121 mA, P_R1 = 148,48485 mW, Prüfung „fehler“ für R1 (P) und D1 (I) |
| LED verkehrt | wie oben, LED gedreht | D1 sperrt, I ≈ 0 (Betrag < 1e-9 A), U_D1 = −9 V ± 1e-6 |
| Transistor | 5 V; R_B = 10 kΩ von +5 V an B; E an 0 V; +5 V → R_C = 220 Ω → LED (U_F 2 V) → C; β = 100, U_BE = 0,7 V, U_CE,sat = 0,2 V | T1 gesättigt, I_B = 0,43 mA, I_C = 12,727273 mA, U_CE = 0,2 V |
| Rinne | R1 von `a10` nach `a14`, LED A in `e14`, K in `e17`; Leitung von `j17` zur Minusschiene | kein Strom; Warnung „D1.K hat keine Verbindung“ (e17 und j17 liegen auf verschiedenen Seiten der Rinne) |
| Schienen | Quelle + an `+a50`, Leitung von `+a1` nach `a10`; einmal ganze Schiene (Strom fließt), einmal `schienen_geteilt: true` (kein Strom) | wie beschrieben |
| Streifenraster | 10 Spalten × 5 Reihen, Quelle über R1 = 1 kΩ an Reihe 2; Schnitt bei `x5y2`; Last R2 = 1 kΩ rechts vom Schnitt | rechts vom Schnitt kein Strom |
| Leitungswiderstand | 1 V ideal, Leitung 100 mm, 0,2 mm² als einzige Last (Kurzschluss) | R_L = 0,1 m / (56 · 0,2 mm²) = 8,9285714 mΩ, I = 112 A, Prüfung „fehler“ für die Quelle, wenn ihr I_max = 1 A gesetzt ist |
| Kurzschluss ideal | Plus- und Minuspol einer Quelle im selben Netz | Prüfung „fehler“ „Kurzschluss“, kein Absturz |
| Eigener Stromkreis | zwei getrennte Kreise (9 V + 1 kΩ; 3 V + 100 Ω) | beide gelöst, zweiter mit eigenem Bezug, Hinweis „eigener Stromkreis“ |
| Wert fehlt | R1 mit `R: { "wert": null, "quelle": "offen" }` | R1 `nicht_gerechnet`, Prüfung „fehler“ mit „R fehlt“ |
| Taster | Quelle, Taster (4 Pins), Widerstand; einmal `los`, einmal `gedrueckt` | Strom nur gedrückt; Strom durch den Taster gemeldet |
| Messungen | Spannungsteiler mit M1 U an R1 = 2,97 V (Genauigkeit 0,5 % + 2 Digits bei 0,01 V), M2 R von R1 = 1012 Ω mit Toleranz 1 % | M1 Abweichung −1 %, Grenze 1,173 %, „innerhalb“; M2 +1,2 %, Grenze 1 %, „ausserhalb“ |

Dazu Tests für JSON lesen und schreiben (Unicode, Escapes, Zahlen mit Exponent, tiefe Verschachtelung bis 64) und für Zahlen als Text (Beispiele aus 5.4).

## 7. Aufbau des Codes

```
kern/
  Cargo.toml            name "ohmwerk-kern", edition 2021, keine dependencies, [profile.release] opt-level 3, lto = true
  src/main.rs           Befehle rechnen, netze, version
  src/json.rs           JSON lesen und schreiben (eigener Code)
  src/aufbau.rs         Eingabe lesen und prüfen
  src/netz.rs           Träger, Löcher, ideale Verbindungen, Netze, Stromkreise
  src/modelle.rs        Bauteile und ihre Stempel im Gleichungssystem
  src/loeser.rs         MNA, Gauß mit Pivotsuche, Zustandsrunden, Newton
  src/rechenweg.rs      Zusammenfassen, Knoten- und Maschenregel, Schritte
  src/messung.rs        Vergleich der Messungen
  src/format.rs         Zahlen als Text
  tests/faelle/*.json   Prüffälle
  tests/faelle.rs       läuft alle Fälle
```

Bauen: `cargo build --release --manifest-path kern/Cargo.toml` → `kern/target/release/ohmwerk-kern`. Die Engine findet das Programm über `OHMWERK_KERN` oder diesen Pfad; fehlt es, baut `node werkzeuge/kern.mjs bauen` es mit dem `cargo` aus `CARGO` oder dem Suchpfad.

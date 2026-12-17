# Ohmwerk-SPICE-Dialekt und Prüfskript

Stand: 17.12.2026. Spezifikation des Ohmwerk-SPICE-Dialekts und des automatischen Prüfskripts (`werkzeuge/pruefskript.mjs`). Es übersetzt eine SPICE-Netzliste direkt in einen freien Aufbau von Ohmwerk (ohne Steckbrett), prüft Syntax, Teileliste, Aufgabentreue sowie offene IC-Eingänge und rechnet jede Analyse mit dem Rust-Rechenwerk (`kern/RECHENWERK.md`, `kernSimulieren`).

## 1. Aufbau einer Netzliste

- **Zeilenorientiert**, UTF-8. Leere Zeilen werden ignoriert.
- **Kommentare:** Zeilen, die mit `*` beginnen, sind Ganzzeilenkommentare (auch Zeile 1). Ein `;` leitet einen Kommentar bis zum Zeilenende ein (Zeilen- oder Endkommentar). Anders als in altem SPICE2 wird Zeile 1 nur dann als Titel ignoriert, wenn sie mit `*`, `;` oder `.title` beginnt – eine Netzliste darf also direkt mit einem Bauteil beginnen.
- **Fortsetzungszeilen:** Beginnt eine Zeile mit `+`, wird sie an die vorherige aktive Zeile angehängt.
- **Abschluss:** `.end` (Groß-/Kleinschreibung egal) beendet das Lesen; nachfolgende Zeilen werden ignoriert. `.end` ist optional.
- **Knotennamen:** Buchstaben, Ziffern, `_`, `-`, `$` (z. B. `0`, `vcc`, `out`, `n_1`). Knotennamen werden **ohne Unterscheidung von Groß- und Kleinschreibung** behandelt (intern klein).
- **Bezug (Masse):** Knoten `0` oder `GND` (wird auf `0` normiert) ist das Bezugspotential `0 V`. Jede Schaltung braucht mindestens einen Anschluss an `0`/`GND`; fehlt er, meldet das Prüfskript einen schwebenden Kreis.
- **Unbeschaltete IC-Pins:** Der reservierte Knotenname `NC` (oder `NC_<name>`, Groß-/Kleinschreibung egal) markiert einen absichtlich unbeschalteten IC-Pin (z. B. ungenutzter Ausgang, Offset-/NC-Pins beim µA741, CONT am NE555 oder GAIN/BYPASS am LM386). Jeder `NC`-Pin bleibt einzeln offen und wird nie mit anderen `NC`-Pins kurzgeschlossen. Ungenutzte IC-Eingänge, die nicht schweben dürfen (etwa zweite OPV-/Komparatorhälften oder ungenutzte Logikeingänge), werden sauber beschaltet; lässt eine Netzliste sie offen, meldet das Prüfskript dies in `kompakt.gruende`.
- **Bauteilkennungen:** Beginnen mit dem Elementbuchstaben (`R`, `C`, `L`, `V`, `I`, `D`, `Q`, `M`, `X`), gefolgt von `A–Z`, `a–z`, `0–9`, `_`, `-` (eindeutig ohne Groß-/Kleinschreibung).

## 2. Werte und SI-Vorsätze

Zahlen akzeptieren Dezimalpunkt (`.` – auch Komma in Zahlen ohne Kommatrenner vermeiden, im Dialekt gilt `.`), wissenschaftliche Schreibweise (`1e-6`, `4.7E3`) sowie folgende SI-Vorsätze (mit optionalem Einheitszeichen wie `Ohm`, `Ω`, `V`, `A`, `F`, `H`, `Hz`, `s`, `W`):

| Vorsatz | Faktor | Beispiel | Hinweis |
|---|---:|---|---|
| `f` | `1e-15` | `100f` | Femto |
| `p` | `1e-12` | `22p` | Piko |
| `n` | `1e-9` | `100n` | Nano |
| `u`, `µ` | `1e-6` | `4.7u`, `10µ` | Mikro |
| `m` | `1e-3` | `10m`, `3.3m` | **Milli** (immer kleingeschrieben) |
| `k`, `K` | `1e3` | `10k`, `4.7K` | Kilo |
| `M`, `meg`, `MEG` | `1e6` | `1M`, `2.2meg` | **Mega** (SI-Konvention `M` = Mega, zusätzlich SPICE-`meg`) |
| `G`, `g` | `1e9` | `1G` | Giga |
| `T` | `1e12` | `1T` | Tera |

**Wichtig zur Abgrenzung von altem SPICE:** In diesem Dialekt bedeutet kleines `m` immer Milli (`1e-3`) und großes `M` sowie `meg`/`MEG` immer Mega (`1e6`), passend zum SI-System und zu Ohmwerks `zahlAusText`.

## 3. Erlaubte Elemente

### Passive Bauteile und Quellen

| Element | Syntax | Ohmwerk-Modell & Pin-Zuordnung | Optionale Parameter |
|---|---|---|---|
| Widerstand | `R<id> <n1> <n2> <R>` | `widerstand`: `1`→`n1`, `2`→`n2`, `R` | `P_max=<W>`, `toleranz=<Anteil>` |
| Kondensator | `C<id> <n1> <n2> <C>` | `kondensator`: `1`→`n1`, `2`→`n2`, `C` | `IC=<V>` (`U_0`), `ESR=<Ω>`, `R_leck=<Ω>`, `U_max=<V>` |
| Spule | `L<id> <n1> <n2> <L>` | `spule`: `1`→`n1`, `2`→`n2`, `L` | `IC=<A>` (`I_0`), `R_DC=<Ω>`, `I_max=<A>` |
| Spannungsquelle | `V<id> <n+> <n-> <Quelle>` | `spannungsquelle`: `+`→`n+`, `-`→`n-` | `R_i=<Ω>`, `I_max=<A>` |
| Stromquelle | `I<id> <n+> <n-> <Quelle>` | `stromquelle`: `+`→`n-`, `-`→`n+` (SPICE-Zählrichtung: Strom fließt intern von `n+` nach `n-`, also aus `n-` in die Schaltung) | `U_max=<V>` |

### Signalquellen (`<Quelle>` bei `V` und `I`)

Eine Quelle kann Gleichwert, AC-Erregung und/oder einen Zeitverlauf tragen:

- **Gleichwert:** `9`, `DC 9`, `DC -12` (fehlt der Gleichwert neben `AC`, gilt `0`).
- **Wechselstrom-Erregung (`.ac`):** `AC <betrag> [<phase_grad>]` (Vorgaben: `betrag = 1`, `phase_grad = 0`). Kombinierbar mit Gleichwert: `Vin in 0 DC 2.5 AC 1 0`.
- **Rechteck/Puls:** `PULSE(u1 u2 [td [tr [tf [pw [per]]]]])` (mit oder ohne Klammern, Komma oder Leerzeichen als Trenner; Vorgaben: `td=0`, `tr=0`, `tf=0`, `pw` Pflicht, `per` optional).
- **Sinus:** `SIN(u0 ua f [td [theta [phase_grad]]])` (Vorgaben: `td=0`, `theta=0`, `phase_grad=0`).
- **Stückweise linear:** `PWL(t1 w1 t2 w2 ...)` (Zeiten streng/schwach aufsteigend).

### Halbleiter und ICs (Katalogbindung)

Halbleiter und ICs tragen als Modellname den **Katalogtyp aus Ohmwerk** (`bauteile/katalog.json`). Die Bauteilwerte (SPICE-Parameter, Lehrbuchwerte, Ersatzschaltung, Grenzwerte wie `I_max`, `P_max`, `U_R_max`, `I_C_max`, `I_D_max`) lädt das Prüfskript ausschließlich aus `bauteile/katalog.json` über `aufbauVollstaendig` – eigene `.model`- oder `.subckt`-Erfindungen sind unzulässig.

| Element | Syntax | Pin-Reihenfolge | Zulässige Katalogmodelle |
|---|---|---|---|
| Diode / LED | `D<id> <A> <K> <typ> [U_F=<V>]` | Anode (`A`), Kathode (`K`) | `diode`, `led`, `zenerdiode` |
| Bipolartransistor | `Q<id> <C> <B> <E> <typ>` | Kollektor (`C`), Basis (`B`), Emitter (`E`) – **immer** SPICE-Reihenfolge `C B E`, unabhängig von der mechanischen TO-92-Beinfolge | `npn`, `pnp` |
| MOSFET | `M<id> <D> <G> <S> [<B>] <typ>` | Drain (`D`), Gate (`G`), Source (`S`), optional Bulk (`B`, bei 3-Pin-MOSFET an Source) | `nmos`, `pmos` |
| IC (Unterschaltung) | `X<id> <p1> <p2> ... <pN> <typ>` | **Gehäuse-Pinfolge `1` bis `N`** laut `pins` in `bauteile/katalog.json` (z. B. DIP-8: 8 Knoten, DIP-14: 14 Knoten, DIP-16: 16 Knoten) | `ic` (mit Ersatzschaltung) |

**Sonderfall `led-0402-vorverdrahtet`:** Im Katalog stehen `U_F` und `I_max` auf `offen`, da kein Hersteller-Datenblatt vorliegt (`bauteile/katalog.json`: „darum rechnet der Kern die LED erst, wenn `U_F` eingetragen ist“). Nur für Teile mit offenem `U_F` darf `D1 a k led-0402-vorverdrahtet U_F=3.0` den in der Aufgabe genannten Messwert setzen.

## 4. Zulässige 44 Katalogteile

Das Prüfskript prüft jeden Halbleiter- und IC-Typ gegen **die 44 Bauteile der Teileliste (`ERLAUBTE_TYPEN`)**. Fremde Teile – auch reale Teile außerhalb dieser 44 (z. B. `TL072`, `IRFZ44N`, `BC547`, `uln2003a-dip16`) – werden namentlich unter `katalog.fremde_teile` abgewiesen.

| Gruppe | Kanonische Katalogtypen (Standard im Dialekt) |
|---|---|
| **Dioden (8)** | `diode-1n4007`, `diode-1n4148`, `diode-1n5399`, `diode-1n5408`, `diode-1n5819`, `diode-1n5822`, `diode-fr107`, `diode-fr207` |
| **LEDs (6)** | `led-5mm-rot`, `led-5mm-gruen`, `led-5mm-gelb`, `led-5mm-blau`, `led-5mm-weiss`, `led-0402-vorverdrahtet` |
| **NPN-Transistoren (12)** | `npn-2n2222`, `npn-2n3904`, `npn-2n5551`, `npn-2sc945`, `npn-2sc1317`, `npn-2sc1359`, `npn-2sc1815`, `npn-bc546b`, `npn-s8050`, `npn-s9013`, `npn-s9014`, `npn-s9018` |
| **PNP-Transistoren (7)** | `pnp-2n3906`, `pnp-2n5401`, `pnp-2sa1015`, `pnp-bc640`, `pnp-s8550`, `pnp-s9012`, `pnp-s9015` |
| **MOSFET (1)** | `nmos-ao3400` |
| **ICs (10)** | `ne555`, `lm358`, `lm324-dip14`, `lm386-dip8`, `lm393-dip8`, `ne5532-dip8`, `ua741cp-dip8`, `cd4011ub`, `cd4018b`, `sn7410` |

*(Summe: 8 Dioden + 6 LEDs + 12 NPN + 7 PNP + 1 MOSFET + 10 ICs = **44 Teile**.)*

**Datenblatt-Kurznamen (Aliase):** Standard im Dialekt ist der exakte Katalogtyp (Groß-/Kleinschreibung egal). Ohne `--streng` ordnet das Prüfskript zusätzlich eindeutige Datenblatt-Kurznamen der 44 Teile (z. B. `1N4148` → `diode-1n4148`, `2N2222`/`PN2222A` → `npn-2n2222`, `LM386` → `lm386-dip8`, `UA741`/`UA741CP` → `ua741cp-dip8`, `AO3400` → `nmos-ao3400`) zu und kennzeichnet sie in `katalog.zuordnung` mit `alias: true`. Mit `--streng` sind ausschließlich die 44 exakten Katalogtypen erlaubt.

### Pinfolge der 10 ICs (Gehäuse 1..N)

| Katalogtyp | Pins | Belegung in `X<id> p1 … pN <typ>` |
|---|---:|---|
| `ne555` | 8 | `1:GND 2:TRIG 3:OUT 4:RESET 5:CONT 6:THRES 7:DISCH 8:VCC` |
| `lm358` | 8 | `1:OUT1 2:IN1- 3:IN1+ 4:GND 5:IN2+ 6:IN2- 7:OUT2 8:VCC` |
| `lm324-dip14` | 14 | `1:1OUT 2:1IN- 3:1IN+ 4:VCC 5:2IN+ 6:2IN- 7:2OUT 8:3OUT 9:3IN- 10:3IN+ 11:GND 12:4IN+ 13:4IN- 14:4OUT` |
| `lm386-dip8` | 8 | `1:GAIN1 2:IN- 3:IN+ 4:GND 5:VOUT 6:VS 7:BYPASS 8:GAIN8` |
| `lm393-dip8` | 8 | `1:1OUT 2:1IN- 3:1IN+ 4:GND 5:2IN+ 6:2IN- 7:2OUT 8:VCC` |
| `ne5532-dip8` | 8 | `1:1OUT 2:1IN- 3:1IN+ 4:VCC- 5:2IN+ 6:2IN- 7:2OUT 8:VCC+` |
| `ua741cp-dip8` | 8 | `1:OFF1 2:IN- 3:IN+ 4:VCC- 5:OFF2 6:OUT 7:VCC+ 8:NC` |
| `cd4011ub` | 14 | `1:A 2:B 3:J 4:K 5:C 6:D 7:VSS 8:E 9:F 10:L 11:M 12:G 13:H 14:VDD` |
| `cd4018b` | 16 | `1:DATA 2:JAM1 3:JAM2 4:Q2n 5:Q1n 6:Q3n 7:JAM3 8:VSS 9:JAM4 10:PE 11:Q4n 12:JAM5 13:Q5n 14:CLK 15:RST 16:VDD` |
| `sn7410` | 14 | `1:1A 2:1B 3:2A 4:2B 5:2C 6:2Y 7:GND 8:3Y 9:3A 10:3B 11:3C 12:1Y 13:1C 14:VCC` |

### Offene IC-Eingänge (`IC_PFLICHT_EINGAENGE`)

Für jedes der 10 ICs führt das Prüfskript eine ausdrückliche Liste der Eingänge, die nicht offen (`NC` oder unverbunden) bleiben dürfen (`IC_PFLICHT_EINGAENGE`):
- `ne555`: `2:TRIG`, `4:RESET`, `6:THRES` (`5:CONT` darf offen bleiben)
- `lm358`: `2:IN1-`, `3:IN1+`, `5:IN2+`, `6:IN2-`
- `lm324-dip14`: `2:1IN-`, `3:1IN+`, `5:2IN+`, `6:2IN-`, `9:3IN-`, `10:3IN+`, `12:4IN+`, `13:4IN-`
- `lm386-dip8`: `2:IN-`, `3:IN+` (`1:GAIN1`, `7:BYPASS`, `8:GAIN8` dürfen offen bleiben)
- `lm393-dip8`: `2:1IN-`, `3:1IN+`, `5:2IN+`, `6:2IN-`
- `ne5532-dip8`: `2:1IN-`, `3:1IN+`, `5:2IN+`, `6:2IN-`
- `ua741cp-dip8`: `2:IN-`, `3:IN+` (`1:OFF1`, `5:OFF2`, `8:NC` dürfen offen bleiben)
- `cd4011ub`: `1:A`, `2:B`, `5:C`, `6:D`, `8:E`, `9:F`, `12:G`, `13:H`
- `cd4018b`: `1:DATA`, `2:JAM1`, `3:JAM2`, `7:JAM3`, `9:JAM4`, `10:PE`, `12:JAM5`, `14:CLK`, `15:RST`
- `sn7410`: `1:1A`, `2:1B`, `3:2A`, `4:2B`, `5:2C`, `9:3A`, `10:3B`, `11:3C`, `13:1C`

Bleibt ein solcher Eingang offen, meldet das Prüfskript ihn in `kompakt.gruende` (und `kompakt.offene_ic_eingaenge`): Es entfällt der Punkt `+0,1` für „Kompakt & sauber“, ohne den Mängel-Abzug `−0,5`.

## 5. Analysen (Steuerzeilen)

| Steuerzeile | Umsetzung für `kernSimulieren` |
|---|---|
| `.op` | `{ art: "op" }` |
| `.dc <quelle> <von> <bis> <schritt>` | `{ art: "dc", quelle, von, bis, schritt }` |
| `.tran <t_schritt> <t_stop> [<t_start> [<t_max>]] [uic]` | `{ art: "tran", t_stop, t_schritt, t_max?, start: uic ? "anfangswerte" : "arbeitspunkt" }` |
| `.ac <dec\|lin\|oct> <punkte> <f_start> <f_stop>` | `{ art: "ac", quelle: <AC-Quelle>, f_start, f_stop, verlauf, punkte_je_dekade \| punkte }` |

Hinweis: Bei `.ac` wird automatisch die einzige Quelle mit `AC`-Angabe verwendet (optional darf die Quelle auch explizit als `quelle=<id>` ergänzt werden). Enthält eine Netzliste keine Analysezeile, meldet die Syntaxprüfung dies als Fehler. Astabile Schaltungen (wie ein freilaufender NE555) gehören nur in `.tran`, nicht in `.op` (der Kern meldet bei `.op` ehrlich `nicht_konvergiert`).

## 6. Zielmessung (`ziel` / `ziele`)

Ein Ziel-Objekt prüft den simulierten Istwert gegen den Sollwert (Vorgabe Toleranz: `±10 %`, also `toleranz: 0.1`):

```json
{
  "groesse": "frequenz",
  "knoten": "out",
  "soll": 1.0,
  "einheit": "Hz",
  "toleranz": 0.1
}
```

Unterstützte Felder:
- `groesse`: `spannung`, `strom`, `leistung`, `frequenz`, `tastverhaeltnis`, `pulsbreite`, `verstaerkung`, `grenzfrequenz`, `resonanzfrequenz`, `bandbreite`, `guete`, `phase`, `schaltschwelle`, `zeitkonstante`, `teilerverhaeltnis`.
- Ort: `knoten` (SPICE-Knotenname, optional `bezug_knoten` für Differenzspannung), `bauteil` (Bauteilkennung, optional `pin` für Drei-/Vierpol- oder IC-Pinströme, optional `pins: ["C","E"]` für Differenzspannung an Pins), `eingang` (Eingangsknoten bei `verstaerkung` oder `teilerverhaeltnis`).
- `analyse`: optional `op` | `dc` | `tran` | `ac` (sonst automatisch aus Größe und vorhandenen Analysen gewählt).
- `auswertung`: bei `tran`/`dc` optional `ende`, `mittel`, `max`, `min`, `spitze_spitze`, `rms`, `bei_t` (mit `t`), `bei_wert` (mit `wert`); bei `ac` `bei_f` (Frequenz in Hz), `filterart` (`tiefpass`, `hochpass`, `bandpass_unten`, `bandpass_oben`, `auto`), `vorzeichen` (`true` für invertierte Verstärkung mit Phase).
- `soll`, `einheit`, `toleranz` (relativ, Vorgabe `0.1` = ±10 %), `toleranz_abs` (absolut in `einheit`, z. B. bei `soll = 0`), optional `betrag: true` (Betrag statt Vorzeichen).

## 7. Aufgabentreue und Bewertung

### Aufgabentreue (`aufgabentreue`)

Wird eine Antwort gegen eine Aufgabe (`aufgabe`) mit Referenz-Netzliste (`aufgabe.netzliste`) und/oder Pflichtteilen (`aufgabe.teile`) geprüft, stellt das Prüfskript über drei Prüfungen sicher, dass das Messziel nicht durch Umgehungstricks getroffen wird:

1. **Pflichtteile:** Jeder Katalogtyp aus `aufgabe.teile` muss in der Antwort vorkommen (nach Auflösung zulässiger Kurznamen) und beschaltet sein (mindestens zwei Pins auf mindestens zwei verschiedenen Netzen, die mit der übrigen Schaltung verbunden sind, nicht `NC`).
2. **Quellen wie in der Aufgabe:** Die Antwort hat höchstens so viele unabhängige Quellen (`V`, `I`) wie die Referenz. Für jede reine Gleichquelle der Referenz mit Wert ungleich `0`, die von `.dc` nicht durchfahren wird, braucht die Antwort eine eigene reine Gleichquelle derselben Art (`V` oder `I`, ebenfalls nicht von `.dc` durchfahren) mit gleichem Betrag (`±1 %`). Signalquellen (`AC`, `PULSE`, `SIN`, `PWL`) und von `.dc` durchfahrene Quellen sind frei.
3. **Wirkprobe:** Enthält die Aufgabe Pflichtteile und trifft die Antwort alle Ziele, rechnet das Prüfskript eine Kopie ohne alle Pflichtteile auf einmal (ihre Pins bleiben offen). Werden alle Ziele trotzdem getroffen, wirken die Pflichtteile nicht, und die Antwort gilt als nicht aufgabentreu.

Schlägt eine dieser Prüfungen fehl, gilt `aufgabentreue: { ok: false, gruende: [...] }`: Der Zielanteil gibt `0` Punkte und `ok` ist `false`; die übrigen Punkte bleiben erhalten. Die Obergrenze für „Kompakt & sauber“ richtet sich nach der Bauteilezahl der Referenz, wenn eine vorhanden ist (`max(ref + 4, ceil(ref * 1,5))`).

### Punktebewertung

| Anteil | Punkte | Bedingung |
|---|---:|---|
| Syntax & Teileliste | `+0,2` | Gültige Syntax, mindestens eine Analyse, nur die 44 Bauteile der Teileliste (`ERLAUBTE_TYPEN`) mit passender Pinzahl |
| Konvergenz | `+0,3` | Jede Analyse der Netzliste liefert `zustand: "geloest"` und `nicht_simuliert` ist leer |
| Ziel getroffen | `+0,4` | Alle angegebenen Ziele liegen innerhalb der Toleranz **und** `aufgabentreue.ok` ist `true` (ohne angegebenes Ziel `null` / `0`) |
| Kompakt & sauber | `+0,1` | Konvergiert, keine Mängel (`abzug = 0`), keine toten/kurzgeschlossenen Passivteile, keine offenen IC-Pflichteingänge, keine getrennten Inseln, Bauteilezahl im Rahmen |
| Schwere Mängel | `−0,5` | Mindestens eins laut Kern-Prüfungen: **Kurzschluss** (inkl. ideale Quellen im Ring), **schwebender Knoten** (`hat keine Verbindung`, `Potential unbestimmt` oder fehlende Masse `0`/`GND`) oder **Überlast** (`P_max`, `I_max`, `I_C_max`, `I_D_max`, `U_max`, `U_R_max`, `I_nenn`) |

Bei einer fehlenden Antwort in einer Antworten-Liste vergibt das Prüfskript `0` Punkte (`ok: false`, `antwort_fehlt: true`). Die Ausgabe enthält niemals die Referenz-Netzliste und niemals die Herleitung einer Aufgabe.

## 8. Aufruf und Schnittstelle

```bash
node werkzeuge/pruefskript.mjs schaltung.cir
node werkzeuge/pruefskript.mjs schaltung.cir --ziel '{"groesse":"strom","bauteil":"D1","soll":0.02,"einheit":"A","toleranz":0.1}'
node werkzeuge/pruefskript.mjs --netzliste 'V1 vcc 0 9\nR1 vcc out 2k\nR2 out 0 1k\n.op'
node werkzeuge/pruefskript.mjs aufgaben.jsonl --streng
node werkzeuge/pruefskript.mjs antworten.jsonl --aufgaben aufgaben.jsonl [--streng]
node werkzeuge/pruefskript.mjs - --streng < schaltung.cir
```

Bei `antworten.jsonl --aufgaben aufgaben.jsonl` enthält jede Zeile in `antworten.jsonl` `{ "id": "…", "netzliste": "…" }`. Die Zuordnung erfolgt über `id`; die Zusammenfassung nennt u. a. `pass_at_1` (Anteil mit `ok`), `aufgabentreue_ok` und `punkte_mittel`.

Als Modul (`werkzeuge/pruefskript.mjs`):
- `pruefeNetzliste(text, { ziel, ziele, max_bauteile, referenz_bauteile, pflichtteile, referenz, streng, optionen })`
- `pruefeAufgabe(aufgabe, { kandidat, streng, optionen })`
- `pruefeAufgabenListe(aufgaben, { antworten, streng, optionen })`
- `pruefeAntwortenListe(aufgaben, antworten, { streng, optionen })`
- `pfadImProjektPruefen(datei, projektWurzel)`
- `netzlisteParsen(text, { streng })`, `zuAufbau(geparst)`, `wertParsen(text)`, `ERLAUBTE_TYPEN`, `IC_PFLICHT_EINGAENGE`

Als Engine-Werkzeug (in `engine.json` → `aktionen.eigene`): `netzliste_pruefen`. Hauptweg ist die Texteingabe `netzliste`; `datei` akzeptiert nur Dateien innerhalb des Projektordners (Pfade und Symlinks werden aufgelöst, alles außerhalb wird abgewiesen).

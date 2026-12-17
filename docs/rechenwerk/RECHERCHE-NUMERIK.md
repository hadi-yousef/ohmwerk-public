# Rechenwerk für Ohmwerk: Numerik, Bauteilmodelle, Validierung und Werkzeuge

**Auftrag:** · **Stand:** 16.12.2026  
**Ausgangspunkt:** Ohmwerks heutiger Rechenkern (`kern/`, Rust, ohne Fremdpakete) rechnet ausschließlich stationären Gleichstrom per Modified Nodal Analysis (MNA) mit dichter Gauß-Elimination, stückweise linearen Halbleitermodellen und einer Shockley-Diode mit einfachem Newton-Verfahren ([`kern/VERTRAG.md`](../../kern/VERTRAG.md), [`kern/src/loeser.rs`](../../kern/src/loeser.rs), [`kern/src/modelle.rs`](../../kern/src/modelle.rs)).  
**Ziel dieser Recherche:** Mathematisch saubere, belegte Grundlage für den Ausbau zu einem SPICE-artigen Schaltungssimulator (DC-Arbeitspunkt, DC-Sweep, Zeitbereich/Transient, Wechselstrom-Kleinsignal/AC) im Einklang mit [`docs/STANDARDS.md`](../STANDARDS.md) („Nichts erfinden“, jede Größe belegt, nachvollziehbarer Rechenweg, keine verborgenen Tricks).

> **Hinweis zu den physikalischen Konstanten und der Temperatur:** Seit der SI-Neudefinition 2019 sind Boltzmann-Konstante `k_B = 1,380 649 · 10⁻²³ J/K` ([NIST](https://physics.nist.gov/cgi-bin/cuu/Value?k)) und Elementarladung `q = 1,602 176 634 · 10⁻¹⁹ C` ([NIST](https://physics.nist.gov/cgi-bin/cuu/Value?e)) exakt festgelegt. SPICE3 und ngspice rechnen standardmäßig bei `TEMP = TNOM = 27 °C = 300,15 K` (`U_T = k_B · T / q ≈ 25,864 9 mV`, [`const.h`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/include/ngspice/const.h)). Ohmwerk nutzt bisher `U_T = 25,69 mV` (`25 °C = 298,15 K` in [`kern/src/modelle.rs`](../../kern/src/modelle.rs)). Für einen exakten Abgleich mit ngspice muss die Temperatur als ausdrücklicher Parameter (`TEMP`, Vorgabe fest dokumentieren, z. B. `27 °C` für SPICE-Kompatibilität oder `25 °C` entsprechend Datenblatt-Norm) geführt werden.

---

## 1. Formulierung: Modified Nodal Analysis (MNA)

### 1.1 Grundgleichung des Netzwerks

Die Modified Nodal Analysis (Ho, Ruehli & Brennan 1975, [DOI 10.1109/TCS.1975.1084079](https://doi.org/10.1109/TCS.1975.1084079); Najm 2010, Kap. 2) erweitert das klassische Knotenpotentialverfahren um ausgewählte Zweigströme, damit ideale Spannungsquellen, Induktivitäten und stromgesteuerte Elemente direkt ohne Ersatzelemente darstellbar sind.

Ein Netzwerk mit `N` freien Knoten (ohne den Bezugsknoten `0` mit `φ₀ = 0`) und `M` expliziten Zweigströmen führt auf den Unbekanntenvektor `x ∈ ℝ^(N+M)`:

```text
x = [ φ₁, …, φ_N,  i₁, …, i_M ]ᵀ
```

Im allgemeinen zeitabhängigen, nichtlinearen Fall bildet die MNA ein System differential-algebraischer Gleichungen (DAE, Gear 1971, [DOI 10.1109/TCT.1971.1083221](https://doi.org/10.1109/TCT.1971.1083221); Najm 2010, Kap. 2 & 5):

```text
f(x(t)) + d/dt q(x(t)) = b(t)
```

Für lineare, zeitinvariante Netze zerfällt dies in die Blockmatrixform:

```text
┌ G   B ┐ ┌ φ(t) ┐   ┌ C_N   0 ┐   d ┌ φ(t) ┐   ┌ i_s(t) ┐
│       │ │      │ + │         │ · ── │      │ = │        │
└ C   D ┘ └ i(t) ┘   └  0   −L ┘   dt └ i(t) ┘   └ u_s(t) ┘
```

- `G` (`N × N`): statische Leitwertmatrix aus Widerständen und VCCS.
- `B` (`N × M`) und `C` (`M × N`): Inzidenzmatrizen der Zweigströme und gesteuerten Spannungsbedingungen; ohne gesteuerte Quellen gilt `C = Bᵀ`.
- `D` (`M × M`): Koppelt Zweigströme untereinander (Innenwiderstände von Spannungsquellen, `R_DC` von Spulen, CCVS).
- `C_N` (`N × N`): Kapazitätsmatrix der Knoten; `L` (`M × M`): Induktivitätsmatrix (einschließlich Gegeninduktivitäten `M_ij` auf Nebendiagonalen).
- Die ersten `N` Zeilen stellen die Kirchhoffsche Knotenregel (`∑ I_ab = ∑ I_zu`) dar, die letzten `M` Zeilen die Zweiggleichungen der Elemente mit explizitem Strom.

**Vorzeichenkonvention (wie in SPICE und im heutigen [`kern/src/loeser.rs`](../../kern/src/loeser.rs)):** Ein Zweigstrom `i_k` fließt intern vom Knoten `a` (`+`) zum Knoten `b` (`−`). Damit tritt `+i_k` in Zeile `a` (Strom verlässt Knoten `a`) und `−i_k` in Zeile `b` (Strom fließt in Knoten `b`) auf. Bei einer unabhängigen Stromquelle `I` von `a` nach `b` steht `−I` auf der rechten Seite in Zeile `a` und `+I` in Zeile `b`.

### 1.2 Elementstempel (Stamps)

Jedes Bauteil addiert seine Beiträge direkt in die Systemmatrix `A` (bzw. `G` und `C_mat`) und die rechte Seite `b` (Ho et al. 1975; Najm 2010, Kap. 2.4; Pillage, Rohrer & Visweswariah 1995, Kap. 2). Einträge für den Bezugsknoten `0` entfallen.

#### Passive und unabhängige Elemente

| Element | Gleichung | Unbekannte | Einträge in `G` / `A` | Einträge in `C_mat` (d/dt) | Rechte Seite `b` |
|---|---|---|---|---|---|
| **Widerstand `R` / Leitwert `G = 1/R`** (`a`–`b`) | `i = G · (φ_a − φ_b)` | keine | `(a,a) += G`, `(a,b) −= G`, `(b,a) −= G`, `(b,b) += G` | — | — |
| **Kapazität `C`** (`a`–`b`) | `i = C · d(φ_a − φ_b)/dt` | keine | im Zeitbereich: Begleitmodell `G_eq` (Abschn. 3.1); in AC: `jωC` | `(a,a) += C`, `(a,b) −= C`, `(b,a) −= C`, `(b,b) += C` | im Zeitbereich: `I_eq` |
| **Induktivität `L` mit `R_DC`** (`a`–`b`) | `φ_a − φ_b − R_DC·i_L − L·di_L/dt = 0` | `i_L` (Index `k`) | `(a,k) += 1`, `(b,k) −= 1`, `(k,a) += 1`, `(k,b) −= 1`, `(k,k) −= R_DC` (Zeitbereich: `−(R_DC + R_eq)`) | `(k,k) −= L` | Zeitbereich: `U_eq` (Abschn. 3.1) |
| **Unabh. Spannungsquelle `U_0` mit `R_i`** (`a`=`+`, `b`=`−`) | `φ_a − φ_b − R_i·i_U = U_0` | `i_U` (Index `k`) | `(a,k) += 1`, `(b,k) −= 1`, `(k,a) += 1`, `(k,b) −= 1`, `(k,k) −= R_i` | — | `(k) += U_0` |
| **Unabh. Stromquelle `I_0`** (von `a` nach `b`) | `i_ab = I_0` | keine | — | — | `(a) −= I_0`, `(b) += I_0` |

*Hinweis zu Ohmwerk:* Der Stempel für `U_0` mit `R_i` entspricht exakt `Matrix::spannung` in [`kern/src/loeser.rs`](../../kern/src/loeser.rs). Bei `L` vermeidet die MNA-Zweigstromform mit `−R_DC` auf der Diagonale sowohl einen zusätzlichen Innenknoten als auch Division durch Null bei `R_DC = 0` oder `h → ∞` im Gleichstromfall (`L·d/dt → 0`).

#### Alle vier gesteuerten Quellen

Steuerknoten seien `c` (`+`) und `d` (`−`), Ausgangsknoten `a` (`+`) und `b` (`−`). Bei stromgesteuerten Quellen ist `i_c` der Zweigstrom eines steuernden Elements (Index `m`; liegt kein Zweigstrom vor, wird eine `0-V`-Messquelle in Reihe geschaltet). Quellen: Ho et al. (1975, Tab. I); Najm (2010, Abschn. 2.4.3); Vladimirescu (1994, Kap. 2.3).

| Quelle (SPICE) | Gleichung | Neue Unbekannte | Matrixstempel in `A` |
|---|---|---|---|
| **VCCS (`G`)** | `i_ab = g_m · (φ_c − φ_d)` | keine | `(a,c) += g_m`, `(a,d) −= g_m`, `(b,c) −= g_m`, `(b,d) += g_m` |
| **VCVS (`E`)** | `φ_a − φ_b − μ · (φ_c − φ_d) = 0` | `i_E` (Index `k`) | `(a,k) += 1`, `(b,k) −= 1`, `(k,a) += 1`, `(k,b) −= 1`, `(k,c) −= μ`, `(k,d) += μ` |
| **CCCS (`F`)** | `i_ab = β · i_c` | keine (nutzt `m`) | `(a,m) += β`, `(b,m) −= β` |
| **CCVS (`H`)** | `φ_a − φ_b − r_m · i_c = 0` | `i_H` (Index `k`, nutzt `m`) | `(a,k) += 1`, `(b,k) −= 1`, `(k,a) += 1`, `(k,b) −= 1`, `(k,m) −= r_m` |

### 1.3 Zweigströme, ideale Schalter und `gmin`

- **Zweigströme:** Jeder Strom durch einen Widerstand folgt nachträglich aus `i = (φ_a − φ_b)/R`. Für Ströme durch ideale Verbindungen (Drahtbrücken ohne Länge, geschlossene ideale Schalter, Sicherungen ohne `R`, Messpunkte für CCCS/CCVS) stempelt SPICE eine `0-V`-Spannungsquelle (`U_0 = 0`, `R_i = 0`). Bilden mehrere ideale Spannungsquellen oder `0-V`-Zweige eine geschlossene Schleife, wird die Matrix singulär — genau diese Ring-Prüfung besitzt Ohmwerk bereits ([`kern/VERTRAG.md`](../../kern/VERTRAG.md), Abschn. 3.3) und muss sie im ausgebauten Kern beibehalten.
- **Ideale Schalter:** Ein idealer Schalter hat im Zustand „aus“ den Leitwert `0` und im Zustand „an“ die Zweiggleichung `φ_a − φ_b = 0` (`0-V`-Quelle). Weil sich dadurch die Matrixdimension und die Besetzungsstruktur zwischen „an“ und „aus“ ändern (und eine geschlossene Schleife mit einer Spannungsquelle zur Singularität führt), verwenden SPICE-Simulatoren stattdessen feste endliche Widerstände `R_on` (z. B. `1 mΩ` bis `1 Ω`) und `R_off` (z. B. `10¹² Ω = 1/gmin`; Details zu ideal vs. glatt in Abschn. 6.12).
- **Minimalleitwert `gmin`:** In SPICE3 und ngspice ist `GMIN = 10⁻¹² S` (`1 TΩ`, [`cktntask.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktntask.c)) standardmäßig parallel zu jedem nichtlinearen pn-Übergang geschaltet (Nagel 1975, Kap. 4; Kundert 1995, Kap. 2). Zusätzlich verhindert ein Hilfsleitwert gegen Masse (`rshunt` bzw. `gmin` je Knoten, wie in [`kern/src/loeser.rs`](../../kern/src/loeser.rs) Zeile 180) singuläre Matrizen bei schwebenden Knoten (z. B. hinter einem offenen Schalter, Kondensator in DC oder an der isolierten Sekundärseite eines Optokopplers). **Wichtig für die Genauigkeit:** `gmin = 10⁻¹² S` erzeugt bei `10 V` einen Leckstrom von `10 pA`. Bei hochohmigen Schaltungen (`> 100 MΩ`) oder Sperrstrommessungen im pA-Bereich muss der Einfluss transparent bleiben und darf nicht still verfälschen.

---

## 2. Arbeitspunkt (DC Operating Point und DC-Sweep)

### 2.1 Newton-Raphson in Begleitmodell-Form

Das nichtlineare Gleichungssystem des Gleichstrom-Arbeitspunkts lautet `F(x) = 0`. Das Newton-Raphson-Verfahren linearisiert `F` im Schritt `k` um `x^(k)` mittels der Jacobi-Matrix `J(x^(k)) = ∂F/∂x |_{x^(k)}` (Nagel 1975, Kap. 4; Najm 2010, Kap. 4.2):

```text
J(x^(k)) · Δx^(k) = −F(x^(k)),     x^(k+1) = x^(k) + Δx^(k)
```

In Schaltungssimulatoren wird meist die mathematisch äquivalente, aber direkt stempelbare Form gelöst:

```text
J(x^(k)) · x^(k+1) = J(x^(k)) · x^(k) − F(x^(k))
```

Für einen nichtlinearen Zweipol `i = f(u)` ergibt die Linearisierung am Punkt `u^(k)` ein **lineares Begleitmodell** aus differenziellem Leitwert und paralleler Ersatzstromquelle:

```text
i^(k+1) ≈ g_eq^(k) · u^(k+1) + I_eq^(k)
mit   g_eq^(k) = (∂f/∂u)|_{u^(k)},     I_eq^(k) = f(u^(k)) − g_eq^(k) · u^(k)
```

Bei mehrpoligen Bauteilen (z. B. BJT mit `i_C(u_BE, u_BC)` oder MOSFET mit `i_D(u_GS, u_DS, u_BS)`) liefert jede partielle Ableitung einen VCCS-Stempel (`g_m`, `g_ds`, `g_mb`), während der Reststrom `I_eq = i(u^(k)) − ∑ (∂i/∂u_j)·u_j^(k)` als unabhängige Stromquelle gestempelt wird (Najm 2010, Abschn. 4.3). In der Nähe einer einfachen Lösung mit Lipschitz-stetiger Jacobi-Matrix konvergiert Newton-Raphson **quadratisch** (`‖e^(k+1)‖ ≤ c · ‖e^(k)‖²`). Voraussetzung ist allerdings, dass alle Bauteilgleichungen mindestens `C¹`-stetig sind — genau deshalb müssen die heutigen stückweise linearen Umschaltmodelle in Ohmwerk durch stetig differenzierbare Modelle ergänzt oder ersetzt werden.

### 2.2 Konvergenzkriterien nach SPICE3 / ngspice

Ein Newton-Schritt gilt in SPICE3 und ngspice erst dann als konvergiert, wenn **beide** Kriterien gleichzeitig erfüllt sind (Quarles 1989, [UCB/ERL M89/42](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1989/1216.html); ngspice [`niconv.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/maths/ni/niconv.c) und [`dioload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/dioload.c); Kundert 1995, Kap. 2.2):

1. **Knotenspannungs- und Zweigstromänderung** (für alle Unbekannten `j`):
   ```text
   Spannungen:  |φ_j^(k+1) − φ_j^(k)| ≤ RELTOL · max(|φ_j^(k+1)|, |φ_j^(k)|) + VNTOL
   Zweigströme: |i_j^(k+1) − i_j^(k)| ≤ RELTOL · max(|i_j^(k+1)|, |i_j^(k)|) + ABSTOL
   ```
2. **Nichtlineare Zweigströme** (Vergleich zwischen dem linearisierten Strom `î^(k+1) = i^(k) + g_eq·Δu` und dem tatsächlichen Bauteilmodell `i(u^(k+1))` für jedes nichtlineare Element):
   ```text
   |i(u^(k+1)) − î^(k+1)| ≤ RELTOL · max(|i(u^(k+1))|, |î^(k+1)|) + ABSTOL
   ```
3. **KCL-Residuum (Empfehlung nach Kundert 1995, Kap. 2.2.2):** Allein eine kleine Schrittweite `Δx` schützt bei sehr steilen Kennlinien oder hoher Konditionszahl nicht vor einer noch offenen Knotenregel-Verletzung. Daher sollte Ohmwerk zusätzlich direkt das Residuum prüfen:
   ```text
   |∑_{Zweige an Knoten n} i_z(x^(k+1))| ≤ RELTOL · ∑ |i_z(x^(k+1))| + ABSTOL
   ```
4. **Spannungsbegrenzung inaktiv:** Wurde im Schritt `k` eine Knotenspannung durch `pnjlim` oder `fetlim` begrenzt (`icheck = 1`), ist Konvergenz explizit gesperrt — es folgt mindestens eine weitere unbegrenzte Iteration.

#### Standard-Toleranzen und Iterationsgrenzen (ngspice [`cktntask.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktntask.c) und [ngspice-46-Handbuch](https://sourceforge.net/projects/ngspice/files/ng-spice-rework/old-releases/46/ngspice-46-manual.pdf/download), Abschn. 15.1.1)

| Parameter | Bedeutung | Vorgabewert | Einheit |
|---|---|---|---|
| `RELTOL` | Relative Fehlertoleranz | `10⁻³` (`0,1 %`) | — |
| `VNTOL` | Absolute Spannungstoleranz | `10⁻⁶` (`1 µV`) | V |
| `ABSTOL` | Absolute Stromtoleranz | `10⁻¹²` (`1 pA`) | A |
| `CHGTOL` | Absolute Ladungstoleranz (Transient-LTE) | `10⁻¹⁴` (`10 fC`) | C |
| `GMIN` | Minimalleitwert | `10⁻¹²` (`1 pS`) | S |
| `ITL1` | Max. Newton-Runden im DC-Arbeitspunkt | `100` | — |
| `ITL2` | Max. Newton-Runden je DC-Sweep-Punkt | `50` | — |
| `ITL4` | Max. Newton-Runden je Zeitschritt (Transient) | `10` | — |

### 2.3 Spannungsbegrenzung (`pnjlim` und `fetlim`)

Ohne Schrittbegrenzung schießt Newton-Raphson bei exponentiellen Kennlinien (`e^(u/(N·U_T))`) sofort in den Überlauf (`e^709 > f64::MAX`) oder pendelt zwischen Durchlass- und Sperrbereich.

#### `DEVpnjlim` für pn-Übergänge (Diode, LED, BJT-Übergänge)

Ausgangspunkt ist die kritische Spannung `V_crit`, bei welcher der Krümmungsradius der Exponentialfunktion minimal ist (Nagel 1975, Abschn. 4.3; ngspice [`diotemp.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/diotemp.c)):

```text
V_crit = v_t · ln( v_t / (√2 · I_S) )     mit v_t = N · U_T
```

Der exakte Algorithmus aus ngspice [`devsup.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/devsup.c) (Quarles 1985, ergänzt um die Sperrbegrenzung von A. Gillespie 2000) lautet:

- **Vorwärtsbegrenzung:** Falls `v_new > V_crit` und `|v_new − v_old| > 2·v_t`, setze `icheck = 1` und:
  - Wenn `v_old > 0`: `arg = (v_new − v_old) / v_t`.
    - In SPICE3/ngspice (`devsup.c`): bei `arg > 0`: `v_new = v_old + v_t · (2 + ln(arg − 2))`; bei `arg ≤ 0`: `v_new = v_old − v_t · (2 + ln(2 − arg))`. *(Achtung, bekanntes Detail: Für `arg` sehr knapp über `2`, etwa `2,01`, wird `2 + ln(0,01) < 0`, sodass der Schritt sogar die Richtung umkehren kann; die SPICE2-Formel `v_old + v_t · ln(1 + arg)` nach Nagel 1975 vermeidet diesen Vorzeichenwechsel bei `arg → 2⁺`, sofern `arg > 0` bleibt.)*
  - Wenn `v_old ≤ 0`: `v_new = v_t · ln(v_new / v_t)`.
- **Sperrbegrenzung:** Falls `v_new < 0`, berechne die Untergrenze `arg = −v_old − 1` (falls `v_old > 0`) bzw. `arg = 2·v_old − 1` (falls `v_old ≤ 0`). Ist `v_new < arg`, begrenze auf `v_new = arg` und setze `icheck = 1`.
- **Zener-Durchbruch:** Liegt `v_d < min(0, −BV + 10·v_t)` vor, spiegelt [`dioload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/dioload.c) die Spannung um `−BV` (`v_tmp = −(v_d + BV)`), wendet `DEVpnjlim` auf `v_tmp` an und transformiert zurück (`v_d = −(v_tmp + BV)`).

*Vergleich mit dem heutigen Ohmwerk-Kern:* `begrenze` in [`kern/src/loeser.rs`](../../kern/src/loeser.rs) (Z. 127–134) prüft weder `V_crit`, noch negative Schritte/Sperrspannungen, noch Zenerdurchbruch, noch das Flag `icheck`.

#### `DEVfetlim` und `DEVlimvds` für MOSFET / JFET

Für die Gate-Source-Spannung `v_GS` definiert [`devsup.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/devsup.c) dynamische Schrittfenster relativ zur Schwellenspannung `V_to` (`v_tox = V_to + 3,5 V`, `Δv = v_new − v_old`):

```text
v_tsthi = |2 · (v_old − V_to)| + 2
v_tstlo = |v_old − V_to| + 1
```

- Stark eingeschaltet (`v_old ≥ v_tox`): nach oben max. `+v_tsthi`; nach unten max. `−v_tstlo` bzw. nicht unter `V_to + 2 V`.
- Übergangsbereich (`V_to ≤ v_old < v_tox`): nach oben max. `V_to + 4 V`; nach unten max. `V_to − 0,5 V`.
- Sperrbereich (`v_old < V_to`): nach unten max. `−v_tsthi`; nach oben max. `min(v_old + v_tstlo, V_to + 0,5 V)`.

Zusätzlich begrenzt `DEVlimvds` die Drain-Source-Spannung `v_DS` (bei `v_old < 3,5 V` auf `[−0,5 V; 4 V]`, bei `v_old ≥ 3,5 V` nach oben auf `3·v_old + 2 V` und nach unten auf mindestens `2 V`), um Kanal-Umpolungssprünge abzufangen.

### 2.4 Homotopie-Verfahren (gmin-Stepping, Source-Stepping, Pseudo-Transient)

Scheitert das direkte Newton-Verfahren innerhalb von `ITL1 = 100` Runden, schaltet ein SPICE-Löser gestuft auf Homotopie-Verfahren um (Najm 2010, Kap. 4.6; Kundert 1995, Kap. 2.3; ngspice [`cktop.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktop.c)):

1. **gmin-Stepping:** Ein großer Parallelleitwert `g_step` (z. B. `10⁻¹ S` oder `10⁻² S`) wird an alle nichtlinearen Übergänge (und optional als Diagonalterm `g_diag` an alle Knoten) gelegt. Das System wird fast linear und konvergiert sofort. Danach wird `g_step` schrittweise um einen Faktor (`gminfactor = 10` in SPICE3, adaptiv mit Schrittweiten-Halbierung bei Fehlschlag im dynamischen gmin-Stepping nach Gillespie) bis auf `GMIN = 10⁻¹² S` abgesenkt; jede Lösung dient als Startwert für den nächsten Schritt. Zum Schluss erfolgt ein Lauf mit `g_step = 0` (nur noch nominelles `GMIN`).
2. **Source-Stepping:** Alle unabhängigen Spannungs- und Stromquellen werden mit einem Skalierungsfaktor `α ∈ [0, 1]` multipliziert. Bei `α = 0` ist `x = 0` die bekannte exakte Lösung. Dann wird `α` schrittweise (z. B. `Δα = 0,1`, bei Nicht-Konvergenz Halbierung von `Δα` bis zu einer Untergrenze `Δα_min = 10⁻⁴`, wie im adaptiven Gillespie-Source-Stepping in `cktop.c`) bis `α = 1` hochgefahren.
3. **Pseudo-Transient (optionaler dritter Rettungsanker):** Jeder Knoten erhält eine fiktive Kapazität `C_pseudo` gegen Masse (und Induktivitäten optional einen Hilfswiderstand); anschließend integriert man mit Backward Euler und wachsender Schrittweite bis `dx/dt → 0` (Najm 2010, Abschn. 4.6.3; `OPtran` in ngspice). Besonders wirksam bei bistabilen Schaltungen (Flip-Flops, Schmitt-Trigger, rückgekoppelte OPVs), bei denen statisches Stepping auf einen instabilen Fixpunkt zulaufen kann.

### 2.5 Erkennen von Nicht-Konvergenz und DC-Sweep

- **Erkennen von Nicht-Konvergenz:** Abbruch und klare Diagnose, wenn (a) `NaN` oder `∞` auftritt, (b) die Matrix numerisch singulär ist (Pivot `|u_kk| ≤ ε_mach · ‖A‖`), (c) das Iterationslimit (`ITL1`, `ITL2`, `ITL4`) erreicht wird oder (d) die Norm der Schrittweite über mehrere Runden pendelt (Grenzzyklus). Die Fehlermeldung soll die **3 Knoten/Bauteile mit größter relativer Verletzung** nennen (wie XSPICE `conv_debug` in ngspice) — deutlich hilfreicher für Nutzer als ein pauschales „keine Konvergenz“.
- **DC-Sweep:** Ein Parameter (Quellenspannung, Quellenstrom, Potentiometer-Stellung oder Temperatur) läuft von `p_start` nach `p_stop` mit Schrittweite `Δp`. Jeder Punkt startet mit dem konvergierten Lösungsvektor `x(p_{k−1})` (Fortsetzungsverfahren, höchstens `ITL2 = 50` Runden). Konvergiert ein Punkt nicht, wird der Schritt rekursiv halbiert (`p_mid = (p_{k−1} + p_k)/2`), gelöst und wieder vorgearbeitet. Bei Schaltungen mit Hysterese (Schmitt-Trigger) hängt die Kurve von der Durchlaufrichtung ab — ein Vorwärts- und Rückwärts-Sweep macht die Hystereseschleife direkt sichtbar.

---

## 3. Zeitbereich (Transient Analysis)

### 3.1 Begleitmodelle für `C` und `L`

Im Zeitbereich wird die DAE `f(x(t)) + d/dt q(x(t)) = b(t)` an diskreten Zeitpunkten `t₀ < t₁ < … < t_n` mit aktueller Schrittweite `h_n = t_n − t_{n−1}` und vorheriger Schrittweite `h_{n−1} = t_{n−1} − t_{n−2}` integriert. **Ladungs- bzw. flussbasierte Formulierung** (`i_C = dq/dt`, `u_L = dΦ/dt` statt `C·du/dt` allein) ist für spannungsabhängige Halbleiterkapazitäten zwingend, weil nur sie Ladungserhaltung garantiert (Kundert 1995, Kap. 4.1; Najm 2010, Kap. 5.5). Für lineare, konstante `C` und `L` gilt `q = C·u` und `Φ = L·i`.

Jedes lineare Mehrschrittverfahren (LMS) drückt `i_n` bzw. `u_n` affin durch den unbekannten Zustand bei `t_n` und bekannte Vergangenheitswerte aus und liefert damit ein **Begleitmodell**, das direkt in die MNA-Matrix gestempelt wird (Nagel 1975, Kap. 5; Najm 2010, Kap. 5.2–5.4):

- **Kapazität `C` (Norton-Form `i_n = G_eq · u_n + I_eq`):** Leitwert `G_eq` zwischen `a` und `b`, Stromquelle `I_eq` von `a` nach `b`.
- **Induktivität `L` mit `R_DC` (MNA-Zweigform `u_n − (R_DC + R_eq) · i_n = U_eq`):** Direkt in der MNA-Zweigzeile `k` ohne extra Knoten (`(k,k) −= R_DC + R_eq`, rechte Seite `(k) += U_eq`). *(Alternativ ist die Norton-Form `i_n = (1/R_eq)·u_n + I_eq` für `R_DC = 0` möglich, doch die MNA-Zweigform liefert den Spulenstrom exakt ohne Verlust an Genauigkeit bei kleinen `h`.)*

| Verfahren | Ordnung / Stabilität | Kapazität `C`: `G_eq` und `I_eq` (`i_n = G_eq·u_n + I_eq`) | Induktivität `L`: `R_eq` und `U_eq` (`u_n − R_eq·i_n = U_eq`, zzgl. `R_DC`) |
|---|---|---|---|
| **Backward Euler (BDF1)** | 1. Ordnung · A-stabil, L-stabil (`R(∞) = 0`) | `G_eq = C / h_n`<br>`I_eq = −(C / h_n) · u_{n−1}` | `R_eq = L / h_n`<br>`U_eq = −(L / h_n) · i_{n−1}` |
| **Trapezregel (TR)** | 2. Ordnung · A-stabil, **nicht** L-stabil (`R(∞) = −1`) | `G_eq = 2C / h_n`<br>`I_eq = −(2C / h_n) · u_{n−1} − i_{n−1}` | `R_eq = 2L / h_n`<br>`U_eq = −(2L / h_n) · i_{n−1} − u_{L,n−1}` *(nur induktiver Anteil `L·di/dt`!)* |
| **Gear 2 / BDF2 (konst. `h`)** | 2. Ordnung · A-stabil, L-stabil (`R(∞) = 0`) | `G_eq = 3C / (2h)`<br>`I_eq = −(2C / h)·u_{n−1} + (C / (2h))·u_{n−2}` | `R_eq = 3L / (2h)`<br>`U_eq = −(2L / h)·i_{n−1} + (L / (2h))·i_{n−2}` |
| **Gear 2 / BDF2 (variabel, `r = h_n / h_{n−1}`)** | 2. Ordnung · A-stabil für konst. `h`, stabil für `r < 1 + √2 ≈ 2,414` | `a₀ = (1 + 2r) / (h_n·(1 + r))`<br>`a₁ = −(1 + r) / h_n`<br>`a₂ = r² / (h_n·(1 + r))`<br>`G_eq = a₀·C`, `I_eq = C·(a₁·u_{n−1} + a₂·u_{n−2})` | dieselben Koeffizienten `a₀, a₁, a₂`:<br>`R_eq = a₀·L`<br>`U_eq = L·(a₁·i_{n−1} + a₂·i_{n−2})` |

*Nachweis für variables BDF2:* Setzt man `r = 1` (`h_n = h_{n−1} = h`), erhält man `a₀ = 3/(2h)`, `a₁ = −2/h`, `a₂ = +1/(2h)`. Alle drei Koeffizienten erfüllen exakt `a₀ + a₁ + a₂ = 0` (Konstanten exakt) und `−a₁·h_n − a₂·(h_n + h_{n−1}) = 1` (lineare Funktionen exakt) sowie die Quadratbedingung (2. Ordnung; Najm 2010, Abschn. 5.3.4; Gear 1971).

*Hinweis zu `u_{L,n−1}` bei der Trapezregel mit `R_DC > 0`:* Im Begleitmodell der Induktivität darf in die Trapez-Historie nur die rein induktive Spannung `u_{L,n−1} = φ_{a,n−1} − φ_{b,n−1} − R_DC · i_{n−1}` eingehen, nicht die gesamte Klemmenspannung! Sonst wird `R_DC` falsch integriert.

*Stabilitätsgrenze nach Dahlquist (1963, [DOI 10.1007/BF01963532](https://doi.org/10.1007/BF01963532)):* Kein A-stabiles lineares Mehrschrittverfahren hat eine Ordnung größer als `2` („Zweite Dahlquist-Schranke“), und unter allen A-stabilen Verfahren 2. Ordnung hat die Trapezregel die kleinste Fehlerkonstante (`1/12` gegenüber `2/9` bei BDF2).

### 3.2 Lokaler Abbruchfehler (LTE) und Schrittweitensteuerung

Der lokale Abbruchfehler (Local Truncation Error, LTE) eines Integrationsverfahrens der Ordnung `k` für eine Zustandsvariable `q` (Ladung eines Kondensators oder Fluss `Φ` einer Induktivität) beträgt (Nagel 1975, Abschn. 5.2; Najm 2010, Abschn. 5.4; ngspice [`cktterr.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktterr.c)):

```text
LTE_q ≈ C_{k+1} · h_n^(k+1) · q^(k+1)(ξ)
bzw. bezogen auf den Strom i = dq/dt:
LTE_i ≈ C_{k+1} · h_n^k · q^(k+1)(ξ)
```

Die Fehlerkonstanten lauten:
- **Backward Euler (`k = 1`):** `C₂ = 1/2 = 0,5`
- **Trapezregel (`k = 2`):** `C₃ = 1/12 ≈ 0,083 33`
- **Gear 2 / BDF2 (`k = 2`):** `C₃ = 2/9 ≈ 0,222 22`

Die `(k+1)`-te Ableitung wird aus den vergangenen `k + 2` gespeicherten Ladungs-/Flusswerten über **Newtonsche dividierte Differenzen** `DD_{k+1}(q)` geschätzt, wobei `q^(k+1) ≈ (k + 1)! · DD_{k+1}(q)`. *(Besonderheit im historischen SPICE3-/ngspice-Code [`cktterr.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktterr.c): SPICE verwendet direkt `factor · |DD_{k+1}|` ohne den Faktor `(k + 1)!` und gleicht dies über den empirischen Faktor `TRTOL = 7` aus; für ein neu geschriebenes Rechenwerk empfiehlt Kundert (1995, Kap. 4.3), die korrekte Skalierung mit `(k + 1)!` zu verwenden und `TRTOL = 1` als klaren Sicherheitsfaktor zu setzen.)*

Die zulässige Strom-/Ladungstoleranz je Energiespeicher folgt direkt aus [`cktterr.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktterr.c):

```text
tol_i   = ABSTOL + RELTOL · max(|i_n|, |i_{n−1}|)
tol_q   = RELTOL · max(|q_n|, |q_{n−1}|, CHGTOL) / h_n
tol     = max(tol_i, tol_q)
```

Daraus folgt der Schrittweitenvorschlag für jedes reaktive Element (Order `k`):

```text
h_neu = ( TRTOL · tol / max(ABSTOL, |LTE_Coeff · q^(k+1)|) )^(1/k)
```

**Steuerungslogik je Zeitschritt** (Nagel 1975, Kap. 5.3; Kundert 1995, Kap. 4.3):
1. Löse das nichtlineare System bei `t_n = t_{n−1} + h_n` (max. `ITL4 = 10` Newton-Runden).
2. **Bei Newton-Fehlschlag:** Verwirf den Schritt, reduziere auf `h_n ← h_n / 8` (SPICE3) bzw. `h_n / 4` und wiederhole.
3. **LTE-Prüfung:** Berechne `h_empf = min_{alle C, L} h_neu`.
   - Ist `h_empf < 0,9 · h_n`: **Verwirf** den Schritt (Fehler zu groß) und wiederhole mit `h_n ← max(0,5 · h_n, 0,9 · h_empf)`.
   - Sonst **akzeptiere** den Schritt und begrenze das Wachstum für den Folgeschritt auf `h_{n+1} = min(2 · h_n, h_empf, h_max)` (bei BDF2 wegen der Stabilitätsgrenze `r < 1 + √2` unbedingt `h_{n+1} ≤ 2 · h_n` einhalten!).
4. **Untergrenze `h_min`:** Sinkt `h_n` unter `h_min` (z. B. `10⁻⁹ · T_stop` oder `10⁻¹⁵ s`), bricht der Löser mit einer klaren Diagnose („Zeitschritt zu klein bei t = …, Ursache: …“) ab statt endlos zu hängen.

### 3.3 Trapez-Klingeln und Gegenmittel

Die Stabilitätsfunktion der Trapezregel auf der Testgleichung `y' = λy` lautet:

```text
R_TR(z) = (1 + z/2) / (1 − z/2)     mit z = h · λ
```

Für steife, stark gedämpfte Eigenwerte mit `Re(λ) ≪ 0` (`|h·λ| ≫ 1`, etwa kleine parasitäre Kapazität an niederohmigem Schalter oder harter Spannungssprung an einer Spule) gilt `R_TR(z) → −1`. Ein anfänglicher Fehler wird also nicht gedämpft, sondern **wechselt in jedem Zeitschritt das Vorzeichen** (`(−1)^n`): Es entsteht unphysikalisches **Trapez-Klingeln** (*trapezoidal ringing*, Kundert 1995, Kap. 4.2.2; Najm 2010, Abschn. 5.3.2).

**Bewährte Gegenmittel:**
1. **Backward-Euler-Start nach jedem Bruchpunkt:** Direkt bei `t = 0` und nach jedem Schaltvorgang/Knickpunkt macht der Löser 1–2 Schritte mit Backward Euler (`R_BE(∞) = 0`), das steife Störanteile sofort wegdämpft, bevor er auf Ordnung 2 schaltet (SPICE3/ngspice-Standard).
2. **Gear 2 (BDF2):** `R_BDF2(∞) = 0` ist L-stabil und unterdrückt Klingeln zuverlässig. Nachteil: Bei sehr schwach gedämpften LC-Schwingkreisen (`Q ≫ 10`) führt BDF2 zu leichter künstlicher numerischer Dämpfung, wenn `h` zu grob ist (Kundert 1995, Kap. 4.2.3).
3. **TR-BDF2 (Bank et al. 1985, [DOI 10.1109/TCAD.1985.1270142](https://doi.org/10.1109/TCAD.1985.1270142)):** Kombiniert innerhalb eines Schrittes `h` eine Trapez-Teilstufe der Länge `γ·h` mit einer BDF2-Teilstufe der Länge `(1 − γ)·h` (optimal `γ = 2 − √2 ≈ 0,585 79`, wodurch beide Teilstufen dieselbe Jacobi-Matrix-Struktur `G + (2/(γh))·C` teilen!). Das Verfahren ist **2. Ordnung, L-stabil, ein-schrittig** (keine Mehrschritt-Vergangenheit nach Bruchpunkten nötig) und vermeidet Trapez-Klingeln ohne die starke Dämpfung von Backward Euler.
4. **Empfehlung für Ohmwerk:** **Trapezregel mit Backward-Euler-Start an Bruchpunkten** als Standard für hohe Genauigkeit bei Schwingkreisen und **Gear 2 (BDF2)** (oder optional **TR-BDF2**) als wählbares, klingelfreies Verfahren für Schalt- und Leistungsschaltungen.

### 3.4 Bruchpunkte (Breakpoints)

Quellen und Schalter mit Unstetigkeiten in Wert oder Ableitung dürfen nicht „übersprungen“ werden, weil sonst der LTE-Schätzer versagt und Flanken zeitlich verschmieren (Nagel 1975, Abschn. 5.3; ngspice [`vsrcacct.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/vsrc/vsrcacct.c)):

- **`PULSE(V₁ V₂ TD TR TF PW PER)`:** Fügt je Periode vier exakte Bruchpunkte ein: `t_0 + TD`, `t_0 + TD + TR`, `t_0 + TD + TR + PW`, `t_0 + TD + TR + PW + TF` (mit `t_0 = k · PER`). Falls `TR = 0` oder `TF = 0` angegeben ist, ersetzt SPICE sie durch eine endliche Standard-Flankenzeit (`T_step`), damit keine unendliche Stromspitze am Kondensator entsteht.
- **`SIN(V_O V_A f TD θ φ)`:** Bruchpunkt bei `t = TD` (Beginn der Schwingung). Außerdem muss `h_max ≤ 1 / (20 · f)` (besser `1 / (40 · f)`) begrenzt werden, damit das Nyquist- und Darstellungsraster sauber abgetastet wird.
- **`PWL(t₁ v₁ t₂ v₂ …)`:** Jeder Stützzeitpunkt `t_k` kommt in die Bruchpunkttabelle.
- **Schaltvorgänge:**
  - *Zeitgesteuerte Taster/Schalter:* Schaltzeitpunkte direkt als Bruchpunkte eintragen.
  - *Spannungs-/stromgesteuerte Schalter (oder Komparatoren mit harter Schwelle):* Wenn die Steuergröße innerhalb eines Schrittes `[t_{n−1}, t_n]` die Schwelle kreuzt, wird der exakte Kreuzungszeitpunkt per Bisektion/Sekantenverfahren bestimmt (*Event-Location*), dort ein Bruchpunkt gesetzt und danach mit Backward Euler fortgesetzt.
- **Look-ahead-Regel vor Bruchpunkten:** Liegt der nächste Bruchpunkt `t_bp` näher als `h_n`, wird `h_n = t_bp − t_{n−1}` gesetzt. Liegt `t_bp` knapp hinter `t_{n−1} + h_n` (z. B. `t_bp − t_{n−1} < 1,1 · h_n`), halbiert SPICE den Schritt auf `(t_bp − t_{n−1}) / 2`, um einen winzigen numerisch schlechten Restschritt unmittelbar vor dem Bruchpunkt zu vermeiden (Kundert 1995, Kap. 4.3.5).

### 3.5 Anfangsbedingungen (Arbeitspunkt vs. UIC)

1. **Standard (DC-Arbeitspunkt bei `t = 0`):** Vor Beginn der Zeitintegration berechnet der Kern den stationären DC-Arbeitspunkt (`C` offen, `L` als `R_DC` bzw. `0-V`-Quelle) mit den Quellenwerten bei `t = 0`. Damit startet die Schaltung physikalisch konsistent im eingeschwungenen Ruhezustand (z. B. Koppelkondensatoren aufgeladen).
2. **`.IC` (Knotenspannung vorgeben):** In SPICE werden vorgegebene Knotenpotentiale während des Arbeitspunkts über einen kleinen Widerstand (Standard `1 Ω` in SPICE3) auf den Zielwert geklemmt; bei `t = 0⁺` werden diese Hilfsquellen gelöst.
3. **`UIC` (*Use Initial Conditions*):** Der DC-Arbeitspunkt entfällt. Jeder Kondensator startet mit seiner Anfangsspannung `u_C(0)` (Standard `0 V`), jede Spule mit `i_L(0)` (Standard `0 A`). **Vorsicht (Kundert 1995, Kap. 4.4.3):** Sind die `UIC`-Werte topologisch inkonsistent (z. B. eine ideale `5-V`-Quelle direkt parallel zu einem Kondensator mit `u_C(0) = 0 V`), entsteht bei `t = 0⁺` ein nicht auflösbarer Dirac-Stromstoß (`i = C·δ(t)`). Ohmwerk sollte solche Konflikte vorab erkennen und melden (oder nur `u_C(0)`/`i_L(0)` bei endlichem Serienwiderstand ohne Warnung akzeptieren).

---

## 4. Wechselstrom-Kleinsignal (AC Analysis)

Die Kleinsignal-Wechselstromanalyse berechnet die Frequenzantwort einer um ihren Arbeitspunkt linearisierten Schaltung (Nagel 1975, Kap. 3; Vladimirescu 1994, Kap. 5; Kundert 1995, Kap. 3).

### 4.1 Linearisierung im Arbeitspunkt

Vor dem Frequenzdurchlauf wird genau einmal der nichtlineare DC-Arbeitspunkt `x_OP` bestimmt (Abschn. 2). Jedes nichtlineare Bauteil wird an `x_OP` durch seine **Kleinsignal-Tangente** ersetzt:
- **Diode / LED:** differenzieller Leitwert `g_d = ∂I_D/∂U_D |_{U_OP}` parallel zur Gesamtkapazität `C_D = C_j(U_OP) + C_d(U_OP)` (Abschn. 6.1).
- **BJT:** Hybrid-π-Kleinsignalmodell direkt aus der Jacobi-Matrix des Gummel-Poon-Modells (`g_π`, `g_m`, `g_o`, `C_π`, `C_µ`, `r_b`, `r_c`, `r_e`).
- **MOSFET:** `g_m = ∂I_D/∂U_GS`, `g_ds = ∂I_D/∂U_DS`, `g_mb = ∂I_D/∂U_BS` sowie `C_gs`, `C_gd`, `C_gb`, `C_bd`, `C_bs` bei `x_OP`.
- Unabhängige DC-Quellen werden für das Kleinsignalsystem zu Null gesetzt (Spannungsquellen → Kurzschluss `0 V`, Stromquellen → offen `0 A`); nur Quellen mit gesetzter AC-Amplitude `U_ac · e^(jφ_ac)` bzw. `I_ac · e^(jφ_ac)` liefern Beiträge auf der rechten Seite `B(jω)`.

### 4.2 Komplexe MNA

Im eingeschwungenen harmonischen Zustand (`d/dt → jω` mit `ω = 2πf`) entsteht je Kreisfrequenz `ω` ein **lineares komplexes Gleichungssystem** (Ho et al. 1975; Najm 2010, Abschn. 2.5):

```text
( G_OP + jω · C_OP ) · X(jω) = B(jω)
```

mit den komplexen Stempeln:
- **Widerstand `R`:** reeller Leitwert `1/R` in `G_OP`.
- **Kapazität `C`:** imaginäre Admittanz `+jωC` auf `(a,a)` und `(b,b)`, `−jωC` auf `(a,b)` und `(b,a)`.
- **Induktivität `L` mit `R_DC`:** MNA-Zweigzeile `k` mit `(k,k) −= (R_DC + jωL)` (funktioniert sogar für `f = 0 Hz` ohne Division durch Null!).

Da das System **linear** ist, entfällt jede Newton-Iteration: Jeder Frequenzpunkt erfordert exakt **eine** komplexe LU-Zerlegung in `Complex<f64>`.

### 4.3 Frequenzdurchlauf und Bode-Darstellung

- **Raster:**
  - **Dekadisch (`DEC`, Standard für Bode):** `N_dec` Punkte je Dekade mit `f_k = f_start · 10^(k / N_dec)` (typisch 20–100 Punkte/Dekade für glatte Resonanzspitzen).
  - **Oktavisch (`OCT`):** `f_k = f_start · 2^(k / N_oct)`.
  - **Linear (`LIN`):** `f_k = f_start + k · (f_stop − f_start) / (N − 1)` (geeignet für schmalbandige Resonanzuntersuchungen).
- **Bode-Größen** für eine Übertragungsfunktion `H(jω) = U_out(jω) / U_in(jω)` (oder jeden Knotenzeiger `X_i(jω)`):
  - **Betrag in dB:** `|H|_dB = 20 · log₁₀(|H(jω)|)` (bei `|H| = 0` als `−∞` bzw. abgeschnitten markieren).
  - **Phase in Grad:** `φ(ω) = (180° / π) · atan2(Im(H), Re(H))`. Für eine durchgängige Bode-Kurve über mehrere Pole hinweg (z. B. `−180°` bei RLC 2. Ordnung) ist **Phase-Unwrapping** nötig: Springt `φ_k − φ_{k−1}` um mehr als `±180°`, wird ein Vielfaches von `360°` addiert/subtrahiert.
  - **Gruppenlaufzeit (optional):** `τ_g(ω) = −dφ_rad / dω`, numerisch über symmetrische Differenzenquotienten auf der entfalteten Phase.

---

## 5. Lineare Algebra

### 5.1 LU-Zerlegung mit Pivotisierung

MNA-Matrizen sind strukturell **unsymmetrisch** (gesteuerte Quellen, Transistoren) und **indefinit** (Nullen auf der Diagonale bei jeder idealen Spannungsquelle und idealen Induktivität). Cholesky-Verfahren (`L·Lᵀ`) sind daher prinzipiell nicht anwendbar. Das Standardverfahren ist die **LU-Zerlegung mit Zeilen-Pivotisierung** `P · A = L · U` (Golub & Van Loan 2013, Kap. 3.4, ISBN 978-1-4214-0794-4):

- Im Schritt `k` wird in Spalte `k` das betragsgrößte Element `|a_{pk}| = max_{i ≥ k} |a_{ik}|` als Pivot gewählt (`|l_{ik}| ≤ 1`).
- **Trennen von Faktorisierung und Lösung:** Bei der reinen Gauß-Elimination (wie heute in [`kern/src/loeser.rs`](../../kern/src/loeser.rs)) geht die Matrix verloren; eine explizite LU-Zerlegung erlaubt iterative Nachverbesserung und — im dünn besetzten Fall — das Beibehalten der symbolischen Struktur.
- **Komplexe LU (AC):** Exakt derselbe Algorithmus in `(f64, f64)` mit Betrag `|z| = √(Re² + Im²)` (oder robuster `hypot(Re, Im)`) für die Pivotwahl.

### 5.2 Dünn besetzte Matrizen: Markowitz-Ordnung und KLU

In Schaltungsmatrizen ist jeder Knoten typischerweise nur mit 2 bis 5 Nachbarn verbunden; die mittlere Zahl von Nichtnull-Einträgen pro Zeile liegt meist bei 3 bis 6 — unabhängig von der Gesamtgröße `n` (Kundert 1986; Davis & Natarajan 2010, [DOI 10.1145/1824801.1824814](https://doi.org/10.1145/1824801.1824814)).

- **Fill-in und Markowitz-Ordnung (Markowitz 1957, [DOI 10.1287/mnsc.3.3.255](https://doi.org/10.1287/mnsc.3.3.255)):** Eine ungeeignete Eliminationsreihenfolge (etwa erst den Versorgungsknoten `VCC` eliminieren) erzeugt massives „Fill-in“ (Nullen werden zu Nichtnullen). Das Markowitz-Kriterium wählt in jedem Schritt ein Pivot `(i, j)`, das das Produkt `(r_i − 1) · (c_j − 1)` (Anzahl verbleibender Nichtnullen in Zeile `i` und Spalte `j` ohne das Pivot) minimiert — unter der numerischen **Schwellwertbedingung** `|a_{ij}| ≥ τ · max_m |a_{mj}|` (typisch `τ = 10⁻³ … 10⁻¹`; Sparse 1.3 von Kundert & Sangiovanni-Vincentelli 1986, genutzt in SPICE3/ngspice).
- **KLU (Davis & Natarajan 2010, [DOI 10.1145/1824801.1824814](https://doi.org/10.1145/1824801.1824814)):** Modernster direkter Sparse-Löser speziell für SPICE-Matrizen (Standard in Xyce und optional in ngspice). Er arbeitet in drei Stufen:
  1. Permutation in **Block-Dreiecksform (BTF)** nach Dulmage-Mendelsohn (trennt gekoppelte Teilschaltungen).
  2. Fill-in-reduzierende Ordnung je Diagonalblock (AMD oder COLAMD).
  3. **Links-schauende Gilbert-Peierls-LU-Faktorisierung** mit partieller Pivotisierung und Wiederverwendung der symbolischen Analyse (`analyze` einmal je Topologie, danach nur noch schnelle numerische `refactor`-Durchläufe in jeder Newton- und Zeit-Iteration).

### 5.3 Skalierung und Kondition

MNA-Matrizen vereinen physikalische Größen über viele Dekaden hinweg: Leitwerte von `10⁻¹² S` (`gmin`) bis `10⁺⁴ S` (durchgeschaltete Leistungshalbleiter oder kurze Leiterbahnen) stehen neben den Einsen (`1`) der Spannungsquellenzeilen und neben Kapazitäten (`C/h ≈ 10⁻¹² / 10⁻⁹ = 10⁻³ S`). Dadurch können die Zeilen- und Spaltennormen stark auseinanderlaufen.

- **Konditionszahl:** `κ(A) = ‖A‖ · ‖A⁻¹‖`. Der relative Lösungsfehler skaliert mit `κ(A) · ε_mach` (`ε_mach ≈ 2,22 · 10⁻¹⁶` für IEEE-754 `f64`, Golub & Van Loan 2013, Kap. 2.7 & 3.5). Ab `κ(A) ≳ 10¹²` gehen in `f64` bereits 12 von ~16 Dezimalstellen verloren.
- **Äquilibrierung (Zeilen-/Spaltenskalierung):** Durch Diagonalmatrizen `D_r` und `D_c` wird `Ã = D_r · A · D_c` so skaliert, dass jede Zeile und Spalte betragsgrößtes Element `≈ 1` hat (z. B. Ruiz-Äquilibrierung oder einfache Zeilenskalierung nach der ∞-Norm). Das heilt keine echte Singularität, verbessert aber die Pivotwahl bei gemischten Einheiten deutlich (Golub & Van Loan 2013, Kap. 3.5.2).
- **Iterative Nachverbesserung:** Nach `x₀ = U⁻¹ L⁻¹ P b` berechnet man das Residuum `r = b − A x₀`, löst `A δ = r` mit derselben LU-Zerlegung und setzt `x₁ = x₀ + δ` (1–2 Runden genügen; Kosten nur `O(n²)` statt `O(n³)`).

### 5.4 Größe bei Steckbrett-Schaltungen: Wann genügt dichte LU?

Ein typisches Steckbrett (`steckbrett-830`) besitzt 126 unabhängige 5-Loch-Spalten plus 4 Stromschienen (`≤ 130` reale Träger-Netze). Hinzu kommen Zweigströme von Spannungsquellen, Spulen und `0-V`-Messzweigen sowie interne Knoten von Bauteil-Makromodellen (z. B. 1–2 interne Knoten je OPV-Stufe oder Diode mit `R_S`). Praktische Ohmwerk-Aufbauten liegen damit typisch bei `n = 15 … 150` Unbekannten, größere Schaltungen mit mehreren ICs/OPVs oder Platinen bei `n = 200 … 500`.

Die exakte Operationszahl einer dichten LU-Zerlegung mit Spaltenpivotsuche beträgt `⅔ · n³` Gleitkommaoperationen (Golub & Van Loan 2013, Abschn. 3.2.6), der Speicherbedarf einer `f64`-Matrix `8 · n²` Bytes (komplex `16 · n²` Bytes):

| Unbekannte `n` | Dichte LU: `⅔ · n³` FLOPs | Matrix `f64` | Matrix `Complex<f64>` | Bewertung für Ohmwerk |
|---:|---:|---:|---:|---|
| `20` | `5 333` | `3,1 KiB` | `6,3 KiB` | Dichte LU klar schneller (kein Index-Overhead, volle Cache-Lokalität) |
| `50` | `83 333` | `19,5 KiB` | `39,1 KiB` | Dichte LU klar ausreichend (auch für Transienten) |
| `100` | `666 667` | `78,1 KiB` | `156,3 KiB` | Dichte LU gut für DC/AC; bei Transienten mit > 5 000 Schritten spürbar |
| `200` | `5 333 333` | `312,5 KiB` | `625,0 KiB` | DC/AC unkritisch; bei Transienten ist Sparse-LU deutlich überlegen |
| `500` | `83 333 333` | `1,95 MiB` | `3,91 MiB` | Ohne Sparse-LU für interaktive Transienten ungeeignet |
| `1000` | `666 666 667` | `7,81 MiB` | `15,63 MiB` | Zwingend Sparse-LU |

*Hinweis zur Rechenzeit:* Konkrete Millisekunden-Werte am Zielrechner sind **nicht gemessen** und erst nach Implementierung im Benchmark zu erfassen. Die exakte kubische Skalierung (`(500/50)³ = 1 000`-facher Rechenaufwand je Newton-Schritt bei nur `10`-facher Schaltungsgröße) zeigt jedoch klar die Grenze:
- **Bis `n ≈ 80–120`:** Eine saubere dichte LU (zusammenhängendes `Vec<f64>` statt `Vec<Vec<f64>>` für bessere Cache-Lokalität!) reicht für DC, AC und normale Transienten völlig aus.
- **Über `n ≈ 120` (besonders bei Transienten und Makromodell-reichen Schaltungen):** Dünn besetzte LU mit wiederverwendeter symbolischer Analyse (Sparse-Markowitz/Gilbert-Peierls oder `faer`) wird nötig. Eine klare `LinearSolver`-Trait-Schnittstelle im Rust-Kern erlaubt den nahtlosen Wechsel anhand der Matrixgröße `n` (Hybrid-Schwelle).

---

## 6. Bauteilmodelle mit Gleichungen, Parametern und Vorgabewerten

Für alle Halbleitermodelle gilt die Temperaturspannung `U_T = k_B · T / q` (`25,864 9 mV` bei `27 °C = 300,15 K`, `25,692 6 mV` bei `25 °C = 298,15 K`; [NIST](https://physics.nist.gov/cgi-bin/cuu/Value?k)). Vorgabewerte stammen, soweit nicht anders vermerkt, aus dem [ngspice-46-Handbuch](https://sourceforge.net/projects/ngspice/files/ng-spice-rework/old-releases/46/ngspice-46-manual.pdf/download) (Kap. 7, 8, 11) und den Primärarbeiten.

### 6.1 Diode (Shockley mit Serienwiderstand, Kapazitäten und Durchbruch)

**Primärquellen:** Shockley (1949, *Bell Syst. Tech. J.*, [DOI 10.1002/j.1538-7305.1949.tb03645.x](https://doi.org/10.1002/j.1538-7305.1949.tb03645.x)); Nagel (1975, [UCB/ERL M520](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1975/9602.html), Kap. 2); ngspice [`dioload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/dioload.c) & Handbuch Kap. 7.

**Topologie:** Zwischen Anode `A` und innerem Knoten `A'` liegt der ohmsche Bahnwiderstand `R_S` (bei `R_S = 0` entfällt `A'`). Zwischen `A'` und Kathode `K` liegt die innere Spannung `u_D = φ_{A'} − φ_K`.

**DC-Strom (mit `v_t = N · U_T`):**
- **Vorwärts und schwache Sperrung (`u_D ≥ −3·v_t`):**
  ```text
  i_D(u_D) = I_S · ( e^(u_D / v_t) − 1 ) + GMIN · u_D
  ```
- **Sperrbereich (`−BV_eff < u_D < −3·v_t`, SPICE3-Glättung):**
  ```text
  i_D(u_D) = −I_S · [ 1 + ( 3·v_t / (u_D · e) )³ ] + GMIN · u_D
  ```
- **Durchbruch (`u_D ≤ −BV_eff`, wenn `BV` gegeben):**
  ```text
  i_D(u_D) = −I_S · e^( −(BV_eff + u_D) / v_t ) + GMIN · u_D
  ```
  Dabei gleicht SPICE `BV_eff` beim Initialisieren an `IBV` an ([`diotemp.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/diotemp.c)): mit `I_bd = I_S · (1 − e^(−BV / v_t))` wird bei `IBV > I_bd` gesetzt `BV_eff = BV − v_t · ln(IBV / I_bd)` (bei `IBV ≤ I_bd` bleibt `BV_eff = BV`).

**Ladung und Kapazität (`Q_D = Q_d + Q_j`, `C_D = ∂Q_D / ∂u_D`):**
- **Diffusionsladung (Minoritätsträger, Transitzeit `TT`):** `Q_d = TT · i_D`, also `C_d = TT · (∂i_D / ∂u_D)`.
- **Sperrschichtkapazität (`CJO`, `VJ`, `M`, Linearisierungsgrenze `FC = 0,5`):**
  ```text
  für u_D < FC · VJ:   C_j(u_D) = CJO · (1 − u_D / VJ)^(−M)
  für u_D ≥ FC · VJ:   C_j(u_D) = CJO / (1 − FC)^(1 + M) · ( 1 − FC·(1 + M) + M · u_D / VJ )
  ```
  Die lineare Fortsetzung ab `FC · VJ` verhindert die Polstelle bei `u_D → VJ` und bleibt `C¹`-stetig (Nagel 1975; Vladimirescu 1994, Kap. 3.2).

| Parameter | Bedeutung | SPICE-Vorgabe | Beispiel 1N4148 (onsemi/SPICE-Standard) |
|---|---|---:|---:|
| `IS` | Sättigungsstrom | `10⁻¹⁴ A` | `2,52 · 10⁻⁹ A` |
| `N` | Emissionskoeffizient (Idealitätsfaktor) | `1,0` | `1,752` |
| `RS` | Ohmscher Serienwiderstand | `0 Ω` | `0,568 Ω` |
| `CJO` | Sperrschichtkapazität bei `0 V` | `0 F` | `4,0 pF` |
| `VJ` | Diffusionsspannung | `1,0 V` | `0,75 V` (Vorgabe `1,0 V`) |
| `M` | Gradierungskoeffizient | `0,5` | `0,4` |
| `FC` | Vorwärts-Kapazitätsgrenze | `0,5` | `0,5` |
| `TT` | Transitzeit | `0 s` | `20 ns` |
| `BV` | Durchbruchspannung (positiv angegeben) | `∞` (aus) | `75 V` (Vishay Datenblatt `V_R = 75 V`) |
| `IBV` | Strom bei `BV` | `10⁻³ A` (`1 mA`) | `10⁻³ A` |

*Bezug zum Ohmwerk-Katalog:* [`bauteile/katalog.json`](../../bauteile/katalog.json) führt `diode-1n4148`, `diode-1n4007`, `diode-1n5819` (Schottky: kleines `VJ`/`U_F`, großes `IS`, praktisch `TT ≈ 0`), `diode-fr107`, `diode-1n5408`. Wo im Katalog nur `U_F` steht, darf der Kern nicht still `IS`/`N` erfinden — fehlende Shockley-Parameter bleiben offen oder greifen ausdrücklich auf das gekennzeichnete Ersatzmodell zurück.

### 6.2 LED (Shockley-Modell und Anpassung aus dem Datenblatt)

**Primärquelle:** Schubert (2006, *Light-Emitting Diodes*, 2. Aufl., Cambridge University Press, ISBN 978-0-521-86538-8, Kap. 4).

Elektrisch genügt das identische Diodenmodell aus Abschn. 6.1 (`IS`, `N`, `RS`, `CJO`, `BV`). Wegen der größeren Bandlücke `E_g` (rot AlGaInP `~1,9 eV`, blau/weiß InGaN `~2,7–3,3 eV`) ist `I_S` extrem klein (`10⁻²⁵ … 10⁻¹⁵ A`), und der Idealitätsfaktor `N` liegt typisch bei `1,5 … 2,5` (bei InGaN-MQW-LEDs laut Schubert 2006 auch `2 … 7`).

**Anpassung von `IS`, `N`, `RS` aus drei Punkten `(I₁, U₁)`, `(I₂, U₂)`, `(I₃, U₃)` der Datenblatt-Kennlinie** (z. B. Kingbright `WP7113ID` / `WP7113QBC/D` aus dem Katalog, mit `I₁ < I₂ < I₃` und `I_k ≫ I_S`):

Aus `U_k ≈ N · U_T · ln(I_k / I_S) + R_S · I_k` eliminiert paarweise Subtraktion `I_S` exakt und ergibt ein `2 × 2`-Linearsystem für `x₁ = N · U_T` und `x₂ = R_S`:

```text
ln(I₂ / I₁) · (N · U_T) + (I₂ − I₁) · R_S = U₂ − U₁
ln(I₃ / I₂) · (N · U_T) + (I₃ − I₂) · R_S = U₃ − U₂
```

Mit Determinante `D = ln(I₂/I₁)·(I₃ − I₂) − ln(I₃/I₂)·(I₂ − I₁)` (ungleich Null, wenn `I₁, I₂` im exponentiellen Bereich und `I₃` bei hohem Strom mit sichtbarem `R_S`-Anteil liegen):

```text
N   = [ (U₂ − U₁)·(I₃ − I₂) − (U₃ − U₂)·(I₂ − I₁) ] / (D · U_T)
R_S = [ ln(I₂/I₁)·(U₃ − U₂) − ln(I₃/I₂)·(U₂ − U₁) ] / D
I_S = I₂ · exp( −(U₂ − R_S · I₂) / (N · U_T) )
```

Liegen mehr als drei Punkte der `I`-`U`-Kurve vor, werden `(N, R_S, ln I_S)` per linearer Kleinste-Quadrate-Ausgleichung auf `U_k = a + b · ln(I_k) + R_S · I_k` (mit `b = N·U_T` und `I_S = exp(−a / b)`) bestimmt — geschlossen lösbar ohne nichtlineare Suche. **Wichtig:** Wenn ein Katalogeintrag (wie derzeit `led-5mm-rot` in [`bauteile/katalog.json`](../../bauteile/katalog.json)) nur einen einzigen Punkt (`U_F = 1,9 V` bei `10 mA`) enthält, sind `N` und `R_S` mathematisch **unterbestimmt**; das Modell bleibt dann als offen/vereinfacht gekennzeichnet, bis mindestens drei Stützpunkte aus dem Datenblatt eingetragen werden.

### 6.3 Z-Diode

**Primärquelle:** ngspice-Handbuch Kap. 7; Vladimirescu (1994, Kap. 3.2); [`dioload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/dioload.c).

- **Standard-SPICE-Modell:** Diodenmodell aus Abschn. 6.1 mit `BV = U_Z`, `IBV = I_{ZT}` (Prüfstrom laut Datenblatt, oft `5 mA`), `RS = r_z` (differenzieller Zenerwiderstand bei `I_{ZT}`).
- **Grenze des 1-Dioden-Modells:** Im klassischen SPICE3-Modell teilen Vorwärts- und Durchbruchzweig denselben Emissionskoeffizienten `N` und denselben Serienwiderstand `RS` (ngspice bietet zusätzlich `NBV` für die Durchbruch-Steilheit). Reale Z-Dioden (besonders unter `5,6 V`, echter Zener-Tunneleffekt mit weichem Knie) weichen hiervon ab. Für hohe Genauigkeit nutzen Hersteller ein **2-Dioden-Makromodell**: Vorwärtsdiode `D_f` (`IS`, `N`, `RS_f`) antiparallel zu einer Durchbruch-Reihenschaltung aus idealer Spannungsquelle `U_{Z0}`, Zenerwiderstand `r_z` und Knie-Diode `D_z` (`NBV`).

### 6.4 Bipolartransistor (Ebers-Moll und vereinfachtes Gummel-Poon)

**Primärquellen:** Ebers & Moll (1954, *Proc. IRE*, [DOI 10.1109/JRPROC.1954.274797](https://doi.org/10.1109/JRPROC.1954.274797)); Gummel & Poon (1970, *Bell Syst. Tech. J.*, [DOI 10.1002/j.1538-7305.1970.tb01803.x](https://doi.org/10.1002/j.1538-7305.1970.tb01803.x)); Nagel (1975, Kap. 2); ngspice-Handbuch Kap. 8.

Für einen **NPN**-Transistor mit inneren Klemmenspannungen `u_BE = φ_{B'} − φ_{E'}` und `u_BC = φ_{B'} − φ_{C'}` (bei **PNP** werden alle Spannungen und Ströme im Vorzeichen gedreht):

#### Transportströme (Ebers-Moll-Transportform)
```text
I_f = I_S · ( e^(u_BE / (NF · U_T)) − 1 )
I_r = I_S · ( e^(u_BC / (NR · U_T)) − 1 )
```

#### Vereinfachtes Gummel-Poon-Modell (Basisladungsfaktor `q_b`, Early-Effekt und Hochstrom-Abfall)
```text
q₁ = 1 / ( 1 − u_BC / VAF − u_BE / VAR )
q₂ = I_f / IKF + I_r / IKR
q_b = (q₁ / 2) · ( 1 + √( 1 + 4 · q₂ ) )
```
*(Ohne Early-Effekt `VAF = VAR = ∞` und ohne Hochstrom-Knick `IKF = IKR = ∞` gilt `q_b = 1` — das Modell fällt exakt auf das klassische Ebers-Moll-Transportmodell zurück!)*

Damit lauten die Klemmenströme (zuzüglich `GMIN` über BE- und BC-Übergang):
```text
I_C = (I_f − I_r) / q_b − I_r / BR
I_B = I_f / BF + I_r / BR
I_E = −(I_C + I_B) = −(I_f − I_r) / q_b − I_f / BF
```
Äußere Bahnwiderstände `RB`, `RC`, `RE` werden als lineare Widerstände vor die inneren Knoten `B'`, `C'`, `E'` geschaltet (entfallen bei Wert `0`).

#### Dynamische Ladungen und Kapazitäten
```text
Q_BE = TF · (I_f / q_b) + ∫ C_jE(u_BE) du_BE
Q_BC = TR · I_r         + ∫ C_jC(u_BC) du_BC
```
mit Sperrschichtkapazitäten analog zur Diode (`CJE, VJE, MJE` für BE und `CJC, VJC, MJC` für BC, je mit Linearisierung ab `FC = 0,5`).

| Parameter | Bedeutung | SPICE-Vorgabe | Parameter | Bedeutung | SPICE-Vorgabe |
|---|---|---:|---|---|---:|
| `IS` | Transport-Sättigungsstrom | `10⁻¹⁶ A` | `CJE` | BE-Sperrschichtkapazität (`0 V`) | `0 F` |
| `BF` | Vorwärts-Stromverstärkung | `100` | `VJE` | BE-Diffusionsspannung | `0,75 V` |
| `BR` | Rückwärts-Stromverstärkung | `1,0` | `MJE` | BE-Gradierungskoeffizient | `0,33` |
| `NF` | Vorwärts-Emissionskoeffizient | `1,0` | `CJC` | BC-Sperrschichtkapazität (`0 V`) | `0 F` |
| `NR` | Rückwärts-Emissionskoeffizient | `1,0` | `VJC` | BC-Diffusionsspannung | `0,75 V` |
| `VAF` | Vorwärts-Early-Spannung | `∞` | `MJC` | BC-Gradierungskoeffizient | `0,33` |
| `VAR` | Rückwärts-Early-Spannung | `∞` | `TF` | Vorwärts-Transitzeit | `0 s` |
| `IKF` | Hochstrom-Knick (vorwärts) | `∞` | `TR` | Rückwärts-Transitzeit | `0 s` |
| `IKR` | Hochstrom-Knick (rückwärts) | `∞` | `RB`, `RC`, `RE` | Bahnwiderstände | `0 Ω` |
| `FC` | Vorwärts-Kapazitätsgrenze | `0,5` | — | — | — |

*Vorteil gegenüber dem heutigen Ohmwerk-Modell:* Sättigung (`u_BC > 0` → `I_r` steigt an), inverser Betrieb und Übergang zwischen aktiv und gesättigt sind vollständig glatt (`C^∞`) und erfordern keine 60-Runden-Zustandsumschaltung mehr, die in Rückkopplungsschaltungen kreisen kann. Katalog-Beispiele: `npn-2n3904`, `npn-bc546b`, `pnp-2n3906`.

### 6.5 MOSFET Level 1 (Shichman-Hodges)

**Primärquellen:** Shichman & Hodges (1968, *IEEE JSSC*, [DOI 10.1109/JSSC.1968.1049902](https://doi.org/10.1109/JSSC.1968.1049902)); Meyer (1971, *RCA Review* 32, S. 42–63); Nagel (1975, Kap. 2); ngspice-Handbuch Kap. 11.2.1 und [`mos1load.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/mos1/mos1load.c).

Für einen **NMOS** mit `u_DS ≥ 0` (bei `u_DS < 0` werden Drain und Source symmetrisch getauscht; bei **PMOS** Vorzeichen umkehren) und effektiver Schwellenspannung (Body-Effekt):

```text
V_th = VTO + GAMMA · ( √(PHI − u_BS) − √PHI )     (für u_BS ≤ 0; bei GAMMA = 0: V_th = VTO)
β_eff = KP · (W / L)
```

Die drei Arbeitsbereiche des Drainstroms `I_D`:
1. **Sperrbereich (`u_GS ≤ V_th`):** `I_D = 0`
2. **Linear-/Triodenbereich (`u_GS > V_th` und `0 ≤ u_DS < u_GS − V_th`):**
   ```text
   I_D = β_eff · [ (u_GS − V_th) · u_DS − ½ · u_DS² ] · (1 + LAMBDA · u_DS)
   ```
3. **Sättigungsbereich (`u_GS > V_th` und `u_DS ≥ u_GS − V_th`):**
   ```text
   I_D = ½ · β_eff · (u_GS − V_th)² · (1 + LAMBDA · u_DS)
   ```

Am Übergang `u_DS = u_GS − V_th` sind `I_D`, `∂I_D/∂u_GS` und `∂I_D/∂u_DS` stetig (`C¹`).

**Kapazitäten (Meyer-Modell + Überlapp + Substratdioden):**
- Überlappkapazitäten: `C_GSO = CGSO · W`, `C_GDO = CGDO · W`, `C_GBO = CGBO · L`.
- Intrinsische Oxidkapazität `C_ox_ges = (ε_ox / TOX) · W · L` (nur aktiv, wenn `TOX` gegeben ist, mit `ε_ox ≈ 3,9 · ε₀ ≈ 3,453 · 10⁻¹¹ F/m`; Meyer 1971):
  - Sperrbereich: `C_gb = C_ox_ges`, `C_gs = C_gd = 0`.
  - Sättigung: `C_gs = ⅔ · C_ox_ges`, `C_gd = C_gb = 0`.
  - Linearbereich: `C_gs = ⅔ · C_ox_ges · [1 − ((u_GD − V_th)/(u_GS + u_GD − 2V_th))²]`, `C_gd = ⅔ · C_ox_ges · [1 − ((u_GS − V_th)/(u_GS + u_GD − 2V_th))²]`, `C_gb = 0`.
- Parasitäre Substratdioden (`B`–`D` und `B`–`S`): Shockley-Dioden mit Sperrschichtkapazitäten `CBD`, `CBS` (für Leistungs-MOSFETs wie `nmos-ao3400` im Katalog entscheidend, da Bulk intern an Source liegt und die **Body-Diode** zwischen `S` und `D` Rückströme führt!).

| Parameter | Bedeutung | SPICE-Vorgabe | Einheit |
|---|---|---:|---|
| `VTO` | Schwellenspannung (`u_BS = 0`) | `0,0` | V |
| `KP` | Steilheitsfaktor (`µ · C_ox`) | `2,0 · 10⁻⁵` | A/V² |
| `W`, `L` | Kanalbreite, Kanallänge | `10⁻⁴` (`100 µm`, [`cktntask.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktntask.c)) | m |
| `LAMBDA` | Kanallängenmodulation | `0,0` | V⁻¹ |
| `GAMMA` | Body-Effekt-Faktor | `0,0` | V^(1/2) |
| `PHI` | Oberflächenpotential | `0,6` | V |
| `TOX` | Gate-Oxiddicke | `10⁻⁷` (oder aus) | m |
| `CGSO`, `CGDO`, `CGBO` | Überlappkapazitäten | `0,0` | F/m |
| `CBD`, `CBS` | Bulk-Drain/Source-Kapazität | `0,0` | F |

*Hinweis zu diskreten Leistungs-MOSFETs (wie `nmos-ao3400`):* Datenblätter nennen meist `U_GS(th)`, `R_DS(on)` bei festem `U_GS`, `C_iss = C_gs + C_gd`, `C_oss = C_ds + C_gd` und `C_rss = C_gd`. Über den Linearbereich bei kleinem `u_DS` lässt sich `β_eff ≈ 1 / (R_DS(on) · (U_GS − VTO))` schätzen — allerdings nur als ausdrücklich markierte Näherung, da Leistungs-MOSFETs (VDMOS) intern nicht exakt Level 1 folgen.

### 6.6 Operationsverstärker-Makromodell aus Datenblattwerten

**Primärquellen:** Boyle, Cohn, Pederson & Solomon (1974, *IEEE JSSC*, [DOI 10.1109/JSSC.1974.1050528](https://doi.org/10.1109/JSSC.1974.1050528)); Tietze, Schenk & Gamm (2019, *Halbleiter-Schaltungstechnik*, 16. Aufl., ISBN 978-3-662-48553-8); TI-Datenblatt **LM358** ([SLOS068](https://www.ti.com/lit/ds/symlink/lm358.pdf)).

Ein kompaktes, direkt aus Datenblattwerten parametrierbares **2-Stufen-Makromodell** (nur 2 innere Knoten, `C¹`-glatt, sowohl für DC, AC als auch Transient geeignet) besteht aus:

1. **Eingangsstufe:**
   - Offset-Spannungsquelle `U_OS` in Reihe zum nichtinvertierenden Eingang `in+`.
   - Differenzeingangswiderstand `R_in` zwischen `in+` und `in−` (optional Eingangsruhestrom `I_B` als Stromquellen gegen Versorgung).
2. **Verstärkungs-, Frequenzgang- und Slew-Rate-Stufe (innerer Knoten `n₁` gegen Referenz `V_mid = ½(V⁺ + V⁻)`):**
   - Begrenzter steilheitsgesteuerter Strom `I_1(u_d)` (mit `u_d = u_{in+} − u_{in−} − U_OS`):
     ```text
     I_1(u_d) = I_max · tanh( (g_m1 / I_max) · u_d )
     ```
     Für kleines `u_d` gilt linear `I_1 ≈ g_m1 · u_d`, für großes `|u_d|` sättigt der Strom glatt bei `±I_max`.
   - Parallelgeschaltet an `n₁`: Widerstand `R_1` und Kompensationskapazität `C_c`.
   - **Exakte Parametrierung aus Datenblattwerten** (frei wählbar `C_c`, z. B. `C_c = 30 pF` oder `1 nF`, da sich `C_c` in allen Übertragungsfunktionen herauskürzt):
     ```text
     g_m1  = 2π · GBW · C_c               (Verstärkungs-Bandbreite-Produkt GBW)
     R_1   = A_0 / g_m1                   (Leerlaufverstärkung A_0 → Pol f_p1 = GBW / A_0)
     I_max = SR · C_c                     (Slew-Rate SR = |du_out/dt|_max)
     ```
3. **Ausgangsstufe (Ausgangsknoten `out`):**
   - Spannungsfolger `u_2 = φ_{n₁}` (VCVS mit Verstärkung `1`) über Ausgangswiderstand `R_out` an `out` (und optional Ausgangsstrombegrenzung `I_sc`).
   - **Ausgangshub-Klemmen:** Zwei Klemmdioden von `n₁` nach `V⁺ − V_drop⁺` und von `V⁻ + V_drop⁻` nach `n₁` (mit kleinem `N·U_T` oder glatter Klemmfunktion) begrenzen die Ausgangsspannung physikalisch korrekt auf `[V⁻ + V_drop⁻; V⁺ − V_drop⁺]` — abhängig von der tatsächlichen Versorgungsspannung!
   - Ruhestrom `I_ruhe` von `V⁺` nach `V⁻` (wie im heutigen Ohmwerk-Katalog bereits gepflegt).

#### Beispielwerte für Katalog-OPV **LM358** ([TI SLOS068](https://www.ti.com/lit/ds/symlink/lm358.pdf))

| Größe | Datenblatt-Typwert (LM358, SLOS068) | Bedeutung im Makromodell |
|---|---|---|
| `A_0` (`A_OL`) | `100 V/mV = 10⁵` (`100 dB`, `V_CC = 15 V`) | `R_1 = A_0 / g_m1` |
| `GBW` | `0,7 MHz` (`700 kHz`) | `g_m1 = 2π · GBW · C_c` → dominanter Pol `f_p1 = 7 Hz` |
| `SR` | `0,3 V/µs` (LM358B: `0,5 V/µs`) | `I_max = SR · C_c` |
| `U_OS` | typ. `3 mV` (max. `7 mV`) | Serienquelle am Eingang (für Idealfall optional `0 V`) |
| Ausgangshub | `V⁻` (`≈ 0 V` bei kleiner Last) bis `V⁺ − 1,5 … 2,0 V` | `V_drop⁻ ≈ 0 V`, `V_drop⁺ ≈ 1,5 V` |

Weitere Katalog-OPVs (`lm324-dip14`, `ne5532-dip8`, `ua741cp-dip8` in [`bauteile/katalog.json`](../../bauteile/katalog.json)) nutzen exakt dasselbe Makromodell mit ihren jeweiligen Datenblattwerten.

### 6.7 Komparator mit offenem Kollektor (Art LM393)

**Primärquelle:** TI-Datenblatt **LM393** ([SLCS005](https://www.ti.com/lit/ds/symlink/lm393.pdf)).

Ein Komparator darf **nicht** als normaler Gegentakt-OPV modelliert werden: Sein Ausgang ist der Kollektor eines NPN-Transistors gegen `GND` (`V⁻`). Er kann nur Strom **aufnehmen** (*sink*), nie liefern (*source*) — ohne externen Pull-up-Widerstand entsteht kein High-Pegel.

**Makromodell:**
- Eingangsstufe mit Offset `U_OS` und Differenzspannung `u_d = u_{in+} − u_{in−} − U_OS`.
- Glatte Umschaltstufe (z. B. `tanh(k · u_d)` mit hoher Kleinsignalverstärkung `A_0`, optional kleine Schaltverzögerung `τ_p` über `R_p · C_p` entsprechend der Antwortzeit).
- **Ausgangs-NPN-Transistor** (Ebers-Moll aus Abschn. 6.4): Kollektor an `out`, Emitter an `V⁻`, Basis angesteuert, wenn `u_d < 0` (also `u_{in−} > u_{in+}` → Ausgang zieht auf `V_OL`), gesperrt wenn `u_d > 0` (Ausgang hochohmig).
- **Datenblatt-Ankerwerte LM393** ([SLCS005](https://www.ti.com/lit/ds/symlink/lm393.pdf)): typ. Sättigungsspannung `V_OL ≈ 0,2 V` (max. `0,4 V`) bei `I_sink = 4 mA`, max. Dauer-Sinkstrom `20 mA` (typ. Kurzschlussstrombegrenzung ~`16–20 mA`), typ. Ruhestrom `0,45 mA` bei `5 V` (im Katalog bereits eingetragen).

### 6.8 Optokoppler (LED + Fototransistor über CTR)

**Primärquelle:** Sharp **PC817** Datenblatt (im Katalog `pc817-dip4` zitiert); Tietze, Schenk & Gamm (2019).

Ein Optokoppler trennt Primär- und Sekundärkreis **galvanisch** (zwei getrennte Stromkreise ohne leitende Verbindung!).

**Makromodell:**
1. **Primärseite (Pins `A`, `K`):** Infrarot-LED als Shockley-Diode (Abschn. 6.1/6.2; für **PC817**: typ. `U_F = 1,2 V`, max. `1,4 V` bei `I_F = 20 mA`, `I_{F,max} = 50 mA`).
2. **Optische Kopplung:** Der Fotostrom wird über das Stromübertragungsverhältnis **CTR** (*Current Transfer Ratio*, `CTR = I_C / I_F`) aus dem LED-Strom `I_F` (gemessen über interne `0-V`-Quelle) abgeleitet und in die Basis eines NPN-Ausgangstransistors eingespeist:
   ```text
   I_photo = (CTR / BF) · I_F     (ergibt im aktiven Bereich I_C = BF · I_photo = CTR · I_F)
   ```
   Optional kann `CTR(I_F)` bei kleinen Strömen geglättet abfallen.
3. **Sekundärseite (Pins `C`, `E`):** NPN-BJT-Modell (Ebers-Moll, Abschn. 6.4) mit offener äußerer Basis, Kollektor-Basis-Kapazität `C_BC` (Miller-Effekt dominiert die Schaltzeiten `t_r`, `t_f`!).
   - **PC817-Datenblattwerte:** `CTR = 50 % … 600 %` (Standard unselektiert bei `I_F = 5 mA`, `U_CE = 5 V`; Gruppen A: `80–160 %`, B: `130–260 %`), `U_CE,sat` typ. `0,1 V` (max. `0,2 V` bei `I_F = 20 mA`, `I_C = 1 mA`), `t_r` typ. `4 µs`, `t_f` typ. `3 µs` (`R_L = 100 Ω`, `I_C = 2 mA`). **Für Ohmwerk:** Da `CTR` ohne Rangangabe von `50 %` bis `600 %` streut, muss `CTR` als ausdrücklicher Parameter (Quelle `datenblatt` bzw. `annahme`) sichtbar sein!
4. **Numerik-Hinweis (galvanische Trennung):** Weil Primär- und Sekundärseite elektrisch getrennt sind, bildet die Sekundärseite einen eigenen Stromkreis mit eigenem Bezug — genau diese Mehrkreis-Logik beherrscht Ohmwerks Netzanalyse (`kreise`) bereits und muss sie für Optokoppler erhalten.

### 6.9 Darlington-Array (Art ULN2003A mit Freilaufdioden)

**Primärquelle:** TI-Datenblatt **ULN2003A** ([SLRS027](https://www.ti.com/lit/ds/symlink/uln2003a.pdf), Functional Block Diagram / Abb. 7-1).

Das ULN2003A enthält 7 identische Open-Collector-NPN-Darlington-Treiber mit gemeinsamem Emitter (`E`, Pin 8) und gemeinsamem Freilaufdioden-Kathodenanschluss (`COM`, Pin 9). Jede Stufe besteht exakt aus:
- Eingangs-Vorwiderstand **`R_1 = 2,7 kΩ`** am Eingangspin (für 5-V-TTL/CMOS; beim ULN2803A identisch),
- erstem NPN-Transistor `Q₁` mit Basis-Emitter-Ableitwiderstand **`R_2 = 7,2 kΩ`** gegen `E`,
- zweitem NPN-Leistungstransistor `Q₂` (Kollektoren von `Q₁` und `Q₂` verbunden an `OUT`, Emitter von `Q₁` an Basis von `Q₂`) mit Basis-Emitter-Ableitwiderstand **`R_3 = 3,0 kΩ`** gegen `E`,
- **Freilauf-/Klemmdiode `D_clamp`** mit Anode an `OUT` und Kathode an `COM` (leitet den Abschaltstrom induktiver Lasten wie Relais oder Schrittmotoren `24BYJ48` sicher ab!).

**Elektrische Konsequenzen (die sich aus diesem Ersatzschaltbild automatisch ergeben):**
- Doppelte Einschaltspannung `U_{IN,on} ≈ 2 · U_BE ≈ 1,4 V` (zuzüglich Spannungsfall an `2,7 kΩ`).
- Sehr hohe Gesamtstromverstärkung `β_ges ≈ β₁ · β₂` (`> 1 000`).
- Erhöhte Sättigungsspannung `U_CE,sat = U_CE1,sat + U_BE2 ≈ 0,9 … 1,6 V` (kann prinzipiell nicht wie ein Einzeltransistor auf `0,2 V` fallen!).
- Grenzwerte laut [SLRS027](https://www.ti.com/lit/ds/symlink/uln2003a.pdf) (im Katalog bereits vorhanden): `I_C,max = 500 mA` je Kanal, `U_CE,max = 50 V`.

### 6.10 Elektrolytkondensator (Elko) mit ESR

**Primärquellen:** [Nichicon Application Guidelines / Technical Notes](https://www.nichicon.co.jp/english/products/pdf/aluminum.pdf); Nichicon VR-Serie Datenblatt (im Katalog `elko-100u-35v`).

**Ersatzschaltbild:** Reihenschaltung aus idealer Kapazität `C` und äquivalentem Serienwiderstand **`ESR`** (optional ergänzt um Serieninduktivität `ESL` im nH-Bereich für hohe Frequenzen und parallelen Leckstromwiderstand `R_leak` im MΩ-Bereich für DC-Selbstentladung).
- Im MNA-System führt `ESR > 0` zu genau einem internen Knoten zwischen `C` und `ESR` (oder verschmilzt im Begleitmodell direkt zu einem effektiven Leitwert `G_tot = 1 / (ESR + 1/G_eq)` ohne Zusatzknoten!).
- **Berechnung aus dem Verlustfaktor `tan δ`:** Datenblätter von Standard-Elkos nennen oft nur `tan δ_max` bei `f = 120 Hz` (`20 °C`). Nach den Nichicon Technical Notes gilt:
  ```text
  ESR = tan(δ) / (2π · f · C)
  ```
  *Belegtes Beispiel aus dem Ohmwerk-Katalog (`elko-100u-35v`, Nichicon VR, `35 V / 100 µF`):* Mit `tan δ_max = 0,14` bei `120 Hz` folgt als Obergrenze `ESR_120Hz ≤ 0,14 / (2π · 120 Hz · 100 µF) ≈ 1,86 Ω`.
- **Verpolung:** Wie im bestehenden Kern (`elko` in [`kern/src/modelle.rs`](../../kern/src/modelle.rs)) wird `U(+) < U(−)` (im Zeitbereich auch negative Spitzen unterhalb einer Toleranz) als Warnung gemeldet.

### 6.11 Spule mit Gleichstromwiderstand

**Primärquelle:** Ho et al. (1975); Vladimirescu (1994, Kap. 2.2); ngspice-Handbuch Kap. 3.2.10.

**Ersatzschaltbild:** Reihenschaltung aus Induktivität `L` und Wicklungswiderstand `R_DC` — in der MNA ohne Zusatzknoten direkt in einer einzigen Zweiggleichung (Abschn. 1.2):
```text
φ_a − φ_b − R_DC · i_L − L · di_L/dt = 0
```
- **DC-Arbeitspunkt:** `L · di_L/dt = 0` → verhält sich exakt wie Widerstand `R_DC` (bzw. ideale `0-V`-Quelle bei `R_DC = 0`).
- **AC:** Komplexe Impedanz `Z(jω) = R_DC + jωL`.
- **Optional (offen bei fehlenden Datenblattwerten):** Wicklungskapazität `C_p` parallel zur Spule (bestimmt die Eigenresonanzfrequenz `f_SRF = 1/(2π√(LC_p))`). Nichtlineare Kernsättigung `L(i)` erfordert Fluss-Kennlinien `Φ(i)` (z. B. `tanh`/Chan-Modell) und bleibt ohne Kern-Datenblatt offen.

### 6.12 Schalter und Taster: ideal gegen glatter Übergang

**Primärquellen:** ngspice [`swload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/sw/swload.c) & Handbuch Kap. 3.2.15; PSpice/LTspice `SW`-Modell (`VH < 0`); Kundert (1995, Kap. 2 & 4).

| Eigenschaft | Idealer / stückweise konstanter Schalter (z. B. SPICE3 `swload.c`) | Glatter Übergang (z. B. kubisches Log-Polynom / `tanh`) |
|---|---|---|
| **Leitwert `g(u_c)`** | Sprung zwischen `G_off = 1/R_off` und `G_on = 1/R_on` bei `V_T ± V_H` | Stetig differenzierbar in `[V_T − \|V_H\|; V_T + \|V_H\|]`, z. B. `x = (u_c − (V_T − \|V_H\|)) / (2\|V_H\|) ∈ [0, 1]`, `s(x) = 3x² − 2x³`, `g(u_c) = exp( ln(G_off) + s(x)·ln(G_on / G_off) )` |
| **Ableitung `∂g/∂u_c`** | Überall `0`, am Schaltpunkt undefiniert (Dirac-Stoß) | Überall stetig (`s'(0) = s'(1) = 0`), reguläre Jacobi-Matrix |
| **Folge für Newton** | Bei rückgekoppelten Schaltern: Newton findet keinen Gleichgewichtspunkt, pendelt zwischen „an“ und „aus“; im Zeitbereich nur mit Event-Location + Backward-Euler-Neustart stabil | Newton konvergiert quadratisch ohne Pendeln; in der Übergangszone ist die Ableitung `∂i/∂u_c = u_sw · ∂g/∂u_c` als VCCS zu stempeln! |
| **Physikalische Genauigkeit** | Keine künstliche Verlustleistung im Übergang; ideal für zeitgesteuerte Betätigung | Realistischeres Schaltverhalten für spannungsgesteuerte Schalter/Relais; Übergangsbreite `2\|V_H\|` muss klein genug gewählt werden |

**Empfehlung für Ohmwerk:**
1. **Manuelle mechanische Schalter, Taster, Umschalter:** Zustand (`an`/`aus` bzw. Zeitplan) ist von außen vorgegeben (nicht von einer Knotenspannung rückgekoppelt!). Daher reichen feste, endliche Widerstände `R_on` (aus Datenblatt oder klein, z. B. `10 mΩ`, oder `0-V`-Quelle im reinen DC) und `R_off = 1/GMIN` (`1 TΩ`) plus **Bruchpunkt + Backward-Euler-Neustart** beim Umschaltzeitpunkt im Zeitbereich.
2. **Spannungs-/stromgesteuerte Schalter (Relaisspulen-Kontakte, Schwellwertschalter):** Glatter Übergang in `ln(g)` über das kubische Hermite-Polynom `3x² − 2x³` (mit vollständigem VCCS-Ableitungsstempel in der Jacobi-Matrix), damit Newton in DC und Transient zuverlässig konvergiert.

### 6.13 Glühlampe (nichtlinearer Wolfram-Glühfaden)

**Primärquellen:** Ben-Yaakov & Peretz (2005, *IEEE APEC*, [DOI 10.1109/APEC.2005.1453128](https://doi.org/10.1109/APEC.2005.1453128)); Carlà (2013, *Am. J. Phys.* 81(7), [DOI 10.1119/1.4802873](https://doi.org/10.1119/1.4802873)).

Eine Glühlampe ist ein stark nichtlinearer Kaltleiter: Aus dem Wolfram-Potenzgesetz `R(T) = R_c · (T / T_a)^m` (mit `m ≈ 1,20 … 1,23` nach Ben-Yaakov & Peretz 2005) folgt bei typischer Betriebstemperatur `T_hot = 2 700 K` gegenüber `T_a = 300 K` ein Heiß-/Kaltwiderstandsverhältnis von `(2 700 / 300)^1,20 ≈ 14,0`. Beim Einschalten entsteht dadurch ein deutlicher Einschaltstromstoß.

**Elektro-thermisches Modell** (Temperatur `T` als zusätzliche innere Zustandsvariable in der MNA, Analogie Spannung ↔ Temperatur, Strom ↔ Wärmeleistung):
1. **Temperaturabhängiger Widerstand (Wolfram-Potenzgesetz):**
   ```text
   R(T) = R_c · (T / T_a)^m     mit m ≈ 1,20 … 1,23 für Wolfram
   ```
2. **Thermische Leistungsbilanz (Stefan-Boltzmann + Konvektion/Leitung):**
   ```text
   C_th · dT/dt = U² / R(T) − k_rad · (T⁴ − T_a⁴) − (T − T_a) / R_th
   ```
   mit `k_rad = σ · A · ε` (Stefan-Boltzmann-Konstante `σ = 5,670 374 419 · 10⁻⁸ W/(m²·K⁴)`, [NIST](https://physics.nist.gov/cgi-bin/cuu/Value?sigma)), Wärmekapazität `C_th` des Glühfadens und thermischem Verlustwiderstand `R_th`.
3. **Stationärer DC-Fall (`dT/dt = 0`, Strahlung dominant `T⁴ ≫ T_a⁴`):** Aus `U² / (R_c·(T/T_a)^m) = k_rad · T⁴` folgt `T ∝ U^(2/(4+m))` und damit `I = U / R(T) ∝ U^((4−m)/(4+m)) ≈ U^(0,53)`.
4. **Wichtige Grenze für Ohmwerk („Nichts erfinden“):** Liegen für eine Lampe nur `U_nenn` und `P_nenn` vor (wie derzeit in [`kern/VERTRAG.md`](../../kern/VERTRAG.md)), ist das thermische Modell (`R_c`, `C_th`, `T_hot`) **nicht** bestimmt; dann rechnet der Kern ehrlich mit konstantem Nennwiderstand `R_nenn = U_nenn² / P_nenn` und meldet im Rechenweg, dass Kaltwiderstand und Aufheizzeit offen sind. Erst wenn `R_c` und thermische Zeitkonstante `τ_th` gemessen oder aus dem Datenblatt eingetragen sind, aktiviert sich das elektro-thermische Modell.

---

## 7. Validierung

### 7.1 Analytische Prüfschaltungen (Sollwerte exakt berechnet)

Alle Zahlenwerte wurden unabhängig aus den geschlossenen analytischen Lösungen (bzw. für Diode und BJT bis auf `< 10⁻¹²` Residuum in `f64` mit `k_B = 1,380 649 · 10⁻²³ J/K`, `q = 1,602 176 634 · 10⁻¹⁹ C`, `T = 300,15 K → U_T = 25,864 926 mV`) berechnet.

| Nr. | Schaltung & Parameter | Analytische Gleichung | Exakte Sollwerte | Empfohlene Toleranz (rel. / abs.) |
|---|---|---|---|---|
| **V1** | **RC-Laden** (`U₀ = 5 V` Sprung bei `t = 0`, `R = 1 kΩ`, `C = 1 µF`, `u_C(0) = 0`) | `τ = R·C = 1,000 ms`<br>`u_C(t) = U₀·(1 − e^(−t/τ))`<br>`i(t) = (U₀/R)·e^(−t/τ)` | `t = 0,5τ`: `1,967 347 V`, `3,032 653 mA`<br>`t = 1τ`: `3,160 603 V`, `1,839 397 mA`<br>`t = 2τ`: `4,323 324 V`, `0,676 676 mA`<br>`t = 5τ`: `4,966 310 V`, `0,033 690 mA` | `10⁻³` / `1 mV`, `1 µA` (Standard-LTE); `10⁻⁴` bei `TRTOL = 1` |
| **V2** | **RL-Einschalten** (`U₀ = 10 V` Sprung, `R = 100 Ω`, `L = 10 mH`, `i(0) = 0`) | `τ_L = L/R = 100,0 µs`<br>`i(t) = (U₀/R)·(1 − e^(−t/τ_L))`<br>`u_L(t) = U₀·e^(−t/τ_L)` | `t = 1τ_L`: `63,212 056 mA`, `3,678 794 V`<br>`t = 2τ_L`: `86,466 472 mA`, `1,353 353 V`<br>`t = 5τ_L`: `99,326 205 mA`, `0,067 379 V` | `10⁻³` / `1 mV`, `10 µA` |
| **V3a** | **RLC schwingend** (`U₀ = 10 V`, `L = 10 mH`, `C = 1 µF`, `R = 20 Ω`) | `ω₀ = 1/√(LC) = 10 000 rad/s` (`f₀ = 1 591,55 Hz`), `α = R/(2L) = 1 000 s⁻¹`, `ζ = 0,1`, `Q = 5`, `ω_d = √(ω₀² − α²) = 9 949,87 rad/s`, `t_p = π/ω_d`, `M_p = e^(−πζ/√(1−ζ²))` | `f_d = 1 583,57 Hz`<br>`t_p = 315,74 µs`<br>`M_p = 72,925 %`<br>`u_C(t_p) = 17,292 476 V` | `2·10⁻³` / `5 mV` (prüft gezielt, ob Integration zu stark dämpft!) |
| **V3b** | **RLC aperiodischer Grenzfall** (wie V3a, `R = R_krit = 2√(L/C) = 200 Ω`, `ζ = 1`) | `u_C(t) = U₀·(1 − (1 + ω₀t)·e^(−ω₀t))`<br>`i_max = (U₀/(e·L·ω₀))` bei `t = 1/ω₀` | Bei `t = 100,00 µs`:<br>`u_C = 2,642 411 V`<br>`i_max = 36,787 944 mA` | `10⁻³` / `1 mV` |
| **V3c** | **RLC überdämpft** (wie V3a, `R = 500 Ω`, `ζ = 2,5`) | `s_{1,2} = −α ± √(α² − ω₀²)` (`−2 087,12 s⁻¹`, `−47 912,88 s⁻¹`), `u_C(t) = U₀·[1 + (s₂e^(s₁t) − s₁e^(s₂t))/(s₁ − s₂)]` | Bei `t = 200,00 µs`:<br>`u_C = 3,112 596 V` | `10⁻³` / `1 mV` |
| **V4** | **Diodenkennlinie (DC)** (`U₀ = 5 V`, `R = 1 kΩ`, `T = 300,15 K`) | `U₀ = u_j + (R + R_S)·I_S·(e^(u_j/(N·U_T)) − 1)` (exakt über Newton / Lambert-W) | **a) Standard-SPICE** (`IS = 10⁻¹⁴ A`, `N = 1`, `RS = 0`): `u_D = 0,692 888 V`, `I_D = 4,307 112 mA`<br>**b) 1N4148** (`IS = 2,52 nA`, `N = 1,752`, `RS = 0,568 Ω`): `u_D = 0,653 228 V`, `I_D = 4,346 772 mA` | `10⁻⁵` / `10 µV`, `10 nA` (reiner DC-Fall!) |
| **V5** | **Einweg- & Brückengleichrichter mit Glättung** (`u_s(t) = 10 V · sin(2π·50 Hz·t)`, `R_L = 1 kΩ`, `C = 100 µF`) | Idealisierte Offset-Diode (`U_F = 0,7 V` je Diode): Entladung `u_C(t) = u_off·e^(−(t − t_off)/(R_L C))` ab `du_s/dt = −u_C/(R_L C)` bis zum Wiederzünden; Shockley-Diode per ngspice-Referenz | **Einweg (`U_F = 0,7 V`):** `U_max = 9,300 V`, `U_min = 7,756 V`, `ΔU_pp = 1,544 V` (Leitwinkel `33,96°`; lineare Faustformel `U_max/(f·R_L·C) = 1,86 V` überschätzt um `20,4 %`!)<br>**Brücke (`2·U_F = 1,4 V`):** `U_max = 8,600 V`, `U_min = 7,880 V`, `ΔU_pp = 0,720 V` (Leitwinkel `23,44°`) | gegen ngspice mit identischer Shockley-Diode: `5·10⁻³` / `10 mV` (nach 5 Perioden Einschwingen) |
| **V6** | **BJT-Arbeitspunkt (Ebers-Moll)** (`V_CC = 12 V`, `R₁ = 47 kΩ`, `R₂ = 10 kΩ`, `R_C = 2,2 kΩ`, `R_E = 1 kΩ`, `IS = 10⁻¹⁴ A`, `BF = 100`, `NF = 1`, `T = 300,15 K`) | Thévenin `V_th = 2,105 263 V`, `R_th = 8 245,61 Ω`; aktiv: `V_th = U_BE + I_C·(R_th/BF + R_E·(1 + 1/BF))` mit `I_C = I_S·(e^(U_BE/U_T) − 1)` | `U_BE = 0,662 315 V`<br>`I_B = 13,208 µA`, `I_C = 1,320 829 mA`<br>`U_B = 1,996 353 V`, `U_E = 1,334 037 V`<br>`U_C = 9,094 176 V`, `U_CE = 7,760 139 V` | `10⁻⁵` / `10 µV`, `10 nA` |
| **V7** | **Invertierender OPV (DC + AC)** (`R_in = 10 kΩ`, `R_f = 100 kΩ`, `U_in = 0,5 V`, `A₀ = 10⁵`, `GBW = 1 MHz`) | `G = −(R_f/R_in) / (1 + (1 + R_f/R_in)/A₀)`<br>`f_{−3dB} = GBW · R_in / (R_in + R_f)` | `G_ideal = −10`, `G_real = −9,998 900` (`−0,011 %`)<br>`U_out = −4,999 450 V`<br>`f_{−3dB} = 90,909 1 kHz` | DC: `10⁻⁵` / `10 µV`<br>AC: `10⁻³` dB, `0,05°` |
| **V8** | **RC-Tiefpass (AC)** (`R = 1 kΩ`, `C = 100 nF`) | `H(jω) = 1 / (1 + jωRC)`<br>`f_c = 1 / (2πRC) = 1 591,549 Hz` | `0,1·f_c` (`159,15 Hz`): `−0,043 2 dB`, `−5,711°`<br>`1,0·f_c` (`1 591,55 Hz`): `−3,010 3 dB`, `−45,000°`<br>`10·f_c` (`15 915,5 Hz`): `−20,043 2 dB`, `−84,289°` | `10⁻⁴` dB / `0,01°` (exakte lineare komplexe MNA!) |

### 7.2 Automatisierter Referenzvergleich mit ngspice

Für nichtlineare Transienten und komplexe Schaltungen (Gleichrichter mit realer 1N4007, Sättigungs-Schaltverhalten von BJT/MOSFET, Slew-Rate des LM358, ULN2003A mit Freilaufdiode an Relaisspule) dient **ngspice** als unabhängige Referenz.

**Aufbau einer automatisierten Vergleichs-Suite (ohne Laufzeitabhängigkeit der Ohmwerk-App):**
1. **Gemeinsame Testfälle:** Jeder Prüffall liegt als Ohmwerk-`aufbau.json` in `kern/tests/referenz/` (mit expliziter `TEMP`, `GMIN`, Analyseart und Modellen).
2. **Deterministischer SPICE-Netzlisten-Exporter:** Ein kleines Test-Skript erzeugt aus derselben `aufbau.json` eine `.cir`-Netzliste mit identischen Parametern (`.options temp=27 tnom=27 gmin=1e-12 reltol=1e-4 abstol=1e-12 vntol=1e-6 method=trap trtol=1`) und einer `.control`-Sektion (`op` / `dc` / `ac` / `tran` + `wrdata ausgabe.dat v(n1) ...`).
3. **Batch-Aufruf:** `ngspice -b fall.cir` (Exit-Code prüfen, keine GUI, rein textbasiert).
4. **Numerischer Vergleich:**
   - **DC / DC-Sweep / AC:** Direkter punktweiser Vergleich auf identischem Stützraster:
     ```text
     |y_ohmwerk − y_ngspice| ≤ rtol · max(|y_ngspice|, |y_ohmwerk|) + atol
     ```
     (typisch `rtol = 10⁻⁴`, `atol = 10 µV` / `10 nA` für DC und AC).
   - **Transient:** Da beide Löser eigene adaptive Zeitschritte wählen, werden beide Kurven auf ein gemeinsames, feines Referenz-Zeitraster (z. B. stückweise kubische Hermite-Interpolation oder lineare Interpolation nach engem `h_max`) abgebildet. Geprüft werden sowohl die maximale punktweise Abweichung (`L_∞`) als auch die gewichtete `L₂`-Norm sowie Kennwerte (Spitzenwert, Überschwingen, Frequenz, Welligkeit `ΔU_pp`). Bei steilen Flanken empfiehlt sich zusätzlich eine kleine Zeittoleranz (`Δt`-Fenster), damit eine `1-ns`-Flankenverschiebung nicht als `5-V`-Spannungsfehler erscheint.
5. **Einbindung in Tests:** Die analytischen Fälle (V1–V8) laufen **immer** als Pflicht in `cargo test` und `npm run check` (ohne ngspice). Der ngspice-Abgleich läuft als eigene Prüfsuite (`node werkzeuge/referenz-test.mjs` bzw. `#[ignore]`-Test in Rust), die automatisch prüft, ob `ngspice` lokal vorhanden ist.

---

## 8. Offene Werkzeuge: Vergleich und Empfehlung

Alle Angaben wurden am **16.12.2026** direkt über die jeweiligen Projekt-Repositories, Release-Metadaten, `crates.io` und Paketquellen geprüft.

### 8.1 Übersichtstabelle

| Werkzeug | Sprache | Lizenz | Stand / Version (geprüft 16.12.2026) | Größe | Pflege | Eignung |
|---|---|---|---|---|---|---|
| **[ngspice](https://ngspice.sourceforge.io/)** | C | **BSD-3-Clause** (Teile BSD-alt / XSPICE-PD / optionale LGPL-Anteile) | **v47** (11.08.2026) | Quelltext-Tarball `ngspice-47.tar.gz`: `13,11 MB` (`13 105 136 B`); Debian-Paket 45.2 installiert `~8,8 MB` ([`STANDARDS.md`](../STANDARDS.md)) | **Sehr aktiv** (regelmäßige Releases 2025/2026, KiCad-Backend) | **Top-Referenz** für Validierungstests; als C-Baustein (`libngspice`) widerspricht es dem eigenen Rust-Rechenweg |
| **[Xyce](https://github.com/Xyce/Xyce)** | C++ | **GPL-3.0** | **v7.10.0** (21.07.2025; GitHub-Commits bis 07.12.2026) | GitHub-Repo `98,4 MB` zzgl. **Trilinos**-Build-Framework (sehr groß; genaue Tarball-Größe auf Sandia-Server nicht abgefragt) | **Aktiv** (Sandia National Laboratories) | **Ungeeignet** für Ohmwerk (GPL-3.0, riesiger C++/Trilinos-Stack für Groß-ICs/HPC) |
| **[Gnucap](https://savannah.gnu.org/projects/gnucap)** | C++ | **GPL-2.0-or-later** / Teile **GPL-3.0+** | Savannah-Tags bis `dev-20231130`, Entwickler-Snapshots bis 2026 | Debian-Quelltarball `776,3 KiB`, installiert `919 KiB` | **Mäßig** (kleine Entwicklergruppe, lange Abstände zwischen stabilen Releases) | **Kein Baustein** (GPL); als Referenz weniger Standard-SPICE-kompatibel als ngspice |
| **[Qucs-S](https://github.com/ra3xdh/qucs_s)** | C++ (Qt) | **GPL-2.0-or-later** | **v26.2.0** (01.12.2026; Commits bis 15.12.2026) | Linux AppImage `43,8 MB`, macOS DMG `175,2 MB` | **Sehr aktiv** | **Kein Solver** (reine GUI rund um ngspice/Xyce) → weder Baustein noch Referenz |
| **[spice21](https://crates.io/crates/spice21)** | Rust | **BSD-3-Clause** | **v0.1.5** (27.12.2020) | `.crate`: `573,2 KiB` (`573 169 B`) | **Eingestellt / unpflegt** (Beschreibung „Coming Soon“, Original-Repo `dan-fritchman/Spice21` nicht mehr auf GitHub; Autor arbeitet an [`Hdl21`](https://github.com/dan-fritchman/Hdl21) mit externen SPICE-Engines) | **Nicht verwenden** |
| **[faer](https://crates.io/crates/faer)** ([Codeberg](https://codeberg.org/sarah-quinones/faer) / [GitHub](https://github.com/sarah-quinones/faer-rs)) | Rust | **MIT** | **v0.24.4** (24.06.2026; Commits bis 22.10.2026) | `.crate`: `1,90 MB` (`1 897 499 B`), ~19 Crate-Abhängigkeiten (`gemm`, `pulp`, `num-complex`, `dyn-stack` u. a.) | **Sehr aktiv** (7,1 Mio. Downloads) | **Bester optionaler Rust-Baustein** für dichte & dünn besetzte LU (`COLAMD` + `lu.rs`, `f64` & `c64`), falls Fremd-Crates erlaubt werden |
| **[nalgebra-sparse](https://crates.io/crates/nalgebra-sparse)** ([GitHub](https://github.com/dimforge/nalgebra)) | Rust | **Apache-2.0** | **v0.12.0** (24.05.2026) | `.crate`: `93,5 KiB` (`93 508 B`) | **Aktiv** (Teil von `dimforge/nalgebra`) | **Ungeeignet für MNA:** `src/factorization/` enthält nur `cholesky.rs` (SPD), **keine unsymmetrische Sparse-LU**! |
| **[KLU / SuiteSparse](https://github.com/DrTimothyAldenDavis/SuiteSparse)** | C | **LGPL-2.1-or-later** (`KLU`, `BTF`); `AMD`/`COLAMD`/`SuiteSparse_config` BSD-3 | **KLU v2.3.6** (25.07.2025) in **SuiteSparse v7.14.1** (14.09.2026) | Gesamt-Repo `348 MB`; KLU-Modul selbst sehr kompakt (C-Quelltext + 4 kleine Basismodule) | **Sehr aktiv** (Timothy A. Davis, Texas A&M) | **Algorithmisches Vorbild**, aber als C-FFI mit LGPL-Pflichten für Steckbrett-Größen unnötig schwergewichtig |

### 8.2 Empfehlung für Ohmwerk

1. **Eigener Rechenkern in Rust bleibt die richtige Architektur.** Ein eingebettetes `libngspice` würde zwar sofort fertige Zahlen liefern, aber Ohmwerks Kern-Mehrwert zerstören: einen didaktischen, schrittweisen Rechenweg, das strenge Prinzip „offene Werte nicht erraten“, einheitliche Quellenprüfung, nahtlose Anbindung an die 3D-Steckbrett-Topologie und null native C-Abhängigkeiten beim Bau der signierten Mac-App.
2. **Dichte LU zuerst (ohne Fremdpakete, voll kompatibel zu [`docs/STANDARDS.md`](../STANDARDS.md)):** Ein sauberes eigenes LU-Modul mit Spaltenpivotsuche, Zeilen-Äquilibrierung, iterativer Nachverbesserung und komplexer Variante (`Complex<f64>` für AC) in flachem `Vec<f64>` deckt typische Steckbrett-Schaltungen (`n ≤ 120`) vollständig und ohne jede externe Abhängigkeit ab.
3. **Sparse-LU als geplante Ausbaustufe (ab `n > 120` in Transienten):** Hinter einem schlanken `LinearSolver`-Trait lässt sich später entweder ein eigenes CSC-Markowitz-/Gilbert-Peierls-Modul (reines Rust, ohne Fremdpakete) oder — nach ausdrücklicher Freigabe als bewusste Ausnahme von „keine Crates von außen“ — **`faer` (MIT)** einhängen. **`nalgebra-sparse`** scheidet mangels unsymmetrischer LU aus, **`spice21`** ist tot, **`KLU`** bringt unnötigen C-FFI-/LGPL-Aufwand.
4. **`ngspice` (v47, BSD-3) ausschließlich als externe Entwicklungs- und Testreferenz:** Nicht in die App einbauen, sondern für die automatisierte Validierungssuite gegen komplexe nichtlineare Schaltungen (Gleichrichter, BJT, MOSFET, OPV, Optokoppler, Darlington-Treiber) nutzen.

---

## 9. Primärquellen-Verzeichnis

1. **Ho, C.-W., Ruehli, A. E., & Brennan, P. A. (1975):** *The Modified Nodal Approach to Network Analysis.* IEEE Transactions on Circuits and Systems, 22(6), 504–509. [DOI 10.1109/TCS.1975.1084079](https://doi.org/10.1109/TCS.1975.1084079).
2. **Nagel, L. W. (1975):** *SPICE2: A Computer Program to Simulate Semiconductor Circuits.* Memorandum UCB/ERL M520, University of California, Berkeley. [Publikationsseite](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1975/9602.html) · [PDF](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1975/Archive/ERL-m-520.pdf).
3. **Quarles, T. L. (1989):** *Analysis of Performance and Convergence Issues for Circuit Simulation.* Memorandum UCB/ERL M89/42, University of California, Berkeley. [Publikationsseite](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1989/1216.html) · [PDF](http://www2.eecs.berkeley.edu/Pubs/TechRpts/1989/Archive/ERL-89-42.pdf).
4. **Najm, F. N. (2010):** *Circuit Simulation.* Wiley-IEEE Press, ISBN 978-0-470-53871-5 (Kap. 2 MNA, Kap. 3 Lineare Algebra, Kap. 4 Nichtlineare DC-Verfahren & Homotopie, Kap. 5 Zeitbereich & LMS).
5. **Kundert, K. S. (1995):** *The Designer's Guide to SPICE and Spectre.* Kluwer / Springer, ISBN 978-0-7923-9571-0, [DOI 10.1007/978-1-4757-7009-4](https://doi.org/10.1007/978-1-4757-7009-4) (Kap. 2 DC & Konvergenz, Kap. 3 Kleinsignal/AC, Kap. 4 Transient, LTE & Trapez-Klingeln).
6. **Vladimirescu, A. (1994):** *The SPICE Book.* John Wiley & Sons, ISBN 978-0-471-60926-1 (Kap. 2–6 Analysen & Halbleitermodelle, Kap. 9–10 Algorithmen & Konvergenz).
7. **Pillage, L. T., Rohrer, R. A., & Visweswariah, C. (1995):** Lehrbuch der Schaltungssimulation (Methoden für Schaltungs- und Systemsimulation), McGraw-Hill, ISBN 978-0-07-050169-0.
8. **Dahlquist, G. G. (1963):** *A Special Stability Problem for Linear Multistep Methods.* BIT Numerical Mathematics, 3(1), 27–43. [DOI 10.1007/BF01963532](https://doi.org/10.1007/BF01963532).
9. **Gear, C. W. (1971):** *Simultaneous Numerical Solution of Differential-Algebraic Equations.* IEEE Transactions on Circuit Theory, 18(1), 89–95. [DOI 10.1109/TCT.1971.1083221](https://doi.org/10.1109/TCT.1971.1083221).
10. **Bank, R. E., Coughran, W. M., Fichtner, W., Grosse, E. H., Rose, D. J., & Smith, R. K. (1985):** *Transient Simulation of Silicon Devices and Circuits.* IEEE Trans. CAD, 4(4), 436–451. [DOI 10.1109/TCAD.1985.1270142](https://doi.org/10.1109/TCAD.1985.1270142).
11. **Markowitz, H. M. (1957):** *The Elimination Form of the Inverse and Its Application to Linear Programming.* Management Science, 3(3), 255–269. [DOI 10.1287/mnsc.3.3.255](https://doi.org/10.1287/mnsc.3.3.255).
12. **Kundert, K. S. (1986):** *Sparse Matrix Techniques.* In: Ruehli, A. E. (Hrsg.), *Circuit Analysis, Simulation and Design*, Part 1, North-Holland (zugehöriger Code: Sparse 1.3 auf Netlib).
13. **Davis, T. A., & Natarajan, E. P. (2010):** *Algorithm 907: KLU, A Direct Sparse Solver for Circuit Simulation Problems.* ACM Trans. Math. Softw., 37(3), Art. 36. [DOI 10.1145/1824801.1824814](https://doi.org/10.1145/1824801.1824814).
14. **Golub, G. H., & Van Loan, C. F. (2013):** *Matrix Computations.* 4. Aufl., Johns Hopkins University Press, ISBN 978-1-4214-0794-4 (Kap. 2–3).
15. **Shockley, W. (1949):** *The Theory of p-n Junctions in Semiconductors and p-n Junction Transistors.* Bell Syst. Tech. J., 28(3), 435–489. [DOI 10.1002/j.1538-7305.1949.tb03645.x](https://doi.org/10.1002/j.1538-7305.1949.tb03645.x).
16. **Ebers, J. J., & Moll, J. L. (1954):** *Large-Signal Behavior of Junction Transistors.* Proc. IRE, 42(12), 1761–1772. [DOI 10.1109/JRPROC.1954.274797](https://doi.org/10.1109/JRPROC.1954.274797).
17. **Gummel, H. K., & Poon, H. C. (1970):** *An Integral Charge Control Model of Bipolar Transistors.* Bell Syst. Tech. J., 49(5), 827–852. [DOI 10.1002/j.1538-7305.1970.tb01803.x](https://doi.org/10.1002/j.1538-7305.1970.tb01803.x).
18. **Shichman, H., & Hodges, D. A. (1968):** *Modeling and Simulation of Insulated-Gate Field-Effect Transistor Switching Circuits.* IEEE JSSC, SC-3(3), 285–289. [DOI 10.1109/JSSC.1968.1049902](https://doi.org/10.1109/JSSC.1968.1049902).
19. **Meyer, J. E. (1971):** *MOS Models and Circuit Simulation.* RCA Review, 32(1), 42–63.
20. **Boyle, G. R., Cohn, B. M., Pederson, D. O., & Solomon, J. E. (1974):** *Macromodeling of Integrated Circuit Operational Amplifiers.* IEEE JSSC, SC-9(6), 353–364. [DOI 10.1109/JSSC.1974.1050528](https://doi.org/10.1109/JSSC.1974.1050528).
21. **Schubert, E. F. (2006):** *Light-Emitting Diodes.* 2. Aufl., Cambridge University Press, ISBN 978-0-521-86538-8.
22. **Ben-Yaakov, S., & Peretz, M. M. (2005):** *A SPICE Compatible Behavioral Electrical Model of a Heated Tungsten Filament.* IEEE APEC 2005, Bd. 2, 1079–1084. [DOI 10.1109/APEC.2005.1453128](https://doi.org/10.1109/APEC.2005.1453128).
23. **Carlà, M. (2013):** *Stefan-Boltzmann law for the tungsten filament of a light bulb: Revisiting the experiment.* American Journal of Physics, 81(7), 512–517. [DOI 10.1119/1.4802873](https://doi.org/10.1119/1.4802873).
24. **Tietze, U., Schenk, C., & Gamm, E. (2019):** *Halbleiter-Schaltungstechnik.* 16. Aufl., Springer Vieweg, ISBN 978-3-662-48553-8.
25. **ngspice-Handbuch & Quelltext:** [ngspice.sourceforge.io](https://ngspice.sourceforge.io/) · [ngspice-46-manual.pdf](https://sourceforge.net/projects/ngspice/files/ng-spice-rework/old-releases/46/ngspice-46-manual.pdf/download) · SourceForge-Quelltext ([`devsup.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/devsup.c), [`cktterr.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktterr.c), [`cktop.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktop.c), [`cktntask.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/analysis/cktntask.c), [`niconv.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/maths/ni/niconv.c), [`dioload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/dio/dioload.c), [`swload.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/sw/swload.c), [`vsrcacct.c`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/spicelib/devices/vsrc/vsrcacct.c), [`const.h`](https://sourceforge.net/p/ngspice/ngspice/ci/master/tree/src/include/ngspice/const.h)).
26. **Herstellerdatenblätter & Technische Hinweise:** Texas Instruments [LM358 (SLOS068)](https://www.ti.com/lit/ds/symlink/lm358.pdf), [LM393 (SLCS005)](https://www.ti.com/lit/ds/symlink/lm393.pdf), [ULN2003A (SLRS027)](https://www.ti.com/lit/ds/symlink/uln2003a.pdf); [Nichicon Aluminum Electrolytic Capacitors Technical Notes](https://www.nichicon.co.jp/english/products/pdf/aluminum.pdf); Sharp PC817X Series Datasheet & Vishay 1N4148 / Kingbright WP7113* (auch zitiert in [`bauteile/katalog.json`](../../bauteile/katalog.json)).
27. **NIST CODATA (SI 2019):** [Boltzmann-Konstante `k`](https://physics.nist.gov/cgi-bin/cuu/Value?k) · [Elementarladung `e`](https://physics.nist.gov/cgi-bin/cuu/Value?e) · [Stefan-Boltzmann-Konstante `σ`](https://physics.nist.gov/cgi-bin/cuu/Value?sigma).

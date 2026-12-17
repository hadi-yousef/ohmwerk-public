# Recherche: Darstellung der Simulationsergebnisse für das Rechenwerk

Auftrag: (Stand 16.12.2026). Grundlage ist der bestehende Stand von Ohmwerk: Oberfläche unter [`public/bereiche/werkbank.js`](../../public/bereiche/werkbank.js), 3D-Szene in [`public/ohm/szene.js`](../../public/ohm/szene.js), [`public/ohm/teile3d.js`](../../public/ohm/teile3d.js), [`public/ohm/leitung.js`](../../public/ohm/leitung.js), [`public/ohm/raster.js`](../../public/ohm/raster.js) und [`public/ohm/modelle3d.js`](../../public/ohm/modelle3d.js), Aussehen in [`public/design-glas.css`](../../public/design-glas.css), Rechenkern-Vertrag in [`kern/VERTRAG.md`](../../kern/VERTRAG.md).

Jede fachliche Aussage nennt ihre Quelle (URL, Handbuch mit Abschnitt, Paper mit DOI, Dateipfad im Repo oder eigene Messung). Was nicht belegt ist, steht ausdrücklich als **offen** oder **nicht gemessen** da.

---

## Kurzzusammenfassung: Die zehn wichtigsten Empfehlungen

1. **Stromfluss über ein `InstancedMesh` animieren:** Bewegte Kugeln/Tropfen laufen bogenlängen-treu entlang der Leitungs-Polylinien, Bauteilbeine und aktiven Steckbrettstreifen-Abschnitte; ihre Richtung folgt strikt der technischen Stromrichtung (`+` nach `−` nach [IEC 60375:2018](https://webstore.iec.ch) bzw. [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 5.1).
2. **Stromgeschwindigkeit logarithmisch stauchen und ehrlich beschriften:** Eine vorzeichenbehaftete Kompression $v(I) \propto \operatorname{sgn}(I)\cdot\ln(1 + |I|/I_0)$ mit harter Deckelung unterhalb der Stroboskop-Grenze verhindert, dass kleine Basisströme stillstehen oder große Ströme rückwärts springen. Eine sichtbare Tempo-Legende erklärt die Stauchung, der exakte Wert $I$ steht immer als Zahl daneben.
3. **Farbenblind-taugliche, divergierende Potentialskala statt Rot–Grün:** **Fabio Crameri `vik`** (MIT, DOI [10.5281/zenodo.1243862](https://doi.org/10.5281/zenodo.1243862)) oder **Paul Tol `BuRd`** ([sronpersonalpages.nl/~pault](https://sronpersonalpages.nl/~pault/#sec:diverging)) statt Rot–Grün (nicht barrierefrei nach [Wong 2011](https://doi.org/10.1038/nmeth.1618) und in Ohmwerk für Fehler/Fertig belegt). In 3D mit `toneMapped: false`, weil [`szene.js`](../../public/ohm/szene.js#L28) `AgXToneMapping` nutzt.
4. **Bezugspunkt und schwebende Netze eindeutig trennen:** Der gewählte Bezug (`bezug`, `N0` in [`kern/VERTRAG.md`](../../kern/VERTRAG.md)) bildet den `0 V`-Anker der Legende; unbestimmte Netze (`bestimmt: false`) und getrennte Stromkreise erhalten eine eigene neutrale Markierung (`#FFEE99` / Schraffur + `?`), nie die `0 V`-Farbe.
5. **Oszilloskop mit gekoppelter 3D-Zeitleiste:** Mehrkanal-Ansicht (überlagert und gestapelt wie EveryCircuit, iCircuit und LTspice) mit SI-Achsen nach [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 5.4, zwei Tastatur-Cursorn ($\Delta t$, $1/\Delta t$, $\Delta y$), exakten Fenster-Kennwerten (Spitze-Spitze, Effektivwert, Mittelwert, Frequenz) und Flankentrigger mit Hysterese/Holdoff. Ein Zeitschieberegler koppelt den Cursor an 3D-Farben und Stromfluss.
6. **Bode-Diagramm als synchrones Doppeldiagramm:** Oben Betrag in dB ($20\log_{10}|U_{\text{out}}/U_{\text{in}}|$ klar vom absoluten dBV unterschieden), unten Phase in Grad (umschaltbar gewickelt/entfaltet) über gemeinsamer logarithmischer Frequenzachse; die **−3-dB-Grenzfrequenz** (genau $10\log_{10}(0{,}5) \approx -3{,}01\text{ dB}$) wird als Referenzlinie mit Fähnchen markiert.
7. **Grenzen, Fehler und fehlende Datenblätter offen zeigen:** Überlasten (`auslastung`), Nicht-Konvergenz (Kurve leeren statt veraltete Kurven stehen lassen), Modellannahmen (Kleinsignal, 25 °C, Stücklinearisierung) und fehlende Datenblätter (`quelle: "katalog"` / `"annahme"` / `"offen"`) erhalten neben Rot/Orange eigene Symbole und Klartext.
8. **`uPlot` (MIT, 51,1 KB JS + 1,9 KB CSS) für alle Diagramme wählen:** Ohne Build-Schritt als Einzeldatei in `public/` nutzbar, besteht `node --check` und [`systemVerstoss`](../../werkzeuge/check-regeln.mjs), unterstützt logarithmische Skalen (`distr: 3`) und `uPlot.sync`, schlägt Chart.js/ECharts/dygraphs/Plotly bei 100 000+ Punkten deutlich und öffnet keinen zweiten WebGL-Kontext neben WebKit/`Werkbank3D`.
9. **3D-Leistung gezielt drosseln:** `InstancedMesh` mit `THREE.DynamicDrawUsage` und vorberechneten Bogenlängen-Tabellen statt `CurvePath` pro Frame. Die Animationsschleife (`requestAnimationFrame`) pausiert bei verdecktem Tab (`document.hidden`), bei `prefers-reduced-motion: reduce` und bei stehendem Gleichstrom ohne Wiedergabe; Schattenkarten und DOM-Layout (`marken()`) laufen nie im Animationstakt.
10. **Barrierefreiheit durchgängig nach WCAG 2.2:** Keine Information allein über Farbe ([WCAG 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)), Kurvenkontrast $\ge 3:1$ mit Linienstilen ([WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)), volle Tastaturführung für Zeitleiste und Cursor ([WCAG 2.1.1](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html)) und automatische Umstellung auf statische Richtungspfeile bei `prefers-reduced-motion: reduce` ([WCAG 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html), Technik [C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39)).

---

## 1. Stromfluss in der 3D-Werkbank

### 1.1 Pfade: Leitungen, Bauteilbeine und Steckbrettstreifen

Ohmwerk kennt drei Gruppen stromführender Geometrien, für die im Code teils bereits exakte Stützpunkte vorliegen:

1. **Steckbrücken und freie Zuleitungen:**
   - [`leitungKoerper()`](../../public/ohm/teile3d.js#L420-L433) legt die exakt gerechnete Mittellinie aus `linieAusPlan()` (Geraden + 8-fach unterteilte Viertel- und Eckenbögen in [`leitung.js`](../../public/ohm/leitung.js#L63-L109)) unter `g.userData.punkte` ab.
   - [`freiZuleitung()`](../../public/ohm/teile3d.js#L314-L329) für Batterie, Netzteil und Module speichert 49 Stützpunkte entlang einer `CatmullRomCurve3(..., false, 'centripetal')` in `m.userData.punkte`, und [`aufLage()`](../../public/ohm/modelle3d.js#L96) sammelt sie in `aussen.userData.zuleitungen[pin]`.
   - **Empfehlung:** Für jede Leitung läuft eine einheitliche Punktespur entlang `userData.punkte` in positiver Richtung (`von → nach`), wenn der berechnete Strom `strom > 0` ist, und rückwärts (`nach → von`), wenn `strom < 0` ist.

2. **Bauteilbeine (axial, stehend, DIP, TO-92):**
   - Prozedurale Bauteile in [`teile3d.js`](../../public/ohm/teile3d.js#L115-L290) berechnen ihre Bein-Polylinien über [`axialBeinWege()` und `beinWege()`](../../public/ohm/beine.js) bereits als Punktlisten `weg.a`, `weg.b` bzw. `weg.wege[pin]`, reichen sie bisher aber nicht an `userData` durch. Diese Punktlisten lassen sich beim Bau direkt mit ablegen.
   - **Offene Lücke bei `.glb`-Modellen:** Geprüfte `.glb`-Modelle in [`modelle3d.js`](../../public/ohm/modelle3d.js#L47-L137) tragen ihre Beine fest im Mesh (nur gekappt per Clipping-Ebene) und liefern keine Polylinie der Einzeldrähte, außer bei gebogenen LEDs/Elkos (`aufGebogeneBeine`, dort werden die Beine aus `teile3d.js` eingesetzt) oder über benannte Anker (`SPITZE_<pin>`, `AUSTRITT_<pin>`, siehe [`docs/MODELLE.md`](../MODELLE.md)). Wo keine Bein-Polylinie existiert, bleibt als ehrliche Lösung entweder eine gerade Ersatzlinie vom Loch (`pins[pin]`) zum Austrittspunkt bzw. Körperrand oder der Verzicht auf Punkte innerhalb undurchsichtiger Gehäuse (wie auch bei IC-Körpern).

3. **Steckbrettstreifen und Streifenraster (`raster.js`):**
   - In [`raster.js`](../../public/ohm/raster.js#L91-L108) verbindet ein Streifen bis zu 5 Löcher (`a`–`e` oder `f`–`j` je Spalte), eine ungeteilte Versorgungsschiene bis zu 50 Löcher (`+a1`…`+a50`) und eine Reihe auf dem Streifenraster bis zum nächsten Schnitt (`schnitte`).
   - Im realen Steckbrett fließt Strom **nicht** durch den gesamten Streifen bis zu leeren Löchern, sondern nur zwischen den elektrisch angeschlossenen Löchern desselben Streifens. Der Rechenkern legt ideale Streifen zu einem Knoten zusammen ([`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 3.2 und 4.1).
   - **Mathematisch korrekte Berechnung des Streifenstroms (1D-Kirchhoff-Bilanz):** Jedes angeschlossene Loch $k \in \{1,\dots,m\}$ eines Streifens (sortiert entlang der Streifenachse $z$ bei Spalten bzw. $x$ bei Schienen/Streifenraster) trägt die Summe der Zuflüsse $I_{\text{zu}}(k)$ aus den dort gesteckten Pins und Leitungen (Vorzeichen: Zufluss in den Streifen positiv, Abfluss negativ). Nach dem Kirchhoffschen Knotensatz (KCL) fließt im Streifenabschnitt zwischen Loch $k$ und Loch $k+1$ exakt der Teilstrom
     $$I_{k \to k+1} = \sum_{j=1}^{k} I_{\text{zu}}(j)$$
     mit $\sum_{j=1}^{m} I_{\text{zu}}(j) = 0$. Leere Löcher vor Loch $1$ und hinter Loch $m$ führen $I = 0$. Stecken zwei Pins im **selben** Loch (`S1:a14`, erlaubt nach [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 3.2), tauschen sie dort ihren Strom direkt aus; über die Kontaktfeder des Streifens fließt dann nur der verbleibende Reststrom.
   - **Darstellung:** Da die Kontaktfedern im [`steckbrett3d.js`](../../public/ohm/steckbrett3d.js) im Schacht unter der weißen Kunststoffoberfläche liegen, sollten Streifenströme **knapp über der Oberfläche** (z. B. als leuchtende Schiene/Linie bei $y = H + 0{,}15\text{ mm}$ zwischen den beteiligten Löchern, analog zu `markiere()` in [`szene.js`](../../public/ohm/szene.js#L196-L202)) oder optional in halbtransparenter Röntgenansicht des Trägers laufen.

### 1.2 Technische Stromrichtung

Ohmwerk muss konsequent die **technische Stromrichtung** (Bewegungsrichtung positiver Ladungsträger, im äußeren Stromkreis vom Plus- zum Minuspol) verwenden:

- **Normenbezug:** Internationale Norm **IEC 60375:2018** (*Conventions concerning electric circuits*, Ausgabe 3.0, [IEC Webstore](https://webstore.iec.ch)), deutsche Fassung **DIN EN IEC 60375**, legt die Bezugsrichtungen, Vorzeichen und Zählpfeile für Ströme und Spannungen fest.
- **Abgleich mit dem Rechenkern:** [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 5.1 definiert `groessen` bereits nach der technischen Stromrichtung im Verbraucherpfeilsystem: Bei Zweipolen gilt `U` von Pin `1 → 2` (bzw. `A → K`, `+ → −`) und `I` fließt im Bauteil von `1 → 2`; bei Quellen fließt `I` aus `+` heraus in die Schaltung; bei Leitungen (`L1`) von `von → nach` (Abschnitt 5.3). Die Richtung der animierten Punkte folgt also direkt dem Vorzeichen von `I` ohne Umrechnung.
- **Elektronenfluss optional?** Für Lehreinsteiger kann ein optionaler Schalter „Elektronenfluss (− → +)“ (wie bei CircuitJS1 und iCircuit) ergänzt werden, sollte aber **aus** als Vorgabe bleiben, damit Punktbewegung und Pfeilspitzen im Schaltplan/Rechenweg nicht widersprüchlich laufen.

### 1.3 Geschwindigkeit in Abhängigkeit vom Strom und ehrliche Beschriftung

In realen Schaltungen liegen gleichzeitig Ströme über mehrere Größenordnungen vor. Beispiel aus [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 6 (Prüffall „Transistor“): Basisstrom $I_B = 0{,}43\text{ mA}$ neben Kollektorstrom $I_C = 12{,}7\text{ mA}$ (Faktor $\approx 30$). Bei einem Spannungsteiler mit LED oder einem OP-Eingang treten leicht $10\text{ \mu A}$ neben $100\text{ mA}$ oder $1\text{ A}$ auf (Faktor $10^4$ bis $10^5$).

| Abbildung $v(I)$ | Formel / Prinzip | Vorteil | Problem |
|---|---|---|---|
| **Linear** | $v = k \cdot I$ | Verhältnisse direkt ablesbar ($2\times$ Strom $= 2\times$ Tempo) | Kleine Ströme ($\mu\text{A}$) stehen optisch still; große Ströme überschreiten die zeitliche Abtastgrenze (Wagon-Wheel-/Stroboskop-Effekt nach Nyquist-Shannon) |
| **Linear + harte Sättigung / Modulo** | $v = \operatorname{clamp}(k\cdot I, -v_{\max}, v_{\max})$ | Verhindert Rückwärtsspringen bei hohen Strömen | Verliert jede Unterscheidung oberhalb der Sättigung; kleine Ströme bleiben unsichtbar |
| **Logarithmisch + weiche Sättigung (Empfehlung)** | $v(I) = \operatorname{sgn}(I)\cdot v_{\max}\cdot \frac{\ln(1 + |I|/I_0)}{\ln(1 + I_{\text{sat}}/I_0)}$ mit Deckelung auf $v_{\max}$ für $|I| > I_{\text{sat}}$ (Totzone für $|I| < I_{\min}$) | Macht $\mu\text{A}$, $\text{mA}$ und $\text{A}$ gleichzeitig sichtbar und unterscheidbar; verhindert Stroboskop-Aliasing | Nicht proportional: $100\text{ mA}$ wirkt nicht $10\times$ schneller als $10\text{ mA}$ (Wahrnehmungsgesetz nach [Stevens 1957, DOI 10.1037/h0046162](https://doi.org/10.1037/h0046162)) |

**Mathematische Grenze gegen Stroboskop-Aliasing (Nyquist-Grenze):** Bei einer Bildwiederholrate $f_{\text{fps}}$ (typisch $60\text{ Hz}$, $\Delta t \approx 16{,}67\text{ ms}$) und einem Punktabstand $\Delta s$ auf der Leitung (z. B. $\Delta s = 4\text{ mm}$) darf sich ein Punkt pro Frame höchstens um $\Delta s_{\text{frame}} < \frac{1}{2}\Delta s$ bewegen. Bewegt er sich weiter als $\frac{1}{2}\Delta s$ je Bild, nimmt das menschliche Auge eine **scheinbare Rückwärtsbewegung** wahr (Temporal Aliasing). Daraus folgt direkt das physikalisch saubere Maximum:
$$v_{\max} \le \frac{\Delta s}{2 \cdot \Delta t_{\max}}$$
Bei $\Delta s = 4\text{ mm}$ und $60\text{ Hz}$ liegt die Grenze bei $120\text{ mm/s}$; rechnet man konservativ für $30\text{ Hz}$ ($\Delta t_{\max} = 33{,}3\text{ ms}$), liegt $v_{\max} = 60\text{ mm/s}$ (bei $\Delta s = 6\text{ mm}$: $90\text{ mm/s}$).

**Ehrliche Beschriftung (Pflicht bei nichtlinearer Abbildung):**
1. Eine kompakte **Tempo-Legende** am Bühnenrand nennt ausdrücklich: *„Stromfluss-Tempo logarithmisch gestaucht“* (kein proportionaler Vergleich) und zeigt drei Referenzwerte mit Punktgeschwindigkeit (z. B. `0,1 mA`, `10 mA`, `≥ 100 mA (gedeckelt)`).
2. **Totzone:** Ströme unterhalb der numerischen Nullschwelle (`|I| < 1 µA` bzw. `1e-12` aus [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 4.6) bewegen **keinen** Punkt; ist ein Strom `null` („nicht bestimmbar“ oder „nicht gerechnet“), werden **keine** Punkte gezeichnet.
3. **Exakte Zahl bleibt führend:** Beim Überfahren oder Auswählen einer Leitung oder eines Bauteils steht immer der exakte SI-Wert (`I = 21,2 mA`).

### 1.4 Was andere Schaltungssimulatoren machen (mit Quellen)

| Simulator | Punkte / Darstellung | Stromrichtung | Geschwindigkeit & Skalierung | Quelle |
|---|---|---|---|---|
| **Falstad CircuitJS1** | Gelbe (technisch) bzw. cyanfarbene (Elektronen) Quadrate im Abstand `ds = 16 px` entlang von Elementen und Leitungen | Umschaltbar über Menü „Conventional Current Motion“ (`conventionCheckItem`) | Pro Element linear im Strom mit Modulo-Begrenzung: `cadd = cur * currentMult; cadd %= 8;` (`CircuitElm.java`); globaler Schieberegler exponentiell: `c = Math.exp(c / 3.5 - 14.2); currentMult = 1.7 * inc * c` (`CirSim.java`). Durch `%= 8` bei `ds = 16` droht bei zu hohem Reglerwert Aliasing. | [`CircuitElm.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/CircuitElm.java) (`drawDots` Z. 325–340, `updateDotCount` Z. 811–824), [`CirSim.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/CirSim.java) (`currentBar` Z. 1288–1292) |
| **EveryCircuit** | Bewegte Punkte direkt über Leitungen und Bauteilen; zusätzliche feste Stromzahlen (`18.8 mA`) an analogen Zweigen | Technische Stromrichtung (`+` nach `−`) | Geschwindigkeit **und** Helligkeit der Punkte variieren mit der Stromstärke; bei AC oszillieren die Punkte hin und her. Genaue Abbildungsformel nicht öffentlich dokumentiert (**offen**). | [EveryCircuit User Manual](https://everycircuit.com/help), Abschnitt „Visualization“ |
| **iCircuit** | Kleine gelbe Punkte (`Current Dots`) entlang der Zweige; abschaltbar | Umschaltbar zwischen *Conventional Flow* und *Electron Flow* | Geschwindigkeit und Richtung hängen von Betrag und Richtung des Zweigstroms ab. Genaue mathematische Formel in der Doku nicht genannt (**offen**). | [iCircuit User Manual](https://icircuitapp.com/usermanual), Abschnitt „Visualization Settings“ |
| **Autodesk Tinkercad Circuits** | **Keine** animierten Strompunkte auf Leitungen | – | Keine Strömungsanimation; Strom zeigt sich indirekt (LED-Leuchten, Motordrehung, Überlast-Symbol) oder als Zahl über ein in Reihe geschaltetes Multimeter. | [Tinkercad Help / Circuits](https://www.tinkercad.com/learn/circuits) (Befund: nur Komponenten-Zustände und Messgeräte, keine Draht-Animation) |

---

## 2. Spannungen: Farbskala, Beschriftung, Legende, Bezugspunkt

### 2.1 Anforderungen an die Potential-Farbskala in Ohmwerk

1. **Divergierend um 0 V:** Spannungen haben ein positives oder negatives Vorzeichen gegen den Bezug (`0 V`). Eine divergierende Skala trennt zwei Pole sauber durch eine neutrale Mitte ([Moreland 2009, DOI 10.1007/978-3-642-10520-3_9](https://doi.org/10.1007/978-3-642-10520-3_9)).
2. **Farbenblind-tauglich (CVD):** Rund 8 % der Männer und 0,5 % der Frauen nordeuropäischer Herkunft haben eine Rot-Grün-Schwäche (Deuteranopie/Protanopie; [Wong 2011, *Nature Methods*, DOI 10.1038/nmeth.1618](https://doi.org/10.1038/nmeth.1618)). Daher scheiden Rot–Grün-Skalen wie in **CircuitJS1** (`Color.red` für negativ, `Color.green` für positiv, `Color.gray` für 0 V; [`CircuitElm.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/CircuitElm.java) `initClass`) und **iCircuit** (Rot unter GND, Grün über GND; [iCircuit User Manual](https://icircuitapp.com/usermanual)) aus.
3. **Verträglichkeit mit Ohmwerks Signal- und Trägerfarben:**
   - [`AGENTS.md`](../../AGENTS.md) und [`public/design-glas.css`](../../public/design-glas.css) legen fest: **Rot** (`--red: #ff3b30` / `#ff453a`) meldet Fehler, **Grün** (`--green: #34c759`) fertige Schritte, **Orange** (`--orange: #ff9500`) offene Punkte/Warnungen, **Violett** (`--akz: #6a4cff`) die aktuelle Auswahl.
   - Das weiße Steckbrett (`0xf4f3ef` in [`steckbrett3d.js`](../../public/ohm/steckbrett3d.js#L36)) markiert `+`-Schienen bereits rot (`#d0262c`) und `−`-Schienen blau (`#1f63d0`).

### 2.2 Vergleich wissenschaftlich geprüfter divergierender Farbskalen

| Farbskala | Quelle & Lizenz | End- und Mittelpunkte (Hex, aus Originaldaten) | CVD-Sicherheit & Helligkeit | Eignung für Ohmwerk |
|---|---|---|---|---|
| **Crameri `vik`** | F. Crameri, *Scientific Colour Maps* (MIT, DOI [10.5281/zenodo.1243862](https://doi.org/10.5281/zenodo.1243862); [Nature Comm. 2020, DOI 10.1038/s41467-020-19160-7](https://doi.org/10.1038/s41467-020-19160-7)) | `−`: `#001261` (Tiefblau) → `0`: `#ECE5E0` → `+`: `#590008` (Dunkel-Karmesin/Braunrot) ([`vik.txt`](https://github.com/callumrollo/cmcrameri/blob/master/cmcrameri/cmaps/vik.txt)) | Wahrnehmungsgleichförmig, frei von falschen Band-Kanten, geprüft gegen Protanopie, Deuteranopie und Tritanopie (Modell [Machado et al. 2009, DOI 10.1109/TVCG.2009.113](https://doi.org/10.1109/TVCG.2009.113)) | **Sehr gut (Empfehlung 1):** Passt zur gewohnten Polung (Blau `−`, Warmrot `+`), bleibt durch gedecktes Dunkelrot optisch klar unterhalb des grellen Signalrots `#ff3b30` („Fehler“) |
| **Paul Tol `BuRd`** | P. Tol, *Colour Schemes* ([sronpersonalpages.nl/~pault](https://sronpersonalpages.nl/~pault/#sec:diverging), Stand 09.10.2022) | 9 Stufen: `#2166AC`, `#4393C3`, `#92C5DE`, `#D1E5F0`, `#F7F7F7`, `#FDDBC7`, `#F4A582`, `#D6604D`, `#B2182B`; Fehlwerte: `#FFEE99` | Explizit auf Protanopie, Deuteranopie, Tritanopie und Graustufen ausgelegt; schneidet zu dunkle Enden der ColorBrewer-Vorlage ab | **Sehr gut (Empfehlung 2):** Wenige, klar benannte Hex-Stützpunkte zum linearen Interpolieren + definiertes „Bad Data“-Gelb `#FFEE99` für `bestimmt: false` |
| **Moreland `CoolWarm`** | K. Moreland, *ISVC 2009*, DOI [10.1007/978-3-642-10520-3_9](https://doi.org/10.1007/978-3-642-10520-3_9) | `−`: `#3B4CC0` → `0`: `#DDDDDD` → `+`: `#B40426` ([`CoolWarmFloat33.csv`](https://www.kennethmoreland.com/color-maps/CoolWarmFloat33.csv)) | Symmetrisch in Msh/CIELAB, Graustufen-verträglich | **Gut:** Mittelgrau `#DDDDDD` hebt sich vom weißen Steckbrett etwas besser ab als `#F7F7F7`, wirkt aber in Hell-UI grauer |
| **ColorBrewer `PuOr` / `BrBG`** | Harrower & Brewer 2003, DOI [10.1179/000870403235002042](https://doi.org/10.1179/000870403235002042); [`colorbrewer.js`](https://colorbrewer2.org/export/colorbrewer.js) | `PuOr`: `#2d004b` ↔ `#f7f7f7` ↔ `#7f3b08` / `BrBG`: `#003c30` ↔ `#f5f5f5` ↔ `#543005` | Voll CVD-sicher (`colorblindSafe`) | **Bedingt:** Vermeidet Rot komplett, aber `PuOr`-Violett kollidiert mit `--akz` (`#6a4cff`) und `PuOr`-Orange mit `--orange` (`#ff9500`); `BrBG`-Petrol ähnelt Grün |
| **Crameri `berlin`** | F. Crameri (MIT, DOI [10.5281/zenodo.1243862](https://doi.org/10.5281/zenodo.1243862)) | `−`: `#9EB0FF` → `0`: `#190C09` (dunkel) → `+`: `#FFADAD` ([`berlin.txt`](https://github.com/callumrollo/cmcrameri/blob/master/cmcrameri/cmaps/berlin.txt)) | Wahrnehmungsgleichförmig mit dunklem Nullpunkt | **Alternative für dunkle Matte:** Kontrastiert bei `0 V` stark mit dem weißen Steckbrett, dreht aber gewohnte „hell = neutral, dunkel = hoher Betrag“-Intuition um |

### 2.3 Empfehlung für Umsetzung, Beschriftung, Legende und Bezugspunkt

1. **Farbskala und Kontrast zum weißen Steckbrett:**
   - **Paul Tol `BuRd`** (oder **Crameri `vik`**) einsetzen: Negativ = Blau (`#2166AC`), `0 V` = neutrales Grauweiß (`#F7F7F7` bzw. leicht abgedunkeltes `#DCE0E6` für bessere Sichtbarkeit), Positiv = gedecktes Karmesin (`#B2182B`).
   - Weil weiße/hellgraue `0 V`-Marken auf dem weißen Steckbrett (`0xf4f3ef`) sonst im Kontrast unter `3:1` fallen, bekommt jede Potential-Marke (Lochring oder Streifenüberzug) eine **dunkle Kontur** (`#2a2140`), wie es `.dk-punkt` in [`design-glas.css`](../../public/design-glas.css#L297) bereits macht (`inset 0 0 0 1px rgba(0,0,0,.28)`).
   - **Tone-Mapping in three.js abschalten:** [`Werkbank3D`](../../public/ohm/szene.js#L28) nutzt `THREE.AgXToneMapping` mit `toneMappingExposure = 1.15`. Materialien für Potential-Overlays und Legenden müssen `toneMapped: false` setzen, damit die 3D-Farbe exakt der 2D-Legende entspricht.
   - **Umschaltbarer „Potential-Modus“:** Im Normalbetrieb behalten Leitungen ihre echten Steckbrücken-Farben (IEC 60757, [`farben.js`](../../public/ohm/farben.js)) und Widerstände ihre Farbringe. Erst der Modus „Potentiale“ färbt Netze, Leitungs-Mäntel (oder deren leuchtende Kontur) und Kontakte nach der Potentialskala.

2. **Symmetrische Legende und Beschriftung:**
   - Die Skala ist immer **symmetrisch um `0 V`** auf `[-U_max, +U_max]` normiert (Vorgabe: $\max(|V_{\min}|, |V_{\max}|)$ aller bestimmten Netze des aktiven Stromkreises; auf Wunsch durch den Nutzer auf einen festen Bereich sperrbar, damit Vorher/Nachher-Änderungen vergleichbar bleiben).
   - Anders als bei CircuitJS1 (`CircuitElm.voltageRange = 5` als feste Vorgabe, stilles Clipping darüber) zeigt eine durchgängige Farbleiste als Glas-Pille am Rand der Bühne immer Minimum, `0 V` und Maximum mit SI-Vorsatz sowie ein Sättigungssymbol (`≥ +U_max`), falls die Skala manuell gesperrt wurde.
   - **Vorzeichen- und Textlabels:** Wichtige Knoten (Quellen, gewählte Netze, Überlast-Knoten) erhalten kompakte Marken mit Vorzeichen (`+9,00 V`, `0 V`, `−3,30 V`) wie bereits in [`werkbank.js`](../../public/bereiche/werkbank.js#L663-L691).

3. **Bezugspunkt (`bezug`) und getrennte Stromkreise:**
   - [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 3.2 und 5 liefert bereits `ergebnis.bezug` (`{ netz: "N0", grund: "Minuspol von B1" }`) sowie `ergebnis.kreise[]` und je Netz `bestimmt: true|false`.
   - Der Bezugspunkt (`N0`) bekommt ein eindeutiges Masse-/Bezugssymbol direkt am gewählten Punkt bzw. der Schiene und den Legenden-Hinweis *„Bezug 0 V: Minuspol von B1“* (mit Option „Bezug wechseln“, weil `aufbau.bezug` bereits existiert).
   - **Unbestimmte Netze (`bestimmt: false`):** Frei hängende Netze (nur über `gmin = 1 pS` gekoppelt) bekommen **niemals** die `0 V`-Farbe, sondern Tol's Bad-Data-Farbe (`#FFEE99`) mit gestrichelter Kontur und `? V`.
   - **Getrennte Stromkreise (`kreise.length > 1`):** Jeder getrennte Kreis hat seinen eigenen Bezug (`kreise[i].bezug`). Das Potential-Overlay sollte entweder nur den Kreis der aktuellen Auswahl einfärben oder jeden weiteren Kreis deutlich mit Hinweis *„Eigener Bezug (Kreis 2)“* abgrenzen.

---

## 3. Zeitverläufe: Oszilloskop-Ansicht und Zeitleiste in 3D

### 3.1 Vorbilder im Vergleich

| Vorbild | Mehrkanal & Achsen | Cursor & Messwerte | Besonderheiten / Stärken | Quelle |
|---|---|---|---|---|
| **LTspice Waveform Viewer** | Separate Plot-Panes untereinander für unterschiedliche Größen oder Einheiten; Differenzspannung direkt durch Ziehen von Knoten A nach Knoten B; Doppelklick isoliert Kurve | Bis zu 2 *Attached Cursors* (`1st` & `2nd`, per Pfeiltasten beweglich) mit Absolut- und Delta-Anzeige ($\Delta x, \Delta y, 1/\Delta x$); schnelles Ziehen einer Zoom-Box zeigt $\Delta t$ und $1/\Delta t$ in der Statuszeile; `Ctrl + Klick` auf Kurventitel berechnet Integral, Mittelwert und RMS über den gezoomten Bereich; `View → FFT` | Maßstab für präzise Cursor-, Fenster-RMS- und Differenzmessungen; Hinweis dort für saubere FFT: `.options plotwinsize=0` gegen verlustbehaftete Kompression | [LTwiki Waveform Viewer / Attached Cursors](https://ltwiki.org/index.php?title=Attached_Cursors), [Analog Devices: Computing Average or RMS](https://www.analog.com/en/resources/technical-articles/ltspice-computing-the-average-or-rms-value-of-a-trace.html) |
| **Qucs-S** | Kartesische Diagramme (`Rect`) mit frei wählbaren Farben, Dicken, Linienstilen (durchgezogen, gestrichelt, gepunktet) und Punktsymbolen; zusätzlich tabellarische Ansicht (`Tab`) | Mehrere Marker (`Ctrl + B`), per Pfeiltasten exakt über die berechneten Stützstellen fahrbar; Export ganzer Graphen als SVG/PNG und einzelner Kurven als CSV | Vorbildliche Kombination aus Linienstilen (wichtig für Barrierefreiheit) und Datentabelle neben der Kurve | [Qucs-S Documentation: Displaying Results](https://qucs-s-help.readthedocs.io/en/latest/overview/displaying-results.html), [Qucs-S Keyboard / Markers](https://qucs-s-help.readthedocs.io/en/latest/) |
| **ngspice** | `plot expr1 [vs scale] ... [xlog] [ylog] [xlimit] [ylimit]`; automatische Trennung/Skalierung je Ausgabebefehl | Keine modernen Maus-Cursor im Standard-X11-Plot, dafür mächtige Messsprache `.meas` / `meas` (`TRIG`/`TARG`, `CROSS`, `RISE`, `FALL`, `MIN`, `MAX`, `RMS`, `AVG`, `PP`) und `.FOUR` / `spec` | Präzise, reproduzierbare Definition von Messkriterien (`RISE=1`, `CROSS=LAST`) – ideal als Vorbild für automatische Messkarten | [Ngspice User's Manual v47+](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml), Abschnitte `11.3.10`, `11.4`, `11.6.4`, `13.5.49`, `13.5.55` |
| **EveryCircuit & iCircuit** | Überlagert oder gestapelt (*Stack mode* bzw. *Stacked*), iCircuit auch mit frei definierbaren Rechenausdrücken | EveryCircuit: Max, Min, Range, Freq, RMS + zwei Pause-Cursor ($\Delta t$); iCircuit: *Auto Duration* (~5 Perioden), Pause + Scrubbing in der Historie, **Rising/Falling-Edge-Trigger** mit einstellbarem Pegel | Sehr direkte Verknüpfung zwischen Klick auf Bauteil/Leitung und Oszilloskop-Spur | [EveryCircuit Manual](https://everycircuit.com/help) „Oscilloscope“, [iCircuit Manual](https://icircuitapp.com/usermanual) „Scope“ |

### 3.2 Empfehlung für Ohmwerks Oszilloskop-Ansicht

1. **Kanäle und Layout:**
   - **Anwählen wie im Multimeter (`werkbank.js`):** Klick auf ein Netz/Loch fügt $u(t)$ hinzu, Klick auf Bauteil/Leitung fügt $i(t)$ (oder $u_{12}(t)$) hinzu; bis zu 4–6 Kanäle gleichzeitig aktiv, einzeln stummschaltbar.
   - **Ansichtsmodus umschaltbar:** *Überlagert* (getrennte Y-Achsen links für Spannung in V, rechts für Strom in A, sobald beide Einheiten vorkommen) oder *Gestapelt* (eigene untereinander synchronisierte Teil-Plots je Kanal wie LTspice-Panes und EveryCircuit-Stack-Mode — unverzichtbar bei Logik- + Analogsignalen).
   - **Achsen mit SI-Vorsatz:** Einheitliche Formatierung wie [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 5.4 und [`si()`](../../public/bereiche/werkbank.js#L37-L42) (3 gültige Stellen, Komma, SI-Vorsatz `p, n, µ, m, –, k, M, G` nach [BIPM SI-Broschüre](https://www.bipm.org/en/publications/si-brochure) / ISO 80000-1, z. B. `500 µs`, `2,5 mV`). Achseneinteilung in `1–2–5`-Schritten (klassische Oszilloskop-Teilung „/div“ optional einblendbar).

2. **Cursor und exakte Messwerte (mathematisch korrekt bei variabler Schrittweite):**
   - **Zwei Cursor (`C1`, `C2`):** Zeigen $(t_1, y_1)$, $(t_2, y_2)$ und die Differenzen $\Delta t = t_2 - t_1$, $f_{\Delta} = 1/|\Delta t|$ und $\Delta y = y_2 - y_1$. Bedienung per Maus/Touch sowie fein per `←`/`→` (ein Messpunkt weiter) und `Shift + ←`/`→` (10er-Schritt).
   - **Statistiken über das sichtbare Zeitfenster $[t_a, t_b]$** (wie LTspice `Ctrl+Klick`):
     - Da adaptive Transient-Löser (Runge-Kutta / Trapez / BDF / Gear) **keine** äquidistanten Zeitschritte liefern, wäre ein einfacher Array-Mittelwert $\frac{1}{N}\sum y_k$ mathematisch **falsch**! Mittelwert und Effektivwert (RMS) müssen über die **Trapezregel** zeitgewichtet integriert werden:
       $$\overline{y} = \frac{1}{t_b - t_a}\sum_{k} \frac{y_k + y_{k+1}}{2}\,(t_{k+1}-t_k), \qquad Y_{\text{eff}} = \sqrt{\frac{1}{t_b - t_a}\sum_{k} \frac{y_k^2 + y_{k+1}^2}{2}\,(t_{k+1}-t_k)}$$
       (oder bei linearer Interpolation innerhalb eines Zeitschritts exakt integriert $\int_{t_k}^{t_{k+1}} (a+bt)^2\,\mathrm{d}t = \frac{\Delta t_k}{3}(y_k^2 + y_k y_{k+1} + y_{k+1}^2)$).
     - **Spitze / Spitze-Spitze:** $\max y_k$, $\min y_k$, $Y_{\text{SS}} = \max y_k - \min y_k$.
     - **Frequenz & Tastgrad:** Bestimmung aus Periodendauern zwischen gleichsinnigen Schwellendurchgängen (z. B. Mittelwert mit Hysterese-Band zur Rauschunterdrückung, wie Tektronix *XYZs of Oscilloscopes*); bei unter zwei erkannten Perioden im Fenster ehrlich `– (weniger als 2 Perioden)` anzeigen statt eine Zahl zu raten.

3. **Trigger (für periodische und Einzelereignisse):**
   - **Modi:** *Aus (Vollansicht)*, *Steigende Flanke*, *Fallende Flanke* (Vorbild iCircuit *Scope Settings* und [Tektronix *XYZs of Oscilloscopes*](https://www.tek.com/en/documents/primer/xyzs-oscilloscopes-primer)).
   - **Parameter:** Quellkanal, Triggerpegel $y_{\text{trig}}$ (als horizontale Markierungslinie ziehbar oder per Zahl eingeben), **Hysterese** (z. B. $2\,\%$ der Kanalspanne gegen Fehlauslösung durch numerisches Rauschen), **Holdoff** (Sperrzeit nach Triggerereignis gegen Mehrfachauslösung innerhalb von Pulsbündeln) und **Vortrigger-Anteil** (z. B. $20\,\%$ links vom Triggerzeitpunkt $t = 0_{\text{trig}}$).
   - Im Unterschied zu einem Echtzeit-Hardware-Oszilloskop liegen bei einer Offline-Transient-Simulation alle Zeitpunkte als Datensatz vor: Ein Trigger richtet dann das Zeitfenster gezielt auf das gewählte Triggerereignis (z. B. `RISE=1` oder überlagerte Perioden im „Persistenz-/Augen-Vergleich“) aus, statt ein nicht-periodisches Signal unleserlich durchlaufen zu lassen.

### 3.3 Zeitleiste zum Abspielen eines Transienten in der 3D-Ansicht

Die Werkbank zeigt bisher statische Gleichstrom-Ergebnisse ([`szene.js`](../../public/ohm/szene.js#L151-L159)). Bei einer Transient-Simulation entsteht eine Zeitreihe $t_0 < t_1 < \dots < t_{M-1}$ mit Netzpotentialen $\varphi_i(t_k)$ und Zweigströmen $I_j(t_k)$.

- **Zeitleiste über der Schublade / unter der Bühne:**
  - Elemente: **Start/Pause** (`Space`), **Zurück an Anfang**, **Zeit-Schieberegler** $t \in [t_0, t_{M-1}]$, **Tempo-Wahl** (z. B. echte Zeitlupe `1 ms / s`, `100 µs / s`, `10 µs / s` mit klarer Angabe der Zeitdehnung, z. B. `1000× langsamer`), sowie aktives Zeitfeld `t = 1,42 ms` (editierbar).
  - **Bidirektionale Kopplung mit dem Oszilloskop:** Der Zeit-Cursor der Zeitleiste und ein synchronisierter vertikaler Abspiel-Cursor im Oszilloskop sind eins; Ziehen im Diagramm scrubbt die 3D-Szene in Echtzeit und umgekehrt.
- **Verhalten der 3D-Ansicht während Wiedergabe und Pause:**
  - Zu jedem Zeitpunkt $t$ werden Knotenpotentiale und Zweigströme linear zwischen den beiden einschließenden Simulationsschritten $t_k \le t \le t_{k+1}$ interpoliert.
  - Potentialfarben der Netze, LED-Helligkeit (`g.userData.leuchten(I/I_max)` in [`szene.js`](../../public/ohm/szene.js#L156)) und die momentane Stromrichtung/-geschwindigkeit der bewegten Punkte folgen synchron $t$.
  - **Wichtiger Detailfall bei stehender Zeit (Pause / Scrubbing / Einzelschritt):** Steht $t$ still, frieren bewegte Punkte ein; ohne Richtungsinformation sähe man nur stehende Kugeln. Deshalb wechseln oder ergänzen bei Pause (wie auch bei `prefers-reduced-motion`) gerichtete **Tropfen/Kegel** entlang der Leitungen, damit die aktuelle Flussrichtung von $I(t)$ auch im Standbild sofort erkennbar bleibt.

---

## 4. Wechselstrom (AC-Kleinsignal): Bode-Diagramm und Grenzfrequenz

### 4.1 Aufbau des Bode-Diagramms

Die Wechselstrom-Kleinsignalanalyse linearisiert alle nichtlinearen Bauteile um ihren Gleichstrom-Arbeitspunkt und berechnet über einem Frequenz-Sweep $f \in [f_{\min}, f_{\max}]$ (typisch logarithmisch verteilt per Dekade, vgl. Ngspice `.ac dec nd fstart fstop`, [Ngspice Manual Abschnitt 11.3.1](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml)) komplexe Knotenpotentiale $\underline{U}(j\omega)$ und Zweigströme $\underline{I}(j\omega)$.

- **Zwei gekoppelte Diagramme untereinander** (wie LTspice):
  1. **Oben — Betrag in dB:**
     - Übertragungsverhältnis zur gewählten AC-Quelle:
       $$|H(j\omega)|_{\text{dB}} = 20 \cdot \log_{10}\!\left(\frac{|\underline{U}_{\text{aus}}(j\omega)|}{|\underline{U}_{\text{ein}}(j\omega)|}\right)$$
       (für Stromverstärkung analog $20 \log_{10}(|\underline{I}_{\text{aus}}|/|\underline{I}_{\text{ein}}|)$).
     - **Achtung vor dem EveryCircuit-Fallstrick:** Das [EveryCircuit-Handbuch](https://everycircuit.com/help) weist selbst darauf hin, dass dort $20 \log_{10}(V_{\text{out}})$ (dBV) statt des echten Verhältnisses gezeigt wird und der Nutzer deshalb selbst `V_in = 1 V` einstellen muss. Ohmwerk darf hier nicht stillschweigend dBV als Übertragungsmaß ausgeben: Entweder rechnet die Anzeige direkt auf die Referenzquelle (`dB (U_out / U_in)`), oder eine Umschaltung kennzeichnet sauber **`dB` (Verstärkung)** gegen **`dBV` (Pegel bezogen auf 1 V)** bzw. **`V` (linear)**.
     - Numerische Absicherung bei $|H| = 0$: Nullwerte mit Untergrenze abfangen (z. B. `−200 dB` / Lücke) und als „nicht darstellbar ($0$ auf Log-Skala)“ markieren, statt `−Infinity` oder NaN ins Diagramm zu geben.
  2. **Unten — Phase in Grad ($^\circ$):**
     - Hauptwert $\varphi = \operatorname{atan2}(\operatorname{Im},\operatorname{Re}) \cdot \frac{180^\circ}{\pi} \in (-180^\circ, +180^\circ]$ oder **entfaltet (Phase Unwrapping)** ohne künstliche $360^\circ$-Sägezahnsprünge (wie `ph()` vs. `unwrap()` in [Qucs-S](https://qucs-s-help.readthedocs.io/en/latest/overview/equations-and-parameters/equations-params-ngspice.html) und Ngspice). Beide Darstellungen („gewickelt ±180°“ vs. „entfaltet“) sollten mit einem Klick umschaltbar sein.
  3. **Gemeinsame X-Achse — Frequenz logarithmisch:**
     - Logarithmische Teilung zur Basis 10 (`1 Hz`, `10 Hz`, `100 Hz`, `1 kHz`, `10 kHz`, `100 kHz`, `1 MHz`) mit 9 Zwischenlinien je Dekade (2..9). Cursor und Zoom beider Teilgraphen sind streng gekoppelt (`uPlot.sync`).

### 4.2 Grenzfrequenz, Bandbreite und Phasenreserve markieren

- **Definition der Grenzfrequenz (−3-dB-Punkt):** Nach gängiger Lehrbuch- und Applikationsliteratur (z. B. [Analog Devices: How to Generate a Bode Plot with LTspice](https://www.analog.com/en/resources/technical-articles/how-to-generate-a-bode-plot-with-ltspice.html)) liegt die Grenzfrequenz $f_c$ (Halbwertspunkt der Leistung, $P_{\text{aus}}/P_{\max} = \frac{1}{2}$) dort, wo der Amplitudengang gegenüber dem Durchlassbereich-Maximum um
  $$\Delta L = 10 \cdot \log_{10}(0{,}5) \approx -3{,}0103\text{ dB} \quad \left(\text{entspricht } \frac{1}{\sqrt{2}} \approx 0{,}7071\text{ der Spannung}\right)$$
  abfällt. Bei einem einfachen RC-Tiefpass/Hochpass 1. Ordnung beträgt die Phase bei $f_c$ genau $\mp 45^\circ$.
- **Markierung im Diagramm:**
  - Automatische Suche aller Schnittpunkte mit $(L_{\text{Durchlass}} - 3{,}0103\text{ dB})$ mittels linearer (bzw. log-frequenz-linearer) Interpolation zwischen zwei Stützstellen:
    - Bei einem Schnittpunkt (Tiefpass/Hochpass): senkrechte gestrichelte Markierungslinie durch Betrag und Phase mit beschriftetem Fähnchen: `f_c = 1,59 kHz · −3,01 dB · −45,0°`.
    - Bei zwei Schnittpunkten (Bandpass/Bandsperre): Markierung von $f_{c,1}$, $f_{c,2}$ und Angabe der Bandbreite $B = f_{c,2} - f_{c,1}$ sowie der Mitten-/Resonanzfrequenz.
    - Zusätzlich optional: **0-dB-Durchtrittsfrequenz ($f_T$)** und Phasenreserve ($\varphi_R = 180^\circ + \varphi(f_T)$) markieren, falls $|H(j\omega)|$ die $0\text{ dB}$-Linie von oben nach unten schneidet.
- **Kopplung zur 3D-Bühne im AC-Modus:** Da hochfrequente AC-Signale (kHz bis MHz) in Echtzeit nicht sichtbar schwingen können, wählt der Frequenz-Cursor eine Frequenz $f_k$; in 3D werden für $f_k$ Betrag $|\underline{U}|$ und Phase $\varphi$ (wie in EveryCircuits AC-Modus als Kreis-/Zeiger-Anzeige bzw. Spitzenwert-Färbung und Phasenwinkel-Marke) am Netz und Bauteil gezeigt.

---

## 5. Grenzen und Warnungen sichtbar machen

Ohmwerk folgt dem Grundsatz *„Nichts erfinden. Nicht tricksen.“* ([`docs/STANDARDS.md`](../STANDARDS.md), [`kern/VERTRAG.md`](../../kern/VERTRAG.md) Abschnitt 1). Die Visualisierung muss Fehler, Modellgrenzen und unsichere Eingangsdaten sofort und unmissverständlich sichtbar machen.

| Kategorie | Ursache / Datenquelle | Darstellung in 3D, Diagramm und Inspektor | Vorbilder & Beleg |
|---|---|---|---|
| **Überlast (P, I, U)** | `ergebnis.auslastung[]` (`P_max`, `I_max`, `I_C_max`, `I_D_max`, `U_max`, `U_R_max`, `I_nenn`) und `pruefungen[]` in [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 5.1; bei Transient/SOA zusätzlich Ngspice § 11.5 (`Bv_max`, `Fv_max`, `Id_max`, `Pd_max`, `Te_max` mit Temperatur-Derating) | **Stufe Warnung (z. B. 80–100 %):** `--orange` + Dreieck-Symbol (`triangle-alert`) + Balken. **Stufe Fehler (> 100 % oder Verpolung wie Elko):** `--red` + Kreuz-Symbol (`circle-x`) + gestrichelter Warnring am 3D-Teil + direktes Verhältnis (`21,2 mA / 20 mA = 106 %`). Bei Zeitverläufen/Transient: Überlast-Zeitfenster im Oszilloskop als rot schraffierter Bereich über der Grenzlinie markieren. Kein Comic-Explosionsbild ohne Zahlen (wie Tinkercad-Symbol allein). | [`werkbank.js`](../../public/bereiche/werkbank.js#L334), [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 5.1, [Ngspice Manual § 11.5](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml) |
| **Nicht-Konvergenz / singuläre Matrix** | Topologiefehler (Kurzschluss, ideale Quellen im Ring, fehlender Bezug) oder Newton-/Zeitschritt-Abbruch (`Zustände der Halbleiter finden keinen Ruhepunkt`, `Singular matrix!`, `Convergence failed!`, `Time step too small`) | **Keine Scheinergebnisse stehen lassen:** Alte Kurven/3D-Animationen sofort ausblenden (vgl. [`docs/entwuerfe/1660-glas/LIESMICH.md`](../entwuerfe/1660-glas/LIESMICH.md): „Kurve weg, Zeile in Rot mit Warnzeichen und dem Grund“). Betroffene Netze/Bauteile in 3D rot hervorheben. Interne Solver-Stützen (`gmin = 1 pS` aus [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 4.3, `Gmin stepping` oder `Source stepping`) im Rechenprotokoll offen nennen, wenn sie gegriffen haben. | [`CirSim.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/CirSim.java) (`stop(...)`), [Ngspice Manual § 1.4.3](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml) |
| **Modellannahmen** | Jedes Rechenmodell vereinfacht: Gleichstrom stationär vs. Transient, stückweise lineare Halbleiter vs. Shockley (`25 °C` bzw. $U_T = 25{,}69\text{ mV}$), Kleinsignal-Linearisierung bei AC, Vorgabe AWG 24 (`0,205 mm²`), fehlende Temperatureffekte | Dauerhaft einsehbarer kompakter Hinweis „Modell & Gültigkeit“ direkt neben Rechenweg und Diagrammen (z. B. *„AC-Kleinsignal: linearisiert um Arbeitspunkt (große Amplituden nicht abgebildet)“* oder *„LED stückweise linear, $U_F = 2\text{ V}$“*). Bei AC-Quellen großer Amplitude explizite Warnung einblenden, dass Sättigung/Verzerrung nur im Transienten sichtbar wird. | [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 1, § 3.2, § 3.3, § 5.2.1; [Ngspice Manual § 11.3.1](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml) |
| **Werte ohne Datenblatt (`quelle`)** | `grundlage[]` in [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 5.1 für `katalog`, `annahme`, `unbekannt`, Vorgaben (AWG 24) und `offen` (`wert: null`) | Werte aus `katalog`, `annahme` oder `unbekannt` tragen ihr Quellen-Schild (`ow-q` in [`werkbank.js`](../../public/bereiche/werkbank.js#L340)) und lösen am Diagramm ein sichtbares Abzeichen aus: *„Rechnung nutzt Katalog-/Annahmewerte (kein Datenblatt des verbauten Teils)“*. Bauteile mit `wert: null` (`offen`) werden in 3D entsättigt/gestrichelt mit `?` markiert und nicht gerechnet (`nicht_gerechnet`). | [`werkbank.js`](../../public/bereiche/werkbank.js#L319-L323), [`kern/VERTRAG.md`](../../kern/VERTRAG.md) § 3.1 und § 5.1 |

---

## 6. Bibliotheken für Diagramme im Browser ohne Build-Schritt

Alle Dateigrößen wurden am 16.12.2026 direkt über `cdn.jsdelivr.net` (unkomprimierte Dateigröße in UTF-8-Bytes) und Lizenzen über `registry.npmjs.org` gemessen/geprüft; Benchmark-Werte für 166 650 Punkte stammen aus dem veröffentlichten, reproduzierbaren [`bench/results.json`](https://github.com/leeoniya/uPlot/blob/master/bench/results.json) des uPlot-Projekts (Chrome 113, AMD Ryzen 7 PRO 5850U; **eigene Browser-Laufzeiten in macOS WebKit sind nicht gemessen**). Zudem wurden alle gebündelten Dateien in Node gegen die zwei Skriptregeln von [`werkzeuge/check.mjs`](../../werkzeuge/check.mjs) (`node --check --input-type=module` und [`systemVerstoss()`](../../werkzeuge/check-regeln.mjs#L11-L16)) getestet.

| Bibliothek & Version | Lizenz (npm) | Gemessene Größe (ohne Gzip/Brotli) | Leistung bei 100 000–166 650 Punkten | Log-Achse & Bedienung | `check.mjs` (Syntax / System) | Eignung für Ohmwerk |
|---|---|---|---|---|---|---|
| **[uPlot](https://github.com/leeoniya/uPlot)** v1.6.32 | **MIT** | `uPlot.iife.min.js`: **51,1 KB** (51 081 B) + `uPlot.min.css`: **1,9 KB** (1 857 B) · `uPlot.esm.min.js`: **58,2 KB** (58 220 B) | **25–34 ms** Kaltstart bei 166 650 Pkt., danach ~100 000 Pkt./ms; 20,8 MB Heap-Peak; bei 60-Hz-Stream (3 600 Pkt.) 10 % CPU / 12,3 MB ([uPlot README](https://github.com/leeoniya/uPlot#performance)) | Canvas 2D; native Log-Skalen (`distr: 3`) und `asinh`; Drag-to-Zoom, Cursor-Sync (`uPlot.sync`); Mausrad-Zoom/Pan über kleinen Hook leicht ergänzbar | Beide Builds: `node --check` ✓, `systemVerstoss` ✓ | **Testsieger & klare Empfehlung** |
| **[Chart.js](https://www.chartjs.org/)** v4.6.3 | **MIT** | `chart.umd.min.js`: **222,3 KB** (222 343 B) | **38 ms** (90 ms JS) bei 166 650 Pkt. im Benchmark, **nur** mit `parsing: false` + LTTB-Decimation ([Chart.js Docs](https://www.chartjs.org/docs/latest/configuration/decimation.html)); bei 60-Hz-Stream 40 % CPU / 77 MB | Canvas 2D; Decimation verlangt zwingend `x`-Skala `'linear'` oder `'time'` (**funktioniert nicht mit `logarithmic` auf der X-Achse**!); Zoom/Pan braucht Zusatz-Plugins (`chartjs-plugin-zoom` + `hammerjs`) | `node --check` ✓, `systemVerstoss` ✓ | Ungeeignet: X-Log-Decimation-Konflikt, höherer Speicher, Plugin-Ballast |
| **[dygraphs](https://dygraphs.com/)** v2.2.2 | **MIT** | `dygraph.min.js`: **130,2 KB** (130 226 B) + `dygraph.min.css`: **1,3 KB** (1 255 B) | **90 ms** (163 ms JS) und **88,3 MB** Heap bei 166 650 Pkt. im Benchmark; schafft bis zu Millionen Punkte laut [dygraphs.com](https://dygraphs.com/) | Canvas 2D; eingebautes Drag-Zoom, Shift-Pan, Range-Selector; `logscale` bricht bei Werten $\le 0$ ([dygraphs Options](https://dygraphs.com/options.html#logscale)); schwächere Mehrachsen-Synchronisation | `node --check` ✓, `systemVerstoss` ✓ | Zweite Wahl; deutlich höherer Speicher und trägere Mausbewegung |
| **[Apache ECharts](https://echarts.apache.org/)** v6.1.0 | **Apache-2.0** | `echarts.simple.min.js`: **500,3 KB** (500 315 B) · `echarts.min.js`: **1 121,9 KB** (1 121 883 B) | **55 ms** (148 ms JS) bei 166 650 Pkt. (v5.4.1 im Benchmark), LTTB über `sampling: 'lttb'`; `mousemove` im Benchmark 1 943 ms vs. uPlot 218 ms; 60-Hz-Stream 70 % CPU / 85 MB | Canvas/SVG; `dataZoom`, Log-Achse und `connect()` für mehrere Charts eingebaut; `echarts.simple.min.js` ohne alle Spezial-Charts immer noch ~500 KB | `node --check` ✓, `systemVerstoss` ✓ | Zu groß und bei schneller Cursor-/Live-Bewegung deutlich zäher |
| **[Plotly.js](https://plotly.com/javascript/)** v4.3.1 | **MIT** | `plotly-basic.min.js`: **1 193,8 KB** (1 193 750 B) · `plotly.min.js`: **4 821,3 KB** (4 821 291 B) | SVG bei 166 650 Pkt. träge (**310 ms** done / **655 ms** JS, **104 MB** Heap); `scattergl` nutzt WebGL für 100k+ Punkte, zeigt aber bekannte Hover-Verzögerungen ([plotly.js Issues](https://github.com/plotly/plotly.js)) | SVG + WebGL; fertiges Toolbar-Menü (Zoom, Pan, Box, PNG); **kritisch:** jeder `scattergl`-Plot verbraucht einen WebGL-Kontext neben WebKit/`Werkbank3D` (Browser-Limit z. B. Chromium Bug [771792](https://bugs.chromium.org/p/chromium/issues/detail?id=771792)) | `node --check` ✓, `systemVerstoss` ✓ | Ausgeschlossen: 1,2–4,8 MB Paketgröße und WebGL-Kontextkonflikt |
| **[webgl-plot](https://github.com/danchitnis/webgl-plot)** v1.1.2 | **MIT** | `webglplot.esm.min.js`: **9,1 KB** (9 116 B) · `webglplot.umd.min.js`: **81,3 KB** (81 340 B) | Für 100k+ Punkte bei Display-Bildrate via nativem WebGL ausgelegt (`OffscreenCanvas`-fähig); dicke Linien laut README ~6× langsamer als dünne | Nur nackte WebGL-Linien: **keine** Achsen, Ticks, Log-Skala, Legende, Tooltip oder Zoom-UI; belegt ebenfalls einen WebGL-Kontext | `node --check` ✓, `systemVerstoss` ✓ | Nur Spezialfall für extrem hochfrequentes Roh-Streaming; für Ohmwerk zu wenig UI |

**Ergänzende Eigenmessung (Vorausdünnung in reinem JS):** Bei Datensätzen weit über 100 000 Punkten (z. B. lange Transienten) dauert eine Pixel-Min-Max-Reduktion (erhält jede schmale Spitze, anders als einfaches Auslassen) über 100 000 `Float64`-Punkte in 1 000 Spalten in Node v26.13.1 auf diesem Mac gemessen **0,430 ms**. Auch **LTTB** ([Steinarsson 2013, Univ. of Iceland](https://skemman.is/handle/1946/15343), Referenzcode [`flot-downsample`](https://github.com/sveinn-steinarsson/flot-downsample)) arbeitet in $O(N)$ im einstelligen Millisekundenbereich. Für das Oszilloskop (Spikes/Überschwinger dürfen nie verschwinden!) ist die **Min-Max-Einhüllende je Pixelspalte** mathematisch noch treuer als LTTB.

### Darf eine solche Datei in `public/` liegen?

Geprüft direkt an [`werkzeuge/web.mjs`](../../werkzeuge/web.mjs), [`werkzeuge/check.mjs`](../../werkzeuge/check.mjs), [`werkzeuge/check-regeln.mjs`](../../werkzeuge/check-regeln.mjs), [`werkzeuge/mac-paket.mjs`](../../werkzeuge/mac-paket.mjs), [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) und [`AGENTS.md`](../../AGENTS.md):

1. **Technisch und sicherheitsseitig: Ja.** [`web.mjs`](../../werkzeuge/web.mjs#L86) wendet die `Content-Security-Policy: sandbox` ausdrücklich *nicht* auf `OEFFENTLICH` (`public/`) an und liefert `.js` und `.css` direkt unter `/app/…` aus. Da die Mac-App offline arbeitet, ist eine lokale Datei ohne CDN sogar **zwingend**.
2. **Pflichtprüfung (`npm run check`): Bestanden.** [`check.mjs`](../../werkzeuge/check.mjs#L67-L100) prüft `public/*.js` (und `public/bereiche/*.js`) mit `node --check` (dank `"type": "module"` in [`package.json`](../../package.json) als ESM) und [`systemVerstoss()`](../../werkzeuge/check-regeln.mjs#L11-L16). Beide geprüften `uPlot`-Dateien (`uPlot.esm.min.js` und `uPlot.iife.min.js`) passieren beide Prüfungen fehlerfrei.
3. **App-Paketierung: Automatisch enthalten.** [`mac-paket.mjs`](../../werkzeuge/mac-paket.mjs#L68) übernimmt über `quelleAusGit()` alle in Git committeten Dateien aus `public/` sauber ins Paket.
4. **Projekt- und Lizenzregeln beachten:**
   - **Freigabe zuerst:** Laut den Regeln des Projekts ([`AGENTS.md`](../../AGENTS.md)) braucht jede neue Fremdbibliothek vor dem Einbau Name, Nutzen, Lizenz, Größe und eine ausdrückliche Freigabe.
   - **Lizenzdokumentation:** Ohmwerk steht unter **Apache-2.0**; `uPlot` unter **MIT** ist kompatibel, erfordert aber einen Eintrag mit Copyright-Hinweis und Lizenzangabe in [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) (wie bei `three.js` und `Lucide`).
   - **Vorlage-Dateien unberührt lassen:** Die fünf byte-gleichen Vorlage-Stylesheets (`engine.css`, `design-apple.css`, `assets.css`, `websites.css`, `agenten.css` in [`public/index.html`](../../public/index.html#L11-L15)) dürfen nicht geändert werden. `uPlot.min.css` kommt als eigene Datei vor `design-glas.css` (oder wird in `ohmwerk.css` / dynamisch geladen), und `uPlot.esm.min.js` liegt als einzelne Datei z. B. unter `public/dritt/uPlot.esm.min.js` oder `public/uPlot.esm.min.js` (per relativem ES-Import ohne `importmap`-Änderung ladbar).

---

## 7. Leistung in `three.js` (r180)

Ohmwerk nutzt **three.js r180** ([`three/build/three.core.js`](../../three/build/three.core.js), [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)). Im Unterschied zu vielen 3D-Apps rendert [`Werkbank3D`](../../public/ohm/szene.js#L3) derzeit *„nur bei einer Änderung, nie im Leerlauf“*. Eine Stromfluss-Animation darf diesen Vorteil im Ruhezustand nicht opfern.

### 7.1 `InstancedMesh` für viele bewegte Punkte

- **Ein Draw Call für alle Strompunkte:** Laut r180-Dokumentation ([`InstancedMesh.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/objects/InstancedMesh.html)) rendert `THREE.InstancedMesh` alle Instanzen gleicher Geometrie (z. B. niedrige `SphereGeometry(r, 10, 8)` bzw. `ConeGeometry` für Richtungspfeile) mit einem einzigen WebGL-Draw-Call. [`szene.js`](../../public/ohm/szene.js#L199) nutzt dieses Prinzip bereits für Lochmarken (`markiere()`), und `abbauen()` (`szene.js:71`) gibt `InstancedMesh` bereits mit `o.dispose()` frei.
- **Dynamische Puffer-Nutzung (`DynamicDrawUsage`):** Für bewegte Punkte muss `mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)` (siehe [`BufferAttributeUsage.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/constants/BufferAttributeUsage.html) und [`three.core.js`](../../three/build/three.core.js#L17885)) gesetzt werden; bei zeitveränderlichen Farben (Transient) zusätzlich `instanceColor?.setUsage(THREE.DynamicDrawUsage)`. Nach jedem Frame-Update: `mesh.instanceMatrix.needsUpdate = true` (und ggf. `mesh.instanceColor.needsUpdate = true`).
- **Fester Puffer und `mesh.count`:** Statt bei jeder Schaltungsänderung oder Zeitänderung neue `InstancedMesh`-Objekte zu bauen, wird ein Puffer mit maximaler Kapazität $N_{\max}$ (z. B. 2 048 Punkte; wird er überschritten, einmalig mit doppelter Größe neu anlegen) vorallokiert und die sichtbare Menge über `mesh.count` (`0 <= count <= N_max`) gesteuert.
- **Frustum-Culling-Falle:** Standardmäßig liegt die Bounding-Sphere eines `InstancedMesh` um `(0,0,0)` der Basisgeometrie. Wandern die Punkte über das Steckbrett, schwenkt die Kamera ggf. die Basis-Sphäre aus dem Sichtfeld und lässt alle Punkte verschwinden. Lösung: entweder `mesh.frustumCulled = false` oder nach Aufbauwechsel einmalig `mesh.computeBoundingSphere()` aufrufen.
- **Kein Schattenwurf, kein Tone-Mapping:** Strompunkte bekommen `castShadow = false`, `receiveShadow = false` und `MeshBasicMaterial({ toneMapped: false })`.

### 7.2 Pfade entlang Kurven (bogenlängentreu ohne Ruckeln)

- **`getPoint(t)` vs. `getPointAt(u)`:** In three.js ([`Curve.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/extras/core/Curve.html)) liefert `getPoint(t)` Punkte nach Kurvenparameter $t$, nicht nach Wegstrecke — in engen Bögen stauen sich die Punkte, auf langen Geraden rasen sie. Nur `getPointAt(u)` nutzt die vorberechnete Bogenlängentabelle (`arcLengthDivisions`, Vorgabe `200`). Bei zusammengesetzten Kurven (`CurvePath`, [`CurvePath.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/extras/core/CurvePath.html)) muss nach jeder Punktänderung `updateArcLengths()` gerufen werden.
- **Bessere Eigenlösung für Ohmwerk:** [`linieAusPlan()`](../../public/ohm/leitung.js#L63-L109) und [`biegungWelt()`](../../public/ohm/beine.js) liefern bereits Polylinien `P[0..k]` mit geraden Abschnitten und 8-fach unterteilten Bögen. Eine einmalig beim Aufbau berechnete kumulierte Längen-Tabelle `S[i] = S[i-1] + |P[i] - P[i-1]|` (Gesamtlänge $L = S[k]$) erlaubt per binärer Suche über $s = (u \bmod L)$ das exakte, längentreue Abfragen von Position und Tangente in wenigen Mikrosekunden ohne `CurvePath`-Speicherobjekte.

### 7.3 Bildrate und wann man die Animation drosselt oder stoppt

1. **Tab / Fenster unsichtbar (`document.hidden`):** Zwar pausiert `requestAnimationFrame` in modernen Browsern bei verdeckten Tabs ([MDN `requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame), [MDN Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API)), doch ein expliziter Stopp auf `visibilitychange` (wie bereits in [`werkbank.js`](../../public/bereiche/werkbank.js#L938)) verhindert unnötige Timer und schützt WebKit vor Kontextverlust (`webglcontextlost`, [`szene.js`](../../public/ohm/szene.js#L42)).
2. **Delta-Zeit klammern (`dt = Math.min(rawDt, 0.05)`):** Nach einem Pause- oder Tab-Wechsel verhindert die Begrenzung auf z. B. $50\text{ ms}$, dass Phasen-Akkumulatoren springen.
3. **Schattenkarte und DOM-Marken vom Animationstakt entkoppeln:**
   - [`this.schatten()`](../../public/ohm/szene.js#L285-L291) arbeitet mit einer `4096 × 4096`-`PCFSoftShadowMap`; sie darf nur bei Geometrie-/Kameraänderungen neu eingerichtet werden. Noch wichtiger: In ruhiger Animation kann `renderer.shadowMap.autoUpdate = false` (mit `needsUpdate = true` nur bei Szenenänderung) gesetzt werden, weil sich nur die unbeschatteten Strompunkte bewegen!
   - [`marken()`](../../public/bereiche/werkbank.js#L663-L691) liest pro DOM-Schild `getBoundingClientRect()` und löst damit Layout-Reflow aus. Es darf **nie** im `rAF`-Takt der Strompunkte laufen, sondern weiter nur bei Kamerabewegung (`beiBlick`) oder Datenänderung.
4. **Wann gedrosselt / gestoppt wird:**
   - **Sofort aus (On-Demand wie heute):** wenn alle Ströme `0` sind, der Nutzer pausiert hat, kein animierter Modus aktiv ist oder `prefers-reduced-motion: reduce` gilt.
   - **Drosseln (z. B. 30 Hz oder halbierte Punktdichte):** wenn ein Frame im Mittel länger als $25\text{–}33\text{ ms}$ braucht (unter 30–40 FPS) oder bei Energiesparbetrieb (Batteriebetrieb / viele Punkte > 2 000 Instanzen).
   - **Pixelverhältnis begrenzt halten:** [`szene.js`](../../public/ohm/szene.js#L64) begrenzt bereits korrekt auf `Math.min(window.devicePixelRatio || 1, 2)`.

---

## 8. Barrierefreiheit

Alle Empfehlungen stützen sich auf die **Web Content Accessibility Guidelines (WCAG) 2.2** ([w3.org/TR/WCAG22](https://www.w3.org/TR/WCAG22/)) und die **WAI-ARIA Authoring Practices (APG)** ([w3.org/WAI/ARIA/apg](https://www.w3.org/WAI/ARIA/apg/patterns/slider/)).

### 8.1 Farbe nie allein ([WCAG 2.2 SC 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html), Level A; [SC 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html), Level AA)

- **3D-Potentiale:** Jede Farbcodierung wird ergänzt durch Vorzeichen (`+`/`−`), Zahlenlabel (`+5,00 V`) auf Ankern/Tooltip und ein eigenes Schraffur-/Symbol-Muster (`?`) für unbestimmte Netze. `0 V` erhält auf dem weißen Steckbrett eine dunkle Umrandung (`kontrast ≥ 3:1` gegen adjacent surfaces nach SC 1.4.11).
- **Oszilloskop und Bode-Diagramm:** Kurven unterscheiden sich nicht nur durch Farbe (empfohlen wird eine CVD-sichere Farbpalette wie die 8-Farben-Palette nach [Wong 2011, DOI 10.1038/nmeth.1618](https://doi.org/10.1038/nmeth.1618) mit Prüfung auf $\ge 3:1$ Kontrast gegen Glasfläche `--f1` in Hell und Dunkel), sondern zusätzlich durch **Linienstil** (durchgezogen, gestrichelt, gepunktet, Strich-Punkt, wie [Qucs-S](https://qucs-s-help.readthedocs.io/en/latest/overview/displaying-results.html)) und **direkte Kanal-Endbeschriftung** (`U(R1)`, `I(D1)`).
- **Warnungen und Fehler:** Wie in [`AGENTS.md`](../../AGENTS.md) und [`1660-glas/LIESMICH.md`](../entwuerfe/1660-glas/LIESMICH.md) bereits festgelegt, erscheinen `--red` und `--orange` immer zusammen mit Symbol (`circle-x`, `triangle-alert`) und Klartext.

### 8.2 Tastaturbedienung ([WCAG 2.2 SC 2.1.1](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html), Level A)

- **Zeitleiste & Zeitschieberegler:** Realisierung als natives `<input type="range">` bzw. Element mit `role="slider"`, `aria-valuemin`, `aria-valuemax`, `aria-valuenow` und menschenlesbarem `aria-valuetext` samt Einheit (z. B. `1,42 Millisekunden`, siehe [ARIA APG Slider Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/slider/)). Tastenbelegung: `Leertaste` = Wiedergabe/Pause, `←`/`→` = ein Simulationsschritt (bzw. fein), `PageUp`/`PageDown` oder `Shift + ←`/`→` = 10 % Sprung, `Home`/`End` = Anfang/Ende.
- **Oszilloskop- & Bode-Cursor:** Fokussierbare Cursor-Umschalter (`C1` / `C2`), Schrittsteuerung per `←`/`→` entlang der Datenpunkte (Vorbild LTspice & Qucs-S), `Escape` verlässt den Cursor-Modus (konsistent mit [`docs/BEDIENUNG.md`](../BEDIENUNG.md)).
- **Screenreader-Zugänglichkeit bei Canvas:** Da ein `<canvas>` (uPlot und three.js) keinen DOM-Text trägt, stehen alle Cursor-Werte, Fenster-Statistiken (RMS, Spitze-Spitze, Frequenz, Grenzfrequenz) und Warnungen zusätzlich in semantischem HTML (`<table>` / `<dl>` mit `aria-live="polite"` bei gebremster Aktualisierung), und jeder Fokus-Zustand zeigt die klare Akzent-Kontur (`outline: 2px solid var(--akz)` wie in [`design-glas.css`](../../public/design-glas.css#L234)).

### 8.3 Reduzierte Bewegung ([WCAG 2.2 SC 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html), Level AAA; Technik [C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39))

- [`public/design-glas.css`](../../public/design-glas.css#L211) beachtet bereits `@media (prefers-reduced-motion: reduce)` für CSS-Übergänge.
- Für die 3D-Bühne und Simulationsergebnisse gilt über `window.matchMedia('(prefers-reduced-motion: reduce)')` (inklusive `change`-Listener):
  1. **Keine unaufgeforderte Dauerbewegung:** Bewegte Strompunkte werden automatisch abgeschaltet und durch **statische Richtungspfeile** (Kegel-/Pfeil-Instanzen entlang der Leitung mit variabler Größe oder Anzahl sowie Ziffern-Badge) ersetzt.
  2. **Keine Kamerafahrten & kein Blinken:** `fahre()` in [`szene.js`](../../public/ohm/szene.js#L269-L283) springt bei gesetztem `prefers-reduced-motion` direkt ans Ziel (`ms = 0`), Überlast-Markierungen nutzen statische gestrichelte Ringe und Symbole statt Pulsierens.
  3. **Manueller Einzelschritt bleibt voll nutzbar:** Auf der Transient-Zeitleiste schrittweise per Schieberegler oder Pfeiltaste vorzugehen bleibt jederzeit möglich (der Nutzer bestimmt die Änderung selbst, kein automatischer Loop).

---

## 9. Verzeichnis der Quellen

- **Ohmwerk-Codebase (geprüfter Stand):**
  - [`AGENTS.md`](../../AGENTS.md), [`docs/STANDARDS.md`](../STANDARDS.md), [`docs/BEDIENUNG.md`](../BEDIENUNG.md), [`docs/MODELLE.md`](../MODELLE.md), [`docs/SCHALTPLAN-NORMEN.md`](../SCHALTPLAN-NORMEN.md), [`docs/entwuerfe/1660-glas/LIESMICH.md`](../entwuerfe/1660-glas/LIESMICH.md)
  - [`kern/VERTRAG.md`](../../kern/VERTRAG.md), [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)
  - [`public/bereiche/werkbank.js`](../../public/bereiche/werkbank.js), [`public/ohm/szene.js`](../../public/ohm/szene.js), [`public/ohm/teile3d.js`](../../public/ohm/teile3d.js), [`public/ohm/leitung.js`](../../public/ohm/leitung.js), [`public/ohm/raster.js`](../../public/ohm/raster.js), [`public/ohm/beine.js`](../../public/ohm/beine.js), [`public/ohm/modelle3d.js`](../../public/ohm/modelle3d.js), [`public/ohm/steckbrett3d.js`](../../public/ohm/steckbrett3d.js), [`public/ohm/farben.js`](../../public/ohm/farben.js), [`public/design-glas.css`](../../public/design-glas.css)
  - [`werkzeuge/check.mjs`](../../werkzeuge/check.mjs), [`werkzeuge/check-regeln.mjs`](../../werkzeuge/check-regeln.mjs), [`werkzeuge/web.mjs`](../../werkzeuge/web.mjs), [`werkzeuge/mac-paket.mjs`](../../werkzeuge/mac-paket.mjs)
- **Schaltungssimulatoren:**
  - Falstad CircuitJS1: [`CircuitElm.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/CircuitElm.java), [`CirSim.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/CirSim.java), [`Scope.java`](https://github.com/sharpie7/circuitjs1/blob/master/src/com/lushprojects/circuitjs1/client/Scope.java)
  - EveryCircuit: [EveryCircuit User Manual (`everycircuit.com/help`)](https://everycircuit.com/help)
  - iCircuit: [iCircuit User Manual (`icircuitapp.com/usermanual`)](https://icircuitapp.com/usermanual)
  - Tinkercad Circuits: [Autodesk Tinkercad Circuits (`tinkercad.com/learn/circuits`)](https://www.tinkercad.com/learn/circuits)
  - LTspice: [LTwiki – Attached Cursors](https://ltwiki.org/index.php?title=Attached_Cursors), [Analog Devices – Computing the Average or RMS Value of a Trace](https://www.analog.com/en/resources/technical-articles/ltspice-computing-the-average-or-rms-value-of-a-trace.html), [Analog Devices – How to Generate a Bode Plot with LTspice](https://www.analog.com/en/resources/technical-articles/how-to-generate-a-bode-plot-with-ltspice.html)
  - Qucs-S: [Qucs-S Documentation (`qucs-s-help.readthedocs.io`)](https://qucs-s-help.readthedocs.io/en/latest/overview/displaying-results.html)
  - Ngspice: [Ngspice User's Manual v47+ (`ngspice.sourceforge.io`)](https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml)
- **Farbskalen, Wahrnehmung & Normen:**
  - Crameri, F., Shephard, G. E., & Heron, P. J. (2020): *The misuse of colour in science communication*, *Nature Communications* 11, 5444, DOI [10.1038/s41467-020-19160-7](https://doi.org/10.1038/s41467-020-19160-7); *Scientific Colour Maps*, Zenodo DOI [10.5281/zenodo.1243862](https://doi.org/10.5281/zenodo.1243862); Datentabellen [`vik.txt`](https://github.com/callumrollo/cmcrameri/blob/master/cmcrameri/cmaps/vik.txt) / [`berlin.txt`](https://github.com/callumrollo/cmcrameri/blob/master/cmcrameri/cmaps/berlin.txt)
  - Tol, P. (2022): *Colour Schemes and Templates*, SRON ([`sronpersonalpages.nl/~pault`](https://sronpersonalpages.nl/~pault/))
  - Moreland, K. (2009): *Diverging Color Maps for Scientific Visualization*, *ISVC 2009*, DOI [10.1007/978-3-642-10520-3_9](https://doi.org/10.1007/978-3-642-10520-3_9); Datentabelle [`CoolWarmFloat33.csv`](https://www.kennethmoreland.com/color-maps/CoolWarmFloat33.csv)
  - Harrower, M., & Brewer, C. A. (2003): *ColorBrewer.org: An Online Tool for Selecting Colour Schemes for Maps*, *The Cartographic Journal* 40(1), 27–37, DOI [10.1179/000870403235002042](https://doi.org/10.1179/000870403235002042); [`colorbrewer.js`](https://colorbrewer2.org/export/colorbrewer.js)
  - Wong, B. (2011): *Points of view: Color blindness*, *Nature Methods* 8, 441, DOI [10.1038/nmeth.1618](https://doi.org/10.1038/nmeth.1618)
  - Machado, G. M., Oliveira, M. M., & Fernandes, L. A. F. (2009): *A Physiologically-based Model for Simulation of Color Vision Deficiency*, *IEEE TVCG* 15(6), DOI [10.1109/TVCG.2009.113](https://doi.org/10.1109/TVCG.2009.113)
  - Stevens, S. S. (1957): *On the psychophysical law*, *Psychological Review* 64(3), 153–181, DOI [10.1037/h0046162](https://doi.org/10.1037/h0046162)
  - BIPM SI-Broschüre ([bipm.org](https://www.bipm.org/en/publications/si-brochure)), NIST SI Prefixes ([nist.gov](https://physics.nist.gov/cuu/Units/prefixes.html)), IEC 60375:2018 ([webstore.iec.ch](https://webstore.iec.ch)), Tektronix *XYZs of Oscilloscopes* ([tek.com](https://www.tek.com/en/documents/primer/xyzs-oscilloscopes-primer))
- **Charting-Bibliotheken, Downsampling, Three.js & Barrierefreiheit:**
  - uPlot ([github.com/leeoniya/uPlot](https://github.com/leeoniya/uPlot), [`bench/results.json`](https://github.com/leeoniya/uPlot/blob/master/bench/results.json)), Chart.js ([chartjs.org](https://www.chartjs.org/docs/latest/configuration/decimation.html)), dygraphs ([dygraphs.com](https://dygraphs.com/)), Apache ECharts ([echarts.apache.org](https://echarts.apache.org/)), Plotly.js ([github.com/plotly/plotly.js](https://github.com/plotly/plotly.js)), webgl-plot ([github.com/danchitnis/webgl-plot](https://github.com/danchitnis/webgl-plot))
  - Steinarsson, S. (2013): *Downsampling Time Series for Visual Representation* (M.Sc. Thesis, University of Iceland, [skemman.is/handle/1946/15343](https://skemman.is/handle/1946/15343); Referenzcode [`flot-downsample`](https://github.com/sveinn-steinarsson/flot-downsample))
  - Three.js r180 Dokumentation: [`InstancedMesh.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/objects/InstancedMesh.html), [`Curve.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/extras/core/Curve.html), [`CurvePath.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/extras/core/CurvePath.html), [`BufferAttributeUsage.html`](https://github.com/mrdoob/three.js/blob/r180/docs/api/en/constants/BufferAttributeUsage.html); Chromium WebGL-Kontext-Limit ([Issue 771792](https://bugs.chromium.org/p/chromium/issues/detail?id=771792))
  - Web-Plattform & W3C: [MDN `requestAnimationFrame`](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame), [MDN Page Visibility API](https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API), [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/) (SC 1.4.1, 1.4.11, 2.1.1, 2.3.3, Technik [C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39)), [WAI-ARIA APG Slider](https://www.w3.org/WAI/ARIA/apg/patterns/slider/)

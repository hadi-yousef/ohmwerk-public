//! Prüfungen der Quelle: Kennungen, Punkte, Werte mit Quelle, Einheiten, Stufen.
//! Ergebnis ist eine Liste von Befunden `{stufe: fehler|warnung|hinweis, wo, text}`. Ein Fehler verhindert das
//! Schreiben, Warnungen und Hinweise nicht.

use std::collections::HashSet;

use serde::Serialize;

use crate::einheiten;
use crate::modell::{Aufbau, QUELLEN, STUFEN, WARTET_AUF};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Stufe {
    Fehler,
    Warnung,
    Hinweis,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Befund {
    pub stufe: Stufe,
    pub wo: String,
    pub text: String,
}

/// Was die Prüfung von außerhalb des Aufbaus wissen kann
#[derive(Clone, Debug, Default)]
pub struct Umfeld {
    /// Kennungen der vorhandenen Projekte; `None`: unbekannt, nicht prüfen
    pub projekte: Option<Vec<String>>,
    /// `(id, nr)` der anderen Aufbauten
    pub andere: Vec<(String, String)>,
}

/// Ein Punkt wie in Ohmwerk
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Punkt {
    /// `S1:a45`
    Loch { traeger: String, spalte: char, reihe: u32 },
    /// `S1:+a1`
    Schiene { traeger: String, polung: char, seite: char, nr: u32 },
    /// `P1:x3y5`
    Raster { traeger: String, x: u32, y: u32 },
    /// `K1.GPIO4`
    Pin { teil: String, pin: String },
}

fn zahl(s: &str) -> Option<u32> {
    if s.is_empty() || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse().ok()
}

/// Liest die Punkt-Schreibweise. Prüft die Form und, beim Steckbrett, den Bereich (Löcher a–j, 1–63).
pub fn punkt_lesen(text: &str) -> Result<Punkt, String> {
    let t = text.trim();
    if let Some((tr, rest)) = t.split_once(':') {
        if !kennung_ok(tr) {
            return Err(format!("„{t}“: „{tr}“ ist keine gültige Träger-Kennung."));
        }
        let mut z = rest.chars();
        let erstes = z.next().ok_or_else(|| format!("„{t}“: nach dem Doppelpunkt fehlt das Loch."))?;
        if erstes == '+' || erstes == '-' {
            let seite = z.next().filter(|c| matches!(c, 'a' | 'j')).ok_or_else(|| format!("„{t}“: eine Schiene heißt etwa „+a1“ oder „-j12“."))?;
            let nr = zahl(z.as_str()).ok_or_else(|| format!("„{t}“: nach der Schiene fehlt die Nummer."))?;
            if !(1..=50).contains(&nr) {
                return Err(format!("„{t}“: Schienen haben die Nummern 1 bis 50."));
            }
            return Ok(Punkt::Schiene { traeger: tr.to_string(), polung: erstes, seite, nr });
        }
        if erstes == 'x' {
            let (x, y) = rest[1..].split_once('y').ok_or_else(|| format!("„{t}“: ein Rasterpunkt heißt etwa „x3y5“."))?;
            let (x, y) = (zahl(x), zahl(y));
            return match (x, y) {
                (Some(x), Some(y)) if x >= 1 && y >= 1 => Ok(Punkt::Raster { traeger: tr.to_string(), x, y }),
                _ => Err(format!("„{t}“: ein Rasterpunkt heißt etwa „x3y5“ (Zahlen ab 1).")),
            };
        }
        if ('a'..='j').contains(&erstes) {
            let reihe = zahl(z.as_str()).ok_or_else(|| format!("„{t}“: nach der Spalte fehlt die Reihe (1 bis 63)."))?;
            if !(1..=63).contains(&reihe) {
                return Err(format!("„{t}“: die Reihe muss zwischen 1 und 63 liegen."));
            }
            return Ok(Punkt::Loch { traeger: tr.to_string(), spalte: erstes, reihe });
        }
        return Err(format!("„{t}“: Löcher haben die Spalten a bis j, etwa „a45“."));
    }
    if let Some((teil, pin)) = t.split_once('.') {
        if !kennung_ok(teil) || pin.is_empty() {
            return Err(format!("„{t}“: ein Pin heißt etwa „K1.GPIO4“ (Teil-Kennung, Punkt, Pin-Name)."));
        }
        return Ok(Punkt::Pin { teil: teil.to_string(), pin: pin.to_string() });
    }
    Err(format!("„{t}“ ist kein Punkt: erwartet „S1:a45“, „S1:+a1“, „P1:x3y5“ oder „K1.GPIO4“."))
}

/// Kennung: Buchstabe, dann Buchstaben, Ziffern oder Unterstrich
pub fn kennung_ok(k: &str) -> bool {
    let mut z = k.chars();
    z.next().is_some_and(|c| c.is_ascii_alphabetic()) && z.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// Aufbau-Kennung (Ordnername): Kleinbuchstaben, Ziffern, Bindestrich
pub fn aufbau_id_ok(k: &str) -> bool {
    !k.is_empty() && !k.starts_with('-') && k.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn datum_ok(d: &str) -> bool {
    let t: Vec<&str> = d.split('-').collect();
    t.len() == 3
        && t[0].len() == 4
        && t[1].len() == 2
        && t[2].len() == 2
        && t.iter().all(|x| x.bytes().all(|b| b.is_ascii_digit()))
        && matches!(t[1].parse::<u32>(), Ok(1..=12))
        && matches!(t[2].parse::<u32>(), Ok(1..=31))
}

struct Sammler(Vec<Befund>);

impl Sammler {
    fn add(&mut self, stufe: Stufe, wo: impl Into<String>, text: impl Into<String>) {
        self.0.push(Befund { stufe, wo: wo.into(), text: text.into() });
    }
    fn fehler(&mut self, wo: impl Into<String>, text: impl Into<String>) {
        self.add(Stufe::Fehler, wo, text);
    }
    fn warnung(&mut self, wo: impl Into<String>, text: impl Into<String>) {
        self.add(Stufe::Warnung, wo, text);
    }
}

fn eindeutig<'a>(s: &mut Sammler, art: &str, ids: impl Iterator<Item = &'a str>, schon: &mut HashSet<String>) {
    for id in ids {
        if !kennung_ok(id) {
            s.fehler(format!("{art} {id}"), format!("„{id}“ ist keine gültige Kennung (Buchstabe, dann Buchstaben, Ziffern, Unterstrich)."));
        }
        if !schon.insert(id.to_string()) {
            s.fehler(format!("{art} {id}"), format!("Die Kennung {id} kommt mehrfach vor."));
        }
    }
}

/// Prüft einen Aufbau. Hat die Datei Fehler, steht in der Liste mindestens ein Befund mit der Stufe `fehler`.
pub fn pruefen(a: &Aufbau, umfeld: &Umfeld) -> Vec<Befund> {
    let mut s = Sammler(Vec::new());
    if a.protobook != 1 {
        s.fehler("protobook", format!("Die Fassung des Formats ist {}, bekannt ist 1.", a.protobook));
    }
    if !aufbau_id_ok(&a.id) {
        s.fehler("id", format!("„{}“ ist keine gültige Kennung (Kleinbuchstaben, Ziffern, Bindestrich).", a.id));
    }
    if a.nr.trim().is_empty() {
        s.fehler("nr", "Die Nummer fehlt.");
    } else if !a.nr.strip_prefix("AB-").is_some_and(|r| zahl(r).is_some()) {
        s.warnung("nr", format!("„{}“ hat nicht die Form AB-<Zahl>.", a.nr));
    }
    if a.titel.trim().is_empty() {
        s.fehler("titel", "Der Titel fehlt.");
    }
    for (id, nr) in &umfeld.andere {
        if *id == a.id {
            s.fehler("id", format!("Die Kennung {id} gibt es schon bei einem anderen Aufbau."));
        }
        if !a.nr.is_empty() && nr.eq_ignore_ascii_case(&a.nr) {
            s.fehler("nr", format!("Die Nummer {nr} gehört schon dem Aufbau {id}."));
        }
    }
    if let (Some(p), Some(bekannt)) = (&a.projekt, &umfeld.projekte)
        && !bekannt.contains(p)
    {
        s.warnung("projekt", format!("Das Projekt „{p}“ gibt es nicht in projekte/."));
    }

    // Stand
    if !STUFEN.contains(&a.stand.stufe.as_str()) {
        s.fehler("stand.stufe", format!("„{}“ ist keine Stufe; erlaubt: {}.", a.stand.stufe, STUFEN.join(", ")));
    }
    if let Some(w) = &a.stand.wartet_auf
        && !WARTET_AUF.contains(&w.as_str())
    {
        s.fehler("stand.wartet_auf", format!("„{w}“ ist nicht erlaubt; erlaubt: {}.", WARTET_AUF.join(", ")));
    }
    if a.stand.wartet_auf.as_deref() == Some("mensch") && a.stand.wartet.as_deref().is_none_or(|w| w.trim().is_empty()) {
        s.add(Stufe::Hinweis, "stand.wartet", "Es wartet etwas auf den Nutzer, aber „wartet“ sagt nicht, worauf.");
    }
    if let Some(sch) = &a.stand.schritt
        && !a.stand.schritte.is_empty()
        && !a.stand.schritte.contains(sch)
    {
        s.warnung("stand.schritt", format!("Der Schritt „{sch}“ steht nicht in der Liste der Schritte."));
    }

    // Kennungen: Träger und Teile teilen sich eine Menge (beide werden in Punkten genannt), Leitungen und Messungen haben je eigene
    let mut orte = HashSet::new();
    eindeutig(&mut s, "Träger", a.traeger.iter().map(|t| t.id.as_str()), &mut orte);
    eindeutig(&mut s, "Teil", a.teil.iter().map(|t| t.id.as_str()), &mut orte);
    eindeutig(&mut s, "Leitung", a.leitung.iter().map(|t| t.id.as_str()), &mut HashSet::new());
    eindeutig(&mut s, "Messung", a.messung.iter().map(|t| t.id.as_str()), &mut HashSet::new());

    for t in &a.traeger {
        if t.typ.trim().is_empty() {
            s.fehler(format!("Träger {}", t.id), "Der Typ fehlt.");
        }
    }

    // Punkte
    let pruefe_punkt = |s: &mut Sammler, wo: &str, text: &str, pins_erlaubt: bool| match punkt_lesen(text) {
        Err(e) => s.fehler(wo, e),
        Ok(Punkt::Pin { teil, pin }) => {
            if !pins_erlaubt {
                s.fehler(wo, format!("„{text}“: hier gehört ein Loch oder Rasterpunkt hin, kein Pin."));
            } else if let Some(t) = a.teil(&teil) {
                if !t.pins.is_empty() && !t.pins.contains_key(&pin) {
                    s.warnung(wo, format!("Das Teil {teil} hat keinen Pin „{pin}“ (bekannt: {}).", t.pins.keys().cloned().collect::<Vec<_>>().join(", ")));
                }
            } else {
                s.fehler(wo, format!("Das Teil {teil} gibt es nicht."));
            }
        }
        Ok(Punkt::Loch { traeger, .. } | Punkt::Schiene { traeger, .. } | Punkt::Raster { traeger, .. }) => {
            if a.traeger(&traeger).is_none() {
                s.fehler(wo, format!("Der Träger {traeger} gibt es nicht."));
            }
        }
    };

    for t in &a.teil {
        let wo = format!("Teil {}", t.id);
        if t.typ.trim().is_empty() {
            s.fehler(&wo, "Der Typ fehlt.");
        }
        if t.inventar.as_deref().is_some_and(|i| i.trim().is_empty()) {
            s.fehler(&wo, "Die Inventar-Kennung ist leer.");
        }
        for (pin, ziel) in &t.pins {
            pruefe_punkt(&mut s, &format!("{wo}.{pin}"), ziel, false);
        }
        for (name, w) in &t.werte {
            let wo_w = format!("{wo} Wert {name}");
            match w.quelle.as_deref() {
                None => s.fehler(&wo_w, "Der Wert hat keine Quelle."),
                Some(q) if !QUELLEN.contains(&q) => s.fehler(&wo_w, format!("Die Quelle „{q}“ ist nicht erlaubt; erlaubt: {}.", QUELLEN.join(", "))),
                Some("offen") => {}
                Some(q) => {
                    if w.wert.trim().is_empty() {
                        s.fehler(&wo_w, "Der Wert ist leer (bei Quelle „offen“ wäre das erlaubt).");
                    } else if let Err(e) = einheiten::lesen(&w.wert) {
                        s.warnung(&wo_w, e);
                    }
                    if q == "uebernommen" && w.fundstelle.as_deref().is_none_or(|f| f.trim().is_empty()) {
                        s.warnung(&wo_w, "Bei „uebernommen“ gehört die Fundstelle (die alte Datei) dazu.");
                    }
                }
            }
        }
    }

    for l in &a.leitung {
        let wo = format!("Leitung {}", l.id);
        if l.von.is_empty() || l.nach.is_empty() {
            s.fehler(&wo, "„von“ und „nach“ gehören dazu.");
        } else if l.von == l.nach {
            s.fehler(&wo, "„von“ und „nach“ sind derselbe Punkt.");
        }
        for (feld, p) in [("von", &l.von), ("nach", &l.nach)] {
            if !p.is_empty() {
                pruefe_punkt(&mut s, &format!("{wo}.{feld}"), p, true);
            }
        }
        for loch in &l.loecher {
            pruefe_punkt(&mut s, &format!("{wo}.loecher"), loch, false);
        }
    }

    for m in &a.messung {
        let wo = format!("Messung {}", m.id);
        if a.teil(&m.an).is_none() {
            s.fehler(&wo, format!("„an“ nennt das Teil „{}“, das es nicht gibt.", m.an));
        }
        if m.groesse.trim().is_empty() {
            s.fehler(&wo, "Die Größe fehlt (etwa „C“ oder „U“).");
        }
        if let Err(e) = einheiten::lesen(&m.wert) {
            s.fehler(&wo, e);
        }
        if let Some(d) = &m.datum
            && !datum_ok(d)
        {
            s.warnung(&wo, format!("Das Datum „{d}“ hat nicht die Form JJJJ-MM-TT."));
        }
    }

    if let Some(f) = &a.firmware {
        for pin in f.pins.keys() {
            if pin.trim().is_empty() {
                s.fehler("firmware.pins", "Ein Pin hat keinen Namen.");
            }
        }
    }
    s.0
}

/// Wahr, wenn ein Befund die Stufe `fehler` hat
pub fn hat_fehler(b: &[Befund]) -> bool {
    b.iter().any(|b| b.stufe == Stufe::Fehler)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn punkte() {
        assert_eq!(punkt_lesen("S1:a45"), Ok(Punkt::Loch { traeger: "S1".into(), spalte: 'a', reihe: 45 }));
        assert_eq!(punkt_lesen("S1:+a1"), Ok(Punkt::Schiene { traeger: "S1".into(), polung: '+', seite: 'a', nr: 1 }));
        assert_eq!(punkt_lesen("P1:x3y5"), Ok(Punkt::Raster { traeger: "P1".into(), x: 3, y: 5 }));
        assert_eq!(punkt_lesen("K1.GPIO4"), Ok(Punkt::Pin { teil: "K1".into(), pin: "GPIO4".into() }));
        for schlecht in ["S1:k5", "S1:a0", "S1:a64", "S1:+b1", "S1:+a51", "P1:x0y1", "P1:x3", "S1:", "1S:a1", "K1.", "irgendwas", "S1:a"] {
            assert!(punkt_lesen(schlecht).is_err(), "{schlecht}");
        }
    }

    #[test]
    fn leerer_aufbau_hat_fehler() {
        let a = Aufbau {
            protobook: 1,
            id: "ok".into(),
            nr: "AB-1".into(),
            titel: "t".into(),
            stand: crate::modell::Stand { stufe: "plan".into(), ..Default::default() },
            ..Default::default()
        };
        assert!(pruefen(&a, &Umfeld::default()).is_empty());
        let b = Aufbau { stand: crate::modell::Stand { stufe: "irgendwas".into(), ..Default::default() }, ..a };
        assert!(hat_fehler(&pruefen(&b, &Umfeld::default())));
    }
}

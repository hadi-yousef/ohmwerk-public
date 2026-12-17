//! Zahlen mit Einheit als Text lesen: „100 µF“, „0,11 Ω“, „12,00 V“, „10 kΩ“, „16 MB“.
//! Der Kern rechnet in SI. Nichts wird geraten: was nicht eindeutig lesbar ist, gibt einen Fehler mit klarem Satz.

/// Ergebnis: Zahl in SI-Grundeinheit (Ω, F, H, V, A, W, Hz, s, m) und die Einheit.
/// Bei Datengrößen (`B`, `kB`, `MB` …) bleibt die Zahl, wie sie dasteht (keine Umrechnung).
#[derive(Clone, Debug, PartialEq)]
pub struct Messwert {
    pub zahl: f64,
    pub einheit: String,
}

/// Einheiten mit Vorsatz (SI). Längere Namen zuerst, damit „Hz“ vor „H“ gilt.
const EINHEITEN: [(&str, &str); 12] =
    [("Ohm", "Ω"), ("ohm", "Ω"), ("Hz", "Hz"), ("Ω", "Ω"), ("F", "F"), ("H", "H"), ("V", "V"), ("A", "A"), ("W", "W"), ("s", "s"), ("m", "m"), ("g", "g")];

/// Größen von Daten: bleiben Text, keine Umrechnung
const GROESSEN: [&str; 10] = ["B", "kB", "KB", "MB", "GB", "TB", "KiB", "MiB", "GiB", "TiB"];

fn vorsatz(v: &str) -> Option<i32> {
    Some(match v {
        "" => 0,
        "p" => -12,
        "n" => -9,
        "µ" | "μ" | "u" => -6,
        "m" => -3,
        "k" => 3,
        "M" => 6,
        "G" => 9,
        _ => return None,
    })
}

/// Liest „<Zahl> <Einheit>“. Komma oder Punkt als Dezimalzeichen; kommen beide vor, ist es nicht eindeutig.
pub fn lesen(text: &str) -> Result<Messwert, String> {
    let t = text.trim();
    if t.is_empty() {
        return Err("Der Wert ist leer: erwartet eine Zahl mit Einheit, etwa „100 µF“.".into());
    }
    let ende = t.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',' || c == '+' || c == '-')).unwrap_or(t.len());
    let (zahl_text, rest) = t.split_at(ende);
    let rest = rest.trim();
    if zahl_text.is_empty() {
        return Err(format!("„{t}“ beginnt nicht mit einer Zahl: erwartet eine Zahl mit Einheit, etwa „100 µF“."));
    }
    let zahl = zahl_lesen(zahl_text).map_err(|e| format!("„{t}“: {e}"))?;
    if rest.is_empty() {
        return Err(format!("„{t}“ hat keine Einheit: erwartet eine Zahl mit Einheit, etwa „100 µF“."));
    }
    if GROESSEN.contains(&rest) {
        return Ok(Messwert { zahl, einheit: rest.to_string() });
    }
    for (name, si) in EINHEITEN {
        if let Some(vor) = rest.strip_suffix(name)
            && let Some(exp) = vorsatz(vor)
        {
            return Ok(Messwert { zahl: zahl * 10f64.powi(exp), einheit: si.to_string() });
        }
    }
    Err(format!(
        "„{t}“: die Einheit „{rest}“ ist nicht bekannt. Erlaubt sind Ω, F, H, V, A, W, Hz, s, m, g mit Vorsatz p, n, µ (oder u), m, k, M, G, dazu Datengrößen wie MB."
    ))
}

fn zahl_lesen(z: &str) -> Result<f64, String> {
    let punkte = z.matches('.').count();
    let kommas = z.matches(',').count();
    if punkte + kommas > 1 {
        return Err("mehr als ein Dezimalzeichen; Tausendertrennzeichen sind nicht erlaubt.".into());
    }
    let (vz, ziffern) = match z.strip_prefix('-') {
        Some(r) => (-1.0, r),
        None => (1.0, z.strip_prefix('+').unwrap_or(z)),
    };
    if ziffern.contains(['+', '-']) {
        return Err("ein Vorzeichen steht nur ganz vorn.".into());
    }
    let norm = ziffern.replace(',', ".");
    if !norm.chars().any(|c| c.is_ascii_digit()) || norm.starts_with('.') && norm.len() == 1 {
        return Err("keine Ziffern gefunden.".into());
    }
    norm.parse::<f64>().map(|v| v * vz).map_err(|_| "die Zahl ist nicht lesbar.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nah(a: f64, b: f64) -> bool {
        (a - b).abs() <= b.abs() * 1e-12
    }

    #[test]
    fn gute_faelle() {
        let faelle = [
            ("100 µF", 1e-4, "F"),
            ("47 µF", 47e-6, "F"),
            ("47 uF", 47e-6, "F"),
            ("0,11 Ω", 0.11, "Ω"),
            ("0.11 Ohm", 0.11, "Ω"),
            ("12,00 V", 12.0, "V"),
            ("1,5 A", 1.5, "A"),
            ("2 A", 2.0, "A"),
            ("10 kΩ", 10_000.0, "Ω"),
            ("4,7kΩ", 4700.0, "Ω"),
            ("100 nF", 1e-7, "F"),
            ("22 pF", 22e-12, "F"),
            ("3 mA", 3e-3, "A"),
            ("1 MΩ", 1e6, "Ω"),
            ("2,4 GHz", 2.4e9, "Hz"),
            ("-5 V", -5.0, "V"),
            ("50 mm", 0.05, "m"),
            ("  5 V ", 5.0, "V"),
        ];
        for (t, z, e) in faelle {
            let m = lesen(t).unwrap_or_else(|f| panic!("{t}: {f}"));
            assert!(nah(m.zahl, z), "{t}: {} statt {z}", m.zahl);
            assert_eq!(m.einheit, e, "{t}");
        }
    }

    #[test]
    fn datengroessen_bleiben_text() {
        let m = lesen("16 MB").unwrap();
        assert_eq!((m.zahl, m.einheit.as_str()), (16.0, "MB"));
    }

    #[test]
    fn schlechte_faelle() {
        for t in ["", "abc", "100", "100 xyz", "1,2,3 V", "1.000,5 V", "5 qV", "1-2 V", "V", ". V", "10 kk"] {
            let f = lesen(t).expect_err(t);
            assert!(!f.is_empty(), "{t}");
        }
        assert!(lesen("100").unwrap_err().contains("keine Einheit"));
        assert!(lesen("1.000,5 V").unwrap_err().contains("Dezimalzeichen"));
    }
}

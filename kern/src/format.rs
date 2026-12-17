pub fn sauber(x: f64) -> f64 {
    if x.abs() < 1e-12 {
        0.0
    } else {
        x
    }
}

fn drei(x: f64) -> String {
    let stellen = if x >= 100. {
        0
    } else if x >= 10. {
        1
    } else {
        2
    };
    let mut s = format!("{x:.stellen$}");
    if s.contains('.') {
        s = s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
    s.replace('.', ",")
}

pub fn si(x: f64, einheit: &str) -> String {
    if !x.is_finite() {
        return "nicht bestimmbar".into();
    }
    let x = sauber(x);
    let mut a = x.abs();
    let mut stufe = 4;
    let vorsatz = ["p", "n", "µ", "m", "", "k", "M", "G"];
    if einheit != "%" && !einheit.is_empty() && a != 0.0 {
        while a < 1. && stufe > 0 {
            a *= 1000.;
            stufe -= 1
        }
        while a >= 999.5 && stufe < 7 {
            a /= 1000.;
            stufe += 1
        }
    }
    let vor = if x < 0. { "−" } else { "" };
    let zahl = if a != 0. && !(1.0..1000.).contains(&a) {
        let e = a.log10().floor() as i32;
        let f = 10f64.powi(2 - e);
        if f.is_finite() && f > 0.0 {
            format!("{}", (a * f).round() / f).replace('.', ",")
        } else {
            drei(a)
        }
    } else {
        drei(a)
    };
    format!("{vor}{zahl} {}{einheit}", vorsatz[stufe])
        .trim_end()
        .into()
}
pub fn anzeigen(x: Option<f64>, e: &str) -> String {
    x.map_or_else(|| "nicht bestimmbar".into(), |v| si(v, e))
}
pub fn einheit(k: &str) -> &'static str {
    match k.split('_').next() {
        Some("U") => "V",
        Some("I") => "A",
        Some("P") => "W",
        Some("R" | "r") => "Ω",
        Some("C") => "F",
        Some("L") => "H",
        Some("Q") => "C",
        Some("W") => "J",
        Some("t") => "s",
        _ => "",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn beispiele() {
        for (x, e, s) in [
            (0.021212, "A", "21,2 mA"),
            (2200., "Ω", "2,2 kΩ"),
            (1., "V", "1 V"),
            (0., "V", "0 V"),
            (0.000001, "F", "1 µF"),
            (-0.5, "V", "−500 mV"),
            (0.59 * 100., "%", "59 %"),
        ] {
            assert_eq!(si(x, e), s)
        }
    }
}

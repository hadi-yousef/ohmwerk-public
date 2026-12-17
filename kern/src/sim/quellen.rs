use crate::json::Json;
use crate::sim::lu::Komplex;
use std::f64::consts::PI;

#[derive(Clone, Debug)]
pub enum Signal {
    Gleich(f64),
    Puls {
        u1: f64,
        u2: f64,
        td: f64,
        tr: f64,
        tf: f64,
        pw: f64,
        per: Option<f64>,
    },
    Sinus {
        u0: f64,
        ua: f64,
        f: f64,
        td: f64,
        theta: f64,
        phase_rad: f64,
    },
    Stueckweise {
        punkte: Vec<(f64, f64)>,
    },
    Ac {
        gleich: f64,
        betrag: f64,
        phase_grad: f64,
    },
}

impl Signal {
    pub fn lesen(basis_wert: f64, j: Option<&Json>) -> Result<Self, String> {
        let Some(s) = j else {
            return Ok(Self::Gleich(basis_wert));
        };
        if matches!(s, Json::Null) {
            return Ok(Self::Gleich(basis_wert));
        }
        let zahl_opt = |k: &str, vorgabe: f64| -> Result<f64, String> {
            match s.get(k) {
                Json::Null => Ok(vorgabe),
                Json::Zahl(v) if v.is_finite() => Ok(*v),
                _ => Err(format!("signal.{k} muss eine Zahl sein.")),
            }
        };
        let zahl_muss = |k: &str| -> Result<f64, String> {
            s.get(k)
                .zahl()
                .filter(|v| v.is_finite())
                .ok_or_else(|| format!("signal.{k} fehlt oder ist keine Zahl."))
        };
        match s.get("art").text() {
            "" | "gleich" => Ok(Self::Gleich(basis_wert)),
            "puls" => {
                let u1 = zahl_muss("u1")?;
                let u2 = zahl_muss("u2")?;
                let td = zahl_opt("td", 0.0)?;
                let tr = zahl_opt("tr", 0.0)?;
                let tf = zahl_opt("tf", 0.0)?;
                let pw = zahl_muss("pw")?;
                let per = match s.get("per") {
                    Json::Null => None,
                    Json::Zahl(v) if v.is_finite() && *v > 0.0 => Some(*v),
                    _ => return Err("signal.per muss > 0 sein.".into()),
                };
                if td < 0.0 || tr < 0.0 || tf < 0.0 || pw < 0.0 {
                    return Err("Zeiten in signal (puls) dürfen nicht negativ sein.".into());
                }
                if let Some(p) = per {
                    if tr + pw + tf > p * (1.0 + 1e-12) {
                        return Err("signal.per muss mindestens tr + pw + tf sein.".into());
                    }
                }
                Ok(Self::Puls {
                    u1,
                    u2,
                    td,
                    tr,
                    tf,
                    pw,
                    per,
                })
            }
            "sinus" => {
                let u0 = zahl_opt("u0", 0.0)?;
                let ua = zahl_muss("ua")?;
                let f = zahl_muss("f")?;
                let td = zahl_opt("td", 0.0)?;
                let theta = zahl_opt("theta", 0.0)?;
                let phase_grad = zahl_opt("phase_grad", 0.0)?;
                if f < 0.0 || td < 0.0 {
                    return Err("signal.f und signal.td dürfen nicht negativ sein.".into());
                }
                Ok(Self::Sinus {
                    u0,
                    ua,
                    f,
                    td,
                    theta,
                    phase_rad: phase_grad.to_radians(),
                })
            }
            "stueckweise" => {
                let liste = s.get("punkte").liste();
                if liste.is_empty() {
                    return Err("signal.punkte (stueckweise) darf nicht leer sein.".into());
                }
                let mut punkte = Vec::with_capacity(liste.len());
                let mut letztes_t = f64::NEG_INFINITY;
                for p in liste {
                    let a = p.liste();
                    if a.len() != 2 {
                        return Err("Jeder Punkt in signal.punkte muss [t, wert] sein.".into());
                    }
                    let t = a[0]
                        .zahl()
                        .filter(|v| v.is_finite())
                        .ok_or("Ungültiger Zeitwert in signal.punkte.")?;
                    let w = a[1]
                        .zahl()
                        .filter(|v| v.is_finite())
                        .ok_or("Ungültiger Wert in signal.punkte.")?;
                    if t < letztes_t {
                        return Err("Zeiten in signal.punkte müssen aufsteigend sein.".into());
                    }
                    letztes_t = t;
                    punkte.push((t, w));
                }
                Ok(Self::Stueckweise { punkte })
            }
            "ac" => {
                let betrag = zahl_opt("betrag", 1.0)?;
                let phase_grad = zahl_opt("phase_grad", 0.0)?;
                Ok(Self::Ac {
                    gleich: basis_wert,
                    betrag,
                    phase_grad,
                })
            }
            art => Err(format!("Unbekannte Signalart „{art}“.")),
        }
    }

    /// Wert der Quelle zum Zeitpunkt t.
    /// `rechts = true` liefert bei Sprüngen (z. B. tr = 0) den rechtsseitigen Grenzwert,
    /// `rechts = false` den linksseitigen Grenzwert.
    pub fn wert(&self, t: f64, rechts: bool) -> f64 {
        match self {
            Self::Gleich(v) => *v,
            Self::Ac { gleich, .. } => *gleich,
            Self::Puls {
                u1,
                u2,
                td,
                tr,
                tf,
                pw,
                per,
            } => {
                if t < *td || (!rechts && t <= *td) {
                    return *u1;
                }
                let rel = t - *td;
                let tau = match *per {
                    Some(p) if p > 0.0 => {
                        let m = rel % p;
                        if !rechts && rel > 0.0 && m.abs() <= 1e-15 * p {
                            p
                        } else {
                            m
                        }
                    }
                    _ => rel,
                };
                if *tr > 0.0 && tau < *tr {
                    u1 + (u2 - u1) * (tau / tr)
                } else if *tr == 0.0 && tau == 0.0 && !rechts {
                    *u1
                } else if tau < tr + pw || (rechts && tau == tr + pw && *tf > 0.0) || (!rechts && tau <= tr + pw) {
                    *u2
                } else if *tf > 0.0 && tau < tr + pw + tf {
                    u2 + (u1 - u2) * ((tau - tr - pw) / tf)
                } else {
                    *u1
                }
            }
            Self::Sinus {
                u0,
                ua,
                f,
                td,
                theta,
                phase_rad,
            } => {
                if t < *td {
                    u0 + ua * phase_rad.sin()
                } else {
                    let dt = t - td;
                    u0 + ua * (-theta * dt).exp() * (2.0 * PI * f * dt + phase_rad).sin()
                }
            }
            Self::Stueckweise { punkte } => {
                if t <= punkte[0].0 {
                    return punkte[0].1;
                }
                let last = punkte[punkte.len() - 1];
                if t >= last.0 {
                    return last.1;
                }
                // Bei doppeltem Zeitstempel (Sprung) links- bzw. rechtsseitigen Wert wählen
                for i in 0..(punkte.len() - 1) {
                    let (t0, w0) = punkte[i];
                    let (t1, w1) = punkte[i + 1];
                    if t >= t0 && t <= t1 {
                        if (t1 - t0).abs() == 0.0 {
                            return if rechts { w1 } else { w0 };
                        }
                        if t == t1 && i + 2 < punkte.len() && punkte[i + 2].0 == t1 && rechts {
                            continue;
                        }
                        let alpha = (t - t0) / (t1 - t0);
                        return w0 + alpha * (w1 - w0);
                    }
                }
                last.1
            }
        }
    }

    /// Alle Knick- und Sprungzeitpunkte (Bruchpunkte) im Intervall (0, t_stop].
    pub fn bruchpunkte(&self, t_stop: f64) -> Vec<f64> {
        let mut out = vec![];
        match self {
            Self::Gleich(_) | Self::Ac { .. } => (),
            Self::Puls {
                td,
                tr,
                tf,
                pw,
                per,
                ..
            } => {
                let mut k = 0usize;
                let max_perioden = 100_000usize;
                loop {
                    let basis = match *per {
                        Some(p) => td + (k as f64) * p,
                        None if k == 0 => *td,
                        None => break,
                    };
                    if basis > t_stop + 1e-15 * t_stop || k >= max_perioden {
                        break;
                    }
                    for dt in [0.0, *tr, tr + pw, tr + pw + tf] {
                        let tb = basis + dt;
                        if tb > 0.0 && tb <= t_stop {
                            out.push(tb);
                        }
                    }
                    if per.is_none() {
                        break;
                    }
                    k += 1;
                }
            }
            Self::Sinus { td, .. } => {
                if *td > 0.0 && *td <= t_stop {
                    out.push(*td);
                }
            }
            Self::Stueckweise { punkte } => {
                for &(t, _) in punkte {
                    if t > 0.0 && t <= t_stop {
                        out.push(t);
                    }
                }
            }
        }
        out
    }

    pub fn ac_phasor(&self) -> Komplex {
        match self {
            Self::Ac {
                betrag, phase_grad, ..
            } => Komplex::aus_polar(*betrag, phase_grad.to_radians()),
            _ => Komplex::EINS,
        }
    }

    /// Maximale empfohlene Schrittweite für periodische Sinussignale (mindestens 40 Punkte/Periode).
    pub fn max_schritt(&self) -> Option<f64> {
        match self {
            Self::Sinus { f, .. } if *f > 0.0 => Some(1.0 / (40.0 * *f)),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    #[test]
    fn puls_werte_und_bruchpunkte() {
        let j = json::lesen(
            r#"{"art":"puls","u1":0,"u2":5,"td":1e-3,"tr":1e-4,"pw":4e-4,"tf":1e-4,"per":2e-3}"#,
        )
        .unwrap();
        let s = Signal::lesen(0.0, Some(&j)).unwrap();
        assert_eq!(s.wert(0.5e-3, true), 0.0);
        assert!((s.wert(1.05e-3, true) - 2.5).abs() < 1e-12);
        assert_eq!(s.wert(1.3e-3, true), 5.0);
        assert!((s.wert(1.55e-3, true) - 2.5).abs() < 1e-12);
        assert_eq!(s.wert(1.8e-3, true), 0.0);
        // 2. Periode bei t = 3.2 ms
        assert_eq!(s.wert(3.2e-3, true), 5.0);

        let bp = s.bruchpunkte(4e-3);
        // 1. Periode: 1.0, 1.1, 1.5, 1.6 ms; 2. Periode: 3.0, 3.1, 3.5, 3.6 ms
        assert_eq!(bp.len(), 8);
        assert!((bp[0] - 1.0e-3).abs() < 1e-15);
        assert!((bp[3] - 1.6e-3).abs() < 1e-15);
        assert!((bp[4] - 3.0e-3).abs() < 1e-15);
        assert!((bp[7] - 3.6e-3).abs() < 1e-15);
    }

    #[test]
    fn sinus_mit_verzoegerung_und_daempfung() {
        let j = json::lesen(
            r#"{"art":"sinus","u0":1,"ua":2,"f":100,"td":0.005,"theta":10,"phase_grad":90}"#,
        )
        .unwrap();
        let s = Signal::lesen(0.0, Some(&j)).unwrap();
        // Vor td: u0 + ua * sin(90°) = 3 V
        assert!((s.wert(0.002, true) - 3.0).abs() < 1e-12);
        // Bei t = 0.015 (dt = 0.01 s = 1 Periode): u0 + ua * e^(-0.1) * sin(2pi + pi/2)
        let soll = 1.0 + 2.0 * (-0.1_f64).exp();
        assert!((s.wert(0.015, true) - soll).abs() < 1e-12);
        assert_eq!(s.bruchpunkte(0.02), vec![0.005]);
    }

    #[test]
    fn stueckweise_pwl_und_bruchpunkte() {
        let j = json::lesen(r#"{"art":"stueckweise","punkte":[[0,0],[1e-3,5],[2e-3,5],[3e-3,0]]}"#)
            .unwrap();
        let s = Signal::lesen(0.0, Some(&j)).unwrap();
        assert!((s.wert(0.5e-3, true) - 2.5).abs() < 1e-12);
        assert!((s.wert(1.5e-3, true) - 5.0).abs() < 1e-12);
        assert!((s.wert(2.5e-3, true) - 2.5).abs() < 1e-12);
        assert_eq!(s.bruchpunkte(5e-3), vec![1e-3, 2e-3, 3e-3]);
    }
}

use crate::json::{obj, Json};
use crate::sim::lu::Komplex;

pub const MAX_UNBEKANNTE: usize = 4096;

/// CODATA 2018 exakte Konstanten (RECHENWERK.md Abschnitt 5.2).
pub const K_BOLTZMANN: f64 = 1.380_649e-23;
pub const Q_ELEKTRON: f64 = 1.602_176_634e-19;

/// Index einer Knotenpotential-Unbekannten (None = Bezugspotential 0 V).
pub type Knoten = Option<usize>;

#[derive(Clone, Debug)]
pub struct SimOptionen {
    pub reltol: f64,
    pub vntol: f64,
    pub abstol: f64,
    pub chgtol: f64,
    pub trtol: f64,
    pub gmin: f64,
    pub itl1: usize,
    pub itl4: usize,
    pub max_punkte: usize,
    pub temperatur_c: f64,
    /// Glättungsstrom ε der OPV-Versorgungsstromaufteilung (RECHENWERK.md 12.6, Vorgabe 1 nA).
    pub opv_strom_eps: f64,
}

impl Default for SimOptionen {
    fn default() -> Self {
        Self {
            reltol: 1e-3,
            vntol: 1e-6,
            abstol: 1e-12,
            chgtol: 1e-14,
            trtol: 7.0,
            gmin: 1e-12,
            itl1: 100,
            itl4: 10,
            max_punkte: 20_000,
            temperatur_c: 27.0,
            opv_strom_eps: 1e-9,
        }
    }
}

impl SimOptionen {
    pub fn lesen(j: &Json) -> Result<Self, String> {
        let mut o = Self::default();
        if matches!(j, Json::Null) {
            return Ok(o);
        }
        if !matches!(j, Json::Objekt(_)) {
            return Err("optionen muss ein Objekt sein.".into());
        }
        let pos = |k: &str, v: &Json, null_ok: bool| -> Result<f64, String> {
            let x = v
                .zahl()
                .ok_or_else(|| format!("optionen.{k} muss eine Zahl sein."))?;
            if !x.is_finite() || (null_ok && x < 0.0) || (!null_ok && x <= 0.0) {
                return Err(format!("optionen.{k} außerhalb des zulässigen Bereichs."));
            }
            Ok(x)
        };
        let ganz = |k: &str, v: &Json| -> Result<usize, String> {
            let x = v
                .zahl()
                .ok_or_else(|| format!("optionen.{k} muss eine ganze Zahl sein."))?;
            if !x.is_finite() || x.fract() != 0.0 || x < 1.0 || x > 1e7 {
                return Err(format!("optionen.{k} außerhalb des zulässigen Bereichs."));
            }
            Ok(x as usize)
        };
        for (k, v) in j.felder() {
            if matches!(v, Json::Null) {
                continue;
            }
            match k.as_str() {
                "reltol" => o.reltol = pos(k, v, false)?,
                "vntol" => o.vntol = pos(k, v, false)?,
                "abstol" => o.abstol = pos(k, v, false)?,
                "chgtol" => o.chgtol = pos(k, v, false)?,
                "trtol" => o.trtol = pos(k, v, false)?,
                "gmin" => o.gmin = pos(k, v, true)?,
                "itl1" => o.itl1 = ganz(k, v)?,
                "itl4" => o.itl4 = ganz(k, v)?,
                "max_punkte" => o.max_punkte = ganz(k, v)?,
                "temperatur_c" => {
                    let t = v
                        .zahl()
                        .ok_or_else(|| "optionen.temperatur_c muss eine Zahl sein.".to_string())?;
                    if !t.is_finite() || t <= -273.15 || t > 1000.0 {
                        return Err("optionen.temperatur_c außerhalb des zulässigen Bereichs.".into());
                    }
                    o.temperatur_c = t;
                }
                "opv_strom_eps" => o.opv_strom_eps = pos(k, v, false)?,
                _ => return Err(format!("Unbekannte Option „{k}“.")),
            }
        }
        Ok(o)
    }

    pub fn ut(&self) -> f64 {
        K_BOLTZMANN * (273.15 + self.temperatur_c) / Q_ELEKTRON
    }

    pub fn json(&self) -> Json {
        obj!(
            "reltol" => self.reltol,
            "vntol" => self.vntol,
            "abstol" => self.abstol,
            "chgtol" => self.chgtol,
            "trtol" => self.trtol,
            "gmin" => self.gmin,
            "itl1" => self.itl1,
            "itl4" => self.itl4,
            "max_punkte" => self.max_punkte,
            "temperatur_c" => self.temperatur_c,
            "opv_strom_eps" => self.opv_strom_eps,
            "opv_strom_zusatz_max" => 0.5 * self.opv_strom_eps
        )
    }
}

/// Reelles MNA-Gleichungssystem A · x = b.
#[derive(Clone, Debug)]
pub struct MnaSystem {
    pub n: usize,
    pub potentiale: usize,
    pub a: Vec<f64>,
    pub b: Vec<f64>,
    /// Akkumulierte Betragssumme der Zweigströme je Knoten (und Spannungsskala je Zweigzeile)
    /// zur KCL-Residuumsprüfung nach Kundert (1995, Kap. 2.2.2).
    pub kcl_skala: Vec<f64>,
}

impl MnaSystem {
    pub fn neu(n: usize, potentiale: usize) -> Result<Self, &'static str> {
        if n > MAX_UNBEKANNTE {
            return Err("Zu viele Unbekannte für die dichte Matrix (höchstens 4096).");
        }
        Ok(Self {
            n,
            potentiale,
            a: vec![0.0; n * n],
            b: vec![0.0; n],
            kcl_skala: vec![0.0; n],
        })
    }

    pub fn leeren(&mut self) {
        self.a.fill(0.0);
        self.b.fill(0.0);
        self.kcl_skala.fill(0.0);
    }

    pub fn rhs_leeren(&mut self) {
        self.b.fill(0.0);
    }

    #[inline]
    pub fn add_skala(&mut self, zeile: Knoten, betrag: f64) {
        if let Some(i) = zeile {
            self.kcl_skala[i] += betrag.abs();
        }
    }

    #[inline]
    pub fn zweig_strom_skala(&mut self, a: Knoten, b: Knoten, i_abs: f64) {
        let v = i_abs.abs();
        self.add_skala(a, v);
        self.add_skala(b, v);
    }

    /// Prüft das KCL-Residuum `|(A·x − b)_i| ≤ reltol · ∑|i_z| + abstol` an jedem Knoten
    /// sowie das Zweigresiduum mit `vntol` an jeder Zweiggleichung.
    /// Liefert bei Verletzung die bis zu 3 Zeilen mit größtem relativem Verhältnis `|res| / tol`.
    pub fn residuum_pruefen(&self, x: &[f64], opt: &SimOptionen) -> Result<(), Vec<(usize, f64)>> {
        let n = self.n;
        let mut verletzungen: Vec<(usize, f64)> = Vec::new();
        for i in 0..n {
            let zeile = &self.a[i * n..(i + 1) * n];
            let mut ax = 0.0;
            let mut mat_sum = self.b[i].abs();
            for j in 0..n {
                let prod = zeile[j] * x[j];
                ax += prod;
                mat_sum += prod.abs();
            }
            let res = (ax - self.b[i]).abs();
            let rundung = 64.0 * f64::EPSILON * mat_sum;
            let tol = if i < self.potentiale {
                opt.reltol * self.kcl_skala[i] + opt.abstol + rundung
            } else {
                let v_skala = self.kcl_skala[i].max(self.b[i].abs());
                opt.reltol * v_skala + opt.vntol + rundung
            };
            if !res.is_finite() || res > tol {
                let verhaeltnis = if tol > 0.0 { res / tol } else { f64::INFINITY };
                verletzungen.push((i, verhaeltnis));
            }
        }
        if verletzungen.is_empty() {
            Ok(())
        } else {
            verletzungen.sort_by(|a, b| b.1.total_cmp(&a.1));
            verletzungen.truncate(3);
            Err(verletzungen)
        }
    }

    #[inline]
    pub fn add_a(&mut self, zeile: Knoten, spalte: Knoten, wert: f64) {
        if let (Some(i), Some(j)) = (zeile, spalte) {
            self.a[i * self.n + j] += wert;
        }
    }

    #[inline]
    pub fn add_b(&mut self, zeile: Knoten, wert: f64) {
        if let Some(i) = zeile {
            self.b[i] += wert;
        }
    }

    /// Leitwert g zwischen Knoten a und b.
    #[inline]
    pub fn leitwert(&mut self, a: Knoten, b: Knoten, g: f64) {
        self.add_a(a, a, g);
        self.add_a(a, b, -g);
        self.add_a(b, b, g);
        self.add_a(b, a, -g);
    }

    /// Spannungsgesteuerte Stromquelle: Strom gm * (v(sp) - v(sm)) fließt von aus_p nach aus_m.
    #[inline]
    pub fn vccs(&mut self, aus_p: Knoten, aus_m: Knoten, sp: Knoten, sm: Knoten, gm: f64) {
        self.add_a(aus_p, sp, gm);
        self.add_a(aus_p, sm, -gm);
        self.add_a(aus_m, sp, -gm);
        self.add_a(aus_m, sm, gm);
    }

    /// Unabhängige Stromquelle: Strom i_ab fließt im Bauteil von a nach b.
    #[inline]
    pub fn strom(&mut self, a: Knoten, b: Knoten, i_ab: f64) {
        self.add_b(a, -i_ab);
        self.add_b(b, i_ab);
    }

    /// Spannungszweig (Quelle, Spule, idealer Zweig): Zweigstrom i_br fließt von a nach b.
    /// Gleichung: v(a) - v(b) - r * i_br = u.
    #[inline]
    pub fn spannung(&mut self, a: Knoten, b: Knoten, zweig: usize, u: f64, r: f64) {
        let s = Some(zweig);
        self.add_a(a, s, 1.0);
        self.add_a(b, s, -1.0);
        self.add_a(s, a, 1.0);
        self.add_a(s, b, -1.0);
        self.add_a(s, s, -r);
        self.add_b(s, u);
    }

    /// Nur rechte Seite eines Spannungszweigs setzen (für LU-Wiederverwendung).
    #[inline]
    pub fn rhs_spannung(&mut self, zweig: usize, u: f64) {
        self.b[zweig] += u;
    }

    /// Stromgesteuerte Stromquelle: Strom beta * i(steuer_zweig) fließt von aus_p nach aus_m.
    #[inline]
    pub fn cccs(&mut self, aus_p: Knoten, aus_m: Knoten, steuer_zweig: usize, beta: f64) {
        let s = Some(steuer_zweig);
        self.add_a(aus_p, s, beta);
        self.add_a(aus_m, s, -beta);
    }

    /// Spannungsgesteuerte Spannungsquelle mit Ausgangswiderstand r_aus:
    /// v(aus_p) - v(aus_m) - gain * (v(sp) - v(sm)) - r_aus * i_br = 0.
    #[inline]
    pub fn vcvs(
        &mut self,
        aus_p: Knoten,
        aus_m: Knoten,
        sp: Knoten,
        sm: Knoten,
        zweig: usize,
        gain: f64,
        r_aus: f64,
    ) {
        let s = Some(zweig);
        self.add_a(aus_p, s, 1.0);
        self.add_a(aus_m, s, -1.0);
        self.add_a(s, aus_p, 1.0);
        self.add_a(s, aus_m, -1.0);
        self.add_a(s, sp, -gain);
        self.add_a(s, sm, gain);
        self.add_a(s, s, -r_aus);
    }
}

/// Komplexes MNA-Gleichungssystem für Kleinsignal-Wechselstromanalyse (AC).
#[derive(Clone, Debug)]
pub struct MnaKomplex {
    pub n: usize,
    pub potentiale: usize,
    pub a: Vec<Komplex>,
    pub b: Vec<Komplex>,
}

impl MnaKomplex {
    pub fn neu(n: usize, potentiale: usize) -> Result<Self, &'static str> {
        if n > MAX_UNBEKANNTE {
            return Err("Zu viele Unbekannte für die dichte Matrix (höchstens 4096).");
        }
        Ok(Self {
            n,
            potentiale,
            a: vec![Komplex::NULL; n * n],
            b: vec![Komplex::NULL; n],
        })
    }

    pub fn leeren(&mut self) {
        self.a.fill(Komplex::NULL);
        self.b.fill(Komplex::NULL);
    }

    #[inline]
    pub fn add_a(&mut self, zeile: Knoten, spalte: Knoten, wert: Komplex) {
        if let (Some(i), Some(j)) = (zeile, spalte) {
            self.a[i * self.n + j] += wert;
        }
    }

    #[inline]
    pub fn add_b(&mut self, zeile: Knoten, wert: Komplex) {
        if let Some(i) = zeile {
            self.b[i] += wert;
        }
    }

    #[inline]
    pub fn admittanz(&mut self, a: Knoten, b: Knoten, y: Komplex) {
        self.add_a(a, a, y);
        self.add_a(a, b, -y);
        self.add_a(b, b, y);
        self.add_a(b, a, -y);
    }

    #[inline]
    pub fn vccs(&mut self, aus_p: Knoten, aus_m: Knoten, sp: Knoten, sm: Knoten, gm: Komplex) {
        self.add_a(aus_p, sp, gm);
        self.add_a(aus_p, sm, -gm);
        self.add_a(aus_m, sp, -gm);
        self.add_a(aus_m, sm, gm);
    }

    #[inline]
    pub fn strom(&mut self, a: Knoten, b: Knoten, i_ab: Komplex) {
        self.add_b(a, -i_ab);
        self.add_b(b, i_ab);
    }

    #[inline]
    pub fn spannung(&mut self, a: Knoten, b: Knoten, zweig: usize, u: Komplex, z: Komplex) {
        let s = Some(zweig);
        self.add_a(a, s, Komplex::EINS);
        self.add_a(b, s, -Komplex::EINS);
        self.add_a(s, a, Komplex::EINS);
        self.add_a(s, b, -Komplex::EINS);
        self.add_a(s, s, -z);
        self.add_b(s, u);
    }

    #[inline]
    pub fn cccs(&mut self, aus_p: Knoten, aus_m: Knoten, steuer_zweig: usize, beta: Komplex) {
        let s = Some(steuer_zweig);
        self.add_a(aus_p, s, beta);
        self.add_a(aus_m, s, -beta);
    }

    #[inline]
    pub fn vcvs(
        &mut self,
        aus_p: Knoten,
        aus_m: Knoten,
        sp: Knoten,
        sm: Knoten,
        zweig: usize,
        gain: Komplex,
        z_aus: Komplex,
    ) {
        let s = Some(zweig);
        self.add_a(aus_p, s, Komplex::EINS);
        self.add_a(aus_m, s, -Komplex::EINS);
        self.add_a(s, aus_p, Komplex::EINS);
        self.add_a(s, aus_m, -Komplex::EINS);
        self.add_a(s, sp, -gain);
        self.add_a(s, sm, gain);
        self.add_a(s, s, -z_aus);
    }
}

/// Potential eines Knotens aus dem Lösungsvektor x lesen.
#[inline]
pub fn potential(x: &[f64], k: Knoten) -> f64 {
    k.map_or(0.0, |i| x[i])
}

#[inline]
pub fn potential_komplex(x: &[Komplex], k: Knoten) -> Komplex {
    k.map_or(Komplex::NULL, |i| x[i])
}

/// Gemeinsame Stempel-Schnittstelle aller Bauteile für OP, DC, Zeitbereich und AC.
pub trait GeraeteStempel {
    fn modellstufe(&self) -> &'static str;
    fn grund_modellstufe(&self) -> String;
    fn ist_nichtlinear(&self) -> bool {
        false
    }
    /// Stempel für den Gleichstrom-Arbeitspunkt (OP / DC).
    fn stempel_dc(
        &self,
        x: &[f64],
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        quelle_faktor: f64,
        quelle_wert_override: Option<f64>,
    );
    /// Nur rechte Seite neu stempeln (für LU-Wiederverwendung bei konstanter Matrix).
    fn stempel_dc_nur_rhs(
        &self,
        mna: &mut MnaSystem,
        quelle_faktor: f64,
        quelle_wert_override: Option<f64>,
    );
    /// Stempel für Kleinsignal-Wechselstromanalyse (AC) bei Kreisfrequenz omega.
    fn stempel_ac(
        &self,
        op_x: &[f64],
        omega: f64,
        mna: &mut MnaKomplex,
        opt: &SimOptionen,
        ac_erregung: Option<Komplex>,
    );
}

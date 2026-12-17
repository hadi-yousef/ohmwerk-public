use crate::json::{obj, Json};
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};

const MAX_EXP_ARG: f64 = 80.0;

/// Sicherer Exponentialwert mit C^1-Tangentenfortsetzung oberhalb von MAX_EXP_ARG.
/// Bei realen Strömen (< 1e20 A) wird die Grenze nie berührt; sie verhindert lediglich
/// Überlauf zu inf/NaN in Zwischenschritten des Newton-Verfahrens.
#[inline]
pub fn exp_sicher(x: f64) -> (f64, f64) {
    if x <= MAX_EXP_ARG {
        let e = x.exp();
        (e, e)
    } else {
        let e_max = MAX_EXP_ARG.exp();
        (e_max * (1.0 + (x - MAX_EXP_ARG)), e_max)
    }
}

/// SPICE2-Sperrschichtladung Q_j(v) und -kapazität C_j(v) mit linearer Fortsetzung ab FC*VJ.
pub fn sperrschicht_qc(v: f64, cjo: f64, vj: f64, m: f64, fc: f64) -> (f64, f64) {
    if cjo <= 0.0 {
        return (0.0, 0.0);
    }
    if vj <= 0.0 || m == 0.0 {
        return (cjo * v, cjo);
    }
    let fc_vj = fc * vj;
    if v < fc_vj {
        let arg = (1.0 - v / vj).max(1e-12);
        let c = cjo * arg.powf(-m);
        let q = if (1.0 - m).abs() < 1e-9 {
            -cjo * vj * arg.ln()
        } else {
            cjo * vj * (1.0 - arg.powf(1.0 - m)) / (1.0 - m)
        };
        (q, c)
    } else {
        let one_minus_fc = (1.0 - fc).max(1e-9);
        let f1 = if (1.0 - m).abs() < 1e-9 {
            -vj * one_minus_fc.ln()
        } else {
            (vj / (1.0 - m)) * (1.0 - one_minus_fc.powf(1.0 - m))
        };
        let f2 = one_minus_fc.powf(1.0 + m);
        let f3 = 1.0 - fc * (1.0 + m);
        let c = (cjo / f2) * (f3 + m * v / vj);
        let q = cjo * f1
            + (cjo / f2) * (f3 * (v - fc_vj) + (m / (2.0 * vj)) * (v * v - fc_vj * fc_vj));
        (q, c)
    }
}

/// SPICE2-Diodenmodell (Diode, LED, Z-Diode, Stufe `spice`).
#[derive(Clone, Debug)]
pub struct DiodeSpice {
    pub a: Knoten,
    /// Innerer Anodenknoten hinter RS (gleich `a`, wenn rs == 0)
    pub a_int: Knoten,
    pub k: Knoten,
    pub is: f64,
    pub n: f64,
    pub rs: f64,
    pub cjo: f64,
    pub vj: f64,
    pub m: f64,
    pub fc: f64,
    pub tt: f64,
    pub bv: Option<(f64, f64)>, // (BV, IBV)
    pub grund: String,
}

#[derive(Clone, Copy, Debug)]
pub struct DiodeAuswertung {
    pub id: f64,
    pub gd: f64,
    pub q_ges: f64,
    pub c_j: f64,
    pub c_d: f64,
}

impl DiodeSpice {
    pub fn vte(&self, opt: &SimOptionen) -> f64 {
        self.n * opt.ut()
    }

    pub fn vcrit(&self, opt: &SimOptionen) -> f64 {
        let vte = self.vte(opt);
        vte * (vte / (std::f64::consts::SQRT_2 * self.is)).ln()
    }

    pub fn auswerten(&self, vd: f64, opt: &SimOptionen) -> DiodeAuswertung {
        let vte = self.vte(opt);
        let (evd, devd) = exp_sicher(vd / vte);
        let i_vor = self.is * (evd - 1.0);
        let g_vor = (self.is / vte) * devd;

        let (i_rev, g_rev) = if let Some((bv, ibv)) = self.bv {
            let ibv_eff = (ibv - self.is).max(0.0);
            if ibv_eff > 0.0 {
                let arg = -(vd + bv) / vte;
                if arg > -200.0 {
                    let (er, der) = exp_sicher(arg);
                    (-ibv_eff * er, (ibv_eff / vte) * der)
                } else {
                    (0.0, 0.0)
                }
            } else {
                (0.0, 0.0)
            }
        } else {
            (0.0, 0.0)
        };

        let id = i_vor + i_rev + opt.gmin * vd;
        let gd = g_vor + g_rev + opt.gmin;

        let (q_j, c_j) = sperrschicht_qc(vd, self.cjo, self.vj, self.m, self.fc);
        let q_d = self.tt * i_vor;
        let c_d = self.tt * g_vor;

        DiodeAuswertung {
            id,
            gd,
            q_ges: q_j + q_d,
            c_j,
            c_d,
        }
    }

    pub fn vd_aus_x(&self, x: &[f64]) -> f64 {
        potential(x, self.a_int) - potential(x, self.k)
    }

    pub fn stempel_bei(
        &self,
        x: &[f64],
        vd: f64,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
    ) -> DiodeAuswertung {
        if self.rs > 0.0 {
            let g = 1.0 / self.rs;
            mna.leitwert(self.a, self.a_int, g);
            mna.zweig_strom_skala(self.a, self.a_int, g * (potential(x, self.a) - potential(x, self.a_int)));
        }
        let aw = self.auswerten(vd, opt);
        mna.leitwert(self.a_int, self.k, aw.gd);
        mna.strom(self.a_int, self.k, aw.id - aw.gd * vd);
        mna.zweig_strom_skala(self.a_int, self.k, aw.id);
        aw
    }

    pub fn zustand_text(&self, vd: f64) -> &'static str {
        if let Some((bv, _)) = self.bv {
            if vd <= -0.95 * bv {
                return "durchbruch";
            }
        }
        if vd > 0.0 {
            "leitet"
        } else {
            "sperrt"
        }
    }

    pub fn kleinsignal_json(&self, x: &[f64], opt: &SimOptionen) -> Json {
        let vd = self.vd_aus_x(x);
        let aw = self.auswerten(vd, opt);
        let rd = if aw.gd > 0.0 {
            Some(1.0 / aw.gd + self.rs)
        } else {
            None
        };
        let mut j = obj!(
            "g_d" => aw.gd,
            "r_d" => rd,
            "C_j" => aw.c_j,
            "C_d" => aw.c_d,
            "C_ges" => aw.c_j + aw.c_d
        );
        if self.rs > 0.0 {
            j.set("RS", self.rs);
        }
        j
    }
}

impl GeraeteStempel for DiodeSpice {
    fn modellstufe(&self) -> &'static str {
        "spice"
    }

    fn grund_modellstufe(&self) -> String {
        self.grund.clone()
    }

    fn ist_nichtlinear(&self) -> bool {
        true
    }

    fn stempel_dc(
        &self,
        x: &[f64],
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        _quelle_faktor: f64,
        _quelle_wert_override: Option<f64>,
    ) {
        let vd = self.vd_aus_x(x);
        self.stempel_bei(x, vd, mna, opt);
    }

    fn stempel_dc_nur_rhs(
        &self,
        _mna: &mut MnaSystem,
        _quelle_faktor: f64,
        _quelle_wert_override: Option<f64>,
    ) {
    }

    fn stempel_ac(
        &self,
        op_x: &[f64],
        omega: f64,
        mna: &mut MnaKomplex,
        opt: &SimOptionen,
        _ac_erregung: Option<Komplex>,
    ) {
        if self.rs > 0.0 {
            mna.admittanz(self.a, self.a_int, Komplex::reell(1.0 / self.rs));
        }
        let vd = self.vd_aus_x(op_x);
        let aw = self.auswerten(vd, opt);
        let y = Komplex::neu(aw.gd, omega * (aw.c_j + aw.c_d));
        mna.admittanz(self.a_int, self.k, y);
    }
}

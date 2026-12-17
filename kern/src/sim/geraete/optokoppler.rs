use crate::json::{obj, Json};
use crate::sim::geraete::diode::{exp_sicher, sperrschicht_qc};
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};

/// Gekoppelter Optokoppler mit galvanischer Trennung zwischen Sendediode (A, K)
/// und Fototransistor (C, E) (RECHENWERK.md Abschnitt 5.4 / 12):
/// - Eingangsseite A–K: Shockley-Diodenmodell (IS, N, optional RS, CJO, VJ, M, FC, TT)
/// - Ausgangsseite C–E: gesteuerter Fototransistor I_C = CTR · I_F · tanh(U_CE / U_k) · (1 + U_CE / VAF)
///   mit U_k = U_CE_sat / atanh(0,2) für glatte Sättigung, optionaler Ausgangskapazität C_ce.
/// - Primär- und Sekundärseite bleiben galvanisch getrennt (kein Strompfad zwischen {A,K} und {C,E}).
#[derive(Clone, Debug)]
pub struct OptokopplerGeraet {
    pub a: Knoten,
    pub a_int: Knoten,
    pub k: Knoten,
    pub c: Knoten,
    pub e: Knoten,
    pub is: f64,
    pub n: f64,
    pub rs: f64,
    pub cjo: f64,
    pub vj: f64,
    pub m: f64,
    pub fc: f64,
    pub tt: f64,
    pub ctr: f64,
    pub u_ce_sat: f64,
    pub u_k: f64,
    pub inv_vaf: f64,
    pub c_ce: f64,
    pub grund: String,
}

#[derive(Clone, Copy, Debug)]
pub struct OptokopplerAuswertung {
    pub id: f64,
    pub gd: f64,
    pub i_opt: f64,
    pub i_c: f64,
    pub gm: f64,
    pub gce: f64,
    pub q_led: f64,
    pub c_j: f64,
    pub c_d: f64,
}

impl OptokopplerGeraet {
    #[allow(clippy::too_many_arguments)]
    pub fn neu(
        a: Knoten,
        a_int: Knoten,
        k: Knoten,
        c: Knoten,
        e: Knoten,
        is: f64,
        n: f64,
        rs: f64,
        cjo: f64,
        vj: f64,
        m: f64,
        fc: f64,
        tt: f64,
        ctr: f64,
        u_ce_sat: f64,
        vaf: Option<f64>,
        c_ce: f64,
        grund: String,
    ) -> Self {
        // tanh(0.202732554) = 0.2 -> gleiche Sättigungskonvention wie KomparatorGeraet
        let u_k = if u_ce_sat > 0.0 {
            (u_ce_sat / 0.202_732_554).max(1e-3)
        } else {
            0.05
        };
        Self {
            a,
            a_int,
            k,
            c,
            e,
            is,
            n,
            rs,
            cjo,
            vj,
            m,
            fc,
            tt,
            ctr,
            u_ce_sat,
            u_k,
            inv_vaf: vaf.map_or(0.0, |v| 1.0 / v),
            c_ce,
            grund,
        }
    }

    pub fn vte(&self, opt: &SimOptionen) -> f64 {
        self.n * opt.ut()
    }

    pub fn vcrit(&self, opt: &SimOptionen) -> f64 {
        let vte = self.vte(opt);
        vte * (vte / (std::f64::consts::SQRT_2 * self.is)).ln()
    }

    pub fn spannungen_aus_x(&self, x: &[f64]) -> (f64, f64) {
        let vd = potential(x, self.a_int) - potential(x, self.k);
        let uce = potential(x, self.c) - potential(x, self.e);
        (vd, uce)
    }

    pub fn auswerten(&self, vd: f64, uce: f64, opt: &SimOptionen) -> OptokopplerAuswertung {
        let vte = self.vte(opt);
        let (evd, devd) = exp_sicher(vd / vte);
        let i_vor = self.is * (evd - 1.0);
        let g_vor = (self.is / vte) * devd;

        let id = i_vor + opt.gmin * vd;
        let gd = g_vor + opt.gmin;

        let (q_j, c_j) = sperrschicht_qc(vd, self.cjo, self.vj, self.m, self.fc);
        let q_d = self.tt * i_vor;
        let c_d = self.tt * g_vor;

        let (i_opt, g_opt) = if vd > 0.0 { (i_vor, g_vor) } else { (0.0, 0.0) };

        let zc = (uce / self.u_k).clamp(-80.0, 80.0);
        let th = zc.tanh();
        let dth_duce = (1.0 - th * th) / self.u_k;

        let (ea, dea) = if uce > 0.0 && self.inv_vaf > 0.0 {
            (1.0 + uce * self.inv_vaf, self.inv_vaf)
        } else {
            (1.0, 0.0)
        };

        let i_c = self.ctr * i_opt * th * ea + opt.gmin * uce;
        let gm = self.ctr * g_opt * th * ea;
        let gce = self.ctr * i_opt * (dth_duce * ea + th * dea) + opt.gmin;

        OptokopplerAuswertung {
            id,
            gd,
            i_opt,
            i_c,
            gm,
            gce,
            q_led: q_j + q_d,
            c_j,
            c_d,
        }
    }

    pub fn stempel_bei(
        &self,
        vd: f64,
        uce: f64,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        x: &[f64],
    ) -> OptokopplerAuswertung {
        if self.rs > 0.0 {
            let g_rs = 1.0 / self.rs;
            mna.leitwert(self.a, self.a_int, g_rs);
            let i_rs = (potential(x, self.a) - potential(x, self.a_int)) * g_rs;
            mna.zweig_strom_skala(self.a, self.a_int, i_rs);
        }
        let aw = self.auswerten(vd, uce, opt);
        mna.leitwert(self.a_int, self.k, aw.gd);
        mna.strom(self.a_int, self.k, aw.id - aw.gd * vd);
        mna.zweig_strom_skala(self.a_int, self.k, aw.id);

        mna.leitwert(self.c, self.e, aw.gce);
        mna.vccs(self.c, self.e, self.a_int, self.k, aw.gm);
        let i_eq = aw.i_c - aw.gce * uce - aw.gm * vd;
        mna.strom(self.c, self.e, i_eq);
        mna.zweig_strom_skala(self.c, self.e, aw.i_c);
        aw
    }

    pub fn zustand_text(&self, x: &[f64], opt: &SimOptionen) -> &'static str {
        let (vd, uce) = self.spannungen_aus_x(x);
        let aw = self.auswerten(vd, uce, opt);
        if aw.i_opt < 1e-6 {
            "sperrend"
        } else if uce < 1.5 * self.u_k {
            "saettigung"
        } else {
            "aktiv"
        }
    }

    pub fn kleinsignal_json(&self, x: &[f64], opt: &SimOptionen) -> Json {
        let (vd, uce) = self.spannungen_aus_x(x);
        let aw = self.auswerten(vd, uce, opt);
        obj!(
            "CTR" => self.ctr,
            "g_d" => aw.gd,
            "g_m" => aw.gm,
            "g_ce" => aw.gce,
            "C_led" => aw.c_j + aw.c_d,
            "C_ce" => self.c_ce
        )
    }
}

impl GeraeteStempel for OptokopplerGeraet {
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
        let (vd, uce) = self.spannungen_aus_x(x);
        self.stempel_bei(vd, uce, mna, opt, x);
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
        let (vd, uce) = self.spannungen_aus_x(op_x);
        let aw = self.auswerten(vd, uce, opt);
        mna.admittanz(
            self.a_int,
            self.k,
            Komplex::neu(aw.gd, omega * (aw.c_j + aw.c_d)),
        );
        mna.admittanz(self.c, self.e, Komplex::neu(aw.gce, omega * self.c_ce));
        mna.vccs(self.c, self.e, self.a_int, self.k, Komplex::reell(aw.gm));
    }
}

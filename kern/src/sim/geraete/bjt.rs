use crate::json::{obj, Json};
use crate::sim::geraete::diode::{exp_sicher, sperrschicht_qc};
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};

/// SPICE2-Gummel-Poon-Bipolartransistor (NPN und PNP, Stufe `spice`).
#[derive(Clone, Debug)]
pub struct BjtSpice {
    pub b: Knoten,
    pub c: Knoten,
    pub e: Knoten,
    pub b_int: Knoten,
    pub c_int: Knoten,
    pub e_int: Knoten,
    /// +1.0 für NPN, −1.0 für PNP
    pub pol: f64,
    pub is: f64,
    pub bf: f64,
    pub inv_br: f64,
    pub nf: f64,
    pub nr: f64,
    pub inv_vaf: f64,
    pub inv_var: f64,
    pub inv_ikf: f64,
    pub inv_ikr: f64,
    pub ise: f64,
    pub ne: f64,
    pub isc: f64,
    pub nc: f64,
    pub rb: f64,
    pub rc: f64,
    pub re: f64,
    pub cje: f64,
    pub vje: f64,
    pub mje: f64,
    pub cjc: f64,
    pub vjc: f64,
    pub mjc: f64,
    pub tf: f64,
    pub tr: f64,
    pub grund: String,
}

#[derive(Clone, Copy, Debug)]
pub struct BjtAuswertung {
    /// Ströme in NPN-Vorzeichen (für PNP mit pol multiplizieren)
    pub i_be: f64,
    pub i_bc: f64,
    pub i_ct: f64,
    pub i_b: f64,
    pub i_c: f64,
    pub g_pi: f64,
    pub g_mu: f64,
    pub d_ict_dvbe: f64,
    pub d_ict_dvbc: f64,
    pub q_be: f64,
    pub c_be: f64,
    /// Kreuzkapazität ∂Q_BE/∂u_BC (durch Early-Effekt / Hochstromfaktor q_b)
    pub c_be_bc: f64,
    pub q_bc: f64,
    pub c_bc: f64,
}

impl BjtSpice {
    pub fn vcrit_f(&self, opt: &SimOptionen) -> f64 {
        let vt = self.nf * opt.ut();
        vt * (vt / (std::f64::consts::SQRT_2 * self.is)).ln()
    }

    pub fn vcrit_r(&self, opt: &SimOptionen) -> f64 {
        let vt = self.nr * opt.ut();
        vt * (vt / (std::f64::consts::SQRT_2 * self.is)).ln()
    }

    pub fn spannungen_aus_x(&self, x: &[f64]) -> (f64, f64) {
        let vb = potential(x, self.b_int);
        let vc = potential(x, self.c_int);
        let ve = potential(x, self.e_int);
        (self.pol * (vb - ve), self.pol * (vb - vc))
    }

    pub fn auswerten(&self, vbe: f64, vbc: f64, opt: &SimOptionen) -> BjtAuswertung {
        let ut = opt.ut();
        let vt_f = self.nf * ut;
        let vt_r = self.nr * ut;

        let (ef, def) = exp_sicher(vbe / vt_f);
        let (er, der) = exp_sicher(vbc / vt_r);
        let i_f = self.is * (ef - 1.0);
        let g_f = (self.is / vt_f) * def;
        let i_r = self.is * (er - 1.0);
        let g_r = (self.is / vt_r) * der;

        // Basis-Ladungsfaktor q_b (Early-Effekt + Hochstrominjektion)
        let denom_raw = 1.0 - vbc * self.inv_vaf - vbe * self.inv_var;
        let (q1, dq1_dvbe, dq1_dvbc) = if denom_raw > 1e-6 {
            let q1 = 1.0 / denom_raw;
            (q1, q1 * q1 * self.inv_var, q1 * q1 * self.inv_vaf)
        } else {
            (1e6, 0.0, 0.0)
        };

        let (q_b, dqb_dvbe, dqb_dvbc) = if self.inv_ikf == 0.0 && self.inv_ikr == 0.0 {
            (q1, dq1_dvbe, dq1_dvbc)
        } else {
            let q2 = i_f * self.inv_ikf + i_r * self.inv_ikr;
            let dq2_dvbe = g_f * self.inv_ikf;
            let dq2_dvbc = g_r * self.inv_ikr;
            let arg = (1.0 + 4.0 * q2).max(1e-12);
            let sq = arg.sqrt();
            let q_b = 0.5 * q1 * (1.0 + sq);
            let dqb_dvbe = 0.5 * dq1_dvbe * (1.0 + sq) + q1 * dq2_dvbe / sq;
            let dqb_dvbc = 0.5 * dq1_dvbc * (1.0 + sq) + q1 * dq2_dvbc / sq;
            (q_b, dqb_dvbe, dqb_dvbc)
        };

        // Nichtideale Rekombinationsströme
        let (i_be_n, g_be_n) = if self.ise > 0.0 {
            let vt_ne = self.ne * ut;
            let (e, de) = exp_sicher(vbe / vt_ne);
            (self.ise * (e - 1.0), (self.ise / vt_ne) * de)
        } else {
            (0.0, 0.0)
        };
        let (i_bc_n, g_bc_n) = if self.isc > 0.0 {
            let vt_nc = self.nc * ut;
            let (e, de) = exp_sicher(vbc / vt_nc);
            (self.isc * (e - 1.0), (self.isc / vt_nc) * de)
        } else {
            (0.0, 0.0)
        };

        let i_be = i_f / self.bf + i_be_n + opt.gmin * vbe;
        let g_pi = g_f / self.bf + g_be_n + opt.gmin;

        let i_bc = i_r * self.inv_br + i_bc_n + opt.gmin * vbc;
        let g_mu = g_r * self.inv_br + g_bc_n + opt.gmin;

        let i_diff = i_f - i_r;
        let i_ct = i_diff / q_b;
        let inv_qb2 = 1.0 / (q_b * q_b);
        let d_ict_dvbe = (g_f * q_b - i_diff * dqb_dvbe) * inv_qb2;
        let d_ict_dvbc = (-g_r * q_b - i_diff * dqb_dvbc) * inv_qb2;

        let i_b = i_be + i_bc;
        let i_c = i_ct - i_bc;

        // Sperrschicht- und Diffusionskapazitäten (FC = 0,5 Standard-Übergang)
        // Q_BE = TF · (I_f / q_b) + Q_jE(u_BE), Q_BC = TR · I_r + Q_jC(u_BC)
        let (q_je, c_je) = sperrschicht_qc(vbe, self.cje, self.vje, self.mje, 0.5);
        let (q_jc, c_jc) = sperrschicht_qc(vbc, self.cjc, self.vjc, self.mjc, 0.5);
        let q_be = q_je + self.tf * (i_f / q_b);
        let c_be = c_je + self.tf * (g_f * q_b - i_f * dqb_dvbe) * inv_qb2;
        let c_be_bc = self.tf * (-i_f * dqb_dvbc) * inv_qb2;
        let q_bc = q_jc + self.tr * i_r;
        let c_bc = c_jc + self.tr * g_r;

        BjtAuswertung {
            i_be,
            i_bc,
            i_ct,
            i_b,
            i_c,
            g_pi,
            g_mu,
            d_ict_dvbe,
            d_ict_dvbc,
            q_be,
            c_be,
            c_be_bc,
            q_bc,
            c_bc,
        }
    }

    pub fn stempel_bei(
        &self,
        x: &[f64],
        vbe: f64,
        vbc: f64,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
    ) -> BjtAuswertung {
        if self.rb > 0.0 {
            let g = 1.0 / self.rb;
            mna.leitwert(self.b, self.b_int, g);
            mna.zweig_strom_skala(self.b, self.b_int, g * (potential(x, self.b) - potential(x, self.b_int)));
        }
        if self.rc > 0.0 {
            let g = 1.0 / self.rc;
            mna.leitwert(self.c, self.c_int, g);
            mna.zweig_strom_skala(self.c, self.c_int, g * (potential(x, self.c) - potential(x, self.c_int)));
        }
        if self.re > 0.0 {
            let g = 1.0 / self.re;
            mna.leitwert(self.e, self.e_int, g);
            mna.zweig_strom_skala(self.e, self.e_int, g * (potential(x, self.e) - potential(x, self.e_int)));
        }
        let aw = self.auswerten(vbe, vbc, opt);

        // Basis-Emitter-Diodenzweig
        mna.leitwert(self.b_int, self.e_int, aw.g_pi);
        mna.strom(
            self.b_int,
            self.e_int,
            self.pol * (aw.i_be - aw.g_pi * vbe),
        );
        mna.zweig_strom_skala(self.b_int, self.e_int, aw.i_be);

        // Basis-Kollektor-Diodenzweig
        mna.leitwert(self.b_int, self.c_int, aw.g_mu);
        mna.strom(
            self.b_int,
            self.c_int,
            self.pol * (aw.i_bc - aw.g_mu * vbc),
        );
        mna.zweig_strom_skala(self.b_int, self.c_int, aw.i_bc);

        // Transportstrom i_ct von C' nach E'
        mna.vccs(
            self.c_int,
            self.e_int,
            self.b_int,
            self.e_int,
            aw.d_ict_dvbe,
        );
        mna.vccs(
            self.c_int,
            self.e_int,
            self.b_int,
            self.c_int,
            aw.d_ict_dvbc,
        );
        mna.strom(
            self.c_int,
            self.e_int,
            self.pol * (aw.i_ct - aw.d_ict_dvbe * vbe - aw.d_ict_dvbc * vbc),
        );
        mna.zweig_strom_skala(self.c_int, self.e_int, aw.i_ct);

        aw
    }

    pub fn zustand_text(&self, vbe: f64, vbc: f64) -> &'static str {
        if vbe > 0.3 && vbc > 0.3 {
            "gesaettigt"
        } else if vbe > 0.3 {
            "aktiv"
        } else {
            "aus"
        }
    }

    pub fn kleinsignal_json(&self, x: &[f64], opt: &SimOptionen) -> Json {
        let (vbe, vbc) = self.spannungen_aus_x(x);
        let aw = self.auswerten(vbe, vbc, opt);
        let r_pi = if aw.g_pi > 0.0 {
            Some(1.0 / aw.g_pi)
        } else {
            None
        };
        let g_o = -aw.d_ict_dvbc + aw.g_mu;
        obj!(
            "g_m" => aw.d_ict_dvbe,
            "g_pi" => aw.g_pi,
            "r_pi" => r_pi,
            "g_mu" => aw.g_mu,
            "g_o" => g_o,
            "C_be" => aw.c_be,
            "C_bc" => aw.c_bc
        )
    }
}

impl GeraeteStempel for BjtSpice {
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
        let (vbe, vbc) = self.spannungen_aus_x(x);
        self.stempel_bei(x, vbe, vbc, mna, opt);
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
        if self.rb > 0.0 {
            mna.admittanz(self.b, self.b_int, Komplex::reell(1.0 / self.rb));
        }
        if self.rc > 0.0 {
            mna.admittanz(self.c, self.c_int, Komplex::reell(1.0 / self.rc));
        }
        if self.re > 0.0 {
            mna.admittanz(self.e, self.e_int, Komplex::reell(1.0 / self.re));
        }
        let (vbe, vbc) = self.spannungen_aus_x(op_x);
        let aw = self.auswerten(vbe, vbc, opt);

        mna.admittanz(self.b_int, self.e_int, Komplex::neu(aw.g_pi, omega * aw.c_be));
        if aw.c_be_bc != 0.0 {
            mna.vccs(
                self.b_int,
                self.e_int,
                self.b_int,
                self.c_int,
                Komplex::neu(0.0, omega * aw.c_be_bc),
            );
        }
        mna.admittanz(self.b_int, self.c_int, Komplex::neu(aw.g_mu, omega * aw.c_bc));
        mna.vccs(
            self.c_int,
            self.e_int,
            self.b_int,
            self.e_int,
            Komplex::reell(aw.d_ict_dvbe),
        );
        mna.vccs(
            self.c_int,
            self.e_int,
            self.b_int,
            self.c_int,
            Komplex::reell(aw.d_ict_dvbc),
        );
    }
}

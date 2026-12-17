use crate::json::{obj, Json};
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};

/// SPICE2 MOSFET Level 1 (Shichman-Hodges, W/L in KP enthalten, Stufe `spice`).
#[derive(Clone, Debug)]
pub struct MosSpice {
    pub g: Knoten,
    pub d: Knoten,
    pub s: Knoten,
    pub d_int: Knoten,
    pub s_int: Knoten,
    /// +1.0 für NMOS, −1.0 für PMOS
    pub pol: f64,
    /// Schwellspannung wie im Datenblatt (bei Enhancement-PMOS negativ)
    pub vto: f64,
    pub kp: f64,
    pub lambda: f64,
    pub rd: f64,
    pub rs: f64,
    pub cgso: f64,
    pub cgdo: f64,
    pub cbd: f64,
    pub cbs: f64,
    pub grund: String,
}

#[derive(Clone, Copy, Debug)]
pub struct MosAuswertung {
    /// Drain-Source-Strom in NMOS-Zählrichtung (bei PMOS mit pol multiplizieren)
    pub i_ds: f64,
    pub gm: f64,
    pub gds: f64,
    /// +1 normal (vds >= 0), −1 invertiert (vds < 0)
    pub modus: f64,
    pub bereich: &'static str,
}

impl MosSpice {
    pub fn vto_eff(&self) -> f64 {
        self.pol * self.vto
    }

    pub fn spannungen_aus_x(&self, x: &[f64]) -> (f64, f64) {
        let vg = potential(x, self.g);
        let vd = potential(x, self.d_int);
        let vs = potential(x, self.s_int);
        (self.pol * (vg - vs), self.pol * (vd - vs))
    }

    pub fn auswerten(&self, vgs: f64, vds: f64, opt: &SimOptionen) -> MosAuswertung {
        let (modus, vgs_e, vds_e) = if vds >= 0.0 {
            (1.0, vgs, vds)
        } else {
            (-1.0, vgs - vds, -vds)
        };
        let von = self.vto_eff();
        let vov = vgs_e - von;
        let (id, gm, gds, bereich) = if vov <= 0.0 {
            (0.0, 0.0, 0.0, "aus")
        } else if vds_e < vov {
            let f_lam = 1.0 + self.lambda * vds_e;
            let id = self.kp * (vov - 0.5 * vds_e) * vds_e * f_lam;
            let gm = self.kp * vds_e * f_lam;
            let gds = self.kp
                * ((vov - vds_e) * f_lam + self.lambda * (vov - 0.5 * vds_e) * vds_e);
            (id, gm, gds, "triode")
        } else {
            let f_lam = 1.0 + self.lambda * vds_e;
            let id = 0.5 * self.kp * vov * vov * f_lam;
            let gm = self.kp * vov * f_lam;
            let gds = 0.5 * self.kp * vov * vov * self.lambda;
            (id, gm, gds, "saettigung")
        };
        MosAuswertung {
            i_ds: modus * id + opt.gmin * vds,
            gm,
            gds: gds + opt.gmin,
            modus,
            bereich,
        }
    }

    pub fn stempel_bei(
        &self,
        x: &[f64],
        vgs: f64,
        vds: f64,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
    ) -> MosAuswertung {
        if self.rd > 0.0 {
            let g = 1.0 / self.rd;
            mna.leitwert(self.d, self.d_int, g);
            mna.zweig_strom_skala(self.d, self.d_int, g * (potential(x, self.d) - potential(x, self.d_int)));
        }
        if self.rs > 0.0 {
            let g = 1.0 / self.rs;
            mna.leitwert(self.s, self.s_int, g);
            mna.zweig_strom_skala(self.s, self.s_int, g * (potential(x, self.s) - potential(x, self.s_int)));
        }
        let aw = self.auswerten(vgs, vds, opt);
        mna.leitwert(self.d_int, self.s_int, aw.gds);
        if aw.modus >= 0.0 {
            mna.vccs(self.d_int, self.s_int, self.g, self.s_int, aw.gm);
            let i_eq = aw.i_ds - aw.gm * vgs - aw.gds * vds;
            mna.strom(self.d_int, self.s_int, self.pol * i_eq);
        } else {
            // Invertierter Betrieb: di_ds = -gm * d(vG - vD') + gds * d(vD' - vS')
            let vgd = vgs - vds;
            mna.vccs(self.d_int, self.s_int, self.g, self.d_int, -aw.gm);
            let i_eq = aw.i_ds + aw.gm * vgd - aw.gds * vds;
            mna.strom(self.d_int, self.s_int, self.pol * i_eq);
        }
        mna.zweig_strom_skala(self.d_int, self.s_int, aw.i_ds);
        aw
    }

    pub fn kleinsignal_json(&self, x: &[f64], opt: &SimOptionen) -> Json {
        let (vgs, vds) = self.spannungen_aus_x(x);
        let aw = self.auswerten(vgs, vds, opt);
        obj!(
            "g_m" => aw.gm,
            "g_ds" => aw.gds,
            "C_gs" => self.cgso,
            "C_gd" => self.cgdo,
            "C_ds" => self.cbd
        )
    }
}

impl GeraeteStempel for MosSpice {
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
        let (vgs, vds) = self.spannungen_aus_x(x);
        self.stempel_bei(x, vgs, vds, mna, opt);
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
        if self.rd > 0.0 {
            mna.admittanz(self.d, self.d_int, Komplex::reell(1.0 / self.rd));
        }
        if self.rs > 0.0 {
            mna.admittanz(self.s, self.s_int, Komplex::reell(1.0 / self.rs));
        }
        let (vgs, vds) = self.spannungen_aus_x(op_x);
        let aw = self.auswerten(vgs, vds, opt);
        mna.admittanz(
            self.d_int,
            self.s_int,
            Komplex::neu(aw.gds, omega * self.cbd),
        );
        if aw.modus >= 0.0 {
            mna.vccs(self.d_int, self.s_int, self.g, self.s_int, Komplex::reell(aw.gm));
        } else {
            mna.vccs(self.d_int, self.s_int, self.g, self.d_int, Komplex::reell(-aw.gm));
        }
        if self.cgso > 0.0 {
            mna.admittanz(self.g, self.s_int, Komplex::neu(0.0, omega * self.cgso));
        }
        if self.cgdo > 0.0 {
            mna.admittanz(self.g, self.d_int, Komplex::neu(0.0, omega * self.cgdo));
        }
    }
}

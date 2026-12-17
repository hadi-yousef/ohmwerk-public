use crate::json::{obj, Json};
use crate::sim::geraete::logik::{
    hermite_vers, stempel_ruhestrom, AusgangsFlanke, AusgangsStufe, LogikSchwelle, HERMITE_10_90,
};
use crate::sim::lu::Komplex;
use crate::sim::mna::{
    potential, potential_komplex, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen,
};

pub const ZAEHLER_PINS: [&str; 16] = [
    "Q1n", "Q2n", "Q3n", "Q4n", "Q5n", "DATA", "CLK", "RST", "PE", "JAM1", "JAM2", "JAM3", "JAM4",
    "JAM5", "VDD", "VSS",
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ZaehlerEreignis {
    Keine,
    Intern,
    Zustand { text: String, sofort: bool },
}

/// 5-stufiger voreinstellbarer Johnson-Zähler nach TI CD4018B (SCHS028C, Fig. 1, S. 2):
/// - Schmitt-Trigger am Takteingang `CLK` (`U_T-`, `U_T+`)
/// - Anti-Lock-Verknüpfung `D3 = Q2 ∧ (Q1 ∨ Q3)`
/// - Asynchrones Active-High `RST` (höchste Priorität) und `PE`/`JAM1..JAM5`
/// - Invertierte gepufferte Ausgänge `Q1n..Q5n` (`Q̄_k = ¬Q_k`)
/// - Teilerverhältnis entsteht ausschließlich durch äußere Verdrahtung auf `DATA`.
#[derive(Clone, Debug)]
pub struct ZaehlerGeraet {
    pub aus_qn: [Knoten; 5],
    pub data: Option<Knoten>,
    pub clk: Option<Knoten>,
    pub rst: Option<Knoten>,
    pub pe: Option<Knoten>,
    pub jam: [Option<Knoten>; 5],
    pub vdd: Knoten,
    pub vss: Knoten,
    pub schwelle: LogikSchwelle,
    pub ausgang: AusgangsStufe,
    pub g_ein: f64,
    pub c_ein: f64,
    pub i_ruhe: f64,
    pub t_plh: f64,
    pub t_phl: f64,
    pub t_p_rst: f64,
    pub t_flanke_lh: f64,
    pub t_flanke_hl: f64,
    /// Innere Flipflop-Zustände Q1..Q5 (Ausgänge sind Q̄_k = !q[k]).
    pub q: [bool; 5],
    pub clk_high: bool,
    pub rst_high: bool,
    pub pe_high: bool,
    pub flanken: [AusgangsFlanke; 5],
    pub grund: String,
}

impl ZaehlerGeraet {
    #[allow(clippy::too_many_arguments)]
    pub fn neu(
        aus_qn: [Knoten; 5],
        data: Option<Knoten>,
        clk: Option<Knoten>,
        rst: Option<Knoten>,
        pe: Option<Knoten>,
        jam: [Option<Knoten>; 5],
        vdd: Knoten,
        vss: Knoten,
        schwelle: LogikSchwelle,
        ausgang: AusgangsStufe,
        g_ein: f64,
        c_ein: f64,
        i_ruhe: f64,
        t_plh: f64,
        t_phl: f64,
        t_p_rst: f64,
        t_r: f64,
        t_f: f64,
        q_start: [bool; 5],
        grund: String,
    ) -> Self {
        let t_flanke_lh = if t_r > 0.0 { t_r / HERMITE_10_90 } else { 0.0 };
        let t_flanke_hl = if t_f > 0.0 { t_f / HERMITE_10_90 } else { 0.0 };
        let flanken = std::array::from_fn(|k| {
            AusgangsFlanke::fest(if !q_start[k] { 1.0 } else { 0.0 })
        });
        Self {
            aus_qn,
            data,
            clk,
            rst,
            pe,
            jam,
            vdd,
            vss,
            schwelle,
            ausgang,
            g_ein: g_ein.max(0.0),
            c_ein: c_ein.max(0.0),
            i_ruhe: i_ruhe.max(0.0),
            t_plh: t_plh.max(0.0),
            t_phl: t_phl.max(0.0),
            t_p_rst: t_p_rst.max(0.0),
            t_flanke_lh,
            t_flanke_hl,
            q: q_start,
            clk_high: false,
            rst_high: false,
            pe_high: false,
            flanken,
            grund,
        }
    }

    pub fn eingang_knoten(&self) -> [Option<Knoten>; 9] {
        [
            self.data,
            self.clk,
            self.rst,
            self.pe,
            self.jam[0],
            self.jam[1],
            self.jam[2],
            self.jam[3],
            self.jam[4],
        ]
    }

    pub fn zustand_text(&self) -> String {
        self.q.iter().map(|&b| if b { '1' } else { '0' }).collect()
    }

    /// Wertet den nächsten Zustand nach TI CD4018B Fig. 1 aus.
    /// Bei `nur_async == true` (DC-Arbeitspunkt / t=0-Initialisierung) wird kein Taktimpuls
    /// ausgelöst, aber `RST`/`PE` wirken und `clk_high` synchronisiert auf den Anfangspegel.
    pub fn berechne_uebergang(
        &self,
        x: &[f64],
        nur_async: bool,
    ) -> ([bool; 5], bool, bool, bool, bool) {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        if v_dd < 0.5 {
            return (self.q, self.clk_high, self.rst_high, self.pe_high, false);
        }
        let (u_m, du, _, _) = self.schwelle.auswerten(v_dd);
        let u_t_minus = u_m - du;
        let u_t_plus = u_m + du;
        let eps_m = if nur_async { 0.0 } else { 1e-3 * du };

        let lese = |ok: Option<Knoten>| ok.map_or(0.0, |k| potential(x, k) - v_vss);
        let u_rst = lese(self.rst);
        let u_pe = lese(self.pe);
        let u_clk = lese(self.clk);
        let u_data = lese(self.data);

        let rst_neu = if self.rst_high {
            u_rst > u_m - eps_m
        } else {
            u_rst > u_m + eps_m
        };
        let pe_neu = if self.pe_high {
            u_pe > u_m - eps_m
        } else {
            u_pe > u_m + eps_m
        };
        let clk_neu = if nur_async {
            u_clk >= u_m
        } else if self.clk_high {
            u_clk >= u_t_minus
        } else {
            u_clk >= u_t_plus
        };

        let steigende_flanke = !nur_async && !self.clk_high && clk_neu;

        let (q_neu, war_async) = if rst_neu {
            ([false; 5], true)
        } else if pe_neu {
            let mut j = [false; 5];
            for k in 0..5 {
                j[k] = lese(self.jam[k]) > u_m;
            }
            (j, true)
        } else if steigende_flanke {
            let d1 = u_data > u_m;
            let q = self.q;
            // TI CD4018B (SCHS028C), Fig. 1, S. 2: D3 = NOR(Q̄2, AND(Q̄1, Q̄3)) = Q2 ∧ (Q1 ∨ Q3)
            let d3 = q[1] && (q[0] || q[2]);
            ([d1, q[0], d3, q[2], q[3]], false)
        } else {
            (self.q, false)
        };

        (q_neu, clk_neu, rst_neu, pe_neu, war_async)
    }

    pub fn setze_zustand_dc(&mut self, q: [bool; 5], clk_high: bool, rst_high: bool, pe_high: bool) {
        self.q = q;
        self.clk_high = clk_high;
        self.rst_high = rst_high;
        self.pe_high = pe_high;
        for k in 0..5 {
            self.flanken[k] = AusgangsFlanke::fest(if !q[k] { 1.0 } else { 0.0 });
        }
    }

    /// Synchronisiert nach `t = 0` die Schmitt-Trigger- und Steuerpegel ohne falsche Taktflanke.
    pub fn sync_nach_t0(&mut self, x: &[f64]) {
        let (q_neu, clk_neu, rst_neu, pe_neu, _) = self.berechne_uebergang(x, true);
        self.setze_zustand_dc(q_neu, clk_neu, rst_neu, pe_neu);
    }

    pub fn ereignis_pruefen(&self, x: &[f64]) -> bool {
        let (q_neu, clk_neu, rst_neu, pe_neu, _) = self.berechne_uebergang(x, false);
        q_neu != self.q
            || clk_neu != self.clk_high
            || rst_neu != self.rst_high
            || pe_neu != self.pe_high
    }

    pub fn anwenden_ereignis(&mut self, t_ev: f64, x: &[f64]) -> ZaehlerEreignis {
        let (q_neu, clk_neu, rst_neu, pe_neu, war_async) = self.berechne_uebergang(x, false);
        let intern_geaendert =
            clk_neu != self.clk_high || rst_neu != self.rst_high || pe_neu != self.pe_high;
        let q_geaendert = q_neu != self.q;
        if !intern_geaendert && !q_geaendert {
            return ZaehlerEreignis::Keine;
        }
        self.clk_high = clk_neu;
        self.rst_high = rst_neu;
        self.pe_high = pe_neu;
        if !q_geaendert {
            return ZaehlerEreignis::Intern;
        }
        self.q = q_neu;
        let mut sofort_irgendwo = false;
        for k in 0..5 {
            let y_neu = if !q_neu[k] { 1.0 } else { 0.0 };
            if (y_neu - self.flanken[k].y_ziel).abs() > 1e-12 {
                let (t_pd, t_fl) = if y_neu > 0.5 {
                    (
                        if war_async { self.t_p_rst } else { self.t_plh },
                        self.t_flanke_lh,
                    )
                } else {
                    (
                        if war_async { self.t_p_rst } else { self.t_phl },
                        self.t_flanke_hl,
                    )
                };
                self.flanken[k].planen(t_ev, y_neu, t_pd, t_fl);
                if t_pd <= 0.0 && t_fl <= 0.0 {
                    sofort_irgendwo = true;
                }
            }
        }
        ZaehlerEreignis::Zustand {
            text: self.zustand_text(),
            sofort: sofort_irgendwo,
        }
    }

    pub fn aktualisiere_flanken(&mut self, t: f64) {
        for fl in &mut self.flanken {
            fl.y_aktuell = fl.wert_bei(t);
        }
    }

    pub fn naechster_bruchpunkt(&self, t: f64, eps: f64) -> Option<f64> {
        let mut best: Option<f64> = None;
        for fl in &self.flanken {
            if let Some(tb) = fl.naechster_bruchpunkt(t, eps) {
                best = Some(best.map_or(tb, |b| b.min(tb)));
            }
        }
        best
    }

    pub fn max_schritt(&self, t: f64, eps: f64) -> Option<f64> {
        let mut best: Option<f64> = None;
        for fl in &self.flanken {
            if let Some(ms) = fl.max_schritt(t, eps) {
                best = Some(best.map_or(ms, |b| b.min(ms)));
            }
        }
        best
    }

    /// Pinströme in kanonischer Reihenfolge `ZAEHLER_PINS` (`Σ I_pin = 0` exakt).
    pub fn pin_stroeme(&self, x: &[f64]) -> Vec<f64> {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        let (hv, _) = hermite_vers(v_dd);
        let i_q = self.i_ruhe * hv;

        let mut i_vdd = i_q;
        let mut i_vss = -i_q;
        let mut alle = Vec::with_capacity(16);

        for k in 0..5 {
            let u_y = potential(x, self.aus_qn[k]) - v_vss;
            let y = self.flanken[k].y_aktuell.clamp(0.0, 1.0);
            let (ih, il) = self.ausgang.stroeme(y, v_dd, u_y);
            i_vdd += ih;
            i_vss -= il;
            alle.push(il - ih);
        }

        for opt_k in self.eingang_knoten() {
            if let Some(ek) = opt_k {
                let u = potential(x, ek) - v_vss;
                let ig = self.g_ein * u;
                i_vss -= ig;
                alle.push(ig);
            } else {
                alle.push(0.0);
            }
        }

        alle.push(i_vdd);
        alle.push(i_vss);
        alle
    }

    pub fn kleinsignal_json(&self) -> Json {
        obj!(
            "q" => self.zustand_text(),
            "clk_high" => self.clk_high,
            "R_OH" => self.ausgang.r_oh,
            "R_OL" => self.ausgang.r_ol
        )
    }

    pub fn ac_pin_stroeme(&self, op_x: &[f64], xc: &[Komplex], omega: f64) -> Vec<Komplex> {
        let vk = |k| potential_komplex(xc, k);
        let v_vss_op = potential(op_x, self.vss);
        let v_dd_op = potential(op_x, self.vdd) - v_vss_op;
        let (_, dhv) = hermite_vers(v_dd_op);

        let dv_vss = vk(self.vss);
        let dv_dd = vk(self.vdd) - dv_vss;
        let du_dh = self.ausgang.u_drop_h * dhv;
        let du_dl = self.ausgang.u_drop_l * dhv;

        let mut i_vdd = dv_dd * Komplex::reell(self.i_ruhe * dhv);
        let mut i_vss = -i_vdd;
        let mut alle = Vec::with_capacity(16);

        for k in 0..5 {
            let du_y = vk(self.aus_qn[k]) - dv_vss;
            let y = self.flanken[k].y_aktuell.clamp(0.0, 1.0);
            let (gh, _, gl, _) = self.ausgang.g_und_dg(y);
            let ih = dv_dd * Komplex::reell(gh * (1.0 - du_dh)) - du_y * Komplex::reell(gh);
            let il = dv_dd * Komplex::reell(-gl * du_dl) + du_y * Komplex::reell(gl);
            i_vdd = i_vdd + ih;
            i_vss = i_vss - il;
            alle.push(il - ih);
        }

        let y_ein = Komplex::neu(self.g_ein, omega * self.c_ein);
        for opt_k in self.eingang_knoten() {
            if let Some(ek) = opt_k {
                let ig = (vk(ek) - dv_vss) * y_ein;
                i_vss = i_vss - ig;
                alle.push(ig);
            } else {
                alle.push(Komplex::NULL);
            }
        }

        alle.push(i_vdd);
        alle.push(i_vss);
        alle
    }
}

impl GeraeteStempel for ZaehlerGeraet {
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
        _opt: &SimOptionen,
        _quelle_faktor: f64,
        _quelle_wert_override: Option<f64>,
    ) {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;

        for k in 0..5 {
            let u_y = potential(x, self.aus_qn[k]) - v_vss;
            let y = self.flanken[k].y_aktuell.clamp(0.0, 1.0);
            self.ausgang.stempel(
                self.vdd,
                self.vss,
                self.aus_qn[k],
                y,
                v_dd,
                u_y,
                0.0,
                &[],
                mna,
            );
        }

        if self.g_ein > 0.0 {
            for opt_k in self.eingang_knoten() {
                if let Some(ek) = opt_k {
                    mna.leitwert(ek, self.vss, self.g_ein);
                    let u = potential(x, ek) - v_vss;
                    mna.zweig_strom_skala(ek, self.vss, self.g_ein * u);
                }
            }
        }

        stempel_ruhestrom(self.vdd, self.vss, v_dd, self.i_ruhe, mna);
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
        _opt: &SimOptionen,
        _ac_erregung: Option<Komplex>,
    ) {
        let v_vss = potential(op_x, self.vss);
        let v_dd = potential(op_x, self.vdd) - v_vss;
        let (_, dhv) = hermite_vers(v_dd);

        for k in 0..5 {
            let u_y = potential(op_x, self.aus_qn[k]) - v_vss;
            let y = self.flanken[k].y_aktuell.clamp(0.0, 1.0);
            self.ausgang.stempel_ac(
                self.vdd,
                self.vss,
                self.aus_qn[k],
                y,
                v_dd,
                u_y,
                0.0,
                &[],
                mna,
            );
        }

        let y_ein = Komplex::neu(self.g_ein, omega * self.c_ein);
        if y_ein.re != 0.0 || y_ein.im != 0.0 {
            for opt_k in self.eingang_knoten() {
                if let Some(ek) = opt_k {
                    mna.admittanz(ek, self.vss, y_ein);
                }
            }
        }

        if self.i_ruhe > 0.0 && dhv != 0.0 {
            mna.vccs(
                self.vdd,
                self.vss,
                self.vdd,
                self.vss,
                Komplex::reell(self.i_ruhe * dhv),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn cd4018b_anti_lock_und_alle_teiler_2_bis_10() {
        // Prüft die exakte Johnson-Schrittfunktion D3 = Q2 ∧ (Q1 ∨ Q3) aus TI SCHS028C Fig. 1
        // für alle 9 Teilerverhältnisse N = 2..10 ab allen 32 möglichen Anfangszuständen.
        let schritt = |q: [bool; 5], data: bool| -> [bool; 5] {
            [data, q[0], q[1] && (q[0] || q[2]), q[2], q[3]]
        };
        for n in 2..=10usize {
            let stufe = (n - 1) / 2;
            for start in 0..32u8 {
                let mut q = std::array::from_fn(|i| ((start >> i) & 1) != 0);
                for _ in 0..20 {
                    let data = match n {
                        2 => !q[0],
                        3 => !q[0] && !q[1],
                        4 => !q[1],
                        5 => !q[1] && !q[2],
                        6 => !q[2],
                        7 => !q[2] && !q[3],
                        8 => !q[3],
                        9 => !q[3] && !q[4],
                        10 => !q[4],
                        _ => unreachable!(),
                    };
                    q = schritt(q, data);
                }
                let mut folge = Vec::with_capacity(2 * n);
                for _ in 0..(2 * n) {
                    folge.push(!q[stufe]);
                    let data = match n {
                        2 => !q[0],
                        3 => !q[0] && !q[1],
                        4 => !q[1],
                        5 => !q[1] && !q[2],
                        6 => !q[2],
                        7 => !q[2] && !q[3],
                        8 => !q[3],
                        9 => !q[3] && !q[4],
                        10 => !q[4],
                        _ => unreachable!(),
                    };
                    q = schritt(q, data);
                }
                assert_eq!(folge[..n], folge[n..2 * n], "Teiler ÷{n}, Start {start}");
                assert!(
                    folge[..n].contains(&true) && folge[..n].contains(&false),
                    "Teiler ÷{n} klemmt ab Start {start}: {folge:?}"
                );
            }
        }
    }
}

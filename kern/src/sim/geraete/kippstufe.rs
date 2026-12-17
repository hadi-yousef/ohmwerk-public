use crate::json::{obj, Json};
use crate::sim::geraete::logik::{
    eingang_stroeme, hermite_vers, stempel_eingang, stempel_ruhestrom, AusgangsFlanke,
    AusgangsStufe, HERMITE_10_90, HERMITE_20_80, TTL_U_K,
};
use crate::sim::lu::Komplex;
use crate::sim::mna::{
    potential, potential_komplex, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen,
};

pub const KIPPSTUFE_PINS: [&str; 10] = [
    "Q", "Qn", "DISCH", "S+", "S-", "R+", "R-", "RST", "VDD", "VSS",
];

/// Ereignisgesteuerte SR-Kippstufe mit differenziellen Set-/Reset-Eingängen,
/// asynchronem Active-Low-Reset, Open-Collector-Entladeausgang (DISCH) und Push-Pull-Ausgängen
/// nach RECHENWERK.md Abschnitt 12.3 (insbesondere für den NE555).
#[derive(Clone, Debug)]
pub struct KippstufeGeraet {
    pub aus_q: Knoten,
    pub aus_qn: Knoten,
    pub disch: Option<Knoten>,
    pub s_plus: Option<Knoten>,
    pub s_minus: Option<Knoten>,
    pub r_plus: Option<Knoten>,
    pub r_minus: Option<Knoten>,
    pub rst: Option<Knoten>,
    pub vdd: Knoten,
    pub vss: Knoten,
    pub ausgang: AusgangsStufe,
    /// Durchlasswiderstand des Open-Collector-Entladetransistors DISCH -> VSS.
    pub r_disch: f64,
    /// Sperr-Leckleitwert von DISCH -> VSS (I_DISCH_off / U_DISCH_off_ref).
    pub g_disch_off: f64,
    /// Feste Active-Low-Reset-Schwelle gegen VSS (None => 0,5·V_DD; NE555: 0,7 V).
    pub u_rst: Option<f64>,
    pub g_ein: f64,
    pub c_ein: f64,
    /// Eingangsstrom in R+ (THRES) hinein (NE555: +30 nA).
    pub i_thres: f64,
    /// Eingangsstrom aus S- (TRIG) heraus (NE555: |-0,5 µA|).
    pub i_trig_mag: f64,
    /// Eingangsstrom in S- hinein (falls I_TRIG > 0).
    pub i_trig_in: f64,
    /// Eingangsstrom aus RST heraus bei Low (NE555: |-0,4 mA|).
    pub i_rst_low_mag: f64,
    /// Eingangsstrom in RST hinein bei High (NE555: +0,1 mA).
    pub i_rst_high: f64,
    /// Ruhestrom bei Q = LOW (NE555: 3 mA).
    pub i_ruhe: f64,
    /// Ruhestrom bei Q = HIGH (NE555: 2 mA; sonst = i_ruhe).
    pub i_ruhe_high: f64,
    pub t_plh: f64,
    pub t_phl: f64,
    pub t_flanke_lh: f64,
    pub t_flanke_hl: f64,
    pub q_high: bool,
    pub flanke_q: AusgangsFlanke,
    pub grund: String,
}

impl KippstufeGeraet {
    #[allow(clippy::too_many_arguments)]
    pub fn neu(
        aus_q: Knoten,
        aus_qn: Knoten,
        disch: Option<Knoten>,
        s_plus: Option<Knoten>,
        s_minus: Option<Knoten>,
        r_plus: Option<Knoten>,
        r_minus: Option<Knoten>,
        rst: Option<Knoten>,
        vdd: Knoten,
        vss: Knoten,
        ausgang: AusgangsStufe,
        r_disch: f64,
        g_disch_off: f64,
        u_rst: Option<f64>,
        g_ein: f64,
        c_ein: f64,
        i_thres: f64,
        i_trig: f64,
        i_rst_low: f64,
        i_rst_high: f64,
        i_ruhe: f64,
        i_ruhe_high: f64,
        t_plh: f64,
        t_phl: f64,
        t_r: f64,
        t_f: f64,
        flanke_20_80: bool,
        q_start: bool,
        grund: String,
    ) -> Self {
        let skala = if flanke_20_80 {
            HERMITE_20_80
        } else {
            HERMITE_10_90
        };
        let t_flanke_lh = if t_r > 0.0 { t_r / skala } else { 0.0 };
        let t_flanke_hl = if t_f > 0.0 { t_f / skala } else { 0.0 };
        let y0 = if q_start { 1.0 } else { 0.0 };
        Self {
            aus_q,
            aus_qn,
            disch,
            s_plus,
            s_minus,
            r_plus,
            r_minus,
            rst,
            vdd,
            vss,
            ausgang,
            r_disch: r_disch.max(1e-6),
            g_disch_off: g_disch_off.max(0.0),
            u_rst,
            g_ein: g_ein.max(0.0),
            c_ein: c_ein.max(0.0),
            i_thres: i_thres.max(0.0),
            i_trig_mag: if i_trig < 0.0 { -i_trig } else { 0.0 },
            i_trig_in: i_trig.max(0.0),
            i_rst_low_mag: i_rst_low.abs(),
            i_rst_high: i_rst_high.max(0.0),
            i_ruhe: i_ruhe.max(0.0),
            i_ruhe_high: i_ruhe_high.max(0.0),
            t_plh: t_plh.max(0.0),
            t_phl: t_phl.max(0.0),
            t_flanke_lh,
            t_flanke_hl,
            q_high: q_start,
            flanke_q: AusgangsFlanke::fest(y0),
            grund,
        }
    }

    /// Wertet die Prioritätstafel RST (active-low) > Set (S+ > S-) > Reset (R+ > R-) > Halten aus.
    pub fn naechstes_q(&self, x: &[f64]) -> bool {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        if v_dd < 0.5 {
            return self.q_high;
        }
        if let Some(rk) = self.rst {
            let u_rst = potential(x, rk) - v_vss;
            let schwelle = self.u_rst.unwrap_or(0.5 * v_dd);
            if u_rst < schwelle {
                return false;
            }
        }
        if let Some(sp) = self.s_plus {
            let u_sp = potential(x, sp) - v_vss;
            let u_sm = match self.s_minus {
                Some(sm) => potential(x, sm) - v_vss,
                None => 0.5 * v_dd,
            };
            if u_sp > u_sm {
                return true;
            }
        }
        if let Some(rp) = self.r_plus {
            let u_rp = potential(x, rp) - v_vss;
            let u_rm = match self.r_minus {
                Some(rm) => potential(x, rm) - v_vss,
                None => 0.5 * v_dd,
            };
            if u_rp > u_rm {
                return false;
            }
        }
        self.q_high
    }

    pub fn ereignis_pruefen(&self, x: &[f64]) -> Option<bool> {
        let neu = self.naechstes_q(x);
        if neu != self.q_high {
            Some(neu)
        } else {
            None
        }
    }

    pub fn setze_zustand_dc(&mut self, q: bool) {
        self.q_high = q;
        self.flanke_q = AusgangsFlanke::fest(if q { 1.0 } else { 0.0 });
    }

    /// Wendet einen Zustandswechsel am gefundenen Ereigniszeitpunkt `t_ev` an.
    /// Rückgabe: `Some((neuer_zustand_text, sofort_sprung))`.
    pub fn anwenden_ereignis(&mut self, t_ev: f64, x: &[f64]) -> Option<(&'static str, bool)> {
        let q_neu = self.ereignis_pruefen(x)?;
        self.q_high = q_neu;
        let (y_neu, t_pd, t_fl) = if q_neu {
            (1.0, self.t_plh, self.t_flanke_lh)
        } else {
            (0.0, self.t_phl, self.t_flanke_hl)
        };
        self.flanke_q.planen(t_ev, y_neu, t_pd, t_fl);
        let sofort = t_pd <= 0.0 && t_fl <= 0.0;
        Some((if q_neu { "high" } else { "low" }, sofort))
    }

    pub fn aktualisiere_flanke(&mut self, t: f64) {
        self.flanke_q.y_aktuell = self.flanke_q.wert_bei(t);
    }

    pub fn zustand_text(&self) -> &'static str {
        if self.q_high {
            "high"
        } else {
            "low"
        }
    }

    #[inline]
    fn g_disch(&self, y_q: f64) -> f64 {
        let yd = (1.0 - y_q).clamp(0.0, 1.0);
        yd / self.r_disch + (1.0 - yd) * self.g_disch_off
    }

    #[inline]
    fn i_ruhe_eff(&self, y_q: f64) -> f64 {
        let yc = y_q.clamp(0.0, 1.0);
        yc * self.i_ruhe_high + (1.0 - yc) * self.i_ruhe
    }

    #[inline]
    fn trig_stroeme(&self, v_dd: f64, u_sm: f64) -> (f64, f64, f64) {
        let i_g = self.g_ein * u_sm;
        if self.i_trig_mag == 0.0 && self.i_trig_in == 0.0 {
            return (0.0, 0.0, i_g);
        }
        let (hv, _) = hermite_vers(v_dd);
        let z = ((v_dd - u_sm - 0.3) / TTL_U_K).clamp(-40.0, 40.0);
        let s_ein = 0.5 * (1.0 + z.tanh());
        let i_em = self.i_trig_mag * hv * s_ein;
        let z_in = ((u_sm - 0.1) / TTL_U_K).clamp(-40.0, 40.0);
        let i_in = self.i_trig_in * hv * 0.5 * (1.0 + z_in.tanh());
        (i_em, i_in, i_g)
    }

    /// Pinströme in kanonischer Reihenfolge `KIPPSTUFE_PINS` (`Σ I_pin = 0` exakt).
    pub fn pin_stroeme(&self, x: &[f64]) -> Vec<f64> {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        let y_q = self.flanke_q.y_aktuell.clamp(0.0, 1.0);

        let u_q = potential(x, self.aus_q) - v_vss;
        let (ih_q, il_q) = self.ausgang.stroeme(y_q, v_dd, u_q);
        let i_q_pin = il_q - ih_q;

        let u_qn = potential(x, self.aus_qn) - v_vss;
        let (ih_qn, il_qn) = self.ausgang.stroeme(1.0 - y_q, v_dd, u_qn);
        let i_qn_pin = il_qn - ih_qn;

        let i_disch_pin = if let Some(dk) = self.disch {
            let u_d = potential(x, dk) - v_vss;
            self.g_disch(y_q) * u_d
        } else {
            0.0
        };

        let (hv, _) = hermite_vers(v_dd);
        let i_ruhe_akt = self.i_ruhe_eff(y_q) * hv;

        let mut i_vdd = i_ruhe_akt + ih_q + ih_qn;
        let mut i_vss = -i_ruhe_akt - il_q - il_qn - i_disch_pin;

        let i_sp = if let Some(sk) = self.s_plus {
            let u = potential(x, sk) - v_vss;
            let ig = self.g_ein * u;
            i_vss -= ig;
            ig
        } else {
            0.0
        };

        let i_sm = if let Some(sk) = self.s_minus {
            let u = potential(x, sk) - v_vss;
            let (i_em, i_in, i_g) = self.trig_stroeme(v_dd, u);
            i_vdd += i_em;
            i_vss -= i_in + i_g;
            i_in + i_g - i_em
        } else {
            0.0
        };

        let i_rp = if let Some(rk) = self.r_plus {
            let u = potential(x, rk) - v_vss;
            let (i_em, i_ih, i_g) = eingang_stroeme(v_dd, u, 0.1, self.g_ein, 0.0, self.i_thres);
            i_vdd += i_em;
            i_vss -= i_ih + i_g;
            i_ih + i_g - i_em
        } else {
            0.0
        };

        let i_rm = if let Some(rk) = self.r_minus {
            let u = potential(x, rk) - v_vss;
            let ig = self.g_ein * u;
            i_vss -= ig;
            ig
        } else {
            0.0
        };

        let i_rst = if let Some(rk) = self.rst {
            let u = potential(x, rk) - v_vss;
            let schw = self.u_rst.unwrap_or(0.5 * v_dd.max(1.0));
            let (i_em, i_ih, i_g) = eingang_stroeme(
                v_dd,
                u,
                schw,
                self.g_ein,
                self.i_rst_low_mag,
                self.i_rst_high,
            );
            i_vdd += i_em;
            i_vss -= i_ih + i_g;
            i_ih + i_g - i_em
        } else {
            0.0
        };

        vec![
            i_q_pin,
            i_qn_pin,
            i_disch_pin,
            i_sp,
            i_sm,
            i_rp,
            i_rm,
            i_rst,
            i_vdd,
            i_vss,
        ]
    }

    pub fn kleinsignal_json(&self) -> Json {
        obj!(
            "zustand" => self.zustand_text(),
            "y_q" => self.flanke_q.y_aktuell,
            "R_OH" => self.ausgang.r_oh,
            "R_OL" => self.ausgang.r_ol,
            "R_DISCH" => self.r_disch
        )
    }

    pub fn ac_pin_stroeme(&self, op_x: &[f64], xc: &[Komplex], omega: f64) -> Vec<Komplex> {
        let vk = |k| potential_komplex(xc, k);
        let v_vss_op = potential(op_x, self.vss);
        let v_dd_op = potential(op_x, self.vdd) - v_vss_op;
        let y_q = self.flanke_q.y_aktuell.clamp(0.0, 1.0);
        let (hv, dhv) = hermite_vers(v_dd_op);

        let dv_vss = vk(self.vss);
        let dv_dd = vk(self.vdd) - dv_vss;
        let du_q = vk(self.aus_q) - dv_vss;
        let du_qn = vk(self.aus_qn) - dv_vss;

        let du_dh = self.ausgang.u_drop_h * dhv;
        let du_dl = self.ausgang.u_drop_l * dhv;

        let (gh_q, _, gl_q, _) = self.ausgang.g_und_dg(y_q);
        let ih_q = dv_dd * Komplex::reell(gh_q * (1.0 - du_dh)) - du_q * Komplex::reell(gh_q);
        let il_q = dv_dd * Komplex::reell(-gl_q * du_dl) + du_q * Komplex::reell(gl_q);
        let i_q_pin = il_q - ih_q;

        let (gh_qn, _, gl_qn, _) = self.ausgang.g_und_dg(1.0 - y_q);
        let ih_qn = dv_dd * Komplex::reell(gh_qn * (1.0 - du_dh)) - du_qn * Komplex::reell(gh_qn);
        let il_qn = dv_dd * Komplex::reell(-gl_qn * du_dl) + du_qn * Komplex::reell(gl_qn);
        let i_qn_pin = il_qn - ih_qn;

        let i_disch = if let Some(dk) = self.disch {
            (vk(dk) - dv_vss) * Komplex::reell(self.g_disch(y_q))
        } else {
            Komplex::NULL
        };

        let i_ruhe_ac = dv_dd * Komplex::reell(self.i_ruhe_eff(y_q) * dhv);
        let mut i_vdd = i_ruhe_ac + ih_q + ih_qn;
        let mut i_vss = -i_ruhe_ac - il_q - il_qn - i_disch;

        let y_ein = Komplex::neu(self.g_ein, omega * self.c_ein);
        let i_sp = if let Some(sk) = self.s_plus {
            let ig = (vk(sk) - dv_vss) * y_ein;
            i_vss = i_vss - ig;
            ig
        } else {
            Komplex::NULL
        };
        let i_sm = if let Some(sk) = self.s_minus {
            let du = vk(sk) - dv_vss;
            let u_op = potential(op_x, sk) - v_vss_op;
            let mut ig = du * y_ein;
            let mut i_em = Komplex::NULL;
            if self.i_trig_mag > 0.0 {
                let z = ((v_dd_op - u_op - 0.3) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                i_em = dv_dd * Komplex::reell(self.i_trig_mag * (dhv * s + hv * ds))
                    - du * Komplex::reell(self.i_trig_mag * hv * ds);
            }
            if self.i_trig_in > 0.0 {
                let z = ((u_op - 0.1) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                ig = ig
                    + du * Komplex::reell(self.i_trig_in * hv * ds)
                    + dv_dd * Komplex::reell(self.i_trig_in * dhv * s);
            }
            i_vdd = i_vdd + i_em;
            i_vss = i_vss - ig;
            ig - i_em
        } else {
            Komplex::NULL
        };
        let i_rp = if let Some(rk) = self.r_plus {
            let du = vk(rk) - dv_vss;
            let u_op = potential(op_x, rk) - v_vss_op;
            let mut ig = du * y_ein;
            if self.i_thres > 0.0 {
                let z = ((u_op - 0.1) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                ig = ig
                    + du * Komplex::reell(self.i_thres * hv * ds)
                    + dv_dd * Komplex::reell(self.i_thres * dhv * s);
            }
            i_vss = i_vss - ig;
            ig
        } else {
            Komplex::NULL
        };
        let i_rm = if let Some(rk) = self.r_minus {
            let ig = (vk(rk) - dv_vss) * y_ein;
            i_vss = i_vss - ig;
            ig
        } else {
            Komplex::NULL
        };
        let i_rst = if let Some(rk) = self.rst {
            let du = vk(rk) - dv_vss;
            let u_op = potential(op_x, rk) - v_vss_op;
            let mut ig = du * y_ein;
            let mut i_em = Komplex::NULL;
            if self.i_rst_low_mag > 0.0 || self.i_rst_high > 0.0 {
                let schw = self.u_rst.unwrap_or(0.5 * v_dd_op.max(1.0));
                let z = ((u_op - schw) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                if self.i_rst_low_mag > 0.0 {
                    i_em = du * Komplex::reell(-self.i_rst_low_mag * hv * ds)
                        + dv_dd * Komplex::reell(self.i_rst_low_mag * dhv * (1.0 - s));
                }
                if self.i_rst_high > 0.0 {
                    ig = ig
                        + du * Komplex::reell(self.i_rst_high * hv * ds)
                        + dv_dd * Komplex::reell(self.i_rst_high * dhv * s);
                }
            }
            i_vdd = i_vdd + i_em;
            i_vss = i_vss - ig;
            ig - i_em
        } else {
            Komplex::NULL
        };

        vec![
            i_q_pin, i_qn_pin, i_disch, i_sp, i_sm, i_rp, i_rm, i_rst, i_vdd, i_vss,
        ]
    }
}

impl GeraeteStempel for KippstufeGeraet {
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
        let y_q = self.flanke_q.y_aktuell.clamp(0.0, 1.0);

        // 1. Ausgänge Q und Qn (y_q ist zu festem Zeitpunkt / diskretem Zustand bekannt)
        let u_q = potential(x, self.aus_q) - v_vss;
        self.ausgang
            .stempel(self.vdd, self.vss, self.aus_q, y_q, v_dd, u_q, 0.0, &[], mna);

        let u_qn = potential(x, self.aus_qn) - v_vss;
        self.ausgang.stempel(
            self.vdd,
            self.vss,
            self.aus_qn,
            1.0 - y_q,
            v_dd,
            u_qn,
            0.0,
            &[],
            mna,
        );

        // 2. Open-Collector-Entladetransistor DISCH -> VSS (aktiv wenn Q = LOW)
        if let Some(dk) = self.disch {
            let g_d = self.g_disch(y_q);
            if g_d > 0.0 {
                mna.leitwert(dk, self.vss, g_d);
                let u_d = potential(x, dk) - v_vss;
                mna.zweig_strom_skala(dk, self.vss, g_d * u_d);
            }
        }

        // 3. Ruhestrom VDD -> VSS (abhängig von y_q für NE555 3 mA / 2 mA)
        stempel_ruhestrom(self.vdd, self.vss, v_dd, self.i_ruhe_eff(y_q), mna);

        // 4. Eingänge
        if let Some(sk) = self.s_plus {
            if self.g_ein > 0.0 {
                mna.leitwert(sk, self.vss, self.g_ein);
                mna.zweig_strom_skala(sk, self.vss, self.g_ein * (potential(x, sk) - v_vss));
            }
        }
        if let Some(sk) = self.s_minus {
            let u_sm = potential(x, sk) - v_vss;
            if self.g_ein > 0.0 {
                mna.leitwert(sk, self.vss, self.g_ein);
                mna.zweig_strom_skala(sk, self.vss, self.g_ein * u_sm);
            }
            let (hv, dhv) = hermite_vers(v_dd);
            if self.i_trig_mag > 0.0 {
                let z = ((v_dd - u_sm - 0.3) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                let i_em = self.i_trig_mag * hv * s;
                let di_dvdd = self.i_trig_mag * (dhv * s + hv * ds);
                let di_dusm = -self.i_trig_mag * hv * ds;
                let i_eq = i_em - di_dvdd * v_dd - di_dusm * u_sm;
                if di_dvdd != 0.0 {
                    mna.vccs(self.vdd, sk, self.vdd, self.vss, di_dvdd);
                }
                if di_dusm != 0.0 {
                    mna.vccs(self.vdd, sk, sk, self.vss, di_dusm);
                }
                if i_eq != 0.0 {
                    mna.strom(self.vdd, sk, i_eq);
                }
                mna.zweig_strom_skala(self.vdd, sk, i_em);
            }
            if self.i_trig_in > 0.0 {
                stempel_eingang(
                    self.vdd,
                    self.vss,
                    sk,
                    v_dd,
                    u_sm,
                    0.1,
                    0.0,
                    0.0,
                    self.i_trig_in,
                    mna,
                );
            }
        }
        if let Some(rk) = self.r_plus {
            let u_rp = potential(x, rk) - v_vss;
            stempel_eingang(
                self.vdd,
                self.vss,
                rk,
                v_dd,
                u_rp,
                0.1,
                self.g_ein,
                0.0,
                self.i_thres,
                mna,
            );
        }
        if let Some(rk) = self.r_minus {
            if self.g_ein > 0.0 {
                mna.leitwert(rk, self.vss, self.g_ein);
                mna.zweig_strom_skala(rk, self.vss, self.g_ein * (potential(x, rk) - v_vss));
            }
        }
        if let Some(rk) = self.rst {
            let u_rst = potential(x, rk) - v_vss;
            let schw = self.u_rst.unwrap_or(0.5 * v_dd.max(1.0));
            stempel_eingang(
                self.vdd,
                self.vss,
                rk,
                v_dd,
                u_rst,
                schw,
                self.g_ein,
                self.i_rst_low_mag,
                self.i_rst_high,
                mna,
            );
        }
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
        let y_q = self.flanke_q.y_aktuell.clamp(0.0, 1.0);
        let (hv, dhv) = hermite_vers(v_dd);

        let u_q = potential(op_x, self.aus_q) - v_vss;
        self.ausgang
            .stempel_ac(self.vdd, self.vss, self.aus_q, y_q, v_dd, u_q, 0.0, &[], mna);
        let u_qn = potential(op_x, self.aus_qn) - v_vss;
        self.ausgang.stempel_ac(
            self.vdd,
            self.vss,
            self.aus_qn,
            1.0 - y_q,
            v_dd,
            u_qn,
            0.0,
            &[],
            mna,
        );
        if let Some(dk) = self.disch {
            let g_d = self.g_disch(y_q);
            if g_d > 0.0 {
                mna.admittanz(dk, self.vss, Komplex::reell(g_d));
            }
        }
        let i_q = self.i_ruhe_eff(y_q);
        if i_q > 0.0 && dhv != 0.0 {
            mna.vccs(self.vdd, self.vss, self.vdd, self.vss, Komplex::reell(i_q * dhv));
        }

        let y_ein = Komplex::neu(self.g_ein, omega * self.c_ein);
        for opt_k in [self.s_plus, self.s_minus, self.r_plus, self.r_minus, self.rst] {
            if let Some(k) = opt_k {
                if y_ein.re != 0.0 || y_ein.im != 0.0 {
                    mna.admittanz(k, self.vss, y_ein);
                }
            }
        }
        if let Some(sk) = self.s_minus {
            let u_op = potential(op_x, sk) - v_vss;
            if self.i_trig_mag > 0.0 {
                let z = ((v_dd - u_op - 0.3) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                mna.vccs(self.vdd, sk, self.vdd, self.vss, Komplex::reell(self.i_trig_mag * (dhv * s + hv * ds)));
                mna.vccs(self.vdd, sk, sk, self.vss, Komplex::reell(-self.i_trig_mag * hv * ds));
            }
            if self.i_trig_in > 0.0 {
                let z = ((u_op - 0.1) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                mna.vccs(sk, self.vss, sk, self.vss, Komplex::reell(self.i_trig_in * hv * ds));
                mna.vccs(sk, self.vss, self.vdd, self.vss, Komplex::reell(self.i_trig_in * dhv * s));
            }
        }
        if let Some(rk) = self.r_plus {
            if self.i_thres > 0.0 {
                let u_op = potential(op_x, rk) - v_vss;
                let z = ((u_op - 0.1) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                mna.vccs(rk, self.vss, rk, self.vss, Komplex::reell(self.i_thres * hv * ds));
                mna.vccs(rk, self.vss, self.vdd, self.vss, Komplex::reell(self.i_thres * dhv * s));
            }
        }
        if let Some(rk) = self.rst {
            if self.i_rst_low_mag > 0.0 || self.i_rst_high > 0.0 {
                let u_op = potential(op_x, rk) - v_vss;
                let schw = self.u_rst.unwrap_or(0.5 * v_dd.max(1.0));
                let z = ((u_op - schw) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds = 0.5 * (1.0 - th * th) / TTL_U_K;
                if self.i_rst_low_mag > 0.0 {
                    mna.vccs(self.vdd, rk, rk, self.vss, Komplex::reell(-self.i_rst_low_mag * hv * ds));
                    mna.vccs(self.vdd, rk, self.vdd, self.vss, Komplex::reell(self.i_rst_low_mag * dhv * (1.0 - s)));
                }
                if self.i_rst_high > 0.0 {
                    mna.vccs(rk, self.vss, rk, self.vss, Komplex::reell(self.i_rst_high * hv * ds));
                    mna.vccs(rk, self.vss, self.vdd, self.vss, Komplex::reell(self.i_rst_high * dhv * s));
                }
            }
        }
    }
}

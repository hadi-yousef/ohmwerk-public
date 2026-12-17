use crate::json::{obj, Json};
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};
use std::f64::consts::PI;

/// Referenzkapazität des inneren Pols (kürzt sich aus Übertragungsfunktion und Slew-Rate heraus).
pub const OPV_C_C: f64 = 1e-9;

/// Glatte Aufteilung des OPV-Ausgangsstroms `i_out` (positiv = Quelle aus `aus`, negativ = Senke in `aus`)
/// auf `V+` (`i_plus > 0`, Strom in `V+` hinein) und `V-` (`i_minus < 0`, Strom in `V-` hinein):
///   i_plus  = (i_out + sqrt(i_out^2 + eps^2)) / 2
///   i_minus = i_out - i_plus = (i_out - sqrt(i_out^2 + eps^2)) / 2
/// Auslöschungsfrei berechnet; liefert `(i_plus, i_minus, di_plus/di_out, di_minus/di_out)`.
#[inline]
pub fn opv_strom_aufteilung(i_out: f64, eps: f64) -> (f64, f64, f64, f64) {
    let r = i_out.hypot(eps);
    if i_out >= 0.0 {
        let sum = i_out + r;
        let ip = 0.5 * sum;
        let im = -(eps * eps) / (2.0 * sum);
        let alpha = 0.5 * (1.0 + i_out / r);
        let beta = (eps * eps) / (2.0 * r * sum);
        (ip, im, alpha, beta)
    } else {
        let sum = r - i_out;
        let im = -0.5 * sum;
        let ip = (eps * eps) / (2.0 * sum);
        let alpha = (eps * eps) / (2.0 * r * sum);
        let beta = 0.5 * (1.0 - i_out / r);
        (ip, im, alpha, beta)
    }
}

/// C^1-glatte Klemmfunktion: exakt 0 für d <= 0 (keine Verfälschung im Linearbereich),
/// für d > 0 glatt quadratisch ansteigend und linear fortgesetzt (kein exp-Überlauf).
#[inline]
fn klemm_strom(d: f64, g_c: f64, d_0: f64) -> (f64, f64) {
    if d <= 0.0 {
        (0.0, 0.0)
    } else {
        let den = d + d_0;
        let i = g_c * d * d / den;
        let g = g_c * d * (d + 2.0 * d_0) / (den * den);
        (i, g)
    }
}

/// Operationsverstärker-Makromodell aus Datenblattwerten (RECHENWERK.md Abschnitt 5.4,
/// Boyle et al. 1974 / Tietze-Schenk):
/// - optionaler Differenzeingangswiderstand R_ein
/// - innerer Polknoten v_p mit C_c, R_1 = A_OL / g_m1, g_m1 = 2π·GBW·C_c
/// - Slew-Rate-Begrenzung I_1(u_d) = I_sr·tanh((g_m1/I_sr)·u_d) bei angegebenem SR
/// - C^1-glatte Ausgangshub-Klemmung an [V− + U_aus_min, V+ − U_aus_max] (bei angeschlossener Versorgung)
/// - Ausgangsfolger VCVS mit Ausgangswiderstand R_aus und optionalem Ruhestrom I_ruhe
#[derive(Clone, Debug)]
pub struct OpvGeraet {
    pub plus: Knoten,
    pub minus: Knoten,
    pub aus: Knoten,
    pub v_plus: Knoten,
    pub v_minus: Knoten,
    pub versorgung_verbunden: bool,
    pub v_p: Knoten,
    pub zweig_aus: usize,
    pub a_ol: f64,
    pub gbw: f64,
    pub c_c: f64,
    pub g_m1: f64,
    pub g_1: f64,
    pub r_ein: Option<f64>,
    pub r_aus: f64,
    pub i_max_sr: Option<f64>,
    pub u_aus_min: f64,
    pub u_aus_max: f64,
    pub i_ruhe: f64,
    pub grund: String,
}

#[derive(Clone, Copy, Debug)]
pub struct OpvAuswertung {
    pub i_1: f64,
    pub g_m: f64,
    pub i_hi: f64,
    pub g_hi: f64,
    pub i_lo: f64,
    pub g_lo: f64,
    /// Nettostrom aus v_p (ohne C_c): g_1·v_p − i_1 + i_hi − i_lo
    pub i_p_net: f64,
    /// Glatt aufgeteilter Ausgangsstrom über V+ (> 0) und V− (< 0) bei angeschlossener Versorgung
    pub i_plus: f64,
    pub i_minus: f64,
    pub alpha: f64,
    pub beta: f64,
}

impl OpvGeraet {
    #[allow(clippy::too_many_arguments)]
    pub fn neu(
        plus: Knoten,
        minus: Knoten,
        aus: Knoten,
        v_plus: Knoten,
        v_minus: Knoten,
        versorgung_verbunden: bool,
        v_p: Knoten,
        zweig_aus: usize,
        a_ol: f64,
        gbw: f64,
        r_ein: Option<f64>,
        r_aus: f64,
        sr: Option<f64>,
        u_aus_min: f64,
        u_aus_max: f64,
        i_ruhe: f64,
        grund: String,
    ) -> Self {
        let c_c = OPV_C_C;
        let g_m1 = 2.0 * PI * gbw * c_c;
        let g_1 = g_m1 / a_ol;
        let i_max_sr = sr.map(|s| s * c_c);
        Self {
            plus,
            minus,
            aus,
            v_plus,
            v_minus,
            versorgung_verbunden,
            v_p,
            zweig_aus,
            a_ol,
            gbw,
            c_c,
            g_m1,
            g_1,
            r_ein,
            r_aus,
            i_max_sr,
            u_aus_min,
            u_aus_max,
            i_ruhe,
            grund,
        }
    }

    pub fn spannungen_aus_x(&self, x: &[f64]) -> (f64, f64, f64, f64, f64) {
        let ud = potential(x, self.plus) - potential(x, self.minus);
        let vp = potential(x, self.v_p);
        let vvp = potential(x, self.v_plus);
        let vvm = potential(x, self.v_minus);
        let i_z = x[self.zweig_aus];
        (ud, vp, vvp, vvm, i_z)
    }

    pub fn auswerten(
        &self,
        ud: f64,
        vp: f64,
        vvp: f64,
        vvm: f64,
        i_z: f64,
        opt: &SimOptionen,
    ) -> OpvAuswertung {
        let (i_1, g_m) = if let Some(i_max) = self.i_max_sr {
            let u_s = i_max / self.g_m1;
            let z = (ud / u_s).clamp(-100.0, 100.0);
            let th = z.tanh();
            (i_max * th, self.g_m1 * (1.0 - th * th))
        } else {
            (self.g_m1 * ud, self.g_m1)
        };

        let (i_hi, g_hi, i_lo, g_lo) = if self.versorgung_verbunden {
            let g_c = (1e3 * self.g_m1).max(1.0);
            let d_0 = 1e-3;
            let (ih, gh) = klemm_strom(vp - (vvp - self.u_aus_max), g_c, d_0);
            let (il, gl) = klemm_strom((vvm + self.u_aus_min) - vp, g_c, d_0);
            (ih, gh, il, gl)
        } else {
            (0.0, 0.0, 0.0, 0.0)
        };

        let (i_plus, i_minus, alpha, beta) = if self.versorgung_verbunden {
            // i_out = -i_z (Strom aus dem Ausgangspin heraus in die Last)
            opv_strom_aufteilung(-i_z, opt.opv_strom_eps)
        } else {
            (0.0, 0.0, 0.0, 0.0)
        };

        let i_p_net = self.g_1 * vp - i_1 + i_hi - i_lo;
        OpvAuswertung {
            i_1,
            g_m,
            i_hi,
            g_hi,
            i_lo,
            g_lo,
            i_p_net,
            i_plus,
            i_minus,
            alpha,
            beta,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn stempel_bei(
        &self,
        x: &[f64],
        ud: f64,
        vp: f64,
        vvp: f64,
        vvm: f64,
        i_z: f64,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        quelle_faktor: f64,
    ) -> OpvAuswertung {
        if let Some(re) = self.r_ein {
            let g = 1.0 / re;
            mna.leitwert(self.plus, self.minus, g);
            mna.zweig_strom_skala(self.plus, self.minus, g * ud);
        }

        let aw = self.auswerten(ud, vp, vvp, vvm, i_z, opt);

        // Innerer Polwiderstand R_1 von v_p gegen Bezug
        mna.leitwert(self.v_p, None, self.g_1);
        mna.add_skala(self.v_p, self.g_1 * vp);

        // Begrenzte (oder lineare) Eingangsstufe: Strom I_1(u_d) fließt IN v_p
        mna.vccs(None, self.v_p, self.plus, self.minus, aw.g_m);
        mna.strom(None, self.v_p, aw.i_1 - aw.g_m * ud);
        mna.add_skala(self.v_p, aw.i_1);

        // Ausgangshub-Klemmung und Versorgungsstrom (RECHENWERK.md 12.6)
        if self.versorgung_verbunden {
            if aw.g_hi > 0.0 || aw.i_hi != 0.0 {
                mna.add_a(self.v_p, self.v_p, aw.g_hi);
                mna.add_a(self.v_p, self.v_plus, -aw.g_hi);
                mna.add_b(self.v_p, -(aw.i_hi - aw.g_hi * (vp - vvp)));
                mna.add_skala(self.v_p, aw.i_hi);
            }
            if aw.g_lo > 0.0 || aw.i_lo != 0.0 {
                mna.add_a(self.v_p, self.v_p, aw.g_lo);
                mna.add_a(self.v_p, self.v_minus, -aw.g_lo);
                mna.add_b(self.v_p, -(-aw.i_lo - aw.g_lo * (vp - vvm)));
                mna.add_skala(self.v_p, aw.i_lo);
            }
            // Versorgungsstrom: I(V+) = I_ruhe + i_plus(-i_z), I(V-) = -I_ruhe + i_minus(-i_z)
            let i_ruhe_eff = self.i_ruhe * quelle_faktor;
            let sz = Some(self.zweig_aus);
            mna.add_a(self.v_plus, sz, -aw.alpha);
            mna.add_b(self.v_plus, -(i_ruhe_eff + aw.i_plus + aw.alpha * i_z));
            mna.add_skala(self.v_plus, (i_ruhe_eff + aw.i_plus).abs());

            mna.add_a(self.v_minus, sz, -aw.beta);
            mna.add_b(self.v_minus, -(-i_ruhe_eff + aw.i_minus + aw.beta * i_z));
            mna.add_skala(self.v_minus, (-i_ruhe_eff + aw.i_minus).abs());
        }

        // Ausgangsstufe: VCVS v(aus) − v(v_p) − R_aus · i_zweig = 0
        mna.vcvs(self.aus, None, self.v_p, None, self.zweig_aus, 1.0, self.r_aus);
        mna.add_skala(self.aus, x[self.zweig_aus]);
        mna.add_skala(
            Some(self.zweig_aus),
            potential(x, self.aus)
                .abs()
                .max(vp.abs())
                .max((self.r_aus * x[self.zweig_aus]).abs()),
        );

        aw
    }

    pub fn zustand_text(&self, x: &[f64], opt: &SimOptionen) -> &'static str {
        let (ud, vp, vvp, vvm, i_z) = self.spannungen_aus_x(x);
        let aw = self.auswerten(ud, vp, vvp, vvm, i_z, opt);
        if self.versorgung_verbunden && aw.i_hi > 1e-12 {
            "begrenzt_oben"
        } else if self.versorgung_verbunden && aw.i_lo > 1e-12 {
            "begrenzt_unten"
        } else {
            "linear"
        }
    }

    pub fn kleinsignal_json(&self, x: &[f64], opt: &SimOptionen) -> Json {
        let (ud, vp, vvp, vvm, i_z) = self.spannungen_aus_x(x);
        let aw = self.auswerten(ud, vp, vvp, vvm, i_z, opt);
        let f_p = self.gbw / self.a_ol;
        obj!(
            "A_OL" => self.a_ol,
            "GBW" => self.gbw,
            "f_p" => f_p,
            "g_m1" => aw.g_m,
            "R_aus" => self.r_aus
        )
    }
}

impl GeraeteStempel for OpvGeraet {
    fn modellstufe(&self) -> &'static str {
        "spice"
    }

    fn grund_modellstufe(&self) -> String {
        self.grund.clone()
    }

    fn ist_nichtlinear(&self) -> bool {
        self.i_max_sr.is_some() || self.versorgung_verbunden
    }

    fn stempel_dc(
        &self,
        x: &[f64],
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        quelle_faktor: f64,
        _quelle_wert_override: Option<f64>,
    ) {
        let (ud, vp, vvp, vvm, i_z) = self.spannungen_aus_x(x);
        self.stempel_bei(x, ud, vp, vvp, vvm, i_z, mna, opt, quelle_faktor);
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
        if let Some(re) = self.r_ein {
            mna.admittanz(self.plus, self.minus, Komplex::reell(1.0 / re));
        }
        let (ud, vp, vvp, vvm, i_z) = self.spannungen_aus_x(op_x);
        let aw = self.auswerten(ud, vp, vvp, vvm, i_z, opt);

        mna.admittanz(self.v_p, None, Komplex::neu(self.g_1, omega * self.c_c));
        mna.vccs(None, self.v_p, self.plus, self.minus, Komplex::reell(aw.g_m));
        if self.versorgung_verbunden {
            if aw.g_hi > 0.0 {
                mna.add_a(self.v_p, self.v_p, Komplex::reell(aw.g_hi));
                mna.add_a(self.v_p, self.v_plus, Komplex::reell(-aw.g_hi));
            }
            if aw.g_lo > 0.0 {
                mna.add_a(self.v_p, self.v_p, Komplex::reell(aw.g_lo));
                mna.add_a(self.v_p, self.v_minus, Komplex::reell(-aw.g_lo));
            }
            let sz = Some(self.zweig_aus);
            mna.add_a(self.v_plus, sz, Komplex::reell(-aw.alpha));
            mna.add_a(self.v_minus, sz, Komplex::reell(-aw.beta));
        }
        mna.vcvs(
            self.aus,
            None,
            self.v_p,
            None,
            self.zweig_aus,
            Komplex::EINS,
            Komplex::reell(self.r_aus),
        );
    }
}

/// Komparator mit offenem Kollektor (Art LM393, RECHENWERK.md Abschnitt 5.4).
/// Kann am Ausgang nur Strom gegen V− (bzw. Bezug) aufnehmen (sink), nie liefern (source).
#[derive(Clone, Debug)]
pub struct KomparatorGeraet {
    pub plus: Knoten,
    pub minus: Knoten,
    pub aus: Knoten,
    pub v_plus: Knoten,
    pub v_minus: Knoten,
    pub versorgung_verbunden: bool,
    pub a_ol: f64,
    pub k_d: f64,
    pub u_ce_sat: f64,
    pub i_aus_max: f64,
    pub u_k: f64,
    pub r_ein: Option<f64>,
    pub i_ruhe: f64,
    pub grund: String,
}

#[derive(Clone, Copy, Debug)]
pub struct KomparatorAuswertung {
    /// Strom von `aus` nach `v_ref` (positiv = Stromaufnahme/Sink)
    pub i_sink: f64,
    pub gm_d: f64,
    pub g_ce: f64,
    pub s: f64,
}

impl KomparatorGeraet {
    #[allow(clippy::too_many_arguments)]
    pub fn neu(
        plus: Knoten,
        minus: Knoten,
        aus: Knoten,
        v_plus: Knoten,
        v_minus: Knoten,
        versorgung_verbunden: bool,
        a_ol: f64,
        u_ce_sat: f64,
        i_aus_max: Option<f64>,
        r_ein: Option<f64>,
        i_ruhe: f64,
        grund: String,
    ) -> Self {
        let i_max = i_aus_max.unwrap_or(1.0);
        // tanh(0.202732554) = 0.2 -> bei typ. 20 % von I_aus_max (z. B. 4 mA bei 20 mA) liegt u_ce ≈ U_CE_sat
        let u_k = if u_ce_sat > 0.0 && i_aus_max.is_some() {
            (u_ce_sat / 0.202_732_554).max(1e-3)
        } else if u_ce_sat > 0.0 {
            u_ce_sat.max(1e-3)
        } else {
            0.05
        };
        Self {
            plus,
            minus,
            aus,
            v_plus,
            v_minus,
            versorgung_verbunden,
            a_ol,
            k_d: 0.5 * a_ol,
            u_ce_sat,
            i_aus_max: i_max,
            u_k,
            r_ein,
            i_ruhe,
            grund,
        }
    }

    pub fn v_ref(&self) -> Knoten {
        if self.versorgung_verbunden {
            self.v_minus
        } else {
            None
        }
    }

    pub fn spannungen_aus_x(&self, x: &[f64]) -> (f64, f64) {
        let ud = potential(x, self.plus) - potential(x, self.minus);
        let uce = potential(x, self.aus) - potential(x, self.v_ref());
        (ud, uce)
    }

    pub fn auswerten(&self, ud: f64, uce: f64, opt: &SimOptionen) -> KomparatorAuswertung {
        let zd = (self.k_d * ud).clamp(-80.0, 80.0);
        let th_d = zd.tanh();
        let s = 0.5 * (1.0 - th_d);
        let ds_dud = -0.5 * self.k_d * (1.0 - th_d * th_d);

        let zc = (uce / self.u_k).clamp(-80.0, 80.0);
        let th_c = zc.tanh();
        let f_c = self.i_aus_max * th_c;
        let df_duce = (self.i_aus_max / self.u_k) * (1.0 - th_c * th_c);

        let i_sink = s * f_c + opt.gmin * uce;
        let gm_d = ds_dud * f_c;
        let g_ce = s * df_duce + opt.gmin;

        KomparatorAuswertung {
            i_sink,
            gm_d,
            g_ce,
            s,
        }
    }

    pub fn stempel_bei(
        &self,
        ud: f64,
        uce: f64,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        quelle_faktor: f64,
    ) -> KomparatorAuswertung {
        if let Some(re) = self.r_ein {
            let g = 1.0 / re;
            mna.leitwert(self.plus, self.minus, g);
            mna.zweig_strom_skala(self.plus, self.minus, g * ud);
        }
        let aw = self.auswerten(ud, uce, opt);
        let v_ref = self.v_ref();
        mna.leitwert(self.aus, v_ref, aw.g_ce);
        mna.vccs(self.aus, v_ref, self.plus, self.minus, aw.gm_d);
        let i_eq = aw.i_sink - aw.g_ce * uce - aw.gm_d * ud;
        mna.strom(self.aus, v_ref, i_eq);
        mna.zweig_strom_skala(self.aus, v_ref, aw.i_sink);

        if self.versorgung_verbunden && self.i_ruhe > 0.0 {
            let ir = self.i_ruhe * quelle_faktor;
            mna.strom(self.v_plus, self.v_minus, ir);
            mna.zweig_strom_skala(self.v_plus, self.v_minus, ir);
        }
        aw
    }

    pub fn zustand_text(&self, x: &[f64], opt: &SimOptionen) -> &'static str {
        let (ud, uce) = self.spannungen_aus_x(x);
        let aw = self.auswerten(ud, uce, opt);
        if aw.s > 0.5 {
            "low_aktiv"
        } else {
            "hochohmig"
        }
    }

    pub fn kleinsignal_json(&self, x: &[f64], opt: &SimOptionen) -> Json {
        let (ud, uce) = self.spannungen_aus_x(x);
        let aw = self.auswerten(ud, uce, opt);
        obj!(
            "A_OL" => self.a_ol,
            "g_ce" => aw.g_ce,
            "g_m" => aw.gm_d
        )
    }
}

impl GeraeteStempel for KomparatorGeraet {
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
        quelle_faktor: f64,
        _quelle_wert_override: Option<f64>,
    ) {
        let (ud, uce) = self.spannungen_aus_x(x);
        self.stempel_bei(ud, uce, mna, opt, quelle_faktor);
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
        _omega: f64,
        mna: &mut MnaKomplex,
        opt: &SimOptionen,
        _ac_erregung: Option<Komplex>,
    ) {
        if let Some(re) = self.r_ein {
            mna.admittanz(self.plus, self.minus, Komplex::reell(1.0 / re));
        }
        let (ud, uce) = self.spannungen_aus_x(op_x);
        let aw = self.auswerten(ud, uce, opt);
        let v_ref = self.v_ref();
        mna.admittanz(self.aus, v_ref, Komplex::reell(aw.g_ce));
        mna.vccs(self.aus, v_ref, self.plus, self.minus, Komplex::reell(aw.gm_d));
    }
}

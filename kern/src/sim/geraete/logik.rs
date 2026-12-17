use crate::json::{obj, Json};
use crate::sim::lu::Komplex;
use crate::sim::mna::{
    potential, potential_komplex, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen,
};

/// Referenzkapazität des inneren Flankenpols (kürzt sich aus τ = C_y / g_y heraus).
pub const LOGIK_C_Y: f64 = 1e-9;

/// Versorgungsspannungsschwelle für die C¹-glatte Aktivierung beim Source-Stepping.
/// Unterhalb 2,0 V (weit unter CMOS 3 V / TTL 4,75 V) fahren interne Ströme glatt auf 0;
/// ab 2,0 V ist der Faktor exakt 1,0 ohne Verfälschung der Kennlinie.
pub const U_VERS_AKTIV: f64 = 2.0;

/// Übergangsbreite der glatten TTL-Multi-Emitter-Stromaufteilung (≈ 2·U_T).
pub const TTL_U_K: f64 = 0.05;

/// Standard-Steilheitsfaktor der C^∞-Übertragungskennlinie zwischen U_IL und U_IH:
/// bei u = U_IH gilt 0,5·(1 + tanh(3,5)) = 0,99909, bei u = U_IL gilt 0,00091.
pub const LOGIK_STEILHEIT_STANDARD: f64 = 3.5;

/// C¹-glatte Hermite-Rampe h(t) = 3t² − 2t³ auf [0, 1] samt Ableitung dh/dt.
#[inline]
pub fn hermite_01(t: f64) -> (f64, f64) {
    if t <= 0.0 {
        (0.0, 0.0)
    } else if t >= 1.0 {
        (1.0, 0.0)
    } else {
        (t * t * (3.0 - 2.0 * t), 6.0 * t * (1.0 - t))
    }
}

/// C¹-glatte Aktivierung h_vers(V_DD) ∈ [0, 1] für Source-Stepping (exakt 0 bei V_DD ≤ 0,
/// exakt 1 ab V_DD ≥ U_VERS_AKTIV).
#[inline]
pub fn hermite_vers(v_dd: f64) -> (f64, f64) {
    let (h, dh) = hermite_01(v_dd / U_VERS_AKTIV);
    (h, dh / U_VERS_AKTIV)
}

/// C¹-glatte Untergrenze für V_DD im Nenner verhältnisabhängiger CMOS-Schwellen:
/// exakt `v_dd` für `v_dd >= 1,0 V`, glatt beschränkt auf `>= 0,5 V` für `v_dd -> 0`.
#[inline]
pub fn vdd_eff_schwelle(v_dd: f64) -> (f64, f64) {
    if v_dd >= 1.0 {
        (v_dd, 1.0)
    } else if v_dd <= 0.0 {
        (0.5, 0.0)
    } else {
        // Quadratischer Übergang: f(0) = 0,5, f'(0) = 0, f(1) = 1,0, f'(1) = 1,0
        (0.5 + 0.5 * v_dd * v_dd, v_dd)
    }
}

/// 10 %-zu-90 %-Anteil der Hermite-Rampe 3s² − 2s³: 2·sin(arcsin(0,8)/3) ≈ 0,60839979.
pub const HERMITE_10_90: f64 = 0.608_399_788_681_816_7;
/// 20 %-zu-80 %-Anteil der Hermite-Rampe 3s² − 2s³: 2·sin(arcsin(0,6)/3) ≈ 0,42571855.
pub const HERMITE_20_80: f64 = 0.425_718_549_166_519_1;

/// Zeitgesteuerte glatte Ausgangsflanke (für ereignisgesteuerte Bausteine wie Kippstufe und Zähler).
#[derive(Clone, Copy, Debug)]
pub struct AusgangsFlanke {
    pub y_aktuell: f64,
    pub y_start: f64,
    pub y_ziel: f64,
    pub t_start: f64,
    pub t_ende: f64,
}

impl AusgangsFlanke {
    pub fn fest(y: f64) -> Self {
        Self {
            y_aktuell: y,
            y_start: y,
            y_ziel: y,
            t_start: 0.0,
            t_ende: 0.0,
        }
    }

    /// Wert der Flanke zum Zeitpunkt t.
    #[inline]
    pub fn wert_bei(&self, t: f64) -> f64 {
        if self.t_ende <= self.t_start {
            if t >= self.t_start {
                self.y_ziel
            } else {
                self.y_start
            }
        } else if t <= self.t_start {
            self.y_start
        } else if t >= self.t_ende {
            self.y_ziel
        } else {
            let s = (t - self.t_start) / (self.t_ende - self.t_start);
            let (h, _) = hermite_01(s);
            self.y_start + h * (self.y_ziel - self.y_start)
        }
    }

    /// Plant ab einem Ereignis bei `t_ev` einen neuen Zielwert `y_neu` mit 50-%-Laufzeit `t_pd`
    /// und Gesamtdauer der Hermite-Flanke `t_flanke_ges`.
    pub fn planen(&mut self, t_ev: f64, y_neu: f64, t_pd: f64, t_flanke_ges: f64) {
        let y_jetzt = self.wert_bei(t_ev);
        if (y_neu - self.y_ziel).abs() < 1e-12 && t_ev >= self.t_start {
            return;
        }
        self.y_start = y_jetzt;
        self.y_ziel = y_neu;
        if t_flanke_ges <= 0.0 && t_pd <= 0.0 {
            self.t_start = t_ev;
            self.t_ende = t_ev;
            self.y_aktuell = y_neu;
        } else {
            let start = (t_ev + t_pd - 0.5 * t_flanke_ges).max(t_ev);
            self.t_start = start;
            self.t_ende = start + t_flanke_ges.max(0.0);
            self.y_aktuell = self.wert_bei(t_ev);
        }
    }

    /// Liefert den nächsten noch ausstehenden Bruchpunkt (`t_start` oder `t_ende`) > `t + eps`.
    pub fn naechster_bruchpunkt(&self, t: f64, eps: f64) -> Option<f64> {
        if (self.y_ziel - self.y_start).abs() < 1e-12 {
            return None;
        }
        if self.t_start > t + eps {
            Some(self.t_start)
        } else if self.t_ende > t + eps {
            Some(self.t_ende)
        } else {
            None
        }
    }

    /// Begrenzung der Zeitschrittweite während einer aktiven Flanke (mindestens 8 Schritte je Flanke).
    pub fn max_schritt(&self, t: f64, eps: f64) -> Option<f64> {
        let dauer = self.t_ende - self.t_start;
        if dauer > 0.0
            && (self.y_ziel - self.y_start).abs() >= 1e-12
            && t >= self.t_start - eps
            && t < self.t_ende - eps
        {
            Some((dauer / 8.0).max(1e-12))
        } else {
            None
        }
    }
}

/// Gemeinsame Push-Pull-Ausgangsstufe (CMOS, TTL, NE555) mit exakter Kirchhoff-Bilanz über VDD/VSS.
#[derive(Clone, Copy, Debug)]
pub struct AusgangsStufe {
    pub r_oh: f64,
    pub r_ol: f64,
    pub u_drop_h: f64,
    pub u_drop_l: f64,
}

impl AusgangsStufe {
    /// Leitet R_OH, R_OL und Leerlaufabstände aus Datenblattwerten ab (ohne geratene Werte).
    pub fn aus_datenblatt(
        u_dd_ref: f64,
        u_oh: f64,
        i_oh: f64,
        r_oh_opt: Option<f64>,
        u_oh_abstand_opt: Option<f64>,
        u_ol: f64,
        i_ol: f64,
        r_ol_opt: Option<f64>,
        u_ol_abstand_opt: Option<f64>,
    ) -> Self {
        let i_oh_abs = i_oh.abs().max(1e-12);
        let (r_oh, u_drop_h) = if let Some(r) = r_oh_opt {
            let drop = u_oh_abstand_opt
                .unwrap_or_else(|| (u_dd_ref - u_oh - r * i_oh_abs).max(0.0));
            (r.max(1e-6), drop)
        } else {
            let drop = u_oh_abstand_opt.unwrap_or(0.0);
            let r = ((u_dd_ref - u_oh - drop) / i_oh_abs).max(1e-3);
            (r, drop)
        };

        let i_ol_abs = i_ol.abs().max(1e-12);
        let (r_ol, u_drop_l) = if let Some(r) = r_ol_opt {
            let drop = u_ol_abstand_opt.unwrap_or_else(|| (u_ol - r * i_ol_abs).max(0.0));
            (r.max(1e-6), drop)
        } else {
            let drop = u_ol_abstand_opt.unwrap_or(0.0);
            let r = ((u_ol - drop) / i_ol_abs).max(1e-3);
            (r, drop)
        };

        Self {
            r_oh,
            r_ol,
            u_drop_h,
            u_drop_l,
        }
    }

    /// Effektive High-/Low-Leitwerte und ihre Ableitungen nach `y ∈ [0, 1]`.
    /// Mit `g_eff(y) = y/R_OH + (1−y)/R_OL`, `g_h = y·g_eff`, `g_l = (1−y)·g_eff` gilt
    /// im Leerlauf exakt `U_Y = U_OL + y·(U_OH − U_OL)` (unabhängig von R_OH/R_OL),
    /// und an den Endpunkten exakt `R_aus(1) = R_OH` bzw. `R_aus(0) = R_OL`.
    #[inline]
    pub fn g_und_dg(&self, yc: f64) -> (f64, f64, f64, f64) {
        let g_oh = 1.0 / self.r_oh;
        let g_ol = 1.0 / self.r_ol;
        let g_eff = yc * g_oh + (1.0 - yc) * g_ol;
        let dg_eff = g_oh - g_ol;
        let g_h = yc * g_eff;
        let dg_h = g_eff + yc * dg_eff;
        let g_l = (1.0 - yc) * g_eff;
        let dg_l = -g_eff + (1.0 - yc) * dg_eff;
        (g_h, dg_h, g_l, dg_l)
    }

    /// Berechnet `(i_h, i_l)` bei gegebenem normiertem Pegel `y ∈ [0, 1]`, `v_dd`, `u_y`:
    /// `i_h` fließt von VDD nach Y, `i_l` fließt von Y nach VSS.
    #[inline]
    pub fn stroeme(&self, y: f64, v_dd: f64, u_y: f64) -> (f64, f64) {
        let yc = y.clamp(0.0, 1.0);
        let (hv, _) = hermite_vers(v_dd);
        let u_dh = self.u_drop_h * hv;
        let u_dl = self.u_drop_l * hv;
        let (g_h, _, g_l, _) = self.g_und_dg(yc);
        let i_h = g_h * (v_dd - u_dh - u_y);
        let i_l = g_l * (u_y - u_dl);
        (i_h, i_l)
    }

    /// Stempelt die Push-Pull-Ausgangsstufe bei gegebenem `y` samt Ableitungen `dy_dvdd` und
    /// optionalen Steuerknoten `(steuer_knoten, dy_du)` in das MNA-System.
    /// Rückgabe: `(i_h, i_l)`.
    #[allow(clippy::too_many_arguments)]
    pub fn stempel(
        &self,
        vdd: Knoten,
        vss: Knoten,
        y_k: Knoten,
        y: f64,
        v_dd: f64,
        u_y: f64,
        dy_dvdd: f64,
        steuer: &[(Knoten, f64, f64)], // (knoten, u_k, dy/du_k)
        mna: &mut MnaSystem,
    ) -> (f64, f64) {
        let yc = y.clamp(0.0, 1.0);
        let im_bereich = y > 0.0 && y < 1.0;
        let dy_dv = if im_bereich { dy_dvdd } else { 0.0 };
        let (hv, dhv) = hermite_vers(v_dd);
        let u_dh = self.u_drop_h * hv;
        let du_dh = self.u_drop_h * dhv;
        let u_dl = self.u_drop_l * hv;
        let du_dl = self.u_drop_l * dhv;
        let (g_h, dg_h, g_l, dg_l) = self.g_und_dg(yc);

        // High-Zweig: i_h = g_h(yc) * (v_dd - u_dh - u_y), von VDD nach Y
        let d_h = v_dd - u_dh - u_y;
        let i_h = g_h * d_h;
        let g_h_vdd = g_h * (1.0 - du_dh) + (d_h * dg_h) * dy_dv;
        let g_h_uy = -g_h;
        let mut i_h_eq = i_h - g_h_vdd * v_dd - g_h_uy * u_y;

        if g_h_vdd != 0.0 {
            mna.vccs(vdd, y_k, vdd, vss, g_h_vdd);
        }
        if g_h_uy != 0.0 {
            mna.vccs(vdd, y_k, y_k, vss, g_h_uy);
        }
        if im_bereich {
            for &(sk, uk, dy_duk) in steuer {
                let g_j = (d_h * dg_h) * dy_duk;
                if g_j != 0.0 {
                    mna.vccs(vdd, y_k, sk, vss, g_j);
                    i_h_eq -= g_j * uk;
                }
            }
        }
        if i_h_eq != 0.0 {
            mna.strom(vdd, y_k, i_h_eq);
        }
        mna.zweig_strom_skala(vdd, y_k, i_h);

        // Low-Zweig: i_l = g_l(yc) * (u_y - u_dl), von Y nach VSS
        let d_l = u_y - u_dl;
        let i_l = g_l * d_l;
        let g_l_vdd = -g_l * du_dl + (d_l * dg_l) * dy_dv;
        let g_l_uy = g_l;
        let mut i_l_eq = i_l - g_l_vdd * v_dd - g_l_uy * u_y;

        if g_l_vdd != 0.0 {
            mna.vccs(y_k, vss, vdd, vss, g_l_vdd);
        }
        if g_l_uy != 0.0 {
            mna.vccs(y_k, vss, y_k, vss, g_l_uy);
        }
        if im_bereich {
            for &(sk, uk, dy_duk) in steuer {
                let g_j = (d_l * dg_l) * dy_duk;
                if g_j != 0.0 {
                    mna.vccs(y_k, vss, sk, vss, g_j);
                    i_l_eq -= g_j * uk;
                }
            }
        }
        if i_l_eq != 0.0 {
            mna.strom(y_k, vss, i_l_eq);
        }
        mna.zweig_strom_skala(y_k, vss, i_l);

        (i_h, i_l)
    }

    /// Kleinsignal-Stempel für AC um den Arbeitspunkt.
    #[allow(clippy::too_many_arguments)]
    pub fn stempel_ac(
        &self,
        vdd: Knoten,
        vss: Knoten,
        y_k: Knoten,
        y: f64,
        v_dd: f64,
        u_y: f64,
        dy_dvdd: f64,
        steuer: &[(Knoten, Komplex)], // (knoten, dy/du_k komplex)
        mna: &mut MnaKomplex,
    ) {
        let yc = y.clamp(0.0, 1.0);
        let im_bereich = y > 0.0 && y < 1.0;
        let dy_dv = if im_bereich { dy_dvdd } else { 0.0 };
        let (hv, dhv) = hermite_vers(v_dd);
        let u_dh = self.u_drop_h * hv;
        let du_dh = self.u_drop_h * dhv;
        let u_dl = self.u_drop_l * hv;
        let du_dl = self.u_drop_l * dhv;
        let (g_h, dg_h, g_l, dg_l) = self.g_und_dg(yc);

        let d_h = v_dd - u_dh - u_y;
        let g_h_vdd = g_h * (1.0 - du_dh) + (d_h * dg_h) * dy_dv;
        if g_h_vdd != 0.0 {
            mna.vccs(vdd, y_k, vdd, vss, Komplex::reell(g_h_vdd));
        }
        if g_h != 0.0 {
            mna.vccs(vdd, y_k, y_k, vss, Komplex::reell(-g_h));
        }
        if im_bereich {
            let f_h = d_h * dg_h;
            for &(sk, dy) in steuer {
                let g = dy * Komplex::reell(f_h);
                if g.re != 0.0 || g.im != 0.0 {
                    mna.vccs(vdd, y_k, sk, vss, g);
                }
            }
        }

        let d_l = u_y - u_dl;
        let g_l_vdd = -g_l * du_dl + (d_l * dg_l) * dy_dv;
        if g_l_vdd != 0.0 {
            mna.vccs(y_k, vss, vdd, vss, Komplex::reell(g_l_vdd));
        }
        if g_l != 0.0 {
            mna.vccs(y_k, vss, y_k, vss, Komplex::reell(g_l));
        }
        if im_bereich {
            let f_l = d_l * dg_l;
            for &(sk, dy) in steuer {
                let g = dy * Komplex::reell(f_l);
                if g.re != 0.0 || g.im != 0.0 {
                    mna.vccs(y_k, vss, sk, vss, g);
                }
            }
        }
    }
}

/// Stempelt den Eingangs- und Ruhestrom eines TTL-/CMOS-Eingangs mit exakter Kirchhoff-Bilanz.
/// Rückgabe: `(i_em, i_ih, i_g)`: `i_em` fließt von VDD nach `a_k`, `i_ih + i_g` von `a_k` nach VSS.
#[allow(clippy::too_many_arguments)]
pub fn stempel_eingang(
    vdd: Knoten,
    vss: Knoten,
    a_k: Knoten,
    v_dd: f64,
    u_a: f64,
    u_t: f64,
    g_ein: f64,
    i_il_mag: f64,
    i_ih_mag: f64,
    mna: &mut MnaSystem,
) -> (f64, f64, f64) {
    let mut i_g = 0.0;
    if g_ein > 0.0 {
        mna.leitwert(a_k, vss, g_ein);
        i_g = g_ein * u_a;
        mna.zweig_strom_skala(a_k, vss, i_g);
    }

    if i_il_mag == 0.0 && i_ih_mag == 0.0 {
        return (0.0, 0.0, i_g);
    }

    let z = ((u_a - u_t) / TTL_U_K).clamp(-40.0, 40.0);
    let th = z.tanh();
    let s = 0.5 * (1.0 + th);
    let ds_du = 0.5 * (1.0 - th * th) / TTL_U_K;
    let (hv, dhv) = hermite_vers(v_dd);

    let mut i_em = 0.0;
    if i_il_mag > 0.0 {
        i_em = i_il_mag * hv * (1.0 - s);
        let di_du = -i_il_mag * hv * ds_du;
        let di_dvdd = i_il_mag * dhv * (1.0 - s);
        let i_eq = i_em - di_du * u_a - di_dvdd * v_dd;
        if di_du != 0.0 {
            mna.vccs(vdd, a_k, a_k, vss, di_du);
        }
        if di_dvdd != 0.0 {
            mna.vccs(vdd, a_k, vdd, vss, di_dvdd);
        }
        if i_eq != 0.0 {
            mna.strom(vdd, a_k, i_eq);
        }
        mna.zweig_strom_skala(vdd, a_k, i_em);
    }

    let mut i_ih = 0.0;
    if i_ih_mag > 0.0 {
        i_ih = i_ih_mag * hv * s;
        let di_du = i_ih_mag * hv * ds_du;
        let di_dvdd = i_ih_mag * dhv * s;
        let i_eq = i_ih - di_du * u_a - di_dvdd * v_dd;
        if di_du != 0.0 {
            mna.vccs(a_k, vss, a_k, vss, di_du);
        }
        if di_dvdd != 0.0 {
            mna.vccs(a_k, vss, vdd, vss, di_dvdd);
        }
        if i_eq != 0.0 {
            mna.strom(a_k, vss, i_eq);
        }
        mna.zweig_strom_skala(a_k, vss, i_ih);
    }

    (i_em, i_ih, i_g)
}

/// Berechnet die Eingangsströme `(i_em, i_ih, i_g)` ohne Stempeln (für Ausgabe & Residuen).
#[inline]
pub fn eingang_stroeme(
    v_dd: f64,
    u_a: f64,
    u_t: f64,
    g_ein: f64,
    i_il_mag: f64,
    i_ih_mag: f64,
) -> (f64, f64, f64) {
    let i_g = g_ein * u_a;
    if i_il_mag == 0.0 && i_ih_mag == 0.0 {
        return (0.0, 0.0, i_g);
    }
    let z = ((u_a - u_t) / TTL_U_K).clamp(-40.0, 40.0);
    let s = 0.5 * (1.0 + z.tanh());
    let (hv, _) = hermite_vers(v_dd);
    (i_il_mag * hv * (1.0 - s), i_ih_mag * hv * s, i_g)
}

/// Stempelt den glatt mit `hermite_vers(V_DD)` aktivierten Ruhestrom zwischen `VDD` und `VSS`.
pub fn stempel_ruhestrom(
    vdd: Knoten,
    vss: Knoten,
    v_dd: f64,
    i_ruhe: f64,
    mna: &mut MnaSystem,
) -> f64 {
    if i_ruhe <= 0.0 {
        return 0.0;
    }
    let (hv, dhv) = hermite_vers(v_dd);
    let i_q = i_ruhe * hv;
    let g_q = i_ruhe * dhv;
    let i_eq = i_q - g_q * v_dd;
    if g_q != 0.0 {
        mna.vccs(vdd, vss, vdd, vss, g_q);
    }
    if i_eq != 0.0 {
        mna.strom(vdd, vss, i_eq);
    }
    mna.zweig_strom_skala(vdd, vss, i_q);
    i_q
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LogikFunktion {
    Nand,
    Nor,
    And,
    Or,
    Not,
    Xor,
}

impl LogikFunktion {
    pub fn lesen(s: &str) -> Result<Self, String> {
        match s {
            "nand" => Ok(Self::Nand),
            "nor" => Ok(Self::Nor),
            "and" => Ok(Self::And),
            "or" => Ok(Self::Or),
            "not" => Ok(Self::Not),
            "xor" => Ok(Self::Xor),
            "" => Err("funktion fehlt (erlaubt: nand, nor, and, or, not, xor).".into()),
            _ => Err(format!(
                "Unbekannte Logikfunktion „{s}“ (erlaubt: nand, nor, and, or, not, xor)."
            )),
        }
    }

    pub fn name(&self) -> &'static str {
        match self {
            Self::Nand => "nand",
            Self::Nor => "nor",
            Self::And => "and",
            Self::Or => "or",
            Self::Not => "not",
            Self::Xor => "xor",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub enum LogikSchwelle {
    /// Verhältnisabhängige Schwellen (CMOS, z. B. CD4011UB: 0,2·VDD / 0,8·VDD).
    Relativ { il_rel: f64, ih_rel: f64 },
    /// Feste absolute Schwellen gegen VSS (TTL, z. B. SN7410: 0,8 V / 2,0 V).
    Absolut { il: f64, ih: f64 },
}

impl LogikSchwelle {
    /// Liefert `(u_m, du, du_m/dv_dd, d_du/dv_dd)`.
    #[inline]
    pub fn auswerten(&self, v_dd: f64) -> (f64, f64, f64, f64) {
        match *self {
            Self::Relativ { il_rel, ih_rel } => {
                let (ve, dve) = vdd_eff_schwelle(v_dd);
                let m = 0.5 * (il_rel + ih_rel);
                let d = 0.5 * (ih_rel - il_rel).max(1e-3);
                (m * ve, d * ve, m * dve, d * dve)
            }
            Self::Absolut { il, ih } => (0.5 * (il + ih), 0.5 * (ih - il).max(1e-3), 0.0, 0.0),
        }
    }
}

/// Glattes (C¹/C^∞) Logikgatter-Modell nach RECHENWERK.md Abschnitt 12.3.
#[derive(Clone, Debug)]
pub struct LogikGeraet {
    pub funktion: LogikFunktion,
    pub eingaenge: Vec<Knoten>,
    pub eingang_namen: Vec<String>,
    pub aus: Knoten,
    pub vdd: Knoten,
    pub vss: Knoten,
    /// Optionaler innerer Polknoten v_y ∈ [0, 1] für Verzögerung und Flanken im Zeitbereich.
    pub v_y: Knoten,
    pub schwelle: LogikSchwelle,
    pub steilheit: f64,
    pub ausgang: AusgangsStufe,
    /// Eingangs-Leckleitwert gegen VSS (CMOS: I_IN / U_IN_ref).
    pub g_ein: f64,
    /// Betrag des Low-Eingangsstroms aus dem Pin heraus (TTL: |I_IL|, 0 bei CMOS).
    pub i_il_mag: f64,
    /// High-Eingangsstrom in den Pin hinein (TTL: I_IH, 0 bei CMOS).
    pub i_ih_mag: f64,
    pub i_ruhe: f64,
    pub c_ein: f64,
    /// Zeitkonstanten der Ausgangsflanke (C_y / g_y) für L->H und H->L.
    pub tau_lh: f64,
    pub tau_hl: f64,
    /// Reine Laufzeit-Totzeiten (t_pd − τ·ln 2)+ für L->H und H->L.
    pub t_d_lh: f64,
    pub t_d_hl: f64,
    /// Im Zeitbereich vom Zeitschritt-Löser gesetzter verzögerter Zielwert y_soll(t − t_d).
    pub y_delay_override: Option<f64>,
    pub grund: String,
}

impl LogikGeraet {
    #[allow(clippy::too_many_arguments)]
    pub fn neu(
        funktion: LogikFunktion,
        eingaenge: Vec<Knoten>,
        eingang_namen: Vec<String>,
        aus: Knoten,
        vdd: Knoten,
        vss: Knoten,
        v_y: Knoten,
        schwelle: LogikSchwelle,
        steilheit: f64,
        ausgang: AusgangsStufe,
        g_ein: f64,
        i_il_mag: f64,
        i_ih_mag: f64,
        i_ruhe: f64,
        c_ein: f64,
        t_plh: f64,
        t_phl: f64,
        t_r: f64,
        t_f: f64,
        grund: String,
    ) -> Self {
        let ln2 = std::f64::consts::LN_2;
        let ln9 = 9.0_f64.ln();
        let tau_lh = if t_r > 0.0 {
            t_r / ln9
        } else if t_plh > 0.0 {
            t_plh / ln2
        } else {
            0.0
        };
        let tau_hl = if t_f > 0.0 {
            t_f / ln9
        } else if t_phl > 0.0 {
            t_phl / ln2
        } else {
            0.0
        };
        let t_d_lh = if t_r > 0.0 && t_plh > 0.0 {
            (t_plh - tau_lh * ln2).max(0.0)
        } else {
            0.0
        };
        let t_d_hl = if t_f > 0.0 && t_phl > 0.0 {
            (t_phl - tau_hl * ln2).max(0.0)
        } else {
            0.0
        };
        Self {
            funktion,
            eingaenge,
            eingang_namen,
            aus,
            vdd,
            vss,
            v_y,
            schwelle,
            steilheit,
            ausgang,
            g_ein,
            i_il_mag,
            i_ih_mag,
            i_ruhe,
            c_ein,
            tau_lh,
            tau_hl,
            t_d_lh,
            t_d_hl,
            y_delay_override: None,
            grund,
        }
    }

    pub fn hat_dynamik(&self) -> bool {
        self.tau_lh > 0.0 || self.tau_hl > 0.0
    }

    pub fn hat_totzeit(&self) -> bool {
        self.t_d_lh > 0.0 || self.t_d_hl > 0.0
    }

    /// Wertet die statische C^∞-Übertragungsfunktion `y_stat(x)` sowie die partiellen Ableitungen
    /// `dy_du[j]` und `dy_dvdd` aus.
    pub fn y_statisch(&self, x: &[f64]) -> (f64, Vec<f64>, f64) {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        let (u_m, du, du_m_dv, d_du_dv) = self.schwelle.auswerten(v_dd);

        let n = self.eingaenge.len();
        let mut xi = Vec::with_capacity(n);
        let mut dxi_du = Vec::with_capacity(n);
        let mut dxi_dvdd = Vec::with_capacity(n);

        for &ek in &self.eingaenge {
            let u = potential(x, ek) - v_vss;
            let z_roh = self.steilheit * (u - u_m) / du;
            let z = z_roh.clamp(-40.0, 40.0);
            let th = z.tanh();
            let d_s = 0.5 * (1.0 - th * th);
            let dz_du = self.steilheit / du;
            let dz_dv = -self.steilheit * (du_m_dv * du + (u - u_m) * d_du_dv) / (du * du);
            xi.push(0.5 * (1.0 + th));
            dxi_du.push(d_s * dz_du);
            dxi_dvdd.push(d_s * dz_dv);
        }

        let mut dy_dxi = vec![0.0; n];
        let y = match self.funktion {
            LogikFunktion::And => {
                let mut prod = 1.0;
                for &v in &xi {
                    prod *= v;
                }
                for j in 0..n {
                    let mut p = 1.0;
                    for (i, &v) in xi.iter().enumerate() {
                        if i != j {
                            p *= v;
                        }
                    }
                    dy_dxi[j] = p;
                }
                prod
            }
            LogikFunktion::Nand => {
                let mut prod = 1.0;
                for &v in &xi {
                    prod *= v;
                }
                for j in 0..n {
                    let mut p = 1.0;
                    for (i, &v) in xi.iter().enumerate() {
                        if i != j {
                            p *= v;
                        }
                    }
                    dy_dxi[j] = -p;
                }
                1.0 - prod
            }
            LogikFunktion::Or => {
                let mut prod = 1.0;
                for &v in &xi {
                    prod *= 1.0 - v;
                }
                for j in 0..n {
                    let mut p = 1.0;
                    for (i, &v) in xi.iter().enumerate() {
                        if i != j {
                            p *= 1.0 - v;
                        }
                    }
                    dy_dxi[j] = p;
                }
                1.0 - prod
            }
            LogikFunktion::Nor => {
                let mut prod = 1.0;
                for &v in &xi {
                    prod *= 1.0 - v;
                }
                for j in 0..n {
                    let mut p = 1.0;
                    for (i, &v) in xi.iter().enumerate() {
                        if i != j {
                            p *= 1.0 - v;
                        }
                    }
                    dy_dxi[j] = -p;
                }
                prod
            }
            LogikFunktion::Not => {
                let v0 = xi.first().copied().unwrap_or(0.0);
                if !dy_dxi.is_empty() {
                    dy_dxi[0] = -1.0;
                }
                1.0 - v0
            }
            LogikFunktion::Xor => {
                let mut prod = 1.0;
                for &v in &xi {
                    prod *= 1.0 - 2.0 * v;
                }
                for j in 0..n {
                    let mut p = 1.0;
                    for (i, &v) in xi.iter().enumerate() {
                        if i != j {
                            p *= 1.0 - 2.0 * v;
                        }
                    }
                    dy_dxi[j] = p;
                }
                0.5 * (1.0 - prod)
            }
        };

        let mut dy_du = Vec::with_capacity(n);
        let mut dy_dvdd = 0.0;
        for j in 0..n {
            dy_du.push(dy_dxi[j] * dxi_du[j]);
            dy_dvdd += dy_dxi[j] * dxi_dvdd[j];
        }
        (y, dy_du, dy_dvdd)
    }

    /// Effektiver Leitwert am inneren Flankenpol v_y (glatt zwischen g_lh und g_hl).
    #[inline]
    fn pol_leitwert(&self, diff: f64) -> (f64, f64) {
        let g_lh = if self.tau_lh > 0.0 {
            LOGIK_C_Y / self.tau_lh
        } else if self.tau_hl > 0.0 {
            LOGIK_C_Y / self.tau_hl
        } else {
            1.0
        };
        let g_hl = if self.tau_hl > 0.0 {
            LOGIK_C_Y / self.tau_hl
        } else {
            g_lh
        };
        if (g_lh - g_hl).abs() <= 1e-15 * g_lh.max(g_hl) {
            return (g_lh, 0.0);
        }
        let z = (diff / 0.02).clamp(-40.0, 40.0);
        let th = z.tanh();
        let g = 0.5 * (g_lh + g_hl) + 0.5 * (g_lh - g_hl) * th;
        let dg_ddiff = 0.5 * (g_lh - g_hl) * (1.0 - th * th) / 0.02;
        (g, dg_ddiff)
    }

    /// Berechnet alle statischen Pinströme in Pin-Reihenfolge `[Y, VDD, VSS, A1, ..., An]`
    /// (Zählrichtung: IN den Pin hinein, sodass Σ I_pin = 0 exakt gilt).
    pub fn pin_stroeme(&self, x: &[f64]) -> Vec<f64> {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        let u_y = potential(x, self.aus) - v_vss;
        let (u_m, _, _, _) = self.schwelle.auswerten(v_dd);

        let y = if let Some(vy) = self.v_y {
            potential(x, Some(vy))
        } else {
            self.y_statisch(x).0
        };
        let (i_h, i_l) = self.ausgang.stroeme(y, v_dd, u_y);
        let (hv, _) = hermite_vers(v_dd);
        let i_q = self.i_ruhe * hv;

        let mut i_vdd = i_q + i_h;
        let mut i_vss = -i_q - i_l;
        let i_y = i_l - i_h;

        let mut i_ein = Vec::with_capacity(self.eingaenge.len());
        for &ek in &self.eingaenge {
            let u_a = potential(x, ek) - v_vss;
            let (i_em, i_ih, i_g) =
                eingang_stroeme(v_dd, u_a, u_m, self.g_ein, self.i_il_mag, self.i_ih_mag);
            i_vdd += i_em;
            i_vss -= i_ih + i_g;
            i_ein.push(i_ih + i_g - i_em);
        }

        let mut alle = Vec::with_capacity(3 + i_ein.len());
        alle.push(i_y);
        alle.push(i_vdd);
        alle.push(i_vss);
        alle.extend(i_ein);
        alle
    }

    /// Kleinsignal-Pinströme im Frequenzbereich in Pin-Reihenfolge `[Y, VDD, VSS, A1, ..., An]`
    /// (Zählrichtung: IN den Pin hinein, Σ I_pin = 0 exakt).
    pub fn ac_pin_stroeme(&self, op_x: &[f64], xc: &[Komplex], omega: f64) -> Vec<Komplex> {
        let vk = |k| potential_komplex(xc, k);
        let v_vss_op = potential(op_x, self.vss);
        let v_dd_op = potential(op_x, self.vdd) - v_vss_op;
        let u_y_op = potential(op_x, self.aus) - v_vss_op;
        let (u_m, _, _, _) = self.schwelle.auswerten(v_dd_op);
        let (hv, dhv) = hermite_vers(v_dd_op);

        let dv_vss = vk(self.vss);
        let dv_dd = vk(self.vdd) - dv_vss;
        let du_y = vk(self.aus) - dv_vss;

        let mut i_vdd = dv_dd * Komplex::reell(self.i_ruhe * dhv);
        let mut i_vss = -i_vdd;

        let mut i_ein = Vec::with_capacity(self.eingaenge.len());
        for &ek in &self.eingaenge {
            let du_a = vk(ek) - dv_vss;
            let mut i_g = du_a * Komplex::neu(self.g_ein, omega * self.c_ein);
            let mut i_em = Komplex::NULL;
            if self.i_il_mag > 0.0 || self.i_ih_mag > 0.0 {
                let u_a_op = potential(op_x, ek) - v_vss_op;
                let z = ((u_a_op - u_m) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds_du = 0.5 * (1.0 - th * th) / TTL_U_K;
                if self.i_il_mag > 0.0 {
                    i_em = du_a * Komplex::reell(-self.i_il_mag * hv * ds_du)
                        + dv_dd * Komplex::reell(self.i_il_mag * dhv * (1.0 - s));
                }
                if self.i_ih_mag > 0.0 {
                    i_g = i_g
                        + du_a * Komplex::reell(self.i_ih_mag * hv * ds_du)
                        + dv_dd * Komplex::reell(self.i_ih_mag * dhv * s);
                }
            }
            i_vdd = i_vdd + i_em;
            i_vss = i_vss - i_g;
            i_ein.push(i_g - i_em);
        }

        let (y_stat, dy_du, dy_dvdd) = self.y_statisch(op_x);
        let yc = y_stat.clamp(0.0, 1.0);
        let im_bereich = y_stat > 0.0 && y_stat < 1.0;
        let dy_ac = if !im_bereich {
            Komplex::NULL
        } else if let Some(vy) = self.v_y {
            vk(Some(vy))
        } else {
            let mut acc = dv_dd * Komplex::reell(dy_dvdd);
            for (j, &ek) in self.eingaenge.iter().enumerate() {
                acc = acc + (vk(ek) - dv_vss) * Komplex::reell(dy_du[j]);
            }
            acc
        };

        let u_dh = self.ausgang.u_drop_h * hv;
        let du_dh = self.ausgang.u_drop_h * dhv;
        let u_dl = self.ausgang.u_drop_l * hv;
        let du_dl = self.ausgang.u_drop_l * dhv;

        let (g_h, dg_h, g_l, dg_l) = self.ausgang.g_und_dg(yc);
        let d_h = v_dd_op - u_dh - u_y_op;
        let i_h = dv_dd * Komplex::reell(g_h * (1.0 - du_dh))
            - du_y * Komplex::reell(g_h)
            + dy_ac * Komplex::reell(d_h * dg_h);

        let d_l = u_y_op - u_dl;
        let i_l = dv_dd * Komplex::reell(-g_l * du_dl)
            + du_y * Komplex::reell(g_l)
            + dy_ac * Komplex::reell(d_l * dg_l);

        i_vdd = i_vdd + i_h;
        i_vss = i_vss - i_l;
        let i_y = i_l - i_h;

        let mut alle = Vec::with_capacity(3 + i_ein.len());
        alle.push(i_y);
        alle.push(i_vdd);
        alle.push(i_vss);
        alle.extend(i_ein);
        alle
    }

    pub fn zustand_text(&self, x: &[f64]) -> &'static str {
        let y = if let Some(vy) = self.v_y {
            potential(x, Some(vy))
        } else {
            self.y_statisch(x).0
        };
        if y >= 0.8 {
            "high"
        } else if y <= 0.2 {
            "low"
        } else {
            "uebergang"
        }
    }

    pub fn kleinsignal_json(&self, x: &[f64]) -> Json {
        let (y, _, _) = self.y_statisch(x);
        obj!(
            "funktion" => self.funktion.name(),
            "y_norm" => y,
            "R_OH" => self.ausgang.r_oh,
            "R_OL" => self.ausgang.r_ol
        )
    }

    pub fn stempel_intern(&self, x: &[f64], mna: &mut MnaSystem) {
        let v_vss = potential(x, self.vss);
        let v_dd = potential(x, self.vdd) - v_vss;
        let u_y = potential(x, self.aus) - v_vss;
        let (u_m, _, _, _) = self.schwelle.auswerten(v_dd);

        // 1. Eingänge (CMOS-Leckleitwert + TTL I_IL / I_IH)
        for &ek in &self.eingaenge {
            let u_a = potential(x, ek) - v_vss;
            stempel_eingang(
                self.vdd,
                self.vss,
                ek,
                v_dd,
                u_a,
                u_m,
                self.g_ein,
                self.i_il_mag,
                self.i_ih_mag,
                mna,
            );
        }

        // 2. Ruhestrom VDD -> VSS
        stempel_ruhestrom(self.vdd, self.vss, v_dd, self.i_ruhe, mna);

        // 3. Übertragungsfunktion & Ausgangsstufe
        if let Some(vy) = self.v_y {
            let vp = potential(x, Some(vy));
            let (y_soll, dy_du, dy_dvdd) = if let Some(yd) = self.y_delay_override {
                (yd, vec![0.0; self.eingaenge.len()], 0.0)
            } else {
                self.y_statisch(x)
            };
            // Innerer Polknoten: i_pol = g_y(y_soll - vp) * (vp - y_soll) fließt aus v_y gegen Bezug
            let diff = y_soll - vp;
            let (g_y, dg_ddiff) = self.pol_leitwert(diff);
            let i_pol = -g_y * diff; // = g_y * (vp - y_soll)
            let di_ddiff = -g_y - dg_ddiff * diff;
            // d(i_pol)/d(vp) = -di_ddiff; d(i_pol)/d(y_soll) = +di_ddiff
            let g_vp = -di_ddiff;
            let mut i_eq = i_pol - g_vp * vp;
            mna.add_a(Some(vy), Some(vy), g_vp);
            if self.y_delay_override.is_none() {
                let d_vdd = di_ddiff * dy_dvdd;
                if d_vdd != 0.0 {
                    mna.vccs(Some(vy), None, self.vdd, self.vss, d_vdd);
                    i_eq -= d_vdd * v_dd;
                }
                for (j, &ek) in self.eingaenge.iter().enumerate() {
                    let dj = di_ddiff * dy_du[j];
                    if dj != 0.0 {
                        let u_a = potential(x, ek) - v_vss;
                        mna.vccs(Some(vy), None, ek, self.vss, dj);
                        i_eq -= dj * u_a;
                    }
                }
            }
            mna.add_b(Some(vy), -i_eq);
            mna.add_skala(Some(vy), (g_y * vp.abs()).max(g_y * y_soll.abs()).max(i_pol.abs()));

            // Ausgangsstufe gesteuert von v_y (d_y/d_vp = 1, Bezug None -> vss-Korrektur nicht nötig da v_y gegen 0 V!)
            // Achtung: AusgangsStufe::stempel erwartet Steuerknoten als Differenz (sk - vss).
            // Weil v_y gegen Bezug 0 V liegt, stempeln wir die v_y-Ableitung direkt auf v_y gegen None!
            self.stempel_ausgang_von_vy(vy, vp, v_dd, u_y, mna);
        } else {
            let (y_stat, dy_du, dy_dvdd) = self.y_statisch(x);
            let steuer: Vec<(Knoten, f64, f64)> = self
                .eingaenge
                .iter()
                .enumerate()
                .map(|(j, &ek)| (ek, potential(x, ek) - v_vss, dy_du[j]))
                .collect();
            self.ausgang.stempel(
                self.vdd, self.vss, self.aus, y_stat, v_dd, u_y, dy_dvdd, &steuer, mna,
            );
        }
    }

    fn stempel_ausgang_von_vy(
        &self,
        vy: usize,
        vp: f64,
        v_dd: f64,
        u_y: f64,
        mna: &mut MnaSystem,
    ) {
        let yc = vp.clamp(0.0, 1.0);
        let im_bereich = vp > 0.0 && vp < 1.0;
        let (hv, dhv) = hermite_vers(v_dd);
        let u_dh = self.ausgang.u_drop_h * hv;
        let du_dh = self.ausgang.u_drop_h * dhv;
        let u_dl = self.ausgang.u_drop_l * hv;
        let du_dl = self.ausgang.u_drop_l * dhv;

        let (g_h, dg_h, g_l, dg_l) = self.ausgang.g_und_dg(yc);

        // High-Zweig VDD -> Y
        let d_h = v_dd - u_dh - u_y;
        let i_h = g_h * d_h;
        let g_h_vdd = g_h * (1.0 - du_dh);
        let g_h_uy = -g_h;
        let g_h_vp = if im_bereich { d_h * dg_h } else { 0.0 };
        let i_h_eq = i_h - g_h_vdd * v_dd - g_h_uy * u_y - g_h_vp * vp;
        if g_h_vdd != 0.0 {
            mna.vccs(self.vdd, self.aus, self.vdd, self.vss, g_h_vdd);
        }
        if g_h_uy != 0.0 {
            mna.vccs(self.vdd, self.aus, self.aus, self.vss, g_h_uy);
        }
        if g_h_vp != 0.0 {
            mna.vccs(self.vdd, self.aus, Some(vy), None, g_h_vp);
        }
        if i_h_eq != 0.0 {
            mna.strom(self.vdd, self.aus, i_h_eq);
        }
        mna.zweig_strom_skala(self.vdd, self.aus, i_h);

        // Low-Zweig Y -> VSS
        let d_l = u_y - u_dl;
        let i_l = g_l * d_l;
        let g_l_vdd = -g_l * du_dl;
        let g_l_uy = g_l;
        let g_l_vp = if im_bereich { d_l * dg_l } else { 0.0 };
        let i_l_eq = i_l - g_l_vdd * v_dd - g_l_uy * u_y - g_l_vp * vp;
        if g_l_vdd != 0.0 {
            mna.vccs(self.aus, self.vss, self.vdd, self.vss, g_l_vdd);
        }
        if g_l_uy != 0.0 {
            mna.vccs(self.aus, self.vss, self.aus, self.vss, g_l_uy);
        }
        if g_l_vp != 0.0 {
            mna.vccs(self.aus, self.vss, Some(vy), None, g_l_vp);
        }
        if i_l_eq != 0.0 {
            mna.strom(self.aus, self.vss, i_l_eq);
        }
        mna.zweig_strom_skala(self.aus, self.vss, i_l);
    }
}

impl GeraeteStempel for LogikGeraet {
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
        self.stempel_intern(x, mna);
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
        let u_y = potential(op_x, self.aus) - v_vss;
        let (u_m, _, _, _) = self.schwelle.auswerten(v_dd);
        let (hv, dhv) = hermite_vers(v_dd);

        for &ek in &self.eingaenge {
            if self.g_ein > 0.0 || self.c_ein > 0.0 {
                mna.admittanz(ek, self.vss, Komplex::neu(self.g_ein, omega * self.c_ein));
            }
            if self.i_il_mag > 0.0 || self.i_ih_mag > 0.0 {
                let u_a = potential(op_x, ek) - v_vss;
                let z = ((u_a - u_m) / TTL_U_K).clamp(-40.0, 40.0);
                let th = z.tanh();
                let s = 0.5 * (1.0 + th);
                let ds_du = 0.5 * (1.0 - th * th) / TTL_U_K;
                if self.i_il_mag > 0.0 {
                    mna.vccs(self.vdd, ek, ek, self.vss, Komplex::reell(-self.i_il_mag * hv * ds_du));
                    mna.vccs(self.vdd, ek, self.vdd, self.vss, Komplex::reell(self.i_il_mag * dhv * (1.0 - s)));
                }
                if self.i_ih_mag > 0.0 {
                    mna.vccs(ek, self.vss, ek, self.vss, Komplex::reell(self.i_ih_mag * hv * ds_du));
                    mna.vccs(ek, self.vss, self.vdd, self.vss, Komplex::reell(self.i_ih_mag * dhv * s));
                }
            }
        }
        if self.i_ruhe > 0.0 && dhv != 0.0 {
            mna.vccs(self.vdd, self.vss, self.vdd, self.vss, Komplex::reell(self.i_ruhe * dhv));
        }

        let (y_stat, dy_du, dy_dvdd) = self.y_statisch(op_x);
        if let Some(vy) = self.v_y {
            let (g_y, _) = self.pol_leitwert(0.0);
            let t_d = 0.5 * (self.t_d_lh + self.t_d_hl);
            let phase = Komplex::neu((-omega * t_d).cos(), (-omega * t_d).sin());
            mna.admittanz(Some(vy), None, Komplex::neu(g_y, omega * LOGIK_C_Y));
            let k_vdd = phase * Komplex::reell(-g_y * dy_dvdd);
            if k_vdd.re != 0.0 || k_vdd.im != 0.0 {
                mna.vccs(Some(vy), None, self.vdd, self.vss, k_vdd);
            }
            for (j, &ek) in self.eingaenge.iter().enumerate() {
                let kj = phase * Komplex::reell(-g_y * dy_du[j]);
                if kj.re != 0.0 || kj.im != 0.0 {
                    mna.vccs(Some(vy), None, ek, self.vss, kj);
                }
            }
            let yc = y_stat.clamp(0.0, 1.0);
            let im_bereich = y_stat > 0.0 && y_stat < 1.0;
            let u_dh = self.ausgang.u_drop_h * hv;
            let du_dh = self.ausgang.u_drop_h * dhv;
            let u_dl = self.ausgang.u_drop_l * hv;
            let du_dl = self.ausgang.u_drop_l * dhv;
            let (g_h, dg_h, g_l, dg_l) = self.ausgang.g_und_dg(yc);
            let d_h = v_dd - u_dh - u_y;
            mna.vccs(self.vdd, self.aus, self.vdd, self.vss, Komplex::reell(g_h * (1.0 - du_dh)));
            mna.vccs(self.vdd, self.aus, self.aus, self.vss, Komplex::reell(-g_h));
            if im_bereich {
                mna.vccs(self.vdd, self.aus, Some(vy), None, Komplex::reell(d_h * dg_h));
            }
            let d_l = u_y - u_dl;
            mna.vccs(self.aus, self.vss, self.vdd, self.vss, Komplex::reell(-g_l * du_dl));
            mna.vccs(self.aus, self.vss, self.aus, self.vss, Komplex::reell(g_l));
            if im_bereich {
                mna.vccs(self.aus, self.vss, Some(vy), None, Komplex::reell(d_l * dg_l));
            }
        } else {
            let steuer: Vec<(Knoten, Komplex)> = self
                .eingaenge
                .iter()
                .enumerate()
                .map(|(j, &ek)| (ek, Komplex::reell(dy_du[j])))
                .collect();
            self.ausgang.stempel_ac(
                self.vdd, self.vss, self.aus, y_stat, v_dd, u_y, dy_dvdd, &steuer, mna,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hermite_rampe_und_10_90_exakt() {
        assert_eq!(hermite_01(-0.1), (0.0, 0.0));
        assert_eq!(hermite_01(0.0), (0.0, 0.0));
        assert_eq!(hermite_01(0.5), (0.5, 1.5));
        assert_eq!(hermite_01(1.0), (1.0, 0.0));
        assert_eq!(hermite_01(1.5), (1.0, 0.0));
        // 10 %- und 90 %-Punkte überprüfen
        let s10 = 0.5 - 0.5 * HERMITE_10_90;
        let s90 = 0.5 + 0.5 * HERMITE_10_90;
        assert!((hermite_01(s10).0 - 0.1).abs() < 1e-12);
        assert!((hermite_01(s90).0 - 0.9).abs() < 1e-12);
        // 20 %- und 80 %-Punkte überprüfen
        let s20 = 0.5 - 0.5 * HERMITE_20_80;
        let s80 = 0.5 + 0.5 * HERMITE_20_80;
        assert!((hermite_01(s20).0 - 0.2).abs() < 1e-12);
        assert!((hermite_01(s80).0 - 0.8).abs() < 1e-12);
    }

    #[test]
    fn logik_ableitungen_numerisch_geprueft() {
        let g = LogikGeraet::neu(
            LogikFunktion::Nand,
            vec![Some(0), Some(1)],
            vec!["A1".into(), "A2".into()],
            Some(2),
            Some(3),
            None,
            None,
            LogikSchwelle::Relativ {
                il_rel: 0.2,
                ih_rel: 0.8,
            },
            LOGIK_STEILHEIT_STANDARD,
            AusgangsStufe::aus_datenblatt(5.0, 4.6, -0.001, None, None, 0.4, 0.001, None, None),
            1e-11 / 18.0,
            0.0,
            0.0,
            2.5e-9,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            "Test".into(),
        );
        let x = [3.1_f64, 4.2, 2.3, 5.0];
        let (_y0, dy_du, dy_dvdd) = g.y_statisch(&x);
        let eps = 1e-7;
        for j in 0..2 {
            let mut xp = x;
            let mut xm = x;
            xp[j] += eps;
            xm[j] -= eps;
            let num = (g.y_statisch(&xp).0 - g.y_statisch(&xm).0) / (2.0 * eps);
            assert!((num - dy_du[j]).abs() < 1e-7, "dy/du[{j}]: {num} vs {}", dy_du[j]);
        }
        let mut xp = x;
        let mut xm = x;
        xp[3] += eps;
        xm[3] -= eps;
        let num_v = (g.y_statisch(&xp).0 - g.y_statisch(&xm).0) / (2.0 * eps);
        assert!((num_v - dy_dvdd).abs() < 1e-7, "dy/dvdd: {num_v} vs {dy_dvdd}");
    }

    #[test]
    fn ausgangsstufe_asymmetrisch_leerlauf_linear_und_ableitungen() {
        // SN7410: R_OH = 130 Ω, R_OL = 12,5 Ω, U_OH_leerlauf = 3,452 V bei V_DD = 5 V
        let a = AusgangsStufe::aus_datenblatt(
            5.0,
            3.4,
            -0.0004,
            Some(130.0),
            None,
            0.2,
            0.016,
            None,
            None,
        );
        let u_oh = 5.0 - a.u_drop_h;
        for &y in &[0.0, 0.25, 0.5, 0.75, 1.0] {
            let u_leer = a.u_drop_l + y * (u_oh - a.u_drop_l);
            let (ih, il) = a.stroeme(y, 5.0, u_leer);
            assert!(
                (ih - il).abs() < 1e-13,
                "Leerlauf bei y={y}: ih={ih} vs il={il}"
            );
        }
        // Numerische Prüfung von dg_h und dg_l
        let eps = 1e-7;
        for &y in &[0.15, 0.5, 0.85] {
            let (_, dgh, _, dgl) = a.g_und_dg(y);
            let (gh_p, _, gl_p, _) = a.g_und_dg(y + eps);
            let (gh_m, _, gl_m, _) = a.g_und_dg(y - eps);
            assert!(((gh_p - gh_m) / (2.0 * eps) - dgh).abs() < 1e-7);
            assert!(((gl_p - gl_m) / (2.0 * eps) - dgl).abs() < 1e-7);
        }
    }
}

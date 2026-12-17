use crate::aufbau::{Bericht, SimMeta, Teil};
use crate::format::{einheit, si};
use crate::json::{obj, Json};
use crate::modelle::Phase;
use crate::netz::{Gruppen, Plan};
use crate::sim::ersatz::{self, ErsatzPlan};
use crate::sim::geraete::lehrbuch::LehrbuchArt;
use crate::sim::geraete::linear::{LinearArt, PotiTeil};
use crate::sim::geraete::opv::opv_strom_aufteilung;
use crate::sim::geraete::Geraet;
use crate::sim::lu::LuReell;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaSystem, SimOptionen};
use crate::sim::newton::{self, Arbeitspunkt, NewtonFehler};
use crate::sim::quellen::Signal;
use crate::sim::{ohne_minus_null, GebautesNetz, Konvergenz};
use std::collections::HashMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verfahren {
    Trapez,
    Gear2,
    Euler,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StartModus {
    Arbeitspunkt,
    Anfangswerte,
}

#[derive(Clone, Debug)]
pub struct TranConfig {
    pub t_stop: f64,
    pub t_schritt: f64,
    pub t_max: f64,
    pub verfahren: Verfahren,
    pub start: StartModus,
    pub anfangswerte: HashMap<String, f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum SchrittMethode {
    Euler,
    Trapez,
    Gear2,
}

#[derive(Clone, Debug)]
enum SpeicherArt {
    Kondensator {
        teil_idx: usize,
        innen: Knoten,
        b: Knoten,
        c: f64,
        r_leck: Option<f64>,
    },
    Spule {
        teil_idx: usize,
        a: Knoten,
        b: Knoten,
        l: f64,
        r_dc: f64,
        zweig: usize,
    },
    DiodeKap {
        teil_idx: usize,
        a_int: Knoten,
        k: Knoten,
    },
    BjtBeKap {
        teil_idx: usize,
        b_int: Knoten,
        e_int: Knoten,
        pol: f64,
    },
    BjtBcKap {
        teil_idx: usize,
        b_int: Knoten,
        c_int: Knoten,
        pol: f64,
    },
    LinKap {
        teil_idx: usize,
        a: Knoten,
        b: Knoten,
        c: f64,
        /// 0 = CGSO, 1 = CGDO, 2 = CBD
        mos_rolle: u8,
    },
}

#[derive(Clone, Debug)]
struct Speicher {
    art: SpeicherArt,
    /// Historie der Ladung q (bzw. Fluss phi): [0] = aktuell t_n, [1] = t_{n-1}, [2] = t_{n-2}
    q: [f64; 3],
    /// Historie der Ableitung dq/dt (Strom i_C bzw. Induktionsspannung u_L): [0] = t_n, [1] = t_{n-1}
    d: [f64; 2],
}

impl Speicher {
    fn neu(art: SpeicherArt) -> Self {
        Self {
            art,
            q: [0.0; 3],
            d: [0.0; 2],
        }
    }

    fn ist_spule(&self) -> bool {
        matches!(self.art, SpeicherArt::Spule { .. })
    }

    /// Wertet Zustand q und Ableitung C=dq/du (bzw. phi und L) bei gegebener Lösung / Arbeitspunkt aus.
    fn zustand_und_steigung(
        &self,
        geraete: &[Geraet],
        x: &[f64],
        arbeit: Option<&[Arbeitspunkt]>,
        opt: &SimOptionen,
    ) -> (f64, f64, f64) {
        // Rückgabe: (u_oder_i, q_oder_phi, c_oder_l)
        match &self.art {
            SpeicherArt::Kondensator { innen, b, c, .. } => {
                let u = potential(x, *innen) - potential(x, *b);
                (u, *c * u, *c)
            }
            SpeicherArt::Spule { l, zweig, .. } => {
                let i = x[*zweig];
                (i, *l * i, *l)
            }
            SpeicherArt::DiodeKap {
                teil_idx, a_int, k, ..
            } => {
                let vd = match arbeit.and_then(|a| a.get(*teil_idx)) {
                    Some(Arbeitspunkt::Diode(v)) => *v,
                    Some(Arbeitspunkt::Optokoppler { vd, .. }) => *vd,
                    _ => potential(x, *a_int) - potential(x, *k),
                };
                match &geraete[*teil_idx] {
                    Geraet::Diode(d) => {
                        let aw = d.auswerten(vd, opt);
                        (vd, aw.q_ges, aw.c_j + aw.c_d)
                    }
                    Geraet::Optokoppler(ok) => {
                        let uce = potential(x, ok.c) - potential(x, ok.e);
                        let aw = ok.auswerten(vd, uce, opt);
                        (vd, aw.q_led, aw.c_j + aw.c_d)
                    }
                    _ => (vd, 0.0, 0.0),
                }
            }
            SpeicherArt::BjtBeKap {
                teil_idx,
                b_int,
                e_int,
                pol,
            } => {
                let (vbe, vbc) = match arbeit.and_then(|a| a.get(*teil_idx)) {
                    Some(Arbeitspunkt::Bjt(be, bc)) => (*be, *bc),
                    _ => {
                        if let Geraet::Bjt(b) = &geraete[*teil_idx] {
                            b.spannungen_aus_x(x)
                        } else {
                            (0.0, 0.0)
                        }
                    }
                };
                if let Geraet::Bjt(b) = &geraete[*teil_idx] {
                    let aw = b.auswerten(vbe, vbc, opt);
                    let u_ext = potential(x, *b_int) - potential(x, *e_int);
                    let _ = u_ext;
                    (*pol * vbe, *pol * aw.q_be, aw.c_be)
                } else {
                    (0.0, 0.0, 0.0)
                }
            }
            SpeicherArt::BjtBcKap {
                teil_idx,
                b_int,
                c_int,
                pol,
            } => {
                let (vbe, vbc) = match arbeit.and_then(|a| a.get(*teil_idx)) {
                    Some(Arbeitspunkt::Bjt(be, bc)) => (*be, *bc),
                    _ => {
                        if let Geraet::Bjt(b) = &geraete[*teil_idx] {
                            b.spannungen_aus_x(x)
                        } else {
                            (0.0, 0.0)
                        }
                    }
                };
                if let Geraet::Bjt(b) = &geraete[*teil_idx] {
                    let aw = b.auswerten(vbe, vbc, opt);
                    let _ = (b_int, c_int);
                    (*pol * vbc, *pol * aw.q_bc, aw.c_bc)
                } else {
                    (0.0, 0.0, 0.0)
                }
            }
            SpeicherArt::LinKap { a, b, c, .. } => {
                let u = potential(x, *a) - potential(x, *b);
                (u, *c * u, *c)
            }
        }
    }

    fn ableitung_aus_methode(&self, q_neu: f64, h: f64, h_alt: f64, m: SchrittMethode) -> f64 {
        match m {
            SchrittMethode::Euler => (q_neu - self.q[0]) / h,
            SchrittMethode::Trapez => (2.0 / h) * (q_neu - self.q[0]) - self.d[0],
            SchrittMethode::Gear2 => {
                let (a0, a1, a2) = gear2_koeff(h, h_alt);
                a0 * q_neu + a1 * self.q[0] + a2 * self.q[1]
            }
        }
    }

    fn stempel_begleitmodell(
        &self,
        geraete: &[Geraet],
        x: &[f64],
        arbeit: Option<&[Arbeitspunkt]>,
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        h: f64,
        h_alt: f64,
        m: SchrittMethode,
        nur_rhs: bool,
    ) {
        let (a0, rest_term) = match m {
            SchrittMethode::Euler => (1.0 / h, -self.q[0] / h),
            SchrittMethode::Trapez => (2.0 / h, -(2.0 / h) * self.q[0] - self.d[0]),
            SchrittMethode::Gear2 => {
                let (k0, k1, k2) = gear2_koeff(h, h_alt);
                (k0, k1 * self.q[0] + k2 * self.q[1])
            }
        };

        match &self.art {
            SpeicherArt::Spule { l, zweig, .. } => {
                // LinearGeraet::stempel_dc stempelt bereits v(a)-v(b)-r_dc*i = 0.
                // Wir ergänzen -a0*L auf der Diagonalen und rest_term auf der rechten Seite.
                if !nur_rhs {
                    mna.add_a(Some(*zweig), Some(*zweig), -a0 * *l);
                }
                mna.add_b(Some(*zweig), rest_term);
                let ul = a0 * *l * x[*zweig] + rest_term;
                mna.add_skala(Some(*zweig), ul.abs());
            }
            SpeicherArt::Kondensator { innen, b, c, .. } => {
                let g_eq = a0 * *c;
                if !nur_rhs {
                    mna.leitwert(*innen, *b, g_eq);
                }
                mna.strom(*innen, *b, rest_term);
                let u = potential(x, *innen) - potential(x, *b);
                mna.zweig_strom_skala(*innen, *b, g_eq * u + rest_term);
            }
            SpeicherArt::LinKap { a, b, c, .. } => {
                let g_eq = a0 * *c;
                if !nur_rhs {
                    mna.leitwert(*a, *b, g_eq);
                }
                mna.strom(*a, *b, rest_term);
                let u = potential(x, *a) - potential(x, *b);
                mna.zweig_strom_skala(*a, *b, g_eq * u + rest_term);
            }
            SpeicherArt::DiodeKap { a_int, k, .. } => {
                let (u_k, q_k, c_k) = self.zustand_und_steigung(geraete, x, arbeit, opt);
                let g_eq = a0 * c_k;
                let i_eq = a0 * q_k + rest_term - g_eq * u_k;
                if !nur_rhs {
                    mna.leitwert(*a_int, *k, g_eq);
                }
                mna.strom(*a_int, *k, i_eq);
                mna.zweig_strom_skala(*a_int, *k, a0 * q_k + rest_term);
            }
            SpeicherArt::BjtBeKap {
                teil_idx,
                b_int,
                e_int,
                pol,
            } => {
                let (u_k, q_k, c_k) = self.zustand_und_steigung(geraete, x, arbeit, opt);
                let g_eq = a0 * c_k;
                // Kreuzkapazität ∂Q_BE/∂u_BC (Early/IKF) exakt berücksichtigen
                let mut i_eq = a0 * q_k + rest_term - g_eq * u_k;
                if let Geraet::Bjt(b) = &geraete[*teil_idx] {
                    let (vbe, vbc) = match arbeit.and_then(|a| a.get(*teil_idx)) {
                        Some(Arbeitspunkt::Bjt(be, bc)) => (*be, *bc),
                        _ => b.spannungen_aus_x(x),
                    };
                    let aw = b.auswerten(vbe, vbc, opt);
                    if aw.c_be_bc != 0.0 {
                        let g_cross = a0 * aw.c_be_bc;
                        if !nur_rhs {
                            mna.vccs(*b_int, *e_int, *b_int, b.c_int, g_cross);
                        }
                        i_eq -= g_cross * (*pol * vbc);
                    }
                }
                if !nur_rhs {
                    mna.leitwert(*b_int, *e_int, g_eq);
                }
                mna.strom(*b_int, *e_int, i_eq);
                mna.zweig_strom_skala(*b_int, *e_int, a0 * q_k + rest_term);
            }
            SpeicherArt::BjtBcKap { b_int, c_int, .. } => {
                let (u_k, q_k, c_k) = self.zustand_und_steigung(geraete, x, arbeit, opt);
                let g_eq = a0 * c_k;
                let i_eq = a0 * q_k + rest_term - g_eq * u_k;
                if !nur_rhs {
                    mna.leitwert(*b_int, *c_int, g_eq);
                }
                mna.strom(*b_int, *c_int, i_eq);
                mna.zweig_strom_skala(*b_int, *c_int, a0 * q_k + rest_term);
            }
        }
    }

    /// Schätzt nach SPICE2 (CKTterr) die zulässige Schrittweite aus dem lokalen Abbruchfehler (LTE).
    fn lte_schrittweite(
        &self,
        q_neu: f64,
        d_neu: f64,
        h: f64,
        h_hist: &[f64; 2],
        hist_len: usize,
        m: SchrittMethode,
        t_stop: f64,
        opt: &SimOptionen,
    ) -> f64 {
        // Fehler pro Zeiteinheit (Strom bzw. Spannung): relativer Ableitungsfehler und
        // global skalierter Ladungs-/Flussfehler (reltol * max(|q|, chgtol) / t_stop),
        // damit der globale Fehler nach N Schritten nicht mit t_stop/h wächst.
        let tol_basis = if self.ist_spule() {
            let vol = opt.vntol + opt.reltol * d_neu.abs().max(self.d[0].abs());
            let flx = opt.reltol * q_neu.abs().max(self.q[0].abs()).max(opt.chgtol) / t_stop;
            vol.max(flx)
        } else {
            let cur = opt.abstol + opt.reltol * d_neu.abs().max(self.d[0].abs());
            let chg = opt.reltol * q_neu.abs().max(self.q[0].abs()).max(opt.chgtol) / t_stop;
            cur.max(chg)
        };
        let tol = opt.trtol * tol_basis;

        // Erst ab hist_len >= 2 stehen 3 Stützstellen (q_neu, q[0], q[1]) nach t=0 bzw.
        // nach einem Bruchpunkt zur Verfügung; im allerersten Anlaufschritt gibt es noch keine DD_2.
        if hist_len < 2 {
            return f64::INFINITY;
        }
        let dd1_0 = (q_neu - self.q[0]) / h;
        let dd1_1 = (self.q[0] - self.q[1]) / h_hist[0];
        let dd2_0 = (dd1_0 - dd1_1) / (h + h_hist[0]);
        let q_skala = q_neu.abs().max(self.q[0].abs()).max(self.q[1].abs());

        match m {
            SchrittMethode::Euler => {
                let mag = dd2_0.abs();
                let rundung = 64.0 * f64::EPSILON * q_skala / (h * (h + h_hist[0]));
                if mag <= 1e-30 || mag <= rundung {
                    f64::INFINITY
                } else {
                    tol / mag
                }
            }
            SchrittMethode::Trapez | SchrittMethode::Gear2 => {
                if hist_len < 3 {
                    return f64::INFINITY;
                }
                let dd1_2 = (self.q[1] - self.q[2]) / h_hist[1];
                let dd2_1 = (dd1_1 - dd1_2) / (h_hist[0] + h_hist[1]);
                let dd3_0 = (dd2_0 - dd2_1) / (h + h_hist[0] + h_hist[1]);
                let mag = dd3_0.abs();
                let q_skala3 = q_skala.max(self.q[2].abs());
                let rundung = 256.0 * f64::EPSILON * q_skala3
                    / (h * (h + h_hist[0]) * (h + h_hist[0] + h_hist[1]));
                if mag <= 1e-30 || mag <= rundung {
                    f64::INFINITY
                } else if m == SchrittMethode::Trapez {
                    // C_3 * 3! = (1/12) * 6 = 1/2 -> h = sqrt(2 * tol / |DD_3|)
                    (2.0 * tol / mag).sqrt()
                } else {
                    // Gear 2: C_3 * 3! = (2/9) * 6 = 4/3 -> h = sqrt((3/4) * tol / |DD_3|)
                    (0.75 * tol / mag).sqrt()
                }
            }
        }
    }

    fn vorruecken(&mut self, q_neu: f64, d_neu: f64) {
        self.q[2] = self.q[1];
        self.q[1] = self.q[0];
        self.q[0] = q_neu;
        self.d[1] = self.d[0];
        self.d[0] = d_neu;
    }
}

/// Koeffizienten der variablen Gear-2-/BDF2-Differentiation y'_n = a0*y_n + a1*y_{n-1} + a2*y_{n-2}.
pub fn gear2_koeff(h: f64, h_alt: f64) -> (f64, f64, f64) {
    let r = h / h_alt;
    let a0 = (1.0 + 2.0 * r) / (h * (1.0 + r));
    let a1 = -(1.0 + r) / h;
    let a2 = (r * r) / (h * (1.0 + r));
    (a0, a1, a2)
}

#[derive(Clone, Debug)]
struct Extremum {
    min: f64,
    max: f64,
    t_min: f64,
    t_max: f64,
    gesetzt: bool,
}

impl Extremum {
    fn neu() -> Self {
        Self {
            min: f64::INFINITY,
            max: f64::NEG_INFINITY,
            t_min: 0.0,
            t_max: 0.0,
            gesetzt: false,
        }
    }

    fn update(&mut self, t: f64, v: f64) {
        if !v.is_finite() {
            return;
        }
        if !self.gesetzt {
            self.min = v;
            self.max = v;
            self.t_min = t;
            self.t_max = t;
            self.gesetzt = true;
            return;
        }
        if v < self.min {
            self.min = v;
            self.t_min = t;
        }
        if v > self.max {
            self.max = v;
            self.t_max = t;
        }
    }

    fn json(&self) -> Json {
        if !self.gesetzt {
            obj!("min" => Option::<f64>::None, "max" => Option::<f64>::None, "t_min" => Option::<f64>::None, "t_max" => Option::<f64>::None)
        } else {
            obj!(
                "min" => ohne_minus_null(self.min),
                "max" => ohne_minus_null(self.max),
                "t_min" => ohne_minus_null(self.t_min),
                "t_max" => ohne_minus_null(self.t_max)
            )
        }
    }
}

/// Momentaufnahme aller Ausgabegrößen (Netze, Ströme, Leistungen) zu einem Zeitpunkt.
#[derive(Clone, Debug)]
struct Momentaufnahme {
    netze: Vec<f64>,
    stroeme: Vec<f64>,
    leistung: Vec<f64>,
    elemente: Vec<f64>,
    spannungen_bauteil: Vec<f64>,
}

/// Lineare Interpolation auf [t0, t1] (Euler / Trapez).
pub fn interpoliere_linear(t: f64, t0: f64, y0: f64, t1: f64, y1: f64) -> f64 {
    let dt = t1 - t0;
    if dt.abs() <= 1e-30 {
        return y1;
    }
    let alpha = ((t - t0) / dt).clamp(0.0, 1.0);
    y0 + alpha * (y1 - y0)
}

/// Quadratische Lagrange-Interpolation durch (t0,y0), (t1,y1), (t2,y2) (Gear 2).
pub fn interpoliere_quadratisch(
    t: f64,
    t0: f64,
    y0: f64,
    t1: f64,
    y1: f64,
    t2: f64,
    y2: f64,
) -> f64 {
    let d01 = t0 - t1;
    let d02 = t0 - t2;
    let d12 = t1 - t2;
    if d01.abs() <= 1e-30 || d02.abs() <= 1e-30 || d12.abs() <= 1e-30 {
        return interpoliere_linear(t, t1, y1, t2, y2);
    }
    let l0 = ((t - t1) * (t - t2)) / (d01 * d02);
    let l1 = ((t - t0) * (t - t2)) / ((-d01) * d12);
    let l2 = ((t - t0) * (t - t1)) / ((-d02) * (-d12));
    l0 * y0 + l1 * y1 + l2 * y2
}

struct StromKanal {
    schluessel: String,
    teil_idx: usize,
    /// Bei Zweipolen None; bei Drei-/Vierpolen Pin-Index (0, 1, 2)
    pin_idx: Option<usize>,
    /// Bei Ersatzschaltungs-IC: Some((ic_idx, ic_pin_idx))
    ic_pin: Option<(usize, usize)>,
}

struct ElementKanal {
    schluessel: String,
    teil_idx: usize,
    wert_idx: usize,
}

fn sammle_speicher(geraete: &[Geraet]) -> Vec<Speicher> {
    let mut sp = vec![];
    for (ti, g) in geraete.iter().enumerate() {
        match g {
            Geraet::Linear(lg) => match &lg.art {
                LinearArt::Kondensator {
                    innen,
                    b,
                    c: Some(cv),
                    r_leck,
                    ..
                } if *cv > 0.0 => {
                    sp.push(Speicher::neu(SpeicherArt::Kondensator {
                        teil_idx: ti,
                        innen: *innen,
                        b: *b,
                        c: *cv,
                        r_leck: *r_leck,
                    }));
                }
                LinearArt::Spule {
                    a,
                    b,
                    l: Some(lv),
                    r_dc,
                    zweig: Some(z),
                    ..
                } if *lv > 0.0 => {
                    sp.push(Speicher::neu(SpeicherArt::Spule {
                        teil_idx: ti,
                        a: *a,
                        b: *b,
                        l: *lv,
                        r_dc: *r_dc,
                        zweig: *z,
                    }));
                }
                _ => (),
            },
            Geraet::Diode(d) => {
                if d.cjo > 0.0 || d.tt > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::DiodeKap {
                        teil_idx: ti,
                        a_int: d.a_int,
                        k: d.k,
                    }));
                }
            }
            Geraet::Bjt(b) => {
                if b.cje > 0.0 || b.tf > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::BjtBeKap {
                        teil_idx: ti,
                        b_int: b.b_int,
                        e_int: b.e_int,
                        pol: b.pol,
                    }));
                }
                if b.cjc > 0.0 || b.tr > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::BjtBcKap {
                        teil_idx: ti,
                        b_int: b.b_int,
                        c_int: b.c_int,
                        pol: b.pol,
                    }));
                }
            }
            Geraet::Mos(m) => {
                if m.cgso > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::LinKap {
                        teil_idx: ti,
                        a: m.g,
                        b: m.s_int,
                        c: m.cgso,
                        mos_rolle: 0,
                    }));
                }
                if m.cgdo > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::LinKap {
                        teil_idx: ti,
                        a: m.g,
                        b: m.d_int,
                        c: m.cgdo,
                        mos_rolle: 1,
                    }));
                }
                if m.cbd > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::LinKap {
                        teil_idx: ti,
                        a: m.d_int,
                        b: m.s_int,
                        c: m.cbd,
                        mos_rolle: 2,
                    }));
                }
            }
            Geraet::Opv(o) => {
                // Innerer Polkondensator C_c des OPV-Makromodells (GBW / SR)
                sp.push(Speicher::neu(SpeicherArt::LinKap {
                    teil_idx: ti,
                    a: o.v_p,
                    b: None,
                    c: o.c_c,
                    mos_rolle: 99,
                }));
            }
            Geraet::Optokoppler(ok) => {
                if ok.cjo > 0.0 || ok.tt > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::DiodeKap {
                        teil_idx: ti,
                        a_int: ok.a_int,
                        k: ok.k,
                    }));
                }
                if ok.c_ce > 0.0 {
                    sp.push(Speicher::neu(SpeicherArt::LinKap {
                        teil_idx: ti,
                        a: ok.c,
                        b: ok.e,
                        c: ok.c_ce,
                        mos_rolle: 10,
                    }));
                }
            }
            Geraet::Logik(lg) => {
                if let Some(vy) = lg.v_y {
                    sp.push(Speicher::neu(SpeicherArt::LinKap {
                        teil_idx: ti,
                        a: Some(vy),
                        b: None,
                        c: crate::sim::geraete::logik::LOGIK_C_Y,
                        mos_rolle: 98,
                    }));
                }
                if lg.c_ein > 0.0 {
                    for (j, &ek) in lg.eingaenge.iter().enumerate() {
                        sp.push(Speicher::neu(SpeicherArt::LinKap {
                            teil_idx: ti,
                            a: ek,
                            b: lg.vss,
                            c: lg.c_ein,
                            mos_rolle: 100 + j as u8,
                        }));
                    }
                }
            }
            Geraet::Kippstufe(ks) => {
                if ks.c_ein > 0.0 {
                    for (j, ok) in [ks.s_plus, ks.s_minus, ks.r_plus, ks.r_minus, ks.rst]
                        .into_iter()
                        .enumerate()
                    {
                        if let Some(ek) = ok {
                            sp.push(Speicher::neu(SpeicherArt::LinKap {
                                teil_idx: ti,
                                a: ek,
                                b: ks.vss,
                                c: ks.c_ein,
                                mos_rolle: 120 + j as u8,
                            }));
                        }
                    }
                }
            }
            Geraet::Zaehler(z) => {
                if z.c_ein > 0.0 {
                    for (j, ok) in z.eingang_knoten().into_iter().enumerate() {
                        if let Some(ek) = ok {
                            sp.push(Speicher::neu(SpeicherArt::LinKap {
                                teil_idx: ti,
                                a: ek,
                                b: z.vss,
                                c: z.c_ein,
                                mos_rolle: 130 + j as u8,
                            }));
                        }
                    }
                }
            }
            Geraet::Komparator(_) | Geraet::Lehrbuch(_) => (),
        }
    }
    sp
}

fn schalter_code(modell: &str, z: &str) -> u8 {
    match modell {
        "schalter" => if z == "an" { 1 } else { 0 },
        "taster" => if z == "gedrueckt" { 1 } else { 0 },
        "umschalter" => if z == "b" { 2 } else { 1 },
        _ => 0,
    }
}

/// Interpoliert den verzögerten normierten Logik-Zielwert aus der Historie `(t, y_stat)`.
fn interp_logik_hist(hist: &[(f64, f64)], t_query: f64, rechts: bool) -> f64 {
    if hist.is_empty() {
        return 0.0;
    }
    let eps = 1e-14 * t_query.abs().max(1e-12);
    if !rechts {
        let i = hist.partition_point(|&(th, _)| th < t_query - eps);
        if i == 0 {
            return hist[0].1;
        }
        if i >= hist.len() {
            return hist[hist.len() - 1].1;
        }
        if (hist[i].0 - t_query).abs() <= eps {
            return hist[i].1;
        }
        interpoliere_linear(t_query, hist[i - 1].0, hist[i - 1].1, hist[i].0, hist[i].1)
    } else {
        let j = hist.partition_point(|&(th, _)| th <= t_query + eps);
        if j == 0 {
            return hist[0].1;
        }
        let i = j - 1;
        if (hist[i].0 - t_query).abs() <= eps || i + 1 >= hist.len() {
            return hist[i].1;
        }
        interpoliere_linear(t_query, hist[i].0, hist[i].1, hist[i + 1].0, hist[i + 1].1)
    }
}

fn logik_ziel_verz(
    hist: &[(f64, f64)],
    t_ziel: f64,
    t_d_lh: f64,
    t_d_hl: f64,
    rechts: bool,
) -> f64 {
    if (t_d_lh - t_d_hl).abs() <= 1e-15 * t_d_lh.max(t_d_hl).max(1.0) {
        return interp_logik_hist(hist, t_ziel - t_d_lh, rechts);
    }
    let t_d_min = t_d_lh.min(t_d_hl);
    let t_d_max = t_d_lh.max(t_d_hl);
    let y_alt = interp_logik_hist(hist, t_ziel - t_d_max, rechts);
    let y_neu = interp_logik_hist(hist, t_ziel - t_d_min, rechts);
    if y_neu >= y_alt {
        interp_logik_hist(hist, t_ziel - t_d_lh, rechts)
    } else {
        interp_logik_hist(hist, t_ziel - t_d_hl, rechts)
    }
}

fn fuege_dyn_bp_hinzu(dyn_bp: &mut Vec<f64>, tb: f64, t_aktuell: f64, t_stop: f64) {
    let eps = 1e-13 * t_stop;
    if tb <= t_aktuell + eps || tb > t_stop + eps {
        return;
    }
    let tb_c = tb.min(t_stop);
    let pos = dyn_bp.partition_point(|&v| v < tb_c - eps);
    if pos < dyn_bp.len() && (dyn_bp[pos] - tb_c).abs() <= eps {
        return;
    }
    dyn_bp.insert(pos, tb_c);
}

/// Rundet eine positive Schrittweite auf die nächste 1-2-5-Stufe >= `wert` auf.
fn aufrunden_125(wert: f64) -> f64 {
    if !wert.is_finite() || wert <= 0.0 {
        return wert;
    }
    let exp = wert.log10().floor();
    let basis = 10.0_f64.powf(exp);
    let norm = wert / basis;
    let stufe = if norm <= 1.0 + 1e-12 {
        1.0
    } else if norm <= 2.0 + 1e-12 {
        2.0
    } else if norm <= 5.0 + 1e-12 {
        5.0
    } else {
        10.0
    };
    stufe * basis
}

fn fehler_max_punkte(t_stop: f64, t_schritt: f64, max_punkte: usize, anzahl: Option<u64>) -> String {
    let teiler = max_punkte.saturating_sub(1).max(1) as f64;
    let mut vorschlag = aufrunden_125((t_stop / teiler) * (1.0 + 1e-9));
    let punkte_mit = |dt: f64| -> f64 { (t_stop / dt + 1e-9).floor() + 1.0 };
    if punkte_mit(vorschlag) > (max_punkte as f64) {
        vorschlag = aufrunden_125(vorschlag * 1.01);
    }
    let punkte_text = match anzahl {
        Some(n) => format!("{n} Ausgabepunkte"),
        None => format!("mehr als {max_punkte} Ausgabepunkte"),
    };
    format!(
        "Zeitbereich hätte {punkte_text} (t_stop = {}, t_schritt = {}) und überschreitet max_punkte ({max_punkte}). Bitte analyse.t_schritt >= {} wählen oder optionen.max_punkte erhöhen.",
        si(t_stop, "s"),
        si(t_schritt, "s"),
        si(vorschlag, "s"),
    )
}

/// Ermittelt beim astabilen Einschalt-Anlauf (RECHENWERK.md 12.3) alle Kapazitäten, deren
/// Ladeweg zu einer Spannungsquelle ausschließlich aus idealen Verbindungen, Leitungen und
/// Spannungsquellen ohne bekannten Innenwiderstand (`R_i == 0`) besteht.
/// Ohne bekanntes `R_i` wäre eine Einschaltstromspitze bei `U_C(0) = 0 V` nicht bestimmbar;
/// diese Kapazitäten bleiben bei `t = 0` wie im Gleichstrom-Arbeitspunkt offen (`I_C(0) = 0 A`)
/// und starten auf ihrer konsistenten Gleichspannung.
fn kondensatoren_an_idealer_quelle(
    plan: &Plan,
    teile: &[Teil],
    netz: &GebautesNetz,
    geraete: &[Geraet],
    speicher: &[Speicher],
    cfg: &TranConfig,
) -> (Vec<bool>, Vec<(usize, String)>) {
    let n_netze = plan.netze.len();
    let mut g_leitung = Gruppen::neu(n_netze);
    let mut g_mit_quelle = Gruppen::neu(n_netze);

    let verbinde_beide = |gl: &mut Gruppen, gq: &mut Gruppen, ka: usize, kb: usize| {
        let na = plan.nr[ka];
        let nb = plan.nr[kb];
        gl.verbinde(na, nb);
        gq.verbinde(na, nb);
    };

    for (t, g) in teile.iter().zip(geraete) {
        if t.leitung && t.k.len() >= 2 {
            verbinde_beide(&mut g_leitung, &mut g_mit_quelle, t.k[0], t.k[1]);
            continue;
        }
        if let Geraet::Linear(lg) = g {
            match &lg.art {
                LinearArt::IdealerZweig { .. } => {
                    let (pa, pb) = t.paar;
                    if pa < t.k.len() && pb < t.k.len() {
                        verbinde_beide(&mut g_leitung, &mut g_mit_quelle, t.k[pa], t.k[pb]);
                    }
                }
                LinearArt::Widerstand { r, .. } if *r == 0.0 => {
                    let (pa, pb) = t.paar;
                    if pa < t.k.len() && pb < t.k.len() {
                        verbinde_beide(&mut g_leitung, &mut g_mit_quelle, t.k[pa], t.k[pb]);
                    }
                }
                LinearArt::Schalter { r_on, zustand, .. } if *zustand != 0 && *r_on == 0.0 => {
                    let pb = match (t.modell.as_str(), *zustand) {
                        ("taster", _) => 2,
                        ("umschalter", 2) => 2,
                        _ => 1,
                    };
                    if pb < t.k.len() {
                        verbinde_beide(&mut g_leitung, &mut g_mit_quelle, t.k[0], t.k[pb]);
                    }
                }
                LinearArt::Potentiometer {
                    as_teil, se_teil, ..
                } if t.k.len() >= 3 => {
                    if matches!(as_teil, PotiTeil::Ideal(_) | PotiTeil::Ohm(0.0)) {
                        verbinde_beide(&mut g_leitung, &mut g_mit_quelle, t.k[0], t.k[1]);
                    }
                    if matches!(se_teil, PotiTeil::Ideal(_) | PotiTeil::Ohm(0.0)) {
                        verbinde_beide(&mut g_leitung, &mut g_mit_quelle, t.k[1], t.k[2]);
                    }
                }
                LinearArt::Spannungsquelle { r_i, .. } if *r_i == 0.0 && t.k.len() >= 2 => {
                    g_mit_quelle.verbinde(plan.nr[t.k[0]], plan.nr[t.k[1]]);
                }
                _ => (),
            }
        }
    }

    // Zuordnung MNA-Knoten -> Netzindex (inkl. Bezugsnetz `None`) für parasitäre Kapazitäten (`LinKap`)
    let mut knoten_zu_netz: Vec<Option<usize>> = vec![None; netz.potentiale];
    let mut bezugs_netz: Option<usize> = None;
    for (ni, n) in plan.netze.iter().enumerate() {
        match netz.knoten[n.k] {
            Some(ki) if ki < knoten_zu_netz.len() => knoten_zu_netz[ki] = Some(ni),
            None if bezugs_netz.is_none() => bezugs_netz = Some(ni),
            _ => (),
        }
    }
    let mna_zu_netz = |k: Knoten| -> Option<usize> {
        match k {
            Some(ki) => knoten_zu_netz.get(ki).copied().flatten(),
            None => bezugs_netz,
        }
    };

    let mut cap_offen = vec![false; speicher.len()];
    let mut vorgeladen: Vec<(usize, String)> = Vec::new();
    for (si, s) in speicher.iter().enumerate() {
        match &s.art {
            SpeicherArt::Kondensator { teil_idx, .. } => {
                let t = &teile[*teil_idx];
                if cfg.anfangswerte.contains_key(&t.id) || t.wert("U_0").is_some() {
                    continue;
                }
                if t.k.len() >= 2 {
                    let na = plan.nr[t.k[0]];
                    let nb = plan.nr[t.k[1]];
                    if g_mit_quelle.wurzel(na) == g_mit_quelle.wurzel(nb)
                        && g_leitung.wurzel(na) != g_leitung.wurzel(nb)
                    {
                        cap_offen[si] = true;
                        vorgeladen.push((si, t.id.clone()));
                    }
                }
            }
            SpeicherArt::LinKap {
                a,
                b,
                mos_rolle,
                ..
            } if *mos_rolle != 98 && *mos_rolle != 99 => {
                if let (Some(na), Some(nb)) = (mna_zu_netz(*a), mna_zu_netz(*b)) {
                    if g_mit_quelle.wurzel(na) == g_mit_quelle.wurzel(nb)
                        && g_leitung.wurzel(na) != g_leitung.wurzel(nb)
                    {
                        cap_offen[si] = true;
                    }
                }
            }
            _ => (),
        }
    }
    (cap_offen, vorgeladen)
}

/// Löst den Momentanzustand mit eingefrorenen Kondensatorspannungen u_c und Spulenströmen i_l
/// (für `start: "anfangswerte"` bei t = 0 und für Nach-Bruchpunkt-/Nach-Ereignis-Neuberechnung).
/// Kapazitäten mit `cap_offen[si] == true` bleiben bei `t = 0` offen (`I_C(0) = 0 A`) und nehmen
/// ihre Gleichspannung im konsistenten Einschaltzustand an.
#[allow(clippy::too_many_arguments)]
fn loese_eingefroren(
    geraete: &mut [Geraet],
    phasen: &mut [Phase],
    gate_gueltig: &[bool],
    speicher: &[Speicher],
    cap_u: &[f64],
    cap_offen: &[bool],
    ind_i: &[f64],
    gmin_knoten: &[Knoten],
    potentiale: usize,
    basis_unbekannte: usize,
    opt: &SimOptionen,
    quelle_overrides: &[Option<f64>],
    konv: &mut Konvergenz,
    mit_lehrbuch_runden: bool,
    mit_digital_t0: bool,
) -> Result<(Vec<f64>, Vec<f64>), NewtonFehler> {
    // Zusätzliche Hilfszweige für alle eingefrorenen Kapazitäten (um u_C exakt festzuhalten und i_C zu erhalten)
    let mut cap_zweig: Vec<Option<usize>> = vec![None; speicher.len()];
    let mut n_ext = basis_unbekannte;
    for (si, s) in speicher.iter().enumerate() {
        if !s.ist_spule() && !cap_offen[si] {
            cap_zweig[si] = Some(n_ext);
            n_ext += 1;
        }
    }

    let mut mna = MnaSystem::neu(n_ext, potentiale).map_err(|e| NewtonFehler {
        grund: e.into(),
        ist_singulaer: true,
        ist_astabil: false,
    })?;
    let mut lu = LuReell::neu(n_ext);

    // Für Spulen ersetzen wir bei eingefrorenem Strom die Zweiggleichung durch i_L = I_0:
    // dazu bauen wir eine Kopie der Geräte, bei der Spulen nicht ihre 0-V-Gleichung stempeln.
    let mut g_temp: Vec<Geraet> = geraete.to_vec();
    for g in &mut g_temp {
        if let Geraet::Linear(lg) = g {
            if let LinearArt::Spule { .. } = lg.art {
                lg.art = LinearArt::Offen;
            }
        }
    }

    let extra = |xv: &[f64], _arb: &[Arbeitspunkt], m: &mut MnaSystem| {
        for (si, s) in speicher.iter().enumerate() {
            match &s.art {
                SpeicherArt::Spule { a, b, zweig, .. } => {
                    let z = Some(*zweig);
                    m.add_a(*a, z, 1.0);
                    m.add_a(*b, z, -1.0);
                    m.add_a(z, z, 1.0);
                    m.add_b(z, ind_i[si]);
                    m.zweig_strom_skala(*a, *b, xv[*zweig]);
                    m.add_skala(z, ind_i[si].abs().max(xv[*zweig].abs()));
                }
                SpeicherArt::Kondensator { innen, b, .. } => {
                    if let Some(cz) = cap_zweig[si] {
                        m.spannung(*innen, *b, cz, cap_u[si], 0.0);
                        m.zweig_strom_skala(*innen, *b, xv[cz]);
                        m.add_skala(Some(cz), cap_u[si].abs());
                    }
                }
                SpeicherArt::DiodeKap { a_int, k, .. } => {
                    if let Some(cz) = cap_zweig[si] {
                        m.spannung(*a_int, *k, cz, cap_u[si], 0.0);
                        m.zweig_strom_skala(*a_int, *k, xv[cz]);
                        m.add_skala(Some(cz), cap_u[si].abs());
                    }
                }
                SpeicherArt::BjtBeKap { b_int, e_int, .. } => {
                    if let Some(cz) = cap_zweig[si] {
                        m.spannung(*b_int, *e_int, cz, cap_u[si], 0.0);
                        m.zweig_strom_skala(*b_int, *e_int, xv[cz]);
                        m.add_skala(Some(cz), cap_u[si].abs());
                    }
                }
                SpeicherArt::BjtBcKap { b_int, c_int, .. } => {
                    if let Some(cz) = cap_zweig[si] {
                        m.spannung(*b_int, *c_int, cz, cap_u[si], 0.0);
                        m.zweig_strom_skala(*b_int, *c_int, xv[cz]);
                        m.add_skala(Some(cz), cap_u[si].abs());
                    }
                }
                SpeicherArt::LinKap { a, b, .. } => {
                    if let Some(cz) = cap_zweig[si] {
                        m.spannung(*a, *b, cz, cap_u[si], 0.0);
                        m.zweig_strom_skala(*a, *b, xv[cz]);
                        m.add_skala(Some(cz), cap_u[si].abs());
                    }
                }
            }
        }
    };

    let mut x = vec![0.0; n_ext];
    let braucht_runden = (mit_lehrbuch_runden && geraete.iter().any(|g| g.ist_lehrbuch()))
        || (mit_digital_t0 && geraete.iter().any(|g| g.ist_digital_diskret()));
    let max_runden = if braucht_runden { 20 } else { 1 };
    for _ in 0..max_runden {
        let erg = newton::newton_lauf(
            &g_temp,
            phasen,
            &mut mna,
            &mut lu,
            gmin_knoten,
            opt,
            &x,
            opt.itl1,
            0.0,
            1.0,
            quelle_overrides,
            false,
            extra,
        )?;
        konv.newton_schritte += erg.schritte;
        x = erg.x;
        if max_runden == 1 {
            break;
        }
        let mut geaendert = false;
        let x_basis = &x[..basis_unbekannte];
        for (i, g) in geraete.iter_mut().enumerate() {
            match g {
                Geraet::Lehrbuch(lb) if mit_lehrbuch_runden => {
                    let neu = lb.naechste_phase(phasen[i], x_basis, gate_gueltig[i]);
                    if neu != phasen[i] {
                        phasen[i] = neu;
                        geaendert = true;
                    }
                }
                Geraet::Kippstufe(ks) if mit_digital_t0 => {
                    if let Some(q_neu) = ks.ereignis_pruefen(x_basis) {
                        ks.setze_zustand_dc(q_neu);
                        g_temp[i] = Geraet::Kippstufe(ks.clone());
                        geaendert = true;
                    }
                }
                Geraet::Zaehler(z) if mit_digital_t0 => {
                    let (q_neu, clk_neu, rst_neu, pe_neu, _) = z.berechne_uebergang(x_basis, true);
                    if q_neu != z.q {
                        z.setze_zustand_dc(q_neu, clk_neu, rst_neu, pe_neu);
                        g_temp[i] = Geraet::Zaehler(z.clone());
                        geaendert = true;
                    } else {
                        z.clk_high = clk_neu;
                        z.rst_high = rst_neu;
                        z.pe_high = pe_neu;
                        g_temp[i] = Geraet::Zaehler(z.clone());
                    }
                }
                _ => (),
            }
        }
        if !geaendert {
            break;
        }
    }

    let mut d_init = vec![0.0; speicher.len()];
    for (si, s) in speicher.iter().enumerate() {
        d_init[si] = match &s.art {
            SpeicherArt::Spule {
                a, b, r_dc, zweig, ..
            } => potential(&x, *a) - potential(&x, *b) - *r_dc * x[*zweig],
            _ => cap_zweig[si].map_or(0.0, |cz| x[cz]),
        };
    }

    Ok((x[..basis_unbekannte].to_vec(), d_init))
}

#[allow(clippy::too_many_arguments)]
fn momentaufnahme(
    plan: &Plan,
    teile: &[Teil],
    netz: &GebautesNetz,
    ersatz: &ErsatzPlan,
    geraete: &[Geraet],
    phasen: &[Phase],
    speicher: &[Speicher],
    sp_d: &[f64],
    x: &[f64],
    opt: &SimOptionen,
    strom_kanaele: &[StromKanal],
    leistung_teile: &[usize],
    element_kanaele: &[ElementKanal],
) -> Momentaufnahme {
    let netze: Vec<f64> = plan
        .netze
        .iter()
        .take(ersatz.sichtbare_netze)
        .map(|n| ohne_minus_null(potential(x, netz.knoten[n.k])))
        .collect();

    // Kapazitive Ströme je Bauteil aus den aktuellen Speicherableitungen sammeln
    let mut cap_i_zweipol: HashMap<usize, f64> = HashMap::new();
    let mut bjt_cap_be: HashMap<usize, f64> = HashMap::new();
    let mut bjt_cap_bc: HashMap<usize, f64> = HashMap::new();
    let mut mos_cap: HashMap<(usize, u8), f64> = HashMap::new();
    for (si, s) in speicher.iter().enumerate() {
        match &s.art {
            SpeicherArt::Kondensator { teil_idx, .. }
            | SpeicherArt::DiodeKap { teil_idx, .. } => {
                *cap_i_zweipol.entry(*teil_idx).or_insert(0.0) += sp_d[si];
            }
            SpeicherArt::BjtBeKap { teil_idx, .. } => {
                bjt_cap_be.insert(*teil_idx, sp_d[si]);
            }
            SpeicherArt::BjtBcKap { teil_idx, .. } => {
                bjt_cap_bc.insert(*teil_idx, sp_d[si]);
            }
            SpeicherArt::LinKap {
                teil_idx,
                mos_rolle,
                ..
            } => {
                mos_cap.insert((*teil_idx, *mos_rolle), sp_d[si]);
            }
            SpeicherArt::Spule { .. } => (),
        }
    }

    let teil_pin_stroeme = |ti: usize| -> Vec<f64> {
        match &geraete[ti] {
            Geraet::Linear(lg) => match &lg.art {
                LinearArt::Potentiometer { .. } => {
                    let (ia, is_se) = lg.poti_stroeme_dc(x).unwrap_or((Some(0.0), Some(0.0)));
                    let ia = ia.unwrap_or(0.0);
                    let ib = is_se.unwrap_or(0.0);
                    vec![ia, ib - ia, -ib]
                }
                LinearArt::Kondensator {
                    innen, b, r_leck, ..
                } => {
                    let i_c = cap_i_zweipol.get(&ti).copied().unwrap_or(0.0);
                    let i_l = r_leck
                        .map_or(0.0, |rl| (potential(x, *innen) - potential(x, *b)) / rl);
                    vec![i_c + i_l]
                }
                _ => vec![lg.zweig_strom_dc(x).unwrap_or(0.0)],
            },
            Geraet::Diode(d) => {
                let vd = d.vd_aus_x(x);
                let aw = d.auswerten(vd, opt);
                let i_c = cap_i_zweipol.get(&ti).copied().unwrap_or(0.0);
                vec![aw.id + i_c]
            }
            Geraet::Bjt(b) => {
                let (vbe, vbc) = b.spannungen_aus_x(x);
                let aw = b.auswerten(vbe, vbc, opt);
                let ic_be = bjt_cap_be.get(&ti).copied().unwrap_or(0.0);
                let ic_bc = bjt_cap_bc.get(&ti).copied().unwrap_or(0.0);
                let ib = b.pol * aw.i_b + ic_be + ic_bc;
                let ic = b.pol * aw.i_c - ic_bc;
                let ie = -ib - ic;
                vec![ib, ic, ie]
            }
            Geraet::Mos(m) => {
                let (vgs, vds) = m.spannungen_aus_x(x);
                let aw = m.auswerten(vgs, vds, opt);
                let i_gs = mos_cap.get(&(ti, 0)).copied().unwrap_or(0.0);
                let i_gd = mos_cap.get(&(ti, 1)).copied().unwrap_or(0.0);
                let i_ds_c = mos_cap.get(&(ti, 2)).copied().unwrap_or(0.0);
                let ig = i_gs + i_gd;
                let id = m.pol * aw.i_ds - i_gd + i_ds_c;
                let is = -ig - id;
                vec![ig, id, is]
            }
            Geraet::Opv(o) => {
                // Ausgangsstrom aus dem OPV heraus (-x[zweig_aus])
                vec![-x[o.zweig_aus]]
            }
            Geraet::Komparator(k) => {
                let (ud, uce) = k.spannungen_aus_x(x);
                let aw = k.auswerten(ud, uce, opt);
                vec![aw.i_sink]
            }
            Geraet::Optokoppler(ok) => {
                let (vd, uce) = ok.spannungen_aus_x(x);
                let aw = ok.auswerten(vd, uce, opt);
                let i_led = aw.id + cap_i_zweipol.get(&ti).copied().unwrap_or(0.0);
                let i_c = aw.i_c + mos_cap.get(&(ti, 10)).copied().unwrap_or(0.0);
                vec![i_led, i_c]
            }
            Geraet::Logik(lg) => {
                let mut ps = lg.pin_stroeme(x);
                if lg.c_ein > 0.0 {
                    let mut sum_c = 0.0;
                    for j in 0..lg.eingaenge.len() {
                        let ic = mos_cap.get(&(ti, 100 + j as u8)).copied().unwrap_or(0.0);
                        ps[3 + j] += ic;
                        sum_c += ic;
                    }
                    ps[2] -= sum_c;
                }
                ps
            }
            Geraet::Kippstufe(ks) => {
                let mut ps = ks.pin_stroeme(x);
                if ks.c_ein > 0.0 {
                    let mut sum_c = 0.0;
                    for j in 0..5usize {
                        let ic = mos_cap.get(&(ti, 120 + j as u8)).copied().unwrap_or(0.0);
                        ps[3 + j] += ic;
                        sum_c += ic;
                    }
                    ps[9] -= sum_c;
                }
                ps
            }
            Geraet::Zaehler(z) => {
                let mut ps = z.pin_stroeme(x);
                if z.c_ein > 0.0 {
                    let mut sum_c = 0.0;
                    for j in 0..9usize {
                        let ic = mos_cap.get(&(ti, 130 + j as u8)).copied().unwrap_or(0.0);
                        ps[5 + j] += ic;
                        sum_c += ic;
                    }
                    ps[15] -= sum_c;
                }
                ps
            }
            Geraet::Lehrbuch(lb) => match &lb.art {
                LehrbuchArt::Diode { .. } => vec![lb.strom_diode(x).unwrap_or(0.0)],
                LehrbuchArt::Bipolar { .. } => {
                    let (ib, ic) = lb.stroeme_bipolar(x).unwrap_or((0.0, 0.0));
                    vec![ib, ic, -ib - ic]
                }
                LehrbuchArt::Mos { .. } => {
                    let id = lb.strom_mos(phasen[ti], x).unwrap_or(0.0);
                    vec![0.0, id, -id]
                }
            },
        }
    };

    let pin_cache: Vec<Vec<f64>> = (0..teile.len()).map(teil_pin_stroeme).collect();

    // Für Ersatzschaltungs-ICs: exakte Pinströme (in jeden IC-Pin hinein) und Elementgrößen berechnen
    let mut ic_pin_stroeme: Vec<Vec<f64>> = Vec::with_capacity(ersatz.ics.len());
    let mut elem_werte_cache: HashMap<usize, Vec<f64>> = HashMap::new();
    for ic in &ersatz.ics {
        let mut sum = vec![0.0; teile[ic.teil_idx].pins.len()];
        if ic.fehlgeschlagen.is_none() {
            for el in &ic.elemente {
                let s = ersatz::pin_stroeme_tran(
                    el.teil_idx,
                    &teile[el.teil_idx],
                    &geraete[el.teil_idx],
                    phasen[el.teil_idx],
                    x,
                    opt,
                    &cap_i_zweipol,
                    &bjt_cap_be,
                    &bjt_cap_bc,
                    &mos_cap,
                );
                for (pi, ic_p) in el.pin_zu_ic.iter().enumerate() {
                    if let Some(p_idx) = *ic_p {
                        if let Some(&val) = s.get(pi) {
                            sum[p_idx] += val;
                        }
                    }
                }
                let ew = ersatz::elem_tran_werte(
                    &teile[el.teil_idx],
                    &geraete[el.teil_idx],
                    &s,
                    netz,
                    x,
                );
                elem_werte_cache.insert(el.teil_idx, ew);
            }
            for v in &mut sum {
                *v = ohne_minus_null(*v);
            }
        }
        ic_pin_stroeme.push(sum);
    }

    let mut stroeme = Vec::with_capacity(strom_kanaele.len());
    for k in strom_kanaele {
        let val = if let Some((ic_idx, ic_pin_idx)) = k.ic_pin {
            ic_pin_stroeme[ic_idx].get(ic_pin_idx).copied().unwrap_or(0.0)
        } else {
            let s = &pin_cache[k.teil_idx];
            match k.pin_idx {
                None => s.first().copied().unwrap_or(0.0),
                Some(pi) => s.get(pi).copied().unwrap_or(0.0),
            }
        };
        stroeme.push(ohne_minus_null(val));
    }

    let mut elemente = Vec::with_capacity(element_kanaele.len());
    for ek in element_kanaele {
        let v = elem_werte_cache
            .get(&ek.teil_idx)
            .and_then(|vals| vals.get(ek.wert_idx))
            .copied()
            .unwrap_or(0.0);
        elemente.push(ohne_minus_null(v));
    }

    let mut leistung = Vec::with_capacity(leistung_teile.len());
    let mut spannungen_bauteil = Vec::with_capacity(leistung_teile.len());
    for &ti in leistung_teile {
        if let Some(&ic_idx) = ersatz.ic_nach_teil.get(&ti) {
            let p_val = ersatz::ic_leistung(
                &ersatz.ics[ic_idx],
                teile,
                netz,
                x,
                &ic_pin_stroeme[ic_idx],
            );
            spannungen_bauteil.push(0.0);
            leistung.push(ohne_minus_null(p_val));
            continue;
        }
        let t = &teile[ti];
        let s = &pin_cache[ti];
        let u_ab = |a: usize, b: usize| {
            potential(x, netz.knoten[t.k[a]]) - potential(x, netz.knoten[t.k[b]])
        };
        let (u_rep, p_val) = match &geraete[ti] {
            Geraet::Linear(lg) => match &lg.art {
                LinearArt::Potentiometer { .. } => {
                    let u_as = u_ab(0, 1);
                    let u_se = u_ab(1, 2);
                    let ia = s[0];
                    let ie = s[2];
                    (u_as + u_se, u_as * ia + u_se * (-ie))
                }
                _ => {
                    let (pa, pb) = t.paar;
                    let u = u_ab(pa, pb);
                    (u, u * s[0])
                }
            },
            Geraet::Bjt(_) | Geraet::Lehrbuch(crate::sim::geraete::lehrbuch::LehrbuchGeraet { art: LehrbuchArt::Bipolar { .. }, .. }) => {
                let u_be = u_ab(0, 2);
                let u_ce = u_ab(1, 2);
                (u_ce, u_be * s[0] + u_ce * s[1])
            }
            Geraet::Mos(_) | Geraet::Lehrbuch(crate::sim::geraete::lehrbuch::LehrbuchGeraet { art: LehrbuchArt::Mos { .. }, .. }) => {
                let u_ds = u_ab(1, 2);
                (u_ds, u_ds * s[1])
            }
            Geraet::Opv(o) => {
                let u_aus = potential(x, o.aus);
                let p_ges = if o.versorgung_verbunden {
                    let i_out = -x[o.zweig_aus];
                    let (ip, im, _, _) = opv_strom_aufteilung(i_out, opt.opv_strom_eps);
                    let i_in = o
                        .r_ein
                        .map_or(0.0, |re| (potential(x, o.plus) - potential(x, o.minus)) / re);
                    potential(x, o.v_plus) * (o.i_ruhe + ip)
                        + potential(x, o.v_minus) * (-o.i_ruhe + im)
                        + u_aus * (-i_out)
                        + (potential(x, o.plus) - potential(x, o.minus)) * i_in
                } else {
                    0.0
                };
                (u_aus, p_ges)
            }
            Geraet::Komparator(k) => {
                let (_, uce) = k.spannungen_aus_x(x);
                let p_ruhe = if k.versorgung_verbunden {
                    (potential(x, k.v_plus) - potential(x, k.v_minus)) * k.i_ruhe
                } else {
                    0.0
                };
                (uce, uce * s[0] + p_ruhe)
            }
            Geraet::Optokoppler(_) => {
                let u_ak = u_ab(0, 1);
                let u_ce = u_ab(2, 3);
                (u_ce, u_ak * s[0] + u_ce * s[1])
            }
            Geraet::Logik(lg) => {
                let u_y = potential(x, lg.aus) - potential(x, lg.vss);
                let mut p = potential(x, lg.aus) * s[0]
                    + potential(x, lg.vdd) * s[1]
                    + potential(x, lg.vss) * s[2];
                for (j, &ek) in lg.eingaenge.iter().enumerate() {
                    p += potential(x, ek) * s[3 + j];
                }
                (u_y, p)
            }
            Geraet::Kippstufe(ks) => {
                let u_q = potential(x, ks.aus_q) - potential(x, ks.vss);
                let mut p = 0.0;
                for (pi, &iv) in s.iter().enumerate() {
                    p += potential(x, netz.knoten[t.k[pi]]) * iv;
                }
                (u_q, p)
            }
            Geraet::Zaehler(z) => {
                let u_q1n = potential(x, z.aus_qn[0]) - potential(x, z.vss);
                let mut p = 0.0;
                for (pi, &iv) in s.iter().enumerate() {
                    p += potential(x, netz.knoten[t.k[pi]]) * iv;
                }
                (u_q1n, p)
            }
            _ => {
                let u = u_ab(0, 1);
                (u, u * s[0])
            }
        };
        spannungen_bauteil.push(ohne_minus_null(u_rep));
        leistung.push(ohne_minus_null(p_val));
    }

    Momentaufnahme {
        netze,
        stroeme,
        leistung,
        elemente,
        spannungen_bauteil,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ausfuehren(
    plan: &Plan,
    teile: &[Teil],
    metas: &[SimMeta],
    netz: &GebautesNetz,
    ersatz: &ErsatzPlan,
    cfg: &TranConfig,
    opt: &SimOptionen,
    b: &mut Bericht,
) -> Result<Json, String> {
    if cfg.t_stop <= 0.0 || !cfg.t_stop.is_finite() {
        return Err("analyse.t_stop muss > 0 sein.".into());
    }
    if cfg.t_schritt <= 0.0 || !cfg.t_schritt.is_finite() {
        return Err("analyse.t_schritt muss > 0 sein.".into());
    }
    if cfg.t_max <= 0.0 || !cfg.t_max.is_finite() {
        return Err("analyse.t_max muss > 0 sein.".into());
    }

    // Ausgabepunkte k * t_schritt berechnen und max_punkte vorab prüfen (mit t_schritt-Vorschlag)
    let tol_t = cfg.t_schritt * 1e-9;
    let verhaeltnis = cfg.t_stop / cfg.t_schritt;
    if !verhaeltnis.is_finite() || verhaeltnis > 1e15 {
        return Err(fehler_max_punkte(cfg.t_stop, cfg.t_schritt, opt.max_punkte, None));
    }
    let k_max = ((cfg.t_stop + tol_t) / cfg.t_schritt).floor();
    let t_letzt = k_max * cfg.t_schritt;
    let extra_ende = if cfg.t_stop - t_letzt > 1e-12 * cfg.t_schritt {
        1.0
    } else {
        0.0
    };
    let gesamt_f = k_max + 1.0 + extra_ende;
    if gesamt_f > (opt.max_punkte as f64) {
        let anz = (gesamt_f <= 1e15).then(|| gesamt_f as u64);
        return Err(fehler_max_punkte(cfg.t_stop, cfg.t_schritt, opt.max_punkte, anz));
    }

    let mut ausgabe_zeiten = Vec::with_capacity(gesamt_f as usize);
    let mut k = 0usize;
    loop {
        let t = (k as f64) * cfg.t_schritt;
        if t > cfg.t_stop + tol_t {
            break;
        }
        ausgabe_zeiten.push(if (t - cfg.t_stop).abs() <= tol_t {
            cfg.t_stop
        } else {
            t
        });
        if ausgabe_zeiten.len() > opt.max_punkte {
            return Err(fehler_max_punkte(
                cfg.t_stop,
                cfg.t_schritt,
                opt.max_punkte,
                Some(ausgabe_zeiten.len() as u64),
            ));
        }
        k += 1;
    }
    if ausgabe_zeiten
        .last()
        .is_some_and(|&lt| cfg.t_stop - lt > 1e-12 * cfg.t_schritt)
    {
        ausgabe_zeiten.push(cfg.t_stop);
        if ausgabe_zeiten.len() > opt.max_punkte {
            return Err(fehler_max_punkte(
                cfg.t_stop,
                cfg.t_schritt,
                opt.max_punkte,
                Some(ausgabe_zeiten.len() as u64),
            ));
        }
    }

    if cfg.verfahren == Verfahren::Euler {
        b.melde(
            "hinweis",
            "",
            "Verfahren Euler rückwärts verursacht numerische Dämpfung bei Schwingungen.",
        );
    }

    // Signale je Quelle lesen
    let mut signale: Vec<Option<Signal>> = vec![None; teile.len()];
    for (i, (t, meta)) in teile.iter().zip(metas).enumerate() {
        if t.quelle() {
            let basis = match &netz.geraete[i] {
                Geraet::Linear(lg) => match lg.art {
                    LinearArt::Spannungsquelle { u, .. } => u,
                    LinearArt::Stromquelle { i, .. } => i,
                    _ => 0.0,
                },
                _ => 0.0,
            };
            signale[i] = Some(Signal::lesen(basis, meta.signal.as_ref())?);
        }
    }

    // Bruchpunkte aus allen Quellen, Schalter-Ereignissen und t_stop sammeln
    let mut t_max_eff = cfg.t_max;
    let mut bruchpunkte = vec![cfg.t_stop];
    for sig in signale.iter().flatten() {
        bruchpunkte.extend(sig.bruchpunkte(cfg.t_stop));
        if let Some(ms) = sig.max_schritt() {
            t_max_eff = t_max_eff.min(ms);
        }
    }
    for meta in metas {
        for &(t_ev, _) in &meta.ereignisse {
            if t_ev > 0.0 && t_ev <= cfg.t_stop {
                bruchpunkte.push(t_ev);
            }
        }
    }
    bruchpunkte.sort_by(|a, b| a.total_cmp(b));
    let mut bp_einzig: Vec<f64> = vec![];
    for tb in bruchpunkte {
        if bp_einzig
            .last()
            .is_none_or(|&prev| (tb - prev).abs() > 1e-13 * cfg.t_stop)
        {
            bp_einzig.push(tb);
        }
    }

    // Arbeitskopie der Geräte (damit Schalter-Ereignisse den Zustand fortschreiben können)
    let mut geraete = netz.geraete.clone();
    // Schalter-Ereignisse bei t == 0 sofort anwenden
    for (ti, (t, meta)) in teile.iter().zip(metas).enumerate() {
        for (t_ev, z) in &meta.ereignisse {
            if *t_ev == 0.0 {
                if let Geraet::Linear(lg) = &mut geraete[ti] {
                    if let LinearArt::Schalter { zustand, .. } = &mut lg.art {
                        *zustand = schalter_code(&t.modell, z);
                    }
                }
            }
        }
    }

    let mut speicher = sammle_speicher(&geraete);
    let mut konv = Konvergenz::default();
    let mut phasen = vec![Phase::Aus; teile.len()];
    let mut ereignis_log: Vec<Json> = vec![];

    // Kanäle für Ausgabe (stroeme, leistung und elemente) vorbereiten
    let mut strom_kanaele = vec![];
    let mut leistung_teile = vec![];
    let mut element_kanaele = vec![];
    for ti in 0..ersatz.sichtbare_teile {
        let t = &teile[ti];
        let g = &geraete[ti];
        if t.leitung {
            continue;
        }
        if let Some(&ic_idx) = ersatz.ic_nach_teil.get(&ti) {
            let ic = &ersatz.ics[ic_idx];
            if ic.fehlgeschlagen.is_none() {
                leistung_teile.push(ti);
                for (pi, pname) in t.pins.iter().enumerate() {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", ic.id),
                        teil_idx: ti,
                        pin_idx: None,
                        ic_pin: Some((ic_idx, pi)),
                    });
                }
                for el in &ic.elemente {
                    let et = &teile[el.teil_idx];
                    let eg = &geraete[el.teil_idx];
                    for (wi, gname) in ersatz::elem_tran_namen(et, eg).iter().enumerate() {
                        element_kanaele.push(ElementKanal {
                            schluessel: format!("{}.{gname}", et.id),
                            teil_idx: el.teil_idx,
                            wert_idx: wi,
                        });
                    }
                }
            }
            continue;
        }
        if matches!(
            g,
            Geraet::Linear(lg)
                if matches!(lg.art, LinearArt::NichtGerechnet | LinearArt::Verbinder)
        ) {
            continue;
        }
        leistung_teile.push(ti);
        match g {
            Geraet::Linear(lg) if matches!(lg.art, LinearArt::Potentiometer { .. }) => {
                for (pi, pname) in ["A", "S", "E"].iter().enumerate() {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Bjt(_)
            | Geraet::Lehrbuch(crate::sim::geraete::lehrbuch::LehrbuchGeraet {
                art: LehrbuchArt::Bipolar { .. },
                ..
            }) => {
                for (pi, pname) in ["B", "C", "E"].iter().enumerate() {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Mos(_)
            | Geraet::Lehrbuch(crate::sim::geraete::lehrbuch::LehrbuchGeraet {
                art: LehrbuchArt::Mos { .. },
                ..
            }) => {
                for (pi, pname) in ["G", "D", "S"].iter().enumerate() {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Opv(_) | Geraet::Komparator(_) => {
                strom_kanaele.push(StromKanal {
                    schluessel: format!("{}.aus", t.id),
                    teil_idx: ti,
                    pin_idx: Some(0),
                    ic_pin: None,
                });
            }
            Geraet::Optokoppler(_) => {
                for (pi, pname) in ["A", "C"].iter().enumerate() {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Logik(lg) => {
                let mut namen = vec!["Y".to_string(), "VDD".to_string(), "VSS".to_string()];
                namen.extend(lg.eingang_namen.iter().cloned());
                for (pi, pname) in namen.into_iter().enumerate() {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Kippstufe(_) => {
                for (pi, pname) in crate::sim::geraete::kippstufe::KIPPSTUFE_PINS
                    .iter()
                    .enumerate()
                {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Zaehler(_) => {
                for (pi, pname) in crate::sim::geraete::zaehler::ZAEHLER_PINS
                    .iter()
                    .enumerate()
                {
                    strom_kanaele.push(StromKanal {
                        schluessel: format!("{}.{pname}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            _ => {
                strom_kanaele.push(StromKanal {
                    schluessel: t.id.clone(),
                    teil_idx: ti,
                    pin_idx: None,
                    ic_pin: None,
                });
            }
        }
    }

    let quelle_bei = |t: f64, rechts: bool| -> Vec<Option<f64>> {
        signale
            .iter()
            .map(|s| s.as_ref().map(|sig| sig.wert(t, rechts)))
            .collect()
    };

    if plan.unloesbar {
        return Ok(baue_tran_fehler(
            plan,
            teile,
            &geraete,
            ersatz,
            "fehler",
            &konv,
            &b.pruefungen,
            &b.grundlage,
        ));
    }

    let mut mna = match MnaSystem::neu(netz.unbekannte, netz.potentiale) {
        Ok(m) => m,
        Err(e) => {
            b.fehler("", e);
            return Ok(baue_tran_fehler(
                plan,
                teile,
                &geraete,
                ersatz,
                "fehler",
                &konv,
                &b.pruefungen,
                &b.grundlage,
            ));
        }
    };
    let mut lu = LuReell::neu(netz.unbekannte);

    // Prüfen ob irgendeine Energiequelle oder Anfangsbedingung vorliegt
    let hat_anfangswert = cfg.start == StartModus::Anfangswerte
        && (cfg.anfangswerte.values().any(|&v| v != 0.0)
            || teile.iter().any(|t| {
                t.wert("U_0").is_some_and(|v| v != 0.0) || t.wert("I_0").is_some_and(|v| v != 0.0)
            }));
    if !netz.kreise.quelle.contains(&true) && !hat_anfangswert {
        return Ok(baue_tran_fehler(
            plan,
            teile,
            &geraete,
            ersatz,
            "keine_quelle",
            &konv,
            &b.pruefungen,
            &b.grundlage,
        ));
    }

    // 1. Anfangszustand bei t = 0 berechnen
    let ov_0 = quelle_bei(0.0, true);
    let mut x = vec![0.0; netz.unbekannte];
    let mut d_aktuell = vec![0.0; speicher.len()];
    let mut starte_mit_anfangswerten = cfg.start == StartModus::Anfangswerte;
    let mut ist_astabil_anlauf = false;

    if !starte_mit_anfangswerten {
        match newton::loese_arbeitspunkt(
            &mut geraete,
            &mut phasen,
            &netz.gate_gueltig,
            &mut mna,
            &mut lu,
            &netz.gmin_knoten,
            opt,
            &x,
            &ov_0,
            &mut konv,
            false,
        ) {
            Ok(sol) => {
                x = sol;
                for g in &mut geraete {
                    if let Geraet::Zaehler(z) = g {
                        z.sync_nach_t0(&x);
                    }
                }
                for (si, s) in speicher.iter_mut().enumerate() {
                    let (_, q0, _) = s.zustand_und_steigung(&geraete, &x, None, opt);
                    s.q = [q0; 3];
                    s.d = [0.0; 2];
                    d_aktuell[si] = 0.0;
                }
            }
            Err(e) if e.ist_astabil => {
                // Geräte und Phasen sauber auf Ausgangsstand bei t = 0 zurücksetzen
                geraete = netz.geraete.clone();
                for (ti, (t, meta)) in teile.iter().zip(metas).enumerate() {
                    for (t_ev, z) in &meta.ereignisse {
                        if *t_ev == 0.0 {
                            if let Geraet::Linear(lg) = &mut geraete[ti] {
                                if let LinearArt::Schalter { zustand, .. } = &mut lg.art {
                                    *zustand = schalter_code(&t.modell, z);
                                }
                            }
                        }
                    }
                }
                phasen.fill(Phase::Aus);
                x.fill(0.0);
                starte_mit_anfangswerten = true;
                ist_astabil_anlauf = true;
            }
            Err(e) => {
                b.fehler("", format!("Arbeitspunkt bei t = 0 s: {}", e.grund));
                let z = if e.ist_singulaer {
                    "fehler"
                } else {
                    "nicht_konvergiert"
                };
                return Ok(baue_tran_fehler(
                    plan,
                    teile,
                    &geraete,
                    ersatz,
                    z,
                    &konv,
                    &b.pruefungen,
                    &b.grundlage,
                ));
            }
        }
    }

    if starte_mit_anfangswerten {
        // start: "anfangswerte" (UIC) oder astabiler Anlauf ab Einschaltzustand
        let (cap_offen, vorgeladen) = if ist_astabil_anlauf {
            kondensatoren_an_idealer_quelle(plan, teile, netz, &geraete, &speicher, cfg)
        } else {
            (vec![false; speicher.len()], vec![])
        };
        let mut cap_u = vec![0.0; speicher.len()];
        let mut ind_i = vec![0.0; speicher.len()];
        for (si, s) in speicher.iter().enumerate() {
            match &s.art {
                SpeicherArt::Kondensator { teil_idx, .. } => {
                    let id = &teile[*teil_idx].id;
                    cap_u[si] = cfg
                        .anfangswerte
                        .get(id)
                        .copied()
                        .or_else(|| teile[*teil_idx].wert("U_0"))
                        .unwrap_or(0.0);
                }
                SpeicherArt::Spule { teil_idx, .. } => {
                    let id = &teile[*teil_idx].id;
                    ind_i[si] = cfg
                        .anfangswerte
                        .get(id)
                        .copied()
                        .or_else(|| teile[*teil_idx].wert("I_0"))
                        .unwrap_or(0.0);
                }
                _ => (),
            }
        }
        match loese_eingefroren(
            &mut geraete,
            &mut phasen,
            &netz.gate_gueltig,
            &speicher,
            &cap_u,
            &cap_offen,
            &ind_i,
            &netz.gmin_knoten,
            netz.potentiale,
            netz.unbekannte,
            opt,
            &ov_0,
            &mut konv,
            true,
            true,
        ) {
            Ok((sol, d0)) => {
                x = sol;
                if ist_astabil_anlauf {
                    if vorgeladen.is_empty() {
                        b.melde(
                            "hinweis",
                            "",
                            "Kein stabiler Gleichstrom-Arbeitspunkt (astabile Schaltung); Zeitbereich startet ab Anfangswerten (Kondensatoren entladen, Spulen stromlos, Kippstufen/Zähler ab Einschaltzustand).",
                        );
                    } else {
                        let liste: Vec<String> = vorgeladen
                            .iter()
                            .map(|(sp_idx, id)| {
                                let (u_c, _, _) =
                                    speicher[*sp_idx].zustand_und_steigung(&geraete, &x, None, opt);
                                format!("{id} ({})", si(u_c, "V"))
                            })
                            .collect();
                        b.melde(
                            "hinweis",
                            "",
                            format!(
                                "Kein stabiler Gleichstrom-Arbeitspunkt (astabile Schaltung); Zeitbereich startet ab Einschaltzustand (Kondensatoren entladen, Spulen stromlos, Kippstufen/Zähler ab Einschaltzustand; direkt an Quelle ohne bekannten Innenwiderstand auf Gleichspannung vorgeladen: {}).",
                                liste.join(", ")
                            ),
                        );
                    }
                }
                for (si, s) in speicher.iter_mut().enumerate() {
                    let (_, q0, _) = s.zustand_und_steigung(&geraete, &x, None, opt);
                    s.q = [q0; 3];
                    s.d = [d0[si], d0[si]];
                    d_aktuell[si] = d0[si];
                }
            }
            Err(e) => {
                b.fehler("", format!("Anfangszustand bei t = 0 s: {}", e.grund));
                let z = if e.ist_singulaer {
                    "fehler"
                } else {
                    "nicht_konvergiert"
                };
                return Ok(baue_tran_fehler(
                    plan,
                    teile,
                    &geraete,
                    ersatz,
                    z,
                    &konv,
                    &b.pruefungen,
                    &b.grundlage,
                ));
            }
        }
    }

    lu.ungueltig_machen();

    // Ausgabespeicher und Extreme initialisieren
    let n_out = ausgabe_zeiten.len();
    let mut out_netze: Vec<Vec<f64>> = vec![Vec::with_capacity(n_out); ersatz.sichtbare_netze];
    let mut out_stroeme: Vec<Vec<f64>> = vec![Vec::with_capacity(n_out); strom_kanaele.len()];
    let mut out_leistung: Vec<Vec<f64>> = vec![Vec::with_capacity(n_out); leistung_teile.len()];
    let mut out_elemente: Vec<Vec<f64>> = vec![Vec::with_capacity(n_out); element_kanaele.len()];

    let mut ext_netze: Vec<Extremum> = vec![Extremum::neu(); ersatz.sichtbare_netze];
    let mut ext_stroeme: Vec<Extremum> = vec![Extremum::neu(); strom_kanaele.len()];
    let mut ext_leistung: Vec<Extremum> = vec![Extremum::neu(); leistung_teile.len()];
    let mut ext_elemente: Vec<Extremum> = vec![Extremum::neu(); element_kanaele.len()];
    let mut ext_spannung: Vec<Extremum> = vec![Extremum::neu(); leistung_teile.len()];

    let mut aktualisiere_extreme = |t: f64, snap: &Momentaufnahme| {
        for (e, &v) in ext_netze.iter_mut().zip(&snap.netze) {
            e.update(t, v);
        }
        for (e, &v) in ext_stroeme.iter_mut().zip(&snap.stroeme) {
            e.update(t, v);
        }
        for (e, &v) in ext_leistung.iter_mut().zip(&snap.leistung) {
            e.update(t, v);
        }
        for (e, &v) in ext_elemente.iter_mut().zip(&snap.elemente) {
            e.update(t, v);
        }
        for (e, &v) in ext_spannung.iter_mut().zip(&snap.spannungen_bauteil) {
            e.update(t, v);
        }
    };

    let mut snap_prev = momentaufnahme(
        plan,
        teile,
        netz,
        ersatz,
        &geraete,
        &phasen,
        &speicher,
        &d_aktuell,
        &x,
        opt,
        &strom_kanaele,
        &leistung_teile,
        &element_kanaele,
    );
    aktualisiere_extreme(0.0, &snap_prev);

    let mut out_idx = 0usize;
    if !ausgabe_zeiten.is_empty() && ausgabe_zeiten[0] == 0.0 {
        for (r, &v) in out_netze.iter_mut().zip(&snap_prev.netze) {
            r.push(v);
        }
        for (r, &v) in out_stroeme.iter_mut().zip(&snap_prev.stroeme) {
            r.push(v);
        }
        for (r, &v) in out_leistung.iter_mut().zip(&snap_prev.leistung) {
            r.push(v);
        }
        for (r, &v) in out_elemente.iter_mut().zip(&snap_prev.elemente) {
            r.push(v);
        }
        out_idx = 1;
    }

    let mut snap_prev2: Option<(f64, Momentaufnahme)> = None;
    let h_min = 1e-18 * cfg.t_stop;
    let t_ereignis = (1e-9_f64).min(1e-6 * cfg.t_stop);
    let eps_bp = 1e-13 * cfg.t_stop;
    let hat_lehrbuch = geraete.iter().any(|g| g.ist_lehrbuch());
    let hat_digital = geraete.iter().any(|g| g.ist_digital_diskret());
    let hat_ereignis = hat_lehrbuch || hat_digital;
    let hat_logik_totzeit = geraete
        .iter()
        .any(|g| matches!(g, Geraet::Logik(lg) if lg.hat_totzeit()));
    let mut logik_hist: Vec<Vec<(f64, f64)>> = geraete
        .iter()
        .map(|g| {
            if let Geraet::Logik(lg) = g {
                if lg.hat_totzeit() {
                    vec![(0.0, lg.y_statisch(&x).0)]
                } else {
                    Vec::new()
                }
            } else {
                Vec::new()
            }
        })
        .collect();
    let mut dyn_bp: Vec<f64> = Vec::new();
    let mut dyn_bp_idx = 0usize;

    let setze_zeit_zustaende =
        |geraete_akt: &mut [Geraet], t_q: f64, rechts: bool, hist: &[Vec<(f64, f64)>]| {
            if !hat_logik_totzeit && !hat_digital {
                return;
            }
            for (ti, g) in geraete_akt.iter_mut().enumerate() {
                match g {
                    Geraet::Logik(lg) if lg.hat_totzeit() => {
                        lg.y_delay_override = Some(logik_ziel_verz(
                            &hist[ti],
                            t_q,
                            lg.t_d_lh,
                            lg.t_d_hl,
                            rechts,
                        ));
                    }
                    Geraet::Kippstufe(ks) => ks.aktualisiere_flanke(t_q),
                    Geraet::Zaehler(z) => z.aktualisiere_flanken(t_q),
                    _ => (),
                }
            }
        };

    let naechster_flanken_bp = |geraete_akt: &[Geraet], t_akt: f64| -> f64 {
        let mut best = cfg.t_stop;
        if !hat_digital {
            return best;
        }
        for g in geraete_akt {
            match g {
                Geraet::Kippstufe(ks) => {
                    if let Some(tb) = ks.flanke_q.naechster_bruchpunkt(t_akt, eps_bp) {
                        best = best.min(tb);
                    }
                }
                Geraet::Zaehler(z) => {
                    if let Some(tb) = z.naechster_bruchpunkt(t_akt, eps_bp) {
                        best = best.min(tb);
                    }
                }
                _ => (),
            }
        }
        best
    };

    let flanken_max_schritt = |geraete_akt: &[Geraet], t_akt: f64| -> f64 {
        let mut best = t_max_eff;
        if !hat_digital {
            return best;
        }
        for g in geraete_akt {
            match g {
                Geraet::Kippstufe(ks) => {
                    if let Some(ms) = ks.flanke_q.max_schritt(t_akt, eps_bp) {
                        best = best.min(ms);
                    }
                }
                Geraet::Zaehler(z) => {
                    if let Some(ms) = z.max_schritt(t_akt, eps_bp) {
                        best = best.min(ms);
                    }
                }
                _ => (),
            }
        }
        best
    };

    let pruefe_ereignis_verletzt =
        |geraete_akt: &[Geraet], phasen_akt: &[Phase], x_v: &[f64]| -> bool {
            for (ti, g) in geraete_akt.iter().enumerate() {
                match g {
                    Geraet::Lehrbuch(lb) if lb.ereignis_pruefen(phasen_akt[ti], x_v).is_some() => {
                        return true;
                    }
                    Geraet::Kippstufe(ks) if ks.ereignis_pruefen(x_v).is_some() => {
                        return true;
                    }
                    Geraet::Zaehler(z) if z.ereignis_pruefen(x_v) => {
                        return true;
                    }
                    _ => (),
                }
            }
            false
        };

    let protokolliere_logik = |geraete_akt: &[Geraet],
                               x_akt: &[f64],
                               t_alt_ev: f64,
                               t_neu_ev: f64,
                               nur_sprung: bool,
                               hist: &mut [Vec<(f64, f64)>],
                               dbp: &mut Vec<f64>| {
        if !hat_logik_totzeit {
            return;
        }
        for (ti, g) in geraete_akt.iter().enumerate() {
            if let Geraet::Logik(lg) = g {
                if lg.hat_totzeit() {
                    let y_neu = lg.y_statisch(x_akt).0;
                    let y_alt = hist[ti].last().map_or(y_neu, |&(_, v)| v);
                    if nur_sprung && (y_neu - y_alt).abs() <= 1e-6 {
                        continue;
                    }
                    hist[ti].push((t_neu_ev, y_neu));
                    if (y_neu - y_alt).abs() > 1e-3 {
                        let td = if y_neu >= y_alt { lg.t_d_lh } else { lg.t_d_hl };
                        if td > 0.0 {
                            fuege_dyn_bp_hinzu(dbp, t_alt_ev + td, t_neu_ev, cfg.t_stop);
                            fuege_dyn_bp_hinzu(dbp, t_neu_ev + td, t_neu_ev, cfg.t_stop);
                        }
                    }
                }
            }
        }
    };

    let rein_linear = geraete
        .iter()
        .all(|g| !g.ist_nichtlinear() && !g.ist_lehrbuch());

    let mut t = 0.0_f64;
    let start_skala = (opt.reltol.sqrt() * 0.1).clamp(1e-4, 1e-2);
    let mut h = (t_max_eff * start_skala)
        .min(cfg.t_schritt * start_skala)
        .min(cfg.t_stop / 1000.0)
        .max(h_min);
    let mut h_hist = [h, h];
    let mut hist_len = 1usize; // nach t=0 und nach jedem Bruchpunkt = 1 (erster Schritt Euler)
    let mut h_lu_letzte: Option<(f64, SchrittMethode)> = None;

    let mut angenommen = 0usize;
    let mut verworfen = 0usize;
    let mut kleinste_h = f64::INFINITY;
    let mut groesste_h = 0.0_f64;

    let mut bp_idx = 0usize;
    let max_gesamt_schritte = 2_000_000usize;

    // Hilfsfunktion für einen Kandidatenschritt von t nach t + h_try mit gegebenen phasen & rechts-Flag
    let loese_schritt = |t_ziel: f64,
                         h_try: f64,
                         m: SchrittMethode,
                         h_alt: f64,
                         geraete_akt: &[Geraet],
                         phasen_akt: &[Phase],
                         speicher_akt: &[Speicher],
                         x_guess: &[f64],
                         mna_sys: &mut MnaSystem,
                         lu_sys: &mut LuReell,
                         h_lu_prev: &mut Option<(f64, SchrittMethode)>,
                         rechts: bool|
     -> Result<(Vec<f64>, usize), NewtonFehler> {
        let ov = quelle_bei(t_ziel, rechts);
        let wiederverwenden = rein_linear
            && h_lu_prev.is_some_and(|(hl, ml)| (hl - h_try).abs() <= 1e-15 * hl.max(1e-30) && ml == m);
        if !wiederverwenden {
            lu_sys.ungueltig_machen();
        }
        let extra = |x_k: &[f64], arb: &[Arbeitspunkt], ms: &mut MnaSystem| {
            let arb_opt = if arb.is_empty() { None } else { Some(arb) };
            for s in speicher_akt {
                s.stempel_begleitmodell(
                    geraete_akt,
                    x_k,
                    arb_opt,
                    ms,
                    opt,
                    h_try,
                    h_alt,
                    m,
                    wiederverwenden,
                );
            }
        };
        let erg = newton::newton_lauf(
            geraete_akt,
            phasen_akt,
            mna_sys,
            lu_sys,
            &netz.gmin_knoten,
            opt,
            x_guess,
            opt.itl4,
            0.0,
            1.0,
            &ov,
            wiederverwenden,
            extra,
        )?;
        if rein_linear {
            *h_lu_prev = Some((h_try, m));
        }
        Ok((erg.x, erg.schritte))
    };

    while t < cfg.t_stop - 1e-14 * cfg.t_stop {
        if angenommen + verworfen >= max_gesamt_schritte {
            b.fehler(
                "",
                format!(
                    "Zeitbereich abgebrochen bei t = {}: Schrittgrenze überschritten.",
                    si(t, "s")
                ),
            );
            return Ok(baue_tran_fehler(
                plan,
                teile,
                &geraete,
                ersatz,
                "nicht_konvergiert",
                &konv,
                &b.pruefungen,
                &b.grundlage,
            ));
        }

        while bp_idx < bp_einzig.len() && bp_einzig[bp_idx] <= t + 1e-14 * cfg.t_stop {
            bp_idx += 1;
        }
        while dyn_bp_idx < dyn_bp.len() && dyn_bp[dyn_bp_idx] <= t + 1e-14 * cfg.t_stop {
            dyn_bp_idx += 1;
        }
        let naechster_bp = bp_einzig
            .get(bp_idx)
            .copied()
            .unwrap_or(cfg.t_stop)
            .min(dyn_bp.get(dyn_bp_idx).copied().unwrap_or(cfg.t_stop))
            .min(naechster_flanken_bp(&geraete, t));

        // Die ersten 2 Schritte nach t = 0 und nach jedem Bruchpunkt mit Euler rückwärts,
        // damit Trapez-Klingeln gedämpft wird und 3 glatte Stützstellen für DD_3 vorliegen.
        let methode = if hist_len <= 2 || cfg.verfahren == Verfahren::Euler {
            SchrittMethode::Euler
        } else if cfg.verfahren == Verfahren::Gear2 {
            SchrittMethode::Gear2
        } else {
            SchrittMethode::Trapez
        };

        let t_max_akt = flanken_max_schritt(&geraete, t);
        let mut h_try = h.min(t_max_akt);
        let mut trifft_bp = false;
        let abstand_bp = naechster_bp - t;
        if h_try >= abstand_bp - 1e-13 * cfg.t_stop {
            h_try = abstand_bp;
            trifft_bp = true;
        } else if abstand_bp - h_try < 0.1 * h_try {
            h_try = 0.5 * abstand_bp;
        }

        if h_try < h_min {
            b.fehler(
                "",
                format!(
                    "Zeitbereich nicht konvergiert bei t = {}: Schrittweite unter 1e-18 · t_stop.",
                    si(t, "s")
                ),
            );
            return Ok(baue_tran_fehler(
                plan,
                teile,
                &geraete,
                ersatz,
                "nicht_konvergiert",
                &konv,
                &b.pruefungen,
                &b.grundlage,
            ));
        }

        let t_ziel = if trifft_bp { naechster_bp } else { t + h_try };

        // Schritt lösen (am Bruchpunkt linksseitiger Grenzwert, sonst regulär)
        setze_zeit_zustaende(&mut geraete, t_ziel, !trifft_bp, &logik_hist);
        let erg = loese_schritt(
            t_ziel,
            h_try,
            methode,
            h_hist[0],
            &geraete,
            &phasen,
            &speicher,
            &x,
            &mut mna,
            &mut lu,
            &mut h_lu_letzte,
            !trifft_bp,
        );

        let (x_cand, schr) = match erg {
            Ok(v) => v,
            Err(_) => {
                verworfen += 1;
                h = h_try / 8.0;
                h_lu_letzte = None;
                continue;
            }
        };
        konv.newton_schritte += schr;

        // 2. LTE-Schrittweitenkontrolle nach SPICE2
        let mut q_cand = Vec::with_capacity(speicher.len());
        let mut d_cand = Vec::with_capacity(speicher.len());
        let mut h_empfohlen = t_max_eff;
        for s in &speicher {
            let (_, qn, _) = s.zustand_und_steigung(&geraete, &x_cand, None, opt);
            let dn = s.ableitung_aus_methode(qn, h_try, h_hist[0], methode);
            let h_s = s.lte_schrittweite(qn, dn, h_try, &h_hist, hist_len, methode, cfg.t_stop, opt);
            if h_s < h_empfohlen {
                h_empfohlen = h_s;
            }
            q_cand.push(qn);
            d_cand.push(dn);
        }

        if !speicher.is_empty() && h_empfohlen < 0.9 * h_try && h_try > 2.0 * h_min {
            verworfen += 1;
            h = (0.9 * h_empfohlen).min(0.5 * h_try).max(h_min);
            continue;
        }

        // Eingangsflanke von Gattern mit reiner Laufzeit-Totzeit fein genug für die Historie auflösen
        if hat_logik_totzeit && h_try > 2.0 * h_min {
            let mut zu_grob = false;
            for (ti, g) in geraete.iter().enumerate() {
                if let Geraet::Logik(lg) = g {
                    if lg.hat_totzeit() {
                        let y_alt = logik_hist[ti].last().map_or(0.0, |&(_, v)| v);
                        let y_neu = lg.y_statisch(&x_cand).0;
                        let skala = (lg.t_d_lh.max(lg.t_d_hl) + lg.tau_lh.max(lg.tau_hl)).max(1e-12);
                        if (y_neu - y_alt).abs() > 0.2 && h_try > 0.02 * skala {
                            zu_grob = true;
                            break;
                        }
                    }
                }
            }
            if zu_grob {
                verworfen += 1;
                h = (0.5 * h_try).max(h_min);
                continue;
            }
        }

        // 3. Ereignisprüfung (Lehrbuch-Halbleiter, Kippstufen, Zähler) mit Bisektion auf t_ereignis
        let ereignis_verletzt = hat_ereignis && pruefe_ereignis_verletzt(&geraete, &phasen, &x_cand);

        if ereignis_verletzt {
            // Bisektion im Intervall [t, t_ziel] auf Genauigkeit t_ereignis
            let mut t_lo = t;
            let mut t_hi = t_ziel;
            let mut x_lo = x.clone();
            let mut x_hi = x_cand;
            let mut bis_ok = true;
            let mut bis_it = 0usize;
            let t_ev_tol = t_ereignis.max(1e-13 * t_hi.abs().max(1.0));
            while t_hi - t_lo > t_ev_tol && bis_it < 80 {
                bis_it += 1;
                let t_mid = 0.5 * (t_lo + t_hi);
                let h_mid = t_mid - t;
                setze_zeit_zustaende(&mut geraete, t_mid, true, &logik_hist);
                match loese_schritt(
                    t_mid,
                    h_mid,
                    methode,
                    h_hist[0],
                    &geraete,
                    &phasen,
                    &speicher,
                    &x_lo,
                    &mut mna,
                    &mut lu,
                    &mut h_lu_letzte,
                    true,
                ) {
                    Ok((xm, sm)) => {
                        konv.newton_schritte += sm;
                        if pruefe_ereignis_verletzt(&geraete, &phasen, &xm) {
                            t_hi = t_mid;
                            x_hi = xm;
                        } else {
                            t_lo = t_mid;
                            x_lo = xm;
                        }
                    }
                    Err(_) => {
                        bis_ok = false;
                        break;
                    }
                }
            }
            if !bis_ok {
                verworfen += 1;
                h = h_try * 0.25;
                continue;
            }

            // Schritt bis t_hi akzeptieren (altes Zustandsintervall endet genau am Ereignis t_hi)
            setze_zeit_zustaende(&mut geraete, t_hi, false, &logik_hist);
            let h_ev = t_hi - t;
            let mut d_ev = Vec::with_capacity(speicher.len());
            for s in &mut speicher {
                let (_, qn, _) = s.zustand_und_steigung(&geraete, &x_hi, None, opt);
                let dn = s.ableitung_aus_methode(qn, h_ev, h_hist[0], methode);
                s.vorruecken(qn, dn);
                d_ev.push(dn);
            }
            let snap_ev = momentaufnahme(
                plan,
                teile,
                netz,
                ersatz,
                &geraete,
                &phasen,
                &speicher,
                &d_ev,
                &x_hi,
                opt,
                &strom_kanaele,
                &leistung_teile,
                &element_kanaele,
            );
            aktualisiere_extreme(t_hi, &snap_ev);
            emittiere_ausgaben(
                t,
                &snap_prev,
                t_hi,
                &snap_ev,
                None,
                &ausgabe_zeiten,
                &mut out_idx,
                &mut out_netze,
                &mut out_stroeme,
                &mut out_leistung,
                &mut out_elemente,
            );

            // Neue Zustände (Lehrbuch, Kippstufe, Zähler) bei t_hi anwenden und dokumentieren
            let mut braucht_post_solve = false;
            for (ti, g) in geraete.iter_mut().enumerate() {
                match g {
                    Geraet::Lehrbuch(lb) => {
                        if let Some(neu) = lb.ereignis_pruefen(phasen[ti], &x_hi) {
                            phasen[ti] = neu;
                            braucht_post_solve = true;
                            let z_txt = lb.zustand_text(neu, &x_hi, true);
                            ereignis_log.push(obj!(
                                "t" => ohne_minus_null(t_hi),
                                "bauteil" => &teile[ti].id,
                                "zustand" => z_txt
                            ));
                        }
                    }
                    Geraet::Kippstufe(ks) => {
                        if let Some((z_txt, sofort)) = ks.anwenden_ereignis(t_hi, &x_hi) {
                            braucht_post_solve |= sofort;
                            ereignis_log.push(obj!(
                                "t" => ohne_minus_null(t_hi),
                                "bauteil" => &teile[ti].id,
                                "zustand" => z_txt
                            ));
                        }
                    }
                    Geraet::Zaehler(z) => {
                        if let crate::sim::geraete::zaehler::ZaehlerEreignis::Zustand {
                            text,
                            sofort,
                        } = z.anwenden_ereignis(t_hi, &x_hi)
                        {
                            braucht_post_solve |= sofort;
                            ereignis_log.push(obj!(
                                "t" => ohne_minus_null(t_hi),
                                "bauteil" => &teile[ti].id,
                                "zustand" => text
                            ));
                        }
                    }
                    _ => (),
                }
            }

            // Nach-Ereignis-Zustand bei t_hi+ (bei Sprung mit eingefrorenen C/L neu berechnen;
            // bei glatter Flanke mit t_flanke > 0 oder t_pd > 0 bleibt x_hi stetig!)
            protokolliere_logik(&geraete, &x_hi, t, t_hi, false, &mut logik_hist, &mut dyn_bp);
            setze_zeit_zustaende(&mut geraete, t_hi, true, &logik_hist);
            if braucht_post_solve {
                let ov_post = quelle_bei(t_hi, true);
                let mut cap_u = vec![0.0; speicher.len()];
                let mut ind_i = vec![0.0; speicher.len()];
                for (si, s) in speicher.iter().enumerate() {
                    let (u_oder_i, _, _) = s.zustand_und_steigung(&geraete, &x_hi, None, opt);
                    if s.ist_spule() {
                        ind_i[si] = u_oder_i;
                    } else {
                        cap_u[si] = u_oder_i;
                    }
                }
                let cap_offen_post = vec![false; speicher.len()];
                if let Ok((x_post, d_post)) = loese_eingefroren(
                    &mut geraete,
                    &mut phasen,
                    &netz.gate_gueltig,
                    &speicher,
                    &cap_u,
                    &cap_offen_post,
                    &ind_i,
                    &netz.gmin_knoten,
                    netz.potentiale,
                    netz.unbekannte,
                    opt,
                    &ov_post,
                    &mut konv,
                    true,
                    false,
                ) {
                    x = x_post;
                    protokolliere_logik(&geraete, &x, t_hi, t_hi, true, &mut logik_hist, &mut dyn_bp);
                    for (si, s) in speicher.iter_mut().enumerate() {
                        let (_, q0, _) = s.zustand_und_steigung(&geraete, &x, None, opt);
                        s.q = [q0; 3];
                        s.d = [d_post[si], d_post[si]];
                    }
                    snap_prev = momentaufnahme(
                        plan,
                        teile,
                        netz,
                        ersatz,
                        &geraete,
                        &phasen,
                        &speicher,
                        &d_post,
                        &x,
                        opt,
                        &strom_kanaele,
                        &leistung_teile,
                        &element_kanaele,
                    );
                    aktualisiere_extreme(t_hi, &snap_prev);
                } else {
                    x = x_hi;
                    snap_prev = snap_ev;
                }
            } else {
                x = x_hi;
                snap_prev = snap_ev;
            }

            angenommen += 1;
            kleinste_h = kleinste_h.min(h_ev);
            groesste_h = groesste_h.max(h_ev);
            t = t_hi;
            hist_len = 1; // Nach Ereignis wieder mit Euler starten
            snap_prev2 = None;
            h_lu_letzte = None;
            lu.ungueltig_machen();
            let naechster = bp_einzig
                .iter()
                .copied()
                .find(|&tb| tb > t + 1e-14 * cfg.t_stop)
                .unwrap_or(cfg.t_stop)
                .min(
                    dyn_bp
                        .iter()
                        .copied()
                        .find(|&tb| tb > t + 1e-14 * cfg.t_stop)
                        .unwrap_or(cfg.t_stop),
                )
                .min(naechster_flanken_bp(&geraete, t));
            h = (t_max_eff * start_skala)
                .min(h_try)
                .min(flanken_max_schritt(&geraete, t))
                .min((naechster - t).max(h_min))
                .max(h_min);
            continue;
        }

        // 4. Schritt akzeptieren!
        angenommen += 1;
        kleinste_h = kleinste_h.min(h_try);
        groesste_h = groesste_h.max(h_try);

        for (si, s) in speicher.iter_mut().enumerate() {
            s.vorruecken(q_cand[si], d_cand[si]);
        }

        let snap_curr = momentaufnahme(
            plan,
            teile,
            netz,
            ersatz,
            &geraete,
            &phasen,
            &speicher,
            &d_cand,
            &x_cand,
            opt,
            &strom_kanaele,
            &leistung_teile,
            &element_kanaele,
        );
        aktualisiere_extreme(t_ziel, &snap_curr);

        let quad_vorher = if methode == SchrittMethode::Gear2 {
            snap_prev2.as_ref()
        } else {
            None
        };
        emittiere_ausgaben(
            t,
            &snap_prev,
            t_ziel,
            &snap_curr,
            quad_vorher,
            &ausgabe_zeiten,
            &mut out_idx,
            &mut out_netze,
            &mut out_stroeme,
            &mut out_leistung,
            &mut out_elemente,
        );

        let t_alt = t;
        t = t_ziel;
        x = x_cand;
        protokolliere_logik(&geraete, &x, t_alt, t, false, &mut logik_hist, &mut dyn_bp);

        if trifft_bp && t < cfg.t_stop - 1e-14 * cfg.t_stop {
            // Schalter-Ereignisse an diesem Bruchpunkt anwenden
            let mut schalter_geaendert = false;
            for (ti, (teil, meta)) in teile.iter().zip(metas).enumerate() {
                for (t_ev, z_str) in &meta.ereignisse {
                    if (*t_ev - t).abs() <= 1e-13 * cfg.t_stop {
                        if let Geraet::Linear(lg) = &mut geraete[ti] {
                            if let LinearArt::Schalter { zustand, .. } = &mut lg.art {
                                let neu_code = schalter_code(&teil.modell, z_str);
                                if *zustand != neu_code {
                                    *zustand = neu_code;
                                    schalter_geaendert = true;
                                    ereignis_log.push(obj!(
                                        "t" => ohne_minus_null(t),
                                        "bauteil" => &teil.id,
                                        "zustand" => z_str.as_str()
                                    ));
                                }
                            }
                        }
                    }
                }
            }

            // Prüfen, ob eine Quelle hier einen Sprung hat
            let ov_links = quelle_bei(t, false);
            let ov_rechts = quelle_bei(t, true);
            let quelle_sprung = ov_links
                .iter()
                .zip(&ov_rechts)
                .any(|(a, b)| match (a, b) {
                    (Some(va), Some(vb)) => (va - vb).abs() > 1e-12 * va.abs().max(vb.abs()).max(1.0),
                    _ => false,
                });
            let delay_sprung = hat_logik_totzeit
                && geraete.iter().enumerate().any(|(ti, g)| {
                    if let Geraet::Logik(lg) = g {
                        if lg.hat_totzeit() {
                            let yl =
                                logik_ziel_verz(&logik_hist[ti], t, lg.t_d_lh, lg.t_d_hl, false);
                            let yr =
                                logik_ziel_verz(&logik_hist[ti], t, lg.t_d_lh, lg.t_d_hl, true);
                            return (yr - yl).abs() > 1e-6;
                        }
                    }
                    false
                });

            if schalter_geaendert || quelle_sprung || delay_sprung {
                setze_zeit_zustaende(&mut geraete, t, true, &logik_hist);
                let mut cap_u = vec![0.0; speicher.len()];
                let mut ind_i = vec![0.0; speicher.len()];
                for (si, s) in speicher.iter().enumerate() {
                    let (u_oder_i, _, _) = s.zustand_und_steigung(&geraete, &x, None, opt);
                    if s.ist_spule() {
                        ind_i[si] = u_oder_i;
                    } else {
                        cap_u[si] = u_oder_i;
                    }
                }
                let cap_offen_post = vec![false; speicher.len()];
                if let Ok((x_post, d_post)) = loese_eingefroren(
                    &mut geraete,
                    &mut phasen,
                    &netz.gate_gueltig,
                    &speicher,
                    &cap_u,
                    &cap_offen_post,
                    &ind_i,
                    &netz.gmin_knoten,
                    netz.potentiale,
                    netz.unbekannte,
                    opt,
                    &ov_rechts,
                    &mut konv,
                    true,
                    false,
                ) {
                    x = x_post;
                    d_aktuell = d_post;
                    // Unmittelbare Digital-Ereignisse durch einen Schalter-/Quellensprung bei t+ anwenden
                    if hat_digital {
                        for _ in 0..20 {
                            let mut sofort_neu = false;
                            for (ti, g) in geraete.iter_mut().enumerate() {
                                match g {
                                    Geraet::Kippstufe(ks) => {
                                        if let Some((z_txt, sofort)) = ks.anwenden_ereignis(t, &x) {
                                            sofort_neu |= sofort;
                                            ereignis_log.push(obj!(
                                                "t" => ohne_minus_null(t),
                                                "bauteil" => &teile[ti].id,
                                                "zustand" => z_txt
                                            ));
                                        }
                                    }
                                    Geraet::Zaehler(z) => {
                                        if let crate::sim::geraete::zaehler::ZaehlerEreignis::Zustand {
                                            text,
                                            sofort,
                                        } = z.anwenden_ereignis(t, &x)
                                        {
                                            sofort_neu |= sofort;
                                            ereignis_log.push(obj!(
                                                "t" => ohne_minus_null(t),
                                                "bauteil" => &teile[ti].id,
                                                "zustand" => text
                                            ));
                                        }
                                    }
                                    _ => (),
                                }
                            }
                            if !sofort_neu {
                                break;
                            }
                            setze_zeit_zustaende(&mut geraete, t, true, &logik_hist);
                            if let Ok((x_p2, d_p2)) = loese_eingefroren(
                                &mut geraete,
                                &mut phasen,
                                &netz.gate_gueltig,
                                &speicher,
                                &cap_u,
                                &cap_offen_post,
                                &ind_i,
                                &netz.gmin_knoten,
                                netz.potentiale,
                                netz.unbekannte,
                                opt,
                                &ov_rechts,
                                &mut konv,
                                true,
                                false,
                            ) {
                                x = x_p2;
                                d_aktuell = d_p2;
                            } else {
                                break;
                            }
                        }
                    }
                    protokolliere_logik(&geraete, &x, t, t, true, &mut logik_hist, &mut dyn_bp);
                    for (si, s) in speicher.iter_mut().enumerate() {
                        let (_, q0, _) = s.zustand_und_steigung(&geraete, &x, None, opt);
                        s.q = [q0; 3];
                        s.d = [d_aktuell[si], d_aktuell[si]];
                    }
                    snap_prev = momentaufnahme(
                        plan,
                        teile,
                        netz,
                        ersatz,
                        &geraete,
                        &phasen,
                        &speicher,
                        &d_aktuell,
                        &x,
                        opt,
                        &strom_kanaele,
                        &leistung_teile,
                        &element_kanaele,
                    );
                    aktualisiere_extreme(t, &snap_prev);
                } else {
                    snap_prev = snap_curr;
                }
            } else {
                snap_prev = snap_curr;
            }

            // Nach Bruchpunkt immer mit Euler rückwärts fortfahren
            hist_len = 1;
            snap_prev2 = None;
            h_lu_letzte = None;
            lu.ungueltig_machen();
            let naechster = bp_einzig
                .iter()
                .copied()
                .find(|&tb| tb > t + 1e-14 * cfg.t_stop)
                .unwrap_or(cfg.t_stop)
                .min(
                    dyn_bp
                        .iter()
                        .copied()
                        .find(|&tb| tb > t + 1e-14 * cfg.t_stop)
                        .unwrap_or(cfg.t_stop),
                )
                .min(naechster_flanken_bp(&geraete, t));
            h = (t_max_eff * start_skala)
                .min((naechster - t) / 10.0)
                .min(flanken_max_schritt(&geraete, t))
                .max(h_min);
        } else {
            snap_prev2 = Some((t_alt, snap_prev));
            snap_prev = snap_curr;
            h_hist[1] = h_hist[0];
            h_hist[0] = h_try;
            hist_len = (hist_len + 1).min(3);
            let ziel_h = if speicher.is_empty() {
                t_max_eff
            } else {
                // Schrittwachstum höchstens 2·h_n (erforderlich u. a. für BDF2-/Gear-2-Stabilität)
                (0.9 * h_empfohlen).min(2.0 * h_try).min(t_max_eff)
            };
            h = ziel_h.max(h_min);
        }
    }

    // Eventuellen letzten Ausgabepunkt auffüllen (falls numerisch minimal hinter t)
    while out_idx < ausgabe_zeiten.len() {
        for (r, &v) in out_netze.iter_mut().zip(&snap_prev.netze) {
            r.push(v);
        }
        for (r, &v) in out_stroeme.iter_mut().zip(&snap_prev.stroeme) {
            r.push(v);
        }
        for (r, &v) in out_leistung.iter_mut().zip(&snap_prev.leistung) {
            r.push(v);
        }
        for (r, &v) in out_elemente.iter_mut().zip(&snap_prev.elemente) {
            r.push(v);
        }
        out_idx += 1;
    }

    // Bauteilgrenzen gegen die inneren Extreme prüfen (Prüfungen mit Zeitpunkt!)
    pruefe_grenzen_zeit(
        teile,
        &leistung_teile,
        &strom_kanaele,
        &ext_stroeme,
        &ext_leistung,
        &ext_spannung,
        b,
    );

    let netzliste: Vec<Json> = (0..ersatz.sichtbare_netze)
        .map(|i| plan.grunddaten(i))
        .collect();
    let netze_obj = Json::Objekt(
        out_netze
            .into_iter()
            .enumerate()
            .map(|(i, r)| (format!("N{i}"), Json::from(r)))
            .collect(),
    );
    let stroeme_obj = Json::Objekt(
        strom_kanaele
            .iter()
            .zip(out_stroeme)
            .map(|(k, r)| (k.schluessel.clone(), Json::from(r)))
            .collect(),
    );
    let leistung_obj = Json::Objekt(
        leistung_teile
            .iter()
            .zip(out_leistung)
            .map(|(&ti, r)| (teile[ti].id.clone(), Json::from(r)))
            .collect(),
    );
    let elemente_obj = Json::Objekt(
        element_kanaele
            .iter()
            .zip(out_elemente)
            .map(|(k, r)| (k.schluessel.clone(), Json::from(r)))
            .collect(),
    );
    let extreme_obj = obj!(
        "netze" => Json::Objekt(
            ext_netze
                .iter()
                .enumerate()
                .map(|(i, e)| (format!("N{i}"), e.json()))
                .collect()
        ),
        "stroeme" => Json::Objekt(
            strom_kanaele
                .iter()
                .zip(&ext_stroeme)
                .map(|(k, e)| (k.schluessel.clone(), e.json()))
                .collect()
        ),
        "leistung" => Json::Objekt(
            leistung_teile
                .iter()
                .zip(&ext_leistung)
                .map(|(&ti, e)| (teile[ti].id.clone(), e.json()))
                .collect()
        ),
        "elemente" => Json::Objekt(
            element_kanaele
                .iter()
                .zip(&ext_elemente)
                .map(|(k, e)| (k.schluessel.clone(), e.json()))
                .collect()
        )
    );
    let bauteile_meta: Vec<Json> = (0..ersatz.sichtbare_teile)
        .filter(|&ti| !teile[ti].leitung)
        .map(|ti| {
            if let Some(ic) = ersatz.ist_ersatz_ic(ti) {
                ersatz::ic_bauteil_meta(ic, teile, &geraete, plan)
            } else {
                let t = &teile[ti];
                let g = &geraete[ti];
                obj!(
                    "id" => &t.id,
                    "modell" => &t.modell,
                    "modellstufe" => g.modellstufe(),
                    "grund_modellstufe" => g.grund_modellstufe(),
                    "pins" => plan.pins(t)
                )
            }
        })
        .collect();

    let schritte_obj = obj!(
        "angenommen" => angenommen,
        "verworfen" => verworfen,
        "kleinste" => if kleinste_h.is_finite() { Some(kleinste_h) } else { None },
        "groesste" => if groesste_h > 0.0 { Some(groesste_h) } else { None }
    );

    Ok(obj!(
        "zustand" => "geloest",
        "zeit" => ausgabe_zeiten,
        "netzliste" => netzliste,
        "netze" => netze_obj,
        "stroeme" => stroeme_obj,
        "leistung" => leistung_obj,
        "elemente" => elemente_obj,
        "extreme" => extreme_obj,
        "schritte" => schritte_obj,
        "ereignisse" => ereignis_log,
        "bauteile" => bauteile_meta,
        "konvergenz" => konv.json()
    ))
}

#[allow(clippy::too_many_arguments)]
fn emittiere_ausgaben(
    t_prev: f64,
    snap_prev: &Momentaufnahme,
    t_curr: f64,
    snap_curr: &Momentaufnahme,
    snap_prev2: Option<&(f64, Momentaufnahme)>,
    ausgabe_zeiten: &[f64],
    out_idx: &mut usize,
    out_netze: &mut [Vec<f64>],
    out_stroeme: &mut [Vec<f64>],
    out_leistung: &mut [Vec<f64>],
    out_elemente: &mut [Vec<f64>],
) {
    let eps = 1e-13 * ausgabe_zeiten.last().copied().unwrap_or(1.0).max(1e-12);
    while *out_idx < ausgabe_zeiten.len() && ausgabe_zeiten[*out_idx] <= t_curr + eps {
        let tt = ausgabe_zeiten[*out_idx];
        let interp = |y0: f64, y1: f64, y_prev2: Option<(f64, f64)>| -> f64 {
            let v = if let Some((t2, y2)) = y_prev2 {
                interpoliere_quadratisch(tt, t2, y2, t_prev, y0, t_curr, y1)
            } else {
                interpoliere_linear(tt, t_prev, y0, t_curr, y1)
            };
            ohne_minus_null(v)
        };
        for i in 0..out_netze.len() {
            let p2 = snap_prev2.map(|(t2, s)| (*t2, s.netze[i]));
            out_netze[i].push(interp(snap_prev.netze[i], snap_curr.netze[i], p2));
        }
        for i in 0..out_stroeme.len() {
            let p2 = snap_prev2.map(|(t2, s)| (*t2, s.stroeme[i]));
            out_stroeme[i].push(interp(snap_prev.stroeme[i], snap_curr.stroeme[i], p2));
        }
        for i in 0..out_leistung.len() {
            let p2 = snap_prev2.map(|(t2, s)| (*t2, s.leistung[i]));
            out_leistung[i].push(interp(snap_prev.leistung[i], snap_curr.leistung[i], p2));
        }
        for i in 0..out_elemente.len() {
            let p2 = snap_prev2.map(|(t2, s)| (*t2, s.elemente[i]));
            out_elemente[i].push(interp(snap_prev.elemente[i], snap_curr.elemente[i], p2));
        }
        *out_idx += 1;
    }
}

fn pruefe_grenzen_zeit(
    teile: &[Teil],
    leistung_teile: &[usize],
    strom_kanaele: &[StromKanal],
    ext_stroeme: &[Extremum],
    ext_leistung: &[Extremum],
    ext_spannung: &[Extremum],
    b: &mut Bericht,
) {
    let mut melde_zeit = |stufe: &str, id: &str, zeit: f64, text: String| {
        let mut j = obj!("stufe" => stufe, "bauteil" => id, "zeit" => ohne_minus_null(zeit), "text" => text);
        if id.is_empty() {
            j.set("bauteil", Option::<String>::None);
        }
        b.pruefungen.push(j);
    };

    for (li, &ti) in leistung_teile.iter().enumerate() {
        let t = &teile[ti];
        // P_max
        if let Some(grenze) = t.wert("P_max") {
            let e = &ext_leistung[li];
            let (wert, zeit) = if e.max.abs() >= e.min.abs() {
                (e.max.abs(), e.t_max)
            } else {
                (e.min.abs(), e.t_min)
            };
            if e.gesetzt && wert > grenze {
                let prozent = si(wert / grenze * 100.0, "%");
                melde_zeit(
                    "fehler",
                    &t.id,
                    zeit,
                    format!(
                        "{}: P = {} > P_max = {} ({prozent}) bei t = {}.",
                        t.id,
                        si(wert, "W"),
                        si(grenze, "W"),
                        si(zeit, "s")
                    ),
                );
            }
        }
        // U_max
        if let Some(grenze) = t.wert("U_max") {
            let e = &ext_spannung[li];
            let (wert, zeit) = if e.max.abs() >= e.min.abs() {
                (e.max.abs(), e.t_max)
            } else {
                (e.min.abs(), e.t_min)
            };
            if e.gesetzt && wert > grenze {
                let prozent = si(wert / grenze * 100.0, "%");
                melde_zeit(
                    "fehler",
                    &t.id,
                    zeit,
                    format!(
                        "{}: U = {} > U_max = {} ({prozent}) bei t = {}.",
                        t.id,
                        si(wert, "V"),
                        si(grenze, "V"),
                        si(zeit, "s")
                    ),
                );
            }
        }
        // U_R_max (Sperrspannung)
        if let Some(grenze) = t.wert("U_R_max") {
            let e = &ext_spannung[li];
            if e.gesetzt && e.min < -grenze {
                let wert = -e.min;
                let prozent = si(wert / grenze * 100.0, "%");
                melde_zeit(
                    "fehler",
                    &t.id,
                    e.t_min,
                    format!(
                        "{}: U_R = {} > U_R_max = {} ({prozent}) bei t = {}.",
                        t.id,
                        si(wert, "V"),
                        si(grenze, "V"),
                        si(e.t_min, "s")
                    ),
                );
            }
        }
        // Elko verpolt
        if t.modell == "elko" {
            let e = &ext_spannung[li];
            if e.gesetzt && e.min < -1e-6 {
                melde_zeit(
                    "warnung",
                    &t.id,
                    e.t_min,
                    format!("{} ist verpolt (U = {}) bei t = {}.", t.id, si(e.min, "V"), si(e.t_min, "s")),
                );
            }
        }
    }

    // Stromgrenzen
    for (ki, kanal) in strom_kanaele.iter().enumerate() {
        if kanal.ic_pin.is_some() {
            continue;
        }
        let t = &teile[kanal.teil_idx];
        let e = &ext_stroeme[ki];
        if !e.gesetzt {
            continue;
        }
        let (wert, zeit) = if e.max.abs() >= e.min.abs() {
            (e.max.abs(), e.t_max)
        } else {
            (e.min.abs(), e.t_min)
        };
        let limits: &[(&str, &str)] = match kanal.pin_idx {
            None => &[("I_max", "I"), ("I_nenn", "I")],
            Some(1) if matches!(t.modell.as_str(), "npn" | "pnp") => &[("I_C_max", "I_C")],
            Some(1) if matches!(t.modell.as_str(), "nmos" | "pmos") => &[("I_D_max", "I_D")],
            _ => &[],
        };
        for &(limit, name) in limits {
            if let Some(grenze) = t.wert(limit) {
                if wert > grenze {
                    let e_str = einheit(name);
                    let prozent = si(wert / grenze * 100.0, "%");
                    melde_zeit(
                        "fehler",
                        &t.id,
                        zeit,
                        format!(
                            "{}: {name} = {} > {limit} = {} ({prozent}) bei t = {}.",
                            t.id,
                            si(wert, e_str),
                            si(grenze, e_str),
                            si(zeit, "s")
                        ),
                    );
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn baue_tran_fehler(
    plan: &Plan,
    teile: &[Teil],
    geraete: &[Geraet],
    ersatz: &ErsatzPlan,
    zustand: &str,
    konv: &Konvergenz,
    _pruef: &[Json],
    _grund: &[Json],
) -> Json {
    let netzliste: Vec<Json> = (0..ersatz.sichtbare_netze)
        .map(|i| plan.grunddaten(i))
        .collect();
    let bauteile_meta: Vec<Json> = (0..ersatz.sichtbare_teile)
        .filter(|&ti| !teile[ti].leitung)
        .map(|ti| {
            if let Some(ic) = ersatz.ist_ersatz_ic(ti) {
                ersatz::ic_bauteil_meta(ic, teile, geraete, plan)
            } else {
                let t = &teile[ti];
                let g = &geraete[ti];
                obj!(
                    "id" => &t.id,
                    "modell" => &t.modell,
                    "modellstufe" => g.modellstufe(),
                    "grund_modellstufe" => g.grund_modellstufe(),
                    "pins" => plan.pins(t)
                )
            }
        })
        .collect();
    obj!(
        "zustand" => zustand,
        "zeit" => Vec::<f64>::new(),
        "netzliste" => netzliste,
        "netze" => obj!(),
        "stroeme" => obj!(),
        "leistung" => obj!(),
        "elemente" => obj!(),
        "extreme" => obj!(),
        "schritte" => obj!("angenommen" => 0usize, "verworfen" => 0usize, "kleinste" => Option::<f64>::None, "groesste" => Option::<f64>::None),
        "ereignisse" => Vec::<Json>::new(),
        "bauteile" => bauteile_meta,
        "konvergenz" => konv.json()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpolation_linear_und_quadratisch() {
        // Linear exakt auf Geraden
        let y = interpoliere_linear(0.3, 0.0, 2.0, 1.0, 7.0);
        assert!((y - 3.5).abs() < 1e-15);

        // Quadratisch exakt auf Parabel y(t) = 3*t^2 - 2*t + 1 bei beliebigen Abständen
        let f = |t: f64| 3.0 * t * t - 2.0 * t + 1.0;
        let (t0, t1, t2) = (0.1, 0.4, 0.9);
        for t in [0.45, 0.6, 0.77, 0.9] {
            let y_q = interpoliere_quadratisch(t, t0, f(t0), t1, f(t1), t2, f(t2));
            assert!((y_q - f(t)).abs() < 1e-14, "t={t}: {y_q} vs {}", f(t));
        }
    }

    #[test]
    fn gear2_koeffizienten_exakt_fuer_ungleiche_schritte() {
        let (h, h_alt) = (0.3, 0.1);
        let (a0, a1, a2) = gear2_koeff(h, h_alt);
        // Konstante y=1 -> Ableitung 0
        assert!((a0 + a1 + a2).abs() < 1e-14);
        // Gerade y(t) = t - t_n -> Ableitung 1
        assert!((a1 * (-h) + a2 * (-(h + h_alt)) - 1.0).abs() < 1e-14);
        // Parabel y(t) = (t - t_n)^2 -> Ableitung 0 bei t = t_n
        assert!((a1 * (h * h) + a2 * ((h + h_alt).powi(2))).abs() < 1e-14);
    }
}

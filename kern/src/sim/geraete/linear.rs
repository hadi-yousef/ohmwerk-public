use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};

#[derive(Clone, Debug)]
pub enum PotiTeil {
    Ohm(f64),
    Ideal(Option<usize>),
}

#[derive(Clone, Debug)]
pub enum LinearArt {
    Widerstand {
        a: Knoten,
        b: Knoten,
        r: f64,
    },
    IdealerZweig {
        a: Knoten,
        b: Knoten,
        zweig: Option<usize>,
    },
    Potentiometer {
        a: Knoten,
        s: Knoten,
        e: Knoten,
        as_teil: PotiTeil,
        se_teil: PotiTeil,
    },
    Spannungsquelle {
        plus: Knoten,
        minus: Knoten,
        u: f64,
        r_i: f64,
        zweig: usize,
    },
    Stromquelle {
        plus: Knoten,
        minus: Knoten,
        i: f64,
        /// false = echte Stromquelle (Strom aus + heraus), true = IC-Ruhestrom (Last von + nach −)
        ist_last: bool,
    },
    Kondensator {
        a: Knoten,
        b: Knoten,
        /// Innerer Knoten hinter ESR (gleich `a`, wenn ESR == 0)
        innen: Knoten,
        c: Option<f64>,
        esr: f64,
        r_leck: Option<f64>,
        u0: Option<f64>,
    },
    Spule {
        a: Knoten,
        b: Knoten,
        l: Option<f64>,
        r_dc: f64,
        i0: Option<f64>,
        zweig: Option<usize>,
    },
    /// Zeitgesteuerter Schalter/Taster/Umschalter (mit `ereignisse`).
    /// zustand: 0 = aus/los, 1 = an/gedrueckt/a (a–b verbunden), 2 = b (a–c verbunden).
    Schalter {
        a: Knoten,
        b: Knoten,
        c: Option<Knoten>,
        r_on: f64,
        zweig: Option<usize>,
        zustand: u8,
    },
    Offen,
    Verbinder,
    NichtGerechnet,
}

#[derive(Clone, Debug)]
pub struct LinearGeraet {
    pub art: LinearArt,
    pub grund: String,
}

impl LinearGeraet {
    pub fn neu(art: LinearArt, grund: impl Into<String>) -> Self {
        Self {
            art,
            grund: grund.into(),
        }
    }

    pub fn zweig_strom_dc(&self, x: &[f64]) -> Option<f64> {
        match &self.art {
            LinearArt::Widerstand { a, b, r } => Some((potential(x, *a) - potential(x, *b)) / *r),
            LinearArt::IdealerZweig { zweig, .. } => zweig.map(|z| x[z]),
            LinearArt::Spannungsquelle { zweig, .. } => Some(-x[*zweig]),
            LinearArt::Stromquelle { i, .. } => Some(*i),
            LinearArt::Kondensator {
                a,
                b,
                innen,
                esr,
                r_leck,
                ..
            } => {
                if *esr > 0.0 {
                    Some((potential(x, *a) - potential(x, *innen)) / *esr)
                } else if let Some(rl) = r_leck {
                    Some((potential(x, *a) - potential(x, *b)) / *rl)
                } else {
                    Some(0.0)
                }
            }
            LinearArt::Spule { zweig, .. } => zweig.map(|z| x[z]),
            LinearArt::Schalter {
                a,
                b,
                c,
                r_on,
                zweig,
                zustand,
            } => {
                if *zustand == 0 {
                    Some(0.0)
                } else if let Some(z) = *zweig {
                    Some(x[z])
                } else {
                    let ziel = if *zustand == 2 { c.unwrap_or(*b) } else { *b };
                    Some((potential(x, *a) - potential(x, ziel)) / *r_on)
                }
            }
            LinearArt::Offen => Some(0.0),
            LinearArt::Potentiometer { .. }
            | LinearArt::Verbinder
            | LinearArt::NichtGerechnet => None,
        }
    }

    pub fn poti_stroeme_dc(&self, x: &[f64]) -> Option<(Option<f64>, Option<f64>)> {
        let LinearArt::Potentiometer {
            a,
            s,
            e,
            as_teil,
            se_teil,
        } = &self.art
        else {
            return None;
        };
        let i_as = match as_teil {
            PotiTeil::Ohm(r) => Some((potential(x, *a) - potential(x, *s)) / *r),
            PotiTeil::Ideal(z) => z.map(|idx| x[idx]),
        };
        let i_se = match se_teil {
            PotiTeil::Ohm(r) => Some((potential(x, *s) - potential(x, *e)) / *r),
            PotiTeil::Ideal(z) => z.map(|idx| x[idx]),
        };
        Some((i_as, i_se))
    }
}

impl GeraeteStempel for LinearGeraet {
    fn modellstufe(&self) -> &'static str {
        match self.art {
            LinearArt::NichtGerechnet => "nicht_gerechnet",
            _ => "linear",
        }
    }

    fn grund_modellstufe(&self) -> String {
        self.grund.clone()
    }

    fn stempel_dc(
        &self,
        x: &[f64],
        mna: &mut MnaSystem,
        _opt: &SimOptionen,
        quelle_faktor: f64,
        quelle_wert_override: Option<f64>,
    ) {
        match &self.art {
            LinearArt::Widerstand { a, b, r } => {
                let g = 1.0 / *r;
                mna.leitwert(*a, *b, g);
                mna.zweig_strom_skala(*a, *b, g * (potential(x, *a) - potential(x, *b)));
            }
            LinearArt::IdealerZweig { a, b, zweig } => {
                if let Some(z) = *zweig {
                    mna.spannung(*a, *b, z, 0.0, 0.0);
                    mna.zweig_strom_skala(*a, *b, x[z]);
                    mna.add_skala(Some(z), potential(x, *a).abs().max(potential(x, *b).abs()));
                }
            }
            LinearArt::Potentiometer {
                a,
                s,
                e,
                as_teil,
                se_teil,
            } => {
                match as_teil {
                    PotiTeil::Ohm(r) => {
                        let g = 1.0 / *r;
                        mna.leitwert(*a, *s, g);
                        mna.zweig_strom_skala(*a, *s, g * (potential(x, *a) - potential(x, *s)));
                    }
                    PotiTeil::Ideal(Some(z)) => {
                        mna.spannung(*a, *s, *z, 0.0, 0.0);
                        mna.zweig_strom_skala(*a, *s, x[*z]);
                        mna.add_skala(Some(*z), potential(x, *a).abs().max(potential(x, *s).abs()));
                    }
                    PotiTeil::Ideal(None) => (),
                }
                match se_teil {
                    PotiTeil::Ohm(r) => {
                        let g = 1.0 / *r;
                        mna.leitwert(*s, *e, g);
                        mna.zweig_strom_skala(*s, *e, g * (potential(x, *s) - potential(x, *e)));
                    }
                    PotiTeil::Ideal(Some(z)) => {
                        mna.spannung(*s, *e, *z, 0.0, 0.0);
                        mna.zweig_strom_skala(*s, *e, x[*z]);
                        mna.add_skala(Some(*z), potential(x, *s).abs().max(potential(x, *e).abs()));
                    }
                    PotiTeil::Ideal(None) => (),
                }
            }
            LinearArt::Spannungsquelle {
                plus,
                minus,
                u,
                r_i,
                zweig,
            } => {
                let u_eff = quelle_wert_override.unwrap_or(*u) * quelle_faktor;
                mna.spannung(*plus, *minus, *zweig, u_eff, *r_i);
                mna.zweig_strom_skala(*plus, *minus, x[*zweig]);
                let v_s = potential(x, *plus)
                    .abs()
                    .max(potential(x, *minus).abs())
                    .max(u_eff.abs())
                    .max((*r_i * x[*zweig]).abs());
                mna.add_skala(Some(*zweig), v_s);
            }
            LinearArt::Stromquelle {
                plus,
                minus,
                i,
                ist_last,
            } => {
                let i_eff = quelle_wert_override.unwrap_or(*i) * quelle_faktor;
                let i_ab = if *ist_last { i_eff } else { -i_eff };
                mna.strom(*plus, *minus, i_ab);
                mna.zweig_strom_skala(*plus, *minus, i_ab);
            }
            LinearArt::Kondensator {
                a,
                b,
                innen,
                esr,
                r_leck,
                ..
            } => {
                if *esr > 0.0 {
                    let g = 1.0 / *esr;
                    mna.leitwert(*a, *innen, g);
                    mna.zweig_strom_skala(*a, *innen, g * (potential(x, *a) - potential(x, *innen)));
                }
                if let Some(rl) = *r_leck {
                    let g = 1.0 / rl;
                    mna.leitwert(*innen, *b, g);
                    mna.zweig_strom_skala(*innen, *b, g * (potential(x, *innen) - potential(x, *b)));
                }
            }
            LinearArt::Spule {
                a, b, r_dc, zweig, ..
            } => {
                if let Some(z) = *zweig {
                    mna.spannung(*a, *b, z, 0.0, *r_dc);
                    mna.zweig_strom_skala(*a, *b, x[z]);
                    let v_s = potential(x, *a)
                        .abs()
                        .max(potential(x, *b).abs())
                        .max((*r_dc * x[z]).abs());
                    mna.add_skala(Some(z), v_s);
                }
            }
            LinearArt::Schalter {
                a,
                b,
                c,
                r_on,
                zweig,
                zustand,
            } => {
                if *zustand == 0 {
                    if let Some(z) = *zweig {
                        mna.add_a(Some(z), Some(z), 1.0);
                    }
                } else {
                    let ziel = if *zustand == 2 { c.unwrap_or(*b) } else { *b };
                    if let Some(z) = *zweig {
                        mna.spannung(*a, ziel, z, 0.0, 0.0);
                        mna.zweig_strom_skala(*a, ziel, x[z]);
                        mna.add_skala(Some(z), potential(x, *a).abs().max(potential(x, ziel).abs()));
                    } else {
                        let g = 1.0 / *r_on;
                        mna.leitwert(*a, ziel, g);
                        mna.zweig_strom_skala(*a, ziel, g * (potential(x, *a) - potential(x, ziel)));
                    }
                }
            }
            LinearArt::Offen | LinearArt::Verbinder | LinearArt::NichtGerechnet => (),
        }
    }

    fn stempel_dc_nur_rhs(
        &self,
        mna: &mut MnaSystem,
        quelle_faktor: f64,
        quelle_wert_override: Option<f64>,
    ) {
        match &self.art {
            LinearArt::Spannungsquelle { u, zweig, .. } => {
                let u_eff = quelle_wert_override.unwrap_or(*u) * quelle_faktor;
                mna.rhs_spannung(*zweig, u_eff);
            }
            LinearArt::Stromquelle {
                plus,
                minus,
                i,
                ist_last,
            } => {
                let i_eff = quelle_wert_override.unwrap_or(*i) * quelle_faktor;
                let i_ab = if *ist_last { i_eff } else { -i_eff };
                mna.strom(*plus, *minus, i_ab);
            }
            _ => (),
        }
    }

    fn stempel_ac(
        &self,
        _op_x: &[f64],
        omega: f64,
        mna: &mut MnaKomplex,
        _opt: &SimOptionen,
        ac_erregung: Option<Komplex>,
    ) {
        match &self.art {
            LinearArt::Widerstand { a, b, r } => mna.admittanz(*a, *b, Komplex::reell(1.0 / *r)),
            LinearArt::IdealerZweig { a, b, zweig } => {
                if let Some(z) = *zweig {
                    mna.spannung(*a, *b, z, Komplex::NULL, Komplex::NULL);
                }
            }
            LinearArt::Potentiometer {
                a,
                s,
                e,
                as_teil,
                se_teil,
            } => {
                match as_teil {
                    PotiTeil::Ohm(r) => mna.admittanz(*a, *s, Komplex::reell(1.0 / *r)),
                    PotiTeil::Ideal(Some(z)) => {
                        mna.spannung(*a, *s, *z, Komplex::NULL, Komplex::NULL)
                    }
                    PotiTeil::Ideal(None) => (),
                }
                match se_teil {
                    PotiTeil::Ohm(r) => mna.admittanz(*s, *e, Komplex::reell(1.0 / *r)),
                    PotiTeil::Ideal(Some(z)) => {
                        mna.spannung(*s, *e, *z, Komplex::NULL, Komplex::NULL)
                    }
                    PotiTeil::Ideal(None) => (),
                }
            }
            LinearArt::Spannungsquelle {
                plus,
                minus,
                r_i,
                zweig,
                ..
            } => {
                let u = ac_erregung.unwrap_or(Komplex::NULL);
                mna.spannung(*plus, *minus, *zweig, u, Komplex::reell(*r_i));
            }
            LinearArt::Stromquelle {
                plus,
                minus,
                ist_last,
                ..
            } => {
                if let Some(i_ac) = ac_erregung {
                    let i_ab = if *ist_last { i_ac } else { -i_ac };
                    mna.strom(*plus, *minus, i_ab);
                }
            }
            LinearArt::Kondensator {
                a,
                b,
                innen,
                c,
                esr,
                r_leck,
                ..
            } => {
                if *esr > 0.0 {
                    mna.admittanz(*a, *innen, Komplex::reell(1.0 / *esr));
                }
                let g_leck = r_leck.map_or(0.0, |rl| 1.0 / rl);
                let b_c = c.map_or(0.0, |cv| omega * cv);
                if g_leck != 0.0 || b_c != 0.0 {
                    mna.admittanz(*innen, *b, Komplex::neu(g_leck, b_c));
                }
            }
            LinearArt::Spule {
                a, b, l, r_dc, zweig, ..
            } => {
                if let Some(z) = *zweig {
                    let xl = l.map_or(0.0, |lv| omega * lv);
                    mna.spannung(*a, *b, z, Komplex::NULL, Komplex::neu(*r_dc, xl));
                }
            }
            LinearArt::Schalter {
                a,
                b,
                c,
                r_on,
                zweig,
                zustand,
            } => {
                if *zustand == 0 {
                    if let Some(z) = *zweig {
                        mna.add_a(Some(z), Some(z), Komplex::EINS);
                    }
                } else {
                    let ziel = if *zustand == 2 { c.unwrap_or(*b) } else { *b };
                    if let Some(z) = *zweig {
                        mna.spannung(*a, ziel, z, Komplex::NULL, Komplex::NULL);
                    } else {
                        mna.admittanz(*a, ziel, Komplex::reell(1.0 / *r_on));
                    }
                }
            }
            LinearArt::Offen | LinearArt::Verbinder | LinearArt::NichtGerechnet => (),
        }
    }
}

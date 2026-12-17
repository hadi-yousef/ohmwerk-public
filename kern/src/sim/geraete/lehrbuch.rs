use crate::format::sauber;
use crate::json::{obj, Json};
use crate::modelle::Phase;
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaKomplex, MnaSystem, SimOptionen};

#[derive(Clone, Debug)]
pub enum LehrbuchArt {
    Diode {
        a: Knoten,
        k: Knoten,
        uf: f64,
        rd: f64,
        zener: Option<(f64, f64)>,
        zweig: usize,
    },
    Bipolar {
        b: Knoten,
        c: Knoten,
        e: Knoten,
        pol: f64,
        beta: f64,
        be: f64,
        sat: f64,
        zweig_b: usize,
        zweig_c: usize,
    },
    Mos {
        g: Knoten,
        d: Knoten,
        s: Knoten,
        pol: f64,
        schwelle: f64,
        r_on: f64,
        zweig_ideal: Option<usize>,
    },
}

#[derive(Clone, Debug)]
pub struct LehrbuchGeraet {
    pub art: LehrbuchArt,
    pub grund: String,
}

impl LehrbuchGeraet {
    pub fn neu(art: LehrbuchArt, grund: impl Into<String>) -> Self {
        Self {
            art,
            grund: grund.into(),
        }
    }

    pub fn stempel_phase(&self, phase: Phase, x: &[f64], mna: &mut MnaSystem) {
        match &self.art {
            LehrbuchArt::Diode {
                a,
                k,
                uf,
                rd,
                zener,
                zweig,
            } => match (phase, zener) {
                (Phase::Vor, _) => {
                    mna.spannung(*a, *k, *zweig, *uf, *rd);
                    mna.zweig_strom_skala(*a, *k, x[*zweig]);
                    mna.add_skala(Some(*zweig), potential(x, *a).abs().max(potential(x, *k).abs()).max(uf.abs()));
                }
                (Phase::Rueck, Some((uz, rz))) => {
                    mna.spannung(*a, *k, *zweig, -*uz, *rz);
                    mna.zweig_strom_skala(*a, *k, x[*zweig]);
                    mna.add_skala(Some(*zweig), potential(x, *a).abs().max(potential(x, *k).abs()).max(uz.abs()));
                }
                _ => {
                    mna.add_a(Some(*zweig), Some(*zweig), 1.0);
                }
            },
            LehrbuchArt::Bipolar {
                b,
                c,
                e,
                pol,
                beta,
                be,
                sat,
                zweig_b,
                zweig_c,
            } => match phase {
                Phase::Aus => {
                    mna.add_a(Some(*zweig_b), Some(*zweig_b), 1.0);
                    mna.add_a(Some(*zweig_c), Some(*zweig_c), 1.0);
                }
                Phase::Aktiv => {
                    mna.spannung(*b, *e, *zweig_b, *pol * *be, 0.0);
                    mna.zweig_strom_skala(*b, *e, x[*zweig_b]);
                    mna.add_skala(Some(*zweig_b), potential(x, *b).abs().max(potential(x, *e).abs()).max(be.abs()));
                    // Kollektor-Emitter: i_c = beta * i_b (Zweigstrom zweig_c von C nach E)
                    let sc = Some(*zweig_c);
                    let sb = Some(*zweig_b);
                    mna.add_a(*c, sc, 1.0);
                    mna.add_a(*e, sc, -1.0);
                    mna.add_a(sc, sc, 1.0);
                    mna.add_a(sc, sb, -*beta);
                    mna.zweig_strom_skala(*c, *e, x[*zweig_c]);
                    mna.add_skala(sc, x[*zweig_c].abs().max((*beta * x[*zweig_b]).abs()));
                }
                Phase::Satt => {
                    mna.spannung(*b, *e, *zweig_b, *pol * *be, 0.0);
                    mna.zweig_strom_skala(*b, *e, x[*zweig_b]);
                    mna.add_skala(Some(*zweig_b), potential(x, *b).abs().max(potential(x, *e).abs()).max(be.abs()));
                    mna.spannung(*c, *e, *zweig_c, *pol * *sat, 0.0);
                    mna.zweig_strom_skala(*c, *e, x[*zweig_c]);
                    mna.add_skala(Some(*zweig_c), potential(x, *c).abs().max(potential(x, *e).abs()).max(sat.abs()));
                }
                _ => {
                    mna.add_a(Some(*zweig_b), Some(*zweig_b), 1.0);
                    mna.add_a(Some(*zweig_c), Some(*zweig_c), 1.0);
                }
            },
            LehrbuchArt::Mos {
                d,
                s,
                r_on,
                zweig_ideal,
                ..
            } => {
                if phase == Phase::An {
                    if let Some(z) = *zweig_ideal {
                        mna.spannung(*d, *s, z, 0.0, 0.0);
                        mna.zweig_strom_skala(*d, *s, x[z]);
                        mna.add_skala(Some(z), potential(x, *d).abs().max(potential(x, *s).abs()));
                    } else {
                        let g = 1.0 / *r_on;
                        mna.leitwert(*d, *s, g);
                        mna.zweig_strom_skala(*d, *s, g * (potential(x, *d) - potential(x, *s)));
                    }
                } else if let Some(z) = *zweig_ideal {
                    mna.add_a(Some(z), Some(z), 1.0);
                }
            }
        }
    }

    pub fn stempel_ac_phase(&self, phase: Phase, mna: &mut MnaKomplex) {
        match &self.art {
            LehrbuchArt::Diode {
                a,
                k,
                rd,
                zener,
                zweig,
                ..
            } => match (phase, zener) {
                (Phase::Vor, _) => mna.spannung(*a, *k, *zweig, Komplex::NULL, Komplex::reell(*rd)),
                (Phase::Rueck, Some((_, rz))) => {
                    mna.spannung(*a, *k, *zweig, Komplex::NULL, Komplex::reell(*rz))
                }
                _ => {
                    mna.add_a(Some(*zweig), Some(*zweig), Komplex::EINS);
                }
            },
            LehrbuchArt::Bipolar {
                b,
                c,
                e,
                beta,
                zweig_b,
                zweig_c,
                ..
            } => match phase {
                Phase::Aus => {
                    mna.add_a(Some(*zweig_b), Some(*zweig_b), Komplex::EINS);
                    mna.add_a(Some(*zweig_c), Some(*zweig_c), Komplex::EINS);
                }
                Phase::Aktiv => {
                    mna.spannung(*b, *e, *zweig_b, Komplex::NULL, Komplex::NULL);
                    let sc = Some(*zweig_c);
                    let sb = Some(*zweig_b);
                    mna.add_a(*c, sc, Komplex::EINS);
                    mna.add_a(*e, sc, -Komplex::EINS);
                    mna.add_a(sc, sc, Komplex::EINS);
                    mna.add_a(sc, sb, Komplex::reell(-*beta));
                }
                Phase::Satt => {
                    mna.spannung(*b, *e, *zweig_b, Komplex::NULL, Komplex::NULL);
                    mna.spannung(*c, *e, *zweig_c, Komplex::NULL, Komplex::NULL);
                }
                _ => {
                    mna.add_a(Some(*zweig_b), Some(*zweig_b), Komplex::EINS);
                    mna.add_a(Some(*zweig_c), Some(*zweig_c), Komplex::EINS);
                }
            },
            LehrbuchArt::Mos {
                d,
                s,
                r_on,
                zweig_ideal,
                ..
            } => {
                if phase == Phase::An {
                    if let Some(z) = *zweig_ideal {
                        mna.spannung(*d, *s, z, Komplex::NULL, Komplex::NULL);
                    } else {
                        mna.admittanz(*d, *s, Komplex::reell(1.0 / *r_on));
                    }
                } else if let Some(z) = *zweig_ideal {
                    mna.add_a(Some(z), Some(z), Komplex::EINS);
                }
            }
        }
    }

    /// Prüft, ob die aktuelle Phase konsistent ist, und liefert sonst die nächste Phase.
    pub fn naechste_phase(&self, phase: Phase, x: &[f64], gate_gueltig: bool) -> Phase {
        match &self.art {
            LehrbuchArt::Diode {
                a,
                k,
                uf,
                zener,
                zweig,
                ..
            } => {
                let u = potential(x, *a) - potential(x, *k);
                let i = sauber(x[*zweig]);
                match phase {
                    Phase::Vor if i < 0.0 => Phase::Aus,
                    Phase::Rueck if i > 0.0 => Phase::Aus,
                    Phase::Aus if u >= *uf => Phase::Vor,
                    Phase::Aus if zener.is_some_and(|(uz, _)| u <= -uz) => Phase::Rueck,
                    _ => phase,
                }
            }
            LehrbuchArt::Bipolar {
                b,
                c,
                e,
                pol,
                beta,
                be,
                sat,
                zweig_b,
                zweig_c,
            } => {
                let ube = potential(x, *b) - potential(x, *e);
                let uce = potential(x, *c) - potential(x, *e);
                let ib = *pol * sauber(x[*zweig_b]);
                let ic = *pol * sauber(x[*zweig_c]);
                match phase {
                    Phase::Aus if *pol * ube >= *be => Phase::Aktiv,
                    Phase::Aktiv | Phase::Satt if ib < 0.0 => Phase::Aus,
                    Phase::Aktiv if *pol * uce < *sat => Phase::Satt,
                    Phase::Satt if ic < 0.0 || ic > *beta * ib => Phase::Aktiv,
                    _ => phase,
                }
            }
            LehrbuchArt::Mos {
                g,
                s,
                pol,
                schwelle,
                ..
            } => {
                if !gate_gueltig {
                    return Phase::Aus;
                }
                let ugs = potential(x, *g) - potential(x, *s);
                if *pol * (ugs - *schwelle) >= 0.0 {
                    Phase::An
                } else {
                    Phase::Aus
                }
            }
        }
    }

    /// Für den Zeitbereich (M3): gibt (verletzt, neue_phase) zurück.
    pub fn ereignis_pruefen(&self, phase: Phase, x: &[f64]) -> Option<Phase> {
        let neu = self.naechste_phase(phase, x, true);
        (neu != phase).then_some(neu)
    }

    pub fn strom_diode(&self, x: &[f64]) -> Option<f64> {
        if let LehrbuchArt::Diode { zweig, .. } = &self.art {
            Some(x[*zweig])
        } else {
            None
        }
    }

    pub fn stroeme_bipolar(&self, x: &[f64]) -> Option<(f64, f64)> {
        if let LehrbuchArt::Bipolar {
            zweig_b, zweig_c, ..
        } = &self.art
        {
            Some((x[*zweig_b], x[*zweig_c]))
        } else {
            None
        }
    }

    pub fn strom_mos(&self, phase: Phase, x: &[f64]) -> Option<f64> {
        if let LehrbuchArt::Mos {
            d,
            s,
            r_on,
            zweig_ideal,
            ..
        } = &self.art
        {
            if phase != Phase::An {
                Some(0.0)
            } else if let Some(z) = *zweig_ideal {
                Some(x[z])
            } else {
                Some((potential(x, *d) - potential(x, *s)) / *r_on)
            }
        } else {
            None
        }
    }

    pub fn zustand_text(&self, phase: Phase, x: &[f64], pin_k_verbunden: bool) -> &'static str {
        match &self.art {
            LehrbuchArt::Diode { zweig, .. } => match phase {
                Phase::Vor => {
                    if !pin_k_verbunden && x[*zweig].abs() < 1e-9 {
                        "offen"
                    } else {
                        "leitet"
                    }
                }
                Phase::Rueck => "durchbruch",
                _ => "sperrt",
            },
            LehrbuchArt::Bipolar { .. } => match phase {
                Phase::Aktiv => "aktiv",
                Phase::Satt => "gesaettigt",
                _ => "aus",
            },
            LehrbuchArt::Mos { .. } => {
                if phase == Phase::An {
                    "an"
                } else {
                    "aus"
                }
            }
        }
    }

    pub fn kleinsignal_json(&self, phase: Phase) -> Json {
        match &self.art {
            LehrbuchArt::Diode { rd, zener, .. } => match (phase, zener) {
                (Phase::Vor, _) => obj!("r_d" => *rd, "zustand" => "leitet"),
                (Phase::Rueck, Some((_, rz))) => obj!("r_d" => *rz, "zustand" => "durchbruch"),
                _ => obj!("r_d" => Option::<f64>::None, "zustand" => "sperrt"),
            },
            LehrbuchArt::Bipolar { beta, .. } => match phase {
                Phase::Aktiv => obj!("beta" => *beta, "zustand" => "aktiv"),
                Phase::Satt => obj!("zustand" => "gesaettigt"),
                _ => obj!("zustand" => "aus"),
            },
            LehrbuchArt::Mos { r_on, .. } => match phase {
                Phase::An => obj!("R_on" => *r_on, "zustand" => "an"),
                _ => obj!("zustand" => "aus"),
            },
        }
    }
}

impl GeraeteStempel for LehrbuchGeraet {
    fn modellstufe(&self) -> &'static str {
        "lehrbuch"
    }

    fn grund_modellstufe(&self) -> String {
        self.grund.clone()
    }

    fn stempel_dc(
        &self,
        x: &[f64],
        mna: &mut MnaSystem,
        _opt: &SimOptionen,
        _quelle_faktor: f64,
        _quelle_wert_override: Option<f64>,
    ) {
        self.stempel_phase(Phase::Aus, x, mna);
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
        _op_x: &[f64],
        _omega: f64,
        mna: &mut MnaKomplex,
        _opt: &SimOptionen,
        _ac_erregung: Option<Komplex>,
    ) {
        self.stempel_ac_phase(Phase::Aus, mna);
    }
}

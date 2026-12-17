pub mod bjt;
pub mod diode;
pub mod kippstufe;
pub mod lehrbuch;
pub mod linear;
pub mod logik;
pub mod mos;
pub mod optokoppler;
pub mod opv;
pub mod zaehler;

use crate::json::Json;
use crate::modelle::Phase;
use crate::sim::geraete::bjt::BjtSpice;
use crate::sim::geraete::diode::DiodeSpice;
use crate::sim::geraete::kippstufe::KippstufeGeraet;
use crate::sim::geraete::lehrbuch::LehrbuchGeraet;
use crate::sim::geraete::linear::LinearGeraet;
use crate::sim::geraete::logik::LogikGeraet;
use crate::sim::geraete::mos::MosSpice;
use crate::sim::geraete::optokoppler::OptokopplerGeraet;
use crate::sim::geraete::opv::{KomparatorGeraet, OpvGeraet};
use crate::sim::geraete::zaehler::ZaehlerGeraet;
use crate::sim::lu::Komplex;
use crate::sim::mna::{GeraeteStempel, MnaKomplex, MnaSystem, SimOptionen};

#[derive(Clone, Debug)]
pub enum Geraet {
    Linear(LinearGeraet),
    Diode(DiodeSpice),
    Bjt(BjtSpice),
    Mos(MosSpice),
    Opv(OpvGeraet),
    Komparator(KomparatorGeraet),
    Optokoppler(OptokopplerGeraet),
    Logik(LogikGeraet),
    Kippstufe(KippstufeGeraet),
    Zaehler(ZaehlerGeraet),
    Lehrbuch(LehrbuchGeraet),
}

impl Geraet {
    pub fn ist_lehrbuch(&self) -> bool {
        matches!(self, Self::Lehrbuch(_))
    }

    pub fn ist_digital_diskret(&self) -> bool {
        matches!(self, Self::Kippstufe(_) | Self::Zaehler(_))
    }

    pub fn kleinsignal(&self, x: &[f64], phase: Phase, opt: &SimOptionen) -> Option<Json> {
        match self {
            Self::Diode(d) => Some(d.kleinsignal_json(x, opt)),
            Self::Bjt(b) => Some(b.kleinsignal_json(x, opt)),
            Self::Mos(m) => Some(m.kleinsignal_json(x, opt)),
            Self::Opv(o) => Some(o.kleinsignal_json(x, opt)),
            Self::Komparator(k) => Some(k.kleinsignal_json(x, opt)),
            Self::Optokoppler(ok) => Some(ok.kleinsignal_json(x, opt)),
            Self::Logik(l) => Some(l.kleinsignal_json(x)),
            Self::Kippstufe(k) => Some(k.kleinsignal_json()),
            Self::Zaehler(z) => Some(z.kleinsignal_json()),
            Self::Lehrbuch(l) => Some(l.kleinsignal_json(phase)),
            Self::Linear(_) => None,
        }
    }
}

impl GeraeteStempel for Geraet {
    fn modellstufe(&self) -> &'static str {
        match self {
            Self::Linear(g) => g.modellstufe(),
            Self::Diode(g) => g.modellstufe(),
            Self::Bjt(g) => g.modellstufe(),
            Self::Mos(g) => g.modellstufe(),
            Self::Opv(g) => g.modellstufe(),
            Self::Komparator(g) => g.modellstufe(),
            Self::Optokoppler(g) => g.modellstufe(),
            Self::Logik(g) => g.modellstufe(),
            Self::Kippstufe(g) => g.modellstufe(),
            Self::Zaehler(g) => g.modellstufe(),
            Self::Lehrbuch(g) => g.modellstufe(),
        }
    }

    fn grund_modellstufe(&self) -> String {
        match self {
            Self::Linear(g) => g.grund_modellstufe(),
            Self::Diode(g) => g.grund_modellstufe(),
            Self::Bjt(g) => g.grund_modellstufe(),
            Self::Mos(g) => g.grund_modellstufe(),
            Self::Opv(g) => g.grund_modellstufe(),
            Self::Komparator(g) => g.grund_modellstufe(),
            Self::Optokoppler(g) => g.grund_modellstufe(),
            Self::Logik(g) => g.grund_modellstufe(),
            Self::Kippstufe(g) => g.grund_modellstufe(),
            Self::Zaehler(g) => g.grund_modellstufe(),
            Self::Lehrbuch(g) => g.grund_modellstufe(),
        }
    }

    fn ist_nichtlinear(&self) -> bool {
        match self {
            Self::Linear(g) => g.ist_nichtlinear(),
            Self::Diode(g) => g.ist_nichtlinear(),
            Self::Bjt(g) => g.ist_nichtlinear(),
            Self::Mos(g) => g.ist_nichtlinear(),
            Self::Opv(g) => g.ist_nichtlinear(),
            Self::Komparator(g) => g.ist_nichtlinear(),
            Self::Optokoppler(g) => g.ist_nichtlinear(),
            Self::Logik(g) => g.ist_nichtlinear(),
            Self::Kippstufe(g) => g.ist_nichtlinear(),
            Self::Zaehler(g) => g.ist_nichtlinear(),
            Self::Lehrbuch(g) => g.ist_nichtlinear(),
        }
    }

    fn stempel_dc(
        &self,
        x: &[f64],
        mna: &mut MnaSystem,
        opt: &SimOptionen,
        quelle_faktor: f64,
        quelle_wert_override: Option<f64>,
    ) {
        match self {
            Self::Linear(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Diode(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Bjt(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Mos(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Opv(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Komparator(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Optokoppler(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Logik(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Kippstufe(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Zaehler(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
            Self::Lehrbuch(g) => g.stempel_dc(x, mna, opt, quelle_faktor, quelle_wert_override),
        }
    }

    fn stempel_dc_nur_rhs(
        &self,
        mna: &mut MnaSystem,
        quelle_faktor: f64,
        quelle_wert_override: Option<f64>,
    ) {
        match self {
            Self::Linear(g) => g.stempel_dc_nur_rhs(mna, quelle_faktor, quelle_wert_override),
            _ => (),
        }
    }

    fn stempel_ac(
        &self,
        op_x: &[f64],
        omega: f64,
        mna: &mut MnaKomplex,
        opt: &SimOptionen,
        ac_erregung: Option<Komplex>,
    ) {
        match self {
            Self::Linear(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Diode(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Bjt(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Mos(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Opv(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Komparator(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Optokoppler(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Logik(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Kippstufe(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Zaehler(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
            Self::Lehrbuch(g) => g.stempel_ac(op_x, omega, mna, opt, ac_erregung),
        }
    }
}

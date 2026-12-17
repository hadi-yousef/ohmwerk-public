#[allow(dead_code)]
pub mod ac;
#[allow(dead_code)]
pub mod ersatz;
#[allow(dead_code)]
pub mod geraete;
#[allow(dead_code)]
pub mod lu;
#[allow(dead_code)]
pub mod mna;
#[allow(dead_code)]
pub mod newton;
#[allow(dead_code)]
pub mod quellen;
#[allow(dead_code)]
pub mod zeit;

use crate::aufbau::{self, Bericht, SimMeta, Teil};
use crate::format::{anzeigen, einheit, si};
use crate::json::{obj, Json};
use crate::modelle::{self, Modell, Phase, Stempel};
use crate::netz::{self, Gruppen, Kreise, Plan};
use crate::sim::geraete::bjt::BjtSpice;
use crate::sim::geraete::diode::DiodeSpice;
use crate::sim::geraete::kippstufe::KippstufeGeraet;
use crate::sim::geraete::lehrbuch::{LehrbuchArt, LehrbuchGeraet};
use crate::sim::geraete::linear::{LinearArt, LinearGeraet, PotiTeil};
use crate::sim::geraete::logik::{
    AusgangsStufe, LogikFunktion, LogikGeraet, LogikSchwelle, LOGIK_STEILHEIT_STANDARD,
};
use crate::sim::geraete::mos::MosSpice;
use crate::sim::geraete::optokoppler::OptokopplerGeraet;
use crate::sim::geraete::opv::{opv_strom_aufteilung, KomparatorGeraet, OpvGeraet};
use crate::sim::geraete::zaehler::ZaehlerGeraet;
use crate::sim::geraete::Geraet;
use crate::sim::lu::LuReell;
use crate::sim::mna::{potential, GeraeteStempel, Knoten, MnaSystem, SimOptionen, MAX_UNBEKANNTE};
use crate::sim::ac::{AcConfig, AcVerlauf};
use crate::sim::zeit::{StartModus, TranConfig, Verfahren};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::time::Instant;

pub const KERN_SIM_VERSION: &str = "0.3.0";

#[derive(Clone, Debug)]
pub enum Analyse {
    Op,
    Dc {
        quelle: String,
        von: f64,
        bis: f64,
        schritt: f64,
    },
    Tran(TranConfig),
    Ac(AcConfig),
}

impl Analyse {
    pub fn lesen(j: &Json) -> Result<Self, String> {
        if !matches!(j, Json::Objekt(_)) {
            return Err("analyse muss ein Objekt sein.".into());
        }
        match j.get("art").text() {
            "op" => Ok(Self::Op),
            "dc" => {
                let quelle = j.get("quelle").text();
                if quelle.is_empty() {
                    return Err("analyse.quelle fehlt für DC-Durchlauf.".into());
                }
                let von = j
                    .get("von")
                    .zahl()
                    .ok_or("analyse.von fehlt oder ist keine Zahl.")?;
                let bis = j
                    .get("bis")
                    .zahl()
                    .ok_or("analyse.bis fehlt oder ist keine Zahl.")?;
                let schritt = j
                    .get("schritt")
                    .zahl()
                    .ok_or("analyse.schritt fehlt oder ist keine Zahl.")?;
                if schritt == 0.0 || !schritt.is_finite() {
                    return Err("analyse.schritt muss ungleich 0 sein.".into());
                }
                if (bis - von) * schritt < 0.0 {
                    return Err(
                        "Vorzeichen von analyse.schritt passt nicht zu von → bis.".into()
                    );
                }
                Ok(Self::Dc {
                    quelle: quelle.into(),
                    von,
                    bis,
                    schritt,
                })
            }
            "tran" => {
                let t_stop = j
                    .get("t_stop")
                    .zahl()
                    .filter(|v| v.is_finite() && *v > 0.0)
                    .ok_or("analyse.t_stop fehlt oder ist nicht > 0.")?;
                let t_schritt = j
                    .get("t_schritt")
                    .zahl()
                    .filter(|v| v.is_finite() && *v > 0.0)
                    .ok_or("analyse.t_schritt fehlt oder ist nicht > 0.")?;
                let t_max = match j.get("t_max") {
                    Json::Null => t_schritt.min(t_stop / 50.0),
                    Json::Zahl(v) if v.is_finite() && *v > 0.0 => *v,
                    _ => return Err("analyse.t_max muss > 0 sein.".into()),
                };
                let verfahren = match j.get("verfahren").text() {
                    "" | "trapez" => Verfahren::Trapez,
                    "gear2" => Verfahren::Gear2,
                    "euler" => Verfahren::Euler,
                    v => return Err(format!("Unbekanntes Zeitintegrationsverfahren „{v}“.")),
                };
                let start = match j.get("start").text() {
                    "" | "arbeitspunkt" => StartModus::Arbeitspunkt,
                    "anfangswerte" => StartModus::Anfangswerte,
                    s => return Err(format!("Unbekannter Startmodus „{s}“.")),
                };
                let mut anfangswerte = HashMap::new();
                if j.hat("anfangswerte") && !matches!(j.get("anfangswerte"), Json::Null) {
                    if !matches!(j.get("anfangswerte"), Json::Objekt(_)) {
                        return Err("analyse.anfangswerte muss ein Objekt sein.".into());
                    }
                    for (k, v) in j.get("anfangswerte").felder() {
                        let w = v
                            .zahl()
                            .filter(|x| x.is_finite())
                            .ok_or_else(|| format!("anfangswerte.{k} muss eine Zahl sein."))?;
                        anfangswerte.insert(k.clone(), w);
                    }
                }
                Ok(Self::Tran(TranConfig {
                    t_stop,
                    t_schritt,
                    t_max,
                    verfahren,
                    start,
                    anfangswerte,
                }))
            }
            "ac" => {
                let quelle = j.get("quelle").text();
                if quelle.is_empty() {
                    return Err("analyse.quelle fehlt für AC-Analyse.".into());
                }
                let f_start = j
                    .get("f_start")
                    .zahl()
                    .filter(|v| v.is_finite())
                    .ok_or("analyse.f_start fehlt oder ist keine Zahl.")?;
                let f_stop = j
                    .get("f_stop")
                    .zahl()
                    .filter(|v| v.is_finite())
                    .ok_or("analyse.f_stop fehlt oder ist keine Zahl.")?;
                if f_stop < f_start {
                    return Err("analyse.f_stop muss >= f_start sein.".into());
                }
                let ganz = |k: &str, vorgabe: usize| -> Result<usize, String> {
                    match j.get(k) {
                        Json::Null => Ok(vorgabe),
                        Json::Zahl(v) if v.is_finite() && v.fract() == 0.0 && *v >= 1.0 && *v <= 1e7 => {
                            Ok(*v as usize)
                        }
                        _ => Err(format!("analyse.{k} muss eine positive ganze Zahl sein.")),
                    }
                };
                let verlauf = match j.get("verlauf").text() {
                    "" | "dekadisch" => {
                        if f_start <= 0.0 {
                            return Err(
                                "analyse.f_start muss bei dekadischem Verlauf > 0 sein.".into(),
                            );
                        }
                        AcVerlauf::Dekadisch(ganz("punkte_je_dekade", 20)?)
                    }
                    "linear" => {
                        if f_start < 0.0 {
                            return Err("analyse.f_start darf nicht negativ sein.".into());
                        }
                        AcVerlauf::Linear(ganz("punkte", 100)?)
                    }
                    v => return Err(format!("Unbekannter AC-Frequenzverlauf „{v}“.")),
                };
                Ok(Self::Ac(AcConfig {
                    quelle: quelle.into(),
                    f_start,
                    f_stop,
                    verlauf,
                }))
            }
            "" => Err("analyse.art fehlt.".into()),
            art => Err(format!("Unbekannte Analyseart „{art}“.")),
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct Konvergenz {
    pub newton_schritte: usize,
    pub gmin_stepping: bool,
    pub source_stepping: bool,
}

impl Konvergenz {
    pub fn json(&self) -> Json {
        obj!(
            "newton_schritte" => self.newton_schritte,
            "gmin_stepping" => self.gmin_stepping,
            "source_stepping" => self.source_stepping
        )
    }
}

/// Normalisiert nur -0.0 auf 0.0, ohne kleine Werte zu runden oder abzuschneiden.
#[inline]
pub fn ohne_minus_null(x: f64) -> f64 {
    if x == 0.0 {
        0.0
    } else {
        x
    }
}

pub struct GebautesNetz {
    pub geraete: Vec<Geraet>,
    pub knoten: Vec<Knoten>,
    pub gmin_knoten: Vec<Knoten>,
    pub potentiale: usize,
    pub unbekannte: usize,
    pub kreise: Kreise,
    pub bestimmt: Vec<bool>,
    pub gate_gueltig: Vec<bool>,
    pub pin_verbunden: Vec<Vec<bool>>,
}

fn baue_netz(
    plan: &Plan,
    teile: &[Teil],
    metas: &[SimMeta],
    pin_verbunden: Vec<Vec<bool>>,
    dynamisch: bool,
) -> Result<GebautesNetz, &'static str> {
    let z_probe: Vec<_> = teile
        .iter()
        .zip(metas)
        .enumerate()
        .map(|(i, (t, meta))| {
            let mut zw = modelle::zweige(t, Phase::Aus);
            if dynamisch {
                for e in &mut zw {
                    if matches!(t.art, Modell::Kondensator(Some(_))) || !meta.ereignisse.is_empty() {
                        if matches!(e.typ, Stempel::Offen) {
                            e.typ = Stempel::Ohm(1.0);
                        }
                    }
                }
            }
            // OPV und Komparator koppeln Eingänge, Ausgang und Versorgung elektrisch im selben Kreis
            if (meta.ist_opv || meta.ist_komparator) && t.k.len() >= 5 {
                let pv = pin_verbunden.get(i);
                let verb = |idx: usize| pv.and_then(|v| v.get(idx)).copied().unwrap_or(false);
                let br = |a: usize, b: usize| modelle::Zweig {
                    a,
                    b,
                    typ: Stempel::Ohm(1.0),
                    i: None,
                    u: 0.0,
                };
                zw.push(br(t.k[0], t.k[2]));
                zw.push(br(t.k[1], t.k[2]));
                if verb(3) {
                    zw.push(br(t.k[3], t.k[2]));
                }
                if verb(4) {
                    zw.push(br(t.k[4], t.k[2]));
                }
            }
            // Optokoppler koppelt Primär- (A-K) und Sekundärseite (C-E) jeweils für sich,
            // bewahrt aber strikt die galvanische Trennung zwischen beiden Kreisen.
            if meta.ist_optokoppler && t.k.len() >= 4 {
                let br = |a: usize, b: usize| modelle::Zweig {
                    a,
                    b,
                    typ: Stempel::Ohm(1.0),
                    i: None,
                    u: 0.0,
                };
                zw.push(br(t.k[0], t.k[1]));
                zw.push(br(t.k[2], t.k[3]));
            }
            if meta.ist_logik && t.k.len() >= 4 {
                let br = |a: usize, b: usize| modelle::Zweig {
                    a,
                    b,
                    typ: Stempel::Ohm(1.0),
                    i: None,
                    u: 0.0,
                };
                for idx_k in 1..t.k.len() {
                    zw.push(br(t.k[0], t.k[idx_k]));
                }
            }
            if meta.ist_kippstufe && t.k.len() >= 10 {
                let pv = pin_verbunden.get(i);
                let verb = |idx: usize| pv.and_then(|v| v.get(idx)).copied().unwrap_or(false);
                let br = |a: usize, b: usize| modelle::Zweig {
                    a,
                    b,
                    typ: Stempel::Ohm(1.0),
                    i: None,
                    u: 0.0,
                };
                // Q (0), Qn (1) und VDD (8) immer an VSS (9) koppeln; optionale Pins nur wenn verbunden
                zw.push(br(t.k[0], t.k[9]));
                zw.push(br(t.k[1], t.k[9]));
                zw.push(br(t.k[8], t.k[9]));
                for idx_k in 2..8 {
                    if verb(idx_k) {
                        zw.push(br(t.k[idx_k], t.k[9]));
                    }
                }
            }
            if meta.ist_zaehler && t.k.len() >= 16 {
                let pv = pin_verbunden.get(i);
                let verb = |idx: usize| pv.and_then(|v| v.get(idx)).copied().unwrap_or(false);
                let br = |a: usize, b: usize| modelle::Zweig {
                    a,
                    b,
                    typ: Stempel::Ohm(1.0),
                    i: None,
                    u: 0.0,
                };
                // Ausgänge Q1n..Q5n (0..5) und VDD (14) immer an VSS (15) koppeln; Eingänge (5..14) wenn verbunden
                for idx_k in 0..5 {
                    zw.push(br(t.k[idx_k], t.k[15]));
                }
                zw.push(br(t.k[14], t.k[15]));
                for idx_k in 5..14 {
                    if verb(idx_k) {
                        zw.push(br(t.k[idx_k], t.k[15]));
                    }
                }
            }
            zw
        })
        .collect();
    let kreise = Kreise::neu(plan, teile, &z_probe, true);

    let mut ist_bezug = vec![false; plan.nr.len()];
    for &n in &kreise.bezug {
        ist_bezug[plan.netze[n].k] = true;
    }

    let mut potentiale = 0usize;
    let knoten: Vec<Knoten> = ist_bezug
        .iter()
        .map(|&ist_b| {
            if ist_b {
                None
            } else {
                let idx = potentiale;
                potentiale += 1;
                Some(idx)
            }
        })
        .collect();

    let mut neuer_knoten = || -> Knoten {
        let idx = potentiale;
        potentiale += 1;
        Some(idx)
    };

    // Innere Knoten der Bauteile (ESR, RS, RB, RC, RE, RD) vor den Zweigströmen vergeben
    let mut innen_knoten: Vec<[Knoten; 3]> = vec![[None, None, None]; teile.len()];
    for (i, (t, meta)) in teile.iter().zip(metas).enumerate() {
        if matches!(t.art, Modell::Fehlt) {
            continue;
        }
        match t.modell.as_str() {
            "kondensator" | "elko" => {
                let esr = t.wert("ESR").unwrap_or(0.0);
                innen_knoten[i][0] = if esr > 0.0 {
                    neuer_knoten()
                } else {
                    knoten[t.k[0]]
                };
            }
            "diode" | "led" | "zenerdiode" if meta.ist_spice => {
                let rs = t.wert("RS").unwrap_or(0.0);
                innen_knoten[i][0] = if rs > 0.0 {
                    neuer_knoten()
                } else {
                    knoten[t.k[0]]
                };
            }
            "npn" | "pnp" if meta.ist_spice => {
                let rb = t.wert("RB").unwrap_or(0.0);
                let rc = t.wert("RC").unwrap_or(0.0);
                let re = t.wert("RE").unwrap_or(0.0);
                innen_knoten[i][0] = if rb > 0.0 { neuer_knoten() } else { knoten[t.k[0]] };
                innen_knoten[i][1] = if rc > 0.0 { neuer_knoten() } else { knoten[t.k[1]] };
                innen_knoten[i][2] = if re > 0.0 { neuer_knoten() } else { knoten[t.k[2]] };
            }
            "nmos" | "pmos" if meta.ist_spice => {
                let rd = t.wert("RD").unwrap_or(0.0);
                let rs = t.wert("RS").unwrap_or(0.0);
                innen_knoten[i][0] = if rd > 0.0 { neuer_knoten() } else { knoten[t.k[1]] };
                innen_knoten[i][1] = if rs > 0.0 { neuer_knoten() } else { knoten[t.k[2]] };
            }
            "opv" if meta.ist_opv => {
                // Innerer Polknoten v_p für GBW / SR / Ausgangshub-Klemmung
                innen_knoten[i][0] = neuer_knoten();
            }
            "optokoppler" if meta.ist_optokoppler => {
                let rs = t.wert("RS").unwrap_or(0.0);
                innen_knoten[i][0] = if rs > 0.0 {
                    neuer_knoten()
                } else {
                    knoten[t.k[0]]
                };
            }
            "logik" if meta.ist_logik => {
                let hat_dyn = dynamisch
                    && (t.wert("t_pLH").unwrap_or(0.0) > 0.0
                        || t.wert("t_pHL").unwrap_or(0.0) > 0.0
                        || t.wert("t_pd").unwrap_or(0.0) > 0.0
                        || t.wert("t_r").unwrap_or(0.0) > 0.0
                        || t.wert("t_f").unwrap_or(0.0) > 0.0);
                if hat_dyn {
                    innen_knoten[i][0] = neuer_knoten();
                }
            }
            _ => (),
        }
    }

    let mut unbekannte = potentiale;
    let mut neuer_zweig = || -> usize {
        let z = unbekannte;
        unbekannte += 1;
        z
    };

    let mut geraete = Vec::with_capacity(teile.len());
    for (i, (t, meta)) in teile.iter().zip(metas).enumerate() {
        let g = if matches!(t.art, Modell::Fehlt) {
            Geraet::Linear(LinearGeraet::neu(
                LinearArt::NichtGerechnet,
                if meta.grund_modellstufe.is_empty() {
                    "Pflichtwert fehlt oder Anschluss ungültig".into()
                } else {
                    meta.grund_modellstufe.clone()
                },
            ))
        } else if meta.ist_spice && matches!(t.modell.as_str(), "diode" | "led" | "zenerdiode") {
            let bv = match (t.wert("BV"), t.wert("IBV")) {
                (Some(b_v), Some(i_bv)) => Some((b_v, i_bv)),
                _ => None,
            };
            Geraet::Diode(DiodeSpice {
                a: knoten[t.k[0]],
                a_int: innen_knoten[i][0],
                k: knoten[t.k[1]],
                is: t.wert("IS").unwrap(),
                n: t.wert("N").unwrap(),
                rs: t.wert("RS").unwrap_or(0.0),
                cjo: t.wert("CJO").unwrap_or(0.0),
                vj: t.wert("VJ").unwrap_or(0.0),
                m: t.wert("M").unwrap_or(0.5),
                fc: t.wert("FC").unwrap_or(0.5),
                tt: t.wert("TT").unwrap_or(0.0),
                bv,
                grund: meta.grund_modellstufe.clone(),
            })
        } else if meta.ist_spice && matches!(t.modell.as_str(), "npn" | "pnp") {
            let pol = if t.modell == "npn" { 1.0 } else { -1.0 };
            Geraet::Bjt(BjtSpice {
                b: knoten[t.k[0]],
                c: knoten[t.k[1]],
                e: knoten[t.k[2]],
                b_int: innen_knoten[i][0],
                c_int: innen_knoten[i][1],
                e_int: innen_knoten[i][2],
                pol,
                is: t.wert("IS").unwrap(),
                bf: t.wert("BF").unwrap(),
                inv_br: t.wert("BR").map_or(0.0, |v| 1.0 / v),
                nf: t.wert("NF").unwrap_or(1.0),
                nr: t.wert("NR").unwrap_or(1.0),
                inv_vaf: t.wert("VAF").map_or(0.0, |v| 1.0 / v),
                inv_var: t.wert("VAR").map_or(0.0, |v| 1.0 / v),
                inv_ikf: t.wert("IKF").map_or(0.0, |v| 1.0 / v),
                inv_ikr: t.wert("IKR").map_or(0.0, |v| 1.0 / v),
                ise: t.wert("ISE").unwrap_or(0.0),
                ne: t.wert("NE").unwrap_or(1.5),
                isc: t.wert("ISC").unwrap_or(0.0),
                nc: t.wert("NC").unwrap_or(2.0),
                rb: t.wert("RB").unwrap_or(0.0),
                rc: t.wert("RC").unwrap_or(0.0),
                re: t.wert("RE").unwrap_or(0.0),
                cje: t.wert("CJE").unwrap_or(0.0),
                vje: t.wert("VJE").unwrap_or(0.0),
                mje: t.wert("MJE").unwrap_or(0.33),
                cjc: t.wert("CJC").unwrap_or(0.0),
                vjc: t.wert("VJC").unwrap_or(0.0),
                mjc: t.wert("MJC").unwrap_or(0.33),
                tf: t.wert("TF").unwrap_or(0.0),
                tr: t.wert("TR").unwrap_or(0.0),
                grund: meta.grund_modellstufe.clone(),
            })
        } else if meta.ist_spice && matches!(t.modell.as_str(), "nmos" | "pmos") {
            let pol = if t.modell == "nmos" { 1.0 } else { -1.0 };
            Geraet::Mos(MosSpice {
                g: knoten[t.k[0]],
                d: knoten[t.k[1]],
                s: knoten[t.k[2]],
                d_int: innen_knoten[i][0],
                s_int: innen_knoten[i][1],
                pol,
                vto: t.wert("VTO").unwrap(),
                kp: t.wert("KP").unwrap(),
                lambda: t.wert("LAMBDA").unwrap_or(0.0),
                rd: t.wert("RD").unwrap_or(0.0),
                rs: t.wert("RS").unwrap_or(0.0),
                cgso: t.wert("CGSO").unwrap_or(0.0),
                cgdo: t.wert("CGDO").unwrap_or(0.0),
                cbd: t.wert("CBD").unwrap_or(0.0),
                cbs: t.wert("CBS").unwrap_or(0.0),
                grund: meta.grund_modellstufe.clone(),
            })
        } else if meta.ist_opv && t.k.len() >= 5 {
            let pv = pin_verbunden.get(i);
            let vers_verb = pv.and_then(|v| v.get(3)).copied().unwrap_or(false)
                && pv.and_then(|v| v.get(4)).copied().unwrap_or(false);
            let zweig_aus = neuer_zweig();
            Geraet::Opv(OpvGeraet::neu(
                knoten[t.k[0]],
                knoten[t.k[1]],
                knoten[t.k[2]],
                knoten[t.k[3]],
                knoten[t.k[4]],
                vers_verb,
                innen_knoten[i][0],
                zweig_aus,
                t.wert("A_OL").unwrap(),
                t.wert("GBW").unwrap(),
                t.wert("R_ein"),
                t.wert("R_aus").unwrap_or(0.0),
                t.wert("SR"),
                t.wert("U_aus_min").unwrap_or(0.0),
                t.wert("U_aus_max").unwrap_or(0.0),
                t.wert("I_ruhe").unwrap_or(0.0),
                meta.grund_modellstufe.clone(),
            ))
        } else if meta.ist_komparator && t.k.len() >= 5 {
            let pv = pin_verbunden.get(i);
            let vers_verb = pv.and_then(|v| v.get(3)).copied().unwrap_or(false)
                && pv.and_then(|v| v.get(4)).copied().unwrap_or(false);
            Geraet::Komparator(KomparatorGeraet::neu(
                knoten[t.k[0]],
                knoten[t.k[1]],
                knoten[t.k[2]],
                knoten[t.k[3]],
                knoten[t.k[4]],
                vers_verb,
                t.wert("A_OL").unwrap(),
                t.wert("U_CE_sat").unwrap_or(0.0),
                t.wert("I_aus_max"),
                t.wert("R_ein"),
                t.wert("I_ruhe").unwrap_or(0.0),
                meta.grund_modellstufe.clone(),
            ))
        } else if meta.ist_optokoppler && t.k.len() >= 4 {
            Geraet::Optokoppler(OptokopplerGeraet::neu(
                knoten[t.k[0]],
                innen_knoten[i][0],
                knoten[t.k[1]],
                knoten[t.k[2]],
                knoten[t.k[3]],
                t.wert("IS").unwrap(),
                t.wert("N").unwrap(),
                t.wert("RS").unwrap_or(0.0),
                t.wert("CJO").unwrap_or(0.0),
                t.wert("VJ").unwrap_or(0.0),
                t.wert("M").unwrap_or(0.5),
                t.wert("FC").unwrap_or(0.5),
                t.wert("TT").unwrap_or(0.0),
                t.wert("CTR").unwrap(),
                t.wert("U_CE_sat").unwrap_or(0.1),
                t.wert("VAF"),
                t.wert("C_ce").unwrap_or(0.0),
                meta.grund_modellstufe.clone(),
            ))
        } else if meta.ist_logik && t.k.len() >= 4 {
            let funk = LogikFunktion::lesen(
                meta.text_werte.get("funktion").map(String::as_str).unwrap_or(""),
            )
            .unwrap_or(LogikFunktion::Nand);
            let schwelle = if let (Some(il), Some(ih)) = (t.wert("U_IL_rel"), t.wert("U_IH_rel")) {
                LogikSchwelle::Relativ {
                    il_rel: il,
                    ih_rel: ih,
                }
            } else {
                LogikSchwelle::Absolut {
                    il: t.wert("U_IL").unwrap(),
                    ih: t.wert("U_IH").unwrap(),
                }
            };
            let ausgang = AusgangsStufe::aus_datenblatt(
                t.wert("U_DD_ref").unwrap(),
                t.wert("U_OH").unwrap(),
                t.wert("I_OH").unwrap(),
                t.wert("R_OH"),
                t.wert("U_OH_abstand"),
                t.wert("U_OL").unwrap(),
                t.wert("I_OL").unwrap(),
                t.wert("R_OL"),
                t.wert("U_OL_abstand"),
            );
            let g_ein = if let Some(r_ein) = t.wert("R_ein") {
                1.0 / r_ein
            } else if let (Some(i_in), Some(u_ref)) = (t.wert("I_IN"), t.wert("U_IN_ref")) {
                i_in / u_ref
            } else if let Some(i_in) = t.wert("I_IN") {
                i_in / t.wert("U_DD_ref").unwrap()
            } else {
                0.0
            };
            let i_il_mag = (-t.wert("I_IL").unwrap_or(0.0)).max(0.0);
            let i_ih_mag = t.wert("I_IH").unwrap_or(0.0).max(0.0);
            let t_pd = t.wert("t_pd").unwrap_or(0.0);
            let t_plh = t.wert("t_pLH").unwrap_or(t_pd);
            let t_phl = t.wert("t_pHL").unwrap_or(t_pd);
            let eingaenge: Vec<Knoten> = t.k[3..].iter().map(|&k| knoten[k]).collect();
            let eingang_namen: Vec<String> = t.pins[3..].to_vec();
            Geraet::Logik(LogikGeraet::neu(
                funk,
                eingaenge,
                eingang_namen,
                knoten[t.k[0]],
                knoten[t.k[1]],
                knoten[t.k[2]],
                innen_knoten[i][0],
                schwelle,
                t.wert("steilheit").unwrap_or(LOGIK_STEILHEIT_STANDARD),
                ausgang,
                g_ein,
                i_il_mag,
                i_ih_mag,
                t.wert("I_ruhe").unwrap_or(0.0),
                t.wert("C_ein").unwrap_or(0.0),
                t_plh,
                t_phl,
                t.wert("t_r").unwrap_or(0.0),
                t.wert("t_f").unwrap_or(0.0),
                meta.grund_modellstufe.clone(),
            ))
        } else if meta.ist_kippstufe {
            let pv = pin_verbunden.get(i);
            let opt_k = |idx: usize| -> Option<Knoten> {
                pv.and_then(|v| v.get(idx))
                    .copied()
                    .unwrap_or(false)
                    .then(|| knoten[t.k[idx]])
            };
            let u_dd_ref = t.wert("U_DD_ref").unwrap();
            let ausgang = AusgangsStufe::aus_datenblatt(
                u_dd_ref,
                t.wert("U_OH").unwrap(),
                t.wert("I_OH").unwrap(),
                t.wert("R_OH"),
                t.wert("U_OH_abstand"),
                t.wert("U_OL").unwrap(),
                t.wert("I_OL").unwrap(),
                t.wert("R_OL"),
                t.wert("U_OL_abstand"),
            );
            let r_disch = t.wert("R_DISCH").unwrap_or_else(|| {
                match (t.wert("U_DISCH_on"), t.wert("I_DISCH_on")) {
                    (Some(u), Some(iv)) => (u / iv.abs()).max(1e-6),
                    _ => ausgang.r_ol,
                }
            });
            let g_disch_off = match (t.wert("I_DISCH_off"), t.wert("U_DISCH_off_ref")) {
                (Some(iv), Some(uv)) => iv / uv,
                (Some(iv), None) => iv / u_dd_ref,
                _ => 0.0,
            };
            let g_ein = match (t.wert("I_IN"), t.wert("U_IN_ref")) {
                (Some(iv), Some(uv)) => iv / uv,
                (Some(iv), None) => iv / u_dd_ref,
                _ => 0.0,
            };
            let i_ruhe = t.wert("I_ruhe").unwrap_or(0.0);
            let i_ruhe_high = t.wert("I_ruhe_high").unwrap_or(i_ruhe);
            let t_pd = t.wert("t_pd").unwrap_or(0.0);
            let t_plh = t.wert("t_pLH").unwrap_or(t_pd);
            let t_phl = t.wert("t_pHL").unwrap_or(t_pd);
            let flanke_20_80 = meta
                .text_werte
                .get("flanke_bezug")
                .is_some_and(|s| s == "20_80");
            let q_start = meta
                .text_werte
                .get("anfangszustand")
                .is_some_and(|s| s == "high");
            Geraet::Kippstufe(KippstufeGeraet::neu(
                knoten[t.k[0]],
                knoten[t.k[1]],
                opt_k(2),
                opt_k(3),
                opt_k(4),
                opt_k(5),
                opt_k(6),
                opt_k(7),
                knoten[t.k[8]],
                knoten[t.k[9]],
                ausgang,
                r_disch,
                g_disch_off,
                t.wert("U_RST"),
                g_ein,
                t.wert("C_ein").unwrap_or(0.0),
                t.wert("I_THRES").unwrap_or(0.0),
                t.wert("I_TRIG").unwrap_or(0.0),
                t.wert("I_RST_low").unwrap_or(0.0),
                t.wert("I_RST_high").unwrap_or(0.0),
                i_ruhe,
                i_ruhe_high,
                t_plh,
                t_phl,
                t.wert("t_r").unwrap_or(0.0),
                t.wert("t_f").unwrap_or(0.0),
                flanke_20_80,
                q_start,
                meta.grund_modellstufe.clone(),
            ))
        } else if meta.ist_zaehler {
            let pv = pin_verbunden.get(i);
            let opt_k = |idx: usize| -> Option<Knoten> {
                pv.and_then(|v| v.get(idx))
                    .copied()
                    .unwrap_or(false)
                    .then(|| knoten[t.k[idx]])
            };
            let u_dd_ref = t.wert("U_DD_ref").unwrap();
            let schwelle = if let (Some(lo), Some(hi)) = (
                t.wert("U_T_minus_rel").or_else(|| t.wert("U_IL_rel")),
                t.wert("U_T_plus_rel").or_else(|| t.wert("U_IH_rel")),
            ) {
                LogikSchwelle::Relativ {
                    il_rel: lo,
                    ih_rel: hi,
                }
            } else {
                LogikSchwelle::Absolut {
                    il: t.wert("U_T_minus").or_else(|| t.wert("U_IL")).unwrap(),
                    ih: t.wert("U_T_plus").or_else(|| t.wert("U_IH")).unwrap(),
                }
            };
            let ausgang = AusgangsStufe::aus_datenblatt(
                u_dd_ref,
                t.wert("U_OH").unwrap(),
                t.wert("I_OH").unwrap(),
                t.wert("R_OH"),
                t.wert("U_OH_abstand"),
                t.wert("U_OL").unwrap(),
                t.wert("I_OL").unwrap(),
                t.wert("R_OL"),
                t.wert("U_OL_abstand"),
            );
            let g_ein = match (t.wert("I_IN"), t.wert("U_IN_ref")) {
                (Some(iv), Some(uv)) => iv / uv,
                (Some(iv), None) => iv / u_dd_ref,
                _ => 0.0,
            };
            let t_pd = t.wert("t_pd").unwrap_or(0.0);
            let t_plh = t.wert("t_pLH").unwrap_or(t_pd);
            let t_phl = t.wert("t_pHL").unwrap_or(t_pd);
            let t_p_rst = t.wert("t_p_rst").unwrap_or_else(|| t_plh.max(t_phl));
            let mut q_start = [false; 5];
            if let Some(az) = meta.text_werte.get("anfangszustand") {
                for (k, ch) in az.bytes().take(5).enumerate() {
                    q_start[k] = ch == b'1';
                }
            }
            let aus_qn = std::array::from_fn(|k| knoten[t.k[k]]);
            let jam = std::array::from_fn(|k| opt_k(9 + k));
            Geraet::Zaehler(ZaehlerGeraet::neu(
                aus_qn,
                opt_k(5),
                opt_k(6),
                opt_k(7),
                opt_k(8),
                jam,
                knoten[t.k[14]],
                knoten[t.k[15]],
                schwelle,
                ausgang,
                g_ein,
                t.wert("C_ein").unwrap_or(0.0),
                t.wert("I_ruhe").unwrap_or(0.0),
                t_plh,
                t_phl,
                t_p_rst,
                t.wert("t_r").unwrap_or(0.0),
                t.wert("t_f").unwrap_or(0.0),
                q_start,
                meta.grund_modellstufe.clone(),
            ))
        } else if dynamisch
            && matches!(t.modell.as_str(), "schalter" | "taster" | "umschalter")
            && !meta.ereignisse.is_empty()
        {
            let r_on = t.wert("R_on").unwrap_or(0.0);
            let zweig = if r_on == 0.0 {
                Some(neuer_zweig())
            } else {
                None
            };
            let (a_k, b_k, c_k, init_z) = match t.modell.as_str() {
                "schalter" => (
                    knoten[t.k[0]],
                    knoten[t.k[1]],
                    None,
                    if meta.zustand_roh == "an" { 1 } else { 0 },
                ),
                "taster" => (
                    knoten[t.k[0]],
                    knoten[t.k[2]],
                    None,
                    if meta.zustand_roh == "gedrueckt" {
                        1
                    } else {
                        0
                    },
                ),
                "umschalter" => (
                    knoten[t.k[0]],
                    knoten[t.k[1]],
                    Some(knoten[t.k[2]]),
                    if meta.zustand_roh == "b" { 2 } else { 1 },
                ),
                _ => (knoten[t.k[0]], knoten[t.k[1]], None, 0),
            };
            Geraet::Linear(LinearGeraet::neu(
                LinearArt::Schalter {
                    a: a_k,
                    b: b_k,
                    c: c_k,
                    r_on,
                    zweig,
                    zustand: init_z,
                },
                "Zeitgesteuerter Schalter",
            ))
        } else {
            match t.art {
                Modell::Verbinder => Geraet::Linear(LinearGeraet::neu(
                    LinearArt::Verbinder,
                    "Ideale Verbindungen",
                )),
                Modell::Offen => {
                    Geraet::Linear(LinearGeraet::neu(LinearArt::Offen, "Offener Schalter"))
                }
                Modell::Ohm(r) => {
                    let (pa, pb) = t.paar;
                    let (ka, kb) = (t.k[pa], t.k[pb]);
                    if t.modell == "spule" {
                        let zweig = if !dynamisch && r == 0.0 && ka == kb {
                            None
                        } else {
                            Some(neuer_zweig())
                        };
                        Geraet::Linear(LinearGeraet::neu(
                            LinearArt::Spule {
                                a: knoten[ka],
                                b: knoten[kb],
                                l: t.wert("L"),
                                r_dc: r,
                                i0: t.wert("I_0"),
                                zweig,
                            },
                            "Lineare Spule",
                        ))
                    } else if r == 0.0 {
                        let zweig = if ka == kb { None } else { Some(neuer_zweig()) };
                        Geraet::Linear(LinearGeraet::neu(
                            LinearArt::IdealerZweig {
                                a: knoten[ka],
                                b: knoten[kb],
                                zweig,
                            },
                            "Idealer Zweig (0 Ω)",
                        ))
                    } else {
                        Geraet::Linear(LinearGeraet::neu(
                            LinearArt::Widerstand {
                                a: knoten[ka],
                                b: knoten[kb],
                                r,
                            },
                            meta.grund_modellstufe.clone(),
                        ))
                    }
                }
                Modell::Poti(r_as, r_se) => {
                    let (ka, ks, ke) = (t.k[0], t.k[1], t.k[2]);
                    let as_teil = if r_as == 0.0 {
                        PotiTeil::Ideal(if ka == ks { None } else { Some(neuer_zweig()) })
                    } else {
                        PotiTeil::Ohm(r_as)
                    };
                    let se_teil = if r_se == 0.0 {
                        PotiTeil::Ideal(if ks == ke { None } else { Some(neuer_zweig()) })
                    } else {
                        PotiTeil::Ohm(r_se)
                    };
                    Geraet::Linear(LinearGeraet::neu(
                        LinearArt::Potentiometer {
                            a: knoten[ka],
                            s: knoten[ks],
                            e: knoten[ke],
                            as_teil,
                            se_teil,
                        },
                        "Lineares Potentiometer",
                    ))
                }
                Modell::Spannung(u, r_i) => {
                    let z = neuer_zweig();
                    Geraet::Linear(LinearGeraet::neu(
                        LinearArt::Spannungsquelle {
                            plus: knoten[t.k[0]],
                            minus: knoten[t.k[1]],
                            u,
                            r_i,
                            zweig: z,
                        },
                        "Lineare Spannungsquelle",
                    ))
                }
                Modell::Strom(iv) => Geraet::Linear(LinearGeraet::neu(
                    LinearArt::Stromquelle {
                        plus: knoten[t.k[0]],
                        minus: knoten[t.k[1]],
                        i: iv,
                        ist_last: false,
                    },
                    "Lineare Stromquelle",
                )),
                Modell::Ic(iv) => {
                    let (pa, pb) = t.paar;
                    Geraet::Linear(LinearGeraet::neu(
                        LinearArt::Stromquelle {
                            plus: knoten[t.k[pa]],
                            minus: knoten[t.k[pb]],
                            i: iv,
                            ist_last: true,
                        },
                        "IC-Ruhestrom",
                    ))
                }
                Modell::Kondensator(c) => Geraet::Linear(LinearGeraet::neu(
                    LinearArt::Kondensator {
                        a: knoten[t.k[0]],
                        b: knoten[t.k[1]],
                        innen: innen_knoten[i][0],
                        c,
                        esr: t.wert("ESR").unwrap_or(0.0),
                        r_leck: t.wert("R_leck").filter(|&r| r > 0.0),
                        u0: t.wert("U_0"),
                    },
                    "Linearer Kondensator",
                )),
                Modell::Diode { uf, rd, zener } => {
                    let z = neuer_zweig();
                    Geraet::Lehrbuch(LehrbuchGeraet::neu(
                        LehrbuchArt::Diode {
                            a: knoten[t.k[0]],
                            k: knoten[t.k[1]],
                            uf,
                            rd,
                            zener,
                            zweig: z,
                        },
                        meta.grund_modellstufe.clone(),
                    ))
                }
                Modell::Bipolar { pol, beta, be, sat } => {
                    let zb = neuer_zweig();
                    let zc = neuer_zweig();
                    Geraet::Lehrbuch(LehrbuchGeraet::neu(
                        LehrbuchArt::Bipolar {
                            b: knoten[t.k[0]],
                            c: knoten[t.k[1]],
                            e: knoten[t.k[2]],
                            pol,
                            beta,
                            be,
                            sat,
                            zweig_b: zb,
                            zweig_c: zc,
                        },
                        meta.grund_modellstufe.clone(),
                    ))
                }
                Modell::Mos { pol, schwelle, r } => {
                    let z_ideal = if r == 0.0 { Some(neuer_zweig()) } else { None };
                    Geraet::Lehrbuch(LehrbuchGeraet::neu(
                        LehrbuchArt::Mos {
                            g: knoten[t.k[0]],
                            d: knoten[t.k[1]],
                            s: knoten[t.k[2]],
                            pol,
                            schwelle,
                            r_on: r,
                            zweig_ideal: z_ideal,
                        },
                        meta.grund_modellstufe.clone(),
                    ))
                }
                Modell::Kennlinie(..) | Modell::Fehlt => Geraet::Linear(LinearGeraet::neu(
                    LinearArt::NichtGerechnet,
                    meta.grund_modellstufe.clone(),
                )),
            }
        };
        geraete.push(g);
    }

    if unbekannte > MAX_UNBEKANNTE {
        return Err("Zu viele Unbekannte für die dichte Matrix (höchstens 4096).");
    }

    let gmin_knoten: Vec<Knoten> = plan.netze.iter().map(|n| knoten[n.k]).collect();
    let gate_gueltig: Vec<bool> = teile
        .iter()
        .map(|t| {
            if matches!(t.modell.as_str(), "nmos" | "pmos") && t.k.len() >= 3 {
                kreise.nr[plan.nr[t.k[0]]] == kreise.nr[plan.nr[t.k[2]]]
            } else {
                true
            }
        })
        .collect();
    let bestimmt = vec![!plan.unloesbar; plan.netze.len()];

    Ok(GebautesNetz {
        geraete,
        knoten,
        gmin_knoten,
        potentiale,
        unbekannte,
        kreise,
        bestimmt,
        gate_gueltig,
        pin_verbunden,
    })
}

fn bestimme_erreichbarkeit(
    plan: &Plan,
    teile: &[Teil],
    netz: &mut GebautesNetz,
    phasen: &[Phase],
    sichtbare_netze: usize,
    fehler: bool,
    b: &mut Bericht,
) {
    let z_final: Vec<_> = teile
        .iter()
        .zip(&netz.geraete)
        .zip(phasen)
        .map(|((t, g), &ph)| {
            let mut zw = modelle::zweige(t, ph);
            let br = |a: usize, b: usize| modelle::Zweig {
                a,
                b,
                typ: Stempel::Ohm(1.0),
                i: None,
                u: 0.0,
            };
            match g {
                Geraet::Opv(o) if t.k.len() >= 5 => {
                    zw.push(br(t.k[0], t.k[2]));
                    zw.push(br(t.k[1], t.k[2]));
                    if o.versorgung_verbunden {
                        zw.push(br(t.k[3], t.k[2]));
                        zw.push(br(t.k[4], t.k[2]));
                    }
                }
                Geraet::Komparator(k) if t.k.len() >= 5 => {
                    zw.push(br(t.k[0], t.k[2]));
                    zw.push(br(t.k[1], t.k[2]));
                    if k.versorgung_verbunden {
                        zw.push(br(t.k[3], t.k[2]));
                        zw.push(br(t.k[4], t.k[2]));
                    }
                }
                Geraet::Optokoppler(_) if t.k.len() >= 4 => {
                    zw.push(br(t.k[0], t.k[1]));
                    zw.push(br(t.k[2], t.k[3]));
                }
                Geraet::Logik(_) if t.k.len() >= 4 => {
                    for idx_k in 1..t.k.len() {
                        zw.push(br(t.k[0], t.k[idx_k]));
                    }
                }
                Geraet::Kippstufe(ks) if t.k.len() >= 10 => {
                    zw.push(br(t.k[0], t.k[9]));
                    zw.push(br(t.k[1], t.k[9]));
                    zw.push(br(t.k[8], t.k[9]));
                    for (idx_k, ok) in [
                        (2, ks.disch),
                        (3, ks.s_plus),
                        (4, ks.s_minus),
                        (5, ks.r_plus),
                        (6, ks.r_minus),
                        (7, ks.rst),
                    ] {
                        if ok.is_some() {
                            zw.push(br(t.k[idx_k], t.k[9]));
                        }
                    }
                }
                Geraet::Zaehler(z) if t.k.len() >= 16 => {
                    for idx_k in 0..5 {
                        zw.push(br(t.k[idx_k], t.k[15]));
                    }
                    zw.push(br(t.k[14], t.k[15]));
                    for (j, ok) in z.eingang_knoten().into_iter().enumerate() {
                        if ok.is_some() {
                            zw.push(br(t.k[5 + j], t.k[15]));
                        }
                    }
                }
                _ => (),
            }
            zw
        })
        .collect();
    let kreise = Kreise::neu(plan, teile, &z_final, false);
    netz.kreise = kreise;

    let mut leitend = Gruppen::neu(plan.netze.len());
    for ((t, g), z_list) in teile.iter().zip(&netz.geraete).zip(&z_final) {
        match g {
            Geraet::Diode(_) => {
                leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[1]]);
            }
            Geraet::Bjt(_) => {
                leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[2]]);
                leitend.verbinde(plan.nr[t.k[1]], plan.nr[t.k[2]]);
            }
            Geraet::Mos(_) => {
                leitend.verbinde(plan.nr[t.k[1]], plan.nr[t.k[2]]);
            }
            Geraet::Opv(o) => {
                leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[2]]);
                leitend.verbinde(plan.nr[t.k[1]], plan.nr[t.k[2]]);
                if o.versorgung_verbunden {
                    leitend.verbinde(plan.nr[t.k[3]], plan.nr[t.k[2]]);
                    leitend.verbinde(plan.nr[t.k[4]], plan.nr[t.k[2]]);
                }
            }
            Geraet::Komparator(k) => {
                leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[2]]);
                leitend.verbinde(plan.nr[t.k[1]], plan.nr[t.k[2]]);
                if k.versorgung_verbunden {
                    leitend.verbinde(plan.nr[t.k[3]], plan.nr[t.k[2]]);
                    leitend.verbinde(plan.nr[t.k[4]], plan.nr[t.k[2]]);
                }
            }
            Geraet::Optokoppler(_) => {
                leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[1]]);
                leitend.verbinde(plan.nr[t.k[2]], plan.nr[t.k[3]]);
            }
            Geraet::Logik(_) if t.k.len() >= 4 => {
                for idx_k in 1..t.k.len() {
                    leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[idx_k]]);
                }
            }
            Geraet::Kippstufe(ks) if t.k.len() >= 10 => {
                leitend.verbinde(plan.nr[t.k[0]], plan.nr[t.k[9]]);
                leitend.verbinde(plan.nr[t.k[1]], plan.nr[t.k[9]]);
                leitend.verbinde(plan.nr[t.k[8]], plan.nr[t.k[9]]);
                for (idx_k, ok) in [
                    (2, ks.disch),
                    (3, ks.s_plus),
                    (4, ks.s_minus),
                    (5, ks.r_plus),
                    (6, ks.r_minus),
                    (7, ks.rst),
                ] {
                    if ok.is_some() {
                        leitend.verbinde(plan.nr[t.k[idx_k]], plan.nr[t.k[9]]);
                    }
                }
            }
            Geraet::Zaehler(z) if t.k.len() >= 16 => {
                for idx_k in 0..5 {
                    leitend.verbinde(plan.nr[t.k[idx_k]], plan.nr[t.k[15]]);
                }
                leitend.verbinde(plan.nr[t.k[14]], plan.nr[t.k[15]]);
                for (j, ok) in z.eingang_knoten().into_iter().enumerate() {
                    if ok.is_some() {
                        leitend.verbinde(plan.nr[t.k[5 + j]], plan.nr[t.k[15]]);
                    }
                }
            }
            _ => {
                for e in z_list {
                    if matches!(
                        e.typ,
                        Stempel::Ohm(_) | Stempel::Spannung(..) | Stempel::Kennlinie(..)
                    ) {
                        leitend.verbinde(plan.nr[e.a], plan.nr[e.b]);
                    }
                }
            }
        }
    }

    for (i, &n) in netz.kreise.bezug.iter().enumerate().skip(1) {
        if n < sichtbare_netze {
            b.melde(
                "hinweis",
                "",
                format!("Kreis {} ist ein eigener Stromkreis mit Bezug N{n}.", i + 1),
            );
        }
    }

    let keine_quelle = !netz.kreise.quelle.contains(&true);
    for (n, &kreis) in netz.kreise.nr.iter().enumerate() {
        let bezug = netz.kreise.bezug[kreis];
        let fest = leitend.wurzel(n) == leitend.wurzel(bezug);
        netz.bestimmt[n] = !fehler && fest && (netz.kreise.quelle[kreis] || keine_quelle);
        if !fehler && !netz.bestimmt[n] && n < sichtbare_netze {
            b.melde(
                "hinweis",
                "",
                format!("N{n}: Potential unbestimmt, kein leitender Weg zur Quelle."),
            );
        }
    }
}

pub(crate) fn spannung_zwischen(
    plan: &Plan,
    netz: &GebautesNetz,
    x: &[f64],
    fehler: bool,
    a: usize,
    b: usize,
) -> Option<f64> {
    let (na, nb) = (plan.nr[a], plan.nr[b]);
    if fehler || netz.kreise.nr[na] != netz.kreise.nr[nb] {
        return None;
    }
    if na == nb {
        return Some(0.0);
    }
    let kreis = netz.kreise.nr[na];
    if netz.kreise.quelle[kreis] && (!netz.bestimmt[na] || !netz.bestimmt[nb]) {
        return None;
    }
    Some(ohne_minus_null(
        potential(x, netz.knoten[a]) - potential(x, netz.knoten[b]),
    ))
}

pub(crate) fn groessen_fuer_teil(
    t: &Teil,
    idx: usize,
    g: &Geraet,
    phase: Phase,
    plan: &Plan,
    netz: &GebautesNetz,
    x: &[f64],
    opt: &SimOptionen,
    fehler: bool,
) -> (Cow<'static, str>, Vec<(Cow<'static, str>, Option<f64>)>) {
    if fehler {
        return (Cow::Borrowed("nicht_gerechnet"), vec![]);
    }
    if let Geraet::Logik(lg) = g {
        let u_y = spannung_zwischen(plan, netz, x, fehler, t.k[0], t.k[2]);
        let ps = lg.pin_stroeme(x);
        let mut gr: Vec<(Cow<'static, str>, Option<f64>)> = Vec::with_capacity(ps.len() + 2);
        gr.push((Cow::Borrowed("U_Y"), u_y));
        let mut p_sum = 0.0;
        for (pi, pname) in t.pins.iter().enumerate() {
            let iv = ohne_minus_null(ps[pi]);
            let phi = potential(x, netz.knoten[t.k[pi]]);
            p_sum += phi * iv;
            gr.push((Cow::Owned(format!("I_{pname}")), Some(iv)));
        }
        gr.push((Cow::Borrowed("P"), Some(ohne_minus_null(p_sum))));
        return (Cow::Borrowed(lg.zustand_text(x)), gr);
    }
    if let Geraet::Kippstufe(ks) = g {
        let u_q = spannung_zwischen(plan, netz, x, fehler, t.k[0], t.k[9]);
        let ps = ks.pin_stroeme(x);
        let mut gr: Vec<(Cow<'static, str>, Option<f64>)> = Vec::with_capacity(ps.len() + 2);
        gr.push((Cow::Borrowed("U_Q"), u_q));
        let mut p_sum = 0.0;
        for (pi, pname) in t.pins.iter().enumerate() {
            let iv = ohne_minus_null(ps[pi]);
            let phi = potential(x, netz.knoten[t.k[pi]]);
            p_sum += phi * iv;
            gr.push((Cow::Owned(format!("I_{pname}")), Some(iv)));
        }
        gr.push((Cow::Borrowed("P"), Some(ohne_minus_null(p_sum))));
        return (Cow::Borrowed(ks.zustand_text()), gr);
    }
    if let Geraet::Zaehler(z) = g {
        let ps = z.pin_stroeme(x);
        let mut gr: Vec<(Cow<'static, str>, Option<f64>)> = Vec::with_capacity(ps.len() + 6);
        for k in 0..5 {
            let uk = spannung_zwischen(plan, netz, x, fehler, t.k[k], t.k[15]);
            gr.push((Cow::Owned(format!("U_{}", t.pins[k])), uk));
        }
        let mut p_sum = 0.0;
        for (pi, pname) in t.pins.iter().enumerate() {
            let iv = ohne_minus_null(ps[pi]);
            let phi = potential(x, netz.knoten[t.k[pi]]);
            p_sum += phi * iv;
            gr.push((Cow::Owned(format!("I_{pname}")), Some(iv)));
        }
        gr.push((Cow::Borrowed("P"), Some(ohne_minus_null(p_sum))));
        return (Cow::Owned(z.zustand_text()), gr);
    }
    let (z, alt) = groessen_fuer_teil_alt(t, idx, g, phase, plan, netz, x, opt, fehler);
    (
        Cow::Borrowed(z),
        alt.into_iter().map(|(k, v)| (Cow::Borrowed(k), v)).collect(),
    )
}

fn groessen_fuer_teil_alt(
    t: &Teil,
    idx: usize,
    g: &Geraet,
    phase: Phase,
    plan: &Plan,
    netz: &GebautesNetz,
    x: &[f64],
    opt: &SimOptionen,
    fehler: bool,
) -> (&'static str, Vec<(&'static str, Option<f64>)>) {
    if fehler {
        return ("nicht_gerechnet", vec![]);
    }
    let u = |a: usize, c: usize| spannung_zwischen(plan, netz, x, fehler, t.k[a], t.k[c]);
    let mal = |v: Option<f64>, w: Option<f64>| v.zip(w).map(|(p, q)| ohne_minus_null(p * q));

    match g {
        Geraet::Linear(lg) => {
            if matches!(lg.art, LinearArt::NichtGerechnet | LinearArt::Verbinder) {
                return ("nicht_gerechnet", vec![]);
            }
            let zustand = match &lg.art {
                LinearArt::Offen | LinearArt::Kondensator { .. } => "offen",
                _ if matches!(t.modell.as_str(), "schalter" | "taster" | "umschalter") => "an",
                _ => "leitet",
            };
            let mut gr = vec![];
            match &lg.art {
                LinearArt::Potentiometer { .. } => {
                    let (u_as, u_se) = (u(0, 1), u(1, 2));
                    let (i_as, i_se) = lg.poti_stroeme_dc(x).unwrap_or((None, None));
                    let i_as = i_as.map(ohne_minus_null);
                    let i_se = i_se.map(ohne_minus_null);
                    let i_s = i_as.zip(i_se).map(|(a, b)| ohne_minus_null(b - a));
                    let i_e = i_se.map(|v| ohne_minus_null(-v));
                    gr.push(("U_AS", u_as));
                    gr.push(("U_SE", u_se));
                    gr.push(("I_A", i_as));
                    gr.push(("I_S", i_s));
                    gr.push(("I_E", i_e));
                    gr.push((
                        "P",
                        mal(u_as, i_as)
                            .zip(mal(u_se, i_se))
                            .map(|(p, q)| ohne_minus_null(p + q)),
                    ));
                }
                LinearArt::Kondensator { c, .. } => {
                    let v = u(0, 1);
                    gr.push(("U", v));
                    if let Some(cv) = *c {
                        gr.push(("Q", v.map(|val| ohne_minus_null(cv * val))));
                        gr.push(("W", v.map(|val| ohne_minus_null(0.5 * cv * val * val))));
                    }
                }
                _ => {
                    let (pa, pb) = t.paar;
                    let v = u(pa, pb);
                    let strom = lg.zweig_strom_dc(x).map(ohne_minus_null);
                    gr.push(("U", v));
                    gr.push(("I", strom));
                    gr.push((
                        "P",
                        if strom == Some(0.0) {
                            Some(0.0)
                        } else {
                            mal(v, strom)
                        },
                    ));
                }
            }
            (zustand, gr)
        }
        Geraet::Diode(d) => {
            let vd = d.vd_aus_x(x);
            let aw = d.auswerten(vd, opt);
            let v = u(0, 1);
            let i_val = Some(ohne_minus_null(aw.id));
            let gr = vec![("U", v), ("I", i_val), ("P", mal(v, i_val))];
            (d.zustand_text(vd), gr)
        }
        Geraet::Bjt(bjt) => {
            let (vbe, vbc) = bjt.spannungen_aus_x(x);
            let aw = bjt.auswerten(vbe, vbc, opt);
            let u_be = u(0, 2);
            let u_ce = u(1, 2);
            let i_b = Some(ohne_minus_null(bjt.pol * aw.i_b));
            let i_c = Some(ohne_minus_null(bjt.pol * aw.i_c));
            let i_e = Some(ohne_minus_null(-bjt.pol * (aw.i_b + aw.i_c)));
            let p = mal(u_be, i_b)
                .zip(mal(u_ce, i_c))
                .map(|(a, b)| ohne_minus_null(a + b));
            let gr = vec![
                ("U_BE", u_be),
                ("U_CE", u_ce),
                ("I_B", i_b),
                ("I_C", i_c),
                ("I_E", i_e),
                ("P", p),
            ];
            (bjt.zustand_text(vbe, vbc), gr)
        }
        Geraet::Mos(mos) => {
            let (vgs, vds) = mos.spannungen_aus_x(x);
            let aw = mos.auswerten(vgs, vds, opt);
            let u_gs = u(0, 2);
            let u_ds = u(1, 2);
            let i_d = Some(ohne_minus_null(mos.pol * aw.i_ds));
            let gr = vec![
                ("U_GS", u_gs),
                ("U_DS", u_ds),
                ("I_D", i_d),
                ("P", mal(u_ds, i_d)),
            ];
            (aw.bereich, gr)
        }
        Geraet::Opv(o) => {
            let u_d = u(0, 1);
            let u_aus = Some(ohne_minus_null(potential(x, o.aus)));
            let i_out = -x[o.zweig_aus];
            let i_aus = Some(ohne_minus_null(i_out));
            let mut gr = vec![("U_d", u_d), ("U_aus", u_aus), ("I_aus", i_aus)];
            if o.versorgung_verbunden {
                let (i_plus, i_minus, _, _) = opv_strom_aufteilung(i_out, opt.opv_strom_eps);
                let i_vp = o.i_ruhe + i_plus;
                let i_vm = -o.i_ruhe + i_minus;
                gr.push(("I_V+", Some(ohne_minus_null(i_vp))));
                gr.push(("I_V-", Some(ohne_minus_null(i_vm))));
                if o.i_ruhe > 0.0 {
                    gr.push(("I_ruhe", Some(ohne_minus_null(o.i_ruhe))));
                }
                let i_in = o
                    .r_ein
                    .map_or(0.0, |re| (potential(x, o.plus) - potential(x, o.minus)) / re);
                let p_ges = potential(x, o.v_plus) * i_vp
                    + potential(x, o.v_minus) * i_vm
                    + potential(x, o.aus) * (-i_out)
                    + (potential(x, o.plus) - potential(x, o.minus)) * i_in;
                gr.push(("P", Some(ohne_minus_null(p_ges))));
            }
            (o.zustand_text(x, opt), gr)
        }
        Geraet::Komparator(k) => {
            let u_d = u(0, 1);
            let (ud_v, uce_v) = k.spannungen_aus_x(x);
            let aw = k.auswerten(ud_v, uce_v, opt);
            let u_aus = Some(ohne_minus_null(potential(x, k.aus)));
            let i_aus = Some(ohne_minus_null(aw.i_sink));
            let mut gr = vec![("U_d", u_d), ("U_aus", u_aus), ("I_aus", i_aus)];
            if k.versorgung_verbunden {
                let i_vp = k.i_ruhe;
                let i_vm = -k.i_ruhe - aw.i_sink;
                gr.push(("I_V+", Some(ohne_minus_null(i_vp))));
                gr.push(("I_V-", Some(ohne_minus_null(i_vm))));
                if k.i_ruhe > 0.0 {
                    gr.push(("I_ruhe", Some(ohne_minus_null(k.i_ruhe))));
                }
                let i_in = k.r_ein.map_or(0.0, |re| ud_v / re);
                let p_ges = potential(x, k.v_plus) * i_vp
                    + potential(x, k.v_minus) * i_vm
                    + potential(x, k.aus) * aw.i_sink
                    + ud_v * i_in;
                gr.push(("P", Some(ohne_minus_null(p_ges))));
            }
            (k.zustand_text(x, opt), gr)
        }
        Geraet::Optokoppler(ok) => {
            let u_ak = u(0, 1);
            let u_ce = u(2, 3);
            let (vd, uce_v) = ok.spannungen_aus_x(x);
            let aw = ok.auswerten(vd, uce_v, opt);
            let p_val = u_ak
                .zip(u_ce)
                .map(|(ua, uc)| ohne_minus_null(ua * aw.id + uc * aw.i_c));
            (
                ok.zustand_text(x, opt),
                vec![
                    ("U_AK", u_ak),
                    ("I_F", Some(ohne_minus_null(aw.id))),
                    ("U_CE", u_ce),
                    ("I_C", Some(ohne_minus_null(aw.i_c))),
                    ("P", p_val),
                ],
            )
        }
        Geraet::Lehrbuch(lb) => {
            let pin_k_verbunden = netz
                .pin_verbunden
                .get(idx)
                .and_then(|v| v.get(1))
                .copied()
                .unwrap_or(true);
            let zustand = lb.zustand_text(phase, x, pin_k_verbunden);
            let gr = match &lb.art {
                LehrbuchArt::Diode { .. } => {
                    let v = u(0, 1);
                    let i_val = lb.strom_diode(x).map(ohne_minus_null);
                    vec![("U", v), ("I", i_val), ("P", mal(v, i_val))]
                }
                LehrbuchArt::Bipolar { .. } => {
                    let u_be = u(0, 2);
                    let u_ce = u(1, 2);
                    let (ib, ic) = lb.stroeme_bipolar(x).unwrap_or((0.0, 0.0));
                    let ib = Some(ohne_minus_null(ib));
                    let ic = Some(ohne_minus_null(ic));
                    let ie = ib.zip(ic).map(|(a, b)| ohne_minus_null(-a - b));
                    let p = if phase == Phase::Aus {
                        Some(0.0)
                    } else {
                        mal(u_be, ib)
                            .zip(mal(u_ce, ic))
                            .map(|(a, b)| ohne_minus_null(a + b))
                    };
                    vec![
                        ("U_BE", u_be),
                        ("U_CE", u_ce),
                        ("I_B", ib),
                        ("I_C", ic),
                        ("I_E", ie),
                        ("P", p),
                    ]
                }
                LehrbuchArt::Mos { .. } => {
                    let u_gs = u(0, 2);
                    let u_ds = u(1, 2);
                    let id = lb.strom_mos(phase, x).map(ohne_minus_null);
                    let p = if phase == Phase::Aus {
                        Some(0.0)
                    } else {
                        mal(u_ds, id)
                    };
                    vec![("U_GS", u_gs), ("U_DS", u_ds), ("I_D", id), ("P", p)]
                }
            };
            (zustand, gr)
        }
        Geraet::Logik(_) | Geraet::Kippstufe(_) | Geraet::Zaehler(_) => ("nicht_gerechnet", vec![]),
    }
}

#[allow(clippy::too_many_arguments)]
fn teil_ergebnis_op(
    t: &Teil,
    idx: usize,
    g: &Geraet,
    phase: Phase,
    plan: &Plan,
    netz: &GebautesNetz,
    x: &[f64],
    opt: &SimOptionen,
    fehler: bool,
    b: &mut Bericht,
) -> Json {
    if t.leitung {
        let Geraet::Linear(lg) = g else {
            return Json::Null;
        };
        let r = match &lg.art {
            LinearArt::Widerstand { r, .. } => *r,
            LinearArt::IdealerZweig { .. } => 0.0,
            _ => return Json::Null,
        };
        let u = spannung_zwischen(plan, netz, x, fehler, t.k[0], t.k[1]);
        let i = if fehler {
            None
        } else {
            lg.zweig_strom_dc(x).map(ohne_minus_null)
        };
        let mut j = obj!(
            "id" => &t.id,
            "widerstand" => ohne_minus_null(r),
            "strom" => i,
            "spannung" => u,
            "text" => format!("{} · {}", si(r, "Ω"), anzeigen(i, "A"))
        );
        if i.is_none() && r == 0.0 && !fehler {
            j.set("grund", "ideale Verbindungen im Ring");
        }
        return j;
    }

    let (zustand, groessen) = groessen_fuer_teil(t, idx, g, phase, plan, netz, x, opt, fehler);
    let wert_von = |name: &str| {
        groessen
            .iter()
            .find(|(k, _)| k.as_ref() == name)
            .and_then(|(_, v)| *v)
    };

    let groessen_json: Vec<Json> = groessen
        .iter()
        .map(|(k, v)| {
            let e = einheit(k.as_ref());
            let mut j = obj!(
                "name" => k.as_ref(),
                "wert" => *v,
                "einheit" => e,
                "text" => anzeigen(*v, e)
            );
            if v.is_none() && k.starts_with('I') {
                j.set("grund", "ideale Verbindungen im Ring");
            }
            j
        })
        .collect();

    let mut auslastung = vec![];
    for (limit, k) in [
        ("P_max", "P"),
        ("I_max", "I"),
        ("I_C_max", "I_C"),
        ("I_D_max", "I_D"),
        ("I_nenn", "I"),
        ("U_max", "U"),
        ("U_R_max", "U"),
    ] {
        let (Some(grenze), Some(val)) = (t.wert(limit), wert_von(k)) else {
            continue;
        };
        if limit == "U_R_max" && val >= 0.0 {
            continue;
        }
        let wert = if limit == "U_R_max" {
            (-val).max(0.0)
        } else {
            val.abs()
        };
        let anteil = wert / grenze;
        let e = einheit(k);
        let prozent = si(anteil * 100.0, "%");
        let max_t = si(grenze, e);
        let name = if limit == "U_R_max" { "U_R" } else { k };
        auslastung.push(obj!(
            "groesse" => name,
            "wert" => wert,
            "grenze" => grenze,
            "anteil" => ohne_minus_null(anteil),
            "text" => format!("{prozent} von {max_t}")
        ));
        if wert > grenze {
            let meldung = if limit == "I_nenn" {
                "löst aus"
            } else if t.quelle() && k == "I" {
                "liefert zu viel Strom"
            } else {
                "überschreitet die Grenze"
            };
            b.fehler(
                &t.id,
                format!(
                    "{} {meldung}: {} > {limit} = {max_t} ({prozent}).",
                    t.id,
                    si(wert, e)
                ),
            );
        }
    }
    if t.modell == "elko" && wert_von("U").is_some_and(|u| u < 0.0) {
        b.melde("warnung", &t.id, format!("{} ist verpolt.", t.id));
    }

    let mut out = obj!(
        "id" => &t.id,
        "modell" => &t.modell,
        "modellstufe" => g.modellstufe(),
        "grund_modellstufe" => g.grund_modellstufe(),
        "zustand" => zustand.as_ref(),
        "pins" => plan.pins(t),
        "groessen" => groessen_json,
        "auslastung" => auslastung
    );
    if !fehler {
        if let Some(ks) = g.kleinsignal(x, phase, opt) {
            out.set("kleinsignal", ks);
        }
    }
    out
}

pub fn ausfuehren(eingabe: &Json, start: Instant) -> Result<Json, String> {
    if !matches!(eingabe, Json::Objekt(_)) {
        return Err(
            "Eingabe für simulieren muss ein JSON-Objekt mit aufbau und analyse sein.".into(),
        );
    }
    let aufbau_json = eingabe.get("aufbau");
    if !matches!(aufbau_json, Json::Objekt(_)) {
        return Err("Feld „aufbau“ fehlt oder ist kein Objekt.".into());
    }
    let analyse_json = eingabe.get("analyse");
    let analyse = Analyse::lesen(analyse_json)?;
    let opt = SimOptionen::lesen(eingabe.get("optionen"))?;

    let dynamisch = matches!(analyse, Analyse::Tran(_) | Analyse::Ac(_));
    let mut b = Bericht::default();
    let (aufbau_vorbereitet, mut ersatz) = ersatz::vorbereiten(aufbau_json, &mut b);
    let (mut teile, metas_roh) = aufbau::lesen_sim(&aufbau_vorbereitet, &mut b, dynamisch)?;
    let schalt_ids: HashSet<String> = teile
        .iter()
        .zip(&metas_roh)
        .filter(|(_, m)| !m.ereignisse.is_empty())
        .map(|(t, _)| t.id.clone())
        .collect();
    let meta_map: HashMap<String, SimMeta> = teile
        .iter()
        .map(|t| t.id.clone())
        .zip(metas_roh)
        .collect();
    let (mut plan, mut pin_verbunden) =
        netz::bilden_sim(&aufbau_vorbereitet, &mut teile, &mut b, dynamisch, &schalt_ids);
    let mut metas: Vec<SimMeta> = teile
        .iter()
        .map(|t| meta_map.get(&t.id).cloned().unwrap_or_default())
        .collect();
    ersatz::expandieren(
        &mut plan,
        &mut teile,
        &mut metas,
        &mut pin_verbunden,
        &mut ersatz,
        dynamisch,
        &mut b,
    );

    let mut res = obj!(
        "ok" => true,
        "kern" => KERN_SIM_VERSION,
        "analyse" => analyse_json.clone(),
        "optionen" => opt.json(),
        "bezug" => plan.bezug()
    );

    let mut netz = match baue_netz(&plan, &teile, &metas, pin_verbunden, dynamisch) {
        Ok(n) => n,
        Err(e) => {
            b.fehler("", e);
            res.set("zustand", "fehler");
            res.set("netze", Vec::<Json>::new());
            res.set("bauteile", Vec::<Json>::new());
            res.set("nicht_simuliert", ersatz.nicht_simuliert_json());
            res.set("pruefungen", b.pruefungen);
            res.set("grundlage", b.grundlage);
            res.set("konvergenz", Konvergenz::default().json());
            res.set("dauer_ms", start.elapsed().as_secs_f64() * 1000.0);
            return Ok(res);
        }
    };

    // Hinweis für OPV/Komparator ohne angeschlossene Versorgung (RECHENWERK.md 12.6)
    for (t, g) in teile.iter().zip(&netz.geraete) {
        let ohne_vers = match g {
            Geraet::Opv(o) => !o.versorgung_verbunden,
            Geraet::Komparator(k) => !k.versorgung_verbunden,
            _ => false,
        };
        if ohne_vers {
            b.melde(
                "hinweis",
                &t.id,
                format!(
                    "{}: ohne angeschlossene Versorgung; Ausgangsstrom fließt gegen den Bezug.",
                    t.id
                ),
            );
        }
    }

    match analyse {
        Analyse::Op => {
            let mut konv = Konvergenz::default();
            let mut phasen = vec![Phase::Aus; teile.len()];
            let mut x = vec![0.0; netz.unbekannte];
            let overrides = vec![None; teile.len()];
            let mut zustand = if plan.unloesbar { "fehler" } else { "geloest" };

            if !plan.unloesbar && netz.unbekannte > 0 {
                match MnaSystem::neu(netz.unbekannte, netz.potentiale) {
                    Ok(mut mna) => {
                        let mut lu = LuReell::neu(netz.unbekannte);
                        match newton::loese_arbeitspunkt(
                            &mut netz.geraete,
                            &mut phasen,
                            &netz.gate_gueltig,
                            &mut mna,
                            &mut lu,
                            &netz.gmin_knoten,
                            &opt,
                            &x,
                            &overrides,
                            &mut konv,
                            false,
                        ) {
                            Ok(sol) => x = sol,
                            Err(e) => {
                                b.fehler("", e.grund);
                                zustand = if e.ist_singulaer {
                                    "fehler"
                                } else {
                                    "nicht_konvergiert"
                                };
                            }
                        }
                    }
                    Err(e) => {
                        b.fehler("", e);
                        zustand = "fehler";
                    }
                }
            }

            let fehler = zustand != "geloest";
            bestimme_erreichbarkeit(
                &plan,
                &teile,
                &mut netz,
                &phasen,
                ersatz.sichtbare_netze,
                fehler,
                &mut b,
            );
            if !fehler && !netz.kreise.quelle.contains(&true) {
                zustand = "keine_quelle";
            }
            res.set("zustand", zustand);

            let netze_json: Vec<Json> = plan
                .netze
                .iter()
                .enumerate()
                .take(ersatz.sichtbare_netze)
                .map(|(i, n)| {
                    let mut j = plan.grunddaten(i);
                    let best = !fehler && netz.bestimmt[i];
                    let u = best.then(|| ohne_minus_null(potential(&x, netz.knoten[n.k])));
                    j.set("spannung", u);
                    j.set("bestimmt", best);
                    j.set("text", anzeigen(u, "V"));
                    j.set("kreis", netz.kreise.nr[i] + 1);
                    j
                })
                .collect();
            res.set("netze", netze_json);

            let mut bauteile_json = vec![];
            let mut leitungen_json = vec![];
            for idx in 0..ersatz.sichtbare_teile {
                let t = &teile[idx];
                if let Some(ic) = ersatz.ist_ersatz_ic(idx) {
                    bauteile_json.push(ersatz::ic_ergebnis_op(
                        ic,
                        &teile,
                        &plan,
                        &netz,
                        &phasen,
                        &x,
                        &opt,
                        fehler,
                        &mut b,
                    ));
                    continue;
                }
                let g = &netz.geraete[idx];
                let daten = teil_ergebnis_op(
                    t,
                    idx,
                    g,
                    phasen[idx],
                    &plan,
                    &netz,
                    &x,
                    &opt,
                    fehler,
                    &mut b,
                );
                if t.leitung {
                    leitungen_json.push(daten);
                } else {
                    bauteile_json.push(daten);
                }
            }
            res.set("bauteile", bauteile_json);
            res.set("leitungen", leitungen_json);
            res.set(
                "kreise",
                ersatz::kreise_sichtbar_json(&netz.kreise, ersatz.sichtbare_netze),
            );
            res.set("konvergenz", konv.json());
        }
        Analyse::Dc {
            quelle,
            von,
            bis,
            schritt,
        } => {
            let q_idx = teile
                .iter()
                .position(|t| t.id == quelle && t.quelle())
                .ok_or_else(|| {
                    format!("Quelle „{quelle}“ nicht gefunden oder keine Spannungs-/Stromquelle.")
                })?;

            let mut werte = vec![];
            let mut k = 0usize;
            let tol = schritt.abs() * 1e-9;
            loop {
                let v = von + (k as f64) * schritt;
                let fertig = if schritt > 0.0 {
                    v > bis + tol
                } else {
                    v < bis - tol
                };
                if fertig {
                    break;
                }
                let v_clamped = if (v - bis).abs() <= tol { bis } else { v };
                werte.push(ohne_minus_null(v_clamped));
                if werte.len() > opt.max_punkte {
                    return Err(format!(
                        "DC-Durchlauf überschreitet max_punkte ({}).",
                        opt.max_punkte
                    ));
                }
                k += 1;
            }

            let mut konv = Konvergenz::default();
            let mut phasen = vec![Phase::Aus; teile.len()];
            let mut x = vec![0.0; netz.unbekannte];
            let mut overrides = vec![None; teile.len()];
            let mut zustand = if plan.unloesbar { "fehler" } else { "geloest" };

            let mut netz_reihen: Vec<Vec<Json>> = vec![vec![]; ersatz.sichtbare_netze];
            let mut groessen_reihen: Vec<Vec<(String, Vec<Json>)>> =
                vec![vec![]; teile.len()];
            let mut ic_pin_reihen: Vec<(String, Vec<Json>)> = vec![];
            for ic in &ersatz.ics {
                if ic.fehlgeschlagen.is_none() {
                    for p in &teile[ic.teil_idx].pins {
                        ic_pin_reihen.push((format!("{}.{p}", ic.id), Vec::with_capacity(werte.len())));
                    }
                }
            }
            let mut elem_reihen: Vec<(String, Vec<Json>)> = vec![];

            if !plan.unloesbar && netz.unbekannte > 0 {
                let mut mna = match MnaSystem::neu(netz.unbekannte, netz.potentiale) {
                    Ok(m) => m,
                    Err(e) => {
                        b.fehler("", e);
                        res.set("zustand", "fehler");
                        res.set("nicht_simuliert", ersatz.nicht_simuliert_json());
                        res.set("pruefungen", b.pruefungen);
                        res.set("grundlage", b.grundlage);
                        res.set("konvergenz", konv.json());
                        res.set("dauer_ms", start.elapsed().as_secs_f64() * 1000.0);
                        return Ok(res);
                    }
                };
                let mut lu = LuReell::neu(netz.unbekannte);
                let rein_linear = netz
                    .geraete
                    .iter()
                    .all(|g| !g.ist_nichtlinear() && !g.ist_lehrbuch());

                for (p_idx, &w) in werte.iter().enumerate() {
                    overrides[q_idx] = Some(w);
                    match newton::loese_arbeitspunkt(
                        &mut netz.geraete,
                        &mut phasen,
                        &netz.gate_gueltig,
                        &mut mna,
                        &mut lu,
                        &netz.gmin_knoten,
                        &opt,
                        &x,
                        &overrides,
                        &mut konv,
                        rein_linear && p_idx > 0,
                    ) {
                        Ok(sol) => {
                            x = sol;
                            for (ni, n) in plan.netze.iter().enumerate().take(ersatz.sichtbare_netze) {
                                netz_reihen[ni].push(Json::from(ohne_minus_null(potential(
                                    &x,
                                    netz.knoten[n.k],
                                ))));
                            }
                            let mut pin_pos = 0usize;
                            let mut elem_pos = 0usize;
                            for (ti, (t, g)) in teile.iter().zip(&netz.geraete).enumerate() {
                                if t.leitung {
                                    continue;
                                }
                                if let Some(ic) = ersatz.ist_ersatz_ic(ti) {
                                    if ic.fehlgeschlagen.is_some() {
                                        continue;
                                    }
                                    let pin_i =
                                        ersatz::ic_pin_stroeme_dc(ic, &teile, &netz.geraete, &x, &opt);
                                    let p_ges = ersatz::ic_leistung(ic, &teile, &netz, &x, &pin_i);
                                    if p_idx == 0 {
                                        let mut felder: Vec<(String, Vec<Json>)> = t
                                            .pins
                                            .iter()
                                            .map(|p| (format!("I_{p}"), Vec::with_capacity(werte.len())))
                                            .collect();
                                        felder.push(("P".to_string(), Vec::with_capacity(werte.len())));
                                        groessen_reihen[ti] = felder;
                                    }
                                    for (pi, &iv) in pin_i.iter().enumerate() {
                                        groessen_reihen[ti][pi].1.push(Json::from(iv));
                                        ic_pin_reihen[pin_pos].1.push(Json::from(iv));
                                        pin_pos += 1;
                                    }
                                    groessen_reihen[ti][pin_i.len()].1.push(Json::from(p_ges));
                                    continue;
                                }
                                let (_, gr) = groessen_fuer_teil(
                                    t,
                                    ti,
                                    g,
                                    phasen[ti],
                                    &plan,
                                    &netz,
                                    &x,
                                    &opt,
                                    false,
                                );
                                if p_idx == 0 {
                                    groessen_reihen[ti] = gr
                                        .iter()
                                        .map(|(k, _)| (k.as_ref().to_string(), Vec::with_capacity(werte.len())))
                                        .collect();
                                    if ersatz.ist_element(ti) {
                                        for (k, _) in &gr {
                                            elem_reihen.push((
                                                format!("{}.{k}", t.id),
                                                Vec::with_capacity(werte.len()),
                                            ));
                                        }
                                    }
                                }
                                for ((_, reihe), (_, val)) in
                                    groessen_reihen[ti].iter_mut().zip(&gr)
                                {
                                    reihe.push(Json::from(*val));
                                }
                                if ersatz.ist_element(ti) {
                                    for (_, val) in &gr {
                                        elem_reihen[elem_pos].1.push(Json::from(*val));
                                        elem_pos += 1;
                                    }
                                }
                            }
                        }
                        Err(e) => {
                            b.fehler(
                                &quelle,
                                format!("DC-Durchlauf bei {quelle} = {}: {}", si(w, ""), e.grund),
                            );
                            zustand = if e.ist_singulaer {
                                "fehler"
                            } else {
                                "nicht_konvergiert"
                            };
                            break;
                        }
                    }
                }
            }

            let netzliste: Vec<Json> = (0..ersatz.sichtbare_netze)
                .map(|i| plan.grunddaten(i))
                .collect();
            let netze_obj = Json::Objekt(
                netz_reihen
                    .into_iter()
                    .enumerate()
                    .map(|(i, r)| (format!("N{i}"), Json::Liste(r)))
                    .collect(),
            );
            let groessen_obj = Json::Objekt(
                teile
                    .iter()
                    .enumerate()
                    .filter(|(_, t)| !t.leitung)
                    .map(|(ti, t)| {
                        let felder = groessen_reihen[ti]
                            .iter()
                            .map(|(name, werte)| (name.clone(), Json::Liste(werte.clone())))
                            .collect();
                        (t.id.clone(), Json::Objekt(felder))
                    })
                    .collect(),
            );
            let stroeme_obj = Json::Objekt(
                ic_pin_reihen
                    .into_iter()
                    .map(|(k, r)| (k, Json::Liste(r)))
                    .collect(),
            );
            let elemente_obj = Json::Objekt(
                elem_reihen
                    .into_iter()
                    .map(|(k, r)| (k, Json::Liste(r)))
                    .collect(),
            );
            let bauteile_meta: Vec<Json> = (0..ersatz.sichtbare_teile)
                .filter(|&ti| !teile[ti].leitung)
                .map(|ti| {
                    if let Some(ic) = ersatz.ist_ersatz_ic(ti) {
                        ersatz::ic_bauteil_meta(ic, &teile, &netz.geraete, &plan)
                    } else {
                        let t = &teile[ti];
                        let g = &netz.geraete[ti];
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

            res.set("zustand", zustand);
            res.set("quelle", quelle);
            res.set("werte", werte);
            res.set("netzliste", netzliste);
            res.set("netze", netze_obj);
            res.set("stroeme", stroeme_obj);
            res.set("elemente", elemente_obj);
            res.set("bauteile", bauteile_meta);
            res.set("groessen", groessen_obj);
            res.set("konvergenz", konv.json());
        }
        Analyse::Tran(cfg) => {
            let tran_res = zeit::ausfuehren(&plan, &teile, &metas, &netz, &ersatz, &cfg, &opt, &mut b)?;
            for (k, v) in tran_res.felder() {
                res.set(k, v.clone());
            }
        }
        Analyse::Ac(cfg) => {
            let ac_res = ac::ausfuehren(&plan, &teile, &metas, &netz, &ersatz, &cfg, &opt, &mut b)?;
            for (k, v) in ac_res.felder() {
                res.set(k, v.clone());
            }
        }
    }

    res.set("nicht_simuliert", ersatz.nicht_simuliert_json());
    res.set("pruefungen", b.pruefungen);
    res.set("grundlage", b.grundlage);
    res.set("dauer_ms", start.elapsed().as_secs_f64() * 1000.0);
    Ok(res)
}

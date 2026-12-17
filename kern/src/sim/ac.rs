use crate::aufbau::{Bericht, SimMeta, Teil};
use crate::format::si;
use crate::json::{obj, Json};
use crate::modelle::Phase;
use crate::netz::Plan;
use crate::sim::ersatz::{self, ErsatzPlan};
use crate::sim::geraete::lehrbuch::LehrbuchArt;
use crate::sim::geraete::linear::{LinearArt, PotiTeil};
use crate::sim::geraete::Geraet;
use crate::sim::lu::{Komplex, LuKomplex, LuReell};
use crate::sim::mna::{
    potential_komplex, GeraeteStempel, MnaKomplex, MnaSystem, SimOptionen,
};
use crate::sim::newton;
use crate::sim::quellen::Signal;
use crate::sim::{ohne_minus_null, GebautesNetz, Konvergenz};
use std::f64::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AcVerlauf {
    Dekadisch(usize),
    Linear(usize),
}

#[derive(Clone, Debug)]
pub struct AcConfig {
    pub quelle: String,
    pub f_start: f64,
    pub f_stop: f64,
    pub verlauf: AcVerlauf,
}

impl AcConfig {
    pub fn frequenzen(&self, max_punkte: usize) -> Result<Vec<f64>, String> {
        match self.verlauf {
            AcVerlauf::Dekadisch(n_dec) => {
                if self.f_start <= 0.0 {
                    return Err("analyse.f_start muss bei dekadischem Verlauf > 0 sein.".into());
                }
                if (self.f_stop - self.f_start).abs() <= 1e-15 * self.f_start {
                    return Ok(vec![self.f_start]);
                }
                let mut freqs = vec![];
                let mut k = 0usize;
                loop {
                    let f = self.f_start * 10.0_f64.powf((k as f64) / (n_dec as f64));
                    if f >= self.f_stop * (1.0 - 1e-9) {
                        freqs.push(self.f_stop);
                        break;
                    }
                    freqs.push(f);
                    if freqs.len() > max_punkte {
                        return Err(format!(
                            "AC-Durchlauf überschreitet max_punkte ({max_punkte})."
                        ));
                    }
                    k += 1;
                }
                if freqs.len() > max_punkte {
                    return Err(format!(
                        "AC-Durchlauf überschreitet max_punkte ({max_punkte})."
                    ));
                }
                Ok(freqs)
            }
            AcVerlauf::Linear(punkte) => {
                if self.f_start < 0.0 {
                    return Err("analyse.f_start darf nicht negativ sein.".into());
                }
                if punkte == 0 {
                    return Err("analyse.punkte muss >= 1 sein.".into());
                }
                if punkte > max_punkte {
                    return Err(format!(
                        "AC-Durchlauf überschreitet max_punkte ({max_punkte})."
                    ));
                }
                if punkte == 1 || (self.f_stop - self.f_start).abs() <= 1e-15 * self.f_stop.max(1.0)
                {
                    return Ok(vec![self.f_start]);
                }
                let mut freqs = Vec::with_capacity(punkte);
                let df = (self.f_stop - self.f_start) / ((punkte - 1) as f64);
                for k in 0..punkte {
                    let f = if k + 1 == punkte {
                        self.f_stop
                    } else {
                        self.f_start + (k as f64) * df
                    };
                    freqs.push(ohne_minus_null(f));
                }
                Ok(freqs)
            }
        }
    }
}

struct AcKanal {
    schluessel: String,
    teil_idx: usize,
    pin_idx: Option<usize>,
    ic_pin: Option<(usize, usize)>,
}

struct AcElemKanal {
    schluessel: String,
    teil_idx: usize,
    wert_idx: usize,
}

struct AcReihe {
    betrag: Vec<f64>,
    phase_grad: Vec<f64>,
    letzte_phase: Option<f64>,
}

impl AcReihe {
    fn neu(kap: usize) -> Self {
        Self {
            betrag: Vec::with_capacity(kap),
            phase_grad: Vec::with_capacity(kap),
            letzte_phase: None,
        }
    }

    fn push(&mut self, z: Komplex) {
        let mag = ohne_minus_null(z.abs());
        let ph = if mag <= 1e-30 {
            0.0
        } else {
            let mut p = z.arg_grad();
            if let Some(prev) = self.letzte_phase {
                while p - prev > 180.0 {
                    p -= 360.0;
                }
                while p - prev < -180.0 {
                    p += 360.0;
                }
            }
            self.letzte_phase = Some(p);
            ohne_minus_null(p)
        };
        self.betrag.push(mag);
        self.phase_grad.push(ph);
    }

    fn json(self) -> Json {
        obj!(
            "betrag" => self.betrag,
            "phase_grad" => self.phase_grad
        )
    }
}

fn ac_pin_stroeme(
    g: &Geraet,
    phase: Phase,
    x_op: &[f64],
    xc: &[Komplex],
    omega: f64,
    opt: &SimOptionen,
    ac_err: Option<Komplex>,
) -> Vec<Komplex> {
    let v = |k| potential_komplex(xc, k);
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::Widerstand { a, b, r } => {
                vec![(v(*a) - v(*b)) * Komplex::reell(1.0 / *r)]
            }
            LinearArt::IdealerZweig { zweig, .. } | LinearArt::Spule { zweig, .. } => {
                vec![zweig.map_or(Komplex::NULL, |z| xc[z])]
            }
            LinearArt::Spannungsquelle { zweig, .. } => vec![-xc[*zweig]],
            LinearArt::Stromquelle { .. } => vec![ac_err.unwrap_or(Komplex::NULL)],
            LinearArt::Kondensator {
                innen,
                b,
                c,
                r_leck,
                ..
            } => {
                let g_l = r_leck.map_or(0.0, |rl| 1.0 / rl);
                let b_c = c.map_or(0.0, |cv| omega * cv);
                vec![(v(*innen) - v(*b)) * Komplex::neu(g_l, b_c)]
            }
            LinearArt::Potentiometer {
                a,
                s,
                e,
                as_teil,
                se_teil,
            } => {
                let ia = match as_teil {
                    PotiTeil::Ohm(r) => (v(*a) - v(*s)) * Komplex::reell(1.0 / *r),
                    PotiTeil::Ideal(z) => z.map_or(Komplex::NULL, |idx| xc[idx]),
                };
                let ib = match se_teil {
                    PotiTeil::Ohm(r) => (v(*s) - v(*e)) * Komplex::reell(1.0 / *r),
                    PotiTeil::Ideal(z) => z.map_or(Komplex::NULL, |idx| xc[idx]),
                };
                vec![ia, ib - ia, -ib]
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
                    vec![Komplex::NULL]
                } else if let Some(z) = *zweig {
                    vec![xc[z]]
                } else {
                    let ziel = if *zustand == 2 { c.unwrap_or(*b) } else { *b };
                    vec![(v(*a) - v(ziel)) * Komplex::reell(1.0 / *r_on)]
                }
            }
            LinearArt::Offen | LinearArt::Verbinder | LinearArt::NichtGerechnet => {
                vec![Komplex::NULL]
            }
        },
        Geraet::Diode(d) => {
            let vd = d.vd_aus_x(x_op);
            let aw = d.auswerten(vd, opt);
            let y = Komplex::neu(aw.gd, omega * (aw.c_j + aw.c_d));
            vec![(v(d.a_int) - v(d.k)) * y]
        }
        Geraet::Bjt(b) => {
            let (vbe_op, vbc_op) = b.spannungen_aus_x(x_op);
            let aw = b.auswerten(vbe_op, vbc_op, opt);
            let u_be = v(b.b_int) - v(b.e_int);
            let u_bc = v(b.b_int) - v(b.c_int);
            let i_be = u_be * Komplex::neu(aw.g_pi, omega * aw.c_be)
                + u_bc * Komplex::neu(0.0, omega * aw.c_be_bc);
            let i_bc = u_bc * Komplex::neu(aw.g_mu, omega * aw.c_bc);
            let i_ct = u_be * Komplex::reell(aw.d_ict_dvbe) + u_bc * Komplex::reell(aw.d_ict_dvbc);
            let ib = i_be + i_bc;
            let ic = i_ct - i_bc;
            let ie = -ib - ic;
            vec![ib, ic, ie]
        }
        Geraet::Mos(m) => {
            let (vgs_op, vds_op) = m.spannungen_aus_x(x_op);
            let aw = m.auswerten(vgs_op, vds_op, opt);
            let u_gs = v(m.g) - v(m.s_int);
            let u_gd = v(m.g) - v(m.d_int);
            let u_ds = v(m.d_int) - v(m.s_int);
            let i_gs = u_gs * Komplex::neu(0.0, omega * m.cgso);
            let i_gd = u_gd * Komplex::neu(0.0, omega * m.cgdo);
            let i_ch = if aw.modus >= 0.0 {
                u_gs * Komplex::reell(aw.gm) + u_ds * Komplex::neu(aw.gds, omega * m.cbd)
            } else {
                u_gd * Komplex::reell(-aw.gm) + u_ds * Komplex::neu(aw.gds, omega * m.cbd)
            };
            let ig = i_gs + i_gd;
            let id = i_ch - i_gd;
            let is = -ig - id;
            vec![ig, id, is]
        }
        Geraet::Opv(o) => vec![-xc[o.zweig_aus]],
        Geraet::Komparator(k) => {
            let (ud_op, uce_op) = k.spannungen_aus_x(x_op);
            let aw = k.auswerten(ud_op, uce_op, opt);
            let u_d = v(k.plus) - v(k.minus);
            let u_ce = v(k.aus) - v(k.v_ref());
            vec![u_d * Komplex::reell(aw.gm_d) + u_ce * Komplex::reell(aw.g_ce)]
        }
        Geraet::Optokoppler(ok) => {
            let (vd_op, uce_op) = ok.spannungen_aus_x(x_op);
            let aw = ok.auswerten(vd_op, uce_op, opt);
            let u_d = v(ok.a_int) - v(ok.k);
            let u_ce = v(ok.c) - v(ok.e);
            let i_led = u_d * Komplex::neu(aw.gd, omega * (aw.c_j + aw.c_d));
            let i_c = u_d * Komplex::reell(aw.gm)
                + u_ce * Komplex::neu(aw.gce, omega * ok.c_ce);
            vec![i_led, i_c]
        }
        Geraet::Logik(lg) => lg.ac_pin_stroeme(x_op, xc, omega),
        Geraet::Kippstufe(ks) => ks.ac_pin_stroeme(x_op, xc, omega),
        Geraet::Zaehler(z) => z.ac_pin_stroeme(x_op, xc, omega),
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { zweig, .. } => vec![xc[*zweig]],
            LehrbuchArt::Bipolar {
                zweig_b, zweig_c, ..
            } => {
                let ib = xc[*zweig_b];
                let ic = xc[*zweig_c];
                vec![ib, ic, -ib - ic]
            }
            LehrbuchArt::Mos {
                d,
                s,
                r_on,
                zweig_ideal,
                ..
            } => {
                let id = if phase != Phase::An {
                    Komplex::NULL
                } else if let Some(z) = *zweig_ideal {
                    xc[z]
                } else {
                    (v(*d) - v(*s)) * Komplex::reell(1.0 / *r_on)
                };
                vec![Komplex::NULL, id, -id]
            }
        },
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ausfuehren(
    plan: &Plan,
    teile: &[Teil],
    metas: &[SimMeta],
    netz: &GebautesNetz,
    ersatz: &ErsatzPlan,
    cfg: &AcConfig,
    opt: &SimOptionen,
    b: &mut Bericht,
) -> Result<Json, String> {
    let q_idx = teile
        .iter()
        .position(|t| t.id == cfg.quelle && t.quelle())
        .ok_or_else(|| {
            format!(
                "Quelle „{}“ nicht gefunden oder keine Spannungs-/Stromquelle.",
                cfg.quelle
            )
        })?;
    let frequenzen = cfg.frequenzen(opt.max_punkte)?;

    // Gleichstromwerte für den Arbeitspunkt und AC-Erregungszeiger aus `signal` lesen
    let mut dc_overrides: Vec<Option<f64>> = vec![None; teile.len()];
    let mut erregung = Komplex::EINS;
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
            let sig = Signal::lesen(basis, meta.signal.as_ref())?;
            if meta.signal.is_some() {
                dc_overrides[i] = Some(sig.wert(0.0, true));
            }
            if i == q_idx {
                erregung = sig.ac_phasor();
            }
        }
    }

    let mut konv = Konvergenz::default();
    let netzliste: Vec<Json> = (0..ersatz.sichtbare_netze)
        .map(|i| plan.grunddaten(i))
        .collect();
    let bauteile_meta: Vec<Json> = (0..ersatz.sichtbare_teile)
        .filter(|&ti| !teile[ti].leitung)
        .map(|ti| {
            if let Some(ic) = ersatz.ist_ersatz_ic(ti) {
                ersatz::ic_bauteil_meta(ic, teile, &netz.geraete, plan)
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

    let fehler_aus = |zustand: &str, konv: &Konvergenz| {
        obj!(
            "zustand" => zustand,
            "frequenz" => Vec::<f64>::new(),
            "netzliste" => netzliste.clone(),
            "netze" => obj!(),
            "stroeme" => obj!(),
            "elemente" => obj!(),
            "bauteile" => bauteile_meta.clone(),
            "konvergenz" => konv.json()
        )
    };

    if plan.unloesbar {
        return Ok(fehler_aus("fehler", &konv));
    }

    // 1. DC-Arbeitspunkt berechnen (für Linearisierung nichtlinearer Bauteile)
    let mut geraete = netz.geraete.clone();
    let mut phasen = vec![Phase::Aus; teile.len()];
    let mut x_op = vec![0.0; netz.unbekannte];
    if netz.unbekannte > 0 {
        let mut mna_dc = match MnaSystem::neu(netz.unbekannte, netz.potentiale) {
            Ok(m) => m,
            Err(e) => {
                b.fehler("", e);
                return Ok(fehler_aus("fehler", &konv));
            }
        };
        let mut lu_dc = LuReell::neu(netz.unbekannte);
        match newton::loese_arbeitspunkt(
            &mut geraete,
            &mut phasen,
            &netz.gate_gueltig,
            &mut mna_dc,
            &mut lu_dc,
            &netz.gmin_knoten,
            opt,
            &x_op,
            &dc_overrides,
            &mut konv,
            false,
        ) {
            Ok(sol) => x_op = sol,
            Err(e) => {
                b.fehler("", format!("Arbeitspunkt vor AC-Analyse: {}", e.grund));
                return Ok(fehler_aus(
                    if e.ist_singulaer {
                        "fehler"
                    } else {
                        "nicht_konvergiert"
                    },
                    &konv,
                ));
            }
        }
    }

    // Strom- und Elementkanäle aufbauen
    let mut kanaele = vec![];
    let mut elem_kanaele = vec![];
    for ti in 0..ersatz.sichtbare_teile {
        let t = &teile[ti];
        let g = &netz.geraete[ti];
        if t.leitung {
            continue;
        }
        if let Some(&ic_idx) = ersatz.ic_nach_teil.get(&ti) {
            let ic = &ersatz.ics[ic_idx];
            if ic.fehlgeschlagen.is_none() {
                for (pi, pname) in t.pins.iter().enumerate() {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{pname}", ic.id),
                        teil_idx: ti,
                        pin_idx: None,
                        ic_pin: Some((ic_idx, pi)),
                    });
                }
                for el in &ic.elemente {
                    let et = &teile[el.teil_idx];
                    let eg = &netz.geraete[el.teil_idx];
                    for (wi, gname) in ersatz::elem_ac_namen(et, eg).iter().enumerate() {
                        elem_kanaele.push(AcElemKanal {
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
        match g {
            Geraet::Linear(lg) if matches!(lg.art, LinearArt::Potentiometer { .. }) => {
                for (pi, p) in ["A", "S", "E"].iter().enumerate() {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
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
                for (pi, p) in ["B", "C", "E"].iter().enumerate() {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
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
                for (pi, p) in ["G", "D", "S"].iter().enumerate() {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Opv(_) | Geraet::Komparator(_) => {
                kanaele.push(AcKanal {
                    schluessel: format!("{}.aus", t.id),
                    teil_idx: ti,
                    pin_idx: Some(0),
                    ic_pin: None,
                });
            }
            Geraet::Optokoppler(_) => {
                for (pi, p) in ["A", "C"].iter().enumerate() {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Logik(lg) => {
                let mut namen = vec!["Y".to_string(), "VDD".to_string(), "VSS".to_string()];
                namen.extend(lg.eingang_namen.iter().cloned());
                for (pi, p) in namen.into_iter().enumerate() {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Kippstufe(_) => {
                for (pi, p) in crate::sim::geraete::kippstufe::KIPPSTUFE_PINS
                    .iter()
                    .enumerate()
                {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            Geraet::Zaehler(_) => {
                for (pi, p) in crate::sim::geraete::zaehler::ZAEHLER_PINS
                    .iter()
                    .enumerate()
                {
                    kanaele.push(AcKanal {
                        schluessel: format!("{}.{p}", t.id),
                        teil_idx: ti,
                        pin_idx: Some(pi),
                        ic_pin: None,
                    });
                }
            }
            _ => {
                kanaele.push(AcKanal {
                    schluessel: t.id.clone(),
                    teil_idx: ti,
                    pin_idx: None,
                    ic_pin: None,
                });
            }
        }
    }

    // 2. Komplexe MNA für jede Frequenz lösen
    let mut mna_c = match MnaKomplex::neu(netz.unbekannte, netz.potentiale) {
        Ok(m) => m,
        Err(e) => {
            b.fehler("", e);
            return Ok(fehler_aus("fehler", &konv));
        }
    };
    let mut lu_c = LuKomplex::neu(netz.unbekannte);

    let n_f = frequenzen.len();
    let mut netz_reihen: Vec<AcReihe> = (0..ersatz.sichtbare_netze)
        .map(|_| AcReihe::neu(n_f))
        .collect();
    let mut strom_reihen: Vec<AcReihe> = (0..kanaele.len()).map(|_| AcReihe::neu(n_f)).collect();
    let mut elem_reihen: Vec<AcReihe> = (0..elem_kanaele.len()).map(|_| AcReihe::neu(n_f)).collect();

    for &f in &frequenzen {
        let omega = 2.0 * PI * f;
        mna_c.leeren();
        for &k in &netz.gmin_knoten {
            mna_c.add_a(k, k, Komplex::reell(opt.gmin));
        }
        for (i, g) in geraete.iter().enumerate() {
            let ac_err = if i == q_idx { Some(erregung) } else { None };
            match g {
                Geraet::Lehrbuch(lb) => lb.stempel_ac_phase(phasen[i], &mut mna_c),
                _ => g.stempel_ac(&x_op, omega, &mut mna_c, opt, ac_err),
            }
        }

        let xc = match lu_c.zerlegen_und_loesen(&mna_c.a, &mna_c.b) {
            Ok(v) => v,
            Err(e) => {
                b.fehler("", format!("AC-Analyse bei f = {}: {e}", si(f, "Hz")));
                return Ok(fehler_aus("fehler", &konv));
            }
        };

        for (ni, n) in plan.netze.iter().enumerate().take(ersatz.sichtbare_netze) {
            netz_reihen[ni].push(potential_komplex(&xc, netz.knoten[n.k]));
        }

        // Komplexe IC-Pinströme und Elementgrößen je Frequenz
        let mut ic_pin_ac: Vec<Vec<Komplex>> = Vec::with_capacity(ersatz.ics.len());
        let mut elem_ac_cache: std::collections::HashMap<usize, Vec<Komplex>> =
            std::collections::HashMap::new();
        for ic in &ersatz.ics {
            let mut sum = vec![Komplex::NULL; teile[ic.teil_idx].pins.len()];
            if ic.fehlgeschlagen.is_none() {
                for el in &ic.elemente {
                    let s = ersatz::pin_stroeme_ac(
                        &teile[el.teil_idx],
                        &netz.geraete[el.teil_idx],
                        phasen[el.teil_idx],
                        &x_op,
                        &xc,
                        omega,
                        opt,
                        None,
                    );
                    for (pi, ic_p) in el.pin_zu_ic.iter().enumerate() {
                        if let Some(p_idx) = *ic_p {
                            if let Some(&val) = s.get(pi) {
                                sum[p_idx] += val;
                            }
                        }
                    }
                    let ew = ersatz::elem_ac_werte(
                        &teile[el.teil_idx],
                        &netz.geraete[el.teil_idx],
                        &s,
                        netz,
                        &xc,
                    );
                    elem_ac_cache.insert(el.teil_idx, ew);
                }
            }
            ic_pin_ac.push(sum);
        }

        let mut cache_ti: Option<(usize, Vec<Komplex>)> = None;
        for (ki, k) in kanaele.iter().enumerate() {
            if let Some((ic_idx, ic_pin_idx)) = k.ic_pin {
                let z = ic_pin_ac[ic_idx]
                    .get(ic_pin_idx)
                    .copied()
                    .unwrap_or(Komplex::NULL);
                strom_reihen[ki].push(z);
                continue;
            }
            let stroeme = match &cache_ti {
                Some((prev_ti, vec_s)) if *prev_ti == k.teil_idx => vec_s,
                _ => {
                    let ac_err = if k.teil_idx == q_idx {
                        Some(erregung)
                    } else {
                        None
                    };
                    let s = ac_pin_stroeme(
                        &geraete[k.teil_idx],
                        phasen[k.teil_idx],
                        &x_op,
                        &xc,
                        omega,
                        opt,
                        ac_err,
                    );
                    cache_ti = Some((k.teil_idx, s));
                    &cache_ti.as_ref().unwrap().1
                }
            };
            let z = k
                .pin_idx
                .map_or_else(|| stroeme.first().copied().unwrap_or(Komplex::NULL), |pi| {
                    stroeme.get(pi).copied().unwrap_or(Komplex::NULL)
                });
            strom_reihen[ki].push(z);
        }
        for (ei, ek) in elem_kanaele.iter().enumerate() {
            let z = elem_ac_cache
                .get(&ek.teil_idx)
                .and_then(|v| v.get(ek.wert_idx))
                .copied()
                .unwrap_or(Komplex::NULL);
            elem_reihen[ei].push(z);
        }
    }

    let netze_obj = Json::Objekt(
        netz_reihen
            .into_iter()
            .enumerate()
            .map(|(i, r)| (format!("N{i}"), r.json()))
            .collect(),
    );
    let stroeme_obj = Json::Objekt(
        kanaele
            .iter()
            .zip(strom_reihen)
            .map(|(k, r)| (k.schluessel.clone(), r.json()))
            .collect(),
    );
    let elemente_obj = Json::Objekt(
        elem_kanaele
            .iter()
            .zip(elem_reihen)
            .map(|(k, r)| (k.schluessel.clone(), r.json()))
            .collect(),
    );

    Ok(obj!(
        "zustand" => "geloest",
        "frequenz" => frequenzen,
        "netzliste" => netzliste,
        "netze" => netze_obj,
        "stroeme" => stroeme_obj,
        "elemente" => elemente_obj,
        "bauteile" => bauteile_meta,
        "konvergenz" => konv.json()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frequenzraster_dekadisch_und_linear() {
        let cfg_d = AcConfig {
            quelle: "B1".into(),
            f_start: 10.0,
            f_stop: 1000.0,
            verlauf: AcVerlauf::Dekadisch(10),
        };
        let fd = cfg_d.frequenzen(1000).unwrap();
        assert_eq!(fd.len(), 21); // 2 Dekaden * 10 + 1
        assert!((fd[0] - 10.0).abs() < 1e-12);
        assert!((fd[10] - 100.0).abs() < 1e-9);
        assert!((fd[20] - 1000.0).abs() < 1e-9);

        let cfg_l = AcConfig {
            quelle: "B1".into(),
            f_start: 100.0,
            f_stop: 500.0,
            verlauf: AcVerlauf::Linear(5),
        };
        let fl = cfg_l.frequenzen(100).unwrap();
        assert_eq!(fl, vec![100.0, 200.0, 300.0, 400.0, 500.0]);

        // max_punkte-Überschreitung meldet Fehler
        assert!(cfg_d.frequenzen(5).is_err());
    }
}

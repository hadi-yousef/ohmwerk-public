use crate::modelle::Phase;
use crate::sim::geraete::bjt::BjtAuswertung;
use crate::sim::geraete::diode::DiodeAuswertung;
use crate::sim::geraete::mos::MosAuswertung;
use crate::sim::geraete::optokoppler::OptokopplerAuswertung;
use crate::sim::geraete::opv::{KomparatorAuswertung, OpvAuswertung};
use crate::sim::geraete::Geraet;
use crate::sim::lu::LuReell;
use crate::sim::mna::{GeraeteStempel, Knoten, MnaSystem, SimOptionen};
use crate::sim::Konvergenz;
use std::collections::HashSet;

/// SPICE2/3 DEVpnjlim (Nagel 1975; Quarles 1985; Sperrbegrenzung nach Gillespie 2000):
/// Begrenzt Spannungsänderungen an einem pn-Übergang in Vorwärts- und Sperrrichtung.
pub fn pnjlim(mut vnew: f64, vold: f64, vt: f64, vcrit: f64) -> (f64, bool) {
    if vnew > vcrit && (vnew - vold).abs() > 2.0 * vt {
        if vold > 0.0 {
            let arg = 1.0 + (vnew - vold) / vt;
            if arg > 0.0 {
                vnew = vold + vt * arg.ln();
            } else {
                vnew = vcrit;
            }
        } else {
            vnew = vt * (vnew / vt).ln();
        }
        (vnew, true)
    } else if vnew < 0.0 {
        let arg = if vold > 0.0 {
            -vold - 1.0
        } else {
            2.0 * vold - 1.0
        };
        if vnew < arg {
            (arg, true)
        } else {
            (vnew, false)
        }
    } else {
        (vnew, false)
    }
}

/// pn-Spannungsbegrenzung in Vorwärts- und Sperrrichtung sowie mit Spiegelung um −BV im Durchbruch
/// (ngspice dioload.c).
pub fn pnjlim_mit_bv(
    vnew: f64,
    vold: f64,
    vt: f64,
    vcrit: f64,
    bv: Option<(f64, f64)>,
) -> (f64, bool) {
    if let Some((bv_val, ibv)) = bv {
        if vnew < 0.0_f64.min(-bv_val + 10.0 * vt) {
            let vcrit_r = (vt * (vt / (std::f64::consts::SQRT_2 * ibv.max(1e-18))).ln()).max(0.0);
            let u_new = -(vnew + bv_val);
            let u_old = -(vold + bv_val);
            let (u_lim, beg) = pnjlim(u_new, u_old, vt, vcrit_r);
            return (-bv_val - u_lim, beg);
        }
    }
    pnjlim(vnew, vold, vt, vcrit)
}

/// SPICE2/3 DEVfetlim: Begrenzung der Gate-Source-Spannung eines MOSFET.
pub fn fetlim(mut vnew: f64, vold: f64, vto: f64) -> (f64, bool) {
    let vtsthi = (2.0 * (vold - vto)).abs() + 2.0;
    let vtstlo = 0.5 * vtsthi + 2.0;
    let vtox = vto + 3.5;
    let delv = vnew - vold;
    let mut begrenzt = false;

    if vold >= vto {
        if vold >= vtox {
            if delv <= 0.0 {
                if vnew >= vtox {
                    if -delv > vtstlo {
                        vnew = vold - vtstlo;
                        begrenzt = true;
                    }
                } else {
                    let lim = vto + 2.0;
                    if vnew < lim {
                        vnew = lim;
                        begrenzt = true;
                    }
                }
            } else if delv >= vtsthi {
                vnew = vold + vtsthi;
                begrenzt = true;
            }
        } else if delv <= 0.0 {
            let lim = vto - 0.5;
            if vnew < lim {
                vnew = lim;
                begrenzt = true;
            }
        } else {
            let lim = vto + 4.0;
            if vnew > lim {
                vnew = lim;
                begrenzt = true;
            }
        }
    } else if delv <= 0.0 {
        if -delv > vtsthi {
            vnew = vold - vtsthi;
            begrenzt = true;
        }
    } else {
        let vtemp = vto + 0.5;
        if vnew <= vtemp {
            if delv > vtstlo {
                vnew = vold + vtstlo;
                begrenzt = true;
            }
        } else {
            vnew = vtemp;
            begrenzt = true;
        }
    }
    (vnew, begrenzt)
}

/// Aktuelle Arbeitspunktspannungen eines nichtlinearen Bauteils im Newton-Verfahren.
#[derive(Clone, Copy, Debug)]
pub enum Arbeitspunkt {
    Keine,
    Diode(f64),
    Bjt(f64, f64),
    Mos(f64, f64),
    Opv { ud: f64, vp: f64, vvp: f64, vvm: f64, i_z: f64 },
    Komparator { ud: f64, uce: f64 },
    Optokoppler { vd: f64, uce: f64 },
}

#[derive(Clone, Copy, Debug)]
enum LetzteAuswertung {
    Keine,
    Diode { vd: f64, aw: DiodeAuswertung },
    Bjt { vbe: f64, vbc: f64, aw: BjtAuswertung },
    Mos { vgs: f64, vds: f64, aw: MosAuswertung },
    Opv { ud: f64, vp: f64, vvp: f64, vvm: f64, i_z: f64, aw: OpvAuswertung },
    Komparator { ud: f64, uce: f64, aw: KomparatorAuswertung },
    Optokoppler { vd: f64, uce: f64, aw: OptokopplerAuswertung },
}

pub fn arbeitspunkte_aus_x(geraete: &[Geraet], x: &[f64]) -> Vec<Arbeitspunkt> {
    geraete
        .iter()
        .map(|g| match g {
            Geraet::Diode(d) => Arbeitspunkt::Diode(d.vd_aus_x(x)),
            Geraet::Bjt(b) => {
                let (vbe, vbc) = b.spannungen_aus_x(x);
                Arbeitspunkt::Bjt(vbe, vbc)
            }
            Geraet::Mos(m) => {
                let (vgs, vds) = m.spannungen_aus_x(x);
                Arbeitspunkt::Mos(vgs, vds)
            }
            Geraet::Opv(o) => {
                let (ud, vp, vvp, vvm, i_z) = o.spannungen_aus_x(x);
                Arbeitspunkt::Opv { ud, vp, vvp, vvm, i_z }
            }
            Geraet::Komparator(k) => {
                let (ud, uce) = k.spannungen_aus_x(x);
                Arbeitspunkt::Komparator { ud, uce }
            }
            Geraet::Optokoppler(ok) => {
                let (vd, uce) = ok.spannungen_aus_x(x);
                Arbeitspunkt::Optokoppler { vd, uce }
            }
            _ => Arbeitspunkt::Keine,
        })
        .collect()
}

pub struct NewtonErgebnis {
    pub x: Vec<f64>,
    pub schritte: usize,
}

#[derive(Clone, Debug)]
pub struct NewtonFehler {
    pub grund: String,
    pub ist_singulaer: bool,
    pub ist_astabil: bool,
}

/// Ein einzelner Newton-Raphson-Lauf für feste Lehrbuch-Phasen, festes gmin_extra und quelle_faktor.
#[allow(clippy::too_many_arguments)]
pub fn newton_lauf<F>(
    geraete: &[Geraet],
    phasen: &[Phase],
    mna: &mut MnaSystem,
    lu: &mut LuReell,
    gmin_knoten: &[Knoten],
    opt: &SimOptionen,
    x_start: &[f64],
    max_iter: usize,
    gmin_extra: f64,
    quelle_faktor: f64,
    quelle_overrides: &[Option<f64>],
    matrix_konstant_erlaubt: bool,
    mut extra_stempel: F,
) -> Result<NewtonErgebnis, NewtonFehler>
where
    F: FnMut(&[f64], &[Arbeitspunkt], &mut MnaSystem),
{
    let n = mna.n;
    if n == 0 {
        return Ok(NewtonErgebnis {
            x: vec![],
            schritte: 0,
        });
    }

    let hat_nichtlinear = geraete.iter().any(|g| g.ist_nichtlinear());

    // Rein linearer Schnellpfad mit LU-Wiederverwendung
    if !hat_nichtlinear {
        if matrix_konstant_erlaubt && lu.ist_gueltig() {
            mna.rhs_leeren();
            for (i, g) in geraete.iter().enumerate() {
                g.stempel_dc_nur_rhs(mna, quelle_faktor, quelle_overrides[i]);
            }
            extra_stempel(x_start, &[], mna);
            let x = lu.loesen(&mna.b).map_err(|e| NewtonFehler {
                grund: e.into(),
                ist_singulaer: true,
                ist_astabil: false,
            })?;
            return Ok(NewtonErgebnis { x, schritte: 1 });
        }
        mna.leeren();
        for &k in gmin_knoten {
            mna.add_a(k, k, opt.gmin);
        }
        if gmin_extra > 0.0 {
            for idx in 0..mna.potentiale {
                mna.add_a(Some(idx), Some(idx), gmin_extra);
            }
        }
        for (i, g) in geraete.iter().enumerate() {
            match g {
                Geraet::Lehrbuch(l) => l.stempel_phase(phasen[i], x_start, mna),
                _ => g.stempel_dc(x_start, mna, opt, quelle_faktor, quelle_overrides[i]),
            }
        }
        extra_stempel(x_start, &[], mna);
        let x = lu.zerlegen_und_loesen(&mna.a, &mna.b).map_err(|e| NewtonFehler {
            grund: e.into(),
            ist_singulaer: true,
            ist_astabil: false,
        })?;
        return Ok(NewtonErgebnis { x, schritte: 1 });
    }

    // Nichtlineare Newton-Raphson-Iteration nach SPICE2 (Nagel 1975) + KCL-Residuumsprüfung
    let mut x_alt = x_start.to_vec();
    let mut arbeit = arbeitspunkte_aus_x(geraete, &x_alt);
    let mut letzte = vec![LetzteAuswertung::Keine; geraete.len()];
    let mut mna_vorbereitet = false;
    let mut letzte_verletzungen: Vec<(usize, f64)> = Vec::new();

    let mut stempel_alles =
        |xv: &[f64], arb: &[Arbeitspunkt], letz: &mut [LetzteAuswertung], m: &mut MnaSystem| {
            m.leeren();
            for &k in gmin_knoten {
                m.add_a(k, k, opt.gmin);
                if let Some(idx) = k {
                    m.add_skala(k, opt.gmin * xv[idx]);
                }
            }
            if gmin_extra > 0.0 {
                for idx in 0..m.potentiale {
                    m.add_a(Some(idx), Some(idx), gmin_extra);
                    m.add_skala(Some(idx), gmin_extra * xv[idx]);
                }
            }
            for (i, g) in geraete.iter().enumerate() {
                match (g, arb[i]) {
                    (Geraet::Diode(d), Arbeitspunkt::Diode(vd)) => {
                        let aw = d.stempel_bei(xv, vd, m, opt);
                        letz[i] = LetzteAuswertung::Diode { vd, aw };
                    }
                    (Geraet::Bjt(b), Arbeitspunkt::Bjt(vbe, vbc)) => {
                        let aw = b.stempel_bei(xv, vbe, vbc, m, opt);
                        letz[i] = LetzteAuswertung::Bjt { vbe, vbc, aw };
                    }
                    (Geraet::Mos(ms), Arbeitspunkt::Mos(vgs, vds)) => {
                        let aw = ms.stempel_bei(xv, vgs, vds, m, opt);
                        letz[i] = LetzteAuswertung::Mos { vgs, vds, aw };
                    }
                    (Geraet::Opv(o), Arbeitspunkt::Opv { ud, vp, vvp, vvm, i_z }) => {
                        let aw = o.stempel_bei(xv, ud, vp, vvp, vvm, i_z, m, opt, quelle_faktor);
                        letz[i] = LetzteAuswertung::Opv { ud, vp, vvp, vvm, i_z, aw };
                    }
                    (Geraet::Komparator(k), Arbeitspunkt::Komparator { ud, uce }) => {
                        let aw = k.stempel_bei(ud, uce, m, opt, quelle_faktor);
                        letz[i] = LetzteAuswertung::Komparator { ud, uce, aw };
                    }
                    (Geraet::Optokoppler(ok), Arbeitspunkt::Optokoppler { vd, uce }) => {
                        let aw = ok.stempel_bei(vd, uce, m, opt, xv);
                        letz[i] = LetzteAuswertung::Optokoppler { vd, uce, aw };
                    }
                    (Geraet::Lehrbuch(l), _) => l.stempel_phase(phasen[i], xv, m),
                    _ => g.stempel_dc(xv, m, opt, quelle_faktor, quelle_overrides[i]),
                }
            }
            extra_stempel(xv, arb, m);
        };

    for iter in 0..max_iter {
        if !mna_vorbereitet {
            stempel_alles(&x_alt, &arbeit, &mut letzte, mna);
        }
        mna_vorbereitet = false;

        let x_neu = lu.zerlegen_und_loesen(&mna.a, &mna.b).map_err(|e| NewtonFehler {
            grund: e.into(),
            ist_singulaer: true,
            ist_astabil: false,
        })?;

        // 1. Konvergenzprüfung aller Unbekannten (Spannungen mit vntol, Ströme mit abstol)
        let mut konvergiert = true;
        for i in 0..n {
            let tol = if i < mna.potentiale {
                opt.vntol
            } else {
                opt.abstol
            };
            let schranke = opt.reltol * x_neu[i].abs().max(x_alt[i].abs()) + tol;
            if (x_neu[i] - x_alt[i]).abs() > schranke {
                konvergiert = false;
                break;
            }
        }

        // 2. Spannungsbegrenzung (pnjlim / fetlim) und SPICE2-Stromkonvergenz je nichtlinearem Bauteil
        let mut begrenzt_irgendwo = false;
        for (i, g) in geraete.iter().enumerate() {
            match (g, letzte[i]) {
                (Geraet::Diode(d), LetzteAuswertung::Diode { vd: vd_alt, aw }) => {
                    let vd_roh = d.vd_aus_x(&x_neu);
                    let i_hat = aw.id + aw.gd * (vd_roh - vd_alt);
                    let (vd_lim, beg) =
                        pnjlim_mit_bv(vd_roh, vd_alt, d.vte(opt), d.vcrit(opt), d.bv);
                    begrenzt_irgendwo |= beg;
                    let aw_neu = d.auswerten(vd_lim, opt);
                    let tol_i = opt.reltol * aw_neu.id.abs().max(i_hat.abs()) + opt.abstol;
                    if (aw_neu.id - i_hat).abs() > tol_i {
                        konvergiert = false;
                    }
                    arbeit[i] = Arbeitspunkt::Diode(vd_lim);
                }
                (
                    Geraet::Bjt(b),
                    LetzteAuswertung::Bjt {
                        vbe: vbe_alt,
                        vbc: vbc_alt,
                        aw,
                    },
                ) => {
                    let (vbe_roh, vbc_roh) = b.spannungen_aus_x(&x_neu);
                    let dvbe = vbe_roh - vbe_alt;
                    let dvbc = vbc_roh - vbc_alt;
                    let ib_hat = aw.i_b + aw.g_pi * dvbe + aw.g_mu * dvbc;
                    let ic_hat =
                        aw.i_c + aw.d_ict_dvbe * dvbe + (aw.d_ict_dvbc - aw.g_mu) * dvbc;
                    let ut = opt.ut();
                    let (vbe_lim, b1) = pnjlim(vbe_roh, vbe_alt, b.nf * ut, b.vcrit_f(opt));
                    let (vbc_lim, b2) = pnjlim(vbc_roh, vbc_alt, b.nr * ut, b.vcrit_r(opt));
                    begrenzt_irgendwo |= b1 || b2;
                    let aw_neu = b.auswerten(vbe_lim, vbc_lim, opt);
                    let tol_ib = opt.reltol * aw_neu.i_b.abs().max(ib_hat.abs()) + opt.abstol;
                    let tol_ic = opt.reltol * aw_neu.i_c.abs().max(ic_hat.abs()) + opt.abstol;
                    if (aw_neu.i_b - ib_hat).abs() > tol_ib
                        || (aw_neu.i_c - ic_hat).abs() > tol_ic
                    {
                        konvergiert = false;
                    }
                    arbeit[i] = Arbeitspunkt::Bjt(vbe_lim, vbc_lim);
                }
                (
                    Geraet::Mos(m),
                    LetzteAuswertung::Mos {
                        vgs: vgs_alt,
                        vds: vds_alt,
                        aw,
                    },
                ) => {
                    let (vgs_roh, vds_roh) = m.spannungen_aus_x(&x_neu);
                    let dvgs = vgs_roh - vgs_alt;
                    let dvds = vds_roh - vds_alt;
                    let i_hat = if aw.modus >= 0.0 {
                        aw.i_ds + aw.gm * dvgs + aw.gds * dvds
                    } else {
                        let dvgd = dvgs - dvds;
                        aw.i_ds - aw.gm * dvgd + aw.gds * dvds
                    };
                    let vto_e = m.vto_eff();
                    let (vgs_lim, b1) = fetlim(vgs_roh, vgs_alt, vto_e);
                    // Drain-Source-Schritt begrenzen wie SPICE2 limvds
                    let (vds_lim, b2) = limvds(vds_roh, vds_alt);
                    begrenzt_irgendwo |= b1 || b2;
                    let aw_neu = m.auswerten(vgs_lim, vds_lim, opt);
                    let tol_i = opt.reltol * aw_neu.i_ds.abs().max(i_hat.abs()) + opt.abstol;
                    if (aw_neu.i_ds - i_hat).abs() > tol_i {
                        konvergiert = false;
                    }
                    arbeit[i] = Arbeitspunkt::Mos(vgs_lim, vds_lim);
                }
                (
                    Geraet::Opv(o),
                    LetzteAuswertung::Opv {
                        ud: ud_alt,
                        vp: vp_alt,
                        vvp: vvp_alt,
                        vvm: vvm_alt,
                        i_z: iz_alt,
                        aw,
                    },
                ) => {
                    let (ud_neu, vp_neu, vvp_neu, vvm_neu, iz_neu) = o.spannungen_aus_x(&x_neu);
                    let i_hat = aw.i_p_net
                        + (o.g_1 + aw.g_hi + aw.g_lo) * (vp_neu - vp_alt)
                        - aw.g_m * (ud_neu - ud_alt)
                        - aw.g_hi * (vvp_neu - vvp_alt)
                        - aw.g_lo * (vvm_neu - vvm_alt);
                    let aw_neu = o.auswerten(ud_neu, vp_neu, vvp_neu, vvm_neu, iz_neu, opt);
                    let scale = aw_neu
                        .i_p_net
                        .abs()
                        .max(i_hat.abs())
                        .max(aw_neu.i_1.abs());
                    let tol_i = opt.reltol * scale + opt.abstol;
                    if (aw_neu.i_p_net - i_hat).abs() > tol_i {
                        konvergiert = false;
                    }
                    if o.versorgung_verbunden {
                        let diz = iz_neu - iz_alt;
                        let ip_hat = aw.i_plus - aw.alpha * diz;
                        let im_hat = aw.i_minus - aw.beta * diz;
                        let tol_p = opt.reltol * aw_neu.i_plus.abs().max(ip_hat.abs()) + opt.abstol;
                        let tol_m = opt.reltol * aw_neu.i_minus.abs().max(im_hat.abs()) + opt.abstol;
                        if (aw_neu.i_plus - ip_hat).abs() > tol_p
                            || (aw_neu.i_minus - im_hat).abs() > tol_m
                        {
                            konvergiert = false;
                        }
                    }
                    arbeit[i] = Arbeitspunkt::Opv {
                        ud: ud_neu,
                        vp: vp_neu,
                        vvp: vvp_neu,
                        vvm: vvm_neu,
                        i_z: iz_neu,
                    };
                }
                (
                    Geraet::Komparator(k),
                    LetzteAuswertung::Komparator {
                        ud: ud_alt,
                        uce: uce_alt,
                        aw,
                    },
                ) => {
                    let (ud_neu, uce_neu) = k.spannungen_aus_x(&x_neu);
                    let i_hat = aw.i_sink + aw.gm_d * (ud_neu - ud_alt) + aw.g_ce * (uce_neu - uce_alt);
                    let aw_neu = k.auswerten(ud_neu, uce_neu, opt);
                    let tol_i = opt.reltol * aw_neu.i_sink.abs().max(i_hat.abs()) + opt.abstol;
                    if (aw_neu.i_sink - i_hat).abs() > tol_i {
                        konvergiert = false;
                    }
                    arbeit[i] = Arbeitspunkt::Komparator {
                        ud: ud_neu,
                        uce: uce_neu,
                    };
                }
                (
                    Geraet::Optokoppler(ok),
                    LetzteAuswertung::Optokoppler {
                        vd: vd_alt,
                        uce: uce_alt,
                        aw,
                    },
                ) => {
                    let (vd_roh, uce_neu) = ok.spannungen_aus_x(&x_neu);
                    let dvd = vd_roh - vd_alt;
                    let duce = uce_neu - uce_alt;
                    let id_hat = aw.id + aw.gd * dvd;
                    let ic_hat = aw.i_c + aw.gm * dvd + aw.gce * duce;
                    let (vd_lim, beg) = pnjlim(vd_roh, vd_alt, ok.vte(opt), ok.vcrit(opt));
                    begrenzt_irgendwo |= beg;
                    let aw_neu = ok.auswerten(vd_lim, uce_neu, opt);
                    let tol_id = opt.reltol * aw_neu.id.abs().max(id_hat.abs()) + opt.abstol;
                    let tol_ic = opt.reltol * aw_neu.i_c.abs().max(ic_hat.abs()) + opt.abstol;
                    if (aw_neu.id - id_hat).abs() > tol_id
                        || (aw_neu.i_c - ic_hat).abs() > tol_ic
                    {
                        konvergiert = false;
                    }
                    arbeit[i] = Arbeitspunkt::Optokoppler {
                        vd: vd_lim,
                        uce: uce_neu,
                    };
                }
                _ => (),
            }
        }

        x_alt = x_neu;
        if konvergiert && !begrenzt_irgendwo {
            // 3. Direkte KCL-Residuumsprüfung am neuen Punkt (Kundert 1995, Kap. 2.2.2):
            // System wird bei x_alt neu gestempelt und bei Nichtbestehen für den Folgeschritt wiederverwendet.
            stempel_alles(&x_alt, &arbeit, &mut letzte, mna);
            match mna.residuum_pruefen(&x_alt, opt) {
                Ok(()) => {
                    return Ok(NewtonErgebnis {
                        x: x_alt,
                        schritte: iter + 1,
                    });
                }
                Err(verl) => {
                    letzte_verletzungen = verl;
                    mna_vorbereitet = true;
                }
            }
        }
    }

    let detail = if letzte_verletzungen.is_empty() {
        String::new()
    } else {
        let teile: Vec<String> = letzte_verletzungen
            .iter()
            .map(|(idx, faktor)| format!("Zeile {} ({:.2}× Toleranz)", idx + 1, faktor))
            .collect();
        format!(" Größte Residuumsverletzung: {}.", teile.join(", "))
    };
    Err(NewtonFehler {
        grund: format!(
            "Newton-Verfahren nach {max_iter} Schritten nicht konvergiert.{detail}"
        ),
        ist_singulaer: false,
        ist_astabil: false,
    })
}

/// SPICE2 DEVlimvds: begrenzt Drain-Source-Spannungsschritte.
fn limvds(mut vnew: f64, vold: f64) -> (f64, bool) {
    let mut begrenzt = false;
    if vold >= 3.5 {
        if vnew > vold {
            let lim = 3.0 * vold + 2.0;
            if vnew > lim {
                vnew = lim;
                begrenzt = true;
            }
        } else if vnew < 3.5 {
            let lim = vnew.max(2.0);
            if lim != vnew {
                vnew = lim;
                begrenzt = true;
            }
        }
    } else if vnew > vold {
        let lim = 4.0;
        if vnew > lim {
            vnew = lim;
            begrenzt = true;
        }
    } else if vnew < -0.5 {
        vnew = -0.5;
        begrenzt = true;
    }
    (vnew, begrenzt)
}

fn digital_signatur(geraete: &[Geraet]) -> Vec<u8> {
    let mut sig = Vec::new();
    for g in geraete {
        match g {
            Geraet::Kippstufe(ks) => sig.push(u8::from(ks.q_high)),
            Geraet::Zaehler(z) => {
                let mut mask = 0u8;
                for (k, &b) in z.q.iter().enumerate() {
                    if b {
                        mask |= 1 << k;
                    }
                }
                sig.push(mask);
            }
            _ => (),
        }
    }
    sig
}

/// Vollständige DC-Arbeitspunktlösung mit Lehrbuch- und Digital-Zustandsrunden, direktem Newton,
/// gmin-Stepping (10 Stufen ab 1e-3 S) und Source-Stepping (0 % → 100 %).
#[allow(clippy::too_many_arguments)]
pub fn loese_arbeitspunkt(
    geraete: &mut [Geraet],
    phasen: &mut [Phase],
    gate_gueltig: &[bool],
    mna: &mut MnaSystem,
    lu: &mut LuReell,
    gmin_knoten: &[Knoten],
    opt: &SimOptionen,
    x_start: &[f64],
    quelle_overrides: &[Option<f64>],
    konv: &mut Konvergenz,
    matrix_konstant_erlaubt: bool,
) -> Result<Vec<f64>, NewtonFehler> {
    let hat_lehrbuch = geraete.iter().any(|g| g.ist_lehrbuch());
    let hat_digital = geraete.iter().any(|g| g.ist_digital_diskret());
    let mut x = x_start.to_vec();

    if !hat_lehrbuch && !hat_digital {
        return loese_mit_fortsetzung(
            geraete,
            phasen,
            mna,
            lu,
            gmin_knoten,
            opt,
            &x,
            quelle_overrides,
            konv,
            matrix_konstant_erlaubt,
        );
    }

    let mut gesehen = HashSet::new();
    for _ in 0..60 {
        if !gesehen.insert((phasen.to_vec(), digital_signatur(geraete))) {
            return Err(if hat_digital {
                NewtonFehler {
                    grund: "Die Schaltung schwingt (astabil) und hat keinen stabilen Gleichstrom-Arbeitspunkt. Bitte im Zeitbereich (analyse.art = \"tran\") simulieren."
                        .into(),
                    ist_singulaer: false,
                    ist_astabil: true,
                }
            } else {
                NewtonFehler {
                    grund: "Zustände der Halbleiter finden keinen Ruhepunkt.".into(),
                    ist_singulaer: false,
                    ist_astabil: false,
                }
            });
        }
        x = loese_mit_fortsetzung(
            geraete,
            phasen,
            mna,
            lu,
            gmin_knoten,
            opt,
            &x,
            quelle_overrides,
            konv,
            false,
        )?;
        let mut geaendert = false;
        for (i, g) in geraete.iter_mut().enumerate() {
            match g {
                Geraet::Lehrbuch(l) => {
                    let neu = l.naechste_phase(phasen[i], &x, gate_gueltig[i]);
                    if neu != phasen[i] {
                        phasen[i] = neu;
                        geaendert = true;
                    }
                }
                Geraet::Kippstufe(ks) => {
                    if let Some(q_neu) = ks.ereignis_pruefen(&x) {
                        ks.setze_zustand_dc(q_neu);
                        geaendert = true;
                    }
                }
                Geraet::Zaehler(z) => {
                    let (q_neu, clk_neu, rst_neu, pe_neu, _) = z.berechne_uebergang(&x, true);
                    if q_neu != z.q {
                        z.setze_zustand_dc(q_neu, clk_neu, rst_neu, pe_neu);
                        geaendert = true;
                    } else {
                        z.clk_high = clk_neu;
                        z.rst_high = rst_neu;
                        z.pe_high = pe_neu;
                    }
                }
                _ => (),
            }
        }
        if !geaendert {
            return Ok(x);
        }
    }
    Err(if hat_digital {
        NewtonFehler {
            grund: "Die Schaltung schwingt (astabil) und hat keinen stabilen Gleichstrom-Arbeitspunkt. Bitte im Zeitbereich (analyse.art = \"tran\") simulieren."
                .into(),
            ist_singulaer: false,
            ist_astabil: true,
        }
    } else {
        NewtonFehler {
            grund: "Zustände der Halbleiter finden keinen Ruhepunkt.".into(),
            ist_singulaer: false,
            ist_astabil: false,
        }
    })
}

#[allow(clippy::too_many_arguments)]
fn loese_mit_fortsetzung(
    geraete: &[Geraet],
    phasen: &[Phase],
    mna: &mut MnaSystem,
    lu: &mut LuReell,
    gmin_knoten: &[Knoten],
    opt: &SimOptionen,
    x_start: &[f64],
    quelle_overrides: &[Option<f64>],
    konv: &mut Konvergenz,
    matrix_konstant_erlaubt: bool,
) -> Result<Vec<f64>, NewtonFehler> {
    let kein_extra = |_: &[f64], _: &[Arbeitspunkt], _: &mut MnaSystem| {};

    // 1. Direkter Newton-Lauf (oder linearer Lauf)
    match newton_lauf(
        geraete,
        phasen,
        mna,
        lu,
        gmin_knoten,
        opt,
        x_start,
        opt.itl1,
        0.0,
        1.0,
        quelle_overrides,
        matrix_konstant_erlaubt,
        kein_extra,
    ) {
        Ok(erg) => {
            konv.newton_schritte += erg.schritte;
            return Ok(erg.x);
        }
        Err(e) => {
            if !geraete.iter().any(|g| g.ist_nichtlinear()) {
                return Err(e);
            }
        }
    }

    // 2. gmin-Stepping: 10 Stufen von 1e-3 S herab bis 1e-12 S, danach 0
    konv.gmin_stepping = true;
    let mut x_g = vec![0.0; mna.n];
    let mut g_ok = true;
    for stufe in 0..=10 {
        let g_extra = if stufe < 10 {
            10f64.powi(-(stufe as i32) - 3)
        } else {
            0.0
        };
        match newton_lauf(
            geraete,
            phasen,
            mna,
            lu,
            gmin_knoten,
            opt,
            &x_g,
            opt.itl1,
            g_extra,
            1.0,
            quelle_overrides,
            false,
            kein_extra,
        ) {
            Ok(erg) => {
                konv.newton_schritte += erg.schritte;
                x_g = erg.x;
            }
            Err(_) => {
                g_ok = false;
                break;
            }
        }
    }
    if g_ok {
        return Ok(x_g);
    }

    // 3. Source-Stepping: Quellen schrittweise von 0 auf 100 % hochfahren
    konv.source_stepping = true;
    let mut x_s = vec![0.0; mna.n];
    let mut alpha: f64 = 0.0;
    let mut schritt: f64 = 0.1;
    // Startpunkt bei alpha = 0
    if let Ok(erg) = newton_lauf(
        geraete,
        phasen,
        mna,
        lu,
        gmin_knoten,
        opt,
        &x_s,
        opt.itl1,
        0.0,
        0.0,
        quelle_overrides,
        false,
        kein_extra,
    ) {
        konv.newton_schritte += erg.schritte;
        x_s = erg.x;
    }

    while alpha < 1.0 - 1e-12 {
        let ziel = (alpha + schritt).min(1.0);
        match newton_lauf(
            geraete,
            phasen,
            mna,
            lu,
            gmin_knoten,
            opt,
            &x_s,
            opt.itl1,
            0.0,
            ziel,
            quelle_overrides,
            false,
            kein_extra,
        ) {
            Ok(erg) => {
                konv.newton_schritte += erg.schritte;
                x_s = erg.x;
                alpha = ziel;
                if erg.schritte < 10 && schritt < 0.2 {
                    schritt = (schritt * 1.5).min(0.2);
                }
            }
            Err(_) => {
                schritt *= 0.5;
                if schritt < 1e-4 {
                    return Err(NewtonFehler {
                        grund: "Arbeitspunkt auch mit gmin-Stepping und Source-Stepping nicht konvergiert."
                            .into(),
                        ist_singulaer: false,
                        ist_astabil: false,
                    });
                }
            }
        }
    }
    Ok(x_s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pnjlim_begrenzt_grosse_vorwaertsspruenge() {
        let vt = 0.02586492;
        let is = 1e-14;
        let vcrit = vt * (vt / (std::f64::consts::SQRT_2 * is)).ln();
        // Großer Sprung von 0 V auf 5 V muss logarithmisch begrenzt werden
        let (v1, beg1) = pnjlim(5.0, 0.0, vt, vcrit);
        assert!(beg1);
        assert!(v1 > 0.0 && v1 < 0.5);
        // Kleiner Schritt im Konvergenzbereich bleibt unbegrenzt
        let (v2, beg2) = pnjlim(0.701, 0.700, vt, vcrit);
        assert!(!beg2);
        assert_eq!(v2, 0.701);
        // Sperrbegrenzung nach Gillespie (2000): Sprung von +0.5 V auf −10 V wird auf −1.5 V begrenzt
        let (v3, beg3) = pnjlim(-10.0, 0.5, vt, vcrit);
        assert!(beg3);
        assert!((v3 - (-1.5)).abs() < 1e-12);
        // Sperrbegrenzung aus negativem vold = −2 V: Untergrenze 2*vold − 1 = −5 V
        let (v4, beg4) = pnjlim(-20.0, -2.0, vt, vcrit);
        assert!(beg4);
        assert!((v4 - (-5.0)).abs() < 1e-12);
        // Zener-Durchbruch mit Spiegelung um −BV = −5.1 V
        let (v5, beg5) = pnjlim_mit_bv(-10.0, 0.0, vt, vcrit, Some((5.1, 1e-3)));
        assert!(beg5);
        assert!(v5 < -5.1 && v5 > -5.5, "Zener-Spiegelung: v5 = {v5}");
        // Kleiner Schritt im Durchbruch bleibt unbegrenzt
        let (v6, beg6) = pnjlim_mit_bv(-5.12, -5.11, vt, vcrit, Some((5.1, 1e-3)));
        assert!(!beg6);
        assert_eq!(v6, -5.12);
    }

    #[test]
    fn kcl_residuumspruefung_erkennt_verletzung() {
        let opt = SimOptionen::default();
        // 1 Knoten mit 1 kOhm gegen 5 V (i = 4 mA bei v = 1 V) und Fehlerstrom 0.5 mA
        let mut mna = MnaSystem::neu(1, 1).unwrap();
        mna.leitwert(Some(0), None, 1e-3);
        mna.strom(Some(0), None, -4.5e-3);
        mna.add_skala(Some(0), 4.5e-3);
        // Bei v = 1.0 V: A*x - b = 1e-3 - 4.5e-3 = -3.5e-3 A >> reltol*4.5e-3 -> Fehler
        assert!(mna.residuum_pruefen(&[1.0], &opt).is_err());
        // Bei v = 4.5 V: A*x - b = 0 -> OK
        assert!(mna.residuum_pruefen(&[4.5], &opt).is_ok());
    }

    #[test]
    fn fetlim_begrenzt_grosse_vgs_spruenge() {
        let vto = 1.0;
        let (v1, beg1) = fetlim(10.0, 0.0, vto);
        assert!(beg1);
        assert!((v1 - (vto + 0.5)).abs() < 1e-12);
        let (v2, beg2) = fetlim(2.05, 2.0, vto);
        assert!(!beg2);
        assert_eq!(v2, 2.05);
    }
}

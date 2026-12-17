use crate::aufbau::{Bericht, Teil};
use crate::format::{anzeigen, einheit, sauber, si};
use crate::json::{obj, Json};
use crate::loeser::Loesung;
use crate::netz::Plan;

#[derive(Clone, Copy, Debug, Default)]
pub enum Modell {
    #[default]
    Fehlt,
    Verbinder,
    Ohm(f64),
    Poti(f64, f64),
    Spannung(f64, f64),
    Strom(f64),
    Ic(f64),
    Diode {
        uf: f64,
        rd: f64,
        zener: Option<(f64, f64)>,
    },
    Kennlinie(f64, f64),
    Bipolar {
        pol: f64,
        beta: f64,
        be: f64,
        sat: f64,
    },
    Mos {
        pol: f64,
        schwelle: f64,
        r: f64,
    },
    Kondensator(Option<f64>),
    Offen,
}

pub fn pins(m: &str) -> Result<&'static [&'static str], String> {
    Ok(match m {
        "widerstand" | "lampe" | "spule" | "sicherung" | "schalter" | "kondensator" => &["1", "2"],
        "potentiometer" => &["A", "S", "E"],
        "spannungsquelle" | "stromquelle" | "elko" => &["+", "-"],
        "diode" | "led" | "zenerdiode" => &["A", "K"],
        "npn" | "pnp" => &["B", "C", "E"],
        "nmos" | "pmos" => &["G", "D", "S"],
        "taster" => &["1", "2", "3", "4"],
        "umschalter" => &["C", "A", "B"],
        "ic" | "verbinder" => &[],
        _ => return Err(format!("Unbekanntes Modell „{m}“.")),
    })
}

pub fn modell(t: &Teil, z: &Json) -> Result<Modell, String> {
    use Modell::*;
    let m = t.modell.as_str();
    let muss = |k: &str| t.wert(k).ok_or_else(|| format!("{k} fehlt."));
    let optional = |k: &str| t.wert(k).unwrap_or(0.);
    for (k, v) in &t.werte {
        let falsch = match k.as_str() {
            "P_max" | "I_max" | "U_max" | "U_R_max" | "I_C_max" | "I_D_max" | "I_nenn"
            | "P_nenn" | "I_S" | "n" | "beta" | "U_Z" => *v <= 0.,
            "R" | "R_i" | "R_rest" | "R_DC" | "r_d" | "r_z" | "R_on" | "C" | "L" | "U_F"
            | "U_BE" | "U_CE_sat" | "I_ruhe" | "toleranz" => *v < 0.,
            "stellung" => !(0.0..=1.0).contains(v),
            "U_th" if m == "pmos" => *v >= 0.,
            _ => false,
        };
        if falsch {
            return Err(format!("{k} außerhalb des zulässigen Bereichs."));
        }
    }
    let schalter = |vorgabe: &str, an: &str, aus: &str| {
        let s = if matches!(z, Json::Null) {
            vorgabe
        } else {
            z.text()
        };
        if s == an || (m == "umschalter" && s == "b") {
            Ok(Ohm(optional("R_on")))
        } else if s == aus {
            Ok(Offen)
        } else {
            Err("Schalterstellung ungültig.".to_string())
        }
    };
    Ok(match m {
        "widerstand" => Ohm(muss("R")?),
        "potentiometer" => {
            let r = muss("R")?;
            let s = muss("stellung")?;
            let rest = optional("R_rest");
            Poti(r * s + rest, r * (1. - s) + rest)
        }
        "spannungsquelle" => Spannung(muss("U")?, optional("R_i")),
        "stromquelle" => Strom(muss("I")?),
        "diode" | "led" if t.wert("I_S").is_some() && t.wert("n").is_some() => {
            Kennlinie(muss("I_S")?, muss("n")? * 0.02569)
        }
        "diode" | "led" => Diode {
            uf: muss("U_F")?,
            rd: optional("r_d"),
            zener: None,
        },
        "zenerdiode" => Diode {
            uf: muss("U_F")?,
            rd: 0.,
            zener: Some((muss("U_Z")?, optional("r_z"))),
        },
        "npn" | "pnp" => Bipolar {
            pol: if m == "npn" { 1. } else { -1. },
            beta: muss("beta")?,
            be: muss("U_BE")?,
            sat: muss("U_CE_sat")?,
        },
        "nmos" | "pmos" => Mos {
            pol: if m == "nmos" { 1. } else { -1. },
            schwelle: muss("U_th")?,
            r: muss("R_on")?,
        },
        "kondensator" | "elko" => Kondensator(t.wert("C")),
        "spule" => Ohm(optional("R_DC")),
        "schalter" => schalter("aus", "an", "aus")?,
        "taster" => schalter("los", "gedrueckt", "los")?,
        "umschalter" => schalter("a", "a", "b")?,
        "lampe" => Ohm(if let Some(r) = t.wert("R") {
            r
        } else {
            muss("U_nenn")?.powi(2) / muss("P_nenn")?
        }),
        "sicherung" => {
            muss("I_nenn")?;
            Ohm(optional("R"))
        }
        "ic" => Ic(muss("I_ruhe")?),
        "verbinder" => Verbinder,
        _ => return Err("Modell fehlt.".into()),
    })
}

#[derive(Clone, Copy, Debug)]
pub enum Stempel {
    Ohm(f64),
    Spannung(f64, f64),
    Strom(f64),
    Gesteuert(f64),
    Kennlinie(f64, f64),
    Offen,
    Ring,
}
#[derive(Clone, Debug)]
pub struct Zweig {
    pub a: usize,
    pub b: usize,
    pub typ: Stempel,
    pub i: Option<f64>,
    pub u: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Default)]
pub enum Phase {
    #[default]
    Aus,
    Vor,
    Rueck,
    Aktiv,
    Satt,
    An,
}

pub fn zweige(t: &Teil, phase: Phase) -> Vec<Zweig> {
    use Stempel::*;
    let z = |a: usize, b: usize, typ| Zweig {
        a: t.k[a],
        b: t.k[b],
        typ,
        i: None,
        u: 0.,
    };
    let (a, b) = t.paar;
    let typ = match t.art {
        Modell::Fehlt | Modell::Verbinder => return vec![],
        Modell::Ohm(r) => Ohm(r),
        Modell::Poti(r, s) => return vec![z(0, 1, Ohm(r)), z(1, 2, Ohm(s))],
        Modell::Spannung(u, r) => Spannung(u, r),
        Modell::Strom(i) => Strom(-i),
        Modell::Ic(i) => Strom(i),
        Modell::Diode { uf, rd, zener } => match (phase, zener) {
            (Phase::Vor, _) => Spannung(uf, rd),
            (Phase::Rueck, Some((uz, rz))) => Spannung(-uz, rz),
            _ => Offen,
        },
        Modell::Kennlinie(i, v) => Kennlinie(i, v),
        Modell::Bipolar { pol, beta, be, sat } => {
            let basis = if phase == Phase::Aus {
                Offen
            } else {
                Spannung(pol * be, 0.)
            };
            let kollektor = match phase {
                Phase::Aktiv => Gesteuert(beta),
                Phase::Satt => Spannung(pol * sat, 0.),
                _ => Offen,
            };
            return vec![z(0, 2, basis), z(1, 2, kollektor)];
        }
        Modell::Mos { r, .. } => {
            return vec![z(1, 2, if phase == Phase::An { Ohm(r) } else { Offen })]
        }
        Modell::Kondensator(_) | Modell::Offen => Offen,
    };
    vec![z(a, b, typ)]
}

pub fn wechsel(t: &Teil, phase: Phase, z: &[Zweig], phi: &[f64]) -> Phase {
    use Phase::*;
    // Rundungsreste unterhalb der Ausgabegrenze nicht als Rückstrom deuten.
    let i = |p: usize| sauber(z[p].i.unwrap_or(0.));
    match t.art {
        Modell::Diode { uf, zener, .. } => match phase {
            Vor if i(0) < 0. => Aus,
            Rueck if i(0) > 0. => Aus,
            Aus if z[0].u >= uf => Vor,
            Aus if zener.is_some_and(|(uz, _)| z[0].u <= -uz) => Rueck,
            _ => phase,
        },
        Modell::Bipolar { pol, beta, be, sat } => {
            let ib = pol * i(0);
            let ic = pol * i(1);
            match phase {
                Aus if pol * z[0].u >= be => Aktiv,
                Aktiv | Satt if ib < 0. => Aus,
                Aktiv if pol * z[1].u < sat => Satt,
                Satt if ic < 0. || ic > beta * ib => Aktiv,
                _ => phase,
            }
        }
        Modell::Mos { pol, schwelle, .. } => {
            if pol * (phi[t.k[0]] - phi[t.k[2]] - schwelle) >= 0. {
                An
            } else {
                Aus
            }
        }
        _ => phase,
    }
}

pub struct Ergebnis {
    pub zustand: &'static str,
    pub groessen: Vec<(&'static str, Option<f64>)>,
    pub pin_i: Vec<Option<f64>>,
}
impl Ergebnis {
    pub fn wert(&self, k: &str) -> Option<f64> {
        self.groessen
            .iter()
            .find(|(name, _)| *name == k)
            .and_then(|(_, v)| *v)
    }
    fn set(&mut self, k: &'static str, v: Option<f64>) {
        self.groessen
            .push((k, v.filter(|n| n.is_finite()).map(sauber)))
    }
    pub fn json(&self, t: &Teil, p: &Plan, b: &mut Bericht) -> Json {
        if t.leitung {
            let r = match t.art {
                Modell::Ohm(r) => r,
                _ => return Json::Null,
            };
            let i = self.wert("I");
            let mut j = obj!("id"=>&t.id,"widerstand"=>sauber(r),"strom"=>i,"spannung"=>self.wert("U"),
                "text"=>format!("{} · {}",si(r,"Ω"),anzeigen(i,"A")));
            if i.is_none() && r == 0. && self.zustand != "nicht_gerechnet" {
                j.set("grund", "ideale Verbindungen im Ring")
            }
            return j;
        }
        let groessen: Vec<_> = self
            .groessen
            .iter()
            .map(|(k, v)| {
                let e = einheit(k);
                let mut j = obj!("name"=>*k,"wert"=>*v,"einheit"=>e,"text"=>anzeigen(*v,e));
                if v.is_none() && k.starts_with('I') {
                    j.set("grund", "ideale Verbindungen im Ring")
                }
                j
            })
            .collect();
        let mut grenzen = vec![];
        for (limit, k) in [
            ("P_max", "P"),
            ("I_max", "I"),
            ("I_C_max", "I_C"),
            ("I_D_max", "I_D"),
            ("I_nenn", "I"),
            ("U_max", "U"),
            ("U_R_max", "U"),
        ] {
            let (Some(grenze), Some(x)) = (t.wert(limit), self.wert(k)) else {
                continue;
            };
            if limit == "U_R_max" && x >= 0. {
                continue;
            }
            let wert = if limit == "U_R_max" {
                (-x).max(0.)
            } else {
                x.abs()
            };
            let anteil = wert / grenze;
            let einheit = einheit(k);
            let prozent = si(anteil * 100., "%");
            let max = si(grenze, einheit);
            let name = if limit == "U_R_max" { "U_R" } else { k };
            grenzen.push(obj!("groesse"=>name,"wert"=>wert,"grenze"=>grenze,"anteil"=>sauber(anteil),"text"=>format!("{prozent} von {max}")));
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
                        "{} {meldung}: {} > {limit} = {max} ({prozent}).",
                        t.id,
                        si(wert, einheit)
                    ),
                )
            }
        }
        if t.modell == "elko" && self.wert("U").is_some_and(|u| u < 0.) {
            b.melde("warnung", &t.id, format!("{} ist verpolt.", t.id))
        }
        obj!("id"=>&t.id,"modell"=>&t.modell,"zustand"=>self.zustand,"pins"=>p.pins(t),"groessen"=>groessen,"auslastung"=>grenzen)
    }
}

pub fn ergebnis(t: &Teil, index: usize, p: &Plan, l: &Loesung) -> Ergebnis {
    use Modell::*;
    let z = &l.z[index];
    let mut res = Ergebnis {
        zustand: "nicht_gerechnet",
        groessen: vec![],
        pin_i: vec![None; t.pins.len()],
    };
    if l.fehler || z.is_empty() {
        return res;
    }
    let phase = l.phasen[index];
    res.zustand = match t.art {
        Diode { .. } => match phase {
            Phase::Vor => "leitet",
            Phase::Rueck => "durchbruch",
            _ => "sperrt",
        },
        Kennlinie(..) => {
            if z[0].u > 0. {
                "leitet"
            } else {
                "sperrt"
            }
        }
        Bipolar { .. } => match phase {
            Phase::Aktiv => "aktiv",
            Phase::Satt => "gesaettigt",
            _ => "aus",
        },
        Mos { .. } => {
            if phase == Phase::An {
                "an"
            } else {
                "aus"
            }
        }
        Offen | Kondensator(_) => "offen",
        _ if matches!(t.modell.as_str(), "schalter" | "taster" | "umschalter") => "an",
        _ => "leitet",
    };
    let u = |a: usize, b: usize| l.u(p, t.k[a], t.k[b]);
    let i = |n: usize| z[n].i.map(sauber);
    let mal = |x: Option<f64>, y: Option<f64>| x.zip(y).map(|(v, w)| v * w);
    match t.art {
        Poti(..) => {
            let (a, b) = (u(0, 1), u(1, 2));
            let (ia, ib) = (i(0), i(1));
            let is = ia.zip(ib).map(|(x, y)| y - x);
            let ie = ib.map(|x| -x);
            res.pin_i = vec![ia, is, ie];
            res.set("U_AS", a);
            res.set("U_SE", b);
            res.set("I_A", ia);
            res.set("I_S", is);
            res.set("I_E", ie);
            res.set("P", mal(a, ia).zip(mal(b, ib)).map(|(p, q)| p + q));
        }
        Bipolar { .. } => {
            let (be, ce) = (u(0, 2), u(1, 2));
            let (ib, ic) = (i(0), i(1));
            let ie = ib.zip(ic).map(|(b, c)| -b - c);
            res.pin_i = vec![ib, ic, ie];
            res.set("U_BE", be);
            res.set("U_CE", ce);
            res.set("I_B", ib);
            res.set("I_C", ic);
            res.set("I_E", ie);
            res.set(
                "P",
                if phase == Phase::Aus {
                    Some(0.)
                } else {
                    mal(be, ib).zip(mal(ce, ic)).map(|(p, q)| p + q)
                },
            )
        }
        Mos { .. } => {
            let ds = u(1, 2);
            res.pin_i = vec![Some(0.), i(0), i(0).map(|x| -x)];
            res.set("U_GS", u(0, 2));
            res.set("U_DS", ds);
            res.set("I_D", i(0));
            res.set(
                "P",
                if phase == Phase::Aus {
                    Some(0.)
                } else {
                    mal(ds, i(0))
                },
            )
        }
        Kondensator(c) => {
            let v = u(0, 1);
            res.pin_i.fill(Some(0.));
            res.set("U", v);
            if let Some(c) = c {
                res.set("Q", v.map(|x| c * x));
                res.set("W", v.map(|x| 0.5 * c * x * x))
            }
        }
        _ => {
            let (a, b) = t.paar;
            let v = u(a, b);
            let strom = if t.quelle() { i(0).map(|x| -x) } else { i(0) };
            if t.modell != "taster" {
                res.pin_i.fill(Some(0.));
                res.pin_i[a] = i(0);
                res.pin_i[b] = i(0).map(|x| -x)
            }
            res.set("U", v);
            res.set("I", strom);
            res.set(
                "P",
                if strom == Some(0.) {
                    Some(0.)
                } else {
                    mal(v, strom)
                },
            )
        }
    }
    // Ströme unter 1 nA fließen nur über den Hilfsleitwert gmin (1 pS je Netz, Vertrag Abschnitt 4): als 0 zeigen, Leistung dazu 0.
    // Eine Diode, die so „leitet“, liegt in keinem geschlossenen Stromkreis: Zustand „offen“.
    let mut kriech = false;
    for (k, v) in res.groessen.iter_mut() {
        if k.starts_with('I') && v.is_some_and(|x| x.abs() < 1e-9) {
            *v = Some(0.);
            kriech = true
        }
    }
    if kriech {
        for (k, v) in res.groessen.iter_mut() {
            if *k == "P" {
                *v = Some(0.)
            }
        }
        if matches!(t.art, Diode { .. } | Kennlinie(..)) && res.zustand == "leitet" {
            res.zustand = "offen"
        }
    }
    for x in res.pin_i.iter_mut() {
        if x.is_some_and(|y| y.abs() < 1e-9) {
            *x = Some(0.)
        }
    }
    res
}

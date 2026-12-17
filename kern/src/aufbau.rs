use crate::format::{einheit, si};
use crate::json::{obj, Json};
use crate::modelle::{self, Modell};
use std::collections::{BTreeMap, HashSet};

#[derive(Default)]
pub struct Bericht {
    pub pruefungen: Vec<Json>,
    pub grundlage: Vec<Json>,
}
impl Bericht {
    pub fn melde(&mut self, stufe: &str, id: &str, text: impl Into<String>) {
        let mut j = obj!("stufe"=>stufe,"text"=>text.into());
        if !id.is_empty() {
            j.set("bauteil", id)
        }
        self.pruefungen.push(j);
    }
    pub fn fehler(&mut self, id: &str, text: impl Into<String>) {
        self.melde("fehler", id, text)
    }
    pub fn grund(&mut self, id: &str, k: &str, q: &str, text: String) {
        self.grundlage
            .push(obj!("bauteil"=>id,"wert"=>k,"quelle"=>q,"text"=>text))
    }
}

#[derive(Default)]
pub struct Teil {
    pub id: String,
    pub modell: String,
    pub pins: Vec<String>,
    pub ziele: Vec<Option<String>>,
    pub intern: Vec<(usize, usize)>,
    pub werte: BTreeMap<String, f64>,
    pub art: Modell,
    pub k: Vec<usize>,
    pub paar: (usize, usize),
    pub leitung: bool,
}
impl Teil {
    pub fn wert(&self, k: &str) -> Option<f64> {
        self.werte.get(k).copied()
    }
    pub fn pin(&self, p: &str) -> Option<usize> {
        self.pins.iter().position(|v| v == p)
    }
    pub fn punkt(&self, p: usize) -> String {
        format!("{}.{}", self.id, self.pins[p])
    }
    pub fn quelle(&self) -> bool {
        matches!(self.art, Modell::Spannung(..) | Modell::Strom(_))
    }
    fn pin_dazu(&mut self, p: &str) -> Result<usize, String> {
        if let Some(i) = self.pin(p) {
            return Ok(i);
        }
        let logik_eingang = self.modell == "logik"
            && (p == "A"
                || p.strip_prefix('A')
                    .is_some_and(|r| r.parse::<usize>().is_ok_and(|v| (1..=16).contains(&v))));
        if p.is_empty()
            || (self.modell == "ic" && !p.parse::<usize>().is_ok_and(|v| v > 0))
            || (!logik_eingang && !matches!(self.modell.as_str(), "ic" | "verbinder"))
        {
            return Err(format!("Pin „{p}“ ist ungültig."));
        }
        self.pins.push(p.into());
        Ok(self.pins.len() - 1)
    }
    fn lesen(&mut self, j: &Json, b: &mut Bericht) -> Result<(), String> {
        self.pins = modelle::pins(&self.modell)?
            .iter()
            .map(|p| p.to_string())
            .collect();
        let pins = j.get("pins");
        if !matches!(pins, Json::Objekt(_) | Json::Null) {
            return Err("Pinbelegung ungültig.".into());
        }
        for (p, _) in pins.felder() {
            self.pin_dazu(p)?;
        }
        self.paar = match self.modell.as_str() {
            "taster" => {
                self.intern = vec![(0, 1), (2, 3)];
                (0, 2)
            }
            "umschalter" if j.get("zustand").text() == "b" => (0, 2),
            "ic" => {
                let v = j.get("versorgung");
                match (v.get("plus"), v.get("minus")) {
                    (Json::Text(a), Json::Text(c)) if a != c => {
                        (self.pin_dazu(a)?, self.pin_dazu(c)?)
                    }
                    _ => (0, 0),
                }
            }
            "verbinder" => {
                for p in j.get("intern").liste() {
                    let (a, c) = p.paar().ok_or("Interne Verbindung ungültig.")?;
                    let paar = (self.pin_dazu(a)?, self.pin_dazu(c)?);
                    self.intern.push(paar)
                }
                (0, 0)
            }
            _ => (0, 1),
        };
        for (k, v) in j.get("werte").felder() {
            let q = match v.get("quelle").text() {
                "" => "unbekannt",
                s => s,
            };
            let w = if matches!(v, Json::Objekt(_)) {
                v.get("wert")
            } else {
                v
            };
            if q == "offen" || matches!(w, Json::Null) {
                continue;
            }
            let text = if let Some(x) = w.zahl() {
                self.werte.insert(k.clone(), x);
                if matches!(k.as_str(), "stellung" | "toleranz") {
                    si(x * 100., "%")
                } else {
                    si(x, einheit(k))
                }
            } else if matches!(w, Json::Text(_)) {
                w.text().into()
            } else {
                return Err(format!("{k} ist ungültig."));
            };
            if !matches!(q, "aufdruck" | "datenblatt" | "gemessen") {
                let herkunft = match q {
                    "katalog" => "aus dem Katalog (typischer Wert)",
                    "annahme" => "als Annahme",
                    "einstellung" => "als Einstellung",
                    _ => "ohne gesicherte Quelle",
                };
                b.grund(
                    &self.id,
                    k,
                    q,
                    format!("{}: {k} = {text} {herkunft}", self.id),
                )
            }
        }
        if self.modell == "ic" && (self.paar.0 == self.paar.1 || self.wert("I_ruhe").is_none()) {
            b.melde(
                "hinweis",
                &self.id,
                format!(
                    "{} wird ohne Versorgung und Ruhestrom nicht gerechnet.",
                    self.id
                ),
            );
            return Ok(());
        }
        self.art = modelle::modell(self, j.get("zustand"))?;
        Ok(())
    }
}

pub fn kennung(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

fn widerstand(id: &str, j: &Json, bahn: bool, b: &mut Bericht) -> Result<f64, String> {
    if j.hat("material") && j.get("material").text() != "kupfer" {
        return Err("Nur Kupfer ist zulässig.".into());
    }
    let l = match j.get("laenge_mm") {
        Json::Null => {
            let text = format!("{id}: Länge unbekannt, Leitung ideal");
            b.grund(
                id,
                "laenge_mm",
                "Länge unbekannt, Leitung ideal",
                text.clone(),
            );
            b.melde("hinweis", id, text);
            return Ok(0.);
        }
        Json::Zahl(v) if *v >= 0. => *v / 1000.,
        _ => return Err("Leitungslänge ungültig.".into()),
    };
    let a = if bahn {
        let breite = j
            .get("breite_mm")
            .zahl()
            .filter(|x| *x > 0.)
            .ok_or("Leiterbahnbreite fehlt oder ist ungültig.")?;
        let dicke = j
            .get("kupfer_um")
            .zahl()
            .filter(|x| *x > 0.)
            .ok_or("Kupferdicke fehlt oder ist ungültig.")?;
        breite * dicke / 1000.
    } else {
        match j.get("querschnitt_mm2") {
            Json::Null => {
                b.grund(
                    id,
                    "querschnitt_mm2",
                    "Vorgabe Steckbrücke AWG 24",
                    format!("{id}: 0,205 mm² nach Vorgabe für Steckbrücken (AWG 24)."),
                );
                0.205
            }
            Json::Zahl(v) if *v > 0. => *v,
            _ => return Err("Leitungsquerschnitt ungültig.".into()),
        }
    };
    // Kupfer bei 20 °C, Leitfähigkeit 56 m/(Ω·mm²).
    let r = l / (56. * a);
    if !r.is_finite() || (l > 0. && r == 0.) {
        return Err("Leitungswiderstand außerhalb des Zahlenbereichs.".into());
    }
    Ok(r)
}

pub fn lesen(j: &Json, b: &mut Bericht) -> Result<Vec<Teil>, String> {
    if j.get("ohmwerk").zahl() != Some(1.) {
        return Err("Kein Ohmwerk-Aufbau der Version 1.".into());
    }
    for feld in ["traeger", "bauteile", "leitungen", "messungen"] {
        if j.hat(feld) && !matches!(j.get(feld), Json::Liste(_)) {
            return Err(format!("„{feld}“ muss eine Liste sein."));
        }
    }
    let mut ids = HashSet::new();
    let mut teile = vec![];
    let mut pruefe_id = |id: &str| kennung(id) && ids.insert(id.to_owned());
    for x in j.get("bauteile").liste() {
        let id = x.get("id").text();
        if !pruefe_id(id) {
            b.fehler(id, format!("Bauteilkennung „{id}“ ungültig oder doppelt."));
            continue;
        }
        let mut t = Teil {
            id: id.into(),
            modell: x.get("modell").text().into(),
            ..Teil::default()
        };
        if let Err(e) = t.lesen(x, b) {
            b.fehler(id, format!("{id}: {e}"))
        }
        t.ziele = t
            .pins
            .iter()
            .map(|p| match x.get("pins").get(p) {
                Json::Null => None,
                s => Some(s.text().into()),
            })
            .collect();
        teile.push(t)
    }
    let leitungen = j.get("leitungen").liste().iter().map(|l| (None, l));
    let bahnen = j
        .get("traeger")
        .liste()
        .iter()
        .filter(|t| t.get("art").text() == "platine")
        .flat_map(|t| {
            t.get("leiterbahnen")
                .liste()
                .iter()
                .map(move |l| (Some(t.get("id").text()), l))
        });
    for (platine, l) in leitungen.chain(bahnen) {
        let id = l.get("id").text();
        if !pruefe_id(id) {
            b.fehler(id, format!("Leitungskennung „{id}“ ungültig oder doppelt."));
            continue;
        }
        let r = match widerstand(id, l, platine.is_some(), b) {
            Ok(r) => r,
            Err(e) => {
                b.fehler(id, format!("{id}: {e}"));
                continue;
            }
        };
        let ziele = ["von", "nach"]
            .iter()
            .map(|k| {
                let p = l.get(k).text();
                Some(match platine {
                    Some(tr) => format!("{tr}:{p}"),
                    None => p.into(),
                })
            })
            .collect();
        teile.push(Teil {
            id: id.into(),
            modell: "leitung".into(),
            leitung: true,
            art: Modell::Ohm(r),
            pins: vec!["von".into(), "nach".into()],
            ziele,
            paar: (0, 1),
            ..Teil::default()
        })
    }
    Ok(teile)
}

#[derive(Clone, Debug, Default)]
pub struct SimMeta {
    pub ist_spice: bool,
    pub ist_opv: bool,
    pub ist_komparator: bool,
    pub ist_optokoppler: bool,
    pub ist_logik: bool,
    pub ist_kippstufe: bool,
    pub ist_zaehler: bool,
    pub text_werte: BTreeMap<String, String>,
    pub grund_modellstufe: String,
    pub zustand_roh: String,
    pub signal: Option<Json>,
    pub ereignisse: Vec<(f64, String)>,
}

fn sim_pins(m: &str) -> Result<&'static [&'static str], String> {
    match m {
        "opv" | "komparator" => Ok(&["+", "-", "aus", "V+", "V-"]),
        "optokoppler" => Ok(&["A", "K", "C", "E"]),
        "logik" => Ok(&["Y", "VDD", "VSS"]),
        "kippstufe" => Ok(&crate::sim::geraete::kippstufe::KIPPSTUFE_PINS),
        "zaehler" => Ok(&crate::sim::geraete::zaehler::ZAEHLER_PINS),
        _ => modelle::pins(m),
    }
}

fn pruefe_sim_werte(t: &Teil) -> Result<(), String> {
    let m = t.modell.as_str();
    for (k, v) in &t.werte {
        if !v.is_finite() {
            return Err(format!("{k} ist keine endliche Zahl."));
        }
        let falsch = match k.as_str() {
            "P_max" | "I_max" | "U_max" | "U_R_max" | "I_C_max" | "I_D_max" | "I_nenn"
            | "P_nenn" | "I_S" | "n" | "beta" | "U_Z" | "IS" | "N" | "BF" | "BR" | "NF" | "NR"
            | "VAF" | "VAR" | "IKF" | "IKR" | "NE" | "NC" | "VJ" | "VJE" | "VJC" | "BV" | "IBV"
            | "KP" | "R_leck" | "A_OL" | "GBW" | "R_ein" | "SR" | "I_aus_max" | "CTR"
            | "U_DD_ref" | "R_OH" | "R_OL" | "U_IN_ref" | "steilheit" | "R_DISCH"
            | "U_DISCH_off_ref" => *v <= 0.0,
            "I_OH" | "I_OL" | "I_DISCH_on" => *v == 0.0,
            "R" | "R_i" | "R_rest" | "R_DC" | "r_d" | "r_z" | "R_on" | "C" | "L" | "U_F"
            | "U_BE" | "U_CE_sat" | "I_ruhe" | "I_ruhe_high" | "toleranz" | "RS" | "RB" | "RE"
            | "RC" | "RD" | "CJO" | "M" | "TT" | "ISE" | "ISC" | "CJE" | "MJE" | "CJC" | "MJC"
            | "TF" | "TR" | "LAMBDA" | "CGSO" | "CGDO" | "CBD" | "CBS" | "ESR" | "R_aus"
            | "U_aus_min" | "U_aus_max" | "C_ce" | "U_OH_abstand" | "U_OL_abstand" | "I_IH"
            | "I_IN" | "C_ein" | "t_pd" | "t_pLH" | "t_pHL" | "t_p_rst" | "t_r" | "t_f"
            | "U_DISCH_on" | "I_DISCH_off" | "U_RST" | "I_THRES" | "I_RST_high" | "U_T_minus"
            | "U_T_plus" => *v < 0.0,
            "FC" | "U_IL_rel" | "U_IH_rel" | "U_T_minus_rel" | "U_T_plus_rel" => {
                *v <= 0.0 || *v >= 1.0
            }
            "stellung" => !(0.0..=1.0).contains(v),
            "U_th" if m == "pmos" => *v >= 0.0,
            _ => false,
        };
        if falsch {
            return Err(format!("{k} außerhalb des zulässigen Bereichs."));
        }
    }
    Ok(())
}

fn lese_ereignisse(m: &str, j: &Json) -> Result<Vec<(f64, String)>, String> {
    let mut erg = vec![];
    let liste = j.get("ereignisse");
    if matches!(liste, Json::Null) {
        return Ok(erg);
    }
    if !matches!(liste, Json::Liste(_)) {
        return Err("ereignisse muss eine Liste sein.".into());
    }
    for e in liste.liste() {
        let t = e
            .get("t")
            .zahl()
            .filter(|v| v.is_finite() && *v >= 0.0)
            .ok_or("ereignisse[].t muss eine Zahl >= 0 sein.")?;
        let z = e.get("zustand").text();
        let ok = match m {
            "schalter" => matches!(z, "an" | "aus"),
            "taster" => matches!(z, "gedrueckt" | "los"),
            "umschalter" => matches!(z, "a" | "b"),
            _ => false,
        };
        if !ok {
            return Err(format!("Ungültiger Schaltzustand „{z}“ in ereignisse."));
        }
        erg.push((t, z.to_string()));
    }
    erg.sort_by(|a, b| a.0.total_cmp(&b.0));
    Ok(erg)
}

pub(crate) fn teil_lesen_sim(
    t: &mut Teil,
    j: &Json,
    b: &mut Bericht,
    dynamisch: bool,
) -> Result<SimMeta, String> {
    let mut meta = SimMeta::default();
    t.pins = sim_pins(&t.modell)?
        .iter()
        .map(|p| p.to_string())
        .collect();
    let pins = j.get("pins");
    if !matches!(pins, Json::Objekt(_) | Json::Null) {
        return Err("Pinbelegung ungültig.".into());
    }
    for (p, _) in pins.felder() {
        t.pin_dazu(p)?;
    }
    meta.zustand_roh = j.get("zustand").text().to_string();
    t.paar = match t.modell.as_str() {
        "taster" => {
            t.intern = vec![(0, 1), (2, 3)];
            (0, 2)
        }
        "umschalter" if meta.zustand_roh == "b" => (0, 2),
        "ic" => {
            let v = j.get("versorgung");
            match (v.get("plus"), v.get("minus")) {
                (Json::Text(a), Json::Text(c)) if a != c => (t.pin_dazu(a)?, t.pin_dazu(c)?),
                _ => (0, 0),
            }
        }
        "verbinder" => {
            for p in j.get("intern").liste() {
                let (a, c) = p.paar().ok_or("Interne Verbindung ungültig.")?;
                let paar = (t.pin_dazu(a)?, t.pin_dazu(c)?);
                t.intern.push(paar);
            }
            (0, 0)
        }
        _ => (0, 1),
    };

    for (k, v) in j.get("werte").felder() {
        let q = match v.get("quelle").text() {
            "" => "unbekannt",
            s => s,
        };
        let w = if matches!(v, Json::Objekt(_)) {
            v.get("wert")
        } else {
            v
        };
        if q == "offen" || matches!(w, Json::Null) {
            continue;
        }
        let text = if let Some(x) = w.zahl() {
            t.werte.insert(k.clone(), x);
            if matches!(k.as_str(), "stellung" | "toleranz") {
                si(x * 100., "%")
            } else {
                si(x, einheit(k))
            }
        } else if matches!(w, Json::Text(_)) {
            let s = w.text().to_string();
            meta.text_werte.insert(k.clone(), s.clone());
            s
        } else {
            return Err(format!("{k} ist ungültig."));
        };
        if !matches!(q, "aufdruck" | "datenblatt" | "gemessen") {
            let herkunft = match q {
                "katalog" => "aus dem Katalog (typischer Wert)",
                "annahme" => "als Annahme",
                "einstellung" => "als Einstellung",
                _ => "ohne gesicherte Quelle",
            };
            b.grund(
                &t.id,
                k,
                q,
                format!("{}: {k} = {text} {herkunft}", t.id),
            );
        }
    }

    if j.hat("signal") && !matches!(j.get("signal"), Json::Null) {
        if !matches!(j.get("signal"), Json::Objekt(_)) {
            return Err("signal muss ein Objekt sein.".into());
        }
        meta.signal = Some(j.get("signal").clone());
    }
    if matches!(t.modell.as_str(), "schalter" | "taster" | "umschalter") {
        meta.ereignisse = lese_ereignisse(&t.modell, j)?;
    }

    pruefe_sim_werte(t)?;

    let m = t.modell.as_str();
    let muss = |k: &str| t.wert(k).ok_or_else(|| format!("{k} fehlt."));
    let optional = |k: &str| t.wert(k).unwrap_or(0.0);

    if m == "ic" && (t.paar.0 == t.paar.1 || t.wert("I_ruhe").is_none()) {
        b.melde(
            "hinweis",
            &t.id,
            format!(
                "{} wird ohne Versorgung und Ruhestrom nicht gerechnet.",
                t.id
            ),
        );
        meta.grund_modellstufe = "IC ohne Versorgung oder Ruhestrom".into();
        return Ok(meta);
    }

    let note_fehlend = |b: &mut Bericht, id: &str, fehlend: &[&str], effekt: &str| {
        if !fehlend.is_empty() {
            let liste = fehlend.join(", ");
            b.grund(
                id,
                &liste,
                "fehlt",
                format!("{id}: {liste} nicht angegeben ({effekt})"),
            );
        }
    };

    t.art = match m {
        "spannungsquelle" => {
            let u = match t.wert("U") {
                Some(v) => v,
                None if meta.signal.is_some() => 0.0,
                None => return Err("U fehlt.".into()),
            };
            meta.grund_modellstufe = "Lineare Spannungsquelle".into();
            Modell::Spannung(u, optional("R_i"))
        }
        "stromquelle" => {
            let i = match t.wert("I") {
                Some(v) => v,
                None if meta.signal.is_some() => 0.0,
                None => return Err("I fehlt.".into()),
            };
            meta.grund_modellstufe = "Lineare Stromquelle".into();
            Modell::Strom(i)
        }
        "kondensator" | "elko" => {
            let c = t.wert("C");
            if dynamisch && c.is_none() {
                meta.grund_modellstufe = "Pflichtwert C fehlt".into();
                return Err("C fehlt.".into());
            }
            meta.grund_modellstufe = "Linearer Kondensator".into();
            Modell::Kondensator(c)
        }
        "spule" => {
            if dynamisch && t.wert("L").is_none() {
                meta.grund_modellstufe = "Pflichtwert L fehlt".into();
                return Err("L fehlt.".into());
            }
            meta.grund_modellstufe = "Lineare Spule".into();
            Modell::Ohm(optional("R_DC"))
        }
        "diode" | "led" | "zenerdiode" => {
            if let (Some(is), Some(n)) = (t.wert("IS"), t.wert("N")) {
                meta.ist_spice = true;
                meta.grund_modellstufe = "SPICE2-Diodenmodell (IS und N vorhanden)".into();
                let mut fehl = vec![];
                if t.wert("RS").is_none() {
                    fehl.push("RS=0");
                }
                if t.wert("CJO").is_none() && t.wert("TT").is_none() {
                    fehl.push("keine Kapazität");
                }
                if t.wert("BV").is_none() || t.wert("IBV").is_none() {
                    fehl.push("kein Durchbruch");
                }
                if !fehl.is_empty() {
                    b.grund(
                        &t.id,
                        "spice_optional",
                        "fehlt",
                        format!("{}: optionale SPICE-Parameter fehlen ({})", t.id, fehl.join(", ")),
                    );
                }
                Modell::Kennlinie(is, n * 0.02586492)
            } else {
                // Rückfall auf Lehrbuchmodell
                let mut fehl = vec![];
                if t.wert("IS").is_none() {
                    fehl.push("IS");
                }
                if t.wert("N").is_none() {
                    fehl.push("N");
                }
                note_fehlend(b, &t.id, &fehl, "Lehrbuchmodell statt SPICE");
                meta.grund_modellstufe =
                    format!("Lehrbuchmodell ({} für SPICE fehlen)", fehl.join(", "));
                if m == "zenerdiode" {
                    Modell::Diode {
                        uf: muss("U_F")?,
                        rd: optional("r_d"),
                        zener: Some((muss("U_Z")?, optional("r_z"))),
                    }
                } else {
                    Modell::Diode {
                        uf: muss("U_F")?,
                        rd: optional("r_d"),
                        zener: None,
                    }
                }
            }
        }
        "npn" | "pnp" => {
            let pol = if m == "npn" { 1.0 } else { -1.0 };
            if let (Some(_is), Some(bf)) = (t.wert("IS"), t.wert("BF")) {
                meta.ist_spice = true;
                meta.grund_modellstufe = "SPICE2-Gummel-Poon-Modell (IS und BF vorhanden)".into();
                let mut fehl = vec![];
                if t.wert("VAF").is_none() {
                    fehl.push("VAF=∞");
                }
                if t.wert("RB").is_none() && t.wert("RE").is_none() && t.wert("RC").is_none() {
                    fehl.push("RB=RE=RC=0");
                }
                if t.wert("CJE").is_none()
                    && t.wert("CJC").is_none()
                    && t.wert("TF").is_none()
                    && t.wert("TR").is_none()
                {
                    fehl.push("keine Kapazitäten");
                }
                if !fehl.is_empty() {
                    b.grund(
                        &t.id,
                        "spice_optional",
                        "fehlt",
                        format!("{}: optionale SPICE-Parameter fehlen ({})", t.id, fehl.join(", ")),
                    );
                }
                // Platzhalter in Teil.art, damit netz::bilden die Topologie kennt
                Modell::Bipolar {
                    pol,
                    beta: bf,
                    be: 0.7,
                    sat: 0.2,
                }
            } else {
                let mut fehl = vec![];
                if t.wert("IS").is_none() {
                    fehl.push("IS");
                }
                if t.wert("BF").is_none() {
                    fehl.push("BF");
                }
                note_fehlend(b, &t.id, &fehl, "Lehrbuchmodell statt SPICE");
                meta.grund_modellstufe =
                    format!("Lehrbuchmodell ({} für SPICE fehlen)", fehl.join(", "));
                Modell::Bipolar {
                    pol,
                    beta: muss("beta")?,
                    be: muss("U_BE")?,
                    sat: muss("U_CE_sat")?,
                }
            }
        }
        "nmos" | "pmos" => {
            let pol = if m == "nmos" { 1.0 } else { -1.0 };
            if let (Some(vto), Some(_kp)) = (t.wert("VTO"), t.wert("KP")) {
                meta.ist_spice = true;
                meta.grund_modellstufe = "SPICE2-MOSFET-Level-1-Modell (VTO und KP vorhanden)".into();
                let mut fehl = vec![];
                if t.wert("LAMBDA").is_none() {
                    fehl.push("LAMBDA=0");
                }
                if t.wert("RD").is_none() && t.wert("RS").is_none() {
                    fehl.push("RD=RS=0");
                }
                if t.wert("CGSO").is_none()
                    && t.wert("CGDO").is_none()
                    && t.wert("CBD").is_none()
                {
                    fehl.push("keine Kapazitäten");
                }
                if !fehl.is_empty() {
                    b.grund(
                        &t.id,
                        "spice_optional",
                        "fehlt",
                        format!("{}: optionale SPICE-Parameter fehlen ({})", t.id, fehl.join(", ")),
                    );
                }
                Modell::Mos {
                    pol,
                    schwelle: vto,
                    r: 1.0,
                }
            } else {
                let mut fehl = vec![];
                if t.wert("VTO").is_none() {
                    fehl.push("VTO");
                }
                if t.wert("KP").is_none() {
                    fehl.push("KP");
                }
                note_fehlend(b, &t.id, &fehl, "Lehrbuchmodell statt SPICE");
                meta.grund_modellstufe =
                    format!("Lehrbuchmodell ({} für SPICE fehlen)", fehl.join(", "));
                Modell::Mos {
                    pol,
                    schwelle: muss("U_th")?,
                    r: muss("R_on")?,
                }
            }
        }
        "opv" => {
            muss("A_OL")?;
            muss("GBW")?;
            meta.ist_opv = true;
            meta.ist_spice = true;
            meta.grund_modellstufe = "OPV-Makromodell (A_OL und GBW vorhanden)".into();
            let mut fehl = vec![];
            if t.wert("R_ein").is_none() {
                fehl.push("R_ein=∞");
            }
            if t.wert("R_aus").is_none() {
                fehl.push("R_aus=0");
            }
            if t.wert("SR").is_none() {
                fehl.push("keine Slew-Rate-Grenze");
            }
            if !fehl.is_empty() {
                b.grund(
                    &t.id,
                    "opv_optional",
                    "fehlt",
                    format!("{}: optionale OPV-Parameter fehlen ({})", t.id, fehl.join(", ")),
                );
            }
            Modell::Offen
        }
        "komparator" => {
            muss("A_OL")?;
            meta.ist_komparator = true;
            meta.ist_spice = true;
            meta.grund_modellstufe = "Komparator-Makromodell mit offenem Kollektor (A_OL vorhanden)".into();
            Modell::Offen
        }
        "optokoppler" => {
            muss("IS")?;
            muss("N")?;
            muss("CTR")?;
            meta.ist_optokoppler = true;
            meta.ist_spice = true;
            meta.grund_modellstufe =
                "Optokoppler-Modell mit galvanischer Trennung (IS, N, CTR vorhanden)".into();
            Modell::Offen
        }
        "logik" => {
            let funk_str = meta
                .text_werte
                .get("funktion")
                .map(String::as_str)
                .unwrap_or_else(|| j.get("funktion").text());
            let funk = crate::sim::geraete::logik::LogikFunktion::lesen(funk_str)?;
            meta.text_werte.insert("funktion".into(), funk.name().into());
            let n_ein = t.pins.len().saturating_sub(3);
            if n_ein == 0 {
                return Err("Mindestens ein Eingangspin (A1, A2, … oder A) fehlt.".into());
            }
            if funk == crate::sim::geraete::logik::LogikFunktion::Not && n_ein != 1 {
                return Err("Logikfunktion „not“ verlangt genau einen Eingangspin.".into());
            }
            let hat_rel = t.wert("U_IL_rel").is_some() && t.wert("U_IH_rel").is_some();
            let hat_abs = t.wert("U_IL").is_some() && t.wert("U_IH").is_some();
            if hat_rel {
                if t.wert("U_IL_rel").unwrap() >= t.wert("U_IH_rel").unwrap() {
                    return Err("U_IL_rel muss kleiner als U_IH_rel sein.".into());
                }
            } else if hat_abs {
                if t.wert("U_IL").unwrap() >= t.wert("U_IH").unwrap() {
                    return Err("U_IL muss kleiner als U_IH sein.".into());
                }
            } else {
                return Err("Schwellen (U_IL/U_IH oder U_IL_rel/U_IH_rel) fehlen.".into());
            }
            muss("U_DD_ref")?;
            muss("U_OH")?;
            muss("I_OH")?;
            muss("U_OL")?;
            muss("I_OL")?;
            meta.ist_logik = true;
            meta.ist_spice = true;
            meta.grund_modellstufe = format!(
                "Logikgatter-Modell ({}, {} Eingänge, glatte Kennlinie)",
                funk.name(),
                n_ein
            );
            Modell::Offen
        }
        "kippstufe" => {
            muss("U_DD_ref")?;
            muss("U_OH")?;
            muss("I_OH")?;
            muss("U_OL")?;
            muss("I_OL")?;
            if let Some(az) = meta.text_werte.get("anfangszustand") {
                if !matches!(az.as_str(), "low" | "high") {
                    return Err(format!(
                        "anfangszustand „{az}“ ungültig (erlaubt: low, high)."
                    ));
                }
            }
            if let Some(fb) = meta.text_werte.get("flanke_bezug") {
                if !matches!(fb.as_str(), "10_90" | "20_80") {
                    return Err(format!(
                        "flanke_bezug „{fb}“ ungültig (erlaubt: 10_90, 20_80)."
                    ));
                }
            }
            meta.ist_kippstufe = true;
            meta.ist_spice = true;
            meta.grund_modellstufe = "SR-Kippstufe (ereignisgesteuert, mit Flanken)".into();
            Modell::Offen
        }
        "zaehler" => {
            muss("U_DD_ref")?;
            muss("U_OH")?;
            muss("I_OH")?;
            muss("U_OL")?;
            muss("I_OL")?;
            let hat_rel = (t.wert("U_T_minus_rel").is_some() && t.wert("U_T_plus_rel").is_some())
                || (t.wert("U_IL_rel").is_some() && t.wert("U_IH_rel").is_some());
            let hat_abs = (t.wert("U_T_minus").is_some() && t.wert("U_T_plus").is_some())
                || (t.wert("U_IL").is_some() && t.wert("U_IH").is_some());
            if hat_rel {
                let lo = t
                    .wert("U_T_minus_rel")
                    .or_else(|| t.wert("U_IL_rel"))
                    .unwrap();
                let hi = t
                    .wert("U_T_plus_rel")
                    .or_else(|| t.wert("U_IH_rel"))
                    .unwrap();
                if lo >= hi {
                    return Err("Untere Taktschwelle muss kleiner als obere sein.".into());
                }
            } else if hat_abs {
                let lo = t.wert("U_T_minus").or_else(|| t.wert("U_IL")).unwrap();
                let hi = t.wert("U_T_plus").or_else(|| t.wert("U_IH")).unwrap();
                if lo >= hi {
                    return Err("Untere Taktschwelle muss kleiner als obere sein.".into());
                }
            } else {
                return Err(
                    "Taktschwellen (U_T_minus_rel/U_T_plus_rel oder U_IL_rel/U_IH_rel) fehlen."
                        .into(),
                );
            }
            if let Some(az) = meta.text_werte.get("anfangszustand") {
                if az.len() != 5 || !az.bytes().all(|b| b == b'0' || b == b'1') {
                    return Err(format!(
                        "anfangszustand „{az}“ ungültig (erwartet 5 Bit aus 0/1, z. B. 00000)."
                    ));
                }
            }
            meta.ist_zaehler = true;
            meta.ist_spice = true;
            meta.grund_modellstufe =
                "Johnson-Zähler CD4018B (Schmitt-Trigger-Takt, ereignisgesteuert)".into();
            Modell::Offen
        }
        _ => {
            let art = modelle::modell(t, j.get("zustand"))?;
            meta.grund_modellstufe = match m {
                "potentiometer" => "Lineares Potentiometer",
                "schalter" | "taster" | "umschalter" => "Idealer Schalter",
                "verbinder" => "Ideale Verbindungen",
                "ic" => "IC-Ruhestrom",
                _ => "Lineares Bauteil",
            }
            .into();
            art
        }
    };
    Ok(meta)
}

pub fn lesen_sim(
    j: &Json,
    b: &mut Bericht,
    dynamisch: bool,
) -> Result<(Vec<Teil>, Vec<SimMeta>), String> {
    if j.get("ohmwerk").zahl() != Some(1.) {
        return Err("Kein Ohmwerk-Aufbau der Version 1.".into());
    }
    for feld in ["traeger", "bauteile", "leitungen", "messungen"] {
        if j.hat(feld) && !matches!(j.get(feld), Json::Liste(_)) {
            return Err(format!("„{feld}“ muss eine Liste sein."));
        }
    }
    let mut ids = HashSet::new();
    let mut teile = vec![];
    let mut metas = vec![];
    let mut pruefe_id = |id: &str| kennung(id) && ids.insert(id.to_owned());
    for x in j.get("bauteile").liste() {
        let id = x.get("id").text();
        if !pruefe_id(id) {
            b.fehler(id, format!("Bauteilkennung „{id}“ ungültig oder doppelt."));
            continue;
        }
        let mut t = Teil {
            id: id.into(),
            modell: x.get("modell").text().into(),
            ..Teil::default()
        };
        let meta = match teil_lesen_sim(&mut t, x, b, dynamisch) {
            Ok(m) => m,
            Err(e) => {
                b.fehler(id, format!("{id}: {e}"));
                SimMeta {
                    grund_modellstufe: e,
                    ..SimMeta::default()
                }
            }
        };
        t.ziele = t
            .pins
            .iter()
            .map(|p| match x.get("pins").get(p) {
                Json::Null => None,
                s => Some(s.text().into()),
            })
            .collect();
        teile.push(t);
        metas.push(meta);
    }
    let leitungen = j.get("leitungen").liste().iter().map(|l| (None, l));
    let bahnen = j
        .get("traeger")
        .liste()
        .iter()
        .filter(|t| t.get("art").text() == "platine")
        .flat_map(|t| {
            t.get("leiterbahnen")
                .liste()
                .iter()
                .map(move |l| (Some(t.get("id").text()), l))
        });
    for (platine, l) in leitungen.chain(bahnen) {
        let id = l.get("id").text();
        if !pruefe_id(id) {
            b.fehler(id, format!("Leitungskennung „{id}“ ungültig oder doppelt."));
            continue;
        }
        let r = match widerstand(id, l, platine.is_some(), b) {
            Ok(r) => r,
            Err(e) => {
                b.fehler(id, format!("{id}: {e}"));
                continue;
            }
        };
        let ziele = ["von", "nach"]
            .iter()
            .map(|k| {
                let p = l.get(k).text();
                Some(match platine {
                    Some(tr) => format!("{tr}:{p}"),
                    None => p.into(),
                })
            })
            .collect();
        teile.push(Teil {
            id: id.into(),
            modell: "leitung".into(),
            leitung: true,
            art: Modell::Ohm(r),
            pins: vec!["von".into(), "nach".into()],
            ziele,
            paar: (0, 1),
            ..Teil::default()
        });
        metas.push(SimMeta {
            grund_modellstufe: if r == 0.0 {
                "Ideale Leitung (0 Ω)".into()
            } else {
                "Kupferleitung mit Widerstand".into()
            },
            ..SimMeta::default()
        });
    }
    Ok((teile, metas))
}

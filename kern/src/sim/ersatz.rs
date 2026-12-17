use crate::aufbau::{self, kennung, Bericht, SimMeta, Teil};
use crate::format::{anzeigen, einheit, si};
use crate::json::{obj, Json};
use crate::modelle::{Modell, Phase};
use crate::netz::{Kreise, Netz, Plan};
use crate::sim::geraete::lehrbuch::LehrbuchArt;
use crate::sim::geraete::linear::{LinearArt, PotiTeil};
use crate::sim::geraete::opv::opv_strom_aufteilung;
use crate::sim::geraete::Geraet;
use crate::sim::lu::Komplex;
use crate::sim::mna::{potential, potential_komplex, GeraeteStempel, SimOptionen};
use crate::sim::{groessen_fuer_teil, ohne_minus_null, spannung_zwischen, GebautesNetz};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug)]
pub struct NichtSimuliert {
    pub bauteil: String,
    pub typ: String,
    pub grund: String,
}

#[derive(Clone, Debug)]
struct RohesElement {
    id: String,
    modell: String,
    pins: Vec<(String, String)>,
    werte: Json,
    werte_aus_ic: bool,
    zustand: Json,
    signal: Json,
    ereignisse: Json,
}

#[derive(Clone, Debug)]
struct RohesErsatzIc {
    id: String,
    typ: String,
    orig_modell: String,
    fundstelle: String,
    fehler: Option<String>,
    elemente: Vec<RohesElement>,
}

#[derive(Clone, Debug)]
pub struct ErsatzElementRef {
    pub elem_id: String,
    pub teil_idx: usize,
    /// Zuordnung je Element-Pin (in Reihenfolge von `teile[teil_idx].pins`):
    /// `Some(ic_pin_idx)` für `@<pin>`, `None` für `#<name>` oder offenen Pin.
    pub pin_zu_ic: Vec<Option<usize>>,
}

#[derive(Clone, Debug)]
pub struct ErsatzIc {
    pub teil_idx: usize,
    pub id: String,
    pub orig_modell: String,
    pub fundstelle: String,
    pub fehlgeschlagen: Option<String>,
    pub elemente: Vec<ErsatzElementRef>,
}

#[derive(Clone, Debug, Default)]
pub struct ErsatzPlan {
    rohe_ics: Vec<RohesErsatzIc>,
    orig_modelle: HashMap<String, String>,
    pub ics: Vec<ErsatzIc>,
    pub ic_nach_teil: HashMap<usize, usize>,
    pub elem_zu_ic: HashMap<usize, usize>,
    pub nicht_simuliert: Vec<NichtSimuliert>,
    pub sichtbare_netze: usize,
    pub sichtbare_teile: usize,
}

impl ErsatzPlan {
    pub fn ist_ersatz_ic(&self, teil_idx: usize) -> Option<&ErsatzIc> {
        self.ic_nach_teil.get(&teil_idx).map(|&i| &self.ics[i])
    }

    pub fn ist_element(&self, teil_idx: usize) -> bool {
        self.elem_zu_ic.contains_key(&teil_idx)
    }

    pub fn nicht_simuliert_json(&self) -> Vec<Json> {
        self.nicht_simuliert
            .iter()
            .map(|e| {
                obj!(
                    "bauteil" => &e.bauteil,
                    "typ" => &e.typ,
                    "grund" => &e.grund
                )
            })
            .collect()
    }
}

fn warnung_text(id: &str, typ: &str, grund: &str) -> String {
    if typ.is_empty() {
        format!("{id}: {grund}")
    } else {
        format!("{id} · {typ}: {grund}")
    }
}

fn wert_teilen(v: &Json, n: f64) -> Json {
    match v {
        Json::Zahl(x) => Json::from(*x / n),
        Json::Objekt(felder) => {
            let mut neu = felder.clone();
            for (k, val) in &mut neu {
                if k == "wert" {
                    if let Json::Zahl(x) = val {
                        *val = Json::from(*x / n);
                    }
                }
            }
            Json::Objekt(neu)
        }
        _ => v.clone(),
    }
}

fn parse_ersatz(ic_json: &Json) -> RohesErsatzIc {
    let id = ic_json.get("id").text().to_string();
    let typ = ic_json.get("typ").text().to_string();
    let orig_modell = ic_json.get("modell").text().to_string();
    let ersatz = ic_json.get("ersatz");
    let fundstelle_roh = ersatz.get("fundstelle").text().trim().to_string();
    let fundstelle = if fundstelle_roh.is_empty() {
        "Ersatzschaltung".to_string()
    } else {
        fundstelle_roh
    };

    let mut roh = RohesErsatzIc {
        id,
        typ,
        orig_modell,
        fundstelle,
        fehler: None,
        elemente: vec![],
    };

    if !matches!(ersatz, Json::Objekt(_)) {
        roh.fehler = Some("Feld „ersatz“ muss ein Objekt sein.".into());
        return roh;
    }
    let elem_liste = ersatz.get("elemente");
    if !matches!(elem_liste, Json::Liste(_)) || elem_liste.liste().is_empty() {
        roh.fehler = Some("ersatz.elemente fehlt oder ist leer.".into());
        return roh;
    }

    // Zählen, wie viele Elemente jeden Namen in `teilen` tragen (für gleichmäßige Aufteilung).
    let mut teilen_anzahl: HashMap<String, usize> = HashMap::new();
    for el in elem_liste.liste() {
        for t_key in el.get("teilen").liste() {
            let k = t_key.text();
            if !k.is_empty() {
                *teilen_anzahl.entry(k.to_string()).or_insert(0) += 1;
            }
        }
    }

    let mut el_ids = HashSet::new();
    for (idx, el) in elem_liste.liste().iter().enumerate() {
        if !matches!(el, Json::Objekt(_)) {
            roh.fehler = Some(format!("ersatz.elemente[{idx}] muss ein Objekt sein."));
            return roh;
        }
        let eid = el.get("id").text();
        if !kennung(eid) || !el_ids.insert(eid.to_string()) {
            roh.fehler = Some(format!("Elementkennung „{eid}“ ungültig oder doppelt."));
            return roh;
        }
        let emod = el.get("modell").text();
        if emod.is_empty() {
            roh.fehler = Some(format!("Element „{eid}“ hat kein Modell."));
            return roh;
        }
        if emod == "ic" || (el.hat("ersatz") && !matches!(el.get("ersatz"), Json::Null)) {
            roh.fehler = Some(format!(
                "Element „{eid}“: Verschachtelung von Ersatzschaltungen ist nicht zulässig."
            ));
            return roh;
        }
        let epins = el.get("pins");
        if !matches!(epins, Json::Objekt(_)) {
            roh.fehler = Some(format!("Element „{eid}“: pins muss ein Objekt sein."));
            return roh;
        }
        let mut pins = Vec::with_capacity(epins.felder().len());
        for (pk, pv) in epins.felder() {
            let ziel = pv.text();
            let gueltig = (ziel.starts_with('@') && ziel.len() > 1)
                || (ziel.starts_with('#') && ziel.len() > 1);
            if !gueltig {
                roh.fehler = Some(format!(
                    "Element „{eid}“, Pin „{pk}“: Ziel „{ziel}“ muss mit @<pin> oder #<name> beginnen."
                ));
                return roh;
            }
            pins.push((pk.clone(), ziel.to_string()));
        }

        let (werte, werte_aus_ic) = match el.get("werte") {
            Json::Text(s) if s == "ic" => {
                let teilen_set: HashSet<&str> = el
                    .get("teilen")
                    .liste()
                    .iter()
                    .map(|v| v.text())
                    .filter(|s| !s.is_empty())
                    .collect();
                let mut felder = Vec::new();
                for (wk, wv) in ic_json.get("werte").felder() {
                    if teilen_set.contains(wk.as_str()) {
                        let n = teilen_anzahl.get(wk).copied().unwrap_or(1) as f64;
                        felder.push((wk.clone(), wert_teilen(wv, n)));
                    } else {
                        felder.push((wk.clone(), wv.clone()));
                    }
                }
                (Json::Objekt(felder), true)
            }
            Json::Objekt(_) => (el.get("werte").clone(), false),
            Json::Null => (Json::Objekt(vec![]), false),
            _ => {
                roh.fehler = Some(format!(
                    "Element „{eid}“: werte muss „ic“ oder ein Objekt sein."
                ));
                return roh;
            }
        };

        roh.elemente.push(RohesElement {
            id: eid.to_string(),
            modell: emod.to_string(),
            pins,
            werte,
            werte_aus_ic,
            zustand: el.get("zustand").clone(),
            signal: el.get("signal").clone(),
            ereignisse: el.get("ereignisse").clone(),
        });
    }

    roh
}

/// Phase 1 (vor `aufbau::lesen_sim` und `netz::bilden_sim`):
/// - Ersetzt Bauteile mit `ersatz` vorübergehend durch einen `verbinder`-Platzhalter,
///   der alle äußeren Pins (aus `pins` und aus `@<pin>`-Verweisen) trägt, damit `netz::bilden_sim`
///   ausschließlich echte äußere Netze und exakte Anschlusszustände (`pin_verbunden`) ermittelt.
/// - Erfasst nicht simulierte Teile (`ic` ohne `ersatz`, `verbinder` ohne `ersatz`, `unbekannt`)
///   in `ErsatzPlan.nicht_simuliert` und meldet die zugehörige Warnung.
pub fn vorbereiten(aufbau_json: &Json, b: &mut Bericht) -> (Json, ErsatzPlan) {
    let mut plan = ErsatzPlan::default();
    let mut neu = aufbau_json.clone();

    if !matches!(aufbau_json.get("bauteile"), Json::Liste(_)) {
        return (neu, plan);
    }

    let mut neue_bauteile = Vec::with_capacity(aufbau_json.get("bauteile").liste().len());
    for x in aufbau_json.get("bauteile").liste() {
        let id = x.get("id").text();
        let typ = x.get("typ").text();
        let modell = x.get("modell").text();
        let hat_ersatz = x.hat("ersatz") && !matches!(x.get("ersatz"), Json::Null);

        if hat_ersatz {
            let roh = parse_ersatz(x);
            // Alle @<pin>-Namen sicherstellen, auch wenn ein Pin nicht im Steckbrett steckt
            let mut pins_obj = match x.get("pins") {
                Json::Objekt(f) => f.clone(),
                _ => vec![],
            };
            let mut bekannt: HashSet<String> = pins_obj.iter().map(|(k, _)| k.clone()).collect();
            for el in &roh.elemente {
                for (_, ziel) in &el.pins {
                    if let Some(p) = ziel.strip_prefix('@') {
                        if bekannt.insert(p.to_string()) {
                            pins_obj.push((p.to_string(), Json::Null));
                        }
                    }
                }
            }
            let mut stub = obj!(
                "id" => id,
                "modell" => "verbinder",
                "pins" => Json::Objekt(pins_obj)
            );
            if !typ.is_empty() {
                stub.set("typ", typ);
            }
            if x.hat("werte") {
                stub.set("werte", x.get("werte").clone());
            }
            plan.rohe_ics.push(roh);
            neue_bauteile.push(stub);
        } else if modell == "verbinder" {
            let hat_intern = !x.get("intern").liste().is_empty();
            let grund = if hat_intern {
                "Funktion nicht simuliert, nur innere Verbindungen"
            } else {
                "Funktion nicht simuliert, kein Rechenmodell"
            };
            if !id.is_empty() {
                plan.nicht_simuliert.push(NichtSimuliert {
                    bauteil: id.to_string(),
                    typ: typ.to_string(),
                    grund: grund.to_string(),
                });
                b.melde("warnung", id, warnung_text(id, typ, grund));
            }
            neue_bauteile.push(x.clone());
        } else if modell == "unbekannt" {
            let grund = "Funktion nicht simuliert, kein Rechenmodell";
            if !id.is_empty() {
                plan.orig_modelle.insert(id.to_string(), "unbekannt".into());
                plan.nicht_simuliert.push(NichtSimuliert {
                    bauteil: id.to_string(),
                    typ: typ.to_string(),
                    grund: grund.to_string(),
                });
                b.melde("warnung", id, warnung_text(id, typ, grund));
            }
            let mut kopie = x.clone();
            kopie.set("modell", "verbinder");
            neue_bauteile.push(kopie);
        } else if modell == "ic" {
            let vers = x.get("versorgung");
            let hat_vers = matches!(
                (vers.get("plus"), vers.get("minus")),
                (Json::Text(a), Json::Text(c)) if !a.is_empty() && !c.is_empty() && a != c
            );
            let i_ruhe_j = x.get("werte").get("I_ruhe");
            let hat_iruhe = match i_ruhe_j {
                Json::Zahl(_) => true,
                Json::Objekt(_) => {
                    i_ruhe_j.get("quelle").text() != "offen" && i_ruhe_j.get("wert").zahl().is_some()
                }
                _ => false,
            };
            let grund = if hat_vers && hat_iruhe {
                "Funktion nicht simuliert, nur Ruhestrom"
            } else {
                "Funktion nicht simuliert, keine Ersatzschaltung"
            };
            if !id.is_empty() {
                plan.nicht_simuliert.push(NichtSimuliert {
                    bauteil: id.to_string(),
                    typ: typ.to_string(),
                    grund: grund.to_string(),
                });
                b.melde("warnung", id, warnung_text(id, typ, grund));
            }
            neue_bauteile.push(x.clone());
        } else {
            neue_bauteile.push(x.clone());
        }
    }

    neu.set("bauteile", Json::Liste(neue_bauteile));
    (neu, plan)
}

/// Phase 2 (direkt nach `netz::bilden_sim`, vor `baue_netz`):
/// Löst jedes IC mit `ersatz` in seine Elemente auf, legt innere Knoten `#name` jenseits von
/// `sichtbare_netze` an und hängt die Elemente jenseits von `sichtbare_teile` an `teile`/`metas`.
pub fn expandieren(
    plan: &mut Plan,
    teile: &mut Vec<Teil>,
    metas: &mut Vec<SimMeta>,
    pin_verbunden: &mut Vec<Vec<bool>>,
    ersatz: &mut ErsatzPlan,
    dynamisch: bool,
    b: &mut Bericht,
) {
    ersatz.sichtbare_netze = plan.netze.len();
    ersatz.sichtbare_teile = teile.len();

    // Ursprüngliches Modell für `unbekannt` wiederherstellen
    for t in teile.iter_mut().take(ersatz.sichtbare_teile) {
        if let Some(orig) = ersatz.orig_modelle.get(&t.id) {
            t.modell = orig.clone();
        }
    }

    let rohe = std::mem::take(&mut ersatz.rohe_ics);
    for roh in rohe {
        let Some(ic_teil_idx) = teile[..ersatz.sichtbare_teile]
            .iter()
            .position(|t| t.id == roh.id)
        else {
            continue;
        };

        teile[ic_teil_idx].modell = roh.orig_modell.clone();

        let fail_ic = |grund: String,
                           teile: &mut [Teil],
                           metas: &mut [SimMeta],
                           ersatz: &mut ErsatzPlan,
                           b: &mut Bericht| {
            b.fehler(
                &roh.id,
                format!("{}: Ersatzschaltung unvollständig ({grund}).", roh.id),
            );
            teile[ic_teil_idx].art = Modell::Fehlt;
            metas[ic_teil_idx].grund_modellstufe = grund.clone();
            let ns_grund = format!("Ersatzschaltung unvollständig: {grund}");
            ersatz.nicht_simuliert.push(NichtSimuliert {
                bauteil: roh.id.clone(),
                typ: roh.typ.clone(),
                grund: ns_grund,
            });
            let ic_idx = ersatz.ics.len();
            ersatz.ics.push(ErsatzIc {
                teil_idx: ic_teil_idx,
                id: roh.id.clone(),
                orig_modell: roh.orig_modell.clone(),
                fundstelle: roh.fundstelle.clone(),
                fehlgeschlagen: Some(grund),
                elemente: vec![],
            });
            ersatz.ic_nach_teil.insert(ic_teil_idx, ic_idx);
        };

        if let Some(err) = roh.fehler {
            fail_ic(err, teile, metas, ersatz, b);
            continue;
        }

        // 1. Alle Elemente probeweise einlesen; fehlt irgendwo ein Pflichtwert -> ganzes IC nicht gerechnet
        let mut parsed: Vec<(Teil, SimMeta, RohesElement)> = Vec::with_capacity(roh.elemente.len());
        let mut sub_b = Bericht::default();
        let mut fehler_grund: Option<String> = None;

        for re in roh.elemente {
            let mut et = Teil {
                id: format!("{}/{}", roh.id, re.id),
                modell: re.modell.clone(),
                ..Teil::default()
            };
            let mut ej = obj!(
                "id" => &et.id,
                "modell" => &re.modell,
                "pins" => if re.modell == "logik" {
                    Json::Objekt(re.pins.iter().map(|(pk, _)| (pk.clone(), Json::Null)).collect())
                } else {
                    obj!()
                },
                "werte" => re.werte.clone()
            );
            if !matches!(re.zustand, Json::Null) {
                ej.set("zustand", re.zustand.clone());
            }
            if !matches!(re.signal, Json::Null) {
                ej.set("signal", re.signal.clone());
            }
            if !matches!(re.ereignisse, Json::Null) {
                ej.set("ereignisse", re.ereignisse.clone());
            }

            let mut elem_b = Bericht::default();
            match aufbau::teil_lesen_sim(&mut et, &ej, &mut elem_b, dynamisch) {
                Ok(em) => {
                    // Prüfen, ob alle angegebenen Element-Pins gültige Pins dieses Modells sind
                    let mut pin_err = None;
                    for (pk, _) in &re.pins {
                        if et.pin(pk).is_none() {
                            pin_err = Some(format!(
                                "Element „{}“ ({}): unbekannter Pin „{pk}“.",
                                re.id, re.modell
                            ));
                            break;
                        }
                    }
                    if let Some(pe) = pin_err {
                        fehler_grund = Some(pe);
                        break;
                    }
                    if matches!(et.art, Modell::Fehlt) {
                        fehler_grund = Some(format!(
                            "Element „{}“ ({}): {}",
                            re.id, re.modell, em.grund_modellstufe
                        ));
                        break;
                    }
                    sub_b.pruefungen.extend(elem_b.pruefungen);
                    for g in elem_b.grundlage {
                        // Bei werte: "ic" wurden die Quellen des ICs bereits einmal unter dem IC gemeldet;
                        // nur modellspezifische Hinweise (`quelle == "fehlt"`) zusätzlich übernehmen.
                        if !re.werte_aus_ic || g.get("quelle").text() == "fehlt" {
                            sub_b.grundlage.push(g);
                        }
                    }
                    parsed.push((et, em, re));
                }
                Err(e) => {
                    fehler_grund = Some(format!("Element „{}“ ({}): {e}", re.id, re.modell));
                    break;
                }
            }
        }

        if let Some(err) = fehler_grund {
            fail_ic(err, teile, metas, ersatz, b);
            continue;
        }

        // 2. Alle Elemente gültig -> innere Knoten #name anlegen und Elemente an `teile` anhängen
        b.pruefungen.extend(sub_b.pruefungen);
        b.grundlage.extend(sub_b.grundlage);

        let mut intern_grad: HashMap<String, usize> = HashMap::new();
        let mut intern_reihenfolge: Vec<String> = Vec::new();
        for (_, _, re) in &parsed {
            for (_, ziel) in &re.pins {
                if let Some(name) = ziel.strip_prefix('#') {
                    let e = intern_grad.entry(name.to_string()).or_insert_with(|| {
                        intern_reihenfolge.push(name.to_string());
                        0
                    });
                    *e += 1;
                }
            }
        }

        let mut intern_k: HashMap<String, usize> = HashMap::new();
        for name in &intern_reihenfolge {
            let n_int = plan.netze.len();
            let k_int = plan.nr.len();
            plan.nr.push(n_int);
            plan.netze.push(Netz {
                punkte: vec![format!("{}#{name}", roh.id)],
                name: format!("{} · #{name}", roh.id),
                k: k_int,
            });
            intern_k.insert(name.clone(), k_int);
        }

        let ic_pins = teile[ic_teil_idx].pins.clone();
        let ic_k = teile[ic_teil_idx].k.clone();
        let ic_pin_verb = pin_verbunden[ic_teil_idx].clone();

        // Zählen, wie viele Elemente dieses ICs jeweils an einem äußeren Pin `@<pin>` hängen.
        // Ein IC-Pin mit >1 internen Anschlüssen (z. B. NE555 Pin 5 CONT mit RT1, RT2 und FF.R-)
        // ist intern elektrisch verbunden, auch wenn er auf dem Steckbrett unbeschaltet bleibt.
        let mut ic_pin_elem_grad = vec![0usize; ic_pins.len()];
        for (_, _, re) in &parsed {
            for (_, ziel) in &re.pins {
                if let Some(ic_p) = ziel.strip_prefix('@') {
                    if let Some(p_idx) = ic_pins.iter().position(|p| p == ic_p) {
                        ic_pin_elem_grad[p_idx] += 1;
                    }
                }
            }
        }

        let ic_idx = ersatz.ics.len();
        let mut elem_refs = Vec::with_capacity(parsed.len());

        for (mut et, em, re) in parsed {
            let pin_map: HashMap<&str, &str> = re
                .pins
                .iter()
                .map(|(k, v)| (k.as_str(), v.as_str()))
                .collect();

            let mut et_k = Vec::with_capacity(et.pins.len());
            let mut et_verb = Vec::with_capacity(et.pins.len());
            let mut pin_zu_ic = Vec::with_capacity(et.pins.len());

            for pin_name in &et.pins {
                match pin_map.get(pin_name.as_str()).copied() {
                    Some(ziel) if ziel.starts_with('@') => {
                        let ic_p = &ziel[1..];
                        let ic_p_idx = ic_pins.iter().position(|p| p == ic_p).unwrap();
                        et_k.push(ic_k[ic_p_idx]);
                        let ist_opv_vers = matches!(et.modell.as_str(), "opv" | "komparator")
                            && matches!(pin_name.as_str(), "V+" | "V-");
                        let verbunden = ic_pin_verb.get(ic_p_idx).copied().unwrap_or(false)
                            || (!ist_opv_vers && ic_pin_elem_grad[ic_p_idx] > 1);
                        et_verb.push(verbunden);
                        pin_zu_ic.push(Some(ic_p_idx));
                    }
                    Some(ziel) if ziel.starts_with('#') => {
                        let iname = &ziel[1..];
                        et_k.push(intern_k[iname]);
                        et_verb.push(intern_grad.get(iname).copied().unwrap_or(0) > 1);
                        pin_zu_ic.push(None);
                    }
                    _ => {
                        // Nicht belegter optionaler Pin (z. B. OPV ohne Versorgung): eigener unverbundener Innenknoten
                        let n_dummy = plan.netze.len();
                        let k_dummy = plan.nr.len();
                        plan.nr.push(n_dummy);
                        plan.netze.push(Netz {
                            punkte: vec![format!("{}.{}", et.id, pin_name)],
                            name: format!("{} · {}", et.id, pin_name),
                            k: k_dummy,
                        });
                        et_k.push(k_dummy);
                        et_verb.push(false);
                        pin_zu_ic.push(None);
                    }
                }
            }

            et.k = et_k;
            let new_idx = teile.len();
            teile.push(et);
            metas.push(em);
            pin_verbunden.push(et_verb);
            ersatz.elem_zu_ic.insert(new_idx, ic_idx);
            elem_refs.push(ErsatzElementRef {
                elem_id: re.id,
                teil_idx: new_idx,
                pin_zu_ic,
            });
        }

        metas[ic_teil_idx].grund_modellstufe = roh.fundstelle.clone();
        ersatz.ics.push(ErsatzIc {
            teil_idx: ic_teil_idx,
            id: roh.id,
            orig_modell: roh.orig_modell,
            fundstelle: roh.fundstelle,
            fehlgeschlagen: None,
            elemente: elem_refs,
        });
        ersatz.ic_nach_teil.insert(ic_teil_idx, ic_idx);
    }
}

/// Berechnet für jedes Bauteil den Strom IN jeden Pin hinein (in Reihenfolge `t.pins`) im DC/OP-Punkt.
/// Für jedes Bauteil gilt Σ I_pin = 0 (Kirchhoff), außer bei unversorgtem OPV/Komparator gegen Bezug.
pub fn pin_stroeme_dc(t: &Teil, g: &Geraet, x: &[f64], opt: &SimOptionen) -> Vec<f64> {
    let mut out = vec![0.0; t.pins.len()];
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::Widerstand { a, b, r } => {
                let i = (potential(x, *a) - potential(x, *b)) / *r;
                let (pa, pb) = t.paar;
                if pa < out.len() {
                    out[pa] = i;
                }
                if pb < out.len() {
                    out[pb] = -i;
                }
            }
            LinearArt::IdealerZweig { zweig, .. } | LinearArt::Spule { zweig, .. } => {
                let i = zweig.map_or(0.0, |z| x[z]);
                let (pa, pb) = t.paar;
                if pa < out.len() {
                    out[pa] = i;
                }
                if pb < out.len() {
                    out[pb] = -i;
                }
            }
            LinearArt::Spannungsquelle { zweig, .. } => {
                // mna.spannung(+ , -, z, u, r): +x[z] fließt in + hinein, -x[z] in - hinein
                let i = x[*zweig];
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
            }
            LinearArt::Stromquelle { i, ist_last, .. } => {
                let i_ab = if *ist_last { *i } else { -*i };
                let (pa, pb) = t.paar;
                if pa < out.len() {
                    out[pa] = i_ab;
                }
                if pb < out.len() {
                    out[pb] = -i_ab;
                }
            }
            LinearArt::Kondensator {
                a,
                b,
                innen,
                esr,
                r_leck,
                ..
            } => {
                let i = if *esr > 0.0 {
                    (potential(x, *a) - potential(x, *innen)) / *esr
                } else if let Some(rl) = r_leck {
                    (potential(x, *a) - potential(x, *b)) / *rl
                } else {
                    0.0
                };
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
            }
            LinearArt::Potentiometer { .. } => {
                let (ia, is_se) = lg.poti_stroeme_dc(x).unwrap_or((Some(0.0), Some(0.0)));
                let ia = ia.unwrap_or(0.0);
                let ib = is_se.unwrap_or(0.0);
                if out.len() >= 3 {
                    out[0] = ia;
                    out[1] = ib - ia;
                    out[2] = -ib;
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
                if *zustand != 0 {
                    let ziel_k = if *zustand == 2 { c.unwrap_or(*b) } else { *b };
                    let i = if let Some(z) = *zweig {
                        x[z]
                    } else {
                        (potential(x, *a) - potential(x, ziel_k)) / *r_on
                    };
                    let pb = match (t.modell.as_str(), *zustand) {
                        ("taster", _) => 2,
                        ("umschalter", 2) => 2,
                        _ => 1,
                    };
                    if !out.is_empty() {
                        out[0] = i;
                    }
                    if pb < out.len() {
                        out[pb] = -i;
                    }
                }
            }
            LinearArt::Offen | LinearArt::Verbinder | LinearArt::NichtGerechnet => (),
        },
        Geraet::Diode(d) => {
            let vd = d.vd_aus_x(x);
            let aw = d.auswerten(vd, opt);
            if out.len() >= 2 {
                out[0] = aw.id;
                out[1] = -aw.id;
            }
        }
        Geraet::Bjt(bjt) => {
            let (vbe, vbc) = bjt.spannungen_aus_x(x);
            let aw = bjt.auswerten(vbe, vbc, opt);
            let ib = bjt.pol * aw.i_b;
            let ic = bjt.pol * aw.i_c;
            if out.len() >= 3 {
                out[0] = ib;
                out[1] = ic;
                out[2] = -ib - ic;
            }
        }
        Geraet::Mos(mos) => {
            let (vgs, vds) = mos.spannungen_aus_x(x);
            let aw = mos.auswerten(vgs, vds, opt);
            let id = mos.pol * aw.i_ds;
            if out.len() >= 3 {
                out[0] = 0.0;
                out[1] = id;
                out[2] = -id;
            }
        }
        Geraet::Opv(o) => {
            // Pins: ["+", "-", "aus", "V+", "V-"]
            let i_in = o
                .r_ein
                .map_or(0.0, |re| (potential(x, o.plus) - potential(x, o.minus)) / re);
            let i_aus_in = x[o.zweig_aus];
            if out.len() >= 5 {
                out[0] = i_in;
                out[1] = -i_in;
                out[2] = i_aus_in;
                if o.versorgung_verbunden {
                    let (i_plus, i_minus, _, _) = opv_strom_aufteilung(-i_aus_in, opt.opv_strom_eps);
                    out[3] = o.i_ruhe + i_plus;
                    out[4] = -o.i_ruhe + i_minus;
                }
            }
        }
        Geraet::Komparator(k) => {
            // Pins: ["+", "-", "aus", "V+", "V-"]
            let (ud, uce) = k.spannungen_aus_x(x);
            let i_in = k.r_ein.map_or(0.0, |re| ud / re);
            let aw = k.auswerten(ud, uce, opt);
            if out.len() >= 5 {
                out[0] = i_in;
                out[1] = -i_in;
                out[2] = aw.i_sink;
                if k.versorgung_verbunden {
                    out[3] = k.i_ruhe;
                    out[4] = -k.i_ruhe - aw.i_sink;
                }
            }
        }
        Geraet::Optokoppler(ok) => {
            // Pins: ["A", "K", "C", "E"]
            let (vd, uce) = ok.spannungen_aus_x(x);
            let aw = ok.auswerten(vd, uce, opt);
            if out.len() >= 4 {
                out[0] = aw.id;
                out[1] = -aw.id;
                out[2] = aw.i_c;
                out[3] = -aw.i_c;
            }
        }
        Geraet::Logik(lg) => {
            out = lg.pin_stroeme(x);
        }
        Geraet::Kippstufe(ks) => {
            out = ks.pin_stroeme(x);
        }
        Geraet::Zaehler(z) => {
            out = z.pin_stroeme(x);
        }
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { .. } => {
                let i = lb.strom_diode(x).unwrap_or(0.0);
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
            }
            LehrbuchArt::Bipolar { .. } => {
                let (ib, ic) = lb.stroeme_bipolar(x).unwrap_or((0.0, 0.0));
                if out.len() >= 3 {
                    out[0] = ib;
                    out[1] = ic;
                    out[2] = -ib - ic;
                }
            }
            LehrbuchArt::Mos {
                d,
                s,
                r_on,
                zweig_ideal,
                ..
            } => {
                let id = if let Some(z) = *zweig_ideal {
                    x[z]
                } else {
                    (potential(x, *d) - potential(x, *s)) / *r_on
                };
                if out.len() >= 3 {
                    out[0] = 0.0;
                    out[1] = id;
                    out[2] = -id;
                }
            }
        },
    }
    out
}

/// Pinströme (in jeden Pin hinein) im Zeitbereich inkl. kapazitiver Anteile.
#[allow(clippy::too_many_arguments)]
pub fn pin_stroeme_tran(
    ti: usize,
    t: &Teil,
    g: &Geraet,
    phase: Phase,
    x: &[f64],
    opt: &SimOptionen,
    cap_i_zweipol: &HashMap<usize, f64>,
    bjt_cap_be: &HashMap<usize, f64>,
    bjt_cap_bc: &HashMap<usize, f64>,
    mos_cap: &HashMap<(usize, u8), f64>,
) -> Vec<f64> {
    let mut out = pin_stroeme_dc(t, g, x, opt);
    match g {
        Geraet::Linear(lg) => {
            if let LinearArt::Kondensator {
                innen, b, r_leck, ..
            } = &lg.art
            {
                let i_c = cap_i_zweipol.get(&ti).copied().unwrap_or(0.0);
                let i_l = r_leck.map_or(0.0, |rl| (potential(x, *innen) - potential(x, *b)) / rl);
                let i = i_c + i_l;
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
            }
        }
        Geraet::Diode(_) => {
            let i_c = cap_i_zweipol.get(&ti).copied().unwrap_or(0.0);
            if out.len() >= 2 {
                out[0] += i_c;
                out[1] -= i_c;
            }
        }
        Geraet::Bjt(_) => {
            let ic_be = bjt_cap_be.get(&ti).copied().unwrap_or(0.0);
            let ic_bc = bjt_cap_bc.get(&ti).copied().unwrap_or(0.0);
            if out.len() >= 3 {
                out[0] += ic_be + ic_bc;
                out[1] -= ic_bc;
                out[2] = -out[0] - out[1];
            }
        }
        Geraet::Mos(_) => {
            let i_gs = mos_cap.get(&(ti, 0)).copied().unwrap_or(0.0);
            let i_gd = mos_cap.get(&(ti, 1)).copied().unwrap_or(0.0);
            let i_ds_c = mos_cap.get(&(ti, 2)).copied().unwrap_or(0.0);
            if out.len() >= 3 {
                out[0] += i_gs + i_gd;
                out[1] += -i_gd + i_ds_c;
                out[2] = -out[0] - out[1];
            }
        }
        Geraet::Optokoppler(_) => {
            let i_led_c = cap_i_zweipol.get(&ti).copied().unwrap_or(0.0);
            let i_ce_c = mos_cap.get(&(ti, 10)).copied().unwrap_or(0.0);
            if out.len() >= 4 {
                out[0] += i_led_c;
                out[1] -= i_led_c;
                out[2] += i_ce_c;
                out[3] -= i_ce_c;
            }
        }
        Geraet::Logik(lg) => {
            if lg.c_ein > 0.0 && out.len() >= 3 + lg.eingaenge.len() {
                let mut sum_c = 0.0;
                for j in 0..lg.eingaenge.len() {
                    let ic = mos_cap.get(&(ti, 100 + j as u8)).copied().unwrap_or(0.0);
                    out[3 + j] += ic;
                    sum_c += ic;
                }
                out[2] -= sum_c;
            }
        }
        Geraet::Kippstufe(ks) => {
            if ks.c_ein > 0.0 && out.len() >= 10 {
                let mut sum_c = 0.0;
                for j in 0..5usize {
                    let ic = mos_cap.get(&(ti, 120 + j as u8)).copied().unwrap_or(0.0);
                    out[3 + j] += ic;
                    sum_c += ic;
                }
                out[9] -= sum_c;
            }
        }
        Geraet::Zaehler(z) => {
            if z.c_ein > 0.0 && out.len() >= 16 {
                let mut sum_c = 0.0;
                for j in 0..9usize {
                    let ic = mos_cap.get(&(ti, 130 + j as u8)).copied().unwrap_or(0.0);
                    out[5 + j] += ic;
                    sum_c += ic;
                }
                out[15] -= sum_c;
            }
        }
        Geraet::Lehrbuch(lb) => {
            if let LehrbuchArt::Mos { .. } = &lb.art {
                let id = lb.strom_mos(phase, x).unwrap_or(0.0);
                if out.len() >= 3 {
                    out[0] = 0.0;
                    out[1] = id;
                    out[2] = -id;
                }
            }
        }
        _ => (),
    }
    out
}

/// Komplexe Pinströme (in jeden Pin hinein) für AC.
#[allow(clippy::too_many_arguments)]
pub fn pin_stroeme_ac(
    t: &Teil,
    g: &Geraet,
    phase: Phase,
    x_op: &[f64],
    xc: &[Komplex],
    omega: f64,
    opt: &SimOptionen,
    ac_err: Option<Komplex>,
) -> Vec<Komplex> {
    let v = |k| potential_komplex(xc, k);
    let mut out = vec![Komplex::NULL; t.pins.len()];
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::Widerstand { a, b, r } => {
                let i = (v(*a) - v(*b)) * Komplex::reell(1.0 / *r);
                let (pa, pb) = t.paar;
                if pa < out.len() {
                    out[pa] = i;
                }
                if pb < out.len() {
                    out[pb] = -i;
                }
            }
            LinearArt::IdealerZweig { zweig, .. } | LinearArt::Spule { zweig, .. } => {
                let i = zweig.map_or(Komplex::NULL, |z| xc[z]);
                let (pa, pb) = t.paar;
                if pa < out.len() {
                    out[pa] = i;
                }
                if pb < out.len() {
                    out[pb] = -i;
                }
            }
            LinearArt::Spannungsquelle { zweig, .. } => {
                let i = xc[*zweig];
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
            }
            LinearArt::Stromquelle { ist_last, .. } => {
                let i = ac_err.unwrap_or(Komplex::NULL);
                let i_ab = if *ist_last { i } else { -i };
                let (pa, pb) = t.paar;
                if pa < out.len() {
                    out[pa] = i_ab;
                }
                if pb < out.len() {
                    out[pb] = -i_ab;
                }
            }
            LinearArt::Kondensator {
                innen,
                b,
                c,
                r_leck,
                ..
            } => {
                let g_l = r_leck.map_or(0.0, |rl| 1.0 / rl);
                let b_c = c.map_or(0.0, |cv| omega * cv);
                let i = (v(*innen) - v(*b)) * Komplex::neu(g_l, b_c);
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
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
                if out.len() >= 3 {
                    out[0] = ia;
                    out[1] = ib - ia;
                    out[2] = -ib;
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
                if *zustand != 0 {
                    let ziel = if *zustand == 2 { c.unwrap_or(*b) } else { *b };
                    let i = if let Some(z) = *zweig {
                        xc[z]
                    } else {
                        (v(*a) - v(ziel)) * Komplex::reell(1.0 / *r_on)
                    };
                    let pb = match (t.modell.as_str(), *zustand) {
                        ("taster", _) => 2,
                        ("umschalter", 2) => 2,
                        _ => 1,
                    };
                    if !out.is_empty() {
                        out[0] = i;
                    }
                    if pb < out.len() {
                        out[pb] = -i;
                    }
                }
            }
            LinearArt::Offen | LinearArt::Verbinder | LinearArt::NichtGerechnet => (),
        },
        Geraet::Diode(d) => {
            let vd = d.vd_aus_x(x_op);
            let aw = d.auswerten(vd, opt);
            let y = Komplex::neu(aw.gd, omega * (aw.c_j + aw.c_d));
            let i = (v(d.a_int) - v(d.k)) * y;
            if out.len() >= 2 {
                out[0] = i;
                out[1] = -i;
            }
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
            if out.len() >= 3 {
                out[0] = ib;
                out[1] = ic;
                out[2] = -ib - ic;
            }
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
            if out.len() >= 3 {
                out[0] = ig;
                out[1] = id;
                out[2] = -ig - id;
            }
        }
        Geraet::Opv(o) => {
            let i_in = o
                .r_ein
                .map_or(Komplex::NULL, |re| (v(o.plus) - v(o.minus)) * Komplex::reell(1.0 / re));
            let i_aus_in = xc[o.zweig_aus];
            if out.len() >= 5 {
                out[0] = i_in;
                out[1] = -i_in;
                out[2] = i_aus_in;
                if o.versorgung_verbunden {
                    let (_, _, alpha, beta) =
                        opv_strom_aufteilung(-x_op[o.zweig_aus], opt.opv_strom_eps);
                    out[3] = -i_aus_in * Komplex::reell(alpha);
                    out[4] = -i_aus_in * Komplex::reell(beta);
                }
            }
        }
        Geraet::Komparator(k) => {
            let (ud_op, uce_op) = k.spannungen_aus_x(x_op);
            let aw = k.auswerten(ud_op, uce_op, opt);
            let u_d = v(k.plus) - v(k.minus);
            let i_in = k.r_ein.map_or(Komplex::NULL, |re| u_d * Komplex::reell(1.0 / re));
            let u_ce = v(k.aus) - v(k.v_ref());
            let i_sink = u_d * Komplex::reell(aw.gm_d) + u_ce * Komplex::reell(aw.g_ce);
            if out.len() >= 5 {
                out[0] = i_in;
                out[1] = -i_in;
                out[2] = i_sink;
                if k.versorgung_verbunden {
                    out[4] = -i_sink;
                }
            }
        }
        Geraet::Optokoppler(ok) => {
            let (vd_op, uce_op) = ok.spannungen_aus_x(x_op);
            let aw = ok.auswerten(vd_op, uce_op, opt);
            let u_d = v(ok.a_int) - v(ok.k);
            let u_ce = v(ok.c) - v(ok.e);
            let i_led = u_d * Komplex::neu(aw.gd, omega * (aw.c_j + aw.c_d));
            let i_c = u_d * Komplex::reell(aw.gm)
                + u_ce * Komplex::neu(aw.gce, omega * ok.c_ce);
            if out.len() >= 4 {
                out[0] = i_led;
                out[1] = -i_led;
                out[2] = i_c;
                out[3] = -i_c;
            }
        }
        Geraet::Logik(lg) => {
            out = lg.ac_pin_stroeme(x_op, xc, omega);
        }
        Geraet::Kippstufe(ks) => {
            out = ks.ac_pin_stroeme(x_op, xc, omega);
        }
        Geraet::Zaehler(z) => {
            out = z.ac_pin_stroeme(x_op, xc, omega);
        }
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { zweig, .. } => {
                let i = xc[*zweig];
                if out.len() >= 2 {
                    out[0] = i;
                    out[1] = -i;
                }
            }
            LehrbuchArt::Bipolar {
                zweig_b, zweig_c, ..
            } => {
                let ib = xc[*zweig_b];
                let ic = xc[*zweig_c];
                if out.len() >= 3 {
                    out[0] = ib;
                    out[1] = ic;
                    out[2] = -ib - ic;
                }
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
                if out.len() >= 3 {
                    out[0] = Komplex::NULL;
                    out[1] = id;
                    out[2] = -id;
                }
            }
        },
    }
    out
}

/// Summiert die Pinströme (in jeden IC-Pin hinein) über alle Elemente eines ICs im DC/OP-Punkt.
pub fn ic_pin_stroeme_dc(
    ic: &ErsatzIc,
    teile: &[Teil],
    geraete: &[Geraet],
    x: &[f64],
    opt: &SimOptionen,
) -> Vec<f64> {
    let mut sum = vec![0.0; teile[ic.teil_idx].pins.len()];
    for el in &ic.elemente {
        let s = pin_stroeme_dc(&teile[el.teil_idx], &geraete[el.teil_idx], x, opt);
        for (pi, ic_p) in el.pin_zu_ic.iter().enumerate() {
            if let Some(p_idx) = *ic_p {
                if let Some(&val) = s.get(pi) {
                    sum[p_idx] += val;
                }
            }
        }
    }
    for v in &mut sum {
        *v = ohne_minus_null(*v);
    }
    sum
}

/// Aufgenommene Gesamtleistung eines ICs: P = Σ U_pin · I_pin.
pub fn ic_leistung(
    ic: &ErsatzIc,
    teile: &[Teil],
    netz: &GebautesNetz,
    x: &[f64],
    pin_i: &[f64],
) -> f64 {
    let t = &teile[ic.teil_idx];
    let mut p = 0.0;
    for (&k, &i) in t.k.iter().zip(pin_i) {
        p += potential(x, netz.knoten[k]) * i;
    }
    ohne_minus_null(p)
}

/// Vollständiges `op`-Ergebnisobjekt für ein IC mit `ersatz` (RECHENWERK.md 12.4).
#[allow(clippy::too_many_arguments)]
pub fn ic_ergebnis_op(
    ic: &ErsatzIc,
    teile: &[Teil],
    plan: &Plan,
    netz: &GebautesNetz,
    phasen: &[Phase],
    x: &[f64],
    opt: &SimOptionen,
    fehler: bool,
    b: &mut Bericht,
) -> Json {
    let t = &teile[ic.teil_idx];
    if let Some(ref err) = ic.fehlgeschlagen {
        return obj!(
            "id" => &ic.id,
            "modell" => &ic.orig_modell,
            "modellstufe" => "nicht_gerechnet",
            "grund_modellstufe" => err,
            "zustand" => "nicht_gerechnet",
            "pins" => plan.pins(t),
            "groessen" => Vec::<Json>::new(),
            "auslastung" => Vec::<Json>::new(),
            "elemente" => Vec::<Json>::new()
        );
    }

    let mut groessen_json = Vec::new();
    let mut auslastung = Vec::new();
    let zustand = if fehler { "nicht_gerechnet" } else { "aktiv" };

    if !fehler {
        let pin_i = ic_pin_stroeme_dc(ic, teile, &netz.geraete, x, opt);
        for (p_name, &i_val) in t.pins.iter().zip(&pin_i) {
            groessen_json.push(obj!(
                "name" => format!("I_{p_name}"),
                "wert" => i_val,
                "einheit" => "A",
                "text" => anzeigen(Some(i_val), "A")
            ));
        }
        let p_ges = ic_leistung(ic, teile, netz, x, &pin_i);
        groessen_json.push(obj!(
            "name" => "P",
            "wert" => p_ges,
            "einheit" => "W",
            "text" => anzeigen(Some(p_ges), "W")
        ));

        if let Some(p_max) = t.wert("P_max") {
            let wert = p_ges.abs();
            let anteil = wert / p_max;
            let prozent = si(anteil * 100.0, "%");
            let max_t = si(p_max, "W");
            auslastung.push(obj!(
                "groesse" => "P",
                "wert" => wert,
                "grenze" => p_max,
                "anteil" => ohne_minus_null(anteil),
                "text" => format!("{prozent} von {max_t}")
            ));
            if wert > p_max {
                b.fehler(
                    &ic.id,
                    format!(
                        "{} überschreitet die Grenze: {} > P_max = {max_t} ({prozent}).",
                        ic.id,
                        si(wert, "W")
                    ),
                );
            }
        }
    }

    let mut elemente_json = Vec::with_capacity(ic.elemente.len());
    for el in &ic.elemente {
        let et = &teile[el.teil_idx];
        let eg = &netz.geraete[el.teil_idx];
        let (ezustand, egroessen) = groessen_fuer_teil(
            et,
            el.teil_idx,
            eg,
            phasen[el.teil_idx],
            plan,
            netz,
            x,
            opt,
            fehler,
        );
        let egroessen_json: Vec<Json> = egroessen
            .iter()
            .map(|(k, v)| {
                let e = einheit(k.as_ref());
                obj!(
                    "name" => k.as_ref(),
                    "wert" => *v,
                    "einheit" => e,
                    "text" => anzeigen(*v, e)
                )
            })
            .collect();
        let mut ej = obj!(
            "id" => &et.id,
            "modell" => &et.modell,
            "modellstufe" => eg.modellstufe(),
            "grund_modellstufe" => eg.grund_modellstufe(),
            "zustand" => ezustand.as_ref(),
            "groessen" => egroessen_json
        );
        if !fehler {
            if let Some(ks) = eg.kleinsignal(x, phasen[el.teil_idx], opt) {
                ej.set("kleinsignal", ks);
            }
        }
        elemente_json.push(ej);
    }

    obj!(
        "id" => &ic.id,
        "modell" => &ic.orig_modell,
        "modellstufe" => "ersatzschaltung",
        "grund_modellstufe" => &ic.fundstelle,
        "zustand" => zustand,
        "pins" => plan.pins(t),
        "groessen" => groessen_json,
        "auslastung" => auslastung,
        "elemente" => elemente_json
    )
}

/// Metadaten-Eintrag eines Ersatzschaltungs-ICs für `bauteile[]` in `dc`, `tran`, `ac`.
pub fn ic_bauteil_meta(ic: &ErsatzIc, teile: &[Teil], geraete: &[Geraet], plan: &Plan) -> Json {
    let t = &teile[ic.teil_idx];
    if let Some(ref err) = ic.fehlgeschlagen {
        return obj!(
            "id" => &ic.id,
            "modell" => &ic.orig_modell,
            "modellstufe" => "nicht_gerechnet",
            "grund_modellstufe" => err,
            "pins" => plan.pins(t),
            "elemente" => Vec::<Json>::new()
        );
    }
    let elemente: Vec<Json> = ic
        .elemente
        .iter()
        .map(|el| {
            let et = &teile[el.teil_idx];
            let eg = &geraete[el.teil_idx];
            obj!(
                "id" => &et.id,
                "modell" => &et.modell,
                "modellstufe" => eg.modellstufe(),
                "grund_modellstufe" => eg.grund_modellstufe()
            )
        })
        .collect();
    obj!(
        "id" => &ic.id,
        "modell" => &ic.orig_modell,
        "modellstufe" => "ersatzschaltung",
        "grund_modellstufe" => &ic.fundstelle,
        "pins" => plan.pins(t),
        "elemente" => elemente
    )
}

/// Filtert interne `#name`-Netze aus der `kreise`-Ausgabe heraus.
pub fn kreise_sichtbar_json(kreise: &Kreise, sichtbare_netze: usize) -> Vec<Json> {
    let mut netze = vec![Vec::new(); kreise.bezug.len()];
    for (n, &i) in kreise.nr.iter().enumerate().take(sichtbare_netze) {
        netze[i].push(format!("N{n}"));
    }
    let mut out = Vec::new();
    let mut nr = 1usize;
    for (i, n) in netze.into_iter().enumerate() {
        if n.is_empty() {
            continue;
        }
        let bezug = if kreise.bezug[i] < sichtbare_netze {
            format!("N{}", kreise.bezug[i])
        } else {
            n[0].clone()
        };
        out.push(obj!("nr" => nr, "bezug" => bezug, "netze" => n));
        nr += 1;
    }
    out
}

/// Element-Größenamen für `tran` (für `elemente["U1/A.U_aus"]` usw.).
pub fn elem_tran_namen(t: &Teil, g: &Geraet) -> Vec<String> {
    let fest = |s: &[&str]| s.iter().map(|x| (*x).to_string()).collect();
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::NichtGerechnet | LinearArt::Verbinder => vec![],
            LinearArt::Potentiometer { .. } => fest(&["U_AS", "U_SE", "I_A", "I_S", "I_E", "P"]),
            _ => fest(&["U", "I", "P"]),
        },
        Geraet::Diode(_) => fest(&["U", "I", "P"]),
        Geraet::Bjt(_) => fest(&["U_BE", "U_CE", "I_B", "I_C", "I_E", "P"]),
        Geraet::Mos(_) => fest(&["U_GS", "U_DS", "I_D", "P"]),
        Geraet::Opv(_) => fest(&["U_d", "U_aus", "I_aus"]),
        Geraet::Komparator(_) => fest(&["U_d", "U_aus", "I_aus"]),
        Geraet::Optokoppler(_) => fest(&["U_AK", "I_F", "U_CE", "I_C", "P"]),
        Geraet::Logik(_) => {
            let mut n = Vec::with_capacity(t.pins.len() + 2);
            n.push("U_Y".into());
            for p in &t.pins {
                n.push(format!("I_{p}"));
            }
            n.push("P".into());
            n
        }
        Geraet::Kippstufe(_) => {
            let mut n = Vec::with_capacity(t.pins.len() + 2);
            n.push("U_Q".into());
            for p in &t.pins {
                n.push(format!("I_{p}"));
            }
            n.push("P".into());
            n
        }
        Geraet::Zaehler(_) => {
            let mut n = Vec::with_capacity(t.pins.len() + 6);
            for p in t.pins.iter().take(5) {
                n.push(format!("U_{p}"));
            }
            for p in &t.pins {
                n.push(format!("I_{p}"));
            }
            n.push("P".into());
            n
        }
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { .. } => fest(&["U", "I", "P"]),
            LehrbuchArt::Bipolar { .. } => fest(&["U_BE", "U_CE", "I_B", "I_C", "I_E", "P"]),
            LehrbuchArt::Mos { .. } => fest(&["U_GS", "U_DS", "I_D", "P"]),
        },
    }
}

/// Berechnet Element-Größenwerte im Zeitbereich in derselben Reihenfolge wie `elem_tran_namen`.
pub fn elem_tran_werte(
    t: &Teil,
    g: &Geraet,
    pin_i: &[f64],
    netz: &GebautesNetz,
    x: &[f64],
) -> Vec<f64> {
    let u = |a: usize, b: usize| potential(x, netz.knoten[t.k[a]]) - potential(x, netz.knoten[t.k[b]]);
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::NichtGerechnet | LinearArt::Verbinder => vec![],
            LinearArt::Potentiometer { .. } => {
                let u_as = u(0, 1);
                let u_se = u(1, 2);
                let ia = pin_i.first().copied().unwrap_or(0.0);
                let is = pin_i.get(1).copied().unwrap_or(0.0);
                let ie = pin_i.get(2).copied().unwrap_or(0.0);
                vec![u_as, u_se, ia, is, ie, u_as * ia + u_se * (-ie)]
            }
            _ => {
                let (pa, pb) = t.paar;
                let v = u(pa, pb);
                let i = pin_i.get(pa).copied().unwrap_or(0.0);
                vec![v, i, v * i]
            }
        },
        Geraet::Diode(_) => {
            let v = u(0, 1);
            let i = pin_i.first().copied().unwrap_or(0.0);
            vec![v, i, v * i]
        }
        Geraet::Bjt(_) => {
            let u_be = u(0, 2);
            let u_ce = u(1, 2);
            let ib = pin_i.first().copied().unwrap_or(0.0);
            let ic = pin_i.get(1).copied().unwrap_or(0.0);
            let ie = pin_i.get(2).copied().unwrap_or(0.0);
            vec![u_be, u_ce, ib, ic, ie, u_be * ib + u_ce * ic]
        }
        Geraet::Mos(_) => {
            let u_gs = u(0, 2);
            let u_ds = u(1, 2);
            let id = pin_i.get(1).copied().unwrap_or(0.0);
            vec![u_gs, u_ds, id, u_ds * id]
        }
        Geraet::Opv(o) => {
            let u_d = u(0, 1);
            let u_aus = potential(x, o.aus);
            let i_aus = -x[o.zweig_aus];
            vec![u_d, u_aus, i_aus]
        }
        Geraet::Komparator(k) => {
            let u_d = u(0, 1);
            let u_aus = potential(x, k.aus);
            let i_aus = pin_i.get(2).copied().unwrap_or(0.0);
            vec![u_d, u_aus, i_aus]
        }
        Geraet::Optokoppler(_) => {
            let u_ak = u(0, 1);
            let u_ce = u(2, 3);
            let i_f = pin_i.first().copied().unwrap_or(0.0);
            let i_c = pin_i.get(2).copied().unwrap_or(0.0);
            vec![u_ak, i_f, u_ce, i_c, u_ak * i_f + u_ce * i_c]
        }
        Geraet::Logik(_) => {
            let mut v = Vec::with_capacity(t.pins.len() + 2);
            v.push(u(0, 2));
            let mut p = 0.0;
            for (pi, &k) in t.k.iter().enumerate() {
                let iv = pin_i.get(pi).copied().unwrap_or(0.0);
                p += potential(x, netz.knoten[k]) * iv;
                v.push(iv);
            }
            v.push(p);
            v
        }
        Geraet::Kippstufe(_) => {
            let mut v = Vec::with_capacity(t.pins.len() + 2);
            v.push(u(0, 9));
            let mut p = 0.0;
            for (pi, &k) in t.k.iter().enumerate() {
                let iv = pin_i.get(pi).copied().unwrap_or(0.0);
                p += potential(x, netz.knoten[k]) * iv;
                v.push(iv);
            }
            v.push(p);
            v
        }
        Geraet::Zaehler(_) => {
            let mut v = Vec::with_capacity(t.pins.len() + 6);
            for idx in 0..5usize {
                v.push(u(idx, 15));
            }
            let mut p = 0.0;
            for (pi, &k) in t.k.iter().enumerate() {
                let iv = pin_i.get(pi).copied().unwrap_or(0.0);
                p += potential(x, netz.knoten[k]) * iv;
                v.push(iv);
            }
            v.push(p);
            v
        }
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { .. } => {
                let v = u(0, 1);
                let i = pin_i.first().copied().unwrap_or(0.0);
                vec![v, i, v * i]
            }
            LehrbuchArt::Bipolar { .. } => {
                let u_be = u(0, 2);
                let u_ce = u(1, 2);
                let ib = pin_i.first().copied().unwrap_or(0.0);
                let ic = pin_i.get(1).copied().unwrap_or(0.0);
                let ie = pin_i.get(2).copied().unwrap_or(0.0);
                vec![u_be, u_ce, ib, ic, ie, u_be * ib + u_ce * ic]
            }
            LehrbuchArt::Mos { .. } => {
                let u_gs = u(0, 2);
                let u_ds = u(1, 2);
                let id = pin_i.get(1).copied().unwrap_or(0.0);
                vec![u_gs, u_ds, id, u_ds * id]
            }
        },
    }
    .into_iter()
    .map(ohne_minus_null)
    .collect()
}

/// Element-Größenamen für AC (komplexe Kleinsignalgrößen).
pub fn elem_ac_namen(t: &Teil, g: &Geraet) -> Vec<String> {
    let fest = |s: &[&str]| s.iter().map(|x| (*x).to_string()).collect();
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::NichtGerechnet | LinearArt::Verbinder => vec![],
            LinearArt::Potentiometer { .. } => fest(&["U_AS", "U_SE", "I_A", "I_S", "I_E"]),
            _ => fest(&["U", "I"]),
        },
        Geraet::Diode(_) => fest(&["U", "I"]),
        Geraet::Bjt(_) => fest(&["U_BE", "U_CE", "I_B", "I_C", "I_E"]),
        Geraet::Mos(_) => fest(&["U_GS", "U_DS", "I_D"]),
        Geraet::Opv(_) => fest(&["U_d", "U_aus", "I_aus"]),
        Geraet::Komparator(_) => fest(&["U_d", "U_aus", "I_aus"]),
        Geraet::Optokoppler(_) => fest(&["U_AK", "I_F", "U_CE", "I_C"]),
        Geraet::Logik(_) => {
            let mut n = Vec::with_capacity(t.pins.len() + 1);
            n.push("U_Y".into());
            for p in &t.pins {
                n.push(format!("I_{p}"));
            }
            n
        }
        Geraet::Kippstufe(_) => {
            let mut n = Vec::with_capacity(t.pins.len() + 1);
            n.push("U_Q".into());
            for p in &t.pins {
                n.push(format!("I_{p}"));
            }
            n
        }
        Geraet::Zaehler(_) => {
            let mut n = Vec::with_capacity(t.pins.len() + 5);
            for p in t.pins.iter().take(5) {
                n.push(format!("U_{p}"));
            }
            for p in &t.pins {
                n.push(format!("I_{p}"));
            }
            n
        }
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { .. } => fest(&["U", "I"]),
            LehrbuchArt::Bipolar { .. } => fest(&["U_BE", "U_CE", "I_B", "I_C", "I_E"]),
            LehrbuchArt::Mos { .. } => fest(&["U_GS", "U_DS", "I_D"]),
        },
    }
}

/// Komplexe Element-Größenwerte für AC in derselben Reihenfolge wie `elem_ac_namen`.
pub fn elem_ac_werte(
    t: &Teil,
    g: &Geraet,
    pin_i: &[Komplex],
    netz: &GebautesNetz,
    xc: &[Komplex],
) -> Vec<Komplex> {
    let u = |a: usize, b: usize| {
        potential_komplex(xc, netz.knoten[t.k[a]]) - potential_komplex(xc, netz.knoten[t.k[b]])
    };
    match g {
        Geraet::Linear(lg) => match &lg.art {
            LinearArt::NichtGerechnet | LinearArt::Verbinder => vec![],
            LinearArt::Potentiometer { .. } => vec![
                u(0, 1),
                u(1, 2),
                pin_i.first().copied().unwrap_or(Komplex::NULL),
                pin_i.get(1).copied().unwrap_or(Komplex::NULL),
                pin_i.get(2).copied().unwrap_or(Komplex::NULL),
            ],
            _ => {
                let (pa, pb) = t.paar;
                vec![u(pa, pb), pin_i.get(pa).copied().unwrap_or(Komplex::NULL)]
            }
        },
        Geraet::Diode(_) => vec![u(0, 1), pin_i.first().copied().unwrap_or(Komplex::NULL)],
        Geraet::Bjt(_) => vec![
            u(0, 2),
            u(1, 2),
            pin_i.first().copied().unwrap_or(Komplex::NULL),
            pin_i.get(1).copied().unwrap_or(Komplex::NULL),
            pin_i.get(2).copied().unwrap_or(Komplex::NULL),
        ],
        Geraet::Mos(_) => vec![
            u(0, 2),
            u(1, 2),
            pin_i.get(1).copied().unwrap_or(Komplex::NULL),
        ],
        Geraet::Opv(o) => vec![u(0, 1), potential_komplex(xc, o.aus), -xc[o.zweig_aus]],
        Geraet::Komparator(k) => vec![
            u(0, 1),
            potential_komplex(xc, k.aus),
            pin_i.get(2).copied().unwrap_or(Komplex::NULL),
        ],
        Geraet::Optokoppler(_) => vec![
            u(0, 1),
            pin_i.first().copied().unwrap_or(Komplex::NULL),
            u(2, 3),
            pin_i.get(2).copied().unwrap_or(Komplex::NULL),
        ],
        Geraet::Logik(_) => {
            let mut v = Vec::with_capacity(t.pins.len() + 1);
            v.push(u(0, 2));
            for pi in 0..t.pins.len() {
                v.push(pin_i.get(pi).copied().unwrap_or(Komplex::NULL));
            }
            v
        }
        Geraet::Kippstufe(_) => {
            let mut v = Vec::with_capacity(t.pins.len() + 1);
            v.push(u(0, 9));
            for pi in 0..t.pins.len() {
                v.push(pin_i.get(pi).copied().unwrap_or(Komplex::NULL));
            }
            v
        }
        Geraet::Zaehler(_) => {
            let mut v = Vec::with_capacity(t.pins.len() + 5);
            for idx in 0..5usize {
                v.push(u(idx, 15));
            }
            for pi in 0..t.pins.len() {
                v.push(pin_i.get(pi).copied().unwrap_or(Komplex::NULL));
            }
            v
        }
        Geraet::Lehrbuch(lb) => match &lb.art {
            LehrbuchArt::Diode { .. } => {
                vec![u(0, 1), pin_i.first().copied().unwrap_or(Komplex::NULL)]
            }
            LehrbuchArt::Bipolar { .. } => vec![
                u(0, 2),
                u(1, 2),
                pin_i.first().copied().unwrap_or(Komplex::NULL),
                pin_i.get(1).copied().unwrap_or(Komplex::NULL),
                pin_i.get(2).copied().unwrap_or(Komplex::NULL),
            ],
            LehrbuchArt::Mos { .. } => vec![
                u(0, 2),
                u(1, 2),
                pin_i.get(1).copied().unwrap_or(Komplex::NULL),
            ],
        },
    }
}

/// Hilfsfunktion: prüft, ob zwei interne Knoten eines Elements im selben sichtbaren Kreis liegen
/// (für `spannung_zwischen` bei Bedarf).
#[allow(dead_code)]
pub fn elem_spannung_op(
    plan: &Plan,
    netz: &GebautesNetz,
    x: &[f64],
    fehler: bool,
    a: usize,
    b: usize,
) -> Option<f64> {
    spannung_zwischen(plan, netz, x, fehler, a, b)
}

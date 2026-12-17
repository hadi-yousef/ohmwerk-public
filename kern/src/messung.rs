use crate::aufbau::Teil;
use crate::format::{anzeigen, einheit, sauber, si};
use crate::json::{obj, Json};
use crate::loeser::Loesung;
use crate::modelle::Ergebnis;
use crate::netz::Plan;

fn ziel(
    m: &Json,
    p: &Plan,
    l: &Loesung,
    teile: &[Teil],
    erg: &[Ergebnis],
) -> Result<(f64, Option<f64>), &'static str> {
    let g = m.get("groesse").text();
    let spannung = |a, b| {
        l.u(p, a, b)
            .ok_or("Spannung zwischen diesen Punkten ist unbestimmt.")
    };
    if g == "U" && m.hat("zwischen") {
        let (a, b) = m
            .get("zwischen")
            .paar()
            .ok_or("Zwei Punkte für die Spannung angeben.")?;
        let k = |s: &str| p.punkte.get(s).copied().ok_or("Messpunkt unbekannt.");
        return Ok((spannung(k(a)?, k(b)?)?, None));
    }
    let an = m.get("an");
    let leitung = an.hat("leitung");
    let id = an.get(if leitung { "leitung" } else { "bauteil" }).text();
    let (i, t) = teile
        .iter()
        .enumerate()
        .find(|(_, t)| t.id == id && t.leitung == leitung)
        .ok_or("Messziel unbekannt.")?;
    let e = &erg[i];
    let pin = |s: &str| t.pin(s).ok_or("Pin unbekannt.");
    let x = match g {
        "U" if an.hat("pins") => {
            let (a, b) = an
                .get("pins")
                .paar()
                .ok_or("Zwei Pins für die Spannung angeben.")?;
            Some(spannung(t.k[pin(a)?], t.k[pin(b)?])?)
        }
        "I" if an.hat("pin") => e.pin_i[pin(an.get("pin").text())?],
        "I" | "U" => e.wert(g),
        "R" if !leitung => {
            return Ok((
                t.wert("R").ok_or("Nennwiderstand fehlt.")?,
                t.wert("toleranz").map(|n| 100. * n),
            ))
        }
        _ => return Err("Messgröße für dieses Ziel unbekannt."),
    };
    Ok((x.ok_or("Größe am Messziel nicht bestimmbar.")?, None))
}

pub fn vergleich(m: &Json, p: &Plan, l: &Loesung, teile: &[Teil], erg: &[Ergebnis]) -> Json {
    let g = m.get("groesse").text();
    let e = einheit(g);
    let ist = m.get("wert").zahl().map(sauber);
    let mut res = obj!("id"=>m.get("id").text(),"groesse"=>g,"berechnet"=>Json::Null,"gemessen"=>ist,"einheit"=>e,"abweichung"=>Json::Null,"abweichung_prozent"=>Json::Null,"grenze_prozent"=>Json::Null,"bewertung"=>"nicht_berechenbar");
    let (soll, tol, gemessen) = match (ziel(m, p, l, teile, erg), ist) {
        (Ok((x, t)), Some(y)) => (sauber(x), t, y),
        (ziel, _) => {
            let grund = ziel.err().unwrap_or("Messwert fehlt.");
            res.set("grund", grund);
            res.set("text", grund);
            return res;
        }
    };
    let diff = sauber(gemessen - soll);
    let prozent = (soll != 0.).then(|| sauber(100. * diff / soll.abs()));
    let mut gruende = vec![];
    if let Some(t) = tol {
        gruende.push(format!("Bauteiltoleranz {}", si(t, "%")))
    }
    let genau = m.get("genauigkeit");
    let mut grenze = tol;
    if let Some(x) = m.get("grenze_prozent").zahl().filter(|x| *x >= 0.) {
        grenze = Some(tol.unwrap_or(0.) + x);
        gruende.push(format!("Vorgegebene Grenze {}", si(x, "%")));
    } else if !matches!(genau, Json::Null) {
        let positiv = |k: &str| genau.get(k).zahl().filter(|x| *x >= 0.);
        let genauigkeit = match (positiv("prozent"), positiv("digits"), positiv("aufloesung")) {
            (Some(p), Some(d), Some(a)) if gemessen != 0. || d * a == 0. => {
                gruende.push(format!(
                    "Messgerät ±({} + {} Digits)",
                    si(p, "%"),
                    si(d, "")
                ));
                Some(
                    p + if d * a == 0. {
                        0.
                    } else {
                        d * a / gemessen.abs() * 100.
                    },
                )
            }
            (Some(p), None, None) if !genau.hat("digits") && !genau.hat("aufloesung") => {
                gruende.push(format!("Messgerät ±{}", si(p, "%")));
                Some(p)
            }
            _ => {
                gruende.push("Gerätegrenze nicht bestimmbar".into());
                None
            }
        };
        grenze = genauigkeit.map(|x| x + tol.unwrap_or(0.));
    }
    let bewertung = match (grenze, prozent) {
        (None, _) => "ohne_grenze",
        (Some(t), Some(x)) if x.abs() <= t => "innerhalb",
        (Some(_), None) if diff == 0. => "innerhalb",
        _ => "ausserhalb",
    };
    if gruende.is_empty() {
        gruende.push("Keine Grenze angegeben".into())
    }
    res.set("berechnet", soll);
    res.set("abweichung", diff);
    res.set("abweichung_prozent", prozent);
    res.set("grenze_prozent", grenze.map(sauber));
    res.set("bewertung", bewertung);
    res.set("grund", gruende.join(" + "));
    let abw = if prozent.is_some() {
        anzeigen(prozent, "%")
    } else {
        format!("Abweichung {}", si(diff, e))
    };
    res.set(
        "text",
        format!(
            "gemessen {}, berechnet {}, {abw}",
            si(gemessen, e),
            si(soll, e)
        ),
    );
    res
}

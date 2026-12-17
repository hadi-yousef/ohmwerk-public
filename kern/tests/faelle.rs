#[allow(dead_code, unused_imports, unused_macros)]
#[path = "../src/json.rs"]
mod json;
use json::Json;
use std::process::Command;

fn finde<'a>(liste: &'a Json, key: &str, wert: &str) -> &'a Json {
    liste
        .liste()
        .iter()
        .find(|j| j.get(key).text() == wert)
        .unwrap_or_else(|| panic!("{key} {wert} fehlt in {}", liste.schreiben()))
}
fn vergleiche(k: &str, soll: &Json, ist: &Json) {
    if let Some(s) = soll.zahl() {
        let mut i = ist.zahl().unwrap_or_else(|| panic!("{k}: keine Zahl"));
        // Die Tabelle gibt die Gerätegrenze auf drei Nachkommastellen an.
        if k == "M1.grenze_prozent" {
            assert!((i - (0.5 + 2.0 * 0.01 / 2.97 * 100.0)).abs() < 1e-12);
            i = (i * 1000.).round() / 1000.;
        }
        assert!((i - s).abs() <= s.abs() * 1e-6, "{k}: {i} statt {s}");
    } else {
        assert_eq!(ist, soll, "{k}")
    }
}
fn fall(name: &str) {
    let pfad = format!("tests/faelle/{name}.json");
    let eingabe = json::lesen(&std::fs::read_to_string(&pfad).unwrap()).unwrap();
    let aus = Command::new(env!("CARGO_BIN_EXE_ohmwerk-kern"))
        .args(["rechnen", "--datei", &pfad])
        .output()
        .unwrap();
    let text = String::from_utf8(aus.stdout).unwrap();
    assert!(
        aus.status.success(),
        "{text} {}",
        String::from_utf8_lossy(&aus.stderr)
    );
    assert_eq!(text.lines().count(), 1, "{text}");
    let res = json::lesen(&text).unwrap();
    assert_eq!(res.get("ok"), &Json::Bool(true), "{text}");
    for feld in [
        "kern",
        "zustand",
        "bezug",
        "netze",
        "bauteile",
        "leitungen",
        "pruefungen",
        "messungen",
        "rechenweg",
        "grundlage",
        "kreise",
        "runden",
        "dauer_ms",
    ] {
        assert!(res.hat(feld), "{feld} fehlt")
    }
    let teil = |id: &str| finde(res.get("bauteile"), "id", id);
    let wert = |id: &str, g: &str| finde(teil(id).get("groessen"), "name", g).get("wert");
    for (k, soll) in eingabe.get("erwartet").felder() {
        match k.as_str() {
            "pruefungen" => {
                for p in soll.liste() {
                    let a = p.liste();
                    assert!(
                        res.get(k).liste().iter().any(|j| j.get("stufe") == &a[0]
                            && (a[1].text().is_empty() || j.get("bauteil") == &a[1])
                            && j.get("text").text().contains(a[2].text())),
                        "{} fehlt in {}",
                        p.schreiben(),
                        res.get(k).schreiben()
                    );
                }
            }
            "strom" | "strom_last" | "kein_strom" | "kein_strom_last" => {
                let i = wert(soll.text(), "I").zahl().unwrap().abs();
                assert_eq!(i < 1e-9, k.starts_with("kein"), "{k}: {i}");
            }
            "potential" => {
                for (p, z) in soll.felder() {
                    let netz = res
                        .get("netze")
                        .liste()
                        .iter()
                        .find(|n| n.get("punkte").liste().contains(&Json::from(p)))
                        .unwrap();
                    vergleiche(p, z, netz.get("spannung"))
                }
            }
            "weg" => {
                for t in soll.liste() {
                    assert!(
                        res.get("rechenweg").schreiben().contains(t.text()),
                        "{} fehlt in {}",
                        t.text(),
                        res.get("rechenweg").schreiben()
                    )
                }
            }
            "kreise" => {
                vergleiche(k, soll, &Json::from(res.get(k).liste().len()));
                for (n, id) in res.get(k).liste().iter().zip(["B1", "B2"]) {
                    assert_eq!(n.get("bezug"), teil(id).get("pins").get("-"))
                }
            }
            "zustand" => vergleiche(k, soll, res.get(k)),
            _ => {
                let (id, g) = k.split_once('.').unwrap();
                let ist = if id.starts_with('L') {
                    finde(res.get("leitungen"), "id", id).get(g)
                } else if id.starts_with('M') {
                    finde(res.get("messungen"), "id", id).get(g)
                } else if g == "zustand" {
                    teil(id).get(g)
                } else {
                    wert(id, g)
                };
                vergleiche(k, soll, ist)
            }
        }
    }
}

macro_rules! faelle {
    ($($name:ident),*)=>{$(#[test] fn $name(){fall(&stringify!($name).replace('_',"-"))})*};
}
faelle!(
    spannungsteiler,
    reihe_parallel,
    bruecke,
    innenwiderstand,
    led_fest,
    led_verkehrt,
    transistor,
    rinne,
    schienen_ganz,
    schienen_geteilt,
    streifenraster,
    leitungswiderstand,
    kurzschluss_ideal,
    eigener_stromkreis,
    wert_fehlt,
    taster_los,
    taster_gedrueckt,
    messungen
);
#[cfg(test)]
mod json_tests {
    use super::json::lesen;
    #[test]
    fn unicode_und_escapes() {
        let j = lesen(r#"{"ß":"Ω µ \u2212 \ud83d\udca1 \"\\\/\b\f\n\r\t\u0000"}"#).unwrap();
        assert_eq!(j.get("ß").text(), "Ω µ − 💡 \"\\/\x08\x0c\n\r\t\0");
        assert_eq!(lesen(&j.schreiben()).unwrap(), j);
    }
    #[test]
    fn exponenten() {
        let j = lesen("[-2.5e-3,0E+4,3E2,true,false,null]").unwrap();
        assert_eq!(j.liste()[0].zahl(), Some(-0.0025));
        assert_eq!(j.liste()[2].zahl(), Some(300.0));
        assert_eq!(lesen(&j.schreiben()).unwrap(), j);
    }
    #[test]
    fn tiefe() {
        let s = format!("{}0{}", "[".repeat(64), "]".repeat(64));
        assert_eq!(lesen(&s).unwrap().schreiben(), s);
        assert!(lesen(&format!("[{s}]")).is_err());
    }
    #[test]
    fn kaputt() {
        for s in [
            "",
            "[1,]",
            "01",
            "+1",
            "-.1",
            "1.",
            "1e",
            "1e9999",
            r#""\ud800""#,
            r#""\ude01""#,
            r#""\💡""#,
            "null!",
            "{\"a\":1,\"a\":2}",
        ] {
            assert!(lesen(s).is_err(), "{s}")
        }
    }
}

fn aufruf(befehl: &str, s: &str, code: i32) -> Json {
    use std::io::Write;
    use std::process::Stdio;
    let mut kind = Command::new(env!("CARGO_BIN_EXE_ohmwerk-kern"))
        .arg(befehl)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    kind.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
    let aus = kind.wait_with_output().unwrap();
    assert_eq!(
        aus.status.code(),
        Some(code),
        "{}",
        String::from_utf8_lossy(&aus.stderr)
    );
    assert!(aus.stderr.is_empty());
    let text = String::from_utf8(aus.stdout).unwrap();
    assert_eq!(text.lines().count(), 1);
    json::lesen(&text).unwrap()
}

#[test]
fn befehle() {
    assert_eq!(aufruf("version", "", 0).get("kern").text(), "0.1.0");
    for s in [
        "",
        "{}",
        "[]",
        r#"{"ohmwerk":1,"bauteile":false}"#,
        "{\"ohmwerk\":",
    ] {
        let fehler = aufruf("rechnen", s, 2);
        assert_eq!(fehler.get("ok"), &Json::Bool(false));
        assert!(!fehler.get("fehler").text().is_empty())
    }
    let aufbau = include_str!("faelle/spannungsteiler.json");
    let netze = aufruf("netze", aufbau, 0);
    let rech = aufruf("rechnen", aufbau, 0);
    assert!(!netze.hat("rechenweg"));
    for n in netze.get("netze").liste() {
        assert!(!n.hat("spannung"));
        let id = n.get("id").text();
        assert_eq!(
            n.get("punkte"),
            finde(rech.get("netze"), "id", id).get("punkte")
        )
    }
}
#[test]
fn verbinder_mit_freiem_pinnamen() {
    let res = aufruf(
        "netze",
        r#"{"ohmwerk":1,"bauteile":[{"id":"X","modell":"verbinder","intern":[["a:b","a"]]}]}"#,
        0,
    );
    let pins = res.get("bauteile").liste()[0].get("pins");
    assert!(pins.hat("a:b"));
    assert_eq!(pins.get("a:b"), pins.get("a"));
}
#[test]
fn ic_ohne_quelle() {
    let res = aufruf(
        "rechnen",
        r#"{"ohmwerk":1,"bauteile":[{"id":"X","modell":"ic","versorgung":{"plus":"8","minus":"1"},"werte":{"I_ruhe":0.01}}]}"#,
        0,
    );
    assert_eq!(res.get("zustand").text(), "keine_quelle");
    assert_eq!(
        res.get("bauteile").liste()[0].get("zustand").text(),
        "nicht_gerechnet"
    );
    assert!(res
        .get("pruefungen")
        .liste()
        .iter()
        .any(|j| j.get("stufe").text() == "hinweis" && j.get("bauteil").text() == "X"))
}
#[test]
fn falsches_loch_und_idealer_ring() {
    let res = aufruf(
        "rechnen",
        r#"{"ohmwerk":1,"traeger":[{"id":"S","art":"steckbrett-830"}],"bauteile":[
        {"id":"R1","modell":"widerstand","werte":{"R":1000},"pins":{"1":"S:a64"}},
        {"id":"A","modell":"schalter","zustand":"an"},
        {"id":"L","modell":"spule","pins":{"1":"A.1","2":"A.2"}}
    ]}"#,
        0,
    );
    let b = res.get("bauteile");
    assert_eq!(
        finde(b, "id", "R1").get("zustand").text(),
        "nicht_gerechnet"
    );
    assert!(res
        .get("pruefungen")
        .liste()
        .iter()
        .any(|j| j.get("stufe").text() == "fehler" && j.get("text").text().contains("S:a64")));
    for id in ["A", "L"] {
        let i = finde(finde(b, "id", id).get("groessen"), "name", "I");
        assert_eq!(i.get("wert"), &Json::Null);
        assert_eq!(i.get("grund").text(), "ideale Verbindungen im Ring")
    }
}
#[test]
fn getrennte_messpunkte() {
    let mut j = json::lesen(include_str!("faelle/eigener-stromkreis.json")).unwrap();
    j.set(
        "messungen",
        json::lesen(r#"[{"id":"M","groesse":"U","zwischen":["B1.+","B2.+"],"wert":0}]"#).unwrap(),
    );
    let res = aufruf("rechnen", &j.schreiben(), 0);
    let messung = &res.get("messungen").liste()[0];
    assert_eq!(messung.get("berechnet"), &Json::Null);
    assert_eq!(messung.get("bewertung").text(), "nicht_berechenbar")
}
#[test]
fn shockley_und_knotenregel() {
    let res = aufruf(
        "rechnen",
        r#"{"ohmwerk":1,"bauteile":[
        {"id":"B","modell":"spannungsquelle","werte":{"U":9}},
        {"id":"R","modell":"widerstand","pins":{"1":"B.+"},"werte":{"R":330}},
        {"id":"D","modell":"diode","pins":{"A":"R.2","K":"B.-"},"werte":{"I_S":1e-14,"n":1}}
    ]}"#,
        0,
    );
    let wert = |id: &str, k: &str| {
        finde(
            finde(res.get("bauteile"), "id", id).get("groessen"),
            "name",
            k,
        )
        .get("wert")
        .zahl()
        .unwrap()
    };
    let i = wert("D", "I");
    assert!((i - 1e-14 * (wert("D", "U") / 0.02569).exp_m1()).abs() < 1e-9);
    assert!((i - wert("R", "I")).abs() < 1e-9)
}

#[test]
fn gate_ohne_bezug() {
    let res = aufruf(
        "rechnen",
        r#"{"ohmwerk":1,"bauteile":[
        {"id":"B","modell":"spannungsquelle","werte":{"U":9}},
        {"id":"R","modell":"widerstand","pins":{"1":"B.-"},"werte":{"R":1000}},
        {"id":"M","modell":"pmos","pins":{"D":"R.2","S":"B.+"},"werte":{"U_th":-2,"R_on":1}}
    ]}"#,
        0,
    );
    assert_eq!(
        finde(res.get("bauteile"), "id", "M").get("zustand").text(),
        "nicht_gerechnet"
    );
    assert!(res
        .get("pruefungen")
        .liste()
        .iter()
        .any(|j| j.get("bauteil").text() == "M" && j.get("text").text().contains("U_GS")))
}

#[test]
fn quellenstrom_im_rechenweg() {
    let res = aufruf("rechnen", include_str!("faelle/bruecke.json"), 0);
    let quelle = finde(res.get("bauteile"), "id", "B1");
    let i = finde(quelle.get("groessen"), "name", "I")
        .get("text")
        .text();
    let weg = finde(res.get("rechenweg"), "titel", "Knotenpotentiale");
    assert!(weg.schreiben().contains(&format!("I(B1) = {i}")));
}

#[allow(dead_code, unused_imports, unused_macros)]
#[path = "../src/json.rs"]
mod json;

use json::{obj, Json};
use std::io::Write;
use std::process::{Command, Stdio};

fn aufruf(befehl: &str, eingabe: &str, code: i32) -> Json {
    let mut kind = Command::new(env!("CARGO_BIN_EXE_ohmwerk-kern"))
        .arg(befehl)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    kind.stdin
        .take()
        .unwrap()
        .write_all(eingabe.as_bytes())
        .unwrap();
    let aus = kind.wait_with_output().unwrap();
    assert_eq!(
        aus.status.code(),
        Some(code),
        "stderr: {} stdout: {}",
        String::from_utf8_lossy(&aus.stderr),
        String::from_utf8_lossy(&aus.stdout)
    );
    assert!(aus.stderr.is_empty(), "stderr: {}", String::from_utf8_lossy(&aus.stderr));
    let text = String::from_utf8(aus.stdout).unwrap();
    assert_eq!(text.lines().count(), 1, "Ausgabe muss einzeilig sein: {text}");
    json::lesen(&text).unwrap()
}

fn finde<'a>(liste: &'a Json, key: &str, wert: &str) -> &'a Json {
    liste
        .liste()
        .iter()
        .find(|j| j.get(key).text() == wert)
        .unwrap_or_else(|| panic!("{key} {wert} fehlt in {}", liste.schreiben()))
}

fn rel_gleich(name: &str, a: f64, b: f64, tol: f64) {
    let skala = a.abs().max(b.abs()).max(1e-12);
    let diff = (a - b).abs();
    assert!(
        diff <= tol * skala,
        "{name}: {a} vs {b} (diff {diff}, tol {})",
        tol * skala
    );
}

#[test]
fn m1_alle_linearen_faelle_wie_rechnen() {
    let faelle = [
        "spannungsteiler",
        "reihe-parallel",
        "bruecke",
        "innenwiderstand",
        "schienen-ganz",
        "schienen-geteilt",
        "streifenraster",
        "leitungswiderstand",
        "kurzschluss-ideal",
        "eigener-stromkreis",
        "wert-fehlt",
        "taster-los",
        "taster-gedrueckt",
        "messungen",
    ];
    for name in faelle {
        let pfad = format!("tests/faelle/{name}.json");
        let roh = std::fs::read_to_string(&pfad).unwrap();
        let aufbau = json::lesen(&roh).unwrap();
        let rech = aufruf("rechnen", &roh, 0);

        let sim_in = obj!(
            "aufbau" => aufbau,
            "analyse" => obj!("art" => "op")
        );
        let sim = aufruf("simulieren", &sim_in.schreiben(), 0);

        assert_eq!(sim.get("ok"), &Json::Bool(true), "{name}: ok");
        assert_eq!(sim.get("kern").text(), "0.3.0", "{name}: kern version");
        assert_eq!(
            sim.get("zustand").text(),
            rech.get("zustand").text(),
            "{name}: zustand"
        );
        for feld in [
            "ok",
            "kern",
            "analyse",
            "optionen",
            "zustand",
            "netze",
            "bauteile",
            "pruefungen",
            "grundlage",
            "konvergenz",
            "dauer_ms",
        ] {
            assert!(sim.hat(feld), "{name}: Feld {feld} fehlt");
        }

        // Netzspannungen vergleichen (relativ <= 1e-9)
        let rech_netze = rech.get("netze").liste();
        let sim_netze = sim.get("netze").liste();
        assert_eq!(sim_netze.len(), rech_netze.len(), "{name}: Anzahl Netze");
        for rn in rech_netze {
            let id = rn.get("id").text();
            let sn = finde(sim.get("netze"), "id", id);
            assert_eq!(
                sn.get("bestimmt"),
                rn.get("bestimmt"),
                "{name}.{id}: bestimmt"
            );
            match (rn.get("spannung").zahl(), sn.get("spannung").zahl()) {
                (Some(a), Some(b)) => rel_gleich(&format!("{name}.{id}.U"), a, b, 1e-9),
                (None, None) => (),
                (a, b) => panic!("{name}.{id}: spannung {a:?} vs {b:?}"),
            }
        }

        // Bauteilgrößen vergleichen (relativ <= 1e-9)
        for rb in rech.get("bauteile").liste() {
            let id = rb.get("id").text();
            let sb = finde(sim.get("bauteile"), "id", id);
            assert!(sb.hat("modellstufe"), "{name}.{id}: modellstufe fehlt");
            assert!(
                sb.hat("grund_modellstufe"),
                "{name}.{id}: grund_modellstufe fehlt"
            );
            assert_eq!(
                sb.get("zustand").text(),
                rb.get("zustand").text(),
                "{name}.{id}: zustand"
            );
            for rg in rb.get("groessen").liste() {
                let gname = rg.get("name").text();
                let sg = finde(sb.get("groessen"), "name", gname);
                match (rg.get("wert").zahl(), sg.get("wert").zahl()) {
                    (Some(a), Some(b)) => {
                        // `rechnen` setzt Ströme unter 1 nA (und deren Leistung) auf 0
                        // (modelle.rs, gmin-Reststrom). `simulieren` rundet nichts weg.
                        if a == 0.0 && (gname.starts_with('I') || gname == "P") {
                            assert!(
                                b.abs() < 1e-9,
                                "{name}.{id}.{gname}: {b} erwartet < 1 nA (rechnen rundet auf 0)"
                            );
                        } else {
                            rel_gleich(&format!("{name}.{id}.{gname}"), a, b, 1e-9);
                        }
                    }
                    (None, None) => (),
                    (a, b) => panic!("{name}.{id}.{gname}: {a:?} vs {b:?}"),
                }
            }
        }

        // Leitungen vergleichen (relativ <= 1e-9)
        for rl in rech.get("leitungen").liste() {
            let id = rl.get("id").text();
            let sl = finde(sim.get("leitungen"), "id", id);
            for feld in ["widerstand", "strom", "spannung"] {
                match (rl.get(feld).zahl(), sl.get(feld).zahl()) {
                    (Some(a), Some(b)) => rel_gleich(&format!("{name}.{id}.{feld}"), a, b, 1e-9),
                    (None, None) => (),
                    (a, b) => panic!("{name}.{id}.{feld}: {a:?} vs {b:?}"),
                }
            }
        }
    }
}

#[test]
fn m1_parallelquellen_fehler_ohne_absturz() {
    let text = std::fs::read_to_string("tests/sim/nicht-konvergiert-parallelquellen.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("ok"), &Json::Bool(true));
    assert_eq!(res.get("zustand").text(), "fehler");
    assert!(
        res.get("pruefungen")
            .liste()
            .iter()
            .any(|p| p.get("stufe").text() == "fehler"),
        "Fehlerprüfung erwartet: {}",
        res.get("pruefungen").schreiben()
    );
}

#[test]
fn m1_simulieren_datei_flag_und_fehlerhafte_eingabe() {
    let aus = Command::new(env!("CARGO_BIN_EXE_ohmwerk-kern"))
        .args([
            "simulieren",
            "--datei",
            "tests/sim/nicht-konvergiert-parallelquellen.json",
        ])
        .output()
        .unwrap();
    assert!(aus.status.success());
    let j = json::lesen(&String::from_utf8(aus.stdout).unwrap()).unwrap();
    assert_eq!(j.get("ok"), &Json::Bool(true));
    assert_eq!(j.get("zustand").text(), "fehler");

    for kaputt in ["", "{}", r#"{"aufbau":{},"analyse":{"art":"op"}}"#, r#"{"aufbau":{"ohmwerk":1},"analyse":{"art":"unbekannt"}}"#] {
        let f = aufruf("simulieren", kaputt, 2);
        assert_eq!(f.get("ok"), &Json::Bool(false));
        assert!(!f.get("fehler").text().is_empty());
    }
}

fn ut_27c() -> f64 {
    1.380_649e-23 * 300.15 / 1.602_176_634e-19
}

/// Bisektion auf 1e-15 V für monoton fallende Funktion f(u) mit f(a) >= 0 >= f(b).
fn bisektion(mut a: f64, mut b: f64, f: impl Fn(f64) -> f64) -> f64 {
    assert!(f(a) >= 0.0 && f(b) <= 0.0, "Kein Vorzeichenwechsel im Intervall [{a}, {b}]");
    for _ in 0..120 {
        let m = 0.5 * (a + b);
        if (b - a).abs() <= 1e-15 {
            return m;
        }
        if f(m) >= 0.0 {
            a = m;
        } else {
            b = m;
        }
    }
    0.5 * (a + b)
}

#[test]
fn m2_diode_shockley_bisektion_und_rs_und_durchbruch() {
    let text = std::fs::read_to_string("tests/sim/diode-shockley.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let d1 = finde(res.get("bauteile"), "id", "D1");
    assert_eq!(d1.get("modellstufe").text(), "spice");

    let u_sim = finde(d1.get("groessen"), "name", "U").get("wert").zahl().unwrap();
    let i_sim = finde(d1.get("groessen"), "name", "I").get("wert").zahl().unwrap();

    let ut = ut_27c();
    let is = 1e-14;
    let u_exakt = bisektion(0.0, 2.0, |u| (5.0 - u) / 1000.0 - is * (u / ut).exp_m1());
    let i_exakt = (5.0 - u_exakt) / 1000.0;

    let vntol = 1e-6;
    let reltol = 1e-3;
    assert!(
        (u_sim - u_exakt).abs() <= vntol + reltol * u_exakt.abs(),
        "U_D: {u_sim} vs {u_exakt}"
    );
    assert!(
        (i_sim - i_exakt).abs() <= 1e-12 + reltol * i_exakt.abs(),
        "I_D: {i_sim} vs {i_exakt}"
    );

    // Mit verschärfter Toleranz reltol = 1e-6 quadratisch noch genauer
    let mut fein_in = json::lesen(&text).unwrap();
    fein_in.set(
        "optionen",
        obj!("reltol" => 1e-6, "vntol" => 1e-9, "abstol" => 1e-15),
    );
    let fein_res = aufruf("simulieren", &fein_in.schreiben(), 0);
    let d1_f = finde(fein_res.get("bauteile"), "id", "D1");
    let u_fein = finde(d1_f.get("groessen"), "name", "U")
        .get("wert")
        .zahl()
        .unwrap();
    rel_gleich("diode.U_D_fein", u_fein, u_exakt, 1e-9);

    // Kleinsignalwert r_d prüfen
    let rd_sim = d1.get("kleinsignal").get("r_d").zahl().unwrap();
    let rd_exakt = ut / (is * (u_exakt / ut).exp());
    rel_gleich("diode.r_d", rd_sim, rd_exakt, 1e-4);

    // Diode mit RS = 10 Ohm als innerem Knoten und Z-Durchbruch BV = 5.1 V, IBV = 1 mA
    let zener_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": -10, "quelle": "annahme"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "B1.+"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "Z1", "modell": "zenerdiode", "pins": {"A": "R1.2", "K": "B1.-"},
                 "werte": {
                    "IS": {"wert": 1e-14, "quelle": "annahme"},
                    "N": {"wert": 1, "quelle": "annahme"},
                    "RS": {"wert": 10, "quelle": "annahme"},
                    "BV": {"wert": 5.1, "quelle": "annahme"},
                    "IBV": {"wert": 1e-3, "quelle": "annahme"}
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let zres = aufruf("simulieren", zener_in, 0);
    assert_eq!(zres.get("zustand").text(), "geloest");
    let z1 = finde(zres.get("bauteile"), "id", "Z1");
    assert_eq!(z1.get("modellstufe").text(), "spice");
    let uz_sim = finde(z1.get("groessen"), "name", "U").get("wert").zahl().unwrap();
    let iz_sim = finde(z1.get("groessen"), "name", "I").get("wert").zahl().unwrap();
    // Rückwärtsstrom mit RS = 10 Ohm + R1 = 1000 Ohm:
    // U_ges = -10 V = U_j + (1000 + 10) * I, mit I = -IS - (IBV - IS) * exp(-(U_j + BV)/U_T)
    let uj_exakt = bisektion(-6.0, -4.5, |uj| {
        let i = -is - (1e-3 - is) * (-(uj + 5.1) / ut).exp();
        (-10.0 - uj) / 1010.0 - i
    });
    let i_z_exakt = (-10.0 - uj_exakt) / 1010.0;
    let uz_exakt = uj_exakt + 10.0 * i_z_exakt;
    rel_gleich("zener.U", uz_sim, uz_exakt, 1e-6);
    rel_gleich("zener.I", iz_sim, i_z_exakt, 1e-6);
}

#[test]
fn m2_bjt_und_mos_geschlossene_rechnung() {
    // 1) NPN Gummel-Poon mit Early-Effekt VAF = 100 V
    let text = std::fs::read_to_string("tests/sim/bjt-arbeitspunkt.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let q1 = finde(res.get("bauteile"), "id", "Q1");
    assert_eq!(q1.get("modellstufe").text(), "spice");

    let ut = ut_27c();
    let is = 1e-14;
    let bf = 100.0;
    let vaf = 100.0;
    let vcc = 12.0;
    let rb = 100_000.0;
    let rc = 1000.0;
    // I_B = (IS/BF)*(exp(vbe/ut) - 1) - IS = (vcc - vbe)/rb (im aktiven Bereich i_r ≈ -IS)
    let vbe_exakt = bisektion(0.1, 1.5, |vbe| {
        (vcc - vbe) / rb - (is / bf) * (vbe / ut).exp_m1()
    });
    let ib_exakt = (vcc - vbe_exakt) / rb;
    let if_exakt = is * (vbe_exakt / ut).exp_m1();
    // I_C = (if_exakt + IS) * (1 - vbc / VAF), mit vbc = vbe - (vcc - rc * I_C)
    // => I_C = if_exakt * (1 - (vbe - vcc)/VAF - (rc/VAF)*I_C)
    let ic_exakt =
        (if_exakt + is) * (1.0 - (vbe_exakt - vcc) / vaf) / (1.0 + (if_exakt + is) * rc / vaf);
    let vce_exakt = vcc - rc * ic_exakt;

    let vbe_sim = finde(q1.get("groessen"), "name", "U_BE").get("wert").zahl().unwrap();
    let vce_sim = finde(q1.get("groessen"), "name", "U_CE").get("wert").zahl().unwrap();
    let ib_sim = finde(q1.get("groessen"), "name", "I_B").get("wert").zahl().unwrap();
    let ic_sim = finde(q1.get("groessen"), "name", "I_C").get("wert").zahl().unwrap();
    rel_gleich("Q1.U_BE", vbe_sim, vbe_exakt, 1e-6);
    rel_gleich("Q1.U_CE", vce_sim, vce_exakt, 1e-5);
    rel_gleich("Q1.I_B", ib_sim, ib_exakt, 1e-5);
    rel_gleich("Q1.I_C", ic_sim, ic_exakt, 1e-5);
    assert!(q1.get("kleinsignal").get("g_m").zahl().unwrap() > 0.0);

    // 2) MOSFET Level 1 in Sättigung mit LAMBDA
    let mtext = std::fs::read_to_string("tests/sim/mos-arbeitspunkt.json").unwrap();
    let mres = aufruf("simulieren", &mtext, 0);
    assert_eq!(mres.get("zustand").text(), "geloest");
    let m1 = finde(mres.get("bauteile"), "id", "M1");
    assert_eq!(m1.get("modellstufe").text(), "spice");

    let kp: f64 = 0.002;
    let vto: f64 = 1.0;
    let lambda: f64 = 0.02;
    let vdd: f64 = 10.0;
    let vgs: f64 = 3.0;
    let rd: f64 = 500.0;
    let i0 = 0.5 * kp * (vgs - vto).powi(2);
    let id_exakt = i0 * (1.0 + lambda * vdd) / (1.0 + i0 * lambda * rd);
    let vds_exakt = vdd - rd * id_exakt;

    let id_sim = finde(m1.get("groessen"), "name", "I_D").get("wert").zahl().unwrap();
    let vds_sim = finde(m1.get("groessen"), "name", "U_DS").get("wert").zahl().unwrap();
    rel_gleich("M1.I_D", id_sim, id_exakt, 1e-7);
    rel_gleich("M1.U_DS", vds_sim, vds_exakt, 1e-7);
    let gm_exakt = kp * (vgs - vto) * (1.0 + lambda * vds_exakt);
    rel_gleich(
        "M1.g_m",
        m1.get("kleinsignal").get("g_m").zahl().unwrap(),
        gm_exakt,
        1e-6,
    );
}

#[test]
fn m2_lehrbuchfaelle_aus_vertrag_6() {
    for name in ["led-fest", "led-verkehrt", "transistor", "rinne"] {
        let pfad = format!("tests/faelle/{name}.json");
        let roh = std::fs::read_to_string(&pfad).unwrap();
        let aufbau = json::lesen(&roh).unwrap();
        let rech = aufruf("rechnen", &roh, 0);
        let sim_in = obj!("aufbau" => aufbau, "analyse" => obj!("art" => "op"));
        let sim = aufruf("simulieren", &sim_in.schreiben(), 0);

        assert_eq!(sim.get("zustand").text(), rech.get("zustand").text(), "{name}");
        for rb in rech.get("bauteile").liste() {
            let id = rb.get("id").text();
            let sb = finde(sim.get("bauteile"), "id", id);
            if matches!(rb.get("modell").text(), "led" | "diode" | "zenerdiode" | "npn" | "pnp" | "nmos" | "pmos") {
                assert_eq!(sb.get("modellstufe").text(), "lehrbuch", "{name}.{id}");
            }
            assert_eq!(sb.get("zustand").text(), rb.get("zustand").text(), "{name}.{id}");
            for rg in rb.get("groessen").liste() {
                let gname = rg.get("name").text();
                let sg = finde(sb.get("groessen"), "name", gname);
                match (rg.get("wert").zahl(), sg.get("wert").zahl()) {
                    (Some(a), Some(b)) => {
                        if a == 0.0 && (gname.starts_with('I') || gname == "P") {
                            assert!(b.abs() < 1e-9, "{name}.{id}.{gname}: {b}");
                        } else {
                            rel_gleich(&format!("{name}.{id}.{gname}"), a, b, 1e-9);
                        }
                    }
                    (None, None) => (),
                    (a, b) => panic!("{name}.{id}.{gname}: {a:?} vs {b:?}"),
                }
            }
        }
    }
}

#[test]
fn m2_dc_durchlauf_diode() {
    let text = std::fs::read_to_string("tests/sim/dc-durchlauf-diode.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let werte = res.get("werte").liste();
    assert_eq!(werte.len(), 13); // -1.0 bis 2.0 in 0.25-V-Schritten
    let u_d = res.get("groessen").get("D1").get("U").liste();
    let i_d = res.get("groessen").get("D1").get("I").liste();
    assert_eq!(u_d.len(), 13);
    assert_eq!(i_d.len(), 13);

    let ut = ut_27c();
    let is = 1e-14;
    for (k, w) in werte.iter().enumerate() {
        let uq = w.zahl().unwrap();
        let u_exakt = bisektion(-2.0, 2.5, |u| (uq - u) / 1000.0 - is * (u / ut).exp_m1());
        let i_exakt = (uq - u_exakt) / 1000.0;
        let us = u_d[k].zahl().unwrap();
        let is_sim = i_d[k].zahl().unwrap();
        assert!(
            (us - u_exakt).abs() <= 1e-6 + 1e-3 * u_exakt.abs(),
            "dc[{k}] U_q={uq}: {us} vs {u_exakt}"
        );
        assert!(
            (is_sim - i_exakt).abs() <= 1e-9 + 1e-3 * i_exakt.abs(),
            "dc[{k}] U_q={uq}: {is_sim} vs {i_exakt}"
        );
    }
}

#[test]
fn m2_pnp_und_pmos_und_fortsetzung() {
    // PNP aktiv: E an 12 V, B über 100 kΩ an 0 V, C über 1 kΩ an 0 V
    let pnp_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 12, "quelle": "annahme"}}},
                {"id": "RB", "modell": "widerstand", "pins": {"1": "B1.-"}, "werte": {"R": {"wert": 100000, "quelle": "annahme"}}},
                {"id": "RC", "modell": "widerstand", "pins": {"1": "B1.-"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "Q1", "modell": "pnp", "pins": {"B": "RB.2", "C": "RC.2", "E": "B1.+"},
                 "werte": {"IS": {"wert": 1e-14, "quelle": "annahme"}, "BF": {"wert": 80, "quelle": "annahme"}}}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res = aufruf("simulieren", pnp_in, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let q1 = finde(res.get("bauteile"), "id", "Q1");
    let ut = ut_27c();
    let is = 1e-14;
    let bf = 80.0;
    let veb_exakt = bisektion(0.1, 1.5, |v| (12.0 - v) / 100_000.0 - (is / bf) * (v / ut).exp_m1());
    let ib_exakt = -(12.0 - veb_exakt) / 100_000.0; // aus Basis heraus -> negativ
    let ic_exakt = -bf * (-ib_exakt);
    let ib_sim = finde(q1.get("groessen"), "name", "I_B").get("wert").zahl().unwrap();
    let ic_sim = finde(q1.get("groessen"), "name", "I_C").get("wert").zahl().unwrap();
    rel_gleich("PNP.I_B", ib_sim, ib_exakt, 1e-4);
    rel_gleich("PNP.I_C", ic_sim, ic_exakt, 1e-4);

    // PMOS Level 1 in Sättigung: S an 10 V, G an 7 V (V_GS = -3 V, VTO = -1 V), D über 500 Ω an 0 V
    let pmos_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "VDD", "modell": "spannungsquelle", "werte": {"U": {"wert": 10, "quelle": "annahme"}}},
                {"id": "VG", "modell": "spannungsquelle", "pins": {"-": "VDD.-"}, "werte": {"U": {"wert": 7, "quelle": "annahme"}}},
                {"id": "RD", "modell": "widerstand", "pins": {"1": "VDD.-"}, "werte": {"R": {"wert": 500, "quelle": "annahme"}}},
                {"id": "M1", "modell": "pmos", "pins": {"G": "VG.+", "D": "RD.2", "S": "VDD.+"},
                 "werte": {"VTO": {"wert": -1, "quelle": "annahme"}, "KP": {"wert": 0.002, "quelle": "annahme"}}}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let mres = aufruf("simulieren", pmos_in, 0);
    assert_eq!(mres.get("zustand").text(), "geloest");
    let m1 = finde(mres.get("bauteile"), "id", "M1");
    let id_sim = finde(m1.get("groessen"), "name", "I_D").get("wert").zahl().unwrap();
    let id_exakt = -0.5 * 0.002 * (3.0_f64 - 1.0).powi(2); // -4 mA (aus Drain heraus)
    rel_gleich("PMOS.I_D", id_sim, id_exakt, 1e-6);

    // gmin-Stepping auslösen durch sehr kleines itl1 = 3 bei einer Diode an 10 V
    let step_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 10, "quelle": "annahme"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "B1.+"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "D1", "modell": "diode", "pins": {"A": "R1.2", "K": "B1.-"},
                 "werte": {"IS": {"wert": 1e-14, "quelle": "annahme"}, "N": {"wert": 1, "quelle": "annahme"}}}
            ]
        },
        "analyse": {"art": "op"},
        "optionen": {"itl1": 3}
    }"#;
    let sres = aufruf("simulieren", step_in, 0);
    assert_eq!(sres.get("zustand").text(), "geloest");
    assert_eq!(sres.get("konvergenz").get("gmin_stepping"), &Json::Bool(true));
}

fn netz_von_pin<'a>(res: &'a Json, bauteil: &str, pin: &str) -> String {
    finde(res.get("bauteile"), "id", bauteil)
        .get("pins")
        .get(pin)
        .text()
        .to_string()
}

fn wert_bei_zeit(zeiten: &[Json], werte: &[Json], ziel_t: f64) -> f64 {
    let idx = zeiten
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| {
            (a.zahl().unwrap() - ziel_t)
                .abs()
                .total_cmp(&(b.zahl().unwrap() - ziel_t).abs())
        })
        .unwrap()
        .0;
    assert!(
        (zeiten[idx].zahl().unwrap() - ziel_t).abs() < 1e-9,
        "Zeitpunkt {ziel_t} nicht exakt im Raster (nächster {})",
        zeiten[idx].zahl().unwrap()
    );
    werte[idx].zahl().unwrap()
}

#[test]
fn m3_rc_laden_und_gear2() {
    let text = std::fs::read_to_string("tests/sim/rc-laden.json").unwrap();
    let tau: f64 = 1e-3;
    let u0: f64 = 5.0;

    // 1. Vorgaben (reltol = 1e-3): Abweichung <= 1e-3 bei tau, 2*tau, 5*tau
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let netz_c = netz_von_pin(&res, "C1", "1");
    let zeit = res.get("zeit").liste();
    let uc = res.get("netze").get(&netz_c).liste();
    for k in [1.0_f64, 2.0, 5.0] {
        let t = k * tau;
        let soll = u0 * (1.0 - (-t / tau).exp());
        let ist = wert_bei_zeit(zeit, uc, t);
        rel_gleich(&format!("RC(default) t={k}tau"), ist, soll, 1e-3);
    }

    // 2. reltol = 1e-6: Abweichung <= 1e-5
    let mut fein = json::lesen(&text).unwrap();
    fein.set("optionen", obj!("reltol" => 1e-6));
    let res_f = aufruf("simulieren", &fein.schreiben(), 0);
    assert_eq!(res_f.get("zustand").text(), "geloest");
    let zeit_f = res_f.get("zeit").liste();
    let uc_f = res_f.get("netze").get(&netz_c).liste();
    for k in [1.0_f64, 2.0, 5.0] {
        let t = k * tau;
        let soll = u0 * (1.0 - (-t / tau).exp());
        let ist = wert_bei_zeit(zeit_f, uc_f, t);
        rel_gleich(&format!("RC(reltol=1e-6) t={k}tau"), ist, soll, 1e-5);
    }

    // 3. Gear 2 prüfen
    let mut g2 = json::lesen(&text).unwrap();
    let mut an = g2.get("analyse").clone();
    an.set("verfahren", "gear2");
    g2.set("analyse", an);
    let res_g = aufruf("simulieren", &g2.schreiben(), 0);
    assert_eq!(res_g.get("zustand").text(), "geloest");
    let zeit_g = res_g.get("zeit").liste();
    let uc_g = res_g.get("netze").get(&netz_c).liste();
    for k in [1.0_f64, 2.0, 5.0] {
        let t = k * tau;
        let soll = u0 * (1.0 - (-t / tau).exp());
        let ist = wert_bei_zeit(zeit_g, uc_g, t);
        rel_gleich(&format!("RC(gear2) t={k}tau"), ist, soll, 1e-3);
    }
}

#[test]
fn m3_rl_einschalten() {
    let text = std::fs::read_to_string("tests/sim/rl-einschalten.json").unwrap();
    let r: f64 = 100.0;
    let l: f64 = 0.01;
    let tau = l / r;
    let i_end = 5.0 / r;

    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let zeit = res.get("zeit").liste();
    let il = res.get("stroeme").get("L1").liste();
    for k in [1.0_f64, 2.0, 5.0] {
        let t = k * tau;
        let soll = i_end * (1.0 - (-t / tau).exp());
        let ist = wert_bei_zeit(zeit, il, t);
        rel_gleich(&format!("RL(default) t={k}tau"), ist, soll, 1e-3);
    }

    let mut fein = json::lesen(&text).unwrap();
    fein.set("optionen", obj!("reltol" => 1e-6));
    let res_f = aufruf("simulieren", &fein.schreiben(), 0);
    let zeit_f = res_f.get("zeit").liste();
    let il_f = res_f.get("stroeme").get("L1").liste();
    for k in [1.0_f64, 2.0, 5.0] {
        let t = k * tau;
        let soll = i_end * (1.0 - (-t / tau).exp());
        let ist = wert_bei_zeit(zeit_f, il_f, t);
        rel_gleich(&format!("RL(reltol=1e-6) t={k}tau"), ist, soll, 1e-5);
    }
}

#[test]
fn m3_lc_ungedaempft_trapez_und_euler() {
    let text = std::fs::read_to_string("tests/sim/lc-ungedaempft.json").unwrap();
    let l: f64 = 0.001;
    let c: f64 = 1e-6;
    let f0 = 1.0 / (2.0 * std::f64::consts::PI * (l * c).sqrt());
    let t0 = 1.0 / f0;

    // Trapez: Frequenz ± 0.1 %, Amplitude nach 10 Perioden >= 99 %
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let netz_c = netz_von_pin(&res, "C1", "1");
    let zeit: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let uc: Vec<f64> = res.get("netze").get(&netz_c).liste().iter().map(|v| v.zahl().unwrap()).collect();

    // Nulldurchgänge (fallende Flanke: + -> -) linear interpoliert
    let mut nullstellen = vec![];
    for i in 1..uc.len() {
        if uc[i - 1] > 0.0 && uc[i] <= 0.0 {
            let frac = uc[i - 1] / (uc[i - 1] - uc[i]);
            nullstellen.push(zeit[i - 1] + frac * (zeit[i] - zeit[i - 1]));
        }
    }
    assert!(nullstellen.len() >= 9, "Zu wenige Perioden: {}", nullstellen.len());
    let t_gemessen = (nullstellen[nullstellen.len() - 1] - nullstellen[0]) / ((nullstellen.len() - 1) as f64);
    let f_gemessen = 1.0 / t_gemessen;
    rel_gleich("LC.f0", f_gemessen, f0, 1e-3);

    // Amplitude in der 10. Periode (ab 9 * T0)
    let amp_spaet = zeit
        .iter()
        .zip(&uc)
        .filter(|(&t, _)| t >= 9.0 * t0)
        .map(|(_, &u)| u.abs())
        .fold(0.0_f64, f64::max);
    assert!(amp_spaet >= 0.99, "Trapez-Amplitude nach 10 Perioden: {amp_spaet}");

    // Euler rückwärts: Amplitude sinkt deutlich und Hinweis auf Dämpfung im Ergebnis
    let mut eu = json::lesen(&text).unwrap();
    let mut an = eu.get("analyse").clone();
    an.set("verfahren", "euler");
    eu.set("analyse", an);
    let res_e = aufruf("simulieren", &eu.schreiben(), 0);
    assert_eq!(res_e.get("zustand").text(), "geloest");
    let uc_e: Vec<f64> = res_e.get("netze").get(&netz_c).liste().iter().map(|v| v.zahl().unwrap()).collect();
    let zeit_e: Vec<f64> = res_e.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let amp_euler = zeit_e
        .iter()
        .zip(&uc_e)
        .filter(|(&t, _)| t >= 9.0 * t0)
        .map(|(_, &u)| u.abs())
        .fold(0.0_f64, f64::max);
    assert!(
        amp_euler < 0.95 && amp_euler < amp_spaet - 0.04,
        "Euler-Dämpfung erwartet, Amplitude war {amp_euler} (Trapez: {amp_spaet})"
    );
    assert!(
        res_e.get("pruefungen").liste().iter().any(|p| {
            p.get("stufe").text() == "hinweis" && p.get("text").text().contains("Dämpfung")
        }),
        "Hinweis auf Dämpfung bei Euler fehlt: {}",
        res_e.get("pruefungen").schreiben()
    );
}

#[test]
fn m3_rlc_gedaempft_drei_faelle() {
    let basis = json::lesen(&std::fs::read_to_string("tests/sim/rlc-gedaempft.json").unwrap()).unwrap();
    let l: f64 = 0.01;
    let c: f64 = 1e-6;
    let u0: f64 = 5.0;
    let w0 = 1.0 / (l * c).sqrt();

    for (fall, r_val) in [("schwingend", 40.0_f64), ("aperiodisch", 200.0), ("kriechend", 500.0)] {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bauteile = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bauteile {
            if bt.get("id").text() == "R1" {
                bt.set("werte", obj!("R" => obj!("wert" => r_val, "quelle" => "annahme")));
            }
        }
        aufb.set("bauteile", bauteile);
        eing.set("aufbau", aufb);

        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest", "{fall}");
        let netz_c = netz_von_pin(&res, "C1", "1");
        let zeit = res.get("zeit").liste();
        let uc = res.get("netze").get(&netz_c).liste();

        let alpha = r_val / (2.0 * l);
        let mut max_err = 0.0_f64;
        for (tz, uz) in zeit.iter().zip(uc.iter()) {
            let t = tz.zahl().unwrap();
            let ist = uz.zahl().unwrap();
            let soll = if (alpha - w0).abs() < 1e-9 {
                u0 * (1.0 - (-alpha * t).exp() * (1.0 + alpha * t))
            } else if alpha < w0 {
                let wd = (w0 * w0 - alpha * alpha).sqrt();
                u0 * (1.0 - (-alpha * t).exp() * ((wd * t).cos() + (alpha / wd) * (wd * t).sin()))
            } else {
                let d = (alpha * alpha - w0 * w0).sqrt();
                let s1 = -alpha + d;
                let s2 = -alpha - d;
                u0 * (1.0 - (s2 * (s1 * t).exp() - s1 * (s2 * t).exp()) / (s2 - s1))
            };
            max_err = max_err.max((ist - soll).abs() / u0);
        }
        assert!(max_err <= 1e-3, "RLC {fall}: max relativer Fehler {max_err}");
    }
}

#[test]
fn m3_einweggleichrichter_ladungs_und_energiebilanz() {
    let text = std::fs::read_to_string("tests/sim/einweggleichrichter.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");

    let zeit: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let ic: Vec<f64> = res.get("stroeme").get("C1").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let ir: Vec<f64> = res.get("stroeme").get("R1").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let pb: Vec<f64> = res.get("leistung").get("B1").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let pr: Vec<f64> = res.get("leistung").get("R1").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let pd: Vec<f64> = res.get("leistung").get("D1").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let netz_c = netz_von_pin(&res, "C1", "1");
    let uc: Vec<f64> = res.get("netze").get(&netz_c).liste().iter().map(|v| v.zahl().unwrap()).collect();

    // Eingeschwungene Periode: [0.08 s, 0.10 s] (5. Periode bei 50 Hz)
    let mut q_rein = 0.0;
    let mut q_raus = 0.0;
    let mut e_quelle = 0.0;
    let mut e_verluste = 0.0;
    let mut u_start = None;
    let mut u_ende = 0.0;
    for i in 1..zeit.len() {
        if zeit[i - 1] < 0.08 - 1e-9 || zeit[i] > 0.10 + 1e-9 {
            continue;
        }
        if u_start.is_none() {
            u_start = Some(uc[i - 1]);
        }
        u_ende = uc[i];
        let dt = zeit[i] - zeit[i - 1];
        let i_m = 0.5 * (ic[i - 1] + ic[i]);
        if i_m >= 0.0 {
            q_rein += i_m * dt;
        } else {
            q_raus += (-i_m) * dt;
        }
        e_quelle += 0.5 * (pb[i - 1] + pb[i]) * dt;
        e_verluste += 0.5 * (pr[i - 1] + pr[i] + pd[i - 1] + pd[i]) * dt;
    }
    assert!(q_rein > 1e-4, "Kondensator wurde nicht geladen: {q_rein}");
    let q_rel = (q_rein - q_raus).abs() / q_rein;
    assert!(
        q_rel <= 0.005,
        "Ladungsbilanz verletzt: Q_rein={q_rein}, Q_raus={q_raus}, rel={q_rel}"
    );
    let de_c = 0.5 * 1000e-6 * (u_ende * u_ende - u_start.unwrap().powi(2));
    let e_rel = (e_quelle - (e_verluste + de_c)).abs() / e_quelle.abs();
    assert!(
        e_rel <= 0.005,
        "Energiebilanz verletzt: E_q={e_quelle}, E_v+dEc={}, rel={e_rel}",
        e_verluste + de_c
    );
    // Ausgangsspannung geglättet im Bereich ~8.5..9.5 V
    assert!(u_ende > 8.0 && u_ende < 9.8, "u_C = {u_ende}");
    assert!(ir.iter().any(|&v| v > 8e-3));
}

#[test]
fn m3_lehrbuch_diode_zeitbereich_und_schaltzeitpunkte() {
    let text = std::fs::read_to_string("tests/sim/lehrbuch-diode-zeit.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let zeit: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let ir: Vec<f64> = res.get("stroeme").get("R1").liste().iter().map(|v| v.zahl().unwrap()).collect();

    let w = 2.0 * std::f64::consts::PI * 50.0;
    for (&t, &i) in zeit.iter().zip(&ir) {
        let uq = 5.0 * (w * t).sin();
        if uq < 0.7 - 1e-4 {
            assert!(i.abs() < 1e-9, "t={t}: u={uq} < 0.7 V, aber i={i}");
        } else if uq > 0.7 + 1e-4 {
            let soll = (uq - 0.7) / 1000.0;
            assert!((i - soll).abs() < 1e-6, "t={t}: i={i} statt {soll}");
        }
    }

    // Umschaltzeitpunkte t_ein und t_aus auf t_ereignis (1e-9 s) genau:
    // direkt vor und nach t_ein = asin(0.7/5)/w prüfen
    let t_ein = (0.7_f64 / 5.0).asin() / w;
    let t_aus = (std::f64::consts::PI - (0.7_f64 / 5.0).asin()) / w;
    let ereignisse = res.get("ereignisse").liste();
    assert!(
        ereignisse.iter().any(|e| (e.get("t").zahl().unwrap() - t_ein).abs() <= 2e-9),
        "Einschaltzeitpunkt {t_ein} fehlt in {}",
        res.get("ereignisse").schreiben()
    );
    assert!(
        ereignisse.iter().any(|e| (e.get("t").zahl().unwrap() - t_aus).abs() <= 2e-9),
        "Ausschaltzeitpunkt {t_aus} fehlt in {}",
        res.get("ereignisse").schreiben()
    );
}

#[test]
fn m3_schalter_ereignis_und_extreme_und_pruefung_mit_zeit() {
    // Schalter schließt bei t = 1 ms und belastet einen 100-Ohm-Widerstand (P_max = 0.1 W) an 5 V -> 250 mW > 100 mW!
    let eing = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "S1", "modell": "schalter", "pins": {"1": "B1.+"}, "zustand": "aus",
                 "ereignisse": [{"t": 0.001, "zustand": "an"}, {"t": 0.0015, "zustand": "aus"}]},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "S1.2", "2": "B1.-"},
                 "werte": {"R": {"wert": 100, "quelle": "annahme"}, "P_max": {"wert": 0.1, "quelle": "annahme"}}}
            ]
        },
        "analyse": {"art": "tran", "t_stop": 0.004, "t_schritt": 0.001}
    }"#;
    let res = aufruf("simulieren", eing, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    // Obwohl t_schritt = 1 ms und der Puls nur bis 1.5 ms dauert, muss `extreme` die Spitze 0.25 W aus inneren Schritten erfassen!
    let ext_p = res.get("extreme").get("leistung").get("R1");
    rel_gleich("R1.P.max", ext_p.get("max").zahl().unwrap(), 0.25, 1e-6);
    assert!(
        res.get("pruefungen").liste().iter().any(|p| {
            p.get("stufe").text() == "fehler"
                && p.get("bauteil").text() == "R1"
                && p.get("text").text().contains("bei t =")
                && p.get("zeit").zahl().is_some()
        }),
        "Prüfung mit Zeitpunkt erwartet: {}",
        res.get("pruefungen").schreiben()
    );
}

// =========================================================================
// M4: Wechselstrom-Kleinsignal (AC)
// =========================================================================

fn interp_log_f(freqs: &[f64], vals: &[f64], f_ziel: f64) -> f64 {
    for i in 1..freqs.len() {
        if freqs[i - 1] <= f_ziel && f_ziel <= freqs[i] {
            let a = (f_ziel.ln() - freqs[i - 1].ln()) / (freqs[i].ln() - freqs[i - 1].ln());
            return vals[i - 1] + a * (vals[i] - vals[i - 1]);
        }
    }
    panic!("Frequenz {f_ziel} nicht im Bereich");
}

#[test]
fn m4_tiefpass_rc_ac() {
    let text = std::fs::read_to_string("tests/sim/tiefpass-rc-ac.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");

    let r: f64 = 1000.0;
    let c: f64 = 100e-9;
    let fg = 1.0 / (2.0 * std::f64::consts::PI * r * c);

    let netz_c = netz_von_pin(&res, "C1", "1");
    let freqs: Vec<f64> = res
        .get("frequenz")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let betrag: Vec<f64> = res
        .get("netze")
        .get(&netz_c)
        .get("betrag")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let phase: Vec<f64> = res
        .get("netze")
        .get(&netz_c)
        .get("phase_grad")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let db: Vec<f64> = betrag.iter().map(|&b| 20.0 * b.log10()).collect();

    // Exakte Prüfung an jedem gerechneten Punkt gegen H(jw) = 1 / (1 + j*w*R*C)
    for ((&f, &b), &ph) in freqs.iter().zip(&betrag).zip(&phase) {
        let x = 2.0 * std::f64::consts::PI * f * r * c;
        let soll_b = 1.0 / (1.0 + x * x).sqrt();
        let soll_ph = (-x).atan().to_degrees();
        rel_gleich(&format!("RC-AC |H| bei {f} Hz"), b, soll_b, 1e-9);
        assert!(
            (ph - soll_ph).abs() < 1e-7,
            "RC-AC Phase bei {f} Hz: {ph} vs {soll_ph}"
        );
    }

    // Pflichtprüfung RECHENWERK.md 8: bei f_g: -3.0103 dB +/- 0.01 dB, Phase -45 Grad +/- 0.1 Grad
    let db_fg = interp_log_f(&freqs, &db, fg);
    let ph_fg = interp_log_f(&freqs, &phase, fg);
    let soll_db_fg = -10.0 * 2.0_f64.log10(); // -3.0102999566...
    assert!(
        (db_fg - soll_db_fg).abs() <= 0.01,
        "Betrag bei f_g: {db_fg} dB vs {soll_db_fg} dB"
    );
    assert!(
        (ph_fg - (-45.0)).abs() <= 0.1,
        "Phase bei f_g: {ph_fg}° vs -45°"
    );

    // Bei 100 * f_g: Steigung -20 dB/Dekade +/- 0.05 dB (zwischen 30*f_g und 300*f_g -> exakt 1 Dekade um 100*f_g)
    let db_unten = interp_log_f(&freqs, &db, 30.0 * fg);
    let db_oben = interp_log_f(&freqs, &db, 300.0 * fg);
    let steigung = db_oben - db_unten;
    assert!(
        (steigung - (-20.0)).abs() <= 0.05,
        "Steigung bei 100*f_g: {steigung} dB/Dekade"
    );
}

#[test]
fn m4_schwingkreis_rlc_ac() {
    let text = std::fs::read_to_string("tests/sim/schwingkreis-rlc-ac.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");

    let r: f64 = 10.0;
    let l: f64 = 0.01;
    let c: f64 = 1e-6;
    let f0 = 1.0 / (2.0 * std::f64::consts::PI * (l * c).sqrt());
    let q_soll = (1.0 / r) * (l / c).sqrt(); // 10.0

    let freqs: Vec<f64> = res
        .get("frequenz")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let i_betrag: Vec<f64> = res
        .get("stroeme")
        .get("R1")
        .get("betrag")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();

    // Maximum bei f_0 +/- 0.5 %
    let (idx_max, &i_max) = i_betrag
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .unwrap();
    let f_max = freqs[idx_max];
    rel_gleich("RLC.f0", f_max, f0, 0.005);
    rel_gleich("RLC.I_max", i_max, 1.0 / r, 1e-4);

    // 3-dB-Bandbreite (I = I_max / sqrt(2))
    let grenze = i_max / std::f64::consts::SQRT_2;
    let mut f_lo = None;
    for i in 1..=idx_max {
        if i_betrag[i - 1] <= grenze && i_betrag[i] >= grenze {
            let a = (grenze - i_betrag[i - 1]) / (i_betrag[i] - i_betrag[i - 1]);
            f_lo = Some(freqs[i - 1] + a * (freqs[i] - freqs[i - 1]));
            break;
        }
    }
    let mut f_hi = None;
    for i in (idx_max + 1)..freqs.len() {
        if i_betrag[i - 1] >= grenze && i_betrag[i] <= grenze {
            let a = (grenze - i_betrag[i - 1]) / (i_betrag[i] - i_betrag[i - 1]);
            f_hi = Some(freqs[i - 1] + a * (freqs[i] - freqs[i - 1]));
            break;
        }
    }
    let bw = f_hi.unwrap() - f_lo.unwrap();
    let q_ist = f_max / bw;
    rel_gleich("RLC.Q", q_ist, q_soll, 0.01);
}

#[test]
fn m4_ac_linearisierung_im_arbeitspunkt_bjt() {
    // Emitterschaltung (NPN mit IS, BF, VAF=∞): Kleinsignalverstärkung bei niedriger Frequenz
    // entspricht -g_m * R_C (bei vernachlässigbarem r_o, idealem Eingang ohne Quellenwiderstand).
    // Hier: V_BB = 0.68 V direkt an Basis, R_C = 1 kOhm an 12 V (I_C ≈ 2.6 mA, U_CE ≈ 9.4 V aktiv)
    // -> u_aus / u_ein = -g_m * R_C!
    let eing = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "VCC", "modell": "spannungsquelle", "werte": {"U": {"wert": 12, "quelle": "annahme"}}},
                {"id": "VBB", "modell": "spannungsquelle", "pins": {"-": "VCC.-"},
                 "werte": {"U": {"wert": 0.68, "quelle": "annahme"}},
                 "signal": {"art": "ac", "betrag": 1, "phase_grad": 0}},
                {"id": "RC", "modell": "widerstand", "pins": {"1": "VCC.+"},
                 "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "Q1", "modell": "npn", "pins": {"B": "VBB.+", "C": "RC.2", "E": "VCC.-"},
                 "werte": {
                    "IS": {"wert": 1e-14, "quelle": "annahme"},
                    "BF": {"wert": 100, "quelle": "annahme"},
                    "CJE": {"wert": 10e-12, "quelle": "annahme"},
                    "VJE": {"wert": 0.75, "quelle": "annahme"}
                 }}
            ]
        },
        "analyse": {"art": "ac", "quelle": "VBB", "f_start": 10, "f_stop": 1000, "punkte_je_dekade": 5}
    }"#;
    // Zuerst OP berechnen, um g_m direkt aus I_C / U_T zu bestimmen
    let mut eing_op = json::lesen(eing).unwrap();
    eing_op.set("analyse", obj!("art" => "op"));
    let op = aufruf("simulieren", &eing_op.schreiben(), 0);
    assert_eq!(op.get("zustand").text(), "geloest");
    let q1_op = op
        .get("bauteile")
        .liste()
        .iter()
        .find(|b| b.get("id").text() == "Q1")
        .unwrap();
    let gm = q1_op.get("kleinsignal").get("g_m").zahl().unwrap();
    let soll_gain = gm * 1000.0;

    let ac = aufruf("simulieren", eing, 0);
    assert_eq!(ac.get("zustand").text(), "geloest");
    let netz_c = netz_von_pin(&ac, "Q1", "C");
    let b0 = ac.get("netze").get(&netz_c).get("betrag").liste()[0].zahl().unwrap();
    let p0 = ac.get("netze").get(&netz_c).get("phase_grad").liste()[0].zahl().unwrap();
    rel_gleich("BJT-AC Gain", b0, soll_gain, 1e-6);
    // Invertierende Emitterschaltung -> Phase +/- 180 Grad
    assert!((p0.abs() - 180.0).abs() < 0.1, "Phase war {p0}°");
}

// =========================================================================
// M5: OPV und Komparator
// =========================================================================

#[test]
fn m5_opv_invertierend_op_ac_klemmung_und_slew_rate() {
    let text = std::fs::read_to_string("tests/sim/opv-invertierend.json").unwrap();
    let a_ol: f64 = 1e5;
    let gbw: f64 = 1e6;

    // 1. Arbeitspunkt: Verstärkung -10 / (1 + 11 / A_OL) +/- 1e-9 relativ (RECHENWERK.md 8)
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let netz_aus = res
        .get("bauteile")
        .liste()
        .iter()
        .find(|b| b.get("id").text() == "U1")
        .unwrap()
        .get("pins")
        .get("aus")
        .text()
        .to_string();
    let u_aus = res
        .get("netze")
        .liste()
        .iter()
        .find(|n| n.get("id").text() == netz_aus)
        .unwrap()
        .get("spannung")
        .zahl()
        .unwrap();
    let soll_op = -10.0 / (1.0 + 11.0 / a_ol);
    rel_gleich("OPV.op.u_aus", u_aus, soll_op, 1e-9);

    // 2. AC-Bandbreite: f_-3dB = GBW / 11 (mit R1 = 1k, R2 = 10k, idealem R_aus = 0)
    let mut ac_eing = json::lesen(&text).unwrap();
    ac_eing.set(
        "analyse",
        obj!(
            "art" => "ac",
            "quelle" => "B1",
            "f_start" => 100.0,
            "f_stop" => 2e6,
            "punkte_je_dekade" => 40
        ),
    );
    let ac = aufruf("simulieren", &ac_eing.schreiben(), 0);
    assert_eq!(ac.get("zustand").text(), "geloest");
    let netz_aus_ac = netz_von_pin(&ac, "U1", "aus");
    let freqs: Vec<f64> = ac
        .get("frequenz")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let mag: Vec<f64> = ac
        .get("netze")
        .get(&netz_aus_ac)
        .get("betrag")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let f_3db_soll = gbw / 11.0;
    let mag_3db = interp_log_f(&freqs, &mag, f_3db_soll);
    rel_gleich(
        "OPV.ac.|H(f_-3dB)|",
        mag_3db,
        soll_op.abs() / std::f64::consts::SQRT_2,
        1e-2,
    );

    // 3. Ausgangshub-Klemmung an V+ - U_aus_max und V- + U_aus_min
    let mut klemm = json::lesen(&text).unwrap();
    let mut aufb = klemm.get("aufbau").clone();
    let mut bts = aufb.get("bauteile").liste().to_vec();
    for bt in &mut bts {
        if bt.get("id").text() == "B1" {
            // 2 V * (-10) = -20 V -> muss an V- + U_aus_min = -15 + 1.5 = -13.5 V klemmen!
            bt.set("werte", obj!("U" => obj!("wert" => 2.0, "quelle" => "annahme")));
        }
        if bt.get("id").text() == "U1" {
            let mut w = bt.get("werte").clone();
            w.set("U_aus_min", obj!("wert" => 1.5, "quelle" => "annahme"));
            w.set("U_aus_max", obj!("wert" => 1.5, "quelle" => "annahme"));
            bt.set("werte", w);
        }
    }
    aufb.set("bauteile", bts);
    klemm.set("aufbau", aufb);
    let res_k = aufruf("simulieren", &klemm.schreiben(), 0);
    assert_eq!(res_k.get("zustand").text(), "geloest");
    let u_klemm = res_k
        .get("netze")
        .liste()
        .iter()
        .find(|n| n.get("id").text() == netz_aus)
        .unwrap()
        .get("spannung")
        .zahl()
        .unwrap();
    assert!(
        u_klemm >= -13.6 && u_klemm <= -13.4,
        "Klemmung bei -13.5 V erwartet, war {u_klemm} V"
    );

    // 4. Slew-Rate-Begrenzung im Zeitbereich (SR = 0.5 V/us auf Sprung 0 -> -1 V => Ausgang 0 -> +10 V in ~20 us)
    let mut sr_eing = json::lesen(&text).unwrap();
    let mut aufb_sr = sr_eing.get("aufbau").clone();
    let mut bts_sr = aufb_sr.get("bauteile").liste().to_vec();
    for bt in &mut bts_sr {
        if bt.get("id").text() == "B1" {
            bt.set("werte", obj!("U" => obj!("wert" => 0.0, "quelle" => "annahme")));
            bt.set(
                "signal",
                obj!("art" => "puls", "u1" => 0.0, "u2" => -1.0, "td" => 1e-6, "tr" => 1e-8, "tf" => 1e-8, "pw" => 1e-3, "per" => 2e-3),
            );
        }
        if bt.get("id").text() == "U1" {
            let mut w = bt.get("werte").clone();
            w.set("SR", obj!("wert" => 0.5e6, "quelle" => "annahme"));
            bt.set("werte", w);
        }
    }
    aufb_sr.set("bauteile", bts_sr);
    sr_eing.set("aufbau", aufb_sr);
    sr_eing.set(
        "analyse",
        obj!("art" => "tran", "t_stop" => 40e-6, "t_schritt" => 0.5e-6),
    );
    let res_sr = aufruf("simulieren", &sr_eing.schreiben(), 0);
    assert_eq!(res_sr.get("zustand").text(), "geloest");
    let netz_sr = netz_von_pin(&res_sr, "U1", "aus");
    let z_sr = res_sr.get("zeit").liste();
    let u_sr = res_sr.get("netze").get(&netz_sr).liste();
    // Zwischen t = 5 us und t = 15 us (mitten in der Rampe): Steigung du/dt ≈ SR = 0.5 V/us (5 V in 10 us)
    let u5 = wert_bei_zeit(z_sr, u_sr, 5e-6);
    let u15 = wert_bei_zeit(z_sr, u_sr, 15e-6);
    let sr_gemessen = (u15 - u5) / 10e-6;
    rel_gleich("OPV.tran.SR", sr_gemessen, 0.5e6, 0.05);
    // Bei t = 40 us eingeschwungen bei ~ +10 V
    let u40 = wert_bei_zeit(z_sr, u_sr, 40e-6);
    rel_gleich("OPV.tran.Endwert", u40, 10.0, 0.01);
}

#[test]
fn m5_komparator_offener_kollektor() {
    let text = std::fs::read_to_string("tests/sim/komparator-lm393.json").unwrap();

    // 1. u_+ = 1.0 V < u_- = 2.5 V -> Ausgang zieht auf Low (~0.2 V bei ~4.8 mA)
    let res_lo = aufruf("simulieren", &text, 0);
    assert_eq!(res_lo.get("zustand").text(), "geloest");
    let netz_aus = res_lo
        .get("bauteile")
        .liste()
        .iter()
        .find(|b| b.get("id").text() == "U1")
        .unwrap()
        .get("pins")
        .get("aus")
        .text()
        .to_string();
    let u_lo = res_lo
        .get("netze")
        .liste()
        .iter()
        .find(|n| n.get("id").text() == netz_aus)
        .unwrap()
        .get("spannung")
        .zahl()
        .unwrap();
    assert!(
        u_lo > 0.0 && u_lo < 0.35,
        "Komparator Low nahe U_CE_sat=0.2 V erwartet, war {u_lo} V"
    );

    // 2. u_+ = 4.0 V > u_- = 2.5 V -> offener Kollektor sperrt -> Pull-up zieht auf 5.0 V
    let mut hi = json::lesen(&text).unwrap();
    let mut aufb = hi.get("aufbau").clone();
    let mut bts = aufb.get("bauteile").liste().to_vec();
    for bt in &mut bts {
        if bt.get("id").text() == "VIN" {
            bt.set("werte", obj!("U" => obj!("wert" => 4.0, "quelle" => "annahme")));
        }
    }
    aufb.set("bauteile", bts);
    hi.set("aufbau", aufb);
    let res_hi = aufruf("simulieren", &hi.schreiben(), 0);
    assert_eq!(res_hi.get("zustand").text(), "geloest");
    let u_hi = res_hi
        .get("netze")
        .liste()
        .iter()
        .find(|n| n.get("id").text() == netz_aus)
        .unwrap()
        .get("spannung")
        .zahl()
        .unwrap();
    assert!((u_hi - 5.0).abs() < 1e-4, "Komparator High = 5 V erwartet, war {u_hi} V");

    // 3. Ohne Pull-up (Pull-down 1 kOhm nach Masse) bei u_+ > u_-: darf KEINEN Strom liefern (u_aus ≈ 0 V)
    let mut ohne_pu = hi.clone();
    let mut aufb_np = ohne_pu.get("aufbau").clone();
    let mut bts_np = aufb_np.get("bauteile").liste().to_vec();
    for bt in &mut bts_np {
        if bt.get("id").text() == "RP" {
            bt.set("pins", obj!("1" => "VCC.-"));
        }
    }
    aufb_np.set("bauteile", bts_np);
    ohne_pu.set("aufbau", aufb_np);
    let res_np = aufruf("simulieren", &ohne_pu.schreiben(), 0);
    assert_eq!(res_np.get("zustand").text(), "geloest");
    let netz_np = res_np
        .get("bauteile")
        .liste()
        .iter()
        .find(|b| b.get("id").text() == "U1")
        .unwrap()
        .get("pins")
        .get("aus")
        .text()
        .to_string();
    let u_np = res_np
        .get("netze")
        .liste()
        .iter()
        .find(|n| n.get("id").text() == netz_np)
        .unwrap()
        .get("spannung")
        .zahl()
        .unwrap();
    assert!(u_np.abs() < 1e-6, "Offener Kollektor darf keinen Strom treiben: u_aus = {u_np} V");

    // 4. Strombegrenzung I_aus_max = 20 mA bei kleinem Pull-up (100 Ohm an 5 V -> 5 - 0.02*100 = 3 V)
    let mut lim = json::lesen(&text).unwrap();
    let mut aufb_l = lim.get("aufbau").clone();
    let mut bts_l = aufb_l.get("bauteile").liste().to_vec();
    for bt in &mut bts_l {
        if bt.get("id").text() == "RP" {
            bt.set("werte", obj!("R" => obj!("wert" => 100.0, "quelle" => "annahme")));
        }
    }
    aufb_l.set("bauteile", bts_l);
    lim.set("aufbau", aufb_l);
    let res_l = aufruf("simulieren", &lim.schreiben(), 0);
    assert_eq!(res_l.get("zustand").text(), "geloest");
    let u_lim = res_l
        .get("netze")
        .liste()
        .iter()
        .find(|n| n.get("id").text() == netz_aus)
        .unwrap()
        .get("spannung")
        .zahl()
        .unwrap();
    let i_sink = (5.0 - u_lim) / 100.0;
    assert!(
        i_sink <= 0.0205 && i_sink >= 0.018,
        "I_aus_max ≈ 20 mA erwartet, war {} mA (u_aus = {u_lim} V)",
        i_sink * 1e3
    );
}

// =========================================================================
// M7a: Ersatzschaltungen Infrastruktur (RECHENWERK.md 12.1, 12.2, 12.4, 12.5)
// =========================================================================

#[test]
fn m7a_ersatz_teiler_innerer_knoten_kirchhoff_und_analysen() {
    let text = std::fs::read_to_string("tests/sim/ersatz-teiler-intern.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("kern").text(), "0.3.0");
    assert_eq!(res.get("zustand").text(), "geloest");
    assert!(
        res.get("nicht_simuliert").liste().is_empty(),
        "Keine nicht simulierten Teile erwartet: {}",
        res.get("nicht_simuliert").schreiben()
    );

    // U1 steht genau einmal in bauteile; interne Elemente U1/R1..R3 stehen NICHT auf oberster Ebene
    let bauteile = res.get("bauteile").liste();
    assert_eq!(
        bauteile.iter().filter(|b| b.get("id").text() == "U1").count(),
        1
    );
    assert!(
        !bauteile.iter().any(|b| b.get("id").text().contains('/')),
        "Interne Elemente dürfen nicht auf oberster Ebene in bauteile erscheinen"
    );

    // Innerer Knoten #m darf nicht als sichtbares Netz erscheinen (nur 3 äußere Netze: N0=GND, N1=9V, N2=U1.3)
    assert_eq!(
        res.get("netze").liste().len(),
        3,
        "Sichtbare Netze: {}",
        res.get("netze").schreiben()
    );

    let u1 = finde(res.get("bauteile"), "id", "U1");
    assert_eq!(u1.get("modellstufe").text(), "ersatzschaltung");
    assert!(u1.get("grund_modellstufe").text().contains("Prüffall M7a"));

    // Geschlossene Rechnung
    let r1 = 1000.0_f64;
    let r2 = 2000.0_f64;
    let r3 = 2000.0_f64;
    let rl = 2000.0_f64;
    let u0 = 9.0_f64;
    let r_par = (r2 * (r3 + rl)) / (r2 + r3 + rl);
    let r_ges = r1 + r_par;
    let i1_soll = u0 / r_ges;
    let u_m = u0 - r1 * i1_soll;
    let i2_soll = -(u_m / r2);
    let i3_soll = -(u_m / (r3 + rl));
    let u3_soll = (-i3_soll) * rl;
    let p_soll = u0 * i1_soll + 0.0 * i2_soll + u3_soll * i3_soll;

    let i1 = finde(u1.get("groessen"), "name", "I_1").get("wert").zahl().unwrap();
    let i2 = finde(u1.get("groessen"), "name", "I_2").get("wert").zahl().unwrap();
    let i3 = finde(u1.get("groessen"), "name", "I_3").get("wert").zahl().unwrap();
    let p = finde(u1.get("groessen"), "name", "P").get("wert").zahl().unwrap();

    // Mit Vorgabe gmin = 1e-12 S an allen Knoten liegt der systematische gmin-Anteil bei gmin*R ≈ 1,2e-9 relativ.
    rel_gleich("U1.I_1", i1, i1_soll, 1e-8);
    rel_gleich("U1.I_2", i2, i2_soll, 1e-8);
    rel_gleich("U1.I_3", i3, i3_soll, 1e-8);
    rel_gleich("U1.P", p, p_soll, 1e-8);

    // Kirchhoff am IC: Σ I_pin = 0 bis auf gmin * V(#m) ≈ 5,14 pA
    let kcl = i1 + i2 + i3;
    assert!(kcl.abs() < 1e-10, "Kirchhoff am IC verletzt: Σ I_pin = {kcl}");

    // Gegenprobe mit gmin = 0: ideale geschlossene Rechnung auf 1e-12 genau, Σ I_pin < 1e-15
    let mut ohne_gmin = json::lesen(&text).unwrap();
    ohne_gmin.set("optionen", obj!("gmin" => 0.0));
    let res0 = aufruf("simulieren", &ohne_gmin.schreiben(), 0);
    let u1_0 = finde(res0.get("bauteile"), "id", "U1");
    let i1_0 = finde(u1_0.get("groessen"), "name", "I_1").get("wert").zahl().unwrap();
    let i2_0 = finde(u1_0.get("groessen"), "name", "I_2").get("wert").zahl().unwrap();
    let i3_0 = finde(u1_0.get("groessen"), "name", "I_3").get("wert").zahl().unwrap();
    let p_0 = finde(u1_0.get("groessen"), "name", "P").get("wert").zahl().unwrap();
    rel_gleich("U1.P (gmin=0)", p_0, p_soll, 1e-12);
    assert!((i1_0 + i2_0 + i3_0).abs() < 1e-15, "Kirchhoff (gmin=0): {}", i1_0 + i2_0 + i3_0);

    // Spannung an RL prüfen (mit gmin = 1e-12 S: Abweichung ~1,7e-9 relativ)
    let rl_bt = finde(res.get("bauteile"), "id", "RL");
    let u_rl = finde(rl_bt.get("groessen"), "name", "U").get("wert").zahl().unwrap();
    rel_gleich("RL.U", u_rl, u3_soll, 1e-8);

    // Elemente in U1.elemente prüfen
    let elemente = u1.get("elemente").liste();
    assert_eq!(elemente.len(), 3);
    let er1 = finde(u1.get("elemente"), "id", "U1/R1");
    assert_eq!(er1.get("modell").text(), "widerstand");
    assert_eq!(er1.get("modellstufe").text(), "linear");
    let i_er1 = finde(er1.get("groessen"), "name", "I").get("wert").zahl().unwrap();
    rel_gleich("U1/R1.I", i_er1, i1_soll, 1e-8);

    // DC-Durchlauf: Pinströme U1.1 und Elementreihen U1/R1.I
    let mut dc_in = json::lesen(&text).unwrap();
    dc_in.set(
        "analyse",
        obj!("art" => "dc", "quelle" => "B1", "von" => 0.0, "bis" => 9.0, "schritt" => 4.5),
    );
    let dc = aufruf("simulieren", &dc_in.schreiben(), 0);
    assert_eq!(dc.get("zustand").text(), "geloest");
    let dc_i1 = dc.get("stroeme").get("U1.1").liste();
    assert_eq!(dc_i1.len(), 3);
    rel_gleich("DC U1.1 @ 9V", dc_i1[2].zahl().unwrap(), i1_soll, 1e-8);
    let dc_el_i = dc.get("elemente").get("U1/R1.I").liste();
    rel_gleich("DC U1/R1.I @ 9V", dc_el_i[2].zahl().unwrap(), i1_soll, 1e-8);

    // Zeitbereich (tran): Pinströme U1.1..U1.3, Leistung U1, Elementreihen U1/R1.I, extreme auch für Pins
    let mut tr_in = json::lesen(&text).unwrap();
    let mut aufb_tr = tr_in.get("aufbau").clone();
    let mut bts_tr = aufb_tr.get("bauteile").liste().to_vec();
    bts_tr[0].set(
        "signal",
        obj!("art" => "puls", "u1" => 0.0, "u2" => 9.0, "td" => 1e-4, "tr" => 1e-5, "tf" => 1e-5, "pw" => 5e-4, "per" => 1e-3),
    );
    aufb_tr.set("bauteile", bts_tr);
    tr_in.set("aufbau", aufb_tr);
    tr_in.set("analyse", obj!("art" => "tran", "t_stop" => 4e-4, "t_schritt" => 5e-5));
    let tr = aufruf("simulieren", &tr_in.schreiben(), 0);
    assert_eq!(tr.get("zustand").text(), "geloest");
    let tr_i1 = tr.get("stroeme").get("U1.1").liste();
    let tr_i2 = tr.get("stroeme").get("U1.2").liste();
    let tr_i3 = tr.get("stroeme").get("U1.3").liste();
    let tr_p = tr.get("leistung").get("U1").liste();
    rel_gleich("TRAN U1.1 Ende", tr_i1.last().unwrap().zahl().unwrap(), i1_soll, 1e-6);
    rel_gleich("TRAN U1.P Ende", tr_p.last().unwrap().zahl().unwrap(), p_soll, 1e-6);
    for k in 0..tr_i1.len() {
        let sum = tr_i1[k].zahl().unwrap() + tr_i2[k].zahl().unwrap() + tr_i3[k].zahl().unwrap();
        assert!(sum.abs() < 1e-9, "TRAN Kirchhoff bei Schritt {k}: {sum}");
    }
    let ext_i1 = tr.get("extreme").get("stroeme").get("U1.1").get("max").zahl().unwrap();
    rel_gleich("TRAN extreme U1.1 max", ext_i1, i1_soll, 1e-6);
    let tr_el_u = tr.get("elemente").get("U1/R1.U").liste();
    rel_gleich("TRAN U1/R1.U Ende", tr_el_u.last().unwrap().zahl().unwrap(), u0 - u_m, 1e-6);

    // AC-Analyse: Pinströme U1.1 und Elementreihen U1/R1.I
    let mut ac_in = json::lesen(&text).unwrap();
    ac_in.set(
        "analyse",
        obj!("art" => "ac", "quelle" => "B1", "f_start" => 100.0, "f_stop" => 1000.0, "punkte_je_dekade" => 5),
    );
    let ac = aufruf("simulieren", &ac_in.schreiben(), 0);
    assert_eq!(ac.get("zustand").text(), "geloest");
    let ac_i1 = ac.get("stroeme").get("U1.1").get("betrag").liste()[0].zahl().unwrap();
    rel_gleich("AC U1.1 Betrag", ac_i1, 1.0 / r_ges, 1e-8);
    let ac_el_i = ac.get("elemente").get("U1/R1.I").get("betrag").liste()[0].zahl().unwrap();
    rel_gleich("AC U1/R1.I Betrag", ac_el_i, 1.0 / r_ges, 1e-8);
}

#[test]
fn m7a_werte_ic_teilen_fehlend_und_nicht_simuliert() {
    // 1) werte: "ic" mit teilen: ["I_ruhe"] auf zwei parallelen Elementen
    let teilen_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "U1", "typ": "pruef-dual-strom", "modell": "ic",
                 "pins": {"1": "B1.+", "2": "B1.-"},
                 "werte": {"I_ruhe": {"wert": 0.002, "quelle": "annahme"}},
                 "ersatz": {
                     "fundstelle": "Prüffall teilen",
                     "elemente": [
                         {"id": "A", "modell": "stromquelle", "pins": {"+": "@2", "-": "@1"}, "werte": "ic", "teilen": ["I_ruhe"]},
                         {"id": "B", "modell": "widerstand", "pins": {"1": "@1", "2": "@2"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}}
                     ]
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    // Besser: zwei OPVs teilen I_ruhe = 0.0006 -> jeder bekommt 0.0003 A (mit A_OL, GBW aus ic)
    let _ = teilen_in;
    let teilen_opv = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 10, "quelle": "annahme"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "B1.+"}, "werte": {"R": {"wert": 10000, "quelle": "annahme"}}},
                {"id": "R2", "modell": "widerstand", "pins": {"1": "R1.2", "2": "B1.-"}, "werte": {"R": {"wert": 10000, "quelle": "annahme"}}},
                {"id": "U1", "typ": "pruef-dual-opv", "modell": "verbinder",
                 "pins": {"1": "U1.2", "3": "R1.2", "4": "B1.-", "5": "R1.2", "6": "U1.7", "8": "B1.+"},
                 "werte": {
                     "A_OL": {"wert": 100000, "quelle": "annahme"},
                     "GBW": {"wert": 1000000, "quelle": "annahme"},
                     "I_ruhe": {"wert": 0.0006, "quelle": "annahme"}
                 },
                 "ersatz": {
                     "fundstelle": "Prüffall Dual-OPV teilen",
                     "elemente": [
                         {"id": "A", "modell": "opv", "pins": {"+": "@3", "-": "@2", "aus": "@1", "V+": "@8", "V-": "@4"}, "werte": "ic", "teilen": ["I_ruhe"]},
                         {"id": "B", "modell": "opv", "pins": {"+": "@5", "-": "@6", "aus": "@7", "V+": "@8", "V-": "@4"}, "werte": "ic", "teilen": ["I_ruhe"]}
                     ]
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res_t = aufruf("simulieren", teilen_opv, 0);
    assert_eq!(res_t.get("zustand").text(), "geloest");
    let u1_t = finde(res_t.get("bauteile"), "id", "U1");
    assert_eq!(u1_t.get("modellstufe").text(), "ersatzschaltung");
    let ea = finde(u1_t.get("elemente"), "id", "U1/A");
    let eb = finde(u1_t.get("elemente"), "id", "U1/B");
    let ir_a = finde(ea.get("groessen"), "name", "I_ruhe").get("wert").zahl().unwrap();
    let ir_b = finde(eb.get("groessen"), "name", "I_ruhe").get("wert").zahl().unwrap();
    rel_gleich("U1/A.I_ruhe", ir_a, 0.0003, 1e-12);
    rel_gleich("U1/B.I_ruhe", ir_b, 0.0003, 1e-12);

    // 2) Fehlender Pflichtwert in ersatz -> IC modellstufe: "nicht_gerechnet", steht in nicht_simuliert
    let fehl_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "U1", "typ": "pruef-unvollstaendig", "modell": "ic",
                 "pins": {"1": "B1.+", "2": "B1.-"},
                 "werte": {},
                 "ersatz": {
                     "fundstelle": "Prüffall fehlender Pflichtwert",
                     "elemente": [
                         {"id": "R1", "modell": "widerstand", "pins": {"1": "@1", "2": "@2"}, "werte": "ic"}
                     ]
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res_f = aufruf("simulieren", fehl_in, 0);
    let u1_f = finde(res_f.get("bauteile"), "id", "U1");
    assert_eq!(u1_f.get("modellstufe").text(), "nicht_gerechnet");
    assert!(
        res_f.get("nicht_simuliert").liste().iter().any(|n| n.get("bauteil").text() == "U1"),
        "Unvollständige Ersatzschaltung muss in nicht_simuliert stehen: {}",
        res_f.get("nicht_simuliert").schreiben()
    );

    // 3) Nicht simulierte Teile: Modul mit intern (ESP32), Platzhalter ohne intern, IC ohne ersatz
    let ns_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "M1", "typ": "esp32-s3-devkitc-1", "modell": "verbinder",
                 "pins": {"G1": "B1.-", "G2": "R1.2"},
                 "intern": [["G1", "G2"]]},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "B1.+"},
                 "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "P1", "typ": "wl431-platzhalter", "modell": "verbinder", "pins": {"L": "B1.-"}},
                {"id": "U2", "typ": "unbekanntes-ic", "modell": "ic",
                 "versorgung": {"plus": "8", "minus": "4"},
                 "pins": {"8": "B1.+", "4": "B1.-"},
                 "werte": {"I_ruhe": {"wert": 0.001, "quelle": "annahme"}}}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res_ns = aufruf("simulieren", ns_in, 0);
    assert_eq!(res_ns.get("zustand").text(), "geloest");
    let ns = res_ns.get("nicht_simuliert").liste();
    assert_eq!(ns.len(), 3, "Erwartet 3 nicht simulierte Teile: {}", res_ns.get("nicht_simuliert").schreiben());
    for (id, typ) in [("M1", "esp32-s3-devkitc-1"), ("P1", "wl431-platzhalter"), ("U2", "unbekanntes-ic")] {
        let e = finde(res_ns.get("nicht_simuliert"), "bauteil", id);
        assert_eq!(e.get("typ").text(), typ);
        assert!(!e.get("grund").text().is_empty());
        assert!(
            res_ns.get("pruefungen").liste().iter().any(|p| p.get("stufe").text() == "warnung" && p.get("bauteil").text() == id),
            "Warnung für {id} fehlt in pruefungen: {}",
            res_ns.get("pruefungen").schreiben()
        );
    }
    // Innere Verbindung G1-G2 des ESP32 bleibt wirksam: durch R1 fließen 5 mA!
    let r1_i = finde(finde(res_ns.get("bauteile"), "id", "R1").get("groessen"), "name", "I")
        .get("wert")
        .zahl()
        .unwrap();
    rel_gleich("R1.I über ESP32 intern", r1_i, 0.005, 1e-9);
    // Batterie liefert 5 mA (R1) + 1 mA (U2 I_ruhe) = 6 mA
    let b1_i = finde(finde(res_ns.get("bauteile"), "id", "B1").get("groessen"), "name", "I")
        .get("wert")
        .zahl()
        .unwrap();
    rel_gleich("B1.I mit U2 Ruhestrom", b1_i, 0.006, 1e-9);
}

// =========================================================================
// M7b: Versorgungsstrom von OPV und Komparator (RECHENWERK.md 12.6)
// =========================================================================

#[test]
fn m7b_opv_versorgungsstrom_quelle_senke_und_komparator() {
    // 1) Einzelversorgung 9 V, OPV treibt 1-kΩ-Last bei 4,5 V gegen Masse
    let text = std::fs::read_to_string("tests/sim/opv-versorgungsstrom.json").unwrap();
    let res = aufruf("simulieren", &text, 0);
    assert_eq!(res.get("zustand").text(), "geloest");

    // optionen nennt opv_strom_eps und opv_strom_zusatz_max = eps/2
    let eps = res.get("optionen").get("opv_strom_eps").zahl().expect("optionen.opv_strom_eps fehlt");
    let zusatz = res.get("optionen").get("opv_strom_zusatz_max").zahl().expect("optionen.opv_strom_zusatz_max fehlt");
    assert!(eps > 0.0 && eps <= 1e-6);
    rel_gleich("opv_strom_zusatz_max", zusatz, 0.5 * eps, 1e-12);

    let a_ol = 1e5_f64;
    let u_aus_soll = 4.5 / (1.0 + 1.0 / a_ol);
    let i_last_soll = u_aus_soll / 1000.0;
    let i_teiler = 9.0 / 20_000.0;
    let i_ruhe = 0.0003;
    let i_b1_soll = i_teiler + i_ruhe + i_last_soll;

    let b1_i = finde(finde(res.get("bauteile"), "id", "B1").get("groessen"), "name", "I")
        .get("wert")
        .zahl()
        .unwrap();
    rel_gleich("Einzelversorgung B1.I = I_teiler + I_ruhe + I_last", b1_i, i_b1_soll, 1e-6);

    let u1 = finde(res.get("bauteile"), "id", "U1");
    let i_1 = finde(u1.get("groessen"), "name", "I_1").get("wert").zahl().unwrap();
    let i_2 = finde(u1.get("groessen"), "name", "I_2").get("wert").zahl().unwrap();
    let i_3 = finde(u1.get("groessen"), "name", "I_3").get("wert").zahl().unwrap();
    let i_4 = finde(u1.get("groessen"), "name", "I_4").get("wert").zahl().unwrap();
    let i_8 = finde(u1.get("groessen"), "name", "I_8").get("wert").zahl().unwrap();
    let p_u1 = finde(u1.get("groessen"), "name", "P").get("wert").zahl().unwrap();

    rel_gleich("U1.I_1 (aus)", i_1, -i_last_soll, 1e-6);
    rel_gleich("U1.I_8 (V+)", i_8, i_ruhe + i_last_soll, 1e-6);
    rel_gleich("U1.I_4 (V-)", i_4, -i_ruhe, 1e-6);
    // Kirchhoff am IC: Σ I_pin = 0
    let kcl = i_1 + i_2 + i_3 + i_4 + i_8;
    assert!(kcl.abs() < 1e-10, "Kirchhoff am OPV-IC verletzt: {kcl}");

    // Leistungsbilanz: P_B1 = P_R1 + P_R2 + P_RL + P_U1
    let p_b1 = finde(finde(res.get("bauteile"), "id", "B1").get("groessen"), "name", "P").get("wert").zahl().unwrap();
    let p_r1 = finde(finde(res.get("bauteile"), "id", "R1").get("groessen"), "name", "P").get("wert").zahl().unwrap();
    let p_r2 = finde(finde(res.get("bauteile"), "id", "R2").get("groessen"), "name", "P").get("wert").zahl().unwrap();
    let p_rl = finde(finde(res.get("bauteile"), "id", "RL").get("groessen"), "name", "P").get("wert").zahl().unwrap();
    rel_gleich("Leistungsbilanz Einzelversorgung", p_r1 + p_r2 + p_rl + p_u1, p_b1, 1e-6);

    // 2) Doppelversorgung ±12 V mit Senke: invertierender OPV, Eingang +2 V, R1=1k, R2=2k -> U_aus ≈ -4 V,
    // Last RL=1k von U_aus nach Masse -> OPV zieht (sinkt) 4 mA aus Masse + 2 mA aus R2 = 6 mA in `aus` hinein!
    // Positiver Zweig VP liefert nur I_ruhe = 1 mA; negativer Zweig VM nimmt I_ruhe + 6 mA = 7 mA auf!
    let senke_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "VP", "modell": "spannungsquelle", "werte": {"U": {"wert": 12, "quelle": "annahme"}}},
                {"id": "VM", "modell": "spannungsquelle", "pins": {"+": "VP.-"}, "werte": {"U": {"wert": 12, "quelle": "annahme"}}},
                {"id": "VIN", "modell": "spannungsquelle", "pins": {"-": "VP.-"}, "werte": {"U": {"wert": 2, "quelle": "annahme"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "VIN.+"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "R2", "modell": "widerstand", "pins": {"1": "R1.2"}, "werte": {"R": {"wert": 2000, "quelle": "annahme"}}},
                {"id": "RL", "modell": "widerstand", "pins": {"1": "R2.2", "2": "VP.-"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "U1", "modell": "opv",
                 "pins": {"+": "VP.-", "-": "R1.2", "aus": "R2.2", "V+": "VP.+", "V-": "VM.-"},
                 "werte": {
                     "A_OL": {"wert": 100000, "quelle": "annahme"},
                     "GBW": {"wert": 1000000, "quelle": "annahme"},
                     "I_ruhe": {"wert": 0.001, "quelle": "annahme"}
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res_s = aufruf("simulieren", senke_in, 0);
    assert_eq!(res_s.get("zustand").text(), "geloest");
    let u_aus_s = -4.0 / (1.0 + 3.0 / 1e5);
    let i_r2 = (2.0 - u_aus_s) / 3000.0; // Strom aus R2 in aus hinein (≈ 2 mA)
    let i_rl = -u_aus_s / 1000.0;        // Strom aus Masse über RL in aus hinein (≈ 4 mA)
    let i_sink_soll = i_r2 + i_rl;       // ≈ 6 mA in aus hinein -> über V- abgeführt!
    let i_vp = finde(finde(res_s.get("bauteile"), "id", "VP").get("groessen"), "name", "I").get("wert").zahl().unwrap();
    let i_vm = finde(finde(res_s.get("bauteile"), "id", "VM").get("groessen"), "name", "I").get("wert").zahl().unwrap();
    rel_gleich("Doppelversorgung Senke VP.I = I_ruhe", i_vp, 0.001, 1e-5);
    rel_gleich("Doppelversorgung Senke VM.I = I_ruhe + I_sink", i_vm, 0.001 + i_sink_soll, 1e-5);

    // 3) Komparator an Doppelversorgung ±5 V: Pull-up nach +5 V, Ausgang zieht gegen V- (-5 V), nicht gegen 0 V!
    let komp_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "VP", "modell": "spannungsquelle", "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "VM", "modell": "spannungsquelle", "pins": {"+": "VP.-"}, "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "VIN", "modell": "spannungsquelle", "pins": {"-": "VP.-"}, "werte": {"U": {"wert": -1, "quelle": "annahme"}}},
                {"id": "RP", "modell": "widerstand", "pins": {"1": "VP.+"}, "werte": {"R": {"wert": 2500, "quelle": "annahme"}}},
                {"id": "U1", "modell": "komparator",
                 "pins": {"+": "VIN.+", "-": "VP.-", "aus": "RP.2", "V+": "VP.+", "V-": "VM.-"},
                 "werte": {
                     "A_OL": {"wert": 200000, "quelle": "annahme"},
                     "U_CE_sat": {"wert": 0.13, "quelle": "annahme"},
                     "I_aus_max": {"wert": 0.02, "quelle": "annahme"},
                     "I_ruhe": {"wert": 0.0005, "quelle": "annahme"}
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res_k = aufruf("simulieren", komp_in, 0);
    assert_eq!(res_k.get("zustand").text(), "geloest");
    let u_aus_k = finde(finde(res_k.get("bauteile"), "id", "U1").get("groessen"), "name", "U_aus").get("wert").zahl().unwrap();
    assert!(u_aus_k < -4.7 && u_aus_k > -5.0, "Komparator-Ausgang muss gegen V- = -5 V ziehen, war {u_aus_k} V");
    let i_rp_k = (5.0 - u_aus_k) / 2500.0;
    let i_vp_k = finde(finde(res_k.get("bauteile"), "id", "VP").get("groessen"), "name", "I").get("wert").zahl().unwrap();
    let i_vm_k = finde(finde(res_k.get("bauteile"), "id", "VM").get("groessen"), "name", "I").get("wert").zahl().unwrap();
    rel_gleich("Komparator VP.I = I_ruhe + I_RP", i_vp_k, 0.0005 + i_rp_k, 1e-6);
    rel_gleich("Komparator VM.I = I_ruhe + I_RP", i_vm_k, 0.0005 + i_rp_k, 1e-6);

    // 4) OPV ohne angeschlossene Versorgung: bisheriges Verhalten gegen Bezug + Hinweis im Ergebnis
    let ohne_v = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 1, "quelle": "annahme"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "B1.+"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "R2", "modell": "widerstand", "pins": {"1": "R1.2"}, "werte": {"R": {"wert": 10000, "quelle": "annahme"}}},
                {"id": "U1", "modell": "opv",
                 "pins": {"+": "B1.-", "-": "R1.2", "aus": "R2.2"},
                 "werte": {"A_OL": {"wert": 100000, "quelle": "annahme"}, "GBW": {"wert": 1000000, "quelle": "annahme"}}}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res_ov = aufruf("simulieren", ohne_v, 0);
    assert_eq!(res_ov.get("zustand").text(), "geloest");
    let u_ov = finde(finde(res_ov.get("bauteile"), "id", "U1").get("groessen"), "name", "U_aus").get("wert").zahl().unwrap();
    rel_gleich("OPV ohne Versorgung u_aus", u_ov, -10.0 / (1.0 + 11.0 / 1e5), 1e-8);
    assert!(
        res_ov.get("pruefungen").liste().iter().any(|p| p.get("stufe").text() == "hinweis" && p.get("bauteil").text() == "U1"),
        "Hinweis für OPV ohne Versorgung fehlt: {}",
        res_ov.get("pruefungen").schreiben()
    );
}

// =========================================================================
// M7c: Optokoppler-Modell und alle 9 analogen ICs aus bauteile/katalog.json
// =========================================================================

fn katalog_ic_json(typ_id: &str) -> Json {
    let text = std::fs::read_to_string("../bauteile/katalog.json")
        .expect("bauteile/katalog.json muss lesbar sein");
    let kat = json::lesen(&text).expect("bauteile/katalog.json muss gültiges JSON sein");
    for bt in kat.get("bauteile").liste() {
        if bt.get("typ").text() == typ_id {
            return bt.clone();
        }
    }
    panic!("Katalogtyp „{typ_id}“ nicht in bauteile/katalog.json gefunden");
}

fn ic_aus_katalog(id: &str, typ_id: &str, pins: Json) -> Json {
    let kt = katalog_ic_json(typ_id);
    let mut teil = obj!(
        "id" => id,
        "typ" => typ_id,
        "modell" => kt.get("modell").text(),
        "pins" => pins,
        "werte" => kt.get("werte").clone()
    );
    if !matches!(kt.get("versorgung"), Json::Null) {
        teil.set("versorgung", kt.get("versorgung").clone());
    }
    if !matches!(kt.get("ersatz"), Json::Null) {
        teil.set("ersatz", kt.get("ersatz").clone());
    }
    teil
}

fn summe_pin_stroeme(ic: &Json) -> f64 {
    ic.get("groessen")
        .liste()
        .iter()
        .filter(|g| g.get("name").text().starts_with("I_"))
        .map(|g| g.get("wert").zahl().unwrap())
        .sum()
}

fn groesse_wert(bt: &Json, name: &str) -> f64 {
    finde(bt.get("groessen"), "name", name)
        .get("wert")
        .zahl()
        .unwrap()
}

fn loese_led_strom(u_q: f64, r_vor: f64, is: f64, n: f64, rs: f64) -> f64 {
    let ut = 1.380_649e-23 * 300.15 / 1.602_176_634e-19;
    let r_ges = r_vor + rs;
    let mut i = ((u_q - 1.1) / r_ges).max(1e-6);
    for _ in 0..80 {
        let f = n * ut * (i / is + 1.0).ln() + i * r_ges - u_q;
        let df = n * ut / (i + is) + r_ges;
        let di = -f / df;
        i = (i + di).max(1e-15);
        if di.abs() <= 1e-14 * i.max(1.0) {
            break;
        }
    }
    i
}

#[test]
fn m7c_optokoppler_modell_aktiv_saettigung_und_trennung() {
    // 1) Aktivbetrieb mit zwei galvanisch getrennten Kreisen (B1=5 V, B2=9 V)
    let is = 8.36689e-14_f64;
    let n = 1.75828_f64;
    let rs = 3.39409_f64;
    let ctr = 1.1_f64;
    let u_ce_sat = 0.1_f64;
    let u_k = u_ce_sat / 0.2_f64.atanh();

    let aktiv_in = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "B1", "modell": "spannungsquelle", "werte": {"U": {"wert": 5, "quelle": "annahme"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "B1.+"}, "werte": {"R": {"wert": 770, "quelle": "annahme"}}},
                {"id": "B2", "modell": "spannungsquelle", "werte": {"U": {"wert": 9, "quelle": "annahme"}}},
                {"id": "R2", "modell": "widerstand", "pins": {"1": "B2.+"}, "werte": {"R": {"wert": 1000, "quelle": "annahme"}}},
                {"id": "OK1", "modell": "optokoppler",
                 "pins": {"A": "R1.2", "K": "B1.-", "C": "R2.2", "E": "B2.-"},
                 "werte": {
                     "IS": {"wert": 8.36689e-14, "quelle": "datenblatt"},
                     "N": {"wert": 1.75828, "quelle": "datenblatt"},
                     "RS": {"wert": 3.39409, "quelle": "datenblatt"},
                     "CJO": {"wert": 3e-11, "quelle": "datenblatt"},
                     "CTR": {"wert": 1.1, "quelle": "datenblatt"},
                     "U_CE_sat": {"wert": 0.1, "quelle": "datenblatt"}
                 }}
            ]
        },
        "analyse": {"art": "op"}
    }"#;
    let res = aufruf("simulieren", aktiv_in, 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    let ok = finde(res.get("bauteile"), "id", "OK1");
    assert_eq!(ok.get("modellstufe").text(), "spice");

    let if_soll = loese_led_strom(5.0, 770.0, is, n, rs);
    let uak_soll = 5.0 - 770.0 * if_soll;
    let ic_soll = ctr * if_soll * ((9.0 - 1000.0 * ctr * if_soll) / u_k).tanh();
    let uce_soll = 9.0 - 1000.0 * ic_soll;

    rel_gleich("OK1 I_F aktiv", groesse_wert(ok, "I_F"), if_soll, 1e-6);
    rel_gleich("OK1 U_AK aktiv", groesse_wert(ok, "U_AK"), uak_soll, 1e-6);
    rel_gleich("OK1 I_C aktiv", groesse_wert(ok, "I_C"), ic_soll, 1e-5);
    rel_gleich("OK1 U_CE aktiv", groesse_wert(ok, "U_CE"), uce_soll, 1e-5);
    assert_eq!(ok.get("zustand").text(), "aktiv");

    // 2) Sättigung mit R2 = 10 kΩ (I_C begrenzt auf ~0,89 mA << CTR * I_F)
    let sat_in = aktiv_in.replace("\"wert\": 1000", "\"wert\": 10000");
    let res_s = aufruf("simulieren", &sat_in, 0);
    assert_eq!(res_s.get("zustand").text(), "geloest");
    let ok_s = finde(res_s.get("bauteile"), "id", "OK1");
    let uce_s = groesse_wert(ok_s, "U_CE");
    let ic_s = groesse_wert(ok_s, "I_C");
    // Geschlossene Gegenprobe: I_C = CTR * I_F * tanh(U_CE / U_k) und U_CE = 9 - 10k * I_C
    rel_gleich("OK1 Sättigung KVL", uce_s + 10_000.0 * ic_s, 9.0, 1e-8);
    rel_gleich("OK1 Sättigung Kennlinie", ic_s, ctr * if_soll * (uce_s / u_k).tanh(), 1e-6);
    assert!(uce_s > 0.02 && uce_s < 0.20, "U_CE in Sättigung unerwartet: {uce_s} V");
    assert_eq!(ok_s.get("zustand").text(), "saettigung");

    // 3) Sperrend bei B1 = 0 V: kein Fotostrom, U_CE ≈ 9 V
    let aus_in = aktiv_in.replace("\"wert\": 5", "\"wert\": 0");
    let res_a = aufruf("simulieren", &aus_in, 0);
    assert_eq!(res_a.get("zustand").text(), "geloest");
    let ok_a = finde(res_a.get("bauteile"), "id", "OK1");
    assert!(groesse_wert(ok_a, "I_C").abs() < 1e-9, "Sperrstrom zu groß");
    rel_gleich("OK1 sperrend U_CE", groesse_wert(ok_a, "U_CE"), 9.0, 1e-8);
    assert_eq!(ok_a.get("zustand").text(), "sperrend");

    // 4) AC-Kleinsignalverstärkung im Aktivbetrieb: |dU_CE / dU_B1| = R2 * CTR / (R1 + RS + N*U_T / I_F)
    let mut ac_j = json::lesen(aktiv_in).unwrap();
    ac_j.set(
        "analyse",
        obj!("art" => "ac", "quelle" => "B1", "f_start" => 100.0, "f_stop" => 1000.0, "punkte_je_dekade" => 5),
    );
    let res_ac = aufruf("simulieren", &ac_j.schreiben(), 0);
    assert_eq!(res_ac.get("zustand").text(), "geloest");
    let ut = 1.380_649e-23 * 300.15 / 1.602_176_634e-19;
    let r_d_diff = n * ut / if_soll;
    let gain_soll = 1000.0 * ctr / (770.0 + rs + r_d_diff);
    let r2_ac = res_ac.get("stroeme").get("R2").get("betrag").liste()[0].zahl().unwrap() * 1000.0;
    rel_gleich("OK1 AC Kleinsignalverstärkung", r2_ac, gain_soll, 1e-3);
}

#[test]
fn m7c_analoge_ics_aus_katalog() {
    // 1) LM358: Spannungsfolger an 9 V, 10k/10k Teiler, 1k Last
    {
        let u1 = ic_aus_katalog(
            "U1",
            "lm358",
            obj!("1" => "RL.1", "2" => "RL.1", "3" => "R1.2", "4" => "B1.-", "8" => "B1.+"),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "R1", "modell" => "widerstand", "pins" => obj!("1" => "B1.+"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "R2", "modell" => "widerstand", "pins" => obj!("1" => "R1.2", "2" => "B1.-"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "RL", "modell" => "widerstand", "pins" => obj!("2" => "B1.-"), "werte" => obj!("R" => obj!("wert" => 1000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let u_soll = 4.5 / (1.0 + 1.0 / 1e5);
        rel_gleich("LM358 Folger U_RL", groesse_wert(finde(res.get("bauteile"), "id", "RL"), "U"), u_soll, 1e-6);
        rel_gleich("LM358 B1.I", groesse_wert(finde(res.get("bauteile"), "id", "B1"), "I"), 9.0 / 20_000.0 + 0.0006 + u_soll / 1000.0, 1e-5);
        assert!(summe_pin_stroeme(ic).abs() < 1e-9, "LM358 Kirchhoff verletzt");
    }

    // 2) LM324: Nichtinvertierender Verstärker V=2 an 12 V (Versorgung Pin 4 = V+, Pin 11 = V-)
    {
        let u1 = ic_aus_katalog(
            "U1",
            "lm324-dip14",
            obj!("1" => "R2.2", "2" => "R1.2", "3" => "VIN.+", "4" => "B1.+", "11" => "B1.-"),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 12.0, "quelle" => "annahme"))),
                    obj!("id" => "VIN", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => 2.0, "quelle" => "annahme"))),
                    obj!("id" => "R1", "modell" => "widerstand", "pins" => obj!("1" => "B1.-"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "R2", "modell" => "widerstand", "pins" => obj!("1" => "R1.2"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let u_soll = 4.0 / (1.0 + 2.0 / 1e5);
        let ea = finde(ic.get("elemente"), "id", "U1/A");
        rel_gleich("LM324 V=2 U_aus", groesse_wert(ea, "U_aus"), u_soll, 1e-5);
        rel_gleich("LM324 I_4 (V+)", groesse_wert(ic, "I_4"), 0.0007 + u_soll / 20_000.0, 1e-4);
        assert!(summe_pin_stroeme(ic).abs() < 1e-9, "LM324 Kirchhoff verletzt");
    }

    // 3) NE5532: Doppelversorgung ±9 V, Kanal A invertierend (-4 V), Kanal B klemmt an V- + 2 V = -7 V
    {
        let u1 = ic_aus_katalog(
            "U1",
            "ne5532-dip8",
            obj!(
                "1" => "R2.2", "2" => "R1.2", "3" => "VP.-",
                "4" => "VM.-", "8" => "VP.+",
                "5" => "VP.-", "6" => "R3.2", "7" => "R4.2"
            ),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "VP", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "VM", "modell" => "spannungsquelle", "pins" => obj!("+" => "VP.-"), "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "V1", "modell" => "spannungsquelle", "pins" => obj!("-" => "VP.-"), "werte" => obj!("U" => obj!("wert" => 2.0, "quelle" => "annahme"))),
                    obj!("id" => "V2", "modell" => "spannungsquelle", "pins" => obj!("-" => "VP.-"), "werte" => obj!("U" => obj!("wert" => 5.0, "quelle" => "annahme"))),
                    obj!("id" => "R1", "modell" => "widerstand", "pins" => obj!("1" => "V1.+"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "R2", "modell" => "widerstand", "pins" => obj!("1" => "R1.2"), "werte" => obj!("R" => obj!("wert" => 20000.0, "quelle" => "annahme"))),
                    obj!("id" => "R3", "modell" => "widerstand", "pins" => obj!("1" => "V2.+"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "R4", "modell" => "widerstand", "pins" => obj!("1" => "R3.2"), "werte" => obj!("R" => obj!("wert" => 20000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let ea = finde(ic.get("elemente"), "id", "U1/A");
        let eb = finde(ic.get("elemente"), "id", "U1/B");
        rel_gleich("NE5532 A invertierend -4 V", groesse_wert(ea, "U_aus"), -4.0, 1e-4);
        let ub = groesse_wert(eb, "U_aus");
        assert!(ub < -6.8 && ub > -7.2, "NE5532 B muss an -9 + 2 = -7 V klemmen, war {ub} V");
        assert!(summe_pin_stroeme(ic).abs() < 1e-9, "NE5532 Kirchhoff verletzt");
    }

    // 4) µA741CP: Doppelversorgung ±9 V (Pin 7 = V+, Pin 4 = V-, Pins 1/5/8 offen), invertierender Summierer
    {
        let u1 = ic_aus_katalog(
            "U1",
            "ua741cp-dip8",
            obj!("2" => "R1.2", "3" => "VP.-", "4" => "VM.-", "6" => "RF.2", "7" => "VP.+"),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "VP", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "VM", "modell" => "spannungsquelle", "pins" => obj!("+" => "VP.-"), "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "V1", "modell" => "spannungsquelle", "pins" => obj!("-" => "VP.-"), "werte" => obj!("U" => obj!("wert" => 2.0, "quelle" => "annahme"))),
                    obj!("id" => "V2", "modell" => "spannungsquelle", "pins" => obj!("-" => "VP.-"), "werte" => obj!("U" => obj!("wert" => 3.0, "quelle" => "annahme"))),
                    obj!("id" => "R1", "modell" => "widerstand", "pins" => obj!("1" => "V1.+"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "R2", "modell" => "widerstand", "pins" => obj!("1" => "V2.+", "2" => "R1.2"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    obj!("id" => "RF", "modell" => "widerstand", "pins" => obj!("1" => "R1.2"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let ea = finde(ic.get("elemente"), "id", "U1/A");
        rel_gleich("UA741 Summierer -(2+3) = -5 V", groesse_wert(ea, "U_aus"), -5.0, 2e-4);
        assert!(summe_pin_stroeme(ic).abs() < 1e-9, "UA741 Kirchhoff verletzt");
    }

    // 5) LM393: Doppel-Komparator mit offenem Kollektor, Kanal A low_aktiv, Kanal B hochohmig
    {
        let u1 = ic_aus_katalog(
            "U1",
            "lm393-dip8",
            obj!(
                "1" => "RA.2", "2" => "VREF.+", "3" => "VA.+",
                "4" => "B1.-", "8" => "B1.+",
                "5" => "VB.+", "6" => "VREF.+", "7" => "RB.2"
            ),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "VREF", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => 4.5, "quelle" => "annahme"))),
                    obj!("id" => "VA", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => 3.0, "quelle" => "annahme"))),
                    obj!("id" => "VB", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => 6.0, "quelle" => "annahme"))),
                    obj!("id" => "RA", "modell" => "widerstand", "pins" => obj!("1" => "B1.+"), "werte" => obj!("R" => obj!("wert" => 2200.0, "quelle" => "annahme"))),
                    obj!("id" => "RB", "modell" => "widerstand", "pins" => obj!("1" => "B1.+"), "werte" => obj!("R" => obj!("wert" => 2200.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let ea = finde(ic.get("elemente"), "id", "U1/A");
        let eb = finde(ic.get("elemente"), "id", "U1/B");
        assert_eq!(ea.get("zustand").text(), "low_aktiv");
        assert_eq!(eb.get("zustand").text(), "hochohmig");
        let ua = groesse_wert(ea, "U_aus");
        let ub = groesse_wert(eb, "U_aus");
        assert!(ua > 0.05 && ua < 0.25, "LM393 A Sättigung unerwartet: {ua} V");
        rel_gleich("LM393 B hochohmig 9 V", ub, 9.0, 1e-6);
        assert!(summe_pin_stroeme(ic).abs() < 1e-9, "LM393 Kirchhoff verletzt");
    }

    // 6) LM386: Ruhepunkt V_S/2 = 3 V, I_Q = 4 mA, Verstärkung 20 (1-8 offen), Verstärkung 200 (1-8 gebrückt), Bandbreite ~300 kHz
    {
        // 6a: Ruhepunkt und Verstärkung 20 (Pins 1-8 offen)
        let u_ruhe = ic_aus_katalog(
            "U1",
            "lm386-dip8",
            obj!("2" => "B1.-", "3" => "VIN.+", "4" => "B1.-", "5" => "RL.1", "6" => "B1.+"),
        );
        let baue_lm386 = |vin: f64, u_ic: Json, ac: bool| {
            let mut j = obj!(
                "aufbau" => obj!(
                    "ohmwerk" => 1,
                    "bauteile" => Json::Liste(vec![
                        obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 6.0, "quelle" => "annahme"))),
                        obj!("id" => "VIN", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => vin, "quelle" => "annahme"))),
                        obj!("id" => "RL", "modell" => "widerstand", "pins" => obj!("2" => "B1.-"), "werte" => obj!("R" => obj!("wert" => 1000000.0, "quelle" => "annahme"))),
                        u_ic,
                    ])
                ),
                "analyse" => obj!("art" => "op")
            );
            if ac {
                j.set(
                    "analyse",
                    obj!("art" => "ac", "quelle" => "VIN", "f_start" => 1000.0, "f_stop" => 1_000_000.0, "punkte_je_dekade" => 20),
                );
            }
            j
        };
        let r0 = aufruf("simulieren", &baue_lm386(0.0, u_ruhe.clone(), false).schreiben(), 0);
        assert_eq!(r0.get("zustand").text(), "geloest");
        let ic0 = finde(r0.get("bauteile"), "id", "U1");
        assert_eq!(ic0.get("modellstufe").text(), "ersatzschaltung");
        let u5_0 = groesse_wert(finde(r0.get("bauteile"), "id", "RL"), "U");
        rel_gleich("LM386 Ruhepunkt V_S/2 = 3 V", u5_0, 3.0, 1e-3);
        rel_gleich("LM386 Ruhestrom 4 mA bei 6 V", groesse_wert(ic0, "I_6"), 0.004, 1e-2);
        assert!(summe_pin_stroeme(ic0).abs() < 1e-9, "LM386 Kirchhoff (Ruhe) verletzt");

        let r20 = aufruf("simulieren", &baue_lm386(0.05, u_ruhe.clone(), false).schreiben(), 0);
        let u5_20 = groesse_wert(finde(r20.get("bauteile"), "id", "RL"), "U");
        rel_gleich("LM386 Verstärkung 20 (1-8 offen)", (u5_20 - u5_0) / 0.05, 20.0, 2e-2);
        assert!(summe_pin_stroeme(finde(r20.get("bauteile"), "id", "U1")).abs() < 1e-9, "LM386 Kirchhoff (20x) verletzt");

        // 6b: Verstärkung 200 (Pins 1 und 8 direkt gebrückt)
        let u_200 = ic_aus_katalog(
            "U1",
            "lm386-dip8",
            obj!("1" => "U1.8", "2" => "B1.-", "3" => "VIN.+", "4" => "B1.-", "5" => "RL.1", "6" => "B1.+"),
        );
        let r200 = aufruf("simulieren", &baue_lm386(0.005, u_200, false).schreiben(), 0);
        let u5_200 = groesse_wert(finde(r200.get("bauteile"), "id", "RL"), "U");
        rel_gleich("LM386 Verstärkung 200 (1-8 gebrückt)", (u5_200 - u5_0) / 0.005, 200.0, 2e-2);
        assert!(summe_pin_stroeme(finde(r200.get("bauteile"), "id", "U1")).abs() < 1e-9, "LM386 Kirchhoff (200x) verletzt");

        // 6c: AC Bandbreite ≈ 300 kHz bei Verstärkung 20
        let rac = aufruf("simulieren", &baue_lm386(0.0, u_ruhe, true).schreiben(), 0);
        assert_eq!(rac.get("zustand").text(), "geloest");
        let freqs = rac.get("frequenz").liste();
        let rl_betrag = rac.get("stroeme").get("RL").get("betrag").liste();
        let gain_1k = rl_betrag[0].zahl().unwrap() * 1_000_000.0;
        rel_gleich("LM386 AC Gain bei 1 kHz = 20", gain_1k, 20.0, 2e-2);
        // -3 dB Punkt suchen
        let mut f_3db = 0.0;
        for k in 1..freqs.len() {
            let g0 = rl_betrag[k - 1].zahl().unwrap() * 1_000_000.0;
            let g1 = rl_betrag[k].zahl().unwrap() * 1_000_000.0;
            let ziel = gain_1k / std::f64::consts::SQRT_2;
            if g0 >= ziel && g1 <= ziel {
                let f0 = freqs[k - 1].zahl().unwrap();
                let f1 = freqs[k].zahl().unwrap();
                let t = (g0 - ziel) / (g0 - g1);
                f_3db = f0 * (f1 / f0).powf(t);
                break;
            }
        }
        assert!(f_3db > 250_000.0 && f_3db < 350_000.0, "LM386 -3-dB-Bandbreite muss bei ~300 kHz liegen, war {f_3db} Hz");
    }

    // 7) ULN2003A: Eingangsstrom bei 3,85 V (offener Ausgang, Fig. 6-4) = 0,93 mA,
    //    Sättigung bei 100 mA ≈ 0,9 V, Klemmdiode nach COM
    {
        let u1 = ic_aus_katalog(
            "U1",
            "uln2003a-dip16",
            obj!("1" => "VIN.+", "2" => "B1.-", "3" => "VIN.+", "8" => "B1.-", "9" => "B2.+", "16" => "RL1.2", "15" => "RL2.2"),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 5.0, "quelle" => "annahme"))),
                    obj!("id" => "VIN", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => 3.85, "quelle" => "annahme"))),
                    obj!("id" => "B2", "modell" => "spannungsquelle", "pins" => obj!("-" => "B1.-"), "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "RL1", "modell" => "widerstand", "pins" => obj!("1" => "B2.+"), "werte" => obj!("R" => obj!("wert" => 81.0, "quelle" => "annahme"))),
                    obj!("id" => "RL2", "modell" => "widerstand", "pins" => obj!("1" => "B2.+"), "werte" => obj!("R" => obj!("wert" => 1000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        // Kanal 3 (Ausgang Pin 14 offen) entspricht Datenblatt-Messschaltung Fig. 6-4: I_I = 0,93 mA typ.
        let i_in3 = groesse_wert(ic, "I_3");
        rel_gleich("ULN2003A I_I(3,85 V, offen) ≈ 0,93 mA", i_in3, 0.00093, 0.02);
        let u_rl1 = groesse_wert(finde(res.get("bauteile"), "id", "RL1"), "U");
        let v_ce1 = 9.0 - u_rl1;
        assert!(v_ce1 > 0.75 && v_ce1 < 1.10, "ULN2003A V_CE(sat) bei ~100 mA unerwartet: {v_ce1} V");
        let i_rl2 = groesse_wert(finde(res.get("bauteile"), "id", "RL2"), "I");
        assert!(i_rl2.abs() < 1e-6, "ULN2003A Kanal 2 aus muss sperren, I = {i_rl2} A");
        assert!(summe_pin_stroeme(ic).abs() < 1e-9, "ULN2003A Kirchhoff verletzt");

        // Klemmdiode: Stromquelle drückt 100 mA in gesperrten Ausgang 16 -> Klemmung an COM (9 V)
        let u_clamp = ic_aus_katalog(
            "U1",
            "uln2003a-dip16",
            obj!("1" => "B2.-", "8" => "B2.-", "9" => "B2.+", "16" => "IIND.+"),
        );
        let inp_c = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "B2", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "IIND", "modell" => "stromquelle", "pins" => obj!("-" => "B2.-"), "werte" => obj!("I" => obj!("wert" => 0.1, "quelle" => "annahme"))),
                    u_clamp,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res_c = aufruf("simulieren", &inp_c.schreiben(), 0);
        assert_eq!(res_c.get("zustand").text(), "geloest");
        let ic_c = finde(res_c.get("bauteile"), "id", "U1");
        let i_com = groesse_wert(ic_c, "I_9");
        rel_gleich("ULN2003A Klemmdiode führt 100 mA nach COM ab", i_com, -0.1, 1e-4);
        assert!(summe_pin_stroeme(ic_c).abs() < 1e-9, "ULN2003A Klemmdiode Kirchhoff verletzt");
    }

    // 8) ULN2803A: 8 Kanäle (E = Pin 9, COM = Pin 10, Ch1 = 1->18, Ch8 = 8->11)
    {
        let u1 = ic_aus_katalog(
            "U1",
            "uln2803a-dip18",
            obj!("1" => "VIN.+", "8" => "B2.-", "9" => "B2.-", "10" => "B2.+", "18" => "RL1.2", "11" => "RL8.2"),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "VIN", "modell" => "spannungsquelle", "pins" => obj!("-" => "B2.-"), "werte" => obj!("U" => obj!("wert" => 3.85, "quelle" => "annahme"))),
                    obj!("id" => "B2", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "RL1", "modell" => "widerstand", "pins" => obj!("1" => "B2.+"), "werte" => obj!("R" => obj!("wert" => 81.0, "quelle" => "annahme"))),
                    obj!("id" => "RL8", "modell" => "widerstand", "pins" => obj!("1" => "B2.+"), "werte" => obj!("R" => obj!("wert" => 1000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let v_ce1 = 9.0 - groesse_wert(finde(res.get("bauteile"), "id", "RL1"), "U");
        assert!(v_ce1 > 0.78 && v_ce1 < 1.15, "ULN2803A Ch1 V_CE(sat) unerwartet: {v_ce1} V");
        let i_rl8 = groesse_wert(finde(res.get("bauteile"), "id", "RL8"), "I");
        assert!(i_rl8.abs() < 1e-6, "ULN2803A Ch8 aus muss sperren");
        let kcl = summe_pin_stroeme(ic);
        let i_skala = groesse_wert(ic, "I_9").abs().max(1e-3);
        assert!(
            kcl.abs() < 1e-5 * i_skala + 1e-9,
            "ULN2803A Kirchhoff verletzt: sum={kcl:e} bei Skala {i_skala:e}"
        );
    }

    // 9) PC817: Optokoppler aus Katalog mit zwei galvanisch getrennten Kreisen
    {
        let u1 = ic_aus_katalog(
            "U1",
            "pc817-dip4",
            obj!("1" => "R1.2", "2" => "B1.-", "3" => "B2.-", "4" => "R2.2"),
        );
        let inp = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => Json::Liste(vec![
                    obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 5.0, "quelle" => "annahme"))),
                    obj!("id" => "R1", "modell" => "widerstand", "pins" => obj!("1" => "B1.+"), "werte" => obj!("R" => obj!("wert" => 770.0, "quelle" => "annahme"))),
                    obj!("id" => "B2", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                    obj!("id" => "R2", "modell" => "widerstand", "pins" => obj!("1" => "B2.+"), "werte" => obj!("R" => obj!("wert" => 1000.0, "quelle" => "annahme"))),
                    u1,
                ])
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &inp.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let ic = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        let i1 = groesse_wert(ic, "I_1");
        let i2 = groesse_wert(ic, "I_2");
        let i3 = groesse_wert(ic, "I_3");
        let i4 = groesse_wert(ic, "I_4");
        // Galvanische Trennung: Primär- und Sekundärseite erfüllen Kirchhoff jeweils für sich!
        assert!((i1 + i2).abs() < 1e-10, "PC817 Primärseite Kirchhoff verletzt: {}", i1 + i2);
        assert!((i3 + i4).abs() < 1e-10, "PC817 Sekundärseite Kirchhoff verletzt: {}", i3 + i4);
        assert!(i1 > 0.0045 && i1 < 0.0055, "PC817 I_F unerwartet: {i1} A");
        rel_gleich("PC817 I_C / I_F = CTR (1,1)", i4 / i1, 1.1, 1e-3);
    }
}

#[test]
fn m7c_alle_neun_sim_prueffaelle_dateien() {
    let dateien = [
        "ic-lm358-folger.json",
        "ic-lm324-verstaerker.json",
        "ic-ne5532-invertierend.json",
        "ic-ua741-summierer.json",
        "ic-lm393-schwelle.json",
        "ic-lm386-verstaerkung.json",
        "ic-uln2003a-darlington.json",
        "ic-uln2803a-darlington.json",
        "ic-pc817-optokoppler.json",
    ];
    for name in dateien {
        let pfad = format!("tests/sim/{name}");
        let text = std::fs::read_to_string(&pfad)
            .unwrap_or_else(|e| panic!("Prüffall {pfad} nicht lesbar: {e}"));
        let res = aufruf("simulieren", &text, 0);
        assert_eq!(res.get("zustand").text(), "geloest", "{name} nicht gelöst");
        assert!(
            res.get("nicht_simuliert").liste().is_empty(),
            "{name} meldet unerwartet nicht_simuliert: {}",
            res.get("nicht_simuliert").schreiben()
        );
        let u1 = finde(res.get("bauteile"), "id", "U1");
        assert_eq!(u1.get("modellstufe").text(), "ersatzschaltung", "{name}: modellstufe");
        let kcl = summe_pin_stroeme(u1);
        let max_i = u1
            .get("groessen")
            .liste()
            .iter()
            .filter(|g| g.get("name").text().starts_with("I_"))
            .map(|g| g.get("wert").zahl().unwrap().abs())
            .fold(1e-3_f64, f64::max);
        assert!(
            kcl.abs() < 1e-5 * max_i + 1e-9,
            "{name}: Kirchhoff an U1 verletzt (Σ I_pin = {kcl:e} bei Skala {max_i:e})"
        );
    }
}







// =========================================================================
// M7-L1: Logikgatter (CMOS ungepuffert CD4011UB, TTL SN7410, alle Funktionen)
// =========================================================================

fn setze_quelle(eing: &mut Json, id: &str, u: f64) {
    let mut aufb = eing.get("aufbau").clone();
    let mut bts = aufb.get("bauteile").liste().to_vec();
    for bt in &mut bts {
        if bt.get("id").text() == id {
            bt.set("werte", obj!("U" => obj!("wert" => u, "quelle" => "annahme")));
        }
    }
    aufb.set("bauteile", bts);
    eing.set("aufbau", aufb);
}

fn netz_spannung_op(res: &Json, bauteil: &str, pin: &str) -> f64 {
    let n_id = netz_von_pin(res, bauteil, pin);
    finde(res.get("netze"), "id", &n_id)
        .get("spannung")
        .zahl()
        .unwrap()
}

fn pruefe_kirchhoff_pins(res: &Json, bauteil: &str, tol_a: f64) {
    let bt = finde(res.get("bauteile"), "id", bauteil);
    let mut summe = 0.0;
    let mut max_i = 0.0_f64;
    let mut anzahl = 0usize;
    for g in bt.get("groessen").liste() {
        let name = g.get("name").text();
        if name.starts_with("I_") && name != "I_ruhe" {
            let v = g.get("wert").zahl().unwrap();
            summe += v;
            max_i = max_i.max(v.abs());
            anzahl += 1;
        }
    }
    assert!(anzahl >= 3, "{bauteil}: zu wenige Pinströme in groessen");
    let schranke = tol_a + 1e-6 * max_i;
    assert!(
        summe.abs() <= schranke,
        "{bauteil}: Kirchhoff Σ I_pin = {summe} A > {schranke} A"
    );
}

fn zeit_kreuzung(zeiten: &[f64], werte: &[f64], schwelle: f64, steigend: bool, ab_t: f64) -> f64 {
    for i in 1..zeiten.len() {
        if zeiten[i] < ab_t {
            continue;
        }
        let ok = if steigend {
            werte[i - 1] <= schwelle && werte[i] >= schwelle
        } else {
            werte[i - 1] >= schwelle && werte[i] <= schwelle
        };
        if ok && (werte[i] - werte[i - 1]).abs() > 1e-15 {
            let a = (schwelle - werte[i - 1]) / (werte[i] - werte[i - 1]);
            return zeiten[i - 1] + a * (zeiten[i] - zeiten[i - 1]);
        }
    }
    panic!("Schwelle {schwelle} (steigend={steigend}) ab t={ab_t} nicht gekreuzt");
}

#[test]
fn l1_cmos_cd4011ub_wahrheitstafel_vdd_last_und_zeit() {
    let basis = json::lesen(&std::fs::read_to_string("tests/sim/logik-cmos-cd4011ub.json").unwrap()).unwrap();

    // 1. Wahrheitstafel bei VDD = 5 V und VDD = 9 V (Kennlinie hängt von VDD ab!)
    for vdd in [5.0_f64, 9.0] {
        for (a, b, soll_h) in [
            (0.0, 0.0, true),
            (0.0, vdd, true),
            (vdd, 0.0, true),
            (vdd, vdd, false),
        ] {
            let mut eing = basis.clone();
            setze_quelle(&mut eing, "VDD", vdd);
            setze_quelle(&mut eing, "VA", a);
            setze_quelle(&mut eing, "VB", b);
            let res = aufruf("simulieren", &eing.schreiben(), 0);
            assert_eq!(res.get("zustand").text(), "geloest");
            let uy = netz_spannung_op(&res, "G1", "Y");
            if soll_h {
                assert!(
                    (uy - vdd).abs() < 0.05,
                    "CD4011UB VDD={vdd} ({a},{b}): HIGH erwartet ≈ {vdd} V, war {uy} V"
                );
            } else {
                assert!(
                    uy.abs() < 0.05,
                    "CD4011UB VDD={vdd} ({a},{b}): LOW erwartet ≈ 0 V, war {uy} V"
                );
            }
            pruefe_kirchhoff_pins(&res, "G1", 1e-11);
        }
    }

    // 2. DC-Sweep bei VDD = 5 V und VDD = 9 V: Schaltmitte verschiebt sich mit 0,5·VDD
    for vdd in [5.0_f64, 9.0] {
        let mut sw = basis.clone();
        setze_quelle(&mut sw, "VDD", vdd);
        setze_quelle(&mut sw, "VB", vdd); // B fest auf HIGH -> Inverter an A1
        sw.set(
            "analyse",
            obj!("art" => "dc", "quelle" => "VA", "von" => 0.0, "bis" => vdd, "schritt" => vdd / 40.0),
        );
        let res = aufruf("simulieren", &sw.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let netz_y = netz_von_pin(&res, "G1", "Y");
        let u_ein: Vec<f64> = res.get("werte").liste().iter().map(|v| v.zahl().unwrap()).collect();
        let u_aus: Vec<f64> = res.get("netze").get(&netz_y).liste().iter().map(|v| v.zahl().unwrap()).collect();
        // Bei U_IL = 0,2*VDD muss Ausgang >= 0,9*VDD (Datenblatt V_IL-Testbedingung 4,5 V / 9 V)
        let idx_il = u_ein.iter().position(|&v| (v - 0.2 * vdd).abs() < 1e-6).unwrap();
        let idx_m = u_ein.iter().position(|&v| (v - 0.5 * vdd).abs() < 1e-6).unwrap();
        let idx_ih = u_ein.iter().position(|&v| (v - 0.8 * vdd).abs() < 1e-6).unwrap();
        assert!(u_aus[idx_il] >= 0.9 * vdd, "VDD={vdd} bei U_IL: {}", u_aus[idx_il]);
        rel_gleich(&format!("CD4011UB.U_M(VDD={vdd})"), u_aus[idx_m], 0.5 * vdd, 1e-3);
        assert!(u_aus[idx_ih] <= 0.1 * vdd, "VDD={vdd} bei U_IH: {}", u_aus[idx_ih]);
    }

    // 3. Ausgangsspannung unter Last bei VDD = 5 V (R_OH = R_OL = 400 Ohm aus U_OH=4,6V/1mA, U_OL=0,4V/1mA)
    let r_on = 400.0_f64;
    let r_l = 4600.0_f64;
    // 3a) HIGH unter Last gegen GND: U_Y = 5 * 4600 / (4600 + 400) = 4,6 V exakt
    {
        let mut eing = basis.clone();
        setze_quelle(&mut eing, "VA", 0.0);
        setze_quelle(&mut eing, "VB", 5.0);
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.push(obj!(
            "id" => "RL", "modell" => "widerstand",
            "pins" => obj!("1" => "G1.Y", "2" => "VDD.-"),
            "werte" => obj!("R" => obj!("wert" => r_l, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let uy = netz_spannung_op(&res, "G1", "Y");
        let u_soll = 5.0 * r_l / (r_l + r_on);
        rel_gleich("CD4011UB.U_OH_last", uy, u_soll, 1e-3);
        // Batteriestrom = Laststrom + Ruhestrom
        let i_vdd = finde(finde(res.get("bauteile"), "id", "VDD").get("groessen"), "name", "I")
            .get("wert")
            .zahl()
            .unwrap();
        let i_soll = 5.0 / (r_l + r_on) + 2.5e-9;
        rel_gleich("CD4011UB.I_VDD_last", i_vdd, i_soll, 1e-3);
        pruefe_kirchhoff_pins(&res, "G1", 1e-11);
    }
    // 3b) LOW unter Last gegen VDD: U_Y = 5 * 400 / (4600 + 400) = 0,4 V exakt
    {
        let mut eing = basis.clone();
        setze_quelle(&mut eing, "VA", 5.0);
        setze_quelle(&mut eing, "VB", 5.0);
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.push(obj!(
            "id" => "RL", "modell" => "widerstand",
            "pins" => obj!("1" => "VDD.+", "2" => "G1.Y"),
            "werte" => obj!("R" => obj!("wert" => r_l, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let uy = netz_spannung_op(&res, "G1", "Y");
        let u_soll = 5.0 * r_on / (r_l + r_on);
        rel_gleich("CD4011UB.U_OL_last", uy, u_soll, 1e-3);
        pruefe_kirchhoff_pins(&res, "G1", 1e-11);
    }

    // 4. CMOS-Eingang an 10 kOhm Pull-down: fast kein Eingangsstrom (pA-Bereich -> U_ein < 1 uV)
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.retain(|b| b.get("id").text() != "VA");
        for bt in &mut bts {
            if bt.get("id").text() == "G1" {
                let mut p = bt.get("pins").clone();
                p.set("A1", "RPD.1");
                bt.set("pins", p);
            }
        }
        bts.push(obj!(
            "id" => "RPD", "modell" => "widerstand",
            "pins" => obj!("2" => "VDD.-"),
            "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let u_a1 = netz_spannung_op(&res, "G1", "A1");
        assert!(u_a1.abs() < 1e-6, "CMOS Pull-down muss ≈ 0 V sein, war {u_a1} V");
        let uy = netz_spannung_op(&res, "G1", "Y");
        assert!((uy - 5.0).abs() < 0.05, "NAND(0,1) muss HIGH sein, war {uy} V");
    }

    // 5. Zeitbereich: Verzögerung t_pHL = t_pLH = 60 ns und Flanken t_f = t_r = 100 ns (10%..90%)
    {
        let mut tr = basis.clone();
        let mut aufb = tr.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "VA" {
                bt.set("werte", obj!("U" => obj!("wert" => 0.0, "quelle" => "annahme")));
                bt.set(
                    "signal",
                    obj!("art" => "puls", "u1" => 0.0, "u2" => 5.0, "td" => 200e-9, "tr" => 1e-9, "tf" => 1e-9, "pw" => 600e-9, "per" => 2e-6),
                );
            }
        }
        aufb.set("bauteile", bts);
        tr.set("aufbau", aufb);
        tr.set("analyse", obj!("art" => "tran", "t_stop" => 1.3e-6, "t_schritt" => 2e-9));
        let res = aufruf("simulieren", &tr.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let z: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
        let netz_y = netz_von_pin(&res, "G1", "Y");
        let uy: Vec<f64> = res.get("netze").get(&netz_y).liste().iter().map(|v| v.zahl().unwrap()).collect();

        // Fallende Ausgangsflanke nach VA 0 -> 5 V bei t = 200.5 ns (50% Eingang)
        let t_50_hl = zeit_kreuzung(&z, &uy, 2.5, false, 200e-9);
        let t_90_hl = zeit_kreuzung(&z, &uy, 4.5, false, 200e-9);
        let t_10_hl = zeit_kreuzung(&z, &uy, 0.5, false, 200e-9);
        rel_gleich("CD4011UB.t_pHL", t_50_hl - 200.5e-9, 60e-9, 0.08);
        rel_gleich("CD4011UB.t_f", t_10_hl - t_90_hl, 100e-9, 0.08);

        // Steigende Ausgangsflanke nach VA 5 -> 0 V bei t = 801.5 ns (50% Eingang)
        let t_50_lh = zeit_kreuzung(&z, &uy, 2.5, true, 800e-9);
        let t_10_lh = zeit_kreuzung(&z, &uy, 0.5, true, 800e-9);
        let t_90_lh = zeit_kreuzung(&z, &uy, 4.5, true, 800e-9);
        rel_gleich("CD4011UB.t_pLH", t_50_lh - 801.5e-9, 60e-9, 0.08);
        rel_gleich("CD4011UB.t_r", t_90_lh - t_10_lh, 100e-9, 0.08);
    }
}

#[test]
fn l1_ttl_sn7410_wahrheitstafel_eingangsstrom_last_und_zeit() {
    let basis = json::lesen(&std::fs::read_to_string("tests/sim/logik-ttl-sn7410.json").unwrap()).unwrap();

    // 1. Vollständige 3-Eingangs-NAND-Wahrheitstafel (alle 8 Kombinationen)
    for mask in 0u8..8 {
        let a = if mask & 1 != 0 { 5.0 } else { 0.0 };
        let b = if mask & 2 != 0 { 5.0 } else { 0.0 };
        let c = if mask & 4 != 0 { 5.0 } else { 0.0 };
        let soll_low = mask == 7;
        let mut eing = basis.clone();
        setze_quelle(&mut eing, "VA", a);
        setze_quelle(&mut eing, "VB", b);
        setze_quelle(&mut eing, "VC", c);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let uy = netz_spannung_op(&res, "G1", "Y");
        if soll_low {
            assert!(uy < 0.05, "SN7410 (1,1,1): Leerlauf-LOW erwartet ≈ 0 V, war {uy} V");
        } else {
            // Leerlauf-HIGH: U_OH_leer = 5 - (5 - 3,4 - 130 * 0,0004) = 3,452 V
            rel_gleich(&format!("SN7410.U_OH_leer(mask={mask})"), uy, 3.452, 5e-3);
        }
        pruefe_kirchhoff_pins(&res, "G1", 1e-10);
    }

    // 2. TTL-Eingangsstrom am Pull-down (R_pd = 200 Ohm -> U_ein = 200 * 1,6 mA = 0,32 V, I_ein = -1,6 mA!)
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.retain(|b| b.get("id").text() != "VA");
        for bt in &mut bts {
            if bt.get("id").text() == "G1" {
                let mut p = bt.get("pins").clone();
                p.set("A1", "RPD.1");
                bt.set("pins", p);
            }
        }
        bts.push(obj!(
            "id" => "RPD", "modell" => "widerstand",
            "pins" => obj!("2" => "VCC.-"),
            "werte" => obj!("R" => obj!("wert" => 200.0, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let u_a1 = netz_spannung_op(&res, "G1", "A1");
        let i_a1 = finde(finde(res.get("bauteile"), "id", "G1").get("groessen"), "name", "I_A1")
            .get("wert")
            .zahl()
            .unwrap();
        rel_gleich("SN7410.PullDown200.U_A1", u_a1, 200.0 * 0.0016, 1e-3);
        rel_gleich("SN7410.PullDown200.I_A1", i_a1, -0.0016, 1e-3);
        let uy = netz_spannung_op(&res, "G1", "Y");
        rel_gleich("SN7410.PullDown200.U_Y", uy, 3.452, 5e-3);
        pruefe_kirchhoff_pins(&res, "G1", 1e-10);
    }

    // 3. TTL-Eingang am 10-kOhm-Pull-down: zieht NICHT auf sicheres LOW (< 0,8 V), sondern bleibt nahe Schwelle!
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.retain(|b| b.get("id").text() != "VA");
        for bt in &mut bts {
            if bt.get("id").text() == "G1" {
                let mut p = bt.get("pins").clone();
                p.set("A1", "RPD.1");
                bt.set("pins", p);
            }
        }
        bts.push(obj!(
            "id" => "RPD", "modell" => "widerstand",
            "pins" => obj!("2" => "VCC.-"),
            "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let u_a1 = netz_spannung_op(&res, "G1", "A1");
        assert!(
            u_a1 > 1.0 && u_a1 < 2.0,
            "TTL an 10 kOhm Pull-down muss nahe Schwelle 1,4 V hängen, war {u_a1} V"
        );
    }

    // 4. Ausgangsspannung unter Last:
    // 4a) LOW bei I_OL = 16 mA (R_L = (5 - 0,2) / 0,016 = 300 Ohm an VCC) -> U_OL = 0,2 V exakt!
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.push(obj!(
            "id" => "RL", "modell" => "widerstand",
            "pins" => obj!("1" => "VCC.+", "2" => "G1.Y"),
            "werte" => obj!("R" => obj!("wert" => 300.0, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let uy = netz_spannung_op(&res, "G1", "Y");
        rel_gleich("SN7410.U_OL_16mA", uy, 0.2, 2e-3);
        pruefe_kirchhoff_pins(&res, "G1", 1e-10);
    }
    // 4b) HIGH bei I_OH = -0,4 mA (R_L = 3,4 / 0,0004 = 8500 Ohm an GND) -> U_OH = 3,4 V exakt!
    {
        let mut eing = basis.clone();
        setze_quelle(&mut eing, "VA", 0.0);
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.push(obj!(
            "id" => "RL", "modell" => "widerstand",
            "pins" => obj!("1" => "G1.Y", "2" => "VCC.-"),
            "werte" => obj!("R" => obj!("wert" => 8500.0, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let uy = netz_spannung_op(&res, "G1", "Y");
        rel_gleich("SN7410.U_OH_0.4mA", uy, 3.4, 2e-3);
        pruefe_kirchhoff_pins(&res, "G1", 1e-10);
    }

    // 5. Zeitbereich: asymmetrische Laufzeit t_pHL = 7 ns, t_pLH = 11 ns
    {
        let mut tr = basis.clone();
        let mut aufb = tr.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "VA" {
                bt.set("werte", obj!("U" => obj!("wert" => 0.0, "quelle" => "annahme")));
                bt.set(
                    "signal",
                    obj!("art" => "puls", "u1" => 0.0, "u2" => 5.0, "td" => 50e-9, "tr" => 0.5e-9, "tf" => 0.5e-9, "pw" => 100e-9, "per" => 400e-9),
                );
            }
        }
        aufb.set("bauteile", bts);
        tr.set("aufbau", aufb);
        tr.set("analyse", obj!("art" => "tran", "t_stop" => 250e-9, "t_schritt" => 0.5e-9));
        let res = aufruf("simulieren", &tr.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let z: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
        let netz_y = netz_von_pin(&res, "G1", "Y");
        let uy: Vec<f64> = res.get("netze").get(&netz_y).liste().iter().map(|v| v.zahl().unwrap()).collect();

        // Eingang kreuzt Schwelle 1,4 V bei t_in_rise = 50 ns + 0,5 ns * (1,4/5) = 50,14 ns
        let u_mid = 0.5 * 3.452;
        let t_hl = zeit_kreuzung(&z, &uy, u_mid, false, 50e-9);
        rel_gleich("SN7410.t_pHL", t_hl - 50.14e-9, 7e-9, 0.12);

        // Fallende Flanke Eingang kreuzt 1,4 V bei 150,5 + 0,5 * (3,6/5) = 150,86 ns
        let t_lh = zeit_kreuzung(&z, &uy, u_mid, true, 150e-9);
        rel_gleich("SN7410.t_pLH", t_lh - 150.86e-9, 11e-9, 0.12);
    }
}

#[test]
fn l1_alle_logikfunktionen_wahrheitstafeln() {
    for (funktion, tabelle) in [
        ("nand", vec![(0, 0, true), (0, 1, true), (1, 0, true), (1, 1, false)]),
        ("and", vec![(0, 0, false), (0, 1, false), (1, 0, false), (1, 1, true)]),
        ("nor", vec![(0, 0, true), (0, 1, false), (1, 0, false), (1, 1, false)]),
        ("or", vec![(0, 0, false), (0, 1, true), (1, 0, true), (1, 1, true)]),
        ("xor", vec![(0, 0, false), (0, 1, true), (1, 0, true), (1, 1, false)]),
    ] {
        for (a, b, soll_h) in tabelle {
            let eing = obj!(
                "aufbau" => obj!(
                    "ohmwerk" => 1,
                    "bauteile" => vec![
                        obj!("id" => "VDD", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 5.0, "quelle" => "annahme"))),
                        obj!("id" => "VA", "modell" => "spannungsquelle", "pins" => obj!("-" => "VDD.-"), "werte" => obj!("U" => obj!("wert" => (a as f64) * 5.0, "quelle" => "annahme"))),
                        obj!("id" => "VB", "modell" => "spannungsquelle", "pins" => obj!("-" => "VDD.-"), "werte" => obj!("U" => obj!("wert" => (b as f64) * 5.0, "quelle" => "annahme"))),
                        obj!(
                            "id" => "G1", "modell" => "logik",
                            "pins" => obj!("A1" => "VA.+", "A2" => "VB.+", "VDD" => "VDD.+", "VSS" => "VDD.-"),
                            "werte" => obj!(
                                "funktion" => obj!("wert" => funktion, "quelle" => "annahme"),
                                "U_DD_ref" => obj!("wert" => 5.0, "quelle" => "annahme"),
                                "U_IL_rel" => obj!("wert" => 0.3, "quelle" => "annahme"),
                                "U_IH_rel" => obj!("wert" => 0.7, "quelle" => "annahme"),
                                "U_OH" => obj!("wert" => 4.6, "quelle" => "annahme"),
                                "I_OH" => obj!("wert" => -0.001, "quelle" => "annahme"),
                                "U_OL" => obj!("wert" => 0.4, "quelle" => "annahme"),
                                "I_OL" => obj!("wert" => 0.001, "quelle" => "annahme")
                            )
                        )
                    ]
                ),
                "analyse" => obj!("art" => "op")
            );
            let res = aufruf("simulieren", &eing.schreiben(), 0);
            assert_eq!(res.get("zustand").text(), "geloest", "{funktion} ({a},{b})");
            let uy = netz_spannung_op(&res, "G1", "Y");
            if soll_h {
                assert!((uy - 5.0).abs() < 0.05, "{funktion} ({a},{b}): HIGH erwartet, war {uy}");
            } else {
                assert!(uy.abs() < 0.05, "{funktion} ({a},{b}): LOW erwartet, war {uy}");
            }
        }
    }

    // NOT mit einem Eingang A (oder A1)
    for (a, soll_h) in [(0, true), (1, false)] {
        let eing = obj!(
            "aufbau" => obj!(
                "ohmwerk" => 1,
                "bauteile" => vec![
                    obj!("id" => "VDD", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 5.0, "quelle" => "annahme"))),
                    obj!("id" => "VA", "modell" => "spannungsquelle", "pins" => obj!("-" => "VDD.-"), "werte" => obj!("U" => obj!("wert" => (a as f64) * 5.0, "quelle" => "annahme"))),
                    obj!(
                        "id" => "G1", "modell" => "logik",
                        "pins" => obj!("A1" => "VA.+", "VDD" => "VDD.+", "VSS" => "VDD.-"),
                        "werte" => obj!(
                            "funktion" => obj!("wert" => "not", "quelle" => "annahme"),
                            "U_DD_ref" => obj!("wert" => 5.0, "quelle" => "annahme"),
                            "U_IL_rel" => obj!("wert" => 0.3, "quelle" => "annahme"),
                            "U_IH_rel" => obj!("wert" => 0.7, "quelle" => "annahme"),
                            "U_OH" => obj!("wert" => 4.6, "quelle" => "annahme"),
                            "I_OH" => obj!("wert" => -0.001, "quelle" => "annahme"),
                            "U_OL" => obj!("wert" => 0.4, "quelle" => "annahme"),
                            "I_OL" => obj!("wert" => 0.001, "quelle" => "annahme")
                        )
                    )
                ]
            ),
            "analyse" => obj!("art" => "op")
        );
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let uy = netz_spannung_op(&res, "G1", "Y");
        if soll_h {
            assert!((uy - 5.0).abs() < 0.05, "not ({a}): HIGH erwartet, war {uy}");
        } else {
            assert!(uy.abs() < 0.05, "not ({a}): LOW erwartet, war {uy}");
        }
    }
}

/// Findet alle Kreuzungszeitpunkte eines Signals durch `schwelle` in gegebener Richtung.
fn alle_kreuzungen(zeiten: &[Json], werte: &[Json], schwelle: f64, steigend: bool) -> Vec<f64> {
    let mut erg = vec![];
    for i in 1..zeiten.len() {
        let u0 = werte[i - 1].zahl().unwrap();
        let u1 = werte[i].zahl().unwrap();
        let treffer = if steigend {
            u0 < schwelle && u1 >= schwelle
        } else {
            u0 > schwelle && u1 <= schwelle
        };
        if treffer {
            let t0 = zeiten[i - 1].zahl().unwrap();
            let t1 = zeiten[i].zahl().unwrap();
            let alpha = (schwelle - u0) / (u1 - u0);
            erg.push(t0 + alpha * (t1 - t0));
        }
    }
    erg
}

#[test]
fn l2_kippstufe_prioritaet_last_ereignis_und_flanken() {
    let text = std::fs::read_to_string("tests/sim/kippstufe-sr.json").unwrap();
    let basis = json::lesen(&text).unwrap();

    // 1. Arbeitspunkt: Halten (low), Setzen, Priorität S > R, Priorität RST > S, Halten (high)
    let u_oh_leer = 5.0 - (5.0 - 3.3 - 8.0 * 0.1); // 5.0 - 0.9 = 4.1 V
    let r_disch = 0.15 / 0.008; // 18.75 Ω
    let u_disch_ein = 5.0 * r_disch / (1000.0 + r_disch);

    // 1a. Halten aus anfangszustand = low -> Q = 0 V, DISCH zieht über 1 kΩ auf u_disch_ein
    let res_hold_lo = aufruf("simulieren", &basis.schreiben(), 0);
    assert_eq!(res_hold_lo.get("zustand").text(), "geloest");
    assert!(netz_spannung_op(&res_hold_lo, "FF1", "Q").abs() < 1e-6);
    rel_gleich(
        "FF1.DISCH_ein",
        netz_spannung_op(&res_hold_lo, "FF1", "DISCH"),
        u_disch_ein,
        1e-4,
    );
    pruefe_kirchhoff_pins(&res_hold_lo, "FF1", 1e-12);

    // 1b. Setzen + gleichzeitig Reset aktiv (S+ = 3 V > S- = 2 V, R+ = 4 V > R- = 3 V, RST = 5 V):
    // Laut TI NE555 Table 6-1 hat Set (TRIG) Vorrang vor Reset (THRES) -> Q = HIGH, DISCH = OFF!
    let mut s_ueber_r = basis.clone();
    setze_quelle(&mut s_ueber_r, "VSP", 3.0);
    setze_quelle(&mut s_ueber_r, "VRP", 4.0);
    let res_sr = aufruf("simulieren", &s_ueber_r.schreiben(), 0);
    assert_eq!(res_sr.get("zustand").text(), "geloest");
    rel_gleich("FF1.Q_high", netz_spannung_op(&res_sr, "FF1", "Q"), u_oh_leer, 1e-4);
    assert!(
        (netz_spannung_op(&res_sr, "FF1", "DISCH") - 5.0).abs() < 1e-3,
        "DISCH muss bei Q=HIGH sperren"
    );
    pruefe_kirchhoff_pins(&res_sr, "FF1", 1e-12);

    // 1c. RST = 0 V (< 0,7 V) überstimmt aktives Set (VSP = 3 V > 2 V) -> Q = LOW, DISCH = ON!
    let mut rst_ov = s_ueber_r.clone();
    setze_quelle(&mut rst_ov, "VRST", 0.0);
    let res_rst = aufruf("simulieren", &rst_ov.schreiben(), 0);
    assert_eq!(res_rst.get("zustand").text(), "geloest");
    assert!(netz_spannung_op(&res_rst, "FF1", "Q").abs() < 1e-5);
    rel_gleich(
        "FF1.RST_override.DISCH",
        netz_spannung_op(&res_rst, "FF1", "DISCH"),
        u_disch_ein,
        1e-4,
    );
    pruefe_kirchhoff_pins(&res_rst, "FF1", 1e-12);

    // 1d. Halten aus anfangszustand = high -> Q = HIGH
    let mut hold_hi = basis.clone();
    let mut aufb = hold_hi.get("aufbau").clone();
    let mut bts = aufb.get("bauteile").liste().to_vec();
    for bt in &mut bts {
        if bt.get("id").text() == "FF1" {
            let mut w = bt.get("werte").clone();
            w.set("anfangszustand", obj!("wert" => "high", "quelle" => "annahme"));
            bt.set("werte", w);
        }
    }
    aufb.set("bauteile", bts);
    hold_hi.set("aufbau", aufb);
    let res_hh = aufruf("simulieren", &hold_hi.schreiben(), 0);
    assert_eq!(res_hh.get("zustand").text(), "geloest");
    rel_gleich("FF1.hold_high", netz_spannung_op(&res_hh, "FF1", "Q"), u_oh_leer, 1e-4);

    // 2. Zeitbereich: langsame Rampe auf S+ (kreuzt S- = 2 V bei exakt t = 1,4 us),
    // dann Rampe auf R+ (kreuzt R- = 3 V bei exakt t = 3,6 us),
    // dann Rampe auf RST abwärts (kreuzt 0,7 V bei t = 5,86 us während S+ wieder aktiv ist).
    let mut tran = basis.clone();
    let mut aufb_t = tran.get("aufbau").clone();
    let mut bts_t = aufb_t.get("bauteile").liste().to_vec();
    for bt in &mut bts_t {
        if bt.get("id").text() == "VSP" {
            // 0 V bis 1 us, dann 0 -> 5 V über 1 us (kreuzt 2,0 V bei 1,0 + 0,4 = 1,4 us),
            // bleibt 5 V bis 2,0 us, zurück auf 0 V bei 2,2 us; bei 5,0 us wieder 4 V (Set aktiv)
            bt.set(
                "signal",
                obj!(
                    "art" => "stueckweise",
                    "punkte" => vec![
                        vec![0.0, 0.0],
                        vec![1.0e-6, 0.0],
                        vec![2.0e-6, 5.0],
                        vec![2.2e-6, 0.0],
                        vec![4.9e-6, 0.0],
                        vec![5.0e-6, 4.0],
                        vec![7.0e-6, 4.0]
                    ]
                ),
            );
        }
        if bt.get("id").text() == "VRP" {
            // 0 V bis 3,0 us, dann 0 -> 5 V über 1 us (kreuzt 3,0 V bei 3,0 + 0,6 = 3,6 us), zurück auf 0 V bei 4,2 us
            bt.set(
                "signal",
                obj!(
                    "art" => "stueckweise",
                    "punkte" => vec![
                        vec![0.0, 0.0],
                        vec![3.0e-6, 0.0],
                        vec![4.0e-6, 5.0],
                        vec![4.2e-6, 0.0],
                        vec![7.0e-6, 0.0]
                    ]
                ),
            );
        }
        if bt.get("id").text() == "VRST" {
            // 5 V bis 5,5 us, fällt linear auf 0 V bei 6,5 us -> kreuzt 0,7 V bei 5,5 + (4,3/5,0)*1,0 = 6,36 us
            bt.set(
                "signal",
                obj!(
                    "art" => "stueckweise",
                    "punkte" => vec![
                        vec![0.0, 5.0],
                        vec![5.5e-6, 5.0],
                        vec![6.5e-6, 0.0],
                        vec![7.0e-6, 0.0]
                    ]
                ),
            );
        }
    }
    aufb_t.set("bauteile", bts_t);
    tran.set("aufbau", aufb_t);
    tran.set(
        "analyse",
        obj!("art" => "tran", "t_stop" => 7.0e-6, "t_schritt" => 1e-8),
    );
    let res_t = aufruf("simulieren", &tran.schreiben(), 0);
    assert_eq!(res_t.get("zustand").text(), "geloest");

    // Ereigniszeitpunkte auf Bisektionsgenauigkeit prüfen (t = 1,40 us, 3,60 us, 4,95 us, 6,36 us)
    let evs: Vec<(f64, String)> = res_t
        .get("ereignisse")
        .liste()
        .iter()
        .filter(|e| e.get("bauteil").text() == "FF1")
        .map(|e| (e.get("t").zahl().unwrap(), e.get("zustand").text().to_string()))
        .collect();
    assert_eq!(evs.len(), 4, "4 Schalt-Ereignisse erwartet, gefunden: {evs:?}");
    assert!((evs[0].0 - 1.4e-6).abs() < 2e-9 && evs[0].1 == "high", "Ev 0: {:?}", evs[0]);
    assert!((evs[1].0 - 3.6e-6).abs() < 2e-9 && evs[1].1 == "low", "Ev 1: {:?}", evs[1]);
    assert!((evs[2].0 - 4.95e-6).abs() < 2e-9 && evs[2].1 == "high", "Ev 2: {:?}", evs[2]);
    assert!((evs[3].0 - 6.36e-6).abs() < 2e-9 && evs[3].1 == "low", "Ev 3: {:?}", evs[3]);

    // Flankenzeit 20%–80% am Ausgang Q prüfen (Soll: 100 ns laut TI NE555 S. 7)
    let zeiten_f: Vec<f64> = res_t
        .get("zeit")
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let n_q = netz_von_pin(&res_t, "FF1", "Q");
    let u_q_f: Vec<f64> = res_t
        .get("netze")
        .get(&n_q)
        .liste()
        .iter()
        .map(|v| v.zahl().unwrap())
        .collect();
    let t_r20 = zeit_kreuzung(&zeiten_f, &u_q_f, 0.2 * u_oh_leer, true, 1.3e-6);
    let t_r80 = zeit_kreuzung(&zeiten_f, &u_q_f, 0.8 * u_oh_leer, true, 1.3e-6);
    rel_gleich("FF1.t_r_20_80", t_r80 - t_r20, 1.0e-7, 0.08);
    let t_f80 = zeit_kreuzung(&zeiten_f, &u_q_f, 0.8 * u_oh_leer, false, 3.5e-6);
    let t_f20 = zeit_kreuzung(&zeiten_f, &u_q_f, 0.2 * u_oh_leer, false, 3.5e-6);
    rel_gleich("FF1.t_f_80_20", t_f20 - t_f80, 1.0e-7, 0.08);
}

#[test]
fn l2_zaehler_cd4018b_teiler_flanken_schmitt_preset_antilock() {
    let text = std::fs::read_to_string("tests/sim/zaehler-cd4018b.json").unwrap();
    let basis = json::lesen(&text).unwrap();

    // 1. Gerade Teiler durch äußere Verdrahtung Q_k_n -> DATA: ÷2, ÷4, ÷6, ÷8, ÷10
    // Taktperiode T = 2 us (erste steigende Flanke: 0->5 V ab 1,0 us über 10 ns, 0,7*5 V = 3,5 V bei 1,007 us)
    let t_clk = 2.0e-6;
    for (n_teiler, pin_fb) in [(2usize, "Q1n"), (4, "Q2n"), (6, "Q3n"), (8, "Q4n"), (10, "Q5n")] {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "U1" {
                let mut p = bt.get("pins").clone();
                p.set("DATA", format!("U1.{pin_fb}"));
                bt.set("pins", p);
            }
        }
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        let t_stop = (2.5 * (n_teiler as f64) + 2.0) * t_clk;
        eing.set(
            "analyse",
            obj!("art" => "tran", "t_stop" => t_stop, "t_schritt" => 2e-8),
        );
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest", "CD4018B ÷{n_teiler}");

        let zeiten = res.get("zeit").liste();
        let n_out = netz_von_pin(&res, "U1", pin_fb);
        let u_out = res.get("netze").get(&n_out).liste();
        let fallend = alle_kreuzungen(zeiten, u_out, 2.5, false);
        let steigend = alle_kreuzungen(zeiten, u_out, 2.5, true);
        assert!(
            fallend.len() >= 2 && steigend.len() >= 2,
            "CD4018B ÷{n_teiler}: zu wenig Flanken (fallend={fallend:?}, steigend={steigend:?})"
        );
        // Periode = N * T_clk
        rel_gleich(
            &format!("CD4018B.div{n_teiler}.T_fall"),
            fallend[1] - fallend[0],
            (n_teiler as f64) * t_clk,
            1e-3,
        );
        rel_gleich(
            &format!("CD4018B.div{n_teiler}.T_steig"),
            steigend[1] - steigend[0],
            (n_teiler as f64) * t_clk,
            1e-3,
        );
        // Erste fallende Flanke von Q_k_n kommt nach (N/2) Takten + t_pHL (200 ns) nach CLK-Schwelle (1,007 us)!
        let k_erst = (n_teiler / 2) - 1;
        let t_ev_soll = 1.0e-6 + (k_erst as f64) * t_clk + 0.7 * 1e-8;
        let t_50_soll = t_ev_soll + 2.0e-7;
        assert!(
            (fallend[0] - t_50_soll).abs() < 2.5e-8,
            "CD4018B ÷{n_teiler}: erste fallende Flanke bei {} s, erwartet {} s",
            fallend[0],
            t_50_soll
        );
    }

    // 2. Ungerader Teiler ÷3 durch äußeres AND-Gatter (AND(Q1n, Q2n) -> DATA, wie TI SCHS028C Fig. 16)
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "U1" {
                let mut p = bt.get("pins").clone();
                p.set("DATA", "GAND.Y");
                bt.set("pins", p);
            }
        }
        bts.push(obj!(
            "id" => "GAND",
            "modell" => "logik",
            "pins" => obj!("A1" => "U1.Q1n", "A2" => "U1.Q2n", "VDD" => "VDD.+", "VSS" => "VDD.-"),
            "werte" => obj!(
                "funktion" => obj!("wert" => "and", "quelle" => "annahme"),
                "U_DD_ref" => obj!("wert" => 5.0, "quelle" => "annahme"),
                "U_IL_rel" => obj!("wert" => 0.3, "quelle" => "annahme"),
                "U_IH_rel" => obj!("wert" => 0.7, "quelle" => "annahme"),
                "U_OH" => obj!("wert" => 4.6, "quelle" => "annahme"),
                "I_OH" => obj!("wert" => -0.001, "quelle" => "annahme"),
                "U_OL" => obj!("wert" => 0.4, "quelle" => "annahme"),
                "I_OL" => obj!("wert" => 0.001, "quelle" => "annahme"),
                "t_pLH" => obj!("wert" => 5e-8, "quelle" => "annahme"),
                "t_pHL" => obj!("wert" => 5e-8, "quelle" => "annahme")
            )
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        eing.set(
            "analyse",
            obj!("art" => "tran", "t_stop" => 20e-6, "t_schritt" => 2e-8),
        );
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest", "CD4018B ÷3");
        let zeiten = res.get("zeit").liste();
        let n_q2n = netz_von_pin(&res, "U1", "Q2n");
        let u_q2n = res.get("netze").get(&n_q2n).liste();
        let fallend = alle_kreuzungen(zeiten, u_q2n, 2.5, false);
        assert!(fallend.len() >= 2, "CD4018B ÷3: Flanken={fallend:?}");
        rel_gleich("CD4018B.div3.T", fallend[1] - fallend[0], 3.0 * t_clk, 1e-3);
    }

    // 3. Schmitt-Trigger-Hysterese am Takt (0,3*VDD = 1,5 V / 0,7*VDD = 3,5 V):
    // Verrauschte Flanke schwankt zwischen 4,0 V und 2,0 V (oberhalb U_T- = 1,5 V) -> genau EINE Zählung!
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "VCLK" {
                bt.set(
                    "signal",
                    obj!(
                        "art" => "stueckweise",
                        "punkte" => vec![
                            vec![0.0, 0.0],
                            vec![1.0e-6, 0.0],
                            vec![2.0e-6, 5.0], // kreuzt 3,5 V bei exakt 1,70 us
                            vec![2.5e-6, 2.0], // bleibt > 1,5 V!
                            vec![3.0e-6, 4.5], // darf NICHT erneut takten!
                            vec![3.5e-6, 2.0], // bleibt > 1,5 V!
                            vec![4.0e-6, 4.5], // darf NICHT erneut takten!
                            vec![5.0e-6, 0.0], // fällt < 1,5 V -> scharf!
                            vec![6.0e-6, 5.0], // kreuzt 3,5 V bei exakt 5,70 us -> 2. Takt!
                            vec![7.0e-6, 5.0]
                        ]
                    ),
                );
            }
        }
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        eing.set(
            "analyse",
            obj!("art" => "tran", "t_stop" => 7.0e-6, "t_schritt" => 2e-8),
        );
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let zeiten = res.get("zeit").liste();
        let n_q1n = netz_von_pin(&res, "U1", "Q1n");
        let u_q1n = res.get("netze").get(&n_q1n).liste();
        let fallend = alle_kreuzungen(zeiten, u_q1n, 2.5, false);
        let steigend = alle_kreuzungen(zeiten, u_q1n, 2.5, true);
        assert_eq!(fallend.len(), 1, "Schmitt: genau 1 fallende Flanke erwartet, war {fallend:?}");
        assert_eq!(steigend.len(), 1, "Schmitt: genau 1 steigende Flanke erwartet, war {steigend:?}");
        // 1. Flanke bei t = 1,70 us + 200 ns = 1,90 us; 2. Flanke bei 5,70 us + 200 ns = 5,90 us
        assert!((fallend[0] - 1.90e-6).abs() < 3e-8, "Schmitt fallend: {}", fallend[0]);
        assert!((steigend[0] - 5.90e-6).abs() < 3e-8, "Schmitt steigend: {}", steigend[0]);
    }

    // 4. Asynchrones Preset (PE + JAM = 10101, illegaler Johnson-Zustand) & Anti-Lock-Erholung in ÷10
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "VPE" {
                bt.set(
                    "signal",
                    obj!("art" => "puls", "u1" => 0.0, "u2" => 5.0, "td" => 0.1e-6, "tr" => 1e-8, "tf" => 1e-8, "pw" => 0.5e-6),
                );
            }
            if bt.get("id").text() == "U1" {
                let mut p = bt.get("pins").clone();
                p.set("DATA", "U1.Q5n");
                p.set("JAM1", "VDD.+");
                p.set("JAM2", "VDD.-");
                p.set("JAM3", "VDD.+");
                p.set("JAM4", "VDD.-");
                p.set("JAM5", "VDD.+");
                bt.set("pins", p);
            }
        }
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        eing.set(
            "analyse",
            obj!("art" => "tran", "t_stop" => 48e-6, "t_schritt" => 5e-8),
        );
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        let zeiten = res.get("zeit").liste();
        // Nach Preset (t = 0,8 us): Q1n=L, Q2n=H, Q3n=L, Q4n=H, Q5n=L
        for (pin, soll_h) in [("Q1n", false), ("Q2n", true), ("Q3n", false), ("Q4n", true), ("Q5n", false)] {
            let np = netz_von_pin(&res, "U1", pin);
            let up = wert_bei_zeit(zeiten, res.get("netze").get(&np).liste(), 0.85e-6);
            if soll_h {
                assert!(up > 4.5, "Preset {pin}: HIGH erwartet, war {up}");
            } else {
                assert!(up < 0.5, "Preset {pin}: LOW erwartet, war {up}");
            }
        }
        // Nach Erholung muss Q5n eine saubere ÷10-Periode (20 us) schwingen!
        let n_q5n = netz_von_pin(&res, "U1", "Q5n");
        let fallend = alle_kreuzungen(zeiten, res.get("netze").get(&n_q5n).liste(), 2.5, false);
        assert!(fallend.len() >= 2, "Anti-Lock ÷10 Flanken={fallend:?}");
        let letzte_per = fallend[fallend.len() - 1] - fallend[fallend.len() - 2];
        rel_gleich("CD4018B.antilock.T10", letzte_per, 10.0 * t_clk, 1e-3);
    }

    // 5. Arbeitspunkt + Lastspannung (I_OL = 1 mA -> 0,4 V, Kirchhoff exakt)
    {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        // R_last = 4,6 kΩ nach VDD an Q1n (bei Reset ist Q1n = HIGH, aber an Q1n mit PE=H, JAM1=H ist Q1n = LOW!)
        for bt in &mut bts {
            if bt.get("id").text() == "VPE" {
                bt.set("werte", obj!("U" => obj!("wert" => 5.0, "quelle" => "annahme")));
            }
            if bt.get("id").text() == "U1" {
                let mut p = bt.get("pins").clone();
                p.set("JAM1", "VDD.+");
                bt.set("pins", p);
            }
        }
        bts.push(obj!(
            "id" => "RL",
            "modell" => "widerstand",
            "pins" => obj!("1" => "VDD.+", "2" => "U1.Q1n"),
            "werte" => obj!("R" => obj!("wert" => 4600.0, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        eing.set("analyse", obj!("art" => "op"));
        let res = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res.get("zustand").text(), "geloest");
        rel_gleich("CD4018B.U_OL_last", netz_spannung_op(&res, "U1", "Q1n"), 0.4, 1e-3);
        pruefe_kirchhoff_pins(&res, "U1", 1e-12);
    }
}

#[test]
fn l2_zaehler_kaskade_2_4_8_wie_ic02() {
    // Nach Reset HHH; nach 1, 2, 4, 8 Impulsen: LHH, HLH, HHL, HHH!
    let cd4018_werte = || {
        obj!(
            "U_DD_ref" => obj!("wert" => 5.0, "quelle" => "datenblatt"),
            "U_T_minus_rel" => obj!("wert" => 0.3, "quelle" => "datenblatt"),
            "U_T_plus_rel" => obj!("wert" => 0.7, "quelle" => "datenblatt"),
            "U_OH" => obj!("wert" => 4.6, "quelle" => "datenblatt"),
            "I_OH" => obj!("wert" => -0.001, "quelle" => "datenblatt"),
            "U_OL" => obj!("wert" => 0.4, "quelle" => "datenblatt"),
            "I_OL" => obj!("wert" => 0.001, "quelle" => "datenblatt"),
            "I_IN" => obj!("wert" => 1e-11, "quelle" => "datenblatt"),
            "U_IN_ref" => obj!("wert" => 18.0, "quelle" => "datenblatt"),
            "I_ruhe" => obj!("wert" => 4e-8, "quelle" => "datenblatt"),
            "C_ein" => obj!("wert" => 5e-12, "quelle" => "datenblatt"),
            "t_pLH" => obj!("wert" => 2e-7, "quelle" => "datenblatt"),
            "t_pHL" => obj!("wert" => 2e-7, "quelle" => "datenblatt"),
            "t_p_rst" => obj!("wert" => 2.75e-7, "quelle" => "datenblatt"),
            "t_r" => obj!("wert" => 1e-7, "quelle" => "datenblatt"),
            "t_f" => obj!("wert" => 1e-7, "quelle" => "datenblatt")
        )
    };
    let eing = obj!(
        "aufbau" => obj!(
            "ohmwerk" => 1,
            "bauteile" => vec![
                obj!("id" => "B1", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                obj!(
                    "id" => "VCLK", "modell" => "spannungsquelle",
                    "pins" => obj!("-" => "B1.-"),
                    "werte" => obj!("U" => obj!("wert" => 0.0, "quelle" => "annahme")),
                    "signal" => obj!("art" => "puls", "u1" => 0.0, "u2" => 9.0, "td" => 2e-6, "tr" => 1e-8, "tf" => 1e-8, "pw" => 2e-6, "per" => 4e-6)
                ),
                obj!(
                    "id" => "U1", "modell" => "zaehler",
                    "pins" => obj!("DATA" => "U1.Q1n", "CLK" => "VCLK.+", "RST" => "B1.-", "PE" => "B1.-", "JAM1" => "B1.-", "JAM2" => "B1.-", "JAM3" => "B1.-", "JAM4" => "B1.-", "JAM5" => "B1.-", "VDD" => "B1.+", "VSS" => "B1.-"),
                    "werte" => cd4018_werte()
                ),
                obj!(
                    "id" => "U2", "modell" => "zaehler",
                    "pins" => obj!("DATA" => "U2.Q1n", "CLK" => "U1.Q1n", "RST" => "B1.-", "PE" => "B1.-", "JAM1" => "B1.-", "JAM2" => "B1.-", "JAM3" => "B1.-", "JAM4" => "B1.-", "JAM5" => "B1.-", "VDD" => "B1.+", "VSS" => "B1.-"),
                    "werte" => cd4018_werte()
                ),
                obj!(
                    "id" => "U3", "modell" => "zaehler",
                    "pins" => obj!("DATA" => "U3.Q1n", "CLK" => "U2.Q1n", "RST" => "B1.-", "PE" => "B1.-", "JAM1" => "B1.-", "JAM2" => "B1.-", "JAM3" => "B1.-", "JAM4" => "B1.-", "JAM5" => "B1.-", "VDD" => "B1.+", "VSS" => "B1.-"),
                    "werte" => cd4018_werte()
                )
            ]
        ),
        "analyse" => obj!("art" => "tran", "t_stop" => 36e-6, "t_schritt" => 1e-7)
    );
    let res = aufruf("simulieren", &eing.schreiben(), 0);
    assert_eq!(res.get("zustand").text(), "geloest");

    let zeiten = res.get("zeit").liste();
    let n1 = netz_von_pin(&res, "U1", "Q1n");
    let n2 = netz_von_pin(&res, "U2", "Q1n");
    let n3 = netz_von_pin(&res, "U3", "Q1n");
    let u1 = res.get("netze").get(&n1).liste();
    let u2 = res.get("netze").get(&n2).liste();
    let u3 = res.get("netze").get(&n3).liste();

    let muster = |t: f64| -> String {
        let b = |arr: &[Json]| if wert_bei_zeit(zeiten, arr, t) > 4.5 { 'H' } else { 'L' };
        format!("{}{}{}", b(u1), b(u2), b(u3))
    };
    // Vor erstem Impuls (t = 1 us): HHH; Impuls k kommt bei t = 2 us + (k-1)*4 us; Abtastung jeweils +1,5 us später
    assert_eq!(muster(1.0e-6), "HHH", "Vor Takt 1");
    assert_eq!(muster(3.5e-6), "LHH", "Nach Takt 1");
    assert_eq!(muster(7.5e-6), "HLH", "Nach Takt 2");
    assert_eq!(muster(11.5e-6), "LLH", "Nach Takt 3");
    assert_eq!(muster(15.5e-6), "HHL", "Nach Takt 4");
    assert_eq!(muster(31.5e-6), "HHH", "Nach Takt 8");
}

#[test]
fn l3_ne555_astabil_frequenz_tastgrad_cont_und_op_ehrlich() {
    let text = std::fs::read_to_string("tests/sim/ne555-astabil.json").unwrap();
    let basis = json::lesen(&text).unwrap();

    // 1. Arbeitspunkt einer astabilen Schaltung: muss ehrlich melden, dass kein stabiler Zustand existiert (12.3)!
    {
        let mut op_eing = basis.clone();
        op_eing.set("analyse", obj!("art" => "op"));
        let res_op = aufruf("simulieren", &op_eing.schreiben(), 0);
        assert_eq!(
            res_op.get("zustand").text(),
            "nicht_konvergiert",
            "Astabiler NE555 darf keinen erfundenen DC-Arbeitspunkt liefern"
        );
        let meldungen: Vec<&str> = res_op
            .get("pruefungen")
            .liste()
            .iter()
            .map(|p| p.get("text").text())
            .collect();
        assert!(
            meldungen
                .iter()
                .any(|m| m.contains("astabil") && m.contains("tran")),
            "Erwartet ehrliche Astabil-Meldung mit Hinweis auf tran, war: {meldungen:?}"
        );
    }

    // 2. Astabil im Zeitbereich (Standard start=arbeitspunkt fällt ehrlich mit Hinweis auf Anfangswerte zurück):
    // Geschlossene Rechnung mit den inneren Schwellen (3x5k -> 3 V / 6 V), R_DISCH = 18,75 Ω, I_TRIG = -0,5 µA, I_THRES = 30 nA:
    let vcc = 9.0_f64;
    let ra = 10_000.0_f64;
    let rb = 10_000.0_f64;
    let c = 1e-4_f64;
    let r_disch = 0.15 / 0.008; // 18,75 Ω
    let u_h = (2.0 / 3.0) * vcc;
    let u_l = (1.0 / 3.0) * vcc;
    let i_ein_netto = 5e-7 - 3e-8; // aus TRIG/THRES in den Knoten fließender Nettostrom
    let g_off = 2e-8 / 15.0; // DISCH-Sperrleckleitwert
    // Beim Laden (DISCH gesperrt): Thevenin am Knoten DISCH (RA || 1/g_off) + RB + i_ein_netto
    let r_a_eff = 1.0 / (1.0 / ra + g_off);
    let u_a_eff = vcc * r_a_eff / ra;
    let r_lade = r_a_eff + rb;
    let u_th_h = u_a_eff + i_ein_netto * r_lade;
    let t_h_soll = r_lade * c * ((u_th_h - u_l) / (u_th_h - u_h)).ln();
    let t_erst_soll = r_lade * c * (u_th_h / (u_th_h - u_h)).ln();

    // Beim Entladen (DISCH leitend): Thevenin (RA || R_DISCH) + RB + i_ein_netto
    let r_th_d = (ra * r_disch) / (ra + r_disch);
    let u_th_d = vcc * r_disch / (ra + r_disch);
    let r_ent = rb + r_th_d;
    let u_th_l = u_th_d + i_ein_netto * r_ent;
    let t_l_soll = r_ent * c * ((u_h - u_th_l) / (u_l - u_th_l)).ln();

    let t_per_soll = t_h_soll + t_l_soll;
    let f_soll = 1.0 / t_per_soll;
    let tastgrad_soll = t_h_soll / t_per_soll;

    let res = aufruf("simulieren", &basis.schreiben(), 0);
    assert_eq!(res.get("zustand").text(), "geloest");
    // Hinweis auf astabilen Anlauf muss vorhanden sein
    assert!(
        res.get("pruefungen")
            .liste()
            .iter()
            .any(|p| p.get("stufe").text() == "hinweis" && p.get("text").text().contains("astabil")),
        "Erwartet Hinweis zum astabilen Anlauf"
    );

    // Ereignisse von FF prüfen (exakte Umschaltzeitpunkte!)
    let ff_evs: Vec<(f64, String)> = res
        .get("ereignisse")
        .liste()
        .iter()
        .filter(|e| e.get("bauteil").text() == "FF")
        .map(|e| (e.get("t").zahl().unwrap(), e.get("zustand").text().to_string()))
        .collect();
    assert!(
        ff_evs.len() >= 5,
        "Mindestens 5 Umschalt-Ereignisse in 7,5 s erwartet, war: {ff_evs:?}"
    );
    // ev[0]: 0 -> 6 V (low), ev[1]: 6 -> 3 V (high), ev[2]: 3 -> 6 V (low), ev[3]: 6 -> 3 V (high)
    assert_eq!(ff_evs[0].1, "low");
    assert_eq!(ff_evs[1].1, "high");
    assert_eq!(ff_evs[2].1, "low");
    assert_eq!(ff_evs[3].1, "high");
    rel_gleich("NE555.t_erst", ff_evs[0].0, t_erst_soll, 1e-4);
    let t_l_gem = ff_evs[1].0 - ff_evs[0].0;
    let t_h_gem = ff_evs[2].0 - ff_evs[1].0;
    let t_per_gem = ff_evs[3].0 - ff_evs[1].0;
    let f_gem = 1.0 / t_per_gem;
    let tastgrad_gem = t_h_gem / t_per_gem;
    rel_gleich("NE555.t_L", t_l_gem, t_l_soll, 1e-4);
    rel_gleich("NE555.t_H", t_h_gem, t_h_soll, 1e-4);
    rel_gleich("NE555.f", f_gem, f_soll, 1e-4);
    rel_gleich("NE555.tastgrad", tastgrad_gem, tastgrad_soll, 1e-4);

    // Auch Ausgangsspannung am Pin Q prüfen (Leerlauf HIGH = 9 - 0,9 = 8,1 V, LOW = 0 V)
    let n_q = netz_von_pin(&res, "FF", "Q");
    let ext_q = res.get("extreme").get("netze").get(&n_q);
    rel_gleich("NE555.Q_max", ext_q.get("max").zahl().unwrap(), 8.1, 1e-3);
    assert!(ext_q.get("min").zahl().unwrap().abs() < 1e-3);

    // Innerer Spannungsteiler: CONT = 6,0 V, S+ = 3,0 V exakt
    let n_cont = netz_von_pin(&res, "FF", "R-");
    let n_v13 = netz_von_pin(&res, "FF", "S+");
    rel_gleich(
        "NE555.CONT",
        res.get("extreme").get("netze").get(&n_cont).get("max").zahl().unwrap(),
        6.0,
        1e-5,
    );
    rel_gleich(
        "NE555.V_1_3",
        res.get("extreme").get("netze").get(&n_v13).get("max").zahl().unwrap(),
        3.0,
        1e-5,
    );

    // 3. Modulation über CONT (externe Quelle 4,5 V an FF.R- -> obere Schwelle 4,5 V, untere 2,25 V)
    {
        let mut mod_eing = basis.clone();
        let mut aufb = mod_eing.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        bts.push(obj!(
            "id" => "VCONT",
            "modell" => "spannungsquelle",
            "pins" => obj!("+" => "FF.R-", "-" => "VCC.-"),
            "werte" => obj!("U" => obj!("wert" => 4.5, "quelle" => "annahme"))
        ));
        aufb.set("bauteile", bts);
        mod_eing.set("aufbau", aufb);
        mod_eing.set(
            "analyse",
            obj!("art" => "tran", "t_stop" => 5.0, "t_schritt" => 0.002, "start" => "anfangswerte"),
        );
        let res_m = aufruf("simulieren", &mod_eing.schreiben(), 0);
        assert_eq!(res_m.get("zustand").text(), "geloest");
        let ev_m: Vec<(f64, String)> = res_m
            .get("ereignisse")
            .liste()
            .iter()
            .filter(|e| e.get("bauteil").text() == "FF")
            .map(|e| (e.get("t").zahl().unwrap(), e.get("zustand").text().to_string()))
            .collect();
        assert!(ev_m.len() >= 4, "CONT-Modulation Ereignisse: {ev_m:?}");
        let u_hm = 4.5;
        let u_lm = 2.25;
        let t_h_m = r_lade * c * ((u_th_h - u_lm) / (u_th_h - u_hm)).ln();
        let t_l_m = r_ent * c * ((u_hm - u_th_l) / (u_lm - u_th_l)).ln();
        rel_gleich("NE555.CONT.t_L", ev_m[1].0 - ev_m[0].0, t_l_m, 1e-4);
        rel_gleich("NE555.CONT.t_H", ev_m[2].0 - ev_m[1].0, t_h_m, 1e-4);
    }

    // 3b. Entkoppelkondensator 10 nF an CONT + schneller Takt (C1 = 10 nF -> T ≈ 208 µs, f ≈ 4,8 kHz)
    // prüft schnellen Astabilbetrieb samt 20%–80%-Flankenzeiten (100 ns)
    {
        let mut schnell = basis.clone();
        let mut aufb = schnell.get("aufbau").clone();
        let mut bts = aufb.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "C1" {
                bt.set("werte", obj!("C" => obj!("wert" => 1e-8, "quelle" => "annahme")));
            }
        }
        bts.push(obj!(
            "id" => "CCONT",
            "modell" => "kondensator",
            "pins" => obj!("1" => "FF.R-", "2" => "VCC.-"),
            "werte" => obj!("C" => obj!("wert" => 1e-8, "quelle" => "datenblatt"))
        ));
        aufb.set("bauteile", bts);
        schnell.set("aufbau", aufb);
        schnell.set(
            "analyse",
            obj!("art" => "tran", "t_stop" => 7e-4, "t_schritt" => 2e-8),
        );
        schnell.set("optionen", obj!("max_punkte" => 50000));
        let res_s = aufruf("simulieren", &schnell.schreiben(), 0);
        assert_eq!(res_s.get("zustand").text(), "geloest");
        let ev_s: Vec<(f64, String)> = res_s
            .get("ereignisse")
            .liste()
            .iter()
            .filter(|e| e.get("bauteil").text() == "FF")
            .map(|e| (e.get("t").zahl().unwrap(), e.get("zustand").text().to_string()))
            .collect();
        assert!(ev_s.len() >= 5, "Schneller NE555 Ereignisse: {ev_s:?}");
        // Nach Einschwingen von CCONT (τ = 33 µs, ab ev[1] vollständig eingeschwungen):
        let c_s = 1e-8_f64;
        let t_h_s = r_lade * c_s * ((u_th_h - u_l) / (u_th_h - u_h)).ln();
        let t_l_s = r_ent * c_s * ((u_h - u_th_l) / (u_l - u_th_l)).ln();
        // Letztes vollständiges Paar prüfen (bei T ≈ 208 µs verschiebt die reale 100-ns-Flanke des
        // Entladetransistors DISCH den Schaltpunkt um ~440 ns ≈ 0,32 % -> Toleranz 0,5 %)
        let k_hi = ev_s.iter().rposition(|e| e.1 == "high").unwrap();
        let k_lo_davor = k_hi - 1;
        let k_hi_davor = k_hi - 2;
        rel_gleich("NE555.schnell.t_H", ev_s[k_lo_davor].0 - ev_s[k_hi_davor].0, t_h_s, 5e-3);
        rel_gleich("NE555.schnell.t_L", ev_s[k_hi].0 - ev_s[k_lo_davor].0, t_l_s, 5e-3);

        // Ausgangsflanke 20%–80% am schnellen NE555 (Soll: 100 ns laut TI SLFS022K S. 7)
        let z_s: Vec<f64> = res_s.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
        let n_qs = netz_von_pin(&res_s, "FF", "Q");
        let u_qs: Vec<f64> = res_s.get("netze").get(&n_qs).liste().iter().map(|v| v.zahl().unwrap()).collect();
        let t_ab = ev_s[k_hi_davor].0 - 1e-6;
        let tr20 = zeit_kreuzung(&z_s, &u_qs, 0.2 * 8.1, true, t_ab);
        let tr80 = zeit_kreuzung(&z_s, &u_qs, 0.8 * 8.1, true, t_ab);
        rel_gleich("NE555.schnell.t_r_20_80", tr80 - tr20, 1.0e-7, 0.05);
    }

    // 4. Ausgangsstufe unter Last: alle 4 Datenblattpunkte aus TI SLFS022K S. 6 exakt treffen!
    // (a) 5 V, I_OH = -100 mA -> U_OH = 3,30 V (R_L = 33 Ω nach GND)
    // (b) 15 V, I_OH = -100 mA -> U_OH = 13,30 V (R_L = 133 Ω nach GND)
    // (c) 15 V, I_OH = -200 mA -> U_OH = 12,50 V (R_L = 62,5 Ω nach GND)
    // (d) 5 V, I_OL = +8 mA -> U_OL = 0,15 V (R_L = 606,25 Ω nach VDD)
    for (name, v_dd, r_l, nach_vdd, q_high, soll_u) in [
        ("NE555.U_OH_5V_100mA", 5.0, 33.0, false, true, 3.30),
        ("NE555.U_OH_15V_100mA", 15.0, 133.0, false, true, 13.30),
        ("NE555.U_OH_15V_200mA", 15.0, 62.5, false, true, 12.50),
        ("NE555.U_OL_5V_8mA", 5.0, 606.25, true, false, 0.15),
    ] {
        let mut eing = basis.clone();
        let mut aufb = eing.get("aufbau").clone();
        // Astabile Rückkopplung entfernen und FF statisch auf HIGH bzw. LOW setzen
        let mut bts: Vec<Json> = aufb
            .get("bauteile")
            .liste()
            .iter()
            .filter(|bt| !matches!(bt.get("id").text(), "RA" | "RB" | "C1"))
            .cloned()
            .collect();
        for bt in &mut bts {
            if bt.get("id").text() == "VCC" {
                bt.set("werte", obj!("U" => obj!("wert" => v_dd, "quelle" => "datenblatt")));
            }
            if bt.get("id").text() == "FF" {
                // Set aktiv bei q_high (TRIG = 0 V < 1/3 VCC), sonst Reset aktiv (TRIG = VCC, THRES = VCC > 2/3 VCC)
                bt.set(
                    "pins",
                    obj!(
                        "S-" => if q_high { "VCC.-" } else { "VCC.+" },
                        "R+" => if q_high { "VCC.-" } else { "VCC.+" },
                        "RST" => "VCC.+",
                        "VDD" => "VCC.+",
                        "VSS" => "VCC.-"
                    ),
                );
            }
        }
        bts.push(obj!(
            "id" => "RL",
            "modell" => "widerstand",
            "pins" => obj!("1" => "FF.Q", "2" => if nach_vdd { "VCC.+" } else { "VCC.-" }),
            "werte" => obj!("R" => obj!("wert" => r_l, "quelle" => "datenblatt"))
        ));
        aufb.set("bauteile", bts);
        eing.set("aufbau", aufb);
        eing.set("analyse", obj!("art" => "op"));
        let res_l = aufruf("simulieren", &eing.schreiben(), 0);
        assert_eq!(res_l.get("zustand").text(), "geloest", "{name}");
        rel_gleich(name, netz_spannung_op(&res_l, "FF", "Q"), soll_u, 1e-3);
        pruefe_kirchhoff_pins(&res_l, "FF", 1e-12);
    }
}

#[test]
fn l3_ne555_monostabil_pulsweite_und_reset() {
    let text = std::fs::read_to_string("tests/sim/ne555-astabil.json").unwrap();
    let basis = json::lesen(&text).unwrap();

    // Monostabil: RA = 10 kΩ (VCC -> C1), DISCH direkt an C1 (RB entfernt), THRES an C1,
    // TRIG über VTRIG (Ruhe 9 V, kurzer negativer Impuls auf 0 V bei t = 0,2 s für 10 ms).
    // Pulsweite: t_w = R_A * C * ln(3) ≈ 1,09861 s (bei 10 kΩ, 100 µF).
    let mut mono = basis.clone();
    let mut aufb = mono.get("aufbau").clone();
    let mut bts: Vec<Json> = aufb
        .get("bauteile")
        .liste()
        .iter()
        .filter(|bt| bt.get("id").text() != "RB")
        .cloned()
        .collect();
    for bt in &mut bts {
        if bt.get("id").text() == "RA" {
            bt.set("pins", obj!("1" => "VCC.+", "2" => "C1.+"));
        }
        if bt.get("id").text() == "FF" {
            bt.set(
                "pins",
                obj!(
                    "DISCH" => "C1.+",
                    "S-" => "VTRIG.+",
                    "R+" => "C1.+",
                    "RST" => "VRST.+",
                    "VDD" => "VCC.+",
                    "VSS" => "VCC.-"
                ),
            );
        }
    }
    bts.push(obj!(
        "id" => "VTRIG",
        "modell" => "spannungsquelle",
        "pins" => obj!("-" => "VCC.-"),
        "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme")),
        "signal" => obj!("art" => "puls", "u1" => 9.0, "u2" => 0.0, "td" => 0.2, "tr" => 1e-4, "tf" => 1e-4, "pw" => 0.01)
    ));
    bts.push(obj!(
        "id" => "VRST",
        "modell" => "spannungsquelle",
        "pins" => obj!("-" => "VCC.-"),
        "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))
    ));
    aufb.set("bauteile", bts);
    mono.set("aufbau", aufb);

    // 1. Arbeitspunkt einer monostabilen Schaltung IST stabil (Q = LOW, DISCH = ON)!
    {
        let mut op_m = mono.clone();
        op_m.set("analyse", obj!("art" => "op"));
        let res_op = aufruf("simulieren", &op_m.schreiben(), 0);
        assert_eq!(res_op.get("zustand").text(), "geloest");
        assert!(netz_spannung_op(&res_op, "FF", "Q").abs() < 1e-4);
        pruefe_kirchhoff_pins(&res_op, "FF", 1e-12);
    }

    // 2. Monostabile Pulsweite t_w = R_A * C * ln((U_th - U_0)/(U_th - 2/3 VCC)) ≈ 1,0986 s
    {
        let mut tr_m = mono.clone();
        tr_m.set("analyse", obj!("art" => "tran", "t_stop" => 2.0, "t_schritt" => 0.002));
        let res_t = aufruf("simulieren", &tr_m.schreiben(), 0);
        assert_eq!(res_t.get("zustand").text(), "geloest");
        let evs: Vec<(f64, String)> = res_t
            .get("ereignisse")
            .liste()
            .iter()
            .filter(|e| e.get("bauteil").text() == "FF")
            .map(|e| (e.get("t").zahl().unwrap(), e.get("zustand").text().to_string()))
            .collect();
        assert_eq!(evs.len(), 2, "Monostabil: genau 2 Ereignisse (high, low) erwartet, war {evs:?}");
        assert_eq!(evs[0].1, "high");
        assert_eq!(evs[1].1, "low");
        let r_disch: f64 = 0.15 / 0.008;
        let u0: f64 = 9.0 * r_disch / (10_000.0 + r_disch); // Anfangsspannung an C1 über DISCH
        let u_th: f64 = 9.0 - 3e-8 * 10_000.0; // I_THRES = 30 nA über 10 kΩ
        let t_w_soll = 10_000.0 * 1e-4 * ((u_th - u0) / (u_th - 6.0)).ln();
        rel_gleich("NE555.mono.t_w", evs[1].0 - evs[0].0, t_w_soll, 2e-3);
    }

    // 3. Vorzeitiges Rücksetzen über RESET (bei t = 0,5 s auf 0 V) bricht den Impuls sofort ab!
    {
        let mut tr_r = mono.clone();
        let mut aufb_r = tr_r.get("aufbau").clone();
        let mut bts_r = aufb_r.get("bauteile").liste().to_vec();
        for bt in &mut bts_r {
            if bt.get("id").text() == "VRST" {
                bt.set(
                    "signal",
                    obj!("art" => "puls", "u1" => 9.0, "u2" => 0.0, "td" => 0.5, "tr" => 1e-4, "tf" => 1e-4, "pw" => 0.1),
                );
            }
        }
        aufb_r.set("bauteile", bts_r);
        tr_r.set("aufbau", aufb_r);
        tr_r.set("analyse", obj!("art" => "tran", "t_stop" => 1.0, "t_schritt" => 0.002));
        let res_r = aufruf("simulieren", &tr_r.schreiben(), 0);
        assert_eq!(res_r.get("zustand").text(), "geloest");
        let evs: Vec<(f64, String)> = res_r
            .get("ereignisse")
            .liste()
            .iter()
            .filter(|e| e.get("bauteil").text() == "FF")
            .map(|e| (e.get("t").zahl().unwrap(), e.get("zustand").text().to_string()))
            .collect();
        assert_eq!(evs.len(), 2, "Reset-Abbruch: {evs:?}");
        // VRST fällt von 9 V auf 0 V über 100 µs ab 0,5 s -> kreuzt 0,7 V bei 0,5 + (8,3/9)*100µs ≈ 0,500092 s
        assert!(
            (evs[1].0 - 0.500_092).abs() < 5e-5,
            "RESET muss Impuls bei 0,500092 s abbrechen, war {} s",
            evs[1].0
        );
    }
}

#[test]
fn m7_ersatz_logik_kippstufe_zaehler_zusammenspiel() {
    // 1. CD4011UB (logik) aus dem Katalog: OP, DC, TRAN und AC mit Pinströmen, Elementreihen, extreme und Kirchhoff
    {
        let u1 = ic_aus_katalog(
            "U1",
            "cd4011ub",
            obj!(
                "1" => "VIN.+",
                "2" => "VDD.+",
                "3" => "RL.1",
                "5" => "VDD.-",
                "6" => "VDD.-",
                "7" => "VDD.-",
                "8" => "VDD.-",
                "9" => "VDD.-",
                "12" => "VDD.-",
                "13" => "VDD.-",
                "14" => "VDD.+"
            ),
        );
        let aufbau = obj!(
            "ohmwerk" => 1,
            "bauteile" => Json::Liste(vec![
                obj!("id" => "VDD", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                obj!(
                    "id" => "VIN",
                    "modell" => "spannungsquelle",
                    "pins" => obj!("-" => "VDD.-"),
                    "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme")),
                    "signal" => obj!("art" => "puls", "u1" => 0.0, "u2" => 9.0, "td" => 1e-4, "tr" => 1e-6, "tf" => 1e-6, "pw" => 2e-4)
                ),
                obj!("id" => "RL", "modell" => "widerstand", "pins" => obj!("2" => "VDD.-"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                u1,
            ])
        );
        let op = aufruf("simulieren", &obj!("aufbau" => aufbau.clone(), "analyse" => obj!("art" => "op")).schreiben(), 0);
        assert_eq!(op.get("kern").text(), "0.3.0");
        assert_eq!(op.get("zustand").text(), "geloest");
        let ic = finde(op.get("bauteile"), "id", "U1");
        assert_eq!(ic.get("modellstufe").text(), "ersatzschaltung");
        assert_eq!(ic.get("elemente").liste().len(), 4);
        assert!(summe_pin_stroeme(ic).abs() < 1e-11, "CD4011UB OP Kirchhoff");

        let tr = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau.clone(),
                "analyse" => obj!("art" => "tran", "t_stop" => 4e-4, "t_schritt" => 1e-5, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            0,
        );
        assert_eq!(tr.get("zustand").text(), "geloest");
        assert!(!tr.get("stroeme").get("U1.3").liste().is_empty());
        assert!(!tr.get("elemente").get("U1/A.U_Y").liste().is_empty());
        assert!(tr.get("extreme").get("stroeme").get("U1.3").get("max").zahl().is_some());
        let uy_ext = tr.get("extreme").get("elemente").get("U1/A.U_Y");
        assert!(uy_ext.get("max").zahl().unwrap() > 8.5 && uy_ext.get("min").zahl().unwrap() < 0.2);
        // Kirchhoff in TRAN über alle 14 Pins am Anfang und Ende
        let n_p = tr.get("zeit").liste().len();
        for idx in [0usize, n_p / 2, n_p - 1] {
            let mut sum = 0.0;
            for pin in 1..=14 {
                sum += tr.get("stroeme").get(&format!("U1.{pin}")).liste()[idx].zahl().unwrap();
            }
            assert!(sum.abs() < 1e-9, "CD4011UB TRAN Kirchhoff bei idx={idx}: {sum:e}");
        }

        let dc = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau.clone(),
                "analyse" => obj!("art" => "dc", "quelle" => "VIN", "von" => 0.0, "bis" => 9.0, "schritt" => 4.5)
            )
            .schreiben(),
            0,
        );
        assert_eq!(dc.get("zustand").text(), "geloest");
        assert_eq!(dc.get("stroeme").get("U1.3").liste().len(), 3);
        assert_eq!(dc.get("elemente").get("U1/A.U_Y").liste().len(), 3);

        let mut aufb_ac = aufbau;
        let mut bts = aufb_ac.get("bauteile").liste().to_vec();
        for bt in &mut bts {
            if bt.get("id").text() == "VIN" {
                bt.set("werte", obj!("U" => obj!("wert" => 4.5, "quelle" => "annahme")));
                bt.set("signal", obj!("art" => "ac", "betrag" => 1.0, "phase_grad" => 0.0));
            }
        }
        aufb_ac.set("bauteile", bts);
        let ac = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufb_ac,
                "analyse" => obj!("art" => "ac", "quelle" => "VIN", "f_start" => 100.0, "f_stop" => 1000.0, "verlauf" => "linear", "punkte" => 3)
            )
            .schreiben(),
            0,
        );
        assert_eq!(ac.get("zustand").text(), "geloest");
        assert_eq!(ac.get("stroeme").get("U1.3").get("betrag").liste().len(), 3);
        assert_eq!(ac.get("elemente").get("U1/A.U_Y").get("betrag").liste().len(), 3);
    }

    // 2. CD4018B (zaehler) aus dem Katalog: Elementreihen U1/Z.U_Q1n, extreme und TRAN-Kirchhoff
    {
        let u1 = ic_aus_katalog(
            "U1",
            "cd4018b",
            obj!(
                "1" => "U1.5",
                "5" => "RL.1",
                "8" => "VDD.-",
                "10" => "VDD.-",
                "14" => "CLK.+",
                "15" => "VDD.-",
                "16" => "VDD.+"
            ),
        );
        let aufbau = obj!(
            "ohmwerk" => 1,
            "bauteile" => Json::Liste(vec![
                obj!("id" => "VDD", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                obj!(
                    "id" => "CLK",
                    "modell" => "spannungsquelle",
                    "pins" => obj!("-" => "VDD.-"),
                    "werte" => obj!("U" => obj!("wert" => 0.0, "quelle" => "annahme")),
                    "signal" => obj!("art" => "puls", "u1" => 0.0, "u2" => 9.0, "td" => 1e-4, "tr" => 1e-6, "tf" => 1e-6, "pw" => 1e-4, "per" => 4e-4)
                ),
                obj!("id" => "RL", "modell" => "widerstand", "pins" => obj!("2" => "VDD.-"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                u1,
            ])
        );
        let tr = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau,
                "analyse" => obj!("art" => "tran", "t_stop" => 1e-3, "t_schritt" => 2e-5, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            0,
        );
        assert_eq!(tr.get("zustand").text(), "geloest");
        let ext_q1 = tr.get("extreme").get("elemente").get("U1/Z.U_Q1n");
        assert!(ext_q1.get("max").zahl().unwrap() > 8.5 && ext_q1.get("min").zahl().unwrap() < 0.2);
        assert!(tr.get("extreme").get("stroeme").get("U1.5").get("min").zahl().is_some());
        let n_p = tr.get("zeit").liste().len();
        for idx in [0usize, n_p / 2, n_p - 1] {
            let mut sum = 0.0;
            for pin in 1..=16 {
                sum += tr.get("stroeme").get(&format!("U1.{pin}")).liste()[idx].zahl().unwrap();
            }
            assert!(sum.abs() < 1e-9, "CD4018B TRAN Kirchhoff bei idx={idx}: {sum:e}");
        }
    }

    // 3. NE555 (kippstufe + 3×5 kΩ) aus dem Katalog mit OFFENEM Pin 5 (CONT nur intern verbunden!):
    //    Prüft interne Verbindung @5 (2/3 VCC = 6 V), ehrlichen OP-Abbruch und sauberen tran-Anlauf bei start="arbeitspunkt".
    {
        let u1 = ic_aus_katalog(
            "U1",
            "ne555",
            obj!(
                "1" => "VCC.-",
                "2" => "C1.1",
                "3" => "RL.1",
                "4" => "VCC.+",
                "6" => "C1.1",
                "7" => "RA.2",
                "8" => "VCC.+"
            ),
        );
        let aufbau = obj!(
            "ohmwerk" => 1,
            "bauteile" => Json::Liste(vec![
                obj!("id" => "VCC", "modell" => "spannungsquelle", "werte" => obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"))),
                obj!("id" => "RA", "modell" => "widerstand", "pins" => obj!("1" => "VCC.+"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                obj!("id" => "RB", "modell" => "widerstand", "pins" => obj!("1" => "RA.2", "2" => "C1.1"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                obj!("id" => "C1", "modell" => "kondensator", "pins" => obj!("2" => "VCC.-"), "werte" => obj!("C" => obj!("wert" => 1e-6, "quelle" => "annahme"))),
                obj!("id" => "RL", "modell" => "widerstand", "pins" => obj!("2" => "VCC.-"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                u1,
            ])
        );
        let op = aufruf("simulieren", &obj!("aufbau" => aufbau.clone(), "analyse" => obj!("art" => "op")).schreiben(), 0);
        assert_eq!(op.get("zustand").text(), "nicht_konvergiert");
        assert!(op
            .get("pruefungen")
            .liste()
            .iter()
            .any(|p| p.get("text").text().contains("astabil") && p.get("text").text().contains("tran")));

        let tr = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau,
                "analyse" => obj!("art" => "tran", "t_stop" => 0.06, "t_schritt" => 2e-4, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            0,
        );
        assert_eq!(tr.get("zustand").text(), "geloest");
        assert!(
            tr.get("pruefungen").liste().iter().any(|p| {
                let txt = p.get("text").text();
                p.get("stufe").text() == "hinweis"
                    && txt.contains("astabil")
                    && txt.contains("Kondensatoren entladen")
                    && txt.contains("Kippstufen/Zähler")
            }),
            "Erwartet dokumentierten Einschalt-Hinweis inkl. Kippstufen/Zähler: {}",
            tr.get("pruefungen").schreiben()
        );
        // Pin 5 (CONT) ist auf dem Steckbrett offen, muss aber intern genau 2/3 VCC = 6 V halten!
        let n_cont = netz_von_pin(&tr, "U1", "5");
        let cont_ext = tr.get("extreme").get("netze").get(&n_cont);
        rel_gleich("NE555 CONT offen = 2/3 VCC", cont_ext.get("max").zahl().unwrap(), 6.0, 1e-3);
        // Elementreihe U1/FF.U_Q und extreme müssen die volle Schwingung zeigen
        let ff_ext = tr.get("extreme").get("elemente").get("U1/FF.U_Q");
        assert!(ff_ext.get("max").zahl().unwrap() > 7.8 && ff_ext.get("min").zahl().unwrap() < 0.2);
        assert!(tr.get("extreme").get("stroeme").get("U1.8").get("max").zahl().is_some());
        // Kirchhoff über alle 8 Pins im TRAN
        let n_p = tr.get("zeit").liste().len();
        for idx in [0usize, n_p / 2, n_p - 1] {
            let mut sum = 0.0;
            for pin in 1..=8 {
                sum += tr.get("stroeme").get(&format!("U1.{pin}")).liste()[idx].zahl().unwrap();
            }
            assert!(sum.abs() < 1e-8, "NE555 TRAN Kirchhoff bei idx={idx}: {sum:e}");
        }
    }
}

#[test]
fn m7_astabil_einschaltzustand_abblockkondensator_und_max_punkte() {
    let baue_ne555_aufbau = |r_i: Option<f64>, laenge_mm: Option<f64>, querschnitt_mm2: f64| -> Json {
        let mut vcc_werte = obj!("U" => obj!("wert" => 9.0, "quelle" => "annahme"));
        if let Some(ri) = r_i {
            vcc_werte.set("R_i", obj!("wert" => ri, "quelle" => "gemessen"));
        }
        let u1 = ic_aus_katalog(
            "U1",
            "ne555",
            obj!(
                "1" => "VCC.-",
                "2" => "C1.1",
                "3" => "N_OUT",
                "4" => "VCC.+",
                "6" => "C1.1",
                "7" => "RA.2",
                "8" => "VCC.+"
            ),
        );
        let mut leitung = obj!("id" => "L_C2", "von" => "VCC.+", "nach" => "C2.1");
        if let Some(l_mm) = laenge_mm {
            leitung.set("laenge_mm", l_mm);
            leitung.set("querschnitt_mm2", querschnitt_mm2);
        }
        obj!(
            "ohmwerk" => 1,
            "bauteile" => Json::Liste(vec![
                obj!("id" => "VCC", "modell" => "spannungsquelle", "werte" => vcc_werte),
                obj!("id" => "RA", "modell" => "widerstand", "pins" => obj!("1" => "VCC.+"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                obj!("id" => "RB", "modell" => "widerstand", "pins" => obj!("1" => "RA.2", "2" => "C1.1"), "werte" => obj!("R" => obj!("wert" => 10000.0, "quelle" => "annahme"))),
                obj!("id" => "C1", "modell" => "kondensator", "pins" => obj!("2" => "VCC.-"), "werte" => obj!("C" => obj!("wert" => 1e-4, "quelle" => "annahme"))),
                obj!("id" => "C2", "modell" => "kondensator", "pins" => obj!("2" => "VCC.-"), "werte" => obj!("C" => obj!("wert" => 1e-7, "quelle" => "annahme"))),
                u1,
            ]),
            "leitungen" => Json::Liste(vec![leitung])
        )
    };

    // Geschlossene Rechnung für NE555 bei 9 V, RA = RB = 10 kΩ, C1 = 100 µF
    let vcc = 9.0_f64;
    let ra = 10000.0_f64;
    let rb = 10000.0_f64;
    let c1 = 1e-4_f64;
    let r_disch = 0.15 / 0.008;
    let u_h = (2.0 / 3.0) * vcc;
    let u_l = (1.0 / 3.0) * vcc;
    let i_net = 5e-7 - 3e-8;
    let g_off = 2e-8 / 15.0;
    let ra_eff = 1.0 / (1.0 / ra + g_off);
    let r_lade = ra_eff + rb;
    let u_th_h = (vcc * ra_eff) / ra + i_net * r_lade;
    let r_th_d = (ra * r_disch) / (ra + r_disch);
    let r_ent = rb + r_th_d;
    let u_th_l = (vcc * r_disch) / (ra + r_disch) + i_net * r_ent;
    let t_erst_soll = r_lade * c1 * (u_th_h / (u_th_h - u_h)).ln();
    let t_h_soll = r_lade * c1 * ((u_th_h - u_l) / (u_th_h - u_h)).ln();
    let t_l_soll = r_ent * c1 * ((u_h - u_th_l) / (u_l - u_th_l)).ln();

    // Geschlossener Batteriestrom bei t = 0 (Q = high, U_C1 = 0 V, U_C2 = 9 V, I_C2 = 0):
    // I_ruhe_high (2 mA) + I_teiler (9 V / 15 kΩ = 0,6 mA) + I_RST_high (0,1 mA) + I_TRIG (0,5 µA) + I_RA (≈ 0,45 mA)
    let i_ra_0 = vcc / (ra + 1.0 / (1.0 / rb + g_off));
    let i_b1_t0_soll = 0.002 + vcc / 15000.0 + 0.0001 + 5e-7 + i_ra_0;

    // A) Ideale Quelle (kein R_i) + Abblockkondensator C2 über reale 50-mm-Leitung (4,36 mΩ) und auch ideale 0-Ω-Leitung:
    //    C2 startet vorgeladen (kein kA-Stromstoß und keine singuläre Matrix!), C1 startet entladen (t_erst stimmt!)
    for l_opt in [Some(50.0_f64), None] {
        let aufbau = baue_ne555_aufbau(None, l_opt, 0.205);
        let tr_kurz = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau.clone(),
                "analyse" => obj!("art" => "tran", "t_stop" => 0.02, "t_schritt" => 5e-5, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            0,
        );
        assert_eq!(tr_kurz.get("zustand").text(), "geloest");
        assert!(
            tr_kurz.get("pruefungen").liste().iter().any(|p| {
                let txt = p.get("text").text();
                p.get("stufe").text() == "hinweis" && txt.contains("C2") && txt.contains("vorgeladen")
            }),
            "Hinweis muss vorgeladenen Abblockkondensator C2 nennen: {}",
            tr_kurz.get("pruefungen").schreiben()
        );
        let i_vcc_0 = tr_kurz.get("stroeme").get("VCC").liste()[0].zahl().unwrap();
        let i_c2_0 = tr_kurz.get("stroeme").get("C2").liste()[0].zahl().unwrap();
        let i_vcc_max = tr_kurz.get("extreme").get("stroeme").get("VCC").get("max").zahl().unwrap();
        rel_gleich("NE555 I(VCC, t=0) ohne R_i", i_vcc_0, i_b1_t0_soll, 1e-3);
        assert!(i_c2_0.abs() < 1e-6, "I(C2, t=0) muss 0 A sein, war {i_c2_0:e} A");
        assert!(
            i_vcc_max <= i_b1_t0_soll * 1.005,
            "Keine Einschaltspitze über Ruhe-/Ladestrom erlaubt: max={i_vcc_max} A vs Soll={i_b1_t0_soll} A"
        );

        if l_opt.is_some() {
            // Langer Lauf: t_erst, t_L, t_H exakt wie bisher und extreme.VCC.max bleibt im mA-Bereich (< 5 mA)
            let tr_lang = aufruf(
                "simulieren",
                &obj!(
                    "aufbau" => aufbau,
                    "analyse" => obj!("art" => "tran", "t_stop" => 7.5, "t_schritt" => 0.005, "verfahren" => "trapez", "start" => "arbeitspunkt")
                )
                .schreiben(),
                0,
            );
            assert_eq!(tr_lang.get("zustand").text(), "geloest");
            // Im langen Lauf: bei t = 0 exakt Ruhe-/Ladestrom, C2 ohne Einschaltspitze, Schalt-Querstrom < 0,5 A erst an einer Flanke (t > 2 s)
            let i_vcc_0_lang = tr_lang.get("stroeme").get("VCC").liste()[0].zahl().unwrap();
            rel_gleich("NE555 I(VCC, t=0) im 7,5-s-Lauf", i_vcc_0_lang, i_b1_t0_soll, 1e-3);
            let c2_ext = tr_lang.get("extreme").get("stroeme").get("C2");
            assert!(
                c2_ext.get("max").zahl().unwrap().abs() < 1e-6 && c2_ext.get("min").zahl().unwrap().abs() < 1e-6,
                "C2 darf im 7,5-s-Lauf keine Einschaltspitze zeigen: {}",
                c2_ext.schreiben()
            );
            let vcc_ext = tr_lang.get("extreme").get("stroeme").get("VCC");
            assert!(
                vcc_ext.get("max").zahl().unwrap() < 0.5 && vcc_ext.get("t_max").zahl().unwrap() > 2.0,
                "Kein Einschaltstoß bei t=0 erlaubt (nur Schalt-Querstrom an Flanke > 2 s): {}",
                vcc_ext.schreiben()
            );
            let n_out = netz_von_pin(&tr_lang, "U1", "3");
            let z = tr_lang.get("zeit").liste();
            let u_out = tr_lang.get("netze").get(&n_out).liste();
            let fallend = alle_kreuzungen(z, u_out, 4.0, false);
            let steigend = alle_kreuzungen(z, u_out, 4.0, true);
            assert!(fallend.len() >= 2 && steigend.len() >= 2, "zu wenige Flanken");
            rel_gleich("NE555 t_erst", fallend[0], t_erst_soll, 5e-3);
            rel_gleich("NE555 t_L", steigend[0] - fallend[0], t_l_soll, 5e-3);
            rel_gleich("NE555 t_H", fallend[1] - steigend[0], t_h_soll, 5e-3);
        }
    }

    // B) Quelle MIT bekanntem R_i = 2,0 Ω und Kupferleitung (500 mm, 0,05 mm² => R_L = 0,5 / (56 * 0,05) = 0,178571 Ω):
    //    Einschaltspitze U / (R_i + R_L) ist bestimmbar und wird gerechnet!
    {
        let r_i = 2.0_f64;
        let r_l = 0.5_f64 / (56.0 * 0.05);
        let aufbau = baue_ne555_aufbau(Some(r_i), Some(500.0), 0.05);
        let tr_ri = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau,
                "analyse" => obj!("art" => "tran", "t_stop" => 0.02, "t_schritt" => 5e-5, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            0,
        );
        assert_eq!(tr_ri.get("zustand").text(), "geloest");
        assert!(
            !tr_ri
                .get("pruefungen")
                .liste()
                .iter()
                .any(|p| p.get("text").text().contains("vorgeladen")),
            "Mit bekanntem R_i darf C2 nicht automatisch vorgeladen werden: {}",
            tr_ri.get("pruefungen").schreiben()
        );
        let i_spitze_soll = vcc / (r_i + r_l);
        let i_vcc_0 = tr_ri.get("stroeme").get("VCC").liste()[0].zahl().unwrap();
        let i_c2_0 = tr_ri.get("stroeme").get("C2").liste()[0].zahl().unwrap();
        let i_vcc_max = tr_ri.get("extreme").get("stroeme").get("VCC").get("max").zahl().unwrap();
        rel_gleich("Mit R_i: I(C2, t=0) = U / (R_i + R_L)", i_c2_0, i_spitze_soll, 2e-3);
        rel_gleich("Mit R_i: I(VCC, t=0) ≈ U / (R_i + R_L)", i_vcc_0, i_spitze_soll, 2e-3);
        rel_gleich("Mit R_i: extreme.VCC.max", i_vcc_max, i_spitze_soll, 2e-3);
    }

    // C) max_punkte-Grenze bei t_stop = 10 s, t_schritt = 5e-5 s (200 001 Ausgabepunkte):
    //    Klare Meldung mit konkretem Vorschlag für t_schritt; Lauf mit Vorschlag (1 ms) gelingt!
    {
        let aufbau = baue_ne555_aufbau(None, Some(50.0), 0.205);
        let err = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau.clone(),
                "analyse" => obj!("art" => "tran", "t_stop" => 10.0, "t_schritt" => 5e-5, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            2,
        );
        assert_eq!(err.get("ok"), &Json::Bool(false));
        let msg = err.get("fehler").text();
        assert!(
            msg.contains("200001") && msg.contains("max_punkte (20000)") && msg.contains("t_schritt >= 1 ms"),
            "Erwartet klare max_punkte-Meldung mit t_schritt-Vorschlag, war: {msg}"
        );

        // Mit genau dem vorgeschlagenen t_schritt = 1 ms über 10 s gelingt der Lauf (10 001 Punkte, ≥ 4 Perioden)
        let ok10 = aufruf(
            "simulieren",
            &obj!(
                "aufbau" => aufbau,
                "analyse" => obj!("art" => "tran", "t_stop" => 10.0, "t_schritt" => 1e-3, "verfahren" => "trapez", "start" => "arbeitspunkt")
            )
            .schreiben(),
            0,
        );
        assert_eq!(ok10.get("zustand").text(), "geloest");
        assert_eq!(ok10.get("zeit").liste().len(), 10001);
    }
}



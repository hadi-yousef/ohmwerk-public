// Vergleichstests gegen ngspice (RECHENWERK.md Abschnitt 9).
// Sucht ngspice über OHMWERK_NGSPICE, /opt/homebrew/bin/ngspice, /usr/local/bin/ngspice oder PATH.
// Ohne ngspice wird jeder Test übersprungen und dies im Testprotokoll gemeldet.

#[path = "../src/json.rs"]
#[allow(dead_code)]
mod json;

use json::{obj, Json};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

fn finde_ngspice() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("OHMWERK_NGSPICE") {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return Some(pb);
        }
    }
    for kandidat in [
        "/opt/homebrew/bin/ngspice",
        "/usr/local/bin/ngspice",
        "/usr/bin/ngspice",
    ] {
        let pb = PathBuf::from(kandidat);
        if pb.is_file() {
            return Some(pb);
        }
    }
    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let pb = dir.join("ngspice");
            if pb.is_file() {
                return Some(pb);
            }
        }
    }
    None
}

fn ohmwerk_simulieren(eingabe: &str) -> Json {
    let mut kind = Command::new(env!("CARGO_BIN_EXE_ohmwerk-kern"))
        .arg("simulieren")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("ohmwerk-kern konnte nicht gestartet werden");
    kind.stdin
        .take()
        .unwrap()
        .write_all(eingabe.as_bytes())
        .unwrap();
    let aus = kind.wait_with_output().unwrap();
    let stdout = String::from_utf8(aus.stdout).unwrap();
    let stderr = String::from_utf8(aus.stderr).unwrap();
    assert_eq!(
        aus.status.code(),
        Some(0),
        "ohmwerk-kern Fehler: stderr={stderr} stdout={stdout}"
    );
    json::lesen(&stdout).unwrap()
}

fn ngspice_ausfuehren(
    ngspice: &Path,
    name: &str,
    netzliste_vorlage: &str,
) -> Vec<Vec<f64>> {
    let pid = std::process::id();
    let dir = std::env::temp_dir();
    let cir_pfad = dir.join(format!("ohmwerk_ngspice_{name}_{pid}.cir"));
    let dat_pfad = dir.join(format!("ohmwerk_ngspice_{name}_{pid}.txt"));
    let _ = std::fs::remove_file(&dat_pfad);

    let netzliste = netzliste_vorlage.replace("{{OUT}}", dat_pfad.to_str().unwrap());
    std::fs::write(&cir_pfad, &netzliste).unwrap();

    let aus = Command::new(ngspice)
        .arg("-b")
        .arg(&cir_pfad)
        .output()
        .expect("ngspice konnte nicht gestartet werden");

    let roh = std::fs::read_to_string(&dat_pfad).unwrap_or_default();
    let _ = std::fs::remove_file(&cir_pfad);
    let _ = std::fs::remove_file(&dat_pfad);

    assert!(
        aus.status.success() && !roh.trim().is_empty(),
        "ngspice fehlgeschlagen ({}): stdout={} stderr={}",
        name,
        String::from_utf8_lossy(&aus.stdout),
        String::from_utf8_lossy(&aus.stderr)
    );

    let mut zeilen = vec![];
    for zeile in roh.lines() {
        let z = zeile.trim();
        if z.is_empty() {
            continue;
        }
        let werte: Vec<f64> = z
            .split_whitespace()
            .filter_map(|s| s.parse::<f64>().ok())
            .collect();
        if werte.len() >= 2 {
            zeilen.push(werte);
        }
    }
    assert!(zeilen.len() >= 10, "Zu wenige Datenzeilen von ngspice ({name}): {}", zeilen.len());
    zeilen
}

/// Lineare Interpolation einer (t, y)-Kurve auf ein Ziel-Zeitraster.
fn interpoliere_auf_raster(t_ref: &[f64], y_ref: &[f64], t_ziel: &[f64]) -> Vec<f64> {
    let mut erg = Vec::with_capacity(t_ziel.len());
    let mut j = 0usize;
    for &t in t_ziel {
        while j + 2 < t_ref.len() && t_ref[j + 1] < t {
            j += 1;
        }
        if t <= t_ref[0] {
            erg.push(y_ref[0]);
        } else if t >= *t_ref.last().unwrap() {
            erg.push(*y_ref.last().unwrap());
        } else {
            let dt = t_ref[j + 1] - t_ref[j];
            let alpha = if dt.abs() > 1e-30 {
                ((t - t_ref[j]) / dt).clamp(0.0, 1.0)
            } else {
                0.0
            };
            erg.push(y_ref[j] + alpha * (y_ref[j + 1] - y_ref[j]));
        }
    }
    erg
}

fn netz_von_pin(res: &Json, bauteil_id: &str, pin: &str) -> String {
    res.get("bauteile")
        .liste()
        .iter()
        .find(|b| b.get("id").text() == bauteil_id)
        .unwrap()
        .get("pins")
        .get(pin)
        .text()
        .to_string()
}

/// Prüft |ohm - ng| <= max(rel_tol * |ng|, abs_tol) auf dem gemeinsamen Zeitraster
/// und gibt (max_abs_v, max_rel) zurück.
fn vergleiche_kurve(
    name: &str,
    t_raster: &[f64],
    y_ohm: &[f64],
    y_ng: &[f64],
    rel_tol: f64,
    abs_tol: f64,
) -> (f64, f64) {
    assert_eq!(y_ohm.len(), y_ng.len());
    let mut max_abs = 0.0_f64;
    let mut max_rel = 0.0_f64;
    let mut max_t = 0.0_f64;
    let mut max_pair = (0.0_f64, 0.0_f64);
    let mut schlimmster_quotient = 0.0_f64;
    let mut schlimmster_punkt = (0.0_f64, 0.0_f64, 0.0_f64, 0.0_f64);

    for i in 0..t_raster.len() {
        let diff = (y_ohm[i] - y_ng[i]).abs();
        let schranke = (rel_tol * y_ng[i].abs()).max(abs_tol);
        if diff > max_abs {
            max_abs = diff;
            max_t = t_raster[i];
            max_pair = (y_ohm[i], y_ng[i]);
        }
        if y_ng[i].abs() > abs_tol {
            max_rel = max_rel.max(diff / y_ng[i].abs());
        }
        let q = diff / schranke;
        if q > schlimmster_quotient {
            schlimmster_quotient = q;
            schlimmster_punkt = (t_raster[i], y_ohm[i], y_ng[i], schranke);
        }
    }

    eprintln!(
        "ngspice-Vergleich [{name}]: max_abs = {:.6} mV (bei t = {:.6} s: ohm={:.6}, ng={:.6}), max_rel = {:.3e}",
        max_abs * 1e3,
        max_t,
        max_pair.0,
        max_pair.1,
        max_rel
    );
    assert!(
        schlimmster_quotient <= 1.0,
        "ngspice-Abweichung zu groß [{name}] bei t = {:.6} s: ohm = {:.6} V, ngspice = {:.6} V, diff = {:.6} mV > Grenze {:.6} mV",
        schlimmster_punkt.0,
        schlimmster_punkt.1,
        schlimmster_punkt.2,
        (schlimmster_punkt.1 - schlimmster_punkt.2).abs() * 1e3,
        schlimmster_punkt.3 * 1e3
    );
    (max_abs, max_rel)
}

#[test]
fn ngspice_vergleich_einweggleichrichter() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden (OHMWERK_NGSPICE oder Suchpfad) – Einweggleichrichter übersprungen.");
        return;
    };

    let mut eing = json::lesen(&std::fs::read_to_string("tests/sim/einweggleichrichter.json").unwrap()).unwrap();
    let mut an = eing.get("analyse").clone();
    an.set("t_max", 2e-5);
    eing.set("analyse", an);
    eing.set(
        "optionen",
        obj!(
            "reltol" => 1e-4,
            "vntol" => 1e-6,
            "abstol" => 1e-12,
            "gmin" => 1e-12,
            "temperatur_c" => 27.0
        ),
    );
    let res = ohmwerk_simulieren(&eing.schreiben());
    assert_eq!(res.get("zustand").text(), "geloest");
    let netz_out = netz_von_pin(&res, "C1", "1");
    let t_ohm: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let v_ohm: Vec<f64> = res.get("netze").get(&netz_out).liste().iter().map(|v| v.zahl().unwrap()).collect();

    let cir = "\
Einweggleichrichter Vergleich
V1 in 0 SIN(0 10 50 0 0 0)
D1 in out DTEST
.model DTEST D(IS=1e-14 N=1 RS=0.5 CJO=10p VJ=0.7 M=0.5 FC=0.5 TT=5n)
C1 out 0 1000u
R1 out 0 1000
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-4 abstol=1e-12 vntol=1e-6 method=trap
.control
tran 100u 0.12 0 20u
set wr_singlescale
wrdata {{OUT}} v(out)
.endc
.end
";
    let ng = ngspice_ausfuehren(&ngspice, "einweggleichrichter", cir);
    let t_ng: Vec<f64> = ng.iter().map(|r| r[0]).collect();
    let v_ng_roh: Vec<f64> = ng.iter().map(|r| r[1]).collect();
    let v_ng = interpoliere_auf_raster(&t_ng, &v_ng_roh, &t_ohm);

    vergleiche_kurve("Einweggleichrichter u_C(t)", &t_ohm, &v_ohm, &v_ng, 1e-3, 1e-3);
}

#[test]
fn ngspice_vergleich_transistorverstaerker_zeitbereich() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden (OHMWERK_NGSPICE oder Suchpfad) – Transistorverstärker übersprungen.");
        return;
    };

    let eing = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "VCC", "modell": "spannungsquelle", "werte": {"U": {"wert": 12, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "VIN", "modell": "spannungsquelle", "pins": {"-": "VCC.-"},
                 "werte": {"U": {"wert": 0, "quelle": "annahme", "hinweis": "Prüfwert"}},
                 "signal": {"art": "sinus", "u0": 0, "ua": 0.05, "f": 1000, "td": 0, "theta": 0, "phase_grad": 0}},
                {"id": "CIN", "modell": "kondensator", "pins": {"1": "VIN.+"},
                 "werte": {"C": {"wert": 10e-6, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "VCC.+", "2": "CIN.2"},
                 "werte": {"R": {"wert": 47000, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "R2", "modell": "widerstand", "pins": {"1": "CIN.2", "2": "VCC.-"},
                 "werte": {"R": {"wert": 10000, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "RC", "modell": "widerstand", "pins": {"1": "VCC.+"},
                 "werte": {"R": {"wert": 2200, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "RE", "modell": "widerstand", "pins": {"2": "VCC.-"},
                 "werte": {"R": {"wert": 470, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "CE", "modell": "kondensator", "pins": {"1": "RE.1", "2": "VCC.-"},
                 "werte": {"C": {"wert": 100e-6, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "Q1", "modell": "npn", "pins": {"B": "CIN.2", "C": "RC.2", "E": "RE.1"},
                 "werte": {
                    "IS": {"wert": 1e-14, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "BF": {"wert": 150, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "BR": {"wert": 1, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "NF": {"wert": 1, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "NR": {"wert": 1, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "VAF": {"wert": 100, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "RB": {"wert": 10, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "RC": {"wert": 1, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "RE": {"wert": 0.5, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "CJE": {"wert": 15e-12, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "VJE": {"wert": 0.75, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "MJE": {"wert": 0.33, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "CJC": {"wert": 5e-12, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "VJC": {"wert": 0.75, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "MJC": {"wert": 0.33, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "TF": {"wert": 0.3e-9, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "TR": {"wert": 10e-9, "quelle": "annahme", "hinweis": "Prüfwert"}
                 }}
            ]
        },
        "analyse": {"art": "tran", "t_stop": 0.003, "t_schritt": 5e-6, "t_max": 1e-6, "verfahren": "trapez"},
        "optionen": {"reltol": 1e-5, "vntol": 1e-6, "abstol": 1e-12, "gmin": 1e-12, "temperatur_c": 27}
    }"#;

    let res = ohmwerk_simulieren(eing);
    assert_eq!(res.get("zustand").text(), "geloest");
    let netz_c = netz_von_pin(&res, "Q1", "C");
    let netz_b = netz_von_pin(&res, "Q1", "B");
    let netz_e = netz_von_pin(&res, "Q1", "E");
    let t_ohm: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let vc_ohm: Vec<f64> = res.get("netze").get(&netz_c).liste().iter().map(|v| v.zahl().unwrap()).collect();
    let vb_ohm: Vec<f64> = res.get("netze").get(&netz_b).liste().iter().map(|v| v.zahl().unwrap()).collect();
    let ve_ohm: Vec<f64> = res.get("netze").get(&netz_e).liste().iter().map(|v| v.zahl().unwrap()).collect();

    let cir = "\
BJT-Verstaerker Emitterschaltung Vergleich
VCC vcc 0 12
VIN in 0 SIN(0 0.05 1000 0 0 0)
CIN in b 10u
R1 vcc b 47k
R2 b 0 10k
RC vcc c 2.2k
RE e 0 470
CE e 0 100u
Q1 c b e QTEST
.model QTEST NPN(IS=1e-14 BF=150 BR=1 NF=1 NR=1 VAF=100 RB=10 RC=1 RE=0.5 CJE=15p VJE=0.75 MJE=0.33 CJC=5p VJC=0.75 MJC=0.33 TF=0.3n TR=10n FC=0.5)
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-5 abstol=1e-12 vntol=1e-6 method=trap
.control
tran 5u 3m 0 1u
set wr_singlescale
wrdata {{OUT}} v(c) v(b) v(e)
.endc
.end
";
    let ng = ngspice_ausfuehren(&ngspice, "bjt_verstaerker", cir);
    let t_ng: Vec<f64> = ng.iter().map(|r| r[0]).collect();
    let vc_ng = interpoliere_auf_raster(&t_ng, &ng.iter().map(|r| r[1]).collect::<Vec<_>>(), &t_ohm);
    let vb_ng = interpoliere_auf_raster(&t_ng, &ng.iter().map(|r| r[2]).collect::<Vec<_>>(), &t_ohm);
    let ve_ng = interpoliere_auf_raster(&t_ng, &ng.iter().map(|r| r[3]).collect::<Vec<_>>(), &t_ohm);

    vergleiche_kurve("BJT-Verstärker u_C(t)", &t_ohm, &vc_ohm, &vc_ng, 1e-3, 1e-3);
    vergleiche_kurve("BJT-Verstärker u_B(t)", &t_ohm, &vb_ohm, &vb_ng, 1e-3, 1e-3);
    vergleiche_kurve("BJT-Verstärker u_E(t)", &t_ohm, &ve_ohm, &ve_ng, 1e-3, 1e-3);
}

#[test]
fn ngspice_vergleich_opv_schaltung_zeitbereich() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden (OHMWERK_NGSPICE oder Suchpfad) – OPV-Schaltung übersprungen.");
        return;
    };

    let eing = r#"{
        "aufbau": {
            "ohmwerk": 1,
            "bauteile": [
                {"id": "VIN", "modell": "spannungsquelle",
                 "werte": {"U": {"wert": 0, "quelle": "annahme", "hinweis": "Prüfwert"}},
                 "signal": {"art": "puls", "u1": 0, "u2": -0.8, "td": 1e-6, "tr": 1e-7, "tf": 1e-7, "pw": 1e-4, "per": 2e-4}},
                {"id": "VP", "modell": "spannungsquelle", "pins": {"-": "VIN.-"},
                 "werte": {"U": {"wert": 15, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "VM", "modell": "spannungsquelle", "pins": {"+": "VIN.-"},
                 "werte": {"U": {"wert": 15, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "R1", "modell": "widerstand", "pins": {"1": "VIN.+"},
                 "werte": {"R": {"wert": 1000, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "R2", "modell": "widerstand", "pins": {"1": "R1.2"},
                 "werte": {"R": {"wert": 10000, "quelle": "annahme", "hinweis": "Prüfwert"}}},
                {"id": "U1", "modell": "opv",
                 "pins": {"+": "VIN.-", "-": "R1.2", "aus": "R2.2", "V+": "VP.+", "V-": "VM.-"},
                 "werte": {
                    "A_OL": {"wert": 100000, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "GBW": {"wert": 1000000, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "SR": {"wert": 500000, "quelle": "annahme", "hinweis": "Prüfwert"},
                    "R_aus": {"wert": 50, "quelle": "annahme", "hinweis": "Prüfwert"}
                 }}
            ]
        },
        "analyse": {"art": "tran", "t_stop": 40e-6, "t_schritt": 0.2e-6, "t_max": 0.2e-6, "verfahren": "trapez"},
        "optionen": {"reltol": 1e-4, "vntol": 1e-6, "abstol": 1e-12, "gmin": 1e-12, "temperatur_c": 27}
    }"#;

    let res = ohmwerk_simulieren(eing);
    assert_eq!(res.get("zustand").text(), "geloest");
    let netz_out = netz_von_pin(&res, "U1", "aus");
    let netz_inv = netz_von_pin(&res, "U1", "-");
    let t_ohm: Vec<f64> = res.get("zeit").liste().iter().map(|v| v.zahl().unwrap()).collect();
    let vout_ohm: Vec<f64> = res.get("netze").get(&netz_out).liste().iter().map(|v| v.zahl().unwrap()).collect();
    let vinv_ohm: Vec<f64> = res.get("netze").get(&netz_inv).liste().iter().map(|v| v.zahl().unwrap()).collect();

    let cir = "\
Invertierender OPV mit Pol und Slew-Rate Vergleich
VIN in 0 PULSE(0 -0.8 1u 100n 100n 100u 200u)
R1 in inv 1k
R2 inv out 10k
B1 0 vp I = 5e-4 * tanh((0 - v(inv)) / 0.07957747154594767)
RP vp 0 15915494.309189533
CP vp 0 1n
E1 out_i 0 vp 0 1
ROUT out_i out 50
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-4 abstol=1e-12 vntol=1e-6 method=trap
.control
tran 0.2u 40u 0 0.2u
set wr_singlescale
wrdata {{OUT}} v(out) v(inv)
.endc
.end
";
    let ng = ngspice_ausfuehren(&ngspice, "opv_invertierend", cir);
    let t_ng: Vec<f64> = ng.iter().map(|r| r[0]).collect();
    let vout_ng = interpoliere_auf_raster(&t_ng, &ng.iter().map(|r| r[1]).collect::<Vec<_>>(), &t_ohm);
    let vinv_ng = interpoliere_auf_raster(&t_ng, &ng.iter().map(|r| r[2]).collect::<Vec<_>>(), &t_ohm);

    vergleiche_kurve("OPV-Schaltung u_aus(t)", &t_ohm, &vout_ohm, &vout_ng, 1e-3, 1e-3);
    vergleiche_kurve("OPV-Schaltung u_inv(t)", &t_ohm, &vinv_ohm, &vinv_ng, 1e-3, 1e-3);
}

fn ngspice_op_werte(ngspice: &Path, name: &str, netzliste: &str) -> std::collections::HashMap<String, f64> {
    let pid = std::process::id();
    let dir = std::env::temp_dir();
    let cir_pfad = dir.join(format!("ohmwerk_ngspice_op_{name}_{pid}.cir"));
    std::fs::write(&cir_pfad, netzliste).unwrap();
    let aus = Command::new(ngspice)
        .arg("-b")
        .arg(&cir_pfad)
        .output()
        .expect("ngspice konnte nicht gestartet werden");
    let _ = std::fs::remove_file(&cir_pfad);
    let stdout = String::from_utf8_lossy(&aus.stdout);
    assert!(
        aus.status.success(),
        "ngspice op fehlgeschlagen ({name}): stdout={stdout} stderr={}",
        String::from_utf8_lossy(&aus.stderr)
    );
    let mut map = std::collections::HashMap::new();
    for zeile in stdout.lines() {
        if let Some((links, rechts)) = zeile.split_once('=') {
            let k = links.trim();
            if let Ok(v) = rechts.trim().split_whitespace().next().unwrap_or("").parse::<f64>() {
                map.insert(k.to_string(), v);
            }
        }
    }
    map
}

fn groesse_bt(res: &Json, bt_id: &str, name: &str) -> f64 {
    for bt in res.get("bauteile").liste() {
        if bt.get("id").text() == bt_id {
            for g in bt.get("groessen").liste() {
                if g.get("name").text() == name {
                    return g.get("wert").zahl().unwrap();
                }
            }
        }
    }
    panic!("Größe {bt_id}.{name} nicht gefunden");
}

fn vergleiche_skalar(name: &str, ohm: f64, ng: f64, rel_tol: f64, abs_tol: f64) {
    let tol = rel_tol * ohm.abs().max(ng.abs()) + abs_tol;
    assert!(
        (ohm - ng).abs() <= tol,
        "{name}: Ohmwerk={ohm:.9} vs ngspice={ng:.9} (Diff={:.3e}, Tol={tol:.3e})",
        (ohm - ng).abs()
    );
}

#[test]
fn ngspice_vergleich_uln2003a_darlington() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden – ULN2003A übersprungen.");
        return;
    };
    let text = std::fs::read_to_string("tests/sim/ic-uln2003a-darlington.json").unwrap();
    let res = ohmwerk_simulieren(&text);
    assert_eq!(res.get("zustand").text(), "geloest");

    let cir = "\
ULN2003A Darlington Kanal 1 und Kanal 3 Vergleich
.model Q1MOD NPN(IS=2e-15 BF=100 BR=2 RC=2.0 CJE=1.5e-11)
.model Q2MOD NPN(IS=2e-14 BF=100 BR=2 RC=1.0 RE=0.95 IKF=0.8)
.model DCLAMP D(IS=1e-12 N=1.2 RS=2.5)
VIN in1 0 3.85
VB2 v9 0 9.0
* Kanal 1: Last 81 Ohm an 9 V
Rb1 in1 b1_1 2.7k
Rbe1_1 b1_1 b2_1 7.2k
Rbe2_1 b2_1 0 3.0k
Q1_1 c1 b1_1 b2_1 Q1MOD
Q2_1 c1 b2_1 0 Q2MOD
D1 c1 v9 DCLAMP
RL1 v9 c1 81
* Kanal 3: offener Ausgang (Fig. 6-4 Eingangsstrom)
VIN3 in3 0 3.85
Rb3 in3 b1_3 2.7k
Rbe1_3 b1_3 b2_3 7.2k
Rbe2_3 b2_3 0 3.0k
Q1_3 c3 b1_3 b2_3 Q1MOD
Q2_3 c3 b2_3 0 Q2MOD
D3 c3 v9 DCLAMP
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-6 abstol=1e-12 vntol=1e-6
.control
op
let vce1 = v(c1)
let ic1 = (v(v9) - v(c1)) / 81
let ii1 = -i(VIN)
let ii3 = -i(VIN3)
print vce1 ic1 ii1 ii3
.endc
.end
";
    let ng = ngspice_op_werte(&ngspice, "uln2003a", cir);
    let vce1_ohm = 9.0 - groesse_bt(&res, "RL1", "U");
    let ic1_ohm = groesse_bt(&res, "RL1", "I");
    let ii1_ohm = groesse_bt(&res, "U1", "I_1");
    let ii3_ohm = groesse_bt(&res, "U1", "I_3");

    vergleiche_skalar("ULN2003A V_CE(sat)", vce1_ohm, ng["vce1"], 1e-3, 1e-4);
    vergleiche_skalar("ULN2003A I_C", ic1_ohm, ng["ic1"], 1e-3, 1e-5);
    vergleiche_skalar("ULN2003A I_in1 (Last)", ii1_ohm, ng["ii1"], 1e-3, 1e-6);
    vergleiche_skalar("ULN2003A I_in3 (offen)", ii3_ohm, ng["ii3"], 1e-3, 1e-6);
}

#[test]
fn ngspice_vergleich_pc817_optokoppler() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden – PC817 übersprungen.");
        return;
    };
    let text = std::fs::read_to_string("tests/sim/ic-pc817-optokoppler.json").unwrap();
    let res = ohmwerk_simulieren(&text);
    assert_eq!(res.get("zustand").text(), "geloest");

    let u_k = 0.1 / 0.2_f64.atanh();
    let cir = format!("\
PC817 Optokoppler Vergleich
.model DLED D(IS=8.36689e-14 N=1.75828 RS=3.39409)
VB1 v5 0 5.0
R1 v5 a 770
D1 a ks DLED
Vs ks 0 0
VB2 v9 0 9.0
R2 v9 c 1000
Bc c 0 I = 1.1 * (i(Vs) > 0 ? i(Vs) : 0) * tanh(v(c) / {u_k:.12})
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-6 abstol=1e-12 vntol=1e-6
.control
op
let if_led = i(Vs)
let u_ak = v(a)
let ic_out = (v(v9) - v(c)) / 1000
let u_ce = v(c)
print if_led u_ak ic_out u_ce
.endc
.end
");
    let ng = ngspice_op_werte(&ngspice, "pc817", &cir);
    let if_ohm = groesse_bt(&res, "U1", "I_1");
    let ic_ohm = groesse_bt(&res, "U1", "I_4");
    let uce_ohm = 9.0 - groesse_bt(&res, "R2", "U");
    vergleiche_skalar("PC817 I_F", if_ohm, ng["if_led"], 1e-4, 1e-7);
    vergleiche_skalar("PC817 I_C", ic_ohm, ng["ic_out"], 1e-4, 1e-7);
    vergleiche_skalar("PC817 U_CE", uce_ohm, ng["u_ce"], 1e-4, 1e-5);
}

#[test]
fn ngspice_vergleich_lm386_makromodell() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden – LM386 übersprungen.");
        return;
    };
    let text = std::fs::read_to_string("tests/sim/ic-lm386-verstaerkung.json").unwrap();
    let res = ohmwerk_simulieren(&text);
    assert_eq!(res.get("zustand").text(), "geloest");

    // Identisches Makromodell in ngspice (TI SNAS545D Widerstände + 2 OPV-Stufen)
    let cir = "\
LM386 Makromodell Vergleich (Verstaerkung 20 bei offenen Pins 1/8)
VB1 vs 0 6.0
VIN p3 0 0.05
Rin_m 0 0 50k
Rin_p p3 0 50k
Rbo vs p7 15k
Rbu p7 0 15k
Rd1 p7 sp 50Meg
Rd2 0 sp 50Meg
Rd3 p3 sm 50Meg
Rd4 drv sm 50Meg
Ediff drv 0 sp sm 1e6
Rg1 p1 p8 1.35k
Rg2 p8 drv 150
Rf p5 p1 30k
Eout out_i 0 p7 p1 1e5
Rout out_i p5 1.0
RL p5 0 1Meg
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-6 abstol=1e-12 vntol=1e-6
.control
op
let u_out = v(p5)
let u_p7 = v(p7)
let u_p1 = v(p1)
let u_p8 = v(p8)
print u_out u_p7 u_p1 u_p8
.endc
.end
";
    let ng = ngspice_op_werte(&ngspice, "lm386", cir);
    let u5_ohm = groesse_bt(&res, "RL", "U");
    vergleiche_skalar("LM386 V_out (50 mV -> 4,0 V)", u5_ohm, ng["u_out"], 1e-3, 1e-4);
}

#[test]
fn ngspice_vergleich_lm358_und_ne5532() {
    let Some(ngspice) = finde_ngspice() else {
        eprintln!("sim_ngspice: ngspice nicht gefunden – LM358/NE5532 übersprungen.");
        return;
    };
    let text_358 = std::fs::read_to_string("tests/sim/ic-lm358-folger.json").unwrap();
    let res_358 = ohmwerk_simulieren(&text_358);
    let text_5532 = std::fs::read_to_string("tests/sim/ic-ne5532-invertierend.json").unwrap();
    let res_5532 = ohmwerk_simulieren(&text_5532);

    let cir = "\
LM358 Folger und NE5532 Invertierer Vergleich
* LM358 Folger
VB1 v9 0 9.0
R1 v9 p3 10k
R2 p3 0 10k
E358 out358 0 p3 out358 1e5
RL358 out358 0 1k
* NE5532 Kanal A Invertierer mit R_ein = 300k
V1 in5532 0 2.0
Ra in5532 inv5532 10k
Rb inv5532 out5532 20k
Rein 0 inv5532 300k
E5532 out5532 0 0 inv5532 1e5
.options temp=27 tnom=27 gmin=1e-12 reltol=1e-6 abstol=1e-12 vntol=1e-6
.control
op
let u358 = v(out358)
let u5532 = v(out5532)
print u358 u5532
.endc
.end
";
    let ng = ngspice_op_werte(&ngspice, "lm358_ne5532", cir);
    let u358_ohm = groesse_bt(&res_358, "RL", "U");
    // NE5532 Kanal A: Ausgang aus U1/A.U_aus lesen
    let u5532_ohm = {
        let mut val = None;
        for bt in res_5532.get("bauteile").liste() {
            if bt.get("id").text() == "U1" {
                for el in bt.get("elemente").liste() {
                    if el.get("id").text() == "U1/A" {
                        for g in el.get("groessen").liste() {
                            if g.get("name").text() == "U_aus" {
                                val = g.get("wert").zahl();
                            }
                        }
                    }
                }
            }
        }
        val.unwrap()
    };
    vergleiche_skalar("LM358 Folger U_RL", u358_ohm, ng["u358"], 1e-5, 1e-6);
    vergleiche_skalar("NE5532 Kanal A U_aus", u5532_ohm, ng["u5532"], 1e-5, 1e-6);
}


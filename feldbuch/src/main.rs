//! Lesender Übergang bestehender Feldbuch-Quellen zur Ohmwerk-Werkbank.
//! Kein Dateizugriff und kein Netz. Nur die vom Nutzer gewählte Quelle auf stdin.
mod einheiten;
mod modell;
mod pruefen;

use serde_json::{Value, json};
use std::io::{self, Read};

fn import(text: &str) -> Result<Value, String> {
    let a = modell::Aufbau::aus_text(text)?;
    let befunde = pruefen::pruefen(&a, &pruefen::Umfeld::default());
    if pruefen::hat_fehler(&befunde) {
        return Err(befunde.iter().filter(|x| x.stufe == pruefen::Stufe::Fehler).map(|x| format!("{} · {}", x.wo, x.text)).collect::<Vec<_>>().join("\n"));
    }
    let si = |text: &str| einheiten::lesen(text).ok().map(|m| json!({"wert":m.zahl,"einheit":m.einheit}));
    let mut werte = serde_json::Map::new();
    for t in &a.teil {
        let w = t.werte.iter().filter_map(|(k, v)| si(&v.wert).map(|x| (k.clone(), x))).collect();
        werte.insert(t.id.clone(), Value::Object(w));
    }
    let messungen: Vec<_> = a.messung.iter().map(|m| si(&m.wert)).collect();
    Ok(json!({"aufbau":a,"si":werte,"messungen":messungen,"befunde":befunde}))
}

fn main() {
    let mut text = String::new();
    let result = io::stdin()
        .take(2_000_001)
        .read_to_string(&mut text)
        .map_err(|_| "Bitte eine UTF-8-Datei wählen.".to_string())
        .and_then(|n| if n > 2_000_000 { Err("Die Quelldatei ist größer als 2 MB.".to_string()) } else { import(&text) });
    match result {
        Ok(v) => println!("{v}"),
        Err(e) => {
            println!("{}", json!({"fehler":e}));
            std::process::exit(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const QUELLE: &str = "protobook=1\nid='teiler'\ntitel='Teiler'\nnr='AB-1'\n[stand]\nstufe='plan'\n[[teil]]\nid='R1'\ntyp='widerstand-0207'\nwerte.R={wert='2,2 kΩ',quelle='aufdruck'}";
    #[test]
    fn quelle_und_si() {
        let v = import(QUELLE).unwrap();
        assert_eq!(v["si"]["R1"]["R"]["wert"], 2200.0);
        assert_eq!(v["aufbau"]["teil"][0]["werte"]["R"]["quelle"], "aufdruck");
    }
    #[test]
    fn keine_unbekannte_stufe() {
        assert!(import(&QUELLE.replace("plan", "falsch")).is_err());
    }
    #[test]
    fn kaputte_datei() {
        assert!(import("titel = [").is_err());
    }
}

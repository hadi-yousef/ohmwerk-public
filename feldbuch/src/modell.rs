//! Lesemodell für bestehende Feldbuch-Quellen. Ohmwerk speichert Änderungen im gemeinsamen Aufbau.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Erlaubte Quellen eines Werts
pub const QUELLEN: [&str; 9] = ["datenblatt", "aufdruck", "gemessen", "katalog", "annahme", "einstellung", "offen", "uebernommen", "plan"];
/// Erlaubte Stufen eines Aufbaus, in der Reihenfolge des Weges
pub const STUFEN: [&str; 6] = ["plan", "steckbrett", "lochraster", "platine", "gehaeuse", "fertig"];
/// Erlaubte Werte für `stand.wartet_auf`
pub const WARTET_AUF: [&str; 4] = ["mensch", "agent", "teil", "leer"];

/// Ein Wert mit Quelle. `quelle` ist hier ein Text, damit eine fehlende oder falsche Quelle als Prüfbefund
/// erscheint und nicht als Lesefehler.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Wert {
    pub wert: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub quelle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fundstelle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hinweis: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Stand {
    pub stufe: String,
    pub schritte: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schritt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub naechstes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wartet: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wartet_auf: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Traeger {
    pub id: String,
    #[serde(default)]
    pub typ: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Teil {
    pub id: String,
    #[serde(default)]
    pub typ: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inventar: Option<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub pins: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub werte: BTreeMap<String, Wert>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Leitung {
    pub id: String,
    #[serde(default)]
    pub von: String,
    #[serde(default)]
    pub nach: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub loecher: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub farbe: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Messung {
    pub id: String,
    #[serde(default)]
    pub an: String,
    #[serde(default)]
    pub groesse: String,
    #[serde(default)]
    pub wert: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub geraet: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub datum: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub von: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Firmware {
    pub repo: Option<String>,
    pub pfad: Option<String>,
    pub pins: BTreeMap<String, String>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Aufbau {
    pub protobook: u32,
    pub id: String,
    #[serde(default)]
    pub nr: String,
    #[serde(default)]
    pub titel: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub projekt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wunsch: Option<u64>,
    #[serde(default)]
    pub stand: Stand,
    #[serde(default)]
    pub traeger: Vec<Traeger>,
    #[serde(default)]
    pub teil: Vec<Teil>,
    #[serde(default)]
    pub leitung: Vec<Leitung>,
    #[serde(default)]
    pub messung: Vec<Messung>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub firmware: Option<Firmware>,
}

/// Beide TOML-Leser liefern Bytepositionen. Für den Editor zählen Zeichen ab eins.
/// Keine ganzen Quellzeilen in Meldungen für Kommandozeile und MCP kopieren.
fn toml_fehler(datei: &str, text: &str, bereich: Option<std::ops::Range<usize>>, grund: &str) -> String {
    let ort = bereich
        .and_then(|b| text.get(..b.start))
        .map(|davor| {
            let zeile = davor.matches('\n').count() + 1;
            let spalte = davor.rsplit('\n').next().unwrap_or_default().chars().count() + 1;
            format!(" in Zeile {zeile}, Spalte {spalte}")
        })
        .unwrap_or_default();
    let hinweis = if let Some(feld) = grund.strip_prefix("missing field ") {
        format!("Das Pflichtfeld „{}“ fehlt.", feld.trim_matches('`'))
    } else if grund.starts_with("duplicate") {
        "Dieser Eintrag ist doppelt. Bitte nur einmal angeben.".into()
    } else if grund.starts_with("invalid type") {
        match grund.rsplit_once("expected ").map(|(_, ziel)| ziel) {
            Some("a string" | "a borrowed string") => "Hier wird Text in Anführungszeichen erwartet.",
            Some("a sequence") => "Hier wird eine Liste in eckigen Klammern erwartet.",
            Some("u32" | "u64") => "Hier wird eine ganze Zahl ab null erwartet.",
            _ => "Der Datentyp passt nicht zu diesem Feld.",
        }
        .into()
    } else {
        "Bitte die TOML-Schreibweise des Eintrags prüfen.".into()
    };
    format!("{datei} nicht lesbar{ort}. {hinweis}")
}

impl Aufbau {
    pub fn aus_text(text: &str) -> Result<Aufbau, String> {
        toml::from_str(text).map_err(|e| toml_fehler("aufbau.toml", text, e.span(), e.message()))
    }

    pub fn teil(&self, id: &str) -> Option<&Teil> {
        self.teil.iter().find(|t| t.id == id)
    }

    pub fn traeger(&self, id: &str) -> Option<&Traeger> {
        self.traeger.iter().find(|t| t.id == id)
    }
}

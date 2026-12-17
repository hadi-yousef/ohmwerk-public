use std::fmt::Write;

#[derive(Clone, Debug, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    Zahl(f64),
    Text(String),
    Liste(Vec<Json>),
    Objekt(Vec<(String, Json)>),
}
impl From<&str> for Json {
    fn from(s: &str) -> Self {
        Self::Text(s.to_owned())
    }
}
impl From<&String> for Json {
    fn from(s: &String) -> Self {
        Self::Text(s.clone())
    }
}
impl From<String> for Json {
    fn from(s: String) -> Self {
        Self::Text(s)
    }
}
impl From<bool> for Json {
    fn from(v: bool) -> Self {
        Self::Bool(v)
    }
}
impl From<f64> for Json {
    fn from(v: f64) -> Self {
        if v.is_finite() {
            Self::Zahl(v)
        } else {
            Self::Null
        }
    }
}
impl From<usize> for Json {
    fn from(v: usize) -> Self {
        Self::Zahl(v as f64)
    }
}
impl<T: Into<Json>> From<Option<T>> for Json {
    fn from(v: Option<T>) -> Self {
        v.map(Into::into).unwrap_or(Self::Null)
    }
}
impl<T: Into<Json>> From<Vec<T>> for Json {
    fn from(v: Vec<T>) -> Self {
        Self::Liste(v.into_iter().map(Into::into).collect())
    }
}

macro_rules! obj {
    ($($key:expr => $value:expr),* $(,)?) => {
        $crate::json::Json::Objekt(vec![$(($key.to_string(),$crate::json::Json::from($value))),*])
    };
}
pub(crate) use obj;

impl Json {
    pub fn felder(&self) -> &[(String, Json)] {
        if let Self::Objekt(o) = self {
            o
        } else {
            &[]
        }
    }
    pub fn liste(&self) -> &[Json] {
        if let Self::Liste(a) = self {
            a
        } else {
            &[]
        }
    }
    pub fn hat(&self, k: &str) -> bool {
        self.felder().iter().any(|(s, _)| s == k)
    }
    pub fn get(&self, k: &str) -> &Self {
        self.felder()
            .iter()
            .find(|(s, _)| s == k)
            .map(|p| &p.1)
            .unwrap_or(&Self::Null)
    }
    pub fn set(&mut self, k: &str, v: impl Into<Json>) {
        if let Self::Objekt(o) = self {
            if let Some(p) = o.iter_mut().find(|(s, _)| s == k) {
                p.1 = v.into()
            } else {
                o.push((k.into(), v.into()))
            }
        }
    }
    pub fn text(&self) -> &str {
        if let Self::Text(s) = self {
            s
        } else {
            ""
        }
    }
    pub fn zahl(&self) -> Option<f64> {
        if let Self::Zahl(v) = self {
            Some(*v)
        } else {
            None
        }
    }
    pub fn paar(&self) -> Option<(&str, &str)> {
        match self.liste() {
            [Self::Text(a), Self::Text(b)] => Some((a, b)),
            _ => None,
        }
    }
    pub fn schreiben(&self) -> String {
        let mut s = String::new();
        self.ausgeben(&mut s);
        s
    }
    fn ausgeben(&self, s: &mut String) {
        match self {
            Self::Null => s.push_str("null"),
            Self::Bool(b) => s.push_str(if *b { "true" } else { "false" }),
            Self::Zahl(n) if n.is_finite() => {
                let _ = write!(s, "{n}");
            }
            Self::Zahl(_) => s.push_str("null"),
            Self::Text(t) => zeichen(s, t),
            Self::Liste(a) => {
                s.push('[');
                for (i, v) in a.iter().enumerate() {
                    if i > 0 {
                        s.push(',')
                    }
                    v.ausgeben(s)
                }
                s.push(']')
            }
            Self::Objekt(o) => {
                s.push('{');
                for (i, (k, v)) in o.iter().enumerate() {
                    if i > 0 {
                        s.push(',')
                    }
                    zeichen(s, k);
                    s.push(':');
                    v.ausgeben(s)
                }
                s.push('}')
            }
        }
    }
}
fn zeichen(s: &mut String, t: &str) {
    s.push('"');
    for c in t.chars() {
        match c {
            '"' => s.push_str("\\\""),
            '\\' => s.push_str("\\\\"),
            '\n' => s.push_str("\\n"),
            '\t' => s.push_str("\\t"),
            '\r' => s.push_str("\\r"),
            '\0'..='\u{1f}' => {
                let _ = write!(s, "\\u{:04x}", c as u32);
            }
            _ => s.push(c),
        }
    }
    s.push('"');
}

pub fn lesen(s: &str) -> Result<Json, String> {
    let mut p = Leser { s, i: 0 };
    let wert = p
        .wert(0)
        .map_err(|e| format!("Ungültiges JSON an Byte {}. {e}", p.i + 1))?;
    p.leer();
    if p.i != s.len() {
        return Err(format!("Zusätzliche Zeichen ab Byte {}.", p.i + 1));
    }
    Ok(wert)
}
struct Leser<'a> {
    s: &'a str,
    i: usize,
}
type Erg<T> = Result<T, &'static str>;
impl Leser<'_> {
    fn blick(&self) -> Option<u8> {
        self.s.as_bytes().get(self.i).copied()
    }
    fn nimm(&mut self, b: u8) -> bool {
        if self.blick() == Some(b) {
            self.i += 1;
            true
        } else {
            false
        }
    }
    fn leer(&mut self) {
        while matches!(self.blick(), Some(b' ' | b'\t' | b'\r' | b'\n')) {
            self.i += 1
        }
    }
    fn wert(&mut self, tiefe: usize) -> Erg<Json> {
        self.leer();
        match self.blick() {
            Some(b'[' | b'{') if tiefe >= 64 => Err("Höchstens 64 Ebenen erlaubt."),
            Some(b'[') => {
                self.i += 1;
                self.leer();
                let mut a = vec![];
                if !self.nimm(b']') {
                    loop {
                        a.push(self.wert(tiefe + 1)?);
                        self.leer();
                        if self.nimm(b']') {
                            break;
                        }
                        if !self.nimm(b',') {
                            return Err("Komma oder ] erwartet.");
                        }
                    }
                }
                Ok(Json::Liste(a))
            }
            Some(b'{') => {
                self.i += 1;
                self.leer();
                let mut o = vec![];
                let mut namen = std::collections::HashSet::new();
                if !self.nimm(b'}') {
                    loop {
                        self.leer();
                        let k = self.text()?;
                        self.leer();
                        if !namen.insert(k.clone()) {
                            return Err("Doppelter Feldname.");
                        }
                        if !self.nimm(b':') {
                            return Err("Doppelpunkt erwartet.");
                        }
                        o.push((k, self.wert(tiefe + 1)?));
                        self.leer();
                        if self.nimm(b'}') {
                            break;
                        }
                        if !self.nimm(b',') {
                            return Err("Komma oder } erwartet.");
                        }
                    }
                }
                Ok(Json::Objekt(o))
            }
            Some(b'"') => self.text().map(Json::Text),
            Some(b'-' | b'0'..=b'9') => self.zahl(),
            _ => {
                for (wort, v) in [
                    ("null", Json::Null),
                    ("true", Json::Bool(true)),
                    ("false", Json::Bool(false)),
                ] {
                    if self.s[self.i..].starts_with(wort) {
                        self.i += wort.len();
                        return Ok(v);
                    }
                }
                Err("Wert erwartet.")
            }
        }
    }
    fn ziffern(&mut self) -> Erg<()> {
        let anfang = self.i;
        while matches!(self.blick(), Some(b'0'..=b'9')) {
            self.i += 1
        }
        if self.i == anfang {
            Err("Ziffer fehlt.")
        } else {
            Ok(())
        }
    }
    fn zahl(&mut self) -> Erg<Json> {
        let anfang = self.i;
        self.nimm(b'-');
        if !self.nimm(b'0') {
            self.ziffern()?
        }
        if self.nimm(b'.') {
            self.ziffern()?
        }
        if self.nimm(b'e') || self.nimm(b'E') {
            if !self.nimm(b'-') {
                self.nimm(b'+');
            }
            self.ziffern()?
        }
        let v = self.s[anfang..self.i]
            .parse::<f64>()
            .map_err(|_| "Zahl ungültig.")?;
        if v.is_finite() {
            Ok(Json::Zahl(v))
        } else {
            Err("Zahl außerhalb des Zahlenbereichs.")
        }
    }
    fn hex(&mut self) -> Erg<u32> {
        let mut v = 0;
        for _ in 0..4 {
            let d = self
                .blick()
                .and_then(|b| char::from(b).to_digit(16))
                .ok_or("Ungültige Unicode-Folge.")?;
            self.i += 1;
            v = v * 16 + d
        }
        Ok(v)
    }
    fn text(&mut self) -> Erg<String> {
        if !self.nimm(b'"') {
            return Err("Text erwartet.");
        }
        let mut s = String::new();
        while let Some(c) = self.s[self.i..].chars().next() {
            self.i += c.len_utf8();
            match c {
                '"' => return Ok(s),
                '\\' => {
                    let esc = self.blick().ok_or("Escape-Folge fehlt.")?;
                    self.i += 1;
                    s.push(match esc {
                        b'"' | b'\\' | b'/' => esc.into(),
                        b'b' => '\x08',
                        b'f' => '\x0c',
                        b'n' => '\n',
                        b'r' => '\r',
                        b't' => '\t',
                        b'u' => {
                            let mut v = self.hex()?;
                            if (0xd800..=0xdbff).contains(&v) {
                                if !self.nimm(b'\\') || !self.nimm(b'u') {
                                    return Err("Zweite Unicode-Hälfte fehlt.");
                                }
                                let tief = self.hex()?;
                                if !(0xdc00..=0xdfff).contains(&tief) {
                                    return Err("Ungültiges Unicode-Paar.");
                                }
                                v = 0x10000 + ((v - 0xd800) << 10) + (tief - 0xdc00);
                            }
                            char::from_u32(v).ok_or("Ungültiges Unicode-Zeichen.")?
                        }
                        _ => return Err("Unbekannte Escape-Folge."),
                    })
                }
                '\0'..='\u{1f}' => return Err("Steuerzeichen im Text."),
                _ => s.push(c),
            }
        }
        Err("Text nicht abgeschlossen.")
    }
}

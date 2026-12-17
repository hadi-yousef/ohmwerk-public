use crate::aufbau::{kennung, Bericht, Teil};
use crate::json::{obj, Json};
use crate::modelle::{zweige, Modell, Phase, Stempel, Zweig};
use std::collections::{HashMap, HashSet};

pub struct Gruppen(Vec<usize>);
impl Gruppen {
    pub fn neu(n: usize) -> Self {
        Self((0..n).collect())
    }
    pub fn wurzel(&mut self, mut a: usize) -> usize {
        while self.0[a] != a {
            self.0[a] = self.0[self.0[a]];
            a = self.0[a]
        }
        a
    }
    pub fn verbinde(&mut self, a: usize, b: usize) -> bool {
        let a = self.wurzel(a);
        let b = self.wurzel(b);
        self.0[b] = a;
        a != b
    }
}

// Nur berührte Löcher erfassen. Auch große Raster benötigen keine Fläche im Speicher.
struct Traeger<'a> {
    art: &'a str,
    name: &'a str,
    geteilt: bool,
    spalten: usize,
    reihen: usize,
    pads: HashSet<&'a str>,
    schnitte: HashMap<usize, Vec<usize>>,
}
fn index(s: &str, n: usize) -> Option<usize> {
    if s.starts_with('0') || !s.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    s.parse().ok().filter(|v| *v > 0 && *v <= n)
}
impl<'a> Traeger<'a> {
    fn xy(&self, p: &str) -> Option<(usize, usize)> {
        let (x, y) = p.strip_prefix('x')?.split_once('y')?;
        Some((index(x, self.spalten)?, index(y, self.reihen)?))
    }
    fn lesen(j: &'a Json, b: &mut Bericht) -> Self {
        let id = j.get("id").text();
        let zahl = |k: &str| {
            j.get(k)
                .zahl()
                .filter(|v| v.fract() == 0. && *v > 0.)
                .unwrap_or(0.) as usize
        };
        let mut t = Self {
            art: j.get("art").text(),
            name: match j.get("name").text() {
                "" => id,
                s => s,
            },
            geteilt: j.get("schienen_geteilt") == &Json::Bool(true),
            spalten: zahl("spalten"),
            reihen: zahl("reihen"),
            pads: HashSet::new(),
            schnitte: HashMap::new(),
        };
        match t.art {
            "steckbrett-830" | "steckbrett-400" | "steckbrett-170" | "gehaeuse" => (),
            "platine" => {
                for pad in j.get("pads").liste() {
                    let name = pad.get("name").text();
                    if name.is_empty() || !t.pads.insert(name) {
                        b.fehler(id, format!("{id}: Pad ohne eindeutigen Namen."))
                    }
                }
            }
            "lochraster" | "streifenraster" => {
                if t.spalten == 0 || t.reihen == 0 {
                    b.fehler(id, format!("{id}: Ungültige Rastergröße."))
                }
                if t.art == "streifenraster" {
                    for s in j.get("schnitte").liste() {
                        if let Some((x, y)) = t.xy(s.text()) {
                            t.schnitte.entry(y).or_default().push(x)
                        } else {
                            b.fehler(
                                id,
                                format!("{id}: Schnitt an ungültigem Loch „{}“.", s.text()),
                            )
                        }
                    }
                    for reihe in t.schnitte.values_mut() {
                        reihe.sort_unstable()
                    }
                }
            }
            _ => b.fehler(id, format!("{id}: Unbekannter Träger „{}“.", t.art)),
        }
        t
    }
    fn loch(&self, p: &str) -> Option<(String, String)> {
        let (spalten, schiene) = match self.art {
            "steckbrett-830" => (63, 50),
            "steckbrett-400" => (30, 25),
            "steckbrett-170" => (17, 0),
            "platine" if self.pads.contains(p) => {
                return Some((p.into(), format!("{} · Pad {p}", self.name)))
            }
            "lochraster" | "streifenraster" => {
                let (x, y) = self.xy(p)?;
                let cuts = self.schnitte.get(&y).map(Vec::as_slice).unwrap_or_default();
                if self.art == "lochraster" || cuts.binary_search(&x).is_ok() {
                    return Some((p.into(), format!("{} · Loch {p}", self.name)));
                }
                let nr = cuts.partition_point(|c| *c < x);
                return Some((
                    format!("y{y}/{nr}"),
                    format!(
                        "{} · Streifen {y} ab x{}",
                        self.name,
                        if nr == 0 { 1 } else { cuts[nr - 1] + 1 }
                    ),
                ));
            }
            _ => return None,
        };
        let mut chars = p.chars();
        let c = chars.next()?;
        if matches!(c, '+' | '-') {
            let seite = chars.next()?;
            if !matches!(seite, 'a' | 'j') {
                return None;
            }
            let i = index(chars.as_str(), schiene)?;
            let zweite = self.geteilt && i > schiene / 2;
            let zusatz = if !self.geteilt {
                ""
            } else if zweite {
                " (zweite Hälfte)"
            } else {
                " (erste Hälfte)"
            };
            let vor = if c == '-' { "−" } else { "+" };
            Some((
                format!("{c}{seite}{zweite}"),
                format!("{} · Schiene {vor} an {seite}{zusatz}", self.name),
            ))
        } else {
            let n = index(chars.as_str(), spalten)?;
            let gruppe = match c {
                'a'..='e' => "a–e",
                'f'..='j' => "f–j",
                _ => return None,
            };
            Some((
                format!("{gruppe}{n}"),
                format!("{} · Spalte {n} ({gruppe})", self.name),
            ))
        }
    }
}

struct Punkte<'a> {
    traeger: HashMap<&'a str, Traeger<'a>>,
    pins: HashSet<String>,
    index: HashMap<String, usize>,
    namen: Vec<String>,
    loecher: HashMap<String, usize>,
    gruppe: Gruppen,
    punkte: Vec<String>,
}
impl Punkte<'_> {
    fn hole(&mut self, p: &str) -> Result<usize, String> {
        if let Some(&i) = self.index.get(p) {
            return Ok(i);
        }
        let i = self.punkte.len();
        let (gruppe, name) = if self.pins.contains(p) {
            (i, format!("Pin {p}"))
        } else if let Some((id, loch)) = p.split_once(':') {
            let (g, name) = self
                .traeger
                .get(id)
                .and_then(|t| t.loch(loch))
                .ok_or_else(|| format!("Loch „{p}“ gibt es nicht."))?;
            (*self.loecher.entry(format!("{id}:{g}")).or_insert(i), name)
        } else {
            return Err(format!("Unbekannter Punkt „{p}“."));
        };
        self.gruppe.0.push(gruppe);
        self.index.insert(p.into(), i);
        self.punkte.push(p.into());
        self.namen.push(name);
        Ok(i)
    }
}

pub struct Netz {
    pub punkte: Vec<String>,
    pub name: String,
    pub k: usize,
}
pub struct Plan {
    pub netze: Vec<Netz>,
    pub nr: Vec<usize>, // interner Knoten → sichtbares Netz
    pub punkte: HashMap<String, usize>,
    pub grund: String,
    pub unloesbar: bool,
}
impl Plan {
    pub fn bezug(&self) -> Json {
        obj!("netz"=>(!self.netze.is_empty()).then_some("N0"),"grund"=>&self.grund)
    }
    pub fn pins(&self, t: &Teil) -> Json {
        Json::Objekt(
            t.pins
                .iter()
                .zip(&t.k)
                .map(|(p, &k)| (p.clone(), Json::from(format!("N{}", self.nr[k]))))
                .collect(),
        )
    }
    pub fn grunddaten(&self, i: usize) -> Json {
        let n = &self.netze[i];
        obj!("id"=>format!("N{i}"),"name"=>&n.name,"punkte"=>n.punkte.clone())
    }
}

// Ein Pfad im Spannbaum plus die neue Kante ergibt eine Fundamentalmasche.
pub struct Baum {
    gruppe: Gruppen,
    nachbarn: Vec<Vec<(usize, usize)>>,
}
impl Baum {
    pub fn neu(n: usize) -> Self {
        Self {
            gruppe: Gruppen::neu(n),
            nachbarn: vec![vec![]; n],
        }
    }
    pub fn kante(&mut self, a: usize, b: usize, id: usize) -> Option<Vec<(usize, usize, usize)>> {
        if self.gruppe.verbinde(a, b) {
            self.nachbarn[a].push((b, id));
            self.nachbarn[b].push((a, id));
            return None;
        }
        let mut pfad = vec![(a, b, id)];
        if a == b {
            return Some(pfad);
        }
        let mut vor = vec![None; self.nachbarn.len()];
        let mut offen = vec![a];
        vor[a] = Some((a, id));
        while let Some(k) = offen.pop() {
            if k == b {
                break;
            }
            for &(n, i) in &self.nachbarn[k] {
                if vor[n].is_none() {
                    vor[n] = Some((k, i));
                    offen.push(n)
                }
            }
        }
        let mut k = b;
        while k != a {
            let (von, i) = vor[k]?;
            pfad.push((k, von, i));
            k = von
        }
        Some(pfad)
    }
}

fn freie_pins(j: &Json, teile: &mut [Teil]) {
    let variabel: HashMap<_, _> = teile
        .iter()
        .enumerate()
        .filter(|(_, t)| matches!(t.modell.as_str(), "ic" | "verbinder"))
        .map(|(i, t)| (t.id.clone(), i))
        .collect();
    if variabel.is_empty() {
        return;
    }
    let mut ziele: Vec<_> = teile
        .iter()
        .flat_map(|t| t.ziele.iter().flatten().cloned())
        .collect();
    ziele.push(j.get("bezug").text().into());
    for m in j.get("messungen").liste() {
        for p in m.get("zwischen").liste() {
            ziele.push(p.text().into())
        }
    }
    for p in ziele {
        let Some((id, pin)) = p.split_once('.') else {
            continue;
        };
        if let Some(&i) = variabel.get(id) {
            let t = &mut teile[i];
            if !pin.is_empty()
                && t.pin(pin).is_none()
                && (t.modell == "verbinder" || index(pin, usize::MAX).is_some())
            {
                t.pins.push(pin.into());
                t.ziele.push(None)
            }
        }
    }
}

pub fn bilden(j: &Json, teile: &mut Vec<Teil>, b: &mut Bericht) -> Plan {
    bilden_intern(j, teile, b, false, &HashSet::new()).0
}

pub fn bilden_sim(
    j: &Json,
    teile: &mut Vec<Teil>,
    b: &mut Bericht,
    dynamisch: bool,
    schalt_ids: &HashSet<String>,
) -> (Plan, Vec<Vec<bool>>) {
    bilden_intern(j, teile, b, dynamisch, schalt_ids)
}

fn bilden_intern(
    j: &Json,
    teile: &mut Vec<Teil>,
    b: &mut Bericht,
    dynamisch: bool,
    schalt_ids: &HashSet<String>,
) -> (Plan, Vec<Vec<bool>>) {
    freie_pins(j, teile);
    let mut p = Punkte {
        traeger: HashMap::new(),
        pins: HashSet::new(),
        index: HashMap::new(),
        namen: vec![],
        loecher: HashMap::new(),
        gruppe: Gruppen::neu(0),
        punkte: vec![],
    };
    for tr in j.get("traeger").liste() {
        let id = tr.get("id").text();
        if !kennung(id) || p.traeger.contains_key(id) {
            b.fehler(id, format!("Trägerkennung „{id}“ ungültig oder doppelt."));
            continue;
        }
        p.traeger.insert(id, Traeger::lesen(tr, b));
    }
    for t in teile.iter().filter(|t| !t.leitung) {
        for i in 0..t.pins.len() {
            p.pins.insert(t.punkt(i));
        }
    }
    for t in teile.iter_mut() {
        for (i, ziel) in t.ziele.iter().enumerate() {
            let loch = ziel.as_ref().and_then(|s| match p.hole(s) {
                Ok(k) => Some(k),
                Err(e) => {
                    b.fehler(&t.id, format!("{}: {e}", t.id));
                    t.art = Modell::Fehlt;
                    None
                }
            });
            if t.leitung {
                if let Some(k) = loch {
                    t.k.push(k)
                }
            } else if let Ok(k) = p.hole(&t.punkt(i)) {
                if let Some(l) = loch {
                    p.gruppe.verbinde(k, l);
                }
                t.k.push(k);
            }
        }
        if !matches!(t.art, Modell::Fehlt) {
            for &(a, c) in &t.intern {
                p.gruppe.verbinde(t.k[a], t.k[c]);
            }
        }
    }
    teile.retain(|t| !t.leitung || !matches!(t.art, Modell::Fehlt));
    for tr in j
        .get("traeger")
        .liste()
        .iter()
        .filter(|tr| tr.get("art").text() == "lochraster")
    {
        let id = tr.get("id").text();
        for br in tr.get("bruecken").liste() {
            let Some((a, c)) = br.paar() else {
                b.fehler(id, "Ungültige Lötbrücke.");
                continue;
            };
            match (p.hole(&format!("{id}:{a}")), p.hole(&format!("{id}:{c}"))) {
                (Ok(x), Ok(y)) => {
                    p.gruppe.verbinde(x, y);
                }
                (Err(e), _) | (_, Err(e)) => b.fehler(id, e),
            }
        }
    }
    let mut bezug = None;
    if !matches!(j.get("bezug"), Json::Null) {
        let punkt = j.get("bezug").text();
        match p.hole(punkt) {
            Ok(i) => bezug = Some((i, format!("Vorgegebener Punkt {punkt}"))),
            Err(e) => b.fehler("", format!("Bezug ungültig. {e}")),
        }
    }
    for m in j.get("messungen").liste() {
        if let Some((a, c)) = m.get("zwischen").paar() {
            for punkt in [a, c] {
                if let Err(e) = p.hole(punkt) {
                    b.fehler(m.get("id").text(), e)
                }
            }
        }
    }
    if bezug.is_none() {
        if let Some(t) = teile
            .iter()
            .filter(|t| t.quelle())
            .min_by_key(|t| matches!(t.art, Modell::Strom(_)))
        {
            bezug = Some((t.k[1], format!("Minuspol von {}", t.id)))
        }
    }
    let mut anschluss = vec![0usize; p.punkte.len()];
    for t in teile.iter() {
        for &k in &t.k {
            anschluss[p.gruppe.wurzel(k)] += 1
        }
    }
    let pin_verbunden: Vec<Vec<bool>> = teile
        .iter()
        .map(|t| t.k.iter().map(|&k| anschluss[p.gruppe.wurzel(k)] > 1).collect())
        .collect();
    for t in teile
        .iter()
        .filter(|t| !t.leitung && !matches!(t.art, Modell::Fehlt | Modell::Verbinder))
    {
        for (i, &k) in t.k.iter().enumerate() {
            let optional_pin = match t.modell.as_str() {
                "kippstufe" => matches!(t.pins[i].as_str(), "Qn" | "DISCH" | "S-" | "R-" | "RST"),
                "zaehler" => matches!(t.pins[i].as_str(), "Q1n" | "Q2n" | "Q3n" | "Q4n" | "Q5n"),
                _ => false,
            };
            if anschluss[p.gruppe.wurzel(k)] == 1 && !optional_pin {
                b.melde(
                    "warnung",
                    &t.id,
                    format!("{} hat keine Verbindung.", t.punkt(i)),
                )
            }
        }
    }

    // Strommessbare ideale Zweige bleiben im Gleichungssystem als 0-V-Quellen.
    // In einem Ring ist jeder beteiligte Einzelstrom unbestimmt.
    // In dynamischen Analysen (tran/ac) bleiben Spulen und zeitgesteuerte Schalter
    // getrennte Netze, da ihre Pins unterschiedliche Potentiale annehmen können.
    let mut sichtbar = Gruppen::neu(p.punkte.len());
    let mut baum = Baum::neu(p.punkte.len());
    for t in teile.iter() {
        if dynamisch && (t.modell == "spule" || schalt_ids.contains(&t.id)) {
            continue;
        }
        for z in zweige(t, Phase::Aus) {
            if let Stempel::Ohm(0.) = z.typ {
                let a = p.gruppe.wurzel(z.a);
                let c = p.gruppe.wurzel(z.b);
                sichtbar.verbinde(a, c);
                if let Some(ring) = baum.kante(a, c, 0) {
                    for (x, y, _) in ring {
                        p.gruppe.verbinde(x, y);
                    }
                }
            }
        }
    }
    let mut nummer = HashMap::new();
    if let Some((i, _)) = bezug {
        nummer.insert(sichtbar.wurzel(p.gruppe.wurzel(i)), 0);
    }
    let mut intern = HashMap::new();
    let mut plan = Plan {
        netze: vec![],
        nr: vec![],
        punkte: HashMap::new(),
        grund: bezug.map_or_else(|| "Erstes Netz".into(), |v| v.1),
        unloesbar: false,
    };
    for (i, punkt) in p.punkte.into_iter().enumerate() {
        let w = p.gruppe.wurzel(i);
        let neu = nummer.len();
        let n = *nummer.entry(sichtbar.wurzel(w)).or_insert(neu);
        let k = *intern.entry(w).or_insert_with(|| {
            plan.nr.push(n);
            plan.nr.len() - 1
        });
        while plan.netze.len() <= n {
            plan.netze.push(Netz {
                punkte: vec![],
                name: String::new(),
                k,
            })
        }
        let netz = &mut plan.netze[n];
        if netz.punkte.is_empty() {
            netz.k = k;
            netz.name = p.namen[i].clone()
        }
        if punkt.contains(':') && netz.name.starts_with("Pin ") {
            netz.name = p.namen[i].clone()
        }
        plan.punkte.insert(punkt.clone(), k);
        netz.punkte.push(punkt)
    }
    let mut quellen = Gruppen::neu(plan.netze.len());
    let mut paare = HashSet::new();
    for t in teile.iter_mut() {
        for k in &mut t.k {
            *k = intern[&p.gruppe.wurzel(*k)]
        }
        for z in zweige(t, Phase::Aus) {
            if matches!(z.typ, Stempel::Ohm(0.)) && z.a == z.b {
                b.melde(
                    "hinweis",
                    &t.id,
                    format!(
                        "{}: Strom nicht bestimmbar, ideale Verbindungen im Ring.",
                        t.id
                    ),
                )
            }
        }
        if !t.quelle() {
            continue;
        }
        let a = plan.nr[t.k[0]];
        let c = plan.nr[t.k[1]];
        if a == c {
            b.fehler(
                &t.id,
                format!("{}: Kurzschluss, beide Pole liegen auf N{a}.", t.id),
            );
            if matches!(t.art, Modell::Spannung(_, 0.)) {
                plan.unloesbar = true;
            }
        } else if matches!(t.art, Modell::Spannung(_, 0.)) && !quellen.verbinde(a, c) {
            if paare.contains(&(a.min(c), a.max(c))) {
                b.melde("warnung", &t.id, "Ideale Spannungsquellen liegen parallel.")
            }
            b.fehler(
                &t.id,
                "Ideale Spannungsquellen im Ring ohne Innenwiderstand.",
            );
            plan.unloesbar = true;
        }
        if matches!(t.art, Modell::Spannung(_, 0.)) {
            paare.insert((a.min(c), a.max(c)));
        }
    }
    // Der Ruhestrom ist eine Last. Ohne äußere Quelle darf er keinen Kreis treiben.
    if teile.iter().any(|t| matches!(t.art, Modell::Ic(_))) {
        let pfade: Vec<_> = teile
            .iter()
            .map(|t| {
                if matches!(t.art, Modell::Ic(_)) {
                    vec![]
                } else {
                    zweige(t, Phase::Aus)
                }
            })
            .collect();
        let versorgung = Kreise::neu(&plan, teile, &pfade, true);
        for t in teile.iter_mut().filter(|t| matches!(t.art, Modell::Ic(_))) {
            let (a, c) = t.paar;
            let kreis = versorgung.nr[plan.nr[t.k[a]]];
            if kreis != versorgung.nr[plan.nr[t.k[c]]] || !versorgung.quelle[kreis] {
                t.art = Modell::Fehlt;
                b.melde(
                    "hinweis",
                    &t.id,
                    format!("{} hat keine Versorgung. Ruhestrom nicht gerechnet.", t.id),
                );
            }
        }
    }
    (plan, pin_verbunden)
}

pub struct Kreise {
    pub nr: Vec<usize>,
    pub bezug: Vec<usize>,
    pub quelle: Vec<bool>,
}
impl Kreise {
    pub fn neu(p: &Plan, teile: &[Teil], zweige: &[Vec<Zweig>], versuch: bool) -> Self {
        let mut g = Gruppen::neu(p.netze.len());
        for (t, z) in teile.iter().zip(zweige) {
            for e in z {
                if !matches!(e.typ, Stempel::Offen)
                    || (versuch
                        && matches!(
                            t.art,
                            Modell::Diode { .. } | Modell::Bipolar { .. } | Modell::Mos { .. }
                        ))
                {
                    g.verbinde(p.nr[e.a], p.nr[e.b]);
                }
            }
        }
        let mut ids = HashMap::new();
        let mut res = Self {
            nr: vec![],
            bezug: vec![],
            quelle: vec![],
        };
        for n in 0..p.netze.len() {
            let nr = ids.entry(g.wurzel(n)).or_insert_with(|| {
                res.bezug.push(n);
                res.quelle.push(false);
                res.bezug.len() - 1
            });
            res.nr.push(*nr)
        }
        for t in teile.iter().filter(|t| t.quelle()) {
            let minus = p.nr[t.k[1]];
            let nr = res.nr[minus];
            if nr != 0 && !res.quelle[nr] {
                res.bezug[nr] = minus
            }
            res.quelle[nr] = true
        }
        res
    }
    pub fn json(&self) -> Vec<Json> {
        let mut netze = vec![Vec::new(); self.bezug.len()];
        for (n, &i) in self.nr.iter().enumerate() {
            netze[i].push(format!("N{n}"))
        }
        netze
            .into_iter()
            .enumerate()
            .map(|(i, n)| obj!("nr"=>i+1,"bezug"=>format!("N{}",self.bezug[i]),"netze"=>n))
            .collect()
    }
}

use crate::aufbau::{Bericht, Teil};
use crate::format::sauber;
use crate::modelle::{self, Modell, Phase, Stempel, Zweig};
use crate::netz::{Gruppen, Kreise, Plan};
use std::collections::HashSet;

const GMIN: f64 = 1e-12;
const RUHE: &str = "Zustände der Halbleiter finden keinen Ruhepunkt";
const NICHT_ENDLICH: &str = "Zahlenbereich der Rechnung überschritten.";

pub struct Loesung {
    pub phi: Vec<f64>,
    pub z: Vec<Vec<Zweig>>,
    pub phasen: Vec<Phase>,
    pub kreise: Kreise,
    pub bestimmt: Vec<bool>,
    pub runden: usize,
    pub unbekannt: usize,
    pub fehler: bool,
}
impl Loesung {
    pub fn u(&self, p: &Plan, a: usize, b: usize) -> Option<f64> {
        let (x, y) = (p.nr[a], p.nr[b]);
        if self.fehler || self.kreise.nr[x] != self.kreise.nr[y] {
            return None;
        }
        if x == y {
            return Some(0.);
        }
        let kreis = self.kreise.nr[x];
        if self.kreise.quelle[kreis] && (!self.bestimmt[x] || !self.bestimmt[y]) {
            return None;
        }
        Some(sauber(self.phi[a] - self.phi[b]))
    }
    pub fn zustand(&self) -> &'static str {
        if self.fehler {
            "fehler"
        } else if self.kreise.quelle.contains(&true) {
            "geloest"
        } else {
            "keine_quelle"
        }
    }
}

fn gauss(mut m: Vec<Vec<f64>>) -> Result<Vec<f64>, &'static str> {
    let n = m.len();
    for k in 0..n {
        let mut pivot = k;
        for i in k + 1..n {
            if m[i][k].abs() > m[pivot][k].abs() {
                pivot = i
            }
        }
        if m[pivot][k] == 0. {
            return Err("Gleichungssystem nicht eindeutig. Ideale Spannungsquellen oder Kurzschluss prüfen.");
        }
        m.swap(k, pivot);
        let (oben, unten) = m.split_at_mut(k + 1);
        let zeile = &oben[k];
        for row in unten {
            if row[k] == 0. {
                continue;
            }
            let f = row[k] / zeile[k];
            for j in k + 1..=n {
                row[j] -= f * zeile[j]
            }
        }
    }
    let mut x = vec![0.; n];
    for i in (0..n).rev() {
        let mut rechts = m[i][n];
        for j in i + 1..n {
            rechts -= m[i][j] * x[j]
        }
        x[i] = rechts / m[i][i];
        if !x[i].is_finite() {
            return Err(NICHT_ENDLICH);
        }
    }
    Ok(x)
}

struct Matrix {
    m: Vec<Vec<f64>>,
    index: Vec<Option<usize>>,
    n: usize,
}
impl Matrix {
    fn add(&mut self, zeile: Option<usize>, spalte: Option<usize>, wert: f64) {
        if let (Some(i), Some(j)) = (zeile, spalte) {
            self.m[i][j] += wert
        }
    }
    fn leitwert(&mut self, a: Option<usize>, b: Option<usize>, g: f64) {
        self.add(a, a, g);
        self.add(a, b, -g);
        self.add(b, b, g);
        self.add(b, a, -g);
    }
    fn strom(&mut self, a: Option<usize>, b: Option<usize>, i: f64) {
        self.add(a, Some(self.n), -i);
        self.add(b, Some(self.n), i)
    }
    fn spannung(&mut self, a: Option<usize>, b: Option<usize>, q: usize, u: f64, r: f64) {
        // Der Zweigstrom zählt von a nach b. U_ab − R · I = U_0.
        let s = Some(q);
        self.add(a, s, 1.);
        self.add(b, s, -1.);
        self.add(s, a, 1.);
        self.add(s, b, -1.);
        self.add(s, s, -r);
        self.add(s, Some(self.n), u);
    }
}
fn kennlinie(is: f64, vt: f64, u: f64) -> Result<(f64, f64), &'static str> {
    let i = is * (u / vt).exp_m1();
    let g = is * (u / vt).exp() / vt;
    if i.is_finite() && g.is_finite() {
        Ok((i, g))
    } else {
        Err(NICHT_ENDLICH)
    }
}
fn begrenze(alt: f64, neu: f64, vt: f64) -> f64 {
    if neu > 0. && neu - alt > 2. * vt {
        let start = alt.max(0.);
        start + vt * ((neu - start) / vt).ln_1p()
    } else {
        neu
    }
}

fn linear(p: &Plan, k: &Kreise, z: &mut [Vec<Zweig>]) -> Result<(Vec<f64>, usize), &'static str> {
    use Stempel::*;
    let mut bezug = vec![false; p.nr.len()];
    for &n in &k.bezug {
        bezug[p.netze[n].k] = true
    }
    let mut potentiale = 0;
    let index: Vec<_> = bezug
        .iter()
        .map(|&b| {
            if b {
                None
            } else {
                potentiale += 1;
                Some(potentiale - 1)
            }
        })
        .collect();
    let mut n = potentiale;
    let mut kennlinien = 0;
    for e in z.iter_mut().flatten() {
        if matches!(e.typ, Ohm(0.)) {
            e.typ = if e.a == e.b { Ring } else { Spannung(0., 0.) }
        }
        if matches!(e.typ, Spannung(..)) {
            n += 1
        }
        if matches!(e.typ, Kennlinie(..)) {
            kennlinien += 1
        }
    }
    // Die dichte Matrix wächst quadratisch. Vor der Speicheranforderung begrenzen.
    if n > 4096 {
        return Err("Zu viele Unbekannte für die dichte Matrix (höchstens 4096).");
    }
    let mut arbeit = vec![0.; kennlinien];
    for _ in 0..200 {
        let mut a = Matrix {
            m: vec![vec![0.; n + 1]; n],
            index: index.clone(),
            n,
        };
        for netz in &p.netze {
            let i = a.index[netz.k];
            a.add(i, i, GMIN)
        }
        let mut q = potentiale;
        let mut d = 0;
        for bauteil in z.iter() {
            let basis = q;
            for e in bauteil {
                let (x, y) = (a.index[e.a], a.index[e.b]);
                match e.typ {
                    Ohm(r) => a.leitwert(x, y, 1. / r),
                    Strom(i) => a.strom(x, y, i),
                    Spannung(u, r) => {
                        a.spannung(x, y, q, u, r);
                        q += 1
                    }
                    Gesteuert(beta) => {
                        a.add(x, Some(basis), beta);
                        a.add(y, Some(basis), -beta)
                    }
                    Kennlinie(is, vt) => {
                        let u = arbeit[d];
                        d += 1;
                        let (i, g) = kennlinie(is, vt, u)?;
                        a.leitwert(x, y, g);
                        a.strom(x, y, i - g * u)
                    }
                    Offen | Ring => (),
                }
            }
        }
        let x = gauss(a.m)?;
        let phi: Vec<_> = index.iter().map(|i| i.map_or(0., |j| x[j])).collect();
        let mut fertig = true;
        q = potentiale;
        d = 0;
        for bauteil in z.iter_mut() {
            let basis = q;
            for e in bauteil {
                let u = phi[e.a] - phi[e.b];
                if !u.is_finite() {
                    return Err(NICHT_ENDLICH);
                }
                e.u = u;
                let i = match e.typ {
                    Ohm(r) => u / r,
                    Strom(i) => i,
                    Spannung(..) => {
                        q += 1;
                        x[q - 1]
                    }
                    Gesteuert(beta) => beta * x[basis],
                    Kennlinie(is, vt) => {
                        let alt = arbeit[d];
                        let neu = begrenze(alt, u, vt);
                        let (vorher, _) = kennlinie(is, vt, alt)?;
                        let (nachher, _) = kennlinie(is, vt, neu)?;
                        if (u - alt).abs() >= 1e-6 || (nachher - vorher).abs() >= 1e-9 {
                            fertig = false
                        }
                        arbeit[d] = neu;
                        d += 1;
                        nachher
                    }
                    Offen => 0.,
                    Ring => {
                        e.i = None;
                        continue;
                    }
                };
                if !i.is_finite() {
                    return Err(NICHT_ENDLICH);
                }
                e.i = Some(i);
            }
        }
        if fertig {
            return Ok((phi, n));
        }
    }
    Err("Das Newton-Verfahren für die Diodenkennlinie findet keinen Ruhepunkt.")
}

fn iteriere(p: &Plan, teile: &[Teil], l: &mut Loesung) -> Result<(), &'static str> {
    let mut gesehen = HashSet::new();
    for r in 1..=60 {
        l.runden = r;
        if !gesehen.insert(l.phasen.clone()) {
            return Err(RUHE);
        }
        l.z = teile
            .iter()
            .zip(&l.phasen)
            .map(|(t, &phase)| modelle::zweige(t, phase))
            .collect();
        // Für die Zustandsprobe hängen zunächst auch sperrende Übergänge an gmin.
        let probe = Kreise::neu(p, teile, &l.z, true);
        (l.phi, l.unbekannt) = linear(p, &probe, &mut l.z)?;
        let aktiv = Kreise::neu(p, teile, &l.z, false);
        let mut weiter = false;
        for ((t, phase), zweige) in teile.iter().zip(&mut l.phasen).zip(&l.z) {
            // Getrennte Bezüge liefern keine Schaltspannung am Gate.
            let neu = if matches!(t.art, Modell::Mos { .. })
                && aktiv.nr[p.nr[t.k[0]]] != aktiv.nr[p.nr[t.k[2]]]
            {
                Phase::Aus
            } else {
                modelle::wechsel(t, *phase, zweige, &l.phi)
            };
            weiter |= neu != *phase;
            *phase = neu
        }
        if weiter {
            continue;
        }
        l.kreise = aktiv;
        if l.kreise.nr != probe.nr || l.kreise.bezug != probe.bezug {
            (l.phi, l.unbekannt) = linear(p, &l.kreise, &mut l.z)?;
        }
        return Ok(());
    }
    Err(RUHE)
}

pub fn loesen(p: &Plan, teile: &[Teil], b: &mut Bericht) -> Loesung {
    let z: Vec<_> = teile
        .iter()
        .map(|t| modelle::zweige(t, Phase::Aus))
        .collect();
    let kreise = Kreise::neu(p, teile, &z, false);
    let mut l = Loesung {
        phi: vec![0.; p.nr.len()],
        z,
        phasen: vec![Phase::Aus; teile.len()],
        kreise,
        bestimmt: vec![false; p.netze.len()],
        runden: 0,
        unbekannt: 0,
        fehler: p.unloesbar,
    };
    if !l.fehler {
        if let Err(e) = iteriere(p, teile, &mut l) {
            l.fehler = true;
            b.fehler("", e)
        }
    }
    let mut leitend = Gruppen::neu(p.netze.len());
    for e in l.z.iter().flatten() {
        if matches!(
            e.typ,
            Stempel::Ohm(_) | Stempel::Spannung(..) | Stempel::Kennlinie(..)
        ) {
            leitend.verbinde(p.nr[e.a], p.nr[e.b]);
        }
    }
    for (i, &n) in l.kreise.bezug.iter().enumerate().skip(1) {
        b.melde(
            "hinweis",
            "",
            format!("Kreis {} ist ein eigener Stromkreis mit Bezug N{n}.", i + 1),
        )
    }
    let keine_quelle = !l.kreise.quelle.contains(&true);
    for (n, &kreis) in l.kreise.nr.iter().enumerate() {
        let bezug = l.kreise.bezug[kreis];
        let fest = leitend.wurzel(n) == leitend.wurzel(bezug);
        l.bestimmt[n] = !l.fehler && fest && (l.kreise.quelle[kreis] || keine_quelle);
        if !l.fehler && !l.bestimmt[n] {
            b.melde(
                "hinweis",
                "",
                format!("N{n}: Potential unbestimmt, kein leitender Weg zur Quelle."),
            )
        }
    }
    if !l.fehler {
        for (i, t) in teile.iter().enumerate() {
            if matches!(t.art, Modell::Mos { .. }) && l.u(p, t.k[0], t.k[2]).is_none() {
                l.z[i].clear();
                b.melde(
                    "hinweis",
                    &t.id,
                    format!(
                        "{}: U_GS unbestimmt, Schaltzustand nicht berechenbar.",
                        t.id
                    ),
                );
            }
        }
    }
    l
}

use crate::aufbau::Teil;
use crate::format::{anzeigen, si};
use crate::json::{obj, Json};
use crate::loeser::Loesung;
use crate::modelle::{Ergebnis, Modell, Stempel};
use crate::netz::{Baum, Gruppen, Plan};
use std::collections::BTreeMap;

fn abschnitt(weg: &mut Vec<Json>, titel: &str, schritte: Vec<Json>) {
    if !schritte.is_empty() {
        weg.push(obj!("titel"=>titel,"schritte"=>schritte))
    }
}
fn modell(t: &Teil) -> Option<String> {
    use Modell::*;
    let text=match t.art{
        Diode{uf,rd,zener}=>{
            let mut s=format!("Feste Durchlassspannung {}",si(uf,"V"));
            if rd!=0.{s+=&format!(", Bahnwiderstand {}",si(rd,"Ω"))}
            if let Some((uz,rz))=zener{s+=&format!(", Zenerdurchbruch bei {}, dynamischer Widerstand {}",si(uz,"V"),si(rz,"Ω"))}
            s
        }
        Kennlinie(is,vt)=>format!("Shockley-Kennlinie mit Sperrsättigungsstrom {} und Temperaturspannung 25,69 mV bei 25 °C (n von {}).",si(is,"A"),si(vt/0.02569,"")),
        Bipolar{beta,be,sat,..}=>format!("{} mit Stromverstärkung {}, Basis-Emitter-Spannung {} und Sättigungsspannung {}.",t.modell.to_uppercase(),si(beta,""),si(be,"V"),si(sat,"V")),
        Mos{schwelle,r,..}=>format!("{} als Schalter mit Schwelle {} und Einschaltwiderstand {}.",t.modell.to_uppercase(),si(schwelle,"V"),si(r,"Ω")),
        Ohm(r) if t.modell=="lampe"&&t.wert("R").is_none()=>format!("Widerstand im Betrieb aus Nennspannung und Nennleistung, {}.",si(r,"Ω")),
        Ic(i)=>format!("Nur der Ruhestrom von {} wird berücksichtigt.",si(i,"A")),
        _=>return None
    };
    Some(format!("{}: {text}", t.id))
}

struct Ersatz {
    a: usize,
    b: usize,
    r: f64,
    name: String,
}
impl Ersatz {
    fn anderes_ende(&self, n: usize) -> usize {
        if self.a == n {
            self.b
        } else {
            self.a
        }
    }
}

fn reduzieren(r: &mut Vec<Ersatz>, plus: usize, minus: usize, weg: &mut Vec<Json>) {
    while r.len() > 1 {
        let mut paare = BTreeMap::<_, Vec<usize>>::new();
        let mut enden = BTreeMap::<_, Vec<usize>>::new();
        for (i, e) in r.iter().enumerate() {
            paare
                .entry((e.a.min(e.b), e.a.max(e.b)))
                .or_default()
                .push(i);
            for k in [e.a, e.b] {
                if k != plus && k != minus {
                    enden.entry(k).or_default().push(i)
                }
            }
        }
        let (a, b, indizes, parallel) =
            if let Some((&(x, y), ids)) = paare.iter().find(|(_, v)| v.len() > 1) {
                (x, y, ids, true)
            } else if let Some((&k, ids)) = enden.iter().find(|(_, v)| v.len() == 2) {
                (
                    r[ids[0]].anderes_ende(k),
                    r[ids[1]].anderes_ende(k),
                    ids,
                    false,
                )
            } else {
                break;
            };
        let namen: Vec<_> = indizes.iter().map(|&i| r[i].name.as_str()).collect();
        let zahlen: Vec<_> = indizes.iter().map(|&i| si(r[i].r, "Ω")).collect();
        let name = format!(
            "R{}",
            namen
                .iter()
                .map(|s| s.strip_prefix('R').unwrap_or(s))
                .collect::<String>()
        );
        let (wert, formel, einsetzen) = if parallel {
            let wert = 1. / indizes.iter().map(|&i| 1. / r[i].r).sum::<f64>();
            if indizes.len() == 2 {
                let f = |x: &str, y: &str| format!("{x} · {y} / ({x} + {y})");
                (
                    wert,
                    format!("{name} = {}", f(namen[0], namen[1])),
                    f(&zahlen[0], &zahlen[1]),
                )
            } else {
                (
                    wert,
                    format!("1/{name} = 1/{}", namen.join(" + 1/")),
                    format!("1/({})", zahlen.join(") + 1/(")),
                )
            }
        } else {
            (
                indizes.iter().map(|&i| r[i].r).sum(),
                format!("{name} = {}", namen.join(" + ")),
                zahlen.join(" + "),
            )
        };
        let text = if parallel {
            format!("Parallel: {}", namen.join(" ∥ "))
        } else {
            format!("In Reihe: {}", namen.join(" und "))
        };
        weg.push(obj!("text"=>text,"formel"=>formel,"einsetzen"=>einsetzen,"ergebnis"=>format!("{name} = {}",si(wert,"Ω"))));
        let pos = indizes[0];
        for &i in indizes.iter().rev() {
            r.remove(i);
        }
        r.insert(
            pos,
            Ersatz {
                a,
                b,
                r: wert,
                name,
            },
        );
    }
}

fn zusammenfassen(p: &Plan, l: &Loesung, teile: &[Teil]) -> Vec<Json> {
    let mut weg = vec![];
    let mut gruppen = vec![vec![]; l.kreise.bezug.len()];
    for t in teile {
        if let Some(&k) = t.k.first() {
            gruppen[l.kreise.nr[p.nr[k]]].push(t)
        }
    }
    for gruppe in gruppen {
        let mut quellen = gruppe.iter().filter(|t| t.quelle());
        let Some(q) = quellen.next() else { continue };
        if quellen.next().is_some()
            || gruppe
                .iter()
                .any(|t| !t.quelle() && !t.leitung && t.modell != "widerstand")
        {
            continue;
        }
        let mut ideal = Gruppen::neu(p.netze.len());
        let mut leitung = 0.;
        for t in gruppe.iter().filter(|t| t.leitung) {
            ideal.verbinde(p.nr[t.k[0]], p.nr[t.k[1]]);
            if let Modell::Ohm(r) = t.art {
                leitung += r
            }
        }
        let mut netz = |t: &Teil, i: usize| ideal.wurzel(p.nr[t.k[i]]);
        let (plus, minus) = (netz(q, 0), netz(q, 1));
        let mut r = vec![];
        for t in &gruppe {
            if t.modell == "widerstand" {
                if let Modell::Ohm(w) = t.art {
                    let (a, b) = (netz(t, 0), netz(t, 1));
                    if a != b {
                        r.push(Ersatz {
                            a,
                            b,
                            r: w,
                            name: t.id.clone(),
                        })
                    }
                }
            }
        }
        if r.is_empty() || plus == minus {
            continue;
        }
        if gruppe.iter().any(|t| t.leitung) {
            weg.push(obj!("text"=>format!("Für die Zusammenfassung gelten die Leitungen als ideal. Ihr Widerstand beträgt zusammen {}.",si(leitung,"Ω"))));
        }
        reduzieren(&mut r, plus, minus, &mut weg);
        if r.len() != 1 || ![r[0].a, r[0].b].contains(&plus) || ![r[0].a, r[0].b].contains(&minus) {
            let text = if r.len() > 1 {
                "Brückenschaltung: weiter mit dem Knotenpotentialverfahren"
            } else {
                "Kein geschlossener Strompfad durch den Widerstand."
            };
            weg.push(obj!("text"=>text));
            continue;
        }
        let last = &r[0];
        let wert = si(last.r, "Ω");
        weg.push(obj!("text"=>"Gesamtwiderstand der Last","formel"=>format!("R_ges = {}",last.name),"ergebnis"=>format!("R_ges = {wert}")));
        match q.art{
            Modell::Spannung(u,ri)=>{
                let (formel,nenner)=if ri==0.{("I = U / R_ges",wert)}else{("I = U / (R_ges + R_i)",format!("({wert} + {})",si(ri,"Ω")))};
                weg.push(obj!("bauteil"=>&q.id,"text"=>"Strom der Quelle","formel"=>formel,"einsetzen"=>format!("{} / {nenner}",si(u,"V")),"ergebnis"=>si(u/(last.r+ri),"A")))
            }
            Modell::Strom(i)=>weg.push(obj!("bauteil"=>&q.id,"text"=>"Spannung an der Last","formel"=>"U = I · R_ges","einsetzen"=>format!("{} · {wert}",si(i,"A")),"ergebnis"=>si(i*last.r,"V"))),
            _=>()
        }
    }
    weg
}

fn ohm(p: &Plan, l: &Loesung, teile: &[Teil]) -> Vec<Json> {
    let mut weg = vec![];
    for (t, z) in teile.iter().zip(&l.z) {
        for (j, e) in z.iter().enumerate() {
            let (r, zusatz) = match t.art {
                Modell::Ohm(r)
                    if matches!(t.modell.as_str(), "widerstand" | "lampe")
                        || (t.leitung && e.u.abs() > 0.001) =>
                {
                    (r, "")
                }
                Modell::Poti(x, _) if j == 0 => (x, " A–S"),
                Modell::Poti(_, y) => (y, " S–E"),
                _ => continue,
            };
            let (a, b) = (p.nr[e.a], p.nr[e.b]);
            let (u, i) = (si(e.u, "V"), anzeigen(e.i, "A"));
            let id = format!("{}{zusatz}", t.id);
            weg.push(obj!("bauteil"=>&t.id,"text"=>format!("Spannung an {id}"),"formel"=>format!("U = φ(N{a}) − φ(N{b})"),"einsetzen"=>format!("{} − {}",si(l.phi[e.a],"V"),si(l.phi[e.b],"V")),"ergebnis"=>&u));
            if r > 0. {
                weg.push(obj!("bauteil"=>&t.id,"text"=>format!("Strom durch {id}"),"formel"=>"I = U / R","einsetzen"=>format!("{u} / {}",si(r,"Ω")),"ergebnis"=>&i));
            } else {
                weg.push(obj!("bauteil"=>&t.id,"text"=>format!("Strom durch die ideale Verbindung {id}"),"ergebnis"=>&i));
            }
            weg.push(obj!("bauteil"=>&t.id,"text"=>format!("Leistung an {id}"),"formel"=>"P = U · I","einsetzen"=>format!("{u} · {i}"),"ergebnis"=>anzeigen(e.i.map(|x|x*e.u),"W")));
        }
    }
    weg
}

fn halbleiter(t: &Teil, e: &Ergebnis) -> Option<Json> {
    let wert = |k: &str, einheit: &str| anzeigen(e.wert(k), einheit);
    let text = match t.art {
        Modell::Diode { uf, zener, .. } => match (e.zustand, zener) {
            ("durchbruch", Some((uz, _))) => format!(
                "im Durchbruch: U_Z = {}, I = {} ≤ 0",
                si(uz, "V"),
                wert("I", "A")
            ),
            ("leitet", _) => format!("leitet: U_F = {}, I = {} ≥ 0", si(uf, "V"), wert("I", "A")),
            _ if e.wert("U").is_none() => "sperrt, die Spannung ist unbestimmt".into(),
            (_, Some((uz, _))) => format!(
                "sperrt: −{} < U = {} < {}",
                si(uz, "V"),
                wert("U", "V"),
                si(uf, "V")
            ),
            ("offen", _) => "offen: kein geschlossener Stromkreis, kein Strom".into(),
            _ => format!("sperrt: U = {} < U_F = {}", wert("U", "V"), si(uf, "V")),
        },
        Modell::Kennlinie(..) => format!(
            "{} nach Shockley: U = {}, I = {}",
            e.zustand,
            wert("U", "V"),
            wert("I", "A")
        ),
        Modell::Bipolar { beta, be, sat, .. } => match e.zustand {
            "aktiv" => format!(
                "aktiv: |U_CE| ≥ {}, I_C = β · I_B = {}",
                si(sat, "V"),
                wert("I_C", "A")
            ),
            "gesaettigt" => format!(
                "gesättigt: β · |I_B| = {} ≥ |I_C| = {}",
                anzeigen(e.wert("I_B").map(|x| x.abs() * beta), "A"),
                anzeigen(e.wert("I_C").map(f64::abs), "A")
            ),
            _ => format!(
                "aus: U_BE = {}, Einschaltbetrag {}",
                wert("U_BE", "V"),
                si(be, "V")
            ),
        },
        Modell::Mos { schwelle, pol, .. } => {
            let vergleich = match (pol > 0., e.zustand == "an") {
                (true, true) => "≥",
                (false, true) => "≤",
                (true, false) => "<",
                (false, false) => ">",
            };
            if e.wert("U_GS").is_none() {
                "wird nicht gerechnet, U_GS ist unbestimmt".into()
            } else {
                format!(
                    "{}: U_GS = {} {vergleich} U_th = {}",
                    e.zustand,
                    wert("U_GS", "V"),
                    si(schwelle, "V")
                )
            }
        }
        _ => return None,
    };
    Some(obj!("bauteil"=>&t.id,"text"=>format!("{} {text}",t.id)))
}

#[derive(Default)]
struct Knoten {
    terme: Vec<String>,
    quellen: Vec<String>,
    stroeme: Vec<f64>,
}

fn knoten(p: &Plan, l: &Loesung, teile: &[Teil]) -> (Vec<Json>, Vec<Json>) {
    let mut knoten: Vec<Knoten> = (0..p.netze.len()).map(|_| Knoten::default()).collect();
    for (t, z) in teile.iter().zip(&l.z) {
        if matches!(t.art, Modell::Mos { .. }) && !z.is_empty() {
            knoten[p.nr[t.k[0]]].stroeme.push(0.);
        }
        for (j, e) in z.iter().enumerate() {
            let (a, b) = (p.nr[e.a], p.nr[e.b]);
            if a == b {
                continue;
            }
            let Some(i) = e.i else { continue };
            for (n, m, strom) in [(a, b, i), (b, a, -i)] {
                let k = &mut knoten[n];
                k.stroeme.push(strom);
                match e.typ {
                    Stempel::Ohm(r) => k
                        .terme
                        .push(format!("{} · (φ(N{n}) − φ(N{m}))", si(1. / r, "S"))),
                    Stempel::Offen | Stempel::Ring => (),
                    _ => {
                        let label = if z.len() == 1 {
                            t.id.clone()
                        } else {
                            format!("{}-{}", t.id, j + 1)
                        };
                        // Quellenströme sind nach außen positiv, alle übrigen ins Bauteil hinein.
                        let bezugsstrom = if t.quelle() { -i } else { i };
                        let richtung = if (n == a) == t.quelle() { "−" } else { "" };
                        k.terme.push(format!("({richtung}I({label}))"));
                        k.quellen
                            .push(format!("I({label}) = {}", si(bezugsstrom, "A")))
                    }
                }
            }
        }
    }
    let mut gleichungen = vec![];
    let mut regel = vec![];
    for (n, k) in knoten.into_iter().enumerate() {
        let id = format!("N{n}");
        if n != l.kreise.bezug[l.kreise.nr[n]] {
            let u = l.bestimmt[n].then_some(l.phi[p.netze[n].k]);
            let mut s = obj!("netz"=>&id,"text"=>format!("Knotenregel für {id}"),"formel"=>format!("{} = 0 A",k.terme.join(" + ")),"ergebnis"=>format!("φ({id}) = {}",anzeigen(u,"V")));
            if !k.quellen.is_empty() {
                s.set("einsetzen", k.quellen.join(", "))
            }
            gleichungen.push(s)
        }
        if k.stroeme.len() >= 3 {
            let sum: f64 = k.stroeme.iter().sum();
            let max = k.stroeme.iter().map(|x| x.abs()).fold(0., f64::max);
            let seite = |vor: f64| {
                let s: Vec<_> = k
                    .stroeme
                    .iter()
                    .filter(|&&i| i * vor > 0.)
                    .map(|i| si(i.abs(), "A"))
                    .collect();
                if s.is_empty() {
                    "0 A".to_owned()
                } else {
                    s.join(" + ")
                }
            };
            let ergebnis = if sum.abs() < 1e-6 + 1e-6 * max {
                "✓".into()
            } else {
                format!("Σ I = {}", si(sum, "A"))
            };
            regel.push(obj!("netz"=>&id,"text"=>format!("Zufluss und Abfluss an {id}"),"formel"=>"Σ I_zu = Σ I_ab","einsetzen"=>format!("{} = {}",seite(-1.),seite(1.)),"ergebnis"=>ergebnis))
        }
    }
    (gleichungen, regel)
}

fn maschen(p: &Plan, l: &Loesung, teile: &[Teil]) -> Vec<Json> {
    let mut baum = Baum::neu(p.netze.len());
    let mut weg = vec![];
    let mut ids = vec![];
    for (t, z) in teile.iter().zip(&l.z) {
        for e in z {
            let (a, b) = (p.nr[e.a], p.nr[e.b]);
            if a == b || matches!(e.typ, Stempel::Offen) {
                continue;
            }
            ids.push(&t.id);
            let Some(ring) = baum.kante(a, b, ids.len() - 1) else {
                continue;
            };
            let mut termen = String::new();
            let mut namen = vec![];
            let mut sum = 0.;
            for (x, y, i) in ring {
                let u = l.phi[p.netze[x].k] - l.phi[p.netze[y].k];
                sum += u;
                namen.push(ids[i].as_str());
                if !termen.is_empty() {
                    termen += if u < 0. { " − " } else { " + " };
                    termen += &si(u.abs(), "V")
                } else {
                    termen += &si(u, "V")
                }
            }
            let ergebnis = if sum.abs() < 1e-6 {
                "= 0 V ✓".into()
            } else {
                format!("= {}", si(sum, "V"))
            };
            weg.push(obj!("text"=>format!("Masche über {}",namen.join(" → ")),"formel"=>"Σ U = 0 V","einsetzen"=>termen,"ergebnis"=>ergebnis));
            if weg.len() == 8 {
                return weg;
            }
        }
    }
    weg
}

pub fn schritte(p: &Plan, l: &Loesung, teile: &[Teil], erg: &[Ergebnis]) -> Vec<Json> {
    let mut weg = vec![];
    let mut start =
        vec![obj!("text"=>"Stationärer Gleichstrom. Kondensatoren sind offen, Spulen leiten.")];
    for (nr, n) in l.kreise.bezug.iter().enumerate() {
        let wer = if nr == 0 {
            p.grund.as_str()
        } else {
            &p.netze[*n].name
        };
        start.push(obj!("netz"=>format!("N{n}"),"text"=>format!("Bezug für Stromkreis {} ist N{n} ({wer}).",nr+1)))
    }
    for t in teile {
        if let Some(text) = modell(t) {
            start.push(obj!("bauteil"=>&t.id,"text"=>text))
        }
    }
    if !l.fehler {
        start.push(obj!("text"=>format!("Das Gleichungssystem umfasst {} Netze und {} Unbekannte. Jedes Netz liegt mit 1 pS am eigenen Bezug.",p.netze.len(),l.unbekannt)))
    }
    let mut leitungen = vec![];
    let mut gesamt = 0.;
    let mut max: f64 = 0.;
    let mut anzahl = 0;
    for (t, e) in teile.iter().zip(erg).filter(|(t, _)| t.leitung) {
        if let Modell::Ohm(r) = t.art {
            gesamt += r;
            anzahl += 1;
            let info = if r == 0. {
                "ideal verbunden".to_string()
            } else {
                format!("Kupferleitung mit {} Widerstand", si(r, "Ω"))
            };
            start.push(obj!("bauteil"=>&t.id,"text"=>format!("{}: {info}.",t.id)));
            if let Some(u) = e.wert("U") {
                max = max.max(u.abs())
            }
        }
    }
    abschnitt(&mut weg, "Modell und Bezug", start);
    if l.fehler {
        return weg;
    }
    abschnitt(&mut weg, "Zusammenfassen", zusammenfassen(p, l, teile));
    let (potentiale, regel) = knoten(p, l, teile);
    abschnitt(&mut weg, "Knotenpotentiale", potentiale);
    abschnitt(&mut weg, "Ohmsches Gesetz", ohm(p, l, teile));
    abschnitt(
        &mut weg,
        "Halbleiter",
        teile
            .iter()
            .zip(erg)
            .filter_map(|(t, e)| halbleiter(t, e))
            .collect(),
    );
    abschnitt(&mut weg, "Knotenregel", regel);
    abschnitt(&mut weg, "Maschenregel", maschen(p, l, teile));
    if anzahl > 0 {
        leitungen.push(obj!("text"=>"Gesamtwiderstand der Leitungen","formel"=>"R_L = Σ R","ergebnis"=>si(gesamt,"Ω")));
        leitungen.push(obj!("text"=>"Größter Spannungsfall","ergebnis"=>si(max,"V")))
    }
    abschnitt(&mut weg, "Leitungen", leitungen);
    weg
}

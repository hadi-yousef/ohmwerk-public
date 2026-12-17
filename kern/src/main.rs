mod aufbau;
mod format;
mod json;
mod loeser;
mod messung;
mod modelle;
mod netz;
mod rechenweg;
mod sim;

use json::{obj, Json};
use std::io::{self, Read, Write};
use std::process::ExitCode;
use std::time::Instant;

fn ausfuehren() -> Result<Json, String> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let version = env!("CARGO_PKG_VERSION");
    let mut res = obj!("ok"=>true,"kern"=>version);
    let befehl = match args.first().and_then(|s| s.to_str()) {
        Some("version") if args.len() == 1 => return Ok(res),
        Some(s @ ("rechnen" | "netze" | "simulieren")) => s,
        _ => return Err("Befehl rechnen, netze, simulieren oder version erwartet.".into()),
    };
    let eingabe = match args.as_slice() {
        [_] => {
            let mut s = String::new();
            io::stdin()
                .read_to_string(&mut s)
                .map_err(|_| "Eingabe nicht als UTF-8 lesbar.")?;
            s
        }
        [_, flag, pfad] if flag == "--datei" => {
            std::fs::read_to_string(pfad).map_err(|_| "Datei nicht als UTF-8 lesbar.")?
        }
        _ => return Err("Aufruf mit --datei und Pfad oder über die Standardeingabe.".into()),
    };
    let start = Instant::now();
    let j = json::lesen(&eingabe)?;
    if befehl == "simulieren" {
        return sim::ausfuehren(&j, start);
    }
    let mut b = aufbau::Bericht::default();
    let mut teile = aufbau::lesen(&j, &mut b)?;
    let p = netz::bilden(&j, &mut teile, &mut b);
    res.set("bezug", p.bezug());
    if befehl == "netze" {
        res.set(
            "netze",
            (0..p.netze.len())
                .map(|i| p.grunddaten(i))
                .collect::<Vec<_>>(),
        );
        res.set(
            "bauteile",
            teile
                .iter()
                .filter(|t| !t.leitung)
                .map(|t| obj!("id"=>&t.id,"modell"=>&t.modell,"pins"=>p.pins(t)))
                .collect::<Vec<_>>(),
        );
    } else {
        let l = loeser::loesen(&p, &teile, &mut b);
        res.set("zustand", l.zustand());
        let netze: Vec<_> = p
            .netze
            .iter()
            .enumerate()
            .map(|(i, n)| {
                let mut j = p.grunddaten(i);
                let u = l.bestimmt[i].then(|| format::sauber(l.phi[n.k]));
                j.set("spannung", u);
                j.set("bestimmt", l.bestimmt[i]);
                j.set("text", format::anzeigen(u, "V"));
                j.set("kreis", l.kreise.nr[i] + 1);
                j
            })
            .collect();
        res.set("netze", netze);
        let mut bauteile = vec![];
        let mut leitungen = vec![];
        let mut erg = vec![];
        for (i, t) in teile.iter().enumerate() {
            let e = modelle::ergebnis(t, i, &p, &l);
            let daten = e.json(t, &p, &mut b);
            if t.leitung {
                leitungen.push(daten)
            } else {
                bauteile.push(daten)
            }
            erg.push(e);
        }
        res.set("bauteile", bauteile);
        res.set("leitungen", leitungen);
        res.set(
            "messungen",
            j.get("messungen")
                .liste()
                .iter()
                .map(|m| messung::vergleich(m, &p, &l, &teile, &erg))
                .collect::<Vec<_>>(),
        );
        res.set("rechenweg", rechenweg::schritte(&p, &l, &teile, &erg));
        res.set("kreise", l.kreise.json());
        res.set("runden", l.runden);
    }
    res.set("pruefungen", b.pruefungen);
    res.set("grundlage", b.grundlage);
    res.set("dauer_ms", start.elapsed().as_secs_f64() * 1000.);
    Ok(res)
}

fn main() -> ExitCode {
    let (daten, code) = match ausfuehren() {
        Ok(j) => (j, ExitCode::SUCCESS),
        Err(e) => (obj!("ok"=>false,"fehler"=>e), ExitCode::from(2)),
    };
    if writeln!(io::stdout().lock(), "{}", daten.schreiben()).is_err() {
        eprintln!("Ergebnis konnte nicht geschrieben werden.");
        return ExitCode::FAILURE;
    }
    code
}

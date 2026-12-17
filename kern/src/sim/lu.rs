use std::ops::{Add, AddAssign, Div, Mul, Neg, Sub, SubAssign};

const PIVOT_MIN: f64 = 1e-300;
const NICHT_ENDLICH: &str = "Zahlenbereich der Rechnung überschritten.";
const SINGULAER: &str =
    "Gleichungssystem singulär. Ideale Spannungsquellen, Kurzschluss oder offene Knoten prüfen.";

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Komplex {
    pub re: f64,
    pub im: f64,
}

impl Komplex {
    pub const NULL: Self = Self { re: 0.0, im: 0.0 };
    pub const EINS: Self = Self { re: 1.0, im: 0.0 };

    pub fn neu(re: f64, im: f64) -> Self {
        Self { re, im }
    }

    pub fn reell(re: f64) -> Self {
        Self { re, im: 0.0 }
    }

    pub fn aus_polar(betrag: f64, phase_rad: f64) -> Self {
        Self {
            re: betrag * phase_rad.cos(),
            im: betrag * phase_rad.sin(),
        }
    }

    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }

    pub fn arg_grad(self) -> f64 {
        self.im.atan2(self.re).to_degrees()
    }

    pub fn endlich(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
}

impl Add for Komplex {
    type Output = Self;
    fn add(self, rhs: Self) -> Self {
        Self {
            re: self.re + rhs.re,
            im: self.im + rhs.im,
        }
    }
}

impl AddAssign for Komplex {
    fn add_assign(&mut self, rhs: Self) {
        self.re += rhs.re;
        self.im += rhs.im;
    }
}

impl Sub for Komplex {
    type Output = Self;
    fn sub(self, rhs: Self) -> Self {
        Self {
            re: self.re - rhs.re,
            im: self.im - rhs.im,
        }
    }
}

impl SubAssign for Komplex {
    fn sub_assign(&mut self, rhs: Self) {
        self.re -= rhs.re;
        self.im -= rhs.im;
    }
}

impl Neg for Komplex {
    type Output = Self;
    fn neg(self) -> Self {
        Self {
            re: -self.re,
            im: -self.im,
        }
    }
}

impl Mul for Komplex {
    type Output = Self;
    fn mul(self, rhs: Self) -> Self {
        Self {
            re: self.re * rhs.re - self.im * rhs.im,
            im: self.re * rhs.im + self.im * rhs.re,
        }
    }
}

impl Div for Komplex {
    type Output = Self;
    fn div(self, rhs: Self) -> Self {
        // Smith-Algorithmus gegen Über- und Unterlauf bei extremen Beträgen.
        if rhs.re.abs() >= rhs.im.abs() {
            let r = rhs.im / rhs.re;
            let d = rhs.re + rhs.im * r;
            Self {
                re: (self.re + self.im * r) / d,
                im: (self.im - self.re * r) / d,
            }
        } else {
            let r = rhs.re / rhs.im;
            let d = rhs.im + rhs.re * r;
            Self {
                re: (self.re * r + self.im) / d,
                im: (self.im * r - self.re) / d,
            }
        }
    }
}

/// Dichte reelle LU-Zerlegung mit Zeilen-Äquilibrierung, Spaltenpivotsuche (P·D·A = L·U) und Wiederverwendung.
#[derive(Clone, Debug)]
pub struct LuReell {
    n: usize,
    lu: Vec<f64>,
    piv: Vec<usize>,
    scale: Vec<f64>,
    gueltig: bool,
    pub zerlegungen: usize,
    pub loesungen: usize,
}

impl LuReell {
    pub fn neu(n: usize) -> Self {
        Self {
            n,
            lu: vec![0.0; n * n],
            piv: vec![0; n],
            scale: vec![1.0; n],
            gueltig: false,
            zerlegungen: 0,
            loesungen: 0,
        }
    }

    pub fn ungueltig_machen(&mut self) {
        self.gueltig = false;
    }

    pub fn ist_gueltig(&self) -> bool {
        self.gueltig
    }

    pub fn zerlegen(&mut self, a: &[f64]) -> Result<(), &'static str> {
        let n = self.n;
        debug_assert_eq!(a.len(), n * n);
        self.gueltig = false;
        self.lu.copy_from_slice(a);
        // Zeilen-Äquilibrierung (Unendlich-Norm je Zeile auf 1 skalieren) vor der Pivotsuche
        for i in 0..n {
            self.piv[i] = i;
            let zeile = &mut self.lu[i * n..(i + 1) * n];
            let mut row_max = 0.0_f64;
            for &v in zeile.iter() {
                let av = v.abs();
                if !av.is_finite() {
                    return Err(NICHT_ENDLICH);
                }
                if av > row_max {
                    row_max = av;
                }
            }
            if row_max <= PIVOT_MIN {
                return Err(SINGULAER);
            }
            let s = 1.0 / row_max;
            self.scale[i] = s;
            for v in zeile.iter_mut() {
                *v *= s;
            }
        }
        for k in 0..n {
            let mut pivot_zeile = k;
            let mut max_val = self.lu[k * n + k].abs();
            for i in (k + 1)..n {
                let v = self.lu[i * n + k].abs();
                if v > max_val {
                    max_val = v;
                    pivot_zeile = i;
                }
            }
            if !max_val.is_finite() {
                return Err(NICHT_ENDLICH);
            }
            if max_val <= PIVOT_MIN {
                return Err(SINGULAER);
            }
            if pivot_zeile != k {
                self.piv.swap(k, pivot_zeile);
                let (oben, unten) = self.lu.split_at_mut(pivot_zeile * n);
                oben[k * n..(k + 1) * n].swap_with_slice(&mut unten[..n]);
            }
            let pivot = self.lu[k * n + k];
            let inv_pivot = 1.0 / pivot;
            let (oben, unten) = self.lu.split_at_mut((k + 1) * n);
            let k_zeile = &oben[k * n..(k + 1) * n];
            for r in 0..(n - k - 1) {
                let zeile = &mut unten[r * n..(r + 1) * n];
                let faktor = zeile[k] * inv_pivot;
                zeile[k] = faktor;
                if faktor != 0.0 {
                    for j in (k + 1)..n {
                        zeile[j] -= faktor * k_zeile[j];
                    }
                }
            }
        }
        self.gueltig = true;
        self.zerlegungen += 1;
        Ok(())
    }

    pub fn loesen(&mut self, b: &[f64]) -> Result<Vec<f64>, &'static str> {
        let n = self.n;
        debug_assert_eq!(b.len(), n);
        if !self.gueltig {
            return Err("LU-Zerlegung nicht vorhanden.");
        }
        let mut x = vec![0.0; n];
        // Vorwärtseinsetzen: L y = P (D b)
        for i in 0..n {
            let orig = self.piv[i];
            let mut sum = b[orig] * self.scale[orig];
            let zeile = &self.lu[i * n..i * n + i];
            for j in 0..i {
                sum -= zeile[j] * x[j];
            }
            x[i] = sum;
        }
        // Rückwärtseinsetzen: U x = y
        for i in (0..n).rev() {
            let mut sum = x[i];
            let zeile = &self.lu[i * n..(i + 1) * n];
            for j in (i + 1)..n {
                sum -= zeile[j] * x[j];
            }
            let v = sum / zeile[i];
            if !v.is_finite() {
                return Err(NICHT_ENDLICH);
            }
            x[i] = v;
        }
        self.loesungen += 1;
        Ok(x)
    }

    pub fn zerlegen_und_loesen(&mut self, a: &[f64], b: &[f64]) -> Result<Vec<f64>, &'static str> {
        self.zerlegen(a)?;
        self.loesen(b)
    }
}

/// Dichte komplexe LU-Zerlegung mit Zeilen-Äquilibrierung, Spaltenpivotsuche (P·D·A = L·U) und Wiederverwendung.
#[derive(Clone, Debug)]
pub struct LuKomplex {
    n: usize,
    lu: Vec<Komplex>,
    piv: Vec<usize>,
    scale: Vec<f64>,
    gueltig: bool,
    pub zerlegungen: usize,
    pub loesungen: usize,
}

impl LuKomplex {
    pub fn neu(n: usize) -> Self {
        Self {
            n,
            lu: vec![Komplex::NULL; n * n],
            piv: vec![0; n],
            scale: vec![1.0; n],
            gueltig: false,
            zerlegungen: 0,
            loesungen: 0,
        }
    }

    pub fn zerlegen(&mut self, a: &[Komplex]) -> Result<(), &'static str> {
        let n = self.n;
        debug_assert_eq!(a.len(), n * n);
        self.gueltig = false;
        self.lu.copy_from_slice(a);
        // Zeilen-Äquilibrierung vor der Pivotsuche
        for i in 0..n {
            self.piv[i] = i;
            let zeile = &mut self.lu[i * n..(i + 1) * n];
            let mut row_max = 0.0_f64;
            for &v in zeile.iter() {
                let av = v.abs();
                if !av.is_finite() {
                    return Err(NICHT_ENDLICH);
                }
                if av > row_max {
                    row_max = av;
                }
            }
            if row_max <= PIVOT_MIN {
                return Err(SINGULAER);
            }
            let s = 1.0 / row_max;
            self.scale[i] = s;
            for v in zeile.iter_mut() {
                v.re *= s;
                v.im *= s;
            }
        }
        for k in 0..n {
            let mut pivot_zeile = k;
            let mut max_val = self.lu[k * n + k].abs();
            for i in (k + 1)..n {
                let v = self.lu[i * n + k].abs();
                if v > max_val {
                    max_val = v;
                    pivot_zeile = i;
                }
            }
            if !max_val.is_finite() {
                return Err(NICHT_ENDLICH);
            }
            if max_val <= PIVOT_MIN {
                return Err(SINGULAER);
            }
            if pivot_zeile != k {
                self.piv.swap(k, pivot_zeile);
                let (oben, unten) = self.lu.split_at_mut(pivot_zeile * n);
                oben[k * n..(k + 1) * n].swap_with_slice(&mut unten[..n]);
            }
            let pivot = self.lu[k * n + k];
            let (oben, unten) = self.lu.split_at_mut((k + 1) * n);
            let k_zeile = &oben[k * n..(k + 1) * n];
            for r in 0..(n - k - 1) {
                let zeile = &mut unten[r * n..(r + 1) * n];
                let faktor = zeile[k] / pivot;
                zeile[k] = faktor;
                if faktor.re != 0.0 || faktor.im != 0.0 {
                    for j in (k + 1)..n {
                        zeile[j] -= faktor * k_zeile[j];
                    }
                }
            }
        }
        self.gueltig = true;
        self.zerlegungen += 1;
        Ok(())
    }

    pub fn loesen(&mut self, b: &[Komplex]) -> Result<Vec<Komplex>, &'static str> {
        let n = self.n;
        debug_assert_eq!(b.len(), n);
        if !self.gueltig {
            return Err("Komplexe LU-Zerlegung nicht vorhanden.");
        }
        let mut x = vec![Komplex::NULL; n];
        for i in 0..n {
            let orig = self.piv[i];
            let s = self.scale[orig];
            let mut sum = Komplex::neu(b[orig].re * s, b[orig].im * s);
            let zeile = &self.lu[i * n..i * n + i];
            for j in 0..i {
                sum -= zeile[j] * x[j];
            }
            x[i] = sum;
        }
        for i in (0..n).rev() {
            let mut sum = x[i];
            let zeile = &self.lu[i * n..(i + 1) * n];
            for j in (i + 1)..n {
                sum -= zeile[j] * x[j];
            }
            let v = sum / zeile[i];
            if !v.endlich() {
                return Err(NICHT_ENDLICH);
            }
            x[i] = v;
        }
        self.loesungen += 1;
        Ok(x)
    }

    pub fn zerlegen_und_loesen(
        &mut self,
        a: &[Komplex],
        b: &[Komplex],
    ) -> Result<Vec<Komplex>, &'static str> {
        self.zerlegen(a)?;
        self.loesen(b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reelle_lu_pivotsuche_und_wiederverwendung() {
        // Matrix mit 0 auf der Diagonalen (erfordert Spaltenpivotsuche)
        let a = [
            0.0, 2.0, 1.0,
            1.0, -2.0, -3.0,
            -1.0, 1.0, 2.0,
        ];
        let x1_soll = [1.0, 2.0, -1.0];
        let b1 = [
            a[0] * x1_soll[0] + a[1] * x1_soll[1] + a[2] * x1_soll[2],
            a[3] * x1_soll[0] + a[4] * x1_soll[1] + a[5] * x1_soll[2],
            a[6] * x1_soll[0] + a[7] * x1_soll[1] + a[8] * x1_soll[2],
        ];
        let x2_soll = [-3.5, 0.25, 4.0];
        let b2 = [
            a[0] * x2_soll[0] + a[1] * x2_soll[1] + a[2] * x2_soll[2],
            a[3] * x2_soll[0] + a[4] * x2_soll[1] + a[5] * x2_soll[2],
            a[6] * x2_soll[0] + a[7] * x2_soll[1] + a[8] * x2_soll[2],
        ];

        let mut lu = LuReell::neu(3);
        lu.zerlegen(&a).unwrap();
        let x1 = lu.loesen(&b1).unwrap();
        let x2 = lu.loesen(&b2).unwrap();
        assert_eq!(lu.zerlegungen, 1);
        assert_eq!(lu.loesungen, 2);
        for i in 0..3 {
            assert!((x1[i] - x1_soll[i]).abs() < 1e-13);
            assert!((x2[i] - x2_soll[i]).abs() < 1e-13);
        }
    }

    #[test]
    fn reelle_lu_schlecht_konditioniert_hilbert() {
        // Hilbert-Matrix H_7 (Konditionszahl ~ 4.8e8) gegen bekannte Lösung x = [1, 2, ..., 7]
        let n = 7;
        let mut a = vec![0.0; n * n];
        let x_soll: Vec<f64> = (1..=n).map(|i| i as f64).collect();
        let mut b = vec![0.0; n];
        for i in 0..n {
            for j in 0..n {
                a[i * n + j] = 1.0 / ((i + j + 1) as f64);
                b[i] += a[i * n + j] * x_soll[j];
            }
        }
        let mut lu = LuReell::neu(n);
        let x = lu.zerlegen_und_loesen(&a, &b).unwrap();
        for i in 0..n {
            assert!(
                (x[i] - x_soll[i]).abs() < 1e-6,
                "H_7[{i}]: {} statt {}",
                x[i],
                x_soll[i]
            );
        }
        // Residuum prüfen
        for i in 0..n {
            let mut ax = 0.0;
            for j in 0..n {
                ax += a[i * n + j] * x[j];
            }
            assert!((ax - b[i]).abs() < 1e-13);
        }
    }

    #[test]
    fn reelle_lu_singulaer() {
        let a = [1.0, 2.0, 2.0, 4.0];
        let mut lu = LuReell::neu(2);
        assert!(lu.zerlegen(&a).is_err());
    }

    #[test]
    fn komplexe_lu_loesung_und_wiederverwendung() {
        // 3x3 komplexes Gleichungssystem mit 0 auf der Diagonalen
        let a = [
            Komplex::NULL,
            Komplex::neu(1.0, 2.0),
            Komplex::neu(-1.0, 0.5),
            Komplex::neu(2.0, -1.0),
            Komplex::neu(0.0, 3.0),
            Komplex::neu(1.0, 1.0),
            Komplex::neu(1.0, 1.0),
            Komplex::neu(-2.0, 1.0),
            Komplex::neu(3.0, -2.0),
        ];
        let x_soll = [
            Komplex::neu(1.5, -0.5),
            Komplex::neu(-2.0, 1.25),
            Komplex::neu(0.75, 2.0),
        ];
        let mut b = [Komplex::NULL; 3];
        for i in 0..3 {
            for j in 0..3 {
                b[i] += a[i * 3 + j] * x_soll[j];
            }
        }
        let mut lu = LuKomplex::neu(3);
        let x = lu.zerlegen_und_loesen(&a, &b).unwrap();
        for i in 0..3 {
            assert!((x[i] - x_soll[i]).abs() < 1e-13);
        }
        // Zweite rechte Seite wiederverwenden
        let b2 = [
            Komplex::neu(3.0, -1.0),
            Komplex::neu(0.0, 2.0),
            Komplex::neu(-1.0, 4.0),
        ];
        let x2 = lu.loesen(&b2).unwrap();
        assert_eq!(lu.zerlegungen, 1);
        assert_eq!(lu.loesungen, 2);
        for i in 0..3 {
            let mut ax = Komplex::NULL;
            for j in 0..3 {
                ax += a[i * 3 + j] * x2[j];
            }
            assert!((ax - b2[i]).abs() < 1e-13);
        }
    }

    #[test]
    fn lu_zeilen_aequilibrierung_gemischte_skalen() {
        // Typische MNA-Skalierung: Leitwerte 1e-12 S neben 1e4 S und Spannungszweig 1.0
        let a = [
            1e-12, 1e-12, 0.0,
            1e4, -1e4, 1.0,
            1.0, 0.0, 0.0,
        ];
        let x_soll = [5.0, 2.5, -2.5e4];
        let b = [
            a[0] * x_soll[0] + a[1] * x_soll[1] + a[2] * x_soll[2],
            a[3] * x_soll[0] + a[4] * x_soll[1] + a[5] * x_soll[2],
            a[6] * x_soll[0] + a[7] * x_soll[1] + a[8] * x_soll[2],
        ];
        let mut lu = LuReell::neu(3);
        let x = lu.zerlegen_und_loesen(&a, &b).unwrap();
        for i in 0..3 {
            assert!(
                (x[i] - x_soll[i]).abs() <= 1e-12 * x_soll[i].abs().max(1.0),
                "reell[{i}]: {} vs {}",
                x[i],
                x_soll[i]
            );
        }

        // Komplex analog mit gemischten Skalen
        let ac = [
            Komplex::neu(1e-12, 1e-13),
            Komplex::neu(-1e-12, 2e-12),
            Komplex::NULL,
            Komplex::neu(1e4, -1e3),
            Komplex::neu(-1e4, 0.0),
            Komplex::EINS,
            Komplex::EINS,
            Komplex::NULL,
            Komplex::NULL,
        ];
        let xc_soll = [
            Komplex::neu(3.0, -1.0),
            Komplex::neu(1.5, 2.0),
            Komplex::neu(-1.0e4, 5.0e3),
        ];
        let mut bc = [Komplex::NULL; 3];
        for i in 0..3 {
            for j in 0..3 {
                bc[i] += ac[i * 3 + j] * xc_soll[j];
            }
        }
        let mut luc = LuKomplex::neu(3);
        let xc = luc.zerlegen_und_loesen(&ac, &bc).unwrap();
        for i in 0..3 {
            assert!(
                (xc[i] - xc_soll[i]).abs() <= 1e-12 * xc_soll[i].abs().max(1.0),
                "komplex[{i}]: {:?} vs {:?}",
                xc[i],
                xc_soll[i]
            );
        }
    }
}
